import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ImageOff, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react'
import { maskSensitiveText, type AppLocale, type AppTheme } from '@atlas-seal/core'
import type { OverwriteDiffResult } from '@atlas-seal/sync'
import { Modal } from '../../components/Modal'
import { ThemeScope, formatDateTime, formatNumber, tr } from './kit'

export interface OverwriteConfirmModalProps {
  open: boolean
  diff: OverwriteDiffResult | null
  locale: AppLocale
  theme: AppTheme
  privacyMode: boolean
  isSubmitting?: boolean
  onCancel: () => void
  onConfirm: () => void
}

function formatDelta(n: number): string {
  if (n > 0) return `+${n}`
  if (n < 0) return `${n}`
  return '0'
}

function platformLabel(locale: AppLocale, platform: OverwriteDiffResult['sourcePlatform']): string {
  switch (platform) {
    case 'windows':
      return tr(locale, 'Windows 桌面端', 'Windows Desktop')
    case 'macos':
      return tr(locale, 'macOS 桌面端', 'macOS Desktop')
    case 'android':
      return tr(locale, 'Android 移动端', 'Android Mobile')
    default:
      return tr(locale, 'Web 端', 'Web Preview')
  }
}

export function OverwriteConfirmModal({
  open,
  diff,
  locale,
  theme,
  privacyMode,
  isSubmitting = false,
  onCancel,
  onConfirm
}: OverwriteConfirmModalProps) {
  const [ackLockedVault, setAckLockedVault] = useState(false)

  useEffect(() => {
    if (open) setAckLockedVault(false)
  }, [open, diff])

  if (!diff) return null

  const replacesLockedVault =
    diff.pinStatusChange === 'will_replace_locked' || diff.pinStatusChange === 'will_disable'
  const canConfirm = !isSubmitting && (!replacesLockedVault || ackLockedVault)
  const deviceLabel = maskSensitiveText(diff.sourceDeviceName, privacyMode) || diff.sourceDeviceName

  const rows: Array<{
    key: string
    label: string
    local: number
    incoming: number
    delta: number
  }> = [
    { key: 'countries', label: tr(locale, '国家 / 地区', 'Countries / Regions'), local: diff.localSummary.countries, incoming: diff.incomingSummary.countries, delta: diff.deltas.countries },
    { key: 'provinces', label: tr(locale, '中国省份', 'China Provinces'), local: diff.localSummary.provinces, incoming: diff.incomingSummary.provinces, delta: diff.deltas.provinces },
    { key: 'cities', label: tr(locale, '到访城市', 'Cities Visited'), local: diff.localSummary.cities, incoming: diff.incomingSummary.cities, delta: diff.deltas.cities },
    { key: 'visits', label: tr(locale, '足迹记录', 'Place Visits'), local: diff.localSummary.visits, incoming: diff.incomingSummary.visits, delta: diff.deltas.visits },
    { key: 'trips', label: tr(locale, '旅程归档', 'Trips'), local: diff.localSummary.trips, incoming: diff.incomingSummary.trips, delta: diff.deltas.trips },
    { key: 'stamps', label: tr(locale, '护照印章', 'Passport Stamps'), local: diff.localSummary.stamps, incoming: diff.incomingSummary.stamps, delta: diff.deltas.stamps },
    { key: 'customStamps', label: tr(locale, '自定义纪念章', 'Custom Stamps'), local: diff.localSummary.customStamps, incoming: diff.incomingSummary.customStamps, delta: diff.deltas.customStamps },
    { key: 'visas', label: tr(locale, '签证夹记录', 'Visa Wallet Items'), local: diff.localSummary.visas, incoming: diff.incomingSummary.visas, delta: diff.deltas.visas },
    { key: 'mustVisitLit', label: tr(locale, '必去清单已点亮', 'Must-Visit Lit'), local: diff.localSummary.mustVisitLit, incoming: diff.incomingSummary.mustVisitLit, delta: diff.deltas.mustVisitLit },
    { key: 'friends', label: tr(locale, '平行足迹好友', 'Parallel Friends'), local: diff.localSummary.friends, incoming: diff.incomingSummary.friends, delta: diff.deltas.friends },
    { key: 'photosCount', label: tr(locale, '随行照片', 'Attached Photos'), local: diff.localSummary.photosCount, incoming: diff.incomingSummary.photosCount, delta: diff.deltas.photosCount }
  ]

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={tr(locale, '确认覆盖本机全部数据', 'Confirm Overwrite of All Local Data')}
      subtitle={tr(
        locale,
        '请仔细核对当前设备与待导入同步包的差异后再确认',
        'Review the side-by-side comparison between this device and the incoming archive before confirming'
      )}
      size="lg"
      disableBackdropClose
      closeLabel={tr(locale, '取消', 'Cancel')}
      testId="overwrite-confirm-modal"
      footer={
        <ThemeScope theme={theme} className="asf-row-between" >
          <button
            type="button"
            className="asf-btn"
            onClick={onCancel}
            disabled={isSubmitting}
            data-testid="cancel-overwrite-btn"
          >
            {tr(locale, '取消导入', 'Cancel')}
          </button>
          <button
            type="button"
            className="asf-btn asf-btn-danger"
            onClick={onConfirm}
            disabled={!canConfirm}
            data-testid="confirm-overwrite-btn"
          >
            <AlertTriangle size={18} aria-hidden />
            {isSubmitting
              ? tr(locale, '正在安全备份并覆盖…', 'Backing up & overwriting…')
              : tr(locale, '确认覆盖本机数据', 'Confirm Overwrite')}
          </button>
        </ThemeScope>
      }
    >
      <ThemeScope theme={theme} className="asf-stack">
        <div
          className="asf-alert asf-alert-danger"
          role="alert"
          data-testid="overwrite-danger-banner"
          style={{ borderWidth: 2 }}
        >
          <ShieldAlert size={22} aria-hidden />
          <div className="asf-stack" style={{ gap: 4 }}>
            <strong style={{ fontSize: 15 }}>
              {tr(
                locale,
                '警告：确认覆盖将替换本机全部档案数据',
                'Confirm Overwrite Will Replace All Local Data'
              )}
            </strong>
            <span className="asf-small">
              {tr(
                locale,
                '本操作将以导入包完全覆盖本机足迹、护照、签证夹、必去清单、旅程与好友记录。系统会在覆盖前自动保存一份本地 pre-import 回滚快照，供随时一键恢复。',
                'This action completely replaces local visits, passport stamps, Visa Wallet, Must-Visit check-ins, trips, and friend records. An automatic local pre-import rollback snapshot is saved immediately before overwriting.'
              )}
            </span>
          </div>
        </div>

        <div className="asf-grid asf-grid-2">
          <div className="asf-stat">
            <span className="asf-stat-label">{tr(locale, '来源设备与平台', 'Source Device & Platform')}</span>
            <strong className="asf-small">
              {deviceLabel} · {platformLabel(locale, diff.sourcePlatform)}
            </strong>
            <span className="asf-stat-label">
              {tr(locale, '导出时间：', 'Exported: ')}
              {formatDateTime(locale, diff.exportedAt)}
            </span>
          </div>
          <div className="asf-stat">
            <span className="asf-stat-label">{tr(locale, '同步包模式与安全校验', 'Package Mode & Security')}</span>
            <div className="asf-row" style={{ marginTop: 4 }}>
              <span className={`asf-badge ${diff.incomingMode === 'full' ? 'asf-badge-accent' : 'asf-badge-cyan'}`}>
                {diff.incomingMode === 'full'
                  ? tr(locale, '完整包 (含压缩照片)', 'Full Package (with photos)')
                  : tr(locale, '轻量包 (仅结构化数据)', 'Lite Package (metadata only)')}
              </span>
              <span className={`asf-badge ${diff.incomingEncrypted ? 'asf-badge-success' : ''}`}>
                {diff.incomingEncrypted ? <Lock size={12} aria-hidden /> : <ShieldCheck size={12} aria-hidden />}
                {diff.incomingEncrypted
                  ? tr(locale, 'AES-256-GCM 已加密', 'AES-256-GCM Encrypted')
                  : tr(locale, 'SHA-256 校验通过', 'SHA-256 Verified')}
              </span>
            </div>
          </div>
        </div>

        {diff.liteDropsLocalPhotos ? (
          <div className="asf-alert asf-alert-warn" data-testid="overwrite-lite-photo-warning">
            <ImageOff size={20} aria-hidden />
            <div>
              <strong>{tr(locale, '轻量包不含照片：本机现有照片将被清空', 'Lite Package Warning: Local Photos Will Be Removed')}</strong>
              <p className="asf-small" style={{ margin: '4px 0 0' }}>
                {tr(
                  locale,
                  `当前设备存有 ${diff.localSummary.photosCount} 张随行照片，待导入的轻量同步包不包含照片文件。若需保留，覆盖前生成的回滚快照仍会保存它们。`,
                  `This device currently stores ${diff.localSummary.photosCount} attached photos, while the incoming Lite package contains none. Your pre-import rollback snapshot will still retain them.`
                )}
              </p>
            </div>
          </div>
        ) : null}

        {diff.pinStatusChange !== 'unchanged' ? (
          <div
            className={`asf-alert ${replacesLockedVault ? 'asf-alert-danger' : 'asf-alert-warn'}`}
            data-testid="overwrite-pin-warning"
          >
            <KeyRound size={20} aria-hidden />
            <div className="asf-stack" style={{ gap: 8, flex: 1 }}>
              <strong>
                {diff.pinStatusChange === 'will_replace_locked'
                  ? tr(locale, '签证夹 PIN 状态变更：将替换本机已锁定的签证夹', 'Visa Vault PIN Change: Will Replace Local Locked Vault')
                  : diff.pinStatusChange === 'will_disable'
                    ? tr(locale, '签证夹 PIN 状态变更：本机 PIN 锁定将被解除并替换', 'Visa Vault PIN Change: Local PIN Lock Will Be Replaced by Unlocked Vault')
                    : tr(locale, '签证夹 PIN 状态变更：导入包已启用 PIN 加密锁定', 'Visa Vault PIN Change: Incoming Package Enables PIN Lock')}
              </strong>
              <span className="asf-small">
                {diff.pinStatusChange === 'will_replace_locked'
                  ? tr(
                      locale,
                      '本机签证夹当前处于 PIN 加密锁定态。确认覆盖后，将由导入包中的签证夹与其对应的 PIN / 恢复密钥接管。',
                      'Your local Visa Vault is PIN-locked. Confirming overwrite replaces it with the incoming encrypted Visa Vault and its PIN / Recovery Key.'
                    )
                  : diff.pinStatusChange === 'will_disable'
                    ? tr(
                        locale,
                        '本机签证夹当前已启用 PIN 锁定，但导入包未启用 PIN 锁定。确认覆盖后本机锁定签证夹将被替换。',
                        'Your local Visa Vault is PIN-locked, whereas the incoming archive has PIN disabled. Confirming will replace your locked vault.'
                      )
                    : tr(
                        locale,
                        '导入后的签证夹将处于 PIN 锁定态，查看完整证件号需使用来源设备设置的 PIN 或 24 位恢复密钥。',
                        'After overwrite, the Visa Vault will be PIN-locked; unlocking requires the PIN or 24-character Recovery Key from the source device.'
                      )}
              </span>
              {replacesLockedVault ? (
                <label className="asf-row" style={{ cursor: 'pointer', minHeight: 48 }}>
                  <input
                    type="checkbox"
                    checked={ackLockedVault}
                    onChange={(e) => setAckLockedVault(e.target.checked)}
                    data-testid="ack-locked-vault-checkbox"
                    style={{ width: 20, height: 20, accentColor: 'var(--asf-accent)' }}
                  />
                  <span style={{ fontSize: 13, fontWeight: 700 }}>
                    {tr(
                      locale,
                      '我已知晓并将使用导入包替换本机已锁定的签证夹',
                      'I understand this replaces my PIN-locked local Visa Vault'
                    )}
                  </span>
                </label>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="asf-table-wrap">
          <table className="asf-table" aria-label={tr(locale, '本地与导入包数据对比', 'Local vs incoming comparison')}>
            <thead>
              <tr>
                <th>{tr(locale, '档案维度', 'Metric')}</th>
                <th style={{ textAlign: 'right' }}>{tr(locale, '当前设备', 'Current Device')}</th>
                <th style={{ textAlign: 'right' }}>{tr(locale, '待导入同步包', 'Incoming Package')}</th>
                <th style={{ textAlign: 'right' }}>{tr(locale, '变化', 'Delta')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td className="asf-num">{formatNumber(locale, row.local)}</td>
                  <td className="asf-num" style={{ fontWeight: 700 }}>{formatNumber(locale, row.incoming)}</td>
                  <td
                    className="asf-num"
                    style={{
                      fontWeight: 700,
                      color:
                        row.delta > 0
                          ? 'var(--asf-success)'
                          : row.delta < 0
                            ? 'var(--asf-danger)'
                            : 'var(--asf-muted)'
                    }}
                  >
                    {formatDelta(row.delta)}
                  </td>
                </tr>
              ))}
              <tr>
                <td>{tr(locale, '签证夹 PIN 锁定', 'Visa Vault PIN')}</td>
                <td className="asf-num">
                  {diff.localSummary.visaPinEnabled
                    ? tr(locale, '已启用', 'Enabled')
                    : tr(locale, '未启用', 'Disabled')}
                </td>
                <td className="asf-num" style={{ fontWeight: 700 }}>
                  {diff.incomingSummary.visaPinEnabled
                    ? tr(locale, '已启用', 'Enabled')
                    : tr(locale, '未启用', 'Disabled')}
                </td>
                <td className="asf-num">
                  {diff.pinStatusChange === 'unchanged'
                    ? tr(locale, '不变', 'Same')
                    : tr(locale, '将变更', 'Changed')}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="asf-alert asf-alert-info">
          <CheckCircle2 size={18} aria-hidden />
          <span className="asf-small">
            {tr(
              locale,
              '覆盖前将自动创建一份本地 pre-import 应急快照；如发现数据不符，可立即在同步中心一键回滚恢复。',
              'A local pre-import emergency snapshot is automatically saved prior to overwrite and can be restored in one click from Sync Center.'
            )}
          </span>
        </div>
      </ThemeScope>
    </Modal>
  )
}
