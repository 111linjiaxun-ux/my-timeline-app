import { useMemo, useState } from "react";
import {
  type CalendarEvent,
  type NearestYearlyOccurrence,
  attendanceSuffixLang,
  effectiveYearlyMonths,
  isPending,
  isPremiereEvent,
  isMeetupEvent,
  nearestOccurrenceLabelLang,
  nearestYearlyOccurrence,
  yearOccurrenceLabelLang,
} from "../types/event";
import {
  STRINGS,
  annualEmptyMonth,
  annualEmptyMonthYear,
  countShows,
  monthGroupHeader,
  monthGroupHeaderYear,
  monthShort,
  onlyMonth,
  onlyMonthYear,
  useLang,
  viewMonth,
  viewMonthYear,
} from "../lib/i18n";

/**
 * FolderTabs — OVERLAPPING PAGES OVERLAY, like the Pinterest
 * screenshot (blue file folder, "The Firstfruit" / "Mark Lee"):
 * each folder is a sheet with a small tab on its right edge.
 * The tabs are PAPER LABELS in the "To Her, A Memoir"
 * exhibition-envelope style: FLAT rectangles (the trapezoid
 * is gone — the user never liked it), like the envelope's
 * lavender-grey label strip, with the Chinese label in an
 * elegant Playfair italic serif, the English sub-label in
 * small mono uppercase, and a thin ruled line between the
 * number and the label. The bottom edge is FLAT — never
 * pointed, never a flag/pennant, never a V-notch. One colour
 * per tab from the reference palette: 本月 lavender-grey,
 * 全年 pale blue, 待定 pale blush. The active tab is a
 * clearly deeper shade of the same hue with a stronger
 * shadow and sticks a few px further right. Colours live in
 * index.css as plain classes (.tab-month / .tab-year /
 * .tab-pending) — NOT in tailwind.config.js, whose changes
 * need a dev-server restart and twice silently never
 * rendered.
 *
 * FRAME ENCLOSES THE TABS: the tabs no longer protrude outside
 * the outer calendar frame. Calendar.tsx lays out a flex row
 * [calendar grid flex-1] [tab rail ~48px] INSIDE the outer card
 * in Home.tsx, so the outer rounded corners / shadow
 * wrap around BOTH the grid and the tabs. The tabs live in the
 * rail (see FolderTabRail), attached to the inner right edge of
 * the frame. The overlay pages are absolute inset-0 of the GRID
 * area only, so they never cover the tab rail — the tabs stay
 * visible and clickable when an overlay page is active.
 * - Each tab is ~40-44px wide, ~136-148px tall, a flat
 *   rectangular paper label, muted reference-palette bg
 *   per tab with INK text, label written VERTICALLY inside
 *   (writing-mode: vertical-rl).
 * - Stacked papers, with BOTH up-down and front-back differences:
 *   up-down — the 3 tabs are staggered vertically down the right
 *   edge (本月 near the top, 全年 middle, 待定 lower), all 3
 *   visible at once; front-back — the overlay pages sit at
 *   different z-indexes with a few px of right/down offset each,
 *   so the front page is fully visible and the pages behind peek
 *   out as a tiny edge sliver at the bottom/right.
 * - Clicking a tab brings that page to the front (z-index +
 *   transition) so it COMPLETELY COVERS the calendar grid (not
 *   the tab rail). Clicking 本月 hides the overlay completely so
 *   the full, untouched calendar grid shows again — 本月 IS the
 *   calendar.
 * - 全年 (year, pale blue #c3d2e0, soft #e3eaf2): full-size
 *   overlay page. 12-month grid on top — clicking a month FILTERS
 *   the yearly list below to that month's fixed events (click again
 *   or "全部" to clear); below it the yearly list ("每年都有的"),
 *   grouped by recurrence months. With 只看即将到来 on (the
 *   default) and the current year in view, the grid becomes the
 *   forward 12 months from this month and each annual activity
 *   shows its nearest upcoming date — an edition that already
 *   happened this year rolls forward to its next date instead of
 *   disappearing.
 * - 待定 (pending, pale blush #e3cdd2, soft #f3e5e7): full-size
 *   overlay page. Pending means 全年待定 (all pending, all-time):
 *   events with no occurrences yet have no date, so they are NOT
 *   split by month or year.
 * - 本月 (month, lavender-grey #c9c9d8, soft #e8e8ef).
 * - There is NO 年度 tab. "yearly" is a kind in the create/edit
 *   form; its list lives at the bottom of the 全年 page.
 * - The calendar sits on the RIGHT (4 of 6 cols) and the side
 *   column (Reminders / Notes) on the LEFT, so the tabs cannot
 *   block it at all.
 *
 * The top date-switching header lives in Calendar.tsx and follows
 * the active tab (month switcher / year switcher / no switcher for
 * pending), so this component must NOT render its own year prev/next
 * buttons or a duplicate pending title.
 *
 * Data comes from the same localStorage "events" array Calendar.tsx
 * already owns — this component never reads/writes localStorage itself
 * and never changes the data model. The event type lives in ONE
 * place now (src/types/event.ts) — this file used to keep its own
 * copy, which is how the three copies drifted apart.
 */

