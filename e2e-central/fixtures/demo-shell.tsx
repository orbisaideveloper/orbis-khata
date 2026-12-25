// DEV-only direct demo shell; no real account session or service provider.
import {createRoot} from 'react-dom/client'
import DemoApp from '../../src/demo/DemoApp'
if(!import.meta.env.DEV)throw Error('DEV_ONLY_HARNESS')
createRoot(document.getElementById('root')!).render(<DemoApp/>)
