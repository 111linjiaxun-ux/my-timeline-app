import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  canonicalCity,
  coreName,
  normaliseName,
  type CatalogueCinema,
  type CatalogueEntry,
} from "../lib/cinemaCatalogue";
import type { CollectionRoute } from "../lib/checkins";
import type { ExhibitionVenue } from "../lib/exhibitionCatalogue";
import { STRINGS, areaLabel, capacityLabel, specLabel, useLang, venueTypeLabel } from "../lib/i18n";

/* VenueSearch — search-as-you-type for the event form's
 * cinema / venue inputs, wired to the 场馆册
 * catalogues. Each field searches its own collection:
 * cinema fields the cinema catalogue, Performance
 * venue fields the stage catalogue, Live venue
 * fields the live catalogue, Sports venue fields
 * the sports catalogue, Workshop venue
 * fields by domain （电影 → cinema, 表演 → stage,
 * 音乐 → live, other domains → all four merged) —
 * Calendar builds one option list per collection and
 * passes the field's list in. Picking a result fills
 * the exact catalogue name (and, where the field has a
 * row city, that city), so the collections' name-based
 * matcher links the visit to the catalogue entry
 * reliably. Freehand typing stays fully allowed: the
 * input is a plain text field, the dropdown only
 * suggests.
 *
 * Sources, deduped by normalised name + canonical city:
 * catalogue + user venues (with aliases + specs /
 * type / capacity), discovered attended or upcoming
 * places, and the saved venue library (all cities). A
 * library entry that duplicates a catalogue/discovered
 * entry merges into it and keeps its × (deleting a
 * library entry never touches the catalogue or saved
 * events). Collected places carry a 已收集 mark,
 * places with a future visit a 即将前往 mark. */

export interface VenueSearchOption {
  id: string;
  name: string;
  city: string;
  specs: string[];
  collected: boolean;
  /** A future visit is coming up at this place. */
  upcoming: boolean;
  /** The collection this option belongs to. */
  collection: CollectionRoute;
  /** Venue type (stage / live / sports), for the meta line. */
  type?: string;
  /** Seats (stage / live / sports), for the meta line. */
  capacity?: number | null;
  source: "catalogue" | "user" | "discovered" | "library" | "online";
  aliases: string[];
  isCinema: boolean;
  /** Online (Nominatim) results: full address line. */
  address?: string;
  /** Raw venue-library city key when this option is (also)
   *  a saved library entry — enables the × delete. */
  libraryCity?: string;
}

/** One catalogue row as the search consumes it — the
 *  shared shape of cinema / stage / live / sports catalogue
 *  entries (cinemas carry specs, stage / live / sports venues
 *  carry type + capacity). */
export interface VenueSearchCatalogueItem {
  id: string;
  name: string;
  city: string;
  specs: string[];
  type?: string;
  capacity?: number | null;
  aliases: string[];
  collection: CollectionRoute;
}

/** Adapt the cinema catalogue to search items. */
export function cinemaSearchItems(
  catalogue: CatalogueCinema[]
): VenueSearchCatalogueItem[] {
  return catalogue.map((c) => ({
    id: c.id,
    name: c.name,
    city: c.city,
    specs: c.specs,
    aliases: c.aliases,
    collection: "cinema" as const,
  }));
}

/** Adapt a stage / live / sports catalogue to search items. */
export function venueSearchItems(
  catalogue: { id: string; name: string; city: string; type: string; capacity: number | null; aliases: string[] }[],
  collection: "stage" | "live" | "sports"
): VenueSearchCatalogueItem[] {
  return catalogue.map((v) => ({
    id: v.id,
    name: v.name,
    city: v.city,
    specs: [],
    type: v.type,
    capacity: v.capacity,
    aliases: v.aliases,
    collection,
  }));
}

/** Adapt the exhibition catalogue （展览场馆册） to
 *  search items: collection "exhibition", with the
 *  exhibition area (㎡) riding in `capacity` for the
 *  meta line. Picking the exact catalogue name makes
 *  attending collect the venue in the exhibition
 *  book. */