export type FolderTabId = "month" | "year" | "pending";

interface FolderTabsProps {
  active: FolderTabId;
  onChange: (tab: FolderTabId) => void;
  events: CalendarEvent[];
  /** Currently viewed year (for the year grid + annual jumps). */
  year: number;
  /** Currently viewed month, 0-indexed (for the year grid highlight). */
  month: number;
  onSelectMonth: (year: number, monthIndex: number) => void;
  onEditEvent: (ev: CalendarEvent) => void;
  /** 全年覆盖页顶栏的切年按钮. */
  onPrevYear?: () => void;
  onNextYear?: () => void;
  /** 顶栏「今天」按钮：回本月页并定位到当月（Calendar 持有状态）。 */
  onGoToToday?: () => void;
}

/** One row of the 全年 annual list: the event plus the date
 *  label to show beside it (the viewed year's pinned date,
 *  or the nearest upcoming date in the forward view).
 *  `sortDay` orders rows inside a forward-view group —
 *  dated rows by their first upcoming day, month-only rows
 *  after them. */
interface AnnualItem {
  ev: CalendarEvent;
  dateLabel?: string;
  sortDay: number;
}

/** One month group of the annual list. `month: 0` is the
 *  trailing 未填时间段 group (no timing at all). */
interface AnnualGroup {
  year: number;
  month: number;
  list: AnnualItem[];
}

const TABS: {
  id: FolderTabId;
  /** Primary label — ALWAYS the Chinese （本月 / 全年 / 待定）,
   *  in both languages. The tabs are narrow VERTICAL strips
   *  designed for Chinese characters: two characters stacked
   *  vertically in Playfair italic look elegant, but long
   *  English phrases ("This Month", "Full Year") rotated 90°
   *  read sideways and stretch the strip — the language flip
   *  for the tabs was a mistake, so it is gone. */
  labelZh: string;
  /** Small mono secondary — ALWAYS the English word
   *  (MONTH / YEAR / PENDING), in both languages. */
  subEn: string;
  no: string;
  /** Inactive tab: pale tint. */
  tabClass: string;
  /** Active tab: slightly deeper tint of the same hue. */
  tabActiveClass: string;
  softClass: string;
}[] = [
  {
    id: "month",
    labelZh: "本月",
    subEn: "MONTH",
    no: "01",
    tabClass: "tab-month",
    tabActiveClass: "tab-month-active",
    softClass: "tab-page-month",
  },
  {
    id: "year",
    labelZh: "全年",
    subEn: "YEAR",
    no: "02",
    tabClass: "tab-year",
    tabActiveClass: "tab-year-active",
    softClass: "tab-page-year",
  },
  {
    id: "pending",
    labelZh: "待定",
    subEn: "PENDING",
    no: "03",
    tabClass: "tab-pending",
    tabActiveClass: "tab-pending-active",
    softClass: "tab-page-pending",
  },
];

/** Only these two tabs have an overlay page — 本月 IS the calendar. */
const OVERLAY_TABS = TABS.filter((t) => t.id !== "month");

/** Progressive right offset per page — the stacked-paper effect:
 *  本月 = 0px (leftmost, the calendar itself), 全年 = +12px,
 *  待定 = +24px (rightmost). Each page KEEPS its own offset when
 *  it comes to the front, so switching tabs visibly shifts the
 *  stack right/left and the overlap relationship changes. The
 *  pages are width calc(100% - 24px) so the furthest-right page
 *  (待定 at +24px) still ends flush with the grid's right edge
 *  and is never clipped. The tabs themselves stay fixed in the
 *  rail — only the PAGES move. */
