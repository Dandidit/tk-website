import { neon } from "@neondatabase/serverless";
import { requireAuth } from "../auth.js";
import { loadProfile, saveSection, ProfileError } from "../profile.js";

const sql = neon(process.env.terakira_db_DATABASE_URL);

export default async function handler(req, res) {
  if (!["GET", "PUT"].includes(req.method)) return res.status(405).json({ error: "Method not allowed" });
  const viewer = await requireAuth(req, res);
  if (!viewer) return;

  const userId = String(req.query?.userId || viewer.id);
  try {
    if (req.method === "PUT") await saveSection(sql, viewer, userId, String(req.body?.section || ""), req.body?.data || {});
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json(await loadProfile(sql, viewer, userId));
  } catch (error) {
    if (error instanceof ProfileError) return res.status(error.status).json({ error: error.message });
    console.error("Profile request failed:", error);
    return res.status(500).json({ error: req.method === "PUT" ? "Unable to save. Please try again." : "Unable to load the profile." });
  }
}
