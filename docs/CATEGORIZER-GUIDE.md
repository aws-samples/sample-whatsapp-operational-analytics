# Message Categorizer - Detailed Guide

This guide provides comprehensive information about the AI-powered message categorizer, including its capabilities, limitations, and best practices for success.

## What It Does Well

The message categorizer excels at:

- **Aggregate Trend Analysis**: Identifying trending topics across thousands of messages ("What are your users talking about")
- **Operational Pattern Detection**: Detecting spikes in issues ("5 X issues in 5 minutes indicates a real problem")
- **Privacy-First Analytics**: Providing insights without storing PII or tracking individual users
- **Zero-Integration Setup**: Works without modifying your existing chatbot code
- **Near Real-Time Monitoring**: Processes messages as they arrive for immediate insights

## Important Limitations

To set proper expectations, understand these limitations:

### 1. Single-Message Context Only
- **What This Means**: Each message is categorized independently without conversation history
- **Impact**: Follow-up messages lose context (e.g., "What about containers' session?" after "AI sessions" won't connect them)
- **Best For**: Single-message inquiries and simple questions
- **Not Ideal For**: Multi-turn conversations requiring dialogue context

### 2. AI-Generated Categories
- **What This Means**: The LLM creates categories dynamically based on message content
- **Impact**: Category names and structure may not perfectly match your expectations
- **Mitigation**: Review and customize the system prompt for your domain
- **Option**: Pre-define categories manually in DynamoDB to guide the AI

### 3. No User-Level Tracking
- **What This Means**: The system doesn't identify which users reported issues
- **Impact**: Cannot follow up with specific users or deduplicate same-user reports
- **Trade-off**: Privacy benefit (no PII stored) vs. individual user tracking
- **Note**: Same user can report the same issue multiple times, inflating counts

### 4. Requires Domain Tuning
- **What This Means**: The default prompt is generic and may need adjustment
- **Impact**: Initial categorization may not perfectly fit your business domain
- **Solution**: Iterate on the system prompt based on your actual message patterns
- **Expectation**: Plan for prompt refinement as you observe real-world results

## When to Use the Categorizer

### ✅ Good Use Cases

- High-volume environments where aggregate patterns matter more than individual messages
- Detecting operational issues through pattern recognition (multiple reports = real problem)
- Understanding topic trends without needing conversation context
- Privacy-sensitive environments where storing user identifiers isn't allowed
- Quick deployment scenarios where chatbot integration isn't feasible

### ❌ Not Recommended For

- Detailed conversation analysis requiring full dialogue context
- Individual user tracking and follow-up workflows
- Precise categorization where AI-generated categories must be perfect
- Low-volume environments where manual review is more practical
- Mission-critical categorization where accuracy is paramount

## Best Practices for Success

1. **Start with Pre-Defined Categories**: Manually create important categories in DynamoDB before relying on AI generation
2. **Customize the System Prompt**: Tailor the prompt in `prompts/system-prompt.txt` to your specific domain and terminology
3. **Set Realistic Thresholds**: Adjust operational thresholds based on your message volume (higher volume = higher thresholds)
4. **Monitor and Iterate**: Review categorization results regularly and refine the prompt as needed
5. **Combine with Dashboard**: Use categorizer insights alongside CloudWatch metrics for comprehensive monitoring
6. **Document Limitations**: Ensure your team understands what the categorizer can and cannot do

## Real-World Success Story

The AWS Summit Assistant successfully used this categorizer to:
- Monitor trending topics and questions throughout events
- Identify common attendee needs without storing personal information
- Provide event organizers with aggregate insights into attendee interests
- Detect repeated questions indicating unclear event information

The key to success was setting proper expectations: the categorizer provided valuable trend insights and operational monitoring, not perfect individual message classification.

## System Prompt Customization

The AI categorization behavior is controlled by a system prompt stored in `prompts/system-prompt.txt`. This prompt is deployed to AWS Systems Manager Parameter Store.

### Prompt Structure

The prompt defines three actions and provides guidelines for:
- When to select existing categories
- When to update category descriptions
- When to create new categories
- Category naming conventions (≤3 words)
- Description requirements (10-50 words)

### Updating the Prompt

**After deployment:**
1. Edit the prompt in Parameter Store: `/inbound-message-analytics/system-prompt`
2. The Lambda function will use the updated prompt on the next invocation (cached for performance)

**Before deployment:**
1. Edit `prompts/system-prompt.txt`
2. Redeploy the stack with `cdk deploy`

## Troubleshooting

### Categories Not Being Created
- Check CloudWatch logs for validation errors
- Verify system prompt is loaded correctly
- Ensure Bedrock model has proper permissions

### Wrong Categories Selected
- Review and refine system prompt
- Add more specific examples to the prompt
- Pre-define important categories in DynamoDB

### Too Many Duplicate Categories
- Strengthen category matching rules in prompt
- Use UPDATE action more frequently
- Consolidate similar categories manually

For additional support, refer to the main [README.md](README.md) for architecture details and configuration options.
