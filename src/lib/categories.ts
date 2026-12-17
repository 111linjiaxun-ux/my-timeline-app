/**
 * categories.ts — the SINGLE source of truth for the category
 * list, shared by the left gutter (EventFolders) AND the
 * add-activity form (Calendar).
 *
 * Before this, the two were NOT in sync: the gutter edited the
 * `categories` list in localStorage, but the form's Type step
 * rendered a hardcoded list (Film / Live / Performance /
 * Sports / Other), so a category added / renamed / deleted on
 * the left never showed up in the form. Now both read the same
 * list from localStorage, and every write goes through
 * saveCategoryList(), which persists AND dispatches
 * `app:categories-changed` so the other side re-reads
 * immediately (same tab; `storage` covers other tabs).
 *
 * Storage shape (unchanged): an array of {id, label, bg, en?} under
 * the localStorage key "categories". `en` is the optional English
 * name a custom category carries (e.g. 展览 → "Exhibition"), so
 * it displays like the built-ins (Chinese + small English) in
 * the form. Old items simply have no `en`. Events still store the
 * category as a LABEL string (category: "Film") — switching
 * events to ids would touch every reader (grid, year page,
 * category page, migration), so renaming instead updates every
 * event carrying the old label (see computeCategoryMoves +
 * the "app:category-events-moved" event Calendar listens for).
 *
 * Built-ins keep their special logic, keyed by their stable
 * labels: Film → film sub-types; Live → 巡演/单次;
 * Performance → stage sub-types （音乐剧/话剧/芭蕾…);
 * Workshop → domain sub-types + 单次/系列; Sports / Other
 * → generic.
 * CUSTOM categories (anything the user adds) get the GENERIC
 * form: kind 一次 / 每年 / 多场, generic fields, no sub-types.
 */

import { CATEGORY_LABELS, normalizeCategoryLabel } from "../types/event";

export interface CategoryItem {
  id: string;
  label: string;
  bg: string;
  /** Optional English name (custom categories only, e.g. 展览 →
   *  "Exhibition"). Built-ins use their label as the English
   *  name, so they never need this. */
  en?: string;
}

export const CATEGORIES_KEY = "categories";
export const MAX_CATEGORIES = 10;

/** Same-tab sync: dispatched by saveCategoryList() after every
 *  write, so the gutter and the form re-read immediately.
 *  (`storage` only fires for OTHER tabs.) */
export const CATEGORIES_CHANGED_EVENT = "app:categories-changed";
/** Dispatched with a {from, to}[] payload when a rename/delete
 *  moves events between categories — Calendar (the events
 *  owner) applies the moves to its state, which persists them. */
export const CATEGORY_EVENTS_MOVED_EVENT = "app:category-events-moved";

export const COLOR_POOL = ["#f3e6d4", "#e6efe4", "#e4eaf3", "#f5e6e8", "#e8e4f0", "#e2efe9"];

/** The 7 built-in big categories, in their fixed order.
 *  Workshop's pill colour is a pale celadon (#e2efe9),
 *  distinct from Film cream / Live sage / Performance
 *  lavender / Sports blue / Other blush. Exhibition
 *  （展览， promoted from the user's custom category
 *  2026-12-10) seeds in a pale terracotta (#f3e2d8) —
 *  a converted custom 展览 keeps its own stored colour
 *  instead (see loadCategoryList). */
export const DEFAULT_CATEGORIES: CategoryItem[] = [
  { id: "1", label: "Film", bg: "#f3e6d4" },
  { id: "2", label: "Live", bg: "#e6efe4" },
  { id: "3", label: "Performance", bg: "#e8e4f0" },
  { id: "6", label: "Workshop", bg: "#e2efe9" },
  { id: "7", label: "Exhibition", bg: "#f3e2d8" },
  { id: "4", label: "Sports", bg: "#e4eaf3" },
  { id: "5", label: "Other", bg: "#f5e6e8" },
];

export const BUILT_IN_LABELS = ["Film", "Live", "Performance", "Workshop", "Exhibition", "Sports", "Other"];

