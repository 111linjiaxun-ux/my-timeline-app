import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { normalizeCategoryLabel } from "../types/event";
import {
  type CategoryItem,
  CATEGORIES_KEY,
  CATEGORIES_CHANGED_EVENT,
  MAX_CATEGORIES,
  COLOR_POOL,
  loadCategoryList,
  saveCategoryList,
  categoryGutterLabelLang,
  isBuiltInLabel,
  resolveCategory,
  computeCategoryMoves,
  dispatchCategoryEventsMoved,
} from "../lib/categories";
import { STRINGS, useLang } from "../lib/i18n";

/* EventFolders — CATEGORIES AS FREE-FLOATING MONOSPACE WORDS IN
   THE LEFT PAGE MARGIN (the empty space). NOT in a box and NOT a
   grid column: no card, no border, no background — on very wide
   screens (≥1360px) the whole block is anchored to the VIEWPORT
   left edge (left: calc(580px - 50vw), i.e. 28px from the
   screen's left edge at any width: the grid's left edge sits
   at 50vw - 552px, so 28px - (50vw - 552px) = 580px - 50vw).
   28px, not 10px: at 10px the words hugged the screen edge
   and the two sides felt uneven, while Achievements on the
   right (10px) looked just right — the left block is wider
   (88px with the label) so it needs more breathing room.
   Vertically aligned with the top of the Reminders card.
   Absolute (not fixed) against the relative grid, so the top
   stays exactly aligned with Reminders even if the page
   scrolls, and the `fixed` edit modal below keeps anchoring
   to the viewport (the offset uses `left`, NOT a translate).
   Below 1360px the block renders in-flow in the left column
   between Notes and Achievements, so nothing is ever clipped
   off-screen or overlapping. (At 1300px the page margins are
   only 74px wide, so the margin layout starts at 1360px.)
   Each category is an UPPERCASE monospace word (the same
   font-mono stack as the small labels: "CATEGORIES // 04",
   "REMINDERS // 03"), each with its own tilt, size and left
   indent, so the block is deliberately irregular — nothing
   lines up.
   Behaviour is unchanged: categories are editable (max 10),
   clicking a word navigates to /category/:name, and the counts
   come from the same localStorage "events" array Calendar.tsx
   owns (read on mount / focus / storage events). Categories
   THEMSELVES are saved to localStorage ("categories") too —
   before this, edits lived only in memory and a refresh lost them.
   The list is the SINGLE source of truth now (see
   src/lib/categories.ts): the add-activity form renders its
   Type chips from this same list, so adding / renaming /
   deleting here shows up in the form immediately. */

type Category = CategoryItem;

/* Irregular placement per word: tilt, left indent, size and top
   gap — deliberately NOT aligned (不要平齐). The indents are
   COMPRESSED now (film 0px, live 8px, sports 2px, other 10px)
   so the words themselves hug the left screen edge — only a
   few px of stagger left, still irregular. Mono is WIDER than
   the old narrow brat font, so the sizes are smaller now
   (14–16px instead of 18–26px): the longest word SPORTS is
   6 chars × ~9px at 15px mono ≈ 54px + the count ≈ 66px,
   plus at most 10px of indent — it ends ~76px in, leaving
   clear gap to the content (the block starts 28px from the
   viewport edge, the grid starts at 128px). The block
   is 88px wide: at 1360px the grid starts 128px from the
   viewport left edge, the block starts at 28px. Ten slots,
   one per category — the later ones are a touch smaller
   (14–15px) and tighter (4–5px gaps) so all ten stack in
   ~300px next to the Reminders card without overlapping each
   other or the card. In-flow below 1360px the same slots
   apply; the block just grows taller in the left column. */
const scatter: { rotate: string; marginLeft: string; size: string; marginTop: string }[] = [
  { rotate: "-3deg", marginLeft: "0px", size: "16px", marginTop: "0px" },
  { rotate: "2deg", marginLeft: "8px", size: "15px", marginTop: "4px" },
  { rotate: "-1deg", marginLeft: "2px", size: "16px", marginTop: "6px" },
  // Slot 4 is WORKSHOP in the built-in order — 8 chars, the
  // longest gutter word: a touch smaller and barely indented
  // so word + count stay inside the 88px block.
  { rotate: "4deg", marginLeft: "2px", size: "14px", marginTop: "4px" },
  { rotate: "-2deg", marginLeft: "6px", size: "15px", marginTop: "4px" },
  { rotate: "3deg", marginLeft: "0px", size: "15px", marginTop: "5px" },
  { rotate: "-4deg", marginLeft: "9px", size: "16px", marginTop: "5px" },
  { rotate: "1deg", marginLeft: "4px", size: "14px", marginTop: "5px" },
  { rotate: "-2deg", marginLeft: "11px", size: "15px", marginTop: "5px" },
  { rotate: "2deg", marginLeft: "3px", size: "15px", marginTop: "5px" },
];

