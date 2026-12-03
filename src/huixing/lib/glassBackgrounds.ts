export const GLASS_BACKGROUND_LIBRARY_STORAGE_KEY = 'lovioa:glass-background-library';
const LEGACY_GLASS_BACKGROUND_LIBRARY_STORAGE_KEY = 'fangxinjuhui:glass-background-library';

export interface GlassBackgroundPreset {
  id: string;
  label: string;
  subtitle: string;
  prompt: string;
  fallback: string;
  defaultImage: string;
}

export interface SavedGlassBackground {
  id: string;
  presetId: string;
  label: string;
  subtitle: string;
  imageUrl: string;
  createdAt: number;
  prompt?: string;
}

const IMAGE_ROOT = '/output/canvas-images/';

export const GLASS_BACKGROUND_PRESETS: GlassBackgroundPreset[] = [
  {
    id: 'xianxia-moon-cloud',
    label: '仙侠玄幻·月照云海',
    subtitle: '明月、云海与悬空仙岛',
    prompt:
      '仙侠玄幻小说氛围的宽屏环境背景：群山浮于云海，远处古典楼阁和悬空仙岛，明月与冷蓝雾光，画面下方留出柔和暗部给文字，低对比、朦胧、电影感，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#24394d',
    defaultImage: `${IMAGE_ROOT}image_0a27cdee456146db95054028736030a3.png`,
  },
  {
    id: 'xianxia-dawn-islands',
    label: '仙侠玄幻·晨光浮岛',
    subtitle: '金色云隙与层叠浮岛',
    prompt:
      '仙侠玄幻小说氛围的宽屏环境背景：清晨金色云隙照亮层叠浮岛、瀑布和仙山，青黛、雾白、淡金色调，中央和下方保持干净留白，低对比、柔和空气感，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#526b70',
    defaultImage: `${IMAGE_ROOT}image_0466f81f6b3e478fb5f5a0ec3162188a.png`,
  },
  {
    id: 'xianxia-bamboo-valley',
    label: '仙侠玄幻·竹影灵谷',
    subtitle: '雨后竹林与青石灵谷',
    prompt:
      '仙侠玄幻小说氛围的宽屏环境背景：雨后竹林、青石溪谷、远处隐约的木楼和微弱灵光，墨绿、青灰、玉色调，光线经过磨砂玻璃般柔化，留出大面积可读文字区域，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#294544',
    defaultImage: `${IMAGE_ROOT}image_be15d47f852140d59a743cf53d2218d7.png`,
  },
  {
    id: 'xianxia-thunder-palace',
    label: '仙侠玄幻·雷霆天宫',
    subtitle: '风暴云层与悬空天宫',
    prompt:
      '仙侠玄幻小说氛围的宽屏环境背景：暴风云层中的悬空天宫、远处细小雷光和冷银色山脊，深蓝、石墨、少量紫金色调，宏大但克制，暗部稳定适合文字，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#202b3d',
    defaultImage: `${IMAGE_ROOT}image_cac52bd642f442e887532bf178ebbc68.png`,
  },
  {
    id: 'ancient-palace-dusk',
    label: '古言权谋·暮色宫廊',
    subtitle: '朱墙、旧窗与孤灯',
    prompt:
      '古言权谋小说氛围的宽屏环境背景：深宫长廊、朱墙、旧木窗、远处层叠屋檐，暮色与孤灯交织，暗红、檀棕、黛青、少量鎏金，大面积安静留白，低对比度，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#463138',
    defaultImage: `${IMAGE_ROOT}image_c837ff932e574071a9bc9bcd834173c6.png`,
  },
  {
    id: 'ancient-palace-rain',
    label: '古言权谋·雨打庭院',
    subtitle: '雨幕、芭蕉与檐角灯笼',
    prompt:
      '古言权谋小说氛围的宽屏环境背景：雨中的古典庭院、石阶、芭蕉、半掩木门和檐角灯笼，烟青、深棕、暗金色调，玻璃折射和雨幕质感，适合长篇文字，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#3c4746',
    defaultImage: `${IMAGE_ROOT}image_4fc4d10f9706404c8e6325f225ccedbf.png`,
  },
  {
    id: 'ancient-palace-snow',
    label: '古言权谋·雪压宫檐',
    subtitle: '覆雪庭院与稀疏灯火',
    prompt:
      '古言权谋小说氛围的宽屏环境背景：冬日宫城屋檐与覆雪庭院，远处城墙和稀疏灯火，冷灰、黛蓝、旧金色调，安静、克制、低对比，左右留出柔和暗部，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#394354',
    defaultImage: `${IMAGE_ROOT}image_82c83f155a0e442cbff24a275a4dfbc9.png`,
  },
  {
    id: 'ancient-palace-river',
    label: '古言权谋·灯影秦淮',
    subtitle: '古城河岸与朦胧水灯',
    prompt:
      '古言权谋小说氛围的宽屏环境背景：古城河岸、乌篷船剪影、桥下灯影和朦胧水面，深青、烟棕、暖金色调，像隔着水汽与玻璃观察，低对比度、文雅、留白充足，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#34414a',
    defaultImage: `${IMAGE_ROOT}image_d7117d7d866541a38b38e216d5f223ed.png`,
  },
  {
    id: 'urban-romance-rain',
    label: '都市言情·雨夜玻璃窗',
    subtitle: '霓虹倒影与温暖街灯',
    prompt:
      '都市言情小说氛围的宽屏环境背景：雨夜城市玻璃幕墙、模糊霓虹倒影、远处温暖街灯，深蓝、雾紫、珊瑚橙、银灰色调，浅景深、柔焦、中央留白适合文字，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#35405b',
    defaultImage: `${IMAGE_ROOT}image_e1527600cc7a410e8e6659281e4403da.png`,
  },
  {
    id: 'urban-romance-cafe',
    label: '都市言情·黄昏咖啡馆',
    subtitle: '落地玻璃与暮色暖灯',
    prompt:
      '都市言情小说氛围的宽屏环境背景：黄昏咖啡馆外的落地玻璃、街角树影和暖色室内灯，奶油白、焦糖、暮蓝和一点珊瑚色，浪漫但低对比度，玻璃反光柔和，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#665251',
    defaultImage: `${IMAGE_ROOT}image_3295298975d742e787559e274178e97f.png`,
  },
  {
    id: 'urban-romance-skyline',
    label: '都市言情·晨雾天际线',
    subtitle: '玻璃高楼与淡金日光',
    prompt:
      '都市言情小说氛围的宽屏环境背景：清晨薄雾中的现代城市天际线、玻璃高楼和淡金日光，蓝灰、米白、浅橙色调，干净、通透、电影感，大面积留白适合阅读，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#76828b',
    defaultImage: `${IMAGE_ROOT}image_077e2d1858c5498cac3248b8a2e5aa50.png`,
  },
  {
    id: 'urban-romance-subway',
    label: '都市言情·地铁倒影',
    subtitle: '列车光轨与湿润地面',
    prompt:
      '都市言情小说氛围的宽屏环境背景：夜间地铁站的玻璃屏风、远处列车光轨和湿润地面倒影，靛蓝、银灰、暖橙色调，抽象而克制，低对比度、文字安全区清晰，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#333f56',
    defaultImage: `${IMAGE_ROOT}image_20334ebf43a74017b671fc077f151133.png`,
  },
  {
    id: 'republic-mystery-alley',
    label: '民国悬疑·雾巷旧灯',
    subtitle: '拱门、石板路与旧路灯',
    prompt:
      '民国悬疑小说氛围的宽屏环境背景：旧上海风格的窄巷、拱门、老式路灯和湿润石板路，煤灰、墨绿、旧金、烟棕色调，像透过起雾玻璃观察现场，保留大面积暗部和留白，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#34433e',
    defaultImage: `${IMAGE_ROOT}image_6d01796b35504a33bb89284c2aa845ed.png`,
  },
  {
    id: 'republic-mystery-station',
    label: '民国悬疑·旧站候车厅',
    subtitle: '拱形窗、木椅与昏黄灯光',
    prompt:
      '民国悬疑小说氛围的宽屏环境背景：旧火车站候车厅、木质长椅、拱形窗和昏黄灯光，深棕、灰绿、铜金色调，空气里有薄雾和尘埃，低对比度适合叠字，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#4a443b',
    defaultImage: `${IMAGE_ROOT}image_a43de914001741ac840fea6d081bafe6.png`,
  },
  {
    id: 'republic-mystery-pier',
    label: '民国悬疑·江边渡口',
    subtitle: '烟雾水面与微弱船灯',
    prompt:
      '民国悬疑小说氛围的宽屏环境背景：深夜江边渡口、旧木桩、远处微弱船灯和烟雾水面，靛青、黑绿、暗金色调，神秘安静、留白充足，像旧胶片经过玻璃雾化，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#2e3a3f',
    defaultImage: `${IMAGE_ROOT}image_ba1c83af102842019863ccaeadb57dec.png`,
  },
  {
    id: 'republic-mystery-archive',
    label: '民国悬疑·档案室',
    subtitle: '木柜、百叶窗与孤灯',
    prompt:
      '民国悬疑小说氛围的宽屏环境背景：老档案室、木柜、百叶窗光影和一盏孤灯，烟褐、墨绿、旧纸黄色调，空间层次柔和、无可辨识文字、适合阅读叠加，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#4b4b3f',
    defaultImage: `${IMAGE_ROOT}image_2048d586f4684f55b13d9a752af7aa97.png`,
  },
  {
    id: 'sci-fi-frozen-city',
    label: '末世科幻·冰封城市',
    subtitle: '透明结构与冷白雾光',
    prompt:
      '末世科幻小说氛围的宽屏环境背景：被冰雪覆盖的未来城市、透明高架结构和远处冷白雾光，冰蓝、石墨黑、青灰色调，宏大、疏离、柔和雾化，给文字留稳定暗部，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#314957',
    defaultImage: `${IMAGE_ROOT}image_feb3f01d7c004eef975d29e8f7996410.png`,
  },
  {
    id: 'sci-fi-desert-ruins',
    label: '末世科幻·沙海遗构',
    subtitle: '风沙、遗构与半透明拱架',
    prompt:
      '末世科幻小说氛围的宽屏环境背景：黄昏沙海中的巨大未来遗构、半透明金属拱架和远处风沙，赭石、冷蓝、石墨色调，极简、低对比、画面下方留白适合长文，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#5a5146',
    defaultImage: `${IMAGE_ROOT}image_583b7f39f2dc41dbb7b03437abc015e6.png`,
  },
  {
    id: 'sci-fi-aurora-ruins',
    label: '末世科幻·极光废墟',
    subtitle: '极光、废墟与冰青反射',
    prompt:
      '末世科幻小说氛围的宽屏环境背景：寂静废墟城市与透明建筑残骸，夜空出现柔和极光和细小警示橙光，冷蓝、冰青、黑灰色调，玻璃和金属反射，低对比度，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#293d4e',
    defaultImage: `${IMAGE_ROOT}image_6727f768e0fa4a409eeb2021fd1eccdc.png`,
  },
  {
    id: 'sci-fi-underground',
    label: '末世科幻·地下中枢',
    subtitle: '废弃中枢与冷色光带',
    prompt:
      '末世科幻小说氛围的宽屏环境背景：废弃地下交通中枢、长长的光带、金属立柱和远处雾气，深灰、冷青、少量橙色引导光，克制、电影感、大面积留白，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#333f43',
    defaultImage: `${IMAGE_ROOT}image_c425e717b1964594a517b3e0d98f01bf.png`,
  },
  {
    id: 'campus-rooftop',
    label: '青春校园·夏日天台',
    subtitle: '树影、教学楼与透明晴光',
    prompt:
      '青春校园小说氛围的宽屏环境背景：午后校园天台、远处教学楼、树影与透明晴光，奶油白、浅青、薄荷绿与暖橙，轻盈治愈、像柔焦玻璃后的夏日电影，适合叠加文字，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#8aa8a0',
    defaultImage: `${IMAGE_ROOT}image_ae9eb75076f749a8987c9757ed33061e.png`,
  },
  {
    id: 'campus-rain-classroom',
    label: '青春校园·雨天教室',
    subtitle: '窗边雨痕与模糊树影',
    prompt:
      '青春校园小说氛围的宽屏环境背景：雨天教室窗边、模糊校园树影、桌面和玻璃上的雨痕，浅灰蓝、薄荷绿、暖米色调，安静、柔和、低对比度，大面积留白，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#71848b',
    defaultImage: `${IMAGE_ROOT}image_493271676c4041ddaf121e7248c0e079.png`,
  },
  {
    id: 'campus-library',
    label: '青春校园·图书馆晴窗',
    subtitle: '高窗、木架与斑驳阳光',
    prompt:
      '青春校园小说氛围的宽屏环境背景：午后图书馆高窗、木质书架轮廓、斑驳阳光和空气尘埃，奶油色、蜂蜜木、浅青色调，温柔、干净、适合长篇文字，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#8e8d7c',
    defaultImage: `${IMAGE_ROOT}image_2ab04d0a8c8d4548b6787952a604a2a5.png`,
  },
  {
    id: 'campus-track',
    label: '青春校园·操场晚风',
    subtitle: '看台、树梢与橙粉晚霞',
    prompt:
      '青春校园小说氛围的宽屏环境背景：傍晚校园操场、远处看台、树梢和橙粉色晚霞，雾蓝、暖橙、浅绿和米白色调，青春但不过度明亮，玻璃质感柔和，留出文字区域，无人物、无文字、无 logo、无水印、无 UI，16:9 横向。',
    fallback: '#6f8583',
    defaultImage: `${IMAGE_ROOT}image_7101d959044443f7bcde697f2cfac547.png`,
  },
];

