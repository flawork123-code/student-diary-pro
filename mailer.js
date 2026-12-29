'use strict';

const fs = require('node:fs');
const path = require('node:path');

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const MAIL_FROM = process.env.MAIL_FROM || process.env.EMAIL_FROM || '';
const OUTBOX_DIR = process.env.EMAIL_OUTBOX_DIR || '';
const PUBLIC_URL = process.env.PUBLIC_URL || '';

function emailConfigured() {
  return Boolean((RESEND_API_KEY && MAIL_FROM) || OUTBOX_DIR);
}

function publicBaseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL.replace(/\/+$/, '');
  const proto = req.protocol || 'https';
  return `${proto}://${req.get('host')}`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

async function sendMail({ to, subject, text, html }) {
  if (!to || !subject || !text) throw new Error('Не хватает данных письма.');
  if (RESEND_API_KEY && MAIL_FROM) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_API_KEY}` },
      body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, text, html: html || undefined }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      let detail = '';
      try {
        const data = await response.json();
        detail = data?.message || data?.error?.message || '';
      } catch {}
      throw new Error(`Resend API ${response.status}${detail ? `: ${detail}` : ''}`);
    }
    return { transport: 'resend' };
  }
  if (OUTBOX_DIR) {
    fs.mkdirSync(OUTBOX_DIR, { recursive: true });
    const file = path.join(OUTBOX_DIR, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
    fs.writeFileSync(file, JSON.stringify({ to, subject, text, html: html || '', createdAt: new Date().toISOString() }, null, 2), 'utf8');
    return { transport: 'outbox', file };
  }
  throw new Error('Почтовый сервис не настроен.');
}

module.exports = { emailConfigured, publicBaseUrl, sendMail, escapeHtml };
