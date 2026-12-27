/**
 * src/services/whatsappOtp.js — WhatsApp Cloud API Official OTP Dispatcher
 * -------------------------------------------------------------------------
 * Sends official WhatsApp template messages for user signup & passwordless login
 * using Meta's Cloud API graph endpoint.
 */

const db = require('../db');

const DEFAULT_PHONE_ID = process.env.WA_CLOUD_PHONE_ID || '936092172915520';
const DEFAULT_TOKEN = process.env.WA_CLOUD_TOKEN || 'EAAVJ97SWfOcBSqdxL3TJX0p8ZBnSWEZCDDM8D7nw7uGzSBJKGN4ZCdQ3S6AQL8G6GiEuNTwwxcsh9Nn3R2DH4XMigKkmP5Ndvr1A8omDX7HVnhfl3EytKzly0lMnePvQ4w8tJEo2CjQZBZB1AsgzbQWv1r2O5DSe9coLetZCe3y5AcZBCFQZCxfZCtgpXZAkBqFwZDZD';
const DEFAULT_TEMPLATE = process.env.WA_CLOUD_TEMPLATE || 'otp_login';

/**
 * Dispatches an official WhatsApp template OTP to the user's mobile number.
 */
async function sendWhatsappOtp(toPhone, otpCode) {
  const settings = db.getAdminSettings() || {};
  const phoneId = settings.waCloudPhoneId || DEFAULT_PHONE_ID;
  const token = settings.waCloudToken || DEFAULT_TOKEN;
  const templateName = settings.waCloudTemplate || DEFAULT_TEMPLATE;

  // Normalize phone number to digits only (e.g. +91 88715 71321 -> 918871571321)
  const cleanPhone = String(toPhone || '').replace(/\D/g, '');
  if (!cleanPhone || cleanPhone.length < 10) {
    throw new Error(`Invalid WhatsApp phone number: ${toPhone}`);
  }

  const url = `https://graph.facebook.com/v17.0/${phoneId}/messages`;

  const payload = {
    messaging_product: 'whatsapp',
    to: cleanPhone,
    type: 'template',
    template: {
      name: templateName,
      language: { code: 'en_US' },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: String(otpCode) }]
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: String(otpCode) }]
        }
      ]
    }
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = await res.json();

  if (!res.ok || data.error) {
    const errorMsg = data.error?.message || `WhatsApp Cloud API error (HTTP ${res.status})`;
    console.error('[WhatsApp Cloud API Error]', data.error || data);
    throw new Error(errorMsg);
  }

  const messageId = data.messages?.[0]?.id;
  console.log(`[WhatsApp OTP Dispatched] To: ${cleanPhone} | MessageId: ${messageId}`);
  return { ok: true, messageId };
}

module.exports = {
  sendWhatsappOtp
};
