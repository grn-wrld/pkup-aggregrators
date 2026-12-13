import { pool } from './db';
import { migrate } from './migrate';
import { hashPassword } from './routes/staff';

// Demo data for local development only.
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed in production');
  const password = process.env.SEED_PASSWORD ?? 'changeme123';
  await migrate();
  const exists = await pool.query('SELECT 1 FROM stores LIMIT 1');
  if (exists.rowCount) {
    console.log('Already seeded');
    return;
  }

  const mk = async (s: any) =>
    (
      await pool.query(
        `INSERT INTO stores (business_name,name,type,city,address,parallelism) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [s.business, s.name, s.type, s.city, s.address, s.par],
      )
    ).rows[0].id as string;

  const rest = await mk({ business: 'Spice Route', name: 'Spice Route - Bandra', type: 'RESTAURANT', city: 'Mumbai', address: 'Linking Rd, Bandra West', par: 3 });
  const groc = await mk({ business: 'FreshMart', name: 'FreshMart - Indiranagar', type: 'GROCERY', city: 'Bengaluru', address: '100 Feet Rd, Indiranagar', par: 4 });

  const add = (store: string, name: string, category: string, tags: string[], price: number, prep: number, stock: number | null) =>
    pool.query(
      `INSERT INTO products (store_id,name,category,tags,price_paise,prep_minutes,stock_qty) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [store, name, category, tags, price * 100, prep, stock],
    );

  await add(rest, 'Paneer Tikka', 'Starters', ['veg', 'tandoor'], 280, 15, null);
  await add(rest, 'Hara Bhara Kebab', 'Starters', ['veg', 'tandoor'], 240, 12, null);
  await add(rest, 'Chicken Tikka', 'Starters', ['non-veg', 'tandoor'], 320, 15, null);
  await add(rest, 'Butter Chicken', 'Mains', ['non-veg', 'curry'], 380, 18, null);
  await add(rest, 'Dal Makhani', 'Mains', ['veg', 'curry'], 260, 10, null);
  await add(rest, 'Paneer Butter Masala', 'Mains', ['veg', 'curry'], 300, 15, null);
  await add(rest, 'Butter Naan', 'Breads', ['veg'], 60, 5, null);
  await add(rest, 'Garlic Naan', 'Breads', ['veg'], 70, 5, null);

  await add(groc, 'Amul Toned Milk 1L', 'Dairy', ['milk', 'dairy'], 56, 2, 40);
  await add(groc, 'Nandini Toned Milk 1L', 'Dairy', ['milk', 'dairy'], 52, 2, 40);
  await add(groc, 'Brown Bread', 'Bakery', ['bread'], 45, 2, 25);
  await add(groc, 'White Bread', 'Bakery', ['bread'], 40, 2, 25);
  await add(groc, 'Basmati Rice 5kg', 'Staples', ['rice'], 650, 3, 15);
  await add(groc, 'Sona Masoori Rice 5kg', 'Staples', ['rice'], 420, 3, 15);

  for (const [storeId, email] of [[rest, 'staff.mumbai@example.com'], [groc, 'staff.blr@example.com']]) {
    await pool.query('INSERT INTO staff (store_id,email,password_hash) VALUES ($1,$2,$3)', [storeId, email, hashPassword(password)]);
  }
  console.log(`Seeded. Staff logins: staff.mumbai@example.com, staff.blr@example.com / ${password}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
