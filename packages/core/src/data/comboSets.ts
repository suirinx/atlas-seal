import type { ComboStampSet } from '../types'

/**
 * 14 bilingual themed combo stamp sets across 3 distinct visual craft styles:
 * - 'seal': traditional carved ink seal composition
 * - 'route': expedition line & waypoint commemorative stamp
 * - 'tag': luggage-label / railway ticket stamp collection
 */
export const COMBO_STAMP_SETS: readonly ComboStampSet[] = [
  {
    id: 'combo-jiangnan',
    nameZh: '江南水乡',
    nameEn: 'Jiangnan Water Towns',
    subtitleZh: '小桥流水、粉墙黛瓦与评弹烟雨',
    subtitleEn: 'Stone bridges, canals, and misty classical gardens',
    style: 'seal',
    accentColor: '#2F8F6B',
    requiredType: 'city',
    requiredIds: ['cn-shanghai', 'cn-hangzhou', 'cn-suzhou', 'cn-nanjing', 'cn-wuxi'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-ancient-capitals',
    nameZh: '六大古都',
    nameEn: 'Six Ancient Capitals',
    subtitleZh: '跨越三千年的华夏都城轴线',
    subtitleEn: 'Three millennia of China’s imperial capitals',
    style: 'seal',
    accentColor: '#C83E2B',
    requiredType: 'city',
    requiredIds: ['cn-beijing', 'cn-xian', 'cn-luoyang', 'cn-nanjing', 'cn-kaifeng', 'cn-hangzhou'],
    minCountToUnlock: 4
  },
  {
    id: 'combo-silk-road',
    nameZh: '丝绸之路',
    nameEn: 'The Silk Road',
    subtitleZh: '从长安出发穿越河西走廊与天山绿洲',
    subtitleEn: 'From Chang’an across the Hexi Corridor to oasis crossroads',
    style: 'route',
    accentColor: '#D99B26',
    requiredType: 'city',
    requiredIds: ['cn-xian', 'cn-lanzhou', 'cn-zhangye', 'cn-dunhuang', 'cn-urumqi', 'cn-kashgar'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-yunnan',
    nameZh: '彩云之南',
    nameEn: 'Colorful Yunnan',
    subtitleZh: '苍山洱海、玉龙雪峰与热带雨林',
    subtitleEn: 'Alpine lakes, snow peaks, and southern rainforests',
    style: 'seal',
    accentColor: '#3B82A6',
    requiredType: 'city',
    requiredIds: ['cn-kunming', 'cn-dali', 'cn-lijiang', 'cn-shangrila', 'cn-xishuangbanna'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-bashu',
    nameZh: '巴蜀天府',
    nameEn: 'Bashu & Chengdu Plain',
    subtitleZh: '锦官城烟火、雾都夜色与川西秘境',
    subtitleEn: 'Teahouses, cliffside skylines, and highland valleys',
    style: 'seal',
    accentColor: '#B84A39',
    requiredType: 'city',
    requiredIds: ['cn-chengdu', 'cn-chongqing', 'cn-leshan', 'cn-jiuzhaigou', 'cn-daocheng'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-lingnan',
    nameZh: '岭南风华',
    nameEn: 'Lingnan & Greater Bay',
    subtitleZh: '珠江潮声、维港璀璨与海丝骑楼',
    subtitleEn: 'Pearl River skylines, harbour ferries, and coastal heritage',
    style: 'tag',
    accentColor: '#2E7D87',
    requiredType: 'city',
    requiredIds: ['cn-guangzhou', 'cn-shenzhen', 'cn-hongkong', 'cn-macao', 'cn-zhuhai'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-roof-of-world',
    nameZh: '雪域高原',
    nameEn: 'Roof of the World',
    subtitleZh: '翻越唐古拉与横断山脉的苍穹行迹',
    subtitleEn: 'High passes, turquoise lakes, and sacred Himalayan skies',
    style: 'route',
    accentColor: '#4E67B8',
    requiredType: 'province',
    requiredIds: ['XZ', 'QH', 'SC', 'YN'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-northeast',
    nameZh: '东北林海',
    nameEn: 'Northeast Snow & Birch',
    subtitleZh: '冰城雪夜、长白天池与兴安白桦林',
    subtitleEn: 'Ice lanterns, volcanic lakes, and golden boreal forests',
    style: 'tag',
    accentColor: '#5B8FB9',
    requiredType: 'province',
    requiredIds: ['HL', 'JL', 'LN', 'NM'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-kansai',
    nameZh: '日本关西',
    nameEn: 'Kansai Heritage Loop',
    subtitleZh: '千寺古都、奈良鹿影与大阪食街',
    subtitleEn: 'Kyoto temples, Nara shrines, and Osaka culinary alleys',
    style: 'seal',
    accentColor: '#C94B4B',
    requiredType: 'city',
    requiredIds: ['jp-kyoto', 'jp-osaka', 'jp-nara', 'jp-kobe'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-swiss-alps',
    nameZh: '瑞士阿尔卑斯',
    nameEn: 'Swiss Alpine Peaks',
    subtitleZh: '冰川快线串起马特洪峰与少女峰湖谷',
    subtitleEn: 'Glacier railways linking Zermatt, Interlaken, and Lucerne',
    style: 'route',
    accentColor: '#3C7A89',
    requiredType: 'city',
    requiredIds: ['ch-zurich', 'ch-lucerne', 'ch-interlaken', 'ch-zermatt', 'ch-geneva'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-italy-renaissance',
    nameZh: '意大利文艺复兴',
    nameEn: 'Italian Renaissance',
    subtitleZh: '永恒之城、百花穹顶与亚得里亚水城',
    subtitleEn: 'Rome, Florence, Venice, and Milan artistic treasures',
    style: 'seal',
    accentColor: '#A65437',
    requiredType: 'city',
    requiredIds: ['it-rome', 'it-florence', 'it-venice', 'it-milan', 'it-naples'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-us-west',
    nameZh: '美西山海公路',
    nameEn: 'American West Loop',
    subtitleZh: '一号公路海雾、红岩峡谷与落日旷野',
    subtitleEn: 'Pacific fog, desert canyons, and granite valleys',
    style: 'route',
    accentColor: '#D47B34',
    requiredType: 'city',
    requiredIds: ['us-sanfrancisco', 'us-losangeles', 'us-lasvegas', 'us-seattle', 'us-sandiego'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-nordic-aurora',
    nameZh: '北欧峡湾极光',
    nameEn: 'Nordic Fjords & Aurora',
    subtitleZh: '穿行北极圈冰海峡湾与璀璨欧若拉',
    subtitleEn: 'Fjords, volcanic glaciers, and northern lights across the North',
    style: 'tag',
    accentColor: '#2D8A7B',
    requiredType: 'country',
    requiredIds: ['NO', 'IS', 'FI', 'SE', 'DK'],
    minCountToUnlock: 3
  },
  {
    id: 'combo-mediterranean',
    nameZh: '地中海蔚蓝之旅',
    nameEn: 'Mediterranean Odyssey',
    subtitleZh: '爱琴海白墙、安达卢西亚艳阳与亚得里亚古港',
    subtitleEn: 'Sunlit calderas, tiled plazas, and historic coastal citadels',
    style: 'tag',
    accentColor: '#2B6CB0',
    requiredType: 'country',
    requiredIds: ['GR', 'IT', 'ES', 'FR', 'HR', 'PT', 'TR'],
    minCountToUnlock: 3
  }
]
