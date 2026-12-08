-- CORSO 3D Culinary Dispatch - Initial PostgreSQL Migration

CREATE TABLE IF NOT EXISTS _migrations (
  id TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('customer', 'courier', 'merchant', 'support_agent', 'admin')),
  password_hash TEXT NOT NULL,
  avatar_color TEXT NOT NULL,
  default_address TEXT NOT NULL,
  default_lat DOUBLE PRECISION NOT NULL,
  default_lng DOUBLE PRECISION NOT NULL,
  is_sandbox INTEGER NOT NULL DEFAULT 0,
  sandbox_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  cuisine TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  rating DOUBLE PRECISION NOT NULL,
  review_count INTEGER NOT NULL,
  eta_min INTEGER NOT NULL,
  eta_max INTEGER NOT NULL,
  delivery_fee_cents INTEGER NOT NULL,
  min_order_cents INTEGER NOT NULL,
  kitchen_lat DOUBLE PRECISION NOT NULL,
  kitchen_lng DOUBLE PRECISION NOT NULL,
  district TEXT NOT NULL,
  accent_color TEXT NOT NULL,
  thermal_badge TEXT NOT NULL,
  is_open INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  calories INTEGER NOT NULL,
  protein_g INTEGER NOT NULL,
  carbs_g INTEGER NOT NULL,
  fat_g INTEGER NOT NULL,
  prep_minutes INTEGER NOT NULL,
  target_temp_c DOUBLE PRECISION NOT NULL,
  dietary_tags TEXT NOT NULL,
  allergens TEXT NOT NULL,
  model_3d_type TEXT NOT NULL,
  model_3d_config TEXT NOT NULL,
  modifiers_json TEXT NOT NULL,
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_available INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS promo_codes (
  code TEXT PRIMARY KEY,
  discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'flat_cents', 'free_delivery')),
  discount_value INTEGER NOT NULL,
  min_subtotal_cents INTEGER NOT NULL,
  description TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  courier_id TEXT REFERENCES users(id),
  status TEXT NOT NULL CHECK(status IN (
    'PLACED', 'CONFIRMED', 'PREPARING', 'QUALITY_SEALED',
    'PICKED_UP', 'IN_TRANSIT', 'ARRIVING', 'DELIVERED', 'CANCELLED'
  )),
  subtotal_cents INTEGER NOT NULL,
  delivery_fee_cents INTEGER NOT NULL,
  thermal_vault_fee_cents INTEGER NOT NULL,
  tax_cents INTEGER NOT NULL,
  tip_cents INTEGER NOT NULL,
  discount_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  promo_code TEXT,
  payment_method TEXT NOT NULL,
  payment_last4 TEXT,
  payment_status TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  delivery_instructions TEXT,
  drop_zone_type TEXT NOT NULL,
  delivery_lat DOUBLE PRECISION NOT NULL,
  delivery_lng DOUBLE PRECISION NOT NULL,
  delivery_otp TEXT NOT NULL,
  otp_verified INTEGER NOT NULL DEFAULT 0,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  otp_locked_until TEXT,
  is_sandbox INTEGER NOT NULL DEFAULT 0,
  sandbox_id TEXT,
  seal_code TEXT NOT NULL,
  seal_intact INTEGER NOT NULL DEFAULT 1,
  target_temp_c DOUBLE PRECISION NOT NULL,
  current_temp_c DOUBLE PRECISION NOT NULL,
  progress_pct INTEGER NOT NULL DEFAULT 0,
  estimated_minutes_left INTEGER NOT NULL,
  idempotency_key TEXT UNIQUE,
  pod_summary TEXT,
  rating INTEGER,
  review_comment TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  delivered_at TEXT
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
  name TEXT NOT NULL,
  model_3d_type TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  modifiers_json TEXT NOT NULL,
  special_notes TEXT
);

CREATE TABLE IF NOT EXISTS order_evidence_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  stage TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  temp_c DOUBLE PRECISION NOT NULL,
  tilt_deg DOUBLE PRECISION NOT NULL,
  seal_status TEXT NOT NULL,
  evidence_type TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  event_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_telemetry_points (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  progress_pct DOUBLE PRECISION NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  altitude_m DOUBLE PRECISION NOT NULL,
  speed_kmh DOUBLE PRECISION NOT NULL,
  temp_c DOUBLE PRECISION NOT NULL,
  humidity_pct DOUBLE PRECISION NOT NULL,
  tilt_deg DOUBLE PRECISION NOT NULL,
  g_force DOUBLE PRECISION NOT NULL,
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_threads (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  order_id TEXT REFERENCES orders(id),
  channel TEXT NOT NULL CHECK(channel IN ('ai', 'human')),
  status TEXT NOT NULL CHECK(status IN ('active', 'queued_human', 'assigned_human', 'resolved')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal', 'high', 'urgent')),
  assigned_agent_id TEXT REFERENCES users(id),
  subject TEXT NOT NULL,
  handoff_summary TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  sender_type TEXT NOT NULL CHECK(sender_type IN ('customer', 'ai', 'human_agent', 'system')),
  sender_id TEXT,
  sender_name TEXT NOT NULL,
  content TEXT NOT NULL,
  attachments_json TEXT NOT NULL,
  is_internal_note INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  ip_address TEXT,
  status TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_sandbox ON orders(sandbox_id);
CREATE INDEX IF NOT EXISTS idx_evidence_order ON order_evidence_events(order_id, seq);
CREATE INDEX IF NOT EXISTS idx_telemetry_order ON order_telemetry_points(order_id, seq);
CREATE INDEX IF NOT EXISTS idx_threads_customer ON chat_threads(customer_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON chat_messages(thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id, created_at DESC);
