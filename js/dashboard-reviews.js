// "For your review": the client accepts or rejects documents TeraKira has sent.
import { apiFetch } from "./api.js";
import { esc, day, openFile } from "./ui.js";
import { emptyState } from "./portal-render.js";

const API = "/api/client?action=reviews";

export function initReviews({ clientId, readOnly, onChange }) {
  const root = document.getElementById("reviews-list");
  let reviews = [], tab = "open", rejecting = null;

  function render() {
    const open = reviews.filter(r => r.status === "Waiting"), done = reviews.filter(r => r.status !== "Waiting");
    const badge = document.getElementById("badge-reviews");
    badge.textContent = open.length;
    badge.hidden = !open.length;
    document.getElementById("reviews-open-tab").textContent = `Waiting for you (${open.length})`;
    document.getElementById("reviews-done-tab").textContent = `Reviewed (${done.length})`;
    document.querySelectorAll("[data-review-tab]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.reviewTab === tab)));
    const rows = tab === "open" ? open : done;
    root.innerHTML = rows.length ? rows.map(r => `<article class="card review-card" data-id="${r.id}">
      <div class="review-head"><div><strong>${esc(r.fileName)}</strong><small class="muted">${esc(r.service)} · sent by ${esc(r.sentBy)} on ${day(r.sentAt)}</small></div>
        <span class="state state-${r.status.toLowerCase()}">${r.status === "Waiting" ? (r.dueOn ? `Review by ${day(r.dueOn)}` : "Waiting") : `${r.status} ${day(r.answeredAt)}`}</span></div>
      ${r.message ? `<p>“${esc(r.message)}”</p>` : ""}
      ${r.comment ? `<p class="muted">Your comment: ${esc(r.comment)}</p>` : ""}
      <div class="review-actions"><button class="button button-outline" type="button" data-act="file">Open file</button>
      ${r.status === "Waiting" && !readOnly && rejecting !== r.id ? '<button class="button button-primary" type="button" data-act="accept">Accept</button><button class="button button-outline" type="button" data-act="reject">Reject</button>' : ""}</div>
      ${rejecting === r.id ? `<form class="review-reject"><label>What needs to change? (required)<textarea rows="3" required></textarea></label>
        <div class="review-actions"><button class="button button-primary" type="submit">Send rejection</button><button class="button button-outline" type="button" data-act="cancel">Cancel</button></div></form>` : ""}
    </article>`).join("") : `<section class="card">${emptyState(tab === "open"
      ? { title: "Nothing to review", text: "When TeraKira sends you something to accept, it appears here and we email you." }
      : { title: "Nothing reviewed yet", text: "What you accept or reject is kept here." })}</section>`;
  }

  async function load() {
    try {
      const all = await apiFetch(API);
      reviews = clientId ? all.filter(r => r.userId === clientId) : all;
      render();
      onChange(reviews.filter(r => r.status === "Waiting"));
    } catch (error) {
      root.innerHTML = `<p class="muted">${esc(error.message || "Could not load documents to review.")}</p>`;
    }
  }

  async function answer(id, decision, comment, button) {
    button.disabled = true;
    try {
      await apiFetch(`${API}&id=${id}`, { method: "PUT", body: JSON.stringify({ decision, comment }) });
      rejecting = null;
      await load();
    } catch (error) { alert(error.message); button.disabled = false; }
  }

  document.querySelectorAll("[data-review-tab]").forEach(b => b.addEventListener("click", () => { tab = b.dataset.reviewTab; render(); }));
  root.addEventListener("click", event => {
    const button = event.target.closest("[data-act]");
    if (!button) return;
    const id = button.closest("[data-id]").dataset.id;
    if (button.dataset.act === "file") openFile(`${API}&id=${id}`, button);
    if (button.dataset.act === "accept" && confirm("Accept this document?")) answer(id, "Accepted", "", button);
    if (button.dataset.act === "reject") { rejecting = id; render(); root.querySelector("textarea").focus(); }
    if (button.dataset.act === "cancel") { rejecting = null; render(); }
  });
  root.addEventListener("submit", event => {
    event.preventDefault();
    const form = event.target;
    answer(form.closest("[data-id]").dataset.id, "Rejected", form.querySelector("textarea").value, form.querySelector('[type="submit"]'));
  });
  return load();
}
