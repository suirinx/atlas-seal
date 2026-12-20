import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  type AppLocale,
  type VisaAlert,
  type VisaSensitivePayload,
  type VisaVaultItem,
  type VisaVaultState
} from '@atlas-seal/core'
import {
  disableVisaVaultPin,
  enableVisaVaultPin,
  rotateVisaVaultPin,
  unlockVisaVaultWithPin,
  unlockVisaVaultWithRecoveryKey
} from '@atlas-seal/storage'
import {
  AlertTriangle,
  Check,
  Copy,
  Delete,
  KeyRound,
  Lock,
  RotateCcw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Unlock
} from 'lucide-react'
import { Modal } from '../../components/Modal'
import { VisaAlertBanner } from './SchengenCalculatorPanel'
import { VisaCardStack } from './VisaCardStack'
import { tv } from './visaI18n'

const PIN_PATTERN = /^\d{4,8}$/

function getCooldownMsForFailures(failures: number): number {
  if (failures >= 5) return 5_000
  if (failures >= 3) return 2_000
  return 0
}

function formatCooldownMessage(locale: AppLocale, remainingSec: number): string {
  return locale === 'zh-CN'
    ? `连续 PIN 验证失败次数过多，请等待 ${remainingSec} 秒后重试。`
    : `Too many incorrect PIN attempts. Please wait ${remainingSec}s before trying again.`
}

function usePinAttemptThrottle() {
  const failuresRef = useRef(0)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [remainingSec, setRemainingSec] = useState(0)

  useEffect(() => {
    if (cooldownUntil <= 0) {
      setRemainingSec(0)
      return
    }
    const updateRemaining = () => {
      const remMs = cooldownUntil - Date.now()
      if (remMs <= 0) {
        setCooldownUntil(0)
        setRemainingSec(0)
      } else {
        setRemainingSec(Math.ceil(remMs / 1000))
      }
    }
    updateRemaining()
    const id = window.setInterval(updateRemaining, 250)
    return () => window.clearInterval(id)
  }, [cooldownUntil])

  const recordFailure = (): number => {
    failuresRef.current += 1
    const delayMs = getCooldownMsForFailures(failuresRef.current)
    if (delayMs > 0) {
      const until = Date.now() + delayMs
      setCooldownUntil(until)
      setRemainingSec(Math.ceil(delayMs / 1000))
    }
    return delayMs
  }

  const reset = () => {
    failuresRef.current = 0
    setCooldownUntil(0)
    setRemainingSec(0)
  }

  const isCoolingDown = cooldownUntil > Date.now() || remainingSec > 0
  return { isCoolingDown, remainingSec, recordFailure, reset }
}

export interface VisaPinLockScreenProps {
  vault: VisaVaultState
  alerts: readonly VisaAlert[]
  locale: AppLocale
  privacyMode: boolean
  readOnly: boolean
  onUnlocked: (dek: CryptoKey) => void
  onUpdateVault: (nextVault: VisaVaultState) => Promise<boolean>
  onResetVault: () => Promise<boolean>
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void
}

type LockMode = 'pin' | 'recover' | 'reset'

