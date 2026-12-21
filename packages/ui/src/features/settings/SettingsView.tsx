import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Database,
  Download,
  EyeOff,
  Languages,
  ListChecks,
  MapPin,
  Moon,
  PlayCircle,
  Plus,
  Route,
  Shield,
  Sun,
  Trash2,
  User
} from 'lucide-react'
import {
  CITY_CATALOG,
  COUNTRY_CATALOG,
  PRIVACY_MASK_TEXT,
  SUPPORTED_PASSPORT_NATIONALITIES,
  computeArchiveSummary,
  generateEntityId,
  maskCoordinates,
  t,
  type PassportCoverTheme,
  type PassportNationalityCode,
  type PrivacyZone,
  type StampCeremonyStyle
} from '@atlas-seal/core'
import { useAtlas } from '../../context/AtlasContext'
import { UpdateCheckerCard } from './UpdateCheckerCard'

const TrackManagerModal = lazy(() =>
  import('../globe/TrackManagerModal').then((m) => ({ default: m.TrackManagerModal }))
)

const COVER_OPTIONS: ReadonlyArray<{ id: PassportCoverTheme; key: 'passport.cover.burgundy' | 'passport.cover.navy' | 'passport.cover.emerald' | 'passport.cover.obsidian' }> = [
  { id: 'burgundy', key: 'passport.cover.burgundy' },
  { id: 'navy', key: 'passport.cover.navy' },
  { id: 'emerald', key: 'passport.cover.emerald' },
  { id: 'obsidian', key: 'passport.cover.obsidian' }
]

const CEREMONY_OPTIONS: ReadonlyArray<{ id: StampCeremonyStyle; key: 'passport.ceremony.classic_press' | 'passport.ceremony.cinnabar_seal' | 'passport.ceremony.roller_date' | 'passport.ceremony.gold_foil' }> = [
  { id: 'classic_press', key: 'passport.ceremony.classic_press' },
  { id: 'cinnabar_seal', key: 'passport.ceremony.cinnabar_seal' },
  { id: 'roller_date', key: 'passport.ceremony.roller_date' },
  { id: 'gold_foil', key: 'passport.ceremony.gold_foil' }
]

