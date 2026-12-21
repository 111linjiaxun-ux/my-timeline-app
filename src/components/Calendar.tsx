import { useState, useEffect, useMemo, useRef, type MutableRefObject, type CSSProperties, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import { Pencil } from "lucide-react";
import FolderTabs, { FolderTabRail, type FolderTabId } from "./FolderTabs";
import {
  type CalendarEvent,
  type Occurrence,
  type Attendance,
  type Category,
  type EventKind,
  type SubType,
  KIND_LABELS,
  KIND_LABELS_EN,
  MONTH_NAMES_FULL,
  FILM_SUB_TYPE_KINDS,
  SUB_TYPES_BY_CATEGORY,
  hasCastField,
  subTypeLabel,
  subTypeLabelEn,
  defaultAttendance,
  attendanceSuffixLang,
  occurrenceMatchesEvent,
  exhibitionRunLabel,
  occurrenceDays,
  occurrenceRangeLabelLang,
  occurrenceDateLabelLang,
  datedOccurrences,
  isPending,
  roughTimeMonth,
  isOccurrenceHeld,
  shortOriginalDate,
  rescheduledOriginalDate,
  specialOccurrenceStar,
  loadEvents,
  priceWithYen,
  appendHistory,
  todayIso,
} from "../types/event";
import {
  type CategoryItem,
  CATEGORIES_CHANGED_EVENT,
  CATEGORY_EVENTS_MOVED_EVENT,
  MAX_CATEGORIES,
  COLOR_POOL,
  loadCategoryList,
  saveCategoryList,
  orderedCategories,
  categoryBg,
  categoryChipPrimary,
  categoryChipSecondary,
  resolveCategory,
} from "../lib/categories";
import VenueSearch, {
  buildVenueSearchOptions,
  cinemaSearchItems,
  exhibitionSearchItems,
  venueSearchItems,
  type VenueSearchOption,
} from "./VenueSearch";
import FilmSearch, { type FilmSearchResult } from "./FilmSearch";
import { allCatalogue, loadUserCatalogue } from "../lib/cinemaCatalogue";
import { collectCheckins, routeForEvent } from "../lib/checkins";
import { loadCinemaTags } from "../lib/cinemaTags";
import { buildAllCollections } from "../lib/venueCollections";
import { allStageCatalogue, loadStageUserCatalogue } from "../lib/stageCatalogue";
import { allLiveCatalogue, loadLiveUserCatalogue } from "../lib/liveCatalogue";
import { allSportsCatalogue, loadSportsUserCatalogue } from "../lib/sportsCatalogue";
import { allExhibitionCatalogue, loadExhibitionUserCatalogue } from "../lib/exhibitionCatalogue";
import { EXHIBITION_TAGS_KEY, LIVE_TAGS_KEY, SPORTS_TAGS_KEY, STAGE_TAGS_KEY, loadVenueTags } from "../lib/venueTags";
import {
  STRINGS,
  type Lang,
  andMore,
  monthFull,
  monthShort,
  rangeStartSet,
  useLang,
  weekdayShort,
  weekdayFull,
  yearlyNoteHeader,
  pendingNoteHeader,
  archivalDate,
  historyEntryText,
} from "../lib/i18n";

/* Calendar — the month grid + the New/Edit form.
 *
 * CLEANED-UP MODEL: one event holds its dates in exactly ONE place
 * (`occurrences` — a list of days — plus `recurrence`, the yearly
 * months). The old parallel systems (confirmed date / tourDates /
 * screenings / yearDates / annualMonths / annualRange) are gone;
 * old saved events are migrated on load (see types/event.ts, with
 * a backup in `events-v1-backup` first).
 *
 * The form is ONE SOLID-COLOUR HANG-TAG CARD (soft beige
 * yellow, a small punched hole + dotted perforation at the
 * top, dotted rules between sections, mono spec rows —
 * styles in index.css): sections （标题 / 类型 / 时间 /
 * 影片 / 具体信息 / 记录） sit on the single card. Each
 * editable section displays its values as mono label +
 * value spec rows and carries a CLEAR 编辑 pill button on
 * its header row (the header and the values are tappable
 * too); tapping edits just that section
 * （保存 commits it back to text, 取消 reverts it to how it
 * looked when opened; tapping another section commits the
 * current one first). The 记录 section (existing events
 * only) is a read-only log of the event's
 * change-history trace （留痕）: reschedules, cancellations,
 * returns to pending, date changes and final-year settings
 * are appended at save time (see appendHistory in
 * types/event.ts) and never rewritten. The 类型 section holds
 * the big category (5 BIG categories: Film / Live / Performance /
 * Sports / Other, plus custom ones) together with the sub-type
 * (Film: 院线电影 / 影迷活动 / 影展 / 电影节; Performance:
 * 音乐剧 / 话剧; Live / Sports / Other skip it) and the kind;
 * the 时间 section changes with the kind. 时间 / 具体信息 appear
 * only once the type is fully chosen, and 影片 only for film
 * festivals. A new event starts with the 标题 section open for
 * editing and flows 类型 → 时间 as choices are made; editing an
 * existing event starts with every section as text. Switching
 * kind never clears what was already entered (only the save
 * resolves a real conflict).
 *
 * KIND IS FIXED BY BIG CATEGORY + SUB-TYPE — there is no free
 * choice of kind: Film's four sub-types fix it (theatrical /
 * fan = once, exhibition = multi, festival = yearly); Live
 * 院线 / 影迷虽是 once，也可以连看：occurrences 可有多行，
 * 第一行 film 可填可空（空 = 用标题），其余行各自带片名。
 * (Live IS 演唱会 — no sub-type) and Performance's twelve
 * sub-types keep the 巡演 (multi) / 单次 (once) choice;
 * Workshop's nine domain sub-types keep the 系列 (multi) /
 * 单次 (once) choice (never yearly); Sports / Other are
 * once / yearly / multi.
 * A film row can be a premiere (isPremiere) or a meet-and-greet
 * (isMeetup), each with a cast on the occurrence. A premiere is
 * NOT a sub-type: it is a 影迷活动 whose 活动形式 is 首映礼.
 * There is NO "pending" kind any more: pending is a STATE —
 * an event with no dated occurrences shows on the 待定 page,
 * and the 时间 step offers a "还没定日期" free-text line
 * while nothing is dated yet.
 *
 * Display rule, one sentence: an event appears on the grid on
 * every day in its occurrences; yearly events without pinned dates
 * stay off the dated grid — their names sit GHOSTED in the
 * trailing faded (next-month) cells at the bottom, so they can be
 * opened and dated; dateless events live on the 待定 page. */

// Kind options FIXED by big category + sub-type (see header
// comment). Film's sub-types fix the kind (theatrical / fan =
// once, exhibition = multi, festival = yearly); Live (no
// sub-type — Live IS 演唱会） and Performance's sub-types
// (musical / drama) keep the 巡演 (multi) / 单次 (once)
// choice; Sports / Other pick the kind directly. Stage
// performances call multi 巡演, not 多场.
const KIND_OPTIONS_BY_CATEGORY: Record<Category, EventKind[]> = {
  Film: ["once", "multi", "yearly", "note"],
  Live: ["multi", "once", "note"],
  Performance: ["multi", "once", "note"],
  // Workshop: 单次 (one session) / 系列 (a series of
  // sessions) — never 每年.
  Workshop: ["once", "multi", "note"],
  // Exhibition （展览）: 单次 (one run, may carry a 展期
  // range) / 每年 (recurring fair) / 多次 (touring stops).
  Exhibition: ["once", "yearly", "multi", "note"],
  Sports: ["once", "yearly", "multi", "note"],
  Other: ["once", "yearly", "multi", "note"],
};
/** Film's sub-type step shows FOUR chips — the sub-type
 *  fixes the kind, so picking one also sets it. There is NO
 *  首映礼 chip any more: a premiere is a 影迷活动 whose
 *  活动形式 is 首映礼. */
type FilmSubTypeOption = { subType: SubType; kind: EventKind };
const FILM_SUB_TYPE_OPTIONS: FilmSubTypeOption[] = SUB_TYPES_BY_CATEGORY.Film.map((s) => ({
  subType: s,
  kind: FILM_SUB_TYPE_KINDS[s],
}));
/** Performance's sub-type step shows its twelve chips
 *  （音乐剧 / 话剧 / 芭蕾 / 舞剧 / 现代舞 / 歌剧 /
 *  戏曲 / 脱口秀 / 相声 / 变装秀 / 杂技 / 音乐会） —
 *  picking one only sets the sub-type; the 巡演 / 单次
 *  choice follows in the same step. Live has no sub-type
 *  step at all. */
const PERFORMANCE_SUB_TYPE_OPTIONS: SubType[] = SUB_TYPES_BY_CATEGORY.Performance;
/** Workshop's sub-type step shows its nine domain chips
 *  （电影 / 表演 / 手工 / 读书 / 摄影 / 写作 / 绘画 /
 *  音乐 / 其他） — picking one only sets the sub-type; the
 *  单次 / 系列 choice follows in the same step. */
const WORKSHOP_SUB_TYPE_OPTIONS: SubType[] = SUB_TYPES_BY_CATEGORY.Workshop;
/** Exhibition's sub-type step shows its flavour chips
 *  （艺术展 / 漫展 / 同人展 / 车展 / 摄影展 / 设计展 /
 *  书展 / 文具手帐展 / 科技展 / 文物展 / 其他） — unlike
 *  Performance /
 *  Workshop the sub-type is OPTIONAL: tapping the chosen
 *  chip again unsets it, and the 种类 choice shows either
 *  way (a pre-promotion 展览 event may carry none). */
const EXHIBITION_SUB_TYPE_OPTIONS: SubType[] = SUB_TYPES_BY_CATEGORY.Exhibition;
/** Kind chips for a category: built-ins have their fixed list
 *  (see header comment); a CUSTOM category gets the generic
 *  一次 / 每年 / 多场. */
const kindOptionsFor = (category: string): EventKind[] =>
  (KIND_OPTIONS_BY_CATEGORY as Record<string, EventKind[]>)[category] ?? ["once", "yearly", "multi", "note"];
/** Kind chip labels by category: Live / Performance call
 *  multi 巡演 and once 单次； Workshop calls multi 系列
 *  (a series of sessions) and once 单次； everything else
 *  uses the generic KIND_LABELS （一次 / 每年 / 多场）. */
const kindChipLabel = (k: EventKind, category: string): string => {
  if (k === "multi" && (category === "Live" || category === "Performance")) return "巡演";
  if (k === "multi" && category === "Workshop") return "系列";
  if (k === "multi" && category === "Exhibition") return "多次";
  if (k === "once" && (category === "Live" || category === "Performance" || category === "Workshop" || category === "Exhibition")) return "单次";
  return KIND_LABELS[k];
};
const kindChipLabelEn = (k: EventKind, category: string): string => {
  if (k === "multi" && (category === "Live" || category === "Performance")) return "Tour";
  if (k === "multi" && category === "Workshop") return "Series";
  if (k === "multi" && category === "Exhibition") return "Multiple";
  if (k === "once" && (category === "Live" || category === "Performance" || category === "Workshop" || category === "Exhibition")) return "Single";
  return KIND_LABELS_EN[k];
};
/** Kind chip, primary side follows the toggle, secondary side is
 *  the other language (bilingual motif). */
const kindChip = (k: EventKind, category: string, lang: "zh" | "en"): { primary: string; secondary: string } => {
  const zh = kindChipLabel(k, category);
  const en = kindChipLabelEn(k, category);
  return lang === "zh" ? { primary: zh, secondary: en } : { primary: en, secondary: zh };
};
/** Sub-type chip, same motif: zh 院线电影 / Movie, en Movie / 院线电影. */
const subTypeChip = (st: SubType, lang: "zh" | "en"): { primary: string; secondary: string } => {
  const zh = subTypeLabel(st);
  const en = subTypeLabelEn(st);
  return lang === "zh" ? { primary: zh, secondary: en } : { primary: en, secondary: zh };
};
// Visual-only: soft tinted chip per kind (status tokens in tailwind.config.js).
// The grid pill's BACKGROUND no longer comes from here — it
// comes from the event's big category (categoryBg() on the
// shared list, see the pill branch below), so different
// categories read as different colours in the month grid.
// kindStyles is now only the FALLBACK, for an event whose
// category isn't in the list; its text colour is also the
// fallback text. "note" never uses this — its grid pill is a
// quiet dashed outline (see the pill branch below) — but the
// Record needs the key.
const kindStyles: Record<EventKind, string> = {
  once: "bg-status-confirmed-bg text-status-confirmed-text",
  yearly: "bg-status-annual-bg text-status-annual-text",
  multi: "bg-status-tour-bg text-status-tour-text",
  note: "bg-white/40 text-muted",
};

const ATTENDANCE_OPTIONS = [
  { id: "going", label: "参加", en: "Going" },
  { id: "offline", label: "线下围观", en: "Watching offline" },
  { id: "livestream", label: "线上直播", en: "Livestream" },
  { id: "follow", label: "只关注", en: "Following" },
  { id: "undecided", label: "犹豫中", en: "Hesitating" },
] as const;

/** 活动状态："" = 正常；"cancelled" = 已取消；"rescheduled" = 改期。 */
const STATUS_OPTIONS = [
  { id: "", label: "正常", en: "Normal" },
  { id: "cancelled", label: "已取消", en: "Cancelled" },
  { id: "rescheduled", label: "改期", en: "Rescheduled" },
] as const;

type FormState = {
  title: string;
  /** The category label, from the shared list
   *  (src/lib/categories.ts) — a built-in label (Film / Live /
   *  Performance / Sports / Other) or a custom one the user
   *  added. NOT restricted to the Category union any more:
   *  custom categories are plain strings. */
  category: string;
  kind: "" | EventKind;
  /** 入口意图（v17）：从全年页添加 = "annual"（kind 锁定
   *  yearly，选大类 / 小类不许改回单次）；从待定页添加 =
   *  "pending"（无具体日期、roughTime 为主，选小类不许变
   *  成有日期）；"" = 普通入口。编辑已有全年 / 待定活动时
   *  按活动本身推导，表单呈现对应形态。只活在表单里，
   *  不存进活动（全年靠 kind=yearly、待定靠无日期落位）。 */
  intent: "" | "annual" | "pending";
  /** Sub-type inside the big category: Film = theatrical /
   *  fan / exhibition / festival / premiere; Live = concert /
   *  musical / drama; Sports / Other = undefined. */
  subType?: SubType;
  attendance: Attendance;
  /** 已参加：打勾表示已经去过（打卡成就只统计打勾的
   *  活动）。和 attendance（计划的参与方式）不是一回事。
   *  年度活动不用这一个开关，改按年份记（见
   *  attendedYears）。 */
  attended: boolean;
  /** 年度活动按年份记的已参加：去过哪几年，就记哪几年。 */
  attendedYears: number[];
  /** 活动状态："" = 正常；"cancelled" = 已取消；
   *  "rescheduled" = 改期（原定日期记在 rescheduledFrom）。 */
  status: "" | "cancelled" | "rescheduled";
  /** 改期前的原定日期（文字，如 "2026年3月15日"）。 */
  rescheduledFrom: string;
  /** 改期原日期（ISO "2026-03-15"，v16 结构化；旧活动打开
   *  时从 rescheduledFrom 文字解析带入）。 */
  rescheduledFromDate: string;
  /** 改到的新日期（ISO，仅表单用）：改它就把全部已定日期
   *  场次整体平移到新日期，保存后 occurrences 即新日期。 */
  rescheduledToDate: string;
  /** 年度活动最后举办的年份；未设置 = 仍在举办。 */
  lastHeldYear: number | undefined;
  occurrences: Occurrence[];
  recurrence: number[];
  roughTime: string;
  /** Event-level cast — the CAST_SUB_TYPES Performance
   *  sub-types only (per production, not per show). Shown
   *  in the 具体信息 step. */
  cast: string;
  /** Workshop only: the instructor （讲师）. Shown in the
   *  具体信息 step. */
  instructor: string;
  city: string;
  venue: string;
  link: string;
  notes: string;
  tags: string[];
  /** Quick 记录标记：编辑 quick 时带进来，保存时只有仍是
   *  普通事件才保留；改成正式种类就清掉。 */
  quick: boolean;
};

const emptyForm = (): FormState => ({
  title: "",
  category: "",
  kind: "",
  intent: "",
  attendance: "going",
  attended: false,
  attendedYears: [],
  status: "",
  rescheduledFrom: "",
  rescheduledFromDate: "",
  rescheduledToDate: "",
  lastHeldYear: undefined,
  occurrences: [],
  recurrence: [],
  roughTime: "",
  cast: "",
  instructor: "",
  city: "",
  venue: "",
  link: "",
  notes: "",
  tags: [],
  quick: false,
});

/** Draft row for adding one occurrence (multi / yearly lists). */
type OccDraft = {
  film: string;
  month: number;
  day: string;
  year: number;
  time: string;
  cinema: string;
  hall: string;
  city: string;
  /** Per-session venue (Workshop 系列 rows). */
  venue: string;
  endMonth: number;
  endDay: string;
  /** Ticket price for this row (free text). */
  price: string;
  /** Film rows only: this screening is a premiere / meet-and-greet. */
  isPremiere: boolean;
  /** 影迷连看的额外部：见面会（与首映互斥）。 */
  isMeetup: boolean;
  /** 院线连看的额外部：观影团 + 组织名。 */
  isGroupViewing: boolean;
  organizer: string;
  cast: string;
  /** Film rows only: the film's director (optional). */
  director: string;
  /** Film rows only: screening format （规格）. */
  format: string;
};

const emptyDraft = (month: number, year: number, day = ""): OccDraft => ({
  film: "",
  month,
  day,
  year,
  time: "",
  cinema: "",
  hall: "",
  city: "",
  venue: "",
  endMonth: month,
  endDay: "",
  price: "",
  isPremiere: false,
  isMeetup: false,
  isGroupViewing: false,
  organizer: "",
  cast: "",
  director: "",
  format: "",
});

/** 小日历点选日期用的“一天”。 */
type PickerDay = { year: number; month: number; day: number };

const pickerKey = (d: PickerDay): string => `${d.year}-${d.month}-${d.day}`;

const cmpDay = (a: PickerDay, b: PickerDay): number =>
  new Date(a.year, a.month - 1, a.day).getTime() - new Date(b.year, b.month - 1, b.day).getTime();

/** 起点到终点的每一天（顺序无关）；和 occurrenceDays 一样，
 *  最多 62 天——巡演不会连着超过两个月，电影节窗口更不会。 */
const eachDayInRange = (a: PickerDay, b: PickerDay): PickerDay[] => {
  const [s, e] = cmpDay(a, b) <= 0 ? [a, b] : [b, a];
  const days: PickerDay[] = [];
  for (let t = new Date(s.year, s.month - 1, s.day); t <= new Date(e.year, e.month - 1, e.day) && days.length < 62; t.setDate(t.getDate() + 1)) {
    days.push({ year: t.getFullYear(), month: t.getMonth() + 1, day: t.getDate() });
  }
  return days;
};

/** 只有日期、别的什么都没填的行。 */
const isBareOccurrence = (o: Occurrence): boolean =>
  !o.time && !o.city && !o.venue && !o.film && !o.cinema && !o.hall && !o.price && !o.cast && !o.director && !o.isPremiere && !o.isMeetup && !o.isGroupViewing && !o.organizer;

/** 已有的行按天展开：key "年-月-日" → 这一天有没有 bare 行
 *  能从小日历上点掉。range 里的天、填了东西的行都不能点掉，
 *  得用行后面的 × 删。 */
const coveredDaysOf = (list: Occurrence[]): Map<string, boolean> => {
  const m = new Map<string, boolean>();
  for (const o of list) {
    const removable = o.endDay == null && isBareOccurrence(o);
    for (const d of occurrenceDays(o)) {
      m.set(pickerKey(d), (m.get(pickerKey(d)) ?? false) || removable);
    }
  }
  return m;
};

/** 小日历点选日期：一个月的小日历，点几天就加几天。
 *  多选：点一天加一行，再点去掉（只有 bare 行能点掉）；
 *  连选：先点开始、再点结束，中间几天一次加上（巡演 /
 *  体育是一天一行；电影节合成一个窗口行）。已有的日子
 *  在日历上是实色：bare 行是墨色（点它去掉），填了东西
 *  的行是淡灰（点不动）。fixedYear：电影节——月份只在
 *  选的那一年里翻。 */
function MiniDatePicker(props: {
  lang: Lang;
  defaultYear: number;
  defaultMonth: number;
  fixedYear?: number;
  covered: Map<string, boolean>;
  onToggleDay: (d: PickerDay) => void;
  onRange: (start: PickerDay, end: PickerDay) => void;
}) {
  const { lang, fixedYear, covered, onToggleDay, onRange } = props;
  const [view, setView] = useState({ year: props.defaultYear, month: props.defaultMonth });
  const [mode, setMode] = useState<"multi" | "range">("multi");
  const [rangeStart, setRangeStart] = useState<PickerDay | null>(null);
  const [hover, setHover] = useState<PickerDay | null>(null);

  // 电影节改了年份下拉，视图跟到那一年（月份不动），
  // 待定的连选起点作废（不能跨年连）。
  useEffect(() => {
    if (fixedYear == null) return;
    setView((v) => (v.year === fixedYear ? v : { year: fixedYear, month: v.month }));
    setRangeStart(null);
  }, [fixedYear]);

  const daysInView = new Date(view.year, view.month, 0).getDate();
  const firstWeekday = new Date(view.year, view.month - 1, 1).getDay();
  const canPrev = fixedYear == null || view.month > 1;
  const canNext = fixedYear == null || view.month < 12;
  const goPrev = () => {
    if (!canPrev) return;
    setView((v) => (v.month === 1 ? { year: v.year - 1, month: 12 } : { year: v.year, month: v.month - 1 }));
    setHover(null);
  };
  const goNext = () => {
    if (!canNext) return;
    setView((v) => (v.month === 12 ? { year: v.year + 1, month: 1 } : { year: v.year, month: v.month + 1 }));
    setHover(null);
  };
  const title = lang === "zh" ? `${view.year}年${view.month}月` : `${monthFull(lang, view.month - 1)} ${view.year}`;
  const inPreview = (d: PickerDay): boolean => {
    if (mode !== "range" || !rangeStart || !hover) return false;
    const [a, b] = cmpDay(rangeStart, hover) <= 0 ? [rangeStart, hover] : [hover, rangeStart];
    return cmpDay(d, a) >= 0 && cmpDay(d, b) <= 0;
  };
  const handleDay = (d: PickerDay) => {
    if (mode === "multi") {
      onToggleDay(d);
      return;
    }
    if (!rangeStart) {
      // 有行的日子不能当连选起点。
      if (covered.has(pickerKey(d))) return;
      setRangeStart(d);
      return;
    }
    onRange(rangeStart, d);
    setRangeStart(null);
    setHover(null);
  };
  const cells: (PickerDay | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInView; d++) cells.push({ year: view.year, month: view.month, day: d });

  return (
    <div className="mt-1 max-w-[320px]">
      {/* 多选 / 连选 */}
      <div className="flex items-center gap-1.5 py-1">
        {(["multi", "range"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => { setMode(m); setRangeStart(null); setHover(null); }}
            className={`text-xs px-2.5 py-1 min-h-[28px] rounded-full border ${mode === m ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
          >
            {m === "multi" ? STRINGS[lang].pickerMulti : STRINGS[lang].pickerRange}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-muted leading-relaxed pb-1">
        {mode === "multi"
          ? STRINGS[lang].pickerMultiHint
          : rangeStart
            ? rangeStartSet(lang, rangeStart.month, rangeStart.day)
            : STRINGS[lang].pickerRangeHint}
      </p>
      {/* 月份切换 */}
      <div className="flex items-center justify-between">
        <button type="button" onClick={goPrev} disabled={!canPrev} aria-label={STRINGS[lang].prevMonth} className="text-muted hover:text-ink disabled:opacity-30 w-7 h-7 flex items-center justify-center">‹</button>
        <span className="font-mono text-xs text-ink">{title}</span>
        <button type="button" onClick={goNext} disabled={!canNext} aria-label={STRINGS[lang].nextMonth} className="text-muted hover:text-ink disabled:opacity-30 w-7 h-7 flex items-center justify-center">›</button>
      </div>
      {/* 星期头 */}
      <div className="grid grid-cols-7 gap-0.5 mt-1">
        {[0, 1, 2, 3, 4, 5, 6].map((d) => (
          <div key={d} className="text-center font-mono text-[10px] text-muted py-0.5">{weekdayShort(lang, d)}</div>
        ))}
      </div>
      {/* 日期格 */}
      <div className="grid grid-cols-7 gap-0.5" onMouseLeave={() => setHover(null)}>
        {cells.map((d, i) => {
          if (!d) return <div key={`b${i}`} />;
          const key = pickerKey(d);
          const cov = covered.get(key);
          const isStart = rangeStart != null && cmpDay(rangeStart, d) === 0;
          const preview = inPreview(d);
          let cls: string;
          if (isStart) cls = "bg-accent text-white cursor-pointer";
          else if (cov === undefined) cls = preview ? "bg-ink/10 text-ink cursor-pointer" : "bg-white/70 text-ink hover:bg-white cursor-pointer";
          else if (cov) cls = "bg-ink text-white cursor-pointer";
          else cls = "bg-ink/20 text-muted cursor-default";
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleDay(d)}
              onMouseEnter={() => setHover(d)}
              className={`h-8 rounded-md text-xs flex items-center justify-center ${cls}`}
            >
              {d.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 小人字箭头：只能读作展开/收起，不会像 "＋" 那样被当成
 *  添加。朝下 = 收起可展开，朝上 = 已展开可收起。颜色跟着
 *  所在那行走（打开是墨色，收起是灰色）。 */
const Chevron = ({ up }: { up: boolean }) => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {up ? <polyline points="2.5,7.5 6,4 9.5,7.5" /> : <polyline points="2.5,4.5 6,8 9.5,4.5" />}
  </svg>
);

/** Form openers the mobile shell (MobileApp) calls: it renders this
 *  component hidden purely to host the existing edit form, and
 *  drives it through these — no second form implementation. */
export interface CalendarFormApi {
  newToday: () => void;
  newAnnual: () => void;
  newPending: () => void;
  newOnDate: (year: number, month: number, day: number) => void;
  /** Quick 记录的增/改/删都走这里：events 的主人是这个组件，
   *  手机版直接写 localStorage 会被这里的 persist 覆盖。 */
  saveQuick: (ev: CalendarEvent) => void;
  deleteEventById: (id: string) => void;
  /** 把一条 quick 转正式：打开正式表单预填标题/日期/备注/链接，
   *  保存时更新同一条记录并清掉 quick 标记，不重复。取消则
   *  quick 原样保留。 */
  convertQuick: (ev: CalendarEvent) => void;
}

export default function Calendar({ newEventRef, formApiRef }: { newEventRef?: MutableRefObject<(() => void) | null>; formApiRef?: MutableRefObject<CalendarFormApi | null> }) {
  const lang = useLang();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [activeTab, setActiveTab] = useState<FolderTabId>("month");
  const [showPicker, setShowPicker] = useState(false);
  // 当天详情：点日期数字 / “+N” 选中那天，详情显示在右侧
  // 空白处的小面板（够宽时）或锚定格子的弹出层（窄屏时）。
  // dayDetail 存选中日 + 锚点矩形（格子与外框），面板宽度
  // 由外框右边缘到场馆册字之间的空白算出，绝不挤压日历。
  const [dayDetail, setDayDetail] = useState<{
    day: number;
    cellRect: { left: number; right: number; top: number; bottom: number };
    frameRect: { right: number; top: number };
  } | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  // Load + migrate old saved events (with backup) — see types/event.ts.
  const [events, setEvents] = useState<CalendarEvent[]>(() => loadEvents());
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [showCityLib, setShowCityLib] = useState(false);
  const [showTagLib, setShowTagLib] = useState(false);
  const [libSearch, setLibSearch] = useState("");

  const [cityLibrary, setCityLibrary] = useState<string[]>(() => {
    const saved = localStorage.getItem("cityLibrary");
    return saved ? JSON.parse(saved) : [];
  });
  const [venueLibrary, setVenueLibrary] = useState<Record<string, string[]>>(() => {
    const saved = localStorage.getItem("venueLibrary");
    return saved ? JSON.parse(saved) : {};
  });
  const [tagLibrary, setTagLibrary] = useState<string[]>(() => {
    const saved = localStorage.getItem("tagLibrary");
    return saved ? JSON.parse(saved) : [];
  });

  // 场馆搜索的选项：五册图鉴（含用户自加）+ 已发现的
  // 已参加 / 即将前往地点 + 保存的场馆库，去重后给影院 /
  // 场馆输入的下拉用。每个字段搜自己那一册：影院字段搜
  // 电影册，表演的场馆字段搜表演册，演出的场馆字段搜
  // 演出册，体育的场馆字段搜体育册，展览的场馆字段搜
  // 展览册，工作坊按领域分
  // （电影→电影册、表演→表演册、音乐→演出册，其他
  // 领域五册合并）；其他 /
  // 自定义分类的场馆字段也用合并列表。已收集 / 即将
  // 前往标记来自打卡匹配（和场馆册同一套逻辑）。
  // events 或场馆库一变就重算（标题行点已参加也会立刻
  // 反映到标记上）。
  const venueSearch = useMemo(() => {
    const cinemaUser = loadUserCatalogue();
    const stageUser = loadStageUserCatalogue();
    const liveUser = loadLiveUserCatalogue();
    const sportsUser = loadSportsUserCatalogue();
    const exhibitionUser = loadExhibitionUserCatalogue();
    const collections = buildAllCollections(collectCheckins(events), {
      cinemaTags: loadCinemaTags(),
      cinemaUser,
      stageTags: loadVenueTags(STAGE_TAGS_KEY),
      stageUser,
      liveTags: loadVenueTags(LIVE_TAGS_KEY),
      liveUser,
      sportsTags: loadVenueTags(SPORTS_TAGS_KEY),
      sportsUser,
      exhibitionTags: loadVenueTags(EXHIBITION_TAGS_KEY),
      exhibitionUser,
    });
    const cinemaItems = cinemaSearchItems(allCatalogue(cinemaUser));
    const stageItems = venueSearchItems(allStageCatalogue(stageUser), "stage");
    const liveItems = venueSearchItems(allLiveCatalogue(liveUser), "live");
    const sportsItems = venueSearchItems(allSportsCatalogue(sportsUser), "sports");
    const exhibitionItems = exhibitionSearchItems(allExhibitionCatalogue(exhibitionUser));
    const cinema = buildVenueSearchOptions(cinemaItems, collections.cinema, venueLibrary);
    const stage = buildVenueSearchOptions(stageItems, collections.stage, venueLibrary);
    const live = buildVenueSearchOptions(liveItems, collections.live, venueLibrary);
    const sports = buildVenueSearchOptions(sportsItems, collections.sports, venueLibrary);
    const exhibition = buildVenueSearchOptions(exhibitionItems, collections.exhibition, venueLibrary);
    const all = buildVenueSearchOptions(
      [...cinemaItems, ...stageItems, ...liveItems, ...sportsItems, ...exhibitionItems],
      [
        ...collections.cinema,
        ...collections.stage,
        ...collections.live,
        ...collections.sports,
        ...collections.exhibition,
        ...collections.other,
      ],
      venueLibrary
    );
    return { cinema, stage, live, sports, exhibition, all };
  }, [events, venueLibrary]);

  // 活动级场馆字段（以及工作坊系列的场次场馆）按当前
  // 活动的分类 / 领域选图鉴——和场馆册的路由同一套
  // 规则（routeForEvent）：选中的图鉴名称填进场馆后，
  // 参加时就收集到对应那一册。
  const venueOptionsFor = (category: string, subType?: string): VenueSearchOption[] => {
    switch (routeForEvent({ category, subType })) {
      case "cinema":
        return venueSearch.cinema;
      case "stage":
        return venueSearch.stage;
      case "live":
        return venueSearch.live;
      case "sports":
        return venueSearch.sports;
      case "exhibition":
        return venueSearch.exhibition;
      default:
        return venueSearch.all;
    }
  };

  const [form, setForm] = useState<FormState>(emptyForm);
  // Draft row for the occurrences list (multi / yearly).
  const [newOcc, setNewOcc] = useState<OccDraft>(() => {
    const now = new Date();
    return emptyDraft(now.getMonth() + 1, now.getFullYear());
  });
  const [saveError, setSaveError] = useState("");
  // ── 卡片式编辑：活动是一张卡片，分成标题 / 类型 / 时间 /
  //    影片 / 具体信息几块。editingSection 是正在编辑的那块
  //    （null = 全部是文字展示）。打开一块时拍一张快照（整个
  //    form + 两个草稿行），点“取消”就把这块的字段还原成打开
  //    那一刻的样子；点“保存”或点另一块，就把改动提交进表单
  //    （改动本来就实时写在 form 里，提交只是收起编辑态）。
  //    快照只还原该块的字段——标题行那个已参加开关是立刻保存
  //    的，不属于任何一块，不能被取消带回去。
  type SectionId = "title" | "type" | "time" | "films" | "details";
  const [editingSection, setEditingSection] = useState<SectionId | null>(null);
  // 新建活动的分阶段流程：标题保存后才出现类型，选完
  // 种类才出现时间，时间保存后才出现具体信息。阶段
  // 一旦解锁就保持解锁（回头改标题不会再藏起来）；
  // 编辑已有活动时全部解锁。打开弹窗时重置（见
  // editing 的 useEffect）。
  const [titleSaved, setTitleSaved] = useState(false);
  const [timeSaved, setTimeSaved] = useState(false);
  const [detailsUnlocked, setDetailsUnlocked] = useState(false);
  const sectionSnapshot = useRef<{ form: FormState; newOcc: OccDraft; newFilm: OccDraft } | null>(null);
  // 时间区里的小折叠：加年份日期、加场次/加电影。
  // （每年举办月份不再折叠，月份圆片直接展开显示。）
  const [showYearDate, setShowYearDate] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  /* 几部电影数量输入框的临时文字（v16 自己写数量）：打字
     中途（清空 / 写 12 先出 1）不立刻改行数，失焦回落到
     实际行数。 */
  const [filmCountText, setFilmCountText] = useState<string | null>(null);
  const [showFilmDraft, setShowFilmDraft] = useState(false);
  // 小日历点选日期：巡演 / 体育多场、电影节年份日期。
  const [showDatePicker, setShowDatePicker] = useState(false);
  // 影片那一步自己的草稿行（和年份日期的草稿分开，互不串值）。
  const [newFilm, setNewFilm] = useState<OccDraft>(() => {
    const now = new Date();
    return emptyDraft(now.getMonth() + 1, now.getFullYear());
  });
  // 已保存的场次行：点开展开编辑（一次只开一行），拖动手柄
  // 在本组内排序。expandedOcc 记的是 occurrences 的下标；
  // occDrag 是拖动中的预览顺序（放下才写进 form）。
  type OccGroupId = "yearDates" | "shows" | "films" | "extraFilms";
  const [expandedOcc, setExpandedOcc] = useState<{ group: OccGroupId; index: number } | null>(null);
  const [occDrag, setOccDrag] = useState<{ group: OccGroupId; index: number; order: number[]; dy: number } | null>(null);
  const occRowRefs = useRef(new Map<string, HTMLDivElement>());
  const occDragStart = useRef<{
    pointerId: number;
    startY: number;
    startTop: number;
    firstTop: number;
    group: OccGroupId;
    index: number;
    slots: number[];
  } | null>(null);

  // ── 新建活动的阶段解锁 ──────────────────────────────
  // 阶段一：只显示标题。标题保存（非空）后进入阶段二：
  // 类型出现。选完种类进入阶段三：时间（电影节还有
  // 影片）出现。时间块保存一次后，具体信息出现。
  // 已有活动不走阶段，全部显示。
  const isNewEvent = !editing?.id;
  // 全年 / 待定意图预设了 kind，选完大类 kind 就有了；但
  // Film / 表演 / 工作坊还要选小类才算类型选完，时间块等
  // 小类选完再出现（普通入口 kind 本来就等小类，不受影响）。
  const needsSubType =
    form.category === "Film" || form.category === "Performance" || form.category === "Workshop";
  const kindChosen = !!(form.category && form.kind && (!needsSubType || form.subType));
  const showTypeSection = !isNewEvent || titleSaved;
  const showTimeSection = kindChosen && (!isNewEvent || titleSaved);
  const showDetailsSection = kindChosen && (!isNewEvent || detailsUnlocked);
  useEffect(() => {
    if (timeSaved) setDetailsUnlocked(true);
  }, [timeSaved]);

  useEffect(() => { localStorage.setItem("events", JSON.stringify(events)); }, [events]);

  // The category list is the SINGLE source of truth, shared
  // with the gutter (see src/lib/categories.ts): the form's
  // Type chips render from this list, not from a hardcoded
  // array. The gutter's [+ edit] (rename / delete / add) and
  // the form's own "+ 新分类" both write through
  // saveCategoryList(), which dispatches
  // `app:categories-changed` — this listener re-reads, so a
  // change on the left shows up in the form immediately.
  const [categoryList, setCategoryList] = useState<CategoryItem[]>(() => loadCategoryList());
  // Inline "+ 新分类" in the Type section: name input + error.
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatEn, setNewCatEn] = useState("");
  const [newCatError, setNewCatError] = useState("");

  // ── 卡片块的打开 / 提交 / 取消 ──────────────────────
  /** 给正在打开的那块拍快照：整个 form（数组都复制一份，
      免得后面的改动串到快照里）+ 两个草稿行。 */
  const takeSectionSnapshot = () => {
    sectionSnapshot.current = {
      form: {
        ...form,
        occurrences: form.occurrences.map((o) => ({ ...o })),
        recurrence: [...form.recurrence],
        attendedYears: [...form.attendedYears],
        tags: [...form.tags],
      },
      newOcc: { ...newOcc },
      newFilm: { ...newFilm },
    };
  };

  /** 点“取消”时把这一块的字段还原成打开那一刻的样子。
      只还原这一块的字段：别的块的改动、标题行那个立刻保存
      的已参加开关，都不动。时间块和影片块共用 occurrences
      （时间块只动没影片名的行，影片块只动影片行），但一次
      只编辑一块，所以整表还原也不会串。 */
  const restoreSectionFields = (id: SectionId) => {
    const snap = sectionSnapshot.current;
    if (!snap) return;
    const s = snap.form;
    if (id === "title") {
      setForm((f) => ({ ...f, title: s.title }));
    } else if (id === "type") {
      setForm((f) => ({ ...f, category: s.category, subType: s.subType, kind: s.kind }));
      setShowNewCat(false);
      setNewCatName("");
      setNewCatEn("");
      setNewCatError("");
    } else if (id === "time") {
      setForm((f) => ({
        ...f,
        occurrences: s.occurrences.map((o) => ({ ...o })),
        recurrence: [...s.recurrence],
        roughTime: s.roughTime,
        attendedYears: [...s.attendedYears],
        lastHeldYear: s.lastHeldYear,
        attendance: s.attendance,
        status: s.status,
        rescheduledFrom: s.rescheduledFrom,
        rescheduledFromDate: s.rescheduledFromDate,
        rescheduledToDate: s.rescheduledToDate,
        city: s.city,
        venue: s.venue,
      }));
      setNewOcc({ ...snap.newOcc });
    } else if (id === "films") {
      setForm((f) => ({ ...f, occurrences: s.occurrences.map((o) => ({ ...o })) }));
      setNewFilm({ ...snap.newFilm });
    } else if (id === "details") {
      setForm((f) => ({
        ...f,
        occurrences: s.occurrences.map((o) => ({ ...o })),
        attendance: s.attendance,
        status: s.status,
        rescheduledFrom: s.rescheduledFrom,
        rescheduledFromDate: s.rescheduledFromDate,
        rescheduledToDate: s.rescheduledToDate,
        cast: s.cast,
        instructor: s.instructor,
        city: s.city,
        venue: s.venue,
        link: s.link,
        tags: [...s.tags],
        notes: s.notes,
      }));
      setTagInput("");
    }
  };

  /** 打开一块编辑：正在编辑的另一块先提交（改动已实时写在
      form 里，收起即可，不丢数据），再给新打开的这块拍
      快照。选完种类、标题保存后接着往下填，也走这里。 */
  const openSection = (id: SectionId) => {
    takeSectionSnapshot();
    setEditingSection(id);
    setExpandedOcc(null);
    setSaveError("");
  };

  /** 保存校验没过时跳到出问题的那块：已经在编辑它就不重拍
      快照（取消时仍能还原到最初打开的样子），错误留着显示
      在那块里。 */
  const routeToSection = (id: SectionId) => {
    // 校验跳块时把目标块之前的阶段一并解锁，保证跳到
    // 的那块确实渲染出来（标题非空时才会走到类型之后
    // 的校验，所以解锁标题阶段是安全的）。
    if (id !== "title") setTitleSaved(true);
    if (id === "details") setDetailsUnlocked(true);
    if (editingSection !== id) {
      takeSectionSnapshot();
      setEditingSection(id);
    }
  };

  /** 块的“保存”：改动提交进表单（本来就在 form 里），这一块
      变回文字。真正存活动还是底部那个保存。时间块保存
      后解锁具体信息（新建活动的阶段三）。 */
  const commitSection = (id?: SectionId) => {
    if (id === "time") setTimeSaved(true);
    sectionSnapshot.current = null;
    setEditingSection(null);
    setExpandedOcc(null);
    setSaveError("");
  };

  /** 标题块的“保存”：名字不能为空（空着保存只会把人
      困在空标题里）。新建时保存成功即解锁类型块并
      打开它，接着往下填。 */
  const saveTitleSection = () => {
    if (!form.title.trim()) {
      setSaveError(STRINGS[lang].errTitle);
      return;
    }
    setSaveError("");
    if (!editing?.id) {
      setTitleSaved(true);
      openSection("type");
    } else {
      commitSection();
    }
  };

  /** 块的“取消”：这一块的改动全部还原，变回文字。 */
  const cancelSection = () => {
    if (editingSection) restoreSectionFields(editingSection);
    sectionSnapshot.current = null;
    setEditingSection(null);
    setExpandedOcc(null);
    setSaveError("");
  };

  useEffect(() => {
    const refresh = () => setCategoryList(loadCategoryList());
    window.addEventListener("storage", refresh);
    window.addEventListener(CATEGORIES_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(CATEGORIES_CHANGED_EVENT, refresh);
    };
  }, []);

  // Rename / delete in the gutter moves events between
  // categories (see EventFolders.saveEdit): Calendar owns the
  // events state, so it applies the moves here and its own
  // persist effect writes them. A move to a non-built-in
  // label also drops the sub-type — custom categories have
  // none (Film / Performance keep theirs).
  useEffect(() => {
    const onMoved = (e: Event) => {
      const moves = (e as CustomEvent<{ from: string; to: string }[]>).detail;
      if (!Array.isArray(moves) || moves.length === 0) return;
      setEvents((prev) =>
        prev.map((ev) => {
          const m = moves.find(
            (x) => (ev.category || "").toLowerCase() === x.from.toLowerCase()
          );
          if (!m) return ev;
          return {
            ...ev,
            category: m.to,
            // The sub-type survives only when it belongs to
            // the target category (a Film sub-type never
            // rides along into Workshop / Performance).
            subType:
              ev.subType &&
              ((SUB_TYPES_BY_CATEGORY as Record<string, SubType[]>)[m.to] ?? []).includes(ev.subType)
                ? ev.subType
                : undefined,
          };
        })
      );
    };
    window.addEventListener(CATEGORY_EVENTS_MOVED_EVENT, onMoved);
    return () => window.removeEventListener(CATEGORY_EVENTS_MOVED_EVENT, onMoved);
  }, []);

  // Category page handoff: a tile click stores the event id and
  // navigates home; open that event's edit form once, then clear
  // the key so it never reopens on a later visit.
  useEffect(() => {
    const editId = localStorage.getItem("editEventId");
    if (!editId) return;
    localStorage.removeItem("editEventId");
    const target = events.find((e) => e.id === editId);
    if (target) openEdit(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Same-page handoff: a linked ticket reminder (Reminders card)
  // dispatches "app:open-event" with the event id; open that
  // event's edit form. A deleted event simply finds nothing.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const target = events.find((ev) => ev.id === id);
      if (target) openEdit(target);
    };
    window.addEventListener("app:open-event", onOpen);
    return () => window.removeEventListener("app:open-event", onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  // 打开弹窗时定好卡片：新建先打开标题块编辑（输完名字点
  // 保存，再打开类型块），编辑时全部是文字展示，自己点要改
  // 的那块。新建时给标题块拍好快照，取消能还原成空名字。
  useEffect(() => {
    if (!editing) return;
    if (editing.id) {
      setEditingSection(null);
      sectionSnapshot.current = null;
      // 已有活动不走分阶段流程，全部解锁。
      setTitleSaved(true);
      setTimeSaved(true);
      setDetailsUnlocked(true);
    } else {
      setEditingSection("title");
      takeSectionSnapshot();
      // 新建活动从阶段一开始：只显示标题。
      setTitleSaved(false);
      setTimeSaved(false);
      setDetailsUnlocked(false);
    }
    setShowYearDate(false);
    setShowDraft(false);
    setShowFilmDraft(false);
    setShowNewCat(false);
    setNewCatName("");
    setNewCatEn("");
    setNewCatError("");
  }, [editing]);
  // 小日历点选依附于当前时间块的上下文（巡演 / 电影节年份日期）：
  // 换种类或换分类就收起，免得带着旧的月跑到另一处。
  useEffect(() => {
    setShowDatePicker(false);
  }, [form.kind, form.category]);
  useEffect(() => { localStorage.setItem("cityLibrary", JSON.stringify(cityLibrary)); }, [cityLibrary]);
  useEffect(() => { localStorage.setItem("venueLibrary", JSON.stringify(venueLibrary)); }, [venueLibrary]);
  useEffect(() => { localStorage.setItem("tagLibrary", JSON.stringify(tagLibrary)); }, [tagLibrary]);

  // 库里删掉打错的 saved 快捷方式：只删库里的那一条，不动已
  // 保存的活动（活动存的是自己的城市/场馆/标签字符串），也不
  // 动表单里正在填的文字。场馆按城市存，删空了就把那个城市
  // 的 key 也去掉。保存走上面现成的 useEffect。
  const deleteCityEntry = (c: string) => setCityLibrary(cityLibrary.filter((x) => x !== c));
  const deleteTagEntry = (t: string) => setTagLibrary(tagLibrary.filter((x) => x !== t));
  const deleteVenueEntryFor = (city: string, v: string) => {
    const next = { ...venueLibrary };
    const list = (next[city] ?? []).filter((x) => x !== v);
    if (list.length === 0) delete next[city];
    else next[city] = list;
    setVenueLibrary(next);
  };
  // 搜索下拉里点 ×：只删保存的场馆库条目（图鉴条目和
  // 已保存活动都不动；删完下拉还在，条目若是图鉴里的
  // 仍会出现，只是没了 ×）。
  const deleteVenueSearchLibrary = (option: VenueSearchOption) => {
    if (option.libraryCity) deleteVenueEntryFor(option.libraryCity, option.name);
  };
  // 联网搜索选中的场馆立即存进场馆库（按城市），下次
  // 本地搜索就能离线找到；城市也顺带进城市库。只存
  // 名字+城市，不进内置图鉴。
  const saveOnlineVenueToLibrary = (option: VenueSearchOption) => {
    const city = option.city.trim();
    const name = option.name.trim();
    if (!city || !name) return;
    setVenueLibrary((prev) => {
      const list = prev[city] ?? [];
      if (list.some((x) => x.trim() === name)) return prev;
      return { ...prev, [city]: [...list, name] };
    });
    setCityLibrary((prev) => (prev.includes(city) ? prev : [...prev, city]));
  };

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const monthNames = MONTH_NAMES_FULL;

  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => weekdayShort(lang, d));

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  // Always 6 rows (42 cells) so the calendar height never changes
  // between months: leading days from the previous month and trailing
  // days from the next month fill the grid. offset -1 / +1 marks an
  // other-month day (muted, no events, click navigates to that month).
  type GridDay = { day: number; offset: -1 | 0 | 1 };
  const dates: GridDay[] = [];
  for (let i = firstDay - 1; i >= 0; i--) dates.push({ day: prevMonthDays - i, offset: -1 });
  for (let i = 1; i <= daysInMonth; i++) dates.push({ day: i, offset: 0 });
  let nextDay = 1;
  while (dates.length < 42) dates.push({ day: nextDay++, offset: 1 });

  /** The ONE display rule for the grid: an event appears on every
   *  day in its occurrences. Yearly events without pinned dates
   *  stay off the grid; pending (empty occurrences) never shows. */
  const getEvents = (date: number | null) => {
    if (!date) return [];
    // 停办的年度活动：最后一年之后的场次不进格子（以前的照样显示）。
    // 展览的展期只在开始日出现（occurrenceMatchesEvent）。
    // 改期活动（v16）：原日期格也出现（标记条目，见 dayEntries），
    // 新日期照常由 occurrences 命中。
    return events.filter((e) => {
      const orig = rescheduledOriginalDate(e);
      return (
        e.occurrences.some((o) => isOccurrenceHeld(e, o) && occurrenceMatchesEvent(e, o, year, month + 1, date)) ||
        (orig != null && orig.year === year && orig.month === month + 1 && orig.day === date)
      );
    });
  };

  /** The occurrence that lands an event on a given day of the
   *  viewed month (same lookup the grid pills use). */
  const occOnDay = (ev: CalendarEvent, day: number) =>
    ev.occurrences.find((o) => isOccurrenceHeld(ev, o) && occurrenceMatchesEvent(ev, o, year, month + 1, day));

  /** 院线 / 影迷（kind once）连看：同一天每部各占一行
   *  （每部用各自片名，第一部没填则用活动标题）；其他活动
   *  一天仍只出一行。 */
  const isFilmOnceEvent = (ev: CalendarEvent) =>
    ev.category === "Film" && ev.kind === "once" && (ev.subType === "theatrical" || ev.subType === "fan");
  /* ghost = 改期原日期的标记条目（v16）：原日期格显示活动 +
     「改期→新日期」，点开同一活动；新日期是正常条目。原日期
     与某场新日期同日时不重复出 ghost。 */
  type DayEntry = { ev: CalendarEvent; occ: Occurrence | undefined; ghost?: boolean };
  const dayEntries = (day: number): DayEntry[] =>
    getEvents(day).flatMap((ev) => {
      const occs = ev.occurrences.filter(
        (o) => isOccurrenceHeld(ev, o) && occurrenceMatchesEvent(ev, o, year, month + 1, day)
      );
      const orig = rescheduledOriginalDate(ev);
      const isGhostDay =
        orig != null && orig.year === year && orig.month === month + 1 && orig.day === day && occs.length === 0;
      if (isGhostDay) return [{ ev, occ: datedOccurrences(ev)[0], ghost: true }];
      return isFilmOnceEvent(ev) ? occs.map((occ) => ({ ev, occ })) : [{ ev, occ: occs[0] }];
    });

  /** A day's entries in detail order: timed first (by time),
   *  then untimed (by title). */
  const sortedDayEntries = (day: number) =>
    [...dayEntries(day)].sort((a, b) => {
      const ta = a.occ?.time ?? "";
      const tb = b.occ?.time ?? "";
      if (ta && tb) return ta.localeCompare(tb) || a.ev.title.localeCompare(b.ev.title);
      if (ta) return -1;
      if (tb) return 1;
      return a.ev.title.localeCompare(b.ev.title);
    });

  /** Detail line parts for the day panel: film name （影展/电影节）,
   *  展期， time, cinema/venue + hall, city, then markers —
   *  everything the old two-line pill carried, now in the panel. */
  const dayDetailParts = (ev: CalendarEvent, day: number, occIn?: Occurrence, ghost?: boolean): string[] => {
    const occ = occIn ?? occOnDay(ev, day);
    const isExhibitionOrFestival =
      ev.category === "Film" && (ev.subType === "exhibition" || ev.subType === "festival");
    const place =
      ev.category === "Film"
        ? [occ?.cinema, occ?.hall].filter(Boolean).join(" · ")
        : (occ?.venue ?? ev.venue ?? "");
    const attendance = attendanceSuffixLang(ev, lang).replace(/^\s*·\s*/, "");
    return [
      isExhibitionOrFestival && occ?.film ? occ.film : "",
      ev.category === "Exhibition" && occ ? exhibitionRunLabel(occ, lang) : "",
      occ?.time ?? "",
      place,
      occ?.city ?? ev.city ?? "",
      ev.status === "cancelled" ? STRINGS[lang].cancelledMarker : "",
      ev.status === "rescheduled"
        ? ghost
          ? `${STRINGS[lang].rescheduledMarker}→${occ ? shortOriginalDate(occurrenceDateLabelLang(occ, lang), lang) : ""}`
          : [
              STRINGS[lang].rescheduledMarker,
              ev.rescheduledFrom?.trim()
                ? `${STRINGS[lang].originally} ${shortOriginalDate(ev.rescheduledFrom.trim(), lang)}`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
        : "",
      occ?.isPremiere ? STRINGS[lang].premiereMarker : "",
      occ?.isMeetup ? STRINGS[lang].meetupMarker : "",
      occ?.isGroupViewing
        ? [STRINGS[lang].groupViewingMarker, occ.organizer?.trim() ?? ""].filter(Boolean).join(" · ")
        : "",
      ev.kind === "yearly" ? STRINGS[lang].yearlyMarker : "",
      attendance,
    ].filter(Boolean);
  };

  /** Select a day and open its detail: anchor = the clicked
   *  cell + the frame, so the panel can sit in the right
   *  margin (wide screens) or anchor to the cell (narrow). */
  const openDayDetail = (day: number, el: HTMLElement | null) => {
    const cell = el?.getBoundingClientRect();
    const frame = frameRef.current?.getBoundingClientRect();
    setDayDetail({
      day,
      cellRect: cell
        ? { left: cell.left, right: cell.right, top: cell.top, bottom: cell.bottom }
        : { left: 0, right: 0, top: 0, bottom: 0 },
      frameRect: frame ? { right: frame.right, top: frame.top } : { right: 0, top: 0 },
    });
  };

  const closeDayDetail = () => setDayDetail(null);

  // The day detail belongs to the viewed month/tab: switching
  // either closes it. Esc closes it; resizing re-anchors by
  // closing (the stored rects would be stale).
  useEffect(() => {
    setDayDetail(null);
  }, [year, month, activeTab]);
  useEffect(() => {
    if (!dayDetail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDayDetail(null);
    };
    const onResize = () => setDayDetail(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [dayDetail]);

  /** 每年活动里、这个月还没定具体日期的：kind=每年、recurrence
   *  包含当前看的月、且在当前年月没有任何 occurrence（有具体
   *  日期的每年活动已经在格子上是 pill 了，这里不重复列）。
   *  它们没有日期、不能进格子，所以写在一张贴在月历 layer
   *  上层的便利贴里（见下面月历框里的 note overlay）——虚的
   *  日期格里太淡了根本看不见。没内容时贴纸不显示。 */
  const unpinnedAnnualThisMonth = events.filter(
    (e) =>
      e.kind === "yearly" &&
      (e.lastHeldYear == null || year <= e.lastHeldYear) &&
      (e.recurrence ?? []).includes(month + 1) &&
      !e.occurrences.some((o) =>
        occurrenceDays(o).some((d) => d.year === year && d.month === month + 1)
      )
  );

  /** 待定活动里、大概时间能读出这个月的：还没定日期（pending
   *  状态），roughTime 解析出的年月正好是当前看的年月。它们和
   *  每年活动一样没有日期、进不了格子，所以也写在一张贴在
   *  月历 layer 上层的便利贴里（粉色，叠在每年贴纸下面）。
   *  每年活动不进这张（归每年贴纸管），普通事件不进（它总有
   *  日期），已取消的不进（待定页里灰着照样能看到）。活动
   *  一旦定下具体日期就不再是 pending，自然从贴纸上消失、
   *  回到格子里，不会两边都出现。 */
  const pendingThisMonth = events.filter((e) => {
    if (e.kind === "note" || e.status === "cancelled" || !isPending(e)) return false;
    const rt = roughTimeMonth(e.roughTime);
    return rt != null && rt.year === year && rt.month === month + 1;
  });

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));
  /** Clicking an other-month day in the fixed 6-row grid navigates to it. */
  const goToAdjacentMonth = (offset: -1 | 1) => setCurrentDate(new Date(year, month + offset, 1));
  const selectMonth = (m: number) => { setCurrentDate(new Date(year, m, 1)); setShowPicker(false); };
  const selectYear = (y: number) => setCurrentDate(new Date(y, month, 1));

  // FolderTabs callbacks: jumping to a month also switches back to the
  // month view so the user lands on the grid they just picked.
  const handleSelectMonth = (y: number, m: number) => {
    setCurrentDate(new Date(y, m, 1));
    setShowPicker(false);
    setActiveTab("month");
  };
  const handleEditFromTabs = (ev: { id: string }) => {
    const full = events.find((e) => e.id === ev.id);
    if (full) openEdit(full);
  };

  // Pending is a STATE, not a kind: no dated occurrences and
  // not yearly (yearly events live on the 全年 page even with
  // nothing pinned). Same definition as FolderTabs, so the tab
  // count never disagrees with the page.
  const pendingCount = events.filter((e) => isPending(e)).length;

  const prevYear = () => setCurrentDate(new Date(year - 1, month, 1));
  const nextYear = () => setCurrentDate(new Date(year + 1, month, 1));

  // Switching tabs closes the month picker (it only belongs to 月历).
  const handleTabChange = (tab: FolderTabId) => {
    setActiveTab(tab);
    setShowPicker(false);
  };

  /** 「今天」一键回当日：切回本月页并把所看年月设为今天。
   *  在全年/待定页点也一样落到本月当月；已在本月当月时
   *  点了等于没点（按钮常驻，不引起布局跳动）。 */
  const goToToday = () => {
    setCurrentDate(new Date());
    handleTabChange("month");
  };

  /** 本月：点日期新建 — 一次，日期就是点的那天 + 当前年月。
   *  The clicked day is prefilled into the date field and stays
   *  editable (no more "hidden Date row" special case). */
  const openNew = (date: number) => {
    setEditing({ id: "", title: "", kind: "once", occurrences: [{ day: date, month: month + 1, year }], attendance: "going" });
    setForm({ ...emptyForm(), kind: "once", occurrences: [{ day: date, month: month + 1, year }], attendance: "going" });
    setNewOcc(emptyDraft(month + 1, year, String(date)));
    setSaveError("");
    setTagInput("");
  };

  /** 页顶 "+ 新活动" 在本月时调用：默认今天，一次，参加。 */
  const openNewToday = () => {
    const today = new Date();
    const d = today.getDate();
    const m = today.getMonth() + 1;
    const y = today.getFullYear();
    setEditing({ id: "", title: "", kind: "once", occurrences: [{ day: d, month: m, year: y }], attendance: "going" });
    setForm({ ...emptyForm(), kind: "once", occurrences: [{ day: d, month: m, year: y }], attendance: "going" });
    setNewOcc(emptyDraft(m, y, String(d)));
    setSaveError("");
    setTagInput("");
  };

  /** 页顶 "+ 新活动" 在全年时调用：每年，月份多选预填当前看的月份，参加。 */
  const openNewAnnual = () => {
    setEditing({ id: "", title: "", kind: "yearly", occurrences: [], attendance: "going" });
    setForm({ ...emptyForm(), kind: "yearly", intent: "annual", recurrence: [month + 1], attendance: "going" });
    setNewOcc(emptyDraft(month + 1, year));
    setSaveError("");
    setTagInput("");
  };

  /** "+ 新活动" — ONE button, in the page header (Home.tsx). It calls
   *  whatever this component registers in newEventRef, so its defaults
   *  stay context-aware: 本月 → 一次 (today), 全年 → 每年,
   *  待定 → 待定 (follow). */
  const openNewForActiveTab = () => {
    if (activeTab === "year") openNewAnnual();
    else if (activeTab === "pending") openNewPending();
    else openNewToday();
  };

  // The header button (Home.tsx) calls the handler registered here.
  useEffect(() => {
    if (newEventRef) newEventRef.current = openNewForActiveTab;
    if (formApiRef) {
      formApiRef.current = {
        newToday: openNewToday,
        newAnnual: openNewAnnual,
        newPending: openNewPending,
        newOnDate: (y: number, m: number, d: number) => {
          setEditing({ id: "", title: "", kind: "once", occurrences: [{ day: d, month: m, year: y }], attendance: "going" });
          setForm({ ...emptyForm(), kind: "once", occurrences: [{ day: d, month: m, year: y }], attendance: "going" });
          setNewOcc(emptyDraft(m, y, String(d)));
          setSaveError("");
          setTagInput("");
        },
        saveQuick: (ev: CalendarEvent) => {
          setEvents((prev) =>
            prev.some((e) => e.id === ev.id)
              ? prev.map((e) => (e.id === ev.id ? { ...e, ...ev } : e))
              : [...prev, ev]
          );
        },
        deleteEventById: (id: string) => {
          setEvents((prev) => prev.filter((e) => e.id !== id));
        },
        convertQuick: (ev: CalendarEvent) => {
          setEditing({ ...ev, kind: "once", quick: undefined });
          setForm({
            ...emptyForm(),
            title: ev.title,
            kind: "once",
            attendance: "follow",
            occurrences: (ev.occurrences ?? []).map((o) => ({ ...o })),
            roughTime: ev.roughTime || "",
            link: ev.link || "",
            notes: ev.notes || "",
            quick: false,
          });
          setNewOcc(emptyDraft(month + 1, year));
          setSaveError("");
          setTagInput("");
        },
      };
    }
  });

  /** 页顶 "+ 新活动" 在待定时调用：先建个空的 — 类型还没选，
   *  小类 / 种类也先不定，只关注。选了大类，小类就按大类
   *  定死（Film → 院线电影 / 影迷活动 / 影展 / 电影节四选
   *  一；表演 → 音乐剧 / 话剧二选一，再选巡演 / 单次；
   *  Live 没有小类，直接选巡演 / 单次）；没填日期前，它先
   *  在待定里。editing 的 kind 只是个占位，从没被保存过。 */
  const openNewPending = () => {
    setEditing({ id: "", title: "", kind: "multi", occurrences: [], attendance: "follow" });
    setForm({ ...emptyForm(), kind: "", intent: "pending", attendance: "follow" });
    setNewOcc(emptyDraft(month + 1, year));
    setSaveError("");
    setTagInput("");
  };

  const openEdit = (ev: CalendarEvent) => {
    setEditing(ev);
    // An event whose category is gone from the list (deleted
    // before this change, or stale data) is treated as 其他 —
    // the form shows 其他 selected, never a dead label. And a
    // sub-type only survives on a big category that HAS
    // sub-types (Film / Performance); a custom category's
    // event never keeps a stale one.
    const resolvedCat = resolveCategory(ev.category, categoryList);
    setForm({
      title: ev.title,
      category: resolvedCat,
      kind: ev.kind,
      // 已有活动按本身形态呈现：全年 = yearly，待定 = 无
      // 具体日期（quick 不算，它走 Quick 编辑器）。
      intent: ev.kind === "yearly" ? "annual" : !ev.quick && isPending(ev) ? "pending" : "",
      // A sub-type survives only when it belongs to the
      // resolved big category (Film / Performance / Workshop
      // have sub-types; a stale or foreign one is dropped).
      subType:
        ev.subType &&
        ((SUB_TYPES_BY_CATEGORY as Record<string, SubType[]>)[resolvedCat] ?? []).includes(ev.subType)
          ? ev.subType
          : undefined,
      attendance: ev.attendance ?? defaultAttendance(ev),
      attended: ev.attended ?? false,
      attendedYears: ev.attendedYears ? [...ev.attendedYears] : [],
      status: ev.status ?? "",
      rescheduledFrom: ev.rescheduledFrom || "",
      rescheduledFromDate: (() => {
        const o = rescheduledOriginalDate(ev);
        return o ? `${o.year}-${String(o.month).padStart(2, "0")}-${String(o.day).padStart(2, "0")}` : "";
      })(),
      rescheduledToDate: (() => {
        const first = datedOccurrences(ev)[0];
        return first ? `${first.year}-${String(first.month).padStart(2, "0")}-${String(first.day).padStart(2, "0")}` : "";
      })(),
      lastHeldYear: ev.lastHeldYear,
      occurrences: ev.occurrences ? ev.occurrences.map((o) => ({ ...o })) : [],
      recurrence: ev.recurrence ? [...ev.recurrence] : [],
      roughTime: ev.roughTime || "",
      cast: ev.cast || "",
      instructor: ev.instructor || "",
      city: ev.city || "",
      venue: ev.venue || "",
      link: ev.link || "",
      notes: ev.notes || "",
      tags: ev.tags ? [...ev.tags] : [],
      quick: ev.quick === true,
    });
    setNewOcc(emptyDraft(month + 1, year));
    setSaveError("");
    setTagInput("");
  };

  /** 已参加开关：直接翻转该活动的 attended，立刻保存
      并重新渲染。表单里由标题行最右边的开关调用（见
      toggleAttendedInForm）。只对非年度活动用 — 年度
      活动按年份记（见 toggleAttendedYear）。 */
  const toggleAttended = (id: string) => {
    setEvents((prev) =>
      prev.map((e) => (e.id === id ? { ...e, attended: e.attended ? undefined : true } : e))
    );
  };

  /** 表单标题行最右边的已参加开关（非年度活动）:点一下
      翻转 form.attended，同时立刻把该活动存进 events
      （点了取消也不丢）；年度活动按年份记，这里不显示。 */
  const toggleAttendedInForm = () => {
    if (!editing?.id) return;
    setForm((f) => ({ ...f, attended: !f.attended }));
    toggleAttended(editing.id);
  };

  /** 年度活动按年份记已参加：点时间块里某一年份那行
      的小圈，把这一年加进 / 移出 attendedYears。 */
  const toggleAttendedYear = (year: number | undefined) => {
    if (year == null) return;
    setForm((f) => ({
      ...f,
      attendedYears: f.attendedYears.includes(year)
        ? f.attendedYears.filter((y) => y !== year)
        : [...f.attendedYears, year].sort((a, b) => a - b),
    }));
  };

  /** 状态切换（v16 改期）：改成改期时，原日期自动带入当前
   *  第一个日期（结构化 ISO + 文字），新日期先等于当前日期，
   *  再在下面「改到」一行改——改新日期即把全部已定日期场次
   *  整体平移，occurrences 始终是最新日期。从改期改走时清
   *  空原日期。已取消时已参加开关在标题行不显示（见上面），
   *  存着的 attended 不动，取消回来还能用。 */
  const isoOf = (o: { year?: number; month?: number; day?: number }) =>
    o.year != null && o.month != null && o.day != null
      ? `${o.year}-${String(o.month).padStart(2, "0")}-${String(o.day).padStart(2, "0")}`
      : "";
  const setStatus = (s: "" | "cancelled" | "rescheduled") => {
    setForm((f) => {
      if (s === "rescheduled") {
        const first = datedOccurrences({ occurrences: f.occurrences })[0];
        return {
          ...f,
          status: s,
          rescheduledFrom: f.rescheduledFrom.trim()
            ? f.rescheduledFrom
            : first
              ? occurrenceDateLabelLang(first, lang)
              : "",
          rescheduledFromDate: f.rescheduledFromDate || (first ? isoOf(first) : ""),
          rescheduledToDate: first ? isoOf(first) : f.rescheduledToDate,
        };
      }
      return { ...f, status: s, rescheduledFrom: "", rescheduledFromDate: "", rescheduledToDate: "" };
    });
  };

  /** 改期原日期输入（日 / 月 / 年任一格）：同步结构化 ISO
   *  与显示文字。 */
  const setRescheduledFromPart = (patch: { day?: number; month?: number; year?: number }) => {
    setForm((f) => {
      const cur = f.rescheduledFromDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const base = cur
        ? { year: Number(cur[1]), month: Number(cur[2]), day: Number(cur[3]) }
        : { year, month: month + 1, day: 1 };
      const next = { ...base, ...patch };
      if (next.year < 1000 || next.month < 1 || next.month > 12 || next.day < 1 || next.day > 31) {
        return { ...f, rescheduledFromDate: isoOf(next) };
      }
      return {
        ...f,
        rescheduledFromDate: isoOf(next),
        rescheduledFrom: occurrenceDateLabelLang(next, lang),
      };
    });
  };

  /** 改到新日期输入：把全部已定日期场次按与当前首个日期的
   *  差整体平移（含展期结束日），occurrences 即最新日期；
   *  原日期不动，月历原日期格留「改期」标记。 */
  const setRescheduledToPart = (patch: { day?: number; month?: number; year?: number }) => {
    setForm((f) => {
      const first = datedOccurrences({ occurrences: f.occurrences })[0];
      const cur = (f.rescheduledToDate || (first ? isoOf(first) : "")).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const base = cur
        ? { year: Number(cur[1]), month: Number(cur[2]), day: Number(cur[3]) }
        : { year, month: month + 1, day: 1 };
      const next = { ...base, ...patch };
      const toIso = isoOf(next);
      if (!first || next.year < 1000 || next.month < 1 || next.month > 12 || next.day < 1 || next.day > 31) {
        return { ...f, rescheduledToDate: toIso };
      }
      const delta =
        (new Date(next.year, next.month - 1, next.day).getTime() -
          new Date(first.year!, first.month! - 1, first.day!).getTime()) /
        86400000;
      if (!delta) return { ...f, rescheduledToDate: toIso };
      const shift = (o: Occurrence): Occurrence => {
        if (o.day == null || o.month == null || o.year == null) return o;
        const d = new Date(o.year, o.month - 1, o.day + delta);
        const out: Occurrence = { ...o, year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
        if (o.endDay != null && o.endMonth != null) {
          const endYear = o.endMonth < o.month ? o.year + 1 : o.year;
          const e = new Date(endYear, o.endMonth - 1, o.endDay + delta);
          out.endDay = e.getDate();
          out.endMonth = e.getMonth() + 1;
        }
        return out;
      };
      return { ...f, rescheduledToDate: toIso, occurrences: f.occurrences.map(shift) };
    });
  };

  /** 改回待定：把日期全部清掉（连草稿行一起），活动回到
   *  待定页；原定日期留在 roughTime 里（"原定 X月X日"），
   *  不丢。roughTime 已有内容时把原定记在最前面。 */
  const backToPending = () => {
    setForm((f) => {
      const first = datedOccurrences({ occurrences: f.occurrences })[0];
      const note = first
        ? `${STRINGS[lang].originally} ${occurrenceDateLabelLang(first, lang)}`
        : "";
      const rt = f.roughTime.trim();
      const roughTime = note ? (rt ? `${note}${lang === "zh" ? "；" : "; "}${rt}` : note) : rt;
      return { ...f, occurrences: [], roughTime };
    });
    setNewOcc(emptyDraft(month + 1, year));
  };

  const addTag = () => {
    const t = tagInput.trim();
    if (!t) return;
    if (!form.tags.includes(t)) setForm({ ...form, tags: [...form.tags, t] });
    if (!tagLibrary.includes(t)) setTagLibrary([...tagLibrary, t]);
    setTagInput("");
  };

  const removeTag = (t: string) => {
    setForm({ ...form, tags: form.tags.filter((x) => x !== t) });
  };

  /** Edit one occurrence in place (the 一次 date row binds here —
   *  creating row 0 if it doesn't exist yet). */
  const updateOccurrence = (i: number, patch: Partial<Occurrence>) => {
    setForm((f) => {
      const next = [...f.occurrences];
      next[i] = { ...(next[i] ?? {}), ...patch };
      return { ...f, occurrences: next };
    });
  };

  const removeOccurrence = (i: number) => {
    setForm((f) => ({ ...f, occurrences: f.occurrences.filter((_, x) => x !== i) }));
    // 展开的那行被删就收起；删的是它前面的行，下标往前挪一格。
    setExpandedOcc((ex) => {
      if (!ex) return ex;
      if (ex.index === i) return null;
      return ex.index > i ? { ...ex, index: ex.index - 1 } : ex;
    });
  };

  // ── 院线 / 影迷连看（v15 用户设计）──────────────────
  // 顺序：先共用日期 + 地点（城市 + 电影院，只填一次）
  // → 再选几部电影 → 每部一行（片名 / 时刻 / 导演 /
  // 影厅，影厅各填各的）。共用字段改动同步到全部部，
  // 保存时每部 occurrence 都带共用日期 / 城市 / 影院，
  // 数据模型不动。已有活动打开时共用区取第一部的值，
  // 不动共用区就不覆盖各部原有差异。
  const filmOnceForm =
    form.category === "Film" &&
    form.kind === "once" &&
    (form.subType === "theatrical" || form.subType === "fan");
  // ── 入口意图锁定（v17）────────────────────────────
  // 全年页添加：kind 永远 yearly，小类只决定味道（全年+
  // 影迷 = 每年影迷活动，月份 chips + 逐年日期照常）。
  // 待定页添加：kind 按小类映射但永不 yearly / note，且
  // 保存时剥掉一切具体日期，只留 roughTime + 地点。
  const intentKind = (subKind?: EventKind): "" | EventKind =>
    form.intent === "annual"
      ? "yearly"
      : form.intent === "pending"
        ? subKind === "once"
          ? "once"
          : "multi"
        : subKind ?? "";
  const categoryNeedsSubType = (cat: string) =>
    cat === "Film" || cat === "Performance" || cat === "Workshop";
  const updateSharedFilmField = (patch: Partial<Occurrence>) => {
    setForm((f) => {
      const rows = f.occurrences.length > 0 ? f.occurrences : [{} as Occurrence];
      return { ...f, occurrences: rows.map((o) => ({ ...o, ...patch })) };
    });
  };
  const filmRowHasContent = (o: Occurrence) =>
    !!(
      o.film?.trim() || o.time?.trim() || o.director?.trim() || o.hall?.trim() ||
      o.format?.trim() || o.price?.trim() || o.cast?.trim() || o.organizer?.trim() ||
      o.isPremiere || o.isMeetup || o.isGroupViewing
    );
  const setFilmCount = (n: number) => {
    const rows = form.occurrences;
    if (n === Math.max(1, rows.length)) return;
    if (n < rows.length) {
      // 减少部数：被减掉的行已填内容先确认，不静默丢数据。
      const dropped = rows.slice(n);
      if (dropped.some(filmRowHasContent) && !window.confirm(STRINGS[lang].filmCountShrinkConfirm)) return;
      setForm((f) => ({ ...f, occurrences: f.occurrences.slice(0, n) }));
      return;
    }
    const first = rows[0] ?? {};
    const shared: Partial<Occurrence> = {
      day: first.day, month: first.month, year: first.year,
      city: first.city, cinema: first.cinema,
    };
    setForm((f) => {
      const next = [...f.occurrences];
      while (next.length < n) next.push({ ...shared });
      return { ...f, occurrences: next };
    });
  };

  // ── 已保存场次行：展开编辑 + 组内排序 ──────────────────
  // 三组行各自排各自的：年份日期（每年里没影片名的行）、
  // 场次（多场的全部行）、影片（电影节里带影片名的行）。
  // 排序只换组内顺序，组外行占的下标槽位不动（电影节的
  // 年份日期和影片行交错存时也不会串位）。展开编辑直接绑
  // form.occurrences[i]——块的保存 / 取消快照照常生效，
  // 取消时行内改动和顺序一起还原。
  const occGroupIndices = (group: OccGroupId): number[] =>
    form.occurrences
      .map((o, i) => ({ o, i }))
      .filter(({ o, i }) => {
        if (group === "shows") return true;
        // 院线 / 影迷连看的额外部：第一行（标题那部）之外的行。
        if (group === "extraFilms") return i >= 1;
        const expandedFilmRow = expandedOcc?.group === "films" && expandedOcc.index === i;
        if (group === "films") return !!o.film?.trim() || expandedFilmRow;
        return !o.film?.trim() && !expandedFilmRow;
      })
      .map(({ i }) => i);

  /** 把组内新顺序写回 form：组员依次落回本组原来的下标
      槽位。展开的那行跟着它那条 occurrence 走。 */
  const commitOccOrder = (slots: number[], order: number[]) => {
    setForm((f) => {
      const next = [...f.occurrences];
      order.forEach((occIdx, pos) => {
        next[slots[pos]] = f.occurrences[occIdx];
      });
      return { ...f, occurrences: next };
    });
    setExpandedOcc((ex) => {
      if (!ex) return ex;
      const pos = order.indexOf(ex.index);
      return pos >= 0 ? { ...ex, index: slots[pos] } : ex;
    });
  };

  /** ↑ / ↓：和相邻一行换位（拖动的键盘/触摸兜底）。 */
  const moveOccInGroup = (group: OccGroupId, index: number, dir: -1 | 1) => {
    const indices = occGroupIndices(group);
    const pos = indices.indexOf(index);
    const target = pos + dir;
    if (pos < 0 || target < 0 || target >= indices.length) return;
    const order = [...indices];
    [order[pos], order[target]] = [order[target], order[pos]];
    commitOccOrder(indices, order);
  };

  const occRowKey = (group: OccGroupId, index: number) => `${group}:${index}`;

  const startOccDrag = (e: ReactPointerEvent, group: OccGroupId, index: number) => {
    const indices = occGroupIndices(group);
    if (indices.length < 2) return;
    const el = occRowRefs.current.get(occRowKey(group, index));
    const firstEl = occRowRefs.current.get(occRowKey(group, indices[0]));
    if (!el || !firstEl) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    occDragStart.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startTop: el.offsetTop,
      firstTop: firstEl.offsetTop,
      group,
      index,
      slots: indices,
    };
    setOccDrag({ group, index, order: indices, dy: 0 });
  };

  const moveOccDrag = (e: ReactPointerEvent) => {
    const st = occDragStart.current;
    if (!st || e.pointerId !== st.pointerId || !occDrag) return;
    const heightOf = (idx: number) => occRowRefs.current.get(occRowKey(st.group, idx))?.offsetHeight ?? 0;
    const order = occDrag.order;
    // 行间距（space-y-1 = 4px；量不出来就按 4 算）。
    const gap =
      order.length > 1
        ? Math.max(
            0,
            (occRowRefs.current.get(occRowKey(st.group, order[1]))?.offsetTop ?? 0) -
              (occRowRefs.current.get(occRowKey(st.group, order[0]))?.offsetTop ?? 0) -
              heightOf(order[0])
          )
        : 4;
    const dyRaw = e.clientY - st.startY;
    const draggedCenter = st.startTop + dyRaw + heightOf(st.index) / 2;
    // 目标位置：中心线越过几行的中点，就排到第几位。
    let top = st.firstTop;
    let target = 0;
    for (const idx of order) {
      if (idx === st.index) {
        top += heightOf(idx) + gap;
        continue;
      }
      if (top + heightOf(idx) / 2 < draggedCenter) target += 1;
      top += heightOf(idx) + gap;
    }
    const others = order.filter((idx) => idx !== st.index);
    const nextOrder = [...others.slice(0, target), st.index, ...others.slice(target)];
    // 被拖行跟手：预览顺序里它的槽位顶，和手指位置对齐。
    let slotTop = st.firstTop;
    for (let p = 0; p < target; p++) slotTop += heightOf(nextOrder[p]) + gap;
    const dy = dyRaw - (slotTop - st.startTop);
    setOccDrag({ group: st.group, index: st.index, order: nextOrder, dy });
  };

  const endOccDrag = (commit: boolean) => {
    const st = occDragStart.current;
    if (commit && st && occDrag) commitOccOrder(st.slots, occDrag.order);
    occDragStart.current = null;
    setOccDrag(null);
  };

  /** 选中影院写回已保存行：影展行带上影院城市（和草稿
      一致）；电影节影片行只填影院名，电影节城市不动。 */
  const pickSavedCinema = (i: number, option: VenueSearchOption, festival: boolean) => {
    if (festival) {
      updateOccurrence(i, { cinema: option.name, city: form.occurrences[i]?.city || option.city });
    } else {
      updateOccurrence(i, { cinema: option.name, city: option.city || form.occurrences[i]?.city });
    }
  };

  /** 工作坊系列已保存行选场馆：场馆名 + 它的城市一起记。 */
  const pickSavedVenue = (i: number, option: VenueSearchOption) => {
    updateOccurrence(i, { venue: option.name, city: option.city || form.occurrences[i]?.city });
  };

  // ── 场馆搜索选中 ────────────────────────────────────
  // 选中图鉴 / 库里的影院或场馆：名字填准确名称，收集册
  // 的名字匹配就稳了。城市规则：场次行（院线 / 影迷）
  // 把行城市设成所选影院的城市；影展草稿行记在草稿的
  // city 上（随场次存，收集时按行城市匹配）；电影节
  // 影片行只填影院名，电影节的城市不动；活动级场馆
  // 只在城市还空着时顺带填上。手打新名字照样可以，
  // 参加后会成为「发现」条目收集进来。
  const pickOnceCinema = (option: VenueSearchOption) => {
    // 共用电影院：选中同步到全部部，城市跟影院走。
    updateSharedFilmField({
      cinema: option.name,
      city: option.city || form.occurrences[0]?.city,
    });
  };
  const pickDraftCinema = (option: VenueSearchOption) => {
    setNewOcc((d) => ({ ...d, cinema: option.name, city: option.city || d.city }));
  };
  const pickFilmCinema = (option: VenueSearchOption) => {
    setNewFilm((d) => ({ ...d, cinema: option.name, city: d.city || option.city || "" }));
  };

  // ── 电影联网搜索（FilmSearch）选中结果后回填 ────────
  // 片名填中文名（英文界面填英文名）；导演填导演栏；
  // 主演填 Cast（草稿行先存草稿，打开首映开关即见；
  // 已保存行只在 Cast 栏可见时填；标题行直接填场次）。
  const filmCastText = (result: FilmSearchResult): string =>
    result.cast.join(lang === "zh" ? "、" : ", ");
  const pickDraftFilm = (result: FilmSearchResult) => {
    setNewOcc((d) => ({
      ...d,
      film: result.title,
      director: result.director || d.director,
      cast: filmCastText(result) || d.cast,
    }));
  };
  const pickFestivalFilm = (result: FilmSearchResult) => {
    setNewFilm((d) => ({
      ...d,
      film: result.title,
      director: result.director || d.director,
      cast: filmCastText(result) || d.cast,
    }));
  };
  const pickSavedFilm = (i: number, result: FilmSearchResult) => {
    const o = form.occurrences[i];
    updateOccurrence(i, {
      film: result.title,
      director: result.director || o?.director,
      cast: o?.isPremiere || o?.isMeetup ? filmCastText(result) || o.cast : o?.cast,
    });
  };
  const pickTitleFilm = (result: FilmSearchResult) => {
    setForm((f) => {
      const next = [...f.occurrences];
      next[0] = {
        ...(next[0] ?? {}),
        director: result.director || next[0]?.director,
        cast: filmCastText(result) || next[0]?.cast,
      };
      return { ...f, title: result.title, occurrences: next };
    });
  };
  const pickEventVenue = (option: VenueSearchOption) => {
    setForm((f) => ({
      ...f,
      venue: option.name,
      city: f.city.trim() ? f.city : option.city || f.city,
    }));
  };
  // Workshop 系列草稿行：选场馆把场馆名和它的城市一起
  // 记在这一场上（随场次存，收集时按行场馆/城市匹配）。
  const pickDraftVenue = (option: VenueSearchOption) => {
    setNewOcc((d) => ({ ...d, venue: option.name, city: option.city || d.city }));
  };
  // 年度日期行：选场馆只在这一年的城市还空着时顺带填上，
  // 已经手填的城市不被场馆城市覆盖（和活动级场馆一致）。
  const pickYearDraftVenue = (option: VenueSearchOption) => {
    setNewOcc((d) => ({
      ...d,
      venue: option.name,
      city: d.city.trim() ? d.city : option.city || d.city,
    }));
  };
  const pickSavedYearVenue = (i: number, option: VenueSearchOption) => {
    const currentCity = form.occurrences[i]?.city;
    updateOccurrence(i, {
      venue: option.name,
      city: currentCity?.trim() ? currentCity : option.city || currentCity,
    });
  };

  /** 连看默认共用（C 方案）：打开「添加电影」时，草稿自动
   *  带上最后一部的日期 / 城市 / 影院 / 影厅 / 规格，
   *  只需填片名和开场时间；不一样就单独改。 */
  const draftFromLastFilm = (): OccDraft => {
    const last = [...form.occurrences].reverse().find((o) => o.film || o.cinema || o.day != null);
    if (!last) return emptyDraft(month + 1, year);
    return {
      ...emptyDraft(last.month ?? month + 1, last.year ?? year, last.day ? String(last.day) : ""),
      city: last.city ?? "",
      cinema: last.cinema ?? "",
      hall: last.hall ?? "",
      format: last.format ?? "",
    };
  };

  /** Add the draft row to the occurrences list (多场 / 每年).
   *  Film rows need a film name; other multi rows need a day;
   *  yearly pinned rows need a day. A range end must not precede
   *  the start. The draft keeps its month/year afterwards so the
   *  next row is quick to add. */
  const addOccurrence = () => {
    const isFilm = form.category === "Film";
    // 院线 / 影迷连看的额外部（kind 仍是 once）：和影展
    // 多场一样，每一行就是一部电影，片名必填。
    const filmOnce = isFilm && form.kind === "once" && (form.subType === "theatrical" || form.subType === "fan");
    const day = newOcc.day ? Number(newOcc.day) : undefined;
    // 电影名只在“多场”里必填（那里的每一行就是一场电影）；
    // “每年”的年份日期是电影节的窗口行，不带影片名。
    if (isFilm && (form.kind === "multi" || filmOnce) && !newOcc.film.trim()) {
      setSaveError(STRINGS[lang].errFilmName);
      return;
    }
    if (!isFilm && form.kind === "multi" && (!day || day < 1 || day > 31)) {
      setSaveError(STRINGS[lang].errShowDay);
      return;
    }
    if (form.kind === "yearly" && (!day || day < 1 || day > 31)) {
      setSaveError(STRINGS[lang].errYearStartDay);
      return;
    }
    if (newOcc.day && (!day || day < 1 || day > 31)) {
      setSaveError(STRINGS[lang].errDayRange);
      return;
    }
    const endDay = newOcc.endDay ? Number(newOcc.endDay) : undefined;
    if (newOcc.endDay && (!endDay || endDay < 1 || endDay > 31)) {
      setSaveError(STRINGS[lang].errEndDayRange);
      return;
    }
    if (form.kind === "yearly" && endDay != null && day != null) {
      const start = new Date(newOcc.year, newOcc.month - 1, day);
      const end = new Date(
        newOcc.endMonth < newOcc.month ? newOcc.year + 1 : newOcc.year,
        newOcc.endMonth - 1,
        endDay
      );
      if (end < start) {
        setSaveError(STRINGS[lang].errEndBeforeStart);
        return;
      }
    }
    setSaveError("");
    const occ: Occurrence = {
      day,
      month: newOcc.month,
      year: newOcc.year,
      time: newOcc.time.trim() || undefined,
      city:
        form.kind === "multi" || filmOnce || (form.kind === "yearly" && !isFilm)
          ? newOcc.city.trim() || undefined
          : undefined,
      // Workshop 系列： each session carries its own venue.
      // 非 Film 的年度活动：每一年也可以有自己的场馆
      // （漫展 / 车展逐年轮换城市和场馆）；空着就退回
      // 活动级场馆。
      venue:
        (form.category === "Workshop" && form.kind === "multi") ||
        (form.kind === "yearly" && !isFilm)
          ? newOcc.venue.trim() || undefined
          : undefined,
      film: isFilm ? newOcc.film.trim() || undefined : undefined,
      cinema: isFilm ? newOcc.cinema.trim() || undefined : undefined,
      hall: isFilm ? newOcc.hall.trim() || undefined : undefined,
      // 首映场次：只在电影行上留，开关没开就不存 cast。
      isPremiere: isFilm && newOcc.isPremiere ? true : undefined,
      isMeetup: isFilm && newOcc.isMeetup ? true : undefined,
      isGroupViewing: isFilm && newOcc.isGroupViewing ? true : undefined,
      organizer: isFilm && newOcc.isGroupViewing ? newOcc.organizer.trim() || undefined : undefined,
      cast: isFilm && (newOcc.isPremiere || newOcc.isMeetup) ? newOcc.cast.trim() || undefined : undefined,
      director: isFilm ? newOcc.director.trim() || undefined : undefined,
      format: isFilm ? newOcc.format.trim() || undefined : undefined,
      // 票价跟行走：每场 / 每部电影一个价。电影节的 plain
      // 年份日期行（没有影片）不带价 — 价在影片行上。
      price: isFilm && form.kind === "yearly" ? undefined : newOcc.price.trim() || undefined,
      endDay: form.kind === "yearly" ? endDay : undefined,
      endMonth: form.kind === "yearly" && endDay != null ? newOcc.endMonth : undefined,
    };
    setForm((f) => ({ ...f, occurrences: [...f.occurrences, occ] }));
    // Workshop 系列 sessions usually share time / city /
    // venue / price — keep them in the draft so the next
    // session is one date away. Other rows start blank.
    // 连看默认共用：电影多场加完一部，下一部的草稿自动带上
    // 这一部的日期 / 城市 / 影院 / 影厅 / 规格，只需填片名
    // 和开场时间；哪部不一样就单独改那一行（C 方案）。
    setNewOcc((d) =>
      form.category === "Workshop" && form.kind === "multi"
        ? { ...emptyDraft(d.month, d.year), time: d.time, city: d.city, venue: d.venue, price: d.price }
        : isFilm && (form.kind === "multi" || filmOnce)
          ? { ...emptyDraft(d.month, d.year, d.day), city: d.city, cinema: d.cinema, hall: d.hall, format: d.format }
          : { ...emptyDraft(d.month, d.year), film: "", time: "", cinema: "", hall: "", city: "", venue: "" }
    );
  };

  /** Films step (Film + 每年)：一部电影一行 — 电影名必填，只占
   *  一天（没有结束日期），电影院/电影厅可选。 */
  const addFilmOccurrence = () => {
    const day = newFilm.day ? Number(newFilm.day) : undefined;
    if (!newFilm.film.trim()) {
      setSaveError(STRINGS[lang].errFilmNameFirst);
      return;
    }
    if (day != null && (day < 1 || day > 31)) {
      setSaveError(STRINGS[lang].errDayRange);
      return;
    }
    setSaveError("");
    const occ: Occurrence = {
      day,
      month: newFilm.month,
      year: newFilm.year,
      time: newFilm.time.trim() || undefined,
      film: newFilm.film.trim(),
      cinema: newFilm.cinema.trim() || undefined,
      hall: newFilm.hall.trim() || undefined,
      // 首映场次：只在电影行上留，开关没开就不存 cast。
      isPremiere: newFilm.isPremiere ? true : undefined,
      cast: newFilm.isPremiere ? newFilm.cast.trim() || undefined : undefined,
      director: newFilm.director.trim() || undefined,
      format: newFilm.format.trim() || undefined,
      city: newFilm.city.trim() || undefined,
      // 票价跟影片走：电影节的价是按具体电影分的。
      price: newFilm.price.trim() || undefined,
    };
    setForm((f) => ({ ...f, occurrences: [...f.occurrences, occ] }));
    // 连看默认共用：下一部继承日期 / 城市 / 影院 / 影厅 / 规格。
    setNewFilm((d) => ({ ...emptyDraft(d.month, d.year, d.day), city: d.city, cinema: d.cinema, hall: d.hall, format: d.format }));
  };

  /** Recurrence is a multi-select: toggling a month chip updates
   *  the month list (the display string is derived on render). */
  const toggleRecurrenceMonth = (m: number) => {
    const next = form.recurrence.includes(m)
      ? form.recurrence.filter((x) => x !== m)
      : [...form.recurrence, m].sort((a, b) => a - b);
    setForm({ ...form, recurrence: next });
  };

  // ── 小日历点选日期 ──
  // 已有的行按天展开（range 用 occurrenceDays 展开）：这一天
  // 有没有 bare 行能从小日历上点掉。巡演 / 体育多场、电影节
  // 年份日期共用这一张表——影片行、填了时间/城市的行、range
  // 里的天，都在表里标成“不能点掉”。
  const pickerCovered = coveredDaysOf(form.occurrences);
  // 小日历默认看的月：多选看已有第一场的月，不然现在看的月；
  // 电影节看 recurrence 里第一个月（选的那一年），不然那年已
  // 有的第一行，再不然今年的这个月、别的年份的一月。
  const datedForm = datedOccurrences(form);
  const multiPickerDefault = datedForm[0]
    ? { year: datedForm[0].year ?? year, month: datedForm[0].month ?? month + 1 }
    : { year, month: month + 1 };
  const festMonths = [...form.recurrence].sort((a, b) => a - b);
  const firstInFestYear = datedForm.find((o) => o.year === newOcc.year);
  const festivalPickerMonth =
    festMonths.length > 0 ? festMonths[0] : firstInFestYear?.month ?? (newOcc.year === year ? month + 1 : 1);

  // 多选点一下：没行就加一行只有日期的；有 bare 行就去掉它；
  // 有行但填了东西的，什么都不做（别从小日历上删用户填的数据）。
  const pickerToggleDay = (d: PickerDay) => {
    const c = pickerCovered.get(pickerKey(d));
    if (c === undefined) {
      setForm((f) => ({ ...f, occurrences: [...f.occurrences, { day: d.day, month: d.month, year: d.year }] }));
    } else if (c) {
      setForm((f) => ({
        ...f,
        occurrences: f.occurrences.filter(
          (o) => !(o.endDay == null && isBareOccurrence(o) && o.day === d.day && o.month === d.month && o.year === d.year)
        ),
      }));
    }
  };

  // 连选（巡演 / 体育多场）：起点到终点之间没行的日子，一天一行加上。
  const pickerRangeMulti = (s: PickerDay, e: PickerDay) => {
    const fresh = eachDayInRange(s, e).filter((d) => !pickerCovered.has(pickerKey(d)));
    if (fresh.length === 0) return;
    setForm((f) => ({ ...f, occurrences: [...f.occurrences, ...fresh.map((d) => ({ day: d.day, month: d.month, year: d.year }))] }));
  };

  // 连选（电影节年份日期）：起点到终点合成 ONE 个 range 行
  // （现有的 endDay/endMonth 模型，如 May 20–29）；同一天就是单日行。
  // 中间任何一天已经有行，就不建（先删重叠的行再选）。
  const pickerRangeFestival = (s: PickerDay, e: PickerDay) => {
    const days = eachDayInRange(s, e);
    if (days.some((d) => pickerCovered.has(pickerKey(d)))) {
      setSaveError(STRINGS[lang].errPickerOverlap);
      return;
    }
    setSaveError("");
    const [a, b] = [days[0], days[days.length - 1]];
    const occ: Occurrence =
      a.year === b.year && a.month === b.month && a.day === b.day
        ? { day: a.day, month: a.month, year: a.year }
        : { day: a.day, month: a.month, year: a.year, endDay: b.day, endMonth: b.month };
    setForm((f) => ({ ...f, occurrences: [...f.occurrences, occ] }));
  };

  const filteredCities = cityLibrary.filter((c) => c.toLowerCase().includes(libSearch.toLowerCase()));
  const filteredTags = tagLibrary.filter((t) => t.toLowerCase().includes(libSearch.toLowerCase()) && !form.tags.includes(t));

  /** "+ 新分类" in the Type section: create a category from the
   *  form and select it immediately. It is written through
   *  saveCategoryList(), so the gutter shows it right away
   *  too. The English name is optional — when given, the new
   *  category displays like the built-ins (Chinese + small
   *  English). A name that already exists (case-insensitive)
   *  just selects the existing one; at the 10 cap it refuses
   *  with a note. Custom categories get the generic form (kind
   *  一次 / 每年 / 多场, no sub-types). */
  const addCategoryFromForm = () => {
    const name = newCatName.trim();
    if (!name) return;
    const existing = categoryList.find((c) => c.label.toLowerCase() === name.toLowerCase());
    if (existing) {
      setForm({ ...form, category: existing.label, kind: intentKind(), subType: undefined });
      setNewCatName("");
      setNewCatEn("");
      setShowNewCat(false);
      setNewCatError("");
      return;
    }
    if (categoryList.length >= MAX_CATEGORIES) {
      setNewCatError(`${STRINGS[lang].errMaxCategoriesPrefix}${MAX_CATEGORIES}${STRINGS[lang].errMaxCategoriesSuffix}`);
      return;
    }
    const item: CategoryItem = {
      id: Date.now().toString(),
      label: name,
      bg: COLOR_POOL[categoryList.length % COLOR_POOL.length],
      en: newCatEn.trim() || undefined,
    };
    const next = [...categoryList, item];
    saveCategoryList(next);
    setCategoryList(next);
    setForm({ ...form, category: name, kind: intentKind(), subType: undefined });
    setNewCatName("");
    setNewCatEn("");
    setShowNewCat(false);
    setNewCatError("");
  };

  /** 草稿行（多场 / 每年）里填好的日期：转成一行 occurrence，
   *  没填或不合法返回 null（不拦保存）。和 addOccurrence
   *  同样的行结构——保存时自动带上：用户填了年份日期直接
   *  点保存、没点“＋ 加一年日期”时，日期也不能丢（不然存
   *  下去日历上看不到，活动只剩名字、落在待定里）。 */
  const draftToOccurrence = (): Occurrence | null => {
    const isFilm = form.category === "Film";
    const filmOnce = isFilm && form.kind === "once" && (form.subType === "theatrical" || form.subType === "fan");
    // 院线 / 影迷连看 v15 起每部直接成行，没有草稿行。
    if (form.kind !== "yearly" && form.kind !== "multi") return null;
    const day = newOcc.day ? Number(newOcc.day) : undefined;
    if (day == null || day < 1 || day > 31) return null;
    if (isFilm && (form.kind === "multi" || filmOnce) && !newOcc.film.trim()) return null;
    const endDayRaw = newOcc.endDay ? Number(newOcc.endDay) : undefined;
    let endDay = endDayRaw != null && endDayRaw >= 1 && endDayRaw <= 31 ? endDayRaw : undefined;
    let endMonth = form.kind === "yearly" && endDay != null ? newOcc.endMonth : undefined;
    if (form.kind === "yearly" && endDay != null) {
      const start = new Date(newOcc.year, newOcc.month - 1, day);
      const end = new Date(
        newOcc.endMonth < newOcc.month ? newOcc.year + 1 : newOcc.year,
        newOcc.endMonth - 1,
        endDay
      );
      if (end < start) {
        endDay = undefined;
        endMonth = undefined;
      }
    }
    return {
      day,
      month: newOcc.month,
      year: newOcc.year,
      time: newOcc.time.trim() || undefined,
      city:
        form.kind === "multi" || filmOnce || (form.kind === "yearly" && !isFilm)
          ? newOcc.city.trim() || undefined
          : undefined,
      // Workshop 系列： each session carries its own venue.
      // 非 Film 的年度活动：每一年也可以有自己的场馆。
      venue:
        (form.category === "Workshop" && form.kind === "multi") ||
        (form.kind === "yearly" && !isFilm)
          ? newOcc.venue.trim() || undefined
          : undefined,
      film: isFilm ? newOcc.film.trim() || undefined : undefined,
      cinema: isFilm ? newOcc.cinema.trim() || undefined : undefined,
      hall: isFilm ? newOcc.hall.trim() || undefined : undefined,
      isPremiere: isFilm && newOcc.isPremiere ? true : undefined,
      isMeetup: isFilm && newOcc.isMeetup ? true : undefined,
      isGroupViewing: isFilm && newOcc.isGroupViewing ? true : undefined,
      organizer: isFilm && newOcc.isGroupViewing ? newOcc.organizer.trim() || undefined : undefined,
      cast: isFilm && (newOcc.isPremiere || newOcc.isMeetup) ? newOcc.cast.trim() || undefined : undefined,
      director: isFilm ? newOcc.director.trim() || undefined : undefined,
      format: isFilm ? newOcc.format.trim() || undefined : undefined,
      price: isFilm && form.kind === "yearly" ? undefined : newOcc.price.trim() || undefined,
      endDay: form.kind === "yearly" ? endDay : undefined,
      endMonth: form.kind === "yearly" && endDay != null ? endMonth : undefined,
    };
  };

  /** 单次活动的日期行是不是一个完整的真实日期（日 + 月 + 年
   *  都填了，且拼得成日历上真有的一天）。传闻（只有年月、
   *  没填日）不算完整日期，保存时走 roughTime 那条路。 */
  const isValidFullOnceDate = (o?: Occurrence): boolean => {
    if (!o || o.day == null || o.month == null || o.year == null) return false;
    if (!Number.isInteger(o.day) || !Number.isInteger(o.month) || !Number.isInteger(o.year)) return false;
    if (o.day < 1 || o.day > 31 || o.month < 1 || o.month > 12 || o.year < 1) return false;
    const d = new Date(o.year, o.month - 1, o.day);
    return d.getFullYear() === o.year && d.getMonth() === o.month - 1 && d.getDate() === o.day;
  };

  /** 单次活动只填了年月、没填日时，把年月记成传闻的大致
   *  时间（"2027年4月" / "April 2027"），不生成具体日期。
   *  只填了月或只填了年时，就只记填了的那部分；填了日但
   *  年空着时记月日。完整日期不走这里（那是已定日期）。 */
  const roughTimeFromPartialOnce = (o?: Occurrence): string => {
    if (!o) return "";
    const { day, month, year } = o;
    const dayOk = day != null && day >= 1 && day <= 31;
    if (!dayOk && month != null && month >= 1 && month <= 12 && year != null && Number.isInteger(year) && year >= 1) {
      return lang === "zh" ? `${year}年${month}月` : `${monthFull(lang, month - 1)} ${year}`;
    }
    if (!dayOk && month != null && month >= 1 && month <= 12) {
      return lang === "zh" ? `${month}月` : monthFull(lang, month - 1);
    }
    if (!dayOk && year != null && Number.isInteger(year) && year >= 1) {
      return lang === "zh" ? `${year}年` : `${year}`;
    }
    if (dayOk && month != null && month >= 1 && month <= 12 && !(year != null && Number.isInteger(year) && year >= 1)) {
      return lang === "zh" ? `${month}月${day}日` : `${monthFull(lang, month - 1)} ${day}`;
    }
    return "";
  };

  const saveEvent = () => {
    if (!editing) return;
    if (!form.title.trim()) {
      setSaveError(STRINGS[lang].errTitle);
      routeToSection("title");
      return;
    }
    if (!form.category) {
      setSaveError(
        `${STRINGS[lang].errCategoryPrefix}${orderedCategories(categoryList)
          .map((c) => categoryChipPrimary(c, lang))
          .join(" / ")}`
      );
      routeToSection("type");
      return;
    }
    if (!form.kind) {
      setSaveError(STRINGS[lang].errKind);
      routeToSection("type");
      return;
    }
    // 草稿里填好的日期也算进来（见 draftToOccurrence）：填了
    // 年份日期直接点保存、没点“＋ 加一年日期”时也不能丢。
    // 同一天已在列表里就不重复加。
    const draftOcc = draftToOccurrence();
    const effectiveOccurrences =
      draftOcc &&
      !form.occurrences.some(
        (o) =>
          o.day === draftOcc.day &&
          o.month === draftOcc.month &&
          o.year === draftOcc.year &&
          (o.film ?? "") === (draftOcc.film ?? "") &&
          (o.time ?? "") === (draftOcc.time ?? "") &&
          (o.endDay ?? null) === (draftOcc.endDay ?? null) &&
          (o.endMonth ?? null) === (draftOcc.endMonth ?? null)
      )
        ? [...form.occurrences, draftOcc]
        : form.occurrences;
    const dated = datedOccurrences({ occurrences: effectiveOccurrences });
    // 单次活动可以先按传闻保存：只填了年月、没填日时不拦，
    // 保存时把年月记成 roughTime，活动落在待定页。只有填了
    // 一个不合法的具体日期（日不在 1–31，或年月日拼不成
    // 真实日期）才拦下，免得存成日历上永远看不到的日期。
    if (form.kind === "once") {
      const o = form.occurrences[0];
      // 连看的每一部都查日期合法性，不只第一部。
      const badRow = form.occurrences.find(
        (r) => r.day != null && (r.day < 1 || r.day > 31 || (r.month != null && r.year != null && !isValidFullOnceDate(r)))
      );
      if (badRow) {
        setSaveError(STRINGS[lang].errDayRange);
        routeToSection("time");
        return;
      }
      // 展览的展期结束日：填了就要合法且不早于开始日
      // （结束月小于开始月按次年计，跨年展期合法）。
      if (form.category === "Exhibition" && o?.endDay != null) {
        if (o.endDay < 1 || o.endDay > 31) {
          setSaveError(STRINGS[lang].errEndDayRange);
          routeToSection("time");
          return;
        }
        if (isValidFullOnceDate(o)) {
          const endMonth = o.endMonth ?? o.month!;
          const endYear = endMonth < o.month! ? o.year! + 1 : o.year!;
          const start = new Date(o.year!, o.month! - 1, o.day!);
          const end = new Date(endYear, endMonth - 1, o.endDay);
          if (end.getMonth() !== endMonth - 1 || end.getDate() !== o.endDay) {
            setSaveError(STRINGS[lang].errEndDayRange);
            routeToSection("time");
            return;
          }
          if (end < start) {
            setSaveError(STRINGS[lang].errEndBeforeStart);
            routeToSection("time");
            return;
          }
        }
      }
    }
    // 普通事件的日期必填只拦新建（见下）；编辑已有活动时可以
    // 把日期清掉（改回待定），存下去就落在待定页。
    // 普通事件：日期就是它存在的意义 — 新建时没日期存了也没用。
    if (form.kind === "note" && !editing.id) {
      const o = form.occurrences[0];
      if (!o || o.day == null || o.month == null || o.year == null) {
        setSaveError(STRINGS[lang].errNoteDate);
        routeToSection("time");
        return;
      }
    }
    // 先建后填：巡演（Live / 表演）和影展只填个名字就能保存，没场次 /
    // 没影片时先在待定里；其他多场新建时至少要有一场。
    if (form.kind === "multi" && form.intent !== "pending" && !editing.id && form.category !== "Live" && form.category !== "Performance" && form.category !== "Film" && dated.length < 1) {
      setSaveError(STRINGS[lang].errMultiEmpty);
      routeToSection("time");
      return;
    }
    setSaveError("");

    // Film events don't use a generic Venue — the screenings hold
    // cinema / hall instead. Time lives on the occurrences.
    const isFilm = form.category === "Film";
    // 院线电影 / 影迷活动的城市填在日期那一行，不在“具体信息”
    // 里 — 保存时从那一行取过来，分类页和城市库照样能看到它。
    const cityVal =
      form.city.trim() ||
      (isFilm && form.kind === "once" ? form.occurrences[0]?.city?.trim() : undefined) ||
      undefined;
    // 首映礼的地点填在日期那一行的电影院 / 地点，不用通用 Venue。
    const venueVal = !isFilm ? form.venue.trim() || undefined : undefined;


    // Kind decides which occurrences survive the save. Switching
    // kind never clears the form while editing — only the save
    // resolves a real conflict （一次 / 普通事件 keeps the first dated row).
    let occurrences: Occurrence[] = [];
    if (form.intent === "pending") {
      // 待定锁定：剥掉一切具体日期，只留地点 / 片名等信息行；
      // 保存后无 dated occurrence，自然落待定页、不进月历格。
      occurrences = effectiveOccurrences
        .map((o) => {
          const { day, month: _m, year: _y, endDay, endMonth, ...rest } = o;
          return rest;
        })
        .filter((o) => Object.values(o).some((v) => v !== undefined && v !== ""));
    } else if (form.kind === "once") {
      // 单次：有完整日期才存这一行；传闻（只有年月或没日期）
      // 不存 occurrence，活动落在待定页，大致时间记在
      // roughTime 里（见 savedRoughTime）。展览的展期
      // 结束日若没选结束月，按开始月存。
      // 例外——院线 / 影迷连看：每一部一行全保留（含还没
      // 定日的额外部，编辑时还能看到改）；只有完全没定日
      // 又没有额外部时才走传闻的空 occurrences。
      const filmOnce = isFilm && (form.subType === "theatrical" || form.subType === "fan");
      if (filmOnce) {
        // 选了部数但没填的空行（只有共用日期 / 影院）不存；
        // 第一部始终保留（片名不填用标题）。
        const rows = effectiveOccurrences.filter(
          (r, idx) =>
            Object.values(r).some((v) => v !== undefined && v !== "") &&
            (idx === 0 || filmRowHasContent(r))
        );
        occurrences = dated.length > 0 || rows.some((r) => r.film?.trim()) ? rows : [];
      } else {
        occurrences =
          dated.length > 0
            ? [
                dated[0].endDay != null && dated[0].endMonth == null
                  ? { ...dated[0], endMonth: dated[0].month }
                  : dated[0],
              ]
            : [];
      }
    } else if (form.kind === "note") {
      const first = dated[0] ?? form.occurrences[0];
      occurrences = first ? [first] : [];
    } else if (form.kind === "multi" || form.kind === "yearly") {
      occurrences = effectiveOccurrences;
    }

    // Cities/venues join the libraries automatically on save — the
    // form no longer has per-row Save buttons. They are NOT added
    // to tags any more (that mixed places into tags). Occurrence
    // cities join too (typed or picked in search), like the
    // event city always has.
    const citiesToSave = [
      ...new Set(
        [cityVal, ...occurrences.map((o) => o.city?.trim())].filter(
          (c): c is string => !!c
        )
      ),
    ];
    const newCities = citiesToSave.filter((c) => !cityLibrary.includes(c));
    if (newCities.length > 0) setCityLibrary([...cityLibrary, ...newCities]);
    // Per-session venues (Workshop 系列） join the library
    // under their session city (the event city when a
    // session has none), like the event venue always has.
    const venueAdds: [string, string][] = [];
    if (venueVal && cityVal) venueAdds.push([cityVal, venueVal]);
    for (const o of occurrences) {
      const v = o.venue?.trim();
      const c = o.city?.trim() || cityVal;
      if (v && c) venueAdds.push([c, v]);
    }
    if (venueAdds.length > 0) {
      setVenueLibrary((prev) => {
        const next = { ...prev };
        for (const [c, v] of venueAdds) {
          next[c] = [...new Set([...(next[c] || []), v])];
        }
        return next;
      });
    }

    // 传闻的大致时间：手填的 roughTime 优先；单次活动只选了
    // 年月、没填日时，按所选年月生成（"2027年4月"）。定了
    // 具体日期就不再需要它。
    const savedRoughTime =
      dated.length > 0 && form.intent !== "pending"
        ? undefined
        : form.roughTime.trim() ||
          (form.kind === "once" ? roughTimeFromPartialOnce(form.occurrences[0]) : "") ||
          undefined;

    const data: Omit<CalendarEvent, "id"> = {
      title: form.title.trim(),
      // 意图锁定落位：全年存 yearly，待定永不 yearly / note。
      kind:
        form.intent === "annual"
          ? "yearly"
          : form.intent === "pending"
            ? form.kind === "once"
              ? "once"
              : "multi"
            : form.kind,
      // 小类就是 subType — but only on a big category that
      // HAS sub-types (Film / Performance / Workshop), only
      // when it belongs to that category, and never on a
      // plain event （普通事件 has no sub-type in any
      // category). A custom category never stores one.
      subType:
        form.kind !== "note" &&
        form.subType &&
        ((SUB_TYPES_BY_CATEGORY as Record<string, SubType[]>)[form.category] ?? []).includes(form.subType)
          ? form.subType
          : undefined,
      category: form.category,
      // 普通事件没有参与方式：它不是去参加的活动，只是一个
      // 日子，所以不存 attendance（格子上的 pill 也不带后缀）。
      attendance: form.kind === "note" ? undefined : form.attendance,
      // 已参加：年度活动按年份记（attendedYears），单个
      // 开关只对非年度活动有效；没打勾就不写这一项（和
      // 没去过一样）。年度活动的单个开关不再存，免得和
      // 按年份的记录打架。
      attended: form.kind === "yearly" ? undefined : form.attended || undefined,
      attendedYears:
        form.kind === "yearly" && form.attendedYears.length > 0
          ? [...form.attendedYears].sort((a, b) => a - b)
          : undefined,
      // 状态：已取消 / 改期；没选就是正常，不写这一项。
      // 改期时原定日期跟着存（没填就留空）；从改期改走时
      // 表单里已经清掉了，这里也就不存。
      status: form.status || undefined,
      rescheduledFrom:
        form.status === "rescheduled" && form.rescheduledFrom.trim()
          ? form.rescheduledFrom.trim()
          : undefined,
      // v16 结构化原日期：月历靠它在原日期格留改期标记。
      rescheduledFromDate:
        form.status === "rescheduled" && /^\d{4}-\d{2}-\d{2}$/.test(form.rescheduledFromDate)
          ? form.rescheduledFromDate
          : undefined,
      // 年度活动最后举办的年份；未设置 = 仍在举办。
      lastHeldYear: form.kind === "yearly" ? form.lastHeldYear : undefined,
      // Cast 是按制作来的，存在活动上（不是按场次）——
      // 音乐剧 / 芭蕾 / 舞剧 / 歌剧 / 戏曲有这一项
      // （CAST_SUB_TYPES）；其他类型不写。
      cast: hasCastField(form.subType) ? form.cast.trim() || undefined : undefined,
      // 讲师是工作坊的活动级字段；普通事件不写。
      instructor:
        form.category === "Workshop" && form.kind !== "note"
          ? form.instructor.trim() || undefined
          : undefined,
      occurrences,
      recurrence:
        form.kind === "yearly" && form.recurrence.length > 0
          ? [...form.recurrence].sort((a, b) => a - b)
          : undefined,
      // "还没定日期" 的自由文字：只有没定日期时才留着，定了
      // 日期就不再需要它。
      roughTime: savedRoughTime,
      city: cityVal,
      venue: venueVal,
      link: form.link.trim() || undefined,
      notes: form.notes.trim() || undefined,
      tags: form.tags.length ? [...form.tags] : undefined,
      // Quick 标记只在仍是普通事件时保留；转正式（改了种类）
      // 就清掉，活动从待整理列表里消失、不重复。
      quick: form.quick && form.kind === "note" ? true : undefined,
    };

    // 留痕：把这次保存和上次保存的版本对比，检测到的变化
    // （改期 / 取消 / 恢复 / 改回待定 / 日期变更 / 最后一年）
    // 追加进 history，过去的记录原样保留；新活动记一条
    // "创建活动"。对比只在保存这一刻做，不随输入逐字记。
    const oldEv = editing.id ? events.find((e) => e.id === editing.id) : undefined;
    const history = appendHistory(oldEv, { id: editing.id || "", ...data }, todayIso());

    if (editing.id) {
      setEvents((prev) => prev.map((e) => (e.id === editing.id ? { ...e, ...data, history } : e)));
    } else {
      setEvents((prev) => [...prev, { id: Date.now().toString(), ...data, history }]);
    }
    setEditing(null);
  };

  const deleteEvent = () => {
    if (!editing?.id) return;
    setEvents((prev) => prev.filter((e) => e.id !== editing.id));
    setEditing(null);
  };

  // ── 卡片块的小工具 ──────────────────────────────────
  // 报错只出现在正在编辑的那块里（没有块在编辑时显示在卡片上方）。
  const errEl = saveError ? (
    <p className="text-xs text-red-500 mt-2 leading-relaxed">{saveError}</p>
  ) : null;

  // ── 吊牌卡的分区 ────────────────────────────────────
  // 整张表单是一张纯色米色吊牌（顶部小圆孔 + 点线，
  // 见 index.css 的 tag-* 类）：分区之间用点线分开，
  // 块头是等宽小字标签，右边一颗清楚的「编辑」药丸。
  // 记录块只在编辑已有活动时出现，不可编辑。
  type SectionKey = SectionId | "history";
  const sectionName = (id: SectionKey): string =>
    ({
      title: STRINGS[lang].stepTitle,
      type: STRINGS[lang].stepType,
      time: STRINGS[lang].stepTime,
      films: STRINGS[lang].stepFilms,
      details: STRINGS[lang].stepDetails,
      history: STRINGS[lang].stepHistory,
    })[id];

  // 分区名的英文小标注（装饰性的，和页面上的 // ANNUAL
  // 一样不随语言切换；英文模式下分区名本身就是英文，
  // 不再重复标注）。
  const SECTION_EN: Record<SectionKey, string> = {
    title: "TITLE",
    type: "TYPE",
    time: "TIME",
    films: "FILMS",
    details: "DETAILS",
    history: "HISTORY",
  };

  /** 清楚的「编辑」按钮：浅色小药丸 + 铅笔图标，在奶油
      吊牌上也一眼能看见、好点。时间块的那颗再大一号、
      边框更实，免得找不到改时间的入口。 */
  const editPill = (id: SectionId) => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        openSection(id);
      }}
      className={`edit-pill shrink-0${id === "time" ? " edit-pill-strong" : ""}`}
    >
      <Pencil size={13} strokeWidth={2} aria-hidden />
      {STRINGS[lang].editSectionBtn}
    </button>
  );

  /** 分区的块头：等宽小字标签（中文模式下后面跟一小段
      英文标注），像吊牌上的 OBJECT NO / NAME 那样。 */
  const sectionHead = (id: SectionKey) => (
    <span className="tag-section-label block">
      {sectionName(id)}
      {lang === "zh" && <span className="tag-section-en"> · {SECTION_EN[id]}</span>}
    </span>
  );

  /** 类型块里的小组分隔：等宽小标签（小类 / 种类）加一条
      细点线，把小类圆片和种类圆片分开，免得巡演 / 单次
      看起来像更多小类。英文小标注和分区名一样是装饰性
      的，只在中文模式出现。 */
  const typeGroupHead = (label: string, en: string) => (
    <div className="flex items-center gap-2 mt-2 mb-2">
      <span className="type-group-label">
        {label}
        {lang === "zh" && <span className="tag-section-en"> · {en}</span>}
      </span>
      <span className="type-group-rule" aria-hidden />
    </div>
  );

  /** 分区的展示态：块头行左边是等宽小字标签（可点），
      右边是清楚的「编辑」药丸；下面的值也可以点。点任意
      一处打开这块编辑（正在编辑的另一块先提交，不丢
      数据）。 */
  const sectionDisplay = (id: SectionId, value: ReactNode) => (
    <div>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => openSection(id)}
          className="min-w-0 flex-1 py-1 text-left"
        >
          {sectionHead(id)}
        </button>
        {editPill(id)}
      </div>
      <div onClick={() => openSection(id)} className="mt-1.5 cursor-pointer">
        {value}
      </div>
    </div>
  );

  /** 展示态的规格行：左边等宽小字字段名，右边墨色值，
      行与行之间一条淡淡的点线；长值在自己那列里换行
      不截断。没填时一行灰色的请填提示。 */
  const fieldRows = (rows: { label: string; value: ReactNode }[], placeholder: string) =>
    rows.length > 0 ? (
      <span className="block">
        {rows.map((r, i) => (
          <span key={i} className="spec-row">
            <span className="field-label">{r.label}</span>
            <span className="field-value">{r.value}</span>
          </span>
        ))}
      </span>
    ) : (
      <span className="block py-1 text-sm text-muted">{placeholder}</span>
    );

  /** 编辑态底部的保存 / 取消：保存把这一块的改动提交进表单
      并变回文字（标题块在新建时保存后打开类型块，接着往下
      填）；取消还原成打开那一刻的样子。真正存活动还是底部
      那个保存。 */
  const sectionButtons = (id: SectionId) => (
    <div className="mt-3 flex items-center justify-end gap-2">
      <button type="button" onClick={cancelSection} className="min-h-[38px] px-3 py-2 text-[13px] text-muted hover:text-ink">
        {STRINGS[lang].cancelBtn}
      </button>
      <button
        type="button"
        onClick={() => (id === "title" ? saveTitleSection() : commitSection(id))}
        className="min-h-[38px] rounded-full bg-ink px-5 py-2 text-[13px] text-white hover:opacity-90"
      >
        {STRINGS[lang].saveBtn}
      </button>
    </div>
  );

  /** 类型块的字段行：分类 / 小类 / 种类各一行（电影的种类
      由小类决定，不另写一行；普通事件写种类一行）。 */
  const typeRows = (): { label: string; value: ReactNode }[] => {
    if (!form.category) return [];
    const rows: { label: string; value: ReactNode }[] = [];
    const item =
      categoryList.find((c) => c.label === form.category) ?? { id: "", label: form.category, bg: "" };
    const catPrimary = categoryChipPrimary(item, lang);
    const catSecondary = categoryChipSecondary(item, lang);
    rows.push({
      label: STRINGS[lang].categoryLabel,
      value: catSecondary ? `${catPrimary} · ${catSecondary}` : catPrimary,
    });
    if (form.kind === "note") {
      rows.push({ label: STRINGS[lang].kindLabel, value: kindChip("note", form.category, lang).primary });
      return rows;
    }
    if (form.subType) {
      rows.push({ label: STRINGS[lang].subTypeLabel, value: subTypeChip(form.subType, lang).primary });
    }
    if (form.kind && (form.category !== "Film" || form.intent)) {
      rows.push({
        label: STRINGS[lang].kindLabel,
        value:
          form.intent === "annual"
            ? STRINGS[lang].annualActivityLabel
            : form.intent === "pending"
              ? STRINGS[lang].pendingActivityLabel
              : kindChip(form.kind, form.category, lang).primary,
      });
    }
    return rows;
  };

  /** 时间块的字段行：单次一行日期（首映 / 见面会 / 观影团
      的标记写在前面）；多场一场一行（场次编号作字段名）；
      每年先写重复月份，再一行一个具体日期（年份作字段名，
      去过的年份前面打勾，最后一年单列一行）；没定日期时
      字段名写“待定”、值写大致时间。普通事件就一行日期。 */
  const timeRows = (): { label: string; value: ReactNode }[] => {
    if (form.intent === "pending") {
      const place = [form.city || form.occurrences[0]?.city, form.occurrences[0]?.cinema || form.venue]
        .map((x) => x?.trim()).filter(Boolean).join(" · ");
      return [
        { label: STRINGS[lang].pendingLabel, value: form.roughTime.trim() || STRINGS[lang].pendingNoDateState },
        ...(place ? [{ label: STRINGS[lang].placeLabel, value: place }] : []),
      ];
    }
    if (!form.kind) return [];
    if (form.kind === "note") {
      const o = form.occurrences[0];
      if (o?.day != null && o?.month != null) {
        return [
          {
            label: STRINGS[lang].dateLabel,
            value: `${occurrenceDateLabelLang(o, lang)}${o.time ? ` · ${o.time}` : ""}`,
          },
        ];
      }
      return [];
    }
    if (form.kind === "once") {
      const o = form.occurrences[0];
      // 连看额外部的摘要行（第二部起）：片名 · 日期 · 时刻 · 影院。
      const extraRows = form.occurrences.slice(1).map((r, idx) => {
        const date = occurrenceRangeLabelLang(r, lang);
        const parts = [r.film, date ? `${date}${r.year ? `, ${r.year}` : ""}` : "", r.time, r.cinema, r.hall, r.format].filter(Boolean);
        return { label: `${STRINGS[lang].showLabel} ${idx + 2}`, value: parts.join(" · ") || STRINGS[lang].noDateYetRow };
      });
      if (isValidFullOnceDate(o)) {
        // 展览带展期时，日期行写整个展期
        // （"2027年3月1日–5月30日"）。
        const datePart =
          o.endDay != null
            ? lang === "zh"
              ? `${o.year}年${occurrenceRangeLabelLang(o, lang)}`
              : `${occurrenceRangeLabelLang(o, lang)}, ${o.year}`
            : occurrenceDateLabelLang(o, lang);
        // 时间地点摘要：日期时间 · 城市/影院/场馆 · 影厅 · 规格。
        const place = [o.city || form.city, o.cinema || form.venue, o.hall, o.format]
          .map((x) => x?.trim()).filter(Boolean).join(" · ");
        const base = `${datePart}${o.time ? ` · ${o.time}` : ""}${place ? ` · ${place}` : ""}`;
        return [{ label: STRINGS[lang].dateLabel, value: base }, ...extraRows];
      }
      // 传闻：还没定具体日期时，写大致时间（手填的 roughTime，
      // 或只选了年月时按年月生成的那句）。
      const rough = form.roughTime.trim() || roughTimeFromPartialOnce(o);
      return [...(rough ? [{ label: STRINGS[lang].pendingLabel, value: rough }] : []), ...extraRows];
    }
    if (form.kind === "yearly") {
      const rows: { label: string; value: ReactNode }[] = [];
      if (form.recurrence.length > 0) {
        const months = [...form.recurrence].sort((a, b) => a - b);
        rows.push({
          label: STRINGS[lang].recurrenceLabel,
          value:
            lang === "zh"
              ? `每年 ${months.map((m) => `${m}月`).join("、")}`
              : `Yearly ${months.map((m) => monthFull(lang, m - 1)).join(", ")}`,
        });
      }
      // 已钉的具体日期（不带影片名的那几行；影片在影片块里）。
      for (const o of form.occurrences) {
        if (o.film?.trim()) continue;
        const date = occurrenceRangeLabelLang(o, lang);
        const parts = [date, o.time, o.price ? priceWithYen(o.price) : "", o.venue, o.city].filter(Boolean);
        const mark = o.year != null && form.attendedYears.includes(o.year) ? "✓ " : "";
        rows.push({
          label: o.year != null ? String(o.year) : STRINGS[lang].dateLabel,
          value: `${mark}${parts.join(" · ") || STRINGS[lang].noDateYetRow}`,
        });
      }
      if (form.lastHeldYear != null) {
        rows.push({ label: STRINGS[lang].lastHeldYearLabel, value: String(form.lastHeldYear) });
      }
      if (rows.length === 0 && form.roughTime.trim()) {
        rows.push({ label: STRINGS[lang].pendingLabel, value: form.roughTime.trim() });
      }
      return rows;
    }
    if (form.kind === "multi") {
      const rows = form.occurrences.map((o, i) => {
        const date = occurrenceRangeLabelLang(o, lang);
        const parts = [o.film, date ? `${date}${o.year ? `, ${o.year}` : ""}` : "", o.cinema].filter(Boolean);
        return {
          label: `${STRINGS[lang].showLabel} ${i + 1}`,
          value: parts.join(" · ") || STRINGS[lang].noDateYetRow,
        };
      });
      if (rows.length === 0 && form.roughTime.trim()) {
        rows.push({ label: STRINGS[lang].pendingLabel, value: form.roughTime.trim() });
      }
      return rows;
    }
    return [];
  };

  /** 时间地点组的参与方式 / 状态摘要行（原在具体信息，
      现归时间地点组；普通事件无参与方式）。 */
  const attendanceStatusRows = (): { label: string; value: ReactNode }[] => {
    const rows: { label: string; value: ReactNode }[] = [];
    if (form.kind !== "note") {
    }
    if (form.status === "cancelled") {
      rows.push({ label: STRINGS[lang].statusLabel, value: <span className="cancelled-status">{STRINGS[lang].statusCancelled}</span> });
    }
    if (form.status === "rescheduled") {
      const first = datedOccurrences({ occurrences: form.occurrences })[0];
      const to = first ? occurrenceDateLabelLang(first, lang) : "";
      rows.push({
        label: STRINGS[lang].statusLabel,
        value: [STRINGS[lang].statusRescheduled, to ? `${STRINGS[lang].rescheduledToLabel} ${to}` : ""]
          .filter(Boolean)
          .join(" · "),
      });
      if (form.rescheduledFrom.trim()) {
        rows.push({ label: STRINGS[lang].rescheduledFromLabel, value: form.rescheduledFrom.trim() });
      }
    }
    return rows;
  };

  /** 影片块的字段行：按年份分组，一年一行（年份作字段名），
      写那年的影片名（首映的标上首映）。 */
  const filmsRows = (): { label: string; value: ReactNode }[] => {
    const films = form.occurrences.filter((o) => o.film?.trim());
    if (films.length === 0) return [];
    const byYear = new Map<number, Occurrence[]>();
    const noYear: Occurrence[] = [];
    for (const o of films) {
      if (o.year != null) {
        const list = byYear.get(o.year) ?? [];
        list.push(o);
        byYear.set(o.year, list);
      } else {
        noYear.push(o);
      }
    }
    const nameOf = (o: Occurrence) => `${o.film!.trim()}${o.director?.trim() ? ` · ${STRINGS[lang].directorLabel} ${o.director.trim()}` : ""}${o.isPremiere ? ` · ${STRINGS[lang].premiereMarker}` : ""}`;
    const joiner = lang === "zh" ? "、" : ", ";
    const rows: { label: string; value: ReactNode }[] = [];
    for (const y of [...byYear.keys()].sort((a, b) => a - b)) {
      rows.push({ label: lang === "zh" ? `${y}年` : `${y}`, value: byYear.get(y)!.map(nameOf).join(joiner) });
    }
    if (noYear.length > 0) rows.push({ label: STRINGS[lang].stepFilms, value: noYear.map(nameOf).join(joiner) });
    return rows;
  };

  /** 具体信息块的字段行：城市 / 场馆 / 参与方式 / Cast /
      状态（改期时原定日期另起一行）/ 标签 / 链接 / 备注
      各一行（备注最多两行）。院线电影 / 影迷活动的城市在
      日期那一行，这里也从那一行取。普通事件只有状态 /
      标签 / 链接 / 备注。 */
  const detailsRows = (): { label: string; value: ReactNode }[] => {
    const rows: { label: string; value: ReactNode }[] = [];
    if (form.kind !== "note") {
      const city = form.kind === "once" ? "" :
        form.city ||
        // Workshop 系列： the city may live on the sessions.
        (form.category === "Workshop" ? form.occurrences.find((o) => o.city)?.city : "") ||
        "";
      if (city) rows.push({ label: STRINGS[lang].cityLabel, value: city });
      const venue = form.kind === "once" ? "" :
        form.venue ||
        (form.category === "Workshop" ? form.occurrences.find((o) => o.venue)?.venue : "") ||
        "";
      if (venue) rows.push({ label: STRINGS[lang].venueLabel, value: venue });
      const att = ATTENDANCE_OPTIONS.find((a) => a.id === form.attendance);
      if (att) rows.push({ label: STRINGS[lang].attendanceLabel, value: lang === "zh" ? att.label : att.en });
      if (hasCastField(form.subType) && form.cast.trim()) {
        rows.push({ label: STRINGS[lang].castLabel, value: form.cast.trim() });
      }
      if (form.category === "Workshop" && form.instructor.trim()) {
        rows.push({ label: STRINGS[lang].instructorLabel, value: form.instructor.trim() });
      }
    }
    // 单次电影的具体信息摘要：导演 / 票价 / 首映礼 / 观影团。
    if (form.kind === "once") {
      const o = form.occurrences[0];
      const parts: string[] = [];
      if (o?.director?.trim()) parts.push(`${STRINGS[lang].directorLabel} ${o.director.trim()}`);
      if (o?.price?.trim()) parts.push(priceWithYen(o.price));
      if (o?.isPremiere) parts.push(`${STRINGS[lang].premiereMarker}${o.cast?.trim() ? ` · Cast ${o.cast.trim()}` : ""}`);
      if (o?.isMeetup) parts.push(`${STRINGS[lang].meetupMarker}${o.cast?.trim() ? ` · Cast ${o.cast.trim()}` : ""}`);
      if (o?.isGroupViewing) parts.push(`${STRINGS[lang].groupViewingMarker}${o.organizer?.trim() ? ` · ${o.organizer.trim()}` : ""}`);
      const extraFilms = form.occurrences.slice(1).map((r) => r.film?.trim()).filter(Boolean);
      if (extraFilms.length > 0) parts.push(`${STRINGS[lang].doubleFeature} ${extraFilms.join(lang === "zh" ? "、" : ", ")}`);
      if (parts.length > 0) rows.unshift({ label: STRINGS[lang].stepDetails, value: parts.join(" · ") });
    }
    if (form.tags.length > 0) {
      rows.push({ label: STRINGS[lang].tagsLabel, value: form.tags.join(lang === "zh" ? "、" : ", ") });
    }
    if (form.link.trim()) rows.push({ label: STRINGS[lang].linkLabel, value: form.link.trim() });
    if (form.notes.trim()) {
      rows.push({
        label: STRINGS[lang].notesLabel,
        value: <span className="block whitespace-pre-wrap line-clamp-2">{form.notes.trim()}</span>,
      });
    }
    return rows;
  };

  /** 记录块的数据：当前活动的变更记录，最新在前。记录只在
      保存时追加，所以读已保存的那一份（按 id 从 events 里
      取；取不到时用打开表单时那一份）。 */
  const historyEntries = (() => {
    if (!editing?.id) return [];
    const saved = events.find((e) => e.id === editing.id);
    return [...(saved?.history ?? editing.history ?? [])].reverse();
  })();

  /** 改回待定那一行：只有已有日期时才出现（时间块的
   *  四个分支里都用它）。 */
  const backToPendingEl =
    datedOccurrences({ occurrences: form.occurrences }).length > 0 ? (
      <button
        type="button"
        onClick={backToPending}
        className="text-[11px] font-mono text-muted hover:text-ink underline underline-offset-2 mt-2"
      >
        {STRINGS[lang].backToPending}
      </button>
    ) : null;

  // ── 已保存场次行的展开编辑 ─────────────────────────────
  // 字段和各自的草稿行一致，直接绑 form.occurrences[i]。
  // 一行展开时其他行保持文字；点行头或“收起”收回。
  const occInputCls = "outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5";
  const occDateFields = (i: number) => {
    const o = form.occurrences[i];
    return (
      <>
        <select
          value={o?.month ?? month + 1}
          onChange={(e) => updateOccurrence(i, { month: Number(e.target.value), year: o?.year ?? year })}
          className={occInputCls}
        >
          {monthNames.map((n, mi) => (
            <option key={n} value={mi + 1}>{monthShort(lang, mi)}</option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          max={31}
          value={o?.day ?? ""}
          onChange={(e) =>
            updateOccurrence(i, {
              day: e.target.value ? Number(e.target.value) : undefined,
              month: o?.month ?? month + 1,
              year: o?.year ?? year,
            })
          }
          placeholder={STRINGS[lang].dayPh}
          className={`w-12 ${occInputCls}`}
        />
        <input
          type="number"
          value={o?.year ?? year}
          onChange={(e) => updateOccurrence(i, { year: e.target.value ? Number(e.target.value) : undefined })}
          placeholder={STRINGS[lang].yearPh}
          className={`w-16 ${occInputCls}`}
        />
      </>
    );
  };

  const occCollapseBtn = (
    <button
      type="button"
      onClick={() => setExpandedOcc(null)}
      className="occ-collapse-btn text-xs text-muted underline underline-offset-2 px-1 py-1 shrink-0"
    >
      {STRINGS[lang].collapseRow}
    </button>
  );

  /** 电影行（影展多场 / 电影节影片）的展开编辑：和草稿行
      同样的字段——电影名、时间、首映开关 + Cast、日期、
      影院（可搜图鉴）、影厅、票价；影展行多一个城市
      （选影院时自动带上，也可手改）。 */
  const renderFilmOccEditor = (i: number, festival: boolean) => {
    const o = form.occurrences[i];
    if (!o) return null;
    // 连看收紧排版（2026-12-20）：片名+时刻一行；导演短框
    // 一行；「时间：」日/月/年小框一行（时刻已在片名行）；
    // 「地点：」城市（短）+电影院+影厅+规格一行；票价+
    // 首映礼/见面会+收起（小文字）一行。手机 grid 对齐，
    // 桌面 flex 同序不 regress。
    return (
      <div className="occ-editor mt-1.5 space-y-1.5 rounded-md bg-white/40 px-2 py-2">
        <div className="flex items-center gap-1.5">
          <FilmSearch
            value={o.film ?? ""}
            onChange={(v) => updateOccurrence(i, { film: v || undefined })}
            onPick={(result) => pickSavedFilm(i, result)}
            placeholder={STRINGS[lang].filmNamePh}
            className="flex-1 min-w-0"
            inputClassName="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
          />
          <input
            value={o.time ?? ""}
            onChange={(e) => updateOccurrence(i, { time: e.target.value || undefined })}
            placeholder={STRINGS[lang].timePh}
            className="w-16 shrink-0 outline-none text-sm bg-white/70 rounded-md px-2 py-2 placeholder:text-muted focus:bg-white"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <input
            value={o.director ?? ""}
            onChange={(e) => updateOccurrence(i, { director: e.target.value || undefined })}
            placeholder={STRINGS[lang].directorPh}
            className="occ-director-short outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap occ-date-row occ-editor-date-row">
          <span className="occ-row-label">{STRINGS[lang].timeRowLabel}：</span>
          <input
            type="number" min={1} max={31}
            value={o.day ?? ""}
            onChange={(e) => updateOccurrence(i, { day: e.target.value ? Number(e.target.value) : undefined, month: o.month ?? month + 1, year: o.year ?? year })}
            placeholder={STRINGS[lang].dayPh}
            className={occInputCls}
          />
          <select
            value={o.month ?? month + 1}
            onChange={(e) => updateOccurrence(i, { month: Number(e.target.value), year: o.year ?? year })}
            className={occInputCls}
          >
            {monthNames.map((n, mi) => (
              <option key={n} value={mi + 1}>{monthShort(lang, mi)}</option>
            ))}
          </select>
          <input
            type="number"
            value={o.year ?? year}
            onChange={(e) => updateOccurrence(i, { year: e.target.value ? Number(e.target.value) : undefined })}
            placeholder={STRINGS[lang].yearPh}
            className={occInputCls}
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap occ-place-row">
          <span className="occ-row-label">{STRINGS[lang].placeLabel}：</span>
          <input
            value={o.city ?? ""}
            onChange={(e) => updateOccurrence(i, { city: e.target.value || undefined })}
            placeholder={STRINGS[lang].cityPh}
            className={occInputCls}
          />
          <VenueSearch
            value={o.cinema ?? ""}
            onChange={(v) => updateOccurrence(i, { cinema: v || undefined })}
            onPick={(option) => pickSavedCinema(i, option, festival)}
            options={venueSearch.cinema}
            city={o.city || form.city}
            kind="cinema"
            placeholder={STRINGS[lang].venueSearchCinemaPh}
            className="flex-1 min-w-[100px]"
            inputClassName={`w-full ${occInputCls}`}
            onDeleteLibrary={deleteVenueSearchLibrary}
            onSaveOnline={saveOnlineVenueToLibrary}
          />
          <input
            value={o.hall ?? ""}
            onChange={(e) => updateOccurrence(i, { hall: e.target.value || undefined })}
            placeholder={STRINGS[lang].hallPh}
            className={occInputCls}
          />
          <input
            value={o.format ?? ""}
            onChange={(e) => updateOccurrence(i, { format: e.target.value || undefined })}
            placeholder={STRINGS[lang].formatPh}
            className={occInputCls}
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap occ-price-premiere-row">
          <input
            value={o.price ?? ""}
            onChange={(e) => updateOccurrence(i, { price: e.target.value || undefined })}
            placeholder={STRINGS[lang].priceOptionalPh}
            className={`occ-price-input ${occInputCls}`}
          />
          <button
            type="button"
            onClick={() =>
              o.isPremiere
                ? updateOccurrence(i, { isPremiere: undefined, cast: undefined })
                : updateOccurrence(i, { isPremiere: true, isMeetup: undefined })
            }
            aria-pressed={!!o.isPremiere}
            className={`special-mark-toggle shrink-0 ${o.isPremiere ? "special-mark-on" : ""}`}
          >
            *{STRINGS[lang].premiereShort}
          </button>
          {(form.subType === "fan" || o.isMeetup) && (
            <button
              type="button"
              onClick={() =>
                o.isMeetup
                  ? updateOccurrence(i, { isMeetup: undefined, cast: undefined })
                  : updateOccurrence(i, { isMeetup: true, isPremiere: undefined })
              }
              aria-pressed={!!o.isMeetup}
              className={`special-mark-toggle shrink-0 ${o.isMeetup ? "special-mark-on" : ""}`}
            >
              *{STRINGS[lang].meetupShort}
            </button>
          )}
          {(form.subType === "theatrical" || o.isGroupViewing) && (
            <button
              type="button"
              onClick={() =>
                o.isGroupViewing
                  ? updateOccurrence(i, { isGroupViewing: undefined, organizer: undefined })
                  : updateOccurrence(i, { isGroupViewing: true })
              }
              aria-pressed={!!o.isGroupViewing}
              className={`special-mark-toggle shrink-0 ${o.isGroupViewing ? "special-mark-on" : ""}`}
            >
              *{STRINGS[lang].groupViewingShort}
            </button>
          )}
          <span className="flex-1" />
          {occCollapseBtn}
        </div>
        {o.isGroupViewing && (
          <input
            value={o.organizer ?? ""}
            onChange={(e) => updateOccurrence(i, { organizer: e.target.value || undefined })}
            placeholder={STRINGS[lang].organizerPh}
            className="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
          />
        )}
        {(o.isPremiere || o.isMeetup) && (
          <input
            value={o.cast ?? ""}
            onChange={(e) => updateOccurrence(i, { cast: e.target.value || undefined })}
            placeholder={STRINGS[lang].castPh}
            className="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
          />
        )}
      </div>
    );
  };

  /** 巡演 / 系列场次行的展开编辑：日期、时间、城市、票价；
      工作坊系列多一个本场场馆（可搜图鉴）。 */
  const renderShowOccEditor = (i: number) => {
    const o = form.occurrences[i];
    if (!o) return null;
    return (
      <div className="mt-1.5 rounded-md bg-white/40 px-2 py-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {occDateFields(i)}
          <input
            value={o.time ?? ""}
            onChange={(e) => updateOccurrence(i, { time: e.target.value || undefined })}
            placeholder={STRINGS[lang].timePh}
            className={`w-16 ${occInputCls}`}
          />
          <input
            value={o.city ?? ""}
            onChange={(e) => updateOccurrence(i, { city: e.target.value || undefined })}
            placeholder={STRINGS[lang].cityOptionalPh}
            className={`flex-1 min-w-[80px] ${occInputCls}`}
          />
          {form.category === "Workshop" && (
            <VenueSearch
              value={o.venue ?? ""}
              onChange={(v) => updateOccurrence(i, { venue: v || undefined })}
              onPick={(option) => pickSavedVenue(i, option)}
              options={venueOptionsFor(form.category, form.subType)}
              city={o.city || form.city}
              kind="venue"
              placeholder={STRINGS[lang].venueSearchVenuePh}
              className="flex-1 min-w-[100px]"
              inputClassName={`w-full ${occInputCls}`}
              onDeleteLibrary={deleteVenueSearchLibrary}
              onSaveOnline={saveOnlineVenueToLibrary}
            />
          )}
          <input
            value={o.price ?? ""}
            onChange={(e) => updateOccurrence(i, { price: e.target.value || undefined })}
            placeholder={STRINGS[lang].priceOptionalPh}
            className={`w-20 ${occInputCls}`}
          />
          {occCollapseBtn}
        </div>
      </div>
    );
  };

  /** 年份日期行的展开编辑：年份、起止月日、时间、票价
      （电影节的窗口行不带价，和草稿一致）；这一年的
      已参加圆圈留在行头。 */
  const renderYearDateOccEditor = (i: number) => {
    const o = form.occurrences[i];
    if (!o) return null;
    const yearOptions = [...new Set([2026, 2027, 2028, 2029, 2030, 2031, o.year ?? year])].sort((a, b) => a - b);
    return (
      <div className="mt-1.5 rounded-md bg-white/40 px-2 py-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            value={o.year ?? year}
            onChange={(e) => updateOccurrence(i, { year: Number(e.target.value) })}
            className={occInputCls}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <select
            value={o.month ?? month + 1}
            onChange={(e) => {
              const v = Number(e.target.value);
              updateOccurrence(i, { month: v, endMonth: v });
            }}
            className={occInputCls}
          >
            {monthNames.map((n, mi) => (
              <option key={n} value={mi + 1}>{monthShort(lang, mi)}</option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            max={31}
            value={o.day ?? ""}
            onChange={(e) => updateOccurrence(i, { day: e.target.value ? Number(e.target.value) : undefined })}
            placeholder={STRINGS[lang].dayPh}
            className={`w-12 ${occInputCls}`}
          />
          <span className="text-muted text-xs">–</span>
          <select
            value={o.endMonth ?? o.month ?? month + 1}
            onChange={(e) => updateOccurrence(i, { endMonth: Number(e.target.value) })}
            className={occInputCls}
          >
            {monthNames.map((n, mi) => (
              <option key={n} value={mi + 1}>{monthShort(lang, mi)}</option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            max={31}
            value={o.endDay ?? ""}
            onChange={(e) =>
              updateOccurrence(i, {
                endDay: e.target.value ? Number(e.target.value) : undefined,
                endMonth: e.target.value ? o.endMonth ?? o.month ?? month + 1 : o.endMonth,
              })
            }
            placeholder={STRINGS[lang].dayOptionalPh}
            className={`w-14 ${occInputCls}`}
          />
          <input
            value={o.time ?? ""}
            onChange={(e) => updateOccurrence(i, { time: e.target.value || undefined })}
            placeholder={STRINGS[lang].timeOptionalPh}
            className={`w-20 ${occInputCls}`}
          />
          {form.category !== "Film" && (
            <input
              value={o.price ?? ""}
              onChange={(e) => updateOccurrence(i, { price: e.target.value || undefined })}
              placeholder={STRINGS[lang].priceOptionalPh}
              className={`w-20 ${occInputCls}`}
            />
          )}
          {form.category !== "Film" && (
            <>
              <input
                value={o.city ?? ""}
                onChange={(e) => updateOccurrence(i, { city: e.target.value || undefined })}
                placeholder={STRINGS[lang].cityOptionalPh}
                className={`w-20 ${occInputCls}`}
              />
              <VenueSearch
                value={o.venue ?? ""}
                onChange={(v) => updateOccurrence(i, { venue: v || undefined })}
                onPick={(option) => pickSavedYearVenue(i, option)}
                options={venueOptionsFor(form.category, form.subType)}
                city={o.city || form.city}
                kind="venue"
                placeholder={STRINGS[lang].venueSearchVenuePh}
                className="flex-1 min-w-[120px]"
                inputClassName={`w-full ${occInputCls}`}
                onDeleteLibrary={deleteVenueSearchLibrary}
                onSaveOnline={saveOnlineVenueToLibrary}
              />
            </>
          )}
          {occCollapseBtn}
        </div>
      </div>
    );
  };

  /** 一行已保存场次：拖动手柄 + （年份行的已参加圆圈）+
      编号 + 摘要（点开展开）+ ↑ ↓ + ×；展开时下面露出
      对应的编辑字段。拖动中这一行跟手、其余行让位。 */
  /** 「添加电影」草稿行（影展多场 / 电影节影片 / 院线·影迷
   *  连看额外部共用同一排版）：片名+时刻 / 导演短框 /
   *  「时间：」日月年小框 / 「地点：」城市短框+电影院+影厅+
   *  规格 / 票价+首映礼（影迷再加见面会、院线再加观影团）+
   *  添加按钮。打开时草稿已继承上一部（draftFromLastFilm），
   *  只填片名和时刻即可。 */
  const renderFilmDraft = (
    draft: OccDraft,
    setDraft: (d: OccDraft) => void,
    onPickFilm: (result: FilmSearchResult) => void,
    onPickCinema: (option: VenueSearchOption) => void,
    onAdd: () => void,
    addLabel: string
  ) => (
    <div className="occ-editor space-y-1.5">
      <div className="flex items-center gap-1.5">
        <FilmSearch value={draft.film} onChange={(v) => setDraft({ ...draft, film: v })} onPick={onPickFilm} placeholder={STRINGS[lang].filmNamePh} className="flex-1 min-w-0" inputClassName="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
        <input value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} placeholder={STRINGS[lang].timePh} className="w-16 shrink-0 outline-none text-sm bg-white/70 rounded-md px-2 py-2 placeholder:text-muted focus:bg-white" />
      </div>
      <div className="flex items-center gap-1.5">
        <input value={draft.director} onChange={(e) => setDraft({ ...draft, director: e.target.value })} placeholder={STRINGS[lang].directorPh} className="occ-director-short outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
      </div>
      <div className="flex items-center gap-1.5 flex-wrap occ-date-row occ-editor-date-row">
        <span className="occ-row-label">{STRINGS[lang].timeRowLabel}：</span>
        <input type="number" min={1} max={31} value={draft.day} onChange={(e) => setDraft({ ...draft, day: e.target.value })} placeholder={STRINGS[lang].dayPh} className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5" />
        <select value={draft.month} onChange={(e) => setDraft({ ...draft, month: Number(e.target.value) })} className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5">
          {monthNames.map((n, mi) => (<option key={n} value={mi + 1}>{monthShort(lang, mi)}</option>))}
        </select>
        <input type="number" value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value ? Number(e.target.value) : year })} placeholder={STRINGS[lang].yearPh} className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5" />
      </div>
      <div className="flex items-center gap-1.5 flex-wrap occ-place-row">
        <span className="occ-row-label">{STRINGS[lang].placeLabel}：</span>
        <input value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} placeholder={STRINGS[lang].cityPh} className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5" />
        <VenueSearch value={draft.cinema} onChange={(v) => setDraft({ ...draft, cinema: v })} onPick={onPickCinema} options={venueSearch.cinema} city={draft.city || form.city} kind="cinema" placeholder={STRINGS[lang].venueSearchCinemaPh} className="flex-1 min-w-[100px]" inputClassName="w-full outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5" onDeleteLibrary={deleteVenueSearchLibrary} onSaveOnline={saveOnlineVenueToLibrary} />
        <input value={draft.hall} onChange={(e) => setDraft({ ...draft, hall: e.target.value })} placeholder={STRINGS[lang].hallPh} className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5" />
        <input value={draft.format} onChange={(e) => setDraft({ ...draft, format: e.target.value })} placeholder={STRINGS[lang].formatPh} className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5" />
      </div>
      <div className="flex items-center gap-1.5 flex-wrap occ-price-premiere-row">
        <input value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} placeholder={STRINGS[lang].priceOptionalPh} className="occ-price-input outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5" />
        <button type="button" onClick={() => setDraft({ ...draft, isPremiere: !draft.isPremiere, isMeetup: draft.isPremiere ? draft.isMeetup : false })} aria-pressed={draft.isPremiere} className={`special-mark-toggle shrink-0 ${draft.isPremiere ? "special-mark-on" : ""}`}>*{STRINGS[lang].premiereShort}</button>
        {form.subType === "fan" && (
          <button type="button" onClick={() => setDraft({ ...draft, isMeetup: !draft.isMeetup, isPremiere: draft.isMeetup ? draft.isPremiere : false })} aria-pressed={draft.isMeetup} className={`special-mark-toggle shrink-0 ${draft.isMeetup ? "special-mark-on" : ""}`}>*{STRINGS[lang].meetupShort}</button>
        )}
        {form.subType === "theatrical" && (
          <button type="button" onClick={() => setDraft({ ...draft, isGroupViewing: !draft.isGroupViewing })} aria-pressed={draft.isGroupViewing} className={`special-mark-toggle shrink-0 ${draft.isGroupViewing ? "special-mark-on" : ""}`}>*{STRINGS[lang].groupViewingShort}</button>
        )}
        <span className="flex-1" />
        <button onClick={onAdd} className="text-xs font-bold text-ink bg-white/70 rounded-full shadow-soft font-mono uppercase px-2.5 py-1.5 shrink-0">{addLabel}</button>
      </div>
      {draft.isGroupViewing && (
        <input value={draft.organizer} onChange={(e) => setDraft({ ...draft, organizer: e.target.value })} placeholder={STRINGS[lang].organizerPh} className="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
      )}
      {(draft.isPremiere || draft.isMeetup) && (
        <input value={draft.cast} onChange={(e) => setDraft({ ...draft, cast: e.target.value })} placeholder={STRINGS[lang].castPh} className="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
      )}
    </div>
  );

  const renderOccRow = (
    group: OccGroupId,
    i: number,
    pos: number,
    groupLength: number,
    summary: string,
    editor: ReactNode,
    labelPos?: number
  ) => {
    const o = form.occurrences[i];
    const expanded = expandedOcc?.group === group && expandedOcc.index === i;
    const dragging = occDrag?.group === group && occDrag.index === i;
    return (
      <div
        key={`${group}-${i}`}
        ref={(el) => {
          if (el) occRowRefs.current.set(occRowKey(group, i), el);
          else occRowRefs.current.delete(occRowKey(group, i));
        }}
        className={dragging ? "relative rounded-md bg-white/80 shadow-soft" : undefined}
        style={dragging ? { transform: `translateY(${occDrag.dy}px)`, zIndex: 20 } : undefined}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label={STRINGS[lang].dragReorderAria}
            onPointerDown={(e) => startOccDrag(e, group, i)}
            onPointerMove={moveOccDrag}
            onPointerUp={() => endOccDrag(true)}
            onPointerCancel={() => endOccDrag(false)}
            className={`shrink-0 flex h-7 w-6 items-center justify-center touch-none select-none ${groupLength > 1 ? "cursor-grab active:cursor-grabbing text-muted hover:text-ink" : "text-muted/40 cursor-default"}`}
          >
            <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden>
              <circle cx="2.5" cy="2.5" r="1.4" /><circle cx="7.5" cy="2.5" r="1.4" />
              <circle cx="2.5" cy="8" r="1.4" /><circle cx="7.5" cy="8" r="1.4" />
              <circle cx="2.5" cy="13.5" r="1.4" /><circle cx="7.5" cy="13.5" r="1.4" />
            </svg>
          </button>
          {group === "yearDates" && (
            <button
              type="button"
              aria-pressed={form.attendedYears.includes(o?.year ?? -1)}
              aria-label={STRINGS[lang].attendedLabel}
              onClick={() => toggleAttendedYear(o?.year)}
              className="shrink-0 flex h-6 w-6 items-center justify-center"
            >
              <span className={`flex h-[14px] w-[14px] items-center justify-center rounded-full border text-[9px] leading-none ${form.attendedYears.includes(o?.year ?? -1) ? "border-[#b3402f] bg-[#b3402f] text-white" : "border-ink/40 bg-white/60 text-transparent"}`}>✓</span>
            </button>
          )}
          <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-muted shrink-0">
            {group === "yearDates" ? (o?.year != null ? String(o.year) : STRINGS[lang].dateLabel) : `${STRINGS[lang].showLabel} ${(labelPos ?? pos) + 1}`}
          </span>
          <button
            type="button"
            onClick={() => setExpandedOcc(expanded ? null : { group, index: i })}
            aria-expanded={expanded}
            className="flex-1 min-w-0 text-left text-xs text-ink truncate py-1"
          >
            {summary}
          </button>
          <button
            type="button"
            aria-label={STRINGS[lang].moveUpAria}
            disabled={pos === 0}
            onClick={() => moveOccInGroup(group, i, -1)}
            className="shrink-0 w-6 h-6 flex items-center justify-center text-muted hover:text-ink disabled:opacity-30 text-xs"
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={STRINGS[lang].moveDownAria}
            disabled={pos === groupLength - 1}
            onClick={() => moveOccInGroup(group, i, 1)}
            className="shrink-0 w-6 h-6 flex items-center justify-center text-muted hover:text-ink disabled:opacity-30 text-xs"
          >
            ↓
          </button>
          <button onClick={() => removeOccurrence(i)} className="text-muted shrink-0 w-6 h-6 flex items-center justify-center">×</button>
        </div>
        {expanded && editor}
      </div>
    );
  };

  return (
    <div className="h-full relative" ref={frameRef}>
      {/* ── Unified frame: the month calendar lives inside ONE small
          inner box, exactly like the 全年/待定 overlay pages.
          The top bar of that box IS the selector area — same height
          (56px), same position, same pill style as the overlay pages'
          top bars (see FolderTabs). There is NO header above the box
          any more, so the box top — and therefore the right-side tabs
          anchored to it — never moves when you switch tabs.
          - 月历框顶栏: ‹ December 2026 › ("+ 新活动"现在在页顶，
            和语言切换按钮并排，不在这个顶栏里，也不占月历框的空间)
          - 全年覆盖页顶栏: ‹ 2026 年 › (in FolderTabs)
          - 待定覆盖页顶栏: 待定 · 全部 N 个 (in FolderTabs)
          All three selector pills sit at the same Y, same height.
          There is no back button in the overlay pages — the only way
          back to the calendar is the 本月 tab on the right. ── */}
      {/* ── Outer frame encloses BOTH the grid and the tabs: flex row
          [calendar grid flex-1] [tab rail ~48px] inside the Home card,
          so the card's rounded corners / shadow wrap around the tabs too. The tabs live in
          the rail (inside the frame), never protruding outside it. The
          overlay pages are absolute inset-0 of the GRID area only, so
          they never cover the rail. ── */}
      <div className="flex w-full items-stretch gap-2">
      <div className="relative flex-1 min-w-0 flex flex-col">
      <div className="relative flex-1">
      <div className="relative rounded-xl bg-[#eef3f6] overflow-hidden text-[#1f2a36]">
        {/* Month title bar — same 56px bar as the overlay pages.
            The switcher pill is the single month/year source; the
            old mono duplicates above it （月历 // 5月 2027 /
            2027.05) were removed as redundant. */}
        <div className="relative flex items-center justify-between gap-2 px-3 sm:px-4 h-[56px]">
          <button onClick={prevMonth} className="w-10 h-10 min-h-[40px] shrink-0 flex items-center justify-center rounded-full bg-white/60 shadow-soft hover:bg-white text-lg text-muted" aria-label={STRINGS[lang].prevMonth}>‹</button>
          <div className="flex items-center gap-2">
            <button onClick={() => setShowPicker(!showPicker)} className="font-mono text-xs uppercase tracking-[0.2em] text-ink hover:bg-white px-3 py-2 min-h-[40px] rounded-full bg-white/60 shadow-soft">
              {lang === "zh" ? `${month + 1}月 ${year}` : `${monthNames[month].toUpperCase()} ${year}`}
            </button>
            <button type="button" onClick={goToToday} className="font-mono text-xs uppercase tracking-[0.2em] text-ink hover:bg-white px-3 py-2 min-h-[40px] rounded-full bg-white/60 shadow-soft">
              {STRINGS[lang].goToday}
            </button>
          </div>
          <button onClick={nextMonth} className="w-10 h-10 min-h-[40px] shrink-0 flex items-center justify-center rounded-full bg-white/60 shadow-soft hover:bg-white text-lg text-muted" aria-label={STRINGS[lang].nextMonth}>›</button>
          {showPicker && activeTab === "month" && (
            <div className="absolute left-1/2 -translate-x-1/2 top-[56px] z-50 bg-white/95 backdrop-blur-xl rounded-2xl shadow-card p-4 w-56">
              <div className="flex items-center justify-between mb-3">
                <button onClick={() => selectYear(year - 1)} className="w-10 h-10 min-h-[40px] flex items-center justify-center rounded-full bg-white/60 shadow-soft hover:bg-white text-muted">‹</button>
                <span className="text-sm font-medium text-ink">{year}</span>
                <button onClick={() => selectYear(year + 1)} className="w-10 h-10 min-h-[40px] flex items-center justify-center rounded-full bg-white/60 shadow-soft hover:bg-white text-muted">›</button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {monthNames.map((name, i) => (
                  <button key={name} onClick={() => selectMonth(i)} className={`py-2.5 min-h-[40px] font-mono text-xs rounded-md ${i === month ? "bg-ink text-white" : "text-muted hover:bg-white/70"}`}>
                    {monthShort(lang, i)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="grid grid-cols-7">
          {days.map((day) => (
            <div key={day} className="text-center font-mono text-[10px] uppercase tracking-[0.15em] text-muted py-1 sm:py-1.5">{day}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 bg-[#f4f8fa]">
  {dates.map((cell, i) => {
    const isOtherMonth = cell.offset !== 0;
    // Other-month days show no event pills; only current-month days do.
    const dayEvents = isOtherMonth ? [] : dayEntries(cell.day);
    const today = new Date();
    const isToday = !isOtherMonth && cell.day === today.getDate() && month === today.getMonth() && year === today.getFullYear();
    // 格子高度完全固定：每个格子 92px 定高 + 溢出隐藏，
    // 里面的任何内容（真实 pill）都撑不高格子，月历总高度
    // 永远不变。虚的日期格只显示虚的日期数字，什么都不写。
    const isSelectedDay = !isOtherMonth && dayDetail?.day === cell.day;
    return (
      <div
        key={i}
        data-day-cell
        className="bg-[#f4f8fa] h-[92px] overflow-hidden p-1 sm:p-1.5 text-xs cursor-pointer"
        onClick={() => (isOtherMonth ? goToAdjacentMonth(cell.offset as -1 | 1) : openNew(cell.day))}
      >
        {/* Date row: number left (click = select day & open its
            detail; other-month numbers still navigate), "+N"
            chip right when the day holds more than 3 events.
            Height arithmetic (sm): padding 6 + date row 24 +
            gap 2 + 3 pills × 16 + 2 gaps × 2 + padding 6 = 90
            ≤ 92 — the fixed cell height never changes. */}
        <div className="flex items-center justify-between h-6">
          <button
            type="button"
            aria-label={isOtherMonth ? undefined : STRINGS[lang].viewAllDayEvents}
            className={
              "font-medium w-6 h-6 flex items-center justify-center rounded-full text-[13px] sm:text-xs shrink-0" +
              (isToday ? " bg-accent text-white" : isOtherMonth ? " text-muted/40" : " text-muted hover:bg-white/70") +
              (isSelectedDay ? " ring-2 ring-ink/50" : "")
            }
            onClick={(e) => {
              e.stopPropagation();
              if (isOtherMonth) goToAdjacentMonth(cell.offset as -1 | 1);
              else openDayDetail(cell.day, e.currentTarget.closest("[data-day-cell]") as HTMLElement | null);
            }}
          >
            {cell.day}
          </button>
          {!isOtherMonth && dayEvents.length > 3 && (
            <button
              type="button"
              aria-label={STRINGS[lang].viewAllDayEvents}
              className="font-mono text-[9px] leading-[14px] text-muted bg-white/70 hover:text-ink hover:bg-white rounded-full px-1.5 shrink-0"
              onClick={(e) => {
                e.stopPropagation();
                openDayDetail(cell.day, e.currentTarget.closest("[data-day-cell]") as HTMLElement | null);
              }}
            >
              +{dayEvents.length - 3}
            </button>
          )}
        </div>
        <div className="mt-0.5 space-y-[2px]">
          {dayEvents.slice(0, 3).map(({ ev, occ, ghost }, entryIdx) => {
            // The occurrence that lands this entry on this day: a
            // film screening shows the film's name, not the
            // festival's — with its time / cinema / hall under it.
            // 院线 / 影迷连看同一天每部各一个 pill。
            // 普通事件：安静的虚线小 pill — 不是去参加的活动，
            // 只是一个日子：透明底、虚线框、灰字，前面一个空心
            // 小圆点；有时间就小字灰色写在标题前面，没时间就
            // 只有标题。没有第二行、没有状态、没有后缀。已取消
            // 的普通事件：标题加删除线、整条变淡，前面加
            // “已取消”；改期的前面加“改期”。
            if (ev.kind === "note") {
              return (
                <div
                  key={`${ev.id}-${entryIdx}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeDayDetail();
                    openEdit(ev);
                  }}
                  title={ghost ? `${ev.title} · ${STRINGS[lang].rescheduledMarker}→${occ ? shortOriginalDate(occurrenceDateLabelLang(occ, lang), lang) : ""}` : [ev.title, occ?.time].filter(Boolean).join(" · ")}
                  className={`h-[16px] flex items-baseline gap-1 overflow-hidden rounded-md border border-dashed px-1.5 font-mono text-[11px] leading-[14px] cursor-pointer hover:opacity-80 ${ev.status === "cancelled" || ghost ? "border-[#c5c5ca] bg-[#dedee1] text-[#616168]" : "border-ink/30 bg-white/40 text-muted"}`}
                >
                  <span className="shrink-0">○</span>
                  {!ghost && occ?.time ? <span className={`shrink-0 text-[10px] ${ev.status === "cancelled" ? "opacity-90" : "opacity-70"}`}>{occ.time}</span> : null}
                  <span className={`truncate ${ev.status === "cancelled" || ghost ? "line-through" : ""}`}>{ev.title}</span>
                  {ghost && <span className="shrink-0 text-[10px]">{STRINGS[lang].rescheduledMarker}→{occ ? shortOriginalDate(occurrenceDateLabelLang(occ, lang), lang) : ""}</span>}
                </div>
              );
            }
            // 工作坊的 pill 第二行：时间 + 场馆（本场场馆优先，
            // 没有就活动级场馆）+ 城市；讲师不上 pill。
            // 展览的 pill 第二行：展期（有结束日期时）+ 时间 +
            // 场馆 + 城市——pill 只在展期开始日出现
            // （occurrenceMatchesEvent），第二行把整个展期
            // 写出来。
            const sub = occ
              ? ev.category === "Exhibition"
                ? [exhibitionRunLabel(occ, lang), occ.time, occ.venue ?? ev.venue, occ.city ?? ev.city].filter(Boolean).join(" · ")
                : ev.category === "Film"
                  ? [occ.time, occ.cinema, occ.hall, occ.city ?? ev.city].filter(Boolean).join(" · ")
                  : [occ.time, occ.venue ?? ev.venue, occ.city ?? ev.city].filter(Boolean).join(" · ")
              : "";
            // 影展 / 电影节：小签第一行写活动名（放映活动本身），
            // 电影名退到第二行最前面（时间 / 影院之前）；院线 /
            // 影迷仍是电影名作第一行。
            const isExhibitionOrFestival =
              ev.category === "Film" && (ev.subType === "exhibition" || ev.subType === "festival");
            const subWithFilm =
              isExhibitionOrFestival && occ?.film ? [occ.film, sub].filter(Boolean).join(" · ") : sub;
            // A premiere screening gets a small "首映" marker
            // on the second line — a 影迷活动 whose 活动形式
            // is 首映礼, a 院线电影 flagged as a premiere, or
            // a premiere film screening; a meet-and-greet
            // （影迷活动的 见面会） gets "见面会"; a group
            // viewing （观影团， 院线电影） gets "观影团" —
            // 首映和观影团可以同时出现。
            const isPremiereRow = occ?.isPremiere;
            const isMeetupRow = occ?.isMeetup;
            const isGroupViewingRow = occ?.isGroupViewing;
            const subParts = [
              ev.status === "cancelled" ? STRINGS[lang].cancelledMarker : "",
              ev.status === "rescheduled" ? STRINGS[lang].rescheduledMarker : "",
              ev.status === "rescheduled" && ev.rescheduledFrom?.trim()
                ? `${STRINGS[lang].originally} ${shortOriginalDate(ev.rescheduledFrom.trim(), lang)}`
                : "",
              isPremiereRow ? STRINGS[lang].premiereMarker : "",
              isMeetupRow ? STRINGS[lang].meetupMarker : "",
              isGroupViewingRow ? STRINGS[lang].groupViewingMarker : "",
              ev.kind === "yearly" ? STRINGS[lang].yearlyMarker : "",
              subWithFilm,
            ].filter(Boolean);
            // Pill background = the event's big category colour
            // (Film warm cream, Live sage, Performance lavender,
            // Sports blue, Other blush; a custom category uses
            // its stored bg) — so the month grid reads as
            // different colours per category, not per kind. The
            // kind still shows as text (the "每年" marker above).
            // No category in the list → undefined → the old kind
            // background (kindStyles) stays as fallback. Text is
            // ink on a category colour — pale enough everywhere.
            const catBg = categoryBg(ev.category, categoryList);
            // Single-line pill (16px): optional muted time +
            // title. Everything the old second line carried
            // (venue, film name, markers) now lives in the day
            // detail panel; the hover title keeps it one glance
            // away. Three pills fit the fixed 92px cell.
            const pillTitle = isExhibitionOrFestival ? ev.title : occ?.film || ev.title;
            const ghostLabel = ghost
              ? `${STRINGS[lang].rescheduledMarker}→${occ ? shortOriginalDate(occurrenceDateLabelLang(occ, lang), lang) : ""}`
              : "";
            const hoverText = [pillTitle, ghost ? ghostLabel : subParts.join(" · ") + attendanceSuffixLang(ev, lang)]
              .filter(Boolean)
              .join(" · ");
            return (
            <div
              key={`${ev.id}-${entryIdx}`}
              onClick={(e) => {
                e.stopPropagation();
                closeDayDetail();
                openEdit(ev);
              }}
              title={hoverText}
              className={`${ev.status === "cancelled" || ghost ? "bg-[#dedee1] text-[#616168]" : catBg ? "text-ink" : kindStyles[ev.kind]} h-[16px] flex items-baseline gap-1 overflow-hidden px-1.5 rounded-md font-mono text-[11px] leading-[14px] cursor-pointer hover:opacity-80 shadow-sm`}
              style={ev.status === "cancelled" || ghost ? { backgroundColor: "#dedee1" } : catBg ? { backgroundColor: catBg } : undefined}
            >
              {!ghost && occ?.time ? <span className="shrink-0 text-[10px] opacity-70">{occ.time}</span> : null}
              <span className={`truncate ${ev.status === "cancelled" || ghost ? "line-through" : ""}`}>{pillTitle}{specialOccurrenceStar(occ) && <span className="special-star">*</span>}</span>
              {ghost && <span className="shrink-0 text-[10px]">{ghostLabel}</span>}
            </div>
            );
          })}
        </div>
      </div>
    );
  })}
