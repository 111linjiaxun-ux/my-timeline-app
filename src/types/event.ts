/**
 * event.ts — THE single source of truth for the event model.
 *
 * CLEANED-UP MODEL (Dec 2026 logic整理): one event holds its dates in
 * exactly ONE place, so the form, the month grid, the year page and
 * the category page can never disagree again.
 *
 * - `occurrences`: the list of days the event actually happens — one
 *   row per day. A tour show, a film screening and a pinned exact
 *   date for one year of a yearly event are ALL rows in this list.
 *   A row may span days (endDay/endMonth) for a festival window.
 *   A row may carry film + cinema + hall (Film) or a city (tour).
 *   Rows without a date never land on the grid — they just stay in
 *   the list (e.g. a film announced but not yet scheduled).
 * - `recurrence`: the yearly pattern — months 1-12, only for kind
 *   "yearly". The old `annualMonths` / `annualRange` / `yearDates` /
 *   `tourDates` / `screenings` / `date` / `eventMonth` / `eventYear`
 *   fields are GONE; see `migrateEvent` below for how old saved
 *   events are converted (with a backup first).
 * - `kind` is FIXED by big category + sub-type: Film is one
 *   of FOUR sub-types (theatrical = 院线电影, fan = 影迷活动,
 *   exhibition = 影展, festival = 电影节）; Live has NO
 *   sub-type — Live IS 演唱会 (concerts only); Performance
 *   （表演） is one of TWO (musical = 音乐剧, drama = 话剧）;
 *   Sports / Other have no sub-type. The sub-type fixes the
 *   kind (theatrical/fan = once, exhibition = multi, festival
 *   = yearly; Live / Performance are multi 巡演 or once 单次).
 *   On top of that, ANY category can be a plain event
 *   (kind "note" = 普通事件）: just a title + a date (+ an
 *   optional time) to remember — a movie release, an idol
 *   comeback, a new song, a book launch. No city / venue /
 *   price / attendance: it is not something you attend, it
 *   is something happening that day. It is NOT a Reminder —
 *   no status, no countdown, no ticket mode.
 *   There is no "pending" kind any more: pending is a STATE —
 *   an event with no dated occurrences shows on the 待定 page.
 *   Category only decides what a row asks for (film name +
 *   cinema, or a city) — it never decides how dates are computed.
 * - A film row can be a premiere (`isPremiere`) or a
 *   meet-and-greet (`isMeetup`), each with a `cast` on the
 *   occurrence; a 院线电影 row can also be a group viewing
 *   （观影团， `isGroupViewing` + `organizer`), independent
 *   of the premiere flag. A premiere is NOT a sub-type any
 *   more: it is a 影迷活动 (Film + fan) whose 活动形式 is
 *   首映礼 — the occurrence carries isPremiere + cast. The
 *   event-level `cast` field is the 音乐剧 production cast
 *   (legacy pre-v3 premiere records are moved onto the
 *   occurrence by migration).
 * - Ticket price lives on the occurrence (`price`, free
 *   text): one price per show / per film — a festival's
 *   plain year-date window rows carry no price, the films
 *   under them do. A 音乐剧 production's cast lives on the
 *   event (`cast`), not per show.
 */

/** Kind is FIXED by big category + sub-type: Film is one of
 *  four sub-types (theatrical / fan / exhibition / festival),
 *  Live has no sub-type (Live IS 演唱会）, Performance is one
 *  of twelve (musical / drama / ballet …), Workshop is one
 *  of nine domain sub-types (wsFilm / wsCrafts …), Sports /
 *  Other have no sub-type.
 *  The sub-type fixes the kind (theatrical/fan = once,
 *  exhibition = multi, festival = yearly; Live / Performance
 *  are multi 巡演 or once 单次； Workshop is multi 系列 or
 *  once 单次， never yearly). PLUS the plain event
 *  ("note" = 普通事件）: available in EVERY category, no
 *  sub-type — just a title + a date (+ optional time) to
 *  remember. Pending is not a kind — an event with no dated
 *  occurrences is pending (see isPending below). */
export type EventKind = "once" | "yearly" | "multi" | "note";

export type Attendance = "going" | "offline" | "livestream" | "follow" | "undecided";

/** BIG categories only — 6 of them. Live means CONCERTS
 *  only （演唱会）; 音乐剧 / 话剧 live in their own big
 *  category, Performance （表演）. Workshop （工作坊） is
 *  its own big category, split by domain (film / crafts /
 *  reading …). The old "Premiere" / "Musical" / "Drama"
 *  category values are GONE: a premiere is a 影迷活动
 *  (Film + fan) whose 活动形式 is 首映礼， musical and
 *  drama are Performance sub-types (see SubType +
 *  migrateEvent). */
export type Category = "Film" | "Live" | "Performance" | "Workshop" | "Exhibition" | "Sports" | "Other";

/** Sub-type inside a big category — the single source of
 *  truth for which small kind an event is. Film: theatrical
 *  （院线电影） / fan （影迷活动） / exhibition （影展） /
 *  festival （电影节）; Performance: musical （音乐剧） /
 *  drama （话剧） / ballet （芭蕾） / danceDrama （舞剧） /
 *  modernDance （现代舞） / opera （歌剧） / chineseOpera
 *  （戏曲） / standup （脱口秀） / crosstalk （相声） /
 *  drag （变装秀） / acrobatics （杂技） / classical
 *  （音乐会）; Workshop: split by domain — wsFilm （电影，
 *  incl. festival masterclasses 大师课） / wsPerformance
 *  （表演） / wsCrafts （手工） / wsReading （读书） /
 *  wsPhotography （摄影） / wsWriting （写作） /
 *  wsPainting （绘画） / wsMusic （音乐） / wsOther
 *  （其他）; Live / Sports / Other: no sub-type
 *  (Live IS 演唱会）. */
export type SubType =
  | "theatrical"
  | "fan"
  | "exhibition"
  | "festival"
  | "musical"
  | "drama"
  | "ballet"
  | "danceDrama"
  | "modernDance"
  | "opera"
  | "chineseOpera"
  | "standup"
  | "crosstalk"
  | "drag"
  | "acrobatics"
  | "classical"
  | "wsFilm"
  | "wsPerformance"
  | "wsCrafts"
  | "wsReading"
  | "wsPhotography"
  | "wsWriting"
  | "wsPainting"
  | "wsMusic"
  | "wsOther"
  | "art"
  | "anime"
  | "doujin"
  | "auto"
  | "photo"
  | "design"
  | "book"
  | "stationery"
  | "tech"
  | "heritage"
  | "other";

export const SUB_TYPE_LABELS: Record<SubType, string> = {
  theatrical: "院线电影",
  fan: "影迷活动",
  exhibition: "影展",
  festival: "电影节",
  musical: "音乐剧",
  drama: "话剧",
  ballet: "芭蕾",
  danceDrama: "舞剧",
  modernDance: "现代舞",
  opera: "歌剧",
  chineseOpera: "戏曲",
  standup: "脱口秀",
  crosstalk: "相声",
  drag: "变装秀",
  acrobatics: "杂技",
  classical: "音乐会",
  wsFilm: "电影",
  wsPerformance: "表演",
  wsCrafts: "手工",
  wsReading: "读书",
  wsPhotography: "摄影",
  wsWriting: "写作",
  wsPainting: "绘画",
  wsMusic: "音乐",
  wsOther: "其他",
  art: "艺术展",
  anime: "漫展",
  doujin: "同人展",
  auto: "车展",
  photo: "摄影展",
  design: "设计展",
  book: "书展",
  stationery: "文具手帐展",
  tech: "科技展",
  heritage: "文物展",
  other: "其他",
};

export const SUB_TYPE_LABELS_EN: Record<SubType, string> = {
  theatrical: "Movie",
  fan: "Fan",
  exhibition: "Exhibition",
  festival: "Festival",
  musical: "Musical",
  drama: "Drama",
  ballet: "Ballet",
  danceDrama: "Dance Drama",
  modernDance: "Contemporary Dance",
  opera: "Opera",
  chineseOpera: "Chinese Opera",
  standup: "Stand-up",
  crosstalk: "Crosstalk",
  drag: "Drag",
  acrobatics: "Acrobatics",
  classical: "Classical Concert",
  wsFilm: "Film",
  wsPerformance: "Performance",
  wsCrafts: "Crafts",
  wsReading: "Reading",
  wsPhotography: "Photography",
  wsWriting: "Writing",
  wsPainting: "Painting",
  wsMusic: "Music",
  wsOther: "Other",
  art: "Art",
  anime: "Anime",
  doujin: "Doujin",
  auto: "Auto",
  photo: "Photo",
  design: "Design",
  book: "Book",
  stationery: "Stationery & Journaling",
  tech: "Tech",
  heritage: "Heritage",
  other: "Other",
};

/** Sub-types per big category — drives the form's sub-type
 *  step and the category page's filter chips. */
export const SUB_TYPES_BY_CATEGORY: Record<Category, SubType[]> = {
  Film: ["theatrical", "fan", "exhibition", "festival"],
  Live: [],
  Performance: [
    "musical",
    "drama",
    "ballet",
    "danceDrama",
    "modernDance",
    "opera",
    "chineseOpera",
    "standup",
    "crosstalk",
    "drag",
    "acrobatics",
    "classical",
  ],
  Workshop: [
    "wsFilm",
    "wsPerformance",
    "wsCrafts",
    "wsReading",
    "wsPhotography",
    "wsWriting",
    "wsPainting",
    "wsMusic",
    "wsOther",
  ],
  // 展览 (promoted from the user's custom category
  // 2026-12-10): exhibition flavours. Sub-type is
  // OPTIONAL for 展览 — an event may carry none.
  Exhibition: [
    "art",
    "anime",
    "doujin",
    "auto",
    "photo",
    "design",
    "book",
    "stationery",
    "tech",
    "heritage",
    "other",
  ],
  Sports: [],
  Other: [],
};

