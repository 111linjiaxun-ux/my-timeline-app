import { useEffect, useMemo, useRef, useState } from "react";
import { loadEvents, nearestYearlyOccurrence, type CalendarEvent } from "../types/event";

/* Reminders — the left column's ticket-grab list （抢票 only).
   The card used to have two modes （待办 / 抢票）; the 待办 mode
   was removed at the user's request, so the card now shows the
   ticket list directly: event name + sale time + platform +
   price, plus the live countdown to the sale time, refreshed
   every minute. Status （未开售 / 待抢 / 已抢到 / 没抢到） is ONE
   circle at the row's left — tap it to cycle the four states;
   the status word also sits in the meta line so the state
   reads without decoding colour alone.
   DATA SAFETY: same localStorage key "reminders", same item
   shape. Old todo entries (tag "todo" / "note" / missing) are
   kept in storage untouched — they simply stop rendering, and
   backup export still includes them (backup.ts carries the
   whole "reminders" key). They are NOT migrated into the
   ticket list, and clear-done only clears done TICKET items.
   New items are always tag "ticket". */

type ReminderTag = "ticket" | "todo" | "note";
type TicketStatus = "not_started" | "pending" | "got" | "missed";

interface Reminder {
  id: string;
  text: string;
  tag: ReminderTag;
  due?: string; // datetime-local value, e.g. "2026-12-20T10:00"
  done: boolean;
  saleTime?: string;
  platform?: string;
  price?: string;
  ticketStatus?: TicketStatus;
  /* Optional link to an existing activity. Association only:
     the ticket-grab is one-time and is never written back
     into the event. A deleted event leaves the row's title
     intact and the link inert. */
  eventId?: string;
}

const STORAGE_KEY = "reminders";

const TICKET_STATUS_LIST: TicketStatus[] = ["not_started", "pending", "got", "missed"];

const TICKET_STATUS_LABEL: Record<"en" | "zh", Record<TicketStatus, string>> = {
  en: { not_started: "Not on sale", pending: "To grab", got: "Got it", missed: "Missed" },
  zh: { not_started: "未开售", pending: "待抢", got: "已抢到", missed: "没抢到" },
};

/* The status circle (tap to cycle 未开售 → 待抢 → 已抢到 →
   没抢到 → 未开售…): hollow grey ring, amber ring, filled
   green ✓, filled grey ✕. The meta line repeats the status
   word in the matching colour. */
const STATUS_CIRCLE: Record<TicketStatus, string> = {
  not_started: "border-2 border-muted/50 bg-transparent text-transparent",
  pending: "border-[3px] border-folder-pending-bg bg-transparent text-transparent motion-safe:animate-pulse",
  got: "border-2 border-emerald-500 bg-emerald-500 text-white",
  missed: "border-2 border-neutral-300 bg-neutral-300 text-neutral-500",
};

const STATUS_WORD: Record<TicketStatus, string> = {
  not_started: "text-muted",
  pending: "text-folder-pending-bg font-medium",
  got: "text-emerald-600 font-medium",
  missed: "text-muted",
};

/* Effective status: legacy items toggled done by the old
   circle (done=true, status still not_started/pending) read
   as 已抢到. done ⇔ 已抢到 or 没抢到 — the sort and
   clear-done semantics ride on this. */
function effectiveStatus(r: Reminder): TicketStatus {
  const s = r.ticketStatus ?? "not_started";
  if (r.done && s !== "got" && s !== "missed") return "got";
  return s;
}

function isDoneStatus(s: TicketStatus): boolean {
  return s === "got" || s === "missed";
}

function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* One sensible seed, only when the key has never been stored — an
   empty stored list stays empty (the user cleared it on purpose). */
function seedReminders(): Reminder[] {
  const sale = new Date(Date.now() + 3 * 86400000);
  sale.setHours(10, 0, 0, 0);
  return [
    {
      id: "seed-ticket",
      text: "抢票：巡演上海场",
      tag: "ticket",
      due: toLocalInput(sale),
      saleTime: toLocalInput(sale),
      platform: "大麦",
      price: "¥680",
      ticketStatus: "not_started",
      done: false,
    },
  ];
}

function loadReminders(): Reminder[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return seedReminders();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Reminder[]) : seedReminders();
  } catch {
    return seedReminders();
  }
}

