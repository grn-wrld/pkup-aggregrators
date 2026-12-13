import { PoolClient } from 'pg';
import { tx } from '../db';
import { ApiError } from '../errors';
import { computeEta } from './eta';
import { hhmm, isOpen, minutesUntilClose } from './hours';
import { findSubstitutes, Suggestion } from './substitutes';

export const ACTIVE_STATUSES = ['PLACED', 'CONFIRMED', 'PREPARING'];
const SUBSTITUTABLE_STATUSES = ACTIVE_STATUSES;

export interface NewOrder {
  storeId: string;
  customer: { name: string; phone: string; email?: string };
  items: { productId: string; qty: number }[];
  paymentMethod: 'PAY_AT_PICKUP' | 'ONLINE';
}

/** Work (prep minutes x qty) already queued ahead of an order. */
async function queueWork(c: PoolClient, storeId: string, excludeOrderId: string | null, before: Date | null) {
  const r = await c.query(
    `SELECT COALESCE(SUM(p.prep_minutes * oi.qty), 0)::float AS m
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = COALESCE(oi.substitute_product_id, oi.product_id)
     WHERE o.store_id = $1 AND o.status = ANY($2) AND oi.status <> 'REMOVED'
       AND ($3::uuid IS NULL OR o.id <> $3)
       AND ($4::timestamptz IS NULL OR o.created_at < $4)`,
    [storeId, ACTIVE_STATUSES, excludeOrderId, before],
  );
  return r.rows[0].m as number;
}

export async function currentWaitMinutes(c: PoolClient, store: any): Promise<number> {
  const work = await queueWork(c, store.id, null, null);
  return Math.ceil(work / store.parallelism + store.buffer_minutes);
}

