/**
 * src/routes/admin.js — Super Admin Management Routes
 * -------------------------------------------------------------------------
 */

const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAdmin, signToken } = require('../middleware/auth');
const { testSmtpConnection } = require('../services/email');
const { sendWhatsappOtp } = require('../services/whatsappOtp');

// All routes here strictly require Super Admin access
router.use(requireAdmin);

/**
 * GET /api/admin/users
 * Lists all registered users and their details.
 */
router.get('/users', (req, res) => {
  const users = db.getAllUsers();
  return res.json({ ok: true, users });
});

/**
 * GET /api/admin/smtp
 * Returns current SMTP configuration (password masked).
 */
router.get('/smtp', (req, res) => {
  const settings = db.getAdminSettings();
  return res.json({
    ok: true,
    settings: {
      smtpHost: settings.smtpHost,
      smtpPort: settings.smtpPort,
      smtpSecure: settings.smtpSecure,
      smtpUser: settings.smtpUser,
      smtpPass: settings.smtpPass ? '••••••••' : '',
      smtpFrom: settings.smtpFrom,
      adminEmail: settings.adminEmail
    }
  });
});

/**
 * POST /api/admin/smtp
 * Saves new SMTP configuration.
 */
router.post('/smtp', (req, res) => {
  const { smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass, smtpFrom, adminEmail } = req.body;

  const current = db.getAdminSettings();
  const updated = db.updateAdminSettings({
    smtpHost: smtpHost !== undefined ? smtpHost.trim() : current.smtpHost,
    smtpPort: smtpPort !== undefined ? Number(smtpPort) : current.smtpPort,
    smtpSecure: smtpSecure !== undefined ? Boolean(smtpSecure) : current.smtpSecure,
    smtpUser: smtpUser !== undefined ? smtpUser.trim() : current.smtpUser,
    smtpPass: smtpPass && smtpPass !== '••••••••' ? smtpPass : current.smtpPass,
    smtpFrom: smtpFrom !== undefined ? smtpFrom.trim() : current.smtpFrom,
    adminEmail: adminEmail !== undefined ? adminEmail.trim() : current.adminEmail
  });

  return res.json({
    ok: true,
    message: 'SMTP settings updated successfully.',
    settings: {
      ...updated,
      smtpPass: updated.smtpPass ? '••••••••' : ''
    }
  });
});

/**
 * POST /api/admin/smtp/test
 * Tests the SMTP configuration by verifying connection and sending a test email.
 */
router.post('/smtp/test', async (req, res) => {
  try {
    const configToTest = req.body;
    const current = db.getAdminSettings();

    const merged = {
      smtpHost: configToTest.smtpHost || current.smtpHost,
      smtpPort: configToTest.smtpPort || current.smtpPort,
      smtpSecure: configToTest.smtpSecure !== undefined ? configToTest.smtpSecure : current.smtpSecure,
      smtpUser: configToTest.smtpUser || current.smtpUser,
      smtpPass: (configToTest.smtpPass && configToTest.smtpPass !== '••••••••') ? configToTest.smtpPass : current.smtpPass,
      smtpFrom: configToTest.smtpFrom || current.smtpFrom,
      adminEmail: configToTest.adminEmail || current.adminEmail
    };

    await testSmtpConnection(merged);

    return res.json({
      ok: true,
      message: `Test email sent successfully to ${merged.adminEmail || merged.smtpUser}!`
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: `SMTP Test Failed: ${err.message}`
    });
  }
});

/**
 * GET /api/admin/wacloud
 * Returns current WhatsApp Cloud API settings (token masked).
 */
router.get('/wacloud', (req, res) => {
  const settings = db.getAdminSettings();
  return res.json({
    ok: true,
    settings: {
      waCloudPhoneId: settings.waCloudPhoneId || process.env.WA_CLOUD_PHONE_ID || '',
      waCloudToken: settings.waCloudToken || process.env.WA_CLOUD_TOKEN ? '••••••••' : '',
      waCloudTemplate: settings.waCloudTemplate || process.env.WA_CLOUD_TEMPLATE || 'otp_login'
    }
  });
});

/**
 * POST /api/admin/wacloud
 * Updates WhatsApp Cloud API credentials.
 */
router.post('/wacloud', (req, res) => {
  const { waCloudPhoneId, waCloudToken, waCloudTemplate } = req.body;
  const current = db.getAdminSettings();
  const updated = db.updateAdminSettings({
    waCloudPhoneId: waCloudPhoneId !== undefined ? waCloudPhoneId.trim() : current.waCloudPhoneId,
    waCloudToken: waCloudToken && waCloudToken !== '••••••••' ? waCloudToken.trim() : current.waCloudToken,
    waCloudTemplate: waCloudTemplate !== undefined ? waCloudTemplate.trim() : current.waCloudTemplate
  });
  return res.json({
    ok: true,
    message: 'WhatsApp Cloud API settings updated successfully.',
    settings: {
      ...updated,
      waCloudToken: updated.waCloudToken ? '••••••••' : ''
    }
  });
});