const PAGE_OFFSET_X: Record<FolderTabId, number> = { month: 0, year: 12, pending: 24 };

/** Staggered positions down the RIGHT edge, so all 3 bumps stay
 *  visible at once — the up-down half of the stacked-paper effect.
 *  Bump height is ~128px mobile / ~140px desktop, so these top
 *  offsets keep them from overlapping or hanging past the card. */
const TAB_TOP_CLASSES = [
  "top-[4%] sm:top-[6%]",
  "top-[34%] sm:top-[36%]",
  "top-[64%] sm:top-[66%]",
];

/**
 * FolderTabRail — the 3 tabs, rendered in their own narrow rail
 * INSIDE the outer calendar frame (see Calendar.tsx: flex row
 * [grid flex-1] [rail ~48px] inside the Home card). The rail is
 * as tall as the calendar grid (flex stretch), the tabs are
 * absolutely positioned in it at FIXED tops, so their position
 * never moves when you switch tabs. Active tab only sticks a few
 * px further right (right-0 vs right-2) with a stronger shadow.
 * Paper LABEL tabs ("To Her, A Memoir" reference): flat
 * rectangles in lavender-grey / pale blue / pale blush, the
 * Chinese label in elegant Playfair italic serif, the English
 * sub-label in small mono uppercase, a thin ruled line between
 * the number and the label. Bottom edge FLAT — never pointed.
 * Active = a clearly deeper shade of the same hue + stronger
 * shadow; inactive tabs are paler.
 */
