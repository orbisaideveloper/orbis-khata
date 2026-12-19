import { expect, type Locator, type Page, type Route } from '@playwright/test'
/** Unrelated browser scenarios have no shared accounts. Validate, then return an empty inbox. */
export async function emptyStatementRelay(route: Pick<Route,'request'|'fulfill'>, bearers: readonly string[] = ['Bearer test.access']): Promise<boolean> {
  const request=route.request()
  if(new URL(request.url()).pathname!=='/khata/customer-relay') return false
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'content-type,authorization','cache-control':'no-store'}
  if(request.method()==='OPTIONS') {await route.fulfill({status:204,headers});return true}
  const body=request.postDataJSON()
  if(request.method()!=='POST' || !bearers.includes(request.headers().authorization??'') || body.version!=='orbis.khata.data.v1' || body.operation!=='customer-relay' || JSON.stringify(body.input)!==JSON.stringify({action:'list'})) throw new Error('UNEXPECTED_STATEMENT_RELAY_REQUEST')
  await route.fulfill({status:200,headers,json:{data:[]}})
  return true
}

/** Verify cell geometry, not just the document (the statement has its own scroll container). */
export async function expectCompactStatementFits(page: Page, table: Locator) {
  const original = page.viewportSize()
  if (!original) throw new Error('Expected a known viewport')
  try {
    for (const width of [320, 393]) {
      await page.setViewportSize({ width, height: original.height })
      await expect(table.getByRole('columnheader')).toHaveCount(5)
      await expect.poll(() => table.evaluate(grid => {
        const scroller = grid.parentElement
        if (!scroller) throw new Error('Statement scroll container is missing')
        const bounds = scroller.getBoundingClientRect()
        const unclipped = scroller.scrollWidth <= scroller.clientWidth + 1
        const textFits = [...grid.querySelectorAll('thead th,tbody td,tbody button')].every(node => {
          const range = document.createRange()
          range.selectNodeContents(node)
          const fragments = [...range.getClientRects()]
          const boundsCell = (node.closest('td,th') ?? node).getBoundingClientRect()
          return fragments.length > 0 && fragments.every(box => box.left >= boundsCell.left - 1 && box.right <= boundsCell.right + 1
            && Math.abs(box.top - fragments[0].top) <= 1)
        })
        return unclipped && bounds.left >= 0 && bounds.right <= innerWidth && textFits
      }), { message: 'All five statement columns and their digits must fit at '+width+'px' }).toBe(true)
    }
  } finally {
    await page.setViewportSize(original)
  }
}
