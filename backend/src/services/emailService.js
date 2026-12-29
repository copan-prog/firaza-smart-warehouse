import nodemailer from 'nodemailer';
import { env, isSmtpConfigured } from '../config/env.js';
import { ApiError } from '../utils/errors.js';

const SMTP_CONNECTION_TIMEOUT_MS = 10000;
const SMTP_GREETING_TIMEOUT_MS = 10000;
const SMTP_SOCKET_TIMEOUT_MS = 15000;

let cachedTransporter = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getTransporter() {
  if (!isSmtpConfigured()) {
    return null;
  }
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: {
        user: env.smtp.user,
        pass: env.smtp.pass,
      },
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    });
  }
  return cachedTransporter;
}

// Keep public health response free of internal SMTP host/port metadata
export function getEmailServiceStatus() {
  if (isSmtpConfigured()) {
    return { status: 'smtp_configured' };
  }
  return {
    status: env.nodeEnv === 'production' ? 'unconfigured' : 'console_fallback',
  };
}

export function getEmailServiceStartupSummary() {
  if (isSmtpConfigured()) {
    return {
      status: 'smtp_configured',
      host: env.smtp.host,
      port: env.smtp.port,
    };
  }
  return {
    status: env.nodeEnv === 'production' ? 'unconfigured' : 'console_fallback',
  };
}

function buildOtpEmailContent({ recipientName, otp, expiresInMinutes }) {
  const safeName = escapeHtml(recipientName || 'Pengguna');
  const safeOtp = escapeHtml(otp);
  const subject = `[Firaza] Kode OTP Reset Kata Sandi: ${otp}`;

  const text = [
    `Halo ${recipientName || 'Pengguna'},`,
    '',
    'Kami menerima permintaan reset kata sandi untuk akun Firaza Smart Warehouse Anda.',
    '',
    `Kode OTP Anda: ${otp}`,
    `Berlaku selama ${expiresInMinutes} menit.`,
    '',
    'Jangan bagikan kode ini kepada siapa pun. Jika Anda tidak meminta reset kata sandi, abaikan email ini.',
    '',
    'Terima kasih,',
    'Tim Firaza Smart Warehouse',
  ].join('\n');

  const html = `<!doctype html>
<html lang="id">
  <body style="margin:0;padding:24px;background-color:#F5F9F7;font-family:Segoe UI,Arial,sans-serif;color:#182A2A;">
    <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E9E6;border-radius:12px;overflow:hidden;">
      <div style="background:#157A62;padding:20px 24px;color:#FFFFFF;">
        <h1 style="margin:0;font-size:18px;font-weight:700;">Firaza Smart Warehouse</h1>
        <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">Verifikasi Reset Kata Sandi</p>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 12px;font-size:14px;">Halo <strong>${safeName}</strong>,</p>
        <p style="margin:0 0 18px;font-size:13px;line-height:1.55;color:#4F655D;">
          Gunakan kode verifikasi (OTP) berikut untuk melanjutkan proses reset kata sandi akun Anda:
        </p>
        <div style="margin:20px 0;padding:16px;text-align:center;background:#ECF2EF;border:1px dashed #157A62;border-radius:10px;">
          <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#157A62;font-family:Consolas,monospace;">
            ${safeOtp}
          </span>
        </div>
        <p style="margin:0 0 12px;font-size:12px;color:#596F69;">
          Kode ini berlaku selama <strong>${expiresInMinutes} menit</strong> dan hanya dapat digunakan satu kali.
        </p>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#6C7B7B;">
          Jangan bagikan kode OTP ini kepada siapa pun. Jika Anda tidak merasa meminta reset kata sandi, Anda dapat mengabaikan email ini dengan aman.
        </p>
      </div>
    </div>
  </body>
</html>`;

  return { subject, text, html };
}

export async function sendPasswordResetOtpEmail({
  to,
  otp,
  recipientName = 'Admin Firaza',
  expiresInMinutes = 5,
}) {
  const transporter = getTransporter();
  const { subject, text, html } = buildOtpEmailContent({
    recipientName,
    otp,
    expiresInMinutes,
  });

  if (!transporter) {
    if (env.nodeEnv === 'production') {
      throw new ApiError(
        'Layanan pengirim email (SMTP) belum dikonfigurasi pada server.',
        503,
      );
    }

    console.log('');
    console.log('==============================================================');
    console.log('[email:dev-fallback] SMTP belum diatur - OTP dicetak di konsol');
    console.log(`  Kepada  : ${to}`);
    console.log(`  Kode OTP: ${otp}`);
    console.log(`  Berlaku : ${expiresInMinutes} menit`);
    console.log('==============================================================');
    console.log('');

    return { deliveredVia: 'console_fallback' };
  }

  try {
    const info = await transporter.sendMail({
      from: env.smtp.from,
      to,
      subject,
      text,
      html,
    });
    return {
      deliveredVia: 'smtp',
      messageId: info?.messageId ?? null,
    };
  } catch (error) {
    console.error(`[email] Gagal mengirim email OTP ke ${to}:`, error?.message || error);
    throw new ApiError(
      'Gagal mengirim email kode OTP. Periksa konfigurasi SMTP server.',
      502,
    );
  }
}
