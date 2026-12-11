// The client's Bookkeeping, Tax and Payroll pages, filled in by TeraKira under "Client work".
import { apiFetch } from "./api.js";
import { esc, day, openFile } from "./ui.js";
import { API, monthName, soFarText, FUNDS } from "./work-common.js";
import { emptyState, dataTable } from "./portal-render.js";

const TONE = { Done: "state-accepted", Filed: "state-accepted", Paid: "state-accepted", Approved: "state-accepted", "Waiting for client": "state-waiting", "Waiting for client approval": "state-waiting", Due: "state-waiting" };
const WORDS = { "Waiting for client": "Waiting for you", "Waiting for client approval": "Waiting for you" };
const badge = s => `<span class="state state-dot ${TONE[s] || ""}">${esc(WORDS[s] || s)}</span>`;
const fileLinks = r => r.files.length ? `<span class="file-links">${r.files.map((name, n) => `<button class="file-link" type="button" data-work-file="${r.id}" data-n="${n}">${esc(name)}</button>`).join("")}</span>` : "";
const section = (title, body, note = "") => `<section class="card"><div class="card-heading"><div><h2>${esc(title)}</h2>${note ? `<p class="muted">${esc(note)}</p>` : ""}</div></div>${body}</section>`;
const emptyCard = state => `<section class="card">${emptyState(state)}</section>`;
const money = v => v ? `RM ${Number(v).toLocaleString("en-MY", { minimumFractionDigits: 2 })}` : "—";

function books(rows) {
  if (!rows.length) return emptyCard({ title: "Your first month hasn’t started", text: "We start as soon as we receive your bank statements.", action: { label: "Upload bank statements", view: "docs" } });
  return section("Monthly books", dataTable(["Month", "Status", "Report"], rows.map(r => {
    const detail = r.note || (r.status === "Done" ? "" : soFarText(r.soFar).join(" · "));
    return [`<strong>${esc(monthName(r.month))}</strong>`, `${badge(r.status)}${detail ? `<small class="cell-note">${esc(detail)}</small>` : ""}`, fileLinks(r) || "—"];
  })), "A month closes when you accept its management report.");
}

function filings(rows) {
  if (!rows.length) return emptyCard({ title: "No filings yet", text: "Your tax agent will list your filings and payment dates here once your tax year is set up." });
  const table = section("Filings & payments", dataTable(["Item", "Period", "Due", "Status", "Files"], rows.map(r => [
    `<strong>${esc(r.title)}</strong>`, esc(r.details.periodLabel || "—"), esc(r.dueOn ? day(r.dueOn) : "—"), badge(r.status),
    r.status === "Waiting for client" ? '<button type="button" class="btn" data-variant="outline" data-go="reviews">Review figures</button>' : fileLinks(r) || "—"
  ])));
  const documents = rows.filter(r => ["Filed", "Paid"].includes(r.status)).flatMap(r => r.files.map((name, n) =>
    [esc(r.title), esc(r.details.periodLabel || "—"), `<button class="file-link" type="button" data-work-file="${r.id}" data-n="${n}">${esc(name)}</button>`]));
  return table + (documents.length ? section("Tax documents", dataTable(["Document", "Period", "File"], documents)) : "");
}

function payroll(runs, funds) {
  if (!runs.length && !funds.length) return emptyCard({ title: "No payroll runs yet", text: "Your first payroll will show here a few days before pay day." });
  const pay = runs.length ? section("Payroll", dataTable(["Month", "Staff", "Net pay", "Status", "Files"], runs.map(r => [
    `<strong>${esc(monthName(r.month))}</strong>`, esc(r.details.staff || "—"), esc(money(r.details.netPay)), badge(r.status), fileLinks(r) || "—"
  ]))) : "";
  const statutory = funds.length ? section("EPF, SOCSO, EIS & PCB", dataTable(["Month", ...FUNDS.map(f => f[1]), "Paid on"], funds.map(r => [
    `<strong>${esc(monthName(r.month))}</strong>`, ...FUNDS.map(([key]) => badge(r.details[key])), esc(r.details.paidOn ? day(r.details.paidOn) : "—")
  ]))) : "";
  return pay + statutory;
}

export async function initWork({ userId, onFilings }) {
  const $ = id => document.getElementById(id);
  document.querySelectorAll("[data-work-root]").forEach(root => root.addEventListener("click", event => {
    const b = event.target.closest("[data-work-file]");
    if (b) openFile(`${API}&id=${b.dataset.workFile}&n=${b.dataset.n}`, b);
  }));
  try {
    const rows = await apiFetch(`${API}&userId=${encodeURIComponent(userId)}`);
    const of = kind => rows.filter(r => r.kind === kind);
    $("work-bookkeeping").innerHTML = books(of("books"));
    $("work-tax").innerHTML = filings(of("filing"));
    $("work-payroll").innerHTML = payroll(of("payroll"), of("statutory"));
    onFilings(of("filing").filter(r => r.dueOn));
  } catch (error) {
    document.querySelectorAll("[data-work-root]").forEach(root => { root.innerHTML = `<p class="muted">${esc(error.message || "Could not load this page.")}</p>`; });
  }
}
