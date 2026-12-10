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

  const envGmailUser =
    cleanEnv(process.env.GMAIL_USER) ||
    cleanEnv(process.env.EMAIL_USER) ||
    cleanEnv(process.env.MAIL_USER) ||
    cleanEnv(process.env.NODEMAILER_USER);
  const envGmailPass = (
    cleanEnv(process.env.GMAIL_PASSWORD) ||
    cleanEnv(process.env.GMAIL_APP_PASSWORD) ||
    cleanEnv(process.env.GMAIL_PASS) ||
    cleanEnv(process.env.EMAIL_PASSWORD) ||
    cleanEnv(process.env.EMAIL_PASS) ||
    cleanEnv(process.env.MAIL_PASSWORD) ||
    cleanEnv(process.env.MAIL_PASS) ||
    cleanEnv(process.env.NODEMAILER_PASS)
  ).replace(/\s+/g, '');

  const gmailUser = envGmailUser || 'a35406332@gmail.com';
  const gmailPassword = envGmailPass || 'tdyarpqvzmwjgjyy';
  const usingFallbackGmail = !envGmailUser || !envGmailPass;

  const smtpHost = cleanEnv(process.env.SMTP_HOST) || cleanEnv(process.env.MAIL_HOST);
  const smtpPort = Number.parseInt(process.env.SMTP_PORT || process.env.MAIL_PORT || '587', 10) || 587;
  const smtpSecureEnv = String(process.env.SMTP_SECURE || '').trim().toLowerCase();
  const smtpSecure = smtpSecureEnv ? smtpSecureEnv === 'true' : smtpPort === 465;
  const smtpUser =
    cleanEnv(process.env.SMTP_USER) ||
    cleanEnv(process.env.SMTP_EMAIL) ||
    cleanEnv(process.env.MAIL_USER);
  const smtpPass =
    cleanEnv(process.env.SMTP_PASS) ||
    cleanEnv(process.env.SMTP_PASSWORD) ||
    cleanEnv(process.env.MAIL_PASSWORD) ||
    cleanEnv(process.env.MAIL_PASS);

  const senderName =
    cleanEnv(process.env.BREVO_SENDER_NAME) ||
    cleanEnv(process.env.SENDER_NAME) ||
    cleanEnv(process.env.EMAIL_FROM_NAME) ||
    'TeacherWorld';
  const explicitSenderEmail =
    cleanEnv(process.env.BREVO_SENDER_EMAIL) ||
    cleanEnv(process.env.SENDER_EMAIL) ||
    cleanEnv(process.env.EMAIL_FROM) ||
    cleanEnv(process.env.FROM_EMAIL);
  const senderEmail = explicitSenderEmail || envGmailUser || gmailUser;

  const resendFrom = cleanEnv(process.env.RESEND_FROM_EMAIL) || `${senderName} <${senderEmail}>`;

  return {
    brevoApiKey,
    brevoSmtpKey,
    brevoSmtpUser: brevoSmtpUser || explicitSenderEmail || smtpUser || senderEmail,
    resendApiKey,
    resendFrom,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    gmailUser,
    gmailPassword,
    usingFallbackGmail,
    explicitSenderEmail,
    senderEmail,
    senderName,
  };
};

// Timeout helper: guarantees an asynchronous operation never hangs indefinitely
const withTimeout = (promise, ms = 15000) => {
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
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: false,
    },
  });
};

