import { useCallback, useEffect, useState } from 'react';
import { api, clock, rupees } from '../api';

interface StaffOrder {
  id: string; customer_name: string; phone: string; status: string; payment_method: string;
  payment_status: string; total_paise: number; eta_at: string;
  items: { name: string; qty: number; status: string }[] | null;
}
interface StaffProduct { id: string; name: string; category: string; price_paise: number; available: boolean; stock_qty: number | null }

const NEXT: Record<string, string> = { PLACED: 'CONFIRMED', CONFIRMED: 'PREPARING', PREPARING: 'READY', READY: 'PICKED_UP' };

export default function StaffPage() {
  const [token, setToken] = useState(sessionStorage.getItem('staffToken') ?? '');
  const [login, setLogin] = useState({ email: '', password: '' });
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [products, setProducts] = useState<StaffProduct[]>([]);
  const [msg, setMsg] = useState('');

  const logout = () => { sessionStorage.removeItem('staffToken'); setToken(''); };
  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      setOrders(await api<StaffOrder[]>('/staff/orders', { token }));
      setProducts(await api<StaffProduct[]>('/staff/products', { token }));
    } catch (e: any) {
      if (e.status === 401) logout(); else setMsg(e.message);
    }
  }, [token]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function doLogin() {
    try {
      const r = await api<{ token: string }>('/staff/login', { method: 'POST', body: login });
      sessionStorage.setItem('staffToken', r.token);
      setToken(r.token);
      setMsg('');
    } catch (e) { setMsg((e as Error).message); }
  }

  async function advance(o: StaffOrder, status: string) {
    try { await api(`/staff/orders/${o.id}/status`, { method: 'PATCH', token, body: { status } }); refresh(); }
    catch (e) { setMsg((e as Error).message); }
  }

  async function patchProduct(p: StaffProduct, body: object) {
    try {
      const r = await api<{ customersNotified: number }>(`/staff/products/${p.id}`, { method: 'PATCH', token, body });
      setMsg(r.customersNotified ? `${r.customersNotified} customer(s) notified with alternatives.` : '');
      refresh();
    } catch (e) { setMsg((e as Error).message); }
  }

  if (!token) {
    return (
      <div className="card">
        <h3>Staff login</h3>
        <input placeholder="Email" value={login.email} onChange={(e) => setLogin({ ...login, email: e.target.value })} />
        <input placeholder="Password" type="password" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} />
        {msg && <div className="error">{msg}</div>}
        <button onClick={doLogin}>Log in</button>
      </div>
    );
  }

  return (
    <>
      <div className="row"><h2>Orders</h2><button className="secondary" onClick={logout}>Log out</button></div>
      {msg && <div className="error">{msg}</div>}
      {orders.map((o) => (
        <div key={o.id} className="card">
          <div className="row">
            <strong>{o.id.slice(0, 6).toUpperCase()} · {o.customer_name}</strong>
            <span className="tag">{o.status}</span>
          </div>
          <div className="muted">{o.phone} · ETA {clock(o.eta_at)} · {rupees(o.total_paise)} · {o.payment_method === 'ONLINE' ? `Online ${o.payment_status}` : 'Pay at pickup'}</div>
          <ul>
            {o.items?.map((i, k) => (
              <li key={k}>{i.qty} × {i.name} {i.status === 'SUBSTITUTE_PROPOSED' && <span className="tag bad">awaiting customer</span>}{i.status === 'REMOVED' && <span className="tag">removed</span>}</li>
            ))}
          </ul>
          <div className="row" style={{ justifyContent: 'flex-start' }}>
            {NEXT[o.status] && <button onClick={() => advance(o, NEXT[o.status])}>Mark {NEXT[o.status].toLowerCase().replace('_', ' ')}</button>}
            {['PLACED', 'CONFIRMED', 'PREPARING', 'READY'].includes(o.status) && <button className="secondary" onClick={() => advance(o, 'CANCELLED')}>Cancel</button>}
          </div>
        </div>
      ))}
      {!orders.length && <p className="muted">No active orders.</p>}

      <h2>Menu and stock</h2>
      {products.map((p) => (
        <div key={p.id} className="card row">
          <div>
            {p.name} <span className={`tag ${p.available ? 'ok' : 'bad'}`}>{p.available ? 'Available' : 'Unavailable'}</span>
            <div className="muted">{p.category} · {rupees(p.price_paise)}{p.stock_qty !== null ? ` · stock ${p.stock_qty}` : ''}</div>
          </div>
          <button className="secondary" onClick={() => patchProduct(p, { available: !p.available })}>
            {p.available ? 'Mark unavailable' : 'Mark available'}
          </button>
        </div>
      ))}
    </>
  );
}
