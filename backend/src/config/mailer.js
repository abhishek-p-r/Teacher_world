const nodemailer = require('nodemailer');
const axios = require('axios');

const PLACEHOLDER_PATTERNS = [
  /^your_/i,
  /^<.*>$/,
  /your_email@/i,
  /your-email@/i,
  /example\.com$/i,
  /replace_me/i,
];

const cleanEnv = (val) => {
  if (val === undefined || val === null) return '';
  const trimmed = String(val).trim();
  if (!trimmed) return '';
  if (PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed))) return '';
  return trimmed;
};

/**
 * Read mailer configuration dynamically from process.env so dotenv load order never causes stale values.
 */
const getMailerConfig = () => {
  const rawBrevoKey = cleanEnv(process.env.BREVO_API_KEY);
  const isBrevoSmtpKey = rawBrevoKey.startsWith('xsmtpsib-');

  const brevoApiKey = rawBrevoKey && !isBrevoSmtpKey ? rawBrevoKey : '';
  const brevoSmtpKey = cleanEnv(process.env.BREVO_SMTP_KEY) || (isBrevoSmtpKey ? rawBrevoKey : '');
  const brevoSmtpUser = cleanEnv(process.env.BREVO_SMTP_USER);

  const resendApiKey = cleanEnv(process.env.RESEND_API_KEY);

  const envGmailUser = cleanEnv(process.env.GMAIL_USER) || cleanEnv(process.env.EMAIL_USER);
  const envGmailPass = (
    cleanEnv(process.env.GMAIL_PASSWORD) ||
    cleanEnv(process.env.EMAIL_PASSWORD) ||
    cleanEnv(process.env.EMAIL_PASS)
  ).replace(/\s+/g, '');

  const gmailUser = envGmailUser || 'a35406332@gmail.com';
  const gmailPassword = envGmailPass || 'tdyarpqvzmwjgjyy';
  const usingFallbackGmail = !envGmailUser || !envGmailPass;

  const smtpHost = cleanEnv(process.env.SMTP_HOST);
  const smtpPort = Number.parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const smtpUser = cleanEnv(process.env.SMTP_USER) || cleanEnv(process.env.SMTP_EMAIL);
  const smtpPass = cleanEnv(process.env.SMTP_PASS) || cleanEnv(process.env.SMTP_PASSWORD);

  const senderName = cleanEnv(process.env.BREVO_SENDER_NAME) || cleanEnv(process.env.SENDER_NAME) || 'TeacherWorld';
  const senderEmail =
    cleanEnv(process.env.BREVO_SENDER_EMAIL) ||
    cleanEnv(process.env.SENDER_EMAIL) ||
    gmailUser;

  const resendFrom = cleanEnv(process.env.RESEND_FROM_EMAIL) || `${senderName} <${senderEmail}>`;

  return {
    brevoApiKey,
    brevoSmtpKey,
    brevoSmtpUser: brevoSmtpUser || senderEmail,
    resendApiKey,
    resendFrom,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    gmailUser,
    gmailPassword,
    usingFallbackGmail,
    senderEmail,
    senderName,
  };
};

// Timeout helper: guarantees an asynchronous operation never hangs indefinitely
const withTimeout = (promise, ms = 7000) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Operation timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const createSmtpTransport = ({ host, port, secure, user, pass, requireTLS = false }) => {
  return nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS,
    auth: { user, pass },
    family: 4, // Prefer IPv4 to avoid ENETUNREACH/ETIMEDOUT on cloud containers without IPv6
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 7000,
    tls: {
      rejectUnauthorized: false,
    },
  });
};

const sendWithTransport = async (transport, mailOptions, providerLabel) => {
  try {
    const result = await withTimeout(transport.sendMail(mailOptions), 7000);
    return {
      success: true,
      messageId: result.messageId,
      provider: providerLabel,
    };
  } finally {
    try {
      if (typeof transport.close === 'function') {
        transport.close();
      }
    } catch (_) {
      // Ignore transport cleanup errors
    }
  }
};

/**
 * Send email via Brevo REST API (HTTPS Port 443)
 */
