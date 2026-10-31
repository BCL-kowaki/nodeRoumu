"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Card from "@/components/Card";
import Badge from "@/components/Badge";
import { api, type Plan } from "@/components/work/types";
import { dayOfWeek } from "@/lib/attendance-status";
import { todayJst } from "@/lib/date-jst";
import { monthGrid } from "@/lib/work/day-breakdown";
import { buildDayItems, shiftCursor, viewDays, viewLabel, viewRange, type ScheduleItem, type Span } from "@/lib/work/schedule-view";
import PageTitle from "@/components/PageTitle";
import ImportCalendars from "@/components/work/ImportCalendars";
import ScheduleTimeGrid from "@/components/work/ScheduleTimeGrid";

type GStatus = {
  configured: boolean;
  encryptionConfigured: boolean;
  connected: boolean;
  status: "active" | "needs_reconnect" | null;
  email: string | null;
  calendarCreated: boolean;
  driveGranted: boolean;
  lastSyncedAt: string | null;
};
type DayEvent = { id: string; title: string; date: string; allDay: boolean; startTime: string | null; endTime: string | null; htmlLink?: string; calendar?: string };

const ERRORS: Record<string, string> = {
  not_configured: "Google の設定（クライアントID など）が見つかりません",
  no_encryption_key: "トークンを暗号化する鍵（WORKSPACE_ENCRYPTION_KEY）が Vercel に設定されていません",
  canceled: "Google での接続がキャンセルされました",
  not_allowed: "このアカウントは接続できません（代表者の Workspace アカウントのみ）",
  no_refresh_token: "Google から更新用の許可が返りませんでした。もう一度「接続する」を押してください",
  failed: "Google との接続に失敗しました。もう一度お試しください",
};

// 表示の切り替え（月／週／日）は、この端末に覚えておく
const SPAN_KEY = "node-portal:schedule-span";
const SPANS: { v: Span; label: string }[] = [
  { v: "month", label: "月" },
  { v: "week", label: "週" },
  { v: "day", label: "日" },
];
const SPAN_UNIT: Record<Span, string> = { month: "月", week: "週", day: "日" };

