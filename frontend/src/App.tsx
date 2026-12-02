import { useState } from 'react'
import ApiStatus from './ApiStatus'
import ScoreViewer from './ScoreViewer'
import sampleXml from './sample/practice.musicxml?raw'
import sampleData from './sample/analysis'
import type { Analysis } from './scoreAnalysis'
import './App.css'

function App() {
  const [selection, setSelection] = useState<{ id: number; file: File; analysis?: Analysis } | null>(null)
  const [tempo, setTempo] = useState('120')

  function openScore(file: File, analysis?: Analysis) {
    setSelection(previous => ({ id: (previous?.id ?? 0) + 1, file, analysis }))
  }

  return (
    <>
      <header className="top-bar">
        <div className="top-bar-inner">
          <span className="brand-mark" aria-hidden="true">♫</span>
          <h1>드럼 악보 스크롤러</h1>
          {selection && !selection.analysis && <ApiStatus />}
        </div>
      </header>
      <main className="workspace">
        <header className="workspace-header">
          <div>
            <h2>내 악보</h2>
            <p>샘플로 바로 연습하거나 내 MusicXML 악보를 여세요.</p>
          </div>
          <div className="score-actions">
            <button type="button" className="file-button sample-button" onClick={() => {
              openScore(new File([sampleXml], '리듬 연습.musicxml'), sampleData)
            }}>샘플 테스트</button>
            <label className="file-button">
              <span aria-hidden="true">↑</span> {selection ? '다른 악보 열기' : '악보 열기'}
              <input
                type="file"
                aria-label="MusicXML 악보 열기"
                accept=".musicxml,.xml,.mxl"
                onChange={event => {
                  // ## 같은 파일을 다시 열어도 새 렌더링을 시작하는 기능
                  const file = event.currentTarget.files?.[0]
                  if (file) openScore(file)
                  event.currentTarget.value = ''
                }}
              />
            </label>
          </div>
        </header>
        <div className="workspace-grid">
          {/* ## 파일 선택마다 악보 영역과 렌더링 상태를 초기화하는 기능 */}
          {/* 파일이 바뀌면 이전 악보의 재생 위치와 반복 설정을 초기화하기 위함 */}
          <ScoreViewer key={selection?.id} file={selection?.file} preparedAnalysis={selection?.analysis}
            tempo={tempo} onTempoChange={setTempo} />
        </div>
      </main>
    </>
  )
}

export default App
