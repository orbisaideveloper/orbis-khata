import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateEarlyQualityWorkflow} from './quality-static-preflight.mjs'
const workflow=readFileSync('.github/workflows/quality.yml','utf8')
test('all early offline quality workflow commands have exact local equivalents',()=>{
  assert.equal(validateEarlyQualityWorkflow(workflow).flatMap(step=>step.commands).length,3)
})
test('fails closed when an early command or new preflight is not mirrored',()=>{
  assert.throws(()=>validateEarlyQualityWorkflow(workflow.replace('python3 scripts/android-real-user-preflight.py','python3 scripts/another.py')),/WORKFLOW_DRIFT/)
  assert.throws(()=>validateEarlyQualityWorkflow(workflow.replace('      - name: Validate Sonar configuration (fail closed)','      - name: Another preflight\n        run: echo test\n      - name: Validate Sonar configuration (fail closed)')),/WORKFLOW_DRIFT/)
  assert.throws(()=>validateEarlyQualityWorkflow(workflow.replace('      - name: Lottery PDF reader safety tests','      - run: echo newly-added\n      - name: Lottery PDF reader safety tests')),/WORKFLOW_DRIFT/)
  assert.throws(()=>validateEarlyQualityWorkflow(workflow.replace('Validate Sonar configuration (fail closed)','Different boundary')),/BOUNDARY_MISSING/)
})
