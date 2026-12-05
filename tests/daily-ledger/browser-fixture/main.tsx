import { createRoot } from 'react-dom/client'
import DailyLedger from '../../../src/daily-ledger/DailyLedger'
import { webLedgerStore } from '../../../src/daily-ledger/web-store'
import '../../../src/index.css'
import '../../../src/daily-ledger/daily-ledger.css'

const actor = new URLSearchParams(location.search).get('actor')
if (actor !== 'browser-owner' && actor !== 'browser-other' && actor !== 'signed-out') {
  throw new Error('Missing synthetic browser actor')
}

const store = webLedgerStore(async <T,>(input: unknown): Promise<T> => {
  const response = await fetch('/__khata_e2e/ledger', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + actor, 'content-type': 'application/json' },
    body: JSON.stringify({ version: 'orbis.khata.data.v1', operation: 'daily-ledger', input }),
  })
  const body = await response.json()
  if (!response.ok) throw new Error(body.code)
  return body.data
})
createRoot(document.getElementById('root')!).render(<DailyLedger store={store} language="en" web/>)
