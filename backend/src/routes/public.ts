import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { pool } from '../db';
import { ApiError } from '../errors';
import { hhmm, isOpen } from '../services/hours';
import { notify } from '../services/notifications';
import { createOrder, currentWaitMinutes, getOrderView, respondToSubstitution } from '../services/orderService';

export const publicRouter = Router();

const phone = z.string().regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid Indian mobile number');
const uuid = z.string().uuid();

publicRouter.get('/stores', async (req, res) => {
  const city = z.string().trim().min(1).max(60).optional().parse(req.query.city);
  const r = await pool.query(
    `SELECT id, business_name, name, type, city, address, open_time, close_time, timezone
     FROM stores WHERE active AND ($1::text IS NULL OR lower(city) = lower($1)) ORDER BY city, name`,
    [city ?? null],
  );
  res.json(
    r.rows.map((s) => ({
      id: s.id,
      businessName: s.business_name,
      name: s.name,
      type: s.type,
      city: s.city,
      address: s.address,
      opensAt: hhmm(s.open_time),
      closesAt: hhmm(s.close_time),
      isOpen: isOpen(s),
    })),
  );
});

publicRouter.get('/stores/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const s = (await pool.query('SELECT * FROM stores WHERE id=$1 AND active', [id])).rows[0];
  if (!s) throw new ApiError(404, 'STORE_NOT_FOUND', 'Store not found');
  const c = await pool.connect();
  try {
    const wait = await currentWaitMinutes(c, s);
    res.json({
      id: s.id,
      name: s.name,
      type: s.type,
      city: s.city,
      address: s.address,
      opensAt: hhmm(s.open_time),
      closesAt: hhmm(s.close_time),
      isOpen: isOpen(s),
      estimatedWaitMinutes: wait,
    });
  } finally {
    c.release();
  }
});

publicRouter.get('/stores/:id/products', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const r = await pool.query(
    `SELECT id, name, category, tags, price_paise, prep_minutes, available
     FROM products WHERE store_id=$1 ORDER BY category, name`,
    [id],
  );
  res.json(
    r.rows.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      tags: p.tags,
      pricePaise: p.price_paise,
      prepMinutes: p.prep_minutes,
      available: p.available,
    })),
  );
});

const orderBody = z.object({
  storeId: uuid,
  customer: z.object({
    name: z.string().trim().min(1).max(80),
    phone,
    email: z.string().email().max(120).optional(),
  }),
  items: z.array(z.object({ productId: uuid, qty: z.number().int().min(1).max(20) })).min(1).max(40),
  paymentMethod: z.enum(['PAY_AT_PICKUP', 'ONLINE']),
});

publicRouter.post('/orders', async (req, res) => {
  const body = orderBody.parse(req.body);
  const order = await createOrder(body);
  const eta = new Date(order.etaAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  void notify(
    body.customer,
    `Order ${order.code} placed`,
    `Hi ${body.customer.name}, your order ${order.code} at ${order.storeName} is placed. Estimated pickup: ${eta}. Track: ${config.publicWebUrl}/orders/${order.id}`,
  );
  res.status(201).json(order);
});

// The order id is an unguessable UUID, which acts as the customer's access token.
publicRouter.get('/orders/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const c = await pool.connect();
  try {
    res.json(await getOrderView(c, id));
  } finally {
    c.release();
  }
});

publicRouter.post('/orders/:id/items/:itemId/respond', async (req, res) => {
  const orderId = uuid.parse(req.params.id);
  const itemId = uuid.parse(req.params.itemId);
  const { substituteProductId } = z.object({ substituteProductId: uuid.nullable() }).parse(req.body);
  res.json(await respondToSubstitution(orderId, itemId, substituteProductId));
});
