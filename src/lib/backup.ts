import { getLang, STRINGS } from "./i18n";

/**
 * backup.ts — 导出 / 导入备份 (export / import).
 *
 * Why this exists: every visitor's data lives ONLY in their own
 * browser's localStorage (see MEMORY: opening the page to other
 * users still gives each visitor separate data; multi-user
 * accounts + cloud sync would need a backend and are a separate,
 * larger step). So a cleared browser, a new computer, or a
 * different browser = all activities, categories, reminders and
 * notes gone. This file is the small fix for that: two header
 * buttons that dump everything into one JSON file, and read it
 * back later.
 *
 * Keys covered — every localStorage key the app owns:
 *   events, categories, notes, reminders,
 *   cityLibrary, venueLibrary, tagLibrary, lang,
 *   and the 场馆册 stores: cinemaTags,
 *   cinemaCatalogueUser, stageTags,
 *   stageCatalogueUser, liveTags, liveCatalogueUser,
 *   sportsTags, sportsCatalogueUser, exhibitionTags,
 *   exhibitionCatalogueUser
 * Deliberately NOT covered:
 *   editEventId — a transient "open this event to edit" flag,
 *     meaningless in a backup.
 *   events-v3-backup — the migration safety copy loadEvents()
 *     already keeps; exporting it would just duplicate events.
 *
 * Import writes the keys, then reloads the page: every
 * component (Calendar, Notes, Reminders, EventFolders) re-reads
 * from localStorage on mount, so a reload is the one reliable
 * way to make the imported data show up everywhere — no
 * per-component refresh wiring needed. Import asks for
 * confirmation first, because it REPLACES the current data.
 */

export const BACKUP_APP = "event-calendar";
export const BACKUP_VERSION = 1;

/** Every localStorage key this app owns and backs up. */
export const BACKUP_KEYS = [
  "events",
  "categories",
  "notes",
  "reminders",
  "cityLibrary",
  "venueLibrary",
  "tagLibrary",
  "lang",
  "cinemaTags",
  "cinemaCatalogueUser",
  "stageTags",
  "stageCatalogueUser",
  "liveTags",
  "liveCatalogueUser",
  "sportsTags",
  "sportsCatalogueUser",
  "exhibitionTags",
  "exhibitionCatalogueUser",
  "tmdbApiKey",
] as const;

export interface BackupFile {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  data: Record<string, unknown>;
}

/** Read the current data for one key: parsed JSON, or null
 *  when the key is empty / unreadable (null = "nothing saved",
 *  and import then clears that key, which is a faithful restore). */
function readKey(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 导出备份：把全部数据打成一个 JSON 文件下载。
 *  File name uses the LOCAL date, e.g.
 *  event-calendar-backup-2026-12-03.json */
export function exportBackup(): string {
  const data: Record<string, unknown> = {};
  for (const key of BACKUP_KEYS) data[key] = readKey(key);
  const file: BackupFile = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
  const filename = `event-calendar-backup-${stamp}.json`;
  const blob = new Blob([JSON.stringify(file, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return filename;
}

/** Check a parsed file really is one of our backups, before
 *  anything is overwritten. Throws a readable error (in the
 *  current UI language) when it is not. */
export function parseBackupFile(text: string): BackupFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(STRINGS[getLang()].notJson);
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error(STRINGS[getLang()].notBackup);
  }
  const rec = parsed as Partial<BackupFile>;
  if (rec.app !== BACKUP_APP || rec.version !== BACKUP_VERSION) {
    throw new Error(STRINGS[getLang()].wrongVersion);
  }
  if (!rec.data || typeof rec.data !== "object" || Array.isArray(rec.data)) {
    throw new Error(STRINGS[getLang()].noData);
  }
  return rec as BackupFile;
}

/** 导入备份：用文件里的数据替换当前全部数据，然后刷新页面
 *  让所有组件重新读取。只写备份文件里有的 key——文件里
 *  没有的 key 保持原样；值为 null 的 key 会被清空（导出时
 *  它本来就是空的）。调用前请先 confirm：这是覆盖操作。 */
export function applyBackup(file: BackupFile): void {
  for (const key of BACKUP_KEYS) {
    if (!(key in file.data)) continue;
    const value = file.data[key];
    try {
      if (value === null || value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // One key failing must not stop the rest.
    }
  }
  window.location.reload();
}

/** Read a .json file the user picked and import it. Returns a
 *  promise that resolves once the page is about to reload, or
 *  rejects with a readable error (bad file / wrong app). The
 *  caller shows the error; success needs no message — the page
 *  reloads with the imported data. */
export function importBackupFile(file: File): Promise<void> {
  return file.text().then((text) => {
    const backup = parseBackupFile(text);
    const ok = window.confirm(STRINGS[getLang()].importConfirm);
    if (!ok) return;
    applyBackup(backup);
  });
}
