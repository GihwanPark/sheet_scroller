import { useState } from 'react'
import ApiStatus from './ApiStatus'
import ScoreViewer from './ScoreViewer'
import './App.css'

function App() {
  const [selection, setSelection] = useState<{ id: number; file: File } | null>(null)
  const [tempo, setTempo] = useState('120')

  return (
    <>
      <header className="top-bar">
        <div className="top-bar-inner">
          <span className="brand-mark" aria-hidden="true">♫</span>
          <h1>드럼 악보 스크롤러</h1>
          <ApiStatus />
        </div>
      </header>
      <main className="workspace">
        <header className="workspace-header">
          <div>
            <h2>내 악보</h2>
            <p>MusicXML 파일을 열어 연습할 악보를 확인하세요.</p>
          </div>
          <label className="file-button">
            <span aria-hidden="true">↑</span> {selection ? '다른 악보 열기' : '악보 열기'}
            <input
              type="file"
              aria-label="MusicXML 악보 열기"
              accept=".musicxml,.xml,.mxl"
              onChange={event => {
                // ## 같은 파일을 다시 열어도 새 렌더링을 시작하는 기능
                const file = event.currentTarget.files?.[0]
                if (file) setSelection(previous => ({ id: (previous?.id ?? 0) + 1, file }))
                event.currentTarget.value = ''
              }}
            />
          </label>
        </header>
        <div className="workspace-grid">
          {/* ## 파일 선택마다 악보 영역과 렌더링 상태를 초기화하는 기능 */}
          {/* 파일이 바뀌면 이전 악보의 재생 위치와 반복 설정을 초기화하기 위함 */}
          <ScoreViewer key={selection?.id} file={selection?.file} tempo={tempo} onTempoChange={setTempo} />
        </div>
      </main>
    </>
  )
}

export default App
