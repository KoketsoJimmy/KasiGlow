const express = require("express");
const router = express.Router();
const { listServices } = require("../services/bookingService");

router.get("/", (req, res) => res.json({ services: listServices() }));

module.exports = router;
