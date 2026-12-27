/**
 * src/middleware/auth.js — JWT Authentication & Super Admin Guards
 * -------------------------------------------------------------------------
 */

const jwt = require('jsonwebtoken');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'waudience-master-secret-key-2026';

function signToken(user, extra = {}) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      phone: user.phone,
      role: user.role,
      ...extra
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function requireAuth(req, res, next) {
  let token = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else if (req.query && req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({ ok: false, error: 'Authentication required. Please log in.' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = db.findUserById(decoded.id);
    if (!user) {
      return res.status(401).json({ ok: false, error: 'Account not found or revoked.' });
    }
    if (user.status === 'suspended' && !decoded.impersonatedBy) {
      return res.status(403).json({ ok: false, error: 'Your account has been suspended. Please contact support.' });
    }
    req.user = user;
    req.impersonatedBy = decoded.impersonatedBy || null;
    next();
  } catch (err) {
    return res.status(401).json({ ok: false, error: 'Session expired or invalid. Please log in again.' });
  }
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ ok: false, error: 'Access denied. Super Admin privileges required.' });
    }
    next();
  });
}

module.exports = {
  signToken,
  requireAuth,
  requireAdmin
};
