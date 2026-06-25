/**
 * GEO Audit Tool — Express Server
 * 
 * Endpoints:
 * - GET  /                        → Dashboard UI
 * - POST /api/audit               → Start a new audit
 * - GET  /api/audit/:id/stream    → SSE stream for real-time progress
 * - GET  /api/audit/:id/results   → Get final results
 * - POST /api/validate-key        → Test if an API key works
 * - GET  /api/providers           → List available provider configs
 */

const express = require('express');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { generatePrompts } = require('./lib/promptEngine');
const { PROVIDER_REGISTRY, detectProviders, queryProvider, runAudit } = require('./lib/aiQuerier');
const { analyzeResponses } = require('./lib/responseAnalyzer');
const { saveAudit, getHistory, createUser, getUserByEmail, getUserById, getUserByToken, updateUserSettings, createSchedule, getSchedulesByUser, deleteSchedule } = require('./lib/db');
const { auditWebsite } = require('./lib/websiteAuditor');
const { auditQueue } = require('./lib/queue');
const { Job } = require('bullmq');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-geo-audit-key-for-dev';

// Middleware for authenticating JWT (Dashboard UI)
function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: 'No token provided' });
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// Middleware for Public API (Permanent Bearer Token)
function verifyApiToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: 'No API token provided' });
  const token = authHeader.split(' ')[1];
  const user = getUserByToken(token);
  if (!user) return res.status(401).json({ error: 'Invalid API token' });
  req.user = { id: user.id };
  next();
}

const app = express();
app.set('trust proxy', 1); // Required for express-rate-limit behind Render's load balancer
const PORT = process.env.PORT || 3000;

// Basic Security Headers
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: null,  // Do NOT force HTTP→HTTPS upgrade (breaks local dev)
    },
  },
}));

// Rate Limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per `window`
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests from this IP. Please try again later.' }
});

// Apply rate limiting specifically to /api/ routes
app.use('/api/', apiLimiter);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// In-memory audit store
const audits = new Map();

/**
 * GET /api/providers — return provider registry info (no keys)
 */
app.get('/api/providers', (req, res) => {
  const providers = {};
  for (const [id, config] of Object.entries(PROVIDER_REGISTRY)) {
    providers[id] = {
      name: config.name,
      icon: config.icon,
      models: config.models,
      defaultModel: config.defaultModel,
      rpmLimit: config.rpmLimit
    };
  }
  res.json(providers);
});

// ==========================================
// AUTHENTICATION & SETTINGS
// ==========================================

