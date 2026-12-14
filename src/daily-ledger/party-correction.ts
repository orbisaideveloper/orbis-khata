import { normalize, validId, type Command, type Entry } from './journal.ts'

export type PartyCorrection = Readonly<{ reversal: Command; replacement: Command; categoryId?: string }>

function supportsTransactionCorrection(command: Command) {
  return ['income', 'expense', 'businessCash', 'transfer', 'opening', 'billPay', 'bill',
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
  if (original?.command.kind !== replacement.kind || reversal.date !== original.command.date) throw new Error('DAILY_CORRECTION_INVALID')
  if (replacement.kind === 'bill' && original.command.kind === 'bill') {
    const old = original.command
    if (replacement.date !== old.date || replacement.category !== old.category ||
        replacement.billType !== old.billType || replacement.note !== old.note ||
        (replacement.amountMinor === old.amountMinor && replacement.dueDate === old.dueDate)) {
      throw new Error('DAILY_CORRECTION_INVALID')
    }
  }
  const previousReversal = await find(reversal.id)
  const previousReplacement = await find(replacement.id)
  if (Boolean(previousReversal) !== Boolean(previousReplacement)) throw new Error('DAILY_CORRECTION_INVALID')
  await append(reversal)
  return append(replacement)
}
