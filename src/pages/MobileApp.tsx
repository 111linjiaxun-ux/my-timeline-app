import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Menu, Plus, X, ChevronLeft, ChevronRight } from "lucide-react";
import Calendar, { type CalendarFormApi } from "../components/Calendar";
import Reminders from "../components/Reminders";
import Notes from "../components/Notes";
import {
  type CalendarEvent,
  type Occurrence,
  attendanceSuffixLang,
  datedOccurrences,
  isOccurrenceHeld,
  isPending,
  occurrenceMatchesEvent,
  rescheduledOriginalDate,
  shortOriginalDate,
  occurrenceDateLabelLang,
  specialOccurrenceStar,
} from "../types/event";
import {
  type CategoryItem,
  categoryBg,
  categoryDisplayLabel,
  categoryEnglishLabel,
  loadCategoryList,
  orderedCategories,
} from "../lib/categories";
import { setLang, useLang } from "../lib/i18n";

/* ─────────────────────────────────────────────────────────────
   MobileApp — 手机版 App 外壳 v2（月历页借参考图排版：白底、大字月份、色块格子、底部统计；侧边栏保留）（<768px，App.tsx 按宽度选择）。

   一屏一个内容，页面本身不滚动（100dvh + overflow hidden）：
   顶部栏（菜单 / 标题或月份切换 / 新建）+ 侧边栏抽屉切换
   月历 / 全部活动 / 全年 / 待定 / 场馆册 / 提醒与笔记。
   列表页只在列表区域内部滚动。

   数据与桌面版同一份 localStorage "events"：这里只读展示，
   绝不写 events。编辑 / 新建复用现有表单——把 Calendar 组件
   隐藏挂载（高度 0、溢出裁剪）只承载它的编辑弹窗，通过
   formApiRef 打开新建、通过 "app:open-event" 打开已有活动
   （和 Reminders 关联活动同一条通道）。表单保存后 Calendar
   写回 localStorage，这里轮询发现变化就刷新列表。

   桌面版 Home / Calendar 布局完全不动。
   ───────────────────────────────────────────────────────────── */

type MobilePage = "month" | "all" | "year" | "pending" | "quick" | "reminders";

const PAGE_TITLES: Record<MobilePage, { zh: string; en: string }> = {
  month: { zh: "月历", en: "Calendar" },
  all: { zh: "全部活动", en: "All activities" },
  year: { zh: "全年", en: "Annual" },
  pending: { zh: "待定", en: "Pending" },
  quick: { zh: "Quick · 待整理", en: "Quick · Inbox" },
  reminders: { zh: "提醒与笔记", en: "Reminders & notes" },
};

function readEvents(): CalendarEvent[] {
  try {
    const raw = localStorage.getItem("events");
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as CalendarEvent[]) : [];
  } catch {
    return [];
  }
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const dateKey = (o: Occurrence) =>
  o.year != null && o.month != null && o.day != null
    ? o.year * 10000 + o.month * 100 + o.day
    : Number.MAX_SAFE_INTEGER;

