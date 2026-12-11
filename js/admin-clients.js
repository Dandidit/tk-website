import { apiFetch } from "./api.js";
import { esc } from "./ui.js";

const $ = id => document.getElementById(id);
let clients = [];

function render() {
  const q = $("search-input").value.trim().toLowerCase(), who = $("cl-who").value, status = $("cl-status").value;
  const rows = clients.filter(c =>
    (!who || c.assignedTo === who) && (!status || c.status === status) &&
    (!q || `${c.name} ${c.email} ${c.services.join(" ")} ${c.xero}`.toLowerCase().includes(q)));
  $("result-summary").textContent = `${rows.length} client${rows.length === 1 ? "" : "s"}`;
  const cell = (label, html) => `<td data-label="${label}">${html}</td>`;
  $("client-body").innerHTML = rows.length ? rows.map(c => `<tr>
    ${cell("Client", `<strong>${esc(c.name)}</strong><span class="dc-note">${esc(c.email)}</span>`)}
    ${cell("Services", esc(c.services.join(", ") || "None yet"))}
    ${cell("Assigned to", esc(c.assignedTo || "Nobody"))}
    ${cell("Xero organisation", esc(c.xero || "Not linked"))}
    ${cell("Client to-dos", String(c.todos))}
    ${cell("Status", `<span class="state state-${c.status.toLowerCase()}">${c.status}</span>`)}
    ${cell("", `<a class="btn" data-variant="outline" href="/profile.html?userId=${encodeURIComponent(c.id)}">Open</a> <a class="btn" data-variant="outline" href="/dashboard.html?client=${encodeURIComponent(c.id)}">View as client</a>`)}
  </tr>`).join("") : `<tr><td colspan="7">${clients.length ? "No clients match these filters." : "No clients yet."}</td></tr>`;
}

export async function loadClients() {
  try {
    clients = await apiFetch("/api/client?action=clients");
    const select = $("cl-who"), chosen = select.value;
    const staff = [...new Set(clients.map(c => c.assignedTo).filter(Boolean))].sort();
    select.innerHTML = '<option value="">Anyone</option>' + staff.map(s => `<option>${esc(s)}</option>`).join("");
    select.value = chosen;
    render();
  } catch (error) {
    $("client-body").innerHTML = `<tr><td colspan="7">${esc(error.message || "Could not load clients.")}</td></tr>`;
  }
  return clients;
}

export function initClients() {
  ["search-input", "cl-who", "cl-status"].forEach(id => $(id).addEventListener("input", render));
  return loadClients();
}
