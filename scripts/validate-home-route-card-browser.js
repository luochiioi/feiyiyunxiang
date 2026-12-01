const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')

const origin = 'http://127.0.0.1:8431'
const home = '/pages/index/index'
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' }
const snapshotDir = path.resolve(process.env.ROUTE_CARD_OUTPUT || '.superpowers/home-route-card')
const root = path.resolve(process.env.ROUTE_CARD_WEB || 'app/unpackage/dist/build/web')
const mode = process.argv[2] || 'after'

async function serve() {
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, origin).pathname
      const filename = path.resolve(root, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname))
      if (!filename.startsWith(root + path.sep)) throw Error('Invalid path')
      const extension = path.extname(filename)
      const file = await fs.readFile(filename)
      res.setHeader('Content-Type', mime[extension] || 'application/octet-stream')
      res.end(extension === '.js' ? mockBundle(file.toString('utf8')) : file)
    } catch (_) {
      res.statusCode = 404
      res.end('Not found')
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(8431, '127.0.0.1', resolve))
  return server
}

function mockBundle(source) {
  return source.replace(/\b\w+\.callFunction\(\{name:/g, 'window.__mockCloud({name:')
    // Drive the compiled map's event handlers in the absence of an external map SDK.
    .replace(/new UTSJSONObject\(\{id:"exploration-map"[^}]*\}\)/, match => '(window.__routeMap = ' + match + ')')
}

function installFixtures(options) {
  const viewport = { latitude: 22.1974, longitude: 113.5413, scale: 16 }
  const point = { id: 'courtyard', title: '博物馆外广场', description: '在广场记录这次探索。', ...viewport, radius: 300 }
  const exhibit = { ...point, id: 'tile', title: '蓝白瓷砖展品', reward: 'tile', clue: { story: '展品故事内容', question: '请选择图案', options: ['花纹'] } }
  const route = {
    id: 'museum', version: 'public', name: '澳门博物馆与海上丝绸之路蓝白瓷砖非遗文化探索路线',
    region: '澳门', description: '本地浏览器验收路线。', viewport,
    nodes: [{ ...point, id: 'current-stop', title: '新版公开点位' }], exhibitTitle: exhibit.title,
    activities: [], chapters: [{ act: 2, title: '博物馆的海上故事', gateText: '' }]
  }
  const other = { ...route, id: 'other', name: '另一条公开路线', nodes: [{ ...point, id: 'other-stop' }], chapters: [] }
  const combined = { ...route, id: 'combined', name: '合并后的博物馆路线', cultureSourceRoutes: [route.id],
    viewport: { ...viewport, scale: 12 }, nodes: [{ ...point, title: '合并路线广场' }] }
  const combinedProgress = { runId: 'run-combined', routeId: combined.id, purpose: 'solo',
    snapshot: combined, completed: [], activities: [], done: 0, total: 1 }
  // HBuilderX Web stores primitives using uni's type envelope.
  const store = (key, data) => localStorage.setItem(key, JSON.stringify({ type: typeof data, data }))
  if (options.account !== false) {
    store('fy-session', JSON.stringify({ uid: 'A', token: 'fixture-A', expiresAt: Date.now() + 3600000 }))
    store('fy-run-A', 'run-A')
  }
  store('fy-run-B', 'run-B')
  window.__store = store
  window.__fixture = { stage: options.stage || 'outdoor', fail: options.fail || false, delay: options.delay || false, reads: [], release: null }
  const fixture = window.__fixture
  const progress = token => {
    const otherAccount = token === 'fixture-B'
    const done = !otherAccount && fixture.stage !== 'outdoor'
    return {
      runId: otherAccount ? 'run-B' : 'run-A', routeId: route.id, version: 'old', purpose: 'solo',
      done: done ? 1 : 0, total: 1, completed: done ? ['courtyard'] : [], activities: [],
      exhibitCompleted: !otherAccount && fixture.stage === 'story',
      snapshot: {
        ...route, version: 'old', nodes: [{ ...point, title: otherAccount ? '账号乙点位' : point.title }],
        ...(done ? { exhibit } : {})
      }
    }
  }
  window.__mockCloud = async ({ data }) => {
    const { action, payload, token } = data
    fixture.reads.push({ action, payload, token })
    let value = null
    if (action === 'catalog') {
      if (fixture.catalogFail) return { result: { code: 'SERVICE_UNAVAILABLE' } }
      value = [fixture.merge ? combined : route, other]
    }
    if (action === 'notificationsSummary') value = { unread: token ? 1 : 0 }
    if (action === 'progress' || action === 'routeProgress') {
      if (payload.routeId === 'combined' || payload.runId === 'run-combined') value = combinedProgress
      else {
        if (action === 'progress' && payload.runId !== (token === 'fixture-B' ? 'run-B' : 'run-A')) return { result: { code: 'NOT_FOUND' } }
        value = progress(token)
      }
      if (fixture.delay && token === 'fixture-A' && action === 'progress') {
        fixture.delay = false
        await new Promise(resolve => { fixture.release = resolve })
        fixture.settled = true
      }
      if (fixture.fail) return { result: { code: 'SERVICE_UNAVAILABLE' } }
    }
    if (action === 'storyLibrary') value = [
      { act: 2, title: '其他路线不应显示', routeId: other.id, runId: 'run-other', unlocked: true, started: false },
      { act: 2, title: '博物馆的海上故事', routeId: route.id, runId: 'run-A', unlocked: true, started: true }
    ]
    if (action === 'uploadMedia') value = { id: 'fixture-media' }
    if (action === 'checkin') {
      if (payload.runId !== 'run-A' || payload.nodeId !== 'courtyard' || payload.mediaId !== 'fixture-media') return { result: { code: 'NOT_FOUND' } }
      fixture.stage = 'exhibit'
      fixture.saved = true
      value = { id: 'fixture-checkin' }
    }
    if (action === 'nodeRecord' && fixture.saved && payload.nodeId === 'courtyard') value = { createdAt: Date.now(), note: '', mediaId: '' }
    return { result: { code: 'OK', data: value } }
  }
}

function exact(page, label) {
  return page.getByText(label, { exact: true })
}

async function showRoute(page, id) {
  await page.locator('.map-rail.right .action').filter({ hasText: /^路线$/ }).click()
  await page.locator('#route-map-' + id).click()
  await page.waitForURL('**/#' + home)
}

async function capture(page, name) {
  await page.screenshot({ path: path.join(snapshotDir, mode + '-' + name + '.png') })
}

async function layout(open) {
  for (const [width, height] of [[390, 844], [320, 568], [375, 667]]) {
    const page = await open({ width, height })
    try {
      await showRoute(page, 'museum')
      const panel = page.locator('.route-panel')
      await panel.waitFor()
      if (width === 390) await capture(page, 'collapsed-390')
      const primary = panel.locator('.task-button').filter({ hasText: /^去馆外打卡$/ })
      const direct = await primary.isVisible()
      const collapsedBox = await panel.boundingBox()
      const toggle = panel.locator('.route-toggle')
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
      await toggle.click()
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
      assert.equal(new URL(page.url()).hash, '#' + home)
      if (width !== 375) await capture(page, width === 390 ? 'expanded-390' : 'expanded-320')
      if (width === 320) {
        await toggle.click()
        await capture(page, 'collapsed-320')
        await toggle.click()
      }
      if (mode === 'before') {
        assert.equal(direct, false, 'Baseline already supports the collapsed action')
        assert.equal(await exact(panel, '前往私密打卡').isVisible(), true)
        continue
      }
      assert.equal(direct, true, 'Collapsed card must expose the outdoor action')
      const label = panel.locator('.route-name')
      assert.ok((await label.boundingBox()).height <= 40, 'Route name exceeds two lines')
      const rails = await page.locator('.map-rail').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().bottom))
      const panelBox = await panel.boundingBox()
      assert.ok(collapsedBox.height <= 68 && collapsedBox.height <= panelBox.height * 0.65, 'Collapsed route must be a noticeably shorter strip')
      assert.ok(collapsedBox.width <= 280 && panelBox.width >= collapsedBox.width + 12, 'Collapsed route must leave space alongside it')
      assert.ok(Math.abs(collapsedBox.x - panelBox.x) < 1, 'Collapsed route must stay against the left edge')
      assert.ok(rails.every(bottom => bottom <= panelBox.y), 'Route card overlaps side controls')
      for (const control of [toggle, primary]) {
        const box = await control.boundingBox()
        assert.ok(box.width >= 44 && box.height >= 44, 'Route control touch target is smaller than 44×44')
      }
      await page.keyboard.press('Tab')
      await toggle.focus()
      assert.equal(await toggle.evaluate(element => element.matches(':focus-visible') && getComputedStyle(element).outlineStyle === 'solid'), true)
      await page.locator('.map-rail.right [aria-label="放大地图"]').click()
      await page.waitForFunction(() => window.__routeMap.scale === 17)
      await page.locator('.map-rail.right [aria-label="缩小地图"]').click()
      await page.waitForFunction(() => window.__routeMap.scale === 16)
      await page.locator('.map-rail.right .action').filter({ hasText: /^定位$/ }).click()
      await page.waitForFunction(() => window.__routeMap.markers.some(marker => marker.id === 90000))
      await page.locator('.home-message-dot').waitFor()
      if (width === 390) {
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } })
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.home-bottom')).bottom === '48px')
        assert.ok((await panel.boundingBox()).y >= 0)
        await cdp.detach()
        await toggle.click()
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
        const restoredBox = await panel.boundingBox()
        assert.equal(restoredBox.height, collapsedBox.height)
        assert.equal(restoredBox.width, collapsedBox.width)
        for (const control of [toggle, primary]) {
          const box = await control.boundingBox()
          assert.ok(box.width >= 44 && box.height >= 44, 'Compact route control touch target is smaller than 44×44')
        }
        await primary.click()
        await page.waitForURL(/nodeId=museum%(?:25)?3Acourtyard.*runId=run-A/i)
        await exact(page, '博物馆外广场').waitFor()
      }
    } finally { await page.context().close() }
  }
}

