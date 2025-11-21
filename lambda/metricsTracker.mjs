// metricsTracker.mjs

import { CloudWatchClient, PutMetricDataCommand } from '@aws-sdk/client-cloudwatch';

// Constants
const METRIC_NAMESPACE = 'EUM-WhatsApp';
const cloudWatch = new CloudWatchClient({});

// Logging utility functions
const isVerbose = process.env.VERBOSE_LOGGING === 'true';

function logVerbose(...args) {
  if (isVerbose) {
    console.log(...args);
  }
}

function logInfo(...args) {
  console.log(...args);
}

function logError(...args) {
  console.error(...args);
}

// Lambda Handler
export const handler = async (event, context) => {
  logVerbose('Event received:', JSON.stringify(event, null, 2));
  logVerbose('Verbose logging enabled:', isVerbose);

  try {
    for (const record of event.Records) {
      try {
        logVerbose('Processing SNS record:', JSON.stringify(record, null, 2));
        
        const snsMessage = JSON.parse(record.Sns.Message);
        logVerbose('Parsed SNS message:', JSON.stringify(snsMessage, null, 2));
        
        const webhookEntry = JSON.parse(snsMessage.whatsAppWebhookEntry);
        logVerbose('Parsed WhatsApp webhook entry:', JSON.stringify(webhookEntry, null, 2));

        // Check if we have the expected structure
        if (!webhookEntry?.changes?.length) {
          logError('Invalid message structure - no changes array');
          continue;
        }

        const messageValue = webhookEntry.changes[0]?.value;
        if (!messageValue) {
          logError('Invalid message structure - no value object');
          continue;
        }

        logVerbose('Processing message value:', JSON.stringify(messageValue, null, 2));

        // Process status updates (outbound message statuses)
        if (messageValue.statuses) {
          logInfo('Processing status updates, count:', messageValue.statuses.length);
          
          for (const status of messageValue.statuses) {
            logVerbose('Processing status:', JSON.stringify(status, null, 2));
            
            switch (status.status) {
              case 'sent':
                logInfo('Recording sent message metric');
                await putMetric('Messages-Sent', 1);
                break;
              case 'delivered':
                logInfo('Recording delivered message metric');
                await putMetric('Messages-Delivered', 1);
                break;
              case 'read':
                logInfo('Recording read message metric');
                await putMetric('Messages-Read', 1);
                break;
              case 'failed':
                logInfo('Recording failed message metric');
                await putMetric('Messages-Failed', 1);
                // Track specific failure reasons if available
                if (status.errors && status.errors.length > 0) {
                  logVerbose('Processing failure errors:', JSON.stringify(status.errors, null, 2));
                  for (const error of status.errors) {
                    if (error.code === 131050) {
                      logInfo('Recording marketing stopped failure metric');
                      await putMetric('Messages-Failed-Marketing-Stopped', 1);
                    } else {
                      logInfo('Recording other failure metric, error code:', error.code);
                      await putMetric('Messages-Failed-Other', 1);
                    }
                  }
                }
                break;
              default:
                logVerbose('Unknown status type:', status.status);
            }
          }
          continue;
        }

        // Process inbound messages with type breakdown
        if (messageValue.messages) {
          logInfo('Processing inbound messages, count:', messageValue.messages.length);
          
          for (const msg of messageValue.messages) {
            logVerbose('Processing message:', JSON.stringify(msg, null, 2));
            
            // Handle unsupported/deleted messages
            if (msg.type === 'unsupported') {
              logInfo('Recording unsupported message metric');
              await putMetric('Messages-Inbound-Unsupported', 1);
              continue;
            }

            // Handle regular message types
            const type = msg.type || 'unknown';
            const metricName = `Messages-Inbound-${type.charAt(0).toUpperCase()}${type.slice(1)}`;
            logInfo('Recording inbound message metric:', metricName);
            await putMetric(metricName, 1);
            
            // Also track total inbound messages
            await putMetric('Messages-Inbound-Total', 1);
          }
        }
      } catch (error) {
        logError('Error processing record:', error);
        logVerbose('Record that caused error:', JSON.stringify(record, null, 2));
        continue;
      }
    }
    
    logInfo('Metrics processing complete');
    return { statusCode: 200, message: 'Metrics processing complete' };
  } catch (error) {
    logError('Fatal error:', error);
    throw error;
  }
};

/**
 * Put a metric to CloudWatch
 * @param {string} metricName - Name of the metric
 * @param {number} value - Value of the metric
 * @returns {Promise<void>}
 */
async function putMetric(metricName, value) {
  const command = new PutMetricDataCommand({
    Namespace: METRIC_NAMESPACE,
    MetricData: [
      {
        MetricName: metricName,
        Value: value,
        Unit: 'Count',
        Timestamp: new Date(),
      },
    ],
  });

  try {
    await cloudWatch.send(command);
    console.info(`Successfully recorded metric: ${metricName}`);
  } catch (error) {
    console.error('Error recording metric:', { metricName, error });
    throw error;
  }
}
