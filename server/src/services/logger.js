/**
 * src/services/logger.js — Real-Time Diagnostic & Event Logger
 * -------------------------------------------------------------------------
 * Captures server events, WhatsApp Baileys socket actions, group extraction
 * metadata, and errors in an in-memory buffer + rotating log file for
 * instant visibility inside the admin dashboard.
 */

const fs = require('fs');
const path = require('path');

const LOGS_DIR = path.resolve(__dirname, '../../logs');
const LOG_FILE = path.join(LOGS_DIR, 'server.log');
const MAX_MEMORY_LOGS = 600;

if (!fs.existsSync(LOGS_DIR)) {
  try {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
  } catch (_) {}
}

const logBuffer = [];
let logIdCounter = 1;

function formatTime(d = new Date()) {
  return d.toLocaleTimeString('en-GB', { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

function appendToFile(entry) {
  try {
    const line = `[${entry.timestamp}] [${entry.level}] [${entry.category}] ${entry.message}${entry.details ? ' ' + JSON.stringify(entry.details) : ''}\n`;
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  } catch (_) {}
}

function addLog(level, category, message, details = null) {
  const now = new Date();
  const entry = {
    id: logIdCounter++,
    timestamp: now.toISOString(),
    timeFormatted: formatTime(now),
    level: String(level).toUpperCase(),
    category: String(category || 'GENERAL').toUpperCase(),
    message: typeof message === 'string' ? message : JSON.stringify(message),
    details: details ? (typeof details === 'object' ? details : String(details)) : null
  };

  logBuffer.push(entry);
  if (logBuffer.length > MAX_MEMORY_LOGS) {
    logBuffer.shift();
  }

  appendToFile(entry);
  return entry;
}

const logger = {
  info: (cat, msg, details) => addLog('INFO', cat, msg, details),
  success: (cat, msg, details) => addLog('SUCCESS', cat, msg, details),
  warn: (cat, msg, details) => addLog('WARN', cat, msg, details),
  error: (cat, msg, details) => addLog('ERROR', cat, msg, details),
  debug: (cat, msg, details) => addLog('DEBUG', cat, msg, details),

  getLogs: ({ limit = 200, level = 'all', category = 'all', search = '' } = {}) => {
    let list = [...logBuffer];

    if (level && level.toLowerCase() !== 'all') {
      const lvl = level.toUpperCase();
      list = list.filter((l) => l.level === lvl);
    }

    if (category && category.toLowerCase() !== 'all') {
      const cat = category.toUpperCase();
      list = list.filter((l) => l.category === cat);
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((l) =>
        l.message.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q) ||
        (l.details && JSON.stringify(l.details).toLowerCase().includes(q))
      );
    }

    const max = Math.min(Math.max(1, parseInt(limit, 10) || 200), MAX_MEMORY_LOGS);
    return list.slice(-max);
  },

  clearLogs: () => {
    logBuffer.length = 0;
    try {
      if (fs.existsSync(LOG_FILE)) {
        fs.writeFileSync(LOG_FILE, '', 'utf8');
      }
    } catch (_) {}
    addLog('INFO', 'SYSTEM', 'Logs cleared by user.');
    return true;
  }
};

// Intercept standard console outputs so existing console.log/warn/error are captured
const origLog = console.log;
const origWarn = console.warn;
const origError = console.error;

console.log = (...args) => {
  origLog.apply(console, args);
  try {
    const msg = args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    // Avoid double logging our own format
    if (!msg.startsWith('Created update_files') && !msg.startsWith('Created fresh server')) {
      const cat = msg.includes('[WA') ? 'WA_SOCKET' : (msg.includes('[Group') ? 'GROUPS' : 'CONSOLE');
      addLog('INFO', cat, msg);
    }
  } catch (_) {}
};

console.warn = (...args) => {
  origWarn.apply(console, args);
  try {
    const msg = args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    const cat = msg.includes('[WA') ? 'WA_SOCKET' : (msg.includes('[Group') ? 'GROUPS' : 'CONSOLE');
    addLog('WARN', cat, msg);
  } catch (_) {}
};

console.error = (...args) => {
  origError.apply(console, args);
  try {
    const msg = args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    const cat = msg.includes('[WA') ? 'WA_SOCKET' : (msg.includes('[Group') ? 'GROUPS' : 'CONSOLE');
    addLog('ERROR', cat, msg);
  } catch (_) {}
};

logger.info('SYSTEM', 'Logger service initialized.');

module.exports = logger;
