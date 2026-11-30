import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

const preloadRecoveryKey = 'myemail:preload-recovery-at'
const preloadRecoveryWindow = 30_000

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()

  const now = Date.now()
  let shouldReload = false
  try {
    const lastRecovery = Number(sessionStorage.getItem(preloadRecoveryKey))
    shouldReload = !Number.isFinite(lastRecovery) || now - lastRecovery >= preloadRecoveryWindow
    if (shouldReload) sessionStorage.setItem(preloadRecoveryKey, String(now))
  } catch (cause) {
    console.error('Could not check the asset recovery retry window.', cause)
  }

  if (shouldReload) window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
