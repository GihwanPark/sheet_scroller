type PlaybackMeasure = {
  startQuarter: number
  durationQuarters: number
  systemTop: number
}

export type RepeatRange = { startQuarter: number; endQuarter: number }

export type PlaybackState = (
  | { kind: 'ready' | 'paused' | 'completed'; quarter: number }
  | { kind: 'playing'; anchorMs: number; quarter: number; bpm: number }
) & { repeat?: RepeatRange }

type PlaybackAction =
  | { type: 'start' | 'tempo'; bpm: number }
  | { type: 'pause' | 'reset' | 'frame' }
  | { type: 'repeat'; range?: RepeatRange }

// 화면의 1부터 시작하는 순번을 양 끝 마디를 포함하는 시간 구간으로 바꾸는 기능
export function getRepeatRange(measures: readonly PlaybackMeasure[], start: string, end: string) {
  const first = Number(start)
  const last = Number(end)
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || first > last ||
    last > measures.length) return undefined

  const endMeasure = measures[last - 1]
  return {
    startQuarter: measures[first - 1].startQuarter,
    endQuarter: endMeasure.startQuarter + endMeasure.durationQuarters,
  }
}

function quarterInRange(quarter: number, range?: RepeatRange) {
  return range && (quarter < range.startQuarter || quarter >= range.endQuarter)
    ? range.startQuarter
    : quarter
}

export function getPlaybackQuarter(state: PlaybackState, nowMs: number) {
  if (state.kind !== 'playing') return state.quarter
  const quarter = state.quarter + Math.max(0, nowMs - state.anchorMs) * state.bpm / 60_000
  const range = state.repeat
  if (!range || quarter < range.endQuarter) return quarter

  // 프레임이 여러 반복을 건너뛰어도 마지막 반복에서 경과한 위치를 구하는 기능
  return range.startQuarter + (quarter - range.endQuarter) % (range.endQuarter - range.startQuarter)
}

export function updatePlayback(
  state: PlaybackState,
  action: PlaybackAction,
  nowMs: number,
  endQuarter: number,
): PlaybackState {
  const repeat = state.repeat ? { repeat: state.repeat } : {}
  if (action.type === 'reset') return { kind: 'ready', quarter: 0, ...repeat }

  // 프레임이 지연되어도 조작 시각을 기준으로 악보 끝 도달을 확정한다.
  const quarter = Math.min(getPlaybackQuarter(state, nowMs), endQuarter)
  const current: PlaybackState = state.kind === 'playing' && !state.repeat && quarter >= endQuarter
    ? { kind: 'completed', quarter: endQuarter }
    : state

  if (action.type === 'repeat') {
    // 기존 구간에서의 현재 위치를 먼저 계산해 범위 변경과 해제에 사용하는 기능
    const nextQuarter = quarterInRange(quarter, action.range)
    const nextRepeat = action.range ? { repeat: action.range } : {}
    if (current.kind === 'playing') {
      return { kind: 'playing', quarter: nextQuarter, anchorMs: nowMs, bpm: current.bpm, ...nextRepeat }
    }
    const kind = current.kind === 'completed' && action.range ? 'ready' : current.kind
    return { kind, quarter: nextQuarter, ...nextRepeat }
  }
  if (action.type === 'pause' && current.kind === 'playing') {
    return { kind: 'paused', quarter, ...repeat }
  }
  if (action.type === 'start' && state.kind !== 'playing') {
    return {
      kind: 'playing', quarter: quarterInRange(state.kind === 'completed' ? 0 : quarter, state.repeat),
      anchorMs: nowMs, bpm: action.bpm, ...repeat,
    } satisfies PlaybackState
  }
  if (action.type === 'tempo' && current.kind === 'playing' && current.bpm !== action.bpm) {
    // 이전 BPM으로 계산한 위치를 새 기준점으로 삼아 속도만 바꾼다.
    return { kind: 'playing', quarter, anchorMs: nowMs, bpm: action.bpm, ...repeat }
  }
  return current
}

export function getPlaybackPosition(
  measures: readonly PlaybackMeasure[], currentQuarter: number, repeat?: RepeatRange,
) {
  const last = measures.length - 1

  // ## 현재 위치 이하에서 가장 늦게 시작한 마디를 찾는 기능
  let index = 0
  let upper = last
  while (index < upper) {
    const middle = Math.ceil((index + upper) / 2)
    if (measures[middle].startQuarter <= currentQuarter) index = middle
    else upper = middle - 1
  }

  const measure = measures[index]
  // 반복 마지막 마디에서 구간 밖 보표 줄을 미리 스크롤하지 않기 위함
  const following = measures[index + 1]
  const next = following && (!repeat || following.startQuarter < repeat.endQuarter) ? following : undefined
  const completed = index === last &&
    currentQuarter >= measure.startQuarter + measure.durationQuarters

  // ## 줄의 마지막 마디가 진행되는 동안 다음 보표 줄을 조금씩 보여주는 기능
  const progress = Math.min(1, (currentQuarter - measure.startQuarter) / measure.durationQuarters)
  const scrollTop = measure.systemTop + ((next?.systemTop ?? measure.systemTop) - measure.systemTop) * progress
  return { index, completed, scrollTop }
}
