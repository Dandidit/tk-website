// Documents TeraKira sends to a client to accept or reject. `sql` is the neon() tagged template.
import { ProfileError } from "./profile.js";
import { isOwnedBlob, reviewPrefix } from "./blob-paths.js";

export const REVIEW_SERVICES = ["Bookkeeping", "Tax", "Payroll"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = message => new ProfileError(400, message);
const text = (v, max) => String(v ?? "").trim().slice(0, max);

export async function listReviews(sql, viewer) {
  const admin = viewer.role === "admin";
  const rows = await sql`
    SELECT r.id, r.user_id, r.service, r.file_name, r.message, r.due_on::text AS due_on, r.status, r.comment,
      r.sent_at, r.answered_at, s.name AS sent_by, COALESCE(NULLIF(o.company_name, ''), u.name, u.email) AS client,
      EXISTS (SELECT 1 FROM client_reviews n WHERE n.replaces_id = r.id) AS replaced
    FROM client_reviews r
    JOIN neon_auth."user" u ON u.id = r.user_id
    LEFT JOIN neon_auth."user" s ON s.id = r.sent_by
    LEFT JOIN onboarding o ON o.user_id = r.user_id
    WHERE (${admin} OR r.user_id = ${viewer.id})
    ORDER BY r.sent_at DESC`;
  return rows.map(r => ({
    id: r.id, userId: r.user_id, client: r.client, service: r.service, fileName: r.file_name, message: r.message,
    dueOn: r.due_on || "", status: r.status, comment: r.comment, sentAt: r.sent_at, answeredAt: r.answered_at,
    sentBy: r.sent_by || "TeraKira", replaced: r.replaced
  }));
}

export async function sendReview(sql, viewer, data) {
  if (viewer.role !== "admin") throw new ProfileError(403, "Admin access required");
  const userId = text(data.userId, 36);
  const [client] = UUID.test(userId)
    ? await sql`SELECT id, email, name FROM neon_auth."user" WHERE id = ${userId} AND role IS DISTINCT FROM 'admin'`
    : [];
  if (!client) throw bad("Choose a client.");
  const service = text(data.service, 20);
  if (!REVIEW_SERVICES.includes(service)) throw bad("Choose a service.");
  const fileName = text(data.fileName, 300);
  const storagePath = String(data.storagePath || "");
  if (!fileName || !isOwnedBlob(storagePath, reviewPrefix(userId))) throw bad("Attach the document again.");
  const dueOn = text(data.dueOn, 10);
  if (dueOn && (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn) || Number.isNaN(Date.parse(dueOn)))) throw bad("Review by is not a valid date.");
  let replacesId = text(data.replacesId, 36) || null;
  if (replacesId) {
    const [old] = UUID.test(replacesId) ? await sql`SELECT id FROM client_reviews WHERE id = ${replacesId} AND user_id = ${userId}` : [];
    if (!old) replacesId = null;
  }
  const [row] = await sql`
    INSERT INTO client_reviews (user_id, service, file_name, storage_path, message, due_on, sent_by, replaces_id)
    VALUES (${userId}, ${service}, ${fileName}, ${storagePath}, ${text(data.message, 2000)}, ${dueOn || null}, ${viewer.id}, ${replacesId})
    RETURNING id`;
  return { id: row.id, client, fileName, dueOn };
}

export async function answerReview(sql, viewer, id, data) {
  const [review] = UUID.test(String(id))
    ? await sql`SELECT id, status, file_name, sent_by FROM client_reviews WHERE id = ${id} AND user_id = ${viewer.id}`
    : [];
  if (!review) throw new ProfileError(404, "That document was not found.");
  const decision = String(data.decision || "");
  if (!["Accepted", "Rejected"].includes(decision)) throw bad("Choose accept or reject.");
  const comment = decision === "Rejected" ? text(data.comment, 2000) : "";
  if (decision === "Rejected" && !comment) throw bad("Tell us what needs to change.");
  const updated = await sql`
    UPDATE client_reviews SET status = ${decision}, comment = ${comment}, answered_at = now()
    WHERE id = ${id} AND status = 'Waiting' RETURNING id`;
  if (!updated.length) throw new ProfileError(409, "You have already answered this one.");
  return { decision, comment, fileName: review.file_name, sentBy: review.sent_by };
}