</div>
        {/* 月历便签条带：格子正下方一条固定高度（64px）的横带，
            两张便签并排一行（每年左、待定右，各占半条），
            不再浮在格子上挡字。条带永远渲染（全年/待定覆盖页
            打开时它在覆盖页底下，框高不变、页签不动）；便签
            内容只在本月页显示。哪张没内容哪张的半条就空着，
            不拉伸。名字最多三行（12px 字 / 15px 行高，
            3×15=45px 正好装满名字区，三行完整显示不裁切；
            每张最多 8 个名字，超过有“等 N 个”）。
            条带 pt 为 0，便签顶边直接贴着上方格子的底边；
            便签定高 56px，名字区仍为 45px 并垂直居中。便签
            下方的 8px 余量是下边留白的一部分，不藏在便签卡里。
            上下留白对齐（桌面）：上边留白 = 外框 pt 16px；
            下边留白 = 条带余量 8px + 外框 pb 8px = 16px。
            外框总高不变：16 + 56 + 27 + 552 + 64 + 8 = 723px。
            移动端：pt 12 = 余量 8 + pb 4。 */}
        <div className="h-[64px] flex items-start gap-2 px-2 pt-0 pb-0 bg-white">
          <div className="flex-1 min-w-0 flex">
            {activeTab === "month" && unpinnedAnnualThisMonth.length > 0 && (
              <div
                className="sticky-note flex-1 min-w-0 h-[56px] px-3 py-[5px] flex items-center overflow-hidden"
                style={{ "--note-bg": "#dddbe8" } as CSSProperties}
              >
                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0 max-h-[45px] overflow-hidden">
                  <span className="font-mono text-[10px] leading-[15px] uppercase tracking-[0.2em] text-muted whitespace-nowrap">
                    {yearlyNoteHeader(lang, month + 1)}
                  </span>
                  {unpinnedAnnualThisMonth.slice(0, 8).map((ev) => (
                    <span key={ev.id} className="flex items-baseline gap-x-1.5">
                      <span className="text-[12px] leading-[15px] text-muted" aria-hidden>
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => openEdit(ev)}
                        className={`font-script text-[12px] leading-[15px] hover:underline whitespace-nowrap max-w-[160px] truncate ${ev.status === "cancelled" ? "text-[#616168] line-through" : "text-ink"}`}
                        title={
                          lang === "zh"
                            ? `${ev.title} · 每年，没定 ${year} 年的具体日期，点开编辑`
                            : `${ev.title} · Yearly, no ${year} dates pinned yet — click to edit`
                        }
                      >
                        {ev.title}
                      </button>
                    </span>
                  ))}
                  {unpinnedAnnualThisMonth.length > 8 && (
                    <span className="flex items-baseline gap-x-1.5">
                      <span className="text-[12px] leading-[15px] text-muted" aria-hidden>
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => handleTabChange("year")}
                        className="font-mono text-[10px] leading-[15px] text-muted hover:text-ink whitespace-nowrap"
                      >
                        {andMore(lang, unpinnedAnnualThisMonth.length - 8)}
                      </button>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0 flex">
            {activeTab === "month" && pendingThisMonth.length > 0 && (
              <div
                className="sticky-note flex-1 min-w-0 h-[56px] px-3 py-[5px] flex items-center overflow-hidden"
                style={{ "--note-bg": "#e6cfd5" } as CSSProperties}
              >
                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0 max-h-[45px] overflow-hidden">
                  <span className="font-mono text-[10px] leading-[15px] uppercase tracking-[0.2em] text-muted whitespace-nowrap">
                    {pendingNoteHeader(lang, month + 1)}
                  </span>
                  {pendingThisMonth.slice(0, 8).map((ev) => (
                    <span key={ev.id} className="flex items-baseline gap-x-1.5">
                      <span className="text-[12px] leading-[15px] text-muted" aria-hidden>
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => openEdit(ev)}
                        className="font-script text-[12px] leading-[15px] hover:underline whitespace-nowrap max-w-[160px] truncate text-ink"
                        title={
                          lang === "zh"
                            ? `${ev.title} · 待定，大概 ${year} 年 ${month + 1} 月，点开编辑`
                            : `${ev.title} · Pending, roughly ${monthFull(lang, month)} ${year} — click to edit`
                        }
                      >
                        {ev.title}
                      </button>
                    </span>
                  ))}
                  {pendingThisMonth.length > 8 && (
                    <span className="flex items-baseline gap-x-1.5">
                      <span className="text-[12px] leading-[15px] text-muted" aria-hidden>
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => handleTabChange("pending")}
                        className="font-mono text-[10px] leading-[15px] text-muted hover:text-ink whitespace-nowrap"
                      >
                        {andMore(lang, pendingThisMonth.length - 8)}
                      </button>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
        <FolderTabs
          active={activeTab}
          onChange={handleTabChange}
          events={events}
          year={year}
          month={month}
          onSelectMonth={handleSelectMonth}
          onEditEvent={handleEditFromTabs}
          onPrevYear={prevYear}
          onNextYear={nextYear}
          onGoToToday={goToToday}
        />
      </div>
      </div>
      <div className="relative w-[48px] sm:w-[52px] shrink-0">
        <FolderTabRail active={activeTab} onChange={handleTabChange} pendingCount={pendingCount} />
      </div>
      </div>

      {/* ── 当天详情：点日期数字 / “+N” 选中那天后出现。
          宽屏（外框右边缘到场馆册字之间放得下 ≥110px 时，
          约 ≥1440px 视口）：小面板贴在右侧空白处，左边缘在
          外框右边缘 +22px（卡片 pr 16 + 间隔 6），宽度取
          空白减 40px（场馆册字占最右 34px + 6px 间隔），
          上限 220px——1440px 时宽 122px，1600px 时 202px。
          面板 fixed 定位，绝不挤压日历、不移布局；× 或 Esc
          关闭，点另一天直接换内容。
          窄屏放不下时：锚定格子的弹出层（<640px 居中
          sheet），点外部 / Esc / × 关闭。 ── */}
      {dayDetail && activeTab === "month" && !editing && (() => {
        const day = dayDetail.day;
        const list = sortedDayEntries(day);
        const weekday = new Date(year, month, day).getDay();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const panelLeft = dayDetail.frameRect.right + 22;
        const panelWidth = Math.min(220, vw - 40 - panelLeft);
        const usePanel = panelWidth >= 110;
        const detailBody = (
          <>
            <div className="flex items-start justify-between gap-2 px-3 pt-3 pb-2">
              <div className="min-w-0">
                <div className="font-script text-[17px] leading-tight text-ink">
                  {lang === "zh" ? `${month + 1}月${day}日` : `${monthFull(lang, month)} ${day}`}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-[0.15em] text-muted mt-0.5">
                  {weekdayFull(lang, weekday)}
                </div>
              </div>
              <button
                type="button"
                aria-label={STRINGS[lang].closeDayDetail}
                onClick={closeDayDetail}
                className="shrink-0 w-7 h-7 flex items-center justify-center rounded-full text-muted hover:bg-[#f1f1f2] hover:text-ink"
              >
                ×
              </button>
            </div>
            <div className="px-3 pb-2 overflow-y-auto overscroll-contain" style={{ maxHeight: usePanel ? 340 : 300 }}>
              {list.length === 0 ? (
                <p className="text-[12px] text-muted py-1">{STRINGS[lang].dayNoEvents}</p>
              ) : (
                list.map(({ ev, occ, ghost }, entryIdx) => {
                  const isExhibitionOrFestival =
                    ev.category === "Film" && (ev.subType === "exhibition" || ev.subType === "festival");
                  const title = isExhibitionOrFestival ? ev.title : occ?.film || ev.title;
                  const parts = dayDetailParts(ev, day, occ, ghost);
                  const catBg = categoryBg(ev.category, categoryList);
                  return (
                    <button
                      key={`${ev.id}-${entryIdx}`}
                      type="button"
                      onClick={() => {
                        closeDayDetail();
                        openEdit(ev);
                      }}
                      className="w-full text-left flex gap-2 py-1.5 border-t border-dotted border-ink/10 first:border-t-0 hover:bg-[#faf7f1] rounded-sm px-1 -mx-1"
                    >
                      {ev.kind === "note" ? (
                        <span className="mt-[5px] shrink-0 w-2 h-2 rounded-full border border-ink/40" aria-hidden />
                      ) : (
                        <span
                          className={`mt-[5px] shrink-0 w-2 h-2 rounded-full ${catBg ? "" : kindStyles[ev.kind]}`}
                          style={ev.status === "cancelled" ? { backgroundColor: "#c5c5ca" } : catBg ? { backgroundColor: catBg } : undefined}
                          aria-hidden
                        />
                      )}
                      <span className="min-w-0">
                        <span className={`block text-[12.5px] leading-snug text-ink break-words ${ev.status === "cancelled" || ghost ? "line-through text-[#616168]" : ""}`}>
                          {!ghost && occ?.time ? <span className="font-mono text-[11px] text-muted mr-1">{occ.time}</span> : null}
                          {title}
                          {specialOccurrenceStar(occ) && <span className="special-star" aria-label={STRINGS[lang].specialMarkHint}>*</span>}
                        </span>
                        {parts.length > 0 && (
                          <span className="block text-[10.5px] leading-snug text-muted break-words mt-0.5">
                            {parts.join(" · ")}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <div className="px-3 pb-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  closeDayDetail();
                  openNew(day);
                }}
                className="font-mono text-[11px] uppercase tracking-wider text-ink bg-[#f1f1f2] hover:bg-white rounded-full px-3 py-1.5 shadow-soft"
              >
                {STRINGS[lang].newActivity}
              </button>
            </div>
          </>
        );
        if (usePanel) {
          return (
            <div
              className="fixed z-30 bg-white rounded-2xl shadow-card overflow-hidden"
              style={{
                left: panelLeft,
                top: dayDetail.frameRect.top,
                width: panelWidth,
                maxHeight: Math.min(420, vh - dayDetail.frameRect.top - 12),
              }}
              role="dialog"
              aria-label={STRINGS[lang].viewAllDayEvents}
            >
              {detailBody}
            </div>
          );
        }
        const popW = Math.min(300, vw - 24);
        const popStyle: CSSProperties =
          vw < 640
            ? { left: 12, right: 12, top: "50%", transform: "translateY(-50%)" }
            : {
                width: popW,
                left: Math.min(Math.max(dayDetail.cellRect.left, 12), vw - popW - 12),
                top:
                  dayDetail.cellRect.bottom + 6 + 360 > vh - 12
                    ? Math.max(12, dayDetail.cellRect.top - 366)
                    : dayDetail.cellRect.bottom + 6,
              };
        return (
          <>
            <div className="fixed inset-0 z-30" onClick={closeDayDetail} aria-hidden />
            <div
              className="fixed z-30 bg-white rounded-2xl shadow-card overflow-hidden"
              style={popStyle}
              role="dialog"
              aria-label={STRINGS[lang].viewAllDayEvents}
            >
              {detailBody}
            </div>
          </>
        );
      })()}

      {editing && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:absolute sm:inset-0 sm:items-center sm:rounded-2xl">
          {/* 吊牌表单：一张纯色米色吊牌（tag-form，见
              index.css），顶部一个小圆孔 + 点线，宽度
              600px。关闭在右上角，已参加开关在标题行右
              边。 */}
          <div className="tag-form relative rounded-t-[4px] sm:rounded-[4px] px-5 pb-5 pt-3 sm:px-7 sm:pb-6 w-full sm:w-[600px] max-w-2xl max-h-[88vh] sm:max-h-[90%] overflow-y-auto">
            <div className="relative h-[30px]">
              <span className="tag-hole" aria-hidden />
              {/* 关闭：和底部“取消”一样，不保存直接关。 */}
              <button
                type="button"
                aria-label={STRINGS[lang].cancelBtn}
                onClick={() => setEditing(null)}
                className="absolute right-0 top-0 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-muted hover:bg-white/60 hover:text-ink"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
                  <path d="M1 1 L11 11 M11 1 L1 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <div className="tag-perf" aria-hidden />
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="tag-section-label min-w-0 truncate flex items-center gap-2">
                {form.intent && (
                  <span className={form.intent === "annual" ? "intent-chip intent-chip-annual" : "intent-chip intent-chip-pending"}>
                    {form.intent === "annual" ? STRINGS[lang].annualActivityLabel : STRINGS[lang].pendingActivityLabel}
                    <span className="intent-chip-en">{form.intent === "annual" ? "ANNUAL" : "PENDING"}</span>
                  </span>
                )}
                <span className="truncate">
                {editing.id ? STRINGS[lang].editEvent : STRINGS[lang].newEvent}
                {(form.kind === "once" || form.kind === "note") && form.occurrences[0]?.day != null && form.occurrences[0]?.month != null
                  ? ` · ${occurrenceDateLabelLang(form.occurrences[0], lang)}`
                  : ""}
                </span>
              </p>
              {/* 已参加开关（非年度活动）:放在标题行最右边，
                  表单打开就看得见，不用展开任何一步。点一下
                  翻转 form.attended 并立刻保存（取消也不丢）；
                  年度活动按年份记，这里不显示；已取消的活动
                  也不显示（取消了就不能再打勾）。 */}
              {editing.id && form.kind !== "yearly" && form.status !== "cancelled" && (
                <button
                  type="button"
                  aria-pressed={form.attended}
                  aria-label={STRINGS[lang].attendedLabel}
                  onClick={toggleAttendedInForm}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-wider ${form.attended ? "border-[#b3402f]/40 bg-white/70 text-ink" : "border-ink/20 bg-white/60 text-muted"} hover:text-ink`}
                >
                  <span className={`flex h-[14px] w-[14px] items-center justify-center rounded-full border text-[9px] leading-none ${form.attended ? "border-[#b3402f] bg-[#b3402f] text-white" : "border-ink/40 bg-white text-transparent"}`}>✓</span>
                  {STRINGS[lang].attendedLabel}
                </button>
              )}
            </div>
            {/* ── 吊牌编辑：活动写在一张纯色米色吊牌上，
                分成标题 / 类型 / 时间 / 影片 / 具体信息 /
                记录几块，块与块之间用点线分开。每块平时
                是规格行（等宽字段名 + 值），块头右边有一
                颗清楚的「编辑」药丸（块头和值也可以点）；
                点开变成可编辑的字段，点“保存”变回文字
                （只提交进表单，底部保存才真正存活动），点
                “取消”还原成打开那一刻的样子。一次只编辑
                一块；编辑中点另一块，先提交这一块的改动
                再打开新的，不丢数据。新建时标题先打开编
                辑，保存后打开类型，选完种类自动打开时
                间；类型没选完前时间 / 具体信息不出现，影
                片只有电影节有；记录只在编辑已有活动时出
                现，只读。── */}
            {editingSection === null && errEl}

            {/* 标题块：名字平时是 Playfair 斜体的纯文字，点开才变成
                输入框（约 420px，不用一直看着一个能改的框）；保存
                变回文字，取消还原。名字边输边存进表单，提交不会丢。 */}
            <div className="form-section form-section-first">
              {editingSection === "title" ? (
                <div>
                  {sectionHead("title")}
                  {form.category === "Film" && (form.subType === "theatrical" || form.subType === "fan") ? (
                    <FilmSearch
                      autoFocus
                      value={form.title}
                      onChange={(v) => setForm({ ...form, title: v })}
                      onPick={pickTitleFilm}
                      placeholder={STRINGS[lang].eventNamePh}
                      className="mt-2 w-full max-w-[420px]"
                      inputClassName="w-full font-script text-[22px] outline-none px-3 py-2.5 placeholder:text-muted"
                    />
                  ) : (
                    <input
                      autoFocus
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      placeholder={STRINGS[lang].eventNamePh}
                      className="mt-2 w-full max-w-[420px] font-script text-[22px] outline-none px-3 py-2.5 placeholder:text-muted"
                    />
                  )}
                  {errEl}
                  {sectionButtons("title")}
                </div>
              ) : (
                sectionDisplay(
                  "title",
                  form.title.trim() ? (
                    <span className="block py-1 font-script text-[30px] sm:text-[32px] leading-snug text-ink">{form.title}</span>
                  ) : (
                    <span className="block py-1.5 text-sm text-muted">{STRINGS[lang].sectionTitleEmpty}</span>
                  )
                )
              )}
            </div>

            {/* 类型块：大类 + 小类 + 种类合在一块里选。大类从共享的
                分类列表来（左边栏改了这里立刻跟着变），不是写死的
                5 个大类 — 内置大类在前（固定顺序），用户自己加的
                分类在后；末尾的 "＋ 新分类" 可以直接在表单里建一个，
                建完立刻选中。小类 / 种类按大类定死：Film 是院线电影 /
                影迷活动 / 影展 / 电影节四选一（没有首映礼那一项 —
                首映礼是影迷活动里的活动形式），小类定死种类；表演是
                音乐剧 / 话剧二选一，选完小类再选巡演 / 单次；Live
                没有小类，直接选巡演 / 单次；体育 / 其他 / 自定义直接
                选一次 / 每年 / 多场。选完种类自动打开时间块。
                小类圆片和种类圆片之间有一条带标签的细点线分隔
                （小类 · SUBTYPE / 种类 · KIND），免得种类看起来像
                更多小类；Film 没有种类组（小类定死种类），只有
                小类分隔。 */}
            {showTypeSection && (
            <div className="form-section">
              {editingSection === "type" ? (
                <div>
                  {sectionHead("type")}
                  <div className="mt-2">
                  <div className="flex flex-wrap gap-1.5">
                    {orderedCategories(categoryList).map((item) => {
                      const primary = categoryChipPrimary(item, lang);
                      const secondary = categoryChipSecondary(item, lang);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            // 换大类就清空小类和种类：小类是跟着
                            // 大类走的，绝不能留一个别的大类的小
                            // 类在那儿（原来的日期不丢）。选完大类，
                            // 小类 / 种类的小圆片就出现在下面。
                            // 意图锁定：全年换大类 kind 仍 yearly，
                            // 待定仍无日期 kind，不被大类重置。
                            setForm({ ...form, category: item.label, kind: intentKind(), subType: undefined });
                            if (form.intent && !categoryNeedsSubType(item.label) && item.label !== "Exhibition") openSection("time");
                          }}
                          className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.category === item.label ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                        >
                          {primary}{" "}
                          {secondary && (
                            <span className="font-mono text-[10px] opacity-60 uppercase">{secondary}</span>
                          )}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewCat(!showNewCat);
                        setNewCatError("");
                      }}
                      className="text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border border-dashed border-ink/30 bg-transparent text-muted hover:text-ink hover:border-ink/50"
                    >
                      {STRINGS[lang].newCategory}
                    </button>
                  </div>
                  {showNewCat && (
                    <div className="flex items-center gap-1.5 mt-2">
                      <input
                        value={newCatName}
                        onChange={(e) => setNewCatName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") addCategoryFromForm();
                        }}
                        placeholder={STRINGS[lang].newCategoryNamePh}
                        className="flex-1 min-w-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                      />
                      <input
                        value={newCatEn}
                        onChange={(e) => setNewCatEn(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") addCategoryFromForm();
                        }}
                        placeholder={STRINGS[lang].newCategoryEnPh}
                        className="w-[130px] shrink-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={addCategoryFromForm}
                        className="text-xs px-3 py-2 min-h-[36px] rounded-full bg-ink text-white shrink-0"
                      >
                        {STRINGS[lang].add}
                      </button>
                    </div>
                  )}
                  {newCatError && <p className="text-xs text-red-500 mt-2">{newCatError}</p>}
                  <p className="text-[11px] text-muted mt-2 leading-relaxed">
                    {STRINGS[lang].typeHintPrefix}{orderedCategories(categoryList).map((c) => categoryChipPrimary(c, lang)).join(" / ")}{STRINGS[lang].typeHintSuffix}
                  </p>
                    {form.category && (
                      <div className="mt-3">
                      {form.category === "Film" ? (
                        <>
                          {typeGroupHead(STRINGS[lang].subTypeLabel, "SUBTYPE")}
                        <div className="flex flex-wrap gap-1.5">
                          {FILM_SUB_TYPE_OPTIONS.map((opt) => {
                            const chip = subTypeChip(opt.subType, lang);
                            return (
                            <button
                              key={opt.subType}
                              type="button"
                              onClick={() => { setForm({ ...form, subType: opt.subType, kind: intentKind(opt.kind) }); openSection("time"); }}
                              className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.subType === opt.subType ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                            >
                              {chip.primary}{" "}
                              <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                            </button>
                            );
                          })}
                          {/* 第 5 个：普通事件 — 电影上映日这种不属于
                              哪个小类的日子：不设小类，只记个日期
                              （+ 可选的时间），没有城市 / 场馆 /
                              票价。 */}
                          {!form.intent && (() => {
                            const chip = kindChip("note", form.category, lang);
                            return (
                              <button
                                key="note"
                                type="button"
                                onClick={() => { setForm({ ...form, subType: undefined, kind: "note" }); openSection("time"); }}
                                className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.kind === "note" ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                              >
                                {chip.primary}{" "}
                                <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                              </button>
                            );
                          })()}
                        </div>
                        </>
                      ) : form.category === "Performance" ? (
                        <>
                          {typeGroupHead(STRINGS[lang].subTypeLabel, "SUBTYPE")}
                          <div className="flex flex-wrap gap-1.5">
                            {PERFORMANCE_SUB_TYPE_OPTIONS.map((s) => {
                              const chip = subTypeChip(s, lang);
                              return (
                              <button
                                key={s}
                                type="button"
                                onClick={() => { setForm({ ...form, subType: s, kind: form.intent ? intentKind() : form.kind }); if (form.intent) openSection("time"); }}
                                className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.subType === s ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                              >
                                {chip.primary}{" "}
                                <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                              </button>
                              );
                            })}
                          </div>
                          {form.subType && !form.intent && (
                            <>
                            {typeGroupHead(STRINGS[lang].kindLabel, "KIND")}
                            <div className="flex flex-wrap gap-1.5">
                              {KIND_OPTIONS_BY_CATEGORY.Performance.map((k) => {
                                const chip = kindChip(k, form.category, lang);
                                return (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() => { setForm({ ...form, kind: k }); openSection("time"); }}
                                  className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.kind === k ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                                >
                                  {chip.primary}{" "}
                                  <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                                </button>
                                );
                              })}
                            </div>
                            </>
                          )}
                        </>
                      ) : form.category === "Workshop" ? (
                        <>
                          {/* 工作坊按领域分小类：电影（含电影节
                              大师课）/ 表演 / 手工 / 读书 / 摄影 /
                              写作 / 绘画 / 音乐 / 其他。选完小类
                              再选单次 / 系列 / 普通事件。 */}
                          {typeGroupHead(STRINGS[lang].subTypeLabel, "SUBTYPE")}
                          <div className="flex flex-wrap gap-1.5">
                            {WORKSHOP_SUB_TYPE_OPTIONS.map((s) => {
                              const chip = subTypeChip(s, lang);
                              return (
                              <button
                                key={s}
                                type="button"
                                onClick={() => { setForm({ ...form, subType: s, kind: form.intent ? intentKind() : form.kind }); if (form.intent) openSection("time"); }}
                                className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.subType === s ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                              >
                                {chip.primary}{" "}
                                <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                              </button>
                              );
                            })}
                          </div>
                          {form.subType && !form.intent && (
                            <>
                            {typeGroupHead(STRINGS[lang].kindLabel, "KIND")}
                            <div className="flex flex-wrap gap-1.5">
                              {KIND_OPTIONS_BY_CATEGORY.Workshop.map((k) => {
                                const chip = kindChip(k, form.category, lang);
                                return (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() => { setForm({ ...form, kind: k }); openSection("time"); }}
                                  className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.kind === k ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                                >
                                  {chip.primary}{" "}
                                  <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                                </button>
                                );
                              })}
                            </div>
                            </>
                          )}
                        </>
                      ) : form.category === "Exhibition" ? (
                        <>
                          {/* 展览按味道分小类：艺术展 / 漫展 /
                              同人展 / 车展 / 摄影展 / 设计展 /
                              书展 / 文具手帐展 / 科技展 /
                              文物展 / 其他。
                              小类可不选（点已选的圆片取消），
                              种类（单次 / 每年 / 多次 /
                              普通事件）照常选。 */}
                          {typeGroupHead(STRINGS[lang].subTypeLabel, "SUBTYPE")}
                          <div className="flex flex-wrap gap-1.5">
                            {EXHIBITION_SUB_TYPE_OPTIONS.map((s) => {
                              const chip = subTypeChip(s, lang);
                              return (
                              <button
                                key={s}
                                type="button"
                                onClick={() => { setForm({ ...form, subType: form.subType === s ? undefined : s, kind: form.intent ? intentKind() : form.kind }); if (form.intent) openSection("time"); }}
                                className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.subType === s ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                              >
                                {chip.primary}{" "}
                                <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                              </button>
                              );
                            })}
                          </div>
                          {!form.intent && (<>
                          {typeGroupHead(STRINGS[lang].kindLabel, "KIND")}
                          <div className="flex flex-wrap gap-1.5">
                            {KIND_OPTIONS_BY_CATEGORY.Exhibition.map((k) => {
                              const chip = kindChip(k, form.category, lang);
                              return (
                              <button
                                key={k}
                                type="button"
                                onClick={() => { setForm({ ...form, kind: k }); openSection("time"); }}
                                className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.kind === k ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                              >
                                {chip.primary}{" "}
                                <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                              </button>
                              );
                            })}
                          </div>
                          </>)}
                        </>
                      ) : !form.intent ? (
                        <>
                          {typeGroupHead(STRINGS[lang].kindLabel, "KIND")}
                        <div className="flex flex-wrap gap-1.5">
                          {kindOptionsFor(form.category).map((k) => {
                            const chip = kindChip(k, form.category, lang);
                            return (
                            <button
                              key={k}
                              type="button"
                              onClick={() => { setForm({ ...form, kind: k }); openSection("time"); }}
                              className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.kind === k ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                            >
                              {chip.primary}{" "}
                              <span className="font-mono text-[10px] opacity-60 uppercase">{chip.secondary}</span>
                            </button>
                            );
                          })}
                        </div>
                        </>
                      ) : null}
                      {/* 意图锁定说明：种类已由入口定死，不再选。 */}
                      {form.intent && form.category && (
                        <p className="text-[11px] text-muted mt-2.5 leading-relaxed">
                          {form.intent === "annual" ? STRINGS[lang].annualIntentHint : STRINGS[lang].pendingIntentHint}
                        </p>
                      )}
                      </div>
                    )}
                    {errEl}
                  </div>
                  {sectionButtons("type")}
                </div>
              ) : (
                sectionDisplay("type", fieldRows(typeRows(), STRINGS[lang].sectionTypeEmpty))
              )}
            </div>
            )}

            {/* 时间块：只有一个“时间”区，按种类变。新建活动
                选完种类才出现（阶段三）。 */}
            {showTimeSection && (
              <div className="form-section">
                {editingSection === "time" ? (
                  <div>
                    {sectionHead("time")}
                    {form.intent === "pending" && (
                      <div className="py-2">
                        {/* 待定形态：大概时间为主，没有具体日期行。 */}
                        <div className="pending-rough-row flex items-center gap-1.5 mt-2">
                          <span className="occ-row-label pending-rough-label">{STRINGS[lang].roughTimeMainLabel}：</span>
                          <input
                            value={form.roughTime}
                            onChange={(e) => setForm({ ...form, roughTime: e.target.value })}
                            placeholder={STRINGS[lang].roughTimeMainPh}
                            className="flex-1 min-w-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                          />
                        </div>
                        <p className="text-[11px] text-muted mt-1.5 leading-relaxed">
                          {STRINGS[lang].pendingNoDateState} · {STRINGS[lang].pendingPlaceHint}
                        </p>
                        <div className="flex items-center gap-1.5 mt-2 flex-wrap occ-place-row occ-place-row-venue">
                          <span className="occ-row-label">{STRINGS[lang].placeLabel}：</span>
                          <input
                            value={form.city}
                            onChange={(e) => setForm({ ...form, city: e.target.value })}
                            placeholder={STRINGS[lang].cityPh}
                            className="flex-1 min-w-[64px] outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                          />
                          {form.category === "Film" ? (
                            <VenueSearch
                              value={form.occurrences[0]?.cinema ?? ""}
                              onChange={(v) => updateOccurrence(0, { cinema: v || undefined })}
                              onPick={(option) => {
                                updateOccurrence(0, { cinema: option.name, city: option.city || undefined });
                                if (option.city && !form.city.trim()) setForm({ ...form, city: option.city });
                              }}
                              options={venueSearch.cinema}
                              city={form.city}
                              kind="cinema"
                              placeholder={form.subType === "fan" ? STRINGS[lang].venueSearchCinemaOrVenuePh : STRINGS[lang].venueSearchCinemaPh}
                              className="flex-1 min-w-[100px]"
                              inputClassName="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                              onDeleteLibrary={deleteVenueSearchLibrary}
                              onSaveOnline={saveOnlineVenueToLibrary}
                            />
                          ) : (
                            <VenueSearch
                              value={form.venue}
                              onChange={(v) => setForm({ ...form, venue: v })}
                              onPick={pickEventVenue}
                              options={venueOptionsFor(form.category, form.subType)}
                              city={form.city}
                              kind="venue"
                              placeholder={STRINGS[lang].venueSearchVenuePh}
                              className="flex-1 min-w-[100px]"
                              inputClassName="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                              onDeleteLibrary={deleteVenueSearchLibrary}
                              onSaveOnline={saveOnlineVenueToLibrary}
                            />
                          )}
                        </div>
                        {editing.id && (
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, intent: "" })}
                            className="mt-2.5 text-xs text-ink underline underline-offset-4 decoration-ink/40"
                          >
                            {STRINGS[lang].setDateNow}
                          </button>
                        )}
                        {errEl}
                      </div>
                    )}
                    {form.intent !== "pending" && form.kind === "once" && (
                      <div className="py-2">
                    {filmOnceForm ? (
                      <>
                    {/* v15 顺序（用户定）：先共用日期 + 地点
                        （城市 + 电影院，只填一次）→ 再选几部
                        电影 → 每部一行（片名 / 时刻 / 导演 /
                        影厅，影厅各填）。 */}
                    <div className="flex items-center gap-1.5 mt-2 flex-wrap occ-date-row occ-shared-date-row">
                      <span className="occ-row-label">{STRINGS[lang].timeRowLabel}：</span>
                      <input
                        type="number" min={1} max={31}
                        value={form.occurrences[0]?.day ?? ""}
                        onChange={(e) => updateSharedFilmField({
                          day: e.target.value ? Number(e.target.value) : undefined,
                          month: form.occurrences[0]?.month ?? month + 1,
                          year: form.occurrences[0]?.year ?? year,
                        })}
                        placeholder={STRINGS[lang].dayPh}
                        className="w-14 outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      />
                      <select
                        value={form.occurrences[0]?.month ?? month + 1}
                        onChange={(e) => updateSharedFilmField({ month: Number(e.target.value), year: form.occurrences[0]?.year ?? year })}
                        className="outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      >
                        {monthNames.map((n, i) => (
                          <option key={n} value={i + 1}>{monthShort(lang, i)}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={form.occurrences[0]?.year ?? year}
                        onChange={(e) => {
                          const v = e.target.value ? Number(e.target.value) : undefined;
                          updateSharedFilmField(v != null ? { year: v, month: form.occurrences[0]?.month ?? month + 1 } : { year: undefined });
                        }}
                        placeholder={STRINGS[lang].yearPh}
                        className="w-20 outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      />
                      {form.occurrences[0]?.day != null && (
                        <button type="button" onClick={() => updateSharedFilmField({ day: undefined })} className="text-muted px-1 shrink-0">×</button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-2 flex-wrap occ-place-row occ-shared-place-row">
                      <span className="occ-row-label">{STRINGS[lang].placeLabel}：</span>
                      <input
                        value={form.occurrences[0]?.city ?? ""}
                        onChange={(e) => updateSharedFilmField({ city: e.target.value || undefined })}
                        placeholder={STRINGS[lang].cityPh}
                        className="flex-1 min-w-[64px] outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                      />
                      <VenueSearch
                        value={form.occurrences[0]?.cinema ?? ""}
                        onChange={(v) => updateSharedFilmField({ cinema: v || undefined })}
                        onPick={pickOnceCinema}
                        options={venueSearch.cinema}
                        city={form.occurrences[0]?.city ?? form.city}
                        kind="cinema"
                        placeholder={form.subType === "fan" ? STRINGS[lang].venueSearchCinemaOrVenuePh : STRINGS[lang].venueSearchCinemaPh}
                        className="flex-1 min-w-[100px]"
                        inputClassName="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                        onDeleteLibrary={deleteVenueSearchLibrary}
                        onSaveOnline={saveOnlineVenueToLibrary}
                      />
                    </div>
                    {/* 几部电影（v16 自己写数量）：写几部出现
                        几行，上限 12；减行已填内容先确认。 */}
                    <div className="film-count-row flex items-center gap-1.5 mt-2.5">
                      <span className="occ-row-label film-count-label">{STRINGS[lang].filmCountLabel}：</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={12}
                        value={filmCountText ?? Math.max(1, form.occurrences.length)}
                        onChange={(e) => {
                          const text = e.target.value;
                          setFilmCountText(text);
                          const n = Number(text);
                          if (Number.isInteger(n) && n >= 1 && n <= 12 && n !== Math.max(1, form.occurrences.length)) {
                            setFilmCount(n);
                          }
                        }}
                        onBlur={() => setFilmCountText(null)}
                        aria-label={STRINGS[lang].filmCountLabel}
                        className="film-count-input outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5 text-center"
                      />
                      <span className="text-[13px] text-muted">{STRINGS[lang].filmCountUnit}</span>
                      <span className="ml-auto text-[11px] text-muted">{STRINGS[lang].specialMarkHint}</span>
                    </div>
                    {/* 每部一行紧凑小字：序号 + 片名 + 时刻 +
                        导演 + 影厅；规格 / 票价 / 开关在次行。 */}
                    <div className="mt-1.5 space-y-1.5">
                      {Array.from({ length: Math.max(1, form.occurrences.length) }, (_, i) => {
                        const o = form.occurrences[i] ?? {};
                        return (
                          <div key={i} className="film-compact-block">
                            <div className="film-compact-row flex items-center gap-1.5">
                              <span className="film-compact-num">{i + 1}</span>
                              <FilmSearch
                                value={o.film ?? ""}
                                onChange={(v) => updateOccurrence(i, { film: v || undefined })}
                                onPick={(result) => pickSavedFilm(i, result)}
                                placeholder={i === 0 ? STRINGS[lang].firstFilmPhShort : STRINGS[lang].filmNamePh}
                                className="film-compact-name flex-1 min-w-0"
                                inputClassName="w-full outline-none bg-white/70 rounded-md placeholder:text-muted focus:bg-white"
                              />
                              <input
                                value={o.time ?? ""}
                                onChange={(e) => updateOccurrence(i, { time: e.target.value || undefined })}
                                placeholder={STRINGS[lang].timePh}
                                className="film-compact-time outline-none bg-white/70 rounded-md placeholder:text-muted focus:bg-white"
                              />
                              <input
                                value={o.director ?? ""}
                                onChange={(e) => updateOccurrence(i, { director: e.target.value || undefined })}
                                placeholder={STRINGS[lang].directorLabel}
                                className="film-compact-director outline-none bg-white/70 rounded-md placeholder:text-muted focus:bg-white"
                              />
                              <input
                                value={o.hall ?? ""}
                                onChange={(e) => updateOccurrence(i, { hall: e.target.value || undefined })}
                                placeholder={STRINGS[lang].hallShortPh}
                                className="film-compact-hall outline-none bg-white/70 rounded-md placeholder:text-muted focus:bg-white"
                              />
                            </div>
                            <div className="film-compact-sub flex items-center gap-1.5 flex-wrap">
                              <input
                                value={o.format ?? ""}
                                onChange={(e) => updateOccurrence(i, { format: e.target.value || undefined })}
                                placeholder={STRINGS[lang].formatPh}
                                className="film-compact-format outline-none bg-white/70 rounded-md placeholder:text-muted focus:bg-white"
                              />
                              <input
                                value={o.price ?? ""}
                                onChange={(e) => updateOccurrence(i, { price: e.target.value || undefined })}
                                placeholder={STRINGS[lang].priceLabel}
                                className="film-compact-price outline-none bg-white/70 rounded-md placeholder:text-muted focus:bg-white"
                              />
                              {/* 特殊活动小标记（v16）：*首映 / *见面 /
                                  *观影团 小字开关，不堆大 pill。 */}
                              {form.subType === "fan" ? (
                                <>
                                  <button type="button" aria-pressed={!!o.isPremiere} onClick={() => o.isPremiere ? updateOccurrence(i, { isPremiere: undefined, cast: undefined }) : updateOccurrence(i, { isPremiere: true, isMeetup: undefined })} className={`special-mark-toggle shrink-0 ${o.isPremiere ? "special-mark-on" : ""}`}>*{STRINGS[lang].premiereShort}</button>
                                  <button type="button" aria-pressed={!!o.isMeetup} onClick={() => o.isMeetup ? updateOccurrence(i, { isMeetup: undefined, cast: undefined }) : updateOccurrence(i, { isMeetup: true, isPremiere: undefined })} className={`special-mark-toggle shrink-0 ${o.isMeetup ? "special-mark-on" : ""}`}>*{STRINGS[lang].meetupShort}</button>
                                </>
                              ) : (
                                <>
                                  <button type="button" aria-pressed={!!o.isPremiere} onClick={() => o.isPremiere ? updateOccurrence(i, { isPremiere: undefined, cast: undefined }) : updateOccurrence(i, { isPremiere: true })} className={`special-mark-toggle shrink-0 ${o.isPremiere ? "special-mark-on" : ""}`}>*{STRINGS[lang].premiereShort}</button>
                                  <button type="button" aria-pressed={!!o.isGroupViewing} onClick={() => o.isGroupViewing ? updateOccurrence(i, { isGroupViewing: undefined, organizer: undefined }) : updateOccurrence(i, { isGroupViewing: true })} className={`special-mark-toggle shrink-0 ${o.isGroupViewing ? "special-mark-on" : ""}`}>*{STRINGS[lang].groupViewingShort}</button>
                                </>
                              )}
                            </div>
                            {(o.isPremiere || o.isMeetup) && (
                              <input value={o.cast ?? ""} onChange={(e) => updateOccurrence(i, { cast: e.target.value || undefined })} placeholder={STRINGS[lang].castPh} className="film-compact-extra w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
                            )}
                            {o.isGroupViewing && (
                              <input value={o.organizer ?? ""} onChange={(e) => updateOccurrence(i, { organizer: e.target.value || undefined })} placeholder={STRINGS[lang].organizerPh} className="film-compact-extra w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                      </>
                    ) : (
                      <>
                    {/* 点日历某天进来时，这行已经预填了点的那天，
                        照样能改 — 没有“藏起 Date”这种特例了。 */}
                    <div className="flex items-center gap-1.5 mt-2 flex-wrap occ-date-row">
                      <span className="occ-row-label">{STRINGS[lang].timeRowLabel}：</span>
                      <input
                        type="number" min={1} max={31}
                        value={form.occurrences[0]?.day ?? ""}
                        onChange={(e) => updateOccurrence(0, {
                          day: e.target.value ? Number(e.target.value) : undefined,
                          month: form.occurrences[0]?.month ?? month + 1,
                          year: form.occurrences[0]?.year ?? year,
                        })}
                        placeholder={STRINGS[lang].dayPh}
                        className="w-14 outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      />
                      <select
                        value={form.occurrences[0]?.month ?? month + 1}
                        onChange={(e) => updateOccurrence(0, { month: Number(e.target.value), year: form.occurrences[0]?.year ?? year })}
                        className="outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      >
                        {monthNames.map((n, i) => (
                          <option key={n} value={i + 1}>{monthShort(lang, i)}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={form.occurrences[0]?.year ?? year}
                        onChange={(e) => {
                          const v = e.target.value ? Number(e.target.value) : undefined;
                          updateOccurrence(0, v != null ? { year: v, month: form.occurrences[0]?.month ?? month + 1 } : { year: undefined });
                        }}
                        placeholder={STRINGS[lang].yearPh}
                        className="w-20 outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      />
                      <input
                        value={form.occurrences[0]?.time ?? ""}
                        onChange={(e) => updateOccurrence(0, { time: e.target.value || undefined })}
                        placeholder="19:00"
                        className="flex-1 min-w-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                      />
                      {form.occurrences.length > 0 && (
                        <button onClick={() => removeOccurrence(0)} className="text-muted px-1 shrink-0">×</button>
                      )}
                    </div>
                    {form.category === "Exhibition" && (
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap occ-date-row occ-end-row">
                        <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted shrink-0">{STRINGS[lang].endDateLabel}</span>
                        <input
                          type="number" min={1} max={31}
                          value={form.occurrences[0]?.endDay ?? ""}
                          onChange={(e) => {
                            const v = e.target.value ? Number(e.target.value) : undefined;
                            updateOccurrence(0, {
                              endDay: v,
                              endMonth: v != null ? (form.occurrences[0]?.endMonth ?? form.occurrences[0]?.month ?? month + 1) : undefined,
                            });
                          }}
                          placeholder={STRINGS[lang].dayPh}
                          className="w-14 outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                        />
                        <select
                          value={form.occurrences[0]?.endMonth ?? form.occurrences[0]?.month ?? month + 1}
                          onChange={(e) => updateOccurrence(0, { endMonth: Number(e.target.value) })}
                          className="outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                        >
                          {monthNames.map((n, i) => (
                            <option key={n} value={i + 1}>{monthShort(lang, i)}</option>
                          ))}
                        </select>
                        <span className="text-[11px] text-muted">{STRINGS[lang].endDateHint}</span>
                      </div>
                    )}
                      </>
                    )}
                    {/* 非电影单次：地点行 = 城市（短）+ 场馆，绑活动级
                        city / venue（原在具体信息，现归时间地点组）。 */}
                    {form.category !== "Film" && (
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap occ-place-row occ-place-row-venue">
                        <span className="occ-row-label">{STRINGS[lang].placeLabel}：</span>
                        <input
                          value={form.city}
                          onChange={(e) => setForm({ ...form, city: e.target.value })}
                          placeholder={STRINGS[lang].cityPh}
                          className="flex-1 min-w-[64px] outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                        />
                        <VenueSearch
                          value={form.venue}
                          onChange={(v) => setForm({ ...form, venue: v })}
                          onPick={pickEventVenue}
                          options={venueOptionsFor(form.category, form.subType)}
                          city={form.city}
                          kind="venue"
                          placeholder={STRINGS[lang].venueSearchVenuePh}
                          className="flex-1 min-w-[100px]"
                          inputClassName="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                          onDeleteLibrary={deleteVenueSearchLibrary}
                          onSaveOnline={saveOnlineVenueToLibrary}
                        />
                      </div>
                    )}
                    {/* 还没定日期（传闻）：只知道大概月份时填这里，
                        不用硬填具体日期。只选了年月、没填日时，
                        保存也会按所选年月记成大致时间。 */}
                    {datedOccurrences({ occurrences: form.occurrences }).length === 0 && (
                      <div className="mt-2">
                        <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted">{STRINGS[lang].roughTimeLabel}</span>
                        <input
                          value={form.roughTime}
                          onChange={(e) => setForm({ ...form, roughTime: e.target.value })}
                          placeholder={roughTimeFromPartialOnce(form.occurrences[0]) || STRINGS[lang].noDatePh}
                          className="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 mt-1 placeholder:text-muted focus:bg-white"
                        />
                        <p className="text-[11px] text-muted py-1 leading-relaxed">
                          {STRINGS[lang].roughTimeHint}
                        </p>
                      </div>
                    )}
                    {form.occurrences.length > 1 && !(form.category === "Film" && (form.subType === "theatrical" || form.subType === "fan")) && (
                      <p className="text-[11px] text-muted mt-1.5 leading-relaxed">
                        {STRINGS[lang].onceKeepsFirst}
                      </p>
                    )}
                    {backToPendingEl}
                    {errEl}
                      </div>
                    )}
                    {/* 普通事件的时间：就一行 — 日期（必填）+ 时间
                        （可选）。没有城市 / 电影院 / 票价那些：上映
                        日、回归日、新歌发布，本来就不是一场演出。 */}
                    {form.intent !== "pending" && form.kind === "note" && (
                      <div className="py-2">
                    <div className="flex items-center gap-1.5 mt-2 flex-wrap occ-date-row occ-note-date-row">
                      <span className="occ-row-label">{STRINGS[lang].timeRowLabel}：</span>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={form.occurrences[0]?.day ?? ""}
                        onChange={(e) => updateOccurrence(0, {
                          day: e.target.value ? Number(e.target.value) : undefined,
                          month: form.occurrences[0]?.month ?? month + 1,
                          year: form.occurrences[0]?.year ?? year,
                        })}
                        placeholder={STRINGS[lang].dayPh}
                        className="w-14 outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      />
                      <select
                        value={form.occurrences[0]?.month ?? month + 1}
                        onChange={(e) => updateOccurrence(0, { month: Number(e.target.value) })}
                        className="outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      >
                        {monthNames.map((n, i) => (
                          <option key={n} value={i + 1}>{monthShort(lang, i)}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={form.occurrences[0]?.year ?? year}
                        onChange={(e) => updateOccurrence(0, { year: e.target.value ? Number(e.target.value) : undefined })}
                        placeholder={STRINGS[lang].yearPh}
                        className="w-20 outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                      />
                      <input
                        value={form.occurrences[0]?.time ?? ""}
                        onChange={(e) => updateOccurrence(0, { time: e.target.value || undefined })}
                        placeholder={STRINGS[lang].timeOptionalPh}
                        className="flex-1 min-w-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                      />
                    </div>
                    {backToPendingEl}
                    {errEl}
                      </div>
                    )}
                    {form.kind === "yearly" && (
                      <div className="pb-3">
                      {/* 每年举办月份：12 个月份圆片直接展开，
                          多选（一年内多个时间段就选多个月）。
                          不再折叠——选月份是每年活动的核心
                          设定，应该一眼可见。 */}
                      <div className="flex items-center gap-2 py-1.5 border-b border-ink/15">
                        <span className="font-mono text-[11px] uppercase tracking-[0.15em] shrink-0 text-ink font-semibold">{STRINGS[lang].yearlyMonthsLabel}</span>
                        <span className="text-xs truncate flex-1 text-ink font-semibold">{form.recurrence.length > 0 ? (lang === "zh" ? `每年 ${[...form.recurrence].sort((a, b) => a - b).map((m) => `${m}月`).join("、")}` : `Yearly ${[...form.recurrence].sort((a, b) => a - b).map((m) => monthFull(lang, m - 1)).join(", ")}`) : STRINGS[lang].yearlyMonthsNone}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 py-1.5">
                        {monthNames.map((name, i) => {
                          const m = i + 1;
                          const selected = form.recurrence.includes(m);
                          return (
                            <button
                              key={name}
                              type="button"
                              onClick={() => toggleRecurrenceMonth(m)}
                              className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${selected ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                            >
                              {lang === "zh" ? `${m}月 · ${name.slice(0, 3)}` : `${name.slice(0, 3)} · ${m}月`}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-muted py-1 leading-relaxed">
                        {STRINGS[lang].yearlyRepeatHint}
                      </p>
                      {/* 最后一年：该活动最后举办的年份。设了之后，
                          之后的年份不再出现（月历 / 全年列表 / 打卡
                          都不算），但这一年及以前的记录都留着。
                          不选 = 仍在举办。 */}
                      <div className="mt-1">
                        <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted">{STRINGS[lang].lastHeldYearLabel}</span>
                        <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, lastHeldYear: undefined })}
                            className={`text-xs px-2.5 py-1.5 min-h-[32px] rounded-full border ${form.lastHeldYear == null ? "bg-ink text-white border-ink" : "bg-white/70 text-ink border-white/70 hover:bg-white"}`}
                          >
                            {STRINGS[lang].stillHeld}
                          </button>
                          <select
                            value={form.lastHeldYear ?? ""}
                            onChange={(e) => setForm({ ...form, lastHeldYear: e.target.value ? Number(e.target.value) : undefined })}
                            className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-1.5 py-1.5"
                          >
                            <option value="">—</option>
                            {[2026, 2027, 2028, 2029, 2030, 2031].map((y) => (
                              <option key={y} value={y}>{y}</option>
                            ))}
                          </select>
                        </div>
                        <p className="text-[11px] text-muted py-1 leading-relaxed">
                          {STRINGS[lang].lastHeldYearHint}
                        </p>
                      </div>
                      {/* 已钉的具体日期（不带影片名的那几行；影片行在“影片”块）。
                          每行可点开展开修改、可拖动排序；这一年的已参加
                          圆圈在行头（年度活动按年份记）。 */}
                      {occGroupIndices("yearDates").length > 0 && (
                        <div className="mt-2 space-y-1">
                          {(occDrag?.group === "yearDates" ? occDrag.order : occGroupIndices("yearDates")).map((i, pos, arr) => {
                            const o = form.occurrences[i];
                            const date = occurrenceRangeLabelLang(o, lang);
                            const parts = [
                              date,
                              o.time,
                              o.price ? priceWithYen(o.price) : "",
                              o.venue,
                              o.city,
                            ].filter(Boolean);
                            return renderOccRow(
                              "yearDates",
                              i,
                              pos,
                              arr.length,
                              parts.join(" · ") || STRINGS[lang].noDateYetRow,
                              renderYearDateOccEditor(i)
                            );
                          })}
                        </div>
                      )}
                      {/* ＋ 添加年份&日期：点开才露出框 */}
                      <button
                        type="button"
                        onClick={() => { setShowYearDate((v) => !v); if (!showYearDate) setNewOcc(emptyDraft(month + 1, Math.min(2031, Math.max(2026, year)))); }}
                        className="w-full flex items-center gap-2 py-1.5 text-left"
                      >
                        <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted shrink-0">{STRINGS[lang].yearDates}</span>
                        <span className="text-xs text-ink truncate flex-1">{STRINGS[lang].addYearDates}</span>
                        <span className="text-muted text-base leading-none shrink-0">{showYearDate ? "–" : "＋"}</span>
                      </button>
                      {showYearDate && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <select
                            value={newOcc.year}
                            onChange={(e) => setNewOcc({ ...newOcc, year: Number(e.target.value) })}
                            className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-1.5 py-1.5"
                          >
                            {[2026, 2027, 2028, 2029, 2030, 2031].map((y) => (
                              <option key={y} value={y}>{y}</option>
                            ))}
                          </select>
                          <select
                            value={newOcc.month}
                            onChange={(e) => { const v = Number(e.target.value); setNewOcc({ ...newOcc, month: v, endMonth: v }); }}
                            className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-1.5 py-1.5"
                          >
                            {monthNames.map((n, i) => (
                              <option key={n} value={i + 1}>{monthShort(lang, i)}</option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={newOcc.day}
                            onChange={(e) => setNewOcc({ ...newOcc, day: e.target.value })}
                            placeholder={STRINGS[lang].dayPh}
                            className="w-12 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                          />
                          <span className="text-muted text-xs">–</span>
                          <select
                            value={newOcc.endMonth}
                            onChange={(e) => setNewOcc({ ...newOcc, endMonth: Number(e.target.value) })}
                            className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-1.5 py-1.5"
                          >
                            {monthNames.map((n, i) => (
                              <option key={n} value={i + 1}>{monthShort(lang, i)}</option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={newOcc.endDay}
                            onChange={(e) => setNewOcc({ ...newOcc, endDay: e.target.value })}
                            placeholder={STRINGS[lang].dayOptionalPh}
                            className="w-14 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                          />
                          <input
                            value={newOcc.time}
                            onChange={(e) => setNewOcc({ ...newOcc, time: e.target.value })}
                            placeholder={STRINGS[lang].timeOptionalPh}
                            className="w-20 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                          />
                          {/* 票价：每年活动的每一年日期也可以有价。
                              电影节的 plain 年份日期行不带价（价在
                              影片行上），所以 Film 这里不出现这一栏。 */}
                          {form.category !== "Film" && (
                            <input
                              value={newOcc.price}
                              onChange={(e) => setNewOcc({ ...newOcc, price: e.target.value })}
                              placeholder={STRINGS[lang].priceOptionalPh}
                              className="w-20 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                            />
                          )}
                          {/* 这一年的地点（可选）：漫展 / 车展逐年
                              轮换城市和场馆时填这里；空着就用
                              具体信息里的活动级城市 / 场馆。 */}
                          {form.category !== "Film" && (
                            <>
                              <input
                                value={newOcc.city}
                                onChange={(e) => setNewOcc({ ...newOcc, city: e.target.value })}
                                placeholder={STRINGS[lang].cityOptionalPh}
                                className="w-20 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                              />
                              <VenueSearch
                                value={newOcc.venue}
                                onChange={(v) => setNewOcc({ ...newOcc, venue: v })}
                                onPick={pickYearDraftVenue}
                                options={venueOptionsFor(form.category, form.subType)}
                                city={newOcc.city || form.city}
                                kind="venue"
                                placeholder={STRINGS[lang].venueSearchVenuePh}
                                className="flex-1 min-w-[140px]"
                                inputClassName="w-full outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                                onDeleteLibrary={deleteVenueSearchLibrary}
                                onSaveOnline={saveOnlineVenueToLibrary}
                                
                              />
                            </>
                          )}
                        </div>
                        <button onClick={addOccurrence} className="text-xs font-bold text-ink bg-white/70 rounded-full shadow-soft font-mono uppercase px-2 py-1.5 shrink-0">{STRINGS[lang].addYearDateBtn}</button>
                        {/* 点选日期：电影节的年份日期——小日历上多选几天，
                            或连选一段连续的日子，合成一个窗口行
                            （如 May 20–29）。月份只在上面选的那一年里翻。
                            开关的开合一眼能看出来：打开是墨色加粗 + 人字
                            箭头朝上 + 头下一条细线，收起是灰色细字 +
                            箭头朝下，没有底色带。 */}
                        {form.category === "Film" && (
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => setShowDatePicker((v) => !v)}
                            className={`w-full flex items-center gap-2 py-1.5 text-left ${showDatePicker ? "border-b border-ink/15" : ""}`}
                          >
                            <span className={`font-mono text-[11px] uppercase tracking-[0.15em] shrink-0 ${showDatePicker ? "text-ink font-semibold" : "text-muted"}`}>{STRINGS[lang].pickerTitle}</span>
                            <span className="text-[11px] text-muted truncate flex-1">{STRINGS[lang].pickerHeaderHint}</span>
                            <span className={`leading-none shrink-0 flex items-center ${showDatePicker ? "text-ink" : "text-muted"}`}><Chevron up={showDatePicker} /></span>
                          </button>
                          {showDatePicker && (
                            <MiniDatePicker
                              lang={lang}
                              defaultYear={newOcc.year}
                              defaultMonth={festivalPickerMonth}
                              fixedYear={newOcc.year}
                              covered={pickerCovered}
                              onToggleDay={pickerToggleDay}
                              onRange={pickerRangeFestival}
                            />
                          )}
                        </div>
                        )}
                      </div>
                      )}
                      {/* 还没定日期：先写个大概，定了再回来补。 */}
                      {datedOccurrences({ occurrences: form.occurrences }).length === 0 && (
                      <div className="mt-2">
                        <input
                          value={form.roughTime}
                          onChange={(e) => setForm({ ...form, roughTime: e.target.value })}
                          placeholder={STRINGS[lang].noDatePh}
                          className="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                        />
                      </div>
                      )}
                      {backToPendingEl}
                      {errEl}
                      </div>
                    )}
                    {form.intent !== "pending" && form.kind === "multi" && (
                      <div className="pb-3">
                    {form.occurrences.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {(occDrag?.group === "shows" ? occDrag.order : occGroupIndices("shows")).map((i, pos, arr) => {
                          const o = form.occurrences[i];
                          const date = occurrenceRangeLabelLang(o, lang);
                          const parts = [o.film, date ? `${date}${o.year ? `, ${o.year}` : ""}` : "", o.cinema].filter(Boolean);
                          return renderOccRow(
                            "shows",
                            i,
                            pos,
                            arr.length,
                            parts.join(" · ") || STRINGS[lang].noDateYetRow,
                            form.category === "Film" ? renderFilmOccEditor(i, false) : renderShowOccEditor(i)
                          );
                        })}
                      </div>
                    )}
                      {/* ＋ 添加场次 / 电影：点开才露出框，一次加一场 */}
                      <button
                        type="button"
                        onClick={() => { setShowDraft((v) => !v); if (!showDraft) setNewOcc(form.category === "Film" ? draftFromLastFilm() : emptyDraft(month + 1, year)); }}
                        className="w-full flex items-center gap-2 py-1.5 text-left"
                      >
                        <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted shrink-0">{form.category === "Film" ? STRINGS[lang].filmsStep : STRINGS[lang].showsStep}</span>
                        <span className="text-xs text-ink truncate flex-1">{form.category === "Film" ? STRINGS[lang].addFilm : STRINGS[lang].addShow}</span>
                        <span className="text-muted text-base leading-none shrink-0">{showDraft ? "–" : "＋"}</span>
                      </button>
                      {showDraft && (
                      <div className="mt-2">
                      {form.category === "Film" ? (
                        renderFilmDraft(newOcc, setNewOcc, pickDraftFilm, pickDraftCinema, addOccurrence, STRINGS[lang].addShowBtn)
                      ) : (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <select
                          value={newOcc.month}
                          onChange={(e) => setNewOcc({ ...newOcc, month: Number(e.target.value) })}
                          className="outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-1.5 py-1.5"
                        >
                          {monthNames.map((n, i) => (
                            <option key={n} value={i + 1}>{monthShort(lang, i)}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={newOcc.day}
                          onChange={(e) => setNewOcc({ ...newOcc, day: e.target.value })}
                          placeholder={STRINGS[lang].dayPh}
                          className="w-12 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                        />
                        <input
                          type="number"
                          value={newOcc.year}
                          onChange={(e) => setNewOcc({ ...newOcc, year: e.target.value ? Number(e.target.value) : year })}
                          placeholder={STRINGS[lang].yearPh}
                          className="w-16 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                        />
                            <input
                              value={newOcc.time}
                              onChange={(e) => setNewOcc({ ...newOcc, time: e.target.value })}
                              placeholder={STRINGS[lang].timePh}
                              className="w-16 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                            />
                            <input
                              value={newOcc.city}
                              onChange={(e) => setNewOcc({ ...newOcc, city: e.target.value })}
                              placeholder={STRINGS[lang].cityOptionalPh}
                              className="flex-1 min-w-[80px] outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                            />
                            {/* 工作坊系列：每一场可以有自己的
                                场馆（搜索收集册里的场馆，选了
                                就和收集册对上）。不填就用活动级
                                场馆。 */}
                            {form.category === "Workshop" && (
                              <VenueSearch
                                value={newOcc.venue}
                                onChange={(v) => setNewOcc({ ...newOcc, venue: v })}
                                onPick={pickDraftVenue}
                                options={venueOptionsFor(form.category, form.subType)}
                                city={newOcc.city || form.city}
                                kind="venue"
                                placeholder={STRINGS[lang].venueSearchVenuePh}
                                className="flex-1 min-w-[100px]"
                                inputClassName="w-full outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                                onDeleteLibrary={deleteVenueSearchLibrary}
                                onSaveOnline={saveOnlineVenueToLibrary}
                              />
                            )}
                        <input
                          value={newOcc.price}
                          onChange={(e) => setNewOcc({ ...newOcc, price: e.target.value })}
                          placeholder={STRINGS[lang].priceOptionalPh}
                          className="w-20 outline-none text-xs bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                        />
                        <button onClick={addOccurrence} className="text-xs font-bold text-ink bg-white/70 rounded-full shadow-soft font-mono uppercase px-2 py-1.5 shrink-0">{STRINGS[lang].addShowBtn}</button>
                      </div>
                      )}
                      </div>
                      )}
                      {/* 点选日期：巡演 / 体育多场——不用一场一场加，
                          小日历上多选几天，或连选一段连续的日子。
                          电影的影展行要填电影名，不能用这个加。
                          开关的开合一眼能看出来：打开是墨色加粗 + 人字
                          箭头朝上 + 头下一条细线，收起是灰色细字 +
                          箭头朝下，没有底色带。 */}
                      {form.category !== "Film" && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => setShowDatePicker((v) => !v)}
                          className={`w-full flex items-center gap-2 py-1.5 text-left ${showDatePicker ? "border-b border-ink/15" : ""}`}
                        >
                          <span className={`font-mono text-[11px] uppercase tracking-[0.15em] shrink-0 ${showDatePicker ? "text-ink font-semibold" : "text-muted"}`}>{STRINGS[lang].pickerTitle}</span>
                          <span className="text-[11px] text-muted truncate flex-1">{STRINGS[lang].pickerHeaderHint}</span>
                          <span className={`leading-none shrink-0 flex items-center ${showDatePicker ? "text-ink" : "text-muted"}`}><Chevron up={showDatePicker} /></span>
                        </button>
                        {showDatePicker && (
                          <MiniDatePicker
                            lang={lang}
                            defaultYear={multiPickerDefault.year}
                            defaultMonth={multiPickerDefault.month}
                            covered={pickerCovered}
                            onToggleDay={pickerToggleDay}
                            onRange={pickerRangeMulti}
                          />
                        )}
                      </div>
                      )}
                      {/* 还没定日期：先写个大概，定了再回来补。 */}
                      {datedOccurrences({ occurrences: form.occurrences }).length === 0 && (
                      <div className="mt-2">
                        <input
                          value={form.roughTime}
                          onChange={(e) => setForm({ ...form, roughTime: e.target.value })}
                          placeholder={STRINGS[lang].noDatePh}
                          className="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                        />
                      </div>
                      )}
                      {backToPendingEl}
                      {errEl}
                      </div>
                    )}
                    {/* 参与方式 + 状态（v16 美化）：一行小 chips，
                        13px 细边框，选中墨色小 pill + 圆点，不再
                        吃手机等宽大网格。普通事件没有参与方式。 */}
                      {form.kind !== "note" && (
                      <div className="choice-group">
                        <span className="choice-group-label">{STRINGS[lang].attendanceLabel}</span>
                        <div className="choice-row">
                          {ATTENDANCE_OPTIONS.map((o) => (
                            <button
                              key={o.id}
                              type="button"
                              aria-pressed={form.attendance === o.id}
                              onClick={() => setForm({ ...form, attendance: o.id })}
                              className={`choice-chip ${form.attendance === o.id ? "choice-chip-on" : ""}`}
                            >
                              <span className="choice-dot" aria-hidden />
                              {lang === "zh" ? o.label : o.en}
                            </button>
                          ))}
                        </div>
                      </div>
                      )}
                {/* 状态：正常 / 已取消 / 改期，同小 chips 语言。
                    改期时露出原日期（自动带入当前日期）+ 改到
                    新日期两行；改新日期即整体平移场次。 */}
                <div className="choice-group">
                  <span className="choice-group-label">{STRINGS[lang].statusLabel}</span>
                  <div className="choice-row">
                    {STATUS_OPTIONS.filter((o) => form.intent !== "pending" || o.id !== "rescheduled").map((o) => (
                      <button
                        key={o.id || "normal"}
                        type="button"
                        aria-pressed={form.status === o.id}
                        onClick={() => setStatus(o.id)}
                        className={`choice-chip ${form.status === o.id ? (o.id === "cancelled" ? "choice-chip-cancelled" : "choice-chip-on") : ""}`}
                      >
                        <span className="choice-dot" aria-hidden />
                        {lang === "zh" ? o.label : o.en}
                      </button>
                    ))}
                  </div>
                  {form.status === "rescheduled" && (() => {
                    const parseIso = (iso: string) => {
                      const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                      return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
                    };
                    const from = parseIso(form.rescheduledFromDate);
                    const first = datedOccurrences({ occurrences: form.occurrences })[0];
                    const to = parseIso(form.rescheduledToDate) ??
                      (first ? { year: first.year!, month: first.month!, day: first.day! } : null);
                    const dateInputs = (
                      val: { year: number; month: number; day: number } | null,
                      apply: (patch: { day?: number; month?: number; year?: number }) => void
                    ) => (
                      <>
                        <input
                          type="number" min={1} max={31}
                          value={val?.day ?? ""}
                          onChange={(e) => e.target.value && apply({ day: Number(e.target.value) })}
                          placeholder={STRINGS[lang].dayPh}
                          className="reschedule-day outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                        />
                        <select
                          value={val?.month ?? month + 1}
                          onChange={(e) => apply({ month: Number(e.target.value) })}
                          className="outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                        >
                          {monthNames.map((n, i) => (
                            <option key={n} value={i + 1}>{monthShort(lang, i)}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          value={val?.year ?? ""}
                          onChange={(e) => e.target.value && apply({ year: Number(e.target.value) })}
                          placeholder={STRINGS[lang].yearPh}
                          className="reschedule-year outline-none text-sm bg-white/70 border border-ink/20 rounded-md px-2 py-1.5"
                        />
                      </>
                    );
                    return (
                      <div className="reschedule-box">
                        <div className="reschedule-row">
                          <span className="occ-row-label">{STRINGS[lang].rescheduledFromLabel}：</span>
                          {dateInputs(from, setRescheduledFromPart)}
                        </div>
                        <div className="reschedule-row">
                          <span className="occ-row-label">{STRINGS[lang].rescheduledToLabel}：</span>
                          {dateInputs(to, setRescheduledToPart)}
                        </div>
                        <p className="reschedule-hint">{STRINGS[lang].rescheduledHint}</p>
                      </div>
                    );
                  })()}
                </div>
                    {sectionButtons("time")}
                  </div>
                ) : (
                  sectionDisplay("time", fieldRows([...timeRows(), ...attendanceStatusRows()], STRINGS[lang].sectionTimeEmpty))
                )}
              </div>
            )}

            {/* 影片块：只有 Film + 每年才有 — 电影一行一场，在时间
                块之后；影展的电影直接在时间块加，不用来这里。 */}
            {form.category === "Film" && form.kind === "yearly" && (!isNewEvent || titleSaved) && (
              <div className="form-section">
                {editingSection === "films" ? (
                  <div>
                    {sectionHead("films")}
                    <div className="pb-3">
                      {occGroupIndices("films").length > 0 && (
                        <div className="mt-1 space-y-1">
                          {(occDrag?.group === "films" ? occDrag.order : occGroupIndices("films")).map((i, pos, arr) => {
                            const o = form.occurrences[i];
                            const date = occurrenceRangeLabelLang(o, lang);
                            const parts = [o.film, date ? `${date}${o.year ? `, ${o.year}` : ""}` : "", o.cinema].filter(Boolean);
                            return renderOccRow(
                              "films",
                              i,
                              pos,
                              arr.length,
                              parts.join(" · ") || STRINGS[lang].noDateYetRow,
                              renderFilmOccEditor(i, true)
                            );
                          })}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => { setShowFilmDraft((v) => !v); if (!showFilmDraft) setNewFilm(draftFromLastFilm()); }}
                        className="w-full flex items-center gap-2 py-1.5 text-left"
                      >
                        <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted shrink-0">{STRINGS[lang].filmsStep}</span>
                        <span className="text-xs text-ink truncate flex-1">{STRINGS[lang].addFilm}</span>
                        <span className="text-muted text-base leading-none shrink-0">{showFilmDraft ? "–" : "＋"}</span>
                      </button>
                      {showFilmDraft && (
                      <div className="pt-1">
                        {renderFilmDraft(newFilm, setNewFilm, pickFestivalFilm, pickFilmCinema, addFilmOccurrence, STRINGS[lang].addFilmBtn)}
                      </div>
                      )}
                      {errEl}
                    </div>
                    {sectionButtons("films")}
                  </div>
                ) : (
                  sectionDisplay("films", fieldRows(filmsRows(), STRINGS[lang].sectionFilmsEmpty))
                )}
              </div>
            )}

            {/* 具体信息块：城市、参与方式、状态、链接、标签、备注。
                城市和场馆保存时自动进库。新建活动在时间块
                保存后才出现（阶段三的后半）。 */}
            {showDetailsSection && (
              <div className="form-section">
                {editingSection === "details" ? (
                  <div>
                    {sectionHead("details")}
                    <div className="pb-3">
                      {/* 导演 / 票价 / 首映礼 / 观影团：具体信息组（单次电影）。 */}
                      {/* 院线 / 影迷的导演 / 票价 / 开关已在每部
                          行里（v15），具体信息不再重复第一部。 */}
                      {form.kind === "once" && !filmOnceForm && (
                      <div className="occ-meta-wrap">
                    {/* 导演（院线 / 影迷）：标题行联网搜索选中
                        电影后自动填入，也可直接输入。 */}
                    <div className="occ-director-price-row">
                    {form.category === "Film" && (
                      <div className="flex items-center gap-1.5 mt-2 occ-full-row occ-director-cell">
                        <input
                          value={form.occurrences[0]?.director ?? ""}
                          onChange={(e) => updateOccurrence(0, { director: e.target.value || undefined })}
                          placeholder={STRINGS[lang].directorPh}
                          className="flex-1 min-w-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                        />
                      </div>
                    )}
                    {/* 票价：一次活动的票价，跟在日期那一行下面。
                        格子只留短短一截，不占满整行。 */}
                    <div className="flex items-center gap-1.5 mt-2 occ-price-row occ-price-cell">
                      <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted shrink-0">{STRINGS[lang].priceLabel}</span>
                      <input
                        value={form.occurrences[0]?.price ?? ""}
                        onChange={(e) => updateOccurrence(0, { price: e.target.value || undefined })}
                        placeholder={STRINGS[lang].pricePh}
                        className="w-44 shrink-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                      />
                    </div>
                    </div>
                    {/* 院线电影也可以是首映礼 / 见面会：这场本身
                        就是首映 — 开关打开才露出 Cast 那一行，
                        没开就不存，和电影节 / 影展的场次一样。
                        观影团也是这里的一个开关，和首映互相独立
                        （一场观影团也可以是首映）：打开才露出
                        观影团组织那一行。 */}
                    {form.category === "Film" && form.subType === "theatrical" && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-2 occ-toggle-row">
                        <button
                          type="button"
                          onClick={() =>
                            form.occurrences[0]?.isPremiere
                              ? updateOccurrence(0, { isPremiere: undefined, cast: undefined })
                              : updateOccurrence(0, { isPremiere: true })
                          }
                          aria-pressed={!!form.occurrences[0]?.isPremiere}
                          className={`special-mark-toggle ${form.occurrences[0]?.isPremiere ? "special-mark-on" : ""}`}
                        >
                          *{STRINGS[lang].premiereShort}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            form.occurrences[0]?.isGroupViewing
                              ? updateOccurrence(0, { isGroupViewing: undefined, organizer: undefined })
                              : updateOccurrence(0, { isGroupViewing: true })
                          }
                          aria-pressed={!!form.occurrences[0]?.isGroupViewing}
                          className={`special-mark-toggle ${form.occurrences[0]?.isGroupViewing ? "special-mark-on" : ""}`}
                        >
                          *{STRINGS[lang].groupViewingShort}
                        </button>
                        {form.occurrences[0]?.isPremiere && (
                          <input
                            value={form.occurrences[0]?.cast ?? ""}
                            onChange={(e) => updateOccurrence(0, { cast: e.target.value || undefined })}
                            placeholder={STRINGS[lang].castPh}
                            className="flex-1 min-w-[140px] outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                          />
                        )}
                        {form.occurrences[0]?.isGroupViewing && (
                          <input
                            value={form.occurrences[0]?.organizer ?? ""}
                            onChange={(e) => updateOccurrence(0, { organizer: e.target.value || undefined })}
                            placeholder={STRINGS[lang].organizerPh}
                            className="flex-1 min-w-[140px] outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                          />
                        )}
                      </div>
                    )}
                    {/* 影迷活动：活动形式二选一 — 首映礼 或 见面会，
                        再点一下就取消；选了才露出 Cast 那一行，
                        都不选就是一场普通的影迷活动，什么都不存。 */}
                    {form.category === "Film" && form.subType === "fan" && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-2 occ-toggle-row">
                        <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted shrink-0">{STRINGS[lang].eventFormLabel}</span>
                        <button
                          type="button"
                          onClick={() =>
                            form.occurrences[0]?.isPremiere
                              ? updateOccurrence(0, { isPremiere: undefined, cast: undefined })
                              : updateOccurrence(0, { isPremiere: true, isMeetup: undefined })
                          }
                          aria-pressed={!!form.occurrences[0]?.isPremiere}
                          className={`special-mark-toggle ${form.occurrences[0]?.isPremiere ? "special-mark-on" : ""}`}
                        >
                          *{STRINGS[lang].premiereShort}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            form.occurrences[0]?.isMeetup
                              ? updateOccurrence(0, { isMeetup: undefined, cast: undefined })
                              : updateOccurrence(0, { isMeetup: true, isPremiere: undefined })
                          }
                          aria-pressed={!!form.occurrences[0]?.isMeetup}
                          className={`special-mark-toggle ${form.occurrences[0]?.isMeetup ? "special-mark-on" : ""}`}
                        >
                          *{STRINGS[lang].meetupShort}
                        </button>
                        {(form.occurrences[0]?.isPremiere || form.occurrences[0]?.isMeetup) && (
                          <input
                            value={form.occurrences[0]?.cast ?? ""}
                            onChange={(e) => updateOccurrence(0, { cast: e.target.value || undefined })}
                            placeholder={STRINGS[lang].castPh}
                            className="flex-1 min-w-[140px] outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                          />
                        )}
                      </div>
                    )}
                      </div>
                      )}
                {/* Cast：按制作写在活动上，不按场次 —— 巡演也
                    只有一个 cast。音乐剧 / 芭蕾 / 舞剧 / 歌剧 /
                    戏曲有这一项（CAST_SUB_TYPES）；话剧 / 现代舞 /
                    脱口秀 / 相声 / 变装秀 / 杂技 / 音乐会没有。 */}
                {form.category === "Performance" && hasCastField(form.subType) && (
                  <div className="flex items-center py-2">
                    <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted w-20 flex-shrink-0">Cast</span>
                    <input
                      value={form.cast}
                      onChange={(e) => setForm({ ...form, cast: e.target.value })}
                      placeholder={STRINGS[lang].castPhDetails}
                      className="flex-1 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                    />
                  </div>
                )}
                {/* 工作坊的讲师：活动级字段，系列也只写一位
                    （多位讲师可写在备注里）。普通事件没有。 */}
                {form.category === "Workshop" && form.kind !== "note" && (
                  <div className="flex items-center py-2">
                    <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted w-20 flex-shrink-0">{STRINGS[lang].instructorLabel}</span>
                    <input
                      value={form.instructor}
                      onChange={(e) => setForm({ ...form, instructor: e.target.value })}
                      placeholder={STRINGS[lang].instructorPh}
                      className="flex-1 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                    />
                  </div>
                )}
                {/* Film 只有一个城市：影展 / 电影节在这里填；
                    院线电影 / 影迷活动的城市已经填在日期那一
                    行了，这里不再重复出现。非 Film 是城市 +
                    场馆两栏。 */}
                {/* 普通事件没有城市 / 场馆：它不是一场演出，
                    备注 / 标签 / 链接在下面照样有。 */}
                {form.kind === "note" || form.intent === "pending" ? null : form.kind === "once" ? null : form.category === "Film" ? (
                  <div className="flex items-center py-2 gap-1.5">
                    <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted w-20 flex-shrink-0">{STRINGS[lang].cityLabel}</span>
                    <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder={STRINGS[lang].cityLabel} className="flex-1 min-w-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
                    <button onClick={() => { setShowCityLib(true); setLibSearch(""); }} className="text-muted hover:text-ink p-0.5 shrink-0">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.35-4.35" /></svg>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center py-2 gap-1.5">
                    <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted w-20 flex-shrink-0">{STRINGS[lang].cityLabel}</span>
                    <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder={STRINGS[lang].cityLabel} className="flex-1 min-w-0 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
                    <button onClick={() => { setShowCityLib(true); setLibSearch(""); }} className="text-muted hover:text-ink p-0.5 shrink-0">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.35-4.35" /></svg>
                    </button>
                    <VenueSearch
                      value={form.venue}
                      onChange={(v) => setForm({ ...form, venue: v })}
                      onPick={pickEventVenue}
                      options={venueOptionsFor(form.category, form.subType)}
                      city={form.city}
                      kind="venue"
                      placeholder={STRINGS[lang].venueSearchVenuePh}
                      className="flex-1 min-w-0"
                      inputClassName="w-full outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white"
                      onDeleteLibrary={deleteVenueSearchLibrary}
                      onSaveOnline={saveOnlineVenueToLibrary}
                    />
                  </div>
                )}

                <div className="flex items-center py-2 ">
                  <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted w-20 flex-shrink-0">{STRINGS[lang].linkLabel}</span>
                  <input value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} placeholder="https://" className="flex-1 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
                </div>

                <div className="py-2 ">
                  <div className="flex items-center">
                    <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted w-20 flex-shrink-0">{STRINGS[lang].tagsLabel}</span>
                    <input value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addTag()} placeholder={STRINGS[lang].addTagPh} className="flex-1 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white" />
                    <button onClick={addTag} className="font-mono text-[11px] uppercase tracking-wider text-muted mx-1">{STRINGS[lang].add}</button>
                    <button onClick={() => { setShowTagLib(true); setLibSearch(""); }} className="text-muted hover:text-ink p-0.5">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.35-4.35" /></svg>
                    </button>
                  </div>
                  {form.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2 ml-20">
                      {form.tags.map((t) => (
                        <span key={t} className="text-xs bg-white/70 text-ink rounded-full px-2 py-0.5 flex items-center gap-1">
                          {t}<button onClick={() => removeTag(t)} className="text-muted">×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-start py-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted w-20 flex-shrink-0 pt-1">{STRINGS[lang].notesLabel}</span>
                  <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder={STRINGS[lang].notesPh} className="flex-1 outline-none text-sm bg-white/70 rounded-md px-3 py-2 placeholder:text-muted focus:bg-white resize-none h-16" />
                </div>
                      {errEl}
                    </div>
                    {sectionButtons("details")}
                  </div>
                ) : (
                  sectionDisplay("details", fieldRows(detailsRows(), STRINGS[lang].sectionDetailsEmpty))
                )}
              </div>
            )}

            {/* 记录块（留痕）：只在编辑已有活动时出现，只读，
                没有编辑入口。改期 / 取消 / 改回待定等变化在
                保存时追加（见 saveEvent 的 appendHistory），
                这里按最新在前列出：档案式日期（yyyy.mm.dd）
                + 一句话。新建活动保存后才有记录，所以创建时
                不显示这一块。 */}
            {editing.id && (
              <div className="form-section">
                {sectionHead("history")}
                {historyEntries.length > 0 ? (
                  <div className="mt-1">
                    {historyEntries.map((entry, i) => (
                      <div key={i} className={`hist-row${entry.kind === "cancelled" ? " hist-row-cancelled" : ""}`}>
                        <span className="hist-date">{archivalDate(entry.at)}</span>
                        <span className="hist-text">{historyEntryText(lang, entry)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-1.5 text-sm text-muted">{STRINGS[lang].sectionHistoryEmpty}</p>
                )}
              </div>
            )}

            <div className="tag-rule flex justify-between items-center mt-5 pt-4">
              {editing.id ? <button onClick={deleteEvent} className="font-mono text-xs uppercase tracking-wider text-red-400 px-2 min-h-[40px]">{STRINGS[lang].deleteBtn}</button> : <div />}
              <div className="flex gap-2">
                <button onClick={() => setEditing(null)} className="font-mono text-xs uppercase tracking-wider text-muted px-4 py-2 min-h-[40px] hover:text-ink">{STRINGS[lang].cancelBtn}</button>
                <button onClick={saveEvent} className="bg-ink text-white px-5 py-2 min-h-[40px] rounded-full font-mono text-xs uppercase tracking-wider hover:opacity-90">{STRINGS[lang].saveBtn}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showCityLib && (
        <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-4" onClick={() => setShowCityLib(false)}>
          <div className="bg-white/90 backdrop-blur-xl rounded-t-3xl sm:rounded-3xl p-5 w-full max-w-xs shadow-card" onClick={(e) => e.stopPropagation()}>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mb-3">{STRINGS[lang].cityLibrary}</p>
            <input value={libSearch} onChange={(e) => setLibSearch(e.target.value)} placeholder={STRINGS[lang].searchPh} className="w-full bg-white/70 border border-ink/20 rounded-md px-3 py-2 text-sm outline-none mb-3" />
            <div className="max-h-48 overflow-y-auto space-y-1">
              {filteredCities.map((c) => (
                <div key={c} className="flex items-center gap-1">
                  <button onClick={() => { setForm({ ...form, city: c }); setShowCityLib(false); }} className="flex-1 min-w-0 text-left px-3 py-2 text-sm hover:bg-white/70 rounded-md truncate">{c}</button>
                  <button type="button" aria-label={STRINGS[lang].deleteLibAria} onClick={(e) => { e.stopPropagation(); deleteCityEntry(c); }} className="shrink-0 w-8 h-8 min-w-[32px] min-h-[32px] flex items-center justify-center text-muted hover:text-ink text-base leading-none rounded-md">×</button>
                </div>
              ))}
              {filteredCities.length === 0 && <p className="text-xs text-muted px-3">{STRINGS[lang].noResults}</p>}
            </div>
            <p className="text-[11px] text-muted mt-3 px-1 leading-relaxed">{STRINGS[lang].deleteLibHint}</p>
          </div>
        </div>
      )}

      {showTagLib && (
        <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-4" onClick={() => setShowTagLib(false)}>
          <div className="bg-white/90 backdrop-blur-xl rounded-t-3xl sm:rounded-3xl p-5 w-full max-w-xs shadow-card" onClick={(e) => e.stopPropagation()}>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mb-3">{STRINGS[lang].tagLibrary}</p>
            <input value={libSearch} onChange={(e) => setLibSearch(e.target.value)} placeholder={STRINGS[lang].searchPh} className="w-full bg-white/70 border border-ink/20 rounded-md px-3 py-2 text-sm outline-none mb-3" />
            <div className="max-h-48 overflow-y-auto space-y-1">
              {filteredTags.map((t) => (
                <div key={t} className="flex items-center gap-1">
                  <button onClick={() => { if (!form.tags.includes(t)) setForm({ ...form, tags: [...form.tags, t] }); setShowTagLib(false); }} className="flex-1 min-w-0 text-left px-3 py-2 text-sm hover:bg-white/70 rounded-md truncate">{t}</button>
                  <button type="button" aria-label={STRINGS[lang].deleteLibAria} onClick={(e) => { e.stopPropagation(); deleteTagEntry(t); }} className="shrink-0 w-8 h-8 min-w-[32px] min-h-[32px] flex items-center justify-center text-muted hover:text-ink text-base leading-none rounded-md">×</button>
                </div>
              ))}
              {filteredTags.length === 0 && <p className="text-xs text-muted px-3">{STRINGS[lang].noResults}</p>}
            </div>
            <p className="text-[11px] text-muted mt-3 px-1 leading-relaxed">{STRINGS[lang].deleteLibHint}</p>
          </div>
        </div>
      )}
    </div>
  );
}
