// The profile form. Used inside the client portal and on profile.html (admin).
import { getJWT } from "./auth.js";
import { apiFetch } from "./api.js";

// Set by initProfile.
let userId, profileUrl, root, message, sections, onProfile, onSaved;

const TEMPLATE = `<p id="profile-message" class="message" role="status"></p>
<div id="profile-skeleton"><div class="loader" role="status" aria-label="Loading"><i></i><i></i><i></i></div></div>
<div id="profile-content" hidden>
  <div id="sections"></div>
  <details class="profile-card" id="onboarding-card">
    <summary><h2>Onboarding answers and files</h2><span id="completion-badge" class="status-badge"></span></summary>
    <h3>Answers</h3>
    <div id="answers-grid" class="detail-grid"></div>
    <h3>Preferences and signature</h3>
    <div id="start-grid" class="detail-grid"></div>
    <h3>Checklist <span id="item-count" class="muted"></span></h3>
    <div id="items-list"></div>
  </details>
</div>`;

const ENTITY_TYPES = ["Sole proprietorship", "Partnership", "Sdn Bhd", "LLP"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const OWNER_ROLES = ["Director and shareholder", "Director", "Shareholder"];

let profile;
let xeroOptions = null; // Organisations an admin can assign; null when Xero is unavailable.

const ITEM_LABELS = {
  c_name: "Company name and entity type", c_ssm: "SSM registration number", c_tin: "Income tax number (LHDN TIN)",
  c_addr: "Registered address and contact", c_fye: "Financial year end", c_hold: "Directors and shareholders",
  d_ssm: "SSM incorporation documents", d_tax: "Last year's tax return", d_fs: "Last year's financial statements",
  d_bank: "Bank statements", d_pay: "Payroll records", d_loan: "Hire purchase and loan agreements",
  d_asset: "List of business assets", d_sst: "SST registration details", a_soft: "Accounting software login",
  a_inv: "Invoice template", a_bank: "Read-only bank feed", a_pay: "Payroll system access",
  a_prior: "Company secretary or previous accountant", s_letter: "Signed engagement letter",
  s_dep: "Initial payment", s_comms: "How we keep in touch"
};
const STATUS_LABELS = { todo: "Needed", later: "Send later", done: "Received", na: "Not needed", team: "Terakira is preparing this", review: "Needs review" };
const ANSWER_LABELS = { new_business: "New business", bank_age: "Bank account history", payroll: "Has payroll", loans: "Has loans", sst: "Registered for SST" };

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
}
const shortDate = v => v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

