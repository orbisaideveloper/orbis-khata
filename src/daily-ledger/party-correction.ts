import { normalize, validId, type Command, type Entry } from './journal.ts'

export type PartyCorrection = Readonly<{ reversal: Command; replacement: Command; categoryId?: string }>

export function supportsTransactionCorrection(command: Command) {
  return ['income', 'expense', 'transfer', 'opening', 'billPay',
    'borrow', 'lend', 'openingReceivable', 'openingPayable', 'loanRepay'].includes(command.kind)
}

export function partyCorrectionCommands(input: PartyCorrection) {
  const reversal = normalize(input.reversal)
  const replacement = normalize(input.replacement)
  if (reversal.kind !== 'reversal' ||
      !('correctionOf' in replacement) || !supportsTransactionCorrection(replacement) ||
      (input.categoryId !== undefined && ((!validId(input.categoryId)) || (replacement.kind !== 'income' && replacement.kind !== 'expense'))) ||
      replacement.correctionOf !== reversal.originalId || new Set([reversal.id, replacement.id, reversal.originalId]).size !== 3) {
    throw new Error('DAILY_CORRECTION_INVALID')
  }
  return [reversal, replacement] as const
}

/** Invoke only while holding the owner's journal lock inside one rollback-capable transaction. */
export async function applyPartyCorrection<T>(
  [reversal, replacement]: ReturnType<typeof partyCorrectionCommands>,
  find: (id: string) => Promise<Entry | undefined>,
  append: (command: Command) => Promise<T>,
) {
  const original = await find(reversal.originalId)
  if (!original || original.command.kind !== replacement.kind || reversal.date !== original.command.date) throw new Error('DAILY_CORRECTION_INVALID')
  const previousReversal = await find(reversal.id)
  const previousReplacement = await find(replacement.id)
  if (Boolean(previousReversal) !== Boolean(previousReplacement)) throw new Error('DAILY_CORRECTION_INVALID')
  await append(reversal)
  return append(replacement)
}
