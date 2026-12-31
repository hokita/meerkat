import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { readAccess } from './access'
import { App } from './App'
import './styles.css'
import './list.css'
import './pane.css'
import './reply.css'
import './projects.css'
import './waiting.css'
import './timeline.css'
import './deploys.css'

const container = document.getElementById('root')
if (container === null) throw new Error('Missing #root')

createRoot(container).render(
  <StrictMode>
    <App access={readAccess(document)} />
  </StrictMode>
)
