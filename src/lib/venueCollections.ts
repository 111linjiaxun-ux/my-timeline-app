/**
 * venueCollections.ts — entry building for the five
 * 场馆册 venue collections （电影 / 表演 / 演出 / 体育 /
 * 展览） and the hub's 其他场馆 list.
 *
 * The cinema page's entries come from
 * cinemaCatalogue.buildCatalogueEntries; this module
 * builds the stage, live, sports and exhibition pages
 * the same way
 * (catalogue entries lit by attended visits, marked
 * by upcoming visits, unmatched venues as discovered
 * entries, unnamed visits as 待填写）, plus the
 * hub's other-route entries (Workshop domains other
 * than 电影 / 表演 / 音乐， Other and custom
 * categories — no catalogue, so every named venue is
 * a discovered-style entry). Routing lives in
 * checkins.ts (routeForEvent); every builder here
 * only consumes groups routed to its collection, so
 * the pages and the hub can never disagree about
 * where a venue belongs.
 */

import type { CheckinData, VenueVisit } from "./checkins";
import { mergeVisitsAsc, mergeVisitsDesc } from "./checkins";
import {
  buildCatalogueEntries,
  canonicalCity,
  matchVenueToCatalogue,
  nearerUpcoming,
  sortCollectionEntries,
  upcomingFields,
  type CatalogueEntry,
} from "./cinemaCatalogue";
import { cinemaKey, inferCountry, type CinemaTagOverride } from "./cinemaTags";
import type { CatalogueCinema } from "./cinemaCatalogue";
import {
  LIVE_CATALOGUE,
  type LiveVenue,
} from "./liveCatalogue";
import {
  STAGE_CATALOGUE,
  type StageVenue,
} from "./stageCatalogue";
import {
  SPORTS_CATALOGUE,
  type SportsVenue,
} from "./sportsCatalogue";
import {
  EXHIBITION_CATALOGUE,
  type ExhibitionVenue,
} from "./exhibitionCatalogue";
import {
  applyVenueTagOverride,
  type VenueTagOverride,
} from "./venueTags";

export type CollectionKind = "cinema" | "stage" | "live" | "sports" | "exhibition";

export const COLLECTION_KINDS: CollectionKind[] = ["cinema", "stage", "live", "sports", "exhibition"];

/** Per-collection routing + persistence facts. The
 *  cinema page keeps its original sessionStorage key
 *  so its cached browsing state survives the move
 *  to /venues/cinema. */
export const COLLECTION_META: Record<
  CollectionKind,
  { path: string; cacheKey: string }
> = {
  cinema: { path: "/venues/cinema", cacheKey: "collectionUiState" },
  stage: { path: "/venues/stage", cacheKey: "collectionUiStateStage" },
  live: { path: "/venues/live", cacheKey: "collectionUiStateLive" },
  sports: { path: "/venues/sports", cacheKey: "collectionUiStateSports" },
  exhibition: { path: "/venues/exhibition", cacheKey: "collectionUiStateExhibition" },
};

export interface CollectionSummary {
  /** Collected named entries (catalogue + user +
   *  discovered). */
  collected: number;
  /** Catalogue + user entries (the 图鉴总数）. */
  total: number;
  /** Named entries with an upcoming visit. */
  upcoming: number;
  /** Cities with a collected or upcoming named entry. */
  cities: number;
  /** Countries with a collected or upcoming named entry. */
  countries: number;
  /** Distinct formats among collected cinemas
   *  (cinema page only; 0 elsewhere). */
  specs: number;
  /** Attended visits routed to this collection
   *  （待填写 visits included). */
  visits: number;
}

/** Header / hub numbers for one collection's entries. */
export function summariseCollection(
  entries: CatalogueEntry[]
): CollectionSummary {
  const named = entries.filter((e) => !e.needsVenue);
  const active = named.filter((e) => e.collected || e.upcoming);
  return {
    collected: named.filter((e) => e.collected).length,
    total: named.filter((e) => e.source === "catalogue" || e.source === "user")
      .length,
    upcoming: named.filter((e) => e.upcoming).length,
    cities: new Set(active.map((e) => canonicalCity(e.city)).filter(Boolean)).size,
    countries: new Set(active.map((e) => e.country).filter(Boolean)).size,
    specs: new Set(
      named.filter((e) => e.collected).flatMap((e) => e.specs)
    ).size,
    visits: entries.reduce((sum, e) => sum + e.count, 0),
  };
}

