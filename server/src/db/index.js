/**
 * src/db/index.js — Lightweight File-Backed Database Store for WAudience
 * -------------------------------------------------------------------------
 * Out-of-the-box persistent storage for users, OTPs, admin settings, and sessions.
 * Can be effortlessly adapted to PostgreSQL when deploying to production VPS.
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../../data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');

const defaultData = {
  users: [
    {
      id: 'admin-root',
      name: 'Super Admin',
      email: '24shubham02@gmail.com',
      phone: '+918871571321',
      role: 'admin',
      isVerified: true,
      createdAt: new Date().toISOString()
    }
  ],
  otps: [],
  settings: {
    smtpHost: process.env.SMTP_HOST || '',
    smtpPort: Number(process.env.SMTP_PORT) || 587,
    smtpSecure: process.env.SMTP_SECURE === 'true',
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    smtpFrom: process.env.SMTP_FROM || 'WAudience <no-reply@waudience.in>',
    adminEmail: '24shubham02@gmail.com'
  },
  sessions: {},
  loginLogs: [],
  activityLogs: []
};

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(defaultData, null, 2), 'utf-8');
  }
}

function readDb() {
  ensureDb();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.users)) parsed.users = defaultData.users;
    if (!Array.isArray(parsed.otps)) parsed.otps = [];
    if (!parsed.settings) parsed.settings = defaultData.settings;
    if (!parsed.sessions) parsed.sessions = {};
    if (!Array.isArray(parsed.loginLogs)) parsed.loginLogs = [];
    if (!Array.isArray(parsed.activityLogs)) parsed.activityLogs = [];
    return parsed;
  } catch (err) {
    console.error('[DB Error] Failed to read store, falling back to defaults:', err.message);
    return defaultData;
  }
}

function writeDb(data) {
  ensureDb();
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

// ------------------------------------------------------------------ Users API
function findUserByEmail(email) {
  const db = readDb();
  const cleanEmail = String(email || '').trim().toLowerCase();
  return db.users.find((u) => u.email.toLowerCase() === cleanEmail) || null;
}

function findUserByPhone(phone) {
  const db = readDb();
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  return db.users.find((u) => u.phone.replace(/\D/g, '') === cleanPhone) || null;
}

function findUserById(id) {
  const db = readDb();
  return db.users.find((u) => u.id === id) || null;
}

function createUser({ name, email, phone, role = 'user' }) {
  const db = readDb();
  const now = new Date().toISOString();
  const user = {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone.trim(),
    role,
    status: 'active',
    plan: 'free',
    isVerified: true,
    loginCount: 0,
    toolStats: {},
    createdAt: now
  };
  db.users.push(user);
  writeDb(db);
  return user;
}

function getAllUsers() {
  const db = readDb();
  return db.users.map((u) => ({
    ...u,
    status: u.status || 'active',
    plan: u.plan || 'free',
    loginCount: u.loginCount || 0,
    toolStats: u.toolStats || {},
    sessionStatus: db.sessions?.[u.id]?.status || 'disconnected',
    sessionPhone: db.sessions?.[u.id]?.phone || null
  }));
}

function updateUserMeta(userId, updates) {
  const db = readDb();
  const idx = db.users.findIndex((u) => u.id === userId);
  if (idx < 0) return null;
  db.users[idx] = { ...db.users[idx], ...updates };
  writeDb(db);
  return db.users[idx];
}

function recordLogin(userId, { ip = '', userAgent = '', method = 'otp', impersonatedBy = null } = {}) {
  const db = readDb();
  const idx = db.users.findIndex((u) => u.id === userId);
  if (idx < 0) return null;

  const now = new Date().toISOString();
  const user = db.users[idx];

  if (method !== 'impersonation') {
    user.lastLoginAt = now;
    user.lastActiveAt = now;
    user.loginCount = (user.loginCount || 0) + 1;
    if (ip) user.lastIp = ip;
  }

  db.loginLogs.unshift({
    id: `login_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    userPhone: user.phone,
    ip: String(ip || '').slice(0, 64),
    userAgent: String(userAgent || '').slice(0, 200),
    method,
    impersonatedBy,
    timestamp: now
  });

  if (db.loginLogs.length > 500) {
    db.loginLogs = db.loginLogs.slice(0, 500);
  }

  writeDb(db);
  return user;
}

function recordActivity(userId, { tool, action, details = '', ip = '', count = 1 } = {}) {
  const db = readDb();
  const idx = db.users.findIndex((u) => u.id === userId);
  if (idx < 0) return null;

  const now = new Date().toISOString();
  const user = db.users[idx];
  user.lastActiveAt = now;
  if (tool) {
    user.lastTool = tool;
    user.toolStats = user.toolStats || {};
    user.toolStats[tool] = (user.toolStats[tool] || 0) + (Number(count) || 1);
  }

  db.activityLogs.unshift({
    id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    tool: tool || 'General',
    action: action || 'used_tool',
    details: String(details || '').slice(0, 240),
    ip: String(ip || '').slice(0, 64),
    timestamp: now
  });

  if (db.activityLogs.length > 1000) {
    db.activityLogs = db.activityLogs.slice(0, 1000);
  }

  writeDb(db);
  return true;
}

function getLoginLogs({ userId = null, limit = 100 } = {}) {
  const db = readDb();
  let list = db.loginLogs || [];
  if (userId) list = list.filter((l) => l.userId === userId);
  return list.slice(0, limit);
}

function getActivityLogs({ userId = null, tool = null, limit = 150 } = {}) {
  const db = readDb();
  let list = db.activityLogs || [];
  if (userId) list = list.filter((l) => l.userId === userId);
  if (tool) list = list.filter((l) => l.tool === tool);
  return list.slice(0, limit);
}

// -------------------------------------------------------------------- OTP API
function saveOtp({ identifier, otp, type, ttlSeconds = 300 }) {
  const db = readDb();
  const cleanId = String(identifier || '').trim().toLowerCase();
  const now = Date.now();

  // Remove existing expired or same-identifier OTPs
  db.otps = db.otps.filter(
    (item) => item.identifier !== cleanId && item.expiresAt > now
  );

  db.otps.push({
    identifier: cleanId,
    otp: String(otp).trim(),
    type,
    attempts: 0,
    createdAt: now,
    expiresAt: now + ttlSeconds * 1000
  });

  writeDb(db);
}

function verifyOtp({ identifier, otp, type, maxAttempts = 5 }) {
  const db = readDb();
  const cleanId = String(identifier || '').trim().toLowerCase();
  const cleanOtp = String(otp || '').trim();
  const now = Date.now();

  const recordIndex = db.otps.findIndex(
    (item) =>
      item.identifier === cleanId &&
      (type ? item.type === type : true) &&
      item.expiresAt > now
  );

  if (recordIndex < 0) {
    return { valid: false, locked: false, reason: 'not_found' };
  }

  const record = db.otps[recordIndex];
  record.attempts = (record.attempts || 0) + 1;

  if (record.otp === cleanOtp) {
    // Consume OTP once used
    db.otps.splice(recordIndex, 1);
    writeDb(db);
    return { valid: true, locked: false };
  }

  // Failed match
  if (record.attempts >= maxAttempts) {
    // Invalidate immediately after 5 failed attempts
    db.otps.splice(recordIndex, 1);
    writeDb(db);
    return { valid: false, locked: true, reason: 'max_attempts_exceeded' };
  }

  writeDb(db);
  return { valid: false, locked: false, remaining: maxAttempts - record.attempts };
}

// --------------------------------------------------------- Admin Settings API
function getAdminSettings() {
  const db = readDb();
  return { ...db.settings };
}

function updateAdminSettings(newSettings) {
  const db = readDb();
  db.settings = { ...db.settings, ...newSettings };
  writeDb(db);
  return db.settings;
}

// ------------------------------------------------------- WhatsApp Session API
function getSession(userId) {
  const db = readDb();
  return db.sessions[userId] || null;
}

function updateSession(userId, sessionData) {
  const db = readDb();
  db.sessions[userId] = {
    ...(db.sessions[userId] || {}),
    ...sessionData,
    updatedAt: new Date().toISOString()
  };
  writeDb(db);
  return db.sessions[userId];
}

module.exports = {
  findUserByEmail,
  findUserByPhone,
  findUserById,
  createUser,
  getAllUsers,
  updateUserMeta,
  recordLogin,
  recordActivity,
  getLoginLogs,
  getActivityLogs,
  saveOtp,
  verifyOtp,
  getAdminSettings,
  updateAdminSettings,
  getSession,
  updateSession
};
