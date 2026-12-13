export interface EtaInput {
  now: Date;
  /** Sum of (prep_minutes * qty) for orders already ahead in the queue. */
  queueWorkMinutes: number;
  /** Items the store can prepare in parallel. */
  parallelism: number;
  items: { prepMinutes: number; qty: number }[];
  bufferMinutes: number;
}

const roundUpTo5 = (m: number) => Math.ceil(m / 5) * 5;

/**
 * ETA = wait for queue + time to prepare this order + buffer, rounded up to 5 min.
 * The order takes at least as long as its slowest item, and otherwise its total
 * work divided across the store's parallel capacity.
 */
export function computeEta(i: EtaInput): { etaAt: Date; minutes: number } {
  const par = Math.max(1, i.parallelism);
  const work = i.items.reduce((s, x) => s + x.prepMinutes * x.qty, 0);
  const slowest = i.items.reduce((s, x) => Math.max(s, x.prepMinutes), 0);
  const orderPrep = Math.max(slowest, work / par);
  const queueWait = i.queueWorkMinutes / par;
  const minutes = roundUpTo5(queueWait + orderPrep + i.bufferMinutes);
  return { etaAt: new Date(i.now.getTime() + minutes * 60_000), minutes };
}
