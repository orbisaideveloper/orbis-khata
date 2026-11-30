import type { Command, Entry } from './journal'

export interface LedgerStore {
  readonly openingBalances?: boolean
  readonly linkedCashCorrections?: boolean
  list(): Promise<readonly Entry[]>
  save(command: Command): Promise<Entry>
}
