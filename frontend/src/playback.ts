type PlaybackMeasure = {
  startQuarter: number
  durationQuarters: number
  systemTop: number
}

export type PlaybackRun = { startMs: number; bpm: number }

// ## 시작 시각과 현재 시각의 차이를 4분음표 단위 위치로 바꾸는 기능
export function getPlaybackPosition(
  measures: readonly PlaybackMeasure[],
  run: PlaybackRun,
  nowMs: number,
) {
  const currentQuarter = Math.max(0, nowMs - run.startMs) * run.bpm / 60_000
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
