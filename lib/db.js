const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');

const dbPath = path.join(__dirname, '..', 'audit_data.db');
const db = new Database(dbPath);

// Initialize tables
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    agency_name TEXT,
    logo_url TEXT,
    api_token TEXT UNIQUE
  );

  -- We need to ensure audits table has user_id. For MVP, we will just try to add it.
  -- If it already exists, this will silently fail which is fine.
`);

try {
  db.exec(`ALTER TABLE audits ADD COLUMN user_id TEXT REFERENCES users(id)`);
} catch (e) {
  // Column might already exist
}

db.exec(`
  CREATE TABLE IF NOT EXISTS audits (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    brand TEXT NOT NULL,
    industry TEXT NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    visibility_score INTEGER,
    share_of_voice INTEGER,
    positive_sentiment INTEGER,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    brand TEXT NOT NULL,
    industry TEXT NOT NULL,
    competitors TEXT,
    providers TEXT,
    prompts TEXT,
    runs_per_prompt INTEGER DEFAULT 1,
    cron_expression TEXT NOT NULL,
    email_to TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

function createUser(email, passwordHash) {
  const id = crypto.randomUUID();
  const apiToken = 'geo_live_' + crypto.randomBytes(24).toString('hex');
  const stmt = db.prepare(`INSERT INTO users (id, email, password_hash, api_token) VALUES (?, ?, ?, ?)`);
  stmt.run(id, email, passwordHash, apiToken);
  return { id, apiToken };
}

function getUserByEmail(email) {
  return db.prepare(`SELECT * FROM users WHERE email = ?`).get(email);
}

function getUserById(id) {
  return db.prepare(`SELECT * FROM users WHERE id = ?`).get(id);
}

function getUserByToken(token) {
  return db.prepare(`SELECT * FROM users WHERE api_token = ?`).get(token);
}

function updateUserSettings(id, agencyName, logoUrl) {
  if (logoUrl) {
    db.prepare(`UPDATE users SET agency_name = ?, logo_url = ? WHERE id = ?`).run(agencyName, logoUrl, id);
  } else {
    db.prepare(`UPDATE users SET agency_name = ? WHERE id = ?`).run(agencyName, id);
  }
}

function saveAudit(auditId, userId, brand, industry, visibilityScore, shareOfVoice, positiveSentiment) {
  const stmt = db.prepare(`
    INSERT INTO audits (id, user_id, brand, industry, visibility_score, share_of_voice, positive_sentiment)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(auditId, userId || null, brand, industry, visibilityScore, shareOfVoice, positiveSentiment);
}

function getHistory(userId, brand) {
  const stmt = db.prepare(`
    SELECT * FROM audits
    WHERE user_id = ? AND brand = ?
    ORDER BY timestamp ASC
  `);
  return stmt.all(userId, brand);
}

function createSchedule(id, userId, brand, industry, competitors, providers, prompts, runsPerPrompt, cronExpression, emailTo) {
  const stmt = db.prepare(`
    INSERT INTO schedules (id, user_id, brand, industry, competitors, providers, prompts, runs_per_prompt, cron_expression, email_to)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, userId, brand, industry, JSON.stringify(competitors), JSON.stringify(providers), JSON.stringify(prompts), runsPerPrompt, cronExpression, emailTo);
}

function getSchedulesByUser(userId) {
  const stmt = db.prepare(`SELECT * FROM schedules WHERE user_id = ? ORDER BY created_at DESC`);
  return stmt.all(userId).map(s => ({
    ...s,
    competitors: JSON.parse(s.competitors),
    providers: JSON.parse(s.providers),
    prompts: JSON.parse(s.prompts)
  }));
}

function deleteSchedule(id, userId) {
  const stmt = db.prepare(`DELETE FROM schedules WHERE id = ? AND user_id = ?`);
  stmt.run(id, userId);
}

module.exports = { 
  saveAudit, getHistory, 
  createUser, getUserByEmail, getUserById, getUserByToken, updateUserSettings,
  createSchedule, getSchedulesByUser, deleteSchedule
};
