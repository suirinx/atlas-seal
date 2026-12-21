import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  buildParallelFootprintCard,
  computeMrzCheckDigit,
  createDemoTravelerSnapshot
} from '@atlas-seal/core'
import { encodePfCardToQrFrames, exportSealpack } from '@atlas-seal/sync'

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

async function collectInputValues(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('input, textarea')).map((el) =>
      (el as HTMLInputElement | HTMLTextAreaElement).value ?? ''
    )
  )
}

async function assertNoCanaryLeak(page: Page): Promise<void> {
  const bodyText = await page.evaluate(() => document.body.innerText)
  expect(bodyText).not.toContain(CANARY_DIGITS)
  const inputVals = await collectInputValues(page)
  for (const val of inputVals) {
    expect(val).not.toContain(CANARY_DIGITS)
  }
}

async function waitForAppReady(page: Page): Promise<void> {
  await expect(page.getByTestId('globe-footprints-view')).toBeVisible({ timeout: 20_000 })
}

test.describe('AtlasSeal Web Shell — Responsive, Themes, Bilingual & A11y', () => {
  test.use({ reducedMotion: 'reduce' })

  const viewports = [
    { name: 'desktop-1440x900', width: 1440, height: 900 },
    { name: 'mobile-390x844', width: 390, height: 844 }
  ] as const

  for (const vp of viewports) {
    test(`renders ${vp.name} in Nocturne & Parchment and zh-CN & en-US with 0 serious/critical a11y issues`, async ({
      page
    }) => {
      const errors: string[] = []
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      page.on('pageerror', (e) => errors.push(e.message))

      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto('/')
      await waitForAppReady(page)

      await expect(page.locator('html')).toHaveAttribute('data-theme', 'nocturne')
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')

      const overflowNocturne = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
      expect(overflowNocturne).toBeLessThanOrEqual(2)

      const axeNocturne = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const seriousNocturne = axeNocturne.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical'
      )
      expect(seriousNocturne, JSON.stringify(seriousNocturne, null, 2)).toEqual([])

      await page.getByTestId('theme-toggle').click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'parchment')
      await page.getByTestId('locale-toggle').click()
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')

      const overflowParchment = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
      expect(overflowParchment).toBeLessThanOrEqual(2)

      const axeParchment = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const seriousParchment = axeParchment.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical'
      )
      expect(seriousParchment, JSON.stringify(seriousParchment, null, 2)).toEqual([])

      if (vp.width <= 430) {
        await expect(page.getByTestId('nav-tab-passport')).toBeVisible()
        await page.getByTestId('nav-tab-more').click()
        await expect(page.getByTestId('more-nav-drawer')).toBeVisible()
        await page.getByTestId('drawer-nav-sync').click()
        await expect(page.getByTestId('sync-export-card')).toBeVisible()
      }

      expect(errors).toEqual([])
    })
  }
})

