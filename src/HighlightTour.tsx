import { useCallback, useEffect, useRef, useState } from 'react'
import type { Language } from './i18n'
import { inLanguage } from './localize'
import { tours, type Copy, type HighlightView } from './highlight-steps'
import './highlight-tour.css'

const key = (view: HighlightView) => 'orbis-highlight-tour-v1:' + view
function seen(view: HighlightView) {
  try { return localStorage.getItem(key(view)) === 'seen' } catch { return false }
}

function highlight(root: HTMLElement, panel: HTMLElement, selector: string) {
  let active: HTMLElement | undefined
  const place = () => {
    if (active) panel.dataset.placement = active.getBoundingClientRect().top < window.innerHeight / 2 ? 'bottom' : 'top'
  }
  const find = () => {
    const next = selector.split(', ').flatMap(option => [...root.querySelectorAll<HTMLElement>(option)])
      .find(node => !node.closest('[hidden], [inert], [aria-hidden="true"]') && node.getClientRects().length > 0)
    if (next === active) return
    active?.removeAttribute('data-tour-highlight')
    active = next
    active?.setAttribute('data-tour-highlight', '')
    active?.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' })
    place()
  }
  find()
  const observer = new MutationObserver(find)
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'inert', 'aria-hidden'] })
  window.addEventListener('resize', place)
  return () => { observer.disconnect(); window.removeEventListener('resize', place); active?.removeAttribute('data-tour-highlight') }
}

export function HighlightTour({ view, language, replay }: Readonly<{ view: HighlightView; language: Language; replay: boolean }>) {
  const [step, setStep] = useState<number | null>(replay ? 0 : null)
  const [dismissed, setDismissed] = useState(() => seen(view))
  const panel = useRef<HTMLElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const focusAfterDismiss = useRef(false)
  const selector = step === null ? null : tours[view][step][0]
  const t = (copy: Copy) => inLanguage(language, ...copy)
  const title = t(['দেখে নিন কীভাবে কাজ করবেন', 'देखें कैसे काम करें', 'See how it works'])

  useEffect(() => {
    const root = panel.current?.closest('main')
    if (root && panel.current && selector) return highlight(root, panel.current, selector)
  }, [selector])
  useEffect(() => {
    if (step !== null) heading.current?.focus({ preventScroll: true })
    else if (focusAfterDismiss.current) action.current?.focus({ preventScroll: true })
  }, [step])

  const close = useCallback(() => {
    try { localStorage.setItem(key(view), 'seen') } catch { /* UI still closes. */ }
    focusAfterDismiss.current = true
    setDismissed(true)
    setStep(null)
  }, [view])

  const open = step !== null
  useEffect(() => {
    if (!open) return
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !(event.target instanceof Node) || !panel.current?.contains(event.target)) return
      event.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [close, open])

  if (step === null) return <div className="orbis-tour-offer">
    <button type="button" ref={action} onClick={() => setStep(0)}>{dismissed ? t(['গাইড আবার দেখুন', 'गाइड फिर देखें', 'Replay highlight guide']) : title}</button>
    {!dismissed && <button type="button" onClick={close}>{t(['এখন নয়', 'अभी नहीं', 'Not now'])}</button>}
  </div>

  const final = step === tours[view].length - 1
  return <section ref={panel} className="orbis-tour-panel" aria-label={title}>
    <h2 ref={heading} tabIndex={-1}>{title} · {step + 1}/{tours[view].length}</h2>
    <p aria-live="polite">{t(tours[view][step][1])}</p>
    <div className="orbis-tour-actions">
      <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>{t(['আগের ধাপ', 'पिछला', 'Back'])}</button>
      <button type="button" onClick={close}>{t(['এড়িয়ে যান', 'छोड़ें', 'Skip'])}</button>
      <button type="button" onClick={() => final ? close() : setStep(step + 1)}>{final ? t(['শেষ করুন', 'समाप्त', 'Finish']) : t(['পরের ধাপ', 'अगला', 'Next'])}</button>
    </div>
  </section>
}
