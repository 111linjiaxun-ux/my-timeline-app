import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { loadCheckins } from "../lib/checkins";
import {
  SPEC_PRESETS,
  TYPE_PRESETS,
  COUNTRY_PRESETS,
  loadCinemaTags,
  saveCinemaTag,
  type CinemaTagOverride,
} from "../lib/cinemaTags";
import {
  EXHIBITION_SCALE_KEYS,
  LIVE_SCALE_KEYS,
  SPORTS_SCALE_KEYS,
  STAGE_SCALE_KEYS,
  addUserCinema,
  applyFilters,
  buildCatalogueEntries,
  buildResultTree,
  citySectionKey,
  countByFacet,
  countByStatus,
  defaultCompendiumFilters,
  deleteUserCinema,
  entryProvince,
  facetSelection,
  filtersAreDefault,
  geoFacetVisibility,
  loadUserCatalogue,
  pruneFilterSelections,
  restoreCollectionUiState,
  serialiseCollectionUiState,
  statusesAreAll,
  toggleFacetValue,
  type CatalogueEntry,
  type CatalogueCinema,
  type CollectionUiState,
  type CompendiumFilters,
  type FacetName,
  type ProvinceInfo,
  type StatusKey,
} from "../lib/cinemaCatalogue";
import {
  COLLECTION_META,
  buildVenueEntries,
  exhibitionEntryVenue,
  summariseCollection,
  type CollectionKind,
} from "../lib/venueCollections";
import {
  STAGE_CATALOGUE,
  STAGE_TYPE_PRESETS,
  addStageUserVenue,
  deleteStageUserVenue,
  loadStageUserCatalogue,
  type StageVenue,
} from "../lib/stageCatalogue";
import {
  LIVE_CATALOGUE,
  LIVE_TYPE_PRESETS,
  addLiveUserVenue,
  deleteLiveUserVenue,
  loadLiveUserCatalogue,
  type LiveVenue,
} from "../lib/liveCatalogue";
import {
  SPORTS_CATALOGUE,
  SPORTS_TYPE_PRESETS,
  addSportsUserVenue,
  deleteSportsUserVenue,
  loadSportsUserCatalogue,
  type SportsVenue,
} from "../lib/sportsCatalogue";
import {
  EXHIBITION_CATALOGUE,
  EXHIBITION_TYPE_PRESETS,
  addExhibitionUserVenue,
  deleteExhibitionUserVenue,
  loadExhibitionUserCatalogue,
  type ExhibitionVenue,
} from "../lib/exhibitionCatalogue";
import {
  EXHIBITION_TAGS_KEY,
  LIVE_TAGS_KEY,
  SPORTS_TAGS_KEY,
  STAGE_TAGS_KEY,
  loadVenueTags,
  saveVenueTag,
  type VenueTagOverride,
} from "../lib/venueTags";
import { categoryBg, categoryGutterLabel, loadCategoryList } from "../lib/categories";
import { occurrenceDateLabelLang, subTypeLabel, subTypeLabelEn, type SubType } from "../types/event";
import type { CheckinDate, VenueVisit } from "../lib/checkins";
import {
  STRINGS,
  useLang,
  areaLabel,
  capacityLabel,
  collectedOf,
  needsVenueHint,
  visitTimes,
  entryCount,
  resultCount,
  cinemaTypeLabel,
  scaleLabel,
  specLabel,
  countryLabel,
  venueCollectionStats,
  venueTypeLabel,
  type Lang,
} from "../lib/i18n";

/* VenueCollectionPage — one of the five 场馆册 venue
   collections （电影 / 表演 / 演出 / 体育 / 展览）,
   parameterized by `kind`. The cinema page keeps its
   compendium behaviour (specs facet, cinema tag
   editor, add-cinema, its original filter-cache
   key); the stage, live, sports and exhibition pages
   swap specs for a 类型 facet over the researched
   venue types plus a 规模 facet from capacity (the
   exhibition book's capacity carries exhibition
   area in ㎡, labelled 展览面积）, with their own tag
   stores (stageTags / liveTags / sportsTags /
   exhibitionTags), user catalogues and cache keys.
 *
 * Browsing is streaming-style: multi-select chip
 * facets （国家 / 省 / 城市 / 类型 / 规格·规模， OR
 * within a facet, AND across), a multi-select 状态
 * （已收集 / 即将前往 / 未收集， default 已收集 +
 * 即将前往） and a name/city/alias search. The
 * geographic groups disclose progressively — 省 only
 * once 中国 is selected, 市 only once a province or
 * a non-China country is selected, Chinese cities
 * only through their province. Facet options
 * recompute against every other facet, and
 * selections that become unreachable are pruned.
 * The right side is results-only: city groups render
 * only where matching entries exist, each under one
 * compact path header line （南京 · 江苏省 · 中国）
 * with its 已收集 n/m, always expanded, with no
 * collapse controls — narrowing happens entirely in
 * the left sidebar. Below 900px the sidebar folds
 * behind a 筛选 toggle.
 *
 * Cards: collected = lit white + 已收集 stamp;
 * upcoming-only = pale blue + 即将前往 stamp +
 * nearest date + event title; both = lit + both
 * marks; uncollected = grey + 未收集. Tapping a
 * collected card opens its most recent attended
 * event, an upcoming card its upcoming event, a
 * 待填写 card its event (to fill the venue in), an
 * uncollected card its tag editor; 标签 on every
 * named card edits its tags. Flat style: grey page,
 * Playfair italic names, mono labels, brick red
 * #b3402f (collected) and a quiet blue (upcoming)
 * as the only accents.
 *
 * The browsing state (filters, search, the
 * narrow-screen sidebar toggle and both scroll
 * positions) is cached per page in sessionStorage,
 * so opening an event and coming back restores the
 * view; closing the tab resets it. */

function readCollectionUiRaw(cacheKey: string): string | null {
  try {
    return sessionStorage.getItem(cacheKey);
  } catch {
    return null;
  }
}

function writeCollectionUiRaw(cacheKey: string, raw: string): void {
  try {
    sessionStorage.setItem(cacheKey, raw);
  } catch {
    /* Storage unavailable — the page simply keeps
       its state in memory for this visit. */
  }
}

interface EditorDraft {
  entry: CatalogueEntry;
  country: string;
  specs: string[];
  type?: string;
  /** Capacity as typed text (stage / live / sports); "" =
   *  untagged. */
  capacity: string;
}

interface AddDraft {
  name: string;
  city: string;
  country: string;
  specs: string[];
  type?: string;
  capacity: string;
  error: boolean;
}

interface FacetOption {
  value: string;
  label: string;
  count: number;
}

/** Cinema type facet order: the cinema types, then
 *  场馆 (kept for old caches), then 其他. */
const CINEMA_TYPE_FACET_ORDER = ["independent", "chain", "archive", "gt", "venue", "other"];

/** Group-header progress: 已收集 n/m over the group's
 *  named entries (plus its upcoming count when it
 *  has one); plain entry counts for groups without
 *  named entries （待填写 groups). */
export function sectionCount(lang: Lang, list: CatalogueEntry[]): string {
  const named = list.filter((e) => !e.needsVenue);
  if (named.length === 0) return entryCount(lang, list.length);
  const base = collectedOf(lang, named.filter((e) => e.collected).length, named.length);
  const upcoming = named.filter((e) => e.upcoming).length;
  if (upcoming === 0) return base;
  return lang === "zh" ? `${base} · 即将前往 ${upcoming}` : `${base} · ${upcoming} upcoming`;
}

