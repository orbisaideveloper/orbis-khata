import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectQaFlags} from './product-parity.mjs'
test('rejects accounting business rule divergence while allowing reviewed QA-only boundaries',()=>{
 const flag='import.meta.env.VITE_KHATA_QA_CENTRE'
 assert.deepEqual(inspectQaFlags([{path:'src/accounting/new-rule.ts',contents:flag},{path:'src/quality-centre/runner.ts',contents:flag},{path:'src/WorkspaceMenu.tsx',contents:flag}]),['src/accounting/new-rule.ts'])
})
