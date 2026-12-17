import { useEffect, useId, useRef, useState } from "react";
import { STRINGS, useLang, type Lang } from "../lib/i18n";

/* FilmSearch — online film lookup for film-name inputs.
 *
 * Douban / IMDb offer no usable public API for a browser
 * app (Douban's API is closed and anti-scraping blocks
 * browser calls; IMDb's API is paid), so this uses TMDB
 * when the user has saved their own free API key
 * (localStorage `tmdbApiKey`, managed in the dropdown
 * footer — never hardcoded), and Wikidata / Wikipedia
 * (no key needed) otherwise.
 *
 * Behaviour mirrors VenueSearch: typing only edits the
 * input; the network is touched solely when the user
 * clicks 联网搜索「{query}」. The last query's results
 * are cached in component state. Picking a result hands
 * the parent a FilmSearchResult (title / director /
 * top-billed cast) to fill the row.
 */

export interface FilmSearchResult {
  id: string;
  title: string;
  originalTitle?: string;
  year?: number;
  director?: string;
  cast: string[];
  source: "tmdb" | "wikidata";
}

const TMDB_KEY_STORAGE = "tmdbApiKey";

/** Read the saved TMDB key. Stored as a JSON string (so
 *  the backup round-trips it like other keys); a raw
 *  string value is also accepted. */
export function loadTmdbApiKey(): string {
  try {
    const raw = localStorage.getItem(TMDB_KEY_STORAGE);
    if (!raw) return "";
    try {
      const parsed = JSON.parse(raw) as unknown;
      return typeof parsed === "string" ? parsed.trim() : "";
    } catch {
      return raw.trim();
    }
  } catch {
    return "";
  }
}

function saveTmdbApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) localStorage.setItem(TMDB_KEY_STORAGE, JSON.stringify(trimmed));
    else localStorage.removeItem(TMDB_KEY_STORAGE);
  } catch {
    // Storage unavailable — the key simply won't persist.
  }
}

const joiner = (lang: Lang) => (lang === "zh" ? "、" : ", ");

// ── TMDB ────────────────────────────────────────────────

interface TmdbSearchItem {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
}

interface TmdbCredits {
  cast?: { name?: string; order?: number }[];
  crew?: { name?: string; job?: string }[];
}

