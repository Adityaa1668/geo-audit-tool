const { Queue, Worker } = require('bullmq');
const Redis = require('ioredis');
const { runAudit } = require('./aiQuerier'); 
const { analyzeResponses } = require('./responseAnalyzer');
const { saveAudit } = require('./db');
const nodemailer = require('nodemailer');

// Setup Resend Email (Live SMTP)
const transporter = nodemailer.createTransport({
    host: 'smtp.resend.com',
    secure: true,
    port: 465,
    auth: {
        user: 'resend',
        pass: process.env.RESEND_API_KEY || 're_placeholder_key' // Replace with actual API key in production
    }
});
console.log('✉️  Resend SMTP email transport configured for scheduled audits.');

// Connect to Redis (Local or Cloud like Upstash)
let rawUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
// Strip accidental quotes if user pasted them into Render env variables
rawUrl = rawUrl.replace(/^["']|["']$/g, '');

const isUpstash = rawUrl.includes('upstash.io');
const isSecure = rawUrl.startsWith('rediss://');

console.log(`🔌 Attempting to connect to Redis at: ${rawUrl.replace(/:[^:@]+@/, ':***@')} (Secure: ${isSecure})`);

const redisConnection = new Redis(rawUrl, {
    maxRetriesPerRequest: null,
    family: 0, // Helpful for some IPv6 environments like Render
    tls: isSecure ? { rejectUnauthorized: false } : undefined
});

// 1. Create the Queue
const auditQueue = new Queue('AuditQueue', { connection: redisConnection });

// 2. Create the Worker (This runs in the background)
const auditWorker = new Worker('AuditQueue', async (job) => {
    const { brand, competitors, providers, prompts, userId, industry, runsPerPrompt } = job.data;
    
    // We pass a progress callback to runAudit. 
    // Instead of sending SSE to the user directly, we update the Job's progress in Redis.
    const allProgress = [];
    const rawResponses = await runAudit({
        prompts, 
        providers, 
        runsPerPrompt: runsPerPrompt || 1,
        onProgress: async (progressData) => {
            allProgress.push(progressData);
            await job.updateProgress(allProgress);
        }
    });

    // Run the analysis on the raw data
    const analysis = analyzeResponses(rawResponses, brand, competitors || []);

    // Save to database
    try {
        saveAudit(
            job.id, 
            userId, 
            brand, 
            industry || 'General', 
            analysis.summary.visibilityScore, 
            analysis.shareOfVoice[brand]?.percentage || 0, 
            analysis.sentiment[brand]?.positive || 0
        );
    } catch(e) {
        console.error('Failed to save audit:', e.message);
    }

    // Check if this is a scheduled job (usually has `isScheduled` or repeatable flag)
    if (job.data.isScheduled && job.data.emailTo && transporter) {
        const message = {
            from: '"GEO Audit Bot" <bot@geoaudit.app>',
            to: job.data.emailTo,
            subject: `Weekly GEO Audit Results: ${brand}`,
            text: `Your weekly audit for ${brand} is complete!\n\nVisibility Score: ${analysis.summary.visibilityScore}/100\nShare of Voice: ${analysis.shareOfVoice[brand]?.percentage || 0}%\nPositive Sentiment: ${analysis.sentiment[brand]?.positive || 0}%\n\nLog in to your dashboard to view the full insights.`
        };
        try {
            await transporter.sendMail(message);
            console.log(`\n📧 Scheduled Audit Email sent to ${job.data.emailTo}`);
        } catch(e) {
            console.error('Failed to send email:', e.message);
        }
    }

    // The returned data is saved as the final job result
    return analysis;

}, { connection: redisConnection });

auditWorker.on('failed', (job, err) => {
    console.error(`Job ${job?.id} failed:`, err);
});

module.exports = { auditQueue };
