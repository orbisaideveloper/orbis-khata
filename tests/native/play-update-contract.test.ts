import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const base = 'android/app/src/'
const java = '/java/com/orbisaideveloper/khata/'
const read = (path: string) => readFileSync(path, 'utf8')
const main = (path: string) => read(base + 'main' + java + path)

describe('Play updater isolation and executable evidence wiring', () => {
  it('constructs the real manager only behind the ordinary release eligibility gate and binds foreground lifecycle', () => {
    const activity = main('MainActivity.java')
    const controller = main('PlayUpdates.java')
    expect(activity).toMatch(/if\s*\(PlayUpdatePolicy\.eligible\(getPackageName\(\),[\s\S]*?FLAG_DEBUGGABLE[\s\S]*?new PlayUpdates\(this,/u)
    expect(activity).toMatch(/onResume\(\)[\s\S]*?playUpdates\.resume\(\)/u)
    expect(activity).toMatch(/onPause\(\)[\s\S]*?playUpdates\.pause\(\)/u)
    expect(controller).toContain('AppUpdateManagerFactory.create(activity)')
    expect(controller).toContain('SystemClock::elapsedRealtime')
    expect(controller).not.toContain('import com.google.android.play.core.appupdate.testing')
    expect(activity).not.toContain('FakeAppUpdateManager')
    expect(controller).toContain('policy.current(generation)')
  })

  it('registers the native fake journey and shared plain-Java/JUnit checks with existing Android test jobs', () => {
    const fakeTest = read(base + 'androidTest' + java + 'PlayUpdatesInstrumentedTest.java')
    const host = read(base + 'test' + java + 'PlayUpdatePolicyHostChecks.java')
    const junit = read(base + 'test' + java + 'PlayUpdatePolicyTest.java')
    const runner = read('scripts/khata.py')
    const registry = JSON.parse(read('tests/registry/android-acceptance.json')) as {
      cases: { id: string; source?: string; hostEvidence?: string[] }[]
    }
    const mapped = registry.cases.find(row => row.id === 'KH-AND-PLAY-UPDATE-FAKE-01')
    expect(mapped?.source).toBe(base + 'androidTest' + java + 'PlayUpdatesInstrumentedTest.java')
    expect(mapped?.hostEvidence).toContain(base + 'test' + java + 'PlayUpdatePolicyHostChecks.java')
    expect(fakeTest).toContain('new FakeAppUpdateManager(activity)')
    expect(fakeTest.match(/@Test public void /gu)).toHaveLength(6)
    // A positive or negative popup check must not silently use BASE_APPLICATION.
    expect(fakeTest).toContain('FLAG_RETRIEVE_INTERACTIVE_WINDOWS')
    expect(fakeTest).toContain('automation.getWindows()')
    expect(fakeTest).toContain('present && button ? renderedButtonText(text)')
    expect(fakeTest).toContain('button.getLayout().getText().toString()')
    expect(fakeTest).toContain('view instanceof Button')
    expect(fakeTest).not.toMatch(/equalsIgnoreCase|toUpperCase|toLowerCase/u)
    expect(fakeTest).toMatch(/void press\(int text\) \{\s*onView\(withText\(text\)\)\.inRoot\(isDialog\(\)\)\.check\(matches\(isDisplayed\(\)\)\)/u)
    expect(fakeTest).toContain('node.isVisibleToUser()')
    expect(fakeTest).toContain('expected.contentEquals(')
    expect(fakeTest).toContain('observedAt - absentSince >= ABSENCE_STABLE_MS')
    expect(fakeTest).toMatch(/void shown\(int text\) \{[\s\S]*?awaitWindowText\(text, true\);[\s\S]*?\.inRoot\(isDialog\(\)\)\.check/u)
    expect(fakeTest).toMatch(/void press\(int text\) \{[\s\S]*?awaitWindowText\(text, true\);[\s\S]*?\.inRoot\(isDialog\(\)\)\.perform/u)
    expect(fakeTest).toMatch(/void absent\(int text\) \{[\s\S]*?awaitWindowText\(text, false\);/u)
    expect(fakeTest).not.toContain('doesNotExist()')

    expect(junit.match(/@Test public void /gu)).toHaveLength(5)
    for (const check of ['foregroundGeneration', 'downloadedDeferralAndInstallLock', 'failedStartOrInstallRecovers']) {
      expect(host).toContain('static void ' + check + '()')
      expect(junit).toContain('PlayUpdatePolicyHostChecks.' + check + '()')
    }
    expect(runner).toContain("'testDebugUnitTest'")
    expect(runner).toContain("':app:connectedDebugAndroidTest'")
  })
})
