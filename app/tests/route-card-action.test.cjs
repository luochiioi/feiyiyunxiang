const assert = require('node:assert/strict')
const { existsSync, readFileSync } = require('node:fs')
const { stripTypeScriptTypes } = require('node:module')
const { join } = require('node:path')
const test = require('node:test')

const filename = join(__dirname, '../features/exploration/route-card-action.uts')
async function resolve(route, run, unavailable) {
  assert.ok(existsSync(filename), 'The route card decision module is missing')
  const source = readFileSync(filename, 'utf8').replace(/^import type .*\r?\n/gm, '')
  const { resolveRouteCardAction } = await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source)))
  const { kind, label, routeId, nodeId, runId } = resolveRouteCardAction(route, run, unavailable)
  return [kind, label, routeId, nodeId, runId]
}

const first = { id: 'first', title: '博物馆广场' }
const second = { id: 'second', title: '博物馆正门', afterClue: 'first' }
const exhibit = { id: 'exhibit', title: '蓝白瓷砖' }
const snapshot = { id: 'route', nodes: [first, second], activities: [], chapters: [] }
const route = { id: 'route', nextNodeId: 'route:first', done: 0, total: 2 }
const run = { routeId: 'route', runId: 'personal-run', version: '1', purpose: 'solo', snapshot, completed: [], done: 0, total: 2 }
const outdoorsDone = { ...run, done: 2, completed: ['first', 'second'] }
const story = { act: 1, title: '故事' }
const tasks = ['tasks', '查看路线任务', 'route', null, null]
const publicStart = ['outdoor', '去馆外打卡', 'route', 'route:first', null]

const cases = [
  ['new route uses the public first stop', route, null, false, publicStart],
  ['new route with no actionable stop opens its tasks', { ...route, nextNodeId: null }, null, false, tasks],
  ['personal run continues at the next unlocked stop', route, { ...run, completed: ['first'] }, false, ['outdoor', '去馆外打卡', 'route', 'route:second', 'personal-run']],
  ['a locked outdoor stop prevents completion', route, { ...run, done: 2, snapshot: { ...snapshot, nodes: [second], chapters: [story] } }, false, tasks],
  ['a title alone does not unlock the indoor stop', route, { ...outdoorsDone, snapshot: { ...snapshot, exhibitTitle: exhibit.title, chapters: [story] } }, false, tasks],
  ['an unlocked indoor stop is actionable after the counted tasks', route, { ...outdoorsDone, snapshot: { ...snapshot, exhibit, chapters: [story] } }, false, ['exhibit', '进馆找彩蛋', 'route', 'route:exhibit', 'personal-run']],
  ['an actionable outdoor stop takes precedence over an indoor exhibit', route, { ...run, snapshot: { ...snapshot, exhibit } }, false, ['outdoor', '去馆外打卡', 'route', 'route:first', 'personal-run']],
  ['completed exhibit yields to unfinished culture activity', route, { ...outdoorsDone, exhibitCompleted: true, done: 3, total: 3, snapshot: { ...snapshot, exhibit, activities: [{ id: 'quiz', title: '问答' }], chapters: [story] } }, false, tasks],
  ['finished indoor and culture tasks lead to the story', route, { ...outdoorsDone, exhibitCompleted: true, done: 3, total: 3, activities: ['quiz'], snapshot: { ...snapshot, exhibit, activities: [{ id: 'quiz', title: '问答' }], chapters: [story] } }, false, ['story', '继续剧情', 'route', null, null]],
  ['finished legacy route without story opens its detail', route, { ...outdoorsDone, purpose: undefined }, false, ['review', '回看路线', 'route', null, null]],
  ['missing snapshot falls back to tasks', route, { ...run, snapshot: null }, false, tasks],
  ['unavailable progress takes priority over the public first stop', route, null, true, tasks],
  ['old personal snapshot controls the next stop and run ID', { ...route, nextNodeId: 'route:new-point' }, { ...run, purpose: undefined, runId: 'old-run', snapshot: { ...snapshot, nodes: [{ id: 'old-point', title: '旧点位' }] } }, false, ['outdoor', '去馆外打卡', 'route', 'route:old-point', 'old-run']],
  ['cooperation progress cannot direct a personal check-in', route, { ...outdoorsDone, purpose: 'coop' }, false, publicStart],
  ['PK progress cannot direct a personal check-in', route, { ...outdoorsDone, purpose: 'pk' }, false, publicStart],
  ['a different route’s progress cannot direct check-in', route, { ...outdoorsDone, routeId: 'other-route' }, false, publicStart]
]

for (const [name, summary, progress, unavailable, expected] of cases) {
  test(name, async () => assert.deepEqual(await resolve(summary, progress, unavailable), expected))
}