const sendWithTransport = async (transport, mailOptions, providerLabel) => {
  try {
    const result = await withTimeout(transport.sendMail(mailOptions), 15000);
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
        secure: cfg.smtpSecure,
        requireTLS: !cfg.smtpSecure && cfg.smtpPort === 587,
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
      });
      const customFromEmail = cfg.explicitSenderEmail || cfg.smtpUser;
      const res = await sendWithTransport(
        customTransport,
        {
          from: `"${cfg.senderName}" <${customFromEmail}>`,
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

const escapeHtml = (val) =>
  String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const sendStatusUpdate = async (
  email,
  jobTitle,
  status,
  notes = '',
  institutionName = '',
  teacherName = '',
  extra = {}
) => {
  const normalizedEmail = String(email || '').toLowerCase().trim();
  const safeNotes = notes ? escapeHtml(notes).replace(/\n/g, '<br>') : '';
  const safeTitle = escapeHtml(jobTitle || 'Teaching Position');
  const safeInstitution = escapeHtml(institutionName || 'the institution');
  const safeTeacher = escapeHtml(teacherName || 'Applicant');
  const safeStatus = escapeHtml(String(status || 'updated').replace(/-/g, ' '));
  const opts = typeof extra === 'object' && extra !== null ? extra : {};
  const interviewDateText = opts.interviewDate ? new Date(opts.interviewDate).toLocaleString() : '';
  const zoomUrl = typeof opts.zoomUrl === 'string' && opts.zoomUrl.trim() ? opts.zoomUrl.trim() : '';
  const interviewer = opts.interviewerName ? escapeHtml(opts.interviewerName) : '';
  const customSubject = opts.subject ? String(opts.subject) : null;
  const heading = escapeHtml(opts.heading || 'Application Status Update');
  const introLine = opts.introHtml
    ? opts.introHtml
    : `Your application for the position of <strong>${safeTitle}</strong> at <strong>${safeInstitution}</strong> has been updated.`;

  const statusColors = {
    applied: '#3b82f6',
    viewed: '#f59e0b',
    shortlisted: '#10b981',
    'interview-scheduled': '#2563eb',
    accepted: '#16a34a',
    rejected: '#ef4444',
    completed: '#059669',
    cancelled: '#dc2626',
  };
  const badgeColor = statusColors[String(status || '').toLowerCase()] || '#4f46e5';

  const subject = customSubject || `Application Status Update - ${jobTitle || 'TeacherWorld'} (${status})`;
  const htmlContent =
    `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #ffffff;">` +
    `<div style="background: linear-gradient(135deg, #1a5490 0%, #4f46e5 100%); padding: 24px; text-align: center;">` +
    `<h1 style="color: #fff; font-size: 24px; margin: 0;">TeacherWorld</h1>` +
    `</div>` +
    `<div style="padding: 30px; background: #f8fafc;">` +
    `<h2 style="color: #1e293b; margin-top: 0;">${heading}</h2>` +
    `<p><strong>Dear ${safeTeacher},</strong></p>` +
    `<p style="color: #334155; line-height: 1.6;">${introLine}</p>` +
    `<div style="background: white; padding: 16px; border-radius: 8px; margin: 20px 0; border-left: 4px solid ${badgeColor};">` +
    `<p style="margin: 0;"><strong>Current Status:</strong> <span style="color: ${badgeColor}; text-transform: uppercase; font-weight: bold;">${safeStatus}</span></p>` +
    `</div>` +
    (interviewDateText || zoomUrl
      ? `<div style="background: #eff6ff; padding: 16px; border-radius: 8px; margin: 20px 0; border: 1px solid #bfdbfe;">` +
        `<p style="margin: 0 0 8px 0; font-weight: bold; color: #1e3a8a;">🎥 Interview &amp; Zoom Meeting Details</p>` +
        (interviewDateText ? `<p style="margin: 4px 0; color: #1e293b;"><strong>Scheduled Time:</strong> ${escapeHtml(interviewDateText)}</p>` : '') +
        (interviewer ? `<p style="margin: 4px 0; color: #1e293b;"><strong>Interviewer:</strong> ${interviewer}</p>` : '') +
        (zoomUrl
          ? `<p style="margin: 14px 0 4px 0;"><a href="${escapeHtml(zoomUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: bold;">Join Zoom Interview</a></p>` +
            `<p style="margin: 6px 0 0 0; font-size: 12px; color: #475569; word-break: break-all;">Meeting Link: ${escapeHtml(zoomUrl)}</p>`
          : '') +
        `</div>`
      : '') +
    (safeNotes ? `<div style="background: #fffbeb; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #f59e0b;"><p style="margin: 0;"><strong>Notes:</strong></p><p style="margin: 8px 0 0 0;">${safeNotes}</p></div>` : '') +
    `<p style="color: #64748b; font-size: 13px; margin-top: 24px;">Log in to your TeacherWorld account to view complete details.</p>` +
    `</div>` +
    `</div>`;

  const textParts = [
    `Dear ${teacherName || 'Applicant'},`,
    opts.textSummary || `Your application for ${jobTitle} at ${institutionName || 'the institution'} is now: ${status}.`,
  ];
  if (interviewDateText) textParts.push(`Scheduled Interview: ${interviewDateText}`);
  if (zoomUrl) textParts.push(`Join Zoom Meeting: ${zoomUrl}`);
  if (notes) textParts.push(`Notes: ${notes}`);

  return deliverEmail({
    to: normalizedEmail,
    subject,
    htmlContent,
    textContent: textParts.join('\n\n'),
  });
};

const verifyMailer = async () => {
  const cfg = getMailerConfig();
  const checks = [];

  if (cfg.customSmtpConfigured || (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass)) {
    const t = createSmtpTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      requireTLS: !cfg.smtpSecure && cfg.smtpPort === 587,
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
    });
    try {
      await withTimeout(t.verify(), 8000);
      checks.push({ provider: 'custom-smtp', ok: true, host: cfg.smtpHost, port: cfg.smtpPort });
    } catch (e) {
      checks.push({ provider: 'custom-smtp', ok: false, error: e.message });
    } finally {
      try { t.close(); } catch (_) {}
    }
  }

  if (cfg.brevoSmtpKey && cfg.brevoSmtpUser) {
    const t = createSmtpTransport({
      host: 'smtp-relay.brevo.com',
      port: 587,
      secure: false,
      requireTLS: true,
      user: cfg.brevoSmtpUser,
      pass: cfg.brevoSmtpKey,
    });
    try {
      await withTimeout(t.verify(), 8000);
      checks.push({ provider: 'brevo-smtp', ok: true });
    } catch (e) {
      checks.push({ provider: 'brevo-smtp', ok: false, error: e.message });
    } finally {
      try { t.close(); } catch (_) {}
    }
  }

  if (cfg.gmailUser && cfg.gmailPassword) {
    const t = createSmtpTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      user: cfg.gmailUser,
      pass: cfg.gmailPassword,
    });
    try {
      await withTimeout(t.verify(), 8000);
      checks.push({ provider: 'gmail-smtp-465', ok: true, usingFallbackGmail: cfg.usingFallbackGmail });
    } catch (e) {
      checks.push({ provider: 'gmail-smtp-465', ok: false, usingFallbackGmail: cfg.usingFallbackGmail, error: e.message });
    } finally {
      try { t.close(); } catch (_) {}
    }
  }

  return {
    diagnostics: getMailerDiagnostics(),
    smtpChecks: checks,
  };
};

