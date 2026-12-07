"use client";

import { useMemo, useState, type ReactNode } from "react";
import Card from "@/components/Card";
import { assignClientColors, clientIdFor } from "@/lib/work/client-colors";
import {
  breakdownByClient,
  compareByClient,
  dailyDetail,
  minutesByDayClient,
  monthGrid,
  type BreakdownGroup,
  type BreakdownItem,
  type BreakdownRow,
  type ClientDiff,
  type DetailDay,
  type DetailRow,
} from "@/lib/work/day-breakdown";
import { toJstDateStr, todayJst } from "@/lib/date-jst";
import { formatMinutes } from "@/lib/work/labels";
import { entryMinutes } from "@/lib/work/time";
import { toJstTime } from "@/lib/work/entry-time";
import { timeToMinutes } from "@/lib/work/timeline";
import { dayOfWeek } from "@/lib/attendance-status";
import { WEEKDAY_NAMES } from "@/lib/work/recurrence";
import ClientTasks from "./ClientTasks";
import { ClientDailyNote } from "./DailyNotes";
import { defaultProjectFor, noteDraftFromTasks, sortClientTasks, tasksOfClient } from "@/lib/work/client-tasks";
import { entryTitle, type Client, type DailyNotes, type DaySummary, type Task, type Plan, type Project, type Routine, type TimeEntry } from "./types";

const NO_CLIENT = "#9AA6A2";
const fmt = (m: number) => (m === 0 ? "0分" : formatMinutes(m));
const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);
// 差（実績−計画）の表示。プラスは計画より多くかかった
const fmtDiff = (m: number) => (m === 0 ? "±0" : `${m > 0 ? "+" : "−"}${formatMinutes(Math.abs(m))}`);
// 分 → HH:MM（計画の終わりの時刻を出すため。24時を超えたらそのまま 25:00 のように出す）
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const itemKey = (clientId: string | null, it: { projectId: string | null; title: string }) => `${clientId ?? ""}|${it.projectId ?? ""}|${it.title}`;

