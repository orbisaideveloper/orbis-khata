import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const branch = 'refs/heads/tablet-test/lottery-v2-relay-20261221'

it('refuses an unapproved branch, tree, live route or missing same-link bindings before any build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'khata-qa-preflight-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  try {
    mkdirSync(join(dir, 'scripts'))
    copyFileSync('scripts/khata-test-signed-apk.sh', join(dir, 'scripts/khata-test-signed-apk.sh'))
    git('init', '-q')
    git('add', '.')
    git('-c', 'user.name=QA Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture')
    const tree = git('rev-parse', 'HEAD^{tree}')
    function refusal(env: NodeJS.ProcessEnv, reason: string) {
      const run = spawnSync('bash', ['scripts/khata-test-signed-apk.sh'], {
        cwd: dir, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8',
      })
      expect(run.status).toBe(1)
      expect(run.stderr).toContain(reason)
    }
    refusal({ GITHUB_REF: 'refs/heads/main' }, 'wrong test branch')
    refusal({ GITHUB_REF: branch }, 'source tree is not approved')
    const approved = { GITHUB_REF: branch, KHATA_QA_APPROVED_TREE: tree }
    refusal(approved, 'server containment not verified')
    refusal({ ...approved, KHATA_QA_RELAY_VERIFIED_TREE: tree }, 'unexpected Khata endpoint')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('keeps production and signed test package labels distinct and provides no tablet debug signer fallback', () => {
  const main = readFileSync('android/app/src/main/res/values/strings.xml', 'utf8')
  const qa = readFileSync('android/app/src/tabletTest/res/values/khata_test.xml', 'utf8')
  const gradle = readFileSync('android/app/build.gradle', 'utf8')
  expect(main).toContain('name="app_name">Khata Boi<')
  expect(qa).toContain('name="app_name">Khata Test<')
  expect(qa).toContain('name="package_name" translatable="false">com.orbisaideveloper.khata.tablettest<')
  expect(gradle).toContain("applicationIdSuffix '.tablettest'")
  expect(gradle).toContain('signingConfigs.tabletStable : null')
  expect(gradle).not.toContain('signingConfigs.debug')
})