/** Performance sub-types whose form carries the event-level
 *  Cast （主演） field: musical / ballet / danceDrama /
 *  opera / chineseOpera. The other Performance sub-types
 *  (drama / modernDance / standup / crosstalk / drag /
 *  acrobatics / classical) have no Cast field. */
export const CAST_SUB_TYPES: SubType[] = ["musical", "ballet", "danceDrama", "opera", "chineseOpera"];

/** Does this sub-type's form show the event-level Cast field? */
export const hasCastField = (subType: SubType | string | undefined): boolean =>
  !!subType && CAST_SUB_TYPES.includes(subType as SubType);

export const subTypeLabel = (s: SubType | string | undefined): string =>
  (s && (SUB_TYPE_LABELS as Record<string, string>)[s]) || "";

export const subTypeLabelEn = (s: SubType | string | undefined): string =>
  (s && (SUB_TYPE_LABELS_EN as Record<string, string>)[s]) || "";

/** The kind each Film sub-type fixes (Live / Performance
 *  keep the 巡演 / 单次 choice, so they have no entry
 *  here). */
export const FILM_SUB_TYPE_KINDS: Record<string, EventKind> = {
  theatrical: "once",
  fan: "once",
  exhibition: "multi",
  festival: "yearly",
};

/** One day (or day-range) the event happens. */
export interface Occurrence {
  day?: number; // 1-31
  month?: number; // 1-12
  year?: number;
  time?: string;
  city?: string;
  /** Per-session venue (Workshop 系列： each session may sit
   *  in its own venue). Unset = the event-level `venue`. */
  venue?: string;
  /** Film only: which film, in which cinema / hall. */
  film?: string;
  cinema?: string;
  hall?: string;
  /** Film only: screening format （规格， e.g. IMAX / 杜比影院 / CINITY). */
  format?: string;
  /** Premiere / meet-and-greet screening: the cast is present.
   *  Only set on film rows （院线电影 / 影展 / 电影节的场次，
   *  或影迷活动的 活动形式）. 首映礼 and 见面会 are mutually
   *  exclusive — a row is one or the other, never both. */
  isPremiere?: boolean;
  /** Meet-and-greet （影迷活动 的活动形式之一）: the cast is
   *  present, but it is a fan meetup rather than a premiere. */
  isMeetup?: boolean;
  cast?: string;
  /** Film rows only: the film's director (free text, filled
   *  by film search or typed). Optional, like cast. */
  director?: string;
  /** Group viewing （观影团）: an organized group screening
   *  (院线电影 only) — a group name / organizer can be noted
   *  in `organizer`. Independent of isPremiere: a group
   *  viewing can also be a premiere. */
  isGroupViewing?: boolean;
  /** The group / organizer behind a 观影团 screening
   *  (e.g. 猫眼观影团 / XX后援会）. */
  organizer?: string;
  /** Ticket price for THIS row (free text, e.g. "380" or
   *  "180–880"). The price lives on the occurrence, so it
   *  follows the thing being ticketed: one price per show /
   *  per film. A festival's plain year-date window rows
   *  carry no price — the films under them do. */
  price?: string;
  /** Range end (festival window, e.g. May 20–29). Same year as the
   *  start, unless endMonth < startMonth — then it is next year. */
  endDay?: number;
  endMonth?: number;
}

/** One line in an event's change-history trace （留痕）.
 *  Structured so the same entry renders in either language:
 *  `kind` picks the sentence template, `from` / `to` carry
 *  the old and new primary dates, `extra` carries the final
 *  year for a discontinuation. Dates in `from` / `to` are
 *  stored language-neutrally as ISO (yyyy-mm-dd, or a range
 *  "yyyy-mm-dd~yyyy-mm-dd") and formatted for display by
 *  the i18n history helper; a seeded rescheduled entry may
 *  carry the stored rescheduledFrom text instead, which the
 *  helper shows as-is. `at` is the ISO date (yyyy-mm-dd)
 *  the change was saved. Entries are append-only: saving
 *  appends detected changes, past entries are never
 *  rewritten or dropped. */
export type HistoryKind =
  | "created"
  | "rescheduled"
  | "cancelled"
  | "restored"
  | "backToPending"
  | "dateChanged"
  | "discontinued";

export interface HistoryEntry {
  at: string;
  kind: HistoryKind;
  from?: string;
  to?: string;
  extra?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  kind: EventKind;
  /** Quick 记录（手机版随手记）：刷社交媒体时先记下来，
   *  不归类、只是提醒自己，之后可转成正式活动。存为
   *  kind "note" + quick true：桌面日历照常以虚线 pill
   *  显示，旧数据/旧备份没有这一项 = 不是 quick。
   *  转正式时清掉这一项（见 Calendar 的 convertQuick）。 */
  quick?: boolean;
  /** Sub-type inside the big category — the single source of
   *  truth for the small kind (Film: theatrical / fan /
   *  exhibition / festival; Performance: musical / drama;
   *  Live / Sports / Other: undefined — Live IS 演唱会）.
   *  Replaces the old `filmSub` flag and the old "Premiere" /
   *  "Musical" / "Drama" category values. */
  subType?: SubType;
  category?: string;
  attendance?: Attendance;
  /** 已参加：用户亲自去过这个活动。打勾后它才会出现
   *  在打卡成就中。和 attendance（计划的参与方式：
   *  参加 / 线下围观 / 线上直播 / 只关注）不是一回事 ——
   *  attendance 是打算怎么参与，attended 是已经去过。
   *  未设置 = 没去过。年度活动不用这一个开关，改按
   *  年份记（见 attendedYears）。 */
  attended?: boolean;
  /** 年度活动按年份记的已参加：去过哪几年，就记哪
   *  几年（例如 [2027]）。只对 kind === "yearly" 有
   *  意义；别的类型用上面那一个 attended 开关。 */
  attendedYears?: number[];
  /** 活动状态：未设置 = 正常；"cancelled" = 已取消（留在
   *  记录里，不再算即将到来的活动，也不产生打卡；日期
   *  照样留着，显示它本来是哪天）；"rescheduled" = 改期
   *  （日期改过，原定日期记在 rescheduledFrom）。 */
  status?: "cancelled" | "rescheduled";
  /** 改期前的原定日期（文字，如 "2026年3月15日"），只在
   *  status === "rescheduled" 时有意义，显示为"原定 X"。 */
  rescheduledFrom?: string;
  /** 改期前的原定日期（结构化 ISO，如 "2026-03-15"，v16）。
   *  月历靠它在原日期格放一个「改期」标记条目；旧数据没有
   *  这一项时从 rescheduledFrom 文字解析（见
   *  rescheduledOriginalDate）。 */
  rescheduledFromDate?: string;
  /** 年度活动最后举办的年份：这一年及以前的记录都留着，
   *  之后不再举办（不出现在之后的月历 / 全年列表 / 打卡
   *  里）。只对 kind === "yearly" 有意义；未设置 = 仍在举办。 */
  lastHeldYear?: number;
  /** 变更记录（留痕）：改期 / 取消 / 改回待定 / 日期变更 /
   *  设为最后一年等变化，在保存时按时间顺序追加，过去的
   *  记录不改不删。显示在编辑表单底部的「记录」区。
   *  未设置 = 还没有记录（旧数据在载入时补一条基线，
   *  见 seedEventHistory）。 */
  history?: HistoryEntry[];
  /** The days this event happens. Empty = pending (no date yet). */
  occurrences: Occurrence[];
  /** Yearly pattern — months 1-12. Only for kind "yearly". */
  recurrence?: number[];
  /** Free text for events with no dates yet, e.g. "May 2026". */
  roughTime?: string;
  /** Event-level cast: the cast of a production — per
   *  production, not per show (a touring production keeps
   *  one cast). Legacy: pre-v3 premiere events stored their
   *  cast here; migration moves it onto the occurrence and
   *  drops it. Written for the CAST_SUB_TYPES Performance
   *  sub-types (musical / ballet / danceDrama / opera /
   *  chineseOpera). */
  cast?: string;
  /** Workshop only: the instructor （讲师） leading the
   *  workshop / masterclass. Event-level — a 系列 keeps one
   *  instructor across its sessions. */
  instructor?: string;
  city?: string;
  venue?: string;
  link?: string;
  notes?: string;
  tags?: string[];
}

export const KIND_LABELS: Record<EventKind, string> = {
  once: "一次",
  yearly: "每年",
  multi: "多场",
  note: "普通事件",
};

export const KIND_LABELS_EN: Record<EventKind, string> = {
  once: "Once",
  yearly: "Yearly",
  multi: "Multi",
  note: "Plain event",
};

/** Pending is a STATE, not a kind: no dated occurrences yet
 *  (and not a yearly event — those live on the 全年 page even
 *  with nothing pinned). Used by the 待定 tab count and page
 *  so they can never disagree. */
export function isPending(ev: { kind?: EventKind; occurrences?: Occurrence[] }): boolean {
  return ev.kind !== "yearly" && datedOccurrences(ev).length === 0;
}

