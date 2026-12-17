/**
 * checkins.ts — cinema & venue check-in data for the
 * 场馆册 (Venue Collections) pages: five collection
 * pages （电影 / 表演 / 演出 / 体育 / 展览） plus the hub's
 * 其他场馆 list. Computed from events only — the
 * event model and the form are untouched.
 *
 * Two kinds of venue state are computed:
 *
 * COLLECTED （已收集） — from ATTENDED events only:
 * non-yearly events use the single attended flag
 * (attended === true); yearly events are attended
 * PER YEAR — only the years in attendedYears count
 * (the single flag is ignored for them; old data is
 * migrated to attendedYears by migrateEvent). A
 * yearly event that stopped being held
 * (lastHeldYear) only counts years up to and
 * including that year.
 *
 * UPCOMING （即将前往） — from FUTURE occurrences: an
 * occurrence with a day on/after today (a range
 * covering today counts and is flagged ongoing),
 * on an event that is not cancelled and whose
 * participation mode is 参加 / 线下围观 / unset
 * (线上直播 and 只关注 never mark a venue — the
 * user will not be there). Yearly occurrences
 * respect lastHeldYear; a recurrence-only annual
 * with no pinned occurrences marks nothing (it has
 * no concrete visit yet). Per venue, the NEAREST
 * upcoming occurrence wins.
 *
 * Cancelled events produce neither check-ins nor
 * upcoming marks. Plain events (kind "note") are
 * skipped entirely.
 *
 * Every attended / upcoming occurrence yields a
 * record, even when no cinema / venue name is filled
 * in yet: such a record is flagged needsVenue and
 * carries the event title as its fallback label, so
 * the visit shows in the collection as a 待填写
 * card instead of being invisible. An attended
 * event that yields no occurrence check-ins at all
 * (no occurrences, or a yearly event whose attended
 * years have no matching occurrences) still emits
 * ONE fallback needsVenue check-in, so an attended
 * event is never missing from the collections.
 *
 * ROUTING: every record is routed to one collection
 * by its event's category (routeForEvent): Film →
 * cinema page; Performance → stage page; Live →
 * live page; Sports → sports page; Exhibition →
 * exhibition page; Workshop by domain sub-type
 * （电影 → cinema, 表演 → stage, 音乐 → live, the
 * other domains → hub); Other / custom categories →
 * hub. Records group into venue groups per route:
 * named places by (venue, city) — the same key the
 * tag stores use — and needsVenue visits by (event
 * title, city). The same venue name can therefore
 * hold one group per route (a hall visited for both
 * a film and a concert collects on both pages).
 * Stats count unique NAMED places; the total counts
 * every attended visit. Pure functions — they take
 * the events as input, so they are testable without
 * localStorage; loadCheckins() is the localStorage
 * entry.
 */

import {
  heldOccurrences,
  loadEvents,
  normalizeCategoryLabel,
  occurrenceDays,
  type CalendarEvent,
  type Occurrence,
} from "../types/event";

export interface CheckinDate {
  year: number;
  month: number;
  day: number;
}

/** Which venue collection a record belongs to:
 *  the five pages, or "other" (the hub's
 *  其他场馆 list). */
export type CollectionRoute = "cinema" | "stage" | "live" | "sports" | "exhibition" | "other";

/** Route an event's venues to a collection by its
 *  big category (Workshop by domain sub-type). */
export function routeForEvent(ev: {
  category?: string;
  subType?: string;
}): CollectionRoute {
  const category = normalizeCategoryLabel(ev.category ?? "Other");
  switch (category) {
    case "Film":
      return "cinema";
    case "Performance":
      return "stage";
    case "Live":
      return "live";
    case "Sports":
      return "sports";
    case "Exhibition":
      return "exhibition";
    case "Workshop":
      switch (ev.subType) {
        case "wsFilm":
          return "cinema";
        case "wsPerformance":
          return "stage";
        case "wsMusic":
          return "live";
        default:
          return "other";
      }
    default:
      return "other";
  }
}

