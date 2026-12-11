// The client's Bookkeeping, Tax and Payroll pages, filled in by TeraKira under "Client work".
import { apiFetch } from "./api.js";
import { esc, day, openFile } from "./ui.js";
import { API, monthName, soFarText, FUNDS } from "./work-common.js";

const COLOUR = { Done: "state-accepted", Filed: "state-accepted", Paid: "state-accepted", Approved: "state-accepted", "Waiting for client": "state-waiting", "Waiting for client approval": "state-waiting" };
const badge = s => `<span class="state ${COLOUR[s] || ""}">${esc(s)}</span>`;
const files = r => r.files.length ? `<div class="review-actions">${r.files.map((name, n) => `<button class="button button-outline" type="button" data-work-file="${r.id}" data-n="${n}">${esc(name)}</button>`).join("")}</div>` : "";
const card = (title, status, body) => `<article class="card review-card"><div class="review-head"><strong>${esc(title)}</strong>${status}</div>${body}</article>`;
const empty = '<p class="muted">Nothing here yet. We’ll add it as we work on your account.</p>';

export async function initWork({ userId, onFilings }) {
  const $ = id => document.getElementById(id);
  document.querySelectorAll("[data-work-root]").forEach(root => root.addEventListener("click", event => {
    const b = event.target.closest("[data-work-file]");
    if (b) openFile(`${API}&id=${b.dataset.workFile}&n=${b.dataset.n}`, b);
  }));
  try {
    const rows = await apiFetch(`${API}&userId=${encodeURIComponent(userId)}`);
    const of = kind => rows.filter(r => r.kind === kind);
    $("work-bookkeeping").innerHTML = of("books").map(r => card(monthName(r.month), badge(r.status),
      `${r.note ? `<p>${esc(r.note)}</p>` : ""}<p class="muted">${soFarText(r.soFar).map(esc).join(" · ")}</p>${files(r)}`)).join("") || empty;
    $("work-tax").innerHTML = of("filing").map(r => card(r.title, badge(r.status),
      `<p class="muted">${esc([r.details.periodLabel, r.dueOn && `Due ${day(r.dueOn)}`].filter(Boolean).join(" · "))}</p>${files(r)}`)).join("") || empty;
    const runs = of("payroll").map(r => card(`Payroll · ${monthName(r.month)}`, badge(r.status),
      `<p class="muted">${esc([r.details.staff && `${r.details.staff} staff`, r.details.netPay && `Net pay RM ${Number(r.details.netPay).toLocaleString("en-MY", { minimumFractionDigits: 2 })}`].filter(Boolean).join(" · "))}</p>${files(r)}`));
    const funds = of("statutory").map(r => card(`EPF, SOCSO, EIS & PCB · ${monthName(r.month)}`, "",
      `<p>${FUNDS.map(([key, label]) => `${label}: ${badge(r.details[key])}`).join(" &nbsp; ")}</p>${r.details.paidOn ? `<p class="muted">Paid on ${day(r.details.paidOn)}</p>` : ""}`));
    $("work-payroll").innerHTML = [...runs, ...funds].join("") || empty;
    onFilings(of("filing").filter(r => r.dueOn));
  } catch (error) {
    document.querySelectorAll("[data-work-root]").forEach(root => { root.innerHTML = `<p class="muted">${esc(error.message || "Could not load this page.")}</p>`; });
  }
}
