/**
 * src/routes/whatsapp.js — WhatsApp Multi-Session & Group Extraction Routes
 * -------------------------------------------------------------------------
 */

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const waEngine = require('../services/waEngine');
const dedupe = require('../services/dedupe');
const db = require('../db');

// All routes require user auth
router.use(requireAuth);

/**
 * POST /api/whatsapp/session/start
 * Starts the Baileys session and generates QR code
 */
router.post('/session/start', async (req, res) => {
  try {
    const session = await waEngine.initSession(req.user);
    const dbSession = db.getSession(req.user.id);

    db.recordActivity(req.user.id, {
      tool: 'WhatsApp Connection',
      action: 'Started QR session',
      ip: req.ip || ''
    });

    return res.json({
      ok: true,
      status: dbSession?.status || session.status,
      qr: dbSession?.qr || null,
      phone: dbSession?.phone || null,
      error: dbSession?.error || null
    });
  } catch (err) {
    console.error('[Session Start Error]', err);
    return res.status(500).json({ ok: false, error: err.message || 'Failed to start session.' });
  }
});

/**
 * GET /api/whatsapp/session/status
 * Polls for connection update (e.g. when QR code is scanned)
 */
router.get('/session/status', (req, res) => {
  const session = db.getSession(req.user.id) || { status: 'disconnected' };
  return res.json({
    ok: true,
    status: session.status || 'disconnected',
    qr: session.qr || null,
    phone: session.phone || null,
    error: session.error || null
  });
});

/**
 * POST /api/whatsapp/session/disconnect
 */
router.post('/session/disconnect', async (req, res) => {
  try {
    await waEngine.disconnectSession(req.user.id);
    db.recordActivity(req.user.id, {
      tool: 'WhatsApp Connection',
      action: 'Disconnected session',
      ip: req.ip || ''
    });
    return res.json({ ok: true, message: 'Session disconnected successfully.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * GET /api/whatsapp/groups
 * Instantly fetches all WhatsApp groups user belongs to
 */
router.get('/groups', async (req, res) => {
  try {
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    const groups = await waEngine.getGroups(req.user.id, force);
    db.recordActivity(req.user.id, {
      tool: 'Group Intelligence',
      action: force ? 'Refreshed groups list' : 'Loaded groups list',
      details: `${groups.length} groups`,
      ip: req.ip || ''
    });
    return res.json({
      ok: true,
      count: groups.length,
      groups
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * GET /api/whatsapp/groups/:id
 * Fetches deep, interactive group metadata with fully resolved phone numbers
 */
router.get('/groups/:id', async (req, res) => {
  try {
    const group = await waEngine.getGroupMetadata(req.user.id, req.params.id);
    db.recordActivity(req.user.id, {
      tool: 'Group Intelligence',
      action: 'Extracted group contacts',
      details: `${group?.subject || req.params.id} (${group?.participants?.length || 0} members)`,
      ip: req.ip || ''
    });
    return res.json({
      ok: true,
      group
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/whatsapp/groups/merge
 * Multi-group deduplication and consolidation
 */
router.post('/groups/merge', async (req, res) => {
  try {
    const { groups } = req.body;
    if (!Array.isArray(groups) || groups.length === 0) {
      return res.status(400).json({ ok: false, error: 'Please select at least one group.' });
    }

    const sock = waEngine.getSocket(req.user.id);
    const enrichedGroups = [];

    for (const g of groups) {
      let participants = g.participants || [];

      // Check if participants need deep metadata resolution
      const needsDeepResolve = participants.some((p) => !p.phone);

      if (needsDeepResolve && sock && g.id && !g.isChannel) {
        try {
          const meta = await waEngine.getGroupMetadata(req.user.id, g.id);
          if (meta && meta.participants) {
            participants = meta.participants;
          }
        } catch (_) {}
      }

      enrichedGroups.push({
        ...g,
        participants
      });
    }

    const merged = dedupe.mergeAndDeduplicateGroups(enrichedGroups);
    db.recordActivity(req.user.id, {
      tool: 'Group Intelligence',
      action: 'Merged multiple groups',
      details: `${groups.length} groups -> ${merged?.totalUnique || merged?.contacts?.length || 0} unique`,
      ip: req.ip || ''
    });
    return res.json({
      ok: true,
      ...merged
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
