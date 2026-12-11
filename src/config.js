const fs = require("node:fs");
const path = require("node:path");

// Small dependency-free .env loader for local development. Existing process
// environment variables always take precedence over values in the file.
const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
  }
}

const config = {
  port: Number(process.env.PORT || 3000),
  businessName: process.env.BUSINESS_NAME || "KasiGlow",
  businessTimeZone: process.env.BUSINESS_TIME_ZONE || "Africa/Johannesburg",
  openTime: process.env.OPEN_TIME || "08:00",
  closeTime: process.env.CLOSE_TIME || "17:00",
  slotInterval: Number(process.env.SLOT_INTERVAL_MINUTES || 30),
  bookingBays: Math.max(1, Number(process.env.BOOKING_BAYS || 1)),
  adminDashboardPin: process.env.ADMIN_DASHBOARD_PIN || "2026"
};

module.exports = config;
