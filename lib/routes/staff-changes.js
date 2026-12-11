import { neon } from "@neondatabase/serverless";
import { requireAuth } from "../auth.js";
import { ProfileError } from "../profile.js";
import { listStaffChanges, addStaffChange } from "../staff-changes.js";
import { sendMail, SITE_URL, fmtDate } from "../mail.js";

const sql = neon(process.env.terakira_db_DATABASE_URL);

export default async function handler(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;
  try {
    if (req.method === "GET") return res.status(200).json(await listStaffChanges(sql, user.id));
    if (req.method === "POST") {
      if (user.role === "admin") throw new ProfileError(403, "Only the client can report a staff change.");
      const saved = await addStaffChange(sql, user.id, req.body || {});
      const notified = await sendMail({
        to: process.env.ADMIN_NOTIFICATION_EMAIL, subject: `Staff change from ${user.name || user.email}`,
        details: [["Client", user.name || user.email], ["Change", saved.type], ["Employee", saved.employee], ["Effective", fmtDate(saved.effectiveOn)], ["Details", saved.details], ["File", saved.fileName]],
        cta: { label: "Open admin", url: `${SITE_URL()}/admin.html` }
      });
      if (!notified) console.error(`Staff change ${saved.id} was saved but TeraKira was NOT emailed.`);
      return res.status(200).json({ id: saved.id, notified });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    if (error instanceof ProfileError) return res.status(error.status).json({ error: error.message });
    console.error("Staff change request failed:", error);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