// 項目ごとの明細（いつ・どれだけ）を引けるようにする。クライアントの扱いは breakdownByClient と同じ（一覧に無いものは「なし」）
function detailIndex(rows: (BreakdownRow & DetailRow)[], clientOrder: string[]): (clientId: string | null, it: BreakdownItem) => DetailDay[] {
  const known = new Set(clientOrder);
  const map = new Map<string, DetailRow[]>();
  for (const r of rows) {
    const k = itemKey(r.clientId && known.has(r.clientId) ? r.clientId : null, r);
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return (clientId, it) => dailyDetail(map.get(itemKey(clientId, it)) ?? []);
}

// 1日・1週の計画・実績の一覧（何をどれだけ計画したか／実績として何に何時間使ったか）。クライアントごとにまとめる
export default function DayBreakdown({
  plans,
  entries,
  projects,
  clients,
  routines,
  now,
  days,
  onOpenDay,
  date,
  notes,
  onNotesChanged,
  tasks,
  doneTasks,
  onOpenTask,
  onTasksChanged,
  month,
  completedTasks,
}: {
  plans: Plan[];
  entries: TimeEntry[];
  projects: Project[];
  clients: Client[];
  routines: Routine[];
  now: Date;
  // 週の一覧のときだけ渡す：日ごとの計画・実績
  days?: DaySummary[];
  onOpenDay?: (date: string) => void;
  // 1日の一覧のときだけ渡す：クライアントごとのメモ（日報）と前回からの引き継ぎ
  date?: string;
  notes?: DailyNotes | null;
  onNotesChanged?: () => void;
  // 1日の一覧のときだけ渡す：未完了のタスクと、その日に完了したタスク（クライアントごとに整理できるようにする）
  tasks?: Task[];
  doneTasks?: Task[];
  onOpenTask?: (t: Task) => void;
  onTasksChanged?: () => void;
  // 月の一覧のときだけ渡す：その月の日付（どの日でも可）と、その月に完了したタスク
  month?: string;
  completedTasks?: Task[];
}) {
  const colors = useMemo(() => assignClientColors(clients), [clients]);
  const order = clients.map((c) => c.id);
  const projectId = (x: { projectId: string | null; task?: { projectId?: string | null } | null; plan?: { projectId?: string | null } | null }) =>
    x.projectId ?? x.task?.projectId ?? x.plan?.projectId ?? null;

  const planRows = plans.map(
    (p): BreakdownRow & DetailRow => ({
      title: p.title,
      minutes: p.plannedMinutes,
      clientId: clientIdFor(p, projects, routines),
      projectId: projectId(p),
      date: p.date.slice(0, 10),
      start: p.startTime,
      end: p.startTime ? hhmm(timeToMinutes(p.startTime) + p.plannedMinutes) : null,
    })
  );
  const actualRows = entries.map(
    (e): BreakdownRow & DetailRow => ({
      title: entryTitle(e),
      minutes: entryMinutes(e, now),
      clientId: clientIdFor(e, projects, routines),
      projectId: projectId(e),
      date: e.date.slice(0, 10),
      start: e.startedAt ? toJstTime(e.startedAt) : null,
      end: e.endedAt ? toJstTime(e.endedAt) : null,
    })
  );
  const planned = breakdownByClient(planRows, order);
  const actual = breakdownByClient(actualRows, order);

  const props = { clients, projects, colors };
  const diffs = compareByClient(planned.groups, actual.groups, order);

  // メモ欄：実績のあるクライアントに加え、計画だけある・メモや引き継ぎがあるクライアントにも出す
  const withNotes = !!(notes && date && onNotesChanged);
  const actualIds = new Set(actual.groups.map((g) => g.clientId));
  const extraClients = withNotes
    ? order.filter(
        (id) =>
          !actualIds.has(id) &&
          (planned.groups.some((g) => g.clientId === id) || notes!.notes.some((n) => n.clientId === id) || notes!.previous.some((n) => n.clientId === id))
      )
    : [];
  // タスク：その日に実績を付けたタスクは「今日作業」として先頭に出す
  const withTasks = !!(tasks && doneTasks && onOpenTask && onTasksChanged);
  const workedToday = new Set(entries.map((e) => e.taskId).filter((id): id is string => !!id));
  const usage = entries.map((e) => ({ projectId: projectId(e), minutes: entryMinutes(e, now) }));
  const renderNote = withNotes
    ? (clientId: string) => {
        const open = withTasks ? sortClientTasks(tasksOfClient(tasks!, clientId, projects), workedToday) : [];
        const done = withTasks ? tasksOfClient(doneTasks!, clientId, projects) : [];
        // タスクを足せるのは、進行中・保留中のプロジェクトだけ
        const addable = projects.filter((p) => p.clientId === clientId && (p.status === "active" || p.status === "on_hold"));
        return (
          <div key={`${date}:${clientId}`}>
            {withTasks && (
              <ClientTasks
                open={open}
                doneToday={done}
                workedToday={workedToday}
                projects={addable}
                defaultProjectId={defaultProjectFor(clientId, addable, usage)}
                onOpenTask={onOpenTask!}
                onChanged={onTasksChanged!}
              />
            )}
            <ClientDailyNote
              clientId={clientId}
              date={date!}
              note={notes!.notes.find((n) => n.clientId === clientId)}
              previous={notes!.previous.find((n) => n.clientId === clientId)}
              onSaved={onNotesChanged!}
              draft={noteDraftFromTasks(
                done.map((t) => t.title),
                open.map((t) => t.title)
              )}
            />
          </div>
        );
      }
    : undefined;
  return (
    <div className="flex flex-col gap-3">
      {diffs.length > 0 && (
        <Comparison
          rows={diffs}
          total={{ clientId: null, plannedMin: planned.totalMin, actualMin: actual.totalMin, diffMin: actual.totalMin - planned.totalMin }}
          clients={clients}
          colors={colors}
        />
      )}
      {month && days ? (
        <MonthCalendar
          month={month}
          days={days}
          actualByDay={minutesByDayClient(
            entries.map((e) => ({ date: e.date.slice(0, 10), clientId: clientIdFor(e, projects, routines), minutes: entryMinutes(e, now) }))
          )}
          colors={colors}
          onOpenDay={onOpenDay}
        />
      ) : (
        days && days.length > 0 && <ByDay days={days} onOpenDay={onOpenDay} />
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        <Section
          kind="plan"
          title="計画"
          caption="何をどれだけ計画したか"
          data={planned}
          detailOf={detailIndex(planRows, order)} empty={days ? "この期間の計画はまだありません" : "この日の計画はまだありません"} {...props} />
        <Section
          kind="actual"
          title="実績"
          caption={withNotes ? "何に何時間使ったか・引き継ぎメモ" : "実際に何に何時間使ったか"}
          data={actual}
          detailOf={detailIndex(actualRows, order)}
          empty={days ? "この期間の実績はまだありません" : "この日の実績はまだありません"}
          renderNote={renderNote}
          extraClients={extraClients}
          {...props}
        />
      </div>
      {month && completedTasks && <CompletedTasks tasks={completedTasks} clients={clients} projects={projects} colors={colors} />}
    </div>
  );
}

// 月のカレンダー（月曜はじまり）。各日のマスに計画・実績の時間と、実績をクライアントの色で分けた帯を出す。押すとその日の一覧へ
function MonthCalendar({
  month,
  days,
  actualByDay,
  colors,
  onOpenDay,
}: {
  month: string;
  days: DaySummary[];
  actualByDay: Map<string, { clientId: string | null; minutes: number }[]>;
  colors: Map<string, string>;
  onOpenDay?: (date: string) => void;
}) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const today = todayJst();
  const short = (m: number) => (m === 0 ? "" : m % 60 === 0 ? `${m / 60}h` : `${(m / 60).toFixed(1)}h`);
  return (
    <Card className="!p-0 overflow-hidden">
      <div className="px-4 py-3 border-b border-app-border flex flex-wrap items-baseline gap-x-3">
        <div className="text-sm font-bold text-app-text">月のカレンダー</div>
        <div className="text-[11px] text-app-sub">各日の「計」は計画、「実」は実績。帯は実績をクライアントの色で分けたもの。日付を押すとその日の一覧を開きます</div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] text-app-sub bg-app-bg border-b border-app-border">
        {["月", "火", "水", "木", "金", "土", "日"].map((w, i) => (
          <div key={w} className={`py-1 ${i === 5 ? "text-[#2F6FDB]" : i === 6 ? "text-danger" : ""}`}>
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {monthGrid(month)
          .flat()
          .map((d, i) => {
            if (!d) return <div key={`e${i}`} className="min-h-[64px] sm:min-h-[84px] border-b border-r border-app-border bg-app-bg/40" />;
            const s = byDate.get(d);
            const parts = actualByDay.get(d) ?? [];
            const actual = parts.reduce((n, p) => n + p.minutes, 0);
            const dow = dayOfWeek(d);
            return (
              <button
                key={d}
                type="button"
                onClick={() => onOpenDay?.(d)}
                disabled={!onOpenDay}
                aria-label={`${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日 計画${fmt(s?.plannedMin ?? 0)} 実績${fmt(actual)}`}
                className={`min-h-[64px] sm:min-h-[84px] p-1 sm:p-1.5 flex flex-col gap-0.5 text-left border-0 border-b border-r border-app-border bg-white cursor-pointer hover:bg-app-bg disabled:cursor-default ${
                  d === today ? "ring-2 ring-inset ring-accent" : ""
                }`}
              >
                <span className={`text-[11px] font-bold tabular-nums ${dow === 0 ? "text-danger" : dow === 6 ? "text-[#2F6FDB]" : "text-app-text"}`}>
                  {Number(d.slice(8, 10))}
                </span>
                {(s?.plannedMin ?? 0) > 0 && <span className="text-[9px] sm:text-[10px] text-app-sub tabular-nums leading-tight">計 {short(s!.plannedMin)}</span>}
                {actual > 0 && <span className="text-[9px] sm:text-[10px] font-bold text-app-text tabular-nums leading-tight">実 {short(actual)}</span>}
                {actual > 0 && (
                  <span className="mt-auto flex h-1.5 w-full rounded-full overflow-hidden bg-app-bg" aria-hidden>
                    {parts.map((p) => (
                      <span
                        key={p.clientId ?? "none"}
                        style={{ width: `${(p.minutes / actual) * 100}%`, background: (p.clientId && colors.get(p.clientId)) || NO_CLIENT }}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
      </div>
    </Card>
  );
}

// その月に完了したタスク（クライアントごと）
function CompletedTasks({ tasks, clients, projects, colors }: { tasks: Task[]; clients: Client[]; projects: Project[]; colors: Map<string, string> }) {
  const groups = [
    ...clients.map((c) => ({ id: c.id as string | null, name: c.name, tasks: tasksOfClient(tasks, c.id, projects) })),
    { id: null, name: "クライアントなし・その他", tasks: tasks.filter((t) => !t.projectId || !projects.some((p) => p.id === t.projectId)) },
  ].filter((g) => g.tasks.length > 0);
  return (
    <Card className="!p-0 overflow-hidden">
      <div className="flex items-end justify-between gap-3 px-4 py-3 border-b border-app-border">
        <div>
          <div className="text-sm font-bold text-app-text">完了したタスク</div>
          <div className="text-[11px] text-app-sub">この月に完了にしたタスク（クライアントごと）</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] text-app-sub">合計</div>
          <div className="text-lg font-bold text-app-text tabular-nums leading-tight">{tasks.length}件</div>
        </div>
      </div>
      {groups.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-app-sub">この月に完了したタスクはまだありません</div>
      ) : (
        <ul className="list-none m-0 p-0 md:grid md:grid-cols-2">
          {groups.map((g) => (
            <li key={g.id ?? "__none__"} className="px-4 py-3 border-b border-app-border md:odd:border-r">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: (g.id && colors.get(g.id)) || NO_CLIENT }} aria-hidden />
                <span className="flex-1 min-w-0 truncate text-xs font-bold text-app-text">{g.name}</span>
                <span className="text-xs font-bold text-app-text tabular-nums">{g.tasks.length}件</span>
              </div>
              <ul className="list-none m-0 p-0 pl-[18px] flex flex-col gap-0.5">
                {[...g.tasks]
                  .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""))
                  .map((t) => (
                    <li key={t.id} className="flex items-baseline gap-2 text-[12.5px] text-app-text">
                      <span className="flex-1 min-w-0 truncate">✓ {t.title}</span>
                      {t.completedAt && (
                        <span className="shrink-0 text-[10px] text-app-sub tabular-nums">
                          {(() => {
                            const d = toJstDateStr(new Date(t.completedAt));
                            return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
                          })()}
                        </span>
                      )}
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// スマホは「名前」を1行目に出し、2行目に計画・実績・差を並べる
const COLS = "grid grid-cols-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_80px_80px_88px] items-center gap-x-3 gap-y-1";
const diffClass = (m: number) => (m > 0 ? "text-accent-dark" : m < 0 ? "text-app-text" : "text-app-sub");

// 週の日ごとの計画と実績（押すとその日の一覧へ）
function ByDay({ days, onOpenDay }: { days: DaySummary[]; onOpenDay?: (date: string) => void }) {
  const max = Math.max(...days.map((d) => Math.max(d.plannedMin, d.actualMin)), 1);
  return (
    <Card className="!p-0 overflow-hidden">
      <div className="px-4 py-3 border-b border-app-border">
        <div className="text-sm font-bold text-app-text">日ごとの計画と実績</div>
        <div className="text-[11px] text-app-sub">日付を押すと、その日の一覧を開きます</div>
      </div>
      <div className={`${COLS} px-4 py-1.5 text-[10px] text-app-sub border-b border-app-border bg-app-bg`}>
        <span className="hidden sm:block">日付</span>
        <span className="hidden sm:block" aria-hidden />
        <span className="text-right">計画</span>
        <span className="text-right">実績</span>
        <span className="text-right">差</span>
      </div>
      <ul className="list-none m-0 p-0">
        {days.map((d) => {
          const dow = dayOfWeek(d.date);
          const diff = d.actualMin - d.plannedMin;
          const empty = d.plannedMin === 0 && d.actualMin === 0;
          return (
            <li key={d.date} className="border-b border-app-border last:border-b-0">
              <button
                type="button"
                onClick={() => onOpenDay?.(d.date)}
                disabled={!onOpenDay}
                className={`${COLS} w-full px-4 py-2.5 text-left bg-transparent border-none cursor-pointer hover:bg-app-bg disabled:cursor-default`}
              >
                <span className={`col-span-3 sm:col-span-1 text-xs font-bold ${dow === 0 ? "text-danger" : dow === 6 ? "text-[#2F6FDB]" : "text-app-text"}`}>
                  {Number(d.date.slice(5, 7))}/{Number(d.date.slice(8, 10))}（{WEEKDAY_NAMES[dow]}）
                </span>
                <span className="hidden sm:flex flex-col gap-1" aria-hidden>
                  <span className="h-1.5 rounded-full bg-[#C9C9C9]" style={{ width: `${percent(d.plannedMin, max)}%` }} />
                  <span className="h-1.5 rounded-full bg-primary" style={{ width: `${percent(d.actualMin, max)}%` }} />
                </span>
                <span className="text-right text-xs tabular-nums text-app-text">{empty ? "—" : fmt(d.plannedMin)}</span>
                <span className="text-right text-xs tabular-nums text-app-text">{empty ? "—" : fmt(d.actualMin)}</span>
                <span className={`text-right text-xs font-bold tabular-nums ${diffClass(diff)}`}>{empty ? "—" : fmtDiff(diff)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// クライアントごとの計画と実績の差（バーは上が計画・下が実績。長さはいちばん長いものに合わせる）
function Comparison({ rows, total, clients, colors }: { rows: ClientDiff[]; total: ClientDiff; clients: Client[]; colors: Map<string, string> }) {
  const max = Math.max(...rows.map((r) => Math.max(r.plannedMin, r.actualMin)), 1);
  const cols = COLS;
  return (
    <Card className="!p-0 overflow-hidden">
      <div className="px-4 py-3 border-b border-app-border">
        <div className="text-sm font-bold text-app-text">計画と実績の差</div>
        <div className="text-[11px] text-app-sub">クライアントごと。差は「実績 − 計画」で、＋は計画より多くかかった時間</div>
      </div>
      <div className={`${cols} px-4 py-1.5 text-[10px] text-app-sub border-b border-app-border bg-app-bg`}>
        <span className="hidden sm:block">クライアント</span>
        <span className="hidden sm:block" aria-hidden />
        <span className="text-right">計画</span>
        <span className="text-right">実績</span>
        <span className="text-right">差</span>
      </div>
      <ul className="list-none m-0 p-0">
        {rows.map((r) => {
          const color = r.clientId ? colors.get(r.clientId) ?? NO_CLIENT : NO_CLIENT;
          const name = r.clientId ? clients.find((c) => c.id === r.clientId)?.name ?? "（クライアント）" : "クライアントなし・その他";
          return (
            <li key={r.clientId ?? "__none__"} className={`${cols} px-4 py-2.5 border-b border-app-border last:border-b-0`}>
              <span className="col-span-3 sm:col-span-1 flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: color }} aria-hidden />
                <span className="truncate text-xs font-bold text-app-text">{name}</span>
              </span>
              <span className="hidden sm:flex flex-col gap-1" aria-hidden>
                <span className="h-1.5 rounded-full" style={{ width: `${percent(r.plannedMin, max)}%`, background: `color-mix(in srgb, ${color} 45%, white)` }} />
                <span className="h-1.5 rounded-full" style={{ width: `${percent(r.actualMin, max)}%`, background: color }} />
              </span>
              <span className="text-right text-xs tabular-nums text-app-text">{fmt(r.plannedMin)}</span>
              <span className="text-right text-xs tabular-nums text-app-text">{fmt(r.actualMin)}</span>
              <span className={`text-right text-xs font-bold tabular-nums ${diffClass(r.diffMin)}`}>{fmtDiff(r.diffMin)}</span>
            </li>
          );
        })}
      </ul>
      <div className={`${cols} px-4 py-2.5 border-t border-app-border bg-app-bg`}>
        <span className="col-span-3 sm:col-span-1 text-xs font-bold text-app-text">合計</span>
        <span className="hidden sm:block" aria-hidden />
        <span className="text-right text-xs font-bold tabular-nums text-app-text">{fmt(total.plannedMin)}</span>
        <span className="text-right text-xs font-bold tabular-nums text-app-text">{fmt(total.actualMin)}</span>
        <span className={`text-right text-xs font-bold tabular-nums ${diffClass(total.diffMin)}`}>{fmtDiff(total.diffMin)}</span>
      </div>
    </Card>
  );
}

function Section({
  kind,
  title,
  caption,
  data,
  empty,
  clients,
  projects,
  colors,
  renderNote,
  extraClients = [],
  detailOf,
}: {
  kind: "plan" | "actual";
  title: string;
  caption: string;
  data: { totalMin: number; groups: BreakdownGroup[] };
  empty: string;
  clients: Client[];
  projects: Project[];
  colors: Map<string, string>;
  // クライアントごとのメモ欄（実績の一覧だけ）。extraClients は実績は無いがメモ欄を出すクライアント
  renderNote?: (clientId: string) => ReactNode;
  extraClients?: string[];
  // 項目を押したときに出す明細（いつ・どれだけ）
  detailOf: (clientId: string | null, it: BreakdownItem) => DetailDay[];
}) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? "（クライアント）";
  return (
    <Card className="!p-0 overflow-hidden">
      <div className="flex items-end justify-between gap-3 px-4 py-3 border-b border-app-border">
        <div>
          <div className="text-sm font-bold text-app-text">{title}</div>
          <div className="text-[11px] text-app-sub">{caption}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] text-app-sub">合計</div>
          <div className="text-lg font-bold text-app-text tabular-nums leading-tight">{fmt(data.totalMin)}</div>
        </div>
      </div>

      {data.groups.length === 0 && extraClients.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-app-sub">{empty}</div>
      ) : (
        <ul className="list-none m-0 p-0">
          {data.groups.map((g) => {
            const color = g.clientId ? colors.get(g.clientId) ?? NO_CLIENT : NO_CLIENT;
            const name = g.clientId ? clientName(g.clientId) : "クライアントなし・その他";
            return (
              <li key={g.clientId ?? "__none__"} className="px-4 py-3 border-b border-app-border last:border-b-0">
                {/* クライアントの合計 */}
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: color }} aria-hidden />
                  <span className="flex-1 min-w-0 truncate text-xs font-bold text-app-text">{name}</span>
                  <span className="text-[11px] text-app-sub tabular-nums">{percent(g.totalMin, data.totalMin)}%</span>
                  <span className="text-xs font-bold text-app-text tabular-nums w-[72px] text-right">{fmt(g.totalMin)}</span>
                </div>
                {/* 項目ごとの時間（バーの長さは、その日の合計に対する割合） */}
                <ul className="list-none m-0 mt-2 p-0 flex flex-col gap-2 pl-[18px]">
                  {g.items.map((it) => {
                    const project = it.projectId ? projects.find((p) => p.id === it.projectId)?.name : undefined;
                    const k = itemKey(g.clientId, it);
                    const isOpen = opened.has(k);
                    return (
                      <li key={`${it.projectId ?? ""}:${it.title}`}>
                        <button
                          type="button"
                          onClick={() => toggle(k)}
                          aria-expanded={isOpen}
                          className="w-full p-0 m-0 text-left bg-transparent border-none cursor-pointer group"
                        >
                          <div className="flex items-baseline gap-2">
                            <span className="shrink-0 w-3 text-[9px] text-app-sub" aria-hidden>
                              {isOpen ? "▼" : "▶"}
                            </span>
                            <span className="flex-1 min-w-0 truncate text-[13px] text-app-text group-hover:underline" title={it.title}>
                              {it.title}
                              {it.count > 1 && <span className="ml-1 text-[11px] text-app-sub">×{it.count}</span>}
                            </span>
                            <span className="text-[12px] text-app-text tabular-nums w-[72px] text-right shrink-0">{fmt(it.minutes)}</span>
                          </div>
                          {project && <div className="pl-5 text-[10px] text-app-sub truncate">{project}</div>}
                        </button>
                        <div className="mt-1 h-1.5 rounded-full bg-app-bg overflow-hidden" aria-hidden>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(2, percent(it.minutes, data.totalMin))}%`,
                              // 計画は薄く、実績は濃く（タイムラインのカードと同じ見せ方）
                              background: kind === "plan" ? `color-mix(in srgb, ${color} 45%, white)` : color,
                            }}
                          />
                        </div>
                        {isOpen && <ItemDetail days={detailOf(g.clientId, it)} kind={kind} />}
                      </li>
                    );
                  })}
                </ul>
                {g.clientId && renderNote && <div className="pl-[18px]">{renderNote(g.clientId)}</div>}
              </li>
            );
          })}
          {/* 実績は無いが、計画・メモ・引き継ぎがあるクライアント */}
          {renderNote &&
            extraClients.map((id) => (
              <li key={id} className="px-4 py-3 border-b border-app-border last:border-b-0">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: colors.get(id) ?? NO_CLIENT }} aria-hidden />
                  <span className="flex-1 min-w-0 truncate text-xs font-bold text-app-text">{clientName(id)}</span>
                  <span className="text-xs text-app-sub tabular-nums w-[72px] text-right">実績なし</span>
                </div>
                <div className="pl-[18px]">{renderNote(id)}</div>
              </li>
            ))}
        </ul>
      )}
    </Card>
  );
}

// 項目の明細：日付ごとの合計と、その日の時刻帯（時刻の無い手入力は「時刻なし」）
function ItemDetail({ days, kind }: { days: DetailDay[]; kind: "plan" | "actual" }) {
  if (days.length === 0) return null;
  return (
    <ul className="list-none m-0 mt-1.5 p-0 pl-5 flex flex-col gap-1 border-l-2 border-app-border ml-1">
      {days.map((d) => {
        const dow = dayOfWeek(d.date);
        return (
          <li key={d.date} className="pl-2">
            <div className="flex items-baseline gap-2">
              <span className={`shrink-0 text-[11px] font-bold tabular-nums ${dow === 0 ? "text-danger" : dow === 6 ? "text-[#2F6FDB]" : "text-app-text"}`}>
                {Number(d.date.slice(5, 7))}/{Number(d.date.slice(8, 10))}（{WEEKDAY_NAMES[dow]}）
              </span>
              <span className="flex-1 min-w-0 text-[10.5px] text-app-sub tabular-nums leading-snug">
                {d.spans
                  .map((s) => (s.start ? `${s.start}–${s.end ?? (kind === "actual" ? "計測中" : "")}` : "時刻なし"))
                  .join("、")}
              </span>
              <span className="shrink-0 text-[11px] text-app-text tabular-nums w-[72px] text-right">{fmt(d.minutes)}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