/** The shape buildVenueEntries consumes: every
 *  generic catalogue's entry (stage / live / sports
 *  carry seats in `capacity`; exhibition entries are
 *  adapted with their exhibition area in `capacity`
 *  by exhibitionEntryVenue). */
export interface GenericVenue {
  id: string;
  name: string;
  city: string;
  country: string;
  type: string;
  capacity: number | null;
  aliases: string[];
}

/** Adapt an exhibition catalogue entry to the
 *  generic shape: its exhibition area (㎡) rides in
 *  `capacity`, the field the 规模 facet and the tag
 *  editor read. */
export function exhibitionEntryVenue(v: ExhibitionVenue): GenericVenue {
  return {
    id: v.id,
    name: v.name,
    city: v.city,
    country: v.country,
    type: v.type,
    capacity: v.area,
    aliases: v.aliases,
  };
}

/** Build one stage / live / sports / exhibition page's
 *  entries from the routed check-in + upcoming
 *  groups: catalogue entries first (collected by
 *  attended matches, marked by upcoming matches),
 *  then discovered venues (attended and/or upcoming,
 *  merged by venue+city), then 待填写 visits. Tag
 *  overrides (country / type / capacity) win over
 *  catalogue data and inference. */
export function buildVenueEntries(
  kind: "stage" | "live" | "sports" | "exhibition",
  catalogue: GenericVenue[],
  userCatalogue: GenericVenue[],
  data: CheckinData,
  storedTags: Record<string, VenueTagOverride>
): CatalogueEntry[] {
  const all = [...catalogue, ...userCatalogue];
  const userIds = new Set(userCatalogue.map((e) => e.id));
  const matched = new Map<string, { count: number; latestKey?: string; latestDate?: CatalogueEntry["latestDate"]; latestEventId?: string; category?: string; visits: VenueVisit[] }>();
  const matchedUpcoming = new Map<string, NonNullable<ReturnType<typeof nearerUpcoming>>>();
  const matchedUpcomingAll = new Map<string, NonNullable<ReturnType<typeof nearerUpcoming>>[]>();
  const discovered = new Map<string, { venue: string; city: string; count: number; latestDate?: CatalogueEntry["latestDate"]; latestEventId?: string; category?: string; visits: VenueVisit[] }>();
  const discoveredUpcoming = new Map<string, NonNullable<ReturnType<typeof nearerUpcoming>>>();
  const needs = new Map<string, { label: string; city: string; count: number; latestDate?: CatalogueEntry["latestDate"]; latestEventId?: string; category?: string; visits: VenueVisit[] }>();
  const needsUpcoming = new Map<string, NonNullable<ReturnType<typeof nearerUpcoming>>>();

  for (const g of data.venues) {
    if (g.route !== kind) continue;
    if (g.needsVenue) {
      needs.set(g.key, {
        label: g.label,
        city: g.city,
        count: g.count,
        latestDate: g.latestDate,
        latestEventId: g.latestEventId,
        category: g.category,
        visits: g.visits,
      });
      continue;
    }
    const m = matchVenueToCatalogue(g.venue, g.city, all);
    if (m) {
      const cur = matched.get(m.id) ?? { count: 0, visits: [] };
      cur.count += g.count;
      cur.visits.push(...g.visits);
      const newer =
        g.latestDate &&
        (!cur.latestDate ||
          g.latestDate.year > cur.latestDate.year ||
          (g.latestDate.year === cur.latestDate.year &&
            (g.latestDate.month > cur.latestDate.month ||
              (g.latestDate.month === cur.latestDate.month &&
                g.latestDate.day > cur.latestDate.day))));
      if (newer || !cur.latestEventId) {
        cur.latestDate = g.latestDate;
        cur.latestEventId = g.latestEventId;
        cur.category = g.category;
        cur.latestKey = g.key;
      }
      matched.set(m.id, cur);
    } else {
      discovered.set(g.key, {
        venue: g.venue,
        city: g.city,
        count: g.count,
        latestDate: g.latestDate,
        latestEventId: g.latestEventId,
        category: g.category,
        visits: g.visits,
      });
    }
  }
  for (const u of data.upcoming) {
    if (u.route !== kind) continue;
    if (u.needsVenue) {
      needsUpcoming.set(u.key, u);
      continue;
    }
    const m = matchVenueToCatalogue(u.venue, u.city, all);
    if (m) {
      matchedUpcoming.set(m.id, nearerUpcoming(matchedUpcoming.get(m.id), u)!);
      const arr = matchedUpcomingAll.get(m.id) ?? [];
      arr.push(u);
      matchedUpcomingAll.set(m.id, arr);
    } else {
      discoveredUpcoming.set(u.key, u);
    }
  }

  const entries: CatalogueEntry[] = [];
  for (const cat of all) {
    const agg = matched.get(cat.id);
    const upcomingGroup = matchedUpcoming.get(cat.id);
    const tagKey = cinemaKey(cat.name, cat.city);
    const fallbackKey = agg?.latestKey ?? upcomingGroup?.key;
    const override =
      storedTags[tagKey] ?? (fallbackKey ? storedTags[fallbackKey] : undefined);
    const tags = applyVenueTagOverride(
      {
        country: cat.country || inferCountry(cat.city),
        type: cat.type || undefined,
        capacity: cat.capacity,
      },
      override
    );
    entries.push({
      id: cat.id,
      source: userIds.has(cat.id) ? "user" : "catalogue",
      collection: kind,
      name: cat.name,
      city: cat.city,
      country: tags.country,
      specs: [],
      type: tags.type,
      capacity: tags.capacity,
      aliases: cat.aliases,
      collected: !!agg,
      ...upcomingFields(upcomingGroup),
      isCinema: false,
      needsVenue: false,
      count: agg?.count ?? 0,
      visits: mergeVisitsDesc([agg?.visits ?? []]),
      upcomingVisits: mergeVisitsAsc((matchedUpcomingAll.get(cat.id) ?? []).map((u) => u.visits)),
      latestDate: agg?.latestDate,
      latestEventId: agg?.latestEventId,
      category: agg?.category ?? upcomingGroup?.category,
      tagKey,
      groupKey: fallbackKey,
      tilt: 0,
    });
  }

  const discoveredKeys = new Set([
    ...discovered.keys(),
    ...discoveredUpcoming.keys(),
  ]);
  for (const key of discoveredKeys) {
    const g = discovered.get(key);
    const u = discoveredUpcoming.get(key);
    const venue = g?.venue ?? u!.venue;
    const city = g?.city ?? u!.city;
    const tags = applyVenueTagOverride(
      { country: inferCountry(city), type: undefined, capacity: null },
      storedTags[key]
    );
    entries.push({
      id: `discovered:${key}`,
      source: "discovered",
      collection: kind,
      name: venue,
      city,
      country: tags.country,
      specs: [],
      type: tags.type,
      capacity: tags.capacity,
      aliases: [],
      collected: !!g,
      ...upcomingFields(u),
      isCinema: false,
      needsVenue: false,
      count: g?.count ?? 0,
      visits: g?.visits ?? [],
      upcomingVisits: u?.visits ?? [],
      latestDate: g?.latestDate,
      latestEventId: g?.latestEventId,
      category: g?.category ?? u?.category,
      tagKey: key,
      groupKey: key,
      tilt: 0,
    });
  }

  const needsKeys = new Set([...needs.keys(), ...needsUpcoming.keys()]);
  for (const key of needsKeys) {
    const g = needs.get(key);
    const u = needsUpcoming.get(key);
    const city = g?.city ?? u!.city;
    entries.push({
      id: `needs:${key}`,
      source: "needs",
      collection: kind,
      name: g?.label ?? u!.label,
      city,
      country: inferCountry(city),
      specs: [],
      type: undefined,
      capacity: null,
      aliases: [],
      collected: false,
      ...upcomingFields(u),
      isCinema: false,
      needsVenue: true,
      count: g?.count ?? 0,
      visits: g?.visits ?? [],
      upcomingVisits: u?.visits ?? [],
      latestDate: g?.latestDate,
      latestEventId: g?.latestEventId ?? u?.eventId,
      category: g?.category ?? u?.category,
      tagKey: key,
      groupKey: key,
      tilt: 0,
    });
  }

  return sortCollectionEntries(entries);
}

