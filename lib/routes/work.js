import { neon } from "@neondatabase/serverless";
import { requireAuth } from "../auth.js";
import { ProfileError } from "../profile.js";
import { listWork, saveWork, deleteWork } from "../work.js";
import { sendPrivateBlob } from "./onboarding-file.js";
import { sendMail, SITE_URL } from "../mail.js";

const sql = neon(process.env.terakira_db_DATABASE_URL);
const UUID = /^[0-9a-f-]{36}$/i;

export default async function handler(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;
  const id = String(req.query?.id || "");
  try {
    if (req.method === "GET" && id) {
      const [row] = UUID.test(id) ? await sql`SELECT user_id, files FROM work_items WHERE id = ${id}` : [];
      const file = row?.files[Number(req.query?.n)];
      if (!file || (user.role !== "admin" && row.user_id !== user.id)) return res.status(404).json({ error: "File not found." });
      return await sendPrivateBlob(res, file.path, file.name);
    }
    if (req.method === "GET") return res.status(200).json(await listWork(sql, user, String(req.query?.userId || user.id)));
    if (req.method === "POST") {
      const saved = await saveWork(sql, user, req.body || {});
      if (saved.review) {
        await sendMail({
          to: saved.review.client.email, subject: "Your management report is ready for review",
          details: [["Document", saved.review.fileName]], cta: { label: "Review it now", url: `${SITE_URL()}/dashboard.html#reviews` }
        });
      }
      return res.status(200).json({ id: saved.id });
    }
    if (req.method === "DELETE") {
      await deleteWork(sql, user, id);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    if (error instanceof ProfileError) return res.status(error.status).json({ error: error.message });
    console.error("Client work request failed:", error);
    if (res.headersSent) return res.end();
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
