import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateAudit} from './audit-advisory-policy.mjs';
const clean=()=>({metadata:{vulnerabilities:{total:0}},vulnerabilities:{}});
const advisory=()=>({metadata:{vulnerabilities:{moderate:1,total:1}},vulnerabilities:{
  glob:{isDirect:false,via:[{url:'https://github.com/advisories/GHSA-qxr8-q827-836c'}]}
}});
test('known current advisory blocks instead of renewing an exception',()=>assert.equal(evaluateAudit(advisory()).ok,false));
test('historically excepted picomatch advisory blocks if it reappears',()=>{
  const x=advisory(); x.vulnerabilities.picomatch=x.vulnerabilities.glob;delete x.vulnerabilities.glob;
  assert.equal(evaluateAudit(x).ok,false);
});
test('unknown additional package vulnerability blocks',()=>{
  const x=advisory();x.vulnerabilities.other={isDirect:false,via:['glob']};
  assert.equal(evaluateAudit(x).ok,false);
});
test('zero issues passes cleanly',()=>{
  const verdict=evaluateAudit(clean());assert.equal(verdict.ok,true);assert.equal(verdict.exception,false);
});
test('inconsistent audit total blocks',()=>{
  const x=clean();x.metadata.vulnerabilities.total=1;assert.equal(evaluateAudit(x).ok,false);
});
test('audit errors block',()=>assert.equal(evaluateAudit({error:'no network'}).ok,false));