async function changeAccount(page, uid) {
  await page.evaluate(async uid => {
    const entry = performance.getEntriesByType('resource').find(item => /\/assets\/api\.[^/]+\.js$/.test(item.name))
    const api = await import(entry.name)
    api.s.value = uid == null ? null : { uid, token: 'fixture-' + uid, expiresAt: Date.now() + 3600000 }
  }, uid)
}

async function setView(page, finish) {
  await page.evaluate(finish => {
    const map = window.__routeMap
    map.onRegionchange({ type: 'begin', causedBy: 'drag' })
    if (finish) map.onRegionchange({ type: 'end', causedBy: 'drag', detail: { centerLocation: { latitude: 22.2, longitude: 113.55 }, scale: 17 } })
  }, finish)
}

async function releaseProgress(page) {
  await page.evaluate(() => window.__fixture.release())
}

async function flows(open) {
  const viewport = { width: 390, height: 844 }
  const withPage = async (options, verify) => {
    const page = await open(viewport, options)
    try { await verify(page) } finally { await page.context().close() }
  }
  const button = (page, label) => page.locator('.route-panel .task-button').filter({ hasText: label })
  const afterProgressStarts = page => page.waitForFunction(() => typeof window.__fixture.release === 'function')

  await withPage({}, async page => {
    await button(page, '去馆外打卡').waitFor()
    await exact(page.locator('.route-panel'), '已完成 0 / 1').waitFor()
    const startupActions = await page.evaluate(() => window.__fixture.reads.map(call => call.action))
    assert.ok(startupActions.every(action => ['catalog', 'progress', 'notificationsSummary'].includes(action)), 'Restoring the card must use read actions only')
    await setView(page, true)
    await page.evaluate(() => {
      const map = window.__routeMap
      map.onMarkertap({ markerId: map.markers[0].id })
    })
    await exact(page.locator('.node-panel'), '博物馆外广场').waitFor()
    assert.equal(await page.locator('.route-panel').count(), 0)
    await capture(page, 'point-390')
    await page.locator('.node-action').click()
    await page.waitForURL(/nodeId=museum%(?:25)?3Acourtyard/i)
    await page.goBack()
    await exact(page.locator('.node-panel'), '博物馆外广场').waitFor()
    await page.waitForFunction(() => window.__routeMap.latitude === 22.2 && window.__routeMap.longitude === 113.55 && window.__routeMap.scale === 17)
    await page.locator('.node-close').click()
    await page.evaluate(() => {
      window.__store('fy-draft-A-run-A-museum:courtyard', JSON.stringify({
        requestId: 'fixture-request', mime: 'image/png', note: '', mediaId: '',
        base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOSsAAAAASUVORK5CYII='
      }))
    })
    await button(page, '去馆外打卡').click()
    await page.waitForURL(/nodeId=museum%(?:25)?3Acourtyard.*runId=run-A/i)
    await page.getByText(/在打卡范围内/).waitFor()
    await page.locator('button, uni-button').filter({ hasText: /^提交打卡$/ }).click()
    await exact(page, '打卡已保存，仅本人可见。').waitFor()
    await page.goBack()
    await button(page, '进馆找彩蛋').waitFor()
    await exact(page.locator('.route-panel'), '已完成 1 / 1').waitFor()
    await page.waitForFunction(() => window.__routeMap.scale === 17)
  })

  await withPage({}, async page => {
    await button(page, '去馆外打卡').waitFor()
    await setView(page, true)
    await page.evaluate(() => {
      const map = window.__routeMap
      map.onMarkertap({ markerId: map.markers[0].id })
    })
    await exact(page.locator('.node-panel'), '博物馆外广场').waitFor()
    await page.locator('.map-rail.right .action').filter({ hasText: /^路线$/ }).click()
    await page.evaluate(() => { window.__fixture.merge = true })
    await page.goBack()
    await exact(page.locator('.home-title'), '合并后的博物馆路线').waitFor()
    await exact(page.locator('.node-panel'), '合并路线广场').waitFor()
    await page.waitForFunction(() => window.__routeMap.latitude === 22.2 && window.__routeMap.longitude === 113.55 && window.__routeMap.scale === 17)
    await page.locator('.node-close').click()
    await button(page, '去馆外打卡').click()
    await page.waitForURL(/nodeId=combined%(?:25)?3Acourtyard.*runId=run-combined/i)
  })

  await withPage({ delay: true }, async page => {
    await afterProgressStarts(page)
    await showRoute(page, 'other')
    await releaseProgress(page)
    await exact(page.locator('.route-panel'), '另一条公开路线').waitFor()
    await page.evaluate(() => { window.__fixture.delay = true; window.__fixture.release = null; window.__fixture.settled = false })
    await page.locator('.map-rail.right .action').filter({ hasText: /^路线$/ }).click()
    await afterProgressStarts(page)
    await page.goBack()
    await page.locator('button, uni-button').filter({ hasText: /^退出路线$/ }).click()
    await releaseProgress(page)
    await page.waitForFunction(() => window.__fixture.settled === true)
    await page.locator('.route-panel').waitFor({ state: 'hidden' })
    await showRoute(page, 'museum')
    await button(page, '去馆外打卡').waitFor()
    assert.equal(await page.locator('.route-toggle').getAttribute('aria-expanded'), 'false')
  })

  await withPage({ delay: true }, async page => {
    await afterProgressStarts(page)
    await setView(page, false)
    await releaseProgress(page)
    await page.waitForFunction(() => window.__fixture.settled === true)
    await setView(page, true)
    assert.equal(await page.locator('.route-panel').count(), 0)
    await page.locator('.map-rail.right [aria-label="放大地图"]').click()
    await page.waitForFunction(() => window.__routeMap.scale === 18)
  })

  await withPage({ stage: 'exhibit', delay: true }, async page => {
    await afterProgressStarts(page)
    await changeAccount(page, 'B')
    await showRoute(page, 'museum')
    await button(page, '去馆外打卡').waitFor()
    await page.locator('.route-toggle').click()
    await exact(page.locator('.route-panel'), '下一站 · 账号乙点位').waitFor()
    await releaseProgress(page)
    await page.waitForFunction(() => window.__fixture.settled === true)
    await button(page, '去馆外打卡').click()
    await page.waitForURL(/nodeId=museum%(?:25)?3Acourtyard.*runId=run-B/i)
    await exact(page, '账号乙点位').waitFor()
    await page.goBack()
    await page.waitForURL('**/#' + home)
    await page.evaluate(() => {
      const map = window.__routeMap
      map.onMarkertap({ markerId: map.markers[0].id })
    })
    await exact(page.locator('.node-panel'), '账号乙点位').waitFor()
    await changeAccount(page, null)
    await button(page, '去馆外打卡').waitFor()
    const toggle = page.locator('.route-toggle')
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
    await exact(page.locator('.route-panel'), '下一站 · 新版公开点位').waitFor()
    await button(page, '去馆外打卡').click()
    await page.waitForURL(/nodeId=museum%(?:25)?3Acurrent-stop$/i)
    await exact(page, '微信登录').waitFor()
  })

  await withPage({ stage: 'exhibit' }, async page => {
    await button(page, '进馆找彩蛋').waitFor()
    await page.evaluate(() => { window.__fixture.fail = true; window.__fixture.catalogFail = true })
    await page.locator('.map-rail.right .action').filter({ hasText: /^路线$/ }).click()
    await page.goBack()
    await button(page, '进馆找彩蛋').waitFor()
    await exact(page.locator('.route-panel'), '已完成 1 / 1').waitFor()
  })

  await withPage({ fail: true }, async page => {
    await showRoute(page, 'museum')
    await button(page, '查看路线任务').click()
    await page.waitForURL(/route-detail\?routeId=museum$/)
    const retry = page.locator('button, uni-button').filter({ hasText: /^重试$/ })
    await retry.waitFor()
    await page.evaluate(() => { window.__fixture.fail = false })
    await retry.click()
    await retry.waitFor({ state: 'hidden' })
    await exact(page, '博物馆外广场').waitFor()
  })

  await withPage({ stage: 'story' }, async page => {
    await button(page, '继续剧情').click()
    await page.waitForURL(/story\?routeId=museum$/)
    await exact(page, '第 2 幕 · 博物馆的海上故事').waitFor()
    await exact(page, '继续阅读 ›').waitFor()
    assert.equal(await exact(page, '第 2 幕 · 其他路线不应显示').count(), 0)
  })
  console.log('Cold restore, check-in submission, map return, merged routes, late response, account switch, weak network and scoped story verified.')
}

