import { PoolClient } from 'pg';

export interface Suggestion {
  productId: string;
  name: string;
  pricePaise: number;
}

interface OriginalProduct {
  category: string;
  tags: string[];
  price_paise: number;
}

/** Rank available products in the same store by category, tag overlap and price closeness. */
export async function findSubstitutes(
  c: PoolClient,
  storeId: string,
  original: OriginalProduct,
  excludeIds: string[],
  qty: number,
  limit = 3,
): Promise<Suggestion[]> {
  const r = await c.query(
    `SELECT id, name, category, tags, price_paise FROM products
     WHERE store_id = $1 AND available AND id <> ALL($2::uuid[])
       AND (stock_qty IS NULL OR stock_qty >= $3)`,
    [storeId, excludeIds, qty],
  );
  const origTags = new Set(original.tags);
  const scored = r.rows
    .map((p) => {
      const tags: string[] = p.tags;
      const shared = tags.filter((t) => origTags.has(t)).length;
      const union = new Set([...tags, ...original.tags]).size || 1;
      const sameCategory = p.category === original.category;
      const priceGap = Math.abs(p.price_paise - original.price_paise) / Math.max(original.price_paise, 1);
      const score = (sameCategory ? 3 : 0) + (shared / union) * 2 + Math.max(0, 1 - priceGap);
      return { p, score, relevant: sameCategory || shared > 0 };
    })
    .filter((x) => x.relevant)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map(({ p }) => ({ productId: p.id, name: p.name, pricePaise: p.price_paise }));
}