// ---- Form building blocks ----
function options(list, selected, placeholder) {
  const all = selected && !list.some(o => (o.value ?? o) === selected) ? [...list, selected] : list;
  return `${placeholder ? `<option value="">${escapeHtml(placeholder)}</option>` : ""}${all.map(o => {
    const value = o.value ?? o;
    return `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(o.label ?? o)}</option>`;
  }).join("")}`;
}
function field(name, label, value, { type = "text", hint = "", list, placeholder = "", wide = false, attrs = "" } = {}) {
  const control = list
    ? `<select class="select" name="${name}" ${attrs}>${options(list, value, placeholder || "Choose one")}</select>`
    : type === "textarea"
      ? `<textarea class="textarea" name="${name}" rows="2" ${attrs}>${escapeHtml(value)}</textarea>`
      : `<input class="input" name="${name}" type="${type}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" ${attrs}>`;
  return `<label class="field${wide ? " wide" : ""}"><span>${escapeHtml(label)}</span>${control}${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</label>`;
}
function card(section, title, body, { note = "", save = true } = {}) {
  const updated = profile.updated[section];
  const inner = `<h2>${escapeHtml(title)}</h2>${note ? `<p class="muted">${escapeHtml(note)}</p>` : ""}${body}`;
  if (!save) return `<section class="profile-card" data-card="${section}">${inner}</section>`;
  return `<section class="profile-card" data-card="${section}"><form data-section="${section}" novalidate>${inner}
    <div class="save-row"><button class="btn" type="submit">Save</button>
    <span class="save-message muted" role="status">${updated ? `Last updated ${escapeHtml(shortDate(updated))}` : ""}</span></div></form></section>`;
}
const cell = (label, content) => `<td data-label="${escapeHtml(label)}">${content}</td>`;
const input = (name, label, value, attrs = "") => `<input class="input" name="${name}" aria-label="${escapeHtml(label)}" value="${escapeHtml(value)}" ${attrs}>`;
const removeButton = '<button class="btn" data-variant="destructive" type="button" data-remove-row>Remove</button>';
const table = (heads, rows, id = "") => `<table class="table grid-table"><thead><tr>${heads.map(h => `<th scope="col">${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody ${id ? `id="${id}"` : ""}>${rows}</tbody></table>`;

const ownerRow = (o = {}) => `<tr data-row>
  ${cell("Name", input("name", "Name", o.name))}
  ${cell("Role", `<select class="select" name="role" aria-label="Role">${options(OWNER_ROLES, o.role || "", "Choose one")}</select>`)}
  ${cell("IC / passport no.", input("idNumber", "IC or passport number", o.idNumber))}
  ${cell("Shares %", input("sharesPct", "Shares percent", o.sharesPct, 'inputmode="decimal"'))}
  ${cell("Appointed", input("appointedOn", "Appointed date", o.appointedOn, 'type="date"'))}
  ${cell("", removeButton)}</tr>`;
const bankRow = (a = {}) => `<tr data-row data-id="${escapeHtml(a.id || "")}">
  ${cell("Bank", input("bankName", "Bank", a.bankName, 'maxlength="60"'))}
  ${cell("Account name", input("accountName", "Account name", a.accountName, 'maxlength="100"'))}
  ${cell("Account no. (last 4)", input("accountNo", "Last 4 digits of the account number", a.accountNo, 'inputmode="numeric" maxlength="4" placeholder="1234"'))}
  ${cell("Used for", input("usedFor", "Used for", a.usedFor, 'maxlength="60" placeholder="Current account"'))}
  ${cell("", removeButton)}</tr>`;

// ---- Sections ----
const RENDER = {
  services() {
    const admin = profile.viewer.isAdmin;
    if (!admin) {
      const active = profile.services.filter(s => s.active);
      return card("services", "Services", active.length
        ? table(["Service", "Plan", "Status"], active.map(s => `<tr>${cell("Service", escapeHtml(s.service))}${cell("Plan", escapeHtml(s.plan))}${cell("Status", '<span class="status-badge done">Active</span>')}</tr>`).join(""))
        : '<p class="muted">No active services yet.</p>', { save: false });
    }
    const { team, xero } = profile;
    const xeroField = xeroOptions
      ? field("tenantId", "Xero organisation", xero.tenantId, { list: xeroOptions, placeholder: "Not linked" })
      : `<div class="field"><span>Xero organisation</span><strong>${escapeHtml(xero.tenantName || "Not linked")}</strong><small>Connect Xero in the admin page to change this.</small></div>`;
    const rows = profile.services.map(s => `<tr data-row data-service="${s.service}">
      ${cell("Service", `<label class="check"><input type="checkbox" name="active" ${s.active ? "checked" : ""}> ${s.service}</label>`)}
      ${cell("Plan", `<select class="select" name="plan" aria-label="${s.service} plan">${options(["Monthly", "Yearly"], s.plan)}</select>`)}
      ${cell("Fee (RM)", input("fee", `${s.service} fee in ringgit`, s.fee, 'inputmode="decimal"'))}</tr>`).join("");
    return card("services", "Services and team", `<div class="fields">
      ${field("assignedTo", "Assigned to", team.assignedTo, { list: profile.staff.map(s => ({ value: s.id, label: s.name })), placeholder: "Nobody yet" })}
      ${xeroField}
      ${field("clientSince", "Client since", team.clientSince, { type: "date" })}
    </div>${table(["Service", "Plan", "Fee (RM)"], rows)}`, { note: "Only TeraKira sees this section." });
  },
  company() {
    const c = profile.company;
    return card("company", "Company", `<div class="fields">
      ${field("legalName", "Legal name", c.legalName, { hint: "As on your SSM certificate" })}
      ${field("entityType", "Entity type", c.entityType, { list: ENTITY_TYPES })}
      ${field("ssmNo", "SSM registration no.", c.ssmNo, { hint: "New format, 12 digits" })}
      ${field("oldSsmNo", "Old SSM no.", c.oldSsmNo)}
      ${field("incorporatedOn", "Date of incorporation", c.incorporatedOn, { type: "date" })}
      ${field("financialYearEnd", "Financial year end", c.financialYearEnd, { list: MONTHS, placeholder: "Choose a month" })}
      ${field("businessNature", "Nature of business", c.businessNature)}
      ${field("msicCode", "MSIC code", c.msicCode, { hint: "5-digit industry code", attrs: 'inputmode="numeric" maxlength="5"' })}
      ${field("paidUpCapital", "Paid-up capital (RM)", c.paidUpCapital, { attrs: 'inputmode="decimal"' })}
    </div>`);
  },
  tax() {
    const t = profile.tax;
    return card("tax", "Tax and statutory numbers", `<div class="fields">
      ${field("tin", "Income tax no. (TIN)", t.tin, { hint: "Companies start with C" })}
      ${field("employerNo", "Employer no. (E)", t.employerNo)}
      ${field("epfNo", "EPF employer no.", t.epfNo)}
      ${field("socsoNo", "SOCSO employer no.", t.socsoNo)}
      ${field("sstNo", "SST registration no.", t.sstNo, { hint: "Leave empty if not registered" })}
      ${field("einvoiceStart", "e-Invoice start date", t.einvoiceStart, { type: "date", hint: "If e-Invoicing applies" })}
    </div>`);
  },
  contact() {
    const c = profile.contact;
    return card("contact", "Addresses and contact", `<div class="fields">
      ${field("registeredAddress", "Registered address", c.registeredAddress, { type: "textarea", wide: true })}
      ${field("businessAddress", "Business address", c.businessAddress, { type: "textarea", wide: true })}
      ${field("officePhone", "Office phone", c.officePhone, { type: "tel" })}
      ${field("companyEmail", "Company email", c.companyEmail, { type: "email" })}
      ${field("website", "Website", c.website, { type: "url" })}
    </div>`);
  },
  owners() {
    const rows = profile.owners.length ? profile.owners : [{}];
    return card("owners", "Directors and shareholders", `${table(["Name", "Role", "IC / passport no.", "Shares %", "Appointed", ""], rows.map(ownerRow).join(""), "owner-rows")}
      <div class="add-row"><button class="btn" data-variant="outline" type="button" data-add="owner">Add person</button><span id="shares-total" class="muted"></span></div>`);
  },
  banks() {
    return card("banks", "Bank accounts", `${table(["Bank", "Account name", "Account no. (last 4)", "Used for", ""], profile.banks.map(bankRow).join(""), "bank-rows")}
      <div class="add-row"><button class="btn" data-variant="outline" type="button" data-add="bank">Add bank account</button></div>`,
      { note: "Used to label bank statements uploaded in Documents. Removing an account keeps the files." });
  },
  login() {
    return card("login", "Your login details", `<div class="fields">
      ${field("name", "Name", profile.user.name)}
      <div class="field"><span>Email</span><strong>${escapeHtml(profile.user.email)}</strong><small>Contact TeraKira to change it.</small></div>
      ${field("phone", "Phone", profile.login.phone, { type: "tel" })}
    </div>`);
  },
  reminders() {
    const when = ["15 days before", "7 days before", "1 day before", "Due date, still pending", "7 days overdue", "15 days overdue"];
    return card("reminders", "Reminders", `<ul class="plain-list">${when.map(w => `<li><span>${w}</span><span class="muted">Email</span></li>`).join("")}</ul>`,
      { note: "We email you before every deadline and again if it is still pending.", save: false });
  },
  xero() {
    const name = profile.xero.tenantName;
    return card("xero", "Xero", `<p>${name ? `Connected to <strong>${escapeHtml(name)}</strong>` : "Not connected yet."}</p><p class="muted">Managed by TeraKira. Contact us to change it.</p>`, { save: false });
  },
  history() {
    const rows = profile.history.map(h => `<tr>${cell("Date", escapeHtml(shortDate(h.date)))}${cell("Changed by", escapeHtml(h.changedBy))}${cell("What changed", escapeHtml(h.summary))}</tr>`).join("");
    return card("history", "Change history", rows ? table(["Date", "Changed by", "What changed"], rows) : '<p class="muted">No changes yet.</p>',
      { note: "Every change by the client or your team.", save: false });
  }
};

function sectionList() {
  const company = ["company", "tax", "contact", "owners", "banks"];
  if (profile.viewer.isAdmin) return ["services", ...company, ...(profile.viewer.isSelf ? ["login"] : []), "history"];
  return [...company, "login", "services", "reminders", "xero"];
}

function replaceCard(name) {
  const old = sections.querySelector(`[data-card="${name}"]`);
  if (!old) return;
  old.outerHTML = RENDER[name]();
  if (name === "owners") updateShares();
}

function updateShares() {
  const el = document.getElementById("shares-total");
  if (!el) return;
  const total = [...document.querySelectorAll('#owner-rows [name="sharesPct"]')].reduce((a, i) => a + (parseFloat(i.value) || 0), 0);
  const rounded = Math.round(total * 100) / 100;
  el.textContent = `Shares total ${rounded}%${rounded === 100 ? "" : " (should be 100%)"}`;
}

// ---- Saving ----
function readRows(form) {
  return [...form.querySelectorAll("[data-row]")].map(row => {
    const out = {};
    if (row.dataset.id) out.id = row.dataset.id;
    if (row.dataset.service) out.service = row.dataset.service;
    row.querySelectorAll("[name]").forEach(el => { out[el.name] = el.type === "checkbox" ? el.checked : el.value; });
    return out;
  });
}
function readForm(section, form) {
  if (section === "owners") return { owners: readRows(form) };
  // A new row left completely empty is ignored.
  if (section === "banks") return { accounts: readRows(form).filter(a => a.id || a.bankName || a.accountName || a.accountNo || a.usedFor) };
  if (section === "services") {
    return { assignedTo: form.elements.assignedTo.value, clientSince: form.elements.clientSince.value, services: readRows(form) };
  }
  return Object.fromEntries(new FormData(form));
}

async function saveXero(tenantId) {
  if (tenantId === profile.xero.tenantId) return;
  if (!tenantId) {
    await apiFetch("/api/xero?action=mapping", { method: "DELETE", body: JSON.stringify({ clientId: userId }) });
  } else {
    const tenantName = xeroOptions.find(o => o.value === tenantId)?.label;
    await apiFetch("/api/xero?action=mapping", { method: "POST", body: JSON.stringify({ clientId: userId, tenantId, tenantName }) });
  }
}

function listen() {
  sections.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target;
    const section = form.dataset.section;
    const button = form.querySelector('[type="submit"]');
    const status = form.querySelector(".save-message");
    button.disabled = true;
    status.className = "save-message muted";
    status.textContent = "Saving…";
    try {
      const data = readForm(section, form);
      if (section === "services" && form.elements.tenantId) await saveXero(form.elements.tenantId.value);
      profile = await apiFetch(profileUrl, { method: "PUT", body: JSON.stringify({ section, data }) });
      // Redraw only this card and the history, so unsaved typing elsewhere is kept.
      replaceCard(section);
      replaceCard("history");
      onProfile?.(profile);
      onSaved?.(section);
      const saved = sections.querySelector(`[data-card="${section}"] .save-message`);
      saved.textContent = "Saved.";
      saved.className = "save-message success";
    } catch (error) {
      status.textContent = error.message || "Unable to save.";
      status.className = "save-message error";
      button.disabled = false;
    }
  });

  sections.addEventListener("click", event => {
    const add = event.target.closest("[data-add]");
    if (add) {
      const owner = add.dataset.add === "owner";
      document.getElementById(owner ? "owner-rows" : "bank-rows").insertAdjacentHTML("beforeend", owner ? ownerRow() : bankRow());
      return;
    }
    const remove = event.target.closest("[data-remove-row]");
    if (remove) {
      const form = remove.closest("form");
      remove.closest("[data-row]").remove();
      form.querySelector(".save-message").textContent = "Removed. Press Save to keep this change.";
      updateShares();
    }
  });
  sections.addEventListener("input", event => { if (event.target.name === "sharesPct") updateShares(); });
}

async function openFile(itemId, button) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = "Opening…";
  // Open the tab synchronously, while the click still counts as a user gesture.
  const win = window.open("", "_blank");
  try {
    if (!win) throw new Error("Pop-up blocked. Allow pop-ups and try again.");
    win.opener = null;
    const token = await getJWT();
    if (!token) throw new Error("Your session has expired. Please sign in again.");
    const response = await fetch(`/api/client?action=onboarding-file&userId=${encodeURIComponent(userId)}&itemId=${encodeURIComponent(itemId)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || "Unable to open this file.");
    }
    const url = URL.createObjectURL(await response.blob());
    win.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    if (win && !win.closed) win.close();
    message.textContent = error.message || "Unable to open this file.";
    message.classList.add("error");
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function detailsGrid(id, entries) {
  document.getElementById(id).innerHTML = entries.map(([label, val]) => {
    const shown = val === null || val === undefined || val === "" ? "—" : typeof val === "boolean" ? (val ? "Yes" : "No") : String(val);
    return `<div class="detail"><span class="field-label">${escapeHtml(label)}</span><strong>${escapeHtml(shown)}</strong></div>`;
  }).join("");
}