export interface Checkin {
  eventId: string;
  eventTitle: string;
  category: string;
  /** Film name of this screening （影展 / 电影节 rows). */
  film?: string;
  /** The event's sub-type id, for the visit detail label. */
  subType?: string;
  /** Yearly events: the attended year this visit belongs to. */
  yearlyYear?: number;
  /** The collection this visit routes to. */
  route: CollectionRoute;
  /** Cinema / venue name; "" when needsVenue. */
  venue: string;
  city: string;
  /** Film occurrence hall (e.g. "IMAX厅") — feeds the
   *  compendium's format inference. */
  hall?: string;
  /** Attended, but no cinema / venue name filled in yet:
   *  the compendium shows it as a 待填写 card. */
  needsVenue: boolean;
  /** Routed to the cinema collection (Film, or a
   *  film-domain Workshop) — a cinema, not a generic
   *  venue. */
  isCinema: boolean;
  isPremiere: boolean;
  /** From a Live (concert) event. */
  isLive: boolean;
  date?: CheckinDate;
}

/** One visit to a venue — an attended occurrence, or an
 *  upcoming one (upcoming lists carry `ongoing` /
 *  `endDate`). The venue detail panel lists these. */
export interface VenueVisit {
  eventId: string;
  eventTitle: string;
  category: string;
  subType?: string;
  film?: string;
  date?: CheckinDate;
  /** Yearly events: the year this visit belongs to. */
  year?: number;
  /** Upcoming only: the run covers today （进行中）. */
  ongoing?: boolean;
  /** Upcoming only: the occurrence's last day. */
  endDate?: CheckinDate;
}

export interface VenueGroup {
  key: string;
  /** The collection this group routes to. */
  route: CollectionRoute;
  /** Cinema / venue name; "" when needsVenue. */
  venue: string;
  /** Display name: the venue name, or the event title
   *  for a needsVenue entry. */
  label: string;
  city: string;
  count: number;
  /** Routed to the cinema collection. */
  isCinema: boolean;
  /** No cinema / venue name yet — a 待填写 entry. */
  needsVenue: boolean;
  /** Unique halls across the entry's check-ins (Film) —
   *  feeds the format inference. */
  halls: string[];
  /** Big-category label of the most recent check-in (for the
   *  mono tag + chip colour on the card). */
  category: string;
  latestDate?: CheckinDate;
  /** Event id of the most recent check-in — the card opens
   *  this event's edit form. */
  latestEventId: string;
  /** Every attended visit at this venue, newest first
   *  (undated last) — the venue detail panel's list. */
  visits: VenueVisit[];
  /** Slight tilt of the card, alternating like the
   *  page's sticky notes. */
  tilt: number;
}

/** One venue's nearest upcoming visit: the soonest
 *  future occurrence at that place (per route), with
 *  the event it belongs to. */
export interface UpcomingGroup {
  key: string;
  route: CollectionRoute;
  /** Cinema / venue name; "" when needsVenue. */
  venue: string;
  /** Display name: the venue name, or the event title
   *  for a needsVenue entry. */
  label: string;
  city: string;
  needsVenue: boolean;
  isCinema: boolean;
  category: string;
  /** First upcoming day (today while a range is
   *  ongoing) — what the card shows as the date. */
  date: CheckinDate;
  /** The occurrence's real start day (before today
   *  for an ongoing range). */
  startDate: CheckinDate;
  /** The occurrence's last day. */
  endDate: CheckinDate;
  /** The occurrence covers today （进行中）. */
  ongoing: boolean;
  eventId: string;
  eventTitle: string;
  /** Upcoming occurrences at this venue (all future
   *  rows, not just the nearest). */
  count: number;
  /** Every upcoming visit at this venue, soonest first. */
  visits: VenueVisit[];
}

export interface CheckinStats {
  /** Every attended visit, needsVenue ones included. */
  total: number;
  /** Unique NAMED cinemas (cinema-routed places). */
  cinemas: number;
  /** Unique NAMED non-cinema venues. */
  venues: number;
  /** Unique cities across all check-ins with a city. */
  cities: number;
  premieres: number;
  liveCheckins: number;
  /** Most visits to one NAMED place. */
  maxVisits: number;
  /** Entries still awaiting a cinema / venue name. */
  needsVenueCount: number;
  /** Venues (named groups) with an upcoming visit. */
  upcomingCount: number;
}

