import { useSyncExternalStore } from 'react'

type FontPreference = 'lottery-classic' | 'khata-classic' | 'orbis-modern'
const storageKey = 'orbis.khata.font.v1'
const changeEvent = 'khata-font'
let current: FontPreference | undefined

function readFont(): FontPreference | undefined {
  if (current) return current
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'lottery-classic' || saved === 'khata-classic' || saved === 'orbis-modern') return saved
  } catch {
    // Storage can be unavailable in a restricted browsing context.
  }
  return undefined
}

function subscribe(update: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) {
      current = undefined
      update()
    }
  }
  window.addEventListener(changeEvent, update)
  window.addEventListener('storage', sync)
  return () => {
    window.removeEventListener(changeEvent, update)
    window.removeEventListener('storage', sync)
  }
}

export function chooseFont(font: FontPreference) {
  current = font
  try { localStorage.setItem(storageKey, font) } catch { /* Session preference still applies. */ }
  window.dispatchEvent(new Event(changeEvent))
}

export function useFontPreference() {
  return useSyncExternalStore(subscribe, readFont, () => undefined)
}
