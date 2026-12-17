/**
 * cinemaCatalogue.ts — the built-in cinema catalogue
 * behind the 活动场馆收集册 (Venue Collection)
 * compendium, plus the matching that turns attended
 * visits into collected entries.
 *
 * The compendium is a collection catalogue （图鉴）:
 * CATALOGUE lists collectible cinemas (format venues,
 * film archives, famous independents, flagship chain
 * halls). China is the focus: the mainland + Hong Kong
 * + Taiwan entries were rebuilt from sourced research
 * (2026-12-09 — premium-format hall lists, per-city
 * tables, SIFF/BJIFF venues), with format tags honouring
 * the sources' uncertainties (true 1.43:1 IMAX GT core
 * only; Dolby Cinema / CGS lists are sourced samples).
 * UK and world entries follow.
 * When an attended visit's cinema matches a catalogue
 * entry, that entry lights up as COLLECTED; entries
 * never visited stay greyed. Attended cinemas with no
 * catalogue match still appear as collected
 * "discovered" entries, and the user can add their own
 * cinemas (stored under `cinemaCatalogueUser`), so
 * nothing attended is ever lost.
 *
 * The catalogue is a curated starting set: specs are
 * tagged conservatively (only where well-known), and
 * every entry's tags can be corrected in the page's
 * tag editor (cinemaTags overrides win over catalogue
 * data). Matching is name-based (exact / core /
 * containment over the name + aliases) with city
 * agreement as a scoring factor — a name hit is always
 * required, city alone never matches.
 */

import type {
  CheckinData,
  CheckinDate,
  CollectionRoute,
  UpcomingGroup,
  VenueGroup,
  VenueVisit,
} from "./checkins";
import { mergeVisitsAsc, mergeVisitsDesc } from "./checkins";
import {
  SPEC_PRESETS,
  TYPE_PRESETS,
  applyTagOverride,
  cinemaKey,
  inferCountry,
  inferSpecs,
  inferTags,
  type CinemaTagOverride,
} from "./cinemaTags";

export interface CatalogueCinema {
  id: string;
  name: string;
  city: string;
  /** Chinese canonical country name ("中国", "英国", …). */
  country: string;
  /** Format presets (SPEC_PRESETS strings); [] when
   *  no notable format is asserted. */
  specs: string[];
  /** Canonical type key (TYPE_PRESETS). */
  type: string;
  /** Alternative names for matching: Chinese + English
   *  variants, abbreviations, common short forms. */
  aliases: string[];
}

export type EntrySource = "catalogue" | "user" | "discovered" | "needs";

/** One compendium entry: a catalogue cinema (collected
 *  or not), a user-added cinema, a discovered attended
 *  place, or a 待填写 visit awaiting its cinema name.
 *  The same entry shape serves all four venue
 *  collections （电影 / 表演 / 演出） and the hub's
 *  其他场馆 list: `collection` says which page the
 *  entry belongs to, and an entry can be collected,
 *  upcoming, both, or neither. */
export interface CatalogueEntry {
  /** Catalogue id, or `discovered:<key>` / `needs:<key>`. */
  id: string;
  source: EntrySource;
  /** The venue collection this entry belongs to. */
  collection: CollectionRoute;
  /** Display name (catalogue name / venue name / event
   *  title for a needs entry). */
  name: string;
  city: string;
  /** Effective tags (override ?? catalogue / inference). */
  country: string;
  specs: string[];
  type?: string;
  /** Seats (stage / live / sports collections);
   *  exhibition area in ㎡ for the exhibition
   *  collection. Null or undefined when unsourced. */
  capacity?: number | null;
  /** Alternative names (catalogue aliases) — the
   *  page search matches them too. */
  aliases: string[];
  collected: boolean;
  /** A future visit is coming up at this venue. */
  upcoming: boolean;
  /** First upcoming day (today while ongoing). */
  upcomingDate?: CheckinDate;
  /** The upcoming occurrence's real start day. */
  upcomingStartDate?: CheckinDate;
  /** The upcoming occurrence covers today （进行中）. */
  upcomingOngoing?: boolean;
  /** The upcoming event — upcoming cards open it. */
  upcomingEventId?: string;
  /** The upcoming event's title, shown on the card. */
  upcomingTitle?: string;
  isCinema: boolean;
  needsVenue: boolean;
  /** Attended visits (0 while uncollected). */
  count: number;
  /** Every attended visit, newest first — the venue
   *  detail panel's 到访记录 list. */
  visits: VenueVisit[];
  /** Every upcoming visit, soonest first. */
  upcomingVisits: VenueVisit[];
  latestDate?: CheckinDate;
  /** Most recent event — collected cards open it. */
  latestEventId?: string;
  /** Big-category label of the most recent visit
   *  (or of the upcoming visit when uncollected). */
  category?: string;
  /** Key the tag editor saves overrides under. */
  tagKey: string;
  /** Matched venue-group key (override fallback for
   *  overrides saved before the catalogue existed). */
  groupKey?: string;
  /** Slight card tilt, alternating like the sticky notes. */
  tilt: number;
}

export interface EntrySection {
  /** Canonical city / spec preset / "__noSpec" /
   *  "__otherVenues" / "__needs" / type key /
   *  "__untagged" / "__venues". */
  id: string;
  entries: CatalogueEntry[];
}

export interface CountryGroup {
  country: string;
  /** Collected cinemas in this country. */
  collectedCinemas: number;
  /** All cinemas in this country (catalogue + discovered). */
  totalCinemas: number;
  subgroups: EntrySection[];
}

export interface CatalogueSummary {
  /** Collected cinemas (catalogue + user + discovered). */
  collectedCinemas: number;
  /** Catalogue + user cinemas (the 图鉴总数）. */
  totalCinemas: number;
  /** Cities with at least one collected cinema. */
  cities: number;
  /** Countries with at least one collected cinema. */
  countries: number;
  /** Distinct formats among collected cinemas. */
  specs: number;
}

/* ── City canonicalisation ───────────────────────────
   Catalogue cities use Chinese names for China and
   English names elsewhere; users type either form.
   canonicalCity folds both to one form so matching
   and grouping agree （上海 = Shanghai, 伦敦 = London). */

const CITY_ALIASES: Record<string, string> = {
  shanghai: "上海", 上海: "上海",
  beijing: "北京", 北京: "北京",
  guangzhou: "广州", canton: "广州", 广州: "广州",
  shenzhen: "深圳", 深圳: "深圳",
  chengdu: "成都", 成都: "成都",
  hangzhou: "杭州", 杭州: "杭州",
  nanjing: "南京", 南京: "南京",
  wuhan: "武汉", 武汉: "武汉",
  "xi'an": "西安", xian: "西安", 西安: "西安",
  chongqing: "重庆", 重庆: "重庆",
  tianjin: "天津", 天津: "天津",
  suzhou: "苏州", 苏州: "苏州",
  changsha: "长沙", 长沙: "长沙",
  qingdao: "青岛", 青岛: "青岛",
  xiamen: "厦门", 厦门: "厦门",
  kunming: "昆明", 昆明: "昆明",
  zhengzhou: "郑州", 郑州: "郑州",
  shenyang: "沈阳", 沈阳: "沈阳",
  dalian: "大连", 大连: "大连",
  harbin: "哈尔滨", 哈尔滨: "哈尔滨",
  fuzhou: "福州", 福州: "福州",
  jinan: "济南", 济南: "济南",
  hefei: "合肥", 合肥: "合肥",
  guiyang: "贵阳", 贵阳: "贵阳",
  "hong kong": "香港", hongkong: "香港", 香港: "香港",
  taipei: "台北", 台北: "台北",
  kaohsiung: "高雄", 高雄: "高雄",
  macau: "澳门", macao: "澳门", 澳门: "澳门",
  wuxi: "无锡", 无锡: "无锡",
  ningbo: "宁波", 宁波: "宁波",
  dongguan: "东莞", 东莞: "东莞",
  foshan: "佛山", 佛山: "佛山",
  zhuhai: "珠海", 珠海: "珠海",
  nanning: "南宁", 南宁: "南宁",
  haikou: "海口", 海口: "海口",
  lanzhou: "兰州", 兰州: "兰州",
  taiyuan: "太原", 太原: "太原",
  shijiazhuang: "石家庄", 石家庄: "石家庄",
  changchun: "长春", 长春: "长春",
  nanchang: "南昌", 南昌: "南昌",
  urumqi: "乌鲁木齐", 乌鲁木齐: "乌鲁木齐",
  hohhot: "呼和浩特", 呼和浩特: "呼和浩特",
  yinchuan: "银川", 银川: "银川",
  xining: "西宁", 西宁: "西宁",
  lhasa: "拉萨", 拉萨: "拉萨",
  kunshan: "昆山", 昆山: "昆山",
  zhongshan: "中山", 中山: "中山",
  jiaxing: "嘉兴", 嘉兴: "嘉兴",
  jiande: "建德", 建德: "建德",
  jiangyou: "江油", 江油: "江油",
  yibin: "宜宾", 宜宾: "宜宾",
  xuzhou: "徐州", 徐州: "徐州",
  qinhuangdao: "秦皇岛", 秦皇岛: "秦皇岛",
  langfang: "廊坊", 廊坊: "廊坊",
  jiujiang: "九江", 九江: "九江",
  yongzhou: "永州", 永州: "永州",
  yiyang: "益阳", 益阳: "益阳",
  quanzhou: "泉州", 泉州: "泉州",
  lingshui: "陵水", 陵水: "陵水",
  tangshan: "唐山", 唐山: "唐山",
  shantou: "汕头", 汕头: "汕头",
  sanya: "三亚", 三亚: "三亚",
  "new taipei": "新北", 新北: "新北",
  taichung: "台中", 台中: "台中",
  tainan: "台南", 台南: "台南",
  taoyuan: "桃园", 桃园: "桃园",
  hsinchu: "新竹", 新竹: "新竹",
  chiayi: "嘉义", 嘉义: "嘉义",
  hualien: "花莲", 花莲: "花莲",
  london: "London", 伦敦: "London",
  manchester: "Manchester", 曼彻斯特: "Manchester",
  edinburgh: "Edinburgh", 爱丁堡: "Edinburgh",
  glasgow: "Glasgow", 格拉斯哥: "Glasgow",
  bristol: "Bristol", 布里斯托: "Bristol",
  oxford: "Oxford", 牛津: "Oxford",
  cambridge: "Cambridge", 剑桥: "Cambridge",
  leeds: "Leeds", 利兹: "Leeds",
  birmingham: "Birmingham", 伯明翰: "Birmingham",
  liverpool: "Liverpool", 利物浦: "Liverpool",
  cardiff: "Cardiff", 加的夫: "Cardiff",
  sheffield: "Sheffield", 谢菲尔德: "Sheffield",
  newcastle: "Newcastle", 纽卡斯尔: "Newcastle",
  belfast: "Belfast", 贝尔法斯特: "Belfast",
  nottingham: "Nottingham", 诺丁汉: "Nottingham",
  brighton: "Brighton", 布莱顿: "Brighton",
  "newcastle upon tyne": "Newcastle", croydon: "London", bromley: "London",
  "kingston upon thames": "London", uxbridge: "London",
  aberdeen: "Aberdeen", 阿伯丁: "Aberdeen",
  dundee: "Dundee", 邓迪: "Dundee",
  inverness: "Inverness", 因弗内斯: "Inverness",
  stirling: "Stirling", 斯特灵: "Stirling",
  york: "York", 约克: "York",
  bath: "Bath", 巴斯: "Bath",
  plymouth: "Plymouth", 普利茅斯: "Plymouth",
  swansea: "Swansea", 斯旺西: "Swansea",
  coventry: "Coventry", 考文垂: "Coventry",
  hull: "Hull", 赫尔: "Hull",
  derby: "Derby", 德比: "Derby",
  lincoln: "Lincoln", 林肯: "Lincoln",
  chester: "Chester", 切斯特: "Chester",
  southampton: "Southampton", 南安普顿: "Southampton",
  portsmouth: "Portsmouth", 朴次茅斯: "Portsmouth",
  reading: "Reading", 雷丁: "Reading",
  bournemouth: "Bournemouth", 伯恩茅斯: "Bournemouth",
  watford: "Watford", 沃特福德: "Watford",
  peterborough: "Peterborough", 彼得伯勒: "Peterborough",
  northampton: "Northampton", 北安普顿: "Northampton",
  swindon: "Swindon", 斯温登: "Swindon",
  worcester: "Worcester", 伍斯特: "Worcester",
  cheltenham: "Cheltenham", 切尔滕纳姆: "Cheltenham",
  "milton keynes": "Milton Keynes", 米尔顿凯恩斯: "Milton Keynes",
  gateshead: "Gateshead", 盖茨黑德: "Gateshead",
  leicester: "Leicester", 莱斯特: "Leicester",
  canterbury: "Canterbury", 坎特伯雷: "Canterbury",
  norwich: "Norwich", 诺里奇: "Norwich",
  exeter: "Exeter", 埃克塞特: "Exeter",
  tokyo: "Tokyo", 东京: "Tokyo",
  seoul: "Seoul", 首尔: "Seoul",
  paris: "Paris", 巴黎: "Paris",
  berlin: "Berlin", 柏林: "Berlin",
  "new york": "New York", 纽约: "New York",
  "los angeles": "Los Angeles", 洛杉矶: "Los Angeles",
  "san francisco": "San Francisco", 旧金山: "San Francisco",
  seattle: "Seattle", 西雅图: "Seattle",
  austin: "Austin", 奥斯汀: "Austin",
  indianapolis: "Indianapolis", 印第安纳波利斯: "Indianapolis",
  boston: "Boston", 波士顿: "Boston",
  singapore: "Singapore", 新加坡: "Singapore",
  toronto: "Toronto", 多伦多: "Toronto",
  montreal: "Montreal", 蒙特利尔: "Montreal",
  victoria: "Victoria", 维多利亚: "Victoria",
  sydney: "Sydney", 悉尼: "Sydney",
  melbourne: "Melbourne", 墨尔本: "Melbourne",
  amsterdam: "Amsterdam", 阿姆斯特丹: "Amsterdam",
  lisbon: "Lisbon", 里斯本: "Lisbon",
  madrid: "Madrid", 马德里: "Madrid",
  bologna: "Bologna", 博洛尼亚: "Bologna",
  milan: "Milan", 米兰: "Milan",
  // World cities of the stage / live catalogues
  // (stageCatalogue.ts / liveCatalogue.ts store the
  // English canonical form, like the cinemas above).
  copenhagen: "Copenhagen", 哥本哈根: "Copenhagen",
  "saint petersburg": "Saint Petersburg", "st petersburg": "Saint Petersburg", 圣彼得堡: "Saint Petersburg",
  moscow: "Moscow", 莫斯科: "Moscow",
  reykjavik: "Reykjavik", 雷克雅未克: "Reykjavik",
  vancouver: "Vancouver", 温哥华: "Vancouver",
  budapest: "Budapest", 布达佩斯: "Budapest",
  "cape town": "Cape Town", 开普敦: "Cape Town",
  johannesburg: "Johannesburg", 约翰内斯堡: "Johannesburg",
  mumbai: "Mumbai", 孟买: "Mumbai",
  "new delhi": "New Delhi", 新德里: "New Delhi",
  jakarta: "Jakarta", 雅加达: "Jakarta",
  "mexico city": "Mexico City", 墨西哥城: "Mexico City",
  vienna: "Vienna", 维也纳: "Vienna",
  "são paulo": "São Paulo", "sao paulo": "São Paulo", 圣保罗: "São Paulo",
  munich: "Munich", 慕尼黑: "Munich",
  hamburg: "Hamburg", 汉堡: "Hamburg",
  cologne: "Cologne", 科隆: "Cologne",
  rome: "Rome", 罗马: "Rome",
  oslo: "Oslo", 奥斯陆: "Oslo",
  prague: "Prague", 布拉格: "Prague",
  auckland: "Auckland", 奥克兰: "Auckland",
  kyoto: "Kyoto", 京都: "Kyoto",
  chiba: "Chiba", 千叶: "Chiba",
  nagoya: "Nagoya", 名古屋: "Nagoya",
  saitama: "Saitama", 埼玉: "Saitama",
  osaka: "Osaka", 大阪: "Osaka",
  sapporo: "Sapporo", 札幌: "Sapporo",
  yokohama: "Yokohama", 横滨: "Yokohama",
  fukuoka: "Fukuoka", 福冈: "Fukuoka",
  brussels: "Brussels", 布鲁塞尔: "Brussels",
  riyadh: "Riyadh", 利雅得: "Riyadh",
  warsaw: "Warsaw", 华沙: "Warsaw",
  bangkok: "Bangkok", 曼谷: "Bangkok",
  brisbane: "Brisbane", 布里斯班: "Brisbane",
  perth: "Perth", 珀斯: "Perth",
  dublin: "Dublin", 都柏林: "Dublin",
  stockholm: "Stockholm", 斯德哥尔摩: "Stockholm",
  zurich: "Zurich", 苏黎世: "Zurich",
  "las vegas": "Las Vegas", 拉斯维加斯: "Las Vegas",
  chicago: "Chicago", 芝加哥: "Chicago",
  helsinki: "Helsinki", 赫尔辛基: "Helsinki",
  卡迪夫: "Cardiff",
  manila: "Manila", 马尼拉: "Manila",
  barcelona: "Barcelona", 巴塞罗那: "Barcelona",
  "buenos aires": "Buenos Aires", 布宜诺斯艾利斯: "Buenos Aires",
  dubai: "Dubai", 迪拜: "Dubai",
  busan: "Busan", 釜山: "Busan",
  "kuala lumpur": "Kuala Lumpur", 吉隆坡: "Kuala Lumpur",
  // Sports catalogue world cities (sportsCatalogue.ts
  // stores the English canonical form).
  "rio de janeiro": "Rio de Janeiro", 里约热内卢: "Rio de Janeiro",
  dortmund: "Dortmund", 多特蒙德: "Dortmund",
  "saint-denis": "Saint-Denis", 圣但尼: "Saint-Denis",
  kolkata: "Kolkata", 加尔各答: "Kolkata",
  ahmedabad: "Ahmedabad", 艾哈迈达巴德: "Ahmedabad",
  "ann arbor": "Ann Arbor", 安娜堡: "Ann Arbor",
  "east rutherford": "East Rutherford", 东卢瑟福: "East Rutherford",
  inglewood: "Inglewood", 英格尔伍德: "Inglewood",
  arlington: "Arlington", 阿灵顿: "Arlington",
  "miami gardens": "Miami Gardens", 迈阿密花园: "Miami Gardens",
  miami: "Miami", 迈阿密: "Miami",
  bocaue: "Bocaue", 博考厄: "Bocaue",
  silverstone: "Silverstone", 银石: "Silverstone",
  suzuka: "Suzuka", 铃鹿: "Suzuka",
  stavelot: "Stavelot", 斯塔沃洛: "Stavelot",
  monza: "Monza", 蒙扎: "Monza",
  "monte carlo": "Monte Carlo", 蒙特卡洛: "Monte Carlo",
  "abu dhabi": "Abu Dhabi", 阿布扎比: "Abu Dhabi",
  sakhir: "Sakhir", 萨希尔: "Sakhir",
  zandvoort: "Zandvoort", 赞德福特: "Zandvoort",
  spielberg: "Spielberg", 施皮尔贝格: "Spielberg",
  mogyoród: "Mogyoród", mogyorod: "Mogyoród", 莫焦罗德: "Mogyoród",
  montmeló: "Montmeló", montmelo: "Montmeló", 蒙特梅洛: "Montmeló",
  baku: "Baku", 巴库: "Baku",
  jeddah: "Jeddah", 吉达: "Jeddah",
  imola: "Imola", 伊莫拉: "Imola",
  lusail: "Lusail", 卢塞尔: "Lusail",
  sepang: "Sepang", 雪邦: "Sepang",
  speedway: "Speedway", 斯皮德韦: "Speedway",
  assen: "Assen", 阿森: "Assen",
  "indian wells": "Indian Wells", 印第安维尔斯: "Indian Wells",
  mason: "Mason", 梅森: "Mason",
  charleston: "Charleston", 查尔斯顿: "Charleston",
  acapulco: "Acapulco", 阿卡普尔科: "Acapulco",
  gangneung: "Gangneung", 江陵: "Gangneung",
  pyeongchang: "PyeongChang", 平昌: "PyeongChang",
  jeongseon: "Jeongseon", 旌善: "Jeongseon",
  "cortina d'ampezzo": "Cortina d'Ampezzo", 科尔蒂纳丹佩佐: "Cortina d'Ampezzo",
  bormio: "Bormio", 博尔米奥: "Bormio",
  livigno: "Livigno", 利维尼奥: "Livigno",
  predazzo: "Predazzo", 普雷达佐: "Predazzo",
  tesero: "Tesero", 泰塞罗: "Tesero",
  antholz: "Antholz", 安特塞尔瓦: "Antholz",
  zermatt: "Zermatt", 采尔马特: "Zermatt",
  chamonix: "Chamonix", 霞慕尼: "Chamonix",
  niseko: "Niseko", 二世古: "Niseko",
  hakuba: "Hakuba", 白马: "Hakuba",
  whistler: "Whistler", 惠斯勒: "Whistler",
  aspen: "Aspen", 阿斯彭: "Aspen",
  "st. moritz": "St. Moritz", "st moritz": "St. Moritz", 圣莫里茨: "St. Moritz",
  "st. anton": "St. Anton", "st anton": "St. Anton", 圣安东: "St. Anton",
  moûtiers: "Moûtiers", moutiers: "Moûtiers", 穆捷: "Moûtiers",
  jackson: "Jackson", 杰克逊: "Jackson",
  vail: "Vail", 韦尔: "Vail",
  verona: "Verona", 维罗纳: "Verona",
  "st andrews": "St Andrews", "st. andrews": "St Andrews", 圣安德鲁斯: "St Andrews",
  augusta: "Augusta", 奥古斯塔: "Augusta",
  "pebble beach": "Pebble Beach", 圆石滩: "Pebble Beach",
};

/** Fold a typed city to its canonical form （上海市 →
 *  上海， 伦敦 → London); unknown cities pass through
 *  trimmed. "" stays "". */
export function canonicalCity(city: string): string {
  const trimmed = city.trim();
  if (!trimmed) return "";
  const key = trimmed.toLowerCase().replace(/市$/, "");
  return CITY_ALIASES[key] ?? trimmed;
}

/* ── Province derivation (China by province) ─────────
   The compendium organises China as 省 → 市.
   provinceOf folds a typed city to its canonical form
   first （上海市 → 上海， Guangzhou → 广州）, then looks
   the province up; a substring fallback (longest city
   name contained in the input) covers forms like
   广东省广州市. Municipalities are province-level.
   Non-Chinese and unknown cities return undefined —
   their entries group under 未标注省份 within China
   only when the entry's country is 中国. */

export interface ProvinceInfo {
  zh: string;
  en: string;
}

const PROVINCE_CITIES: [ProvinceInfo, string[]][] = [
  [{ zh: "北京市", en: "Beijing" }, ["北京"]],
  [{ zh: "上海市", en: "Shanghai" }, ["上海"]],
  [{ zh: "天津市", en: "Tianjin" }, ["天津"]],
  [{ zh: "重庆市", en: "Chongqing" }, ["重庆", "涪陵"]],
  [
    { zh: "广东省", en: "Guangdong" },
    ["广州", "深圳", "佛山", "东莞", "珠海", "中山", "惠州", "江门", "汕头", "湛江", "茂名", "肇庆", "揭阳", "潮州", "汕尾", "河源", "阳江", "清远", "韶关", "梅州", "云浮"],
  ],
  [{ zh: "四川省", en: "Sichuan" }, ["成都", "绵阳", "德阳", "宜宾", "泸州", "南充", "乐山", "自贡", "眉山", "江油", "内江", "攀枝花", "雅安"]],
  [{ zh: "浙江省", en: "Zhejiang" }, ["杭州", "宁波", "温州", "嘉兴", "湖州", "绍兴", "金华", "台州", "舟山", "衢州", "丽水", "建德", "义乌", "三门", "乐清", "余姚", "慈溪", "诸暨", "玉环", "安吉"]],
  [
    { zh: "江苏省", en: "Jiangsu" },
    ["南京", "苏州", "无锡", "徐州", "扬州", "南通", "常州", "镇江", "泰州", "盐城", "淮安", "连云港", "宿迁", "昆山", "东台", "句容", "启东", "太仓", "宜兴", "宝应", "常熟", "建湖", "张家港", "新沂", "江阴", "海安", "海门", "盱眙", "靖江"],
  ],
  [{ zh: "湖北省", en: "Hubei" }, ["武汉", "宜昌", "襄阳", "荆州", "黄冈", "十堰", "孝感", "潜江", "黄石", "神农架"]],
  [{ zh: "陕西省", en: "Shaanxi" }, ["西安", "宝鸡", "咸阳", "延安", "榆林", "渭南", ]],
  [{ zh: "湖南省", en: "Hunan" }, ["长沙", "株洲", "湘潭", "岳阳", "衡阳", "常德", "益阳", "永州", "邵阳", "娄底", "郴州"]],
  [{ zh: "山东省", en: "Shandong" }, ["青岛", "济南", "烟台", "潍坊", "临沂", "济宁", "威海", "泰安", "日照", "德州", "淄博", "滨州", "枣庄", "聊城", "东营", "菏泽"]],
  [{ zh: "福建省", en: "Fujian" }, ["厦门", "福州", "泉州", "漳州", "莆田", "龙岩", "三明", "南平", "宁德", "福清", "晋江", ]],
  [{ zh: "云南省", en: "Yunnan" }, ["昆明", "大理", "丽江", "曲靖", "玉溪"]],
  [{ zh: "河南省", en: "Henan" }, ["郑州", "洛阳", "开封", "新乡", "南阳", "许昌", "平顶山", "安阳", "焦作", "商丘", "三门峡", "信阳", "漯河", "濮阳", "驻马店"]],
  [{ zh: "辽宁省", en: "Liaoning" }, ["沈阳", "大连", "鞍山", "抚顺", "本溪", "锦州", "营口", "丹东", "盘锦", "葫芦岛"]],
  [{ zh: "黑龙江省", en: "Heilongjiang" }, ["哈尔滨", "齐齐哈尔", "牡丹江", "大庆", "佳木斯", "绥化"]],
  [{ zh: "安徽省", en: "Anhui" }, ["合肥", "芜湖", "蚌埠", "淮南", "马鞍山", "安庆", "黄山", "阜阳", "滁州", "亳州", "六安", "宣城", "淮北", "铜陵", "肥东"]],
  [{ zh: "贵州省", en: "Guizhou" }, ["贵阳", "遵义", "六盘水", "安顺", "毕节", "铜仁", "都匀", "黔南", ]],
  [{ zh: "广西", en: "Guangxi" }, ["南宁", "桂林", "柳州", "北海", "玉林", "梧州", "钦州", "防城港", "贵港", "百色", "崇左"]],
  [{ zh: "海南省", en: "Hainan" }, ["海口", "三亚", "儋州", "陵水"]],
  [{ zh: "甘肃省", en: "Gansu" }, ["兰州", "天水", "酒泉", "张掖", "武威", "敦煌", "嘉峪关", "白银", "临夏"]],
  [{ zh: "山西省", en: "Shanxi" }, ["太原", "大同", "晋中", "运城", "长治", "临汾", "阳泉"]],
  [
    { zh: "河北省", en: "Hebei" },
    ["石家庄", "唐山", "秦皇岛", "保定", "邯郸", "邢台", "张家口", "承德", "廊坊", "衡水", "沧州", "崇礼", "雄安"],
  ],
  [{ zh: "吉林省", en: "Jilin" }, ["长春", "吉林", "四平", "延边", "通化", "白城", "延吉", "白山"]],
  [{ zh: "江西省", en: "Jiangxi" }, ["南昌", "赣州", "九江", "上饶", "宜春", "吉安", "景德镇", "萍乡", "鹰潭"]],
  [{ zh: "新疆", en: "Xinjiang" }, ["乌鲁木齐", "喀什", "伊犁", "克拉玛依", "吐鲁番", "奎屯", "阿勒泰", "阿克苏", "哈密", "昌吉", "和田", "塔城", "石河子"]],
  [{ zh: "内蒙古", en: "Inner Mongolia" }, ["呼和浩特", "包头", "鄂尔多斯", "赤峰", "通辽", "乌海", "乌兰察布", "呼伦贝尔", "满洲里", "锡林浩特"]],
  [{ zh: "宁夏", en: "Ningxia" }, ["银川", "吴忠", "中卫"]],
  [{ zh: "青海省", en: "Qinghai" }, ["西宁", "海东"]],
  [{ zh: "西藏", en: "Tibet" }, ["拉萨", "日喀则", "林芝"]],
  [{ zh: "香港", en: "Hong Kong" }, ["香港"]],
  [{ zh: "台湾", en: "Taiwan" }, ["台北", "高雄", "台中", "台南", "新竹", "桃园", "基隆", "嘉义", "新北", "花莲", "屏东", "斗六", "斗南"]],
  [{ zh: "澳门", en: "Macau" }, ["澳门"]],
];

const PROVINCE_BY_CITY: Record<string, ProvinceInfo> = {};
for (const [province, cities] of PROVINCE_CITIES) {
  for (const city of cities) PROVINCE_BY_CITY[city] = province;
}

/** The province-level region of a Chinese city, or
 *  undefined for non-Chinese / unknown cities. */
export function provinceOf(city: string): ProvinceInfo | undefined {
  const canon = canonicalCity(city);
  if (!canon) return undefined;
  const direct = PROVINCE_BY_CITY[canon];
  if (direct) return direct;
  // Substring fallback: the longest known city name
  // contained in the input （广东省广州市 ⊃ 广州）.
  let best: ProvinceInfo | undefined;
  let bestLen = 0;
  for (const [name, province] of Object.entries(PROVINCE_BY_CITY)) {
    if (canon.includes(name) && name.length > bestLen) {
      best = province;
      bestLen = name.length;
    }
  }
  return best;
}

/* ── Name normalisation + matching ───────────────────
   Names compare on a normalised form (lower-cased,
   spaces / punctuation / brackets stripped) and a
   "core" form that also drops a trailing generic
   word （影城 / 影院 / 电影院 / cinema / theatre …),
   so 大光明 matches 大光明电影院 and Prince Charles
   matches Prince Charles Cinema. */

export function normaliseName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, "");
}

const GENERIC_SUFFIXES_ZH = ["电影院", "影剧院", "影城", "影院"];

export function coreName(s: string): string {
  let t = s.trim().toLowerCase();
  t = t.replace(/\s+(cinemas?|theatres?|theaters?)$/i, "");
  for (const suf of GENERIC_SUFFIXES_ZH) {
    if (t.endsWith(suf)) {
      t = t.slice(0, -suf.length);
      break;
    }
  }
  return normaliseName(t);
}

/** Name similarity 0–100: exact 100, core-exact 90,
 *  containment scaled by overlap. 0 = no hit. */
function nameScore(venue: string, candidate: string): number {
  const v = normaliseName(venue);
  const c = normaliseName(candidate);
  if (!v || !c) return 0;
  if (v === c) return 100;
  const vc = coreName(venue);
  const cc = coreName(candidate);
  if (vc && vc === cc) return 90;
  let best = 0;
  if (Math.min(v.length, c.length) >= 3 && (v.includes(c) || c.includes(v))) {
    best = Math.max(best, 60 + (Math.min(v.length, c.length) / Math.max(v.length, c.length)) * 20);
  }
  if (vc && cc && Math.min(vc.length, cc.length) >= 3 && (vc.includes(cc) || cc.includes(vc))) {
    best = Math.max(best, 55 + (Math.min(vc.length, cc.length) / Math.max(vc.length, cc.length)) * 20);
  }
  return best;
}

/** City agreement as a score adjustment: +25 same
 *  canonical city, 0 when either side is unknown,
 *  −35 when both are known and differ. */
function cityScore(venueCity: string, entryCity: string): number {
  const a = canonicalCity(venueCity);
  const b = canonicalCity(entryCity);
  if (!a || !b) return 0;
  return a === b ? 25 : -35;
}

/** Match an attended / upcoming venue to a catalogue
 *  entry (any of the four collections — the matcher
 *  only needs id / name / city / aliases). A
 *  name/alias hit is always required (city alone
 *  never matches); the highest total score wins,
 *  longest name overlap breaks ties. */
export function matchVenueToCatalogue<
  T extends { id: string; name: string; city: string; aliases: string[] }
>(venue: string, city: string, catalogue: T[]): T | undefined {
  let best: { entry: T; score: number; overlap: number } | undefined;
  const vNorm = normaliseName(venue);
  for (const entry of catalogue) {
    let ns = 0;
    let overlap = 0;
    for (const cand of [entry.name, ...entry.aliases]) {
      const s = nameScore(venue, cand);
      if (s > ns) {
        ns = s;
        overlap = Math.min(vNorm.length, normaliseName(cand).length);
      }
    }
    if (ns < 55) continue;
    const total = ns + cityScore(city, entry.city);
    if (total < 50) continue;
    if (!best || total > best.score || (total === best.score && overlap > best.overlap)) {
      best = { entry, score: total, overlap };
    }
  }
  return best?.entry;
}

/* ── The catalogue ───────────────────────────────────
   Curated collectible cinemas. Specs are asserted
   only where well-known; types use the canonical
   keys (independent / chain / archive / gt / other).
   Cities: Chinese names for China, English elsewhere
   (canonicalCity folds typed variants together). */

function c(
  id: string,
  name: string,
  city: string,
  country: string,
  specs: string[],
  type: string,
  aliases: string[] = []
): CatalogueCinema {
  return { id, name, city, country, specs, type, aliases };
}

export const CATALOGUE: CatalogueCinema[] = [
  /* ── Format venues: 70mm IMAX / IMAX GT / IMAX ── */
    c("bfi-imax", "BFI IMAX", "London", "英国", ["70mm IMAX", "IMAX激光"], "independent", [
    "BFI IMAX Waterloo",
    "British Film Institute IMAX",
    "BFI IMAX影院",
  ]),
    c("science-museum-imax", "Science Museum IMAX", "London", "英国", ["70mm IMAX", "IMAX激光"], "independent", [
    "Science Museum IMAX Theatre",
    "科学博物馆IMAX",
  ]),
  c("amc-lincoln-square", "AMC Lincoln Square 13", "New York", "美国", ["70mm IMAX"], "chain", [
    "AMC Lincoln Square",
    "AMC Loews Lincoln Square",
  ]),
  c("tcl-chinese-theatre", "TCL Chinese Theatre", "Los Angeles", "美国", ["70mm IMAX"], "independent", [
    "TCL Chinese Theatre IMAX",
    "Grauman's Chinese Theatre",
    "中国剧院",
  ]),
  c("amc-metreon", "AMC Metreon 16", "San Francisco", "美国", ["70mm IMAX"], "chain", [
    "AMC Metreon",
  ]),
  c("boeing-imax", "Boeing IMAX Theater", "Seattle", "美国", ["70mm IMAX"], "independent", [
    "Pacific Science Center IMAX",
    "Boeing IMAX",
  ]),
  c("indiana-imax", "Indiana State Museum IMAX", "Indianapolis", "美国", ["70mm IMAX"], "independent", [
    "IMAX Theater Indiana State Museum",
  ]),
  c("bullock-imax", "Bullock Museum IMAX", "Austin", "美国", ["70mm IMAX"], "independent", [
    "Bullock Texas State History Museum IMAX",
    "Bob Bullock IMAX",
  ]),
  c("royal-bc-imax", "Royal BC Museum IMAX", "Victoria", "加拿大", ["70mm IMAX"], "independent", [
    "IMAX Victoria",
    "Royal BC Museum",
  ]),
  c("imax-melbourne", "IMAX Melbourne Museum", "Melbourne", "澳大利亚", ["70mm IMAX"], "independent", [
    "IMAX Melbourne",
    "Melbourne Museum IMAX",
  ]),
  c("scotiabank-toronto", "Scotiabank Theatre Toronto", "Toronto", "加拿大", ["IMAX"], "chain", [
    "Scotiabank Theatre",
  ]),
  c("cgv-yongsan-imax", "CGV Yongsan IMAX", "Seoul", "韩国", ["IMAX"], "chain", [
    "CGV Yongsan",
    "CGV龙山",
    "CGV 용산",
  ]),
  c("amc-empire-nyc", "AMC Empire 25", "New York", "美国", ["IMAX"], "chain", [
    "AMC Empire 25 Times Square",
  ]),
  c("amc-citywalk-la", "AMC Universal CityWalk", "Los Angeles", "美国", ["IMAX"], "chain", [
    "AMC CityWalk",
  ]),
  c("imax-sydney", "IMAX Sydney", "Sydney", "澳大利亚", ["IMAX"], "chain", [
    "Event Cinemas George Street IMAX",
    "IMAX Sydney George Street",
  ]),

  /* ── Film archives / cinémathèques （资料馆） ── */
  c("cinematheque-francaise", "Cinémathèque française", "Paris", "法国", [], "archive", [
    "法国电影资料馆",
    "Cinematheque Francaise",
  ]),
  c("eye-filmmuseum", "EYE Filmmuseum", "Amsterdam", "荷兰", [], "archive", [
    "EYE Film Museum",
    "荷兰电影博物馆",
  ]),
  c("cinemateca-portuguesa", "Cinemateca Portuguesa", "Lisbon", "葡萄牙", [], "archive", [
    "葡萄牙电影资料馆",
  ]),
  c("filmoteca-espanola", "Filmoteca Española", "Madrid", "西班牙", [], "archive", [
    "西班牙电影资料馆",
    "Cine Doré",
  ]),
  c("cineteca-bologna", "Cineteca di Bologna", "Bologna", "意大利", [], "archive", [
    "博洛尼亚电影资料馆",
    "Cinema Lumière Bologna",
  ]),
  c("cinematheque-quebecoise", "Cinémathèque québécoise", "Montreal", "加拿大", [], "archive", [
    "魁北克电影资料馆",
  ]),
  c("acmi-melbourne", "ACMI", "Melbourne", "澳大利亚", [], "archive", [
    "Australian Centre for the Moving Image",
    "澳大利亚影像中心",
  ]),
  c("egyptian-theatre-la", "Egyptian Theatre", "Los Angeles", "美国", [], "archive", [
    "American Cinematheque",
    "Egyptian Theatre Hollywood",
  ]),
  c("tiff-bell-lightbox", "TIFF Bell Lightbox", "Toronto", "加拿大", [], "archive", [
    "TIFF",
    "多伦多电影节 Bell Lightbox",
  ]),

  /* ── China (research-based expansion, 2026-12-09) ── */
  /* 北京 */
  c("china-film-museum", "中国电影博物馆", "北京", "中国", ["IMAX GT"], "IMAX GT", [
    "中国电影博物馆IMAX",
    "中国电影博物馆影院",
    "China National Film Museum",
  ]),
  c("china-film-archive", "中国电影资料馆艺术影院", "北京", "中国", [], "archive", [
    "中国电影资料馆",
    "资料馆艺术影院",
    "小西天艺术影院",
    "百子湾艺术影院",
    "China Film Archive",
  ]),
  c("china-film-archive-jiangnan", "中国电影资料馆江南分馆", "苏州", "中国", [], "archive", [
    "江南分馆",
    "资料馆江南分馆",
    "中国电影资料馆江南分馆",
    "China Film Archive Jiangnan Branch",
  ]),
  c("broadway-cinematheque-beijing", "百老汇电影中心", "北京", "中国", [], "independent", [
    "百老汇电影中心MOMA",
    "当代MOMA百老汇电影中心",
    "Broadway Cinematheque Beijing",
  ]),
  c("zhongjian-cinema-beijing", "中间影院", "北京", "中国", [], "independent", [
    "中间剧场影院",
    "中间影院中间剧场",
    "中间艺术园区",
  ]),
  c("ucca-beijing", "尤伦斯当代艺术中心", "北京", "中国", [], "independent", [
    "UCCA",
    "UCCA尤伦斯当代艺术中心",
    "尤伦斯UCCA",
  ]),
  c("institut-francais-beijing", "法国文化中心影院", "北京", "中国", [], "independent", [
    "北京法国文化中心影院",
    "Institut français Beijing",
  ]),
  c("universal-citywalk-beijing", "环球城市大道电影院", "北京", "中国", ["IMAX激光"], "IMAX激光", [
    "环球影城城市大道电影院",
    "Universal CityWalk Cinema Beijing",
  ]),
  c("lumiere-changying-beijing", "卢米埃影城长楹天街店", "北京", "中国", ["IMAX激光", "激光巨幕"], "IMAX激光", [
    "卢米埃长楹天街",
    "卢米埃影城长楹天街IMAX店",
  ]),
  c("lumiere-fangcaodi-beijing", "卢米埃影城芳草地", "北京", "中国", ["激光巨幕"], "激光巨幕", [
    "卢米埃芳草地",
    "卢米埃影城芳草地店",
  ]),
  c("emperor-centre-beijing", "英皇电影城英皇集团中心店", "北京", "中国", ["IMAX激光"], "IMAX激光", [
    "英皇电影城英皇中心店",
    "英皇集团中心英皇电影城",
    "英皇电影城英皇集团中心IMAX店",
  ]),
  c("emperor-sanlitun-beijing", "英皇电影城三里屯店", "北京", "中国", [], "chain", [
    "英皇三里屯",
    "三里屯英皇电影城",
    "英皇电影城三里屯太古里店",
  ]),
  c("bona-dajiaoting-beijing", "博纳国际影城大郊亭店", "北京", "中国", ["IMAX激光"], "IMAX激光", [
    "博纳大郊亭",
    "博纳影城大郊亭店",
    "博纳国际影城大郊亭旗舰店",
    "博纳国际影城大郊亭IMAX旗舰店",
  ]),
  c("jinyi-huiju-beijing", "金逸影城荟聚店", "北京", "中国", ["IMAX激光"], "IMAX激光", [
    "金逸荟聚",
    "金逸影城荟聚IMAX店",
  ]),
  c("wanda-shijingshan-beijing", "万达影城石景山店", "北京", "中国", ["IMAX激光"], "IMAX激光", [
    "万达石景山",
    "石景山万达影城",
    "万达影城石景山万达广场店",
  ]),
  c("wanda-cbd-beijing", "万达影城CBD店", "北京", "中国", ["IMAX"], "IMAX", [
    "万达影城CBD",
    "万达CBD",
    "Wanda CBD",
    "万达影城CBD万达广场店",
  ]),
  c("wanda-dongba-beijing", "万达影城东坝店", "北京", "中国", [], "chain", [
    "万达东坝",
  ]),
  c("wanda-fengtai-beijing", "万达影城丰台店", "北京", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达丰台",
    "万达影城丰台万达广场店",
    "丰台万达影城",
  ]),
  c("wanda-huairou-beijing", "万达影城怀柔万达广场店", "北京", "中国", ["IMAX"], "IMAX", [
    "万达怀柔",
    "怀柔万达影城",
  ]),
  c("capital-cinema-beijing", "首都电影院", "北京", "中国", ["LED"], "LED", [
    "首都电影院西单",
    "首都电影院西单店",
    "西单首都电影院",
  ]),
  c("capital-zhonghua-beijing", "首都电影院中华店", "北京", "中国", ["中国巨幕"], "中国巨幕", ["首都电影院中华"]),
  c("palace-guomao-beijing", "百丽宫影城国贸", "北京", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "百丽宫国贸",
    "百丽宫影城国贸店",
    "百丽宫影城国贸商城店",
  ]),
  c("mixc-lize-beijing", "万象影城丽泽天街店", "北京", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万象影城丽泽",
    "丽泽天街万象影城",
  ]),
  c("yaolai-wukesong-beijing", "耀莱成龙影城五棵松", "北京", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "耀莱五棵松",
    "耀莱成龙影城",
    "耀莱成龙影城五棵松店",
  ]),
  c("zhongying-tianti-beijing", "中影国际影城天天中影店", "北京", "中国", ["CINITY", "LED"], "CINITY", [
    "中影天天中影",
    "天天中影CINITY",
    "中影国际影城天天中影CINITY LED店",
  ]),
  c("zhongying-qianxi-beijing", "中影国际影城千禧街店", "北京", "中国", ["CINITY", "LED"], "CINITY", [
    "中影千禧街",
    "中影国际影城千禧街CINITY店",
  ]),
  c("zhongying-dangshiguan-beijing", "中影国际影城党史馆影院", "北京", "中国", [], "chain", [
    "党史馆影院",
    "中影党史馆影院",
  ]),
  c("shengshi-huana-beijing", "盛世华纳影城崇文门店", "北京", "中国", ["CINITY", "LED"], "chain", [
    "盛世华纳影城",
    "盛世华纳CINITY",
  ]),
  c("perfect-world-zhongguancun-beijing", "完美世界影城中关村店", "北京", "中国", ["IMAX", "CINITY"], "IMAX", [
    "完美世界中关村",
    "完美世界影城中关村IMAX+CINITY店",
    "金逸影城中关村店",
  ]),
  c("yingjia-jinyuan-beijing", "英嘉国际影城金源店", "北京", "中国", ["CINITY"], "CINITY", [
    "英嘉金源",
    "英嘉国际影城金源CINITY店",
  ]),
  c("shenying-xueyuannanlu-beijing", "深影国际影城学院南路店", "北京", "中国", ["中国巨幕"], "中国巨幕", [
    "深影学院南路",
    "深影国际影城学院南路CGS店",
  ]),
  c("shenying-sidaokou-beijing", "深影国际影城四道口店", "北京", "中国", ["中国巨幕"], "chain", [
    "深影四道口",
  ]),
  c("ume-shuangjing-beijing", "UME影城双井店", "北京", "中国", ["中国巨幕"], "中国巨幕", [
    "UME双井",
    "双井UME",
  ]),
  c("ume-huaxing-beijing", "UME影城华星", "北京", "中国", ["IMAX", "中国巨幕"], "chain", [
    "UME华星",
    "华星UME",
    "UME影城华星店",
  ]),
  c("poly-tiananmen-beijing", "保利国际影城天安门店", "北京", "中国", ["CINITY"], "CINITY", [
    "保利天安门",
    "保利国际影城天安门CINITY店",
    "保利国际影城北京坊天安门店",
    "北京坊保利国际影城天安门店",
  ]),
  c("jinyi-shuangqiao-beijing", "金逸影城双桥店", "北京", "中国", ["中国巨幕"], "chain", [
    "金逸双桥",
  ]),
  c("bona-tuqiao-beijing", "博纳国际影城土桥店", "北京", "中国", ["中国巨幕"], "chain", [
    "博纳土桥",
  ]),
  c("tianmu-xincaiyun-beijing", "天幕新彩云国际影城", "北京", "中国", ["激光巨幕"], "chain", [
    "天幕新彩云",
    "天幕新彩云国际影城激光巨幕店",
  ]),
  c("jinquangang-beijing", "北京金泉港IMAX国际影城", "北京", "中国", ["IMAX"], "chain", [
    "金泉港IMAX影城",
    "金泉港影城",
  ]),
  c("zhongying-aolan-shunyi-beijing", "中影奥兰环球影城顺义店", "北京", "中国", ["LUXE"], "chain", [
    "中影奥兰环球影城",
    "奥兰环球影城LUXE",
  ]),
  c("beijing-theatre", "北京剧院", "北京", "中国", [], "independent", []),
  c("chaoyang-theatre-beijing", "朝阳剧场", "北京", "中国", [], "independent", []),
  c("dizhi-litang-beijing", "北京地质礼堂", "北京", "中国", [], "independent", ["地质礼堂"]),
  c("qingniangong-beijing", "北京青年宫电影城", "北京", "中国", [], "independent", ["青年宫电影城"]),
  c("daguanlou-beijing", "大观楼影城", "北京", "中国", [], "independent", ["大观楼电影院"]),
  c("huaxia-film-centre-beijing", "华夏电影中心", "北京", "中国", ["LED"], "chain", [
    "华夏电影中心POLPAS",
  ]),
  c("cgv-indigo-beijing", "CGV影城颐堤港", "北京", "中国", ["IMAX", "ScreenX"], "chain", [
    "CGV颐堤港",
    "CGV影城颐堤港店",
  ]),
  c("cgv-qinghe-beijing", "CGV影城清河万象汇店", "北京", "中国", ["ScreenX"], "chain", [
    "CGV清河万象汇",
    "CGV影城清河万象汇东区",
  ]),
  c("broadway-apm-beijing", "百老汇影城apm", "北京", "中国", [], "chain", [
    "百老汇apm",
    "百老汇影城北京apm",
    "百老汇影城apm店",
  ]),
  c("megabox-sanlitun-beijing", "三里屯美嘉欢乐影城", "北京", "中国", [], "chain", [
    "美嘉欢乐影城",
    "Megabox三里屯",
  ]),
  c("bona-youtang-beijing", "博纳国际影城悠唐", "北京", "中国", [], "chain", [
    "博纳悠唐",
    "博纳国际影城悠唐店",
  ]),
  /* 上海 */
  c("shanghai-film-art-center", "上海影城SHO", "上海", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "上海影城",
    "Shanghai Film Art Center",
    "上海影城SHO杜比剧院",
  ]),
  c("grand-cinema-shanghai", "大光明电影院", "上海", "中国", [], "independent", [
    "大光明",
    "上海大光明电影院",
    "Grand Cinema Shanghai",
    "大光明丽星",
    "大光明丽盛",
  ]),
  c("cathay-cinema-shanghai", "国泰电影院", "上海", "中国", [], "independent", [
    "国泰",
    "Cathay Theatre",
  ]),
  c("heping-yingdu-shanghai", "和平影都", "上海", "中国", [], "independent", ["上海和平影都"]),
  c("lyceum-theatre-shanghai", "兰心大戏院", "上海", "中国", [], "independent", ["Lyceum Theatre"]),
  c("majestic-theatre-shanghai", "美琪大戏院", "上海", "中国", [], "independent", [
    "上海美琪大戏院",
    "Majestic Theatre",
  ]),
  c("huangpu-theatre-shanghai", "黄浦剧场", "上海", "中国", [], "independent", []),
  c("yihai-theatre-shanghai", "艺海剧院", "上海", "中国", [], "independent", [
    "艺海剧院FANCL艺术中心",
    "上海艺海剧院",
  ]),
  c("shangcheng-theatre-shanghai", "久事上海商城剧院", "上海", "中国", [], "independent", [
    "上海商城剧院",
    "商城剧院",
  ]),
  c("hubai-cinema-shanghai", "沪北电影院", "上海", "中国", [], "independent", ["沪北"]),
  c("ume-xintiandi-shanghai", "UME影城新天地店", "上海", "中国", ["LED"], "chain", [
    "UME新天地",
    "UME影城上海新天地店",
  ]),
  c("keji-cinema-shanghai", "上海科技影城", "上海", "中国", [], "independent", ["科技影城"]),
  c("tianshan-hongqiao-shanghai", "天山电影院虹桥艺术中心旗舰店", "上海", "中国", [], "chain", [
    "天山电影院",
    "虹桥艺术中心影院",
    "天山电影院虹桥店",
  ]),
  c("tianshan-wanping-shanghai", "天山电影院宛平剧院影城", "上海", "中国", [], "chain", [
    "宛平剧院影城",
    "天山电影院宛平店",
    "宛平剧院",
  ]),
  c("caoyang-cinema-shanghai", "曹杨影城", "上海", "中国", [], "independent", ["曹杨电影院"]),
  c("jiading-theatre-shanghai", "嘉定影剧院", "上海", "中国", [], "independent", []),
  c("jiukeshu-cinema-shanghai", "九棵树电影院", "上海", "中国", [], "independent", ["九棵树艺术中心电影院"]),
  c("lingang-arts-shanghai", "临港演艺中心", "上海", "中国", [], "independent", []),
  c("baiying-sanke-shanghai", "佰映三克映画", "上海", "中国", [], "independent", [
    "三克映画",
  ]),
  c("movie-movie-shanghai", "MOViE MOViE影城", "上海", "中国", ["IMAX激光"], "IMAX激光", [
    "MOViE MOViE",
    "MM影城",
    "MOViE MOViE影城前滩太古里店",
    "前滩太古里MOViE MOViE",
  ]),
  c("hoyts-darongcheng-shanghai", "寰映影城大融城店", "上海", "中国", ["IMAX激光"], "IMAX激光", [
    "寰映大融城",
    "寰映影城大融城IMAX店",
  ]),
  c("hoyts-jiuguang-shanghai", "寰映影城久光中心店", "上海", "中国", ["IMAX激光"], "chain", ["寰映久光中心"]),
  c("wanda-wujiaochang-shanghai", "万达影城五角场店", "上海", "中国", ["IMAX激光", "Dolby Cinema"], "IMAX激光", [
    "万达五角场",
    "万达影城五角场",
    "万达影城五角场万达广场店",
    "五角场万达",
  ]),
  c("wanda-jinshan-shanghai", "万达影城金山万达广场店", "上海", "中国", ["IMAX"], "IMAX", [
    "万达金山",
    "金山万达影城",
    "万达影城金山万达广场IMAX店",
  ]),
  c("wanda-chongming-shanghai", "万达影城崇明万达广场店", "上海", "中国", ["IMAX"], "IMAX", [
    "万达崇明",
    "崇明万达影城",
    "万达影城崇明万达广场IMAX店",
  ]),
  c("palace-north-bund-shanghai", "百丽宫影城北外滩来福士店", "上海", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "百丽宫北外滩来福士",
    "百丽宫影城北外滩来福士杜比店",
  ]),
  c("palace-iapm-shanghai", "百丽宫影城环贸iapm", "上海", "中国", ["IMAX激光"], "IMAX激光", [
    "百丽宫iapm",
    "百丽宫环贸",
    "百丽宫影城环贸IAPM店",
  ]),
  c("palace-mixc-shanghai", "百丽宫影城万象城店", "上海", "中国", ["LUXE"], "LUXE", [
    "百丽宫万象城",
    "百丽宫影城万象城LUXE店",
  ]),
  c("palace-lujiazui-shanghai", "百丽宫影城陆家嘴中心店", "上海", "中国", ["LUXE"], "LUXE", [
    "百丽宫陆家嘴中心",
    "百丽宫影城陆家嘴中心LUXE店",
  ]),
  c("palace-changning-raffles-shanghai", "百丽宫影城长宁来福士店", "上海", "中国", [], "chain", ["百丽宫长宁来福士"]),
  c("palace-xiexin-shanghai", "百丽宫影城LUXE协信店", "上海", "中国", ["LUXE"], "LUXE", [
    "百丽宫协信",
    "百丽宫影城协信店",
  ]),
  c("sfc-ganghui-shanghai", "SFC上影影城港汇永华店", "上海", "中国", ["IMAX激光"], "IMAX激光", [
    "SFC上影港汇永华",
    "上影港汇永华IMAX店",
    "SFC上影影城港汇永华IMAX店",
  ]),
  c("sfc-dingxianglu-shanghai", "SFC上影影城丁香路店", "上海", "中国", ["LUXE"], "LUXE", [
    "SFC上影丁香路",
    "上影丁香路LUXE店",
    "SFC上影影城丁香路LUXE店",
  ]),
  c("sfc-bailian-shanghai", "SFC上影百联影城八佰伴店", "上海", "中国", ["IMAX"], "IMAX", [
    "SFC上影八佰伴",
    "上影百联八佰伴IMAX店",
    "SFC上影百联影城八佰伴IMAX店",
    "SFC上影影城八佰伴店",
  ]),
  c("sfc-lalaport-shanghai", "SFC上影影城LaLaport金桥店", "上海", "中国", [], "chain", [
    "SFC上影LaLaport金桥",
    "上影LaLaport金桥店",
    "SFC上影影城LaLaport上海金桥店",
  ]),
  c("sfc-guohua-shanghai", "SFC上影影城国华广场店", "上海", "中国", [], "chain", [
    "SFC上影国华广场",
  ]),
  c("sfc-xinyefang-shanghai", "SFC上影国际影城新业坊店", "上海", "中国", [], "chain", ["SFC上影新业坊"]),
  c("sfc-nanqiao-shanghai", "SFC上影影城南桥百联店", "上海", "中国", [], "chain", ["SFC上影南桥百联"]),
  c("cgv-magnolia-shanghai", "CGV影城白玉兰广场", "上海", "中国", ["IMAX", "4DX", "ScreenX"], "IMAX", [
    "CGV白玉兰",
    "CGV影城白玉兰",
    "CGV影城白玉兰广场IMAX店",
    "CGV影城白玉兰广场店",
  ]),
  c("cgv-jingyao-shanghai", "CGV影城晶耀前滩店", "上海", "中国", ["4DX", "ScreenX"], "4DX", [
    "CGV晶耀前滩",
    "CGV影城晶耀前滩杜比4DXScreen店",
  ]),
  c("cgv-songjiang-shanghai", "CGV影城松江印象城店", "上海", "中国", ["4DX", "ScreenX"], "4DX", [
    "CGV松江印象城",
    "CGV影城松江印象城杜比4DXScreen店",
  ]),
  c("baimeihui-jingan-shanghai", "百美汇影城静安嘉里中心店", "上海", "中国", [], "chain", [
    "百美汇静安嘉里中心",
    "上海百美汇影城",
  ]),
  c("amg-global-harbor-shanghai", "AMG海上明珠影城环球港店", "上海", "中国", [], "chain", [
    "AMG海上明珠影城",
    "海上明珠影城环球港店",
  ]),
  c("duoyunxuan-shanghai", "朵云轩影城", "上海", "中国", [], "chain", [
    "朵云轩杜比全景声影城",
    "朵云轩",
  ]),
  c("sfc-boe-metrocity-shanghai", "上影BOE-α超级影城美罗城店", "上海", "中国", ["LED"], "chain", [
    "BOE超级影城",
    "上影BOE超级影城",
    "美罗城上影影城",
  ]),
  c("cmg-rongmei-shanghai", "CMG融媒影城", "上海", "中国", [], "chain", ["融媒影城"]),
  c("starx-baoshan-shanghai", "星轶STARX影剧院宝山日月光店", "上海", "中国", ["激光巨幕"], "激光巨幕", [
    "星轶影城宝山日月光店",
    "星轶STARX宝山日月光",
    "星轶STARX影剧院上海宝山日月光店",
    "星轶STARX影城宝山日月光店",
  ]),
  c("mige-shanghai", "上海米格国际影城", "上海", "中国", ["中国巨幕"], "chain", [
    "米格国际影城",
    "上海米格影城",
  ]),
  c("shiji-youyi-shanghai", "世纪友谊影城南方商城店", "上海", "中国", ["LUXE"], "LUXE", [
    "世纪友谊影城",
    "世纪友谊影城LUXE南方商城店",
  ]),
  c("bona-ua-meilongzhen-shanghai", "博纳UA梅龙镇广场电影城", "上海", "中国", [], "chain", [
    "博纳UA梅龙镇",
    "梅龙镇广场电影城",
  ]),
  c("orange-sky-century-shanghai", "橙天嘉禾影城世纪汇店", "上海", "中国", ["CINITY"], "CINITY", [
    "橙天嘉禾世纪汇",
    "橙天嘉禾影城上海世纪汇CINITY店",
  ]),
  c("poly-expo-shanghai", "保利国际影城上海世博店", "上海", "中国", [], "chain", [
    "保利世博",
    "保利国际影城世博店",
  ]),
  c("hongxing-wuzhonglu-shanghai", "红星电影世界吴中路旗舰店", "上海", "中国", ["Dolby Cinema", "LUXE"], "Dolby Cinema", [
    "红星电影世界",
    "红星电影世界吴中路店",
  ]),
    c("zhongying-jinji-shanghai", "中影国际影城中集金地广场店", "上海", "中国", ["CINITY", "LED"], "chain", [
    "中影中集金地广场",
    "中影国际影城中集金地广场CINITY LED店",
  ]),
  c("zhongying-haishang-shanghai", "中影国际影城海上世界店", "上海", "中国", ["CINITY", "LED"], "chain", [
    "中影海上世界",
    "上海中影国际影城海上世界CINITY LED店",
  ]),
  c("zhongying-lansheng-shanghai", "中影国际影城兰生大厦店", "上海", "中国", ["CINITY", "LED"], "CINITY", ["中影兰生大厦"]),
  c("zhongying-heshenghui-shanghai", "中影国际影城合生汇店", "上海", "中国", ["CINITY", "LED"], "CINITY", [
    "中影合生汇",
    "上海中影国际影城合生汇CINITY店",
  ]),
  c("zhongying-qingpu-shanghai", "中影国际影城青浦富绅时代店", "上海", "中国", ["CINITY", "LED"], "chain", [
    "中影青浦富绅时代",
  ]),
  c("zhongying-changtai-shanghai", "中影国际影城长泰广场店", "上海", "中国", ["中国巨幕"], "chain", [
    "中影长泰广场",
  ]),
  c("ume-baoshan-shanghai", "UME影城宝山店", "上海", "中国", ["中国巨幕"], "chain", [
    "UME宝山",
    "UME国际影城宝山店",
  ]),
  c("huayi-changfeng-shanghai", "华谊兄弟影院长风店", "上海", "中国", ["Dolby Cinema"], "chain", [
    "华谊兄弟长风",
    "华谊兄弟影院上海长风店",
  ]),
  c("broadway-baolong-shanghai", "百老汇影城宝龙店", "上海", "中国", ["LUXE"], "LUXE", [
    "百老汇宝龙",
    "百老汇影城宝龙LUXE店",
    "百老汇影城七宝宝龙店",
    "七宝百老汇影城宝龙店",
  ]),
  /* 广州 */
  c("palace-tianhuan-guangzhou", "百丽宫影城天环店", "广州", "中国", ["LUXE"], "LUXE", [
    "百丽宫天环",
    "百丽宫影城天环LUXE店",
    "百丽宫影城天河天环店",
    "天河百丽宫影城天环店",
  ]),
  c("palace-igc-guangzhou", "百丽宫影城猎德igc店", "广州", "中国", ["IMAX氙灯"], "IMAX氙灯", [
    "百丽宫猎德igc",
    "百丽宫影城IMAX猎德igc店",
    "百丽宫影城猎德igc IMAX店",
    "百丽宫影城天河猎德igc店",
    "天河百丽宫影城猎德igc店",
  ]),
  c("feiyang-guangzhou", "飞扬影城正佳店", "广州", "中国", ["IMAX氙灯"], "IMAX氙灯", [
    "飞扬影城正佳广场",
    "飞扬正佳",
    "飞扬影城正佳IMAX店",
  ]),
  c("feiyang-beijinglu-guangzhou", "飞扬影城北京路店", "广州", "中国", ["IMAX"], "IMAX", [
    "飞扬北京路",
    "飞扬影城北京路IMAX店",
    "飞扬影城捷登都会北京路店",
    "捷登都会飞扬影城北京路店",
  ]),
  c("bona-ua-huachenghui-guangzhou", "博纳UA花城汇电影城", "广州", "中国", ["IMAX氙灯"], "chain", [
    "博纳UA花城汇",
    "花城汇电影城",
    "博纳UA IMAX花城汇电影城",
  ]),
  c("meiya-yunmen-guangzhou", "美亚激光影城云门店", "广州", "中国", ["IMAX激光"], "IMAX激光", [
    "美亚云门",
    "美亚激光影城",
    "美亚影城云门店",
    "美亚IMAX激光云门店",
    "美亚影城白云云门店",
    "白云美亚影城云门店",
  ]),
  c("jinyi-haizhu-guangzhou", "金逸国际影城海珠城店", "广州", "中国", ["IMAX激光"], "IMAX激光", [
    "金逸海珠城",
    "金逸影城海珠城店",
    "金逸影城海珠城激光IMAX店",
  ]),
  c("wanda-baiyun-guangzhou", "万达影城白云店", "广州", "中国", ["IMAX"], "IMAX", [
    "万达白云",
    "万达影城广州白云",
    "万达影城白云万达广场店",
    "白云万达影城",
  ]),
  c("wanda-luogang-guangzhou", "万达影城萝岗万达广场店", "广州", "中国", ["IMAX"], "chain", [
    "万达萝岗",
    "萝岗万达影城",
  ]),
  c("wanda-wanshengwei-guangzhou", "万达影城万胜围店", "广州", "中国", ["IMAX氙灯"], "IMAX氙灯", ["万达万胜围"]),
  c("cgv-yuehuicheng-guangzhou", "CGV影城悦汇城店", "广州", "中国", ["IMAX"], "chain", [
    "CGV悦汇城",
    "CGV广州悦汇城",
    "CGV影城悦汇城IMAX店",
    "CGV影城荔湾悦汇城店",
    "荔湾CGV影城悦汇城店",
  ]),
  c("zhongying-nanfang-keyunlu-guangzhou", "中影南方影城科韵路店", "广州", "中国", ["IMAX"], "IMAX", [
    "中影南方科韵路",
    "中影南方影城IMAX科韵路店",
    "中影南方IMAX科韵路店",
  ]),
  c("lumiere-hesheng-guangzhou", "卢米埃影城合生店", "广州", "中国", ["IMAX"], "chain", [
    "卢米埃合生",
    "卢米埃影城合生广场店",
    "卢米埃影城合生广场IMAX店",
    "卢米埃影城海珠合生广场店",
    "海珠卢米埃影城合生广场店",
  ]),
  c("zhuying-sangong-guangzhou", "珠影市三宫影城", "广州", "中国", ["CINITY", "LED"], "chain", [
    "珠影市三宫CINITY LED影城",
    "市三宫影城",
  ]),
  c("zhongying-zhongchuanhui-guangzhou", "中影国际影城中船汇店", "广州", "中国", ["CINITY", "中国巨幕", "LED"], "CINITY", [
    "中影中船汇",
    "中影国际影城中船汇CINITY LED店",
  ]),
  c("tangde-baiyunhui-guangzhou", "唐德国际影城白云汇店", "广州", "中国", ["Dolby Cinema"], "chain", [
    "唐德白云汇",
  ]),
  c("jinyi-shawan-guangzhou", "金逸影城光美沙湾店", "广州", "中国", ["IMAX氙灯"], "chain", [
    "金逸沙湾",
    "金逸影城沙湾IMAX店",
  ]),
  c("zhongying-fenghuang-guangzhou", "中影凤凰影城", "广州", "中国", ["中国巨幕"], "chain", [
    "中影凤凰",
  ]),
  c("zhongying-jinshazhou-guangzhou", "中影国际影城金沙洲永旺店", "广州", "中国", ["中国巨幕"], "chain", [
    "中影金沙洲永旺",
  ]),
  /* 深圳 */
  c("mixc-shenzhen", "万象影城深圳湾店", "深圳", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万象影城深圳湾",
    "万象影城深圳湾万象城旗舰店",
    "深圳湾万象影城",
  ]),
  c("mixc-mixcworld-shenzhen", "万象影城万象城店", "深圳", "中国", ["Dolby Cinema"], "chain", [
    "万象影城深圳万象城店",
    "深圳万象影城",
  ]),
  c("cgv-zhuoyue-shenzhen", "CGV影城卓悦中心店", "深圳", "中国", ["IMAX激光", "4DX", "ScreenX"], "IMAX激光", [
    "CGV卓悦中心",
    "CGV影城卓悦中心激光IMAX店",
    "CGV影城卓悦中心IMAX激光店",
    "CGV影城福田卓悦中心店",
    "福田CGV影城卓悦中心店",
  ]),
  c("cgv-hongshan-shenzhen", "CGV影城红山6979店", "深圳", "中国", ["IMAX激光"], "IMAX激光", [
    "CGV红山6979",
    "CGV影城红山6979IMAX店",
    "CGV影城红山6979 IMAX激光店",
    "CGV影城龙华红山6979店",
    "龙华CGV影城红山6979店",
  ]),
  c("cgv-baoan-shenzhen", "CGV影城宝安壹方城店", "深圳", "中国", ["IMAX", "ScreenX"], "ScreenX", [
    "CGV宝安壹方城",
    "CGV影城宝安壹方城SCREENX店",
    "CGV影城壹方城店",
    "CGV影城壹方城IMAX店",
    "宝安CGV影城壹方城店",
  ]),
  c("emperor-pingan-shenzhen", "英皇电影城平安金融中心店", "深圳", "中国", ["IMAX激光"], "IMAX激光", [
    "英皇平安金融中心",
    "英皇电影城平安金融中心IMAX店",
    "英皇电影城平安金融中心IMAX激光店",
    "英皇电影城福田平安金融中心店",
    "福田英皇电影城平安金融中心店",
  ]),
  c("emperor-shangcheng-shenzhen", "英皇电影城深业上城店", "深圳", "中国", ["CINITY"], "CINITY", [
    "英皇深业上城",
    "英皇电影城深业上城CINITY店",
    "英皇电影城福田深业上城店",
    "福田英皇电影城深业上城店",
  ]),
  c("cinesky-yifangtiandi-shenzhen", "新天影院壹方天地店", "深圳", "中国", ["IMAX激光"], "chain", [
    "CINESKY新天影院",
    "新天影院壹方天地C区",
  ]),
  c("hoyts-shenzhenwan-shenzhen", "寰映影城深圳湾睿印店", "深圳", "中国", ["IMAX激光"], "IMAX激光", [
    "寰映深圳湾睿印",
    "寰映影城深圳湾店",
    "寰映影城深圳湾睿印激光IMAX店",
  ]),
  c("hoyts-luohu-shenzhen", "寰映影城罗湖天河城店", "深圳", "中国", ["CINITY"], "CINITY", [
    "寰映罗湖天河城",
    "寰映影城罗湖天河城CINITY店",
  ]),
  c("broadway-shenzhen", "百老汇电影中心万象天地店", "深圳", "中国", ["IMAX"], "IMAX", [
    "百老汇万象天地",
    "百老汇电影中心深圳",
    "Broadway Shenzhen",
    "百老汇电影中心IMAX万象天地店",
    "百老汇电影中心南山万象天地店",
    "南山百老汇电影中心万象天地店",
  ]),
  c("jinyi-baoan-shenzhen", "金逸影城宝安大仟里店", "深圳", "中国", ["IMAX激光"], "IMAX激光", [
    "金逸宝安大仟里",
    "金逸影城大仟里IMAX店",
    "金逸影城宝安大仟里IMAX激光店",
  ]),
  c("zhongying-huanlehaian-shenzhen", "中影国际影城欢乐海岸店", "深圳", "中国", ["IMAX", "CINITY"], "IMAX", [
    "中影欢乐海岸",
    "中影国际影城欢乐海岸CINITY店",
    "中影国际影城南山欢乐海岸店",
    "南山中影国际影城欢乐海岸店",
  ]),
  c("zhongying-henggang-shenzhen", "中影国际影城横岗店", "深圳", "中国", ["CINITY", "LED"], "CINITY", [
    "中影横岗",
    "中影国际影城横岗CINITY LED店",
  ]),
  c("bona-huangting-shenzhen", "博纳国际影城皇庭广场店", "深圳", "中国", [], "chain", [
    "博纳皇庭广场",
  ]),
  c("haian-wanfeng-shenzhen", "海岸影城万丰店", "深圳", "中国", ["CINITY", "LED"], "chain", [
    "海岸万丰",
    "海岸影城万丰CINITY LED店",
  ]),
  c("zhongying-nanfang-huaqiang-shenzhen", "中影南方影城华强广场店", "深圳", "中国", ["CINITY", "LED"], "CINITY", [
    "中影南方华强广场",
    "中影南方影城华强广场CINITY LED店",
  ]),
  c("bona-longgang-shenzhen", "博纳国际影城龙岗店", "深圳", "中国", ["中国巨幕"], "chain", [
    "博纳龙岗",
  ]),
  c("bona-longhua-shenzhen", "博纳国际影城龙华店", "深圳", "中国", ["中国巨幕"], "chain", [
    "博纳龙华",
  ]),
  c("zhongying-zhongxin-shenzhen", "中影国际影城福田中信广场店", "深圳", "中国", ["中国巨幕"], "chain", [
    "中影福田中信广场",
  ]),
  /* 东莞 */
  c("wanda-huanan-mall-dongguan", "万达影城华南MALL店", "东莞", "中国", ["IMAX GT"], "IMAX GT", [
    "万达华南MALL",
    "华南MALL万达影城",
    "万达影城华南MALL IMAX店",
    "IMAX GT激光",
  ]),
  c("wanda-nancheng-dongguan", "万达影城南城蜂汇店", "东莞", "中国", ["Dolby Cinema"], "Dolby Cinema", ["万达南城蜂汇"]),
  c("mixc-songshanhu-dongguan", "万象影城松山湖万象城店", "东莞", "中国", ["Dolby Cinema"], "chain", [
    "万象影城松山湖",
    "万象影城松山湖万象城杜比巨幕店",
  ]),
  c("huaxia-longwan-dongguan", "华夏CINITY影城龙湾奥莱店", "东莞", "中国", ["CINITY"], "CINITY", [
    "华夏影城龙湾奥莱店",
    "华夏CINITY龙湾奥莱",
  ]),
  c("zhongying-yitian-dongguan", "中影国际影城益田店", "东莞", "中国", ["中国巨幕"], "chain", [
    "中影益田",
  ]),
  /* 佛山 */
  c("wanda-jinshazhou-foshan", "万达影城金沙洲万达广场店", "佛山", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达金沙洲",
    "金沙洲万达影城",
    "万达影城金沙洲店",
  ]),
  c("zhongying-nanhai-foshan", "中影国际影城南海万科店", "佛山", "中国", ["中国巨幕"], "chain", [
    "中影南海万科",
  ]),
  c("zhongying-guicheng-foshan", "中影国际影城桂城万达广场店", "佛山", "中国", [], "chain", [
    "中影桂城万达广场",
    "万达影城桂城万达广场店",
  ]),
  c("broadway-foshan", "百老汇影城佛山店", "佛山", "中国", ["中国巨幕"], "chain", [
    "百老汇佛山",
  ]),
  c("lumiere-shunde-foshan", "卢米埃影城顺德店", "佛山", "中国", ["激光巨幕"], "chain", [
    "卢米埃顺德",
  ]),
  /* 珠海 */
  c("cgv-huanyucheng-zhuhai", "CGV影城环宇城店", "珠海", "中国", ["IMAX激光"], "IMAX激光", [
    "CGV环宇城",
    "CGV影城环宇城IMAX激光店",
  ]),
  c("zhongying-rongde-zhuhai", "中影CINITY影城融德广场店", "珠海", "中国", ["CINITY", "LED"], "CINITY", [
    "中影融德广场",
    "中影CINITY LED影城融德广场店",
    "中影影城融德广场店",
    "中影CINITY LED融德广场店",
  ]),
  c("wanda-doumen-zhuhai", "万达影城斗门万达广场店", "珠海", "中国", ["CINITY", "LED"], "chain", [
    "万达斗门",
  ]),
  c("zhongying-huafa-zhuhai", "中影国际影城华发商都店", "珠海", "中国", ["CINITY", "中国巨幕"], "中国巨幕", [
    "中影华发商都",
    "中影国际影城华发商都CINITY店",
  ]),
  c("zhongying-wanxianghui-zhuhai", "中影国际影城万象汇店", "珠海", "中国", ["CINITY", "LED"], "chain", [
    "中影珠海万象汇",
  ]),
  /* 中山 */
  c("zhongying-wanxianghui-zhongshan", "中影国际影城万象汇店", "中山", "中国", ["CINITY", "LED"], "chain", [
    "中影中山万象汇",
  ]),
  /* 汕头 */
  c("mixc-shantou", "万象影城汕头店", "汕头", "中国", ["Dolby Cinema"], "chain", [
    "汕头万象影城",
  ]),
  /* 成都 */
  c("emperor-ifs-chengdu", "英皇电影城IFS国金中心店", "成都", "中国", ["IMAX激光"], "IMAX激光", [
    "英皇IFS国金中心",
    "英皇电影城IFS店",
    "英皇电影城IFS国金中心IMAX激光店",
  ]),
  c("emperor-xinguang-chengdu", "英皇电影城新光天地店", "成都", "中国", ["IMAX激光"], "chain", [
    "英皇新光天地",
  ]),
  c("mixc-chengdu", "万象影城万象城店", "成都", "中国", ["IMAX激光"], "IMAX激光", [
    "万象影城成都万象城店",
    "成都万象影城",
    "万象影城成都万象城IMAX激光店",
  ]),
  c("palace-taikoo-chengdu", "太古里百丽宫影城", "成都", "中国", ["LUXE"], "chain", [
    "百丽宫太古里",
    "百丽宫影城太古里",
    "百丽宫影城LUXE太古里店",
  ]),
  c("palace-icd-chengdu", "百丽宫影城环贸ICD店", "成都", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "百丽宫环贸ICD",
    "百丽宫影城环贸ICD杜比店",
    "百丽宫影城Dolby Cinema环贸ICD店",
  ]),
  c("lumiere-chengdu", "卢米埃影城北城天街店", "成都", "中国", ["IMAX激光", "激光巨幕"], "激光巨幕", [
    "卢米埃北城天街",
    "卢米埃影城成都北城天街店",
    "中影紫荆影城北城天街店",
    "中影紫荆影城北城天街4K激光IMAX店",
  ]),
  c("zhongying-zijing-global-chengdu", "中影紫荆国际影城环球中心店", "成都", "中国", ["IMAX激光"], "chain", [
    "中影紫荆环球中心",
    "中影紫荆国际影城环球中心旗舰店",
  ]),
  c("zhongying-zijing-shuxin-chengdu", "中影紫荆国际影城蜀新天街店", "成都", "中国", ["CINITY"], "chain", [
    "中影紫荆蜀新天街",
    "中影紫荆国际影城CINITY蜀新天街店",
  ]),
  c("cgv-xingjuhui-jinnan-chengdu", "CGV星聚汇影城金楠店", "成都", "中国", ["IMAX"], "chain", [
    "CGV星聚汇金楠",
    "CGV星聚汇影城金楠IMAX店",
  ]),
  c("chengying-xinming-chengdu", "成影新明电影院", "成都", "中国", ["CINITY", "LED"], "CINITY", [
    "新明电影院",
    "成都成影新明电影院",
    "成影新明电影院店",
    "成影新明电影院CINITY LED店",
  ]),
  c("pacific-wangfujing-chengdu", "太平洋影城王府井店", "成都", "中国", ["中国巨幕"], "中国巨幕", ["太平洋王府井"]),
  c("pacific-donglai-chengdu", "太平洋影城东来印象店", "成都", "中国", ["CINITY", "LED"], "chain", [
    "太平洋东来印象",
    "太平洋影城东来印象旗舰店",
  ]),
  c("wanda-qingyang-chengdu", "万达影城青羊店", "成都", "中国", ["CINITY", "Dolby Cinema"], "Dolby Cinema", [
    "万达青羊",
    "万达影城青羊万达广场店",
    "万达影城青羊万达广场CINITY店",
  ]),
  c("wanda-shuangliu-chengdu", "万达影城双流店", "成都", "中国", ["CINITY", "Dolby Cinema"], "Dolby Cinema", [
    "万达双流",
    "万达影城双流万达广场店",
    "万达影城双流万达广场CINITY店",
  ]),
  c("zhengtian-chengdu", "正天影城", "成都", "中国", ["中国巨幕"], "chain", [
    "成都正天影城",
  ]),
  c("ume-chenghua-chengdu", "UME影城成华店", "成都", "中国", ["中国巨幕"], "chain", [
    "UME成华",
    "UME国际影城成华店",
  ]),
  /* 江油 */
  c("zhongying-jiangyou", "中影国际影城江油店", "江油", "中国", ["CINITY", "LED"], "chain", [
    "江油中影国际影城",
    "中影江油",
  ]),
  /* 宜宾 */
  c("pacific-yibin", "太平洋影城宜宾图书馆店", "宜宾", "中国", ["CINITY", "LED"], "chain", [
    "太平洋宜宾图书馆",
  ]),
  /* 杭州 */
  c("mixc-hangzhou", "万象影城万象城店", "杭州", "中国", ["IMAX激光"], "chain", [
    "万象影城杭州万象城店",
    "杭州万象影城",
    "万象影城万象城IMAX激光店",
  ]),
  c("zheying-xihu-hangzhou", "浙影时代影城西湖文化广场店", "杭州", "中国", ["IMAX激光", "CINITY", "LED"], "IMAX激光", ["浙影时代西湖文化广场"]),
  c("cgv-aoti-hangzhou", "CGV影城奥体印象城店", "杭州", "中国", ["CINITY", "Dolby Cinema", "4DX", "LED"], "Dolby Cinema", [
    "CGV奥体印象城",
    "CGV影城奥体印象城CINITY LED店",
    "CGV影城奥体印象城杜比店",
    "CGV影城奥体印象城杜比4DX店",
    "CGV影城萧山奥体印象城杜比店",
    "萧山CGV影城奥体印象城杜比店",
  ]),
  c("xingguang-raffles-hangzhou", "星光嘉映影城来福士店", "杭州", "中国", [], "chain", [
    "星光嘉映来福士",
    "星光嘉映影城来福士杜比巨幕店",
  ]),
  c("xingguang-xintiandi-hangzhou", "星光嘉映影城新天地店", "杭州", "中国", ["IMAX"], "IMAX", [
    "星光嘉映新天地",
    "星光嘉映影城新天地IMAX店",
    "星光嘉映IMAX新天地店",
  ]),
  c("ume-hangzhou", "UME影城杭州店", "杭州", "中国", [], "chain", [
    "UME国际影城杭州店",
  ]),
  c("lumiere-hangzhou", "卢米埃影城西溪天街店", "杭州", "中国", [], "chain", [
    "卢米埃西溪天街",
    "卢米埃影城杭州西溪天街店",
  ]),
  c("zhongying-qiantang-hangzhou", "中影国际影城钱塘梦乐城店", "杭州", "中国", ["CINITY", "LED"], "chain", [
    "中影钱塘梦乐城",
  ]),
  c("zhongying-xixi-hangzhou", "中影国际影城西溪印象城店", "杭州", "中国", ["中国巨幕"], "中国巨幕", ["中影西溪印象城"]),
  c("zhongying-liangzhu-hangzhou", "中影国际影城良渚永旺店", "杭州", "中国", ["CINITY", "中国巨幕"], "中国巨幕", [
    "中影良渚永旺",
    "中影国际影城良渚永旺CINITY店",
  ]),
  c("broadway-hangzhou", "百老汇影城杭州店", "杭州", "中国", ["中国巨幕"], "chain", [
    "百老汇杭州",
  ]),
  /* 宁波 */
  c("mixc-ningbo", "万象影城万象城店", "宁波", "中国", ["IMAX激光"], "chain", [
    "万象影城宁波万象城店",
    "宁波万象影城",
  ]),
  c("wanda-yinzhou-ningbo", "万达影城鄞州万达广场店", "宁波", "中国", ["IMAX激光"], "IMAX激光", [
    "万达鄞州",
    "鄞州万达影城",
  ]),
  c("wanda-jiangbei-ningbo", "万达影城江北万达广场店", "宁波", "中国", ["IMAX氙灯"], "IMAX氙灯", [
    "万达江北",
    "江北万达影城",
    "万达影城江北万达广场IMAX店",
  ]),
  c("ningbo-yingdu", "宁波影都东门口店", "宁波", "中国", ["CINITY", "LED"], "independent", [
    "宁波影都",
    "宁波影都东门口CINITY LED店",
  ]),
  c("zhongying-jiangshan-ningbo", "中影国际影城姜山万达店", "宁波", "中国", ["CINITY", "LED"], "chain", [
    "中影姜山万达",
  ]),
  c("zhongying-raffles-ningbo", "中影国际影城来福士店", "宁波", "中国", ["中国巨幕"], "chain", [
    "中影宁波来福士",
  ]),
  c("zhongying-liansheng-ningbo", "中影国际影城联盛店", "宁波", "中国", ["中国巨幕"], "chain", [
    "中影宁波联盛",
  ]),
  c("bona-beilun-ningbo", "博纳国际影城北仑店", "宁波", "中国", ["中国巨幕"], "chain", [
    "博纳北仑",
  ]),
  c("bona-dongyintai-ningbo", "博纳国际影城东银泰店", "宁波", "中国", ["中国巨幕"], "chain", [
    "博纳东银泰",
  ]),
  c("bona-hongtai-ningbo", "博纳国际影城宏泰店", "宁波", "中国", ["中国巨幕"], "chain", [
    "博纳宏泰",
  ]),
  c("yaolai-yinzhou-ningbo", "耀莱成龙影城鄞州店", "宁波", "中国", ["Dolby Cinema"], "chain", [
    "耀莱鄞州",
  ]),
  /* 嘉兴 */
  c("jiaying-yinhe-jiaxing", "嘉影银河影城合乐城店", "嘉兴", "中国", ["CINITY", "LED"], "CINITY", [
    "嘉影银河合乐城",
    "嘉影银河影城嘉兴合乐城店",
    "嘉影银河影城合乐城CINITY LED店",
  ]),
  /* 建德 */
  c("zhongying-shengde-jiande", "中影国际影城盛德广场店", "建德", "中国", ["CINITY", "LED"], "chain", [
    "建德中影国际影城",
    "中影建德盛德广场",
  ]),
  /* 南京 */
  c("xingfulanhai-huanyucheng-nanjing", "幸福蓝海国际影城环宇城店", "南京", "中国", ["IMAX激光"], "IMAX激光", [
    "幸福蓝海环宇城",
    "幸福蓝海国际影城南京环宇城店",
    "幸福蓝海国际影城IMAX激光环宇城店",
  ]),
  c("cgv-nanjing", "CGV影城金象城店", "南京", "中国", ["Dolby Cinema", "4DX"], "Dolby Cinema", [
    "CGV金象城",
    "CGV南京金象城",
    "金象城杜比影院ULTRA 4DX店",
    "CGV影城浦口金象城店",
    "浦口CGV影城金象城店",
  ]),
  c("palace-ifc-nanjing", "百丽宫影城国金中心店", "南京", "中国", ["CINITY", "LED"], "CINITY", [
    "百丽宫国金中心",
    "百丽宫影城CINITY LED国金中心店",
    "百丽宫CINITY LED国金中心店",
    "百丽宫影城建邺国金中心店",
    "建邺百丽宫影城国金中心店",
  ]),
  c("zhongying-himalaya-nanjing", "中影国际影城喜马拉雅店", "南京", "中国", ["CINITY", "LED"], "chain", [
    "中影喜马拉雅",
  ]),
  c("lumiere-nanjing", "卢米埃影城龙蟠汇店", "南京", "中国", ["IMAX激光"], "IMAX激光", [
    "卢米埃龙蟠汇",
    "卢米埃IMAX影城龙蟠汇激光店",
    "卢米埃影城龙蟠汇IMAX激光店",
    "卢米埃影城秦淮龙蟠汇店",
    "秦淮卢米埃影城龙蟠汇店",
  ]),
  c("lumiere-hongyang-nanjing", "卢米埃影城弘阳广场店", "南京", "中国", ["IMAX激光"], "IMAX", [
    "卢米埃弘阳广场",
    "卢米埃影城弘阳广场IMAX店",
    "卢米埃影城弘阳店",
    "卢米埃影城弘阳杜比全景声激光IMAX店",
    "卢米埃影城浦口弘阳店",
    "浦口卢米埃影城弘阳店",
  ]),
  c("lumiere-xianlin-nanjing", "卢米埃影城金鹰仙林天地店", "南京", "中国", [], "chain", [
    "卢米埃金鹰仙林天地",
    "卢米埃影城金鹰仙林店",
  ]),
  c("wanda-nanjing", "万达影城江宁太阳城店", "南京", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达江宁太阳城",
    "江宁万达影城",
  ]),
  c("wanda-xinjiekou-nanjing", "万达影城新街口印象城店", "南京", "中国", ["CINITY"], "chain", [
    "万达新街口印象城",
    "万达影城新街口印象汇店",
    "万达影城新街口印象汇CINITY店",
    "万达影城新街口店新街口印象汇店",
    "新街口店万达影城新街口印象汇店",
  ]),
  c("jinyi-jiangning-nanjing", "金逸影城光美江宁店", "南京", "中国", ["IMAX"], "IMAX", [
    "金逸光美江宁",
    "金逸影城江宁IMAX店",
    "金逸影城光美江宁IMAX店",
  ]),
  c("hengdian-shuiyoucheng-nanjing", "横店电影城水游城店", "南京", "中国", [], "chain", ["横店水游城"]),
  c("ume-xuanwu-nanjing", "UME影城玄武店", "南京", "中国", [], "chain", [
    "UME玄武",
  ]),
  /* 苏州 */
  c("suyi-suzhou", "苏艺影城艺术中心店", "苏州", "中国", ["IMAX激光"], "IMAX激光", [
    "苏艺影城",
    "苏艺影城艺术中心IMAX激光店",
    "苏艺影城艺术中心IMAX店",
    "苏艺影城园区艺术中心店",
    "园区苏艺影城艺术中心店",
  ]),
  c("cgv-suzhou", "CGV影城苏州中心店", "苏州", "中国", ["IMAX"], "IMAX", [
    "CGV苏州中心",
    "CGV影城苏州中心IMAX店",
  ]),
  c("cgv-dayuecheng-suzhou", "CGV影城大悦城店", "苏州", "中国", [], "chain", ["CGV苏州大悦城"]),
  c("suzhouwan-imax-suzhou", "苏州湾IMAX超级影城", "苏州", "中国", ["IMAX"], "IMAX", [
    "苏州湾影城",
    "苏州湾超级影城",
    "吴江苏州湾超级影城",
  ]),
  c("ume-shishan-suzhou", "UME影城狮山店", "苏州", "中国", ["中国巨幕"], "中国巨幕", ["UME狮山"]),
  c("zhongying-huayangcheng-suzhou", "中影国际影城花样城店", "苏州", "中国", ["中国巨幕"], "chain", [
    "中影花样城",
  ]),
  c("zhongying-huilin-suzhou", "中影国际影城汇邻店", "苏州", "中国", ["中国巨幕"], "chain", [
    "中影汇邻",
  ]),
  c("zhongying-lehui-suzhou", "中影国际影城乐汇店", "苏州", "中国", ["中国巨幕"], "chain", [
    "中影乐汇",
  ]),
  /* 昆山 */
  c("zhongying-huayuancheng-kunshan", "中影国际影城昆山花园城店", "昆山", "中国", ["CINITY", "LED"], "CINITY", [
    "昆山中影国际影城",
    "中影昆山花园城",
    "中影国际影城昆山花园城CINITY LED店",
  ]),
  /* 苏州 */
  c("sfc-yinshanhu-suzhou", "SFC上影影城尹山湖店", "苏州", "中国", ["CINITY", "LED"], "CINITY", [
    "SFC上影尹山湖",
    "上影影城尹山湖CINITY LED店",
    "SFC上影CINITY LED尹山湖店",
  ]),
  /* 昆山 */
  c("mixc-kunshan", "万象影城昆山万象汇店", "昆山", "中国", ["IMAX激光"], "IMAX激光", [
    "万象影城昆山万象汇",
    "昆山万象影城",
    "万象影城昆山万象汇IMAX激光店",
  ]),
  /* 苏州 */
  c("renheng-lianhe-suzhou", "仁恒仓街联和影城", "苏州", "中国", [], "independent", [
    "联和影城",
    "仁恒仓街影城",
  ]),
  /* 无锡 */
  c("jinyi-huiju-wuxi", "金逸影城光美荟聚店", "无锡", "中国", ["IMAX激光"], "IMAX激光", [
    "金逸光美荟聚",
    "金逸影城荟聚IMAX店",
    "金逸影城光美荟聚IMAX激光店",
  ]),
  c("cgv-babai-ban-wuxi", "CGV影城八佰伴中心店", "无锡", "中国", ["IMAX激光"], "IMAX激光", [
    "CGV八佰伴中心",
    "CGV影城八佰伴中心IMAX激光店",
    "万达影城江阴八佰伴店",
    "CGV影城锡山八佰伴中心店",
    "锡山CGV影城八佰伴中心店",
    "CGV影城宜兴八佰伴店",
  ]),
  c("dashijie-dayuecheng-wuxi", "大世界影城大悦城店", "无锡", "中国", ["IMAX激光"], "chain", [
    "大世界大悦城",
  ]),
  c("dashijie-boda-wuxi", "大世界影城博大店", "无锡", "中国", ["中国巨幕"], "chain", [
    "大世界博大",
  ]),
  c("palace-wuxi", "百丽宫影城无锡店", "无锡", "中国", ["中国巨幕"], "chain", [
    "百丽宫无锡",
  ]),
  c("zhongying-jialai-wuxi", "中影嘉莱影城", "无锡", "中国", ["CINITY", "LED"], "chain", [
    "中影嘉莱",
    "中影嘉莱影城CINITY LED",
  ]),
  /* 徐州 */
  c("zhongying-hengsheng-xuzhou", "中影国际影城恒盛店", "徐州", "中国", ["CINITY", "LED"], "chain", [
    "中影徐州恒盛",
    "中影国际影城徐州恒盛店",
  ]),
  /* 武汉 */
  c("wanda-wuhan", "万达影城汉街万达广场店", "武汉", "中国", ["IMAX激光", "Dolby Cinema"], "chain", [
    "万达汉街",
    "汉街万达影城",
  ]),
  c("wanda-jianghanlu-wuhan", "万达影城江汉路悦荟广场店", "武汉", "中国", ["Dolby Cinema"], "Dolby Cinema", ["万达江汉路悦荟广场"]),
  c("wanda-qunxingcheng-wuhan", "万达影城群星城店", "武汉", "中国", ["CINITY", "LED"], "chain", [
    "万达群星城",
    "武汉万达影城群星城CINITY LED店",
  ]),
  c("mengshidai-more-wuhan", "梦时代摩尔影城", "武汉", "中国", ["IMAX激光"], "chain", [
    "梦时代摩尔",
  ]),
  c("baimeihui-henglong-wuhan", "百美汇影城恒隆广场店", "武汉", "中国", ["IMAX激光"], "chain", [
    "百美汇恒隆广场",
  ]),
  c("wushang-more-wuhan", "武商摩尔影城", "武汉", "中国", ["IMAX激光"], "chain", [
    "武商摩尔IMAX影城",
  ]),
  c("jinyi-wangjiawan-wuhan", "金逸影城王家湾店", "武汉", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "金逸王家湾",
    "金逸影城汉阳王家湾店",
    "汉阳金逸影城王家湾店",
  ]),
  c("mixc-wuhan", "万象影城万象城店", "武汉", "中国", ["Dolby Cinema"], "chain", [
    "万象影城武汉万象城店",
    "武汉万象影城",
  ]),
  c("cgv-kaide-wuhan", "CGV影城凯德店", "武汉", "中国", ["IMAX"], "IMAX", [
    "CGV凯德",
    "CGV影城凯德IMAX店",
  ]),
  c("cgv-hongshan-wuhan", "CGV影城洪山万科店", "武汉", "中国", ["IMAX激光"], "IMAX激光", ["CGV洪山万科"]),
  c("zhongying-guanggu-wuhan", "中影国际影城光谷步行街天河店", "武汉", "中国", ["CINITY", "LED"], "CINITY", [
    "中影光谷步行街天河",
    "中影国际影城光谷天河CINITY店",
    "中影国际影城光谷步行街天河CINITY店",
  ]),
  c("npw-wuhan", "NPW影城武汉新天地店", "武汉", "中国", ["CINITY", "LED"], "CINITY", [
    "NPW影城",
    "NPW影城武汉新天地CINITY LED",
    "NPW影城新天地店",
    "NPW影城新天地CINITY LED杜比全景声店",
  ]),
  c("starx-weilaizhongxin-wuhan", "星轶影城武汉万科未来中心店", "武汉", "中国", ["LED"], "chain", [
    "星轶STARX LED巨幕影城",
    "星轶影城万科未来中心店",
  ]),
  /* 西安 */
  c("hoyts-huiju-xian", "寰映影城荟聚店", "西安", "中国", ["IMAX激光"], "chain", [
    "寰映荟聚",
    "寰映影城西安荟聚店",
  ]),
  c("wanda-xian", "万达影城高新万达广场店", "西安", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达高新",
    "高新万达影城",
  ]),
  c("mixc-xian", "万象影城万象天地店", "西安", "中国", ["激光巨幕"], "激光巨幕", [
    "万象影城万象天地HALO巨幕店",
    "万象天地万象影城",
    "万象影城西安万象天地店",
    "万象影城西安万象天地HALO巨幕店",
  ]),
  c("oscar-jinhua-xian", "奥斯卡国际影城金花店", "西安", "中国", [], "chain", ["奥斯卡金花"]),
  c("oscar-yitian-xian", "奥斯卡国际影城益田店", "西安", "中国", [], "chain", ["奥斯卡益田"]),
  c("oscar-xidigang-xian", "奥斯卡国际影城熙地港店", "西安", "中国", [], "chain", ["奥斯卡熙地港"]),
  c("oscar-yangguang-xian", "奥斯卡国际影城阳光店", "西安", "中国", ["中国巨幕"], "chain", [
    "奥斯卡阳光",
  ]),
  c("zhongying-datagnxishi-xian", "中影国际影城大唐西市店", "西安", "中国", [], "chain", [
    "中影大唐西市",
    "中影国际影城大唐西市临境音店",
    "中影国际影城大唐西市4K临境音店",
  ]),
  c("cgv-xian", "CGV影城万象城店", "西安", "中国", [], "chain", [
    "CGV万象城",
    "CGV西安万象城",
  ]),
  c("xingfulanhai-lehui-xian", "幸福蓝海国际影城乐荟中心店", "西安", "中国", ["IMAX"], "IMAX", [
    "幸福蓝海乐荟中心",
    "幸福蓝海国际影城乐荟中心IMAX店",
  ]),
  c("womei-chanba-xian", "沃美影城浐灞印象城店", "西安", "中国", ["IMAX"], "IMAX", [
    "沃美浐灞印象城",
    "沃美影城浐灞印象城IMAX店",
  ]),
  /* 重庆 */
  c("wanda-chongqing", "万达影城南坪万达广场店", "重庆", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达南坪",
    "南坪万达影城",
  ]),
  c("wanda-shapingba-chongqing", "万达影城沙坪坝万达广场店", "重庆", "中国", [], "chain", [
    "万达沙坪坝",
  ]),
  c("mixc-danzishi-chongqing", "万象影城弹子石店", "重庆", "中国", ["IMAX激光"], "chain", [
    "万象影城弹子石",
    "万象影城弹子石IMAX店",
  ]),
  c("ume-yuzhong-chongqing", "UME影城渝中店", "重庆", "中国", ["中国巨幕"], "中国巨幕", [
    "UME渝中",
    "UME国际影城渝中店",
  ]),
  c("ume-jiangbei-chongqing", "UME影城江北店", "重庆", "中国", ["中国巨幕"], "中国巨幕", ["UME江北"]),
  c("ume-jiefangbei-chongqing", "UME影城解放碑店", "重庆", "中国", ["中国巨幕"], "中国巨幕", [
    "UME解放碑",
    "万达影城解放碑店",
    "苏宁影城解放碑店",
    "保利万和解放碑国际影城",
    "保利万和解放碑国际店",
  ]),
  c("ume-beichengtianjie-chongqing", "UME影城北城天街店", "重庆", "中国", ["CINITY"], "CINITY", [
    "UME北城天街",
    "UME影城北城天街CINITY店",
  ]),
  c("emperor-xinguangli-chongqing", "英皇电影城新光里店", "重庆", "中国", [], "chain", [
    "英皇新光里",
    "英皇电影城新光里+店",
  ]),
  c("yingjia-jinyuan-chongqing", "英嘉国际影城金源店", "重庆", "中国", ["CINITY"], "CINITY", [
    "英嘉重庆金源",
    "英嘉国际影城金源CINITY店",
  ]),
  c("yingjia-guanyinqiao-chongqing", "英嘉国际影城观音桥店", "重庆", "中国", ["CINITY"], "CINITY", [
    "英嘉观音桥",
    "英嘉国际影城观音桥CINITY店",
    "苏宁影城观音桥店",
  ]),
  c("perfect-world-jiangbeizui-chongqing", "完美世界影城江北嘴店", "重庆", "中国", ["IMAX"], "chain", [
    "完美世界江北嘴",
    "越界影城江北嘴店",
    "越界IMAX江北嘴店",
  ]),
  c("m3-castle-chongqing", "M³电影城堡", "重庆", "中国", [], "independent", [
    "M3电影城堡",
    "重庆M³电影城堡",
  ]),
  c("wanhe-guotai-chongqing", "映联万和国际影城国泰店", "重庆", "中国", ["中国巨幕"], "chain", [
    "映联万和国泰",
    "万和国际影城国泰店",
  ]),
  /* 天津 */
  c("mixc-tianjin", "万象影城万象城店", "天津", "中国", ["IMAX激光"], "IMAX激光", [
    "万象影城天津万象城店",
    "天津万象影城",
    "万象影城万象城IMAX激光店",
    "万象影城天津万象城IMAX激光店",
  ]),
  c("palace-kerry-tianjin", "百丽宫影城嘉里中心店", "天津", "中国", ["LUXE"], "LUXE", [
    "百丽宫嘉里中心",
    "百丽宫影城嘉里中心LUXE店",
    "百丽宫影城嘉里汇店",
  ]),
  c("capital-tianjin", "首都电影院天津店", "天津", "中国", ["中国巨幕"], "中国巨幕", [
    "首都电影院天津",
    "河东未来广场",
    "首都电影院天津店中国巨幕店",
  ]),
  c("ume-tianjin", "UME影城天津店", "天津", "中国", ["中国巨幕"], "chain", [
    "UME国际影城天津店",
  ]),
  c("zhongying-jinnan-tianjin", "中影国际影城津南永旺店", "天津", "中国", ["中国巨幕"], "中国巨幕", ["中影津南永旺"]),
  c("womei-meijiang-tianjin", "沃美影城梅江天街店", "天津", "中国", ["CINITY", "LED"], "CINITY", [
    "沃美梅江天街",
    "沃美影城龙湖梅江天街店",
    "沃美影城龙湖梅江天街CINITY LED店",
  ]),
  c("cgv-tianjin", "CGV影城梅江店", "天津", "中国", ["ScreenX"], "ScreenX", [
    "CGV梅江",
    "CGV影城梅江SCREENX店",
  ]),
  c("perfect-world-huanyucheng-tianjin", "完美世界影城环宇城店", "天津", "中国", ["CINITY"], "CINITY", [
    "完美世界环宇城",
    "完美世界影城环宇城CINITY店",
  ]),
  /* 长沙 */
  c("vhc-yundahui-changsha", "VHC维港影城运达汇店", "长沙", "中国", ["IMAX激光"], "IMAX激光", [
    "维港影城运达汇",
    "VHC维港影城",
    "VHC维港影城运达汇激光IMAX店",
  ]),
  c("hoyts-huiju-changsha", "寰映影城荟聚店", "长沙", "中国", ["IMAX激光"], "IMAX激光", [
    "寰映长沙荟聚",
    "寰映影城长沙荟聚店",
    "寰映影城荟聚激光IMAX店",
  ]),
  c("wanda-changsha", "万达影城华创店", "长沙", "中国", ["Dolby Cinema"], "chain", [
    "万达华创",
    "华创万达影城",
  ]),
  c("emperor-ifs-changsha", "英皇影城国金中心店", "长沙", "中国", [], "chain", [
    "英皇国金中心",
    "英皇电影城国金中心店",
  ]),
  c("zhongying-xingsha-changsha", "中影国际影城星沙永旺店", "长沙", "中国", ["CINITY", "LED"], "CINITY", [
    "中影星沙永旺",
    "中影国际影城星沙永旺CINITY LED店",
  ]),
  c("zhongying-xiangjiang-changsha", "中影国际影城湘江永旺店", "长沙", "中国", ["CINITY", "LED"], "chain", [
    "中影湘江永旺",
  ]),
  c("yinxing-letian-changsha", "银兴乐天影城", "长沙", "中国", ["中国巨幕"], "chain", [
    "银兴乐天",
  ]),
  /* 永州 */
  c("zhongying-chuntian-yongzhou", "中影国际影城春天广场店", "永州", "中国", ["CINITY", "LED"], "chain", [
    "永州中影国际影城",
    "中影永州春天广场",
  ]),
  /* 益阳 */
  c("zhongying-haiyangcheng-yiyang", "中影国际影城海洋城店", "益阳", "中国", ["CINITY", "LED"], "chain", [
    "益阳中影国际影城",
    "中影益阳海洋城",
  ]),
  /* 济南 */
  c("wanda-jinan", "万达影城高新店", "济南", "中国", ["IMAX激光"], "IMAX激光", [
    "万达济南高新",
    "万达影城济南高新店",
  ]),
  c("wanda-shimao-jinan", "万达影城世茂广场店", "济南", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达世茂广场",
    "济南万达影城世茂广场店",
  ]),
  c("mixc-jinan", "万象影城万象城店", "济南", "中国", ["IMAX激光"], "IMAX激光", [
    "万象影城济南万象城店",
    "济南万象影城",
    "万象影城万象城IMAX激光店",
    "万象影城济南万象城IMAX激光店",
  ]),
  c("cgv-longhu-jinan", "CGV影城龙湖天街店", "济南", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "CGV龙湖天街",
    "龙湖天街店",
    "龙湖天街杜比影院店",
  ]),
  c("palace-henglong-jinan", "百丽宫影城恒隆广场店", "济南", "中国", ["LUXE"], "chain", ["百丽宫恒隆广场"]),
  c("womei-beichen-jinan", "沃美影城龙湖北宸天街店", "济南", "中国", ["CINITY", "LED"], "chain", [
    "沃美龙湖北宸天街",
    "济南沃美影城",
  ]),
  /* 青岛 */
  c("wanda-qingdao", "万达影城李沧店", "青岛", "中国", ["IMAX激光"], "chain", [
    "万达李沧",
    "李沧万达影城",
  ]),
  c("starx-huangdao-qingdao", "星轶影城黄岛吾悦广场店", "青岛", "中国", ["IMAX"], "chain", [
    "星轶IMAX影城",
    "星轶影城黄岛吾悦广场旗舰店",
  ]),
  c("xihaian-jiajia-qingdao", "青岛西海岸电影城家佳源店", "青岛", "中国", [], "chain", [
    "西海岸电影城",
    "青岛西海岸电影城",
  ]),
  /* 厦门 */
  c("hoyts-haishangshijie-xiamen", "万达寰映影城海上世界店", "厦门", "中国", ["IMAX激光"], "chain", [
    "寰映影城海上世界店",
    "万达寰映海上世界",
  ]),
  c("mixc-xiamen", "万象影城万象城店", "厦门", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万象影城厦门万象城店",
    "厦门万象影城",
  ]),
  c("huayi-centre-xiamen", "华谊兄弟电影中心", "厦门", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "华谊兄弟电影中心厦门",
    "厦门华谊兄弟电影中心",
  ]),
  c("jinyi-xiamen", "金逸影城光美五缘湾店", "厦门", "中国", [], "chain", [
    "金逸光美五缘湾",
    "金逸影城五缘湾店",
    "金逸影城光美五缘湾MX4D店",
  ]),
  c("zhongying-jumu-tongan-xiamen", "中影巨幕国际影城同安爱琴海店", "厦门", "中国", ["CINITY", "LED"], "CINITY", [
    "中影巨幕同安爱琴海",
    "中影巨幕国际影城同安爱琴海CINITY LED店",
    "中影影城同安爱琴海店",
    "中影影城巨幕同安爱琴海店",
  ]),
  c("zhongying-xingmei-robinson-xiamen", "中影星美国际影城罗宾森购物广场店", "厦门", "中国", ["CINITY"], "CINITY", [
    "中影星美罗宾森购物广场",
    "中影星美国际影城罗宾森CINITY店",
    "中影星美影城罗宾森广场店",
    "中影星美影城罗宾森广场CINITY店",
  ]),
  c("perfect-world-zhonghuacheng-xiamen", "完美世界影城中华城店", "厦门", "中国", [], "chain", ["完美世界中华城"]),
  /* 福州 */
  c("jinyi-haixia-fuzhou", "金逸影城海峡文化艺术中心店", "福州", "中国", ["IMAX激光"], "IMAX激光", [
    "金逸海峡文化艺术中心",
    "海峡文化艺术中心金逸影城",
    "金逸影城海峡文化艺术中心IMAX激光店",
  ]),
  c("jinyi-wanbao-fuzhou", "金逸影城万宝商圈店", "福州", "中国", ["IMAX"], "IMAX", [
    "金逸万宝商圈",
    "金逸影城万宝IMAX店",
    "金逸IMAX万宝商圈店",
  ]),
  c("wanda-gaoxin-fuzhou", "万达影城高新万达广场店", "福州", "中国", ["IMAX激光"], "IMAX激光", [
    "万达福州高新",
    "万达影城高新万达广场IMAX激光店",
  ]),
  c("wanda-fuzhou", "万达影城金融街万达广场店", "福州", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达金融街",
    "金融街万达影城",
  ]),
  c("wanda-cangshan-fuzhou", "万达影城仓山万达广场店", "福州", "中国", [], "chain", ["万达仓山"]),
  c("mixc-fuzhou", "万象影城福州万象城店", "福州", "中国", ["激光巨幕"], "激光巨幕", [
    "万象影城福州万象城HALO巨幕店",
    "福州万象影城",
  ]),
  c("zhongying-wusibei-fuzhou", "中影国际影城五四北泰禾广场店", "福州", "中国", ["中国巨幕"], "chain", [
    "中影五四北泰禾广场",
  ]),
  /* 泉州 */
  c("wanda-jinhua-quanzhou", "万达影城金花人民广场店", "泉州", "中国", ["CINITY", "LED"], "chain", [
    "万达金花人民广场",
    "泉州万达影城",
  ]),
  /* 昆明 */
  c("dadou-kunming", "大都激光IMAX影院", "昆明", "中国", ["IMAX激光"], "independent", [
    "大都LCC光魔影院",
    "大都影院",
    "昆明大都IMAX",
  ]),
  c("wanda-kunming", "万达影城西山万达广场店", "昆明", "中国", ["IMAX激光"], "IMAX激光", [
    "万达西山",
    "西山万达影城",
    "万达影城西山万达广场IMAX激光店",
  ]),
  c("wanda-zhengyifang-kunming", "万达影城正义坊店", "昆明", "中国", ["Dolby Cinema"], "Dolby Cinema", ["万达正义坊"]),
  c("broadway-shuncheng-kunming", "百老汇影城顺城店", "昆明", "中国", ["IMAX氙灯"], "chain", [
    "百老汇顺城",
    "百老汇影城顺城IMAX店",
  ]),
  c("mixc-kunming", "万象影城万象城店", "昆明", "中国", ["激光巨幕"], "激光巨幕", [
    "万象影城昆明万象城店",
    "万象影城万象城HALO巨幕店",
    "万象影城昆明万象城HALO巨幕店",
  ]),
  c("yingjia-jinyuan-kunming", "英嘉国际影城金源店", "昆明", "中国", ["CINITY"], "CINITY", [
    "英嘉昆明金源",
    "英嘉国际影城金源CINITY店",
  ]),
  c("hengdian-dayuecheng-kunming", "横店电影城大悦城店", "昆明", "中国", ["激光巨幕"], "激光巨幕", [
    "横店大悦城",
    "横店电影城横影巨幕S-PLUS大悦城店",
    "横影巨幕S-PLUS",
  ]),
  /* 郑州 */
  c("wanda-zhengzhou", "万达影城二七万达广场店", "郑州", "中国", ["IMAX激光"], "IMAX激光", [
    "万达二七",
    "二七万达影城",
    "万达影城二七万达广场IMAX激光店",
  ]),
  c("cgv-zhengzhou", "CGV影城信万广场店", "郑州", "中国", ["IMAX激光"], "IMAX激光", [
    "CGV信万广场",
    "CGV郑州信万广场",
    "CGV影城信万广场IMAX激光店",
  ]),
  c("cgv-zhenghongcheng-zhengzhou", "CGV影城正弘城店", "郑州", "中国", ["IMAX氙灯"], "IMAX氙灯", [
    "CGV正弘城",
    "CGV影城正弘城IMAX店",
  ]),
  c("oscar-dashanghai-zhengzhou", "奥斯卡国际影城大上海店", "郑州", "中国", ["中国巨幕"], "中国巨幕", [
    "奥斯卡大上海",
    "奥斯卡国际影城大上海CGS店",
    "大上海国际影城",
  ]),
  c("zhongying-guomao-zhengzhou", "中影国贸影城国贸360店", "郑州", "中国", [], "chain", [
    "中影国贸影城",
    "中影国贸360",
  ]),
  /* 沈阳 */
  c("liaoning-science-museum-imax", "辽宁省科技馆IMAX影厅", "沈阳", "中国", ["IMAX GT"], "archive", [
    "辽宁省科学技术馆IMAX影厅",
    "辽宁省科技馆万达影城",
    "辽宁科技馆IMAX",
  ]),
  c("wanda-shenyang", "万达影城奥体万达广场店", "沈阳", "中国", ["IMAX激光"], "chain", [
    "万达奥体",
    "奥体万达影城",
  ]),
  c("wanda-beiyilu-shenyang", "万达影城北一路万达广场店", "沈阳", "中国", ["IMAX激光"], "chain", [
    "万达北一路",
    "万达影城北一路IMAX激光店",
  ]),
  c("mixc-changbai-shenyang", "万象影城长白万象汇店", "沈阳", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万象影城长白万象汇",
    "沈阳万象影城",
    "万象长白万象汇杜比影院店",
  ]),
  /* 大连 */
  c("wanda-dalian", "万达影城和平广场店", "大连", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达和平广场",
    "万达影城凯德和平广场店",
    "大连万达影城和平店",
    "万达影城和平店",
  ]),
  c("wanda-jingkai-dalian", "万达影城经开万达广场店", "大连", "中国", ["IMAX激光"], "IMAX激光", [
    "万达经开",
    "万达影城经开万达广场IMAX激光店",
  ]),
  c("bona-dalian", "博纳国际影城大连店", "大连", "中国", ["中国巨幕"], "chain", [
    "博纳大连",
  ]),
  /* 哈尔滨 */
  c("wanda-harbin", "儒意影城（哈东万达广场店）", "哈尔滨", "中国", ["IMAX GT"], "IMAX GT", [
    "万达哈东",
    "哈东万达影城",
    "哈东万达广场店已更名儒意影城",
    "儒意影城",
    "哈尔滨万达哈东",
    "万达影城哈东万达广场店",
  ]),
  c("mixc-harbin", "万象影城万象汇店", "哈尔滨", "中国", ["IMAX激光"], "IMAX激光", [
    "万象影城哈尔滨万象汇店",
    "哈尔滨万象影城",
    "万象影城哈尔滨万象汇IMAX激光店",
  ]),
  c("wanda-haxi-harbin", "万达影城哈西万达广场店", "哈尔滨", "中国", ["IMAX激光"], "IMAX激光", [
    "万达哈西",
    "万达影城哈西万达广场IMAX激光店",
  ]),
  c("yuanhong-daowai-harbin", "缘虹影城道外店", "哈尔滨", "中国", ["CINITY", "LED"], "CINITY", [
    "缘虹CINITY LED巨幕影城",
    "缘虹影城",
    "缘虹CINITY LED 4K巨幕道外店",
  ]),
  /* 合肥 */
  c("zhongying-1912-hefei", "中影国际影城1912店", "合肥", "中国", ["中国巨幕"], "chain", [
    "中影1912",
    "合肥中影国际影城1912店",
  ]),
  c("zhongying-baida-hefei", "中影国际影城百大心悦城店", "合肥", "中国", [], "chain", ["中影百大心悦城"]),
  c("zhongying-zhengda-hefei", "中影国际影城正大广场店", "合肥", "中国", [], "chain", ["中影正大广场"]),
  c("zhongying-zhonghuancheng-hefei", "中影国际影城中环城店", "合肥", "中国", [], "chain", ["中影中环城"]),
  c("wanda-hefei", "万达影城包河万达广场店", "合肥", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达包河",
    "包河万达影城",
  ]),
  c("yingjia-hefei", "英嘉电影中心合肥店", "合肥", "中国", ["CINITY", "LED"], "chain", [
    "英嘉电影中心",
    "英嘉电影中心合肥CINITY LED店",
  ]),
  c("huanlexinghui-hefei", "欢乐星会影城胜利广场店", "合肥", "中国", ["CINITY", "LED"], "CINITY", [
    "欢乐星会胜利广场",
    "欢乐星会影城胜利广场CINITY LED店",
  ]),
  c("womei-hefei", "沃美影城合肥店", "合肥", "中国", [], "chain", [
    "沃美合肥",
  ]),
  /* 贵阳 */
  c("yuejie-guiyang", "越界影城未来方舟店", "贵阳", "中国", ["IMAX激光"], "IMAX激光", [
    "越界影城",
    "越界影城未来方舟IMAX店",
    "越界影城未来方舟双店",
    "越界影城未来方舟双激光IMAX店",
  ]),
  c("cgv-yinxiangcheng-guiyang", "CGV影城贵阳印象城店", "贵阳", "中国", ["IMAX激光"], "IMAX激光", [
    "CGV贵阳印象城",
    "CGV影城贵阳印象城IMAX店",
    "CGV影城印象城店",
    "CGV影城印象城IMAX激光店",
  ]),
  c("wanda-guiyang", "万达影城中大广场店", "贵阳", "中国", ["IMAX激光"], "IMAX激光", [
    "万达中大广场",
    "万达影城中大广场IMAX激光店",
  ]),
  c("mixc-guiyang", "万象影城贵阳万象城店", "贵阳", "中国", ["激光巨幕"], "激光巨幕", [
    "万象影城贵阳万象城HALO巨幕店",
    "贵阳万象影城",
    "万象影城贵阳万象汇店",
  ]),
  c("yingjia-shijijinyuan-guiyang", "英嘉电影中心世纪金源店", "贵阳", "中国", ["CINITY"], "chain", [
    "英嘉世纪金源",
    "英嘉电影中心CINITY SPACE世纪金源店",
  ]),
  c("yingjia-haitun-guiyang", "英嘉电影中心海豚广场店", "贵阳", "中国", ["CINITY"], "chain", [
    "英嘉海豚广场",
  ]),
  c("zhongying-nanfang-huaguoyuan-guiyang", "中影南方影城花果园店", "贵阳", "中国", ["CINITY", "LED"], "CINITY", [
    "中影南方花果园",
    "中影南方影城花果园购物中心CINITY LED店",
  ]),
  c("xingkong-poly-guiyang", "星空保利温泉巨幕影城", "贵阳", "中国", ["中国巨幕"], "chain", [
    "星空保利温泉影城",
  ]),
  /* 南宁 */
  c("wanda-qingxiu-nanning", "万达影城青秀万达广场店", "南宁", "中国", ["IMAX激光", "Dolby Cinema"], "IMAX激光", [
    "万达青秀",
    "青秀万达影城",
  ]),
  c("minzu-minzudadao-nanning", "民族影城民族大道店", "南宁", "中国", ["IMAX激光"], "IMAX激光", [
    "民族影城",
    "民族影城民族大道IMAX激光店",
    "民族大道店",
    "民族大道IMAX激光店",
  ]),
  c("minzu-dongge-nanning", "民族影城东葛绿地店", "南宁", "中国", ["CINITY"], "CINITY", [
    "民族东葛绿地",
    "民族影城东葛绿地CINITY店",
    "东葛绿地店",
    "东葛绿地CINITY店",
  ]),
  c("yongheng-jingzuan-nanning", "永恒晶钻影城西大店", "南宁", "中国", ["CINITY", "LED"], "chain", [
    "永恒晶钻影城",
    "永恒·晶钻CINITY LED影城西大店",
  ]),
  c("womei-lijiacheng-nanning", "沃美影城力家城店", "南宁", "中国", ["CINITY", "LED"], "chain", [
    "沃美力家城",
  ]),
  c("zhongying-qingxiu-hangyang-nanning", "中影国际影城青秀航洋城店", "南宁", "中国", ["中国巨幕"], "chain", [
    "中影青秀航洋城",
  ]),
  /* 兰州 */
  c("wanda-chengguan-lanzhou", "万达影城城关广场店", "兰州", "中国", ["IMAX激光"], "chain", [
    "万达城关广场",
    "兰州万达影城",
  ]),
  c("kongjianzhan-lanzhou", "空间站影城兰州中心店", "兰州", "中国", ["IMAX激光"], "chain", [
    "空间站影城",
    "空间站影城兰州中心IMAX店",
  ]),
  c("starx-anning-lanzhou", "星轶影城安宁吾悦广场店", "兰州", "中国", ["激光巨幕"], "chain", [
    "星轶安宁吾悦广场",
    "星轶STARX影城安宁吾悦广场店",
  ]),
  c("tianmu-shengda-lanzhou", "天慕国际影城盛达店", "兰州", "中国", [], "independent", [
    "天慕国际影城",
  ]),
  c("xinxing-guangdian-lanzhou", "兰州新兴影城广电中心店", "兰州", "中国", [], "independent", [
    "新兴影城",
    "兰州新兴影城",
  ]),
  /* 太原 */
  c("mixc-taiyuan", "万象影城万象城店", "太原", "中国", ["IMAX激光"], "IMAX激光", [
    "万象影城太原万象城店",
    "太原万象影城",
    "万象影城万象城IMAX激光店",
    "万象影城太原万象城IMAX激光店",
  ]),
  c("wanda-longhu-taiyuan", "万达影城龙湖万达广场店", "太原", "中国", ["IMAX激光"], "chain", [
    "万达龙湖",
  ]),
  c("poly-baihua-taiyuan", "保利国际影城百花谷店", "太原", "中国", [], "chain", [
    "保利百花谷",
    "保利国际影城国际百花谷店",
  ]),
  c("kuanyinmu-taiyuan", "宽银幕电影院", "太原", "中国", ["中国巨幕"], "independent", [
    "太原宽银幕电影院",
  ]),
  /* 石家庄 */
  c("mixc-shijiazhuang", "万象影城万象城店", "石家庄", "中国", ["IMAX激光"], "IMAX激光", [
    "万象影城石家庄万象城店",
    "石家庄万象影城",
    "万象影城万象城IMAX激光店",
    "万象影城石家庄万象城IMAX激光店",
  ]),
  c("wanda-letai-shijiazhuang", "万达影城勒泰广场店", "石家庄", "中国", ["CINITY", "LED"], "CINITY", [
    "万达勒泰广场",
    "石家庄万达影城",
    "万达影城勒泰广场CINITY LED店",
  ]),
  c("ume-shijiazhuang", "UME影城石家庄店", "石家庄", "中国", ["中国巨幕"], "chain", [
    "UME国际影城石家庄店",
  ]),
  /* 秦皇岛 */
  c("zhongying-qinhuang-qinhuangdao", "中影国际影城秦皇新天地店", "秦皇岛", "中国", ["CINITY", "LED"], "chain", [
    "中影秦皇新天地",
  ]),
  /* 廊坊 */
  c("yushenghui-yanjiao-langfang", "誉晟辉影城燕郊润旭商城店", "廊坊", "中国", ["CINITY", "LED"], "chain", [
    "誉晟辉影城",
    "誉晟辉燕郊润旭商城",
  ]),
  /* 唐山 */
  c("yaolai-tangshan", "耀莱成龙国际影城唐山店", "唐山", "中国", ["Dolby Cinema"], "chain", [
    "耀莱唐山",
    "唐山耀莱成龙国际影城",
  ]),
  /* 长春 */
  c("wanda-saide-changchun", "万达影城赛德广场店", "长春", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达赛德广场",
    "长春万达影城",
  ]),
  c("mixc-changchun", "万象影城长春万象城店", "长春", "中国", ["激光巨幕"], "chain", [
    "万象影城长春万象城HALO巨幕店",
    "长春万象影城",
  ]),
  c("changying-changchun", "长影电影院", "长春", "中国", ["中国巨幕"], "archive", [
    "长影",
    "长春电影制片厂影院",
  ]),
  c("jida-jumu-changchun", "吉大巨幕影城", "长春", "中国", [], "independent", [
    "吉林大学巨幕影城",
  ]),
  c("starx-lvyuan-changchun", "星轶影城绿园吾悦广场店", "长春", "中国", ["IMAX"], "chain", [
    "星轶IMAX影城绿园吾悦广场旗舰店",
    "星轶绿园吾悦广场",
  ]),
  /* 南昌 */
  c("wanda-shimao-nanchang", "万达影城世茂广场店", "南昌", "中国", ["Dolby Cinema"], "Dolby Cinema", [
    "万达世茂广场南昌",
    "南昌万达影城",
  ]),
  c("taihe-wangfujing-nanchang", "泰禾影城王府井店", "南昌", "中国", ["Dolby Cinema"], "chain", [
    "泰禾王府井",
    "泰禾影城王府井Dolby Cinema店",
  ]),
  c("starx-qingshanhu-nanchang", "星轶影城青山湖吾悦广场店", "南昌", "中国", ["IMAX"], "IMAX", [
    "星轶IMAX国际影城青山湖吾悦广场店",
    "星轶青山湖吾悦广场",
    "星轶STARX影城青山湖吾悦广场店",
    "星轶IMAX青山湖吾悦广场店",
  ]),
  c("yinxing-wushang-nanchang", "银兴国际影城武商店", "南昌", "中国", ["CINITY", "LED"], "CINITY", [
    "银兴武商",
    "银兴国际影城武商CINITY LED店",
    "银兴国际影城武商CINITY LED杜比全景声巨幕店",
  ]),
  /* 九江 */
  c("zhongying-huayuancheng-jiujiang", "中影国际影城花园城店", "九江", "中国", ["CINITY", "LED"], "chain", [
    "中影九江花园城",
    "九江中影国际影城",
  ]),
  /* 呼和浩特 */
  c("wanda-hohhot", "万达影城万达广场店", "呼和浩特", "中国", ["IMAX激光"], "chain", [
    "万达呼和浩特",
    "呼和浩特万达影城",
  ]),
  c("wanda-kaide-hohhot", "万达影城凯德广场诺和木勒店", "呼和浩特", "中国", [], "chain", ["万达凯德广场诺和木勒"]),
  /* 乌鲁木齐 */
  c("zhongying-meimei-mm1-urumqi", "中影美美影城MM1店", "乌鲁木齐", "中国", ["CINITY", "LED"], "chain", [
    "中影美美影城",
    "美美影城MM1",
  ]),
  c("zhongying-meimei-mm2-urumqi", "中影美美影城MM2店", "乌鲁木齐", "中国", ["CINITY", "LED"], "chain", [
    "美美影城MM2",
  ]),
  c("zhongying-meimei-mm3-urumqi", "中影美美影城MM3店", "乌鲁木齐", "中国", ["CINITY", "LED"], "chain", [
    "美美影城MM3",
  ]),
  c("renmin-cinema-urumqi", "人民电影院", "乌鲁木齐", "中国", ["中国巨幕"], "independent", [
    "乌鲁木齐人民电影院",
  ]),
  c("meiya-jumu-urumqi", "美亚巨幕影城", "乌鲁木齐", "中国", ["中国巨幕"], "chain", [
    "美亚影城",
  ]),
  c("oscar-haoyuan-urumqi", "奥斯卡国际影城昊元上品店", "乌鲁木齐", "中国", ["中国巨幕"], "chain", [
    "奥斯卡昊元上品",
  ]),
  c("103-film-park-urumqi", "103电影公园", "乌鲁木齐", "中国", ["中国巨幕"], "independent", []),
  /* 海口 */
  c("zhongying-yuanda-haikou", "中影国际影城远大购物中心店", "海口", "中国", ["CINITY", "LED"], "chain", [
    "中影远大购物中心",
    "海口中影国际影城",
  ]),
  c("zhongshi-guoxiu-haikou", "中视国际影城国秀城店", "海口", "中国", ["IMAX"], "IMAX", [
    "中视国秀城",
    "中视国际影城IMAX国秀城店",
    "海口中视国际影城国秀城店",
    "海口中视国际IMAX国秀城店",
  ]),
  /* 三亚 */
  c("hongshulin-sanya", "1+X红树林影城", "三亚", "中国", ["CINITY", "LED"], "chain", [
    "三亚红树林影城",
    "三亚1+X红树林影城",
  ]),
  /* 陵水 */
  c("haifeng-lingshui", "海风影院", "陵水", "中国", ["CINITY", "LED"], "independent", [
    "陵水海风影院",
  ]),
  /* 银川 */
  c("hualian-yuehai-yinchuan", "华联国际影城悦海新天地店", "银川", "中国", ["Dolby Cinema"], "chain", [
    "华联悦海新天地",
    "银川华联国际影城",
  ]),
  /* 香港 */
  c("broadway-cinematheque-hk", "百老汇电影中心", "香港", "中国", [], "independent", [
    "Broadway Cinematheque",
    "百老汇电影中心油麻地",
    "百老匯電影中心",
  ]),
  c("golden-scene-hk", "高先电影院", "香港", "中国", [], "independent", [
    "Golden Scene Cinema",
    "高先",
    "高先電影院",
  ]),
  c("hk-film-archive", "香港电影资料馆", "香港", "中国", [], "archive", [
    "Hong Kong Film Archive",
    "HKFA",
    "香港电影资料馆电影院",
    "香港電影資料館",
  ]),
  c("mplus-cinema-hk", "M+戏院", "香港", "中国", [], "archive", [
    "M+ Cinema",
    "M+戏院西九龙",
    "M+戲院",
  ]),
  c("louis-koo-cinema-hk", "古天乐电影院", "香港", "中国", [], "independent", [
    "香港艺术中心古天乐电影院",
    "Louis Koo Cinema",
    "古天樂電影院",
  ]),
  c("emperor-isquare-hk", "英皇戏院iSQUARE", "香港", "中国", ["IMAX激光"], "IMAX激光", [
    "Emperor Cinemas iSQUARE",
    "英皇iSQUARE",
    "英皇戏院尖沙咀iSQUARE",
    "英皇戲院iSQUARE",
    "尖沙咀, ex-UA",
  ]),
  c("k11-art-house-hk", "K11 Art House", "香港", "中国", ["IMAX激光"], "IMAX激光", [
    "K11艺术影院",
    "K11 Art House MCL",
    "尖沙咀K11 MUSEA",
  ]),
  c("bplus-moko-hk", "B+ Cinema MOKO", "香港", "中国", ["IMAX"], "IMAX", [
    "B+ Cinema",
    "B+旺角东",
    "B+ Cinema旺角东MOKO",
    "B+ MOKO",
    "旺角东, IMAX",
  ]),
  c("movie-movie-hk", "MOViE MOViE Cityplaza", "香港", "中国", ["激光巨幕"], "激光巨幕", [
    "MOViE MOViE太古城",
    "MOViE MOViE Cityplaza太古城",
    "太古城MOViE MOViE",
    "太古城, 杜比全景声/AuroMax",
  ]),
  c("movie-movie-pacific-place-hk", "MOViE MOViE Pacific Place", "香港", "中国", [], "chain", [
    "MOViE MOViE太古广场",
    "太古广场MOViE MOViE",
    "金钟太古广场",
  ]),
  c("palace-ifc-hk", "百老汇PALACE ifc", "香港", "中国", [], "chain", [
    "Palace ifc",
    "百老汇PALACE",
    "百老匯PALACE ifc",
  ]),
  c("premiere-elements-hk", "Premiere Elements", "香港", "中国", [], "chain", [
    "圆方戏院",
    "Premiere Elements圆方",
  ]),
  c("mcl-cyberport-hk", "MCL数码港戏院", "香港", "中国", ["LUXE"], "LUXE", [
    "MCL数码港",
    "数码港戏院",
    "MCL數碼港戲院",
  ]),
  c("cgv-d2place-hk", "CGV D2 PLACE", "香港", "中国", ["ScreenX"], "chain", [
    "CGV CINEMAS D2 PLACE",
    "CGV D2 PLACE荔枝角",
  ]),
  c("emperor-central-hk", "英皇戏院中环娱乐行", "香港", "中国", [], "chain", [
    "英皇中环娱乐行",
    "英皇戲院中環娛樂行",
  ]),
  c("emperor-times-square-hk", "英皇戏院铜锣湾时代广场", "香港", "中国", [], "chain", [
    "英皇时代广场",
    "英皇戲院時代廣場",
  ]),
  c("emperor-southside-hk", "英皇戏院黄竹坑港岛南岸", "香港", "中国", [], "chain", [
    "英皇港岛南岸",
    "英皇戲院黃竹坑港島南岸",
  ]),
  c("emperor-tsuenwan-hk", "英皇戏院荃湾荃新天地", "香港", "中国", [], "chain", [
    "英皇荃新天地",
    "英皇戲院荃灣荃新天地",
    "英皇戏院Citywalk",
  ]),
  c("emperor-tuenmun-hk", "英皇戏院屯门新都商场", "香港", "中国", [], "chain", [
    "英皇屯门新都商场",
    "英皇戲院屯門新都商場",
    "英皇戏院屯门",
  ]),
  c("emperor-lohas-hk", "英皇戏院将军澳THE LOHAS", "香港", "中国", [], "chain", [
    "英皇THE LOHAS",
    "英皇戲院將軍澳THE LOHAS",
    "英皇戏院The Lohas",
  ]),
  c("emperor-maonshan-hk", "英皇戏院马鞍山新港城中心", "香港", "中国", [], "chain", [
    "英皇马鞍山新港城中心",
    "英皇戲院馬鞍山新港城中心",
  ]),
  c("emperor-taiwai-hk", "英皇戏院大围围方", "香港", "中国", [], "chain", [
    "英皇大围围方",
    "英皇戲院大圍圍方",
  ]),
  c("broadway-mongkok-hk", "百老汇戏院旺角", "香港", "中国", [], "chain", [
    "百老汇旺角",
    "百老匯戲院旺角",
    "西洋菜南街",
  ]),
  c("broadway-kwaifong-hk", "百老汇戏院葵芳", "香港", "中国", [], "chain", [
    "百老汇葵芳",
    "百老匯戲院葵芳",
    "Metroplaza",
  ]),
  c("broadway-tsuenwan-hk", "百老汇戏院荃湾", "香港", "中国", [], "chain", [
    "百老汇荃湾",
    "百老匯戲院荃灣",
    "Tsuen Wan Plaza",
  ]),
  c("broadway-kingswood-hk", "百老汇戏院嘉湖银座", "香港", "中国", [], "chain", [
    "百老汇嘉湖银座",
    "百老匯戲院嘉湖銀座",
  ]),
  c("gala-langham-hk", "Gala Cinema朗豪坊", "香港", "中国", [], "chain", [
    "Gala Cinema",
    "朗豪坊Gala Cinema",
    "Cinema City朗豪坊",
    "朗豪坊",
  ]),
  c("bplus-apm-hk", "B+ apm", "香港", "中国", [], "chain", [
    "B+ Cinema apm",
    "B+ apm戏院",
  ]),
  c("my-cinema-yoho-hk", "MY CINEMA YOHO MALL", "香港", "中国", ["IMAX"], "chain", [
    "YOHO MALL戏院",
    "MY CINEMA",
    "元朗, IMAX",
  ]),
  c("mcl-airside-hk", "MCL AIRSIDE", "香港", "中国", [], "chain", [
    "MCL AIRSIDE戏院",
    "AIRSIDE戏院",
  ]),
  c("mcl-the-one-hk", "MCL THE ONE", "香港", "中国", [], "chain", ["MCL THE ONE戏院"]),
  c("mcl-telford-hk", "MCL德福戏院", "香港", "中国", [], "chain", [
    "MCL德福",
    "德福戏院",
    "Telford",
  ]),
  c("mcl-amoy-hk", "MCL淘大戏院", "香港", "中国", [], "chain", [
    "MCL淘大",
    "淘大戏院",
    "MCL Amoy",
  ]),
  c("mcl-metrocity-hk", "MCL新都城戏院", "香港", "中国", [], "chain", [
    "MCL将军澳新都城戏院",
    "新都城戏院",
    "MCL将军澳戏院",
    "Metro",
    "MCL将军澳",
  ]),
  c("mcl-fanling-hk", "MCL粉岭戏院", "香港", "中国", [], "chain", [
    "MCL粉岭",
    "粉岭戏院",
  ]),
  c("mcl-citygate-hk", "MCL东荟城戏院", "香港", "中国", [], "chain", [
    "MCL东荟城",
    "东荟城戏院",
    "Tung Chung",
  ]),
  c("movie-town-shatin-hk", "MOVIE TOWN沙田", "香港", "中国", [], "chain", [
    "MOVIE TOWN",
    "沙田MOVIE TOWN",
  ]),
  c("festival-grand-hk", "Festival Grand又一城", "香港", "中国", [], "chain", [
    "Festival Grand",
    "又一城Festival Grand",
    "MCL Festival Grand",
  ]),
  c("grand-windsor-hk", "Grand Windsor铜锣湾", "香港", "中国", [], "chain", [
    "Grand Windsor",
    "铜锣湾Grand Windsor",
    "Grand Windsor Cinema",
    "铜锣湾皇室堡",
  ]),
  c("cineart-causewaybay-hk", "影艺戏院铜锣湾", "香港", "中国", [], "chain", [
    "影艺铜锣湾",
    "影藝戲院銅鑼灣",
    "铜锣湾Cineart JP",
  ]),
  c("cineart-diamondhill-hk", "影艺戏院钻石山", "香港", "中国", [], "chain", [
    "影艺钻石山",
    "影藝戲院鑽石山",
    "影艺戏院钻石山荷里活广场",
    "钻石山荷里活广场",
  ]),
  c("cineart-megabox-hk", "影艺戏院MegaBox", "香港", "中国", ["IMAX"], "chain", [
    "影艺MegaBox",
    "影藝戲院MegaBox",
    "嘉禾MegaBox",
    "九龙湾, IMAX 12声道",
  ]),
  c("cineart-tsingyi-hk", "影艺戏院青衣城", "香港", "中国", [], "chain", [
    "影艺青衣城",
    "影藝戲院青衣城",
    "影艺戏院青衣",
    "青衣",
  ]),
  c("the-sky-hk", "the sky奥海城", "香港", "中国", [], "chain", [
    "the sky",
    "奥海城the sky",
    "星达奥海城",
  ]),
  c("stage-cinema-hk", "Stage Cinema", "香港", "中国", [], "chain", [
    "屯门Stage Cinema",
    "Stage Cinema tmtplaza",
  ]),
  c("golden-harvest-taipo-hk", "嘉禾大埔", "香港", "中国", [], "chain", [
    "嘉禾戏院大埔",
    "嘉禾大埔戏院",
  ]),
  c("cinema-city-chaiwan-hk", "Cinema City柴湾", "香港", "中国", [], "chain", [
    "Cinema City柴灣",
    "柴湾",
  ]),
  c("candy-park-hk", "Candy Park荃湾", "香港", "中国", [], "chain", [
    "Candy Park",
    "荃湾Candy Park",
  ]),
  c("lux-theatre-hk", "宝石戏院", "香港", "中国", [], "chain", [
    "红磡宝石戏院",
    "Lux Theatre",
    "寶石戲院",
  ]),
  c("lumen-cinema-hk", "Lumen Cinema", "香港", "中国", [], "independent", [
    "葵涌Lumen Cinema",
    "Lumen葵涌",
  ]),
  c("kaito-theatre-hk", "凯都戏院", "香港", "中国", [], "chain", [
    "屯门凯都戏院",
    "凱都戲院",
  ]),
  c("paris-london-ny-milan-hk", "巴黎伦敦纽约米兰戏院", "香港", "中国", [], "chain", [
    "屯门巴黎伦敦纽约米兰戏院",
    "巴黎倫敦紐約米蘭戲院",
  ]),
  /* 台北 */
  c("miramar-taipei", "美丽华大直影城", "台北", "中国", ["IMAX GT", "Dolby Cinema"], "IMAX GT", [
    "美丽华影城",
    "美麗華大直影城",
    "Miramar Cinemas",
    "美丽华IMAX",
    "IMAX 1.43:1激光, Dolby Cinema",
    "美丽新大直皇家影城",
  ]),
  c("vieshow-xinyi-taipei", "台北信义威秀影城", "台北", "中国", ["4DX"], "4DX", [
    "威秀影城信义",
    "威秀信义",
    "信义威秀",
    "Vieshow Xinyi",
    "4DX/THX/金马联名厅",
  ]),
  c("muvie-songren-taipei", "MUVIE CINEMAS松仁威秀", "台北", "中国", ["激光巨幕"], "激光巨幕", [
    "MUVIE CINEMAS松仁",
    "松仁威秀",
    "MUVIE松仁",
    "台北MUVIE CINEMAS松仁威秀影城",
    "TITAN巨幕",
    "威秀影城MUVIE CINEMAS松仁",
    "威秀MUVIE CINEMAS松仁",
  ]),
  c("showtimes-dome-taipei", "台北大巨蛋秀泰影城", "台北", "中国", ["4DX", "ScreenX"], "4DX", [
    "大巨蛋秀泰",
    "台北大巨蛋秀泰",
    "Ultra 4DX/ScreenX",
    "秀泰影城大巨蛋",
    "秀泰大巨蛋",
  ]),
  c("ambassador-taipei", "国宾大戏院", "台北", "中国", [], "chain", [
    "国宾影城",
    "国宾大戏院西门",
    "Ambassador Theatres",
    "國賓大戲院",
    "西门, Dolby Atmos巨幕/D-BOX",
  ]),
  c("vieshow-ximen-taipei", "台北西门威秀影城", "台北", "中国", [], "chain", [
    "西门威秀",
    "台北西門威秀影城",
    "威秀影城西门",
    "威秀西门",
  ]),
  c("vieshow-qsquare-taipei", "台北京站威秀影城", "台北", "中国", [], "chain", [
    "京站威秀",
    "威秀影城京站",
    "威秀京站",
  ]),
  c("vieshow-nangang-taipei", "台北南港威秀影城", "台北", "中国", [], "chain", [
    "南港LaLaport威秀",
    "台北南港LaLaport威秀影城",
    "威秀影城南港LaLaport",
    "威秀南港LaLaport",
  ]),
  c("spot-taipei", "光点台北", "台北", "中国", [], "independent", [
    "SPOT Taipei",
    "光点台北电影院",
    "光點台北",
  ]),
  c("spot-huashan-taipei", "光点华山电影馆", "台北", "中国", [], "independent", [
    "光点华山",
    "光點華山電影館",
  ]),
  c("eslite-cinema-taipei", "诚品电影院", "台北", "中国", [], "independent", [
    "诚品电影院松烟",
    "Eslite Cinema",
    "誠品電影院",
  ]),
  c("zhenshanmei-taipei", "台北真善美剧院", "台北", "中国", [], "independent", [
    "真善美剧院",
    "台北真善美劇院",
  ]),
  c("ambassador-changchun-taipei", "台北长春国宾影城", "台北", "中国", [], "independent", [
    "长春国宾",
    "台北長春國賓影城",
    "国宾影城长春",
    "国宾长春",
  ]),
  c("showtimes-xinxin-taipei", "台北欣欣秀泰影城", "台北", "中国", ["ScreenX"], "ScreenX", [
    "欣欣秀泰",
    "秀泰影城欣欣",
    "秀泰欣欣",
  ]),
  c("hala-cinema-taipei", "哈拉影城", "台北", "中国", [], "independent", ["哈拉影城内湖"]),
  c("century-asia-nangang-taipei", "喜乐时代影城南港店", "台北", "中国", [], "chain", [
    "喜乐时代南港",
    "喜樂時代影城南港店",
    "喜乐时代南港店",
  ]),
  c("century-asia-today-taipei", "喜乐时代影城今日店", "台北", "中国", [], "chain", [
    "喜乐时代今日店",
    "喜樂時代影城今日店",
  ]),
  c("breeze-cinema-taipei", "微风影城", "台北", "中国", [], "chain", ["微風影城"]),
  c("lesheng-taipei", "乐声影城", "台北", "中国", [], "chain", ["樂聲影城"]),
  c("shinkong-tianmu-taipei", "台北天母新光影城", "台北", "中国", [], "chain", [
    "天母新光影城",
    "天母新光",
    "新光影城天母",
    "新光天母",
  ]),
  /* 新北 */
  c("tfai-taipei", "国家电影及视听文化中心", "新北", "中国", [], "archive", [
    "国家电影中心",
    "Taiwan Film and Audiovisual Institute",
    "TFAI",
    "國家電影及視聽文化中心",
    "新庄, 新北市",
  ]),
  c("vieshow-banqiao-newtaipei", "板桥大远百威秀影城", "新北", "中国", ["IMAX"], "IMAX", [
    "板桥大远百威秀",
    "板橋大遠百威秀影城",
    "新北板桥大远百威秀影城",
    "威秀影城板桥大远百",
    "威秀板桥大远百",
  ]),
  c("vieshow-xindian-newtaipei", "新店裕隆城威秀影城", "新北", "中国", ["IMAX"], "IMAX", [
    "新店裕隆城威秀",
    "新北新店裕隆城威秀影城",
    "威秀影城新店裕隆城",
    "威秀新店裕隆城",
  ]),
  c("vieshow-linkou-newtaipei", "林口威秀影城", "新北", "中国", ["4DX"], "4DX", [
    "林口MITSUI OUTLET PARK威秀影城",
    "林口三井威秀",
    "新北林口MITSUI OUTLET PARK威秀影城",
    "林口MITSUI OUTLET PARK威秀",
    "威秀影城林口MITSUI OUTLET PARK",
    "威秀林口MITSUI OUTLET PARK",
  ]),
  c("ambassador-xinjing-newtaipei", "林口昕境国宾影城", "新北", "中国", [], "chain", [
    "林口昕境国宾",
    "昕境国宾影城",
    "新北林口昕境国宾影城",
    "国宾影城林口昕境",
    "国宾林口昕境",
  ]),
  c("showtimes-shulin-newtaipei", "树林秀泰影城", "新北", "中国", ["ScreenX"], "ScreenX", [
    "樹林秀泰影城",
    "新北树林秀泰影城",
    "树林秀泰",
    "秀泰影城树林",
    "秀泰树林",
  ]),
  c("fuzhong15-newtaipei", "府中15纪录片放映院", "新北", "中国", [], "archive", [
    "府中15",
    "新北市纪录片放映院",
    "府中15新北市紀錄片放映院",
  ]),
  /* 桃园 */
  c("shinkong-qingpu-taoyuan", "桃园青埔新光影城", "桃园", "中国", ["Dolby Cinema", "LUXE"], "chain", [
    "青埔新光影城",
    "桃園青埔新光影城",
  ]),
  c("miranew-taimall-taoyuan", "美丽新台茂影城", "桃园", "中国", ["IMAX"], "chain", [
    "台茂美丽新影城",
    "美麗新台茂影城",
  ]),
  c("vieshow-tongling-taoyuan", "桃园統領威秀影城", "桃园", "中国", [], "chain", [
    "統領威秀",
    "桃園統領威秀影城",
  ]),
  c("vieshow-taozhidao-taoyuan", "桃园桃知道威秀影城", "桃园", "中国", [], "chain", [
    "桃知道威秀",
  ]),
  c("vue-dajiang-taoyuan", "星桥国际影城大江", "桃园", "中国", [], "chain", [
    "星桥国际影城",
    "大江星桥国际影城",
    "星橋國際影城",
  ]),
  /* 台中 */
  c("vieshow-topcity-taichung", "台中大远百威秀影城", "台中", "中国", ["IMAX"], "IMAX", [
    "台中大远百威秀",
    "台中大遠百威秀影城",
    "大远百威秀",
    "威秀影城大远百",
    "威秀大远百",
  ]),
  c("shinkong-zhonggang-taichung", "台中中港新光影城", "台中", "中国", ["LUXE"], "LUXE", [
    "中港新光影城",
    "MX4D/LUXE",
  ]),
  c("muvie-tigercity-taichung", "MUVIE CINEMAS台中TIGER CITY", "台中", "中国", ["激光巨幕"], "激光巨幕", [
    "MUVIE CINEMAS台中",
    "台中TIGER CITY威秀",
    "MUVIE CINEMAS TIGER CITY",
    "TITAN巨幕",
  ]),
  c("showtimes-wenxin-taichung", "台中文心秀泰影城", "台中", "中国", ["ScreenX", "LED"], "ScreenX", [
    "文心秀泰",
    "ScreenX/LG LED CINEMA",
    "秀泰影城文心",
    "秀泰文心",
  ]),
  c("showtimes-station-taichung", "台中站前秀泰影城", "台中", "中国", ["ScreenX"], "ScreenX", [
    "站前秀泰",
    "秀泰影城站前",
    "秀泰站前",
  ]),
  c("zhongshan73-taichung", "中山73影视艺文空间", "台中", "中国", [], "independent", [
    "中山73",
    "中山73影視藝文空間",
    "中山73影视艺文空间未核实",
  ]),
  c("wangpai-taichung", "王牌映画影城", "台中", "中国", [], "independent", ["王牌映画"]),
  /* 台南 */
  c("vieshow-nanfang-tainan", "台南南纺威秀影城", "台南", "中国", ["IMAX"], "IMAX", [
    "南纺威秀",
    "台南南紡威秀影城",
    "IMAX/GOLD CLASS",
    "威秀影城南纺",
    "威秀南纺",
  ]),
  c("vieshow-fed-tainan", "台南大远百威秀影城", "台南", "中国", ["4DX"], "4DX", [
    "台南大远百威秀",
    "台南大遠百威秀影城",
    "大远百威秀",
    "威秀影城大远百",
    "威秀大远百",
  ]),
  c("shinkong-ximen-tainan", "台南西门新光影城", "台南", "中国", ["LUXE"], "LUXE", [
    "西门新光影城",
    "台南西門新光影城",
    "新光西门影城",
    "西门新光",
    "新光影城西门",
  ]),
  c("quanmei-tainan", "全美戏院", "台南", "中国", [], "independent", [
    "全美戲院",
    "台南全美戏院",
  ]),
  /* 高雄 */
  c("vieshow-fed-kaohsiung", "高雄大远百威秀影城", "高雄", "中国", ["IMAX", "4DX"], "IMAX", [
    "高雄大远百威秀",
    "高雄大遠百威秀影城",
    "4DX/IMAX/GOLD CLASS",
    "大远百威秀",
    "威秀影城大远百",
    "威秀大远百",
  ]),
  c("showtimes-dreammall-kaohsiung", "高雄梦时代秀泰影城", "高雄", "中国", ["ScreenX"], "ScreenX", [
    "梦时代秀泰",
    "高雄夢時代秀泰影城",
    "秀泰影城梦时代",
    "秀泰梦时代",
  ]),
  c("ambassador-skmpark-kaohsiung", "高雄SKM Park国宾影城", "高雄", "中国", [], "chain", [
    "SKM Park国宾",
    "高雄SKM Park國賓影城",
    "草衙, D-BOX/Dolby Atmos",
    "国宾影城SKM Park",
    "国宾SKM Park",
  ]),
  c("ambassador-edamall-kaohsiung", "高雄义大国宾影城", "高雄", "中国", [], "chain", [
    "义大国宾",
    "高雄義大國賓影城",
    "大树, 巨幕",
    "国宾影城义大",
    "国宾义大",
  ]),
  c("mld-kaohsiung", "台铝影城MLD", "高雄", "中国", [], "chain", [
    "MLD台铝影城",
    "台鋁影城",
    "MLD影城",
    "台铝影城",
  ]),
  c("kaohsiung-film-archive", "高雄市电影馆", "高雄", "中国", [], "archive", [
    "高雄市電影館",
    "高雄电影馆",
  ]),
  c("neiwei-arts-kaohsiung", "内惟艺术中心", "高雄", "中国", [], "archive", [
    "內惟藝術中心",
    "内惟艺术中心电影院",
  ]),
  c("in89-pier2-kaohsiung", "in89驳二电影院", "高雄", "中国", [], "chain", [
    "高雄盐埕in89驳二电影院",
    "in89駁二電影院",
    "盐埕in89驳二电影院",
  ]),
  c("century-asia-library-kaohsiung", "喜乐时代影城高雄总图店", "高雄", "中国", [], "chain", [
    "喜乐时代高雄总图",
    "喜樂時代影城高雄總圖店",
    "喜乐时代高雄总图店",
  ]),
  /* 新竹 */
  c("vieshow-bigcity-hsinchu", "新竹巨城威秀影城", "新竹", "中国", ["IMAX"], "chain", [
    "巨城威秀",
  ]),
  /* 嘉义 */
  c("in89-chiayi", "嘉义in89豪华影城", "嘉义", "中国", ["IMAX", "LUXE"], "chain", [
    "影食汇in89",
    "嘉义影食汇in89豪华影城",
    "嘉義in89豪華影城",
  ]),
  /* 花莲 */
  c("vieshow-hualien", "花莲新天堂威秀影城", "花莲", "中国", ["IMAX"], "chain", [
    "新天堂威秀",
    "花蓮新天堂威秀影城",
  ]),

  /* ── 中国影院名录扩充（名录调研 2026-12） ── */
  /* 上海市 · 上海 */
  c("shanghai-982c89c3", "CGV影城七宝领展广场店", "上海", "中国", ["IMAX"], "chain", [
    "CGV影城七宝领展广场IMAX店",
    "CGV影城七宝领展",
    "CGV影城上海七宝领展店",
    "上海七宝领展CGV影城",
    "CGV影城上海七宝领展",
    "CGV影城七宝领展广场",
  ]),
  c("shanghai-791e1c90", "CGV影城九亭金地广场店", "上海", "中国", [], "chain", [
    "CGV影城九亭金地",
    "CGV影城上海九亭金地店",
    "上海九亭金地CGV影城",
    "CGV影城上海九亭金地",
    "CGV影城九亭金地广场",
  ]),
  c("shanghai-5de0acd4", "CGV影城南翔印象城店", "上海", "中国", ["4DX"], "chain", [
    "CGV影城南翔印象",
    "CGV影城上海南翔印象店",
    "上海南翔印象CGV影城",
    "CGV影城上海南翔印象",
    "CGV影城南翔印象城",
  ]),
  c("shanghai-ca788a26", "CGV影城复地活力城店", "上海", "中国", ["4DX"], "chain", [
    "CGV影城复地活力",
    "CGV影城上海复地活力店",
    "上海复地活力CGV影城",
    "CGV影城上海复地活力",
    "CGV影城复地活力城",
  ]),
  c("shanghai-47f4e7bf", "CGV影城宝杨宝龙店", "上海", "中国", [], "chain", [
    "CGV影城宝杨宝龙",
    "CGV影城上海宝杨宝龙店",
    "上海宝杨宝龙CGV影城",
    "CGV影城上海宝杨宝龙",
  ]),
  c("shanghai-42e31ee0", "CGV影城青浦天空万科广场店", "上海", "中国", ["IMAX"], "chain", [
    "CGV影城青浦天空万科广场IMAX店",
    "CGV影城青浦天空万科",
    "CGV影城上海青浦天空万科店",
    "上海青浦天空万科CGV影城",
    "CGV影城上海青浦天空万科",
    "CGV影城青浦天空万科广场",
  ]),
  c("shanghai-34fb4011", "CGV星星影城大华店", "上海", "中国", [], "chain", [
    "CGV星星影城大华",
    "CGV星星影城上海大华店",
    "上海大华CGV星星影城",
    "CGV星星影城上海大华",
  ]),
  c("shanghai-93864bfd", "SFC上影国际影城弘基店", "上海", "中国", [], "chain", [
    "SFC上影国际影城弘基",
    "SFC上影国际影城上海弘基店",
    "上海弘基SFC上影国际影城",
    "SFC上影国际影城上海弘基",
  ]),
  c("shanghai-3681922a", "SFC上影国际影城悦乐坊店", "上海", "中国", [], "chain", [
    "SFC上影国际影城悦乐坊",
    "SFC上影国际影城上海悦乐坊店",
    "上海悦乐坊SFC上影国际影城",
    "SFC上影国际影城上海悦乐坊",
  ]),
  c("shanghai-16f77b3f", "SFC上影国际影城新虹店", "上海", "中国", [], "chain", [
    "SFC上影国际影城新虹",
    "SFC上影国际影城上海新虹店",
    "上海新虹SFC上影国际影城",
    "SFC上影国际影城上海新虹",
  ]),
  c("shanghai-be40e73c", "SFC上影国际影城新达汇三林店", "上海", "中国", [], "chain", [
    "SFC上影国际影城新达汇三林",
    "SFC上影国际影城上海新达汇三林店",
    "上海新达汇三林SFC上影国际影城",
    "SFC上影国际影城上海新达汇三林",
  ]),
  c("shanghai-44064d0a", "SFC上影国际影城虹桥食尚天地店", "上海", "中国", [], "chain", [
    "SFC上影国际影城虹桥食尚天地",
    "SFC上影国际影城上海虹桥食尚天地店",
    "上海虹桥食尚天地SFC上影国际影城",
    "SFC上影国际影城上海虹桥食尚天地",
  ]),
  c("shanghai-255d0ea5", "SFC上影国际影城铜川路店", "上海", "中国", [], "chain", [
    "SFC上影国际影城铜川",
    "SFC上影国际影城上海铜川店",
    "上海铜川SFC上影国际影城",
    "SFC上影国际影城上海铜川",
    "SFC上影国际影城铜川路",
  ]),
  c("shanghai-a9e833c6", "SFC上影国际影城锦和尚城店", "上海", "中国", [], "chain", [
    "SFC上影国际影城锦和尚",
    "SFC上影国际影城上海锦和尚店",
    "上海锦和尚SFC上影国际影城",
    "SFC上影国际影城上海锦和尚",
    "SFC上影国际影城锦和尚城",
  ]),
  c("shanghai-6b471ddc", "SFC上影影城世博源店", "上海", "中国", [], "chain", [
    "SFC上影影城世博源",
    "SFC上影影城上海世博源店",
    "上海世博源SFC上影影城",
    "SFC上影影城上海世博源",
  ]),
  c("shanghai-7844f3de", "SFC上影影城大上海店", "上海", "中国", ["4DX"], "chain", [
    "SFC上影影城大上海",
    "SFC上影影城上海大上海店",
    "上海大上海SFC上影影城",
    "SFC上影影城上海大上海",
  ]),
  c("shanghai-28d21623", "SFC上影影城天山缤谷广场店", "上海", "中国", ["IMAX"], "chain", [
    "SFC上影影城天山缤谷",
    "SFC上影影城上海天山缤谷店",
    "上海天山缤谷SFC上影影城",
    "SFC上影影城上海天山缤谷",
    "SFC上影影城天山缤谷广场",
  ]),
  c("shanghai-3d503d48", "SFC上影影城永华电影荟世纪汇店", "上海", "中国", [], "chain", [
    "SFC上影影城永华电影荟世纪",
    "SFC上影影城上海永华电影荟世纪店",
    "上海永华电影荟世纪SFC上影影城",
    "SFC上影影城上海永华电影荟世纪",
    "SFC上影影城永华电影荟世纪汇",
  ]),
  c("shanghai-6381e675", "SFC动漫主题影院美罗城店", "上海", "中国", ["LED"], "chain", []),
  c("shanghai-a75b00d5", "UME影城虹桥天地店", "上海", "中国", ["IMAX"], "chain", [
    "UME影城虹桥天地",
    "UME影城上海虹桥天地店",
    "上海虹桥天地UME影城",
    "UME影城上海虹桥天地",
  ]),
  c("shanghai-b5c5a45a", "万达影城临港万达广场店", "上海", "中国", ["IMAX激光"], "chain", [
    "万达影城临港",
    "万达影城上海临港店",
    "上海临港万达影城",
    "万达影城上海临港",
    "万达影城临港万达广场",
  ]),
  c("shanghai-2f27e7a7", "万达影城周浦万达广场店", "上海", "中国", ["IMAX激光"], "chain", [
    "万达影城周浦",
    "万达影城上海周浦店",
    "上海周浦万达影城",
    "万达影城上海周浦",
    "万达影城周浦万达广场",
  ]),
  c("shanghai-5dccad91", "万达影城嘉定中信泰富万达广场店", "上海", "中国", ["Dolby Cinema"], "chain", [
    "万达影城嘉定中信泰富",
    "万达影城上海嘉定中信泰富店",
    "上海嘉定中信泰富万达影城",
    "万达影城上海嘉定中信泰富",
    "万达影城嘉定中信泰富万达广场",
  ]),
  c("shanghai-6a7e2625", "万达影城宝山店", "上海", "中国", [], "chain", [
    "万达影城宝山",
    "万达影城上海宝山店",
    "上海宝山万达影城",
    "万达影城上海宝山",
  ]),
  c("shanghai-17e80112", "万达影城松江店", "上海", "中国", [], "chain", [
    "万达影城松江",
    "万达影城上海松江店",
    "上海松江万达影城",
    "万达影城上海松江",
  ]),
  c("shanghai-e7d7e50d", "万达影城江桥万达广场店", "上海", "中国", ["IMAX激光"], "chain", [
    "万达影城江桥",
    "万达影城上海江桥店",
    "上海江桥万达影城",
    "万达影城上海江桥",
    "万达影城江桥万达广场",
  ]),
  c("shanghai-fd8ab949", "万达影城浦江万达广场店", "上海", "中国", [], "chain", [
    "万达影城浦江",
    "万达影城上海浦江店",
    "上海浦江万达影城",
    "万达影城上海浦江",
    "万达影城浦江万达广场",
  ]),
  c("shanghai-9c3c9d3c", "万达影城虹桥店", "上海", "中国", [], "chain", [
    "虹桥南丰城",
    "万达影城虹桥",
    "万达影城上海虹桥店",
    "上海虹桥万达影城",
    "万达影城上海虹桥",
  ]),
  c("shanghai-333b898f", "万达影城金虹桥店", "上海", "中国", [], "chain", [
    "万达影城金虹桥",
    "万达影城上海金虹桥店",
    "上海金虹桥万达影城",
    "万达影城上海金虹桥",
  ]),
  c("shanghai-b9da43ba", "万达影城青浦万达茂店", "上海", "中国", [], "chain", [
    "万达影城青浦",
    "万达影城上海青浦店",
    "上海青浦万达影城",
    "万达影城上海青浦",
    "万达影城青浦万达茂",
  ]),
  c("shanghai-a9917dac", "万达影城颛桥店", "上海", "中国", ["Dolby Cinema"], "chain", [
    "万达影城颛桥",
    "万达影城上海颛桥店",
    "上海颛桥万达影城",
    "万达影城上海颛桥",
  ]),
  c("shanghai-d42048a0", "万达影城马桥万达广场店", "上海", "中国", ["IMAX"], "chain", [
    "万达影城马桥",
    "万达影城上海马桥店",
    "上海马桥万达影城",
    "万达影城上海马桥",
    "万达影城马桥万达广场",
  ]),
  c("shanghai-b3d7bc3f", "上影BOE-α影城美罗城店", "上海", "中国", ["LED"], "chain", [
    "上影boeα影城美罗",
    "上影影城上海boeα影城美罗店",
    "上海boeα影城美罗上影",
    "上影上海boeα影城美罗",
    "上影BOE-α影城美罗城",
  ]),
  c("shanghai-99f614c0", "上影CGV大宁店", "上海", "中国", [], "chain", [
    "上影cgv大宁",
    "上影影城上海cgv大宁店",
    "上海cgv大宁上影",
    "上影上海cgv大宁",
  ]),
  c("shanghai-d58d6cb0", "上影UVC影城三林印象汇店", "上海", "中国", [], "chain", [
    "上影uvc影城三林印象",
    "上影影城上海uvc影城三林印象店",
    "上海uvc影城三林印象上影",
    "上影上海uvc影城三林印象",
    "上影UVC影城三林印象汇",
  ]),
  c("shanghai-6cbf505d", "上影国际影城今雨荟店", "上海", "中国", [], "chain", [
    "上影国际影城今雨荟",
    "上影国际影城上海今雨荟店",
    "上海今雨荟上影国际影城",
    "上影国际影城上海今雨荟",
  ]),
  c("shanghai-40ed9cc8", "上影国际影城南翔五彩城店", "上海", "中国", [], "chain", [
    "上影国际影城南翔五彩",
    "上影国际影城上海南翔五彩店",
    "上海南翔五彩上影国际影城",
    "上影国际影城上海南翔五彩",
    "上影国际影城南翔五彩城",
  ]),
  c("shanghai-97c16bd2", "上影国际影城古北店", "上海", "中国", [], "chain", [
    "上影国际影城古北",
    "上影国际影城上海古北店",
    "上海古北上影国际影城",
    "上影国际影城上海古北",
  ]),
  c("shanghai-67c44a6c", "上影国际影城四川北路店", "上海", "中国", [], "chain", [
    "上影国际影城四川北",
    "上影国际影城上海四川北店",
    "上海四川北上影国际影城",
    "上影国际影城上海四川北",
    "上影国际影城四川北路",
  ]),
  c("shanghai-a097ed49", "上影国际影城我格广场店", "上海", "中国", [], "chain", [
    "上影国际影城我格",
    "上影国际影城上海我格店",
    "上海我格上影国际影城",
    "上影国际影城上海我格",
    "上影国际影城我格广场",
  ]),
  c("shanghai-1ee0efbe", "上影国际影城普陀绿地缤纷城店", "上海", "中国", [], "chain", [
    "上影国际影城普陀绿地缤纷",
    "上影国际影城上海普陀绿地缤纷店",
    "上海普陀绿地缤纷上影国际影城",
    "上影国际影城上海普陀绿地缤纷",
    "上影国际影城普陀绿地缤纷城",
  ]),
  c("shanghai-46028abd", "上影国际影城桃浦店", "上海", "中国", [], "chain", [
    "上影国际影城桃浦",
    "上影国际影城上海桃浦店",
    "上海桃浦上影国际影城",
    "上影国际影城上海桃浦",
  ]),
  c("shanghai-6a5ad5d4", "上影国际影城翔立方店", "上海", "中国", [], "chain", [
    "上影国际影城翔立方",
    "上影国际影城上海翔立方店",
    "上海翔立方上影国际影城",
    "上影国际影城上海翔立方",
  ]),
  c("shanghai-c16ec5ba", "上影国际影城隆昌路店", "上海", "中国", [], "chain", [
    "上影国际影城隆昌",
    "上影国际影城上海隆昌店",
    "上海隆昌上影国际影城",
    "上影国际影城上海隆昌",
    "上影国际影城隆昌路",
  ]),
  c("shanghai-5a320379", "上影影城国线虹梅广场店", "上海", "中国", [], "chain", [
    "上影国线虹梅",
    "上影影城上海国线虹梅店",
    "上海国线虹梅上影",
    "上影上海国线虹梅",
    "上影影城国线虹梅广场",
  ]),
  c("shanghai-2115f96c", "上影影城星映汇康桥新田360店", "上海", "中国", [], "chain", [
    "上影星映汇康桥新田360",
    "上影影城上海星映汇康桥新田360店",
    "上海星映汇康桥新田360上影",
    "上影上海星映汇康桥新田360",
    "上影影城星映汇康桥新田360",
  ]),
  c("shanghai-55fe0dd0", "上影影城青浦时光店", "上海", "中国", [], "chain", [
    "上影青浦时光",
    "上影影城上海青浦时光店",
    "上海青浦时光上影",
    "上影上海青浦时光",
    "上影影城青浦时光",
  ]),
  c("shanghai-74ba6a49", "上海科技馆影院", "上海", "中国", [], "archive", [
    "上海科技馆巨幕影院",
    "上海科技馆",
  ]),
  c("shanghai-c7b1617f", "东宫影剧院", "上海", "中国", [], "independent", ["东宫"]),
  c("shanghai-f60f8d4d", "佰映三克映画静安MOHO店", "上海", "中国", ["LUXE"], "independent", [
    "佰映三克映画静安moho",
    "佰映三克映画上海静安moho店",
    "上海静安moho佰映三克映画",
    "佰映三克映画上海静安moho",
  ]),
  c("shanghai-3ff869dc", "保利国际影城祥腾店", "上海", "中国", [], "chain", [
    "保利国际影城祥腾",
    "保利国际影城上海祥腾店",
    "上海祥腾保利国际影城",
    "保利国际影城上海祥腾",
  ]),
  c("shanghai-d5ee497a", "华夏万幕影城成山路巴黎春天店", "上海", "中国", [], "chain", [
    "华夏万幕影城成山路巴黎春天",
    "华夏万幕影城上海成山路巴黎春天店",
    "上海成山路巴黎春天华夏万幕影城",
    "华夏万幕影城上海成山路巴黎春天",
  ]),
  c("shanghai-b37cb297", "华谊兄弟电影中心", "上海", "中国", ["Dolby Cinema", "4DX"], "chain", ["长风大悦城"]),
  c("shanghai-51e86b2e", "博纳影城中原店", "上海", "中国", [], "chain", [
    "博纳影城中原",
    "博纳影城上海中原店",
    "上海中原博纳影城",
    "博纳影城上海中原",
  ]),
  c("shanghai-58f20b6d", "卢米埃影城紫荆广场店", "上海", "中国", ["激光巨幕"], "chain", [
    "卢米埃影城紫荆",
    "卢米埃影城上海紫荆店",
    "上海紫荆卢米埃影城",
    "卢米埃影城上海紫荆",
    "卢米埃影城紫荆广场",
  ]),
  c("shanghai-a9c25a83", "四平电影院", "上海", "中国", [], "independent", ["四平"]),
  c("shanghai-09fcfba4", "天山电影院临空店", "上海", "中国", [], "chain", [
    "天山电影院临空",
    "天山电影院上海临空店",
    "上海临空天山电影院",
    "天山电影院上海临空",
  ]),
  c("shanghai-9a256ff4", "天山电影院龙之梦店", "上海", "中国", [], "chain", [
    "天山电影院龙之梦",
    "天山电影院上海龙之梦店",
    "上海龙之梦天山电影院",
    "天山电影院上海龙之梦",
  ]),
  c("shanghai-b7dee878", "完美世界影城龙华会店", "上海", "中国", [], "chain", [
    "完美世界影城龙华会",
    "完美世界影城上海龙华会店",
    "上海龙华会完美世界影城",
    "完美世界影城上海龙华会",
  ]),
  c("shanghai-9ea19700", "寰时影城鑫耀店", "上海", "中国", ["LED"], "chain", [
    "寰时影城鑫耀",
    "寰时影城上海鑫耀店",
    "上海鑫耀寰时影城",
    "寰时影城上海鑫耀",
  ]),
  c("shanghai-9b35b108", "寰映影城太阳宫店", "上海", "中国", ["IMAX激光"], "chain", [
    "寰映影城太阳宫",
    "寰映影城上海太阳宫店",
    "上海太阳宫寰映影城",
    "寰映影城上海太阳宫",
  ]),
  c("shanghai-c618ce60", "寰映影城荟聚店", "上海", "中国", ["IMAX激光"], "chain", [
    "寰映影城荟聚",
    "寰映影城上海荟聚店",
    "上海荟聚寰映影城",
    "寰映影城上海荟聚",
  ]),
  c("shanghai-47fc591e", "幸福蓝海国际影城永乐汇店", "上海", "中国", [], "chain", [
    "幸福蓝海国际影城永乐",
    "幸福蓝海国际影城上海永乐店",
    "上海永乐幸福蓝海国际影城",
    "幸福蓝海国际影城上海永乐",
    "幸福蓝海国际影城永乐汇",
  ]),
  c("shanghai-4cd6bd1c", "星轶STARX影城闵行龙湖天街旗舰店", "上海", "中国", [], "chain", [
    "星轶STARX影城闵行龙湖天街旗舰",
    "星轶STARX影城上海闵行龙湖天街旗舰店",
    "上海闵行龙湖天街旗舰星轶STARX影城",
    "星轶STARX影城上海闵行龙湖天街旗舰",
  ]),
  c("shanghai-b0961af1", "横店电影城嘉定同济店", "上海", "中国", [], "chain", [
    "横店电影城嘉定同济",
    "横店电影城上海嘉定同济店",
    "上海嘉定同济横店电影城",
    "横店电影城上海嘉定同济",
  ]),
  c("shanghai-d7fab3f3", "横店电影城嘉定宝龙广场店", "上海", "中国", [], "chain", [
    "横店电影城嘉定宝龙",
    "横店电影城上海嘉定宝龙店",
    "上海嘉定宝龙横店电影城",
    "横店电影城上海嘉定宝龙",
    "横店电影城嘉定宝龙广场",
  ]),
  c("shanghai-66b731e4", "浙江电影院", "上海", "中国", [], "independent", ["浙江"]),
  c("shanghai-e18580c3", "白玉兰剧场", "上海", "中国", [], "independent", ["白玉兰剧场影城"]),
  c("shanghai-a6f49738", "百丽宫LCM置汇旭辉广场店", "上海", "中国", ["LUXE"], "chain", [
    "百丽宫lcm置汇旭辉",
    "百丽宫影城上海lcm置汇旭辉店",
    "上海lcm置汇旭辉百丽宫",
    "百丽宫上海lcm置汇旭辉",
    "百丽宫LCM置汇旭辉广场",
  ]),
  c("shanghai-8d894a51", "百丽宫影城ifc商场店", "上海", "中国", [], "chain", [
    "百丽宫影城ifc",
    "百丽宫影城上海ifc店",
    "上海ifc百丽宫影城",
    "百丽宫影城上海ifc",
    "百丽宫影城ifc商场",
  ]),
  c("shanghai-37ff2a8d", "百丽宫影城博荟广场店", "上海", "中国", ["IMAX激光"], "chain", [
    "百丽宫影城博荟",
    "百丽宫影城上海博荟店",
    "上海博荟百丽宫影城",
    "百丽宫影城上海博荟",
    "百丽宫影城博荟广场",
  ]),
  c("shanghai-08072e9e", "百美汇影城嘉里中心店", "上海", "中国", [], "chain", [
    "百美汇影城嘉里",
    "百美汇影城上海嘉里店",
    "上海嘉里百美汇影城",
    "百美汇影城上海嘉里",
    "百美汇影城嘉里中心",
  ]),
  c("shanghai-30af4b6f", "红星电影世界爱琴海店", "上海", "中国", ["Dolby Cinema"], "chain", [
    "红星电影世界爱琴海",
    "红星电影世界上海爱琴海店",
    "上海爱琴海红星电影世界",
    "红星电影世界上海爱琴海",
  ]),
  c("shanghai-e2cd5c63", "胜利电影院", "上海", "中国", [], "independent", ["胜利"]),
  c("shanghai-c5ddfac7", "衡山电影院", "上海", "中国", [], "independent", [
    "衡山",
    "新衡山",
    "新衡山电影院",
  ]),
  c("shanghai-0459224f", "金逸影城凯德虹口店", "上海", "中国", ["IMAX"], "chain", [
    "金逸影城凯德虹口",
    "金逸影城上海凯德虹口店",
    "上海凯德虹口金逸影城",
    "金逸影城上海凯德虹口",
  ]),
  c("shanghai-e54e77da", "金逸影城金融街店", "上海", "中国", [], "chain", [
    "金逸影城金融",
    "金逸影城上海金融店",
    "上海金融金逸影城",
    "金逸影城上海金融",
    "金逸影城金融街",
  ]),
  c("shanghai-cb25ea73", "金逸影城静安大悦城店", "上海", "中国", [], "chain", [
    "金逸影城静安大悦",
    "金逸影城上海静安大悦店",
    "上海静安大悦金逸影城",
    "金逸影城上海静安大悦",
    "金逸影城静安大悦城",
  ]),
  /* 云南省 · 大理 */
  c("dali-593d885f", "完美世界影城惠丰店", "大理", "中国", [], "chain", [
    "完美世界影城惠丰",
    "完美世界影城大理惠丰店",
    "大理惠丰完美世界影城",
    "完美世界影城大理惠丰",
  ]),
  /* 云南省 · 昆明 */
  c("kunming-7003e030", "CGV影城呈贡店", "昆明", "中国", [], "chain", [
    "CGV影城呈贡",
    "CGV影城昆明呈贡店",
    "昆明呈贡CGV影城",
    "CGV影城昆明呈贡",
  ]),
  c("kunming-f1f30537", "SFC上影影城南悦城店", "昆明", "中国", ["LUXE"], "chain", [
    "SFC上影影城南悦城LUXE店",
    "SFC上影影城南悦",
    "SFC上影影城昆明南悦店",
    "昆明南悦SFC上影影城",
    "SFC上影影城昆明南悦",
    "SFC上影影城南悦城",
  ]),
  c("kunming-348dcd1b", "SFC上影影城和谐店", "昆明", "中国", [], "chain", [
    "SFC上影影城和谐",
    "SFC上影影城昆明和谐店",
    "昆明和谐SFC上影影城",
    "SFC上影影城昆明和谐",
  ]),
  c("kunming-2ccb53e6", "万达影城南亚风情店", "昆明", "中国", [], "chain", [
    "万达影城南亚风情",
    "万达影城昆明南亚风情店",
    "昆明南亚风情万达影城",
    "万达影城昆明南亚风情",
  ]),
  c("kunming-43c65fdb", "万达影城同德广场店", "昆明", "中国", [], "chain", [
    "万达影城同德",
    "万达影城昆明同德店",
    "昆明同德万达影城",
    "万达影城昆明同德",
    "万达影城同德广场",
  ]),
  c("kunming-af44ea4b", "完美世界影城翡翠湾店", "昆明", "中国", [], "chain", [
    "完美世界影城翡翠",
    "完美世界影城昆明翡翠店",
    "昆明翡翠完美世界影城",
    "完美世界影城昆明翡翠",
    "完美世界影城翡翠湾",
  ]),
  c("kunming-7bf7369d", "完美世界影城臻万店", "昆明", "中国", [], "chain", [
    "完美世界影城臻万",
    "完美世界影城昆明臻万店",
    "昆明臻万完美世界影城",
    "完美世界影城昆明臻万",
  ]),
  c("kunming-fbe972d9", "星轶STARX五华吾悦广场旗舰店", "昆明", "中国", [], "chain", [
    "星轶starx五华吾悦广场旗舰",
    "星轶STARX影城昆明starx五华吾悦广场旗舰店",
    "昆明starx五华吾悦广场旗舰星轶",
    "星轶昆明starx五华吾悦广场旗舰",
  ]),
  c("kunming-5944a0a3", "百美汇影城恒隆广场店", "昆明", "中国", [], "chain", [
    "百美汇影城恒隆",
    "百美汇影城昆明恒隆店",
    "昆明恒隆百美汇影城",
    "百美汇影城昆明恒隆",
    "百美汇影城恒隆广场",
  ]),
  c("kunming-49e0c989", "百老汇影城", "昆明", "中国", [], "chain", []),
  /* 云南省 · 曲靖 */
  c("qujing-480ab642", "完美世界影城财富中心店", "曲靖", "中国", [], "chain", [
    "完美世界影城财富",
    "完美世界影城曲靖财富店",
    "曲靖财富完美世界影城",
    "完美世界影城曲靖财富",
    "完美世界影城财富中心",
  ]),
  /* 内蒙古 · 包头 */
  c("baotou-d6ba07f1", "万达影城正翔广场店", "包头", "中国", [], "chain", [
    "万达影城正翔",
    "万达影城包头正翔店",
    "包头正翔万达影城",
    "万达影城包头正翔",
    "万达影城正翔广场",
  ]),
  c("baotou-b05c4e29", "万达影城青山万达广场店", "包头", "中国", [], "chain", [
    "万达影城青山",
    "万达影城包头青山店",
    "包头青山万达影城",
    "万达影城包头青山",
    "万达影城青山万达广场",
  ]),
  c("baotou-a37d9d10", "华联影城正翔店", "包头", "中国", [], "chain", [
    "华联影城正翔",
    "华联影城包头正翔店",
    "包头正翔华联影城",
    "华联影城包头正翔",
  ]),
  /* 内蒙古 · 呼和浩特 */
  c("huhehaote-fb845443", "万达影城广场店", "呼和浩特", "中国", ["IMAX激光"], "chain", [
    "万达影城广场IMAX激光店",
    "万达影城广场",
  ]),
  c("huhehaote-629525ee", "寰映影城振华广场店", "呼和浩特", "中国", ["Dolby Cinema"], "chain", [
    "寰映振华广场杜比影院店",
    "寰映影城振华",
    "寰映影城呼和浩特振华店",
    "呼和浩特振华寰映影城",
    "寰映影城呼和浩特振华",
    "寰映影城振华广场",
  ]),
  /* 北京市 · 北京 */
  c("beijing-594ce49f", "CGV影城清河店", "北京", "中国", ["IMAX"], "chain", [
    "CGV影城清河",
    "CGV影城北京清河店",
    "北京清河CGV影城",
    "CGV影城北京清河",
  ]),
  c("beijing-765729b6", "CGV星聚汇影城奥体中心店", "北京", "中国", [], "chain", [
    "CGV星聚汇影城奥体",
    "CGV星聚汇影城北京奥体店",
    "北京奥体CGV星聚汇影城",
    "CGV星聚汇影城北京奥体",
    "CGV星聚汇影城奥体中心",
  ]),
  c("beijing-617bcaaf", "SFC上影影城大兴龙湖店", "北京", "中国", ["IMAX"], "chain", [
    "SFC上影影城大兴龙湖",
    "SFC上影影城北京大兴龙湖店",
    "北京大兴龙湖SFC上影影城",
    "SFC上影影城北京大兴龙湖",
  ]),
  c("beijing-f737a3db", "UME影城安贞店", "北京", "中国", [], "chain", [
    "UME影城安贞",
    "UME影城北京安贞店",
    "北京安贞UME影城",
    "UME影城北京安贞",
  ]),
  c("beijing-4e4b7c0c", "万象影城凤凰汇店", "北京", "中国", [], "chain", [
    "万象影城凤凰",
    "万象影城北京凤凰店",
    "北京凤凰万象影城",
    "万象影城北京凤凰",
    "万象影城凤凰汇",
  ]),
  c("beijing-584ae069", "万达影城东坝万达广场店", "北京", "中国", ["IMAX激光"], "chain", [
    "万达影城东坝",
    "万达影城北京东坝店",
    "北京东坝万达影城",
    "万达影城北京东坝",
    "万达影城东坝万达广场",
  ]),
  c("beijing-b53313e0", "万达影城四惠店", "北京", "中国", [], "chain", [
    "万达影城四惠",
    "万达影城北京四惠店",
    "北京四惠万达影城",
    "万达影城北京四惠",
  ]),
  c("beijing-9a311fb5", "万达影城天通苑龙德广场店", "北京", "中国", ["IMAX"], "chain", [
    "万达影城天通苑龙德",
    "万达影城北京天通苑龙德店",
    "北京天通苑龙德万达影城",
    "万达影城北京天通苑龙德",
    "万达影城天通苑龙德广场",
  ]),
  c("beijing-fbc6575b", "万达影城房山店", "北京", "中国", [], "chain", [
    "万达影城首创奥莱房山店",
    "首创奥莱万达影城房山店",
    "万达影城房山",
    "万达影城北京房山店",
    "北京房山万达影城",
    "万达影城北京房山",
  ]),
  c("beijing-a6af7f6a", "万达影城槐房万达广场店", "北京", "中国", ["IMAX"], "chain", [
    "万达影城槐房",
    "万达影城北京槐房店",
    "北京槐房万达影城",
    "万达影城北京槐房",
    "万达影城槐房万达广场",
  ]),
  c("beijing-052d70c8", "万达影城西铁营万达广场店", "北京", "中国", ["IMAX"], "chain", [
    "万达影城西铁营",
    "万达影城北京西铁营店",
    "北京西铁营万达影城",
    "万达影城北京西铁营",
    "万达影城西铁营万达广场",
  ]),
  c("beijing-884c4973", "万达影城通州万达广场店", "北京", "中国", [], "chain", [
    "万达影城通州",
    "万达影城北京通州店",
    "北京通州万达影城",
    "万达影城北京通州",
    "万达影城通州万达广场",
  ]),
  c("beijing-91b4c14a", "东城图书馆影剧院", "北京", "中国", [], "independent", ["东城图书馆"]),
  c("beijing-f5162908", "中影国际影城东方新天地店", "北京", "中国", ["CINITY"], "chain", [
    "中影国际影城东方新天地",
    "中影国际影城北京东方新天地店",
    "北京东方新天地中影国际影城",
    "中影国际影城北京东方新天地",
  ]),
  c("beijing-84329f98", "中影国际影城国瑞城店", "北京", "中国", ["CINITY"], "chain", [
    "中影国际影城国瑞",
    "中影国际影城北京国瑞店",
    "北京国瑞中影国际影城",
    "中影国际影城北京国瑞",
    "中影国际影城国瑞城",
  ]),
  c("beijing-a0da9752", "中影国际影城小西天店", "北京", "中国", ["CINITY"], "chain", [
    "中影国际影城小西天",
    "中影国际影城北京小西天店",
    "北京小西天中影国际影城",
    "中影国际影城北京小西天",
  ]),
  c("beijing-9885b3d5", "保利万和奢享影城华远坊店", "北京", "中国", [], "chain", [
    "保利万和奢享影城华远坊",
    "保利万和北京奢享影城华远坊店",
    "北京奢享影城华远坊保利万和",
    "保利万和北京奢享影城华远坊",
  ]),
  c("beijing-435f063f", "保利国际影城七彩城店", "北京", "中国", [], "chain", [
    "保利国际影城七彩",
    "保利国际影城北京七彩店",
    "北京七彩保利国际影城",
    "保利国际影城北京七彩",
    "保利国际影城七彩城",
  ]),
  c("beijing-eba6fea2", "保利国际影城凯德MALL大峡谷店", "北京", "中国", [], "chain", [
    "保利国际影城凯德mall大峡谷",
    "保利国际影城北京凯德mall大峡谷店",
    "北京凯德mall大峡谷保利国际影城",
    "保利国际影城北京凯德mall大峡谷",
  ]),
  c("beijing-ece7567e", "保利国际影城龙旗广场店", "北京", "中国", [], "chain", [
    "保利国际影城龙旗",
    "保利国际影城北京龙旗店",
    "北京龙旗保利国际影城",
    "保利国际影城北京龙旗",
    "保利国际影城龙旗广场",
  ]),
  c("beijing-96961b45", "劲松电影院", "北京", "中国", [], "independent", ["劲松"]),
  c("beijing-86d8b374", "华联影城上地店", "北京", "中国", [], "chain", [
    "华联影城上地",
    "华联影城北京上地店",
    "北京上地华联影城",
    "华联影城北京上地",
  ]),
  c("beijing-397bf881", "华联影城公益西桥店", "北京", "中国", [], "chain", [
    "华联影城公益西桥",
    "华联影城北京公益西桥店",
    "北京公益西桥华联影城",
    "华联影城北京公益西桥",
  ]),
  c("beijing-707dd2e2", "华联影城回龙观店", "北京", "中国", [], "chain", [
    "华联影城回龙观",
    "华联影城北京回龙观店",
    "北京回龙观华联影城",
    "华联影城北京回龙观",
  ]),
  c("beijing-13c5c77d", "华联影城平谷店", "北京", "中国", [], "chain", [
    "华联影城平谷",
    "华联影城北京平谷店",
    "北京平谷华联影城",
    "华联影城北京平谷",
  ]),
  c("beijing-c2fdca8f", "华谊兄弟影院洋桥店", "北京", "中国", ["IMAX"], "chain", [
    "华谊兄弟影院洋桥",
    "华谊兄弟影院北京洋桥店",
    "北京洋桥华谊兄弟影院",
    "华谊兄弟影院北京洋桥",
  ]),
  c("beijing-46c60165", "博纳国际影城万寿路店", "北京", "中国", [], "chain", [
    "博纳国际影城万寿",
    "博纳国际影城北京万寿店",
    "北京万寿博纳国际影城",
    "博纳国际影城北京万寿",
    "博纳国际影城万寿路",
  ]),
  c("beijing-28857747", "博纳国际影城亦庄店", "北京", "中国", [], "chain", [
    "博纳国际影城亦庄",
    "博纳国际影城北京亦庄店",
    "北京亦庄博纳国际影城",
    "博纳国际影城北京亦庄",
  ]),
  c("beijing-2710d032", "博纳国际影城方庄店", "北京", "中国", [], "chain", [
    "博纳国际影城方庄",
    "博纳国际影城北京方庄店",
    "北京方庄博纳国际影城",
    "博纳国际影城北京方庄",
  ]),
  c("beijing-5c8b0bf1", "博纳国际影城朝阳门店", "北京", "中国", [], "chain", [
    "博纳国际影城朝阳门",
    "博纳国际影城北京朝阳门店",
    "北京朝阳门博纳国际影城",
    "博纳国际影城北京朝阳门",
  ]),
  c("beijing-f239c285", "天幕新彩云影城", "北京", "中国", ["激光巨幕"], "chain", []),
  c("beijing-e6b6af87", "完美世界影城万寿路凯德晶品店", "北京", "中国", [], "chain", [
    "完美世界影城万寿路凯德晶品",
    "完美世界影城北京万寿路凯德晶品店",
    "北京万寿路凯德晶品完美世界影城",
    "完美世界影城北京万寿路凯德晶品",
  ]),
  c("beijing-5462551a", "完美世界影城五道口店", "北京", "中国", [], "chain", [
    "完美世界影城五道口",
    "完美世界影城北京五道口店",
    "北京五道口完美世界影城",
    "完美世界影城北京五道口",
  ]),
  c("beijing-49030f27", "完美世界影城冬奥村店", "北京", "中国", ["CINITY"], "chain", [
    "完美世界影城冬奥村",
    "完美世界影城北京冬奥村店",
    "北京冬奥村完美世界影城",
    "完美世界影城北京冬奥村",
  ]),
  c("beijing-ba258cb2", "完美世界影城天宫院凯德MALL店", "北京", "中国", [], "chain", [
    "完美世界影城天宫院凯德",
    "完美世界影城北京天宫院凯德店",
    "北京天宫院凯德完美世界影城",
    "完美世界影城北京天宫院凯德",
    "完美世界影城天宫院凯德MALL",
  ]),
  c("beijing-f321e10f", "完美世界影城太阳宫凯德MALL店", "北京", "中国", [], "chain", [
    "完美世界影城太阳宫凯德",
    "完美世界影城北京太阳宫凯德店",
    "北京太阳宫凯德完美世界影城",
    "完美世界影城北京太阳宫凯德",
    "完美世界影城太阳宫凯德MALL",
  ]),
  c("beijing-158df857", "完美世界影城王府井奥莱UP TOWN店", "北京", "中国", [], "chain", [
    "完美世界影城王府井奥莱uptown",
    "完美世界影城北京王府井奥莱uptown店",
    "北京王府井奥莱uptown完美世界影城",
    "完美世界影城北京王府井奥莱uptown",
  ]),
  c("beijing-4774b86b", "完美世界影城西直门凯德MALL店", "北京", "中国", [], "chain", [
    "完美世界影城西直门凯德",
    "完美世界影城北京西直门凯德店",
    "北京西直门凯德完美世界影城",
    "完美世界影城北京西直门凯德",
    "完美世界影城西直门凯德MALL",
  ]),
  c("beijing-056ff9a8", "完美世界影城首开LONG街店", "北京", "中国", [], "chain", [
    "完美世界影城首开long",
    "完美世界影城北京首开long店",
    "北京首开long完美世界影城",
    "完美世界影城北京首开long",
    "完美世界影城首开LONG街",
  ]),
  c("beijing-20e62adf", "寰映影城朝阳合生汇店", "北京", "中国", ["Dolby Cinema"], "chain", [
    "寰映影城朝阳合生",
    "寰映影城北京朝阳合生店",
    "北京朝阳合生寰映影城",
    "寰映影城北京朝阳合生",
    "寰映影城朝阳合生汇",
  ]),
  c("beijing-27bb8b56", "广安门电影院", "北京", "中国", [], "independent", ["广安门"]),
  c("beijing-280baede", "新影联影城东环店", "北京", "中国", [], "chain", [
    "新影联东环",
    "新影联影城北京东环店",
    "北京东环新影联",
    "新影联北京东环",
    "新影联影城东环",
  ]),
  c("beijing-cbe947ed", "星轶STARX影城顺义祥云小镇店", "北京", "中国", [], "chain", [
    "星轶STARX影城顺义祥云小镇",
    "星轶STARX影城北京顺义祥云小镇店",
    "北京顺义祥云小镇星轶STARX影城",
    "星轶STARX影城北京顺义祥云小镇",
  ]),
  c("beijing-1e99ee42", "横店电影城王府井店", "北京", "中国", [], "chain", [
    "横店电影城王府井",
    "横店电影城北京王府井店",
    "北京王府井横店电影城",
    "横店电影城北京王府井",
  ]),
  c("beijing-bc2d9bf0", "沃美影城中骏世界城店", "北京", "中国", [], "chain", [
    "沃美影城中骏世界",
    "沃美影城北京中骏世界店",
    "北京中骏世界沃美影城",
    "沃美影城北京中骏世界",
    "沃美影城中骏世界城",
  ]),
  c("beijing-a2cfd3f1", "沃美影城喜隆多店", "北京", "中国", [], "chain", [
    "沃美影城喜隆多",
    "沃美影城北京喜隆多店",
    "北京喜隆多沃美影城",
    "沃美影城北京喜隆多",
  ]),
  c("beijing-4f0edd01", "海淀剧院", "北京", "中国", [], "independent", ["海淀"]),
  c("beijing-3681b1ef", "百老汇电影中心万国城店", "北京", "中国", [], "independent", [
    "当代MOMA",
    "百老汇电影中心万国",
    "百老汇电影中心北京万国店",
    "北京万国百老汇电影中心",
    "百老汇电影中心北京万国",
    "百老汇电影中心万国城",
  ]),
  c("beijing-05a457b4", "耀莱成龙影城慈云寺店", "北京", "中国", [], "chain", [
    "耀莱成龙影城慈云寺",
    "耀莱成龙影城北京慈云寺店",
    "北京慈云寺耀莱成龙影城",
    "耀莱成龙影城北京慈云寺",
  ]),
  c("beijing-6ae68e1d", "耀莱成龙影城房山天街店", "北京", "中国", [], "chain", [
    "耀莱成龙影城房山天",
    "耀莱成龙影城北京房山天店",
    "北京房山天耀莱成龙影城",
    "耀莱成龙影城北京房山天",
    "耀莱成龙影城房山天街",
  ]),
  c("beijing-e46d3158", "耀莱成龙影城西红门店", "北京", "中国", [], "chain", [
    "耀莱成龙影城西红门",
    "耀莱成龙影城北京西红门店",
    "北京西红门耀莱成龙影城",
    "耀莱成龙影城北京西红门",
  ]),
  c("beijing-88c2b658", "耀莱成龙影城马连道店", "北京", "中国", [], "chain", [
    "耀莱成龙影城马连道",
    "耀莱成龙影城北京马连道店",
    "北京马连道耀莱成龙影城",
    "耀莱成龙影城北京马连道",
  ]),
  c("beijing-77309ccd", "郎园Station E4无界沉浸影院", "北京", "中国", [], "independent", ["郎园Station E4无界沉浸"]),
  c("beijing-cfab4300", "金宝影城", "北京", "中国", [], "chain", ["金宝"]),
  c("beijing-2b4abe43", "金泉港国际影城", "北京", "中国", ["IMAX"], "chain", [
    "金泉港IMAX国际影城",
    "金泉港国际",
    "金泉港影城北京国际店",
    "北京国际金泉港",
    "金泉港北京国际",
  ]),
  c("beijing-43c008a4", "金逸影城大兴春风里店", "北京", "中国", ["IMAX"], "chain", [
    "金逸影城大兴春风里",
    "金逸影城北京大兴春风里店",
    "北京大兴春风里金逸影城",
    "金逸影城北京大兴春风里",
  ]),
  c("beijing-adcdcfb3", "金逸影城朝阳大悦城店", "北京", "中国", ["IMAX"], "chain", [
    "金逸影城朝阳大悦",
    "金逸影城北京朝阳大悦店",
    "北京朝阳大悦金逸影城",
    "金逸影城北京朝阳大悦",
    "金逸影城朝阳大悦城",
  ]),
  c("beijing-a733bbc9", "首都电影院金融街店", "北京", "中国", [], "chain", [
    "首都电影院金融",
    "首都电影院北京金融店",
    "北京金融首都电影院",
    "首都电影院北京金融",
    "首都电影院金融街",
  ]),
  /* 台湾 · 台中 */
  c("taichung-5132d11f", "in89丰原豪华影城", "台中", "中国", [], "chain", [
    "in89丰原豪华",
    "in89台中丰原豪华店",
    "台中丰原豪华in89",
    "in89台中丰原豪华",
  ]),
  c("taichung-ec7d2717", "台中丽宝秀泰影城", "台中", "中国", [], "chain", [
    "丽宝秀泰",
    "秀泰影城丽宝",
    "秀泰丽宝",
    "台中丽宝秀泰",
  ]),
  c("taichung-2c4aa20a", "台中大鲁阁新时代威秀影城", "台中", "中国", [], "chain", [
    "Dolby Atmos",
    "大鲁阁新时代威秀",
    "威秀影城大鲁阁新时代",
    "威秀大鲁阁新时代",
    "台中大鲁阁新时代威秀",
  ]),
  c("taichung-dd8303a5", "日日新影城", "台中", "中国", [], "chain", []),
  /* 台湾 · 台北 */
  c("taipei-acb1a18c", "台北狮子林新光影城", "台北", "中国", [], "chain", [
    "狮子林新光",
    "新光影城狮子林",
    "新光狮子林",
    "台北狮子林新光",
  ]),
  c("taipei-bf9297a7", "总督影城", "台北", "中国", [], "chain", []),
  c("taipei-339e5443", "百老汇数位影城", "台北", "中国", [], "chain", []),
  /* 台湾 · 台南 */
  c("tainan-acae42f7", "南台影城", "台南", "中国", [], "chain", []),
  c("tainan-a87903d8", "台南Focus威秀影城", "台南", "中国", [], "chain", [
    "Focus威秀",
    "威秀影城Focus",
    "威秀Focus",
    "台南Focus威秀",
  ]),
  c("tainan-e24858d7", "台南仁德秀泰影城", "台南", "中国", [], "chain", [
    "秀泰仁德影城",
    "仁德秀泰",
    "秀泰影城仁德",
    "台南仁德秀泰",
  ]),
  c("tainan-215585d1", "麻豆戏院", "台南", "中国", [], "chain", []),
  /* 台湾 · 新北 */
  c("xinbei-e6336780", "新北中和环球威秀影城", "新北", "中国", [], "chain", [
    "中和环球威秀",
    "威秀影城中和环球",
    "威秀中和环球",
    "新北中和环球威秀",
  ]),
  c("xinbei-36fff253", "新北晶冠广场国宾影城", "新北", "中国", [], "chain", [
    "晶冠广场国宾",
    "国宾影城晶冠广场",
    "国宾晶冠广场",
    "新北晶冠广场国宾",
  ]),
  /* 台湾 · 高雄 */
  c("kaohsiung-0bf97141", "大立in89豪华影城", "高雄", "中国", [], "chain", ["大立in89豪华"]),
  c("kaohsiung-402722bc", "环球影城", "高雄", "中国", [], "chain", []),
  c("kaohsiung-66b57515", "高雄岡山秀泰影城", "高雄", "中国", [], "chain", [
    "岡山秀泰",
    "秀泰影城岡山",
    "秀泰岡山",
    "高雄岡山秀泰",
  ]),
  /* 吉林省 · 吉林市 */
  c("cn-0c5c4186", "万达影城财富店", "吉林市", "中国", [], "chain", [
    "万达影城财富",
    "万达影城吉林市财富店",
    "吉林市财富万达影城",
    "万达影城吉林市财富",
  ]),
  /* 吉林省 · 通化 */
  c("tonghua-54719d0f", "万达影城广场店", "通化", "中国", [], "chain", ["万达影城广场"]),
  c("tonghua-35f4162d", "完美世界影城中东店", "通化", "中国", [], "chain", [
    "完美世界影城中东",
    "完美世界影城通化中东店",
    "通化中东完美世界影城",
    "完美世界影城通化中东",
  ]),
  /* 吉林省 · 长春 */
  c("changchun-67688efe", "万达影城宽城万达广场店", "长春", "中国", [], "chain", [
    "万达影城宽城",
    "万达影城长春宽城店",
    "长春宽城万达影城",
    "万达影城长春宽城",
    "万达影城宽城万达广场",
  ]),
  c("changchun-ed7e4a07", "万达影城欧亚万豪广场店", "长春", "中国", [], "chain", [
    "万达影城欧亚万豪",
    "万达影城长春欧亚万豪店",
    "长春欧亚万豪万达影城",
    "万达影城长春欧亚万豪",
    "万达影城欧亚万豪广场",
  ]),
  c("changchun-ec97860b", "万达影城欧亚大卖场店", "长春", "中国", [], "chain", [
    "万达影城欧亚大卖",
    "万达影城长春欧亚大卖店",
    "长春欧亚大卖万达影城",
    "万达影城长春欧亚大卖",
    "万达影城欧亚大卖场",
  ]),
  c("changchun-650c7ce0", "万达影城红旗街万达广场店", "长春", "中国", [], "chain", [
    "万达影城红旗街",
    "万达影城长春红旗街店",
    "长春红旗街万达影城",
    "万达影城长春红旗街",
    "万达影城红旗街万达广场",
  ]),
  c("changchun-4e60d485", "万达影城重庆路店", "长春", "中国", [], "chain", ["万达影城重庆路"]),
  c("changchun-4a761799", "吉视影城迅驰店", "长春", "中国", [], "chain", [
    "吉视影城迅驰",
    "吉视影城长春迅驰店",
    "长春迅驰吉视影城",
    "吉视影城长春迅驰",
  ]),
  c("changchun-b519a6ff", "完美世界影城中东店", "长春", "中国", [], "chain", [
    "完美世界影城中东",
    "完美世界影城长春中东店",
    "长春中东完美世界影城",
    "完美世界影城长春中东",
  ]),
  c("changchun-788677e0", "完美世界影城新天地店", "长春", "中国", [], "chain", [
    "完美世界影城新天地",
    "完美世界影城长春新天地店",
    "长春新天地完美世界影城",
    "完美世界影城长春新天地",
  ]),
  c("changchun-b1953345", "寰映影城摩天活力城店", "长春", "中国", [], "chain", [
    "寰映影城摩天活力",
    "寰映影城长春摩天活力店",
    "长春摩天活力寰映影城",
    "寰映影城长春摩天活力",
    "寰映影城摩天活力城",
  ]),
  c("changchun-6da99084", "星轶STARX影城绿园吾悦广场旗舰店", "长春", "中国", ["IMAX"], "chain", [
    "星轶IMAX绿园吾悦广场旗舰店",
    "星轶STARX影城绿园吾悦广场旗舰",
    "星轶STARX影城长春绿园吾悦广场旗舰店",
    "长春绿园吾悦广场旗舰星轶STARX影城",
    "星轶STARX影城长春绿园吾悦广场旗舰",
  ]),
  c("changchun-ea606132", "耀莱成龙影城宽城店", "长春", "中国", [], "chain", ["耀莱成龙影城宽城"]),
  c("changchun-fcc54f5f", "长影电影院— historic店", "长春", "中国", [], "independent", [
    "长春电影制片厂",
    "长影电影院historic",
    "长影电影院长春historic店",
    "长春historic长影电影院",
    "长影电影院长春historic",
  ]),
  /* 四川省 · 乐山 */
  c("leshan-d64dd1a0", "UME影城四川乐山店", "乐山", "中国", [], "chain", [
    "UME影城四川乐山",
    "UME影城乐山四川乐山店",
    "乐山四川乐山UME影城",
    "UME影城乐山四川乐山",
  ]),
  /* 四川省 · 内江 */
  c("neijiang-38db6ab1", "万达影城广场店", "内江", "中国", [], "chain", ["万达影城广场"]),
  /* 四川省 · 宜宾 */
  c("yibin-fa337cd0", "万达影城广场店", "宜宾", "中国", [], "chain", ["万达影城广场"]),
  /* 四川省 · 成都 */
  c("chengdu-08b85a9e", "CGV影城卓锦店", "成都", "中国", ["ScreenX"], "chain", [
    "CGV影城卓锦ScreenX店",
    "CGV影城锦江卓锦店",
    "锦江CGV影城卓锦店",
    "CGV影城卓锦",
    "CGV影城成都卓锦店",
    "成都卓锦CGV影城",
    "CGV影城成都卓锦",
  ]),
  c("chengdu-8908810a", "CGV影城新都店", "成都", "中国", ["IMAX"], "chain", [
    "CGV影城新都IMAX店",
    "CGV影城新都",
  ]),
  c("chengdu-13015294", "CGV影城金楠店", "成都", "中国", ["IMAX"], "chain", [
    "CGV影城金楠IMAX店",
    "CGV影城武侯金楠店",
    "武侯CGV影城金楠店",
    "CGV影城金楠",
    "CGV影城成都金楠店",
    "成都金楠CGV影城",
    "CGV影城成都金楠",
  ]),
  c("chengdu-e62bedbc", "CGV影城金牛店", "成都", "中国", ["IMAX"], "chain", [
    "CGV影城金牛IMAX店",
    "CGV影城金牛",
    "CGV影城成都金牛店",
    "成都金牛CGV影城",
    "CGV影城成都金牛",
  ]),
  c("chengdu-66b3ca3d", "CGV影城高新店", "成都", "中国", ["IMAX"], "chain", [
    "CGV影城高新IMAX店",
    "CGV影城世豪广场高新店",
    "世豪广场CGV影城高新店",
    "CGV影城高新",
    "CGV影城成都高新店",
    "成都高新CGV影城",
    "CGV影城成都高新",
  ]),
  c("chengdu-552df008", "SFC上影影城九眼桥阳光新业店", "成都", "中国", [], "chain", [
    "SFC上影影城九眼桥阳光新业",
    "SFC上影影城成都九眼桥阳光新业店",
    "成都九眼桥阳光新业SFC上影影城",
    "SFC上影影城成都九眼桥阳光新业",
  ]),
  c("chengdu-59e95307", "SFC上影影城武侯尚品广场店", "成都", "中国", [], "chain", [
    "SFC上影影城武侯尚品",
    "SFC上影影城成都武侯尚品店",
    "成都武侯尚品SFC上影影城",
    "SFC上影影城成都武侯尚品",
    "SFC上影影城武侯尚品广场",
  ]),
  c("chengdu-d1d5585d", "SFC上影影城科华店", "成都", "中国", ["IMAX"], "chain", [
    "SFC上影影城科华IMAX店",
    "SFC上影影城科华",
    "SFC上影影城成都科华店",
    "成都科华SFC上影影城",
    "SFC上影影城成都科华",
  ]),
  c("chengdu-e356cec5", "UME影城金牛店", "成都", "中国", ["4DX"], "chain", [
    "UME影城金牛4DX店",
    "UME影城金牛",
    "UME影城成都金牛店",
    "成都金牛UME影城",
    "UME影城成都金牛",
  ]),
  c("chengdu-ddbe1dc9", "UME影城高新店", "成都", "中国", ["中国巨幕"], "chain", [
    "银泰中心in99",
    "UME影城高新中国巨幕店",
    "UME影城高新",
    "UME影城成都高新店",
    "成都高新UME影城",
    "UME影城成都高新",
  ]),
  c("chengdu-e3688ffe", "万达影城SM广场店", "成都", "中国", [], "chain", [
    "万达影城SM广场PRIME店",
    "万达影城sm",
    "万达影城成都sm店",
    "成都sm万达影城",
    "万达影城成都sm",
    "万达影城SM广场",
  ]),
  c("chengdu-f3940672", "万达影城创意山店", "成都", "中国", [], "chain", [
    "万达影城创意山",
    "万达影城成都创意山店",
    "成都创意山万达影城",
    "万达影城成都创意山",
  ]),
  c("chengdu-ae5c1cfe", "万达影城四六八广场店", "成都", "中国", ["IMAX"], "chain", [
    "万达影城四六八广场IMAX店",
    "万达影城四六八",
    "万达影城成都四六八店",
    "成都四六八万达影城",
    "万达影城成都四六八",
    "万达影城四六八广场",
  ]),
  c("chengdu-efdc054d", "万达影城大源贰叁里店", "成都", "中国", [], "chain", [
    "万达影城大源贰叁里",
    "万达影城成都大源贰叁里店",
    "成都大源贰叁里万达影城",
    "万达影城成都大源贰叁里",
  ]),
  c("chengdu-5f4de5f5", "万达影城犀浦店", "成都", "中国", [], "chain", [
    "万达影城犀浦",
    "万达影城成都犀浦店",
    "成都犀浦万达影城",
    "万达影城成都犀浦",
  ]),
  c("chengdu-e060c37a", "万达影城百郦锦城店", "成都", "中国", [], "chain", [
    "万达影城新都百郦锦城店",
    "新都万达影城百郦锦城店",
    "万达影城百郦锦",
    "万达影城成都百郦锦店",
    "成都百郦锦万达影城",
    "万达影城成都百郦锦",
    "万达影城百郦锦城",
  ]),
  c("chengdu-db70c0af", "万达影城红牌楼广场店", "成都", "中国", [], "chain", [
    "万达影城红牌楼",
    "万达影城成都红牌楼店",
    "成都红牌楼万达影城",
    "万达影城成都红牌楼",
    "万达影城红牌楼广场",
  ]),
  c("chengdu-9bd61329", "万达影城财富又一城店", "成都", "中国", ["CINITY"], "chain", [
    "万达影城财富又一城CINITY店",
    "万达影城财富又一",
    "万达影城成都财富又一店",
    "成都财富又一万达影城",
    "万达影城成都财富又一",
    "万达影城财富又一城",
  ]),
  c("chengdu-63ef8054", "万达影城金沙广场店", "成都", "中国", [], "chain", [
    "万达影城金沙广场XLAND店",
    "万达影城金沙",
    "万达影城成都金沙店",
    "成都金沙万达影城",
    "万达影城成都金沙",
    "万达影城金沙广场",
  ]),
  c("chengdu-efed2d5a", "万达影城金牛万达广场店", "成都", "中国", ["IMAX激光"], "chain", [
    "万达影城金牛万达广场激光IMAX店",
    "万达影城金牛",
    "万达影城成都金牛店",
    "成都金牛万达影城",
    "万达影城成都金牛",
    "万达影城金牛万达广场",
  ]),
  c("chengdu-da4ba581", "万达影城锦华万达广场店", "成都", "中国", ["IMAX"], "chain", [
    "万达影城锦华万达广场IMAX店",
    "万达影城锦华",
    "万达影城成都锦华店",
    "成都锦华万达影城",
    "万达影城成都锦华",
    "万达影城锦华万达广场",
  ]),
  c("chengdu-b048262a", "万达影城龙泉驿万达广场店", "成都", "中国", ["CINITY"], "chain", [
    "万达影城龙泉驿万达广场CINITY店",
    "万达影城龙泉驿",
    "万达影城成都龙泉驿店",
    "成都龙泉驿万达影城",
    "万达影城成都龙泉驿",
    "万达影城龙泉驿万达广场",
  ]),
  c("chengdu-57024dde", "上影国际影城翡翠城店", "成都", "中国", [], "chain", [
    "上影国际影城翡翠",
    "上影国际影城成都翡翠店",
    "成都翡翠上影国际影城",
    "上影国际影城成都翡翠",
    "上影国际影城翡翠城",
  ]),
  c("chengdu-70959de6", "上影国际影城银泰店", "成都", "中国", ["LUXE"], "chain", [
    "上影国际影城银泰LUXE店",
    "上影国际影城银泰",
    "上影国际影城成都银泰店",
    "成都银泰上影国际影城",
    "上影国际影城成都银泰",
  ]),
  c("chengdu-af7573ff", "中影紫荆影城天府环宇坊店", "成都", "中国", [], "chain", [
    "中影紫荆天府环宇坊",
    "中影紫荆影城成都天府环宇坊店",
    "成都天府环宇坊中影紫荆",
    "中影紫荆成都天府环宇坊",
    "中影紫荆影城天府环宇坊",
  ]),
  c("chengdu-7e49e50c", "中影紫荆影城天悦城店", "成都", "中国", [], "chain", [
    "中影紫荆天悦",
    "中影紫荆影城成都天悦店",
    "成都天悦中影紫荆",
    "中影紫荆成都天悦",
    "中影紫荆影城天悦城",
  ]),
  c("chengdu-d8bd6321", "中影紫荆影城杜比蜀新天街店", "成都", "中国", ["CINITY"], "chain", [
    "中影紫荆影城杜比蜀新天街CINITY店",
    "中影紫荆杜比蜀新天",
    "中影紫荆影城成都杜比蜀新天店",
    "成都杜比蜀新天中影紫荆",
    "中影紫荆成都杜比蜀新天",
    "中影紫荆影城杜比蜀新天街",
  ]),
  c("chengdu-bd292495", "中影紫荆影城环球中心旗舰店", "成都", "中国", [], "chain", [
    "中影紫荆环球中心旗舰",
    "中影紫荆影城成都环球中心旗舰店",
    "成都环球中心旗舰中影紫荆",
    "中影紫荆成都环球中心旗舰",
    "中影紫荆影城环球中心旗舰",
  ]),
  c("chengdu-162db59d", "中影紫荆影城高新招商花园城店", "成都", "中国", [], "chain", [
    "中影紫荆高新招商花园",
    "中影紫荆影城成都高新招商花园店",
    "成都高新招商花园中影紫荆",
    "中影紫荆成都高新招商花园",
    "中影紫荆影城高新招商花园城",
  ]),
  c("chengdu-0c8d5da8", "华联影城双流店", "成都", "中国", [], "chain", [
    "华联影城双流",
    "华联影城成都双流店",
    "成都双流华联影城",
    "华联影城成都双流",
  ]),
  c("chengdu-4b9b67d9", "博纳影城大悦城店", "成都", "中国", ["IMAX"], "chain", [
    "博纳影城大悦城IMAX店",
    "博纳影城大悦",
    "博纳影城成都大悦店",
    "成都大悦博纳影城",
    "博纳影城成都大悦",
    "博纳影城大悦城",
  ]),
  c("chengdu-fef7e768", "博纳影城滨江天街店", "成都", "中国", [], "chain", [
    "博纳影城滨江天",
    "博纳影城成都滨江天店",
    "成都滨江天博纳影城",
    "博纳影城成都滨江天",
    "博纳影城滨江天街",
  ]),
  c("chengdu-47ce74de", "卢米埃影城凯德广场魅力城店", "成都", "中国", [], "chain", [
    "卢米埃影城凯德广场魅力城激光店",
    "卢米埃影城凯德广场魅力",
    "卢米埃影城成都凯德广场魅力店",
    "成都凯德广场魅力卢米埃影城",
    "卢米埃影城成都凯德广场魅力",
    "卢米埃影城凯德广场魅力城",
  ]),
  c("chengdu-dc67f73b", "卢米埃影城来福士店", "成都", "中国", [], "chain", [
    "卢米埃影城来福士杜比全景声激光店",
    "卢米埃影城来福士",
    "卢米埃影城成都来福士店",
    "成都来福士卢米埃影城",
    "卢米埃影城成都来福士",
  ]),
  c("chengdu-52cd0137", "卢米埃影城西宸天街店", "成都", "中国", [], "chain", [
    "卢米埃影城西宸天街杜比全景声激光店",
    "卢米埃影城西宸天",
    "卢米埃影城成都西宸天店",
    "成都西宸天卢米埃影城",
    "卢米埃影城成都西宸天",
    "卢米埃影城西宸天街",
  ]),
  c("chengdu-e13a21fd", "太平洋影城东站中环壹号店", "成都", "中国", [], "independent", [
    "太平洋影城东站中环壹号",
    "太平洋影城成都东站中环壹号店",
    "成都东站中环壹号太平洋影城",
    "太平洋影城成都东站中环壹号",
  ]),
  c("chengdu-6c398969", "太平洋影城九街店", "成都", "中国", [], "independent", ["太平洋影城九街"]),
  c("chengdu-05702eb4", "太平洋影城华阳四通店", "成都", "中国", [], "independent", [
    "太平洋影城华阳四通",
    "太平洋影城成都华阳四通店",
    "成都华阳四通太平洋影城",
    "太平洋影城成都华阳四通",
  ]),
  c("chengdu-5dfc5f82", "太平洋影城大丰店", "成都", "中国", [], "independent", ["太平洋影城大丰"]),
  c("chengdu-956e7d62", "太平洋影城富力广场店", "成都", "中国", [], "independent", [
    "太平洋影城富力",
    "太平洋影城成都富力店",
    "成都富力太平洋影城",
    "太平洋影城成都富力",
    "太平洋影城富力广场",
  ]),
  c("chengdu-102cedb6", "太平洋影城师大店", "成都", "中国", [], "independent", [
    "太平洋影城师大",
    "太平洋影城成都师大店",
    "成都师大太平洋影城",
    "太平洋影城成都师大",
  ]),
  c("chengdu-d632216d", "太平洋影城武侯店", "成都", "中国", [], "independent", [
    "太平洋影城武侯",
    "太平洋影城成都武侯店",
    "成都武侯太平洋影城",
    "太平洋影城成都武侯",
  ]),
  c("chengdu-51471b16", "太平洋影城沙湾店", "成都", "中国", [], "independent", ["太平洋影城沙湾"]),
  c("chengdu-d4f8a82c", "太平洋影城紫荆店", "成都", "中国", [], "independent", [
    "太平洋影城紫荆",
    "太平洋影城成都紫荆店",
    "成都紫荆太平洋影城",
    "太平洋影城成都紫荆",
  ]),
  c("chengdu-31cbd835", "太平洋影城西城天下店", "成都", "中国", [], "independent", [
    "太平洋影城西城天下",
    "太平洋影城成都西城天下店",
    "成都西城天下太平洋影城",
    "太平洋影城成都西城天下",
  ]),
  c("chengdu-b633a278", "太平洋影城西村大院", "成都", "中国", [], "independent", [
    "太平洋影城成都西村大院店",
    "成都西村大院太平洋影城",
    "太平洋影城成都西村大院",
  ]),
  c("chengdu-b227c86a", "太平洋影城金泉店", "成都", "中国", [], "independent", [
    "太平洋影城金泉",
    "太平洋影城成都金泉店",
    "成都金泉太平洋影城",
    "太平洋影城成都金泉",
  ]),
  c("chengdu-88f19fa2", "太平洋影城金科中心店", "成都", "中国", [], "independent", [
    "太平洋影城金科",
    "太平洋影城成都金科店",
    "成都金科太平洋影城",
    "太平洋影城成都金科",
    "太平洋影城金科中心",
  ]),
  c("chengdu-49cadf0c", "完美世界影城印象城店", "成都", "中国", ["LUXE"], "chain", [
    "完美世界LUXE印象城店",
    "完美世界影城印象",
    "完美世界影城成都印象店",
    "成都印象完美世界影城",
    "完美世界影城成都印象",
    "完美世界影城印象城",
  ]),
  c("chengdu-057d4284", "寰时影城光环店", "成都", "中国", ["IMAX"], "chain", [
    "寰时影城光环IMAX店",
    "寰时影城光环",
    "寰时影城成都光环店",
    "成都光环寰时影城",
    "寰时影城成都光环",
  ]),
  c("chengdu-9e9b7181", "寰映影城招商大魔方店", "成都", "中国", ["IMAX"], "chain", [
    "寰映影城招商大魔方IMAX店",
    "寰映影城招商大魔方",
    "寰映影城成都招商大魔方店",
    "成都招商大魔方寰映影城",
    "寰映影城成都招商大魔方",
  ]),
  c("chengdu-9cca60ee", "寰映影城龙泉驿世茂广场店", "成都", "中国", ["IMAX"], "chain", [
    "寰映影城龙泉驿世茂广场IMAX店",
    "寰映影城龙泉驿世茂",
    "寰映影城成都龙泉驿世茂店",
    "成都龙泉驿世茂寰映影城",
    "寰映影城成都龙泉驿世茂",
    "寰映影城龙泉驿世茂广场",
  ]),
  c("chengdu-3d830562", "峨影1958电影城", "成都", "中国", [], "independent", [
    "峨影1958电影城青羊",
    "青羊峨影1958电影城",
  ]),
  c("chengdu-7af5a4da", "幸福蓝海国际影城仁和新城店", "成都", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城仁和新城IMAX店",
    "幸福蓝海国际影城仁和新",
    "幸福蓝海国际影城成都仁和新店",
    "成都仁和新幸福蓝海国际影城",
    "幸福蓝海国际影城成都仁和新",
    "幸福蓝海国际影城仁和新城",
  ]),
  c("chengdu-b8e2a528", "幸福蓝海国际影城仁和春天光华店", "成都", "中国", [], "chain", [
    "幸福蓝海国际影城仁和春天光华",
    "幸福蓝海国际影城成都仁和春天光华店",
    "成都仁和春天光华幸福蓝海国际影城",
    "幸福蓝海国际影城成都仁和春天光华",
  ]),
  c("chengdu-8656aef0", "幸福蓝海国际影城泛悦城市广场店", "成都", "中国", ["LUXE"], "chain", [
    "幸福蓝海国际影城泛悦城市广场LUXE店",
    "幸福蓝海国际影城泛悦城市",
    "幸福蓝海国际影城成都泛悦城市店",
    "成都泛悦城市幸福蓝海国际影城",
    "幸福蓝海国际影城成都泛悦城市",
    "幸福蓝海国际影城泛悦城市广场",
  ]),
  c("chengdu-acc7e944", "幸福蓝海国际影城龙潭寺店", "成都", "中国", [], "chain", [
    "幸福蓝海国际影城龙潭寺",
    "幸福蓝海国际影城成都龙潭寺店",
    "成都龙潭寺幸福蓝海国际影城",
    "幸福蓝海国际影城成都龙潭寺",
  ]),
  c("chengdu-0406d93b", "影立方影城773东郊记忆店", "成都", "中国", ["IMAX"], "independent", [
    "影立方影城773IMAX东郊记忆店",
    "影立方773东郊记忆",
    "影立方影城成都773东郊记忆店",
    "成都773东郊记忆影立方",
    "影立方成都773东郊记忆",
    "影立方影城773东郊记忆",
  ]),
  c("chengdu-f0bd89cd", "成影和平电影院", "成都", "中国", [], "independent", [
    "成影影城草市街电影院",
    "草市街成影和平电影院",
    "成影和平",
    "成影影城成都和平店",
    "成都和平成影",
    "成影成都和平",
  ]),
  c("chengdu-31389a1a", "新光影城天地店", "成都", "中国", ["IMAX激光"], "chain", [
    "新光影城天地IMAX激光店",
    "新光影城温江天地店",
    "温江新光影城天地店",
    "新光影城天地",
    "新光影城成都天地店",
    "成都天地新光影城",
    "新光影城成都天地",
  ]),
  c("chengdu-4e9270d4", "星轶STARX影城双流远大店", "成都", "中国", [], "chain", [
    "星轶STARX影城双流远大",
    "星轶STARX影城成都双流远大店",
    "成都双流远大星轶STARX影城",
    "星轶STARX影城成都双流远大",
  ]),
  c("chengdu-bb2bdaf5", "横店电影城新都大丰店", "成都", "中国", [], "chain", [
    "横店电影城新都大丰",
    "横店电影城成都新都大丰店",
    "成都新都大丰横店电影城",
    "横店电影城成都新都大丰",
  ]),
  c("chengdu-7445666f", "横店电影城苏宁店", "成都", "中国", [], "chain", [
    "横店电影城苏宁",
    "横店电影城成都苏宁店",
    "成都苏宁横店电影城",
    "横店电影城成都苏宁",
  ]),
  c("chengdu-f7edd2b6", "横店电影城金牛店", "成都", "中国", [], "chain", [
    "横店电影城金牛",
    "横店电影城成都金牛店",
    "成都金牛横店电影城",
    "横店电影城成都金牛",
  ]),
  c("chengdu-75898427", "横店电影城锦江店", "成都", "中国", [], "chain", [
    "横店电影城锦江",
    "横店电影城成都锦江店",
    "成都锦江横店电影城",
    "横店电影城成都锦江",
  ]),
  c("chengdu-677b76dc", "沃美影城春熙路店", "成都", "中国", [], "chain", [
    "沃美影城春熙",
    "沃美影城成都春熙店",
    "成都春熙沃美影城",
    "沃美影城成都春熙",
    "沃美影城春熙路",
  ]),
  c("chengdu-a00548a0", "沃美影城龙湖上城天街店", "成都", "中国", ["LUXE"], "chain", [
    "沃美影城龙湖上城天街LUXE店",
    "沃美影城龙湖上城天",
    "沃美影城成都龙湖上城天店",
    "成都龙湖上城天沃美影城",
    "沃美影城成都龙湖上城天",
    "沃美影城龙湖上城天街",
  ]),
  c("chengdu-06041e3d", "百丽宫影城凯德天府店", "成都", "中国", [], "chain", [
    "百丽宫影城凯德天府",
    "百丽宫影城成都凯德天府店",
    "成都凯德天府百丽宫影城",
    "百丽宫影城成都凯德天府",
  ]),
  c("chengdu-feacdc78", "百丽宫影城太古里店", "成都", "中国", ["LUXE"], "chain", [
    "百丽宫影城LUXE太古里店",
    "百丽宫影城锦江太古里店",
    "锦江百丽宫影城太古里店",
    "百丽宫影城太古里",
    "百丽宫影城成都太古里店",
    "成都太古里百丽宫影城",
    "百丽宫影城成都太古里",
  ]),
  c("chengdu-e250d2e3", "苏宁影城新都苏宁广场店", "成都", "中国", [], "chain", [
    "苏宁影城新都苏宁",
    "苏宁影城成都新都苏宁店",
    "成都新都苏宁苏宁影城",
    "苏宁影城成都新都苏宁",
    "苏宁影城新都苏宁广场",
  ]),
  c("chengdu-fc9e0de2", "苏宁影城春熙路店", "成都", "中国", [], "chain", [
    "苏宁影城春熙",
    "苏宁影城成都春熙店",
    "成都春熙苏宁影城",
    "苏宁影城成都春熙",
    "苏宁影城春熙路",
  ]),
  c("chengdu-0e16b57a", "英皇电影城悠方店", "成都", "中国", [], "chain", [
    "英皇电影城悠方",
    "英皇电影城成都悠方店",
    "成都悠方英皇电影城",
    "英皇电影城成都悠方",
  ]),
  c("chengdu-5cdee86a", "金逸影城后花园爱琴海店", "成都", "中国", ["IMAX"], "chain", [
    "金逸影城后花园爱琴海IMAX店",
    "金逸影城郫都后花园爱琴海店",
    "郫都金逸影城后花园爱琴海店",
    "金逸影城后花园爱琴海",
    "金逸影城成都后花园爱琴海店",
    "成都后花园爱琴海金逸影城",
    "金逸影城成都后花园爱琴海",
  ]),
  c("chengdu-7492ade6", "金逸影城天府和悦店", "成都", "中国", ["IMAX激光"], "chain", [
    "金逸影城天府和悦IMAX激光店",
    "金逸影城天府和悦",
    "金逸影城成都天府和悦店",
    "成都天府和悦金逸影城",
    "金逸影城成都天府和悦",
  ]),
  c("chengdu-b624c289", "金逸影城鹏瑞利店", "成都", "中国", ["IMAX"], "chain", [
    "金逸影城鹏瑞利IMAX店",
    "金逸影城鹏瑞利",
    "金逸影城成都鹏瑞利店",
    "成都鹏瑞利金逸影城",
    "金逸影城成都鹏瑞利",
  ]),
  /* 四川省 · 眉山 */
  c("meishan-574d722d", "万达影城广场店", "眉山", "中国", [], "chain", ["万达影城广场"]),
  /* 四川省 · 绵阳 */
  c("mianyang-4b5e5235", "中影国际影城江油九悦店", "绵阳", "中国", ["CINITY", "LED"], "chain", [
    "中影国际影城江油九悦CINITY LED店",
    "中影国际影城九悦",
    "中影国际影城绵阳九悦店",
    "绵阳九悦中影国际影城",
    "中影国际影城绵阳九悦",
    "中影国际影城江油九悦",
  ]),
  c("mianyang-479a1103", "中影紫荆影城王府井店", "绵阳", "中国", [], "chain", [
    "中影紫荆王府井",
    "中影紫荆影城绵阳王府井店",
    "绵阳王府井中影紫荆",
    "中影紫荆绵阳王府井",
    "中影紫荆影城王府井",
  ]),
  /* 四川省 · 自贡 */
  c("zigong-71dfbe63", "优米影城富顺店", "自贡", "中国", [], "chain", [
    "优米富顺",
    "优米影城自贡富顺店",
    "自贡富顺优米",
    "优米自贡富顺",
    "优米影城富顺",
  ]),
  c("zigong-c99346ff", "黔南都匀万达广场店", "自贡", "中国", [], "chain", ["黔南都匀万达广场店影城"]),
  /* 天津市 · 天津 */
  c("tianjin-0dd4f6ac", "CGV影城黄河道店", "天津", "中国", ["ScreenX"], "chain", [
    "CGV影城黄河道ScreenX店",
    "CGV影城黄河道",
    "CGV影城天津黄河道店",
    "天津黄河道CGV影城",
    "CGV影城天津黄河道",
  ]),
  c("tianjin-c3d7ba99", "SFC上影影城北宁湾店", "天津", "中国", [], "chain", [
    "SFC上影影城北宁",
    "SFC上影影城天津北宁店",
    "天津北宁SFC上影影城",
    "SFC上影影城天津北宁",
    "SFC上影影城北宁湾",
  ]),
  c("tianjin-ed533951", "SFC上影影城天河城店", "天津", "中国", ["IMAX"], "chain", [
    "SFC上影影城天河城IMAX店",
    "SFC上影影城天河",
    "SFC上影影城天津天河店",
    "天津天河SFC上影影城",
    "SFC上影影城天津天河",
    "SFC上影影城天河城",
  ]),
  c("tianjin-10de580e", "SFC上影影城远洋乐堤港店", "天津", "中国", ["LED"], "chain", [
    "SFC上影影城远洋乐堤港VLED店",
    "SFC上影影城远洋乐堤",
    "SFC上影影城天津远洋乐堤店",
    "天津远洋乐堤SFC上影影城",
    "SFC上影影城天津远洋乐堤",
    "SFC上影影城远洋乐堤港",
  ]),
  c("tianjin-0fa3e2ef", "UME影城恒星世界店", "天津", "中国", [], "chain", [
    "UME影城恒星世界",
    "UME影城天津恒星世界店",
    "天津恒星世界UME影城",
    "UME影城天津恒星世界",
  ]),
  c("tianjin-ed45ca1c", "万达影城SM滨海城市广场店", "天津", "中国", ["IMAX"], "chain", [
    "万达影城SM滨海城市广场IMAX店",
    "万达影城sm滨海城市",
    "万达影城天津sm滨海城市店",
    "天津sm滨海城市万达影城",
    "万达影城天津sm滨海城市",
    "万达影城SM滨海城市广场",
  ]),
  c("tianjin-1ff0cb9b", "万达影城东丽店", "天津", "中国", ["CINITY"], "chain", [
    "万达影城东丽CINITY店",
    "万达影城东丽",
    "万达影城天津东丽店",
    "天津东丽万达影城",
    "万达影城天津东丽",
  ]),
  c("tianjin-64702501", "万达影城中铁诺德店", "天津", "中国", [], "chain", [
    "万达影城中铁诺德PRIME店",
    "万达影城中铁诺德",
    "万达影城天津中铁诺德店",
    "天津中铁诺德万达影城",
    "万达影城天津中铁诺德",
  ]),
  c("tianjin-e7974492", "万达影城塘沽店", "天津", "中国", [], "chain", [
    "万达影城塘沽",
    "万达影城天津塘沽店",
    "天津塘沽万达影城",
    "万达影城天津塘沽",
  ]),
  c("tianjin-c05b9fea", "万达影城河东店", "天津", "中国", ["IMAX激光"], "chain", [
    "万达影城河东激光IMAX店",
    "万达影城河东",
    "万达影城天津河东店",
    "天津河东万达影城",
    "万达影城天津河东",
  ]),
  c("tianjin-77af7e97", "万达影城西青万达店", "天津", "中国", [], "chain", [
    "万达影城西青万达激光店",
    "万达影城西青",
    "万达影城天津西青店",
    "天津西青万达影城",
    "万达影城天津西青",
    "万达影城西青万达",
  ]),
  c("tianjin-f6c246ea", "万达影城西青大悦汇星孚店", "天津", "中国", [], "chain", [
    "万达影城西青大悦汇星孚",
    "万达影城天津西青大悦汇星孚店",
    "天津西青大悦汇星孚万达影城",
    "万达影城天津西青大悦汇星孚",
  ]),
  c("tianjin-35655d0d", "万达影城西青社会山店", "天津", "中国", ["IMAX"], "chain", [
    "万达影城西青社会山IMAX店",
    "万达影城西青社会山",
    "万达影城天津西青社会山店",
    "天津西青社会山万达影城",
    "万达影城天津西青社会山",
  ]),
  c("tianjin-f7c84877", "上影国际影城滨江道店", "天津", "中国", [], "chain", [
    "上影国际影城滨江道",
    "上影国际影城天津滨江道店",
    "天津滨江道上影国际影城",
    "上影国际影城天津滨江道",
  ]),
  c("tianjin-d8039cb2", "上影国际影城辰悦广场店", "天津", "中国", [], "chain", [
    "上影国际影城辰悦",
    "上影国际影城天津辰悦店",
    "天津辰悦上影国际影城",
    "上影国际影城天津辰悦",
    "上影国际影城辰悦广场",
  ]),
  c("tianjin-d51fd5cf", "中影UE影城融创中心店", "天津", "中国", [], "chain", [
    "中影UE融创",
    "中影UE影城天津融创店",
    "天津融创中影UE",
    "中影UE天津融创",
    "中影UE影城融创中心",
  ]),
  c("tianjin-c701e2d7", "中影泰得影城气象台路店", "天津", "中国", [], "chain", [
    "中影泰得气象台",
    "中影泰得影城天津气象台店",
    "天津气象台中影泰得",
    "中影泰得天津气象台",
    "中影泰得影城气象台路",
  ]),
  c("tianjin-bd82e927", "保利万和CFR中北物美店", "天津", "中国", [], "chain", [
    "保利万和cfr中北物美",
    "保利万和天津cfr中北物美店",
    "天津cfr中北物美保利万和",
    "保利万和天津cfr中北物美",
  ]),
  c("tianjin-47e26b8e", "保利万和和悦汇店", "天津", "中国", [], "chain", [
    "保利万和和悦",
    "保利万和天津和悦店",
    "天津和悦保利万和",
    "保利万和天津和悦",
    "保利万和和悦汇",
  ]),
  c("tianjin-bc26f15c", "保利万和国金汇星孚店", "天津", "中国", [], "chain", [
    "保利万和国金汇星孚",
    "保利万和天津国金汇星孚店",
    "天津国金汇星孚保利万和",
    "保利万和天津国金汇星孚",
  ]),
  c("tianjin-cd9a1393", "保利万和恒隆广场店", "天津", "中国", [], "chain", [
    "保利万和恒隆",
    "保利万和天津恒隆店",
    "天津恒隆保利万和",
    "保利万和天津恒隆",
    "保利万和恒隆广场",
  ]),
  c("tianjin-49a4e3cd", "保利国际影城玫瑰湾店", "天津", "中国", [], "chain", [
    "保利国际影城玫瑰",
    "保利国际影城天津玫瑰店",
    "天津玫瑰保利国际影城",
    "保利国际影城天津玫瑰",
    "保利国际影城玫瑰湾",
  ]),
  c("tianjin-a1eead5c", "光明国际影城滨江道店", "天津", "中国", [], "chain", [
    "光明国际滨江道",
    "光明国际影城天津滨江道店",
    "天津滨江道光明国际",
    "光明国际天津滨江道",
    "光明国际影城滨江道",
  ]),
  c("tianjin-8afbc046", "农垦博纳影城津奥广场店", "天津", "中国", ["IMAX"], "chain", [
    "农垦博纳影城津奥广场IMAX店",
    "农垦博纳津奥",
    "农垦博纳影城天津津奥店",
    "天津津奥农垦博纳",
    "农垦博纳天津津奥",
    "农垦博纳影城津奥广场",
  ]),
  c("tianjin-71b1f239", "南方国际影城世纪都会店", "天津", "中国", [], "chain", [
    "南方国际世纪都会",
    "南方国际影城天津世纪都会店",
    "天津世纪都会南方国际",
    "南方国际天津世纪都会",
    "南方国际影城世纪都会",
  ]),
  c("tianjin-23afa126", "星轶STARX津南吾悦广场旗舰店", "天津", "中国", [], "chain", [
    "星轶starx津南吾悦广场旗舰",
    "星轶STARX影城天津starx津南吾悦广场旗舰店",
    "天津starx津南吾悦广场旗舰星轶",
    "星轶天津starx津南吾悦广场旗舰",
  ]),
  c("tianjin-c18ed5a5", "横店电影城枫雅印象城店", "天津", "中国", [], "chain", [
    "横店电影城枫雅印象",
    "横店电影城天津枫雅印象店",
    "天津枫雅印象横店电影城",
    "横店电影城天津枫雅印象",
    "横店电影城枫雅印象城",
  ]),
  c("tianjin-2328589c", "横店电影城瑞景店", "天津", "中国", ["CINITY"], "chain", [
    "横店CINITY瑞景店",
    "横店电影城瑞景",
    "横店电影城天津瑞景店",
    "天津瑞景横店电影城",
    "横店电影城天津瑞景",
  ]),
  c("tianjin-8bffcd03", "沃美影城鲁能城店", "天津", "中国", [], "chain", [
    "沃美影城鲁能城激光杜比全景声店",
    "沃美影城鲁能",
    "沃美影城天津鲁能店",
    "天津鲁能沃美影城",
    "沃美影城天津鲁能",
    "沃美影城鲁能城",
  ]),
  c("tianjin-0faab911", "海河剧院", "天津", "中国", [], "chain", ["海河"]),
  c("tianjin-78b10c12", "百丽宫影城陆家嘴店", "天津", "中国", ["LUXE"], "chain", [
    "百丽宫影城红桥陆家嘴店",
    "红桥百丽宫影城陆家嘴店",
    "百丽宫影城陆家嘴",
    "百丽宫影城天津陆家嘴店",
    "天津陆家嘴百丽宫影城",
    "百丽宫影城天津陆家嘴",
  ]),
  c("tianjin-089b68a1", "美亚影城水游城店", "天津", "中国", [], "chain", [
    "美亚水游",
    "美亚影城天津水游店",
    "天津水游美亚",
    "美亚天津水游",
    "美亚影城水游城",
  ]),
  c("tianjin-4b1ba98e", "金逸影城大悦城店", "天津", "中国", ["IMAX激光"], "chain", [
    "金逸影城大悦城IMAX激光店",
    "金逸影城大悦",
    "金逸影城天津大悦店",
    "天津大悦金逸影城",
    "金逸影城天津大悦",
    "金逸影城大悦城",
  ]),
  c("tianjin-960edde6", "金逸影城奥城店", "天津", "中国", [], "chain", ["金逸影城奥城"]),
  c("tianjin-f776993d", "金逸影城珠江国际中街店", "天津", "中国", [], "chain", [
    "金逸影城珠江国际中",
    "金逸影城天津珠江国际中店",
    "天津珠江国际中金逸影城",
    "金逸影城天津珠江国际中",
    "金逸影城珠江国际中街",
  ]),
  c("tianjin-bbab906b", "金逸影城西岸店", "天津", "中国", [], "chain", [
    "金逸影城西岸",
    "金逸影城天津西岸店",
    "天津西岸金逸影城",
    "金逸影城天津西岸",
  ]),
  c("tianjin-4b8c640f", "金逸影城鞍山西道店", "天津", "中国", [], "chain", [
    "金逸影城鞍山西道",
    "金逸影城天津鞍山西道店",
    "天津鞍山西道金逸影城",
    "金逸影城天津鞍山西道",
  ]),
  /* 宁夏 · 银川 */
  c("yinchuan-1414c469", "华联影城阅海新天地店", "银川", "中国", [], "chain", [
    "华联影城阅海新天地",
    "华联影城银川阅海新天地店",
    "银川阅海新天地华联影城",
    "华联影城银川阅海新天地",
  ]),
  c("yinchuan-5271f8dc", "沃美影城金凤店", "银川", "中国", [], "chain", [
    "沃美影城金凤",
    "沃美影城银川金凤店",
    "银川金凤沃美影城",
    "沃美影城银川金凤",
  ]),
  /* 安徽省 · 亳州 */
  c("bozhou-6041195c", "万达影城广场店", "亳州", "中国", [], "chain", ["万达影城广场"]),
  /* 安徽省 · 六安 */
  c("luan-e9c3802f", "万达影城广场店", "六安", "中国", [], "chain", ["万达影城广场"]),
  /* 安徽省 · 合肥 */
  c("hefei-04de3710", "万达影城天鹅湖万达广场店", "合肥", "中国", [], "chain", [
    "万达影城天鹅湖",
    "万达影城合肥天鹅湖店",
    "合肥天鹅湖万达影城",
    "万达影城合肥天鹅湖",
    "万达影城天鹅湖万达广场",
  ]),
  c("hefei-1b3a0324", "万达影城悦方IDMALL店", "合肥", "中国", [], "chain", [
    "万达影城悦方id",
    "万达影城合肥悦方id店",
    "合肥悦方id万达影城",
    "万达影城合肥悦方id",
    "万达影城悦方IDMALL",
  ]),
  c("hefei-c17851b9", "中影嘉莱影城龙塘华盛店", "合肥", "中国", [], "chain", [
    "中影嘉莱龙塘华盛",
    "中影嘉莱影城合肥龙塘华盛店",
    "合肥龙塘华盛中影嘉莱",
    "中影嘉莱合肥龙塘华盛",
    "中影嘉莱影城龙塘华盛",
  ]),
  c("hefei-9d6ecf16", "华联影城蒙城路店", "合肥", "中国", [], "chain", ["华联影城蒙城路"]),
  c("hefei-d7b902cd", "华联影城长江西路店", "合肥", "中国", [], "chain", [
    "华联影城长江西",
    "华联影城合肥长江西店",
    "合肥长江西华联影城",
    "华联影城合肥长江西",
    "华联影城长江西路",
  ]),
  c("hefei-e758aa6a", "华谊兄弟影城滨湖店", "合肥", "中国", [], "chain", [
    "华谊兄弟滨湖",
    "华谊兄弟影城合肥滨湖店",
    "合肥滨湖华谊兄弟",
    "华谊兄弟合肥滨湖",
    "华谊兄弟影城滨湖",
  ]),
  c("hefei-599e387e", "时代金球影城", "合肥", "中国", [], "chain", []),
  c("hefei-6923d1ce", "沃美影城", "合肥", "中国", [], "chain", []),
  c("hefei-321807bd", "耀莱成龙国际影城", "合肥", "中国", [], "chain", [
    "耀莱成龙国际",
    "耀莱成龙影城合肥国际店",
    "合肥国际耀莱成龙",
    "耀莱成龙合肥国际",
  ]),
  c("hefei-64140600", "花冲影城", "合肥", "中国", [], "chain", []),
  c("hefei-359639cf", "英嘉国际影城电影中心店", "合肥", "中国", ["CINITY", "LED"], "chain", [
    "英嘉国际影城电影中心CINITY LED店",
    "英嘉国际影城电影",
    "英嘉国际影城合肥电影店",
    "合肥电影英嘉国际影城",
    "英嘉国际影城合肥电影",
    "英嘉国际影城电影中心",
  ]),
  c("hefei-3b83fef7", "金逸影城家天下店", "合肥", "中国", [], "chain", [
    "金逸影城家天下巨幕店",
    "金逸影城家天下",
    "金逸影城合肥家天下店",
    "合肥家天下金逸影城",
    "金逸影城合肥家天下",
  ]),
  /* 安徽省 · 宣城 */
  c("xuancheng-9ca954e5", "宣城宣州万达广场店", "宣城", "中国", [], "chain", ["宣城宣州万达广场店影城"]),
  /* 安徽省 · 淮北 */
  c("huaibei-c8dd1436", "万达影城广场店", "淮北", "中国", [], "chain", ["万达影城广场"]),
  /* 安徽省 · 淮南 */
  c("huainan-393fe33e", "星轶STARX影城吾悦广场旗舰店", "淮南", "中国", ["IMAX"], "chain", [
    "星轶IMAX吾悦广场旗舰店",
    "星轶STARX影城吾悦广场旗舰",
    "星轶STARX影城淮南吾悦广场旗舰店",
    "淮南吾悦广场旗舰星轶STARX影城",
    "星轶STARX影城淮南吾悦广场旗舰",
  ]),
  /* 安徽省 · 滁州 */
  c("chuzhou-e9adbf26", "万达影城广场店", "滁州", "中国", [], "chain", ["万达影城广场"]),
  /* 安徽省 · 芜湖 */
  c("wuhu-b58df482", "万达影城华强广场店", "芜湖", "中国", [], "chain", [
    "万达影城华强",
    "万达影城芜湖华强店",
    "芜湖华强万达影城",
    "万达影城芜湖华强",
    "万达影城华强广场",
  ]),
  c("wuhu-0084d485", "万达影城镜湖万达广场店", "芜湖", "中国", [], "chain", [
    "万达影城镜湖",
    "万达影城芜湖镜湖店",
    "芜湖镜湖万达影城",
    "万达影城芜湖镜湖",
    "万达影城镜湖万达广场",
  ]),
  c("wuhu-d2287883", "大地影院银泰城店", "芜湖", "中国", [], "chain", [
    "大地影院银泰",
    "大地影院芜湖银泰店",
    "芜湖银泰大地影院",
    "大地影院芜湖银泰",
    "大地影院银泰城",
  ]),
  /* 安徽省 · 蚌埠 */
  c("bengbu-e5fe783e", "万达影城广场店", "蚌埠", "中国", [], "chain", ["万达影城广场"]),
  c("bengbu-f585425d", "万达影城文化广场店", "蚌埠", "中国", [], "chain", [
    "万达影城文化",
    "万达影城蚌埠文化店",
    "蚌埠文化万达影城",
    "万达影城蚌埠文化",
    "万达影城文化广场",
  ]),
  /* 安徽省 · 铜陵 */
  c("tongling-8bee6bc2", "万达影城广场店", "铜陵", "中国", [], "chain", ["万达影城广场"]),
  c("tongling-bb8d38f7", "北斗星城影城广场店", "铜陵", "中国", [], "chain", ["北斗星城影城广场"]),
  /* 安徽省 · 阜阳 */
  c("fuyang-aa9230d6", "阜阳颍州万达广场店", "阜阳", "中国", [], "chain", ["阜阳颍州万达广场店影城"]),
  /* 安徽省 · 马鞍山 */
  c("maanshan-8f73451e", "万达影城广场店", "马鞍山", "中国", [], "chain", ["万达影城广场"]),
  c("maanshan-db498a9f", "中影国际影城郑蒲港店", "马鞍山", "中国", [], "chain", [
    "中影国际影城郑蒲",
    "中影国际影城马鞍山郑蒲店",
    "马鞍山郑蒲中影国际影城",
    "中影国际影城马鞍山郑蒲",
    "中影国际影城郑蒲港",
  ]),
  /* 安徽省 · 黄山 */
  c("huangshan-220a5753", "万达影城天盈财富广场店", "黄山", "中国", [], "chain", [
    "万达影城天盈财富",
    "万达影城黄山天盈财富店",
    "黄山天盈财富万达影城",
    "万达影城黄山天盈财富",
    "万达影城天盈财富广场",
  ]),
  c("huangshan-fb673ab6", "金逸影城黎阳店", "黄山", "中国", ["IMAX"], "chain", [
    "金逸影城黎阳IMAX店",
    "金逸影城黎阳",
    "金逸影城黄山黎阳店",
    "黄山黎阳金逸影城",
    "金逸影城黄山黎阳",
  ]),
  /* 山东省 · 临沂 */
  c("linyi-7e929932", "CGV影城泰盛广场店", "临沂", "中国", [], "chain", [
    "CGV影城泰盛",
    "CGV影城临沂泰盛店",
    "临沂泰盛CGV影城",
    "CGV影城临沂泰盛",
    "CGV影城泰盛广场",
  ]),
  /* 山东省 · 德州 */
  c("dezhou-95fc1664", "万达影城广场店", "德州", "中国", [], "chain", ["万达影城广场"]),
  /* 山东省 · 日照 */
  c("rizhao-6fbcbcab", "CGV影城万象汇店", "日照", "中国", [], "chain", [
    "CGV影城万象",
    "CGV影城日照万象店",
    "日照万象CGV影城",
    "CGV影城日照万象",
    "CGV影城万象汇",
  ]),
  /* 山东省 · 泰安 */
  c("taian-d76256c3", "万达影城广场店", "泰安", "中国", [], "chain", ["万达影城广场"]),
  /* 山东省 · 济南 */
  c("jinan-58cb4740", "新世纪电影城CCpark店", "济南", "中国", [], "chain", [
    "新世纪CCpark",
    "CCpark影城",
  ]),
  c("jinan-c66b67a0", "CGV影城印象城店", "济南", "中国", ["IMAX"], "chain", [
    "CGV影城印象城IMAX店",
    "CGV影城历城印象城店",
    "历城CGV影城印象城店",
    "CGV影城印象",
    "CGV影城济南印象店",
    "济南印象CGV影城",
    "CGV影城济南印象",
    "CGV影城印象城",
  ]),
  c("jinan-7b020696", "万达影城经四路店", "济南", "中国", ["IMAX"], "chain", [
    "万达影城经四路IMAX店",
    "万达影城魏家庄经四路店",
    "魏家庄万达影城经四路店",
    "万达影城经四",
    "万达影城济南经四店",
    "济南经四万达影城",
    "万达影城济南经四",
    "万达影城经四路",
  ]),
  c("jinan-520db242", "万达影城莱芜茂业天地店", "济南", "中国", [], "chain", [
    "万达影城莱芜茂业天地",
    "万达影城济南莱芜茂业天地店",
    "济南莱芜茂业天地万达影城",
    "万达影城济南莱芜茂业天地",
  ]),
  c("jinan-ad47ab3e", "新世纪电影城嘉华购物广场店", "济南", "中国", [], "chain", [
    "新世纪嘉华",
    "嘉华购物广场影城",
  ]),
  c("jinan-03438378", "大地影院万虹广场店", "济南", "中国", [], "chain", [
    "大地影院万虹",
    "大地影院济南万虹店",
    "济南万虹大地影院",
    "大地影院济南万虹",
    "大地影院万虹广场",
  ]),
  c("jinan-a2809014", "大地影院王官庄华润万家店", "济南", "中国", [], "chain", [
    "大地影院王官庄华润万家",
    "大地影院济南王官庄华润万家店",
    "济南王官庄华润万家大地影院",
    "大地影院济南王官庄华润万家",
  ]),
  c("jinan-6c194015", "大地影院缤纷五洲店", "济南", "中国", [], "chain", [
    "大地影院缤纷五洲",
    "大地影院济南缤纷五洲店",
    "济南缤纷五洲大地影院",
    "大地影院济南缤纷五洲",
  ]),
  c("jinan-750a824c", "大地影院长清大学城店", "济南", "中国", [], "chain", [
    "大地影院长清大学",
    "大地影院济南长清大学店",
    "济南长清大学大地影院",
    "大地影院济南长清大学",
    "大地影院长清大学城",
  ]),
  c("jinan-f5a7e2af", "奥特大观影城", "济南", "中国", [], "chain", ["大观园商场"]),
  c("jinan-f798d20f", "山文星辉影城省体中心店", "济南", "中国", [], "chain", [
    "山文星辉省体",
    "山文星辉影城济南省体店",
    "济南省体山文星辉",
    "山文星辉济南省体",
    "山文星辉影城省体中心",
  ]),
  c("jinan-edc9483a", "幸福蓝海国际影城全运村中央广场店", "济南", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城全运村中央广场IMAX店",
    "幸福蓝海国际影城全运村中央",
    "幸福蓝海国际影城济南全运村中央店",
    "济南全运村中央幸福蓝海国际影城",
    "幸福蓝海国际影城济南全运村中央",
    "幸福蓝海国际影城全运村中央广场",
  ]),
  c("jinan-eb909f4f", "横店电影城丁豪广场店", "济南", "中国", [], "chain", [
    "横店电影城丁豪",
    "横店电影城济南丁豪店",
    "济南丁豪横店电影城",
    "横店电影城济南丁豪",
    "横店电影城丁豪广场",
  ]),
  c("jinan-5de7cc44", "横店电影城济阳华百广场店", "济南", "中国", [], "chain", [
    "横店电影城济阳华百",
    "横店电影城济南济阳华百店",
    "济南济阳华百横店电影城",
    "横店电影城济南济阳华百",
    "横店电影城济阳华百广场",
  ]),
  c("jinan-48d82aa4", "横店电影城章丘和谐广场店", "济南", "中国", [], "chain", [
    "横店电影城章丘和谐",
    "横店电影城济南章丘和谐店",
    "济南章丘和谐横店电影城",
    "横店电影城济南章丘和谐",
    "横店电影城章丘和谐广场",
  ]),
  c("jinan-b1af1169", "横店电影城莱芜店", "济南", "中国", [], "chain", [
    "横店电影城莱芜",
    "横店电影城济南莱芜店",
    "济南莱芜横店电影城",
    "横店电影城济南莱芜",
  ]),
  c("jinan-111f9a49", "橙天嘉禾影城中海环宇城店", "济南", "中国", [], "chain", [
    "橙天嘉禾影城中海环宇",
    "橙天嘉禾影城济南中海环宇店",
    "济南中海环宇橙天嘉禾影城",
    "橙天嘉禾影城济南中海环宇",
    "橙天嘉禾影城中海环宇城",
  ]),
  c("jinan-a09798a2", "沃美K88名泉广场店", "济南", "中国", [], "chain", [
    "沃美k88名泉",
    "沃美影城济南k88名泉店",
    "济南k88名泉沃美",
    "沃美济南k88名泉",
    "沃美K88名泉广场",
  ]),
  c("jinan-ecd20d8b", "新世纪电影城泉城路店", "济南", "中国", [], "chain", [
    "泉城路悦荟",
    "新世纪泉城路",
    "悦荟泉城路",
    "泉城路影城",
  ]),
  c("jinan-cc41b763", "新世纪电影城洪楼海蔚广场店", "济南", "中国", [], "chain", [
    "新世纪洪楼",
    "洪楼海蔚广场影城",
  ]),
  c("jinan-41b7876f", "新世纪电影城燕山银座店", "济南", "中国", [], "chain", [
    "新世纪燕山银座",
    "燕山银座影城",
  ]),
  c("jinan-a93c200d", "新世纪电影城玉函银座店", "济南", "中国", [], "chain", [
    "新世纪玉函银座",
    "玉函银座影城",
  ]),
  c("jinan-d8de78c1", "新世纪电影城美莲广场店", "济南", "中国", [], "chain", [
    "新世纪美莲广场",
    "美莲广场店影城",
  ]),
  c("jinan-dcb0dfff", "耀莱成龙影城绿地普利中心店", "济南", "中国", [], "chain", [
    "耀莱成龙影城绿地普利",
    "耀莱成龙影城济南绿地普利店",
    "济南绿地普利耀莱成龙影城",
    "耀莱成龙影城济南绿地普利",
    "耀莱成龙影城绿地普利中心",
  ]),
  c("jinan-fed31a00", "耀莱成龙影城领秀城店", "济南", "中国", [], "chain", [
    "耀莱成龙影城领秀",
    "耀莱成龙影城济南领秀店",
    "济南领秀耀莱成龙影城",
    "耀莱成龙影城济南领秀",
    "耀莱成龙影城领秀城",
  ]),
  c("jinan-bc96fa29", "新世纪电影城赛博数码广场店", "济南", "中国", [], "chain", [
    "新世纪赛博数码",
    "赛博数码广场影城",
  ]),
  c("jinan-d272c758", "金逸影城印象济南店", "济南", "中国", [], "chain", [
    "金逸影城印象济南",
    "金逸影城济南印象济南店",
    "济南印象济南金逸影城",
    "金逸影城济南印象济南",
  ]),
  c("jinan-9d7ed761", "新世纪电影城长清大学城银座店", "济南", "中国", [], "chain", [
    "新世纪长清大学城",
    "长清大学城银座影城",
  ]),
  c("jinan-185991ef", "新世纪电影城阳光100美乐汇店", "济南", "中国", [], "chain", [
    "新世纪阳光100",
    "阳光100美乐汇影城",
  ]),
  c("jinan-bf48f60d", "鲁信影城和谐广场店", "济南", "中国", [], "chain", [
    "鲁信影城和谐",
    "鲁信影城济南和谐店",
    "济南和谐鲁信影城",
    "鲁信影城济南和谐",
    "鲁信影城和谐广场",
  ]),
  c("jinan-762734f6", "鲁信影城欧亚大观乐活城等店", "济南", "中国", [], "chain", [
    "鲁信影城欧亚大观乐活城等",
    "鲁信影城济南欧亚大观乐活城等店",
    "济南欧亚大观乐活城等鲁信影城",
    "鲁信影城济南欧亚大观乐活城等",
  ]),
  c("jinan-73487d42", "鲁信影城省体育中心店", "济南", "中国", [], "chain", [
    "鲁信影城省体育",
    "鲁信影城济南省体育店",
    "济南省体育鲁信影城",
    "鲁信影城济南省体育",
    "鲁信影城省体育中心",
  ]),
  c("jinan-da63e69f", "鲁信影城银座商城店", "济南", "中国", [], "chain", [
    "鲁信影城银座商",
    "鲁信影城济南银座商店",
    "济南银座商鲁信影城",
    "鲁信影城济南银座商",
    "鲁信影城银座商城",
  ]),
  c("jinan-12079f2c", "新世纪电影城黄金99店", "济南", "中国", ["中国巨幕"], "chain", [
    "新世纪黄金99",
    "黄金99影城",
  ]),
  /* 山东省 · 济宁 */
  c("jining-8cd4d878", "京杭影城济州上城店", "济宁", "中国", ["CINITY"], "chain", [
    "京杭影城CINITY济州上城店",
    "京杭影城济州上",
    "京杭影城济宁济州上店",
    "济宁济州上京杭影城",
    "京杭影城济宁济州上",
    "京杭影城济州上城",
  ]),
  c("jining-2741ff6d", "星轶STARX店", "济宁", "中国", [], "chain", [
    "星轶starx",
    "星轶STARX影城济宁starx店",
    "济宁starx星轶",
    "星轶济宁starx",
  ]),
  /* 山东省 · 潍坊 */
  c("weifang-e7acd506", "万达影城寿光全福元百货店", "潍坊", "中国", [], "chain", [
    "万达影城寿光全福元百货",
    "万达影城潍坊寿光全福元百货店",
    "潍坊寿光全福元百货万达影城",
    "万达影城潍坊寿光全福元百货",
  ]),
  c("weifang-eb95d1e2", "万达影城广场店", "潍坊", "中国", [], "chain", ["万达影城广场"]),
  c("weifang-cc887072", "万达影城银座广场店", "潍坊", "中国", [], "chain", [
    "万达影城银座",
    "万达影城潍坊银座店",
    "潍坊银座万达影城",
    "万达影城潍坊银座",
    "万达影城银座广场",
  ]),
  c("weifang-4d538ba8", "保利万和昌乐中百店", "潍坊", "中国", [], "chain", [
    "保利万和昌乐中百",
    "保利万和潍坊昌乐中百店",
    "潍坊昌乐中百保利万和",
    "保利万和潍坊昌乐中百",
  ]),
  /* 山东省 · 青岛 */
  c("qingdao-92aa4fa0", "CGV影城新都心店", "青岛", "中国", [], "chain", [
    "CGV影城新都心",
    "CGV影城青岛新都心店",
    "青岛新都心CGV影城",
    "CGV影城青岛新都心",
  ]),
  c("qingdao-388a609e", "SFC上影影城金狮广场店", "青岛", "中国", ["IMAX"], "chain", [
    "SFC上影影城金狮广场IMAX店",
    "SFC上影影城崂山金狮广场店",
    "崂山SFC上影影城金狮广场店",
    "SFC上影影城金狮",
    "SFC上影影城青岛金狮店",
    "青岛金狮SFC上影影城",
    "SFC上影影城青岛金狮",
    "SFC上影影城金狮广场",
  ]),
  c("qingdao-aab82196", "万象影城城店", "青岛", "中国", [], "chain", ["万象影城城"]),
  c("qingdao-c8ebb0c0", "万象影城崂山万象汇店", "青岛", "中国", [], "chain", [
    "万象影城崂山万象",
    "万象影城青岛崂山万象店",
    "青岛崂山万象万象影城",
    "万象影城青岛崂山万象",
    "万象影城崂山万象汇",
  ]),
  c("qingdao-613ebafa", "万达影城CBD店", "青岛", "中国", [], "chain", [
    "万达影城cbd",
    "万达影城青岛cbd店",
    "青岛cbd万达影城",
    "万达影城青岛cbd",
  ]),
  c("qingdao-ddaa741e", "万达影城东方影都融创茂店", "青岛", "中国", [], "chain", [
    "万达影城东方影都融创茂",
    "万达影城青岛东方影都融创茂店",
    "青岛东方影都融创茂万达影城",
    "万达影城青岛东方影都融创茂",
  ]),
  c("qingdao-29df936b", "万达影城台东店", "青岛", "中国", [], "chain", [
    "万达影城台东",
    "万达影城青岛台东店",
    "青岛台东万达影城",
    "万达影城青岛台东",
  ]),
  c("qingdao-5679b0cb", "万达影城延吉路店", "青岛", "中国", [], "chain", [
    "万达影城市北延吉路店",
    "市北万达影城延吉路店",
    "万达影城延吉",
    "万达影城青岛延吉店",
    "青岛延吉万达影城",
    "万达影城青岛延吉",
    "万达影城延吉路",
  ]),
  c("qingdao-d517b9c2", "万达影城李沧万达广场店", "青岛", "中国", [], "chain", [
    "万达影城李沧",
    "万达影城青岛李沧店",
    "青岛李沧万达影城",
    "万达影城青岛李沧",
    "万达影城李沧万达广场",
  ]),
  c("qingdao-06c319a7", "万达影城高新区世茂店", "青岛", "中国", [], "chain", [
    "万达影城高新区世茂",
    "万达影城青岛高新区世茂店",
    "青岛高新区世茂万达影城",
    "万达影城青岛高新区世茂",
  ]),
  c("qingdao-471fecd3", "中影国际影城深蓝店", "青岛", "中国", ["CINITY", "LED"], "chain", [
    "中影国际影城深蓝CINITY LED店",
    "中影国际影城深蓝",
    "中影国际影城青岛深蓝店",
    "青岛深蓝中影国际影城",
    "中影国际影城青岛深蓝",
  ]),
  c("qingdao-5da6eba3", "华艺影城莱西店", "青岛", "中国", [], "chain", [
    "华艺影城本地莱西店",
    "本地华艺影城莱西店",
    "华艺莱西",
    "华艺影城青岛莱西店",
    "青岛莱西华艺",
    "华艺青岛莱西",
    "华艺影城莱西",
  ]),
  c("qingdao-25e6e55e", "华艺影城西海岸店", "青岛", "中国", [], "chain", [
    "华艺西海岸",
    "华艺影城青岛西海岸店",
    "青岛西海岸华艺",
    "华艺青岛西海岸",
    "华艺影城西海岸",
  ]),
  c("qingdao-c965d0a1", "奥维尔国际影城", "青岛", "中国", [], "chain", []),
  c("qingdao-8304d058", "幸福蓝海国际影城即墨店", "青岛", "中国", [], "chain", [
    "幸福蓝海国际影城即墨",
    "幸福蓝海国际影城青岛即墨店",
    "青岛即墨幸福蓝海国际影城",
    "幸福蓝海国际影城青岛即墨",
  ]),
  c("qingdao-f02a96bb", "新业广场影城", "青岛", "中国", [], "chain", []),
  c("qingdao-3f58dec0", "星轶STARX影城黄岛吾悦广场旗舰店", "青岛", "中国", ["IMAX"], "chain", [
    "星轶STARX影城黄岛吾悦广场IMAX旗舰店",
    "星轶STARX影城西海岸黄岛吾悦广场旗舰店",
    "西海岸星轶STARX影城黄岛吾悦广场旗舰店",
    "星轶STARX影城黄岛吾悦广场旗舰",
    "星轶STARX影城青岛黄岛吾悦广场旗舰店",
    "青岛黄岛吾悦广场旗舰星轶STARX影城",
    "星轶STARX影城青岛黄岛吾悦广场旗舰",
  ]),
  c("qingdao-f54b9a4f", "泽艺影城永旺店", "青岛", "中国", [], "chain", [
    "泽艺影城市北永旺店",
    "市北泽艺影城永旺店",
    "泽艺影城永旺",
    "泽艺影城青岛永旺店",
    "青岛永旺泽艺影城",
    "泽艺影城青岛永旺",
  ]),
  c("qingdao-d1d57d93", "耀莱成龙影城黄岛店", "青岛", "中国", [], "chain", [
    "耀莱成龙影城黄岛",
    "耀莱成龙影城青岛黄岛店",
    "青岛黄岛耀莱成龙影城",
    "耀莱成龙影城青岛黄岛",
  ]),
  c("qingdao-59b188aa", "艺佳电影城", "青岛", "中国", [], "chain", [
    "艺佳电影城城阳",
    "城阳艺佳电影城",
  ]),
  c("qingdao-72f98feb", "艾尚乐汀影城银座店", "青岛", "中国", [], "chain", [
    "艾尚乐汀影城市南银座店",
    "市南艾尚乐汀影城银座店",
    "艾尚乐汀影城银座",
    "艾尚乐汀影城青岛银座店",
    "青岛银座艾尚乐汀影城",
    "艾尚乐汀影城青岛银座",
  ]),
  c("qingdao-67d7aafa", "苏宁影城李沧店", "青岛", "中国", [], "chain", [
    "苏宁影城李沧",
    "苏宁影城青岛李沧店",
    "青岛李沧苏宁影城",
    "苏宁影城青岛李沧",
  ]),
  c("qingdao-0bda7a72", "西海岸宏程影城", "青岛", "中国", [], "chain", []),
  c("qingdao-a4bf53cf", "西海岸电影城吉韩店", "青岛", "中国", [], "chain", [
    "西海岸电影城吉韩",
    "西海岸电影城青岛吉韩店",
    "青岛吉韩西海岸电影城",
    "西海岸电影城青岛吉韩",
  ]),
  c("qingdao-e0071fb9", "西海岸电影城家佳源店", "青岛", "中国", [], "chain", [
    "西海岸电影城家佳源",
    "西海岸电影城青岛家佳源店",
    "青岛家佳源西海岸电影城",
    "西海岸电影城青岛家佳源",
  ]),
  c("qingdao-5e6595b1", "金逸影城悦荟广场店", "青岛", "中国", [], "chain", [
    "金逸影城市北悦荟广场店",
    "市北金逸影城悦荟广场店",
    "金逸影城悦荟",
    "金逸影城青岛悦荟店",
    "青岛悦荟金逸影城",
    "金逸影城青岛悦荟",
    "金逸影城悦荟广场",
  ]),
  /* 山西省 · 太原 */
  c("taiyuan-df7330a3", "CGV影城印象城店", "太原", "中国", [], "chain", [
    "CGV影城印象",
    "CGV影城太原印象店",
    "太原印象CGV影城",
    "CGV影城太原印象",
    "CGV影城印象城",
  ]),
  c("taiyuan-f93b2340", "UME影城山西太原店", "太原", "中国", [], "chain", [
    "UME影城山西太原",
    "UME影城太原山西太原店",
    "太原山西太原UME影城",
    "UME影城太原山西太原",
  ]),
  c("taiyuan-f5d9421a", "Wanda龙湖店", "太原", "中国", ["IMAX激光"], "chain", ["Wanda龙湖店影城"]),
  c("taiyuan-2bc0a394", "博纳影城晋阳街店", "太原", "中国", [], "chain", [
    "博纳影城晋阳",
    "博纳影城太原晋阳店",
    "太原晋阳博纳影城",
    "博纳影城太原晋阳",
    "博纳影城晋阳街",
  ]),
  c("taiyuan-bbc800ed", "博纳影城茂业天地店", "太原", "中国", [], "chain", [
    "博纳影城茂业天地",
    "博纳影城太原茂业天地店",
    "太原茂业天地博纳影城",
    "博纳影城太原茂业天地",
  ]),
  c("taiyuan-b53030c6", "奥斯卡国际影城", "太原", "中国", [], "chain", []),
  c("taiyuan-419e9a35", "山西剧院", "太原", "中国", [], "chain", ["山西"]),
  c("taiyuan-3daf2941", "斐波影城国金中心店", "太原", "中国", [], "chain", [
    "斐波影城国金",
    "斐波影城太原国金店",
    "太原国金斐波影城",
    "斐波影城太原国金",
    "斐波影城国金中心",
  ]),
  c("taiyuan-46567336", "星轶STARX影城&STARX店", "太原", "中国", [], "chain", [
    "星轶STARX影城杜比全景声&STARX激光店",
    "星轶STARX影城&starx",
    "星轶STARX影城太原&starx店",
    "太原&starx星轶STARX影城",
    "星轶STARX影城太原&starx",
  ]),
  c("taiyuan-283c6fa0", "横店电影城王府井店", "太原", "中国", [], "chain", [
    "横店电影城王府井",
    "横店电影城太原王府井店",
    "太原王府井横店电影城",
    "横店电影城太原王府井",
  ]),
  /* 山西省 · 运城 */
  c("yuncheng-34dd54bd", "苏宁影城河东东街店", "运城", "中国", [], "chain", [
    "苏宁影城河东东",
    "苏宁影城运城河东东店",
    "运城河东东苏宁影城",
    "苏宁影城运城河东东",
    "苏宁影城河东东街",
  ]),
  /* 广东省 · 东莞 */
  c("dongguan-440d5b96", "万达影城G1丰汇广场店", "东莞", "中国", [], "chain", [
    "万达影城g1丰",
    "万达影城东莞g1丰店",
    "东莞g1丰万达影城",
    "万达影城东莞g1丰",
    "万达影城G1丰汇广场",
  ]),
  c("dongguan-cce78cb6", "万达影城东城万达广场店", "东莞", "中国", [], "chain", [
    "万达影城东城",
    "万达影城东莞东城店",
    "东莞东城万达影城",
    "万达影城东莞东城",
    "万达影城东城万达广场",
  ]),
  c("dongguan-cd8913d8", "万达影城虎门万达广场店", "东莞", "中国", [], "chain", [
    "万达影城虎门",
    "万达影城东莞虎门店",
    "东莞虎门万达影城",
    "万达影城东莞虎门",
    "万达影城虎门万达广场",
  ]),
  /* 广东省 · 中山 */
  c("zhongshan-66a7c636", "CGV影城", "中山", "中国", [], "chain", []),
  c("zhongshan-aa776795", "万达影城大信新都汇店", "中山", "中国", [], "chain", [
    "万达影城大信新",
    "万达影城中山大信新店",
    "中山大信新万达影城",
    "万达影城中山大信新",
    "万达影城大信新都汇",
  ]),
  c("zhongshan-01eb9ae5", "金逸电影城", "中山", "中国", [], "chain", []),
  /* 广东省 · 佛山 */
  c("foshan-cdc3713e", "CGV影城星星十亩地店", "佛山", "中国", ["IMAX"], "chain", [
    "CGV影城星星十亩地IMAX店",
    "CGV影城星星十亩地",
    "CGV影城佛山星星十亩地店",
    "佛山星星十亩地CGV影城",
    "CGV影城佛山星星十亩地",
  ]),
  c("foshan-2f7c04b7", "UV影院和华店", "佛山", "中国", ["LUXE"], "chain", [
    "UV影院LUXE和华店",
    "UV影院南海黄岐和华店",
    "南海黄岐UV影院和华店",
    "UV影院和华",
    "UV影院佛山和华店",
    "佛山和华UV影院",
    "UV影院佛山和华",
  ]),
  c("foshan-540700c6", "万象影城顺德万象汇店", "佛山", "中国", ["Dolby Cinema"], "chain", [
    "万象影城顺德万象汇杜比巨幕店",
    "万象影城顺德万象",
    "万象影城佛山顺德万象店",
    "佛山顺德万象万象影城",
    "万象影城佛山顺德万象",
    "万象影城顺德万象汇",
  ]),
  c("foshan-440d7dc7", "万达影城三水万达广场店", "佛山", "中国", [], "chain", [
    "万达影城三水",
    "万达影城佛山三水店",
    "佛山三水万达影城",
    "万达影城佛山三水",
    "万达影城三水万达广场",
  ]),
  c("foshan-a9f4f1ec", "万达影城南海万达广场店", "佛山", "中国", [], "chain", [
    "万达影城南海",
    "万达影城佛山南海店",
    "佛山南海万达影城",
    "万达影城佛山南海",
    "万达影城南海万达广场",
  ]),
  c("foshan-36d231a3", "三克影院ALSO店", "佛山", "中国", [], "chain", [
    "三克影院顺德ALSO店",
    "顺德三克影院ALSO店",
    "三克影院also",
    "三克影院佛山also店",
    "佛山also三克影院",
    "三克影院佛山also",
  ]),
  c("foshan-e5368d7b", "中影佰纳影城嘉荟店", "佛山", "中国", [], "chain", [
    "中影佰纳影城嘉荟DMAX店",
    "中影佰纳影城南海嘉荟店",
    "南海中影佰纳影城嘉荟店",
    "中影佰纳嘉荟",
    "中影佰纳影城佛山嘉荟店",
    "佛山嘉荟中影佰纳",
    "中影佰纳佛山嘉荟",
    "中影佰纳影城嘉荟",
  ]),
  c("foshan-e1addc9b", "中影国际影城顺德欢乐海岸店", "佛山", "中国", ["CINITY"], "chain", [
    "中影国际影城顺德欢乐海岸CINITY店",
    "中影国际影城顺德欢乐海岸",
    "中影国际影城佛山顺德欢乐海岸店",
    "佛山顺德欢乐海岸中影国际影城",
    "中影国际影城佛山顺德欢乐海岸",
  ]),
  c("foshan-d6183cf4", "保利国际影城南海店", "佛山", "中国", [], "chain", [
    "保利国际影城国际南海店",
    "保利国际影城南海",
    "保利国际影城佛山南海店",
    "佛山南海保利国际影城",
    "保利国际影城佛山南海",
  ]),
  c("foshan-436e58ba", "华纳影城永润里水店", "佛山", "中国", [], "chain", [
    "华纳永润里水",
    "华纳影城佛山永润里水店",
    "佛山永润里水华纳",
    "华纳佛山永润里水",
    "华纳影城永润里水",
  ]),
  c("foshan-45fc91e9", "南方新世界影城大良店", "佛山", "中国", [], "chain", [
    "南方新世界大良",
    "南方新世界影城佛山大良店",
    "佛山大良南方新世界",
    "南方新世界佛山大良",
    "南方新世界影城大良",
  ]),
  c("foshan-2e076cfc", "卢米埃影城顺德印象城店", "佛山", "中国", [], "chain", [
    "卢米埃影城顺德印象",
    "卢米埃影城佛山顺德印象店",
    "佛山顺德印象卢米埃影城",
    "卢米埃影城佛山顺德印象",
    "卢米埃影城顺德印象城",
  ]),
  c("foshan-459498b9", "大扬影城陈村顺联店", "佛山", "中国", [], "chain", [
    "大扬陈村顺联",
    "大扬影城佛山陈村顺联店",
    "佛山陈村顺联大扬",
    "大扬佛山陈村顺联",
    "大扬影城陈村顺联",
  ]),
  c("foshan-776570ef", "大洋时代影城", "佛山", "中国", [], "chain", []),
  c("foshan-b45d1416", "星汇佰德影城", "佛山", "中国", [], "chain", [
    "星汇佰德店",
    "星汇佰德南海店",
    "南海星汇佰德店",
    "星汇佰德",
  ]),
  c("foshan-c9e634c7", "星美国际影城黄岐嘉洲店", "佛山", "中国", [], "chain", [
    "星美国际影城黄岐嘉洲",
    "星美国际影城佛山黄岐嘉洲店",
    "佛山黄岐嘉洲星美国际影城",
    "星美国际影城佛山黄岐嘉洲",
  ]),
  c("foshan-7a72ac72", "横店电影城石湾店", "佛山", "中国", [], "chain", ["横店电影城石湾"]),
  c("foshan-e35ce0ca", "比高影城北滘店", "佛山", "中国", [], "chain", [
    "比高北滘",
    "比高影城佛山北滘店",
    "佛山北滘比高",
    "比高佛山北滘",
    "比高影城北滘",
  ]),
  c("foshan-fc74f363", "环影天地映月湖环宇城店", "佛山", "中国", [], "chain", [
    "环影天地映月湖环宇",
    "环影天地佛山映月湖环宇店",
    "佛山映月湖环宇环影天地",
    "环影天地佛山映月湖环宇",
    "环影天地映月湖环宇城",
  ]),
  c("foshan-a3834cbe", "环球国际影城碧桂园店", "佛山", "中国", [], "chain", [
    "环球国际影城顺德碧桂园店",
    "顺德环球国际影城碧桂园店",
    "环球国际碧桂园",
    "环球国际影城佛山碧桂园店",
    "佛山碧桂园环球国际",
    "环球国际佛山碧桂园",
    "环球国际影城碧桂园",
  ]),
  c("foshan-58a17fa2", "百老汇影城千灯湖环宇城店", "佛山", "中国", [], "chain", [
    "百老汇影城千灯湖环宇",
    "百老汇影城佛山千灯湖环宇店",
    "佛山千灯湖环宇百老汇影城",
    "百老汇影城佛山千灯湖环宇",
    "百老汇影城千灯湖环宇城",
  ]),
  c("foshan-d6478ece", "脉铂影城金沙洲店", "佛山", "中国", [], "chain", [
    "脉铂金沙洲",
    "脉铂影城佛山金沙洲店",
    "佛山金沙洲脉铂",
    "脉铂佛山金沙洲",
    "脉铂影城金沙洲",
  ]),
  c("foshan-f11ebb80", "脉铂影城金铂中心店", "佛山", "中国", [], "chain", [
    "脉铂金铂",
    "脉铂影城佛山金铂店",
    "佛山金铂脉铂",
    "脉铂佛山金铂",
    "脉铂影城金铂中心",
  ]),
  c("foshan-e9396dcb", "脉铂影城黄岐店", "佛山", "中国", [], "chain", [
    "脉铂黄岐",
    "脉铂影城佛山黄岐店",
    "佛山黄岐脉铂",
    "脉铂佛山黄岐",
    "脉铂影城黄岐",
  ]),
  c("foshan-1fa35139", "英皇电影城岭南站店", "佛山", "中国", [], "chain", [
    "英皇电影城岭南站",
    "英皇电影城佛山岭南站店",
    "佛山岭南站英皇电影城",
    "英皇电影城佛山岭南站",
  ]),
  c("foshan-578b64ab", "金逸影城银钻顺德伦教店", "佛山", "中国", [], "chain", [
    "金逸影城银钻顺德伦教",
    "金逸影城佛山银钻顺德伦教店",
    "佛山银钻顺德伦教金逸影城",
    "金逸影城佛山银钻顺德伦教",
  ]),
  c("foshan-189ed5c6", "金逸影城顺德彩虹店", "佛山", "中国", ["IMAX"], "chain", [
    "金逸影城顺德彩虹IMAX店",
    "金逸影城顺德彩虹",
    "金逸影城佛山顺德彩虹店",
    "佛山顺德彩虹金逸影城",
    "金逸影城佛山顺德彩虹",
  ]),
  c("foshan-a202f289", "金逸影城鹏瑞利店", "佛山", "中国", ["IMAX"], "chain", [
    "金逸影城鹏瑞利IMAX店",
    "金逸影城鹏瑞利",
    "金逸影城佛山鹏瑞利店",
    "佛山鹏瑞利金逸影城",
    "金逸影城佛山鹏瑞利",
  ]),
  /* 广东省 · 广州 */
  c("guangzhou-1c54abaa", "CGV影城K11店", "广州", "中国", [], "chain", [
    "CGV影城天河K11店",
    "天河CGV影城K11店",
    "CGV影城k11",
    "CGV影城广州k11店",
    "广州k11CGV影城",
    "CGV影城广州k11",
  ]),
  c("guangzhou-41898a5a", "CGV影城北京路店", "广州", "中国", ["4DX"], "chain", [
    "CGV影城北京路4DX店",
    "CGV影城越秀北京路店",
    "越秀CGV影城北京路店",
    "CGV影城北京路",
  ]),
  c("guangzhou-190f5f6e", "SFC上影影城广州店", "广州", "中国", [], "chain", [
    "海珠燕汇广场",
    "SFC上影影城广州",
  ]),
  c("guangzhou-5439e7b1", "万达影城佳永盈熙广场店", "广州", "中国", [], "chain", [
    "万达影城海珠佳永盈熙广场店",
    "海珠万达影城佳永盈熙广场店",
    "万达影城佳永盈熙",
    "万达影城广州佳永盈熙店",
    "广州佳永盈熙万达影城",
    "万达影城广州佳永盈熙",
    "万达影城佳永盈熙广场",
  ]),
  c("guangzhou-1f99e951", "万达影城北京路五月花广场店", "广州", "中国", [], "chain", [
    "万达影城越秀北京路五月花广场店",
    "越秀万达影城北京路五月花广场店",
    "万达影城路五月花",
    "万达影城广州路五月花店",
    "广州路五月花万达影城",
    "万达影城广州路五月花",
    "万达影城北京路五月花广场",
  ]),
  c("guangzhou-81d149ac", "万达影城江高亿达方圆荟店", "广州", "中国", [], "chain", [
    "万达影城白云江高亿达方圆荟店",
    "白云万达影城江高亿达方圆荟店",
    "万达影城江高亿达方圆荟",
    "万达影城广州江高亿达方圆荟店",
    "广州江高亿达方圆荟万达影城",
    "万达影城广州江高亿达方圆荟",
  ]),
  c("guangzhou-867a867a", "万达影城洛溪喜邻里店", "广州", "中国", [], "chain", [
    "万达影城番禺洛溪喜邻里店",
    "番禺万达影城洛溪喜邻里店",
    "万达影城洛溪喜邻里",
    "万达影城广州洛溪喜邻里店",
    "广州洛溪喜邻里万达影城",
    "万达影城广州洛溪喜邻里",
  ]),
  c("guangzhou-f994205f", "万达影城海珠万达广场店", "广州", "中国", ["CINITY"], "chain", [
    "万达影城海珠",
    "万达影城广州海珠店",
    "广州海珠万达影城",
    "万达影城广州海珠",
    "万达影城海珠万达广场",
  ]),
  c("guangzhou-0f58f828", "万达影城海珠广百新一城店", "广州", "中国", [], "chain", [
    "万达影城海珠广百新一",
    "万达影城广州海珠广百新一店",
    "广州海珠广百新一万达影城",
    "万达影城广州海珠广百新一",
    "万达影城海珠广百新一城",
  ]),
  c("guangzhou-4a7d3c55", "万达影城番禺万民城店", "广州", "中国", [], "chain", [
    "万达影城番禺万民",
    "万达影城广州番禺万民店",
    "广州番禺万民万达影城",
    "万达影城广州番禺万民",
    "万达影城番禺万民城",
  ]),
  c("guangzhou-d5bc74f8", "万达影城番禺万达广场店", "广州", "中国", [], "chain", [
    "万达影城番禺",
    "万达影城广州番禺店",
    "广州番禺万达影城",
    "万达影城广州番禺",
    "万达影城番禺万达广场",
  ]),
  c("guangzhou-131a147d", "中华广场电影城店", "广州", "中国", ["CINITY"], "independent", [
    "中华广场电影城CINITY店",
    "越秀中华广场电影城店",
  ]),
  c("guangzhou-6ff8dc92", "保利国际影城中环店", "广州", "中国", [], "chain", [
    "保利国际影城越秀中环店",
    "越秀保利国际影城中环店",
    "保利国际影城中环",
    "保利国际影城广州中环店",
    "广州中环保利国际影城",
    "保利国际影城广州中环",
  ]),
  c("guangzhou-3441c4e7", "华影青宫电影城店", "广州", "中国", ["CINITY"], "independent", ["华影青宫电影城CINITY店"]),
  c("guangzhou-507924a1", "博纳UA东方宝泰店", "广州", "中国", [], "chain", [
    "博纳UA东方宝泰",
    "博纳UA广州东方宝泰店",
    "广州东方宝泰博纳UA",
    "博纳UA广州东方宝泰",
  ]),
  c("guangzhou-6970e422", "博纳UA花城汇店", "广州", "中国", ["IMAX"], "chain", [
    "博纳UA花城汇IMAX店",
    "博纳UA花城汇",
  ]),
  c("guangzhou-268b45a5", "天河电影城", "广州", "中国", [], "independent", [
    "天河电影城天娱广场",
    "天娱广场天河电影城",
  ]),
  c("guangzhou-ed2c1a2f", "天河领展广场店", "广州", "中国", ["CINITY"], "chain", [
    "天河领展广场CINITY店",
    "天河领展广场店影城",
  ]),
  c("guangzhou-33387206", "太古仓电影库arthouse", "广州", "中国", [], "independent", [
    "海珠太古仓电影库arthouse",
    "太古仓电影库arthouse影城",
  ]),
  c("guangzhou-c37c3a9f", "寰时影城白云时光汇店", "广州", "中国", ["CINITY"], "chain", [
    "寰时影城白云时光汇CINITY店",
    "寰时影城白云时光",
    "寰时影城广州白云时光店",
    "广州白云时光寰时影城",
    "寰时影城广州白云时光",
    "寰时影城白云时光汇",
  ]),
  c("guangzhou-8eae3b3a", "寰映影城天河环贸店", "广州", "中国", ["IMAX激光"], "chain", [
    "寰映影城天河环贸IMAX激光店",
    "寰映影城天河环贸",
    "寰映影城广州天河环贸店",
    "广州天河环贸寰映影城",
    "寰映影城广州天河环贸",
  ]),
  c("guangzhou-8b0dd223", "市一宫影院", "广州", "中国", [], "independent", ["市一宫"]),
  c("guangzhou-a25eccd9", "平安大戏院", "广州", "中国", [], "independent", ["平安大"]),
  c("guangzhou-d72e325b", "广东工人电影院", "广州", "中国", [], "independent", ["广东工人"]),
  c("guangzhou-280afd2f", "广州电影院", "广州", "中国", [], "independent", []),
  c("guangzhou-6da2cf39", "横店电影城庆丰店", "广州", "中国", [], "chain", ["横店庆丰", "庆丰影城", "横店电影城庆丰"]),
  c("guangzhou-f03af9c0", "横店电影城健康港店", "广州", "中国", ["IMAX"], "chain", [
    "横店电影城健康港IMAX店",
    "横店电影城荔湾健康港店",
    "荔湾横店电影城健康港店",
    "横店电影城健康",
    "横店电影城广州健康店",
    "广州健康横店电影城",
    "横店电影城广州健康",
    "横店电影城健康港",
  ]),
  c("guangzhou-fb64a082", "永汉电影院北京路总店", "广州", "中国", [], "independent", [
    "永汉电影院路总",
    "永汉电影院广州路总店",
    "广州路总永汉电影院",
    "永汉电影院广州路总",
    "永汉电影院北京路总",
  ]),
  c("guangzhou-04fafdb3", "永汉电影院荔胜广百广场店", "广州", "中国", ["IMAX"], "chain", [
    "永汉电影院荔胜广百广场IMAX店",
    "永汉电影院荔胜广百",
    "永汉电影院广州荔胜广百店",
    "广州荔胜广百永汉电影院",
    "永汉电影院广州荔胜广百",
    "永汉电影院荔胜广百广场",
  ]),
  c("guangzhou-908872bc", "永汉电影院金沙汇店", "广州", "中国", [], "independent", [
    "永汉电影院金沙",
    "永汉电影院广州金沙店",
    "广州金沙永汉电影院",
    "永汉电影院广州金沙",
    "永汉电影院金沙汇",
  ]),
  c("guangzhou-881127c4", "珠影星寰国际影城店", "广州", "中国", ["CINITY"], "chain", [
    "珠影星寰国际影城CINITY店",
    "珠影星寰国际影城",
  ]),
  c("guangzhou-decfaed0", "珠影飞扬影城番禺天河城店", "广州", "中国", ["CINITY"], "chain", [
    "珠影飞扬CINITY番禺天河城店",
    "珠影飞扬番禺天河",
    "珠影飞扬影城广州番禺天河店",
    "广州番禺天河珠影飞扬",
    "珠影飞扬广州番禺天河",
    "珠影飞扬影城番禺天河城",
  ]),
  c("guangzhou-01af6634", "百老汇影城凯德店", "广州", "中国", [], "chain", [
    "百老汇影城白云云尚凯德店",
    "白云云尚百老汇影城凯德店",
    "百老汇影城凯德",
    "百老汇影城广州凯德店",
    "广州凯德百老汇影城",
    "百老汇影城广州凯德",
  ]),
  c("guangzhou-d680feb6", "空中电影城", "广州", "中国", [], "chain", [
    "广州塔空中电影城",
    "空中电",
  ]),
  c("guangzhou-5c83f3ad", "中影国际影城金沙洲店", "广州", "中国", ["中国巨幕"], "chain", [
    "中影国际金沙洲",
    "金沙洲中国巨幕店",
    "金沙洲店影城",
  ]),
  c("guangzhou-f9c27889", "寰映影城金茂广场店", "广州", "中国", ["IMAX激光"], "chain", [
    "寰映金茂广场",
    "金茂广场IMAX激光店",
    "金茂广场店影城",
  ]),
  c("guangzhou-4fc53aab", "金逸影城光美三溪店", "广州", "中国", ["IMAX"], "chain", [
    "金逸影城光美三溪IMAX店",
    "金逸影城光美三溪",
    "金逸影城广州光美三溪店",
    "广州光美三溪金逸影城",
    "金逸影城广州光美三溪",
  ]),
  c("guangzhou-9a48f0b6", "金逸影城光美大石店", "广州", "中国", ["IMAX"], "chain", [
    "金逸影城光美大石IMAX店",
    "金逸影城光美大石",
    "金逸影城广州光美大石店",
    "广州光美大石金逸影城",
    "金逸影城广州光美大石",
  ]),
  c("guangzhou-2b74fcd3", "金逸影城光美番禺沙湾店", "广州", "中国", ["IMAX"], "chain", [
    "金逸影城光美番禺沙湾IMAX店",
    "金逸影城光美番禺沙",
    "金逸影城广州光美番禺沙店",
    "广州光美番禺沙金逸影城",
    "金逸影城广州光美番禺沙",
    "金逸影城光美番禺沙湾",
  ]),
  c("guangzhou-e28e114f", "金逸影城六元素店", "广州", "中国", [], "chain", [
    "金逸影城六元素",
    "金逸影城广州六元素店",
    "广州六元素金逸影城",
    "金逸影城广州六元素",
  ]),
  c("guangzhou-860a317b", "金逸影城双番禺桥南汇店", "广州", "中国", [], "chain", [
    "金逸影城双巨幕番禺桥南汇店",
    "金逸影城双番禺桥南",
    "金逸影城广州双番禺桥南店",
    "广州双番禺桥南金逸影城",
    "金逸影城广州双番禺桥南",
    "金逸影城双番禺桥南汇",
  ]),
  c("guangzhou-f0909515", "金逸影城太阳城店", "广州", "中国", ["IMAX"], "chain", [
    "金逸影城太阳城IMAX店",
    "金逸影城白云太阳城店",
    "白云金逸影城太阳城店",
    "金逸影城太阳",
    "金逸影城广州太阳店",
    "广州太阳金逸影城",
    "金逸影城广州太阳",
    "金逸影城太阳城",
  ]),
  c("guangzhou-a615ce48", "金逸影城海珠新都荟店", "广州", "中国", ["CINITY"], "chain", [
    "金逸影城海珠新都荟CINITY店",
    "金逸影城海珠新都荟",
    "金逸影城广州海珠新都荟店",
    "广州海珠新都荟金逸影城",
    "金逸影城广州海珠新都荟",
  ]),
  c("guangzhou-44c0dc87", "金逸影城百信东区店", "广州", "中国", [], "chain", [
    "金逸影城百信东区",
    "金逸影城广州百信东区店",
    "广州百信东区金逸影城",
    "金逸影城广州百信东区",
  ]),
  c("guangzhou-bbcf5110", "金逸影城维家思店", "广州", "中国", [], "chain", [
    "金逸影城维家思",
    "金逸影城广州维家思店",
    "广州维家思金逸影城",
    "金逸影城广州维家思",
  ]),
  c("guangzhou-0a863129", "金逸影城西区店", "广州", "中国", ["IMAX"], "chain", [
    "金逸影城西区IMAX店",
    "金逸影城西区",
    "金逸影城广州西区店",
    "广州西区金逸影城",
    "金逸影城广州西区",
  ]),
  c("guangzhou-d5da48cb", "金逸影城魅影店", "广州", "中国", [], "chain", [
    "金逸影城嘉裕中心魅影店",
    "嘉裕中心金逸影城魅影店",
    "金逸影城魅影",
    "金逸影城广州魅影店",
    "广州魅影金逸影城",
    "金逸影城广州魅影",
  ]),
  c("guangzhou-b187dd0e", "横店电影城长兴店", "广州", "中国", [], "chain", ["横店长兴", "长兴影城", "横店电影城长兴"]),
  c("guangzhou-d68d077f", "飞扬影城乐峰店", "广州", "中国", ["IMAX激光"], "chain", [
    "飞扬影城乐峰IMAX激光店",
    "飞扬影城海珠乐峰店",
    "海珠飞扬影城乐峰店",
    "飞扬影城乐峰",
    "飞扬影城广州乐峰店",
    "广州乐峰飞扬影城",
    "飞扬影城广州乐峰",
  ]),
  c("guangzhou-75de3d08", "飞扬影城天河城店", "广州", "中国", [], "chain", [
    "飞扬影城天河",
    "飞扬影城广州天河店",
    "广州天河飞扬影城",
    "飞扬影城广州天河",
    "飞扬影城天河城",
  ]),
  /* 广东省 · 惠州 */
  c("huizhou-f612d89c", "万达影城大亚湾店", "惠州", "中国", [], "chain", [
    "万达影城大亚",
    "万达影城惠州大亚店",
    "惠州大亚万达影城",
    "万达影城惠州大亚",
    "万达影城大亚湾",
  ]),
  c("huizhou-d69227d9", "万达影城新天地广场店", "惠州", "中国", [], "chain", [
    "万达影城新天地",
    "万达影城惠州新天地店",
    "惠州新天地万达影城",
    "万达影城惠州新天地",
    "万达影城新天地广场",
  ]),
  c("huizhou-54691d07", "万达影城隆生金山湖中心店", "惠州", "中国", [], "chain", [
    "万达影城隆生金山湖",
    "万达影城惠州隆生金山湖店",
    "惠州隆生金山湖万达影城",
    "万达影城惠州隆生金山湖",
    "万达影城隆生金山湖中心",
  ]),
  c("huizhou-f38dcd43", "佳兆业国际影城", "惠州", "中国", [], "chain", []),
  c("huizhou-9bad2d20", "华谊兄弟影院", "惠州", "中国", [], "chain", []),
  c("huizhou-d71ba310", "完美世界影城惠东店", "惠州", "中国", [], "chain", [
    "完美世界影城惠东",
    "完美世界影城惠州惠东店",
    "惠州惠东完美世界影城",
    "完美世界影城惠州惠东",
  ]),
  c("huizhou-791b6153", "橙天嘉禾影城华贸店", "惠州", "中国", [], "chain", [
    "橙天嘉禾影城华贸",
    "橙天嘉禾影城惠州华贸店",
    "惠州华贸橙天嘉禾影城",
    "橙天嘉禾影城惠州华贸",
  ]),
  c("huizhou-c3546c70", "金逸影城华时尚TPark店", "惠州", "中国", [], "chain", [
    "金逸影城华时尚巨幕TPark店",
    "金逸影城华时尚tpark",
    "金逸影城惠州华时尚tpark店",
    "惠州华时尚tpark金逸影城",
    "金逸影城惠州华时尚tpark",
  ]),
  /* 广东省 · 揭阳 */
  c("jieyang-e2064320", "万达影城揭阳广场店", "揭阳", "中国", [], "chain", ["万达影城揭阳广场"]),
  /* 广东省 · 梅州 */
  c("meizhou-15e6b123", "万达影城广场店", "梅州", "中国", [], "chain", ["万达影城广场"]),
  /* 广东省 · 汕头 */
  c("shantou-1fdb2cfa", "万达影城金平万达广场店", "汕头", "中国", [], "chain", [
    "万达影城金平",
    "万达影城汕头金平店",
    "汕头金平万达影城",
    "万达影城汕头金平",
    "万达影城金平万达广场",
  ]),
  /* 广东省 · 江门 */
  c("jiangmen-c856e486", "万达影城江门广场店", "江门", "中国", [], "chain", ["万达影城江门广场"]),
  /* 广东省 · 河源 */
  c("heyuan-aa496f78", "万达影城河源广场店", "河源", "中国", [], "chain", ["万达影城河源广场"]),
  /* 广东省 · 深圳 */
  c("shenzhen-04f05ea8", "ART HOUSE影城K11店", "深圳", "中国", ["LED"], "chain", [
    "南山太子湾",
    "ART HOUSE LED影城K11店",
    "ART HOUSE影城k11",
    "ART HOUSE深圳影城k11店",
    "深圳影城k11ART HOUSE",
    "ART HOUSE深圳影城k11",
  ]),
  c("shenzhen-87d03f51", "ART HOUSE沙井京基店", "深圳", "中国", ["LED"], "chain", [
    "ART HOUSE沙井京基LED店",
    "ART HOUSE沙井京基",
    "ART HOUSE深圳沙井京基店",
    "深圳沙井京基ART HOUSE",
    "ART HOUSE深圳沙井京基",
  ]),
  c("shenzhen-123b8fa2", "CINESKY新天影院前海壹方汇店", "深圳", "中国", [], "chain", [
    "CINESKY新天影院前海壹方",
    "CINESKY新天影院深圳前海壹方店",
    "深圳前海壹方CINESKY新天影院",
    "CINESKY新天影院深圳前海壹方",
    "CINESKY新天影院前海壹方汇",
  ]),
  c("shenzhen-77fe43ea", "CINESKY新天影院龙华壹方天地双店", "深圳", "中国", ["IMAX"], "chain", [
    "CINESKY新天影院龙华壹方天地双IMAX店",
    "CINESKY新天影院龙华壹方天地双",
    "CINESKY新天影院深圳龙华壹方天地双店",
    "深圳龙华壹方天地双CINESKY新天影院",
    "CINESKY新天影院深圳龙华壹方天地双",
  ]),
  c("shenzhen-10af8dae", "CINESKY新天影院龙岗万科广场店", "深圳", "中国", ["IMAX"], "chain", [
    "CINESKY新天影院龙岗万科广场IMAX店",
    "CINESKY新天影院龙岗万科",
    "CINESKY新天影院深圳龙岗万科店",
    "深圳龙岗万科CINESKY新天影院",
    "CINESKY新天影院深圳龙岗万科",
    "CINESKY新天影院龙岗万科广场",
  ]),
  c("shenzhen-8a8588a0", "IPIC电影中心欢乐港湾店", "深圳", "中国", [], "chain", [
    "IPIC电影中心欢乐",
    "IPIC电影中心深圳欢乐店",
    "深圳欢乐IPIC电影中心",
    "IPIC电影中心深圳欢乐",
    "IPIC电影中心欢乐港湾",
  ]),
  c("shenzhen-bb0374c7", "OSGH→金逸卓悦汇", "深圳", "中国", [], "chain", ["OSGH→金逸卓悦汇影城"]),
  c("shenzhen-d69da5a6", "UA KK Mall→博纳UA", "深圳", "中国", [], "chain", ["UA KK Mall→博纳UA影城"]),
  c("shenzhen-ac71f9a7", "万象影城前海电影中心店", "深圳", "中国", [], "chain", [
    "万象影城前海电影",
    "万象影城深圳前海电影店",
    "深圳前海电影万象影城",
    "万象影城深圳前海电影",
    "万象影城前海电影中心",
  ]),
  c("shenzhen-4be87a63", "万象影城坪山文化聚落店", "深圳", "中国", [], "chain", [
    "万象影城坪山文化聚落",
    "万象影城深圳坪山文化聚落店",
    "深圳坪山文化聚落万象影城",
    "万象影城深圳坪山文化聚落",
  ]),
  c("shenzhen-e5b8e6ae", "万象影城城店", "深圳", "中国", [], "chain", [
    "万象影城罗湖城店",
    "罗湖万象影城城店",
    "万象影城城",
  ]),
  c("shenzhen-2b2c0951", "万象影城布吉万象汇店", "深圳", "中国", ["IMAX"], "chain", [
    "万象影城布吉万象汇IMAX店",
    "万象影城布吉万象",
    "万象影城深圳布吉万象店",
    "深圳布吉万象万象影城",
    "万象影城深圳布吉万象",
    "万象影城布吉万象汇",
  ]),
  c("shenzhen-ec899ff0", "万象影城龙岗天安数码城店", "深圳", "中国", ["IMAX激光"], "chain", [
    "万象影城龙岗天安数码城IMAX激光店",
    "万象影城龙岗天安数码",
    "万象影城深圳龙岗天安数码店",
    "深圳龙岗天安数码万象影城",
    "万象影城深圳龙岗天安数码",
    "万象影城龙岗天安数码城",
  ]),
  c("shenzhen-1038a190", "万达影城东门店", "深圳", "中国", [], "chain", [
    "万达影城罗湖东门店",
    "罗湖万达影城东门店",
    "万达影城东门",
    "万达影城深圳东门店",
    "深圳东门万达影城",
    "万达影城深圳东门",
  ]),
  c("shenzhen-52f9eca8", "万达影城光明万达广场店", "深圳", "中国", ["IMAX激光"], "chain", [
    "万达影城光明万达广场IMAX激光店",
    "万达影城光明",
    "万达影城深圳光明店",
    "深圳光明万达影城",
    "万达影城深圳光明",
    "万达影城光明万达广场",
  ]),
  c("shenzhen-dda6377c", "万达影城宝安勤诚达店", "深圳", "中国", ["IMAX"], "chain", [
    "万达影城宝安勤诚达IMAX店",
    "万达影城宝安勤诚达",
    "万达影城深圳宝安勤诚达店",
    "深圳宝安勤诚达万达影城",
    "万达影城深圳宝安勤诚达",
  ]),
  c("shenzhen-d363a0fe", "万达影城海雅广场店", "深圳", "中国", ["IMAX"], "chain", [
    "万达影城海雅广场IMAX店",
    "万达影城宝安海雅广场店",
    "宝安万达影城海雅广场店",
    "万达影城海雅",
    "万达影城深圳海雅店",
    "深圳海雅万达影城",
    "万达影城深圳海雅",
    "万达影城海雅广场",
  ]),
  c("shenzhen-16d7e2be", "万达影城盐田壹海城店", "深圳", "中国", ["IMAX"], "chain", [
    "万达影城盐田壹海城IMAX店",
    "万达影城盐田壹海",
    "万达影城深圳盐田壹海店",
    "深圳盐田壹海万达影城",
    "万达影城深圳盐田壹海",
    "万达影城盐田壹海城",
  ]),
  c("shenzhen-9ed72a34", "万达影城龙华汇海广场店", "深圳", "中国", ["CINITY"], "chain", [
    "万达影城龙华汇海",
    "万达影城深圳龙华汇海店",
    "深圳龙华汇海万达影城",
    "万达影城深圳龙华汇海",
    "万达影城龙华汇海广场",
  ]),
  c("shenzhen-0243b7c9", "万达影城龙岗万达广场店", "深圳", "中国", ["IMAX激光"], "chain", [
    "万达影城龙岗万达广场IMAX激光店",
    "万达影城平湖龙岗万达广场店",
    "平湖万达影城龙岗万达广场店",
    "万达影城龙岗",
    "万达影城深圳龙岗店",
    "深圳龙岗万达影城",
    "万达影城深圳龙岗",
    "万达影城龙岗万达广场",
  ]),
  c("shenzhen-27ee3005", "中影国际影城六约深铁店", "深圳", "中国", [], "chain", [
    "中影国际影城六约深铁",
    "中影国际影城深圳六约深铁店",
    "深圳六约深铁中影国际影城",
    "中影国际影城深圳六约深铁",
  ]),
  c("shenzhen-8f46f342", "中影国际影城印力中心店", "深圳", "中国", ["CINITY"], "chain", [
    "中影国际影城印力中心CINITY店",
    "中影国际影城福田印力中心店",
    "福田中影国际影城印力中心店",
    "中影国际影城印力",
    "中影国际影城深圳印力店",
    "深圳印力中影国际影城",
    "中影国际影城深圳印力",
    "中影国际影城印力中心",
  ]),
  c("shenzhen-f3b63505", "中影国际影城坪山嘉邻中心店", "深圳", "中国", [], "chain", [
    "中影国际影城坪山嘉邻",
    "中影国际影城深圳坪山嘉邻店",
    "深圳坪山嘉邻中影国际影城",
    "中影国际影城深圳坪山嘉邻",
    "中影国际影城坪山嘉邻中心",
  ]),
  c("shenzhen-eed3c917", "中影国际影城观澜湖新城店", "深圳", "中国", [], "chain", [
    "中影国际影城观澜湖新",
    "中影国际影城深圳观澜湖新店",
    "深圳观澜湖新中影国际影城",
    "中影国际影城深圳观澜湖新",
    "中影国际影城观澜湖新城",
  ]),
  c("shenzhen-c612ec48", "中影国际影城龙华店", "深圳", "中国", [], "chain", [
    "中影国际影城龙华",
    "中影国际影城深圳龙华店",
    "深圳龙华中影国际影城",
    "中影国际影城深圳龙华",
  ]),
  c("shenzhen-3412699c", "保利万和世贸中心店", "深圳", "中国", [], "chain", [
    "保利万和世贸",
    "保利万和深圳世贸店",
    "深圳世贸保利万和",
    "保利万和深圳世贸",
    "保利万和世贸中心",
  ]),
  c("shenzhen-839d6859", "保利万和中洲店", "深圳", "中国", [], "chain", [
    "保利万和中洲",
    "保利万和深圳中洲店",
    "深圳中洲保利万和",
    "保利万和深圳中洲",
  ]),
  c("shenzhen-48ea966f", "保利万和坂田店", "深圳", "中国", [], "chain", [
    "保利万和坂田",
    "保利万和深圳坂田店",
    "深圳坂田保利万和",
    "保利万和深圳坂田",
  ]),
  c("shenzhen-40c98d1f", "保利万和深圳之眼店", "深圳", "中国", [], "chain", [
    "保利万和之眼",
    "深圳之眼保利万和",
    "保利万和深圳之眼",
  ]),
  c("shenzhen-bf1cbcf5", "保利万和龙岗又一町店", "深圳", "中国", [], "chain", [
    "保利万和龙岗又一町",
    "保利万和深圳龙岗又一町店",
    "深圳龙岗又一町保利万和",
    "保利万和深圳龙岗又一町",
  ]),
  c("shenzhen-9bd9a2e4", "保利国际影城保利文化广场店", "深圳", "中国", [], "chain", [
    "保利国际影城南山保利文化广场店",
    "南山保利国际影城保利文化广场店",
    "保利国际影城保利文化",
    "保利国际影城深圳保利文化店",
    "深圳保利文化保利国际影城",
    "保利国际影城深圳保利文化",
    "保利国际影城保利文化广场",
  ]),
  c("shenzhen-49ef29a0", "华夏星光影城南山书城店", "深圳", "中国", [], "chain", [
    "华夏星光南山书",
    "华夏星光影城深圳南山书店",
    "深圳南山书华夏星光",
    "华夏星光深圳南山书",
    "华夏星光影城南山书城",
  ]),
  c("shenzhen-36019f0c", "华夏星光影城龙华书城店", "深圳", "中国", [], "chain", [
    "华夏星光龙华书",
    "华夏星光影城深圳龙华书店",
    "深圳龙华书华夏星光",
    "华夏星光深圳龙华书",
    "华夏星光影城龙华书城",
  ]),
  c("shenzhen-67ffc83b", "华夏星光影城龙岗红立方店", "深圳", "中国", [], "chain", [
    "华夏星光龙岗红立方",
    "华夏星光影城深圳龙岗红立方店",
    "深圳龙岗红立方华夏星光",
    "华夏星光深圳龙岗红立方",
    "华夏星光影城龙岗红立方",
  ]),
  c("shenzhen-9585569f", "华谊兄弟影城宝能店", "深圳", "中国", ["4DX"], "chain", [
    "华谊兄弟影城宝能4DX店",
    "华谊兄弟影城南山宝能店",
    "南山华谊兄弟影城宝能店",
    "华谊兄弟宝能",
    "华谊兄弟影城深圳宝能店",
    "深圳宝能华谊兄弟",
    "华谊兄弟深圳宝能",
    "华谊兄弟影城宝能",
  ]),
  c("shenzhen-5efa022a", "博纳影城UA KK Mall店", "深圳", "中国", [], "chain", [
    "博纳影城罗湖UA KK Mall店",
    "罗湖博纳影城UA KK Mall店",
    "博纳影城uakkmall",
    "博纳影城深圳uakkmall店",
    "深圳uakkmall博纳影城",
    "博纳影城深圳uakkmall",
  ]),
  c("shenzhen-b1be6a02", "博纳影城华强店", "深圳", "中国", [], "chain", [
    "博纳影城福田华强店",
    "福田博纳影城华强店",
    "博纳影城华强",
    "博纳影城深圳华强店",
    "深圳华强博纳影城",
    "博纳影城深圳华强",
  ]),
  c("shenzhen-cd80744e", "博纳影城皇庭店", "深圳", "中国", [], "chain", [
    "博纳影城福田皇庭店",
    "福田博纳影城皇庭店",
    "博纳影城皇庭",
    "博纳影城深圳皇庭店",
    "深圳皇庭博纳影城",
    "博纳影城深圳皇庭",
  ]),
  c("shenzhen-c6926cfd", "博纳影城领航店", "深圳", "中国", [], "chain", [
    "博纳影城宝安领航店",
    "宝安博纳影城领航店",
    "博纳影城领航",
    "博纳影城深圳领航店",
    "深圳领航博纳影城",
    "博纳影城深圳领航",
  ]),
  c("shenzhen-dedce76e", "博纳影城龙华店", "深圳", "中国", [], "chain", [
    "博纳影城龙华",
    "博纳影城深圳龙华店",
    "深圳龙华博纳影城",
    "博纳影城深圳龙华",
  ]),
  c("shenzhen-1f63d646", "博纳影城龙岗大运店", "深圳", "中国", [], "chain", [
    "博纳影城龙岗大运",
    "博纳影城深圳龙岗大运店",
    "深圳龙岗大运博纳影城",
    "博纳影城深圳龙岗大运",
  ]),
  c("shenzhen-b4165ba8", "卢米埃影城汇港店", "深圳", "中国", ["IMAX"], "chain", [
    "卢米埃影城汇港IMAX店",
    "卢米埃影城南山蛇口汇港店",
    "南山蛇口卢米埃影城汇港店",
    "卢米埃影城汇港",
  ]),
  c("shenzhen-2787387b", "寰映影城光明星河COCO City店", "深圳", "中国", [], "chain", [
    "寰映影城光明星河cococity",
    "寰映影城深圳光明星河cococity店",
    "深圳光明星河cococity寰映影城",
    "寰映影城深圳光明星河cococity",
  ]),
  c("shenzhen-c366c5d6", "寰映影城坂田万科广场店", "深圳", "中国", ["IMAX激光"], "chain", [
    "寰映影城坂田万科广场激光IMAX店",
    "寰映影城坂田万科",
    "寰映影城深圳坂田万科店",
    "深圳坂田万科寰映影城",
    "寰映影城深圳坂田万科",
    "寰映影城坂田万科广场",
  ]),
  c("shenzhen-cca8379e", "寰映影城宝安大悦城店", "深圳", "中国", ["IMAX激光"], "chain", [
    "寰映影城宝安大悦城激光IMAX店",
    "寰映影城宝安大悦",
    "寰映影城深圳宝安大悦店",
    "深圳宝安大悦寰映影城",
    "寰映影城深圳宝安大悦",
    "寰映影城宝安大悦城",
  ]),
  c("shenzhen-5eba5d6b", "寰映影城宝安怀德万象汇店", "深圳", "中国", ["IMAX激光"], "chain", [
    "寰映影城宝安怀德万象汇激光IMAX店",
    "寰映影城宝安怀德万象",
    "寰映影城深圳宝安怀德万象店",
    "深圳宝安怀德万象寰映影城",
    "寰映影城深圳宝安怀德万象",
    "寰映影城宝安怀德万象汇",
  ]),
  c("shenzhen-cad38940", "寰映影城福田中洲湾店", "深圳", "中国", ["IMAX激光"], "chain", [
    "寰映影城福田中洲湾激光IMAX店",
    "寰映影城福田中洲",
    "寰映影城深圳福田中洲店",
    "深圳福田中洲寰映影城",
    "寰映影城深圳福田中洲",
    "寰映影城福田中洲湾",
  ]),
  c("shenzhen-609d6265", "寰映影城福田中航城君尚店", "深圳", "中国", ["IMAX"], "chain", [
    "寰映影城福田中航城君尚IMAX店",
    "寰映影城福田中航城君尚",
    "寰映影城深圳福田中航城君尚店",
    "深圳福田中航城君尚寰映影城",
    "寰映影城深圳福田中航城君尚",
  ]),
  c("shenzhen-2725d985", "海岸影城", "深圳", "中国", [], "chain", ["南山海岸城"]),
  c("shenzhen-bea33e30", "深圳戏院", "深圳", "中国", [], "chain", [
    "罗湖东门深圳戏院",
    "深圳",
  ]),
  c("shenzhen-ad84d8ad", "深圳科学技术馆特效影院", "深圳", "中国", [], "chain", [
    "光明深圳科学技术馆特效影院",
    "深圳科学技术馆特效",
  ]),
  c("shenzhen-a33ef966", "百丽宫影城来福士店", "深圳", "中国", ["LUXE"], "chain", [
    "百丽宫影城南山来福士店",
    "南山百丽宫影城来福士店",
    "百丽宫影城来福士",
    "百丽宫影城深圳来福士店",
    "深圳来福士百丽宫影城",
    "百丽宫影城深圳来福士",
  ]),
  c("shenzhen-c7c315e4", "英皇电影城东海缤纷店", "深圳", "中国", [], "chain", [
    "英皇电影城福田东海缤纷店",
    "福田英皇电影城东海缤纷店",
    "英皇电影城缤纷",
    "英皇电影城深圳缤纷店",
    "深圳缤纷英皇电影城",
    "英皇电影城深圳缤纷",
    "英皇电影城东海缤纷",
  ]),
  c("shenzhen-6384659f", "金逸影城光明大仟里店", "深圳", "中国", ["IMAX"], "chain", [
    "金逸影城光明大仟里IMAX店",
    "金逸影城光明大仟里",
    "金逸影城深圳光明大仟里店",
    "深圳光明大仟里金逸影城",
    "金逸影城深圳光明大仟里",
  ]),
  c("shenzhen-05fa2eca", "金逸影城卓悦汇店", "深圳", "中国", ["IMAX"], "chain", [
    "金逸影城卓悦汇IMAX店",
    "金逸影城福田卓悦汇店",
    "福田金逸影城卓悦汇店",
    "金逸影城卓悦",
    "金逸影城深圳卓悦店",
    "深圳卓悦金逸影城",
    "金逸影城深圳卓悦",
    "金逸影城卓悦汇",
  ]),
  c("shenzhen-db6b1f61", "金逸影城嘉里中心店", "深圳", "中国", [], "chain", [
    "金逸影城南山前海嘉里中心店",
    "南山前海金逸影城嘉里中心店",
    "金逸影城嘉里",
    "金逸影城深圳嘉里店",
    "深圳嘉里金逸影城",
    "金逸影城深圳嘉里",
    "金逸影城嘉里中心",
  ]),
  c("shenzhen-3104bf7f", "金逸影城超级坂田乐荟中心店", "深圳", "中国", [], "chain", [
    "金逸影城超级巨幕坂田乐荟中心店",
    "金逸影城超级坂田乐荟",
    "金逸影城深圳超级坂田乐荟店",
    "深圳超级坂田乐荟金逸影城",
    "金逸影城深圳超级坂田乐荟",
    "金逸影城超级坂田乐荟中心",
  ]),
  c("shenzhen-fb7f6892", "金逸影城领展中心城店", "深圳", "中国", [], "chain", [
    "金逸影城福田领展中心城店",
    "福田金逸影城领展中心城店",
    "金逸影城领展",
    "金逸影城深圳领展店",
    "深圳领展金逸影城",
    "金逸影城深圳领展",
    "金逸影城领展中心城",
  ]),
  /* 广东省 · 清远 */
  c("qingyuan-8ed0959c", "万达影城广场店", "清远", "中国", [], "chain", ["万达影城广场"]),
  /* 广东省 · 湛江 */
  c("zhanjiang-a9495e52", "万达影城华都汇广场店", "湛江", "中国", [], "chain", ["万达影城华都汇广场"]),
  c("zhanjiang-9dd9f182", "金逸影城鹰展店", "湛江", "中国", ["IMAX"], "chain", [
    "金逸影城鹰展IMAX店",
    "金逸影城鹰展",
    "金逸影城湛江鹰展店",
    "湛江鹰展金逸影城",
    "金逸影城湛江鹰展",
  ]),
  /* 广东省 · 珠海 */
  c("zhuhai-c2e74464", "UME影城店", "珠海", "中国", ["CINITY", "LED"], "chain", [
    "UME影城 CINITY LED店",
    "UME影城",
  ]),
  c("zhuhai-d4c527ba", "中影国际影城横琴庞都广场店", "珠海", "中国", [], "chain", [
    "中影国际影城横琴庞",
    "中影国际影城珠海横琴庞店",
    "珠海横琴庞中影国际影城",
    "中影国际影城珠海横琴庞",
    "中影国际影城横琴庞都广场",
  ]),
  c("zhuhai-a9a13563", "幸福蓝海国际影城金湾华发商都店", "珠海", "中国", ["IMAX激光"], "chain", [
    "幸福蓝海国际影城金湾华发商都IMAX Laser XT店",
    "幸福蓝海国际影城金湾华发商",
    "幸福蓝海国际影城珠海金湾华发商店",
    "珠海金湾华发商幸福蓝海国际影城",
    "幸福蓝海国际影城珠海金湾华发商",
    "幸福蓝海国际影城金湾华发商都",
  ]),
  /* 广东省 · 肇庆 */
  c("zhaoqing-2603c6eb", "保利国际影城益华广场店", "肇庆", "中国", [], "chain", [
    "保利国际影城国际益华广场店",
    "保利国际影城益华",
    "保利国际影城肇庆益华店",
    "肇庆益华保利国际影城",
    "保利国际影城肇庆益华",
    "保利国际影城益华广场",
  ]),
  /* 广东省 · 茂名 */
  c("maoming-3af70a31", "茂名电白万达广场店", "茂名", "中国", [], "chain", ["茂名电白万达广场店影城"]),
  /* 广西 · 北海 */
  c("beihai-053897a7", "万达影城广场店", "北海", "中国", [], "chain", ["万达影城广场"]),
  /* 广西 · 南宁 */
  c("nanning-06b8ccf1", "万达影城爱琴海城市广场枫林路店", "南宁", "中国", [], "chain", [
    "万达影城爱琴海城市广场枫林",
    "万达影城南宁爱琴海城市广场枫林店",
    "南宁爱琴海城市广场枫林万达影城",
    "万达影城南宁爱琴海城市广场枫林",
    "万达影城爱琴海城市广场枫林路",
  ]),
  c("nanning-80c860df", "上影国际影城高坡岭路店", "南宁", "中国", [], "chain", [
    "上影国际影城高坡岭",
    "上影国际影城南宁高坡岭店",
    "南宁高坡岭上影国际影城",
    "上影国际影城南宁高坡岭",
    "上影国际影城高坡岭路",
  ]),
  c("nanning-ad3d7604", "中影国际影城水晶城店", "南宁", "中国", [], "chain", [
    "中影国际影城水晶",
    "中影国际影城南宁水晶店",
    "南宁水晶中影国际影城",
    "中影国际影城南宁水晶",
    "中影国际影城水晶城",
  ]),
  c("nanning-311d74a9", "中影国际影城航洋店", "南宁", "中国", [], "chain", [
    "会展航洋城",
    "中影国际影城航洋",
    "中影国际影城南宁航洋店",
    "南宁航洋中影国际影城",
    "中影国际影城南宁航洋",
  ]),
  c("nanning-96a35f7a", "中影泰得影城龙光世纪店", "南宁", "中国", [], "chain", [
    "中影泰得龙光世纪",
    "中影泰得影城南宁龙光世纪店",
    "南宁龙光世纪中影泰得",
    "中影泰得南宁龙光世纪",
    "中影泰得影城龙光世纪",
  ]),
  c("nanning-153f63a4", "中影环球影城仙葫东方广场店", "南宁", "中国", [], "chain", [
    "中影环球仙葫东方",
    "中影环球影城南宁仙葫东方店",
    "南宁仙葫东方中影环球",
    "中影环球南宁仙葫东方",
    "中影环球影城仙葫东方广场",
  ]),
  c("nanning-1c0ba331", "广影国际影城仙葫店", "南宁", "中国", ["激光巨幕"], "chain", [
    "广影国际影城仙葫4K激光巨幕店",
    "广影国际仙葫",
    "广影国际影城南宁仙葫店",
    "南宁仙葫广影国际",
    "广影国际南宁仙葫",
    "广影国际影城仙葫",
  ]),
  c("nanning-e055a807", "广西大学OMIS店", "南宁", "中国", [], "chain", ["广西大学OMIS店影城"]),
  c("nanning-f5b67465", "沃美影城华润万象城店", "南宁", "中国", [], "chain", [
    "沃美影城华润万象",
    "沃美影城南宁华润万象店",
    "南宁华润万象沃美影城",
    "沃美影城南宁华润万象",
    "沃美影城华润万象城",
  ]),
  /* 广西 · 柳州 */
  c("liuzhou-1e3b3754", "万达影城广场店", "柳州", "中国", [], "chain", ["万达影城广场"]),
  /* 广西 · 桂林 */
  c("guilin-ae815019", "万达影城临桂万达广场店", "桂林", "中国", [], "chain", [
    "万达影城临桂",
    "万达影城桂林临桂店",
    "桂林临桂万达影城",
    "万达影城桂林临桂",
    "万达影城临桂万达广场",
  ]),
  /* 广西 · 梧州 */
  c("wuzhou-e0ada751", "万达影城广场店", "梧州", "中国", [], "chain", ["万达影城广场"]),
  /* 广西 · 贵港 */
  c("guigang-27a95d7b", "万达影城步步高店", "贵港", "中国", [], "chain", [
    "万达影城步步高",
    "万达影城贵港步步高店",
    "贵港步步高万达影城",
    "万达影城贵港步步高",
  ]),
  /* 广西 · 防城港 */
  c("fangchenggang-307dbb61", "万达影城嘉乐城店", "防城港", "中国", [], "chain", [
    "万达影城嘉乐",
    "万达影城防城港嘉乐店",
    "防城港嘉乐万达影城",
    "万达影城防城港嘉乐",
    "万达影城嘉乐城",
  ]),
  /* 新疆 · 乌鲁木齐 */

  /* 江苏省 · 南京 */
  c("nanjing-3f4895e0", "CGV影城华采天地店", "南京", "中国", ["IMAX"], "chain", [
    "CGV影城华采天地IMAX店",
    "CGV影城建邺华采天地店",
    "建邺CGV影城华采天地店",
    "CGV影城华采天地",
    "CGV影城南京华采天地店",
    "南京华采天地CGV影城",
    "CGV影城南京华采天地",
  ]),
  c("nanjing-27920535", "CGV影城景枫中心店", "南京", "中国", [], "chain", [
    "CGV影城江宁景枫中心店",
    "江宁CGV影城景枫中心店",
    "CGV影城景枫",
    "CGV影城南京景枫店",
    "南京景枫CGV影城",
    "CGV影城南京景枫",
    "CGV影城景枫中心",
  ]),
  c("nanjing-ea2fb386", "SFC上影影城新城市广场店", "南京", "中国", [], "chain", [
    "SFC上影影城新城市",
    "SFC上影影城南京新城市店",
    "南京新城市SFC上影影城",
    "SFC上影影城南京新城市",
    "SFC上影影城新城市广场",
  ]),
  c("nanjing-1eeda6e1", "UME影城南京1912店", "南京", "中国", [], "chain", [
    "UME影城1912",
    "南京1912UME影城",
    "UME影城南京1912",
  ]),
  c("nanjing-4a28cd75", "UME影城玄武门店", "南京", "中国", [], "chain", [
    "鼓楼金茂汇",
    "UME影城玄武门",
    "UME影城南京玄武门店",
    "南京玄武门UME影城",
    "UME影城南京玄武门",
  ]),
  c("nanjing-3a521f42", "万象影城城北万象汇店", "南京", "中国", [], "chain", [
    "万象影城城北万象汇HALO巨幕店",
    "万象影城城北万象",
    "万象影城南京城北万象店",
    "南京城北万象万象影城",
    "万象影城南京城北万象",
    "万象影城城北万象汇",
  ]),
  c("nanjing-043b582d", "万象影城天地店", "南京", "中国", [], "chain", [
    "万象影城天地HALO巨幕店",
    "万象影城天地",
    "万象影城南京天地店",
    "南京天地万象影城",
    "万象影城南京天地",
  ]),
  c("nanjing-7c7c4f85", "万象影城桥北万象汇店", "南京", "中国", ["中国巨幕"], "chain", [
    "万象影城桥北万象汇中国巨幕店",
    "万象影城桥北万象",
    "万象影城南京桥北万象店",
    "南京桥北万象万象影城",
    "万象影城南京桥北万象",
    "万象影城桥北万象汇",
  ]),
  c("nanjing-e7f76681", "万象影城雨花万象天地店", "南京", "中国", ["Dolby Cinema"], "chain", [
    "万象影城雨花万象天地杜比巨幕店",
    "万象影城雨花万象天地",
    "万象影城南京雨花万象天地店",
    "南京雨花万象天地万象影城",
    "万象影城南京雨花万象天地",
  ]),
  c("nanjing-2ff09936", "万达影城仙林万达茂店", "南京", "中国", ["IMAX"], "chain", [
    "万达影城仙林万达茂IMAX店",
    "万达影城仙林",
    "万达影城南京仙林店",
    "南京仙林万达影城",
    "万达影城南京仙林",
    "万达影城仙林万达茂",
  ]),
  c("nanjing-559ab4db", "万达影城六合欢乐港店", "南京", "中国", ["IMAX"], "chain", [
    "万达影城六合欢乐港IMAX店",
    "万达影城六合欢乐",
    "万达影城南京六合欢乐店",
    "南京六合欢乐万达影城",
    "万达影城南京六合欢乐",
    "万达影城六合欢乐港",
  ]),
  c("nanjing-9a89ef8a", "万达影城店", "南京", "中国", ["CINITY"], "chain", [
    "万达影城CINITY店",
    "万达影城",
  ]),
  c("nanjing-4b29281b", "万达影城建邺万达广场店", "南京", "中国", ["IMAX"], "chain", [
    "万达影城建邺万达广场IMAX店",
    "万达影城建邺",
    "万达影城南京建邺店",
    "南京建邺万达影城",
    "万达影城南京建邺",
    "万达影城建邺万达广场",
  ]),
  c("nanjing-bc664994", "万达影城江宁万达广场店", "南京", "中国", ["IMAX"], "chain", [
    "万达影城江宁万达广场IMAX店",
    "万达影城江宁",
    "万达影城南京江宁店",
    "南京江宁万达影城",
    "万达影城南京江宁",
    "万达影城江宁万达广场",
  ]),
  c("nanjing-b1134af2", "万达影城浦口白马店", "南京", "中国", [], "chain", [
    "万达影城浦口白马",
    "万达影城南京浦口白马店",
    "南京浦口白马万达影城",
    "万达影城南京浦口白马",
  ]),
  c("nanjing-567f0d47", "万达影城溧水万达广场店", "南京", "中国", [], "chain", [
    "万达影城溧水",
    "万达影城南京溧水店",
    "南京溧水万达影城",
    "万达影城南京溧水",
    "万达影城溧水万达广场",
  ]),
  c("nanjing-eb4489df", "万达影城老门东光魔酷映店", "南京", "中国", [], "chain", [
    "万达影城老门东光魔酷映",
    "万达影城南京老门东光魔酷映店",
    "南京老门东光魔酷映万达影城",
    "万达影城南京老门东光魔酷映",
  ]),
  c("nanjing-b66ae3e1", "上影国际影城江北新区店", "南京", "中国", [], "chain", [
    "上影国际影城江北新区",
    "上影国际影城南京江北新区店",
    "南京江北新区上影国际影城",
    "上影国际影城南京江北新区",
  ]),
  c("nanjing-0b3b42c9", "上影国际影城溧水乐活城店", "南京", "中国", [], "chain", [
    "上影国际影城溧水乐活",
    "上影国际影城南京溧水乐活店",
    "南京溧水乐活上影国际影城",
    "上影国际影城南京溧水乐活",
    "上影国际影城溧水乐活城",
  ]),
  c("nanjing-53a4287a", "上影国际影城西善桥店", "南京", "中国", [], "chain", [
    "上影国际影城西善桥",
    "上影国际影城南京西善桥店",
    "南京西善桥上影国际影城",
    "上影国际影城南京西善桥",
  ]),
  c("nanjing-2c0850a3", "中影国际影城喜玛拉雅店", "南京", "中国", ["CINITY", "LED"], "chain", [
    "中影国际影城喜玛拉雅CINITY LED店",
    "中影国际影城喜玛拉雅",
    "中影国际影城南京喜玛拉雅店",
    "南京喜玛拉雅中影国际影城",
    "中影国际影城南京喜玛拉雅",
  ]),
  c("nanjing-8611f872", "南湖影城", "南京", "中国", [], "independent", ["南湖"]),
  c("nanjing-5fa629cb", "博纳影城江北店", "南京", "中国", ["IMAX"], "chain", [
    "博纳影城江北IMAX店",
    "博纳影城浦口江北店",
    "浦口博纳影城江北店",
    "博纳影城江北",
    "博纳影城南京江北店",
    "南京江北博纳影城",
    "博纳影城南京江北",
  ]),
  c("nanjing-bd270064", "卢米埃影城金鹰新街口店", "南京", "中国", [], "chain", [
    "卢米埃影城金鹰新街口",
    "卢米埃影城南京金鹰新街口店",
    "南京金鹰新街口卢米埃影城",
    "卢米埃影城南京金鹰新街口",
  ]),
  c("nanjing-8c7252f5", "卢米埃影城金鹰河西店", "南京", "中国", [], "chain", [
    "卢米埃影城金鹰河西杜比全景声激光店",
    "卢米埃影城金鹰河西",
    "卢米埃影城南京金鹰河西店",
    "南京金鹰河西卢米埃影城",
    "卢米埃影城南京金鹰河西",
  ]),
  c("nanjing-fd446ffd", "和平影视娱乐城", "南京", "中国", [], "independent", [
    "鼓楼和平影视娱乐城",
    "和平影视娱乐城影城",
  ]),
  c("nanjing-2884262a", "大华大戏院新街口店", "南京", "中国", [], "independent", [
    "大华大戏院新街口",
    "大华大戏院南京新街口店",
    "南京新街口大华大戏院",
    "大华大戏院南京新街口",
  ]),
  c("nanjing-2962b8dd", "大地影院浦口店", "南京", "中国", [], "chain", [
    "大地影院浦口",
    "大地影院南京浦口店",
    "南京浦口大地影院",
    "大地影院南京浦口",
  ]),
  c("nanjing-a38a12d7", "大地影院高淳宝龙店", "南京", "中国", [], "chain", [
    "大地影院高淳宝龙",
    "大地影院南京高淳宝龙店",
    "南京高淳宝龙大地影院",
    "大地影院南京高淳宝龙",
  ]),
  c("nanjing-30bf71ed", "大地影院高淳悦达店", "南京", "中国", [], "chain", [
    "大地影院高淳悦达",
    "大地影院南京高淳悦达店",
    "南京高淳悦达大地影院",
    "大地影院南京高淳悦达",
  ]),
  c("nanjing-8928261d", "工人影院", "南京", "中国", [], "independent", [
    "南京市工人文化宫",
    "工人",
  ]),
  c("nanjing-b99b3f2c", "幸福蓝海国际影城世茂滨江店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城世茂滨江",
    "幸福蓝海国际影城南京世茂滨江店",
    "南京世茂滨江幸福蓝海国际影城",
    "幸福蓝海国际影城南京世茂滨江",
  ]),
  c("nanjing-53a7ae80", "幸福蓝海国际影城东南邻里茂店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城东南邻里茂",
    "幸福蓝海国际影城南京东南邻里茂店",
    "南京东南邻里茂幸福蓝海国际影城",
    "幸福蓝海国际影城南京东南邻里茂",
  ]),
  c("nanjing-6490c1c2", "幸福蓝海国际影城京新广场店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城京新",
    "幸福蓝海国际影城南京京新店",
    "南京京新幸福蓝海国际影城",
    "幸福蓝海国际影城南京京新",
    "幸福蓝海国际影城京新广场",
  ]),
  c("nanjing-f5a7ae9f", "幸福蓝海国际影城南京佳源店", "南京", "中国", ["中国巨幕"], "chain", [
    "幸福蓝海国际影城南京佳源中国巨幕店",
    "幸福蓝海国际影城佳源",
    "南京佳源幸福蓝海国际影城",
    "幸福蓝海国际影城南京佳源",
  ]),
  c("nanjing-2ae4925d", "幸福蓝海国际影城南京商厦店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城商厦",
    "南京商厦幸福蓝海国际影城",
    "幸福蓝海国际影城南京商厦",
  ]),
  c("nanjing-ec32d138", "幸福蓝海国际影城同曦店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城同曦",
    "幸福蓝海国际影城南京同曦店",
    "南京同曦幸福蓝海国际影城",
    "幸福蓝海国际影城南京同曦",
  ]),
  c("nanjing-89b5973c", "幸福蓝海国际影城天幕ITC店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城天幕itc",
    "幸福蓝海国际影城南京天幕itc店",
    "南京天幕itc幸福蓝海国际影城",
    "幸福蓝海国际影城南京天幕itc",
  ]),
  c("nanjing-24a45379", "幸福蓝海国际影城常发广场店", "南京", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城IMAX常发广场店",
    "幸福蓝海国际影城常发",
    "幸福蓝海国际影城南京常发店",
    "南京常发幸福蓝海国际影城",
    "幸福蓝海国际影城南京常发",
    "幸福蓝海国际影城常发广场",
  ]),
  c("nanjing-6bf5864c", "幸福蓝海国际影城曼巴DTSX义乌小商品城店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城曼巴dtsx义乌小商品",
    "幸福蓝海国际影城南京曼巴dtsx义乌小商品店",
    "南京曼巴dtsx义乌小商品幸福蓝海国际影城",
    "幸福蓝海国际影城南京曼巴dtsx义乌小商品",
    "幸福蓝海国际影城曼巴DTSX义乌小商品城",
  ]),
  c("nanjing-fde064d2", "幸福蓝海国际影城江北虹悦城店", "南京", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城江北虹悦城IMAX店",
    "幸福蓝海国际影城江北虹悦",
    "幸福蓝海国际影城南京江北虹悦店",
    "南京江北虹悦幸福蓝海国际影城",
    "幸福蓝海国际影城南京江北虹悦",
    "幸福蓝海国际影城江北虹悦城",
  ]),
  c("nanjing-913804a8", "幸福蓝海国际影城江宁上元大街东域城店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城江宁上元大街东域",
    "幸福蓝海国际影城南京江宁上元大街东域店",
    "南京江宁上元大街东域幸福蓝海国际影城",
    "幸福蓝海国际影城南京江宁上元大街东域",
    "幸福蓝海国际影城江宁上元大街东域城",
  ]),
  c("nanjing-1bb603dc", "幸福蓝海国际影城江宁金鹰店", "南京", "中国", ["CINITY"], "chain", [
    "幸福蓝海国际影城江宁金鹰CINITY店",
    "幸福蓝海国际影城江宁金鹰",
    "幸福蓝海国际影城南京江宁金鹰店",
    "南京江宁金鹰幸福蓝海国际影城",
    "幸福蓝海国际影城南京江宁金鹰",
  ]),
  c("nanjing-60bbc6bb", "幸福蓝海国际影城河西店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城河西",
    "幸福蓝海国际影城南京河西店",
    "南京河西幸福蓝海国际影城",
    "幸福蓝海国际影城南京河西",
  ]),
  c("nanjing-62355dc7", "幸福蓝海国际影城溧水店", "南京", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城溧水IMAX店",
    "幸福蓝海国际影城溧水",
    "幸福蓝海国际影城南京溧水店",
    "南京溧水幸福蓝海国际影城",
    "幸福蓝海国际影城南京溧水",
  ]),
  c("nanjing-9805cd5a", "幸福蓝海国际影城滨河街区店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城滨河街区",
    "幸福蓝海国际影城南京滨河街区店",
    "南京滨河街区幸福蓝海国际影城",
    "幸福蓝海国际影城南京滨河街区",
  ]),
  c("nanjing-482352f8", "幸福蓝海国际影城燕子矶招商花园城店", "南京", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城燕子矶招商花园城IMAX店",
    "幸福蓝海国际影城燕子矶招商花园",
    "幸福蓝海国际影城南京燕子矶招商花园店",
    "南京燕子矶招商花园幸福蓝海国际影城",
    "幸福蓝海国际影城南京燕子矶招商花园",
    "幸福蓝海国际影城燕子矶招商花园城",
  ]),
  c("nanjing-98c6bdc3", "幸福蓝海国际影城玄武花园城店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城玄武花园",
    "幸福蓝海国际影城南京玄武花园店",
    "南京玄武花园幸福蓝海国际影城",
    "幸福蓝海国际影城南京玄武花园",
    "幸福蓝海国际影城玄武花园城",
  ]),
  c("nanjing-51a310aa", "幸福蓝海国际影城白马店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城白马",
    "幸福蓝海国际影城南京白马店",
    "南京白马幸福蓝海国际影城",
    "幸福蓝海国际影城南京白马",
  ]),
  c("nanjing-7aa27b6a", "幸福蓝海国际影城禄口店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城禄口",
    "幸福蓝海国际影城南京禄口店",
    "南京禄口幸福蓝海国际影城",
    "幸福蓝海国际影城南京禄口",
  ]),
  c("nanjing-f723314e", "幸福蓝海国际影城缤润汇店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城缤润",
    "幸福蓝海国际影城南京缤润店",
    "南京缤润幸福蓝海国际影城",
    "幸福蓝海国际影城南京缤润",
    "幸福蓝海国际影城缤润汇",
  ]),
  c("nanjing-1b92a83a", "幸福蓝海国际影城荔枝广场旗舰店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城玄武荔枝广场旗舰店",
    "玄武幸福蓝海国际影城荔枝广场旗舰店",
    "幸福蓝海国际影城荔枝广场旗舰",
    "幸福蓝海国际影城南京荔枝广场旗舰店",
    "南京荔枝广场旗舰幸福蓝海国际影城",
    "幸福蓝海国际影城南京荔枝广场旗舰",
  ]),
  c("nanjing-b1f7646c", "幸福蓝海国际影城金陵天地店", "南京", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城金陵天地IMAX店",
    "幸福蓝海国际影城金陵天地",
    "幸福蓝海国际影城南京金陵天地店",
    "南京金陵天地幸福蓝海国际影城",
    "幸福蓝海国际影城南京金陵天地",
  ]),
  c("nanjing-8540e95f", "幸福蓝海国际影城铁心桥店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城铁心桥巨幕店",
    "幸福蓝海国际影城铁心桥",
    "幸福蓝海国际影城南京铁心桥店",
    "南京铁心桥幸福蓝海国际影城",
    "幸福蓝海国际影城南京铁心桥",
  ]),
  c("nanjing-a94b675f", "幸福蓝海国际影城马群店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城马群",
    "幸福蓝海国际影城南京马群店",
    "南京马群幸福蓝海国际影城",
    "幸福蓝海国际影城南京马群",
  ]),
  c("nanjing-1870a457", "幸福蓝海国际影城麒麟门店", "南京", "中国", [], "chain", [
    "幸福蓝海国际影城麒麟门",
    "幸福蓝海国际影城南京麒麟门店",
    "南京麒麟门幸福蓝海国际影城",
    "幸福蓝海国际影城南京麒麟门",
  ]),
  c("nanjing-47776da0", "新街口影城德基广场店", "南京", "中国", ["LED"], "independent", ["新街口影城德基广场LED巨幕店"]),
  c("nanjing-1f4b8227", "星轶STARX保利樾广场店", "南京", "中国", [], "chain", [
    "星轶starx保利樾",
    "星轶STARX影城南京starx保利樾店",
    "南京starx保利樾星轶",
    "星轶南京starx保利樾",
    "星轶STARX保利樾广场",
  ]),
  c("nanjing-74f13ea1", "星轶STARX影城仙林九霄梦天地店", "南京", "中国", [], "chain", [
    "星轶STARX影城仙林九霄梦天地",
    "星轶STARX影城南京仙林九霄梦天地店",
    "南京仙林九霄梦天地星轶STARX影城",
    "星轶STARX影城南京仙林九霄梦天地",
  ]),
  c("nanjing-90e11170", "星轶STARX影城建邺吾悦广场店", "南京", "中国", [], "chain", [
    "星轶STARX影城建邺吾悦",
    "星轶STARX影城南京建邺吾悦店",
    "南京建邺吾悦星轶STARX影城",
    "星轶STARX影城南京建邺吾悦",
    "星轶STARX影城建邺吾悦广场",
  ]),
  c("nanjing-5a2d42a1", "星轶STARX影城茂业天地店", "南京", "中国", [], "chain", [
    "星轶STARX影城茂业天地",
    "星轶STARX影城南京茂业天地店",
    "南京茂业天地星轶STARX影城",
    "星轶STARX影城南京茂业天地",
  ]),
  c("nanjing-fd667f37", "星轶STARX影城雨花吾悦广场店", "南京", "中国", [], "chain", [
    "星轶STARX影城雨花吾悦",
    "星轶STARX影城南京雨花吾悦店",
    "南京雨花吾悦星轶STARX影城",
    "星轶STARX影城南京雨花吾悦",
    "星轶STARX影城雨花吾悦广场",
  ]),
  c("nanjing-5ec0d12e", "星轶STARX影城鼓楼吾悦广场店", "南京", "中国", [], "chain", [
    "星轶STARX影城鼓楼吾悦",
    "星轶STARX影城南京鼓楼吾悦店",
    "南京鼓楼吾悦星轶STARX影城",
    "星轶STARX影城南京鼓楼吾悦",
    "星轶STARX影城鼓楼吾悦广场",
  ]),
  c("nanjing-45d4ae9f", "星轶STARX影城龙湾天街店", "南京", "中国", [], "chain", [
    "星轶STARX影城龙湾天",
    "星轶STARX影城南京龙湾天店",
    "南京龙湾天星轶STARX影城",
    "星轶STARX影城南京龙湾天",
    "星轶STARX影城龙湾天街",
  ]),
  c("nanjing-1fe98a82", "梦幻影城", "南京", "中国", [], "chain", [
    "越界梦幻城",
    "梦幻",
  ]),
  c("nanjing-d8bc7156", "横店电影城康利华府店", "南京", "中国", [], "chain", [
    "横店电影城康利华府",
    "横店电影城南京康利华府店",
    "南京康利华府横店电影城",
    "横店电影城南京康利华府",
  ]),
  c("nanjing-f85dcc63", "江苏大剧院水滴影院", "南京", "中国", [], "independent", [
    "蓝海江苏大剧院水滴影院",
    "江苏大剧院水滴",
  ]),
  c("nanjing-18f83528", "秦淮影城", "南京", "中国", [], "independent", ["秦淮"]),
  c("nanjing-9b287a3c", "苏宁影城新街口店", "南京", "中国", [], "chain", [
    "苏宁影城新街口",
    "苏宁影城南京新街口店",
    "南京新街口苏宁影城",
    "苏宁影城南京新街口",
  ]),
  c("nanjing-c5998c62", "苏宁影城清江广场店", "南京", "中国", [], "chain", [
    "苏宁影城清江",
    "苏宁影城南京清江店",
    "南京清江苏宁影城",
    "苏宁影城南京清江",
    "苏宁影城清江广场",
  ]),
  c("nanjing-879144fc", "金逸影城AMG海上明珠雨花客厅店", "南京", "中国", ["IMAX"], "chain", [
    "金逸影城AMG海上明珠雨花客厅IMAX店",
    "金逸影城amg海上明珠雨花客厅",
    "金逸影城南京amg海上明珠雨花客厅店",
    "南京amg海上明珠雨花客厅金逸影城",
    "金逸影城南京amg海上明珠雨花客厅",
  ]),
  c("nanjing-193670af", "金逸影城大观店", "南京", "中国", [], "chain", [
    "金逸影城大观",
    "金逸影城南京大观店",
    "南京大观金逸影城",
    "金逸影城南京大观",
  ]),
  c("nanjing-8795f8fe", "金逸影城明发店", "南京", "中国", [], "chain", [
    "金逸影城明发",
    "金逸影城南京明发店",
    "南京明发金逸影城",
    "金逸影城南京明发",
  ]),
  c("nanjing-3192e4eb", "金逸影城河西天街店", "南京", "中国", [], "chain", [
    "金逸影城河西天",
    "金逸影城南京河西天店",
    "南京河西天金逸影城",
    "金逸影城南京河西天",
    "金逸影城河西天街",
  ]),
  c("nanjing-176ce05a", "金逸影城溧水时代广场店", "南京", "中国", ["IMAX"], "chain", [
    "金逸影城溧水时代广场IMAX店",
    "金逸影城溧水时代",
    "金逸影城南京溧水时代店",
    "南京溧水时代金逸影城",
    "金逸影城南京溧水时代",
    "金逸影城溧水时代广场",
  ]),
  c("nanjing-931ceff3", "银兴菲林影城老门东店", "南京", "中国", [], "independent", [
    "银兴菲林老门东",
    "银兴菲林影城南京老门东店",
    "南京老门东银兴菲林",
    "银兴菲林南京老门东",
    "银兴菲林影城老门东",
  ]),
  /* 江苏省 · 南通 */
  c("nantong-54b3eca5", "CGV影城万象城店", "南通", "中国", ["IMAX"], "chain", [
    "CGV影城万象城IMAX店",
    "CGV影城崇川万象城店",
    "崇川CGV影城万象城店",
    "CGV影城万象",
    "CGV影城南通万象店",
    "南通万象CGV影城",
    "CGV影城南通万象",
    "CGV影城万象城",
  ]),
  c("nantong-db2f6515", "UME影城中南CBD店", "南通", "中国", [], "chain", [
    "UME影城中南cbd",
    "UME影城南通中南cbd店",
    "南通中南cbdUME影城",
    "UME影城南通中南cbd",
  ]),
  c("nantong-95d99556", "UME影城海门高新店", "南通", "中国", [], "chain", [
    "UME影城高新",
    "UME影城南通高新店",
    "南通高新UME影城",
    "UME影城南通高新",
    "UME影城海门高新",
  ]),
  c("nantong-14759ace", "万达影城世茂广场店", "南通", "中国", [], "chain", [
    "万达影城开发区世茂广场店",
    "开发区万达影城世茂广场店",
    "万达影城世茂",
    "万达影城南通世茂店",
    "南通世茂万达影城",
    "万达影城南通世茂",
    "万达影城世茂广场",
  ]),
  c("nantong-02d37675", "万达影城五洲广场店", "南通", "中国", [], "chain", [
    "万达影城五洲",
    "万达影城南通五洲店",
    "南通五洲万达影城",
    "万达影城南通五洲",
    "万达影城五洲广场",
  ]),
  c("nantong-4476a16c", "万达影城星光耀广场店", "南通", "中国", ["IMAX"], "chain", [
    "万达影城星光耀广场IMAX店",
    "万达影城星光耀",
    "万达影城南通星光耀店",
    "南通星光耀万达影城",
    "万达影城南通星光耀",
    "万达影城星光耀广场",
  ]),
  c("nantong-439f35cf", "万达影城海安店", "南通", "中国", [], "chain", [
    "万达影城海安",
    "万达影城南通海安店",
    "南通海安万达影城",
    "万达影城南通海安",
  ]),
  c("nantong-5f4645b2", "万达影城港闸万达广场店", "南通", "中国", ["IMAX"], "chain", [
    "万达影城港闸万达广场IMAX店",
    "万达影城崇川港闸万达广场店",
    "崇川万达影城港闸万达广场店",
    "万达影城港闸",
    "万达影城南通港闸店",
    "南通港闸万达影城",
    "万达影城南通港闸",
    "万达影城港闸万达广场",
  ]),
  c("nantong-0c9004fd", "万达影城通州万达广场店", "南通", "中国", ["IMAX"], "chain", [
    "万达影城通州万达广场IMAX店",
    "万达影城通州",
    "万达影城南通通州店",
    "南通通州万达影城",
    "万达影城南通通州",
    "万达影城通州万达广场",
  ]),
  c("nantong-80523272", "上影国际影城如皋店", "南通", "中国", [], "chain", ["上影国际影城如皋"]),
  c("nantong-fdbd427a", "中影国际影城永旺店", "南通", "中国", [], "chain", [
    "中影国际影城永旺",
    "中影国际影城南通永旺店",
    "南通永旺中影国际影城",
    "中影国际影城南通永旺",
  ]),
  c("nantong-cdb4a675", "大地影院万科金域广场店", "南通", "中国", [], "chain", [
    "大地影院万科金域",
    "大地影院南通万科金域店",
    "南通万科金域大地影院",
    "大地影院南通万科金域",
    "大地影院万科金域广场",
  ]),
  c("nantong-dbb85bb3", "幸福蓝海国际影城人民中路金鹰广场店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城人民中路金鹰",
    "幸福蓝海国际影城南通人民中路金鹰店",
    "南通人民中路金鹰幸福蓝海国际影城",
    "幸福蓝海国际影城南通人民中路金鹰",
    "幸福蓝海国际影城人民中路金鹰广场",
  ]),
  c("nantong-b2283aa2", "幸福蓝海国际影城余东店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城余东",
    "幸福蓝海国际影城南通余东店",
    "南通余东幸福蓝海国际影城",
    "幸福蓝海国际影城南通余东",
  ]),
  c("nantong-da47a8ad", "幸福蓝海国际影城南通店", "南通", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城南通IMAX店",
    "幸福蓝海国际影城圆融广场南通店",
    "圆融广场幸福蓝海国际影城南通店",
    "幸福蓝海国际影城南通",
  ]),
  c("nantong-f75a5a3b", "幸福蓝海国际影城启东吕四店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城吕四",
    "幸福蓝海国际影城南通吕四店",
    "南通吕四幸福蓝海国际影城",
    "幸福蓝海国际影城南通吕四",
    "幸福蓝海国际影城启东吕四",
  ]),
  c("nantong-f5e3ce42", "幸福蓝海国际影城如皋店", "南通", "中国", [], "chain", ["幸福蓝海国际影城如皋"]),
  c("nantong-4cb6a994", "幸福蓝海国际影城店", "南通", "中国", ["LUXE"], "chain", [
    "幸福蓝海国际影城LUXE巨幕店",
    "幸福蓝海国际影城",
  ]),
  c("nantong-e2bb61e5", "幸福蓝海国际影城水街店", "南通", "中国", [], "chain", ["幸福蓝海国际影城水街"]),
  c("nantong-e828cd0f", "幸福蓝海国际影城海安店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城海安",
    "幸福蓝海国际影城南通海安店",
    "南通海安幸福蓝海国际影城",
    "幸福蓝海国际影城南通海安",
  ]),
  c("nantong-98540f3f", "幸福蓝海国际影城海门江海中路店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城江海中",
    "幸福蓝海国际影城南通江海中店",
    "南通江海中幸福蓝海国际影城",
    "幸福蓝海国际影城南通江海中",
    "幸福蓝海国际影城海门江海中路",
  ]),
  c("nantong-487ab479", "幸福蓝海国际影城海门龙信广场店", "南通", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城海门龙信广场IMAX店",
    "幸福蓝海国际影城龙信",
    "幸福蓝海国际影城南通龙信店",
    "南通龙信幸福蓝海国际影城",
    "幸福蓝海国际影城南通龙信",
    "幸福蓝海国际影城海门龙信广场",
  ]),
  c("nantong-0b760073", "幸福蓝海国际影城润和店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城润和",
    "幸福蓝海国际影城南通润和店",
    "南通润和幸福蓝海国际影城",
    "幸福蓝海国际影城南通润和",
  ]),
  c("nantong-f3ee345c", "幸福蓝海国际影城白蒲上岸店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城白蒲上岸",
    "幸福蓝海国际影城南通白蒲上岸店",
    "南通白蒲上岸幸福蓝海国际影城",
    "幸福蓝海国际影城南通白蒲上岸",
  ]),
  c("nantong-ab88eabe", "幸福蓝海国际影城近海华府店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城近海华府",
    "幸福蓝海国际影城南通近海华府店",
    "南通近海华府幸福蓝海国际影城",
    "幸福蓝海国际影城南通近海华府",
  ]),
  c("nantong-3cae77a9", "幸福蓝海国际影城通州店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城通州",
    "幸福蓝海国际影城南通通州店",
    "南通通州幸福蓝海国际影城",
    "幸福蓝海国际影城南通通州",
  ]),
  c("nantong-f4555ac0", "幸福蓝海国际影城金东店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城金东",
    "幸福蓝海国际影城南通金东店",
    "南通金东幸福蓝海国际影城",
    "幸福蓝海国际影城南通金东",
  ]),
  c("nantong-89ea3050", "幸福蓝海国际影城雅周店", "南通", "中国", [], "chain", [
    "幸福蓝海国际影城雅周",
    "幸福蓝海国际影城南通雅周店",
    "南通雅周幸福蓝海国际影城",
    "幸福蓝海国际影城南通雅周",
  ]),
  c("nantong-a0d0c69a", "文化宫世纪影城影院", "南通", "中国", [], "chain", [
    "文化宫世纪影城巨幕影院",
    "文化宫世纪影城",
  ]),
  c("nantong-0290459f", "文峰世界影城", "南通", "中国", [], "chain", []),
  c("nantong-1951b00e", "文峰世界影城海安永乐店", "南通", "中国", [], "chain", [
    "文峰世界影城海安永乐",
    "文峰世界影城南通海安永乐店",
    "南通海安永乐文峰世界影城",
    "文峰世界影城南通海安永乐",
  ]),
  c("nantong-bfecfb6e", "星轶STARX影城如皋吾悦广场店", "南通", "中国", ["IMAX"], "chain", [
    "星轶STARX影城如皋吾悦广场IMAX店",
    "星轶STARX影城启东吾悦广场店",
    "星轶STARX影城吾悦",
    "星轶STARX影城南通吾悦店",
    "南通吾悦星轶STARX影城",
    "星轶STARX影城南通吾悦",
    "星轶STARX影城如皋吾悦广场",
  ]),
  c("nantong-bc83092d", "永乐影城启东店", "南通", "中国", [], "chain", ["永乐影城启东"]),
  c("nantong-66830c2d", "环球影城", "南通", "中国", [], "chain", []),
  c("nantong-5c8b071f", "耀莱成龙影城如皋长江镇店", "南通", "中国", [], "chain", [
    "耀莱成龙影城长江镇",
    "耀莱成龙影城南通长江镇店",
    "南通长江镇耀莱成龙影城",
    "耀莱成龙影城南通长江镇",
    "耀莱成龙影城如皋长江镇",
  ]),
  c("nantong-1e5546a7", "苏宁影城南大街店", "南通", "中国", [], "chain", [
    "苏宁影城南大",
    "苏宁影城南通南大店",
    "南通南大苏宁影城",
    "苏宁影城南通南大",
    "苏宁影城南大街",
  ]),
  c("nantong-32169a6d", "金逸影城大有境店", "南通", "中国", ["IMAX"], "chain", [
    "金逸影城大有境IMAX店",
    "金逸影城大有境",
    "金逸影城南通大有境店",
    "南通大有境金逸影城",
    "金逸影城南通大有境",
  ]),
  c("nantong-e5e028b1", "银河欢乐影城店", "南通", "中国", ["LUXE"], "chain", [
    "银河欢乐影城LUXE店",
    "银河欢乐影城",
  ]),
  /* 江苏省 · 宿迁 */
  c("suqian-bf7a1a3a", "万达影城宿迁广场店", "宿迁", "中国", [], "chain", [
    "万达影城宿豫宿迁广场店",
    "宿豫万达影城宿迁广场店",
    "万达影城宿迁广场",
  ]),
  c("suqian-89221785", "万达影城沭阳广场店", "宿迁", "中国", [], "chain", ["万达影城沭阳广场"]),
  c("suqian-0a808dd6", "上影星海影城邻里店", "宿迁", "中国", [], "chain", [
    "上影影城苏宿园区影城邻里店",
    "苏宿园区上影星海影城邻里店",
    "上影星海影城邻里",
    "上影影城宿迁星海影城邻里店",
    "宿迁星海影城邻里上影",
    "上影宿迁星海影城邻里",
  ]),
  c("suqian-327b7191", "唐阁影城泗阳店", "宿迁", "中国", [], "chain", ["唐阁影城泗阳"]),
  c("suqian-fdd66c81", "大地影院沭阳万顺店", "宿迁", "中国", [], "chain", [
    "大地影院万顺",
    "大地影院宿迁万顺店",
    "宿迁万顺大地影院",
    "大地影院宿迁万顺",
    "大地影院沭阳万顺",
  ]),
  c("suqian-9817e03b", "幸福蓝海国际影城中央商场店", "宿迁", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城中央商场IMAX店",
    "幸福蓝海国际影城宿城中央商场店",
    "宿城幸福蓝海国际影城中央商场店",
    "幸福蓝海国际影城沭阳中央商场店",
    "幸福蓝海国际影城沭阳中央商场IMAX店",
    "幸福蓝海国际影城泗阳中央商场店",
    "幸福蓝海国际影城中央",
    "幸福蓝海国际影城宿迁中央店",
  ]),
  c("suqian-761fff6a", "幸福蓝海国际影城埠子镇店", "宿迁", "中国", [], "chain", [
    "幸福蓝海国际影城埠子镇",
    "幸福蓝海国际影城宿迁埠子镇店",
    "宿迁埠子镇幸福蓝海国际影城",
    "幸福蓝海国际影城宿迁埠子镇",
  ]),
  c("suqian-c456cb8c", "幸福蓝海国际影城泗洪界集店", "宿迁", "中国", [], "chain", [
    "幸福蓝海国际影城界集",
    "幸福蓝海国际影城宿迁界集店",
    "宿迁界集幸福蓝海国际影城",
    "幸福蓝海国际影城宿迁界集",
    "幸福蓝海国际影城泗洪界集",
  ]),
  c("suqian-dffaff52", "幸福蓝海国际影城金鹰天地店", "宿迁", "中国", [], "chain", [
    "幸福蓝海国际影城金鹰天地",
    "幸福蓝海国际影城宿迁金鹰天地店",
    "宿迁金鹰天地幸福蓝海国际影城",
    "幸福蓝海国际影城宿迁金鹰天地",
  ]),
  c("suqian-7423b53d", "横店电影城宝龙广场店", "宿迁", "中国", [], "chain", [
    "横店电影城宿城宝龙广场店",
    "宿城横店电影城宝龙广场店",
    "横店电影城宝龙",
    "横店电影城宿迁宝龙店",
    "宿迁宝龙横店电影城",
    "横店电影城宿迁宝龙",
    "横店电影城宝龙广场",
  ]),
  c("suqian-244f2a41", "横店电影城泗洪店", "宿迁", "中国", [], "chain", ["横店电影城泗洪"]),
  /* 江苏省 · 常州 */
  c("changzhou-cab4461b", "CGV影城龙城天街店", "常州", "中国", ["IMAX"], "chain", [
    "CGV影城龙城天街IMAX店",
    "CGV影城钟楼龙城天街店",
    "钟楼CGV影城龙城天街店",
    "CGV影城龙城天",
    "CGV影城常州龙城天店",
    "常州龙城天CGV影城",
    "CGV影城常州龙城天",
    "CGV影城龙城天街",
  ]),
  c("changzhou-0957c8a0", "SFC上影影城江南环球港店", "常州", "中国", ["IMAX"], "chain", [
    "SFC上影影城江南环球港IMAX店",
    "SFC上影影城新北江南环球港店",
    "新北SFC上影影城江南环球港店",
    "SFC上影影城江南环球",
    "SFC上影影城常州江南环球店",
    "常州江南环球SFC上影影城",
    "SFC上影影城常州江南环球",
    "SFC上影影城江南环球港",
  ]),
  c("changzhou-6ab70fc9", "万达影城弘阳广场店", "常州", "中国", [], "chain", [
    "万达影城天宁弘阳广场店",
    "天宁万达影城弘阳广场店",
    "万达影城弘阳",
    "万达影城常州弘阳店",
    "常州弘阳万达影城",
    "万达影城常州弘阳",
    "万达影城弘阳广场",
  ]),
  c("changzhou-7d181cd6", "万达影城新北万达广场店", "常州", "中国", ["IMAX"], "chain", [
    "万达影城新北万达广场IMAX店",
    "万达影城新北",
    "万达影城常州新北店",
    "常州新北万达影城",
    "万达影城常州新北",
    "万达影城新北万达广场",
  ]),
  c("changzhou-0c0fdfd9", "万达影城武进万达广场店", "常州", "中国", ["IMAX"], "chain", [
    "万达影城武进万达广场IMAX店",
    "万达影城武进",
    "万达影城常州武进店",
    "常州武进万达影城",
    "万达影城常州武进",
    "万达影城武进万达广场",
  ]),
  c("changzhou-c2b70001", "万达影城溧阳广场店", "常州", "中国", [], "chain", ["万达影城溧阳广场"]),
  c("changzhou-21df039b", "万达影城金坛新天地广场店", "常州", "中国", [], "chain", [
    "万达影城新天地",
    "万达影城常州新天地店",
    "常州新天地万达影城",
    "万达影城常州新天地",
    "万达影城金坛新天地广场",
  ]),
  c("changzhou-67d15dd5", "亚细亚影城", "常州", "中国", [], "chain", ["亚细亚"]),
  c("changzhou-76689ff0", "和平国际影城店", "常州", "中国", [], "chain", ["幸福蓝海国际影城和平国际店"]),
  c("changzhou-de441cec", "大地影院宝龙城市广场店", "常州", "中国", [], "chain", [
    "大地影院宝龙城市",
    "大地影院常州宝龙城市店",
    "常州宝龙城市大地影院",
    "大地影院常州宝龙城市",
    "大地影院宝龙城市广场",
  ]),
  c("changzhou-001d96a2", "大地影院富克斯店", "常州", "中国", [], "chain", [
    "大地影院富克斯",
    "大地影院常州富克斯店",
    "常州富克斯大地影院",
    "大地影院常州富克斯",
  ]),
  c("changzhou-5a3890f1", "大地影院新桥店", "常州", "中国", [], "chain", [
    "大地影院新桥",
    "大地影院常州新桥店",
    "常州新桥大地影院",
    "大地影院常州新桥",
  ]),
  c("changzhou-e565929c", "大地影院金坛八佰伴店", "常州", "中国", [], "chain", [
    "大地影院八佰伴",
    "大地影院常州八佰伴店",
    "常州八佰伴大地影院",
    "大地影院常州八佰伴",
    "大地影院金坛八佰伴",
  ]),
  c("changzhou-ebe6a0c7", "常州大剧院保利影城", "常州", "中国", [], "chain", ["常州大剧院保利"]),
  c("changzhou-d680cccc", "幸福蓝海国际影城九洲新世界店", "常州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城九洲新世界IMAX店",
    "幸福蓝海国际影城九洲新世界",
    "幸福蓝海国际影城常州九洲新世界店",
    "常州九洲新世界幸福蓝海国际影城",
    "幸福蓝海国际影城常州九洲新世界",
  ]),
  c("changzhou-03bff0e3", "幸福蓝海国际影城埭头镇店", "常州", "中国", [], "chain", [
    "幸福蓝海国际影城埭头镇",
    "幸福蓝海国际影城常州埭头镇店",
    "常州埭头镇幸福蓝海国际影城",
    "幸福蓝海国际影城常州埭头镇",
  ]),
  c("changzhou-c3a0e536", "幸福蓝海国际影城奔牛店", "常州", "中国", [], "chain", [
    "幸福蓝海国际影城奔牛",
    "幸福蓝海国际影城常州奔牛店",
    "常州奔牛幸福蓝海国际影城",
    "幸福蓝海国际影城常州奔牛",
  ]),
  c("changzhou-4267dbaf", "幸福蓝海国际影城洛阳店", "常州", "中国", [], "chain", ["幸福蓝海国际影城洛阳"]),
  c("changzhou-36200811", "幸福蓝海国际影城溧阳上河城店", "常州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城溧阳上河城IMAX店",
    "幸福蓝海国际影城上河",
    "幸福蓝海国际影城常州上河店",
    "常州上河幸福蓝海国际影城",
    "幸福蓝海国际影城常州上河",
    "幸福蓝海国际影城溧阳上河城",
  ]),
  c("changzhou-1b3eb278", "星轶STARX影城武进吾悦广场店", "常州", "中国", [], "chain", [
    "星轶STARX影城武进吾悦",
    "星轶STARX影城常州武进吾悦店",
    "常州武进吾悦星轶STARX影城",
    "星轶STARX影城常州武进吾悦",
    "星轶STARX影城武进吾悦广场",
  ]),
  c("changzhou-b1472521", "星轶STARX影城溧阳吾悦广场旗舰店", "常州", "中国", [], "chain", [
    "星轶STARX影城吾悦广场旗舰",
    "星轶STARX影城常州吾悦广场旗舰店",
    "常州吾悦广场旗舰星轶STARX影城",
    "星轶STARX影城常州吾悦广场旗舰",
    "星轶STARX影城溧阳吾悦广场旗舰",
  ]),
  c("changzhou-85cfb437", "星轶STARX影城金坛吾悦广场店", "常州", "中国", ["IMAX"], "chain", [
    "星轶STARX影城金坛吾悦广场IMAX店",
    "星轶STARX影城吾悦",
    "星轶STARX影城常州吾悦店",
    "常州吾悦星轶STARX影城",
    "星轶STARX影城常州吾悦",
    "星轶STARX影城金坛吾悦广场",
  ]),
  c("changzhou-6dc667b6", "横店电影城武进凯尔广场店", "常州", "中国", [], "chain", [
    "横店电影城武进凯尔",
    "横店电影城常州武进凯尔店",
    "常州武进凯尔横店电影城",
    "横店电影城常州武进凯尔",
    "横店电影城武进凯尔广场",
  ]),
  c("changzhou-43816d69", "横店电影城金坛店", "常州", "中国", [], "chain", ["横店电影城金坛"]),
  c("changzhou-460e734c", "橙天嘉禾影城丰臣店", "常州", "中国", [], "chain", [
    "橙天嘉禾影城丰臣",
    "橙天嘉禾影城常州丰臣店",
    "常州丰臣橙天嘉禾影城",
    "橙天嘉禾影城常州丰臣",
  ]),
  c("changzhou-7e3598bf", "橙天嘉禾影城吾悦店", "常州", "中国", ["IMAX"], "chain", [
    "橙天嘉禾影城吾悦",
    "橙天嘉禾影城常州吾悦店",
    "常州吾悦橙天嘉禾影城",
    "橙天嘉禾影城常州吾悦",
  ]),
  c("changzhou-9d0fd41d", "百川国际影城星河COCO City店", "常州", "中国", ["Dolby Cinema"], "chain", [
    "百川国际影城杜比巨幕星河COCO City店",
    "百川国际影城星河cococity",
    "百川国际影城常州星河cococity店",
    "常州星河cococity百川国际影城",
    "百川国际影城常州星河cococity",
  ]),
  c("changzhou-6e50e623", "红星大剧院", "常州", "中国", [], "independent", []),
  c("changzhou-49988bd6", "红星电影世界爱琴海店", "常州", "中国", [], "chain", [
    "红星电影世界爱琴海",
    "红星电影世界常州爱琴海店",
    "常州爱琴海红星电影世界",
    "红星电影世界常州爱琴海",
  ]),
  c("changzhou-1611d2e4", "耀莱成龙影城武进店", "常州", "中国", [], "chain", [
    "耀莱成龙影城武进",
    "耀莱成龙影城常州武进店",
    "常州武进耀莱成龙影城",
    "耀莱成龙影城常州武进",
  ]),
  c("changzhou-b3f53798", "苏宁影城南大街店", "常州", "中国", [], "chain", [
    "苏宁影城南大",
    "苏宁影城常州南大店",
    "常州南大苏宁影城",
    "苏宁影城常州南大",
    "苏宁影城南大街",
  ]),
  c("changzhou-049e71ed", "苏宁影城新北通江中路店", "常州", "中国", [], "chain", [
    "苏宁影城新北通江中",
    "苏宁影城常州新北通江中店",
    "常州新北通江中苏宁影城",
    "苏宁影城常州新北通江中",
    "苏宁影城新北通江中路",
  ]),
  c("changzhou-72a0e709", "苏宁影城武进店", "常州", "中国", [], "chain", [
    "苏宁影城武进",
    "苏宁影城常州武进店",
    "常州武进苏宁影城",
    "苏宁影城常州武进",
  ]),
  c("changzhou-cf1d7789", "金逸影城又一城店", "常州", "中国", [], "chain", [
    "金逸影城武进又一城店",
    "武进金逸影城又一城店",
    "金逸影城又一",
    "金逸影城常州又一店",
    "常州又一金逸影城",
    "金逸影城常州又一",
    "金逸影城又一城",
  ]),
  c("changzhou-030550ff", "金逸影城天宇购物广场店", "常州", "中国", [], "chain", [
    "金逸影城天宇购物",
    "金逸影城常州天宇购物店",
    "常州天宇购物金逸影城",
    "金逸影城常州天宇购物",
    "金逸影城天宇购物广场",
  ]),
  /* 江苏省 · 徐州 */
  c("xuzhou-f1f67ca0", "CGV影城印象城店", "徐州", "中国", ["4DX"], "chain", [
    "CGV影城印象城ULTRA 4DX店",
    "CGV影城印象",
    "CGV影城徐州印象店",
    "徐州印象CGV影城",
    "CGV影城徐州印象",
    "CGV影城印象城",
  ]),
  c("xuzhou-80441e97", "万达影城世茂广场店", "徐州", "中国", [], "chain", [
    "万达影城世茂",
    "万达影城徐州世茂店",
    "徐州世茂万达影城",
    "万达影城徐州世茂",
    "万达影城世茂广场",
  ]),
  c("xuzhou-41e1fcd5", "万达影城云龙万达广场店", "徐州", "中国", [], "chain", [
    "万达影城云龙",
    "万达影城徐州云龙店",
    "徐州云龙万达影城",
    "万达影城徐州云龙",
    "万达影城云龙万达广场",
  ]),
  c("xuzhou-853f4689", "万达影城睢宁店", "徐州", "中国", [], "chain", ["万达影城睢宁"]),
  c("xuzhou-5dce359d", "万达影城铜山万达广场店", "徐州", "中国", ["IMAX"], "chain", [
    "万达影城铜山万达广场IMAX店",
    "万达影城铜山",
    "万达影城徐州铜山店",
    "徐州铜山万达影城",
    "万达影城徐州铜山",
    "万达影城铜山万达广场",
  ]),
  c("xuzhou-20fdb959", "上影国际影城解放南路店", "徐州", "中国", [], "chain", [
    "上影国际影城解放南",
    "上影国际影城徐州解放南店",
    "徐州解放南上影国际影城",
    "上影国际影城徐州解放南",
    "上影国际影城解放南路",
  ]),
  c("xuzhou-f9ba490a", "上影影城君盛店", "徐州", "中国", [], "chain", [
    "上影君盛",
    "上影影城徐州君盛店",
    "徐州君盛上影",
    "上影徐州君盛",
    "上影影城君盛",
  ]),
  c("xuzhou-ddc50b4c", "中山堂国际影城徐州店", "徐州", "中国", [], "chain", ["中山堂国际影城徐州"]),
  c("xuzhou-42818bdb", "幸福蓝海国际影城新沂汉锦店", "徐州", "中国", [], "chain", [
    "幸福蓝海国际影城汉锦",
    "幸福蓝海国际影城徐州汉锦店",
    "徐州汉锦幸福蓝海国际影城",
    "幸福蓝海国际影城徐州汉锦",
    "幸福蓝海国际影城新沂汉锦",
  ]),
  c("xuzhou-5bfa840f", "幸福蓝海国际影城沛县德信店", "徐州", "中国", [], "chain", [
    "幸福蓝海国际影城德信",
    "幸福蓝海国际影城徐州德信店",
    "徐州德信幸福蓝海国际影城",
    "幸福蓝海国际影城徐州德信",
    "幸福蓝海国际影城沛县德信",
  ]),
  c("xuzhou-15998d09", "幸福蓝海国际影城睢宁店", "徐州", "中国", [], "chain", ["幸福蓝海国际影城睢宁"]),
  c("xuzhou-2480d99c", "幸福蓝海国际影城邳州星天地店", "徐州", "中国", [], "chain", [
    "幸福蓝海国际影城星天地",
    "幸福蓝海国际影城徐州星天地店",
    "徐州星天地幸福蓝海国际影城",
    "幸福蓝海国际影城徐州星天地",
    "幸福蓝海国际影城邳州星天地",
  ]),
  c("xuzhou-9253a33d", "幸福蓝海国际影城鼓楼广场店", "徐州", "中国", [], "chain", [
    "幸福蓝海国际影城鼓楼",
    "幸福蓝海国际影城徐州鼓楼店",
    "徐州鼓楼幸福蓝海国际影城",
    "幸福蓝海国际影城徐州鼓楼",
    "幸福蓝海国际影城鼓楼广场",
  ]),
  c("xuzhou-026f6994", "横店电影城铜山壹方城店", "徐州", "中国", [], "chain", [
    "横店电影城铜山壹方",
    "横店电影城徐州铜山壹方店",
    "徐州铜山壹方横店电影城",
    "横店电影城徐州铜山壹方",
    "横店电影城铜山壹方城",
  ]),
  c("xuzhou-4c0ae2d9", "苏宁影城彭城广场店", "徐州", "中国", [], "chain", ["苏宁影城彭城广场"]),
  c("xuzhou-36f8864f", "金逸影城三胞店", "徐州", "中国", ["中国巨幕"], "chain", [
    "金逸影城三胞中国巨幕店",
    "金逸影城三胞",
    "金逸影城徐州三胞店",
    "徐州三胞金逸影城",
    "金逸影城徐州三胞",
  ]),
  /* 江苏省 · 扬州 */
  c("yangzhou-528701cd", "万象影城扬州万象汇店", "扬州", "中国", [], "chain", [
    "万象影城万象",
    "万象影城扬州万象店",
    "扬州万象万象影城",
    "万象影城扬州万象",
    "万象影城扬州万象汇",
  ]),
  c("yangzhou-1cc69f8e", "万达影城江都店", "扬州", "中国", [], "chain", ["万达影城江都"]),
  c("yangzhou-0a643add", "万达影城蜀冈万达广场店", "扬州", "中国", [], "chain", [
    "万达影城蜀冈万达广场激光PRIME店",
    "万达影城蜀冈",
    "万达影城扬州蜀冈店",
    "扬州蜀冈万达影城",
    "万达影城扬州蜀冈",
    "万达影城蜀冈万达广场",
  ]),
  c("yangzhou-fde08cc7", "万达影城邗江万达广场店", "扬州", "中国", ["CINITY"], "chain", [
    "万达影城邗江万达广场CINITY店",
    "万达影城邗江",
    "万达影城扬州邗江店",
    "扬州邗江万达影城",
    "万达影城扬州邗江",
    "万达影城邗江万达广场",
  ]),
  c("yangzhou-61ed2508", "上影四方影城", "扬州", "中国", [], "chain", [
    "上影影城邗江华懋影城",
    "邗江华懋上影四方影城",
    "上影四方",
    "上影影城扬州四方店",
    "扬州四方上影",
    "上影扬州四方",
  ]),
  c("yangzhou-f2605b74", "上影国际影城江都店", "扬州", "中国", [], "chain", ["上影国际影城江都"]),
  c("yangzhou-400dce23", "中影国际影城", "扬州", "中国", [], "chain", []),
  c("yangzhou-93b0f1a8", "保利国际影城彩虹汇店", "扬州", "中国", [], "chain", [
    "保利国际影城彩虹",
    "保利国际影城扬州彩虹店",
    "扬州彩虹保利国际影城",
    "保利国际影城扬州彩虹",
    "保利国际影城彩虹汇",
  ]),
  c("yangzhou-d8c0adf3", "卢米埃金鹰影城", "扬州", "中国", [], "chain", [
    "卢米埃影城江都影城",
    "江都卢米埃金鹰影城",
    "卢米埃金鹰",
    "卢米埃影城扬州金鹰店",
    "扬州金鹰卢米埃",
    "卢米埃扬州金鹰",
  ]),
  c("yangzhou-ea7a4e2b", "喜满客影城京华城店", "扬州", "中国", [], "chain", [
    "喜满客京华",
    "喜满客影城扬州京华店",
    "扬州京华喜满客",
    "喜满客扬州京华",
    "喜满客影城京华城",
  ]),
  c("yangzhou-ea23ad84", "大地影院仪征润霖广场店", "扬州", "中国", [], "chain", [
    "大地影院润霖",
    "大地影院扬州润霖店",
    "扬州润霖大地影院",
    "大地影院扬州润霖",
    "大地影院仪征润霖广场",
  ]),
  c("yangzhou-cfd54e1b", "大地影院宝应新天地店", "扬州", "中国", [], "chain", [
    "大地影院新天地",
    "大地影院扬州新天地店",
    "扬州新天地大地影院",
    "大地影院扬州新天地",
    "大地影院宝应新天地",
  ]),
  c("yangzhou-f19e5719", "大地影院环球店", "扬州", "中国", [], "chain", [
    "大地影院环球",
    "大地影院扬州环球店",
    "扬州环球大地影院",
    "大地影院扬州环球",
  ]),
  c("yangzhou-28f21c0a", "幸福蓝海国际影城仪征店", "扬州", "中国", [], "chain", ["幸福蓝海国际影城仪征"]),
  c("yangzhou-66f12178", "幸福蓝海国际影城嘉都汇店", "扬州", "中国", [], "chain", ["幸福蓝海国际影城嘉都汇"]),
  c("yangzhou-54deb338", "幸福蓝海国际影城宝应店", "扬州", "中国", [], "chain", ["幸福蓝海国际影城宝应"]),
  c("yangzhou-ced7bed5", "幸福蓝海国际影城弘阳店", "扬州", "中国", [], "chain", [
    "幸福蓝海国际影城广陵弘阳店",
    "广陵幸福蓝海国际影城弘阳店",
    "幸福蓝海国际影城弘阳",
    "幸福蓝海国际影城扬州弘阳店",
    "扬州弘阳幸福蓝海国际影城",
    "幸福蓝海国际影城扬州弘阳",
  ]),
  c("yangzhou-b81d598e", "幸福蓝海国际影城扬州店", "扬州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城扬州IMAX店",
    "幸福蓝海国际影城三盛广场扬州店",
    "三盛广场幸福蓝海国际影城扬州店",
    "幸福蓝海国际影城扬州",
  ]),
  c("yangzhou-8571f214", "幸福蓝海国际影城江都佳源店", "扬州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城江都佳源IMAX店",
    "幸福蓝海国际影城佳源",
    "幸福蓝海国际影城扬州佳源店",
    "扬州佳源幸福蓝海国际影城",
    "幸福蓝海国际影城扬州佳源",
    "幸福蓝海国际影城江都佳源",
  ]),
  c("yangzhou-c174350a", "幸福蓝海国际影城高邮红星店", "扬州", "中国", [], "chain", [
    "幸福蓝海国际影城红星",
    "幸福蓝海国际影城扬州红星店",
    "扬州红星幸福蓝海国际影城",
    "幸福蓝海国际影城扬州红星",
    "幸福蓝海国际影城高邮红星",
  ]),
  c("yangzhou-bbf686a0", "星轶STARX影城邗江吾悦广场店", "扬州", "中国", ["IMAX"], "chain", [
    "星轶STARX影城邗江吾悦广场IMAX店",
    "星轶STARX影城邗江吾悦",
    "星轶STARX影城扬州邗江吾悦店",
    "扬州邗江吾悦星轶STARX影城",
    "星轶STARX影城扬州邗江吾悦",
    "星轶STARX影城邗江吾悦广场",
  ]),
  c("yangzhou-2b1e0cfb", "星轶STARX影城高邮吾悦广场店", "扬州", "中国", [], "chain", [
    "星轶STARX影城吾悦",
    "星轶STARX影城扬州吾悦店",
    "扬州吾悦星轶STARX影城",
    "星轶STARX影城扬州吾悦",
    "星轶STARX影城高邮吾悦广场",
  ]),
  c("yangzhou-d1230e7d", "横店SM扬州城市广场店", "扬州", "中国", ["IMAX激光"], "chain", [
    "横店SM扬州城市广场IMAX激光店",
    "横店sm扬州城市",
    "横店电影城扬州sm扬州城市店",
    "扬州sm扬州城市横店",
    "横店扬州sm扬州城市",
    "横店SM扬州城市广场",
  ]),
  c("yangzhou-25cd82c8", "金逸影城力宝店", "扬州", "中国", [], "chain", [
    "金逸影城力宝",
    "金逸影城扬州力宝店",
    "扬州力宝金逸影城",
    "金逸影城扬州力宝",
  ]),
  c("yangzhou-5a370873", "金逸影城明发商业广场店", "扬州", "中国", [], "chain", [
    "金逸影城广陵明发商业广场店",
    "广陵金逸影城明发商业广场店",
    "金逸影城明发商业",
    "金逸影城扬州明发商业店",
    "扬州明发商业金逸影城",
    "金逸影城扬州明发商业",
    "金逸影城明发商业广场",
  ]),
  /* 江苏省 · 无锡 */
  c("wuxi-df0721b9", "CGV影城盛岸店", "无锡", "中国", [], "chain", [
    "CGV影城惠山盛岸店",
    "惠山CGV影城盛岸店",
    "CGV影城盛岸",
    "CGV影城无锡盛岸店",
    "无锡盛岸CGV影城",
    "CGV影城无锡盛岸",
  ]),
  c("wuxi-11f02c8d", "万象影城滨湖万象汇店", "无锡", "中国", [], "chain", [
    "万象影城滨湖万象",
    "万象影城无锡滨湖万象店",
    "无锡滨湖万象万象影城",
    "万象影城无锡滨湖万象",
    "万象影城滨湖万象汇",
  ]),
  c("wuxi-17c45e00", "万达影城宜兴广场店", "无锡", "中国", ["IMAX"], "chain", [
    "万达影城宜兴广场IMAX店",
    "万达影城宜兴广场",
  ]),
  c("wuxi-6d757a00", "万达影城惠山万达广场店", "无锡", "中国", ["IMAX"], "chain", [
    "万达影城惠山万达广场IMAX店",
    "万达影城惠山",
    "万达影城无锡惠山店",
    "无锡惠山万达影城",
    "万达影城无锡惠山",
    "万达影城惠山万达广场",
  ]),
  c("wuxi-9d177388", "万达影城新吴万达广场店", "无锡", "中国", [], "chain", [
    "万达影城新吴",
    "万达影城无锡新吴店",
    "无锡新吴万达影城",
    "万达影城无锡新吴",
    "万达影城新吴万达广场",
  ]),
  c("wuxi-d34a8fbf", "万达影城江阴广场店", "无锡", "中国", [], "chain", ["万达影城江阴广场"]),
  c("wuxi-713e863b", "万达影城滨湖万达广场店", "无锡", "中国", [], "chain", [
    "万达影城滨湖",
    "万达影城无锡滨湖店",
    "无锡滨湖万达影城",
    "万达影城无锡滨湖",
    "万达影城滨湖万达广场",
  ]),
  c("wuxi-5b305566", "万达影城茂业广场店", "无锡", "中国", [], "chain", [
    "万达影城茂业",
    "万达影城无锡茂业店",
    "无锡茂业万达影城",
    "万达影城无锡茂业",
    "万达影城茂业广场",
  ]),
  c("wuxi-a6d7359d", "万达影城融创茂店", "无锡", "中国", ["IMAX"], "chain", [
    "万达影城融创茂",
    "万达影城无锡融创茂店",
    "无锡融创茂万达影城",
    "万达影城无锡融创茂",
  ]),
  c("wuxi-ad03f5cb", "大世界影城中山路店", "无锡", "中国", [], "chain", [
    "大世界中山路",
    "中山路店影城",
  ]),
  c("wuxi-86ced809", "大世界影城京东店", "无锡", "中国", [], "chain", [
    "京东影院",
    "大世界京东",
    "京东",
  ]),
  c("wuxi-c41d72fd", "大世界影城博大店", "无锡", "中国", [], "chain", [
    "大世界博大",
    "博大店影城",
  ]),
  c("wuxi-37608ec4", "和平电影院书院弄店", "无锡", "中国", [], "chain", []),
  c("wuxi-35a0a780", "大地影院江阴新桥乐高美店", "无锡", "中国", [], "chain", [
    "大地影院新桥乐高美",
    "大地影院无锡新桥乐高美店",
    "无锡新桥乐高美大地影院",
    "大地影院无锡新桥乐高美",
    "大地影院江阴新桥乐高美",
  ]),
  c("wuxi-924ffa30", "大地影院锡山润发店", "无锡", "中国", [], "chain", [
    "大地影院锡山润发",
    "大地影院无锡锡山润发店",
    "无锡锡山润发大地影院",
    "大地影院无锡锡山润发",
  ]),
  c("wuxi-141e87b5", "大世界影城大悦城店", "无锡", "中国", ["IMAX激光"], "chain", [
    "大世界大悦城",
    "大悦城IMAX激光店",
    "大悦城店影城",
  ]),
  c("wuxi-db1222cc", "幸福蓝海国际影城崇安寺店", "无锡", "中国", [], "chain", [
    "幸福蓝海国际影城崇安寺",
    "幸福蓝海国际影城无锡崇安寺店",
    "无锡崇安寺幸福蓝海国际影城",
    "幸福蓝海国际影城无锡崇安寺",
  ]),
  c("wuxi-81e71331", "幸福蓝海国际影城江阴月城店", "无锡", "中国", [], "chain", ["幸福蓝海国际影城江阴月城"]),
  c("wuxi-7212a5c6", "幸福蓝海国际影城江阴环城南路店", "无锡", "中国", [], "chain", [
    "幸福蓝海国际影城环城南",
    "幸福蓝海国际影城无锡环城南店",
    "无锡环城南幸福蓝海国际影城",
    "幸福蓝海国际影城无锡环城南",
    "幸福蓝海国际影城江阴环城南路",
  ]),
  c("wuxi-450050cd", "幸福蓝海国际影城金太湖店", "无锡", "中国", [], "chain", [
    "幸福蓝海国际影城金太湖",
    "幸福蓝海国际影城无锡金太湖店",
    "无锡金太湖幸福蓝海国际影城",
    "幸福蓝海国际影城无锡金太湖",
  ]),
  c("wuxi-e89292fa", "大世界影城梅里古镇店", "无锡", "中国", [], "chain", [
    "梅里古镇影院",
    "大世界梅里古镇",
    "梅里古镇",
  ]),
  c("wuxi-cd06bf10", "横店电影城居然之家店", "无锡", "中国", [], "chain", [
    "横店电影城居然之家",
    "横店电影城无锡居然之家店",
    "无锡居然之家横店电影城",
    "横店电影城无锡居然之家",
  ]),
  c("wuxi-5dcb468a", "横店电影城星叶店", "无锡", "中国", [], "chain", [
    "横店电影城星叶",
    "横店电影城无锡星叶店",
    "无锡星叶横店电影城",
    "横店电影城无锡星叶",
  ]),
  c("wuxi-e8d19e63", "橙天嘉禾影城万象城店", "无锡", "中国", ["IMAX"], "chain", [
    "橙天嘉禾IMAX万象城店",
    "橙天嘉禾影城万象",
    "橙天嘉禾影城无锡万象店",
    "无锡万象橙天嘉禾影城",
    "橙天嘉禾影城无锡万象",
    "橙天嘉禾影城万象城",
  ]),
  c("wuxi-eea860a3", "橙天嘉禾影城新之城店", "无锡", "中国", [], "chain", [
    "橙天嘉禾影城新之",
    "橙天嘉禾影城无锡新之店",
    "无锡新之橙天嘉禾影城",
    "橙天嘉禾影城无锡新之",
    "橙天嘉禾影城新之城",
  ]),
  c("wuxi-2f64cb41", "海岸影城海岸城店", "无锡", "中国", [], "chain", [
    "海岸影城海岸",
    "海岸影城无锡海岸店",
    "无锡海岸海岸影城",
    "海岸影城无锡海岸",
    "海岸影城海岸城",
  ]),
  c("wuxi-4d21b133", "百美汇影城恒隆广场店", "无锡", "中国", ["LUXE"], "chain", [
    "百美汇LUXE恒隆广场店",
    "百美汇影城恒隆",
    "百美汇影城无锡恒隆店",
    "无锡恒隆百美汇影城",
    "百美汇影城无锡恒隆",
    "百美汇影城恒隆广场",
  ]),
  c("wuxi-72d311f7", "红星电影世界宜兴现代生活广场店", "无锡", "中国", [], "chain", [
    "红星电影世界现代生活",
    "红星电影世界无锡现代生活店",
    "无锡现代生活红星电影世界",
    "红星电影世界无锡现代生活",
    "红星电影世界宜兴现代生活广场",
  ]),
  c("wuxi-4c68c174", "美嘉欢乐影城江阴城店", "无锡", "中国", ["IMAX"], "chain", [
    "美嘉欢乐影城江阴城IMAX店",
    "美嘉欢乐影城江阴城",
  ]),
  c("wuxi-ef4aa9fa", "耀莱成龙影城智慧路店", "无锡", "中国", [], "chain", [
    "耀莱成龙影城智慧",
    "耀莱成龙影城无锡智慧店",
    "无锡智慧耀莱成龙影城",
    "耀莱成龙影城无锡智慧",
    "耀莱成龙影城智慧路",
  ]),
  c("wuxi-b43bb0a4", "苏宁影城宜兴解放东路店", "无锡", "中国", [], "chain", [
    "苏宁影城解放东",
    "苏宁影城无锡解放东店",
    "无锡解放东苏宁影城",
    "苏宁影城无锡解放东",
    "苏宁影城宜兴解放东路",
  ]),
  c("wuxi-cfbfce88", "苏宁影城苏宁广场店", "无锡", "中国", [], "chain", [
    "苏宁影城苏宁",
    "苏宁影城无锡苏宁店",
    "无锡苏宁苏宁影城",
    "苏宁影城无锡苏宁",
    "苏宁影城苏宁广场",
  ]),
  c("wuxi-49820493", "金逸影城方圆荟店", "无锡", "中国", ["IMAX"], "chain", [
    "金逸影城方圆荟IMAX店",
    "金逸影城方圆荟",
    "金逸影城无锡方圆荟店",
    "无锡方圆荟金逸影城",
    "金逸影城无锡方圆荟",
  ]),
  /* 江苏省 · 泰州 */
  c("taizhou-d87c01a5", "CGV影城靖江印象城店", "泰州", "中国", ["IMAX激光"], "chain", [
    "CGV影城靖江印象城IMAX激光店",
    "CGV影城印象",
    "CGV影城泰州印象店",
    "泰州印象CGV影城",
    "CGV影城泰州印象",
    "CGV影城靖江印象城",
  ]),
  c("taizhou-d31ee1ef", "万达影城兴化广场店", "泰州", "中国", [], "chain", ["万达影城兴化广场"]),
  c("taizhou-3ed7eff7", "万达影城广场店", "泰州", "中国", ["IMAX"], "chain", [
    "万达影城广场IMAX店",
    "万达影城海陵广场店",
    "海陵万达影城广场店",
    "万达影城广场",
  ]),
  c("taizhou-8a1688d4", "万达影城泰兴广场店", "泰州", "中国", [], "chain", ["万达影城泰兴广场"]),
  c("taizhou-e5181caf", "大地影院世纪新城店", "泰州", "中国", [], "chain", [
    "大地影院海陵世纪新城店",
    "海陵大地影院世纪新城店",
    "大地影院世纪新",
    "大地影院泰州世纪新店",
    "泰州世纪新大地影院",
    "大地影院泰州世纪新",
    "大地影院世纪新城",
  ]),
  c("taizhou-86a57c90", "幸福蓝海国际影城兴化海德店", "泰州", "中国", [], "chain", [
    "幸福蓝海国际影城海德",
    "幸福蓝海国际影城泰州海德店",
    "泰州海德幸福蓝海国际影城",
    "幸福蓝海国际影城泰州海德",
    "幸福蓝海国际影城兴化海德",
  ]),
  c("taizhou-b10318e0", "幸福蓝海国际影城姜堰大洋店", "泰州", "中国", [], "chain", [
    "幸福蓝海国际影城大洋",
    "幸福蓝海国际影城泰州大洋店",
    "泰州大洋幸福蓝海国际影城",
    "幸福蓝海国际影城泰州大洋",
    "幸福蓝海国际影城姜堰大洋",
  ]),
  c("taizhou-fccec65d", "幸福蓝海国际影城泰兴海蓝等店", "泰州", "中国", [], "chain", [
    "幸福蓝海国际影城海蓝等",
    "幸福蓝海国际影城泰州海蓝等店",
    "泰州海蓝等幸福蓝海国际影城",
    "幸福蓝海国际影城泰州海蓝等",
    "幸福蓝海国际影城泰兴海蓝等",
  ]),
  c("taizhou-91418492", "幸福蓝海国际影城阳光天地店", "泰州", "中国", [], "chain", [
    "幸福蓝海国际影城阳光天地",
    "幸福蓝海国际影城泰州阳光天地店",
    "泰州阳光天地幸福蓝海国际影城",
    "幸福蓝海国际影城泰州阳光天地",
  ]),
  c("taizhou-f238bbd9", "幸福蓝海国际影城靖江永澄店", "泰州", "中国", [], "chain", [
    "幸福蓝海国际影城永澄",
    "幸福蓝海国际影城泰州永澄店",
    "泰州永澄幸福蓝海国际影城",
    "幸福蓝海国际影城泰州永澄",
    "幸福蓝海国际影城靖江永澄",
  ]),
  c("taizhou-7c2132e1", "幸福蓝海国际影城高港中广店", "泰州", "中国", [], "chain", [
    "幸福蓝海国际影城高港中广",
    "幸福蓝海国际影城泰州高港中广店",
    "泰州高港中广幸福蓝海国际影城",
    "幸福蓝海国际影城泰州高港中广",
  ]),
  c("taizhou-fa2da481", "星轶STARX影城泰兴吾悦广场店", "泰州", "中国", ["IMAX"], "chain", [
    "星轶STARX影城泰兴吾悦广场IMAX店",
    "星轶STARX影城兴化吾悦广场店",
    "星轶STARX影城吾悦",
    "星轶STARX影城泰州吾悦店",
    "泰州吾悦星轶STARX影城",
    "星轶STARX影城泰州吾悦",
    "星轶STARX影城泰兴吾悦广场",
  ]),
  c("taizhou-2a45703b", "横店电影城金鹰天地店", "泰州", "中国", [], "chain", [
    "横店电影城金鹰天地",
    "横店电影城泰州金鹰天地店",
    "泰州金鹰天地横店电影城",
    "横店电影城泰州金鹰天地",
  ]),
  c("taizhou-91f0e583", "润晖影城靖江影城", "泰州", "中国", [], "chain", []),
  c("taizhou-f76e4549", "苏艺影城", "泰州", "中国", [], "chain", ["海陵医药城"]),
  c("taizhou-3e231afb", "金逸影城姜堰店", "泰州", "中国", ["IMAX"], "chain", [
    "金逸影城姜堰IMAX店",
    "金逸影城姜堰",
  ]),
  /* 江苏省 · 淮安 */
  c("huaian-49851b28", "万达影城九升购物中心店", "淮安", "中国", [], "chain", [
    "万达影城九升购物",
    "万达影城淮安九升购物店",
    "淮安九升购物万达影城",
    "万达影城淮安九升购物",
    "万达影城九升购物中心",
  ]),
  c("huaian-af6b6133", "万达影城楚州万达广场店", "淮安", "中国", [], "chain", [
    "万达影城楚州",
    "万达影城淮安楚州店",
    "淮安楚州万达影城",
    "万达影城淮安楚州",
    "万达影城楚州万达广场",
  ]),
  c("huaian-1f36d977", "万达影城水渡口万达广场店", "淮安", "中国", ["IMAX激光"], "chain", [
    "万达影城水渡口万达广场IMAX激光店",
    "万达影城水渡口",
    "万达影城淮安水渡口店",
    "淮安水渡口万达影城",
    "万达影城淮安水渡口",
    "万达影城水渡口万达广场",
  ]),
  c("huaian-fc5da9b2", "万达影城淮安广场店", "淮安", "中国", ["IMAX"], "chain", [
    "万达影城淮安广场IMAX店",
    "万达影城清江浦淮安广场店",
    "清江浦万达影城淮安广场店",
    "万达影城淮安广场",
  ]),
  c("huaian-12675fee", "万达影城玖珑汇广场店", "淮安", "中国", ["IMAX"], "chain", [
    "万达影城玖珑汇广场IMAX店",
    "万达影城玖珑",
    "万达影城淮安玖珑店",
    "淮安玖珑万达影城",
    "万达影城淮安玖珑",
    "万达影城玖珑汇广场",
  ]),
  c("huaian-3cc51e80", "工人联合影城", "淮安", "中国", [], "chain", ["工人联合"]),
  c("huaian-9245e8fb", "左岸国际影城亿丰时代广场店", "淮安", "中国", [], "chain", [
    "左岸国际影城亿丰时代",
    "左岸国际影城淮安亿丰时代店",
    "淮安亿丰时代左岸国际影城",
    "左岸国际影城淮安亿丰时代",
    "左岸国际影城亿丰时代广场",
  ]),
  c("huaian-d854e5a4", "幸福蓝海国际影城洪泽老子山店", "淮安", "中国", [], "chain", [
    "幸福蓝海国际影城老子山",
    "幸福蓝海国际影城淮安老子山店",
    "淮安老子山幸福蓝海国际影城",
    "幸福蓝海国际影城淮安老子山",
    "幸福蓝海国际影城洪泽老子山",
  ]),
  c("huaian-35de0101", "幸福蓝海国际影城涟水店", "淮安", "中国", [], "chain", ["幸福蓝海国际影城涟水"]),
  c("huaian-713972ef", "幸福蓝海国际影城淮阴利群时代店", "淮安", "中国", [], "chain", [
    "幸福蓝海国际影城淮阴利群时代",
    "幸福蓝海国际影城淮安淮阴利群时代店",
    "淮安淮阴利群时代幸福蓝海国际影城",
    "幸福蓝海国际影城淮安淮阴利群时代",
  ]),
  c("huaian-e65e96a9", "幸福蓝海国际影城盱眙中央商场店", "淮安", "中国", [], "chain", [
    "幸福蓝海国际影城中央",
    "幸福蓝海国际影城淮安中央店",
    "淮安中央幸福蓝海国际影城",
    "幸福蓝海国际影城淮安中央",
    "幸福蓝海国际影城盱眙中央商场",
  ]),
  c("huaian-15d9ff2c", "幸福蓝海国际影城金圆幸福城店", "淮安", "中国", [], "chain", [
    "幸福蓝海国际影城金圆幸福",
    "幸福蓝海国际影城淮安金圆幸福店",
    "淮安金圆幸福幸福蓝海国际影城",
    "幸福蓝海国际影城淮安金圆幸福",
    "幸福蓝海国际影城金圆幸福城",
  ]),
  c("huaian-a9668600", "幸福蓝海国际影城金湖银涂店", "淮安", "中国", [], "chain", [
    "幸福蓝海国际影城银涂",
    "幸福蓝海国际影城淮安银涂店",
    "淮安银涂幸福蓝海国际影城",
    "幸福蓝海国际影城淮安银涂",
    "幸福蓝海国际影城金湖银涂",
  ]),
  c("huaian-62ca6c29", "幸福蓝海国际影城马坝店", "淮安", "中国", [], "chain", [
    "幸福蓝海国际影城马坝",
    "幸福蓝海国际影城淮安马坝店",
    "淮安马坝幸福蓝海国际影城",
    "幸福蓝海国际影城淮安马坝",
  ]),
  c("huaian-f289b594", "星轶STARX吾悦广场店", "淮安", "中国", [], "chain", [
    "星轶STARX影城淮安区广场店",
    "淮安区星轶STARX吾悦广场店",
    "星轶starx吾悦",
    "星轶STARX影城淮安starx吾悦店",
    "淮安starx吾悦星轶",
    "星轶淮安starx吾悦",
    "星轶STARX吾悦广场",
  ]),
  c("huaian-edd04288", "星轶STARX影城涟水吾悦广场店", "淮安", "中国", [], "chain", [
    "星轶STARX影城吾悦",
    "星轶STARX影城淮安吾悦店",
    "淮安吾悦星轶STARX影城",
    "星轶STARX影城淮安吾悦",
    "星轶STARX影城涟水吾悦广场",
  ]),
  c("huaian-384f93b4", "横店电影城盱眙苏宁生活广场店", "淮安", "中国", [], "chain", [
    "横店电影城苏宁生活",
    "横店电影城淮安苏宁生活店",
    "淮安苏宁生活横店电影城",
    "横店电影城淮安苏宁生活",
    "横店电影城盱眙苏宁生活广场",
  ]),
  c("huaian-b955fdf3", "环球之星影城", "淮安", "中国", [], "chain", [
    "环球之星激光影城",
    "环球之星影城涟水",
    "涟水环球之星影城",
  ]),
  c("huaian-6309176c", "盱眙五洲国际影城广场店", "淮安", "中国", [], "chain", ["万达影城盱眙五洲国际广场店"]),
  c("huaian-d4151c74", "苏宁影城金湖人民路店", "淮安", "中国", [], "chain", [
    "苏宁影城人民",
    "苏宁影城淮安人民店",
    "淮安人民苏宁影城",
    "苏宁影城淮安人民",
    "苏宁影城金湖人民路",
  ]),
  c("huaian-d8bdb9dc", "魔影影城金地商业广场店", "淮安", "中国", [], "chain", [
    "魔影影城金地商业",
    "魔影影城淮安金地商业店",
    "淮安金地商业魔影影城",
    "魔影影城淮安金地商业",
    "魔影影城金地商业广场",
  ]),
  /* 江苏省 · 盐城 */
  c("yancheng-3532e4b1", "CGV影城中南城店", "盐城", "中国", ["IMAX"], "chain", [
    "CGV影城中南城IMAX店",
    "CGV影城中南",
    "CGV影城盐城中南店",
    "盐城中南CGV影城",
    "CGV影城盐城中南",
    "CGV影城中南城",
  ]),
  c("yancheng-3ad4da17", "万达影城广场店", "盐城", "中国", ["IMAX"], "chain", [
    "万达影城广场IMAX店",
    "万达影城盐都广场店",
    "盐都万达影城广场店",
    "万达影城广场",
  ]),
  c("yancheng-447753fd", "万达影城滨海店", "盐城", "中国", [], "chain", ["万达影城滨海"]),
  c("yancheng-7d768105", "上影国际影城东台店", "盐城", "中国", [], "chain", ["上影国际影城东台"]),
  c("yancheng-a7a1d09c", "城东永乐国际影城", "盐城", "中国", [], "chain", [
    "东台城东永乐国际影城",
    "城东永乐国际",
  ]),
  c("yancheng-548993e6", "大丰电影院", "盐城", "中国", [], "chain", ["大丰"]),
  c("yancheng-6ea0825d", "大地影城", "盐城", "中国", [], "chain", []),
  c("yancheng-95bbe92e", "奥斯卡国际影城终极店", "盐城", "中国", [], "chain", [
    "奥斯卡国际影城4K激光终极巨幕店",
    "奥斯卡国际影城终极",
    "奥斯卡国际影城盐城终极店",
    "盐城终极奥斯卡国际影城",
    "奥斯卡国际影城盐城终极",
  ]),
  c("yancheng-55deb785", "射阳渔港数字影城", "盐城", "中国", [], "chain", ["射阳渔港数字"]),
  c("yancheng-eaaa83cb", "幸福蓝海国际影城东台中南店", "盐城", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城东台中南IMAX店",
    "幸福蓝海国际影城中南",
    "幸福蓝海国际影城盐城中南店",
    "盐城中南幸福蓝海国际影城",
    "幸福蓝海国际影城盐城中南",
    "幸福蓝海国际影城东台中南",
  ]),
  c("yancheng-6180cabd", "幸福蓝海国际影城东台德润店", "盐城", "中国", [], "chain", [
    "幸福蓝海国际影城德润",
    "幸福蓝海国际影城盐城德润店",
    "盐城德润幸福蓝海国际影城",
    "幸福蓝海国际影城盐城德润",
    "幸福蓝海国际影城东台德润",
  ]),
  c("yancheng-54657806", "幸福蓝海国际影城响水润生店", "盐城", "中国", [], "chain", [
    "幸福蓝海国际影城润生",
    "幸福蓝海国际影城盐城润生店",
    "盐城润生幸福蓝海国际影城",
    "幸福蓝海国际影城盐城润生",
    "幸福蓝海国际影城响水润生",
  ]),
  c("yancheng-19b346c9", "幸福蓝海国际影城大丰白驹镇店", "盐城", "中国", [], "chain", [
    "幸福蓝海国际影城白驹镇",
    "幸福蓝海国际影城盐城白驹镇店",
    "盐城白驹镇幸福蓝海国际影城",
    "幸福蓝海国际影城盐城白驹镇",
    "幸福蓝海国际影城大丰白驹镇",
  ]),
  c("yancheng-5b118401", "幸福蓝海国际影城射阳新城大道店", "盐城", "中国", [], "chain", [
    "幸福蓝海国际影城新城大道",
    "幸福蓝海国际影城盐城新城大道店",
    "盐城新城大道幸福蓝海国际影城",
    "幸福蓝海国际影城盐城新城大道",
    "幸福蓝海国际影城射阳新城大道",
  ]),
  c("yancheng-db86c9d6", "幸福蓝海国际影城悦达889店", "盐城", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城悦达889 IMAX店",
    "幸福蓝海国际影城亭湖悦达889店",
    "亭湖幸福蓝海国际影城悦达889店",
    "幸福蓝海国际影城悦达889",
    "幸福蓝海国际影城盐城悦达889店",
    "盐城悦达889幸福蓝海国际影城",
    "幸福蓝海国际影城盐城悦达889",
  ]),
  c("yancheng-ba3d03b4", "幸福蓝海国际影城滨海八滩店", "盐城", "中国", [], "chain", [
    "幸福蓝海国际影城八滩",
    "幸福蓝海国际影城盐城八滩店",
    "盐城八滩幸福蓝海国际影城",
    "幸福蓝海国际影城盐城八滩",
    "幸福蓝海国际影城滨海八滩",
  ]),
  c("yancheng-74b15e87", "幸福蓝海国际影城聚龙湖店", "盐城", "中国", [], "chain", [
    "盐都文化艺术中心",
    "幸福蓝海国际影城聚龙湖",
    "幸福蓝海国际影城盐城聚龙湖店",
    "盐城聚龙湖幸福蓝海国际影城",
    "幸福蓝海国际影城盐城聚龙湖",
  ]),
  c("yancheng-eb339e8b", "幸福蓝海国际影城阜宁万成达店", "盐城", "中国", [], "chain", [
    "幸福蓝海国际影城万成达",
    "幸福蓝海国际影城盐城万成达店",
    "盐城万成达幸福蓝海国际影城",
    "幸福蓝海国际影城盐城万成达",
    "幸福蓝海国际影城阜宁万成达",
  ]),
  c("yancheng-0caee29c", "新港数字影城", "盐城", "中国", [], "chain", ["新港数字"]),
  c("yancheng-90ce4c46", "星轶STARX影城大丰吾悦广场店", "盐城", "中国", [], "chain", [
    "星轶STARX影城吾悦",
    "星轶STARX影城盐城吾悦店",
    "盐城吾悦星轶STARX影城",
    "星轶STARX影城盐城吾悦",
    "星轶STARX影城大丰吾悦广场",
  ]),
  c("yancheng-061c08e9", "横店电影城先锋岛店", "盐城", "中国", [], "chain", [
    "横店电影城先锋岛",
    "横店电影城盐城先锋岛店",
    "盐城先锋岛横店电影城",
    "横店电影城盐城先锋岛",
  ]),
  c("yancheng-3e3c96d6", "横店电影城宝龙店", "盐城", "中国", [], "chain", [
    "横店电影城宝龙",
    "横店电影城盐城宝龙店",
    "盐城宝龙横店电影城",
    "横店电影城盐城宝龙",
  ]),
  c("yancheng-d9c8495b", "横店电影城建湖店", "盐城", "中国", [], "chain", ["横店电影城建湖"]),
  c("yancheng-3e625887", "盐城人民剧场影城", "盐城", "中国", [], "chain", ["盐城人民剧场"]),
  /* 江苏省 · 苏州 */
  c("suzhou-f0de9511", "CGV影城昆山昆城广场店", "苏州", "中国", [], "chain", ["CGV影城昆山昆城广场"]),
  c("suzhou-8eef042d", "CGV影城昆山永旺店", "苏州", "中国", [], "chain", [
    "CGV影城常熟永旺店",
    "CGV影城永旺",
    "CGV影城苏州永旺店",
    "苏州永旺CGV影城",
    "CGV影城苏州永旺",
    "CGV影城昆山永旺",
  ]),
  c("suzhou-adc55ddc", "SFC上影国际影城吴江汾湖店", "苏州", "中国", [], "chain", [
    "SFC上影影城国际吴江汾湖店",
    "SFC上影国际影城汾湖",
    "SFC上影国际影城苏州汾湖店",
    "苏州汾湖SFC上影国际影城",
    "SFC上影国际影城苏州汾湖",
    "SFC上影国际影城吴江汾湖",
  ]),
  c("suzhou-5a99c8df", "UME影城金鸡湖店", "苏州", "中国", [], "chain", [
    "UME影城金鸡湖",
    "UME影城苏州金鸡湖店",
    "苏州金鸡湖UME影城",
    "UME影城苏州金鸡湖",
  ]),
  c("suzhou-3a663242", "万象影城吴江汇店", "苏州", "中国", [], "chain", ["万象影城吴江汇"]),
  c("suzhou-db3c3716", "万达影城SM广场店", "苏州", "中国", [], "chain", [
    "万达影城sm",
    "万达影城苏州sm店",
    "苏州sm万达影城",
    "万达影城苏州sm",
    "万达影城SM广场",
  ]),
  c("suzhou-3df042b0", "万达影城世茂广场店", "苏州", "中国", [], "chain", [
    "万达影城世茂",
    "万达影城苏州世茂店",
    "苏州世茂万达影城",
    "万达影城苏州世茂",
    "万达影城世茂广场",
  ]),
  c("suzhou-59e47f63", "万达影城吴中万达广场店", "苏州", "中国", ["IMAX"], "chain", [
    "万达影城吴中万达广场IMAX店",
    "万达影城吴中",
    "万达影城苏州吴中店",
    "苏州吴中万达影城",
    "万达影城苏州吴中",
    "万达影城吴中万达广场",
  ]),
  c("suzhou-6ef574e4", "万达影城太仓广场店", "苏州", "中国", [], "chain", ["万达影城太仓广场"]),
  c("suzhou-2d4f9d0f", "万达影城奥体中心店", "苏州", "中国", ["IMAX"], "chain", [
    "万达影城奥体中心IMAX店",
    "万达影城奥体",
    "万达影城苏州奥体店",
    "苏州奥体万达影城",
    "万达影城苏州奥体",
    "万达影城奥体中心",
  ]),
  c("suzhou-937c8e77", "万达影城常熟广场店", "苏州", "中国", [], "chain", ["万达影城常熟广场"]),
  c("suzhou-749b84ef", "万达影城平江万达广场店", "苏州", "中国", ["IMAX"], "chain", [
    "万达影城平江万达广场IMAX店",
    "万达影城平江",
    "万达影城苏州平江店",
    "苏州平江万达影城",
    "万达影城苏州平江",
    "万达影城平江万达广场",
  ]),
  c("suzhou-1859be96", "万达影城张家港广场店", "苏州", "中国", [], "chain", ["万达影城张家港广场"]),
  c("suzhou-84995d20", "万达影城新湖广场店", "苏州", "中国", ["IMAX"], "chain", [
    "万达影城新湖广场IMAX店",
    "万达影城吴江新湖广场店",
    "吴江万达影城新湖广场店",
    "万达影城新湖",
    "万达影城苏州新湖店",
    "苏州新湖万达影城",
    "万达影城苏州新湖",
    "万达影城新湖广场",
  ]),
  c("suzhou-bfc7f956", "万达影城昆山广场店", "苏州", "中国", [], "chain", ["万达影城昆山广场"]),
  c("suzhou-47bf1d99", "万达影城昆山经开万达广场店", "苏州", "中国", [], "chain", [
    "万达影城经开",
    "万达影城苏州经开店",
    "苏州经开万达影城",
    "万达影城苏州经开",
    "万达影城昆山经开万达广场",
  ]),
  c("suzhou-0bf87ca1", "万达影城星光耀广场店", "苏州", "中国", [], "chain", [
    "万达影城星光耀",
    "万达影城苏州星光耀店",
    "苏州星光耀万达影城",
    "万达影城苏州星光耀",
    "万达影城星光耀广场",
  ]),
  c("suzhou-b8f03355", "万达影城美京广场店", "苏州", "中国", [], "chain", [
    "万达影城相城美京广场店",
    "相城万达影城美京广场店",
    "万达影城美京",
    "万达影城苏州美京店",
    "苏州美京万达影城",
    "万达影城苏州美京",
    "万达影城美京广场",
  ]),
  c("suzhou-68b180cf", "万达影城苏州广场店", "苏州", "中国", [], "chain", ["万达影城苏州广场"]),
  c("suzhou-8e4857e4", "上影国际影城常熟梅李店", "苏州", "中国", [], "chain", [
    "上影国际影城梅李",
    "上影国际影城苏州梅李店",
    "苏州梅李上影国际影城",
    "上影国际影城苏州梅李",
    "上影国际影城常熟梅李",
  ]),
  c("suzhou-918246a6", "几何影城观前街店", "苏州", "中国", [], "chain", ["姑苏几何影城观前街店"]),
  c("suzhou-92df1b86", "卢米埃影城华润万家店", "苏州", "中国", [], "chain", [
    "卢米埃影城园区华润万家店",
    "园区卢米埃影城华润万家店",
    "卢米埃影城华润万家",
    "卢米埃影城苏州华润万家店",
    "苏州华润万家卢米埃影城",
    "卢米埃影城苏州华润万家",
  ]),
  c("suzhou-f2031fb3", "卢米埃影城盛泽店", "苏州", "中国", [], "chain", [
    "卢米埃影城盛泽",
    "卢米埃影城苏州盛泽店",
    "苏州盛泽卢米埃影城",
    "卢米埃影城苏州盛泽",
  ]),
  c("suzhou-1b1fb934", "卢米埃影城金鹰店", "苏州", "中国", [], "chain", [
    "卢米埃影城高新金鹰店",
    "高新卢米埃影城金鹰店",
    "卢米埃影城昆山金鹰店",
    "卢米埃影城金鹰",
    "卢米埃影城苏州金鹰店",
    "苏州金鹰卢米埃影城",
    "卢米埃影城苏州金鹰",
  ]),
  c("suzhou-7bb41dff", "大地影院太仓五洋广场店", "苏州", "中国", [], "chain", [
    "大地影院五洋",
    "大地影院苏州五洋店",
    "苏州五洋大地影院",
    "大地影院苏州五洋",
    "大地影院太仓五洋广场",
  ]),
  c("suzhou-0e7c6e54", "幸福蓝海国际影城东山镇店", "苏州", "中国", [], "chain", [
    "幸福蓝海国际影城东山镇",
    "幸福蓝海国际影城苏州东山镇店",
    "苏州东山镇幸福蓝海国际影城",
    "幸福蓝海国际影城苏州东山镇",
  ]),
  c("suzhou-7164e234", "幸福蓝海国际影城凤凰广场店", "苏州", "中国", [], "chain", [
    "幸福蓝海国际影城凤凰",
    "幸福蓝海国际影城苏州凤凰店",
    "苏州凤凰幸福蓝海国际影城",
    "幸福蓝海国际影城苏州凤凰",
    "幸福蓝海国际影城凤凰广场",
  ]),
  c("suzhou-0f154074", "幸福蓝海国际影城双湖广场店", "苏州", "中国", [], "chain", [
    "幸福蓝海国际影城双湖",
    "幸福蓝海国际影城苏州双湖店",
    "苏州双湖幸福蓝海国际影城",
    "幸福蓝海国际影城苏州双湖",
    "幸福蓝海国际影城双湖广场",
  ]),
  c("suzhou-c9767a37", "幸福蓝海国际影城古里店", "苏州", "中国", [], "chain", [
    "幸福蓝海国际影城古里",
    "幸福蓝海国际影城苏州古里店",
    "苏州古里幸福蓝海国际影城",
    "幸福蓝海国际影城苏州古里",
  ]),
  c("suzhou-1f342e38", "幸福蓝海国际影城太仓华发广场店", "苏州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城太仓华发广场IMAX店",
    "幸福蓝海国际影城华发",
    "幸福蓝海国际影城苏州华发店",
    "苏州华发幸福蓝海国际影城",
    "幸福蓝海国际影城苏州华发",
    "幸福蓝海国际影城太仓华发广场",
  ]),
  c("suzhou-1f4bf7bf", "幸福蓝海国际影城常熟店", "苏州", "中国", [], "chain", ["幸福蓝海国际影城常熟"]),
  c("suzhou-e41fad00", "幸福蓝海国际影城张家港店", "苏州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城张家港IMAX店",
    "幸福蓝海国际影城张家港",
  ]),
  c("suzhou-aa0c19a5", "幸福蓝海国际影城文体中心店", "苏州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城文体中心IMAX店",
    "幸福蓝海国际影城文体",
    "幸福蓝海国际影城苏州文体店",
    "苏州文体幸福蓝海国际影城",
    "幸福蓝海国际影城苏州文体",
    "幸福蓝海国际影城文体中心",
  ]),
  c("suzhou-98f5a256", "幸福蓝海国际影城浒关店", "苏州", "中国", [], "chain", [
    "幸福蓝海国际影城浒关",
    "幸福蓝海国际影城苏州浒关店",
    "苏州浒关幸福蓝海国际影城",
    "幸福蓝海国际影城苏州浒关",
  ]),
  c("suzhou-a963524d", "幸福蓝海国际影城盛泽凤凰荟店", "苏州", "中国", [], "chain", [
    "幸福蓝海国际影城盛泽凤凰荟",
    "幸福蓝海国际影城苏州盛泽凤凰荟店",
    "苏州盛泽凤凰荟幸福蓝海国际影城",
    "幸福蓝海国际影城苏州盛泽凤凰荟",
  ]),
  c("suzhou-dccb491c", "幸福蓝海国际影城石路店", "苏州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城石路IMAX店",
    "幸福蓝海国际影城石路",
  ]),
  c("suzhou-991ba02e", "幸福蓝海国际影城绿宝店", "苏州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城绿宝IMAX店",
    "幸福蓝海国际影城绿宝",
    "幸福蓝海国际影城苏州绿宝店",
    "苏州绿宝幸福蓝海国际影城",
    "幸福蓝海国际影城苏州绿宝",
  ]),
  c("suzhou-224f4d06", "幸福蓝海国际影城高铁新城圆融店", "苏州", "中国", [], "chain", [
    "幸福蓝海国际影城高铁新城圆融",
    "幸福蓝海国际影城苏州高铁新城圆融店",
    "苏州高铁新城圆融幸福蓝海国际影城",
    "幸福蓝海国际影城苏州高铁新城圆融",
  ]),
  c("suzhou-c36c9612", "幸福蓝海国际影城黄埭店", "苏州", "中国", [], "chain", [
    "幸福蓝海国际影城黄埭",
    "幸福蓝海国际影城苏州黄埭店",
    "苏州黄埭幸福蓝海国际影城",
    "幸福蓝海国际影城苏州黄埭",
  ]),
  c("suzhou-99a539f4", "星轶STARX影城昆山吾悦广场店", "苏州", "中国", [], "chain", [
    "星轶STARX影城吾悦",
    "星轶STARX影城苏州吾悦店",
    "苏州吾悦星轶STARX影城",
    "星轶STARX影城苏州吾悦",
    "星轶STARX影城昆山吾悦广场",
  ]),
  c("suzhou-167b9d98", "橙天嘉禾影城印象城店", "苏州", "中国", [], "chain", [
    "橙天嘉禾影城园区印象城店",
    "园区橙天嘉禾影城印象城店",
    "橙天嘉禾影城印象",
    "橙天嘉禾影城苏州印象店",
    "苏州印象橙天嘉禾影城",
    "橙天嘉禾影城苏州印象",
    "橙天嘉禾影城印象城",
  ]),
  c("suzhou-bf3cb3bb", "独墅湖影剧院", "苏州", "中国", [], "independent", [
    "园区独墅湖影剧院",
    "独墅湖",
  ]),
  c("suzhou-1d89ed30", "苏州大光明影城", "苏州", "中国", [], "chain", ["苏州大光明"]),
  c("suzhou-144ce802", "苏艺影城东沙湖店", "苏州", "中国", [], "chain", [
    "苏艺影城东沙湖",
    "苏艺影城苏州东沙湖店",
    "苏州东沙湖苏艺影城",
    "苏艺影城苏州东沙湖",
  ]),
  c("suzhou-3465d1bf", "金逸影城亿象城店", "苏州", "中国", ["IMAX"], "chain", [
    "金逸影城亿象城IMAX店",
    "金逸影城亿象",
    "金逸影城苏州亿象店",
    "苏州亿象金逸影城",
    "金逸影城苏州亿象",
    "金逸影城亿象城",
  ]),
  c("suzhou-09ea69d9", "金逸影城影视中心店", "苏州", "中国", [], "chain", [
    "金逸影城影视",
    "金逸影城苏州影视店",
    "苏州影视金逸影城",
    "金逸影城苏州影视",
    "金逸影城影视中心",
  ]),
  c("suzhou-fe29a106", "金逸影城恒达中环百汇店", "苏州", "中国", [], "chain", [
    "金逸影城恒达中环百",
    "金逸影城苏州恒达中环百店",
    "苏州恒达中环百金逸影城",
    "金逸影城苏州恒达中环百",
    "金逸影城恒达中环百汇",
  ]),
  c("suzhou-0b13d6d9", "金逸影城文化宫店", "苏州", "中国", [], "chain", [
    "金逸影城文化宫",
    "金逸影城苏州文化宫店",
    "苏州文化宫金逸影城",
    "金逸影城苏州文化宫",
  ]),
  c("suzhou-4a678d35", "金逸影城永捷店", "苏州", "中国", [], "chain", [
    "金逸影城永捷",
    "金逸影城苏州永捷店",
    "苏州永捷金逸影城",
    "金逸影城苏州永捷",
  ]),
  c("suzhou-d82090bb", "金逸影城繁花中心店", "苏州", "中国", [], "chain", [
    "金逸影城相城繁花中心店",
    "相城金逸影城繁花中心店",
    "金逸影城繁花",
    "金逸影城苏州繁花店",
    "苏州繁花金逸影城",
    "金逸影城苏州繁花",
    "金逸影城繁花中心",
  ]),
  /* 江苏省 · 连云港 */
  c("lianyungang-140942d8", "Wanda万达广场店", "连云港", "中国", ["IMAX"], "chain", [
    "Wanda万达广场IMAX店",
    "海州Wanda万达广场店",
    "Wanda万达广场店影城",
  ]),
  c("lianyungang-e36959ad", "华艺国际影城利群广场店", "连云港", "中国", [], "chain", [
    "华艺国际影城利群",
    "华艺国际影城连云港利群店",
    "连云港利群华艺国际影城",
    "华艺国际影城连云港利群",
    "华艺国际影城利群广场",
  ]),
  c("lianyungang-fd9e9268", "幸福蓝海国际影城东海水晶城店", "连云港", "中国", [], "chain", [
    "幸福蓝海国际影城水晶",
    "幸福蓝海国际影城连云港水晶店",
    "连云港水晶幸福蓝海国际影城",
    "幸福蓝海国际影城连云港水晶",
    "幸福蓝海国际影城东海水晶城",
  ]),
  c("lianyungang-3d92fe8d", "幸福蓝海国际影城乐趴店", "连云港", "中国", [], "chain", [
    "幸福蓝海国际影城乐趴",
    "幸福蓝海国际影城连云港乐趴店",
    "连云港乐趴幸福蓝海国际影城",
    "幸福蓝海国际影城连云港乐趴",
  ]),
  c("lianyungang-e8f82ddd", "幸福蓝海国际影城温泉镇店", "连云港", "中国", [], "chain", [
    "幸福蓝海国际影城温泉镇",
    "幸福蓝海国际影城连云港温泉镇店",
    "连云港温泉镇幸福蓝海国际影城",
    "幸福蓝海国际影城连云港温泉镇",
  ]),
  c("lianyungang-1c5afad6", "幸福蓝海国际影城灌云店", "连云港", "中国", [], "chain", ["幸福蓝海国际影城灌云"]),
  c("lianyungang-8a8ad939", "幸福蓝海国际影城灌南堆沟港镇店", "连云港", "中国", [], "chain", [
    "幸福蓝海国际影城堆沟港镇",
    "幸福蓝海国际影城连云港堆沟港镇店",
    "连云港堆沟港镇幸福蓝海国际影城",
    "幸福蓝海国际影城连云港堆沟港镇",
    "幸福蓝海国际影城灌南堆沟港镇",
  ]),
  c("lianyungang-10cbd089", "幸福蓝海国际影城赣榆柘汪店", "连云港", "中国", [], "chain", [
    "幸福蓝海国际影城柘汪",
    "幸福蓝海国际影城连云港柘汪店",
    "连云港柘汪幸福蓝海国际影城",
    "幸福蓝海国际影城连云港柘汪",
    "幸福蓝海国际影城赣榆柘汪",
  ]),
  c("lianyungang-10b5d511", "星轶STARX影城市化路店", "连云港", "中国", [], "chain", [
    "星轶STARX影城市化",
    "星轶STARX影城连云港市化店",
    "连云港市化星轶STARX影城",
    "星轶STARX影城连云港市化",
    "星轶STARX影城市化路",
  ]),
  c("lianyungang-8dc5ca4d", "横店电影城苏宁广场店", "连云港", "中国", [], "chain", [
    "横店电影城海州苏宁广场店",
    "海州横店电影城苏宁广场店",
    "横店电影城苏宁",
    "横店电影城连云港苏宁店",
    "连云港苏宁横店电影城",
    "横店电影城连云港苏宁",
    "横店电影城苏宁广场",
  ]),
  c("lianyungang-fb3e47fd", "金逸影城家瑞宝店", "连云港", "中国", [], "chain", [
    "金逸影城家瑞宝MX4D店",
    "金逸影城家瑞宝",
    "金逸影城连云港家瑞宝店",
    "连云港家瑞宝金逸影城",
    "金逸影城连云港家瑞宝",
  ]),
  /* 江苏省 · 镇江 */
  c("zhenjiang-a101794f", "SFC上影国际影城商业城店", "镇江", "中国", [], "chain", [
    "SFC上影影城国际商业城店",
    "SFC上影国际影城商业",
    "SFC上影国际影城镇江商业店",
    "镇江商业SFC上影国际影城",
    "SFC上影国际影城镇江商业",
    "SFC上影国际影城商业城",
  ]),
  c("zhenjiang-32a9467f", "万达影城广场店", "镇江", "中国", ["IMAX", "4DX"], "chain", [
    "润州, 含4DX厅",
    "万达影城广场IMAX店",
    "万达影城广场",
  ]),
  c("zhenjiang-edaec1da", "万达影城美的广场Prime店", "镇江", "中国", [], "chain", [
    "润州悦然广场",
    "万达影城美的广场prime",
    "万达影城镇江美的广场prime店",
    "镇江美的广场prime万达影城",
    "万达影城镇江美的广场prime",
  ]),
  c("zhenjiang-e88a51a5", "上影国际影城沃得店", "镇江", "中国", [], "chain", [
    "上影国际影城沃得",
    "上影国际影城镇江沃得店",
    "镇江沃得上影国际影城",
    "上影国际影城镇江沃得",
  ]),
  c("zhenjiang-81c156ff", "中影国际影城丹阳眼镜城店", "镇江", "中国", ["中国巨幕"], "chain", [
    "中影国际影城眼镜",
    "中影国际影城镇江眼镜店",
    "镇江眼镜中影国际影城",
    "中影国际影城镇江眼镜",
    "中影国际影城丹阳眼镜城",
  ]),
  c("zhenjiang-13838338", "中影环球影城漫书城店", "镇江", "中国", [], "chain", [
    "中影环球漫书",
    "中影环球影城镇江漫书店",
    "镇江漫书中影环球",
    "中影环球镇江漫书",
    "中影环球影城漫书城",
  ]),
  c("zhenjiang-20e98d89", "九洲国际影城", "镇江", "中国", [], "chain", []),
  c("zhenjiang-dd9dcb68", "大地影院八佰伴店", "镇江", "中国", [], "chain", [
    "大地影院八佰伴",
    "大地影院镇江八佰伴店",
    "镇江八佰伴大地影院",
    "大地影院镇江八佰伴",
  ]),
  c("zhenjiang-3cf3f353", "大地影院大港店", "镇江", "中国", [], "chain", ["大地影院大港"]),
  c("zhenjiang-e8075529", "幸福蓝海国际影城丹阳八佰伴店", "镇江", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城丹阳八佰伴IMAX店",
    "幸福蓝海国际影城八佰伴",
    "幸福蓝海国际影城镇江八佰伴店",
    "镇江八佰伴幸福蓝海国际影城",
    "幸福蓝海国际影城镇江八佰伴",
    "幸福蓝海国际影城丹阳八佰伴",
  ]),
  c("zhenjiang-b269879b", "幸福蓝海国际影城丹阳御珑湾店", "镇江", "中国", [], "chain", [
    "幸福蓝海国际影城御珑",
    "幸福蓝海国际影城镇江御珑店",
    "镇江御珑幸福蓝海国际影城",
    "幸福蓝海国际影城镇江御珑",
    "幸福蓝海国际影城丹阳御珑湾",
  ]),
  c("zhenjiang-026c6b84", "幸福蓝海国际影城凤凰广场大卫茂店", "镇江", "中国", [], "chain", [
    "幸福蓝海国际影城凤凰广场大卫茂",
    "幸福蓝海国际影城镇江凤凰广场大卫茂店",
    "镇江凤凰广场大卫茂幸福蓝海国际影城",
    "幸福蓝海国际影城镇江凤凰广场大卫茂",
  ]),
  c("zhenjiang-65112d7e", "幸福蓝海国际影城句容后白店", "镇江", "中国", [], "chain", [
    "幸福蓝海国际影城后白",
    "幸福蓝海国际影城镇江后白店",
    "镇江后白幸福蓝海国际影城",
    "幸福蓝海国际影城镇江后白",
    "幸福蓝海国际影城句容后白",
  ]),
  c("zhenjiang-476217f0", "幸福蓝海国际影城天王镇店", "镇江", "中国", [], "chain", [
    "幸福蓝海国际影城天王镇",
    "幸福蓝海国际影城镇江天王镇店",
    "镇江天王镇幸福蓝海国际影城",
    "幸福蓝海国际影城镇江天王镇",
  ]),
  c("zhenjiang-b7269704", "幸福蓝海国际影城扬中店", "镇江", "中国", [], "chain", ["幸福蓝海国际影城扬中"]),
  c("zhenjiang-0cf32bc6", "幸福蓝海国际影城界牌东业店", "镇江", "中国", [], "chain", [
    "幸福蓝海国际影城界牌东业",
    "幸福蓝海国际影城镇江界牌东业店",
    "镇江界牌东业幸福蓝海国际影城",
    "幸福蓝海国际影城镇江界牌东业",
  ]),
  c("zhenjiang-035b5c89", "星轶STARX影城京口吾悦广场店", "镇江", "中国", ["IMAX"], "chain", [
    "星轶STARX影城京口吾悦广场IMAX店",
    "星轶STARX影城京口吾悦",
    "星轶STARX影城镇江京口吾悦店",
    "镇江京口吾悦星轶STARX影城",
    "星轶STARX影城镇江京口吾悦",
    "星轶STARX影城京口吾悦广场",
  ]),
  c("zhenjiang-c47c48b4", "星轶STARX影城协信星光时代广场STARX店", "镇江", "中国", [], "chain", [
    "星轶STARX影城协信星光时代广场starx",
    "星轶STARX影城镇江协信星光时代广场starx店",
    "镇江协信星光时代广场starx星轶STARX影城",
    "星轶STARX影城镇江协信星光时代广场starx",
  ]),
  c("zhenjiang-46cd3039", "星轶STARX影城句容吾悦广场STARX店", "镇江", "中国", [], "chain", [
    "星轶STARX影城吾悦广场starx",
    "星轶STARX影城镇江吾悦广场starx店",
    "镇江吾悦广场starx星轶STARX影城",
    "星轶STARX影城镇江吾悦广场starx",
    "星轶STARX影城句容吾悦广场STARX",
  ]),
  c("zhenjiang-ee00fd89", "横店电影城丹徒冠城店", "镇江", "中国", [], "chain", [
    "横店电影城丹徒冠",
    "横店电影城镇江丹徒冠店",
    "镇江丹徒冠横店电影城",
    "横店电影城镇江丹徒冠",
    "横店电影城丹徒冠城",
  ]),
  c("zhenjiang-d9b7f395", "横店电影城宝龙广场店", "镇江", "中国", [], "chain", [
    "横店电影城宝龙",
    "横店电影城镇江宝龙店",
    "镇江宝龙横店电影城",
    "横店电影城镇江宝龙",
    "横店电影城宝龙广场",
  ]),
  c("zhenjiang-4b5393b0", "横店电影城欧尚店", "镇江", "中国", [], "chain", [
    "横店电影城欧尚",
    "横店电影城镇江欧尚店",
    "镇江欧尚横店电影城",
    "横店电影城镇江欧尚",
  ]),
  c("zhenjiang-c57fcb6b", "苏宁影城苏宁广场店", "镇江", "中国", ["中国巨幕"], "chain", [
    "中国巨幕CGS/RGB激光",
    "苏宁影城苏宁",
    "苏宁影城镇江苏宁店",
    "镇江苏宁苏宁影城",
    "苏宁影城镇江苏宁",
    "苏宁影城苏宁广场",
  ]),
  c("zhenjiang-be4ca909", "金逸影城常发店", "镇江", "中国", [], "chain", [
    "金逸影城常发",
    "金逸影城镇江常发店",
    "镇江常发金逸影城",
    "金逸影城镇江常发",
  ]),
  /* 江西省 · 南昌 */
  c("nanchang-9a78f531", "万达影城八一店", "南昌", "中国", [], "chain", [
    "万达影城八一",
    "万达影城南昌八一店",
    "南昌八一万达影城",
    "万达影城南昌八一",
  ]),
  c("nanchang-a1d3bae5", "万达影城红谷滩店", "南昌", "中国", [], "chain", [
    "万达影城红谷滩",
    "万达影城南昌红谷滩店",
    "南昌红谷滩万达影城",
    "万达影城南昌红谷滩",
  ]),
  c("nanchang-2f0e37ef", "保利万和朝阳店", "南昌", "中国", [], "chain", [
    "保利万和朝阳",
    "保利万和南昌朝阳店",
    "南昌朝阳保利万和",
    "保利万和南昌朝阳",
  ]),
  c("nanchang-d6c2d298", "华夏影城朝阳天虹店", "南昌", "中国", ["CINITY"], "chain", [
    "华夏朝阳天虹",
    "华夏影城南昌朝阳天虹店",
    "南昌朝阳天虹华夏",
    "华夏南昌朝阳天虹",
    "华夏影城朝阳天虹",
  ]),
  c("nanchang-fa58ce3d", "金逸影城绿地店", "南昌", "中国", [], "chain", [
    "金逸影城绿地MX4D店",
    "金逸影城绿地",
    "金逸影城南昌绿地店",
    "南昌绿地金逸影城",
    "金逸影城南昌绿地",
  ]),
  /* 河北省 · 保定 */
  c("baoding-58bb1efe", "万达影城万博广场店", "保定", "中国", [], "chain", [
    "万达影城万博",
    "万达影城保定万博店",
    "保定万博万达影城",
    "万达影城保定万博",
    "万达影城万博广场",
  ]),
  c("baoding-407f0dd9", "华联影城华创店", "保定", "中国", [], "chain", [
    "华联影城华创",
    "华联影城保定华创店",
    "保定华创华联影城",
    "华联影城保定华创",
  ]),
  /* 河北省 · 唐山 */
  c("tangshan-2cc1dc7b", "万达影城路南万达广场店", "唐山", "中国", [], "chain", [
    "万达影城路南",
    "万达影城唐山路南店",
    "唐山路南万达影城",
    "万达影城唐山路南",
    "万达影城路南万达广场",
  ]),
  /* 河北省 · 廊坊 */
  c("langfang-fd1b4d96", "万达影城广场店", "廊坊", "中国", [], "chain", ["万达影城广场"]),
  /* 河北省 · 张家口 */
  c("zhangjiakou-43bd861b", "横店电影城新五一广场店", "张家口", "中国", ["IMAX"], "chain", [
    "横店电影城新五一广场IMAX店",
    "横店电影城新五一",
    "横店电影城张家口新五一店",
    "张家口新五一横店电影城",
    "横店电影城张家口新五一",
    "横店电影城新五一广场",
  ]),
  /* 河北省 · 石家庄 */
  c("shijiazhuang-6591f04f", "万达影城裕华万达广场店", "石家庄", "中国", [], "chain", [
    "万达影城裕华",
    "万达影城石家庄裕华店",
    "石家庄裕华万达影城",
    "万达影城石家庄裕华",
    "万达影城裕华万达广场",
  ]),
  /* 河南省 · 新乡 */
  c("xinxiang-814f841f", "万达影城广场店", "新乡", "中国", ["IMAX"], "chain", [
    "万达影城广场IMAX店",
    "万达影城广场",
  ]),
  /* 河南省 · 洛阳 */
  c("luoyang-eb143791", "万达影城三维友邻店", "洛阳", "中国", [], "chain", [
    "万达影城三维友邻",
    "万达影城洛阳三维友邻店",
    "洛阳三维友邻万达影城",
    "万达影城洛阳三维友邻",
  ]),
  c("luoyang-c918075b", "万达影城辽宁路店", "洛阳", "中国", [], "chain", [
    "万达影城辽宁",
    "万达影城洛阳辽宁店",
    "洛阳辽宁万达影城",
    "万达影城洛阳辽宁",
    "万达影城辽宁路",
  ]),
  c("luoyang-ff728577", "奥斯卡大卫天地影城", "洛阳", "中国", [], "chain", [
    "奥斯卡大卫天地",
    "奥斯卡国际影城洛阳大卫天地店",
    "洛阳大卫天地奥斯卡",
    "奥斯卡洛阳大卫天地",
  ]),
  c("luoyang-615b841d", "沃美影城天心店", "洛阳", "中国", [], "chain", [
    "沃美影城天心",
    "沃美影城洛阳天心店",
    "洛阳天心沃美影城",
    "沃美影城洛阳天心",
  ]),
  /* 河南省 · 郑州 */
  c("zhengzhou-0f93c463", "CGV影城大卫城店", "郑州", "中国", [], "chain", [
    "CGV影城大卫",
    "CGV影城郑州大卫店",
    "郑州大卫CGV影城",
    "CGV影城郑州大卫",
    "CGV影城大卫城",
  ]),
  c("zhengzhou-174733ce", "MAX影城", "郑州", "中国", [], "chain", ["MAX巨幕影城"]),
  c("zhengzhou-df92c614", "万象影城郑东万象城店", "郑州", "中国", ["IMAX激光"], "chain", [
    "万象影城郑东万象城IMAX激光店",
    "万象影城郑东万象",
    "万象影城郑州郑东万象店",
    "郑州郑东万象万象影城",
    "万象影城郑州郑东万象",
    "万象影城郑东万象城",
  ]),
  c("zhengzhou-ae50560b", "万达影城中原万达店", "郑州", "中国", [], "chain", [
    "万达影城中原",
    "万达影城郑州中原店",
    "郑州中原万达影城",
    "万达影城郑州中原",
    "万达影城中原万达",
  ]),
  c("zhengzhou-d1709888", "万达影城惠济店", "郑州", "中国", [], "chain", [
    "万达影城惠济",
    "万达影城郑州惠济店",
    "郑州惠济万达影城",
    "万达影城郑州惠济",
  ]),
  c("zhengzhou-40f9f2cb", "升龙国际影城", "郑州", "中国", [], "chain", ["升龙国际"]),
  c("zhengzhou-ee1e4991", "奥斯卡国际影城熙地港店", "郑州", "中国", ["CINITY"], "chain", [
    "奥斯卡国际影城熙地港CINITY店",
    "奥斯卡国际影城熙地",
    "奥斯卡国际影城郑州熙地店",
    "郑州熙地奥斯卡国际影城",
    "奥斯卡国际影城郑州熙地",
    "奥斯卡国际影城熙地港",
  ]),
  c("zhengzhou-e959bcde", "好莱坞国际影城新田360新都会店", "郑州", "中国", [], "chain", [
    "好莱坞国际影城新田360新都会",
    "好莱坞国际影城郑州新田360新都会店",
    "郑州新田360新都会好莱坞国际影城",
    "好莱坞国际影城郑州新田360新都会",
  ]),
  c("zhengzhou-aa5c35ba", "好莱坞国际影城正弘汇店", "郑州", "中国", ["CINITY"], "chain", [
    "好莱坞国际影城正弘",
    "好莱坞国际影城郑州正弘店",
    "郑州正弘好莱坞国际影城",
    "好莱坞国际影城郑州正弘",
    "好莱坞国际影城正弘汇",
  ]),
  c("zhengzhou-87d68254", "好莱坞国际影城龙子湖店", "郑州", "中国", [], "chain", [
    "好莱坞国际影城龙子湖",
    "好莱坞国际影城郑州龙子湖店",
    "郑州龙子湖好莱坞国际影城",
    "好莱坞国际影城郑州龙子湖",
  ]),
  c("zhengzhou-85b4d59e", "幸福蓝海国际影城福都店", "郑州", "中国", [], "chain", ["幸福蓝海国际影城福都"]),
  c("zhengzhou-42686d09", "横店电影城家饰佳店", "郑州", "中国", [], "chain", [
    "横店电影城家饰佳杜比全景声店",
    "横店电影城家饰佳",
    "横店电影城郑州家饰佳店",
    "郑州家饰佳横店电影城",
    "横店电影城郑州家饰佳",
  ]),
  /* 浙江省 · 台州 */
  c("taizhou-zj-58f2c62d", "大地影院台州欧尚店", "台州", "中国", [], "chain", [
    "大地影院欧尚",
    "台州欧尚大地影院",
    "大地影院台州欧尚",
  ]),
  c("taizhou-zj-d1fe4085", "完美世界影城椒江店", "台州", "中国", [], "chain", [
    "完美世界影城椒江",
    "完美世界影城台州椒江店",
    "台州椒江完美世界影城",
    "完美世界影城台州椒江",
  ]),
  c("taizhou-zj-2c9dabcd", "新时代电影大世界", "台州", "中国", [], "chain", []),
  /* 浙江省 · 嘉兴 */
  c("jiaxing-b6f77bde", "万达影城广场店", "嘉兴", "中国", [], "chain", ["万达影城广场"]),
  c("jiaxing-db58dbfb", "万达影城经开龙鼎万达广场店", "嘉兴", "中国", [], "chain", [
    "万达影城经开龙鼎",
    "万达影城嘉兴经开龙鼎店",
    "嘉兴经开龙鼎万达影城",
    "万达影城嘉兴经开龙鼎",
    "万达影城经开龙鼎万达广场",
  ]),
  c("jiaxing-72fa6bde", "平湖银河电影城", "嘉兴", "中国", [], "chain", ["平湖银河电"]),
  c("jiaxing-80bf700c", "星轶STARX影城桐乡吾悦广场旗舰店", "嘉兴", "中国", ["IMAX"], "chain", [
    "星轶IMAX桐乡吾悦广场旗舰店",
    "星轶STARX影城桐乡吾悦广场旗舰",
    "星轶STARX影城嘉兴桐乡吾悦广场旗舰店",
    "嘉兴桐乡吾悦广场旗舰星轶STARX影城",
    "星轶STARX影城嘉兴桐乡吾悦广场旗舰",
  ]),
  c("jiaxing-64c43a7d", "星轶STARX影城海盐绮园电影大世界店", "嘉兴", "中国", [], "chain", [
    "星轶STARX影城海盐绮园电影大世界",
    "星轶STARX影城嘉兴海盐绮园电影大世界店",
    "嘉兴海盐绮园电影大世界星轶STARX影城",
    "星轶STARX影城嘉兴海盐绮园电影大世界",
  ]),
  c("jiaxing-413e71c4", "金逸影城", "嘉兴", "中国", [], "chain", [
    "金逸影城江南摩尔",
    "江南摩尔金逸影城",
  ]),
  /* 浙江省 · 宁波 */
  c("ningbo-0f8f921a", "万达影城余姚万达广场店", "宁波", "中国", [], "chain", [
    "万达影城余姚",
    "万达影城宁波余姚店",
    "宁波余姚万达影城",
    "万达影城宁波余姚",
    "万达影城余姚万达广场",
  ]),
  c("ningbo-8a44a0e4", "保利视博影城天一店", "宁波", "中国", [], "chain", [
    "保利视博天一",
    "保利视博影城宁波天一店",
    "宁波天一保利视博",
    "保利视博宁波天一",
    "保利视博影城天一",
  ]),
  c("ningbo-4b2d631e", "宁波影都鄞州印象城店", "宁波", "中国", ["CINITY"], "chain", [
    "宁波影都鄞州印象城CINITY店",
    "宁波影都鄞州印象",
    "宁波影都宁波鄞州印象店",
    "宁波鄞州印象宁波影都",
    "宁波影都宁波鄞州印象",
    "宁波影都鄞州印象城",
  ]),
  c("ningbo-a791df99", "耀莱成龙影城鄞州联盛店", "宁波", "中国", [], "chain", [
    "耀莱成龙影城鄞州联盛",
    "耀莱成龙影城宁波鄞州联盛店",
    "宁波鄞州联盛耀莱成龙影城",
    "耀莱成龙影城宁波鄞州联盛",
  ]),
  /* 浙江省 · 杭州 */
  c("hangzhou-7bdd9cef", "CGV影城乐堤港店", "杭州", "中国", ["IMAX"], "chain", [
    "CGV影城乐堤港IMAX店",
    "CGV影城拱墅乐堤港店",
    "拱墅CGV影城乐堤港店",
    "CGV影城乐堤",
    "CGV影城杭州乐堤店",
    "杭州乐堤CGV影城",
    "CGV影城杭州乐堤",
    "CGV影城乐堤港",
  ]),
  c("hangzhou-2c654ab5", "CGV影城滨江天街店", "杭州", "中国", ["IMAX"], "chain", [
    "CGV影城滨江天街IMAX店",
    "CGV影城滨江天",
    "CGV影城杭州滨江天店",
    "杭州滨江天CGV影城",
    "CGV影城杭州滨江天",
    "CGV影城滨江天街",
  ]),
  c("hangzhou-03642855", "M511未来影城", "杭州", "中国", [], "independent", ["M511未来"]),
  c("hangzhou-0b3c3761", "SFC上影影城下沙店", "杭州", "中国", ["IMAX"], "chain", [
    "SFC上影影城下沙IMAX店",
    "SFC上影影城钱塘下沙店",
    "钱塘SFC上影影城下沙店",
    "SFC上影影城下沙",
    "SFC上影影城杭州下沙店",
    "杭州下沙SFC上影影城",
    "SFC上影影城杭州下沙",
  ]),
  c("hangzhou-798c9920", "SFC上影影城余之城店", "杭州", "中国", ["IMAX"], "chain", [
    "SFC上影影城余之城IMAX店",
    "SFC上影影城临平余之城店",
    "临平SFC上影影城余之城店",
    "SFC上影影城余之",
    "SFC上影影城杭州余之店",
    "杭州余之SFC上影影城",
    "SFC上影影城杭州余之",
    "SFC上影影城余之城",
  ]),
  c("hangzhou-6314b45b", "SFC上影影城高德置地广场店", "杭州", "中国", [], "chain", [
    "SFC上影影城高德置地",
    "SFC上影影城杭州高德置地店",
    "杭州高德置地SFC上影影城",
    "SFC上影影城杭州高德置地",
    "SFC上影影城高德置地广场",
  ]),
  c("hangzhou-9aa61f36", "UME影城紫荆天街&店", "杭州", "中国", ["LUXE"], "chain", [
    "UME影城紫荆天街LUXE&DMAX店",
    "UME影城紫荆天街&",
    "UME影城杭州紫荆天街&店",
    "杭州紫荆天街&UME影城",
    "UME影城杭州紫荆天街&",
  ]),
  c("hangzhou-3efe21d5", "UME影城良渚金地店", "杭州", "中国", [], "chain", [
    "UME影城良渚金地",
    "UME影城杭州良渚金地店",
    "杭州良渚金地UME影城",
    "UME影城杭州良渚金地",
  ]),
  c("hangzhou-c6e0fafd", "UME影城西城广场店", "杭州", "中国", [], "chain", ["UME影城西城广场"]),
  c("hangzhou-4f0038ac", "万象影城城北万象城店", "杭州", "中国", ["Dolby Cinema"], "chain", [
    "万象影城城北万象城杜比巨幕店",
    "万象影城城北万象",
    "万象影城杭州城北万象店",
    "杭州城北万象万象影城",
    "万象影城杭州城北万象",
    "万象影城城北万象城",
  ]),
  c("hangzhou-6692e9d3", "万象影城城店", "杭州", "中国", ["IMAX激光"], "chain", [
    "万象影城城IMAX激光店",
    "万象影城城",
  ]),
  c("hangzhou-556b99cd", "万象影城萧山万象汇店", "杭州", "中国", [], "chain", [
    "万象影城萧山万象",
    "万象影城杭州萧山万象店",
    "杭州萧山万象万象影城",
    "万象影城杭州萧山万象",
    "万象影城萧山万象汇",
  ]),
  c("hangzhou-365e19aa", "万达影城上亿奥特莱斯店", "杭州", "中国", [], "chain", [
    "万达影城上亿奥特莱斯XLAND店",
    "万达影城上亿奥特莱斯",
    "万达影城杭州上亿奥特莱斯店",
    "杭州上亿奥特莱斯万达影城",
    "万达影城杭州上亿奥特莱斯",
  ]),
  c("hangzhou-c0fa511b", "万达影城余杭万达广场店", "杭州", "中国", ["Dolby Cinema"], "chain", [
    "余杭万达广场杜比影院店",
    "万达影城余杭",
    "万达影城杭州余杭店",
    "杭州余杭万达影城",
    "万达影城杭州余杭",
    "万达影城余杭万达广场",
  ]),
  c("hangzhou-393dbb6d", "万达影城富阳万达广场店", "杭州", "中国", ["CINITY"], "chain", [
    "万达影城富阳万达广场CINITY店",
    "万达影城富阳",
    "万达影城杭州富阳店",
    "杭州富阳万达影城",
    "万达影城杭州富阳",
    "万达影城富阳万达广场",
  ]),
  c("hangzhou-dd546793", "万达影城崇贤上亿店", "杭州", "中国", ["IMAX"], "chain", [
    "万达影城崇贤上亿IMAX店",
    "万达影城崇贤上亿",
    "万达影城杭州崇贤上亿店",
    "杭州崇贤上亿万达影城",
    "万达影城杭州崇贤上亿",
  ]),
  c("hangzhou-982d8983", "万达影城拱墅万达广场店", "杭州", "中国", ["IMAX"], "chain", [
    "万达影城拱墅万达广场IMAX店",
    "万达影城拱墅",
    "万达影城杭州拱墅店",
    "杭州拱墅万达影城",
    "万达影城杭州拱墅",
    "万达影城拱墅万达广场",
  ]),
  c("hangzhou-eb5ba286", "万达影城水晶城店", "杭州", "中国", ["IMAX"], "chain", [
    "万达影城水晶城IMAX店",
    "万达影城水晶",
    "万达影城杭州水晶店",
    "杭州水晶万达影城",
    "万达影城杭州水晶",
    "万达影城水晶城",
  ]),
  c("hangzhou-8887babb", "万达影城滨江开元广场店", "杭州", "中国", [], "chain", [
    "万达影城滨江开元",
    "万达影城杭州滨江开元店",
    "杭州滨江开元万达影城",
    "万达影城杭州滨江开元",
    "万达影城滨江开元广场",
  ]),
  c("hangzhou-490e81fe", "万达影城钱江新城店", "杭州", "中国", [], "chain", [
    "万达影城钱江新",
    "万达影城杭州钱江新店",
    "杭州钱江新万达影城",
    "万达影城杭州钱江新",
    "万达影城钱江新城",
  ]),
  c("hangzhou-cbb6a4f0", "三克影院西溪天目里店", "杭州", "中国", [], "independent", [
    "三克影院西溪天目里",
    "三克影院杭州西溪天目里店",
    "杭州西溪天目里三克影院",
    "三克影院杭州西溪天目里",
  ]),
  c("hangzhou-68abd947", "上影国际影城铂悦城店", "杭州", "中国", [], "chain", [
    "上影国际影城铂悦",
    "上影国际影城杭州铂悦店",
    "杭州铂悦上影国际影城",
    "上影国际影城杭州铂悦",
    "上影国际影城铂悦城",
  ]),
  c("hangzhou-de61922e", "上影影城金象东尚城店", "杭州", "中国", [], "chain", [
    "上影金象东尚",
    "上影影城杭州金象东尚店",
    "杭州金象东尚上影",
    "上影杭州金象东尚",
    "上影影城金象东尚城",
  ]),
  c("hangzhou-9e28eb04", "保利国际影城中南店", "杭州", "中国", [], "chain", ["保利中南", "中南影城", "保利国际影城中南"]),
  c("hangzhou-c1be1e87", "中影国际影城东站西子店", "杭州", "中国", [], "chain", [
    "中影国际影城东站西子",
    "中影国际影城杭州东站西子店",
    "杭州东站西子中影国际影城",
    "中影国际影城杭州东站西子",
  ]),
  c("hangzhou-800239ff", "中影国际影城星光二期店", "杭州", "中国", ["CINITY"], "chain", [
    "中影国际影城星光二期CINITY店",
    "中影国际影城星光二期",
    "中影国际影城杭州星光二期店",
    "杭州星光二期中影国际影城",
    "中影国际影城杭州星光二期",
  ]),
  c("hangzhou-d5da5e3d", "中影国际影城星光大道店", "杭州", "中国", [], "chain", [
    "中影国际影城星光大道",
    "中影国际影城杭州星光大道店",
    "杭州星光大道中影国际影城",
    "中影国际影城杭州星光大道",
  ]),
  c("hangzhou-3cc9f18d", "保利国际影城余杭店", "杭州", "中国", [], "chain", ["保利余杭", "余杭影城", "保利国际影城余杭"]),
  c("hangzhou-6e9fbd2a", "保利国际影城农都店", "杭州", "中国", [], "chain", ["保利农都", "农都影城", "保利国际影城农都"]),
  c("hangzhou-bdfbe941", "华夏影城之心美瑭店", "杭州", "中国", ["IMAX"], "chain", [
    "华夏影城之心美瑭IMAX店",
    "华夏之心美瑭",
    "华夏影城杭州之心美瑭店",
    "杭州之心美瑭华夏",
    "华夏杭州之心美瑭",
    "华夏影城之心美瑭",
  ]),
  c("hangzhou-774971eb", "博纳影城丁桥龙湖店", "杭州", "中国", ["IMAX"], "chain", [
    "博纳影城丁桥龙湖IMAX店",
    "博纳影城丁桥龙湖",
    "博纳影城杭州丁桥龙湖店",
    "杭州丁桥龙湖博纳影城",
    "博纳影城杭州丁桥龙湖",
  ]),
  c("hangzhou-162c753f", "博纳影城临平店", "杭州", "中国", ["IMAX"], "chain", [
    "博纳影城临平IMAX店",
    "博纳影城临平",
    "博纳影城杭州临平店",
    "杭州临平博纳影城",
    "博纳影城杭州临平",
  ]),
  c("hangzhou-61ad3efd", "博纳影城大悦城店", "杭州", "中国", [], "chain", [
    "博纳影城大悦",
    "博纳影城杭州大悦店",
    "杭州大悦博纳影城",
    "博纳影城杭州大悦",
    "博纳影城大悦城",
  ]),
  c("hangzhou-5d176ec6", "博纳影城西溪店", "杭州", "中国", ["IMAX"], "chain", [
    "博纳影城西溪IMAX店",
    "博纳影城西溪",
    "博纳影城杭州西溪店",
    "杭州西溪博纳影城",
    "博纳影城杭州西溪",
  ]),
  c("hangzhou-cd1e4c58", "卢米埃影城庆春银泰店", "杭州", "中国", [], "chain", [
    "卢米埃影城庆春银泰",
    "卢米埃影城杭州庆春银泰店",
    "杭州庆春银泰卢米埃影城",
    "卢米埃影城杭州庆春银泰",
  ]),
  c("hangzhou-c49b4a49", "大屋顶剧场剧场", "杭州", "中国", [], "independent", [
    "良渚大屋顶剧场剧场",
    "大屋顶剧场剧场影城",
  ]),
  c("hangzhou-af9513dd", "奥斯卡国际影城杭州萧山领航汇店", "杭州", "中国", [], "independent", [
    "奥斯卡国际影城萧山领航",
    "奥斯卡国际影城杭州萧山领航店",
    "杭州萧山领航奥斯卡国际影城",
    "奥斯卡国际影城杭州萧山领航",
    "奥斯卡国际影城杭州萧山领航汇",
  ]),
  c("hangzhou-541eb3c5", "完美世界影城临安万华店", "杭州", "中国", [], "chain", [
    "完美世界影城临安万华",
    "完美世界影城杭州临安万华店",
    "杭州临安万华完美世界影城",
    "完美世界影城杭州临安万华",
  ]),
  c("hangzhou-7632ee3c", "完美世界影城铂金店", "杭州", "中国", [], "chain", [
    "完美世界影城铂金",
    "完美世界影城杭州铂金店",
    "杭州铂金完美世界影城",
    "完美世界影城杭州铂金",
  ]),
  c("hangzhou-87d9567f", "完美世界影城颐高广场店", "杭州", "中国", [], "chain", [
    "完美世界影城颐高",
    "完美世界影城杭州颐高店",
    "杭州颐高完美世界影城",
    "完美世界影城杭州颐高",
    "完美世界影城颐高广场",
  ]),
  c("hangzhou-c4b97a4b", "幸福蓝海国际影城花园城店", "杭州", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城花园城IMAX店",
    "幸福蓝海国际影城花园",
    "幸福蓝海国际影城杭州花园店",
    "杭州花园幸福蓝海国际影城",
    "幸福蓝海国际影城杭州花园",
    "幸福蓝海国际影城花园城",
  ]),
  c("hangzhou-4532a8de", "幸福蓝海国际影城莱纳星加州阳光店", "杭州", "中国", [], "chain", [
    "幸福蓝海国际影城莱纳星加州阳光",
    "幸福蓝海国际影城杭州莱纳星加州阳光店",
    "杭州莱纳星加州阳光幸福蓝海国际影城",
    "幸福蓝海国际影城杭州莱纳星加州阳光",
  ]),
  c("hangzhou-b92cc54f", "幸福蓝海国际影城融创店", "杭州", "中国", [], "chain", [
    "幸福蓝海国际影城融创",
    "幸福蓝海国际影城杭州融创店",
    "杭州融创幸福蓝海国际影城",
    "幸福蓝海国际影城杭州融创",
  ]),
  c("hangzhou-a9e14753", "德信影城各店", "杭州", "中国", [], "independent", [
    "德信影城本地连锁各店",
    "本地连锁德信影城各店",
    "德信影城各",
  ]),
  c("hangzhou-bd9b54fb", "新华影都", "杭州", "中国", [], "independent", [
    "新华影都上城",
    "上城新华影都",
  ]),
  c("hangzhou-2d0a233b", "横店电影城丁桥店", "杭州", "中国", [], "chain", [
    "横店电影城丁桥",
    "横店电影城杭州丁桥店",
    "杭州丁桥横店电影城",
    "横店电影城杭州丁桥",
  ]),
  c("hangzhou-f7a4c092", "横店电影城下沙店", "杭州", "中国", [], "chain", [
    "横店电影城下沙",
    "横店电影城杭州下沙店",
    "杭州下沙横店电影城",
    "横店电影城杭州下沙",
  ]),
  c("hangzhou-ec350f66", "横店电影城临安店", "杭州", "中国", [], "chain", [
    "横店电影城临安",
    "横店电影城杭州临安店",
    "杭州临安横店电影城",
    "横店电影城杭州临安",
  ]),
  c("hangzhou-869c8182", "横店电影城拱墅宝龙店", "杭州", "中国", [], "chain", [
    "横店电影城拱墅宝龙",
    "横店电影城杭州拱墅宝龙店",
    "杭州拱墅宝龙横店电影城",
    "横店电影城杭州拱墅宝龙",
  ]),
  c("hangzhou-eeabbd2b", "横店电影城桐庐店", "杭州", "中国", [], "chain", [
    "横店电影城桐庐",
    "横店电影城杭州桐庐店",
    "杭州桐庐横店电影城",
    "横店电影城杭州桐庐",
  ]),
  c("hangzhou-81ebcaf7", "横店电影城玉长城店", "杭州", "中国", [], "chain", [
    "横店电影城玉长",
    "横店电影城杭州玉长店",
    "杭州玉长横店电影城",
    "横店电影城杭州玉长",
    "横店电影城玉长城",
  ]),
  c("hangzhou-31e5ba95", "横店电影城萧山银泰_店", "杭州", "中国", ["IMAX", "CINITY"], "chain", [
    "横店电影城萧山银泰IMAX_CINITY店",
    "横店电影城萧山银泰_",
    "横店电影城杭州萧山银泰_店",
    "杭州萧山银泰_横店电影城",
    "横店电影城杭州萧山银泰_",
  ]),
  c("hangzhou-738a534c", "横店电影城西投银泰店", "杭州", "中国", ["IMAX"], "chain", [
    "横店电影城西投银泰IMAX店",
    "横店电影城西投银泰",
    "横店电影城杭州西投银泰店",
    "杭州西投银泰横店电影城",
    "横店电影城杭州西投银泰",
  ]),
  c("hangzhou-b28fc491", "横店电影城西溪天虹店", "杭州", "中国", [], "chain", [
    "横店电影城西溪天虹",
    "横店电影城杭州西溪天虹店",
    "杭州西溪天虹横店电影城",
    "横店电影城杭州西溪天虹",
  ]),
  c("hangzhou-c2a64abb", "横店电影城锦南宝龙店", "杭州", "中国", [], "chain", [
    "横店电影城锦南宝龙",
    "横店电影城杭州锦南宝龙店",
    "杭州锦南宝龙横店电影城",
    "横店电影城杭州锦南宝龙",
  ]),
  c("hangzhou-f13b291c", "浙影时代影城众安广场店", "杭州", "中国", [], "independent", [
    "浙影时代众安",
    "浙影时代影城杭州众安店",
    "杭州众安浙影时代",
    "浙影时代杭州众安",
    "浙影时代影城众安广场",
  ]),
  c("hangzhou-9bea65bf", "浙影时代影城和达店", "杭州", "中国", [], "independent", [
    "浙影时代和达",
    "浙影时代影城杭州和达店",
    "杭州和达浙影时代",
    "浙影时代杭州和达",
    "浙影时代影城和达",
  ]),
  c("hangzhou-364cfd82", "浙影时代影城奥斯卡店", "杭州", "中国", [], "independent", [
    "浙影时代奥斯卡",
    "浙影时代影城杭州奥斯卡店",
    "杭州奥斯卡浙影时代",
    "浙影时代杭州奥斯卡",
    "浙影时代影城奥斯卡",
  ]),
  c("hangzhou-a64f648c", "浙影时代影城富阳鹿山时代店", "杭州", "中国", [], "independent", [
    "浙影时代富阳鹿山时代",
    "浙影时代影城杭州富阳鹿山时代店",
    "杭州富阳鹿山时代浙影时代",
    "浙影时代杭州富阳鹿山时代",
    "浙影时代影城富阳鹿山时代",
  ]),
  c("hangzhou-29c43004", "浙影时代影城新农都店", "杭州", "中国", [], "independent", [
    "浙影时代新农",
    "浙影时代影城杭州新农店",
    "杭州新农浙影时代",
    "浙影时代杭州新农",
    "浙影时代影城新农都",
  ]),
  c("hangzhou-2eaa92d2", "浙影时代影城桐庐金球店", "杭州", "中国", [], "independent", [
    "浙影时代桐庐金球",
    "浙影时代影城杭州桐庐金球店",
    "杭州桐庐金球浙影时代",
    "浙影时代杭州桐庐金球",
    "浙影时代影城桐庐金球",
  ]),
  c("hangzhou-fc7175ad", "浙影时代影城翠苑店", "杭州", "中国", [], "independent", [
    "浙影时代翠苑",
    "浙影时代影城杭州翠苑店",
    "杭州翠苑浙影时代",
    "浙影时代杭州翠苑",
    "浙影时代影城翠苑",
  ]),
  c("hangzhou-1b06163f", "浙影时代影城萧山开元店", "杭州", "中国", [], "independent", [
    "浙影时代萧山开元",
    "浙影时代影城杭州萧山开元店",
    "杭州萧山开元浙影时代",
    "浙影时代杭州萧山开元",
    "浙影时代影城萧山开元",
  ]),
  c("hangzhou-bb120faa", "浙影时代影城西溪欢乐城店", "杭州", "中国", ["IMAX"], "independent", [
    "浙影时代影城西溪欢乐城IMAX店",
    "浙影时代西溪欢乐",
    "浙影时代影城杭州西溪欢乐店",
    "杭州西溪欢乐浙影时代",
    "浙影时代杭州西溪欢乐",
    "浙影时代影城西溪欢乐城",
  ]),
  c("hangzhou-3e5866e0", "浙江实验艺术剧场", "杭州", "中国", [], "independent", ["浙江实验艺术剧场影城"]),
  c("hangzhou-f2d84b7b", "百美汇影城嘉里中心店", "杭州", "中国", ["LUXE"], "chain", [
    "百美汇LUXE嘉里中心店",
    "百美汇影城拱墅嘉里中心店",
    "拱墅百美汇影城嘉里中心店",
    "百美汇影城嘉里",
    "百美汇影城杭州嘉里店",
    "杭州嘉里百美汇影城",
    "百美汇影城杭州嘉里",
    "百美汇影城嘉里中心",
  ]),
  c("hangzhou-10db33b3", "百老汇影城滨江宝龙店", "杭州", "中国", ["LUXE"], "chain", [
    "百老汇LUXE滨江宝龙店",
    "百老汇影城滨江宝龙",
    "百老汇影城杭州滨江宝龙店",
    "杭州滨江宝龙百老汇影城",
    "百老汇影城杭州滨江宝龙",
  ]),
  c("hangzhou-84745c75", "百老汇影城金沙印象城店", "杭州", "中国", ["中国巨幕"], "chain", [
    "百老汇影城中国巨幕金沙印象城店",
    "百老汇影城金沙印象",
    "百老汇影城杭州金沙印象店",
    "杭州金沙印象百老汇影城",
    "百老汇影城杭州金沙印象",
    "百老汇影城金沙印象城",
  ]),
  c("hangzhou-8308bc7c", "胜利剧院电影院", "杭州", "中国", [], "independent", [
    "上城胜利剧院电影院",
    "胜利剧院",
  ]),
  c("hangzhou-71826e08", "金逸影城天虹店", "杭州", "中国", [], "chain", [
    "金逸影城天虹",
    "金逸影城杭州天虹店",
    "杭州天虹金逸影城",
    "金逸影城杭州天虹",
  ]),
  c("hangzhou-b87658b9", "金逸影城影视中心店", "杭州", "中国", ["IMAX"], "chain", [
    "金逸影城影视中心IMAX店",
    "金逸影城影视",
    "金逸影城杭州影视店",
    "杭州影视金逸影城",
    "金逸影城杭州影视",
    "金逸影城影视中心",
  ]),
  /* 浙江省 · 温州 */
  c("wenzhou-e57eab26", "万达影城平阳店", "温州", "中国", [], "chain", [
    "万达影城平阳",
    "万达影城温州平阳店",
    "温州平阳万达影城",
    "万达影城温州平阳",
  ]),
  c("wenzhou-eb23e9c1", "万达影城龙湾店", "温州", "中国", [], "chain", ["万达影城龙湾"]),
  c("wenzhou-7c1dff64", "上影国际影城苍南宝龙广场店", "温州", "中国", ["CINITY"], "chain", [
    "上影国际影城苍南宝龙广场CINITY店",
    "上影国际影城苍南宝龙",
    "上影国际影城温州苍南宝龙店",
    "温州苍南宝龙上影国际影城",
    "上影国际影城温州苍南宝龙",
    "上影国际影城苍南宝龙广场",
  ]),
  c("wenzhou-3eaa8b3a", "全都影城", "温州", "中国", [], "chain", []),
  c("wenzhou-28428388", "大众影城", "温州", "中国", [], "chain", []),
  c("wenzhou-83f7cf29", "恒隆影城", "温州", "中国", [], "chain", []),
  c("wenzhou-dff2de99", "新中国影都", "温州", "中国", [], "chain", []),
  c("wenzhou-cf5a5de1", "新时代大世界", "温州", "中国", [], "chain", []),
  c("wenzhou-361b902a", "星轶STARX吾悦广场旗舰店", "温州", "中国", [], "chain", [
    "星轶starx吾悦广场旗舰",
    "星轶STARX影城温州starx吾悦广场旗舰店",
    "温州starx吾悦广场旗舰星轶",
    "星轶温州starx吾悦广场旗舰",
  ]),
  c("wenzhou-fecba6b8", "瑞安亿嘉国际影城", "温州", "中国", [], "chain", []),
  c("wenzhou-9e98b8ff", "白鹿影城", "温州", "中国", [], "chain", []),
  /* 浙江省 · 湖州 */
  c("huzhou-491168ed", "银都时代电影大世界", "湖州", "中国", [], "chain", []),
  c("huzhou-766626e0", "银都时代电影大世界德清银都时代电影大世界店", "湖州", "中国", [], "chain", [
    "银都时代电影大世界德清银都时代电影大世界",
    "银都时代电影大世界湖州德清银都时代电影大世界店",
    "湖州德清银都时代电影大世界银都时代电影大世界",
    "银都时代电影大世界湖州德清银都时代电影大世界",
  ]),
  c("huzhou-805f53de", "银都时代电影大世界长兴百叶龙时代电影大世界店", "湖州", "中国", [], "chain", [
    "银都时代电影大世界长兴百叶龙时代电影大世界",
    "银都时代电影大世界湖州长兴百叶龙时代电影大世界店",
    "湖州长兴百叶龙时代电影大世界银都时代电影大世界",
    "银都时代电影大世界湖州长兴百叶龙时代电影大世界",
  ]),
  /* 浙江省 · 绍兴 */
  c("shaoxing-89417d85", "万达影城柯桥店", "绍兴", "中国", [], "chain", [
    "万达影城柯桥",
    "万达影城绍兴柯桥店",
    "绍兴柯桥万达影城",
    "万达影城绍兴柯桥",
  ]),
  c("shaoxing-904ea512", "上虞大通电影城", "绍兴", "中国", [], "chain", ["上虞大通电"]),
  c("shaoxing-70ada8ae", "世茂国际影城", "绍兴", "中国", [], "chain", []),
  c("shaoxing-9c29a874", "卢米埃影城银泰城店", "绍兴", "中国", [], "chain", [
    "卢米埃影城银泰",
    "卢米埃影城绍兴银泰店",
    "绍兴银泰卢米埃影城",
    "卢米埃影城绍兴银泰",
    "卢米埃影城银泰城",
  ]),
  c("shaoxing-839f344e", "柯桥蓝天国际影城", "绍兴", "中国", [], "chain", ["柯桥蓝天国际"]),
  c("shaoxing-4d5bcab6", "苏宁电影公园", "绍兴", "中国", [], "chain", []),
  c("shaoxing-6615283b", "鲁迅影城historic店", "绍兴", "中国", [], "independent", [
    "鲁迅影城historic",
    "鲁迅影城绍兴historic店",
    "绍兴historic鲁迅影城",
    "鲁迅影城绍兴historic",
  ]),
  /* 浙江省 · 金华 */
  c("jinhua-7ba45eb2", "万达影城广场店", "金华", "中国", [], "chain", ["万达影城广场"]),
  c("jinhua-ac81be17", "义乌电影城", "金华", "中国", [], "chain", []),
  c("jinhua-0220d3fa", "乐帆影城义乌苏溪店", "金华", "中国", [], "chain", [
    "乐帆苏溪",
    "乐帆影城金华苏溪店",
    "金华苏溪乐帆",
    "乐帆金华苏溪",
    "乐帆影城义乌苏溪",
  ]),
  c("jinhua-2658d402", "保利万和美博义乌之心店", "金华", "中国", ["IMAX"], "chain", [
    "保利万和美博义乌之心IMAX店",
    "保利万和美博义乌之心",
    "保利万和金华美博义乌之心店",
    "金华美博义乌之心保利万和",
    "保利万和金华美博义乌之心",
  ]),
  c("jinhua-572e2ab9", "横店影视电影城", "金华", "中国", [], "chain", [
    "横店影视电影城横店镇",
    "横店镇横店影视电影城",
  ]),
  c("jinhua-49d05e42", "横店电影城世贸广场店", "金华", "中国", [], "chain", [
    "横店电影城世贸",
    "横店电影城金华世贸店",
    "金华世贸横店电影城",
    "横店电影城金华世贸",
    "横店电影城世贸广场",
  ]),
  /* 海南省 · 三亚 */
  c("sanya-d8b90048", "万达影城海棠湾店", "三亚", "中国", [], "chain", [
    "万达影城海棠",
    "万达影城三亚海棠店",
    "三亚海棠万达影城",
    "万达影城三亚海棠",
    "万达影城海棠湾",
  ]),
  /* 海南省 · 海口 */
  c("haikou-ca998bbc", "中影国际影城上邦百汇城店", "海口", "中国", ["CINITY"], "chain", [
    "中影国际影城上邦百汇城CINITY店",
    "中影国际影城上邦百",
    "中影国际影城海口上邦百店",
    "海口上邦百中影国际影城",
    "中影国际影城海口上邦百",
    "中影国际影城上邦百汇城",
  ]),
  /* 湖北省 · 武汉 */
  c("wuhan-6c029c8c", "CGV影城凯德西城店", "武汉", "中国", [], "chain", [
    "CGV影城凯德西",
    "CGV影城武汉凯德西店",
    "武汉凯德西CGV影城",
    "CGV影城武汉凯德西",
    "CGV影城凯德西城",
  ]),
  c("wuhan-ea519464", "CGV影城奥山店", "武汉", "中国", ["IMAX"], "chain", [
    "CGV影城奥山IMAX店",
    "CGV影城青山奥山店",
    "青山CGV影城奥山店",
    "CGV影城奥山",
    "CGV影城武汉奥山店",
    "武汉奥山CGV影城",
    "CGV影城武汉奥山",
  ]),
  c("wuhan-aa6e194a", "CGV影城昙华林店", "武汉", "中国", [], "chain", [
    "CGV影城昙华林",
    "CGV影城武汉昙华林店",
    "武汉昙华林CGV影城",
    "CGV影城武汉昙华林",
  ]),
  c("wuhan-abb0fb43", "CGV影城星星武汉天地店", "武汉", "中国", [], "chain", [
    "CGV影城星星武汉天地",
    "CGV影城武汉星星武汉天地店",
    "武汉星星武汉天地CGV影城",
    "CGV影城武汉星星武汉天地",
  ]),
  c("wuhan-95eecd5f", "CGV影城星聚汇光谷店", "武汉", "中国", [], "chain", [
    "CGV影城星聚汇光谷",
    "CGV影城武汉星聚汇光谷店",
    "武汉星聚汇光谷CGV影城",
    "CGV影城武汉星聚汇光谷",
  ]),
  c("wuhan-3e15e28e", "CGV影城武昌万象城店", "武汉", "中国", [], "chain", [
    "CGV影城武昌万象",
    "CGV影城武汉武昌万象店",
    "武汉武昌万象CGV影城",
    "CGV影城武汉武昌万象",
    "CGV影城武昌万象城",
  ]),
  c("wuhan-d87c2337", "万达影城常青广场店", "武汉", "中国", [], "chain", [
    "万达影城常青",
    "万达影城武汉常青店",
    "武汉常青万达影城",
    "万达影城武汉常青",
    "万达影城常青广场",
  ]),
  c("wuhan-0cb6cd5a", "万达影城春树里店", "武汉", "中国", [], "chain", [
    "万达影城春树里",
    "万达影城武汉春树里店",
    "武汉春树里万达影城",
    "万达影城武汉春树里",
  ]),
  c("wuhan-fbc704f7", "万达影城武汉店", "武汉", "中国", ["CINITY", "LED"], "chain", [
    "万达影城武汉CINITY LED店",
    "万达影城武汉",
  ]),
  c("wuhan-0ae44d2f", "万达影城汉街店", "武汉", "中国", [], "chain", ["万达影城汉街"]),
  c("wuhan-ef4b19b6", "万达影城福客茂店", "武汉", "中国", [], "chain", [
    "万达影城福客茂",
    "万达影城武汉福客茂店",
    "武汉福客茂万达影城",
    "万达影城武汉福客茂",
  ]),
  c("wuhan-3a0e0b7b", "万达影城经开万达广场店", "武汉", "中国", [], "chain", [
    "万达影城经开",
    "万达影城武汉经开店",
    "武汉经开万达影城",
    "万达影城武汉经开",
    "万达影城经开万达广场",
  ]),
  c("wuhan-476c7eeb", "万达影城菱角湖万达广场店", "武汉", "中国", [], "chain", [
    "万达影城菱角湖",
    "万达影城武汉菱角湖店",
    "武汉菱角湖万达影城",
    "万达影城武汉菱角湖",
    "万达影城菱角湖万达广场",
  ]),
  c("wuhan-0193c5d9", "万达影城钟家村店", "武汉", "中国", [], "chain", [
    "万达影城汉阳钟家村店",
    "汉阳万达影城钟家村店",
    "万达影城钟家村",
    "万达影城武汉钟家村店",
    "武汉钟家村万达影城",
    "万达影城武汉钟家村",
  ]),
  c("wuhan-970f5938", "中影影城天河光谷店", "武汉", "中国", [], "chain", [
    "中影天河光谷",
    "中影影城武汉天河光谷店",
    "武汉天河光谷中影",
    "中影武汉天河光谷",
    "中影影城天河光谷",
  ]),
  c("wuhan-faf4059c", "博纳影城银泰店", "武汉", "中国", [], "chain", [
    "博纳影城银泰",
    "博纳影城武汉银泰店",
    "武汉银泰博纳影城",
    "博纳影城武汉银泰",
  ]),
  c("wuhan-6bbb94e6", "卢米埃影城凯德1818广场店", "武汉", "中国", [], "chain", [
    "卢米埃影城武昌凯德1818广场店",
    "武昌卢米埃影城凯德1818广场店",
    "卢米埃影城凯德1818",
    "卢米埃影城武汉凯德1818店",
    "武汉凯德1818卢米埃影城",
    "卢米埃影城武汉凯德1818",
    "卢米埃影城凯德1818广场",
  ]),
  c("wuhan-208e0b86", "完美世界影城光谷保利广场店", "武汉", "中国", [], "chain", [
    "完美世界影城光谷保利广场杜比全景声巨幕店",
    "完美世界影城光谷保利",
    "完美世界影城武汉光谷保利店",
    "武汉光谷保利完美世界影城",
    "完美世界影城武汉光谷保利",
    "完美世界影城光谷保利广场",
  ]),
  c("wuhan-fecd1db2", "影城光谷广场店", "武汉", "中国", [], "chain", ["巨幕影城光谷广场店"]),
  c("wuhan-6f7e3abf", "星轶STARX万科未来中心VFC店", "武汉", "中国", ["LED"], "chain", [
    "星轶STARX LED巨幕万科未来中心VFC店",
    "星轶starx万科未来中心vfc",
    "星轶STARX影城武汉starx万科未来中心vfc店",
    "武汉starx万科未来中心vfc星轶",
    "星轶武汉starx万科未来中心vfc",
  ]),
  c("wuhan-120fcb20", "武商摩尔国际电影城国广店", "武汉", "中国", [], "chain", [
    "武商摩尔国际电影城国广",
    "武商摩尔国际电影城武汉国广店",
    "武汉国广武商摩尔国际电影城",
    "武商摩尔国际电影城武汉国广",
  ]),
  c("wuhan-d269aa60", "沃美影城龙湖白沙天街店", "武汉", "中国", [], "chain", [
    "沃美影城龙湖白沙天街杜比全景声店",
    "沃美影城龙湖白沙天",
    "沃美影城武汉龙湖白沙天店",
    "武汉龙湖白沙天沃美影城",
    "沃美影城武汉龙湖白沙天",
    "沃美影城龙湖白沙天街",
  ]),
  c("wuhan-02f7d436", "湖北剧院电影城", "武汉", "中国", [], "chain", ["湖北剧院电"]),
  c("wuhan-74d70631", "璇宫江汉路影城", "武汉", "中国", [], "chain", [
    "璇宫江汉",
    "璇宫影城武汉江汉店",
    "武汉江汉璇宫",
    "璇宫武汉江汉",
  ]),
  c("wuhan-010650a2", "百丽宫影城壹方店", "武汉", "中国", [], "chain", [
    "百丽宫影城江岸壹方店",
    "江岸百丽宫影城壹方店",
    "百丽宫影城壹方",
    "百丽宫影城武汉壹方店",
    "武汉壹方百丽宫影城",
    "百丽宫影城武汉壹方",
  ]),
  c("wuhan-46c09aef", "百方汇K11店", "武汉", "中国", [], "chain", [
    "百方汇影城洪山光谷1店",
    "洪山光谷百方汇K11店",
    "百方汇k11",
    "百方汇影城武汉k11店",
    "武汉k11百方汇",
    "百方汇武汉k11",
  ]),
  c("wuhan-b74bb6d6", "百老汇影城亚贸兴汇店", "武汉", "中国", [], "chain", [
    "百老汇影城亚贸兴",
    "百老汇影城武汉亚贸兴店",
    "武汉亚贸兴百老汇影城",
    "百老汇影城武汉亚贸兴",
    "百老汇影城亚贸兴汇",
  ]),
  c("wuhan-38f75ffd", "紫星影城", "武汉", "中国", [], "chain", []),
  c("wuhan-96122aa0", "耀莱成龙影城光谷店", "武汉", "中国", [], "chain", [
    "耀莱成龙影城光谷",
    "耀莱成龙影城武汉光谷店",
    "武汉光谷耀莱成龙影城",
    "耀莱成龙影城武汉光谷",
  ]),
  c("wuhan-c811a5e5", "耀莱成龙影城吉庆街店", "武汉", "中国", [], "chain", [
    "耀莱成龙影城吉庆",
    "耀莱成龙影城武汉吉庆店",
    "武汉吉庆耀莱成龙影城",
    "耀莱成龙影城武汉吉庆",
    "耀莱成龙影城吉庆街",
  ]),
  c("wuhan-471c9ade", "英嘉国际影城电影中心武汉店", "武汉", "中国", [], "chain", [
    "英嘉国际影城电影中心武汉",
    "英嘉国际影城武汉电影中心武汉店",
    "武汉电影中心武汉英嘉国际影城",
    "英嘉国际影城武汉电影中心武汉",
  ]),
  c("wuhan-1f0c09ef", "金逸影城中南店", "武汉", "中国", [], "chain", [
    "金逸影城中南",
    "金逸影城武汉中南店",
    "武汉中南金逸影城",
    "金逸影城武汉中南",
  ]),
  c("wuhan-5b8381ab", "金逸影城光美荟聚店", "武汉", "中国", ["IMAX"], "chain", [
    "金逸影城光美荟聚IMAX店",
    "金逸影城硚口光美荟聚店",
    "硚口金逸影城光美荟聚店",
    "金逸影城光美荟聚",
    "金逸影城武汉光美荟聚店",
    "武汉光美荟聚金逸影城",
    "金逸影城武汉光美荟聚",
  ]),
  c("wuhan-b1094217", "金逸影城南湖店", "武汉", "中国", [], "chain", [
    "金逸影城南湖",
    "金逸影城武汉南湖店",
    "武汉南湖金逸影城",
    "金逸影城武汉南湖",
  ]),
  c("wuhan-68e62530", "金逸影城星汇嘉园店", "武汉", "中国", [], "chain", [
    "金逸影城星汇嘉园",
    "金逸影城武汉星汇嘉园店",
    "武汉星汇嘉园金逸影城",
    "金逸影城武汉星汇嘉园",
  ]),
  c("wuhan-46580eed", "金逸影城星汇青年汇店", "武汉", "中国", [], "chain", [
    "金逸影城星汇青年",
    "金逸影城武汉星汇青年店",
    "武汉星汇青年金逸影城",
    "金逸影城武汉星汇青年",
    "金逸影城星汇青年汇",
  ]),
  c("wuhan-f0bef4c4", "金逸影城杨汊湖店", "武汉", "中国", [], "chain", [
    "金逸影城杨汊湖",
    "金逸影城武汉杨汊湖店",
    "武汉杨汊湖金逸影城",
    "金逸影城武汉杨汊湖",
  ]),
  c("wuhan-7f710ede", "金逸影城武胜路凯德店", "武汉", "中国", [], "chain", [
    "金逸影城武胜路凯德",
    "金逸影城武汉武胜路凯德店",
    "武汉武胜路凯德金逸影城",
    "金逸影城武汉武胜路凯德",
  ]),
  c("wuhan-ca9a0231", "金逸影城销品茂店", "武汉", "中国", ["IMAX"], "chain", [
    "金逸影城销品茂IMAX店",
    "金逸影城武昌销品茂店",
    "武昌金逸影城销品茂店",
    "金逸影城销品茂",
    "金逸影城武汉销品茂店",
    "武汉销品茂金逸影城",
    "金逸影城武汉销品茂",
  ]),
  /* 湖北省 · 襄阳 */
  c("xiangyang-fce9eeb8", "万达影城襄阳店", "襄阳", "中国", [], "chain", ["万达影城襄阳"]),
  c("xiangyang-a6147c2d", "苏宁影城长虹路店", "襄阳", "中国", [], "chain", [
    "苏宁影城长虹",
    "苏宁影城襄阳长虹店",
    "襄阳长虹苏宁影城",
    "苏宁影城襄阳长虹",
    "苏宁影城长虹路",
  ]),
  /* 湖南省 · 长沙 */
  c("changsha-47ea7d8a", "CGV影城岳麓店", "长沙", "中国", [], "chain", [
    "CGV影城岳麓",
    "CGV影城长沙岳麓店",
    "长沙岳麓CGV影城",
    "CGV影城长沙岳麓",
  ]),
  c("changsha-4b4704d0", "CGV影城德思勤店", "长沙", "中国", ["IMAX", "4DX", "ScreenX"], "chain", [
    "IMAX/4DX/ScreenX",
    "CGV影城德思勤",
    "CGV影城长沙德思勤店",
    "长沙德思勤CGV影城",
    "CGV影城长沙德思勤",
  ]),
  c("changsha-533e9696", "万象影城长沙万象城店", "长沙", "中国", ["IMAX激光"], "chain", [
    "万象影城长沙万象城IMAX激光店",
    "万象影城万象",
    "万象影城长沙万象店",
    "长沙万象万象影城",
    "万象影城长沙万象",
    "万象影城长沙万象城",
  ]),
  c("changsha-27d86c98", "万达影城桐梓坡店", "长沙", "中国", [], "chain", [
    "万达影城桐梓坡",
    "万达影城长沙桐梓坡店",
    "长沙桐梓坡万达影城",
    "万达影城长沙桐梓坡",
  ]),
  c("changsha-bf3449c1", "万达影城步步高星城天地店", "长沙", "中国", [], "chain", [
    "万达影城步步高星城天地",
    "万达影城长沙步步高星城天地店",
    "长沙步步高星城天地万达影城",
    "万达影城长沙步步高星城天地",
  ]),
  c("changsha-c60d8491", "万达影城解放路店", "长沙", "中国", ["IMAX激光"], "chain", [
    "万达影城解放路IMAX激光店",
    "万达影城解放",
    "万达影城长沙解放店",
    "长沙解放万达影城",
    "万达影城长沙解放",
    "万达影城解放路",
  ]),
  c("changsha-db94d006", "中影星美影城星沙天虹店", "长沙", "中国", [], "chain", [
    "中影星美星沙天虹",
    "中影星美影城长沙星沙天虹店",
    "长沙星沙天虹中影星美",
    "中影星美长沙星沙天虹",
    "中影星美影城星沙天虹",
  ]),
  c("changsha-f464cb61", "博纳影城洋湖天街店", "长沙", "中国", ["IMAX"], "chain", [
    "博纳影城洋湖天街IMAX店",
    "博纳影城洋湖天",
    "博纳影城长沙洋湖天店",
    "长沙洋湖天博纳影城",
    "博纳影城长沙洋湖天",
    "博纳影城洋湖天街",
  ]),
  c("changsha-0d7ae5de", "卢米埃影城王府井店", "长沙", "中国", [], "chain", [
    "LD厅",
    "卢米埃影城王府井",
    "卢米埃影城长沙王府井店",
    "长沙王府井卢米埃影城",
    "卢米埃影城长沙王府井",
  ]),
  c("changsha-8d8a462f", "完美世界影城友阿店", "长沙", "中国", [], "chain", [
    "完美世界影城友阿",
    "完美世界影城长沙友阿店",
    "长沙友阿完美世界影城",
    "完美世界影城长沙友阿",
  ]),
  c("changsha-59ef16fe", "悦方星美影城", "长沙", "中国", [], "chain", ["悦方星美"]),
  c("changsha-6f02099a", "横店电影城王府井店", "长沙", "中国", [], "chain", [
    "横店电影城王府井",
    "横店电影城长沙王府井店",
    "长沙王府井横店电影城",
    "横店电影城长沙王府井",
  ]),
  c("changsha-7a4095df", "金逸影城中建悦和店", "长沙", "中国", [], "chain", [
    "金逸影城中建悦和",
    "金逸影城长沙中建悦和店",
    "长沙中建悦和金逸影城",
    "金逸影城长沙中建悦和",
  ]),
  c("changsha-53770930", "金逸影城宁乡店", "长沙", "中国", [], "chain", [
    "杜比全景声巨幕",
    "金逸影城宁乡",
    "金逸影城长沙宁乡店",
    "长沙宁乡金逸影城",
    "金逸影城长沙宁乡",
  ]),
  c("changsha-8e9e5225", "金逸影城时代店", "长沙", "中国", [], "chain", [
    "金逸影城时代",
    "金逸影城长沙时代店",
    "长沙时代金逸影城",
    "金逸影城长沙时代",
  ]),
  /* 甘肃省 · 兰州 */
  c("lanzhou-31051e63", "万达影城城关万达广场店", "兰州", "中国", ["IMAX激光"], "chain", [
    "万达影城城关万达广场IMAX激光店",
    "万达影城城关",
    "万达影城兰州城关店",
    "兰州城关万达影城",
    "万达影城兰州城关",
    "万达影城城关万达广场",
  ]),
  c("lanzhou-49cfae0c", "万达影城康桥店", "兰州", "中国", [], "chain", [
    "万达影城康桥",
    "万达影城兰州康桥店",
    "兰州康桥万达影城",
    "万达影城兰州康桥",
  ]),
  c("lanzhou-e374dad3", "万达影城西固金城中心店", "兰州", "中国", [], "chain", [
    "万达影城西固金",
    "万达影城兰州西固金店",
    "兰州西固金万达影城",
    "万达影城兰州西固金",
    "万达影城西固金城中心",
  ]),
  c("lanzhou-deeae5ae", "星轶STARX安宁吾悦广场店", "兰州", "中国", [], "chain", [
    "星轶starx安宁吾悦",
    "星轶STARX影城兰州starx安宁吾悦店",
    "兰州starx安宁吾悦星轶",
    "星轶兰州starx安宁吾悦",
    "星轶STARX安宁吾悦广场",
  ]),
  c("lanzhou-b434603f", "空间站影城兰州店", "兰州", "中国", ["IMAX激光"], "chain", ["空间站影城兰州"]),
  /* 福建省 · 厦门 */
  c("xiamen-77c29e14", "万达影城SM广场店", "厦门", "中国", [], "chain", [
    "万达影城sm",
    "万达影城厦门sm店",
    "厦门sm万达影城",
    "万达影城厦门sm",
    "万达影城SM广场",
  ]),
  c("xiamen-0ba7a872", "万达影城海沧体育中心店", "厦门", "中国", [], "chain", [
    "万达影城海沧体育",
    "万达影城厦门海沧体育店",
    "厦门海沧体育万达影城",
    "万达影城厦门海沧体育",
    "万达影城海沧体育中心",
  ]),
  c("xiamen-add5c9c9", "万达影城海沧招商花园城店", "厦门", "中国", [], "chain", [
    "万达影城海沧招商花园",
    "万达影城厦门海沧招商花园店",
    "厦门海沧招商花园万达影城",
    "万达影城厦门海沧招商花园",
    "万达影城海沧招商花园城",
  ]),
  c("xiamen-57e61279", "万达影城湖里万达广场店", "厦门", "中国", [], "chain", [
    "万达影城湖里",
    "万达影城厦门湖里店",
    "厦门湖里万达影城",
    "万达影城厦门湖里",
    "万达影城湖里万达广场",
  ]),
  c("xiamen-1cc6f0d1", "万达影城集美万达广场店", "厦门", "中国", [], "chain", [
    "万达影城集美",
    "万达影城厦门集美店",
    "厦门集美万达影城",
    "万达影城厦门集美",
    "万达影城集美万达广场",
  ]),
  c("xiamen-1973647a", "上影国际影城同安宝龙店", "厦门", "中国", [], "chain", [
    "上影国际影城同安宝龙",
    "上影国际影城厦门同安宝龙店",
    "厦门同安宝龙上影国际影城",
    "上影国际影城厦门同安宝龙",
  ]),
  c("xiamen-4b5c506d", "中影国际影城杏林万科广场店", "厦门", "中国", [], "chain", [
    "中影国际影城杏林万科",
    "中影国际影城厦门杏林万科店",
    "厦门杏林万科中影国际影城",
    "中影国际影城厦门杏林万科",
    "中影国际影城杏林万科广场",
  ]),
  c("xiamen-32484a44", "中影星美影城杏林湾店", "厦门", "中国", ["中国巨幕"], "chain", [
    "中影星美杏林",
    "中影星美影城厦门杏林店",
    "厦门杏林中影星美",
    "中影星美厦门杏林",
    "中影星美影城杏林湾",
  ]),
  c("xiamen-6d9a0d65", "博纳影城大悦城店", "厦门", "中国", [], "chain", [
    "博纳影城大悦",
    "博纳影城厦门大悦店",
    "厦门大悦博纳影城",
    "博纳影城厦门大悦",
    "博纳影城大悦城",
  ]),
  c("xiamen-a0b8d625", "卢米埃影城宝龙一城店", "厦门", "中国", ["IMAX"], "chain", [
    "卢米埃影城宝龙一城IMAX店",
    "卢米埃影城宝龙一",
    "卢米埃影城厦门宝龙一店",
    "厦门宝龙一卢米埃影城",
    "卢米埃影城厦门宝龙一",
    "卢米埃影城宝龙一城",
  ]),
  c("xiamen-a63ce9ea", "寰映影城美岁城店", "厦门", "中国", [], "chain", [
    "寰映影城美岁",
    "寰映影城厦门美岁店",
    "厦门美岁寰映影城",
    "寰映影城厦门美岁",
    "寰映影城美岁城",
  ]),
  c("xiamen-010a6447", "幸福蓝海国际影城集美世茂广场店", "厦门", "中国", ["IMAX"], "chain", [
    "幸福蓝海国际影城集美世茂广场IMAX店",
    "幸福蓝海国际影城集美世茂",
    "幸福蓝海国际影城厦门集美世茂店",
    "厦门集美世茂幸福蓝海国际影城",
    "幸福蓝海国际影城厦门集美世茂",
    "幸福蓝海国际影城集美世茂广场",
  ]),
  c("xiamen-5a4af9b3", "金逸影城文艺店", "厦门", "中国", [], "chain", [
    "金逸影城文艺",
    "金逸影城厦门文艺店",
    "厦门文艺金逸影城",
    "金逸影城厦门文艺",
  ]),
  c("xiamen-2235680d", "金逸影城明发店", "厦门", "中国", [], "chain", [
    "金逸影城明发",
    "金逸影城厦门明发店",
    "厦门明发金逸影城",
    "金逸影城厦门明发",
  ]),
  /* 福建省 · 宁德 */
  c("ningde-7f92ebef", "万达影城广场店", "宁德", "中国", [], "chain", ["万达影城广场"]),
  /* 福建省 · 泉州 */
  c("quanzhou-7d6a4c69", "万达影城城东万达广场店", "泉州", "中国", [], "chain", [
    "万达影城城东",
    "万达影城泉州城东店",
    "泉州城东万达影城",
    "万达影城泉州城东",
    "万达影城城东万达广场",
  ]),
  c("quanzhou-6941ca7e", "金逸影城宝龙店", "泉州", "中国", [], "chain", [
    "金逸影城宝龙巨幕店",
    "金逸影城宝龙",
    "金逸影城泉州宝龙店",
    "泉州宝龙金逸影城",
    "金逸影城泉州宝龙",
  ]),
  c("quanzhou-a6ceee0d", "金逸影城晋江SM广场万达店", "泉州", "中国", [], "chain", [
    "金逸影城sm广场",
    "金逸影城泉州sm广场店",
    "泉州sm广场金逸影城",
    "金逸影城泉州sm广场",
    "金逸影城晋江SM广场万达",
  ]),
  /* 福建省 · 漳州 */
  c("zhangzhou-21eb2a99", "万达影城碧湖万达广场店", "漳州", "中国", [], "chain", [
    "万达影城碧湖",
    "万达影城漳州碧湖店",
    "漳州碧湖万达影城",
    "万达影城漳州碧湖",
    "万达影城碧湖万达广场",
  ]),
  c("zhangzhou-8a53c301", "金逸影城特房T.ONE店", "漳州", "中国", [], "chain", [
    "金逸影城特房t.one",
    "金逸影城漳州特房t.one店",
    "漳州特房t.one金逸影城",
    "金逸影城漳州特房t.one",
  ]),
  /* 福建省 · 福州 */
  c("fuzhou-f2d9181b", "CGV影城东二环店", "福州", "中国", [], "chain", [
    "CGV影城东二环",
    "CGV影城福州东二环店",
    "福州东二环CGV影城",
    "CGV影城福州东二环",
  ]),
  c("fuzhou-aa0a800f", "万达影城福清广场店", "福州", "中国", [], "chain", ["万达影城福清广场"]),
  c("fuzhou-abf631db", "中影国际影城泰禾店", "福州", "中国", [], "chain", [
    "中影国际影城泰禾",
    "中影国际影城福州泰禾店",
    "福州泰禾中影国际影城",
    "中影国际影城福州泰禾",
  ]),
  c("fuzhou-7e9c9f36", "中瑞国际影城三坊七巷店", "福州", "中国", [], "chain", [
    "中瑞国际三坊七巷",
    "中瑞国际影城福州三坊七巷店",
    "福州三坊七巷中瑞国际",
    "中瑞国际福州三坊七巷",
    "中瑞国际影城三坊七巷",
  ]),
  c("fuzhou-8967581b", "中瑞大地影城", "福州", "中国", [], "chain", []),
  c("fuzhou-c34cfe46", "春天国际影城世欧广场店", "福州", "中国", [], "chain", [
    "春天国际世欧",
    "春天国际影城福州世欧店",
    "福州世欧春天国际",
    "春天国际福州世欧",
    "春天国际影城世欧广场",
  ]),
  c("fuzhou-1d30670d", "苏宁影城苏宁广场店", "福州", "中国", ["中国巨幕"], "chain", [
    "苏宁影城苏宁广场CGS中国巨幕店",
    "苏宁影城苏宁",
    "苏宁影城福州苏宁店",
    "福州苏宁苏宁影城",
    "苏宁影城福州苏宁",
    "苏宁影城苏宁广场",
  ]),
  c("fuzhou-26198d80", "金逸影城宝龙店", "福州", "中国", [], "chain", [
    "金逸影城宝龙",
    "金逸影城福州宝龙店",
    "福州宝龙金逸影城",
    "金逸影城福州宝龙",
  ]),
  c("fuzhou-8f34f32a", "金逸影城紫阳店", "福州", "中国", [], "chain", [
    "金逸影城紫阳",
    "金逸影城福州紫阳店",
    "福州紫阳金逸影城",
    "金逸影城福州紫阳",
  ]),
  /* 福建省 · 福清 */
  c("fuqing-195da9db", "万达影城广场店", "福清", "中国", [], "chain", ["万达影城广场"]),
  /* 福建省 · 莆田 */
  c("putian-57510d6c", "万达影城广场店", "莆田", "中国", [], "chain", ["万达影城广场"]),
  c("putian-5be9ac42", "保利万和全沙发影城", "莆田", "中国", ["激光巨幕"], "chain", [
    "保利万和全沙发激光巨幕影城",
    "保利万和全沙发",
    "保利万和莆田全沙发店",
    "莆田全沙发保利万和",
    "保利万和莆田全沙发",
  ]),
  /* 贵州省 · 贵阳 */
  c("guiyang-f1263862", "万象影城城店", "贵阳", "中国", ["Dolby Cinema"], "chain", [
    "万象影城城杜比巨幕店",
    "万象影城城",
  ]),
  c("guiyang-2a382852", "万象影城店", "贵阳", "中国", [], "chain", [
    "万象影城HALO巨幕店",
    "万象影城",
  ]),
  c("guiyang-b67c129a", "万达影城观山湖店", "贵阳", "中国", [], "chain", [
    "万达影城观山湖",
    "万达影城贵阳观山湖店",
    "贵阳观山湖万达影城",
    "万达影城贵阳观山湖",
  ]),
  c("guiyang-9a11b73d", "中影星美VIP砂之船机场店", "贵阳", "中国", [], "chain", [
    "中影星美vip砂之船机",
    "中影星美影城贵阳vip砂之船机店",
    "贵阳vip砂之船机中影星美",
    "中影星美贵阳vip砂之船机",
    "中影星美VIP砂之船机场",
  ]),
  c("guiyang-f5559eab", "博悦汇影城壹号店", "贵阳", "中国", ["IMAX"], "chain", [
    "博悦汇影城壹号IMAX店",
    "博悦汇壹号",
    "博悦汇影城贵阳壹号店",
    "贵阳壹号博悦汇",
    "博悦汇贵阳壹号",
    "博悦汇影城壹号",
  ]),
  c("guiyang-6eff12a7", "卢米埃影城花溪万科店", "贵阳", "中国", ["IMAX"], "chain", [
    "卢米埃影城花溪万科IMAX店",
    "卢米埃影城花溪万科",
    "卢米埃影城贵阳花溪万科店",
    "贵阳花溪万科卢米埃影城",
    "卢米埃影城贵阳花溪万科",
  ]),
  c("guiyang-192a0840", "横店电影城贵阳店", "贵阳", "中国", [], "chain", ["横店电影城贵阳"]),
  c("guiyang-c3efcfc3", "英嘉SPACE世纪金源店", "贵阳", "中国", ["CINITY"], "chain", [
    "英嘉CINITY SPACE世纪金源店",
    "英嘉space世纪金源",
    "英嘉国际影城贵阳space世纪金源店",
    "贵阳space世纪金源英嘉",
    "英嘉贵阳space世纪金源",
  ]),
  c("guiyang-a273a0d3", "英嘉国际影城海豚广场店", "贵阳", "中国", [], "chain", [
    "英嘉国际影城海豚",
    "英嘉国际影城贵阳海豚店",
    "贵阳海豚英嘉国际影城",
    "英嘉国际影城贵阳海豚",
    "英嘉国际影城海豚广场",
  ]),
  /* 贵州省 · 遵义 */
  c("zunyi-30e67133", "星轶STARX红花岗吾悦广场店", "遵义", "中国", [], "chain", [
    "星轶starx红花岗吾悦",
    "星轶STARX影城遵义starx红花岗吾悦店",
    "遵义starx红花岗吾悦星轶",
    "星轶遵义starx红花岗吾悦",
    "星轶STARX红花岗吾悦广场",
  ]),
  /* 辽宁省 · 丹东 */
  c("dandong-a8180c68", "万达影城广场店", "丹东", "中国", [], "chain", ["万达影城广场"]),
  /* 辽宁省 · 大连 */
  c("dalian-832e8752", "万达影城一方广场店", "大连", "中国", [], "chain", [
    "万达影城一方",
    "万达影城大连一方店",
    "大连一方万达影城",
    "万达影城大连一方",
    "万达影城一方广场",
  ]),
  c("dalian-2fd138e5", "万达影城华府悦荟广场店", "大连", "中国", [], "chain", [
    "万达影城华府悦荟",
    "万达影城大连华府悦荟店",
    "大连华府悦荟万达影城",
    "万达影城大连华府悦荟",
    "万达影城华府悦荟广场",
  ]),
  c("dalian-07b8193c", "万达影城港汇中心店", "大连", "中国", [], "chain", ["万达影城港汇中心"]),
  c("dalian-dc0961d0", "万达影城高新万达广场店", "大连", "中国", [], "chain", [
    "万达影城高新",
    "万达影城大连高新店",
    "大连高新万达影城",
    "万达影城大连高新",
    "万达影城高新万达广场",
  ]),
  c("dalian-28306077", "大地影院新华绿洲店", "大连", "中国", [], "chain", [
    "大地影院新华绿洲",
    "大地影院大连新华绿洲店",
    "大连新华绿洲大地影院",
    "大地影院大连新华绿洲",
  ]),
  /* 辽宁省 · 抚顺 */
  c("fushun-e1a4b2e8", "万达影城广场店", "抚顺", "中国", [], "chain", ["万达影城广场"]),
  /* 辽宁省 · 沈阳 */
  c("shenyang-f2a05dd8", "万达影城北一路店", "沈阳", "中国", [], "chain", [
    "万达影城北一",
    "万达影城沈阳北一店",
    "沈阳北一万达影城",
    "万达影城沈阳北一",
    "万达影城北一路",
  ]),
  c("shenyang-6121e1bb", "万达影城奥体店", "沈阳", "中国", ["IMAX激光"], "chain", [
    "万达影城奥体",
    "万达影城沈阳奥体店",
    "沈阳奥体万达影城",
    "万达影城沈阳奥体",
  ]),
  c("shenyang-2100626c", "万达影城沈北店", "沈阳", "中国", [], "chain", [
    "万达影城沈北",
    "万达影城沈阳沈北店",
    "沈阳沈北万达影城",
    "万达影城沈阳沈北",
  ]),
  c("shenyang-edc1a4ca", "万达影城浑南店", "沈阳", "中国", [], "chain", [
    "万达影城浑南",
    "万达影城沈阳浑南店",
    "沈阳浑南万达影城",
    "万达影城沈阳浑南",
  ]),
  c("shenyang-12ce13ad", "万达影城铁西店", "沈阳", "中国", [], "chain", [
    "万达影城铁西",
    "万达影城沈阳铁西店",
    "沈阳铁西万达影城",
    "万达影城沈阳铁西",
  ]),
  c("shenyang-14f9a8e8", "中影国际影城百联店", "沈阳", "中国", [], "chain", [
    "中影国际影城百联",
    "中影国际影城沈阳百联店",
    "沈阳百联中影国际影城",
    "中影国际影城沈阳百联",
  ]),
  c("shenyang-d147ee2a", "乐天新东北影城松山店", "沈阳", "中国", [], "chain", []),
  c("shenyang-4b19fcc6", "今世界影城龙之梦大都汇店", "沈阳", "中国", [], "chain", [
    "今世界影城本地龙之梦大都汇店",
    "本地今世界影城龙之梦大都汇店",
    "今世界龙之梦大",
    "今世界影城沈阳龙之梦大店",
    "沈阳龙之梦大今世界",
    "今世界沈阳龙之梦大",
    "今世界影城龙之梦大都汇",
  ]),
  c("shenyang-fa91902c", "保利国际影城K11店", "沈阳", "中国", [], "chain", [
    "保利国际影城k11",
    "保利国际影城沈阳k11店",
    "沈阳k11保利国际影城",
    "保利国际影城沈阳k11",
  ]),
  c("shenyang-af4004c3", "光陆影城", "沈阳", "中国", [], "chain", []),
  c("shenyang-6660894e", "华谊兄弟影城大悦城店", "沈阳", "中国", [], "chain", [
    "华谊兄弟大悦",
    "华谊兄弟影城沈阳大悦店",
    "沈阳大悦华谊兄弟",
    "华谊兄弟沈阳大悦",
    "华谊兄弟影城大悦城",
  ]),
  c("shenyang-3c5cb40f", "卢米埃影城万象汇店", "沈阳", "中国", [], "chain", [
    "卢米埃影城万象",
    "卢米埃影城沈阳万象店",
    "沈阳万象卢米埃影城",
    "卢米埃影城沈阳万象",
    "卢米埃影城万象汇",
  ]),
  c("shenyang-866d6c21", "星美国际影城", "沈阳", "中国", [], "chain", []),
  c("shenyang-ee96c539", "星轶STARX吾悦广场旗舰店", "沈阳", "中国", [], "chain", [
    "星轶starx吾悦广场旗舰",
    "星轶STARX影城沈阳starx吾悦广场旗舰店",
    "沈阳starx吾悦广场旗舰星轶",
    "星轶沈阳starx吾悦广场旗舰",
  ]),
  c("shenyang-bc8544f6", "金逸影城龙之梦店", "沈阳", "中国", [], "chain", [
    "金逸影城龙之梦",
    "金逸影城沈阳龙之梦店",
    "沈阳龙之梦金逸影城",
    "金逸影城沈阳龙之梦",
  ]),
  /* 重庆市 · 重庆 */
  c("chongqing-c13f07e0", "UME影城两江新区店", "重庆", "中国", [], "chain", [
    "UME影城两江新区",
    "UME影城重庆两江新区店",
    "重庆两江新区UME影城",
    "UME影城重庆两江新区",
  ]),
  c("chongqing-a9033a70", "UME影城九龙坡店", "重庆", "中国", [], "chain", [
    "UME影城九龙坡",
    "UME影城重庆九龙坡店",
    "重庆九龙坡UME影城",
    "UME影城重庆九龙坡",
  ]),
  c("chongqing-bc5d2543", "UME影城北碚店", "重庆", "中国", [], "chain", [
    "UME影城北碚",
    "UME影城重庆北碚店",
    "重庆北碚UME影城",
    "UME影城重庆北碚",
  ]),
  c("chongqing-86a0c2d4", "UME影城南滨店", "重庆", "中国", [], "chain", [
    "UME影城南滨",
    "UME影城重庆南滨店",
    "重庆南滨UME影城",
    "UME影城重庆南滨",
  ]),
  c("chongqing-acb20b20", "UME影城沙坪坝店", "重庆", "中国", [], "chain", [
    "UME影城沙坪坝",
    "UME影城重庆沙坪坝店",
    "重庆沙坪坝UME影城",
    "UME影城重庆沙坪坝",
  ]),
  c("chongqing-faeb6785", "UME影城金沙天街店", "重庆", "中国", [], "chain", [
    "UME影城金沙天",
    "UME影城重庆金沙天店",
    "重庆金沙天UME影城",
    "UME影城重庆金沙天",
    "UME影城金沙天街",
  ]),
  c("chongqing-6649949f", "CGV星聚汇影城U城店", "重庆", "中国", [], "chain", [
    "星聚汇U城",
    "CGV星聚汇U城",
    "大学城U城店",
    "U城店影城",
  ]),
  c("chongqing-7a94d2ff", "万象影城城店", "重庆", "中国", [], "chain", ["万象影城城"]),
  c("chongqing-ae49a525", "万达影城SM广场店", "重庆", "中国", [], "chain", [
    "万达影城sm",
    "万达影城重庆sm店",
    "重庆sm万达影城",
    "万达影城重庆sm",
    "万达影城SM广场",
  ]),
  c("chongqing-fbd1366c", "万达影城万州万达广场店", "重庆", "中国", [], "chain", [
    "万达影城万州",
    "万达影城重庆万州店",
    "重庆万州万达影城",
    "万达影城重庆万州",
    "万达影城万州万达广场",
  ]),
  c("chongqing-1fae8336", "万达影城二郎店", "重庆", "中国", [], "chain", [
    "万达影城二郎",
    "万达影城重庆二郎店",
    "重庆二郎万达影城",
    "万达影城重庆二郎",
  ]),
  c("chongqing-269750c2", "万达影城北碚店", "重庆", "中国", [], "chain", [
    "万达影城北碚",
    "万达影城重庆北碚店",
    "重庆北碚万达影城",
    "万达影城重庆北碚",
  ]),
  c("chongqing-2249693c", "万达影城大坪店", "重庆", "中国", [], "chain", [
    "万达影城大坪",
    "万达影城重庆大坪店",
    "重庆大坪万达影城",
    "万达影城重庆大坪",
  ]),
  c("chongqing-a15c9eb4", "万达影城大融城店", "重庆", "中国", [], "chain", [
    "万达影城江北大融城店",
    "江北万达影城大融城店",
    "万达影城大融",
    "万达影城重庆大融店",
    "重庆大融万达影城",
    "万达影城重庆大融",
    "万达影城大融城",
  ]),
  c("chongqing-3d985bda", "万达影城巴南万达广场店", "重庆", "中国", [], "chain", [
    "万达影城巴南",
    "万达影城重庆巴南店",
    "重庆巴南万达影城",
    "万达影城重庆巴南",
    "万达影城巴南万达广场",
  ]),
  c("chongqing-1f9e30c0", "万达影城财富中心店", "重庆", "中国", [], "chain", [
    "万达影城财富",
    "万达影城重庆财富店",
    "重庆财富万达影城",
    "万达影城重庆财富",
    "万达影城财富中心",
  ]),
  c("chongqing-f9fe40d7", "保利万和人和街店", "重庆", "中国", [], "chain", [
    "保利万和人和",
    "保利万和重庆人和店",
    "重庆人和保利万和",
    "保利万和重庆人和",
    "保利万和人和街",
  ]),
  c("chongqing-4e8e11be", "保利万和壹街店", "重庆", "中国", [], "chain", ["保利万和壹街"]),
  c("chongqing-9d8d5c7f", "保利万和熙街店", "重庆", "中国", [], "chain", ["保利万和熙街"]),
  c("chongqing-43cbc840", "保利万和金港店", "重庆", "中国", [], "chain", ["保利万和金港"]),
  c("chongqing-244093ac", "华谊兄弟影城南坪百联店", "重庆", "中国", [], "chain", [
    "华谊兄弟南坪百联",
    "华谊兄弟影城重庆南坪百联店",
    "重庆南坪百联华谊兄弟",
    "华谊兄弟重庆南坪百联",
    "华谊兄弟影城南坪百联",
  ]),
  c("chongqing-e1ea9be2", "华谊兄弟影城袁家岗店", "重庆", "中国", [], "chain", [
    "华谊兄弟袁家岗",
    "华谊兄弟影城重庆袁家岗店",
    "重庆袁家岗华谊兄弟",
    "华谊兄弟重庆袁家岗",
    "华谊兄弟影城袁家岗",
  ]),
  c("chongqing-a4f5bed7", "博纳影城恒兴店", "重庆", "中国", [], "chain", [
    "博纳影城恒兴",
    "博纳影城重庆恒兴店",
    "重庆恒兴博纳影城",
    "博纳影城重庆恒兴",
  ]),
  c("chongqing-3d674809", "博纳影城月鑫店", "重庆", "中国", [], "chain", [
    "博纳影城月鑫",
    "博纳影城重庆月鑫店",
    "重庆月鑫博纳影城",
    "博纳影城重庆月鑫",
  ]),
  c("chongqing-afa8487e", "大地影院大洋百货店", "重庆", "中国", [], "chain", [
    "大地影院大洋百货",
    "大地影院重庆大洋百货店",
    "重庆大洋百货大地影院",
    "大地影院重庆大洋百货",
  ]),
  c("chongqing-c2d4b407", "大地影院渝能明日广场店", "重庆", "中国", [], "chain", [
    "大地影院渝能明日",
    "大地影院重庆渝能明日店",
    "重庆渝能明日大地影院",
    "大地影院重庆渝能明日",
    "大地影院渝能明日广场",
  ]),
  c("chongqing-eaa083e7", "大地影院皇庭珠宝城店", "重庆", "中国", [], "chain", [
    "大地影院皇庭珠宝",
    "大地影院重庆皇庭珠宝店",
    "重庆皇庭珠宝大地影院",
    "大地影院重庆皇庭珠宝",
    "大地影院皇庭珠宝城",
  ]),
  c("chongqing-291c5cc8", "太平洋影城半岛逸景店", "重庆", "中国", [], "chain", [
    "太平洋影城大渡口半岛逸景店",
    "大渡口太平洋影城半岛逸景店",
    "太平洋影城半岛逸景",
    "太平洋影城重庆半岛逸景店",
    "重庆半岛逸景太平洋影城",
    "太平洋影城重庆半岛逸景",
  ]),
  c("chongqing-571c16ae", "完美世界影城万州鸿鸥店", "重庆", "中国", [], "chain", [
    "完美世界影城万州鸿鸥杜比全景声巨幕店",
    "完美世界影城万州鸿鸥",
    "完美世界影城重庆万州鸿鸥店",
    "重庆万州鸿鸥完美世界影城",
    "完美世界影城重庆万州鸿鸥",
  ]),
  c("chongqing-f7c5342a", "完美世界影城永川中央大街店", "重庆", "中国", [], "chain", [
    "完美世界影城永川中央大",
    "完美世界影城重庆永川中央大店",
    "重庆永川中央大完美世界影城",
    "完美世界影城重庆永川中央大",
    "完美世界影城永川中央大街",
  ]),
  c("chongqing-0993c650", "完美世界影城爱融荟城店", "重庆", "中国", [], "chain", [
    "完美世界影城爱融荟",
    "完美世界影城重庆爱融荟店",
    "重庆爱融荟完美世界影城",
    "完美世界影城重庆爱融荟",
    "完美世界影城爱融荟城",
  ]),
  c("chongqing-52f0c75c", "建设电影院", "重庆", "中国", [], "chain", [
    "建设电影院九龙坡",
    "九龙坡建设电影院",
  ]),
  c("chongqing-bca65439", "新幕影城解放碑八一广场店", "重庆", "中国", ["IMAX"], "chain", [
    "新幕IMAX解放碑八一广场店",
    "新幕解放碑八一",
    "新幕影城重庆解放碑八一店",
    "重庆解放碑八一新幕",
    "新幕重庆解放碑八一",
    "新幕影城解放碑八一广场",
  ]),
  c("chongqing-22e6db0b", "CGV星聚汇影城新牌坊店", "重庆", "中国", [], "chain", [
    "星聚汇新牌坊",
    "CGV星聚汇新牌坊",
    "新牌坊店影城",
  ]),
  c("chongqing-dc12267c", "CGV星聚汇影城来福士店", "重庆", "中国", [], "chain", [
    "星聚汇来福士",
    "CGV星聚汇来福士",
    "来福士店影城",
  ]),
  c("chongqing-cgv-guanyinqiao", "CGV星聚汇影城观音桥店", "重庆", "中国", [], "chain", ["CGV星聚汇观音桥", "星聚汇观音桥", "CGV星聚汇影城观音桥"]),
  c("chongqing-0d5a1abd", "横店电影城南岸店", "重庆", "中国", [], "chain", [
    "横店电影城南岸",
    "横店电影城重庆南岸店",
    "重庆南岸横店电影城",
    "横店电影城重庆南岸",
  ]),
  c("chongqing-2023b65f", "横店电影城煌华店", "重庆", "中国", [], "chain", [
    "横店电影城煌华",
    "横店电影城重庆煌华店",
    "重庆煌华横店电影城",
    "横店电影城重庆煌华",
  ]),
  c("chongqing-a633c0df", "百丽宫影城IFS店", "重庆", "中国", [], "chain", [
    "百丽宫影城ifs",
    "百丽宫影城重庆ifs店",
    "重庆ifs百丽宫影城",
    "百丽宫影城重庆ifs",
  ]),
  c("chongqing-21096257", "百丽宫影城协信店", "重庆", "中国", [], "chain", [
    "百丽宫影城协信",
    "百丽宫影城重庆协信店",
    "重庆协信百丽宫影城",
    "百丽宫影城重庆协信",
  ]),
  c("chongqing-63323579", "百丽宫影城天地店", "重庆", "中国", [], "chain", [
    "百丽宫影城天地",
    "百丽宫影城重庆天地店",
    "重庆天地百丽宫影城",
    "百丽宫影城重庆天地",
  ]),
  c("chongqing-47803b9a", "英皇电影城新光天地店", "重庆", "中国", [], "chain", [
    "英皇电影城新光天地",
    "英皇电影城重庆新光天地店",
    "重庆新光天地英皇电影城",
    "英皇电影城重庆新光天地",
  ]),
  c("chongqing-ee4a527e", "CGV星聚汇影城茶园店", "重庆", "中国", [], "chain", [
    "星聚汇茶园",
    "CGV星聚汇茶园",
    "茶园店影城",
  ]),
  c("chongqing-74824927", "越界影城大学城店", "重庆", "中国", [], "chain", [
    "越界大学",
    "越界影城重庆大学店",
    "重庆大学越界",
    "越界重庆大学",
    "越界影城大学城",
  ]),
  c("chongqing-c16c73f2", "金逸影城中交丽景店", "重庆", "中国", [], "chain", [
    "金逸影城大渡口中交丽景店",
    "大渡口金逸影城中交丽景店",
    "金逸影城中交丽景",
    "金逸影城重庆中交丽景店",
    "重庆中交丽景金逸影城",
    "金逸影城重庆中交丽景",
  ]),
  c("chongqing-7a1e7187", "金逸影城兰亭店", "重庆", "中国", ["IMAX"], "chain", [
    "金逸影城兰亭IMAX店",
    "金逸影城兰亭",
    "金逸影城重庆兰亭店",
    "重庆兰亭金逸影城",
    "金逸影城重庆兰亭",
  ]),
  c("chongqing-a350e5dc", "金逸影城华辰店", "重庆", "中国", [], "chain", [
    "金逸影城华辰",
    "金逸影城重庆华辰店",
    "重庆华辰金逸影城",
    "金逸影城重庆华辰",
  ]),
  c("chongqing-50e9d728", "金逸影城名汇店", "重庆", "中国", [], "chain", [
    "金逸影城南岸名汇店",
    "南岸金逸影城名汇店",
    "金逸影城名汇",
  ]),
  c("chongqing-d8e21836", "金逸影城大悦城店", "重庆", "中国", ["IMAX"], "chain", [
    "金逸影城大悦城IMAX店",
    "金逸影城大悦",
    "金逸影城重庆大悦店",
    "重庆大悦金逸影城",
    "金逸影城重庆大悦",
    "金逸影城大悦城",
  ]),
  c("chongqing-8be69b7c", "CGV星聚汇影城鱼洞店", "重庆", "中国", [], "chain", [
    "星聚汇鱼洞",
    "CGV星聚汇鱼洞",
    "巴南鱼洞店",
    "鱼洞店影城",
  ]),
  /* 陕西省 · 宝鸡 */
  c("baoji-485ef44b", "奥斯卡国际影城银泰城店", "宝鸡", "中国", [], "chain", [
    "奥斯卡国际影城银泰",
    "奥斯卡国际影城宝鸡银泰店",
    "宝鸡银泰奥斯卡国际影城",
    "奥斯卡国际影城宝鸡银泰",
    "奥斯卡国际影城银泰城",
  ]),
  /* 陕西省 · 榆林 */
  c("yulin-81daad73", "万达影城广场店", "榆林", "中国", [], "chain", ["万达影城广场"]),
  /* 陕西省 · 渭南 */
  c("weinan-6edfcc5b", "奥斯卡国际影城渭南店", "渭南", "中国", [], "chain", ["奥斯卡国际影城渭南"]),
  c("weinan-570f725f", "苏宁影城信达广场店", "渭南", "中国", [], "chain", [
    "苏宁影城信达",
    "苏宁影城渭南信达店",
    "渭南信达苏宁影城",
    "苏宁影城渭南信达",
    "苏宁影城信达广场",
  ]),
  /* 陕西省 · 西安 */
  c("xian-cccac715", "1929电影公园唐延中心店", "西安", "中国", [], "chain", [
    "1929电影公园唐延",
    "1929电影公园西安唐延店",
    "西安唐延1929电影公园",
    "1929电影公园西安唐延",
    "1929电影公园唐延中心",
  ]),
  c("xian-ce5428e0", "CGV影城万和城店", "西安", "中国", ["4DX"], "chain", [
    "CGV影城万和城4DX店",
    "CGV影城万和",
    "CGV影城西安万和店",
    "西安万和CGV影城",
    "CGV影城西安万和",
    "CGV影城万和城",
  ]),
  c("xian-1c89e87c", "CGV影城印象城店", "西安", "中国", ["IMAX"], "chain", [
    "CGV影城印象城IMAX店",
    "CGV影城印象",
    "CGV影城西安印象店",
    "西安印象CGV影城",
    "CGV影城西安印象",
    "CGV影城印象城",
  ]),
  c("xian-3b8ad17b", "SFC上影影城龙湖店", "西安", "中国", [], "chain", [
    "SFC上影影城曲江天街龙湖店",
    "曲江天街SFC上影影城龙湖店",
    "SFC上影影城龙湖",
    "SFC上影影城西安龙湖店",
    "西安龙湖SFC上影影城",
    "SFC上影影城西安龙湖",
  ]),
  c("xian-186c97e9", "UME影城小寨MOMOPARK店", "西安", "中国", [], "chain", [
    "UME影城小寨momopark",
    "UME影城西安小寨momopark店",
    "西安小寨momoparkUME影城",
    "UME影城西安小寨momopark",
  ]),
  c("xian-3190716f", "万象影城城店", "西安", "中国", ["IMAX激光"], "chain", [
    "万象影城城激光IMAX店",
    "万象影城城",
  ]),
  c("xian-b8536d45", "万达影城大寨路店", "西安", "中国", [], "chain", [
    "万达影城大寨",
    "万达影城西安大寨店",
    "西安大寨万达影城",
    "万达影城西安大寨",
    "万达影城大寨路",
  ]),
  c("xian-8db9509c", "万达影城大明宫万达广场店", "西安", "中国", ["IMAX"], "chain", [
    "万达影城大明宫万达广场IMAX店",
    "万达影城大明宫",
    "万达影城西安大明宫店",
    "西安大明宫万达影城",
    "万达影城西安大明宫",
    "万达影城大明宫万达广场",
  ]),
  c("xian-561943ee", "万达影城开元商城西旺店", "西安", "中国", [], "chain", [
    "万达影城开元商城西旺",
    "万达影城西安开元商城西旺店",
    "西安开元商城西旺万达影城",
    "万达影城西安开元商城西旺",
  ]),
  c("xian-cdc95b99", "万达影城民乐园万达广场店", "西安", "中国", ["IMAX激光"], "chain", [
    "万达影城民乐园万达广场激光IMAX店",
    "万达影城民乐园",
    "万达影城西安民乐园店",
    "西安民乐园万达影城",
    "万达影城西安民乐园",
    "万达影城民乐园万达广场",
  ]),
  c("xian-ecb10198", "万达影城碑林万达广场店", "西安", "中国", ["IMAX"], "chain", [
    "万达影城碑林万达广场IMAX店",
    "万达影城碑林",
    "万达影城西安碑林店",
    "西安碑林万达影城",
    "万达影城西安碑林",
    "万达影城碑林万达广场",
  ]),
  c("xian-fd5e66e8", "万达影城龙城铭园店", "西安", "中国", ["IMAX"], "chain", [
    "万达影城龙城铭园IMAX店",
    "万达影城龙城铭园",
    "万达影城西安龙城铭园店",
    "西安龙城铭园万达影城",
    "万达影城西安龙城铭园",
  ]),
  c("xian-73b86d43", "中影影城西影店— studio-adjacent店", "西安", "中国", ["CINITY"], "chain", [
    "西影TIME",
    "中影影城西影CINITY店— studio-adjacent店",
    "中影西影店studioadjacent",
    "中影影城西安西影店studioadjacent店",
    "西安西影店studioadjacent中影",
    "中影西安西影店studioadjacent",
    "中影影城西影店— studio-adjacent",
  ]),
  c("xian-f087f622", "博纳影城大悦城店", "西安", "中国", ["IMAX"], "chain", [
    "博纳影城大悦城IMAX店",
    "博纳影城大悦",
    "博纳影城西安大悦店",
    "西安大悦博纳影城",
    "博纳影城西安大悦",
    "博纳影城大悦城",
  ]),
  c("xian-404a346d", "博纳影城朱雀店", "西安", "中国", [], "chain", [
    "博纳影城朱雀",
    "博纳影城西安朱雀店",
    "西安朱雀博纳影城",
    "博纳影城西安朱雀",
  ]),
  c("xian-f021cbb5", "卢米埃影城凯德广场店", "西安", "中国", [], "chain", [
    "卢米埃影城凯德",
    "卢米埃影城西安凯德店",
    "西安凯德卢米埃影城",
    "卢米埃影城西安凯德",
    "卢米埃影城凯德广场",
  ]),
  c("xian-4a500770", "卢米埃影城曲江创意谷店", "西安", "中国", ["IMAX"], "chain", [
    "卢米埃影城曲江创意谷IMAX杜比全景声店",
    "卢米埃影城曲江创意谷",
    "卢米埃影城西安曲江创意谷店",
    "西安曲江创意谷卢米埃影城",
    "卢米埃影城西安曲江创意谷",
  ]),
  c("xian-4cf0dc54", "和平电影院", "西安", "中国", [], "chain", ["和平"]),
  c("xian-fe2dbad6", "奥斯卡国际影城华清广场店", "西安", "中国", [], "chain", [
    "奥斯卡国际影城华清",
    "奥斯卡国际影城西安华清店",
    "西安华清奥斯卡国际影城",
    "奥斯卡国际影城西安华清",
    "奥斯卡国际影城华清广场",
  ]),
  c("xian-dc20beef", "奥斯卡国际影城幸福林带店", "西安", "中国", [], "chain", [
    "奥斯卡国际影城幸福林带",
    "奥斯卡国际影城西安幸福林带店",
    "西安幸福林带奥斯卡国际影城",
    "奥斯卡国际影城西安幸福林带",
  ]),
  c("xian-c8838c52", "奥斯卡国际影城荣民时代广场店", "西安", "中国", ["中国巨幕"], "chain", [
    "奥斯卡国际影城荣民时代广场中国巨幕店",
    "奥斯卡国际影城荣民时代",
    "奥斯卡国际影城西安荣民时代店",
    "西安荣民时代奥斯卡国际影城",
    "奥斯卡国际影城西安荣民时代",
    "奥斯卡国际影城荣民时代广场",
  ]),
  c("xian-8ff41662", "奥斯卡国际影城骡马市店", "西安", "中国", [], "chain", [
    "奥斯卡国际影城骡马市",
    "奥斯卡国际影城西安骡马市店",
    "西安骡马市奥斯卡国际影城",
    "奥斯卡国际影城西安骡马市",
  ]),
  c("xian-73ef8fcd", "奥斯卡国际影城高新科技路店", "西安", "中国", [], "chain", [
    "奥斯卡国际影城高新科技",
    "奥斯卡国际影城西安高新科技店",
    "西安高新科技奥斯卡国际影城",
    "奥斯卡国际影城西安高新科技",
    "奥斯卡国际影城高新科技路",
  ]),
  c("xian-331ce8ff", "文投国际影城光子数创广场店", "西安", "中国", [], "chain", [
    "文投国际影城光子巨幕数创广场店",
    "文投国际光子数创",
    "文投国际影城西安光子数创店",
    "西安光子数创文投国际",
    "文投国际西安光子数创",
    "文投国际影城光子数创广场",
  ]),
  c("xian-90366678", "文投国际影城太奥店", "西安", "中国", [], "chain", [
    "文投国际太奥",
    "文投国际影城西安太奥店",
    "西安太奥文投国际",
    "文投国际西安太奥",
    "文投国际影城太奥",
  ]),
  c("xian-81060bfc", "文投国际影城朝阳门益田店", "西安", "中国", ["中国巨幕"], "chain", [
    "文投国际影城朝阳门益田中国巨幕店",
    "文投国际朝阳门益田",
    "文投国际影城西安朝阳门益田店",
    "西安朝阳门益田文投国际",
    "文投国际西安朝阳门益田",
    "文投国际影城朝阳门益田",
  ]),
  c("xian-6f7f952f", "星轶STARX沣东吾悦广场店", "西安", "中国", [], "chain", [
    "星轶starx沣东吾悦",
    "星轶STARX影城西安starx沣东吾悦店",
    "西安starx沣东吾悦星轶",
    "星轶西安starx沣东吾悦",
    "星轶STARX沣东吾悦广场",
  ]),
  c("xian-b41a8ffe", "横店电影城中贸店", "西安", "中国", ["CINITY"], "chain", [
    "横店CINITY中贸店",
    "横店电影城中贸",
    "横店电影城西安中贸店",
    "西安中贸横店电影城",
    "横店电影城西安中贸",
  ]),
  c("xian-e9185ad4", "横店电影城互助路店", "西安", "中国", [], "chain", [
    "横店电影城互助",
    "横店电影城西安互助店",
    "西安互助横店电影城",
    "横店电影城西安互助",
    "横店电影城互助路",
  ]),
  c("xian-e4ad0885", "横店电影城莲湖市民中心店", "西安", "中国", [], "chain", [
    "横店电影城莲湖市民",
    "横店电影城西安莲湖市民店",
    "西安莲湖市民横店电影城",
    "横店电影城西安莲湖市民",
    "横店电影城莲湖市民中心",
  ]),
  c("xian-97b551b4", "沃美影城华侨城印象城店", "西安", "中国", [], "chain", [
    "沃美影城华侨城印象",
    "沃美影城西安华侨城印象店",
    "西安华侨城印象沃美影城",
    "沃美影城西安华侨城印象",
    "沃美影城华侨城印象城",
  ]),
  c("xian-3602f81a", "沃美影城群光广场店", "西安", "中国", [], "chain", [
    "沃美影城群光广场杜比全景声巨幕店",
    "沃美影城群光",
    "沃美影城西安群光店",
    "西安群光沃美影城",
    "沃美影城西安群光",
    "沃美影城群光广场",
  ]),
  c("xian-421841a8", "沃美影城龙湖未央天街店", "西安", "中国", [], "chain", [
    "沃美影城龙湖未央天",
    "沃美影城西安龙湖未央天店",
    "西安龙湖未央天沃美影城",
    "沃美影城西安龙湖未央天",
    "沃美影城龙湖未央天街",
  ]),
  c("xian-4dd7a31d", "沃美影城龙湖香醍天街ALPD pro店", "西安", "中国", [], "chain", [
    "沃美影城龙湖香醍天街alpdpro",
    "沃美影城西安龙湖香醍天街alpdpro店",
    "西安龙湖香醍天街alpdpro沃美影城",
    "沃美影城西安龙湖香醍天街alpdpro",
  ]),
  c("xian-56f6bd4a", "盛龙国际影城", "西安", "中国", [], "chain", [
    "奥斯卡国际影城盛龙国际店",
    "盛龙国际",
  ]),
  c("xian-d990f877", "西安SKP影城", "西安", "中国", [], "chain", []),
  c("xian-d23ac444", "长安国际影城各店", "西安", "中国", [], "chain", [
    "长安国际影城本地连锁各店",
    "本地连锁长安国际影城各店",
    "长安国际影城各",
  ]),
  /* 香港 · 香港 */
  c("hongkong-9f5f94be", "MCL康怡戏院", "香港", "中国", [], "chain", [
    "Kornhill",
    "MCL康怡",
    "MCL香港康怡店",
    "香港康怡MCL",
    "MCL香港康怡",
  ]),
  c("hongkong-63cfe9ed", "MCL长长沙湾戏院", "香港", "中国", [], "chain", [
    "Cheung Sha Wan",
    "MCL长长沙湾",
    "MCL长长沙",
    "MCL香港长长沙店",
    "香港长长沙MCL",
    "MCL香港长长沙",
  ]),
  c("hongkong-1916fc2d", "STAR Cinema", "香港", "中国", [], "chain", [
    "PopCorn, 将军澳",
    "STAR Cinema影城",
  ]),
  c("hongkong-9e8968af", "启德双子汇崇光戏院", "香港", "中国", [], "independent", ["启德双子汇崇光"]),
  c("hongkong-b8c23acb", "嘉禾黄埔", "香港", "中国", [], "chain", [
    "嘉禾影城香港黄埔店",
    "香港黄埔嘉禾",
    "嘉禾香港黄埔",
  ]),
  c("hongkong-215afcf5", "新光黄埔", "香港", "中国", [], "independent", [
    "新光影城香港黄埔店",
    "香港黄埔新光",
    "新光香港黄埔",
  ]),
  /* 黑龙江省 · 佳木斯 */
  c("jiamusi-cc3f512c", "万达影城广场店", "佳木斯", "中国", [], "chain", ["万达影城广场"]),
  /* 黑龙江省 · 哈尔滨 */
  c("haerbin-ff5dcbc0", "CGV影城红博中央公园店", "哈尔滨", "中国", ["IMAX"], "chain", [
    "CGV影城红博中央公园IMAX店",
    "CGV影城红博中央公园",
    "CGV影城哈尔滨红博中央公园店",
    "哈尔滨红博中央公园CGV影城",
    "CGV影城哈尔滨红博中央公园",
  ]),
  c("haerbin-15ecbc2f", "万达影城中央大街印象城店", "哈尔滨", "中国", [], "chain", [
    "万达影城中央大街印象",
    "万达影城哈尔滨中央大街印象店",
    "哈尔滨中央大街印象万达影城",
    "万达影城哈尔滨中央大街印象",
    "万达影城中央大街印象城",
  ]),
  c("haerbin-53968b4c", "万达影城乐松广场店", "哈尔滨", "中国", [], "chain", [
    "万达影城乐松",
    "万达影城哈尔滨乐松店",
    "哈尔滨乐松万达影城",
    "万达影城哈尔滨乐松",
    "万达影城乐松广场",
  ]),
  c("haerbin-7ee8d48c", "万达影城香坊万达广场店", "哈尔滨", "中国", [], "chain", [
    "万达影城香坊",
    "万达影城哈尔滨香坊店",
    "哈尔滨香坊万达影城",
    "万达影城哈尔滨香坊",
    "万达影城香坊万达广场",
  ]),
  c("haerbin-7bd5a935", "中影国际影城卓展店", "哈尔滨", "中国", [], "chain", [
    "中影国际影城卓展",
    "中影国际影城哈尔滨卓展店",
    "哈尔滨卓展中影国际影城",
    "中影国际影城哈尔滨卓展",
  ]),
  c("haerbin-430eb68e", "华夏博林影城大商新一百店", "哈尔滨", "中国", [], "chain", [
    "华夏博林大商新一百",
    "华夏博林影城哈尔滨大商新一百店",
    "哈尔滨大商新一百华夏博林",
    "华夏博林哈尔滨大商新一百",
    "华夏博林影城大商新一百",
  ]),
  c("haerbin-3e62de76", "华谊兄弟影城王府井店", "哈尔滨", "中国", [], "chain", [
    "华谊兄弟王府井",
    "华谊兄弟影城哈尔滨王府井店",
    "哈尔滨王府井华谊兄弟",
    "华谊兄弟哈尔滨王府井",
    "华谊兄弟影城王府井",
  ]),
  c("haerbin-6c4b2197", "博纳影城银泰城店", "哈尔滨", "中国", ["IMAX"], "chain", [
    "博纳影城银泰城IMAX店",
    "博纳影城银泰",
    "博纳影城哈尔滨银泰店",
    "哈尔滨银泰博纳影城",
    "博纳影城哈尔滨银泰",
    "博纳影城银泰城",
  ]),
  c("haerbin-cc3115e3", "艾美国际影城西城红场店", "哈尔滨", "中国", [], "chain", [
    "艾美国际影城巨幕西城红场店",
    "艾美国际西城红",
    "艾美国际影城哈尔滨西城红店",
    "哈尔滨西城红艾美国际",
    "艾美国际哈尔滨西城红",
    "艾美国际影城西城红场",
  ]),
  c("haerbin-ec005f38", "金爵万象国际影城", "哈尔滨", "中国", [], "chain", ["金爵万象国际"]),
  /* 黑龙江省 · 大庆 */
  c("daqing-7eb51857", "万达影城萨尔图万达广场店", "大庆", "中国", [], "chain", [
    "万达影城萨尔图",
    "万达影城大庆萨尔图店",
    "大庆萨尔图万达影城",
    "万达影城大庆萨尔图",
    "万达影城萨尔图万达广场",
  ]),
  /* 黑龙江省 · 齐齐哈尔 */
  c("qiqihaer-e8a5b2fd", "万达影城广场店", "齐齐哈尔", "中国", [], "chain", ["万达影城广场"]),
  /* ── UK independents / arthouse ── */
    c("bfi-southbank", "BFI Southbank", "London", "英国", ["70mm"], "independent", [
    "BFI Southbank Cinema",
    "National Film Theatre",
    "NFT",
  ]),
    c("prince-charles-cinema", "Prince Charles Cinema", "London", "英国", ["70mm"], "independent", [
    "PCC",
    "王子查尔斯影院",
  ]),
  c("barbican-cinema", "Barbican Cinema", "London", "英国", [], "independent", [
    "Barbican Centre Cinema",
  ]),
  c("ica-cinema", "ICA Cinema", "London", "英国", [], "independent", [
    "Institute of Contemporary Arts Cinema",
  ]),
  c("rio-cinema", "Rio Cinema", "London", "英国", [], "independent", [
    "Rio Cinema Dalston",
  ]),
  c("genesis-cinema", "Genesis Cinema", "London", "英国", [], "independent", [
    "Genesis Cinema Mile End",
  ]),
  c("lexi-cinema", "Lexi Cinema", "London", "英国", [], "independent", [
    "The Lexi Cinema",
    "Lexi Cinema Kensal Rise",
  ]),
  c("phoenix-cinema-london", "Phoenix Cinema", "London", "英国", [], "independent", [
    "Phoenix Cinema East Finchley",
  ]),
  c("regent-street-cinema", "Regent Street Cinema", "London", "英国", [], "independent", []),
  c("electric-cinema", "Electric Cinema", "London", "英国", [], "independent", [
    "Electric Cinema Portobello",
    "Electric Portobello",
  ]),
  c("close-up-film-centre", "Close-Up Film Centre", "London", "英国", [], "independent", [
    "Close-Up Cinema",
  ]),
  c("olympic-studios", "Olympic Studios", "London", "英国", [], "independent", [
    "Olympic Cinema Barnes",
  ]),
  c("arthouse-crouch-end", "ArtHouse Crouch End", "London", "英国", [], "independent", [
    "ArtHouse Cinema Crouch End",
  ]),
  c("castle-cinema", "The Castle Cinema", "London", "英国", [], "independent", [
    "Castle Cinema Homerton",
  ]),
  c("peckhamplex", "Peckhamplex", "London", "英国", [], "independent", []),
  c("ealing-project", "Ealing Project", "London", "英国", [], "independent", []),
  c("cine-lumiere", "Ciné Lumière", "London", "英国", [], "independent", [
    "Cine Lumiere",
    "Institut français Cinema",
  ]),
  c("riverside-studios", "Riverside Studios", "London", "英国", [], "independent", [
    "Riverside Studios Cinema",
  ]),
  c("deptford-cinema", "Deptford Cinema", "London", "英国", [], "independent", []),
  c("sands-films", "Sands Films", "London", "英国", [], "independent", [
    "Sands Films Cinema Club",
  ]),
  c("whirled-cinema", "Whirled Cinema", "London", "英国", [], "independent", []),
  c("garden-cinema", "The Garden Cinema", "London", "英国", [], "independent", [
    "Garden Cinema Covent Garden",
  ]),
  c("kiln-cinema", "Kiln Cinema", "London", "英国", [], "independent", [
    "The Kiln Cinema",
  ]),
  c("watershed-bristol", "Watershed", "Bristol", "英国", [], "independent", [
    "Watershed Cinema Bristol",
  ]),
  c("cube-bristol", "Cube Cinema", "Bristol", "英国", [], "independent", [
    "Cube Microplex",
  ]),
    c("gft-glasgow", "Glasgow Film Theatre", "Glasgow", "英国", ["70mm"], "archive", ["GFT"]),
    c("filmhouse-edinburgh", "Filmhouse", "Edinburgh", "英国", ["70mm"], "archive", [
    "Filmhouse Edinburgh",
    "Edinburgh Filmhouse",
  ]),
  c("upp-oxford", "Ultimate Picture Palace", "Oxford", "英国", [], "independent", [
    "UPP Oxford",
  ]),
  c("hyde-park-picture-house", "Hyde Park Picture House", "Leeds", "英国", [], "independent", [
    "Hyde Park Picture House Leeds",
  ]),
  c("showroom-sheffield", "Showroom Cinema", "Sheffield", "英国", [], "independent", [
    "Showroom Workstation Cinema",
  ]),
  c("chapter-cardiff", "Chapter Arts Centre", "Cardiff", "英国", [], "independent", [
    "Chapter Cinema Cardiff",
  ]),
  c("qft-belfast", "Queen's Film Theatre", "Belfast", "英国", [], "independent", [
    "QFT Belfast",
  ]),
  c("tyneside-cinema", "Tyneside Cinema", "Newcastle", "英国", [], "independent", [
    "Tyneside Cinema Newcastle",
  ]),
  c("broadway-nottingham", "Broadway Cinema", "Nottingham", "英国", [], "independent", [
    "Broadway Cinema Nottingham",
  ]),
  c("home-manchester", "HOME", "Manchester", "英国", [], "independent", [
    "HOME Cinema Manchester",
  ]),
  c("mac-birmingham", "MAC", "Birmingham", "英国", [], "independent", [
    "Midlands Arts Centre Cinema",
  ]),
  c("phoenix-leicester", "Phoenix", "Leicester", "英国", [], "independent", [
    "Phoenix Cinema Leicester",
  ]),
  c("arzner-london", "The Arzner", "London", "英国", [], "independent", [
    "Arzner Cinema",
  ]),
  c("david-lean-croydon", "David Lean Cinema", "London", "英国", [], "independent", [
    "David Lean Cinema Croydon",
  ]),
  c("actone-london", "ActOne Cinema", "London", "英国", [], "independent", [
    "ActOne Cinema Acton",
  ]),

  /* ── UK chains / arthouse chains ── */
    c("curzon-soho", "Curzon Soho", "London", "英国", [], "chain", []),
    c("curzon-mayfair", "Curzon Mayfair", "London", "英国", [], "chain", []),
    c("curzon-bloomsbury", "Curzon Bloomsbury", "London", "英国", [], "chain", [
    "Renoir Cinema",
    "Curzon Renoir",
  ]),
  c("curzon-canterbury", "Curzon Canterbury", "Canterbury", "英国", [], "chain", []),
    c("curzon-oxford", "Curzon Oxford", "Oxford", "英国", [], "chain", []),
    c("picturehouse-central", "Picturehouse Central", "London", "英国", ["70mm"], "chain", []),
    c("hackney-picturehouse", "Hackney Picturehouse", "London", "英国", [], "chain", []),
  c("stratford-picturehouse", "Stratford Picturehouse", "London", "英国", [], "chain", []),
    c("clapham-picturehouse", "Clapham Picturehouse", "London", "英国", [], "chain", []),
    c("ritzy", "Ritzy", "London", "英国", [], "chain", [
    "Ritzy Cinema Brixton",
    "The Ritzy",
    "Ritzy Picturehouse",
    "Ritzy Cinema",
  ]),
    c("greenwich-picturehouse", "Greenwich Picturehouse", "London", "英国", [], "chain", []),
    c("arts-picturehouse-cambridge", "Arts Picturehouse", "Cambridge", "英国", ["70mm"], "chain", [
    "Arts Picturehouse Cambridge",
  ]),
    c("cameo-edinburgh", "Cameo Picturehouse", "Edinburgh", "英国", [], "chain", [
    "Cameo Cinema Edinburgh",
    "Cameo",
    "Cameo Cinema",
  ]),
    c("phoenix-picturehouse-oxford", "Phoenix Picturehouse", "Oxford", "英国", [], "chain", [
    "Phoenix Cinema Oxford",
  ]),
    c("fact-liverpool", "Picturehouse at FACT", "Liverpool", "英国", ["70mm"], "chain", [
    "FACT Liverpool",
    "Picturehouse FACT",
  ]),
    c("duke-yorks-brighton", "Duke of York's Picturehouse", "Brighton", "英国", [], "chain", [
    "Duke of York's Cinema",
  ]),
    c("komedia-brighton", "Komedia Picturehouse", "Brighton", "英国", [], "chain", [
    "Duke's at Komedia",
  ]),
    c("cinema-city-norwich", "Cinema City", "Norwich", "英国", [], "chain", [
    "Cinema City Norwich",
    "Cinema City Picturehouse",
  ]),
    c("everyman-hampstead", "Everyman Hampstead", "London", "英国", [], "chain", []),
    c("everyman-bristol", "Everyman Bristol", "Bristol", "英国", [], "chain", []),
    c("odeon-leicester-square", "Odeon Leicester Square", "London", "英国", ["Dolby Cinema", "70mm"], "chain", [
    "Odeon Luxe Leicester Square",
    "Leicester Square",
    "London Leicester Square",
  ]),
    c("cineworld-leicester-square", "Cineworld Leicester Square", "London", "英国", ["IMAX", "IMAX激光", "4DX"], "chain", [
    "Cineworld LSQ",
  ]),
    c("vue-west-end", "Vue West End", "London", "英国", [], "chain", [
    "Vue Leicester Square",
    "West End",
    "Leicester Square",
  ]),
    c("odeon-trafford", "Odeon Trafford Centre", "Manchester", "英国", ["IMAX", "Dolby Cinema", "IMAX激光"], "chain", [
    "Odeon Manchester Trafford",
    "Trafford Centre",
    "Manchester Trafford Centre",
  ]),
    c("vue-printworks", "Vue Printworks", "Manchester", "英国", ["70mm IMAX", "IMAX激光"], "chain", [
    "Vue Manchester Printworks",
    "The Printworks Vue",
    "Manchester Printworks",
    "Printworks",
  ]),
    c("cineworld-glasgow", "Cineworld Glasgow", "Glasgow", "英国", ["IMAX"], "chain", [
    "Cineworld Glasgow Renfrew Street",
    "Omniplex Glasgow",
    "Omniplex Glasgow Renfrew Street",
    "Omniplex Glasgow - Renfrew Street",
    "Omniplex Renfrew Street",
    "Cineworld Renfrew Street",
  ]),
    c("odeon-metrocentre", "Odeon Metrocentre", "Gateshead", "英国", ["IMAX", "Dolby Cinema", "IMAX激光"], "chain", [
    "Odeon Gateshead Metrocentre",
    "Metrocentre",
    "Gateshead",
    "Metro Centre",
  ]),
    c("curzon-richmond", "Curzon Richmond", "London", "英国", [], "chain", ["Richmond Filmhouse"]),
    c("everyman-kings-cross", "Everyman King's Cross", "London", "英国", [], "chain", [
    "Everyman Kings Cross",
  ]),
    c("exeter-picturehouse", "Exeter Picturehouse", "Exeter", "英国", [], "chain", []),
    c("city-screen-york", "City Screen Picturehouse", "York", "英国", [], "chain", [
    "City Screen York",
  ]),

  /* ── UK expansion (2026-12-10 research) ── */
  /* Aberdeen */
  c("uk-cineworld-aberdeen-queens-links", "Cineworld Aberdeen Queens Links", "Aberdeen", "英国", [], "chain", []),
  c("uk-cineworld-aberdeen-union-square", "Cineworld Aberdeen Union Square", "Aberdeen", "英国", ["4DX"], "chain", []),
  c("uk-vue-aberdeen", "Vue Aberdeen", "Aberdeen", "英国", [], "chain", ["Aberdeen"]),
  /* Aberfeldy */
  c("uk-birks-cinema", "Birks Cinema", "Aberfeldy", "英国", [], "independent", ["The Birks Cinema"]),
  /* Aberystwyth */
  c("uk-aberystwyth-arts-centre", "Aberystwyth Arts Centre", "Aberystwyth", "英国", [], "independent", []),
  /* Accrington */
  c("uk-vue-accrington", "Vue Accrington", "Accrington", "英国", [], "chain", ["Accrington"]),
  /* Addlestone */
  c("uk-light-addlestone", "The Light Addlestone", "Addlestone", "英国", [], "chain", [
    "Light Cinemas Addlestone",
  ]),
  /* Aldershot */
  c("uk-cineworld-aldershot", "Cineworld Aldershot", "Aldershot", "英国", [], "chain", []),
  /* Alloa */
  c("uk-alloa-cinema", "Alloa Cinema", "Alloa", "英国", [], "independent", []),
  /* Altrincham */
  c("uk-everyman-altrincham", "Everyman Altrincham", "Altrincham", "英国", [], "chain", []),
  c("uk-vue-altrincham", "Vue Altrincham", "Altrincham", "英国", [], "chain", ["Altrincham"]),
  /* Andover */
  c("uk-odeon-andover", "Odeon Andover", "Andover", "英国", [], "chain", ["Andover"]),
  /* Annan */
  c("uk-lonsdale-city-cinema", "Lonsdale City Cinema", "Annan", "英国", [], "independent", [
    "Annan Lonsdale",
  ]),
  /* Antrim */
  c("uk-omniplex-antrim", "Omniplex Antrim", "Antrim", "英国", [], "chain", []),
  /* Arbroath */
  c("uk-chalmers-filmhouse", "Chalmers Filmhouse", "Arbroath", "英国", [], "independent", [
    "Arbroath Cinema",
  ]),
  /* Ashford */
  c("uk-cineworld-ashford", "Cineworld Ashford", "Ashford", "英国", ["IMAX激光", "4DX", "ScreenX"], "chain", []),
  /* Ashton-under-Lyne */
  c("uk-cineworld-ashton-under-lyne", "Cineworld Ashton-under-Lyne", "Ashton-under-Lyne", "英国", ["IMAX", "4DX"], "chain", []),
  /* Aviemore */
  c("uk-spey-valley-cinema", "Spey Valley Cinema", "Aviemore", "英国", [], "independent", []),
  /* Aylesbury */
  c("uk-odeon-aylesbury", "Odeon Luxe Aylesbury", "Aylesbury", "英国", [], "chain", ["Aylesbury"]),
  /* Ayr */
  c("uk-astoria-cinema-ayr", "Astoria Cinema Ayr", "Ayr", "英国", [], "chain", ["Astoria Ayr"]),
  c("uk-merlin-astoria-cinema-ayr", "Merlin Astoria Cinema Ayr", "Ayr", "英国", [], "chain", [
    "Astoria Cinema Ayr",
  ]),
  /* Banbridge */
  c("uk-omniplex-banbridge", "Omniplex Banbridge", "Banbridge", "英国", [], "chain", []),
  /* Banbury */
  c("uk-light-banbury", "The Light Banbury", "Banbury", "英国", [], "chain", [
    "Light Cinemas Banbury",
  ]),
  /* Banchory */
  c("uk-the-barn-arts-centre", "The Barn Arts Centre", "Banchory", "英国", [], "independent", []),
  /* Bangor */
  c("uk-omniplex-bangor", "Omniplex Bangor", "Bangor", "英国", [], "chain", []),
  c("uk-pontio-bangor", "Pontio", "Bangor", "英国", [], "independent", [
    "Pontio Arts & Innovation Centre",
  ]),
  /* Barnsley */
  c("uk-cineworld-barnsley", "Cineworld Barnsley", "Barnsley", "英国", ["IMAX激光", "4DX", "ScreenX"], "chain", []),
  c("uk-parkway-barnsley", "Parkway Barnsley", "Barnsley", "英国", ["70mm"], "chain", []),
  /* Barnstaple */
  c("uk-scott-cinemas-barnstaple", "Scott Cinemas Barnstaple", "Barnstaple", "英国", [], "chain", [
    "Central Cinema Barnstaple",
  ]),
  /* Barrow-in-Furness */
  c("uk-vue-barrow", "Vue Barrow", "Barrow-in-Furness", "英国", [], "chain", [
    "Barrow",
    "Barrow-in-Furness",
  ]),
  /* Basildon */
  c("uk-cineworld-basildon", "Cineworld Basildon", "Basildon", "英国", ["IMAX", "4DX", "ScreenX"], "chain", []),
  c("uk-vue-basildon", "Vue Basildon", "Basildon", "英国", [], "chain", ["Basildon"]),
  /* Basingstoke */
  c("uk-vue-basingstoke-festival-place", "Vue Basingstoke Festival Place", "Basingstoke", "英国", [], "chain", [
    "Basingstoke Festival Place",
    "Basingstoke",
  ]),
  /* Bath */
  c("uk-everyman-bath", "Everyman Bath", "Bath", "英国", [], "chain", ["Tivoli Bath"]),
  c("uk-little-theatre-cinema", "Little Theatre Cinema", "Bath", "英国", [], "chain", [
    "Little Theatre Bath",
  ]),
  c("uk-odeon-bath", "Odeon Bath", "Bath", "英国", [], "chain", ["Bath"]),
  /* Bedford */
  c("uk-vue-bedford", "Vue Bedford", "Bedford", "英国", [], "chain", ["Bedford"]),
  /* Beeston */
  c("uk-arc-cinema-beeston", "Arc Cinema Beeston", "Beeston", "英国", [], "chain", []),
  /* Belfast */
  c("uk-cineworld-belfast", "Cineworld Belfast", "Belfast", "英国", ["IMAX激光", "4DX", "ScreenX"], "chain", []),
  c("uk-odeon-belfast", "Odeon Belfast", "Belfast", "英国", [], "chain", ["Belfast"]),
  c("uk-omniplex-belfast-avenue", "Omniplex Belfast Avenue", "Belfast", "英国", [], "chain", [
    "The Avenue Cinema Belfast",
    "Omniplex The Avenue CastleCourt",
  ]),
  c("uk-omniplex-belfast-dundonald", "Omniplex Belfast Dundonald", "Belfast", "英国", [], "chain", [
    "Omniplex Dundonald",
  ]),
  c("uk-omniplex-belfast-kennedy-centre", "Omniplex Belfast Kennedy Centre", "Belfast", "英国", [], "chain", [
    "Omniplex Kennedy Centre Belfast",
  ]),
  /* Berkhamsted */
  c("uk-rex-berkhamsted", "The Rex", "Berkhamsted", "英国", ["70mm"], "independent", [
    "Rex Cinema Berkhamsted",
  ]),
  /* Beverley */
  c("uk-parkway-beverley", "Parkway Beverley", "Beverley", "英国", [], "chain", []),
  /* Bicester */
  c("uk-vue-bicester", "Vue Bicester", "Bicester", "英国", [], "chain", ["Bicester"]),
  /* Birkenhead */
  c("uk-vue-birkenhead", "Vue Birkenhead", "Birkenhead", "英国", [], "chain", ["Birkenhead"]),
  /* Birmingham */
  c("uk-cineworld-birmingham-broad-street", "Cineworld Birmingham Broad Street", "Birmingham", "英国", ["IMAX", "4DX"], "chain", []),
  c("uk-cineworld-birmingham-nec", "Cineworld Birmingham NEC", "Birmingham", "英国", ["IMAX"], "chain", []),
  c("uk-everyman-birmingham-mailbox", "Everyman Birmingham Mailbox", "Birmingham", "英国", [], "chain", [
    "Everyman Mailbox Birmingham",
  ]),
  c("uk-mockingbird-cinema-birmingham", "Mockingbird Cinema", "Birmingham", "英国", [], "independent", [
    "The Mockingbird",
    "Mockingbird Cinema & The Nest Bar",
  ]),
  c("uk-odeon-birmingham-new-street", "Odeon Birmingham New Street", "Birmingham", "英国", [], "chain", [
    "Birmingham New Street",
    "New Street",
  ]),
  c("uk-odeon-birmingham-broadway-plaza", "Odeon Luxe Birmingham Broadway Plaza", "Birmingham", "英国", ["Dolby Cinema"], "chain", [
    "Birmingham Broadway Plaza",
    "Broadway Plaza",
  ]),
  c("uk-omniplex-birmingham-great-park", "Omniplex Birmingham Great Park", "Birmingham", "英国", [], "chain", [
    "Empire Birmingham Great Park",
    "Empire Great Park",
    "Omniplex Birmingham",
  ]),
  c("uk-vue-birmingham-star-city", "Vue Birmingham Star City", "Birmingham", "英国", [], "chain", [
    "Birmingham Star City",
    "Birmingham",
    "Star City",
  ]),
  /* Bishop Auckland */
  c("uk-reel-bishop-auckland", "Reel Bishop Auckland", "Bishop Auckland", "英国", [], "chain", []),
  /* Blackburn */
  c("uk-reel-blackburn", "Reel Blackburn", "Blackburn", "英国", [], "chain", []),
  c("uk-vue-blackburn", "Vue Blackburn", "Blackburn", "英国", [], "chain", ["Blackburn"]),
  /* Blackpool */
  c("uk-arc-cinema-blackpool", "Arc Cinema Blackpool", "Blackpool", "英国", ["IMAX激光"], "chain", []),
  /* Blackwood */
  c("uk-maxime-cinema-blackwood", "Maxime Cinema Blackwood", "Blackwood", "英国", [], "chain", [
    "Maxime Blackwood",
    "Picturedrome Maxime Cinema",
  ]),
  /* Bo'ness */
  c("uk-hippodrome-cinema", "Hippodrome Cinema", "Bo'ness", "英国", [], "independent", []),
  /* Bodmin */
  c("uk-merlin-capitol-cinema-bodmin", "Merlin Capitol Cinema Bodmin", "Bodmin", "英国", [], "chain", [
    "Capitol Cinema Bodmin",
  ]),
  /* Boldon */
  c("uk-cineworld-boldon-tyne-and-wear", "Cineworld Boldon Tyne and Wear", "Boldon", "英国", [], "chain", []),
  /* Bolton */
  c("uk-cineworld-bolton", "Cineworld Bolton", "Bolton", "英国", [], "chain", []),
  c("uk-light-bolton", "The Light Bolton", "Bolton", "英国", [], "chain", ["Light Cinemas Bolton"]),
  c("uk-vue-bolton", "Vue Bolton", "Bolton", "英国", [], "chain", [
    "Bolton",
    "Middlebrook",
  ]),
  /* Borehamwood */
  c("uk-reel-borehamwood", "Reel Borehamwood", "Borehamwood", "英国", [], "chain", []),
  /* Boston */
  c("uk-savoy-boston", "Savoy Boston", "Boston", "英国", [], "chain", []),
  /* Bournemouth */
  c("uk-odeon-bournemouth-bh2", "Odeon Bournemouth BH2", "Bournemouth", "英国", [], "chain", [
    "Bournemouth BH2",
    "Bournemouth",
  ]),
  /* Bracknell */
  c("uk-cineworld-bracknell", "Cineworld Bracknell", "Bracknell", "英国", ["4DX"], "chain", []),
  /* Bradford */
  c("uk-cineworld-bradford", "Cineworld Bradford", "Bradford", "英国", [], "chain", []),
  c("uk-odeon-leeds-bradford", "Odeon Luxe Leeds Bradford", "Bradford", "英国", [], "chain", [
    "Leeds Bradford",
    "Leeds-Bradford",
    "Thornbury",
  ]),
  c("uk-pictureville-bradford", "Pictureville Cinema", "Bradford", "英国", ["70mm"], "archive", [
    "Pictureville",
    "National Science and Media Museum Cinema",
  ]),
  c("uk-light-bradford", "The Light Bradford", "Bradford", "英国", [], "chain", [
    "Light Cinemas Bradford",
  ]),
  /* Braintree */
  c("uk-cineworld-braintree", "Cineworld Braintree", "Braintree", "英国", [], "chain", []),
  /* Bridgend */
  c("uk-odeon-bridgend", "Odeon Luxe Bridgend", "Bridgend", "英国", [], "chain", ["Bridgend"]),
  /* Bridgnorth */
  c("uk-reel-bridgnorth", "Reel Bridgnorth", "Bridgnorth", "英国", [], "chain", [
    "Majestic Cinema Bridgnorth",
    "Reel Majestic Bridgnorth",
  ]),
  /* Bridgwater */
  c("uk-scott-cinemas-bridgwater", "Scott Cinemas Bridgwater", "Bridgwater", "英国", [], "chain", [
    "Scott Cinemas Bridgwater Northgate",
  ]),
  /* Brighton */
  c("uk-cineworld-brighton", "Cineworld Brighton", "Brighton", "英国", ["ScreenX"], "chain", []),
  c("uk-odeon-brighton", "Odeon Brighton", "Brighton", "英国", [], "chain", ["Brighton"]),
  /* Bristol */
  c("uk-odeon-bristol", "Odeon Luxe Bristol", "Bristol", "英国", ["IMAX激光"], "chain", [
    "Bristol",
    "Bristol Cabot Circus",
    "Cabot Circus",
  ]),
  c("uk-scott-cinemas-bristol-westbury-park", "Scott Cinemas Bristol Westbury Park", "Bristol", "英国", [], "chain", [
    "Orpheus Cinema Bristol",
    "Scott Cinemas Bristol",
  ]),
  c("uk-showcase-bristol-avonmeads", "Showcase Bristol Avonmeads", "Bristol", "英国", [], "chain", []),
  c("uk-vue-bristol-cribbs-causeway", "Vue Bristol Cribbs Causeway", "Bristol", "英国", [], "chain", [
    "Bristol Cribbs Causeway",
    "Bristol Cribbs",
    "Cribbs Causeway",
  ]),
  c("uk-vue-bristol-longwell-green", "Vue Bristol Longwell Green", "Bristol", "英国", [], "chain", [
    "Bristol Longwell Green",
    "Longwell Green",
  ]),
  /* Broadstairs */
  c("uk-vue-thanet", "Vue Thanet", "Broadstairs", "英国", [], "chain", [
    "Thanet",
    "Westwood Cross",
    "Broadstairs",
  ]),
  /* Bromborough */
  c("uk-odeon-bromborough", "Odeon Luxe Bromborough", "Bromborough", "英国", [], "chain", [
    "Bromborough",
    "Wirral",
  ]),
  /* Bromley */
  c("uk-vue-bromley", "Vue Bromley", "London", "英国", [], "chain", ["Bromley"]),
  /* Broughton */
  c("uk-cineworld-broughton", "Cineworld Broughton", "Broughton", "英国", ["IMAX", "4DX"], "chain", []),
  /* Burnley */
  c("uk-reel-burnley", "Reel Burnley", "Burnley", "英国", [], "chain", []),
  /* Burton upon Trent */
  c("uk-cineworld-burton-upon-trent", "Cineworld Burton upon Trent", "Burton upon Trent", "英国", [], "chain", []),
  /* Bury */
  c("uk-vue-bury-the-rock", "Vue Bury The Rock", "Bury", "英国", [], "chain", [
    "Bury The Rock",
    "Bury",
    "The Rock",
  ]),
  /* Bury St Edmunds */
  c("uk-cineworld-bury-st-edmunds", "Cineworld Bury St Edmunds", "Bury St Edmunds", "英国", [], "chain", []),
  c("uk-everyman-bury-st-edmunds", "Everyman Bury St Edmunds", "Bury St Edmunds", "英国", [], "chain", []),
  /* Caernarfon */
  c("uk-galeri-caernarfon", "Galeri", "Caernarfon", "英国", [], "independent", [
    "Galeri Caernarfon",
    "Galeri Cinema",
  ]),
  /* Camberley */
  c("uk-vue-camberley", "Vue Camberley", "Camberley", "英国", [], "chain", ["Camberley"]),
  /* Cambridge */
  c("uk-everyman-cambridge", "Everyman Cambridge", "Cambridge", "英国", [], "chain", []),
  c("uk-light-cambridge", "The Light Cambridge", "Cambridge", "英国", [], "chain", [
    "Light Cinemas Cambridge",
  ]),
  /* Campbeltown */
  c("uk-campbeltown-picture-house", "Campbeltown Picture House", "Campbeltown", "英国", [], "independent", []),
  /* Canterbury */
  c("uk-curzon-canterbury-riverside", "Curzon Canterbury Riverside", "Canterbury", "英国", [], "chain", []),
  /* Cardiff */
  c("uk-cineworld-cardiff", "Cineworld Cardiff", "Cardiff", "英国", ["4DX"], "chain", []),
  c("uk-everyman-cardiff", "Everyman Cardiff", "Cardiff", "英国", [], "chain", []),
  c("uk-odeon-cardiff", "Odeon Cardiff", "Cardiff", "英国", ["IMAX激光"], "chain", [
    "Cardiff",
    "Cardiff Bay",
  ]),
  c("uk-showcase-cardiff-nantgarw", "Showcase Cardiff Nantgarw", "Cardiff", "英国", [], "chain", []),
  /* Carlisle */
  c("uk-vue-carlisle", "Vue Carlisle", "Carlisle", "英国", [], "chain", ["Carlisle"]),
  /* Carmarthen */
  c("uk-vue-carmarthen", "Vue Carmarthen", "Carmarthen", "英国", [], "chain", ["Carmarthen"]),
  /* Carrickfergus */
  c("uk-omniplex-carrickfergus", "Omniplex Carrickfergus", "Carrickfergus", "英国", [], "chain", []),
  /* Castle Douglas */
  c("uk-the-fullarton", "The Fullarton", "Castle Douglas", "英国", [], "independent", []),
  /* Castleford */
  c("uk-vue-castleford", "Vue Castleford", "Castleford", "英国", [], "chain", ["Castleford"]),
  /* Catterick Garrison */
  c("uk-savoy-catterick-garrison", "Savoy Catterick Garrison", "Catterick Garrison", "英国", [], "chain", [
    "Empire Catterick Garrison",
  ]),
  /* Chatham */
  c("uk-odeon-chatham", "Odeon Chatham", "Chatham", "英国", ["IMAX"], "chain", ["Chatham"]),
  /* Chelmsford */
  c("uk-everyman-chelmsford", "Everyman Chelmsford", "Chelmsford", "英国", [], "chain", []),
  c("uk-odeon-chelmsford", "Odeon Chelmsford", "Chelmsford", "英国", [], "chain", ["Chelmsford"]),
  /* Cheltenham */
  c("uk-cineworld-cheltenham", "Cineworld Cheltenham", "Cheltenham", "英国", ["IMAX", "4DX"], "chain", []),
  c("uk-everyman-cheltenham", "Everyman Cheltenham", "Cheltenham", "英国", [], "chain", []),
  /* Chester */
  c("uk-chester-picturehouse", "Chester Picturehouse", "Chester", "英国", [], "chain", []),
  /* Chesterfield */
  c("uk-cineworld-chesterfield", "Cineworld Chesterfield", "Chesterfield", "英国", [], "chain", []),
  /* Chichester */
  c("uk-cineworld-chichester", "Cineworld Chichester", "Chichester", "英国", ["IMAX"], "chain", []),
  /* Chippenham */
  c("uk-reel-chippenham", "Reel Chippenham", "Chippenham", "英国", [], "chain", [
    "Astoria Chippenham",
  ]),
  /* Chorley */
  c("uk-reel-chorley", "Reel Chorley", "Chorley", "英国", [], "chain", []),
  /* Cleethorpes */
  c("uk-parkway-cleethorpes", "Parkway Cleethorpes", "Cleethorpes", "英国", [], "chain", []),
  /* Clevedon */
  c("uk-curzon-community-cinema", "Curzon Community Cinema", "Clevedon", "英国", [], "independent", [
    "Curzon Cinema Clevedon",
    "Curzon Clevedon",
  ]),
  /* Clitheroe */
  c("uk-everyman-clitheroe", "Everyman Clitheroe", "Clitheroe", "英国", [], "chain", []),
  /* Clydebank */
  c("uk-omniplex-clydebank", "Omniplex Clydebank", "Clydebank", "英国", [], "chain", [
    "Empire Clydebank",
  ]),
  /* Coatbridge */
  c("uk-showcase-cinema-de-lux-coatbridge", "Showcase Cinema de Lux Coatbridge", "Coatbridge", "英国", [], "chain", [
    "Showcase Glasgow",
  ]),
  c("uk-showcase-cinema-de-lux-glasgow-coatbridge", "Showcase Cinema de Lux Glasgow Coatbridge", "Coatbridge", "英国", [], "chain", [
    "Showcase Glasgow Coatbridge",
    "Showcase Glasgow",
    "Showcase Cinema de Lux Glasgow",
  ]),
  /* Colchester */
  c("uk-curzon-colchester", "Curzon Colchester", "Colchester", "英国", [], "chain", []),
  c("uk-odeon-colchester", "Odeon Colchester", "Colchester", "英国", [], "chain", ["Colchester"]),
  c("uk-vue-colchester", "Vue Colchester", "Colchester", "英国", [], "chain", ["Colchester"]),
  /* Coleford */
  c("uk-merlin-studio-cinema-coleford", "Merlin Studio Cinema Coleford", "Coleford", "英国", [], "chain", [
    "Studio Cinema Coleford",
  ]),
  /* Corby */
  c("uk-savoy-corby", "Savoy Corby", "Corby", "英国", [], "chain", []),
  /* Coventry */
  c("uk-odeon-coventry", "Odeon Coventry", "Coventry", "英国", [], "chain", ["Coventry"]),
  c("uk-showcase-cinema-de-lux-coventry", "Showcase Cinema de Lux Coventry", "Coventry", "英国", [], "chain", [
    "Showcase Coventry",
  ]),
  c("uk-warwick-student-cinema", "Warwick Student Cinema", "Coventry", "英国", ["70mm"], "independent", [
    "WSC",
  ]),
  /* Craigavon */
  c("uk-omniplex-craigavon", "Omniplex Craigavon", "Craigavon", "英国", [], "chain", []),
  /* Cramlington */
  c("uk-vue-cramlington", "Vue Cramlington", "Cramlington", "英国", [], "chain", ["Cramlington"]),
  /* Crawley */
  c("uk-cineworld-crawley", "Cineworld Crawley", "Crawley", "英国", ["IMAX", "4DX", "ScreenX"], "chain", []),
  /* Crewe */
  c("uk-odeon-crewe", "Odeon Crewe", "Crewe", "英国", [], "chain", ["Crewe"]),
  /* Cromarty */
  c("uk-cromarty-cinema", "Cromarty Cinema", "Cromarty", "英国", [], "independent", []),
  /* Cromer */
  c("uk-merlin-regal-movieplex-cromer", "Merlin Regal Movieplex Cromer", "Cromer", "英国", [], "chain", [
    "Regal Movieplex Cromer",
  ]),
  /* Croydon */
  c("uk-vue-croydon-purley-way", "Vue Croydon Purley Way", "London", "英国", [], "chain", [
    "Croydon Purley Way",
    "Purley Way",
  ]),
  /* Cumbernauld */
  c("uk-lanternhouse-cinema", "Lanternhouse Cinema", "Cumbernauld", "英国", [], "independent", []),
  /* Cwmbran */
  c("uk-vue-cwmbran", "Vue Cwmbran", "Cwmbran", "英国", [], "chain", ["Cwmbran"]),
  /* Dagenham */
  c("uk-vue-dagenham", "Vue Dagenham", "Dagenham", "英国", [], "chain", ["Dagenham"]),
  /* Darlington */
  c("uk-vue-darlington", "Vue Darlington", "Darlington", "英国", [], "chain", ["Darlington"]),
  /* Dartford */
  c("uk-showcase-cinema-de-lux-bluewater", "Showcase Cinema de Lux Bluewater", "Dartford", "英国", [], "chain", [
    "Showcase Bluewater",
  ]),
  /* Daventry */
  c("uk-arc-cinema-daventry", "Arc Cinema Daventry", "Daventry", "英国", [], "chain", []),
  /* Derby */
  c("uk-odeon-derby", "Odeon Luxe Derby", "Derby", "英国", [], "chain", ["Derby"]),
  c("uk-quad-derby", "QUAD", "Derby", "英国", [], "independent", [
    "Derby QUAD",
    "Quad Derby",
  ]),
  c("uk-showcase-cinema-de-lux-derby", "Showcase Cinema de Lux Derby", "Derby", "英国", [], "chain", [
    "Showcase Derby",
  ]),
  /* Derry */
  c("uk-omniplex-derry", "Omniplex Derry", "Derry", "英国", [], "chain", ["Omniplex Londonderry"]),
  /* Didcot */
  c("uk-cineworld-didcot", "Cineworld Didcot", "Didcot", "英国", [], "chain", []),
  /* Doncaster */
  c("uk-savoy-doncaster", "Savoy Doncaster", "Doncaster", "英国", [], "chain", []),
  c("uk-vue-doncaster", "Vue Doncaster", "Doncaster", "英国", [], "chain", ["Doncaster"]),
  /* Dorchester */
  c("uk-odeon-dorchester", "Odeon Dorchester", "Dorchester", "英国", [], "chain", ["Dorchester"]),
  /* Dover */
  c("uk-cineworld-dover", "Cineworld Dover", "Dover", "英国", [], "chain", []),
  /* Downpatrick */
  c("uk-omniplex-downpatrick", "Omniplex Downpatrick", "Downpatrick", "英国", [], "chain", []),
  /* Dudley */
  c("uk-odeon-dudley", "Odeon Dudley", "Dudley", "英国", [], "chain", [
    "Dudley",
    "Merry Hill",
  ]),
  c("uk-showcase-dudley", "Showcase Dudley", "Dudley", "英国", [], "chain", []),
  /* Dumfries */
  c("uk-regal-cinema-dumfries", "Regal Cinema Dumfries", "Dumfries", "英国", [], "independent", [
    "Regal Dumfries",
  ]),
  c("uk-robert-burns-centre-film-theatre", "Robert Burns Centre Film Theatre", "Dumfries", "英国", [], "independent", []),
  /* Dundee */
  c("uk-cineworld-dundee", "Cineworld Dundee", "Dundee", "英国", [], "chain", []),
  c("uk-dundee-contemporary-arts", "Dundee Contemporary Arts", "Dundee", "英国", [], "independent", [
    "DCA",
  ]),
  c("uk-odeon-dundee", "Odeon Luxe Dundee", "Dundee", "英国", [], "chain", ["Dundee"]),
  /* Dunfermline */
  c("uk-odeon-dunfermline", "Odeon Dunfermline", "Dunfermline", "英国", ["IMAX激光"], "chain", [
    "Dunfermline",
  ]),
  /* Dungannon */
  c("uk-omniplex-dungannon", "Omniplex Dungannon", "Dungannon", "英国", [], "chain", []),
  /* Dunoon */
  c("uk-studio-cinema-dunoon", "Studio Cinema Dunoon", "Dunoon", "英国", [], "chain", []),
  /* Durham */
  c("uk-odeon-durham", "Odeon Luxe Durham", "Durham", "英国", [], "chain", ["Durham"]),
  /* East Kilbride */
  c("uk-odeon-east-kilbride", "Odeon Luxe East Kilbride", "East Kilbride", "英国", [], "chain", [
    "East Kilbride",
  ]),
  /* Eastbourne */
  c("uk-cineworld-eastbourne-central", "Cineworld Eastbourne Central", "Eastbourne", "英国", [], "chain", []),
  /* Eastleigh */
  c("uk-vue-eastleigh", "Vue Eastleigh", "Eastleigh", "英国", [], "chain", ["Eastleigh"]),
  /* Edinburgh */
  c("uk-cineworld-edinburgh", "Cineworld Edinburgh", "Edinburgh", "英国", ["IMAX", "4DX", "ScreenX"], "chain", []),
  c("uk-dominion-cinema", "Dominion Cinema", "Edinburgh", "英国", [], "independent", []),
  c("uk-everyman-edinburgh", "Everyman Edinburgh", "Edinburgh", "英国", [], "chain", []),
  c("uk-odeon-edinburgh-fort-kinnaird", "Odeon Edinburgh Fort Kinnaird", "Edinburgh", "英国", [], "chain", [
    "Edinburgh Fort Kinnaird",
    "Fort Kinnaird",
  ]),
  c("uk-odeon-edinburgh-lothian-road", "Odeon Edinburgh Lothian Road", "Edinburgh", "英国", [], "chain", [
    "Edinburgh Lothian Road",
    "Lothian Road",
  ]),
  c("uk-odeon-edinburgh-west", "Odeon Luxe Edinburgh West", "Edinburgh", "英国", [], "chain", [
    "Edinburgh West",
    "Wester Hailes",
    "Odeon Edinburgh Wester Hailes",
  ]),
  c("uk-scotsman-picturehouse", "Scotsman Picturehouse", "Edinburgh", "英国", [], "independent", [
    "The Scotsman Picturehouse",
  ]),
  c("uk-vue-edinburgh-ocean-terminal", "Vue Edinburgh Ocean Terminal", "Edinburgh", "英国", [], "chain", [
    "Edinburgh Ocean Terminal",
    "Edinburgh Ocean",
    "Ocean Terminal",
  ]),
  c("uk-vue-edinburgh-omni-centre", "Vue Edinburgh Omni Centre", "Edinburgh", "英国", [], "chain", [
    "Edinburgh Omni Centre",
    "Edinburgh Omni",
    "Omni Centre",
  ]),
  /* Egham */
  c("uk-everyman-egham", "Everyman Egham", "Egham", "英国", [], "chain", []),
  /* Elgin */
  c("uk-moray-playhouse", "Moray Playhouse", "Elgin", "英国", [], "chain", []),
  /* Ellesmere Port */
  c("uk-vue-cheshire-oaks", "Vue Cheshire Oaks", "Ellesmere Port", "英国", [], "chain", [
    "Cheshire Oaks",
    "Ellesmere Port",
  ]),
  /* Ellon */
  c("uk-victoria-hall-ellon", "Victoria Hall Ellon", "Ellon", "英国", [], "independent", []),
  /* Ely */
  c("uk-cineworld-ely", "Cineworld Ely", "Ely", "英国", [], "chain", []),
  /* Epsom */
  c("uk-epsom-picturehouse", "Epsom Picturehouse", "Epsom", "英国", [], "chain", []),
  c("uk-odeon-epsom", "Odeon Luxe Epsom", "Epsom", "英国", [], "chain", ["Epsom"]),
  /* Esher */
  c("uk-everyman-esher", "Everyman Esher", "Esher", "英国", [], "chain", []),
  /* Exeter */
  c("uk-odeon-exeter", "Odeon Exeter", "Exeter", "英国", [], "chain", ["Exeter"]),
  c("uk-vue-exeter", "Vue Exeter", "Exeter", "英国", [], "chain", ["Exeter"]),
  /* Exmouth */
  c("uk-scott-cinemas-exmouth", "Scott Cinemas Exmouth", "Exmouth", "英国", [], "chain", [
    "Savoy Cinema Exmouth",
  ]),
  /* Falkirk */
  c("uk-cineworld-falkirk", "Cineworld Falkirk", "Falkirk", "英国", [], "chain", []),
  /* Falmouth */
  c("uk-merlin-phoenix-cinema-falmouth", "Merlin Phoenix Cinema Falmouth", "Falmouth", "英国", [], "chain", [
    "Phoenix Cinema Falmouth",
  ]),
  /* Fareham */
  c("uk-cineworld-whiteley", "Cineworld Whiteley", "Fareham", "英国", [], "chain", []),
  c("uk-reel-fareham", "Reel Fareham", "Fareham", "英国", [], "chain", []),
  /* Farnborough */
  c("uk-vue-farnborough", "Vue Farnborough", "Farnborough", "英国", [], "chain", ["Farnborough"]),
  /* Farnham */
  c("uk-reel-farnham", "Reel Farnham", "Farnham", "英国", [], "chain", []),
  /* Fort William */
  c("uk-highland-cinema", "Highland Cinema", "Fort William", "英国", [], "independent", []),
  /* Gainsborough */
  c("uk-savoy-gainsborough", "Savoy Gainsborough", "Gainsborough", "英国", [], "chain", []),
  /* Galashiels */
  c("uk-merlin-pavilion-cinema-galashiels", "Merlin Pavilion Cinema Galashiels", "Galashiels", "英国", [], "chain", [
    "Pavilion Cinema Galashiels",
  ]),
  c("uk-pavilion-cinema-galashiels", "Pavilion Cinema Galashiels", "Galashiels", "英国", [], "chain", []),
  /* Gateshead */
  c("uk-vue-gateshead", "Vue Gateshead", "Gateshead", "英国", [], "chain", ["Gateshead"]),
  /* Gerrards Cross */
  c("uk-everyman-gerrards-cross", "Everyman Gerrards Cross", "Gerrards Cross", "英国", [], "chain", []),
  /* Glasgow */
  c("uk-cineworld-glasgow-silverburn", "Cineworld Glasgow Silverburn", "Glasgow", "英国", ["IMAX激光", "4DX"], "chain", []),
  c("uk-everyman-glasgow", "Everyman Glasgow", "Glasgow", "英国", [], "chain", []),
  c("uk-grosvenor-picture-theatre", "Grosvenor Picture Theatre", "Glasgow", "英国", [], "independent", [
    "Grosvenor Cinema Glasgow",
    "Grosvenor Cinema",
    "Grosvenor Cinema Ashton Lane",
  ]),
  c("uk-imax-at-glasgow-science-centre", "IMAX at Glasgow Science Centre", "Glasgow", "英国", ["IMAX"], "independent", [
    "Glasgow Science Centre IMAX",
    "Cineworld IMAX at GSC",
  ]),
  c("uk-odeon-braehead", "Odeon Braehead", "Glasgow", "英国", ["IMAX激光"], "chain", [
    "Braehead",
    "Renfrew",
  ]),
  c("uk-odeon-glasgow-quay", "Odeon Luxe Glasgow Quay", "Glasgow", "英国", [], "chain", [
    "Glasgow Quay",
  ]),
  c("uk-vue-glasgow-fort", "Vue Glasgow Fort", "Glasgow", "英国", [], "chain", ["Glasgow Fort"]),
  c("uk-vue-glasgow-st-enoch", "Vue Glasgow St Enoch", "Glasgow", "英国", [], "chain", [
    "Glasgow St Enoch",
    "St Enoch",
  ]),
  /* Glenrothes */
  c("uk-kino-cinema-glenrothes", "Kino Cinema Glenrothes", "Glenrothes", "英国", [], "independent", []),
  /* Gloucester */
  c("uk-cineworld-gloucester-quays", "Cineworld Gloucester Quays", "Gloucester", "英国", [], "chain", []),
  /* Grantham */
  c("uk-savoy-grantham", "Savoy Grantham", "Grantham", "英国", [], "chain", []),
  /* Grays */
  c("uk-vue-thurrock", "Vue Thurrock", "Grays", "英国", [], "chain", [
    "Thurrock",
    "Lakeside",
    "Grays",
  ]),
  /* Great Yarmouth */
  c("uk-arc-cinema-great-yarmouth", "Arc Cinema Great Yarmouth", "Great Yarmouth", "英国", [], "chain", []),
  /* Greenock */
  c("uk-waterfront-cinema-greenock", "Waterfront Cinema Greenock", "Greenock", "英国", [], "chain", []),
  /* Guildford */
  c("uk-odeon-guildford", "Odeon Guildford", "Guildford", "英国", [], "chain", ["Guildford"]),
  /* Halesowen */
  c("uk-reel-quinton", "Reel Quinton", "Halesowen", "英国", [], "chain", [
    "Reel Quinton Birmingham",
    "Danilo Quinton",
  ]),
  /* Halifax */
  c("uk-vue-halifax", "Vue Halifax", "Halifax", "英国", [], "chain", ["Halifax"]),
  /* Hamilton */
  c("uk-vue-hamilton", "Vue Hamilton", "Hamilton", "英国", [], "chain", ["Hamilton"]),
  /* Harlow */
  c("uk-cineworld-harlow-harvey-centre", "Cineworld Harlow Harvey Centre", "Harlow", "英国", [], "chain", []),
  c("uk-cineworld-harlow-queensgate", "Cineworld Harlow Queensgate", "Harlow", "英国", [], "chain", []),
  /* Harrogate */
  c("uk-everyman-harrogate", "Everyman Harrogate", "Harrogate", "英国", [], "chain", []),
  c("uk-odeon-harrogate", "Odeon Harrogate", "Harrogate", "英国", [], "chain", ["Harrogate"]),
  /* Harrow */
  c("uk-vue-harrow", "Vue Harrow", "Harrow", "英国", [], "chain", ["Harrow"]),
  /* Hartlepool */
  c("uk-vue-hartlepool", "Vue Hartlepool", "Hartlepool", "英国", [], "chain", ["Hartlepool"]),
  /* Hastings */
  c("uk-odeon-hastings", "Odeon Hastings", "Hastings", "英国", [], "chain", ["Hastings"]),
  /* Hatfield */
  c("uk-odeon-hatfield", "Odeon Hatfield", "Hatfield", "英国", [], "chain", ["Hatfield"]),
  /* Haverhill */
  c("uk-cineworld-haverhill", "Cineworld Haverhill", "Haverhill", "英国", [], "chain", []),
  /* Hawick */
  c("uk-tower-mill-cinema", "Tower Mill Cinema", "Hawick", "英国", [], "independent", []),
  /* Helensburgh */
  c("uk-tower-digital-arts-centre", "Tower Digital Arts Centre", "Helensburgh", "英国", [], "independent", []),
  /* Helston */
  c("uk-merlin-flora-cinema-helston", "Merlin Flora Cinema Helston", "Helston", "英国", [], "chain", [
    "Flora Cinema Helston",
  ]),
  /* Hemel Hempstead */
  c("uk-cineworld-hemel-hempstead", "Cineworld Hemel Hempstead", "Hemel Hempstead", "英国", ["IMAX"], "chain", []),
  /* Henley-on-Thames */
  c("uk-regal-picturehouse", "Regal Picturehouse", "Henley-on-Thames", "英国", [], "chain", [
    "Regal Henley",
  ]),
  /* Hereford */
  c("uk-odeon-hereford", "Odeon Hereford", "Hereford", "英国", [], "chain", ["Hereford"]),
  /* High Wycombe */
  c("uk-cineworld-high-wycombe", "Cineworld High Wycombe", "High Wycombe", "英国", [], "chain", []),
  c("uk-omniplex-high-wycombe", "Omniplex High Wycombe", "High Wycombe", "英国", [], "chain", [
    "Empire High Wycombe",
  ]),
  /* Hinckley */
  c("uk-cineworld-hinckley", "Cineworld Hinckley", "Hinckley", "英国", [], "chain", []),
  /* Horsham */
  c("uk-everyman-horsham", "Everyman Horsham", "Horsham", "英国", [], "chain", []),
  /* Hucknall */
  c("uk-arc-cinema-hucknall", "Arc Cinema Hucknall", "Hucknall", "英国", [], "chain", [
    "Arc Cinema at the Byron Hucknall",
  ]),
  /* Huddersfield */
  c("uk-odeon-huddersfield", "Odeon Huddersfield", "Huddersfield", "英国", [], "chain", [
    "Huddersfield",
  ]),
  c("uk-light-huddersfield", "The Light Huddersfield", "Huddersfield", "英国", [], "chain", [
    "Light Cinemas Huddersfield",
  ]),
  /* Hull */
  c("uk-cineworld-hull", "Cineworld Hull", "Hull", "英国", ["4DX", "ScreenX"], "chain", []),
  c("uk-odeon-hull", "Odeon Luxe Hull", "Hull", "英国", [], "chain", [
    "Hull",
    "Kingston upon Hull",
  ]),
  c("uk-reel-hull", "Reel Hull", "Hull", "英国", [], "chain", []),
  c("uk-vue-hull", "Vue Hull", "Hull", "英国", [], "chain", [
    "Hull",
    "Kingston upon Hull",
  ]),
  /* Huntingdon */
  c("uk-cineworld-huntingdon", "Cineworld Huntingdon", "Huntingdon", "英国", [], "chain", []),
  /* Huntly */
  c("uk-number-30", "Number 30", "Huntly", "英国", [], "independent", []),
  /* Ilfracombe */
  c("uk-merlin-embassy-cinema-ilfracombe", "Merlin Embassy Cinema Ilfracombe", "Ilfracombe", "英国", [], "chain", [
    "Embassy Cinema Ilfracombe",
  ]),
  /* Inverness */
  c("uk-eden-court-theatre", "Eden Court Theatre", "Inverness", "英国", [], "independent", []),
  c("uk-vue-inverness", "Vue Inverness", "Inverness", "英国", [], "chain", ["Inverness"]),
  /* Ipswich */
  c("uk-cineworld-ipswich", "Cineworld Ipswich", "Ipswich", "英国", ["IMAX", "4DX"], "chain", []),
  c("uk-omniplex-ipswich", "Omniplex Ipswich", "Ipswich", "英国", [], "chain", ["Empire Ipswich"]),
  /* Isle of Whithorn */
  c("uk-machar-movies", "Machar Movies", "Isle of Whithorn", "英国", [], "independent", []),
  /* Kilmarnock */
  c("uk-odeon-kilmarnock", "Odeon Kilmarnock", "Kilmarnock", "英国", [], "chain", ["Kilmarnock"]),
  /* Kingsbridge */
  c("uk-merlin-kings-cinema-kingsbridge", "Merlin Kings Cinema Kingsbridge", "Kingsbridge", "英国", [], "chain", [
    "Kings Cinema Kingsbridge",
  ]),
  /* Kingston upon Thames */
  c("uk-odeon-kingston", "Odeon Kingston", "London", "英国", ["IMAX激光"], "chain", [
    "Kingston",
    "Kingston upon Thames",
  ]),
  /* Kirkcaldy */
  c("uk-adam-smith-theatre", "Adam Smith Theatre", "Kirkcaldy", "英国", [], "independent", []),
  /* Kirkwall */
  c("uk-phoenix-cinema-kirkwall", "Phoenix Cinema Kirkwall", "Kirkwall", "英国", [], "independent", [
    "Phoenix Kirkwall",
  ]),
  /* Knutsford */
  c("uk-curzon-knutsford", "Curzon Knutsford", "Knutsford", "英国", [], "chain", []),
  /* Lancaster */
  c("uk-vue-lancaster", "Vue Lancaster", "Lancaster", "英国", [], "chain", ["Lancaster"]),
  /* Larne */
  c("uk-omniplex-larne", "Omniplex Larne", "Larne", "英国", [], "chain", []),
  /* Leamington Spa */
  c("uk-vue-leamington-spa", "Vue Leamington Spa", "Leamington Spa", "英国", [], "chain", [
    "Leamington Spa",
  ]),
  /* Leeds */
  c("uk-cineworld-leeds-white-rose", "Cineworld Leeds White Rose", "Leeds", "英国", ["IMAX", "ScreenX"], "chain", []),
  c("uk-cottage-road-cinema-leeds", "Cottage Road Cinema", "Leeds", "英国", [], "independent", []),
  c("uk-everyman-leeds", "Everyman Leeds", "Leeds", "英国", [], "chain", []),
  c("uk-odeon-leeds-thorpe-park", "Odeon Luxe Leeds Thorpe Park", "Leeds", "英国", ["Dolby Cinema"], "chain", [
    "Leeds Thorpe Park",
    "Thorpe Park",
  ]),
  c("uk-showcase-cinema-de-lux-leeds", "Showcase Cinema de Lux Leeds", "Leeds", "英国", [], "chain", [
    "Showcase Leeds",
  ]),
  c("uk-vue-leeds-kirkstall", "Vue Leeds Kirkstall", "Leeds", "英国", [], "chain", [
    "Leeds Kirkstall",
    "Kirkstall",
    "Leeds Kirkstall Road",
  ]),
  c("uk-vue-leeds-the-light", "Vue Leeds The Light", "Leeds", "英国", [], "chain", [
    "Leeds The Light",
    "Leeds Light",
    "The Light",
  ]),
  /* Leicester */
  c("uk-odeon-leicester", "Odeon Luxe Leicester", "Leicester", "英国", [], "chain", ["Leicester"]),
  c("uk-showcase-cinema-de-lux-leicester", "Showcase Cinema de Lux Leicester", "Leicester", "英国", [], "chain", [
    "Showcase Leicester",
  ]),
  c("uk-vue-leicester", "Vue Leicester", "Leicester", "英国", [], "chain", ["Leicester"]),
  /* Lerwick */
  c("uk-mareel", "Mareel", "Lerwick", "英国", [], "independent", []),
  /* Lewes */
  c("uk-depot-lewes", "Depot", "Lewes", "英国", [], "independent", ["Depot Cinema Lewes"]),
  /* Lincoln */
  c("uk-everyman-lincoln", "Everyman Lincoln", "Lincoln", "英国", [], "chain", []),
  c("uk-odeon-lincoln", "Odeon Lincoln", "Lincoln", "英国", [], "chain", ["Lincoln"]),
  /* Lisburn */
  c("uk-omniplex-lisburn", "Omniplex Lisburn", "Lisburn", "英国", [], "chain", []),
  /* Liverpool */
  c("uk-cineworld-liverpool-speke", "Cineworld Liverpool Speke", "Liverpool", "英国", ["4DX", "ScreenX"], "chain", [
    "Cineworld Speke",
  ]),
  c("uk-everyman-liverpool", "Everyman Liverpool", "Liverpool", "英国", [], "chain", []),
  c("uk-odeon-liverpool-one", "Odeon Liverpool One", "Liverpool", "英国", ["IMAX激光", "Dolby Cinema"], "chain", [
    "Liverpool One",
    "Liverpool ONE",
  ]),
  c("uk-odeon-liverpool-switch-island", "Odeon Luxe Liverpool Switch Island", "Liverpool", "英国", [], "chain", [
    "Liverpool Switch Island",
    "Switch Island",
    "Bootle",
  ]),
  c("uk-showcase-cinema-de-lux-liverpool", "Showcase Cinema de Lux Liverpool", "Liverpool", "英国", [], "chain", [
    "Showcase Liverpool",
  ]),
  /* Livingston */
  c("uk-vue-livingston", "Vue Livingston", "Livingston", "英国", [], "chain", ["Livingston"]),
  /* Llandudno Junction */
  c("uk-cineworld-llandudno", "Cineworld Llandudno", "Llandudno Junction", "英国", [], "chain", []),
  /* Llanelli */
  c("uk-odeon-llanelli", "Odeon Llanelli", "Llanelli", "英国", [], "chain", ["Llanelli"]),
  /* London */
  c("uk-bertha-dochouse-london", "Bertha DocHouse", "London", "英国", [], "independent", [
    "DocHouse",
  ]),
  c("uk-cineworld-london-bexleyheath", "Cineworld London Bexleyheath", "London", "英国", [], "chain", []),
  c("uk-cineworld-london-enfield", "Cineworld London Enfield", "London", "英国", ["IMAX", "4DX"], "chain", []),
  c("uk-cineworld-london-feltham", "Cineworld London Feltham", "London", "英国", ["4DX"], "chain", []),
  c("uk-cineworld-london-hounslow", "Cineworld London Hounslow", "London", "英国", ["ScreenX"], "chain", []),
  c("uk-cineworld-london-ilford", "Cineworld London Ilford", "London", "英国", [], "chain", []),
  c("uk-cineworld-london-leicester-square", "Cineworld London Leicester Square", "London", "英国", ["IMAX激光", "4DX"], "chain", []),
  c("uk-cineworld-london-south-ruislip", "Cineworld London South Ruislip", "London", "英国", [], "chain", []),
  c("uk-cineworld-london-the-o2-greenwich", "Cineworld London The O2 Greenwich", "London", "英国", ["4DX", "ScreenX"], "chain", []),
  c("uk-cineworld-london-wandsworth", "Cineworld London Wandsworth", "London", "英国", ["4DX", "ScreenX"], "chain", []),
  c("uk-cineworld-london-wembley", "Cineworld London Wembley", "London", "英国", ["4DX"], "chain", []),
  c("uk-cineworld-london-west-india-quay", "Cineworld London West India Quay", "London", "英国", [], "chain", []),
  c("uk-cineworld-london-wood-green", "Cineworld London Wood Green", "London", "英国", [], "chain", []),
  c("uk-crouch-end-picturehouse", "Crouch End Picturehouse", "London", "英国", [], "chain", []),
  c("uk-curzon-aldgate", "Curzon Aldgate", "London", "英国", [], "chain", []),
  c("uk-curzon-camden", "Curzon Camden", "London", "英国", [], "chain", []),
  c("uk-curzon-hoxton", "Curzon Hoxton", "London", "英国", [], "chain", []),
  c("uk-curzon-kingston", "Curzon Kingston", "London", "英国", [], "chain", []),
  c("uk-curzon-sea-containers", "Curzon Sea Containers", "London", "英国", [], "chain", [
    "Curzon Mondrian",
  ]),
  c("uk-curzon-victoria", "Curzon Victoria", "London", "英国", [], "chain", []),
  c("uk-curzon-wimbledon", "Curzon Wimbledon", "London", "英国", [], "chain", ["HMVcurzon"]),
  c("uk-ealing-picturehouse", "Ealing Picturehouse", "London", "英国", [], "chain", []),
  c("uk-east-dulwich-picturehouse", "East Dulwich Picturehouse", "London", "英国", [], "chain", []),
  c("uk-everyman-baker-street", "Everyman Baker Street", "London", "英国", [], "chain", []),
  c("uk-everyman-barnet", "Everyman Barnet", "London", "英国", [], "chain", []),
  c("uk-everyman-belsize-park", "Everyman Belsize Park", "London", "英国", [], "chain", []),
  c("uk-everyman-borough-yards", "Everyman Borough Yards", "London", "英国", [], "chain", []),
  c("uk-everyman-brentford", "Everyman Brentford", "London", "英国", [], "chain", []),
  c("uk-everyman-broadgate", "Everyman Broadgate", "London", "英国", [], "chain", []),
  c("uk-everyman-canary-wharf", "Everyman Canary Wharf", "London", "英国", [], "chain", []),
  c("uk-everyman-chelsea", "Everyman Chelsea", "London", "英国", [], "chain", []),
  c("uk-everyman-crystal-palace", "Everyman Crystal Palace", "London", "英国", [], "chain", []),
  c("uk-everyman-maida-vale", "Everyman Maida Vale", "London", "英国", [], "chain", []),
  c("uk-everyman-muswell-hill", "Everyman Muswell Hill", "London", "英国", [], "chain", []),
  c("uk-everyman-screen-on-the-green", "Everyman Screen on the Green", "London", "英国", [], "chain", []),
  c("uk-everyman-stratford-international", "Everyman Stratford International", "London", "英国", [], "chain", [
    "Everyman Stratford Cross",
  ]),
  c("uk-everyman-the-whiteley", "Everyman The Whiteley", "London", "英国", [], "chain", [
    "Everyman at The Whiteley",
  ]),
  c("uk-finsbury-park-picturehouse", "Finsbury Park Picturehouse", "London", "英国", [], "chain", []),
  c("uk-odeon-greenwich", "Odeon Greenwich", "London", "英国", ["IMAX激光"], "chain", ["Greenwich"]),
  c("uk-odeon-acton", "Odeon Luxe Acton", "London", "英国", [], "chain", ["Acton"]),
  c("uk-odeon-haymarket", "Odeon Luxe Haymarket", "London", "英国", [], "chain", [
    "Haymarket",
    "London Haymarket",
    "Panton Street",
  ]),
  c("uk-odeon-holloway", "Odeon Luxe Holloway", "London", "英国", [], "chain", ["Holloway"]),
  c("uk-odeon-islington", "Odeon Luxe Islington", "London", "英国", [], "chain", [
    "Islington",
    "Luxe & Dine Islington",
    "Odeon Luxe & Dine Islington",
  ]),
  c("uk-odeon-lee-valley", "Odeon Luxe Lee Valley", "London", "英国", [], "chain", [
    "Lee Valley",
    "Edmonton",
  ]),
  c("uk-odeon-putney", "Odeon Luxe Putney", "London", "英国", [], "chain", ["Putney"]),
  c("uk-odeon-swiss-cottage", "Odeon Luxe Swiss Cottage", "London", "英国", ["IMAX"], "chain", [
    "Swiss Cottage",
  ]),
  c("uk-odeon-west-end", "Odeon Luxe West End", "London", "英国", ["Dolby Cinema"], "chain", [
    "West End",
    "London West End",
  ]),
  c("uk-odeon-richmond", "Odeon Richmond", "London", "英国", [], "chain", [
    "Richmond",
    "Richmond upon Thames",
  ]),
  c("uk-odeon-south-woodford", "Odeon South Woodford", "London", "英国", [], "chain", [
    "South Woodford",
  ]),
  c("uk-odeon-streatham", "Odeon Streatham", "London", "英国", [], "chain", ["Streatham"]),
  c("uk-odeon-tottenham-court-road", "Odeon Tottenham Court Road", "London", "英国", [], "chain", [
    "Tottenham Court Road",
    "London Tottenham Court Road",
  ]),
  c("uk-odeon-wimbledon", "Odeon Wimbledon", "London", "英国", ["IMAX激光"], "chain", ["Wimbledon"]),
  c("uk-rich-mix-london", "Rich Mix", "London", "英国", [], "independent", []),
  c("uk-cinema-museum-london", "The Cinema Museum", "London", "英国", [], "archive", [
    "Cinema Museum",
  ]),
  c("uk-the-gate-picturehouse", "The Gate Picturehouse", "London", "英国", [], "chain", [
    "Gate Cinema",
    "The Gate",
  ]),
  c("uk-the-nickel-london", "The Nickel", "London", "英国", [], "independent", [
    "The Nickel Cinema",
    "Nickel Cinema",
  ]),
  c("uk-vue-eltham", "Vue Eltham", "London", "英国", [], "chain", ["Eltham"]),
  c("uk-vue-finchley-north", "Vue Finchley North", "London", "英国", [], "chain", [
    "Finchley North",
    "North Finchley",
  ]),
  c("uk-vue-finchley-road", "Vue Finchley Road", "London", "英国", [], "chain", [
    "Finchley Road",
    "O2 Centre",
  ]),
  c("uk-vue-fulham-broadway", "Vue Fulham Broadway", "London", "英国", [], "chain", [
    "Fulham Broadway",
    "Fulham",
  ]),
  c("uk-vue-islington", "Vue Islington", "London", "英国", [], "chain", [
    "Islington",
    "Angel",
  ]),
  c("uk-vue-piccadilly", "Vue Piccadilly", "London", "英国", [], "chain", [
    "Piccadilly",
    "Piccadilly Circus",
  ]),
  c("uk-vue-westfield-london", "Vue Westfield London", "London", "英国", [], "chain", [
    "Westfield London",
    "Westfield Shepherds Bush",
    "Westfield",
    "Shepherds Bush",
  ]),
  c("uk-vue-westfield-stratford", "Vue Westfield Stratford", "London", "英国", [], "chain", [
    "Westfield Stratford",
    "Stratford",
  ]),
  c("uk-vue-wood-green", "Vue Wood Green", "London", "英国", [], "chain", ["Wood Green"]),
  c("uk-west-norwood-picturehouse", "West Norwood Picturehouse", "London", "英国", [], "chain", []),
  /* Loughborough */
  c("uk-odeon-loughborough", "Odeon Loughborough", "Loughborough", "英国", [], "chain", [
    "Loughborough",
  ]),
  /* Louth */
  c("uk-parkway-louth", "Parkway Louth", "Louth", "英国", [], "chain", [
    "Playhouse Cinema Louth",
    "Parkway Playhouse Louth",
  ]),
  /* Luton */
  c("uk-cineworld-luton", "Cineworld Luton", "Luton", "英国", [], "chain", []),
  /* Maidenhead */
  c("uk-odeon-maidenhead", "Odeon Luxe Maidenhead", "Maidenhead", "英国", [], "chain", [
    "Maidenhead",
  ]),
  /* Maidstone */
  c("uk-odeon-maidstone", "Odeon Luxe Maidstone", "Maidstone", "英国", [], "chain", ["Maidstone"]),
  /* Manchester */
  c("uk-cineworld-manchester-didsbury", "Cineworld Manchester Didsbury", "Manchester", "英国", ["4DX", "ScreenX"], "chain", [
    "Cineworld Didsbury",
  ]),
  c("uk-everyman-manchester-st-johns", "Everyman Manchester St. John's", "Manchester", "英国", [], "chain", []),
  c("uk-odeon-manchester-great-northern", "Odeon Manchester Great Northern", "Manchester", "英国", [], "chain", [
    "Manchester Great Northern",
    "Great Northern",
  ]),
  /* Mansfield */
  c("uk-odeon-mansfield", "Odeon Mansfield", "Mansfield", "英国", ["IMAX"], "chain", ["Mansfield"]),
  /* Marlow */
  c("uk-everyman-marlow", "Everyman Marlow", "Marlow", "英国", [], "chain", []),
  /* Merthyr Tydfil */
  c("uk-vue-merthyr-tydfil", "Vue Merthyr Tydfil", "Merthyr Tydfil", "英国", [], "chain", [
    "Merthyr Tydfil",
    "Merthyr",
  ]),
  /* Middlesbrough */
  c("uk-odeon-middlesbrough", "Odeon Luxe Middlesbrough", "Middlesbrough", "英国", ["IMAX激光"], "chain", [
    "Middlesbrough",
  ]),
  /* Milford Haven */
  c("uk-torch-theatre-milford-haven", "Torch Theatre", "Milford Haven", "英国", [], "independent", [
    "Theatr Torch",
  ]),
  /* Milton Keynes */
  c("uk-cineworld-milton-keynes", "Cineworld Milton Keynes", "Milton Keynes", "英国", ["4DX", "ScreenX"], "chain", []),
  c("uk-odeon-milton-keynes-stadium", "Odeon Milton Keynes Stadium", "Milton Keynes", "英国", ["IMAX"], "chain", [
    "Milton Keynes Stadium",
    "Milton Keynes",
  ]),
  /* Mold */
  c("uk-theatr-clwyd-mold", "Theatr Clwyd", "Mold", "英国", [], "independent", [
    "Clwyd Theatr Cymru",
  ]),
  /* Montrose */
  c("uk-montrose-playhouse", "Montrose Playhouse", "Montrose", "英国", [], "independent", []),
  /* Morecambe */
  c("uk-reel-morecambe", "Reel Morecambe", "Morecambe", "英国", [], "chain", []),
  /* Murton */
  c("uk-cineworld-dalton-park", "Cineworld Dalton Park", "Murton", "英国", [], "chain", []),
  /* New Brighton */
  c("uk-light-new-brighton", "The Light New Brighton", "New Brighton", "英国", [], "chain", [
    "Light Cinemas New Brighton",
  ]),
  /* Newark-on-Trent */
  c("uk-odeon-newark", "Odeon Newark", "Newark-on-Trent", "英国", [], "chain", [
    "Newark",
    "Newark-on-Trent",
  ]),
  /* Newbury */
  c("uk-vue-newbury", "Vue Newbury", "Newbury", "英国", [], "chain", ["Newbury"]),
  /* Newcastle upon Tyne */
  c("uk-cineworld-newcastle-upon-tyne", "Cineworld Newcastle upon Tyne", "Newcastle", "英国", ["4DX", "ScreenX"], "chain", []),
  c("uk-everyman-newcastle", "Everyman Newcastle", "Newcastle", "英国", [], "chain", []),
  c("uk-star-and-shadow-newcastle", "Star and Shadow Cinema", "Newcastle", "英国", [], "independent", [
    "Star & Shadow Cinema",
  ]),
  /* Newcastle-under-Lyme */
  c("uk-vue-newcastle-under-lyme", "Vue Newcastle-under-Lyme", "Newcastle-under-Lyme", "英国", [], "chain", [
    "Newcastle-under-Lyme",
    "Newcastle Under Lyme",
  ]),
  /* Newport */
  c("uk-cineworld-isle-of-wight", "Cineworld Isle of Wight", "Newport", "英国", [], "chain", [
    "Cineworld Newport Isle of Wight",
  ]),
  c("uk-cineworld-newport", "Cineworld Newport", "Newport", "英国", ["4DX", "ScreenX"], "chain", [
    "Cineworld Newport Spytty Park",
  ]),
  /* Newry */
  c("uk-omniplex-newry", "Omniplex Newry", "Newry", "英国", [], "chain", []),
  /* Newton Abbot */
  c("uk-scott-cinemas-newton-abbot", "Scott Cinemas Newton Abbot", "Newton Abbot", "英国", [], "chain", [
    "Alexandra Cinema Newton Abbot",
  ]),
  /* Newton Stewart */
  c("uk-the-cinema-newton-stewart", "The Cinema Newton Stewart", "Newton Stewart", "英国", [], "independent", []),
  /* Northallerton */
  c("uk-everyman-northallerton", "Everyman Northallerton", "Northallerton", "英国", [], "chain", []),
  /* Northampton */
  c("uk-odeon-northampton", "Odeon Luxe Northampton", "Northampton", "英国", [], "chain", [
    "Northampton",
    "Sixfields",
  ]),
  c("uk-vue-northampton", "Vue Northampton", "Northampton", "英国", [], "chain", ["Northampton"]),
  /* Northwich */
  c("uk-odeon-northwich-barons-quay", "Odeon Northwich Barons Quay", "Northwich", "英国", [], "chain", [
    "Northwich Barons Quay",
    "Northwich",
    "Barons Quay",
  ]),
  /* Norwich */
  c("uk-odeon-norwich", "Odeon Luxe Norwich", "Norwich", "英国", ["IMAX激光"], "chain", ["Norwich"]),
  c("uk-vue-norwich", "Vue Norwich", "Norwich", "英国", [], "chain", ["Norwich"]),
  /* Nottingham */
  c("uk-savoy-nottingham", "Savoy Nottingham", "Nottingham", "英国", [], "chain", []),
  c("uk-showcase-cinema-de-lux-nottingham", "Showcase Cinema de Lux Nottingham", "Nottingham", "英国", [], "chain", [
    "Showcase Nottingham",
  ]),
  c("uk-vue-nottingham", "Vue Nottingham", "Nottingham", "英国", [], "chain", ["Nottingham"]),
  /* Nuneaton */
  c("uk-odeon-nuneaton", "Odeon Luxe Nuneaton", "Nuneaton", "英国", [], "chain", ["Nuneaton"]),
  /* Okehampton */
  c("uk-merlin-new-carlton-cinema-okehampton", "Merlin New Carlton Cinema Okehampton", "Okehampton", "英国", [], "chain", [
    "New Carlton Cinema Okehampton",
  ]),
  /* Oldham */
  c("uk-odeon-oldham", "Odeon Oldham", "Oldham", "英国", [], "chain", ["Oldham"]),
  /* Omagh */
  c("uk-omniplex-omagh", "Omniplex Omagh", "Omagh", "英国", [], "chain", []),
  /* Orpington */
  c("uk-odeon-orpington", "Odeon Orpington", "Orpington", "英国", [], "chain", ["Orpington"]),
  /* Oxford */
  c("uk-vue-oxford", "Vue Oxford", "Oxford", "英国", [], "chain", ["Oxford"]),
  /* Oxted */
  c("uk-everyman-oxted", "Everyman Oxted", "Oxted", "英国", [], "chain", []),
  /* Paignton */
  c("uk-vue-torbay", "Vue Torbay", "Paignton", "英国", [], "chain", [
    "Torbay",
    "Paignton",
  ]),
  /* Paisley */
  c("uk-showcase-cinema-de-lux-glasgow-paisley", "Showcase Cinema de Lux Glasgow Paisley", "Paisley", "英国", [], "chain", [
    "Showcase Glasgow Paisley",
  ]),
  c("uk-showcase-cinema-de-lux-paisley", "Showcase Cinema de Lux Paisley", "Paisley", "英国", [], "chain", [
    "Showcase Paisley",
  ]),
  /* Penzance */
  c("uk-merlin-savoy-cinema-penzance", "Merlin Savoy Cinema Penzance", "Penzance", "英国", [], "chain", [
    "Savoy Cinema Penzance",
  ]),
  c("uk-merlin-the-ritz-penzance", "Merlin The Ritz Penzance", "Penzance", "英国", [], "chain", [
    "The Ritz Penzance",
  ]),
  /* Perth */
  c("uk-perth-playhouse", "Perth Playhouse", "Perth", "英国", [], "independent", [
    "Playhouse Cinema Perth",
  ]),
  /* Peterborough */
  c("uk-odeon-peterborough", "Odeon Luxe Peterborough", "Peterborough", "英国", ["IMAX激光"], "chain", [
    "Peterborough",
    "Queensgate",
  ]),
  c("uk-showcase-cinema-de-lux-peterborough", "Showcase Cinema de Lux Peterborough", "Peterborough", "英国", [], "chain", [
    "Showcase Peterborough",
  ]),
  /* Peterhead */
  c("uk-arc-cinema-peterhead", "Arc Cinema Peterhead", "Peterhead", "英国", [], "chain", []),
  /* Plymouth */
  c("uk-cineworld-plymouth", "Cineworld Plymouth", "Plymouth", "英国", ["IMAX", "4DX"], "chain", []),
  c("uk-everyman-plymouth", "Everyman Plymouth", "Plymouth", "英国", [], "chain", []),
  c("uk-vue-plymouth", "Vue Plymouth", "Plymouth", "英国", [], "chain", ["Plymouth"]),
  /* Poole */
  c("uk-vue-poole", "Vue Poole", "Poole", "英国", [], "chain", [
    "Poole",
    "Tower Park",
  ]),
  /* Port Talbot */
  c("uk-reel-port-talbot", "Reel Port Talbot", "Port Talbot", "英国", [], "chain", []),
  /* Portree */
  c("uk-las-port-righ", "LAS Port Righ", "Portree", "英国", [], "independent", [
    "Aros Cinema Portree",
  ]),
  /* Portsmouth */
  c("uk-odeon-port-solent", "Odeon Port Solent", "Portsmouth", "英国", [], "chain", [
    "Port Solent",
    "Portsmouth",
  ]),
  c("uk-vue-portsmouth", "Vue Portsmouth", "Portsmouth", "英国", [], "chain", [
    "Portsmouth",
    "Gunwharf Quays",
  ]),
  /* Prestatyn */
  c("uk-merlin-scala-cinema-prestatyn", "Merlin Scala Cinema Prestatyn", "Prestatyn", "英国", [], "chain", [
    "Scala Cinema Prestatyn",
  ]),
  /* Preston */
  c("uk-arc-cinema-preston", "Arc Cinema Preston", "Preston", "英国", [], "chain", []),
  c("uk-odeon-preston", "Odeon Preston", "Preston", "英国", [], "chain", ["Preston"]),
  c("uk-vue-preston", "Vue Preston", "Preston", "英国", [], "chain", ["Preston"]),
  /* Reading */
  c("uk-showcase-cinema-de-lux-reading", "Showcase Cinema de Lux Reading", "Reading", "英国", [], "chain", [
    "Showcase Reading",
  ]),
  c("uk-vue-reading", "Vue Reading", "Reading", "英国", [], "chain", ["Reading"]),
  /* Redcar */
  c("uk-merlin-the-regent-redcar", "Merlin The Regent Redcar", "Redcar", "英国", [], "chain", [
    "The Regent Redcar",
  ]),
  /* Redditch */
  c("uk-vue-redditch", "Vue Redditch", "Redditch", "英国", [], "chain", ["Redditch"]),
  /* Redhill */
  c("uk-light-redhill", "The Light Redhill", "Redhill", "英国", [], "chain", [
    "Light Cinemas Redhill",
  ]),
  /* Redruth */
  c("uk-merlin-regal-cinema-redruth", "Merlin Regal Cinema Redruth", "Redruth", "英国", [], "chain", [
    "Regal Cinema Redruth",
    "Regal Cinema & Theatre Redruth",
  ]),
  /* Reigate */
  c("uk-everyman-reigate", "Everyman Reigate", "Reigate", "英国", [], "chain", []),
  /* Rhyl */
  c("uk-merlin-strand-cinema-rhyl", "Merlin Strand Cinema Rhyl", "Rhyl", "英国", [], "chain", [
    "Strand Cinema Rhyl",
  ]),
  /* Rochdale */
  c("uk-odeon-rochdale", "Odeon Rochdale", "Rochdale", "英国", [], "chain", ["Rochdale"]),
  c("uk-reel-rochdale", "Reel Rochdale", "Rochdale", "英国", [], "chain", []),
  /* Rochester */
  c("uk-cineworld-rochester", "Cineworld Rochester", "Rochester", "英国", [], "chain", []),
  /* Romford */
  c("uk-vue-romford", "Vue Romford", "Romford", "英国", [], "chain", ["Romford"]),
  /* Rotherham */
  c("uk-arc-cinema-rotherham", "Arc Cinema Rotherham", "Rotherham", "英国", [], "chain", []),
  /* Rothesay */
  c("uk-winter-gardens-cinema-rothesay", "Winter Gardens Cinema Rothesay", "Rothesay", "英国", [], "independent", []),
  /* Rugby */
  c("uk-cineworld-rugby", "Cineworld Rugby", "Rugby", "英国", [], "chain", []),
  /* Rushden */
  c("uk-cineworld-rushden-lakes", "Cineworld Rushden Lakes", "Rushden", "英国", ["IMAX激光", "4DX", "ScreenX"], "chain", []),
  /* Salford */
  c("uk-vue-manchester-quayside", "Vue Manchester Quayside", "Salford", "英国", [], "chain", [
    "Manchester Quayside",
    "Quayside",
    "MediaCityUK",
    "Salford Quays",
  ]),
  /* Salisbury */
  c("uk-everyman-salisbury", "Everyman Salisbury", "Salisbury", "英国", [], "chain", []),
  c("uk-odeon-salisbury", "Odeon Salisbury", "Salisbury", "英国", [], "chain", ["Salisbury"]),
  /* Saltcoats */
  c("uk-premier-cinema-saltcoats", "Premier Cinema Saltcoats", "Saltcoats", "英国", [], "independent", []),
  /* Scunthorpe */
  c("uk-vue-scunthorpe", "Vue Scunthorpe", "Scunthorpe", "英国", [], "chain", ["Scunthorpe"]),
  /* Sheffield */
  c("uk-cineworld-sheffield", "Cineworld Sheffield", "Sheffield", "英国", ["IMAX激光", "4DX", "ScreenX"], "chain", []),
  c("uk-odeon-sheffield", "Odeon Luxe Sheffield", "Sheffield", "英国", [], "chain", ["Sheffield"]),
  c("uk-light-sheffield", "The Light Sheffield", "Sheffield", "英国", [], "chain", [
    "Light Cinemas Sheffield",
  ]),
  c("uk-vue-sheffield", "Vue Sheffield", "Sheffield", "英国", [], "chain", [
    "Sheffield",
    "Meadowhall",
  ]),
  /* Shrewsbury */
  c("uk-cineworld-shrewsbury", "Cineworld Shrewsbury", "Shrewsbury", "英国", [], "chain", []),
  /* Sidmouth */
  c("uk-scott-cinemas-sidmouth", "Scott Cinemas Sidmouth", "Sidmouth", "英国", [], "chain", [
    "Radway Cinema Sidmouth",
  ]),
  /* Sittingbourne */
  c("uk-light-sittingbourne", "The Light Sittingbourne", "Sittingbourne", "英国", [], "chain", [
    "Light Cinemas Sittingbourne",
  ]),
  /* Solihull */
  c("uk-cineworld-solihull", "Cineworld Solihull", "Solihull", "英国", [], "chain", []),
  /* Southampton */
  c("uk-harbour-lights-picturehouse", "Harbour Lights Picturehouse", "Southampton", "英国", [], "chain", [
    "Harbour Lights",
  ]),
  c("uk-showcase-cinema-de-lux-southampton", "Showcase Cinema de Lux Southampton", "Southampton", "英国", [], "chain", [
    "Showcase Southampton",
  ]),
  /* Southend-on-Sea */
  c("uk-odeon-southend", "Odeon Southend", "Southend-on-Sea", "英国", [], "chain", [
    "Southend",
    "Southend-on-Sea",
  ]),
  /* Southport */
  c("uk-vue-southport", "Vue Southport", "Southport", "英国", [], "chain", ["Southport"]),
  /* St Andrews */
  c("uk-new-picture-house-st-andrews", "New Picture House St Andrews", "St Andrews", "英国", [], "independent", [
    "T-Squared Social St Andrews",
  ]),
  /* St Helens */
  c("uk-cineworld-st-helens", "Cineworld St Helens", "St Helens", "英国", [], "chain", []),
  /* St Ives */
  c("uk-merlin-royal-cinema-st-ives", "Merlin Royal Cinema St Ives", "St Ives", "英国", [], "chain", [
    "Royal Cinema St Ives",
  ]),
  /* St Neots */
  c("uk-cineworld-st-neots", "Cineworld St Neots", "St Neots", "英国", [], "chain", []),
  /* Stafford */
  c("uk-odeon-stafford", "Odeon Luxe Stafford", "Stafford", "英国", [], "chain", ["Stafford"]),
  /* Staines-upon-Thames */
  c("uk-vue-staines", "Vue Staines", "Staines-upon-Thames", "英国", [], "chain", [
    "Staines",
    "Staines-upon-Thames",
  ]),
  /* Stevenage */
  c("uk-cineworld-stevenage", "Cineworld Stevenage", "Stevenage", "英国", ["IMAX", "4DX"], "chain", []),
  /* Stirling */
  c("uk-macrobert-arts-centre", "Macrobert Arts Centre", "Stirling", "英国", [], "independent", []),
  c("uk-vue-stirling", "Vue Stirling", "Stirling", "英国", [], "chain", ["Stirling"]),
  /* Stockport */
  c("uk-light-stockport", "The Light Stockport", "Stockport", "英国", [], "chain", [
    "Light Cinemas Stockport",
  ]),
  /* Stockton-on-Tees */
  c("uk-showcase-cinema-de-lux-teesside", "Showcase Cinema de Lux Teesside", "Stockton-on-Tees", "英国", [], "chain", [
    "Showcase Teesside",
    "Showcase Stockton-on-Tees",
  ]),
  /* Stoke-on-Trent */
  c("uk-cineworld-stoke-on-trent", "Cineworld Stoke-on-Trent", "Stoke-on-Trent", "英国", [], "chain", []),
  c("uk-odeon-stoke", "Odeon Stoke", "Stoke-on-Trent", "英国", [], "chain", [
    "Stoke",
    "Stoke-on-Trent",
  ]),
  /* Stornoway */
  c("uk-an-lanntair-arts-centre", "An Lanntair Arts Centre", "Stornoway", "英国", [], "independent", []),
  /* Stratford-upon-Avon */
  c("uk-everyman-stratford-upon-avon", "Everyman Stratford-upon-Avon", "Stratford-upon-Avon", "英国", [], "chain", []),
  /* Stroud */
  c("uk-vue-stroud", "Vue Stroud", "Stroud", "英国", [], "chain", ["Stroud"]),
  /* Sunderland */
  c("uk-omniplex-sunderland", "Omniplex Sunderland", "Sunderland", "英国", [], "chain", [
    "Empire Sunderland",
  ]),
  /* Sutton */
  c("uk-omniplex-sutton", "Omniplex Sutton", "Sutton", "英国", [], "chain", ["Empire Sutton"]),
  /* Swadlincote */
  c("uk-odeon-swadlincote", "Odeon Swadlincote", "Swadlincote", "英国", [], "chain", ["Swadlincote"]),
  /* Swansea */
  c("uk-odeon-swansea", "Odeon Swansea", "Swansea", "英国", [], "chain", ["Swansea"]),
  c("uk-vue-swansea", "Vue Swansea", "Swansea", "英国", [], "chain", ["Swansea"]),
  /* Swindon */
  c("uk-cineworld-swindon-shaw-ridge", "Cineworld Swindon Shaw Ridge", "Swindon", "英国", ["4DX"], "chain", []),
  c("uk-vue-swindon", "Vue Swindon", "Swindon", "英国", ["IMAX激光"], "chain", [
    "Swindon",
    "Greenbridge",
  ]),
  /* Tamworth */
  c("uk-odeon-tamworth", "Odeon Luxe Tamworth", "Tamworth", "英国", [], "chain", ["Tamworth"]),
  /* Taunton */
  c("uk-odeon-taunton", "Odeon Taunton", "Taunton", "英国", [], "chain", ["Taunton"]),
  /* Telford */
  c("uk-cineworld-telford", "Cineworld Telford", "Telford", "英国", ["IMAX", "4DX"], "chain", []),
  c("uk-odeon-telford", "Odeon Luxe Telford", "Telford", "英国", [], "chain", ["Telford"]),
  /* Thetford */
  c("uk-light-thetford", "The Light Thetford", "Thetford", "英国", [], "chain", [
    "Light Cinemas Thetford",
  ]),
  /* Thornton-Cleveleys */
  c("uk-vue-cleveleys", "Vue Cleveleys", "Thornton-Cleveleys", "英国", [], "chain", [
    "Cleveleys",
    "Thornton-Cleveleys",
  ]),
  /* Thurso */
  c("uk-merlin-cinema-thurso", "Merlin Cinema Thurso", "Thurso", "英国", [], "chain", []),
  c("uk-merlin-merlin-cinema-thurso", "Merlin Merlin Cinema Thurso", "Thurso", "英国", [], "chain", [
    "Merlin Cinema Thurso",
  ]),
  /* Tiverton */
  c("uk-merlin-tivoli-cinema-tiverton", "Merlin Tivoli Cinema Tiverton", "Tiverton", "英国", [], "chain", [
    "Tivoli Cinema Tiverton",
  ]),
  /* Torquay */
  c("uk-merlin-new-central-cinema-torquay", "Merlin New Central Cinema Torquay", "Torquay", "英国", [], "chain", [
    "New Central Cinema Torquay",
  ]),
  /* Trowbridge */
  c("uk-odeon-trowbridge", "Odeon Trowbridge", "Trowbridge", "英国", [], "chain", ["Trowbridge"]),
  /* Tunbridge Wells */
  c("uk-odeon-tunbridge-wells", "Odeon Tunbridge Wells", "Tunbridge Wells", "英国", [], "chain", [
    "Tunbridge Wells",
  ]),
  /* Uxbridge */
  c("uk-odeon-uxbridge", "Odeon Luxe Uxbridge", "London", "英国", ["IMAX激光"], "chain", [
    "Uxbridge",
  ]),
  /* Wakefield */
  c("uk-cineworld-wakefield", "Cineworld Wakefield", "Wakefield", "英国", [], "chain", []),
  c("uk-reel-wakefield", "Reel Wakefield", "Wakefield", "英国", [], "chain", []),
  /* Wallsend */
  c("uk-odeon-silverlink", "Odeon Silverlink", "Wallsend", "英国", ["IMAX"], "chain", [
    "Silverlink",
    "Wallsend",
    "North Shields",
  ]),
  /* Walsall */
  c("uk-light-walsall", "The Light Walsall", "Walsall", "英国", [], "chain", [
    "Light Cinemas Walsall",
  ]),
  /* Walton-on-Thames */
  c("uk-everyman-walton", "Everyman Walton", "Walton-on-Thames", "英国", [], "chain", [
    "Everyman Walton-on-Thames",
  ]),
  /* Warrington */
  c("uk-cineworld-warrington", "Cineworld Warrington", "Warrington", "英国", [], "chain", []),
  c("uk-odeon-warrington", "Odeon Luxe Warrington", "Warrington", "英国", [], "chain", [
    "Warrington",
  ]),
  /* Watford */
  c("uk-cineworld-watford", "Cineworld Watford", "Watford", "英国", ["IMAX激光", "ScreenX"], "chain", []),
  c("uk-vue-watford", "Vue Watford", "Watford", "英国", [], "chain", ["Watford"]),
  /* Wellington */
  c("uk-merlin-wellesley-cinema-wellington", "Merlin Wellesley Cinema Wellington", "Wellington", "英国", [], "chain", [
    "Wellesley Cinema Wellington",
  ]),
  /* West Bromwich */
  c("uk-odeon-west-bromwich", "Odeon West Bromwich", "West Bromwich", "英国", [], "chain", [
    "West Bromwich",
  ]),
  /* Weston-super-Mare */
  c("uk-cineworld-weston-super-mare", "Cineworld Weston-super-Mare", "Weston-super-Mare", "英国", [], "chain", []),
  c("uk-merlin-plaza-cinema-weston-super-mare", "Merlin Plaza Cinema Weston-super-Mare", "Weston-super-Mare", "英国", [], "chain", [
    "Plaza Cinema Weston-super-Mare",
  ]),
  /* Widnes */
  c("uk-reel-widnes", "Reel Widnes", "Widnes", "英国", [], "chain", []),
  /* Wigan */
  c("uk-omniplex-wigan", "Omniplex Wigan", "Wigan", "英国", [], "chain", ["Empire Wigan"]),
  /* Winchester */
  c("uk-everyman-winchester", "Everyman Winchester", "Winchester", "英国", [], "chain", []),
  /* Wisbech */
  c("uk-light-wisbech", "The Light Wisbech", "Wisbech", "英国", [], "chain", [
    "Light Cinemas Wisbech",
  ]),
  /* Witney */
  c("uk-cineworld-witney", "Cineworld Witney", "Witney", "英国", [], "chain", []),
  /* Wokingham */
  c("uk-everyman-wokingham", "Everyman Wokingham", "Wokingham", "英国", [], "chain", []),
  /* Wolverhampton */
  c("uk-cineworld-wolverhampton", "Cineworld Wolverhampton", "Wolverhampton", "英国", ["4DX", "ScreenX"], "chain", []),
  /* Worcester */
  c("uk-odeon-worcester", "Odeon Worcester", "Worcester", "英国", [], "chain", ["Worcester"]),
  c("uk-vue-worcester", "Vue Worcester", "Worcester", "英国", [], "chain", ["Worcester"]),
  /* Workington */
  c("uk-parkway-workington", "Parkway Workington", "Workington", "英国", [], "chain", []),
  /* Worksop */
  c("uk-savoy-worksop", "Savoy Worksop", "Worksop", "英国", [], "chain", []),
  /* Wrexham */
  c("uk-odeon-wrexham-eagles-meadow", "Odeon Wrexham Eagles Meadow", "Wrexham", "英国", [], "chain", [
    "Wrexham Eagles Meadow",
    "Wrexham",
    "Eagles Meadow",
  ]),
  /* Yeovil */
  c("uk-cineworld-yeovil", "Cineworld Yeovil", "Yeovil", "英国", [], "chain", []),
  /* York */
  c("uk-cineworld-york", "Cineworld York", "York", "英国", ["IMAX激光", "ScreenX"], "chain", []),
  c("uk-everyman-york", "Everyman York", "York", "英国", [], "chain", []),
  c("uk-vue-york", "Vue York", "York", "英国", [], "chain", ["York"]),
  /* ── World famous / arthouse (selection) ── */
  c("grand-rex-paris", "Le Grand Rex", "Paris", "法国", [], "independent", [
    "Grand Rex Paris",
  ]),
  c("mk2-bibliotheque-paris", "MK2 Bibliothèque", "Paris", "法国", [], "chain", [
    "mk2 Bibliotheque",
  ]),
  c("ugc-les-halles-paris", "UGC Ciné Cité Les Halles", "Paris", "法国", [], "chain", [
    "UGC Les Halles",
  ]),
  c("kino-international-berlin", "Kino International", "Berlin", "德国", [], "independent", []),
  c("babylon-berlin", "Babylon", "Berlin", "德国", [], "independent", [
    "Babylon Kino Berlin",
    "Babylon Mitte",
  ]),
  c("delphi-berlin", "Delphi Filmpalast", "Berlin", "德国", [], "independent", []),
  c("pathe-tuschinski-amsterdam", "Pathé Tuschinski", "Amsterdam", "荷兰", [], "chain", [
    "Tuschinski Theatre",
  ]),
  c("sao-jorge-lisbon", "Cinema São Jorge", "Lisbon", "葡萄牙", [], "independent", [
    "Sao Jorge Cinema",
  ]),
  c("renoir-madrid", "Renoir Princesa", "Madrid", "西班牙", [], "chain", [
    "Cines Renoir Princesa",
  ]),
  c("anteo-milan", "Anteo Palazzo del Cinema", "Milan", "意大利", [], "independent", [
    "Anteo Milan",
  ]),
  c("toho-roppongi-tokyo", "Toho Cinemas Roppongi Hills", "Tokyo", "日本", [], "chain", [
    "TOHOシネマズ六本木ヒルズ",
    "Toho Roppongi",
  ]),
  c("shinjuku-piccadilly-tokyo", "Shinjuku Piccadilly", "Tokyo", "日本", [], "chain", [
    "新宿ピカデリー",
  ]),
  c("eurospace-tokyo", "Eurospace", "Tokyo", "日本", [], "independent", [
    "ユーロスペース",
  ]),
  c("yebisu-garden-tokyo", "Yebisu Garden Cinema", "Tokyo", "日本", [], "independent", [
    "恵比寿ガーデンシネマ",
  ]),
  c("megabox-coex-seoul", "Megabox COEX", "Seoul", "韩国", [], "chain", [
    "메가박스 코엑스",
    "Megabox COEX Seoul",
  ]),
  c("film-forum-nyc", "Film Forum", "New York", "美国", [], "independent", []),
  c("metrograph-nyc", "Metrograph", "New York", "美国", [], "independent", []),
  c("new-beverly-la", "New Beverly Cinema", "Los Angeles", "美国", [], "independent", [
    "New Beverly",
  ]),
  c("castro-sf", "Castro Theatre", "San Francisco", "美国", [], "independent", []),
  c("alamo-austin", "Alamo Drafthouse", "Austin", "美国", [], "chain", [
    "Alamo Drafthouse Cinema",
  ]),
  c("cinema-du-parc-montreal", "Cinéma du Parc", "Montreal", "加拿大", [], "independent", []),
  c("hot-docs-toronto", "Hot Docs Ted Rogers Cinema", "Toronto", "加拿大", [], "independent", [
    "Hot Docs Cinema",
  ]),
  c("astor-melbourne", "Astor Theatre", "Melbourne", "澳大利亚", [], "independent", []),
  c("hayden-orpheum-sydney", "Hayden Orpheum", "Sydney", "澳大利亚", [], "independent", [
    "Orpheum Cremorne",
    "Hayden Orpheum Picture Palace",
  ]),
  c("cinema-nova-melbourne", "Cinema Nova", "Melbourne", "澳大利亚", [], "independent", []),
  c("ritz-sydney", "Ritz Cinema", "Sydney", "澳大利亚", [], "independent", [
    "Ritz Cinema Randwick",
  ]),
  c("gv-singapore", "Golden Village", "Singapore", "新加坡", [], "chain", [
    "Golden Village Singapore",
    "GV影院",
  ]),
  c("projector-singapore", "The Projector", "Singapore", "新加坡", [], "independent", [
    "Projector Singapore",
  ]),
  c("toho-hibiya-tokyo", "Toho Cinemas Hibiya", "Tokyo", "日本", [], "chain", [
    "TOHOシネマズ日比谷",
    "Toho Hibiya",
  ]),
  c("cgv-cheongdam-seoul", "CGV Cheongdam Cinecity", "Seoul", "韩国", [], "chain", [
    "CGV청담씨네시티",
    "CGV Cheongdam",
  ]),
  c("lotte-world-tower-seoul", "Lotte Cinema World Tower", "Seoul", "韩国", [], "chain", [
    "롯데시네마 월드타워",
    "Lotte Cinema Lotte World Tower",
  ]),
  c("film-lincoln-center-nyc", "Film at Lincoln Center", "New York", "美国", [], "independent", [
    "Walter Reade Theater",
    "Film Society of Lincoln Center",
  ]),
  c("ifc-center-nyc", "IFC Center", "New York", "美国", [], "independent", []),
  c("music-box-chicago", "Music Box Theatre", "Chicago", "美国", [], "independent", [
    "Music Box Theater Chicago",
  ]),
  c("coolidge-boston", "Coolidge Corner Theatre", "Boston", "美国", [], "independent", [
    "Coolidge Corner Theater",
  ]),
  c("roxie-sf", "Roxie Theater", "San Francisco", "美国", [], "independent", [
    "Roxie Theatre San Francisco",
  ]),
];

/* ── User-added cinemas ──────────────────────────────
   The catalogue is a starting set; cinemas the user
   adds live in localStorage under `cinemaCatalogueUser`
   and join the catalogue for matching + display. */

export const USER_CATALOGUE_KEY = "cinemaCatalogueUser";

function isCatalogueCinema(x: unknown): x is CatalogueCinema {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.name === "string" &&
    typeof o.city === "string" &&
    typeof o.country === "string" &&
    Array.isArray(o.specs) &&
    typeof o.type === "string" &&
    Array.isArray(o.aliases)
  );
}

export function loadUserCatalogue(): CatalogueCinema[] {
  try {
    const raw = localStorage.getItem(USER_CATALOGUE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isCatalogueCinema);
  } catch {
    return [];
  }
}

function saveUserCatalogue(list: CatalogueCinema[]): CatalogueCinema[] {
  try {
    localStorage.setItem(USER_CATALOGUE_KEY, JSON.stringify(list));
  } catch {
    // Persist failing must never block the UI.
  }
  return list;
}

/** Add a user cinema; returns the refreshed list. The
 *  id is `user-…` so entries can tell their source. */
export function addUserCinema(input: {
  name: string;
  city: string;
  country: string;
  specs: string[];
  type: string;
}): CatalogueCinema[] {
  const entry: CatalogueCinema = {
    id: `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: input.name.trim(),
    city: input.city.trim(),
    country: input.country.trim(),
    specs: SPEC_PRESETS.filter((s) => input.specs.includes(s)),
    type: input.type,
    aliases: [],
  };
  return saveUserCatalogue([...loadUserCatalogue(), entry]);
}

export function deleteUserCinema(id: string): CatalogueCinema[] {
  return saveUserCatalogue(loadUserCatalogue().filter((e) => e.id !== id));
}

/** Built-in catalogue + user additions. */
export function allCatalogue(user: CatalogueCinema[] = loadUserCatalogue()): CatalogueCinema[] {
  return [...CATALOGUE, ...user];
}

/* ── Entry building ──────────────────────────────────
   Venue groups from check-ins are matched against the
   catalogue: a match collects that entry (visits
   aggregate across every group that matches it), an
   unmatched named group becomes a discovered entry,
   and needsVenue groups stay 待填写. Upcoming groups
   match the same way and mark their entry 即将前往
   (nearest visit wins when several groups match one
   entry); an unmatched upcoming venue becomes a
   discovered entry too, and an unnamed future visit
   joins the 待填写 cards. Only cinema-routed groups
   build this page's entries — other routes belong
   to the stage / live / sports pages or the hub (checkins.ts
   routing). Effective tags: a stored override wins;
   otherwise catalogue data (country / type) with
   specs unioned with what the visited halls imply;
   discovered entries fall back to inference.
   Overrides saved under an older venue-group key
   still apply via the groupKey fallback. */

function compareDates(a: CheckinDate | undefined, b: CheckinDate | undefined): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

/** The upcoming fields of one entry, from its
 *  nearest upcoming group (undefined when the venue
 *  has no future visit). */
export function upcomingFields(u: UpcomingGroup | undefined): {
  upcoming: boolean;
  upcomingDate?: CheckinDate;
  upcomingStartDate?: CheckinDate;
  upcomingOngoing?: boolean;
  upcomingEventId?: string;
  upcomingTitle?: string;
} {
  if (!u) return { upcoming: false };
  return {
    upcoming: true,
    upcomingDate: u.date,
    upcomingStartDate: u.startDate,
    upcomingOngoing: u.ongoing,
    upcomingEventId: u.eventId,
    upcomingTitle: u.eventTitle,
  };
}

/** The nearer of two upcoming groups (earlier first
 *  upcoming day wins; undefined loses). */
export function nearerUpcoming(
  a: UpcomingGroup | undefined,
  b: UpcomingGroup | undefined
): UpcomingGroup | undefined {
  if (!a) return b;
  if (!b) return a;
  return compareDates(a.date, b.date) <= 0 ? a : b;
}

/** Entry order shared by the four collections:
 *  active entries first (collected, upcoming, or
 *  待填写 — most visits, then most recent visit,
 *  then soonest upcoming), then the untouched
 *  catalogue by name. */
export function sortCollectionEntries(entries: CatalogueEntry[]): CatalogueEntry[] {
  const rank = (e: CatalogueEntry) =>
    e.collected || e.upcoming || e.needsVenue ? 0 : 1;
  entries.sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (b.count !== a.count) return b.count - a.count;
    const byDate = compareDates(b.latestDate, a.latestDate);
    if (byDate !== 0) return byDate;
    const byUpcoming = compareDates(a.upcomingDate, b.upcomingDate);
    if (byUpcoming !== 0) return byUpcoming;
    return a.name.localeCompare(b.name);
  });
  entries.forEach((e, i) => {
    e.tilt = i % 2 === 0 ? -1 : 1;
  });
  return entries;
}

export function buildCatalogueEntries(
  data: CheckinData,
  storedTags: Record<string, CinemaTagOverride>,
  userCatalogue: CatalogueCinema[]
): CatalogueEntry[] {
  const catalogue = [...CATALOGUE, ...userCatalogue];
  const userIds = new Set(userCatalogue.map((e) => e.id));
  const matched = new Map<string, VenueGroup[]>();
  const matchedUpcoming = new Map<string, UpcomingGroup>();
  const matchedUpcomingAll = new Map<string, UpcomingGroup[]>();
  const discovered = new Map<string, VenueGroup>();
  const discoveredUpcoming = new Map<string, UpcomingGroup>();
  const needs = new Map<string, VenueGroup>();
  const needsUpcoming = new Map<string, UpcomingGroup>();
  for (const g of data.venues) {
    if (g.route !== "cinema") continue;
    if (g.needsVenue) {
      needs.set(g.key, g);
      continue;
    }
    const m = matchVenueToCatalogue(g.venue, g.city, catalogue);
    if (m) {
      const arr = matched.get(m.id) ?? [];
      arr.push(g);
      matched.set(m.id, arr);
    } else {
      discovered.set(g.key, g);
    }
  }
  for (const u of data.upcoming) {
    if (u.route !== "cinema") continue;
    if (u.needsVenue) {
      needsUpcoming.set(u.key, u);
      continue;
    }
    const m = matchVenueToCatalogue(u.venue, u.city, catalogue);
    if (m) {
      matchedUpcoming.set(m.id, nearerUpcoming(matchedUpcoming.get(m.id), u)!);
      const arr = matchedUpcomingAll.get(m.id) ?? [];
      arr.push(u);
      matchedUpcomingAll.set(m.id, arr);
    } else {
      discoveredUpcoming.set(u.key, u);
    }
  }

  const entries: CatalogueEntry[] = [];
  for (const cat of catalogue) {
    const groups = matched.get(cat.id) ?? [];
    const collected = groups.length > 0;
    const upcomingGroup = matchedUpcoming.get(cat.id);
    let count = 0;
    let latest: VenueGroup | undefined;
    const halls: string[] = [];
    for (const g of groups) {
      count += g.count;
      for (const h of g.halls) if (!halls.includes(h)) halls.push(h);
      if (!latest || compareDates(g.latestDate, latest.latestDate) > 0) latest = g;
    }
    const tagKey = cinemaKey(cat.name, cat.city);
    const fallbackKey = latest?.key ?? upcomingGroup?.key;
    const override =
      storedTags[tagKey] ?? (fallbackKey ? storedTags[fallbackKey] : undefined);
    const inferredSpecs = inferSpecs(cat.name, halls);
    const baseSpecs = SPEC_PRESETS.filter(
      (s) => cat.specs.includes(s) || inferredSpecs.includes(s)
    );
    const tags = applyTagOverride(
      {
        country: cat.country || inferCountry(cat.city),
        specs: baseSpecs,
        type: cat.type || undefined,
      },
      override
    );
    entries.push({
      id: cat.id,
      source: userIds.has(cat.id) ? "user" : "catalogue",
      collection: "cinema",
      name: cat.name,
      city: cat.city,
      country: tags.country,
      specs: tags.specs,
      type: tags.type,
      aliases: cat.aliases,
      collected,
      ...upcomingFields(upcomingGroup),
      isCinema: true,
      needsVenue: false,
      count,
      visits: mergeVisitsDesc(groups.map((g) => g.visits)),
      upcomingVisits: mergeVisitsAsc((matchedUpcomingAll.get(cat.id) ?? []).map((u) => u.visits)),
      latestDate: latest?.latestDate,
      latestEventId: latest?.latestEventId,
      category: latest?.category ?? upcomingGroup?.category,
      tagKey,
      groupKey: fallbackKey,
      tilt: 0,
    });
  }

  const discoveredKeys = new Set([
    ...discovered.keys(),
    ...discoveredUpcoming.keys(),
  ]);
  for (const key of discoveredKeys) {
    const g = discovered.get(key);
    const u = discoveredUpcoming.get(key);
    const venue = g?.venue ?? u!.venue;
    const city = g?.city ?? u!.city;
    const tags = applyTagOverride(
      inferTags({ venue, city, halls: g?.halls ?? [] }),
      storedTags[key]
    );
    entries.push({
      id: `discovered:${key}`,
      source: "discovered",
      collection: "cinema",
      name: venue,
      city,
      country: tags.country,
      specs: tags.specs,
      type: tags.type,
      aliases: [],
      collected: !!g,
      ...upcomingFields(u),
      isCinema: true,
      needsVenue: false,
      count: g?.count ?? 0,
      visits: g?.visits ?? [],
      upcomingVisits: u?.visits ?? [],
      latestDate: g?.latestDate,
      latestEventId: g?.latestEventId,
      category: g?.category ?? u?.category,
      tagKey: key,
      groupKey: key,
      tilt: 0,
    });
  }

  const needsKeys = new Set([...needs.keys(), ...needsUpcoming.keys()]);
  for (const key of needsKeys) {
    const g = needs.get(key);
    const u = needsUpcoming.get(key);
    const city = g?.city ?? u!.city;
    entries.push({
      id: `needs:${key}`,
      source: "needs",
      collection: "cinema",
      name: g?.label ?? u!.label,
      city,
      country: inferCountry(city),
      specs: [],
      type: undefined,
      aliases: [],
      collected: false,
      ...upcomingFields(u),
      isCinema: true,
      needsVenue: true,
      count: g?.count ?? 0,
      visits: g?.visits ?? [],
      upcomingVisits: u?.visits ?? [],
      latestDate: g?.latestDate,
      latestEventId: g?.latestEventId ?? u?.eventId,
      category: g?.category ?? u?.category,
      tagKey: key,
      groupKey: key,
      tilt: 0,
    });
  }

  return sortCollectionEntries(entries);
}

/* ── Filtering + grouping ──────────────────────────── */

export type CollectFilter = "all" | "collected" | "uncollected";

/** One 状态 value. An entry can hold two at once
 *  (collected AND upcoming). */
export type StatusKey = "collected" | "upcoming" | "uncollected";

export const STATUS_KEYS: StatusKey[] = ["collected", "upcoming", "uncollected"];

/** The states one entry is in: collected and/or
 *  upcoming; a 待填写 entry rides with the visit it
 *  awaits a name for (attended → collected, future →
 *  upcoming); anything else is uncollected. */
export function entryStates(entry: CatalogueEntry): StatusKey[] {
  const states: StatusKey[] = [];
  if (entry.collected || (entry.needsVenue && !entry.upcoming)) states.push("collected");
  if (entry.upcoming) states.push("upcoming");
  if (states.length === 0) states.push("uncollected");
  return states;
}

/** Legacy single-select 状态 filter （全部 / 已收集 /
 *  未收集）, kept for compatibility: 已收集 covers
 *  collected + upcoming + 待填写 visits. */
export function filterEntries(entries: CatalogueEntry[], filter: CollectFilter): CatalogueEntry[] {
  if (filter === "all") return entries;
  if (filter === "collected") {
    return entries.filter((e) => entryStates(e).some((s) => s !== "uncollected"));
  }
  return entries.filter((e) => entryStates(e).includes("uncollected"));
}

/** 按城市： group by canonical city ("" last), groups
 *  with more collected entries first. */
export function groupByCity(entries: CatalogueEntry[]): EntrySection[] {
  const map = new Map<string, CatalogueEntry[]>();
  for (const e of entries) {
    const key = canonicalCity(e.city);
    const arr = map.get(key) ?? [];
    arr.push(e);
    map.set(key, arr);
  }
  const collectedIn = (list: CatalogueEntry[]) => list.filter((e) => e.collected).length;
  return [...map.entries()]
    .map(([city, list]) => ({ id: city, entries: list }))
    .sort((a, b) => {
      if (a.id === "" && b.id !== "") return 1;
      if (b.id === "" && a.id !== "") return -1;
      const ca = collectedIn(a.entries);
      const cb = collectedIn(b.entries);
      if (cb !== ca) return cb - ca;
      if (b.entries.length !== a.entries.length) return b.entries.length - a.entries.length;
      return a.id.localeCompare(b.id);
    });
}

/** 按规格： a cinema appears under each of its
 *  formats; untagged cinemas, non-cinema venues and
 *  待填写 entries close the list in that order. */
export function groupBySpec(entries: CatalogueEntry[]): EntrySection[] {
  const cinemas = entries.filter((e) => !e.needsVenue && e.isCinema);
  const sections: EntrySection[] = [];
  for (const spec of SPEC_PRESETS) {
    const list = cinemas.filter((e) => e.specs.includes(spec));
    if (list.length) sections.push({ id: spec, entries: list });
  }
  const noSpec = cinemas.filter((e) => e.specs.length === 0);
  if (noSpec.length) sections.push({ id: "__noSpec", entries: noSpec });
  const otherVenues = entries.filter((e) => !e.needsVenue && !e.isCinema);
  if (otherVenues.length) sections.push({ id: "__otherVenues", entries: otherVenues });
  const needs = entries.filter((e) => e.needsVenue);
  if (needs.length) sections.push({ id: "__needs", entries: needs });
  return sections;
}

/** 按国家： group by country ("" last), sub-grouped by
 *  cinema type, then venues, then 待填写. */
export function groupByCountry(entries: CatalogueEntry[]): CountryGroup[] {
  const map = new Map<string, CatalogueEntry[]>();
  for (const e of entries) {
    const arr = map.get(e.country) ?? [];
    arr.push(e);
    map.set(e.country, arr);
  }
  const groups: CountryGroup[] = [];
  for (const [country, list] of map) {
    const cinemas = list.filter((e) => !e.needsVenue && e.isCinema);
    const subgroups: EntrySection[] = [];
    for (const t of TYPE_PRESETS) {
      const sub = cinemas.filter((e) => e.type === t);
      if (sub.length) subgroups.push({ id: t, entries: sub });
    }
    const untagged = cinemas.filter((e) => !e.type);
    if (untagged.length) subgroups.push({ id: "__untagged", entries: untagged });
    const venues = list.filter((e) => !e.needsVenue && !e.isCinema);
    if (venues.length) subgroups.push({ id: "__venues", entries: venues });
    const needs = list.filter((e) => e.needsVenue);
    if (needs.length) subgroups.push({ id: "__needs", entries: needs });
    if (subgroups.length === 0) continue;
    groups.push({
      country,
      collectedCinemas: cinemas.filter((e) => e.collected).length,
      totalCinemas: cinemas.length,
      subgroups,
    });
  }
  return groups.sort((a, b) => {
    if (a.country === "" && b.country !== "") return 1;
    if (b.country === "" && a.country !== "") return -1;
    if (b.collectedCinemas !== a.collectedCinemas) return b.collectedCinemas - a.collectedCinemas;
    if (b.totalCinemas !== a.totalCinemas) return b.totalCinemas - a.totalCinemas;
    return a.country.localeCompare(b.country);
  });
}

/** Header numbers: collected over catalogue total,
 *  plus cities / countries / formats collected. */
export function summariseCatalogue(entries: CatalogueEntry[]): CatalogueSummary {
  const cinemas = entries.filter((e) => e.isCinema && !e.needsVenue);
  const collected = cinemas.filter((e) => e.collected);
  return {
    collectedCinemas: collected.length,
    totalCinemas: cinemas.filter((e) => e.source === "catalogue" || e.source === "user").length,
    cities: new Set(collected.map((e) => canonicalCity(e.city)).filter(Boolean)).size,
    countries: new Set(collected.map((e) => e.country).filter(Boolean)).size,
    specs: new Set(collected.flatMap((e) => e.specs)).size,
  };
}

/* ── Faceted filtering + result tree ─────────────────
   The collection pages filter like a streaming site:
   multi-select chip facets （国家 / 省 / 城市 / 类型 /
   规格 / 规模） combined OR within a facet and AND
   across facets (an empty selection means 全部）, a
   multi-select 状态 （已收集 / 即将前往 / 未收集）,
   plus a name/city/alias search. The default view is
   the user's collection plus their upcoming venues:
   状态 starts at 已收集 + 即将前往
   (defaultCompendiumFilters), so a fresh visit — and
   清除筛选 — shows collected and upcoming entries
   (plus 待填写 visits), expanded; every 状态
   selected with nothing else is the catalogue-
   browsing mode. The geographic facets
   disclose progressively in the sidebar: 省 appears
   only once 中国 is selected, 市 only once a province
   or a non-China country is selected, and Chinese
   cities are reachable only through their province
   (geoFacetVisibility + the parent-restricted city
   counts in countByFacet). Within the geographic
   hierarchy the province and city facets restrict
   their own branch (a province selection never
   excludes another selected country's cinemas, a
   city selection only narrows its own province /
   country branch). Facet option counts are computed
   against every OTHER facet (countByFacet), so each
   group stays relevant to the current selection;
   selected values that become unreachable — including
   province / city selections whose parent is no
   longer selected — are pruned from the selection
   (pruneFilterSelections). Results render as a
   collapsible 国家 → 省 → 市 tree (China by
   province, other countries straight to city), and
   while any filter is active every section reads
   expanded (sectionIsOpen). */

export interface CompendiumFilters {
  query: string;
  /** Selected 状态 values (multi-select); [] = all
   *  three. The default view selects 已收集 +
   *  即将前往. */
  statuses: StatusKey[];
  /** Selected country keys (canonical names;
   *  "__noCountry" = entries with no country tagged);
   *  [] = all. */
  countries: string[];
  /** Selected province zh names ("__noProvince" =
   *  Chinese entries whose province is unknown);
   *  [] = all. */
  provinces: string[];
  /** Selected canonical cities ("__noCity" = no city);
   *  [] = all. */
  cities: string[];
  /** Selected type keys ("venue" for non-cinema
   *  venues); [] = all. */
  types: string[];
  /** Selected spec presets; [] = all. */
  specs: string[];
  /** Selected 规模 tiers (stage / live / sports pages);
   *  [] = all. Entries with no sourced capacity are
   *  excluded only while a tier is selected. */
  scales: string[];
}

export type FacetName = "country" | "province" | "city" | "type" | "spec" | "scale";

/** The default 状态 selection: 已收集 + 即将前往. */
export const DEFAULT_STATUSES: StatusKey[] = ["collected", "upcoming"];

/** The unfiltered state: empty query, every 状态，
 *  no facet selections. */
export function emptyCompendiumFilters(): CompendiumFilters {
  return {
    query: "",
    statuses: [],
    countries: [],
    provinces: [],
    cities: [],
    types: [],
    specs: [],
    scales: [],
  };
}

/** The default browsing state: 状态 已收集 + 即将前往
 *  with every other facet and the search cleared, so
 *  the page opens on the user's collection and their
 *  upcoming venues. A fresh visit (no cached state)
 *  and 清除筛选 both land here; a returning user
 *  keeps whatever view they left. */
export function defaultCompendiumFilters(): CompendiumFilters {
  return { ...emptyCompendiumFilters(), statuses: [...DEFAULT_STATUSES] };
}

/** Whether a 状态 selection narrows anything: an
 *  empty selection and the full set both mean 全部. */
export function statusesAreAll(statuses: StatusKey[]): boolean {
  return statuses.length === 0 || STATUS_KEYS.every((s) => statuses.includes(s));
}

function sameStatuses(a: StatusKey[], b: StatusKey[]): boolean {
  return a.length === b.length && a.every((s) => b.includes(s));
}

/** Whether the filters are exactly the default view
 *  （已收集 + 即将前往， nothing else selected).
 *  Drives the 清除筛选 button, the narrow-screen
 *  filter badge and the zero-collection invitation
 *  line. */
export function filtersAreDefault(filters: CompendiumFilters): boolean {
  return (
    sameStatuses(filters.statuses, DEFAULT_STATUSES) &&
    filters.query.trim() === "" &&
    filters.countries.length === 0 &&
    filters.provinces.length === 0 &&
    filters.cities.length === 0 &&
    filters.types.length === 0 &&
    filters.specs.length === 0 &&
    filters.scales.length === 0
  );
}

/** Whether any filter narrows the catalogue (a search,
 *  a narrowed 状态 selection, or any facet
 *  selection). The default view counts as active;
 *  only every-状态 with nothing else selected is
 *  the unfiltered catalogue. */
export function filtersAreActive(filters: CompendiumFilters): boolean {
  return (
    filters.query.trim() !== "" ||
    !statusesAreAll(filters.statuses) ||
    filters.countries.length > 0 ||
    filters.provinces.length > 0 ||
    filters.cities.length > 0 ||
    filters.types.length > 0 ||
    filters.specs.length > 0 ||
    filters.scales.length > 0
  );
}

/** The current selection of one facet. */
export function facetSelection(filters: CompendiumFilters, facet: FacetName): string[] {
  switch (facet) {
    case "country":
      return filters.countries;
    case "province":
      return filters.provinces;
    case "city":
      return filters.cities;
    case "type":
      return filters.types;
    case "spec":
      return filters.specs;
    case "scale":
      return filters.scales;
  }
}

function withFacetSelection(
  filters: CompendiumFilters,
  facet: FacetName,
  values: string[]
): CompendiumFilters {
  switch (facet) {
    case "country":
      return { ...filters, countries: values };
    case "province":
      return { ...filters, provinces: values };
    case "city":
      return { ...filters, cities: values };
    case "type":
      return { ...filters, types: values };
    case "spec":
      return { ...filters, specs: values };
    case "scale":
      return { ...filters, scales: values };
  }
}

/** The province of an entry — only Chinese entries
 *  have one; unknown Chinese cities stay undefined
 *  (grouped under 未标注省份 within China). */
export function entryProvince(entry: CatalogueEntry): ProvinceInfo | undefined {
  if (entry.country !== "中国") return undefined;
  return provinceOf(entry.city);
}

/** Facet value of an entry's province: the zh name,
 *  "__noProvince" for Chinese entries with an unknown
 *  city, null for non-Chinese entries (the province
 *  facet does not apply to them). */
export function entryProvinceKey(entry: CatalogueEntry): string | null {
  if (entry.country !== "中国") return null;
  return entryProvince(entry)?.zh ?? "__noProvince";
}

/** Which geographic facet groups the sidebar shows.
 *  The groups disclose progressively: 国家 is always
 *  shown; 省 appears only once 中国 is selected; 市
 *  appears only once it has a parent context — a
 *  selected province, or a selected non-China country
 *  (other countries have no province level, so their
 *  cities follow the country directly). Chinese
 *  cities are reachable only through their province:
 *  selecting 中国 alone never lists them. */
export interface GeoFacetVisibility {
  province: boolean;
  city: boolean;
}

export function geoFacetVisibility(filters: CompendiumFilters): GeoFacetVisibility {
  return {
    province: filters.countries.includes("中国"),
    city:
      filters.provinces.length > 0 ||
      filters.countries.some((c) => c !== "中国"),
  };
}

/** Facet value of an entry's type: stage / live / sports
 *  entries use their researched type string; cinema
 *  entries use their tag key (non-cinema places read
 *  as "venue" — none remain on the cinema page after
 *  routing, but the key keeps old caches valid); an
 *  entry still awaiting its venue name has no type
 *  yet. */
export function entryTypeKey(entry: CatalogueEntry): string | undefined {
  if (entry.needsVenue) return undefined;
  if (
    entry.collection === "stage" ||
    entry.collection === "live" ||
    entry.collection === "sports" ||
    entry.collection === "exhibition"
  ) {
    return entry.type;
  }
  if (!entry.isCinema) return "venue";
  return entry.type;
}

/** 规模 tiers per collection, in display order.
 *  Live: 万人级 ≥10000 / 千人级 1000–9999 / 百人级
 *  <1000. Stage: 大型 ≥1500 / 中型 500–1499 / 小型
 *  <500. Sports: 5万级 ≥50000 / 万级 10000–49999 /
 *  万人以下 <10000. Exhibition tiers are exhibition
 *  AREA (㎡, carried in the capacity field):
 *  ≥200000 / 100000–199999 / 50000–99999 /
 *  10000–49999 / <10000. Labels live in i18n.ts
 *  (scaleLabel). */
export const LIVE_SCALE_KEYS = ["live-10k", "live-1k", "live-100"];
export const STAGE_SCALE_KEYS = ["stage-large", "stage-medium", "stage-small"];
export const SPORTS_SCALE_KEYS = ["sports-50k", "sports-10k", "sports-small"];
export const EXHIBITION_SCALE_KEYS = ["exh-200k", "exh-100k", "exh-50k", "exh-10k", "exh-small"];

/** Facet value of an entry's 规模 tier, from its
 *  capacity; undefined for cinemas and for entries
 *  with no sourced capacity (excluded only while a
 *  规模 selection is active). */
export function entryScaleKey(entry: CatalogueEntry): string | undefined {
  const cap = entry.capacity;
  if (cap == null) return undefined;
  if (entry.collection === "live") {
    return cap >= 10000 ? "live-10k" : cap >= 1000 ? "live-1k" : "live-100";
  }
  if (entry.collection === "stage") {
    return cap >= 1500 ? "stage-large" : cap >= 500 ? "stage-medium" : "stage-small";
  }
  if (entry.collection === "sports") {
    return cap >= 50000 ? "sports-50k" : cap >= 10000 ? "sports-10k" : "sports-small";
  }
  if (entry.collection === "exhibition") {
    // cap carries the exhibition area in ㎡.
    return cap >= 200000
      ? "exh-200k"
      : cap >= 100000
        ? "exh-100k"
        : cap >= 50000
          ? "exh-50k"
          : cap >= 10000
            ? "exh-10k"
            : "exh-small";
  }
  return undefined;
}

function matchesStatus(entry: CatalogueEntry, statuses: StatusKey[]): boolean {
  if (statusesAreAll(statuses)) return true;
  return entryStates(entry).some((s) => statuses.includes(s));
}

/** 状态 option counts: entries matching every other
 *  filter, counted per state (an entry both
 *  collected and upcoming counts in both). */
export function countByStatus(
  entries: CatalogueEntry[],
  filters: CompendiumFilters
): Map<StatusKey, number> {
  const counts = new Map<StatusKey, number>(
    STATUS_KEYS.map((s) => [s, 0] as [StatusKey, number])
  );
  const maps = buildBelongingMaps(entries);
  const withoutStatus: CompendiumFilters = { ...filters, statuses: [] };
  for (const e of entries) {
    if (!entryMatchesFilters(e, withoutStatus, undefined, maps)) continue;
    for (const s of entryStates(e)) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return counts;
}

function matchesQuery(entry: CatalogueEntry, query: string): boolean {
  const q = normaliseName(query.trim());
  if (!q) return true;
  return (
    normaliseName(entry.name).includes(q) ||
    normaliseName(entry.city).includes(q) ||
    normaliseName(canonicalCity(entry.city)).includes(q) ||
    entry.aliases.some((a) => normaliseName(a).includes(q))
  );
}

type GeoBelongingMaps = ReturnType<typeof buildBelongingMaps>;

/** Whether any selected city sits in an entry's
 *  geographic branch — its province for a Chinese
 *  entry, its country otherwise. The city facet only
 *  narrows branches that have a selected city, so
 *  picking 广州 never hides a selected 英国 branch's
 *  cinemas (and vice versa). */
function cityBranchHasSelection(
  entry: CatalogueEntry,
  filters: CompendiumFilters,
  maps: GeoBelongingMaps
): boolean {
  if (entry.country === "中国") {
    const provinceKey = entryProvinceKey(entry) ?? "__noProvince";
    return filters.cities.some((c) => maps.cityProvinces.get(c)?.has(provinceKey));
  }
  const countryKey = entry.country || "__noCountry";
  return filters.cities.some((c) => maps.cityCountries.get(c)?.has(countryKey));
}

/** Whether an entry's city is offered under the
 *  current geographic parents: a Chinese city only
 *  through its selected province, any other city
 *  through its selected country. This is what keeps
 *  Chinese cities out of the 市 group until a
 *  province is picked. */
function cityParentMatches(entry: CatalogueEntry, filters: CompendiumFilters): boolean {
  if (entry.country === "中国") {
    const key = entryProvinceKey(entry);
    return key !== null && filters.provinces.includes(key);
  }
  return filters.countries.includes(entry.country || "__noCountry");
}

/** Whether an entry passes the filters; `except`
 *  skips one facet (for computing that facet's own
 *  options). Within a facet the selected values
 *  combine with OR, across facets with AND; an empty
 *  selection passes everything. Status and the
 *  search always apply. The geographic facets are
 *  hierarchical: the province selection restricts
 *  Chinese entries only (other countries have no
 *  provinces), and the city selection narrows only
 *  the branches that have a selected city — so
 *  中国+英国+广东省 keeps both branches live. The
 *  branch test needs the entries' belonging maps;
 *  callers with the entry list pass them, a bare
 *  single-entry call falls back to a flat city test. */
export function entryMatchesFilters(
  entry: CatalogueEntry,
  filters: CompendiumFilters,
  except?: FacetName,
  maps?: GeoBelongingMaps
): boolean {
  if (!matchesStatus(entry, filters.statuses)) return false;
  if (!matchesQuery(entry, filters.query)) return false;
  if (except !== "country" && filters.countries.length > 0) {
    if (!filters.countries.includes(entry.country || "__noCountry")) return false;
  }
  if (except !== "province" && filters.provinces.length > 0 && entry.country === "中国") {
    const key = entryProvinceKey(entry) ?? "__noProvince";
    if (!filters.provinces.includes(key)) return false;
  }
  if (except !== "city" && filters.cities.length > 0) {
    const cityKey = canonicalCity(entry.city) || "__noCity";
    if (!filters.cities.includes(cityKey)) {
      if (!maps || cityBranchHasSelection(entry, filters, maps)) return false;
    }
  }
  if (except !== "type" && filters.types.length > 0) {
    const key = entryTypeKey(entry);
    if (!key || !filters.types.includes(key)) return false;
  }
  if (except !== "spec" && filters.specs.length > 0) {
    if (!entry.specs.some((s) => filters.specs.includes(s))) return false;
  }
  if (except !== "scale" && filters.scales.length > 0) {
    const key = entryScaleKey(entry);
    if (!key || !filters.scales.includes(key)) return false;
  }
  return true;
}

export function applyFilters(
  entries: CatalogueEntry[],
  filters: CompendiumFilters
): CatalogueEntry[] {
  const maps = buildBelongingMaps(entries);
  return entries.filter((e) => entryMatchesFilters(e, filters, undefined, maps));
}

/** Option counts for one facet, computed against
 *  every other facet (plus status + search), so the
 *  row offers exactly the values still reachable.
 *  The geographic facets are gated: province options
 *  exist only while 中国 is selected, and city
 *  options only for cities under a selected parent
 *  (a selected province, or a selected non-China
 *  country) — so pruning drops province / city
 *  selections whose parent is gone. */
export function countByFacet(
  entries: CatalogueEntry[],
  filters: CompendiumFilters,
  facet: FacetName
): Map<string, number> {
  const counts = new Map<string, number>();
  if (facet === "province" && !filters.countries.includes("中国")) return counts;
  const maps = buildBelongingMaps(entries);
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const e of entries) {
    if (!entryMatchesFilters(e, filters, facet, maps)) continue;
    switch (facet) {
      case "country":
        bump(e.country || "__noCountry");
        break;
      case "province": {
        const key = entryProvinceKey(e);
        if (key !== null) bump(key);
        break;
      }
      case "city":
        if (cityParentMatches(e, filters)) bump(canonicalCity(e.city) || "__noCity");
        break;
      case "type": {
        const key = entryTypeKey(e);
        if (key) bump(key);
        break;
      }
      case "spec":
        for (const s of e.specs) bump(s);
        break;
      case "scale": {
        const key = entryScaleKey(e);
        if (key) bump(key);
        break;
      }
    }
  }
  return counts;
}

/** Every facet value present among the entries,
 *  ignoring the filters — the existence check cache
 *  restore runs before cross-facet pruning (the
 *  gated counts above would wrongly report province
 *  values as absent before 中国 is selected). */
function presentFacetValues(entries: CatalogueEntry[], facet: FacetName): Set<string> {
  const present = new Set<string>();
  for (const e of entries) {
    switch (facet) {
      case "country":
        present.add(e.country || "__noCountry");
        break;
      case "province": {
        const key = entryProvinceKey(e);
        if (key !== null) present.add(key);
        break;
      }
      case "city":
        present.add(canonicalCity(e.city) || "__noCity");
        break;
      case "type": {
        const key = entryTypeKey(e);
        if (key) present.add(key);
        break;
      }
      case "spec":
        for (const s of e.specs) present.add(s);
        break;
      case "scale": {
        const key = entryScaleKey(e);
        if (key) present.add(key);
        break;
      }
    }
  }
  return present;
}

/* Pruning runs leaf-first through the geographic
 * hierarchy (city → province → country) so a dead
 * city selection (say, a city with nothing collected
 * after switching 状态 to 已收集） prunes away on its
 * own instead of making its province and country
 * look unreachable and taking them down with it. */
const FACET_PRUNE_ORDER: FacetName[] = ["city", "province", "country", "type", "spec", "scale"];

/** Drop selected facet values that no entry can still
 *  reach: a value survives only while some entry with
 *  that value matches the status, the search and
 *  every other facet — and, for the geographic
 *  facets, while its parent stays selected (the
 *  gated counts in countByFacet make orphaned
 *  province / city selections unreachable, so they
 *  prune away). `keepFacet` is the facet the
 *  user just changed — its selection is authoritative
 *  and never pruned in this call (the values it
 *  offers were all reachable when tapped, and pruning
 *  the others cannot kill them: any entry witnessing
 *  a kept value also witnesses its own values in the
 *  other facets). Passes repeat until stable; values
 *  only ever leave, so it terminates. Returns the
 *  original object when nothing was pruned. */
export function pruneFilterSelections(
  entries: CatalogueEntry[],
  filters: CompendiumFilters,
  keepFacet?: FacetName
): CompendiumFilters {
  let current = filters;
  let prunedAny = false;
  for (let pass = 0; pass < 10; pass++) {
    let changed = false;
    for (const facet of FACET_PRUNE_ORDER) {
      if (facet === keepFacet) continue;
      const selected = facetSelection(current, facet);
      if (selected.length === 0) continue;
      const reachable = countByFacet(entries, current, facet);
      const kept = selected.filter((v) => reachable.has(v));
      if (kept.length !== selected.length) {
        current = withFacetSelection(current, facet, kept);
        changed = true;
        prunedAny = true;
      }
    }
    if (!changed) break;
  }
  return prunedAny ? current : filters;
}

/** Belonging maps derived from the entries, for
 *  cascade deselection: which countries a city /
 *  province selection sits under, and which provinces
 *  a city sits under. A city can sit under several
 *  (a no-city entry group spans countries), so values
 *  are sets. */
function buildBelongingMaps(entries: CatalogueEntry[]): {
  cityCountries: Map<string, Set<string>>;
  cityProvinces: Map<string, Set<string>>;
  provinceCountries: Map<string, Set<string>>;
} {
  const cityCountries = new Map<string, Set<string>>();
  const cityProvinces = new Map<string, Set<string>>();
  const provinceCountries = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, value: string) => {
    const set = map.get(key) ?? new Set<string>();
    set.add(value);
    map.set(key, set);
  };
  for (const e of entries) {
    const cityKey = canonicalCity(e.city) || "__noCity";
    const countryKey = e.country || "__noCountry";
    add(cityCountries, cityKey, countryKey);
    const provinceKey = entryProvinceKey(e);
    if (provinceKey !== null) {
      add(cityProvinces, cityKey, provinceKey);
      add(provinceCountries, provinceKey, countryKey);
    }
  }
  return { cityCountries, cityProvinces, provinceCountries };
}

/** Cascade deselection: a child selection (province /
 *  city) is dropped when the parent it sits under is
 *  deselected and no still-selected parent covers it.
 *  Selecting a child never auto-selects its parent —
 *  only deselection cascades down. */
function cascadeCountryDeselect(
  entries: CatalogueEntry[],
  filters: CompendiumFilters,
  country: string
): CompendiumFilters {
  const maps = buildBelongingMaps(entries);
  const remaining = new Set(filters.countries);
  const orphaned = (parents: Set<string> | undefined): boolean =>
    !!parents && parents.has(country) && ![...parents].some((p) => remaining.has(p));
  return {
    ...filters,
    provinces: filters.provinces.filter((p) => !orphaned(maps.provinceCountries.get(p))),
    cities: filters.cities.filter((c) => !orphaned(maps.cityCountries.get(c))),
  };
}

function cascadeProvinceDeselect(
  entries: CatalogueEntry[],
  filters: CompendiumFilters,
  province: string
): CompendiumFilters {
  const maps = buildBelongingMaps(entries);
  const remaining = new Set(filters.provinces);
  return {
    ...filters,
    cities: filters.cities.filter((c) => {
      const parents = maps.cityProvinces.get(c);
      return !(parents && parents.has(province) && ![...parents].some((p) => remaining.has(p)));
    }),
  };
}

/** Toggle one value in a facet's multi-selection,
 *  then prune the other facets' selections against
 *  the new state (the toggled facet stays
 *  authoritative). Deselecting cascades down first:
 *  a deselected country takes its provinces and
 *  cities with it, a deselected province takes its
 *  cities (multi-parent children survive while
 *  another selected parent still covers them). */
export function toggleFacetValue(
  entries: CatalogueEntry[],
  filters: CompendiumFilters,
  facet: FacetName,
  value: string
): CompendiumFilters {
  const selected = facetSelection(filters, facet);
  const deselecting = selected.includes(value);
  const next = deselecting
    ? selected.filter((v) => v !== value)
    : [...selected, value];
  let updated = withFacetSelection(filters, facet, next);
  if (deselecting && facet === "country") {
    updated = cascadeCountryDeselect(entries, updated, value);
  } else if (deselecting && facet === "province") {
    updated = cascadeProvinceDeselect(entries, updated, value);
  }
  return pruneFilterSelections(entries, updated, facet);
}

/** Result-section expansion state. While any filter
 *  is active every section reads open unless the user
 *  closed it (closedKeys); with no filter active only
 *  the sections the user opened (openKeys) show, so
 *  the page opens short. The page resets both sets
 *  whenever the filters change, so a manual toggle
 *  holds until the next filter change. */
export function sectionIsOpen(
  key: string,
  filterActive: boolean,
  openKeys: ReadonlySet<string>,
  closedKeys: ReadonlySet<string>
): boolean {
  return filterActive ? !closedKeys.has(key) : openKeys.has(key);
}

/** Toggle one section's expansion, writing into the
 *  set that currently governs it. */
export function toggleSectionKey(
  key: string,
  filterActive: boolean,
  openKeys: ReadonlySet<string>,
  closedKeys: ReadonlySet<string>
): { openKeys: Set<string>; closedKeys: Set<string> } {
  const open = new Set(openKeys);
  const closed = new Set(closedKeys);
  if (filterActive) {
    if (closed.has(key)) closed.delete(key);
    else closed.add(key);
  } else {
    if (open.has(key)) open.delete(key);
    else open.add(key);
  }
  return { openKeys: open, closedKeys: closed };
}

export interface ResultCitySection {
  /** Canonical city; "" = 未填城市. */
  city: string;
  entries: CatalogueEntry[];
}

export interface ResultProvinceSection {
  /** Province zh name, or "__noProvince". */
  provinceKey: string;
  province?: ProvinceInfo;
  cities: ResultCitySection[];
  entries: CatalogueEntry[];
}

export interface ResultCountrySection {
  /** Canonical country; "" = 未标注国家. */
  country: string;
  /** China only: province sections (null elsewhere). */
  provinces: ResultProvinceSection[] | null;
  /** Non-China: city sections directly (null for China). */
  cities: ResultCitySection[] | null;
  entries: CatalogueEntry[];
}

function sectionSortKey(list: CatalogueEntry[]): [number, number] {
  return [
    list.filter((e) => e.collected || e.upcoming || e.needsVenue).length,
    list.length,
  ];
}

function byCollectedThenTotal(
  a: { entries: CatalogueEntry[] },
  b: { entries: CatalogueEntry[] }
): number {
  const [ca, ta] = sectionSortKey(a.entries);
  const [cb, tb] = sectionSortKey(b.entries);
  if (cb !== ca) return cb - ca;
  return tb - ta;
}

function groupIntoCities(entries: CatalogueEntry[]): ResultCitySection[] {
  const map = new Map<string, CatalogueEntry[]>();
  for (const e of entries) {
    const key = canonicalCity(e.city);
    const arr = map.get(key) ?? [];
    arr.push(e);
    map.set(key, arr);
  }
  return [...map.entries()]
    .map(([city, list]) => ({ city, entries: list }))
    .sort((a, b) => {
      if (a.city === "" && b.city !== "") return 1;
      if (b.city === "" && a.city !== "") return -1;
      const byCount = byCollectedThenTotal(a, b);
      return byCount !== 0 ? byCount : a.city.localeCompare(b.city);
    });
}

/** The collapsible result tree: 国家 → （中国： 省 → 市；
 *  others: 市）. China and the UK lead the country
 *  order; untagged countries close it. Sections with
 *  more collected entries come first. */
export function buildResultTree(entries: CatalogueEntry[]): ResultCountrySection[] {
  const byCountry = new Map<string, CatalogueEntry[]>();
  for (const e of entries) {
    const arr = byCountry.get(e.country) ?? [];
    arr.push(e);
    byCountry.set(e.country, arr);
  }
  const sections: ResultCountrySection[] = [];
  for (const [country, list] of byCountry) {
    if (country === "中国") {
      const byProvince = new Map<string, CatalogueEntry[]>();
      for (const e of list) {
        const key = entryProvinceKey(e) ?? "__noProvince";
        const arr = byProvince.get(key) ?? [];
        arr.push(e);
        byProvince.set(key, arr);
      }
      const provinces = [...byProvince.entries()]
        .map(([provinceKey, provinceEntries]) => ({
          provinceKey,
          province:
            provinceKey === "__noProvince"
              ? undefined
              : PROVINCE_CITIES.find(([p]) => p.zh === provinceKey)?.[0],
          cities: groupIntoCities(provinceEntries),
          entries: provinceEntries,
        }))
        .sort((a, b) => {
          if (a.provinceKey === "__noProvince" && b.provinceKey !== "__noProvince") return 1;
          if (b.provinceKey === "__noProvince" && a.provinceKey !== "__noProvince") return -1;
          const byCount = byCollectedThenTotal(a, b);
          return byCount !== 0 ? byCount : a.provinceKey.localeCompare(b.provinceKey);
        });
      sections.push({ country, provinces, cities: null, entries: list });
    } else {
      sections.push({ country, provinces: null, cities: groupIntoCities(list), entries: list });
    }
  }
  const countryRank = (country: string): number =>
    country === "中国" ? 0 : country === "英国" ? 1 : country === "" ? 3 : 2;
  return sections.sort((a, b) => {
    const ra = countryRank(a.country);
    const rb = countryRank(b.country);
    if (ra !== rb) return ra - rb;
    const byCount = byCollectedThenTotal(a, b);
    return byCount !== 0 ? byCount : a.country.localeCompare(b.country);
  });
}

/* ── Result-section keys ─────────────────────────────
   Stable keys for the collapsible 国家 → 省 → 市
   sections. The page uses them for its expansion
   state, and the persisted UI state stores manual
   expand/collapse overrides under the same keys. */

export function countrySectionKey(country: string): string {
  return `c:${country || "__noCountry"}`;
}

export function provinceSectionKey(country: string, provinceKey: string): string {
  return `p:${country}|${provinceKey}`;
}

export function citySectionKey(country: string, provinceKey: string, city: string): string {
  return `city:${country}|${provinceKey}|${city}`;
}

/** Every section key in a result tree, in render
 *  order. */
export function resultTreeKeys(tree: ResultCountrySection[]): string[] {
  const keys: string[] = [];
  for (const cs of tree) {
    keys.push(countrySectionKey(cs.country));
    if (cs.provinces) {
      for (const ps of cs.provinces) {
        keys.push(provinceSectionKey(cs.country, ps.provinceKey));
        for (const citySec of ps.cities) {
          keys.push(citySectionKey(cs.country, ps.provinceKey, citySec.city));
        }
      }
    } else if (cs.cities) {
      for (const citySec of cs.cities) {
        keys.push(citySectionKey(cs.country, "-", citySec.city));
      }
    }
  }
  return keys;
}

/* ── Persisted compendium UI state ───────────────────
   The page caches its browsing state (filters, search,
   manual section overrides, the narrow-screen sidebar
   toggle and both scroll positions) in sessionStorage
   under `collectionUiState`, so jumping to an event
   and coming back restores the view exactly. Closing
   the tab resets it. Parsing is tolerant: a missing
   or corrupt value falls back to defaults field by
   field, and restoring prunes filter values (and
   section keys) that no longer exist. */

export interface CollectionUiState {
  filters: CompendiumFilters;
  /** Manual section overrides (section keys). */
  openKeys: string[];
  closedKeys: string[];
  /** Narrow-screen filter sidebar open/closed. */
  filtersOpen: boolean;
  /** Window scroll position. */
  scrollY: number;
  /** Filter sidebar's own scroll position. */
  sidebarScrollTop: number;
}

export function emptyCollectionUiState(): CollectionUiState {
  return {
    filters: defaultCompendiumFilters(),
    openKeys: [],
    closedKeys: [],
    filtersOpen: false,
    scrollY: 0,
    sidebarScrollTop: 0,
  };
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is string => typeof v === "string"))];
}

function asScrollOffset(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Parse a persisted UI state, tolerating any shape:
 *  unknown or mistyped fields fall back to defaults,
 *  so a corrupt cache can never break the page. */
export function parseCollectionUiState(raw: string | null | undefined): CollectionUiState {
  const empty = emptyCollectionUiState();
  if (!raw) return empty;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (!data || typeof data !== "object") return empty;
  const record = data as Record<string, unknown>;
  const rawFilters =
    record.filters && typeof record.filters === "object"
      ? (record.filters as Record<string, unknown>)
      : {};
  // 状态 is multi-select now; caches written by the
  // single-select version map across （全部 → every
  // state, 未收集 → uncollected only, 已收集 → the
  // new default 已收集 + 即将前往）.
  const statuses: StatusKey[] = Array.isArray(rawFilters.statuses)
    ? STATUS_KEYS.filter((s) =>
        (rawFilters.statuses as unknown[]).includes(s)
      )
    : rawFilters.status === "all"
      ? [...STATUS_KEYS]
      : rawFilters.status === "uncollected"
        ? ["uncollected"]
        : [...DEFAULT_STATUSES];
  return {
    filters: {
      query: typeof rawFilters.query === "string" ? rawFilters.query : "",
      statuses,
      countries: asStringArray(rawFilters.countries),
      provinces: asStringArray(rawFilters.provinces),
      cities: asStringArray(rawFilters.cities),
      types: asStringArray(rawFilters.types),
      specs: asStringArray(rawFilters.specs),
      scales: asStringArray(rawFilters.scales),
    },
    openKeys: asStringArray(record.openKeys),
    closedKeys: asStringArray(record.closedKeys),
    filtersOpen: record.filtersOpen === true,
    scrollY: asScrollOffset(record.scrollY),
    sidebarScrollTop: asScrollOffset(record.sidebarScrollTop),
  };
}

export function serialiseCollectionUiState(state: CollectionUiState): string {
  return JSON.stringify(state);
}

/** Restore a persisted UI state against the current
 *  entries: facet values that no longer exist at all
 *  (a removed province, a renamed spec) are dropped
 *  first, then the usual cross-facet pruning runs, so
 *  one dead value cannot take still-valid selections
 *  down with it — geographic selections whose parent
 *  is no longer selected prune away with it, so the
 *  restored sidebar gates its 省 / 市 groups exactly
 *  as the restored selections dictate. The persisted
 *  状态 is kept as left (a user who left on 全部
 *  returns to 全部）; only a missing or corrupt cache
 *  falls back to the 已收集 default. Section
 *  overrides naming sections that no longer exist
 *  are dropped too. */
export function restoreCollectionUiState(
  entries: CatalogueEntry[],
  raw: string | null | undefined
): CollectionUiState {
  const parsed = parseCollectionUiState(raw);
  const existingOnly = (facet: FacetName, values: string[]): string[] => {
    const present = presentFacetValues(entries, facet);
    return values.filter((v) => present.has(v));
  };
  const filters = pruneFilterSelections(entries, {
    ...parsed.filters,
    countries: existingOnly("country", parsed.filters.countries),
    provinces: existingOnly("province", parsed.filters.provinces),
    cities: existingOnly("city", parsed.filters.cities),
    types: existingOnly("type", parsed.filters.types),
    specs: existingOnly("spec", parsed.filters.specs),
    scales: existingOnly("scale", parsed.filters.scales),
  });
  const validKeys = new Set(resultTreeKeys(buildResultTree(applyFilters(entries, filters))));
  return {
    ...parsed,
    filters,
    openKeys: parsed.openKeys.filter((k) => validKeys.has(k)),
    closedKeys: parsed.closedKeys.filter((k) => validKeys.has(k)),
  };
}
