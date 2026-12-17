import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { loadCheckins } from "../lib/checkins";
import { loadCinemaTags } from "../lib/cinemaTags";
import { loadUserCatalogue } from "../lib/cinemaCatalogue";
import {
  COLLECTION_KINDS,
  COLLECTION_META,
  buildAllCollections,
  summariseCollection,
  type CollectionKind,
} from "../lib/venueCollections";
import { loadStageUserCatalogue } from "../lib/stageCatalogue";
import { loadLiveUserCatalogue } from "../lib/liveCatalogue";
import { loadSportsUserCatalogue } from "../lib/sportsCatalogue";
import { loadExhibitionUserCatalogue } from "../lib/exhibitionCatalogue";
import { EXHIBITION_TAGS_KEY, LIVE_TAGS_KEY, SPORTS_TAGS_KEY, STAGE_TAGS_KEY, loadVenueTags } from "../lib/venueTags";
import { categoryBg, categoryGutterLabel, loadCategoryList } from "../lib/categories";
import { STRINGS, hubStats, useLang } from "../lib/i18n";
import { EntryCard, VenueDetailPanel } from "./VenueCollectionPage";
import type { CatalogueEntry } from "../lib/cinemaCatalogue";

/* VenuesHubPage — 场馆册 at /venues, the hub the
   home page's right-margin word opens. Five
   collection entries （电影场馆册 / 表演场馆册 /
   演出场馆册 / 体育场馆册 / 展览场馆册）, each showing
   已收集 X/总数 · 即将前往 N · 城市数 and entering its
   page (/venues/cinema, /venues/stage, /venues/live,
   /venues/sports, /venues/exhibition;
   the old /achievements route redirects to the
   cinema page). Below, the 其他场馆 section lists
   collected / upcoming venues routed to no page —
   Workshop domains other than 电影 / 表演 / 音乐，
   Other and custom categories — as the same cards
   the pages use, linking to their events （待填写
   cards included, so an unnamed visit is never
   lost). Counts come from the same entry builders
   the pages use, so hub and pages always agree. */

const COLLECTION_LABEL: Record<CollectionKind, { zh: string; en: string; mono: string }> = {
  cinema: { zh: "电影场馆册", en: "Cinema Venues", mono: "CINEMA" },
  stage: { zh: "表演场馆册", en: "Stage Venues", mono: "STAGE" },
  live: { zh: "演出场馆册", en: "Live Venues", mono: "LIVE" },
  sports: { zh: "体育场馆册", en: "Sports Venues", mono: "SPORTS" },
  exhibition: { zh: "展览场馆册", en: "Exhibition Venues", mono: "EXHIBITION" },
};

