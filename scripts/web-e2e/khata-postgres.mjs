import postgres from 'postgres'

export async function openKhataProductionFixture(value) {
  const url = new URL(value)
  if (url.protocol !== 'postgres:' || url.hostname !== '127.0.0.1' ||
      url.pathname !== '/khata_e2e_production_test' || url.search || url.hash) {
    throw new Error('A fresh loopback database named khata_e2e_production_test is required')
  }
  const sql = postgres(url.href, { max: 1, prepare: false, connection: { statement_timeout: 15000 } })
  try {
    const [{ count }] = await sql`select count(*)::int from information_schema.tables where table_schema = 'public'`
    if (count !== 0) throw new Error('Production fixture database must be empty')
    return {
      exec: statement => sql.unsafe(statement),
      async query(statement, params = []) {
        // Existing PGlite fixture passes serialized JSON. Avoid a second JSON encoding.
        const rows = await sql.unsafe(statement.replace(/(\$\d+)::jsonb/gu, '$1::text::jsonb'), params)
        return { rows }
      },
      close: () => sql.end(),
    }
  } catch (error) {
    await sql.end()
    throw error
  }
}
