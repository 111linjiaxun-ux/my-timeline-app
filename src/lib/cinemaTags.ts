/**
 * cinemaTags.ts — per-cinema tags for the 活动场馆收集册
 * (Venue Collection) compendium: which country a cinema
 * is in, which formats （规格） it has (70mm IMAX, Dolby
 * Cinema, …) and what type it is （独立 / 连锁 / 资料馆 /
 * GT / 其他）. Tags drive the compendium's 按规格 and
 * 按国家 groupings.
 *
 * Tags are INFERRED from what the calendar already knows
 * (the city, the cinema name, the halls visited) and can
 * be overridden per cinema in the compendium's tag
 * editor. Overrides persist in localStorage under
 * `cinemaTags`, keyed by the same normalised
 * "venue|city" key the check-in grouping uses. A stored
 * field always wins over inference — including a stored
 * empty specs array or empty country/type, which means
 * the user deliberately cleared it.
 *
 * Specs are stored as their preset strings ("70mm IMAX",
 * "IMAX激光", …); types as canonical keys ("independent",
 * "chain", "archive", "gt", "other"); countries as the
 * Chinese canonical name ("中国", "英国", …) or free
 * text the user typed. Display labels live in i18n.ts.
 * Pure inference helpers are exported for testing.
 */

export interface CinemaTagOverride {
  country?: string;
  specs?: string[];
  /** Canonical type key; "" means deliberately cleared. */
  type?: string;
}

export interface CinemaTags {
  country: string;
  specs: string[];
  /** Canonical type key, undefined when untagged. */
  type?: string;
}

export interface CinemaTagContext {
  venue: string;
  city: string;
  halls: string[];
}

export const CINEMA_TAGS_KEY = "cinemaTags";

/** Format presets, in display order. 巨幕 (giant
 *  screen) is covered by 中国巨幕 (CGS), LUXE and
 *  激光巨幕； the retired bare "巨幕" preset maps to
 *  激光巨幕 for stored overrides (applyTagOverride). */
export const SPEC_PRESETS = [
  "70mm IMAX",
  "IMAX GT",
  "IMAX激光",
  "IMAX氙灯",
  "IMAX",
  "CINITY",
  "Dolby Cinema",
  "中国巨幕",
  "LUXE",
  "激光巨幕",
  "4DX",
  "ScreenX",
  "LED",
  "70mm",
  "标准",
];

/** Type presets as canonical keys (labels in i18n.ts). */
export const TYPE_PRESETS = ["independent", "chain", "archive", "gt", "other"];

/** Quick-pick countries for the tag editor. */
export const COUNTRY_PRESETS = [
  "中国",
  "英国",
  "日本",
  "韩国",
  "法国",
  "德国",
  "荷兰",
  "西班牙",
  "意大利",
  "葡萄牙",
  "美国",
  "加拿大",
  "澳大利亚",
  "泰国",
  "新加坡",
  "奥地利",
  "瑞士",
  "瑞典",
  "丹麦",
  "挪威",
  "芬兰",
  "冰岛",
  "爱尔兰",
  "比利时",
  "捷克",
  "匈牙利",
  "波兰",
  "俄罗斯",
  "新西兰",
  "马来西亚",
  "印度尼西亚",
  "菲律宾",
  "印度",
  "阿联酋",
  "沙特阿拉伯",
  "南非",
  "墨西哥",
  "巴西",
  "阿根廷",
  "摩纳哥",
  "巴林",
  "阿塞拜疆",
  "卡塔尔",
];

/** City → country inference table (Chinese canonical
 *  country names). Matched by substring so 上海市 hits
 *  上海； the longest matching city name wins so
 *  New York （美国） beats York （英国）. */
