import { neon } from "@neondatabase/serverless";
import { requireAdmin } from "../auth.js";
import { listClients } from "../clients.js";

const sql = neon(process.env.terakira_db_DATABASE_URL);

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const user = await requireAdmin(req, res);
  if (!user) return;
  try {
    return res.status(200).json(await listClients(sql, user));
  } catch (error) {
    console.error("Client list failed:", error);
    return res.status(500).json({ error: "Unable to load clients." });
  }
}
