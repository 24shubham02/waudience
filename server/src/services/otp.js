/**
 * src/services/otp.js — 6-Digit One-Time Password Generator & Dispatcher
 * -------------------------------------------------------------------------
 * Dispatches real OTPs via:
 *   1. Dynamic SMTP Email Delivery (from no-reply@waudience.in)
 *   2. Official Meta WhatsApp Cloud API Template Delivery (to registered WhatsApp)
 */

const db = require('../db');
const { sendOtpEmail } = require('./email');
const { sendWhatsappOtp } = require('./whatsappOtp');

function generateOtpCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function requestOtp({ identifier, type = 'login', channel = 'email', code: providedCode }) {
  const code = providedCode || generateOtpCode();
  const ttlSeconds = 300; // 5 minutes

  // Save to persistent DB
  db.saveOtp({ identifier, otp: code, type, ttlSeconds });

  if (channel === 'email') {
    await sendOtpEmail(identifier, code, type.toUpperCase());
  } else if (channel === 'phone') {
    await sendWhatsappOtp(identifier, code);
  }

  return { ok: true, expiresAt: Date.now() + ttlSeconds * 1000 };
}

function verifyOtp({ identifier, otp, type = 'login' }) {
  return db.verifyOtp({ identifier, otp, type });
}

module.exports = {
  requestOtp,
  verifyOtp
};