/** Workshop presence bookkeeping (Workshop built-in added
 *  2026-12-09). Presence in the stored list is the source
 *  of truth: a list without Workshop gains it on load
 *  (inserted after Performance, and the healed list is
 *  persisted immediately so the next load in the same
 *  session already sees it) UNLESS the user deleted it on
 *  purpose. A deliberate delete is recorded by
 *  saveCategoryList in WORKSHOP_DELETED_KEY; while that
 *  flag is set and no saved event carries Workshop, the
 *  loader leaves it absent. Saved events carrying
 *  Workshop (e.g. an imported backup) always restore it
 *  and clear the flag. WORKSHOP_SEEDED_KEY is the older
 *  one-time seed marker, kept written for compatibility —
 *  a stale "1" no longer blocks a heal (an earlier version
 *  set the marker without persisting the seeded list, so
 *  a second load re-read the stale list, saw the marker,
 *  and returned a Workshop-less list that then got
 *  persisted — Workshop never appeared). */
export const WORKSHOP_SEEDED_KEY = "categories-workshop-seeded";
export const WORKSHOP_DELETED_KEY = "categories-workshop-deleted";

/** Exhibition （展览） presence bookkeeping — mirrors
 *  Workshop's. 展览 was the user's custom category
 *  (label 展览， en Exhibition) before its 2026-12-10
 *  promotion: a stored item matching it converts in
 *  place to the built-in (id "7", label "Exhibition",
 *  stored bg + list position kept; events normalize
 *  展览 → Exhibition on load, display stays 展览）.
 *  Absent ⇒ seeded (after Workshop) unless deliberately
 *  deleted (EXHIBITION_DELETED_KEY) with no 展览 events;
 *  events carrying 展览/Exhibition always restore it
 *  and clear the flag. */
export const EXHIBITION_SEEDED_KEY = "categories-exhibition-seeded";
export const EXHIBITION_DELETED_KEY = "categories-exhibition-deleted";
export const EXHIBITION_ID = "7";
export const EXHIBITION_BG = "#f3e2d8";

/** Is this stored category item the 展览 category —
 *  by Chinese label, English label, or its custom `en`
 *  name "Exhibition"? */
function isExhibitionItem(label: unknown, en: unknown): boolean {
  if (typeof label === "string" && normalizeCategoryLabel(label) === "Exhibition") return true;
  return typeof en === "string" && en.trim().toLowerCase() === "exhibition";
}

/** Does a raw stored categories value carry 展览？ */
function storedListHasExhibition(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return false;
    return parsed.some(
      (c) =>
        c &&
        typeof c === "object" &&
        isExhibitionItem((c as { label?: unknown }).label, (c as { en?: unknown }).en)
    );
  } catch {
    return false;
  }
}

/** Do saved events still carry the 展览 category
 *  (stored as 展览 pre-promotion, Exhibition after)? */
function eventsCarryExhibition(): boolean {
  try {
    const evRaw = localStorage.getItem("events");
    const evs: unknown = evRaw ? JSON.parse(evRaw) : [];
    return (
      Array.isArray(evs) &&
      evs.some(
        (e) =>
          e &&
          typeof e === "object" &&
          typeof (e as { category?: unknown }).category === "string" &&
          normalizeCategoryLabel((e as { category: string }).category) === "Exhibition"
      )
    );
  } catch {
    return false;
  }
}

/** Raw persist of the category list (no change event) —
 *  used by loadCategoryList when it heals the list
 *  (Workshop insert / Performance restore) so the NEXT
 *  load in the same session already sees the healed list.
 *  Dispatching from inside a load would recurse through
 *  the sync listeners, so this stays a plain setItem;
 *  the gutter's persist effect writes the same list
 *  again harmlessly. */
function persistCategoryListRaw(list: CategoryItem[]): void {
  try {
    localStorage.setItem(CATEGORIES_KEY, JSON.stringify(list));
  } catch {
    // Persist failing must never block the UI.
  }
}

/** Does a raw stored categories value carry Workshop?
 *  Labels are normalized first, so a hand-edited or
 *  imported list still counts. Unparseable → false. */
function storedListHasWorkshop(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return false;
    return parsed.some(
      (c) =>
        c &&
        typeof c === "object" &&
        typeof (c as { label?: unknown }).label === "string" &&
        normalizeCategoryLabel((c as { label: string }).label).toLowerCase() === "workshop"
    );
  } catch {
    return false;
  }
}

/** Do saved events still carry the Workshop category?
 *  (Imported backups can bring Workshop events into a
 *  browser whose category list has no Workshop.) */
