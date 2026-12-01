import { useEffect, useState, type SubmitEvent } from 'react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import type { CategoryChange, CategoryRecord } from './category-master'
import type { CategoryStore } from './ledger-store'

type Props = Readonly<{ master: CategoryStore; language: Language; onUpdated(): void }>

/** Management is independent of financial postings. Retiring/renaming never rewrites history. */
export default function CategoryMasterPanel({ master, language, onUpdated }: Props) {
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const [records, setRecords] = useState<readonly CategoryRecord[]>()
  const [editing, setEditing] = useState<CategoryRecord | 'new'>()
  const [name, setName] = useState('')
  const [parentId, setParentId] = useState<string | null>(null)
  const [retiring, setRetiring] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let current = true
    void master.list().then(rows => { if (current) setRecords(rows) },
      () => { if (current) setError('DAILY_CATEGORY_READ_FAILED') })
    return () => { current = false }
  }, [master, revision])

  async function persist(change: CategoryChange) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await master.save(change)
      setEditing(undefined)
      setRetiring(undefined)
      onUpdated()
      setRevision(value => value + 1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'DAILY_CATEGORY_SAVE_FAILED')
      // Refresh after a conflicting revision, never silently overwrite an update.
      setRevision(value => value + 1)
    } finally { setBusy(false) }
  }
  function edit(row: CategoryRecord | 'new', parent: string | null = null) {
    setEditing(row)
    setParentId(row === 'new' ? parent : row.parentId)
    setName(row === 'new' ? '' : row.name)
    setError('')
    setRetiring(undefined)
  }
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const change: CategoryChange = { id: editing && editing !== 'new' ? editing.id : crypto.randomUUID(),
      parentId, name, expectedRevision: editing && editing !== 'new' ? editing.revision : 0,
      retire: false }
    void persist(change)
  }
  const activeRoots = records?.filter(row => !row.retired && row.parentId === null) ?? []
  return <section className="daily-panel daily-category-master" aria-label={t('বিভাগ পরিচালনা', 'श्रेणी प्रबंधन', 'Manage categories')}>
    <h2>{t('বিভাগ পরিচালনা', 'श्रेणी प्रबंधन', 'Manage categories')}</h2>
    <p>{t('নাম বদলালেও বিভাগের পরিচয় একই থাকে। পুরোনো হিসাব পরিবর্তন করা হয় না।',
      'नाम बदलने पर भी श्रेणी की पहचान वही रहती है। पुराने लेनदेन नहीं बदलते।',
      'Renaming keeps the same category ID. Past transactions are never rewritten.')}</p>
    {error && <p role="alert">{error}</p>}
    {records === undefined ? <output>{t('লোড হচ্ছে', 'लोड हो रहा है', 'Loading')}</output> : <>
      <button type="button" disabled={busy} onClick={() => edit('new')}>
        {t('নতুন মাস্টার বিভাগ', 'नई मास्टर श्रेणी', 'Add master category')}
      </button>
      <ul>{records.map(row => {
        const parent = row.parentId ? records.find(item => item.id === row.parentId)?.name : undefined
        return <li key={row.id}>
          <span>{parent && `${parent} › `}{row.name}{row.retired && ` (${t('নিষ্ক্রিয়', 'सेवानिवृत्त', 'Retired')})`}</span>
          {!row.retired && <>
            <button type="button" disabled={busy} onClick={() => edit(row)}>
              {t('নাম বদলান', 'नाम बदलें', 'Rename')}
            </button>
            {row.parentId === null && <button type="button" disabled={busy} onClick={() => edit('new', row.id)}>
              {t('উপবিভাগ যোগ', 'उपश्रेणी जोड़ें', 'Add subcategory')}
            </button>}
            <button type="button" disabled={busy} onClick={() => { setRetiring(row.id); setEditing(undefined) }}>
              {t('নিষ্ক্রিয় করুন', 'सेवानिवृत्त करें', 'Retire')}
            </button>
            {retiring === row.id && <fieldset>
              <legend>{t('বিভাগ নিষ্ক্রিয় নিশ্চিত করুন', 'श्रेणी सेवानिवृत्ति पुष्टि', 'Confirm category retirement')}</legend>
              <button type="button" disabled={busy} onClick={() => setRetiring(undefined)}>
                {t('ফিরে যান', 'वापस', 'Back')}
              </button>
              <button type="button" disabled={busy} onClick={() => { void persist({ id: row.id,
                name: row.name, parentId: row.parentId, expectedRevision: row.revision, retire: true }) }}>
                {t('নিশ্চিত করুন', 'पुष्टि करें', 'Confirm retire')}
              </button>
            </fieldset>}
          </>}
        </li>
      })}</ul>
      {editing && <form onSubmit={submit}>
        <h3>{editing === 'new' ? t('নতুন বিভাগ', 'नई श्रेणी', 'New category') : t('বিভাগের নাম বদলান', 'श्रेणी का नाम बदलें', 'Rename category')}</h3>
        {editing === 'new' && <label>{t('মূল বিভাগ', 'मूल श्रेणी', 'Parent category')}
          <select value={parentId ?? ''} onChange={event => setParentId(event.target.value || null)}>
            <option value="">{t('মূল বিভাগ নেই', 'कोई मूल श्रेणी नहीं', 'Top-level category')}</option>
            {activeRoots.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>}
        <label>{t('বিভাগের নাম', 'श्रेणी का नाम', 'Category name')}
          <input required maxLength={80} value={name} onChange={event => setName(event.target.value)}/>
        </label>
        <button type="submit" disabled={busy}>{t('সংরক্ষণ করুন', 'सहेजें', 'Save category')}</button>
        <button type="button" disabled={busy} onClick={() => setEditing(undefined)}>{t('বাতিল', 'रद्द करें', 'Cancel')}</button>
      </form>}
    </>}
  </section>
}