test.describe('AtlasSeal Web Shell — Four Flagship Modules & Regression Gates', () => {
  test('Demo Traveler: Passport 34 provinces & ceremony, Must-Visit 200 photos + attribution + Back to That Day, Parallel QR player/scanner paste & .pfcard', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await waitForAppReady(page)

    await page.getByTestId('demo-mode-toggle').click()
    await expect(page.getByTestId('demo-mode-banner')).toBeVisible()

    // 1. Passport: 34 provinces & stamping ceremony
    await page.getByTestId('rail-nav-passport').click()
    await expect(page.getByTestId('passport-view')).toBeVisible()
    await page.getByTestId('passport-chapter-provinces').click()
    expect(await page.getByTestId('passport-view').innerText()).toContain('34')

    await page.getByTestId('passport-replay-ceremony-btn').click()
    await expect(page.getByTestId('stamping-ceremony-modal')).toBeVisible()
    const inkDip = page.getByTestId('ceremony-ink-dip')
    if (await inkDip.isVisible().catch(() => false)) {
      await inkDip.click()
    }
    const pressBtn = page.getByTestId('ceremony-press-stamp')
    await expect(pressBtn).toBeVisible()
    await pressBtn.focus()
    await page.keyboard.press('Enter')
    const doneOrSkip = page.getByTestId('ceremony-done').or(page.getByTestId('ceremony-skip'))
    await expect(doneOrSkip.first()).toBeVisible()
    await doneOrSkip.first().click()
    await expect(page.getByTestId('stamping-ceremony-modal')).toBeHidden()

    // 2. Must-Visit 200: WebP rendering + CC attribution + "Back to That Day" -> Trips highlight
    await page.getByTestId('rail-nav-mustVisit').click()
    await expect(page.getByTestId('must-visit-view')).toBeVisible()
    await page.getByTestId('must-visit-mode-grid').click()
    const grid = page.getByTestId('must-visit-card-grid')
    await expect(grid).toBeVisible()

    const firstImg = grid.locator('img').first()
    await expect(firstImg).toBeVisible()
    await expect
      .poll(async () => firstImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), {
        timeout: 10_000
      })
      .toBeGreaterThan(0)

    await grid.locator('button').first().click()
    const modal = page.locator('[role="dialog"]').last()
    await expect(modal).toBeVisible()
    await expect
      .poll(async () => modal.innerText(), { timeout: 10_000 })
      .toMatch(/CC|Public Domain|Wikimedia|PD|BY/i)

    // Regression: Back to That Day switches to Trips & highlights the exact visit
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

    // Verify World 100 tab loads WebP photos cleanly as well
    await page.getByTestId('rail-nav-mustVisit').click()
    await page.getByTestId('must-visit-tab-world').click()
    await page.getByTestId('must-visit-mode-grid').click()
    const worldImg = page.getByTestId('must-visit-card-grid').locator('img').first()
    await expect
      .poll(async () => worldImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), {
        timeout: 10_000
      })
      .toBeGreaterThan(0)

    // 3. Parallel Footprints: Privacy Audit, QR Player, QR Scanner Paste (regression: never wipes input!), and .pfcard export
    await page.getByTestId('rail-nav-parallel').click()
    await expect(page.getByTestId('parallel-privacy-audit')).toBeVisible()
    await expect(page.getByTestId('parallel-friend-roster')).toBeVisible()
    await expect(page.getByTestId('parallel-overlap-categories')).toBeVisible()

    await page.getByTestId('parallel-open-qr-player').click()
    await expect(page.getByTestId('qr-player-counter')).toContainText('/')
    await page.keyboard.press('Escape')

    // Regression: QrChunkScannerModal typing & pasting frames never wipes input and completes assembly
    const demoCard = buildParallelFootprintCard(createDemoTravelerSnapshot(), {
      alias: 'QrPeerTest',
      rangeDays: 90
    })
    const qrFrames = encodePfCardToQrFrames(demoCard)
    expect(qrFrames.length).toBeGreaterThan(0)

    await page.getByTestId('parallel-open-qr-scanner').click()
    const pasteInput = page.getByTestId('qr-paste-input')
    await expect(pasteInput).toBeVisible()
    await pasteInput.type('TEST-STICKY')
    await expect(pasteInput).toHaveValue('TEST-STICKY')
    await pasteInput.fill(qrFrames.join('\n'))
    await page.getByTestId('qr-paste-submit-btn').click()
    await expect(pasteInput).toBeHidden({ timeout: 10_000 })
    await expect(page.getByTestId('parallel-friend-roster')).toContainText('QrPeerTest')

    const pfDownloadPromise = page.waitForEvent('download')
    await page.getByTestId('parallel-export-file').click()
    const pfDownload = await pfDownloadPromise
    expect(pfDownload.suggestedFilename()).toMatch(/\.pfcard$/i)
    const pfPath = await pfDownload.path()
    expect(pfPath).toBeTruthy()
    expect(fs.statSync(pfPath!).size).toBeGreaterThan(50)
  })

  test('Visa Wallet: Offline Photo MRZ OCR completes cleanly without hanging, plus PIN setup/lock/unlock and Schengen 90/180', async ({
    page
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await waitForAppReady(page)

    await page.getByTestId('demo-mode-toggle').click()
    await expect(page.getByTestId('demo-mode-banner')).toBeVisible()

    await page.getByTestId('rail-nav-visa').click()
    await expect(page.getByTestId('visa-wallet-view')).toBeVisible()

    // Regression: Offline Visa Photo OCR (synthetic MRV-A PNG -> local tesseract.js worker, zero hang)
    const [l1, l2] = buildValidMrvALines()
    const pngBuf = await createSyntheticMrzPngBuffer(page, l1, l2)
    await page.getByTestId('visa-add-btn').click()
    const scannerDialog = page.getByTestId('visa-scanner-modal')
    await expect(scannerDialog).toBeVisible()
    await scannerDialog.getByRole('tab').first().click()
    const photoInput = scannerDialog.locator('input[type="file"][accept="image/*"]').first()
    await photoInput.setInputFiles({
      name: 'synthetic-mrz.png',
      mimeType: 'image/png',
      buffer: pngBuf
    })
    const ocrTextarea = scannerDialog.locator('textarea').first()
    await expect(ocrTextarea).toBeVisible({ timeout: 25_000 })
    await expect(ocrTextarea).toHaveValue(/FRA|LIN|123456789/i)
    await page.keyboard.press('Escape')
    expect(errors).toEqual([])

    // Schengen 90/180 tab
    await page.getByRole('tab', { name: /申根|Schengen/i }).click()
    await expect(page.getByTestId('visa-wallet-view')).toContainText(/90|180/)

    // Wrapped-DEK PIN setup + 24-char Recovery Key + Lock/Unlock
    await page.getByRole('tab', { name: /卡包|Cards/i }).click()
    await page.getByRole('button', { name: /启用 PIN|Enable PIN/i }).click()

    const pinModal = page.getByTestId('visa-pin-security-modal')
    await expect(pinModal).toBeVisible()
    const pinInputs = pinModal.locator('input[type="password"]')
    await pinInputs.nth(0).fill('246810')
    await pinInputs.nth(1).fill('246810')
    await pinModal.locator('button[type="submit"]').click()

    const recoveryBox = page.getByTestId('visa-recovery-key')
    await expect(recoveryBox).toBeVisible({ timeout: 15_000 })
    expect((await recoveryBox.innerText()).trim()).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){5}$/)

    await pinModal.locator('input[type="checkbox"]').check()
    await pinModal.getByRole('button', { name: /完成|Finish/i }).click()
    await expect(pinModal).toBeHidden()

    await page.getByRole('button', { name: /立即锁定|Lock Now|锁定|Lock/i }).first().click()
    const unlockInput = page.locator('input[type="password"]').first()
    await expect(unlockInput).toBeVisible()
    await unlockInput.fill('246810')
    await page.getByRole('button', { name: /解锁|Unlock/i }).first().click()

    await expect(page.getByTestId('visa-add-btn')).toBeEnabled({ timeout: 15_000 })
  })
})

