import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiFailure, Product, rupees, Store, Suggestion } from '../api';

declare global {
  interface Window { Razorpay?: new (opts: any) => { open(): void }; }
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load payment screen'));
    document.body.appendChild(s);
  });
}

export default function StoreMenu() {
  const { id } = useParams();
  const nav = useNavigate();
  const [store, setStore] = useState<Store>();
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
  const [method, setMethod] = useState<'PAY_AT_PICKUP' | 'ONLINE'>('PAY_AT_PICKUP');
  const [error, setError] = useState('');
  const [conflicts, setConflicts] = useState<{ productId: string; name: string; alternatives: Suggestion[] }[]>([]);
  const [busy, setBusy] = useState(false);

  const load = () => {
    api<Store>(`/stores/${id}`).then(setStore).catch((e) => setError(e.message));
    api<Product[]>(`/stores/${id}/products`).then(setProducts).catch((e) => setError(e.message));
  };
  useEffect(load, [id]);

  const total = useMemo(
    () => products.reduce((s, p) => s + (cart[p.id] ?? 0) * p.pricePaise, 0),
    [products, cart],
  );
  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const setQty = (pid: string, q: number) =>
    setCart((c) => {
      const n = { ...c };
      if (q <= 0) delete n[pid]; else n[pid] = Math.min(q, 20);
      return n;
    });

  const swap = (from: string, to: Suggestion) => {
    setCart((c) => {
      const n = { ...c };
      n[to.productId] = n[from] ?? 1;
      delete n[from];
      return n;
    });
    setConflicts((cs) => cs.filter((x) => x.productId !== from));
  };

  async function place() {
    setError('');
    setBusy(true);
    try {
      const order = await api<{ id: string }>('/orders', {
        method: 'POST',
        body: {
          storeId: id,
          customer: { name: form.name, phone: form.phone, ...(form.email ? { email: form.email } : {}) },
          items: Object.entries(cart).map(([productId, qty]) => ({ productId, qty })),
          paymentMethod: method,
        },
      });
      if (method === 'ONLINE') {
        const pay = await api<{ keyId: string; razorpayOrderId: string; amountPaise: number }>('/payments/razorpay/order', {
          method: 'POST', body: { orderId: order.id },
        });
        await loadRazorpay();
        new window.Razorpay!({
          key: pay.keyId,
          order_id: pay.razorpayOrderId,
          amount: pay.amountPaise,
          currency: 'INR',
          name: store?.name,
          prefill: { name: form.name, contact: form.phone, email: form.email },
          handler: async (r: any) => {
            await api('/payments/razorpay/verify', {
              method: 'POST',
              body: { orderId: order.id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature },
            }).catch(() => undefined); // the webhook will still mark it paid
            nav(`/orders/${order.id}`);
          },
          modal: { ondismiss: () => nav(`/orders/${order.id}`) },
        }).open();
      } else {
        nav(`/orders/${order.id}`);
      }
    } catch (e) {
      if (e instanceof ApiFailure && e.code === 'ITEMS_UNAVAILABLE') {
        setConflicts(e.details.unavailable);
        load();
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!store) return <p>{error || 'Loading...'}</p>;
  const categories = [...new Set(products.map((p) => p.category))];

  return (
    <>
      <h2>{store.name}</h2>
      <p className="muted">
        {store.isOpen
          ? `Open until ${store.closesAt}. Current wait about ${store.estimatedWaitMinutes} min.`
          : `Closed. Orders open daily ${store.opensAt} to ${store.closesAt}.`}
      </p>

      {conflicts.map((c) => (
        <div key={c.productId} className="card">
          <strong>{c.name}</strong> is not available.
          {c.alternatives.length ? <div className="muted">Try instead:</div> : <div className="muted">No close alternative; remove it to continue.</div>}
          {c.alternatives.map((a) => (
            <div key={a.productId} className="row" style={{ marginTop: 6 }}>
              <span>{a.name} · {rupees(a.pricePaise)}</span>
              <button onClick={() => swap(c.productId, a)}>Swap</button>
            </div>
          ))}
          <button className="secondary" style={{ marginTop: 6 }} onClick={() => { setQty(c.productId, 0); setConflicts((cs) => cs.filter((x) => x.productId !== c.productId)); }}>
            Remove
          </button>
        </div>
      ))}

      {categories.map((cat) => (
        <section key={cat}>
          <h3>{cat}</h3>
          {products.filter((p) => p.category === cat).map((p) => (
            <div key={p.id} className="card row" style={{ opacity: p.available ? 1 : 0.55 }}>
              <div>
                {p.name} {!p.available && <span className="tag bad">Unavailable</span>}
                <div className="muted">{rupees(p.pricePaise)}</div>
              </div>
              {p.available && (
                <div className="row">
                  <button className="secondary" onClick={() => setQty(p.id, (cart[p.id] ?? 0) - 1)}>-</button>
                  <span>{cart[p.id] ?? 0}</span>
                  <button onClick={() => setQty(p.id, (cart[p.id] ?? 0) + 1)}>+</button>
                </div>
              )}
            </div>
          ))}
        </section>
      ))}

      {count > 0 && (
        <div className="card">
          <h3>Checkout · {rupees(total)}</h3>
          <input placeholder="Your name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Mobile number" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input placeholder="Email (optional)" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <select value={method} onChange={(e) => setMethod(e.target.value as any)}>
            <option value="PAY_AT_PICKUP">Pay at pickup</option>
            <option value="ONLINE">Pay online (UPI / Google Pay / card)</option>
          </select>
          {error && <div className="error">{error}</div>}
          <button disabled={busy || !store.isOpen || !form.name || !form.phone} onClick={place}>
            {busy ? 'Placing...' : 'Place order'}
          </button>
        </div>
      )}
      {count === 0 && error && <div className="error">{error}</div>}
    </>
  );
}
