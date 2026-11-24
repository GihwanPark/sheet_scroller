import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim()

type RhythmEvent = [onset: number, duration: number, rest: boolean]
type Measure = {
  index: number
  label: string | null
  startQuarter: number
  durationQuarters: number
  rhythm: RhythmEvent[]
}
type Analysis = {
  measureCount: number
  referencePart: string
  measures: Measure[]
  warnings: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

// ## 4분음표 단위 시간이 0 이상의 유한한 숫자인지 검증하는 기능
function isQuarter(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

// ## 리듬 한 항목이 [마디 안 시작 위치, 양수 길이, 쉼표 여부] 형식인지 검증하는 기능
function isRhythmEvent(value: unknown): value is RhythmEvent {
  return Array.isArray(value) && value.length === 3 &&
    isQuarter(value[0]) && isQuarter(value[1]) && value[1] > 0 && typeof value[2] === 'boolean'
}

// ## 서버 JSON이 분석 응답 계약을 만족하는지 검증하는 기능
// 통과하면 TypeScript에서 이 값을 Analysis 타입으로 사용할 수 있다.
function isAnalysis(value: unknown): value is Analysis {
  return isRecord(value) && typeof value.referencePart === 'string' &&
    value.referencePart.length > 0 && Array.isArray(value.warnings) &&
    value.warnings.every(warning => typeof warning === 'string') &&
    Array.isArray(value.measures) && value.measures.length > 0 &&
    // 응답에 적힌 마디 수와 배열 길이가 같고 인덱스가 0부터 이어지는지 검증한다.
    value.measureCount === value.measures.length &&
    value.measures.every((measure: unknown, index) =>
      isRecord(measure) && measure.index === index &&
      (measure.label === null || typeof measure.label === 'string') &&
      isQuarter(measure.startQuarter) && isQuarter(measure.durationQuarters) &&
      measure.durationQuarters > 0 && Array.isArray(measure.rhythm) &&
      measure.rhythm.length > 0 && measure.rhythm.every(isRhythmEvent),
    )
}

export class AnalysisError extends Error {
  readonly retryable: boolean

  constructor(message: string, retryable = false) {
    super(message)
    this.retryable = retryable
  }
}

// ## 원본 파일의 분석을 요청하고 성공 응답을 검증하는 기능
export async function analyzeScore(file: File, signal: AbortSignal): Promise<Analysis> {
  if (!apiBaseUrl) throw new AnalysisError('악보 분석 서버 주소가 설정되지 않았습니다.')
  let endpoint: URL
  try {
    endpoint = new URL(`${apiBaseUrl.replace(/\/+$/, '')}/api/scores/analyze`)
  } catch {
    throw new AnalysisError('악보 분석 서버 주소가 올바르지 않습니다.')
  }
  const body = new FormData()
  body.append('file', file)
  const response = await fetch(endpoint, { method: 'POST', body, signal })
  if (!response.ok) {
    console.error('악보 분석 API 응답 상태', response.status)
    if (response.status === 422) throw new AnalysisError('서버에서 분석할 수 없는 악보 구조입니다.')
    if (response.status === 400 || response.status === 413) {
      throw new AnalysisError('서버가 파일 형식 또는 크기 제한으로 분석을 거부했습니다.')
    }
    throw new AnalysisError('서버가 악보 분석 요청을 처리하지 못했습니다.', true)
  }
  const result: unknown = await response.json().catch((error: unknown) => {
    if (signal.aborted) throw error
    throw new AnalysisError('서버의 악보 분석 응답 형식이 올바르지 않습니다.', true)
  })
  if (!isAnalysis(result)) throw new AnalysisError('서버의 악보 분석 응답 형식이 올바르지 않습니다.', true)
  return result
}

const sameQuarter = (left: number, right: number) => Math.abs(left - right) <= 1e-8

// ## 검증된 분석 응답을 OSMD의 마디와 대조해 화면의 세로 위치를 구하는 기능
export function mapMeasures(display: OpenSheetMusicDisplay, surface: HTMLElement, analysis: Analysis) {
  const { Instruments: instruments, SourceMeasures: sources } = display.Sheet
  const graphics = display.GraphicSheet.MeasureList
  if (instruments.length !== 1 || instruments[0].IdString !== analysis.referencePart ||
      sources.length !== analysis.measureCount || graphics.length !== sources.length) {
    throw new Error('파트 또는 마디 수 불일치')
  }

  const groups = new Set<SVGGElement>()
  const signatures = new Set<string>()
  const origin = surface.getBoundingClientRect()
  const systemTops = new Map<(typeof graphics)[number][number]['ParentMusicSystem'], number>()
  let expectedStart = 0
  return analysis.measures.map(measure => {
    const { index, startQuarter, durationQuarters, rhythm } = measure
    const source = sources[index]
    if (source.measureListIndex !== index || !sameQuarter(startQuarter, expectedStart) ||
        !sameQuarter(source.AbsoluteTimestamp.RealValue * 4, startQuarter) ||
        !sameQuarter(source.Duration.RealValue * 4, durationQuarters)) {
      throw new Error(`마디 타임라인 불일치 (${index})`)
    }
    expectedStart += durationQuarters

    const events = source.VerticalSourceStaffEntryContainers.flatMap(container =>
      container.StaffEntries.flatMap(staff => staff.VoiceEntries.flatMap(voice =>
        voice.Notes.map((note): RhythmEvent =>
          [container.Timestamp.RealValue * 4, note.Length.RealValue * 4, note.isRest()],
        ),
      )),
    )
    if (events.length !== rhythm.length || !events.every(([onset, duration, rest], eventIndex) =>
      sameQuarter(onset, rhythm[eventIndex][0]) && sameQuarter(duration, rhythm[eventIndex][1]) &&
      rest === rhythm[eventIndex][2],
    )) {
      throw new Error(`마디 리듬 불일치 (${index})`)
    }
    const signature = JSON.stringify(events)
    if (signatures.has(signature)) throw new Error(`반복 리듬의 마디 순서 확인 불가 (${index})`)
    signatures.add(signature)

    const row = graphics[index]
    if (row.length !== 1 || row[0]?.parentSourceMeasure !== source) {
      throw new Error(`그래픽 마디 참조 불일치 (${index})`)
    }
    const group = row[0].getSVGGElement()
    if (!group?.isConnected || !surface.contains(group) || groups.has(group)) {
      throw new Error(`마디 SVG 참조 불일치 (${index})`)
    }
    groups.add(group)
    const bounds = group.getBoundingClientRect()
    if (!Number.isFinite(bounds.top - origin.top) || !Number.isFinite(bounds.height) || bounds.height <= 0) {
      throw new Error(`마디 스크롤 위치 확인 불가 (${index})`)
    }
    // ## 같은 보표 줄의 마디들이 같은 스크롤 위치를 사용하도록 묶는 기능
    const system = row[0].ParentMusicSystem
    const top = bounds.top - origin.top
    const systemTop = systemTops.get(system) ?? top
    systemTops.set(system, systemTop)
    return {
      ...measure,
      systemTop,
      bounds: { top, left: bounds.left - origin.left, width: bounds.width, height: bounds.height },
    }
  })
}
