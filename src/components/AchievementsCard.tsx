import { useMemo } from "react";
import { Link } from "react-router-dom";
import { loadCheckins } from "../lib/checkins";
import { STRINGS, useLang, checkinStats, checkinStatsShort } from "../lib/i18n";

/* AchievementsCard — the compact achievements summary in
   the home page's left column, REPLACING the old Footprints
   mini-map card. Same card chrome (flat, shadowless): a
   mono heading, the stats line (cinemas / venues / cities),
   and a "查看 ›" link to the /achievements page. When there
   are no check-ins yet it shows the short empty line. It
   reads its data once on mount (like the old map card) — the
   page remounts on navigation, so it is always fresh when
   the user comes back. */
export default function AchievementsCard() {
  const lang = useLang();
  const data = useMemo(loadCheckins, []);
  const hasCheckins = data.checkins.length > 0;
  // Attended visits without a cinema / venue / city yet
  // still count as check-ins; fall back to the full stats
  // line (with the total) so the card never shows blank.
  const statsLine =
    checkinStatsShort(lang, data.stats.cinemas, data.stats.venues, data.stats.cities) ||
    checkinStats(lang, data.stats.cinemas, data.stats.venues, data.stats.cities, data.stats.total);

  return (
    <div className="card p-4 sm:p-5">
      <h3 className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink mb-3">
        {STRINGS[lang].achievementsMotif}
      </h3>
      {hasCheckins ? (
        <>
          <p className="font-mono text-xs leading-relaxed text-muted mb-3">
            {statsLine}
          </p>
          <Link
            to="/achievements"
            className="font-mono text-[11px] uppercase tracking-wider text-ink/70 hover:text-ink transition-colors"
          >
            {STRINGS[lang].achievementsView}
          </Link>
        </>
      ) : (
        <p className="font-mono text-xs leading-relaxed text-muted">
          {STRINGS[lang].achievementsEmptyShort}
        </p>
      )}
    </div>
  );
}
