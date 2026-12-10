const Database = require("better-sqlite3");
const path = require("node:path");
const fs = require("node:fs");

const dataDir = path.join(__dirname, "..", "data");
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "kasiglow.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    price_cents INTEGER NOT NULL CHECK(price_cents >= 0),
    duration_minutes INTEGER NOT NULL CHECK(duration_minutes > 0),
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    vehicle_registration TEXT NOT NULL,
    vehicle_type TEXT NOT NULL,
    price_cents INTEGER NOT NULL DEFAULT 0,
    service_id INTEGER NOT NULL,
    booking_date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    bay_number INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'confirmed'
      CHECK(status IN ('confirmed', 'cancelled')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(service_id) REFERENCES services(id)
  );

  CREATE INDEX IF NOT EXISTS idx_bookings_date_status
    ON bookings(booking_date, status);
  CREATE INDEX IF NOT EXISTS idx_bookings_bay_date
    ON bookings(booking_date, bay_number);
`);

// Backwards-compatible migration for databases created by an earlier Phase 1 build.
const bookingColumns = db.prepare("PRAGMA table_info(bookings)").all().map(column => column.name);
if (!bookingColumns.includes("price_cents")) {
  db.exec("ALTER TABLE bookings ADD COLUMN price_cents INTEGER NOT NULL DEFAULT 0");
}

// Backfill price snapshots for bookings created before vehicle-based pricing.
db.exec(`
  UPDATE bookings
  SET price_cents = (
    SELECT CAST(ROUND(
      (services.price_cents *
        CASE LOWER(bookings.vehicle_type)
          WHEN 'hatchback' THEN 1.00
          WHEN 'sedan' THEN 1.10
          WHEN 'suv' THEN 1.25
          WHEN 'bakkie' THEN 1.30
          WHEN 'minibus' THEN 1.50
          ELSE 1.20
        END
      ) / 500.0
    ) * 500 AS INTEGER)
    FROM services
    WHERE services.id = bookings.service_id
  )
  WHERE price_cents = 0
`);

const count = db.prepare("SELECT COUNT(*) AS count FROM services").get().count;
if (count === 0) {
  const insert = db.prepare(`
    INSERT INTO services (name, description, price_cents, duration_minutes)
    VALUES (?, ?, ?, ?)
  `);
  const seed = db.transaction(() => {
    insert.run("Basic Wash", "Exterior wash, rinse and hand dry.", 8000, 30);
    insert.run("Full Wash", "Exterior wash, interior vacuum and dashboard clean.", 15000, 60);
    insert.run("Interior Deep Clean", "Detailed interior cleaning and upholstery treatment.", 25000, 90);
    insert.run("Premium Valet", "Comprehensive interior and exterior vehicle detailing.", 35000, 120);
  });
  seed();
}

module.exports = db;
