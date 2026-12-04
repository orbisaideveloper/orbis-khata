import { expect, it, vi } from 'vitest'
import { printBill } from './bill-print'
import { printLedgerHtml } from '../native/ledger-print'

vi.mock('../native/ledger-print', () => ({ printLedgerHtml: vi.fn().mockResolvedValue(undefined) }))

it('prints only the selected invoice with escaped text and presentational markup', async () => {
  const sheet = document.createElement('article')
  sheet.className = 'bill-sheet'
  sheet.innerHTML = '<header><h1>Khata shop</h1></header><table><tbody><tr><td colspan="2">₹75.00</td></tr></tbody></table><img src="https://example.test/private"><script>bad()</script>'
  sheet.firstElementChild!.append('<b>customer note</b>')
  sheet.querySelector('td')!.setAttribute('onclick', 'bad()')
  await printBill([sheet], 'Khata-15')
  const [title, html] = vi.mocked(printLedgerHtml).mock.calls[0]
  expect(title).toBe('Khata-15')
  const output = new DOMParser().parseFromString(html, 'text/html')
  expect(output.body.textContent).toContain('Khata shop<b>customer note</b>₹75.00')
  expect(output.querySelector('td')?.colSpan).toBe(2)
  expect(output.querySelector('img,script,[onclick],b')).toBeNull()
})
