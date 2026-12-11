import { getAppUser, logout } from "./auth-guard.js";
import { getJWT } from "./auth.js";
import { apiFetch } from "./api.js";

const user = await getAppUser();
if (!user) throw new Error("Authentication required");
if (user.role !== "admin") {
  document.body.innerHTML = `
    <main style="max-width:560px;margin:12vh auto;padding:24px;font:16px system-ui;color:#e5f0ea">
      <h1>Access denied</h1><p>This page is available to administrator accounts only.</p>
      <a href="/dashboard.html" style="color:#1E884A">Return to dashboard</a>
    </main>`;
  throw new Error("Admin access required");
}

document.getElementById("logout-button").addEventListener("click", logout);
document.getElementById("mobile-logout")?.addEventListener("click", logout);

const overviewDate = document.getElementById("overview-date");
if (overviewDate) overviewDate.textContent = new Date().toLocaleDateString("en-MY", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function switchView(view) {
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view").forEach(s => s.classList.toggle("active", s.id === `view-${view}`));
}
document.querySelectorAll(".nav-item[data-view]").forEach(b => b.addEventListener("click", () => switchView(b.dataset.view)));
document.addEventListener("click", e => { const b = e.target.closest("[data-goto]"); if (b) switchView(b.dataset.goto); });

const list = document.getElementById("client-list");
const searchInput = document.getElementById("search-input");
const statusMessage = document.getElementById("status-message");
const refreshButton = document.getElementById("refresh-button");
let allStatements = [];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}
function formatDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}
function formatSize(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return "Size unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function parseStatus(statement) {
  const raw = String(statement.parse_status || "pending").toLowerCase();
  if (["completed", "complete", "success", "parsed", "succeeded"].includes(raw)) return { label: "Parsed", css: "done" };
  if (["failed", "error"].includes(raw)) return { label: "Failed", css: "pending" };
  return { label: raw === "pending" ? "Pending" : raw.replaceAll("_", " "), css: "pending" };
}

let deadlines = [];
let dlPage = 0;
const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
const addDaysISO = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmtDay = iso => new Date(`${iso}T00:00:00`).toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

function renderNextWeeks() {
  const t = todayISO(), end = addDaysISO(t, 14);
  const rows = deadlines.filter(d => d.type === "deadline" && !d.done_at && d.event_date >= t && d.event_date <= end);
  document.getElementById("deadlines-body").innerHTML = rows.length
    ? rows.map(d => `<tr><td>${escapeHtml(fmtDay(d.event_date))}</td><td>${escapeHtml(d.user_name || d.user_email || "")}</td><td>${escapeHtml(d.title)}</td></tr>`).join("")
    : '<tr><td colspan="3">No upcoming deadlines.</td></tr>';
}

function renderDeadlines() {
  const q = document.getElementById("dl-search").value.trim().toLowerCase();
  const client = document.getElementById("dl-client").value, service = document.getElementById("dl-service").value, show = document.getElementById("dl-show").value;
  const t = todayISO();
  const rows = deadlines.filter(d => d.type === "deadline").filter(d => {
    const overdue = !d.done_at && d.event_date < t;
    if (client && d.user_id !== client) return false;
    if (service && d.service !== service) return false;
    if (show === "open" && d.done_at) return false;
    if (show === "overdue" && !overdue) return false;
    if (show === "done" && !d.done_at) return false;
    return !q || `${d.title} ${d.user_name || ""} ${d.user_email || ""}`.toLowerCase().includes(q);
  });
  const size = Number(document.getElementById("dl-size").value), pages = Math.max(1, Math.ceil(rows.length / size));
  dlPage = Math.min(dlPage, pages - 1);
  const shown = rows.slice(dlPage * size, dlPage * size + size);
  document.getElementById("dl-page").textContent = rows.length
    ? `${dlPage * size + 1}–${dlPage * size + shown.length} of ${rows.length} · Page ${dlPage + 1} of ${pages}`
    : "0 results";
  document.getElementById("dl-prev").disabled = dlPage === 0;
  document.getElementById("dl-next").disabled = dlPage >= pages - 1;
  document.getElementById("dl-body").innerHTML = shown.length ? shown.map(d => {
    const status = d.done_at ? "Done" : d.event_date < t ? "Overdue" : "Upcoming";
    return `<tr><td>${escapeHtml(fmtDay(d.event_date))}</td><td><strong>${escapeHtml(d.title)}</strong></td><td>${escapeHtml(d.user_name || d.user_email || "")}</td><td>${escapeHtml(d.service || "")}</td><td>${status}</td><td><button class="button button-quiet" type="button" data-done="${escapeHtml(d.id)}" data-state="${d.done_at ? "0" : "1"}">${d.done_at ? "Undo" : "Mark done"}</button></td><td><button class="button button-quiet" type="button" data-del="${escapeHtml(d.id)}" ${d.series_id ? `data-series="1"` : ""}>Delete</button></td></tr>`;
  }).join("") : '<tr><td colspan="7">No deadlines match these filters.</td></tr>';
}

