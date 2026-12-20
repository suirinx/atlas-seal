import type { AppLocale, ProvinceSealRecord } from '@atlas-seal/core'
import { ProvinceSealSvg } from './StampSvgRenderer'
import { tp } from './passportI18n'

export interface ChinaProvinceSealGridProps {
  seals: readonly ProvinceSealRecord[]
  litCount: number
  locale: AppLocale
  selectedCode?: string | null
  onSelectProvince: (seal: ProvinceSealRecord) => void
}

/**
 * Geographic 7x8 directional seal matrix for all 34 Chinese provincial divisions.
 * Visited provinces shine in organic cinnabar ink; unvisited provinces show paper blind-impression relief.
 */
export function ChinaProvinceSealGrid({
  seals,
  litCount,
  locale,
  selectedCode,
  onSelectProvince
}: ChinaProvinceSealGridProps) {
  return (
    <div className="asp-prov-wrap">
      <div className="asp-prov-head">
        <div>
          <h3 className="asp-paper-heading">{tp(locale, 'prov.title')}</h3>
          <p className="asp-paper-sub">{tp(locale, 'prov.unvisited')}</p>
        </div>
        <span className="asp-paper-badge tnum">{tp(locale, 'prov.lit', { n: litCount })}</span>
      </div>

      <div className="asp-prov-compass-frame">
        <span className="asp-compass-dir asp-dir-n" aria-hidden="true">
          {tp(locale, 'prov.north')}
        </span>
        <span className="asp-compass-dir asp-dir-s" aria-hidden="true">
          {tp(locale, 'prov.south')}
        </span>
        <span className="asp-compass-dir asp-dir-w" aria-hidden="true">
          {tp(locale, 'prov.west')}
        </span>
        <span className="asp-compass-dir asp-dir-e" aria-hidden="true">
          {tp(locale, 'prov.east')}
        </span>

        <div className="asp-prov-scroll">
          <div className="asp-prov-grid" role="grid" aria-label={tp(locale, 'prov.title')}>
            {seals.map((seal) => {
              const name = locale === 'zh-CN' ? seal.nameZh : seal.nameEn
              const isSelected = selectedCode === seal.code
              return (
                <button
                  key={seal.code}
                  type="button"
                  role="gridcell"
                  className={`asp-prov-cell${seal.lit ? ' is-lit' : ' is-blind'}${isSelected ? ' is-selected' : ''}`}
                  style={{
                    gridRow: seal.gridRow + 1,
                    gridColumn: seal.gridCol + 1
                  }}
                  onClick={() => onSelectProvince(seal)}
                  title={`${name}${seal.lit && seal.firstVisitedAt ? ` · ${seal.firstVisitedAt}` : ''}`}
                  aria-label={`${name} - ${seal.lit ? tp(locale, 'detail.collected') : tp(locale, 'detail.uncollected')}`}
                >
                  <ProvinceSealSvg seal={seal} locale={locale} size={46} />
                  <span className="asp-prov-caption">{locale === 'zh-CN' ? seal.nameZh.slice(0, 3) : seal.code}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