function eventsCarryWorkshop(): boolean {
  try {
    const evRaw = localStorage.getItem("events");
    const evs: unknown = evRaw ? JSON.parse(evRaw) : [];
    return (
      Array.isArray(evs) &&
      evs.some(
        (e) =>
          e &&
          typeof e === "object" &&
          typeof (e as { category?: unknown }).category === "string" &&
          normalizeCategoryLabel((e as { category: string }).category).toLowerCase() === "workshop"
      )
    );
  } catch {
    return false;
  }
}

export const isBuiltInLabel = (label: string): boolean =>
  BUILT_IN_LABELS.some((b) => b.toLowerCase() === label.trim().toLowerCase());

/** Chinese display name: built-ins have one (电影 / 演唱会 /
 *  表演 / 体育 / 其他）; a custom category shows its own label. */
export function categoryDisplayLabel(label: string): string {
  return (CATEGORY_LABELS as Record<string, string>)[label] ?? label;
}

/** English name for display: built-ins return their label
 *  (Film / Live / Performance / Sports / Other); a custom
 *  category returns its `en` when set, otherwise undefined —
 *  then it shows just its name, as before. */
export function categoryEnglishLabel(item: CategoryItem): string | undefined {
  if (isBuiltInLabel(item.label)) return item.label;
  const en = item.en?.trim();
  return en ? en : undefined;
}

/** Gutter display label: "PERFORMANCE" is 11 chars and too
 *  wide for the ~90px gutter at 14–16px mono, so 表演 shows
 *  as "STAGE" here. Otherwise the English name when present
 *  (a custom category with en "Exhibition" shows EXHIBITION,
 *  like the built-ins); without one, the label itself. The
 *  stored label stays untouched (counts and navigation still
 *  key on it). */
export function categoryGutterLabel(item: CategoryItem): string {
  if (item.label === "Performance") return "STAGE";
  // "EXHIBITION" is 10 chars — too wide for the gutter
  // word; 展览 shows as "EXPO" here (its full English
  // name stays Exhibition in chips and headers).
  if (item.label === "Exhibition") return "EXPO";
  const en = categoryEnglishLabel(item);
  return (en ?? item.label).toUpperCase();
}

/** Lang-aware gutter word: zh shows the Chinese name
 *  （电影 / 演唱会 / 表演 / 体育 / 其他； a custom category
 *  shows its own name), en shows the English gutter word
 *  (FILM / LIVE / STAGE / SPORTS / OTHER; a custom category
 *  shows its `en` when set, else its name). */
export function categoryGutterLabelLang(item: CategoryItem, lang: "zh" | "en"): string {
  if (lang === "zh") return categoryDisplayLabel(item.label);
  return categoryGutterLabel(item);
}

/** Form Type chip, primary side: zh the Chinese name
 *  （电影 …; custom: its own name), en the English name
 *  (built-ins: their label; custom: its `en` when set, else
 *  its name). */
export function categoryChipPrimary(item: CategoryItem, lang: "zh" | "en"): string {
  if (lang === "zh") return categoryDisplayLabel(item.label);
  return categoryEnglishLabel(item) ?? item.label;
}

/** Form Type chip, secondary (small mono) side: the OTHER
 *  language, when it differs from the primary — zh mode
 *  shows the English name, en mode the Chinese one. A
 *  custom category with no `en` has no secondary side. */
export function categoryChipSecondary(item: CategoryItem, lang: "zh" | "en"): string | undefined {
  if (lang === "zh") return categoryEnglishLabel(item);
  const zhName = categoryDisplayLabel(item.label);
  return zhName !== item.label ? zhName : undefined;
}

/** Read + normalize the saved list: old labels map to their
 *  big category (Premiere → Film, Musical / Drama →
 *  Performance), duplicates collapse, cap 10. A missing list
 *  (or an unusable one) falls back to the 5 defaults.
 *
 *  One-time v3-transition fix, kept from the old gutter code:
 *  Performance is a big category since v3, but a list saved
 *  before v3 doesn't have it while the events already do
 *  (musical / drama were migrated to Performance). If saved
 *  events still carry Performance / Musical / Drama but the
 *  list doesn't, add it back. This ONLY fires for pre-v4
 *  data — a deliberate delete under the new code moves the
 *  events to Other first, so the condition is false afterwards
 *  and nothing is ever resurrected. */
