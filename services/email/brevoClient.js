const axios = require('axios');
const { EmailDeliveryError } = require('./errors');

const DEFAULT_EMAIL_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_ORIGIN = 'https://api.brevo.com/v3';

function redact(value) {
  return String(value || '')
    .replace(/xkeysib-[a-z0-9-]+/gi, '[redacted]')
    .slice(0, 300);
}

function loadConfig(overrides = {}) {
  return {
    apiKey: String(overrides.apiKey ?? process.env.BREVO_API_KEY ?? '').trim(),
    senderEmail: String(overrides.senderEmail ?? process.env.BREVO_SENDER_EMAIL ?? '').trim(),
    senderName: String(overrides.senderName ?? process.env.BREVO_SENDER_NAME ?? 'FuelNet Negombo').trim(),
    apiUrl: String(overrides.apiUrl ?? process.env.BREVO_API_URL ?? DEFAULT_EMAIL_URL).trim(),
  };
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));
}

const verifiedSenderCache = new Map();

async function assertVerifiedSender(config) {
  const key = config.senderEmail.toLowerCase();
  const cached = verifiedSenderCache.get(key);
  if (cached && Date.now() - cached.checkedAt < 5 * 60 * 1000) {
    if (!cached.verified) {
      throw new EmailDeliveryError(
        'The sender email is not a verified Brevo sender. Verify it in Brevo and set BREVO_SENDER_EMAIL to that address.',
        'sender'
      );
    }
    return;
  }

  const senders = await listSenders({ apiKey: config.apiKey });
  const verified = senders.some(
    (sender) => sender.active && String(sender.email || '').toLowerCase() === key
  );
  verifiedSenderCache.set(key, { verified, checkedAt: Date.now() });
  if (!verified) {
    throw new EmailDeliveryError(
      'The sender email is not a verified Brevo sender. Verify it in Brevo and set BREVO_SENDER_EMAIL to that address.',
      'sender'
    );
  }
}

function assertSendable(config) {
  if (!config.apiKey) {
    throw new EmailDeliveryError('Brevo API key is not configured on the server.', 'config');
  }
  if (!config.apiUrl.startsWith('https://')) {
    throw new EmailDeliveryError('Brevo API URL must use HTTPS.', 'config');
  }
  if (!isEmail(config.senderEmail)) {
    throw new EmailDeliveryError(
      'Brevo sender email is missing or invalid. Set BREVO_SENDER_EMAIL to an address verified in Brevo.',
      'sender'
    );
  }
}

function providerMessage(data) {
  if (!data) return 'Email provider rejected the request.';
  if (typeof data === 'string') return redact(data);
  return redact(data.message || data.code || 'Email provider rejected the request.');
}

function interpretFailure(status, data) {
  if (status === 401 || status === 403) {
    throw new EmailDeliveryError('Brevo rejected the API key or account permissions.', 'auth');
  }
  const message = providerMessage(data);
  if (/sender|not valid|from email|unrecognized/i.test(message)) {
    throw new EmailDeliveryError(
      'Brevo rejected the sender. Verify that address in Brevo, then set BREVO_SENDER_EMAIL to the verified address.',
      'sender'
    );
  }
  throw new EmailDeliveryError(`Email provider rejected the message. ${message}`, 'provider');
}

async function brevoRequest(config, method, url, data) {
  if (!config.apiKey) {
    throw new EmailDeliveryError('Brevo API key is not configured on the server.', 'config');
  }
  if (!String(url).startsWith('https://')) {
    throw new EmailDeliveryError('Brevo API URL must use HTTPS.', 'config');
  }

  try {
    return await axios({
      method,
      url,
      data,
      timeout: 15000,
      headers: {
        'api-key': config.apiKey,
        accept: 'application/json',
        'content-type': 'application/json',
      },
      validateStatus: () => true,
    });
  } catch (err) {
    const refused = err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN' || err.code === 'ETIMEDOUT' || err.code === 'ECONNABORTED';
    throw new EmailDeliveryError(
      refused
        ? 'Could not reach Brevo. Check the network connection and try again.'
        : 'The email request failed before Brevo accepted it.',
      'network'
    );
  }
}

async function sendTransactionalEmail({ toEmail, toName, subject, html, text, config: overrides } = {}) {
  const config = loadConfig(overrides);
  assertSendable(config);
  await assertVerifiedSender(config);
  if (!isEmail(toEmail)) {
    throw new EmailDeliveryError('Recipient email is invalid.', 'recipient');
  }

  const response = await brevoRequest(config, 'post', config.apiUrl, {
    sender: {
      email: config.senderEmail,
      name: config.senderName || 'FuelNet Negombo',
    },
    to: [{ email: toEmail, name: toName || toEmail }],
    subject,
    htmlContent: html,
    textContent: text,
  });

  if (response.status < 200 || response.status >= 300) {
    interpretFailure(response.status, response.data);
  }

  const messageId = response.data && response.data.messageId ? String(response.data.messageId) : null;
  if (!messageId) {
    throw new EmailDeliveryError('Brevo did not confirm that it accepted the email.', 'provider');
  }

  return { delivered: true, messageId };
}

async function listSenders(overrides) {
  const config = loadConfig(overrides);
  const response = await brevoRequest(config, 'get', `${BREVO_ORIGIN}/senders`);
  if (response.status < 200 || response.status >= 300) {
    interpretFailure(response.status, response.data);
  }
  const senders = Array.isArray(response.data && response.data.senders) ? response.data.senders : [];
  return senders.map((sender) => ({
    email: sender.email,
    name: sender.name,
    active: Boolean(sender.active),
  }));
}

async function getAccount(overrides) {
  const config = loadConfig(overrides);
  const response = await brevoRequest(config, 'get', `${BREVO_ORIGIN}/account`);
  if (response.status < 200 || response.status >= 300) {
    interpretFailure(response.status, response.data);
  }
  return {
    email: response.data && response.data.email ? response.data.email : null,
    company: response.data && response.data.companyName ? response.data.companyName : null,
  };
}

module.exports = {
  sendTransactionalEmail,
  listSenders,
  getAccount,
  loadConfig,
  DEFAULT_EMAIL_URL,
};
