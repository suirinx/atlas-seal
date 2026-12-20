import type { PassportNationalityCode, VisaFreePolicy, VisaFreeRule } from '../types'

type RuleTuple = [code: string, policy: VisaFreePolicy, maxDays: number, noteZh: string, noteEn: string]

function buildRules(tuples: readonly RuleTuple[]): readonly VisaFreeRule[] {
  return tuples.map(([destinationCode, policy, maxDays, noteZh, noteEn]) => ({
    destinationCode,
    policy,
    maxDays,
    noteZh,
    noteEn
  }))
}

const VF = (zh = '普通护照免签入境', en = 'Visa-free entry for ordinary passports'): [string, string] => [zh, en]
const VOA = (zh = '主要国际口岸支持落地签', en = 'Visa on arrival at major international ports'): [string, string] => [zh, en]
const ETA = (zh = '出行前在线申领电子旅行许可 (eTA)', en = 'Online Electronic Travel Authorization required prior to travel'): [string, string] => [zh, en]
const EVISA = (zh = '支持提前在线申请电子签证', en = 'Electronic visa available online before departure'): [string, string] => [zh, en]

const CN_RULES: readonly RuleTuple[] = [
  ['SG', 'visa_free', 30, '中新互免，入境前需填报 SGAC 电子入境卡', 'Mutual visa-free up to 30 days; submit SGAC before arrival'],
  ['MY', 'visa_free', 30, '中马互免，入境前需填报 MDAC 电子入境卡', 'Visa-free up to 30 days; submit MDAC online prior to arrival'],
  ['TH', 'visa_free', 30, '中泰永久互免，单次停留不超过 30 天', 'Permanent mutual visa-free stay up to 30 days'],
  ['AE', 'visa_free', 30, ...VF('互免签证，持有效期 6 个月以上护照直入', 'Mutual visa-free entry with 6+ months passport validity')],
  ['QA', 'visa_free', 30, ...VF()],
  ['MV', 'visa_free', 30, '互免 30 天，需提前填报 IMUGA 旅客申报', '30-day visa-free; complete IMUGA traveler declaration online'],
  ['GE', 'visa_free', 30, ...VF('中格互免，单次停留最多 30 天', 'Mutual visa-free up to 30 days')],
  ['KZ', 'visa_free', 30, ...VF('中哈互免，单次 30 天 / 180 天累计 90 天', '30 days per entry, max 90 days within 180 days')],
  ['UZ', 'visa_free', 30, ...VF('互免或 10-30 天旅游免签', 'Visa-free tourism entry up to 30 days')],
  ['AM', 'visa_free', 90, ...VF('中亚美尼亚互免，180 天内累计 90 天', 'Mutual visa-free up to 90 days in 180 days')],
  ['RS', 'visa_free', 30, ...VF('中塞互免，欧洲首个对中国普通护照免签国', 'Mutual visa-free stay up to 30 days')],
  ['BA', 'visa_free', 90, ...VF('180 天内累计可免签停留 90 天', 'Visa-free up to 90 days per 180-day period')],
  ['AL', 'visa_free', 90, ...VF('互免协议，单次停留最多 90 天', 'Mutual visa-free up to 90 days')],
  ['BY', 'visa_free', 30, ...VF()],
  ['MA', 'visa_free', 90, ...VF('对华单方面免签，停留最长 90 天', 'Unilateral visa-free entry up to 90 days')],
  ['TN', 'visa_free', 90, ...VF('需备妥机酒预订单', 'Visa-free entry; carry return ticket & hotel booking')],
  ['MU', 'visa_free', 60, ...VF()],
  ['SC', 'visa_free', 30, '免签入境，出发前在线提交旅行授权', 'Visa-free; complete online Travel Authorization prior to boarding'],
  ['FJ', 'visa_free', 30, ...VF()],
  ['WS', 'visa_free', 30, ...VF()],
  ['TO', 'visa_free', 30, ...VF()],
  ['BS', 'visa_free', 30, ...VF()],
  ['BB', 'visa_free', 30, ...VF()],
  ['GD', 'visa_free', 30, ...VF()],
  ['AG', 'visa_free', 30, ...VF()],
  ['DM', 'visa_free', 21, ...VF()],
  ['SR', 'visa_free', 30, ...VF()],
  ['EC', 'visa_free', 90, ...VF('行前请复核最新使馆入境政策', 'Check latest embassy entry notice before travel')],
  ['BN', 'visa_free', 14, ...VF()],
  ['IR', 'visa_free', 21, ...VF()],
  ['ID', 'voa', 30, ...VOA('支持雅加达/巴厘岛落地签或提前办理 e-VOA', 'VOA or online e-VOA at major Indonesian airports')],
  ['KH', 'voa', 30, ...VOA('支持机场落地签或电子签', 'VOA or e-Visa available')],
  ['LA', 'voa', 30, ...VOA()],
  ['NP', 'voa', 30, ...VOA('中国公民免签证费落地签', 'Gratis visa on arrival for Chinese nationals')],
  ['EG', 'voa', 30, ...VOA('开罗等主要机场支持落地签（需备现金与机酒单）', 'VOA at Cairo & major airports with hotel & return proof')],
  ['JO', 'voa', 30, ...VOA('购 Jordan Pass 可免落地签费', 'VOA available; fee waived with Jordan Pass')],
  ['TZ', 'voa', 90, ...VOA()],
  ['LK', 'eta', 30, ...ETA('支持在线申请电子旅行许可或落地办理', 'Online ETA available prior to departure')],
  ['KE', 'eta', 90, ...ETA('全员出行前须申请肯尼亚 eTA', 'Mandatory online eTA before departure')],
  ['TR', 'evisa', 30, ...EVISA('在线即批 30 天单次电子签', 'Instant online 30-day single-entry e-Visa')],
  ['VN', 'evisa', 90, ...EVISA('支持在线申办最长 90 天电子签', 'Online e-Visa available up to 90 days')],
  ['AU', 'evisa', 90, ...EVISA('在线申请 600 类别电子访客签证', 'Online Visitor Subclass 600 e-Visa')],
  ['NZ', 'evisa', 90, ...EVISA('在线申请新西兰电子访客签', 'Online New Zealand visitor e-Visa')],
  ['JP', 'evisa', 15, ...EVISA('符合条件可申办单次电子旅游签或多次贴纸签', 'Online single-entry e-Visa or multi-entry sticker visa')],
  ['KR', 'evisa', 30, '济州岛免签 30 天；本土需提前办理签证', 'Jeju Island visa-free 30 days; mainland requires visa']
]

