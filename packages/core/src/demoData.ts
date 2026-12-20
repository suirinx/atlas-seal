import { MUST_VISIT_BY_ID } from './data/mustVisitCatalog'
import { computePathDistanceKm } from './geo'
import { createEmptySnapshot } from './schema'
import type {
  AtlasSealSnapshot,
  FriendFootprintProfile,
  PlaceVisit,
  TrackSegment,
  VisaVaultItem
} from './types'
import { discoverTrips } from './engines/intakeEngine'
import { buildParallelFootprintCard } from './engines/parallelEngine'
import { computeMrzCheckDigit } from './engines/visaEngine'

function makeMrvA(
  issuing: string,
  surname: string,
  given: string,
  visaNo: string,
  nat: string,
  dob: string,
  sex: 'M' | 'F',
  exp: string
): [string, string] {
  const l1 = `V<${issuing.padEnd(3, '<').slice(0, 3)}${surname}<<${given}`.padEnd(44, '<').slice(0, 44)
  const v9 = visaNo.padEnd(9, '<').slice(0, 9)
  const l2 = (
    v9 +
    computeMrzCheckDigit(v9) +
    nat.padEnd(3, '<').slice(0, 3) +
    dob +
    computeMrzCheckDigit(dob) +
    sex +
    exp +
    computeMrzCheckDigit(exp)
  ).padEnd(44, '<')
  return [l1, l2]
}

/**
 * Generates a rich, inspiring bilingual sample traveler archive:
 * - 10+ countries/regions across Asia, Europe, North America & Oceania
 * - 22 Chinese provinces lit on the cinnabar seal grid
 * - 35+ iconic cities visited (with GPS tracks for first-day city stamp polylines)
 * - 5 realistic sample visas (Schengen France, US 10y, Japan 5y, UK 2y, Australia e600)
 * - 42 lit Must-Visit spots (auto-lit + manual check-ins) + curated wishlist
 * - 2 Parallel Footprint friends with real Brushed-Past, Same-Day, and Cross-Time overlaps
 * - Discovered trips, custom commemorative stamps, and Blind Box boarding passes
 */
