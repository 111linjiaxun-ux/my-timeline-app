import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import Calendar from "../components/Calendar";
import Notes from "../components/Notes";
import Reminders from "../components/Reminders";
import EventFolders from "../components/EventFolders";
import { exportBackup, importBackupFile } from "../lib/backup";
import { STRINGS, setLang, useLang } from "../lib/i18n";

/* Five greeting ranges by local hour (the old three-way split
   called 09:00–11:59 早上好 and 00:00–04:59 早上好 too):
   05–08 早上好 · 09–11 上午好 · 12–17 下午好 ·
   18–22 晚上好 · 23–04 夜深了. */
const greetings = {
  en: {
    morning: "Good morning!",
    forenoon: "Good morning!",
    afternoon: "Good afternoon!",
    evening: "Good evening!",
    night: "Good night!",
  },
  zh: {
    morning: "早上好！",
    forenoon: "上午好！",
    afternoon: "下午好！",
    evening: "晚上好！",
    night: "夜深了！",
  },
};

export default function Home() {
  // Language: the single toggle (see src/lib/i18n.ts) — every
  // component reads it through useLang(), so one tap here
  // re-renders the whole page in the other language.
  const lang = useLang();
  const [greeting, setGreeting] = useState("");
  // The single "+ 新活动" button lives in the header below; Calendar
  // registers its context-aware opener (本月/全年/待定) on this ref.
  const newEventRef = useRef<(() => void) | null>(null);
  // Hidden file picker for 导入备份 (backup.ts does the work).
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const onImportFile = (file: File | undefined) => {
    if (!file) return;
    importBackupFile(file).catch((err: unknown) => {
      window.alert(err instanceof Error ? err.message : STRINGS[lang].importFailed);
    });
  };

  useEffect(() => {
    const updateGreeting = () => {
      const hour = new Date().getHours();
      const g = greetings[lang];
      if (hour >= 5 && hour < 9) setGreeting(g.morning);
      else if (hour >= 9 && hour < 12) setGreeting(g.forenoon);
      else if (hour >= 12 && hour < 18) setGreeting(g.afternoon);
      else if (hour >= 18 && hour < 23) setGreeting(g.evening);
      else setGreeting(g.night);
    };
    updateGreeting();
    const timer = setInterval(updateGreeting, 60000);
    return () => clearInterval(timer);
  }, [lang]);

  return (
    /* Clean warm white page ("To Her, A Memoir" reference):
       NO photo overlay, NO heavy gradients — the photo file
       public/photo/homepage_background.png is still in the
       project, just not rendered, so it can come back any time.
       Just empty cream space with the content floating on it.
       The greeting is the elegant Playfair italic serif now
       (was casual handwriting); the mono small-caps card
       titles already match the reference's label style. */
    <div className="min-h-screen bg-paper">
      <div className="relative z-10">
        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-1 sm:py-1 lg:pt-5 lg:pb-0">
          <div className="flex items-start justify-between gap-3 mb-1 lg:mb-0">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-muted mb-0">
                {STRINGS[lang].timeline}
              </p>
              <h1 className="font-script text-2xl sm:text-4xl text-ink">{greeting}</h1>
            </div>
            <div className="flex items-center gap-2 shrink-0 pt-1 lg:pt-0">
              {/* Backup: data lives only in this browser's
                  localStorage, so these two small buttons are
                  the safety net — 导出备份 downloads everything
                  (events, categories, notes, reminders, the
                  city/venue/tag libraries) as one JSON file;
                  导入备份 reads it back (replaces current data
                  after a confirm, then reloads). No layout
                  change: same pill style as the language toggle. */}
              <button
                onClick={() => exportBackup()}
                className="btn-code shrink-0 whitespace-nowrap text-muted hover:text-ink"
              >
                {STRINGS[lang].exportBackup}
              </button>
              <button
                onClick={() => importInputRef.current?.click()}
                className="btn-code shrink-0 whitespace-nowrap text-muted hover:text-ink"
              >
                {STRINGS[lang].importBackup}
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  onImportFile(e.target.files?.[0]);
                  // Reset so the same file can be picked again.
                  e.target.value = "";
                }}
              />
              <button
                onClick={() => newEventRef.current?.()}
                className="btn-code btn-lav shrink-0 whitespace-nowrap"
              >
                {STRINGS[lang].newActivity}
              </button>
              <button
                onClick={() => setLang(lang === "en" ? "zh" : "en")}
                className="btn-code shrink-0 text-muted hover:text-ink"
              >
                {lang === "en" ? "中文" : "EN"}
              </button>
            </div>
          </div>

          {/* Content grid — 7 columns, max-w-6xl: the calendar
              (5 cols) and the left column (2 cols) are full width
              again, nothing is squeezed by gutters. The calendar
              took one column from the old 4/2 split, so it runs
              ~50px wider to the left and each date cell is ~7px
              wider (about one more title character per cell);
              the side column is ~300px — its rows are all flex
              with wrapping / min-w-0 inputs, so Reminders and
              Notes still fit, nothing clips or overflows. The
              side words live OUTSIDE this grid, in the empty
              page margins: on very wide screens (≥1360px)
              Categories floats in the left margin and Achievements
              in the right margin, both anchored to the VIEWPORT
              edges, so on wider screens they stay glued to the
              edges instead of drifting away with the container.
              The two sides are NOT symmetric on purpose:
              Categories sits 28px from the left edge (left
              calc(580px - 50vw) — the wider 88px block needs
              breathing room), Achievements sits 10px from the
              right edge (right calc(562px - 50vw) — that
              position looked just right). Below 1360px they
              render in-flow in the left column, so nothing is
              ever clipped off-screen or overlapping. (At 1300px
              the page margins are only 74px wide — narrower than
              the ~88px word block — so the margin layout
              starts at 1360px, where the margin is 104px and
              the block fits with room to spare.) */}
          <div className="relative grid grid-cols-1 lg:grid-cols-7 gap-4 lg:gap-6 lg:items-stretch">
            {/* justify-end: the frame card's BOTTOM edge sits on
                the grid row's bottom at every lg width, level
                with the Notes card's bottom in the left column.
                At ≥1360px the row is exactly the frame's 723px,
                so this changes nothing; below 1360px the in-flow
                Categories make the left column taller than the
                frame, and the frame rides down to the row bottom
                instead of leaving the two bottoms unlevel. */}
            <div className="lg:col-span-5 lg:flex lg:flex-col lg:justify-end">
              {/* Outer calendar area background = same as the Reminder
                  card (.card: borderless shadowless soft white). The
                  inner month grid colours are untouched — only this
                  outer frame/background changed. */}
              {/* Frame vertical padding is part of the equal-gaps
                  arithmetic (see the strip comment in
                  Calendar.tsx): desktop top gap 16 = frame pt;
                  bottom gap 16 = strip slack 8 + frame pb 8.
                  Mobile: 12 = 8 + 4. Frame total stays 723px
                  on desktop (16+56+27+552+64+8). */}
              <div className="card pl-6 sm:pl-8 pr-3 sm:pr-4 pt-[12px] pb-[4px] sm:pt-[16px] sm:pb-[8px] overflow-visible">
                <Calendar newEventRef={newEventRef} />
              </div>
            </div>

            {/* Left column — a plain stacked div: Reminders,
                Notes and Categories, in that order on mobile.
                On lg it sits in the side column (2 of 7 cols),
                full width, exactly as before the gutters.
                Categories only LEAVES this column on very wide
                screens (≥1360px), where it floats in the left
                page margin instead (see EventFolders); below
                that it stays here, in-flow, no box. The venue
                collection has no home summary card: its entry
                is the right-margin 场馆册 word below. */}
            {/* No flex gap here on purpose: a gap-3 column put
                12px between EVERY item (Categories wrapper,
                spacer, Reminders, Notes), so the fixed stack
                ran taller than the 723px frame and pushed the
                Notes bottom below the frame bottom. The one
                real gap (Reminders → Notes) is an explicit
                mt-3 on Notes; everything else is flush, so at
                ≥1360px the stack is exactly 368+12+332=712px
                (Reminders rows grew to 68px, Notes rows gave
                back to 64px), the spacer takes the remaining
                11px, and the Notes bottom, the frame bottom
                and the row bottom all sit at 723px. */}
            <div className="flex flex-col lg:col-span-2 lg:order-first">
              {/* Spacer pushes Reminders+Notes to the bottom of
                  the row so Notes' bottom edge aligns with the
                  calendar frame's bottom; the space above stays
                  empty. Categories (in-flow below 1360px) sit
                  above the spacer via lg:order-1. */}
              <div className="hidden lg:block flex-1 min-h-0 lg:order-2" aria-hidden />

              <div className="lg:order-3">
                <Reminders lang={lang} />
              </div>

              <div className="lg:order-4 mt-3">
                <Notes lang={lang} />
              </div>

              {/* Mobile: Categories follow Notes (mt-3). At lg
                  they sit on top (order-1): mb-3 keeps them off
                  Reminders while in-flow (<1360px); at ≥1360px
                  the block floats in the margin, this wrapper
                  is 0px tall, and mb-0 keeps the stack at
                  exactly 712px. */}
              <div className="lg:order-1 mt-3 lg:mt-0 lg:mb-3 min-[1360px]:mb-0">
                <EventFolders />
              </div>
            </div>

            {/* 场馆册 in the RIGHT page margin — the mirror
                of Categories in the left margin. Only on very
                wide screens (≥1360px): an absolutely-positioned
                free-floating vertical word anchored to the
                VIEWPORT right edge (right calc(562px - 50vw),
                i.e. 10px from the screen's right edge at any
                width), no box, no card, at about the same
                height as the Categories on the left. Opens the
                separate /venues hub page, not a modal. */}
            <Link
              to="/venues"
              className="hidden min-[1360px]:flex min-[1360px]:absolute min-[1360px]:right-[calc(562px-50vw)] min-[1360px]:top-5 min-[1360px]:w-6 justify-center"
              aria-label={STRINGS[lang].achievements}
            >
              <span
                className="vertical-tab-label font-mono text-[12px] uppercase tracking-[0.2em] text-ink/70 hover:text-ink transition-colors"
                style={{ transform: "rotate(2deg)" }}
              >
                {STRINGS[lang].achievements}
              </span>
            </Link>
          </div>
        </main>
      </div>
    </div>
  );
}
