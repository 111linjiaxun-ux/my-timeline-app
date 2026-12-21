/**
 * i18n.ts — the SINGLE source of truth for UI language.
 *
 * The language toggle lives in the page header (Home.tsx) and
 * persists under localStorage key "lang" (default "en", as
 * before). Every component reads it through `useLang()`, which
 * subscribes to `app:lang-changed` — the same custom-event
 * pattern as `app:categories-changed` in categories.ts — so a
 * toggle re-renders every visible component immediately, in
 * the same tab. Components rendered via the router
 * (CategoryPage, FootprintsPage) use useLang() too, since
 * they can't receive props from Home.
 *
 * Rules:
 * - STRINGS holds EVERY user-visible UI string, zh + en.
 *   Parameterized strings live in the small helpers below
 *   (they need a month name / count / year).
 * - Bilingual motif headers keep the pattern "primary //
 *   secondary": the primary side follows the toggle, the
 *   secondary side is the other language (e.g. zh mode
 *   "年度活动 // ANNUAL", en mode "ANNUAL ACTIVITIES // 年度活动").
 * - USER DATA is never translated: event titles, city names,
 *   film names, note contents, reminder text, tags, prices.
 *   Only UI chrome goes through here.
 */

import { useEffect, useState } from "react";

export type Lang = "zh" | "en";

export const LANG_KEY = "lang";

/** Same-tab sync: dispatched by setLang() after every change,
 *  so all mounted components re-read immediately.
 *  (`storage` only fires for OTHER tabs.) */
export const LANG_CHANGED_EVENT = "app:lang-changed";

export function getLang(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === "zh" ? "zh" : "en";
  } catch {
    return "en";
  }
}

/** Persist + tell every mounted component to re-read. */
export function setLang(l: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    // Persist failing must never block the UI.
  }
  window.dispatchEvent(new Event(LANG_CHANGED_EVENT));
}

/** Read the current language and re-render on every toggle
 *  (same tab via the custom event, other tabs via `storage`). */
