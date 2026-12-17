import { useEffect, useState } from "react";
import { STRINGS } from "../lib/i18n";

/* Notes — the left column's note list.
   Add a note, see all of them, delete any one. Persisted in
   localStorage under the new key "notes" (existing keys events /
   cityLibrary / venueLibrary / tagLibrary / lang / reminders are
   untouched). */

interface NoteItem {
  id: string;
  text: string;
  createdAt: number;
}

const STORAGE_KEY = "notes";

function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/* One example note, only when the key has never been stored — an
   empty stored list stays empty (the user cleared it on purpose). */
function seedNotes(): NoteItem[] {
  return [
    {
      id: "seed-note",
      text: "电影节一般提前一个月出排片，看到想看的场次先记下来，再去看机票和住宿。",
      createdAt: Date.now(),
    },
  ];
}

function loadNotes(): NoteItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return seedNotes();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NoteItem[]) : seedNotes();
  } catch {
    return seedNotes();
  }
}

function fmtDate(ts: number, lang: "en" | "zh"): string {
  const d = new Date(ts);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  if (lang === "zh") return `${m}月${day}日`;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${day}`;
}

export default function Notes({ lang = "en" }: { lang?: "en" | "zh" }) {
  const [notes, setNotes] = useState<NoteItem[]>(loadNotes);
  const [value, setValue] = useState("");

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
  }, [notes]);

  const add = () => {
    const t = value.trim();
    if (!t) return;
    setNotes((prev) => [{ id: uid(), text: t, createdAt: Date.now() }, ...prev]);
    setValue("");
  };

  const remove = (id: string) => setNotes((prev) => prev.filter((n) => n.id !== id));

  return (
    <div className="card p-5">
      <h3 className="font-mono text-[11px] leading-[16px] h-[16px] uppercase tracking-[0.25em] text-ink mb-2">
        {STRINGS[lang].notesTitle}
      </h3>

      {/* Add a note — the ADD button sits on the SAME row as the
          input (at its bottom-right end), not on a row of its own:
          the old own-line button wasted a full row of height.
          The textarea is a fixed 56px so the card height is
          constant. */}
      <div className="mb-2 flex items-end gap-2">
        <textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") add();
          }}
          placeholder={STRINGS[lang].notePh}
          className="flex-1 min-w-0 bg-white/70 rounded-md border border-ink/20 px-3 py-2 outline-none resize-none text-[15px] text-ink placeholder:text-muted focus:bg-white h-[56px]"
        />
        <button onClick={add} className="btn-code shrink-0">
          {STRINGS[lang].noteAdd}
        </button>
      </div>

      {/* The list — FIXED height: exactly 3 rows of 64px +
          2 gaps of 6px = 204px, whatever the note count. The
          4th note onward scrolls inside the list
          (overscroll-contain keeps the page still); the empty
          state occupies the same height. The card never moves.
          (Rows gave 6px each to the Reminders ticket rows:
          368 + 12 + 332 = 712 ≤ 723.) */}
      <div className="flex flex-col gap-1.5 h-[204px] overflow-y-auto overscroll-contain pr-0.5">
        {notes.length === 0 && (
          <div className="h-full flex items-center">
            <p className="text-sm text-muted">
              {STRINGS[lang].noteEmpty}
            </p>
          </div>
        )}
        {notes.map((n) => (
          /* One note row, fixed 64px: text clamped to 2 lines
             in a 34px slot (full text stored unchanged, shown
             in the title tooltip), then the date + delete row.
             5 + 34 + 2 + 16 + 5 + 2 border = 64. */
          <div key={n.id} className="h-[64px] shrink-0 overflow-hidden bg-white/70 rounded-md border border-ink/10 px-3 py-[5px] flex flex-col">
            <p title={n.text} className="h-[34px] overflow-hidden line-clamp-2 text-[14px] text-ink whitespace-pre-wrap break-words leading-[17px]">
              {n.text}
            </p>
            <div className="mt-[2px] h-[16px] flex items-center justify-between">
              <span className="font-mono text-[11px] leading-[16px] text-muted">{fmtDate(n.createdAt, lang)}</span>
              <button
                onClick={() => remove(n.id)}
                aria-label={STRINGS[lang].deleteAria}
                className="w-5 h-[16px] flex items-center justify-center text-muted hover:text-ink text-base leading-none"
              >
                ×
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
