CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS stores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name text NOT NULL,
  name          text NOT NULL,
  type          text NOT NULL CHECK (type IN ('RESTAURANT', 'GROCERY')),
  city          text NOT NULL,
  address       text,
  timezone      text NOT NULL DEFAULT 'Asia/Kolkata',
  open_time     time NOT NULL DEFAULT '06:00',
  close_time    time NOT NULL DEFAULT '22:00',
  -- how many items the store can prepare/pick in parallel
  parallelism   int  NOT NULL DEFAULT 3 CHECK (parallelism > 0),
  buffer_minutes int NOT NULL DEFAULT 5 CHECK (buffer_minutes >= 0),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stores_city_idx ON stores (city) WHERE active;

CREATE TABLE IF NOT EXISTS products (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES stores(id),
  name          text NOT NULL,
  category      text NOT NULL,
  tags          text[] NOT NULL DEFAULT '{}',
  price_paise   int  NOT NULL CHECK (price_paise >= 0),
  prep_minutes  int  NOT NULL DEFAULT 5 CHECK (prep_minutes >= 0),
  available     boolean NOT NULL DEFAULT true,
  -- NULL = stock not tracked (typical for restaurants)
  stock_qty     int CHECK (stock_qty IS NULL OR stock_qty >= 0),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_store_idx ON products (store_id);

CREATE TABLE IF NOT EXISTS orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id         uuid NOT NULL REFERENCES stores(id),
  customer_name    text NOT NULL,
  phone            text NOT NULL,
  email            text,
  status           text NOT NULL DEFAULT 'PLACED'
                   CHECK (status IN ('PLACED','CONFIRMED','PREPARING','READY','PICKED_UP','CANCELLED')),
  payment_method   text NOT NULL CHECK (payment_method IN ('PAY_AT_PICKUP','ONLINE')),
  payment_status   text NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN ('PENDING','PAID','FAILED')),
  razorpay_order_id text,
  total_paise      int  NOT NULL,
  eta_at           timestamptz NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_store_status_idx ON orders (store_id, status);
CREATE INDEX IF NOT EXISTS orders_rzp_idx ON orders (razorpay_order_id);

CREATE TABLE IF NOT EXISTS order_items (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id            uuid NOT NULL REFERENCES products(id),
  qty                   int  NOT NULL CHECK (qty > 0),
  unit_price_paise      int  NOT NULL,
  status                text NOT NULL DEFAULT 'OK'
                        CHECK (status IN ('OK','SUBSTITUTE_PROPOSED','SUBSTITUTED','REMOVED')),
  -- ranked alternatives offered to the customer: [{productId,name,pricePaise}]
  suggestions           jsonb NOT NULL DEFAULT '[]',
  substitute_product_id uuid REFERENCES products(id)
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);
CREATE INDEX IF NOT EXISTS order_items_product_idx ON order_items (product_id);

CREATE TABLE IF NOT EXISTS staff (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES stores(id),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL
);