export function createDemoTravelerSnapshot(): AtlasSealSnapshot {
  const base = createEmptySnapshot({
    displayName: '林星野 · Lin Xingye',
    motto: '以星为印，篆刻山海 · Sealing Horizons Under Starlight',
    homeCountryCode: 'CN',
    homeCity: '上海 · Shanghai',
    homeCoords: { lat: 31.2304, lng: 121.4737 },
    passportNationality: 'CN',
    passportExpiryDate: '2029-08-18',
    locale: 'zh-CN',
    theme: 'nocturne',
    passportCover: 'navy',
    ceremonyStyle: 'cinnabar_seal'
  })

  base.privacyZones = [
    {
      id: 'zone-home-demo',
      label: '静安住所 · Home',
      kind: 'home',
      lat: 31.2286,
      lng: 121.4480,
      radiusKm: 2.5,
      createdAt: '2024-01-01T00:00:00Z'
    },
    {
      id: 'zone-work-demo',
      label: '徐汇工作室 · Studio',
      kind: 'work',
      lat: 31.1946,
      lng: 121.4375,
      radiusKm: 2.0,
      createdAt: '2024-01-01T00:00:00Z'
    }
  ]

  // Helper for compact visit creation
  const v = (
    id: string,
    countryCode: string,
    provinceCode: string | undefined,
    cityId: string | undefined,
    cityName: string,
    placeName: string,
    lat: number,
    lng: number,
    arrivedAt: string,
    departedAt?: string,
    altitudeM?: number,
    portOfEntry?: string,
    notes?: string
  ): PlaceVisit => ({
    id,
    countryCode,
    provinceCode,
    cityId,
    cityName,
    placeName,
    lat,
    lng,
    altitudeM,
    arrivedAt,
    departedAt: departedAt ?? arrivedAt,
    source: 'demo',
    portOfEntry,
    notes,
    photoIds: []
  })

  // 22 Chinese Provinces + 35+ cities + 10 countries (CN, JP, KR, SG, TH, FR, IT, CH, US, NZ + HK, MO, TW)
  const visits: PlaceVisit[] = [
    // China domestic (22 provinces: SH, BJ, ZJ, JS, AH, SC, CQ, SN, XZ, GS, QH, XJ, YN, GX, HN, GZ, SD, SX, FJ, GD, HI, HL, HK, MO, TW -> 22+ provinces)
    v('dv-01', 'CN', 'SH', 'cn-shanghai', '上海', '外滩万国建筑群', 31.2400, 121.4905, '2023-03-10T19:00:00Z', '2023-03-10T22:00:00Z', 12),
    v('dv-02', 'CN', 'ZJ', 'cn-hangzhou', '杭州', '西湖苏堤', 30.2431, 120.1486, '2023-04-04T08:00:00Z', '2023-04-06T16:00:00Z', 24),
    v('dv-03', 'CN', 'JS', 'cn-suzhou', '苏州', '拙政园', 31.3242, 120.6295, '2023-04-15T09:00:00Z', '2023-04-16T17:00:00Z', 15),
    v('dv-04', 'CN', 'JS', 'cn-nanjing', '南京', '紫金山梧桐大道', 32.0645, 118.8484, '2023-05-01T10:00:00Z', '2023-05-03T18:00:00Z', 80),
    v('dv-05', 'CN', 'BJ', 'cn-beijing', '北京', '故宫与慕田峪长城', 39.9163, 116.3972, '2023-06-22T09:00:00Z', '2023-06-24T17:00:00Z', 52),
    v('dv-06', 'CN', 'BJ', 'cn-beijing', '北京', '万里长城·慕田峪', 40.4319, 116.5704, '2023-06-23T07:30:00Z', '2023-06-23T14:00:00Z', 640),
    v('dv-07', 'CN', 'AH', 'cn-huangshan', '黄山', '光明顶云海', 30.1375, 118.1656, '2023-07-14T06:00:00Z', '2023-07-16T15:00:00Z', 1860),
    v('dv-08', 'CN', 'SC', 'cn-chengdu', '成都', '大熊猫基地与锦里', 30.7330, 104.1456, '2023-09-29T10:00:00Z', '2023-10-01T14:00:00Z', 510),
    v('dv-09', 'CN', 'SC', 'cn-jiuzhaigou', '九寨沟', '五花海与诺日朗', 33.2600, 103.9186, '2023-10-02T08:30:00Z', '2023-10-04T16:00:00Z', 2480),
    v('dv-10', 'CN', 'CQ', 'cn-chongqing', '重庆', '洪崖洞夜景', 29.5628, 106.5789, '2023-10-05T19:30:00Z', '2023-10-06T18:00:00Z', 260),
    v('dv-11', 'CN', 'SN', 'cn-xian', '西安', '秦始皇兵马俑与明城墙', 34.3841, 109.2785, '2024-03-15T10:00:00Z', '2024-03-18T17:00:00Z', 420),
    v('dv-12', 'CN', 'GS', 'cn-dunhuang', '敦煌', '莫高窟与鸣沙山月牙泉', 40.0359, 94.8091, '2024-05-01T09:00:00Z', '2024-05-03T19:00:00Z', 1140),
    v('dv-13', 'CN', 'GS', 'cn-zhangye', '张掖', '七彩丹霞', 38.9600, 100.0681, '2024-05-04T17:00:00Z', '2024-05-05T11:00:00Z', 1850),
    v('dv-14', 'CN', 'QH', 'cn-xining', '青海湖', '青海湖二郎剑', 36.8900, 100.1900, '2024-05-05T15:00:00Z', '2024-05-06T14:00:00Z', 3200),
    v('dv-15', 'CN', 'XZ', 'cn-lhasa', '拉萨', '布达拉宫广场', 29.6555, 91.1186, '2024-07-08T11:00:00Z', '2024-07-11T16:00:00Z', 3650),
    v('dv-16', 'CN', 'XZ', 'cn-lhasa', '拉萨', '纳木错扎西半岛', 30.7200, 90.6400, '2024-07-12T10:00:00Z', '2024-07-12T17:00:00Z', 4718),
    v('dv-17', 'CN', 'YN', 'cn-lijiang', '丽江', '丽江古城与玉龙雪山', 26.8721, 100.2330, '2024-08-15T14:00:00Z', '2024-08-17T16:00:00Z', 2410),
    v('dv-18', 'CN', 'YN', 'cn-dali', '大理', '洱海生态廊道', 25.7833, 100.1833, '2024-08-18T09:00:00Z', '2024-08-20T15:00:00Z', 1972),
    v('dv-19', 'CN', 'YN', 'cn-shangrila', '香格里拉', '松赞林寺', 27.8617, 99.7081, '2024-08-21T10:00:00Z', '2024-08-22T14:00:00Z', 3280),
    v('dv-20', 'CN', 'GX', 'cn-guilin', '桂林', '漓江兴坪与阳朔', 24.9600, 110.4872, '2024-09-15T09:00:00Z', '2024-09-17T16:00:00Z', 165),
    v('dv-21', 'CN', 'HN', 'cn-zhangjiajie', '张家界', '武陵源天子山', 29.3249, 110.4343, '2024-10-01T08:00:00Z', '2024-10-03T16:00:00Z', 1120),
    v('dv-22', 'CN', 'GZ', 'cn-guiyang', '贵阳', '黄果树瀑布', 25.9919, 105.6661, '2024-10-04T11:00:00Z', '2024-10-05T16:00:00Z', 1050),
    v('dv-23', 'CN', 'XJ', 'cn-altay', '阿勒泰', '喀纳斯湖观鱼台', 48.7167, 87.0333, '2024-09-22T10:00:00Z', '2024-09-25T16:00:00Z', 2030),
    v('dv-24', 'CN', 'FJ', 'cn-xiamen', '厦门', '鼓浪屿日光岩', 24.4479, 118.0669, '2024-11-09T15:00:00Z', '2024-11-11T14:00:00Z', 40),
    v('dv-25', 'CN', 'GD', 'cn-guangzhou', '广州', '广州塔与珠江夜游', 23.1064, 113.3245, '2024-11-22T19:00:00Z', '2024-11-24T15:00:00Z', 22),
    v('dv-26', 'CN', 'HI', 'cn-sanya', '三亚', '亚龙湾热带海湾', 18.2036, 109.6347, '2025-01-18T14:00:00Z', '2025-01-21T12:00:00Z', 10),
    v('dv-27', 'CN', 'SD', 'cn-qingdao', '青岛', '八大关与栈桥', 36.0604, 120.3193, '2025-05-17T10:00:00Z', '2025-05-19T16:00:00Z', 30),
    v('dv-28', 'CN', 'SX', 'cn-datong', '大同', '云冈石窟', 40.1097, 113.1225, '2025-06-14T10:00:00Z', '2025-06-15T17:00:00Z', 1120),
    v('dv-29', 'CN', 'HL', 'cn-harbin', '哈尔滨', '圣索菲亚教堂雪夜', 45.7703, 126.6272, '2025-01-04T18:00:00Z', '2025-01-06T16:00:00Z', 142),
    v('dv-30', 'HK', 'HK', 'cn-hongkong', '香港', '维多利亚港太平山顶', 22.2855, 114.1700, '2024-11-25T18:30:00Z', '2024-11-27T14:00:00Z', 420, 'West Kowloon'),
    v('dv-31', 'MO', 'MO', 'cn-macao', '澳门', '大三巴牌坊', 22.1976, 113.5408, '2024-11-28T11:00:00Z', '2024-11-29T16:00:00Z', 35, 'HZMB Port'),

    // International (9 foreign countries -> total 10 countries incl. CN, plus HK/MO)
    // Japan (Kansai combo + Tokyo) — includes exact brushed-past hour with friend LinQi!
    v('dv-32', 'JP', undefined, 'jp-kyoto', '京都', '清水寺与二年坂', 34.9949, 135.7850, '2025-03-29T16:20:00Z', '2025-03-31T17:00:00Z', 120, 'KIX Osaka', '樱花初开，夕阳把木舞台染成暖金'),
    v('dv-33', 'JP', undefined, 'jp-osaka', '大阪', '道顿堀与大阪城', 34.6937, 135.5023, '2025-04-01T12:00:00Z', '2025-04-02T18:00:00Z', 20, 'KIX Osaka'),
    v('dv-34', 'JP', undefined, 'jp-nara', '奈良', '奈良公园东大寺', 34.6851, 135.8048, '2025-04-02T09:30:00Z', '2025-04-02T15:00:00Z', 90, 'KIX Osaka'),
    v('dv-35', 'JP', undefined, 'jp-tokyo', '东京', '浅草寺与富士山远眺', 35.7148, 139.7967, '2025-04-03T10:00:00Z', '2025-04-05T15:00:00Z', 40, 'HND Tokyo'),
    v('dv-36', 'JP', undefined, 'jp-tokyo', '富士河口湖', '富士山逆富士倒影', 35.3606, 138.7274, '2025-04-04T07:00:00Z', '2025-04-04T15:00:00Z', 830),

    // South Korea
    v('dv-37', 'KR', undefined, 'kr-seoul', '首尔', '景福宫银杏庭院', 37.5796, 126.9770, '2024-10-25T10:00:00Z', '2024-10-28T16:00:00Z', 60, 'ICN Incheon'),

    // Singapore
    v('dv-38', 'SG', undefined, 'sg-singapore', '新加坡', '滨海湾花园超级树', 1.2816, 103.8636, '2024-12-31T21:00:00Z', '2025-01-02T16:00:00Z', 15, 'SIN Changi', '赤道边的璀璨跨年烟花'),

    // Thailand
    v('dv-39', 'TH', undefined, 'th-bangkok', '曼谷', '郑王庙暮色', 13.7437, 100.4889, '2025-02-12T17:00:00Z', '2025-02-15T14:00:00Z', 10, 'BKK Suvarnabhumi'),

    // Schengen Europe: France, Switzerland, Italy
    v('dv-40', 'FR', undefined, 'fr-paris', '巴黎', '埃菲尔铁塔与塞纳左岸', 48.8584, 2.2945, '2025-07-02T14:00:00Z', '2025-07-06T12:00:00Z', 45, 'CDG Paris', '塞纳河畔晚霞与整点星灯'),
    v('dv-41', 'CH', undefined, 'ch-zermatt', '采尔马特', '马特洪峰利菲尔湖', 45.9763, 7.6586, '2025-07-07T09:00:00Z', '2025-07-09T16:00:00Z', 2757, 'GVA Geneva'),
    v('dv-42', 'CH', undefined, 'ch-interlaken', '因特拉肯', '劳特布龙嫩瀑布谷', 46.5935, 7.9091, '2025-07-10T10:00:00Z', '2025-07-11T16:00:00Z', 1380),
    v('dv-43', 'CH', undefined, 'ch-lucerne', '卢塞恩', '卡佩尔木桥', 47.0502, 8.3093, '2025-07-12T10:00:00Z', '2025-07-12T18:00:00Z', 436),
    v('dv-44', 'IT', undefined, 'it-venice', '威尼斯', '大运河与圣马可广场', 45.4371, 12.3326, '2025-07-13T11:00:00Z', '2025-07-14T18:00:00Z', 4),
    v('dv-45', 'IT', undefined, 'it-florence', '佛罗伦萨', '圣母百花大教堂', 43.7731, 11.2560, '2025-07-15T10:00:00Z', '2025-07-16T18:00:00Z', 55),
    v('dv-46', 'IT', undefined, 'it-rome', '罗马', '罗马斗兽场', 41.8902, 12.4922, '2025-07-17T09:00:00Z', '2025-07-19T16:00:00Z', 35, 'FCO Rome'),

    // United States (Cross IDL + US West Combo!)
    v('dv-47', 'US', undefined, 'us-sanfrancisco', '旧金山', '金门大桥海雾', 37.8199, -122.4783, '2025-09-28T16:00:00Z', '2025-09-30T15:00:00Z', 70, 'SFO San Francisco'),
    v('dv-48', 'US', undefined, 'us-losangeles', '优胜美地', '优胜美地峡谷半圆顶', 37.7459, -119.5332, '2025-10-01T10:00:00Z', '2025-10-02T17:00:00Z', 1210),
    v('dv-49', 'US', undefined, 'us-lasvegas', '大峡谷', '科罗拉多大峡谷南缘', 36.1069, -112.1129, '2025-10-03T16:30:00Z', '2025-10-05T11:00:00Z', 2100),

    // New Zealand (Cross Equator into Southern Hemisphere!)
    v('dv-50', 'NZ', undefined, 'nz-queenstown', '皇后镇', '米尔福德峡湾与瓦卡蒂普湖', -45.0312, 168.6626, '2025-12-06T11:00:00Z', '2025-12-09T17:00:00Z', 310, 'AKL Auckland'),
    v('dv-51', 'NZ', undefined, 'nz-queenstown', '特卡波湖', '好牧羊人教堂南十字星空', -44.0033, 170.4822, '2025-12-10T22:30:00Z', '2025-12-11T12:00:00Z', 710)
  ]

  base.visits = visits

  // Sample GPS Tracks (give Kyoto, Paris, and Hangzhou real city stamp polylines!)
  const kyotoPts = [
    { lat: 34.9949, lng: 135.7850, altitudeM: 120, timestamp: '2025-03-29T16:10:00Z' },
    { lat: 34.9972, lng: 135.7812, altitudeM: 105, timestamp: '2025-03-29T16:25:00Z' },
    { lat: 35.0005, lng: 135.7804, altitudeM: 88, timestamp: '2025-03-29T16:40:00Z' },
    { lat: 35.0037, lng: 135.7785, altitudeM: 64, timestamp: '2025-03-29T16:55:00Z' },
    { lat: 35.0039, lng: 135.7710, altitudeM: 52, timestamp: '2025-03-29T17:15:00Z' }
  ]
  const parisPts = [
    { lat: 48.8584, lng: 2.2945, altitudeM: 35, timestamp: '2025-07-02T14:15:00Z' },
    { lat: 48.8606, lng: 2.3125, altitudeM: 34, timestamp: '2025-07-02T15:00:00Z' },
    { lat: 48.8610, lng: 2.3358, altitudeM: 36, timestamp: '2025-07-02T16:00:00Z' },
    { lat: 48.8530, lng: 2.3499, altitudeM: 38, timestamp: '2025-07-02T17:20:00Z' }
  ]
  const westLakePts = [
    { lat: 30.2591, lng: 120.1518, altitudeM: 22, timestamp: '2023-04-04T08:10:00Z' },
    { lat: 30.2512, lng: 120.1404, altitudeM: 21, timestamp: '2023-04-04T09:00:00Z' },
    { lat: 30.2368, lng: 120.1389, altitudeM: 23, timestamp: '2023-04-04T10:15:00Z' },
    { lat: 30.2314, lng: 120.1486, altitudeM: 28, timestamp: '2023-04-04T11:30:00Z' }
  ]

  const tracks: TrackSegment[] = [
    {
      id: 'track-kyoto-cherry',
      name: '京都清水寺至鸭川赏樱漫步 · Kyoto Cherry Walk',
      startedAt: kyotoPts[0].timestamp!,
      endedAt: kyotoPts[kyotoPts.length - 1].timestamp!,
      source: 'demo',
      points: kyotoPts,
      distanceKm: computePathDistanceKm(kyotoPts),
      countryCodes: ['JP'],
      cityIds: ['jp-kyoto']
    },
    {
      id: 'track-paris-seine',
      name: '巴黎塞纳河左岸暮色徒步 · Paris Seine Walk',
      startedAt: parisPts[0].timestamp!,
      endedAt: parisPts[parisPts.length - 1].timestamp!,
      source: 'demo',
      points: parisPts,
      distanceKm: computePathDistanceKm(parisPts),
      countryCodes: ['FR'],
      cityIds: ['fr-paris']
    },
    {
      id: 'track-hangzhou-westlake',
      name: '杭州西湖断桥至苏堤春晓 · West Lake Loop',
      startedAt: westLakePts[0].timestamp!,
      endedAt: westLakePts[westLakePts.length - 1].timestamp!,
      source: 'demo',
      points: westLakePts,
      distanceKm: computePathDistanceKm(westLakePts),
      countryCodes: ['CN'],
      cityIds: ['cn-hangzhou']
    }
  ]
  base.tracks = tracks
  base.trips = discoverTrips(visits, base.profile.homeCoords)

  // Custom Commemorative Stamps
  base.passport.customStamps = [
    {
      id: 'cstamp-kyoto-sakura',
      title: '京都春樱初遇',
      subtitle: 'KYOTO SAKURA 2025',
      date: '2025-03-29',
      locationLabel: '清水寺 · Kiyomizu-dera',
      shape: 'round',
      colorHex: '#C83E2B',
      iconKey: 'flower',
      createdAt: '2025-03-29T18:00:00Z'
    },
    {
      id: 'cstamp-tekapo-stars',
      title: '南十字星夜',
      subtitle: 'DARK SKY RESERVE',
      date: '2025-12-10',
      locationLabel: 'Lake Tekapo, NZ',
      shape: 'octagonal',
      colorHex: '#2B6CB0',
      iconKey: 'sparkles',
      createdAt: '2025-12-10T23:30:00Z'
    }
  ]

  // 5 Realistic Sample Visas (Schengen, US, Japan, UK, Australia)
  const [frM1, frM2] = makeMrvA('FRA', 'LIN', 'XINGYE', 'FRA250891', 'CHN', '930618', 'F', '270615')
  const [usM1, usM2] = makeMrvA('USA', 'LIN', 'XINGYE', 'K94820175', 'CHN', '930618', 'F', '340820')
  const [jpM1, jpM2] = makeMrvA('JPN', 'LIN', 'XINGYE', 'JP8831042', 'CHN', '930618', 'F', '300310')

  const visas: VisaVaultItem[] = [
    {
      id: 'visa-schengen-fr',
      countryCode: 'FR',
      cardStyle: 'schengen',
      title: '法国申根多次旅游签 · Schengen France (C)',
      category: 'tourist',
      entryType: 'multiple',
      issueDate: '2025-06-15',
      expiryDate: '2027-06-15',
      maxStayDays: 90,
      isSchengen: true,
      entriesUsed: 1,
      stays: [
        { id: 'stay-eu-1', entryDate: '2025-07-02', exitDate: '2025-07-19', countryCode: 'FR', port: 'CDG Paris' },
        { id: 'stay-eu-2', entryDate: '2026-10-01', exitDate: '2026-10-18', countryCode: 'CH', port: 'ZRH Zurich' }
      ],
      createdAt: '2025-06-16T08:00:00Z',
      updatedAt: '2026-10-20T08:00:00Z',
      sensitive: {
        visaNumber: 'FRA250891',
        passportNumber: 'EJ4920813',
        controlNumber: 'TLS-SH-2025-0891',
        holderName: 'LIN XINGYE',
        issuingPost: 'Consulat Général de France à Shanghai',
        mrzLine1: frM1,
        mrzLine2: frM2,
        notes: '两年多次 C 类申根签，每 180 天累计停留不超过 90 天'
      }
    },
    {
      id: 'visa-us-b1b2',
      countryCode: 'US',
      cardStyle: 'us',
      title: '美国十年 B1/B2 访客签证 · US B1/B2 (10-Yr)',
      category: 'tourist',
      entryType: 'multiple',
      issueDate: '2024-08-20',
      expiryDate: '2034-08-20',
      maxStayDays: 180,
      isSchengen: false,
      entriesUsed: 1,
      stays: [
        { id: 'stay-us-1', entryDate: '2025-09-28', exitDate: '2025-10-06', countryCode: 'US', port: 'SFO' }
      ],
      createdAt: '2024-08-21T08:00:00Z',
      updatedAt: '2025-10-07T08:00:00Z',
      sensitive: {
        visaNumber: 'K94820175',
        passportNumber: 'EJ4920813',
        controlNumber: '20242310894120',
        holderName: 'LIN XINGYE',
        issuingPost: 'U.S. Consulate General Shanghai',
        mrzLine1: usM1,
        mrzLine2: usM2,
        notes: '出发前记得每两年更新 EVUS 登记'
      }
    },
    {
      id: 'visa-jp-5yr',
      countryCode: 'JP',
      cardStyle: 'jp',
      title: '日本五年多次往返签 · Japan 5-Year Multiple',
      category: 'tourist',
      entryType: 'multiple',
      issueDate: '2025-03-10',
      expiryDate: '2030-03-10',
      maxStayDays: 90,
      isSchengen: false,
      entriesUsed: 1,
      stays: [
        { id: 'stay-jp-1', entryDate: '2025-03-29', exitDate: '2025-04-05', countryCode: 'JP', port: 'KIX' }
      ],
      createdAt: '2025-03-11T08:00:00Z',
      updatedAt: '2025-04-06T08:00:00Z',
      sensitive: {
        visaNumber: 'JP8831042',
        passportNumber: 'EJ4920813',
        holderName: 'LIN XINGYE',
        issuingPost: 'Consulate-General of Japan in Shanghai',
        mrzLine1: jpM1,
        mrzLine2: jpM2,
        notes: '单次最长停留 90 天，全年累计不超过 180 天'
      }
    },
    {
      id: 'visa-uk-2yr',
      countryCode: 'GB',
      cardStyle: 'uk',
      title: '英国两年标准访客签 · UK Standard Visitor (2-Yr)',
      category: 'tourist',
      entryType: 'multiple',
      issueDate: '2025-01-10',
      expiryDate: '2027-01-10',
      maxStayDays: 180,
      isSchengen: false,
      entriesUsed: 0,
      stays: [],
      createdAt: '2025-01-12T08:00:00Z',
      updatedAt: '2025-01-12T08:00:00Z',
      sensitive: {
        visaNumber: 'GBR771029',
        passportNumber: 'EJ4920813',
        holderName: 'LIN XINGYE',
        issuingPost: 'UKVI Beijing Decision Centre',
        notes: '计划春季前往苏格兰高地与天空岛'
      }
    },
    {
      id: 'visa-au-e600',
      countryCode: 'AU',
      cardStyle: 'au_nz',
      title: '澳大利亚三年多次电子签 · Australia Subclass 600',
      category: 'evisa',
      entryType: 'multiple',
      issueDate: '2025-11-01',
      expiryDate: '2028-11-01',
      maxStayDays: 90,
      isSchengen: false,
      entriesUsed: 0,
      stays: [],
      createdAt: '2025-11-02T08:00:00Z',
      updatedAt: '2025-11-02T08:00:00Z',
      sensitive: {
        visaNumber: 'AU600984120',
        passportNumber: 'EJ4920813',
        controlNumber: 'EGN-2025-AU600',
        holderName: 'LIN XINGYE',
        issuingPost: 'Department of Home Affairs (Online)',
        notes: '无贴纸电子批签，已关联护照号'
      }
    }
  ]
  base.visaVault.records = visas

  // Manual Must-Visit Check-ins to reach 42 lit Must-Visit spots cleanly alongside auto-lit visits!
  const manualSpotIds = [
    'cn-003', 'cn-004', 'cn-008', 'cn-012', 'cn-021', 'cn-027',
    'cn-030', 'cn-032', 'cn-047', 'cn-081', 'cn-097', 'world-097'
  ]
  for (const spotId of manualSpotIds) {
    if (MUST_VISIT_BY_ID.has(spotId)) {
      base.mustVisit.checkins[spotId] = {
        spotId,
        visitedAt: '2024-08-18',
        note: '在黄金时刻驻足良久，风与云都恰到好处。',
        photoIds: [],
        manual: true
      }
    }
  }
  base.mustVisit.wishlistIds = ['cn-019', 'cn-034', 'cn-041', 'world-021', 'world-046', 'world-051', 'world-052', 'world-073', 'world-074']
  base.mustVisit.lastSeenLitIds = ['cn-001', 'cn-002', 'cn-005', 'cn-006', 'world-001', 'world-002']

  // 2 Parallel Footprint Friends with REAL Brushed-Past, Same-Day-City & Cross-Time-Same-Place overlaps!
  const friend1Snap = createEmptySnapshot({ displayName: '林栖 · LinQi' })
  friend1Snap.visits = [
    // Exact Brushed Past in Kyoto on 2025-03-29T16:xx (< 0.4 km apart!)
    v('f1-1', 'JP', undefined, 'jp-kyoto', '京都', '二年坂', 34.9968, 135.7816, '2025-03-29T16:35:00Z'),
    // Same Day Same City in Paris on 2025-07-02!
    v('f1-2', 'FR', undefined, 'fr-paris', '巴黎', '卢浮宫', 48.8606, 2.3376, '2025-07-02T10:00:00Z'),
    // Cross-Time Same Place in Lijiang & Queenstown
    v('f1-3', 'CN', 'YN', 'cn-lijiang', '丽江', '束河', 26.8790, 100.2280, '2023-11-10T14:00:00Z'),
    v('f1-4', 'NZ', undefined, 'nz-queenstown', '皇后镇', '湖滨', -45.0320, 168.6610, '2024-02-14T15:00:00Z')
  ]
  const friend1Card = buildParallelFootprintCard(friend1Snap, {
    alias: '林栖 · LinQi',
    nowIso: '2026-12-20T10:00:00Z'
  })

  const friend2Snap = createEmptySnapshot({ displayName: 'Alex · 星川' })
  friend2Snap.visits = [
    // Same Day Same City in Singapore on 2024-12-31 (New Year's Eve!)
    v('f2-1', 'SG', undefined, 'sg-singapore', '新加坡', '滨海湾', 1.2830, 103.8600, '2024-12-31T21:20:00Z'),
    // Cross-Time Same Place in San Francisco & Rome
    v('f2-2', 'US', undefined, 'us-sanfrancisco', '旧金山', '渔人码头', 37.8080, -122.4177, '2024-06-12T13:00:00Z'),
    v('f2-3', 'IT', undefined, 'it-rome', '罗马', '西班牙广场', 41.9057, 12.4823, '2023-09-05T16:00:00Z')
  ]
  const friend2Card = buildParallelFootprintCard(friend2Snap, {
    alias: 'Alex · 星川',
    nowIso: '2026-12-20T10:00:00Z'
  })

  const friends: FriendFootprintProfile[] = [
    {
      id: 'friend-linqi',
      alias: '林栖 · LinQi',
      note: '摄影搭档 · 曾在京都樱花季擦肩而过',
      accentColor: '#E5B95C',
      importedAt: '2026-11-12T09:00:00Z',
      card: friend1Card
    },
    {
      id: 'friend-alex',
      alias: 'Alex · 星川',
      note: '旧友 · 新加坡跨年同城共振',
      accentColor: '#4FD1C5',
      importedAt: '2026-12-01T14:30:00Z',
      card: friend2Card
    }
  ]
  base.friends = friends

  // Blind Box Sample Tickets (1 active wishlist destination, 1 arrived postmarked)
  base.blindBox = {
    drawsByDate: {},
    tickets: [
      {
        id: 'bbox-demo-active',
        drawnAt: '2026-11-20T09:00:00Z',
        targetType: 'must_visit',
        targetId: 'world-051',
        titleZh: '挪威特罗姆瑟与罗弗敦极光',
        titleEn: 'Tromsø & Lofoten Northern Lights',
        regionZh: '挪威·北极圈',
        regionEn: 'Arctic Norway',
        countryCode: 'NO',
        lat: 69.6492,
        lng: 18.9553,
        duration: 'long_7_plus',
        mood: 'adventure',
        reasonZh: '来自你的想去清单 · 持有有效申根签，说走就走 · 深入北极圈守候冬夜欧若拉',
        reasonEn: 'From your wishlist · Covered by your valid Schengen visa · Chase Arctic northern lights',
        itineraryZh: ['Day 1-2：抵达特罗姆瑟，乘坐山顶缆车守候首场极光', 'Day 3-5：南下罗弗敦群岛，探访峡湾红色木屋与雪峰'],
        itineraryEn: ['Days 1–2: Arrive in Tromsø and ride the Fjellheisen cable car for aurora views', 'Days 3–5: Journey through Lofoten fjords and snowy fishing villages'],
        activitiesZh: ['乘坐极地峡湾游船寻找座头鲸与白尾海雕', '在零光害海湾架起三脚架记录翠绿极光弧'],
        activitiesEn: ['Sail an Arctic fjord cruise spotting whales and sea eagles', 'Capture emerald aurora ribbons from a dark-sky fjord cove'],
        miniTaskZh: '在北极圈线旁为自己篆刻一枚专属极光印章',
        miniTaskEn: 'Craft a custom aurora stamp once you cross the Arctic Circle',
        status: 'active'
      },
      {
        id: 'bbox-demo-arrived',
        drawnAt: '2025-02-01T10:00:00Z',
        targetType: 'must_visit',
        targetId: 'world-002',
        titleZh: '京都清水寺与伏见稻荷',
        titleEn: 'Kiyomizu-dera, Kyoto',
        regionZh: '日本·京都',
        regionEn: 'Kyoto, Japan',
        countryCode: 'JP',
        lat: 34.9949,
        lng: 135.7850,
        duration: 'short_3_5',
        mood: 'culture',
        reasonZh: '持有日本五年多次签 · 樱花初绽时漫步千寺古都',
        reasonEn: 'Covered by your 5-year Japan visa · Stroll Kyoto temples in blossom season',
        itineraryZh: ['Day 1：清水寺与二年坂黄昏漫游', 'Day 2：鸭川晨跑与伏见稻荷千本鸟居'],
        itineraryEn: ['Day 1: Twilight walk along Kiyomizu-dera and Ninenzaka', 'Day 2: Morning stroll by Kamogawa and Fushimi Inari torii gates'],
        activitiesZh: ['清晨趁人潮未至漫步二年坂石阶', '寻访一间京都百年茶铺品抹茶和果子'],
        activitiesEn: ['Walk Ninenzaka stone lanes at dawn', 'Pause for whisked matcha at a heritage Kyoto teahouse'],
        miniTaskZh: '在京都记录一条完整步行轨迹点亮专属城市轨迹章',
        miniTaskEn: 'Record a walking track in Kyoto to embed in your city stamp',
        arrivedAt: '2025-03-29',
        status: 'arrived'
      }
    ]
  }

  return base
}
