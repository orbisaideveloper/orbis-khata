import {vitestReceipt} from './runner-evidence.mjs'
export function partitionRegressionTests(tests,size=5){
 if(!Number.isInteger(size)||size<1||size>10||!tests.length||new Set(tests).size!==tests.length)throw Error('OQE_INVALID_SHARD_PLAN')
 return Array.from({length:Math.ceil(tests.length/size)},(_,i)=>tests.slice(i*size,(i+1)*size))
}
export function verifyRegressionShards(shards,expected,root){
 if(!Array.isArray(shards)||!shards.length||!expected.length||new Set(expected).size!==expected.length)return false
 const all=shards.flatMap(shard=>shard.tests??[])
 return all.length===expected.length&&new Set(all).size===all.length&&expected.every(path=>all.includes(path))&&
  shards.every(shard=>shard.exitCode===0&&!shard.error&&vitestReceipt(shard.report,shard.tests,root))
}
