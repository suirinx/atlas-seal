import { useState } from 'react'
import { Plus } from 'lucide-react'
import {
  CITY_CATALOG,
  COUNTRY_CATALOG,
  PRIVACY_MASK_TEXT,
  generateEntityId,
  t,
  type CustomMustVisitSpot,
  type MustVisitCategory
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'

const CATEGORIES: ReadonlyArray<{ id: MustVisitCategory; zh: string; en: string }> = [
  { id: 'heritage', zh: '人文遗产', en: 'Heritage' },
  { id: 'mountain', zh: '名山峻岭', en: 'Mountain' },
  { id: 'water', zh: '湖海江河', en: 'Water' },
  { id: 'island', zh: '岛屿海岸', en: 'Island' },
  { id: 'desert', zh: '大漠戈壁', en: 'Desert' },
  { id: 'cityscape', zh: '城市天际', en: 'Cityscape' },
  { id: 'culture', zh: '风物民俗', en: 'Culture' },
  { id: 'wildlife', zh: '自然野趣', en: 'Wildlife' },
  { id: 'aurora', zh: '极光星空', en: 'Aurora' },
  { id: 'architecture', zh: '建筑奇观', en: 'Architecture' }
]

export interface CustomSpotModalProps {
  open: boolean
  onClose: () => void
}

export function CustomSpotModal({ open, onClose }: CustomSpotModalProps) {
  const { locale, privacyMode, updateSnapshot, toast } = useAtlas()

  const [nameZh, setNameZh] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [region, setRegion] = useState('')
  const [countryCode, setCountryCode] = useState('CN')
  const [category, setCategory] = useState<MustVisitCategory>('heritage')
  const [lat, setLat] = useState('31.2304')
  const [lng, setLng] = useState('121.4737')
  const [bestSeason, setBestSeason] = useState('')
  const [description, setDescription] = useState('')

  const handleCityPreset = (cityId: string) => {
    const city = CITY_CATALOG.find((c) => c.id === cityId)
    if (!city) return
    setCountryCode(city.countryCode)
    setRegion(locale === 'zh-CN' ? city.nameZh : city.nameEn)
    setLat(city.lat.toFixed(4))
    setLng(city.lng.toFixed(4))
  }

  const handleSubmit = async () => {
    const primaryZh = nameZh.trim() || nameEn.trim()
    const primaryEn = nameEn.trim() || nameZh.trim()
    if (!primaryZh) {
      toast(
        locale === 'zh-CN' ? '请填写目的地名称' : 'Please enter a destination name',
        'warning'
      )
      return
    }
    const parsedLat = Number.parseFloat(lat)
    const parsedLng = Number.parseFloat(lng)
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      toast(
        locale === 'zh-CN' ? '请输入有效的经纬度坐标' : 'Please enter valid coordinates',
        'warning'
      )
      return
    }

    const spot: CustomMustVisitSpot = {
      id: generateEntityId('custom-spot'),
      nameZh: primaryZh,
      nameEn: primaryEn,
      regionZh: region.trim() || countryCode,
      regionEn: region.trim() || countryCode,
      countryCode,
      lat: parsedLat,
      lng: parsedLng,
      radiusKm: 25,
      category,
      descriptionZh: description.trim() || primaryZh,
      descriptionEn: description.trim() || primaryEn,
      bestSeasonZh: bestSeason.trim() || '四季皆宜',
      bestSeasonEn: bestSeason.trim() || 'Year-round',
      createdAt: new Date().toISOString()
    }

    const ok = await updateSnapshot((prev) => ({
      ...prev,
      mustVisit: {
        ...prev.mustVisit,
        customSpots: [spot, ...prev.mustVisit.customSpots]
      }
    }))

    if (ok) {
      setNameZh('')
      setNameEn('')
      setRegion('')
      setDescription('')
      setBestSeason('')
      onClose()
      toast(
        locale === 'zh-CN' ? '已加入私人必去清单' : 'Added to Custom Bucket List',
        'success'
      )
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(locale, 'mustVisit.addCustom')}
      size="md"
      closeLabel={t(locale, 'common.close')}
      footer={
        <>
          <button type="button" className="as-btn as-btn-sm" onClick={onClose}>
            {t(locale, 'common.cancel')}
          </button>
          <button
            type="button"
            className="as-btn as-btn-primary as-btn-sm"
            disabled={privacyMode}
            onClick={() => void handleSubmit()}
          >
            <Plus size={15} aria-hidden="true" />
            <span>{t(locale, 'common.save')}</span>
          </button>
        </>
      }
    >
      <div className="as-stack" style={{ gap: 12 }}>
        {privacyMode ? (
          <div className="as-banner">
            <span>
              {locale === 'zh-CN'
                ? '隐私模式已开启：私人必去表单输入已掩码锁定，关闭隐私模式后可新增。'
                : 'Privacy Mode active: custom spot inputs are masked and disabled until disabled.'}
            </span>
          </div>
        ) : null}

        <div className="as-grid as-grid-2">
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '中文名称' : 'Name (ZH)'}</span>
            <input
              className="as-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : nameZh}
              readOnly={privacyMode}
              disabled={privacyMode}
              onChange={(e) => setNameZh(e.target.value)}
              placeholder={locale === 'zh-CN' ? '例如：镰仓高校前海岸' : 'e.g. Kamakura Coast'}
            />
          </label>
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '英文名称（可选）' : 'Name (EN)'}</span>
            <input
              className="as-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : nameEn}
              readOnly={privacyMode}
              disabled={privacyMode}
              onChange={(e) => setNameEn(e.target.value)}
              placeholder={locale === 'zh-CN' ? '例如：Kamakura Seaside' : 'e.g. Kamakura Seaside'}
            />
          </label>
        </div>

        <label className="as-field">
          <span className="as-label">
            {locale === 'zh-CN' ? '快速套用城市坐标（可选）' : 'Quick-fill from Curated City (optional)'}
          </span>
          <select
            className="as-select"
            defaultValue=""
            onChange={(e) => handleCityPreset(e.target.value)}
          >
            <option value="">{locale === 'zh-CN' ? '— 选择城市自动填充坐标 —' : '— Pick city to autofill coordinates —'}</option>
            {CITY_CATALOG.map((city) => (
              <option key={city.id} value={city.id}>
                {locale === 'zh-CN'
                  ? `${city.nameZh} · ${city.nameEn} (${city.countryCode})`
                  : `${city.nameEn} · ${city.nameZh} (${city.countryCode})`}
              </option>
            ))}
          </select>
        </label>

        <div className="as-grid as-grid-2">
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '国家 / 地区' : 'Country / Region'}</span>
            <select
              className="as-select"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
            >
              {COUNTRY_CATALOG.map((c) => (
                <option key={c.code} value={c.code}>
                  {locale === 'zh-CN' ? `${c.nameZh} (${c.code})` : `${c.nameEn} (${c.code})`}
                </option>
              ))}
            </select>
          </label>

          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '主题分类' : 'Category'}</span>
            <select
              className="as-select"
              value={category}
              onChange={(e) => setCategory(e.target.value as MustVisitCategory)}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {locale === 'zh-CN' ? cat.zh : cat.en}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="as-grid as-grid-3">
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '所属地区' : 'Sub-region'}</span>
            <input
              className="as-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : region}
              readOnly={privacyMode}
              disabled={privacyMode}
              onChange={(e) => setRegion(e.target.value)}
              placeholder={locale === 'zh-CN' ? '如：神奈川 / 云南' : 'e.g. Kyoto'}
            />
          </label>
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '纬度 Lat' : 'Latitude'}</span>
            <input
              className="as-input as-mono"
              value={privacyMode ? PRIVACY_MASK_TEXT : lat}
              readOnly={privacyMode}
              disabled={privacyMode}
              onChange={(e) => setLat(e.target.value)}
            />
          </label>
          <label className="as-field">
            <span className="as-label">{locale === 'zh-CN' ? '经度 Lng' : 'Longitude'}</span>
            <input
              className="as-input as-mono"
              value={privacyMode ? PRIVACY_MASK_TEXT : lng}
              readOnly={privacyMode}
              disabled={privacyMode}
              onChange={(e) => setLng(e.target.value)}
            />
          </label>
        </div>

        <label className="as-field">
          <span className="as-label">{t(locale, 'mustVisit.bestSeason')}</span>
          <input
            className="as-input"
            value={privacyMode ? PRIVACY_MASK_TEXT : bestSeason}
            readOnly={privacyMode}
            disabled={privacyMode}
            onChange={(e) => setBestSeason(e.target.value)}
            placeholder={locale === 'zh-CN' ? '如：10月–11月深秋' : 'e.g. Oct – Nov Autumn'}
          />
        </label>

        <label className="as-field">
          <span className="as-label">{locale === 'zh-CN' ? '向往理由 / 简介' : 'Why I want to go'}</span>
          <textarea
            className="as-textarea"
            value={privacyMode ? PRIVACY_MASK_TEXT : description}
            readOnly={privacyMode}
            disabled={privacyMode}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={locale === 'zh-CN' ? '写下关于这座地标的憧憬...' : 'Describe what draws you here...'}
          />
        </label>
      </div>
    </Modal>
  )
}
