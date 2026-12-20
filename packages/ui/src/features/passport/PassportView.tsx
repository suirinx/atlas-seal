import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import {
  Award,
  BookOpen,
  Calendar,
  Check,
  Compass,
  Download,
  Edit3,
  EyeOff,
  Globe2,
  Grid,
  Layers,
  Lock,
  MapPin,
  Plus,
  Sparkles,
  Stamp,
  X
} from 'lucide-react'
import {
  CHINA_PROVINCE_BY_CODE,
  CITY_BY_ID,
  CITY_CATALOG,
  COUNTRY_BY_CODE,
  PRIVACY_MASK_TEXT,
  derivePassportData,
  generateEntityId,
  maskSensitiveText,
  type CityStampRecord,
  type ComboStampProgress,
  type CountryStampRecord,
  type CustomStamp,
  type PassportCoverTheme,
  type ProvinceSealRecord,
  type SpecialMilestoneStamp
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { WorldVectorMap } from '../../components/WorldVectorMap'
import { useAtlas, type CeremonyItem } from '../../context/AtlasContext'
import { ChinaProvinceSealGrid } from './ChinaProvinceSealGrid'
import { CustomStampStudioModal, DateBackfillModal } from './CustomStampStudioModal'
import { PassportBookCover, PassportSpreadShell } from './PassportBookCover'
import {
  CityStampSvg,
  ComboStampSvg,
  CountryStampSvg,
  CustomStampSvg,
  MilestoneStampSvg,
  ProvinceSealSvg
} from './StampSvgRenderer'
import { formatStampDate, tp, type PassportKey } from './passportI18n'
import { exportPassportSpreadPng, type PassportChapterId } from './passportPngExport'
import { derivePortCode } from './stampGeometry'
import './passport.css'

const CHAPTERS: readonly {
  id: PassportChapterId
  labelKey: PassportKey
}[] = [
  { id: 'cover', labelKey: 'chapter.cover' },
  { id: 'bio', labelKey: 'chapter.bio' },
  { id: 'map', labelKey: 'chapter.map' },
  { id: 'entry', labelKey: 'chapter.entry' },
  { id: 'provinces', labelKey: 'chapter.provinces' },
  { id: 'cities', labelKey: 'chapter.cities' },
  { id: 'milestones', labelKey: 'chapter.milestones' },
  { id: 'combos', labelKey: 'chapter.combos' },
  { id: 'custom', labelKey: 'chapter.custom' }
]

const FEATURED_UNCOLLECTED_COUNTRIES = [
  'JP', 'KR', 'TH', 'SG', 'FR', 'IT', 'CH', 'GB', 'US', 'AU', 'NZ', 'IS'
]

type BioFieldKey = 'displayName' | 'passportArchiveNo' | 'homeCity' | 'passportExpiryDate' | 'motto'

type SelectedDetail =
  | { type: 'country'; record: CountryStampRecord; collected: boolean }
  | { type: 'province'; record: ProvinceSealRecord }
  | { type: 'city'; record: CityStampRecord; collected: boolean }
  | { type: 'milestone'; record: SpecialMilestoneStamp }
  | { type: 'combo'; record: ComboStampProgress }
  | { type: 'custom'; record: CustomStamp }

function resolveMemberName(
  type: 'city' | 'province' | 'country',
  id: string,
  locale: 'zh-CN' | 'en-US'
): string {
  if (type === 'city') {
    const c = CITY_BY_ID.get(id)
    return c ? (locale === 'zh-CN' ? c.nameZh : c.nameEn) : id
  }
  if (type === 'province') {
    const p = CHINA_PROVINCE_BY_CODE.get(id)
    return p ? (locale === 'zh-CN' ? p.nameZh : p.nameEn) : id
  }
  const co = COUNTRY_BY_CODE.get(id)
  return co ? (locale === 'zh-CN' ? co.nameZh : co.nameEn) : id
}

export function PassportView() {
  const {
    snapshot,
    displaySnapshot,
    locale,
    theme,
    privacyMode,
    isReadOnly,
    bridge,
    updateSnapshot,
    triggerCeremony,
    toast
  } = useAtlas()

  const [chapterIndex, setChapterIndex] = useState(0)
  const [flipDir, setFlipDir] = useState<'next' | 'prev' | 'none'>('none')
  const [entryDirection, setEntryDirection] = useState<'entry' | 'exit'>('entry')
  const [showUncollectedCountries, setShowUncollectedCountries] = useState(false)
  const [showUncollectedCities, setShowUncollectedCities] = useState(false)
  const [selectedDetail, setSelectedDetail] = useState<SelectedDetail | null>(null)
  const [studioOpen, setStudioOpen] = useState(false)
  const [editingCustomStamp, setEditingCustomStamp] = useState<CustomStamp | null>(null)
  const [backfillTarget, setBackfillTarget] = useState<{
    targetId: string
    label: string
    currentDate?: string
    allowClear: boolean
    unvisitedProvinceCode?: string
    unvisitedCountryCode?: string
    unvisitedCityId?: string
    ceremony: CeremonyItem
  } | null>(null)
  const [exporting, setExporting] = useState(false)

  // Inline click-to-edit state for Bio/Data Page (strictly cleared when privacyMode or readOnly activates)
  const [bioEditing, setBioEditing] = useState(false)
  const [bioFocusField, setBioFocusField] = useState<BioFieldKey>('displayName')
  const [bioSaving, setBioSaving] = useState(false)
  const [bioDisplayName, setBioDisplayName] = useState('')
  const [bioArchiveNo, setBioArchiveNo] = useState('')
  const [bioHomeCity, setBioHomeCity] = useState('')
  const [bioExpiryDate, setBioExpiryDate] = useState('')
  const [bioMotto, setBioMotto] = useState('')

  const bioDisplayNameRef = useRef<HTMLInputElement | null>(null)
  const bioArchiveNoRef = useRef<HTMLInputElement | null>(null)
  const bioHomeCityRef = useRef<HTMLInputElement | null>(null)
  const bioExpiryDateRef = useRef<HTMLInputElement | null>(null)
  const bioMottoRef = useRef<HTMLInputElement | null>(null)

  // Derive passport data from displaySnapshot so privacyMode redacts free-text automatically
  const derived = useMemo(() => derivePassportData(displaySnapshot), [displaySnapshot])
  const coverTheme: PassportCoverTheme = snapshot.passport.coverTheme ?? snapshot.profile.passportCover ?? 'navy'
  const currentChapter = CHAPTERS[chapterIndex]?.id ?? 'cover'

  useEffect(() => {
    if (privacyMode || isReadOnly || currentChapter !== 'bio') {
      setBioEditing(false)
      setBioDisplayName('')
      setBioArchiveNo('')
      setBioHomeCity('')
      setBioExpiryDate('')
      setBioMotto('')
    }
  }, [privacyMode, isReadOnly, currentChapter])

  useEffect(() => {
    if (!bioEditing) return
    const refs: Record<BioFieldKey, RefObject<HTMLInputElement | null>> = {
      displayName: bioDisplayNameRef,
      passportArchiveNo: bioArchiveNoRef,
      homeCity: bioHomeCityRef,
      passportExpiryDate: bioExpiryDateRef,
      motto: bioMottoRef
    }
    const target = refs[bioFocusField]?.current
    if (target) {
      target.focus()
      if (target.type === 'text') {
        const end = target.value.length
        try {
          target.setSelectionRange(end, end)
        } catch {
          /* ignore */
        }
      }
    }
  }, [bioEditing, bioFocusField])

  const startBioEdit = (field: BioFieldKey) => {
    if (isReadOnly) {
      toast(tp(locale, 'bio.readOnlyNotice'), 'warning')
      return
    }
    if (privacyMode) {
      toast(tp(locale, 'bio.privacyNotice'), 'warning')
      return
    }
    setBioDisplayName(snapshot.profile.displayName)
    setBioArchiveNo(snapshot.profile.passportArchiveNo ?? '')
    setBioHomeCity(snapshot.profile.homeCity)
    setBioExpiryDate(snapshot.profile.passportExpiryDate ?? '')
    setBioMotto(snapshot.profile.motto)
    setBioFocusField(field)
    setBioEditing(true)
  }

  const cancelBioEdit = () => {
    setBioEditing(false)
    setBioDisplayName('')
    setBioArchiveNo('')
    setBioHomeCity('')
    setBioExpiryDate('')
    setBioMotto('')
  }

  const handleSaveBio = async () => {
    if (isReadOnly || privacyMode || bioSaving) return
    setBioSaving(true)
    try {
      const trimmedCity = bioHomeCity.trim()
      const matchedHomeCity = trimmedCity
        ? CITY_CATALOG.find(
            (c) =>
              c.nameZh === trimmedCity ||
              c.nameEn.toLowerCase() === trimmedCity.toLowerCase()
          )
        : undefined
      const ok = await updateSnapshot((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          displayName: bioDisplayName.trim() || prev.profile.displayName,
          passportArchiveNo: bioArchiveNo.trim() || undefined,
          homeCity: trimmedCity || prev.profile.homeCity,
          homeCoords: matchedHomeCity
            ? { lat: matchedHomeCity.lat, lng: matchedHomeCity.lng }
            : prev.profile.homeCoords,
          passportExpiryDate: bioExpiryDate.trim() || undefined,
          motto: bioMotto.trim(),
          updatedAt: new Date().toISOString()
        }
      }))
      if (ok) {
        cancelBioEdit()
        toast(tp(locale, 'bio.saved'), 'success')
      }
    } finally {
      setBioSaving(false)
    }
  }

  const handleBioKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      cancelBioEdit()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void handleSaveBio()
    }
  }

  const goToChapter = (nextIndex: number) => {
    const clamped = Math.max(0, Math.min(CHAPTERS.length - 1, nextIndex))
    if (clamped === chapterIndex) return
    setFlipDir(clamped > chapterIndex ? 'next' : 'prev')
    setChapterIndex(clamped)
  }

  const handleChangeCover = async (nextCover: PassportCoverTheme) => {
    if (isReadOnly) return
    await updateSnapshot((prev) => ({
      ...prev,
      profile: { ...prev.profile, passportCover: nextCover },
      passport: { ...prev.passport, coverTheme: nextCover }
    }))
  }

  // Build entry stamp cards (optionally including blind-impression uncollected stamps)
  const displayedCountryStamps = useMemo(() => {
    const visitedCodes = new Set(derived.countryStamps.map((c) => c.countryCode))
    const collected = derived.countryStamps.map((record) => ({ record, collected: true }))
    if (!showUncollectedCountries) return collected

    const extras = FEATURED_UNCOLLECTED_COUNTRIES
      .filter((code) => code !== derived.issuerCountryCode && !visitedCodes.has(code))
      .map((code) => {
        const meta = COUNTRY_BY_CODE.get(code)
        if (!meta) return null
        const stub: CountryStampRecord = {
          id: `stamp-country-unlit-${code}`,
          countryCode: code,
          nameZh: meta.nameZh,
          nameEn: meta.nameEn,
          nativeStampName: meta.nativeStampName,
          shape: meta.stampShape,
          colorHex: meta.stampColor,
          firstVisitedAt: '',
          lastVisitedAt: '',
          visitCount: 0,
          totalStayDays: 0,
          portOfEntry: code,
          isBackfilled: false
        }
        return { record: stub, collected: false }
      })
      .filter((x): x is { record: CountryStampRecord; collected: boolean } => x !== null)

    return [...collected, ...extras]
  }, [derived.countryStamps, derived.issuerCountryCode, showUncollectedCountries])

  // Build city stamp cards (optionally including blind-impression sample cities from the 156 catalog)
  const displayedCityStamps = useMemo(() => {
    const visitedIds = new Set(derived.cityStamps.map((c) => c.cityId))
    const collected = derived.cityStamps.map((record) => ({ record, collected: true }))
    if (!showUncollectedCities) return collected

    const extras = CITY_CATALOG.filter((c) => !visitedIds.has(c.id))
      .slice(0, 18)
      .map((city) => {
        const stub: CityStampRecord = {
          id: `stamp-city-unlit-${city.id}`,
          cityId: city.id,
          nameZh: city.nameZh,
          nameEn: city.nameEn,
          taglineZh: city.taglineZh,
          taglineEn: city.taglineEn,
          countryCode: city.countryCode,
          provinceCode: city.provinceCode,
          motifKey: city.motifKey,
          firstVisitedAt: '',
          visitCount: 0
        }
        return { record: stub, collected: false }
      })
    return [...collected, ...extras]
  }, [derived.cityStamps, showUncollectedCities])

  // Country fills & accurate visited country count for Visited Map chapter
  const visitedCountryCount = useMemo(() => {
    const codes = new Set<string>()
    for (const v of displaySnapshot.visits) {
      if (v.countryCode) codes.add(v.countryCode.toUpperCase())
    }
    return codes.size
  }, [displaySnapshot.visits])

  const mapCountryFills = useMemo(() => {
    const fills: Record<string, string> = {}
    const hasIssuerVisit = displaySnapshot.visits.some(
      (v) => v.countryCode?.toUpperCase() === derived.issuerCountryCode
    )
    if (hasIssuerVisit) {
      fills[derived.issuerCountryCode] = '#2F8F6B'
    }
    for (const c of derived.countryStamps) {
      fills[c.countryCode] = '#E5B95C'
    }
    return fills
  }, [derived.countryStamps, derived.issuerCountryCode, displaySnapshot.visits])

  const handleExportPng = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const ok = await exportPassportSpreadPng({
        chapter: currentChapter,
        snapshot: displaySnapshot,
        derived,
        locale,
        privacyMode,
        bridge
      })
      if (ok) {
        toast(
          privacyMode
            ? `${tp(locale, 'action.exportOk')} (${tp(locale, 'action.exportPrivacy')})`
            : tp(locale, 'action.exportOk'),
          'success'
        )
      } else {
        toast(tp(locale, 'action.exportFail'), 'warning')
      }
    } catch {
      toast(tp(locale, 'action.exportFail'), 'danger')
    } finally {
      setExporting(false)
    }
  }

  const handleReplayQuick = () => {
    // Replay a representative collected stamp matching the current chapter
    if (currentChapter === 'provinces') {
      const lit = derived.provinceSeals.find((p) => p.lit) ?? derived.provinceSeals[0]
      if (lit) {
        triggerCeremony({
          kind: 'province',
          id: `province-${lit.code}`,
          title: lit.sealChar,
          subtitle: locale === 'zh-CN' ? lit.nameZh : lit.nameEn,
          date: lit.firstVisitedAt
        })
        return
      }
    }
    if (currentChapter === 'cities' && derived.cityStamps[0]) {
      const c = derived.cityStamps[0]
      triggerCeremony({
        kind: 'city',
        id: c.id,
        title: locale === 'zh-CN' ? c.nameZh : c.nameEn,
        subtitle: locale === 'zh-CN' ? c.taglineZh : c.taglineEn,
        date: c.firstVisitedAt
      })
      return
    }
    if (currentChapter === 'combos' && derived.comboProgress[0]) {
      const combo = derived.comboProgress.find((c) => c.unlocked) ?? derived.comboProgress[0]
      triggerCeremony({
        kind: 'combo',
        id: combo.set.id,
        title: locale === 'zh-CN' ? combo.set.nameZh : combo.set.nameEn,
        subtitle: locale === 'zh-CN' ? combo.set.subtitleZh : combo.set.subtitleEn,
        color: combo.set.accentColor
      })
      return
    }
    if (currentChapter === 'milestones' && derived.specialMilestones[0]) {
      const m = derived.specialMilestones.find((x) => x.unlocked) ?? derived.specialMilestones[0]
      triggerCeremony({
        kind: 'milestone',
        id: m.id,
        title: locale === 'zh-CN' ? m.titleZh : m.titleEn,
        subtitle: m.valueLabel,
        date: m.achievedAt
      })
      return
    }
    const firstCountry = derived.countryStamps[0]
    if (firstCountry) {
      triggerCeremony({
        kind: 'entry',
        id: firstCountry.id,
        title: firstCountry.nativeStampName,
        subtitle: locale === 'zh-CN' ? firstCountry.nameZh : firstCountry.nameEn,
        date: firstCountry.firstVisitedAt,
        color: firstCountry.colorHex
      })
      return
    }
    // Fallback ceremonial demo when archive is brand new
    triggerCeremony({
      kind: 'milestone',
      id: 'welcome-seal',
      title: locale === 'zh-CN' ? '星篆启程' : 'ATLAS DEPARTURE',
      subtitle: locale === 'zh-CN' ? '第一页空白已展开' : 'First page opened',
      date: new Date().toISOString().slice(0, 10)
    })
  }

  const handleSaveBackfill = async (dateIso: string) => {
    if (!backfillTarget) return
    const ok = await updateSnapshot((prev) => {
      const nextDates = {
        ...prev.passport.stampedDatesByTargetId,
        [backfillTarget.targetId]: dateIso
      }
      let nextVisits = prev.visits

      // If backfilling an unvisited province, country, or city, add a clean historical PlaceVisit so the stamp lights up
      if (backfillTarget.unvisitedProvinceCode) {
        const prov = CHINA_PROVINCE_BY_CODE.get(backfillTarget.unvisitedProvinceCode)
        if (prov) {
          const cc = prov.code === 'HK' || prov.code === 'MO' || prov.code === 'TW' ? prov.code : 'CN'
          nextVisits = [
            ...prev.visits,
            {
              id: generateEntityId('visit'),
              countryCode: cc,
              provinceCode: prov.code,
              cityName: prov.nameZh,
              lat: prov.lat,
              lng: prov.lng,
              arrivedAt: dateIso,
              departedAt: dateIso,
              source: 'manual',
              isHistoricalBackfill: true,
              photoIds: []
            }
          ]
        }
      } else if (backfillTarget.unvisitedCountryCode) {
        const co = COUNTRY_BY_CODE.get(backfillTarget.unvisitedCountryCode)
        if (co) {
          nextVisits = [
            ...prev.visits,
            {
              id: generateEntityId('visit'),
              countryCode: co.code,
              cityName: co.nameEn,
              lat: co.lat,
              lng: co.lng,
              arrivedAt: dateIso,
              departedAt: dateIso,
              source: 'manual',
              isHistoricalBackfill: true,
              photoIds: []
            }
          ]
        }
      } else if (backfillTarget.unvisitedCityId) {
        const city = CITY_BY_ID.get(backfillTarget.unvisitedCityId)
        if (city) {
          nextVisits = [
            ...prev.visits,
            {
              id: generateEntityId('visit'),
              countryCode: city.countryCode,
              provinceCode: city.provinceCode,
              cityId: city.id,
              cityName: city.nameZh,
              lat: city.lat,
              lng: city.lng,
              arrivedAt: dateIso,
              departedAt: dateIso,
              source: 'manual',
              isHistoricalBackfill: true,
              photoIds: []
            }
          ]
        }
      }

      return {
        ...prev,
        visits: nextVisits,
        passport: {
          ...prev.passport,
          stampedDatesByTargetId: nextDates
        }
      }
    })
    if (ok) {
      toast(tp(locale, 'backfill.saved'), 'success')
      triggerCeremony({ ...backfillTarget.ceremony, date: dateIso })
      setSelectedDetail(null)
    }
  }

  const handleClearBackfill = async () => {
    if (!backfillTarget) return
    const ok = await updateSnapshot((prev) => {
      const nextDates = { ...prev.passport.stampedDatesByTargetId }
      delete nextDates[backfillTarget.targetId]
      return {
        ...prev,
        passport: { ...prev.passport, stampedDatesByTargetId: nextDates }
      }
    })
    if (ok) {
      toast(tp(locale, 'backfill.cleared'), 'info')
      setSelectedDetail(null)
    }
  }

  const handleSaveCustomStamp = async (stamp: CustomStamp, isEdit: boolean) => {
    const ok = await updateSnapshot((prev) => {
      const nextList = isEdit
        ? prev.passport.customStamps.map((s) => (s.id === stamp.id ? stamp : s))
        : [...prev.passport.customStamps, stamp]
      return {
        ...prev,
        passport: { ...prev.passport, customStamps: nextList }
      }
    })
    if (ok) {
      toast(tp(locale, isEdit ? 'studio.updated' : 'studio.saved'), 'success')
      if (!isEdit) {
        triggerCeremony({
          kind: 'entry',
          id: `custom-${stamp.id}`,
          title: stamp.title,
          subtitle: stamp.subtitle ?? stamp.locationLabel ?? '',
          date: stamp.date,
          color: stamp.colorHex
        })
      }
    }
  }

  const handleDeleteCustomStamp = async (stampId: string) => {
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      passport: {
        ...prev.passport,
        customStamps: prev.passport.customStamps.filter((s) => s.id !== stampId)
      }
    }))
    if (ok) {
      toast(tp(locale, 'studio.deleted'), 'info')
      setSelectedDetail(null)
    }
  }

  const chapterIcon = (id: PassportChapterId) => {
    switch (id) {
      case 'cover':
        return <BookOpen size={15} aria-hidden="true" />
      case 'bio':
        return <Award size={15} aria-hidden="true" />
      case 'map':
        return <Globe2 size={15} aria-hidden="true" />
      case 'entry':
        return <Stamp size={15} aria-hidden="true" />
      case 'provinces':
        return <Grid size={15} aria-hidden="true" />
      case 'cities':
        return <MapPin size={15} aria-hidden="true" />
      case 'milestones':
        return <Compass size={15} aria-hidden="true" />
      case 'combos':
        return <Layers size={15} aria-hidden="true" />
      case 'custom':
        return <Edit3 size={15} aria-hidden="true" />
    }
  }

  const renderInnerChapter = () => {
    switch (currentChapter) {
      case 'bio': {
        const safeName = maskSensitiveText(snapshot.profile.displayName, privacyMode) || '—'
        const safeCity = maskSensitiveText(snapshot.profile.homeCity, privacyMode) || '—'
        const safeMotto = maskSensitiveText(snapshot.profile.motto, privacyMode) || '—'
        const defaultArchiveNo = `AS-${snapshot.profile.createdAt.slice(0, 4)}01`
        const archiveNo = privacyMode
          ? PRIVACY_MASK_TEXT
          : snapshot.profile.passportArchiveNo?.trim() || defaultArchiveNo
        const expiryDisplay = snapshot.profile.passportExpiryDate
          ? formatStampDate(snapshot.profile.passportExpiryDate, locale)
          : tp(locale, 'bio.unset')
        const canEditBio = !isReadOnly && !privacyMode

        return (
          <div className="asp-bio-grid">
            <div className="asp-bio-portrait">
              <div className="asp-bio-monogram" aria-hidden="true">
                <svg viewBox="0 0 120 150" width="112" height="140">
                  <rect x="4" y="4" width="112" height="142" rx="8" fill="#E8DCC3" stroke="#B69F72" strokeWidth="1.8" />
                  <circle cx="60" cy="54" r="24" fill="none" stroke="#8A6422" strokeWidth="2.2" />
                  <path d="M 24 128 Q 60 94 96 128" fill="none" stroke="#8A6422" strokeWidth="2.2" />
                  <text
                    x="60"
                    y="62"
                    textAnchor="middle"
                    fill="#7A5414"
                    fontSize="24"
                    fontWeight="800"
                    fontFamily="'Noto Serif SC', Georgia, serif"
                  >
                    {privacyMode ? '•' : safeName.slice(0, 1).toUpperCase()}
                  </text>
                </svg>
              </div>
              <div className="asp-bio-stats">
                <div className="asp-bio-stat-box">
                  <span className="asp-bio-stat-num tnum">{derived.totalUnlockedStamps}</span>
                  <span className="asp-bio-stat-lbl">{tp(locale, 'bio.stamps')}</span>
                </div>
                <div className="asp-bio-stat-box">
                  <span className="asp-bio-stat-num tnum">{derived.countryStamps.length}</span>
                  <span className="asp-bio-stat-lbl">{tp(locale, 'bio.countries')}</span>
                </div>
                <div className="asp-bio-stat-box">
                  <span className="asp-bio-stat-num tnum">{derived.litProvinceCount}/34</span>
                  <span className="asp-bio-stat-lbl">{tp(locale, 'bio.provinces')}</span>
                </div>
                <div className="asp-bio-stat-box">
                  <span className="asp-bio-stat-num tnum">{derived.cityStamps.length}</span>
                  <span className="asp-bio-stat-lbl">{tp(locale, 'bio.cities')}</span>
                </div>
              </div>
            </div>

            <div className="asp-bio-main">
              {isReadOnly ? (
                <div className="asp-bio-notice" role="status">
                  <Lock size={14} aria-hidden="true" />
                  <span>{tp(locale, 'bio.readOnlyNotice')}</span>
                </div>
              ) : privacyMode ? (
                <div className="asp-bio-notice" role="status">
                  <EyeOff size={14} aria-hidden="true" />
                  <span>{tp(locale, 'bio.privacyNotice')}</span>
                </div>
              ) : !bioEditing ? (
                <div className="asp-bio-hint">
                  <Edit3 size={13} aria-hidden="true" />
                  <span>{tp(locale, 'bio.clickHint')}</span>
                </div>
              ) : null}

              {bioEditing && canEditBio ? (
                <form
                  className="asp-bio-edit-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void handleSaveBio()
                  }}
                  data-testid="passport-bio-edit-form"
                >
                  <div className="asp-bio-fields">
                    <label className="asp-bio-edit-field">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.holder')}</span>
                      <input
                        ref={bioDisplayNameRef}
                        type="text"
                        className="asp-paper-input"
                        value={bioDisplayName}
                        onChange={(e) => setBioDisplayName(e.target.value)}
                        onKeyDown={handleBioKeyDown}
                        placeholder={tp(locale, 'bio.holderPlaceholder')}
                        data-testid="passport-bio-input-displayName"
                      />
                    </label>
                    <label className="asp-bio-edit-field">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.passportNo')}</span>
                      <input
                        ref={bioArchiveNoRef}
                        type="text"
                        className="asp-paper-input tnum as-mono"
                        value={bioArchiveNo}
                        onChange={(e) => setBioArchiveNo(e.target.value)}
                        onKeyDown={handleBioKeyDown}
                        placeholder={defaultArchiveNo}
                        data-testid="passport-bio-input-passportArchiveNo"
                      />
                    </label>
                    <label className="asp-bio-edit-field">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.home')}</span>
                      <input
                        ref={bioHomeCityRef}
                        type="text"
                        className="asp-paper-input"
                        value={bioHomeCity}
                        onChange={(e) => setBioHomeCity(e.target.value)}
                        onKeyDown={handleBioKeyDown}
                        placeholder={tp(locale, 'bio.homePlaceholder')}
                        data-testid="passport-bio-input-homeCity"
                      />
                    </label>
                    <label className="asp-bio-edit-field">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.expiry')}</span>
                      <input
                        ref={bioExpiryDateRef}
                        type="date"
                        className="asp-paper-input tnum"
                        value={bioExpiryDate}
                        onChange={(e) => setBioExpiryDate(e.target.value)}
                        onKeyDown={handleBioKeyDown}
                        data-testid="passport-bio-input-passportExpiryDate"
                      />
                    </label>
                    <div className="asp-bio-field-static">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.issued')}</span>
                      <span className="asp-bio-field-value tnum">
                        {formatStampDate(snapshot.profile.createdAt.slice(0, 10), locale)}
                      </span>
                    </div>
                    <label className="asp-bio-edit-field asp-bio-motto">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.motto')}</span>
                      <input
                        ref={bioMottoRef}
                        type="text"
                        className="asp-paper-input"
                        value={bioMotto}
                        onChange={(e) => setBioMotto(e.target.value)}
                        onKeyDown={handleBioKeyDown}
                        placeholder={tp(locale, 'bio.mottoPlaceholder')}
                        data-testid="passport-bio-input-motto"
                      />
                    </label>
                  </div>

                  <div className="asp-bio-edit-actions">
                    <button
                      type="button"
                      className="asp-paper-btn"
                      onClick={cancelBioEdit}
                      disabled={bioSaving}
                      data-testid="passport-bio-cancel-btn"
                    >
                      <X size={14} aria-hidden="true" />
                      <span>{tp(locale, 'action.cancel')}</span>
                    </button>
                    <button
                      type="submit"
                      className="asp-paper-btn asp-paper-btn-primary"
                      disabled={bioSaving}
                      data-testid="passport-bio-save-btn"
                    >
                      <Check size={14} aria-hidden="true" />
                      <span>{tp(locale, 'action.save')}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="asp-bio-fields" data-testid="passport-bio-fields">
                  <button
                    type="button"
                    className="asp-bio-field-btn"
                    disabled={isReadOnly}
                    onClick={() => startBioEdit('displayName')}
                    aria-label={`${tp(locale, 'bio.holder')}: ${safeName} (${tp(locale, 'action.edit')})`}
                    data-testid="passport-bio-field-displayName"
                  >
                    <span className="asp-bio-field-head">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.holder')}</span>
                      <Edit3 size={13} className="asp-bio-field-cue" aria-hidden="true" />
                    </span>
                    <span className="asp-bio-field-value">{safeName}</span>
                  </button>

                  <button
                    type="button"
                    className="asp-bio-field-btn"
                    disabled={isReadOnly}
                    onClick={() => startBioEdit('passportArchiveNo')}
                    aria-label={`${tp(locale, 'bio.passportNo')}: ${archiveNo} (${tp(locale, 'action.edit')})`}
                    data-testid="passport-bio-field-passportArchiveNo"
                  >
                    <span className="asp-bio-field-head">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.passportNo')}</span>
                      <Edit3 size={13} className="asp-bio-field-cue" aria-hidden="true" />
                    </span>
                    <span className="asp-bio-field-value tnum as-mono">{archiveNo}</span>
                  </button>

                  <button
                    type="button"
                    className="asp-bio-field-btn"
                    disabled={isReadOnly}
                    onClick={() => startBioEdit('homeCity')}
                    aria-label={`${tp(locale, 'bio.home')}: ${safeCity} (${tp(locale, 'action.edit')})`}
                    data-testid="passport-bio-field-homeCity"
                  >
                    <span className="asp-bio-field-head">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.home')}</span>
                      <Edit3 size={13} className="asp-bio-field-cue" aria-hidden="true" />
                    </span>
                    <span className="asp-bio-field-value">{safeCity}</span>
                  </button>

                  <button
                    type="button"
                    className="asp-bio-field-btn"
                    disabled={isReadOnly}
                    onClick={() => startBioEdit('passportExpiryDate')}
                    aria-label={`${tp(locale, 'bio.expiry')}: ${expiryDisplay} (${tp(locale, 'action.edit')})`}
                    data-testid="passport-bio-field-passportExpiryDate"
                  >
                    <span className="asp-bio-field-head">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.expiry')}</span>
                      <Edit3 size={13} className="asp-bio-field-cue" aria-hidden="true" />
                    </span>
                    <span className="asp-bio-field-value tnum">{expiryDisplay}</span>
                  </button>

                  <div className="asp-bio-field-static">
                    <span className="asp-bio-field-label">{tp(locale, 'bio.issued')}</span>
                    <span className="asp-bio-field-value tnum">
                      {formatStampDate(snapshot.profile.createdAt.slice(0, 10), locale)}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="asp-bio-field-btn asp-bio-motto"
                    disabled={isReadOnly}
                    onClick={() => startBioEdit('motto')}
                    aria-label={`${tp(locale, 'bio.motto')}: ${safeMotto} (${tp(locale, 'action.edit')})`}
                    data-testid="passport-bio-field-motto"
                  >
                    <span className="asp-bio-field-head">
                      <span className="asp-bio-field-label">{tp(locale, 'bio.motto')}</span>
                      <Edit3 size={13} className="asp-bio-field-cue" aria-hidden="true" />
                    </span>
                    <span className="asp-bio-field-value">{safeMotto}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )
      }

      case 'map':
        return (
          <div className="asp-map-spread">
            <div className="asp-map-head">
              <span className="asp-paper-sub">{tp(locale, 'map.caption')}</span>
              <span className="asp-paper-badge tnum">
                {tp(locale, 'map.visited', { n: visitedCountryCount })}
              </span>
            </div>
            <WorldVectorMap
              countryFills={mapCountryFills}
              height={320}
              ariaLabel={tp(locale, 'chapter.map')}
              onCountryClick={(code) => {
                const match = derived.countryStamps.find((c) => c.countryCode === code)
                if (match) {
                  setSelectedDetail({ type: 'country', record: match, collected: true })
                } else {
                  const meta = COUNTRY_BY_CODE.get(code)
                  if (meta && code !== derived.issuerCountryCode) {
                    setSelectedDetail({
                      type: 'country',
                      collected: false,
                      record: {
                        id: `stamp-country-unlit-${code}`,
                        countryCode: code,
                        nameZh: meta.nameZh,
                        nameEn: meta.nameEn,
                        nativeStampName: meta.nativeStampName,
                        shape: meta.stampShape,
                        colorHex: meta.stampColor,
                        firstVisitedAt: '',
                        lastVisitedAt: '',
                        visitCount: 0,
                        totalStayDays: 0,
                        portOfEntry: code,
                        isBackfilled: false
                      }
                    })
                  }
                }
              }}
            />
            {derived.countryStamps.length > 0 && (
              <div className="asp-country-pill-row">
                {derived.countryStamps.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="asp-paper-chip"
                    onClick={() => setSelectedDetail({ type: 'country', record: c, collected: true })}
                  >
                    <span>{locale === 'zh-CN' ? c.nameZh : c.nameEn}</span>
                    <span className="tnum" style={{ opacity: 0.72 }}>
                      {c.countryCode}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )

      case 'entry':
        return (
          <div className="as-stack" style={{ gap: 14 }}>
            <div className="asp-spread-toolbar">
              <div className="asp-paper-segmented" role="group">
                <button
                  type="button"
                  aria-pressed={entryDirection === 'entry'}
                  onClick={() => setEntryDirection('entry')}
                >
                  {tp(locale, 'entry.entry')}
                </button>
                <button
                  type="button"
                  aria-pressed={entryDirection === 'exit'}
                  onClick={() => setEntryDirection('exit')}
                >
                  {tp(locale, 'entry.exit')}
                </button>
              </div>
              <button
                type="button"
                className="asp-paper-chip"
                onClick={() => setShowUncollectedCountries((v) => !v)}
              >
                {showUncollectedCountries ? tp(locale, 'action.showCollected') : tp(locale, 'action.showAll')}
              </button>
            </div>

            {displayedCountryStamps.length === 0 ? (
              <div className="asp-paper-empty">
                <Stamp size={28} aria-hidden="true" />
                <p>{tp(locale, 'entry.empty')}</p>
              </div>
            ) : (
              <div className="asp-stamp-grid">
                {displayedCountryStamps.map(({ record, collected }) => (
                  <button
                    key={record.id}
                    type="button"
                    className={`asp-stamp-tile${collected ? '' : ' is-uncollected'}`}
                    onClick={() => setSelectedDetail({ type: 'country', record, collected })}
                  >
                    <CountryStampSvg
                      record={record}
                      locale={locale}
                      privacyMode={privacyMode}
                      collected={collected}
                      direction={entryDirection}
                      size={162}
                    />
                    <span className="asp-stamp-tile-label">
                      {locale === 'zh-CN' ? record.nameZh : record.nameEn}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )

      case 'provinces':
        return (
          <ChinaProvinceSealGrid
            seals={derived.provinceSeals}
            litCount={derived.litProvinceCount}
            locale={locale}
            selectedCode={selectedDetail?.type === 'province' ? selectedDetail.record.code : null}
            onSelectProvince={(seal) => setSelectedDetail({ type: 'province', record: seal })}
          />
        )

      case 'cities':
        return (
          <div className="as-stack" style={{ gap: 14 }}>
            <div className="asp-spread-toolbar">
              <span className="asp-paper-badge tnum">
                {tp(locale, 'city.collected', { n: derived.cityStamps.length })}
              </span>
              <button
                type="button"
                className="asp-paper-chip"
                onClick={() => setShowUncollectedCities((v) => !v)}
              >
                {showUncollectedCities ? tp(locale, 'action.showCollected') : tp(locale, 'action.showAll')}
              </button>
            </div>

            {displayedCityStamps.length === 0 ? (
              <div className="asp-paper-empty">
                <MapPin size={28} aria-hidden="true" />
                <p>{tp(locale, 'city.empty')}</p>
              </div>
            ) : (
              <div className="asp-stamp-grid">
                {displayedCityStamps.map(({ record, collected }) => (
                  <button
                    key={record.id}
                    type="button"
                    className={`asp-stamp-tile${collected ? '' : ' is-uncollected'}`}
                    onClick={() => setSelectedDetail({ type: 'city', record, collected })}
                  >
                    <CityStampSvg
                      record={record}
                      locale={locale}
                      collected={collected}
                      size={148}
                    />
                    <span className="asp-stamp-tile-label">
                      {locale === 'zh-CN' ? record.nameZh : record.nameEn}
                    </span>
                    <span className="asp-stamp-tile-meta">
                      {record.normalizedRoute ? tp(locale, 'city.route') : tp(locale, 'city.motif')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )

      case 'milestones':
        return (
          <div className="asp-stamp-grid asp-grid-milestones">
            {derived.specialMilestones.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`asp-stamp-tile${m.unlocked ? '' : ' is-uncollected'}`}
                onClick={() => setSelectedDetail({ type: 'milestone', record: m })}
              >
                <MilestoneStampSvg
                  milestone={m}
                  locale={locale}
                  privacyMode={privacyMode}
                  size={172}
                />
              </button>
            ))}
          </div>
        )

      case 'combos':
        return (
          <div className="asp-combo-grid">
            {derived.comboProgress.map((progress) => {
              const matchedSet = new Set(progress.matchedIds)
              return (
                <button
                  key={progress.set.id}
                  type="button"
                  className={`asp-combo-card${progress.unlocked ? ' is-unlocked' : ''}`}
                  onClick={() => setSelectedDetail({ type: 'combo', record: progress })}
                >
                  <ComboStampSvg progress={progress} locale={locale} size={186} />
                  <div className="asp-combo-members">
                    {progress.set.requiredIds.map((id) => {
                      const lit = matchedSet.has(id)
                      return (
                        <span key={id} className={`asp-member-badge${lit ? ' is-lit' : ''}`}>
                          {resolveMemberName(progress.set.requiredType, id, locale)}
                        </span>
                      )
                    })}
                  </div>
                </button>
              )
            })}
          </div>
        )

      case 'custom':
        return (
          <div className="asp-stamp-grid">
            {derived.customStamps.map((st) => (
              <button
                key={st.id}
                type="button"
                className="asp-stamp-tile"
                onClick={() => setSelectedDetail({ type: 'custom', record: st })}
              >
                <CustomStampSvg
                  stamp={st}
                  locale={locale}
                  privacyMode={privacyMode}
                  size={162}
                />
              </button>
            ))}
            <button
              type="button"
              className="asp-blank-page-slot"
              onClick={() => {
                setEditingCustomStamp(null)
                setStudioOpen(true)
              }}
              data-testid="passport-add-custom-stamp"
            >
              <Plus size={24} aria-hidden="true" />
              <span>{tp(locale, 'custom.empty')}</span>
            </button>
          </div>
        )

      default:
        return null
    }
  }

  return (
    <section
      className="as-page asp-root"
      data-as-theme={theme}
      data-testid="passport-view"
    >
      {/* Top Header & Actions */}
      <header className="asp-header">
        <div>
          <span className="as-eyebrow">{tp(locale, 'cover.republic')}</span>
          <h1 className="as-page-title">{tp(locale, 'title')}</h1>
          <p className="as-muted" style={{ margin: '2px 0 0', fontSize: '0.88rem' }}>
            {tp(locale, 'subtitle')}
          </p>
        </div>

        <div className="asp-header-actions">
          <button
            type="button"
            className="as-btn as-btn-sm"
            onClick={handleReplayQuick}
            data-testid="passport-replay-ceremony-btn"
          >
            <Sparkles size={16} aria-hidden="true" />
            <span>{tp(locale, 'action.replay')}</span>
          </button>
          <button
            type="button"
            className="as-btn as-btn-sm"
            onClick={() => {
              setEditingCustomStamp(null)
              setStudioOpen(true)
            }}
            data-testid="passport-open-studio-btn"
          >
            <Edit3 size={16} aria-hidden="true" />
            <span>{tp(locale, 'action.studio')}</span>
          </button>
          <button
            type="button"
            className="as-btn as-btn-sm as-btn-primary"
            onClick={handleExportPng}
            disabled={exporting}
            data-testid="passport-export-png-btn"
          >
            <Download size={16} aria-hidden="true" />
            <span>{exporting ? tp(locale, 'action.exporting') : tp(locale, 'action.export')}</span>
          </button>
        </div>
      </header>

      {/* Chapter Navigation Rail */}
      <nav className="asp-chapter-rail" aria-label={tp(locale, 'nav.chapters')}>
        {CHAPTERS.map((ch, idx) => (
          <button
            key={ch.id}
            type="button"
            className={`asp-chapter-pill${idx === chapterIndex ? ' is-active' : ''}`}
            aria-current={idx === chapterIndex ? 'page' : undefined}
            onClick={() => goToChapter(idx)}
            data-testid={`passport-chapter-${ch.id}`}
          >
            {chapterIcon(ch.id)}
            <span>{tp(locale, ch.labelKey)}</span>
          </button>
        ))}
      </nav>

      {/* Main Passport Book: Cover or Inner Guilloché Spread */}
      {currentChapter === 'cover' ? (
        <PassportBookCover
          coverTheme={coverTheme}
          onChangeCover={handleChangeCover}
          onOpenBook={() => goToChapter(1)}
          holderName={snapshot.profile.displayName}
          totalStamps={derived.totalUnlockedStamps}
          locale={locale}
          privacyMode={privacyMode}
        />
      ) : (
        <PassportSpreadShell
          coverTheme={coverTheme}
          pageTitle={tp(locale, CHAPTERS[chapterIndex].labelKey)}
          pageNumber={chapterIndex}
          totalPages={CHAPTERS.length - 1}
          flipDir={flipDir}
          locale={locale}
          canPrev={chapterIndex > 0}
          canNext={chapterIndex < CHAPTERS.length - 1}
          onPrev={() => goToChapter(chapterIndex - 1)}
          onNext={() => goToChapter(chapterIndex + 1)}
          headerExtra={
            currentChapter === 'bio' ? (
              bioEditing ? (
                <span className="asp-paper-badge" data-testid="passport-bio-editing-badge">
                  <Edit3 size={13} aria-hidden="true" />
                  <span>{tp(locale, 'bio.editing')}</span>
                </span>
              ) : (
                <button
                  type="button"
                  className="asp-paper-chip asp-bio-header-edit-btn"
                  disabled={isReadOnly}
                  onClick={() => startBioEdit('displayName')}
                  data-testid="passport-bio-edit-btn"
                >
                  <Edit3 size={14} aria-hidden="true" />
                  <span>{tp(locale, 'bio.edit')}</span>
                </button>
              )
            ) : undefined
          }
        >
          {renderInnerChapter()}
        </PassportSpreadShell>
      )}

      {/* Stamp Detail Modal */}
      <Modal
        open={Boolean(selectedDetail)}
        onClose={() => setSelectedDetail(null)}
        title={tp(locale, 'detail.title')}
        size="sm"
        closeLabel={tp(locale, 'action.close')}
        testId="passport-stamp-detail-modal"
      >
        {selectedDetail && (
          <div className="asp-detail-modal">
            <div className="asp-detail-stage">
              {selectedDetail.type === 'country' && (
                <CountryStampSvg
                  record={selectedDetail.record}
                  locale={locale}
                  privacyMode={privacyMode}
                  collected={selectedDetail.collected}
                  direction={entryDirection}
                  size={200}
                  tilt={false}
                />
              )}
              {selectedDetail.type === 'province' && (
                <ProvinceSealSvg seal={selectedDetail.record} locale={locale} size={112} />
              )}
              {selectedDetail.type === 'city' && (
                <CityStampSvg
                  record={selectedDetail.record}
                  locale={locale}
                  collected={selectedDetail.collected}
                  size={184}
                  tilt={false}
                />
              )}
              {selectedDetail.type === 'milestone' && (
                <MilestoneStampSvg
                  milestone={selectedDetail.record}
                  locale={locale}
                  privacyMode={privacyMode}
                  size={210}
                />
              )}
              {selectedDetail.type === 'combo' && (
                <ComboStampSvg progress={selectedDetail.record} locale={locale} size={220} />
              )}
              {selectedDetail.type === 'custom' && (
                <CustomStampSvg
                  stamp={selectedDetail.record}
                  locale={locale}
                  privacyMode={privacyMode}
                  size={196}
                  tilt={false}
                />
              )}
            </div>

            {selectedDetail.type === 'country' && (
              <div className="as-stack" style={{ gap: 8 }}>
                <div className="asp-detail-kv">
                  <span>{locale === 'zh-CN' ? selectedDetail.record.nameZh : selectedDetail.record.nameEn}</span>
                  <span className="tnum as-mono">{selectedDetail.record.countryCode}</span>
                </div>
                {selectedDetail.collected && (
                  <>
                    <div className="asp-detail-kv">
                      <span className="as-muted">{tp(locale, 'detail.date')}</span>
                      <span className="tnum">{formatStampDate(selectedDetail.record.firstVisitedAt, locale)}</span>
                    </div>
                    <div className="asp-detail-kv">
                      <span className="as-muted">{tp(locale, 'entry.port')}</span>
                      <span className="tnum">
                        {derivePortCode(selectedDetail.record.portOfEntry, selectedDetail.record.countryCode, privacyMode)}
                      </span>
                    </div>
                    <div className="asp-detail-kv">
                      <span className="as-muted">{tp(locale, 'entry.visits', { n: selectedDetail.record.visitCount })}</span>
                      <span className="tnum">{tp(locale, 'entry.stay', { n: selectedDetail.record.totalStayDays })}</span>
                    </div>
                  </>
                )}
                <div className="asp-detail-actions">
                  <button
                    type="button"
                    className="as-btn as-btn-sm"
                    disabled={isReadOnly}
                    onClick={() => {
                      const rec = selectedDetail.record
                      setBackfillTarget({
                        targetId: `country:${rec.countryCode}`,
                        label: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                        currentDate: rec.firstVisitedAt || undefined,
                        allowClear: selectedDetail.collected,
                        unvisitedCountryCode: selectedDetail.collected ? undefined : rec.countryCode,
                        ceremony: {
                          kind: 'entry',
                          id: rec.id,
                          title: rec.nativeStampName,
                          subtitle: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                          date: rec.firstVisitedAt,
                          color: rec.colorHex
                        }
                      })
                    }}
                  >
                    <Calendar size={15} aria-hidden="true" />
                    <span>{tp(locale, 'action.backfill')}</span>
                  </button>
                  {selectedDetail.collected && (
                    <button
                      type="button"
                      className="as-btn as-btn-sm as-btn-primary"
                      onClick={() => {
                        const rec = selectedDetail.record
                        setSelectedDetail(null)
                        triggerCeremony({
                          kind: 'entry',
                          id: rec.id,
                          title: rec.nativeStampName,
                          subtitle: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                          date: rec.firstVisitedAt,
                          color: rec.colorHex
                        })
                      }}
                    >
                      <Sparkles size={15} aria-hidden="true" />
                      <span>{tp(locale, 'action.replay')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedDetail.type === 'province' && (
              <div className="as-stack" style={{ gap: 8 }}>
                <div className="asp-detail-kv">
                  <span>{locale === 'zh-CN' ? selectedDetail.record.nameZh : selectedDetail.record.nameEn}</span>
                  <span className="as-badge">
                    {selectedDetail.record.lit ? tp(locale, 'detail.collected') : tp(locale, 'detail.uncollected')}
                  </span>
                </div>
                {selectedDetail.record.lit && (
                  <div className="asp-detail-kv">
                    <span className="as-muted">{tp(locale, 'prov.first')}</span>
                    <span className="tnum">{formatStampDate(selectedDetail.record.firstVisitedAt, locale)}</span>
                  </div>
                )}
                <div className="asp-detail-actions">
                  <button
                    type="button"
                    className="as-btn as-btn-sm"
                    disabled={isReadOnly}
                    onClick={() => {
                      const rec = selectedDetail.record
                      setBackfillTarget({
                        targetId: `province:${rec.code}`,
                        label: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                        currentDate: rec.firstVisitedAt,
                        allowClear: rec.lit,
                        unvisitedProvinceCode: rec.lit ? undefined : rec.code,
                        ceremony: {
                          kind: 'province',
                          id: `province-${rec.code}`,
                          title: rec.sealChar,
                          subtitle: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                          date: rec.firstVisitedAt
                        }
                      })
                    }}
                  >
                    <Calendar size={15} aria-hidden="true" />
                    <span>{tp(locale, 'action.backfill')}</span>
                  </button>
                  {selectedDetail.record.lit && (
                    <button
                      type="button"
                      className="as-btn as-btn-sm as-btn-primary"
                      onClick={() => {
                        const rec = selectedDetail.record
                        setSelectedDetail(null)
                        triggerCeremony({
                          kind: 'province',
                          id: `province-${rec.code}`,
                          title: rec.sealChar,
                          subtitle: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                          date: rec.firstVisitedAt
                        })
                      }}
                    >
                      <Sparkles size={15} aria-hidden="true" />
                      <span>{tp(locale, 'action.replay')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedDetail.type === 'city' && (
              <div className="as-stack" style={{ gap: 8 }}>
                <div className="asp-detail-kv">
                  <span>{locale === 'zh-CN' ? selectedDetail.record.nameZh : selectedDetail.record.nameEn}</span>
                  <span className="tnum">{selectedDetail.record.countryCode}</span>
                </div>
                <p className="as-muted" style={{ margin: 0, fontSize: '0.86rem' }}>
                  {locale === 'zh-CN' ? selectedDetail.record.taglineZh : selectedDetail.record.taglineEn}
                </p>
                <div className="asp-detail-actions">
                  <button
                    type="button"
                    className="as-btn as-btn-sm"
                    disabled={isReadOnly}
                    onClick={() => {
                      const rec = selectedDetail.record
                      setBackfillTarget({
                        targetId: `city:${rec.cityId}`,
                        label: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                        currentDate: rec.firstVisitedAt || undefined,
                        allowClear: selectedDetail.collected,
                        unvisitedCityId: selectedDetail.collected ? undefined : rec.cityId,
                        ceremony: {
                          kind: 'city',
                          id: rec.id,
                          title: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                          subtitle: locale === 'zh-CN' ? rec.taglineZh : rec.taglineEn,
                          date: rec.firstVisitedAt
                        }
                      })
                    }}
                  >
                    <Calendar size={15} aria-hidden="true" />
                    <span>{tp(locale, 'action.backfill')}</span>
                  </button>
                  {selectedDetail.collected && (
                    <button
                      type="button"
                      className="as-btn as-btn-sm as-btn-primary"
                      onClick={() => {
                        const rec = selectedDetail.record
                        setSelectedDetail(null)
                        triggerCeremony({
                          kind: 'city',
                          id: rec.id,
                          title: locale === 'zh-CN' ? rec.nameZh : rec.nameEn,
                          subtitle: locale === 'zh-CN' ? rec.taglineZh : rec.taglineEn,
                          date: rec.firstVisitedAt
                        })
                      }}
                    >
                      <Sparkles size={15} aria-hidden="true" />
                      <span>{tp(locale, 'action.replay')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedDetail.type === 'milestone' && (
              <div className="as-stack" style={{ gap: 8 }}>
                <div className="asp-detail-kv">
                  <span>{locale === 'zh-CN' ? selectedDetail.record.titleZh : selectedDetail.record.titleEn}</span>
                  <span className="tnum as-gold-text">{selectedDetail.record.valueLabel}</span>
                </div>
                {selectedDetail.record.unlocked && (
                  <div className="asp-detail-actions">
                    <button
                      type="button"
                      className="as-btn as-btn-sm as-btn-primary"
                      onClick={() => {
                        const rec = selectedDetail.record
                        setSelectedDetail(null)
                        triggerCeremony({
                          kind: 'milestone',
                          id: rec.id,
                          title: locale === 'zh-CN' ? rec.titleZh : rec.titleEn,
                          subtitle: rec.valueLabel,
                          date: rec.achievedAt
                        })
                      }}
                    >
                      <Sparkles size={15} aria-hidden="true" />
                      <span>{tp(locale, 'action.replay')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {selectedDetail.type === 'combo' && (
              <div className="as-stack" style={{ gap: 10 }}>
                <div className="asp-detail-kv">
                  <span>{locale === 'zh-CN' ? selectedDetail.record.set.nameZh : selectedDetail.record.set.nameEn}</span>
                  <span className="as-badge tnum">
                    {selectedDetail.record.progressCount} / {selectedDetail.record.totalRequired}
                  </span>
                </div>
                <p className="as-muted" style={{ margin: 0, fontSize: '0.85rem' }}>
                  {locale === 'zh-CN' ? selectedDetail.record.set.subtitleZh : selectedDetail.record.set.subtitleEn}
                </p>
                <div className="asp-combo-members">
                  {selectedDetail.record.set.requiredIds.map((id) => {
                    const lit = selectedDetail.record.matchedIds.includes(id)
                    return (
                      <span key={id} className={`asp-member-badge${lit ? ' is-lit' : ''}`}>
                        {resolveMemberName(selectedDetail.record.set.requiredType, id, locale)}
                      </span>
                    )
                  })}
                </div>
                <div className="asp-detail-actions">
                  <button
                    type="button"
                    className="as-btn as-btn-sm as-btn-primary"
                    onClick={() => {
                      const rec = selectedDetail.record
                      setSelectedDetail(null)
                      triggerCeremony({
                        kind: 'combo',
                        id: rec.set.id,
                        title: locale === 'zh-CN' ? rec.set.nameZh : rec.set.nameEn,
                        subtitle: locale === 'zh-CN' ? rec.set.subtitleZh : rec.set.subtitleEn,
                        color: rec.set.accentColor
                      })
                    }}
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    <span>{tp(locale, 'action.replay')}</span>
                  </button>
                </div>
              </div>
            )}

            {selectedDetail.type === 'custom' && (
              <div className="asp-detail-actions">
                <button
                  type="button"
                  className="as-btn as-btn-sm"
                  onClick={() => {
                    const realStamp =
                      snapshot.passport.customStamps.find((s) => s.id === selectedDetail.record.id) ??
                      selectedDetail.record
                    setSelectedDetail(null)
                    setEditingCustomStamp(realStamp)
                    setStudioOpen(true)
                  }}
                >
                  <Edit3 size={15} aria-hidden="true" />
                  <span>{tp(locale, 'action.edit')}</span>
                </button>
                <button
                  type="button"
                  className="as-btn as-btn-sm as-btn-primary"
                  onClick={() => {
                    const rec = selectedDetail.record
                    setSelectedDetail(null)
                    triggerCeremony({
                      kind: 'entry',
                      id: `custom-${rec.id}`,
                      title: rec.title,
                      subtitle: rec.subtitle ?? '',
                      date: rec.date,
                      color: rec.colorHex
                    })
                  }}
                >
                  <Sparkles size={15} aria-hidden="true" />
                  <span>{tp(locale, 'action.replay')}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Historical Date Backfill Modal */}
      <DateBackfillModal
        open={Boolean(backfillTarget)}
        onClose={() => setBackfillTarget(null)}
        stampLabel={backfillTarget?.label ?? ''}
        currentDate={backfillTarget?.currentDate}
        hasOverride={Boolean(
          backfillTarget && snapshot.passport.stampedDatesByTargetId[backfillTarget.targetId]
        )}
        allowClear={Boolean(backfillTarget?.allowClear)}
        locale={locale}
        isReadOnly={isReadOnly}
        onSaveDate={handleSaveBackfill}
        onClearOverride={handleClearBackfill}
      />

      {/* Custom Commemorative Stamp Studio Modal */}
      <CustomStampStudioModal
        open={studioOpen}
        onClose={() => {
          setStudioOpen(false)
          setEditingCustomStamp(null)
        }}
        existingStamps={snapshot.passport.customStamps}
        editingStamp={editingCustomStamp}
        locale={locale}
        privacyMode={privacyMode}
        isReadOnly={isReadOnly}
        onSaveStamp={handleSaveCustomStamp}
        onDeleteStamp={handleDeleteCustomStamp}
      />
    </section>
  )
}
