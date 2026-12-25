import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

// An isolated, local-only download fixture. No production application or data.
assert.equal(execFileSync('locale',['charmap'],{encoding:'utf8'}).trim(),'UTF-8')
const browser = await chromium.launch(process.env.KHATA_CHROMIUM_EXECUTABLE
  ? { executablePath: process.env.KHATA_CHROMIUM_EXECUTABLE } : {})
try {
  const page = await browser.newPage()
  await page.goto('about:blank')
  const results = []
  for (const name of ['invoice-1.pdf', 'দোকান-1.pdf', 'खाता-1.pdf']) {
    const pending = page.waitForEvent('download')
    await page.evaluate(filename => {
      const file = new File(['%PDF-1.4\n'], filename, {type:'application/pdf'})
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = file.name
      document.body.append(link)
      link.click()
    }, name)
    const download = await pending
    const actual = download.suggestedFilename()
    assert.equal(actual, name, 'Unicode PDF filename must survive isolated Chromium')
    assert.equal(await download.failure(), null)
    assert.equal(await readFile(await download.path(), 'utf8'), '%PDF-1.4\n')
    results.push({expected:name,actual,status:'PASS'})
  }
  console.log(JSON.stringify({scope:'ISOLATED_CHROMIUM_LOCALE_PREFLIGHT',locale:'UTF-8',browser:browser.version(),results}))
} finally {
  await browser.close()
}