const sendViaBrevoAPI = async ({ to, subject, htmlContent, textContent }, cfg = getMailerConfig()) => {
  if (!cfg.brevoApiKey) {
    return { success: false, reason: 'BREVO_API_KEY not configured' };
  }

  const payload = {
    sender: { name: cfg.senderName, email: cfg.senderEmail },
    to: [{ email: to.toLowerCase().trim() }],
    subject,
    htmlContent,
    textContent: textContent || subject,
  };

  try {
    const response = await axios.post('https://api.brevo.com/v3/smtp/email', payload, {
      headers: {
        accept: 'application/json',
        'api-key': cfg.brevoApiKey,
        'content-type': 'application/json',
      },
      timeout: 8000,
    });

    if (response.status === 200 || response.status === 201) {
      console.log(`[MAILER] Email successfully sent via Brevo API to ${to} (MessageId: ${response.data?.messageId || 'ok'})`);
      return { success: true, messageId: response.data?.messageId, provider: 'brevo-api' };
    }
    return { success: false, reason: `Brevo API HTTP status ${response.status}` };
  } catch (err) {
    const apiMsg = err.response?.data?.message || err.response?.data?.code;
    const errorDetails = apiMsg ? `${apiMsg} (HTTP ${err.response?.status})` : err.message;
    console.warn(`[MAILER] Brevo API failed for ${to}: ${errorDetails}`);
    return { success: false, reason: errorDetails };
  }
};

/**
 * Send email via Resend REST API (HTTPS Port 443)
 */
const sendViaResendAPI = async ({ to, subject, htmlContent, textContent }, cfg = getMailerConfig()) => {
  if (!cfg.resendApiKey) {
    return { success: false, reason: 'RESEND_API_KEY not configured' };
  }

  try {
    const response = await axios.post(
      'https://api.resend.com/emails',
      {
        from: cfg.resendFrom,
        to: [to.toLowerCase().trim()],
        subject,
        html: htmlContent,
        text: textContent || subject,
      },
      {
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 8000,
      }
    );

    if (response.status >= 200 && response.status < 300) {
      console.log(`[MAILER] Email successfully sent via Resend API to ${to} (Id: ${response.data?.id || 'ok'})`);
      return { success: true, messageId: response.data?.id, provider: 'resend-api' };
    }
    return { success: false, reason: `Resend API HTTP status ${response.status}` };
  } catch (err) {
    const apiMsg = err.response?.data?.message || err.message;
    console.warn(`[MAILER] Resend API failed for ${to}: ${apiMsg}`);
    return { success: false, reason: apiMsg };
  }
};

/**
 * Unified email delivery pipeline: tries HTTPS transactional APIs first, then SMTP relays/Gmail.
 */
