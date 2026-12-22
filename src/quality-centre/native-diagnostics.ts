/** Restricted diagnostics: provider strings, paths, user identities and tokens never leave the adapter. */
export const nativePhases = ['package','hardware','existing-secret','source-open','restore-open','schema','history','reserve','save','edit','delete','rollback','security','reopen','backup','restore','receipt','cleanup'] as const
export type NativePhase=typeof nativePhases[number]
const codes=new Set([
 'QA_SEED_INVALID','QA_NATIVE_HISTORY_FULL','QA_NATIVE_PREVIOUS_RUN_CHANGED','QA_NATIVE_PREVIOUS_RESTORE_CHANGED',
 'QA_NATIVE_OWNER_COLLISION','QA_NATIVE_RESERVE_FAILED','QA_NATIVE_DUPLICATE_OR_MISSING','QA_NATIVE_EDIT_BALANCE',
 'QA_NATIVE_DELETE_BALANCE','QA_NATIVE_FOREIGN_READ','QA_NATIVE_FOREIGN_WRITE','QA_NATIVE_REOPEN_CHANGED',
 'QA_NATIVE_RESTORE_COLLISION','QA_NATIVE_FOREIGN_RESTORE','QA_NATIVE_PREVIEW_MISMATCH','QA_NATIVE_RESTORE_CHANGED',
 'QA_NATIVE_RESTORE_DUPLICATE','QA_NATIVE_RESTORED_REOPEN_CHANGED','QA_NATIVE_RECEIPT_NOT_SAVED','QA_NATIVE_RECEIPT_READBACK',
 'QA_EXPECTED_REJECTION_MISMATCH','QA_EXPECTED_REJECTION_MISSING','QA_NATIVE_ROLLBACK_CHANGED','QA_NATIVE_STRESS_CHANGED',
 'NATIVE_QA_EXISTING_SECRET_REQUIRED','NATIVE_QA_EXISTING_KEY_API_REQUIRED','NATIVE_QA_CONNECTION_CONFLICT',
 'NATIVE_QA_CONNECTION_CREATE_FAILED','NATIVE_QA_CONNECTION_OPEN_FAILED','NATIVE_QA_CIPHER_BOOTSTRAP_FAILED',
 'KEYSTORE_STATUS_UNAVAILABLE','KEYSTORE_QA_EXISTING_UNSEAL_FAILED','KEYSTORE_QA_PACKAGE_REQUIRED',
 'NATIVE_SQLCIPHER_DISABLED','NATIVE_KEYSTORE_SECRET_MISSING','NATIVE_PLUGIN_SECRET_MISSING','NATIVE_PLUGIN_SECRET_MISMATCH',
 'NATIVE_SECRET_KEY_LOST','NATIVE_UNPROTECTED_SECRET','NATIVE_SQLCIPHER_NOT_ENCRYPTED','NATIVE_DB_NOT_ENCRYPTED',
 'NATIVE_SQLCIPHER_VERSION_MISSING','NATIVE_DB_NAME_INVALID','NATIVE_SQL_RUN_FAILED','NATIVE_SQL_EXECUTE_FAILED',
 'NATIVE_NESTED_TRANSACTION_FORBIDDEN','NATIVE_SQL_INVALID','NATIVE_SQL_PARAMS_INVALID','NATIVE_SQL_PARAM_COUNT',
 'NATIVE_SQL_UNSUPPORTED_SYNTAX','NATIVE_SQL_VALUE_INVALID','NATIVE_BLOB_SIZE_INVALID','LOCAL_FOREIGN_KEYS_DISABLED',
 'LOCAL_SCHEMA_UNSUPPORTED','DAILY_SAVE_NOT_DURABLE','DAILY_RECORD_DAMAGED','OFFLINE_HARDWARE_STATUS_UNAVAILABLE',
 'OFFLINE_HARDWARE_SEAL_FAILED','OFFLINE_HARDWARE_UNSEAL_FAILED','ANDROID_RECORD_HARDWARE_REQUIRED',
])
export function nativeFailure(error:unknown,phase:NativePhase) {
  const value=error instanceof Error?error.message:''
  const reason=codes.has(value)?value:error instanceof Error && error.name==='AbortError'?'QA_CANCELLED':'NATIVE_PROVIDER_FAILURE'
  return {reason,phase,component:'isolated-native-ledger',rootCauseEvidence:codes.has(value)?'ALLOWLISTED_ERROR':'PHASE_ONLY',
    // No arbitrary stack, URL, SQL text, native filename or exception text is transmitted.
    sanitizedFrames:[{component:'isolated-native-ledger',phase,code:reason}]}
}
export function nativeTrace(now=()=>performance.now()) {
  let phase:NativePhase='package', at=now()
  const rows:{phase:NativePhase;durationMs:number}[]=[]
  const step=(next:NativePhase)=>{
    if(rows.length<128)rows.push({phase,durationMs:Math.max(0,Math.round(now()-at))})
    phase=next;at=now()
  }
  return {step,get phase(){return phase},snapshot:()=>[...rows,{phase,durationMs:Math.max(0,Math.round(now()-at))}]}
}
