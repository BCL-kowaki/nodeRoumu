// スケジュール画面（月／週／日）の期間の計算と、時間軸への配置（決まった答えになる処理なのでテストで固定）
import { dayOfWeek } from "@/lib/attendance-status";
import { addDays } from "@/lib/date-jst";
import { monthRange, shiftMonth } from "./day-breakdown";
import { planEventEnd } from "./gcal";
import { formatMinutes } from "./labels";
import { WEEKDAY_NAMES } from "./recurrence";
import { DAY_END, layoutColumns, timeToMinutes } from "./timeline";

export type Span = "month" | "week" | "day";

// 開始と終了が同じ予定に与える長さ
const MIN_MINUTES = 15;
// 短すぎる予定も押せて読めるように、時間軸では最低この長さの高さで出す
export const DISPLAY_MIN_MINUTES = 20;

const mondayOf = (d: string) => addDays(d, -((dayOfWeek(d) + 6) % 7));
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

// 基準日を含む表示期間（週は月曜〜日曜）
export function viewRange(span: Span, cursor: string): { from: string; to: string } {
  if (span === "month") return monthRange(cursor);
  if (span === "day") return { from: cursor, to: cursor };
  const from = mondayOf(cursor);
  return { from, to: addDays(from, 6) };
}

// 時間軸に並べる日（週・日の表示で使う）
export function viewDays(span: "week" | "day", cursor: string): string[] {
  if (span === "day") return [cursor];
  const from = mondayOf(cursor);
  return Array.from({ length: 7 }, (_, i) => addDays(from, i));
}

// 前へ（-1）・次へ（1）
export function shiftCursor(span: Span, cursor: string, dir: 1 | -1): string {
  if (span === "month") return shiftMonth(cursor, dir);
  return addDays(cursor, span === "week" ? dir * 7 : dir);
}

export function viewLabel(span: Span, cursor: string): string {
  const ym = `${cursor.slice(0, 4)}年${Number(cursor.slice(5, 7))}月`;
  if (span === "month") return ym;
  if (span === "day") return `${ym}${Number(cursor.slice(8, 10))}日（${WEEKDAY_NAMES[dayOfWeek(cursor)]}）`;
  const { from, to } = viewRange("week", cursor);
  return `${md(from)}〜${md(to)}`;
}

export type ScheduleItem = {
  key: string;
  kind: "google" | "plan";
  sort: string;
  time: string;
  title: string;
  calendar?: string;
  htmlLink?: string;
  start: number | null; // その日の 0:00 からの分。終日・時刻なしは null
  end: number | null;
};

type EventInput = { id: string; title: string; date: string; allDay: boolean; startTime: string | null; endTime: string | null; htmlLink?: string; calendar?: string };
type PlanInput = { id: string; title: string; date: string; startTime: string | null; plannedMinutes: number };

// 日をまたぐものはその日の 24:00 まで、長さが無いものは最低の長さにする
function eventInterval(startTime: string, endTime: string): { start: number; end: number } {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (end === start) return { start, end: Math.min(DAY_END, start + MIN_MINUTES) };
  return { start, end: end < start ? DAY_END : end };
}

// その日の Google の予定と計画を1つにして、時刻順に並べる（終日・時刻なしは先頭）
export function buildDayItems(day: string, events: EventInput[], plans: PlanInput[]): ScheduleItem[] {
  return [
    ...events
      .filter((e) => e.date === day)
      .map((e, i): ScheduleItem => {
        const timed = !e.allDay && e.startTime && e.endTime ? eventInterval(e.startTime, e.endTime) : null;
        return {
          key: `g-${e.id}-${i}`,
          kind: "google",
          sort: e.allDay ? "" : e.startTime ?? "",
          time: e.allDay ? "終日" : `${e.startTime}〜${e.endTime}`,
          title: e.title,
          calendar: e.calendar,
          htmlLink: e.htmlLink,
          start: timed?.start ?? null,
          end: timed?.end ?? null,
        };
      }),
    ...plans
      .filter((p) => p.date.slice(0, 10) === day)
      .map((p): ScheduleItem => {
        const start = p.startTime ? timeToMinutes(p.startTime) : null;
        return {
          key: `p-${p.id}`,
          kind: "plan",
          sort: p.startTime ?? "",
          time: p.startTime ? `${p.startTime}〜${planEventEnd(day, p.startTime, p.plannedMinutes).time}` : formatMinutes(p.plannedMinutes),
          title: p.title,
          start,
          end: start === null ? null : Math.min(DAY_END, start + Math.max(p.plannedMinutes, MIN_MINUTES)),
        };
      }),
  ].sort((x, y) => x.sort.localeCompare(y.sort));
}

export type PlacedItem = ScheduleItem & { start: number; end: number; col: number; cols: number };

// 時刻のないもの（時間軸の上の段に出す）と、時間軸に載せるものに分け、重なりは列に分ける
export function layoutDayItems(items: ScheduleItem[]): { untimed: ScheduleItem[]; timed: PlacedItem[] } {
  const withTime = items.filter((i): i is ScheduleItem & { start: number; end: number } => i.start !== null && i.end !== null);
  // 表示上の高さで重なりを判定する（短い予定の文字が隣と重ならないように）
  const layout = layoutColumns(withTime.map((i) => ({ id: i.key, start: i.start, end: Math.max(i.end, i.start + DISPLAY_MIN_MINUTES) })));
  return {
    untimed: items.filter((i) => i.start === null),
    timed: withTime.map((i) => ({ ...i, ...layout[i.key] })),
  };
}
