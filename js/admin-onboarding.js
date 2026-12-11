import { apiFetch } from "./api.js";
import { esc, day, openFile } from "./ui.js";

const $ = id => document.getElementById(id);
const API = "/api/client?action=onboarding-admin";
const LABELS = { todo: "Needed", later: "Client will send later", done: "Received", na: "Not needed", team: "TeraKira is preparing", review: "Received · confirm it" };
const STATE = { todo: "state-waiting", later: "state-waiting", done: "state-accepted", na: "", team: "state-onboarding", review: "state-onboarding" };
let data = { clients: [], invites: [], staff: [], registerUrl: "" };
let selected = null;

const cell = (label, html) => `<td data-label="${label}">${html}</td>`;
// Malaysian numbers: 012... becomes 6012...
const whatsapp = (phone, message) => {
  const digits = String(phone).replace(/\D/g, "").replace(/^0/, "60");
  return digits.length >= 9 ? `<a class="btn" data-variant="outline" target="_blank" rel="noopener" href="https://wa.me/${digits}?text=${encodeURIComponent(message)}">WhatsApp</a>` : "";
};

function render() {
  const pending = data.clients.filter(c => !c.completed);
  const toCheck = pending.reduce((n, c) => n + c.items.filter(i => i.status === "review").length, 0);
  $("badge-onboarding").textContent = toCheck;
  $("badge-onboarding").hidden = !toCheck;
  const invited = data.invites.map(i => `<tr>
    ${cell("Client", `<strong>${esc(i.companyName)}</strong><span class="dc-note">${esc(i.email)}</span>`)}${cell("Services", esc(i.services.join(", ")))}
    ${cell("Progress", "Not registered yet")}${cell("Waiting on", "Client to create account")}${cell("Started", day(i.invitedAt))}
    ${cell("", whatsapp(i.phone, `Hi ${i.contactName}, create your TeraKira account with ${i.email}: ${data.registerUrl}`))}</tr>`);
  const rows = data.clients.map(c => `<tr>
    ${cell("Client", `<strong>${esc(c.name)}</strong><span class="dc-note">${esc(c.email)}</span>`)}${cell("Services", esc(c.services.join(", ") || "None yet"))}
    ${cell("Progress", `${c.done} of ${c.total}`)}
    ${cell("Waiting on", c.completed ? "Done" : c.clientOpen ? `Client · ${c.clientOpen} item${c.clientOpen === 1 ? "" : "s"}` : "TeraKira")}
    ${cell("Started", day(c.started))}
    ${cell("", `<button class="btn" data-variant="outline" type="button" data-open="${c.id}">${c.completed ? "View" : "Open"}</button>`)}</tr>`);
  $("ob-body").innerHTML = [...invited, ...rows].join("") || '<tr><td colspan="6">Nobody is onboarding yet.</td></tr>';
  renderChecklist();
}

function renderChecklist() {
  const client = data.clients.find(c => c.id === selected);
  $("ob-checklist").hidden = !client;
  if (!client) return;
  $("ob-checklist-title").textContent = `${client.name} · checklist`;
  $("ob-remind-actions").innerHTML = client.clientOpen
    ? `<button class="btn" data-variant="outline" type="button" data-remind="${client.id}">Remind by email</button> ${whatsapp(client.phone, "Hi, a reminder from TeraKira: a few onboarding items are still waiting for you.")}` : "";
  $("ob-items").innerHTML = client.items.map(i => {
    const actions = [];
    if (i.hasFile) actions.push(`<button class="btn" data-variant="outline" type="button" data-file="${i.id}">View file</button>`);
    if (i.status === "review" || i.status === "team") actions.push(`<button class="btn" type="button" data-accept="${i.id}">${i.status === "team" ? "Mark done" : "Confirm received"}</button>`);
    if (i.hasFile && i.status === "done") actions.push(`<button class="btn" data-variant="outline" type="button" data-ask="${i.id}">Ask again</button>`);
    return `<tr>${cell("Item", `${esc(i.label)}${i.note ? `<span class="dc-note">${esc(i.note)}</span>` : ""}`)}
      ${cell("Status", `<span class="state ${STATE[i.status] || ""}">${LABELS[i.status] || esc(i.status)}</span>`)}${cell("", actions.join(" "))}</tr>`;
  }).join("");
}

async function load() {
  try {
    data = await apiFetch(API);
    const staff = $("ob-f-staff"), chosen = staff.value;
    staff.innerHTML = '<option value="">Nobody yet</option>' + data.staff.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
    staff.value = chosen;
    render();
  } catch (error) {
    $("ob-body").innerHTML = `<tr><td colspan="6">${esc(error.message || "Could not load onboarding.")}</td></tr>`;
  }
}

export function initOnboarding() {
  $("ob-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target, button = form.querySelector('[type="submit"]'), message = $("ob-message");
    button.disabled = true;
    try {
      const values = new FormData(form);
      const result = await apiFetch(API, { method: "POST", body: JSON.stringify({ ...Object.fromEntries(values), services: values.getAll("services") }) });
      form.reset();
      message.textContent = result.emailed ? "Invitation emailed." : "Saved, but the email could not be delivered. Use the WhatsApp button below.";
      await load();
    } catch (error) { message.textContent = error.message; } finally { button.disabled = false; }
  });

  $("view-onboarding").addEventListener("click", async event => {
    const t = event.target.closest("button");
    if (!t) return;
    const { open, remind, file, accept, ask } = t.dataset;
    try {
      if (open) { selected = open; renderChecklist(); $("ob-checklist").scrollIntoView({ behavior: "smooth" }); }
      if (file) openFile(`/api/client?action=onboarding-file&userId=${selected}&itemId=${file}`, t);
      if (remind) {
        t.disabled = true;
        await apiFetch(API, { method: "POST", body: JSON.stringify({ remind }) });
        t.textContent = "Reminder sent";
      }
      if (accept || ask) {
        const note = ask ? window.prompt("What do you need from the client?") : "";
        if (ask && !note?.trim()) return;
        t.disabled = true;
        await apiFetch(API, { method: "PUT", body: JSON.stringify({ userId: selected, itemId: accept || ask, action: accept ? "accept" : "ask", note }) });
        await load();
      }
    } catch (error) { alert(error.message); t.disabled = false; }
  });
  return load();
}