export function FolderTabRail({
  active,
  onChange,
  pendingCount,
}: {
  active: FolderTabId;
  onChange: (tab: FolderTabId) => void;
  pendingCount: number;
}) {
  return (
    <div className="relative h-full w-full">
      {TABS.map((tab, i) => {
        const isActive = tab.id === active;
        const count = tab.id === "pending" ? pendingCount : 0;
        // Tab labels never flip with the language toggle: the
        // primary is always the Chinese （本月 / 全年 / 待定） and
        // the small mono secondary always the English word
        // (MONTH / YEAR / PENDING) — the tabs are a visual motif,
        // not functional text to translate.
        const label = tab.labelZh;
        const sub = tab.subEn;
        return (
          <button
            key={tab.id}
            onClick={() => onChange(tab.id)}
            aria-pressed={isActive}
            aria-label={`${label} (${sub})`}
            className={[
              "tab-label absolute flex flex-col items-center justify-center gap-1 pb-2",
              "text-ink transition-[box-shadow] duration-200",
              "w-[44px] sm:w-[48px] h-[136px] sm:h-[148px]",
              TAB_TOP_CLASSES[i],
              isActive
                ? "tab-label-active right-0 z-30"
                : "right-2 z-20",
              isActive ? tab.tabActiveClass : tab.tabClass,
            ].join(" ")}
          >
            <span className="flex items-center gap-1 shrink-0">
              {isActive && <span className="font-mono text-[10px] font-medium leading-none">&gt;</span>}
              <span className="font-mono text-[10px] font-medium tracking-[0.15em] leading-none">
                {tab.no}
              </span>
              {count > 0 && (
                <span className="w-4 h-4 bg-white text-ink text-[10px] font-sans font-bold leading-4 text-center">
                  {count}
                </span>
              )}
            </span>
            <span className="tab-rule" aria-hidden />
            <span className="vertical-tab-label font-script text-[17px] sm:text-lg leading-none tracking-wide whitespace-nowrap">
              {label}
            </span>
            <span className="vertical-tab-label font-mono text-[8px] font-medium uppercase tracking-[0.2em] leading-none text-ink/60 whitespace-nowrap">
              {sub}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default function FolderTabs({
  active,
  // onChange is still accepted (Calendar passes it) but no longer used
  // here — the only way back to the calendar is the 本月 tab in the
  // rail, which has its own onChange. It is intentionally not
  // destructured so `noUnusedLocals` stays happy.
  events,
  year,
  month,
  onSelectMonth,
  onEditEvent,
  onPrevYear,
  onNextYear,
  onGoToToday,
}: FolderTabsProps) {
  const lang = useLang();
  // 待定 = 全年待定：一个 STATE，不是种类 — 还没定日期的
  // 活动（没有确切日期，也不是每年活动），不按月、也不按年分。
  // 和 Calendar.tsx 的 pendingCount 是同一个定义。
  const pendingEvents = useMemo(
    () => events.filter((e) => isPending(e)),
    [events]
  );

  // 每年活动没有自己的 tab，放在全年页底部。
  const yearlyEvents = useMemo(() => events.filter((e) => e.kind === "yearly"), [events]);

  /** 全年页：点某月 = 只筛选那个月的固定活动。选择记成
   *  {年, 月}——「只看即将到来」的前瞻视图里月份跨两年
   *  （今年 6 月到明年 5 月），只记月份分不清是哪一年。
   *  null = 全部。 */
  const [selectedRaw, setSelectedRaw] = useState<{ year: number; month: number } | null>(null);

  /** 全年页「只看即将到来」：默认开。看今年时，每项年度
   *  活动显示它最近的下一场日期——今年这一场已经举办过
   *  的，就显示下一场的日期，不再藏起来；列表按最近日
   *  期的月份从本月往后排。关掉则按所看年份整年显示。
   *  看过去/未来的年份时开关照样在，只是按那一年整年
   *  显示（过去是用户特意翻回去看历史，未来全是即将到
   *  来）。只影响这一页的显示，数据不动——过去的年度活
   *  动在月历（翻到过去的月份）和分类页照样在。 */
  const [upcomingOnly, setUpcomingOnly] = useState(true);
  const now = new Date();
  const today = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  /** 前瞻视图：开关开着且看的是今年——最近日期模式。 */
  const forwardMode = upcomingOnly && year === today.year;

  /** 前瞻视图里每项年度活动的最近日期（null = 已停办、
   *  没有下一场，不列出）。 */
  const nearestById = useMemo(() => {
    const map = new Map<string, NearestYearlyOccurrence | null>();
    if (forwardMode) {
      for (const ev of yearlyEvents) map.set(ev.id, nearestYearlyOccurrence(ev, today));
    }
    return map;
  }, [forwardMode, yearlyEvents, today.year, today.month, today.day]);

  /** 月份格子：前瞻视图是本月起往后 12 个月（跨进明
   *  年）；某项活动的最近日期若落在这 12 个月之外（例
   *  如今年这一场刚办完、下一场在明年同月），它的月份
   *  也补一格，免得活动有最近日期却无处安放。其他时候
   *  是所看年份的 1–12 月。 */
  const cells = useMemo(() => {
    if (!forwardMode) {
      return Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1 }));
    }
    const list: { year: number; month: number }[] = [];
    for (let k = 0; k < 12; k++) {
      const m0 = today.month - 1 + k;
      list.push({ year: today.year + Math.floor(m0 / 12), month: (m0 % 12) + 1 });
    }
    const seen = new Set(list.map((c) => `${c.year}-${c.month}`));
    for (const ev of yearlyEvents) {
      const n = nearestById.get(ev.id);
      if (n && n.type !== "unscheduled") {
        const key = `${n.year}-${n.month}`;
        if (!seen.has(key)) {
          list.push({ year: n.year, month: n.month });
          seen.add(key);
        }
      }
    }
    return list.sort((a, b) => a.year - b.year || a.month - b.month);
  }, [forwardMode, year, yearlyEvents, nearestById, today.year, today.month]);

  /** 当前生效的月份筛选。记下的选择可能来自另一种视图
   *  （例如在 2029 年选了 3 月再翻回今年）：前瞻视图里
   *  换算成前瞻的那个 3 月，按年视图里换算成所看年份
   *  的那个月——筛选的月份不丢，年份跟着视图走。 */
  const selected = useMemo(() => {
    if (!selectedRaw) return null;
    if (!forwardMode) return { year, month: selectedRaw.month };
    const exact = cells.find((c) => c.year === selectedRaw.year && c.month === selectedRaw.month);
    if (exact) return exact;
    return cells.find((c) => c.month === selectedRaw.month) ?? null;
  }, [selectedRaw, forwardMode, year, cells]);

  const toggleCell = (cell: { year: number; month: number }) => {
    if (selected && selected.year === cell.year && selected.month === cell.month) {
      setSelectedRaw(null);
    } else {
      setSelectedRaw({ year: cell.year, month: cell.month });
    }
  };

  /** 年度活动列表。前瞻视图（看今年 + 开关开）：每项活
   *  动只出现一次，按它最近日期的月份分组，从本月往后
   *  排（跨进明年）；组内按日期先后排，没钉确切日期的
   *  排在同组已钉日期的后面；没有下一场的（已停办）不
   *  列；没填时间的留在最后的「未填时间段」组。其他时
   *  候（关掉开关 / 看过去或未来的年份）：按所看年份整
   *  年列，1月 → 12月，一个活动有几个月就出现在几个
   *  月下面（某一年钉了确切日期的按确切月份分组，没钉
   *  的按每年重复的月份规律），没填月份的留在「未填时
   *  间段」。点月份筛选时只留那个月的一组。 */
  const annualGroups = useMemo<AnnualGroup[]>(() => {
    if (forwardMode) {
      const byKey = new Map<string, AnnualGroup>();
      const unscheduled: AnnualItem[] = [];
      for (const ev of yearlyEvents) {
        const n = nearestById.get(ev.id);
        if (n == null) continue; // 已停办、没有下一场
        if (n.type === "unscheduled") {
          unscheduled.push({ ev, sortDay: Number.MAX_SAFE_INTEGER });
          continue;
        }
        const item: AnnualItem = {
          ev,
          dateLabel: nearestOccurrenceLabelLang(n, lang),
          sortDay: n.year * 10000 + n.month * 100 + (n.type === "date" ? n.day : 99),
        };
        const key = `${n.year}-${n.month}`;
        const group = byKey.get(key) ?? { year: n.year, month: n.month, list: [] };
        group.list.push(item);
        byKey.set(key, group);
      }
      let groups = [...byKey.values()].sort((a, b) => a.year - b.year || a.month - b.month);
      for (const g of groups) {
        g.list.sort((a, b) => a.sortDay - b.sortDay || a.ev.title.localeCompare(b.ev.title));
      }
      if (selected) {
        groups = groups.filter((g) => g.year === selected.year && g.month === selected.month);
      } else if (unscheduled.length) {
        groups.push({ year: 0, month: 0, list: unscheduled });
      }
      return groups;
    }
    const byMonth = new Map<number, AnnualItem[]>();
    const noMonth: AnnualItem[] = [];
    for (const ev of yearlyEvents) {
      // 停办的年度活动：最后一年之后不再列（这一年及
      // 以前的记录照样列，历史不丢）。
      if (ev.lastHeldYear != null && year > ev.lastHeldYear) continue;
      const months = effectiveYearlyMonths(ev, year);
      if (selected && !months.includes(selected.month)) continue;
      const item: AnnualItem = {
        ev,
        dateLabel: yearOccurrenceLabelLang(ev, year, lang),
        sortDay: 0,
      };
      if (months.length === 0) {
        noMonth.push(item);
        continue;
      }
      for (const m of months) {
        const list = byMonth.get(m) ?? [];
        list.push(item);
        byMonth.set(m, list);
      }
    }
    const groups: AnnualGroup[] = [...byMonth.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([month, list]) => ({ year, month, list }));
    if (noMonth.length) groups.push({ year: 0, month: 0, list: noMonth });
    return groups;
  }, [forwardMode, yearlyEvents, nearestById, selected, year, lang]);

  /** 月份格子的角标。前瞻视图：该月里有几项年度活动的
   *  最近日期落在这一月——和下面列出的组一一对应，格子
   *  写的数字和点进去看到的一致。其他时候：该月已排的
   *  多场场次 + 时间段提到该月的每年活动。 */
  const countForCell = (cell: { year: number; month: number }) => {
    if (forwardMode) {
      return yearlyEvents.filter((ev) => {
        const n = nearestById.get(ev.id);
        return n != null && n.type !== "unscheduled" && n.year === cell.year && n.month === cell.month;
      }).length;
    }
    const multiCount = events.reduce(
      (n, e) =>
        n +
        (e.kind === "multi"
          ? e.occurrences.filter((o) => o.month === cell.month && o.year === year).length
          : 0),
      0
    );
    const yearlyCount = yearlyEvents.filter(
      (e) =>
        (e.lastHeldYear == null || year <= e.lastHeldYear) &&
        effectiveYearlyMonths(e, year).includes(cell.month)
    ).length;
    return multiCount + yearlyCount;
  };

  /** 前瞻视图里列表空着时，是不是活动都被「没有下一场」
   *  藏起来的——是的话空提示要说明原因，而不是说「暂无
   *  年度活动」（活动其实有，只是没有下一场了）。 */
  const forwardHidSomething =
    forwardMode && yearlyEvents.some((ev) => nearestById.get(ev.id) === null);

  const countForTab = (tabId: FolderTabId) => (tabId === "pending" ? pendingEvents.length : 0);

  const overlayActive = active !== "month";

  const renderAnnualSection = () => (
    <div className="mt-5 pt-4">
      <div className="flex items-center justify-between mb-3">
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink/80">{STRINGS[lang].annualHeader}</p>
        <div className="flex items-center gap-1.5">
          {/* 只看即将到来：默认开。看今年时每项年度活动
              显示它最近的下一场日期（数据不动，月历和分类
              页照样有全部记录）；点一下关掉就按年整年显
              示。看过去/未来的年份时开关照样在，只是按那
              一年整年显示。 */}
          <button
            type="button"
            aria-pressed={upcomingOnly}
            title={STRINGS[lang].upcomingOnlyTitle}
            onClick={() => setUpcomingOnly((v) => !v)}
            className={[
              "text-[11px] font-mono uppercase font-bold rounded-full px-2.5 py-1 shadow-soft transition-colors",
              upcomingOnly
                ? "tab-year-active text-ink"
                : "text-muted bg-white/50 hover:bg-white",
            ].join(" ")}
          >
            {STRINGS[lang].upcomingOnly}
          </button>
          {selected !== null && (
            <button
              type="button"
              onClick={() => setSelectedRaw(null)}
              className="text-[11px] font-mono uppercase font-bold text-accent bg-white/70 hover:bg-white rounded-full px-2.5 py-1 shadow-soft"
            >
              {STRINGS[lang].allFilter} ×
            </button>
          )}
        </div>
      </div>
      {selected !== null && (
        <p className="text-[11px] text-muted mb-2">
          {selected.year !== year
            ? onlyMonthYear(lang, selected.year, selected.month)
            : onlyMonth(lang, selected.month)}
          <button type="button" onClick={() => setSelectedRaw(null)} className="ml-1.5 text-accent font-bold">
            {STRINGS[lang].clearFilter}
          </button>
          {/* The ONE jump button on this page — it only shows once a
              month is selected (filtered), and jumps to that month.
              In the forward view the month may fall in next year,
              so the jump carries the selected year with it. */}
          <button
            type="button"
            onClick={() => onSelectMonth(selected.year, selected.month - 1)}
            className="ml-2 text-[11px] font-mono font-bold text-accent hover:text-ink bg-white/80 hover:bg-white rounded-full px-2 py-0.5"
          >
            {selected.year !== year
              ? viewMonthYear(lang, selected.year, selected.month)
              : viewMonth(lang, selected.month)}
          </button>
        </p>
      )}
      {annualGroups.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted">
          {selected !== null
            ? selected.year !== year
              ? annualEmptyMonthYear(lang, selected.year, selected.month)
              : annualEmptyMonth(lang, selected.month)
            : forwardHidSomething
              ? STRINGS[lang].annualEmptyUpcoming
              : STRINGS[lang].annualEmptyAll}
        </p>
      ) : (
        <div className="space-y-2.5">
          {annualGroups.map((g) => (
            <div key={`${g.year}-${g.month}`}>
              {g.month === 0 ? (
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted mb-0.5">
                  {STRINGS[lang].noMonthsSet}
                </p>
              ) : (
                <p
                  role="button"
                  tabIndex={0}
                  title={STRINGS[lang].filterByMonthTitle}
                  onClick={() => setSelectedRaw({ year: g.year, month: g.month })}
                  onKeyDown={(e) => { if (e.key === "Enter") setSelectedRaw({ year: g.year, month: g.month }); }}
                  className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted mb-0.5 w-fit cursor-pointer hover:underline"
                >
                  {g.year !== year
                    ? monthGroupHeaderYear(lang, g.month, g.year)
                    : monthGroupHeader(lang, g.month)}
                </p>
              )}
              <ul className="space-y-0.5">
                {g.list.map(({ ev, dateLabel }) => (
                    <li key={`${ev.id}-${g.year}-${g.month}`}>
                      {/* Clicking a row OPENS THE EDIT FORM — it used
                          to jump to the month, so yearly events could
                          never be edited. To jump to a month, tap its
                          month header (or a month cell) to filter, then
                          the single "查看 ›" button in the filter line. */}
                      <div
                        role="button"
                        tabIndex={0}
                        title={STRINGS[lang].clickToEdit}
                        onClick={() => onEditEvent(ev)}
                        onKeyDown={(e) => { if (e.key === "Enter") onEditEvent(ev); }}
                        className="w-full text-left flex items-baseline gap-2 px-1.5 py-1 rounded-md hover:bg-white/70 cursor-pointer"
                      >
                        <span className={`text-[13px] leading-snug truncate ${ev.status === "cancelled" ? "text-[#616168] line-through" : "text-ink"}`}>{ev.title}</span>
                        <span className={`text-[11px] whitespace-nowrap ml-auto shrink-0 ${ev.status === "cancelled" ? "text-[#7a7a80]" : "text-muted"}`}>
                          {dateLabel ? `${dateLabel}${ev.city ? ` · ${ev.city}` : ""}` : ev.city ?? ""}
                          {attendanceSuffixLang(ev, lang)}
                        </span>
                      </div>
                    </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderContent = () => (
    <>
      {active === "year" && (
        <div>
          {/* No year prev/next here — the top header in Calendar.tsx is
              the single year switcher for this view. No "+ 新活动"
              button here either — the ONE "+ 新活动" button lives in
              the page header (Home.tsx), in the same place for
              all 3 tabs. */}
          <p className="text-[11px] leading-relaxed text-muted mb-3">
            {STRINGS[lang].annualHint}
          </p>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {cells.map((cell) => {
              const count = countForCell(cell);
              // 前瞻视图里高亮本月（前瞻的起点）；按年视图里
              // 高亮月历当前停在的那个月。
              const isCurrent = forwardMode
                ? cell.year === today.year && cell.month === today.month
                : cell.month === month + 1;
              const isSelected =
                selected !== null && selected.year === cell.year && selected.month === cell.month;
              return (
                <div
                  key={`${cell.year}-${cell.month}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleCell(cell)}
                  onKeyDown={(e) => { if (e.key === "Enter") toggleCell(cell); }}
                  className={[
                    "relative rounded-xl border border-ink/10 px-2 py-2.5 text-center shadow-sm transition-colors cursor-pointer",
                    isSelected
                      ? "tab-year-active"
                      : isCurrent ? "bg-white ring-2 ring-accent/40" : "bg-white/70 hover:bg-white",
                  ].join(" ")}
                >
                  <span className={`block font-mono text-xs uppercase tracking-[0.15em] ${isSelected ? "text-ink" : "text-ink"}`}>
                    {monthShort(lang, cell.month - 1)}
                    {cell.year !== year ? ` · ${cell.year}` : ""}
                  </span>
                  <span className={`block text-[10px] mt-0.5 ${isSelected ? "text-ink/70" : "text-muted"}`}>
                    {count > 0 ? countShows(lang, count) : ""}
                  </span>
                </div>
              );
            })}
          </div>
          {renderAnnualSection()}
        </div>
      )}

      {active === "pending" && (
        <div>
          {/* No duplicate title here — the top header in Calendar.tsx
              already says "待定 · 全部 N 个 / 还没定日期，先放着".
              No "+ 新活动" button here — it lives in the page header
              (Home.tsx), same place for all 3 tabs. */}
          {pendingEvents.length === 0 ? (
            <p className="text-xs leading-relaxed text-muted">
              {STRINGS[lang].pendingEmpty}
            </p>
          ) : (
            <ul className="space-y-2">
              {pendingEvents.map((ev) => (
                <li key={ev.id}>
                  <button
                    onClick={() => onEditEvent(ev)}
                    className={`w-full text-left rounded-xl border px-3 py-2.5 shadow-sm ${ev.status === "cancelled" ? "bg-[#dedee1] hover:bg-[#e4e4e7] border-[#c5c5ca]" : "bg-white/70 hover:bg-white border-ink/10"}`}
                  >
                    <span className={`block text-sm truncate ${ev.status === "cancelled" ? "text-[#616168] line-through" : "text-ink"}`}>{ev.title}</span>
                    <span className={`block text-[11px] mt-0.5 truncate ${ev.status === "cancelled" ? "text-[#7a7a80]" : "text-muted"}`}>
                      {isPremiereEvent(ev) ? `${STRINGS[lang].premiereMarker} · ` : isMeetupEvent(ev) ? `${STRINGS[lang].meetupMarker} · ` : ""}{STRINGS[lang].pendingPrefix}{ev.roughTime || ev.city || STRINGS[lang].noDateYet}
                      {attendanceSuffixLang(ev, lang)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );

  // Overlay pages: stacked full-size papers over the calendar grid
  // ONLY (the grid wrapper in Calendar.tsx). Only the active one is
  // interactive; the other sits behind it, offset a few pixels so a
  // tiny edge sliver peeks out. When 本月 is active there is no
  // covering page at all — the calendar shows. The pages never
  // extend past the grid into the tab rail — the tabs are rendered
  // separately by FolderTabRail, inside the outer frame.
  return (
      <div className="absolute inset-0 z-20 pointer-events-none" aria-hidden={active === "month"}>
        {OVERLAY_TABS.map((tab) => {
          const isActive = tab.id === active;
          // Each page keeps its own right offset, active or not, so the
          // stack is visibly stepped to the right (本月 0 / 全年 +12 /
          // 待定 +24) and switching tabs moves the front page.
          const offsetX = PAGE_OFFSET_X[tab.id];
          return (
            <div
              key={tab.id}
              className={[
                "absolute inset-0 rounded-xl border border-ink/10 shadow-card",
                "flex flex-col overflow-hidden transition-all duration-300 ease-in-out",
                tab.softClass,
                !overlayActive
                  ? "opacity-0 pointer-events-none z-10"
                  : isActive
                    ? "opacity-100 pointer-events-auto z-20"
                    : "opacity-100 pointer-events-none z-10",
              ].join(" ")}
              style={{ transform: `translateX(${offsetX}px)`, width: "calc(100% - 24px)" }}
            >
              {isActive && (
                <>
                  {/* Top bar — SAME 56px bar, same position, same pill
                      style as the month box's top bar in Calendar.tsx.
                      - 全年: ‹ 2026 年 › (year selector, same nature as
                        the month selector)
                      - 待定: 待定 · 全部 N 个
                      There is no back button here — the only way back
                      to the calendar is the 本月 tab on the right.
                      This is why the tabs never move: the box top is
                      always at the same Y, whatever tab is active. */}
                  <div className="flex items-center justify-between gap-2 px-3 sm:px-4 h-[56px] shrink-0">
                    {tab.id === "year" ? (
                      <button onClick={() => onPrevYear?.()} className="w-10 h-10 min-h-[40px] shrink-0 flex items-center justify-center rounded-full bg-white/60 shadow-soft hover:bg-white text-lg text-muted" aria-label={STRINGS[lang].prevYear}>‹</button>
                    ) : (
                      <span className="w-10 shrink-0" />
                    )}
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs uppercase tracking-[0.2em] text-ink px-3 py-2 min-h-[40px] flex items-center rounded-full bg-white/60 shadow-soft">
                        {tab.id === "year"
                          ? lang === "zh" ? `全年 · ${year} 年` : `Full Year · ${year}`
                          : lang === "zh" ? `待定 · 全部 ${countForTab("pending")} 个` : `Pending · All ${countForTab("pending")}`}
                      </span>
                      <button type="button" onClick={() => onGoToToday?.()} className="font-mono text-xs uppercase tracking-[0.2em] text-ink hover:bg-white px-3 py-2 min-h-[40px] rounded-full bg-white/60 shadow-soft">
                        {STRINGS[lang].goToday}
                      </button>
                    </div>
                    {tab.id === "year" ? (
                      <button onClick={() => onNextYear?.()} className="w-10 h-10 min-h-[40px] shrink-0 flex items-center justify-center rounded-full bg-white/60 shadow-soft hover:bg-white text-lg text-muted" aria-label={STRINGS[lang].nextYear}>›</button>
                    ) : (
                      <span className="w-10 shrink-0" />
                    )}
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 pt-3 pb-4 sm:pb-5">
                    {renderContent()}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

  );
}
