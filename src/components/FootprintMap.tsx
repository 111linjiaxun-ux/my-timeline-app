import { useEffect, useMemo, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { STRINGS, useLang } from "../lib/i18n";
import { loadEvents } from "../types/event";
import { lookupCity } from "../lib/cities";
import { lookupRegion } from "../lib/cityRegions";
import worldMapSvg from "../assets/world-map.svg?raw";

/* Footprints — the world map. Two presentations:
   - Card (default): the in-flow card in the left column, used
     below 1360px — on very wide screens the map lives on its
     own /footprints page, reached from the free-floating
     FOOTPRINTS word in the right page margin.
   - bare: just the draggable/zoomable map, no card chrome, for
     the /footprints page.

   Detective-board wall, OUTSIDE the frame: the map fills its
   frame again (the frame is the rounded rectangle that holds
   it — the map is NOT shrunk to leave an inner margin). The
   frame sits in the middle of the page with the page's beige
   background (#faf8f2) around it — that beige background IS
   the wall. The activity NAME tags are pinned on the beige
   background OUTSIDE the frame — northern places along the
   top band above the frame, southern places along the bottom
   band below it, spread by longitude so they never jump when
   the map is dragged or zoomed — and a LONG thin red thread
   connects each tag to its dot on the map, led OUT through
   the frame's edge and across the beige background to the
   tag. The tags stay pinned to the wall while the map moves
   underneath them; the threads follow the dots. Only the
   name shows on a tag, no date / venue. Only activities
   marked 已参加 (attended) appear at all — everything else
   stays off the map. Tapping a name opens that event's edit
   form on the home page (the same "editEventId" handoff the
   category page uses). The small card preview shows dots
   only — it is too small for wall tags.

   Visited regions: the province / state (admin-1 region) that
   contains an attended activity's city is filled solid in the
   same brick red — hollow black everywhere else — so the map
   reads as "where I've been", not just "where the dots are".
   On the /footprints page, preset chips (全球 / 中国 / 欧洲 /
   英国 / 美国 / 日本) jump the map to a close-up of that
   region. The map is exactly 2:1 (equirectangular is inherently
   flatter than the old Robinson 1.53:1 — that is the price of
   exact dot positions), and the containers are aspect-[2/1] so
   nothing is stretched. */

/* The map — a CUSTOM world map (src/assets/world-map.svg),
   built from Natural Earth data (public domain) for this page.
   It is EXACTLY equirectangular by construction: viewBox
   "0 0 2000 1000" (2:1), x = (lon+180)/360, y = (90-lat)/180 —
   so lat/lon → % of the map div is exact and every dot lands
   on its city with no calibration constants at all. That is
   why the old Wikimedia background is gone: it was a Robinson
   projection, its dots landed ~30° too far east, and no fitted
   constants could be trusted for it. The custom map is
   COUNTRY-level by default — clean black land with white
   country borders only. The ADMIN-1 paths (provinces / states
   / regions, worldwide) are still in the file with their
   data-region keys, but invisible (stroke="none", fill="none")
   until a region is visited: then it fills brick red with a
   thin white edge. So internal divisions appear only where
   the user has actually been — no dense web of hundreds of
   tiny subdivisions. Black land, thin white borders, to match
   the page; no labels, no graticule.

   The SVG is imported as TEXT (?raw) and inlined, not used as
   a CSS background — so the visited-region fill can reach its
   paths. Every path carries data-region: admin-1 paths their
   adm1_code (e.g. Jiangsu = "CHN-1818"), country paths their
   ISO_A3 (e.g. "CHN"). src/lib/cityRegions.ts maps each city
   in cities.ts to its region key (built by point-in-polygon
   against the same Natural Earth data). */

/** Dusty brick red — the one red accent on the clean
 *  warm-white page (restrained: thread, dots and nothing else). */
const THREAD_RED = "#b3402f";
/** Zoom runs 1–8 in 0.5 steps (8 so small regions — the UK,
 *  Japan — get a real close-up from the presets). */
const MAX_ZOOM = 8;
/** A tap counts as a tap (open the event) only when the
 *  pointer moved less than this far — panning the map from a
 *  label never opens the form by accident. */
const DRAG_GUARD_PX = 5;

/** lat/lon → position in percent of the map div. Exact
 *  equirectangular math — the map is built that way, so no
 *  calibration: Nanjing (118.8°E, 32.06°N) → (83.0%, 32.2%),
 *  Tokyo (139.69°E, 35.68°N) → (88.8%, 30.2%), London
 *  (−0.13°E, 51.5°N) → (50.0%, 21.4%), New York (−74.01°E,
 *  40.71°N) → (29.4%, 27.4%), Sydney (151.21°E, 33.87°S) →
 *  (92.0%, 68.8%). */
const latLonToPct = (lat: number, lon: number): { x: number; y: number } => ({
  x: ((lon + 180) / 360) * 100,
  y: ((90 - lat) / 180) * 100,
});

interface MapPoint {
  key: string;
  eventId: string;
  title: string;
  /** City name as stored on the event (for the region fill). */
  city: string;
  /** Dot position, in percent of the map div. */
  x: number;
  y: number;
  /** Slight tilt of the paper tag, alternating like the
   *  page's sticky notes. */
  tilt: number;
}

/** One point per event per city: a tour with several cities
 *  appears once per city, labelled with the event name.
 *  Occurrence cities win; an occurrence without a city falls
 *  back to the event-level city. Cities not in the table get
 *  no dot. */
function collectPoints(): MapPoint[] {
  const seen = new Set<string>();
  const out: MapPoint[] = [];
  for (const ev of loadEvents()) {
    // 只有标记了“已参加”的活动才上地图 — 没去过的活动
    // 不显示，世界全景也不显示它的点。
    if (!ev.attended) continue;
    const cities = new Set<string>();
    for (const o of ev.occurrences ?? []) {
      const c = (o.city ?? ev.city ?? "").trim();
      if (c) cities.add(c);
    }
    if (cities.size === 0 && ev.city?.trim()) cities.add(ev.city.trim());
    for (const city of cities) {
      const coord = lookupCity(city);
      if (!coord) continue;
      const key = `${ev.id}|${city.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const { x, y } = latLonToPct(coord.lat, coord.lon);
      out.push({
        key,
        eventId: ev.id,
        title: ev.title,
        city,
        x,
        y,
        tilt: out.length % 2 === 0 ? -1 : 1,
      });
    }
  }
  return out;
}

/** Region close-ups (bare /footprints page only): jump the map
 *  to frame one region. Bounding boxes in lon/lat; the jump
 *  fits the box with ~18% padding and caps at MAX_ZOOM.
 *  USA is the contiguous US (Alaska / Hawaii stay off-frame). */
const REGION_PRESETS: Array<{
  id: "world" | "china" | "europe" | "uk" | "usa" | "japan";
  lonMin: number;
  lonMax: number;
  latMin: number;
  latMax: number;
}> = [
  { id: "world", lonMin: -180, lonMax: 180, latMin: -90, latMax: 90 },
  { id: "china", lonMin: 73, lonMax: 135, latMin: 18, latMax: 54 },
  { id: "europe", lonMin: -11, lonMax: 30, latMin: 36, latMax: 70 },
  { id: "uk", lonMin: -8, lonMax: 2, latMin: 50, latMax: 59 },
  { id: "usa", lonMin: -125, lonMax: -66, latMin: 25, latMax: 49 },
  { id: "japan", lonMin: 129, lonMax: 146, latMin: 31, latMax: 45 },
];

export default function FootprintMap({ bare = false }: { bare?: boolean }) {
  const lang = useLang();
  const navigate = useNavigate();
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [activePreset, setActivePreset] = useState<string | null>(null);
  /** Wrapper + frame geometry in px — thread and tag geometry
   *  is computed in wrapper pixels, so it needs the real
   *  sizes. frameX/frameY are the frame's offset within the
   *  wrapper (= the padding band — the wall). Until measured,
   *  the map renders without threads/tags. Card mode has no
   *  wrapper and needs no measurement. */
  const [geo, setGeo] = useState<{
    wrapperW: number;
    wrapperH: number;
    frameX: number;
    frameY: number;
    frameW: number;
    frameH: number;
  } | null>(null);
  const dragging = useRef(false);
  const lastPos = useRef({ x: 0, y: 0 });
  const downPos = useRef({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const points = useMemo(collectPoints, []);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const frame = containerRef.current;
    if (!wrapper || !frame) return;
    const measure = () => {
      setGeo({
        wrapperW: wrapper.clientWidth,
        wrapperH: wrapper.clientHeight,
        frameX: frame.offsetLeft,
        frameY: frame.offsetTop,
        frameW: frame.clientWidth,
        frameH: frame.clientHeight,
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrapper);
    return () => ro.disconnect();
  }, []);

  /** Regions (admin-1 province/state, or country) that contain
   *  an attended activity's city — these get filled solid red
   *  on the map; everywhere else stays hollow black. */
  const visitedRegions = useMemo(() => {
    const s = new Set<string>();
    for (const p of points) {
      const r = lookupRegion(p.city);
      if (r) s.add(r);
    }
    return s;
  }, [points]);

  /** Paint the visited regions. The map is inlined as raw SVG
   *  (not a background image) so its paths are in the DOM: any
   *  path whose data-region is visited gets the brick-red fill,
   *  everything else keeps its own fill (black land / none). A
   *  fill set directly on a path beats the fill inherited from
   *  its <g>, so this works for both layers. Admin-1 paths are
   *  invisible by default (their <g> has stroke="none"), so a
   *  visited admin-1 region also gets a thin white edge to
   *  read crisp against the black land; country paths already
   *  carry the white 1.5px border from their <g> and only need
   *  the fill. (Country keys are exactly a 3-letter ISO code;
   *  admin-1 keys are longer, e.g. "CHN-1818" or "MAC+00?".)
   *  Re-runs when the attended set changes. */
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    root.querySelectorAll<SVGPathElement>("path[data-region]").forEach((path) => {
      const key = path.getAttribute("data-region");
      if (key && visitedRegions.has(key)) {
        path.setAttribute("fill", THREAD_RED);
        if (!/^[A-Z]{3}$/.test(key)) {
          path.setAttribute("stroke", "#ffffff");
          path.setAttribute("stroke-width", "0.7");
          path.setAttribute("stroke-opacity", "1");
        }
      } else {
        path.removeAttribute("fill");
        path.removeAttribute("stroke");
        path.removeAttribute("stroke-width");
        path.removeAttribute("stroke-opacity");
      }
    });
  }, [visitedRegions]);

  /** Wall tag slots — STABLE, assigned by geography, not by
   *  the current pan/zoom, so tags never jump while dragging.
   *  Northern places (map y < 50) pin along the top band of
   *  the beige background above the frame, southern places
   *  along the bottom band below it; within a side they
   *  spread evenly by longitude. Label y is the middle of
   *  the padding band; label x is its slot, kept inside the
   *  wrapper. Slots are computed for ALL points, so a tag
   *  never moves just because another point scrolled out of
   *  view — invisible points simply leave their slot empty. */
  const labelSlots = useMemo(() => {
    const slots = new Map<string, { x: number; y: number; maxW: number }>();
    if (!geo) return slots;
    const { wrapperW, wrapperH, frameY, frameH } = geo;
    (["top", "bottom"] as const).forEach((side) => {
      const sidePoints = points
        .filter((p) => (side === "top" ? p.y < 50 : p.y >= 50))
        .sort((a, b) => a.x - b.x);
      const n = sidePoints.length;
      if (n === 0) return;
      sidePoints.forEach((p, r) => {
        const rawX = ((r + 0.5) / n) * wrapperW;
        const x = Math.max(0.06 * wrapperW, Math.min(0.94 * wrapperW, rawX));
        const y =
          side === "top"
            ? frameY / 2
            : frameY + frameH + (wrapperH - (frameY + frameH)) / 2;
        const maxW = Math.max(40, Math.min(180, wrapperW / n - 12));
        slots.set(p.key, { x, y, maxW });
      });
    });
    return slots;
  }, [points, geo]);

  /** Dot positions in wrapper pixels. A dot is visible when
   *  it falls inside the FRAME (the frame clips it); only
   *  visible dots get a tag and a thread. */
  const visiblePoints = useMemo(() => {
    if (!geo) return [];
    const { frameW, frameH, frameX, frameY } = geo;
    const mapW = frameW * zoom;
    const mapH = frameH * zoom;
    return points
      .map((p) => {
        const dotFrameX = frameW / 2 + offset.x + (p.x / 100 - 0.5) * mapW;
        const dotFrameY = frameH / 2 + offset.y + (p.y / 100 - 0.5) * mapH;
        return {
          p,
          dotFrameX,
          dotFrameY,
          dotX: frameX + dotFrameX,
          dotY: frameY + dotFrameY,
        };
      })
      .filter(
        ({ dotFrameX, dotFrameY }) =>
          dotFrameX >= 0 && dotFrameX <= frameW && dotFrameY >= 0 && dotFrameY <= frameH,
      );
  }, [points, geo, zoom, offset]);

  /** Pan clamp — deliberately loose: the map may be dragged
   *  until its far edge reaches the frame's centre, so up to
   *  half the frame can be pale background. That lets the
   *  user park a region where its paper tags have empty space
   *  beside them, instead of the map always covering the whole
   *  frame. At least half the frame still shows map (the map
   *  can never be dragged entirely out of view), and the 全球
   *  preset snaps back to zoom 1 / offset 0. */
  const clampOffset = (x: number, y: number, z: number) => {
    const el = containerRef.current;
    if (!el) return { x: 0, y: 0 };
    const w = el.clientWidth;
    const h = el.clientHeight;
    const maxX = (w * z) / 2;
    const maxY = (h * z) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const onMouseDown = (e: React.MouseEvent) => {
    dragging.current = true;
    setActivePreset(null);
    lastPos.current = { x: e.clientX, y: e.clientY };
    downPos.current = { x: e.clientX, y: e.clientY };
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragging.current) return;
    const dx = e.clientX - lastPos.current.x;
    const dy = e.clientY - lastPos.current.y;
    setOffset((prev) => clampOffset(prev.x + dx, prev.y + dy, zoom));
    lastPos.current = { x: e.clientX, y: e.clientY };
  };

  const onMouseUp = () => {
    dragging.current = false;
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom));
  };

  /** Tap a name tag → open that event's edit form on the home
   *  page (same handoff as the category page). A drag longer
   *  than a few pixels is a pan, not a tap. */
  const openPoint = (e: React.MouseEvent, eventId: string) => {
    const moved = Math.hypot(e.clientX - downPos.current.x, e.clientY - downPos.current.y);
    if (moved > DRAG_GUARD_PX) return;
    localStorage.setItem("editEventId", eventId);
    navigate("/");
  };

  const zoomIn = () => {
    setActivePreset(null);
    setZoom((z) => {
      const next = Math.min(z + 0.5, MAX_ZOOM);
      setOffset((prev) => clampOffset(prev.x, prev.y, next));
      return next;
    });
  };

  const zoomOut = () => {
    setActivePreset(null);
    setZoom((z) => {
      const next = Math.max(z - 0.5, 1);
      if (next === 1) {
        setOffset({ x: 0, y: 0 });
      } else {
        setOffset((prev) => clampOffset(prev.x, prev.y, next));
      }
      return next;
    });
  };

  /** Jump to a region preset: fit its lon/lat box (with a
   *  little padding) and centre it. Instant — no transition,
   *  so dragging afterwards stays lag-free. */
  const jumpToRegion = (preset: (typeof REGION_PRESETS)[number]) => {
    if (preset.id === "world") {
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setActivePreset("world");
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const { x: tx, y: ty } = latLonToPct(
      (preset.latMin + preset.latMax) / 2,
      (preset.lonMin + preset.lonMax) / 2,
    );
    const dLonPct = ((preset.lonMax - preset.lonMin) / 360) * 100;
    const dLatPct = ((preset.latMax - preset.latMin) / 180) * 100;
    const z = Math.max(
      1,
      Math.min(100 / (dLonPct * 1.18), 100 / (dLatPct * 1.18), MAX_ZOOM),
    );
    const ox = (0.5 - tx / 100) * w * z;
    const oy = (0.5 - ty / 100) * h * z;
    setZoom(z);
    setOffset(clampOffset(ox, oy, z));
    setActivePreset(preset.id);
  };

  /** The frame — the rounded rectangle that holds the map.
   *  The map fills it again at zoom 1 (no more 80% poster:
   *  the "wall" is the beige page background OUTSIDE this
   *  frame, not a margin inside it). The inline SVG, the
   *  visited-region fill and the dots all live inside the
   *  map div exactly as before (dots at p.x%, p.y% of the
   *  map div). The threads and name tags live one level up,
   *  as children of the wrapper — the frame's overflow-hidden
   *  would clip them, so they cannot live in here. */
  const map = (
      <div
        ref={containerRef}
        className="relative w-full aspect-[2/1] rounded-2xl overflow-hidden bg-[#f5f7fa] cursor-grab active:cursor-grabbing touch-none"
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      >
        <div
          className="absolute pointer-events-none"
          style={{
            width: `${100 * zoom}%`,
            height: `${100 * zoom}%`,
            left: "50%",
            top: "50%",
            transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
          }}
        >
          {/* The map itself, inlined as raw SVG (not a
              background image) so the visited-region fill can
              reach its paths. The svg root is width/height
              100% + preserveAspectRatio="none" and this div is
              exactly 2:1, so nothing is distorted. */}
          <div
            className="absolute inset-0"
            dangerouslySetInnerHTML={{ __html: worldMapSvg }}
          />
          {/* Red dots — every zoom level, and in the card too. */}
          {points.map((p) => (
            <div
              key={p.key}
              className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#b3402f] ring-2 ring-white"
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
            />
          ))}
        </div>

        <div className="absolute bottom-2 right-2 flex flex-col gap-1.5 z-10">
          <button
            onClick={zoomIn}
            className="w-10 h-10 min-h-[40px] bg-white rounded-full text-base shadow-card hover:bg-paper flex items-center justify-center"
            aria-label={STRINGS[lang].zoomIn}
          >
            +
          </button>
          <button
            onClick={zoomOut}
            className="w-10 h-10 min-h-[40px] bg-white rounded-full text-base shadow-card hover:bg-paper flex items-center justify-center"
            aria-label={STRINGS[lang].zoomOut}
          >
            −
          </button>
        </div>
      </div>
  );

  /** 一个已参加的活动都没有时：地图照常显示（可拖动 /
   *  缩放），下面多一行小字说明怎么标记，而不是一张
   *  空白的图。 */
  const emptyNote =
    points.length === 0 ? (
      <p className="mt-3 font-mono text-xs leading-relaxed text-muted">{STRINGS[lang].footprintsEmpty}</p>
    ) : null;

  if (bare)
    return (
      <>
        {/* Region close-ups — bare /footprints page only. */}
        <div className="mb-3 flex flex-wrap gap-2">
          {REGION_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => jumpToRegion(p)}
              className={`font-mono text-[11px] uppercase tracking-wider rounded-full border px-3 py-1 transition-colors ${
                activePreset === p.id
                  ? "bg-ink text-paper border-ink"
                  : "border-ink/20 text-muted hover:text-ink hover:border-ink/40"
              }`}
            >
              {STRINGS[lang].regionPresets[p.id]}
            </button>
          ))}
        </div>
        {/* The wall: a transparent padded wrapper around the
            frame — the page's beige background (#faf8f2) shows
            through the padding band, and the name tags are
            pinned on it, OUTSIDE the frame. The frame fills
            the wrapper's content box. The threads overlay and
            the tags are children of this wrapper (siblings of
            the frame), so they are never clipped by the
            frame's overflow-hidden. */}
        <div ref={wrapperRef} className="relative w-full p-10 sm:p-16">
          {map}

          {/* Red threads — at WRAPPER level, so they run from
              the dots, OUT through the frame's edge, across
              the beige background to the tags. The overlay is
              in wrapper pixels (1 unit = 1 px), above the
              frame, below the tags. */}
          {geo && (
            <svg
              className="absolute inset-0 h-full w-full pointer-events-none"
              viewBox={`0 0 ${geo.wrapperW} ${geo.wrapperH}`}
              preserveAspectRatio="none"
            >
              {visiblePoints.map(({ p, dotX, dotY }) => {
                const slot = labelSlots.get(p.key);
                if (!slot) return null;
                return (
                  <line
                    key={p.key}
                    x1={dotX}
                    y1={dotY}
                    x2={slot.x}
                    y2={slot.y}
                    stroke={THREAD_RED}
                    strokeWidth={1.5}
                  />
                );
              })}
            </svg>
          )}

          {/* Paper name tags, pinned on the beige background
              OUTSIDE the frame — bare page only. The card
              preview is too small for them. Slots are stable
              by geography (top = north, bottom = south,
              spread by longitude), so tags never jump while
              the map is dragged or zoomed. The tags sit
              outside the frame, so pressing one never starts
              a map drag; the drag guard still applies on
              click, so a swipe across a tag never opens the
              form by accident. */}
          {geo &&
            visiblePoints.map(({ p }) => {
              const slot = labelSlots.get(p.key);
              if (!slot) return null;
              return (
                <button
                  key={p.key}
                  type="button"
                  onMouseDown={(e) => {
                    downPos.current = { x: e.clientX, y: e.clientY };
                  }}
                  onClick={(e) => openPoint(e, p.eventId)}
                  className="pointer-events-auto absolute cursor-pointer truncate rounded-sm border border-ink/10 bg-white/90 px-1.5 sm:px-2 py-0.5 sm:py-1 text-left font-script text-[11px] sm:text-[12px] text-ink"
                  style={{
                    left: slot.x,
                    top: slot.y,
                    maxWidth: slot.maxW,
                    transform: `translate(-50%, -50%) rotate(${p.tilt}deg)`,
                  }}
                >
                  {p.title}
                </button>
              );
            })}
        </div>
        {emptyNote}
      </>
    );

  return (
    /* Below 1360px — on very wide screens the map is on its own
       /footprints page, reached from the right margin word. */
    <div className="card p-4 sm:p-5 min-[1360px]:hidden">
      <h3 className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink mb-3">{STRINGS[lang].footprints}</h3>
      {map}
      {emptyNote}
    </div>
  );
}