export async function createOrder(input: NewOrder) {
  return tx(async (c) => {
    const sr = await c.query('SELECT * FROM stores WHERE id = $1 AND active', [input.storeId]);
    const store = sr.rows[0];
    if (!store) throw new ApiError(404, 'STORE_NOT_FOUND', 'Store not found');

    const now = new Date();
    if (!isOpen(store, now)) {
      throw new ApiError(
        409,
        'STORE_CLOSED',
        `Orders are accepted between ${hhmm(store.open_time)} and ${hhmm(store.close_time)}`,
      );
    }

    const ids = input.items.map((i) => i.productId);
    if (new Set(ids).size !== ids.length) throw new ApiError(400, 'DUPLICATE_ITEMS', 'Duplicate items in order');

    // Lock rows (ordered by id) so concurrent orders cannot oversell stock.
    const pr = await c.query(
      'SELECT * FROM products WHERE id = ANY($1::uuid[]) AND store_id = $2 ORDER BY id FOR UPDATE',
      [ids, store.id],
    );
    const byId = new Map<string, any>(pr.rows.map((p) => [p.id, p]));
    if (byId.size !== ids.length) throw new ApiError(400, 'INVALID_ITEMS', 'Some items do not belong to this store');

    const unavailable = [];
    for (const it of input.items) {
      const p = byId.get(it.productId)!;
      if (!p.available || (p.stock_qty !== null && p.stock_qty < it.qty)) {
        const alternatives = await findSubstitutes(c, store.id, p, ids, it.qty);
        unavailable.push({ productId: p.id, name: p.name, alternatives });
      }
    }
    if (unavailable.length) {
      throw new ApiError(409, 'ITEMS_UNAVAILABLE', 'Some items are unavailable', { unavailable });
    }

    const queue = await queueWork(c, store.id, null, null);
    const eta = computeEta({
      now,
      queueWorkMinutes: queue,
      parallelism: store.parallelism,
      bufferMinutes: store.buffer_minutes,
      items: input.items.map((i) => ({ prepMinutes: byId.get(i.productId)!.prep_minutes, qty: i.qty })),
    });
    if (eta.minutes > minutesUntilClose(store, now)) {
      throw new ApiError(409, 'PICKUP_AFTER_CLOSING', 'This order cannot be ready before the store closes');
    }

    const total = input.items.reduce((s, i) => s + byId.get(i.productId)!.price_paise * i.qty, 0);
    const o = await c.query(
      `INSERT INTO orders (store_id, customer_name, phone, email, payment_method, total_paise, eta_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [store.id, input.customer.name, input.customer.phone, input.customer.email ?? null,
       input.paymentMethod, total, eta.etaAt],
    );
    const orderId = o.rows[0].id as string;
    for (const it of input.items) {
      const p = byId.get(it.productId)!;
      await c.query(
        'INSERT INTO order_items (order_id, product_id, qty, unit_price_paise) VALUES ($1,$2,$3,$4)',
        [orderId, p.id, it.qty, p.price_paise],
      );
      await takeStock(c, p.id, it.qty);
    }
    return getOrderView(c, orderId);
  });
}

async function takeStock(c: PoolClient, productId: string, qty: number) {
  await c.query(
    `UPDATE products SET stock_qty = stock_qty - $2, available = (stock_qty - $2) > 0, updated_at = now()
     WHERE id = $1 AND stock_qty IS NOT NULL`,
    [productId, qty],
  );
}

async function returnStock(c: PoolClient, productId: string, qty: number) {
  await c.query(
    `UPDATE products SET stock_qty = stock_qty + $2, updated_at = now() WHERE id = $1 AND stock_qty IS NOT NULL`,
    [productId, qty],
  );
}

export async function getOrderView(c: PoolClient, orderId: string) {
  const o = await c.query(
    `SELECT o.*, s.name AS store_name, s.address AS store_address, s.timezone
     FROM orders o JOIN stores s ON s.id = o.store_id WHERE o.id = $1`,
    [orderId],
  );
  if (!o.rows[0]) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found');
  const items = await c.query(
    `SELECT oi.id, oi.qty, oi.status, oi.unit_price_paise, oi.suggestions,
            orig.name AS name, sub.name AS substitute_name
     FROM order_items oi
     JOIN products orig ON orig.id = oi.product_id
     LEFT JOIN products sub ON sub.id = oi.substitute_product_id
     WHERE oi.order_id = $1 ORDER BY orig.name`,
    [orderId],
  );
  const r = o.rows[0];
  return {
    id: r.id,
    code: String(r.id).slice(0, 6).toUpperCase(),
    storeId: r.store_id,
    storeName: r.store_name,
    storeAddress: r.store_address,
    customerName: r.customer_name,
    status: r.status,
    paymentMethod: r.payment_method,
    paymentStatus: r.payment_status,
    totalPaise: r.total_paise,
    etaAt: r.eta_at,
    createdAt: r.created_at,
    needsCustomerAction: items.rows.some((i) => i.status === 'SUBSTITUTE_PROPOSED'),
    items: items.rows.map((i) => ({
      id: i.id,
      name: i.name,
      qty: i.qty,
      status: i.status,
      unitPricePaise: i.unit_price_paise,
      substituteName: i.substitute_name,
      suggestions: i.suggestions as Suggestion[],
    })),
  };
}

/** Recompute total and ETA after items are removed or substituted. Cancels the order if nothing is left. */
async function refreshOrder(c: PoolClient, orderId: string) {
  const o = (await c.query('SELECT o.*, s.parallelism, s.buffer_minutes FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.id=$1', [orderId])).rows[0];
  const items = (
    await c.query(
      `SELECT oi.qty, oi.unit_price_paise, p.prep_minutes
       FROM order_items oi JOIN products p ON p.id = COALESCE(oi.substitute_product_id, oi.product_id)
       WHERE oi.order_id = $1 AND oi.status <> 'REMOVED'`,
      [orderId],
    )
  ).rows;
  if (items.length === 0) {
    await c.query(`UPDATE orders SET status='CANCELLED', total_paise=0, updated_at=now() WHERE id=$1`, [orderId]);
    return;
  }
  const total = items.reduce((s, i) => s + i.unit_price_paise * i.qty, 0);
  const queue = await queueWork(c, o.store_id, orderId, o.created_at);
  const eta = computeEta({
    now: new Date(),
    queueWorkMinutes: queue,
    parallelism: o.parallelism,
    bufferMinutes: o.buffer_minutes,
    items: items.map((i) => ({ prepMinutes: i.prep_minutes, qty: i.qty })),
  });
  await c.query('UPDATE orders SET total_paise=$2, eta_at=$3, updated_at=now() WHERE id=$1', [orderId, total, eta.etaAt]);
}

export interface AffectedOrder {
  orderId: string;
  customerName: string;
  phone: string;
  email: string | null;
  itemName: string;
  suggestions: Suggestion[];
}

/**
 * Called when staff mark a product unavailable. Open orders containing it get
 * ranked alternatives; the caller notifies each affected customer.
 */
export async function markProductUnavailable(storeId: string, productId: string): Promise<AffectedOrder[]> {
  return tx(async (c) => {
    const pr = await c.query(
      `UPDATE products SET available = false, updated_at = now() WHERE id = $1 AND store_id = $2 RETURNING *`,
      [productId, storeId],
    );
    const product = pr.rows[0];
    if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

    const rows = (
      await c.query(
        `SELECT oi.id AS item_id, oi.qty, o.id AS order_id, o.customer_name, o.phone, o.email
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.product_id = $1 AND oi.status = 'OK' AND o.status = ANY($2)
         FOR UPDATE OF oi`,
        [productId, SUBSTITUTABLE_STATUSES],
      )
    ).rows;

    const affected: AffectedOrder[] = [];
    for (const r of rows) {
      const inOrder = (await c.query('SELECT product_id FROM order_items WHERE order_id = $1', [r.order_id])).rows.map(
        (x) => x.product_id as string,
      );
      const suggestions = await findSubstitutes(c, storeId, product, [productId, ...inOrder], r.qty);
      await c.query(`UPDATE order_items SET status='SUBSTITUTE_PROPOSED', suggestions=$2 WHERE id=$1`, [
        r.item_id,
        JSON.stringify(suggestions),
      ]);
      affected.push({
        orderId: r.order_id,
        customerName: r.customer_name,
        phone: r.phone,
        email: r.email,
        itemName: product.name,
        suggestions,
      });
    }
    return affected;
  });
}

/** Customer accepts one of the suggested alternatives, or declines (item removed). */
export async function respondToSubstitution(orderId: string, itemId: string, substituteProductId: string | null) {
  return tx(async (c) => {
    const it = (
      await c.query(
        `SELECT oi.*, o.store_id, o.status AS order_status
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.id = $1 AND oi.order_id = $2 FOR UPDATE OF oi`,
        [itemId, orderId],
      )
    ).rows[0];
    if (!it) throw new ApiError(404, 'ITEM_NOT_FOUND', 'Item not found');
    if (it.status !== 'SUBSTITUTE_PROPOSED') throw new ApiError(409, 'NOT_PENDING', 'No pending substitution for this item');
    if (!SUBSTITUTABLE_STATUSES.includes(it.order_status)) throw new ApiError(409, 'ORDER_LOCKED', 'Order can no longer be changed');

    if (substituteProductId === null) {
      await c.query(`UPDATE order_items SET status='REMOVED' WHERE id=$1`, [itemId]);
    } else {
      const offered = (it.suggestions as Suggestion[]).some((s) => s.productId === substituteProductId);
      if (!offered) throw new ApiError(400, 'NOT_OFFERED', 'That product was not offered as an alternative');
      const p = (await c.query('SELECT * FROM products WHERE id=$1 FOR UPDATE', [substituteProductId])).rows[0];
      if (!p || !p.available || (p.stock_qty !== null && p.stock_qty < it.qty)) {
        throw new ApiError(409, 'SUBSTITUTE_UNAVAILABLE', 'That alternative is no longer available');
      }
      await takeStock(c, p.id, it.qty);
      await c.query(
        `UPDATE order_items SET status='SUBSTITUTED', substitute_product_id=$2, unit_price_paise=$3 WHERE id=$1`,
        [itemId, p.id, p.price_paise],
      );
    }
    await refreshOrder(c, orderId);
    return getOrderView(c, orderId);
  });
}

const NEXT: Record<string, string[]> = {
  PLACED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['PICKED_UP', 'CANCELLED'],
};

export async function updateOrderStatus(storeId: string, orderId: string, status: string) {
  return tx(async (c) => {
    const o = (await c.query('SELECT * FROM orders WHERE id=$1 AND store_id=$2 FOR UPDATE', [orderId, storeId])).rows[0];
    if (!o) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found');
    if (!NEXT[o.status]?.includes(status)) {
      throw new ApiError(409, 'BAD_TRANSITION', `Cannot move order from ${o.status} to ${status}`);
    }
    if (status === 'CANCELLED') {
      const items = (
        await c.query(
          `SELECT COALESCE(substitute_product_id, product_id) AS pid, qty FROM order_items WHERE order_id=$1 AND status <> 'REMOVED'`,
          [orderId],
        )
      ).rows;
      for (const i of items) await returnStock(c, i.pid, i.qty);
    }
    const paid = status === 'PICKED_UP' && o.payment_method === 'PAY_AT_PICKUP' ? ", payment_status='PAID'" : '';
    await c.query(`UPDATE orders SET status=$2, updated_at=now()${paid} WHERE id=$1`, [orderId, status]);
    return { view: await getOrderView(c, orderId), phone: o.phone, email: o.email as string | null, name: o.customer_name as string };
  });
}
