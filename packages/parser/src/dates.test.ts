import { describe, expect, it } from "vitest";
import { type DateLocale, occurredTimestamp, parseDate, readDate } from "./dates.js";

// Thursday 3 December 2026, 10:00 local time. Dates are wall-clock, so the tests hold in any
// time zone.
const NOW = new Date(2026, 11, 3, 10, 0);
const past = (phrase: string, locale?: DateLocale) => parseDate(phrase, "past", NOW, locale);
const future = (phrase: string, locale?: DateLocale) => parseDate(phrase, "future", NOW, locale);
const d = (date: string, time?: string) => (time === undefined ? { date } : { date, time });

describe("^ reads back in time", () => {
  it.each([
    // English day words and times
    ["today", d("2026-12-03")],
    ["yesterday", d("2026-12-02")],
    ["Yesterday 3pm", d("2026-12-02", "15:00")],
    ["yesterday at 3:30 pm", d("2026-12-02", "15:30")],
    ["yesterday 15:05", d("2026-12-02", "15:05")],
    ["yesterday noon", d("2026-12-02", "12:00")],
    ["tomorrow", d("2026-12-04")],
    ["9am", d("2026-12-03", "09:00")],
    ["3pm", d("2026-12-02", "15:00")], // 3pm today has not happened yet
    // Weekdays: the most recent, today included (ADR-0010 §5)
    ["thu", d("2026-12-03")],
    ["tue", d("2026-12-01")],
    ["Friday", d("2026-11-27")],
    ["fri 9am", d("2026-11-27", "09:00")],
    ["tue noon", d("2026-12-01", "12:00")],
    ["last thu", d("2026-11-26")],
    ["last tue", d("2026-12-01")],
    ["next tue", d("2026-12-08")],
    // Numeric dates, day first by default; a date still to come is last year's
    ["28/11", d("2026-11-28")],
    ["3/12", d("2026-12-03")],
    ["5/12", d("2025-12-05")],
    ["28.11", d("2026-11-28")],
    ["28-11-25", d("2025-11-28")],
    ["28/11/2025", d("2025-11-28")],
    ["2026-11-28", d("2026-11-28")],
    ["29/2/28", d("2028-02-29")],
    ["28/11 3pm", d("2026-11-28", "15:00")],
    // Shorthand and relative
    ["-2d", d("2026-12-01")],
    ["+3d", d("2026-12-06")],
    ["-1w", d("2026-11-26")],
    ["2 days ago", d("2026-12-01")],
    ["last week", d("2026-11-26")],
    // Month names, by chrono-node; no year means the most recent one
    ["nov 28", d("2026-11-28")],
    ["5 dec", d("2025-12-05")],
    ["dec 5 2026", d("2026-12-05")],
    ["yesterday morning", d("2026-12-02")],
    // Arabic day words, spelling folded as in search
    ["اليوم", d("2026-12-03")],
    ["امس", d("2026-12-02")],
    ["أمس", d("2026-12-02")],
    ["البارحة", d("2026-12-02")],
    ["أول أمس", d("2026-12-01")],
    ["قبل امس", d("2026-12-01")],
    ["الثلاثاء", d("2026-12-01")],
    ["يوم الثلاثاء", d("2026-12-01")],
    ["الخميس", d("2026-12-03")],
    ["الجمعة", d("2026-11-27")],
    ["الخميس الماضي", d("2026-11-26")],
    ["الخميس اللي فات", d("2026-11-26")],
    ["الأحد القادم", d("2026-12-06")],
    ["قبل يومين", d("2026-12-01")],
    ["قبل ٣ أيام", d("2026-11-30")],
    ["قبل أسبوع", d("2026-11-26")],
    ["الأسبوع الماضي", d("2026-11-26")],
    // Arabic times and Eastern Arabic numerals
    ["٢٨/١١", d("2026-11-28")],
    ["۲۸/۱۱", d("2026-11-28")],
    ["أمس الساعة ٣ مساءً", d("2026-12-02", "15:00")],
    ["امس ٣م", d("2026-12-02", "15:00")],
    ["امس ٩:١٥ صباحا", d("2026-12-02", "09:15")],
  ])("%s", (phrase, expected) => expect(past(phrase)).toEqual(expected));
});

describe("due: reads ahead", () => {
  it.each([
    ["today", "2026-12-03"],
    ["tomorrow", "2026-12-04"],
    // Weekdays: the next, today included (ADR-0010 §5)
    ["thu", "2026-12-03"],
    ["fri", "2026-12-04"],
    ["tue", "2026-12-08"],
    ["next thu", "2026-12-10"],
    // A date already gone this year is next year's
    ["15/12", "2026-12-15"],
    ["3/12", "2026-12-03"],
    ["28/11", "2027-11-28"],
    ["nov 28", "2027-11-28"],
    ["dec 5", "2026-12-05"],
    ["in 3 days", "2026-12-06"],
    ["+3d", "2026-12-06"],
    // Weeks end the day before week_start: Saturday by default (ADR-0011 §2)
    ["this week", "2026-12-05"],
    ["next week", "2026-12-12"],
    ["الأسبوع القادم", "2026-12-12"],
    ["الاسبوع الجاي", "2026-12-12"],
    // Arabic, Gulf forms included
    ["بكرة", "2026-12-04"],
    ["باجر", "2026-12-04"],
    ["غداً", "2026-12-04"],
    ["بعد بكرة", "2026-12-05"],
    ["الخميس", "2026-12-03"],
    ["الأحد", "2026-12-06"],
    ["الخميس الجاي", "2026-12-10"],
    ["بعد يومين", "2026-12-05"],
    ["١٥/١٢", "2026-12-15"],
  ])("%s", (phrase, date) => expect(future(phrase)).toEqual({ date }));

  it("takes no time: a due date is a day", () => {
    expect(future("thu 5pm")).toBeUndefined();
    expect(future("5pm")).toBeUndefined();
    expect(readDate("thu 5pm", 0, "future", NOW)).toEqual({ value: d("2026-12-03"), end: 3 });
  });
});

