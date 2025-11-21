# Inbound Message Analytics CDK

This AWS CDK project deploys a comprehensive solution for categorizing inbound WhatsApp messages with AI-powered classification and operational monitoring. The solution provides both detailed analytics for customer insights and real-time alerting for operational issues.

## Table of Contents

- [Demo](#demo)
- [Use Cases](#use-cases)
- [Architecture](#architecture)
- [How It Works](#how-it-works)
- [Customer Analytics](#customer-analytics)
- [Operational Monitoring](#operational-monitoring)
- [Manual Category Management](#manual-category-management)
- [Features](#features)
- [Understanding the Message Categorizer](#understanding-the-message-categorizer)
- [WhatsApp Metrics Dashboard](#whatsapp-metrics-dashboard)
- [Configuration](#configuration)
- [Prerequisites](#prerequisites)
- [Deployment](#deployment)
- [WhatsApp Message Processing](#whatsapp-message-processing)
- [DynamoDB Table Structure](#dynamodb-table-structure)
- [Security](#security)
- [Testing](#testing)
- [Cleanup](#cleanup)

## Demo

![WhatsApp Analytics Demo](images/WhatsApp-Analytics-Demo.gif)

*Live demonstration of the WhatsApp Analytics solution showing real-time message categorization and CloudWatch metrics dashboard*

## Use Cases

This solution is particularly useful for:

- **Operational Monitoring**: Near real-time detection of system-wide issues through time-windowed alerting (e.g., multiple reports of login failures, payment problems, or service outages within minutes)
- **Topic Trend Analysis**: Understand what customers are talking about through aggregate categorization - identify trending topics, common questions, and shifting interests over time
- **Service Quality Insights**: Monitor aggregate complaint patterns and quality issues across your service, identifying systemic problems that need attention
- **WhatsApp Channel Health**: Track message flow metrics, delivery rates, and engagement patterns through the CloudWatch dashboard

**Real-World Use Case**: This solution was successfully deployed for the [AWS Summit Assistant](https://aws.amazon.com/blogs/messaging-and-targeting/enhance-event-experiences-with-a-generative-ai-powered-whatsapp-assistant-using-aws-end-user-messaging/), a WhatsApp-based AI assistant that helps AWS event attendees by answering questions about event schedules, suggesting relevant sessions, and providing event information. The categorizer enabled near real-time monitoring of trending topics and common attendee inquiries without storing PII, providing valuable insights into what questions and sessions were generating the most interest throughout the event.

**Note**: This solution analyzes aggregate message patterns and does not track individual users. It excels at identifying trends, detecting operational issues, and monitoring overall channel health.

## Architecture

![Architecture Diagram](images/architecture-diagram.png)

The solution includes:

- **Existing SNS Topic**: References your existing WhatsApp messages SNS topic
- **SQS Queue**: Buffers messages for processing with dead letter queue for error handling (when categorizer is enabled)
- **Category Lambda Function**: Processes messages and categorizes them using Amazon Bedrock (when categorizer is enabled)
- **Metrics Lambda Function**: Processes WhatsApp events and records CloudWatch metrics (when metrics dashboard is enabled)
- **DynamoDB Table**: Stores category analytics with counts, descriptions, and operational metadata (when categorizer is enabled)
- **CloudWatch Dashboard**: Displays real-time WhatsApp message flow metrics (when metrics dashboard is enabled)
- **Operational SNS Topic**: Publishes alerts when operational thresholds are exceeded (when categorizer is enabled)
- **KMS Key**: Encrypts SQS queues and DynamoDB table
- **SSM Parameter**: Stores the system prompt for runtime updates with environment variable fallback (when categorizer is enabled)

## How It Works

1. WhatsApp messages are published to your existing SNS topic
2. The solution subscribes to this topic and queues messages in SQS for processing
3. The Lambda function extracts message text, retrieves the system prompt, scans existing categories, and uses Amazon Bedrock to classify and categorize messages (see [Customer Analytics](#customer-analytics) for action details)

## Customer Analytics

The solution categorizes inbound messages and tracks aggregate patterns through AI-powered classification:

### Intelligent Categorization Actions

The system performs three types of actions on each inbound message:

1. **Select Action**: Increments count for existing category when message fits perfectly
2. **Update Action**: Improves category descriptions when AI identifies enhancement opportunities
3. **Create Action**: Creates new categories with detailed descriptions for unmatched messages

### Dynamic Description Enhancement

The AI continuously improves category descriptions based on message patterns:
- Analyzes existing descriptions against new message variations
- Suggests more comprehensive descriptions when warranted
- Tracks description update history with timestamps
- Only updates when improvements add meaningful value

### Message Categorization

Categories are created automatically by AI based on inbound message content, storing cumulative counts over time. This allows you to see which topics customers are messaging about most frequently (e.g., Product Questions, Technical Support, Feature Requests, General Feedback).

## Operational Monitoring

### Real-Time Issue Detection

The solution provides specialized monitoring for operational issues requiring immediate attention:

**Automatic Detection**: AI automatically identifies operational categories based on message content:
- Technical issues (login failures, app crashes, system errors)
- Physical issues (elevator broken, door not opening, equipment malfunction)  
- Service issues (payment failures, booking problems, service unavailable)
- Security concerns or suspicious activity
- Any situation requiring immediate attention

**Time-Windowed Monitoring**: Operational categories track message counts within configurable time windows:
- **Interval**: Time window duration (default: 5 minutes)
- **Threshold**: Alert threshold count (default: 2 messages)
- **Window Reset**: Automatically resets count when time window expires

**Real-Time Alerting**: When operational thresholds are reached (≥ threshold), SNS alerts are published with:
- Category name and description
- Current count vs threshold
- Time window details
- Structured message attributes for downstream processing

### Operational vs Regular Categories

| Aspect | Regular Categories | Operational Categories |
|--------|-------------------|----------------------|
| **Purpose** | Customer insights & analytics | Real-time issue monitoring |
| **Granularity** | Highly specific (Car Enthusiasts, Food Preferences) | Grouped by issue type (Login Issues, Payment Problems) |
| **Counting** | Cumulative lifetime count | Time-windowed count with resets |
| **Alerting** | None | SNS alerts when threshold reached |
| **Fields** | Category, Description, Count, timestamps | + IsOperational, Interval, Threshold, WindowStartTime |

## Manual Category Management

While the AI automatically creates and manages categories, you can also manually create categories in DynamoDB:

### Creating Regular Categories

Add items directly to the DynamoDB table with these required fields:
- `Category` (String): Category name (≤3 words)
- `Description` (String): Detailed description (10-50 words)
- `Count` (Number): Initialize to 0
- `IsOperational` (Boolean): Set to `false`
- `CreatedAt` (String): ISO timestamp
- `LastUpdated` (String): ISO timestamp
- `Source` (String): Set to "manual"

### Creating Operational Categories

For operational categories, include additional fields:
- `IsOperational` (Boolean): Set to `true`
- `Interval` (Number): Time window in minutes (e.g., 5)
- `Threshold` (Number): Alert threshold count (e.g., 3)
- `WindowStartTime` (String): ISO timestamp of current window start

This allows you to pre-define categories that are important to your business without waiting for the AI to encounter and create them.

## Features

This solution provides two main features that can be deployed independently or together:

**Message Categorizer (`enableCategorizer`)**: AI-powered categorization of inbound WhatsApp messages for customer insights and operational monitoring.

**WhatsApp Metrics Dashboard (`enableCloudWatchMetrics`)**: Real-time CloudWatch metrics and dashboard for WhatsApp message flow monitoring.

## Understanding the Message Categorizer

The AI-powered categorizer provides aggregate trend analysis and operational pattern detection. It excels at identifying trending topics and detecting issue spikes without storing PII.

**Key Capabilities**: Privacy-first analytics, zero-integration setup, near real-time monitoring

**Important Limitations**: Single-message context only (no conversation history), AI-generated categories may need tuning, no user-level tracking

**📖 For detailed guidance including limitations, use cases, and best practices, see [CATEGORIZER-GUIDE.md](docs/CATEGORIZER-GUIDE.md)**

## WhatsApp Metrics Dashboard

When `enableCloudWatchMetrics` is set to `true`, the solution deploys a comprehensive CloudWatch dashboard that provides real-time visibility into your WhatsApp message operations.

![CloudWatch Dashboard](images/CloudWatch%20Dashboard%20-%20Operational%20Analytics.png)

### Metrics Collected

The metrics Lambda function processes WhatsApp webhook events and records the following CloudWatch metrics in the `EUM-WhatsApp` namespace:

#### Outbound Message Status Metrics
- **Messages-Sent**: Count of messages successfully sent to WhatsApp
- **Messages-Delivered**: Count of messages delivered to recipients
- **Messages-Read**: Count of messages read by recipients
- **Messages-Failed**: Count of messages that failed to send
- **Messages-Failed-Marketing-Stopped**: Count of failures due to users stopping marketing messages
- **Messages-Failed-Other**: Count of other types of message failures

#### Inbound Message Type Metrics
- **Messages-Inbound-Total**: Total count of all inbound messages
- **Messages-Inbound-Text**: Count of text messages received
- **Messages-Inbound-Audio**: Count of audio messages received
- **Messages-Inbound-Image**: Count of image messages received
- **Messages-Inbound-Video**: Count of video messages received
- **Messages-Inbound-Document**: Count of document messages received
- **Messages-Inbound-Unsupported**: Count of unsupported/deleted messages

### Dashboard Widgets

| Widget | Type | Metrics | Purpose |
|--------|------|---------|---------|
| **Message Flow** | Time Series | Inbound Total, Sent, Delivered, Read | Monitor overall activity and patterns |
| **Outbound Status** | Single Value | Sent, Delivered, Read, Failed | Quick delivery performance check |
| **Inbound Types** | Single Value | Text, Audio, Image, Video, Document | Understand content types received |
| **Delivery Rate** | Time Series | (Delivered/Sent) × 100 | Track delivery success percentage |
| **Read Rate** | Time Series | (Read/Delivered) × 100 | Measure customer engagement |
| **Failed Messages** | Time Series | Total Failed, Marketing Stopped, Other | Identify and troubleshoot failures |
| **Lambda Performance** | Time Series | Invocations, Errors, Duration | Monitor metrics processing health |

### WhatsApp Webhook Event Processing

The metrics Lambda function processes different types of WhatsApp webhook events:

#### Message Status Updates
Processes status notifications for outbound messages:
```json
{
  "statuses": [{
    "id": "message_id",
    "status": "sent|delivered|read|failed",
    "timestamp": "timestamp",
    "recipient_id": "phone_number",
    "errors": [{"code": 131050, "title": "Marketing stopped"}]
  }]
}
```

#### Inbound Messages
Processes incoming messages from customers:
```json
{
  "messages": [{
    "from": "phone_number",
    "id": "message_id",
    "type": "text|audio|image|video|document|unsupported",
    "timestamp": "timestamp"
  }]
}
```

### Dashboard Access

After deployment, access the dashboard via **AWS Console**: Navigate to CloudWatch → Dashboards → `{StackName}-WhatsApp-Metrics`

### Monitoring and Alerting

You can set up CloudWatch alarms based on these metrics. Consider alerting on high failure rates or low delivery percentages to catch issues early. See [CloudWatch Alarms documentation](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/AlarmThatSendsEmail.html) for configuration details.

### Cost Considerations

The metrics dashboard incurs minimal costs:
- **CloudWatch Metrics**: $0.30 per metric per month (first 10,000 metrics free)
- **Dashboard**: $3.00 per dashboard per month
- **Lambda Execution**: Minimal cost for processing webhook events
- **Data Storage**: CloudWatch retains metrics for 15 months by default

For high-volume environments, consider:
- Adjusting metric retention periods
- Using metric filters to reduce data points
- Implementing sampling for very high-frequency events

## Configuration

Update the `config.json` file with your specific values:

```json
{
  "bedrockModelId": "us.amazon.nova-micro-v1:0",
  "bedrockRegion": "<YOUR_REGION>", 
  "existingWhatsappSnsTopicArn": "arn:aws:sns:<YOUR_REGION>:<YOUR_ACCOUNT_ID>:whatsapp-events",
  "defaultOperationalInterval": 5,
  "defaultOperationalThreshold": 2,
  "verboseLogging": true,
  "enableCategorizer": true,
  "enableCloudWatchMetrics": true,
  "dashboardUpdatePeriodMinutes": 5
}
```

### Configuration Parameters

- **bedrockModelId**: Amazon Bedrock model for AI classification (only used if enableCategorizer is true)
  - **Nova Micro** (`us.amazon.nova-micro-v1:0`): Most cost-effective, good for high-volume processing with acceptable accuracy
  - **Nova Lite** (`us.amazon.nova-lite-v1:0`): Better accuracy and reasoning, recommended for complex categorization needs
  - Choose based on your requirements: Micro for speed/cost, Lite for improved accuracy
- **bedrockRegion**: AWS region where Bedrock model is available (only used if enableCategorizer is true)
- **existingWhatsappSnsTopicArn**: ARN of your existing WhatsApp SNS topic
- **defaultOperationalInterval**: Time window in minutes for operational monitoring (default: 5, only used if enableCategorizer is true)
- **defaultOperationalThreshold**: Alert threshold count for operational categories (default: 2, only used if enableCategorizer is true)
- **verboseLogging**: Enable detailed logging for debugging (default: true, set to false for production, only used if enableCategorizer is true)
- **enableCategorizer**: Deploy the AI-powered message categorization feature (default: true)
- **enableCloudWatchMetrics**: Deploy the WhatsApp metrics dashboard and Lambda function (default: true)
- **dashboardUpdatePeriodMinutes**: Dashboard widget update frequency in minutes (default: 5, only used if enableCloudWatchMetrics is true)

### Feature Configuration

You can deploy either feature independently or both together:

#### Categorizer Only
```json
{
  "existingWhatsappSnsTopicArn": "arn:aws:sns:<YOUR_REGION>:<YOUR_ACCOUNT_ID>:whatsapp-events",
  "enableCategorizer": true,
  "enableCloudWatchMetrics": false,
  "bedrockModelId": "us.amazon.nova-micro-v1:0",
  "bedrockRegion": "<YOUR_REGION>"
}
```

#### Metrics Dashboard Only
```json
{
  "existingWhatsappSnsTopicArn": "arn:aws:sns:<YOUR_REGION>:<YOUR_ACCOUNT_ID>:whatsapp-events",
  "enableCategorizer": false,
  "enableCloudWatchMetrics": true
}
```

#### Both Features (Full Solution)
```json
{
  "existingWhatsappSnsTopicArn": "arn:aws:sns:<YOUR_REGION>:<YOUR_ACCOUNT_ID>:whatsapp-events",
  "enableCategorizer": true,
  "enableCloudWatchMetrics": true,
  "bedrockModelId": "us.amazon.nova-micro-v1:0",
  "bedrockRegion": "<YOUR_REGION>"
}
```

**Important**: Replace `existingWhatsappSnsTopicArn` with the ARN of your existing WhatsApp SNS topic. The solution will subscribe to this topic to receive messages for categorization.



### Logging Configuration

**Verbose Logging** (`verboseLogging: true`): Full event payloads, DynamoDB scans, AI prompts/responses. Use for development and debugging.

**Minimal Logging** (`verboseLogging: false`): Messages processed, actions taken, alarms, errors only. Recommended for production to reduce costs.

### System Prompt Customization

The AI categorization behavior is controlled by a system prompt stored in `prompts/system-prompt.txt`. This prompt is deployed to AWS Systems Manager Parameter Store and can be updated without redeploying the Lambda function.

The prompt defines three actions and provides guidelines for:
- When to select existing categories
- When to update category descriptions
- When to create new categories
- Category naming conventions (≤3 words)
- Description requirements (10-50 words)

**To update the prompt after deployment:**
1. Edit the prompt in Parameter Store: `/inbound-message-analytics/system-prompt`
2. The Lambda function will use the updated prompt on the next invocation (cached for performance)

**To update the prompt before deployment:**
1. Edit `prompts/system-prompt.txt`
2. Redeploy the stack with `cdk deploy`

## Prerequisites

- AWS CLI configured with appropriate permissions
- Node.js 18+ installed
- AWS CDK CLI installed (`npm install -g aws-cdk`)
- Access to Amazon Bedrock Nova Micro model in your region

## Deployment

1. Install dependencies:
   ```bash
   npm install
   ```

2. Bootstrap CDK (if not done before):
   ```bash
   cdk bootstrap
   ```

3. Deploy the stack:
   ```bash
   cdk deploy
   ```

## WhatsApp Message Processing

### Message Format

The solution processes WhatsApp webhook messages with the following structure:

```json
{
  "whatsAppWebhookEntry": "{\"changes\":[{\"value\":{\"messages\":[{\"text\":{\"body\":\"Your message here\"}}]}}]}"
}
```

The Lambda function automatically extracts the message text from the nested webhook structure.

### Supported Message Types

- **Text Messages**: Processed and categorized
- **Other Types**: Skipped (audio, image, document, etc.)

## DynamoDB Table Structure

### Common Fields (All Categories)

| Field | Type | Description |
|-------|------|-------------|
| Category | String (PK) | Category name (≤3 words) |
| Description | String | Detailed description of what messages belong in this category |
| Count | Number | Message count for this category |
| CreatedAt | String | ISO timestamp of creation |
| LastUpdated | String | ISO timestamp of last update |
| Source | String | Source of categorization ("llm" or "manual") |
| IsOperational | Boolean | Whether this is an operational category |

### Regular Category Fields

| Field | Type | Description |
|-------|------|-------------|
| DescriptionUpdatedAt | String | When description was last improved by AI |
| DescriptionUpdateSource | String | Source of description updates ("llm") |

### Operational Category Fields

| Field | Type | Description |
|-------|------|-------------|
| Interval | Number | Time window duration in minutes |
| Threshold | Number | Alert threshold count |
| WindowStartTime | String | ISO timestamp when current time window started |

## Security

- **Encryption at Rest**: All data encrypted using customer-managed KMS key
- **Encryption in Transit**: SQS queues enforce HTTPS transport
- **Least Privilege**: Lambda function has minimal required permissions
- **Point-in-Time Recovery**: DynamoDB table backup enabled
- **Secure Parameter Storage**: System prompt stored in Parameter Store

## Testing

### Manual Testing

Test with a sample WhatsApp webhook message:

```bash
aws sns publish \
  --topic-arn "arn:aws:sns:<YOUR_REGION>:<YOUR_ACCOUNT_ID>:whatsapp-events" \
  --message '{
    "whatsAppWebhookEntry": "{\"changes\":[{\"value\":{\"messages\":[{\"text\":{\"body\":\"I love to dance every day\"}}]}}]}"
  }'
```

## Cleanup

To remove all resources:

```bash
cdk destroy
```

**Complete Cleanup**: All resources are configured with `RemovalPolicy.DESTROY` to ensure clean deletion:
- **KMS Key**: Will be deleted (7-30 day deletion window applies)
- **DynamoDB Table**: Will be deleted immediately including all data and backups
- **Lambda Functions**: Will be deleted immediately
- **SQS Queues**: Will be deleted immediately
- **CloudWatch Dashboard**: Will be deleted immediately
- **CloudWatch Metrics**: Will be retained according to CloudWatch's default retention (15 months)
- **CloudWatch Logs**: Will be deleted after the configured retention period (1 month)
- **SSM Parameters**: Will be deleted immediately

**Important Notes**:
- **Data Loss**: This will permanently delete all categorization data. Export DynamoDB data before cleanup if needed.
- **KMS Key Deletion**: The KMS key will be scheduled for deletion with a 7-30 day waiting period (AWS default is 30 days). During this period, the key cannot be used but deletion can be canceled if needed.
- **CloudWatch Metrics**: Historical metrics data will persist according to CloudWatch's retention policy even after stack deletion.
- **No Retained Resources**: Unlike many CDK stacks, this solution is designed for complete cleanup with no resources left behind.