const COUNTRY_CITIES: [string, string[]][] = [
  [
    "中国",
    [
      "上海", "北京", "广州", "深圳", "成都", "杭州", "南京", "武汉", "西安", "重庆",
      "天津", "苏州", "长沙", "青岛", "厦门", "昆明", "大连", "沈阳", "哈尔滨", "长春",
      "济南", "郑州", "合肥", "福州", "南昌", "石家庄", "太原", "乌鲁木齐", "兰州", "贵阳",
      "南宁", "海口", "珠海", "无锡", "宁波", "东莞", "佛山", "香港", "台北", "高雄", "澳门",
      "呼和浩特", "银川", "西宁", "拉萨", "三亚", "昆山", "中山", "嘉兴", "建德", "江油",
      "宜宾", "徐州", "秦皇岛", "廊坊", "九江", "永州", "益阳", "泉州", "陵水", "唐山",
      "汕头", "新北", "台中", "台南", "桃园", "新竹", "嘉义", "花莲",
      "常州", "南通", "连云港", "淮安", "盐城", "扬州", "镇江", "泰州", "宿迁",
      "温州", "绍兴", "湖州", "金华", "台州", "惠州", "江门", "湛江", "茂名",
      "梅州", "清远", "肇庆", "揭阳", "河源", "绵阳", "乐山", "内江", "眉山",
      "自贡", "潍坊", "临沂", "泰安", "日照", "济宁", "德州", "洛阳", "新乡",
      "保定", "张家口", "芜湖", "蚌埠", "滁州", "阜阳", "淮北", "淮南", "黄山",
      "六安", "马鞍山", "铜陵", "宣城", "亳州", "漳州", "莆田", "宁德", "福清",
      "晋江", "襄阳", "宝鸡", "渭南", "榆林", "大理", "曲靖", "遵义", "都匀",
      "柳州", "桂林", "北海", "梧州", "防城港", "贵港", "包头", "吉林", "通化",
      "大庆", "齐齐哈尔", "佳木斯", "丹东", "抚顺", "运城", "义乌", "江阴",
      "宜兴", "常熟", "张家港", "太仓", "吴江", "溧阳", "金坛", "海门", "启东",
      "如皋", "东台", "丹阳", "句容", "扬中", "兴化", "泰兴", "靖江", "沭阳",
      "泗阳", "泗洪", "涟水", "盱眙", "金湖", "邳州", "新沂", "睢宁", "沛县",
      "丰县", "赣榆", "灌云", "灌南", "东海", "大丰", "射阳", "滨海", "阜宁",
      "建湖", "响水", "高邮", "宝应", "仪征", "江都", "姜堰", "洪泽", "横店",
      // Stage / live catalogue cities (county-level
      // included), so discovered venues there still
      // infer 中国.
      "三门", "乐清", "余姚", "慈溪", "诸暨", "涪陵", "潜江", "敦煌",
      "肥东", "孝感", "淄博", "滨州", "鄂尔多斯", "衡水", "邯郸", "黄冈",
      "衢州", "丽水", "台州", "金华", "绍兴", "吉安", "上饶", "宜春",
      "赣州", "遵义", "宝鸡", "江门", "株洲", "柳州", "桂林", "衡阳",
      // Sports catalogue cities.
      "盘锦", "葫芦岛", "黄石", "神农架", "雄安", "崇礼", "邵阳", "娄底",
      "郴州", "枣庄", "聊城", "延吉", "白山", "乌海", "乌兰察布",
      "呼伦贝尔", "满洲里", "锡林浩特", "三门峡", "信阳", "漯河",
      "濮阳", "驻马店", "绥化", "百色", "崇左", "攀枝花", "雅安",
      "奎屯", "阿勒泰", "嘉峪关", "白银", "临夏", "鹰潭", "玉环",
      "安吉", "阳泉", "屏东", "斗六", "斗南",
    ],
  ],
  [
    "英国",
    [
      "London", "伦敦", "Manchester", "曼彻斯特", "Edinburgh", "爱丁堡", "Glasgow", "格拉斯哥",
      "Bristol", "布里斯托", "Oxford", "牛津", "Cambridge", "剑桥", "Leeds", "利兹",
      "Birmingham", "伯明翰", "Liverpool", "利物浦", "Cardiff", "加的夫", "Sheffield", "谢菲尔德",
      "Newcastle", "纽卡斯尔", "York", "约克", "Bath", "巴斯", "Brighton", "布莱顿",
      "Gateshead", "盖茨黑德", "Leicester", "莱斯特", "Canterbury", "坎特伯雷", "Norwich", "诺里奇",
      "Exeter", "埃克塞特",
    ],
  ],
  ["日本", ["Tokyo", "东京", "Osaka", "大阪", "Kyoto", "京都", "Chiba", "千叶", "Nagoya", "名古屋", "Saitama", "埼玉", "Sapporo", "札幌", "Yokohama", "横滨", "Fukuoka", "福冈"]],
  ["韩国", ["Seoul", "首尔", "Busan", "釜山"]],
  ["法国", ["Paris", "巴黎"]],
  ["德国", ["Berlin", "柏林", "Munich", "慕尼黑", "Hamburg", "汉堡", "Cologne", "科隆"]],
  ["荷兰", ["Amsterdam", "阿姆斯特丹"]],
  ["葡萄牙", ["Lisbon", "里斯本"]],
  ["西班牙", ["Madrid", "马德里", "Barcelona", "巴塞罗那"]],
  ["意大利", ["Bologna", "博洛尼亚", "Milan", "米兰", "Rome", "罗马"]],
  [
    "美国",
    [
      "New York", "纽约", "Los Angeles", "洛杉矶", "San Francisco", "旧金山",
      "Chicago", "芝加哥", "Seattle", "西雅图", "Austin", "奥斯汀",
      "Indianapolis", "印第安纳波利斯", "Boston", "波士顿",
      "Las Vegas", "拉斯维加斯",
    ],
  ],
  ["加拿大", ["Toronto", "多伦多", "Vancouver", "温哥华", "Montreal", "蒙特利尔", "Victoria", "维多利亚"]],
  ["澳大利亚", ["Sydney", "悉尼", "Melbourne", "墨尔本", "Brisbane", "布里斯班", "Perth", "珀斯"]],
  ["泰国", ["Bangkok", "曼谷"]],
  ["新加坡", ["Singapore", "新加坡"]],
  // Stage / live catalogue world cities.
  ["丹麦", ["Copenhagen", "哥本哈根"]],
  ["俄罗斯", ["Moscow", "莫斯科", "Saint Petersburg", "圣彼得堡"]],
  ["冰岛", ["Reykjavik", "雷克雅未克"]],
  ["匈牙利", ["Budapest", "布达佩斯"]],
  ["南非", ["Cape Town", "开普敦", "Johannesburg", "约翰内斯堡"]],
  ["印度", ["Mumbai", "孟买", "New Delhi", "新德里"]],
  ["印度尼西亚", ["Jakarta", "雅加达"]],
  ["墨西哥", ["Mexico City", "墨西哥城"]],
  ["奥地利", ["Vienna", "维也纳"]],
  ["巴西", ["São Paulo", "Sao Paulo", "圣保罗"]],
  ["挪威", ["Oslo", "奥斯陆"]],
  ["捷克", ["Prague", "布拉格"]],
  ["新西兰", ["Auckland", "奥克兰"]],
  ["比利时", ["Brussels", "布鲁塞尔"]],
  ["沙特阿拉伯", ["Riyadh", "利雅得"]],
  ["波兰", ["Warsaw", "华沙"]],
  ["爱尔兰", ["Dublin", "都柏林"]],
  ["瑞典", ["Stockholm", "斯德哥尔摩"]],
  ["瑞士", ["Zurich", "苏黎世"]],
  ["芬兰", ["Helsinki", "赫尔辛基"]],
  ["菲律宾", ["Manila", "马尼拉"]],
  ["阿根廷", ["Buenos Aires", "布宜诺斯艾利斯"]],
  ["阿联酋", ["Dubai", "迪拜"]],
  ["马来西亚", ["Kuala Lumpur", "吉隆坡"]],
  // Sports catalogue world cities.
  ["英国", ["Silverstone", "银石", "St Andrews", "圣安德鲁斯"]],
  ["西班牙", ["Montmeló", "Montmelo", "蒙特梅洛"]],
  ["意大利", ["Monza", "蒙扎", "Imola", "伊莫拉", "Verona", "维罗纳", "Cortina d'Ampezzo", "科尔蒂纳丹佩佐", "Bormio", "博尔米奥", "Livigno", "利维尼奥", "Predazzo", "普雷达佐", "Tesero", "泰塞罗", "Antholz", "安特塞尔瓦"]],
  ["德国", ["Dortmund", "多特蒙德"]],
  ["法国", ["Saint-Denis", "圣但尼", "Chamonix", "霞慕尼", "Moûtiers", "Moutiers", "穆捷"]],
  ["巴西", ["Rio de Janeiro", "里约热内卢"]],
  ["印度", ["Kolkata", "加尔各答", "Ahmedabad", "艾哈迈达巴德"]],
  ["美国", ["Ann Arbor", "安娜堡", "East Rutherford", "东卢瑟福", "Inglewood", "英格尔伍德", "Arlington", "阿灵顿", "Miami Gardens", "迈阿密花园", "Miami", "迈阿密", "Speedway", "斯皮德韦", "Indian Wells", "印第安维尔斯", "Mason", "梅森", "Charleston", "查尔斯顿", "Aspen", "阿斯彭", "Jackson", "杰克逊", "Vail", "韦尔", "Augusta", "奥古斯塔", "Pebble Beach", "圆石滩"]],
  ["日本", ["Suzuka", "铃鹿", "Niseko", "二世古", "Hakuba", "白马"]],
  ["韩国", ["Gangneung", "江陵", "PyeongChang", "平昌", "Jeongseon", "旌善"]],
  ["菲律宾", ["Bocaue", "博考厄"]],
  ["比利时", ["Stavelot", "斯塔沃洛"]],
  ["摩纳哥", ["Monte Carlo", "蒙特卡洛"]],
  ["阿联酋", ["Abu Dhabi", "阿布扎比"]],
  ["巴林", ["Sakhir", "萨希尔"]],
  ["荷兰", ["Zandvoort", "赞德福特", "Assen", "阿森"]],
  ["奥地利", ["Spielberg", "施皮尔贝格", "St. Anton", "圣安东"]],
  ["匈牙利", ["Mogyoród", "Mogyorod", "莫焦罗德"]],
  ["阿塞拜疆", ["Baku", "巴库"]],
  ["沙特阿拉伯", ["Jeddah", "吉达"]],
  ["卡塔尔", ["Lusail", "卢塞尔"]],
  ["马来西亚", ["Sepang", "雪邦"]],
  ["墨西哥", ["Acapulco", "阿卡普尔科"]],
  ["瑞士", ["Zermatt", "采尔马特", "St. Moritz", "圣莫里茨"]],
  ["加拿大", ["Whistler", "惠斯勒"]],
];