const EN_MONTH_PATTERN =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

function enMonthIndex(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, "");
  const idx = MONTH_NAMES_FULL.findIndex(
    (n) => n.toLowerCase() === w || n.toLowerCase().startsWith(w.slice(0, 3))
  );
  return idx >= 0 ? idx + 1 : 0;
}

/** Read a {year, month} out of a pending event's free-text
 *  rough time, for the month-calendar pending note. Deliberately
 *  conservative — anything it cannot read confidently returns
 *  null and the event stays on the 待定 page only:
 *  - "2027年4月" / "2027年04月" / "2027年4月15日" → {2027, 4}
 *  - "2027-04" / "2027/4" → {2027, 4}
 *  - "April 2027" / "Apr 2027" → {2027, 4}
 *  - ranges take the FIRST month ("2027年4月-5月" → 4)
 *  - month-only ("4月", "April") → the nearest future
 *    occurrence of that month relative to `today`
 *  - year-only ("2027年") or unparseable ("明年春天") → null */
export function roughTimeMonth(
  roughTime: string | undefined,
  today: Date = new Date()
): { year: number; month: number } | null {
  if (!roughTime) return null;
  const text = roughTime.trim();
  if (!text) return null;

  const zhYearMonth = text.match(/(20\d{2})\s*年\s*(1[0-2]|0?[1-9])\s*月/);
  if (zhYearMonth) return { year: Number(zhYearMonth[1]), month: Number(zhYearMonth[2]) };

  // "2027年4-5月" — a range whose first month has no 月 of its own.
  const zhYearRange = text.match(/(20\d{2})\s*年\s*(1[0-2]|0?[1-9])\s*[-~～至]\s*(?:1[0-2]|0?[1-9])\s*月/);
  if (zhYearRange) return { year: Number(zhYearRange[1]), month: Number(zhYearRange[2]) };

  const numYearMonth = text.match(/(20\d{2})\s*[-/.]\s*(1[0-2]|0?[1-9])(?!\d)/);
  if (numYearMonth) return { year: Number(numYearMonth[1]), month: Number(numYearMonth[2]) };

  // "May - June 2027" — an English range takes its first month.
  const enRangeYear = text.match(
    new RegExp(`\\b(${EN_MONTH_PATTERN})\\.?\\s*[-–~]\\s*(?:${EN_MONTH_PATTERN})\\.?\\s+(20\\d{2})\\b`, "i")
  );
  if (enRangeYear) {
    const m = enMonthIndex(enRangeYear[1]);
    if (m >= 1) return { year: Number(enRangeYear[2]), month: m };
  }

  const enMonthYear = text.match(new RegExp(`\\b(${EN_MONTH_PATTERN})\\.?\\s+(20\\d{2})\\b`, "i"));
  if (enMonthYear) {
    const m = enMonthIndex(enMonthYear[1]);
    if (m >= 1) return { year: Number(enMonthYear[2]), month: m };
  }
  const enYearMonth = text.match(new RegExp(`\\b(20\\d{2})\\s+(${EN_MONTH_PATTERN})\\b`, "i"));
  if (enYearMonth) {
    const m = enMonthIndex(enYearMonth[2]);
    if (m >= 1) return { year: Number(enYearMonth[1]), month: m };
  }

  const nearestFuture = (month: number): { year: number; month: number } => {
    const y = today.getFullYear();
    return month >= today.getMonth() + 1 ? { year: y, month } : { year: y + 1, month };
  };

  // "4-5月" — the first month of the range carries no 月.
  // Checked before the plain month-only pattern, which would
  // otherwise read the range's second month ("5月").
  const zhRangeOnly = text.match(/(?<![0-9])(1[0-2]|0?[1-9])\s*[-~～至]\s*(?:1[0-2]|0?[1-9])\s*月/);
  if (zhRangeOnly) return nearestFuture(Number(zhRangeOnly[1]));

  const zhMonthOnly = text.match(/(?<![0-9])(1[0-2]|0?[1-9])\s*月/);
  if (zhMonthOnly) return nearestFuture(Number(zhMonthOnly[1]));

  const enMonthOnly = text.match(new RegExp(`\\b(${EN_MONTH_PATTERN})\\b`, "i"));
  if (enMonthOnly) {
    const m = enMonthIndex(enMonthOnly[1]);
    if (m >= 1) return nearestFuture(m);
  }

  return null;
}

export const CATEGORY_OPTIONS: Category[] = ["Film", "Live", "Performance", "Workshop", "Exhibition", "Sports", "Other"];

/** Chinese display name per BIG category — shown on the
 *  form's Type chips and the category page title (the stored
 *  values stay English, like the gutter words). Live means
 *  CONCERTS only, so its Chinese name is 演唱会 — not 演出
 *  （演出 would collide with 表演）. Unknown / user-typed
 *  labels fall back to themselves. */
export const CATEGORY_LABELS: Record<Category, string> = {
  Film: "电影",
  Live: "演唱会",
  Performance: "表演",
  Workshop: "工作坊",
  Exhibition: "展览",
  Sports: "体育",
  Other: "其他",
};

/** Old category values → big category. Used by migration
 *  (events) and by the saved categories list: premiere was
 *  its own category and is now a 影迷活动 under Film;
 *  musical and drama were their own categories and are now
 *  Performance sub-types. Anything else (incl. user-added
 *  custom categories) passes through unchanged. */
export const BIG_CATEGORY_OF: Record<string, Category> = {
  Film: "Film",
  Live: "Live",
  Performance: "Performance",
  Workshop: "Workshop",
  Exhibition: "Exhibition",
  // 展览 was the user's custom category before its
  // 2026-12-10 promotion to a built-in; stored events
  // and lists carrying the Chinese label normalize to
  // the built-in (display stays 展览 via CATEGORY_LABELS).
  "展览": "Exhibition",
  Sports: "Sports",
  Other: "Other",
  Premiere: "Film",
  Musical: "Performance",
  Drama: "Performance",
};

/** Map an old saved category label to its big category
 *  (case-insensitive). Unknown labels pass through. */
export const normalizeCategoryLabel = (label: string): string => {
  const hit = Object.keys(BIG_CATEGORY_OF).find(
    (k) => k.toLowerCase() === label.trim().toLowerCase()
  );
  return hit ? BIG_CATEGORY_OF[hit] : label.trim();
};

export const categoryLabel = (c: string | undefined): string =>
  (c && (CATEGORY_LABELS as Record<string, string>)[c]) || c || "";

/** Lang-aware big-category name: zh "电影", en "Film"
 *  (custom categories show their own label in both). */
export function categoryLabelLang(c: string | undefined, lang: "zh" | "en"): string {
  if (!c) return "";
  return lang === "zh" ? categoryLabel(c) : c;
}

export const MONTH_NAMES_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const MONTH_NAMES_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** How the user will take part — many events are mark-only. */
export const ATTENDANCE_SUFFIX: Record<Attendance, string> = {
  going: "",
  offline: " · 围观",
  livestream: " · 直播",
  follow: " · 关注",
  undecided: " · 犹豫中",
};

export const ATTENDANCE_SUFFIX_EN: Record<Attendance, string> = {
  going: "",
  offline: " · Watching offline",
  livestream: " · Livestream",
  follow: " · Following",
  undecided: " · Hesitating",
};

/** New events with no dates yet default to 只关注. */
export const defaultAttendance = (ev: { occurrences?: Occurrence[] }): Attendance =>
  (ev.occurrences ?? []).length === 0 ? "follow" : "going";

export const attendanceSuffix = (ev: { attendance?: Attendance }): string =>
  ev.attendance && ev.attendance !== "going" ? ATTENDANCE_SUFFIX[ev.attendance] ?? "" : "";

/** Lang-aware attendance suffix: zh " · 围观" / en " · Watching offline". */
export function attendanceSuffixLang(ev: { attendance?: Attendance }, lang: "zh" | "en"): string {
  if (!ev.attendance || ev.attendance === "going") return "";
  return (lang === "zh" ? ATTENDANCE_SUFFIX : ATTENDANCE_SUFFIX_EN)[ev.attendance] ?? "";
}

/** Every calendar day one occurrence covers, as {year, month, day}.
 *  Ranges spanning months (and Dec→Jan) are expanded; capped at 62
 *  days. An end before the start falls back to the start day only.
 *  A dateless occurrence covers no days. */
export function occurrenceDays(o: Occurrence): { year: number; month: number; day: number }[] {
  if (o.day == null || o.month == null || o.year == null) return [];
  const start = new Date(o.year, o.month - 1, o.day);
  if (o.endDay == null) return [{ year: o.year, month: o.month, day: o.day }];
  const endYear = o.endMonth != null && o.endMonth < o.month ? o.year + 1 : o.year;
  const end = new Date(endYear, (o.endMonth ?? o.month) - 1, o.endDay);
  if (end < start) return [{ year: o.year, month: o.month, day: o.day }];
  const days: { year: number; month: number; day: number }[] = [];
  for (let d = new Date(start); d <= end && days.length < 62; d.setDate(d.getDate() + 1)) {
    days.push({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() });
  }
  return days;
}

/** Does this occurrence fall on the given day? */
export function occurrenceMatches(o: Occurrence, year: number, month: number, day: number): boolean {
  return occurrenceDays(o).some((d) => d.year === year && d.month === month && d.day === day);
}

