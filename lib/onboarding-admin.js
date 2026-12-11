// The admin view of client onboarding: progress, checklist actions and invitations.
import { ProfileError, SERVICES } from "./profile.js";
// Same checklist rules the client wizard and dashboard use, so the counts always agree.
import { ITEMS, ID_ORDER, status, stats } from "../js/onboarding-model.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = message => new ProfileError(400, message);
const text = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const requireAdmin = viewer => { if (viewer.role !== "admin") throw new ProfileError(403, "Admin access required"); };

// Invitations are applied once someone has registered with the invited email.
async function applyInvites(sql) {
  const ready = await sql`
    SELECT i.id, i.company_name, i.contact_name, i.phone, i.services, i.assigned_to, i.fee::text AS fee, u.id AS user_id
    FROM client_invites i JOIN neon_auth."user" u ON lower(u.email) = i.email
    WHERE i.applied_user_id IS NULL AND u.role IS DISTINCT FROM 'admin'`;
  for (const i of ready) {
    await sql.transaction([
      sql`INSERT INTO onboarding (user_id, company_name, contact_name, phone) VALUES (${i.user_id}, ${i.company_name}, ${i.contact_name}, ${i.phone})
          ON CONFLICT (user_id) DO NOTHING`,
      sql`INSERT INTO client_profiles (user_id, assigned_to, client_since) VALUES (${i.user_id}, ${i.assigned_to}, current_date)
          ON CONFLICT (user_id) DO NOTHING`,
      ...i.services.map(s => sql`
        INSERT INTO client_services (user_id, service, fee, active) VALUES (${i.user_id}, ${s}, ${i.fee}, true)
        ON CONFLICT (user_id, service) DO NOTHING`),
      sql`UPDATE client_invites SET applied_user_id = ${i.user_id} WHERE id = ${i.id}`
    ]);
  }
}

function toState(row, owners, items) {
  const s = v => v || "";
  return {
    ans: { newCo: row.new_business, bank: row.bank_age, payroll: row.payroll, loans: row.loans, sst: row.sst },
    co: {
      name: s(row.company_name), entity: s(row.entity_type), ssm: s(row.ssm_number), tin: s(row.tin), addr: s(row.registered_address),
      contact: s(row.contact_name), phone: s(row.phone), email: s(row.email), fye: s(row.financial_year_end),
      holders: owners.length ? owners.map(o => ({ name: o.name, pct: String(o.ownership_pct) })) : [{ name: "", pct: "" }]
    },
    items: Object.fromEntries(items.map(i => [i.item_id, { status: i.status, note: s(i.note) }])),
    comms: s(row.communication_preference),
    sig: s(row.signature_name)
  };
}

export async function listOnboarding(sql, viewer) {
  requireAdmin(viewer);
  await applyInvites(sql);
  const [rows, owners, items, services, invites] = await Promise.all([
    sql`SELECT o.*, u.name AS user_name, u.email AS user_email FROM onboarding o JOIN neon_auth."user" u ON u.id = o.user_id
        WHERE u.role IS DISTINCT FROM 'admin' ORDER BY o.completed_at NULLS FIRST, o.updated_at DESC`,
    sql`SELECT user_id, name, ownership_pct FROM onboarding_owners`,
    sql`SELECT user_id, item_id, status, note, file_name, (file_url IS NOT NULL AND file_url <> '') AS has_file FROM onboarding_items`,
    sql`SELECT user_id, service FROM client_services WHERE active`,
    sql`SELECT id, email, company_name, contact_name, phone, services, invited_at FROM client_invites WHERE applied_user_id IS NULL ORDER BY invited_at DESC`
  ]);
  return {
    clients: rows.map(row => {
      const own = items.filter(i => i.user_id === row.user_id);
      const state = toState(row, owners.filter(o => o.user_id === row.user_id), own);
      const { done, total, open } = stats(state);
      const list = ID_ORDER.map(id => {
        const saved = own.find(i => i.item_id === id);
        return { id, label: ITEMS[id].label, status: status(state, id), note: saved?.note || "", hasFile: !!saved?.has_file, fileName: saved?.file_name || "" };
      });
      return {
        id: row.user_id, name: row.company_name || row.user_name || row.user_email, email: row.user_email, phone: row.phone || "",
        services: SERVICES.filter(n => services.some(s => s.user_id === row.user_id && s.service === n)),
        done, total, clientOpen: open.length, teamOpen: list.filter(i => i.status === "review" || i.status === "team").length,
        completed: !!row.completed_at, started: row.created_at || row.updated_at, items: list
      };
    }),
    invites: invites.map(i => ({ id: i.id, email: i.email, companyName: i.company_name, contactName: i.contact_name, phone: i.phone, services: i.services, invitedAt: i.invited_at }))
  };
}

