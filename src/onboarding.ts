import { useCallback, useEffect, useState } from 'react'
import { isModuleTour, type HighlightView } from './highlight-steps'

// This preference is intentionally separate from all historical first-run and hints flags.
const preferenceKey = 'orbis-interactive-onboarding-v3:manual'

function readEnabled() {
  try { return localStorage.getItem(preferenceKey) === 'on' } catch { return false }
}

export function useOnboarding(owner: string | null, view: string) {
  const [enabled, setEnabled] = useState(readEnabled)
  const [request, setRequest] = useState<{ owner: string; view: HighlightView } | null>(null)
  const clear = useCallback(() => setRequest(null), [])

  if (request && request.owner !== owner) clear()

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.storageArea !== localStorage || (event.key !== preferenceKey && event.key !== null)) return
      const next = readEnabled()
      if (!next) clear()
      setEnabled(next)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [clear])

  function requestReplay(target: string) {
    if (enabled && owner && view === 'help' && (target === 'workspace' || isModuleTour(target))) {
      setRequest({ owner, view: target })
    } else {
      clear()
    }
  }

  function updateEnabled(next: boolean) {
    if (!next) clear()
    setEnabled(next)
    try { localStorage.setItem(preferenceKey, next ? 'on' : 'off') } catch { /* The runtime choice still works. */ }
  }

  const active = enabled && request?.owner === owner && request.view === view ? request.view : null
  return { enabled, updateEnabled, clear, requestReplay, active }
}
