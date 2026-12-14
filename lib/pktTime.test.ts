import { describe, expect, it } from "vitest";
import {
  DEFAULT_PKT_DEADLINE_TIME,
  formatPktDeadline,
  pktDateTimeToUtcIso,
  resolvePktDeadlineTime,
  utcIsoToPktParts,
} from "./pktTime";

describe("pkt deadline time", () => {
  it("saves 11:59 PM PKT as 18:59 UTC on the same calendar date", () => {
    expect(pktDateTimeToUtcIso("2026-12-14", "23:59")).toBe("2026-12-14T18:59:00.000Z");
    expect(pktDateTimeToUtcIso("2026-12-14")).toBe("2026-12-14T18:59:00.000Z");
    expect(pktDateTimeToUtcIso("2026-12-14", "")).toBe("2026-12-14T18:59:00.000Z");
    expect(resolvePktDeadlineTime("")).toBe(DEFAULT_PKT_DEADLINE_TIME);
  });

  it("saves 12:00 AM PKT as 19:00 UTC on the previous calendar date", () => {
    expect(pktDateTimeToUtcIso("2026-12-06", "00:00", "00:00")).toBe("2026-12-05T19:00:00.000Z");
    expect(pktDateTimeToUtcIso("2026-12-06", "", "00:00")).toBe("2026-12-05T19:00:00.000Z");
    expect(formatPktDeadline("2026-12-05T19:00:00.000Z")).toBe("6 Dec 2026, 12:00 AM PKT");
  });

  it("saves a chosen PKT clock time, including times that fall on the previous UTC date", () => {
    expect(pktDateTimeToUtcIso("2026-12-14", "09:30")).toBe("2026-12-14T04:30:00.000Z");
    expect(pktDateTimeToUtcIso("2026-12-15", "00:30")).toBe("2026-12-14T19:30:00.000Z");
    expect(pktDateTimeToUtcIso("2026-12-14", "00:00")).toBe("2026-12-13T19:00:00.000Z");
  });

  it("reads a stored instant back as Pakistan wall time", () => {
    expect(utcIsoToPktParts("2026-12-14T18:59:00.000Z")).toEqual({
      date: "2026-12-14",
      time: "23:59",
    });
    expect(utcIsoToPktParts("2026-12-14T00:00:00.000Z")).toEqual({
      date: "2026-12-14",
      time: "05:00",
    });
    expect(utcIsoToPktParts("2026-12-14T19:30:00.000Z")).toEqual({
      date: "2026-12-15",
      time: "00:30",
    });
    expect(utcIsoToPktParts("2026-12-14T23:59:00+05:00")).toEqual({
      date: "2026-12-14",
      time: "23:59",
    });
  });

  it("formats the deadline with the time and PKT", () => {
    expect(formatPktDeadline("2026-12-14T18:59:00.000Z")).toBe("14 Dec 2026, 11:59 PM PKT");
    expect(formatPktDeadline("2026-12-14T00:00:00Z")).toBe("14 Dec 2026, 5:00 AM PKT");
    expect(formatPktDeadline("2026-01-01T19:00:00.000Z")).toBe("2 Jan 2026, 12:00 AM PKT");
    expect(formatPktDeadline("2026-06-01T07:00:00.000Z")).toBe("1 Jun 2026, 12:00 PM PKT");
    expect(formatPktDeadline(null)).toBeNull();
    expect(formatPktDeadline("not-a-date")).toBeNull();
  });

  it("matches Asia/Karachi for the default close and for midnight UTC", () => {
    for (const iso of ["2026-12-14T18:59:00.000Z", "2026-12-14T00:00:00.000Z", "2026-06-15T19:30:00.000Z"]) {
      const parts = utcIsoToPktParts(iso);
      const fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date(iso));
      const get = (type: Intl.DateTimeFormatPartTypes) => fmt.find((p) => p.type === type)?.value;
      expect(parts).toEqual({
        date: `${get("year")}-${get("month")}-${get("day")}`,
        time: `${get("hour")}:${get("minute")}`,
      });
    }
  });

  it("rejects calendar dates that do not exist", () => {
    expect(pktDateTimeToUtcIso("2026-02-31", "23:59")).toBeUndefined();
    expect(pktDateTimeToUtcIso("14-12-2026", "23:59")).toBeUndefined();
  });
});
