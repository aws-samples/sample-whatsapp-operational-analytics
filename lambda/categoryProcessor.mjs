// SPDX-License-Identifier: MIT-0
import dynamodbPkg from '@aws-sdk/client-dynamodb';
const { DynamoDBClient, QueryCommand } = dynamodbPkg;
import libDynamodbPkg from '@aws-sdk/lib-dynamodb';
const { DynamoDBDocument, UpdateCommand } = libDynamodbPkg;
import bedrockPkg from '@aws-sdk/client-bedrock-runtime';
const { BedrockRuntimeClient, InvokeModelCommand } = bedrockPkg;
import ssmPkg from '@aws-sdk/client-ssm';
const { SSMClient, GetParameterCommand } = ssmPkg;
import snsPkg from '@aws-sdk/client-sns';
const { SNSClient, PublishCommand } = snsPkg;

const dynamoDBClient = new DynamoDBClient({ region: process.env.AWS_REGION });
const ddbDocClient = DynamoDBDocument.from(dynamoDBClient);
const bedrock = new BedrockRuntimeClient({ region: process.env.BEDROCK_REGION });
const ssmClient = new SSMClient({ region: process.env.AWS_REGION });
const snsClient = new SNSClient({ region: process.env.AWS_REGION });

const { 
  CATEGORY_TABLE_NAME, 
  SYSTEM_PROMPT_PARAMETER, 
  ALARM_SNS_TOPIC_ARN,
  DEFAULT_OPERATIONAL_INTERVAL,
  DEFAULT_OPERATIONAL_THRESHOLD,
  VERBOSE_LOGGING 
} = process.env;

// Logging utility functions
const isVerbose = VERBOSE_LOGGING === 'true';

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

// Cache for system prompt to avoid repeated SSM calls
let systemPromptCache = null;

// Force cache refresh to always get latest prompt from SSM
// Updated: 2025-11-20 to clear cache and use v5 prompt
const FORCE_CACHE_REFRESH = true;

// DynamoDB Service Functions
async function query(queryParams) {
  try {
    const results = await ddbDocClient.query(queryParams);
    return results.Items;
  } catch (error) {
    console.error('DynamoDB.query: ', error);
    throw new Error(error.message);
  }
}

async function put(tableName, item) {
  const params = {
    TableName: tableName,
    Item: item,
  };

  try {
    const results = await ddbDocClient.put(params);
    return results;
  } catch (error) {
    console.error('DynamoDB.put: ', error);
    throw new Error(error.message);
  }
}

async function update(tableName, key, updateAttributes) {
  const updateExpression = [];
  const expressionAttributeValues = {};
  const expressionAttributeNames = {};

  for (const [attrKey, value] of Object.entries(updateAttributes)) {
    const attrName = `#${attrKey}`;
    const attrValue = `:${attrKey}`;
    updateExpression.push(`${attrName} = ${attrValue}`);
    expressionAttributeNames[attrName] = attrKey;
    expressionAttributeValues[attrValue] = value;
  }

  const params = {
    TableName: tableName,
    Key: key,
    UpdateExpression: `SET ${updateExpression.join(', ')}`,
    ExpressionAttributeNames: expressionAttributeNames,
    ExpressionAttributeValues: expressionAttributeValues,
    ReturnValues: 'UPDATED_NEW',
  };

  try {
    const results = await ddbDocClient.send(new UpdateCommand(params));
    return results.Attributes;
  } catch (error) {
    console.error('Error updating item in table with key', { tableName, key, error });
    throw new Error(error.message);
  }
}

async function incrementAttribute(tableName, key, attributeName) {
  const params = {
    TableName: tableName,
    Key: key,
    UpdateExpression: `SET #attr = if_not_exists(#attr, :zero) + :inc`,
    ExpressionAttributeNames: {
      '#attr': attributeName,
    },
    ExpressionAttributeValues: {
      ':inc': 1,
      ':zero': 0,
    },
    ReturnValues: 'UPDATED_NEW',
  };

  try {
    const result = await ddbDocClient.send(new UpdateCommand(params));
    return result.Attributes;
  } catch (error) {
    console.error('Error incrementing attribute in table for key', { attributeName, tableName, key, error });
    throw new Error(error.message);
  }
}

