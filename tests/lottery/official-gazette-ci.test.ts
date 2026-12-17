// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { expect, test } from 'vitest'

test('runs the government Gazette collector regressions in the web mapping gate', () => {
  const result = spawnSync(
    'python3',
    ['-m', 'unittest', 'discover', '-s', 'scripts/lottery-results', '-p', 'test_api_schedule.py'],
    {
      encoding: 'utf8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15_000,
    },
  )
  expect(result.error).toBeUndefined()
  expect(result.status, result.stderr).toBe(0)
  expect(result.stderr).toMatch(/Ran [1-9]\d* tests? in /u)
  expect(result.stderr).toMatch(/^OK$/mu)
}, 20_000)
