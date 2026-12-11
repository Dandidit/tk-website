// Unrecognised bank transactions: TeraKira uploads them, the client explains each one.
import { ProfileError } from "./profile.js";
import { isOwnedBlob, statementPrefix } from "./blob-paths.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = message => new ProfileError(400, message);
const text = (v, max) => String(v ?? "").trim().slice(0, max);
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function splitCsv(source) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

// Accepts 2026-09-07, 07/09/2026 (day first) and 7 Sep 2026.
function csvDate(value) {
  const s = value.trim();
  let y, m, d, match;
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [, y, m, d] = match;
  else if ((match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s))) [, d, m, y] = match;
  else if ((match = /^(\d{1,2})[ -]([A-Za-z]{3,})[ -](\d{4})$/.exec(s))) {
    [, d, , y] = match;
    m = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1;
  } else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

// Returns a number, null for an empty cell, or NaN for something unreadable.
function csvAmount(value) {
  let s = String(value ?? "").replace(/RM|MYR|[,\s]/gi, "");
  if (!s) return null;
  const brackets = /^\((.*)\)$/.exec(s);
  if (brackets) s = `-${brackets[1]}`;
  return /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

export function parseCsv(source) {
  const rows = splitCsv(String(source || "").replace(/^﻿/, ""));
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = name => head.indexOf(name);
  const [date, description, amount, spent, received] = ["date", "description", "amount", "spent", "received"].map(col);
  if (date < 0 || description < 0 || (amount < 0 && spent < 0 && received < 0)) throw bad("The CSV needs these columns: Date, Description, Amount.");
  const out = [];
  rows.slice(1).forEach((r, i) => {
    if (r.every(c => !c.trim())) return;
    const iso = csvDate(r[date] || "");
    let value;
    if (amount >= 0) value = csvAmount(r[amount]);
    else {
      const paid = csvAmount(r[spent]), got = csvAmount(r[received]);
      value = paid ? -Math.abs(paid) : got === null ? paid : Math.abs(got);
    }
    const what = text(r[description], 500);
    if (!iso || !what || value === null || Number.isNaN(value) || Math.abs(value) >= 1e12) throw bad(`Row ${i + 2} has a missing or unreadable date, description or amount.`);
    out.push({ date: iso, description: what, amount: value.toFixed(2) });
  });
  if (!out.length) throw bad("The CSV has no rows.");
  if (out.length > 500) throw bad("Send up to 500 transactions at a time.");
  return out;
}

const requireAdmin = viewer => { if (viewer.role !== "admin") throw new ProfileError(403, "Admin access required"); };

async function requireClient(sql, userId) {
  const [client] = UUID.test(userId)
    ? await sql`SELECT id, email, name FROM neon_auth."user" WHERE id = ${userId} AND role IS DISTINCT FROM 'admin'`
    : [];
  if (!client) throw bad("Choose a client.");
  return client;
}

export async function previewBatch(sql, viewer, data) {
  requireAdmin(viewer);
  const client = await requireClient(sql, String(data.userId || ""));
  const sent = await sql`
    SELECT l.txn_date::text AS date, l.description, l.amount::text AS amount, b.sent_at
    FROM query_lines l JOIN query_batches b ON b.id = l.batch_id WHERE l.user_id = ${client.id}`;
  const seen = new Map(sent.map(s => [`${s.date}|${s.description}|${s.amount}`, s.sent_at]));
  return parseCsv(data.csv).map(r => ({ ...r, alreadySent: seen.get(`${r.date}|${r.description}|${r.amount}`) || null }));
}

export async function createBatch(sql, viewer, data) {
  const rows = await previewBatch(sql, viewer, data);
  const client = await requireClient(sql, String(data.userId));
  const bankLabel = text(data.bankLabel, 120);
  if (!bankLabel) throw bad("Choose or name the bank account.");
  const month = text(data.month, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad("Choose the statement month.");
  const dueOn = text(data.dueOn, 10);
  if (dueOn && csvDate(dueOn) !== dueOn) throw bad("Answer by is not a valid date.");
  const fresh = rows.map((r, index) => ({ ...r, note: text(data.notes?.[index], 500) })).filter(r => !r.alreadySent);
  if (!fresh.length) throw bad("Every line in this file has already been sent.");
  const [{ id }] = await sql`SELECT gen_random_uuid() AS id`;
  await sql.transaction([
    sql`INSERT INTO query_batches (id, user_id, bank_label, statement_month, due_on, sent_by)
        VALUES (${id}, ${client.id}, ${bankLabel}, ${`${month}-01`}, ${dueOn || null}, ${viewer.id})`,
    ...fresh.map((r, i) => sql`
      INSERT INTO query_lines (batch_id, user_id, position, txn_date, description, amount, admin_note)
      VALUES (${id}, ${client.id}, ${i}, ${r.date}, ${r.description}, ${r.amount}, ${r.note})`)
  ]);
  return { id, count: fresh.length, client, dueOn };
}

function batchStatus(lines) {
  if (lines.every(l => l.status === "Accepted")) return "All accepted";
  const done = lines.filter(l => l.status === "Answered" || l.status === "Accepted").length;
  if (done === lines.length) return "Answered";
  return done ? "Partly answered" : "Sent to client";
}

export async function listBatches(sql, viewer) {
  const admin = viewer.role === "admin";
  const [batches, lines] = await Promise.all([
    sql`SELECT b.id, b.user_id, b.bank_label, b.statement_month::text AS month, b.due_on::text AS due_on, b.sent_at,
          COALESCE(NULLIF(o.company_name, ''), u.name, u.email) AS client
        FROM query_batches b JOIN neon_auth."user" u ON u.id = b.user_id LEFT JOIN onboarding o ON o.user_id = b.user_id
        WHERE (${admin} OR b.user_id = ${viewer.id}) ORDER BY b.sent_at DESC`,
    sql`SELECT id, batch_id, txn_date::text AS date, description, amount::text AS amount, admin_note, status, category,
          client_note, receipt_name, question
        FROM query_lines WHERE (${admin} OR user_id = ${viewer.id}) ORDER BY position`
  ]);
  return batches.map(b => {
    const own = lines.filter(l => l.batch_id === b.id).map(l => ({
      id: l.id, date: l.date, description: l.description, amount: l.amount, adminNote: l.admin_note, status: l.status,
      category: l.category, note: l.client_note, receiptName: l.receipt_name || "", question: l.question
    }));
    return { id: b.id, userId: b.user_id, client: b.client, bankLabel: b.bank_label, month: b.month.slice(0, 7), dueOn: b.due_on || "", sentAt: b.sent_at, status: batchStatus(own), lines: own };
  });
}

export async function answerLine(sql, viewer, id, data) {
  const [line] = UUID.test(String(id)) ? await sql`SELECT id, status FROM query_lines WHERE id = ${id} AND user_id = ${viewer.id}` : [];
  if (!line) throw new ProfileError(404, "That transaction was not found.");
  const category = text(data.category, 100);
  if (!category) throw bad("Choose what this transaction is.");
  const receiptPath = String(data.receiptPath || "") || null;
  if (receiptPath && !isOwnedBlob(receiptPath, statementPrefix(viewer.id))) throw bad("Attach the receipt again.");
  const receiptName = receiptPath ? text(data.receiptName, 300) || "receipt" : null;
  // A new receipt replaces the old one; leaving it out keeps what was there.
  const updated = await sql`
    UPDATE query_lines SET status = 'Answered', category = ${category}, client_note = ${text(data.note, 1000)}, question = '',
      receipt_path = COALESCE(${receiptPath}, receipt_path), receipt_name = COALESCE(${receiptName}, receipt_name), answered_at = now()
    WHERE id = ${id} AND status <> 'Accepted' RETURNING id`;
  if (!updated.length) throw new ProfileError(409, "Your bookkeeper has already accepted this answer.");
}

export async function reviewLine(sql, viewer, id, data) {
  requireAdmin(viewer);
  if (!UUID.test(String(id))) throw new ProfileError(404, "That transaction was not found.");
  const ask = data.action === "ask";
  if (!ask && data.action !== "accept") throw bad("Choose accept or ask again.");
  const question = ask ? text(data.question, 1000) : "";
  if (ask && !question) throw bad("Write your question for the client.");
  const updated = await sql`
    UPDATE query_lines SET status = ${ask ? "Ask again" : "Accepted"}, question = ${question}
    WHERE id = ${id} AND status = 'Answered' RETURNING user_id, description`;
  if (!updated.length) throw new ProfileError(409, "This line has no new answer to review.");
  return { userId: updated[0].user_id, description: updated[0].description, question };
}