// SSM Service Function
async function getSystemPrompt() {
  if (systemPromptCache && !FORCE_CACHE_REFRESH) {
    return systemPromptCache;
  }

  try {
    const command = new GetParameterCommand({
      Name: SYSTEM_PROMPT_PARAMETER,
    });
    const response = await ssmClient.send(command);
    systemPromptCache = response.Parameter?.Value || '';
    logVerbose('Retrieved system prompt from SSM, length:', systemPromptCache.length);
    return systemPromptCache;
  } catch (error) {
    logError('Error getting system prompt from SSM:', error);
    logInfo('Falling back to environment variable system prompt');
    
    // Fallback to environment variable
    const fallbackPrompt = process.env.FALLBACK_SYSTEM_PROMPT;
    if (fallbackPrompt) {
      logVerbose('Successfully loaded fallback prompt from environment variable, length:', fallbackPrompt.length);
      return fallbackPrompt;
    }
    
    // This should never happen since CDK sets the environment variable
    logError('CRITICAL: No fallback system prompt found in environment variable');
    throw new Error('System prompt not available from SSM or environment variable');
  }
}

// SNS Alarm Function
async function publishAlarm(category, count, threshold, interval, windowStart) {
  const alarmPayload = {
    category: category,
    count: count,
    threshold: threshold,
    interval: interval,
    windowStart: windowStart,
    timestamp: new Date().toISOString(),
    message: `Threshold exceeded for ${category} category: ${count}/${threshold} messages in ${interval} minutes`
  };

  try {
    const command = new PublishCommand({
      TopicArn: ALARM_SNS_TOPIC_ARN,
      Message: JSON.stringify(alarmPayload),
      Subject: `Operational Alert: ${category} threshold exceeded`,
      MessageAttributes: {
        category: {
          DataType: 'String',
          StringValue: category
        },
        count: {
          DataType: 'Number',
          StringValue: count.toString()
        },
        threshold: {
          DataType: 'Number',
          StringValue: threshold.toString()
        }
      }
    });

    await snsClient.send(command);
    logInfo(`Alarm published for category: ${category}`);
  } catch (error) {
    logError('Error publishing alarm:', error);
  }
}

