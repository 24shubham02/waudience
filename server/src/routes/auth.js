/**
 * src/routes/auth.js — 100% Passwordless Dual-OTP Authentication Routes
 * -------------------------------------------------------------------------
 */

const express = require('express');
const router = express.Router();
const db = require('../db');
const { requestOtp, verifyOtp } = require('../services/otp');
const { signToken, requireAuth } = require('../middleware/auth');

// Rate limiting map for OTP dispatches: identifier -> timestamp
const otpRequestTimestamps = new Map();
const OTP_COOLDOWN_MS = 60 * 1000; // 60 seconds

function checkOtpRateLimit(identifier) {
  const clean = String(identifier || '').toLowerCase().trim();
  const lastTime = otpRequestTimestamps.get(clean) || 0;
  const now = Date.now();
  if (now - lastTime < OTP_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_COOLDOWN_MS - (now - lastTime)) / 1000);
    return { limited: true, waitSec };
  }
  otpRequestTimestamps.set(clean, now);
  return { limited: false };
}

/**
 * POST /api/auth/signup/request-otps
 * Step 1: Customer enters Full Name, Email, and WhatsApp Phone.
 * Sends OTP to both Email AND WhatsApp.
 */
router.post('/signup/request-otps', async (req, res) => {
  try {
    const { name, email, phone } = req.body;

    if (!name || !email || !phone) {
      return res.status(400).json({
        ok: false,
        error: 'Full Name, Email, and WhatsApp Mobile Number are all required.'
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();

    // Check rate limit per email/phone
    const rateCheck = checkOtpRateLimit(cleanEmail);
    if (rateCheck.limited) {
      return res.status(429).json({
        ok: false,
        error: `Please wait ${rateCheck.waitSec} seconds before requesting a new code.`
      });
    }

    // Check if email already registered
    if (db.findUserByEmail(cleanEmail)) {
      return res.status(409).json({
        ok: false,
        error: 'An account with this email address already exists. Please log in.'
      });
    }

    // Check if phone already registered
    if (db.findUserByPhone(cleanPhone)) {
      return res.status(409).json({
        ok: false,
        error: 'This WhatsApp number is already linked to another account.'
      });
    }

    // Dispatch OTP to Email
    await requestOtp({ identifier: cleanEmail, type: 'signup', channel: 'email' });

    // Dispatch OTP to WhatsApp
    await requestOtp({ identifier: cleanPhone, type: 'signup', channel: 'phone' });

    return res.json({
      ok: true,
      message: 'Dual OTPs sent successfully to your email and WhatsApp number.'
    });
  } catch (err) {
    console.error('[Signup Request Error]', err);
    return res.status(500).json({ ok: false, error: err.message || 'Failed to dispatch OTPs.' });
  }
});

/**
 * POST /api/auth/signup/verify
 * Step 2: Customer enters both Email OTP and WhatsApp OTP to complete registration.
 */
router.post('/signup/verify', async (req, res) => {
  try {
    const { name, email, phone, emailOtp, phoneOtp } = req.body;

    if (!name || !email || !phone || !emailOtp || !phoneOtp) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter all details and both OTP codes.'
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();

    // Verify Email OTP
    const emailRes = verifyOtp({
      identifier: cleanEmail,
      otp: emailOtp,
      type: 'signup'
    });

    if (!emailRes.valid) {
      return res.status(400).json({
        ok: false,
        error: emailRes.locked
          ? 'Too many failed attempts. Email code has been locked. Please request a new code.'
          : 'Invalid or expired Email OTP.'
      });
    }

    // Verify Phone OTP
    const phoneRes = verifyOtp({
      identifier: cleanPhone,
      otp: phoneOtp,
      type: 'signup'
    });

    if (!phoneRes.valid) {
      return res.status(400).json({
        ok: false,
        error: phoneRes.locked
          ? 'Too many failed attempts. WhatsApp code has been locked. Please request a new code.'
          : 'Invalid or expired WhatsApp OTP.'
      });
    }

    // Create user in DB
    const user = db.createUser({
      name,
      email: cleanEmail,
      phone: cleanPhone,
      role: 'user'
    });

    db.recordLogin(user.id, {
      ip: req.ip || req.headers['x-forwarded-for'] || '',
      userAgent: req.headers['user-agent'] || '',
      method: 'signup'
    });

    const token = signToken(user);

    return res.json({
      ok: true,
      message: 'Account created successfully!',
      token,
      user
    });
  } catch (err) {
    console.error('[Signup Verify Error]', err);
    return res.status(500).json({ ok: false, error: err.message || 'Signup verification failed.' });
  }
});

/**
 * POST /api/auth/login/request-otp
 * Customer enters either their Email or WhatsApp Mobile Number to log in.
 */
router.post('/login/request-otp', async (req, res) => {
  try {
    const { identifier } = req.body;
    if (!identifier) {
      return res.status(400).json({ ok: false, error: 'Email or Mobile number is required.' });
    }

    const clean = identifier.trim();
    let user = null;
    let channel = 'email';

    if (clean.includes('@')) {
      user = db.findUserByEmail(clean);
      channel = 'email';
    } else {
      user = db.findUserByPhone(clean);
      channel = 'phone';
    }

    if (!user) {
      return res.status(404).json({
        ok: false,
        error: 'No account found with this identifier. Please sign up first.'
      });
    }

    if (user.status === 'suspended') {
      return res.status(403).json({
        ok: false,
        error: 'This account has been suspended. Please contact support.'
      });
    }

    // Rate limiting check per user
    const rateCheck = checkOtpRateLimit(user.email);
    if (rateCheck.limited) {
      return res.status(429).json({
        ok: false,
        error: `Please wait ${rateCheck.waitSec} seconds before requesting a new login code.`
      });
    }

    // Generate a single synchronized code for login across both channels
    const loginCode = Math.floor(100000 + Math.random() * 900000).toString();

    // Dispatch OTP to Email
    await requestOtp({
      identifier: user.email,
      type: 'login',
      channel: 'email',
      code: loginCode
    });

    // Dispatch OTP to WhatsApp
    await requestOtp({
      identifier: user.phone,
      type: 'login',
      channel: 'phone',
      code: loginCode
    });

    return res.json({
      ok: true,
      message: `Login OTP sent to your registered email (${user.email.replace(/(.{2})(.*)(@.*)/, '$1***$3')}) and WhatsApp.`,
      maskedEmail: user.email.replace(/(.{2})(.*)(@.*)/, '$1***$3'),
      maskedPhone: user.phone.replace(/(\d{3})(\d+)(\d{2})/, '$1****$3')
    });
  } catch (err) {
    console.error('[Login Request Error]', err);
    return res.status(500).json({ ok: false, error: err.message || 'Failed to dispatch login OTP.' });
  }
});

/**
 * POST /api/auth/login/verify
 * Customer enters the OTP to complete passwordless login.
 */
router.post('/login/verify', async (req, res) => {
  try {
    const { identifier, otp } = req.body;
    if (!identifier || !otp) {
      return res.status(400).json({ ok: false, error: 'Identifier and OTP are required.' });
    }

    const clean = identifier.trim();
    let user = clean.includes('@') ? db.findUserByEmail(clean) : db.findUserByPhone(clean);

    if (!user) {
      return res.status(404).json({ ok: false, error: 'User not found.' });
    }

    if (user.status === 'suspended') {
      return res.status(403).json({ ok: false, error: 'This account has been suspended.' });
    }

    // Check if OTP matches either email or phone
    const emailRes = verifyOtp({ identifier: user.email, otp, type: 'login' });
    const phoneRes = verifyOtp({ identifier: user.phone, otp, type: 'login' });

    const isValid = emailRes.valid || phoneRes.valid;
    if (!isValid) {
      const isLocked = emailRes.locked || phoneRes.locked;
      return res.status(400).json({
        ok: false,
        error: isLocked
          ? 'Too many failed attempts. This code is locked. Please request a fresh code.'
          : 'Invalid or expired OTP code.'
      });
    }

    const updatedUser = db.recordLogin(user.id, {
      ip: req.ip || req.headers['x-forwarded-for'] || '',
      userAgent: req.headers['user-agent'] || '',
      method: 'otp'
    }) || user;

    const token = signToken(updatedUser);

    return res.json({
      ok: true,
      message: 'Logged in successfully!',
      token,
      user: updatedUser
    });
  } catch (err) {
    console.error('[Login Verify Error]', err);
    return res.status(500).json({ ok: false, error: err.message || 'Login verification failed.' });
  }
});

/**
 * GET /api/auth/me
 * Returns current authenticated user profile.
 */
router.get('/me', requireAuth, (req, res) => {
  return res.json({
    ok: true,
    user: req.user,
    impersonatedBy: req.impersonatedBy || null
  });
});

module.exports = router;
