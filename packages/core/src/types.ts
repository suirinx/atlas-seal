export const CURRENT_SNAPSHOT_SCHEMA_VERSION = 1 as const
export const ATLAS_SEAL_APP_ID = 'app.atlasseal' as const

export type AppLocale = 'zh-CN' | 'en-US'
export type AppTheme = 'nocturne' | 'parchment'

export type PassportCoverTheme = 'burgundy' | 'navy' | 'emerald' | 'obsidian'
export type StampCeremonyStyle = 'classic_press' | 'cinnabar_seal' | 'roller_date' | 'gold_foil'
export type StampShape = 'rect' | 'round' | 'oval' | 'octagonal' | 'shield' | 'diamond'

export type ContinentCode = 'AS' | 'EU' | 'NA' | 'SA' | 'AF' | 'OC' | 'AN'
export type PassportNationalityCode = 'CN' | 'HK' | 'MO' | 'TW' | 'US' | 'JP' | 'KR' | 'EU' | 'SG' | 'MY'

export type MustVisitGroup = 'china' | 'world'
export type MustVisitCategory =
  | 'heritage'
  | 'mountain'
  | 'water'
  | 'island'
  | 'desert'
  | 'cityscape'
  | 'culture'
  | 'wildlife'
  | 'aurora'
  | 'architecture'

export interface LocalizedText {
  zh: string
  en: string
}

export interface GeoPoint {
  lat: number
  lng: number
  altitudeM?: number
  timestamp?: string
}

export interface PrivacyZone {
  id: string
  label: string
  kind: 'home' | 'work' | 'school' | 'custom'
  lat: number
  lng: number
  /** User-configured radius in km; Parallel Footprints always enforces at least 2.0 km. */
  radiusKm: number
  createdAt: string
}

export interface UserProfile {
  displayName: string
  motto: string
  /** ISO-3166-1 alpha-2 country code (e.g. 'CN'). Excluded from foreign entry/exit stamps. */
  homeCountryCode: string
  homeCity: string
  homeCoords?: { lat: number; lng: number }
  passportNationality: PassportNationalityCode
  /** Optional user-edited Passport archive number displayed on the Passport bio page. */
  passportArchiveNo?: string
  /** ISO YYYY-MM-DD passport expiry date used for 180-day warning alerts. */
  passportExpiryDate?: string
  locale: AppLocale
  theme: AppTheme
  privacyMode: boolean
  passportCover: PassportCoverTheme
  ceremonyStyle: StampCeremonyStyle
  avatarAccent: string
  createdAt: string
  updatedAt: string
}

export type VisitSource = 'manual' | 'exif' | 'gpx' | 'csv' | 'gps_session' | 'demo'

export interface PlaceVisit {
  id: string
  countryCode: string
  provinceCode?: string
  cityId?: string
  cityName: string
  placeName?: string
  lat: number
  lng: number
  altitudeM?: number
  /** ISO timestamp or YYYY-MM-DD */
  arrivedAt: string
  departedAt?: string
  source: VisitSource
  portOfEntry?: string
  isHistoricalBackfill?: boolean
  notes?: string
  photoIds: string[]
  tripId?: string
}

export interface TrackSegment {
  id: string
  name: string
  startedAt: string
  endedAt: string
  source: 'gpx' | 'csv' | 'gps_session' | 'demo'
  points: GeoPoint[]
  distanceKm: number
  countryCodes: string[]
  cityIds: string[]
  tripId?: string
}

export interface Trip {
  id: string
  title: string
  startedAt: string
  endedAt: string
  countryCodes: string[]
  cityIds: string[]
  visitIds: string[]
  trackIds: string[]
  distanceKm: number
  notes?: string
  coverPhotoId?: string
  postcardCapsuleDate?: string
  postcardMessage?: string
  autoDiscovered: boolean
}

export interface CustomStamp {
  id: string
  title: string
  subtitle?: string
  date: string
  locationLabel?: string
  shape: StampShape
  colorHex: string
  iconKey: string
  createdAt: string
}