async function searchTmdb(query: string, lang: Lang, key: string): Promise<FilmSearchResult[]> {
  const language = lang === "en" ? "en-US" : "zh-CN";
  // A TMDB read-access token is a JWT (contains dots) and
  // goes in the Authorization header; a v3 API key goes
  // in the api_key query parameter.
  const headers: Record<string, string> = {};
  let keyParam = "";
  if (key.includes(".")) headers.Authorization = `Bearer ${key}`;
  else keyParam = `&api_key=${encodeURIComponent(key)}`;

  const searchRes = await fetch(
    `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(query)}&language=${language}&include_adult=false&page=1${keyParam}`,
    { headers }
  );
  if (!searchRes.ok) throw new Error(`HTTP ${searchRes.status}`);
  const searchData = (await searchRes.json()) as { results?: TmdbSearchItem[] };
  const items = (searchData.results ?? []).slice(0, 5);

  const credits = await Promise.allSettled(
    items.map(async (item) => {
      const res = await fetch(
        `https://api.themoviedb.org/3/movie/${item.id}/credits?language=${language}${keyParam}`,
        { headers }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as TmdbCredits;
    })
  );

  return items.map((item, i) => {
    const credit = credits[i].status === "fulfilled" ? credits[i].value : undefined;
    const directors = (credit?.crew ?? [])
      .filter((c) => c.job === "Director" && c.name)
      .map((c) => c.name as string);
    const cast = [...(credit?.cast ?? [])]
      .filter((c) => c.name)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .slice(0, 5)
      .map((c) => c.name as string);
    const title = (item.title ?? "").trim();
    const original = (item.original_title ?? "").trim();
    const year = item.release_date ? Number(item.release_date.slice(0, 4)) : undefined;
    return {
      id: `tmdb:${item.id}`,
      title,
      originalTitle: original && original !== title ? original : undefined,
      year: year != null && Number.isFinite(year) ? year : undefined,
      director: directors.length > 0 ? directors.join(joiner(lang)) : undefined,
      cast,
      source: "tmdb" as const,
    };
  }).filter((r) => r.title);
}

// ── Wikidata / Wikipedia fallback ───────────────────────

interface WikidataClaim {
  mainsnak?: { datavalue?: { value?: unknown } };
  qualifiers?: Record<string, { datavalue?: { value?: unknown } }[]>;
}

interface WikidataEntity {
  id?: string;
  labels?: Record<string, { value?: string }>;
  claims?: Record<string, WikidataClaim[]>;
}

const claimEntityIds = (entity: WikidataEntity, prop: string): string[] =>
  (entity.claims?.[prop] ?? [])
    .map((c) => {
      const v = c.mainsnak?.datavalue?.value as { id?: string } | undefined;
      return v?.id ?? "";
    })
    .filter(Boolean);

/** P161 cast ids ordered by the P1545 series ordinal
 *  qualifier when present (billing order). */
const castEntityIds = (entity: WikidataEntity): string[] => {
  const rows = (entity.claims?.P161 ?? []).map((c, i) => {
    const v = c.mainsnak?.datavalue?.value as { id?: string } | undefined;
    const ordinalRaw = c.qualifiers?.P1545?.[0]?.datavalue?.value;
    const ordinal = typeof ordinalRaw === "string" ? Number(ordinalRaw) : Number.NaN;
    return { id: v?.id ?? "", order: Number.isFinite(ordinal) ? ordinal : 1000 + i };
  });
  return rows
    .filter((r) => r.id)
    .sort((a, b) => a.order - b.order)
    .slice(0, 5)
    .map((r) => r.id);
};

const publicationYear = (entity: WikidataEntity): number | undefined => {
  const years = (entity.claims?.P577 ?? [])
    .map((c) => {
      const v = c.mainsnak?.datavalue?.value as { time?: string } | undefined;
      const m = v?.time?.match(/([+-]?\d{4})/);
      return m ? Number(m[1]) : Number.NaN;
    })
    .filter((y) => Number.isFinite(y) && y > 0);
  return years.length > 0 ? Math.min(...years) : undefined;
};

const FILM_INSTANCE_IDS = new Set(["Q11424", "Q202866", "Q226730", "Q24856"]);

const isFilmEntity = (entity: WikidataEntity): boolean => {
  const claims = entity.claims ?? {};
  if (claims.P57?.length) return true;
  if (claims.P577?.length && claims.P161?.length) return true;
  return claimEntityIds(entity, "P31").some((id) => FILM_INSTANCE_IDS.has(id));
};

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function searchWikidata(query: string, lang: Lang): Promise<FilmSearchResult[]> {
  const wikiHost = lang === "en" ? "en.wikipedia.org" : "zh.wikipedia.org";
  const labelLangs = lang === "en" ? "en|zh" : "zh|en";

  const searchData = await fetchJson<{ query?: { search?: { title?: string }[] } }>(
    `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*&srlimit=8`
  );
  const titles = (searchData.query?.search ?? []).map((s) => s.title ?? "").filter(Boolean);
  if (titles.length === 0) return [];

  const propsData = await fetchJson<{
    query?: { pages?: Record<string, { title?: string; pageprops?: { wikibase_item?: string } }> };
  }>(
    `https://${wikiHost}/w/api.php?action=query&prop=pageprops&ppprop=wikibase_item&titles=${encodeURIComponent(titles.join("|"))}&format=json&origin=*`
  );
  const qidByTitle = new Map<string, string>();
  for (const page of Object.values(propsData.query?.pages ?? {})) {
    if (page.title && page.pageprops?.wikibase_item) {
      qidByTitle.set(page.title, page.pageprops.wikibase_item);
    }
  }
  const ordered = titles
    .map((title) => ({ title, qid: qidByTitle.get(title) ?? "" }))
    .filter((x) => x.qid);
  if (ordered.length === 0) return [];

  const entitiesData = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(ordered.map((x) => x.qid).join("|"))}&props=claims|labels&languages=${encodeURIComponent(labelLangs)}&format=json&origin=*`
  );
  const entities = entitiesData.entities ?? {};

  const films = ordered
    .map(({ title, qid }) => ({ title, qid, entity: entities[qid] }))
    .filter((x): x is { title: string; qid: string; entity: WikidataEntity } => !!x.entity && isFilmEntity(x.entity))
    .sort((a, b) => {
      // Exact title matches first （罪人 the film ahead of
      // other films merely containing the word).
      const score = (x: { title: string; entity: WikidataEntity }): number => {
        const label =
          x.entity.labels?.[lang]?.value || x.entity.labels?.en?.value || x.entity.labels?.zh?.value || "";
        if (label === query) return 0;
        if (x.title === query || x.title.startsWith(`${query} (`) || x.title.startsWith(`${query}（`)) return 1;
        if (label.startsWith(query)) return 2;
        return 3;
      };
      return score(a) - score(b);
    })
    .slice(0, 5);
  if (films.length === 0) return [];

  const personIds = [
    ...new Set(films.flatMap(({ entity }) => [...claimEntityIds(entity, "P57"), ...castEntityIds(entity)])),
  ];
  const personLabels = new Map<string, string>();
  if (personIds.length > 0) {
    const labelsData = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(personIds.join("|"))}&props=labels&languages=${encodeURIComponent(labelLangs)}&format=json&origin=*`
    );
    for (const [id, entity] of Object.entries(labelsData.entities ?? {})) {
      const label =
        entity.labels?.[lang]?.value || entity.labels?.en?.value || entity.labels?.zh?.value || "";
      if (label) personLabels.set(id, label);
    }
  }

  const labelOf = (entity: WikidataEntity, fallback: string): string =>
    entity.labels?.[lang]?.value ||
    entity.labels?.en?.value ||
    entity.labels?.zh?.value ||
    fallback.replace(/\s*\([^)]*\)\s*$/, "").trim();

  return films.map(({ title: wikiTitle, qid, entity }) => {
    const title = labelOf(entity, wikiTitle);
    const otherLabel =
      lang === "zh" ? entity.labels?.en?.value : entity.labels?.zh?.value;
    const directors = claimEntityIds(entity, "P57")
      .map((id) => personLabels.get(id) ?? "")
      .filter(Boolean);
    const cast = castEntityIds(entity)
      .map((id) => personLabels.get(id) ?? "")
      .filter(Boolean);
    return {
      id: `wikidata:${qid}`,
      title,
      originalTitle: otherLabel && otherLabel !== title ? otherLabel : undefined,
      year: publicationYear(entity),
      director: directors.length > 0 ? directors.join(joiner(lang)) : undefined,
      cast,
      source: "wikidata" as const,
    };
  }).filter((r) => r.title);
}

