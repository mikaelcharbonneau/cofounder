import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  addMinutesLocal,
  clockLabel,
  localDateTime,
  longDateLabel,
  safeTimeZone,
  todayLabel,
} from "../../src/lib/time";

// 2026-12-09 15:05 UTC
const at = new Date(Date.UTC(2026, 11, 9, 15, 5, 30));

/** Intl may use a narrow no-break space before AM/PM. */
const norm = (s: string) => s.replace(/[  ]/g, " ");

describe("time helpers", () => {
  test("safeTimeZone falls back to UTC", () => {
    assert.equal(safeTimeZone("America/New_York"), "America/New_York");
    assert.equal(safeTimeZone("Not/AZone"), "UTC");
    assert.equal(safeTimeZone(""), "UTC");
    assert.equal(safeTimeZone(null), "UTC");
    assert.equal(safeTimeZone(undefined), "UTC");
  });

  test("clockLabel and todayLabel use the zone", () => {
    assert.equal(norm(clockLabel(at, "UTC")), "3:05 PM");
    assert.equal(norm(clockLabel(at, "America/New_York")), "10:05 AM");
    assert.equal(norm(clockLabel(at, "Asia/Tokyo")), "12:05 AM");
    assert.equal(norm(todayLabel(at, "UTC")), "Today, 3:05 PM");
  });

  test("localDateTime is YYYY-MM-DDTHH:mm in the zone, 24h", () => {
    assert.equal(localDateTime(at, "UTC"), "2026-12-09T15:05");
    assert.equal(localDateTime(at, "America/Los_Angeles"), "2026-12-09T07:05");
    assert.equal(localDateTime(at, "Asia/Tokyo"), "2026-12-10T00:05");
    const midnight = new Date(Date.UTC(2026, 0, 1, 0, 0));
    assert.equal(localDateTime(midnight, "UTC"), "2026-01-01T00:00");
  });

  test("longDateLabel", () => {
    assert.equal(longDateLabel(at, "UTC"), "Wednesday, December 9, 2026");
    assert.equal(longDateLabel(at, "Asia/Tokyo"), "Thursday, December 10, 2026");
  });

  test("addMinutesLocal does wall-clock arithmetic across day, month and year", () => {
    assert.equal(addMinutesLocal("2026-12-09T15:00", 30), "2026-12-09T15:30");
    assert.equal(addMinutesLocal("2026-12-09T23:45", 30), "2026-12-10T00:15");
    assert.equal(addMinutesLocal("2026-12-31T23:30", 60), "2027-01-01T00:30");
    assert.equal(addMinutesLocal("2028-02-28T23:00", 120), "2028-02-29T01:00");
    assert.equal(addMinutesLocal("2026-12-09T15:00:00", 5), "2026-12-09T15:05");
    // No DST jump: wall-clock times are not zoned.
    assert.equal(addMinutesLocal("2026-03-08T01:30", 60), "2026-03-08T02:30");
  });
});
