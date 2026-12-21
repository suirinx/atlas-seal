import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  buildParallelFootprintCard,
  computeMrzCheckDigit,
  createDemoTravelerSnapshot
} from '@atlas-seal/core'
import { encodePfCardToQrFrames, exportSealpack } from '@atlas-seal/sync'
import { DB_FILE_NAME } from '../src/main/sqliteStore'

const BUILT_MAIN_ENTRY = path.resolve(__dirname, '..', 'out', 'main', 'index.js')
const CANARY_DIGITS = '8362517'

function buildValidMrvALines(): [string, string] {
  const visa9 = '123456789'
  const dob = '920518'
  const exp = '290830'
  const l1 = 'V<FRALIN<<XINGYE<<<<<<<<<<<<<<<<<<<<<<<<<<<<'
  const l2 = (
    visa9 +
    computeMrzCheckDigit(visa9) +
    'CHN' +
    dob +
    computeMrzCheckDigit(dob) +
    'F' +
    exp +
    computeMrzCheckDigit(exp)
  ).padEnd(44, '<')
  return [l1, l2]
}

async function createSyntheticMrzPngBuffer(page: Page, line1: string, line2: string): Promise<Buffer> {
  const base64 = await page.evaluate(
    ([l1, l2]) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1680
      canvas.height = 360
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#000000'
      ctx.font = 'bold 46px "Courier New", Consolas, monospace'
      ctx.textBaseline = 'middle'
      ctx.fillText(l1, 70, 130)
      ctx.fillText(l2, 70, 230)
      return canvas.toDataURL('image/png').split(',')[1] ?? ''
    },
    [line1, line2]
  )
  return Buffer.from(base64, 'base64')
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function waitForExit(pid: number, timeoutMs = 12_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true
    await new Promise((r) => setTimeout(r, 150))
  }
  return !isProcessAlive(pid)
}

async function launchDesktop(userDataDir: string): Promise<ElectronApplication> {
  const launchEnv: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (
      typeof v === 'string' &&
      !['APP_STEP0_PROBE', 'APP_STEP0_OUT', 'ELECTRON_RENDERER_URL', 'ELECTRON_RUN_AS_NODE'].includes(k)
    ) {
      launchEnv[k] = v
    }
  }
  launchEnv.APP_USER_DATA_DIR = userDataDir
  const args =
    process.platform === 'linux'
      ? ['--no-sandbox', '--disable-gpu-sandbox', BUILT_MAIN_ENTRY]
      : [BUILT_MAIN_ENTRY]
  return electron.launch({ args, env: launchEnv })
}

async function closeAndVerifyExit(appInstance: ElectronApplication): Promise<void> {
  const pid = appInstance.process().pid
  await appInstance.close()
  if (typeof pid === 'number') {
    expect(await waitForExit(pid)).toBe(true)
  }
}

async function assertNoCanaryLeak(page: Page): Promise<void> {
  const bodyText = await page.evaluate(() => document.body.innerText)
  expect(bodyText).not.toContain(CANARY_DIGITS)
  const inputs = await page.evaluate(() =>
    Array.from(document.querySelectorAll('input, textarea')).map((el) =>
      (el as HTMLInputElement | HTMLTextAreaElement).value ?? ''
    )
  )
  for (const val of inputs) {
    expect(val).not.toContain(CANARY_DIGITS)
  }
}