function isSavedGlassBackground(value: unknown): value is SavedGlassBackground {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Partial<SavedGlassBackground>;
  return (
    typeof item.id === 'string'
    && typeof item.presetId === 'string'
    && typeof item.label === 'string'
    && typeof item.subtitle === 'string'
    && typeof item.imageUrl === 'string'
    && typeof item.createdAt === 'number'
    && (item.prompt === undefined || typeof item.prompt === 'string')
  );
}

export function getSavedGlassBackgrounds(): SavedGlassBackground[] {
  try {
    const raw = localStorage.getItem(GLASS_BACKGROUND_LIBRARY_STORAGE_KEY);
    const legacyRaw = raw === null
      ? localStorage.getItem(LEGACY_GLASS_BACKGROUND_LIBRARY_STORAGE_KEY)
      : null;
    if (raw === null && legacyRaw !== null) {
      localStorage.setItem(GLASS_BACKGROUND_LIBRARY_STORAGE_KEY, legacyRaw);
    }
    const value = raw ?? legacyRaw;
    if (!value) return [];
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(isSavedGlassBackground).slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function saveGlassBackgrounds(items: SavedGlassBackground[]): void {
  try {
    localStorage.setItem(
      GLASS_BACKGROUND_LIBRARY_STORAGE_KEY,
      JSON.stringify(items.slice(0, 12)),
    );
  } catch {
    // The current background still works when local storage is unavailable.
  }
}
