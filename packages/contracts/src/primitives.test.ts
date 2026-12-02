import { describe, expect, it } from "vitest";
import { DateOnly, Handle, Slug, Tag, Timestamp, Ulid } from "./primitives.js";

describe("Ulid", () => {
  it.each(["01JE8ZK3QF7Y2M4N6P8R0T2V4W", "7ZZZZZZZZZZZZZZZZZZZZZZZZZ"])("accepts %s", (v) => {
    expect(Ulid.safeParse(v).success).toBe(true);
  });
  it.each([
    ["too short", "01JE8ZK3QF7Y2M4N6P8R0T2V4"],
    ["too long", "01JE8ZK3QF7Y2M4N6P8R0T2V4WX"],
    ["lowercase", "01je8zk3qf7y2m4n6p8r0t2v4w"],
    ["letter I", "01JE8ZK3QF7Y2M4N6P8R0T2V4I"],
    ["letter L", "01JE8ZK3QF7Y2M4N6P8R0T2V4L"],
    ["letter O", "01JE8ZK3QF7Y2M4N6P8R0T2V4O"],
    ["letter U", "01JE8ZK3QF7Y2M4N6P8R0T2V4U"],
    ["first char past 7", "81JE8ZK3QF7Y2M4N6P8R0T2V4W"],
  ])("rejects %s", (_why, v) => {
    expect(Ulid.safeParse(v).success).toBe(false);
  });
});

describe("Slug", () => {
  it.each(["atlas", "partner-api", "q1-2027", "a".repeat(40)])("accepts %s", (v) => {
    expect(Slug.safeParse(v).success).toBe(true);
  });
  it.each([
    ["uppercase", "Atlas"],
    ["leading hyphen", "-atlas"],
    ["trailing hyphen", "atlas-"],
    ["double hyphen", "atlas--api"],
    ["space", "partner api"],
    ["underscore", "partner_api"],
    ["Arabic", "أطلس"],
    ["empty", ""],
    ["41 chars", "a".repeat(41)],
  ])("rejects %s", (_why, v) => {
    expect(Slug.safeParse(v).success).toBe(false);
  });
});

describe("Handle", () => {
  it.each(["sara", "omar-k", "dev2"])("accepts %s", (v) => {
    expect(Handle.safeParse(v).success).toBe(true);
  });
  it.each(["Sara", "سارة", "sara.h", "", "-sara"])("rejects %j", (v) => {
    expect(Handle.safeParse(v).success).toBe(false);
  });
});

describe("Tag", () => {
  it.each(["api", "q1", "go-live", "-x-"])("accepts %s", (v) => {
    expect(Tag.safeParse(v).success).toBe(true);
  });
  it.each(["API", "go live", "go_live", "", "عاجل"])("rejects %j", (v) => {
    expect(Tag.safeParse(v).success).toBe(false);
  });
});

describe("Timestamp", () => {
  it.each(["2026-12-02T14:20:00+03:00", "2026-12-02T11:20:00Z", "2026-12-02T14:20:00.123-05:30"])(
    "accepts %s",
    (v) => {
      expect(Timestamp.safeParse(v).success).toBe(true);
    },
  );
  it.each([
    ["no offset", "2026-12-02T14:20:00"],
    ["no seconds", "2026-12-02T14:20+03:00"],
    ["offset without colon", "2026-12-02T14:20:00+0300"],
    ["date only", "2026-12-02"],
    ["month 13", "2026-13-02T14:20:00+03:00"],
    ["30 February", "2026-02-30T14:20:00+03:00"],
    ["not a date", "yesterday"],
  ])("rejects %s", (_why, v) => {
    expect(Timestamp.safeParse(v).success).toBe(false);
  });
});

describe("DateOnly", () => {
  it.each(["2026-12-03", "2028-02-29"])("accepts %s", (v) => {
    expect(DateOnly.safeParse(v).success).toBe(true);
  });
  it.each(["2026-2-3", "03/12/2026", "2026-02-29", "2026-12-03T00:00:00Z"])("rejects %s", (v) => {
    expect(DateOnly.safeParse(v).success).toBe(false);
  });
});