export interface PassportState {
  coverTheme: PassportCoverTheme
  ceremonyStyle: StampCeremonyStyle
  customStamps: CustomStamp[]
  pinnedStampIds: string[]
  /** Backfilled or ceremony-stamped custom dates keyed by stamp target ID. */
  stampedDatesByTargetId: Record<string, string>
}

export interface EncryptedPayloadBlob {
  alg: 'AES-256-GCM'
  ivBase64: string
  ciphertextBase64: string
}

export type VisaCardStyle = 'us' | 'schengen' | 'jp' | 'uk' | 'ca' | 'au_nz' | 'kr' | 'generic'
export type VisaEntryType = 'single' | 'double' | 'multiple'
export type VisaCategory =
  | 'tourist'
  | 'business'
  | 'student'
  | 'work'
  | 'transit'
  | 'residence'
  | 'evisa'
  | 'other'

export interface VisaSensitivePayload {
  visaNumber: string
  passportNumber: string
  controlNumber?: string
  holderName: string
  issuingPost?: string
  mrzLine1?: string
  mrzLine2?: string
  notes?: string
}

export interface VisaStayRecord {
  id: string
  entryDate: string // YYYY-MM-DD
  exitDate: string // YYYY-MM-DD
  countryCode?: string
  port?: string
}

export type VisaAttachmentMimeType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'

export interface VisaAttachmentMeta {
  mediaId: string
  fileName: string
  mimeType: VisaAttachmentMimeType
  sizeBytes: number
  uploadedAt: string
  encrypted?: {
    alg: 'AES-256-GCM'
    ivBase64: string
  }
}

export interface VisaVaultItem {
  id: string
  countryCode: string
  cardStyle: VisaCardStyle
  title: string
  category: VisaCategory
  entryType: VisaEntryType
  issueDate: string // YYYY-MM-DD
  expiryDate: string // YYYY-MM-DD
  maxStayDays?: number
  isSchengen: boolean
  entriesUsed: number
  stays: VisaStayRecord[]
  photoId?: string
  attachment?: VisaAttachmentMeta
  createdAt: string
  updatedAt: string
  /** Plaintext sensitive payload present ONLY when visaVault.pinEnabled === false. */
  sensitive?: VisaSensitivePayload
  /** Encrypted sensitive payload present when visaVault.pinEnabled === true. */
  encryptedSensitive?: EncryptedPayloadBlob
}

export interface VisaVaultMeta {
  pinEnabled: boolean
  pinSaltBase64?: string
  pinIterations?: number
  wrappedDekByPin?: EncryptedPayloadBlob
  recoverySaltBase64?: string
  wrappedDekByRecovery?: EncryptedPayloadBlob
}

export interface VisaVaultState extends VisaVaultMeta {
  records: VisaVaultItem[]
}

export interface MustVisitCheckin {
  spotId: string
  visitedAt: string
  note?: string
  photoIds: string[]
  manual: boolean
}

export interface CustomMustVisitSpot {
  id: string
  nameZh: string
  nameEn: string
  regionZh: string
  regionEn: string
  countryCode: string
  lat: number
  lng: number
  radiusKm: number
  category: MustVisitCategory
  descriptionZh: string
  descriptionEn: string
  bestSeasonZh: string
  bestSeasonEn: string
  photoId?: string
  createdAt: string
}

export interface MustVisitState {
  checkins: Record<string, MustVisitCheckin>
  wishlistIds: string[]
  customSpots: CustomMustVisitSpot[]
  lastSeenLitIds: string[]
}

export interface ParallelDailyCell {
  /** ISO YYYY-MM-DD */
  date: string
  /** Quantized ~20km latitude grid index */
  latCell: number
  /** Quantized ~20km longitude grid index */
  lngCell: number
  /** Quantized cell center latitude (never exact GPS) */
  centerLat: number
  /** Quantized cell center longitude (never exact GPS) */
  centerLng: number
  countryCode?: string
  cityId?: string
}

export interface ParallelHourlyCell {
  /** ISO YYYY-MM-DDTHH */
  hourKey: string
  /** Quantized ~1km latitude grid index */
  latCell: number
  /** Quantized ~1km longitude grid index */
  lngCell: number
  /** Quantized cell center latitude */
  centerLat: number
  /** Quantized cell center longitude */
  centerLng: number
}

