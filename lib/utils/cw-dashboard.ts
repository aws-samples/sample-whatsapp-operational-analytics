import { Stack, Duration } from 'aws-cdk-lib';
import { CfnDashboard } from 'aws-cdk-lib/aws-cloudwatch';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as path from 'path';

interface DashboardProps {
  region: string;
  topic: sns.ITopic;
  cmk: kms.IKey;
  metricsLambdaName: string;
  verboseLogging: boolean;
  dashboardUpdatePeriodMinutes: number;
}

export function addCWDashboardToStack(stack: Stack, props: DashboardProps) {
  const { region, topic, cmk, metricsLambdaName, verboseLogging, dashboardUpdatePeriodMinutes } = props;
  
  // Convert minutes to seconds for CloudWatch
  const updatePeriodSeconds = dashboardUpdatePeriodMinutes * 60;

  // Adding WhatsApp custom CloudWatch metrics Lambda
  const metricsLambda = new lambda.Function(stack, 'WhatsAppMetricsLambda', {
    code: lambda.Code.fromAsset(path.join(process.cwd(), 'lambda')),
    handler: 'metricsTracker.handler',
    runtime: Runtime.NODEJS_20_X,
    timeout: Duration.seconds(30),
    memorySize: 512,
    logRetention: logs.RetentionDays.ONE_MONTH,
    environment: {
      METRIC_NAMESPACE: 'EUM-WhatsApp',
      VERBOSE_LOGGING: verboseLogging.toString(),
    },
  });

  metricsLambda.role?.attachInlinePolicy(
    new iam.Policy(stack, 'WhatsAppMetricsLambdaPolicy', {
      statements: [
        new iam.PolicyStatement({
          actions: ['cloudwatch:PutMetricData'],
          resources: ['*'],
        }),
        new iam.PolicyStatement({
          actions: ['kms:Decrypt', 'kms:GenerateDataKey'],
          resources: [cmk.keyArn],
        }),
        new iam.PolicyStatement({
          actions: ['sns:Receive'],
          resources: [topic.topicArn],
        }),
        new iam.PolicyStatement({
          actions: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
          resources: [
            `arn:aws:logs:${region}:${stack.account}:log-group:/aws/lambda/${metricsLambdaName}:*`
          ],
        }),
      ],
    }),
  );

  topic.addSubscription(new subscriptions.LambdaSubscription(metricsLambda));

  const dashboard = new CfnDashboard(stack, 'WhatsAppMetricsDashboard', {
    dashboardName: `${stack.stackName}-WhatsApp-Metrics`,
    dashboardBody: JSON.stringify({
      widgets: [
        // Message Flow Overview
        {
          height: 6,
          width: 12,
          y: 0,
          x: 0,
          type: 'metric',
          properties: {
            metrics: [
              ['EUM-WhatsApp', 'Messages-Inbound-Total', { color: '#1f77b4' }],
              ['.', 'Messages-Sent', { color: '#ff7f0e' }],
              ['.', 'Messages-Delivered', { color: '#2ca02c' }],
              ['.', 'Messages-Read', { color: '#d62728' }],
            ],
            view: 'timeSeries',
            stacked: false,
            region,
            stat: 'Sum',
            period: updatePeriodSeconds,
            title: 'WhatsApp Message Flow',
            yAxis: {
              left: {
                min: 0
              }
            },
          },
        },
        // Message Status Summary
        {
          height: 6,
          width: 6,
          y: 0,
          x: 12,
          type: 'metric',
          properties: {
            metrics: [
              ['EUM-WhatsApp', 'Messages-Sent'],
              ['.', 'Messages-Delivered'],
              ['.', 'Messages-Read'],
              ['.', 'Messages-Failed'],
            ],
            sparkline: false,
            view: 'singleValue',
            region,
            stat: 'Sum',
            period: updatePeriodSeconds,
            title: 'Outbound Message Status',
            setPeriodToTimeRange: true,
          },
        },
        // Inbound Message Types
        {
          height: 6,
          width: 6,
          y: 0,
          x: 18,
          type: 'metric',
          properties: {
            metrics: [
              ['EUM-WhatsApp', 'Messages-Inbound-Text'],
              ['.', 'Messages-Inbound-Audio'],
              ['.', 'Messages-Inbound-Image'],
              ['.', 'Messages-Inbound-Video'],
              ['.', 'Messages-Inbound-Document'],
              ['.', 'Messages-Inbound-Unsupported'],
            ],
            sparkline: false,
            view: 'singleValue',
            region,
            stat: 'Sum',
            period: updatePeriodSeconds,
            title: 'Inbound Message Types',
            setPeriodToTimeRange: true,
          },
        },
        // Message Delivery Rate
        {
          height: 6,
          width: 8,
          y: 6,
          x: 0,
          type: 'metric',
          properties: {
            metrics: [
              ['EUM-WhatsApp', 'Messages-Delivered', { id: 'm1' }],
              ['.', 'Messages-Sent', { id: 'm2' }],
              [{ expression: 'm1/m2*100', label: 'Delivery Rate %', id: 'e1' }],
            ],
            view: 'timeSeries',
            stacked: false,
            region,
            stat: 'Sum',
            period: updatePeriodSeconds,
            title: 'Message Delivery Rate',
            yAxis: {
              left: {
                min: 0,
                max: 100
              }
            },
          },
        },
        // Message Read Rate
        {
          height: 6,
          width: 8,
          y: 6,
          x: 8,
          type: 'metric',
          properties: {
            metrics: [
              ['EUM-WhatsApp', 'Messages-Read', { id: 'm1' }],
              ['.', 'Messages-Delivered', { id: 'm2' }],
              [{ expression: 'm1/m2*100', label: 'Read Rate %', id: 'e1' }],
            ],
            view: 'timeSeries',
            stacked: false,
            region,
            stat: 'Sum',
            period: updatePeriodSeconds,
            title: 'Message Read Rate',
            yAxis: {
              left: {
                min: 0,
                max: 100
              }
            },
          },
        },
        // Failed Messages Breakdown
        {
          height: 6,
          width: 8,
          y: 6,
          x: 16,
          type: 'metric',
          properties: {
            metrics: [
              ['EUM-WhatsApp', 'Messages-Failed'],
              ['.', 'Messages-Failed-Marketing-Stopped'],
              ['.', 'Messages-Failed-Other'],
            ],
            view: 'timeSeries',
            stacked: true,
            region,
            stat: 'Sum',
            period: updatePeriodSeconds,
            title: 'Failed Messages Breakdown',
          },
        },
        // Lambda Performance
        {
          height: 6,
          width: 12,
          y: 12,
          x: 0,
          type: 'metric',
          properties: {
            metrics: [
              ['AWS/Lambda', 'Invocations', 'FunctionName', metricsLambda.functionName, { region }],
              ['.', 'Errors', '.', '.', { region }],
              ['.', 'Duration', '.', '.', { region, stat: 'Average' }],
            ],
            view: 'timeSeries',
            stacked: false,
            region,
            stat: 'Sum',
            period: updatePeriodSeconds,
            title: 'WhatsApp Metrics Lambda Performance',
          },
        },
      ],
    }),
  });

  return { dashboard, metricsLambda };
}