type ResultTree = ReturnType<typeof buildResultTree>;

/** Results-only rendering: prune every country /
 *  province / city branch that contains no matching
 *  entries, so the right side never shows an empty
 *  group header. The sidebar alone decides what
 *  matches; every surviving group renders expanded. */
function pruneResultTree(tree: ResultTree): ResultTree {
  return tree
    .map((countrySection) => {
      if (countrySection.provinces) {
        const provinces = countrySection.provinces
          .map((provinceSection) => {
            const cities = provinceSection.cities.filter((city) => city.entries.length > 0);
            return {
              ...provinceSection,
              cities,
              entries: cities.flatMap((city) => city.entries),
            };
          })
          .filter((provinceSection) => provinceSection.entries.length > 0);
        return {
          ...countrySection,
          provinces,
          entries: provinces.flatMap((provinceSection) => provinceSection.entries),
        };
      }
      const cities = (countrySection.cities ?? []).filter((city) => city.entries.length > 0);
      return {
        ...countrySection,
        cities,
        entries: cities.flatMap((city) => city.entries),
      };
    })
    .filter((countrySection) => countrySection.entries.length > 0);
}

/** One multi-select facet group in the sidebar: a
 *  small mono label (with a selected-count badge)
 *  over toggle chips wrapping inside the rail. A
 *  group with no reachable options renders nothing. */