test.describe('AtlasSeal Web Shell — Privacy Canary 8362517, Demo Sync Guard & Sealpack Overwrite/Rollback', () => {
  test('masks Privacy Canary 8362517 across DOM, inputs, modals, and blocks unencrypted sync export', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await waitForAppReady(page)

    await page.getByTestId('rail-nav-settings').click()
    await expect(page.getByTestId('settings-view')).toBeVisible()
    const nameInput = page.getByTestId('settings-display-name-input')
    await nameInput.fill(`旅人-${CANARY_DIGITS}`)
    await page.getByTestId('settings-save-profile-btn').click()
    await expect(nameInput).toHaveValue(`旅人-${CANARY_DIGITS}`)

    await page.getByTestId('privacy-mode-toggle').click()

    for (const tab of ['settings', 'globe', 'passport', 'visa', 'mustVisit', 'parallel', 'sync'] as const) {
      await page.getByTestId(`rail-nav-${tab}`).click()
      await assertNoCanaryLeak(page)
    }

    await expect(page.getByTestId('privacy-export-required-alert')).toBeVisible()
  })

  test('blocks .sealpack sync during Demo Mode, then completes real export -> Overwrite Diff Confirmation Modal -> pre-import Rollback', async ({
    page
  }) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-web-sealpack-'))
    const preparedPath = path.join(tmpDir, 'prepared.sealpack')
    const preparedBytes = await exportSealpack(createDemoTravelerSnapshot(), {}, {
      mode: 'lite',
      sourcePlatform: 'windows',
      sourceDeviceName: 'Test-PC'
    })
    fs.writeFileSync(preparedPath, preparedBytes)

    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto('/')
      await waitForAppReady(page)

      // Regression: Demo Mode MUST block .sealpack export/import cleanly
      await page.getByTestId('demo-mode-toggle').click()
      await expect(page.getByTestId('demo-mode-banner')).toBeVisible()
      await page.getByTestId('rail-nav-sync').click()
      await expect(page.getByTestId('sync-demo-blocked-banner')).toBeVisible()
      await expect(page.getByTestId('export-sealpack-btn')).toBeDisabled()
      await expect(page.getByTestId('import-sealpack-btn')).toBeDisabled()

      // Click 1-click Exit Demo Mode button -> sync unlocked on real empty archive (0 visits)
      await page.getByTestId('sync-exit-demo-btn').click()
      await expect(page.getByTestId('sync-demo-blocked-banner')).toBeHidden()
      await expect(page.getByTestId('export-sealpack-btn')).toBeEnabled()
      await expect(page.getByTestId('sync-import-card').locator('.asf-stat-value').first()).toHaveText('0')

      // Export real archive .sealpack
      const dlPromise = page.waitForEvent('download')
      await page.getByTestId('export-sealpack-btn').click()
      const dl = await dlPromise
      expect(dl.suggestedFilename()).toMatch(/\.sealpack$/i)
      const exportedPath = path.join(tmpDir, 'real-empty.sealpack')
      await dl.saveAs(exportedPath)
      expect(fs.statSync(exportedPath).size).toBeGreaterThan(100)

      // Import prepared .sealpack -> mandatory Overwrite Diff Confirmation Modal MUST open
      const fcPromise = page.waitForEvent('filechooser')
      await page.getByTestId('import-sealpack-btn').click()
      const fc = await fcPromise
      await fc.setFiles(preparedPath)

      await expect(page.getByTestId('overwrite-danger-banner')).toBeVisible({ timeout: 15_000 })
      await page.getByTestId('confirm-overwrite-btn').click()
      await expect(page.getByTestId('overwrite-danger-banner')).toBeHidden()

      await expect(page.getByTestId('restore-rollback-btn')).toBeVisible({ timeout: 15_000 })
      await expect(
        page.getByTestId('sync-import-card').locator('.asf-stat-value').first()
      ).not.toHaveText('0')

      // One-click pre-import Rollback restores local visits count back to 0
      await page.getByTestId('restore-rollback-btn').click()
      await expect(page.getByTestId('confirm-rollback-btn')).toBeVisible()
      await page.getByTestId('confirm-rollback-btn').click()
      await expect(page.getByTestId('confirm-rollback-btn')).toBeHidden({ timeout: 15_000 })
      await expect(
        page.getByTestId('sync-import-card').locator('.asf-stat-value').first()
      ).toHaveText('0', { timeout: 15_000 })
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  test('verifies borderless click-to-edit Passport, KR/EU nationalities, Visa PDF source archival, Track cleanup, and Blind Box country/global scope', async ({
    page
  }) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-web-v1-features-'))
    const samplePdfPath = path.join(tmpDir, 'schengen-evisa-2026.pdf')
    fs.writeFileSync(
      samplePdfPath,
      Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n', 'utf8')
    )

    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto('/')
      await waitForAppReady(page)

      // 1. Settings nationality selector includes KR and EU
      await page.getByTestId('rail-nav-settings').click()
      await expect(page.getByTestId('settings-view')).toBeVisible()
      const natSelect = page.getByTestId('settings-nationality-select')
      await expect(natSelect.locator('option[value="KR"]')).toHaveCount(1)
      await expect(natSelect.locator('option[value="EU"]')).toHaveCount(1)
      await natSelect.selectOption('EU')
      await page.getByTestId('settings-save-profile-btn').click()

      // 2. Passport cover & bio page contain ZERO country/nationality codes (no CN/EU) and support direct click-to-edit
      await page.getByTestId('rail-nav-passport').click()
      await expect(page.getByTestId('passport-view')).toBeVisible()
      await expect(page.locator('.asp-cover-issuer')).toHaveCount(0)
      await page.locator('.asp-cover-open-btn').click()
      const bioField = page.getByTestId('passport-bio-field-displayName')
      await expect(bioField).toBeVisible()
      const bioText = await page.locator('.asp-bio-fields').innerText()
      expect(bioText).not.toMatch(/\bCN\b/)
      expect(bioText).not.toMatch(/签发国家|Issuing Country|护照国籍/)

      // Direct click-to-edit on bio page
      await bioField.click()
      await expect(page.getByTestId('passport-bio-edit-form')).toBeVisible()
      await page.getByTestId('passport-bio-input-displayName').fill('星野行者')
      await page.getByTestId('passport-bio-input-passportArchiveNo').fill('AS-STAR-001')
      await page.getByTestId('passport-bio-save-btn').click()
      await expect(page.getByTestId('passport-bio-field-displayName')).toContainText('星野行者')
      await expect(page.getByTestId('passport-bio-field-passportArchiveNo')).toContainText('AS-STAR-001')

      // 3. Visa PDF source archival, preview, and Privacy Mode lock
      await page.getByTestId('rail-nav-visa').click()
      await expect(page.getByTestId('visa-wallet-view')).toBeVisible()
      await page.getByTestId('visa-add-btn').click()
      await page.locator('.as-modal [role="tab"]').nth(2).click()
      await page.getByLabel('签证名称').fill('法国申根电子签')
      await page.getByTestId('visa-attachment-file-input').setInputFiles(samplePdfPath)
      await expect(page.getByTestId('visa-attachment-summary')).toContainText('schengen-evisa-2026.pdf')
      await page.locator('.as-modal button[type="submit"]').click()

      await expect(page.getByTestId('visa-card-attachment-badge').first()).toBeVisible()
      await expect(page.getByTestId('visa-view-source-btn')).toBeEnabled()
      await page.getByTestId('visa-view-source-btn').click()
      await expect(page.getByTestId('visa-doc-export-btn')).toBeVisible()
      await page.locator('[role="dialog"] .as-modal-head .as-icon-btn').last().click()
      await expect(page.getByTestId('visa-doc-export-btn')).toBeHidden()

      // Privacy mode disables source preview and masks archived filename
      await page.getByTestId('privacy-mode-toggle').click()
      await expect(page.getByTestId('visa-view-source-btn')).toBeDisabled()
      await page.getByTestId('privacy-mode-toggle').click()

      // 4. Track Manager partial delete + one-click clear all tracks (using Demo Mode archive)
      await page.getByTestId('demo-mode-toggle').click()
      await page.getByTestId('rail-nav-globe').click()
      await expect(page.getByTestId('globe-manage-tracks-btn')).toBeVisible()
      await page.getByTestId('globe-manage-tracks-btn').click()
      await expect(page.getByTestId('track-manager-tab-tracks')).toBeVisible()
      const trackCheckboxes = page.locator('[data-testid="track-manager-tracks-list"] input[type="checkbox"]')
      const initialTrackCount = await trackCheckboxes.count()
      expect(initialTrackCount).toBeGreaterThanOrEqual(2)
      await trackCheckboxes.first().check()
      await page.getByTestId('track-manager-delete-selected-tracks-btn').click()
      await page.getByTestId('track-manager-confirm-btn').click()
      await expect(trackCheckboxes).toHaveCount(initialTrackCount - 1)

      await page.getByTestId('track-manager-clear-all-tracks-btn').click()
      await page.getByTestId('track-manager-confirm-btn').click()
      await expect(trackCheckboxes).toHaveCount(0)
      await page.keyboard.press('Escape')

      // 5. Travel Blind Box supports Global (default) and specific Country scope (e.g. JP)
      await page.getByTestId('rail-nav-blindbox').click()
      await expect(page.getByTestId('blindbox-scope-chip-GLOBAL')).toHaveAttribute('aria-pressed', 'true')
      await page.getByTestId('blindbox-scope-select').selectOption('JP')
      await page.getByTestId('blindbox-parcel-btn').focus()
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('blindbox-view')).toContainText(/JP|日本|Japan/)

      // 6. Manual Update Checker: ZERO network calls before click; explicit click parses GitHub Release cleanly
      let updateApiHits = 0
      await page.route('https://api.github.com/repos/suirinx/atlas-seal/releases/latest', async (route) => {
        updateApiHits += 1
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            tag_name: 'v9.9.9',
            name: 'AtlasSeal · 星篆 v9.9.9',
            html_url: 'https://github.com/suirinx/atlas-seal/releases/tag/v9.9.9',
            published_at: '2026-12-25T00:00:00Z',
            body: '- Manual updater verification highlight',
            assets: [
              {
                name: 'AtlasSeal-Setup-9.9.9.exe',
                size: 120_000_000,
                browser_download_url:
                  'https://github.com/suirinx/atlas-seal/releases/download/v9.9.9/AtlasSeal-Setup-9.9.9.exe'
              }
            ]
          })
        })
      })
      await page.getByTestId('rail-nav-settings').click()
      await expect(page.getByTestId('settings-updates-card')).toBeVisible()
      expect(updateApiHits).toBe(0)
      await page.getByTestId('settings-check-updates-btn').click()
      await expect(page.getByTestId('settings-updates-available')).toBeVisible({ timeout: 10_000 })
      await expect(page.getByTestId('settings-updates-available')).toContainText('v9.9.9')
      expect(updateApiHits).toBe(1)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