app.post('/api/auth/register', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    const existing = getUserByEmail(email);
    if (existing) return res.status(400).json({ error: 'Email already in use' });
    const hash = await bcrypt.hash(password, 10);
    const user = createUser(email, hash);
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, apiToken: user.apiToken });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = getUserByEmail(email);
    if (!user) return res.status(400).json({ error: 'Invalid credentials' });
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(400).json({ error: 'Invalid credentials' });
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, agencyName: user.agency_name, logoUrl: user.logo_url, apiToken: user.api_token });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/auth/settings', verifyToken, (req, res) => {
  const { agencyName, logoUrl } = req.body;
  try {
    updateUserSettings(req.user.id, agencyName, logoUrl);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ==========================================
// PUBLIC API
// ==========================================

app.post('/api/v1/audit', verifyApiToken, async (req, res) => {
  const { apiKeys, industry, productType, brand, competitors, runsPerPrompt = 1, businessType = 'software' } = req.body;
  if (!apiKeys || !industry || !brand) return res.status(400).json({ error: 'Missing required fields' });
  
  const providers = detectProviders(apiKeys);
  if (providers.length === 0) return res.status(400).json({ error: 'No valid providers' });

  const prompts = generatePrompts({ industry, productType: productType || industry, brand, competitors: competitors || [], businessType });
  
  try {
    const results = await runAudit({
      prompts, providers, runsPerPrompt, onProgress: () => {} // Silent
    });
    const analysis = analyzeResponses(results, brand, competitors || []);
    
    try {
      saveAudit('api_' + Date.now(), req.user.id, brand, industry, analysis.summary.visibilityScore, analysis.shareOfVoice[brand]?.percentage || 0, analysis.sentiment[brand]?.positive || 0);
    } catch(e) {}
    
    res.json(analysis);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ==========================================
// DASHBOARD API
// ==========================================

/**
 * POST /api/validate-key — quick test if an API key works
 */
app.post('/api/validate-key', async (req, res) => {
  const { providerId, apiKey } = req.body;
  const providerConfig = PROVIDER_REGISTRY[providerId];

  if (!providerConfig) {
    return res.json({ valid: false, error: 'Unknown provider' });
  }

  try {
    const provider = { ...providerConfig, id: providerId, apiKey };
    const result = await queryProvider(provider, 'Say hello in exactly 3 words.');
    res.json({ valid: true, model: result.model, snippet: result.content.slice(0, 60) });
  } catch (err) {
    res.json({ valid: false, error: err.message.slice(0, 150) });
  }
});

/**
 * POST /api/audit — start a new audit
 */
app.post('/api/audit', verifyToken, async (req, res) => {
  const { apiKeys, industry, productType, brand, competitors, runsPerPrompt = 2, businessType = 'software' } = req.body;

  if (!apiKeys || Object.keys(apiKeys).length === 0) {
    return res.status(400).json({ error: 'No API keys provided. Add at least one provider key.' });
  }
  if (!industry || !brand) {
    return res.status(400).json({ error: 'Industry and brand name are required.' });
  }

  const providers = detectProviders(apiKeys);
  if (providers.length === 0) {
    return res.status(400).json({ error: 'No valid providers detected from the given API keys.' });
  }

  const prompts = generatePrompts({
    industry,
    productType: productType || industry,
    brand,
    competitors: competitors || [],
    businessType
  });

  try {
      const job = await auditQueue.add('run-audit', {
          userId: req.user.id,
          brand,
          competitors: competitors || [],
          providers,
          prompts,
          industry,
          runsPerPrompt
      });

      res.json({
          auditId: job.id,
          jobId: job.id,
          totalPrompts: prompts.length,
          totalProviders: providers.length,
          totalCalls: prompts.length * providers.length * runsPerPrompt,
          estimatedMinutes: Math.ceil((prompts.length * providers.length * runsPerPrompt * averageDelay(providers)) / 60000)
      });
  } catch (error) {
      res.status(500).json({ error: error.message });
  }
});

function averageDelay(providers) {
  return providers.reduce((sum, p) => sum + p.delayMs, 0) / providers.length;
}

/**
 * GET /api/audit/:id/stream — SSE endpoint for real-time progress
 */
app.get('/api/audit/:id/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');

  const jobId = req.params.id;
  let sentCount = 0;

  const interval = setInterval(async () => {
      try {
          const job = await Job.fromId(auditQueue, jobId);
          
          if (!job) {
              res.write(`data: ${JSON.stringify({ type: 'fatal_error', error: 'Job not found' })}\n\n`);
              return;
          }

          const state = await job.getState();
          const progress = job.progress;

          if (state === 'active' || state === 'waiting' || state === 'delayed') {
              if (Array.isArray(progress)) {
                  for (let i = sentCount; i < progress.length; i++) {
                      res.write(`data: ${JSON.stringify(progress[i])}\n\n`);
                  }
                  sentCount = progress.length;
              }
          } else if (state === 'completed') {
              // flush remaining progress
              if (Array.isArray(progress)) {
                  for (let i = sentCount; i < progress.length; i++) {
                      res.write(`data: ${JSON.stringify(progress[i])}\n\n`);
                  }
              }
              res.write(`data: ${JSON.stringify({ type: 'analysis_ready', analysis: job.returnvalue })}\n\n`);
              clearInterval(interval);
              res.end();
          } else if (state === 'failed') {
              res.write(`data: ${JSON.stringify({ type: 'fatal_error', error: job.failedReason })}\n\n`);
              clearInterval(interval);
              res.end();
          }
      } catch (err) {
          console.error(err);
      }
  }, 1000);

  req.on('close', () => {
      clearInterval(interval);
  });
});

/**
 * GET /api/audit/:id/results — get final analysis
 */
app.get('/api/audit/:id/results', async (req, res) => {
  try {
      const job = await Job.fromId(auditQueue, req.params.id);
      if (!job) return res.status(404).json({ error: 'Audit not found' });
      
      if (await job.getState() !== 'completed') {
          return res.json({ status: 'processing', message: 'Audit still in progress...' });
      }
      
      res.json(job.returnvalue);
  } catch (err) {
      res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/history/:brand — get trend data for a brand
 */
app.get('/api/history/:brand', verifyToken, (req, res) => {
  try {
    const history = getHistory(req.user.id, req.params.brand);
    res.json(history);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// NEW ENDPOINT: Website GEO Audit
app.post('/api/audit-website', async (req, res) => {
    try {
        const { url } = req.body;
        if (!url) return res.status(400).json({ error: 'Website URL is required' });
        
        console.log(`Starting website audit for: ${url}`);
        const auditResult = await auditWebsite(url);
        res.json(auditResult);
    } catch (error) {
        console.error('Website audit error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==========================================
// SCHEDULES API
// ==========================================

app.post('/api/schedules', verifyToken, async (req, res) => {
    try {
        const { apiKeys, industry, productType, brand, competitors, runsPerPrompt = 1, businessType = 'software', emailTo } = req.body;
        if (!apiKeys || !industry || !brand || !emailTo) return res.status(400).json({ error: 'Missing required fields' });
        
        const providers = detectProviders(apiKeys);
        if (providers.length === 0) return res.status(400).json({ error: 'No valid providers' });

        const prompts = generatePrompts({ industry, productType: productType || industry, brand, competitors: competitors || [], businessType });

        const scheduleId = 'sched_' + Date.now();
        const cronExpression = '0 8 * * 1'; // Every Monday at 8 AM

        // Add repeatable job to BullMQ
        await auditQueue.add('run-audit', {
            userId: req.user.id,
            brand,
            competitors: competitors || [],
            providers,
            prompts,
            industry,
            runsPerPrompt,
            isScheduled: true,
            emailTo
        }, {
            repeat: { pattern: cronExpression, jobId: scheduleId }
        });

        createSchedule(scheduleId, req.user.id, brand, industry, competitors || [], providers, prompts, runsPerPrompt, cronExpression, emailTo);

        res.json({ success: true, scheduleId });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/schedules', verifyToken, (req, res) => {
    try {
        const schedules = getSchedulesByUser(req.user.id);
        res.json(schedules);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.delete('/api/schedules/:id', verifyToken, async (req, res) => {
    try {
        // Remove from BullMQ
        const repeatableJobs = await auditQueue.getRepeatableJobs();
        const jobToRemove = repeatableJobs.find(job => job.id === req.params.id);
        if (jobToRemove) {
            await auditQueue.removeRepeatableByKey(jobToRemove.key);
        }
        
        deleteSchedule(req.params.id, req.user.id);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Fallback to index.html for SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n  🚀 GEO Audit Tool running at http://localhost:${PORT}\n`);
  console.log(`  Paste your API keys in the dashboard to get started.\n`);
  console.log(`  Supported providers:`);
  for (const [id, config] of Object.entries(PROVIDER_REGISTRY)) {
    console.log(`    ${config.icon} ${config.name} (${config.rpmLimit} RPM) — ${id}`);
  }
  console.log('');
});
