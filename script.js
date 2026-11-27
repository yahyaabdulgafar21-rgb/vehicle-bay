/* ---------- Settings: change these to match the bay ---------- */
const VEHICLES = { saloon:"Saloon / hatchback", suv:"SUV", pickup:"Pickup", van:"Van / minibus" };
const flat = n => ({ saloon:n, suv:n, pickup:n, van:n });
const PACKAGES = [   // prices in GH₵ by vehicle type
  { id:"full_interior", name:"Full car wash + interior cleaning", price:{ saloon:70, suv:90, pickup:95, van:120 } },
  { id:"body",          name:"Full car wash, body only",          price:{ saloon:30, suv:40, pickup:45, van:55 } },
  { id:"interior",      name:"Interior only",                     price:{ saloon:40, suv:50, pickup:55, van:70 } },
  { id:"windscreen",    name:"Windscreen wipe",                   price:flat(10) },
  { id:"custom",        name:"Customize your own wash",           price:null }
];
const PARTS = [      // building blocks for the custom wash
  { id:"body",       name:"Body wash (without windows and windscreen)", price:{ saloon:25, suv:35, pickup:40, van:50 } },
  { id:"windows",    name:"Windows (side and rear)",                    price:flat(12) },
  { id:"windscreen", name:"Windscreen",                                 price:flat(10) },
  { id:"interior",   name:"Interior cleaning",                          price:{ saloon:40, suv:50, pickup:55, van:70 } }
];
const MINUTES = {   // estimated wash time in minutes by vehicle type
  packages:{
    full_interior:{ saloon:60, suv:75, pickup:80, van:100 },
    body:         { saloon:25, suv:35, pickup:40, van:50 },
    interior:     { saloon:30, suv:40, pickup:45, van:60 },
    windscreen:   flat(5)
  },
  parts:{
    body:      { saloon:25, suv:35, pickup:40, van:50 },
    windows:   flat(8),
    windscreen:flat(5),
    interior:  { saloon:30, suv:40, pickup:45, van:60 }
  }
};
const STAGES = ["waiting","washing","drying","ready"];
const STAGE_LABEL = { waiting:"Waiting", washing:"Washing", drying:"Drying", ready:"Ready for pickup" };
const PAY_LABEL = { cash:"Cash at bay", momo:"Mobile Money" };
const NOTIFY_ENDPOINT = "";   // your backend URL that sends the SMS or email. Leave empty until it exists.
const CODE_SUFFIX = "VB";   // login code = plate number + this

/* ---------- Storage ----------
   Everything goes through load() and save(). When you add a real backend,
   replace these two with API calls and the rest of the page stays the same. */
const KEY = "vehiclebay-customer-v2";
let mem = null;
function load(){
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch(e){}
  return mem || { cars:[], requests:[], current:null };
}
function save(){
  mem = state;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch(e){}
}
let state = load();
let confirmingId = null;
/* Guest session lives in memory only. It is never written to storage. */
let guest = null;
let guestRequests = [];
const reqs = () => guest ? guestRequests : state.requests;

