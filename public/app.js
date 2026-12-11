const $ = selector => document.querySelector(selector);

const form = $("#bookingForm");
const servicesBox = $("#services");
const dateInput = $("#date");
const slotsBox = $("#slots");
const summaryBox = $("#summary");
const message = $("#message");
const confirmBtn = $("#confirmBtn");
const nextSlotBtn = $("#nextSlot");
const confirmation = $("#confirmation");

let services = [];
let availabilityRun = 0;
let resetReceiptTimer = null;
const RECEIPT_DISPLAY_MS = 10000;

$("#year").textContent = new Date().getFullYear();
dateInput.min = localDate(0);

/* ---------- helpers ---------- */

function southAfricanNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());
  return Object.fromEntries(parts.map(part => [part.type, part.value]));
}

function localDate(offsetDays = 0) {
  const now = southAfricanNow();
  const date = new Date(Date.UTC(Number(now.year), Number(now.month) - 1, Number(now.day) + offsetDays));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function southAfricanTime() {
  const now = southAfricanNow();
  return `${now.hour}:${now.minute}`;
}

function prettyDate(isoDate) {
  if (!isoDate) return "";
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "short", day: "numeric", month: "short"
  });
}

function money(value) {
  const n = Number(value);
  return `R${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[c]));
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  let data = {};
  try { data = await response.json(); } catch { /* non-JSON error body */ }
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

function say(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("error", isError);
}

function selectedService() {
  const checked = $("#bookingServiceChoices").querySelector('input[name="serviceId"]:checked');
  return checked ? services.find(s => String(s.id) === checked.value) : null;
}

function selectedTime() {
  const checked = slotsBox.querySelector('input[name="time"]:checked');
  return checked ? checked.value : "";
}

function selectedVehicleType() {
  const checked = form.querySelector('input[name="vehicleType"]:checked');
  return checked ? checked.value : "";
}

function servicePrice(service, vehicleType = selectedVehicleType()) {
  if (!service) return 0;
  return vehicleType && service.vehiclePrices
    ? Number(service.vehiclePrices[vehicleType] ?? service.price)
    : Number(service.price);
}

/* ---------- wash menu ---------- */

async function loadServices() {
  const data = await request("/api/services");
  services = data.services;

  $("#bookingServiceChoices").innerHTML = services.map((s, i) => `<label class="service-option"><input type="radio" name="serviceId" value="${s.id}" ${i === 0 ? "checked" : ""} required><span>${escapeHtml(s.name)}</span></label>`).join("");

  servicesBox.innerHTML = services.map((s, i) => {
    const prices = Object.entries(s.vehiclePrices || { Hatchback: s.price }).map(([vehicle, price]) => `<span class="price-chip"><span>${escapeHtml(vehicle)}</span><strong>${money(price)}</strong></span>`).join("");
    return `<article class="wash-card"><div class="wash-card-top"><span class="wash-index">0${i + 1}</span><span class="wash-time">${s.durationMinutes} minutes</span></div><h3 class="wash-name">${escapeHtml(s.name)}</h3><p class="wash-desc">${escapeHtml(s.description)}</p><div class="vehicle-price-grid">${prices}</div><button type="button" class="btn btn-lime wash-book-btn" data-service-id="${s.id}">Book this wash</button></article>`;
  }).join("");

  const prices = services.map(s => Number(s.price));
  const minutes = services.map(s => s.durationMinutes);
  if (services.length) {
    $("#pillPrice").textContent = `Washes from ${money(Math.min(...prices))}`;
    $("#pillTime").textContent = `${Math.min(...minutes)} to ${Math.max(...minutes)} minute washes`;
  }

  updateSummary();
  loadNextFree();
}

/* ---------- time slots ---------- */

async function loadAvailability(keepTime = "") {
  const service = selectedService();
  if (!dateInput.value || !service) return;

  const run = ++availabilityRun;
  slotsBox.innerHTML = '<p class="slots-note">Checking the bay...</p>';

  try {
    const data = await request(
      `/api/bookings/availability?date=${encodeURIComponent(dateInput.value)}&serviceId=${service.id}`
    );
    if (run !== availabilityRun) return;

    if (!data.availableSlots.length) {
      slotsBox.innerHTML = '<p class="slots-note">No open times on this date. Try another day.</p>';
    } else {
      slotsBox.innerHTML = data.availableSlots.map(s => `
        <label class="slot">
          <input type="radio" name="time" value="${escapeHtml(s.time)}" ${s.time === keepTime ? "checked" : ""}>
          <span>${escapeHtml(s.time)}</span>
        </label>
      `).join("");
    }
  } catch (error) {
    if (run !== availabilityRun) return;
    slotsBox.innerHTML = `<p class="slots-note error">${escapeHtml(error.message)}</p>`;
  }
  updateSummary();
}

/* ---------- live summary ---------- */

function updateSummary() {
  const service = selectedService();
  if (!service) {
    summaryBox.innerHTML = '<span class="sum-empty">Choose a wash, a date and a time.</span>';
    return;
  }
  const time = selectedTime();
  const date = dateInput.value;
  const vehicleType = selectedVehicleType();
  const price = servicePrice(service, vehicleType);
  let when = "Pick a date and time";
  if (date && time) when = `${prettyDate(date)} at ${time}`;
  else if (date) when = `${prettyDate(date)}, pick a time`;

  summaryBox.innerHTML = `
    <span class="sum-name">${escapeHtml(service.name)}, ${service.durationMinutes} min</span>
    <span class="sum-price">${vehicleType ? money(price) : `From ${money(service.price)}`}</span>
    <span class="sum-when">${vehicleType ? `${escapeHtml(vehicleType)} price` : "Choose vehicle type to see its price"} · ${escapeHtml(when)}</span>
  `;
}

/* ---------- next free wash (hero shortcut) ---------- */

async function loadNextFree() {
  if (!services.length) return;
  const quickest = services.reduce((a, b) => (b.durationMinutes < a.durationMinutes ? b : a));
  try {
    for (const offset of [0, 1]) {
      const date = localDate(offset);
      const data = await request(`/api/bookings/availability?date=${date}&serviceId=${quickest.id}`);
      if (data.availableSlots.length) {
        const time = data.availableSlots[0].time;
        nextSlotBtn.textContent = `Next free wash: ${offset === 0 ? "today" : "tomorrow"} at ${time}`;
        nextSlotBtn.hidden = false;
        nextSlotBtn.onclick = async () => {
          const radio = servicesBox.querySelector(`input[name="serviceId"][value="${quickest.id}"]`);
          if (radio) radio.checked = true;
          dateInput.value = date;
          await loadAvailability(time);
          $("#book").scrollIntoView({ behavior: "smooth", block: "start" });
        };
        return;
      }
    }
  } catch {
    /* The hero shortcut is optional; the form still works without it. */
  }
}

/* ---------- events ---------- */

$("#bookingServiceChoices").addEventListener("change", () => { say(""); loadAvailability(selectedTime()); updateSummary(); });
servicesBox.addEventListener("click", event => {
  const button = event.target.closest("[data-service-id]"); if (!button) return;
  const choice = $("#bookingServiceChoices").querySelector(`input[name="serviceId"][value="${button.dataset.serviceId}"]`);
  if (choice) choice.checked = true; updateSummary(); $("#book").scrollIntoView({behavior:"smooth",block:"start"}); loadAvailability(selectedTime());
});

form.querySelectorAll('input[name="vehicleType"]').forEach(input => {
  input.addEventListener("change", () => {
    say("");
    updateSummary();
  });
});

dateInput.addEventListener("change", () => {
  say("");
  loadAvailability(selectedTime());
  updateSummary();
});

// Keep today's slot list current while the booking page remains open.
// The server performs the authoritative past-time validation as well.
setInterval(() => {
  if (dateInput.value === localDate(0) && selectedService()) {
    loadAvailability(selectedTime());
  }
}, 30000);

slotsBox.addEventListener("change", () => {
  say("");
  updateSummary();
});

document.querySelectorAll(".quick .mini").forEach(button => {
  button.addEventListener("click", () => {
    dateInput.value = localDate(Number(button.dataset.offset));
    say("");
    loadAvailability(selectedTime());
    updateSummary();
  });
});

form.addEventListener("submit", async event => {
  event.preventDefault();

  if (!selectedTime()) {
    say("Choose a time for your wash.", true);
    slotsBox.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  const values = Object.fromEntries(new FormData(form).entries());
  values.serviceId = Number(values.serviceId);

  confirmBtn.disabled = true;
  confirmBtn.textContent = "Booking...";
  say("");

  try {
    const result = await request("/api/bookings", {
      method: "POST",
      body: JSON.stringify(values)
    });
    showConfirmation(result);
  } catch (error) {
    say(error.message, true);
    // If someone else took the slot, refresh the open times.
    loadAvailability();
  } finally {
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Confirm booking";
  }
});

/* ---------- confirmation ---------- */

function showConfirmation({ message: text, booking }) {
  $("#confirmText").textContent = text;
  $("#receiptList").innerHTML = `
    <dt>Reference</dt><dd class="ref">#${escapeHtml(booking.id)}</dd>
    <dt>Wash</dt><dd>${escapeHtml(booking.serviceName)}</dd>
    <dt>When</dt><dd>${escapeHtml(prettyDate(booking.date))}, ${escapeHtml(booking.startTime)} to ${escapeHtml(booking.endTime)}</dd>
    <dt>Bay</dt><dd>Bay ${escapeHtml(booking.bayNumber)}</dd>
    <dt>Vehicle class</dt><dd>${escapeHtml(booking.vehicleType)}</dd>
    <dt>Amount</dt><dd>${money(booking.price)}</dd>
  `;
  form.hidden = true;
  confirmation.hidden = false;
  // Shared/public device protection: automatically clear this customer's receipt
  // and return to a blank booking form after a short confirmation window.
  clearTimeout(resetReceiptTimer);
  resetReceiptTimer = setTimeout(resetForNextCustomer, RECEIPT_DISPLAY_MS);
  const title = $("#confirmTitle");
  title.focus();
  $("#book").scrollIntoView({ behavior: "smooth", block: "start" });
  loadNextFree();
}

function resetForNextCustomer() {
  clearTimeout(resetReceiptTimer);
  resetReceiptTimer = null;

  // Remove personally identifiable details from the previous confirmation.
  $("#confirmText").textContent = "";
  $("#receiptList").replaceChildren();
  confirmation.hidden = true;

  form.reset();
  const first = $("#bookingServiceChoices").querySelector('input[name="serviceId"]');
  if (first) first.checked = true;
  dateInput.value = "";
  slotsBox.innerHTML = '<p class="slots-note">Pick a date to see open times.</p>';
  say("");
  updateSummary();
  form.hidden = false;
}

$("#againBtn").addEventListener("click", () => {
  resetForNextCustomer();
  dateInput.focus();
});

form.addEventListener("input", () => {
  if (!confirmation.hidden) resetForNextCustomer();
});
form.addEventListener("change", () => {
  if (!confirmation.hidden) resetForNextCustomer();
});

loadServices().catch(error => {
  servicesBox.innerHTML = `<p class="board-loading">${escapeHtml(error.message)}</p>`;
});


/* Staff daily dashboard: PIN is held in memory only and is not persisted. */
const dashboardDate = $("#dashboardDate"), dashboardGate = $("#dashboardGate"), dashboardContent = $("#dashboardContent"), dashboardLogin = $("#dashboardLogin"), dashboardPin = $("#dashboardPin"), dashboardMessage = $("#dashboardMessage");
let staffPin = ""; dashboardDate.value = localDate(0);
function dashboardSay(text, error=false){dashboardMessage.textContent=text;dashboardMessage.classList.toggle("error",error);}
function renderDashboard(data){
 const rows=data.bookings||[], confirmed=rows.filter(b=>b.status==="confirmed"), cancelled=rows.filter(b=>b.status==="cancelled"), revenue=confirmed.reduce((n,b)=>n+Number(b.price||0),0);
 $("#dashboardSummary").textContent=`${rows.length} appointment${rows.length===1?"":"s"} on ${prettyDate(data.date)}`;
 $("#dashboardStats").innerHTML=`<article class="stat-card"><span>Total appointments</span><strong>${rows.length}</strong></article><article class="stat-card"><span>Confirmed</span><strong>${confirmed.length}</strong></article><article class="stat-card"><span>Cancelled</span><strong>${cancelled.length}</strong></article><article class="stat-card"><span>Expected revenue</span><strong>${money(revenue)}</strong></article>`;
 $("#dashboardBookings").innerHTML=rows.length?rows.map(b=>`<tr class="${b.status==="cancelled"?"booking-cancelled":""}"><td><strong>${escapeHtml(b.startTime)}–${escapeHtml(b.endTime)}</strong></td><td>${escapeHtml(b.customerName)}<small>${escapeHtml(b.phone)}</small></td><td>${escapeHtml(b.vehicleType)}<small>${escapeHtml(b.vehicleRegistration)}</small></td><td>${escapeHtml(b.serviceName)}</td><td>${money(b.price)}</td><td><span class="status-pill ${b.status}">${escapeHtml(b.status)}</span></td></tr>`).join(""):'<tr><td colspan="6" class="empty-row">No bookings found for this date.</td></tr>';
}
async function loadDashboard(){if(!staffPin)return;$("#dashboardSummary").textContent="Loading bookings...";try{const d=await request(`/api/bookings/dashboard/bookings?date=${encodeURIComponent(dashboardDate.value)}`,{headers:{"x-admin-pin":staffPin}});renderDashboard(d);}catch(e){if(e.message.toLowerCase().includes("pin")){staffPin="";dashboardContent.hidden=true;dashboardGate.hidden=false;dashboardSay("Incorrect or expired PIN. Please unlock the dashboard again.",true);}else{$("#dashboardSummary").textContent=e.message;}}}
dashboardLogin.addEventListener("submit",async e=>{e.preventDefault();staffPin=dashboardPin.value.trim();dashboardLogin.querySelector("button").disabled=true;dashboardSay("");try{const d=await request(`/api/bookings/dashboard/bookings?date=${encodeURIComponent(dashboardDate.value)}`,{headers:{"x-admin-pin":staffPin}});dashboardGate.hidden=true;dashboardContent.hidden=false;dashboardPin.value="";renderDashboard(d);}catch(err){staffPin="";dashboardSay(err.message,true);}finally{dashboardLogin.querySelector("button").disabled=false;}});
dashboardDate.addEventListener("change",loadDashboard);$("#dashboardRefresh").addEventListener("click",loadDashboard);$("#dashboardLock").addEventListener("click",()=>{staffPin="";dashboardContent.hidden=true;dashboardGate.hidden=false;dashboardSay("Dashboard locked.");});


/* Customer self-service booking dashboard. Lookup requires booking reference + phone. */
const lookupForm = $("#bookingLookupForm");
const lookupMessage = $("#lookupMessage");
const customerBookingResult = $("#customerBookingResult");
const customerCancelButton = $("#customerCancelButton");
let currentCustomerBooking = null;
let verifiedCustomerPhone = "";
function lookupSay(text, error = false) {
  lookupMessage.textContent = text;
  lookupMessage.classList.toggle("error", error);
}
function renderCustomerBooking(booking) {
  currentCustomerBooking = booking;
  $("#customerBookingRef").textContent = `Booking #${booking.id}`;
  const status = $("#customerBookingStatus");
  status.textContent = booking.status === "confirmed" ? "Confirmed" : "Cancelled";
  status.className = `status-pill ${booking.status}`;
  $("#customerBookingDetails").innerHTML = `
    <dt>Wash package</dt><dd>${escapeHtml(booking.serviceName)}</dd>
    <dt>Vehicle</dt><dd>${escapeHtml(booking.vehicleType)} · ${escapeHtml(booking.vehicleRegistration)}</dd>
    <dt>Date</dt><dd>${escapeHtml(prettyDate(booking.date))}</dd>
    <dt>Time</dt><dd>${escapeHtml(booking.startTime)} – ${escapeHtml(booking.endTime)}</dd>
    <dt>Total price</dt><dd>${money(booking.price)}</dd>
  `;
  const appointmentPassed = booking.date < localDate(0) ||
    (booking.date === localDate(0) && booking.startTime <= southAfricanTime());
  const canCancel = booking.status === "confirmed" && !appointmentPassed;
  customerCancelButton.hidden = !canCancel;
  $("#customerCancelNote").textContent = booking.status === "cancelled"
    ? "This appointment has been cancelled. The time slot is available for other customers."
    : canCancel ? "Need to change your plans? You can cancel this appointment below."
    : "Online cancellation is unavailable because the appointment start time has passed.";
  customerBookingResult.hidden = false;
}
lookupForm.addEventListener("submit", async event => {
  event.preventDefault();
  customerBookingResult.hidden = true;
  lookupSay("Looking up your appointment...");
  const id = $("#lookupReference").value.trim().replace(/^#/, "");
  verifiedCustomerPhone = $("#lookupPhone").value.trim();
  try {
    const data = await request(`/api/bookings/customer/${encodeURIComponent(id)}?phone=${encodeURIComponent(verifiedCustomerPhone)}`);
    renderCustomerBooking(data.booking);
    lookupSay("Your booking details are shown below.");
  } catch (error) {
    currentCustomerBooking = null;
    lookupSay(error.message, true);
  }
});
customerCancelButton.addEventListener("click", async () => {
  if (!currentCustomerBooking || !verifiedCustomerPhone) return;
  const confirmed = window.confirm(`Cancel booking #${currentCustomerBooking.id}? This action cannot be undone.`);
  if (!confirmed) return;
  customerCancelButton.disabled = true;
  customerCancelButton.textContent = "Cancelling...";
  try {
    const data = await request(`/api/bookings/${encodeURIComponent(currentCustomerBooking.id)}`, {
      method: "DELETE",
      body: JSON.stringify({ phone: verifiedCustomerPhone })
    });
    renderCustomerBooking(data.booking);
    lookupSay("Your appointment has been cancelled successfully.");
  } catch (error) {
    lookupSay(error.message, true);
  } finally {
    customerCancelButton.disabled = false;
    customerCancelButton.textContent = "Cancel appointment";
  }
});
