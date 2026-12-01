import { isOpeningDue, normalize, type Command, type OpeningDueKind } from './journal.ts'

export type PersonOpening = Readonly<{
  person: Extract<Command, { kind: 'person' }>
  due: Readonly<{ id: string; kind: OpeningDueKind; amountMinor: string }>
}>

export function personOpeningCommands({ person, due }: PersonOpening) {
  if (person.kind !== 'person' || !isOpeningDue(due.kind) || person.id === due.id) {
    throw new Error('DAILY_COMMAND_INVALID')
  }
  return [normalize(person), normalize({
    version: person.version, id: due.id, kind: due.kind, amountMinor: due.amountMinor,
    date: person.date, personId: person.id, note: '',
  })] as const
}
