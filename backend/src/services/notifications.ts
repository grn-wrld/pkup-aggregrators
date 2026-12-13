import nodemailer from 'nodemailer';
import { config } from '../config';

export interface Recipient {
  name: string;
  phone: string; // 10-digit Indian mobile or +91XXXXXXXXXX
  email?: string | null;
}

export function toE164(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 10 ? `+91${digits}` : `+${digits}`;
}

async function twilioSend(to: string, from: string, body: string) {
  const { sid, token } = config.twilio;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
  });
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${await res.text()}`);
}

let mailer: nodemailer.Transporter | undefined;
function getMailer() {
  mailer ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  });
  return mailer;
}

/**
 * Sends over every configured channel (SMS, WhatsApp, email). A failure on one
 * channel never blocks the others or the calling request. With nothing
 * configured (local dev) the message is logged.
 */
export async function notify(to: Recipient, subject: string, text: string): Promise<void> {
  const tasks: Promise<unknown>[] = [];
  const phone = toE164(to.phone);
  const { twilio, smtp } = config;
  const sendable = !!(twilio.sid && twilio.token);

  if (sendable && twilio.smsFrom) tasks.push(twilioSend(phone, twilio.smsFrom, text));
  if (sendable && twilio.whatsappFrom) tasks.push(twilioSend(`whatsapp:${phone}`, twilio.whatsappFrom, text));
  if (to.email && smtp.host && smtp.from) {
    tasks.push(getMailer().sendMail({ from: smtp.from, to: to.email, subject, text }));
  }
  if (tasks.length === 0) {
    console.log(`[notify:dev] to=${phone} subject="${subject}" ${text}`);
    return;
  }
  const results = await Promise.allSettled(tasks);
  for (const r of results) {
    if (r.status === 'rejected') console.error('[notify] channel failed:', r.reason);
  }
}
