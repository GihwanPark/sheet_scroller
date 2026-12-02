import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import PlayerControls from './PlayerControls'
import { getPlaybackPosition, getPlaybackQuarter, getRepeatRange, updatePlayback, type PlaybackState } from './playback'
import { AnalysisError, analyzeScore, mapMeasures, type Analysis } from './scoreAnalysis'

type ScoreStatus = { kind: 'loading' } | { kind: 'ready'; display: OpenSheetMusicDisplay } |
  { kind: 'error'; message: string }
type AnalysisStatus = { kind: 'loading' } |
  { kind: 'ready'; result: Awaited<ReturnType<typeof analyzeScore>> } |
  { kind: 'error'; message: string; retryable: boolean }

class ScoreInputError extends Error {}

// ## 로컬 파일 크기와 XML 구조를 검사해 OSMD에 전달하는 기능
async function readMusicXml(file: File) {
  const limit = 10 * 1024 * 1024
  if (!/\.(musicxml|xml|mxl)$/i.test(file.name)) {
    throw new ScoreInputError('.musicxml, .xml 또는 .mxl 파일을 선택해 주세요.')
  }
  if (file.size > limit) {
    throw new ScoreInputError('파일 크기가 10 MiB를 초과합니다.')
  }

  let xmlFile = file
  if (/\.mxl$/i.test(file.name)) {
    const { extractScore, ArchiveSizeError } = await import('./compressedScore')
    try {
      xmlFile = await extractScore(file, limit)
    } catch (error) {
      if (error instanceof ArchiveSizeError) {
        throw new ScoreInputError('압축 해제한 XML 크기가 10 MiB를 초과합니다.')
      }
      throw new ScoreInputError('.mxl 파일에서 악보를 읽을 수 없습니다.')
    }
  }

  const xml = await xmlFile.text()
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
  return { document, xmlFile }
}

type ScoreViewerProps = { file?: File; preparedAnalysis?: Analysis; tempo: string; onTempoChange: (value: string) => void }