const deliverEmail = async ({ to, subject, htmlContent, textContent }) => {
  const normalizedEmail = String(to || '').toLowerCase().trim();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return { success: false, error: 'Invalid recipient email address', attempts: [] };
  }

  const cfg = getMailerConfig();
  const attempts = [];

  // 1. Brevo REST API (HTTPS)
  if (cfg.brevoApiKey) {
    const brevoRes = await sendViaBrevoAPI(
      { to: normalizedEmail, subject, htmlContent, textContent },
      cfg
    );
    if (brevoRes.success) return brevoRes;
    attempts.push({ provider: 'brevo-api', reason: brevoRes.reason });
  }

  // 2. Resend REST API (HTTPS)
  if (cfg.resendApiKey) {
    const resendRes = await sendViaResendAPI(
      { to: normalizedEmail, subject, htmlContent, textContent },
      cfg
    );
    if (resendRes.success) return resendRes;
    attempts.push({ provider: 'resend-api', reason: resendRes.reason });
  }

  // 3. Brevo SMTP Relay (supports xsmtpsib- keys)
  if (cfg.brevoSmtpKey && cfg.brevoSmtpUser) {
    try {
      const brevoTransport = createSmtpTransport({
        host: 'smtp-relay.brevo.com',
        port: 587,
        secure: false,
        requireTLS: true,
        user: cfg.brevoSmtpUser,
        pass: cfg.brevoSmtpKey,
      });
      const res = await sendWithTransport(
        brevoTransport,
        {
          from: `"${cfg.senderName}" <${cfg.senderEmail}>`,
          to: normalizedEmail,
          subject,
          text: textContent,
          html: htmlContent,
        },
        'brevo-smtp'
      );
      console.log(`[MAILER] Email sent via Brevo SMTP to ${normalizedEmail} (MessageId: ${res.messageId})`);
      return res;
    } catch (err) {
      console.warn(`[MAILER] Brevo SMTP failed for ${normalizedEmail}: ${err.message}`);
      attempts.push({ provider: 'brevo-smtp', reason: err.message });
    }
  }

  // 4. Custom SMTP (SMTP_HOST / SMTP_USER / SMTP_PASS)
  if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass) {
    try {
      const customTransport = createSmtpTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        requireTLS: cfg.smtpPort === 587,
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
      });
      const res = await sendWithTransport(
        customTransport,
        {
          from: `"${cfg.senderName}" <${cfg.senderEmail || cfg.smtpUser}>`,
          to: normalizedEmail,
          subject,
          text: textContent,
          html: htmlContent,
        },
        'custom-smtp'
      );
      console.log(`[MAILER] Email sent via Custom SMTP (${cfg.smtpHost}) to ${normalizedEmail}`);
      return res;
    } catch (err) {
      console.warn(`[MAILER] Custom SMTP failed for ${normalizedEmail}: ${err.message}`);
      attempts.push({ provider: 'custom-smtp', reason: err.message });
    }
  }

  // 5. Gmail SMTP fallback (Port 465 SSL, then Port 587 STARTTLS)
  if (cfg.gmailUser && cfg.gmailPassword) {
    if (cfg.usingFallbackGmail) {
      console.warn('[MAILER] GMAIL_USER / GMAIL_PASSWORD not set in environment; attempting built-in fallback credentials.');
    }

    const gmailMailOptions = {
      from: `"${cfg.senderName} Support" <${cfg.gmailUser}>`,
      to: normalizedEmail,
      subject,
      text: textContent,
      html: htmlContent,
    };

    try {
      const t465 = createSmtpTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        user: cfg.gmailUser,
        pass: cfg.gmailPassword,
      });
      const res = await sendWithTransport(t465, gmailMailOptions, 'gmail-smtp-465');
      console.log(`[MAILER] Email sent via Gmail Port 465 to ${normalizedEmail} (MessageId: ${res.messageId})`);
      return res;
    } catch (err465) {
      console.warn(`[MAILER] Gmail Port 465 failed for ${normalizedEmail}: ${err465.message}`);
      attempts.push({ provider: 'gmail-smtp-465', reason: err465.message });
    }

    try {
      const t587 = createSmtpTransport({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        requireTLS: true,
        user: cfg.gmailUser,
        pass: cfg.gmailPassword,
      });
      const res = await sendWithTransport(t587, gmailMailOptions, 'gmail-smtp-587');
      console.log(`[MAILER] Email sent via Gmail Port 587 to ${normalizedEmail} (MessageId: ${res.messageId})`);
      return res;
    } catch (err587) {
      console.warn(`[MAILER] Gmail Port 587 failed for ${normalizedEmail}: ${err587.message}`);
      attempts.push({ provider: 'gmail-smtp-587', reason: err587.message });
    }
  }

  const lastReason = attempts.length > 0 ? attempts[attempts.length - 1].reason : 'No email provider configured';
  console.error(`[MAILER] ALL email delivery providers failed for ${normalizedEmail}:`, attempts);
  return {
    success: false,
    error: lastReason,
    attempts,
  };
};

/**
 * Send OTP via configured email providers (Brevo API / Resend / SMTP / Gmail)
 */
const sendOTPViaGmail = async (email, otp) => {
  const normalizedEmail = String(email || '').toLowerCase().trim();
  const cleanOtp = String(otp || '').trim();
  console.log(`[AUTH-OTP] 🔐 Verification Code generated for ${normalizedEmail}: [${cleanOtp}]`);
  const subject = `TeacherWorld - Your Verification Code is ${cleanOtp}`;
  const textContent = `Welcome to TeacherWorld!\n\nYour 6-digit email verification code is: ${cleanOtp}\n\nThis code will expire in 15 minutes.\nIf you did not request this code, please ignore this email.`;
  const htmlContent =
    '<div style="font-family: Arial, -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">' +
    '<div style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 32px 24px; text-align: center;">' +
    '<h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 700; letter-spacing: -0.5px;">TeacherWorld</h1>' +
    '<p style="color: #e0e7ff; margin: 8px 0 0 0; font-size: 15px;">Empowering Educators & Institutions</p>' +
    '</div>' +
    '<div style="padding: 36px 32px; background: #ffffff;">' +
    '<h2 style="color: #1e293b; margin: 0 0 12px 0; font-size: 20px; font-weight: 600;">Email Verification Required</h2>' +
    '<p style="color: #475569; font-size: 15px; line-height: 1.6; margin: 0 0 24px 0;">' +
    'Thank you for registering with TeacherWorld. To complete your registration and activate your account, please enter the 6-digit verification code below:' +
    '</p>' +
    '<div style="background: #f8fafc; padding: 24px; text-align: center; border-radius: 10px; margin: 24px 0; border: 2px dashed #6366f1;">' +
    '<span style="color: #4338ca; letter-spacing: 8px; font-size: 36px; font-weight: 800; font-family: monospace; display: inline-block;">' +
    cleanOtp +
    '</span>' +
    '</div>' +
    '<div style="background: #f1f5f9; padding: 14px 18px; border-radius: 8px; margin: 20px 0;">' +
    '<p style="color: #334155; font-size: 13px; margin: 0; line-height: 1.5;">' +
    '⏳ <strong>Security Notice:</strong> This code is valid for <strong>15 minutes</strong>. Never share this code with anyone.' +
    '</p>' +
    '</div>' +
    '<p style="color: #94a3b8; font-size: 13px; line-height: 1.5; margin: 24px 0 0 0; border-top: 1px solid #f1f5f9; padding-top: 20px;">' +
    'If you did not attempt to register on TeacherWorld, please disregard this email or contact support.' +
    '</p>' +
    '</div>' +
    '<div style="background: #f8fafc; padding: 18px 24px; text-align: center; border-top: 1px solid #e2e8f0;">' +
    '<p style="color: #94a3b8; font-size: 12px; margin: 0;">© 2026 TeacherWorld. All rights reserved.</p>' +
    '</div>' +
    '</div>';

  return deliverEmail({ to: normalizedEmail, subject, htmlContent, textContent });
};