async function main() {
  await fs.mkdir(snapshotDir, { recursive: true })
  const server = await serve()
  let browser
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true })
    const open = async (viewport, options = {}) => {
      const context = await browser.newContext({ serviceWorkers: 'block', viewport, permissions: ['geolocation'], geolocation: { latitude: 22.1974, longitude: 113.5413 } })
      await context.addInitScript(installFixtures, options)
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      await page.goto(origin + '/#' + home)
      return page
    }
    await layout(open)
    const indoor = await open({ width: 390, height: 844 }, { stage: 'exhibit' })
    try {
      await showRoute(indoor, 'museum')
      const button = exact(indoor.locator('.route-panel'), '进馆找彩蛋')
      if (mode === 'before') {
        assert.equal(await button.isVisible(), false)
        await indoor.locator('.route-toggle').click()
        assert.equal(await button.isVisible(), false)
        assert.equal(await exact(indoor.locator('.route-panel'), '查看路线任务').isVisible(), true)
        console.log('Baseline gaps reproduced: collapsed outdoor action and direct indoor action are absent.')
      } else {
        await indoor.locator('.task-button').filter({ hasText: /^进馆找彩蛋$/ }).click()
        await indoor.waitForURL(/nodeId=museum%(?:25)?3Atile.*runId=run-A/i)
        await exact(indoor, '蓝白瓷砖展品').waitFor()
        console.log('Card layout and direct outdoor/indoor navigation verified.')
      }
    } finally { await indoor.context().close() }
    if (mode === 'after') await flows(open)
  } finally {
    if (browser) await browser.close()
    await new Promise(resolve => server.close(resolve))
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
