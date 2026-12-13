import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, Store } from '../api';

export default function Stores() {
  const [city, setCity] = useState(localStorage.getItem('city') ?? '');
  const [stores, setStores] = useState<Store[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    localStorage.setItem('city', city);
    api<Store[]>(`/stores${city ? `?city=${encodeURIComponent(city)}` : ''}`)
      .then(setStores)
      .catch((e) => setError(e.message));
  }, [city]);

  return (
    <>
      <h2>Order for pickup</h2>
      <input placeholder="Filter by city (e.g. Mumbai)" value={city} onChange={(e) => setCity(e.target.value)} />
      {error && <div className="error">{error}</div>}
      {stores.map((s) => (
        <Link key={s.id} to={`/stores/${s.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="card row">
            <div>
              <strong>{s.name}</strong>
              <div className="muted">{s.city} · {s.type === 'GROCERY' ? 'Grocery' : 'Restaurant'}</div>
              <div className="muted">Open {s.opensAt} to {s.closesAt}</div>
            </div>
            <span className={`tag ${s.isOpen ? 'ok' : 'bad'}`}>{s.isOpen ? 'Open' : 'Closed'}</span>
          </div>
        </Link>
      ))}
      {!stores.length && !error && <p className="muted">No stores found.</p>}
    </>
  );
}
