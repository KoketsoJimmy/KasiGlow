const express = require("express");
const router = express.Router();
const config = require("../config");
const {
  listBookings, getBooking, getCustomerBooking, createBooking,
  rescheduleBooking, cancelBooking, getAvailability
} = require("../services/bookingService");

router.get("/dashboard/bookings", (req, res) => {
  if ((req.get("x-admin-pin") || "") !== config.adminDashboardPin) return res.status(401).json({ error: "Incorrect staff PIN. Dashboard access is restricted." });
  res.json({ date: req.query.date, bookings: listBookings(req.query.date) });
});

router.get("/availability", (req, res) => {
  const result = getAvailability(req.query.date, req.query.serviceId);
  res.json(result);
});

router.get("/", (req, res) => {
  if (!req.query.date) return res.status(400).json({ error: "The date query parameter is required." });
  res.json({ date: req.query.date, bookings: listBookings(req.query.date) });
});

// Customer self-service lookup requires both the booking reference and phone number.
router.get("/customer/:id", (req, res) => {
  const booking = getCustomerBooking(req.params.id, req.query.phone);
  res.json({ booking });
});

router.get("/:id", (req, res) => res.json({ booking: getCustomerBooking(req.params.id, req.query.phone) }));

router.post("/", (req, res) => {
  const booking = createBooking(req.body);
  res.status(201).json({ message: "Your KasiGlow appointment has been booked successfully.", booking });
});

router.patch("/:id", (req, res) => {
  const booking = rescheduleBooking(req.params.id, req.body);
  res.json({ message: "Your appointment has been rescheduled successfully.", booking });
});

router.delete("/:id", (req, res) => {
  const booking = cancelBooking(req.params.id, req.body.phone);
  res.json({ message: "Your appointment has been cancelled.", booking });
});

module.exports = router;
