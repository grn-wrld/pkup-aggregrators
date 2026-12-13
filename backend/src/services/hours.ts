export interface StoreHours {
  timezone: string;
  open_time: string; // 'HH:MM[:SS]'
  close_time: string;
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export function localMinutes(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')!.value) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')!.value);
  return h * 60 + m;
}

export function isOpen(store: StoreHours, now = new Date()): boolean {
  const cur = localMinutes(now, store.timezone);
  return cur >= toMinutes(store.open_time) && cur < toMinutes(store.close_time);
}

export function minutesUntilClose(store: StoreHours, now = new Date()): number {
  return toMinutes(store.close_time) - localMinutes(now, store.timezone);
}

export const hhmm = (t: string) => t.slice(0, 5);