export default function ScoreViewer({ file, preparedAnalysis, tempo, onTempoChange }: ScoreViewerProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<ScoreStatus>({ kind: 'loading' })
  const [validatedFile, setValidatedFile] = useState<File>()
  const [attempt, setAttempt] = useState(0)
  const [analysis, setAnalysis] = useState<AnalysisStatus>(preparedAnalysis
    ? { kind: 'ready', result: preparedAnalysis } : { kind: 'loading' })
  const [timeline, setTimeline] = useState<ReturnType<typeof mapMeasures> | null>(null)
  const [playback, setPlayback] = useState<PlaybackState>({ kind: 'ready', quarter: 0 })
  const [repeatStart, setRepeatStart] = useState('1')
  const [repeatEnd, setRepeatEnd] = useState<string>()
  const measureCount = timeline?.length ?? 0
  const repeatEndInput = repeatEnd ?? String(measureCount || '')
  const repeatRange = timeline ? getRepeatRange(timeline, repeatStart, repeatEndInput) : undefined
  const [measureIndex, setMeasureIndex] = useState(0)
  const lastMeasure = timeline?.at(-1)
  const endQuarter = lastMeasure && lastMeasure.startQuarter + lastMeasure.durationQuarters
  const bpm = Number(tempo)
  const validTempo = Number.isSafeInteger(bpm) && bpm > 0
  const canControl = status.kind === 'ready' && endQuarter !== undefined
  const current = timeline?.[measureIndex]

  // ## 재생 시계를 기준으로 표시와 스크롤을 갱신하는 기능
  useLayoutEffect(() => {
    const scroll = scrollRef.current
    const sheet = surfaceRef.current?.parentElement
    if (endQuarter === undefined || !timeline || !scroll || !sheet) return

    let frame = 0
    let previousIndex = -1
    const update = () => {
      const nowMs = performance.now()
      const next = getPlaybackPosition(timeline, getPlaybackQuarter(playback, nowMs), playback.repeat)
      const viewportHeight = scroll.clientHeight
      const target = sheet.offsetTop + next.scrollTop - viewportHeight / 3
      const limit = scroll.scrollHeight - viewportHeight
      scroll.scrollTop = Math.max(0, Math.min(limit, target))
      if (next.index !== previousIndex) {
        previousIndex = next.index
        setMeasureIndex(next.index)
      }
      if (playback.kind !== 'playing') return
      if (next.completed) {
        // 이전 프레임이 사용자 조작으로 바뀐 재생 상태를 덮지 않도록 확인한다.
        setPlayback(previous => previous === playback
          ? updatePlayback(previous, { type: 'frame' }, nowMs, endQuarter)
          : previous)
      } else {
        frame = requestAnimationFrame(update)
      }
    }

    update()
    return () => cancelAnimationFrame(frame)
  }, [playback, timeline, endQuarter])

  function controlPlayback(action: Parameters<typeof updatePlayback>[1]) {
    if (!canControl || endQuarter === undefined) return
    const nowMs = performance.now()
    setPlayback(previous => updatePlayback(previous, action, nowMs, endQuarter))
  }

  function changeTempo(value: string) {
    onTempoChange(value)
    const nextBpm = Number(value)
    // 입력 중 빈 값이나 잘못된 값이 들어오면 마지막 유효 BPM으로 재생한다.
    if (Number.isSafeInteger(nextBpm) && nextBpm > 0) {
      controlPlayback({ type: 'tempo', bpm: nextBpm })
    }
  }

  function changeRepeatRange(start: string, end: string) {
    // 입력 도중 잘못된 범위가 생겨도 마지막 유효 구간에서 계속 연습할 수 있게 한다.
    const range = timeline && getRepeatRange(timeline, start, end)
    if (playback.repeat && range) controlPlayback({ type: 'repeat', range })
  }

  useEffect(() => {
    if (preparedAnalysis || !validatedFile) return
    const controller = new AbortController()
    const timeout = AbortSignal.timeout(15000)
    const signal = AbortSignal.any([controller.signal, timeout])
    void analyzeScore(validatedFile, signal).then(
      result => {
        if (!controller.signal.aborted) setAnalysis({ kind: 'ready', result })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof AnalysisError) {
          setAnalysis({ kind: 'error', message: error.message, retryable: error.retryable })
          return
        }
        console.error('악보 분석 요청 실패', error instanceof Error ? error.name : 'UnknownError')
        setAnalysis({
          kind: 'error',
          message: timeout.aborted
            ? '악보 분석 서버의 응답 시간이 초과됐습니다.'
            : '악보 분석 서버에 연결할 수 없습니다. 네트워크와 서버 설정을 확인해 주세요.',
          retryable: true,
        })
      },
    )
    return () => controller.abort()
  }, [validatedFile, preparedAnalysis, attempt])

  useLayoutEffect(() => {
    const surface = surfaceRef.current
    if (!surface || status.kind !== 'ready' || analysis.kind !== 'ready') {
      setTimeline(null)
      return
    }
    try {
      setTimeline(mapMeasures(status.display, surface, analysis.result))
    } catch (error) {
      console.error('OSMD 마디 매핑 실패', error instanceof Error ? error.message : 'UnknownError')
      setTimeline(null)
    }
  }, [status, analysis])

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
          : '악보를 표시할 수 없습니다.',
      })
    }

    async function renderScore(file: File) {
      try {
        const { document, xmlFile } = await readMusicXml(file)
        if (!active) return
        setValidatedFile(xmlFile)
        const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay')
        if (!active) return
        const display = new OpenSheetMusicDisplay(surface, {
          backend: 'svg',
          autoResize: false,
          // 연속 쉼표 마디도 자동 스크롤과 구간 반복에서 각각 선택할 수 있어야 한다.
          autoGenerateMultipleRestMeasuresFromRestMeasures: false,
          disableCursor: true,
        })
        osmd = display
        await display.load(document)
        if (!active) return

        function renderAtCurrentWidth() {
          const width = surface.clientWidth
          if (width === 0 || width === renderedWidth) return
          display.render()
          renderedWidth = width
          setStatus({ kind: 'ready', display })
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
    <>
      <section className="score panel" aria-labelledby="score-heading">
        <header className="score-header">
          <h2 id="score-heading">악보 보기</h2>
          {file && <span className="file-name" title={file.name}>{file.name}</span>}
        </header>
        {file && status.kind !== 'error' && (
          <div className="analysis-status">
            {analysis.kind === 'loading' && <p role="status">악보 분석 중…</p>}
            {analysis.kind === 'ready' && status.kind === 'ready' && timeline && (
              <p role="status">악보 분석 완료 · {timeline.length}마디</p>
            )}
            {analysis.kind === 'ready' && status.kind === 'ready' && !timeline && (
              <p role="status">보기 전용 · 분석 결과와 표시된 마디의 대응을 확인할 수 없습니다.</p>
            )}
            {analysis.kind === 'error' && (
              <>
                <p role="status">{status.kind === 'ready' && '보기 전용 · '}{analysis.message}</p>
                {analysis.retryable && (
                  <button type="button" onClick={() => {
                    setAnalysis({ kind: 'loading' })
                    setAttempt(previous => previous + 1)
                  }}>악보 분석 재시도</button>
                )}
              </>
            )}
          </div>
        )}
        <div className="score-body" ref={scrollRef} aria-busy={Boolean(file && status.kind === 'loading')}>
          {!file && (
            <div className="score-message">
              <span className="score-icon" aria-hidden="true">♫</span>
              <h3>첫 악보를 열어보세요</h3>
              <p>지원 형식 .musicxml, .xml, .mxl · 최대 10 MiB</p>
            </div>
          )}
          {file && status.kind === 'loading' && (
            <div className="score-message" role="status">악보를 불러오는 중…</div>
          )}
          {file && status.kind === 'error' && (
            <div className="score-message score-error" role="alert">
              <h3>악보를 열 수 없습니다</h3>
              <p>{status.message}</p>
              <p>다른 MusicXML 파일을 선택해 주세요.</p>
            </div>
          )}
          {file && (
            <div className="score-sheet">
              <div className="score-surface" ref={surfaceRef} aria-label="MusicXML 악보" />
              {/* ## OSMD 악보 위에 예상 현재 마디를 강조하는 영역 */}
              {current && <div className="measure-highlight" aria-hidden="true" style={current.bounds} />}
            </div>
          )}
        </div>
      </section>
      <PlayerControls tempo={tempo} onTempoChange={changeTempo} measureNumber={current && current.index + 1}
        state={playback.kind} canControl={canControl} validTempo={validTempo}
        measureCount={measureCount} repeatStart={repeatStart} repeatEnd={repeatEndInput}
        repeatEnabled={Boolean(playback.repeat)} validRepeat={Boolean(repeatRange)}
        onRepeatStartChange={value => {
          setRepeatStart(value)
          changeRepeatRange(value, repeatEndInput)
        }}
        onRepeatEndChange={value => {
          setRepeatEnd(value)
          changeRepeatRange(repeatStart, value)
        }}
        onRepeatToggle={enabled => {
          if (!enabled || repeatRange) {
            controlPlayback({ type: 'repeat', range: enabled ? repeatRange : undefined })
          }
        }}
        onStart={() => { if (validTempo) controlPlayback({ type: 'start', bpm }) }}
        onPause={() => controlPlayback({ type: 'pause' })}
        onReset={() => controlPlayback({ type: 'reset' })} />
    </>
  )
}