/** The hub's 其他场馆 entries: venues routed to no
 *  collection page (Workshop 手工 / 读书 / 摄影 /
 *  写作 / 绘画 / 其他 domains, Other and custom
 *  categories). There is no catalogue behind them,
 *  so every named venue is a discovered-style entry;
 *  only collected / upcoming / 待填写 visits exist
 *  here by construction. */
export function buildOtherEntries(data: CheckinData): CatalogueEntry[] {
  const entries: CatalogueEntry[] = [];
  const upcomingByKey = new Map<string, NonNullable<ReturnType<typeof nearerUpcoming>>>();
  for (const u of data.upcoming) {
    if (u.route === "other") upcomingByKey.set(u.key, u);
  }
  const seen = new Set<string>();
  for (const g of data.venues) {
    if (g.route !== "other") continue;
    seen.add(g.key);
    const u = upcomingByKey.get(g.key);
    entries.push({
      id: `${g.needsVenue ? "needs" : "discovered"}:${g.key}`,
      source: g.needsVenue ? "needs" : "discovered",
      collection: "other",
      name: g.label,
      city: g.city,
      country: inferCountry(g.city),
      specs: [],
      type: undefined,
      capacity: null,
      aliases: [],
      collected: !g.needsVenue,
      ...upcomingFields(u),
      isCinema: false,
      needsVenue: g.needsVenue,
      count: g.count,
      visits: g.visits,
      upcomingVisits: u?.visits ?? [],
      latestDate: g.latestDate,
      latestEventId: g.latestEventId,
      category: g.category,
      tagKey: g.key,
      groupKey: g.key,
      tilt: 0,
    });
  }
  for (const [key, u] of upcomingByKey) {
    if (seen.has(key)) continue;
    entries.push({
      id: `${u.needsVenue ? "needs" : "discovered"}:${key}`,
      source: u.needsVenue ? "needs" : "discovered",
      collection: "other",
      name: u.label,
      city: u.city,
      country: inferCountry(u.city),
      specs: [],
      type: undefined,
      capacity: null,
      aliases: [],
      collected: false,
      ...upcomingFields(u),
      isCinema: false,
      needsVenue: u.needsVenue,
      count: 0,
      visits: [],
      upcomingVisits: u.visits,
      latestEventId: u.eventId,
      category: u.category,
      tagKey: key,
      groupKey: key,
      tilt: 0,
    });
  }
  return sortCollectionEntries(entries);
}