/** Known cinema chains (substring match, Latin names
 *  lower-cased). Anything else stays untagged — 独立 is
 *  never auto-assigned, the user sets it. */
const CHAIN_NAMES = [
  "万达", "百丽宫", "cgv", "星美", "金逸", "大地", "横店", "卢米埃", "ume",
  "嘉禾", "博纳", "华谊", "橙天",
  "中影", "首都", "幸福蓝海", "完美世界", "英皇", "威秀", "秀泰", "国宾",
  "新光", "美丽华", "美丽新", "哈拉", "喜满客", "喜乐时代", "in89", "乐声", "微风",
  "星桥", "星轶", "寰映", "万象", "保利", "英嘉", "沃美", "奥斯卡", "太平洋",
  "银兴", "天山", "耀莱", "深影", "百老汇", "飞扬", "movie movie", "上影",
  "红星", "百美汇", "浙影", "星光嘉映", "影艺", "星达", "mcl", "cinema city",
  "儒意", "新世纪", "鲁信", "民族", "长影", "日日新", "南台", "华夏万幕",
  "三克", "佰映", "世纪友谊", "中影奥兰", "百川", "华夏星光", "新影联",
  "金泉港", "天幕新彩云", "文投", "长安国际", "苏宁", "华联", "新时代电影",
  "大世界影城", "银都时代", "耀莱成龙", "美嘉", "总督", "环球影城",
  "odeon", "cineworld", "vue", "amc", "regal", "picturehouse",
  "everyman", "curzon", "showcase", "empire",
];

