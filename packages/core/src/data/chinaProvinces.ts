import type { ChinaProvinceInfo } from '../types'

/**
 * All 34 provincial-level divisions of China arranged on a directional 7x9 seal matrix
 * mirroring geographic orientation (North top, South bottom, West left, East right).
 */
export const CHINA_PROVINCES: readonly ChinaProvinceInfo[] = [
  // Row 0 — Far North & Northeast
  { code: 'NM', sealChar: '蒙', nameZh: '内蒙古', nameEn: 'Inner Mongolia', gridRow: 0, gridCol: 4, lat: 43.65, lng: 115.65, region: 'north' },
  { code: 'HL', sealChar: '黑', nameZh: '黑龙江', nameEn: 'Heilongjiang', gridRow: 0, gridCol: 7, lat: 47.86, lng: 127.76, region: 'northeast' },
  // Row 1 — Northwest & Northeast
  { code: 'XJ', sealChar: '新', nameZh: '新疆', nameEn: 'Xinjiang', gridRow: 1, gridCol: 0, lat: 41.11, lng: 85.24, region: 'northwest' },
  { code: 'GS', sealChar: '甘', nameZh: '甘肃', nameEn: 'Gansu', gridRow: 1, gridCol: 2, lat: 37.82, lng: 100.93, region: 'northwest' },
  { code: 'NX', sealChar: '宁', nameZh: '宁夏', nameEn: 'Ningxia', gridRow: 1, gridCol: 3, lat: 37.27, lng: 106.16, region: 'northwest' },
  { code: 'BJ', sealChar: '京', nameZh: '北京', nameEn: 'Beijing', gridRow: 1, gridCol: 5, lat: 39.90, lng: 116.41, region: 'north' },
  { code: 'TJ', sealChar: '津', nameZh: '天津', nameEn: 'Tianjin', gridRow: 1, gridCol: 6, lat: 39.08, lng: 117.20, region: 'north' },
  { code: 'JL', sealChar: '吉', nameZh: '吉林', nameEn: 'Jilin', gridRow: 1, gridCol: 7, lat: 43.66, lng: 126.19, region: 'northeast' },
  // Row 2 — Plateau & Yellow River Belt
  { code: 'QH', sealChar: '青', nameZh: '青海', nameEn: 'Qinghai', gridRow: 2, gridCol: 1, lat: 35.74, lng: 96.02, region: 'northwest' },
  { code: 'SN', sealChar: '陕', nameZh: '陕西', nameEn: 'Shaanxi', gridRow: 2, gridCol: 3, lat: 35.19, lng: 108.87, region: 'northwest' },
  { code: 'SX', sealChar: '晋', nameZh: '山西', nameEn: 'Shanxi', gridRow: 2, gridCol: 4, lat: 37.57, lng: 112.29, region: 'north' },
  { code: 'HE', sealChar: '冀', nameZh: '河北', nameEn: 'Hebei', gridRow: 2, gridCol: 5, lat: 38.04, lng: 114.51, region: 'north' },
  { code: 'SD', sealChar: '鲁', nameZh: '山东', nameEn: 'Shandong', gridRow: 2, gridCol: 6, lat: 36.34, lng: 118.14, region: 'east' },
  { code: 'LN', sealChar: '辽', nameZh: '辽宁', nameEn: 'Liaoning', gridRow: 2, gridCol: 7, lat: 41.29, lng: 122.60, region: 'northeast' },
  // Row 3 — Tibet, Basin & Yangtze Mid/Lower
  { code: 'XZ', sealChar: '藏', nameZh: '西藏', nameEn: 'Tibet', gridRow: 3, gridCol: 0, lat: 31.49, lng: 88.44, region: 'southwest' },
  { code: 'SC', sealChar: '川', nameZh: '四川', nameEn: 'Sichuan', gridRow: 3, gridCol: 2, lat: 30.61, lng: 102.71, region: 'southwest' },
  { code: 'CQ', sealChar: '渝', nameZh: '重庆', nameEn: 'Chongqing', gridRow: 3, gridCol: 3, lat: 29.56, lng: 106.55, region: 'southwest' },
  { code: 'HA', sealChar: '豫', nameZh: '河南', nameEn: 'Henan', gridRow: 3, gridCol: 4, lat: 33.88, lng: 113.61, region: 'central' },
  { code: 'AH', sealChar: '皖', nameZh: '安徽', nameEn: 'Anhui', gridRow: 3, gridCol: 5, lat: 31.82, lng: 117.22, region: 'east' },
  { code: 'JS', sealChar: '苏', nameZh: '江苏', nameEn: 'Jiangsu', gridRow: 3, gridCol: 6, lat: 32.97, lng: 119.45, region: 'east' },
  { code: 'SH', sealChar: '沪', nameZh: '上海', nameEn: 'Shanghai', gridRow: 3, gridCol: 7, lat: 31.23, lng: 121.47, region: 'east' },
  // Row 4 — Southwest, Central & Jiangnan
  { code: 'YN', sealChar: '云', nameZh: '云南', nameEn: 'Yunnan', gridRow: 4, gridCol: 1, lat: 24.97, lng: 101.48, region: 'southwest' },
  { code: 'GZ', sealChar: '贵', nameZh: '贵州', nameEn: 'Guizhou', gridRow: 4, gridCol: 2, lat: 26.81, lng: 106.87, region: 'southwest' },
  { code: 'HB', sealChar: '鄂', nameZh: '湖北', nameEn: 'Hubei', gridRow: 4, gridCol: 4, lat: 30.97, lng: 112.27, region: 'central' },
  { code: 'JX', sealChar: '赣', nameZh: '江西', nameEn: 'Jiangxi', gridRow: 4, gridCol: 5, lat: 27.61, lng: 115.72, region: 'east' },
  { code: 'ZJ', sealChar: '浙', nameZh: '浙江', nameEn: 'Zhejiang', gridRow: 4, gridCol: 6, lat: 29.18, lng: 120.09, region: 'east' },
  // Row 5 — Lingnan & Southeast Coast
  { code: 'GX', sealChar: '桂', nameZh: '广西', nameEn: 'Guangxi', gridRow: 5, gridCol: 2, lat: 23.82, lng: 108.78, region: 'south' },
  { code: 'HN', sealChar: '湘', nameZh: '湖南', nameEn: 'Hunan', gridRow: 5, gridCol: 3, lat: 27.61, lng: 111.70, region: 'central' },
  { code: 'GD', sealChar: '粤', nameZh: '广东', nameEn: 'Guangdong', gridRow: 5, gridCol: 4, lat: 23.34, lng: 113.42, region: 'south' },
  { code: 'FJ', sealChar: '闽', nameZh: '福建', nameEn: 'Fujian', gridRow: 5, gridCol: 6, lat: 26.07, lng: 117.98, region: 'east' },
  { code: 'TW', sealChar: '台', nameZh: '台湾', nameEn: 'Taiwan', gridRow: 5, gridCol: 7, lat: 23.69, lng: 120.96, region: 'hmt' },
  // Row 6 — Island & SARs
  { code: 'HI', sealChar: '琼', nameZh: '海南', nameEn: 'Hainan', gridRow: 6, gridCol: 3, lat: 19.19, lng: 109.74, region: 'south' },
  { code: 'MO', sealChar: '澳', nameZh: '澳门', nameEn: 'Macao', gridRow: 6, gridCol: 4, lat: 22.19, lng: 113.54, region: 'hmt' },
  { code: 'HK', sealChar: '港', nameZh: '香港', nameEn: 'Hong Kong', gridRow: 6, gridCol: 5, lat: 22.31, lng: 114.16, region: 'hmt' }
]

export const CHINA_PROVINCE_BY_CODE: ReadonlyMap<string, ChinaProvinceInfo> = new Map(
  CHINA_PROVINCES.map((p) => [p.code, p])
)
