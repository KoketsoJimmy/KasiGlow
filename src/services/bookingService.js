const db = require("../db");
const config = require("../config");
const {
  isValidDateString, timeToMinutes, minutesToTime,
  todayLocal, currentLocalMinutes
} = require("../utils");

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Vehicle classes intentionally have different rates because larger vehicles
// require more water, chemicals, labour and cleaning time.
const VEHICLE_RATES = {
  Hatchback: 1.00,
  Sedan: 1.10,
  SUV: 1.25,
  Bakkie: 1.30,
  Minibus: 1.50,
  Other: 1.20
};

function canonicalVehicleType(value) {
  if (typeof value !== "string") return null;
  return Object.keys(VEHICLE_RATES).find(
    type => type.toLowerCase() === value.trim().toLowerCase()
  ) || null;
}

function calculateVehiclePrice(basePriceCents, vehicleType) {
  const type = canonicalVehicleType(vehicleType);
  if (!type) throw new ApiError(400, "Choose a valid vehicle type: Hatchback, Sedan, SUV, Bakkie, Minibus or Other.");
  // Round to the nearest R5 so customer-facing prices remain simple.
  return Math.round((basePriceCents * VEHICLE_RATES[type]) / 500) * 500;
}

function getService(serviceId) {
  const service = db.prepare("SELECT * FROM services WHERE id = ? AND active = 1").get(serviceId);
  if (!service) throw new ApiError(404, "The selected service was not found.");
  return service;
}

function validateDateAndTime(date, time, duration) {
  if (!isValidDateString(date)) throw new ApiError(400, "Enter a valid booking date in YYYY-MM-DD format.");
  const start = timeToMinutes(time);
  if (start === null) throw new ApiError(400, "Enter a valid start time in HH:MM format.");

  const open = timeToMinutes(config.openTime);
  const close = timeToMinutes(config.closeTime);
  if (date < todayLocal() || (date === todayLocal() && start <= currentLocalMinutes())) {
    throw new ApiError(400, "You cannot book an appointment in the past.");
  }
  if (start < open || start + duration > close) {
    throw new ApiError(400, `This service must fit within business hours (${config.openTime}–${config.closeTime}).`);
  }
  if ((start - open) % config.slotInterval !== 0) {
    throw new ApiError(400, `Appointments must start on ${config.slotInterval}-minute intervals.`);
  }
  return { start, end: start + duration };
}

function findAvailableBay(date, start, end, excludeBookingId = null) {
  for (let bay = 1; bay <= config.bookingBays; bay++) {
    const conflict = db.prepare(`
      SELECT id FROM bookings
      WHERE booking_date = ?
        AND bay_number = ?
        AND status = 'confirmed'
        AND (? IS NULL OR id != ?)
        AND start_time < ?
        AND end_time > ?
      LIMIT 1
    `).get(date, bay, excludeBookingId, excludeBookingId, minutesToTime(end), minutesToTime(start));
    if (!conflict) return bay;
  }
  return null;
}

function listServices() {
  return db.prepare(`
    SELECT id, name, description, price_cents AS basePriceCents,
           duration_minutes AS durationMinutes
    FROM services WHERE active = 1 ORDER BY id
  `).all().map(service => {
    const vehiclePrices = {};
    for (const type of Object.keys(VEHICLE_RATES)) {
      vehiclePrices[type] = calculateVehiclePrice(service.basePriceCents, type) / 100;
    }
    return {
      id: service.id,
      name: service.name,
      description: service.description,
      basePrice: service.basePriceCents / 100,
      price: vehiclePrices.Hatchback,
      durationMinutes: service.durationMinutes,
      vehiclePrices
    };
  });
}

function listBookings(date) {
  if (!isValidDateString(date)) throw new ApiError(400, "Provide a valid date using YYYY-MM-DD.");
  return db.prepare(`
    SELECT b.id, b.customer_name AS customerName, b.phone,
           b.vehicle_registration AS vehicleRegistration,
           b.vehicle_type AS vehicleType, b.service_id AS serviceId,
           s.name AS serviceName, ROUND(b.price_cents / 100.0, 2) AS price,
           b.booking_date AS date, b.start_time AS startTime,
           b.end_time AS endTime, b.bay_number AS bayNumber,
           b.status, b.created_at AS createdAt
    FROM bookings b JOIN services s ON s.id = b.service_id
    WHERE b.booking_date = ?
    ORDER BY b.start_time
  `).all(date);
}

function getBooking(id) {
  const booking = db.prepare(`
    SELECT b.id, b.customer_name AS customerName, b.phone,
           b.vehicle_registration AS vehicleRegistration,
           b.vehicle_type AS vehicleType, b.service_id AS serviceId,
           s.name AS serviceName, ROUND(b.price_cents / 100.0, 2) AS price,
           b.booking_date AS date, b.start_time AS startTime,
           b.end_time AS endTime, b.bay_number AS bayNumber, b.status
    FROM bookings b JOIN services s ON s.id = b.service_id
    WHERE b.id = ?
  `).get(id);
  if (!booking) throw new ApiError(404, "Booking not found.");
  return booking;
}

function normalizePhone(value) {
  return String(value || "").replace(/[^\d]/g, "");
}

function getCustomerBooking(id, phone) {
  const bookingId = Number(id);
  if (!Number.isInteger(bookingId) || bookingId < 1) throw new ApiError(400, "Enter a valid booking reference.");
  if (typeof phone !== "string" || !phone.trim()) throw new ApiError(400, "Enter the contact number used when making the booking.");
  const booking = getBooking(bookingId);
  const storedPhone = db.prepare("SELECT phone FROM bookings WHERE id = ?").get(bookingId).phone;
  if (normalizePhone(storedPhone) !== normalizePhone(phone)) {
    throw new ApiError(404, "We could not find a booking matching that reference and contact number.");
  }
  return booking;
}