/* ---------- Helpers ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cedi = n => "GH₵ " + n;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const keyOf = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
const tidy = s => s.trim().toUpperCase().replace(/\s+/g, " ");
const validChars = s => /^[A-Za-z0-9 -]+$/.test(s);
const isActive = r => ["waiting","washing","drying"].includes(r.status);
const clock = t => new Date(t).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" });
const me = () => guest || state.cars.find(c => c.key === state.current);
const codeFor = car => car.plate + " " + CODE_SUFFIX;
function say(id, text, kind){ const el = $(id); el.textContent = text; el.className = "msg " + (kind || ""); }

const chosenService = () => { const el = document.querySelector("input[name=service]:checked"); return el ? el.value : null; };
const chosenParts = () => [...document.querySelectorAll("#parts input:checked")].map(i => i.value);
function totalFor(type, service, parts){
  if (service === "custom") return PARTS.filter(p => parts.includes(p.id)).reduce((s,p) => s + p.price[type], 0);
  const pk = PACKAGES.find(p => p.id === service);
  return pk && pk.price ? pk.price[type] : 0;
}
function minutesFor(type, service, parts){
  if (service === "custom") return parts.reduce((s,id) => s + MINUTES.parts[id][type], 0);
  return MINUTES.packages[service][type];
}
function niceMinutes(m){
  if (m < 60) return m + " min";
  const h = Math.floor(m / 60), r = m % 60;
  return h + (h === 1 ? " hr" : " hrs") + (r ? " " + r + " min" : "");
}
const washesBefore = r => typeof r.washesAtRequest === "number" ? r.washesAtRequest
  : reqs().filter(x => x.key === r.key && x.status === "ready" && x.created < r.created).length;
function serviceLabel(r){
  if (r.service === "custom") return "Custom: " + PARTS.filter(p => r.parts.includes(p.id)).map(p => p.name).join(", ");
  return PACKAGES.find(p => p.id === r.service).name;
}

/* ---------- Contact and notifications ---------- */
function parseContact(raw){
  const v = raw.trim();
  if (!v) return { ok:true, value:"" };
  if (v.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? { ok:true, value:v.toLowerCase() } : { ok:false };
  const digits = v.replace(/[\s\-().]/g, "");
  return /^\+?\d{9,15}$/.test(digits) ? { ok:true, value:digits } : { ok:false };
}
const CONTACT_ERR = "Enter a valid phone number (like 024 123 4567) or email address, or leave it empty.";
const STAGE_MSG = {
  washing: p => "Your car " + p + " is now being washed.",
  drying:  p => "Your car " + p + " is now being dried.",
  ready:   p => "Your car " + p + " is ready for pickup."
};
/* Called whenever a wash moves to a new stage. Returns what was (or would be) sent. */
function notifyStage(r){
  const car = state.cars.find(c => c.key === r.key);
  if (!car || !car.contact || !STAGE_MSG[r.status]) return null;
  const payload = { to:car.contact, channel: car.contact.includes("@") ? "email" : "sms",
                    plate:r.plate, stage:r.status, message: STAGE_MSG[r.status](r.plate) };
  if (NOTIFY_ENDPOINT){
    fetch(NOTIFY_ENDPOINT, { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify(payload) }).catch(() => {});
  }
  return payload;
}
function renderContact(){
  const car = me();
  $("contact-p").hidden = !!car.guest;
  $("contact-form").hidden = true;
  if (car.guest) return;
  $("contact-text").textContent = car.contact ? "Updates go to: " + car.contact : "No phone or email saved, so you won’t get wash updates.";
  $("contact-edit").textContent = car.contact ? "Change" : "Add";
}

/* ---------- Render ---------- */
function showChoice(name){
  $("choices").hidden = !!name;
  ["login","register","guest"].forEach(n => { $("panel-" + n).hidden = n !== name; });
  if (name){
    const first = $("panel-" + name).querySelector("input");
    if (first) first.focus();
  } else {
    ["login-form","reg-form","guest-form"].forEach(f => $(f).reset());
    ["login-msg","reg-msg","guest-msg"].forEach(m => say(m, ""));
  }
}
function showView(){
  const car = me();
  if (!car) state.current = null;
  $("auth").hidden = !!car;
  $("app").hidden = !car;
  say("notify-msg", "");
  if (!car) showChoice(null);
  if (car){ renderMe(); renderServices(); resetWashForm(); renderRequests(); renderBill(); }
}

function renderMe(){
  const car = me();
  $("me-plate").textContent = car.plate;
  $("me-type").textContent = VEHICLES[car.type] + (car.guest ? " (guest)" : "");
  $("logout-btn").textContent = car.guest ? "End guest session" : "Log out";
  $("code-p").hidden = !!car.guest;
  $("guest-note").hidden = !car.guest;
  if (!car.guest) $("me-code").textContent = codeFor(car);
  renderContact();
}

function renderServices(){
  const car = me();
  $("services").innerHTML = PACKAGES.map(p => `
    <label class="check"><input type="radio" name="service" value="${p.id}">
      ${esc(p.name)}<span class="p">${p.price ? cedi(p.price[car.type]) : "pick below"}</span></label>`).join("");
  $("parts").innerHTML = PARTS.map(p => `
    <label class="check"><input type="checkbox" value="${p.id}"> ${esc(p.name)}<span class="p">${cedi(p.price[car.type])}</span></label>`).join("");
  renderTotal();
}

/* Clears every choice in the wash form. The colour is left alone. */
function clearWashChoices(){
  document.querySelectorAll("input[name=service]").forEach(i => i.checked = false);
  document.querySelectorAll("#parts input").forEach(i => i.checked = false);
  $("note").value = "";
  $("pay").value = "";
}
function resetWashForm(){
  const car = me();
  clearWashChoices();
  $("colour").value = car.colour || "";
  say("wash-msg", ""); say("pref-msg", "");
  renderPrefsBar();
  renderTotal();
}

/* ---------- Preferences (saved per registered car; guests don't get them) ---------- */
function renderPrefsBar(){
  const car = me(); if (!car) return;
  $("prefs-bar").hidden = !!car.guest;
  $("pref-load").hidden = $("pref-clear").hidden = !car.prefs;
}
function savePrefs(){
  const car = me();
  const service = chosenService(), parts = chosenParts();
  if (!service) return say("pref-msg", "Choose a service first, then save it as your preference.", "err");
  if (service === "custom" && !parts.length) return say("pref-msg", "Tick at least one part for your custom wash first.", "err");
  car.prefs = { service, parts: service === "custom" ? parts : [], pay: $("pay").value, note: $("note").value.trim().slice(0, 200) };
  save(); renderPrefsBar();
  say("pref-msg", "Preferences saved. Next time, tap “Load my preferences”.", "ok");
}
function loadPrefs(){
  const car = me(), p = car.prefs;
  if (!p) return say("pref-msg", "You haven’t saved any preferences yet.", "err");
  clearWashChoices();
  const radio = [...document.querySelectorAll("input[name=service]")].find(i => i.value === p.service);
  if (radio) radio.checked = true;
  document.querySelectorAll("#parts input").forEach(i => { i.checked = (p.parts || []).includes(i.value); });
  $("pay").value = p.pay || "";
  $("note").value = p.note || "";
  renderTotal();
  say("pref-msg", "Your preferences are loaded. Change anything you like, then request your wash.", "ok");
}
function clearPrefs(){
  const car = me();
  delete car.prefs; save(); renderPrefsBar();
  say("pref-msg", "Your preferences have been cleared.", "ok");
}

function renderTotal(){
  const car = me(); if (!car) return;
  $("custom-box").hidden = chosenService() !== "custom";
  $("total").textContent = cedi(totalFor(car.type, chosenService(), chosenParts()));
  renderPreview();
}

function renderRequests(){
  const car = me();
  const mine = reqs().filter(r => r.key === car.key);
  const box = $("requests");
  if (!mine.length){
    box.innerHTML = '<p class="empty">No washes yet. Once you request one, you can follow it here.</p>';
    return;
  }
  box.innerHTML = mine.slice().reverse().map(r => {
    const cancelled = r.status === "cancelled";
    const idx = STAGES.indexOf(r.status);
    const track = cancelled ? "" :
      '<ol class="track" aria-label="Wash progress">' +
      STAGES.map((s,i) => `<li class="${i < idx ? "done" : i === idx ? "now" : ""}">${STAGE_LABEL[s]}</li>`).join("") + "</ol>";

    let acts = "";
    if (r.status === "waiting"){
      acts = confirmingId === r.id
        ? `<button class="danger sure small" data-act="confirm-cancel" data-id="${esc(r.id)}">Yes, cancel this wash</button>
           <button class="ghost small" data-act="keep">Keep it</button>`
        : `<button class="danger small" data-act="cancel" data-id="${esc(r.id)}">Cancel wash</button>`;
    } else if (r.status === "washing" || r.status === "drying"){
      acts = '<span class="note">Work has started, so it can’t be cancelled here. Please speak to the bay.</span>';
    } else if (r.status === "ready"){
      acts = '<span class="note">Your car is ready. Come and pick it up.</span>';
    }
    if (r.pay === "cash" && !cancelled)
      acts += `<button class="ghost small" data-act="show-bill" data-id="${esc(r.id)}">Print Bill</button>`;
    // TESTING ONLY: stands in for the staff screen. Delete this line once staff can update jobs.
    if (isActive(r)) acts += `<button class="ghost small" data-act="advance" data-id="${esc(r.id)}">Test: next stage</button>`;

    return `
      <div class="req ${cancelled ? "off" : ""}">
        <div class="req-top">
          <span class="plate">${esc(r.plate)}</span>
          ${cancelled ? '<span class="cancelled-label">Cancelled</span>' : ""}
          <span class="t">${esc(clock(r.created))}</span>
        </div>
        <p class="what n">${esc(serviceLabel(r))}</p>
        <p class="what">${cedi(r.total)}, ${esc(PAY_LABEL[r.pay])}</p>
        ${r.note ? `<p class="what">Note: ${esc(r.note)}</p>` : ""}
        ${track}
        <div class="acts">${acts}</div>
      </div>`;
  }).join("");
}

/* ---------- Preview of the current selection ---------- */
function renderPreview(){
  const car = me(); if (!car) return;
  const service = chosenService(), parts = chosenParts();
  const colour = $("colour").value.trim(), note = $("note").value.trim();
  const unset = t => `<span class="unset">${t}</span>`;
  const row = (k, v) => `<div class="pr"><span>${k}</span><span>${v}</span></div>`;
  const wash = !service ? unset("Choose a service")
    : service === "custom" && !parts.length ? unset("Tick the parts you want")
    : esc(serviceLabel({ service, parts }));
  const mins = !service || (service === "custom" && !parts.length) ? 0 : minutesFor(car.type, service, parts);
  $("preview").innerHTML =
    row("Vehicle", esc(car.plate) + ", " + esc(VEHICLES[car.type])) +
    row("Colour", colour ? esc(colour) : unset("Not entered yet")) +
    row("Wash", wash) +
    row("Estimated time", mins ? niceMinutes(mins) : unset("-")) +
    row("Payment", $("pay").value ? esc(PAY_LABEL[$("pay").value]) : unset("Choose payment")) +
    row("Note", note ? esc(note) : unset("None"));
}

/* ---------- Bill (shown only as a Print Bill button; the PDF holds the details) ---------- */
let billId = null;
function billRows(r, car){
  const d = new Date(r.created);
  const mins = typeof r.minutes === "number" ? r.minutes : minutesFor(r.type, r.service, r.parts);
  return [
    ["Bill no.", r.id.toUpperCase()],
    ["Date", d.toLocaleDateString([], { day:"numeric", month:"long", year:"numeric" }) + ", " + clock(r.created)],
    ["Plate number", r.plate],
    ["Vehicle type", VEHICLES[r.type]],
    ["Vehicle colour", r.colour || car.colour || "Not recorded"],
    ["Type of wash", serviceLabel(r)],
    ["Estimated wash time", niceMinutes(mins)],
    r.guest ? ["Customer", "Guest (one-time wash)"] : ["Washes completed to date", String(washesBefore(r))],
    ["Payment", "Cash at bay"]
  ];
}
function renderBill(){
  const r = reqs().find(x => x.id === billId);
  const car = me();
  const sec = $("bill-sec");
  if (!r || !car || r.key !== car.key || r.pay !== "cash"){ sec.hidden = true; return; }
  // Hidden on screen. Only used as a print fallback if the PDF library can't load.
  $("bill").innerHTML = "<h3>Vehicle Bay</h3><p class=\"sub\">Wash bill</p><hr><dl>" +
    billRows(r, car).map(([k,v]) => `<div class="row"><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("") +
    `</dl><div class="cost"><span>Cost of wash</span><b>${cedi(r.total)}</b></div>
    <p class="foot">Please pay cash at the bay. Thank you for choosing Vehicle Bay.</p>`;
  sec.hidden = false;
}
function downloadBill(){
  const r = reqs().find(x => x.id === billId);
  const car = me();
  if (!r || !car) return;
  if (!window.jspdf){
    say("bill-msg", "The PDF tool didn’t load, so your browser’s print window will open instead. Choose “Save as PDF” there.", "err");
    setTimeout(() => window.print(), 600);
    return;
  }
  const doc = new window.jspdf.jsPDF({ unit:"mm", format:"a5" });
  const L = 14, R = 134;
  let y = 22;
  doc.setFont("helvetica", "bold"); doc.setFontSize(22); doc.setTextColor(0);
  doc.text("Vehicle Bay", 74, y, { align:"center" }); y += 7;
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(90);
  doc.text("Wash bill", 74, y, { align:"center" }); y += 6;
  doc.setDrawColor(150); doc.setLineDashPattern([1.5, 1.5], 0); doc.line(L, y, R, y); doc.setLineDashPattern([], 0); y += 8;
  doc.setFontSize(10.5);
  billRows(r, car).forEach(([k, v]) => {
    doc.setFont("helvetica", "normal"); doc.setTextColor(90); doc.text(k, L, y);
    doc.setFont("helvetica", "bold"); doc.setTextColor(0);
    const lines = doc.splitTextToSize(String(v), 72);
    doc.text(lines, R, y, { align:"right" });
    y += lines.length * 5 + 2;
    doc.setDrawColor(225); doc.line(L, y - 3, R, y - 3);
  });
  y += 4;
  doc.setDrawColor(0); doc.setLineWidth(0.5); doc.line(L, y, R, y); y += 9;
  doc.setFontSize(12); doc.text("Cost of wash", L, y);
  doc.setFontSize(16); doc.text("GHS " + r.total, R, y, { align:"right" }); y += 14;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(90);
  doc.text("Please pay cash at the bay. Thank you for choosing Vehicle Bay.", 74, y, { align:"center" });
  doc.save("VehicleBay-bill-" + keyOf(r.plate) + "-" + r.id + ".pdf");
  say("bill-msg", "Your bill has been downloaded as a PDF.", "ok");
}

/* ---------- Events ---------- */
$("login-form").addEventListener("submit", e => {
  e.preventDefault();
  const raw = $("code").value.trim();
  if (!raw || !validChars(raw)) return say("login-msg", "Enter your plate number followed by VB, for example GR 1234-21 VB.", "err");
  const k = keyOf(raw);
  if (!k.endsWith(CODE_SUFFIX) || k.length < CODE_SUFFIX.length + 3)
    return say("login-msg", "Your login code must end with VB, for example GR 1234-21 VB.", "err");
  const car = state.cars.find(c => c.key === k.slice(0, -CODE_SUFFIX.length));
  if (!car) return say("login-msg", "No car is registered with that plate. Register it on this page first.", "err");
  state.current = car.key; save();
  $("login-form").reset(); say("login-msg", "");
  showView();
});

$("reg-form").addEventListener("submit", e => {
  e.preventDefault();
  const raw = $("plate").value;
  if (!raw.trim() || !validChars(raw)) return say("reg-msg", "Enter a valid plate number, for example GR 1234-21.", "err");
  const k = keyOf(raw);
  if (k.length < 3 || k.length > 12) return say("reg-msg", "That plate number looks the wrong length.", "err");
  if (state.cars.some(c => c.key === k)) return say("reg-msg", "That car is already registered. Log in with " + tidy(raw) + " " + CODE_SUFFIX + ".", "err");
  const contact = parseContact($("rcontact").value);
  if (!contact.ok) return say("reg-msg", CONTACT_ERR, "err");
  state.cars.push({ key: k, plate: tidy(raw), type: $("vtype").value, colour: $("rcolour").value.trim().slice(0, 30), contact: contact.value, registered: Date.now() });
  state.current = k; save();
  $("reg-form").reset(); say("reg-msg", "");
  showView();
});

$("guest-form").addEventListener("submit", e => {
  e.preventDefault();
  const raw = $("gplate").value;
  if (!raw.trim() || !validChars(raw)) return say("guest-msg", "Enter a valid plate number, for example GR 1234-21.", "err");
  const k = keyOf(raw);
  if (k.length < 3 || k.length > 12) return say("guest-msg", "That plate number looks the wrong length.", "err");
  guest = { key:"GUEST", plate: tidy(raw), type: $("gtype").value, colour: $("gcolour").value.trim().slice(0, 30), guest:true };
  guestRequests = [];
  state.current = null; save();   // nothing about the guest is saved
  $("guest-form").reset(); say("guest-msg", "");
  $("colour").value = "";
  showView();
});

$("contact-form").addEventListener("submit", e => {
  e.preventDefault();
  const car = me(); if (!car || car.guest) return;
  const c = parseContact($("contact-input").value);
  if (!c.ok) return say("contact-msg", CONTACT_ERR, "err");
  car.contact = c.value; save();
  say("contact-msg", ""); renderContact();
});

$("wash-form").addEventListener("change", renderTotal);
$("wash-form").addEventListener("input", renderPreview);

$("wash-form").addEventListener("submit", e => {
  e.preventDefault();
  const car = me();
  const service = chosenService();
  const parts = chosenParts();
  if (!service) return say("wash-msg", "Choose a service.", "err");
  if (service === "custom" && !parts.length) return say("wash-msg", "Tick at least one part for your custom wash.", "err");
  if (!$("pay").value) return say("wash-msg", "Choose how you will pay.", "err");
  const colour = $("colour").value.trim().slice(0, 30);
  if (!colour) return say("wash-msg", "Enter your vehicle colour.", "err");
  if (reqs().some(r => r.key === car.key && isActive(r)))
    return say("wash-msg", "This car already has a wash in progress.", "err");
  car.colour = colour;
  const done = reqs().filter(r => r.key === car.key && r.status === "ready").length;
  const req = {
    id: uid(), key: car.key, plate: car.plate, type: car.type, colour,
    service, parts: service === "custom" ? parts : [],
    note: $("note").value.trim().slice(0, 200),
    total: totalFor(car.type, service, parts), pay: $("pay").value,
    minutes: minutesFor(car.type, service, service === "custom" ? parts : []),
    washesAtRequest: done, guest: !!car.guest,
    status: "waiting", created: Date.now()
  };
  reqs().push(req);
  save();
  clearWashChoices();
  if (req.pay === "cash"){
    billId = req.id;
    say("wash-msg", "Wash requested. Your bill is ready to print below.", "ok");
    say("bill-msg", "");
    renderBill();
    $("bill-sec").scrollIntoView({ behavior:"smooth", block:"start" });
  } else {
    say("wash-msg", "Wash requested.", "ok");
  }
  renderTotal(); renderRequests();
});

document.addEventListener("click", e => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const id = btn.dataset.id;
  const r = reqs().find(x => x.id === id);

  switch (btn.dataset.act){
    case "contact-edit":
      $("contact-input").value = me().contact || ""; say("contact-msg", "");
      $("contact-form").hidden = false; $("contact-input").focus(); break;
    case "contact-cancel":
      $("contact-form").hidden = true; break;
    case "pref-save": savePrefs(); break;
    case "pref-load": loadPrefs(); break;
    case "pref-clear": clearPrefs(); break;
    case "auth-open":
      showChoice(id); break;
    case "auth-back":
      showChoice(null); break;
    case "logout":
      state.current = null; confirmingId = null; billId = null; guest = null; guestRequests = []; $("colour").value = ""; save(); showView(); break;
    case "show-bill":
      billId = id; say("bill-msg", ""); renderBill(); downloadBill(); break;
    case "close-bill":
      billId = null; renderBill(); break;
    case "print-bill":
      downloadBill(); break;
    case "cancel":
      confirmingId = id; renderRequests(); break;
    case "keep":
      confirmingId = null; renderRequests(); break;
    case "confirm-cancel":
      if (r && r.status === "waiting"){ r.status = "cancelled"; save(); }   // only allowed before washing starts
      confirmingId = null; renderRequests(); break;
    case "advance":
      if (r && isActive(r)){
        r.status = STAGES[STAGES.indexOf(r.status) + 1]; save();
        const n = notifyStage(r);
        // TESTING ONLY: shows what would be sent, since there is no staff screen or sender yet.
        say("notify-msg", n ? (NOTIFY_ENDPOINT ? "Notification sent to " + n.to + "." : "Test: this would be sent to " + n.to + ": “" + n.message + "” (nothing is really sent until you connect a sender).") : "", n ? "ok" : "");
      }
      confirmingId = null; renderMe(); renderRequests(); break;
  }
});

/* ---------- Start ---------- */
$("vtype").innerHTML = Object.entries(VEHICLES).map(([k,v]) => `<option value="${k}">${v}</option>`).join("");
$("gtype").innerHTML = $("vtype").innerHTML;
showView();
