// Test-only Vite fixture; production routes and bundles never mount this entry.
import { createRoot } from 'react-dom/client'
import { LotteryAccountingWorkspace } from '../../vendor/foundation-lottery/src/admin/dashboard/sections/LotteryAccountingWorkspace'
import type { LotteryAccountingClient } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingClient'
import { LotteryLanguage } from '../../src/lottery/language'
import type { Language } from '../../src/i18n'
import '../../src/index.css'
type Host = {callLottery:(method:string,payload:Record<string,unknown>)=>Promise<unknown>}
const host=window as unknown as Host
const api={
  listOrganizations:()=>host.callLottery('listOrganizations',{}),
  loadWorkspace:(organizationId:string)=>host.callLottery('getWorkspace',{organizationId}),
  finalizeDailySellerEntry:()=>{throw Error('not part of correction')},
  correctPartyDay:(input:Record<string,unknown>)=>host.callLottery('correctPartyDay',input),
} as unknown as LotteryAccountingClient
const language=(new URLSearchParams(location.search).get('language')??'en') as Language
createRoot(document.getElementById('root')!).render(<LotteryLanguage.Provider value={language}>
  <LotteryAccountingWorkspace api={api} allowDeviceFinalize localStore={null}
    localScope={{ownerKind:'PUBLIC_USER',ownerId:'11111111-1111-7111-8111-111111111111'}}/>
</LotteryLanguage.Provider>)
