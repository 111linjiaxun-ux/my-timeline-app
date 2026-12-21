import { useNavigate, useParams } from "react-router-dom";
import { useState, useEffect, type CSSProperties } from "react";
import {
  type CalendarEvent,
  type SubType,
  BIG_CATEGORY_OF,
  SUB_TYPES_BY_CATEGORY,
  attendanceSuffixLang,
  categoryLabel,
  categoryLabelLang,
  displayPriceLang,
  earliestOccurrence,
  eventDateLabelLang,
  eventSortKey,
  firstPremiereCast,
  firstMeetupCast,
  firstGroupViewingOrganizer,
  heldOccurrences,
  isPremiereEvent,
  isMeetupEvent,
  isGroupViewingEvent,
  loadEvents,
  subTypeLabel,
  subTypeLabelEn,
} from "../types/event";
import {
  type CategoryItem,
  loadCategoryList,
  resolveCategory,
  categoryEnglishLabel,
} from "../lib/categories";
import { STRINGS, useLang } from "../lib/i18n";

/* CategoryPage — pinned sticky notes (journal / 手帐 style,
   "To Her, A Memoir" reference): each event is a compact note
   in a FLAT colour from the reference palette — pale lavender /
   pale blue / pale blush, still muted, ins-style — held by a
   wire PAPERCLIP (inline SVG, like the paperclip on the
   polaroid in the earlier reference), slightly rotated, like
   notes clipped onto a journal page. NO shadow, NO gradient,
   NO paper grain — just a flat solid colour. The title is the
   elegant Playfair italic serif (not the old casual
   handwriting), with a thin ruled line under it, like the
   ruled TITLE. lines on the envelope's labels. Tiles are
   SHORT and dense — content flows top-to-bottom with no void
   in the middle (the old tall squares had title/date at the
   top and tags pinned to the bottom with a huge blank gap
   between them).

   DATES: every event shows its OWN stored date — never the
   current month/year. The date comes from the event's
   occurrences list (earliest dated one); yearly events show
   their recurrence months; pending events show their
   free-text rough time. The list is sorted chronologically.
   Tiles are clickable — they open the event's edit form on
   the home calendar (via the "editEventId" localStorage
   handoff). Events are loaded through loadEvents(), so old
   saved data is migrated (with backup) the same way as on
   the home calendar.

   BIG CATEGORY + SUB-TYPE FILTERS: this page is a big
   category （电影 / 演唱会 / 表演 / 体育 / 其他） — its events are
   the mixed sticky notes of its sub-types (Film: 院线电影 /
   影迷活动 / 影展 / 电影节； Performance: 音乐剧 / 话剧；
   Live / Sports / Other have none). Small filter chips under
   the title (全部 + one per sub-type) filter the notes; each
   note carries a small mono sub-type label so mixed notes stay
   distinguishable. The header count follows the filter. */

/** Paperclip tilt per tile, cycled — clips sit casually. */
const CLIP_ROTATIONS = [-10, 6, -4, 8];

/** Note colours, cycled — the "To Her, A Memoir" palette:
 *  pale lavender, pale blue, pale blush. Still muted and
 *  flat, ins-style. Flat solid colours (see .sticky-note in
 *  index.css: no shadow, no gradient, no grain). Fed into
 *  the tile via --note-bg. */
const NOTE_BGS = ["#dddbe8", "#d3dfee", "#ecd9dc"];

/** Wire paperclip, drawn as one continuous SVG path: outer
 *  loop down one side, around the bottom, up the other side,
 *  folded over the top, then the inner loop down and back up
 *  to the free end in the middle. Silver-grey wire. */