export function exhibitionSearchItems(
  catalogue: ExhibitionVenue[]
): VenueSearchCatalogueItem[] {
  return catalogue.map((v) => ({
    id: v.id,
    name: v.name,
    city: v.city,
    specs: [],
    type: v.type,
    capacity: v.area,
    aliases: v.aliases,
    collection: "exhibition" as const,
  }));
}

const sourceRank = (o: VenueSearchOption): number =>
  o.source === "catalogue" || o.source === "user" ? 0 : o.source === "discovered" ? 1 : o.source === "library" ? 2 : 3;

const dedupeKey = (name: string, city: string): string =>
  `${normaliseName(name)}|${canonicalCity(city)}`;

/** One Nominatim result (only the fields consumed here). */
interface NominatimResult {
  place_id?: number;
  name?: string;
  display_name?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    county?: string;
    state?: string;
    state_district?: string;
    city_district?: string;
    district?: string;
    suburb?: string;
  };
}

/** City for an online result: a municipality state
 *  （上海市） wins; otherwise the city / town, with a
 *  trailing 市 / 区 stripped; the field's city context
 *  is the last resort. */
function deriveOnlineCity(address: NominatimResult["address"], fallback: string): string {
  const a = address ?? {};
  const strip = (s: string) => s.trim().replace(/(市|区)$/, "");
  if (a.state?.trim().endsWith("市")) return strip(a.state);
  const raw =
    a.city || a.town || a.village || a.municipality || a.county || a.state_district || a.city_district || a.district || a.suburb || "";
  const city = raw ? strip(raw) : "";
  return city || fallback.trim();
}

function onlineResultToOption(
  r: NominatimResult,
  kind: "cinema" | "venue",
  fallbackCity: string
): VenueSearchOption | null {
  const display = (r.display_name ?? "").trim();
  const name = (r.name ?? "").trim() || display.split(",")[0]?.trim() || "";
  if (!name) return null;
  const city = deriveOnlineCity(r.address, fallbackCity);
  return {
    id: `online:${r.place_id ?? dedupeKey(name, city)}`,
    name,
    city,
    specs: [],
    collected: false,
    upcoming: false,
    collection: "other",
    source: "online",
    aliases: [],
    isCinema: kind === "cinema",
    address: display || undefined,
  };
}

/** One Photon (photon.komoot.io) GeoJSON feature —
 *  only the properties consumed here. Photon serves
 *  the same OpenStreetMap data as Nominatim from
 *  different infrastructure, so it is the fallback
 *  when Nominatim is unreachable or rate-limiting
 *  (e.g. shared proxy exit IPs getting 403/429). */
interface PhotonFeature {
  properties?: {
    osm_id?: number;
    osm_key?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    locality?: string;
    city?: string;
    county?: string;
    state?: string;
    country?: string;
  };
}

export function photonFeatureToOption(
  f: PhotonFeature,
  kind: "cinema" | "venue",
  fallbackCity: string
): VenueSearchOption | null {
  const p = f.properties ?? {};
  const name = (p.name ?? "").trim();
  if (!name) return null;
  // Bus stops and the like are noise in a venue search.
  if (p.osm_key === "highway") return null;
  const city = deriveOnlineCity(
    { city: p.city, county: p.county, state: p.state, district: p.district },
    fallbackCity
  );
  const streetLine = [p.street, p.housenumber].filter(Boolean).join(" ");
  const address =
    [streetLine, p.district, p.city, p.state, p.country]
      .map((s) => (s ?? "").trim())
      .filter(Boolean)
      .join(", ") || undefined;
  return {
    id: `online:photon:${p.osm_id ?? dedupeKey(name, city)}`,
    name,
    city,
    specs: [],
    collected: false,
    upcoming: false,
    collection: "other",
    source: "online",
    aliases: [],
    isCinema: kind === "cinema",
    address,
  };
}

