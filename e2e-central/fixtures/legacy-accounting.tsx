// Development-only direct component entry; never a signed-in production route.
import {createRoot} from 'react-dom/client'
import {Accounting} from '../../src/accounting/Accounting'
import {BookServicesContext,liveBookServices} from '../../src/books-services'
if(!import.meta.env.DEV)throw Error('DEV_ONLY_HARNESS')
createRoot(document.getElementById('root')!).render(<BookServicesContext.Provider value={liveBookServices}><Accounting userId="11111111-1111-7111-8111-111111111111" language="en"/></BookServicesContext.Provider>)
