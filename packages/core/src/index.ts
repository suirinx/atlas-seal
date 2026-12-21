export * from './types'
export {
  PRIVACY_CANARY_DIGITS,
  PRIVACY_MASK_TEXT,
  createEmptySnapshot,
  generateEntityId,
  isValidAtlasSealSnapshot
} from './schema'
export {
  CHINA_SPAN_KM,
  EARTH_CIRCUMFERENCE_KM,
  EARTH_RADIUS_KM,
  addDaysIso,
  computePathDistanceKm,
  diffDaysIso,
  extractHourKey,
  extractIsoDate,
  haversineKm,
  isoDateToUtcDay,
  toRadians,
  utcDayToIsoDate
} from './geo'

// Curated Bilingual Datasets
export { CHINA_PROVINCES, CHINA_PROVINCE_BY_CODE } from './data/chinaProvinces'
export { COUNTRY_BY_CODE, COUNTRY_CATALOG, SCHENGEN_COUNTRY_CODES } from './data/countries'
export { CITY_BY_ID, CITY_CATALOG } from './data/cities'
export { COMBO_STAMP_SETS } from './data/comboSets'
export {
  MUST_VISIT_BY_ID,
  MUST_VISIT_CATALOG,
  MUST_VISIT_CHINA,
  MUST_VISIT_MANIFEST,
  MUST_VISIT_WORLD
} from './data/mustVisitCatalog'
export { SUPPORTED_PASSPORT_NATIONALITIES, VISA_FREE_RULES } from './data/visaFreeRules'
export { MILESTONE_MEDALS } from './data/milestones'

// Bilingual i18n
export { I18N_MESSAGES, getAllI18nKeys, t, type I18nKey } from './i18n'

// Pure Domain Engines
export { derivePassportData } from './engines/passportEngine'
export {
  calculateSchengen90180,
  computeMrzCheckDigit,
  computeVisaAlerts,
  mrzCharValue,
  parseAndValidateMrz
} from './engines/visaEngine'
export {
  PARALLEL_BRUSHED_PAST_MAX_KM,
  PARALLEL_CROSS_TIME_MAX_KM,
  PARALLEL_DAILY_GRID_DEG,
  PARALLEL_HOURLY_GRID_DEG,
  PARALLEL_PRIVACY_EXCLUSION_MIN_KM,
  PARALLEL_SAME_DAY_MAX_KM,
  buildParallelFootprintCard,
  compareParallelFootprints,
  type BuildParallelCardOptions
} from './engines/parallelEngine'
export { evaluateMustVisit } from './engines/mustVisitEngine'
export {
  clearAllTracksAndVisitsFromSnapshot,
  clearAllTracksFromSnapshot,
  discoverTrips,
  nearestCityAndCountry,
  parseExifFromArrayBuffer,
  parseFootprintCsv,
  parseGpx,
  removeTracksFromSnapshot,
  removeVisitsFromSnapshot,
  type GeoLookupResult
} from './engines/intakeEngine'
export {
  BLIND_BOX_DAILY_LIMIT,
  checkBlindBoxArrivals,
  drawBlindBox,
  getBlindBoxAvailableCountries,
  getHolidayContextGreeting,
  type BlindBoxCountryOption,
  type DrawBlindBoxOptions,
  type DrawBlindBoxResult
} from './engines/blindBoxEngine'
export {
  TOTAL_CHINA_PREFECTURES,
  TOTAL_WORLD_COUNTRIES,
  computeArchiveSummary,
  computeTravelStats
} from './engines/statsEngine'
export {
  ALLOWED_UPDATE_API_HOSTS,
  ALLOWED_UPDATE_DOWNLOAD_HOSTS,
  GITHUB_LATEST_RELEASE_API_URL,
  GITHUB_RELEASES_PAGE_URL,
  GITHUB_REPO_NAME,
  GITHUB_REPO_OWNER,
  SHA256SUMS_ASSET_NAME,
  compareSemver,
  extractReleaseHighlights,
  findSha256SumsAssetUrl,
  isCanonicalInstallerAssetName,
  isNewerVersion,
  isTrustedGitHubApiUrl,
  isTrustedGitHubDownloadUrl,
  isTrustedGitHubInitialDownloadUrl,
  isTrustedGitHubReleaseUrl,
  isValidSha256Hex,
  normalizeVersionTag,
  parseGitHubReleasePayload,
  parseSemver,
  parseSha256Sums,
  selectReleaseAssetsForPlatform,
  type ParseReleaseOptions,
  type ParsedSemver,
  type ReleaseAssetInfo,
  type UpdateArch,
  type UpdateCheckResult,
  type UpdateDownloadProgress,
  type UpdateDownloadResult,
  type UpdatePlatform,
  type WindowsInstallVariant
} from './engines/updateEngine'

// Privacy & Demo Data
export {
  containsPrivacyCanary,
  maskCoordinates,
  maskSensitiveText,
  redactSnapshotForDisplay
} from './privacy'
export { createDemoTravelerSnapshot } from './demoData'
