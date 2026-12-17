import VenueCollectionPage from "./VenueCollectionPage";

/* AchievementsPage — the former single 活动场馆收集册
   page. The collection now lives at /venues/cinema
   （电影场馆册， one of the three 场馆册 collections);
   App redirects /achievements there. This stub keeps
   the old import path working and renders the cinema
   collection. */

export default function AchievementsPage() {
  return <VenueCollectionPage kind="cinema" />;
}
