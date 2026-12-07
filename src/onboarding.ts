import { useCallback, useState } from 'react'
import { isModuleTour, type HighlightView } from './highlight-steps'

const preferenceKey = 'orbis-interactive-onboarding-v2:automatic'
const visitKey = (owner: string | null, view: HighlightView) =>
  `orbis-interactive-onboarding-v2:${owner ?? 'welcome'}:${view}`

function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function write(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* The in-memory choice still works. */ }
}

export function useOnboarding(owner: string | null, view: string) {
  const [automatic, setAutomatic] = useState(() => read(preferenceKey) !== 'off')
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set())
  const [request, setRequest] = useState<{ owner: string | null; view: HighlightView } | null>(null)
  const unseen = (target: HighlightView) => {
    const key = visitKey(owner, target)
    return !visited.has(key) && read(key) !== 'seen'
  }
  function remember(target: HighlightView) {
    const key = visitKey(owner, target)
    write(key, 'seen')
    setVisited(current => new Set(current).add(key))
  }
  function route(target: string, manual: boolean) {
    if (owner && view === 'workspace' && target !== view) remember('workspace')
    const firstEntry = owner ? isModuleTour(target) : view === 'welcome' && target === 'login'
    if (manual && owner && (target === 'workspace' || isModuleTour(target))) {
      setRequest({ owner, view: target })
    } else if (automatic && target !== view && firstEntry && (target === 'login' || isModuleTour(target)) && unseen(target)) {
      remember(target)
      setRequest({ owner, view: target })
    } else if (target !== view) {
      setRequest(null)
    }
  }
  function dismiss() {
    if (view === 'workspace') remember(view)
    setRequest(null)
  }
  function setEnabled(enabled: boolean) {
    if (!enabled) dismiss()
    setAutomatic(enabled)
    write(preferenceKey, enabled ? 'on' : 'off')
  }
  const requested = request?.owner === owner && request.view === view ? request.view : null
  const introduction = owner && view === 'workspace' && automatic && unseen(view) ? view : null
  const clear = useCallback(() => setRequest(null), [])
  return { automatic, setEnabled, clear, route, dismiss, active: requested ?? introduction }
}
