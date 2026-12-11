import { ProfileError, SERVICES } from "./profile.js";

export async function listClients(sql, viewer) {
  if (viewer.role !== "admin") throw new ProfileError(403, "Admin access required");
  const [rows, services] = await Promise.all([
    sql`SELECT u.id, u.name, u.email, o.company_name, o.completed_at, s.name AS assigned_to, x.tenant_name,
          ((SELECT count(*) FROM client_reviews r WHERE r.user_id = u.id AND r.status = 'Waiting') +
           (SELECT count(*) FROM query_lines q WHERE q.user_id = u.id AND q.status IN ('Open', 'Ask again')))::int AS todos
        FROM neon_auth."user" u
        LEFT JOIN onboarding o ON o.user_id = u.id
        LEFT JOIN client_profiles p ON p.user_id = u.id
        LEFT JOIN neon_auth."user" s ON s.id = p.assigned_to
        LEFT JOIN xero_client_mappings x ON x.client_id = u.id
        WHERE u.role IS DISTINCT FROM 'admin'`,
    sql`SELECT user_id, service FROM client_services WHERE active`
  ]);
  return rows.map(r => {
    const active = SERVICES.filter(name => services.some(s => s.user_id === r.id && s.service === name));
    return {
      id: r.id,
      name: r.company_name || r.name || r.email,
      email: r.email,
      services: active,
      assignedTo: r.assigned_to || "",
      xero: r.tenant_name || "",
      todos: r.todos,
      status: r.completed_at || active.length ? "Active" : "Onboarding"
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