/** Grid display rule, event-aware: a 展览 (Exhibition)
 *  occurrence with a 展期 range shows its pill ONLY on
 *  the start date — a months-long exhibition must not
 *  fill every cell of its run. Every other category
 *  keeps the plain range rule (pill on every covered
 *  day, e.g. a festival window). */
export function occurrenceMatchesEvent(
  ev: { category?: string },
  o: Occurrence,
  year: number,
  month: number,
  day: number
): boolean {
  if (normalizeCategoryLabel(ev.category ?? "") === "Exhibition") {
    return o.day === day && o.month === month && o.year === year;
  }
  return occurrenceMatches(o, year, month, day);
}

/** 展期 label for a 展览 range occurrence: zh
 *  "展期 7月11日–10月5日", en "Run Jul 11 – Oct 5"
 *  (short month names, spaced dash — the pill's second
 *  line is tight). "" when the occurrence is a single
 *  day (no end, or end == start). */
export function exhibitionRunLabel(o: Occurrence, lang: "zh" | "en"): string {
  if (o.day == null || o.month == null || o.endDay == null) return "";
  const endMonth = o.endMonth ?? o.month;
  if (endMonth === o.month && o.endDay === o.day) return "";
  if (lang === "zh") return `展期 ${occurrenceRangeLabel(o)}`;
  return `Run ${MONTH_NAMES_SHORT[o.month - 1]} ${o.day} – ${MONTH_NAMES_SHORT[endMonth - 1]} ${o.endDay}`;
}

/** Compact Chinese range label, e.g. "5月20日–29日" / "5月28日–6月2日" / "5月20日". */
export function occurrenceRangeLabel(o: Occurrence): string {
  if (o.day == null || o.month == null) return "";
  if (o.endDay != null) {
    if (o.endMonth != null && o.endMonth !== o.month) return `${o.month}月${o.day}日–${o.endMonth}月${o.endDay}日`;
    return `${o.month}月${o.day}日–${o.endDay}日`;
  }
  return `${o.month}月${o.day}日`;
}

/** Lang-aware range label: zh "5月20日–29日", en "May 20–29" /
 *  "May 28–Jun 2" / "May 20". */
export function occurrenceRangeLabelLang(o: Occurrence, lang: "zh" | "en"): string {
  if (lang === "zh") return occurrenceRangeLabel(o);
  if (o.day == null || o.month == null) return "";
  const start = `${MONTH_NAMES_FULL[o.month - 1]} ${o.day}`;
  if (o.endDay != null) {
    if (o.endMonth != null && o.endMonth !== o.month) {
      return `${start}–${MONTH_NAMES_FULL[o.endMonth - 1]} ${o.endDay}`;
    }
    return `${start}–${o.endDay}`;
  }
  return start;
}

/** English date label, e.g. "May 20, 2027". Empty when dateless. */
export function occurrenceDateLabel(o: Occurrence): string {
  if (o.day == null || o.month == null || o.year == null) return "";
  return `${MONTH_NAMES_FULL[o.month - 1]} ${o.day}, ${o.year}`;
}

/** Lang-aware date label: zh "2027年5月20日", en "May 20, 2027". */
export function occurrenceDateLabelLang(o: Occurrence, lang: "zh" | "en"): string {
  if (o.day == null || o.month == null || o.year == null) return "";
  if (lang === "zh") return `${o.year}年${o.month}月${o.day}日`;
  return occurrenceDateLabel(o);
}

/** Dated occurrences, earliest first. */
export function datedOccurrences(ev: { occurrences?: Occurrence[] }): Occurrence[] {
  return (ev.occurrences ?? [])
    .filter((o) => o.day != null && o.month != null && o.year != null)
    .sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || (a.month ?? 0) - (b.month ?? 0) || (a.day ?? 0) - (b.day ?? 0));
}

export function earliestOccurrence(ev: { occurrences?: Occurrence[] }): Occurrence | undefined {
  return datedOccurrences(ev)[0];
}

/** Today's date as an ISO string (yyyy-mm-dd, local time) —
 *  the `at` stamp on a history entry saved right now. */
export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** One occurrence's date as an ISO string: "yyyy-mm-dd", or
 *  "yyyy-mm-dd~yyyy-mm-dd" for a range (festival window).
 *  Undefined when the occurrence has no complete date. */
export function occurrenceIso(o: Occurrence): string | undefined {
  if (o.day == null || o.month == null || o.year == null) return undefined;
  const pad = (n: number) => String(n).padStart(2, "0");
  const start = `${o.year}-${pad(o.month)}-${pad(o.day)}`;
  if (o.endDay == null) return start;
  const days = occurrenceDays(o);
  const last = days[days.length - 1];
  if (!last) return start;
  const end = `${last.year}-${pad(last.month)}-${pad(last.day)}`;
  return end === start ? start : `${start}~${end}`;
}

/** The event's primary date as an ISO string (see
 *  occurrenceIso): the earliest dated occurrence's date.
 *  This is what history entries record as `from` / `to`, so
 *  a date change is detected by comparing primary dates.
 *  Undefined when the event has no dated occurrence. */
export function primaryDateIso(ev: { occurrences?: Occurrence[] }): string | undefined {
  const first = earliestOccurrence(ev);
  return first ? occurrenceIso(first) : undefined;
}

/** The history entries one save should append, comparing the
 *  previously saved event with the event being saved now.
 *  Called at save time only (never per keystroke), so one
 *  save yields at most one entry per detected change:
 *  - a brand-new event: one "created" entry;
 *  - status → 已取消： "cancelled"; 已取消 / 改期 → 正常：
 *    "restored"; status → 改期： "rescheduled" (from = the
 *    old primary date, to = the new primary date);
 *  - dated → dateless （改回待定， or saved with no date after
 *    having one): "backToPending" (from = the old primary
 *    date);
 *  - dated → dated with a different primary date, not
 *    already covered by this save's rescheduled entry:
 *    "dateChanged" (from / to);
 *  - 最后一年 newly set or changed to a year:
 *    "discontinued" (extra = the year). Clearing 最后一年
 *    （不停办） logs nothing.
 *  Unrelated edits (notes, price, …) log nothing. */
export function diffHistoryEntries(
  oldEv: CalendarEvent | undefined,
  newEv: CalendarEvent,
  at: string
): HistoryEntry[] {
  if (!oldEv) return [{ at, kind: "created" }];
  const entries: HistoryEntry[] = [];
  const oldStatus = oldEv.status;
  const newStatus = newEv.status;
  let rescheduledLogged = false;
  if (newStatus === "cancelled" && oldStatus !== "cancelled") {
    entries.push({ at, kind: "cancelled" });
  } else if (newStatus === "rescheduled" && oldStatus !== "rescheduled") {
    entries.push({
      at,
      kind: "rescheduled",
      from: primaryDateIso(oldEv) ?? newEv.rescheduledFrom,
      to: primaryDateIso(newEv),
    });
    rescheduledLogged = true;
  } else if ((oldStatus === "cancelled" || oldStatus === "rescheduled") && newStatus == null) {
    entries.push({ at, kind: "restored" });
  }
  const oldDated = datedOccurrences(oldEv).length;
  const newDated = datedOccurrences(newEv).length;
  if (oldDated > 0 && newDated === 0) {
    entries.push({ at, kind: "backToPending", from: primaryDateIso(oldEv) });
  } else if (oldDated > 0 && newDated > 0 && !rescheduledLogged) {
    const from = primaryDateIso(oldEv);
    const to = primaryDateIso(newEv);
    if (from && to && from !== to) {
      entries.push({ at, kind: "dateChanged", from, to });
    }
  }
  if (newEv.lastHeldYear != null && newEv.lastHeldYear !== oldEv.lastHeldYear) {
    entries.push({ at, kind: "discontinued", extra: String(newEv.lastHeldYear) });
  }
  return entries;
}

/** The event's full history after a save: the previously
 *  saved entries carried forward untouched, plus whatever
 *  this save detected. Past entries are never rewritten. */
export function appendHistory(
  oldEv: CalendarEvent | undefined,
  newEv: CalendarEvent,
  at: string
): HistoryEntry[] {
  return [...(oldEv?.history ?? []), ...diffHistoryEntries(oldEv, newEv, at)];
}

/** The cast to show for an event: the event-level cast first
 *  (a 音乐剧 production's cast, or a legacy pre-v3 premiere
 *  record, moved onto the occurrence by migration),
 *  otherwise the first premiere screening's cast (a festival /
 *  exhibition film, or a 影迷活动 whose 活动形式 is 首映礼）.
 *  Undefined when there is none. */
export function firstPremiereCast(ev: { cast?: string; occurrences?: Occurrence[] }): string | undefined {
  if (ev.cast?.trim()) return ev.cast.trim();
  return ev.occurrences?.find((o) => o.isPremiere && o.cast?.trim())?.cast?.trim();
}

/** Is this event a premiere, or does it contain a premiere
 *  screening? Used for the small "首映" marker on the grid
 *  pill and the category tile. A premiere is NOT a sub-type
 *  any more — it is a 影迷活动 (Film + fan) whose occurrence
 *  has isPremiere, or a premiere screening row (a festival /
 *  exhibition film, or a 院线电影）. The subType / category
 *  checks only cover pre-migration records that haven't been
 *  through loadEvents yet. */
export function isPremiereEvent(ev: { category?: string; subType?: string; occurrences?: Occurrence[] }): boolean {
  return (
    ev.subType === "premiere" ||
    ev.category === "Premiere" ||
    (ev.occurrences ?? []).some((o) => o.isPremiere)
  );
}

