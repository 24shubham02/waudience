/**
 * src/services/email.js — Dynamic SMTP Email Delivery Service
 * -------------------------------------------------------------------------
 * Dynamically creates a Nodemailer transporter using the SMTP configuration
 * managed in the Super Admin dashboard.
 */

const nodemailer = require('nodemailer');
const db = require('../db');

function getTransporter(overrideConfig = null) {
  const cfg = overrideConfig || db.getAdminSettings();

  if (!cfg.smtpHost || !cfg.smtpUser) {
    return null;
  }

  return nodemailer.createTransport({
    host: cfg.smtpHost,
    port: Number(cfg.smtpPort) || 587,
    secure: Boolean(cfg.smtpSecure),
    auth: {
      user: cfg.smtpUser,
      pass: cfg.smtpPass
    },
    tls: {
      rejectUnauthorized: false // avoids self-signed SSL errors on some VPS
    }
  });
}

async function testSmtpConnection(config) {
  const transporter = getTransporter(config);
  if (!transporter) {
    throw new Error('SMTP host and user must be configured.');
  }

  // Verify connection configuration
  await transporter.verify();

  // Send a test email to the user or admin
  const info = await transporter.sendMail({
    from: config.smtpFrom || config.smtpUser,
    to: config.adminEmail || config.smtpUser,
    subject: '✅ WAudience — SMTP Test Successful',
    text: 'Your SMTP configuration on WAudience (waudience.in) is working perfectly!',
    html: `
      <div style="font-family: sans-serif; padding: 20px; background: #f9f9f9;">
        <h2 style="color: #10b981;">✅ SMTP Test Successful!</h2>
        <p>Your SMTP mail server has been successfully verified on <strong>WAudience (waudience.in)</strong>.</p>
        <p style="color: #666; font-size: 12px;">Sent at ${new Date().toISOString()}</p>
      </div>
    `
  });

  return info;
}

async function sendOtpEmail(toEmail, otpCode, type = 'Login') {
  const transporter = getTransporter();

  // If no SMTP configured yet, log to console for development mode
  if (!transporter) {
    console.log(`\n======================================================`);
    console.log(`[DEV MODE — NO SMTP] OTP for ${toEmail}: >>> ${otpCode} <<< (${type})`);
    console.log(`======================================================\n`);
    return { devMode: true, delivered: true };
  }

  const settings = db.getAdminSettings();

  const info = await transporter.sendMail({
    from: settings.smtpFrom || settings.smtpUser,
    to: toEmail,
    subject: `🔐 ${otpCode} is your WAudience verification code`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 30px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px;">
        <h2 style="margin-top: 0; color: #111827; font-size: 20px;">WAudience Verification</h2>
        <p style="color: #4b5563; font-size: 15px; line-height: 1.5;">
          Use the following one-time code to complete your <strong>${type}</strong> on WAudience:
        </p>
        <div style="margin: 25px 0; text-align: center;">
          <span style="display: inline-block; padding: 12px 28px; font-size: 30px; font-weight: 700; letter-spacing: 6px; color: #10b981; background: #ecfdf5; border-radius: 8px; border: 1px dashed #10b981;">
            ${otpCode}
          </span>
        </div>
        <p style="color: #6b7280; font-size: 13px;">
          This code is valid for <strong>5 minutes</strong>. If you did not request this code, you can safely ignore this email.
        </p>
        <hr style="border: none; border-top: 1px solid #f3f4f6; margin: 20px 0;" />
        <p style="color: #9ca3af; font-size: 12px; margin-bottom: 0;">
          WAudience — Community & Contact Intelligence (waudience.in)
        </p>
      </div>
    `
  });

  return info;
}

module.exports = {
  getTransporter,
  testSmtpConnection,
  sendOtpEmail
};
