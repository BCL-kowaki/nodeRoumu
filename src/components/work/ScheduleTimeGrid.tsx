"use client";

import { useEffect, useRef, useState } from "react";
import { dayOfWeek } from "@/lib/attendance-status";
import { WEEKDAY_NAMES } from "@/lib/work/recurrence";
import { DISPLAY_MIN_MINUTES, layoutDayItems, type ScheduleItem } from "@/lib/work/schedule-view";
import { DAY_END } from "@/lib/work/timeline";

const HOUR_PX = 48;
const PX_PER_MIN = HOUR_PX / 60;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const dowColor = (d: string) => (dayOfWeek(d) === 0 ? "text-danger" : dayOfWeek(d) === 6 ? "text-[#2F6FDB]" : "text-app-text");
const itemColor = (it: ScheduleItem) => (it.kind === "plan" ? "bg-accent-light text-accent-dark" : "bg-primary-light text-primary-dark");
const itemTitle = (it: ScheduleItem) => `${it.time} ${it.title}${it.calendar ? `［${it.calendar}］` : ""}`;

// Google の予定は押すと Google カレンダーで開く。計画はここでは編集しない（計画・実績の画面で編集する）
function ItemBox({ item, className, style, children }: { item: ScheduleItem; className: string; style?: React.CSSProperties; children: React.ReactNode }) {
  if (item.htmlLink) {
    return (
      <a href={item.htmlLink} target="_blank" rel="noopener noreferrer" title={itemTitle(item)} style={style} className={`${className} no-underline hover:opacity-80`}>
        {children}
      </a>
    );
  }
  return (
    <div title={itemTitle(item)} style={style} className={className}>
      {children}
    </div>
  );
}

// 週・日の表示：Google カレンダーのような縦の時間軸。上の段に終日・時刻なしを出す
export default function ScheduleTimeGrid({
  days,
  itemsFor,
  onOpenDay,
}: {
  days: string[];
  itemsFor: (d: string) => ScheduleItem[];
  onOpenDay?: (d: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const jst = new Date(now.getTime() + 9 * 3600_000);
  // 開いたまま日付が変わっても追いつくよう、今日も同じ時計から出す
  const today = jst.toISOString().slice(0, 10);
  const nowMin = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  const hasToday = days.includes(today);

  // 最初の表示位置：今日を含むなら現在時刻の1時間前、それ以外は 8:00
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, (hasToday ? nowMin - 60 : 8 * 60) * PX_PER_MIN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0], days.length]);

  const columns = days.map((d) => ({ day: d, ...layoutDayItems(itemsFor(d)) }));
  const gridCols = { gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))` };
  const isWeek = days.length > 1;

  return (
    <div ref={scrollRef} className="max-h-[72vh] overflow-auto rounded-lg border border-app-border bg-white">
      {/* 週はスマホで列が細くなりすぎないよう、横にスクロールできる幅にする */}
      <div className={isWeek ? "min-w-[620px]" : ""}>
        <div className="sticky top-0 z-20 bg-white border-b border-app-border">
          <div className="grid" style={gridCols}>
            <div className="sticky left-0 z-10 bg-white" />
            {columns.map(({ day }) => {
              const label = (
                <>
                  <span className={`block text-[10px] ${dowColor(day)}`}>{WEEKDAY_NAMES[dayOfWeek(day)]}</span>
                  <span
                    className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-sm font-bold tabular-nums ${
                      day === today ? "bg-primary text-white" : dowColor(day)
                    }`}
                  >
                    {Number(day.slice(8, 10))}
                  </span>
                </>
              );
              return onOpenDay ? (
                <button
                  key={day}
                  type="button"
                  onClick={() => onOpenDay(day)}
                  aria-label={`${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日の表示を開く`}
                  className="py-1 text-center bg-transparent border-0 border-l border-app-border cursor-pointer hover:bg-app-bg"
                >
                  {label}
                </button>
              ) : (
                <div key={day} className="py-1 text-center border-l border-app-border">
                  {label}
                </div>
              );
            })}
          </div>
          {columns.some((c) => c.untimed.length > 0) && (
            <div className="grid border-t border-app-border" style={gridCols}>
              <div className="sticky left-0 z-10 bg-white text-[9px] leading-tight text-app-sub text-right pr-1 pt-1">終日<br />時刻なし</div>
              {columns.map(({ day, untimed }) => (
                <div key={day} className="min-w-0 max-h-24 overflow-y-auto border-l border-app-border p-0.5 flex flex-col gap-0.5">
                  {untimed.map((it) => (
                    <ItemBox key={it.key} item={it} className={`block truncate rounded px-1 text-[11px] leading-snug ${itemColor(it)}`}>
                      {it.time !== "終日" && <span className="opacity-80">{it.time} </span>}
                      {it.title}
                      {it.calendar && <span className="opacity-70">［{it.calendar}］</span>}
                    </ItemBox>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid" style={gridCols}>
          <div className="sticky left-0 z-10 bg-white" style={{ height: DAY_END * PX_PER_MIN }}>
            {HOURS.slice(1).map((h) => (
              <div key={h} className="absolute right-1 -translate-y-1/2 text-[10px] text-app-sub tabular-nums" style={{ top: h * HOUR_PX }}>
                {h}:00
              </div>
            ))}
          </div>
          {columns.map(({ day, timed }) => (
            <div key={day} className="relative min-w-0 border-l border-app-border" style={{ height: DAY_END * PX_PER_MIN }}>
              {HOURS.slice(1).map((h) => (
                <div key={h} className="absolute inset-x-0 border-t border-app-border/70" style={{ top: h * HOUR_PX }} aria-hidden />
              ))}
              {timed.map((it) => {
                const height = Math.max(it.end - it.start, DISPLAY_MIN_MINUTES) * PX_PER_MIN;
                return (
                  <ItemBox
                    key={it.key}
                    item={it}
                    className={`absolute z-[1] overflow-hidden rounded border border-white px-1 text-[11px] leading-tight ${itemColor(it)}`}
                    style={{
                      top: Math.min(it.start * PX_PER_MIN, DAY_END * PX_PER_MIN - height),
                      height,
                      left: `${(it.col / it.cols) * 100}%`,
                      width: `${100 / it.cols}%`,
                    }}
                  >
                    <span className="block truncate font-bold">{it.title}</span>
                    {height >= 32 && <span className="block truncate text-[10px] tabular-nums opacity-80">{isWeek ? it.time.slice(0, 5) : it.time}{!isWeek && it.calendar ? `［${it.calendar}］` : ""}</span>}
                  </ItemBox>
                );
              })}
              {day === today && (
                <div className="absolute inset-x-0 z-[2] border-t-2 border-danger pointer-events-none" style={{ top: nowMin * PX_PER_MIN }} aria-hidden />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