const HIGH_MOBILITY_CORE: readonly string[] = [
  'FR', 'DE', 'IT', 'ES', 'PT', 'CH', 'AT', 'NL', 'BE', 'LU', 'DK', 'NO', 'SE', 'FI', 'IS',
  'PL', 'CZ', 'SK', 'HU', 'GR', 'HR', 'SI', 'RO', 'BG', 'EE', 'LV', 'LT', 'MT', 'IE', 'GB',
  'JP', 'KR', 'SG', 'MY', 'TH', 'ID', 'PH', 'HK', 'MO', 'TW', 'AE', 'QA', 'IL', 'GE', 'TR',
  'MX', 'CR', 'PA', 'BR', 'AR', 'CL', 'PE', 'CO', 'UY', 'EC', 'MA', 'ZA', 'MU', 'SC', 'FJ', 'NZ'
]

/** All 27 EU member states plus EEA/EFTA Schengen freedom-of-movement states (CH, IS, LI, NO). */
const EU_FREEDOM_OF_MOVEMENT_CODES: readonly string[] = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH', 'IS', 'LI', 'NO'
]

function buildHighMobilityRules(
  passport: PassportNationalityCode,
  extras: readonly RuleTuple[],
  exclude: ReadonlySet<string> = new Set()
): readonly VisaFreeRule[] {
  const base: RuleTuple[] = HIGH_MOBILITY_CORE.filter((code) => code !== passport && !exclude.has(code)).map((code) => {
    const days = code === 'GB' ? 180 : code === 'TH' || code === 'SG' || code === 'ID' || code === 'PH' ? 30 : 90
    return [code, 'visa_free', days, ...VF()]
  })
  return buildRules([...base, ...extras])
}

