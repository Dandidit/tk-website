// "Report a staff change" on the Payroll page.
import { apiFetch } from "./api.js";
import { esc, day, uploadPrivate } from "./ui.js";

const API = "/api/client?action=staff-changes";
const TYPES = ["New employee", "Resignation", "Salary change", "Overtime / allowance", "Unpaid leave"];

export function initStaffChanges({ root, userId, onFileSent }) {
  root.innerHTML = `<section class="card">
    <div class="card-heading"><h2>Report a staff change</h2></div>
    <form class="staff-form" novalidate>
      <label>Change<select class="select" name="type">${TYPES.map(t => `<option>${esc(t)}</option>`).join("")}</select></label>
      <label>Employee<input class="input" name="employee" maxlength="120"></label>
      <label>Effective date<input class="input" name="effectiveOn" type="date"></label>
      <label class="wide">Details<textarea class="textarea" name="details" rows="3" maxlength="1000"></textarea></label>
      <label class="wide">Attach file (optional)<input class="input" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.csv,.docx,.zip"></label>
      <div class="wide review-actions"><button class="btn" type="submit">Send to payroll</button><span class="muted" role="status"></span></div>
    </form>
    <p class="document-note">Send changes before the 15th to include them in this month's payroll.</p>
    <div class="staff-sent"></div>
  </section>`;
  const form = root.querySelector("form"), status = form.querySelector('[role="status"]'), sent = root.querySelector(".staff-sent");

  async function list() {
    try {
      const rows = await apiFetch(API);
      sent.innerHTML = rows.length ? `<h3>Sent</h3><ul class="deadline-list">${rows.slice(0, 5).map(r =>
        `<li><span class="deadline-date">${esc(day(r.effectiveOn))}</span><span>${esc(r.type)} · ${esc(r.employee)}</span></li>`).join("")}</ul>` : "";
    } catch (error) {
      sent.innerHTML = `<p class="muted">${esc(error.message || "Could not load earlier changes.")}</p>`;
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const f = form.elements, button = form.querySelector('[type="submit"]'), file = f.file.files[0];
    const data = { type: f.type.value, employee: f.employee.value.trim(), effectiveOn: f.effectiveOn.value, details: f.details.value };
    if (!data.employee) { status.textContent = "Enter the employee's name."; return; }
    if (!data.effectiveOn) { status.textContent = "Choose the effective date."; return; }
    button.disabled = true;
    status.textContent = "Sending…";
    try {
      const blob = file ? await uploadPrivate(`bank-statements/${userId}/staff-`, file) : null;
      const saved = await apiFetch(API, { method: "POST", body: JSON.stringify({ ...data, fileName: file?.name, filePath: blob?.pathname }) });
      form.reset();
      status.textContent = saved.notified === false
        ? "Saved, but we couldn't email your payroll specialist. Please let them know."
        : "Sent to your payroll specialist.";
      // The attachment is also filed under Documents, which is where TeraKira opens it.
      if (blob) {
        try {
          await apiFetch("/api/finance?action=statements", { method: "POST", body: JSON.stringify({
            originalFilename: file.name, storageUrl: blob.url, storagePath: blob.pathname, fileSize: file.size,
            service: "Payroll", docType: "Staff changes", docDate: data.effectiveOn
          }) });
          await onFileSent();
        } catch (error) {
          status.textContent = `Change sent, but the file was not added to Documents: ${error.message}. Please upload it there.`;
        }
      }
      await list();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  return list();
}
