#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { InboundMessageAnalyticsStack } from './inbound-message-analytics-stack';

const app = new cdk.App();

new InboundMessageAnalyticsStack(app, 'InboundMessageAnalyticsStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
