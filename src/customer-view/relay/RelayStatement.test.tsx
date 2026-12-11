import { render, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { RelayStatement } from './RelayStatement'
import type { Dataset } from './model'

it('keeps numeric reference order, stable ties, date bounds and integer-exact balances in every account', () => {
  const dataset: Dataset = { scope: { module:'khata', company:'company', party:'party', companyName:'Synthetic Shop', partyName:'Synthetic Customer' }, rows:[
    { id:'rec-c', date:'2026-11-07', reference:'বিল 10', kind:'sale', account:'receivable', amount:'305', value:'305' },
    { id:'rec-a', date:'2026-11-07', reference:'বিল 2', kind:'sale', account:'receivable', amount:'214', value:'214' },
    { id:'rec-b', date:'2026-11-07', reference:'বিল 2', kind:'receipt', account:'receivable', amount:'-107' },
    { id:'rec-opening', date:'2026-11-01', reference:'History', kind:'sale', account:'receivable', amount:'391' },
    { id:'pay-a', date:'2026-11-10', reference:'Bill 10', kind:'purchase', account:'payable', amount:'206' },
    { id:'pay-b', date:'2026-11-10', reference:'Bill 2', kind:'payment', account:'payable', amount:'-101' },
    { id:'ex-opening', date:'2026-11-01', reference:'Prior', kind:'expense', account:'expense_payable', amount:'797' },
    { id:'ex-c', date:'2026-11-11', reference:'After range', kind:'expense', account:'expense_payable', amount:'50000' },
  ] }
  const { container, rerender } = render(<RelayStatement dataset={dataset} from="2026-11-07" to="2026-11-10" language="en"/>)
  const sections = [...container.querySelectorAll('.customer-statement > section')]
  const rows = (section: Element) => [...section.querySelectorAll('tbody tr')].map(row=>[...row.querySelectorAll('td')].map(x=>x.textContent))
  expect(sections).toHaveLength(3)
  expect(rows(sections[0])).toEqual([
    ['2026-11-07','বিল 2','sale','₹2.14','₹2.14','₹6.05'],
    ['2026-11-07','বিল 2','receipt','—','−₹1.07','₹4.98'],
    ['2026-11-07','বিল 10','sale','₹3.05','₹3.05','₹8.03'],
  ])
  expect(rows(sections[1])).toEqual([
    ['2026-11-10','Bill 2','payment','—','−₹1.01','−₹1.01'],
    ['2026-11-10','Bill 10','purchase','—','₹2.06','₹1.05'],
  ])
  expect(rows(sections[2])).toEqual([])
  expect(within(sections[2] as HTMLElement).getByText('Opening: ₹7.97 · Closing: ₹7.97')).toBeVisible()
  expect(dataset.rows.map(row=>row.id)).toEqual(['rec-c','rec-a','rec-b','rec-opening','pay-a','pay-b','ex-opening','ex-c'])
  rerender(<RelayStatement dataset={dataset} from="2026-11-07" to="2026-11-10" language="bn"/>)
  expect(container.querySelectorAll('tbody tr')).toHaveLength(5)
})