export default function VenuesHubPage() {
  const lang = useLang();
  const navigate = useNavigate();
  const S = STRINGS[lang];
  const categories = useMemo(loadCategoryList, []);
  const collections = useMemo(() => {
    const data = loadCheckins();
    return buildAllCollections(data, {
      cinemaTags: loadCinemaTags(),
      cinemaUser: loadUserCatalogue(),
      stageTags: loadVenueTags(STAGE_TAGS_KEY),
      stageUser: loadStageUserCatalogue(),
      liveTags: loadVenueTags(LIVE_TAGS_KEY),
      liveUser: loadLiveUserCatalogue(),
      sportsTags: loadVenueTags(SPORTS_TAGS_KEY),
      sportsUser: loadSportsUserCatalogue(),
      exhibitionTags: loadVenueTags(EXHIBITION_TAGS_KEY),
      exhibitionUser: loadExhibitionUserCatalogue(),
    });
  }, []);
  const summaries = useMemo(
    () => ({
      cinema: summariseCollection(collections.cinema),
      stage: summariseCollection(collections.stage),
      live: summariseCollection(collections.live),
      sports: summariseCollection(collections.sports),
      exhibition: summariseCollection(collections.exhibition),
    }),
    [collections]
  );

  const tagFor = (label: string): string => {
    const item = categories.find((c) => c.label.toLowerCase() === label.trim().toLowerCase());
    if (!item) return label.toUpperCase();
    return categoryGutterLabel(item);
  };
  const bgFor = (label: string): string => categoryBg(label, categories) ?? "#f5f0e8";
  const openEntry = (eventId: string) => {
    localStorage.setItem("editEventId", eventId);
    navigate("/");
  };
  const [detail, setDetail] = useState<CatalogueEntry | null>(null);

  /* 手机版（2026-12-17 用户反馈：塞太满、要上下翻、标题重复）：
     单屏不滚动，标题只留一个（汇文明朝体），说明缩成一行，
     五本册子改紧凑行；其他场馆在剩余空间内小行滚动，
     不丢入口。桌面版下方原样不变。 */
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  if (isMobile) {
    return (
      <div
        className="mobile-app flex flex-col bg-paper px-4"
        style={{
          height: "100dvh",
          paddingTop: "max(env(safe-area-inset-top), 12px)",
          paddingBottom: "max(env(safe-area-inset-bottom), 12px)",
        }}
      >
        <div className="flex shrink-0 items-center gap-2">
          <Link to="/" className="btn-code shrink-0">
            {S.back}
          </Link>
          <h1 className="font-mobile-title min-w-0 flex-1 truncate text-[28px] leading-tight text-ink">
            {S.achievementsTitle}
          </h1>
        </div>
        <p className="mt-1 shrink-0 truncate text-[12px] text-muted">
          {lang === "zh"
            ? "参加活动后，场馆自动收集到对应册中"
            : "Venues are collected after you attend"}
        </p>

        <div className="mt-4 shrink-0 overflow-hidden rounded-2xl bg-white">
          {COLLECTION_KINDS.map((kind, i) => (
            <Link
              key={kind}
              to={COLLECTION_META[kind].path}
              className={`flex items-center gap-3 px-4 py-3.5 active:bg-[#f7f7f8] ${
                i > 0 ? "border-t border-ink/5" : ""
              }`}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-[9px] uppercase tracking-[0.25em] text-muted">
                  {COLLECTION_LABEL[kind].mono}
                </span>
                <span className="font-mobile-title block truncate text-[20px] leading-snug text-ink">
                  {lang === "zh" ? COLLECTION_LABEL[kind].zh : COLLECTION_LABEL[kind].en}
                </span>
                <span className="block truncate text-[12px] text-muted">
                  {hubStats(lang, summaries[kind])}
                </span>
              </span>
              <span className="shrink-0 text-[18px] text-ink/40" aria-hidden>
                ›
              </span>
            </Link>
          ))}
        </div>

        <section className="mt-4 flex min-h-0 flex-1 flex-col">
          <h2 className="font-mobile-title shrink-0 text-[18px] text-ink">
            {S.otherVenuesTitle}
            {collections.other.length > 0 && (
              <span className="font-mobile-num ml-2 text-[16px] text-muted">
                {collections.other.length}
              </span>
            )}
          </h2>
          {collections.other.length === 0 ? (
            <p className="mt-1 shrink-0 text-[12px] text-muted">
              {lang === "zh" ? "暂无其他场馆" : "No other venues yet"}
            </p>
          ) : (
            <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
              <div className="grid grid-cols-2 gap-2 pb-1">
                {collections.other.map((e) => (
                  <EntryCard
                    key={e.id}
                    entry={e}
                    lang={lang}
                    tagFor={tagFor}
                    bgFor={bgFor}
                    onOpen={openEntry}
                    onOpenDetail={setDetail}
                  />
                ))}
              </div>
            </div>
          )}
        </section>

        {detail && (
          <VenueDetailPanel
            entry={detail}
            lang={lang}
            tagFor={tagFor}
            bgFor={bgFor}
            onOpenEvent={openEntry}
            onClose={() => setDetail(null)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper">
      <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 py-3 sm:py-4">
        <Link to="/" className="btn-code mb-3 inline-block">
          {S.back}
        </Link>

        <header className="flex flex-wrap items-end gap-x-4 gap-y-1 mb-2">
          <h1 className="font-script text-3xl sm:text-4xl leading-none text-ink">
            {S.achievementsTitle}
          </h1>
          <p className="font-mono text-xs text-muted">{S.achievementsMotif}</p>
        </header>
        <p className="font-mono text-xs leading-relaxed text-muted mb-5">{S.venuesHint}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2 sm:gap-3">
          {COLLECTION_KINDS.map((kind) => (
            <Link
              key={kind}
              to={COLLECTION_META[kind].path}
              className="hub-entry compendium-card flex flex-col text-left"
            >
              <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-muted">
                {COLLECTION_LABEL[kind].mono}
              </p>
              <p className="font-script text-2xl leading-snug text-ink mt-1">
                {lang === "zh" ? COLLECTION_LABEL[kind].zh : COLLECTION_LABEL[kind].en}
              </p>
              <div className="my-2 border-t border-dashed border-ink/20" aria-hidden />
              <p className="font-mono text-[11px] text-muted">
                {hubStats(lang, summaries[kind])}
              </p>
              <p className="mt-auto pt-2 font-mono text-[11px] uppercase tracking-wider text-ink/70">
                {S.achievementsView}
              </p>
            </Link>
          ))}
        </div>

        <section className="mt-8">
          <h2 className="flex w-full items-baseline gap-[10px] border-b border-dotted border-ink/20 px-[2px] py-[8px]">
            <span className="font-script text-xl leading-tight text-ink">
              {S.otherVenuesTitle}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              · OTHER VENUES
            </span>
          </h2>
          <p className="font-mono text-xs leading-relaxed text-muted mt-3">
            {S.otherVenuesHint}
          </p>
          {collections.other.length === 0 ? (
            <p className="font-mono text-xs leading-relaxed text-muted mt-4">
              {S.otherVenuesEmpty}
            </p>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3 pt-[10px]">
              {collections.other.map((e) => (
                <EntryCard
                  key={e.id}
                  entry={e}
                  lang={lang}
                  tagFor={tagFor}
                  bgFor={bgFor}
                  onOpen={openEntry}
                  onOpenDetail={setDetail}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {detail && (
        <VenueDetailPanel
          entry={detail}
          lang={lang}
          tagFor={tagFor}
          bgFor={bgFor}
          onOpenEvent={openEntry}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}