export function loadCategoryList(): CategoryItem[] {
  try {
    const raw = localStorage.getItem(CATEGORIES_KEY);
    if (!raw) return [...DEFAULT_CATEGORIES];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_CATEGORIES];
    const seen = new Set<string>();
    const valid: CategoryItem[] = [];
    // Set when the loader heals the list (Exhibition
    // conversion / Performance restore / Workshop or
    // Exhibition insert) — the healed list is persisted
    // before returning, so a second load in the same
    // session never re-reads the stale stored list.
    let mutated = false;
    for (const c of parsed as unknown[]) {
      if (!c || typeof c !== "object") continue;
      const rec = c as Partial<CategoryItem>;
      if (typeof rec.label !== "string" || !rec.label.trim()) continue;
      const label = normalizeCategoryLabel(rec.label);
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      // 展览 conversion: a stored custom 展览 (label
      // 展览， or en "Exhibition") becomes the built-in
      // in place — built-in id + label, but its stored
      // colour and list position are kept (the default
      // #f3e2d8 only seeds a fresh 展览）. Events are
      // unaffected: they normalize 展览 → Exhibition
      // on load and display as 展览.
      if (isExhibitionItem(rec.label, rec.en)) {
        const bg = typeof rec.bg === "string" && rec.bg ? rec.bg : EXHIBITION_BG;
        if (rec.id !== EXHIBITION_ID || rec.label !== "Exhibition" || rec.en !== undefined) {
          mutated = true;
        }
        valid.push({ id: EXHIBITION_ID, label: "Exhibition", bg });
        if (valid.length >= MAX_CATEGORIES) break;
        continue;
      }
      const def = DEFAULT_CATEGORIES.find((d) => d.label.toLowerCase() === key);
      valid.push({
        id: typeof rec.id === "string" && rec.id ? rec.id : `${Date.now()}-${label}`,
        label,
        bg: def?.bg ?? (typeof rec.bg === "string" ? rec.bg : COLOR_POOL[valid.length % COLOR_POOL.length]),
        en: typeof rec.en === "string" && rec.en.trim() ? rec.en.trim() : undefined,
      });
      if (valid.length >= MAX_CATEGORIES) break;
    }
    if (
      valid.length > 0 &&
      valid.length < MAX_CATEGORIES &&
      !valid.some((c) => c.label.toLowerCase() === "performance")
    ) {
      try {
        const evRaw = localStorage.getItem("events");
        const evs: unknown = evRaw ? JSON.parse(evRaw) : [];
        if (
          Array.isArray(evs) &&
          evs.some(
            (e) =>
              e &&
              typeof e === "object" &&
              typeof (e as { category?: unknown }).category === "string" &&
              ["performance", "musical", "drama"].includes(
                ((e as { category: string }).category as string).toLowerCase()
              )
          )
        ) {
          valid.push({ id: `${Date.now()}-performance`, label: "Performance", bg: "#e8e4f0" });
          mutated = true;
        }
      } catch {
        // Events unreadable — no Performance to restore.
      }
    }
    // Workshop presence (see WORKSHOP_DELETED_KEY): a saved
    // list without Workshop gains it — inserted after
    // Performance — unless the user deleted it on purpose
    // (deletion flag set, no Workshop events). Events
    // carrying Workshop always restore it and clear the
    // flag. The cap is respected on the seed path: a full
    // list with no Workshop events defers seeding until a
    // slot frees up. Built-in sub-types are authoritative
    // from code (SUB_TYPES_BY_CATEGORY), so Performance's
    // new sub-types need no list change. Custom categories
    // and their en names / colours are preserved untouched.
    // The insert marks the list mutated, and the healed
    // list is persisted below (raw setItem, no dispatch)
    // BEFORE the seeded marker is the only trace — the
    // old marker-only write was the race that hid Workshop.
    if (valid.length > 0) {
      const hasWorkshop = valid.some((c) => c.label.toLowerCase() === "workshop");
      if (hasWorkshop) {
        try {
          if (localStorage.getItem(WORKSHOP_SEEDED_KEY) !== "1") {
            localStorage.setItem(WORKSHOP_SEEDED_KEY, "1");
          }
          // Present ⇒ any deletion flag is stale.
          localStorage.removeItem(WORKSHOP_DELETED_KEY);
        } catch {
          // Persist failing must never block the UI.
        }
      } else {
        let deleted = false;
        try {
          deleted = localStorage.getItem(WORKSHOP_DELETED_KEY) === "1";
        } catch {
          // Unreadable flag — treat as not deleted.
        }
        const carry = eventsCarryWorkshop();
        if (carry || (!deleted && valid.length < MAX_CATEGORIES)) {
          const item: CategoryItem = { id: `${Date.now()}-workshop`, label: "Workshop", bg: "#e2efe9" };
          const perfIdx = valid.findIndex((c) => c.label.toLowerCase() === "performance");
          if (perfIdx >= 0) valid.splice(perfIdx + 1, 0, item);
          else valid.push(item);
          mutated = true;
          try {
            if (carry) localStorage.removeItem(WORKSHOP_DELETED_KEY);
            localStorage.setItem(WORKSHOP_SEEDED_KEY, "1");
          } catch {
            // Persist failing must never block the UI.
          }
        }
      }
    }
    // Exhibition presence (see EXHIBITION_DELETED_KEY):
    // a converted custom 展览 is already in `valid`
    // (handled in the loop above); this block only
    // seeds a MISSING 展览 — inserted after Workshop —
    // unless the user deleted it on purpose (deletion
    // flag set, no 展览 events). Events carrying 展览
    // always restore it and clear the flag. The cap is
    // respected on the seed path. Other is never
    // touched here: a deleted Other stays deleted.
    if (valid.length > 0) {
      const hasExhibition = valid.some((c) => c.label === "Exhibition");
      if (hasExhibition) {
        try {
          if (localStorage.getItem(EXHIBITION_SEEDED_KEY) !== "1") {
            localStorage.setItem(EXHIBITION_SEEDED_KEY, "1");
          }
          // Present ⇒ any deletion flag is stale.
          localStorage.removeItem(EXHIBITION_DELETED_KEY);
        } catch {
          // Persist failing must never block the UI.
        }
      } else {
        let deleted = false;
        try {
          deleted = localStorage.getItem(EXHIBITION_DELETED_KEY) === "1";
        } catch {
          // Unreadable flag — treat as not deleted.
        }
        const carry = eventsCarryExhibition();
        if (carry || (!deleted && valid.length < MAX_CATEGORIES)) {
          const item: CategoryItem = { id: EXHIBITION_ID, label: "Exhibition", bg: EXHIBITION_BG };
          const wsIdx = valid.findIndex((c) => c.label.toLowerCase() === "workshop");
          if (wsIdx >= 0) valid.splice(wsIdx + 1, 0, item);
          else valid.push(item);
          mutated = true;
          try {
            if (carry) localStorage.removeItem(EXHIBITION_DELETED_KEY);
            localStorage.setItem(EXHIBITION_SEEDED_KEY, "1");
          } catch {
            // Persist failing must never block the UI.
          }
        }
      }
    }
    if (mutated) persistCategoryListRaw(valid);
    return valid.length === 0 ? [...DEFAULT_CATEGORIES] : valid;
  } catch {
    return [...DEFAULT_CATEGORIES];
  }
}

