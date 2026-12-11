import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, dataTable, deadlineList, isNewClient, serviceDeadlines } from "../js/portal-render.js";

test("emptyState escapes its text", () => {
  const html = emptyState({ title: "<b>", text: "x" });
  assert.ok(html.includes("&lt;b&gt;"));
  assert.ok(!html.includes("<b>"));
});

test("emptyState action button navigates to a view", () => {
  assert.match(emptyState({ title: "a", text: "b", action: { label: "Upload", view: "docs" } }), /data-go="docs"[^>]*>Upload</);
});

test("dataTable escapes headers, keeps cell HTML and labels cells", () => {
  const html = dataTable(["A<"], [["<em>1</em>"]]);
  assert.ok(html.includes("A&lt;"));
  assert.ok(html.includes('<td data-label="A&lt;"><em>1</em></td>'));
});

test("deadlineList sorts, drops past and done items, caps at four", () => {
  const items = ["12-09", "12-04", "12-07", "12-05", "12-08", "12-06"].map(d => ({ date: `2026-${d}`, title: `t${d}` }));
  items.push({ date: "2026-11-01", title: "past-done", done: true }, { date: "2026-12-02", title: "future-done", done: true });
  const html = deadlineList(items, "2026-12-01");
  assert.deepEqual([...html.matchAll(/t12-\d\d/g)].map(m => m[0]), ["t12-04", "t12-05", "t12-06", "t12-07"]);
  assert.ok(!html.includes("done"));
});

test("deadlineList keeps an overdue open item and marks it", () => {
  assert.match(deadlineList([{ date: "2026-11-01", title: "late" }], "2026-12-01"), /overdue[\s\S]*late/);
});

test("deadlineList says so when nothing is due", () => {
  assert.match(deadlineList([], "2026-12-01"), /No deadlines yet/);
});

test("isNewClient is true only when there is truly nothing yet", () => {
  const blank = { completed: false, events: [], statements: [], reviews: [], filings: [], failed: false };
  assert.equal(isNewClient(blank), true);
  assert.equal(isNewClient({ ...blank, completed: true }), false);
  assert.equal(isNewClient({ ...blank, statements: [{}] }), false);
  assert.equal(isNewClient({ ...blank, filings: [{}] }), false);
});

test("isNewClient is false when data failed to load, so an outage does not look like a new account", () => {
  assert.equal(isNewClient({ completed: false, events: [], statements: [], reviews: [], filings: [], failed: true }), false);
});

test("serviceDeadlines sorts calendar items into their service", () => {
  const item = (type, label, service) => ({ date: "2026-12-20", type, label, ev: { service }, done: false });
  const items = [item("bookkeeping", "books"), item("deadline", "filing"), item("deadline", "epf", "Payroll"), item("deadline", "sst", "Tax"), item("appointment", "call"), { ...item("bookkeeping", "report"), report: true }];
  const names = s => serviceDeadlines(items, s).map(d => d.title);
  assert.deepEqual(names("bookkeeping"), ["books", "report"]);
  assert.deepEqual(names("tax"), ["filing", "sst"]);
  assert.deepEqual(names("payroll"), ["epf"]);
  assert.deepEqual(names("esg"), []);
});
