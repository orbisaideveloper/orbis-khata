import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HighlightTour } from './HighlightTour'

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(() => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it.each([
  ['khata', '<div class="kh-company-modules"><select aria-label="Example company"></select></div><button data-tour-bills>Bills</button><button data-tour-review>Review</button>', 'Example company', 'Bills'],
  ['lottery', '<div class="lottery-module"><header class="lottery-company-bar"><select aria-label="Select organization"></select></header><div aria-label="Accounting workspace sections">Sections</div></div>', 'Select organization', 'Accounting workspace sections'],
  ['daily', '<button class="daily-home-actions">Income</button><nav class="daily-tab-bar" aria-label="Ledger navigation"></nav>', 'Income', 'Ledger navigation'],
] as const)('highlights actual %s targets in order without activating them', async (view, html, first, second) => {
  const click = vi.fn()
  const wrapper = render(<main><div onClick={click} dangerouslySetInnerHTML={{ __html: html }}/><HighlightTour view={view} language="en" replay/></main>)
  const target = (label: string) => within(wrapper.container).queryByLabelText(label) ?? within(wrapper.container).getByText(label)
  expect(target(first)).toHaveAttribute('data-tour-highlight')
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(target(first)).not.toHaveAttribute('data-tour-highlight')
  expect(target(second)).toHaveAttribute('data-tour-highlight')
  expect(click).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
  expect(wrapper.container.querySelector('[data-tour-highlight]')).toBeNull()
  expect(screen.getByRole('button', { name: 'Replay highlight guide' })).toHaveFocus()
})

it('waits for a late target and removes the highlight when the guide unmounts', async () => {
  const wrapper = render(<main><div className="workspace-header"/><HighlightTour view="workspace" language="bn" replay/></main>)
  const host = wrapper.container.querySelector('.workspace-header')!
  const language = document.createElement('select')
  language.className = 'lang'
  await act(async () => { host.append(language) })
  expect(language).toHaveAttribute('data-tour-highlight')
  wrapper.unmount()
  expect(language).not.toHaveAttribute('data-tour-highlight')
})

it('uses the selected language and remembers dismissal per guide across a remount', () => {
  const first = render(<main><HighlightTour view="daily" language="hi" replay={false}/></main>)
  fireEvent.click(screen.getByRole('button', { name: 'अभी नहीं' }))
  first.unmount()
  render(<main><HighlightTour view="daily" language="en" replay={false}/></main>)
  expect(screen.queryByRole('button', { name: 'Not now' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Replay highlight guide' })).toBeVisible()
})
