import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
// Scheduler registration is deliberately omitted: PGlite has no pg_cron.
// Every financial/schema statement runs unchanged; scheduling is not certified here.
export async function setup(db=new PGlite()){
 await db.exec(`create role service_role;create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;`);
 for(const file of (await readdir('supabase/migrations')).sort().filter(f=>f<'20261031075245')){try{await db.exec((await readFile('supabase/migrations/'+file,'utf8')).replace('create extension if not exists pg_cron with schema pg_catalog;','').replace("select cron.schedule('khata-retired-company-purge','17 3 * * *','select orbis_khata.purge_retired_companies()');",''));}catch(e){console.log(file,e.message);throw e;}}
 return db;
}

// Same ordered schema replay used by phase-two regression and OFRA evidence.
// Only called with a fresh disposable PGlite fixture, never a remote connection.
export async function completeMigrationFixture(db) {
 const { setupLotterySchedulerFixture, lotterySchedulerFixtureSql } = await import('./lottery-scheduler-fixture.mjs');
 const files = (await readdir('supabase/migrations')).filter(file => file.endsWith('.sql')).sort();
 await setup(db);
 for (const file of files.filter(file => file >= '20261031075245')) {
  let sql = await readFile('supabase/migrations/' + file, 'utf8');
  if (file === '20261121145730_lottery_scheduler.sql') {
   await setupLotterySchedulerFixture(db);
   sql = lotterySchedulerFixtureSql(sql);
  }
  await db.exec(sql);
 }
 return files;
}
