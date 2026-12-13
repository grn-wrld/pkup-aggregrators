// Empty in dev (Vite proxies /api). Set VITE_API_URL=https://api.example.com for production builds.
const BASE = import.meta.env.VITE_API_URL ?? '';

export class ApiFailure extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) {
    super(message);
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiFailure(res.status, e.code ?? 'ERROR', e.message ?? 'Request failed', e.details);
  }
  return data as T;
}

export const rupees = (paise: number) => `₹${(paise / 100).toFixed(2).replace(/\.00$/, '')}`;
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });

export interface Store {
  id: string; name: string; businessName?: string; type: string; city: string; address?: string;
  opensAt: string; closesAt: string; isOpen: boolean; estimatedWaitMinutes?: number;
}
export interface Product {
  id: string; name: string; category: string; tags: string[]; pricePaise: number; prepMinutes: number; available: boolean;
}
export interface Suggestion { productId: string; name: string; pricePaise: number }
export interface OrderItem {
  id: string; name: string; qty: number; status: string; unitPricePaise: number;
  substituteName: string | null; suggestions: Suggestion[];
}
export interface Order {
  id: string; code: string; storeName: string; storeAddress?: string; status: string;
  paymentMethod: string; paymentStatus: string; totalPaise: number; etaAt: string;
  needsCustomerAction: boolean; items: OrderItem[];
}