/** The normalised storage / grouping key for a cinema. */
export function cinemaKey(venue: string, city: string): string {
  return `${venue.trim().toLowerCase()}|${city.trim().toLowerCase()}`;
}

/** Infer a country from a city name; "" when unknown.
 *  Exact match wins outright (York is 英国， not a piece
 *  of New York); then a known name contained in the
 *  city string （上海市 ⊃ 上海， New York City ⊃ New
 *  York), longest first; finally a known name that
 *  contains the city string (abbreviated input),
 *  shortest first. */
export function inferCountry(city: string): string {
  const norm = city.trim().toLowerCase();
  if (!norm) return "";
  for (const [country, names] of COUNTRY_CITIES) {
    for (const name of names) {
      if (name.toLowerCase() === norm) return country;
    }
  }
  let bestCountry = "";
  let bestLen = 0;
  for (const [country, names] of COUNTRY_CITIES) {
    for (const name of names) {
      const n = name.toLowerCase();
      if (norm.includes(n) && n.length > bestLen) {
        bestCountry = country;
        bestLen = n.length;
      }
    }
  }
  if (bestCountry) return bestCountry;
  let bestLen2 = Infinity;
  for (const [country, names] of COUNTRY_CITIES) {
    for (const name of names) {
      const n = name.toLowerCase();
      if (norm.length >= 2 && n.includes(norm) && n.length < bestLen2) {
        bestCountry = country;
        bestLen2 = n.length;
      }
    }
  }
  return bestCountry;
}