function fmtShort(iso: string, lang: "en" | "zh"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (lang === "zh") return `${m}月${day}日 ${hh}:${mm}`;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${day}, ${hh}:${mm}`;
}

function countdownText(iso: string, lang: "en" | "zh"): string {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return lang === "zh" ? "已开售" : "On sale";
  const min = Math.floor(diff / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (lang === "zh") {
    if (d > 0) return `还有 ${d} 天 ${h} 小时`;
    if (h > 0) return `还有 ${h} 小时 ${m} 分钟`;
    return `还有 ${m} 分钟`;
  }
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
}

/* Picker/row date info for an event: nearest upcoming date
   first, then pending (dateless), then past. */
function eventDateInfo(
  ev: CalendarEvent,
  lang: "en" | "zh"
): { label: string; group: 0 | 1 | 2; sort: number } {
  const now = new Date();
  const today = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  const fmt = (y: number, m: number, d?: number) => {
    if (lang === "zh") return d ? (y === today.year ? `${m}月${d}日` : `${y}年${m}月${d}日`) : `${y}年${m}月`;
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return d ? `${months[m - 1]} ${d}${y === today.year ? "" : `, ${y}`}` : `${months[m - 1]} ${y}`;
  };
  if (ev.kind === "yearly") {
    const n = nearestYearlyOccurrence(ev, today);
    if (n?.type === "date") return { label: fmt(n.year, n.month, n.day), group: 0, sort: n.year * 10000 + n.month * 100 + n.day };
    if (n?.type === "month") return { label: fmt(n.year, n.month), group: 0, sort: n.year * 10000 + n.month * 100 };
    return { label: lang === "zh" ? "待定" : "Pending", group: 1, sort: 0 };
  }
  const dates = ev.occurrences
    .filter((o) => o.day != null && o.month != null && o.year != null)
    .map((o) => ({ y: o.year!, m: o.month!, d: o.day!, key: o.year! * 10000 + o.month! * 100 + o.day! }))
    .sort((a, b) => a.key - b.key);
  if (dates.length === 0) {
    const rough = ev.roughTime?.trim();
    return {
      label: lang === "zh" ? `待定${rough ? ` · ${rough}` : ""}` : `Pending${rough ? ` · ${rough}` : ""}`,
      group: 1,
      sort: 0,
    };
  }
  const todayKey = today.year * 10000 + today.month * 100 + today.day;
  const upcoming = dates.find((d) => d.key >= todayKey);
  if (upcoming) return { label: fmt(upcoming.y, upcoming.m, upcoming.d), group: 0, sort: upcoming.key };
  const last = dates[dates.length - 1];
  return { label: fmt(last.y, last.m, last.d), group: 2, sort: -last.key };
}

function eventCity(ev: CalendarEvent): string {
  return ev.city?.trim() || ev.occurrences.find((o) => o.city?.trim())?.city?.trim() || "";
}

export default function Reminders({ lang }: { lang: "en" | "zh" }) {
  const [reminders, setReminders] = useState<Reminder[]>(loadReminders);
  const [text, setText] = useState("");
  const [saleTime, setSaleTime] = useState("");
  const [platform, setPlatform] = useState("");
  const [price, setPrice] = useState("");
  /* Event link picker state. Events are re-read on focus so
     a just-created/deleted activity is reflected. */
  const [events, setEvents] = useState<CalendarEvent[]>(() => loadEvents());
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerIndex, setPickerIndex] = useState(0);
  const nameWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refresh = () => setEvents(loadEvents());
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const eventById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  const pickerItems = useMemo(() => {
    const q = text.trim().toLowerCase();
    const pool = events.filter((e) => e.status !== "cancelled");
    const matched = q ? pool.filter((e) => e.title.toLowerCase().includes(q)) : pool;
    return matched
      .map((e) => ({ ev: e, info: eventDateInfo(e, lang) }))
      .sort((a, b) => a.info.group - b.info.group || a.info.sort - b.info.sort)
      .slice(0, 8);
  }, [events, text, lang]);

  const pickEvent = (ev: CalendarEvent) => {
    setText(ev.title);
    setLinkedId(ev.id);
    setPickerOpen(false);
  };

  const openLinkedEvent = (id: string) => {
    localStorage.setItem("editEventId", id);
    window.dispatchEvent(new CustomEvent("app:open-event", { detail: id }));
  };
  // Re-render once a minute so the 抢票 countdowns stay live.
  const [, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(reminders));
  }, [reminders]);

  // Only ticket entries render. Old todo entries stay in the
  // stored array untouched (see header comment).
  const ticketItems = useMemo(() => reminders.filter((r) => r.tag === "ticket"), [reminders]);

  const sorted = useMemo(() => {
    const time = (r: Reminder) => (r.due ? new Date(r.due).getTime() : Number.POSITIVE_INFINITY);
    return [...ticketItems].sort((a, b) => {
      const da = isDoneStatus(effectiveStatus(a));
      const db = isDoneStatus(effectiveStatus(b));
      if (da !== db) return da ? 1 : -1;
      return time(a) - time(b);
    });
  }, [ticketItems]);

  const doneCount = ticketItems.filter((r) => isDoneStatus(effectiveStatus(r))).length;

  const add = () => {
    const t = text.trim();
    if (!t) return;
    const item: Reminder = {
      id: uid(),
      text: t,
      tag: "ticket",
      done: false,
      ticketStatus: "not_started",
    };
    if (saleTime) {
      item.saleTime = saleTime;
      item.due = saleTime;
    }
    if (platform.trim()) item.platform = platform.trim();
    if (price.trim()) item.price = price.trim();
    if (linkedId) item.eventId = linkedId;
    setReminders((prev) => [item, ...prev]);
    setText("");
    setSaleTime("");
    setPlatform("");
    setPrice("");
    setLinkedId(null);
    setPickerOpen(false);
  };

  const remove = (id: string) => setReminders((prev) => prev.filter((r) => r.id !== id));

  /* Tap the circle: cycle 未开售 → 待抢 → 已抢到 → 没抢到 →
     未开售…. The done flag is kept in sync (done ⇔ 已抢到
     or 没抢到) so sorting and clear-done behave as before. */
  const cycleStatus = (id: string) =>
    setReminders((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const next = TICKET_STATUS_LIST[(TICKET_STATUS_LIST.indexOf(effectiveStatus(r)) + 1) % TICKET_STATUS_LIST.length];
        return { ...r, ticketStatus: next, done: isDoneStatus(next) };
      })
    );

  // Only finished TICKET items （已抢到 / 没抢到） are cleared —
  // stored todos are never deleted by this card.
  const clearDone = () =>
    setReminders((prev) => prev.filter((r) => !(r.tag === "ticket" && isDoneStatus(effectiveStatus(r)))));

  const inputCls =
    "outline-none text-[15px] bg-white/70 rounded-md border border-ink/20 px-3 py-2 placeholder:text-muted focus:bg-white min-w-0 h-[40px]";
  return (
    <div className="card px-4 py-5">
      {/* Header row is a fixed 16px: the clear-done button lives
          here (right side) instead of under the list, so its
          appearing/disappearing can never change the card height. */}
      <div className="flex items-center justify-between h-[16px] mb-2">
        <h2 className="font-mono text-[11px] leading-[16px] uppercase tracking-[0.25em] text-ink">{lang === "en" ? "Reminders" : "提醒"}</h2>
        {doneCount > 0 && (
          <button onClick={clearDone} className="font-mono text-[11px] leading-[16px] uppercase tracking-wider text-muted hover:text-ink">
            {lang === "en" ? `Clear done (${doneCount})` : `清除已完成 (${doneCount})`}
          </button>
        )}
      </div>

      {/* Add row — ticket form: event name + sale time + platform + price */}
      <div className="space-y-2 mb-2">
        <div className="flex gap-2">
          {/* Name input + optional event-link picker. Typing
              (or focusing) lists matching activities —
              upcoming dated first with date + city, pending
              ones marked 待定. Picking fills the title and
              links the reminder; free text stays allowed.
              The linked pill sits inside the input so the
              card height never changes. */}
          <div
            ref={nameWrapRef}
            className="relative flex-1 min-w-0"
            onBlur={(e) => {
              if (!nameWrapRef.current?.contains(e.relatedTarget as Node)) setPickerOpen(false);
            }}
          >
            <input
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (!e.target.value.trim()) setLinkedId(null);
                setPickerIndex(0);
                setPickerOpen(true);
              }}
              onFocus={() => {
                setEvents(loadEvents());
                setPickerIndex(0);
                setPickerOpen(true);
              }}
              onKeyDown={(e) => {
                if (pickerOpen && pickerItems.length > 0) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setPickerIndex((i) => (i + 1) % pickerItems.length);
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setPickerIndex((i) => (i - 1 + pickerItems.length) % pickerItems.length);
                    return;
                  }
                  if (e.key === "Enter") {
                    e.preventDefault();
                    pickEvent(pickerItems[pickerIndex].ev);
                    return;
                  }
                  if (e.key === "Escape") {
                    setPickerOpen(false);
                    return;
                  }
                }
                if (e.key === "Enter") add();
              }}
              placeholder={lang === "en" ? "Enter an event name" : "请输入活动名称"}
              className={`${inputCls} w-full ${linkedId ? "pr-[76px]" : ""}`}
              role="combobox"
              aria-expanded={pickerOpen}
              aria-label={lang === "en" ? "Event name; pick an activity to link, or type freely" : "活动名称；可选择活动关联，也可直接输入"}
            />
            {linkedId && (
              <span className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 h-[20px] px-1.5 rounded-md bg-status-confirmed-bg text-status-confirmed-text text-[10px] whitespace-nowrap">
                {lang === "en" ? "Linked" : "已关联"}
                <button
                  type="button"
                  aria-label={lang === "en" ? "Unlink" : "取消关联"}
                  className="w-3.5 h-[20px] flex items-center justify-center hover:text-ink"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setLinkedId(null)}
                >
                  ×
                </button>
              </span>
            )}
            {pickerOpen && (
              <div className="venue-search-menu" role="listbox" style={{ maxHeight: 240 }}>
                <p className="venue-search-hint">
                  {lang === "en"
                    ? "Pick an activity to link — optional. Free text is fine."
                    : "请选择要关联的活动，可不选；直接输入亦可。"}
                </p>
                {pickerItems.length === 0 && (
                  <p className="venue-search-hint">{lang === "en" ? "No matching activities." : "无匹配活动。"}</p>
                )}
                {pickerItems.map(({ ev, info }, i) => (
                  <div
                    key={ev.id}
                    role="option"
                    aria-selected={i === pickerIndex}
                    className={`venue-search-option${i === pickerIndex ? " venue-search-option-active" : ""}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickEvent(ev);
                    }}
                    onMouseEnter={() => setPickerIndex(i)}
                  >
                    <span className="venue-search-main">
                      <span className="venue-search-name">{ev.title}</span>
                      <span className="venue-search-meta">
                        <span className="venue-search-city">{info.label}</span>
                        {eventCity(ev) && <span className="venue-search-city">{eventCity(ev)}</span>}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button onClick={add} className="btn-code shrink-0">
            {lang === "en" ? "Add" : "添加"}
          </button>
        </div>
        {/* nowrap, and the DATETIME gets first claim on the
            width: 166px at 12px shows the full
            "2026/12/11, 19:30" value — year included — plus
            the picker icon in Chrome (at 142px the year
            segment clipped). Platform flexes in what is
            left, price fixed 54px. Row height stays 32px. */}
        <div className="flex flex-nowrap gap-1.5">
          <input
            type="datetime-local"
            value={saleTime}
            onChange={(e) => setSaleTime(e.target.value)}
            className="outline-none text-[12px] bg-white/70 rounded-md border border-ink/20 px-1.5 py-1.5 placeholder:text-muted focus:bg-white h-[32px] w-[166px] shrink-0"
            aria-label={lang === "en" ? "Sale time" : "开售时间"}
            title={lang === "en" ? "Sale time" : "开售时间"}
          />
          <input
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            placeholder={lang === "en" ? "Platform" : "平台"}
            title={platform || (lang === "en" ? "Platform" : "平台")}
            className="outline-none text-[11px] bg-white/70 rounded-md border border-ink/20 px-1.5 py-1.5 placeholder:text-muted focus:bg-white h-[32px] flex-1 min-w-0"
          />
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder={lang === "en" ? "Price" : "票价"}
            title={price || (lang === "en" ? "Price" : "票价")}
            className="outline-none text-[11px] bg-white/70 rounded-md border border-ink/20 px-1.5 py-1.5 placeholder:text-muted focus:bg-white h-[32px] w-[54px] shrink-0"
          />
        </div>
      </div>

      {/* Ticket list — FIXED height: exactly 3 rows of 68px +
          2 gaps of 6px = 216px, whatever the item count (0, 1,
          3, 10…). The 4th item onward scrolls inside the list
          (overscroll-contain keeps the page still). Card =
          40 padding + 24 header + 88 form + 216 list = 368px;
          Notes gives back 18px (332px), so the left column
          still sums to 368 + 12 + 332 = 712 ≤ 723. */}
      <div className="flex flex-col gap-1.5 h-[216px] overflow-y-auto overscroll-contain pr-0.5">
        {sorted.length === 0 && (
          <div className="h-full flex items-center">
            <p className="text-sm text-muted">
              {lang === "en" ? "No ticket grabs yet." : "暂无抢票事项。"}
            </p>
          </div>
        )}
        {sorted.map((r) => {
          const status = effectiveStatus(r);
          const done = isDoneStatus(status);
          const showCountdown = !!r.saleTime && !done;
          const diff = r.saleTime ? new Date(r.saleTime).getTime() - Date.now() : 0;
          const urgent = showCountdown && diff <= 48 * 3600000;
          /* Linked activity: live lookup — a deleted event
             leaves the title text and an inert (absent) link. */
          const linkedEv = r.eventId ? eventById.get(r.eventId) : undefined;
          const statusAria =
            lang === "en"
              ? `Status: ${TICKET_STATUS_LABEL.en[status]}, tap to change`
              : `状态：${TICKET_STATUS_LABEL.zh[status]}，点击切换`;
          return (
            /* One ticket row, fixed 68px, two lines:
               line 1 (22px): status circle + title + countdown
               + delete; line 2 (up to 2×18px, wraps): date ·
               platform · price · status word — every item
               fully visible, nothing truncates. */
            <div key={r.id} className="h-[68px] shrink-0 overflow-hidden text-[15px]">
              <div className="flex items-center gap-2 h-[22px]">
                <button
                  onClick={() => cycleStatus(r.id)}
                  aria-label={statusAria}
                  title={statusAria}
                  className={`shrink-0 w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] leading-none transition-colors ${STATUS_CIRCLE[status]}`}
                >
                  {status === "got" ? "✓" : status === "missed" ? "✕" : ""}
                </button>
                {linkedEv ? (
                  <button
                    onClick={() => openLinkedEvent(linkedEv.id)}
                    title={lang === "en" ? `Open activity: ${linkedEv.title}` : `打开活动：${linkedEv.title}`}
                    className={`flex-1 min-w-0 truncate text-left leading-[22px] hover:underline ${
                      status === "missed" ? "line-through text-muted" : "text-ink"
                    }`}
                  >
                    {r.text}
                    <span aria-hidden className="text-folder-pending-bg text-xs"> ↗</span>
                  </button>
                ) : (
                  <p
                    title={r.text}
                    className={`flex-1 min-w-0 truncate leading-[22px] ${
                      status === "missed" ? "line-through text-muted" : "text-ink"
                    }`}
                  >
                    {r.text}
                  </p>
                )}
                {showCountdown && (
                  <span
                    className={`shrink-0 whitespace-nowrap text-xs leading-[22px] ${
                      urgent ? "text-folder-pending-bg font-semibold" : "text-muted"
                    }`}
                  >
                    {countdownText(r.saleTime!, lang)}
                  </span>
                )}
                <button
                  onClick={() => remove(r.id)}
                  aria-label={lang === "en" ? "Delete" : "删除"}
                  className="shrink-0 w-5 h-[22px] flex items-center justify-center text-muted hover:text-ink text-base leading-none"
                >
                  ×
                </button>
              </div>
              <div className="pl-[26px] mt-[4px] flex flex-wrap items-center gap-x-1.5 gap-y-0 text-xs leading-[18px] text-muted">
                {r.due && <span className="whitespace-nowrap">{fmtShort(r.due, lang)}</span>}
                {r.platform && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="whitespace-nowrap">{r.platform}</span>
                  </>
                )}
                {r.price && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="whitespace-nowrap">{r.price}</span>
                  </>
                )}
                <span aria-hidden>·</span>
                <span className={`whitespace-nowrap ${STATUS_WORD[status]}`}>
                  {TICKET_STATUS_LABEL[lang][status]}
                </span>
                {linkedEv && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="whitespace-nowrap">
                      {lang === "en" ? "Show" : "活动"} {eventDateInfo(linkedEv, lang).label}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
