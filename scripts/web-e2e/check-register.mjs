import { existsSync, readFileSync } from 'node:fs'
import { suites } from './evidence.mjs'
import { checkAndroidRegister } from './android-register.mjs'

const read = name => JSON.parse(readFileSync(new URL('./' + name, import.meta.url), 'utf8'))
const { scenarios } = read('acceptance.json')
const { features } = read('features.json')
const android = read('../../tests/registry/android-acceptance.json')
const khata = read('khata-database-cases.json')
const database = [...read('database-cases.json'), ...khata]
for (const item of khata) {
  if (!item.title || !existsSync(item.spec) || !['khata-production.json','relay-policy.json','party-sharing-policy.json','lottery-row-storage.json'].includes(item.evidence)) {
    throw new Error('Invalid Khata database registration for ' + item.id)
  }
}
const ids = [...scenarios, ...database].map(row => row.id)
if (new Set(ids).size !== ids.length || new Set(features.map(row => row.id)).size !== features.length) {
  throw new Error('Duplicate IDs in acceptance maps')
}
for (const item of scenarios) {
  if (!Object.hasOwn(suites, item.suite) || !existsSync(item.spec) || item.evidence !== item.suite + '.json' ||
      !item.id.startsWith(item.suite + '-') || !item.title ||
      !item.profiles.length || new Set(item.profiles).size !== item.profiles.length) {
    throw new Error('Invalid browser mapping for ' + item.id)
  }
}
for (const feature of features) {
  if (!existsSync(feature.source) || !feature.positive.length || !feature.blocker ||
      [...feature.positive, ...feature.negative, ...feature.boundary].some(id => !ids.includes(id))) {
    throw new Error('Invalid feature mapping for ' + feature.id)
  }
}
const androidFindings = checkAndroidRegister(android, new Set(scenarios.map(row => row.id)), existsSync)
if (androidFindings.length) throw new Error(androidFindings.join('\n'))
console.log('Validated %d browser scenario IDs, %d database IDs, %d feature groups and %d Android acceptance IDs',
  scenarios.length, database.length, features.length, android.cases.length)
