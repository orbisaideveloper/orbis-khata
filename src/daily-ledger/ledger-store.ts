import type { Command, Entry } from './journal'

export interface LedgerStore {
  readonly openingBalances?: boolean
  list(): Promise<readonly Entry[]>
  save(command: Command): Promise<Entry>
}
