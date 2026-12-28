/**
 * src/index.js — WAudience (waudience.in) Backend API Server Entrypoint
 * -------------------------------------------------------------------------
 */

require('dotenv').config();

// Protect daemon from Baileys background socket disconnects / unhandled rejections
process.on('uncaughtException', (err) => {
  console.error('[Process UncaughtException]', err?.message || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Process UnhandledRejection]', reason?.message || reason);
});

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

// Auto-patch Baileys for LID phone number extraction
const { patchBaileys } = require('./services/patchBaileys');
patchBaileys();

const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const whatsappRoutes = require('./routes/whatsapp');
const filterRoutes = require('./routes/filter');
const exportRoutes = require('./routes/export');
const logsRoutes = require('./routes/logs');
const blogRoutes = require('./routes/blog');

const app = express();
const PORT = process.env.PORT || 4000;

// Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Strict CORS Configuration
const allowedOrigins = [
  'https://waudience.in',
  'https://www.waudience.in',
  'http://localhost:4000',
  'http://127.0.0.1:4000'
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Serve Frontend Static Assets
app.use(express.static(path.join(__dirname, '../public')));

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    name: 'WAudience API',
    domain: 'waudience.in',
    status: 'operational',
    timestamp: new Date().toISOString()
  });
});

// Contact Form Rate Limiter: max 5 messages per IP per 10 minutes
const contactRateLimits = new Map();
app.post('/api/contact', (req, res) => {
  try {
    const ip = req.ip || req.connection.remoteAddress || 'unknown';
    const now = Date.now();
    const history = (contactRateLimits.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
    if (history.length >= 5) {
      return res.status(429).json({
        ok: false,
        error: 'Too many messages sent. Please wait a few minutes before submitting again.'
      });
    }
    history.push(now);
    contactRateLimits.set(ip, history);

    const { name, email, subject, message, inquiryType } = req.body || {};
    if (!name || !email || !message) {
      return res.status(400).json({ ok: false, error: 'Please provide name, email, and message.' });
    }
    const inquiry = {
      id: 'inq_' + Date.now(),
      createdAt: new Date().toISOString(),
      name: String(name).slice(0, 100),
      email: String(email).slice(0, 150),
      subject: String(subject || 'General Inquiry').slice(0, 200),
      inquiryType: String(inquiryType || 'General Support').slice(0, 50),
      message: String(message).slice(0, 4000),
      ip: req.ip
    };

    const inqDir = path.join(__dirname, '../data');
    if (!fs.existsSync(inqDir)) fs.mkdirSync(inqDir, { recursive: true });
    const inqFile = path.join(inqDir, 'inquiries.json');
    let list = [];
    if (fs.existsSync(inqFile)) {
      try { list = JSON.parse(fs.readFileSync(inqFile, 'utf-8')); } catch (_) {}
    }
    list.unshift(inquiry);
    fs.writeFileSync(inqFile, JSON.stringify(list, null, 2), 'utf-8');

    return res.json({
      ok: true,
      message: 'Thank you! Your message has been received. Our team at RT Internet Services will get back to you shortly.'
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/filter', filterRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/logs', logsRoutes);
app.use('/api/blog', blogRoutes);

// Clean SEO URLs & Landing Pages
app.get('/app', (req, res) => res.sendFile(path.join(__dirname, '../public/app.html')));
app.get('/dashboard', (req, res) => res.sendFile(path.join(__dirname, '../public/app.html')));
app.get('/about', (req, res) => res.sendFile(path.join(__dirname, '../public/about.html')));
app.get('/pricing', (req, res) => res.sendFile(path.join(__dirname, '../public/pricing.html')));
app.get('/privacy-policy', (req, res) => res.sendFile(path.join(__dirname, '../public/privacy-policy.html')));
app.get('/privacy', (req, res) => res.sendFile(path.join(__dirname, '../public/privacy-policy.html')));
app.get('/terms', (req, res) => res.sendFile(path.join(__dirname, '../public/terms.html')));
app.get('/terms-and-conditions', (req, res) => res.sendFile(path.join(__dirname, '../public/terms.html')));
app.get('/contact', (req, res) => res.sendFile(path.join(__dirname, '../public/contact.html')));
app.get('/whatsapp-group-extractor', (req, res) => res.sendFile(path.join(__dirname, '../public/whatsapp-group-extractor.html')));
app.get('/whatsapp-number-validator', (req, res) => res.sendFile(path.join(__dirname, '../public/whatsapp-number-validator.html')));
app.get('/whatsapp-business-leads-finder', (req, res) => res.sendFile(path.join(__dirname, '../public/whatsapp-business-leads-finder.html')));
app.get('/blog', (req, res) => res.sendFile(path.join(__dirname, '../public/blog.html')));
app.get('/blog/:slug', (req, res, next) => {
  const cleanSlug = String(req.params.slug || '').replace(/\.html$/, '');
  // Prevent directory traversal: allow only alphanumeric, hyphen, underscore
  if (!/^[a-zA-Z0-9_-]+$/.test(cleanSlug)) {
    return next();
  }
  const blogDir = path.resolve(__dirname, '../public/blog');
  const blogPath = path.resolve(blogDir, `${cleanSlug}.html`);
  if (blogPath.startsWith(blogDir) && fs.existsSync(blogPath)) {
    return res.sendFile(blogPath);
  }
  next();
});
app.get('/sitemap.xml', (req, res) => {
  res.header('Content-Type', 'application/xml');
  res.sendFile(path.join(__dirname, '../public/sitemap.xml'));
});
app.get('/robots.txt', (req, res) => {
  res.header('Content-Type', 'text/plain');
  res.sendFile(path.join(__dirname, '../public/robots.txt'));
});
app.get('/llms.txt', (req, res) => {
  res.header('Content-Type', 'text/plain; charset=utf-8');
  res.sendFile(path.join(__dirname, '../public/llms.txt'));
});

// SPA Fallback (Non-API routes serve landing page)
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('[Unhandled API Error]', err);
  res.status(500).json({
    ok: false,
    error: err.message || 'Internal server error'
  });
});

const waEngine = require('./services/waEngine');
const filterQueue = require('./services/filterQueue');

app.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 WAudience Server running on http://localhost:${PORT}`);
  console.log(`🌐 Official Domain: waudience.in`);
  console.log(`📡 Health Check: http://localhost:${PORT}/api/health`);
  console.log(`======================================================\n`);

  waEngine.autoResumeSessions();
  filterQueue.autoRecoverTasks();
});
