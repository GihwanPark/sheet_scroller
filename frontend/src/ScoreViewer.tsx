import { useEffect, useRef, useState } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'

type ScoreStatus = { kind: 'loading' | 'ready' } | { kind: 'error'; message: string }

class ScoreInputError extends Error {}

// ## 로컬 파일 크기와 XML 구조를 검사해 OSMD에 전달하는 기능
async function readMusicXml(file: File) {
  if (!/\.(musicxml|xml)$/i.test(file.name)) {
    throw new ScoreInputError('.musicxml 또는 .xml 파일을 선택해 주세요.')
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new ScoreInputError('파일 크기가 10 MiB를 초과합니다.')
  }

  const xml = await file.text()
  if (!xml.trim()) throw new ScoreInputError('파일이 비어 있습니다.')
  if (/<!ENTITY\b/i.test(xml)) {
    throw new ScoreInputError('엔터티 선언이 포함된 XML은 열 수 없습니다.')
  }

  const document = new DOMParser().parseFromString(xml, 'application/xml')
  if (document.getElementsByTagName('parsererror').length > 0) {
    throw new ScoreInputError('XML 형식이 올바르지 않습니다. 파일을 확인해 주세요.')
  }
  if (document.documentElement.localName !== 'score-partwise') {
    throw new ScoreInputError('파트별(score-partwise) MusicXML 파일을 선택해 주세요.')
  }
  if (!document.querySelector('part > measure')) {
    throw new ScoreInputError('악보에 표시할 마디가 없습니다.')
  }
  return document
}

export default function ScoreViewer({ file }: { file?: File }) {
  const surfaceRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<ScoreStatus>({ kind: 'loading' })

  // ## 악보 전체를 그리고 표시 영역의 너비가 바뀌면 다시 그리는 기능
  useEffect(() => {
    const host = surfaceRef.current
    if (!file || !host) return
    const surface = host

    let active = true
    let osmd: OpenSheetMusicDisplay | undefined
    let observer: ResizeObserver | undefined
    let frame = 0
    let renderedWidth = 0

    function showError(error: unknown) {
      observer?.disconnect()
      surface.replaceChildren()
      if (!(error instanceof ScoreInputError)) console.error('OSMD 악보 처리 실패')
      setStatus({
        kind: 'error',
        message: error instanceof ScoreInputError
          ? error.message
          : '악보를 표시할 수 없습니다. 다른 MusicXML 파일을 선택해 주세요.',
      })
    }

    async function renderScore(file: File) {
      try {
        const xml = await readMusicXml(file)
        if (!active) return
        const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay')
        if (!active) return
        const display = new OpenSheetMusicDisplay(surface, {
          backend: 'svg',
          autoResize: false,
          disableCursor: true,
        })
        osmd = display
        await display.load(xml)
        if (!active) return

        function renderAtCurrentWidth() {
          const width = surface.clientWidth
          if (width === 0 || width === renderedWidth) return
          display.render()
          renderedWidth = width
          setStatus({ kind: 'ready' })
        }

        renderAtCurrentWidth()
        observer = new ResizeObserver(() => {
          cancelAnimationFrame(frame)
          frame = requestAnimationFrame(() => {
            try {
              renderAtCurrentWidth()
            } catch (error) {
              showError(error)
            }
          })
        })
        observer.observe(surface)
      } catch (error) {
        if (active) showError(error)
      }
    }

    void renderScore(file)

    // ## 파일 교체나 화면 종료 시 이전 렌더링 작업을 정리하는 기능
    return () => {
      active = false
      observer?.disconnect()
      cancelAnimationFrame(frame)
      osmd?.dispose()
      surface.replaceChildren()
    }
  }, [file])

  return (
    <section className="score panel" aria-labelledby="score-heading">
      <header className="score-header">
        <h2 id="score-heading">악보 보기</h2>
        {file && <span className="file-name" title={file.name}>{file.name}</span>}
      </header>
      <div className="score-body" aria-busy={Boolean(file && status.kind === 'loading')}>
        {!file && (
          <div className="score-message">
            <span className="score-icon" aria-hidden="true">♫</span>
            <h3>첫 악보를 열어보세요</h3>
            <p>지원 형식 .musicxml, .xml · 최대 10 MiB</p>
          </div>
        )}
        {file && status.kind === 'loading' && (
          <div className="score-message" role="status">악보를 불러오는 중…</div>
        )}
        {file && status.kind === 'error' && (
          <div className="score-message score-error" role="alert">
            <h3>악보를 열 수 없습니다</h3>
            <p>{status.message}</p>
          </div>
        )}
        {file && <div className="score-surface" ref={surfaceRef} aria-label="MusicXML 악보" />}
      </div>
    </section>
  )
}
