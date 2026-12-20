import { useMemo, useState, type ChangeEvent } from 'react'
import {
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  MapPin,
  Route,
  ShieldCheck,
  Upload
} from 'lucide-react'
import {
  CHINA_PROVINCE_BY_CODE,
  CITY_CATALOG,
  COUNTRY_BY_CODE,
  COUNTRY_CATALOG,
  PRIVACY_MASK_TEXT,
  checkBlindBoxArrivals,
  discoverTrips,
  generateEntityId,
  maskSensitiveText,
  nearestCityAndCountry,
  parseExifFromArrayBuffer,
  parseFootprintCsv,
  parseGpx,
  t,
  type GpxParseResult,
  type PlaceVisit,
  type TrackSegment,
  type Trip
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'

type IntakeTab = 'exif' | 'gpx' | 'csv' | 'manual'

const MAX_INTAKE_FILE_BYTES = 25 * 1024 * 1024

interface ScannedExifItem {
  filename: string
  lat: number
  lng: number
  altitudeM?: number
  takenAt: string
  countryCode: string
  provinceCode?: string
  cityId?: string
  cityName: string
}

export function DataIntakeModal() {
  const {
    snapshot,
    locale,
    privacyMode,
    intakeModalOpen,
    setIntakeModalOpen,
    updateSnapshot,
    triggerCeremony,
    toast
  } = useAtlas()

  const [tab, setTab] = useState<IntakeTab>('manual')

  // EXIF batch state (metadata only — raw photos are never copied!)
  const [exifScanning, setExifScanning] = useState(false)
  const [exifMatches, setExifMatches] = useState<ScannedExifItem[]>([])
  const [exifSkipped, setExifSkipped] = useState(0)

  // GPX state
  const [gpxPreview, setGpxPreview] = useState<GpxParseResult | null>(null)
  const [gpxError, setGpxError] = useState<string | null>(null)

  // CSV state
  const [csvText, setCsvText] = useState('')
  const [csvVisits, setCsvVisits] = useState<PlaceVisit[]>([])
  const [csvSkipped, setCsvSkipped] = useState(0)
  const [csvError, setCsvError] = useState<string | null>(null)

  // Manual check-in state
  const [citySearch, setCitySearch] = useState('')
  const [selectedCityId, setSelectedCityId] = useState(CITY_CATALOG[0]?.id ?? '')
  const [customCountry, setCustomCountry] = useState('CN')
  const [customCityName, setCustomCityName] = useState('')
  const [arrivedDate, setArrivedDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [departedDate, setDepartedDate] = useState('')
  const [portOfEntry, setPortOfEntry] = useState('')
  const [notes, setNotes] = useState('')

  const matchingCities = useMemo(() => {
    const q = citySearch.trim().toLowerCase()
    if (!q) return CITY_CATALOG.slice(0, 24)
    return CITY_CATALOG.filter(
      (c) =>
        c.nameZh.toLowerCase().includes(q) ||
        c.nameEn.toLowerCase().includes(q) ||
        c.countryCode.toLowerCase().includes(q)
    ).slice(0, 24)
  }, [citySearch])

  const commitVisitsAndTracks = async (
    newVisits: PlaceVisit[],
    newTracks: TrackSegment[] = []
  ) => {
    if (newVisits.length === 0 && newTracks.length === 0) return

    const existingCountries = new Set(snapshot.visits.map((v) => v.countryCode))
    const existingProvinces = new Set(
      snapshot.visits.map((v) => v.provinceCode).filter((x): x is string => Boolean(x))
    )
    const homeCountry = snapshot.profile.homeCountryCode

    const ok = await updateSnapshot((prev) => {
      const mergedVisits = [...newVisits, ...prev.visits]
      const mergedTracks = [...newTracks, ...prev.tracks]
      const discovered = discoverTrips(mergedVisits, prev.profile.homeCoords)

      // Preserve ALL user-edited/manual trips and merge metadata (titles, notes, covers, postcards)
      // from matching existing auto-discovered trips so re-intake never destroys user edits.
      const manualTrips = prev.trips.filter((tr) => !tr.autoDiscovered)
      const prevAutoTrips = prev.trips.filter((tr) => tr.autoDiscovered)
      const manualVisitIds = new Set(manualTrips.flatMap((tr) => tr.visitIds))
      const matchedPrevAutoIds = new Set<string>()

      const mergedAutoTrips: Trip[] = []
      for (const fresh of discovered) {
        // Skip if all visits are already claimed by a user-curated/manual trip
        if (fresh.visitIds.length > 0 && fresh.visitIds.every((id) => manualVisitIds.has(id))) {
          continue
        }
        const existingAuto = prevAutoTrips.find(
          (old) =>
            !matchedPrevAutoIds.has(old.id) &&
            (old.visitIds.some((id) => fresh.visitIds.includes(id)) ||
              (old.startedAt.slice(0, 10) === fresh.startedAt.slice(0, 10) &&
                old.countryCodes.some((cc) => fresh.countryCodes.includes(cc))))
        )
        if (existingAuto) {
          matchedPrevAutoIds.add(existingAuto.id)
          mergedAutoTrips.push({
            ...fresh,
            id: existingAuto.id,
            title: existingAuto.title,
            notes: existingAuto.notes,
            coverPhotoId: existingAuto.coverPhotoId,
            postcardCapsuleDate: existingAuto.postcardCapsuleDate,
            postcardMessage: existingAuto.postcardMessage,
            trackIds: Array.from(new Set([...existingAuto.trackIds, ...fresh.trackIds])),
            visitIds: Array.from(new Set([...existingAuto.visitIds, ...fresh.visitIds]))
          })
        } else {
          mergedAutoTrips.push(fresh)
        }
      }
      // Retain any previous auto trip that still has custom notes/postcard/cover even if unmatched
      for (const old of prevAutoTrips) {
        if (
          !matchedPrevAutoIds.has(old.id) &&
          (old.notes || old.coverPhotoId || old.postcardMessage || old.postcardCapsuleDate)
        ) {
          mergedAutoTrips.push(old)
        }
      }

      const candidateSnapshot = {
        ...prev,
        visits: mergedVisits,
        tracks: mergedTracks,
        trips: [...manualTrips, ...mergedAutoTrips]
      }
      const arrivalMatches = checkBlindBoxArrivals(candidateSnapshot)
      const arrivedById = new Map(arrivalMatches.map((m) => [m.ticketId, m.arrivedAt]))
      const updatedTickets = prev.blindBox.tickets.map((ticket) => {
        const arrivedAt = arrivedById.get(ticket.id)
        return arrivedAt
          ? { ...ticket, status: 'arrived' as const, arrivedAt }
          : ticket
      })

      return {
        ...candidateSnapshot,
        blindBox: {
          ...prev.blindBox,
          tickets: updatedTickets
        }
      }
    })

    if (!ok) return

    // Trigger stamping ceremony for the first newly unlocked foreign country or province
    const firstNewCountry = newVisits.find(
      (v) => v.countryCode !== homeCountry && !existingCountries.has(v.countryCode)
    )
    if (firstNewCountry) {
      const info = COUNTRY_BY_CODE.get(firstNewCountry.countryCode)
      if (info) {
        triggerCeremony({
          kind: 'entry',
          id: `country-${info.code}`,
          title: info.nativeStampName,
          subtitle: locale === 'zh-CN' ? info.nameZh : info.nameEn,
          date: firstNewCountry.arrivedAt.slice(0, 10),
          color: info.stampColor
        })
      }
    } else {
      const firstNewProvince = newVisits.find(
        (v) => v.provinceCode && !existingProvinces.has(v.provinceCode)
      )
      if (firstNewProvince?.provinceCode) {
        const provInfo = CHINA_PROVINCE_BY_CODE.get(firstNewProvince.provinceCode)
        triggerCeremony({
          kind: 'province',
          id: `province-${firstNewProvince.provinceCode}`,
          title: provInfo?.sealChar ?? firstNewProvince.cityName,
          subtitle: provInfo
            ? locale === 'zh-CN'
              ? provInfo.nameZh
              : provInfo.nameEn
            : firstNewProvince.provinceCode,
          date: firstNewProvince.arrivedAt.slice(0, 10),
          color: '#C83E2B'
        })
      }
    }

    toast(
      locale === 'zh-CN'
        ? `成功录入 ${newVisits.length} 条足迹${newTracks.length ? ` 与 ${newTracks.length} 条轨迹` : ''}`
        : `Imported ${newVisits.length} visit(s)${newTracks.length ? ` and ${newTracks.length} track(s)` : ''}`,
      'success'
    )
    setIntakeModalOpen(false)
  }

  const handleExifFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return

    setExifScanning(true)
    try {
      const found: ScannedExifItem[] = []
      let skipped = 0
      for (const file of files) {
        const buf = await file.arrayBuffer()
        const exif = parseExifFromArrayBuffer(buf)
        if (!exif.hasGps || exif.lat === undefined || exif.lng === undefined) {
          skipped++
          continue
        }
        const geo = nearestCityAndCountry(exif.lat, exif.lng)
        found.push({
          filename: file.name,
          lat: exif.lat,
          lng: exif.lng,
          altitudeM: exif.altitudeM,
          takenAt: exif.takenAt ?? new Date(file.lastModified || Date.now()).toISOString().slice(0, 10),
          countryCode: geo.countryCode,
          provinceCode: geo.provinceCode,
          cityId: geo.cityId,
          cityName: geo.cityName
        })
      }
      setExifMatches(found)
      setExifSkipped(skipped)
    } finally {
      setExifScanning(false)
    }
  }

  const handleImportExif = async () => {
    const visits: PlaceVisit[] = exifMatches.map((item) => ({
      id: generateEntityId('visit'),
      countryCode: item.countryCode,
      provinceCode: item.provinceCode,
      cityId: item.cityId,
      cityName: item.cityName,
      lat: item.lat,
      lng: item.lng,
      altitudeM: item.altitudeM,
      arrivedAt: item.takenAt,
      source: 'exif',
      photoIds: []
    }))
    setExifMatches([])
    await commitVisitsAndTracks(visits)
  }

  const handleGpxFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setGpxError(null)
    if (file.size > MAX_INTAKE_FILE_BYTES) {
      const msg =
        locale === 'zh-CN'
          ? 'GPX 文件超过 25 MB 上限，请精简轨迹后再导入。'
          : 'GPX file exceeds the 25 MB size limit. Please trim the track and retry.'
      setGpxPreview(null)
      setGpxError(msg)
      toast(msg, 'danger')
      return
    }
    try {
      const xml = await file.text()
      const parsed = parseGpx(xml)
      setGpxPreview(parsed)
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : locale === 'zh-CN'
            ? '无法解析 GPX 轨迹文件。'
            : 'Unable to parse GPX track file.'
      setGpxPreview(null)
      setGpxError(msg)
      toast(msg, 'danger')
    }
  }

  const handleImportGpx = async () => {
    if (!gpxPreview) return
    const trackId = generateEntityId('track')
    const visits: PlaceVisit[] = gpxPreview.clusteredVisits.map((cv) => ({
      id: generateEntityId('visit'),
      countryCode: cv.countryCode,
      provinceCode: cv.provinceCode,
      cityId: cv.cityId,
      cityName: cv.cityName,
      lat: cv.lat,
      lng: cv.lng,
      arrivedAt: cv.arrivedAt,
      departedAt: cv.departedAt,
      source: 'gpx',
      photoIds: []
    }))

    const track: TrackSegment = {
      id: trackId,
      name: gpxPreview.name || 'GPX Track',
      startedAt: gpxPreview.points[0]?.timestamp ?? new Date().toISOString(),
      endedAt: gpxPreview.points[gpxPreview.points.length - 1]?.timestamp ?? new Date().toISOString(),
      source: 'gpx',
      points: gpxPreview.points,
      distanceKm: gpxPreview.distanceKm,
      countryCodes: Array.from(new Set(visits.map((v) => v.countryCode))),
      cityIds: Array.from(
        new Set(visits.map((v) => v.cityId).filter((x): x is string => Boolean(x)))
      )
    }

    setGpxPreview(null)
    await commitVisitsAndTracks(visits, gpxPreview.points.length > 0 ? [track] : [])
  }

  const handleParseCsv = (raw: string) => {
    setCsvError(null)
    if (raw.length > MAX_INTAKE_FILE_BYTES || new TextEncoder().encode(raw).byteLength > MAX_INTAKE_FILE_BYTES) {
      const msg =
        locale === 'zh-CN'
          ? 'CSV 内容超过 25 MB 上限，请分批导入。'
          : 'CSV content exceeds the 25 MB size limit. Please split the file and retry.'
      setCsvVisits([])
      setCsvSkipped(0)
      setCsvError(msg)
      toast(msg, 'danger')
      return
    }
    setCsvText(raw)
    if (!raw.trim()) {
      setCsvVisits([])
      setCsvSkipped(0)
      return
    }
    try {
      const parsed = parseFootprintCsv(raw)
      setCsvVisits(parsed.visits)
      setCsvSkipped(parsed.skippedRows)
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : locale === 'zh-CN'
            ? '无法解析 CSV 足迹数据。'
            : 'Unable to parse CSV footprint data.'
      setCsvVisits([])
      setCsvSkipped(0)
      setCsvError(msg)
      toast(msg, 'danger')
    }
  }

  const handleCsvFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setCsvError(null)
    if (file.size > MAX_INTAKE_FILE_BYTES) {
      const msg =
        locale === 'zh-CN'
          ? 'CSV 文件超过 25 MB 上限，请分批导入。'
          : 'CSV file exceeds the 25 MB size limit. Please split the file and retry.'
      setCsvVisits([])
      setCsvSkipped(0)
      setCsvError(msg)
      toast(msg, 'danger')
      return
    }
    handleParseCsv(await file.text())
  }

  const handleManualSubmit = async () => {
    const picked = CITY_CATALOG.find((c) => c.id === selectedCityId)
    const country = COUNTRY_BY_CODE.get(picked ? picked.countryCode : customCountry)
    const cityName =
      customCityName.trim() ||
      (picked
        ? locale === 'zh-CN'
          ? picked.nameZh
          : picked.nameEn
        : country
          ? locale === 'zh-CN'
            ? country.nameZh
            : country.nameEn
          : customCountry)

    const visit: PlaceVisit = {
      id: generateEntityId('visit'),
      countryCode: picked?.countryCode ?? customCountry,
      provinceCode: picked?.provinceCode,
      cityId: customCityName.trim() ? undefined : picked?.id,
      cityName,
      lat: picked?.lat ?? country?.lat ?? 31.2304,
      lng: picked?.lng ?? country?.lng ?? 121.4737,
      arrivedAt: arrivedDate,
      departedAt: departedDate || undefined,
      source: 'manual',
      portOfEntry: portOfEntry.trim() || undefined,
      notes: notes.trim() || undefined,
      photoIds: []
    }

    setCustomCityName('')
    setPortOfEntry('')
    setNotes('')
    await commitVisitsAndTracks([visit])
  }

  return (
    <Modal
      open={intakeModalOpen}
      onClose={() => setIntakeModalOpen(false)}
      title={t(locale, 'intake.title')}
      size="lg"
      closeLabel={t(locale, 'common.close')}
      testId="data-intake-modal"
    >
      <div className="as-stack" style={{ gap: 16 }}>
        {/* Source Tabs */}
        <div className="as-segmented" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'manual'}
            onClick={() => setTab('manual')}
            data-testid="intake-tab-manual"
          >
            <MapPin size={14} aria-hidden="true" />
            <span>{t(locale, 'intake.manualTitle')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'exif'}
            onClick={() => setTab('exif')}
            data-testid="intake-tab-exif"
          >
            <Camera size={14} aria-hidden="true" />
            <span>{t(locale, 'intake.exifTitle')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'gpx'}
            onClick={() => setTab('gpx')}
            data-testid="intake-tab-gpx"
          >
            <Route size={14} aria-hidden="true" />
            <span>{t(locale, 'intake.gpxTitle')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'csv'}
            onClick={() => setTab('csv')}
            data-testid="intake-tab-csv"
          >
            <FileSpreadsheet size={14} aria-hidden="true" />
            <span>{t(locale, 'intake.csvTitle')}</span>
          </button>
        </div>

        {/* Tab 1: Manual Check-in */}
        {tab === 'manual' ? (
          <div className="as-stack" style={{ gap: 12 }}>
            <label className="as-field">
              <span className="as-label">
                {locale === 'zh-CN' ? '搜索精选城市（150+ 全球城市）' : 'Search Curated City (150+ Global Cities)'}
              </span>
              <input
                className="as-input"
                value={citySearch}
                onChange={(e) => setCitySearch(e.target.value)}
                placeholder={locale === 'zh-CN' ? '输入城市或国家代码，如 京都 / Paris / JP...' : 'Type city or code, e.g. Kyoto / Paris...'}
              />
            </label>

            <div className="as-row-wrap" style={{ gap: 6, maxHeight: 132, overflowY: 'auto' }}>
              {matchingCities.map((city) => (
                <button
                  key={city.id}
                  type="button"
                  className="as-chip"
                  aria-pressed={selectedCityId === city.id && !customCityName.trim()}
                  onClick={() => {
                    setSelectedCityId(city.id)
                    setCustomCountry(city.countryCode)
                    setCustomCityName('')
                  }}
                >
                  {locale === 'zh-CN' ? city.nameZh : city.nameEn}
                  <span className="as-faint">{city.countryCode}</span>
                </button>
              ))}
            </div>

            <div className="as-grid as-grid-2">
              <label className="as-field">
                <span className="as-label">
                  {locale === 'zh-CN' ? '或自填地点 / 小众城市' : 'Or Custom City / Place'}
                </span>
                <input
                  className="as-input"
                  value={privacyMode ? PRIVACY_MASK_TEXT : customCityName}
                  readOnly={privacyMode}
                  disabled={privacyMode}
                  onChange={(e) => setCustomCityName(e.target.value)}
                  placeholder={locale === 'zh-CN' ? '留空则使用上方选中城市' : 'Leave blank to use selected city'}
                />
              </label>

              <label className="as-field">
                <span className="as-label">{locale === 'zh-CN' ? '国家 / 地区' : 'Country / Territory'}</span>
                <select
                  className="as-select"
                  value={customCountry}
                  onChange={(e) => {
                    setCustomCountry(e.target.value)
                    setSelectedCityId('')
                  }}
                >
                  {COUNTRY_CATALOG.map((c) => (
                    <option key={c.code} value={c.code}>
                      {locale === 'zh-CN' ? `${c.nameZh} (${c.code})` : `${c.nameEn} (${c.code})`}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="as-grid as-grid-3">
              <label className="as-field">
                <span className="as-label">{locale === 'zh-CN' ? '抵达日期' : 'Arrival Date'}</span>
                <input
                  type="date"
                  className="as-input as-tnum"
                  value={arrivedDate}
                  onChange={(e) => setArrivedDate(e.target.value)}
                />
              </label>
              <label className="as-field">
                <span className="as-label">{locale === 'zh-CN' ? '离开日期（可选）' : 'Departure (optional)'}</span>
                <input
                  type="date"
                  className="as-input as-tnum"
                  value={departedDate}
                  onChange={(e) => setDepartedDate(e.target.value)}
                />
              </label>
              <label className="as-field">
                <span className="as-label">{locale === 'zh-CN' ? '入境口岸（可选）' : 'Port of Entry (optional)'}</span>
                <input
                  className="as-input"
                  value={privacyMode ? PRIVACY_MASK_TEXT : portOfEntry}
                  readOnly={privacyMode}
                  disabled={privacyMode}
                  onChange={(e) => setPortOfEntry(e.target.value)}
                  placeholder="NRT / CDG / PVG"
                />
              </label>
            </div>

            <label className="as-field">
              <span className="as-label">{locale === 'zh-CN' ? '旅途随记（可选）' : 'Notes (optional)'}</span>
              <input
                className="as-input"
                value={privacyMode ? PRIVACY_MASK_TEXT : notes}
                readOnly={privacyMode}
                disabled={privacyMode}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={locale === 'zh-CN' ? '写下关于这次抵达的一句话...' : 'A brief note about this arrival...'}
              />
            </label>

            <div className="as-row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="as-btn as-btn-primary"
                onClick={() => void handleManualSubmit()}
                data-testid="intake-manual-submit-btn"
              >
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>{locale === 'zh-CN' ? '立即打卡并点亮' : 'Check In & Illuminate'}</span>
              </button>
            </div>
          </div>
        ) : null}

        {/* Tab 2: Local EXIF Batch Scanner */}
        {tab === 'exif' ? (
          <div className="as-stack" style={{ gap: 12 }}>
            <div className="as-banner as-banner-gold">
              <ShieldCheck size={18} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
              <span>{t(locale, 'intake.exifNotice')}</span>
            </div>

            <label className="as-btn" style={{ width: 'fit-content', cursor: 'pointer' }}>
              <Upload size={16} aria-hidden="true" />
              <span>
                {exifScanning
                  ? t(locale, 'common.loading')
                  : locale === 'zh-CN'
                    ? '选择本地 JPEG 照片批量扫描'
                    : 'Select Local JPEG Photos to Scan'}
              </span>
              <input
                type="file"
                accept="image/jpeg,.jpg,.jpeg"
                multiple
                disabled={exifScanning}
                onChange={(e) => void handleExifFiles(e)}
                style={{ display: 'none' }}
              />
            </label>

            {exifMatches.length > 0 || exifSkipped > 0 ? (
              <div className="as-elevated as-stack" style={{ padding: 14, gap: 10 }}>
                <div className="as-row-wrap" style={{ justifyContent: 'space-between' }}>
                  <strong>
                    {locale === 'zh-CN'
                      ? `识别出 ${exifMatches.length} 条含 GPS 坐标的照片（忽略 ${exifSkipped} 张无坐标照片）`
                      : `Matched ${exifMatches.length} geotagged photo(s) (${exifSkipped} without GPS skipped)`}
                  </strong>
                  {exifMatches.length > 0 ? (
                    <button
                      type="button"
                      className="as-btn as-btn-primary as-btn-sm"
                      onClick={() => void handleImportExif()}
                    >
                      <span>{locale === 'zh-CN' ? '确认点亮全部足迹' : 'Import All Footprints'}</span>
                    </button>
                  ) : null}
                </div>

                <div className="as-stack" style={{ gap: 6, maxHeight: 200, overflowY: 'auto' }}>
                  {exifMatches.slice(0, 25).map((item, i) => (
                    <div key={`${item.filename}-${i}`} className="as-row" style={{ justifyContent: 'space-between', fontSize: '0.84rem' }}>
                      <span className="as-truncate">
                        <strong>{item.cityName}</strong> ({item.countryCode}) ·{' '}
                        {maskSensitiveText(item.filename, privacyMode)}
                      </span>
                      <span className="as-tnum as-muted">{item.takenAt.slice(0, 10)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Tab 3: GPX Importer */}
        {tab === 'gpx' ? (
          <div className="as-stack" style={{ gap: 12 }}>
            <label className="as-btn" style={{ width: 'fit-content', cursor: 'pointer' }}>
              <Upload size={16} aria-hidden="true" />
              <span>{locale === 'zh-CN' ? '选择 .gpx 轨迹文件' : 'Choose .gpx Track File'}</span>
              <input
                type="file"
                accept=".gpx,application/gpx+xml,text/xml"
                onChange={(e) => void handleGpxFile(e)}
                style={{ display: 'none' }}
              />
            </label>

            {gpxError ? (
              <div className="as-banner as-banner-danger" role="alert">
                <span>{gpxError}</span>
              </div>
            ) : null}

            {gpxPreview ? (
              <div className="as-elevated as-stack" style={{ padding: 14, gap: 10 }}>
                <strong>{maskSensitiveText(gpxPreview.name, privacyMode)}</strong>
                <div className="as-row-wrap as-muted as-tnum" style={{ gap: 14, fontSize: '0.85rem' }}>
                  <span>{gpxPreview.points.length} pts</span>
                  <span>{gpxPreview.distanceKm.toFixed(1)} km</span>
                  <span>
                    {locale === 'zh-CN'
                      ? `过滤漂移点 ${gpxPreview.droppedDriftPoints} 个`
                      : `Filtered ${gpxPreview.droppedDriftPoints} drift point(s)`}
                  </span>
                  <span>
                    {locale === 'zh-CN'
                      ? `聚类停留 ${gpxPreview.clusteredVisits.length} 处`
                      : `${gpxPreview.clusteredVisits.length} clustered stop(s)`}
                  </span>
                </div>
                <div className="as-row" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="as-btn as-btn-primary as-btn-sm"
                    onClick={() => void handleImportGpx()}
                  >
                    <span>{locale === 'zh-CN' ? '导入轨迹与停留点' : 'Import Track & Stops'}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Tab 4: CSV Importer */}
        {tab === 'csv' ? (
          <div className="as-stack" style={{ gap: 12 }}>
            <div className="as-row-wrap" style={{ justifyContent: 'space-between' }}>
              <label className="as-btn as-btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={15} aria-hidden="true" />
                <span>{locale === 'zh-CN' ? '选择 .csv 文件' : 'Choose .csv File'}</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void handleCsvFile(e)}
                  style={{ display: 'none' }}
                />
              </label>
              <span className="as-mono as-faint" style={{ fontSize: '0.76rem' }}>
                date,lat,lng,city,country,notes
              </span>
            </div>

            {csvError ? (
              <div className="as-banner as-banner-danger" role="alert">
                <span>{csvError}</span>
              </div>
            ) : null}

            <textarea
              className="as-textarea as-mono"
              value={privacyMode ? PRIVACY_MASK_TEXT : csvText}
              readOnly={privacyMode}
              disabled={privacyMode}
              onChange={(e) => handleParseCsv(e.target.value)}
              placeholder={'date,lat,lng,city,country,notes\n2025-10-03,35.0116,135.7681,Kyoto,JP,Autumn temple walk'}
            />

            {csvVisits.length > 0 ? (
              <div className="as-row-wrap" style={{ justifyContent: 'space-between' }}>
                <span className="as-muted as-tnum" style={{ fontSize: '0.84rem' }}>
                  {locale === 'zh-CN'
                    ? `已解析 ${csvVisits.length} 条足迹（跳过 ${csvSkipped} 行）`
                    : `Parsed ${csvVisits.length} visit(s) (${csvSkipped} skipped)`}
                </span>
                <button
                  type="button"
                  className="as-btn as-btn-primary as-btn-sm"
                  onClick={() => {
                    const batch = csvVisits
                    setCsvText('')
                    setCsvVisits([])
                    void commitVisitsAndTracks(batch)
                  }}
                >
                  <span>{locale === 'zh-CN' ? '导入 CSV 足迹' : 'Import CSV Visits'}</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
