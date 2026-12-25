import { createHash } from 'node:crypto'
import { basename, resolve } from 'node:path'
import type { Plugin } from 'vite'

// Pin the entire audited source. A new import, browser global or side effect requires review.
const pins: Record<string,string> = {'store.ts':'81fdc019fb51fa5bfcf527278c3cfbec44ef3498359a4e26dd1669dc078e9f5b','CompanySyncPreview.tsx': '7d2355e62f66b250818a9f9659b0d7c3292a2e6572792680d4e8f1c96cd7e51f', 'DriveBackupPanel.tsx': '2753d0aaaa10b7e71811f7d90ca2513171c3f4804657e766cacc2f03ceacbcd5', 'AndroidLedgerLocalBackup.tsx': 'b762addc211fc34897a9a1d43ce45dff4bbcfef893e66a22ff36c33cb9098870', 'AndroidLedgerDrive.tsx': '9d9911573dd10ce4fd19f37dbee89a54d25faab33d210ab9ec7c0226e89f55cf'}
export function isolatedControls(): Plugin {
  return {
    name: 'isolated-native-controls', enforce: 'pre',
    resolveId(id) {
      if (!id.startsWith('virtual:qa/')) return
      const path=id.slice('virtual:qa/'.length)
      if(!/^(daily-ledger|native-local|demo)\/\w+$/u.test(path))throw new Error('Invalid QA path')
      return resolve('src',path+(path==='demo/store'?'.ts':'.tsx'))+'?qa-isolated'
    },
    transform(source, id) {
      if (!id.endsWith('?qa-isolated')) return
      const pin = pins[basename(id.split('?')[0])]
      if (!pin || createHash('sha256').update(source).digest('hex') !== pin)
        throw new Error('Review native QA isolation before updating source pins')
      if (id.endsWith('store.ts?qa-isolated')) return 'const sessionStorage = Object.create(null)\n'+source
      const provider = '../quality-centre/control-provider'
      const ports = ['../native/share-file','../native-local/runtime','./runtime',
        '../native-local/daily-drive-workflow','./daily-drive-workflow','../settings-child-back',
        '../accounting/api','../auth/client','../sync/drive-backup','./auto-drive-backup',
        '../daily-ledger/availability','./backup-set','./lottery-sync','./company-sync']
      for (const port of ports) source = source.replaceAll("'" + port + "'", "'" + provider + "'")
      return "const window = new EventTarget()\n" +
        source.replace("'../daily-ledger/AndroidLedgerLocalBackup'", "'virtual:qa/daily-ledger/AndroidLedgerLocalBackup'")
    }
  }
}
