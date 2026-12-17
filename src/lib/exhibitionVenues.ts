/**
 * exhibitionVenues.ts — compatibility shim. The
 * exhibition-venue seed list grew into the fifth
 * 场馆册 book's catalogue (exhibitionCatalogue.ts);
 * the seed entries live there now with their ids
 * and names unchanged. This module re-exports the
 * catalogue under the old names so any older import
 * keeps working.
 */

export {
  EXHIBITION_CATALOGUE as EXHIBITION_VENUES,
  EXHIBITION_TYPE_PRESETS,
  type ExhibitionVenue,
} from "./exhibitionCatalogue";
