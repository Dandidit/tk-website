import { apiFetch } from "./api.js";
import { esc, day, openFile, uploadPrivate } from "./ui.js";

const $ = id => document.getElementById(id);
const API = "/api/client?action=reviews";
let reviews = [];
let replacing = null; // The rejected review that the next send is a new version of.

function render() {
  const q = $("rv-q").value.trim().toLowerCase(), status = $("rv-status").value, service = $("rv-service").value;
  const rows = reviews.filter(r => (!status || r.status === status) && (!service || r.service === service) &&
    (!q || `${r.fileName} ${r.client}`.toLowerCase().includes(q)));
  const needsFix = reviews.filter(r => r.status === "Rejected" && !r.replaced).length;
  $("badge-reviews").textContent = needsFix;
  $("badge-reviews").hidden = !needsFix;
  const cell = (label, html) => `<td data-label="${label}">${html}</td>`;
  $("rv-body").innerHTML = rows.length ? rows.map(r => {
    const when = r.status === "Waiting" ? (r.dueOn ? `Due ${day(r.dueOn)}` : "No due date") : `${r.status} ${day(r.answeredAt)}`;
    const action = r.status === "Waiting" ? `<button class="btn" data-variant="outline" type="button" data-remind="${r.id}">Remind</button>`
      : r.status === "Rejected" && !r.replaced ? `<button class="btn" data-variant="outline" type="button" data-new="${r.id}">Send new version</button>` : "";
    return `<tr>
      ${cell("Document", `<strong>${esc(r.fileName)}</strong>${r.comment ? `<span class="dc-note error">Client: “${esc(r.comment)}”</span>` : ""}`)}
      ${cell("Client", esc(r.client))}${cell("Service", esc(r.service))}${cell("Sent", day(r.sentAt))}${cell("Due / answered", when)}
      ${cell("Status", `<span class="state state-${r.status.toLowerCase()}">${r.status}</span>`)}
      ${cell("", `<button class="btn" data-variant="outline" type="button" data-view-file="${r.id}">View</button> ${action}`)}
    </tr>`;
  }).join("") : `<tr><td colspan="7">${reviews.length ? "Nothing matches these filters." : "Nothing sent yet."}</td></tr>`;
}

async function load() {
  try {
    reviews = await apiFetch(API);
    render();
  } catch (error) {
    $("rv-body").innerHTML = `<tr><td colspan="7">${esc(error.message || "Could not load reviews.")}</td></tr>`;
  }
}

export function initReviews(clients) {
  $("rv-f-client").innerHTML = '<option value="">Choose a client</option>' + clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  ["rv-q", "rv-status", "rv-service"].forEach(id => $(id).addEventListener("input", render));

  $("rv-form").addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.target.querySelector('[type="submit"]'), message = $("rv-message");
    const userId = $("rv-f-client").value, file = $("rv-f-file").files[0];
    if (!userId || !file) { message.textContent = "Choose a client and a file."; return; }
    button.disabled = true;
    message.textContent = "Uploading…";
    try {
      const blob = await uploadPrivate(`reviews/${userId}/`, file);
      const result = await apiFetch(API, { method: "POST", body: JSON.stringify({
        userId, service: $("rv-f-service").value, dueOn: $("rv-f-due").value, message: $("rv-f-message").value,
        fileName: file.name, storagePath: blob.pathname, replacesId: replacing
      }) });
      event.target.reset();
      replacing = null;
      message.textContent = result.emailed ? "Sent. The client has been emailed." : "Sent. The email could not be delivered, so let the client know.";
      await load();
    } catch (error) {
      message.textContent = error.message || "Could not send.";
    } finally {
      button.disabled = false;
    }
  });

  $("rv-body").addEventListener("click", async event => {
    const view = event.target.closest("[data-view-file]"), remind = event.target.closest("[data-remind]"), again = event.target.closest("[data-new]");
    if (view) return openFile(`${API}&id=${view.dataset.viewFile}`, view);
    if (remind) {
      remind.disabled = true;
      try {
        await apiFetch(API, { method: "POST", body: JSON.stringify({ remind: remind.dataset.remind }) });
        remind.textContent = "Reminder sent";
      } catch (error) { alert(error.message); remind.disabled = false; }
    }
    if (again) {
      const old = reviews.find(r => r.id === again.dataset.new);
      replacing = old.id;
      $("rv-f-client").value = old.userId;
      $("rv-f-service").value = old.service;
      $("rv-message").textContent = `Choose the new version of ${old.fileName}, then send.`;
      $("rv-form").scrollIntoView({ behavior: "smooth" });
    }
  });
  return load();
}
