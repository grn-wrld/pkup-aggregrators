import crypto from 'crypto';
import { config } from '../config';
import { ApiError } from '../errors';

/**
 * Razorpay handles UPI (Google Pay, PhonePe, Paytm), cards and netbanking
 * through one Checkout. The amount is always taken from our database, never
 * from the client.
 */
export function razorpayConfigured() {
  return !!(config.razorpay.keyId && config.razorpay.keySecret);
}

export async function createRazorpayOrder(orderId: string, amountPaise: number): Promise<string> {
  if (!razorpayConfigured()) throw new ApiError(503, 'PAYMENTS_DISABLED', 'Online payment is not configured');
  const { keyId, keySecret } = config.razorpay;
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: orderId.slice(0, 40) }),
  });
  if (!res.ok) throw new ApiError(502, 'PAYMENT_PROVIDER_ERROR', 'Could not start payment');
  const body = (await res.json()) as { id: string };
  return body.id;
}

function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Verifies the signature returned to the browser after checkout. */
export function verifyCheckoutSignature(razorpayOrderId: string, paymentId: string, signature: string) {
  const expected = crypto
    .createHmac('sha256', config.razorpay.keySecret)
    .update(`${razorpayOrderId}|${paymentId}`)
    .digest('hex');
  return safeEqualHex(expected, signature);
}

/** Verifies a webhook call using the raw request body. */
export function verifyWebhookSignature(rawBody: Buffer, signature: string) {
  if (!config.razorpay.webhookSecret) return false;
  const expected = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}
