// "Transactions to explain": the client says what each unmatched bank line was.
import { apiFetch } from "./api.js";
import { esc, day, openFile, uploadPrivate } from "./ui.js";
import { emptyState } from "./portal-render.js";

const API = "/api/client?action=queries";
const IN = ["Sale / customer payment", "Deposit or advance from a customer", "Refund from a supplier", "Loan or financing received", "Owner put money in (capital)", "Grant or subsidy", "Interest or other bank income", "Insurance claim received", "Sale of an asset", "Transfer from my other account", "Other money in"];
const OUT = ["Supplier or stock purchase", "Rent", "Utilities (electricity, water, internet, phone)", "Salaries, wages or staff claims", "EPF, SOCSO, EIS or PCB", "Tax payment (LHDN, SST, customs)", "Loan or hire purchase repayment", "Equipment or asset purchase", "Repairs and maintenance", "Marketing and advertising", "Transport, fuel, parking or toll", "Travel and meals", "Professional fees (accounting, legal, consultants)", "Software and subscriptions", "Insurance", "Bank charges and fees", "Licences, permits and government fees", "Refund to a customer", "Owner took money out (personal)", "Transfer to my other account", "Other money out"];
const isOpen = l => l.status === "Open" || l.status === "Ask again";
const rm = v => `${Number(v) < 0 ? "−" : "+"}RM ${Math.abs(Number(v)).toLocaleString("en-MY", { minimumFractionDigits: 2 })}`;

export function initQueries({ userId, clientId, readOnly, onChange }) {
  const root = document.getElementById("queries-list");
  let batches = [], tab = "open";
  const editing = new Set();

  const form = l => `<form class="query-form" data-line="${l.id}">
    <label>What is it?<select class="select" name="category" required><option value="">Choose…</option>${(Number(l.amount) < 0 ? OUT : IN).map(c => `<option ${c === l.category ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
    <label>Note (optional)<input class="input" name="note" maxlength="1000" value="${esc(l.note)}"></label>
    <label>Receipt (optional)${l.receiptName ? ` · attached: ${esc(l.receiptName)}` : ""}<input class="input" name="receipt" type="file" accept=".pdf,.jpg,.jpeg,.png"></label>
    <div class="review-actions"><button class="btn" type="submit">Send answer</button><span class="muted" role="status"></span></div></form>`;

  function render() {
    const all = batches.flatMap(b => b.lines);
    const open = all.filter(isOpen).length;
    const badge = document.getElementById("badge-transactions");
    badge.textContent = open;
    badge.hidden = !open;
    document.getElementById("queries-open-tab").textContent = `Waiting for you (${open})`;
    document.getElementById("queries-done-tab").textContent = `Answered (${all.length - open})`;
    document.querySelectorAll("[data-query-tab]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.queryTab === tab)));
    const html = batches.map(b => {
      const lines = b.lines.filter(l => (isOpen(l) || editing.has(l.id)) === (tab === "open"));
      if (!lines.length) return "";
      return `<div class="query-batch"><h2>${esc(new Date(`${b.month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }))} · ${esc(b.bankLabel)}</h2>${b.sentAt ? `<span class="muted">Sent ${day(b.sentAt)}</span>` : ""}${tab === "open" && b.dueOn ? `<span class="state state-waiting">Answer by ${day(b.dueOn)}</span>` : ""}</div>` +
        lines.map(l => `<article class="card review-card">
          <div class="review-head"><div><strong>${esc(l.description)}</strong><small class="muted">${day(l.date)}</small></div><strong>${rm(l.amount)}</strong></div>
          ${l.adminNote ? `<p class="muted">Your bookkeeper: ${esc(l.adminNote)}</p>` : ""}
          ${l.status === "Ask again" ? `<p class="state state-waiting">Your bookkeeper asks: ${esc(l.question)}</p>` : ""}
          ${tab === "open" && !readOnly ? form(l) : l.category ? `<p>Your answer: <strong>${esc(l.category)}</strong>${l.note ? ` · ${esc(l.note)}` : ""}</p>
            <div class="review-actions"><span class="state ${l.status === "Accepted" ? "state-accepted" : ""}">${l.status === "Accepted" ? "Accepted by bookkeeper" : "Sent · bookkeeper checking"}</span>
            ${l.receiptName ? `<button class="btn" data-variant="outline" type="button" data-receipt="${l.id}">Open receipt</button>` : ""}
            ${l.status === "Answered" && !readOnly ? `<button class="btn" data-variant="outline" type="button" data-change="${l.id}">Change</button>` : ""}</div>` : ""}
        </article>`).join("");
    }).join("");
    root.innerHTML = html || `<section class="card">${emptyState(tab === "open"
      ? { title: "All bank transactions are matched", text: "Nothing to explain right now. Thank you!" }
      : { title: "Nothing answered yet", text: "Your answers are kept here." })}</section>`;
  }

  async function load() {
    try {
      const all = await apiFetch(API);
      batches = clientId ? all.filter(b => b.userId === clientId) : all;
      render();
      onChange(batches.flatMap(b => b.lines).filter(isOpen).length);
    } catch (error) {
      root.innerHTML = `<p class="muted">${esc(error.message || "Could not load transactions.")}</p>`;
    }
  }

  document.querySelectorAll("[data-query-tab]").forEach(b => b.addEventListener("click", () => { tab = b.dataset.queryTab; editing.clear(); render(); }));
  root.addEventListener("click", event => {
    const change = event.target.closest("[data-change]"), receipt = event.target.closest("[data-receipt]");
    if (receipt) openFile(`${API}&id=${receipt.dataset.receipt}`, receipt);
    if (change) { editing.add(change.dataset.change); tab = "open"; render(); }
  });
  root.addEventListener("submit", async event => {
    event.preventDefault();
    const f = event.target, button = f.querySelector('[type="submit"]'), status = f.querySelector('[role="status"]');
    if (!f.elements.category.value) { status.textContent = "Choose what this transaction is."; return; }
    button.disabled = true;
    status.textContent = "Sending…";
    try {
      const file = f.elements.receipt.files[0];
      const blob = file ? await uploadPrivate(`bank-statements/${userId}/receipt-`, file) : null;
      await apiFetch(`${API}&id=${f.dataset.line}`, { method: "PUT", body: JSON.stringify({
        category: f.elements.category.value, note: f.elements.note.value, receiptPath: blob?.pathname, receiptName: file?.name
      }) });
      editing.delete(f.dataset.line);
      // Update just this line, so anything typed into other lines is not lost.
      const line = batches.flatMap(b => b.lines).find(l => l.id === f.dataset.line);
      Object.assign(line, { status: "Answered", category: f.elements.category.value, note: f.elements.note.value, receiptName: file?.name || line.receiptName });
      f.closest("article").remove();
      const open = batches.flatMap(b => b.lines).filter(isOpen).length;
      document.getElementById("badge-transactions").textContent = open;
      document.getElementById("badge-transactions").hidden = !open;
      document.getElementById("queries-open-tab").textContent = `Waiting for you (${open})`;
      document.getElementById("queries-done-tab").textContent = `Answered (${batches.flatMap(b => b.lines).length - open})`;
      onChange(open);
      if (!root.querySelector("article")) render();
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });
  return load();
}
