import { apiFetch } from "./api.js";
import { esc, day, openFile } from "./ui.js";

const $ = id => document.getElementById(id);
const API = "/api/client?action=queries";
let batches = [];
let csv = null;      // { name, text } of the chosen file
let preview = null;  // parsed rows from the server
let openBatch = null;

const rm = v => `${Number(v) < 0 ? "−" : "+"}RM ${Math.abs(Number(v)).toLocaleString("en-MY", { minimumFractionDigits: 2 })}`;
const monthName = m => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
const cell = (label, html) => `<td data-label="${label}">${html}</td>`;

function downloadCsv(batch) {
  // Cells that a spreadsheet would run as a formula are prefixed with an apostrophe.
  const quote = v => `"${String(v ?? "").replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
  const rows = [["Date", "Description", "Amount", "Answer", "Client note", "Receipt", "Status"].map(quote).join(",")];
  for (const l of batch.lines) rows.push([quote(l.date), quote(l.description), l.amount, quote(l.category), quote(l.note), quote(l.receiptName), quote(l.status)].join(","));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([`﻿${rows.join("\r\n")}`], { type: "text/csv" }));
  a.download = `${batch.client} ${batch.month} answers.csv`.replace(/[\\/:*?"<>|]/g, "");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function renderBatches() {
  const waiting = batches.reduce((n, b) => n + b.lines.filter(l => l.status === "Answered").length, 0);
  $("badge-transactions").textContent = waiting;
  $("badge-transactions").hidden = !waiting;
  $("tq-body").innerHTML = batches.length ? batches.map(b => {
    const answered = b.lines.filter(l => ["Answered", "Accepted"].includes(l.status)).length;
    const accepted = b.lines.filter(l => l.status === "Accepted").length;
    const unanswered = b.lines.length - answered;
    return `<tr>
      ${cell("Client", `<strong>${esc(b.client)}</strong>`)}${cell("Statement", `${monthName(b.month)} · ${esc(b.bankLabel)}`)}
      ${cell("Sent", day(b.sentAt))}${cell("Answered", `${answered} of ${b.lines.length}`)}${cell("Accepted", `${accepted} of ${b.lines.length}`)}
      ${cell("Status", `<span class="state ${b.status === "All accepted" ? "state-accepted" : b.status === "Answered" ? "state-onboarding" : "state-waiting"}">${b.status}</span>`)}
      ${cell("", `<button class="btn" data-variant="outline" type="button" data-open="${b.id}">View answers</button> ${unanswered ? `<button class="btn" data-variant="outline" type="button" data-remind="${b.id}">Remind client</button>` : ""} <button class="btn" data-variant="outline" type="button" data-csv="${b.id}">Download CSV</button>`)}
    </tr>`;
  }).join("") : '<tr><td colspan="7">Nothing sent yet.</td></tr>';
  renderAnswers();
}

function renderAnswers() {
  const batch = batches.find(b => b.id === openBatch);
  $("tq-answers").hidden = !batch;
  if (!batch) return;
  $("tq-answers-title").textContent = `${batch.client} · ${monthName(batch.month)} · ${batch.bankLabel}`;
  $("tq-answers-body").innerHTML = batch.lines.map(l => `<tr>
    ${cell("Date", day(l.date))}${cell("Description", `${esc(l.description)}${l.adminNote ? `<span class="dc-note">You asked: ${esc(l.adminNote)}</span>` : ""}`)}
    ${cell("Amount", rm(l.amount))}
    ${cell("Client's answer", l.category ? `<strong>${esc(l.category)}</strong>${l.note ? `<span class="dc-note">${esc(l.note)}</span>` : ""}${l.receiptName ? `<button class="btn" data-variant="outline" type="button" data-receipt="${l.id}">Receipt</button>` : ""}` : '<span class="muted">Not answered yet</span>')}
    ${cell("", l.status === "Answered" ? `<button class="btn" type="button" data-accept="${l.id}">Accept</button> <button class="btn" data-variant="outline" type="button" data-ask="${l.id}">Ask again</button>`
      : l.status === "Accepted" ? '<span class="state state-accepted">Accepted</span>' : l.status === "Ask again" ? `<span class="state state-waiting">Asked again</span><span class="dc-note">${esc(l.question)}</span>` : "")}
  </tr>`).join("");
}

function renderPreview() {
  $("tq-preview").hidden = !preview;
  if (!preview) return;
  const fresh = preview.filter(r => !r.alreadySent).length;
  $("tq-preview-summary").textContent = `${csv.name} · ${preview.length} rows found${preview.length - fresh ? ` · ${preview.length - fresh} already sent, will be skipped` : ""}`;
  $("tq-preview-body").innerHTML = preview.map((r, i) => `<tr>${cell("Date", day(r.date))}${cell("Description", esc(r.description))}${cell("Amount", rm(r.amount))}
    ${cell("Note to client (optional)", r.alreadySent ? `<span class="muted">Already sent ${day(r.alreadySent)} · skipped</span>` : `<input class="input" data-note="${i}" maxlength="500" aria-label="Note for row ${i + 1}">`)}</tr>`).join("");
  $("tq-send").textContent = `Send ${fresh} transaction${fresh === 1 ? "" : "s"} to client`;
  $("tq-send").disabled = !fresh;
}

async function load() {
  try {
    batches = await apiFetch(API);
    renderBatches();
  } catch (error) {
    $("tq-body").innerHTML = `<tr><td colspan="7">${esc(error.message || "Could not load transactions.")}</td></tr>`;
  }
}

async function loadPreview() {
  preview = null;
  renderPreview();
  const userId = $("tq-f-client").value, message = $("tq-message");
  if (!userId || !csv) return;
  message.textContent = "Reading file…";
  try {
    preview = await apiFetch(API, { method: "POST", body: JSON.stringify({ preview: true, userId, csv: csv.text }) });
    message.textContent = "";
    renderPreview();
  } catch (error) { message.textContent = error.message; }
}

export function initQueries(clients) {
  $("tq-f-client").innerHTML = '<option value="">Choose a client</option>' + clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  const due = new Date();
  due.setDate(due.getDate() + 7);
  $("tq-f-due").value = due.toLocaleDateString("en-CA");

  $("tq-f-client").addEventListener("change", async () => {
    const userId = $("tq-f-client").value;
    $("tq-banks").innerHTML = "";
    loadPreview();
    if (!userId) return;
    const profile = await apiFetch(`/api/account?action=profile&userId=${encodeURIComponent(userId)}`).catch(() => null);
    $("tq-banks").innerHTML = (profile?.banks || []).map(b => `<option value="${esc(`${b.bankName} ${b.usedFor} ···${b.accountNo}`.trim())}"></option>`).join("");
  });
  $("tq-f-file").addEventListener("change", async () => {
    const file = $("tq-f-file").files[0];
    csv = file ? { name: file.name, text: await file.text() } : null;
    loadPreview();
  });

  $("tq-form").addEventListener("submit", async event => {
    event.preventDefault();
    const message = $("tq-message");
    if (!preview) { message.textContent = "Choose a client and a CSV file."; return; }
    const notes = Object.fromEntries([...document.querySelectorAll("[data-note]")].map(i => [i.dataset.note, i.value]));
    $("tq-send").disabled = true;
    try {
      const result = await apiFetch(API, { method: "POST", body: JSON.stringify({
        userId: $("tq-f-client").value, bankLabel: $("tq-f-bank").value, month: $("tq-f-month").value,
        dueOn: $("tq-f-due").value, csv: csv.text, notes
      }) });
      csv = preview = null;
      $("tq-f-file").value = "";
      renderPreview();
      message.textContent = `Sent ${result.count} transaction${result.count === 1 ? "" : "s"}.${result.emailed ? " The client has been emailed." : " The email could not be delivered, so let the client know."}`;
      await load();
    } catch (error) {
      message.textContent = error.message;
      $("tq-send").disabled = false;
    }
  });

  $("view-transactions").addEventListener("click", async event => {
    const t = event.target.closest("button");
    if (!t) return;
    const { open, remind, csv: csvId, accept, ask, receipt } = t.dataset;
    try {
      if (open) { openBatch = open; renderAnswers(); $("tq-answers").scrollIntoView({ behavior: "smooth" }); }
      if (csvId) downloadCsv(batches.find(b => b.id === csvId));
      if (receipt) openFile(`${API}&id=${receipt}`, t);
      if (remind) {
        t.disabled = true;
        await apiFetch(API, { method: "POST", body: JSON.stringify({ remind }) });
        t.textContent = "Reminder sent";
      }
      if (accept || ask) {
        const question = ask ? window.prompt("What do you want to ask the client?") : "";
        if (ask && !question?.trim()) return;
        t.disabled = true;
        await apiFetch(`${API}&id=${accept || ask}`, { method: "PUT", body: JSON.stringify({ action: accept ? "accept" : "ask", question }) });
        await load();
      }
    } catch (error) { alert(error.message); t.disabled = false; }
  });
  return load();
}