/** Persist the list AND tell the other side to re-read it.
 *  (The plain persist in EventFolders' effect stays a raw
 *  setItem — dispatching there too would loop: the listener
 *  re-reads and setStates, which re-runs the effect.) */
export function saveCategoryList(list: CategoryItem[]): void {
  try {
    // Workshop deletion bookkeeping (see
    // WORKSHOP_DELETED_KEY): a save that drops Workshop
    // from a list that had it is a deliberate delete
    // (gutter editor) — record it so the loader doesn't
    // resurrect it. A save that carries Workshop clears
    // the flag (re-added by hand, or never deleted). The
    // previous list is read BEFORE overwriting it.
    const prevHasWorkshop = storedListHasWorkshop(localStorage.getItem(CATEGORIES_KEY));
    const nextHasWorkshop = list.some(
      (c) => normalizeCategoryLabel(c.label).toLowerCase() === "workshop"
    );
    const prevHasExhibition = storedListHasExhibition(localStorage.getItem(CATEGORIES_KEY));
    const nextHasExhibition = list.some((c) => isExhibitionItem(c.label, c.en));
    localStorage.setItem(CATEGORIES_KEY, JSON.stringify(list));
    if (nextHasWorkshop) {
      localStorage.removeItem(WORKSHOP_DELETED_KEY);
      localStorage.setItem(WORKSHOP_SEEDED_KEY, "1");
    } else if (prevHasWorkshop) {
      localStorage.setItem(WORKSHOP_DELETED_KEY, "1");
    }
    // Exhibition deletion bookkeeping, same rule: a
    // save dropping 展览 from a list that had it is a
    // deliberate delete; a save carrying it (re-added
    // by hand as 展览 / Exhibition) clears the flag —
    // the loader then converts it to the built-in.
    if (nextHasExhibition) {
      localStorage.removeItem(EXHIBITION_DELETED_KEY);
      localStorage.setItem(EXHIBITION_SEEDED_KEY, "1");
    } else if (prevHasExhibition) {
      localStorage.setItem(EXHIBITION_DELETED_KEY, "1");
    }
  } catch {
    // Persist failing must never block the UI.
  }
  window.dispatchEvent(new Event(CATEGORIES_CHANGED_EVENT));
}

