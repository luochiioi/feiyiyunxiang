const assert = require('node:assert/strict')
const test = require('node:test')
const { clientScript } = require('./helpers/client-script.cjs')

test('a delayed route start cannot replace a newer personal selection', async () => {
  const storage = new Map()
  const pending = new Map()
  const catalog = clientScript('features/exploration/catalog.uts', {
    shallowRef: value => ({ value }),
    session: { value: { uid: 'A', expiresAt: Date.now() + 60000 } },
    uni: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, value),
      removeStorageSync: key => storage.delete(key)
    },
    secured: (action, { routeId }) => {
      assert.equal(action, 'routeProgress')
      return new Promise(resolve => pending.set(routeId, resolve))
    }
  })
  const first = assert.rejects(catalog.run("startRoute('old')"), /ROUTE_SELECTION_CHANGED/)
  const second = catalog.run("startRoute('new')")
  pending.get('new')({ runId: 'new-run', routeId: 'new', snapshot: { id: 'new', nodes: [] } })
  await second
  pending.get('old')({ runId: 'old-run', routeId: 'old', snapshot: { id: 'old', nodes: [] } })
  await first
  assert.equal(storage.get('fy-run-A'), 'new-run')
  assert.equal(catalog.run('verifiedActiveRun().routeId'), 'new')
})
