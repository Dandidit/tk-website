import { neon } from "@neondatabase/serverless";
import { requireAuth } from "../auth.js";
import { ProfileError } from "../profile.js";
import { listBatches, previewBatch, createBatch, answerLine, reviewLine } from "../queries.js";
import { sendPrivateBlob } from "./onboarding-file.js";
import { sendMail, fmtDate, SITE_URL } from "../mail.js";

const sql = neon(process.env.terakira_db_DATABASE_URL);
const UUID = /^[0-9a-f-]{36}$/i;
const portal = () => ({ label: "Answer now", url: `${SITE_URL()}/dashboard.html#transactions` });
const ask = (to, count, dueOn, subject = "Bank transactions we need you to explain") => sendMail({
  to, subject, lines: ["Please tell us what each one is so your books are correct."],
  details: [["Transactions", String(count)], ["Answer by", dueOn ? fmtDate(dueOn) : ""]], cta: portal()
});

export default async function handler(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;
  const id = String(req.query?.id || "");
  const body = req.body || {};
  try {
    // Receipt attached to a line.
    if (req.method === "GET" && id) {
      const [row] = UUID.test(id) ? await sql`SELECT user_id, receipt_path, receipt_name FROM query_lines WHERE id = ${id}` : [];
      if (!row?.receipt_path || (user.role !== "admin" && row.user_id !== user.id)) return res.status(404).json({ error: "File not found." });
      return await sendPrivateBlob(res, row.receipt_path, row.receipt_name);
    }
    if (req.method === "GET") return res.status(200).json(await listBatches(sql, user));

    if (req.method === "POST" && body.preview) return res.status(200).json(await previewBatch(sql, user, body));
    if (req.method === "POST" && body.remind) {
      if (user.role !== "admin") return res.status(403).json({ error: "Admin access required" });
      const [row] = UUID.test(String(body.remind))
        ? await sql`SELECT u.email, b.due_on::text AS due_on, count(l.id)::int AS open
                    FROM query_batches b JOIN neon_auth."user" u ON u.id = b.user_id
                    JOIN query_lines l ON l.batch_id = b.id AND l.status IN ('Open', 'Ask again')
                    WHERE b.id = ${body.remind} GROUP BY u.email, b.due_on`
        : [];
      if (!row) return res.status(404).json({ error: "Nothing waiting to remind about." });
      const sent = await ask(row.email, row.open, row.due_on, "Reminder: transactions waiting for your answer");
      return sent ? res.status(200).json({ ok: true }) : res.status(502).json({ error: "The email could not be sent." });
    }
    if (req.method === "POST") {
      const batch = await createBatch(sql, user, body);
      const emailed = await ask(batch.client.email, batch.count, batch.dueOn);
      return res.status(201).json({ id: batch.id, count: batch.count, emailed });
    }
    if (req.method === "PUT" && body.action) {
      const result = await reviewLine(sql, user, id, body);
      if (result.question) {
        const [client] = await sql`SELECT email FROM neon_auth."user" WHERE id = ${result.userId}`;
        if (client) await sendMail({ to: client.email, subject: "A question about one of your transactions", details: [["Transaction", result.description], ["Question", result.question]], cta: portal() });
      }
      return res.status(200).json({ ok: true });
    }
    if (req.method === "PUT") {
      await answerLine(sql, user, id, body);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    if (error instanceof ProfileError) return res.status(error.status).json({ error: error.message });
    console.error("Transaction query request failed:", error);
    if (res.headersSent) return res.end();
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
