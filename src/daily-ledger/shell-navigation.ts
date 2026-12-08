import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { ModuleTarget } from '../ModulePicker'

export const ledgerPages = ['home','budget','bills','people','reports','history','business','savings','categories','balances'] as const
export type LedgerPage = typeof ledgerPages[number]
export type LedgerSection = 'receivable' | 'payable' | 'duesHistory'
export type LedgerLocation = Readonly<{page: LedgerPage; section?: LedgerSection}>

export type LedgerShellLinks = Readonly<{
  onHome: () => void; onModule: (module: ModuleTarget) => void
  onBackup: () => void; onHelp: () => void
  settings: ReactNode
  modules: readonly {id:ModuleTarget; label:string}[]
}>

function currentLocation(): LedgerLocation {
  const state = window.history.state as {khataView?:unknown; dailyLocation?:LedgerLocation}|null
  const route = state?.khataView==='daily' ? state.dailyLocation : undefined
  return route && ledgerPages.includes(route.page) ? route : {page:'home'}
}

export function useLedgerNavigation(inApp: boolean) {
  const [location, setLocation] = useState<LedgerLocation>(() => inApp ? currentLocation() : {page:'home'})
  useEffect(() => {
    if (!inApp) return
    const pop = () => setLocation(currentLocation())
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [inApp])
  function open(page:LedgerPage, section?:LedgerSection) {
    if (page===location.page && section===location.section) return
    const next = {page, section}
    if (inApp) window.history.pushState({khataView:'daily',dailyLocation:next}, '')
    setLocation(next)
  }
  return {location, open}
}