export interface CheckinData {
  checkins: Checkin[];
  venues: VenueGroup[];
  /** Per-venue nearest upcoming visits, all routes. */
  upcoming: UpcomingGroup[];
  stats: CheckinStats;
  /** Attended events that could yield a check-in
   *  (attended and not a plain note event). Zero means
   *  nothing has been marked 已参加 yet. */
  attendedCount: number;
}

function occurrenceDate(o: Occurrence): CheckinDate | undefined {
  if (o.day == null || o.month == null || o.year == null) return undefined;
  return { year: o.year, month: o.month, day: o.day };
}

/** Compare two dates: earlier first; an undated check-in
 *  sorts after every dated one. */
function compareDates(a: CheckinDate | undefined, b: CheckinDate | undefined): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

/** Merge visit lists newest-first (undated last, then
 *  title) — the detail panel's 到访记录 order. */
export function mergeVisitsDesc(lists: VenueVisit[][]): VenueVisit[] {
  return lists.flat().sort((a, b) => {
    const byDate = compareDates(b.date, a.date);
    if (byDate !== 0) return byDate;
    return a.eventTitle.localeCompare(b.eventTitle);
  });
}

/** Merge visit lists soonest-first — the detail panel's
 *  即将前往 order. */
export function mergeVisitsAsc(lists: VenueVisit[][]): VenueVisit[] {
  return lists.flat().sort((a, b) => {
    const byDate = compareDates(a.date, b.date);
    if (byDate !== 0) return byDate;
    return a.eventTitle.localeCompare(b.eventTitle);
  });
}

