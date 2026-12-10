# KasiGlow – Phase 1 Appointment Booking API

**Tagline:** Wash Smart. Drive Fresh.

KasiGlow is a REST API and lightweight customer booking page for a Johannesburg car wash. It supports service discovery, appointment availability, booking creation, daily booking lookup, rescheduling and cancellation.

## Technology

- Node.js 20+
- Express 5
- SQLite (`better-sqlite3`)
- HTML, CSS and browser JavaScript
- Node's built-in test runner

## Phase 1 scope

### Required features
- List car wash services
- List open appointment slots
- Create appointments
- View appointments by date
- Reschedule appointments
- Cancel appointments
- Reject past appointments
- Reject overlapping bookings with clear HTTP 409 errors

### Stretch features included
- `GET /api/bookings/availability`
- Simple HTML booking page that calls the API

## Default business rules

- Business hours: 08:00–17:00
- Appointment start intervals: 30 minutes
- Booking bays: 1 (configurable)
- Services: Basic Wash (30 min), Full Wash (60 min), Interior Deep Clean (90 min), Premium Valet (120 min)
- Vehicle classes have different prices: Hatchback (1.00x), Sedan (1.10x), SUV (1.25x), Bakkie (1.30x), Minibus (1.50x), Other (1.20x). Final prices are rounded to the nearest R5.
- The booking stores the final price as a snapshot so later service price changes do not alter an existing booking.
- A service must finish before closing time.
- Appointments cannot start in the past.
- A booking occupies its bay for the full service duration.
- Cancelled bookings remain in the database for history and release their slot.

These are initial demo settings and can be adjusted in `.env`.

## Setup

1. Install Node.js 20 or later.
2. Extract the project folder.
3. Open a terminal in the project folder.
4. Install dependencies:

   ```bash
   npm install
   ```

5. Optional: copy `.env.example` to `.env` and adjust settings.
6. Start the server:

   ```bash
   npm run dev
   ```

7. Open `http://localhost:3000` for the booking page.
8. Open `http://localhost:3000/api` for the API endpoint overview.

The SQLite database is created automatically at `data/kasiglow.db` on first start. Seed services are inserted if the services table is empty.

## Configuration

| Variable | Default | Meaning |
|---|---:|---|
| PORT | 3000 | Web server port |
| BUSINESS_NAME | KasiGlow | Business name |
| OPEN_TIME | 08:00 | Opening time |
| CLOSE_TIME | 17:00 | Closing time |
| SLOT_INTERVAL_MINUTES | 30 | Permitted appointment start interval |
| BOOKING_BAYS | 1 | Number of independently bookable bays |

## API reference

### Health check
`GET /api/health`

### List services
`GET /api/services`

### Get availability
`GET /api/bookings/availability?date=YYYY-MM-DD&serviceId=1`

Returns available and occupied candidate start times for the selected service. The `availableSlots` array contains only free times.

### Create a booking
`POST /api/bookings`

Example JSON:

```json
{
  "customerName": "Thabo Mokoena",
  "phone": "0712345678",
  "vehicleRegistration": "GP 123-456",
  "vehicleType": "SUV",
  "serviceId": 2,
  "date": "2026-12-08",
  "time": "09:00"
}
```

### View bookings by date
`GET /api/bookings?date=YYYY-MM-DD`

### View one booking
`GET /api/bookings/:id`

### Reschedule a booking
`PATCH /api/bookings/:id`

Example:

```json
{
  "date": "2026-12-09",
  "time": "10:00"
}
```

Optionally include `serviceId` to change the service as well.

### Cancel a booking
`DELETE /api/bookings/:id`

Cancellation is a soft cancellation: the booking remains in the database with `status: "cancelled"`.

### Vehicle-based pricing
`GET /api/services` returns `basePrice` and a `vehiclePrices` object for each service. `POST /api/bookings` requires one of `Hatchback`, `Sedan`, `SUV`, `Bakkie`, `Minibus` or `Other`. The selected vehicle class determines the final price, which is saved on the booking and returned as `booking.price`.

### Shared-device privacy
The customer booking page does not display the bookings list or another customer's booking details. A confirmation receipt shows only the booking reference and non-sensitive appointment summary (not the customer's name, phone number or registration). The page automatically clears the receipt and customer form fields after 10 seconds. The customer can also select **Book another wash** to clear it immediately. The date-based bookings API remains available for the business workflow; authentication should be added before exposing that endpoint on a public production deployment.

## Example error responses

Invalid or past appointment (HTTP 400):

```json
{ "error": "You cannot book an appointment in the past." }
```

Conflicting booking (HTTP 409):

```json
{ "error": "This appointment time is no longer available. Please choose another slot." }
```

Unknown booking (HTTP 404):

```json
{ "error": "Booking not found." }
```

## Run tests

```bash
npm test
```

Tests cover seeded services, successful booking, overlapping booking rejection, past-date rejection, operating hours, daily lookup, rescheduling, cancellation/slot release and rescheduling conflicts.

## Suggested manual testing with curl

List services:

```bash
curl http://localhost:3000/api/services
```

Create a booking (use a future date):

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -d '{"customerName":"Thabo Mokoena","phone":"0712345678","vehicleRegistration":"GP 123-456","vehicleType":"SUV","serviceId":1,"date":"2026-12-08","time":"09:00"}'
```

View bookings:

```bash
curl "http://localhost:3000/api/bookings?date=2026-12-08"
```

## Known Phase 1 limitations

- No authentication or customer accounts.
- No online payments.
- No SMS or WhatsApp notifications.
- No production deployment or hosting configuration.
- This is a learning/demo application; add authentication, rate limiting, audit logging and production security before real-world use.


## Brand, wash catalogue and staff dashboard

- The supplied KasiGlow Local Car Care logo is displayed in the navigation.
- The Wash Menu is a standalone catalogue showing every service and all vehicle-class prices, separate from the booking form. Each package has a **Book this wash** action.
- The Daily Bookings Dashboard lets staff select a date and review confirmed and cancelled appointments, including customer, vehicle, wash, time and price details. Expected revenue totals confirmed bookings only.
- Dashboard access uses `ADMIN_DASHBOARD_PIN`. Copy `.env.example` to `.env` and set a private PIN before use. The fallback PIN `2026` is for local development only and MUST be changed before deployment.
- Dashboard data is customer information. Use HTTPS and proper staff authentication before public production deployment.


## Customer booking dashboard

Customers can use **My booking** to look up an appointment using both the booking reference and the phone number supplied at booking. The dashboard displays the appointment status, wash, vehicle, date, time and price. Customers can cancel upcoming confirmed appointments; cancellation requires the same phone number and the booking must not have started. Cancelled appointments remain visible with a Cancelled status, and their slot becomes available again.

API additions/changes:
- `GET /api/bookings/customer/:id?phone=...` — customer-verified booking lookup.
- `DELETE /api/bookings/:id` with JSON body `{ "phone": "..." }` — customer-verified cancellation.

The existing staff-only daily dashboard remains separate. For production, add rate limiting and stronger customer verification (for example, an OTP) to protect lookup and cancellation endpoints from repeated guessing.
