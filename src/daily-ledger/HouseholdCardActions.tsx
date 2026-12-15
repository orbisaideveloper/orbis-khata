import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'

type CardPreference = Readonly<{ name?: string; hidden?: boolean }>
export type HouseholdCardPreferences = Readonly<Record<string, CardPreference>>
const storageKey = (owner: string) => 'orbis.daily.household-cards.v1:' + owner

export function householdCardPreferences(owner?: string): HouseholdCardPreferences {
  if (!owner) return {}
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(storageKey(owner)) ?? '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(Object.entries(raw).flatMap(([key, value]) => {
      if (!value || typeof value !== 'object' || !key || key.length > 140) return []
      const name = typeof value.name === 'string' ? value.name.trim().slice(0, 80) : undefined
      return [[key, { ...(name && {name}), ...(value.hidden === true && {hidden:true}) }]]
    }))
  } catch { return {} }
}

export function saveHouseholdCardPreference(owner: string, key: string, patch: CardPreference) {
  const current = householdCardPreferences(owner)
  const next = { ...current, [key]: { ...current[key], ...patch } }
  localStorage.setItem(storageKey(owner), JSON.stringify(next))
  return next
}

export function useHouseholdCardGesture(open: () => void, manage?: (card: HTMLButtonElement) => void) {
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const origin = useRef<Readonly<{x:number;y:number;id:number}> | undefined>(undefined)
  const handled = useRef(false)
  function cancel() {
    clearTimeout(pending.current)
    pending.current = undefined
    origin.current = undefined
  }
  useEffect(() => () => clearTimeout(pending.current), [])
  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!manage || !event.isPrimary || event.button !== 0) return
    cancel()
    handled.current = false
    const node = event.currentTarget
    origin.current = {x:event.clientX,y:event.clientY,id:event.pointerId}
    pending.current = setTimeout(() => {
      handled.current = true
      manage(node)
      cancel()
    }, 520)
  }
  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const start = origin.current
    if (start && start.id === event.pointerId &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) cancel()
  }
  function onContextMenu(event: MouseEvent<HTMLButtonElement>) {
    if (!manage) return
    event.preventDefault()
    cancel()
    if (!handled.current || event.button === 2) { handled.current = true; manage(event.currentTarget) }
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!manage || !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return
    event.preventDefault()
    cancel()
    manage(event.currentTarget)
  }
  function onClick(event: MouseEvent<HTMLButtonElement>) {
    if (handled.current && event.detail !== 0) { handled.current = false; return }
    open()
  }
  return {onClick,onKeyDown,onContextMenu,onPointerDown,onPointerMove,
    onPointerUp:cancel,onPointerCancel:cancel,onPointerLeave:cancel}
}

type Step = 'menu' | 'edit' | 'confirm'
export function HouseholdCardActions({ name, language, hasRecords, close, update, allowRemove = true, removeRecords = false, reviewRemoval }: Readonly<{
  name: string; language: Language; hasRecords: boolean; close: () => void; update: (patch: CardPreference) => void | Promise<void>;
  allowRemove?: boolean; removeRecords?: boolean; reviewRemoval?: () => Promise<number>
}>) {
  const [step, setStep] = useState<Step>('menu')
  const [candidate, setCandidate] = useState(name)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reviewedCount,setReviewedCount] = useState<number>()
  const [stale,setStale] = useState(false)
  const lock = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal?.() }, [])
  const t = (bn:string, hi:string, en:string) => inLanguage(language,bn,hi,en)
  async function save(patch: CardPreference) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setFailed(false)
    try { await update(patch) }
    catch (error) {
      setStale(error instanceof Error && /DAILY_CATEGORY_REMOVAL_STALE/u.test(error.message))
      setFailed(true)
    }
    finally { lock.current = false; setBusy(false) }
  }
  async function beginRemoval() {
    if (lock.current) return
    if (reviewRemoval) {
      lock.current = true
      setBusy(true)
      setFailed(false)
      try { setReviewedCount(await reviewRemoval()) }
      catch { setFailed(true); return }
      finally { lock.current=false; setBusy(false) }
    }
    setStep('confirm')
  }
  const confirm = removeRecords ? t('হিসাবসহ মুছে ফেলুন','हिसाब सहित मिटाएँ','Delete with its records')
    : t('কার্ড সরানো নিশ্চিত করুন','कार्ड हटाने की पुष्टि करें','Confirm removing this card')
  return <dialog ref={dialog} className="daily-detail-dialog r3-household-card-actions" aria-label={name}
    open={typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal ? true : undefined}
    onCancel={event=>{event.preventDefault();if (!lock.current) close()}} onClose={close}>
    <div className="daily-section-heading">
      <h2>{name}</h2>
      <button type="button" disabled={busy} onClick={close}>{t('বাতিল','रद्द करें','Cancel')}</button>
    </div>
    {step === 'menu' && <div className="daily-actions">
      <button type="button" onClick={()=>setStep('edit')}>{t('নাম সম্পাদনা','नाम बदलें','Edit name')}</button>
      {allowRemove && <button type="button" disabled={busy} onClick={()=>{void beginRemoval()}}>{removeRecords ? t('মুছুন','मिटाएँ','Delete') : t('কার্ড সরান','कार्ड हटाएँ','Remove card')}</button>}
    </div>}
    {step === 'edit' && <form onSubmit={event=>{event.preventDefault();if (candidate.trim()) void save({name:candidate.trim()})}}>
      <label>{t('নাম','नाम','Name')}<input value={candidate} required maxLength={80} onChange={event=>setCandidate(event.target.value)}/></label>
      <button type="submit" disabled={busy}>{t('সংরক্ষণ করুন','सहेजें','Save')}</button>
    </form>}
    {step === 'confirm' && <>
      <p><strong>{confirm}</strong></p>
      {reviewedCount !== undefined && <p>{t('প্রভাবিত রেকর্ড','प्रभावित रिकॉर्ड','Affected records')}: {new Intl.NumberFormat(language).format(reviewedCount)}</p>}
      {(hasRecords || Boolean(reviewedCount)) && <p role="alert">{removeRecords
        ? t('এই ক্যাটাগরির লেনদেন, বিল, পেমেন্ট ও বরাদ্দ বাদ যাবে। নগদ, খরচ ও বকেয়া নতুন করে মিলবে।',
          'इस श्रेणी के लेन-देन, बिल, भुगतान और बजट हटेंगे। नकद, खर्च और बकाया फिर गिने जाएंगे।',
          'This category’s entries, bills, payments and allocation will be removed. Cash, expenses and dues will be recalculated.')
        : t('এই ক্যাটাগরিতে হিসাব আছে। কার্ড সরালেও পুরোনো লেনদেন, বকেয়া ও বাজেটের হিসাব মুছবে না।',
          'इस श्रेणी में हिसाब है। कार्ड हटाने पर भी पुराने लेन-देन, बकाया और बजट नहीं मिटेंगे।',
          'This category has records. Removing the card does not delete transactions, bills due or existing budget totals.')}</p>}
      <button type="button" disabled={busy || stale} onClick={()=>{void save({hidden:true})}}>{confirm}</button>
    </>}
    {failed && <p role="alert">{stale
      ? t('হিসাব বদলে গেছে। বাতিল করে আবার খুলে নতুন হিসাব যাচাই করুন।',
        'हिसाब बदल गया है। रद्द करें और नया हिसाब फिर से देखें।','The ledger changed. Cancel and reopen to review the updated records.')
      : t('পরিবর্তন সংরক্ষণ হয়নি','बदलाव सहेजा नहीं गया','The change was not saved')}</p>}
  </dialog>
}