export interface ParallelPrivacyAudit {
  totalSourcePoints: number
  excludedPrivacyZonePoints: number
  dailyCellCount: number
  hourlyCellCount: number
  excludedZoneCount: number
  exclusionRadiusKm: number
  strippedPlaceNames: boolean
  strippedExactCoordinates: boolean
  strippedPhotos: boolean
}

export interface ParallelFootprintCard {
  formatVersion: 1
  cardId: string
  alias: string
  generatedAt: string
  rangeDays: number | null
  dailyCells: ParallelDailyCell[]
  hourlyCells: ParallelHourlyCell[]
  privacyAudit: ParallelPrivacyAudit
}

export interface FriendFootprintProfile {
  id: string
  alias: string
  note?: string
  accentColor: string
  importedAt: string
  card: ParallelFootprintCard
}

export type BlindBoxDuration = 'weekend' | 'short_3_5' | 'long_7_plus'
export type BlindBoxMood = 'culture' | 'nature' | 'food' | 'healing' | 'adventure'

export interface BlindBoxTicket {
  id: string
  drawnAt: string
  targetType: 'must_visit' | 'city'
  targetId: string
  titleZh: string
  titleEn: string
  regionZh: string
  regionEn: string
  countryCode: string
  lat: number
  lng: number
  duration: BlindBoxDuration
  mood: BlindBoxMood
  reasonZh: string
  reasonEn: string
  itineraryZh: string[]
  itineraryEn: string[]
  activitiesZh: [string, string]
  activitiesEn: [string, string]
  miniTaskZh: string
  miniTaskEn: string
  arrivedAt?: string
  status: 'active' | 'arrived' | 'archived'
}

export interface BlindBoxState {
  tickets: BlindBoxTicket[]
  /** Number of draws used per YYYY-MM-DD date (hard cap 3/day). */
  drawsByDate: Record<string, number>
}

export interface MediaAssetMeta {
  id: string
  sha256: string
  mimeType: string
  byteLength: number
  width: number
  height: number
  createdAt: string
  caption?: string
}

export interface AtlasSealSnapshot {
  schemaVersion: typeof CURRENT_SNAPSHOT_SCHEMA_VERSION
  appId: typeof ATLAS_SEAL_APP_ID
  updatedAt: string
  profile: UserProfile
  privacyZones: PrivacyZone[]
  visits: PlaceVisit[]
  tracks: TrackSegment[]
  trips: Trip[]
  passport: PassportState
  visaVault: VisaVaultState
  mustVisit: MustVisitState
  friends: FriendFootprintProfile[]
  blindBox: BlindBoxState
  mediaMeta: Record<string, MediaAssetMeta>
}

export interface ArchiveDataSummary {
  countries: number
  provinces: number
  cities: number
  visits: number
  trips: number
  stamps: number
  customStamps: number
  visas: number
  visaPinEnabled: boolean
  mustVisitLit: number
  friends: number
  photosCount: number
}

/* ========================= Curated Catalog Types ========================= */

export interface ChinaProvinceInfo {
  code: string
  sealChar: string
  nameZh: string
  nameEn: string
  gridRow: number
  gridCol: number
  lat: number
  lng: number
  region: 'north' | 'northeast' | 'east' | 'central' | 'south' | 'southwest' | 'northwest' | 'hmt'
}

export interface CountryInfo {
  code: string
  continent: ContinentCode
  nameZh: string
  nameEn: string
  nativeStampName: string
  stampShape: StampShape
  stampColor: string
  isSchengen: boolean
  lat: number
  lng: number
}

export interface CityInfo {
  id: string
  nameZh: string
  nameEn: string
  taglineZh: string
  taglineEn: string
  countryCode: string
  provinceCode?: string
  lat: number
  lng: number
  motifKey: string
  moods: BlindBoxMood[]
}

export type ComboStampStyle = 'seal' | 'route' | 'tag'

export interface ComboStampSet {
  id: string
  nameZh: string
  nameEn: string
  subtitleZh: string
  subtitleEn: string
  style: ComboStampStyle
  accentColor: string
  requiredType: 'city' | 'province' | 'country'
  requiredIds: string[]
  minCountToUnlock: number
}

