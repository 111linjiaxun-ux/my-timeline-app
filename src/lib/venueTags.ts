/**
 * venueTags.ts — per-venue tag overrides and user-added
 * venue storage for the 表演场馆册 / 演出场馆册 /
 * 体育场馆册 / 展览场馆册 collections, the stage/live
 * counterpart of cinemaTags.ts. A venue's tags are its
 * country, its type （大剧院 / 体育场 / Livehouse /
 * 会展中心 …) and its capacity （座位数； for the
 * exhibition book the same field carries the
 * exhibition area in ㎡); tags drive the collection
 * pages' 类型 / 规模 facets and the cards' chips.
 *
 * Overrides persist in localStorage under `stageTags`
 * / `liveTags` / `sportsTags` / `exhibitionTags`, keyed
 * by the same normalised
 * "venue|city" key the check-in grouping uses
 * (cinemaTags' cinemaKey). A stored field always wins
 * over catalogue data — including a stored empty
 * country/type or a stored null capacity, which means
 * the user deliberately cleared it. User-added venues
 * persist under `stageCatalogueUser` /
 * `liveCatalogueUser` / `sportsCatalogueUser` (see
 * stageCatalogue.ts / liveCatalogue.ts /
 * sportsCatalogue.ts).
 */

export interface VenueTagOverride {
  country?: string;
  /** Type preset; "" means deliberately cleared. */
  type?: string;
  /** Seats; null means deliberately cleared. */
  capacity?: number | null;
}

export interface VenueTags {
  country: string;
  /** Type preset, undefined when untagged. */
  type?: string;
  /** Seats; null when unsourced / cleared. */
  capacity: number | null;
}

export const STAGE_TAGS_KEY = "stageTags";
export const LIVE_TAGS_KEY = "liveTags";
export const SPORTS_TAGS_KEY = "sportsTags";
/** Exhibition tags: the override's `capacity` field
 *  carries the venue's exhibition area (㎡) — the
 *  展览册's 规模 dimension — not seats. */
export const EXHIBITION_TAGS_KEY = "exhibitionTags";

/** All stored overrides for one collection ({} when
 *  none / unreadable). */
export function loadVenueTags(
  storageKey: string
): Record<string, VenueTagOverride> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, VenueTagOverride>;
  } catch {
    return {};
  }
}

/** Merge one venue's override and persist. Returns the
 *  full stored record so callers can refresh state. */
export function saveVenueTag(
  storageKey: string,
  key: string,
  partial: VenueTagOverride
): Record<string, VenueTagOverride> {
  const all = loadVenueTags(storageKey);
  all[key] = { ...all[key], ...partial };
  try {
    localStorage.setItem(storageKey, JSON.stringify(all));
  } catch {
    // Persist failing must never block the UI.
  }
  return all;
}

/** Apply a stored override over a base tag set, field
 *  by field: a stored field always wins — including a
 *  stored empty country/type or null capacity, which
 *  means the user deliberately cleared it. Catalogue
 *  entries pass their curated data as the base;
 *  discovered venues pass inference (country from the
 *  city, no type, no capacity). */
export function applyVenueTagOverride(
  base: VenueTags,
  o?: VenueTagOverride
): VenueTags {
  return {
    country: o?.country !== undefined ? o.country : base.country,
    type: o?.type !== undefined ? o.type || undefined : base.type,
    capacity: o?.capacity !== undefined ? o.capacity : base.capacity,
  };
}

/* ── User-added venue catalogues ─────────────────────
   Generic load/save for the per-collection user
   catalogue lists; stageCatalogue.ts and
   liveCatalogue.ts wrap these with their own keys
   and entry guards. */

export function loadUserVenueCatalogue<T>(
  storageKey: string,
  isEntry: (x: unknown) => x is T
): T[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isEntry);
  } catch {
    return [];
  }
}

function saveUserVenueCatalogue<T>(storageKey: string, list: T[]): T[] {
  try {
    localStorage.setItem(storageKey, JSON.stringify(list));
  } catch {
    // Persist failing must never block the UI.
  }
  return list;
}

export function addUserVenueCatalogue<T extends { id: string }>(
  storageKey: string,
  current: T[],
  entry: T
): T[] {
  return saveUserVenueCatalogue(storageKey, [...current, entry]);
}

export function deleteUserVenueCatalogue<T extends { id: string }>(
  storageKey: string,
  current: T[],
  id: string
): T[] {
  return saveUserVenueCatalogue(
    storageKey,
    current.filter((e) => e.id !== id)
  );
}
