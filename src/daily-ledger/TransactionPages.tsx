import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { Language } from '../i18n'
import { label, locale } from './copy'

const pageSize = 15

/** Page only the visible list. Balances and document exports are built from unpaged rows. */
export function TransactionPages<T>({ rows, language, unpaged, children }: Readonly<{
  rows: readonly T[]
  language: Language
  unpaged?: boolean
  children: (page: readonly T[]) => ReactNode
}>) {
  const [index, setIndex] = useState(0)
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (unpaged !== undefined || rows.length <= pageSize) return
    const before = () => flushSync(() => setPrinting(true))
    const after = () => flushSync(() => setPrinting(false))
    globalThis.addEventListener('beforeprint', before)
    globalThis.addEventListener('afterprint', after)
    return () => {
      globalThis.removeEventListener('beforeprint', before)
      globalThis.removeEventListener('afterprint', after)
    }
  }, [rows.length, unpaged])
  const count = Math.max(1, Math.ceil(rows.length / pageSize))
  const page = Math.min(index, count - 1)
  if (index !== page) setIndex(page)
  const start = page * pageSize
  const status = useRef<HTMLOutputElement>(null)
  const numbers = new Intl.NumberFormat(locale[language])
  function go(next: number) {
    setIndex(next)
    status.current?.focus()
  }
  return <>
    {children((unpaged || printing) ? rows : rows.slice(start, start + pageSize))}
    {count > 1 && <nav className="daily-transaction-pages daily-print-hide" aria-label={label(language, 'transactionPages')}>
      <output ref={status} tabIndex={-1} aria-live="polite">{label(language, 'transactionPage')} {numbers.format(page + 1)} / {numbers.format(count)}</output>
      {page > 0 && <button type="button" onClick={() => go(page - 1)}>{label(language, 'transactionPrevious')}</button>}
      <button type="button" disabled={page >= count - 1} onClick={() => go(page + 1)}>
        {label(language, page === 0 ? 'more' : 'transactionNext')}
      </button>
    </nav>}
  </>
}
