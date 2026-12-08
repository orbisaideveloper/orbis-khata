import { useEffect } from 'react'

export function useSettingsChildBack(open: boolean, busy: boolean, back: () => void) {
  useEffect(() => {
    if (!open) return
    function onBack(event: Event) {
      if (event.defaultPrevented || document.querySelector('dialog[open], [aria-modal="true"]:not([hidden])')) return
      event.preventDefault()
      if (!busy) back()
    }
    window.addEventListener('orbis-native-back', onBack)
    return () => window.removeEventListener('orbis-native-back', onBack)
  }, [open, busy, back])
}
