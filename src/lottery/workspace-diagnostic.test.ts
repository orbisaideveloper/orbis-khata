import { afterEach, expect, it, vi } from 'vitest'
import { readWorkspaceDiagnostic, workspaceDiagnostic, workspaceDiagnosticFrom } from './workspace-diagnostic'

const time=new Date('2026-12-01T09:00:00Z')
const id='a1000010-0000-4000-8000-a00000000001'
const released='c00b3cf5114d9d569f1e763f3494ac3c60105abf'
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()})

it('records bounded response metadata without exposing headers or a body',()=>{
  vi.setSystemTime(time)
  vi.stubEnv('VITE_KHATA_WEB_RELEASE',released)
  const response=new Response('personal workspace rows',{status:403,headers:{
    'content-length':'614','content-encoding':'br','x-request-id':id,'authorization':'fixture private header',
  }})
  const actual=workspaceDiagnostic(time.valueOf()-20,'http',response,89)
  expect(actual).toEqual({startedAt:'2026-12-01T08:59:59.980Z',stage:'http',elapsedMs:20,build:released,
    status:403,decodedChars:89,contentLength:614,contentEncoding:'br',requestId:id})
  expect(JSON.stringify(actual)).not.toMatch(/personal|private|authorization/u)
  expect(workspaceDiagnosticFrom(Object.assign(Error('forbidden'),{workspaceDiagnostic:actual}))).toEqual(actual)
})

it('redacts invalid release, oversized lengths, untrusted encodings and identifiers',()=>{
  vi.setSystemTime(time)
  vi.stubEnv('VITE_KHATA_WEB_RELEASE','private-env-value')
  const response=new Response(null,{headers:{'content-length':'1234567890123456','content-encoding':'custom-encoding','sb-request-id':'personal-id'}})
  expect(workspaceDiagnostic(time.valueOf()+500,'size',response)).toEqual({
    startedAt:'2026-12-01T09:00:00.500Z',elapsedMs:0,stage:'size',build:'local',
    status:200,decodedChars:null,contentLength:null,contentEncoding:null,requestId:null,
  })
  expect(workspaceDiagnosticFrom({workspaceDiagnostic:{startedAt:time.toISOString(),stage:'size'}})).toBeUndefined()
})

it.each([null,'',{}, {startedAt:time.toISOString()}, {startedAt:'private bytes',stage:'http'}, {startedAt:time.toISOString(),stage:'unexpected'}])
('rejects a malformed diagnostic envelope %#',input=>{
  expect(readWorkspaceDiagnostic(input)).toBeUndefined()
})

it('keeps safe values while dropping invalid numeric and string fields on local readback',()=>{
  const base={startedAt:time.toISOString(),stage:'body',elapsedMs:13,build:'abcabcd',decodedChars:10,contentLength:18,
    contentEncoding:'gzip',requestId:id,status:503}
  expect(readWorkspaceDiagnostic(base)).toEqual(base)
  expect(readWorkspaceDiagnostic({...base,elapsedMs:-1,status:600,decodedChars:-20,contentLength:1.5,contentEncoding:3,requestId:'!' }))
    .toMatchObject({elapsedMs:0,status:null,decodedChars:null,contentLength:null,contentEncoding:null,requestId:null})
})
