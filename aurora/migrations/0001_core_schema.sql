-- AURORA core schema (Cloudflare D1 / SQLite)
-- ملاحظة: التواريخ UTC بصيغة ISO-8601. المبالغ أعداد صحيحة بأصغر وحدة (×100).

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE media (
  id         TEXT PRIMARY KEY,
  kv_key     TEXT NOT NULL UNIQUE,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL CHECK (size > 0),
  width      INTEGER,
  height     INTEGER,
  alt        TEXT NOT NULL DEFAULT '',
  version    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_id    TEXT REFERENCES media(id) ON DELETE SET NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE products (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  slug                TEXT NOT NULL UNIQUE,
  category_id         INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name                TEXT NOT NULL,
  description         TEXT NOT NULL DEFAULT '',
  search_text         TEXT NOT NULL DEFAULT '',
  price_minor         INTEGER NOT NULL CHECK (price_minor >= 0),
  compare_price_minor INTEGER CHECK (compare_price_minor IS NULL OR compare_price_minor >= 0),
  unit_type           TEXT NOT NULL DEFAULT 'piece' CHECK (unit_type IN ('piece','weight','pack','carton','custom')),
  unit_label          TEXT NOT NULL DEFAULT '',
  qty_step            REAL NOT NULL DEFAULT 1 CHECK (qty_step > 0),
  min_qty             REAL NOT NULL DEFAULT 1 CHECK (min_qty > 0),
  max_qty             REAL CHECK (max_qty IS NULL OR max_qty > 0),
  images              TEXT NOT NULL DEFAULT '[]',
  options             TEXT NOT NULL DEFAULT '[]',
  is_active           INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  is_available        INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0,1)),
  is_featured         INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0,1)),
  is_highlight        INTEGER NOT NULL DEFAULT 0 CHECK (is_highlight IN (0,1)),
  is_suggested        INTEGER NOT NULL DEFAULT 0 CHECK (is_suggested IN (0,1)),
  is_today_deal       INTEGER NOT NULL DEFAULT 0 CHECK (is_today_deal IN (0,1)),
  track_stock         INTEGER NOT NULL DEFAULT 1 CHECK (track_stock IN (0,1)),
  sold_count          REAL NOT NULL DEFAULT 0,
  sort_order          INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_active   ON products(is_active, sort_order, id);
CREATE INDEX idx_products_sold     ON products(sold_count DESC);

-- المخزون: CHECK يمنع الرصيد السالب، وبالتالي يفشل أي طلب يتجاوز المتاح ويُلغى كاملًا (Batch Atomic)
CREATE TABLE inventory (
  product_id  INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  quantity    REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  low_threshold REAL NOT NULL DEFAULT 5,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE offers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT NOT NULL,
  product_id    INTEGER REFERENCES products(id) ON DELETE CASCADE,
  category_id   INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent','amount','price')),
  value         INTEGER NOT NULL CHECK (value >= 0),
  starts_at     TEXT,
  ends_at       TEXT,
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK (product_id IS NOT NULL OR category_id IS NOT NULL),
  CHECK (discount_type <> 'percent' OR value BETWEEN 1 AND 100)
);
CREATE INDEX idx_offers_active ON offers(is_active, starts_at, ends_at);

CREATE TABLE customers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  phone         TEXT NOT NULL UNIQUE,
  alt_phone     TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_login_at TEXT
);

CREATE TABLE customer_addresses (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label       TEXT NOT NULL DEFAULT '',
  address     TEXT NOT NULL,
  area        TEXT NOT NULL DEFAULT '',
  is_default  INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_addresses_customer ON customer_addresses(customer_id);

CREATE TABLE customer_sessions (
  id          TEXT PRIMARY KEY,           -- SHA-256 للتوكن (لا يخزن التوكن نفسه)
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_csess_exp ON customer_sessions(expires_at);

CREATE TABLE admin_users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE admin_sessions (
  id         TEXT PRIMARY KEY,
  admin_id   INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  ip         TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_asess_exp ON admin_sessions(expires_at);

CREATE TABLE orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no         TEXT NOT NULL UNIQUE,
  idempotency_key  TEXT UNIQUE,            -- يمنع تكرار الطلب عند إعادة الإرسال
  customer_id      INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name    TEXT NOT NULL,
  phone            TEXT NOT NULL,
  alt_phone        TEXT NOT NULL DEFAULT '',
  address          TEXT NOT NULL,
  area             TEXT NOT NULL DEFAULT '',
  notes            TEXT NOT NULL DEFAULT '',
  payment_method   TEXT NOT NULL,
  subtotal_minor   INTEGER NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor   INTEGER NOT NULL DEFAULT 0 CHECK (discount_minor >= 0), -- قيمة التوفير المتضمنة في الأسعار
  delivery_minor   INTEGER NOT NULL DEFAULT 0 CHECK (delivery_minor >= 0),
  total_minor      INTEGER NOT NULL CHECK (total_minor >= 0),
  status           TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewing','preparing','out_for_delivery','delivered','cancelled')),
  cancel_reason    TEXT NOT NULL DEFAULT '',
  restock_pending  INTEGER NOT NULL DEFAULT 0 CHECK (restock_pending IN (0,1)),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_orders_status   ON orders(status, created_at);
CREATE INDEX idx_orders_phone    ON orders(phone);
CREATE INDEX idx_orders_customer ON orders(customer_id, created_at);
CREATE INDEX idx_orders_created  ON orders(created_at);

CREATE TABLE order_items (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id            INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id          INTEGER REFERENCES products(id) ON DELETE SET NULL,
  category_id         INTEGER,
  name                TEXT NOT NULL,
  unit_label          TEXT NOT NULL DEFAULT '',
  qty                 REAL NOT NULL CHECK (qty > 0),
  unit_price_minor    INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  compare_price_minor INTEGER,
  options_text        TEXT NOT NULL DEFAULT '',
  options_json        TEXT NOT NULL DEFAULT '{}',
  line_total_minor    INTEGER NOT NULL CHECK (line_total_minor >= 0),
  stock_tracked       INTEGER NOT NULL DEFAULT 0 CHECK (stock_tracked IN (0,1))
);
CREATE INDEX idx_items_order   ON order_items(order_id);
CREATE INDEX idx_items_product ON order_items(product_id);

CREATE TABLE order_events (   -- سجل العمليات
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status     TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  actor      TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_events_order ON order_events(order_id, id);

CREATE TABLE inventory_movements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  delta      REAL NOT NULL,
  reason     TEXT NOT NULL CHECK (reason IN ('initial','sale','order_cancel','adjust')),
  order_id   INTEGER REFERENCES orders(id) ON DELETE CASCADE,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
-- يمنع إعادة المخزون (أو خصمه) مرتين لنفس الطلب والمنتج
CREATE UNIQUE INDEX uq_movement_once ON inventory_movements(order_id, product_id, reason) WHERE order_id IS NOT NULL;
CREATE INDEX idx_movements_product ON inventory_movements(product_id, id);

CREATE TABLE rate_limits (
  key    TEXT NOT NULL,
  window INTEGER NOT NULL,
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window)
);