export interface MustVisitSpot {
  id: string
  group: MustVisitGroup
  nameZh: string
  nameEn: string
  regionZh: string
  regionEn: string
  countryCode: string
  provinceCode?: string
  continent: ContinentCode
  category: MustVisitCategory
  lat: number
  lng: number
  radiusKm: number
  descriptionZh: string
  descriptionEn: string
  bestSeasonZh: string
  bestSeasonEn: string
  photoPath: string
  wikiTitle: string
}

export interface MustVisitManifestEntry {
  id: string
  group: MustVisitGroup
  nameZh: string
  nameEn: string
  wikiTitle: string
  photoFile: string
}

export type VisaFreePolicy = 'visa_free' | 'voa' | 'eta' | 'evisa'

export interface VisaFreeRule {
  destinationCode: string
  policy: VisaFreePolicy
  maxDays: number
  noteZh: string
  noteEn: string
}

export type MedalTier = 'none' | 'bronze' | 'silver' | 'gold' | 'platinum'

export interface MilestoneMedal {
  id: string
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  metricKey: string
  unitZh: string
  unitEn: string
  thresholds: [number, number, number, number] // bronze, silver, gold, platinum
  iconKey: string
}

/* ========================= Engine Output Types ========================= */

export interface CountryStampRecord {
  id: string
  countryCode: string
  nameZh: string
  nameEn: string
  nativeStampName: string
  shape: StampShape
  colorHex: string
  firstVisitedAt: string
  lastVisitedAt: string
  visitCount: number
  totalStayDays: number
  portOfEntry: string
  isBackfilled: boolean
}

export interface ProvinceSealRecord {
  code: string
  sealChar: string
  nameZh: string
  nameEn: string
  gridRow: number
  gridCol: number
  lit: boolean
  firstVisitedAt?: string
  visitCount: number
}

export interface CityStampRecord {
  id: string
  cityId: string
  nameZh: string
  nameEn: string
  taglineZh: string
  taglineEn: string
  countryCode: string
  provinceCode?: string
  motifKey: string
  firstVisitedAt: string
  visitCount: number
  /** Normalized 0..1 polyline from first-day track if available. */
  normalizedRoute?: Array<{ x: number; y: number }>
}

export interface SpecialMilestoneStamp {
  id: string
  kind:
    | 'extreme_north'
    | 'extreme_south'
    | 'extreme_east'
    | 'extreme_west'
    | 'highest_altitude'
    | 'crossed_equator'
    | 'crossed_idl'
    | 'arctic_circle'
    | 'new_years_eve_abroad'
  titleZh: string
  titleEn: string
  valueLabel: string
  locationLabel: string
  achievedAt?: string
  unlocked: boolean
}

export interface ComboStampProgress {
  set: ComboStampSet
  matchedIds: string[]
  progressCount: number
  totalRequired: number
  unlocked: boolean
}

export interface DerivedPassportData {
  issuerCountryCode: string
  countryStamps: CountryStampRecord[]
  provinceSeals: ProvinceSealRecord[]
  litProvinceCount: number
  cityStamps: CityStampRecord[]
  specialMilestones: SpecialMilestoneStamp[]
  comboProgress: ComboStampProgress[]
  customStamps: CustomStamp[]
  totalUnlockedStamps: number
}

export interface SchengenCalculationResult {
  asOfDate: string
  windowStart: string
  windowEnd: string
  usedDays: number
  remainingDays: number
  compliant: boolean
  overstayDays: number
  nextReleaseDate: string | null
  nextReleaseDays: number
  mergedIntervals: Array<{ start: string; end: string; days: number }>
}

export interface MrzParseResult {
  valid: boolean
  format: 'MRV-A' | 'MRV-B' | 'UNKNOWN'
  correctedLine1: string
  correctedLine2: string
  correctionsApplied: string[]
  documentType?: string
  issuingState?: string
  surname?: string
  givenNames?: string
  holderName?: string
  visaNumber?: string
  nationality?: string
  birthDate?: string // YYYY-MM-DD
  sex?: 'M' | 'F' | 'X'
  expiryDate?: string // YYYY-MM-DD
  optionalData?: string
  checkDigits: {
    visaNumberValid: boolean
    birthDateValid: boolean
    expiryDateValid: boolean
  }
  errors: string[]
}