describe("locale from ngz.yaml", () => {
  const mdy: DateLocale = { date_order: "MDY", week_start: "sunday" };
  const ymd: DateLocale = { date_order: "YMD", week_start: "sunday" };
  const monday: DateLocale = { date_order: "DMY", week_start: "monday" };

  it.each([
    ["11/28", mdy, d("2026-11-28")],
    ["12/5/26", mdy, d("2026-12-05")],
    ["26/11/28", ymd, d("2026-11-28")],
    ["11/28", ymd, d("2026-11-28")],
    ["2026-11-28", mdy, d("2026-11-28")],
  ])("%s in %j", (phrase, locale, expected) => expect(past(phrase, locale)).toEqual(expected));

  it("reads 28/11 as no date when months come first", () => {
    expect(past("28/11", mdy)).toBeUndefined();
  });

  it("ends a due week the day before week_start", () => {
    expect(future("this week", monday)).toEqual(d("2026-12-06"));
    expect(future("next week", monday)).toEqual(d("2026-12-13"));
    // ^ is unaffected: the same weekday a week back.
    expect(past("last week", monday)).toEqual(d("2026-11-26"));
  });
});

describe("across a new year", () => {
  const jan2 = new Date(2027, 0, 2, 9, 0); // a Saturday

  it.each([
    ["28/12", "past", "2026-12-28"],
    ["5/1", "past", "2026-01-05"],
    ["2/1", "past", "2027-01-02"],
    ["5/1", "future", "2027-01-05"],
    ["thu", "past", "2026-12-31"],
    ["sun", "future", "2027-01-03"],
    ["yesterday", "past", "2027-01-01"],
    ["-3d", "past", "2026-12-30"],
  ] as const)("%s, %s → %s", (phrase, direction, date) =>
    expect(parseDate(phrase, direction, jan2)).toEqual({ date }),
  );
});

describe("not a date", () => {
  it.each([
    "",
    "met",
    "someday",
    "31/11",
    "29/2/27",
    "11/28", // DMY: there is no month 28, and chrono must not read it as MDY
    "28/11/202",
    "2026-11",
    "13pm",
    "25:00",
    "tue 5", // a bare number is not a time
    "قبل ٣ يومين",
    "قبل ايام",
  ])("%j", (phrase) => expect(past(phrase)).toBeUndefined());
});

describe("how far a date reads (ADR-0010 §4)", () => {
  it.each([
    ["yesterday 3pm met Sara", "yesterday 3pm"],
    ["yesterday met at 3pm", "yesterday"],
    ["tue 5 people came", "tue"],
    ["next tue review", "next tue"],
    ["28/11, signed", "28/11"],
    ["thu. then lunch", "thu"],
    ["yesterday @sara 3pm", "yesterday"],
    ["yesterday #atlas", "yesterday"],
    ["yesterday\n3pm", "yesterday"],
    ["امس الساعة ٣ مساءً قابلت سارة", "امس الساعة ٣ مساءً"],
    ["أول أمس وقعنا العقد", "أول أمس"],
    ["2 days ago signed", "2 days ago"],
  ])("%j reads %j", (text, date) => {
    const r = readDate(text, 0, "past", NOW);
    expect(text.slice(0, r?.end)).toBe(date);
  });

  it("starts where it is told to", () => {
    expect(readDate("signed ^28/11 today", 8, "past", NOW)).toEqual({
      value: d("2026-11-28"),
      end: 13,
    });
  });

  it("reads nothing when no date starts there", () => {
    expect(readDate("met vendor", 0, "past", NOW)).toBeUndefined();
    expect(readDate(" yesterday", 0, "past", NOW)).toBeUndefined();
  });
});

describe("occurredTimestamp", () => {
  const OFFSET = /[+-]\d\d:\d\d$/;

  it("uses the time said, in the local offset", () => {
    const ts = occurredTimestamp(d("2026-12-02", "15:00"), NOW);
    expect(ts).toMatch(/^2026-12-02T15:00:00[+-]\d\d:\d\d$/);
    expect(new Date(ts).getTime()).toBe(new Date(2026, 11, 2, 15, 0).getTime());
  });

  it("uses the time typed when none was said (ADR-0011 §1)", () => {
    const typed = new Date(2026, 11, 3, 10, 14, 37);
    const ts = occurredTimestamp(d("2026-12-02"), typed);
    expect(ts).toMatch(/^2026-12-02T10:14:37/);
    expect(ts).toMatch(OFFSET);
    expect(new Date(ts).getTime()).toBe(new Date(2026, 11, 2, 10, 14, 37).getTime());
  });
});
