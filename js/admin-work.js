import { apiFetch } from "./api.js";
import { esc, openFile, uploadPrivate } from "./ui.js";
import { API, monthName, soFarText, FUNDS } from "./work-common.js";

const $ = id => document.getElementById(id);
const STATUSES = {
  books: ["Not started", "Waiting for client", "In progress", "Done"],
  filing: ["Not started", "Waiting for client", "In progress", "Filed", "Paid"],
  payroll: ["Preparing", "Waiting for client approval", "Approved", "Paid"]
};
let rows = [];
let userId = "";

const input = (name, label, value, attrs = "") => `<label>${label}<input class="input" name="${name}" value="${esc(value)}" ${attrs}></label>`;
const select = (name, label, value, list) => `<label>${label}<select class="select" name="${name}">${list.map(o => `<option ${o === value ? "selected" : ""}>${o}</option>`).join("")}</select></label>`;

function fields(kind, r) {
  const d = r.details || {};
  const month = input("month", "Month", r.month, `type="month" required ${r.id ? "readonly" : ""}`);
  if (kind === "books") return `${month}${select("status", "Status", r.status, STATUSES.books)}${input("note", "Note the client sees", r.note, 'maxlength="500"')}
    <label>Management report (sends it for review)<input class="input" name="report" type="file"></label>`;
  if (kind === "filing") return `${input("title", "Filing or payment", r.title, 'required placeholder="e.g. SST-02 return"')}${input("periodLabel", "Period", d.periodLabel, 'placeholder="e.g. Sep–Oct 2026"')}
    ${input("dueOn", "Due (shows in client's calendar)", r.dueOn, 'type="date"')}${select("status", "Status", r.status, STATUSES.filing)}<label>Attach file<input class="input" name="file" type="file"></label>`;
  if (kind === "payroll") return `${month}${input("staff", "Staff", d.staff, 'inputmode="numeric"')}${input("netPay", "Net pay (RM)", d.netPay, 'inputmode="decimal"')}
    ${select("status", "Status", r.status, STATUSES.payroll)}<label>Attach file<input class="input" name="file" type="file"></label>`;
  return `${month}${FUNDS.map(([key, label]) => select(key, label, d[key] || "Due", ["Due", "Paid"])).join("")}${input("paidOn", "Paid on", d.paidOn, 'type="date"')}`;
}

function form(kind, r = {}) {
  return `<form class="work-row" data-kind="${kind}" data-id="${r.id || ""}">
    ${r.soFar ? `<p class="dc-note">${esc(monthName(r.month))} so far: ${esc(soFarText(r.soFar).join(" · "))}</p>` : ""}
    <div class="filter-row">${fields(kind, r)}</div>
    ${r.files?.length ? `<p>${r.files.map((name, n) => `<button class="btn" data-variant="outline" type="button" data-file="${r.id}" data-n="${n}">${esc(name)}</button>`).join(" ")}</p>` : ""}
    <div><button class="btn" type="submit">Save</button>
    <button class="btn" data-variant="outline" type="button" data-delete>${r.id ? "Delete" : "Cancel"}</button>
    <span class="muted" role="status"></span></div></form>`;
}

function render() {
  for (const kind of ["books", "filing", "payroll", "statutory"]) {
    const own = rows.filter(r => r.kind === kind);
    $(`wk-${kind}`).innerHTML = own.length ? own.map(r => form(kind, r)).join("") : '<p class="muted" data-empty>Nothing added yet.</p>';
  }
}

async function load() {
  userId = $("wk-client").value;
  $("wk-sections").hidden = !userId;
  if (!userId) return;
  const asked = userId;
  try {
    const result = await apiFetch(`${API}&userId=${encodeURIComponent(asked)}`);
    if (asked !== userId) return;
    rows = result;
    $("wk-profile").href = `/profile.html?userId=${encodeURIComponent(asked)}`;
    $("wk-message").textContent = "";
    render();
  } catch (error) {
    $("wk-sections").hidden = true;
    $("wk-message").textContent = error.message || "Could not load this client's work.";
  }
}

export function initWork(clients) {
  $("wk-client").innerHTML = '<option value="">Choose a client</option>' + clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  $("wk-client").addEventListener("change", load);
  const root = $("wk-sections");

  root.addEventListener("click", async event => {
    const add = event.target.closest("[data-add-work]"), file = event.target.closest("[data-file]"), del = event.target.closest("[data-delete]");
    if (add) {
      const list = $(`wk-${add.dataset.addWork}`);
      list.querySelector("[data-empty]")?.remove();
      list.insertAdjacentHTML("afterbegin", form(add.dataset.addWork));
    }
    if (file) openFile(`${API}&id=${file.dataset.file}&n=${file.dataset.n}`, file);
    if (del) {
      const row = del.closest("form");
      if (!row.dataset.id) return row.remove();
      if (!confirm("Delete this row? The client will no longer see it.")) return;
      try {
        await apiFetch(`${API}&id=${row.dataset.id}`, { method: "DELETE" });
        rows = rows.filter(r => r.id !== row.dataset.id);
        row.remove();
      } catch (error) { alert(error.message); }
    }
  });

  root.addEventListener("submit", async event => {
    event.preventDefault();
    const row = event.target, button = row.querySelector('[type="submit"]'), status = row.querySelector('[role="status"]');
    const target = userId;
    button.disabled = true;
    status.textContent = "Saving…";
    try {
      const values = new FormData(row);
      const report = values.get("report"), file = values.get("file");
      values.delete("report");
      values.delete("file");
      const body = { ...Object.fromEntries(values), userId: target, kind: row.dataset.kind, id: row.dataset.id || undefined };
      for (const [key, chosen] of [["report", report], ["addFile", file]]) {
        if (chosen?.size) body[key] = { name: chosen.name, path: (await uploadPrivate(`reviews/${target}/`, chosen)).pathname };
      }
      const saved = await apiFetch(API, { method: "POST", body: JSON.stringify(body) });
      const fresh = await apiFetch(`${API}&userId=${encodeURIComponent(target)}`);
      if (target !== userId) return;
      rows = fresh;
      // Redraw only this row, so unsaved edits in other rows are kept.
      row.outerHTML = form(row.dataset.kind, rows.find(r => r.id === saved.id));
      root.querySelector(`form[data-id="${saved.id}"] [role="status"]`).textContent = "Saved.";
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });
}
