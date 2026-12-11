// Client work: the progress TeraKira records for each client, which the client sees on their service pages.
import { ProfileError } from "./profile.js";
import { isOwnedBlob, reviewPrefix } from "./blob-paths.js";
import { sendReview } from "./reviews.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = message => new ProfileError(400, message);
const text = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const requireAdmin = viewer => { if (viewer.role !== "admin") throw new ProfileError(403, "Admin access required"); };

export const STATUSES = {
  books: ["Not started", "Waiting for client", "In progress", "Done"],
  filing: ["Not started", "Waiting for client", "In progress", "Filed", "Paid"],
  payroll: ["Preparing", "Waiting for client approval", "Approved", "Paid"],
  statutory: [""]
};
const FUNDS = ["epf", "socso", "eis", "pcb"];

function isoDate(v, label) {
  const s = text(v, 10);
  if (!s) return "";
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw bad(`${label} is not a valid date.`);
  return s;
}
const closedNote = at => `Closed ${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur" })}`;

export async function listWork(sql, viewer, userId) {
  if (viewer.role !== "admin" && viewer.id !== userId) throw new ProfileError(403, "You can only see your own records.");
  if (!UUID.test(String(userId))) throw new ProfileError(404, "Client not found.");
  const [rows, docs, [banks], open, reviews] = await Promise.all([
    sql`SELECT id, kind, to_char(period, 'YYYY-MM') AS month, title, due_on::text AS due_on, status, note, details, files
        FROM work_items WHERE user_id = ${userId} ORDER BY period DESC NULLS LAST, due_on DESC NULLS LAST`,
    sql`SELECT to_char(doc_date, 'YYYY-MM') AS month, doc_type, doc_status FROM bank_statements s
        WHERE user_id = ${userId} AND NOT EXISTS (SELECT 1 FROM bank_statements n WHERE n.replaces_id = s.id)`,
    sql`SELECT count(*)::int AS n FROM bank_accounts WHERE user_id = ${userId}`,
    sql`SELECT to_char(b.statement_month, 'YYYY-MM') AS month, count(*)::int AS n
        FROM query_lines l JOIN query_batches b ON b.id = l.batch_id
        WHERE l.user_id = ${userId} AND l.status IN ('Open', 'Ask again') GROUP BY 1`,
    sql`SELECT id, status, answered_at FROM client_reviews WHERE user_id = ${userId}`
  ]);
  return rows.map(r => {
    const out = {
      id: r.id, kind: r.kind, month: r.month || "", title: r.title, dueOn: r.due_on || "", status: r.status, note: r.note,
      details: r.details, files: r.files.map(f => f.name)
    };
    if (r.kind !== "books") return out;
    const mine = docs.filter(d => d.month === r.month);
    const statements = mine.filter(d => d.doc_type === "Bank statement");
    const review = reviews.find(v => v.id === r.details.reviewId);
    out.soFar = {
      statements: statements.filter(d => d.doc_status !== "Rejected").length,
      bankAccounts: banks.n,
      otherFiles: mine.length - statements.length,
      toCheck: mine.filter(d => d.doc_status === "Received").length,
      rejected: mine.filter(d => d.doc_status === "Rejected").length,
      openTransactions: open.find(o => o.month === r.month)?.n || 0,
      report: !review ? "Not started" : review.status === "Waiting" ? "Waiting for client" : review.status
    };
    if (review?.status === "Accepted") Object.assign(out, { status: "Done", note: closedNote(review.answered_at) });
    return out;
  });
}

export async function saveWork(sql, viewer, data) {
  requireAdmin(viewer);
  const userId = text(data.userId, 36);
  const [client] = UUID.test(userId) ? await sql`SELECT id, email FROM neon_auth."user" WHERE id = ${userId} AND role IS DISTINCT FROM 'admin'` : [];
  if (!client) throw bad("Choose a client.");
  const kind = text(data.kind, 20);
  if (!Object.hasOwn(STATUSES, kind)) throw bad("Unknown type of work.");
  const [existing] = data.id
    ? UUID.test(String(data.id)) ? await sql`SELECT id, details, files FROM work_items WHERE id = ${data.id} AND user_id = ${userId} AND kind = ${kind}` : []
    : [];
  if (data.id && !existing) throw new ProfileError(404, "That row no longer exists. Reload the page.");

  const status = kind === "statutory" ? "" : text(data.status, 40) || STATUSES[kind][0];
  if (!STATUSES[kind].includes(status)) throw bad("Choose a valid status.");
  let period = null, title = "", dueOn = "";
  const details = { ...(existing?.details || {}) };
  if (kind === "filing") {
    title = text(data.title);
    if (!title) throw bad("Name the filing or payment.");
    dueOn = isoDate(data.dueOn, "Due date");
    details.periodLabel = text(data.periodLabel, 60);
  } else {
    const month = text(data.month, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad("Choose the month.");
    period = `${month}-01`;
    const [clash] = await sql`SELECT id FROM work_items WHERE user_id = ${userId} AND kind = ${kind} AND period = ${period}`;
    if (clash && clash.id !== existing?.id) throw bad("That month has already been added.");
  }
  if (kind === "payroll") {
    const staff = text(data.staff, 6), netPay = text(data.netPay, 20).replace(/,/g, "");
    if (staff && !/^\d+$/.test(staff)) throw bad("Staff must be a whole number.");
    if (netPay && !/^\d{1,10}(\.\d{1,2})?$/.test(netPay)) throw bad("Net pay must be a number.");
    Object.assign(details, { staff, netPay: netPay ? Number(netPay).toFixed(2) : "" });
  }
  if (kind === "statutory") {
    for (const fund of FUNDS) details[fund] = data[fund] === "Paid" ? "Paid" : "Due";
    details.paidOn = isoDate(data.paidOn, "Paid on");
  }

  const checkFile = f => {
    if (!f?.name || !isOwnedBlob(f.path, reviewPrefix(userId))) throw bad("Attach the file again.");
    return { name: text(f.name, 300), path: f.path };
  };
  const files = [...(existing?.files || [])];
  if (data.addFile) files.push(checkFile(data.addFile));
  let review = null;
  if (kind === "books" && data.report) {
    const report = checkFile(data.report);
    review = await sendReview(sql, viewer, { userId, service: "Bookkeeping", fileName: report.name, storagePath: report.path, replacesId: details.reviewId });
    details.reviewId = review.id;
    files.push(report);
  }

  const note = text(data.note, 500);
  const values = [JSON.stringify(details), JSON.stringify(files)];
  const [row] = existing
    ? await sql`UPDATE work_items SET period = ${period}, title = ${title}, due_on = ${dueOn || null}, status = ${status}, note = ${note},
                  details = ${values[0]}::jsonb, files = ${values[1]}::jsonb, updated_at = now() WHERE id = ${existing.id} RETURNING id`
    : await sql`INSERT INTO work_items (user_id, kind, period, title, due_on, status, note, details, files)
                VALUES (${userId}, ${kind}, ${period}, ${title}, ${dueOn || null}, ${status}, ${note}, ${values[0]}::jsonb, ${values[1]}::jsonb) RETURNING id`;
  return { id: row.id, review };
}

export async function deleteWork(sql, viewer, id) {
  requireAdmin(viewer);
  if (!UUID.test(String(id))) throw new ProfileError(404, "Not found.");
  await sql`DELETE FROM work_items WHERE id = ${id}`;
}