export const VISA_FREE_RULES: Record<PassportNationalityCode, readonly VisaFreeRule[]> = {
  CN: buildRules(CN_RULES),
  HK: buildHighMobilityRules('HK', [
    ['CN', 'visa_free', 180, '持回乡证自由往来中国内地', 'Entry to Mainland China via Home Return Permit'],
    ['CA', 'eta', 180, ...ETA()],
    ['AU', 'eta', 90, ...ETA()],
    ['NZ', 'eta', 90, ...ETA('需提前在线申领 NZeTA', 'Online NZeTA required before travel')],
    ['GB', 'eta', 180, ...ETA('持特区护照免签赴英前需申领 UK ETA', 'UK ETA required prior to visa-free entry')],
    ['RU', 'visa_free', 14, ...VF()],
    ['VN', 'evisa', 90, ...EVISA()],
    ['IN', 'evisa', 30, ...EVISA()],
    ['US', 'evisa', 180, '需提前办理 B1/B2 签证', 'B1/B2 visa required prior to arrival']
  ], new Set(['GB', 'NZ'])),
  MO: buildHighMobilityRules('MO', [
    ['CN', 'visa_free', 180, '持回乡证自由往来中国内地', 'Entry to Mainland China via Home Return Permit'],
    ['GB', 'eta', 180, ...ETA()],
    ['NZ', 'eta', 90, ...ETA()],
    ['RU', 'visa_free', 30, ...VF()],
    ['AU', 'evisa', 90, ...EVISA()],
    ['VN', 'evisa', 90, ...EVISA()],
    ['IN', 'evisa', 30, ...EVISA()]
  ], new Set(['GB', 'NZ'])),
  TW: buildHighMobilityRules('TW', [
    ['CN', 'visa_free', 180, '持台胞证自由往来中国内地', 'Entry to Mainland China via Mainland Travel Permit'],
    ['US', 'eta', 90, ...ETA('符合免签计划可在线申领 ESTA', 'Eligible for US ESTA under Visa Waiver Program')],
    ['CA', 'eta', 180, ...ETA()],
    ['AU', 'eta', 90, ...ETA()],
    ['NZ', 'eta', 90, ...ETA()],
    ['GB', 'eta', 180, ...ETA()],
    ['VN', 'evisa', 90, ...EVISA()]
  ], new Set(['GB', 'NZ'])),
  US: buildHighMobilityRules('US', [
    ['CA', 'visa_free', 180, ...VF()],
    ['CN', 'visa_free', 10, '支持 240 小时过境免签或旅游签证入境', '240-hour visa-free transit or tourist visa'],
    ['AU', 'eta', 90, ...ETA('出行前通过官方应用申领 ETA', 'Apply via official Australian ETA app')],
    ['NZ', 'eta', 90, ...ETA('出行前在线申领 NZeTA', 'Online NZeTA required before departure')],
    ['GB', 'eta', 180, ...ETA('需提前在线申领 UK ETA', 'UK ETA required before travel')],
    ['VN', 'evisa', 90, ...EVISA()],
    ['IN', 'evisa', 30, ...EVISA()],
    ['EG', 'voa', 30, ...VOA()],
    ['JO', 'voa', 30, ...VOA()],
    ['KH', 'voa', 30, ...VOA()]
  ], new Set(['GB', 'NZ'])),
  JP: buildHighMobilityRules('JP', [
    ['CN', 'visa_free', 30, ...VF('对中国普通护照单方面免签停留最长 30 天', 'Unilateral visa-free entry to China up to 30 days')],
    ['US', 'eta', 90, ...ETA('出行前申领美国 ESTA', 'US ESTA required prior to boarding')],
    ['CA', 'eta', 180, ...ETA()],
    ['AU', 'eta', 90, ...ETA()],
    ['NZ', 'eta', 90, ...ETA()],
    ['GB', 'eta', 180, ...ETA()],
    ['VN', 'visa_free', 45, ...VF()],
    ['IN', 'voa', 30, ...VOA()],
    ['EG', 'voa', 30, ...VOA()],
    ['JO', 'voa', 30, ...VOA()]
  ], new Set(['GB', 'NZ'])),
  KR: buildHighMobilityRules('KR', [
    ['CN', 'visa_free', 30, ...VF('对中国单方面免签停留最长 30 天', 'Unilateral visa-free entry to China up to 30 days')],
    ['US', 'eta', 90, ...ETA('符合免签计划，出行前在线申领美国 ESTA', 'US ESTA required prior to boarding under Visa Waiver Program')],
    ['CA', 'eta', 180, ...ETA('乘机赴加前在线申领加拿大 eTA', 'Online Canada eTA required prior to air arrival')],
    ['AU', 'eta', 90, ...ETA('出行前通过官方应用申领澳大利亚 ETA', 'Apply via official Australian ETA app before travel')],
    ['NZ', 'eta', 90, ...ETA('出行前在线申领 NZeTA', 'Online NZeTA required before departure')],
    ['GB', 'eta', 180, ...ETA('赴英免签前需在线申领 UK ETA', 'UK ETA required prior to visa-free entry')],
    ['VN', 'visa_free', 45, ...VF('韩国普通护照免签停留最长 45 天', 'Visa-free entry to Vietnam up to 45 days')],
    ['RU', 'visa_free', 60, ...VF('韩俄互免，单次停留最长 60 天', 'Mutual visa-free stay up to 60 days')],
    ['IN', 'voa', 30, ...VOA('主要国际机场支持落地签或提前办理电子签', 'VOA or e-Visa available at major international airports')],
    ['EG', 'voa', 30, ...VOA()],
    ['JO', 'voa', 30, ...VOA()],
    ['KH', 'voa', 30, ...VOA()],
    ['LA', 'visa_free', 30, ...VF()]
  ], new Set(['GB', 'NZ'])),
  EU: buildHighMobilityRules(
    'EU',
    [
      ...EU_FREEDOM_OF_MOVEMENT_CODES.map(
        (code): RuleTuple => [
          code,
          'visa_free',
          365,
          '欧盟/申根区公民自由迁徙与免签通行',
          'EU/EEA & Schengen freedom of movement'
        ]
      ),
      ['CN', 'visa_free', 30, ...VF('大多数欧盟成员国享对华单方面免签最长 30 天（以具体成员国最新公告为准）', 'Unilateral 30-day visa-free entry to China for most EU member states (verify member-state notice)')],
      ['US', 'eta', 90, ...ETA('符合免签计划成员国出行前在线申领美国 ESTA', 'US ESTA required prior to departure for VWP-eligible EU passports')],
      ['CA', 'eta', 180, ...ETA('乘机赴加前在线申领加拿大 eTA', 'Online Canada eTA required prior to air arrival')],
      ['AU', 'eta', 90, ...ETA('出行前在线免费申领澳大利亚 eVisitor (651) 或 ETA', 'Online Australian eVisitor (subclass 651) or ETA required prior to travel')],
      ['NZ', 'eta', 90, ...ETA('出行前在线申领 NZeTA', 'Online NZeTA required before departure')],
      ['GB', 'eta', 180, ...ETA('赴英免签前需在线申领 UK ETA', 'UK ETA required prior to visa-free entry')],
      ['VN', 'visa_free', 45, ...VF('主要欧盟成员国享最长 45 天免签，其余成员国支持 90 天电子签', 'Up to 45 days visa-free for major EU states; 90-day e-Visa across the EU')],
      ['IN', 'evisa', 30, ...EVISA()],
      ['EG', 'voa', 30, ...VOA()],
      ['JO', 'voa', 30, ...VOA()],
      ['KH', 'voa', 30, ...VOA()],
      ['LA', 'voa', 30, ...VOA()],
      ['LK', 'eta', 30, ...ETA()],
      ['KE', 'eta', 90, ...ETA()]
    ],
    new Set(['GB', 'NZ', ...EU_FREEDOM_OF_MOVEMENT_CODES])
  ),
  SG: buildHighMobilityRules('SG', [
    ['CN', 'visa_free', 30, ...VF('中新互免，单次停留最长 30 天', 'Mutual visa-free entry up to 30 days')],
    ['US', 'eta', 90, ...ETA('出行前申领美国 ESTA', 'US ESTA required before departure')],
    ['CA', 'eta', 180, ...ETA()],
    ['AU', 'eta', 90, ...ETA()],
    ['NZ', 'eta', 90, ...ETA()],
    ['GB', 'eta', 180, ...ETA()],
    ['VN', 'visa_free', 30, ...VF()],
    ['KH', 'visa_free', 30, ...VF()],
    ['LA', 'visa_free', 30, ...VF()],
    ['IN', 'evisa', 30, ...EVISA()],
    ['EG', 'voa', 30, ...VOA()]
  ], new Set(['GB', 'NZ'])),
  MY: buildHighMobilityRules('MY', [
    ['CN', 'visa_free', 30, ...VF('中马互免，单次停留最长 30 天', 'Mutual visa-free entry up to 30 days')],
    ['AU', 'eta', 90, ...ETA()],
    ['NZ', 'eta', 90, ...ETA()],
    ['GB', 'eta', 180, ...ETA()],
    ['VN', 'visa_free', 30, ...VF()],
    ['KH', 'visa_free', 30, ...VF()],
    ['LA', 'visa_free', 30, ...VF()],
    ['IN', 'evisa', 30, ...EVISA()],
    ['EG', 'voa', 30, ...VOA()]
  ], new Set(['GB', 'NZ']))
}

export const SUPPORTED_PASSPORT_NATIONALITIES: readonly {
  code: PassportNationalityCode
  nameZh: string
  nameEn: string
}[] = [
  { code: 'CN', nameZh: '中国大陆护照', nameEn: 'China (Mainland)' },
  { code: 'HK', nameZh: '中国香港特区护照', nameEn: 'Hong Kong SAR' },
  { code: 'MO', nameZh: '中国澳门特区护照', nameEn: 'Macao SAR' },
  { code: 'TW', nameZh: '中国台湾护照', nameEn: 'Taiwan, China' },
  { code: 'US', nameZh: '美国护照', nameEn: 'United States' },
  { code: 'JP', nameZh: '日本护照', nameEn: 'Japan' },
  { code: 'KR', nameZh: '韩国护照', nameEn: 'South Korea' },
  { code: 'EU', nameZh: '欧盟护照（统一）', nameEn: 'European Union (EU)' },
  { code: 'SG', nameZh: '新加坡护照', nameEn: 'Singapore' },
  { code: 'MY', nameZh: '马来西亚护照', nameEn: 'Malaysia' }
]
