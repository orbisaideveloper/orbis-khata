import { probeBulkMetadata } from './probe.mjs'

const { OPA_BUCKET: bucket, OPA_PROBE_TOKEN: token, OPA_WIF_REVIEWED: reviewed } = process.env
const { status, reason } = await probeBulkMetadata({ bucket, token, reviewed })
console.log(`OPA_BULK_METADATA_PROBE HTTP=${status} RESULT=${reason}`)
if (reason !== 'OBJECT_METADATA_OK') process.exitCode = 1
