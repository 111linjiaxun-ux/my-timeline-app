import { Link } from "react-router-dom";
import FootprintMap from "../components/FootprintMap";
import { STRINGS, useLang } from "../lib/i18n";

/* FootprintsPage — its own page (route /footprints), opened from
   the free-floating FOOTPRINTS button in the right gutter on the
   home page. Same design language as CategoryPage: clean warm
   white, no photo, no heavy gradient; handwritten script title,
   small mono uppercase labels, a mono back link. The world map
   is large here (the bare FootprintMap: draggable, zoomable),
   instead of the small card on the home page. */

export default function FootprintsPage() {
  const lang = useLang();
  return (
    <div className="min-h-screen bg-paper">
      <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 py-3 sm:py-4">
        <Link to="/" className="btn-code mb-3 inline-block">
          {STRINGS[lang].back}
        </Link>

        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-muted mb-1">
          {lang === "zh" ? "足迹 // FOOTPRINTS" : "FOOTPRINTS // 足迹"}
        </p>
        <h1 className="font-script text-4xl sm:text-5xl text-ink mb-5 sm:mb-6">
          {STRINGS[lang].footprintsTitle}
        </h1>

        <p className="font-mono text-xs text-muted mb-4">
          {STRINGS[lang].footprintsHint}
        </p>

        <FootprintMap bare />
      </div>
    </div>
  );
}
