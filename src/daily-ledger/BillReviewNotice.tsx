import type { Language } from '../i18n'
import type { BillReviewIssue } from './bill-review'
import { label } from './copy'

export function BillReviewNotice({ issues, language }: Readonly<{
  issues: readonly BillReviewIssue[]
  language: Language
}>) {
  if (!issues.length) return null
  const t = (key: Parameters<typeof label>[1]) => label(language, key)
  return <details className="daily-bill-review-notice">
    <summary>{t('billReviewHeading')} ({issues.length})</summary>
    <ul>{issues.map(issue => <li key={issue.id}>
      <strong>{issue.billType ? t(issue.billType) : t('billPay')}</strong> · <time dateTime={issue.date}>{issue.date}</time>
      <p>{t(issue.kind)}</p>
    </li>)}</ul>
    <p>{t('billReviewProtected')}</p>
  </details>
}
