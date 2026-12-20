import type { MilestoneMedal } from '../types'

/**
 * 23 bilingual milestone medals with 4 progression tiers:
 * [bronze, silver, gold, platinum]
 */
export const MILESTONE_MEDALS: readonly MilestoneMedal[] = [
  { id: 'medal-countries', nameZh: '万国行者', nameEn: 'World Voyager', descriptionZh: '点亮不同国家与地区足迹', descriptionEn: 'Countries and territories explored', metricKey: 'countries', unitZh: '国', unitEn: 'countries', thresholds: [3, 10, 25, 50], iconKey: 'globe' },
  { id: 'medal-continents', nameZh: '大洲跨越', nameEn: 'Continental Crosser', descriptionZh: '踏足世界各大洲版图', descriptionEn: 'Distinct continents visited', metricKey: 'continents', unitZh: '大洲', unitEn: 'continents', thresholds: [2, 3, 5, 6], iconKey: 'compass' },
  { id: 'medal-china-provinces', nameZh: '神州印记', nameEn: 'China Seal Collector', descriptionZh: '点亮中国省级朱砂印数量', descriptionEn: 'Chinese provincial seals unlocked', metricKey: 'provinces', unitZh: '省', unitEn: 'provinces', thresholds: [5, 12, 23, 34], iconKey: 'stamp' },
  { id: 'medal-cities', nameZh: '百城漫游', nameEn: 'City Wanderer', descriptionZh: '到访世界各地城市总数', descriptionEn: 'Distinct cities visited worldwide', metricKey: 'cities', unitZh: '城', unitEn: 'cities', thresholds: [10, 30, 75, 150], iconKey: 'building' },
  { id: 'medal-visits', nameZh: '时光足迹', nameEn: 'Footprint Archivist', descriptionZh: '累计收录到访地点记录', descriptionEn: 'Total place visits logged', metricKey: 'visits', unitZh: '次', unitEn: 'visits', thresholds: [15, 50, 150, 400], iconKey: 'pin' },
  { id: 'medal-distance', nameZh: '万里长行', nameEn: 'Distance Pilgrim', descriptionZh: '累计旅行航程与轨迹里程', descriptionEn: 'Cumulative travel distance', metricKey: 'distanceKm', unitZh: '公里', unitEn: 'km', thresholds: [5000, 20000, 80000, 200000], iconKey: 'route' },
  { id: 'medal-earth-laps', nameZh: '赤道环游', nameEn: 'Earth Orbiter', descriptionZh: '累计里程折合绕地球赤道圈数', descriptionEn: 'Equivalent laps around Earth', metricKey: 'earthLaps', unitZh: '圈', unitEn: 'laps', thresholds: [1, 2, 5, 10], iconKey: 'orbit' },
  { id: 'medal-trips', nameZh: '山海旅程', nameEn: 'Journey Chronicler', descriptionZh: '完成并归档的完整旅程数', descriptionEn: 'Completed trips archived', metricKey: 'trips', unitZh: '趟', unitEn: 'trips', thresholds: [3, 10, 25, 60], iconKey: 'luggage' },
  { id: 'medal-must-china', nameZh: '山河百景', nameEn: 'China 100 Luminary', descriptionZh: '点亮“中国必去 100 处”星标', descriptionEn: 'China Must-Visit spots illuminated', metricKey: 'mustVisitChina', unitZh: '处', unitEn: 'spots', thresholds: [10, 25, 50, 100], iconKey: 'star' },
  { id: 'medal-must-world', nameZh: '世界奇观', nameEn: 'World 100 Luminary', descriptionZh: '点亮“世界必去 100 处”星标', descriptionEn: 'World Must-Visit spots illuminated', metricKey: 'mustVisitWorld', unitZh: '处', unitEn: 'spots', thresholds: [5, 15, 40, 100], iconKey: 'sparkles' },
  { id: 'medal-must-total', nameZh: '此生星图', nameEn: 'Star Atlas Master', descriptionZh: '此生必去 200 处总计点亮数', descriptionEn: 'Combined Must-Visit spots lit', metricKey: 'mustVisitTotal', unitZh: '处', unitEn: 'spots', thresholds: [15, 40, 100, 180], iconKey: 'award' },
  { id: 'medal-stamps', nameZh: '星篆藏家', nameEn: 'Seal Connoisseur', descriptionZh: '护照内已解锁的全部印章总数', descriptionEn: 'Total unlocked passport stamps', metricKey: 'stamps', unitZh: '枚', unitEn: 'stamps', thresholds: [10, 35, 80, 160], iconKey: 'badge' },
  { id: 'medal-combos', nameZh: '套章大师', nameEn: 'Combo Set Curator', descriptionZh: '集齐主题联合套章数量', descriptionEn: 'Themed combo stamp sets completed', metricKey: 'comboSets', unitZh: '套', unitEn: 'sets', thresholds: [1, 4, 9, 14], iconKey: 'layers' },
  { id: 'medal-custom-stamps', nameZh: '印艺匠人', nameEn: 'Artisan Engraver', descriptionZh: '亲手篆刻的自定义纪念章数', descriptionEn: 'Custom commemorative stamps crafted', metricKey: 'customStamps', unitZh: '枚', unitEn: 'stamps', thresholds: [1, 3, 8, 20], iconKey: 'pen' },
  { id: 'medal-visas', nameZh: '护照签行', nameEn: 'Visa Collector', descriptionZh: '签证夹收录的有效及历史签证', descriptionEn: 'Visas archived in Visa Wallet', metricKey: 'visas', unitZh: '张', unitEn: 'visas', thresholds: [1, 3, 6, 12], iconKey: 'shield' },
  { id: 'medal-altitude', nameZh: '云端行者', nameEn: 'High Altitude Climber', descriptionZh: '足迹抵达的最高海拔高度', descriptionEn: 'Highest elevation reached', metricKey: 'maxAltitudeM', unitZh: '米', unitEn: 'm', thresholds: [1500, 3000, 4200, 5000], iconKey: 'mountain' },
  { id: 'medal-northern', nameZh: '向北逐光', nameEn: 'Northern Horizon', descriptionZh: '足迹抵达的最高北纬度数', descriptionEn: 'Northernmost latitude reached', metricKey: 'maxNorthLat', unitZh: '°N', unitEn: '°N', thresholds: [40, 50, 60, 66], iconKey: 'north' },
  { id: 'medal-southern', nameZh: '南纬风帆', nameEn: 'Southern Horizon', descriptionZh: '深入南半球的最南纬度', descriptionEn: 'Southernmost latitude reached', metricKey: 'maxSouthLatAbs', unitZh: '°S', unitEn: '°S', thresholds: [1, 20, 35, 50], iconKey: 'south' },
  { id: 'medal-parallel-friends', nameZh: '平行共振', nameEn: 'Parallel Resonator', descriptionZh: '与好友比对发现的时空交集总数', descriptionEn: 'Parallel footprint overlaps discovered', metricKey: 'parallelOverlaps', unitZh: '次', unitEn: 'overlaps', thresholds: [1, 5, 15, 40], iconKey: 'waves' },
  { id: 'medal-blindbox', nameZh: '盲盒兑现', nameEn: 'Serendipity Seeker', descriptionZh: '拆开盲盒并真实抵达加盖到达邮戳', descriptionEn: 'Blind-box destinations actually reached', metricKey: 'blindBoxArrivals', unitZh: '次', unitEn: 'arrivals', thresholds: [1, 3, 7, 15], iconKey: 'ticket' },
  { id: 'medal-photos', nameZh: '光影记忆', nameEn: 'Visual Chronicler', descriptionZh: '在足迹与画廊中珍藏的摄影瞬间', descriptionEn: 'Travel memories saved with photos', metricKey: 'photos', unitZh: '张', unitEn: 'photos', thresholds: [5, 25, 80, 200], iconKey: 'camera' },
  { id: 'medal-tracks', nameZh: '轨迹织梦', nameEn: 'Track Weaver', descriptionZh: '记录或导入的 GPS 轨迹段数', descriptionEn: 'GPS track segments recorded or imported', metricKey: 'tracks', unitZh: '段', unitEn: 'tracks', thresholds: [2, 8, 25, 60], iconKey: 'activity' },
  { id: 'medal-years', nameZh: '岁岁山海', nameEn: 'Seasoned Explorer', descriptionZh: '跨越不同年份持续出发的旅行跨度', descriptionEn: 'Distinct calendar years with travel logs', metricKey: 'activeYears', unitZh: '年', unitEn: 'years', thresholds: [1, 3, 5, 10], iconKey: 'calendar' }
]
