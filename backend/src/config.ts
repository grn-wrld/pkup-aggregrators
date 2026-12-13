import 'dotenv/config';

const env = process.env;
const isProd = env.NODE_ENV === 'production';

const jwtSecret = env.JWT_SECRET ?? 'dev-secret-change-me';
if (isProd && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET must be set (32+ chars) in production');
}

export const config = {
  isProd,
  port: Number(env.PORT ?? 8080),
  databaseUrl: env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/pickup',
  dbSsl: env.DB_SSL === 'true',
  jwtSecret,
  corsOrigin: (env.CORS_ORIGIN ?? 'http://localhost:5173').split(','),
  publicWebUrl: env.PUBLIC_WEB_URL ?? 'http://localhost:5173',
  razorpay: {
    keyId: env.RAZORPAY_KEY_ID ?? '',
    keySecret: env.RAZORPAY_KEY_SECRET ?? '',
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET ?? '',
  },
  twilio: {
    sid: env.TWILIO_ACCOUNT_SID ?? '',
    token: env.TWILIO_AUTH_TOKEN ?? '',
    smsFrom: env.TWILIO_SMS_FROM ?? '',
    whatsappFrom: env.TWILIO_WHATSAPP_FROM ?? '', // e.g. whatsapp:+14155238886
  },
  smtp: {
    host: env.SMTP_HOST ?? '', // e.g. email-smtp.ap-south-1.amazonaws.com (SES)
    port: Number(env.SMTP_PORT ?? 587),
    user: env.SMTP_USER ?? '',
    pass: env.SMTP_PASS ?? '',
    from: env.EMAIL_FROM ?? '',
  },
};
