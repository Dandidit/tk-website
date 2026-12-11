import { neon } from "@neondatabase/serverless";
import { requireAdmin } from "../auth.js";
import { ProfileError } from "../profile.js";
import { listOnboarding, createInvite, actOnItem } from "../onboarding-admin.js";
import { sendMail, SITE_URL } from "../mail.js";

const sql = neon(process.env.terakira_db_DATABASE_URL);
const wizard = () => ({ label: "Open your checklist", url: `${SITE_URL()}/onboarding.html` });
const registerUrl = () => `${SITE_URL()}/register.html`;

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const body = req.body || {};
  try {
    if (req.method === "GET") {
      const staff = await sql`SELECT id, name FROM neon_auth."user" WHERE role = 'admin' ORDER BY name`;
      return res.status(200).json({ ...(await listOnboarding(sql, admin)), staff, registerUrl: registerUrl() });
    }
    if (req.method === "POST" && body.remind) {
      const { clients } = await listOnboarding(sql, admin);
      const client = clients.find(c => c.id === body.remind);
      if (!client) return res.status(404).json({ error: "Client not found." });
      const waiting = client.items.filter(i => i.status === "todo" || i.status === "later");
      const sent = await sendMail({
        to: client.email, subject: "A few things we still need to get you started",
        lines: waiting.map(i => `• ${i.label}`), cta: wizard()
      });
      return sent ? res.status(200).json({ ok: true }) : res.status(502).json({ error: "The email could not be sent." });
    }
    if (req.method === "POST") {
      const invite = await createInvite(sql, admin, body);
      const emailed = await sendMail({
        to: invite.email, subject: "Welcome to TeraKira: set up your account",
        lines: [`Hi ${invite.contactName}, create your account with this email address (${invite.email}) to start your onboarding.`],
        details: [["Company", invite.companyName], ["Services", invite.services.join(", ")]],
        cta: { label: "Create your account", url: registerUrl() }
      });
      return res.status(201).json({ emailed });
    }
    if (req.method === "PUT") {
      const result = await actOnItem(sql, admin, body.userId, String(body.itemId || ""), body.action, body.note);
      if (result.note) {
        await sendMail({ to: result.email, subject: "We need one onboarding item again", details: [["Item", result.label], ["What we need", result.note]], cta: wizard() });
      }
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    if (error instanceof ProfileError) return res.status(error.status).json({ error: error.message });
    console.error("Onboarding admin request failed:", error);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