function FacetGroup({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: FacetOption[];
  selected: string[];
  onToggle: (value: string) => void;
}) {
  if (options.length === 0) return null;
  return (
    <div className="facet-group">
      <p className="facet-group-label">
        {label}
        {selected.length > 0 && <span className="facet-group-count">{selected.length}</span>}
      </p>
      <div className="facet-group-chips">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={selected.includes(o.value)}
            className={`filter-chip ${selected.includes(o.value) ? "filter-chip-active" : ""}`}
            onClick={() => onToggle(o.value)}
          >
            {o.label}
            <span className="filter-chip-count">{o.count}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The multi-select 状态 group: 已收集 / 即将前往 /
 *  未收集 toggle chips with reachable counts. */
function StatusGroup({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: { value: StatusKey; label: string; count: number }[];
  selected: StatusKey[];
  onToggle: (value: StatusKey) => void;
}) {
  return (
    <div className="facet-group">
      <p className="facet-group-label">
        {label}
        {!statusesAreAll(selected) && (
          <span className="facet-group-count">{selected.length}</span>
        )}
      </p>
      <div className="facet-group-chips">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={selected.includes(o.value)}
            className={`filter-chip ${selected.includes(o.value) ? "filter-chip-active" : ""}`}
            onClick={() => onToggle(o.value)}
          >
            {o.label}
            <span className="filter-chip-count">{o.count}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** One city group on the results side: a single
 *  国家 → 省 → 市 path flattened to one header line,
 *  so one collected venue never stacks three
 *  headers. */
export interface CityGroup {
  key: string;
  /** Canonical city; "" = 未填城市. */
  city: string;
  /** Province of a Chinese city; undefined elsewhere
   *  and for 未标注省份. */
  province?: ProvinceInfo;
  /** Canonical country; "" = 未标注国家. */
  country: string;
  entries: CatalogueEntry[];
}

/** Flatten the pruned result tree to city groups,
 *  preserving the 国家 → 省 → 市 ordering. */
export function flattenCityGroups(tree: ResultTree): CityGroup[] {
  const groups: CityGroup[] = [];
  for (const cs of tree) {
    if (cs.provinces) {
      for (const ps of cs.provinces) {
        for (const citySec of ps.cities) {
          groups.push({
            key: citySectionKey(cs.country, ps.provinceKey, citySec.city),
            city: citySec.city,
            province: ps.province,
            country: cs.country,
            entries: citySec.entries,
          });
        }
      }
    } else {
      for (const citySec of cs.cities ?? []) {
        groups.push({
          key: citySectionKey(cs.country, "-", citySec.city),
          city: citySec.city,
          country: cs.country,
          entries: citySec.entries,
        });
      }
    }
  }
  return groups;
}

/** The mono path remainder after the city name:
 *  province (when known and not the municipality
 *  itself — 上海市 adds nothing after 上海）, then
 *  country. An unknown province or country segment
 *  is simply omitted. */
export function cityPathSegments(group: CityGroup, lang: Lang): string[] {
  const segments: string[] = [];
  const p = group.province;
  if (p && p.zh !== group.city && p.zh !== `${group.city}市`) {
    segments.push(lang === "zh" ? p.zh : p.en);
  }
  if (group.country) segments.push(countryLabel(lang, group.country));
  return segments;
}

/** A city group's single header line: the city name
 *  in Playfair italic, the 省 · 国家 path in small
 *  mono, and the group's 已收集 n/m once,
 *  right-aligned, over one thin rule. */
function CityPathHead({ group, lang }: { group: CityGroup; lang: Lang }) {
  const segments = cityPathSegments(group, lang);
  return (
    <h3 className="flex w-full items-baseline gap-[10px] border-b border-dotted border-ink/20 px-[2px] py-[8px] text-left">
      <span className="font-script text-xl leading-tight text-ink">
        {group.city || STRINGS[lang].groupNoCity}
      </span>
      {segments.length > 0 && (
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
          · {segments.join(" · ")}
        </span>
      )}
      <span className="ml-auto font-mono text-[10px] text-muted">
        {sectionCount(lang, group.entries)}
      </span>
    </h3>
  );
}

/** One venue card, shared by the four collection
 *  pages and the hub's 其他场馆 list. `onEditTags`
 *  is omitted on the hub (no catalogue behind those
 *  venues), which hides the 标签 button there. */
export function EntryCard({
  entry,
  lang,
  tagFor,
  bgFor,
  onOpen,
  onOpenDetail,
  onEditTags,
}: {
  entry: CatalogueEntry;
  lang: Lang;
  tagFor: (label: string) => string;
  bgFor: (label: string) => string;
  onOpen: (eventId: string) => void;
  /** Collected / upcoming named cards open the venue
   *  detail panel (all visit records) instead of jumping
   *  straight to one event. */
  onOpenDetail?: (entry: CatalogueEntry) => void;
  onEditTags?: (entry: CatalogueEntry) => void;
}) {
  const S = STRINGS[lang];
  const active = entry.collected || entry.upcoming || entry.needsVenue;
  const placeLine = [entry.city, entry.country ? countryLabel(lang, entry.country) : ""]
    .filter(Boolean)
    .join(" · ");
  const mark =
    entry.source === "user"
      ? S.markUser
      : entry.source === "discovered"
        ? S.markDiscovered
        : "";
  const handleTap = () => {
    // Named collected / upcoming venues open the detail
    // panel with every visit record; 待填写 cards keep
    // opening their event (the fix is naming the venue
    // there); untouched catalogue cards open the tag
    // editor, as before.
    if (!entry.needsVenue && (entry.collected || entry.upcoming) && onOpenDetail) {
      onOpenDetail(entry);
    } else if (entry.collected && entry.latestEventId) {
      onOpen(entry.latestEventId);
    } else if (entry.upcoming && entry.upcomingEventId) {
      onOpen(entry.upcomingEventId);
    } else if (entry.needsVenue && entry.latestEventId) {
      onOpen(entry.latestEventId);
    } else if (onEditTags) {
      onEditTags(entry);
    }
  };
  const upcomingLine = entry.upcoming
    ? entry.upcomingOngoing
      ? `${S.upcomingOngoing} · ${entry.upcomingStartDate ? occurrenceDateLabelLang(entry.upcomingStartDate, lang) : ""}`
      : entry.upcomingDate
        ? occurrenceDateLabelLang(entry.upcomingDate, lang)
        : ""
    : "";
  return (
    <div className="relative h-full">
      <button
        type="button"
        onClick={handleTap}
        className={`compendium-card flex h-full w-full flex-col text-left ${
          entry.needsVenue
            ? "compendium-card-needs"
            : entry.collected
              ? ""
              : entry.upcoming
                ? "compendium-card-upcoming"
                : "compendium-card-uncollected"
        }`}
      >
        <p
          className={`font-script text-[15px] leading-snug ${
            active ? "text-ink" : "text-ink/45"
          } ${entry.collected || entry.upcoming ? "pr-12" : ""}`}
        >
          {entry.name}
        </p>
        {/* Dashed perforation — the ticket tear line. */}
        <div className="my-1.5 border-t border-dashed border-ink/20" aria-hidden />
        {entry.needsVenue ? (
          <>
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#b3402f]">
              {entry.isCinema ? S.needsCinema : S.needsVenue}
            </p>
            {placeLine && (
              <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-muted">{placeLine}</p>
            )}
          </>
        ) : (
          <>
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted">
              {placeLine || S.groupNoCity}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {entry.collection === "cinema" &&
                entry.specs.map((s) => (
                  <span key={s} className="tag-chip tag-chip-spec">
                    {specLabel(lang, s)}
                  </span>
                ))}
              {entry.type && (
                <span className="tag-chip tag-chip-type">
                  {entry.collection === "cinema"
                    ? cinemaTypeLabel(lang, entry.type)
                    : venueTypeLabel(lang, entry.type)}
                </span>
              )}
              {entry.capacity != null && (
                <span className="tag-chip tag-chip-type">
                  {entry.collection === "exhibition"
                    ? areaLabel(lang, entry.capacity)
                    : capacityLabel(lang, entry.capacity)}
                </span>
              )}
              {mark && <span className="tag-chip tag-chip-mark">{mark}</span>}
              {active && entry.category && (
                <span className="tag-chip tag-chip-cat" style={{ backgroundColor: bgFor(entry.category) }}>
                  {tagFor(entry.category)}
                </span>
              )}
            </div>
          </>
        )}
        <div className="mt-auto pt-1.5 pr-12">
          {entry.collected || (entry.needsVenue && entry.count > 0) ? (
            <p className="font-mono text-[10px] text-muted">
              {visitTimes(lang, entry.count)}
              {entry.latestDate ? ` · ${occurrenceDateLabelLang(entry.latestDate, lang)}` : ""}
            </p>
          ) : null}
          {entry.upcoming ? (
            <p className="font-mono text-[10px] text-[#2f5fb3]">
              {S.upcomingMark}
              {upcomingLine ? ` · ${upcomingLine}` : ""}
              {!entry.needsVenue && entry.upcomingTitle ? ` · ${entry.upcomingTitle}` : ""}
            </p>
          ) : null}
          {!entry.collected && !entry.upcoming && !entry.needsVenue ? (
            <p className="font-mono text-[10px] text-muted">{S.uncollectedMark}</p>
          ) : null}
        </div>
      </button>
      {entry.collected && (
        <span className="collected-stamp" aria-hidden>
          {S.collectedMark}
        </span>
      )}
      {entry.upcoming && (
        <span
          className={`upcoming-stamp ${entry.collected ? "upcoming-stamp-below" : ""}`}
          aria-hidden
        >
          {S.upcomingMark}
        </span>
      )}
      {onEditTags && !entry.needsVenue && (
        <button
          type="button"
          className="tag-edit-btn absolute right-2 bottom-2"
          onClick={() => onEditTags(entry)}
        >
          {S.tagEdit}
        </button>
      )}
    </div>
  );
}

/** Visit date as yyyy.mm.dd (the 记录 trace format). */
function visitDateText(d: CheckinDate | undefined, lang: Lang): string {
  if (!d) return STRINGS[lang].noDateYet;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.year}.${p(d.month)}.${p(d.day)}`;
}

/** The small detail line under a visit's title: film
 *  name （影展 / 电影节）, sub-type, yearly year, and
 *  进行中 for an ongoing upcoming run. */
function visitDetailText(v: VenueVisit, lang: Lang): string {
  const parts: string[] = [];
  if (v.film) parts.push(v.film);
  if (v.subType) {
    parts.push(lang === "zh" ? subTypeLabel(v.subType as SubType) : subTypeLabelEn(v.subType as SubType));
  }
  if (v.year != null) parts.push(lang === "zh" ? `${v.year}年` : `${v.year}`);
  if (v.ongoing) parts.push(STRINGS[lang].upcomingOngoing);
  return parts.join(" · ");
}

/** Venue detail panel: tapping a collected or
 *  upcoming venue card opens this — the venue's
 *  name, place, chips and stamps, then EVERY visit
 *  record （到访记录 newest first, 即将前往 soonest
 *  first). A visit row opens that event's edit form.
 *  Shared by the five collection pages and the hub. */
export function VenueDetailPanel({
  entry,
  lang,
  tagFor,
  bgFor,
  onOpenEvent,
  onClose,
  onEditTags,
}: {
  entry: CatalogueEntry;
  lang: Lang;
  tagFor: (label: string) => string;
  bgFor: (label: string) => string;
  onOpenEvent: (eventId: string) => void;
  onClose: () => void;
  onEditTags?: (entry: CatalogueEntry) => void;
}) {
  const S = STRINGS[lang];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const placeLine = [entry.city, entry.country ? countryLabel(lang, entry.country) : ""]
    .filter(Boolean)
    .join(" · ");
  const mark =
    entry.source === "user" ? S.markUser : entry.source === "discovered" ? S.markDiscovered : "";
  const visitRow = (v: VenueVisit, i: number) => (
    <button
      key={`${v.eventId}-${i}`}
      type="button"
      onClick={() => onOpenEvent(v.eventId)}
      className="w-full text-left flex gap-3 py-2 border-t border-dotted border-ink/10 first:border-t-0 hover:bg-[#faf7f1] rounded-sm px-1 -mx-1"
    >
      <span className="font-mono text-[11px] text-muted w-[78px] shrink-0 pt-0.5">
        {visitDateText(v.date, lang)}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] leading-snug text-ink break-words">{v.eventTitle}</span>
        {visitDetailText(v, lang) && (
          <span className="block text-[11px] leading-snug text-muted break-words mt-0.5">
            {visitDetailText(v, lang)}
          </span>
        )}
      </span>
    </button>
  );
  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-label={entry.name}
    >
      <div
        className="bg-white rounded-2xl shadow-card w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 pt-4 pb-3 border-b border-dotted border-ink/15">
          <div className="flex items-start justify-between gap-2">
            <p className="font-script text-[22px] leading-tight text-ink min-w-0">{entry.name}</p>
            <button
              type="button"
              aria-label={S.closeVenueDetail}
              onClick={onClose}
              className="shrink-0 w-8 h-8 flex items-center justify-center rounded-full text-muted hover:bg-[#f1f1f2] hover:text-ink"
            >
              ×
            </button>
          </div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted mt-1">
            {placeLine || S.groupNoCity}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {entry.collection === "cinema" &&
              entry.specs.map((s) => (
                <span key={s} className="tag-chip tag-chip-spec">
                  {specLabel(lang, s)}
                </span>
              ))}
            {entry.type && (
              <span className="tag-chip tag-chip-type">
                {entry.collection === "cinema"
                  ? cinemaTypeLabel(lang, entry.type)
                  : venueTypeLabel(lang, entry.type)}
              </span>
            )}
            {entry.capacity != null && (
              <span className="tag-chip tag-chip-type">
                {entry.collection === "exhibition"
                  ? areaLabel(lang, entry.capacity)
                  : capacityLabel(lang, entry.capacity)}
              </span>
            )}
            {mark && <span className="tag-chip tag-chip-mark">{mark}</span>}
            {entry.category && (
              <span className="tag-chip tag-chip-cat" style={{ backgroundColor: bgFor(entry.category) }}>
                {tagFor(entry.category)}
              </span>
            )}
            {entry.collected && (
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#b3402f] border border-[#b3402f]/50 rounded px-1.5 py-0.5">
                {S.collectedMark}
              </span>
            )}
            {entry.upcoming && (
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#2f5fb3] border border-[#2f5fb3]/50 rounded px-1.5 py-0.5">
                {S.upcomingMark}
              </span>
            )}
            {onEditTags && (
              <button
                type="button"
                className="tag-edit-btn ml-auto"
                onClick={() => onEditTags(entry)}
              >
                {S.tagEdit}
              </button>
            )}
          </div>
        </div>
        <div className="px-4 py-3 overflow-y-auto overscroll-contain">
          {entry.visits.length > 0 && (
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-muted">
                {S.visitRecords} · {visitTimes(lang, entry.visits.length)}
              </p>
              <div className="mt-1">{entry.visits.map(visitRow)}</div>
            </div>
          )}
          {entry.upcomingVisits.length > 0 && (
            <div className={entry.visits.length > 0 ? "mt-4" : ""}>
              <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-[#2f5fb3]">
                {S.upcomingMark} · {visitTimes(lang, entry.upcomingVisits.length)}
              </p>
              <div className="mt-1">{entry.upcomingVisits.map(visitRow)}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function VenueCollectionPage({ kind }: { kind: CollectionKind }) {
  const lang = useLang();
  const navigate = useNavigate();
  const data = useMemo(loadCheckins, []);
  const categories = useMemo(loadCategoryList, []);
  const [cinemaTags, setCinemaTags] = useState<Record<string, CinemaTagOverride>>(loadCinemaTags);
  const [cinemaUser, setCinemaUser] = useState<CatalogueCinema[]>(loadUserCatalogue);
  const [stageTags, setStageTags] = useState<Record<string, VenueTagOverride>>(() =>
    loadVenueTags(STAGE_TAGS_KEY)
  );
  const [stageUser, setStageUser] = useState<StageVenue[]>(loadStageUserCatalogue);
  const [liveTags, setLiveTags] = useState<Record<string, VenueTagOverride>>(() =>
    loadVenueTags(LIVE_TAGS_KEY)
  );
  const [liveUser, setLiveUser] = useState<LiveVenue[]>(loadLiveUserCatalogue);
  const [sportsTags, setSportsTags] = useState<Record<string, VenueTagOverride>>(() =>
    loadVenueTags(SPORTS_TAGS_KEY)
  );
  const [sportsUser, setSportsUser] = useState<SportsVenue[]>(loadSportsUserCatalogue);
  const [exhibitionTags, setExhibitionTags] = useState<Record<string, VenueTagOverride>>(() =>
    loadVenueTags(EXHIBITION_TAGS_KEY)
  );
  const [exhibitionUser, setExhibitionUser] = useState<ExhibitionVenue[]>(loadExhibitionUserCatalogue);
  const [editor, setEditor] = useState<EditorDraft | null>(null);
  const [detail, setDetail] = useState<CatalogueEntry | null>(null);
  const [addDraft, setAddDraft] = useState<AddDraft | null>(null);
  const S = STRINGS[lang];
  const cacheKey = COLLECTION_META[kind].cacheKey;

  const entries = useMemo(() => {
    if (kind === "cinema") return buildCatalogueEntries(data, cinemaTags, cinemaUser);
    if (kind === "stage") {
      return buildVenueEntries("stage", STAGE_CATALOGUE, stageUser, data, stageTags);
    }
    if (kind === "sports") {
      return buildVenueEntries("sports", SPORTS_CATALOGUE, sportsUser, data, sportsTags);
    }
    if (kind === "exhibition") {
      return buildVenueEntries(
        "exhibition",
        EXHIBITION_CATALOGUE.map(exhibitionEntryVenue),
        exhibitionUser.map(exhibitionEntryVenue),
        data,
        exhibitionTags
      );
    }
    return buildVenueEntries("live", LIVE_CATALOGUE, liveUser, data, liveTags);
  }, [kind, data, cinemaTags, cinemaUser, stageTags, stageUser, liveTags, liveUser, sportsTags, sportsUser, exhibitionTags, exhibitionUser]);
  const summary = useMemo(() => summariseCollection(entries), [entries]);
  const needsCount = useMemo(
    () => entries.filter((e) => e.needsVenue).length,
    [entries]
  );
  const hasActive = summary.collected > 0 || summary.upcoming > 0 || needsCount > 0;

  /* Browsing state restored from this page's session
   * cache (filters pruned against the current
   * entries), so returning from an event lands where
   * the user left. Stored section overrides from
   * older versions are deliberately ignored: result
   * groups no longer collapse. */
  const [restoredUi] = useState<CollectionUiState>(() => {
    const restored = restoreCollectionUiState(entries, readCollectionUiRaw(cacheKey));
    return { ...restored, openKeys: [], closedKeys: [] };
  });
  const [filters, setFilters] = useState<CompendiumFilters>(restoredUi.filters);
  const [filtersOpen, setFiltersOpen] = useState(restoredUi.filtersOpen);

  const sidebarRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef({
    y: restoredUi.scrollY,
    sidebar: restoredUi.sidebarScrollTop,
  });
  const scrollRestoredRef = useRef(false);
  const uiStateRef = useRef<CollectionUiState>(restoredUi);
  const persistNow = useCallback(() => {
    writeCollectionUiRaw(
      cacheKey,
      serialiseCollectionUiState({
        ...uiStateRef.current,
        scrollY: scrollRef.current.y,
        sidebarScrollTop: scrollRef.current.sidebar,
      })
    );
  }, [cacheKey]);

  /* Persist on every browsing-state change (clearing
   * the filters therefore overwrites the cache with
   * the cleared state). Scroll positions ride along
   * from scrollRef, which starts at the restored
   * values so an early save can never zero them. */
  useEffect(() => {
    uiStateRef.current = {
      filters,
      // Result groups are always expanded now; keep
      // the legacy fields empty so old overrides can
      // never resurrect a collapsed view.
      openKeys: [],
      closedKeys: [],
      filtersOpen,
      scrollY: scrollRef.current.y,
      sidebarScrollTop: scrollRef.current.sidebar,
    };
    persistNow();
  }, [filters, filtersOpen, persistNow]);

  /* Restore both scroll positions after the restored
   * results have rendered; retry once on the next
   * frame in case the content height was not ready. */
  useEffect(() => {
    const targetY = restoredUi.scrollY;
    const targetSidebar = restoredUi.sidebarScrollTop;
    let cancelled = false;
    let raf2 = 0;
    const apply = () => {
      window.scrollTo(0, targetY);
      if (sidebarRef.current) sidebarRef.current.scrollTop = targetSidebar;
      scrollRef.current = {
        y: window.scrollY,
        sidebar: sidebarRef.current?.scrollTop ?? targetSidebar,
      };
    };
    const raf1 = requestAnimationFrame(() => {
      if (cancelled) return;
      scrollRestoredRef.current = true;
      apply();
      raf2 = requestAnimationFrame(() => {
        if (!cancelled) apply();
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Save scroll positions as they change (rAF-
   * throttled) and once more on unmount, so leaving
   * for an event keeps the exact spot. Saving waits
   * until the restore above has run. */
  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      if (!scrollRestoredRef.current || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        scrollRef.current = {
          y: window.scrollY,
          sidebar: sidebarRef.current?.scrollTop ?? scrollRef.current.sidebar,
        };
        persistNow();
      });
    };
    window.addEventListener("scroll", schedule, { passive: true });
    const sidebar = sidebarRef.current;
    sidebar?.addEventListener("scroll", schedule, { passive: true });
    return () => {
      window.removeEventListener("scroll", schedule);
      sidebar?.removeEventListener("scroll", schedule);
      if (raf) cancelAnimationFrame(raf);
      if (scrollRestoredRef.current) {
        scrollRef.current = {
          y: window.scrollY,
          sidebar: sidebarRef.current?.scrollTop ?? scrollRef.current.sidebar,
        };
      }
      persistNow();
    };
  }, [persistNow]);

  /* When the entries change under the filters (a tag
   * edit, an added or deleted venue), selections
   * that no entry can reach any more are pruned. */
  useEffect(() => {
    setFilters((prev) => pruneFilterSelections(entries, prev));
  }, [entries]);

  /* Facet options: each facet's reachable values,
   * counted against the status, the search and every
   * other facet's selection. */
  const statusCounts = useMemo(() => countByStatus(entries, filters), [entries, filters]);
  const countryCounts = useMemo(() => countByFacet(entries, filters, "country"), [entries, filters]);
  const provinceCounts = useMemo(() => countByFacet(entries, filters, "province"), [entries, filters]);
  const cityCounts = useMemo(() => countByFacet(entries, filters, "city"), [entries, filters]);
  const typeCounts = useMemo(() => countByFacet(entries, filters, "type"), [entries, filters]);
  const specCounts = useMemo(() => countByFacet(entries, filters, "spec"), [entries, filters]);
  const scaleCounts = useMemo(() => countByFacet(entries, filters, "scale"), [entries, filters]);
  const filtered = useMemo(() => applyFilters(entries, filters), [entries, filters]);
  const tree = useMemo(() => pruneResultTree(buildResultTree(filtered)), [filtered]);
  const cityGroups = useMemo(() => flattenCityGroups(tree), [tree]);

  const provinceInfoByZh = useMemo(() => {
    const map = new Map<string, { zh: string; en: string }>();
    for (const e of entries) {
      const p = entryProvince(e);
      if (p) map.set(p.zh, p);
    }
    return map;
  }, [entries]);
  const provinceLabel = (key: string): string => {
    if (key === "__noProvince") return S.groupNoProvince;
    const p = provinceInfoByZh.get(key);
    return p ? (lang === "zh" ? p.zh : p.en) : key;
  };

  const byCountDesc = (a: [string, number], b: [string, number]) =>
    b[1] - a[1] || a[0].localeCompare(b[0]);

  const statusOptions: { value: StatusKey; label: string; count: number }[] = [
    { value: "collected", label: S.filterCollected, count: statusCounts.get("collected") ?? 0 },
    { value: "upcoming", label: S.filterUpcoming, count: statusCounts.get("upcoming") ?? 0 },
    { value: "uncollected", label: S.filterUncollected, count: statusCounts.get("uncollected") ?? 0 },
  ];
  const countryRank = (v: string): number =>
    v === "中国" ? 0 : v === "英国" ? 1 : v === "__noCountry" ? 3 : 2;
  const countryOptions: FacetOption[] = [...countryCounts.entries()]
    .sort((a, b) => countryRank(a[0]) - countryRank(b[0]) || byCountDesc(a, b))
    .map(([v, count]) => ({
      value: v,
      label: v === "__noCountry" ? S.groupNoCountry : countryLabel(lang, v),
      count,
    }));
  const provinceOptions: FacetOption[] = [...provinceCounts.entries()]
    .sort((a, b) => {
      if (a[0] === "__noProvince" && b[0] !== "__noProvince") return 1;
      if (b[0] === "__noProvince" && a[0] !== "__noProvince") return -1;
      return byCountDesc(a, b);
    })
    .map(([v, count]) => ({ value: v, label: provinceLabel(v), count }));
  const cityOptions: FacetOption[] = [...cityCounts.entries()]
    .sort((a, b) => {
      if (a[0] === "__noCity" && b[0] !== "__noCity") return 1;
      if (b[0] === "__noCity" && a[0] !== "__noCity") return -1;
      return byCountDesc(a, b);
    })
    .map(([v, count]) => ({ value: v, label: v === "__noCity" ? S.groupNoCity : v, count }));
  const venueTypePresets =
    kind === "stage"
      ? STAGE_TYPE_PRESETS
      : kind === "sports"
        ? SPORTS_TYPE_PRESETS
        : kind === "exhibition"
          ? EXHIBITION_TYPE_PRESETS
          : LIVE_TYPE_PRESETS;
  const typeOrder =
    kind === "cinema" ? CINEMA_TYPE_FACET_ORDER : venueTypePresets;
  const typeOptions: FacetOption[] = typeOrder
    .filter((t) => typeCounts.has(t))
    .map((t) => ({
      value: t,
      label:
        kind === "cinema"
          ? t === "venue"
            ? S.groupVenue
            : cinemaTypeLabel(lang, t)
          : venueTypeLabel(lang, t),
      count: typeCounts.get(t) ?? 0,
    }));
  const specOptions: FacetOption[] = [...specCounts.entries()]
    .sort((a, b) => b[1] - a[1] || SPEC_PRESETS.indexOf(a[0]) - SPEC_PRESETS.indexOf(b[0]))
    .map(([v, count]) => ({ value: v, label: specLabel(lang, v), count }));
  const scaleOrder =
    kind === "live"
      ? LIVE_SCALE_KEYS
      : kind === "sports"
        ? SPORTS_SCALE_KEYS
        : kind === "exhibition"
          ? EXHIBITION_SCALE_KEYS
          : STAGE_SCALE_KEYS;
  const scaleOptions: FacetOption[] = scaleOrder
    .filter((k) => scaleCounts.has(k))
    .map((k) => ({ value: k, label: scaleLabel(lang, k), count: scaleCounts.get(k) ?? 0 }));

  /* The default view （已收集 + 即将前往， nothing
   * else selected) is the baseline: the 清除筛选
   * button and the narrow-screen badge count only
   * deviations from it. The geographic groups
   * disclose progressively from the current
   * selections. */
  const isDefaultView = filtersAreDefault(filters);
  const geoVisibility = geoFacetVisibility(filters);
  const activeCount =
    facetSelection(filters, "country").length +
    facetSelection(filters, "province").length +
    facetSelection(filters, "city").length +
    facetSelection(filters, "type").length +
    facetSelection(filters, "spec").length +
    facetSelection(filters, "scale").length +
    (isDefaultView ? 0 : 1) +
    (filters.query.trim() !== "" ? 1 : 0);
  const resultLine = resultCount(
    lang,
    filtered.length,
    filtered.filter((e) => e.collected).length,
    filtered.filter((e) => e.upcoming).length
  );
  /* Mobile short stats (v6 final): one brief line —
     已收集 x/总数 · N 城市 · 打卡 N 次 — replacing the
     long stats line and the duplicate 共 N 条 result
     line on phone widths (CSS shows one or the other;
     desktop keeps both original lines). */
  const shortStats = [
    lang === "zh"
      ? `已收集 ${summary.collected}/${summary.total}`
      : `${summary.collected}/${summary.total} collected`,
    ...(summary.upcoming > 0
      ? [lang === "zh" ? `即将前往 ${summary.upcoming}` : `${summary.upcoming} upcoming`]
      : []),
    ...(summary.cities > 0
      ? [lang === "zh" ? `${summary.cities} 城市` : summary.cities === 1 ? "1 city" : `${summary.cities} cities`]
      : []),
    ...(summary.visits > 0
      ? [lang === "zh" ? `打卡 ${summary.visits} 次` : summary.visits === 1 ? "1 check-in" : `${summary.visits} check-ins`]
      : []),
  ].join(" · ");

  const onQuery = (v: string) =>
    setFilters((prev) => pruneFilterSelections(entries, { ...prev, query: v }));
  const onToggleStatus = (value: StatusKey) =>
    setFilters((prev) =>
      pruneFilterSelections(entries, {
        ...prev,
        statuses: prev.statuses.includes(value)
          ? prev.statuses.filter((s) => s !== value)
          : [...prev.statuses, value],
      })
    );
  const onToggleFacet =
    (facet: FacetName) =>
    (value: string) =>
      setFilters((prev) => toggleFacetValue(entries, prev, facet, value));
  /* 清除筛选 returns to the default view: 状态
   * 已收集 + 即将前往 with every facet and the
   * search cleared (the persisted cache is
   * overwritten with it). */
  const clearFilters = () => setFilters(defaultCompendiumFilters());

  /** Mono category tag for a card (FILM / LIVE / STAGE /
   *  SPORTS / OTHER — Performance shows as STAGE, like the
   *  gutter; a custom category shows its English name). */
  const tagFor = (label: string): string => {
    const item = categories.find((c) => c.label.toLowerCase() === label.trim().toLowerCase());
    if (!item) return label.toUpperCase();
    return categoryGutterLabel(item);
  };
  /** Category chip tint: the category's own colour (the
   *  same logic as the month-grid pills). */
  const bgFor = (label: string): string => categoryBg(label, categories) ?? "#f5f0e8";

  /** Tap a card → open its event's edit form on the
   *  home page (same handoff as the category page). */
  const openEntry = (eventId: string) => {
    localStorage.setItem("editEventId", eventId);
    navigate("/");
  };

  const openEditor = (entry: CatalogueEntry) => {
    setEditor({
      entry,
      country: entry.country,
      specs: [...entry.specs],
      type: entry.type,
      capacity: entry.capacity != null ? String(entry.capacity) : "",
    });
  };

  const parseCapacity = (text: string): number | null => {
    const n = Number(text.replace(/[^\d]/g, ""));
    return text.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
  };

  const saveEditor = () => {
    if (!editor) return;
    if (kind === "cinema") {
      setCinemaTags(
        saveCinemaTag(editor.entry.tagKey, {
          country: editor.country.trim(),
          specs: SPEC_PRESETS.filter((s) => editor.specs.includes(s)),
          type: editor.type ?? "",
        })
      );
    } else {
      const partial: VenueTagOverride = {
        country: editor.country.trim(),
        type: editor.type ?? "",
        capacity: parseCapacity(editor.capacity),
      };
      if (kind === "stage") {
        setStageTags(saveVenueTag(STAGE_TAGS_KEY, editor.entry.tagKey, partial));
      } else if (kind === "sports") {
        setSportsTags(saveVenueTag(SPORTS_TAGS_KEY, editor.entry.tagKey, partial));
      } else if (kind === "exhibition") {
        setExhibitionTags(saveVenueTag(EXHIBITION_TAGS_KEY, editor.entry.tagKey, partial));
      } else {
        setLiveTags(saveVenueTag(LIVE_TAGS_KEY, editor.entry.tagKey, partial));
      }
    }
    setEditor(null);
  };

  const deleteEditorEntry = () => {
    if (!editor || editor.entry.source !== "user") return;
    if (kind === "cinema") setCinemaUser(deleteUserCinema(editor.entry.id));
    else if (kind === "stage") setStageUser(deleteStageUserVenue(editor.entry.id));
    else if (kind === "sports") setSportsUser(deleteSportsUserVenue(editor.entry.id));
    else if (kind === "exhibition") setExhibitionUser(deleteExhibitionUserVenue(editor.entry.id));
    else setLiveUser(deleteLiveUserVenue(editor.entry.id));
    setEditor(null);
  };

  const toggleEditorSpec = (specValue: string) => {
    setEditor((ed) =>
      ed
        ? {
            ...ed,
            specs: ed.specs.includes(specValue)
              ? ed.specs.filter((s) => s !== specValue)
              : [...ed.specs, specValue],
          }
        : ed
    );
  };

  const openAdd = () => {
    setAddDraft({ name: "", city: "", country: "", specs: [], type: undefined, capacity: "", error: false });
  };

  const saveAdd = () => {
    if (!addDraft) return;
    if (!addDraft.name.trim() || !addDraft.city.trim()) {
      setAddDraft({ ...addDraft, error: true });
      return;
    }
    if (kind === "cinema") {
      setCinemaUser(
        addUserCinema({
          name: addDraft.name,
          city: addDraft.city,
          country: addDraft.country,
          specs: addDraft.specs,
          type: addDraft.type ?? "",
        })
      );
    } else if (kind === "stage") {
      setStageUser(
        addStageUserVenue({
          name: addDraft.name,
          city: addDraft.city,
          country: addDraft.country,
          type: addDraft.type ?? "",
          capacity: parseCapacity(addDraft.capacity),
        })
      );
    } else if (kind === "sports") {
      setSportsUser(
        addSportsUserVenue({
          name: addDraft.name,
          city: addDraft.city,
          country: addDraft.country,
          type: addDraft.type ?? "",
          capacity: parseCapacity(addDraft.capacity),
        })
      );
    } else if (kind === "exhibition") {
      setExhibitionUser(
        addExhibitionUserVenue({
          name: addDraft.name,
          city: addDraft.city,
          country: addDraft.country,
          type: addDraft.type ?? "",
          area: parseCapacity(addDraft.capacity),
        })
      );
    } else {
      setLiveUser(
        addLiveUserVenue({
          name: addDraft.name,
          city: addDraft.city,
          country: addDraft.country,
          type: addDraft.type ?? "",
          capacity: parseCapacity(addDraft.capacity),
        })
      );
    }
    setAddDraft(null);
  };

  const toggleAddSpec = (specValue: string) => {
    setAddDraft((d) =>
      d
        ? {
            ...d,
            specs: d.specs.includes(specValue)
              ? d.specs.filter((s) => s !== specValue)
              : [...d.specs, specValue],
          }
        : d
    );
  };

  const cardGrid = (list: CatalogueEntry[]) => (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3">
      {list.map((e) => (
        <EntryCard
          key={e.id}
          entry={e}
          lang={lang}
          tagFor={tagFor}
          bgFor={bgFor}
          onOpen={openEntry}
          onOpenDetail={setDetail}
          onEditTags={openEditor}
        />
      ))}
    </div>
  );

  const title =
    kind === "cinema"
      ? S.cinemaCollectionTitle
      : kind === "stage"
        ? S.stageCollectionTitle
        : kind === "sports"
          ? S.sportsCollectionTitle
          : kind === "exhibition"
            ? S.exhibitionCollectionTitle
            : S.liveCollectionTitle;
  const hint =
    kind === "cinema"
      ? S.achievementsHint
      : kind === "stage"
        ? S.stageHint
        : kind === "sports"
          ? S.sportsHint
          : kind === "exhibition"
            ? S.exhibitionHint
            : S.liveHint;
  const catalogueHint =
    kind === "cinema"
      ? S.achievementsEmpty
      : kind === "stage"
        ? S.stageEmpty
        : kind === "sports"
          ? S.sportsEmpty
          : kind === "exhibition"
            ? S.exhibitionEmpty
            : S.liveEmpty;
  const defaultEmpty =
    kind === "cinema"
      ? S.collectedEmpty
      : kind === "stage"
        ? S.stageCollectedEmpty
        : kind === "sports"
          ? S.sportsCollectedEmpty
          : kind === "exhibition"
            ? S.exhibitionCollectedEmpty
            : S.liveCollectedEmpty;
  const upcomingEmpty =
    kind === "cinema"
      ? S.cinemaUpcomingEmpty
      : kind === "stage"
        ? S.stageUpcomingEmpty
        : kind === "sports"
          ? S.sportsUpcomingEmpty
          : kind === "exhibition"
            ? S.exhibitionUpcomingEmpty
            : S.liveUpcomingEmpty;
  const upcomingOnlySelected =
    filters.statuses.length === 1 && filters.statuses[0] === "upcoming";
  const tabs: { kind: CollectionKind; label: string }[] = [
    { kind: "cinema", label: S.tabCinema },
    { kind: "stage", label: S.tabStage },
    { kind: "live", label: S.tabLive },
    { kind: "sports", label: S.tabSports },
    { kind: "exhibition", label: S.tabExhibition },
  ];

  return (
    <div className="min-h-screen bg-paper">
      <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 py-3 sm:py-4">
        <div className="venue-topbar flex flex-wrap items-center gap-2 mb-3">
          <Link to="/venues" className="btn-code">
            {S.venuesBack}
          </Link>
          <nav className="venue-tabs ml-2" aria-label={S.achievementsTitle}>
            {tabs.map((t) => (
              <Link
                key={t.kind}
                to={COLLECTION_META[t.kind].path}
                aria-current={t.kind === kind ? "page" : undefined}
                className={`venue-tab ${t.kind === kind ? "venue-tab-active" : ""}`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Compact header: title + one stats line. */}
        <header className="venue-header flex flex-wrap items-end gap-x-4 gap-y-1 mb-4">
          <h1 className="venue-title font-script text-3xl sm:text-4xl leading-none text-ink">
            {title}
          </h1>
          <p className="venue-stats-long font-mono text-xs text-muted">
            {venueCollectionStats(lang, summary, kind === "cinema" ? "cinema" : "venue")}
          </p>
          <p className="venue-stats-short font-mono text-xs text-muted">{shortStats}</p>
          <button type="button" className="btn-code venue-add-btn ml-auto" onClick={openAdd}>
            {kind === "cinema" ? S.addCinema : S.addVenue}
          </button>
        </header>

        <div className="compendium-layout">
          {/* Filter sidebar: sticky, scrolls on its own. */}
          <aside
            ref={sidebarRef}
            className={`filter-sidebar ${filtersOpen ? "filter-sidebar-open" : ""}`}
          >
            <input
              className="filter-search"
              placeholder={kind === "cinema" ? S.searchCinema : S.searchVenue}
              value={filters.query}
              onChange={(e) => onQuery(e.target.value)}
            />
            <div className="filter-result-row flex items-center gap-2 mt-3">
              <p className="filter-result-line font-mono text-xs text-muted">{resultLine}</p>
              {!isDefaultView && (
                <button type="button" className="btn-code ml-auto" onClick={clearFilters}>
                  {S.clearFilters}
                </button>
              )}
            </div>
            <StatusGroup
              label={S.filterStatus}
              options={statusOptions}
              selected={filters.statuses}
              onToggle={onToggleStatus}
            />
            <FacetGroup
              label={S.tagCountry}
              options={countryOptions}
              selected={filters.countries}
              onToggle={onToggleFacet("country")}
            />
            {geoVisibility.province && (
              <FacetGroup
                label={S.filterProvince}
                options={provinceOptions}
                selected={filters.provinces}
                onToggle={onToggleFacet("province")}
              />
            )}
            {geoVisibility.city && (
              <FacetGroup
                label={S.filterCity}
                options={cityOptions}
                selected={filters.cities}
                onToggle={onToggleFacet("city")}
              />
            )}
            <FacetGroup
              label={S.tagType}
              options={typeOptions}
              selected={filters.types}
              onToggle={onToggleFacet("type")}
            />
            {kind === "cinema" ? (
              <FacetGroup
                label={S.tagSpecs}
                options={specOptions}
                selected={filters.specs}
                onToggle={onToggleFacet("spec")}
              />
            ) : (
              <FacetGroup
                label={kind === "exhibition" ? S.filterArea : S.filterScale}
                options={scaleOptions}
                selected={filters.scales}
                onToggle={onToggleFacet("scale")}
              />
            )}
            <p className="filter-hint font-mono text-[10px] leading-relaxed text-muted mt-5">
              {hint}
            </p>
          </aside>

          {/* Results: the venues take the rest. */}
          <main className="compendium-results">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn-code filter-toggle-btn"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((o) => !o)}
              >
                {S.filterToggle}
                {activeCount > 0 ? ` (${activeCount})` : ""}
              </button>
              <span className="results-count-narrow font-mono text-xs text-muted">{resultLine}</span>
            </div>

            {!hasActive && filtered.length > 0 && (
              <p className="font-mono text-xs leading-relaxed text-muted mt-3">{catalogueHint}</p>
            )}
            {needsCount > 0 && (
              <p className="font-mono text-xs text-[#b3402f] mt-3">
                {needsVenueHint(lang, needsCount)}
              </p>
            )}

            {filtered.length === 0 ? (
              <p className="font-mono text-xs leading-relaxed text-muted mt-6">
                {isDefaultView ? defaultEmpty : upcomingOnlySelected ? upcomingEmpty : S.filterNoResults}
              </p>
            ) : (
              cityGroups.map((group) => (
                <section key={group.key} className="mt-5">
                  <CityPathHead group={group} lang={lang} />
                  <div className="pt-[10px]">{cardGrid(group.entries)}</div>
                </section>
              ))
            )}
          </main>
        </div>
      </div>

      {/* Venue detail — every visit record at the tapped
          collected / upcoming venue. */}
      {detail && (
        <VenueDetailPanel
          entry={detail}
          lang={lang}
          tagFor={tagFor}
          bgFor={bgFor}
          onOpenEvent={openEntry}
          onClose={() => setDetail(null)}
          onEditTags={(e) => {
            setDetail(null);
            openEditor(e);
          }}
        />
      )}

      {/* Tag editor — one venue's country / type (+
          formats for cinemas, capacity for stage /
          live / sports venues). */}
      {editor && (
        <div
          className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-4"
          onClick={() => setEditor(null)}
        >
          <div className="tag-editor-card" onClick={(e) => e.stopPropagation()}>
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-muted">
              {S.tagEditorTitle}
            </p>
            <p className="font-script text-2xl leading-snug text-ink mt-1 mb-4 line-clamp-2">
              {editor.entry.name}
            </p>

            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink">{S.tagCountry}</p>
            <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.tagCountryHint}</p>
            <input
              className="tag-editor-input"
              value={editor.country}
              onChange={(e) => setEditor({ ...editor, country: e.target.value })}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {COUNTRY_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`tag-editor-chip ${editor.country === c ? "tag-editor-chip-on" : ""}`}
                  onClick={() => setEditor({ ...editor, country: c })}
                >
                  {countryLabel(lang, c)}
                </button>
              ))}
            </div>

            {kind === "cinema" ? (
              <>
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{S.tagSpecs}</p>
                <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.tagSpecsHint}</p>
                <div className="flex flex-wrap gap-1.5">
                  {SPEC_PRESETS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`tag-editor-chip ${editor.specs.includes(s) ? "tag-editor-chip-on" : ""}`}
                      onClick={() => toggleEditorSpec(s)}
                    >
                      {specLabel(lang, s)}
                    </button>
                  ))}
                </div>

                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{S.tagType}</p>
                <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.tagTypeHint}</p>
                <div className="flex flex-wrap gap-1.5">
                  {TYPE_PRESETS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tag-editor-chip ${editor.type === t ? "tag-editor-chip-on" : ""}`}
                      onClick={() => setEditor({ ...editor, type: editor.type === t ? undefined : t })}
                    >
                      {cinemaTypeLabel(lang, t)}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{S.tagType}</p>
                <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.tagTypeHintVenue}</p>
                <div className="flex flex-wrap gap-1.5">
                  {venueTypePresets.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tag-editor-chip ${editor.type === t ? "tag-editor-chip-on" : ""}`}
                      onClick={() => setEditor({ ...editor, type: editor.type === t ? undefined : t })}
                    >
                      {venueTypeLabel(lang, t)}
                    </button>
                  ))}
                </div>

                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{kind === "exhibition" ? S.tagArea : S.tagCapacity}</p>
                <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{kind === "exhibition" ? S.tagAreaHint : S.tagCapacityHint}</p>
                <input
                  className="tag-editor-input"
                  inputMode="numeric"
                  value={editor.capacity}
                  onChange={(e) => setEditor({ ...editor, capacity: e.target.value })}
                />
              </>
            )}

            <div className="mt-6 flex items-center justify-end gap-2">
              {editor.entry.source === "user" && (
                <button
                  type="button"
                  className="btn-code mr-auto text-[#b3402f]"
                  onClick={deleteEditorEntry}
                >
                  {kind === "cinema" ? S.deleteCinema : S.deleteVenue}
                </button>
              )}
              <button type="button" className="btn-code" onClick={() => setEditor(null)}>
                {S.cancel}
              </button>
              <button type="button" className="btn-primary" onClick={saveEditor}>
                {S.save}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add-venue form — a user entry joins the catalogue. */}
      {addDraft && (
        <div
          className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-4"
          onClick={() => setAddDraft(null)}
        >
          <div className="tag-editor-card" onClick={(e) => e.stopPropagation()}>
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-muted">
              {kind === "cinema" ? S.addCinemaTitle : S.addVenueTitle}
            </p>

            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-4">
              {kind === "cinema" ? S.addCinemaName : S.addVenueName}
            </p>
            <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">
              {kind === "cinema" ? S.addCinemaNameHint : S.addVenueNameHint}
            </p>
            <input
              className="tag-editor-input"
              value={addDraft.name}
              onChange={(e) => setAddDraft({ ...addDraft, name: e.target.value, error: false })}
            />

            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">
              {S.addCinemaCity}
            </p>
            <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.addCinemaCityHint}</p>
            <input
              className="tag-editor-input"
              value={addDraft.city}
              onChange={(e) => setAddDraft({ ...addDraft, city: e.target.value, error: false })}
            />

            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{S.tagCountry}</p>
            <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.tagCountryHint}</p>
            <input
              className="tag-editor-input"
              value={addDraft.country}
              onChange={(e) => setAddDraft({ ...addDraft, country: e.target.value })}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {COUNTRY_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`tag-editor-chip ${addDraft.country === c ? "tag-editor-chip-on" : ""}`}
                  onClick={() => setAddDraft({ ...addDraft, country: c })}
                >
                  {countryLabel(lang, c)}
                </button>
              ))}
            </div>

            {kind === "cinema" ? (
              <>
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{S.tagSpecs}</p>
                <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.tagSpecsHint}</p>
                <div className="flex flex-wrap gap-1.5">
                  {SPEC_PRESETS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`tag-editor-chip ${addDraft.specs.includes(s) ? "tag-editor-chip-on" : ""}`}
                      onClick={() => toggleAddSpec(s)}
                    >
                      {specLabel(lang, s)}
                    </button>
                  ))}
                </div>

                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{S.tagType}</p>
                <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.tagTypeHint}</p>
                <div className="flex flex-wrap gap-1.5">
                  {TYPE_PRESETS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tag-editor-chip ${addDraft.type === t ? "tag-editor-chip-on" : ""}`}
                      onClick={() => setAddDraft({ ...addDraft, type: addDraft.type === t ? undefined : t })}
                    >
                      {cinemaTypeLabel(lang, t)}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{S.tagType}</p>
                <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{S.tagTypeHintVenue}</p>
                <div className="flex flex-wrap gap-1.5">
                  {venueTypePresets.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tag-editor-chip ${addDraft.type === t ? "tag-editor-chip-on" : ""}`}
                      onClick={() => setAddDraft({ ...addDraft, type: addDraft.type === t ? undefined : t })}
                    >
                      {venueTypeLabel(lang, t)}
                    </button>
                  ))}
                </div>

                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink mt-5">{kind === "exhibition" ? S.tagArea : S.tagCapacity}</p>
                <p className="font-mono text-[10px] text-muted mt-0.5 mb-2">{kind === "exhibition" ? S.tagAreaHint : S.tagCapacityHint}</p>
                <input
                  className="tag-editor-input"
                  inputMode="numeric"
                  value={addDraft.capacity}
                  onChange={(e) => setAddDraft({ ...addDraft, capacity: e.target.value })}
                />
              </>
            )}

            {addDraft.error && (
              <p className="font-mono text-xs text-[#b3402f] mt-4">
                {kind === "cinema" ? S.addCinemaRequired : S.addVenueRequired}
              </p>
            )}
            <div className="mt-6 flex items-center justify-end gap-2">
              <button type="button" className="btn-code" onClick={() => setAddDraft(null)}>
                {S.cancel}
              </button>
              <button type="button" className="btn-primary" onClick={saveAdd}>
                {S.save}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
