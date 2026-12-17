import { useEffect, useState } from "react";
import { HashRouter, Navigate, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import MobileApp from "./pages/MobileApp";
import CategoryPage from "./pages/CategoryPage";
import VenuesHubPage from "./pages/VenuesHubPage";
import VenueCollectionPage from "./pages/VenueCollectionPage";

/* 手机宽度（<768px）用 App 外壳（MobileApp：一屏一页 +
   侧边栏切换），桌面保持原 Home 不变。监听宽度变化，
   横竖屏 / 窗口缩放时自动切换。 */
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia("(max-width: 767px)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isMobile;
}

export default function App() {
  const isMobile = useIsMobile();
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={isMobile ? <MobileApp /> : <Home />} />
        <Route path="/category/:name" element={<CategoryPage />} />
        <Route path="/venues" element={<VenuesHubPage />} />
        <Route path="/venues/cinema" element={<VenueCollectionPage key="cinema" kind="cinema" />} />
        <Route path="/venues/stage" element={<VenueCollectionPage key="stage" kind="stage" />} />
        <Route path="/venues/live" element={<VenueCollectionPage key="live" kind="live" />} />
        <Route path="/venues/sports" element={<VenueCollectionPage key="sports" kind="sports" />} />
        <Route path="/venues/exhibition" element={<VenueCollectionPage key="exhibition" kind="exhibition" />} />
        <Route path="/achievements" element={<Navigate to="/venues/cinema" replace />} />
      </Routes>
    </HashRouter>
  );
}