/** Is this event a fan activity （影迷活动） — Film with
 *  subType "fan"? 影迷活动 is a sub-type of Film, not its
 *  own category. */
export function isFanActivity(ev: { category?: string; subType?: string }): boolean {
  return ev.category === "Film" && ev.subType === "fan";
}

/** Does this event contain a meet-and-greet (见面会)
 *  screening? Used for the small "见面会" marker on the grid
 *  pill, the pending list and the category tile. */
export function isMeetupEvent(ev: { occurrences?: Occurrence[] }): boolean {
  return (ev.occurrences ?? []).some((o) => o.isMeetup);
}

/** The cast of the first meet-and-greet screening, if any. */
export function firstMeetupCast(ev: { occurrences?: Occurrence[] }): string | undefined {
  return ev.occurrences?.find((o) => o.isMeetup && o.cast?.trim())?.cast?.trim();
}

/** Does this event contain a group-viewing （观影团） screening?
 *  Used for the small "观影团" marker on the grid pill and the
 *  category tile. Only 院线电影 rows can carry it. */
export function isGroupViewingEvent(ev: { occurrences?: Occurrence[] }): boolean {
  return (ev.occurrences ?? []).some((o) => o.isGroupViewing);
}

/** The organizer of the first group-viewing screening, if any
 *  (e.g. 猫眼观影团 / XX后援会）. */
export function firstGroupViewingOrganizer(ev: { occurrences?: Occurrence[] }): string | undefined {
  return ev.occurrences?.find((o) => o.isGroupViewing && o.organizer?.trim())?.organizer?.trim();
}

/** "380" → "¥380"; "¥380" stays; text with no number
 *  ("免费") stays as-is — no stray ¥. */
export function priceWithYen(p: string): string {
  const t = p.trim();
  if (!t || t.includes("¥")) return t;
  return /^\d/.test(t) ? `¥${t}` : t;
}

/** The first number inside a free-text price ("180–880" → 180). */
export function priceNumber(p?: string): number | undefined {
  if (!p) return undefined;
  const m = p.match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : undefined;
}

/** The price line for the category tile. Festival: the first
 *  film's price (the price is per film, not per festival).
 *  Otherwise: the earliest priced occurrence; when several
 *  rows have different numeric prices, the lowest one with
 *  "起". E.g. "票价 ¥380" / "票价 ¥180起" / "票价 ¥180–880". */
export function displayPrice(ev: CalendarEvent): string | undefined {
  return displayPriceLang(ev, "zh");
}

/** Lang-aware price line: zh "票价 ¥380" / "票价 ¥180起",
 *  en "Price ¥380" / "Price from ¥180". */
export function displayPriceLang(ev: CalendarEvent, lang: "zh" | "en"): string | undefined {
  const priced = (ev.occurrences ?? []).filter((o) => o.price?.trim());
  if (priced.length === 0) return undefined;
  const prefix = lang === "zh" ? "票价" : "Price";
  if (ev.category === "Film" && ev.kind === "yearly") {
    const firstFilm = priced.find((o) => o.film?.trim());
    if (firstFilm?.price) return `${prefix} ${priceWithYen(firstFilm.price)}`;
  }
  const key = (o: Occurrence): [number, number, number] => [o.year ?? 9999, o.month ?? 12, o.day ?? 31];
  const sorted = [...priced].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
  });
  const nums = sorted.map((o) => priceNumber(o.price)).filter((n): n is number => n !== undefined);
  if (new Set(nums).size > 1) {
    return lang === "zh" ? `票价 ¥${Math.min(...nums)}起` : `Price from ¥${Math.min(...nums)}`;
  }
  return `${prefix} ${priceWithYen(sorted[0].price ?? "")}`;
}

/** The date line for one event, from its stored data only. */
export function eventDateLabel(ev: CalendarEvent): string {
  return eventDateLabelLang(ev, "zh");
}

/** Lang-aware date line: zh "2027年5月20日 · +2 场" /
 *  "每年 5月、6月" / "每年 · 月份未填" / "日期未定";
 *  en "May 20, 2027 · +2 shows" / "Yearly May, Jun" /
 *  "Yearly · No months set" / "No date yet". */
export function eventDateLabelLang(ev: CalendarEvent, lang: "zh" | "en"): string {
  const dated = datedOccurrences(ev);
  if (dated.length > 0) {
    // A 展览 range （展期） reads as its full run on the
    // tile: "2027年3月1日–5月30日" / "March 1–May 30, 2027".
    if (normalizeCategoryLabel(ev.category ?? "") === "Exhibition" && dated[0].endDay != null) {
      const o = dated[0];
      const run =
        lang === "zh"
          ? `${o.year}年${occurrenceRangeLabel(o)}`
          : `${occurrenceRangeLabelLang(o, "en")}, ${o.year}`;
      if (dated.length > 1) {
        return lang === "zh" ? `${run} · +${dated.length - 1} 场` : `${run} · +${dated.length - 1} shows`;
      }
      return run;
    }
    const label = occurrenceDateLabelLang(dated[0], lang);
    if (dated.length > 1) {
      return lang === "zh" ? `${label} · +${dated.length - 1} 场` : `${label} · +${dated.length - 1} shows`;
    }
    return label;
  }
  if (ev.kind === "yearly") {
    const months = [...(ev.recurrence ?? [])].sort((a, b) => a - b);
    if (months.length > 0) {
      return lang === "zh"
        ? `每年 ${months.map((m) => MONTH_NAMES_FULL[m - 1]).join("、")}`
        : `Yearly ${months.map((m) => MONTH_NAMES_FULL[m - 1]).join(", ")}`;
    }
    return lang === "zh" ? "每年 · 月份未填" : "Yearly · No months set";
  }
  // Dateless (pending state): the free-text rough time, if any.
  return ev.roughTime || (lang === "zh" ? "日期未定" : "No date yet");
}

/** Sort key: earliest real date first; yearly by first month;
 *  dateless (pending) last. */
export function eventSortKey(ev: CalendarEvent): [number, number, number] {
  const dated = datedOccurrences(ev);
  if (dated.length > 0) {
    const f = dated[0];
    return [f.year ?? 9999, f.month ?? 12, f.day ?? 31];
  }
  if (ev.kind === "yearly") {
    const months = [...(ev.recurrence ?? [])].sort((a, b) => a - b);
    return [0, months[0] ?? 12, 1];
  }
  return [9999, 12, 31];
}

/** Occurrences whose days fall in the given year. */
export function yearOccurrences(ev: CalendarEvent, year: number): Occurrence[] {
  return (ev.occurrences ?? []).filter((o) => occurrenceDays(o).some((d) => d.year === year));
}

/** Exact-date label for a yearly event in the viewed year, e.g.
 *  "2027年 5月20日–29日". Undefined when nothing is pinned. */
export function yearOccurrenceLabel(ev: CalendarEvent, year: number): string | undefined {
  return yearOccurrenceLabelLang(ev, year, "zh");
}

/** Lang-aware: zh "2027年 5月20日–29日", en "May 20–29, 2027". */
export function yearOccurrenceLabelLang(
  ev: CalendarEvent,
  year: number,
  lang: "zh" | "en"
): string | undefined {
  const occs = yearOccurrences(ev, year);
  if (occs.length === 0) return undefined;
  if (lang === "zh") {
    const label = `${year}年 ${occurrenceRangeLabel(occs[0])}`;
    return occs.length > 1 ? `${label} · +${occs.length - 1}` : label;
  }
  const label = `${occurrenceRangeLabelLang(occs[0], "en")}, ${year}`;
  return occs.length > 1 ? `${label} · +${occs.length - 1}` : label;
}

/** Months a yearly event effectively occupies in the viewed year:
 *  pinned occurrences' months win over the recurring pattern. */
export function effectiveYearlyMonths(ev: CalendarEvent, year: number): number[] {
  const occs = yearOccurrences(ev, year);
  if (occs.length > 0) {
    const months = new Set<number>();
    for (const o of occs) for (const d of occurrenceDays(o)) months.add(d.month);
    return [...months].sort((a, b) => a - b);
  }
  return [...(ev.recurrence ?? [])].sort((a, b) => a - b);
}

/** A yearly event's occurrence counts only up to its last
 *  held year; other kinds are unaffected. A dateless row
 *  (no year — e.g. a film announced but not yet scheduled)
 *  is kept: it carries info, not a date. */
export function isOccurrenceHeld(ev: { kind?: EventKind; lastHeldYear?: number }, o: Occurrence): boolean {
  if (ev.kind !== "yearly" || ev.lastHeldYear == null) return true;
  return o.year == null || o.year <= ev.lastHeldYear;
}

/** Occurrences that still count for display / check-ins:
 *  a yearly event's rows after its last held year are
 *  dropped; the historical ones stay. */
export function heldOccurrences(ev: CalendarEvent): Occurrence[] {
  if (ev.kind !== "yearly" || ev.lastHeldYear == null) return ev.occurrences ?? [];
  return (ev.occurrences ?? []).filter((o) => isOccurrenceHeld(ev, o));
}

/** Is one occurrence still upcoming — does any day it covers
 *  fall on/after `today`? An ongoing range (started, not yet
 *  ended) counts as upcoming; a dateless row covers no days
 *  and is never upcoming. */
export function isOccurrenceUpcoming(
  o: Occurrence,
  today: { year: number; month: number; day: number }
): boolean {
  return occurrenceDays(o).some(
    (d) =>
      d.year > today.year ||
      (d.year === today.year &&
        (d.month > today.month || (d.month === today.month && d.day >= today.day)))
  );
}

