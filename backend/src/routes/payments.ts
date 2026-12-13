import express, { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { pool } from '../db';
import { ApiError } from '../errors';
import { createRazorpayOrder, verifyCheckoutSignature, verifyWebhookSignature } from '../services/payments';

export const paymentsRouter = Router();

// Webhook needs the raw body for signature verification; mounted before express.json().
export const razorpayWebhook = [
  express.raw({ type: 'application/json', limit: '256kb' }),
  async (req: express.Request, res: express.Response) => {
    const sig = String(req.headers['x-razorpay-signature'] ?? '');
    if (!Buffer.isBuffer(req.body) || !verifyWebhookSignature(req.body, sig)) {
      res.status(400).json({ error: { code: 'BAD_SIGNATURE', message: 'Invalid signature' } });
      return;
    }
    const event = JSON.parse(req.body.toString('utf8'));
    const rzpOrderId: string | undefined =
      event?.payload?.payment?.entity?.order_id ?? event?.payload?.order?.entity?.id;
    if (rzpOrderId && (event.event === 'payment.captured' || event.event === 'order.paid')) {
      await pool.query(`UPDATE orders SET payment_status='PAID', updated_at=now() WHERE razorpay_order_id=$1`, [rzpOrderId]);
    } else if (rzpOrderId && event.event === 'payment.failed') {
      await pool.query(
        `UPDATE orders SET payment_status='FAILED', updated_at=now() WHERE razorpay_order_id=$1 AND payment_status <> 'PAID'`,
        [rzpOrderId],
      );
    }
    res.json({ ok: true });
  },
];

paymentsRouter.post('/razorpay/order', async (req, res) => {
  const { orderId } = z.object({ orderId: z.string().uuid() }).parse(req.body);
  const o = (await pool.query('SELECT * FROM orders WHERE id=$1', [orderId])).rows[0];
  if (!o) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found');
  if (o.payment_method !== 'ONLINE') throw new ApiError(400, 'NOT_ONLINE', 'Order is pay-at-pickup');
  if (o.payment_status === 'PAID') throw new ApiError(409, 'ALREADY_PAID', 'Order already paid');
  if (o.status === 'CANCELLED') throw new ApiError(409, 'ORDER_CANCELLED', 'Order is cancelled');
  const rzpOrderId = await createRazorpayOrder(o.id, o.total_paise);
  await pool.query('UPDATE orders SET razorpay_order_id=$2 WHERE id=$1', [o.id, rzpOrderId]);
  res.json({ keyId: config.razorpay.keyId, razorpayOrderId: rzpOrderId, amountPaise: o.total_paise });
});

paymentsRouter.post('/razorpay/verify', async (req, res) => {
  const b = z
    .object({ orderId: z.string().uuid(), razorpayPaymentId: z.string().max(100), razorpaySignature: z.string().max(200) })
    .parse(req.body);
  const o = (await pool.query('SELECT razorpay_order_id FROM orders WHERE id=$1', [b.orderId])).rows[0];
  if (!o?.razorpay_order_id) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found');
  if (!verifyCheckoutSignature(o.razorpay_order_id, b.razorpayPaymentId, b.razorpaySignature)) {
    throw new ApiError(400, 'BAD_SIGNATURE', 'Payment verification failed');
  }
  await pool.query(`UPDATE orders SET payment_status='PAID', updated_at=now() WHERE id=$1`, [b.orderId]);
  res.json({ ok: true });
});