export function VisaPinLockScreen({
  vault,
  alerts,
  locale,
  privacyMode,
  readOnly,
  onUnlocked,
  onUpdateVault,
  onResetVault,
  onToast
}: VisaPinLockScreenProps) {
  const [mode, setMode] = useState<LockMode>('pin')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const throttle = usePinAttemptThrottle()

  // Recovery state
  const [recoveryKey, setRecoveryKey] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')

  // Reset confirmation state
  const [resetText, setResetText] = useState('')

  const appendDigit = (digit: string) => {
    if (busy || throttle.isCoolingDown || pin.length >= 8) return
    setError(null)
    setPin((prev) => prev + digit)
  }

  const backspace = () => {
    if (busy || throttle.isCoolingDown) return
    setError(null)
    setPin((prev) => prev.slice(0, -1))
  }

  const handleUnlock = async (e?: FormEvent) => {
    e?.preventDefault()
    if (throttle.isCoolingDown) {
      setError(formatCooldownMessage(locale, Math.max(1, throttle.remainingSec)))
      return
    }
    if (!PIN_PATTERN.test(pin)) {
      setError(tv(locale, 'pin.invalidFormat'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const dek = await unlockVisaVaultWithPin(vault, pin)
      throttle.reset()
      setPin('')
      onUnlocked(dek)
    } catch {
      const delayMs = throttle.recordFailure()
      setError(
        delayMs > 0
          ? formatCooldownMessage(locale, Math.ceil(delayMs / 1000))
          : tv(locale, 'pin.wrong')
      )
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  const handleRecover = async (e: FormEvent) => {
    e.preventDefault()
    if (!PIN_PATTERN.test(newPin)) {
      setError(tv(locale, 'pin.invalidFormat'))
      return
    }
    if (newPin !== confirmPin) {
      setError(tv(locale, 'pin.mismatch'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const dek = await unlockVisaVaultWithRecoveryKey(vault, recoveryKey)
      const rotated = await rotateVisaVaultPin(vault, dek, newPin)
      const ok = await onUpdateVault({
        ...vault,
        pinEnabled: true,
        pinSaltBase64: rotated.pinSaltBase64,
        pinIterations: rotated.pinIterations,
        wrappedDekByPin: rotated.wrappedDekByPin,
        recoverySaltBase64: rotated.recoverySaltBase64,
        wrappedDekByRecovery: rotated.wrappedDekByRecovery
      })
      if (ok) {
        setRecoveryKey('')
        setNewPin('')
        setConfirmPin('')
        onToast(tv(locale, 'pin.recoverDone'), 'success')
        onUnlocked(dek)
      }
    } catch {
      setError(tv(locale, 'pin.recoveryInvalid'))
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmReset = async (e: FormEvent) => {
    e.preventDefault()
    if (resetText.trim().toUpperCase() !== 'RESET' || readOnly) return
    setBusy(true)
    try {
      const ok = await onResetVault()
      if (ok) {
        setResetText('')
        onToast(tv(locale, 'pin.resetDone'), 'warning')
      }
    } finally {
      setBusy(false)
    }
  }

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <VisaAlertBanner alerts={alerts} locale={locale} locked={true} privacyMode={privacyMode} />

      <div className="asv-pin-layout">
        <section className="asv-pin-card" aria-label={tv(locale, 'pin.title')}>
          <div className="asv-pin-crest">
            {mode === 'recover' ? <KeyRound size={26} /> : mode === 'reset' ? <AlertTriangle size={26} /> : <Lock size={26} />}
          </div>

          {mode === 'pin' && (
            <>
              <div>
                <h3 style={{ margin: 0, fontFamily: 'var(--asv-serif)', fontSize: '1.2rem' }}>
                  {tv(locale, 'pin.title')}
                </h3>
                <p className="asv-subtitle" style={{ marginTop: 4 }}>
                  {tv(locale, 'pin.subtitle')}
                </p>
              </div>

              <div className="asv-pin-dots" aria-hidden="true">
                {Array.from({ length: Math.max(4, Math.min(8, Math.max(6, pin.length))) }).map((_, i) => (
                  <span key={i} className="asv-pin-dot" data-filled={i < pin.length ? 'true' : 'false'} />
                ))}
              </div>

              <form onSubmit={handleUnlock} style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.75rem', alignItems: 'center' }}>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  className="asv-input asv-tnum"
                  style={{ maxWidth: 220, textAlign: 'center', letterSpacing: '0.3em' }}
                  placeholder={tv(locale, 'pin.digitsHint')}
                  maxLength={8}
                  value={pin}
                  onChange={(e) => {
                    const next = e.target.value.replace(/\D/g, '').slice(0, 8)
                    setError(null)
                    setPin(next)
                  }}
                  aria-label={tv(locale, 'pin.inputLabel')}
                />

                <div className="asv-keypad" role="group" aria-label={tv(locale, 'pin.keypadLabel')}>
                  {digits.map((d) => (
                    <button
                      key={d}
                      type="button"
                      className="asv-key"
                      disabled={busy || throttle.isCoolingDown}
                      onClick={() => appendDigit(d)}
                    >
                      {d}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="asv-key"
                    disabled={busy || throttle.isCoolingDown || pin.length === 0}
                    onClick={() => setPin('')}
                    aria-label={tv(locale, 'pin.clear')}
                  >
                    <RotateCcw size={18} />
                  </button>
                  <button
                    type="button"
                    className="asv-key"
                    disabled={busy || throttle.isCoolingDown}
                    onClick={() => appendDigit('0')}
                  >
                    0
                  </button>
                  <button
                    type="button"
                    className="asv-key"
                    disabled={busy || throttle.isCoolingDown || pin.length === 0}
                    onClick={backspace}
                    aria-label={tv(locale, 'pin.backspace')}
                  >
                    <Delete size={18} />
                  </button>
                </div>

                {(throttle.isCoolingDown || error) && (
                  <div className="asv-banner asv-banner-danger" role="alert" style={{ width: '100%', textAlign: 'left' }}>
                    <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                    <span>
                      {throttle.isCoolingDown
                        ? formatCooldownMessage(locale, Math.max(1, throttle.remainingSec))
                        : error}
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  className="asv-btn asv-btn-primary"
                  style={{ width: '100%', maxWidth: 260 }}
                  disabled={busy || throttle.isCoolingDown || pin.length < 4}
                >
                  <Unlock size={16} />
                  {busy ? tv(locale, 'pin.unlocking') : tv(locale, 'pin.unlock')}
                </button>
              </form>

              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="asv-btn asv-btn-sm asv-btn-ghost"
                  onClick={() => {
                    setError(null)
                    setMode('recover')
                  }}
                >
                  <KeyRound size={14} />
                  {tv(locale, 'pin.forgot')}
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    className="asv-btn asv-btn-sm asv-btn-ghost"
                    onClick={() => {
                      setError(null)
                      setMode('reset')
                    }}
                  >
                    {tv(locale, 'pin.resetVault')}
                  </button>
                )}
              </div>
              <span className="asv-subtitle" style={{ fontSize: '0.75rem' }}>
                {tv(locale, 'pin.autoLock')}
              </span>
            </>
          )}

          {mode === 'recover' && (
            <form onSubmit={handleRecover} className="asv-form" style={{ width: '100%', textAlign: 'left' }}>
              <div style={{ textAlign: 'center' }}>
                <h3 style={{ margin: 0, fontFamily: 'var(--asv-serif)', fontSize: '1.15rem' }}>
                  {tv(locale, 'pin.recoverTitle')}
                </h3>
                <p className="asv-subtitle" style={{ marginTop: 4 }}>
                  {tv(locale, 'pin.recoverDesc')}
                </p>
              </div>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'pin.recoveryKey')}</span>
                <input
                  type="text"
                  className="asv-input asv-mono"
                  placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                  value={recoveryKey}
                  onChange={(e) => setRecoveryKey(e.target.value)}
                  required
                />
              </label>

              <div className="asv-field-grid">
                <label className="asv-field">
                  <span className="asv-label">{tv(locale, 'pin.newPin')}</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    className="asv-input asv-tnum"
                    maxLength={8}
                    placeholder={tv(locale, 'pin.digitsHint')}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    required
                  />
                </label>
                <label className="asv-field">
                  <span className="asv-label">{tv(locale, 'pin.confirmPin')}</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    className="asv-input asv-tnum"
                    maxLength={8}
                    placeholder={tv(locale, 'pin.digitsHint')}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    required
                  />
                </label>
              </div>

              {error && (
                <div className="asv-banner asv-banner-danger" role="alert">
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="asv-btn"
                  onClick={() => {
                    setError(null)
                    setMode('pin')
                  }}
                >
                  {tv(locale, 'common.back')}
                </button>
                <button type="submit" className="asv-btn asv-btn-primary" disabled={busy || readOnly}>
                  <ShieldCheck size={16} />
                  {busy ? tv(locale, 'pin.unlocking') : tv(locale, 'pin.unlock')}
                </button>
              </div>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleConfirmReset} className="asv-form" style={{ width: '100%', textAlign: 'left' }}>
              <div style={{ textAlign: 'center' }}>
                <h3 style={{ margin: 0, fontFamily: 'var(--asv-serif)', fontSize: '1.15rem', color: 'var(--asv-cinnabar)' }}>
                  {tv(locale, 'pin.resetTitle')}
                </h3>
                <p className="asv-subtitle" style={{ marginTop: 6 }}>
                  {tv(locale, 'pin.resetDesc')}
                </p>
              </div>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'pin.resetPlaceholder')}</span>
                <input
                  type="text"
                  className="asv-input asv-mono"
                  placeholder="RESET"
                  value={resetText}
                  onChange={(e) => setResetText(e.target.value)}
                  required
                />
              </label>

              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="asv-btn"
                  onClick={() => {
                    setResetText('')
                    setMode('pin')
                  }}
                >
                  {tv(locale, 'common.cancel')}
                </button>
                <button
                  type="submit"
                  className="asv-btn asv-btn-danger"
                  disabled={busy || readOnly || resetText.trim().toUpperCase() !== 'RESET'}
                >
                  <AlertTriangle size={16} />
                  {tv(locale, 'pin.resetConfirm')}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Locked preview: ONLY masked cards, zero plaintext numbers/MRZ */}
        <section className="asv-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: '0.92rem' }}>{tv(locale, 'pin.lockedCards')}</strong>
            <span className="asv-pill asv-pill-gold asv-tnum">
              <Shield size={13} />
              {tv(locale, 'wallet.count', { n: vault.records.length })}
            </span>
          </div>
          {vault.records.length > 0 ? (
            <VisaCardStack
              visas={vault.records}
              decryptedById={{}}
              locale={locale}
              locked={true}
              privacyMode={true}
              compactPreview={true}
            />
          ) : (
            <p className="asv-subtitle">{tv(locale, 'wallet.empty')}</p>
          )}
        </section>
      </div>
    </div>
  )
}

/* ==================== PIN Setup / Rotate / Disable Modal ==================== */

export type PinSecurityMode = 'enable' | 'rotate' | 'disable'

export interface VisaPinSecurityModalProps {
  open: boolean
  mode: PinSecurityMode
  vault: VisaVaultState
  unlockedDek: CryptoKey | null
  locale: AppLocale
  readOnly: boolean
  onClose: () => void
  onCommitVault: (
    nextVault: VisaVaultState,
    nextDek: CryptoKey | null,
    transition: PinSecurityMode
  ) => Promise<boolean>
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void
}

interface PendingEnablePayload {
  nextVault: VisaVaultState
  recoveryKey: string
  dek: CryptoKey
}

export function VisaPinSecurityModal({
  open,
  mode,
  vault,
  unlockedDek,
  locale,
  readOnly,
  onClose,
  onCommitVault,
  onToast
}: VisaPinSecurityModalProps) {
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [pendingEnable, setPendingEnable] = useState<PendingEnablePayload | null>(null)
  const [savedChecked, setSavedChecked] = useState(false)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rotateThrottle = usePinAttemptThrottle()

  const resetLocal = () => {
    setCurrentPin('')
    setNewPin('')
    setConfirmPin('')
    setPendingEnable(null)
    setSavedChecked(false)
    setCopied(false)
    setBusy(false)
    setError(null)
  }

  const handleClose = () => {
    resetLocal()
    onClose()
  }

  const handleStartEnable = async (e: FormEvent) => {
    e.preventDefault()
    if (readOnly) return
    if (!PIN_PATTERN.test(newPin)) {
      setError(tv(locale, 'pin.invalidFormat'))
      return
    }
    if (newPin !== confirmPin) {
      setError(tv(locale, 'pin.mismatch'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const plainMap: Record<string, VisaSensitivePayload> = {}
      for (const rec of vault.records) {
        if (rec.sensitive) {
          plainMap[rec.id] = rec.sensitive
        }
      }
      const res = await enableVisaVaultPin(plainMap, newPin)
      const nextRecords: VisaVaultItem[] = vault.records.map((rec) => {
        const { sensitive: _stripped, ...rest } = rec
        return {
          ...rest,
          encryptedSensitive: res.encryptedMap[rec.id] ?? rec.encryptedSensitive
        }
      })
      const nextVault: VisaVaultState = {
        pinEnabled: true,
        pinSaltBase64: res.pinSaltBase64,
        pinIterations: res.pinIterations,
        wrappedDekByPin: res.wrappedDekByPin,
        recoverySaltBase64: res.recoverySaltBase64,
        wrappedDekByRecovery: res.wrappedDekByRecovery,
        records: nextRecords
      }
      setPendingEnable({ nextVault, recoveryKey: res.recoveryKey, dek: res.dek })
    } catch {
      setError(tv(locale, 'pin.invalidFormat'))
    } finally {
      setBusy(false)
    }
  }

  const handleCopyRecovery = async () => {
    if (!pendingEnable) return
    try {
      await navigator.clipboard?.writeText(pendingEnable.recoveryKey)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      // Fallback selection handled visually
    }
  }

  const handleFinishEnable = async () => {
    if (!pendingEnable || !savedChecked || readOnly) return
    setBusy(true)
    try {
      const ok = await onCommitVault(pendingEnable.nextVault, pendingEnable.dek, 'enable')
      if (ok) {
        onToast(tv(locale, 'pin.enabled'), 'success')
        handleClose()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleRotate = async (e: FormEvent) => {
    e.preventDefault()
    if (readOnly) return
    if (rotateThrottle.isCoolingDown) {
      setError(formatCooldownMessage(locale, Math.max(1, rotateThrottle.remainingSec)))
      return
    }
    if (!PIN_PATTERN.test(currentPin)) {
      setError(tv(locale, 'pin.wrong'))
      return
    }
    if (!PIN_PATTERN.test(newPin)) {
      setError(tv(locale, 'pin.invalidFormat'))
      return
    }
    if (newPin !== confirmPin) {
      setError(tv(locale, 'pin.mismatch'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      // Always verify currentPin explicitly against the wrapped vault before rotating PIN.
      const verifiedDek = await unlockVisaVaultWithPin(vault, currentPin)
      const rotated = await rotateVisaVaultPin(vault, verifiedDek, newPin)
      const ok = await onCommitVault(
        {
          ...vault,
          pinEnabled: true,
          pinSaltBase64: rotated.pinSaltBase64,
          pinIterations: rotated.pinIterations,
          wrappedDekByPin: rotated.wrappedDekByPin,
          recoverySaltBase64: rotated.recoverySaltBase64,
          wrappedDekByRecovery: rotated.wrappedDekByRecovery
        },
        verifiedDek,
        'rotate'
      )
      if (ok) {
        rotateThrottle.reset()
        onToast(tv(locale, 'pin.rotateDone'), 'success')
        handleClose()
      }
    } catch {
      const delayMs = rotateThrottle.recordFailure()
      setError(
        delayMs > 0
          ? formatCooldownMessage(locale, Math.ceil(delayMs / 1000))
          : tv(locale, 'pin.wrong')
      )
      setCurrentPin('')
    } finally {
      setBusy(false)
    }
  }

  const handleDisable = async () => {
    if (!unlockedDek || readOnly) return
    setBusy(true)
    try {
      const plainVault = await disableVisaVaultPin(vault, unlockedDek)
      const ok = await onCommitVault(plainVault, null, 'disable')
      if (ok) {
        onToast(tv(locale, 'pin.disabled'), 'warning')
        handleClose()
      }
    } finally {
      setBusy(false)
    }
  }

  const title =
    mode === 'enable'
      ? pendingEnable
        ? tv(locale, 'pin.recoveryTitle')
        : tv(locale, 'pin.setupTitle')
      : mode === 'rotate'
        ? tv(locale, 'pin.rotateTitle')
        : tv(locale, 'pin.disableTitle')

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      size="sm"
      disableBackdropClose={Boolean(pendingEnable)}
      closeLabel={tv(locale, 'common.close')}
      testId="visa-pin-security-modal"
    >
      {mode === 'enable' && !pendingEnable && (
        <form onSubmit={handleStartEnable} className="asv-form">
          <p className="asv-subtitle">{tv(locale, 'pin.setupDesc')}</p>
          <label className="asv-field">
            <span className="asv-label">{tv(locale, 'pin.newPin')}</span>
            <input
              type="password"
              inputMode="numeric"
              className="asv-input asv-tnum"
              maxLength={8}
              placeholder={tv(locale, 'pin.digitsHint')}
              value={newPin}
              onChange={(e) => {
                setError(null)
                setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))
              }}
              required
            />
          </label>
          <label className="asv-field">
            <span className="asv-label">{tv(locale, 'pin.confirmPin')}</span>
            <input
              type="password"
              inputMode="numeric"
              className="asv-input asv-tnum"
              maxLength={8}
              placeholder={tv(locale, 'pin.digitsHint')}
              value={confirmPin}
              onChange={(e) => {
                setError(null)
                setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))
              }}
              required
            />
          </label>
          {error && (
            <div className="asv-banner asv-banner-danger" role="alert">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="asv-btn" onClick={handleClose}>
              {tv(locale, 'common.cancel')}
            </button>
            <button type="submit" className="asv-btn asv-btn-primary" disabled={busy || readOnly}>
              <ShieldCheck size={16} />
              {busy ? tv(locale, 'pin.encrypting') : tv(locale, 'pin.continue')}
            </button>
          </div>
        </form>
      )}

      {mode === 'enable' && pendingEnable && (
        <div className="asv-form">
          <div className="asv-banner asv-banner-warn">
            <KeyRound size={18} style={{ flexShrink: 0 }} />
            <span>{tv(locale, 'pin.recoveryDesc')}</span>
          </div>

          <div className="asv-recovery-box" data-testid="visa-recovery-key">
            {pendingEnable.recoveryKey}
          </div>

          <button type="button" className="asv-btn" onClick={handleCopyRecovery}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? tv(locale, 'pin.copied') : tv(locale, 'pin.copy')}
          </button>

          <label className="asv-checkbox-row">
            <input
              type="checkbox"
              checked={savedChecked}
              onChange={(e) => setSavedChecked(e.target.checked)}
            />
            <span>{tv(locale, 'pin.savedCheck')}</span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="asv-btn asv-btn-primary"
              disabled={!savedChecked || busy}
              onClick={handleFinishEnable}
            >
              <ShieldCheck size={16} />
              {tv(locale, 'pin.finish')}
            </button>
          </div>
        </div>
      )}

      {mode === 'rotate' && (
        <form onSubmit={handleRotate} className="asv-form">
          <p className="asv-subtitle">{tv(locale, 'pin.rotateDesc')}</p>
          <label className="asv-field">
            <span className="asv-label">{tv(locale, 'pin.currentPin')}</span>
            <input
              type="password"
              inputMode="numeric"
              className="asv-input asv-tnum"
              maxLength={8}
              placeholder={tv(locale, 'pin.digitsHint')}
              value={currentPin}
              onChange={(e) => {
                setError(null)
                setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 8))
              }}
              required
            />
          </label>
          <label className="asv-field">
            <span className="asv-label">{tv(locale, 'pin.newPin')}</span>
            <input
              type="password"
              inputMode="numeric"
              className="asv-input asv-tnum"
              maxLength={8}
              placeholder={tv(locale, 'pin.digitsHint')}
              value={newPin}
              onChange={(e) => {
                setError(null)
                setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))
              }}
              required
            />
          </label>
          <label className="asv-field">
            <span className="asv-label">{tv(locale, 'pin.confirmPin')}</span>
            <input
              type="password"
              inputMode="numeric"
              className="asv-input asv-tnum"
              maxLength={8}
              placeholder={tv(locale, 'pin.digitsHint')}
              value={confirmPin}
              onChange={(e) => {
                setError(null)
                setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))
              }}
              required
            />
          </label>
          {(rotateThrottle.isCoolingDown || error) && (
            <div className="asv-banner asv-banner-danger" role="alert">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>
                {rotateThrottle.isCoolingDown
                  ? formatCooldownMessage(locale, Math.max(1, rotateThrottle.remainingSec))
                  : error}
              </span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="asv-btn" onClick={handleClose}>
              {tv(locale, 'common.cancel')}
            </button>
            <button
              type="submit"
              className="asv-btn asv-btn-primary"
              disabled={busy || readOnly || rotateThrottle.isCoolingDown}
            >
              <KeyRound size={16} />
              {tv(locale, 'common.save')}
            </button>
          </div>
        </form>
      )}

      {mode === 'disable' && (
        <div className="asv-form">
          <div className="asv-banner asv-banner-warn">
            <ShieldOff size={18} style={{ flexShrink: 0 }} />
            <span>{tv(locale, 'pin.disableDesc')}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="asv-btn" onClick={handleClose}>
              {tv(locale, 'common.cancel')}
            </button>
            <button
              type="button"
              className="asv-btn asv-btn-danger"
              disabled={busy || readOnly || !unlockedDek}
              onClick={handleDisable}
            >
              <ShieldOff size={16} />
              {tv(locale, 'pin.disableConfirm')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