export function useLang(): Lang {
  const [lang, setLangState] = useState<Lang>(() => getLang());
  useEffect(() => {
    const refresh = () => setLangState(getLang());
    window.addEventListener(LANG_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(LANG_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return lang;
}

export const MONTH_NAMES_FULL_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const MONTH_NAMES_SHORT_EN = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** Short month label: zh "5月", en "May". */
export function monthShort(lang: Lang, monthIndex0: number): string {
  return lang === "zh" ? `${monthIndex0 + 1}月` : MONTH_NAMES_SHORT_EN[monthIndex0];
}

/** Full month name: zh "5月", en "May". */
export function monthFull(lang: Lang, monthIndex0: number): string {
  return lang === "zh" ? `${monthIndex0 + 1}月` : MONTH_NAMES_FULL_EN[monthIndex0];
}

/** Weekday header: zh "日/一/二/三/四/五/六", en "Sun/Mon/…". */
export function weekdayShort(lang: Lang, dayIndex0: number): string {
  if (lang === "zh") return ["日", "一", "二", "三", "四", "五", "六"][dayIndex0];
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dayIndex0];
}

/** Full weekday for the day-detail header: zh "周日…周六",
 *  en "Sunday…Saturday". */
export function weekdayFull(lang: Lang, dayIndex0: number): string {
  if (lang === "zh") return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][dayIndex0];
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dayIndex0];
}

/** Month-group header on the 全年 page: zh "3月 · MARCH",
 *  en "MARCH · 3月" (bilingual motif, primary first). */
export function monthGroupHeader(lang: Lang, month1: number): string {
  const full = MONTH_NAMES_FULL_EN[month1 - 1].toUpperCase();
  return lang === "zh" ? `${month1}月 · ${full}` : `${full} · ${month1}月`;
}

/** Month-group header with the year made explicit — the
 *  forward view's next-year groups: zh "2月 · FEBRUARY ·
 *  2028", en "FEBRUARY · 2月 · 2028". */
export function monthGroupHeaderYear(lang: Lang, month1: number, year: number): string {
  const full = MONTH_NAMES_FULL_EN[month1 - 1].toUpperCase();
  return lang === "zh" ? `${month1}月 · ${full} · ${year}` : `${full} · ${month1}月 · ${year}`;
}

/** "等 N 个 ›" / "and N more ›". */
export function andMore(lang: Lang, n: number): string {
  return lang === "zh" ? `等 ${n} 个 ›` : `and ${n} more ›`;
}

/** Annual-note header on the month calendar: zh "每年 // 5月",
 *  en "Yearly // May". */
export function yearlyNoteHeader(lang: Lang, month1: number): string {
  return lang === "zh" ? `每年 // ${month1}月` : `Yearly // ${MONTH_NAMES_FULL_EN[month1 - 1]}`;
}

/** Pending-note header on the month calendar: zh "待定 // 5月",
 *  en "Pending // May" (the label span uppercases it). */
export function pendingNoteHeader(lang: Lang, month1: number): string {
  return lang === "zh" ? `待定 // ${month1}月` : `Pending // ${MONTH_NAMES_FULL_EN[month1 - 1]}`;
}

/** "3 场" / "3 shows" (singular "1 show"). */
export function countShows(lang: Lang, n: number): string {
  if (lang === "zh") return `${n} 场`;
  return n === 1 ? "1 show" : `${n} shows`;
}

/** "N 个标签" / "N tags". */
export function countTags(lang: Lang, n: number): string {
  return lang === "zh" ? `${n} 个标签` : n === 1 ? "1 tag" : `${n} tags`;
}

/** "影片 N 部" / "N films". */
export function countFilms(lang: Lang, n: number): string {
  return lang === "zh" ? `影片 ${n} 部` : n === 1 ? "1 film" : `${n} films`;
}

/** Stats line for the achievements page: zh "去过 12 家影院 ·
 *  8 个场馆 · 6 个城市 · 共打卡 25 次", en "12 cinemas ·
 *  8 venues · 6 cities · 25 check-ins". A zero part is
 *  dropped; an empty line when nothing is counted. */
export function checkinStats(lang: Lang, cinemas: number, venues: number, cities: number, total: number): string {
  const parts: string[] = [];
  if (cinemas > 0) parts.push(lang === "zh" ? `${cinemas} 家影院` : cinemas === 1 ? "1 cinema" : `${cinemas} cinemas`);
  if (venues > 0) parts.push(lang === "zh" ? `${venues} 个场馆` : venues === 1 ? "1 venue" : `${venues} venues`);
  if (cities > 0) parts.push(lang === "zh" ? `${cities} 个城市` : cities === 1 ? "1 city" : `${cities} cities`);
  if (total > 0) parts.push(lang === "zh" ? `共打卡 ${total} 次` : total === 1 ? "1 check-in" : `${total} check-ins`);
  return parts.join(" · ");
}

/** Short stats for the home card: cinemas / venues / cities
 *  only, no total. */
export function checkinStatsShort(lang: Lang, cinemas: number, venues: number, cities: number): string {
  const parts: string[] = [];
  if (cinemas > 0) parts.push(lang === "zh" ? `${cinemas} 家影院` : cinemas === 1 ? "1 cinema" : `${cinemas} cinemas`);
  if (venues > 0) parts.push(lang === "zh" ? `${venues} 个场馆` : venues === 1 ? "1 venue" : `${venues} venues`);
  if (cities > 0) parts.push(lang === "zh" ? `${cities} 个城市` : cities === 1 ? "1 city" : `${cities} cities`);
  return parts.join(" · ");
}

/** Stats line for the compendium page: cinemas / venues /
 *  cities / countries / formats collected / total visits.
 *  A zero part is dropped. */
export function compendiumStats(
  lang: Lang,
  s: { cinemas: number; venues: number; cities: number; countries: number; specs: number; total: number }
): string {
  const parts: string[] = [];
  if (s.cinemas > 0) parts.push(lang === "zh" ? `${s.cinemas} 家影院` : s.cinemas === 1 ? "1 cinema" : `${s.cinemas} cinemas`);
  if (s.venues > 0) parts.push(lang === "zh" ? `${s.venues} 个场馆` : s.venues === 1 ? "1 venue" : `${s.venues} venues`);
  if (s.cities > 0) parts.push(lang === "zh" ? `${s.cities} 个城市` : s.cities === 1 ? "1 city" : `${s.cities} cities`);
  if (s.countries > 0) parts.push(lang === "zh" ? `${s.countries} 个国家` : s.countries === 1 ? "1 country" : `${s.countries} countries`);
  if (s.specs > 0) parts.push(lang === "zh" ? `${s.specs} 种规格` : s.specs === 1 ? "1 format" : `${s.specs} formats`);
  if (s.total > 0) parts.push(lang === "zh" ? `共打卡 ${s.total} 次` : s.total === 1 ? "1 check-in" : `${s.total} check-ins`);
  return parts.join(" · ");
}

/** Hint under the compendium stats while some entries
 *  still await a cinema / venue name. */
export function needsVenueHint(lang: Lang, n: number): string {
  return lang === "zh"
    ? `有 ${n} 张卡片尚未填写影院或场馆，点击卡片即可填写。`
    : n === 1
      ? "1 card still needs a cinema or venue. Tap the card to fill one in."
      : `${n} cards still need a cinema or venue. Tap a card to fill one in.`;
}

/** "已收集 3/12" / "3/12 collected" (group-header
 *  progress). */
export function collectedOf(lang: Lang, n: number, m: number): string {
  return lang === "zh" ? `已收集 ${n}/${m}` : `${n}/${m} collected`;
}

/** Filter result line: zh "共 42 条 · 已收集 5 条 ·
 *  即将前往 2 条", en "42 entries · 5 collected ·
 *  2 upcoming". The upcoming part drops at zero. */
export function resultCount(
  lang: Lang,
  total: number,
  collected: number,
  upcoming = 0
): string {
  if (lang === "zh") {
    return (
      `共 ${total} 条 · 已收集 ${collected} 条` +
      (upcoming > 0 ? ` · 即将前往 ${upcoming} 条` : "")
    );
  }
  const entries = total === 1 ? "1 entry" : `${total} entries`;
  return (
    `${entries} · ${collected} collected` +
    (upcoming > 0 ? ` · ${upcoming} upcoming` : "")
  );
}

/** Stats line for one venue collection page: 已收集
 *  X/总数 · 即将前往 N · cities · countries · visits
 *  (the cinema page also carries its format count).
 *  The collected part always shows; other zero parts
 *  drop. */
export function venueCollectionStats(
  lang: Lang,
  s: {
    collected: number;
    total: number;
    upcoming: number;
    cities: number;
    countries: number;
    specs: number;
    visits: number;
  },
  unit: "cinema" | "venue"
): string {
  const parts: string[] = [
    lang === "zh"
      ? `已收集 ${s.collected}/${s.total} ${unit === "cinema" ? "家影院" : "个场馆"}`
      : `${s.collected}/${s.total} ${unit === "cinema" ? "cinemas" : "venues"} collected`,
  ];
  if (s.upcoming > 0) {
    parts.push(lang === "zh" ? `即将前往 ${s.upcoming}` : `${s.upcoming} upcoming`);
  }
  if (s.cities > 0) parts.push(lang === "zh" ? `${s.cities} 个城市` : s.cities === 1 ? "1 city" : `${s.cities} cities`);
  if (s.countries > 0) parts.push(lang === "zh" ? `${s.countries} 个国家` : s.countries === 1 ? "1 country" : `${s.countries} countries`);
  if (s.specs > 0) parts.push(lang === "zh" ? `${s.specs} 种规格` : s.specs === 1 ? "1 format" : `${s.specs} formats`);
  if (s.visits > 0) parts.push(lang === "zh" ? `共打卡 ${s.visits} 次` : s.visits === 1 ? "1 check-in" : `${s.visits} check-ins`);
  return parts.join(" · ");
}

/** One hub entry's line: zh "已收集 3/1992 · 即将前往
 *  2 · 12 个城市", en "3/1992 collected · 2 upcoming ·
 *  12 cities". */
export function hubStats(
  lang: Lang,
  s: { collected: number; total: number; upcoming: number; cities: number }
): string {
  const parts: string[] = [
    lang === "zh" ? `已收集 ${s.collected}/${s.total}` : `${s.collected}/${s.total} collected`,
  ];
  if (s.upcoming > 0) {
    parts.push(lang === "zh" ? `即将前往 ${s.upcoming}` : `${s.upcoming} upcoming`);
  }
  parts.push(lang === "zh" ? `${s.cities} 个城市` : s.cities === 1 ? "1 city" : `${s.cities} cities`);
  return parts.join(" · ");
}

/** Stage / live venue type label: the stored type is
 *  its Chinese canonical string; English mode maps
 *  the presets (Livehouse reads the same). Unknown
 *  types show as-is (user data is never translated). */
export function venueTypeLabel(lang: Lang, type: string): string {
  if (lang === "zh") return type;
  switch (type) {
    case "大剧院":
      return "Grand Theatre";
    case "音乐厅":
      return "Concert Hall";
    case "小剧场":
      return "Small Theatre";
    case "戏曲剧场":
      return "Chinese Opera Theatre";
    case "演艺中心":
      return "Performing Arts Centre";
    case "剧场":
      return "Theatre";
    case "体育场":
      return "Stadium";
    case "体育馆":
      return "Arena";
    case "赛车场":
      return "Circuit";
    case "网球中心":
      return "Tennis Centre";
    case "水上中心":
      return "Aquatics Centre";
    case "冰雪场馆":
      return "Winter Venue";
    case "其他场馆":
      return "Other Venue";
    case "俱乐部":
      return "Club";
    case "剧场型场馆":
      return "Theatre-style Venue";
    case "会展中心":
      return "Convention Centre";
    case "展览馆":
      return "Exhibition Hall";
    case "博物馆":
      return "Museum";
    case "美术馆":
      return "Art Museum";
    case "其他":
      return "Other";
    default:
      return type;
  }
}

/** 规模 tier label (keys from cinemaCatalogue's
 *  LIVE_SCALE_KEYS / STAGE_SCALE_KEYS). */
export function scaleLabel(lang: Lang, key: string): string {
  switch (key) {
    case "live-10k":
      return lang === "zh" ? "万人级" : "10,000+";
    case "live-1k":
      return lang === "zh" ? "千人级" : "1,000–9,999";
    case "live-100":
      return lang === "zh" ? "百人级" : "Under 1,000";
    case "stage-large":
      return lang === "zh" ? "大型" : "Large (1,500+)";
    case "stage-medium":
      return lang === "zh" ? "中型" : "Medium (500–1,499)";
    case "stage-small":
      return lang === "zh" ? "小型" : "Small (<500)";
    case "sports-50k":
      return lang === "zh" ? "5万级" : "50,000+";
    case "sports-10k":
      return lang === "zh" ? "万级" : "10,000–49,999";
    case "sports-small":
      return lang === "zh" ? "万人以下" : "Under 10,000";
    case "exh-200k":
      return lang === "zh" ? "20万㎡以上" : "200,000㎡+";
    case "exh-100k":
      return lang === "zh" ? "10万–20万㎡" : "100,000–199,999㎡";
    case "exh-50k":
      return lang === "zh" ? "5万–10万㎡" : "50,000–99,999㎡";
    case "exh-10k":
      return lang === "zh" ? "1万–5万㎡" : "10,000–49,999㎡";
    case "exh-small":
      return lang === "zh" ? "1万㎡以下" : "Under 10,000㎡";
    default:
      return key;
  }
}

/** Exhibition-area chip: "400,000㎡" in both
 *  languages (the exhibition book's 规模 value). */
export function areaLabel(lang: Lang, area: number): string {
  void lang;
  return `${area.toLocaleString("en-US")}㎡`;
}

/** Capacity chip: zh "1,800座", en "1,800 seats". */
export function capacityLabel(lang: Lang, capacity: number): string {
  const n = capacity.toLocaleString("en-US");
  return lang === "zh" ? `${n}座` : `${n} seats`;
}

/** Stats line for the catalogue page: collected over
 *  the catalogue total, then cities / countries /
 *  formats collected and total visits. The collected
 *  part always shows (even 0); other zero parts drop. */
export function catalogueStats(
  lang: Lang,
  s: { collected: number; total: number; cities: number; countries: number; specs: number; visits: number }
): string {
  const parts: string[] = [
    lang === "zh"
      ? `已收集 ${s.collected}/${s.total} 家影院`
      : `${s.collected}/${s.total} cinemas collected`,
  ];
  if (s.cities > 0) parts.push(lang === "zh" ? `${s.cities} 个城市` : s.cities === 1 ? "1 city" : `${s.cities} cities`);
  if (s.countries > 0) parts.push(lang === "zh" ? `${s.countries} 个国家` : s.countries === 1 ? "1 country" : `${s.countries} countries`);
  if (s.specs > 0) parts.push(lang === "zh" ? `${s.specs} 种规格` : s.specs === 1 ? "1 format" : `${s.specs} formats`);
  if (s.visits > 0) parts.push(lang === "zh" ? `共打卡 ${s.visits} 次` : s.visits === 1 ? "1 check-in" : `${s.visits} check-ins`);
  return parts.join(" · ");
}

/** "5 家影院" / "5 cinemas" (group-header counts). */
export function cinemaCount(lang: Lang, n: number): string {
  return lang === "zh" ? `${n} 家影院` : n === 1 ? "1 cinema" : `${n} cinemas`;
}

/** "5 个" / "5 entries" (group-header counts). */
export function entryCount(lang: Lang, n: number): string {
  return lang === "zh" ? `${n} 个` : n === 1 ? "1 entry" : `${n} entries`;
}

/** Cinema type label from its canonical key
 *  (independent / chain / archive / gt / other). */
export function cinemaTypeLabel(lang: Lang, key: string): string {
  switch (key) {
    case "independent":
      return lang === "zh" ? "独立" : "Independent";
    case "chain":
      return lang === "zh" ? "连锁" : "Chain";
    case "archive":
      return lang === "zh" ? "资料馆" : "Film Archive";
    case "gt":
      return "GT";
    case "other":
      return lang === "zh" ? "其他" : "Other";
    default:
      return key;
  }
}

/** Format label: brand presets (CINITY, LUXE, IMAX GT…)
 *  read the same in both languages; the Chinese-named
 *  presets translate in English mode. */
export function specLabel(lang: Lang, spec: string): string {
  if (lang !== "en") return spec;
  switch (spec) {
    case "IMAX激光":
      return "IMAX Laser";
    case "IMAX氙灯":
      return "IMAX Xenon";
    case "中国巨幕":
      return "CGS (China Giant Screen)";
    case "激光巨幕":
      return "Laser Giant Screen";
    case "标准":
      return "Standard";
    case "巨幕":
      return "Giant Screen";
    default:
      return spec;
  }
}

/** Country label: known Chinese canonical names
 *  translate in English mode; user-typed countries
 *  show as-is (user data is never translated). */
export function countryLabel(lang: Lang, country: string): string {
  if (lang === "zh") return country;
  switch (country) {
    case "中国":
      return "China";
    case "英国":
      return "United Kingdom";
    case "日本":
      return "Japan";
    case "韩国":
      return "South Korea";
    case "法国":
      return "France";
    case "德国":
      return "Germany";
    case "荷兰":
      return "Netherlands";
    case "葡萄牙":
      return "Portugal";
    case "西班牙":
      return "Spain";
    case "意大利":
      return "Italy";
    case "美国":
      return "United States";
    case "加拿大":
      return "Canada";
    case "澳大利亚":
      return "Australia";
    case "泰国":
      return "Thailand";
    case "新加坡":
      return "Singapore";
    case "丹麦":
      return "Denmark";
    case "俄罗斯":
      return "Russia";
    case "冰岛":
      return "Iceland";
    case "匈牙利":
      return "Hungary";
    case "南非":
      return "South Africa";
    case "印度":
      return "India";
    case "印度尼西亚":
      return "Indonesia";
    case "墨西哥":
      return "Mexico";
    case "奥地利":
      return "Austria";
    case "巴西":
      return "Brazil";
    case "挪威":
      return "Norway";
    case "捷克":
      return "Czechia";
    case "新西兰":
      return "New Zealand";
    case "比利时":
      return "Belgium";
    case "沙特阿拉伯":
      return "Saudi Arabia";
    case "波兰":
      return "Poland";
    case "爱尔兰":
      return "Ireland";
    case "瑞典":
      return "Sweden";
    case "瑞士":
      return "Switzerland";
    case "芬兰":
      return "Finland";
    case "菲律宾":
      return "Philippines";
    case "阿根廷":
      return "Argentina";
    case "阿联酋":
      return "United Arab Emirates";
    case "马来西亚":
      return "Malaysia";
    case "摩纳哥":
      return "Monaco";
    case "巴林":
      return "Bahrain";
    case "阿塞拜疆":
      return "Azerbaijan";
    case "卡塔尔":
      return "Qatar";
    default:
      return country;
  }
}

/** "去过 3 次" / "3 visits" (singular "1 visit"). */
export function visitTimes(lang: Lang, n: number): string {
  if (lang === "zh") return `去过 ${n} 次`;
  return n === 1 ? "1 visit" : `${n} visits`;
}

/** Badge progress: zh "3/5 家影院", en "3/5 cinemas". */
export function badgeCinemas(lang: Lang, cur: number, target: number): string {
  return lang === "zh" ? `${cur}/${target} 家影院` : `${cur}/${target} cinemas`;
}

/** Badge progress: zh "2/3 个城市", en "2/3 cities". */
export function badgeCities(lang: Lang, cur: number, target: number): string {
  return lang === "zh" ? `${cur}/${target} 个城市` : `${cur}/${target} cities`;
}

/** Badge progress: zh "1/3 次首映", en "1/3 premieres". */
export function badgePremieres(lang: Lang, cur: number, target: number): string {
  return lang === "zh" ? `${cur}/${target} 次首映` : `${cur}/${target} premieres`;
}

/** Badge progress: zh "2/5 场演唱会", en "2/5 concerts". */
export function badgeConcerts(lang: Lang, cur: number, target: number): string {
  return lang === "zh" ? `${cur}/${target} 场演唱会` : `${cur}/${target} concerts`;
}

/** Badge progress: zh "0/1 次打卡", en "0/1 check-ins". */
export function badgeCheckins(lang: Lang, cur: number, target: number): string {
  return lang === "zh" ? `${cur}/${target} 次打卡` : `${cur}/${target} check-ins`;
}

/** 常客 progress: zh "最多的一家去了 2 次 / 3 次",
 *  en "Most-visited venue: 2/3 visits". */
export function badgeRegularProgress(lang: Lang, maxVisits: number): string {
  return lang === "zh"
    ? `最多的一家去了 ${maxVisits} 次 / 3 次`
    : `Most-visited venue: ${maxVisits}/3 visits`;
}

/** 连选已选了起点：zh "已选定开始日期 5月28日，请点选结束日期。",
 *  en "Start date selected: May 28. Tap the end date." */
export function rangeStartSet(lang: Lang, month1: number, day: number): string {
  return lang === "zh"
    ? `已选定开始日期 ${month1}月${day}日，请点选结束日期。`
    : `Start date selected: ${MONTH_NAMES_FULL_EN[month1 - 1]} ${day}. Tap the end date.`;
}

/** "查看 5月 ›" / "View May ›". */
export function viewMonth(lang: Lang, month1: number): string {
  return lang === "zh" ? `查看 ${month1}月 ›` : `View ${MONTH_NAMES_FULL_EN[month1 - 1]} ›`;
}

/** "查看 2028年2月 ›" / "View February 2028 ›" — the jump
 *  button when the filtered month falls in another year
 *  (the forward view's next-year months). */
export function viewMonthYear(lang: Lang, year: number, month1: number): string {
  return lang === "zh" ? `查看 ${year}年${month1}月 ›` : `View ${MONTH_NAMES_FULL_EN[month1 - 1]} ${year} ›`;
}

/** Filter line on the 全年 page: zh "只看 5 月的固定活动",
 *  en "Showing only May's fixed activities". */
export function onlyMonth(lang: Lang, month1: number): string {
  return lang === "zh"
    ? `仅显示 ${month1} 月的固定活动`
    : `Showing only ${MONTH_NAMES_FULL_EN[month1 - 1]}'s fixed activities`;
}

/** Filter line with the year: zh "仅显示 2028年2月的固定
 *  活动", en "Showing only February 2028's fixed activities". */
export function onlyMonthYear(lang: Lang, year: number, month1: number): string {
  return lang === "zh"
    ? `仅显示 ${year}年${month1}月的固定活动`
    : `Showing only ${MONTH_NAMES_FULL_EN[month1 - 1]} ${year}'s fixed activities`;
}

/** Empty annual list, one month filtered: zh "5 月没有固定活动，
 *  点「全部」看所有月份的。", en "No fixed activities in May.
 *  Tap “All” to see every month." */
export function annualEmptyMonth(lang: Lang, month1: number): string {
  return lang === "zh"
    ? `${month1} 月暂无固定活动。请点击「全部」查看所有月份。`
    : `No fixed activities in ${MONTH_NAMES_FULL_EN[month1 - 1]}. Tap “All” to see every month.`;
}

/** Empty annual list, one month of another year filtered:
 *  zh "2028年2月暂无固定活动。请点击「全部」查看所有
 *  月份。", en "No fixed activities in February 2028. Tap
 *  “All” to see every month." */
export function annualEmptyMonthYear(lang: Lang, year: number, month1: number): string {
  return lang === "zh"
    ? `${year}年${month1}月暂无固定活动。请点击「全部」查看所有月份。`
    : `No fixed activities in ${MONTH_NAMES_FULL_EN[month1 - 1]} ${year}. Tap “All” to see every month.`;
}

/** Archival date mark for the 记录 log and the form's
 *  catalogue strip: ISO "2026-12-08" → "2026.12.08". A
 *  value that is not an ISO date is shown unchanged. */
export function archivalDate(iso: string | undefined): string {
  if (!iso) return "";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : iso;
}

/** One ISO date ("2027-05-20") as a full date in the UI
 *  language: zh "2027年5月20日", en "May 20, 2027". */
function isoDateText(lang: Lang, iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return lang === "zh"
    ? `${year}年${month}月${day}日`
    : `${MONTH_NAMES_FULL_EN[month - 1]} ${day}, ${year}`;
}

/** A history entry's stored date value as display text.
 *  ISO dates and ISO ranges ("2027-05-20~2027-05-29") are
 *  formatted in the UI language; anything else (a seeded
 *  entry's stored 原定日期 text) is shown as-is. */
export function historyDateText(lang: Lang, value: string | undefined): string {
  if (!value) return "";
  const range = value.match(/^(\d{4}-\d{2}-\d{2})~(\d{4}-\d{2}-\d{2})$/);
  if (!range) return isoDateText(lang, value);
  const [, startIso, endIso] = range;
  const s = startIso.match(/^(\d{4})-(\d{2})-(\d{2})$/)!;
  const e = endIso.match(/^(\d{4})-(\d{2})-(\d{2})$/)!;
  const sy = Number(s[1]), sm = Number(s[2]), sd = Number(s[3]);
  const ey = Number(e[1]), em = Number(e[2]), ed = Number(e[3]);
  if (lang === "zh") {
    if (sy === ey && sm === em) return `${sy}年${sm}月${sd}日–${ed}日`;
    if (sy === ey) return `${sy}年${sm}月${sd}日–${em}月${ed}日`;
    return `${isoDateText(lang, startIso)}–${isoDateText(lang, endIso)}`;
  }
  if (sy === ey && sm === em) return `${MONTH_NAMES_FULL_EN[sm - 1]} ${sd}–${ed}, ${sy}`;
  if (sy === ey) return `${MONTH_NAMES_FULL_EN[sm - 1]} ${sd} – ${MONTH_NAMES_FULL_EN[em - 1]} ${ed}, ${sy}`;
  return `${isoDateText(lang, startIso)} – ${isoDateText(lang, endIso)}`;
}

/** One change-history entry as a sentence in the UI
 *  language (the 记录 log). Missing from / to / extra fall
 *  back to plainer wording rather than leaving a dangling
 *  arrow or blank. */
export function historyEntryText(
  lang: Lang,
  entry: { kind: string; from?: string; to?: string; extra?: string }
): string {
  const s = STRINGS[lang];
  const from = historyDateText(lang, entry.from);
  const to = historyDateText(lang, entry.to);
  switch (entry.kind) {
    case "created":
      return s.histCreated;
    case "cancelled":
      return s.histCancelled;
    case "restored":
      return s.histRestored;
    case "rescheduled":
      if (from && to) return s.histRescheduled.replace("{from}", from).replace("{to}", to);
      if (from) return s.histRescheduledFromOnly.replace("{from}", from);
      if (to) return s.histRescheduledToOnly.replace("{to}", to);
      return s.histRescheduledPlain;
    case "backToPending":
      return from ? s.histBackToPending.replace("{from}", from) : s.histBackToPendingPlain;
    case "dateChanged":
      return from && to
        ? s.histDateChanged.replace("{from}", from).replace("{to}", to)
        : s.histDateChangedPlain;
    case "discontinued":
      return entry.extra
        ? s.histDiscontinued.replace("{extra}", entry.extra)
        : s.histDiscontinuedPlain;
    default:
      return entry.kind;
  }
}

export const STRINGS = {
  zh: {
    // Home header
    timeline: "我的时间线",
    exportBackup: "导出备份",
    importBackup: "导入备份",
    newActivity: "+ 新活动",
    importFailed: "导入失败，请检查备份文件。",
    footprints: "足迹",
    // Backup confirm + errors (backup.ts)
    importConfirm:
      "导入备份将替换当前全部活动、分类、提醒和笔记。建议先点击「导出备份」保存当前数据，再继续操作。\n\n确定导入此备份吗？",
    notJson: "这个文件不是 JSON 格式，无法导入。",
    notBackup: "这个文件不是活动日历的备份文件。",
    wrongVersion: "这个文件不是活动日历的备份文件（版本不对）。",
    noData: "备份文件里没有数据。",
    // Gutter (EventFolders)
    categories: "分类",
    editGutter: "[ + 编辑 ]",
    editCategories: "编辑分类",
    addCategory: "＋ 添加",
    maxCategories: "最多 10 个分类",
    namePlaceholder: "名字",
    englishPlaceholder: "英文名",
    cancel: "取消",
    save: "保存",
    deleteNoteSuffix: "个活动，保存后将移至「其他」",
    annualHeader: "年度活动 // ANNUAL",
    annualHint: "点击月份即筛选该月份固定活动，点击「查看 ›」即跳转至该月月历。「只看即将到来」开启时，每项年度活动显示其最近的下一场日期。",
    annualEmptyAll: "暂无年度活动。如需添加每年固定举办的活动（例如电影节），请新建活动并依次选择类型「电影」与小类「电影节」，再选择其举办月份。",
    upcomingOnly: "只看即将到来",
    upcomingOnlyTitle: "每项年度活动显示其最近的下一场日期",
    annualEmptyUpcoming: "暂无即将到来的年度活动。无下一场日期的年度活动未在此列出；请点击「只看即将到来」查看全部年度活动。",
    allFilter: "全部",
    clearFilter: "× 清除",
    noMonthsSet: "未填时间段",
    filterByMonthTitle: "点击以筛选该月",
    clickToEdit: "点击进行编辑",
    prevYear: "上一年",
    nextYear: "下一年",
    pendingEmpty: "暂无待定活动。已公布但尚未确定日期的活动可先记录于此，日期确定后再补充。",
    pendingPrefix: "待定 · ",
    noDateYet: "未定日期",
    // Month calendar (Calendar)
    prevMonth: "上个月",
    nextMonth: "下个月",
    goToday: "今天",
    viewAllDayEvents: "查看当天全部活动",
    dayNoEvents: "这一天暂无活动。",
    closeDayDetail: "关闭当天详情",
    newEvent: "新建活动",
    editEvent: "编辑活动",
    // Form steps
    stepTitle: "标题",
    stepType: "类型",
    stepKind: "种类",
    stepTime: "时间地点",
    stepFilms: "影片",
    stepDetails: "具体信息",
    stepHistory: "记录",
    // Card sections: edit hint + unset placeholders
    editSectionBtn: "编辑",
    sectionTitleEmpty: "请填写活动名称",
    sectionTypeEmpty: "请选择类型",
    sectionTimeEmpty: "请添加日期",
    sectionFilmsEmpty: "请添加电影",
    sectionDetailsEmpty: "请填写具体信息",
    sectionHistoryEmpty: "暂无记录。活动状态或日期变更后，记录将显示于此。",
    // Change-history entries （留痕）: sentence templates,
    // filled by historyEntryText() below.
    histCreated: "创建活动",
    histCancelled: "已取消",
    histRestored: "恢复正常",
    histRescheduled: "改期：原定 {from} → {to}",
    histRescheduledFromOnly: "改期（原定 {from}）",
    histRescheduledToOnly: "改期至 {to}",
    histRescheduledPlain: "改期",
    histBackToPending: "改回待定（原定 {from}）",
    histBackToPendingPlain: "改回待定",
    histDateChanged: "日期变更：{from} → {to}",
    histDateChangedPlain: "日期变更",
    histDiscontinued: "设为最后一年 {extra}",
    histDiscontinuedPlain: "设为最后一年",
    pendingLabel: "待定",
    annualActivityLabel: "全年活动",
    pendingActivityLabel: "待定活动",
    annualIntentHint: "从全年页添加：这是每年举办的活动，种类已定为每年，下面选举办月份和逐年日期。",
    pendingIntentHint: "从待定页添加：还没定具体日期，下面填大概时间，定了日期再回来补。",
    roughTimeMainLabel: "大概时间",
    roughTimeMainPh: "例如 2027年4月",
    pendingNoDateState: "还没定具体日期",
    pendingPlaceHint: "地点先知道就填，不知道空着。",
    setDateNow: "定具体日期了",
    chooseType: "＋ 选择类型",
    chooseKind: "＋ 选择种类",
    addDate: "＋ 日期",
    addTitle: "＋ 标题",
    addYearlyTime: "＋ 每年重复 + 年份日期",
    addFilm: "＋ 添加电影",
    doubleFeature: "连看",
    filmRowLabel: "片名",
    firstFilmPh: "第一部片名（不填则用标题）",
    firstFilmPhShort: "片名（不填用标题）",
    filmCountLabel: "几部电影",
    filmCountUnit: "部",
    filmCountShrinkConfirm: "减少部数会删掉后面已填的电影，确定吗？",
    specialMarkHint: "* = 首映礼 / 见面会 / 观影团",
    premiereShort: "首映",
    meetupShort: "见面",
    groupViewingShort: "观影团",
    hallShortPh: "影厅",
    addShow: "＋ 添加场次",
    addDetails: "＋ 具体信息",
    newCategory: "＋ 新分类",
    newCategoryNamePh: "新分类名称，例如：展览",
    newCategoryEnPh: "英文名称（可选），例如：Exhibition",
    add: "添加",
    typeHintPrefix: "请选择活动类型（",
    typeHintSuffix: "）。所选类型决定后续表单内容。左侧分类的修改将同步至此。",
    // Kind chips
    kindOnce: "一次",
    kindYearly: "每年",
    kindMulti: "多场",
    kindTour: "巡演",
    kindSingle: "单次",
    kindNote: "普通事件",
    // Time step
    dayPh: "日",
    yearPh: "年",
    cityPh: "城市",
    cinemaPh: "电影院",
    cinemaOrVenuePh: "电影院 / 地点",
    venueSearchCinemaPh: "搜索影院",
    venueSearchVenuePh: "搜索场馆",
    venueSearchCinemaOrVenuePh: "搜索影院 / 地点",
    venueSearchHint: "请输入名称进行搜索。未收录的名称可直接输入。",
    onlineSearch: "联网搜索「{q}」",
    onlineSearching: "正在联网搜索，请稍候。",
    onlineResults: "联网结果",
    onlineError: "联网搜索失败，请检查网络。",
    onlineNoResults: "联网搜索暂无结果。",
    filmSearchHint: "请输入电影名，点击联网搜索可查询导演与主演。",
    tmdbKeySettings: "设置 TMDB Key",
    tmdbKeyHint: "在 themoviedb.org 免费申请 API Key 后填入，电影搜索结果将更完整；未填写时使用 Wikidata 搜索。",
    tmdbKeyPh: "粘贴 TMDB API Key",
    tmdbKeySave: "保存 Key",
    tmdbKeyClear: "清除 Key",
    tmdbKeySaved: "TMDB Key 已保存。",
    tmdbKeyCleared: "TMDB Key 已清除，现使用 Wikidata 搜索。",
    tmdbKeyActive: "当前使用 TMDB 搜索。",
    tmdbKeyInactive: "当前使用 Wikidata 搜索。",
    directorLabel: "导演",
    directorPh: "导演（可选）",
    hallPh: "电影厅",
    formatPh: "规格",
    placeLabel: "地点",
    timeRowLabel: "时间",
    hallOptionalPh: "影厅（可选）",
    priceLabel: "票价",
    pricePh: "例如 380 或 180–880（可选）",
    timePh: "时间",
    timeOptionalPh: "时间（可选）",
    priceOptionalPh: "票价（可选）",
    dayOptionalPh: "日（可选）",
    cityOptionalPh: "城市（可选）",
    filmNamePh: "电影名字",
    premiereToggle: "首映礼 / 见面会",
    eventFormLabel: "活动形式",
    premiere: "首映礼",
    meetup: "见面会",
    premiereMarker: "首映",
    meetupMarker: "见面会",
    groupViewingToggle: "观影团",
    groupViewingMarker: "观影团",
    organizerPh: "观影团组织，例如：猫眼观影团 / XX后援会",
    yearlyMarker: "每年",
    castPh: "Cast，主演：××、××",
    onceKeepsFirst: "一次活动仅保留第一个日期，其余场次将被移除。",
    yearlyRepeat: "每年重复",
    yearlyMonthsLabel: "每年举办月份",
    yearlyMonthsNone: "尚未选择月份。",
    pickMonths: "＋ 选月份",
    yearlyRepeatHint: "无需填写具体日期。多选月份即表示一年内有多个时间段。如需指定某一年的具体日期，请在下方添加。",
    yearDates: "年份日期",
    addYearDates: "＋ 添加年份&日期",
    addYearDateBtn: "+ 加一年日期",
    addShowBtn: "+ 加场",
    addFilmBtn: "+ 加电影",
    noDatePh: "未定日期，例如 2026年5月",
    noDateYetRow: "未填日期",
    roughTimeLabel: "还没定日期",
    roughTimeHint: "如尚未确定具体日期，请在此填写大致时间；仅选择年月而未填写日期时，保存后将按所选年月记录。活动将保存至待定页，日期确定后再补充。",
    filmsStep: "电影",
    showsStep: "场次",
    pickerTitle: "点选日期",
    pickerHeaderHint: "可多选多个日期，或连选一段连续日期。",
    pickerMulti: "多选",
    pickerRange: "连选",
    pickerMultiHint: "点选日期以添加，再次点选以移除。",
    pickerRangeHint: "请先点选开始日期，再点选结束日期，期间日期将一并添加。",
    // Details step
    attendanceLabel: "参与方式",
    attGoing: "参加",
    attOffline: "线下围观",
    attLivestream: "线上直播",
    attFollow: "只关注",
    attendedLabel: "已参加",
    statusLabel: "状态",
    statusNormal: "正常",
    statusCancelled: "已取消",
    statusRescheduled: "改期",
    rescheduledFromLabel: "原日期",
    rescheduledToLabel: "改到",
    rescheduledHint: "原日期格会留一个「改期」标记，新日期正常显示。",
    rescheduledFromPh: "原定 2026年3月15日",
    originally: "原定",
    backToPending: "改回待定",
    lastHeldYearLabel: "最后一年",
    lastHeldYearHint: "请选择该活动最后举办的年份。留空表示仍在举办。",
    stillHeld: "不停办",
    cancelledMarker: "已取消",
    rescheduledMarker: "改期",
    cityLabel: "城市",
    venueLabel: "场馆",
    linkLabel: "链接",
    tagsLabel: "标签",
    notesLabel: "备注",
    // Spec-row field labels (archive-card display rows)
    dateLabel: "日期",
    categoryLabel: "分类",
    subTypeLabel: "小类",
    kindLabel: "种类",
    recurrenceLabel: "重复月份",
    showLabel: "场次",
    addTagPh: "添加标签",
    notesPh: "评价 / 备注",
    castLabel: "Cast",
    castPhDetails: "主演：××、××",
    instructorLabel: "讲师",
    instructorPh: "讲师：××",
    // Form buttons + errors
    deleteBtn: "删除",
    saveBtn: "保存",
    cancelBtn: "取消",
    collapseRow: "收起",
    dragReorderAria: "拖动排序",
    moveUpAria: "上移一行",
    moveDownAria: "下移一行",
    errFilmName: "请为场次填写电影名称。",
    errShowDay: "请为场次填写日期（1–31）。",
    errYearStartDay: "请为具体年份填写开始日期（1–31）。",
    errDayRange: "请输入 1–31 的日期。",
    errEndDayRange: "请输入 1–31 的结束日期。",
    errEndBeforeStart: "结束日期不得早于开始日期。",
    endDateLabel: "结束日期",
    endDateHint: "可选，不填即为单日活动。",
    errFilmNameFirst: "请填写电影名称。",
    errTitle: "请填写活动名称。",
    errCategoryPrefix: "请选择活动类型：",
    errKind: "请选择种类。",
    errOnceDate: "一次活动须填写完整日期（日 + 月 + 年）。",
    errNoteDate: "普通事件须填写一个日期。",
    hasNotes: "有备注",
    errMultiEmpty: "多场活动至少需添加一场。请在下方添加场次后再保存。",
    errPickerOverlap: "所选日期中已有既有日期，请先删除重叠行后再选择。",
    errMaxCategoriesPrefix: "最多 ",
    errMaxCategoriesSuffix: " 个分类",
    eventNamePh: "活动名字",
    // Libraries
    cityLibrary: "城市库",
    tagLibrary: "标签库",
    searchPh: "搜索…",
    noResults: "暂无结果。",
    noVenues: "该城市暂无场馆。",
    venuesInPrefix: "",
    venuesInSuffix: " 的场馆",
    deleteLibHint: "点击 × 可删除保存的选项。已保存活动不受影响。",
    deleteLibAria: "删除该选项",
    // Notes
    notesTitle: "笔记",
    notePh: "请输入笔记内容",
    noteAdd: "添加",
    noteEmpty: "暂无笔记。",
    deleteAria: "删除",
    // Reminders
    remindersTitle: "提醒",
    // Category page
    back: "‹ 返回",
    categoryHeader: "分类",
    eventsWord: "个活动",
    noEventsYet: "该分类暂无活动。",
    pricePrefix: "票价",
    // Footprints page
    footprintsTitle: "足迹",
    footprintsMap: "地图",
    footprintsHint: "可拖动查看，使用 + / − 进行缩放。仅显示标记为已参加的活动。去过的省/州会填成红色。活动名在地图框外的空白背景上，以红线与地点相连，点击名字可打开活动。",
    footprintsEmpty: "暂无已参加的活动。在活动表单中标记「已参加」，活动即会显示于此。",
    regionPresets: {
      world: "全球",
      china: "中国",
      europe: "欧洲",
      uk: "英国",
      usa: "美国",
      japan: "日本",
    },
    zoomIn: "放大",
    zoomOut: "缩小",
    // Venue collections （场馆册 hub + 电影 / 表演 / 演出 pages)
    achievements: "场馆册",
    achievementsTitle: "场馆册",
    achievementsMotif: "场馆册 // VENUES",
    achievementsHint: "点击已收集或即将前往的卡片可打开对应活动的编辑表单；点击「标签」可设置影院的国家、规格与类型。",
    achievementsEmpty: "图鉴已列出可收集的影院。将活动标记为「已参加」（年度活动请按年份标记），去过的影院即会点亮；未来活动将以「即将前往」显示。",
    venuesHint: "请选择一册进入。参加活动后，所去场馆将收集于对应册中；未来活动将以「即将前往」显示。",
    cinemaCollectionTitle: "电影场馆册",
    stageCollectionTitle: "表演场馆册",
    liveCollectionTitle: "演出场馆册",
    sportsCollectionTitle: "体育场馆册",
    exhibitionCollectionTitle: "展览场馆册",
    tabCinema: "电影",
    tabStage: "表演",
    tabLive: "演出",
    tabSports: "体育",
    tabExhibition: "展览",
    venuesBack: "‹ 场馆册",
    otherVenuesTitle: "其他场馆",
    otherVenuesHint: "以下为不归入电影、表演、演出、体育、展览五册的场馆（其他工作坊领域、其他与自定义分类）。点击卡片可打开对应活动的编辑表单。",
    otherVenuesEmpty: "暂无其他场馆。参加其他工作坊领域、其他或自定义分类的活动后，其场馆将显示于此。",
    stageHint: "点击已收集或即将前往的卡片可打开对应活动的编辑表单；点击「标签」可设置场馆的国家、类型与容量。",
    liveHint: "点击已收集或即将前往的卡片可打开对应活动的编辑表单；点击「标签」可设置场馆的国家、类型与容量。",
    sportsHint: "点击已收集或即将前往的卡片可打开对应活动的编辑表单；点击「标签」可设置场馆的国家、类型与容量。",
    exhibitionHint: "点击已收集或即将前往的卡片可打开对应活动的编辑表单；点击「标签」可设置场馆的国家、类型与展览面积。",
    stageEmpty: "图鉴已列出可收集的表演场馆。将表演活动标记为「已参加」，去过的场馆即会点亮；未来活动将以「即将前往」显示。",
    liveEmpty: "图鉴已列出可收集的演出场馆。将演出活动标记为「已参加」，去过的场馆即会点亮；未来活动将以「即将前往」显示。",
    sportsEmpty: "图鉴已列出可收集的体育场馆。将体育活动标记为「已参加」，去过的场馆即会点亮；未来活动将以「即将前往」显示。",
    exhibitionEmpty: "图鉴已列出可收集的展览场馆。将展览活动标记为「已参加」，去过的场馆即会点亮；未来活动将以「即将前往」显示。",
    filterUpcoming: "即将前往",
    upcomingMark: "即将前往",
    upcomingOngoing: "进行中",
    filterScale: "规模",
    filterArea: "展览面积",
    tagCapacity: "容量",
    tagCapacityHint: "请输入座位数；留空表示未标注。",
    tagArea: "展览面积",
    tagAreaHint: "请输入展览面积（㎡）；留空表示未标注。",
    tagTypeHintVenue: "请选择场馆类型，再次点击可取消选择。",
    addVenue: "添加场馆",
    addVenueTitle: "添加场馆",
    addVenueName: "场馆名称",
    addVenueNameHint: "请输入场馆名称。",
    addVenueRequired: "请填写场馆名称与城市。",
    deleteVenue: "删除场馆",
    searchVenue: "搜索场馆",
    stageCollectedEmpty: "尚未收集或即将前往任何表演场馆。请选择状态浏览图鉴。参加表演活动后，所去场馆将收集于此。",
    liveCollectedEmpty: "尚未收集或即将前往任何演出场馆。请选择状态浏览图鉴。参加演出活动后，所去场馆将收集于此。",
    sportsCollectedEmpty: "尚未收集或即将前往任何体育场馆。请选择状态浏览图鉴。参加体育活动后，所去场馆将收集于此。",
    exhibitionCollectedEmpty: "尚未收集或即将前往任何展览场馆。请选择状态浏览图鉴。参加展览活动后，所去场馆将收集于此。",
    cinemaUpcomingEmpty: "暂无即将前往的影院。将未来电影活动的参与方式设为「参加」或「线下围观」后，其影院将显示于此。",
    stageUpcomingEmpty: "暂无即将前往的表演场馆。将未来表演活动的参与方式设为「参加」或「线下围观」后，其场馆将显示于此。",
    liveUpcomingEmpty: "暂无即将前往的演出场馆。将未来演出活动的参与方式设为「参加」或「线下围观」后，其场馆将显示于此。",
    sportsUpcomingEmpty: "暂无即将前往的体育场馆。将未来体育活动的参与方式设为「参加」或「线下围观」后，其场馆将显示于此。",
    exhibitionUpcomingEmpty: "暂无即将前往的展览场馆。将未来展览活动的参与方式设为「参加」或「线下围观」后，其场馆将显示于此。",
    achievementsEmptyNoVenue: "已参加的活动还没有填写影院或场馆。填好影院或场馆后，打卡即会显示于此。",
    achievementsEmptyShort: "暂无打卡记录。",
    achievementsView: "查看 ›",
    ticketWall: "票根墙 // TICKETS",
    badgeWall: "成就徽章 // BADGES",
    achieved: "已达成",
    badgeFirst: "初次打卡",
    badgeCinema5: "影院探索者",
    badgeCinema10: "影院收藏家",
    badgeRegular: "常客",
    badgeCities3: "城市收藏家",
    badgePremiere3: "首映猎人",
    badgeLive5: "演唱会达人",
    compendiumWall: "图鉴 // COMPENDIUM",
    groupByCity: "按城市",
    groupBySpec: "按规格",
    groupByCountry: "按国家",
    groupNoCity: "未填城市",
    groupNoSpec: "未标注规格",
    groupNoCountry: "未标注国家",
    groupOtherVenues: "其他场馆",
    groupNeedsVenue: "待填写",
    groupUntagged: "未标注",
    groupVenue: "场馆",
    needsCinema: "未填影院 · 点击填写",
    needsVenue: "未填场馆 · 点击填写",
    tagEdit: "标签",
    tagEditorTitle: "编辑标签",
    tagCountry: "国家",
    tagCountryHint: "请输入国家，或点选常用国家。",
    tagSpecs: "规格",
    tagSpecsHint: "请点选该影院具备的规格，可多选。",
    tagType: "类型",
    tagTypeHint: "请选择影院类型，再次点击可取消选择。",
    filterAll: "全部",
    filterCollected: "已收集",
    filterUncollected: "未收集",
    collectedMark: "已收集",
    uncollectedMark: "未收集",
    visitRecords: "到访记录",
    closeVenueDetail: "关闭场馆详情",
    markUser: "自加",
    markDiscovered: "发现",
    addCinema: "添加影院",
    addCinemaTitle: "添加影院",
    addCinemaName: "影院名称",
    addCinemaNameHint: "请输入影院名称。",
    addCinemaCity: "城市",
    addCinemaCityHint: "请输入所在城市。",
    addCinemaRequired: "请填写影院名称与城市。",
    deleteCinema: "删除影院",
    filterEmpty: "该筛选下暂无条目。",
    searchCinema: "搜索影院",
    filterToggle: "筛选",
    filterStatus: "状态",
    filterProvince: "省",
    filterCity: "城市",
    groupNoProvince: "未标注省份",
    clearFilters: "清除筛选",
    expandAll: "展开全部",
    collapseAll: "收起全部",
    filterNoResults: "没有符合筛选的场馆。请调整筛选条件。",
    collectedEmpty: "尚未收集或即将前往任何影院。请选择状态浏览图鉴。参加活动后，所去影院将收集于此。",
  },
  en: {
    // Home header
    timeline: "MY TIMELINE",
    exportBackup: "Export backup",
    importBackup: "Import backup",
    newActivity: "+ New Activity",
    importFailed: "Import failed — please check the backup file.",
    footprints: "FOOTPRINTS",
    // Backup confirm + errors (backup.ts)
    importConfirm:
      "Importing a backup replaces all current activities, categories, reminders and notes.\nWe suggest exporting a copy of the current data first, then continuing.\n\nImport this backup?",
    notJson: "This file is not valid JSON and can't be imported.",
    notBackup: "This file is not an activity calendar backup.",
    wrongVersion: "This file is not an activity calendar backup (wrong version).",
    noData: "The backup file contains no data.",
    // Gutter (EventFolders)
    categories: "CATEGORIES",
    editGutter: "[ + edit ]",
    editCategories: "Edit Categories",
    addCategory: "+ Add",
    maxCategories: "Max 10 categories",
    namePlaceholder: "Name",
    englishPlaceholder: "English",
    cancel: "Cancel",
    save: "Save",
    deleteNoteSuffix: "events; they will move to Other on save",
    annualHeader: "ANNUAL ACTIVITIES // 年度活动",
    annualHint: "Click a month to filter that month's fixed activities; click “View ›” to jump to that month's calendar. While “Upcoming only” is on, each annual activity shows its nearest upcoming date.",
    annualEmptyAll: "No yearly activities yet. To add an activity held at a fixed time every year (e.g. a film festival), create an activity and select type “Film” and sub-type “Festival”, then select its month.",
    upcomingOnly: "Upcoming only",
    upcomingOnlyTitle: "Show each annual activity's nearest upcoming date",
    annualEmptyUpcoming: "No upcoming annual activities. Annual activities with no next date are not listed here; click “Upcoming only” to see every annual activity.",
    allFilter: "All",
    clearFilter: "× Clear",
    noMonthsSet: "No months set",
    filterByMonthTitle: "Click to filter this month",
    clickToEdit: "Click to edit",
    prevYear: "Previous year",
    nextYear: "Next year",
    pendingEmpty: "No pending activities yet. Activities that are announced but dateless can be recorded here; add dates once they are set.",
    pendingPrefix: "Pending · ",
    noDateYet: "No date yet",
    // Month calendar (Calendar)
    prevMonth: "Previous month",
    nextMonth: "Next month",
    goToday: "Today",
    viewAllDayEvents: "View all events this day",
    dayNoEvents: "No events this day.",
    closeDayDetail: "Close day details",
    newEvent: "New event",
    editEvent: "Edit event",
    // Form steps
    stepTitle: "Title",
    stepType: "Type",
    stepKind: "Kind",
    stepTime: "Time & place",
    stepFilms: "Films",
    stepDetails: "Details",
    stepHistory: "History",
    // Card sections: edit hint + unset placeholders
    editSectionBtn: "Edit",
    sectionTitleEmpty: "Enter the event name",
    sectionTypeEmpty: "Choose a type",
    sectionTimeEmpty: "Add a date",
    sectionFilmsEmpty: "Add films",
    sectionDetailsEmpty: "Add details",
    sectionHistoryEmpty: "No entries yet. Changes to this activity's status or dates will be recorded here.",
    // Change-history entries: sentence templates, filled
    // by historyEntryText() below.
    histCreated: "Created",
    histCancelled: "Cancelled",
    histRestored: "Restored",
    histRescheduled: "Rescheduled: {from} → {to}",
    histRescheduledFromOnly: "Rescheduled (was {from})",
    histRescheduledToOnly: "Rescheduled to {to}",
    histRescheduledPlain: "Rescheduled",
    histBackToPending: "Returned to pending (was {from})",
    histBackToPendingPlain: "Returned to pending",
    histDateChanged: "Date changed: {from} → {to}",
    histDateChangedPlain: "Date changed",
    histDiscontinued: "Final year set to {extra}",
    histDiscontinuedPlain: "Final year set",
    pendingLabel: "Pending",
    annualActivityLabel: "Annual activity",
    pendingActivityLabel: "Pending activity",
    annualIntentHint: "Added from the annual page: this repeats every year. Pick its months and per-year dates below.",
    pendingIntentHint: "Added from the pending page: no exact date yet. Enter a rough time below and add the date once set.",
    roughTimeMainLabel: "Rough time",
    roughTimeMainPh: "e.g. April 2027",
    pendingNoDateState: "No exact date yet",
    pendingPlaceHint: "Fill the place if known; leave blank if not.",
    setDateNow: "Date is set now",
    chooseType: "+ Choose a type",
    chooseKind: "+ Choose a kind",
    addDate: "+ Date",
    addTitle: "+ Title",
    addYearlyTime: "+ Yearly pattern + year dates",
    addFilm: "+ Add a film",
    doubleFeature: "Double feature",
    filmRowLabel: "Film",
    firstFilmPh: "First film (blank = use title)",
    firstFilmPhShort: "Film (blank = title)",
    filmCountLabel: "Films",
    filmCountUnit: "films",
    filmCountShrinkConfirm: "Reducing the count will delete films you already filled in. Continue?",
    specialMarkHint: "* = premiere / meet-up / group viewing",
    premiereShort: "Premiere",
    meetupShort: "Meet-up",
    groupViewingShort: "Group",
    hallShortPh: "Hall",
    addShow: "+ Add a show",
    addDetails: "+ Details",
    newCategory: "+ New Category",
    newCategoryNamePh: "New category name, e.g. Exhibition",
    newCategoryEnPh: "English name (optional), e.g. Exhibition",
    add: "Add",
    typeHintPrefix: "Select an event type (",
    typeHintSuffix: "). The selected type determines the fields below. Changes to the categories on the left will sync here.",
    // Kind chips
    kindOnce: "Once",
    kindYearly: "Yearly",
    kindMulti: "Multi",
    kindTour: "Tour",
    kindSingle: "Single",
    kindNote: "Plain event",
    // Time step
    dayPh: "Day",
    yearPh: "Year",
    cityPh: "City",
    cinemaPh: "Cinema",
    cinemaOrVenuePh: "Cinema / Venue",
    venueSearchCinemaPh: "Search cinemas",
    venueSearchVenuePh: "Search venues",
    venueSearchCinemaOrVenuePh: "Search cinemas / venues",
    venueSearchHint: "Please type a name to search. Names not in the catalogue may be entered directly.",
    onlineSearch: "Search online for “{q}”",
    onlineSearching: "Searching online, please wait.",
    onlineResults: "Online results",
    onlineError: "Online search failed. Please check your network connection.",
    onlineNoResults: "No online results.",
    filmSearchHint: "Please type a film name. Use online search to look up director and cast.",
    tmdbKeySettings: "TMDB key settings",
    tmdbKeyHint: "Add a free API key from themoviedb.org for fuller film results; without one, Wikidata search is used.",
    tmdbKeyPh: "Paste your TMDB API key",
    tmdbKeySave: "Save key",
    tmdbKeyClear: "Clear key",
    tmdbKeySaved: "TMDB key saved.",
    tmdbKeyCleared: "TMDB key cleared. Wikidata search is now used.",
    tmdbKeyActive: "TMDB search is active.",
    tmdbKeyInactive: "Wikidata search is active.",
    directorLabel: "Director",
    directorPh: "Director (optional)",
    hallPh: "Hall",
    formatPh: "Format",
    placeLabel: "Place",
    timeRowLabel: "Time",
    hallOptionalPh: "Hall (optional)",
    priceLabel: "Price",
    pricePh: "e.g. 380 or 180–880 (optional)",
    timePh: "Time",
    timeOptionalPh: "Time (optional)",
    priceOptionalPh: "Price (optional)",
    dayOptionalPh: "Day (optional)",
    cityOptionalPh: "City (optional)",
    filmNamePh: "Film name",
    premiereToggle: "Premiere / Meet-up",
    eventFormLabel: "Format",
    premiere: "Premiere",
    meetup: "Meet-up",
    premiereMarker: "Premiere",
    meetupMarker: "Meet-up",
    groupViewingToggle: "Group viewing",
    groupViewingMarker: "Group viewing",
    organizerPh: "Group / organizer, e.g. Maoyan group / fan club",
    yearlyMarker: "Yearly",
    castPh: "Cast, e.g. ××, ××",
    onceKeepsFirst: "A one-off event keeps only the first date; other rows will be removed.",
    yearlyRepeat: "Yearly pattern",
    yearlyMonthsLabel: "Months each year",
    yearlyMonthsNone: "No months selected yet.",
    pickMonths: "+ Pick months",
    yearlyRepeatHint: "No exact dates needed — pick several months for more than one window a year. To pin a specific year, add its dates below.",
    yearDates: "Year dates",
    addYearDates: "+ Add year & dates",
    addYearDateBtn: "+ Add a year date",
    addShowBtn: "+ Add a show",
    addFilmBtn: "+ Add a film",
    noDatePh: "No date yet, e.g. May 2026",
    noDateYetRow: "No date yet",
    roughTimeLabel: "No date yet",
    roughTimeHint: "If no exact date is set yet, enter a rough time here. If only a month and year are selected, saving records that month and year. The activity will be saved as pending; add the date once it is set.",
    filmsStep: "Films",
    showsStep: "Shows",
    pickerTitle: "Tap dates to add",
    pickerHeaderHint: "Tap several days, or pick a continuous stretch",
    pickerMulti: "Multi",
    pickerRange: "Range",
    pickerMultiHint: "Tap a day to add it; tap again to remove it",
    pickerRangeHint: "Tap the start day, then the end day — the days in between are added together",
    // Details step
    attendanceLabel: "Attendance",
    attGoing: "Going",
    attOffline: "Watching offline",
    attLivestream: "Livestream",
    attFollow: "Following",
    attendedLabel: "Attended",
    statusLabel: "Status",
    statusNormal: "Normal",
    statusCancelled: "Cancelled",
    statusRescheduled: "Rescheduled",
    rescheduledFromLabel: "Original",
    rescheduledToLabel: "Moved to",
    rescheduledHint: "The original day keeps a rescheduled marker; the new date shows as normal.",
    rescheduledFromPh: "Originally Mar 15, 2026",
    originally: "Originally",
    backToPending: "Back to pending",
    lastHeldYearLabel: "Last year held",
    lastHeldYearHint: "Select the last year this activity is held. Leave empty if it is still held.",
    stillHeld: "Still held",
    cancelledMarker: "Cancelled",
    rescheduledMarker: "Rescheduled",
    cityLabel: "City",
    venueLabel: "Venue",
    linkLabel: "Link",
    tagsLabel: "Tags",
    notesLabel: "Notes",
    // Spec-row field labels (archive-card display rows)
    dateLabel: "Date",
    categoryLabel: "Category",
    subTypeLabel: "Sub-type",
    kindLabel: "Kind",
    recurrenceLabel: "Months",
    showLabel: "Show",
    addTagPh: "Add tag",
    notesPh: "Review / notes",
    castLabel: "Cast",
    castPhDetails: "Cast, e.g. ××, ××",
    instructorLabel: "Instructor",
    instructorPh: "Instructor, e.g. ××",
    // Form buttons + errors
    deleteBtn: "Delete",
    saveBtn: "Save",
    cancelBtn: "Cancel",
    collapseRow: "Done",
    dragReorderAria: "Drag to reorder",
    moveUpAria: "Move row up",
    moveDownAria: "Move row down",
    errFilmName: "Add a film name for this screening",
    errShowDay: "Add a day (1–31) for this show",
    errYearStartDay: "Add a start day (1–31) for the year date",
    errDayRange: "Enter a day from 1–31",
    errEndDayRange: "Enter an end day from 1–31",
    errEndBeforeStart: "The end date must not be earlier than the start date.",
    endDateLabel: "End date",
    endDateHint: "Optional — leave blank for a single-day event.",
    errFilmNameFirst: "Enter a film name.",
    errTitle: "Enter an activity name.",
    errCategoryPrefix: "Select an event type: ",
    errKind: "Select a kind.",
    errOnceDate: "A one-off event requires a full date (day + month + year).",
    errNoteDate: "A plain event requires a date.",
    hasNotes: "Has notes",
    errMultiEmpty: "Add at least one show below before saving",
    errPickerOverlap: "Some selected dates already have entries. Delete the overlapping rows first, then select again.",
    errMaxCategoriesPrefix: "Max ",
    errMaxCategoriesSuffix: " categories",
    eventNamePh: "Event name",
    // Libraries
    cityLibrary: "City Library",
    tagLibrary: "Tag Library",
    searchPh: "Search...",
    noResults: "No results",
    noVenues: "No venues for this city",
    venuesInPrefix: "Venues in ",
    venuesInSuffix: "",
    deleteLibHint: "Tap × to delete a saved option. Saved events are not affected.",
    deleteLibAria: "Delete this option",
    // Notes
    notesTitle: "Notes",
    notePh: "Enter a note",
    noteAdd: "Add",
    noteEmpty: "No notes yet.",
    deleteAria: "Delete",
    // Reminders
    remindersTitle: "Reminders",
    // Category page
    back: "‹ Back",
    categoryHeader: "CATEGORY",
    eventsWord: "EVENTS",
    noEventsYet: "No events in this category yet.",
    pricePrefix: "Price",
    // Footprints page
    footprintsTitle: "FOOTPRINTS",
    footprintsMap: "MAP",
    footprintsHint: "Drag to look around; use + / − to zoom. Only attended activities are shown. Visited provinces/states are filled in red. Activity names sit on the empty background outside the map frame, tied to their places by red strings; tap a name to open the event.",
    footprintsEmpty: "No attended activities yet. Mark an activity as attended in its form and it will appear here.",
    regionPresets: {
      world: "World",
      china: "China",
      europe: "Europe",
      uk: "UK",
      usa: "USA",
      japan: "Japan",
    },
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    // Venue collections (Venues hub + Cinema / Stage / Live pages)
    achievements: "VENUES",
    achievementsTitle: "Venues",
    achievementsMotif: "VENUES // 场馆册",
    achievementsHint: "Tap a collected or upcoming card to open that activity for editing; tap Tags to set a cinema's country, format and type.",
    achievementsEmpty: "The catalogue lists cinemas to collect. Mark an activity as attended (for annual activities, mark by year) and the cinema you visited will light up; future activities appear as Upcoming.",
    venuesHint: "Please choose a collection to enter. After attending an activity, its venue is collected in the matching book; future activities appear as Upcoming.",
    cinemaCollectionTitle: "Cinema Venues",
    stageCollectionTitle: "Stage Venues",
    liveCollectionTitle: "Live Venues",
    sportsCollectionTitle: "Sports Venues",
    exhibitionCollectionTitle: "Exhibition Venues",
    tabCinema: "Cinema",
    tabStage: "Stage",
    tabLive: "Live",
    tabSports: "Sports",
    tabExhibition: "Exhibition",
    venuesBack: "‹ Venues",
    otherVenuesTitle: "Other venues",
    otherVenuesHint: "These venues belong to none of the Cinema, Stage, Live, Sports and Exhibition books (other Workshop domains, Other and custom categories). Tap a card to open that activity for editing.",
    otherVenuesEmpty: "No other venues yet. After attending an activity in another Workshop domain, Other, or a custom category, its venue will appear here.",
    stageHint: "Tap a collected or upcoming card to open that activity for editing; tap Tags to set a venue's country, type and capacity.",
    liveHint: "Tap a collected or upcoming card to open that activity for editing; tap Tags to set a venue's country, type and capacity.",
    sportsHint: "Tap a collected or upcoming card to open that activity for editing; tap Tags to set a venue's country, type and capacity.",
    exhibitionHint: "Tap a collected or upcoming card to open that activity for editing; tap Tags to set a venue's country, type and exhibition area.",
    stageEmpty: "The catalogue lists stage venues to collect. Mark a performance as attended and its venue will light up; future activities appear as Upcoming.",
    liveEmpty: "The catalogue lists live venues to collect. Mark a concert as attended and its venue will light up; future activities appear as Upcoming.",
    sportsEmpty: "The catalogue lists sports venues to collect. Mark a sports event as attended and its venue will light up; future activities appear as Upcoming.",
    exhibitionEmpty: "The catalogue lists exhibition venues to collect. Mark an exhibition event as attended and its venue will light up; future activities appear as Upcoming.",
    filterUpcoming: "Upcoming",
    upcomingMark: "Upcoming",
    upcomingOngoing: "On now",
    filterScale: "Size",
    filterArea: "Exhibition area",
    tagCapacity: "Capacity",
    tagCapacityHint: "Enter the seat count; leave blank for untagged.",
    tagArea: "Exhibition area",
    tagAreaHint: "Enter the exhibition area in ㎡; leave blank for untagged.",
    tagTypeHintVenue: "Select a venue type. Tap again to clear.",
    addVenue: "Add venue",
    addVenueTitle: "Add a venue",
    addVenueName: "Venue name",
    addVenueNameHint: "Enter the venue name.",
    addVenueRequired: "Please fill in the venue name and city.",
    deleteVenue: "Delete venue",
    searchVenue: "Search venues",
    stageCollectedEmpty: "No stage venues collected or upcoming yet. Please choose a status to browse the catalogue. After attending a performance, its venue will be collected here.",
    liveCollectedEmpty: "No live venues collected or upcoming yet. Please choose a status to browse the catalogue. After attending a concert, its venue will be collected here.",
    sportsCollectedEmpty: "No sports venues collected or upcoming yet. Please choose a status to browse the catalogue. After attending a sports event, its venue will be collected here.",
    exhibitionCollectedEmpty: "No exhibition venues collected or upcoming yet. Please choose a status to browse the catalogue. After attending an exhibition event, its venue will be collected here.",
    cinemaUpcomingEmpty: "No upcoming cinemas yet. Set a future film activity's participation to Going or Watching offline, and its cinema will appear here.",
    stageUpcomingEmpty: "No upcoming stage venues yet. Set a future performance's participation to Going or Watching offline, and its venue will appear here.",
    liveUpcomingEmpty: "No upcoming live venues yet. Set a future concert's participation to Going or Watching offline, and its venue will appear here.",
    sportsUpcomingEmpty: "No upcoming sports venues yet. Set a future sports event's participation to Going or Watching offline, and its venue will appear here.",
    exhibitionUpcomingEmpty: "No upcoming exhibition venues yet. Set a future exhibition event's participation to Going or Watching offline, and its venue will appear here.",
    achievementsEmptyNoVenue: "Attended activities do not have a cinema or venue filled in yet. Once a cinema or venue is filled in, check-ins will appear here.",
    achievementsEmptyShort: "No check-ins yet.",
    achievementsView: "View ›",
    ticketWall: "TICKET STUBS // 票根墙",
    badgeWall: "BADGES // 成就徽章",
    achieved: "Unlocked",
    badgeFirst: "First Check-in",
    badgeCinema5: "Cinema Explorer",
    badgeCinema10: "Cinema Collector",
    badgeRegular: "Regular",
    badgeCities3: "City Collector",
    badgePremiere3: "Premiere Hunter",
    badgeLive5: "Concert Goer",
    compendiumWall: "COMPENDIUM // 图鉴",
    groupByCity: "By city",
    groupBySpec: "By format",
    groupByCountry: "By country",
    groupNoCity: "No city",
    groupNoSpec: "No format tagged",
    groupNoCountry: "No country tagged",
    groupOtherVenues: "Other venues",
    groupNeedsVenue: "To fill in",
    groupUntagged: "Untagged",
    groupVenue: "Venues",
    needsCinema: "Cinema not filled in · Tap to fill in",
    needsVenue: "Venue not filled in · Tap to fill in",
    tagEdit: "Tags",
    tagEditorTitle: "Edit tags",
    tagCountry: "Country",
    tagCountryHint: "Enter a country, or pick a common one.",
    tagSpecs: "Format",
    tagSpecsHint: "Select the formats this cinema has. Multiple selections are allowed.",
    tagType: "Type",
    tagTypeHint: "Select a cinema type. Tap again to clear.",
    filterAll: "All",
    filterCollected: "Collected",
    filterUncollected: "Not collected",
    collectedMark: "Collected",
    uncollectedMark: "Not collected",
    visitRecords: "Visit records",
    closeVenueDetail: "Close venue details",
    markUser: "Added",
    markDiscovered: "Discovered",
    addCinema: "Add cinema",
    addCinemaTitle: "Add a cinema",
    addCinemaName: "Cinema name",
    addCinemaNameHint: "Enter the cinema name.",
    addCinemaCity: "City",
    addCinemaCityHint: "Enter the city.",
    addCinemaRequired: "Please fill in the cinema name and city.",
    deleteCinema: "Delete cinema",
    filterEmpty: "No entries under this filter.",
    searchCinema: "Search cinemas",
    filterToggle: "Filters",
    filterStatus: "Status",
    filterProvince: "Province",
    filterCity: "City",
    groupNoProvince: "No province tagged",
    clearFilters: "Clear filters",
    expandAll: "Expand all",
    collapseAll: "Collapse all",
    filterNoResults: "No venues match these filters. Please adjust the filters.",
    collectedEmpty:
      "No cinemas collected or upcoming yet. Please choose a status to browse the catalogue. After attending an event, its cinema will be collected here.",
  },
} as const;

export type StringKey = keyof (typeof STRINGS)["zh"];

/** Shortcut: STRINGS[lang][key]. (regionPresets is a nested
 *  object, not a plain string, so it is excluded here.) */
export function t(lang: Lang, key: Exclude<StringKey, "regionPresets">): string {
  return STRINGS[lang][key];
}