async function loadOnboarding() {
  const data = await apiFetch(`/api/account?action=admin-profile&userId=${encodeURIComponent(userId)}`);
  const co = data.onboarding || {};
  const badge = document.getElementById("completion-badge");
  badge.textContent = co.completed_at ? "Completed" : "In progress";
  badge.classList.toggle("done", !!co.completed_at);
  detailsGrid("answers-grid", Object.entries(ANSWER_LABELS).map(([key, label]) => [label, co[key]]));
  detailsGrid("start-grid", [["Contact person", co.contact_name], ["Communication preference", co.communication_preference], ["Signature name", co.signature_name], ["Signed on", shortDate(co.signed_at)], ["Deposit status", co.deposit_status]]);

  const items = document.getElementById("items-list");
  document.getElementById("item-count").textContent = `(${data.items.length})`;
  items.innerHTML = data.items.length ? data.items.map(item => {
    const status = String(item.status || "todo").toLowerCase();
    const meta = [item.note, item.file_name && `File: ${item.file_name}`, item.updated_at && `Updated: ${shortDate(item.updated_at)}`].filter(Boolean).join("\n");
    return `<article class="item-row"><div><div class="item-title">${escapeHtml(ITEM_LABELS[item.item_id] || item.item_id)}</div><div class="item-meta">${escapeHtml(meta)}</div></div><div><span class="status-badge ${status === "done" ? "done" : ""}">${escapeHtml(STATUS_LABELS[status] || status.replaceAll("_", " "))}</span>${item.has_file ? `<p><button class="btn" data-variant="outline" data-item-id="${escapeHtml(item.item_id)}" type="button">View file</button></p>` : ""}</div></article>`;
  }).join("") : `<p class="muted">No onboarding items recorded.</p>`;
  items.querySelectorAll("[data-item-id]").forEach(button => button.addEventListener("click", () => openFile(button.dataset.itemId, button)));
}