export interface AllCollections {
  cinema: CatalogueEntry[];
  stage: CatalogueEntry[];
  live: CatalogueEntry[];
  sports: CatalogueEntry[];
  exhibition: CatalogueEntry[];
  other: CatalogueEntry[];
}

/** Build every collection's entries from one
 *  check-in computation — the hub and the form's
 *  venue search read from this so their counts and
 *  marks always agree with the pages. */
export function buildAllCollections(
  data: CheckinData,
  stores: {
    cinemaTags: Record<string, CinemaTagOverride>;
    cinemaUser: CatalogueCinema[];
    stageTags: Record<string, VenueTagOverride>;
    stageUser: StageVenue[];
    liveTags: Record<string, VenueTagOverride>;
    liveUser: LiveVenue[];
    sportsTags: Record<string, VenueTagOverride>;
    sportsUser: SportsVenue[];
    exhibitionTags: Record<string, VenueTagOverride>;
    exhibitionUser: ExhibitionVenue[];
  }
): AllCollections {
  return {
    cinema: buildCatalogueEntries(data, stores.cinemaTags, stores.cinemaUser),
    stage: buildVenueEntries(
      "stage",
      STAGE_CATALOGUE,
      stores.stageUser,
      data,
      stores.stageTags
    ),
    live: buildVenueEntries(
      "live",
      LIVE_CATALOGUE,
      stores.liveUser,
      data,
      stores.liveTags
    ),
    sports: buildVenueEntries(
      "sports",
      SPORTS_CATALOGUE,
      stores.sportsUser,
      data,
      stores.sportsTags
    ),
    exhibition: buildVenueEntries(
      "exhibition",
      EXHIBITION_CATALOGUE.map(exhibitionEntryVenue),
      stores.exhibitionUser.map(exhibitionEntryVenue),
      data,
      stores.exhibitionTags
    ),
    other: buildOtherEntries(data),
  };
}
