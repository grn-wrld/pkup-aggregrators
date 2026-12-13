import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, clock, Order, rupees } from '../api';

const LABEL: Record<string, string> = {
  PLACED: 'Order placed', CONFIRMED: 'Confirmed', PREPARING: 'Being prepared',
  READY: 'Ready for pickup', PICKED_UP: 'Picked up', CANCELLED: 'Cancelled',
};

export default function OrderPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<Order>();
  const [error, setError] = useState('');

  const load = useCallback(
    () => api<Order>(`/orders/${id}`).then(setOrder).catch((e) => setError(e.message)),
    [id],
  );
  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);

  async function respond(itemId: string, substituteProductId: string | null) {
    try {
      setOrder(await api<Order>(`/orders/${id}/items/${itemId}/respond`, { method: 'POST', body: { substituteProductId } }));
    } catch (e) {
      setError((e as Error).message);
      load();
    }
  }

  if (!order) return <p>{error || 'Loading...'}</p>;
  const done = order.status === 'PICKED_UP' || order.status === 'CANCELLED';

  return (
    <>
      <h2>Order {order.code}</h2>
      <div className="card">
        <div className="muted">{order.storeName}{order.storeAddress ? ` · ${order.storeAddress}` : ''}</div>
        <div><span className="tag ok">{LABEL[order.status]}</span></div>
        {!done && (
          <>
            <div className="muted" style={{ marginTop: 8 }}>Estimated pickup time</div>
            <div className="eta">{clock(order.etaAt)}</div>
          </>
        )}
        <div className="muted" style={{ marginTop: 8 }}>
          {order.paymentMethod === 'ONLINE' ? `Online payment: ${order.paymentStatus}` : 'Pay at pickup'} · Total {rupees(order.totalPaise)}
        </div>
      </div>

      {order.needsCustomerAction && <div className="error">Some items are unavailable. Please choose below.</div>}
      {error && <div className="error">{error}</div>}

      {order.items.map((it) => (
        <div key={it.id} className="card">
          <div className="row">
            <span>
              {it.qty} × {it.status === 'SUBSTITUTED' ? `${it.substituteName} (replaces ${it.name})` : it.name}
            </span>
            <span className="muted">{it.status === 'REMOVED' ? 'Removed' : rupees(it.unitPricePaise * it.qty)}</span>
          </div>
          {it.status === 'SUBSTITUTE_PROPOSED' && (
            <div style={{ marginTop: 8 }}>
              <div className="error">{it.name} is unavailable.</div>
              {it.suggestions.map((s) => (
                <div key={s.productId} className="row" style={{ marginBottom: 6 }}>
                  <span>{s.name} · {rupees(s.pricePaise)}</span>
                  <button onClick={() => respond(it.id, s.productId)}>Use this</button>
                </div>
              ))}
              <button className="secondary" onClick={() => respond(it.id, null)}>Remove item</button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}