function SchedulePage() {
  const sp = useSearchParams();
  // 表示の基準日（日はその日、週はその日を含む月曜〜日曜、月はその日を含む月）
  const [cursor, setCursor] = useState(() => todayJst());
  const [span, setSpan] = useState<Span>("week");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SPAN_KEY);
      if (saved === "month" || saved === "day") setSpan(saved);
    } catch {
      // 保存できない環境では週で始める
    }
  }, []);
  const changeSpan = (v: Span) => {
    setSpan(v);
    try {
      localStorage.setItem(SPAN_KEY, v);
    } catch {
      // 覚えられなくても切り替え自体はできる
    }
  };
  const { from, to } = viewRange(span, cursor);
  const [gs, setGs] = useState<GStatus | null>(null);
  const [events, setEvents] = useState<DayEvent[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(sp.get("gcal_error") ? ERRORS[sp.get("gcal_error")!] ?? ERRORS.failed : null);
  const [message, setMessage] = useState<string | null>(sp.get("gcal_connected") ? "Google カレンダーに接続しました" : null);

  // 表示を素早く切り替えたときに、古い期間の結果で上書きしないよう、最後の読み込みだけを反映する
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const current = () => seq === loadSeq.current;
    setFetching(true);
    const q = `from=${from}&to=${to}`;
    try {
      // 計画は Google の応答を待たずに出す
      await Promise.all([
        api<Plan[]>(`/api/work/plans?${q}`).then((p) => {
          if (current()) setPlans(p);
        }),
        (async () => {
          const status = await api<GStatus>("/api/work/google/status");
          if (!current()) return;
          setGs(status);
          if (status.connected && status.status === "active") {
            try {
              const next = await api<DayEvent[]>(`/api/work/google/events?${q}`);
              if (current()) setEvents(next);
            } catch (e) {
              if (current()) {
                setEvents([]);
                setError((e as Error).message);
              }
            }
          } else setEvents([]);
        })(),
      ]);
    } catch (e) {
      if (current()) setError((e as Error).message);
    } finally {
      if (current()) {
        setLoading(false);
        setFetching(false);
      }
    }
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const exportPlans = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const r = await api<{ exported: number; skippedNoTime: number; failed: number }>("/api/work/google/export", {
        method: "POST",
        body: JSON.stringify({ from, to }),
      });
      setMessage(
        `カレンダーに書き出しました：${r.exported} 件` +
          (r.skippedNoTime ? `（開始時刻のない計画 ${r.skippedNoTime} 件は対象外）` : "") +
          (r.failed ? `／失敗 ${r.failed} 件` : "")
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Google カレンダーとの接続を解除しますか？\n（書き出した予定はカレンダーに残ります）")) return;
    setBusy(true);
    try {
      await api("/api/work/google", { method: "DELETE" });
      setMessage("接続を解除しました");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="text-center text-app-sub py-10">読み込み中...</div>;

  const itemsFor = (d: string): ScheduleItem[] => buildDayItems(d, events, plans);
  const today = todayJst();
  const active = gs?.connected && gs.status === "active";
  const unit = SPAN_UNIT[span];
  const openDay = (d: string) => {
    setCursor(d);
    changeSpan("day");
  };

  return (
    <div className="flex flex-col gap-3">
      <PageTitle>スケジュール</PageTitle>

      {/* 接続状態 */}
      <Card className="!p-4">
        {!gs?.configured ? (
          <div className="text-xs text-app-sub">Google の設定が見つかりません。</div>
        ) : !gs.connected ? (
          <div className="flex flex-col gap-2">
            <div className="text-sm text-app-text">Google カレンダーに接続すると、予定の表示と、計画の書き出しができます。</div>
            <div className="text-[11px] text-app-sub leading-relaxed">
              求める権限は「アプリが作る専用カレンダーの管理」「既存の予定の読み取り（書き換えは不可）」と、
              タスクの添付資料用の「アプリが作ったドライブのファイルの管理（ほかのファイルは見えません）」だけです。
            </div>
            {!gs.encryptionConfigured && (
              <div className="text-xs text-danger">暗号化の鍵（WORKSPACE_ENCRYPTION_KEY）が未設定のため、まだ接続できません。</div>
            )}
            <a
              href="/api/work/google/auth"
              className={`block text-center py-2.5 rounded bg-primary text-white text-sm font-bold no-underline ${gs.encryptionConfigured ? "" : "opacity-50 pointer-events-none"}`}
            >
              Google カレンダーに接続する
            </a>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {gs.status === "active" ? <Badge type="success">接続中</Badge> : <Badge type="danger">要再接続</Badge>}
            <span className="text-sm text-app-text break-all">{gs.email}</span>
            {gs.status === "needs_reconnect" && (
              <a href="/api/work/google/auth" className="text-xs text-primary">再接続する</a>
            )}
            <button onClick={disconnect} disabled={busy} className="ml-auto text-[11px] text-app-sub bg-transparent border-none cursor-pointer p-0">
              接続を解除
            </button>
            {gs.status === "active" && <ImportCalendars connectedEmail={gs.email ?? null} onChanged={load} />}
            {gs.status === "active" && !gs.driveGranted && (
              <div className="w-full mt-1 text-xs text-app-text bg-accent-light rounded p-2.5 leading-relaxed">
                タスクに資料を添付するには、Google ドライブの権限を追加するため一度接続し直してください（カレンダーの設定はそのまま残ります）。
                <a href="/api/work/google/auth" className="ml-1 font-bold text-accent-dark">接続し直す</a>
              </div>
            )}
          </div>
        )}
      </Card>

      {message && <div className="text-sm text-primary-dark bg-primary-light rounded p-3">{message}</div>}
      {error && <div className="text-sm text-danger bg-danger-light rounded p-3">{error}</div>}

      {/* 期間の移動と、月／週／日の切り替え */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCursor(todayJst())}
          className="px-3 py-1 rounded border border-app-border text-xs text-app-text bg-white cursor-pointer hover:bg-app-bg"
        >
          今日
        </button>
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => setCursor(shiftCursor(span, cursor, -1))}
            className="px-2 py-1 text-sm text-primary bg-transparent border-none cursor-pointer"
            aria-label={`前の${unit}`}
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => setCursor(shiftCursor(span, cursor, 1))}
            className="px-2 py-1 text-sm text-primary bg-transparent border-none cursor-pointer"
            aria-label={`次の${unit}`}
          >
            →
          </button>
        </div>
        <div className="text-sm font-bold text-app-text">{viewLabel(span, cursor)}</div>
        {fetching && <div className="text-[11px] text-app-sub">読み込み中…</div>}
        <div className="ml-auto flex rounded-lg bg-app-bg p-0.5" role="tablist" aria-label="表示の期間">
          {SPANS.map((t) => (
            <button
              key={t.v}
              type="button"
              role="tab"
              onClick={() => changeSpan(t.v)}
              aria-selected={span === t.v}
              className={`px-4 py-1 rounded-md text-xs border-none cursor-pointer ${span === t.v ? "bg-white font-bold text-app-text shadow-sm" : "bg-transparent text-app-sub"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {span === "month" ? (
        <MonthSchedule month={cursor} today={today} itemsFor={itemsFor} onOpenDay={openDay} />
      ) : (
        <ScheduleTimeGrid days={viewDays(span, cursor)} itemsFor={itemsFor} onOpenDay={span === "week" ? openDay : undefined} />
      )}

      <div className="flex flex-wrap items-center gap-3 text-[10px] text-app-sub">
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-primary-light border border-app-border" aria-hidden /> Google の予定
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-accent-light border border-accent/40" aria-hidden /> 計画
        </span>
        {span !== "day" && <span>日付を押すと、その日の表示を開きます</span>}
      </div>

      {active && (
        <button
          onClick={exportPlans}
          disabled={busy}
          className="py-2.5 rounded border border-primary text-primary text-sm font-bold bg-white cursor-pointer disabled:opacity-50"
        >
          {busy ? "書き出し中…" : `この${unit}の計画をカレンダーに書き出す`}
        </button>
      )}
      {active && <div className="text-[10px] text-app-sub">書き出した計画は、専用カレンダー「業務計画」に入ります。開始時刻のない計画は書き出されません。</div>}
    </div>
  );
}

// 月のカレンダー（月曜はじまり）。各日に Google の予定と計画を時刻順に出す（パソコンは3件まで、スマホは件数だけ）。押すとその日の表示へ
function MonthSchedule({
  month,
  today,
  itemsFor,
  onOpenDay,
}: {
  month: string;
  today: string;
  itemsFor: (d: string) => ScheduleItem[];
  onOpenDay: (d: string) => void;
}) {
  const SHOW = 3;
  return (
    <Card className="!p-0 overflow-hidden">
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
            if (!d) return <div key={`e${i}`} className="min-h-[64px] sm:min-h-[110px] border-b border-r border-app-border bg-app-bg/40" />;
            const items = itemsFor(d);
            const google = items.filter((x) => x.kind === "google").length;
            const planCount = items.length - google;
            const dow = dayOfWeek(d);
            return (
              <button
                key={d}
                type="button"
                onClick={() => onOpenDay(d)}
                aria-label={`${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日 予定${google}件 計画${planCount}件。押すとこの日を表示`}
                className={`min-h-[64px] sm:min-h-[110px] p-1 sm:p-1.5 flex flex-col gap-0.5 text-left border-0 border-b border-r border-app-border bg-white cursor-pointer hover:bg-app-bg min-w-0 ${
                  d === today ? "ring-2 ring-inset ring-primary" : ""
                }`}
              >
                <span className={`text-[11px] font-bold tabular-nums ${dow === 0 ? "text-danger" : dow === 6 ? "text-[#2F6FDB]" : "text-app-text"}`}>
                  {Number(d.slice(8, 10))}
                </span>
                {/* スマホ：件数だけ */}
                <span className="sm:hidden flex flex-col text-[9px] leading-tight text-app-sub">
                  {google > 0 && <span>予定{google}</span>}
                  {planCount > 0 && <span className="text-accent-dark">計画{planCount}</span>}
                </span>
                {/* パソコン：時刻と名前を3件まで */}
                <span className="hidden sm:flex flex-col gap-0.5 w-full min-w-0">
                  {items.slice(0, SHOW).map((it) => (
                    <span
                      key={it.key}
                      title={`${it.time} ${it.title}${it.calendar ? `［${it.calendar}］` : ""}`}
                      className={`block truncate rounded px-1 text-[10px] leading-snug ${it.kind === "plan" ? "bg-accent-light text-accent-dark" : "bg-primary-light text-primary-dark"}`}
                    >
                      {it.start === null ? "" : `${it.time.slice(0, 5)} `}
                      {it.title}
                    </span>
                  ))}
                  {items.length > SHOW && <span className="text-[10px] text-app-sub">ほか{items.length - SHOW}件</span>}
                </span>
              </button>
            );
          })}
      </div>
    </Card>
  );
}

// useSearchParams を使うため Suspense で包む（Next.js の要件）
export default function Page() {
  return (
    <Suspense fallback={<div className="text-center text-app-sub py-10">読み込み中...</div>}>
      <SchedulePage />
    </Suspense>
  );
}
