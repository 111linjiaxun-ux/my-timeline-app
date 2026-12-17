/**
 * cities.ts — a small built-in city table for the Footprints
 * red-string map: an event's city is placed on the world map
 * through this table (Chinese or English name → lat/lon).
 *
 * No geocoding API, no network: a city not in the table simply
 * gets no dot. When the user goes somewhere new, add one row
 * here (zh + en + approximate lat/lon).
 */

export interface CityCoord {
  lat: number;
  lon: number;
}

interface CityEntry {
  zh: string;
  en: string;
  aliases?: string[];
  lat: number;
  lon: number;
}

const CITIES: CityEntry[] = [
  // China
  { zh: "北京", en: "Beijing", lat: 39.9, lon: 116.41 },
  { zh: "上海", en: "Shanghai", lat: 31.23, lon: 121.47 },
  { zh: "广州", en: "Guangzhou", lat: 23.13, lon: 113.26 },
  { zh: "深圳", en: "Shenzhen", lat: 22.54, lon: 114.06 },
  { zh: "成都", en: "Chengdu", lat: 30.57, lon: 104.07 },
  { zh: "重庆", en: "Chongqing", lat: 29.56, lon: 106.55 },
  { zh: "杭州", en: "Hangzhou", lat: 30.27, lon: 120.15 },
  { zh: "苏州", en: "Suzhou", lat: 31.3, lon: 120.62 },
  { zh: "南京", en: "Nanjing", lat: 32.06, lon: 118.8 },
  { zh: "武汉", en: "Wuhan", lat: 30.59, lon: 114.3 },
  { zh: "西安", en: "Xi'an", aliases: ["Xian"], lat: 34.34, lon: 108.94 },
  { zh: "天津", en: "Tianjin", lat: 39.08, lon: 117.2 },
  { zh: "青岛", en: "Qingdao", lat: 36.07, lon: 120.38 },
  { zh: "厦门", en: "Xiamen", lat: 24.48, lon: 118.09 },
  { zh: "长沙", en: "Changsha", lat: 28.23, lon: 112.94 },
  { zh: "昆明", en: "Kunming", lat: 25.04, lon: 102.71 },
  { zh: "哈尔滨", en: "Harbin", lat: 45.75, lon: 126.63 },
  { zh: "沈阳", en: "Shenyang", lat: 41.8, lon: 123.43 },
  { zh: "大连", en: "Dalian", lat: 38.91, lon: 121.61 },
  { zh: "济南", en: "Jinan", lat: 36.65, lon: 117.0 },
  { zh: "郑州", en: "Zhengzhou", lat: 34.75, lon: 113.62 },
  { zh: "福州", en: "Fuzhou", lat: 26.08, lon: 119.3 },
  { zh: "贵阳", en: "Guiyang", lat: 26.65, lon: 106.63 },
  { zh: "南宁", en: "Nanning", lat: 22.84, lon: 108.33 },
  { zh: "海口", en: "Haikou", lat: 20.04, lon: 110.35 },
  { zh: "兰州", en: "Lanzhou", lat: 36.06, lon: 103.82 },
  { zh: "乌鲁木齐", en: "Ürümqi", aliases: ["Urumqi"], lat: 43.82, lon: 87.62 },
  { zh: "拉萨", en: "Lhasa", lat: 29.65, lon: 91.1 },
  { zh: "香港", en: "Hong Kong", lat: 22.32, lon: 114.17 },
  { zh: "澳门", en: "Macau", aliases: ["Macao"], lat: 22.2, lon: 113.55 },
  { zh: "台北", en: "Taipei", lat: 25.03, lon: 121.57 },
  { zh: "台中", en: "Taichung", lat: 24.14, lon: 120.68 },
  { zh: "高雄", en: "Kaohsiung", lat: 22.63, lon: 120.31 },
  // East / Southeast Asia
  { zh: "东京", en: "Tokyo", lat: 35.68, lon: 139.69 },
  { zh: "大阪", en: "Osaka", lat: 34.69, lon: 135.5 },
  { zh: "京都", en: "Kyoto", lat: 35.01, lon: 135.77 },
  { zh: "首尔", en: "Seoul", lat: 37.57, lon: 126.98 },
  { zh: "釜山", en: "Busan", lat: 35.18, lon: 129.08 },
  { zh: "新加坡", en: "Singapore", lat: 1.35, lon: 103.82 },
  { zh: "曼谷", en: "Bangkok", lat: 13.76, lon: 100.5 },
  { zh: "吉隆坡", en: "Kuala Lumpur", lat: 3.14, lon: 101.69 },
  { zh: "雅加达", en: "Jakarta", lat: -6.21, lon: 106.85 },
  { zh: "胡志明市", en: "Ho Chi Minh City", aliases: ["Saigon"], lat: 10.82, lon: 106.63 },
  { zh: "河内", en: "Hanoi", lat: 21.03, lon: 105.85 },
  // Europe
  { zh: "巴黎", en: "Paris", lat: 48.85, lon: 2.35 },
  { zh: "伦敦", en: "London", lat: 51.51, lon: -0.13 },
  { zh: "柏林", en: "Berlin", lat: 52.52, lon: 13.41 },
  { zh: "马德里", en: "Madrid", lat: 40.42, lon: -3.7 },
  { zh: "罗马", en: "Rome", lat: 41.9, lon: 12.5 },
  { zh: "维也纳", en: "Vienna", lat: 48.21, lon: 16.37 },
  { zh: "阿姆斯特丹", en: "Amsterdam", lat: 52.37, lon: 4.9 },
  { zh: "苏黎世", en: "Zurich", lat: 47.38, lon: 8.54 },
  { zh: "莫斯科", en: "Moscow", lat: 55.76, lon: 37.62 },
  // Middle East / Americas / Oceania
  { zh: "迪拜", en: "Dubai", lat: 25.2, lon: 55.27 },
  { zh: "多伦多", en: "Toronto", lat: 43.65, lon: -79.38 },
  { zh: "纽约", en: "New York", lat: 40.71, lon: -74.01 },
  { zh: "洛杉矶", en: "Los Angeles", lat: 34.05, lon: -118.24 },
  { zh: "旧金山", en: "San Francisco", lat: 37.77, lon: -122.42 },
  { zh: "芝加哥", en: "Chicago", lat: 41.88, lon: -87.63 },
  { zh: "悉尼", en: "Sydney", lat: -33.87, lon: 151.21 },
  { zh: "墨尔本", en: "Melbourne", lat: -37.81, lon: 144.96 },
  { zh: "奥克兰", en: "Auckland", lat: -36.85, lon: 174.76 },
];

/** Normalize for matching: trim, lowercase, drop apostrophes
 *  and spaces — so "Xi'an", "Xian" and "西安" all hit 西安,
 *  and "New York" hits 纽约. */
const norm = (s: string): string =>
  s.trim().toLowerCase().replace(/['’\s]/g, "");

const LOOKUP = new Map<string, CityCoord>();
for (const c of CITIES) {
  const coord: CityCoord = { lat: c.lat, lon: c.lon };
  LOOKUP.set(norm(c.zh), coord);
  LOOKUP.set(norm(c.en), coord);
  for (const a of c.aliases ?? []) LOOKUP.set(norm(a), coord);
}

/** City name (Chinese or English) → coordinates, or null when
 *  the city is not in the table (then it gets no dot). */
export function lookupCity(name: string | undefined | null): CityCoord | null {
  if (!name || !name.trim()) return null;
  return LOOKUP.get(norm(name)) ?? null;
}
