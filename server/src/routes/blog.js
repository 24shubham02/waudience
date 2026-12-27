/**
 * src/routes/blog.js — Server-Side SEO Autoblogging API
 * -------------------------------------------------------------------------
 * Allows Antigravity automation (via x-blog-api-key) or Super Admin (via JWT)
 * to list existing slugs and publish new SEO-optimized blog posts live.
 */

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { requireAdmin } = require('../middleware/auth');
const db = require('../db');
const { listExistingSlugs, publishBlogPost } = require('../services/blogPublisher');

function requireBlogAuth(req, res, next) {
  const apiKeyHeader = req.headers['x-blog-api-key'];
  const configuredKey = process.env.BLOG_API_KEY || db.getAdminSettings().blogApiKey;

  if (apiKeyHeader && configuredKey) {
    const a = Buffer.from(String(apiKeyHeader));
    const b = Buffer.from(String(configuredKey));
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return next();
    }
    return res.status(401).json({ ok: false, error: 'Invalid Blog API Key.' });
  }

  return requireAdmin(req, res, next);
}

/**
 * GET /api/blog/slugs
 * Returns all existing published blog slugs so autoblogging avoids duplicates.
 */
router.get('/slugs', (req, res) => {
  const slugs = listExistingSlugs();
  return res.json({ ok: true, count: slugs.length, slugs });
});

/**
 * POST /api/blog/publish
 * Creates/updates a blog post HTML page, updates blog.html & sitemap.xml.
 */
router.post('/publish', requireBlogAuth, (req, res) => {
  try {
    const result = publishBlogPost(req.body);
    return res.json({
      ok: true,
      message: result.alreadyExisted
        ? `Updated existing blog post: ${result.url}`
        : `Published new blog post: ${result.url}`,
      ...result
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

module.exports = router;
