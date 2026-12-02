import { neon } from "@neondatabase/serverless";
import { requireAuth, requireAdmin } from "../auth.js";
import { statementPrefix, isOwnedBlob } from "../blob-paths.js";
import { sendMail, SITE_URL } from "../mail.js";

const TYPES_BY = {
  Bookkeeping: ["Bank statement", "Sales invoices", "Purchase receipts", "Other"],
  Tax: ["CP204 acknowledgement", "Tax computation", "SST-02 return", "Other"],
  Payroll: ["Overtime sheet", "Staff changes", "Payroll records", "Other"]
};
const REASONS = [
  "Can't read the file (blurry, cut off or damaged)", "Missing information (e.g. no date or amount)", "Missing pages",
  "Wrong month or date", "Wrong document type", "Password protected", "Duplicate – we already have this file", "Other (see note)"
];
const EXTS = ["pdf", "jpg", "jpeg", "png", "xlsx", "xls", "csv", "docx", "zip"];
const MAX_BYTES = 25 * 1024 * 1024;
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

const sql = neon(process.env.terakira_db_DATABASE_URL);

export default async function handler(req, res) {
  if (req.method === "GET") {
    const user = await requireAuth(req, res);
    if (!user) return;
    const admin = user.role === "admin";

    // Files replaced by a newer upload are hidden.
    const rows = await sql`
      SELECT
        s.*,
        s.doc_date::text AS doc_date,
        ev.title AS event_title,
        ev.period::text AS event_period,
        ba.nickname AS bank_nickname,
        ba.last4 AS bank_last4,
        u.email AS user_email,
        u.name AS user_name,
        o.company_name AS company_name
      FROM bank_statements s
      JOIN neon_auth."user" u ON u.id = s.user_id
      LEFT JOIN onboarding o ON o.user_id = s.user_id
      LEFT JOIN events ev ON ev.id = s.event_id
      LEFT JOIN bank_accounts ba ON ba.id = s.bank_account_id
      WHERE (${admin} OR s.user_id = ${user.id})
        AND NOT EXISTS (SELECT 1 FROM bank_statements n WHERE n.replaces_id = s.id)
      ORDER BY s.created_at DESC
    `;
    return res.status(200).json(rows);
  }

  if (req.method === "POST") {
    const user = await requireAuth(req, res);
    if (!user) return;

    const {
      originalFilename,
      storageUrl,
      storagePath,
      fileSize,
      eventId,
      service,
      docType,
      docDate,
      bankAccountId,
      replacesId
    } = req.body || {};

    if (!originalFilename || !storageUrl) {
      return res.status(400).json({ error: "Missing file information" });
    }

    const prefix = statementPrefix(user.id);
    if (!isOwnedBlob(storagePath, prefix) || !isOwnedBlob(storageUrl, prefix)) {
      return res.status(400).json({ error: "Invalid file location" });
    }
    if (!EXTS.includes(String(originalFilename).toLowerCase().split(".").pop())) {
      return res.status(400).json({ error: "This file type is not allowed." });
    }
    if (Number(fileSize) > MAX_BYTES) {
      return res.status(400).json({ error: "Files can be up to 25 MB." });
    }

    let svc = service, typ = docType, date = docDate, bankId = bankAccountId || null, replaces = null;

    if (replacesId) {
      // Upload again: keep the rejected file's details.
      const [old] = await sql`
        SELECT id, service, doc_type, doc_date::text AS doc_date, bank_account_id, event_id
        FROM bank_statements
        WHERE id = ${replacesId}::uuid AND user_id = ${user.id} AND doc_status = 'Rejected'
          AND NOT EXISTS (SELECT 1 FROM bank_statements n WHERE n.replaces_id = bank_statements.id)
      `;
      if (!old) return res.status(400).json({ error: "That file cannot be replaced." });
      replaces = old.id; svc = old.service; typ = old.doc_type; date = old.doc_date; bankId = old.bank_account_id;
    } else {
      if (!TYPES_BY[svc]?.includes(typ)) return res.status(400).json({ error: "Choose a service and document type." });
      if (!isDate(date)) return res.status(400).json({ error: "Choose the document date or month." });
      if (typ === "Bank statement" && !bankId) return res.status(400).json({ error: "Choose the bank account." });
    }
    if (bankId) {
      const [acct] = await sql`SELECT id FROM bank_accounts WHERE id = ${bankId}::uuid AND user_id = ${user.id}`;
      if (!acct) return res.status(400).json({ error: "Unknown bank account." });
    }

    let evId = null;
    if (eventId && !replaces) {
      const [event] = await sql`
        SELECT id FROM events
        WHERE id = ${eventId}::uuid
          AND user_id = ${user.id}
          AND type IN ('bookkeeping', 'adhoc')
          AND submitted_at IS NULL
          AND status <> 'cancelled'
      `;
      if (!event) {
        return res.status(400).json({ error: "That upload request is not available" });
      }
      evId = event.id;
    }

    const insert = sql`
      INSERT INTO bank_statements (
        user_id, bank_code, original_filename, storage_url, storage_path, file_size,
        event_id, service, doc_type, bank_account_id, doc_date, replaces_id
      )
      VALUES (
        ${user.id}, 'MAYBANK', ${originalFilename}, ${storageUrl}, ${storagePath || null}, ${fileSize || null},
        ${evId}::uuid, ${svc}, ${typ}, ${bankId}::uuid, ${date}::date, ${replaces}::uuid
      )
      RETURNING *
    `;
    const [[statement]] = evId
      ? await sql.transaction([
          insert,
          sql`
            UPDATE events
            SET submitted_at = now(),
                status = 'completed',
                return_date = CASE WHEN type = 'bookkeeping'
                  THEN (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date + 15 ELSE return_date END
            WHERE id = ${evId}::uuid
          `
        ])
      : [await insert];

    return res.status(201).json(statement);
  }

  if (req.method === "PATCH") {
    const admin = await requireAdmin(req, res);
    if (!admin) return;

    const { id, action } = req.body || {};

    if (action === "status") {
      const { status, reason, note } = req.body;
      if (!id || !["Received", "Processed", "Rejected"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
      }
      const rejected = status === "Rejected";
      const cleanNote = String(note || "").trim().slice(0, 500);
      if (rejected && !REASONS.includes(reason)) return res.status(400).json({ error: "Choose a reason." });
      if (rejected && reason === REASONS[REASONS.length - 1] && !cleanNote) {
        return res.status(400).json({ error: "Add a note for the client." });
      }
      const [row] = await sql`
        UPDATE bank_statements
        SET doc_status = ${status},
            reject_reason = ${rejected ? reason : null},
            reject_note = ${rejected ? cleanNote : null},
            rejected_by = ${rejected ? admin.id : null},
            rejected_at = ${rejected ? new Date().toISOString() : null}
        WHERE id = ${id}::uuid
        RETURNING *
      `;
      if (!row) return res.status(404).json({ error: "Document not found" });
      if (rejected) {
        const [u] = await sql`SELECT email FROM neon_auth."user" WHERE id = ${row.user_id}`;
        await sendMail({
          to: u?.email,
          subject: "Please upload this file again",
          heading: "We couldn’t use one of your files",
          lines: ["Please upload it again in the Documents tab of your portal."],
          details: [["File", row.original_filename], ["Reason", reason], ["Note", cleanNote]],
          cta: { label: "Upload again", url: `${SITE_URL()}/dashboard.html` }
        });
      }
      return res.status(200).json(row);
    }

    if (!id || action !== "publish") {
      return res.status(400).json({ error: "Invalid action" });
    }

    const [statement] = await sql`
      UPDATE bank_statements
      SET
        reconciliation_published = TRUE,
        published_at = NOW(),
        published_by = ${admin.id}
      WHERE id = ${id}
      RETURNING *
    `;

    if (!statement) {
      return res.status(404).json({ error: "Statement not found" });
    }

    return res.status(200).json(statement);
  }

  return res.status(405).json({ error: "Method not allowed" });
}
