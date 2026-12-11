// Pure HTML builders for the client portal. No DOM access, so they can be tested with node.
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);

export function emptyState({ title, text, action }) {
  const button = action ? `<button type="button" class="button button-primary" data-go="${esc(action.view)}">${esc(action.label)}</button>` : "";
  return `<div class="empty-state"><strong>${esc(title)}</strong><p>${esc(text)}</p>${button}</div>`;
}

// Cells are ready-made HTML; headers are plain text and double as labels on narrow screens.
export function dataTable(headers, rows) {
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${headers.map(h => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead>` +
    `<tbody>${rows.map(r => `<tr>${r.map((cell, i) => `<td data-label="${esc(headers[i])}">${cell}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

const shortDay = d => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function deadlineList(items, today) {
  const open = items.filter(i => !i.done).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  if (!open.length) return '<p class="muted">No deadlines yet.</p>';
  return `<ul class="deadline-list">${open.map(i => `<li class="${i.date < today ? "overdue" : ""}"><span class="deadline-date">${shortDay(i.date)}</span><span>${esc(i.title)}</span></li>`).join("")}</ul>`;
}

// Nothing set up yet: show the getting-started version of Home. A failed load must not count.
export function isNewClient({ completed, events, statements, reviews, filings, failed }) {
  return !failed && !completed && !events.length && !statements.length && !reviews.length && !filings.length;
}

// Which calendar items belong on a service page. Deadlines with no service are tax filings.
export function serviceDeadlines(items, service) {
  const serviceOf = i => i.type === "bookkeeping" ? "bookkeeping"
    : i.type !== "deadline" ? "" : /payroll/i.test(i.ev?.service) ? "payroll" : /book/i.test(i.ev?.service) ? "bookkeeping" : "tax";
  return items.filter(i => serviceOf(i) === service).map(i => ({ date: i.date, title: i.label, done: i.done }));
}