export default function EventFolders() {
  const navigate = useNavigate();
  const lang = useLang();
  // Categories persist in localStorage — edits survive a refresh.
  // The list comes from the shared loader (src/lib/categories.ts):
  // old labels normalize to their big category, duplicates
  // collapse, cap 10, and Performance is restored when saved
  // events still carry it (the v3-transition case).
  const [categories, setCategories] = useState<Category[]>(() => loadCategoryList());
  const [editing, setEditing] = useState(false);
  const [editList, setEditList] = useState<Category[]>([]);
  // Event counts per category (lowercased resolved label -> count).
  const [counts, setCounts] = useState<Record<string, number>>({});

  // Plain persist on change — deliberately a raw setItem, NOT
  // saveCategoryList(): dispatching here would loop (the
  // sync listener below re-reads and setStates, which re-runs
  // this effect). The dispatch happens in saveEdit / the
  // form's "+ 新分类" instead.
  useEffect(() => {
    localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories));
  }, [categories]);

  // Sync: the form's "+ 新分类" (or another tab) changed the
  // list — re-read it. The deep-compare guard is what keeps
  // this from looping with the persist effect above: when
  // nothing actually changed, the previous state is returned
  // and no re-render (and no persist) happens.
  useEffect(() => {
    const refresh = () =>
      setCategories((prev) => {
        const next = loadCategoryList();
        return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
      });
    window.addEventListener("storage", refresh);
    window.addEventListener(CATEGORIES_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(CATEGORIES_CHANGED_EVENT, refresh);
    };
  }, []);

  useEffect(() => {
    const refresh = () => {
      try {
        const raw = localStorage.getItem("events");
        const evs = raw ? (JSON.parse(raw) as { category?: string }[]) : [];
        const list = loadCategoryList();
        const c: Record<string, number> = {};
        for (const e of evs) {
          // Old labels normalize first (Premiere → Film …),
          // then anything not in the list counts as Other —
          // an event whose category was deleted never goes
          // invisible, it just joins 其他.
          const k = resolveCategory(normalizeCategoryLabel(e.category || ""), list).toLowerCase();
          if (k) c[k] = (c[k] || 0) + 1;
        }
        setCounts(c);
      } catch {
        setCounts({});
      }
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const openEdit = () => {
    setEditList([...categories]);
    setEditing(true);
  };

  const saveEdit = () => {
    const valid = editList
      .filter((c) => c.label.trim())
      // 英文名去空格、去空：没填就不存，和老数据一样。
      .map((c) => ({ ...c, en: c.en?.trim() || undefined }));
    const next = valid.slice(0, MAX_CATEGORIES);
    // Renames (same id, new label) and deletes (id gone) move
    // the events with them: a renamed category keeps its
    // events under the new name, a deleted one's events move
    // to 其他. Calendar owns the events state, so the moves go
    // through the custom event — it applies them and persists.
    const moves = computeCategoryMoves(categories, next);
    setCategories(next);
    saveCategoryList(next);
    if (moves.length > 0) {
      dispatchCategoryEventsMoved(moves);
      // Keep the gutter counts in step right away (Calendar's
      // persist is async): moved events now count under the
      // new label.
      setCounts((prev) => {
        const nextCounts = { ...prev };
        for (const m of moves) {
          const n = nextCounts[m.from.toLowerCase()] ?? 0;
          if (n > 0) {
            nextCounts[m.to.toLowerCase()] = (nextCounts[m.to.toLowerCase()] ?? 0) + n;
            delete nextCounts[m.from.toLowerCase()];
          }
        }
        return nextCounts;
      });
    }
    setEditing(false);
  };

  const addCategory = () => {
    if (editList.length >= MAX_CATEGORIES) return;
    setEditList([
      ...editList,
      { id: Date.now().toString(), label: "", bg: COLOR_POOL[editList.length % COLOR_POOL.length] },
    ]);
  };

  const removeCategory = (id: string) => {
    setEditList(editList.filter((c) => c.id !== id));
  };

  const handleClick = (label: string) => {
    navigate(`/category/${encodeURIComponent(label)}`);
  };

  return (
    /* In-flow block in the left column below 1360px; on very
       wide screens (≥1360px) an absolutely-positioned floating
       block anchored to the VIEWPORT left edge: left
       calc(580px - 50vw) puts its left edge 28px from the
       screen edge at any width, top 0 aligns it with the top
       of the Reminders card. No translate is used (a transform
       would break the fixed edit modal below). */
    <div className="px-1 py-2 min-[1360px]:absolute min-[1360px]:left-[calc(580px-50vw)] min-[1360px]:top-0 min-[1360px]:w-[88px] min-[1360px]:px-0 min-[1360px]:py-0">
      {/* Tiny plain mono label — no card, no border. */}
      <div className="flex flex-wrap items-baseline gap-x-1 mb-2">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.25em] text-muted">
          {STRINGS[lang].categories}
        </h3>
        <span className="cursor-blink font-mono text-[10px] text-muted" aria-hidden>
          _
        </span>
      </div>

      <div className="flex flex-col">
        {categories.map((cat, i) => {
          const n = counts[cat.label.toLowerCase()] ?? 0;
          const s = scatter[Math.min(i, scatter.length - 1)];
          return (
            <button
              key={cat.id}
              onClick={() => handleClick(cat.label)}
              className="font-mono uppercase block text-left whitespace-nowrap text-ink hover:text-accent-dark hover:underline underline-offset-4 decoration-2 transition-colors"
              style={{
                transform: `rotate(${s.rotate})`,
                marginLeft: s.marginLeft,
                marginTop: s.marginTop,
                fontSize: s.size,
              }}
            >
              {categoryGutterLabelLang(cat, lang)}
              <sup className="font-mono font-normal text-[10px] text-muted ml-1.5">
                {n}
              </sup>
            </button>
          );
        })}
      </div>

      <button
        onClick={openEdit}
        className="mt-3 ml-1 font-mono text-[11px] uppercase tracking-[0.2em] text-muted hover:text-ink"
      >
        {STRINGS[lang].editGutter}
      </button>

      {editing && (
        <div className="fixed inset-0 bg-black/30 flex items-end sm:items-center justify-center z-50 p-4">
          <div className="bg-white/90 backdrop-blur-xl rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 w-full max-w-xs shadow-card">
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink mb-4">
              {STRINGS[lang].editCategories}
            </p>
            <div className="space-y-2 mb-4">
              {editList.map((cat, i) => (
                <div key={cat.id} className="flex items-center gap-2">
                  <div className="w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: cat.bg }} />
                  <input
                    value={cat.label}
                    onChange={(e) => {
                      const next = [...editList];
                      next[i].label = e.target.value;
                      setEditList(next);
                    }}
                    className="flex-1 min-w-0 bg-white/70 rounded-full px-3 py-2 text-sm outline-none"
                    placeholder={STRINGS[lang].namePlaceholder}
                  />
                  {/* 自定义分类才有英文名：内置大类的 label
                      本身就是英文名，不用再填。填了就在表单
                      小圆片、左边栏、分类页顶上和内置的一样
                      显示（中文 + 小英文）；不填就只显示名字。 */}
                  {!isBuiltInLabel(cat.label) && (
                    <input
                      value={cat.en ?? ""}
                      onChange={(e) => {
                        const next = [...editList];
                        next[i].en = e.target.value;
                        setEditList(next);
                      }}
                      className="w-[104px] shrink-0 bg-white/70 rounded-full px-3 py-2 text-sm outline-none"
                      placeholder={STRINGS[lang].englishPlaceholder}
                    />
                  )}
                  <button onClick={() => removeCategory(cat.id)} className="text-muted text-base min-w-[36px] min-h-[36px] flex items-center justify-center shrink-0">×</button>
                </div>
              ))}
            </div>
            {editList.length < MAX_CATEGORIES ? (
              <button onClick={addCategory} className="font-mono text-[11px] uppercase tracking-wider text-muted mb-4 min-h-[36px] px-1">{STRINGS[lang].addCategory}</button>
            ) : (
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted mb-4">{STRINGS[lang].maxCategories}</p>
            )}
            {/* Delete note: a removed category that still has
                events doesn't lose them — saving moves them to
                其他 (the move happens on Save, i.e. confirm). */}
            {(() => {
              const removed = categories.filter(
                (c) =>
                  !editList.some((e) => e.id === c.id) &&
                  c.label.toLowerCase() !== "other" &&
                  (counts[c.label.toLowerCase()] ?? 0) > 0
              );
              if (removed.length === 0) return null;
              return (
                <p className="font-mono text-[11px] text-muted mb-4 leading-relaxed">
                  {removed
                    .map((c) =>
                      lang === "zh"
                        ? `「${c.label}」有 ${counts[c.label.toLowerCase()]} ${STRINGS[lang].deleteNoteSuffix}`
                        : `“${c.label}” has ${counts[c.label.toLowerCase()]} ${STRINGS[lang].deleteNoteSuffix}`
                    )
                    .join(lang === "zh" ? "；" : "; ")}
                </p>
              );
            })()}
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(false)} className="font-mono text-xs uppercase tracking-wider text-muted px-3 py-2 min-h-[40px]">{STRINGS[lang].cancel}</button>
              <button onClick={saveEdit} className="btn-primary">{STRINGS[lang].save}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
