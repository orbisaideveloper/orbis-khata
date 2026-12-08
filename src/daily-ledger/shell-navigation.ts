import type { ReactNode } from 'react'
import type { ModuleTarget } from '../ModulePicker'

export type LedgerPage = 'home' | 'budget' | 'bills' | 'people' | 'reports' | 'history' | 'business' | 'savings' | 'categories' | 'balances'
export type LedgerSection = 'receivable' | 'payable' | 'duesHistory'
export type LedgerLocation = Readonly<{page: LedgerPage; section?: LedgerSection}>

export type LedgerShellLinks = Readonly<{
  onHome: () => void; onModule: (module: ModuleTarget) => void
  onBackup: () => void; onHelp: () => void
  settings: ReactNode
  modules: readonly {id:ModuleTarget; label:string}[]
}>
