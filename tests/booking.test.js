const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

process.env.BOOKING_BAYS = "1";
const dbPath = path.join(__dirname, "..", "data", "kasiglow.db");
try { fs.unlinkSync(dbPath); } catch {}
const db = require("../src/db");
const {
  createBooking, rescheduleBooking, cancelBooking,
  listBookings, getAvailability, ApiError
} = require("../src/services/bookingService");

function futureDate(days = 10) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}
function bookingInput(overrides = {}) {
  return {
    customerName: "Test Customer",
    phone: "0712345678",
    vehicleRegistration: "GP 123-456",
    vehicleType: "Hatchback",
    serviceId: 1,
    date: futureDate(),
    time: "09:00",
    ...overrides
  };
}
function expectApiError(fn, status) {
  assert.throws(fn, error => error instanceof ApiError && error.status === status);
}

test("lists seeded car wash services", () => {
  const rows = db.prepare("SELECT * FROM services").all();
  assert.equal(rows.length, 4);
});

test("creates a valid booking and returns it", () => {
  const booking = createBooking(bookingInput());
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.startTime, "09:00");
  assert.equal(booking.endTime, "09:30");
  assert.equal(booking.price, 80);
});

test("charges different prices for different vehicle sizes", () => {
  const hatchback = createBooking(bookingInput({ time: "08:00", vehicleType: "Hatchback" }));
  const minibus = createBooking(bookingInput({ time: "08:30", vehicleType: "Minibus" }));
  assert.equal(hatchback.price, 80);
  assert.equal(minibus.price, 120);
  assert.ok(minibus.price > hatchback.price);
});

test("rejects unsupported vehicle types", () => {
  expectApiError(() => createBooking(bookingInput({ vehicleType: "Spaceship" })), 400);
});

test("rejects overlapping bookings", () => {
  expectApiError(() => createBooking(bookingInput({ time: "09:00" })), 409);
  expectApiError(() => createBooking(bookingInput({ time: "09:15" })), 400);
});

test("rejects bookings in the past", () => {
  expectApiError(() => createBooking(bookingInput({ date: "2000-01-01" })), 400);
});

test("rejects service outside business hours", () => {
  expectApiError(() => createBooking(bookingInput({ serviceId: 4, time: "16:00" })), 400);
});

test("lists bookings by date", () => {
  const rows = listBookings(futureDate());
  assert.ok(rows.length >= 1);
});

test("reschedules a booking", () => {
  const created = createBooking(bookingInput({ time: "11:00" }));
  const updated = rescheduleBooking(created.id, { date: futureDate(), time: "12:00" });
  assert.equal(updated.startTime, "12:00");
});

test("cancels a booking and releases its slot", () => {
  const created = createBooking(bookingInput({ time: "14:00" }));
  const cancelled = cancelBooking(created.id, "0712345678");
  assert.equal(cancelled.status, "cancelled");
  const availability = getAvailability(futureDate(), 1);
  assert.ok(availability.availableSlots.some(slot => slot.time === "14:00"));
});

test("requires the booking phone number for customer cancellation", () => {
  const created = createBooking(bookingInput({ time: "13:00" }));
  expectApiError(() => cancelBooking(created.id, "0799999999"), 404);
  assert.equal(cancelBooking(created.id, "0712345678").status, "cancelled");
});

test("rejects rescheduling to a conflicting appointment", () => {
  const first = createBooking(bookingInput({ time: "08:00" }));
  createBooking(bookingInput({ time: "10:00" }));
  expectApiError(() => rescheduleBooking(first.id, { date: futureDate(), time: "10:00" }), 409);
});

test.after(() => {
  db.close();
  for (const suffix of ["", "-shm", "-wal"]) {
    try { fs.unlinkSync(dbPath + suffix); } catch {}
  }
});
