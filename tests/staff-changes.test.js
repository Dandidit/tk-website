import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStaffChange, listAllStaffChanges, staffChangeFile } from "../lib/staff-changes.js";

const U = "11111111-1111-1111-1111-111111111111";
const ok = { type: "Resignation", employee: " Aina ", effectiveOn: "2026-12-31", details: "Last day" };
const rejects = (data, message) => assert.throws(() => parseStaffChange(data, U), e => e.status === 400 && message.test(e.message));

test("valid input is cleaned up", () => {
  assert.deepEqual(parseStaffChange(ok, U), { type: "Resignation", employee: "Aina", effectiveOn: "2026-12-31", details: "Last day", fileName: null, filePath: null });
});
test("unknown change type is refused", () => rejects({ ...ok, type: "Promotion" }, /type of change/i));
test("missing employee is refused", () => rejects({ ...ok, employee: "  " }, /employee/i));
test("impossible date is refused", () => rejects({ ...ok, effectiveOn: "2026-02-30" }, /date/i));
test("a file belonging to someone else is refused", () => rejects({ ...ok, fileName: "a.pdf", filePath: "bank-statements/22222222-2222-2222-2222-222222222222/a.pdf" }, /file/i));
test("the user's own file is accepted", () => {
  assert.equal(parseStaffChange({ ...ok, fileName: "a.pdf", filePath: `bank-statements/${U}/a.pdf` }, U).filePath, `bank-statements/${U}/a.pdf`);
});

// A stand-in for the Neon tagged-template client that returns fixed rows.
const db = rows => async () => rows;
const row = { id: "33333333-3333-3333-3333-333333333333", user_id: U, client: "Acme Sdn Bhd", change_type: "Resignation", employee: "Aina", effective_on: "2026-12-31", details: "", file_name: "letter.pdf", file_path: `bank-statements/${U}/letter.pdf`, created_at: "2026-12-11T00:00:00Z" };

test("only an admin can list everyone's staff changes", async () => {
  await assert.rejects(listAllStaffChanges(db([row]), { id: U, role: "user" }), e => e.status === 403);
});
test("the admin list names the client and does not expose the storage path", async () => {
  const [item] = await listAllStaffChanges(db([row]), { role: "admin" });
  assert.equal(item.client, "Acme Sdn Bhd");
  assert.equal(item.fileName, "letter.pdf");
  assert.ok(!JSON.stringify(item).includes("bank-statements/"));
});
test("an attachment opens for the admin and its owner, not for another client", async () => {
  assert.equal((await staffChangeFile(db([row]), { role: "admin" }, row.id)).name, "letter.pdf");
  assert.equal((await staffChangeFile(db([row]), { id: U, role: "user" }, row.id)).path, row.file_path);
  await assert.rejects(staffChangeFile(db([row]), { id: "someone-else", role: "user" }, row.id), e => e.status === 404);
});
test("a missing or malformed attachment id is not found", async () => {
  await assert.rejects(staffChangeFile(db([]), { role: "admin" }, row.id), e => e.status === 404);
  await assert.rejects(staffChangeFile(db([row]), { role: "admin" }, "nope"), e => e.status === 404);
});
