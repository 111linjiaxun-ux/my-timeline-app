import { HashRouter, Navigate, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import CategoryPage from "./pages/CategoryPage";
import VenuesHubPage from "./pages/VenuesHubPage";
import VenueCollectionPage from "./pages/VenueCollectionPage";

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<Home />} />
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