function Paperclip({ tilt }: { tilt: number }) {
  return (
    <svg
      className="paperclip"
      style={{ transform: `translateX(-50%) rotate(${tilt}deg)` }}
      viewBox="0 0 24 40"
      fill="none"
      aria-hidden
    >
      <path
        d="M12 3 C8.5 3 6 5.8 6 9.5 V27 C6 31.5 9 34.5 12.5 34.5 C16 34.5 18.5 31.5 18.5 27.5 V10 C18.5 7.5 16.5 5.5 14 5.5 C11.5 5.5 9.8 7.5 9.8 10 V25 C9.8 26.8 11 28 12.4 28 C13.8 28 14.8 26.8 14.8 25.2 V13.5"
        stroke="#8f959e"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Small rotation per tile, cycled — notes pinned casually. */
const TILE_ROTATIONS = [-1.5, 1, -0.5, 1.5];

export default function CategoryPage() {
  const { name } = useParams();
  const navigate = useNavigate();
  const lang = useLang();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  // The shared category list (same one the gutter edits and
  // the form reads): an event whose category is gone from the
  // list resolves to 其他 (see resolveCategory), so it is
  // never invisible here.
  const [catList] = useState<CategoryItem[]>(() => loadCategoryList());
  // Sub-type filter: null = 全部. Only Film / Performance have
  // sub-types, so Live / Sports / Other / custom categories
  // never show chips.
  const [subFilter, setSubFilter] = useState<SubType | null>(null);

  useEffect(() => {
    setEvents(loadEvents());
  }, []);

  /** Tiles are clickable: remember the event and go home — the
   *  home calendar opens its edit form on mount (see
   *  Calendar.tsx "editEventId" handoff). */
  const openEditOnHome = (id: string) => {
    localStorage.setItem("editEventId", id);
    navigate("/");
  };

  // Old links / old category names (Premiere / Musical /
  // Drama) still land here: they map to their big category.
  // And a name that is gone from the list (a deleted
  // category, or a stale link) resolves to 其他 — its events
  // show under 其他 instead of an empty dead page.
  const bigCategory = (() => {
    const mapped = (name && BIG_CATEGORY_OF[name]) || name || "Other";
    return catList.some((c) => c.label.toLowerCase() === mapped.toLowerCase())
      ? mapped
      : "Other";
  })();
  const subTypes: SubType[] =
    (bigCategory && (SUB_TYPES_BY_CATEGORY as Record<string, SubType[]>)[bigCategory]) || [];
  // English name for the mono header line: built-ins show
  // their label (FILM …), a custom category shows its `en`
  // when set, otherwise nothing is appended.
  const catItem = catList.find((c) => c.label.toLowerCase() === bigCategory.toLowerCase());
  const catEn = catItem ? categoryEnglishLabel(catItem) : undefined;

  const inCategory = events.filter(
    (e) => resolveCategory(e.category, catList).toLowerCase() === bigCategory.toLowerCase()
  );

  // Plain events （普通事件） have no sub-type and show under
  // 全部 only — a sub-type filter never includes them.
  const filtered = (subFilter
    ? inCategory.filter((e) => e.kind !== "note" && e.subType === subFilter)
    : inCategory
  ).sort(
    (a, b) => {
      const ka = eventSortKey(a);
      const kb = eventSortKey(b);
      return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
    }
  );

  return (
    <div className="min-h-screen bg-paper">
      <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 py-3 sm:py-4">
        <button
          onClick={() => navigate("/")}
          className="btn-code mb-3"
        >
          {STRINGS[lang].back}
        </button>

        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-muted mb-1">
          {lang === "zh"
            ? `${String(filtered.length).padStart(2, "0")} 个活动`
            : `${String(filtered.length).padStart(2, "0")} EVENTS`}
          {lang === "zh"
            ? catEn ? ` · ${catEn}` : ""
            : categoryLabel(bigCategory) !== bigCategory ? ` · ${categoryLabel(bigCategory)}` : ""}
        </p>
        <h1 className="font-script text-4xl sm:text-5xl text-ink mb-4">
          {categoryLabelLang(bigCategory, lang)}
        </h1>

        {/* Sub-type filter chips: 全部 + one per sub-type of
            this big category (Film: 院线电影 / 影迷活动 /
            影展 / 电影节； Performance: 音乐剧 / 话剧）. Tap a chip to filter, tap again (or 全部)
            to clear. The header count above follows the
            filter. Live / Sports / Other have no sub-types, so no
            chips at all. */}
        {subTypes.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-5">
            <button
              type="button"
              onClick={() => setSubFilter(null)}
              className={`font-mono text-[11px] px-2.5 py-1 rounded-full border ${subFilter === null ? "bg-ink text-white border-ink" : "bg-white text-ink border-white hover:bg-[#f1f1f2]"}`}
            >
              {STRINGS[lang].allFilter} · {inCategory.length}
            </button>
            {subTypes
              // Only sub-types that actually have events get a
              // chip (Performance has twelve now — empty ones
              // would just be clutter). The active filter stays
              // visible even at zero so it can be tapped off.
              .filter((s) => s === subFilter || inCategory.some((e) => e.kind !== "note" && e.subType === s))
              .map((s) => {
              const n = inCategory.filter((e) => e.kind !== "note" && e.subType === s).length;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSubFilter(subFilter === s ? null : s)}
                  className={`font-mono text-[11px] px-2.5 py-1 rounded-full border ${subFilter === s ? "bg-ink text-white border-ink" : "bg-white text-ink border-white hover:bg-[#f1f1f2]"}`}
                >
                  {(lang === "zh" ? subTypeLabel(s) : subTypeLabelEn(s))} · {n}
                </button>
              );
            })}
          </div>
        )}

        {filtered.length === 0 ? (
          <p className="text-[15px] text-muted text-center py-8">
            {inCategory.length > 0 && subFilter
              ? lang === "zh"
                ? `该小类暂无活动。`
                : `No activities in this sub-type yet.`
              : STRINGS[lang].noEventsYet}
          </p>
        ) : (
          /* 便利贴：紧凑的参考配色小卡，回形针 + 微倾斜，像手帐一样。
             颜色按序号轮换淡紫 / 淡蓝 / 淡粉（--note-bg），纯色扁平：
             没有阴影、没有渐变、没有纸纹。不再用 aspect-square
             （旧版大方块中间一大片空白），内容自然流淌，标签紧跟
             内容，不留空洞。标题是 Playfair 斜体衬线，不是以前的
             手写体。 */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-3">
            {filtered.map((ev, i) => {
              // 停办的年度活动：最后一年之后的场次不显示，
              // 以前的照样留着（日期 / 标记 / 票价都按留下的算）。
              const heldEv = { ...ev, occurrences: heldOccurrences(ev) };
              const firstOcc = earliestOccurrence(heldEv) ?? heldEv.occurrences[0];
              // Resolved category (deleted → 其他）: the place
              // line and the sub-type label only make sense on
              // the real big category, never on a stale one.
              const resolvedCat = resolveCategory(ev.category, catList);
              const place =
                resolvedCat === "Film" && firstOcc
                  ? [firstOcc.cinema, firstOcc.hall].filter(Boolean).join(" · ")
                  : "";
              // 地点行按这一场自己的城市 / 场馆优先（巡演
              // 每场、年度活动每一年、系列课每节都可能
              // 不同），这一场没填才退回活动级城市 / 场馆。
              const tileCity = firstOcc?.city || ev.city;
              const tileVenue = firstOcc?.venue || ev.venue;
              const directorLine =
                resolvedCat === "Film" && (ev.subType === "theatrical" || ev.subType === "fan")
                  ? firstOcc?.director?.trim()
                  : undefined;
              // 首映 / 见面会：影迷活动（活动形式是首映礼 /
              // 见面会）或电影节 / 影展里第一场首映 / 见面会
              // 场次的 cast；没有就不显示这一行。见面会和首映
              // 互斥，一张贴只带一种标记。
              const premiereCast = firstPremiereCast(heldEv);
              const meetupCast = firstMeetupCast(heldEv);
              // 音乐剧的 cast 存在活动上（按制作，不按场次）——
              // firstPremiereCast 本来就会先读活动上的 cast，
              // 所以这里不用再加一行，音乐剧直接走同一行。
              const castLine = premiereCast ?? meetupCast;
              const isPremiere = isPremiereEvent(heldEv);
              const isMeetup = isMeetupEvent(heldEv);
              const isGroupViewing = isGroupViewingEvent(heldEv);
              const groupViewingOrganizer = firstGroupViewingOrganizer(heldEv);
              // 观影团和首映可以同时出现：标记按 首映 / 见面会 /
              // 观影团 的顺序拼，观影团带上组织名（观影团 ·
              // 猫眼观影团），没填组织就只有标记。状态标记在最
              // 前面：已取消 / 改期（改期带上原定日期）。
              const tileMarkers = [
                ev.status === "cancelled" ? STRINGS[lang].cancelledMarker : "",
                ev.status === "rescheduled" ? STRINGS[lang].rescheduledMarker : "",
                ev.status === "rescheduled" && ev.rescheduledFrom?.trim()
                  ? `${STRINGS[lang].originally} ${ev.rescheduledFrom.trim()}`
                  : "",
                isPremiere ? `*${STRINGS[lang].premiere}` : "",
                isMeetup ? `*${STRINGS[lang].meetup}` : "",
                isGroupViewing
                  ? `*${STRINGS[lang].groupViewingMarker}${groupViewingOrganizer ? ` · ${groupViewingOrganizer}` : ""}`
                  : "",
              ].filter(Boolean);
              // 票价：电影节取第一部电影的价，其他取最早有价
              // 的那一场，多价不同时取最低价加“起”（见
              // displayPrice）。没有价就不显示这一行。
              const priceLine = displayPriceLang(heldEv, lang);
              return (
              <div
                key={ev.id}
                role="button"
                tabIndex={0}
                title={STRINGS[lang].clickToEdit}
                onClick={() => openEditOnHome(ev.id)}
                onKeyDown={(e) => { if (e.key === "Enter") openEditOnHome(ev.id); }}
                className="relative cursor-pointer"
                style={{ transform: `rotate(${TILE_ROTATIONS[i % TILE_ROTATIONS.length]}deg)` }}
              >
                <div
                  className={`sticky-note relative p-4 pt-5 min-h-[190px] flex flex-col ${ev.status === "cancelled" ? "cancelled-note" : ""}`}
                  style={{ "--note-bg": ev.status === "cancelled" ? "#dedee1" : NOTE_BGS[i % NOTE_BGS.length] } as CSSProperties}
                >
                  <Paperclip tilt={CLIP_ROTATIONS[i % CLIP_ROTATIONS.length]} />
                  <p className="font-script text-2xl text-ink leading-tight border-b border-ink/15 pb-1.5">
                    {/* 普通事件有时间：小字灰色写在标题前面
                        （日期那一行就不再重复写时间了）。 */}
                    {ev.kind === "note" && firstOcc?.time && (
                      <span className="font-mono text-[11px] tracking-wider text-muted mr-2 align-middle">{firstOcc.time}</span>
                    )}
                    <span className={ev.status === "cancelled" ? "line-through" : ""}>{ev.title}</span>
                    {(isPremiere || isMeetup || isGroupViewing) && <span className="special-star">*</span>}
                    {attendanceSuffixLang(ev, lang)}
                  </p>
                  {/* Small mono label, so mixed notes stay
                      distinguishable. Plain events have no
                      sub-type — their label is 普通事件, and
                      they show under 全部 only (no filter
                      chip is created for them). */}
                  {ev.kind === "note" ? (
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted mt-1.5">
                      {STRINGS[lang].kindNote}
                    </p>
                  ) : ev.subType && subTypes.includes(ev.subType) && (
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted mt-1.5">
                      {lang === "zh" ? subTypeLabel(ev.subType) : subTypeLabelEn(ev.subType)}
                    </p>
                  )}
                  {directorLine && (
                    <p className="font-mono text-xs text-muted mt-1 truncate">
                      {STRINGS[lang].directorLabel} · {directorLine}
                    </p>
                  )}
                  {/* 院线 / 影迷片名行：标题是活动名时第一部片名
                      也列进来（occ.film 优先）；连看列全部片名，
                      单部只列第一部；旧数据 film 为空不显示。 */}
                  {resolvedCat === "Film" && ev.kind === "once" && (ev.subType === "theatrical" || ev.subType === "fan") && heldEv.occurrences.some((o) => o.film?.trim()) && (
                    <p className="font-mono text-xs text-muted mt-1 truncate">
                      {heldEv.occurrences.length > 1 ? `${STRINGS[lang].doubleFeature} · ` : ""}{heldEv.occurrences.filter((o) => o.film?.trim()).map((o) => `${o.film!.trim()}${o.isPremiere || o.isMeetup || o.isGroupViewing ? "*" : ""}`).join(lang === "zh" ? "、" : ", ")}
                    </p>
                  )}
                  <p className="font-mono text-[11px] uppercase tracking-wider text-muted mt-1.5">
                    {tileMarkers.length > 0 ? `${tileMarkers.join(" · ")} · ` : ""}
                    {eventDateLabelLang(heldEv, lang)}
                    {ev.kind !== "note" && firstOcc?.time && ` · ${firstOcc.time}`}
                  </p>
                  {(tileCity || tileVenue || place) && (
                    <p className="font-mono text-xs text-muted mt-1 truncate">
                      {tileCity}
                      {place ? ` · ${place}` : tileVenue ? ` · ${tileVenue}` : ""}
                    </p>
                  )}
                  {castLine && (
                    <p className="font-mono text-xs text-muted mt-1 truncate">
                      Cast · {castLine}
                    </p>
                  )}
                  {resolvedCat === "Workshop" && ev.kind !== "note" && ev.instructor?.trim() && (
                    <p className="font-mono text-xs text-muted mt-1 truncate">
                      {STRINGS[lang].instructorLabel} · {ev.instructor.trim()}
                    </p>
                  )}
                  {priceLine && (
                    <p className="font-mono text-xs text-muted mt-1 truncate">{priceLine}</p>
                  )}
                  {ev.notes && (
                    <p className="text-xs text-ink/70 mt-2 leading-relaxed line-clamp-3">
                      {ev.notes}
                    </p>
                  )}
                  {ev.tags && ev.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {ev.tags.map((t) => (
                        <span
                          key={t}
                          className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-white/55 text-muted"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
