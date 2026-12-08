import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

const fake = `#!/bin/bash
printf '%s\n' "$*" >> "$RECEIPTS"
case "$*" in
  *'install-deps --dry-run chromium')
    case "$MODE" in
      ready) echo "All system dependencies are installed." ;;
      unsupported) echo "Cannot install dependencies for this host." ;;
      *) echo "Missing system dependencies (1)"; exit 1 ;;
    esac ;;
  *'install-deps chromium') test "$MODE" != failure ;;
  *'install chromium') test "$MODE" != browser-failure ;;
  *) exit 2 ;;
esac
`

function setup(mode) {
  const dir = mkdtempSync(join(tmpdir(), 'khata-chromium-'))
  try {
    const path = join(dir, 'invocations.log')
    writeFileSync(join(dir, 'node'), fake, { mode: 0o700 })
    const r = spawnSync('bash', ['scripts/install-ci-chromium.sh'], {
      env: { ...process.env, PATH: dir + ':' + process.env.PATH, MODE: mode, RECEIPTS: path }, encoding: 'utf8',
    })
    return { code: r.status, steps: readFileSync(path, 'utf8').trim().split('\n').map(x => x.replace('node_modules/playwright/cli.js ', '')), log: r.stdout }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('avoids network APT only when Playwright confirms the complete dependency set', () => {
  const r = setup('ready')
  assert.equal(r.code, 0)
  assert.deepEqual(r.steps, ['install-deps --dry-run chromium', 'install chromium'])
})

for (const mode of ['missing', 'unsupported']) {
  test('installs required system dependencies before the browser on ' + mode, () => {
    const r = setup(mode)
    assert.equal(r.code, 0)
    assert.deepEqual(r.steps, ['install-deps --dry-run chromium', 'install-deps chromium', 'install chromium'])
    assert.match(r.log, /system dependency installation .*exit 0/u)
  })
}

test('propagates dependency and browser installation failures', () => {
  const deps = setup('failure')
  assert.notEqual(deps.code, 0)
  assert.equal(deps.steps.at(-1), 'install-deps chromium')
  assert.notEqual(setup('browser-failure').code, 0)
})
