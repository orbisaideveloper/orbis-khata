import test from 'node:test'
import assert from 'node:assert/strict'
import {currentWorkspaceRead} from '../../e2e-central/workspace-read-evidence.mjs'
const read=(organizationId,startedAt,details={})=>({organizationId,startedAt,...details})
test('late pre-reload response cannot be evidence for the new document',()=>{
 const old=read('book',1000,{error:'NAVIGATED_AWAY'}), next=read('book',2001,{httpStatus:200})
 assert.equal(currentWorkspaceRead([next,old],'book',2000),next)
 assert.equal(currentWorkspaceRead([old],'book',2000),null)
})
test('matching name is not matching organization, missing timestamps never pass',()=>{
 const fresh=read('book',2001)
 assert.equal(currentWorkspaceRead([read('other',2010),read('book',-1),fresh],'book',2000),fresh)
 assert.equal(currentWorkspaceRead([read('other',2010),read('book',undefined)],'book',2000),null)
})
test('selects current failed response for assertion rather than masking with prior success',()=>{
 const failure=read('book',2010,{httpStatus:503})
 assert.equal(currentWorkspaceRead([failure,read('book',2001,{httpStatus:200})],'book',2000),failure)
 assert.throws(()=>currentWorkspaceRead([], 'book', NaN),/ORIGIN_INVALID/)
})

test('a newer pending attempt does not allow the previous success to qualify',()=>{
 const success=read('book',2001,{order:1,httpStatus:200})
 assert.equal(currentWorkspaceRead([success,read('book',NaN,{order:2,pending:true})],'book',2000),null)
 assert.equal(currentWorkspaceRead([success,read('book',2010,{order:2,pending:true})],'book',2000),null)
 assert.equal(currentWorkspaceRead([success,read('book',1900,{order:0,pending:true})],'book',2000),success)
})
