import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { BusinessEntryForm } from '../../src/daily-ledger/BusinessEntryForm'
import { summarize, type Command } from '../../src/daily-ledger/journal'
import { openDailyLedger } from '../../src/daily-ledger/repository'
import type { SqlitePort } from '../../src/local-db/sqlite-repository'

afterEach(cleanup)
it('observes OP-01 after a committed receipt loses acknowledgement and the form remounts', async () => {
  const sql = new DatabaseSync(':memory:', { enableForeignKeyConstraints: true })
  const port: SqlitePort = {
    async run(text, params = []) { return { changes: Number(sql.prepare(text).run(...params).changes) } },
    async get(text, params = []) { return sql.prepare(text).get(...params) as never },
    async all(text, params = []) { return sql.prepare(text).all(...params) as never },
    async transaction(work) {
      sql.exec('BEGIN')
      try { const result = await work(); sql.exec('COMMIT'); return result }
      catch (error) { sql.exec('ROLLBACK'); throw error }
    },
  }
  const codec = {
    async seal(body: string, aad: string) { return new TextEncoder().encode(JSON.stringify([aad, body])) },
    async unseal(bytes: Uint8Array, aad: string) {
      const [scope, body]: [string, string] = JSON.parse(new TextDecoder().decode(bytes))
      if (scope !== aad) throw new Error('FIXTURE_SCOPE_MISMATCH')
      return body
    },
  }
  try {
    const ledger = await openDailyLedger(port, codec, '11111111-1111-7111-8111-111111111111', () => {})
    const base = { version: 1 as const, date: '2026-11-27', note: '' }
    const party = { ...base, id: crypto.randomUUID(), kind: 'businessParty' as const, name: 'Synthetic buyer' }
    const category = { ...base, id: crypto.randomUUID(), kind: 'businessCategory' as const,
      direction: 'receive' as const, name: 'Synthetic revenue' }
    await ledger.save(party); await ledger.save(category)
    const attempted: string[] = []
    async function write(command: Command) {
      await ledger.save(command)
      attempted.push(command.id)
      if (attempted.length <= 2) throw new Error('FIXTURE_COMMIT_ACK_LOST')
    }
    async function open() {
      return render(createElement(BusinessEntryForm, { draft: { direction: 'receive' }, entries: await ledger.list(),
        language: 'en', onDirection: () => {}, write, onDone: () => {} }))
    }
    function enter() {
      fireEvent.click(screen.getByRole('button', { name: 'Synthetic buyer' }))
      fireEvent.change(screen.getByLabelText('Amount (₹)'), { target: { value: '2.50' } })
      fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), { target: { value: category.id } })
      fireEvent.change(screen.getByLabelText('Bill / Reference No. (Optional)'), { target: { value: 'SYNTHETIC-OP-01' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save receipt' }))
    }
    async function cash() {
      const entries = await ledger.list()
      const commands = entries.filter(row => row.command.kind === 'businessCash')
      expect(sql.prepare('SELECT count(*) AS n FROM personal_ledger_outbox_v1').get()?.n).toBe(entries.length)
      const value = summarize(entries, commands[0].command.date).balance.cash
      expect(BigInt(commands.length) * 250n).toBe(value)
      return value.toString()
    }
    const view = await open(); enter()
    expect(await screen.findByRole('alert')).toHaveTextContent('Save not confirmed')
    const first = await cash(); expect(first).toBe('250')
    fireEvent.click(screen.getByRole('button', { name: 'Retry the same entry' }))
    await waitFor(() => expect(attempted).toHaveLength(2))
    expect(await screen.findByRole('alert')).toHaveTextContent('Save not confirmed')
    const mountedRetry = await cash(); expect(mountedRetry).toBe(first)
    const sameMountedId = attempted[1] === attempted[0]; expect(sameMountedId).toBe(true)
    view.unmount(); await open()
    const remount = await cash(); expect(remount).toBe(first)
    const recovery = screen.queryByRole('button', { name: 'Retry the same entry' })
    if (recovery) fireEvent.click(recovery)
    else enter()
    await waitFor(() => expect(attempted).toHaveLength(3))
    const after = await cash(), sameIdAfterRemount = attempted[2] === attempted[0]
    expect(after).toBe(sameIdAfterRemount ? '250' : '500')
    const destination = process.env.OMAIR_SYNTHETIC_RECOVERY_OBSERVATION
    if (destination) writeFileSync(destination, JSON.stringify({ fixture: 'react-remount-sqlite',
      first, mountedRetry, remount, after, sameMountedId, sameIdAfterRemount }) + '\n', { flag: 'wx' })
  } finally { sql.close() }
})