async function fetchNominatimOptions(
  searchText: string,
  lang: string,
  kind: "cinema" | "venue",
  fallbackCity: string,
  fetchFn: typeof fetch
): Promise<VenueSearchOption[]> {
  const params = new URLSearchParams({
    q: searchText,
    format: "json",
    addressdetails: "1",
    limit: "8",
    "accept-language": lang === "en" ? "en" : "zh-CN",
  });
  const res = await fetchFn(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as NominatimResult[];
  return (Array.isArray(data) ? data : [])
    .map((r) => onlineResultToOption(r, kind, fallbackCity))
    .filter((o): o is VenueSearchOption => o != null);
}

async function fetchPhotonOptions(
  searchText: string,
  lang: string,
  kind: "cinema" | "venue",
  fallbackCity: string,
  fetchFn: typeof fetch
): Promise<VenueSearchOption[]> {
  const params = new URLSearchParams({ q: searchText, limit: "8" });
  // Photon localises only into de/en/fr/it; without a
  // lang it returns local names (Chinese for China).
  if (lang === "en") params.set("lang", "en");
  const res = await fetchFn(`https://photon.komoot.io/api/?${params.toString()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { features?: PhotonFeature[] };
  return (Array.isArray(data.features) ? data.features : [])
    .map((f) => photonFeatureToOption(f, kind, fallbackCity))
    .filter((o): o is VenueSearchOption => o != null);
}

/** Online venue search with a provider chain:
 *  Nominatim first; on a network error, a non-OK
 *  status (403/429/5xx), or zero mapped results,
 *  Photon is tried automatically. "error" is
 *  returned only when both providers fail — a
 *  successful-but-empty Photon answer is a normal
 *  empty result, not a failure. */
export async function searchOnlineVenues(
  searchText: string,
  lang: string,
  kind: "cinema" | "venue",
  fallbackCity: string,
  fetchFn: typeof fetch = fetch
): Promise<{ status: "done" | "error"; results: VenueSearchOption[] }> {
  try {
    const results = await fetchNominatimOptions(searchText, lang, kind, fallbackCity, fetchFn);
    if (results.length > 0) return { status: "done", results };
  } catch {
    // Fall through to Photon.
  }
  try {
    const results = await fetchPhotonOptions(searchText, lang, kind, fallbackCity, fetchFn);
    return { status: "done", results };
  } catch {
    return { status: "error", results: [] };
  }
}

/** Merge the sources into one deduped option list.
 *  Catalogue/user entries win over discovered, which win
 *  over library-only entries; a library duplicate (same
 *  normalised name — or a catalogue alias — in the same
 *  canonical city) attaches its libraryCity to the
 *  surviving option instead of appearing twice. When
 *  several collections' items are merged (the Workshop
 *  other-domains list), the first catalogue row for a
 *  name+city wins and collected / upcoming marks merge. */
export function buildVenueSearchOptions(
  catalogue: VenueSearchCatalogueItem[],
  entries: CatalogueEntry[],
  venueLibrary: Record<string, string[]>
): VenueSearchOption[] {
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const byKey = new Map<string, VenueSearchOption>();
  const options: VenueSearchOption[] = [];

  const add = (option: VenueSearchOption) => {
    const key = dedupeKey(option.name, option.city);
    const existing = byKey.get(key);
    if (existing) {
      if (option.libraryCity && !existing.libraryCity) existing.libraryCity = option.libraryCity;
      existing.collected = existing.collected || option.collected;
      existing.upcoming = existing.upcoming || option.upcoming;
      return;
    }
    byKey.set(key, option);
    options.push(option);
  };

  for (const cat of catalogue) {
    const entry = entryById.get(cat.id);
    add({
      id: cat.id,
      name: cat.name,
      city: cat.city,
      specs: entry?.specs ?? cat.specs,
      collected: entry?.collected ?? false,
      upcoming: entry?.upcoming ?? false,
      collection: cat.collection,
      type: entry?.type ?? cat.type,
      capacity: entry?.capacity ?? cat.capacity,
      source: entry?.source === "user" ? "user" : "catalogue",
      aliases: cat.aliases,
      isCinema: cat.collection === "cinema",
    });
  }

  for (const e of entries) {
    if (e.source !== "discovered") continue;
    add({
      id: e.id,
      name: e.name,
      city: e.city,
      specs: e.specs,
      collected: e.collected,
      upcoming: e.upcoming,
      collection: e.collection,
      type: e.type,
      capacity: e.capacity,
      source: "discovered",
      aliases: [],
      isCinema: e.isCinema,
    });
  }

  for (const [libraryCity, names] of Object.entries(venueLibrary)) {
    for (const name of names) {
      const trimmed = name.trim();
      if (!trimmed) continue;
      const libNorm = normaliseName(trimmed);
      const libCity = canonicalCity(libraryCity);
      // A library name that is a catalogue alias (e.g.
      // 上海影城 for 上海影城SHO) is the same place:
      // attach the library key, don't list it twice.
      const aliasHit = options.find(
        (o) =>
          canonicalCity(o.city) === libCity &&
          o.aliases.some((a) => normaliseName(a) === libNorm)
      );
      if (aliasHit) {
        if (!aliasHit.libraryCity) aliasHit.libraryCity = libraryCity;
        continue;
      }
      add({
        id: `library:${libNorm}|${libCity}`,
        name: trimmed,
        city: libraryCity,
        specs: [],
        collected: false,
        upcoming: false,
        collection: "other",
        source: "library",
        aliases: [],
        isCinema: false,
        libraryCity,
      });
    }
  }

  return options;
}

/** Rank options for a query. Non-empty query: normalised
 *  substring over name + aliases (exact > prefix >
 *  contains > core-contains), row-city matches first,
 *  catalogue before library-only at equal score.
 *  Empty query: the row city's saved library entries +
 *  its catalogue/discovered places; no city → no
 *  results (the dropdown shows a hint instead). */
export function searchVenueOptions(
  options: VenueSearchOption[],
  query: string,
  city: string,
  kind: "cinema" | "venue" = "venue",
  limit = 8
): VenueSearchOption[] {
  const cityCanon = canonicalCity(city);
  const q = normaliseName(query);
  const qc = coreName(query);

  if (!q) {
    if (!cityCanon) return [];
    return options
      .filter((o) => canonicalCity(o.city) === cityCanon)
      .sort((a, b) => {
        const libA = a.libraryCity ? 0 : 1;
        const libB = b.libraryCity ? 0 : 1;
        if (libA !== libB) return libA - libB;
        const activeA = a.collected || a.upcoming;
        const activeB = b.collected || b.upcoming;
        if (activeA !== activeB) return activeA ? -1 : 1;
        const sr = sourceRank(a) - sourceRank(b);
        if (sr !== 0) return sr;
        return a.name.length - b.name.length || a.name.localeCompare(b.name);
      })
      .slice(0, limit);
  }

  const scored: { option: VenueSearchOption; score: number }[] = [];
  for (const o of options) {
    let best = 0;
    for (const cand of [o.name, ...o.aliases]) {
      const n = normaliseName(cand);
      const c = coreName(cand);
      let s = 0;
      if (n === q || (qc && c === qc)) s = 100;
      else if (n.startsWith(q) || (qc && c.startsWith(qc))) s = 80;
      else if (n.includes(q)) s = 60;
      else if (qc.length >= 2 && c.includes(qc)) s = 50;
      if (s > best) best = s;
    }
    if (best === 0) continue;
    const cityBoost = cityCanon && canonicalCity(o.city) === cityCanon ? 30 : 0;
    const kindBoost = kind === "cinema" && o.isCinema ? 2 : 0;
    scored.push({ option: o, score: best + cityBoost + kindBoost });
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const sr = sourceRank(a.option) - sourceRank(b.option);
      if (sr !== 0) return sr;
      const activeA = a.option.collected || a.option.upcoming;
      const activeB = b.option.collected || b.option.upcoming;
      if (activeA !== activeB) return activeA ? -1 : 1;
      return (
        a.option.name.length - b.option.name.length ||
        a.option.name.localeCompare(b.option.name)
      );
    })
    .slice(0, limit)
    .map((s) => s.option);
}

export default function VenueSearch(props: {
  value: string;
  onChange: (value: string) => void;
  onPick: (option: VenueSearchOption) => void;
  options: VenueSearchOption[];
  /** The row's current city — ranking context. */
  city: string;
  kind: "cinema" | "venue";
  placeholder: string;
  className?: string;
  inputClassName?: string;
  onDeleteLibrary?: (option: VenueSearchOption) => void;
  /** An online (Nominatim) result was picked: the parent
   *  saves it into the venue library. */
  onSaveOnline?: (option: VenueSearchOption) => void;
}) {
  const lang = useLang();
  const S = STRINGS[lang];
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState(props.value);
  const [activeIndex, setActiveIndex] = useState(-1);

  // Light debounce so fast typing doesn't thrash ranking.
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(props.value), 80);
    return () => window.clearTimeout(t);
  }, [props.value]);

  const results = useMemo(
    () => searchVenueOptions(props.options, debouncedQuery, props.city, props.kind),
    [props.options, debouncedQuery, props.city, props.kind]
  );

  // ── 联网搜索（OpenStreetMap，无需 Key） ──
  // Nominatim 优先，失败 / 无结果时自动切 Photon
  // （同一份 OSM 数据、不同基础设施，代理出口 IP
  // 被限流时仍可达）；两边都失败才显示失败提示。
  // 本地搜不到时停顿约 600ms 自动联网搜一次；
  // 本地有结果时仍可点「联网搜索」手动搜。最近
  // 一次查询的结果缓存在状态里，同一查询不重复
  // 请求。请求里只有查询文字（+ 城市上下文）。
  const queryText = props.value.trim();
  const cityContext = props.city.trim();
  const onlineSearchText = cityContext ? `${queryText} ${cityContext}` : queryText;
  const onlineKey = `${lang}|${onlineSearchText}`;
  const [online, setOnline] = useState<{
    key: string;
    status: "idle" | "loading" | "done" | "error";
    results: VenueSearchOption[];
  }>({ key: "", status: "idle", results: [] });
  const onlineReqRef = useRef(0);
  const onlineForKey = online.key === onlineKey ? online : null;
  // 本地结果优先：联网结果与本地（图鉴 / 库 / 已发现）
  // 同名同城的去掉，本地那条已经在上面了。
  const visibleOnline = useMemo(() => {
    if (!onlineForKey || onlineForKey.status !== "done") return [];
    const localKeys = new Set<string>();
    for (const o of props.options) {
      localKeys.add(dedupeKey(o.name, o.city));
      for (const a of o.aliases) localKeys.add(dedupeKey(a, o.city));
    }
    const seen = new Set<string>();
    return onlineForKey.results.filter((o) => {
      const k = dedupeKey(o.name, o.city);
      if (localKeys.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [onlineForKey, props.options]);
  const combined = useMemo(() => [...results, ...visibleOnline], [results, visibleOnline]);

  const runOnlineSearch = async () => {
    if (!queryText) return;
    if (onlineForKey?.status === "loading" || onlineForKey?.status === "done") return;
    const req = ++onlineReqRef.current;
    setOnline({ key: onlineKey, status: "loading", results: [] });
    const outcome = await searchOnlineVenues(onlineSearchText, lang, props.kind, cityContext);
    if (onlineReqRef.current !== req) return;
    setOnline({ key: onlineKey, status: outcome.status, results: outcome.results });
  };

  // 本地结果为空时自动联网搜：输入停顿约 600ms 后
  // 发起，同一查询只自动搜一次（失败后不再自动
  // 重试，「联网搜索」按钮仍可手动重试）。本地有
  // 结果时不自动搜，保留手动按钮。
  const runOnlineSearchRef = useRef(runOnlineSearch);
  runOnlineSearchRef.current = runOnlineSearch;
  useEffect(() => {
    if (!open) return;
    if (debouncedQuery.trim().length < 2) return;
    if (results.length > 0) return;
    if (onlineForKey && onlineForKey.status !== "idle") return;
    const t = window.setTimeout(() => runOnlineSearchRef.current(), 600);
    return () => window.clearTimeout(t);
  }, [open, debouncedQuery, results, onlineForKey]);

  useEffect(() => {
    setActiveIndex(combined.length > 0 ? 0 : -1);
  }, [combined]);

  const pick = (option: VenueSearchOption) => {
    if (option.source === "online") props.onSaveOnline?.(option);
    props.onPick(option);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) => (combined.length === 0 ? -1 : (i + 1) % combined.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) =>
        combined.length === 0 ? -1 : (i - 1 + combined.length) % combined.length
      );
    } else if (e.key === "Enter") {
      if (open && activeIndex >= 0 && combined[activeIndex]) {
        e.preventDefault();
        pick(combined[activeIndex]);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const hasLibraryResult = results.some((o) => o.libraryCity);

  return (
    <div
      ref={rootRef}
      className={`venue-search ${props.className ?? ""}`}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <input
        value={props.value}
        onChange={(e) => {
          props.onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          setDebouncedQuery(props.value);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={props.placeholder}
        className={props.inputClassName}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined
        }
        autoComplete="off"
      />
      {open && (
        <div className="venue-search-menu" role="listbox" id={listId}>
          {results.length === 0 && visibleOnline.length === 0 && onlineForKey?.status !== "loading" ? (
            <p className="venue-search-hint">
              {debouncedQuery.trim() || props.city.trim()
                ? S.noResults
                : S.venueSearchHint}
            </p>
          ) : (
            results.map((o, i) => (
              <div
                key={o.id}
                id={`${listId}-opt-${i}`}
                role="option"
                aria-selected={i === activeIndex}
                className={`venue-search-option${i === activeIndex ? " venue-search-option-active" : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActiveIndex(i)}
              >
                <span className="venue-search-main">
                  <span className="venue-search-name">{o.name}</span>
                  {(o.city || o.specs.length > 0 || o.type || o.capacity != null || o.collected || o.upcoming) && (
                    <span className="venue-search-meta">
                      {o.city && <span className="venue-search-city">{o.city}</span>}
                      {o.specs.slice(0, 3).map((s) => (
                        <span key={s} className="venue-search-spec">
                          {specLabel(lang, s)}
                        </span>
                      ))}
                      {o.type && (
                        <span className="venue-search-spec">{venueTypeLabel(lang, o.type)}</span>
                      )}
                      {o.capacity != null && (
                        <span className="venue-search-spec">{o.collection === "exhibition" ? areaLabel(lang, o.capacity) : capacityLabel(lang, o.capacity)}</span>
                      )}
                      {o.collected && (
                        <span className="venue-search-collected">{S.collectedMark}</span>
                      )}
                      {o.upcoming && (
                        <span className="venue-search-upcoming">{S.upcomingMark}</span>
                      )}
                    </span>
                  )}
                </span>
                {o.libraryCity && props.onDeleteLibrary && (
                  <button
                    type="button"
                    aria-label={S.deleteLibAria}
                    className="venue-search-delete"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onDeleteLibrary?.(o);
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            ))
          )}
          {visibleOnline.length > 0 && (
            <>
              <p className="venue-search-group">{S.onlineResults}</p>
              {visibleOnline.map((o, j) => {
                const i = results.length + j;
                return (
                  <div
                    key={o.id}
                    id={`${listId}-opt-${i}`}
                    role="option"
                    aria-selected={i === activeIndex}
                    className={`venue-search-option${i === activeIndex ? " venue-search-option-active" : ""}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(o);
                    }}
                    onMouseEnter={() => setActiveIndex(i)}
                  >
                    <span className="venue-search-main">
                      <span className="venue-search-name">{o.name}</span>
                      {(o.city || o.address) && (
                        <span className="venue-search-meta">
                          {o.city && <span className="venue-search-city">{o.city}</span>}
                          {o.address && <span className="venue-search-address">{o.address}</span>}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </>
          )}
          {onlineForKey?.status === "done" && onlineForKey.results.length === 0 && queryText && (
            <>
              <p className="venue-search-group">{S.onlineResults}</p>
              <p className="venue-search-hint">{S.onlineNoResults}</p>
            </>
          )}
          {onlineForKey?.status === "loading" && (
            <p className="venue-search-hint">{S.onlineSearching}</p>
          )}
          {onlineForKey?.status === "error" && (
            <p className="venue-search-hint">{S.onlineError}</p>
          )}
          {queryText && onlineForKey?.status !== "done" && onlineForKey?.status !== "loading" && (
            <button
              type="button"
              className="venue-search-online-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={runOnlineSearch}
            >
              {S.onlineSearch.replace("{q}", queryText)}
            </button>
          )}
          {hasLibraryResult && <p className="venue-search-foot">{S.deleteLibHint}</p>}
        </div>
      )}
    </div>
  );
}
