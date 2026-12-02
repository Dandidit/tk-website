import { neon } from "@neondatabase/serverless";
import { requireAuth } from "../auth.js";

const sql = neon(process.env.terakira_db_DATABASE_URL);

export default async function handler(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  if (req.method === "GET") {
    const rows = await sql`
      SELECT id, nickname, bank_name, last4 FROM bank_accounts
      WHERE user_id = ${user.id} ORDER BY created_at
    `;
    return res.status(200).json(rows);
  }

  if (req.method === "POST") {
    const nickname = String(req.body?.nickname || "").trim().slice(0, 60);
    const bankName = String(req.body?.bankName || "").trim().slice(0, 60);
    const last4 = String(req.body?.last4 || "").trim();
    if (!nickname) return res.status(400).json({ error: "Enter a name for this account." });
    if (!/^\d{4}$/.test(last4)) return res.status(400).json({ error: "Enter the last 4 digits of the account number." });
    const [row] = await sql`
      INSERT INTO bank_accounts (user_id, nickname, bank_name, last4)
      VALUES (${user.id}, ${nickname}, ${bankName}, ${last4})
      RETURNING id, nickname, bank_name, last4
    `;
    return res.status(201).json(row);
  }

  if (req.method === "DELETE") {
    const id = String(req.query?.id || "");
    if (!id) return res.status(400).json({ error: "Missing account id." });
    await sql`DELETE FROM bank_accounts WHERE id = ${id}::uuid AND user_id = ${user.id}`;
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