// Operational Category Management
async function handleOperationalCategory(tableName, category, now) {
  // CRITICAL: Always increment count first - this is the core metric
  // Even if subsequent operations fail, the message must be counted
  let incrementResult;
  try {
    incrementResult = await incrementAttribute(tableName, { Category: category }, 'Count');
    logInfo(`Count incremented for category: ${category}, new count: ${incrementResult.Count}`);
  } catch (error) {
    logError(`CRITICAL: Failed to increment count for ${category}:`, error);
    // Count increment is critical - if this fails, we should throw
    throw new Error(`Failed to increment count: ${error.message}`);
  }

  // Now get category data for operational logic
  let categoryData;
  try {
    const result = await ddbDocClient.get({
      TableName: tableName,
      Key: { Category: category }
    });
    categoryData = result.Item;
  } catch (error) {
    logError('Error getting category data for operational check:', error);
    // Count was already incremented, so just update timestamp and return
    try {
      await update(tableName, { Category: category }, { LastUpdated: now });
    } catch (updateError) {
      logError('Failed to update LastUpdated timestamp:', updateError);
    }
    return;
  }

  // Update timestamp for all categories
  try {
    await update(tableName, { Category: category }, { LastUpdated: now });
  } catch (error) {
    logError('Failed to update LastUpdated timestamp:', error);
    // Non-critical, continue processing
  }

  // If not operational, we're done (count already incremented)
  if (!categoryData || !categoryData.IsOperational) {
    return;
  }

  // Handle operational category time windows and alerting
  const interval = categoryData.Interval || parseInt(DEFAULT_OPERATIONAL_INTERVAL);
  const threshold = categoryData.Threshold || parseInt(DEFAULT_OPERATIONAL_THRESHOLD);
  const windowStartTime = categoryData.WindowStartTime || categoryData.CreatedAt;

  // Check if we're outside the time window
  const windowStart = new Date(windowStartTime);
  const windowEnd = new Date(windowStart.getTime() + (interval * 60 * 1000));
  const currentTime = new Date(now);

  let finalCount = incrementResult.Count;
  let newWindowStart = windowStartTime;

  if (currentTime > windowEnd) {
    // Outside window - reset count and start new window
    logInfo(`Resetting time window for operational category: ${category}`);
    finalCount = 1;
    newWindowStart = now;
    
    try {
      await update(tableName, { Category: category }, {
        Count: finalCount,
        WindowStartTime: newWindowStart,
        LastUpdated: now
      });
    } catch (error) {
      logError(`Failed to reset time window for ${category}:`, error);
      // Use incremented count as fallback
      finalCount = incrementResult.Count;
    }
  }

  // Check if threshold is reached or exceeded
  if (finalCount >= threshold) {
    logInfo(`Threshold reached for ${category}: ${finalCount}/${threshold}`);
    try {
      await publishAlarm(category, finalCount, threshold, interval, newWindowStart);
    } catch (error) {
      logError(`Failed to publish alarm for ${category}:`, error);
      // Don't throw - alarm failure shouldn't stop processing
    }
  }
}

// Bedrock Service Function
async function invokeModel(promptEnvelope) {
  const input = {
    body: JSON.stringify(promptEnvelope),
    contentType: 'application/json',
    accept: 'application/json',
    modelId: process.env.BEDROCK_MODEL_ID,
  };

  logVerbose('Bedrock input:', input);
  logInfo('Invoking Bedrock model:', process.env.BEDROCK_MODEL_ID);

  try {
    const bedrockCommand = new InvokeModelCommand(input);
    const bedrockResponse = await bedrock.send(bedrockCommand);
    const response = new TextDecoder().decode(bedrockResponse.body);
    logVerbose('Bedrock response:', JSON.parse(response));
    return JSON.parse(response);
  } catch (error) {
    console.error('Bedrock.invokeModel: ', error);
    throw new Error(error.message);
  }
}

