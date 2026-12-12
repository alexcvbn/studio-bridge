import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
// 제목용 세리프 글꼴 (Noto Serif KR, SIL OFL 1.1). 쓰는 글자 조각만 그때그때 불러온다
import '@fontsource/noto-serif-kr/600.css'
import './board-theme.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
