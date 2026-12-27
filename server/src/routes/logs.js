/**
 * src/routes/logs.js — Diagnostic & Live Logs API
 * -------------------------------------------------------------------------
 */

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const logger = require('../services/logger');
const waEngine = require('../services/waEngine');

router.use(requireAuth);

// Superadmin only access
router.use((req, res, next) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ ok: false, error: 'Access denied: Superadmin privileges required.' });
  }
  next();
});

/**
 * GET /api/logs
 * Fetches recent server & WhatsApp logs
 */
router.get('/', (req, res) => {
  try {
    const { limit = 250, level = 'all', category = 'all', search = '' } = req.query;
    const logs = logger.getLogs({ limit, level, category, search });
    return res.json({
      ok: true,
      count: logs.length,
      logs
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * DELETE /api/logs
 * Clears in-memory logs
 */
router.delete('/', (req, res) => {
  try {
    logger.clearLogs();
    return res.json({ ok: true, message: 'Logs successfully cleared.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * GET /api/logs/inspect-group/:groupId
 * Deep-dive diagnostic probe for a specific group
 */
router.get('/inspect-group/:groupId', async (req, res) => {
  const { groupId } = req.params;
  const userId = req.user.id;

  logger.info('INSPECT', `[Group Probe Started] User ${req.user.email} requested inspection for ${groupId}`);

  try {
    const sock = waEngine.getSocket(userId);
    if (!sock) {
      logger.warn('INSPECT', `Socket not connected for user ${req.user.email}`);
      return res.status(400).json({
        ok: false,
        error: 'WhatsApp is not connected. Please scan QR first.'
      });
    }

    const inspection = await waEngine.inspectGroupDeep(userId, groupId);
    logger.success('INSPECT', `[Group Probe Complete] ${groupId}: ${inspection.totalParticipants} participants, ${inspection.phonesResolved} phones resolved.`);

    return res.json({
      ok: true,
      inspection
    });
  } catch (err) {
    logger.error('INSPECT', `[Group Probe Failed] ${groupId}: ${err.message}`);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
