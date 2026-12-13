import assert from "node:assert/strict";
import { selectSchedulerContext } from "../src/lib/aiSchedulerPrivacy";
import { fromRiyadhDateTime, riyadhDayKey, riyadhParts } from "../src/lib/riyadhTime";

const cases = Array.from({ length: 200 }, (_, i) => ({
  id: `case-${i + 1}`,
  label: i === 72 ? "مطالبة شركة النور" : `قضية تجريبية ${i + 1}`,
  caseNumber: i === 72 ? "1446-7788" : `C-${i + 1}`,
  clientId: `client-${i + 1}`,
}));
const clients = Array.from({ length: 200 }, (_, i) => ({
  id: `client-${i + 1}`,
  label: i === 41 ? "شركة النور للتجارة" : `عميل تجريبي ${i + 1}`,
}));

const general = selectSchedulerContext("ما هي مواعيدي اليوم؟", cases, clients);
assert.equal(general.cases.length, 0, "السؤال العام يجب ألا يرسل قضايا");
assert.equal(general.clients.length, 0, "السؤال العام يجب ألا يرسل عملاء");

const byCaseNumber = selectSchedulerContext("أضف جلسة للقضية رقم 1446-7788 غداً", cases, clients);
assert.deepEqual(byCaseNumber.cases.map((item) => item.id), ["case-73"]);
assert.equal(byCaseNumber.clients.length, 0);

const byClientName = selectSchedulerContext("اجتماع مع شركة النور للتجارة الساعة 10", cases, clients);
assert.deepEqual(byClientName.clients.map((item) => item.id), ["client-42"]);
assert.equal(byClientName.cases.length, 0);

const ambiguousClients = [
  { id: "a", label: "أحمد محمد" },
  { id: "b", label: "أحمد علي" },
];
const ambiguous = selectSchedulerContext("اجتماع مع أحمد غداً", [], ambiguousClients);
assert.equal(ambiguous.clients.length, 0, "الاسم الملتبس لا يرسل عدة سجلات خاصة");

const tenRiyadh = fromRiyadhDateTime("2026-12-13", "10:00");
assert.equal(tenRiyadh.toISOString(), "2026-12-13T07:00:00.000Z");
assert.equal(riyadhParts(tenRiyadh).hour, 10);
assert.equal(riyadhDayKey("2026-12-12T21:30:00.000Z"), "2026-12-13");
assert.ok(Number.isNaN(fromRiyadhDateTime("2026-02-30", "10:00").getTime()));

console.log("AI scheduler privacy/timezone checks passed (fake data only).");
