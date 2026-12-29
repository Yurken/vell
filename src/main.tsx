import { createRoot } from 'react-dom/client'
import './styles/base.css'
import './styles/layout.css'
import App from './App'
import { SelectMenu } from './shared/SelectMenu'
createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <SelectMenu />
  </>,
)
