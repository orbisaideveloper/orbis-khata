import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HighlightTour } from './HighlightTour'
import { guideTitles, tours, type HighlightView } from './highlight-steps'
import type { Language } from './i18n'

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(() => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function Fixture({ view, language = 'en' }: { view: HighlightView; language?: Language }) {
  const [open, setOpen] = useState(false)
  return <>
    <button onClick={() => setOpen(true)}>Open fixture</button>
    {open && <HighlightTour view={view} language={language} onDismiss={() => setOpen(false)}/>}
  </>
}

function open() {
  const trigger = screen.getByRole('button', { name: 'Open fixture' })
  trigger.focus()
  fireEvent.click(trigger)
  return trigger
}

it.each([
  ['khata', '<div class="kh-company-modules"><select aria-label="Company"></select></div><button data-tour-bills>Bills</button><button data-tour-review>Review</button>', ['Company', 'Bills', 'Review']],
  ['lottery', '<div class="lottery-module"><header class="lottery-company-bar"><select aria-label="Organization"></select></header><div aria-label="Accounting workspace sections">Sections</div></div>', ['Organization', 'Accounting workspace sections', 'Accounting workspace sections']],
  ['customer', '<section class="customer-view"><p class="customer-intro">Shared accounts</p><header class="customer-heading"><button>Back to modules</button><button>Refresh</button></header><form class="customer-period"><p>Period</p></form></section>', ['Shared accounts', 'form', 'Refresh']],
  ['results', '<div class="results-controls">Draw date and time</div><div class="ticket-search">Ticket</div><p class="results-disclaimer">Official gazette</p>', ['Draw date and time', 'Ticket', 'Official gazette']],
  ['daily', '<div class="daily-home-heading">Ledger month</div><nav class="daily-tab-bar" aria-label="Ledger navigation"></nav><button class="ms-card">Budget card</button>', ['Ledger month', 'Ledger navigation', 'Budget card']],
] as const)('%s highlights every step, then removes all tutorial UI without activating targets', (view, html, labels) => {
  const click = vi.fn()
  const wrapper = render(<main><div onClick={click} dangerouslySetInnerHTML={{ __html: html }}/><Fixture view={view}/></main>)
  const trigger = open()
  const panel = screen.getByRole('complementary', { name: guideTitles[view].en })
  for (const [i, label] of labels.entries()) {
    const target = label === 'form' ? wrapper.container.querySelector('form') : screen.queryByLabelText(label) ?? screen.getByText(label)
    expect(target).toHaveAttribute('data-tour-highlight')
    expect(within(panel).getByText(tours[view][i][1].en, { exact: false })).toBeVisible()
    expect(within(panel).getByText(`Step ${i + 1} of 3.`)).toBeVisible()
    fireEvent.click(within(panel).getByRole('button', { name: i === labels.length - 1 ? 'Finish' : 'Next' }))
  }
  expect(click).not.toHaveBeenCalled()
  expect(wrapper.container.querySelector('[data-tour-highlight], .orbis-tour-panel')).toBeNull()
  expect(trigger).toHaveFocus()
})

it('tracks a late target and removes the highlight when the guide unmounts', async () => {
  const wrapper = render(<main><div className="workspace-scene"/><Fixture view="workspace" language="bn"/></main>)
  open()
  const target = document.createElement('div')
  target.className = 'modules'
  target.scrollIntoView = vi.fn()
  await act(async () => { wrapper.container.querySelector('.workspace-scene')?.append(target) })
  expect(target).toHaveAttribute('data-tour-highlight')
  expect(target.scrollIntoView).not.toHaveBeenCalled()
  wrapper.unmount()
  expect(target).not.toHaveAttribute('data-tour-highlight')
})

it('keeps app Back, Escape, menus and Save separate from the guide controls', () => {
  const appBack = vi.fn(), save = vi.fn(), outside = vi.fn()
  render(<main>
    <Fixture view="khata"/>
    <button onClick={appBack} onKeyDown={outside}>Back</button>
    <button onClick={save}>Save</button>
    <details className="workspace-menu"><summary>Menu</summary></details>
  </main>)
  const trigger = open()
  const panel = screen.getByRole('complementary', { name: 'Khata guide' })
  const previous = within(panel).getByRole('button', { name: 'Previous step' })
  expect(previous).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(appBack).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(1)
  fireEvent.keyDown(screen.getByRole('button', { name: 'Back' }), { key: 'Escape' })
  expect(outside).toHaveBeenCalledTimes(1)
  expect(panel).toBeVisible()
  fireEvent.click(within(panel).getByRole('button', { name: 'Next' }))
  expect(previous).toBeEnabled()
  fireEvent.click(previous)
  expect(previous).toBeDisabled()
  expect(within(panel).getByRole('heading')).toHaveFocus()
  const native = () => {
    const event = new Event('orbis-native-back', { cancelable: true })
    fireEvent(window, event)
    return event.defaultPrevented
  }
  const menu = screen.getByText('Menu').closest('details')!
  menu.open = true
  expect(native()).toBe(false)
  expect(panel).toBeVisible()
  menu.open = false
  expect(native()).toBe(true)
  expect(panel).not.toBeInTheDocument()
  expect(trigger).toHaveFocus()
  expect(native()).toBe(false)
  open()
  fireEvent.keyDown(screen.getByRole('heading', { name: 'Khata guide' }), { key: 'Escape' })
  expect(screen.queryByRole('complementary')).toBeNull()
})

it('R7 skips the exact open guide, removes its overlay and restores focus without activating targets',()=>{
 const activate=vi.fn()
 const view=render(<main><div className="workspace-scene"><button className="modules" onClick={activate}>Existing module</button></div><Fixture view="workspace"/></main>)
 const trigger=open()
 expect(view.container.querySelector('[data-tour-highlight]')).toBeInTheDocument()
 const panel=screen.getByRole('complementary')
 fireEvent.click(within(panel).getByRole('button',{name:'Skip'}))
 expect(screen.queryByRole('complementary')).toBeNull()
 expect(view.container.querySelector('[data-tour-highlight]')).toBeNull()
 expect(trigger).toHaveFocus()
 expect(activate).not.toHaveBeenCalled()
})