function createBooking(input) {
  const { customerName, phone, vehicleRegistration, vehicleType, serviceId, date, time } = input;
  if (![customerName, phone, vehicleRegistration, vehicleType].every(v => typeof v === "string" && v.trim())) {
    throw new ApiError(400, "Customer name, phone, vehicle registration and vehicle type are required.");
  }
  if (!/^[+]?[\d\s()-]{7,20}$/.test(phone.trim())) throw new ApiError(400, "Enter a valid contact number.");
  const canonicalType = canonicalVehicleType(vehicleType);
  if (!canonicalType) throw new ApiError(400, "Choose a valid vehicle type: Hatchback, Sedan, SUV, Bakkie, Minibus or Other.");
  const idService = Number(serviceId);
  if (!Number.isInteger(idService) || idService < 1) throw new ApiError(400, "A valid serviceId is required.");
  const service = getService(idService);
  const priceCents = calculateVehiclePrice(service.price_cents, canonicalType);
  const { start, end } = validateDateAndTime(date, time, service.duration_minutes);

  const transaction = db.transaction(() => {
    const bay = findAvailableBay(date, start, end);
    if (!bay) throw new ApiError(409, "This appointment time is no longer available. Please choose another slot.");
    const result = db.prepare(`
      INSERT INTO bookings
      (customer_name, phone, vehicle_registration, vehicle_type, price_cents, service_id,
       booking_date, start_time, end_time, bay_number)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(customerName.trim(), phone.trim(), vehicleRegistration.trim().toUpperCase(),
      canonicalType, priceCents, idService, date, time, minutesToTime(end), bay);
    return getBooking(result.lastInsertRowid);
  });
  return transaction();
}

function rescheduleBooking(id, input) {
  const bookingId = Number(id);
  if (!Number.isInteger(bookingId) || bookingId < 1) throw new ApiError(400, "A valid booking ID is required.");
  const existing = db.prepare("SELECT * FROM bookings WHERE id = ?").get(bookingId);
  if (!existing) throw new ApiError(404, "Booking not found.");
  if (existing.status === "cancelled") throw new ApiError(400, "A cancelled booking cannot be rescheduled.");

  const date = input.date;
  const time = input.time;
  const serviceId = input.serviceId === undefined ? existing.service_id : Number(input.serviceId);
  const vehicleType = input.vehicleType === undefined
    ? existing.vehicle_type
    : canonicalVehicleType(input.vehicleType);
  if (!vehicleType) throw new ApiError(400, "Choose a valid vehicle type: Hatchback, Sedan, SUV, Bakkie, Minibus or Other.");
  const service = getService(serviceId);
  const priceCents = calculateVehiclePrice(service.price_cents, vehicleType);
  const { start, end } = validateDateAndTime(date, time, service.duration_minutes);

  const transaction = db.transaction(() => {
    const bay = findAvailableBay(date, start, end, bookingId);
    if (!bay) throw new ApiError(409, "The requested appointment time conflicts with another booking.");
    db.prepare(`
      UPDATE bookings SET service_id = ?, vehicle_type = ?, price_cents = ?,
        booking_date = ?, start_time = ?, end_time = ?, bay_number = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(serviceId, vehicleType, priceCents, date, time, minutesToTime(end), bay, bookingId);
    return getBooking(bookingId);
  });
  return transaction();
}

function cancelBooking(id, phone) {
  const bookingId = Number(id);
  if (!Number.isInteger(bookingId) || bookingId < 1) throw new ApiError(400, "A valid booking ID is required.");
  const booking = db.prepare("SELECT * FROM bookings WHERE id = ?").get(bookingId);
  if (!booking) throw new ApiError(404, "Booking not found.");
  if (typeof phone !== "string" || !phone.trim()) throw new ApiError(400, "Your contact number is required to cancel this booking.");
  const storedPhone = booking.phone;
  if (normalizePhone(storedPhone) !== normalizePhone(phone)) throw new ApiError(404, "We could not find a booking matching that reference and contact number.");
  if (booking.status === "cancelled") throw new ApiError(400, "This booking has already been cancelled.");
  if (booking.booking_date < todayLocal() || (booking.booking_date === todayLocal() && timeToMinutes(booking.start_time) <= currentLocalMinutes())) {
    throw new ApiError(400, "This appointment can no longer be cancelled online because its start time has passed.");
  }
  db.prepare("UPDATE bookings SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(bookingId);
  return getBooking(bookingId);
}

function getAvailability(date, serviceId) {
  if (!isValidDateString(date)) throw new ApiError(400, "Provide a valid date using YYYY-MM-DD.");
  const service = getService(Number(serviceId));
  const open = timeToMinutes(config.openTime);
  const close = timeToMinutes(config.closeTime);
  const slots = [];

  for (let start = open; start + service.duration_minutes <= close; start += config.slotInterval) {
    if (date < todayLocal() || (date === todayLocal() && start <= currentLocalMinutes())) continue;
    const bay = findAvailableBay(date, start, start + service.duration_minutes);
    slots.push({
      time: minutesToTime(start),
      endTime: minutesToTime(start + service.duration_minutes),
      available: bay !== null
    });
  }
  return {
    date,
    service: { id: service.id, name: service.name, durationMinutes: service.duration_minutes },
    businessHours: { opens: config.openTime, closes: config.closeTime },
    availableSlots: slots.filter(slot => slot.available),
    slots
  };
}

module.exports = {
  ApiError, listServices, listBookings, getBooking, getCustomerBooking,
  createBooking, rescheduleBooking, cancelBooking, getAvailability,
  VEHICLE_RATES, calculateVehiclePrice
};