export async function actOnItem(sql, viewer, userId, itemId, action, note) {
  requireAdmin(viewer);
  if (!UUID.test(String(userId)) || !Object.hasOwn(ITEMS, itemId)) throw bad("Unknown checklist item.");
  const [client] = await sql`SELECT u.email FROM onboarding o JOIN neon_auth."user" u ON u.id = o.user_id WHERE o.user_id = ${userId}`;
  if (!client) throw new ProfileError(404, "Client not found.");
  if (action !== "accept" && action !== "ask") throw bad("Unknown action.");
  const ask = action === "ask";
  const reason = ask ? text(note, 1000) : null;
  if (ask && !reason) throw bad("Tell the client what you need.");
  await sql`
    INSERT INTO onboarding_items (user_id, item_id, status, note) VALUES (${userId}, ${itemId}, ${ask ? "todo" : "done"}, ${reason})
    ON CONFLICT (user_id, item_id) DO UPDATE SET status = EXCLUDED.status, note = COALESCE(EXCLUDED.note, onboarding_items.note), updated_at = now()`;
  return { email: client.email, label: ITEMS[itemId].label, note: reason };
}

export async function createInvite(sql, viewer, data) {
  requireAdmin(viewer);
  const invite = {
    email: text(data.email, 254).toLowerCase(), companyName: text(data.companyName), contactName: text(data.contactName),
    phone: text(data.phone, 50), assignedTo: text(data.assignedTo, 36) || null, fee: text(data.fee, 20).replace(/,/g, "") || null,
    services: SERVICES.filter(s => Array.isArray(data.services) && data.services.includes(s))
  };
  if (!invite.companyName || !invite.contactName) throw bad("Enter the company name and contact person.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invite.email)) throw bad("Enter a valid email address.");
  if (!invite.services.length) throw bad("Tick at least one service.");
  if (invite.fee && !/^\d{1,9}(\.\d{1,2})?$/.test(invite.fee)) throw bad("Fee must be a number.");
  if (invite.assignedTo) {
    const [staff] = UUID.test(invite.assignedTo) ? await sql`SELECT 1 FROM neon_auth."user" WHERE id = ${invite.assignedTo} AND role = 'admin'` : [];
    if (!staff) throw bad("Choose a TeraKira team member.");
  }
  const [existing] = await sql`SELECT 1 FROM neon_auth."user" WHERE lower(email) = ${invite.email}`;
  if (existing) throw bad("Someone with this email already has an account.");
  await sql`
    INSERT INTO client_invites (email, company_name, contact_name, phone, services, assigned_to, fee)
    VALUES (${invite.email}, ${invite.companyName}, ${invite.contactName}, ${invite.phone}, ${invite.services}, ${invite.assignedTo}, ${invite.fee})
    ON CONFLICT (email) DO UPDATE SET company_name = EXCLUDED.company_name, contact_name = EXCLUDED.contact_name, phone = EXCLUDED.phone,
      services = EXCLUDED.services, assigned_to = EXCLUDED.assigned_to, fee = EXCLUDED.fee, invited_at = now(), applied_user_id = NULL`;
  return invite;
}