export interface VisaAlert {
  id: string
  targetType: 'visa' | 'passport'
  visaId?: string
  severity: 'expired' | 'urgent_7d' | 'soon_30d' | 'notice_90d' | 'passport_180d'
  daysRemaining: number
  expiryDate: string
  titleZh: string
  titleEn: string
  messageZh: string
  messageEn: string
}

export interface ParallelOverlapItem {
  id: string
  kind: 'brushed_past' | 'same_day_city' | 'cross_time_same_place'
  dateA: string
  dateB: string
  hourKey?: string
  lat: number
  lng: number
  distanceKm: number
  cityId?: string
  countryCode?: string
  labelZh: string
  labelEn: string
}

export interface ParallelCompareResult {
  friendAlias: string
  brushedPast: ParallelOverlapItem[]
  sameDayCity: ParallelOverlapItem[]
  crossTimeSamePlace: ParallelOverlapItem[]
  totalOverlaps: number
  resonanceScore: number
}

export interface MustVisitSpotStatus {
  spot: MustVisitSpot
  lit: boolean
  autoLit: boolean
  manualLit: boolean
  wishlisted: boolean
  visitedAt?: string
  visitId?: string
  note?: string
  photoIds: string[]
  distanceKmFromUser?: number
}

export interface MustVisitEvaluation {
  chinaSpots: MustVisitSpotStatus[]
  worldSpots: MustVisitSpotStatus[]
  customSpots: Array<{
    spot: CustomMustVisitSpot
    lit: boolean
    visitedAt?: string
    note?: string
    photoIds: string[]
  }>
  chinaLitCount: number
  worldLitCount: number
  totalLitCount: number
  newlyLitIds: string[]
  wishlistSpotIds: string[]
  nearestNextStop: MustVisitSpotStatus | null
  chinaTier: { tierIndex: number; titleZh: string; titleEn: string; subtitleZh: string; subtitleEn: string }
  worldTier: { tierIndex: number; titleZh: string; titleEn: string; subtitleZh: string; subtitleEn: string }
}

export interface ExifParseResult {
  hasGps: boolean
  lat?: number
  lng?: number
  altitudeM?: number
  takenAt?: string
  cameraMake?: string
  cameraModel?: string
}

export interface GpxParseResult {
  name: string
  points: GeoPoint[]
  droppedDriftPoints: number
  distanceKm: number
  clusteredVisits: Array<{
    lat: number
    lng: number
    arrivedAt: string
    departedAt: string
    pointCount: number
    countryCode: string
    provinceCode?: string
    cityId?: string
    cityName: string
  }>
}

export interface CsvParseResult {
  visits: PlaceVisit[]
  skippedRows: number
}

export interface VirtualRouteProgress {
  id: string
  nameZh: string
  nameEn: string
  totalKm: number
  completedKm: number
  percent: number
  completedCount: number
}

export interface FirstTimeEvent {
  date: string
  kind: 'country' | 'province' | 'city'
  code: string
  labelZh: string
  labelEn: string
}

export interface MilestoneMedalProgress {
  medal: MilestoneMedal
  currentValue: number
  tier: MedalTier
  nextThreshold: number | null
  progressPercent: number
}

export interface TravelStatsResult {
  worldCountriesVisited: number
  worldCountriesTotal: number
  worldExplorePercent: number
  chinaPrefecturesVisited: number
  chinaPrefecturesTotal: number
  chinaExplorePercent: number
  chinaProvincesVisited: number
  totalVisits: number
  totalTrips: number
  totalDistanceKm: number
  earthLaps: number
  chinaCrossings: number
  hourlyDistribution: number[] // length 24
  persona: {
    id: string
    titleZh: string
    titleEn: string
    subtitleZh: string
    subtitleEn: string
  }
  virtualRoutes: VirtualRouteProgress[]
  firstTimes: FirstTimeEvent[]
  medals: MilestoneMedalProgress[]
  byYear: Array<{ year: number; visits: number; countries: number; distanceKm: number }>
}