const sendOTP = async (email, otp) => {
  return sendOTPViaGmail(email, otp);
};

const sendStatusUpdate = async (email, jobTitle, status, notes = '', institutionName = '', teacherName = '') => {
  const normalizedEmail = String(email || '').toLowerCase().trim();
  const safeNotes = notes
    ? String(notes)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
        .replace(/\n/g, '<br>')
    : '';

  const subject = `Application Status Update - ${jobTitle}`;
  const htmlContent =
    `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #ddd; border-radius: 8px; overflow: hidden;">` +
    `<div style="background-color: #4f46e5; padding: 20px; text-align: center;">` +
    `<h1 style="color: #fff; font-size: 24px; margin: 0;">TeacherWorld</h1>` +
    `</div>` +
    `<div style="padding: 30px; background: #f8fafc;">` +
    `<h2 style="color: #1e293b; margin-top: 0;">Application Status Update</h2>` +
    `<p><strong>Dear ${teacherName || 'Teacher'},</strong></p>` +
    `<p>Your application for the position of <strong>${jobTitle}</strong> at <strong>${institutionName || 'the institution'}</strong> has been updated.</p>` +
    `<div style="background: white; padding: 15px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #4f46e5;">` +
    `<p style="margin: 0;"><strong>Current Status:</strong> <span style="color: #4f46e5; text-transform: uppercase; font-weight: bold;">${status}</span></p>` +
    `</div>` +
    (safeNotes ? `<div style="background: #fff3cd; padding: 15px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #ffc107;"><p style="margin: 0;"><strong>Additional Notes:</strong></p><p style="margin: 10px 0 0 0;">${safeNotes}</p></div>` : '') +
    `<p style="color: #64748b; font-size: 14px; margin-top: 24px;">Log in to your TeacherWorld account to view complete details.</p>` +
    `</div>` +
    `</div>`;

  return deliverEmail({
    to: normalizedEmail,
    subject,
    htmlContent,
    textContent: `Your application for ${jobTitle} at ${institutionName || 'the institution'} is now: ${status}.`,
  });
};

const getMailerDiagnostics = () => {
  const cfg = getMailerConfig();
  return {
    brevoApiConfigured: Boolean(cfg.brevoApiKey),
    brevoSmtpConfigured: Boolean(cfg.brevoSmtpKey && cfg.brevoSmtpUser),
    resendApiConfigured: Boolean(cfg.resendApiKey),
    customSmtpConfigured: Boolean(cfg.smtpHost && cfg.smtpUser && cfg.smtpPass),
    gmailEnvConfigured: !cfg.usingFallbackGmail,
    senderEmail: cfg.senderEmail,
    senderName: cfg.senderName,
  };
};

const defaultCfg = getMailerConfig();
const defaultTransporter = createSmtpTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  user: defaultCfg.gmailUser,
  pass: defaultCfg.gmailPassword,
});

module.exports = {
  sendOTP,
  sendStatusUpdate,
  transporter: defaultTransporter,
  sendOTPViaGmail,
  sendOTPEmail: sendOTPViaGmail,
  getMailerDiagnostics,
};
