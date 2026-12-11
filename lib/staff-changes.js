// Payroll staff changes a client reports from the Payroll page.
import { ProfileError } from "./profile.js";
import { isOwnedBlob, statementPrefix } from "./blob-paths.js";

export const CHANGE_TYPES = ["New employee", "Resignation", "Salary change", "Overtime / allowance", "Unpaid leave"];

const bad = message => new ProfileError(400, message);
const text = (v, max) => String(v ?? "").trim().slice(0, max);

export function parseStaffChange(data, userId) {
  const type = text(data.type, 40);
  if (!CHANGE_TYPES.includes(type)) throw bad("Choose the type of change.");
  const employee = text(data.employee, 120);
  if (!employee) throw bad("Enter the employee's name.");
  const effectiveOn = text(data.effectiveOn, 10);
  const d = new Date(`${effectiveOn}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== effectiveOn) throw bad("Choose a valid effective date.");
  const filePath = String(data.filePath || "") || null;
  if (filePath && !isOwnedBlob(filePath, statementPrefix(userId))) throw bad("Attach the file again.");
  return { type, employee, effectiveOn, details: text(data.details, 1000), fileName: filePath ? text(data.fileName, 300) || "file" : null, filePath };
}

export async function listStaffChanges(sql, userId) {
  const rows = await sql`SELECT id, change_type, employee, effective_on::text AS effective_on, details, file_name, created_at
    FROM staff_changes WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 20`;
  return rows.map(r => ({ id: r.id, type: r.change_type, employee: r.employee, effectiveOn: r.effective_on, details: r.details, fileName: r.file_name || "", sentAt: r.created_at }));
}

export async function addStaffChange(sql, userId, data) {
  const c = parseStaffChange(data, userId);
  const [row] = await sql`INSERT INTO staff_changes (user_id, change_type, employee, effective_on, details, file_name, file_path)
    VALUES (${userId}, ${c.type}, ${c.employee}, ${c.effectiveOn}, ${c.details}, ${c.fileName}, ${c.filePath}) RETURNING id`;
  return { id: row.id, ...c };
}
