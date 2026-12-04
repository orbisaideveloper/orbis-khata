import paperStyles from './paper.css?inline'
import { printLedgerHtml } from '../native/ledger-print'

const paperElements = new Set([
  'article', 'header', 'h1', 'p', 'small', 'div', 'span', 'strong', 'address', 'table', 'colgroup', 'col',
  'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'dl', 'dt', 'dd', 'footer',
])

/** Recreate the rendered paper using text and the paper template's own formatting. */
export async function printBill(sheets: readonly HTMLElement[], name: string) {
  if (!sheets.length) throw new Error('PRINT_UNAVAILABLE')
  const paper = document.implementation.createHTMLDocument(name)
  const styles = paper.createElement('style')
  styles.textContent = paperStyles + '\nbody{margin:0}.bill-sheet{zoom:1!important;width:100%;max-width:190mm;box-shadow:none;break-after:page}.bill-sheet:last-child{break-after:auto}'
  paper.head.append(styles)

  function copy(source: Node): Node {
    if (source.nodeType === Node.TEXT_NODE) return paper.createTextNode(source.textContent ?? '')
    if (!(source instanceof HTMLElement) || !paperElements.has(source.localName)) return paper.createDocumentFragment()
    const target = paper.createElement(source.localName)
    target.className = source.className
    if (source instanceof HTMLTableCellElement) target.setAttribute('colspan', String(source.colSpan))
    if (source.localName === 'col') target.style.width = source.style.width
    if (source.localName === 'h1') target.style.fontSize = source.style.fontSize
    target.append(...Array.from(source.childNodes, copy))
    return target
  }

  paper.body.append(...sheets.map(copy))
  await printLedgerHtml(name, '<!doctype html>' + paper.documentElement.outerHTML)
}