/** Tell Calendar that events must move between categories
 *  (rename / delete). Calendar owns the events state, so it
 *  applies the moves and its own persist writes them. */
export function dispatchCategoryEventsMoved(moves: { from: string; to: string }[]): void {
  if (moves.length === 0) return;
  window.dispatchEvent(
    new CustomEvent(CATEGORY_EVENTS_MOVED_EVENT, { detail: moves })
  );
}

/** Display order for the form's Type chips: built-ins first in
 *  their fixed order, then custom categories in list order. */
export function orderedCategories(list: CategoryItem[]): CategoryItem[] {
  const builtIns = BUILT_IN_LABELS.flatMap((b) => {
    const hit = list.find((c) => c.label.toLowerCase() === b.toLowerCase());
    return hit ? [hit] : [];
  });
  const customs = list.filter(
    (c) => !BUILT_IN_LABELS.some((b) => b.toLowerCase() === c.label.toLowerCase())
  );
  return [...builtIns, ...customs];
}

/** What an event's category resolves to against the CURRENT
 *  list: the list's canonical label when it is in the list,
 *  otherwise "Other" — an event whose category was deleted
 *  (or is stale) is treated as 其他 everywhere, never
 *  invisible and never crashing. */
export function resolveCategory(
  label: string | undefined,
  list: CategoryItem[]
): string {
  if (!label) return "Other";
  const hit = list.find((c) => c.label.toLowerCase() === label.trim().toLowerCase());
  return hit ? hit.label : "Other";
}

/** Month-grid pill background: the category's own `bg` from
 *  the shared list (built-ins: Film warm cream, Live sage,
 *  Performance lavender, Workshop celadon, Sports blue,
 *  Other blush; a custom
 *  category uses its stored COLOR_POOL bg). Undefined when
 *  the label isn't in the list — the caller then falls back
 *  to the kind colour. (Deliberately NOT resolved through
 *  resolveCategory: an unknown label must fall back to the
 *  kind colour, not to Other's blush.) */
export function categoryBg(label: string | undefined, list: CategoryItem[]): string | undefined {
  if (!label) return undefined;
  return list.find((c) => c.label.toLowerCase() === label.trim().toLowerCase())?.bg;
}

/** Rename / delete moves between a saved list and the edited
 *  list, matched by stable id: same id + different label
 *  (case-insensitive) = rename → events move to the new label;
 *  an id that disappeared = delete → its events move to Other
 *  (deleting Other itself moves nothing — its events already
 *  ARE Other). Pure function, unit-tested. */
export function computeCategoryMoves(
  oldList: CategoryItem[],
  newList: CategoryItem[]
): { from: string; to: string }[] {
  const moves: { from: string; to: string }[] = [];
  const byId = new Map(newList.map((c) => [c.id, c]));
  for (const old of oldList) {
    const next = byId.get(old.id);
    if (!next) {
      if (old.label.toLowerCase() !== "other") {
        moves.push({ from: old.label, to: "Other" });
      }
    } else if (next.label.trim().toLowerCase() !== old.label.toLowerCase()) {
      moves.push({ from: old.label, to: next.label.trim() });
    }
  }
  return moves;
}

/** Built-in check used by the form: only Film, Performance,
 *  Workshop and Exhibition have sub-types; everything else
 *  (incl. customs) is generic. */
export function hasSubTypes(label: string): boolean {
  return (
    label === "Film" ||
    label === "Performance" ||
    label === "Workshop" ||
    label === "Exhibition" ||
    label === "展览"
  );
}
