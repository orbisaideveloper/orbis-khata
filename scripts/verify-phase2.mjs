import { PGlite } from '@electric-sql/pglite';
import { phase2SafetyCases } from './phase2-safety-cases.mjs';
import { completeMigrationFixture } from './sql-fixture.mjs';
const db = new PGlite();
try {
 await completeMigrationFixture(db);
 await phase2SafetyCases(db);
 console.log('PASS: complete migration SQL chain (Supabase scheduler extensions use explicit test doubles); shared quota/reset/role denial; eligible profile purge; active/recoverable preservation; dependency rollback and batch isolation');
} finally { await db.close(); }
