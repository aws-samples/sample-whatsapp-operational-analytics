import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { Duration, RemovalPolicy, CfnOutput } from 'aws-cdk-lib';
import * as fs from 'fs';
import * as path from 'path';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as eventsources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { addCWDashboardToStack } from './utils/cw-dashboard';

export class InboundMessageAnalyticsStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Load configuration
    const configPath = path.join(process.cwd(), 'config.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

    // Load system prompt
    const systemPromptPath = path.join(process.cwd(), 'prompts', 'system-prompt.txt');
    const systemPrompt = fs.readFileSync(systemPromptPath, 'utf-8');

    //////// SHARED KMS KEY FOR ALL SERVICES ////////
    const sharedKmsKey = new kms.Key(this, 'SharedKmsKey', {
      alias: 'inbound-message-analytics-key',
      enableKeyRotation: true,
      description: 'Shared KMS key for SQS and DynamoDB encryption',
      removalPolicy: RemovalPolicy.DESTROY,
    });

    //////// REFERENCE EXISTING SNS TOPIC ////////
    const existingWhatsappTopic = sns.Topic.fromTopicArn(
      this, 
      'ExistingWhatsAppTopic', 
      config.existingWhatsappSnsTopicArn
    );

    // Variables to store conditional resources
    let categoryLambda: lambda.Function | undefined;
    let categoryTable: dynamodb.Table | undefined;
    let categoryQueue: sqs.Queue | undefined;
    let categoryDLQ: sqs.Queue | undefined;
    let alarmTopic: sns.Topic | undefined;
    let systemPromptParameter: ssm.StringParameter | undefined;

    //////// CONDITIONAL CATEGORIZER DEPLOYMENT ////////
    if (config.enableCategorizer) {
      //////// SQS QUEUE FOR CATEGORY PROCESSING ////////
      categoryDLQ = new sqs.Queue(this, 'CategoryDLQ', {
        queueName: 'CategoryProcessingDLQ',
        encryption: sqs.QueueEncryption.KMS,
        encryptionMasterKey: sharedKmsKey,
        enforceSSL: true,
      });

      categoryQueue = new sqs.Queue(this, 'CategoryQueue', {
        queueName: 'CategoryProcessingQueue',
        visibilityTimeout: Duration.seconds(300),
        encryption: sqs.QueueEncryption.KMS,
        encryptionMasterKey: sharedKmsKey,
        enforceSSL: true,
        deadLetterQueue: { queue: categoryDLQ, maxReceiveCount: 3 },
      });

      // Enforce HTTPS & SNS-to-SQS permissions
      categoryQueue.addToResourcePolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.DENY,
          actions: ['sqs:*'],
          resources: [categoryQueue.queueArn],
          principals: [new iam.AnyPrincipal()],
          conditions: { Bool: { 'aws:SecureTransport': 'false' } },
        }),
      );

      categoryQueue.addToResourcePolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: ['sqs:SendMessage'],
          resources: [categoryQueue.queueArn],
          principals: [new iam.ServicePrincipal('sns.amazonaws.com')],
          conditions: {
            StringEquals: { 'aws:SourceArn': existingWhatsappTopic.topicArn },
          },
        }),
      );

      //////// SNS SUBSCRIPTION TO EXISTING TOPIC FOR CATEGORIZER ////////
      existingWhatsappTopic.addSubscription(new subscriptions.SqsSubscription(categoryQueue));

      //////// ALARM SNS TOPIC ////////
      alarmTopic = new sns.Topic(this, 'AlarmTopic', {
        topicName: 'OperationalAlarms',
        displayName: 'Operational Category Alarms',
      });

      // Enforce SSL for SNS Topic
      alarmTopic.addToResourcePolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.DENY,
          actions: ['sns:Publish'],
          resources: [alarmTopic.topicArn],
          principals: [new iam.AnyPrincipal()],
          conditions: { Bool: { 'aws:SecureTransport': 'false' } },
        }),
      );

      //////// SYSTEM PROMPT PARAMETER ////////
      systemPromptParameter = new ssm.StringParameter(this, 'SystemPromptParameter', {
        parameterName: '/inbound-message-analytics/system-prompt',
        stringValue: systemPrompt,
        description: 'System prompt for message categorization',
        tier: ssm.ParameterTier.ADVANCED,
      });

      //////// CATEGORY DYNAMODB TABLE ////////
      categoryTable = new dynamodb.Table(this, 'CategoryTable', {
        partitionKey: { name: 'Category', type: dynamodb.AttributeType.STRING },
        billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
        encryption: dynamodb.TableEncryption.CUSTOMER_MANAGED,
        encryptionKey: sharedKmsKey,
        pointInTimeRecovery: true,
        removalPolicy: RemovalPolicy.DESTROY,
      });

      //////// CATEGORY LAMBDA FUNCTION ////////
      categoryLambda = new lambda.Function(this, 'CategoryLambda', {
        runtime: Runtime.NODEJS_20_X,
        code: lambda.Code.fromAsset(path.join(process.cwd(), 'lambda')),
        handler: 'categoryProcessor.handler',
        memorySize: 1024,
        timeout: Duration.seconds(60),
        logRetention: logs.RetentionDays.ONE_MONTH,
        environment: {
          CATEGORY_TABLE_NAME: categoryTable.tableName,
          BEDROCK_MODEL_ID: config.bedrockModelId,
          BEDROCK_REGION: config.bedrockRegion,
          SYSTEM_PROMPT_PARAMETER: systemPromptParameter.parameterName,
          ALARM_SNS_TOPIC_ARN: alarmTopic.topicArn,
          DEFAULT_OPERATIONAL_INTERVAL: config.defaultOperationalInterval.toString(),
          DEFAULT_OPERATIONAL_THRESHOLD: config.defaultOperationalThreshold.toString(),
          VERBOSE_LOGGING: config.verboseLogging.toString(),
        },
      });

      //////// IAM PERMISSIONS FOR CATEGORIZER ////////
      categoryLambda.role?.attachInlinePolicy(
        new iam.Policy(this, 'CategoryLambdaPolicy', {
          statements: [
            new iam.PolicyStatement({
              actions: [
                'dynamodb:GetItem',
                'dynamodb:PutItem',
                'dynamodb:UpdateItem',
                'dynamodb:DeleteItem',
                'dynamodb:Query',
                'dynamodb:Scan',
              ],
              resources: [categoryTable.tableArn],
            }),
            new iam.PolicyStatement({
              actions: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
              resources: [
                `arn:aws:logs:${this.region}:${this.account}:log-group:/aws/lambda/${categoryLambda.functionName}:*`
              ],
            }),
            new iam.PolicyStatement({
              actions: ['bedrock:InvokeModel', 'bedrock:GetInferenceProfile'],
              resources: [
                `arn:aws:bedrock:${config.bedrockRegion}:*:inference-profile/${config.bedrockModelId}`,
                `arn:aws:bedrock:*::foundation-model/${config.bedrockModelId.replace(/^us\./, '')}`,
              ],
            }),
            new iam.PolicyStatement({
              actions: ['kms:Decrypt', 'kms:Encrypt', 'kms:GenerateDataKey'],
              resources: [sharedKmsKey.keyArn],
            }),
            new iam.PolicyStatement({
              actions: ['sqs:ReceiveMessage', 'sqs:DeleteMessage', 'sqs:GetQueueAttributes'],
              resources: [categoryQueue.queueArn],
            }),
            new iam.PolicyStatement({
              actions: ['ssm:GetParameter'],
              resources: [systemPromptParameter.parameterArn],
            }),
            new iam.PolicyStatement({
              actions: ['sns:Publish'],
              resources: [alarmTopic.topicArn],
            }),
          ],
        }),
      );

      //////// EVENT SOURCE FOR CATEGORIZER ////////
      categoryLambda.addEventSource(new eventsources.SqsEventSource(categoryQueue, { batchSize: 1 }));
    }

    //////// CONDITIONAL CLOUDWATCH METRICS DEPLOYMENT ////////
    let metricsLambda: lambda.Function | undefined;
    let dashboard: any | undefined;

    if (config.enableCloudWatchMetrics) {
      const dashboardResult = addCWDashboardToStack(this, {
        region: this.region,
        topic: existingWhatsappTopic,
        cmk: sharedKmsKey,
        metricsLambdaName: 'WhatsAppMetricsLambda',
        verboseLogging: config.verboseLogging || false,
        dashboardUpdatePeriodMinutes: config.dashboardUpdatePeriodMinutes || 5,
      });
      
      metricsLambda = dashboardResult.metricsLambda;
      dashboard = dashboardResult.dashboard;
    }

    //////// OUTPUTS ////////
    // Always available outputs
    new CfnOutput(this, 'ExistingWhatsAppTopicArn', { 
      value: existingWhatsappTopic.topicArn,
      description: 'ARN of the existing WhatsApp SNS topic being monitored'
    });

    new CfnOutput(this, 'SharedKmsKeyArn', { 
      value: sharedKmsKey.keyArn,
      description: 'ARN of the shared KMS key for SQS and DynamoDB encryption'
    });

    // Conditional outputs for categorizer
    if (config.enableCategorizer && categoryLambda && categoryTable && categoryQueue && systemPromptParameter && alarmTopic) {
      new CfnOutput(this, 'CategoryLambdaName', { 
        value: categoryLambda.functionName,
        description: 'Name of the Category Processing Lambda function'
      });
      
      new CfnOutput(this, 'CategoryTableName', { 
        value: categoryTable.tableName,
        description: 'Name of the Category DynamoDB table'
      });
      
      new CfnOutput(this, 'CategoryQueueURL', { 
        value: categoryQueue.queueUrl,
        description: 'URL of the Category Processing SQS queue'
      });

      new CfnOutput(this, 'SystemPromptParameterName', { 
        value: systemPromptParameter.parameterName,
        description: 'Name of the System Prompt SSM Parameter'
      });

      new CfnOutput(this, 'AlarmTopicArn', { 
        value: alarmTopic.topicArn,
        description: 'ARN of the Operational Alarms SNS topic'
      });
    }

    // Conditional outputs for CloudWatch metrics
    if (config.enableCloudWatchMetrics && metricsLambda && dashboard) {
      new CfnOutput(this, 'MetricsLambdaName', { 
        value: metricsLambda.functionName,
        description: 'Name of the WhatsApp Metrics Lambda function'
      });

      new CfnOutput(this, 'DashboardName', { 
        value: dashboard.dashboardName || `${this.stackName}-WhatsApp-Metrics`,
        description: 'Name of the WhatsApp Metrics CloudWatch Dashboard'
      });
    }
  }
}