test.describe('AtlasSeal Desktop Built-Bundle E2E', () => {
  test('boots out/ bundle, persists SQLite across restart, masks canary 8362517, runs offline main-process OCR under connect-src none, verifies QR/Jump/Demo guards, and completes .sealpack overwrite + rollback', async () => {
    expect(fs.existsSync(BUILT_MAIN_ENTRY), 'Run npm run build:desktop first').toBe(true)

    const tempUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-seal-desk-e2e-'))
    const tempImportFile = path.join(tempUserData, 'incoming-demo.sealpack')
    const demoSnap = createDemoTravelerSnapshot()
    const sealpackBytes = await exportSealpack(demoSnap, {}, {
      mode: 'lite',
      sourcePlatform: 'android',
      sourceDeviceName: 'Test-Phone'
    })
    fs.writeFileSync(tempImportFile, sealpackBytes)

    try {
      // --- Session 1: boot, CSP-safe offline assets & OCR, regression guards, canary persistence ---
      const app1 = await launchDesktop(tempUserData)
      const errors1: string[] = []
      try {
        const page = await app1.firstWindow()
        // GitHub Actions windows-latest VMs use a 1024x768 virtual screen, which clamps window inner width < 1024px.
        // Force a deterministic desktop viewport so the >=1024px sidebar rail is consistently rendered in CI.
        await page.setViewportSize({ width: 1360, height: 860 })
        page.on('console', (m) => {
          if (m.type() === 'error') errors1.push(m.text())
        })
        page.on('pageerror', (e) => errors1.push(e.message))

        await page.waitForLoadState('domcontentloaded')
        await expect(page.getByTestId('globe-footprints-view')).toBeVisible({ timeout: 20_000 })
        expect(await page.title()).toContain('AtlasSeal')

        // 1. Offline Visa Photo OCR via main-process `atlas:ocr:recognizeMrz` IPC under `connect-src 'none'`
        await page.getByTestId('rail-nav-visa').click()
        await expect(page.getByTestId('visa-wallet-view')).toBeVisible()
        const [l1, l2] = buildValidMrvALines()
        const pngBuf = await createSyntheticMrzPngBuffer(page, l1, l2)
        await page.getByTestId('visa-add-btn').click()
        const scannerDialog = page.getByTestId('visa-scanner-modal')
        await expect(scannerDialog).toBeVisible()
        await scannerDialog.getByRole('tab').first().click()
        await scannerDialog
          .locator('input[type="file"][accept="image/*"]')
          .first()
          .setInputFiles({ name: 'desktop-mrz.png', mimeType: 'image/png', buffer: pngBuf })
        const ocrTextarea = scannerDialog.locator('textarea').first()
        await expect(ocrTextarea).toBeVisible({ timeout: 25_000 })
        await expect(ocrTextarea).toHaveValue(/FRA|LIN|123456789/i)
        await page.keyboard.press('Escape')

        // 2. Demo Mode blocks .sealpack sync + Must-Visit WebP + Back to That Day -> Trips highlight + QR Scanner paste
        await page.getByTestId('demo-mode-toggle').click()
        await expect(page.getByTestId('demo-mode-banner')).toBeVisible()

        await page.getByTestId('rail-nav-sync').click()
        await expect(page.getByTestId('sync-demo-blocked-banner')).toBeVisible()
        await expect(page.getByTestId('export-sealpack-btn')).toBeDisabled()
        await expect(page.getByTestId('import-sealpack-btn')).toBeDisabled()

        await page.getByTestId('rail-nav-mustVisit').click()
        await page.getByTestId('must-visit-mode-grid').click()
        const firstImg = page.getByTestId('must-visit-card-grid').locator('img').first()
        await expect
          .poll(async () => firstImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), {
            timeout: 10_000
          })
          .toBeGreaterThan(0)
        await page.getByTestId('must-visit-card-grid').locator('button').first().click()
        const jumpBtn = page.getByTestId('must-visit-jump-day-btn')
        if (await jumpBtn.isVisible().catch(() => false)) {
          await jumpBtn.click()
          const focused = page
            .getByTestId('highlighted-visit')
            .or(page.getByTestId('standalone-focused-visit'))
          await expect(focused.first()).toBeVisible({ timeout: 10_000 })
        } else {
          await page.keyboard.press('Escape')
        }

        // Parallel QrChunkScannerModal typing & paste regression
        const qrFrames = encodePfCardToQrFrames(
          buildParallelFootprintCard(demoSnap, { alias: 'DeskQrPeer', rangeDays: 90 })
        )
        await page.getByTestId('rail-nav-parallel').click()
        await page.getByTestId('parallel-open-qr-scanner').click()
        const pasteInput = page.getByTestId('qr-paste-input')
        await pasteInput.type('KEEP-ME')
        await expect(pasteInput).toHaveValue('KEEP-ME')
        await pasteInput.fill(qrFrames.join('\n'))
        await page.getByTestId('qr-paste-submit-btn').click()
        await expect(pasteInput).toBeHidden({ timeout: 10_000 })
        await expect(page.getByTestId('parallel-friend-roster')).toContainText('DeskQrPeer')

        // Exit Demo Mode before persisting canary profile
        await page.getByTestId('demo-mode-toggle').click()
        await expect(page.getByTestId('demo-mode-banner')).toBeHidden()

        // Persist canary in profile -> SQLite
        await page.getByTestId('rail-nav-settings').click()
        await expect(page.getByTestId('settings-updates-card')).toBeVisible()
        await expect(page.getByTestId('settings-current-version')).toContainText(/^v\d+\.\d+\.\d+/)
        await expect(page.getByTestId('settings-check-updates-btn')).toBeEnabled()
        const nameInput = page.getByTestId('settings-display-name-input')
        await nameInput.fill(`DesktopCanary-${CANARY_DIGITS}`)
        await page.getByTestId('settings-save-profile-btn').click()
        await expect(nameInput).toHaveValue(`DesktopCanary-${CANARY_DIGITS}`)

        // Privacy Mode ON -> zero leaks across views & inputs
        await page.getByTestId('privacy-mode-toggle').click()
        for (const tab of ['settings', 'globe', 'passport', 'visa', 'sync'] as const) {
          await page.getByTestId(`rail-nav-${tab}`).click()
          await assertNoCanaryLeak(page)
        }
        await page.getByTestId('privacy-mode-toggle').click()

        expect(fs.existsSync(path.join(tempUserData, 'data', DB_FILE_NAME))).toBe(true)
        expect(errors1).toEqual([])
      } finally {
        await closeAndVerifyExit(app1)
      }

      // --- Session 2: relaunch with SAME userData -> SQLite persistence + .sealpack overwrite + rollback ---
      const app2 = await launchDesktop(tempUserData)
      const errors2: string[] = []
      try {
        const page = await app2.firstWindow()
        await page.setViewportSize({ width: 1360, height: 860 })
        page.on('console', (m) => {
          if (m.type() === 'error') errors2.push(m.text())
        })
        page.on('pageerror', (e) => errors2.push(e.message))

        await page.waitForLoadState('domcontentloaded')
        await expect(page.getByTestId('globe-footprints-view')).toBeVisible({ timeout: 20_000 })

        await page.getByTestId('rail-nav-settings').click()
        await expect(page.getByTestId('settings-display-name-input')).toHaveValue(
          `DesktopCanary-${CANARY_DIGITS}`
        )

        await app2.evaluate(({ dialog }, targetPath) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [targetPath] })
        }, tempImportFile)

        await page.getByTestId('rail-nav-sync').click()
        await page.getByTestId('import-sealpack-btn').click()

        await expect(page.getByTestId('overwrite-danger-banner')).toBeVisible({ timeout: 15_000 })
        await page.getByTestId('confirm-overwrite-btn').click()
        await expect(page.getByTestId('overwrite-danger-banner')).toBeHidden()

        await expect(page.getByTestId('restore-rollback-btn')).toBeVisible({ timeout: 15_000 })
        const rollbackEntries = fs.readdirSync(path.join(tempUserData, 'backups', 'pre-import'))
        expect(rollbackEntries.length).toBeGreaterThan(0)

        await page.getByTestId('restore-rollback-btn').click()
        await page.getByTestId('confirm-rollback-btn').click()
        await expect(page.getByTestId('restore-rollback-btn')).toBeHidden({ timeout: 15_000 })

        await page.getByTestId('rail-nav-settings').click()
        await expect(page.getByTestId('settings-display-name-input')).toHaveValue(
          `DesktopCanary-${CANARY_DIGITS}`
        )
        expect(errors2).toEqual([])
      } finally {
        await closeAndVerifyExit(app2)
      }
    } finally {
      fs.rmSync(tempUserData, { recursive: true, force: true })
    }
  })

  test('opens corrupted SQLite database in read-only recovery mode and preserves original bytes intact', async () => {
    expect(fs.existsSync(BUILT_MAIN_ENTRY), 'Run npm run build:desktop first').toBe(true)

    const tempUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-seal-corrupt-e2e-'))
    const dbPath = path.join(tempUserData, 'data', DB_FILE_NAME)
    const corruptedPayload = Buffer.from('CORRUPTED-ATLAS-SEAL-SQLITE-RAW-BYTES-8362517')
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    fs.writeFileSync(dbPath, corruptedPayload)

    const appInstance = await launchDesktop(tempUserData)
    try {
      const page = await appInstance.firstWindow()
      await page.waitForLoadState('domcontentloaded')
      await expect(page.getByTestId('corrupted-storage-banner')).toBeVisible({ timeout: 20_000 })

      expect(fs.readFileSync(dbPath)).toEqual(corruptedPayload)

      const quarantineDir = path.join(tempUserData, 'backups', 'corrupted')
      const files = fs.readdirSync(quarantineDir)
      expect(files.length).toBeGreaterThan(0)
      const quarantined = fs.readFileSync(path.join(quarantineDir, files[0]!))
      expect(quarantined).toEqual(corruptedPayload)
    } finally {
      await closeAndVerifyExit(appInstance)
      fs.rmSync(tempUserData, { recursive: true, force: true })
    }
  })
})
