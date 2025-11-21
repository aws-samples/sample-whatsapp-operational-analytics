# Inbound Message Analytics CDK

This AWS CDK project deploys a comprehensive solution for categorizing inbound WhatsApp messages with AI-powered classification and operational monitoring. The solution provides both detailed analytics for customer insights and real-time alerting for operational issues.

## Table of Contents

- [Use Cases](#use-cases)
- [Architecture](#architecture)
- [How It Works](#how-it-works)
- [Customer Analytics](#customer-analytics)
- [Operational Monitoring](#operational-monitoring)
- [Manual Category Management](#manual-category-management)
- [Features](#features)
- [WhatsApp Metrics Dashboard](#whatsapp-metrics-dashboard)
- [Configuration](#configuration)
- [Prerequisites](#prerequisites)
- [Deployment](#deployment)
- [WhatsApp Message Processing](#whatsapp-message-processing)
- [DynamoDB Table Structure](#dynamodb-table-structure)
- [System Prompt Management](#system-prompt-management)
- [Security](#security)
- [Testing](#testing)
- [Cleanup](#cleanup)

## Demo

![WhatsApp Analytics Demo](WhatsApp-Analytics-Demo.gif)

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

![Architecture Diagram](architecture-diagram.png)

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
3. The Lambda function:
   - Extracts message text from WhatsApp webhook payload structure
   - Retrieves the system prompt from Parameter Store
   - Scans existing categories from DynamoDB
   - Uses Amazon Bedrock Nova Micro to classify the message with three possible actions:
     - **Select**: Message fits existing category perfectly
     - **Update**: Message fits existing category but description can be improved
     - **Create**: Message requires a new category with description
   - Updates category counts, descriptions, and metadata accordingly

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

### What It Does Well

The message categorizer excels at:

- **Aggregate Trend Analysis**: Identifying trending topics across thousands of messages ("What are your users talking about")
- **Operational Pattern Detection**: Detecting spikes in issues ("5 X issues in 5 minutes indicates a real problem")
- **Privacy-First Analytics**: Providing insights without storing PII or tracking individual users
- **Zero-Integration Setup**: Works without modifying your existing chatbot code
- **Near Real-Time Monitoring**: Processes messages as they arrive for immediate insights

### Important Limitations

To set proper expectations, understand these limitations:

#### 1. Single-Message Context Only
- **What This Means**: Each message is categorized independently without conversation history
- **Impact**: Follow-up messages lose context (e.g., "What about containers' session?" after "AI sessions" won't connect them)
- **Best For**: Single-message inquiries and simple questions
- **Not Ideal For**: Multi-turn conversations requiring dialogue context

#### 2. AI-Generated Categories
- **What This Means**: The LLM creates categories dynamically based on message content
- **Impact**: Category names and structure may not perfectly match your expectations
- **Mitigation**: Review and customize the system prompt for your domain (see [System Prompt Customization](#system-prompt-customization))
- **Option**: Pre-define categories manually in DynamoDB to guide the AI (see [Manual Category Management](#manual-category-management))

#### 3. No User-Level Tracking
- **What This Means**: The system doesn't identify which users reported issues
- **Impact**: Cannot follow up with specific users or deduplicate same-user reports
- **Trade-off**: Privacy benefit (no PII stored) vs. individual user tracking
- **For**: Same user can report the same issue multiple times, inflating counts

#### 4. Requires Domain Tuning
- **What This Means**: The default prompt is generic and may need adjustment
- **Impact**: Initial categorization may not perfectly fit your business domain
- **Solution**: Iterate on the system prompt based on your actual message patterns
- **Expectation**: Plan for prompt refinement as you observe real-world results

### When to Use the Categorizer

✅ **Good Use Cases:**
- High-volume environments where aggregate patterns matter more than individual messages
- Detecting operational issues through pattern recognition (multiple reports = real problem)
- Understanding topic trends without needing conversation context
- Privacy-sensitive environments where storing user identifiers isn't allowed
- Quick deployment scenarios where chatbot integration isn't feasible

❌ **Not Recommended For:**
- Detailed conversation analysis requiring full dialogue context
- Individual user tracking and follow-up workflows
- Precise categorization where AI-generated categories must be perfect
- Low-volume environments where manual review is more practical
- Mission-critical categorization where accuracy is paramount

### Best Practices for Success

1. **Start with Pre-Defined Categories**: Manually create important categories in DynamoDB before relying on AI generation
2. **Customize the System Prompt**: Tailor the prompt in `prompts/system-prompt.txt` to your specific domain and terminology
3. **Set Realistic Thresholds**: Adjust operational thresholds based on your message volume (higher volume = higher thresholds)
4. **Monitor and Iterate**: Review categorization results regularly and refine the prompt as needed
5. **Combine with Dashboard**: Use categorizer insights alongside CloudWatch metrics for comprehensive monitoring
6. **Document Limitations**: Ensure your team understands what the categorizer can and cannot do

### Real-World Success Story

The AWS Summit Assistant successfully used this categorizer to:
- Monitor trending topics and questions throughout events
- Identify common attendee needs without storing personal information
- Provide event organizers with aggregate insights into attendee interests
- Detect repeated questions indicating unclear event information

The key to success was setting proper expectations: the categorizer provided valuable trend insights and operational monitoring, not perfect individual message classification.

## WhatsApp Metrics Dashboard

When `enableCloudWatchMetrics` is set to `true`, the solution deploys a comprehensive CloudWatch dashboard that provides real-time visibility into your WhatsApp message operations.

![CloudWatch Dashboard](CloudWatch%20Dashboard%20-%20Operational%20Analytics.png)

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

The CloudWatch dashboard includes the following widgets:

#### 1. WhatsApp Message Flow (Time Series)
- **Purpose**: Overview of message volume over time
- **Metrics**: Inbound Total, Sent, Delivered, Read
- **View**: Time series chart with 5-minute periods
- **Use Case**: Monitor overall message activity and identify patterns

#### 2. Outbound Message Status (Single Value)
- **Purpose**: Real-time summary of outbound message statuses
- **Metrics**: Sent, Delivered, Read, Failed counts
- **View**: Single value display with 5-minute period
- **Use Case**: Quick status check of message delivery performance

#### 3. Inbound Message Types (Single Value)
- **Purpose**: Real-time breakdown of inbound message types
- **Metrics**: Text, Audio, Image, Video, Document, Unsupported counts
- **View**: Single value display with 5-minute period
- **Use Case**: Understand content types customers are sending

#### 4. Message Delivery Rate (Time Series)
- **Purpose**: Calculate and display delivery success rate
- **Formula**: (Messages Delivered / Messages Sent) × 100
- **View**: Time series chart showing percentage over time
- **Use Case**: Monitor delivery performance and identify issues

#### 5. Message Read Rate (Time Series)
- **Purpose**: Calculate and display read engagement rate
- **Formula**: (Messages Read / Messages Delivered) × 100
- **View**: Time series chart showing percentage over time
- **Use Case**: Measure customer engagement with your messages

#### 6. Failed Messages Breakdown (Time Series)
- **Purpose**: Analyze failure patterns and reasons
- **Metrics**: Total Failed, Marketing Stopped, Other Failures
- **View**: Stacked time series chart
- **Use Case**: Identify and troubleshoot delivery issues

#### 7. WhatsApp Metrics Lambda Performance (Time Series)
- **Purpose**: Monitor the metrics processing Lambda function
- **Metrics**: Invocations, Errors, Duration
- **View**: Time series chart with 5-minute periods
- **Use Case**: Ensure metrics collection is working properly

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

### Adjusting Defaults for Your Use Case

Consider modifying the default configuration based on your specific requirements:

- **High-Volume Environments**: Increase `defaultOperationalThreshold` to 10-20 to reduce alert noise
- **Critical Systems**: Decrease `defaultOperationalInterval` to 1-2 minutes for faster detection
- **Low-Volume Environments**: Increase `defaultOperationalInterval` to 15-30 minutes to avoid false positives
- **Emergency Services**: Set very low thresholds (1-2 messages) with short intervals (1 minute)
- **Business Hours Only**: Consider implementing time-based filtering in the Lambda function

### Logging Configuration

The solution supports configurable logging levels to balance debugging visibility with operational efficiency:

#### Verbose Logging (verboseLogging: true)
**Recommended for**: Development, testing, and troubleshooting environments

**Logs include**:
- Complete event payloads and message structures
- Full DynamoDB scan results with all category data
- Complete system prompts and user prompts sent to AI
- Detailed Bedrock request/response information
- Step-by-step category evaluation processes
- All intermediate processing steps and data transformations

#### Minimal Logging (verboseLogging: false)
**Recommended for**: Production environments to reduce log volume and costs

**Logs include**:
- Messages being processed (always shown for audit trail)
- Category actions taken (select/update/create operations)
- Operational alarms and threshold notifications
- System errors and critical issues
- System prompt fallback notifications
- Database operation results

#### Production Recommendations
- Set `verboseLogging: false` for production deployments
- Monitor CloudWatch logs for operational insights without excessive detail
- Enable verbose logging temporarily for troubleshooting specific issues
- Consider log retention policies to manage storage costs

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

## System Prompt Management

The system prompt is stored in AWS Systems Manager Parameter Store at `/inbound-message-analytics/system-prompt`. This allows for:

- **Runtime Updates**: Change categorization behavior without redeploying code
- **Version Control**: Parameter Store maintains version history
- **Environment Separation**: Different prompts for different environments
- **Cost Effective**: Minimal cost for parameter storage and retrieval

### Current Prompt Features

The system prompt includes:
- Three-action framework (select, update, create)
- Category naming guidelines (≤3 words)
- Description requirements (10-50 words)
- Instructions for description improvement
- JSON response format requirements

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

**Data Export** (if needed before cleanup):
```bash
# Export DynamoDB table data
aws dynamodb scan --table-name <CategoryTableName> --output json > categories-backup.json

# Export CloudWatch metrics (optional)
aws logs export-task --log-group-name /aws/lambda/<LambdaFunctionName> --from 1640995200000 --to 1672531200000 --destination <S3Bucket>
```
