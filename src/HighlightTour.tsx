import { useEffect, useId, useRef, useState } from 'react'
import type { Language } from './i18n'
import { guideTitles, tourCopy, tours, type HighlightView } from './highlight-steps'
import './highlight-tour.css'

function highlight(root: HTMLElement, selector: string) {
  let active: HTMLElement | undefined
  const find = () => {
    const next = selector.split(', ').flatMap(option => [...root.querySelectorAll<HTMLElement>(option)])
      .find(node => !node.closest('[hidden], [inert], [aria-hidden="true"]') && node.getClientRects().length > 0)
    if (next === active) return
    active?.removeAttribute('data-tour-highlight')
    active = next
    active?.setAttribute('data-tour-highlight', '')
  }
  find()
  const observer = new MutationObserver(find)
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'inert', 'aria-hidden', 'class', 'open'] })
  return () => { observer.disconnect(); active?.removeAttribute('data-tour-highlight') }
}

function hasOpenControl() {
  return document.querySelector('dialog[open], [aria-modal="true"]:not([hidden]), .workspace-menu[open], .module-picker[open]')
}

export function HighlightTour({ view, language, onDismiss }: Readonly<{ view: HighlightView; language: Language; onDismiss: () => void }>) {
  const [step, setStep] = useState(0)
  const panel = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const id = useId()
  const steps = tours[view]
  const [selector, message] = steps[step]
  const title = guideTitles[view][language]
  const copy = tourCopy[language]

  useEffect(() => {
    const root = panel.current?.closest('main')
    if (root) return highlight(root, selector)
  }, [selector])
  useEffect(() => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    heading.current?.focus({ preventScroll: true })
  }, [])

  function close() {
    const active = document.activeElement
    if (active && panel.current?.contains(active)) {
      const root = panel.current.closest('main')
      const previous = returnFocus.current
      const fallback = root?.querySelector<HTMLElement>('.scene.active h1, .lottery-module h1')
      if (previous?.isConnected && !panel.current.contains(previous) && previous !== document.body) {
        previous.focus({ preventScroll: true })
      } else if (fallback) {
        fallback.setAttribute('tabindex', '-1')
        fallback.focus({ preventScroll: true })
      }
    }
    onDismiss()
  }

  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !(event.target instanceof Node) || !panel.current?.contains(event.target)) return
      event.stopPropagation()
      close()
    }
    function onNativeBack(event: Event) {
      if (event.defaultPrevented || hasOpenControl() || !panel.current?.contains(document.activeElement)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('orbis-native-back', onNativeBack, true)
    return () => {
      window.removeEventListener('keydown', onEscape, true)
      window.removeEventListener('orbis-native-back', onNativeBack, true)
    }
  })
  function move(next: number) {
    setStep(next)
    heading.current?.focus({ preventScroll: true })
  }
  const final = step === steps.length - 1
  return <aside ref={panel} className="orbis-tour-panel" aria-labelledby={id}>
    <div className="orbis-tour-header">
      <h2 id={id} ref={heading} tabIndex={-1}>{title}</h2>
      <span className="orbis-tour-count" aria-hidden="true">{step + 1}/{steps.length}</span>
    </div>
    <p aria-live="polite" aria-atomic="true"><span className="orbis-tour-sr">{copy.step(step + 1, steps.length)}. </span>{message[language]}</p>
    <div className="orbis-tour-actions">
      <button type="button" disabled={step === 0} onClick={() => move(step - 1)}>{copy.back}</button>
      <button type="button" onClick={close}>{copy.skip}</button>
      <button type="button" className="orbis-tour-next" onClick={() => final ? close() : move(step + 1)}>{final ? copy.finish : copy.next}</button>
    </div>
  </aside>
}