export default function MobileApp() {
  const lang = useLang();
  const navigate = useNavigate();
  const [page, setPage] = useState<MobilePage>("month");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [events, setEvents] = useState<CalendarEvent[]>(() => readEvents());
  const [categories, setCategories] = useState<CategoryItem[]>(() => loadCategoryList());
  const formApiRef = useRef<CalendarFormApi | null>(null);

  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth() + 1); // 1-12
  const [sheetDay, setSheetDay] = useState<number | null>(null);
  const [filterCat, setFilterCat] = useState<string | null>(null);
  const [onlyNotAttended, setOnlyNotAttended] = useState(false);
  /* + 选择小块与 Quick 极简表单 */
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [quickDraft, setQuickDraft] = useState<{
    id: string | null;
    title: string;
    hasDate: boolean;
    date: string; // yyyy-mm-dd
    roughTime: string;
    notes: string;
    link: string;
  } | null>(null);

  /* 表单在隐藏的 Calendar 里保存后写回 localStorage；同标签页
     不触发 storage 事件，所以轮询原始字符串，变了就刷新。
     分类同理（表单里可能新建分类）。 */
  useEffect(() => {
    let lastEvents = localStorage.getItem("events");
    let lastCats = localStorage.getItem("categories");
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const ev = localStorage.getItem("events");
      if (ev !== lastEvents) {
        lastEvents = ev;
        setEvents(readEvents());
      }
      const cats = localStorage.getItem("categories");
      if (cats !== lastCats) {
        lastCats = cats;
        setCategories(loadCategoryList());
      }
    }, 700);
    return () => window.clearInterval(timer);
  }, []);

  const openEdit = (ev: CalendarEvent) => {
    setSheetDay(null);
    window.dispatchEvent(new CustomEvent<string>("app:open-event", { detail: ev.id }));
  };

  const openNew = () => {
    const api = formApiRef.current;
    if (!api) return;
    if (page === "year") api.newAnnual();
    else if (page === "pending") api.newPending();
    else api.newToday();
  };

  const todayStr = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;

  const openQuickNew = () =>
    setQuickDraft({ id: null, title: "", hasDate: true, date: todayStr, roughTime: "", notes: "", link: "" });

  const openQuickEdit = (ev: CalendarEvent) => {
    const occ = (ev.occurrences ?? [])[0];
    const hasDate = occ?.year != null && occ?.month != null && occ?.day != null;
    setSheetDay(null);
    setQuickDraft({
      id: ev.id,
      title: ev.title,
      hasDate,
      date: hasDate ? `${occ!.year}-${pad2(occ!.month!)}-${pad2(occ!.day!)}` : todayStr,
      roughTime: ev.roughTime ?? "",
      notes: ev.notes ?? "",
      link: ev.link ?? "",
    });
  };

  const saveQuick = () => {
    if (!quickDraft || !quickDraft.title.trim()) return;
    const [y, m, d] = quickDraft.date.split("-").map(Number);
    const ev: CalendarEvent = {
      id: quickDraft.id ?? `quick-${Date.now().toString()}`,
      title: quickDraft.title.trim(),
      kind: "note",
      quick: true,
      occurrences:
        quickDraft.hasDate && y && m && d ? [{ year: y, month: m, day: d }] : [],
      roughTime: quickDraft.hasDate ? undefined : quickDraft.roughTime.trim() || undefined,
      notes: quickDraft.notes.trim() || undefined,
      link: quickDraft.link.trim() || undefined,
    };
    formApiRef.current?.saveQuick(ev);
    setQuickDraft(null);
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth - 1 + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth() + 1);
    setSheetDay(null);
  };

  /* ── 月历格子：42 格（6 行），与桌面版同一显示规则 ── */
  const cells = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth - 1, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const prevDays = new Date(viewYear, viewMonth - 1, 0).getDate();
    const out: { day: number; offset: -1 | 0 | 1 }[] = [];
    for (let i = firstDow - 1; i >= 0; i--) out.push({ day: prevDays - i, offset: -1 });
    for (let d = 1; d <= daysInMonth; d++) out.push({ day: d, offset: 0 });
    let next = 1;
    while (out.length < 42) out.push({ day: next++, offset: 1 });
    return out;
  }, [viewYear, viewMonth]);

  const eventsOnDay = (day: number) =>
    events.filter((e) => {
      const orig = rescheduledOriginalDate(e);
      return (
        (e.occurrences ?? []).some(
          (o) => isOccurrenceHeld(e, o) && occurrenceMatchesEvent(e, o, viewYear, viewMonth, day)
        ) ||
        (orig != null && orig.year === viewYear && orig.month === viewMonth && orig.day === day)
      );
    });

  /* 院线 / 影迷连看：同一天每部各占一行（第一部用活动
     标题，额外部用各自片名）；其他活动一天一行。 */
  const isFilmOnceEvent = (ev: CalendarEvent) =>
    ev.category === "Film" && ev.kind === "once" && (ev.subType === "theatrical" || ev.subType === "fan");
  /* ghost = 改期原日期标记条目（v16）：原日期格灰色删线 +
     「改期→新日期」，点开同一活动；新日期正常条目。 */
  const dayEntries = (
    day: number
  ): { ev: CalendarEvent; occ: Occurrence | undefined; ghost?: boolean }[] =>
    eventsOnDay(day).flatMap((ev) => {
      const occs = (ev.occurrences ?? []).filter(
        (o) => isOccurrenceHeld(ev, o) && occurrenceMatchesEvent(ev, o, viewYear, viewMonth, day)
      );
      const orig = rescheduledOriginalDate(ev);
      const isGhostDay =
        orig != null && orig.year === viewYear && orig.month === viewMonth && orig.day === day && occs.length === 0;
      if (isGhostDay) return [{ ev, occ: datedOccurrences(ev)[0], ghost: true }];
      return isFilmOnceEvent(ev) ? occs.map((occ) => ({ ev, occ })) : [{ ev, occ: occs[0] }];
    });
  const sortedDayEntries = (day: number) =>
    [...dayEntries(day)].sort((a, b) => {
      const ta = a.occ?.time ?? "";
      const tb = b.occ?.time ?? "";
      if (ta && tb) return ta.localeCompare(tb) || a.ev.title.localeCompare(b.ev.title);
      if (ta) return -1;
      if (tb) return 1;
      return a.ev.title.localeCompare(b.ev.title);
    });

  /* 已参加判断（按场次）：年度活动看 attendedYears 是否含该场年份，
     其他活动看 attended 开关。与桌面版同一字段语义。 */
  const isAttendedOcc = (ev: CalendarEvent, occ: Occurrence | undefined) =>
    ev.kind === "yearly"
      ? occ?.year != null && (ev.attendedYears ?? []).includes(occ.year)
      : ev.attended === true;

  /* ── 全部活动：每场一行，按日期排序 ── */
  const allRows = useMemo(() => {
    const rows: { ev: CalendarEvent; occ: Occurrence }[] = [];
    for (const ev of events) {
      if (ev.quick) continue;
      if (filterCat && ev.category !== filterCat) continue;
      for (const occ of datedOccurrences(ev)) {
        if (!isOccurrenceHeld(ev, occ)) continue;
        if (onlyNotAttended && isAttendedOcc(ev, occ)) continue;
        rows.push({ ev, occ });
      }
    }
    rows.sort(
      (a, b) =>
        dateKey(a.occ) - dateKey(b.occ) ||
        (a.occ.time ?? "").localeCompare(b.occ.time ?? "") ||
        a.ev.title.localeCompare(b.ev.title)
    );
    return rows;
  }, [events, filterCat, onlyNotAttended]);

  const pendingEvents = useMemo(
    () => events.filter((e) => !e.quick && isPending(e)),
    [events]
  );

  /* Quick 待整理：有日期的按日期在前，没日期的在后 */
  const quickEvents = useMemo(() => {
    const list = events.filter((e) => e.quick);
    const key = (e: CalendarEvent) => {
      const o = (e.occurrences ?? [])[0];
      return o?.year != null && o?.month != null && o?.day != null
        ? o.year * 10000 + o.month * 100 + o.day
        : Number.MAX_SAFE_INTEGER;
    };
    return list.sort((a, b) => key(a) - key(b) || a.title.localeCompare(b.title));
  }, [events]);

  /* ── 全年：年度活动按举办月份分组（无月份的放最后） ── */
  const annualGroups = useMemo(() => {
    const yearly = events.filter((e) => e.kind === "yearly");
    const groups: { month: number | null; items: CalendarEvent[] }[] = [];
    for (let m = 1; m <= 12; m++) {
      const items = yearly.filter((e) => (e.recurrence ?? []).includes(m));
      if (items.length) groups.push({ month: m, items });
    }
    const unscheduled = yearly.filter((e) => !(e.recurrence ?? []).length);
    if (unscheduled.length) groups.push({ month: null, items: unscheduled });
    return groups;
  }, [events]);

  const pillBg = (ev: CalendarEvent) =>
    ev.status === "cancelled" ? "#dedee1" : categoryBg(ev.category, categories) ?? "#eef3f6";

  const placeOf = (ev: CalendarEvent, occ?: Occurrence) =>
    [
      occ?.city ?? ev.city,
      ev.category === "Film" ? occ?.cinema : occ?.venue ?? ev.venue,
    ]
      .filter(Boolean)
      .join(" · ");

  /* 副行标记：* 号在标题旁，具体是哪种（首映礼 / 见面会 /
     观影团）在这里写明；改期 ghost 写「改期→新日期」。 */
  const markersOf = (ev: CalendarEvent, occ?: Occurrence, ghost?: boolean) =>
    [
      ev.status === "cancelled" ? (lang === "zh" ? "已取消" : "Cancelled") : "",
      ghost
        ? `${lang === "zh" ? "改期" : "Rescheduled"}→${occ ? shortOriginalDate(occurrenceDateLabelLang(occ, lang), lang) : ""}`
        : ev.status === "rescheduled"
          ? `${lang === "zh" ? "改期" : "Rescheduled"}${ev.rescheduledFrom?.trim() ? ` · ${lang === "zh" ? "原定" : "Originally"} ${shortOriginalDate(ev.rescheduledFrom.trim(), lang)}` : ""}`
          : "",
      occ?.isPremiere ? (lang === "zh" ? "*首映礼" : "*Premiere") : "",
      occ?.isMeetup ? (lang === "zh" ? "*见面会" : "*Meet-up") : "",
      occ?.isGroupViewing
        ? `*${lang === "zh" ? "观影团" : "Group viewing"}${occ.organizer?.trim() ? ` · ${occ.organizer.trim()}` : ""}`
        : "",
      ev.kind === "yearly" ? (lang === "zh" ? "每年" : "Annual") : "",
      attendanceSuffixLang(ev, lang).replace(/^[·\s]+/, ""),
    ].filter(Boolean);

  const weekdayLabels =
    lang === "zh"
      ? ["日", "一", "二", "三", "四", "五", "六"]
      : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  /* ── 月历底部统计：本月场次 / 有活动的天数 / 分类占比 ── */
  const monthStats = useMemo(() => {
    const days = new Set<number>();
    const byCat = new Map<string, number>();
    let total = 0;
    for (const ev of events) {
      if (ev.quick) continue;
      for (const occ of ev.occurrences ?? []) {
        if (!isOccurrenceHeld(ev, occ)) continue;
        if (occ.year === viewYear && occ.month === viewMonth && occ.day != null) {
          total++;
          days.add(occ.day);
          const cat = ev.category ?? "Other";
          byCat.set(cat, (byCat.get(cat) ?? 0) + 1);
        }
      }
    }
    const segments = [...byCat.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([cat, n]) => ({
        cat,
        n,
        bg: categoryBg(cat, categories) ?? "#eef3f6",
      }));
    return { total, dayCount: days.size, segments };
  }, [events, categories, viewYear, viewMonth]);

  const drawerItems: { id: MobilePage | "venues"; zh: string; en: string }[] = [
    { id: "month", zh: "月历", en: "Calendar" },
    { id: "all", zh: "全部活动", en: "All activities" },
    { id: "year", zh: "全年", en: "Annual" },
    { id: "pending", zh: "待定", en: "Pending" },
    { id: "quick", zh: "Quick · 待整理", en: "Quick · Inbox" },
    { id: "venues", zh: "场馆册", en: "Venues" },
    { id: "reminders", zh: "提醒与笔记", en: "Reminders & notes" },
  ];

  const eventRow = (
    ev: CalendarEvent,
    occ: Occurrence | undefined,
    dateLabel: string,
    grayAttended = false,
    ghost = false
  ) => {
    /* 全部活动页：已参加的行变灰（不加删线，与已取消区分），仍可点开编辑 */
    const attendedGray =
      grayAttended && ev.status !== "cancelled" && isAttendedOcc(ev, occ);
    return (
    <button
      key={`${ev.id}-${dateLabel}-${occ?.time ?? ""}-${occ?.film ?? ""}`}
      type="button"
      onClick={() => (ev.quick ? openQuickEdit(ev) : openEdit(ev))}
      className={`flex w-full items-start gap-3 rounded-xl px-3.5 py-3 text-left shadow-soft active:bg-[#f7f7f8] ${
        attendedGray ? "bg-[#fafafa]" : "bg-white"
      }`}
    >
      <span
        aria-hidden
        className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border border-ink/10 ${
          attendedGray ? "opacity-40" : ""
        }`}
        style={{ backgroundColor: pillBg(ev) }}
      />
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-[15px] leading-snug ${
            ev.status === "cancelled" || ghost
              ? "text-[#616168] line-through"
              : attendedGray
                ? "text-[#9a9aa0]"
                : "text-ink"
          }`}
        >
          {ev.quick ? `○ ${ev.title}` : isFilmOnceEvent(ev) && occ?.film ? occ.film : ev.title}
          {specialOccurrenceStar(occ) && <span className="special-star">*</span>}
        </span>
        <span
          className={`mt-0.5 line-clamp-2 font-mono text-[11px] leading-[15px] ${
            attendedGray ? "text-[#b8b8bd]" : "text-muted"
          }`}
        >
          {[
            dateLabel,
            occ?.time,
            ev.quick
              ? "Quick"
              : lang === "zh"
              ? categoryDisplayLabel(ev.category ?? "Other")
              : (categoryEnglishLabel(
                  categories.find((c) => c.label === ev.category) ??
                    ({ label: ev.category ?? "Other" } as CategoryItem)
                ) ?? ev.category),
            isFilmOnceEvent(ev) ? "" : occ?.film,
            placeOf(ev, occ),
            occ?.hall,
            occ?.format,
            occ?.price
              ? /^\d/.test(occ.price.trim())
                ? `¥${occ.price.trim()}`
                : occ.price
              : "",
            ...markersOf(ev, occ, ghost),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      <span aria-hidden className={`shrink-0 ${attendedGray ? "text-[#c4c4c9]" : "text-muted"}`}>›</span>
    </button>
    );
  };

  return (
    <div
      className={`mobile-app flex flex-col overflow-hidden text-ink ${page === "month" ? "bg-white" : "bg-paper"}`}
      style={{ height: "100dvh" }}
    >
      {/* 隐藏挂载现有 Calendar：只承载它的编辑表单弹窗。
          高度 0 + 溢出裁剪藏起桌面版日历本体；弹窗是 fixed
          定位，不受裁剪影响。不要给它加 pointer-events-none，
          否则弹窗也点不了。 */}
      <div aria-hidden className="h-0 overflow-hidden">
        <Calendar formApiRef={formApiRef} />
      </div>

      {/* ── 顶部栏：菜单 + 大标题 + 新建（月历页月份导航在内容区） ── */}
      <header
        className={`relative z-20 flex shrink-0 items-center gap-1 px-2 pb-1 ${page === "month" ? "bg-white" : "bg-paper"}`}
        style={{ paddingTop: "max(env(safe-area-inset-top), 8px)" }}
      >
        <button
          type="button"
          aria-label={lang === "zh" ? "菜单" : "Menu"}
          onClick={() => setDrawerOpen(true)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-[#f4f4f6]"
        >
          <Menu size={22} strokeWidth={1.8} />
        </button>
        {/* 中间：小标题一行 + 月份切换一行，两行总高约一个菜单按钮 */}
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center">
          <h1 className="font-mobile-title max-w-full truncate text-center text-[13px] leading-tight text-ink">
            {page === "month"
              ? lang === "zh"
                ? "我的时间线"
                : "My Timeline"
              : PAGE_TITLES[page][lang]}
          </h1>
          {page === "month" && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label={lang === "zh" ? "上个月" : "Previous month"}
                onClick={() => shiftMonth(-1)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink active:bg-[#f4f4f6]"
              >
                <ChevronLeft size={15} strokeWidth={2.4} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewYear(today.getFullYear());
                  setViewMonth(today.getMonth() + 1);
                  setSheetDay(null);
                }}
                className="font-mobile-num text-[21px] leading-none text-ink"
              >
                {viewYear}.{pad2(viewMonth)}.
              </button>
              <button
                type="button"
                aria-label={lang === "zh" ? "下个月" : "Next month"}
                onClick={() => shiftMonth(1)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink active:bg-[#f4f4f6]"
              >
                <ChevronRight size={15} strokeWidth={2.4} />
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label={lang === "zh" ? "新活动" : "New activity"}
          onClick={() => setAddMenuOpen(true)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-white active:opacity-85"
        >
          <Plus size={22} strokeWidth={2} />
        </button>
      </header>

      {/* ── 页面区：一页一个内容，本身不滚动 ── */}
      <main
        className="relative z-10 flex min-h-0 flex-1 flex-col px-3"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 10px)" }}
      >
        {page === "month" && (
          <section className="flex min-h-0 flex-1 flex-col bg-white px-1">
            <div className="grid shrink-0 grid-cols-7 pt-3">
              {weekdayLabels.map((d) => (
                <div key={d} className="pb-1 text-center text-[12px] text-[#a7a7b3]">
                  {d}
                </div>
              ))}
            </div>

            {/* 月格：无活动只有淡灰日期；有活动整格分类色块 */}
            <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 gap-1.5">
              {cells.map((cell, i) => {
                const other = cell.offset !== 0;
                const dayEntriesCell = other ? [] : sortedDayEntries(cell.day);
                const dayEvents = dayEntriesCell.map((e) => e.ev);
                const isToday =
                  !other &&
                  cell.day === today.getDate() &&
                  viewMonth === today.getMonth() + 1 &&
                  viewYear === today.getFullYear();
                const first = dayEvents[0];
                const firstGhost = dayEntriesCell[0]?.ghost === true;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      if (other) shiftMonth(cell.offset);
                      else if (isToday && dayEvents.length === 0)
                        formApiRef.current?.newOnDate(viewYear, viewMonth, cell.day);
                      else setSheetDay(cell.day);
                    }}
                    className="relative min-h-0 overflow-visible text-left"
                  >
                    {first ? (
                      <>
                        {dayEvents.length > 1 && (
                          <span
                            aria-hidden
                            className="absolute inset-0 translate-x-[3px] translate-y-[-3px] rounded-[10px] border border-ink/10"
                            style={{ backgroundColor: pillBg(dayEvents[1]) }}
                          />
                        )}
                        <span
                          className={`absolute inset-0 flex flex-col justify-between overflow-hidden rounded-[10px] p-1.5 ${
                            first.kind === "note"
                              ? "border border-dashed border-ink/30 bg-white"
                              : ""
                          } ${isToday ? "ring-2 ring-ink ring-inset" : ""} ${
                            sheetDay === cell.day ? "ring-2 ring-[#b3402f] ring-inset" : ""
                          }`}
                          style={
                            first.kind === "note" && !firstGhost
                              ? undefined
                              : { backgroundColor: firstGhost ? "#dedee1" : pillBg(first) }
                          }
                        >
                          <span className="flex items-baseline justify-between gap-1">
                            <span
                              className={`font-mobile-num text-[14px] leading-none ${
                                isToday ? "text-[#b3402f]" : "text-ink/60"
                              }`}
                            >
                              {cell.day}
                            </span>
                            <span className="truncate text-[9px] leading-none tracking-[0.08em] text-ink/45">
                              {first.quick
                                ? "○"
                                : lang === "zh"
                                ? categoryDisplayLabel(first.category ?? "Other")
                                : (categoryEnglishLabel(
                                    categories.find((c) => c.label === first.category) ??
                                      ({ label: first.category ?? "Other" } as CategoryItem)
                                  ) ?? first.category)}
                            </span>
                          </span>
                          <span className="min-w-0">
                            <span
                              className={`line-clamp-2 text-[11px] font-medium leading-[14px] text-ink ${
                                first.status === "cancelled" || firstGhost
                                  ? "text-[#616168] line-through"
                                  : ""
                              }`}
                            >
                              {isFilmOnceEvent(first) && dayEntriesCell[0]?.occ?.film ? dayEntriesCell[0].occ.film : first.title}
                              {specialOccurrenceStar(dayEntriesCell[0]?.occ) && <span className="special-star">*</span>}
                            </span>
                            {(() => {
                              const occ = dayEntriesCell[0]?.occ;
                              const meta = firstGhost
                                ? `${lang === "zh" ? "改期" : "Rescheduled"}→${occ ? shortOriginalDate(occurrenceDateLabelLang(occ, lang), lang) : ""}`
                                : [occ?.time, placeOf(first, occ)].filter(Boolean).join(" · ");
                              const undecided = first.attendance === "undecided";
                              if (!meta && !undecided) return null;
                              return (
                                <span className="mt-0.5 flex items-baseline gap-1 text-[10px] leading-[12px] text-ink/55">
                                  {meta && <span className="truncate">{meta}</span>}
                                  {undecided && (
                                    <span className="shrink-0 rounded-full border border-[#b3402f]/50 px-1 text-[9px] leading-[13px] text-[#b3402f]">
                                      {lang === "zh" ? "犹豫中" : "Maybe"}
                                    </span>
                                  )}
                                </span>
                              );
                            })()}
                          </span>
                        </span>
                        {dayEvents.length > 1 && (
                          <span className="absolute -right-1 -top-1 z-10 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-ink px-1 text-[10px] font-semibold leading-none text-white">
                            {dayEvents.length}
                          </span>
                        )}
                      </>
                    ) : (
                      <span
                        className={`flex h-full w-full flex-col items-center justify-center rounded-[10px] ${
                          isToday ? "border-2 border-ink" : ""
                        }`}
                      >
                        {isToday ? (
                          <>
                            <span className="font-mobile-num text-[15px] leading-none text-[#b3402f]">
                              {cell.day}
                            </span>
                            <Plus size={22} strokeWidth={1.8} className="mt-1 text-ink" />
                          </>
                        ) : (
                          <span
                            className={`font-mobile-num text-[19px] leading-none ${
                              other ? "text-[#d4d4dc]" : "text-[#a7a7b3]"
                            }`}
                          >
                            {cell.day}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 底部统计：本月 X 个活动 · Y 天 + 分类占比条 */}
            <div className="shrink-0 border-t border-ink/10 pb-1 pt-3">
              <p className="font-mobile-title text-[20px] leading-tight text-ink">
                {lang === "zh"
                  ? `本月 ${monthStats.total} 个活动 · ${monthStats.dayCount} 天`
                  : `${monthStats.total} activities · ${monthStats.dayCount} days`}
              </p>
              {monthStats.total > 0 && (
                <>
                  <div className="mt-2.5 flex h-[7px] overflow-hidden rounded-full bg-[#f0f0f3]">
                    {monthStats.segments.map((seg) => (
                      <span
                        key={seg.cat}
                        style={{
                          width: `${(seg.n / monthStats.total) * 100}%`,
                          backgroundColor: seg.bg,
                        }}
                      />
                    ))}
                  </div>
                  <p className="mt-1.5 truncate text-[11px] text-[#a7a7b3]">
                    {monthStats.segments
                      .map(
                        (seg) =>
                          `${
                            lang === "zh"
                              ? categoryDisplayLabel(seg.cat)
                              : categoryEnglishLabel(
                                  categories.find((c) => c.label === seg.cat) ??
                                    ({ label: seg.cat } as CategoryItem)
                                ) ?? seg.cat
                          } ${seg.n}`
                      )
                      .join(" · ")}
                  </p>
                </>
              )}
            </div>
          </section>
        )}

        {page === "all" && (
          <section className="flex min-h-0 flex-1 flex-col">
            <div className="-mx-3 flex shrink-0 gap-1.5 overflow-x-auto px-3 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button
                type="button"
                onClick={() => setFilterCat(null)}
                className={`shrink-0 rounded-full px-3.5 py-2 font-mono text-[11px] uppercase tracking-wider ${
                  filterCat === null ? "bg-ink text-white" : "bg-white text-muted shadow-soft"
                }`}
              >
                {lang === "zh" ? "全部" : "All"}
              </button>
              <button
                type="button"
                aria-pressed={onlyNotAttended}
                onClick={() => setOnlyNotAttended((v) => !v)}
                className={`shrink-0 rounded-full px-3.5 py-2 font-mono text-[11px] uppercase tracking-wider ${
                  onlyNotAttended ? "bg-ink text-white" : "bg-white text-muted shadow-soft"
                }`}
              >
                {lang === "zh" ? "只显示未参加" : "Not attended only"}
              </button>
              {orderedCategories(categories).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setFilterCat(filterCat === cat.label ? null : cat.label)}
                  className={`shrink-0 rounded-full px-3.5 py-2 font-mono text-[11px] uppercase tracking-wider ${
                    filterCat === cat.label ? "bg-ink text-white" : "text-ink shadow-soft"
                  }`}
                  style={
                    filterCat === cat.label ? undefined : { backgroundColor: cat.bg ?? "#fff" }
                  }
                >
                  {lang === "zh" ? categoryDisplayLabel(cat.label) : categoryEnglishLabel(cat) ?? cat.label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pb-1">
              {allRows.length === 0 ? (
                <p className="pt-10 text-center font-mono text-xs text-muted">
                  {lang === "zh" ? "暂无活动" : "No activities yet"}
                </p>
              ) : (
                allRows.map(({ ev, occ }) =>
                  eventRow(
                    ev,
                    occ,
                    `${occ.year}.${pad2(occ.month ?? 0)}.${pad2(occ.day ?? 0)}`,
                    true
                  )
                )
              )}
            </div>
          </section>
        )}

        {page === "year" && (
          <section className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-1">
            {annualGroups.length === 0 ? (
              <p className="pt-10 text-center font-mono text-xs text-muted">
                {lang === "zh" ? "暂无年度活动" : "No annual activities yet"}
              </p>
            ) : (
              annualGroups.map((group) => (
                <div key={group.month ?? "none"}>
                  <h2 className="mb-2 px-1 font-mobile-title text-lg text-ink">
                    {group.month
                      ? lang === "zh"
                        ? `${group.month}月`
                        : new Date(2000, group.month - 1).toLocaleString("en", { month: "long" })
                      : lang === "zh"
                        ? "未填时间段"
                        : "Unscheduled"}
                  </h2>
                  <div className="space-y-2">
                    {group.items.map((ev) => {
                      const next = datedOccurrences(ev).find((o) => isOccurrenceHeld(ev, o));
                      return eventRow(
                        ev,
                        next,
                        next
                          ? `${next.year}.${pad2(next.month ?? 0)}.${pad2(next.day ?? 0)}`
                          : (ev.recurrence ?? [])
                              .map((m) =>
                                lang === "zh"
                                  ? `每年${m}月`
                                  : `Every ${new Date(2000, m - 1).toLocaleString("en", { month: "long" })}`
                              )
                              .join(" · ")
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {page === "pending" && (
          <section className="min-h-0 flex-1 space-y-2 overflow-y-auto pb-1">
            {pendingEvents.length === 0 ? (
              <p className="pt-10 text-center font-mono text-xs text-muted">
                {lang === "zh" ? "暂无待定活动" : "Nothing pending"}
              </p>
            ) : (
              pendingEvents.map((ev) =>
                eventRow(ev, undefined, ev.roughTime || (lang === "zh" ? "日期待定" : "Date TBC"))
              )
            )}
          </section>
        )}

        {page === "quick" && (
          <section className="flex min-h-0 flex-1 flex-col">
            <p className="shrink-0 px-1 pb-2 text-[12px] leading-relaxed text-muted">
              {lang === "zh"
                ? "随手记下来的，不归类。想好了点「转正式」补成正式活动。"
                : "Jotted down, uncategorised. Tap Convert when ready to make it a real activity."}
            </p>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pb-1">
              {quickEvents.length === 0 ? (
                <p className="pt-10 text-center font-mono text-xs text-muted">
                  {lang === "zh" ? "暂无 Quick 记录" : "No quick notes yet"}
                </p>
              ) : (
                quickEvents.map((ev) => {
                  const occ = (ev.occurrences ?? [])[0];
                  const dateLabel =
                    occ?.year != null && occ?.month != null && occ?.day != null
                      ? `${occ.year}.${pad2(occ.month)}.${pad2(occ.day)}`
                      : ev.roughTime || (lang === "zh" ? "日期待定" : "Date TBC");
                  return (
                    <div
                      key={ev.id}
                      className="rounded-xl border border-dashed border-ink/30 bg-white px-3.5 py-3 shadow-soft"
                    >
                      <button
                        type="button"
                        onClick={() => openQuickEdit(ev)}
                        className="block w-full text-left"
                      >
                        <span className="block truncate text-[15px] leading-snug text-ink">
                          ○ {ev.title}
                        </span>
                        <span className="mt-0.5 line-clamp-2 font-mono text-[11px] leading-[15px] text-muted">
                          {[dateLabel, ev.notes, ev.link].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                      <div className="mt-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => formApiRef.current?.convertQuick(ev)}
                          className="rounded-full bg-ink px-3.5 py-1.5 text-[12px] text-white active:opacity-85"
                        >
                          {lang === "zh" ? "转正式活动" : "Convert"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                lang === "zh"
                                  ? `删除这条 Quick 记录？\n「${ev.title}」`
                                  : `Delete this quick note?\n"${ev.title}"`
                              )
                            )
                              formApiRef.current?.deleteEventById(ev.id);
                          }}
                          className="rounded-full bg-[#f4f4f6] px-3.5 py-1.5 text-[12px] text-muted active:bg-[#ececf0]"
                        >
                          {lang === "zh" ? "删除" : "Delete"}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        )}

        {page === "reminders" && (
          <section className="min-h-0 flex-1 space-y-3 overflow-y-auto pb-1">
            <Reminders lang={lang} />
            <Notes lang={lang} />
          </section>
        )}
      </main>

      {/* ── + 选择小块：Quick 记录 / 正式活动 ── */}
      {addMenuOpen && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/30"
            onClick={() => setAddMenuOpen(false)}
            aria-hidden
          />
          <div
            className="fixed inset-x-0 bottom-0 z-30 rounded-t-3xl bg-paper px-4 pt-3 shadow-card"
            style={{ paddingBottom: "max(env(safe-area-inset-bottom), 16px)" }}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink/15" aria-hidden />
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen(false);
                  openQuickNew();
                }}
                className="block w-full rounded-2xl border border-dashed border-ink/35 bg-white px-4 py-3.5 text-left shadow-soft active:bg-[#f7f7f8]"
              >
                <span className="block text-[16px] text-ink">
                  ○ {lang === "zh" ? "Quick 记录" : "Quick note"}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted">
                  {lang === "zh"
                    ? "随手记一下，不归类，之后可转正式"
                    : "Jot it down, uncategorised, convert later"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen(false);
                  openNew();
                }}
                className="block w-full rounded-2xl bg-white px-4 py-3.5 text-left shadow-soft active:bg-[#f7f7f8]"
              >
                <span className="block text-[16px] text-ink">
                  {lang === "zh" ? "添加正式活动" : "Add activity"}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted">
                  {lang === "zh"
                    ? "选分类、填时间地点，走完整表单"
                    : "Category, time and place, the full form"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setAddMenuOpen(false)}
                className="block w-full rounded-2xl py-3 text-center text-[15px] text-muted active:bg-[#f0f0f3]"
              >
                {lang === "zh" ? "取消" : "Cancel"}
              </button>
            </div>
          </div>
        </>
      )}

      {/* ── Quick 极简表单 ── */}
      {quickDraft && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/30"
            onClick={() => setQuickDraft(null)}
            aria-hidden
          />
          <div
            className="fixed inset-x-0 bottom-0 z-30 rounded-t-3xl bg-paper px-4 pt-3 shadow-card"
            style={{ paddingBottom: "max(env(safe-area-inset-bottom), 16px)" }}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink/15" aria-hidden />
            <h2 className="font-mobile-title text-[19px] text-ink">
              ○ {lang === "zh" ? "Quick 记录" : "Quick note"}
            </h2>
            <input
              autoFocus
              value={quickDraft.title}
              onChange={(e) => setQuickDraft({ ...quickDraft, title: e.target.value })}
              placeholder={
                lang === "zh" ? "记什么？新专发布 / 电影上映…" : "What is it? Album drop / film release…"
              }
              className="mt-3 w-full rounded-xl border border-ink/15 bg-white px-3.5 py-3 text-[16px] text-ink outline-none placeholder:text-muted"
            />
            <div className="mt-3 flex gap-1.5">
              {(
                [
                  { has: true, zh: "有日期", en: "Date" },
                  { has: false, zh: "大概时间 / 待定", en: "Rough / TBC" },
                ] as const
              ).map((opt) => (
                <button
                  key={String(opt.has)}
                  type="button"
                  aria-pressed={quickDraft.hasDate === opt.has}
                  onClick={() => setQuickDraft({ ...quickDraft, hasDate: opt.has })}
                  className={`rounded-full px-3.5 py-2 text-[13px] ${
                    quickDraft.hasDate === opt.has
                      ? "bg-ink text-white"
                      : "bg-white text-muted shadow-soft"
                  }`}
                >
                  {lang === "zh" ? opt.zh : opt.en}
                </button>
              ))}
            </div>
            {quickDraft.hasDate ? (
              <input
                type="date"
                value={quickDraft.date}
                onChange={(e) => setQuickDraft({ ...quickDraft, date: e.target.value })}
                className="mt-2.5 w-full rounded-xl border border-ink/15 bg-white px-3.5 py-3 text-[16px] text-ink outline-none"
              />
            ) : (
              <input
                value={quickDraft.roughTime}
                onChange={(e) => setQuickDraft({ ...quickDraft, roughTime: e.target.value })}
                placeholder={lang === "zh" ? "例如 2027年4月 / 明年春天" : "e.g. April 2027"}
                className="mt-2.5 w-full rounded-xl border border-ink/15 bg-white px-3.5 py-3 text-[16px] text-ink outline-none placeholder:text-muted"
              />
            )}
            <textarea
              value={quickDraft.notes}
              onChange={(e) => setQuickDraft({ ...quickDraft, notes: e.target.value })}
              placeholder={lang === "zh" ? "备注（可选）" : "Notes (optional)"}
              rows={2}
              className="mt-2.5 w-full resize-none rounded-xl border border-ink/15 bg-white px-3.5 py-3 text-[16px] text-ink outline-none placeholder:text-muted"
            />
            <input
              value={quickDraft.link}
              onChange={(e) => setQuickDraft({ ...quickDraft, link: e.target.value })}
              placeholder={lang === "zh" ? "链接（可选，贴社交媒体链接）" : "Link (optional)"}
              inputMode="url"
              className="mt-2.5 w-full rounded-xl border border-ink/15 bg-white px-3.5 py-3 text-[16px] text-ink outline-none placeholder:text-muted"
            />
            <div className="mt-4 flex items-center gap-2">
              {quickDraft.id && (
                <button
                  type="button"
                  onClick={() => {
                    const ev = events.find((e) => e.id === quickDraft.id);
                    setQuickDraft(null);
                    if (ev) formApiRef.current?.convertQuick(ev);
                  }}
                  className="rounded-full bg-white px-4 py-3 text-[14px] text-ink shadow-soft active:bg-[#f7f7f8]"
                >
                  {lang === "zh" ? "转正式活动" : "Convert"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setQuickDraft(null)}
                className="ml-auto rounded-full px-4 py-3 text-[15px] text-muted active:bg-[#f0f0f3]"
              >
                {lang === "zh" ? "取消" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={!quickDraft.title.trim()}
                onClick={saveQuick}
                className="rounded-full bg-ink px-6 py-3 text-[15px] text-white active:opacity-85 disabled:opacity-35"
              >
                {lang === "zh" ? "保存" : "Save"}
              </button>
            </div>
          </div>
        </>
      )}

      {/* ── 当天活动 bottom sheet ── */}
      {sheetDay !== null && page === "month" && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/30"
            onClick={() => setSheetDay(null)}
            aria-hidden
          />
          <div
            className="fixed inset-x-0 bottom-0 z-30 max-h-[62dvh] overflow-y-auto rounded-t-3xl bg-paper px-4 pt-3 shadow-card"
            style={{ paddingBottom: "max(env(safe-area-inset-bottom), 16px)" }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-mobile-title text-xl text-ink">
                {lang === "zh"
                  ? `${viewMonth}月${sheetDay}日`
                  : `${new Date(viewYear, viewMonth - 1, sheetDay).toLocaleString("en", { month: "long" })} ${sheetDay}`}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const d = sheetDay;
                    setSheetDay(null);
                    formApiRef.current?.newOnDate(viewYear, viewMonth, d);
                  }}
                  className="rounded-full bg-[#b3402f] px-3.5 py-2 font-mono text-[11px] uppercase tracking-wider text-white active:opacity-85"
                >
                  {lang === "zh" ? "+ 新活动" : "+ New"}
                </button>
                <button
                  type="button"
                  aria-label={lang === "zh" ? "关闭" : "Close"}
                  onClick={() => setSheetDay(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-muted shadow-soft"
                >
                  <X size={17} />
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {sortedDayEntries(sheetDay).length === 0 ? (
                <p className="py-6 text-center font-mono text-xs text-muted">
                  {lang === "zh" ? "这一天暂无活动" : "Nothing on this day"}
                </p>
              ) : (
                sortedDayEntries(sheetDay).map(({ ev, occ, ghost }) => eventRow(ev, occ, "", false, ghost))
              )}
            </div>
          </div>
        </>
      )}

      {/* ── 侧边栏抽屉 ── */}
      {drawerOpen && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/30"
            onClick={() => setDrawerOpen(false)}
            aria-hidden
          />
          <nav
            className="fixed inset-y-0 left-0 z-30 flex w-[72vw] max-w-[300px] flex-col bg-white px-5 shadow-card"
            style={{
              paddingTop: "max(env(safe-area-inset-top), 20px)",
              paddingBottom: "max(env(safe-area-inset-bottom), 20px)",
            }}
          >
            <p className="font-mobile-title text-[22px] leading-tight text-ink">
              {lang === "zh" ? "我的时间线" : "My Timeline"}
            </p>
            <div className="mt-6 space-y-1">
              {drawerItems.map((item) => {
                const active = item.id === page;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setSheetDay(null);
                      if (item.id === "venues") navigate("/venues");
                      else setPage(item.id);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-left ${
                      active ? "bg-[#f4f8fa]" : "active:bg-[#f7f7f8]"
                    }`}
                  >
                    <span className="font-mobile-title text-[19px] text-ink">
                      {item[lang]}
                    </span>
                    {item.id === "quick" && quickEvents.length > 0 && (
                      <span className="rounded-full border border-dashed border-ink/40 px-2 py-0.5 font-mono text-[11px] text-ink">
                        {quickEvents.length}
                      </span>
                    )}
                    {item.id === "pending" && pendingEvents.length > 0 && (
                      <span className="rounded-full bg-[#e6cfd5] px-2 py-0.5 font-mono text-[11px] text-ink">
                        {pendingEvents.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-auto flex items-center gap-1.5 border-t border-ink/10 pt-4">
              <span className="mr-1 font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
                {lang === "zh" ? "语言" : "Language"}
              </span>
              {(
                [
                  { id: "zh", label: "中文" },
                  { id: "en", label: "EN" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLang(opt.id)}
                  aria-pressed={lang === opt.id}
                  className={`rounded-full px-3.5 py-2 font-mono text-[12px] tracking-wider ${
                    lang === opt.id
                      ? "bg-ink text-white"
                      : "bg-[#f4f4f6] text-muted active:bg-[#ececf0]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
