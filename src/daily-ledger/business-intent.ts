import { normalize, type BusinessCash } from './journal'
import { partyCorrectionCommands, type PartyCorrection } from './party-correction'

export type BusinessIntent = Readonly<{ command: BusinessCash; correction?: PartyCorrection }>
export interface BusinessIntents {
  read(): Promise<BusinessIntent | undefined>
  stage(intent: BusinessIntent): Promise<boolean>
  clear(id: string): Promise<void>
}

export function validateBusinessIntent(input: BusinessIntent): BusinessIntent {
  const command = normalize(input.command)
  if (command.kind !== 'businessCash' || Boolean(command.correctionOf) !== Boolean(input.correction)) {
    throw new Error('DAILY_BUSINESS_INTENT_INVALID')
  }
  if (!input.correction) return { command }
  const [reversal, replacement] = partyCorrectionCommands(input.correction)
  if (reversal.originalId !== command.correctionOf || JSON.stringify(command) !== JSON.stringify(replacement)) {
    throw new Error('DAILY_BUSINESS_INTENT_INVALID')
  }
  return { command, correction: { reversal, replacement } }
}

export type BusinessIntentRecovery = BusinessIntents & { acknowledge(id: string): void }

/** Keep the durable row until the next entry surface in this running session.
 * A restart before the next entry still has the intent, even after a successful POST. */
export function recoverBusinessIntent(port: BusinessIntents): BusinessIntentRecovery {
  let acknowledged: string | undefined
  return {
    ...port,
    acknowledge: id => { acknowledged = id },
    async read() {
      const current = await port.read()
      if (!current || acknowledged !== current.command.id) return current
      await port.clear(acknowledged)
      return port.read()
    },
  }
}