const getMailerDiagnostics = () => {
  const cfg = getMailerConfig();
  return {
    brevoApiConfigured: Boolean(cfg.brevoApiKey),
    brevoSmtpConfigured: Boolean(cfg.brevoSmtpKey && cfg.brevoSmtpUser),
    resendApiConfigured: Boolean(cfg.resendApiKey),
    customSmtpConfigured: Boolean(cfg.smtpHost && cfg.smtpUser && cfg.smtpPass),
    gmailEnvConfigured: !cfg.usingFallbackGmail,
    smtpHost: cfg.smtpHost || (cfg.gmailUser ? 'smtp.gmail.com' : ''),
    smtpPort: cfg.smtpHost ? cfg.smtpPort : 465,
    senderEmail: cfg.senderEmail,
    senderName: cfg.senderName,
  };
};

const defaultCfg = getMailerConfig();
const defaultTransporter = createSmtpTransport({
  host: defaultCfg.smtpHost || 'smtp.gmail.com',
  port: defaultCfg.smtpHost ? defaultCfg.smtpPort : 465,
  secure: defaultCfg.smtpHost ? defaultCfg.smtpSecure : true,
  user: defaultCfg.smtpUser || defaultCfg.gmailUser,
  pass: defaultCfg.smtpPass || defaultCfg.gmailPassword,
});

module.exports = {
  sendOTP,
  sendStatusUpdate,
  deliverEmail,
  verifyMailer,
  transporter: defaultTransporter,
  sendOTPViaGmail,
  sendOTPEmail: sendOTPViaGmail,
  getMailerDiagnostics,
};
