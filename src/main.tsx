import './lib/zodSetup'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/nunito/wght.css'
import './index.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { createAppRouter } from './app/router'
import { initStoragePersistence } from './pwa/storageState'
import { toastNotifier } from './pwa/toastNotifier'
import { initPwa } from './pwa/updates'

const router = createAppRouter()

initPwa(toastNotifier)
void initStoragePersistence(toastNotifier)

const container = document.getElementById('root')
if (!container) throw new Error('#root not found')

createRoot(container).render(
  <StrictMode>
    <App router={router} />
  </StrictMode>,
)
