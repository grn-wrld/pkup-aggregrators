import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import './styles.css';
import OrderPage from './pages/OrderPage';
import StaffPage from './pages/StaffPage';
import StoreMenu from './pages/StoreMenu';
import Stores from './pages/Stores';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <header className="top">
        <Link to="/">Pickup Orders</Link>
        <Link to="/staff" className="muted">Staff</Link>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Stores />} />
          <Route path="/stores/:id" element={<StoreMenu />} />
          <Route path="/orders/:id" element={<OrderPage />} />
          <Route path="/staff" element={<StaffPage />} />
        </Routes>
      </main>
    </BrowserRouter>
  </React.StrictMode>,
);
