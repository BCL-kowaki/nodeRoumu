import { describe, expect, it } from "vitest";
import { buildDayItems, layoutDayItems, shiftCursor, viewDays, viewLabel, viewRange } from "./schedule-view";

const ev = (over: Partial<Parameters<typeof buildDayItems>[1][number]> = {}) => ({
  id: "g1",
  title: "打ち合わせ",
  date: "2026-10-31",
  allDay: false,
  startTime: "10:00",
  endTime: "11:00",
  ...over,
});
const plan = (over: Partial<Parameters<typeof buildDayItems>[2][number]> = {}) => ({
  id: "p1",
  title: "資料作成",
  date: "2026-10-31T00:00:00.000Z",
  startTime: "13:00" as string | null,
  plannedMinutes: 90,
  ...over,
});

describe("viewRange（表示する期間）", () => {
  it("日のとき、その日だけを返す", () => {
    expect(viewRange("day", "2026-10-31")).toEqual({ from: "2026-10-31", to: "2026-10-31" });
  });
  it("週のとき、その日を含む月曜〜日曜を返す（土曜が基準でも同じ週）", () => {
    expect(viewRange("week", "2026-10-31")).toEqual({ from: "2026-10-26", to: "2026-11-01" });
  });
  it("週のとき、日曜が基準なら前の月曜から始まる", () => {
    expect(viewRange("week", "2026-11-01")).toEqual({ from: "2026-10-26", to: "2026-11-01" });
  });
  it("月のとき、その月の1日〜末日を返す", () => {
    expect(viewRange("month", "2026-02-15")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
});

describe("viewDays（時間軸に並べる日）", () => {
  it("日のときは1日、週のときは月曜から7日を返す", () => {
    expect(viewDays("day", "2026-10-31")).toEqual(["2026-10-31"]);
    const week = viewDays("week", "2026-10-31");
    expect(week).toHaveLength(7);
    expect(week[0]).toBe("2026-10-26");
    expect(week[6]).toBe("2026-11-01");
  });
});

describe("shiftCursor（前へ・次へ）", () => {
  it("日は1日、週は7日、月は1か月ずつ動く", () => {
    expect(shiftCursor("day", "2026-10-31", 1)).toBe("2026-11-01");
    expect(shiftCursor("week", "2026-10-31", -1)).toBe("2026-10-24");
    expect(shiftCursor("month", "2026-12-15", 1)).toBe("2027-01-01");
  });
});

describe("viewLabel（期間の見出し）", () => {
  it("期間の種類ごとの見出しを返す", () => {
    expect(viewLabel("day", "2026-10-31")).toBe("2026年10月31日（土）");
    expect(viewLabel("week", "2026-10-31")).toBe("10/26〜11/1");
    expect(viewLabel("month", "2026-10-31")).toBe("2026年10月");
  });
});

describe("buildDayItems（その日の予定と計画をまとめる）", () => {
  it("指定日のものだけを、終日・時刻なしを先頭にして時刻順に返す", () => {
    const items = buildDayItems(
      "2026-10-31",
      [ev({ id: "g2", startTime: "15:00", endTime: "16:00" }), ev({ id: "g3", allDay: true, startTime: null, endTime: null }), ev({ id: "g4", date: "2026-11-01" })],
      [plan()]
    );
    expect(items.map((i) => i.time)).toEqual(["終日", "13:00〜14:30", "15:00〜16:00"]);
  });
  it("開始時刻のない計画は時間軸に載せず、予定時間を表示する", () => {
    const [item] = buildDayItems("2026-10-31", [], [plan({ startTime: null })]);
    expect(item.start).toBeNull();
    expect(item.time).toBe("1時間30分");
  });
  it("日をまたぐ予定は、その日の24:00までとして扱う", () => {
    const [item] = buildDayItems("2026-10-31", [ev({ startTime: "23:00", endTime: "01:00" })], []);
    expect([item.start, item.end]).toEqual([23 * 60, 24 * 60]);
  });
  it("日をまたぐ計画は、その日の24:00までとして扱う", () => {
    const [item] = buildDayItems("2026-10-31", [], [plan({ startTime: "23:00", plannedMinutes: 120 })]);
    expect(item.end).toBe(24 * 60);
  });
  it("開始と終了が同じ予定は、消えないよう15分の長さにする", () => {
    const [item] = buildDayItems("2026-10-31", [ev({ startTime: "09:00", endTime: "09:00" })], []);
    expect([item.start, item.end]).toEqual([9 * 60, 9 * 60 + 15]);
  });
});

describe("layoutDayItems（時間軸への配置）", () => {
  it("時刻のないものと時刻つきを分け、重なる予定は別の列に並べる", () => {
    const items = buildDayItems(
      "2026-10-31",
      [ev({ id: "a" }), ev({ id: "b", startTime: "10:30", endTime: "11:30" }), ev({ id: "c", allDay: true, startTime: null, endTime: null })],
      []
    );
    const { untimed, timed } = layoutDayItems(items);
    expect(untimed.map((i) => i.title)).toEqual(["打ち合わせ"]);
    expect(timed.map((t) => [t.col, t.cols])).toEqual([
      [0, 2],
      [1, 2],
    ]);
  });
  it("短い予定は、表示上の高さで隣と重なるなら別の列に並べる", () => {
    const items = buildDayItems("2026-10-31", [ev({ id: "a", startTime: "10:00", endTime: "10:05" }), ev({ id: "b", startTime: "10:15", endTime: "11:00" })], []);
    expect(layoutDayItems(items).timed.map((t) => t.cols)).toEqual([2, 2]);
  });
  it("Google の予定と計画が重なるときも、別の列に並べる", () => {
    const items = buildDayItems("2026-10-31", [ev({ startTime: "13:00", endTime: "14:00" })], [plan()]);
    const { timed } = layoutDayItems(items);
    expect(timed.map((t) => t.cols)).toEqual([2, 2]);
  });
});