/**
 * POST /api/admin/wacloud/test
 * Sends a live test OTP message via Meta WhatsApp Cloud API.
 */
router.post('/wacloud/test', async (req, res) => {
  try {
    const { toPhone } = req.body;
    const admin = req.user;
    const targetPhone = toPhone || admin.phone || '918871571321';
    const testOtp = Math.floor(100000 + Math.random() * 900000).toString();
    const result = await sendWhatsappOtp(targetPhone, testOtp);
    return res.json({
      ok: true,
      message: `Test OTP message successfully sent to WhatsApp ${targetPhone}! Message ID: ${result.messageId}`
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: `WhatsApp Cloud Test Failed: ${err.message}`
    });
  }
});

/**
 * GET /api/admin/activity
 * Returns login history, tool usage activity logs, and summary KPIs.
 */
router.get('/activity', (req, res) => {
  const userId = req.query.userId ? String(req.query.userId) : null;
  const tool = req.query.tool ? String(req.query.tool) : null;

  const users = db.getAllUsers();
  const loginLogs = db.getLoginLogs({ userId, limit: 150 });
  const activityLogs = db.getActivityLogs({ userId, tool, limit: 200 });

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const activeToday = users.filter((u) => {
    const ts = u.lastActiveAt || u.lastLoginAt;
    return ts && now - new Date(ts).getTime() <= dayMs;
  }).length;

  const connectedSessions = users.filter((u) => u.sessionStatus === 'connected').length;

  const allActivity = db.getActivityLogs({ limit: 1000 });
  const toolActionsToday = allActivity.filter(
    (a) => a.timestamp && now - new Date(a.timestamp).getTime() <= dayMs
  ).length;

  const toolCounts = {};
  for (const a of allActivity) {
    const t = a.tool || 'General';
    toolCounts[t] = (toolCounts[t] || 0) + 1;
  }
  const topToolEntry = Object.entries(toolCounts).sort((a, b) => b[1] - a[1])[0];

  return res.json({
    ok: true,
    summary: {
      totalUsers: users.length,
      activeToday,
      connectedSessions,
      toolActionsToday,
      topTool: topToolEntry ? `${topToolEntry[0]} (${topToolEntry[1]})` : 'No activity yet'
    },
    loginLogs,
    activityLogs
  });
});

/**
 * POST /api/admin/impersonate/:userId
 * Generates a short-hand impersonation JWT so Super Admin can log in as any user.
 */
router.post('/impersonate/:userId', (req, res) => {
  const targetUser = db.findUserById(req.params.userId);
  if (!targetUser) {
    return res.status(404).json({ ok: false, error: 'Target user not found.' });
  }

  const token = signToken(targetUser, { impersonatedBy: req.user.id });

  db.recordLogin(targetUser.id, {
    ip: req.ip || req.headers['x-forwarded-for'] || '',
    userAgent: req.headers['user-agent'] || '',
    method: 'impersonation',
    impersonatedBy: req.user.email
  });

  return res.json({
    ok: true,
    message: `Now viewing account as ${targetUser.name} (${targetUser.email})`,
    token,
    user: targetUser,
    impersonatedBy: req.user.id
  });
});

/**
 * POST /api/admin/users/:userId/status
 * Activates or suspends a customer account.
 */
router.post('/users/:userId/status', (req, res) => {
  const { status } = req.body || {};
  if (!['active', 'suspended'].includes(status)) {
    return res.status(400).json({ ok: false, error: 'Status must be active or suspended.' });
  }

  const targetUser = db.findUserById(req.params.userId);
  if (!targetUser) {
    return res.status(404).json({ ok: false, error: 'User not found.' });
  }
  if (targetUser.role === 'admin' && status === 'suspended') {
    return res.status(400).json({ ok: false, error: 'Cannot suspend an admin account.' });
  }

  const updated = db.updateUserMeta(targetUser.id, { status });
  return res.json({ ok: true, user: updated });
});

/**
 * POST /api/admin/users/:userId/plan
 * Updates a customer's subscription plan (free | pro | agency) for monetization readiness.
 */
router.post('/users/:userId/plan', (req, res) => {
  const { plan } = req.body || {};
  if (!['free', 'pro', 'agency'].includes(plan)) {
    return res.status(400).json({ ok: false, error: 'Plan must be free, pro, or agency.' });
  }

  const targetUser = db.findUserById(req.params.userId);
  if (!targetUser) {
    return res.status(404).json({ ok: false, error: 'User not found.' });
  }

  const updated = db.updateUserMeta(targetUser.id, { plan });
  return res.json({ ok: true, user: updated });
});

module.exports = router;