// Main Lambda Handler
export const handler = async (event) => {
  logVerbose('Event received:', JSON.stringify(event, null, 2));

  const tableName = CATEGORY_TABLE_NAME;

  for (const record of event.Records) {
    let messageBody;

    try {
      const outerBody = JSON.parse(record.body);
      const snsMessage = JSON.parse(outerBody.Message);
      
      // Parse the WhatsApp webhook entry which is double-encoded JSON
      const whatsAppWebhookEntry = JSON.parse(snsMessage.whatsAppWebhookEntry);
      
      // Extract the message text from the WhatsApp webhook structure
      messageBody = '';
      if (whatsAppWebhookEntry.changes && whatsAppWebhookEntry.changes.length > 0) {
        const change = whatsAppWebhookEntry.changes[0];
        if (change.value && change.value.messages && change.value.messages.length > 0) {
          const message = change.value.messages[0];
          if (message.type === 'text' && message.text && message.text.body) {
            messageBody = message.text.body;
          }
        }
      }
      
      logVerbose('Processing message:', messageBody);
      logInfo('Processing message of length:', messageBody.length);
    } catch (err) {
      logError('Failed to parse message body:', err);
      logVerbose('Record body:', record.body);
      continue;
    }

    // Skip empty messages
    if (!messageBody.trim()) {
      logVerbose('Skipping empty message');
      continue;
    }

    let items;
    try {
      // Scan the table to get all categories
      const scanParams = {
        TableName: tableName,
      };
      const results = await ddbDocClient.scan(scanParams);
      items = results.Items || [];
      logVerbose(`Found ${items.length} total items in DynamoDB`);
      logVerbose('All items:', JSON.stringify(items, null, 2));
    } catch (err) {
      logError('DynamoDB scan error:', err);
      continue;
    }

    const realCats = items.filter((i) => i.Category !== 'Other');
    logVerbose(`Found ${realCats.length} real categories (excluding 'Other')`);
    logVerbose('Real categories:', JSON.stringify(realCats, null, 2));
    
    const now = new Date().toISOString();

    // Get system prompt from Parameter Store
    const systemPrompt = await getSystemPrompt();
    logVerbose('System prompt retrieved:', systemPrompt);

    // Format categories with descriptions for better matching
    const categoryList = realCats.map(cat => {
      const description = cat.Description ? ` (${cat.Description})` : '';
      return `${cat.Category}${description}`;
    }).join(', ');

    logVerbose('Formatted category list for LLM:', categoryList);
    logVerbose('Category list is empty:', categoryList === '');

    const userPrompt = `Existing categories: ${categoryList}
Message: "${messageBody}"

Return ONLY the JSON object, nothing else:`;

    logVerbose('Complete prompt being sent to LLM:');
    logVerbose('=== SYSTEM PROMPT ===');
    logVerbose(systemPrompt);
    logVerbose('=== USER PROMPT ===');
    logVerbose(userPrompt);
    logVerbose('=== END PROMPT ===');

    const envelope = {
      messages: [{ role: 'user', content: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
      inferenceConfig: {
        maxTokens: 1024,
        temperature: 0.3,
        topP: 0.9,
        stopSequences: [],
      },
    };

    let llm;
    try {
      llm = await invokeModel(envelope);
    } catch (e) {
      console.error('LLM invoke error:', e);
      continue;
    }

    let raw = '';
    if (llm.output && llm.output.message && llm.output.message.content) {
      // Converse API response format
      if (Array.isArray(llm.output.message.content)) {
        raw = llm.output.message.content.find((c) => c.text)?.text || '';
      } else {
        raw = llm.output.message.content;
      }
    } else if (llm.results && Array.isArray(llm.results) && llm.results.length > 0) {
      // Titan Text response format
      raw = llm.results[0].outputText || '';
    } else if (llm.message && llm.message.content) {
      // Claude response format
      if (Array.isArray(llm.message.content)) {
        raw = llm.message.content.find((c) => c.type === 'text')?.text || '';
      } else {
        raw = llm.message.content;
      }
    } else if (Array.isArray(llm.content)) {
      raw = llm.content.find((c) => c.type === 'text')?.text || '';
    } else {
      raw = llm.text || llm.content || '';
    }

    // Clean the response to extract JSON
    let cleanedResponse = raw.trim();

    // Remove markdown code blocks if present
    if (cleanedResponse.startsWith('```json')) {
      cleanedResponse = cleanedResponse.replace(/^```json\s*/, '').replace(/\s*```$/, '');
    } else if (cleanedResponse.startsWith('```')) {
      cleanedResponse = cleanedResponse.replace(/^```\s*/, '').replace(/\s*```$/, '');
    }

    // Try to extract JSON object if there's additional text
    const jsonMatch = cleanedResponse.match(/\{[^}]*"action"[^}]*\}/);
    if (jsonMatch) {
      cleanedResponse = jsonMatch[0];
    }

    let parsed;
    try {
      parsed = JSON.parse(cleanedResponse);
      console.log('Successfully parsed LLM response:', JSON.stringify(parsed, null, 2));
    } catch (err) {
      console.warn('Failed to parse LLM response. Falling back to "Other". Raw response:', raw);
      console.warn('Cleaned response that failed to parse:', cleanedResponse);
      await incrementAttribute(tableName, { Category: 'Other' }, 'Count');
      // Update the LastUpdated timestamp for the fallback "Other" category
      await update(tableName, { Category: 'Other' }, { LastUpdated: now });
      continue;
    }

    const { action, category, description, isOperational } = parsed;
    console.log(`Extracted values - action: ${action}, category: ${category}, description: ${description}, isOperational: ${isOperational}`);

    if (action === 'select') {
      console.log(`Attempting to select category: ${category}`);
      
      // CRITICAL: Validate that the category actually exists before selecting
      const existingCategory = realCats.find(cat => cat.Category === category);
      
      if (!existingCategory) {
        console.error(`VALIDATION ERROR: LLM returned "select" for non-existent category: ${category}`);
        console.log(`Converting to "create" action with description: ${description || 'Questions and inquiries about ' + category.toLowerCase()}`);
        
        // Convert to create action
        const newCategoryItem = {
          Category: category,
          Description: description || `Questions and inquiries about ${category.toLowerCase()}`,
          Count: 1,
          CreatedAt: now,
          LastUpdated: now,
          Source: 'llm',
          IsOperational: false, // Default to non-operational when LLM makes this mistake
        };

        console.log('Creating category from failed select:', JSON.stringify(newCategoryItem, null, 2));
        
        try {
          await ddbDocClient.put({
            TableName: tableName,
            Item: newCategoryItem
          });
          console.log('Category successfully created from validation error');
        } catch (error) {
          console.error('Error creating category:', error);
          throw error;
        }
        continue; // Move to next record
      }
      
      console.log(`Category exists, incrementing: ${category}`);
      
      // Check if category is missing operational fields
      const needsOperationalEvaluation = existingCategory && (
        existingCategory.IsOperational === undefined || 
        (existingCategory.IsOperational === undefined && 
         (category.toLowerCase().includes('technical') || 
          category.toLowerCase().includes('issue') || 
          category.toLowerCase().includes('problem') || 
          category.toLowerCase().includes('error') || 
          category.toLowerCase().includes('failure')))
      );
      
      if (needsOperationalEvaluation) {
        console.log('Category needs operational evaluation. Current fields:', { category, fields: Object.keys(existingCategory) });
        
        // Ask LLM to determine if this category should be operational
        const evaluationPrompt = `Category name: "${category}"

Is this an OPERATIONAL category (broken/failing things) or REGULAR category (questions/requests)?

OPERATIONAL = true: Login failures, payment errors, crashes, broken equipment, system outages
REGULAR = false: Questions, information requests, feedback, suggestions, general inquiries

Return ONLY: {"isOperational": true} OR {"isOperational": false}`;

        const evaluationEnvelope = {
          messages: [{ role: 'user', content: [{ text: evaluationPrompt }] }],
          inferenceConfig: {
            maxTokens: 512,
            temperature: 0.1,
            topP: 0.9,
            stopSequences: [],
          },
        };

        try {
          const evaluationResponse = await invokeModel(evaluationEnvelope);
          let evaluationRaw = '';
          
          if (evaluationResponse.output && evaluationResponse.output.message && evaluationResponse.output.message.content) {
            if (Array.isArray(evaluationResponse.output.message.content)) {
              evaluationRaw = evaluationResponse.output.message.content.find((c) => c.text)?.text || '';
            } else {
              evaluationRaw = evaluationResponse.output.message.content;
            }
          }
          
          // Clean and parse the evaluation response
          let cleanedEvaluation = evaluationRaw.trim();
          if (cleanedEvaluation.startsWith('```json')) {
            cleanedEvaluation = cleanedEvaluation.replace(/^```json\s*/, '').replace(/\s*```$/, '');
          } else if (cleanedEvaluation.startsWith('```')) {
            cleanedEvaluation = cleanedEvaluation.replace(/^```\s*/, '').replace(/\s*```$/, '');
          }
          
          const evaluationResult = JSON.parse(cleanedEvaluation);
          console.log('LLM evaluation for category:', { category, evaluationResult });
          
          if (evaluationResult.isOperational === true) {
            console.log(`Converting ${category} to operational category`);
            // Update the category to be operational (description comes from main prompt via update action)
            await update(tableName, { Category: category }, {
              IsOperational: true,
              Interval: parseInt(DEFAULT_OPERATIONAL_INTERVAL),
              Threshold: parseInt(DEFAULT_OPERATIONAL_THRESHOLD),
              WindowStartTime: now,
              CreatedAt: existingCategory.CreatedAt || now,
              LastUpdated: now
            });
          } else {
            console.log(`Keeping ${category} as regular category`);
            // Update to mark as non-operational (description comes from main prompt via update action)
            await update(tableName, { Category: category }, {
              IsOperational: false,
              CreatedAt: existingCategory.CreatedAt || now,
              LastUpdated: now
            });
          }
        } catch (error) {
          console.error('Error evaluating category operational status:', error);
          // Fallback: assume non-operational
          await update(tableName, { Category: category }, {
            IsOperational: false,
            CreatedAt: existingCategory.CreatedAt || now,
            LastUpdated: now
          });
        }
      }
      
      await handleOperationalCategory(tableName, category, now);
    } else if (action === 'update') {
      console.log(`Updating category description for: ${category} with new description: ${description}`);
      await handleOperationalCategory(tableName, category, now);
      // Update the description and metadata
      await update(tableName, { Category: category }, { 
        Description: description,
        DescriptionUpdatedAt: now,
        DescriptionUpdateSource: 'llm'
      });
    } else if (action === 'create') {
      console.log(`Attempting to create category: ${category}`);
      
      // CRITICAL: Validate that the category doesn't already exist before creating
      const existingCategory = realCats.find(cat => cat.Category === category);
      
      if (existingCategory) {
        console.error(`VALIDATION ERROR: LLM returned "create" for existing category: ${category}`);
        console.log(`Converting to "select" action for existing category`);
        
        // Convert to select action - just increment the existing category
        await handleOperationalCategory(tableName, category, now);
        continue; // Move to next record
      }
      
      console.log(`Category doesn't exist, creating: ${category} with description: ${description}, operational: ${isOperational}`);
      console.log('Full AI response:', JSON.stringify(parsed, null, 2));
      
      const newCategoryItem = {
        Category: category,
        Description: description || 'No description provided',
        Count: 1,
        CreatedAt: now,
        LastUpdated: now,
        Source: 'llm',
      };

      // Add operational fields if this is an operational category
      if (isOperational === true) {
        newCategoryItem.IsOperational = true;
        newCategoryItem.Interval = parseInt(DEFAULT_OPERATIONAL_INTERVAL);
        newCategoryItem.Threshold = parseInt(DEFAULT_OPERATIONAL_THRESHOLD);
        newCategoryItem.WindowStartTime = now;
        console.log(`Created operational category with interval: ${newCategoryItem.Interval}min, threshold: ${newCategoryItem.Threshold}`);
      } else {
        newCategoryItem.IsOperational = false;
      }

      console.log('New category item to be saved:', JSON.stringify(newCategoryItem, null, 2));
      
      // Use DynamoDB Document Client directly instead of custom put function
      const putParams = {
        TableName: tableName,
        Item: newCategoryItem
      };
      
      try {
        await ddbDocClient.put(putParams);
        console.log('Category successfully saved to DynamoDB');
      } catch (error) {
        console.error('Error saving category to DynamoDB:', error);
        throw error;
      }
    } else {
      console.log('Unknown action, falling back to "Other"');
      await incrementAttribute(tableName, { Category: 'Other' }, 'Count');
      // Update the LastUpdated timestamp for the fallback "Other" category
      await update(tableName, { Category: 'Other' }, { LastUpdated: now });
    }
  }

  return { statusCode: 200, message: 'Processing complete' };
};
