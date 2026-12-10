const express = require("express");
const cors = require("cors");
const path = require("node:path");
const config = require("./config");
const servicesRouter = require("./routes/services");
const bookingsRouter = require("./routes/bookings");
const { notFound, errorHandler } = require("./middleware/errorHandler");

const app = express();
app.use(cors());
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", application: config.businessName, timestamp: new Date().toISOString() });
});
app.get("/api", (req, res) => {
  res.json({
    name: config.businessName,
    message: "Welcome to the KasiGlow Appointment Booking API.",
    endpoints: {
      services: "GET /api/services",
      availability: "GET /api/bookings/availability?date=YYYY-MM-DD&serviceId=1",
      createBooking: "POST /api/bookings",
      bookingsByDate: "GET /api/bookings?date=YYYY-MM-DD",
      staffDashboard: "GET /api/bookings/dashboard/bookings?date=YYYY-MM-DD (requires x-admin-pin)",
      customerBookingLookup: "GET /api/bookings/customer/:id?phone=...",
      bookingDetails: "GET /api/bookings/:id?phone=... (requires booking phone)",
      reschedule: "PATCH /api/bookings/:id",
      cancel: "DELETE /api/bookings/:id (JSON body requires phone)"
    }
  });
});
app.use("/api/services", servicesRouter);
app.use("/api/bookings", bookingsRouter);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
