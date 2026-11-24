type PlaybackMeasure = {
  startQuarter: number
  durationQuarters: number
  systemTop: number
}

export type PlaybackState =
  | { kind: 'ready' | 'paused' | 'completed'; quarter: number }
  | { kind: 'playing'; anchorMs: number; quarter: number; bpm: number }

type PlaybackAction =
  | { type: 'start' | 'tempo'; bpm: number }
  | { type: 'pause' | 'reset' | 'frame' }

export function getPlaybackQuarter(state: PlaybackState, nowMs: number) {
  return state.kind === 'playing'
    ? state.quarter + Math.max(0, nowMs - state.anchorMs) * state.bpm / 60_000
    : state.quarter
}

export function updatePlayback(
  state: PlaybackState,
  action: PlaybackAction,
  nowMs: number,
  endQuarter: number,
) {
  if (action.type === 'reset') return { kind: 'ready', quarter: 0 } satisfies PlaybackState

  // 프레임이 지연되어도 조작 시각을 기준으로 악보 끝 도달을 확정한다.
  const quarter = getPlaybackQuarter(state, nowMs)
  const current: PlaybackState = state.kind === 'playing' && quarter >= endQuarter
    ? { kind: 'completed', quarter: endQuarter }
    : state

  if (action.type === 'pause' && current.kind === 'playing') {
    return { kind: 'paused', quarter } satisfies PlaybackState
  }
  if (action.type === 'start' && state.kind !== 'playing') {
    return {
      kind: 'playing', quarter: state.kind === 'completed' ? 0 : quarter, anchorMs: nowMs, bpm: action.bpm,
    } satisfies PlaybackState
  }
  if (action.type === 'tempo' && current.kind === 'playing' && current.bpm !== action.bpm) {
    // 이전 BPM으로 계산한 위치를 새 기준점으로 삼아 속도만 바꾼다.
    return { kind: 'playing', quarter, anchorMs: nowMs, bpm: action.bpm } satisfies PlaybackState
  }
  return current
}

export function getPlaybackPosition(measures: readonly PlaybackMeasure[], currentQuarter: number) {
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
  const next = measures[index + 1]
  const completed = index === last &&
    currentQuarter >= measure.startQuarter + measure.durationQuarters

  // ## 줄의 마지막 마디가 진행되는 동안 다음 보표 줄을 조금씩 보여주는 기능
  const progress = Math.min(1, (currentQuarter - measure.startQuarter) / measure.durationQuarters)
  const scrollTop = measure.systemTop + ((next?.systemTop ?? measure.systemTop) - measure.systemTop) * progress
  return { index, completed, scrollTop }
}