export async function searchFilmsOnline(query: string, lang: Lang): Promise<FilmSearchResult[]> {
  const key = loadTmdbApiKey();
  return key ? searchTmdb(query, lang, key) : searchWikidata(query, lang);
}

// ── Component ───────────────────────────────────────────

export default function FilmSearch(props: {
  value: string;
  onChange: (value: string) => void;
  onPick: (result: FilmSearchResult) => void;
  placeholder: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
}) {
  const lang = useLang();
  const S = STRINGS[lang];
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [online, setOnline] = useState<{
    key: string;
    status: "idle" | "loading" | "done" | "error";
    results: FilmSearchResult[];
  }>({ key: "", status: "idle", results: [] });
  const [showKeySettings, setShowKeySettings] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [keyNote, setKeyNote] = useState("");
  const [hasKey, setHasKey] = useState(() => loadTmdbApiKey().length > 0);
  const rootRef = useRef<HTMLDivElement>(null);
  const reqRef = useRef(0);
  const listId = useId();

  const queryText = props.value.trim();
  const onlineKey = `${lang}|${hasKey ? "tmdb" : "wikidata"}|${queryText}`;
  const onlineForKey = online.key === onlineKey ? online : null;
  const results = onlineForKey?.status === "done" ? onlineForKey.results : [];

  useEffect(() => {
    setActiveIndex(results.length > 0 ? 0 : -1);
  }, [results]);

  const runOnlineSearch = async () => {
    if (!queryText) return;
    if (onlineForKey?.status === "loading" || onlineForKey?.status === "done") return;
    const req = ++reqRef.current;
    setOnline({ key: onlineKey, status: "loading", results: [] });
    try {
      const found = await searchFilmsOnline(queryText, lang);
      if (reqRef.current !== req) return;
      setOnline({ key: onlineKey, status: "done", results: found });
    } catch {
      if (reqRef.current !== req) return;
      setOnline({ key: onlineKey, status: "error", results: [] });
    }
  };

  const pick = (result: FilmSearchResult) => {
    props.onPick(result);
    setOpen(false);
  };

  const openKeySettings = () => {
    setKeyInput(loadTmdbApiKey());
    setKeyNote("");
    setShowKeySettings(true);
  };

  const applyKey = (next: string) => {
    saveTmdbApiKey(next);
    const saved = loadTmdbApiKey();
    setHasKey(saved.length > 0);
    setKeyInput(saved);
    setKeyNote(saved ? S.tmdbKeySaved : S.tmdbKeyCleared);
    // The data source changed: drop cached results so the
    // next search uses the new source.
    reqRef.current += 1;
    setOnline({ key: "", status: "idle", results: [] });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) => (results.length === 0 ? -1 : (i + 1) % results.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) => (results.length === 0 ? -1 : (i - 1 + results.length) % results.length));
    } else if (e.key === "Enter") {
      if (open && activeIndex >= 0 && results[activeIndex]) {
        e.preventDefault();
        pick(results[activeIndex]);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div
      ref={rootRef}
      className={`venue-search ${props.className ?? ""}`}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node)) {
          setOpen(false);
          setShowKeySettings(false);
        }
      }}
    >
      <input
        value={props.value}
        autoFocus={props.autoFocus}
        onChange={(e) => {
          props.onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={props.placeholder}
        className={props.inputClassName}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined}
        autoComplete="off"
      />
      {open && (
        <div className="venue-search-menu" role="listbox" id={listId}>
          {results.length > 0 && (
            <>
              <p className="venue-search-group">{S.onlineResults}</p>
              {results.map((r, i) => (
                <div
                  key={r.id}
                  id={`${listId}-opt-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  className={`venue-search-option${i === activeIndex ? " venue-search-option-active" : ""}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(r);
                  }}
                  onMouseEnter={() => setActiveIndex(i)}
                >
                  <span className="venue-search-main">
                    <span className="venue-search-name">
                      {r.title}
                      {r.originalTitle ? ` (${r.originalTitle})` : ""}
                    </span>
                    {(r.year != null || r.director) && (
                      <span className="venue-search-meta">
                        {r.year != null && <span className="venue-search-city">{r.year}</span>}
                        {r.director && (
                          <span className="venue-search-city">
                            {S.directorLabel} · {r.director}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </>
          )}
          {onlineForKey?.status === "done" && results.length === 0 && queryText && (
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
          {!queryText && results.length === 0 && !showKeySettings && (
            <p className="venue-search-hint">{S.filmSearchHint}</p>
          )}
          <div className="film-search-keyfoot">
            {!showKeySettings ? (
              <button
                type="button"
                className="film-search-keybtn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={openKeySettings}
              >
                {S.tmdbKeySettings}
              </button>
            ) : (
              <div className="film-search-keybox">
                <p className="film-search-keyhint">{S.tmdbKeyHint}</p>
                <p className="film-search-keyhint">{hasKey ? S.tmdbKeyActive : S.tmdbKeyInactive}</p>
                <input
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder={S.tmdbKeyPh}
                  className="film-search-keyinput"
                  autoComplete="off"
                />
                <div className="film-search-keyrow">
                  <button
                    type="button"
                    className="film-search-keybtn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyKey(keyInput)}
                  >
                    {S.tmdbKeySave}
                  </button>
                  <button
                    type="button"
                    className="film-search-keybtn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyKey("")}
                  >
                    {S.tmdbKeyClear}
                  </button>
                </div>
                {keyNote && <p className="film-search-keyhint">{keyNote}</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