/** The nearest upcoming occurrence of a yearly event, from
 *  `today` forward — what the 全年 page's "只看即将到来"
 *  mode shows for each annual activity, so an activity whose
 *  edition this year has already happened stays listed with
 *  its NEXT date instead of disappearing:
 *  - "date": a specific pinned date/range is the next
 *    occurrence (an ongoing range counts — its first
 *    upcoming day is today). `year`/`month`/`day` are that
 *    first upcoming day, used for grouping and ordering;
 *    the label shows the occurrence's real date/range.
 *  - "month": no pinned date is nearer, so the next
 *    recurrence month from today forward stands in,
 *    projected into this year or a later one.
 *  - "unscheduled": no pinned dates and no recurrence
 *    months to project from — the timing is unknown, so the
 *    activity stays listed under 未填时间段 rather than
 *    vanishing.
 *  Returns null when there is no upcoming occurrence: the
 *  activity is discontinued (lastHeldYear set) and nothing
 *  is left on/before its last held year.
 *
 *  Pinned dates win per year, the same rule as
 *  effectiveYearlyMonths: a year with pinned dates takes
 *  its occurrence months from the pins alone, so the
 *  recurrence projection only speaks for years with
 *  nothing pinned (a finished pinned edition never poses
 *  as the next one, and an unpinned recurrence month in a
 *  pinned year is not an occurrence). The nearest pinned
 *  date and the projection are then compared by
 *  (year, month) and the sooner wins — a far-future pin
 *  loses to a sooner projection (the projected edition
 *  comes first; the pin is a later edition). Pinned dates
 *  after lastHeldYear never count (isOccurrenceHeld).
 *  Display only: the event's data never changes. */
export type NearestYearlyOccurrence =
  | { type: "date"; occurrence: Occurrence; year: number; month: number; day: number }
  | { type: "month"; year: number; month: number }
  | { type: "unscheduled" };

const dayKey = (y: number, m: number, d: number) => y * 10000 + m * 100 + d;

export function nearestYearlyOccurrence(
  ev: CalendarEvent,
  today: { year: number; month: number; day: number }
): NearestYearlyOccurrence | null {
  const todayKey = dayKey(today.year, today.month, today.day);
  const held = heldOccurrences(ev).filter(
    (o) => o.day != null && o.month != null && o.year != null
  );

  // Nearest specific future date: the held occurrence whose
  // first upcoming day is soonest (an ongoing range's first
  // upcoming day is today, so it wins).
  let specific: { occurrence: Occurrence; year: number; month: number; day: number } | null = null;
  for (const o of held) {
    if (!isOccurrenceUpcoming(o, today)) continue;
    const first = occurrenceDays(o).find((d) => dayKey(d.year, d.month, d.day) >= todayKey);
    if (!first) continue;
    if (
      !specific ||
      dayKey(first.year, first.month, first.day) < dayKey(specific.year, specific.month, specific.day)
    ) {
      specific = { occurrence: o, year: first.year, month: first.month, day: first.day };
    }
  }

  // Next recurrence month from today forward. Years with
  // pinned dates are skipped — pinned months win there, so
  // the projection only fills years with nothing pinned.
  const months = [...new Set((ev.recurrence ?? []).filter((m) => m >= 1 && m <= 12))].sort(
    (a, b) => a - b
  );
  let projected: { year: number; month: number } | null = null;
  if (months.length > 0) {
    const pinnedYears = new Set<number>();
    for (const o of held) for (const d of occurrenceDays(o)) pinnedYears.add(d.year);
    for (let y = today.year, guard = 0; guard < 24; y++, guard++) {
      if (ev.lastHeldYear != null && y > ev.lastHeldYear) break;
      if (pinnedYears.has(y)) continue;
      const m = y === today.year ? months.find((mm) => mm >= today.month) : months[0];
      if (m == null) continue;
      projected = { year: y, month: m };
      break;
    }
  }

  if (specific && projected) {
    const specificFirst =
      specific.year < projected.year ||
      (specific.year === projected.year && specific.month <= projected.month);
    return specificFirst
      ? { type: "date", ...specific }
      : { type: "month", year: projected.year, month: projected.month };
  }
  if (specific) return { type: "date", ...specific };
  if (projected) return { type: "month", year: projected.year, month: projected.month };

  // Nothing upcoming can be computed. A discontinued
  // activity whose run is over (its recurrence would land
  // after the last held year, its last held year is already
  // past, or its pinned editions are all finished within
  // the run) has no next occurrence — hide it. A still-
  // running activity with no known next date is
  // unscheduled, not past: it stays listed.
  if (ev.lastHeldYear != null) {
    const recurrenceBlocked = months.length > 0; // projected stayed null only via lastHeldYear
    if (recurrenceBlocked) return null;
    if (ev.lastHeldYear < today.year) return null;
    if (held.length > 0 && ev.lastHeldYear <= today.year) return null;
  }
  return { type: "unscheduled" };
}

/** Label for a nearest upcoming occurrence: zh
 *  "2028年4月16日–18日" / "2028年2月", en
 *  "April 16–18, 2028" / "February 2028". Undefined for
 *  unscheduled (no date to show). */
export function nearestOccurrenceLabelLang(
  n: NearestYearlyOccurrence,
  lang: "zh" | "en"
): string | undefined {
  if (n.type === "date") {
    const o = n.occurrence;
    return lang === "zh"
      ? `${o.year}年${occurrenceRangeLabel(o)}`
      : `${occurrenceRangeLabelLang(o, "en")}, ${o.year}`;
  }
  if (n.type === "month") {
    return lang === "zh" ? `${n.year}年${n.month}月` : `${MONTH_NAMES_FULL[n.month - 1]} ${n.year}`;
  }
  return undefined;
}

/** Shorten an "原定" date text to month/day for the pill's
 *  second line: "2026年3月15日" → "3月15日" (zh),
 *  "March 15, 2026" → "Mar 15" (en). Unparseable text
 *  passes through (the pill truncates it anyway). */
export function shortOriginalDate(text: string, lang: "zh" | "en"): string {
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    return lang === "zh"
      ? `${Number(iso[2])}月${Number(iso[3])}日`
      : `${MONTH_NAMES_SHORT[Number(iso[2]) - 1]} ${Number(iso[3])}`;
  }
  const zh = text.match(/(\d{1,2})月(\d{1,2})日/);
  if (zh) {
    return lang === "zh"
      ? `${zh[1]}月${zh[2]}日`
      : `${MONTH_NAMES_SHORT[Number(zh[1]) - 1]} ${zh[2]}`;
  }
  const en = text.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})/i
  );
  if (en) {
    const m = MONTH_NAMES_FULL.findIndex((n) => n.toLowerCase() === en[1].toLowerCase());
    if (m >= 0) {
      return lang === "zh" ? `${m + 1}月${en[2]}日` : `${MONTH_NAMES_SHORT[m]} ${en[2]}`;
    }
  }
  return text;
}

/** Try to read a month out of a legacy free-text range like
 *  "May - June". Null = not parseable. Only used by migration. */
