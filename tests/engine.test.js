import test from "node:test";
import assert from "node:assert/strict";

import {
  splitNotices,
  dedupeNotices,
  analyzeNotices,
  sortNotices,
  buildDigest,
  buildICS,
  extractDeadline,
} from "../js/engine.js";

const NOW = new Date(2026, 11, 9, 10, 30); // 9 Dec 2026, local time

test("splits blank-line separated notices", () => {
  const raw = "Exam fee last date is 12/12/2026.\n\nHoliday on 15 December 2026.\n\nLibrary workshop on 20 Dec.";
  assert.equal(splitNotices(raw).length, 3);
});

test("parses WhatsApp-style forwards", () => {
  const raw = [
    "[09/12/2026, 9:41:02 AM] Rahul: Semester exam fee last date is 12/12/2026. Pay now.",
    "[09/12/2026, 9:43:10 AM] Priya: College holiday on 15 Dec 2026.",
    "[09/12/2026, 9:44:22 AM] Rahul: Semester exam fee last date is 12/12/2026. Pay now.",
  ].join("\n");
  const notices = splitNotices(raw);
  assert.equal(notices.length, 3);
  assert.ok(notices[0].includes("Semester exam fee"));
  assert.ok(!notices[0].includes("Rahul:"));
});

test("removes exact and near duplicate forwards", () => {
  const chunks = [
    "Semester 5 exam fee payment last date is 14/12/2026. A late fee of Rs 200 applies after the deadline.",
    "Forwarded as received\nSemester 5 exam fee payment last date is 14/12/2026. A late fee of Rs 200 applies after the deadline. Please forward to all students.",
    "Campus placement drive for TCS on 18 December 2026. Register before 16/12/2026.",
  ];
  const { notices, duplicateCount } = dedupeNotices(chunks, NOW);
  assert.equal(duplicateCount, 1);
  assert.equal(notices.length, 2);
});

test("does not merge notices with different dates", () => {
  const chunks = [
    "Campus placement drive registration last date is 15/12/2026.",
    "Campus placement drive registration last date is 16/12/2026.",
  ];
  const { duplicateCount } = dedupeNotices(chunks, NOW);
  assert.equal(duplicateCount, 0);
});

test("classifies exams, placements, changes and general notices", () => {
  const raw = [
    "Semester exam fee last date is 14/12/2026. Hall tickets will be withheld.",
    "TCS campus placement drive interview on 18 December 2026. Register before 16/12/2026.",
    "Revised timetable and class schedule from 12/12/2026.",
    "Library will conduct a reading workshop on 20/12/2026.",
  ].join("\n\n");

  const result = analyzeNotices(raw, { now: NOW });
  const categories = result.notices.map((notice) => notice.category).sort();
  assert.deepEqual(categories, ["changes", "general", "placement", "urgent"]);
});

test("extracts numeric, worded, ISO and relative dates", () => {
  const cases = [
    ["Exam fee last date is 14/12/2026.", "2026-12-14"],
    ["Last date to apply is 14 December 2026.", "2026-12-14"],
    ["Registration closes on Dec 14, 2026.", "2026-12-14"],
    ["Fee payment due on 2026-12-14.", "2026-12-14"],
    ["Last date is 14/12.", "2026-12-14"],
    ["Submit the form by tomorrow.", "2026-12-10"],
    ["Registration closes within 5 days.", "2026-12-14"],
  ];
  for (const [text, expected] of cases) {
    const deadline = extractDeadline(text, NOW);
    assert.ok(deadline, `expected a deadline for: ${text}`);
    assert.equal(deadline.iso, expected, `wrong date for: ${text}`);
  }
});

test("prefers a deadline date over an event date", () => {
  const text = "The exam will be held on 20 December 2026. Fee payment last date is 14/12/2026.";
  const deadline = extractDeadline(text, NOW);
  assert.equal(deadline.iso, "2026-12-14");
  assert.equal(deadline.kind, "deadline");
});

test("handles year rollover for yearless future dates", () => {
  const deadline = extractDeadline("Last date to pay exam fee is 05/01.", new Date(2026, 11, 9));
  assert.equal(deadline.iso, "2027-01-05");
});

test("ranks urgent and nearest deadlines first", () => {
  const raw = [
    "Library workshop on 10/12/2026.",
    "Campus placement drive registration last date 11/12/2026.",
    "Semester exam fee last date is 12/12/2026.",
    "General circular about the annual day.",
  ].join("\n\n");
  const result = analyzeNotices(raw, { now: NOW });
  assert.equal(result.notices[0].category, "urgent");
  assert.equal(result.notices[0].deadline.iso, "2026-12-12");
  assert.ok(result.notices[0].priorityScore > result.notices[1].priorityScore);

  const byDeadline = sortNotices(result.notices, "deadline");
  assert.equal(byDeadline[0].deadline.iso, "2026-12-10");
  assert.equal(byDeadline.at(-1).category, "general");
});

test("builds a clean digest with important notices only", () => {
  const raw = [
    "Semester exam fee last date is 14/12/2026.",
    "Canteen menu has changed this week.",
    "Campus placement drive on 18/12/2026.",
  ].join("\n\n");
  const result = analyzeNotices(raw, { now: NOW });
  const digest = buildDigest(result, NOW);
  assert.match(digest, /NOTICERADAR — CLEAN DIGEST/);
  assert.match(digest, /URGENT/);
  assert.match(digest, /PLACEMENTS/);
  assert.doesNotMatch(digest, /Canteen menu/);
  assert.match(digest, /Due: /);
});

test("builds a valid multi-event ICS calendar", () => {
  const raw = [
    "Semester exam fee last date is 12/12/2026.",
    "Campus placement drive on 18/12/2026.",
  ].join("\n\n");
  const result = analyzeNotices(raw, { now: NOW });
  const ics = buildICS(result.notices, NOW);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261212/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261218/);
  assert.match(ics, /BEGIN:VALARM/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /END:VCALENDAR\r\n$/);
});

test("catches duplicate copies in a realistic dump", () => {
  const raw = `
[Forwarded many times]
NOTICE: Semester 5 exam fee payment is now open. Last date: 14/12/2026. Late fee Rs. 200.

Campus placement drive: Infosys. Eligibility: 7 CGPA. Last date to register: 16 December 2026.

[Forwarded many times]
NOTICE: Semester 5 exam fee payment is now open. Last date: 14/12/2026. Late fee Rs. 200.

College will remain closed on 15/12/2026 on account of the local festival.
`;
  const result = analyzeNotices(raw, { now: NOW });
  assert.equal(result.stats.duplicateCount, 1);
  assert.equal(result.stats.uniqueCount, 3);
  assert.equal(result.stats.urgentCount, 1);
  assert.equal(result.stats.counts.placement, 1);
  assert.equal(result.stats.counts.changes, 1);
});