/** Infer formats from the cinema name + the halls
 *  visited there. Within the IMAX family, 70mm IMAX
 *  and IMAX GT stand alone; otherwise laser and/or
 *  xenon halls tag as found, and a bare IMAX stays
 *  plain IMAX. Dolby Cinema needs its own name
 *  （杜比影院 / Dolby Cinema) — Dolby Atmos （杜比全景声）
 *  alone never implies it. A bare 巨幕 with no 激光 /
 *  中国 / LUXE context stays untagged for the user.
 *  Returned in preset order. */
export function inferSpecs(venue: string, halls: string[]): string[] {
  const text = `${venue} ${halls.join(" ")}`.toLowerCase();
  const found = new Set<string>();
  const has70 = text.includes("70mm") || text.includes("70毫米");
  const hasImax = text.includes("imax");
  const hasGt = /(^|[^a-z0-9])gt([^a-z0-9]|$)/.test(text);
  if (has70 && hasImax) {
    found.add("70mm IMAX");
  } else if (hasImax && hasGt) {
    found.add("IMAX GT");
  } else if (hasImax) {
    const laser = text.includes("激光") || text.includes("laser");
    const xenon = text.includes("氙灯") || text.includes("xenon");
    if (laser) found.add("IMAX激光");
    if (xenon) found.add("IMAX氙灯");
    if (!laser && !xenon) found.add("IMAX");
  } else if (has70) {
    found.add("70mm");
  }
  if (text.includes("dolby cinema") || text.includes("杜比影院")) {
    found.add("Dolby Cinema");
  }
  if (text.includes("cinity")) found.add("CINITY");
  if (text.includes("中国巨幕") || /(^|[^a-z0-9])cgs([^a-z0-9]|$)/.test(text)) {
    found.add("中国巨幕");
  }
  if (text.includes("luxe")) found.add("LUXE");
  if (text.includes("激光") && text.includes("巨幕")) found.add("激光巨幕");
  if (text.includes("4dx")) found.add("4DX");
  if (text.includes("screenx") || text.includes("screen x")) found.add("ScreenX");
  if (
    text.includes("onyx") ||
    text.includes("cinityled") ||
    /(^|[^a-z])led([^a-z]|$)/.test(text)
  ) {
    found.add("LED");
  }
  return SPEC_PRESETS.filter((s) => found.has(s));
}

