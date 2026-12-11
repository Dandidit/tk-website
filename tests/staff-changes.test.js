import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStaffChange } from "../lib/staff-changes.js";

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
