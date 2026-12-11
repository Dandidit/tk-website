// Client profile: validation, loading and saving. `sql` is the neon() tagged template.

export const ENTITY_TYPES = ["Sole proprietorship", "Partnership", "Sdn Bhd", "LLP"];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const OWNER_ROLES = ["Director and shareholder", "Director", "Shareholder"];
export const SERVICES = ["Bookkeeping", "Tax", "Payroll", "ESG"];
const PLANS = ["Monthly", "Yearly"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ProfileError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = message => new ProfileError(400, message);

const text = (v, max = 200) => String(v ?? "").trim().slice(0, max);
function oneOf(v, list, label) {
  const s = text(v);
  if (s && !list.includes(s)) throw bad(`Choose a valid ${label}.`);
  return s;
}
function isoDate(v, label) {
  const s = text(v);
  if (!s) return "";
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw bad(`${label} is not a valid date.`);
  return s;
}
function amount(v, label, max = 9999999999) {
  const s = text(v).replace(/,/g, "");
  if (!s) return "";
  const n = Number(s);
  if (!/^\d+(\.\d{1,2})?$/.test(s) || n > max) throw bad(`${label} must be a number, for example 1500.00.`);
  return n.toFixed(2);
}
function email(v) {
  const s = text(v, 254);
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad("Enter a valid email address.");
  return s;
}
const nul = v => (v === "" ? null : v);

const LABELS = {
  legalName: "Legal name", entityType: "Entity type", ssmNo: "SSM registration no.", oldSsmNo: "Old SSM no.",
  incorporatedOn: "Date of incorporation", financialYearEnd: "Financial year end", businessNature: "Nature of business",
  msicCode: "MSIC code", paidUpCapital: "Paid-up capital",
  tin: "Income tax no.", employerNo: "Employer no.", epfNo: "EPF employer no.", socsoNo: "SOCSO employer no.",
  sstNo: "SST registration no.", einvoiceStart: "e-Invoice start date",
  registeredAddress: "Registered address", businessAddress: "Business address", officePhone: "Office phone",
  companyEmail: "Company email", website: "Website"
};

const FIELDS = {
  company: d => {
    const msic = text(d.msicCode);
    if (msic && !/^\d{5}$/.test(msic)) throw bad("MSIC code must be 5 digits.");
    return {
      legalName: text(d.legalName), entityType: oneOf(d.entityType, ENTITY_TYPES, "entity type"),
      ssmNo: text(d.ssmNo, 50), oldSsmNo: text(d.oldSsmNo, 50),
      incorporatedOn: isoDate(d.incorporatedOn, "Date of incorporation"),
      financialYearEnd: oneOf(d.financialYearEnd, MONTHS, "month"),
      businessNature: text(d.businessNature, 500), msicCode: msic,
      paidUpCapital: amount(d.paidUpCapital, "Paid-up capital")
    };
  },
  tax: d => ({
    tin: text(d.tin, 100), employerNo: text(d.employerNo, 50), epfNo: text(d.epfNo, 50),
    socsoNo: text(d.socsoNo, 50), sstNo: text(d.sstNo, 50),
    einvoiceStart: isoDate(d.einvoiceStart, "e-Invoice start date")
  }),
  contact: d => ({
    registeredAddress: text(d.registeredAddress, 2000), businessAddress: text(d.businessAddress, 2000),
    officePhone: text(d.officePhone, 50), companyEmail: email(d.companyEmail), website: text(d.website, 300)
  })
};

async function readRecord(sql, userId) {
  const [[o = {}], [p = {}]] = await Promise.all([
    sql`SELECT company_name, entity_type, ssm_number, tin, registered_address, phone, email, financial_year_end
        FROM onboarding WHERE user_id = ${userId}`,
    sql`SELECT old_ssm_number, incorporated_on::text AS incorporated_on, business_nature, msic_code,
          paid_up_capital::text AS paid_up_capital, employer_no, epf_no, socso_no, sst_no,
          einvoice_start::text AS einvoice_start, business_address, website, login_phone,
          assigned_to, client_since::text AS client_since
        FROM client_profiles WHERE user_id = ${userId}`
  ]);
  const s = v => v ?? "";
  return {
    company: {
      legalName: s(o.company_name), entityType: s(o.entity_type), ssmNo: s(o.ssm_number), oldSsmNo: s(p.old_ssm_number),
      incorporatedOn: s(p.incorporated_on), financialYearEnd: s(o.financial_year_end), businessNature: s(p.business_nature),
      msicCode: s(p.msic_code), paidUpCapital: s(p.paid_up_capital)
    },
    tax: {
      tin: s(o.tin), employerNo: s(p.employer_no), epfNo: s(p.epf_no), socsoNo: s(p.socso_no),
      sstNo: s(p.sst_no), einvoiceStart: s(p.einvoice_start)
    },
    contact: {
      registeredAddress: s(o.registered_address), businessAddress: s(p.business_address),
      officePhone: s(o.phone), companyEmail: s(o.email), website: s(p.website)
    },
    team: { assignedTo: s(p.assigned_to), clientSince: s(p.client_since) },
    login: { phone: s(p.login_phone) }
  };
}

const readOwners = async (sql, userId) => (await sql`
  SELECT name, role, id_number, ownership_pct::text AS pct, appointed_on::text AS appointed_on
  FROM onboarding_owners WHERE user_id = ${userId} ORDER BY created_at, id`
).map(r => ({ name: r.name, role: r.role || "", idNumber: r.id_number || "", sharesPct: String(Number(r.pct)), appointedOn: r.appointed_on || "" }));

const readBanks = async (sql, userId) => (await sql`
  SELECT id, bank_name, account_name, last4, nickname FROM bank_accounts WHERE user_id = ${userId} ORDER BY created_at, id`
).map(r => ({ id: r.id, bankName: r.bank_name, accountName: r.account_name, accountNo: r.last4, usedFor: r.nickname }));

const readServices = async (sql, userId) => {
  const rows = await sql`SELECT service, plan, fee::text AS fee, active FROM client_services WHERE user_id = ${userId}`;
  return SERVICES.map(service => {
    const r = rows.find(x => x.service === service);
    return { service, active: !!r?.active, plan: r?.plan || "Monthly", fee: r?.fee || "" };
  });
};

async function requireTarget(sql, viewer, userId) {
  if (viewer.role !== "admin" && viewer.id !== userId) throw new ProfileError(403, "You can only open your own profile.");
  const [user] = UUID.test(userId) ? await sql`SELECT id, name, email, role FROM neon_auth."user" WHERE id = ${userId}` : [];
  if (!user) throw new ProfileError(404, "Client not found.");
  return user;
}

export async function loadProfile(sql, viewer, userId) {
  const user = await requireTarget(sql, viewer, userId);
  const isAdmin = viewer.role === "admin";
  const [record, owners, banks, services, [xero], updatedRows] = await Promise.all([
    readRecord(sql, userId), readOwners(sql, userId), readBanks(sql, userId), readServices(sql, userId),
    sql`SELECT tenant_id, tenant_name FROM xero_client_mappings WHERE client_id = ${userId}`,
    sql`SELECT section, max(created_at) AS at FROM profile_changes WHERE user_id = ${userId} GROUP BY section`
  ]);
  const out = {
    user: { id: user.id, name: user.name, email: user.email },
    viewer: { isAdmin, isSelf: viewer.id === userId },
    company: record.company, tax: record.tax, contact: record.contact, login: record.login,
    owners, banks,
    services: isAdmin ? services : services.map(({ fee, ...rest }) => rest),
    xero: { tenantId: xero?.tenant_id || "", tenantName: xero?.tenant_name || "" },
    updated: Object.fromEntries(updatedRows.map(r => [r.section, r.at]))
  };
  if (!isAdmin) return out;

  const [staff, history] = await Promise.all([
    sql`SELECT id, name FROM neon_auth."user" WHERE role = 'admin' ORDER BY name`,
    sql`SELECT c.created_at, c.summary, c.changed_by, c.user_id, u.name
        FROM profile_changes c LEFT JOIN neon_auth."user" u ON u.id = c.changed_by
        WHERE c.user_id = ${userId} ORDER BY c.created_at DESC LIMIT 100`
  ]);
  return {
    ...out,
    team: record.team,
    staff,
    history: history.map(h => ({
      date: h.created_at,
      changedBy: `${h.name || "Removed user"}${h.changed_by === h.user_id ? " (client)" : ""}`,
      summary: h.summary
    }))
  };
}

const logChange = (sql, userId, viewer, section, summary) =>
  sql`INSERT INTO profile_changes (user_id, changed_by, section, summary) VALUES (${userId}, ${viewer.id}, ${section}, ${summary})`;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Each section writes only its own columns, so saving one never overwrites another.
const WRITERS = {
  company: (sql, id, v) => [
    sql`INSERT INTO onboarding (user_id, company_name, entity_type, ssm_number, financial_year_end)
        VALUES (${id}, ${v.legalName}, ${v.entityType}, ${v.ssmNo}, ${v.financialYearEnd})
        ON CONFLICT (user_id) DO UPDATE SET company_name = EXCLUDED.company_name, entity_type = EXCLUDED.entity_type,
          ssm_number = EXCLUDED.ssm_number, financial_year_end = EXCLUDED.financial_year_end, updated_at = now()`,
    sql`INSERT INTO client_profiles (user_id, old_ssm_number, incorporated_on, business_nature, msic_code, paid_up_capital)
        VALUES (${id}, ${v.oldSsmNo}, ${nul(v.incorporatedOn)}, ${v.businessNature}, ${v.msicCode}, ${nul(v.paidUpCapital)})
        ON CONFLICT (user_id) DO UPDATE SET old_ssm_number = EXCLUDED.old_ssm_number, incorporated_on = EXCLUDED.incorporated_on,
          business_nature = EXCLUDED.business_nature, msic_code = EXCLUDED.msic_code, paid_up_capital = EXCLUDED.paid_up_capital`
  ],
  tax: (sql, id, v) => [
    sql`INSERT INTO onboarding (user_id, tin) VALUES (${id}, ${v.tin})
        ON CONFLICT (user_id) DO UPDATE SET tin = EXCLUDED.tin, updated_at = now()`,
    sql`INSERT INTO client_profiles (user_id, employer_no, epf_no, socso_no, sst_no, einvoice_start)
        VALUES (${id}, ${v.employerNo}, ${v.epfNo}, ${v.socsoNo}, ${v.sstNo}, ${nul(v.einvoiceStart)})
        ON CONFLICT (user_id) DO UPDATE SET employer_no = EXCLUDED.employer_no, epf_no = EXCLUDED.epf_no,
          socso_no = EXCLUDED.socso_no, sst_no = EXCLUDED.sst_no, einvoice_start = EXCLUDED.einvoice_start`
  ],
  contact: (sql, id, v) => [
    sql`INSERT INTO onboarding (user_id, registered_address, phone, email)
        VALUES (${id}, ${v.registeredAddress}, ${v.officePhone}, ${v.companyEmail})
        ON CONFLICT (user_id) DO UPDATE SET registered_address = EXCLUDED.registered_address,
          phone = EXCLUDED.phone, email = EXCLUDED.email, updated_at = now()`,
    sql`INSERT INTO client_profiles (user_id, business_address, website) VALUES (${id}, ${v.businessAddress}, ${v.website})
        ON CONFLICT (user_id) DO UPDATE SET business_address = EXCLUDED.business_address, website = EXCLUDED.website`
  ]
};

async function saveFields(sql, viewer, userId, section, data) {
  const current = (await readRecord(sql, userId))[section];
  // Fields left out of the request keep their current value.
  const next = FIELDS[section]({ ...current, ...data });
  const changed = Object.keys(next).filter(k => next[k] !== current[k]);
  if (!changed.length) return;
  await sql.transaction([
    ...WRITERS[section](sql, userId, next),
    logChange(sql, userId, viewer, section, changed.map(k => LABELS[k]).join(", "))
  ]);
}

async function saveOwners(sql, viewer, userId, data) {
  if (!Array.isArray(data.owners) || data.owners.length > 50) throw bad("Send a list of up to 50 people.");
  const owners = [];
  for (const raw of data.owners) {
    const o = {
      name: text(raw?.name), role: oneOf(raw?.role, OWNER_ROLES, "role"), idNumber: text(raw?.idNumber, 50),
      sharesPct: String(Number(amount(raw?.sharesPct, "Shares %", 100))), appointedOn: isoDate(raw?.appointedOn, "Appointed date")
    };
    if (!o.name) {
      if (o.idNumber || Number(o.sharesPct) || o.appointedOn) throw bad("Enter a name for each person.");
      continue;
    }
    owners.push(o);
  }
  if (Math.round(owners.reduce((a, o) => a + Number(o.sharesPct), 0) * 100) > 10000) throw bad("Shares add up to more than 100%.");
  if (same(owners, await readOwners(sql, userId))) return;
  await sql.transaction([
    sql`DELETE FROM onboarding_owners WHERE user_id = ${userId}`,
    // created_at is offset per row so the list keeps the order it was entered in.
    ...owners.map((o, i) => sql`
      INSERT INTO onboarding_owners (user_id, name, ownership_pct, role, id_number, appointed_on, created_at)
      VALUES (${userId}, ${o.name}, ${o.sharesPct}, ${nul(o.role)}, ${o.idNumber}, ${nul(o.appointedOn)}, now() + ${i} * interval '1 millisecond')`),
    logChange(sql, userId, viewer, "owners", "Directors and shareholders")
  ]);
}

async function saveBanks(sql, viewer, userId, data) {
  if (!Array.isArray(data.accounts) || data.accounts.length > 30) throw bad("Send a list of up to 30 accounts.");
  const current = await readBanks(sql, userId);
  const accounts = data.accounts.map(raw => {
    const a = {
      id: text(raw?.id), bankName: text(raw?.bankName, 60), accountName: text(raw?.accountName, 100),
      accountNo: text(raw?.accountNo), usedFor: text(raw?.usedFor, 60)
    };
    if (a.id && !current.some(c => c.id === a.id)) throw bad("That bank account no longer exists. Reload the page.");
    if (!a.usedFor) throw bad("Fill in “Used for” on each bank account.");
    if (!/^\d{4}$/.test(a.accountNo)) throw bad("Account no. must be the last 4 digits.");
    return a;
  });
  if (same(accounts, current)) return;
  const kept = new Set(accounts.map(a => a.id).filter(Boolean));
  await sql.transaction([
    ...current.filter(c => !kept.has(c.id)).map(c => sql`DELETE FROM bank_accounts WHERE id = ${c.id} AND user_id = ${userId}`),
    ...accounts.map((a, i) => a.id
      ? sql`UPDATE bank_accounts SET bank_name = ${a.bankName}, account_name = ${a.accountName}, last4 = ${a.accountNo}, nickname = ${a.usedFor}
            WHERE id = ${a.id} AND user_id = ${userId}`
      : sql`INSERT INTO bank_accounts (user_id, bank_name, account_name, last4, nickname, created_at)
            VALUES (${userId}, ${a.bankName}, ${a.accountName}, ${a.accountNo}, ${a.usedFor}, now() + ${i} * interval '1 millisecond')`),
    logChange(sql, userId, viewer, "banks", "Bank accounts")
  ]);
}

async function saveServices(sql, viewer, userId, data) {
  if (viewer.role !== "admin") throw new ProfileError(403, "Only TeraKira can change services.");
  const record = await readRecord(sql, userId);
  const current = await readServices(sql, userId);
  const assignedTo = text(data.assignedTo);
  if (assignedTo) {
    const [staff] = UUID.test(assignedTo) ? await sql`SELECT 1 FROM neon_auth."user" WHERE id = ${assignedTo} AND role = 'admin'` : [];
    if (!staff) throw bad("Choose a TeraKira team member.");
  }
  const clientSince = isoDate(data.clientSince, "Client since");
  const incoming = Array.isArray(data.services) ? data.services : [];
  const services = current.map(c => {
    const s = incoming.find(x => x?.service === c.service);
    return s ? { service: c.service, active: !!s.active, plan: oneOf(s.plan, PLANS, "plan") || "Monthly", fee: amount(s.fee, `${c.service} fee`) } : c;
  });
  const changed = [];
  if (assignedTo !== record.team.assignedTo) changed.push("Assigned to");
  if (clientSince !== record.team.clientSince) changed.push("Client since");
  services.forEach((s, i) => { if (!same(s, current[i])) changed.push(`${s.service} service`); });
  if (!changed.length) return;
  await sql.transaction([
    sql`INSERT INTO client_profiles (user_id, assigned_to, client_since) VALUES (${userId}, ${nul(assignedTo)}, ${nul(clientSince)})
        ON CONFLICT (user_id) DO UPDATE SET assigned_to = EXCLUDED.assigned_to, client_since = EXCLUDED.client_since`,
    ...services.map(s => sql`
      INSERT INTO client_services (user_id, service, plan, fee, active) VALUES (${userId}, ${s.service}, ${s.plan}, ${nul(s.fee)}, ${s.active})
      ON CONFLICT (user_id, service) DO UPDATE SET plan = EXCLUDED.plan, fee = EXCLUDED.fee, active = EXCLUDED.active`),
    logChange(sql, userId, viewer, "services", changed.join(", "))
  ]);
}

async function saveLogin(sql, viewer, userId, data) {
  if (viewer.id !== userId) throw new ProfileError(403, "Only the account owner can change login details.");
  const name = text(data.name, 100);
  const phone = text(data.phone, 50);
  if (!name) throw bad("Enter your name.");
  const [user] = await sql`SELECT name FROM neon_auth."user" WHERE id = ${userId}`;
  const record = await readRecord(sql, userId);
  const changed = [];
  if (name !== user.name) changed.push("Contact name");
  if (phone !== record.login.phone) changed.push("Contact phone");
  if (!changed.length) return;
  await sql.transaction([
    sql`UPDATE neon_auth."user" SET name = ${name}, "updatedAt" = now() WHERE id = ${userId}`,
    sql`INSERT INTO client_profiles (user_id, login_phone) VALUES (${userId}, ${phone})
        ON CONFLICT (user_id) DO UPDATE SET login_phone = EXCLUDED.login_phone`,
    logChange(sql, userId, viewer, "login", changed.join(", "))
  ]);
}

export async function saveSection(sql, viewer, userId, section, data = {}) {
  await requireTarget(sql, viewer, userId);
  if (Object.hasOwn(FIELDS, section)) return saveFields(sql, viewer, userId, section, data);
  if (section === "owners") return saveOwners(sql, viewer, userId, data);
  if (section === "banks") return saveBanks(sql, viewer, userId, data);
  if (section === "services") return saveServices(sql, viewer, userId, data);
  if (section === "login") return saveLogin(sql, viewer, userId, data);
  throw bad("Unknown section.");
}

// The onboarding wizard only knows name and share %, so carry the other details over by name.
export async function replaceOnboardingOwners(sql, userId, holders) {
  const before = await readOwners(sql, userId);
  await sql.transaction([
    sql`DELETE FROM onboarding_owners WHERE user_id = ${userId}`,
    ...holders.filter(h => h.name).map((h, i) => {
      const old = before.find(o => o.name === h.name);
      return sql`
        INSERT INTO onboarding_owners (user_id, name, ownership_pct, role, id_number, appointed_on, created_at)
        VALUES (${userId}, ${h.name}, ${h.ownership_pct}, ${nul(old?.role || "")}, ${old?.idNumber || ""}, ${nul(old?.appointedOn || "")}, now() + ${i} * interval '1 millisecond')`;
    })
  ]);
}