/** Infer a cinema type from its name; undefined when
 *  nothing matches （未标注 — 独立 is user-set only). */
export function inferType(venue: string): string | undefined {
  const name = venue.trim();
  if (!name) return undefined;
  if (name.includes("资料馆") || name.includes("电影博物馆")) return "archive";
  // GT as a token: 百丽宫影城GT店 / UME GT / (GT) all hit,
  // a stray "gt" inside a Latin word does not.
  if (/(^|[^a-z0-9])gt([^a-z0-9]|$)/i.test(name)) return "gt";
  const lower = name.toLowerCase();
  if (CHAIN_NAMES.some((c) => lower.includes(c))) return "chain";
  // UA as a token only (a bare "ua" substring would hit
  // romanised names like Guangzhou).
  if (/(^|[^a-z])ua([^a-z]|$)/.test(lower)) return "chain";
  return undefined;
}

/** All stored overrides ({} when none / unreadable). */
export function loadCinemaTags(): Record<string, CinemaTagOverride> {
  try {
    const raw = localStorage.getItem(CINEMA_TAGS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, CinemaTagOverride>;
  } catch {
    return {};
  }
}

/** Merge one cinema's override and persist. Returns the
 *  full stored record so callers can refresh state. */
export function saveCinemaTag(
  key: string,
  partial: CinemaTagOverride
): Record<string, CinemaTagOverride> {
  const all = loadCinemaTags();
  all[key] = { ...all[key], ...partial };
  try {
    localStorage.setItem(CINEMA_TAGS_KEY, JSON.stringify(all));
  } catch {
    // Persist failing must never block the UI.
  }
  return all;
}

/** Fully inferred tags for one cinema (no override). */
export function inferTags(ctx: CinemaTagContext): CinemaTags {
  return {
    country: inferCountry(ctx.city),
    specs: inferSpecs(ctx.venue, ctx.halls),
    type: inferType(ctx.venue),
  };
}

/** Apply a stored override over a base tag set, field
 *  by field: a stored field always wins — including a
 *  stored empty specs array or empty country/type,
 *  which means the user deliberately cleared it. The
 *  compendium catalogue passes its curated data as the
 *  base; discovered cinemas pass inference. */
export function applyTagOverride(base: CinemaTags, o?: CinemaTagOverride): CinemaTags {
  return {
    country: o?.country !== undefined ? o.country : base.country,
    specs: o?.specs !== undefined ? normaliseLegacySpecs(o.specs) : [...base.specs],
    type: o?.type !== undefined ? o.type || undefined : base.type,
  };
}

/** Stored overrides may still carry the retired bare
 *  "巨幕" preset; read it as 激光巨幕 (the generic
 *  giant-screen tag) so a deliberate giant-screen tag
 *  survives the preset split. De-duplicated, preset
 *  order. */
function normaliseLegacySpecs(specs: string[]): string[] {
  const mapped = specs.map((s) => (s === "巨幕" ? "激光巨幕" : s));
  return SPEC_PRESETS.filter((s) => mapped.includes(s));
}

/** Effective tags for one cinema: stored overrides win
 *  over inference, field by field. Pass the loaded
 *  record when resolving many cinemas at once. */
export function getCinemaTags(
  key: string,
  ctx: CinemaTagContext,
  stored?: Record<string, CinemaTagOverride>
): CinemaTags {
  const o = (stored ?? loadCinemaTags())[key];
  return applyTagOverride(inferTags(ctx), o);
}
