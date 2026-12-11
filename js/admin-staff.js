// "Staff changes": what clients have reported for payroll.
import { apiFetch } from "./api.js";
import { esc, day, openFile } from "./ui.js";

const $ = id => document.getElementById(id);
const API = "/api/client?action=staff-changes";
let changes = [];

function render() {
  const q = $("sc-q").value.trim().toLowerCase(), type = $("sc-type").value;
  const rows = changes.filter(c => (!type || c.type === type) && (!q || `${c.client} ${c.employee}`.toLowerCase().includes(q)));
  const cell = (label, html) => `<td data-label="${label}">${html}</td>`;
  $("sc-body").innerHTML = rows.length ? rows.map(c => `<tr>
      ${cell("Received", esc(day(c.sentAt)))}${cell("Client", esc(c.client))}${cell("Change", esc(c.type))}
      ${cell("Employee", `<strong>${esc(c.employee)}</strong>`)}${cell("Effective", esc(day(c.effectiveOn)))}${cell("Details", esc(c.details) || "—")}
      ${cell("File", c.fileName ? `<button class="btn" data-variant="outline" type="button" data-staff-file="${esc(c.id)}" title="${esc(c.fileName)}">View</button>` : "—")}
    </tr>`).join("") : `<tr><td colspan="7">${changes.length ? "Nothing matches these filters." : "No staff changes reported yet."}</td></tr>`;
}

export async function initStaff() {
  ["sc-q", "sc-type"].forEach(id => $(id).addEventListener("input", render));
  $("sc-body").addEventListener("click", event => {
    const button = event.target.closest("[data-staff-file]");
    if (button) openFile(`${API}&id=${button.dataset.staffFile}`, button);
  });
  try {
    changes = await apiFetch(API);
    render();
  } catch (error) {
    $("sc-body").innerHTML = `<tr><td colspan="7">${esc(error.message || "Could not load staff changes.")}</td></tr>`;
  }
}
