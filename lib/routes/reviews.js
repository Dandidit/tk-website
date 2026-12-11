import { neon } from "@neondatabase/serverless";
import { requireAuth } from "../auth.js";
import { ProfileError } from "../profile.js";
import { listReviews, sendReview, answerReview } from "../reviews.js";
import { sendPrivateBlob } from "./onboarding-file.js";
import { sendMail, fmtDate, SITE_URL } from "../mail.js";

const sql = neon(process.env.terakira_db_DATABASE_URL);
const UUID = /^[0-9a-f-]{36}$/i;
const portal = () => ({ label: "Review it now", url: `${SITE_URL()}/dashboard.html#reviews` });

const notifyClient = (to, subject, fileName, dueOn) => sendMail({
  to, subject, lines: ["Please open your portal and accept it, or reject it with a comment."],
  details: [["Document", fileName], ["Review by", dueOn ? fmtDate(dueOn) : ""]], cta: portal()
});

export default async function handler(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;
  const id = String(req.query?.id || "");
  try {
    if (req.method === "GET" && id) {
      const [row] = UUID.test(id)
        ? await sql`SELECT user_id, storage_path, file_name FROM client_reviews WHERE id = ${id}`
        : [];
      if (!row || (user.role !== "admin" && row.user_id !== user.id)) return res.status(404).json({ error: "File not found." });
      return await sendPrivateBlob(res, row.storage_path, row.file_name);
    }
    if (req.method === "GET") return res.status(200).json(await listReviews(sql, user));

    if (req.method === "POST" && req.body?.remind) {
      if (user.role !== "admin") return res.status(403).json({ error: "Admin access required" });
      const [row] = UUID.test(String(req.body.remind))
        ? await sql`SELECT r.file_name, r.due_on::text AS due_on, u.email FROM client_reviews r
                    JOIN neon_auth."user" u ON u.id = r.user_id WHERE r.id = ${req.body.remind} AND r.status = 'Waiting'`
        : [];
      if (!row) return res.status(404).json({ error: "Nothing waiting to remind about." });
      const sent = await notifyClient(row.email, "Reminder: a document is waiting for your review", row.file_name, row.due_on);
      return sent ? res.status(200).json({ ok: true }) : res.status(502).json({ error: "The email could not be sent." });
    }

    if (req.method === "POST") {
      const review = await sendReview(sql, user, req.body || {});
      const emailed = await notifyClient(review.client.email, "A document is ready for your review", review.fileName, review.dueOn);
      return res.status(201).json({ id: review.id, emailed });
    }

    if (req.method === "PUT") {
      const answer = await answerReview(sql, user, id, req.body || {});
      const [sender] = answer.sentBy ? await sql`SELECT email FROM neon_auth."user" WHERE id = ${answer.sentBy}` : [];
      if (sender) {
        await sendMail({
          to: sender.email, subject: `${user.name || user.email} ${answer.decision.toLowerCase()} ${answer.fileName}`,
          details: [["Client", user.name || user.email], ["Document", answer.fileName], ["Answer", answer.decision], ["Comment", answer.comment]],
          cta: { label: "Open admin", url: `${SITE_URL()}/admin.html#reviews` }
        });
      }
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    if (error instanceof ProfileError) return res.status(error.status).json({ error: error.message });
    console.error("Review request failed:", error);
    if (res.headersSent) return res.end();
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