export function SettingsView() {
  const {
    snapshot,
    displaySnapshot,
    revision,
    storageHealth,
    storageReason,
    corruptedRaw,
    quarantinePath,
    isReadOnly,
    isDemoMode,
    locale,
    setLocale,
    theme,
    setTheme,
    privacyMode,
    setPrivacyMode,
    store,
    bridge,
    updateSnapshot,
    toggleDemoMode,
    resetCorruptedStorage,
    toast
  } = useAtlas()

  // Profile form fields — NEVER expose unmasked PII when `privacyMode === true`
  const [displayName, setDisplayName] = useState(displaySnapshot.profile.displayName)
  const [motto, setMotto] = useState(displaySnapshot.profile.motto)
  const [homeCountryCode, setHomeCountryCode] = useState(snapshot.profile.homeCountryCode)
  const [homeCity, setHomeCity] = useState(displaySnapshot.profile.homeCity)
  const [nationality, setNationality] = useState<PassportNationalityCode>(
    snapshot.profile.passportNationality
  )
  const [passportExpiryDate, setPassportExpiryDate] = useState(
    snapshot.profile.passportExpiryDate ?? ''
  )
  const [passportCover, setPassportCover] = useState<PassportCoverTheme>(
    snapshot.profile.passportCover
  )
  const [ceremonyStyle, setCeremonyStyle] = useState<StampCeremonyStyle>(
    snapshot.profile.ceremonyStyle
  )

  // New privacy zone form
  const [zoneLabel, setZoneLabel] = useState('')
  const [zoneKind, setZoneKind] = useState<PrivacyZone['kind']>('home')
  const [zoneLat, setZoneLat] = useState('31.2304')
  const [zoneLng, setZoneLng] = useState('121.4737')
  const [zoneRadiusKm, setZoneRadiusKm] = useState('2.5')
  const [confirmResetCorrupted, setConfirmResetCorrupted] = useState(false)
  const [trackManagerOpen, setTrackManagerOpen] = useState(false)

  useEffect(() => {
    setDisplayName(displaySnapshot.profile.displayName)
    setMotto(displaySnapshot.profile.motto)
    setHomeCountryCode(snapshot.profile.homeCountryCode)
    setHomeCity(displaySnapshot.profile.homeCity)
    setNationality(snapshot.profile.passportNationality)
    setPassportExpiryDate(snapshot.profile.passportExpiryDate ?? '')
    setPassportCover(snapshot.profile.passportCover)
    setCeremonyStyle(snapshot.profile.ceremonyStyle)
  }, [displaySnapshot.profile, snapshot.profile])

  const summary = useMemo(() => computeArchiveSummary(displaySnapshot), [displaySnapshot])

  const handleSaveProfile = async () => {
    const matchedHomeCity = CITY_CATALOG.find(
      (c) =>
        c.nameZh === homeCity.trim() ||
        c.nameEn.toLowerCase() === homeCity.trim().toLowerCase()
    )
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        // Preserve underlying unredacted text if privacy mode is on so saving preferences never overwrites real data with dots!
        displayName: privacyMode ? prev.profile.displayName : displayName.trim() || prev.profile.displayName,
        motto: privacyMode ? prev.profile.motto : motto.trim(),
        homeCountryCode,
        homeCity: privacyMode ? prev.profile.homeCity : homeCity.trim() || prev.profile.homeCity,
        homeCoords: matchedHomeCity
          ? { lat: matchedHomeCity.lat, lng: matchedHomeCity.lng }
          : prev.profile.homeCoords,
        passportNationality: nationality,
        passportExpiryDate: passportExpiryDate || undefined,
        passportCover,
        ceremonyStyle,
        updatedAt: new Date().toISOString()
      },
      passport: {
        ...prev.passport,
        coverTheme: passportCover,
        ceremonyStyle
      }
    }))
    if (ok) {
      toast(
        locale === 'zh-CN' ? '已保存旅人档案设置' : 'Traveler profile saved',
        'success'
      )
    }
  }

  const handleAddPrivacyZone = async () => {
    const latNum = Number.parseFloat(zoneLat)
    const lngNum = Number.parseFloat(zoneLng)
    const radiusNum = Math.max(2.0, Number.parseFloat(zoneRadiusKm) || 2.0)
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      toast(
        locale === 'zh-CN' ? '请输入有效的经纬度' : 'Please enter valid coordinates',
        'warning'
      )
      return
    }
    const zone: PrivacyZone = {
      id: generateEntityId('zone'),
      label:
        zoneLabel.trim() ||
        (zoneKind === 'home'
          ? locale === 'zh-CN'
            ? '家庭住址'
            : 'Home'
          : zoneKind === 'work'
            ? locale === 'zh-CN'
              ? '公司'
              : 'Work'
            : locale === 'zh-CN'
              ? '学校'
              : 'School'),
      kind: zoneKind,
      lat: latNum,
      lng: lngNum,
      radiusKm: radiusNum,
      createdAt: new Date().toISOString()
    }
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      privacyZones: [...prev.privacyZones, zone]
    }))
    if (ok) {
      setZoneLabel('')
      toast(
        locale === 'zh-CN' ? '已新增 2km 隐私保护区' : 'Added 2 km privacy zone',
        'success'
      )
    }
  }

  const handleDeletePrivacyZone = async (id: string) => {
    await updateSnapshot((prev) => ({
      ...prev,
      privacyZones: prev.privacyZones.filter((z) => z.id !== id)
    }))
  }

  const handleExportCorruptedRaw = async () => {
    const raw = corruptedRaw ?? JSON.stringify({ storageHealth, storageReason, quarantinePath }, null, 2)
    const ok = await bridge.saveBinaryFile(
      `atlasseal-corrupted-raw-${Date.now()}.txt`,
      new TextEncoder().encode(raw),
      'text/plain;charset=utf-8'
    )
    if (ok) {
      toast(
        locale === 'zh-CN' ? '已导出原始损坏文件备份' : 'Exported raw corrupted backup',
        'success'
      )
    }
  }

  return (
    <div className="as-page" data-testid="settings-view">
      <div className="as-stack" style={{ gap: 3 }}>
        <span className="as-eyebrow">
          {locale === 'zh-CN' ? '档案与安全' : 'PROFILE & PRIVACY'}
        </span>
        <h1 className="as-page-title">{t(locale, 'settings.title')}</h1>
      </div>

      {/* Appearance, Language, Privacy & Demo Controls */}
      <section className="as-card as-card-pad as-stack" style={{ gap: 14 }}>
        <h2 className="as-section-title">
          {locale === 'zh-CN' ? '外观、双语与隐私保护' : 'Appearance, Language & Privacy'}
        </h2>

        <div className="as-grid as-grid-2">
          <div className="as-elevated as-row-wrap" style={{ padding: 14, justifyContent: 'space-between', gap: 12 }}>
            <div className="as-row" style={{ gap: 10, flex: '1 1 170px', minWidth: 0 }}>
              {theme === 'nocturne' ? (
                <Moon size={18} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
              ) : (
                <Sun size={18} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
              )}
              <div className="as-stack" style={{ gap: 2 }}>
                <strong>{locale === 'zh-CN' ? '主题风格' : 'Visual Theme'}</strong>
                <span className="as-muted" style={{ fontSize: '0.8rem' }}>
                  {theme === 'nocturne'
                    ? t(locale, 'common.themeNocturne')
                    : t(locale, 'common.themeParchment')}
                </span>
              </div>
            </div>
            <div className="as-segmented" style={{ flexShrink: 0 }}>
              <button
                type="button"
                aria-pressed={theme === 'nocturne'}
                onClick={() => void setTheme('nocturne')}
                style={{ padding: '0 11px' }}
              >
                {t(locale, 'common.themeNocturne')}
              </button>
              <button
                type="button"
                aria-pressed={theme === 'parchment'}
                onClick={() => void setTheme('parchment')}
                style={{ padding: '0 11px' }}
              >
                {t(locale, 'common.themeParchment')}
              </button>
            </div>
          </div>

          <div className="as-elevated as-row-wrap" style={{ padding: 14, justifyContent: 'space-between', gap: 12 }}>
            <div className="as-row" style={{ gap: 10, flex: '1 1 170px', minWidth: 0 }}>
              <Languages size={18} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
              <div className="as-stack" style={{ gap: 2 }}>
                <strong>{locale === 'zh-CN' ? '界面语言' : 'App Language'}</strong>
                <span className="as-muted" style={{ fontSize: '0.8rem' }}>
                  {locale === 'zh-CN' ? '全量中英双语即时切换' : 'Full bilingual instant switch'}
                </span>
              </div>
            </div>
            <div className="as-segmented" style={{ flexShrink: 0 }}>
              <button
                type="button"
                aria-pressed={locale === 'zh-CN'}
                onClick={() => void setLocale('zh-CN')}
                style={{ padding: '0 12px' }}
              >
                简体中文
              </button>
              <button
                type="button"
                aria-pressed={locale === 'en-US'}
                onClick={() => void setLocale('en-US')}
                style={{ padding: '0 12px' }}
              >
                English
              </button>
            </div>
          </div>

          <div className="as-elevated as-row-wrap" style={{ padding: 14, justifyContent: 'space-between', gap: 12 }}>
            <div className="as-row" style={{ gap: 10, flex: '1 1 200px', minWidth: 0 }}>
              <EyeOff size={18} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
              <div className="as-stack" style={{ gap: 2 }}>
                <strong>{t(locale, 'common.privacyOff')}</strong>
                <span className="as-muted" style={{ fontSize: '0.8rem' }}>
                  {locale === 'zh-CN'
                    ? '全局掩码姓名、笔记、隐私区、签证号并强制加密导出'
                    : 'Masks PII, notes, zones, visas & enforces encrypted export'}
                </span>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={privacyMode}
              className="as-switch"
              onClick={() => void setPrivacyMode(!privacyMode)}
              aria-label={t(locale, 'common.privacyOff')}
              data-testid="settings-privacy-switch"
              style={{ flexShrink: 0 }}
            />
          </div>

          <div className="as-elevated as-row-wrap" style={{ padding: 14, justifyContent: 'space-between', gap: 12 }}>
            <div className="as-row" style={{ gap: 10, flex: '1 1 200px', minWidth: 0 }}>
              <PlayCircle size={18} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
              <div className="as-stack" style={{ gap: 2 }}>
                <strong>{locale === 'zh-CN' ? '示例旅行档案' : 'Demo Traveler Mode'}</strong>
                <span className="as-muted" style={{ fontSize: '0.8rem' }}>
                  {locale === 'zh-CN'
                    ? '一键体验完整数据，开启与关闭均不改动您的真实本地档案'
                    : 'Explore full sample data without touching your real local archive'}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="as-btn as-btn-sm"
              onClick={() => void toggleDemoMode()}
              style={{ flexShrink: 0 }}
            >
              {isDemoMode ? t(locale, 'common.demoExit') : t(locale, 'common.demoLoad')}
            </button>
          </div>
        </div>
      </section>

      {/* Traveler Profile */}
      <section className="as-card as-card-pad as-stack" style={{ gap: 14 }}>
        <div className="as-row" style={{ gap: 8 }}>
          <User size={18} className="as-gold-text" aria-hidden="true" />
          <h2 className="as-section-title">{t(locale, 'settings.profile')}</h2>
        </div>

        {privacyMode ? (
          <div className="as-banner">
            <EyeOff size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>
              {locale === 'zh-CN'
                ? '隐私模式已开启：姓名、签名与常住城市输入框已掩码只读，关闭隐私模式后即可编辑。'
                : 'Privacy Mode is ON: personal text fields are masked and read-only until disabled.'}
            </span>
          </div>
        ) : null}

        <div className="as-grid as-grid-2">
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '旅人昵称' : 'Display Name'}</span>
            <input
              className="as-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : displayName}
              readOnly={privacyMode}
              onChange={(e) => setDisplayName(e.target.value)}
              data-testid="settings-display-name-input"
            />
          </label>
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '档案铭文 / 个性签名' : 'Archive Motto'}</span>
            <input
              className="as-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : motto}
              readOnly={privacyMode}
              onChange={(e) => setMotto(e.target.value)}
            />
          </label>
          <label className="as-field">
            <span className="as-label">
              {locale === 'zh-CN' ? '常住国（用于足迹统计与盲盒出发地）' : 'Home Country (Footprint & Trip Origin)'}
            </span>
            <select
              className="as-select"
              value={homeCountryCode}
              onChange={(e) => setHomeCountryCode(e.target.value)}
            >
              {COUNTRY_CATALOG.map((c) => (
                <option key={c.code} value={c.code}>
                  {locale === 'zh-CN' ? `${c.nameZh} (${c.code})` : `${c.nameEn} (${c.code})`}
                </option>
              ))}
            </select>
          </label>
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '常住城市（用于 80km 旅程聚类）' : 'Home City (80 km Trip Discovery)'}</span>
            <input
              className="as-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : homeCity}
              readOnly={privacyMode}
              onChange={(e) => setHomeCity(e.target.value)}
            />
          </label>
          <label className="as-field">
            <span className="as-label">
              {locale === 'zh-CN'
                ? '护照国籍（免签地图与旅行盲盒依据）'
                : 'Passport Nationality (Visa-Free Map & Blind Box)'}
            </span>
            <select
              className="as-select"
              value={nationality}
              onChange={(e) => setNationality(e.target.value as PassportNationalityCode)}
              data-testid="settings-nationality-select"
            >
              {SUPPORTED_PASSPORT_NATIONALITIES.map((nat) => (
                <option key={nat.code} value={nat.code}>
                  {locale === 'zh-CN' ? `${nat.nameZh} (${nat.code})` : `${nat.nameEn} (${nat.code})`}
                </option>
              ))}
            </select>
            <span className="as-muted" style={{ fontSize: '0.76rem', lineHeight: 1.45 }}>
              {locale === 'zh-CN'
                ? '仅用于免签地图与盲盒出发规则；旅途护照本保持无国界通用设计，不显示国籍或国家代码。'
                : 'Used only for Visa-Free Map & Blind Box rules; your Travel Passport remains borderless and never displays nationality or country codes.'}
            </span>
          </label>
          <label className="as-field">
            <span className="as-label">
              {locale === 'zh-CN' ? '护照有效期（用于 6 个月到期预警）' : 'Passport Expiry Date (6-Month Alert)'}
            </span>
            <input
              type="date"
              className="as-input as-tnum"
              value={passportExpiryDate}
              onChange={(e) => setPassportExpiryDate(e.target.value)}
            />
          </label>
          <label className="as-field">
            <span className="as-label">{t(locale, 'passport.coverStyle')}</span>
            <select
              className="as-select"
              value={passportCover}
              onChange={(e) => setPassportCover(e.target.value as PassportCoverTheme)}
            >
              {COVER_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {t(locale, opt.key)}
                </option>
              ))}
            </select>
          </label>
          <label className="as-field">
            <span className="as-label">{t(locale, 'passport.ceremonyStyle')}</span>
            <select
              className="as-select"
              value={ceremonyStyle}
              onChange={(e) => setCeremonyStyle(e.target.value as StampCeremonyStyle)}
            >
              {CEREMONY_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {t(locale, opt.key)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="as-row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="as-btn as-btn-primary as-btn-sm"
            onClick={() => void handleSaveProfile()}
            data-testid="settings-save-profile-btn"
          >
            {t(locale, 'common.save')}
          </button>
        </div>
      </section>

      {/* Privacy Zones (2km Mandatory Exclusion for Parallel Footprints) */}
      <section className="as-card as-card-pad as-stack" style={{ gap: 14 }}>
        <div className="as-row" style={{ gap: 8 }}>
          <Shield size={18} className="as-gold-text" aria-hidden="true" />
          <h2 className="as-section-title">{t(locale, 'settings.privacyZones')}</h2>
        </div>
        <p className="as-muted" style={{ margin: 0, fontSize: '0.86rem' }}>
          {t(locale, 'settings.privacyZoneHint')}
        </p>

        {displaySnapshot.privacyZones.length > 0 ? (
          <div className="as-stack" style={{ gap: 8 }}>
            {displaySnapshot.privacyZones.map((zone) => (
              <div
                key={zone.id}
                className="as-elevated as-row"
                style={{ padding: 12, justifyContent: 'space-between' }}
              >
                <div className="as-row" style={{ gap: 10 }}>
                  <MapPin size={16} className="as-cinnabar-text" aria-hidden="true" />
                  <div className="as-stack" style={{ gap: 2 }}>
                    <strong>{zone.label}</strong>
                    <span className="as-mono as-faint" style={{ fontSize: '0.78rem' }}>
                      {zone.kind} · {maskCoordinates(zone.lat, zone.lng, privacyMode)} · ≥{' '}
                      {Math.max(2, zone.radiusKm).toFixed(1)} km
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="as-icon-btn"
                  aria-label={t(locale, 'common.delete')}
                  onClick={() => void handleDeletePrivacyZone(zone.id)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <div className="as-grid as-grid-4">
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '类型' : 'Type'}</span>
            <select
              className="as-select"
              value={zoneKind}
              disabled={privacyMode}
              onChange={(e) => setZoneKind(e.target.value as PrivacyZone['kind'])}
            >
              <option value="home">{locale === 'zh-CN' ? '家庭' : 'Home'}</option>
              <option value="work">{locale === 'zh-CN' ? '公司' : 'Work'}</option>
              <option value="school">{locale === 'zh-CN' ? '学校' : 'School'}</option>
              <option value="custom">{locale === 'zh-CN' ? '其他' : 'Custom'}</option>
            </select>
          </label>
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '隐私区名称' : 'Zone Label'}</span>
            <input
              className="as-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : zoneLabel}
              readOnly={privacyMode}
              disabled={privacyMode}
              onChange={(e) => setZoneLabel(e.target.value)}
              placeholder={locale === 'zh-CN' ? '如：静安住处' : 'e.g. Apartment'}
            />
          </label>
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '纬度 / 经度' : 'Lat / Lng'}</span>
            <div className="as-row" style={{ gap: 4 }}>
              <input
                className="as-input as-mono"
                value={privacyMode ? PRIVACY_MASK_TEXT : zoneLat}
                readOnly={privacyMode}
                disabled={privacyMode}
                onChange={(e) => setZoneLat(e.target.value)}
                aria-label={locale === 'zh-CN' ? '隐私区纬度' : 'Zone latitude'}
              />
              <input
                className="as-input as-mono"
                value={privacyMode ? PRIVACY_MASK_TEXT : zoneLng}
                readOnly={privacyMode}
                disabled={privacyMode}
                onChange={(e) => setZoneLng(e.target.value)}
                aria-label={locale === 'zh-CN' ? '隐私区经度' : 'Zone longitude'}
              />
            </div>
          </label>
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '半径 (≥2km)' : 'Radius (≥2km)'}</span>
            <div className="as-row" style={{ gap: 6 }}>
              <input
                className="as-input as-tnum"
                value={privacyMode ? PRIVACY_MASK_TEXT : zoneRadiusKm}
                readOnly={privacyMode}
                disabled={privacyMode}
                onChange={(e) => setZoneRadiusKm(e.target.value)}
              />
              <button
                type="button"
                className="as-btn as-btn-primary as-btn-sm"
                disabled={privacyMode}
                onClick={() => void handleAddPrivacyZone()}
                aria-label={locale === 'zh-CN' ? '添加隐私区' : 'Add privacy zone'}
              >
                <Plus size={15} aria-hidden="true" />
              </button>
            </div>
          </label>
        </div>
      </section>

      {/* Storage Health & Corrupted Recovery Diagnostics */}
      <section className="as-card as-card-pad as-stack" style={{ gap: 12 }}>
        <div className="as-row" style={{ gap: 8 }}>
          <Database size={18} className="as-gold-text" aria-hidden="true" />
          <h2 className="as-section-title">{t(locale, 'settings.storageHealth')}</h2>
        </div>

        <div className="as-grid as-grid-4">
          <div className="as-elevated" style={{ padding: 12 }}>
            <span className="as-faint" style={{ fontSize: '0.76rem' }}>
              {locale === 'zh-CN' ? '存储引擎' : 'Backend'}
            </span>
            <div className="as-mono" style={{ fontWeight: 700, marginTop: 4 }}>
              {store.backend}
            </div>
          </div>
          <div className="as-elevated" style={{ padding: 12 }}>
            <span className="as-faint" style={{ fontSize: '0.76rem' }}>
              {locale === 'zh-CN' ? '健康状态' : 'Health'}
            </span>
            <div
              className={isReadOnly ? 'as-cinnabar-text' : 'as-jade-text'}
              style={{ fontWeight: 700, marginTop: 4 }}
            >
              {storageHealth}
            </div>
          </div>
          <div className="as-elevated" style={{ padding: 12 }}>
            <span className="as-faint" style={{ fontSize: '0.76rem' }}>
              {locale === 'zh-CN' ? '修订版本' : 'Revision'}
            </span>
            <div className="as-tnum" style={{ fontWeight: 700, marginTop: 4 }}>
              #{revision}
            </div>
          </div>
          <div className="as-elevated" style={{ padding: 12 }}>
            <span className="as-faint" style={{ fontSize: '0.76rem' }}>
              {locale === 'zh-CN' ? '档案条目' : 'Archive Items'}
            </span>
            <div className="as-tnum" style={{ fontWeight: 700, marginTop: 4 }}>
              {summary.visits} / {summary.visas} / {summary.photosCount}
            </div>
          </div>
        </div>

        <div
          className="as-elevated as-row-wrap"
          style={{ padding: 14, justifyContent: 'space-between', gap: 12 }}
        >
          <div className="as-row" style={{ gap: 10, flex: '1 1 240px', minWidth: 0 }}>
            <Route size={18} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
            <div className="as-stack" style={{ gap: 2 }}>
              <strong>
                {locale === 'zh-CN' ? '轨迹与足迹清理' : 'Track & Footprint Management'}
              </strong>
              <span className="as-muted as-tnum" style={{ fontSize: '0.8rem' }}>
                {locale === 'zh-CN'
                  ? `按条删除部分轨迹/足迹，或一键清空（清空前自动保存恢复快照）。当前：${displaySnapshot.tracks.length} 条轨迹 · ${displaySnapshot.visits.length} 条足迹`
                  : `Delete selected tracks or visits, or clear all in one click (saves a rollback backup first). Current: ${displaySnapshot.tracks.length} tracks · ${displaySnapshot.visits.length} visits`}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="as-btn as-btn-sm"
            disabled={isReadOnly}
            onClick={() => setTrackManagerOpen(true)}
            data-testid="settings-manage-tracks-btn"
            style={{ flexShrink: 0 }}
          >
            <ListChecks size={15} aria-hidden="true" />
            <span>{locale === 'zh-CN' ? '管理与清理' : 'Manage & Clear'}</span>
          </button>
        </div>

        {storageReason ? (
          <p className="as-mono as-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
            {storageReason}
            {quarantinePath ? ` · ${quarantinePath}` : ''}
          </p>
        ) : null}

        {isReadOnly ? (
          <div className="as-banner as-banner-danger as-stack" style={{ gap: 10 }}>
            <div className="as-row" style={{ gap: 8 }}>
              <AlertTriangle size={18} className="as-cinnabar-text" aria-hidden="true" />
              <strong className="as-cinnabar-text">{t(locale, 'settings.corruptedBanner')}</strong>
            </div>
            <div className="as-row-wrap">
              <button
                type="button"
                className="as-btn as-btn-sm"
                onClick={() => void handleExportCorruptedRaw()}
              >
                <Download size={14} aria-hidden="true" />
                <span>{locale === 'zh-CN' ? '先导出损坏原始备份' : 'Export Raw Corrupted Backup'}</span>
              </button>

              {storageHealth !== 'schema_too_new' ? (
                confirmResetCorrupted ? (
                  <button
                    type="button"
                    className="as-btn as-btn-danger as-btn-sm"
                    onClick={() => {
                      setConfirmResetCorrupted(false)
                      void resetCorruptedStorage()
                    }}
                  >
                    {locale === 'zh-CN'
                      ? '再次确认：保留隔离备份并初始化空白库'
                      : 'Confirm: Quarantine & Initialize Clean Archive'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="as-btn as-btn-sm"
                    onClick={() => setConfirmResetCorrupted(true)}
                  >
                    {locale === 'zh-CN' ? '重建空白档案...' : 'Reset to Clean Archive...'}
                  </button>
                )
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {/* Manual Software Updates (Zero background network calls, mandatory SHA-256 verification) */}
      <UpdateCheckerCard />

      {/* About */}
      <section className="as-card as-card-pad as-stack" style={{ gap: 6 }}>
        <h2 className="as-section-title">{t(locale, 'settings.about')}</h2>
        <p className="as-muted" style={{ margin: 0, fontSize: '0.88rem' }}>
          {locale === 'zh-CN'
            ? '星篆 · AtlasSeal — 以星辰为经纬，以篆印封存每一次抵达。100% 本地离线存储，零云端账号依赖，支持 Windows、macOS 与 Android 跨端加密同步。'
            : 'AtlasSeal — Charted by stars, sealed by every arrival. 100% local-first offline travel archive with zero cloud account dependency and cross-device encrypted sync across Windows, macOS & Android.'}
        </p>
      </section>

      {trackManagerOpen ? (
        <Suspense fallback={null}>
          <TrackManagerModal
            open={trackManagerOpen}
            onClose={() => setTrackManagerOpen(false)}
          />
        </Suspense>
      ) : null}
    </div>
  )
}