function localToday(): CheckinDate {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

/** The venue + city one occurrence points at: Film
 *  rows carry their cinema (falling back to the
 *  event venue); everything else takes the row's own
 *  venue first (Workshop 系列 sessions may each sit
 *  in their own venue), else the event-level venue
 *  (tours, single shows). */
function occurrencePlace(
  ev: CalendarEvent,
  o: Occurrence,
  isFilm: boolean
): { venue: string; city: string } {
  const venue = isFilm
    ? (o.cinema ?? ev.venue ?? "").trim()
    : (o.venue ?? ev.venue ?? "").trim();
  const city = (o.city ?? ev.city ?? "").trim();
  return { venue, city };
}

export function collectCheckins(
  events: CalendarEvent[],
  today: CheckinDate = localToday()
): CheckinData {
  const checkins: Checkin[] = [];
  // Attended events that could yield a check-in (attended
  // and not a plain note event). Every such event yields
  // at least one check-in — a needsVenue fallback when no
  // occurrence qualifies — so attendedCount > 0 always
  // means the collections have something to show.
  let attendedCount = 0;
  for (const ev of events) {
    if (ev.kind === "note") continue;
    // 已取消的活动不产生打卡。
    if (ev.status === "cancelled") continue;
    // 年度活动按年份记已参加：只统计 attendedYears 里那
    // 几年的场次；别的活动看单个 attended 开关。单个
    // attended 对年度活动不起作用（旧数据由 migrateEvent
    // 转成 attendedYears）。停办的年度活动（lastHeldYear）
    // 只算到最后举办的那一年为止。
    const isYearly = ev.kind === "yearly";
    const attendedYears = isYearly
      ? (ev.attendedYears ?? []).filter((y) => ev.lastHeldYear == null || y <= ev.lastHeldYear)
      : [];
    if (isYearly ? attendedYears.length === 0 : !ev.attended) continue;
    attendedCount += 1;
    const route = routeForEvent(ev);
    const isFilm = normalizeCategoryLabel(ev.category ?? "Other") === "Film";
    const isLive = normalizeCategoryLabel(ev.category ?? "Other") === "Live";
    let produced = 0;
    for (const o of ev.occurrences ?? []) {
      // 年度活动：只算去过那一年的场次。
      if (isYearly && (o.year == null || !attendedYears.includes(o.year))) continue;
      const { venue, city } = occurrencePlace(ev, o, isFilm);
      const hall = (o.hall ?? "").trim();
      checkins.push({
        eventId: ev.id,
        eventTitle: ev.title,
        category: ev.category ?? "Other",
        film: o.film?.trim() || undefined,
        subType: ev.subType,
        yearlyYear: isYearly ? o.year : undefined,
        route,
        venue,
        city,
        hall: hall || undefined,
        needsVenue: venue === "",
        isCinema: route === "cinema",
        isPremiere: !!o.isPremiere,
        isLive,
        date: occurrenceDate(o),
      });
      produced += 1;
    }
    // No qualifying occurrence (none recorded, or a yearly
    // event whose attended years have no occurrences):
    // one fallback check-in keeps the attended event
    // visible in the collections as a 待填写 card.
    if (produced === 0) {
      checkins.push({
        eventId: ev.id,
        eventTitle: ev.title,
        category: ev.category ?? "Other",
        route,
        venue: "",
        city: (ev.city ?? "").trim(),
        needsVenue: true,
        isCinema: route === "cinema",
        isPremiere: false,
        isLive,
        date: undefined,
      });
    }
  }

  const byKey = new Map<string, VenueGroup>();
  for (const c of checkins) {
    // Named places group by (venue, city) — the tag
    // key — within their route; visits without a venue
    // name group by the event title + city, so repeat
    // visits to the same unfilled event share one
    // 待填写 card. The stored group key keeps the
    // pre-routing format so saved tag overrides keep
    // applying.
    const key = c.needsVenue
      ? `needs|${c.eventTitle.toLowerCase()}|${c.city.toLowerCase()}`
      : `${c.venue.toLowerCase()}|${c.city.toLowerCase()}`;
    const mapKey = `${c.route}::${key}`;
    const visit: VenueVisit = {
      eventId: c.eventId,
      eventTitle: c.eventTitle,
      category: c.category,
      subType: c.subType,
      film: c.film,
      date: c.date,
      year: c.yearlyYear,
    };
    const g = byKey.get(mapKey);
    if (!g) {
      byKey.set(mapKey, {
        key,
        route: c.route,
        venue: c.venue,
        label: c.needsVenue ? c.eventTitle : c.venue,
        city: c.city,
        count: 1,
        isCinema: c.isCinema,
        needsVenue: c.needsVenue,
        halls: c.hall ? [c.hall] : [],
        category: c.category,
        latestDate: c.date,
        latestEventId: c.eventId,
        visits: [visit],
        tilt: 0,
      });
    } else {
      g.visits.push(visit);
      g.count += 1;
      g.isCinema = g.isCinema || c.isCinema;
      if (c.hall && !g.halls.includes(c.hall)) g.halls.push(c.hall);
      // The most recent DATED check-in wins the date, the
      // event id (for the edit handoff) and the category tag.
      // An undated check-in never overwrites a dated latest.
      if (c.date && (!g.latestDate || compareDates(c.date, g.latestDate) > 0)) {
        g.latestDate = c.date;
        g.latestEventId = c.eventId;
        g.category = c.category;
      }
    }
  }

  // Most-visited first, then most recently visited; undated
  // entries sort after dated ones, then by name for
  // stability. The collections' groupings filter this
  // order, so entries stay sorted inside every group.
  const venues = [...byKey.values()].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    const byDate = compareDates(b.latestDate, a.latestDate);
    if (byDate !== 0) return byDate;
    return a.label.localeCompare(b.label);
  });
  venues.forEach((v, i) => {
    v.tilt = i % 2 === 0 ? -1 : 1;
    v.visits = mergeVisitsDesc([v.visits]);
  });

  /* ── Upcoming visits （即将前往） ───────────────────
     Future occurrences on events the user will
     physically attend: not cancelled, participation
     参加 / 线下围观 / unset （线上直播 / 只关注 / 犹豫中
     never mark a venue — 犹豫中 means the user has not
     decided to go yet). Yearly rows respect lastHeldYear
     (heldOccurrences); a recurrence-only annual has
     no occurrences and marks nothing. A range
     covering today counts as upcoming and is flagged
     ongoing. Per (route, venue, city) the nearest
     occurrence wins; unnamed future visits group by
     event title as 待填写， like attended ones. */
  const upcomingByKey = new Map<string, UpcomingGroup>();
  for (const ev of events) {
    if (ev.kind === "note") continue;
    if (ev.status === "cancelled") continue;
    if (
      ev.attendance !== undefined &&
      ev.attendance !== "going" &&
      ev.attendance !== "offline"
    ) {
      continue;
    }
    const route = routeForEvent(ev);
    const isFilm = normalizeCategoryLabel(ev.category ?? "Other") === "Film";
    for (const o of heldOccurrences(ev)) {
      const days = occurrenceDays(o);
      if (days.length === 0) continue;
      const firstUpcoming = days.find((d) => compareDates(d, today) >= 0);
      if (!firstUpcoming) continue;
      const startDate = days[0];
      const endDate = days[days.length - 1];
      const ongoing =
        compareDates(startDate, today) <= 0 && compareDates(today, endDate) <= 0;
      const { venue, city } = occurrencePlace(ev, o, isFilm);
      const needsVenue = venue === "";
      const key = needsVenue
        ? `needs|${ev.title.toLowerCase()}|${city.toLowerCase()}`
        : `${venue.toLowerCase()}|${city.toLowerCase()}`;
      const mapKey = `${route}::${key}`;
      const visit: VenueVisit = {
        eventId: ev.id,
        eventTitle: ev.title,
        category: ev.category ?? "Other",
        subType: ev.subType,
        film: o.film?.trim() || undefined,
        date: startDate,
        year: ev.kind === "yearly" ? o.year : undefined,
        ongoing,
        endDate,
      };
      const existing = upcomingByKey.get(mapKey);
      if (!existing) {
        upcomingByKey.set(mapKey, {
          key,
          route,
          venue,
          label: needsVenue ? ev.title : venue,
          city,
          needsVenue,
          isCinema: route === "cinema",
          category: ev.category ?? "Other",
          date: firstUpcoming,
          startDate,
          endDate,
          ongoing,
          eventId: ev.id,
          eventTitle: ev.title,
          count: 1,
          visits: [visit],
        });
      } else {
        existing.count += 1;
        existing.visits.push(visit);
        // The nearest occurrence wins the card's date
        // and event; ties go to the earlier start, then
        // the earlier title for stability.
        const byDate = compareDates(firstUpcoming, existing.date);
        const nearer =
          byDate < 0 ||
          (byDate === 0 &&
            (compareDates(startDate, existing.startDate) < 0 ||
              (compareDates(startDate, existing.startDate) === 0 &&
                ev.title.localeCompare(existing.eventTitle) < 0)));
        if (nearer) {
          existing.date = firstUpcoming;
          existing.startDate = startDate;
          existing.endDate = endDate;
          existing.ongoing = ongoing;
          existing.eventId = ev.id;
          existing.eventTitle = ev.title;
          existing.category = ev.category ?? "Other";
        }
      }
    }
  }
  const upcoming = [...upcomingByKey.values()].sort((a, b) => {
    const byDate = compareDates(a.date, b.date);
    if (byDate !== 0) return byDate;
    return a.label.localeCompare(b.label);
  });
  for (const u of upcoming) u.visits = mergeVisitsAsc([u.visits]);

  const cities = new Set<string>();
  for (const c of checkins) {
    if (c.city) cities.add(c.city.toLowerCase());
  }
  const named = venues.filter((v) => !v.needsVenue);
  const stats: CheckinStats = {
    total: checkins.length,
    cinemas: named.filter((v) => v.route === "cinema").length,
    venues: named.filter((v) => v.route !== "cinema").length,
    cities: cities.size,
    premieres: checkins.filter((c) => c.isPremiere).length,
    liveCheckins: checkins.filter((c) => c.isLive).length,
    maxVisits: named.reduce((m, v) => Math.max(m, v.count), 0),
    needsVenueCount: venues.filter((v) => v.needsVenue).length,
    upcomingCount: upcoming.filter((u) => !u.needsVenue).length,
  };

  return { checkins, venues, upcoming, stats, attendedCount };
}

export function loadCheckins(): CheckinData {
  return collectCheckins(loadEvents());
}
