// Run exactly the offline, credential-free early quality-workflow commands.
// Any new/changed pre-Sonar run step must be explicitly reviewed and mirrored;
// never dispatch workflow jobs or execute arbitrary workflow text.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const plan = [
  { name:'Lottery PDF reader safety tests', shell:['python3 -m unittest discover -s scripts/lottery-results -p \'test_*.py\''], commands:[['python3',['-m','unittest','discover','-s','scripts/lottery-results','-p','test_*.py']]] },
  { name:'Android Real User Runner preflight (no secrets or device writes)', shell:['bash -n scripts/android-real-user-run.sh','python3 scripts/android-real-user-preflight.py'], commands:[['bash',['-n','scripts/android-real-user-run.sh']],['python3',['scripts/android-real-user-preflight.py']]] },
]

export function validateEarlyQualityWorkflow(text) {
  const before=text.split('      - name: Validate Sonar configuration (fail closed)')[0]
  if(before===text) throw Error('QUALITY_STATIC_PREFLIGHT_BOUNDARY_MISSING')
  // The only preceding uses-steps prepare checkout and Node; any additional
  // unnamed run/action or named step needs explicit local parity review.
  const heads=[...before.matchAll(/^      - (.+)$/gm)].map(match=>match[1])
  const expectedHeads=[
    'uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6, exact R3 hosted revision',
    'uses: actions/setup-node@v6',
    ...plan.map(({name})=>'name: '+name),
  ]
  if(JSON.stringify(heads)!==JSON.stringify(expectedHeads))throw Error('QUALITY_STATIC_PREFLIGHT_WORKFLOW_DRIFT: step list')
  const steps=before.split(/^      - name: /m).slice(1).map(block=>{
    const [name,...rest]=block.split('\n')
    const run=rest.findIndex(line=>/^        run: /.test(line))
    if(run<0) throw Error('QUALITY_STATIC_PREFLIGHT_RUN_MISSING: '+name)
    const first=rest[run].slice('        run: '.length)
    const commands=first==='|' ? rest.slice(run+1).filter(line=>line.trim()).map(line=>line.trim()) : [first]
    return {name,commands}
  })
  const expected=plan.map(({name,shell})=>({name,commands:shell}))
  if(JSON.stringify(steps)!==JSON.stringify(expected)) throw Error('QUALITY_STATIC_PREFLIGHT_WORKFLOW_DRIFT: '+JSON.stringify(steps))
  return steps
}
function main() {
  validateEarlyQualityWorkflow(readFileSync('.github/workflows/quality.yml','utf8'))
  for(const {name,commands} of plan) for(const [command,args] of commands) {
    const env=Object.fromEntries(['PATH','HOME','TMPDIR','LANG','TZ'].filter(key=>process.env[key]).map(key=>[key,process.env[key]]))
    const result=spawnSync(command,args,{env:{...env,PYTHONDONTWRITEBYTECODE:'1'},stdio:'inherit',timeout:120000})
    if(result.status!==0||result.error) throw Error('QUALITY_STATIC_PREFLIGHT_FAILED: '+name)
  }
  console.log('QUALITY_STATIC_PREFLIGHT_PASS: all early offline workflow commands executed')
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main()}catch(error){console.error(error.message);process.exitCode=1}
}
