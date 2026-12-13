import crypto from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config';
import { pool } from '../db';
import { ApiError } from '../errors';
import { notify } from '../services/notifications';
import { markProductUnavailable, updateOrderStatus } from '../services/orderService';

export const staffRouter = Router();

// ---- password hashing (scrypt, no extra dependency) ----
export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}
function verifyPassword(pw: string, stored: string) {
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  const expected = Buffer.from(key, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

interface StaffAuth {
  staffId: string;
  storeId: string;
}
declare module 'express-serve-static-core' {
  interface Request {
    staff?: StaffAuth;
  }
}

function requireStaff(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) throw new ApiError(401, 'UNAUTHENTICATED', 'Login required');
  try {
    req.staff = jwt.verify(h.slice(7), config.jwtSecret) as StaffAuth;
  } catch {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Session expired');
  }
  next();
}

staffRouter.post('/login', async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1).max(200) }).parse(req.body);
  const s = (await pool.query('SELECT * FROM staff WHERE lower(email)=lower($1)', [email])).rows[0];
  // Always run a hash comparison so response time does not reveal valid emails.
  const ok = verifyPassword(password, s?.password_hash ?? hashPassword('x'));
  if (!s || !ok) throw new ApiError(401, 'BAD_CREDENTIALS', 'Invalid email or password');
  const token = jwt.sign({ staffId: s.id, storeId: s.store_id } satisfies StaffAuth, config.jwtSecret, { expiresIn: '12h' });
  res.json({ token });
});

staffRouter.use(requireStaff);

staffRouter.get('/orders', async (req, res) => {
  const r = await pool.query(
    `SELECT o.id, o.customer_name, o.phone, o.status, o.payment_method, o.payment_status, o.total_paise, o.eta_at, o.created_at,
            (SELECT json_agg(json_build_object('name', COALESCE(sub.name, p.name), 'qty', oi.qty, 'status', oi.status))
             FROM order_items oi JOIN products p ON p.id = oi.product_id
             LEFT JOIN products sub ON sub.id = oi.substitute_product_id
             WHERE oi.order_id = o.id) AS items
     FROM orders o
     WHERE o.store_id = $1 AND (o.status IN ('PLACED','CONFIRMED','PREPARING','READY') OR o.updated_at > now() - interval '2 hours')
     ORDER BY o.created_at`,
    [req.staff!.storeId],
  );
  res.json(r.rows);
});

staffRouter.patch('/orders/:id/status', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { status } = z.object({ status: z.enum(['CONFIRMED', 'PREPARING', 'READY', 'PICKED_UP', 'CANCELLED']) }).parse(req.body);
  const { view, phone, email, name } = await updateOrderStatus(req.staff!.storeId, id, status);
  const msg: Record<string, string> = {
    CONFIRMED: `your order ${view.code} is confirmed.`,
    PREPARING: `your order ${view.code} is being prepared.`,
    READY: `your order ${view.code} is ready for pickup at ${view.storeName}.`,
    CANCELLED: `your order ${view.code} was cancelled by the store.`,
  };
  if (msg[status]) void notify({ name, phone, email }, `Order ${view.code}`, `Hi ${name}, ${msg[status]}`);
  res.json(view);
});

staffRouter.get('/products', async (req, res) => {
  const r = await pool.query(
    'SELECT id, name, category, price_paise, available, stock_qty FROM products WHERE store_id=$1 ORDER BY category, name',
    [req.staff!.storeId],
  );
  res.json(r.rows);
});

const productPatch = z.object({
  available: z.boolean().optional(),
  stockQty: z.number().int().min(0).nullable().optional(),
});

staffRouter.patch('/products/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { available, stockQty } = productPatch.parse(req.body);
  const storeId = req.staff!.storeId;
  let affectedCount = 0;

  if (stockQty !== undefined) {
    const u = await pool.query(
      `UPDATE products SET stock_qty=$3, updated_at=now() WHERE id=$1 AND store_id=$2`,
      [id, storeId, stockQty],
    );
    if (!u.rowCount) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  }
  if (available === false || (stockQty === 0 && available === undefined)) {
    const affected = await markProductUnavailable(storeId, id);
    affectedCount = affected.length;
    for (const a of affected) {
      const options = a.suggestions.length
        ? `Suggested alternatives: ${a.suggestions.map((s) => s.name).join(', ')}.`
        : 'No close alternative is available; you can remove the item.';
      void notify(
        { name: a.customerName, phone: a.phone, email: a.email },
        'An item in your order is unavailable',
        `Hi ${a.customerName}, "${a.itemName}" is unavailable. ${options} Choose here: ${config.publicWebUrl}/orders/${a.orderId}`,
      );
    }
  } else if (available === true) {
    const u = await pool.query('UPDATE products SET available=true, updated_at=now() WHERE id=$1 AND store_id=$2', [id, storeId]);
    if (!u.rowCount) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  }
  res.json({ ok: true, customersNotified: affectedCount });
});