async function loadDeadlines() {
  deadlines = await apiFetch("/api/client?action=events");
  const services = [...new Set(deadlines.filter(d => d.type === "deadline" && d.service).map(d => d.service))];
  const sel = document.getElementById("dl-service"), cur = sel.value;
  sel.innerHTML = '<option value="">All services</option>' + services.map(v => `<option>${escapeHtml(v)}</option>`).join("");
  sel.value = cur;
  renderDeadlines();
  renderNextWeeks();
}

async function initDeadlines() {
  const clients = await apiFetch("/api/client?action=events&clients=1");
  const opts = clients.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name || c.email)}</option>`).join("");
  document.getElementById("dl-client").innerHTML = '<option value="">All clients</option>' + opts;
  document.getElementById("dl-f-client").innerHTML = opts;
  ["dl-search", "dl-client", "dl-service", "dl-show", "dl-size"].forEach(id => document.getElementById(id).addEventListener("input", () => { dlPage = 0; renderDeadlines(); }));
  document.getElementById("dl-prev").addEventListener("click", () => { dlPage--; renderDeadlines(); });
  document.getElementById("dl-next").addEventListener("click", () => { dlPage++; renderDeadlines(); });
  document.getElementById("dl-body").addEventListener("click", async e => {
    const done = e.target.closest("[data-done]"), del = e.target.closest("[data-del]");
    try {
      if (done) await apiFetch("/api/client?action=events", { method: "PATCH", body: JSON.stringify({ id: done.dataset.done, done: done.dataset.state === "1" }) });
      else if (del) {
        const future = del.dataset.series && confirm("Delete this and all later repeats? Cancel deletes only this one.");
        if (!confirm("Delete this deadline?")) return;
        await apiFetch(`/api/client?action=events&id=${encodeURIComponent(del.dataset.del)}${future ? "&scope=future" : ""}`, { method: "DELETE" });
      } else return;
      await loadDeadlines();
    } catch (err) { alert(err.message || "Action failed."); }
  });
  document.getElementById("dl-form").addEventListener("submit", async e => {
    e.preventDefault();
    const msg = document.getElementById("dl-message");
    try {
      await apiFetch("/api/client?action=events", { method: "POST", body: JSON.stringify({
        type: "deadline", userId: document.getElementById("dl-f-client").value, service: document.getElementById("dl-f-service").value,
        eventDate: document.getElementById("dl-f-date").value, repeat: document.getElementById("dl-f-repeat").value || null,
        title: document.getElementById("dl-f-title").value
      }) });
      e.target.reset(); msg.textContent = "Deadline added.";
      await loadDeadlines();
    } catch (err) { msg.textContent = err.message || "Could not add deadline."; }
  });
  await loadDeadlines();
}
initDeadlines().catch(err => { document.getElementById("dl-body").innerHTML = `<tr><td colspan="7">${escapeHtml(err.message || "Could not load deadlines.")}</td></tr>`; });

function renderOverview() {
  const groups = new Map();
  for (const s of allStatements) {
    if (s.doc_status !== "Received") continue;
    const key = String(s.user_id ?? s.user_email ?? "unknown");
    if (!groups.has(key)) groups.set(key, { name: s.user_name || s.user_email || "Unnamed client", count: 0, oldest: s.created_at });
    const g = groups.get(key);
    g.count++;
    if (new Date(s.created_at) < new Date(g.oldest)) g.oldest = s.created_at;
  }
  const pending = [...groups.values()].reduce((n, g) => n + g.count, 0);
  const badge = document.getElementById("badge-documents");
  badge.textContent = pending;
  badge.hidden = !pending;
  renderNextWeeks();
  document.getElementById("needs-action-body").innerHTML = groups.size
    ? [...groups.values()].map(g => `<tr><td><strong>${escapeHtml(g.name)}</strong></td><td>${g.count} file${g.count === 1 ? "" : "s"} waiting to be checked · oldest uploaded ${escapeHtml(formatDate(g.oldest))}</td><td>Bookkeeping</td><td>—</td><td><button class="button button-quiet" type="button" data-goto="clients">Open</button></td></tr>`).join("")
    : '<tr><td colspan="5">Nothing needs action.</td></tr>';
}

function render() {
  const query = searchInput.value.trim().toLowerCase();
  const filtered = allStatements.filter(statement => [
    statement.user_name, statement.user_email, statement.original_filename,
    statement.bank_code, statement.parse_status
  ].some(value => String(value ?? "").toLowerCase().includes(query)));

  const groups = new Map();
  for (const statement of filtered) {
    const key = String(statement.user_id ?? statement.user_email ?? "unknown");
    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        name: statement.user_name || "Unnamed client",
        email: statement.user_email || "No email available",
        documents: [],
        canSchedule: Boolean(statement.user_id)
      });
    }
    groups.get(key).canSchedule = groups.get(key).canSchedule && Boolean(statement.user_id);
    groups.get(key).documents.push(statement);
  }

  renderOverview();
  document.getElementById("result-summary").textContent = query
    ? `${filtered.length} matching document${filtered.length === 1 ? "" : "s"} across ${groups.size} client${groups.size === 1 ? "" : "s"}`
    : `${allStatements.length} document${allStatements.length === 1 ? "" : "s"} across ${groups.size} client${groups.size === 1 ? "" : "s"}`;

  if (!groups.size) {
    list.innerHTML = `<div class="empty-state">${allStatements.length ? "No clients or documents match your search." : "No client documents have been uploaded yet."}</div>`;
    return;
  }

  list.innerHTML = [...groups.values()].map((client, index) => `
    <details class="client-card" ${query || index === 0 ? "open" : ""}>
      <summary>
        <span class="client-info"><span class="client-name">${escapeHtml(client.name)}</span><span class="client-email">${escapeHtml(client.email)}</span></span>
        <span class="client-meta"><span class="doc-count">${client.documents.length} file${client.documents.length === 1 ? "" : "s"}</span><button class="button button-quiet view-profile" type="button" data-client-id="${escapeHtml(client.id)}">View profile</button><a class="button open-dashboard" href="/dashboard.html?client=${encodeURIComponent(client.id)}" ${client.canSchedule ? "" : "hidden"}>Open dashboard</a></span>
      </summary>
      <div class="document-list">
        ${client.documents.map(statement => {
          const status = parseStatus(statement);
          return `
            <article class="document-row">
              <div class="document-main">
                <span class="file-icon" aria-hidden="true">FILE</span>
                <div>
                  <span class="document-name">${escapeHtml(statement.original_filename || "Untitled document")}</span>
                  <div class="document-sub">
                    <span>${escapeHtml(statement.bank_code || "Bank statement")}</span>
                    <span>${escapeHtml(formatDate(statement.created_at))}</span>
                    <span>${escapeHtml(formatSize(statement.file_size))}</span>
                    <span class="status-pill ${status.css}">${escapeHtml(status.label)}</span>
                    ${statement.reconciliation_published ? '<span class="status-pill done">Published</span>' : ""}
                  </div>
                </div>
              </div>
              <div class="document-actions"><button class="button button-quiet view-file" type="button" data-id="${escapeHtml(statement.id)}">View document</button></div>
            </article>`;
        }).join("")}
      </div>
    </details>`).join("");

  list.querySelectorAll(".view-file").forEach(button => {
    button.addEventListener("click", () => openDocument(button.dataset.id, button));
  });
  list.querySelectorAll(".open-dashboard").forEach(a => a.addEventListener("click", event => event.stopPropagation()));
  list.querySelectorAll(".view-profile").forEach(button => {
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      window.location.href = `/profile.html?userId=${encodeURIComponent(button.dataset.clientId)}`;
      console.log("Client ID:", button.dataset.clientId);
    });
  });
}

async function openDocument(id, button) {
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "Opening…";
  // Open the tab synchronously, while the click still counts as a user gesture.
  const win = window.open("", "_blank");
  try {
    if (!win) throw new Error("Your browser blocked the document window. Allow pop-ups and try again.");
    win.opener = null;
    const token = await getJWT();
    if (!token) throw new Error("Your session has expired. Please sign in again.");
    const response = await fetch(`/api/client?action=onboarding-file&id=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || "Unable to open this document.");
    }
    const fileBlob = await response.blob();
    const fileUrl = URL.createObjectURL(fileBlob);
    win.location.href = fileUrl;
    setTimeout(() => URL.revokeObjectURL(fileUrl), 60_000);
  } catch (error) {
    if (win && !win.closed) win.close();
    statusMessage.textContent = error.message || "Unable to open this document.";
    statusMessage.classList.add("error");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

async function loadDocuments() {
  refreshButton.disabled = true;
  statusMessage.classList.remove("error");
  statusMessage.textContent = "Loading client documents…";
  try {
    const result = await apiFetch("/api/finance?action=statements");
    if (!Array.isArray(result)) throw new Error("Unexpected response from the documents API.");
    allStatements = result;
    statusMessage.textContent = "";
    render();
    renderDocs();
  } catch (error) {
    statusMessage.textContent = error.message || "Could not load client documents.";
    statusMessage.classList.add("error");
    list.innerHTML = `<div class="empty-state">Documents could not be loaded. Please refresh and try again.</div>`;
  } finally {
    refreshButton.disabled = false;
  }
}


// ---- Documents tab
const REASONS = ["Can't read the file (blurry, cut off or damaged)", "Missing information (e.g. no date or amount)", "Missing pages", "Wrong month or date", "Wrong document type", "Password protected", "Duplicate – we already have this file", "Other (see note)"];
const dc = { page: 0, editing: null };
const $d = id => document.getElementById(id);
const clientName = s => s.company_name || s.user_name || s.user_email || "Unnamed client";
const fmtIso = v => v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" }) : "—";
function dcFiltered() {
  const q = $d("dc-q").value.trim().toLowerCase(), show = $d("dc-show").value, client = $d("dc-client").value, svc = $d("dc-service").value, typ = $d("dc-type").value, st = $d("dc-status").value, from = $d("dc-from").value, to = $d("dc-to").value;
  const up = s => String(s.created_at).slice(0, 10);
  const list = allStatements.filter(s => (show === "all" || s.doc_status === "Received") && (!client || s.user_id === client) && (!svc || s.service === svc) && (!typ || s.doc_type === typ) && (!st || s.doc_status === st) && (!from || up(s) >= from) && (!to || up(s) <= to) && (!q || `${s.original_filename} ${clientName(s)} ${s.user_email || ""}`.toLowerCase().includes(q)));
  const by = { up_desc: (a, b) => b.created_at.localeCompare(a.created_at), up_asc: (a, b) => a.created_at.localeCompare(b.created_at), doc_desc: (a, b) => b.doc_date.localeCompare(a.doc_date), client: (a, b) => clientName(a).localeCompare(clientName(b)) }[$d("dc-sort").value];
  return list.sort(by);
}
function renderDocs() {
  const clients = new Map(allStatements.map(s => [s.user_id, clientName(s)])), cs = $d("dc-client"), cv = cs.value;
  cs.innerHTML = '<option value="">All clients</option>' + [...clients].sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => `<option value="${escapeHtml(id)}">${escapeHtml(n)}</option>`).join("");
  cs.value = clients.has(cv) ? cv : "";
  const ts = $d("dc-type"), tv = ts.value, types = [...new Set(allStatements.map(s => s.doc_type))].sort();
  ts.innerHTML = '<option value="">All types</option>' + types.map(t => `<option>${escapeHtml(t)}</option>`).join("");
  ts.value = types.includes(tv) ? tv : "";
  const list = dcFiltered(), size = 15, pages = Math.max(1, Math.ceil(list.length / size));
  dc.page = Math.min(dc.page, pages - 1);
  const shown = list.slice(dc.page * size, dc.page * size + size);
  $d("dc-count").textContent = list.length ? `${list.length} file${list.length === 1 ? "" : "s"}` : "0 results";
  $d("dc-body").innerHTML = shown.length ? shown.map(s => {
    const note = s.doc_status === "Rejected" ? [`Rejected: ${s.reject_reason}${s.reject_note ? ` – “${s.reject_note}”` : ""}`, "error"] : s.replaces_id ? ["Uploaded again · replaces rejected file", ""] : s.bank_nickname ? [`${s.bank_nickname} ···${s.bank_last4}`, ""] : null;
    const col = { Received: "#5A6475", Processed: "#17703C", Rejected: "#B91C1C" }[s.doc_status];
    return `<tr><td><strong>${escapeHtml(s.original_filename)}</strong>${note ? `<span class="dc-note ${note[1]}">${escapeHtml(note[0])}</span>` : ""}</td><td>${escapeHtml(clientName(s))}</td><td>${escapeHtml(s.service)}</td><td>${escapeHtml(fmtIso(s.doc_date))}</td><td>${escapeHtml(fmtIso(s.created_at))}</td><td style="color:${col};font-weight:700">${escapeHtml(s.doc_status)}</td><td><button class="button button-quiet" type="button" data-dc-status="${escapeHtml(s.id)}">Change status</button></td><td><button class="button button-quiet" type="button" data-dc-open="${escapeHtml(s.id)}">Download</button></td></tr>`;
  }).join("") : `<tr><td colspan="8">${allStatements.length ? "No files match these filters." : "No files uploaded yet."}</td></tr>`;
  $d("dc-page").textContent = `Page ${dc.page + 1} of ${pages}`;
  $d("dc-prev").disabled = dc.page === 0; $d("dc-next").disabled = dc.page >= pages - 1;
}
["dc-q", "dc-show", "dc-client", "dc-service", "dc-type", "dc-status", "dc-from", "dc-to", "dc-sort"].forEach(id => $d(id).addEventListener("input", () => { dc.page = 0; renderDocs(); }));
$d("dc-prev").addEventListener("click", () => { dc.page--; renderDocs(); });
$d("dc-next").addEventListener("click", () => { dc.page++; renderDocs(); });
$d("dc-d-reason").innerHTML = '<option value="">Choose a reason</option>' + REASONS.map(r => `<option>${escapeHtml(r)}</option>`).join("");
function syncDialog() {
  const rej = $d("dc-d-status").value === "Rejected", other = $d("dc-d-reason").value === REASONS[REASONS.length - 1];
  $d("dc-d-rej").hidden = !rej;
  $d("dc-d-notelabel").textContent = other ? "Note to client (required)" : "Note to client (optional)";
  $d("dc-d-save").disabled = rej && (!$d("dc-d-reason").value || (other && !$d("dc-d-note").value.trim()));
}
["dc-d-status", "dc-d-reason", "dc-d-note"].forEach(id => $d(id).addEventListener("input", syncDialog));
$d("dc-d-cancel").addEventListener("click", () => $d("dc-dialog").close());
$d("dc-body").addEventListener("click", async e => {
  const st = e.target.closest("[data-dc-status]"), op = e.target.closest("[data-dc-open]");
  if (st) {
    const s = allStatements.find(x => x.id === st.dataset.dcStatus); dc.editing = s;
    $d("dc-d-file").textContent = s.original_filename;
    $d("dc-d-meta").textContent = `${clientName(s)} · ${s.service} · ${s.doc_type} · ${fmtIso(s.doc_date)} · Now: ${s.doc_status}`;
    $d("dc-d-status").value = s.doc_status; $d("dc-d-reason").value = s.reject_reason || ""; $d("dc-d-note").value = s.reject_note || ""; $d("dc-d-msg").textContent = "";
    syncDialog(); $d("dc-dialog").showModal();
  } else if (op) {
    op.disabled = true;
    try {
      const token = await getJWT();
      const r = await fetch(`/api/client?action=onboarding-file&id=${encodeURIComponent(op.dataset.dcOpen)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Unable to open this file.");
      const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
      a.href = url; a.download = allStatements.find(x => x.id === op.dataset.dcOpen)?.original_filename || "document"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) { alert(err.message); } finally { op.disabled = false; }
  }
});
$d("dc-d-save").addEventListener("click", async () => {
  const status = $d("dc-d-status").value, rej = status === "Rejected";
  $d("dc-d-save").disabled = true;
  try {
    await apiFetch("/api/finance?action=statements", { method: "PATCH", body: JSON.stringify({ id: dc.editing.id, action: "status", status, reason: rej ? $d("dc-d-reason").value : null, note: rej ? $d("dc-d-note").value : null }) });
    $d("dc-dialog").close();
    await loadDocuments();
  } catch (err) { $d("dc-d-msg").textContent = err.message || "Could not save."; syncDialog(); }
});

searchInput.addEventListener("input", render);
refreshButton.addEventListener("click", async () => {
  await loadDocuments();
});
await loadDocuments();


// Shared Xero connection and client organisation management.
const xero = {
  badge: document.getElementById("xero-connection-badge"),
  connectionMessage: document.getElementById("xero-connection-message"),
  connect: document.getElementById("xero-connect"),
  refresh: document.getElementById("xero-refresh"),
  disconnect: document.getElementById("xero-disconnect"),
  orgCount: document.getElementById("xero-org-count"),
  orgList: document.getElementById("xero-org-list"),
  clientSearch: document.getElementById("xero-client-search"),
  clientList: document.getElementById("xero-client-list"),
  message: document.getElementById("xero-admin-message")
};
let xeroConnected = false;
let xeroTenants = [];
let xeroClients = [];

function xeroMessage(message, error = false) {
  xero.message.textContent = message;
  xero.message.classList.toggle("error", error);
}
function renderXeroOrganisations() {
  xero.orgCount.textContent = xeroConnected ? xeroTenants.length : "—";
  if (!xeroConnected) {
    xero.orgList.innerHTML = '<p class="empty-state">Connect TeraKira to Xero to retrieve accessible organisations.</p>';
    return;
  }
  if (!xeroTenants.length) {
    xero.orgList.innerHTML = '<p class="empty-state">No organisations are accessible through this Xero connection. Check the organisations selected during authorisation.</p>';
    return;
  }
  const assigned = new Set(xeroClients.map(client => client.tenant_id).filter(Boolean));
  xero.orgList.innerHTML = xeroTenants.map(tenant => {
    const client = xeroClients.find(item => item.tenant_id === tenant.tenantId);
    return `<div class="xero-org-row"><span><strong>${escapeHtml(tenant.tenantName)}</strong><small>${escapeHtml(tenant.tenantType || "Xero organisation")}</small></span><span class="xero-assignment ${client ? "assigned" : "available"}">${client ? `Assigned to ${escapeHtml(client.name || client.email)}` : "Available"}</span></div>`;
  }).join("");
}
function renderXeroClients() {
  const query = xero.clientSearch.value.trim().toLowerCase();
  const filtered = xeroClients.filter(client => `${client.name || ""} ${client.email || ""}`.toLowerCase().includes(query));
  if (!xeroConnected) {
    xero.clientList.innerHTML = '<p class="empty-state">Connect to Xero before assigning organisations to clients.</p>';
    return;
  }
  if (!filtered.length) {
    xero.clientList.innerHTML = `<p class="empty-state">${xeroClients.length ? "No clients match your search." : "No registered client accounts found."}</p>`;
    return;
  }
  const assignedTenantIds = new Set(xeroClients.map(client => client.tenant_id).filter(Boolean));
  xero.clientList.innerHTML = filtered.map(client => {
    const current = xeroTenants.find(tenant => tenant.tenantId === client.tenant_id);
    const hasMapping = Boolean(client.tenant_id);
    const currentName = current?.tenantName || client.tenant_name || "Organisation not currently accessible";
    const options = xeroTenants.filter(tenant => !assignedTenantIds.has(tenant.tenantId) || tenant.tenantId === client.tenant_id);
    return `<article class="xero-client-row">
      <div class="xero-client-info"><strong>${escapeHtml(client.name || "Unnamed client")}</strong><small>${escapeHtml(client.email || "No email")}</small><span class="xero-assignment ${hasMapping ? (current ? "assigned" : "unassigned") : "unassigned"}">${hasMapping ? `Assigned: ${escapeHtml(currentName)}${current ? "" : " (not accessible through the current Xero connection)"}` : "No organisation assigned"}</span></div>
      <div class="xero-client-controls"><select aria-label="Xero organisation for ${escapeHtml(client.name || client.email)}" data-xero-select="${escapeHtml(client.id)}"><option value="">Select an available organisation</option>${options.map(tenant => `<option value="${escapeHtml(tenant.tenantId)}" ${tenant.tenantId === client.tenant_id ? "selected" : ""}>${escapeHtml(tenant.tenantName)}</option>`).join("")}</select>
      <button class="button" type="button" data-xero-assign="${escapeHtml(client.id)}">${hasMapping ? "Update Assignment" : "Assign Organisation"}</button>
      ${hasMapping ? `<button class="button button-quiet" type="button" data-xero-remove="${escapeHtml(client.id)}">Remove Assignment</button>` : ""}</div>
    </article>`;
  }).join("");
  xero.clientList.querySelectorAll("[data-xero-assign]").forEach(button => button.addEventListener("click", async () => {
    const clientId = button.dataset.xeroAssign;
    const select = xero.clientList.querySelector(`[data-xero-select="${CSS.escape(clientId)}"]`);
    const tenantId = select?.value;
    if (!tenantId) return xeroMessage("Select an available Xero organisation first.", true);
    const tenant = xeroTenants.find(item => item.tenantId === tenantId);
    button.disabled = true;
    try {
      await apiFetch("/api/xero?action=mapping", { method: "POST", body: JSON.stringify({ clientId, tenantId, tenantName: tenant?.tenantName }) });
      xeroMessage("Xero organisation assigned successfully.");
      await loadXeroManagement(false);
    } catch (error) { xeroMessage(error.message || "Unable to assign organisation.", true); button.disabled = false; }
  }));
  xero.clientList.querySelectorAll("[data-xero-remove]").forEach(button => button.addEventListener("click", async () => {
    const clientId = button.dataset.xeroRemove;
    const client = xeroClients.find(item => item.id === clientId);
    if (!window.confirm(`Remove the Xero organisation assignment for ${client?.name || client?.email || "this client"}? The client account and Xero data will not be deleted.`)) return;
    button.disabled = true;
    try {
      await apiFetch("/api/xero?action=mapping", { method: "DELETE", body: JSON.stringify({ clientId }) });
      xeroMessage("Organisation assignment removed.");
      await loadXeroManagement(false);
    } catch (error) { xeroMessage(error.message || "Unable to remove assignment.", true); button.disabled = false; }
  }));
}
async function loadXeroManagement(showLoading = true) {
  if (showLoading) {
    xero.connectionMessage.textContent = "Checking shared connection…";
    xero.orgList.innerHTML = '<p class="empty-state">Loading organisations…</p>';
    xero.clientList.innerHTML = '<p class="empty-state">Loading clients…</p>';
  }
  try {
    const status = await apiFetch("/api/xero?action=status");
    xeroConnected = Boolean(status.connected);
    xero.badge.textContent = xeroConnected ? "Connected" : "Disconnected";
    xero.badge.classList.toggle("connected", xeroConnected);
    xero.badge.classList.toggle("disconnected", !xeroConnected);
    xero.connectionMessage.textContent = xeroConnected
      ? `Connected to Xero. Last updated ${formatDate(status.updatedAt)}.`
      : "TeraKira is not connected to Xero. An administrator must connect the shared account before organisations can be assigned.";
    xero.connect.disabled = xeroConnected;
    xero.refresh.disabled = !xeroConnected;
    xero.disconnect.disabled = !xeroConnected;
    if (xeroConnected) {
      const [tenants, clients] = await Promise.all([
        apiFetch("/api/xero?action=tenants"),
        apiFetch("/api/xero?action=users")
      ]);
      xeroTenants = Array.isArray(tenants) ? tenants : [];
      xeroClients = Array.isArray(clients) ? clients : [];
    } else {
      xeroTenants = [];
      xeroClients = await apiFetch("/api/xero?action=users");
    }
    renderXeroOrganisations();
    renderXeroClients();
    return true;
  } catch (error) {
    xero.connectionMessage.textContent = error.message || "Unable to check the Xero connection.";
    xero.orgList.innerHTML = '<p class="empty-state">Could not load Xero organisations. Please try again.</p>';
    xero.clientList.innerHTML = '<p class="empty-state">Could not load client mappings.</p>';
    xeroMessage(error.message || "Xero management could not be loaded.", true);
    return false;
  }
}
xero.connect.addEventListener("click", async () => {
  xero.connect.disabled = true;
  xero.connect.textContent = "Connecting…";
  try {
    const result = await apiFetch("/api/xero?action=connect", { method: "POST" });
    if (!result.authorizationUrl) throw new Error("Xero did not return an authorisation URL.");
    window.location.assign(result.authorizationUrl);
  } catch (error) {
    xeroMessage(error.message || "Unable to start Xero connection.", true);
    xero.connect.disabled = false;
    xero.connect.textContent = "Connect to Xero";
  }
});
xero.refresh.addEventListener("click", async () => {
  xero.refresh.disabled = true;
  xero.refresh.textContent = "Refreshing…";
  try {
    const refreshed = await loadXeroManagement(false);
    if (refreshed) xeroMessage("Organisations refreshed.");
  } finally { xero.refresh.textContent = "Refresh Organisations"; xero.refresh.disabled = !xeroConnected; }
});
xero.disconnect.addEventListener("click", async () => {
  if (!window.confirm("Disconnect the shared TeraKira Xero connection? Existing client organisation mappings will be kept, but clients cannot retrieve Xero data until reconnected.")) return;
  xero.disconnect.disabled = true;
  try {
    await apiFetch("/api/xero?action=disconnect", { method: "POST" });
    xeroMessage("Xero disconnected. Existing client mappings have been retained.");
    await loadXeroManagement(false);
  } catch (error) { xeroMessage(error.message || "Unable to disconnect Xero.", true); xero.disconnect.disabled = false; }
});
xero.clientSearch.addEventListener("input", renderXeroClients);
const xeroCallback = new URLSearchParams(window.location.search).get("xero");
if (xeroCallback) {
  const messages = { connected: "TeraKira has successfully connected to Xero.", denied: "Xero authorisation was cancelled.", error: "Xero connection failed. Check the server logs and Xero configuration." };
  xeroMessage(messages[xeroCallback] || "Xero authorisation returned.", xeroCallback !== "connected");
  history.replaceState({}, "", window.location.pathname);
}
await loadXeroManagement();