export function parseMonthFromRange(range?: string): number | null {
  if (!range) return null;
  const lower = range.toLowerCase();
  for (let i = 0; i < 12; i++) {
    if (
      lower.includes(MONTH_NAMES_FULL[i].toLowerCase()) ||
      lower.includes(MONTH_NAMES_SHORT[i].toLowerCase())
    ) {
      return i;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Migration — old shape (eventType / date / tourDates / screenings /
// yearDates / annualMonths / annualRange) → new shape (kind /
// occurrences / recurrence), AND v2: big categories + sub-types
// (old "Premiere" / "Musical" / "Drama" category values and the
// `filmSub` flag → category + subType), AND v3: Live is concerts
// only (musical / drama → Performance), premiere is no longer a
// Film sub-type (→ 影迷活动 with isPremiere on the occurrence).
// The user may never have pasted the v2 zip, so every step
// handles EVERY known shape, idempotently: old category values,
// v2 sub-types, and the current shape all normalize to the same
// result. Returns null when the record is not a usable event at
// all, so the caller can leave it untouched.
// ---------------------------------------------------------------------------

/** Big category + sub-type for one saved event, from its old
 *  category value (and, for Film, its kind / filmSub). Old
 *  category values map to their big category; unknown /
 *  custom categories pass through untouched with no sub-type.
 *  v3 rules: Live has NO sub-type (Live IS 演唱会 — a v2
 *  "concert" sub-type is dropped, "musical" / "drama" move
 *  to Performance); a v2 "premiere" sub-type becomes a
 *  影迷活动 ("fan") — the caller (migrateEvent) also marks
 *  its occurrences isPremiere, since a premiere is now a
 *  fan activity whose 活动形式 is 首映礼. A Film occurrence
 *  with isPremiere does NOT make the event a premiere any
 *  more — a 院线电影 with a premiere screening stays
 *  theatrical. */
export function normalizeEventCategory(ev: {
  category?: unknown;
  kind?: EventKind;
  filmSub?: unknown;
  subType?: unknown;
  occurrences?: Occurrence[];
}): { category?: string; subType?: SubType } {
  const rawCat = typeof ev.category === "string" ? ev.category : undefined;
  if (!rawCat) return { category: undefined, subType: undefined };
  // Old standalone categories → their big category + sub-type.
  // "Premiere" was its own category (pre-v2) and a Film
  // sub-type (v2); in both cases it is now a 影迷活动.
  if (rawCat === "Premiere") return { category: "Film", subType: "fan" };
  if (rawCat === "Musical") return { category: "Performance", subType: "musical" };
  if (rawCat === "Drama") return { category: "Performance", subType: "drama" };
  const big = BIG_CATEGORY_OF[rawCat];
  if (!big) return { category: rawCat, subType: undefined };
  // A plain event (kind "note") has no sub-type in ANY
  // category — it must never inherit one (e.g. a Film
  // release must not come back as 院线电影 on the next load).
  if (ev.kind === "note") return { category: big, subType: undefined };
  // Already normalized (a previous run of this migration):
  // keep a valid sub-type for the big category.
  const existing = typeof ev.subType === "string" ? (ev.subType as SubType) : undefined;
  if (big === "Film" && existing && SUB_TYPES_BY_CATEGORY.Film.includes(existing)) {
    return { category: "Film", subType: existing };
  }
  if (big === "Performance" && existing && SUB_TYPES_BY_CATEGORY.Performance.includes(existing)) {
    return { category: "Performance", subType: existing };
  }
  if (big === "Workshop" && existing && SUB_TYPES_BY_CATEGORY.Workshop.includes(existing)) {
    return { category: "Workshop", subType: existing };
  }
  if (big === "Exhibition") {
    // 展览 sub-type is optional: keep a valid one, never
    // invent a default (a pre-promotion 展览 event like
    // Bilibili World stays sub-type-less until edited).
    return {
      category: "Exhibition",
      subType: existing && SUB_TYPES_BY_CATEGORY.Exhibition.includes(existing) ? existing : undefined,
    };
  }
  if (big === "Film") {
    if (ev.kind === "yearly") return { category: "Film", subType: "festival" };
    if (ev.kind === "multi") return { category: "Film", subType: "exhibition" };
    if (ev.filmSub === "fan") return { category: "Film", subType: "fan" };
    // v2 premiere sub-type → 影迷活动 (the isPremiere flag
    // moves onto the occurrence in migrateEvent).
    if ((existing as string) === "premiere") return { category: "Film", subType: "fan" };
    return { category: "Film", subType: "theatrical" };
  }
  if (big === "Live") {
    // Live has no sub-types any more: a Performance sub-type
    // (v2 "musical" / "drama", or any of the newer ones)
    // moves to Performance, "concert" just drops.
    if (existing && SUB_TYPES_BY_CATEGORY.Performance.includes(existing)) {
      return { category: "Performance", subType: existing };
    }
    return { category: "Live", subType: undefined };
  }
  if (big === "Performance") {
    // A hand-made Performance record with no (valid) sub-type
    // still needs one — default to musical so it never stays
    // invalid and re-triggers migration on every load.
    return { category: "Performance", subType: "musical" };
  }
  if (big === "Workshop") {
    // Same rule as Performance: a Workshop record with no
    // (valid) domain sub-type defaults to 其他 (wsOther).
    return { category: "Workshop", subType: "wsOther" };
  }
  return { category: big, subType: undefined };
}

type OldEvent = {
  id?: unknown;
  title?: unknown;
  eventType?: string;
  date?: unknown;
  eventMonth?: unknown;
  eventYear?: unknown;
  attendance?: Attendance;
  time?: unknown;
  city?: unknown;
  venue?: unknown;
  link?: unknown;
  notes?: unknown;
  category?: unknown;
  tags?: unknown;
  roughTime?: unknown;
  annualRange?: unknown;
  annualMonths?: unknown;
  yearDates?: unknown;
  tourDates?: unknown;
  screenings?: unknown;
};

const asNum = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const asStr = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function migrateEvent(raw: unknown): CalendarEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const old = raw as OldEvent;
  if (typeof old.title !== "string" || !old.title.trim()) return null;
  // Already the new shape — normalize and pass through.
  // Old "pending" kind (a state now, not a kind): dateless
  // events become "multi". Film is NOT forced to "yearly" any
  // more — Film has four sub-types (theatrical / fan /
  // exhibition / festival), and forcing it here would corrupt
  // a 院线电影 / 影展 back into a 电影节 on the next load.
  // Old category values and the `filmSub` flag are normalized
  // to big category + subType (see normalizeEventCategory);
  // `filmSub` is dropped.
  if (typeof (raw as { kind?: unknown }).kind === "string" && Array.isArray((raw as { occurrences?: unknown }).occurrences)) {
    const ev = raw as CalendarEvent & { kind?: string; filmSub?: unknown };
    const rawKind = ev.kind;
    let kind: EventKind;
    if (rawKind !== "once" && rawKind !== "yearly" && rawKind !== "multi" && rawKind !== "note") {
      kind = "multi";
    } else {
      kind = rawKind;
    }
    const norm = normalizeEventCategory(ev);
    const { filmSub: _dropped, ...rest } = ev as CalendarEvent & { filmSub?: unknown };
    // v2 premiere (Film + subType "premiere", or the old
    // standalone category "Premiere") is now a 影迷活动
    // whose 活动形式 is 首映礼： the occurrences get the
    // isPremiere flag, and the event-level cast (if any)
    // moves onto the first occurrence so the form still
    // shows it (the form reads cast from the occurrence
    // now, not from the event).
    const wasPremiere = (ev.subType as string) === "premiere" || ev.category === "Premiere";
    let occurrences = ev.occurrences ?? [];
    let cast = (rest as CalendarEvent).cast;
    if (wasPremiere) {
      occurrences = occurrences.map((o) => ({ ...o, isPremiere: true }));
      if (cast?.trim() && occurrences.length > 0 && !occurrences[0].cast?.trim()) {
        occurrences = [{ ...occurrences[0], cast: cast.trim() }, ...occurrences.slice(1)];
      }
      cast = undefined;
    }
    // 年度活动按年份记已参加：一个年度活动带着旧的单个
    // attended 开关（还没有 attendedYears）进来，就把
    // attendedYears 记成所有有日期的年份，保留旧意思
    // （“每年都去了”）；单个开关之后对年度活动不再起
    // 作用（见 checkins.ts）。
    let attendedYears = (ev as CalendarEvent).attendedYears;
    if (kind === "yearly" && (ev as CalendarEvent).attended === true && (!attendedYears || attendedYears.length === 0)) {
      const years = [...new Set(occurrences.map((o) => o.year).filter((y): y is number => y != null))].sort((a, b) => a - b);
      attendedYears = years.length > 0 ? years : undefined;
    }
    return {
      ...(rest as CalendarEvent),
      occurrences,
      kind,
      category: norm.category,
      subType: norm.subType,
      cast,
      attendedYears,
    };
  }

  const now = new Date();
  const occurrences: Occurrence[] = [];
  const push = (o: Occurrence) => {
    // Drop exact duplicates (a confirmed date + the same screening day).
    const key = JSON.stringify(o);
    if (!occurrences.some((x) => JSON.stringify(x) === key)) occurrences.push(o);
  };

  // Tour shows → occurrences (event-level time applies to each show).
  if (Array.isArray(old.tourDates)) {
    for (const s of old.tourDates as Record<string, unknown>[]) {
      if (!s || typeof s !== "object") continue;
      const day = asNum(s.date);
      const month = asNum(s.month);
      const year = asNum(s.year);
      if (day == null || month == null || year == null) continue;
      push({ day, month, year, city: asStr(s.city), time: asStr(old.time) });
    }
  }
  // Film screenings → occurrences (film / cinema / hall kept).
  if (Array.isArray(old.screenings)) {
    for (const s of old.screenings as Record<string, unknown>[]) {
      if (!s || typeof s !== "object") continue;
      push({
        day: asNum(s.day),
        month: asNum(s.month),
        year: asNum(s.year),
        time: asStr(s.time),
        film: asStr(s.film),
        cinema: asStr(s.cinema),
        hall: asStr(s.hall),
      });
    }
  }
  // Annual pinned year dates → occurrences (ranges kept via endDay/endMonth).
  if (Array.isArray(old.yearDates)) {
    for (const yd of old.yearDates as Record<string, unknown>[]) {
      if (!yd || typeof yd !== "object") continue;
      const year = asNum(yd.year);
      const startMonth = asNum(yd.startMonth);
      const startDay = asNum(yd.startDay);
      if (year == null || startMonth == null || startDay == null) continue;
      push({ day: startDay, month: startMonth, year, endDay: asNum(yd.endDay), endMonth: asNum(yd.endMonth) });
    }
  }
  // Confirmed single date → one occurrence. Pre-migration events
  // only stored a day number — they used to be given the current
  // month/year on load; keep that so they don't disappear.
  if (old.eventType === "confirmed" && typeof old.date === "number") {
    push({
      day: old.date,
      month: asNum(old.eventMonth) ?? now.getMonth() + 1,
      year: asNum(old.eventYear) ?? now.getFullYear(),
      time: asStr(old.time),
    });
  }

  const datedCount = occurrences.filter((o) => o.day != null && o.month != null && o.year != null).length;
  // No "pending" kind any more: a dateless event is "multi"
  // (it shows on the 待定 page until dates are added).
  let kind: EventKind;
  if (old.eventType === "rumor") kind = "multi";
  else if (old.eventType === "tour") kind = "multi";
  else if (old.eventType === "annual") kind = "yearly";
  else if (old.eventType === "confirmed") kind = datedCount >= 2 ? "multi" : "once";
  else kind = occurrences.length > 0 ? "once" : "multi";

  let recurrence: number[] | undefined;
  if (old.eventType === "annual") {
    if (Array.isArray(old.annualMonths) && old.annualMonths.length > 0) {
      recurrence = [...(old.annualMonths as number[])].filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
    } else {
      const m = parseMonthFromRange(asStr(old.annualRange));
      if (m !== null) recurrence = [m + 1];
    }
  }

  const norm = normalizeEventCategory({
    category: asStr(old.category),
    kind,
    occurrences,
  });
  // A pre-v2 standalone premiere (category "Premiere") is now
  // a 影迷活动 whose 活动形式 is 首映礼 — its rows get the
  // isPremiere flag (normalizeEventCategory already gave it
  // subType "fan").
  const occurrencesOut =
    asStr(old.category) === "Premiere"
      ? occurrences.map((o) => ({ ...o, isPremiere: true }))
      : occurrences;
  return {
    id: typeof old.id === "string" && old.id ? old.id : Date.now().toString(),
    title: old.title.trim(),
    kind,
    category: norm.category,
    subType: norm.subType,
    attendance: old.attendance,
    occurrences: occurrencesOut,
    recurrence,
    roughTime: asStr(old.roughTime),
    city: asStr(old.city),
    venue: asStr(old.venue),
    link: asStr(old.link),
    notes: asStr(old.notes),
    tags: Array.isArray(old.tags) ? (old.tags as string[]) : undefined,
  };
}

/** Migrate a whole saved array. Returns null if the input is not an
 *  array at all, or if any item fails to migrate — the caller must
 *  then leave the stored data untouched. */
export function migrateEvents(raw: unknown): CalendarEvent[] | null {
  if (!Array.isArray(raw)) return null;
  const out: CalendarEvent[] = [];
  for (const item of raw) {
    const migrated = migrateEvent(item);
    if (!migrated) return null;
    out.push(migrated);
  }
  return out;
}

/** Does this saved array still use the old shape — or a kind
 *  that no longer exists ("pending"), an old category value
 *  ("Premiere" / "Musical" / "Drama"), the dropped `filmSub`
 *  flag, a v2 sub-type that no longer exists ("premiere" /
 *  "concert"), or an event whose sub-type doesn't fit its
 *  big category (Film needs one of four; Performance needs
 *  musical / drama; Live / Sports / Other need none)? Any of
 *  those runs through migrateEvent, which normalizes them
 *  (with the backup first). */
export function needsMigration(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false;
  return raw.some((item) => {
    if (item == null || typeof item !== "object") return false;
    const kind = (item as { kind?: unknown }).kind;
    if (typeof kind !== "string") return true;
    if (kind !== "once" && kind !== "yearly" && kind !== "multi" && kind !== "note") return true;
    // A plain event (kind "note") has no sub-type in any
    // category — a valid note never needs migration, whatever
    // its (absent) sub-type is.
    if (kind === "note") return false;
    // 年度活动按年份记已参加（见 migrateEvent）：一个
    // 年度活动带着旧的单个 attended 开关、还没有
    // attendedYears，就要跑一次迁移。
    if (kind === "yearly" && (item as { attended?: unknown }).attended === true) {
      const ay = (item as { attendedYears?: unknown }).attendedYears;
      if (!Array.isArray(ay) || ay.length === 0) return true;
    }
    const cat = (item as { category?: unknown }).category;
    if (typeof cat === "string" && (cat === "Premiere" || cat === "Musical" || cat === "Drama")) return true;
    if ("filmSub" in item) return true;
    if (typeof cat === "string") {
      const big = BIG_CATEGORY_OF[cat];
      const st = (item as { subType?: unknown }).subType;
      if (big === "Film" && (typeof st !== "string" || !SUB_TYPES_BY_CATEGORY.Film.includes(st as SubType))) return true;
      if (big === "Live" && st !== undefined) return true;
      if (big === "Performance" && (typeof st !== "string" || !SUB_TYPES_BY_CATEGORY.Performance.includes(st as SubType))) return true;
      if (big === "Workshop" && (typeof st !== "string" || !SUB_TYPES_BY_CATEGORY.Workshop.includes(st as SubType))) return true;
      // 展览： sub-type optional — only a present-but-invalid
      // one needs migration (to drop it); unset is valid.
      if (big === "Exhibition" && st !== undefined && !SUB_TYPES_BY_CATEGORY.Exhibition.includes(st as SubType)) return true;
      if ((big === "Sports" || big === "Other") && st !== undefined) return true;
    }
    return false;
  });
}

/** Parse a stored date text back to an ISO date, for the
 *  history seeding below: rescheduledFrom was written by
 *  occurrenceDateLabelLang as "2026年3月15日" (zh) or
 *  "March 15, 2026" (en). Returns the text unchanged when
 *  it matches neither shape (the history renderer shows
 *  non-ISO values as-is). */
export function parseDateTextToIso(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const t = text.trim();
  const pad = (n: number) => String(n).padStart(2, "0");
  const zh = t.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
  if (zh) return `${zh[1]}-${pad(Number(zh[2]))}-${pad(Number(zh[3]))}`;
  const en = t.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
  if (en) {
    const m = MONTH_NAMES_FULL.findIndex((name) => name.toLowerCase() === en[1].toLowerCase());
    if (m >= 0) return `${en[3]}-${pad(m + 1)}-${pad(Number(en[2]))}`;
  }
  return t;
}

/** 改期活动的原日期（结构化）：优先读 rescheduledFromDate
 *  （ISO，v16 起存），旧数据从 rescheduledFrom 文字解析。
 *  解析不出 / 不是改期状态 → undefined，月历就不放原日期
 *  标记条目（旧的自由文字原定日期照常只作文字显示）。 */
export function rescheduledOriginalDate(
  ev: Pick<CalendarEvent, "status" | "rescheduledFrom" | "rescheduledFromDate">
): { year: number; month: number; day: number } | undefined {
  if (ev.status !== "rescheduled") return undefined;
  const iso = ev.rescheduledFromDate?.trim() || parseDateTextToIso(ev.rescheduledFrom);
  const m = iso?.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return { year, month, day };
}

/** 特殊场次标记（v16 用户设计）：首映礼 / 见面会 / 观影团
 *  在月历格、列表标题旁只打一个 * 号，不堆文字；具体是哪
 *  种写在详情 / 列表副行里。 */
export function specialOccurrenceStar(
  occ: Pick<Occurrence, "isPremiere" | "isMeetup" | "isGroupViewing"> | undefined
): string {
  return occ && (occ.isPremiere || occ.isMeetup || occ.isGroupViewing) ? "*" : "";
}

/** Seed a baseline history for an event saved before the
 *  history trace existed (`history === undefined`), so its
 *  记录 is not empty when it already sits in a non-normal
 *  state: 已取消 → one cancelled entry; 改期 → one
 *  rescheduled entry (from = the stored 原定日期， to = the
 *  current primary date); 最后一年 set → one discontinued
 *  entry. A normal-state event gets an empty history.
 *  Seeded entries are dated `at` (the migration date).
 *  Idempotent: an event that already has a history (even an
 *  empty one) is returned unchanged. */
export function seedEventHistory(ev: CalendarEvent, at: string): CalendarEvent {
  if (ev.history !== undefined) return ev;
  const entries: HistoryEntry[] = [];
  if (ev.status === "cancelled") {
    entries.push({ at, kind: "cancelled" });
  }
  if (ev.status === "rescheduled") {
    entries.push({
      at,
      kind: "rescheduled",
      from: parseDateTextToIso(ev.rescheduledFrom),
      to: primaryDateIso(ev),
    });
  }
  if (ev.lastHeldYear != null) {
    entries.push({ at, kind: "discontinued", extra: String(ev.lastHeldYear) });
  }
  return { ...ev, history: entries };
}

/**
 * Load the events from localStorage, migrating old saved data in
 * place. BEFORE writing anything, the untouched old data is saved
 * to `events-v3-backup` (only the first time — an existing backup
 * is never overwritten). If anything fails, the stored data is left
 * exactly as it was and the raw records are returned as-is.
 * Afterwards, events saved before the history trace existed get
 * a seeded baseline history (see seedEventHistory), guarded by
 * a one-time `events-v4-backup` of the pre-seed data.
 */
export function loadEvents(): CalendarEvent[] {
  try {
    const raw = localStorage.getItem("events");
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    let events: CalendarEvent[];
    if (!needsMigration(parsed)) {
      events = parsed as CalendarEvent[];
    } else {
      try {
        if (!localStorage.getItem("events-v3-backup")) {
          localStorage.setItem("events-v3-backup", raw);
        }
      } catch {
        // Backup failing must never block loading.
      }
      const migrated = migrateEvents(parsed);
      if (!migrated) return parsed as unknown as CalendarEvent[];
      try {
        localStorage.setItem("events", JSON.stringify(migrated));
      } catch {
        // Persist failing must never block loading.
      }
      events = migrated;
    }
    if (events.some((e) => e.history === undefined)) {
      try {
        if (!localStorage.getItem("events-v4-backup")) {
          localStorage.setItem("events-v4-backup", raw);
        }
      } catch {
        // Backup failing must never block loading.
      }
      const at = todayIso();
      const seeded = events.map((e) => seedEventHistory(e, at));
      try {
        localStorage.setItem("events", JSON.stringify(seeded));
      } catch {
        // Persist failing must never block loading.
      }
      return seeded;
    }
    return events;
  } catch {
    return [];
  }
}