async function loadXeroOptions() {
  const [tenants, clients] = await Promise.all([apiFetch("/api/xero?action=tenants"), apiFetch("/api/xero?action=users")]);
  const taken = new Set(clients.filter(c => c.id !== userId).map(c => c.tenant_id).filter(Boolean));
  return tenants.filter(t => !taken.has(t.tenantId)).map(t => ({ value: t.tenantId, label: t.tenantName }));
}

export async function initProfile(options) {
  ({ root, userId, onProfile, onSaved } = options);
  profileUrl = `/api/account?action=profile&userId=${encodeURIComponent(userId)}`;
  root.innerHTML = TEMPLATE;
  message = root.querySelector("#profile-message");
  sections = root.querySelector("#sections");
  listen();
  try {
    profile = await apiFetch(profileUrl);
    if (profile.viewer.isAdmin) xeroOptions = await loadXeroOptions().catch(() => null);
    onProfile?.(profile);
    sections.innerHTML = sectionList().map(name => RENDER[name]()).join("");
    updateShares();
    root.querySelector("#profile-content").hidden = false;
    loadOnboarding().catch(() => { root.querySelector("#onboarding-card").hidden = true; });
    return true;
  } catch (error) {
    message.textContent = error.message || "Unable to load the profile.";
    message.classList.add("error");
    return false;
  } finally {
    root.querySelector("#profile-skeleton")?.remove();
  }
}
