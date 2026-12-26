import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { watchForUpdates } from './utils/appUpdate'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

/* New versions reaching open pages: checked every 15 minutes, reloaded at
   once on a page just opened, otherwise the "new version" banner. */
watchForUpdates();
