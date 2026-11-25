import assert from 'node:assert/strict'
import test from 'node:test'
import { getPlaybackPosition, getPlaybackQuarter, getRepeatRange, updatePlayback, type PlaybackState } from '../src/playback.ts'

const startMs = 1_000
const ready: PlaybackState = { kind: 'ready', quarter: 0 }
const endQuarter = 12
const run = updatePlayback(ready, { type: 'start', bpm: 120 }, startMs, endQuarter)
const measures = [
  { startQuarter: 0, durationQuarters: 4, systemTop: 0 },
  { startQuarter: 4, durationQuarters: 4, systemTop: 0 },
  { startQuarter: 8, durationQuarters: 4, systemTop: 200 },
]
const positionAt = (timeline: typeof measures, nowMs: number) =>
  getPlaybackPosition(timeline, getPlaybackQuarter(run, nowMs))

const longScore = Array.from({ length: 12 }, (_, index) => ({
  startQuarter: index * 4, durationQuarters: 4, systemTop: Math.floor(index / 3) * 200,
}))
const scoreEnd = 48
const repeatRange = getRepeatRange(longScore, '5', '9')
const repeatReady = updatePlayback(ready, { type: 'repeat', range: repeatRange }, 0, scoreEnd)
const repeatRun = updatePlayback(repeatReady, { type: 'start', bpm: 120 }, 0, scoreEnd)

test('반복 범위는 1부터 시작하고 한 마디도 허용한다', () => {
  assert.deepEqual(repeatRange, { startQuarter: 16, endQuarter: 36 })
  assert.deepEqual(getRepeatRange(longScore, '9', '9'), { startQuarter: 32, endQuarter: 36 })
  for (const [start, end] of [['', '9'], ['1', ''], ['0', '9'], ['-1', '9'], ['5.5', '9'], ['9', '5'], ['5', '13']]) {
    assert.equal(getRepeatRange(longScore, start, end), undefined)
  }
})

// 마지막 마디 종료 시각과 여러 바퀴를 건너뛴 시각을 검증하는 테스트.
test('5~9마디 반복은 끝 경계와 지연 프레임에서도 구간 밖으로 진행하지 않는다', () => {
  const position = (time: number) =>
    getPlaybackPosition(longScore, getPlaybackQuarter(repeatRun, time), repeatRange)
  assert.equal(repeatReady.quarter, 16)
  assert.equal(position(0).index, 4)
  assert.equal(position(8_000).index, 8)
  assert.deepEqual(position(9_999), { index: 8, completed: false, scrollTop: 400 })
  assert.deepEqual(position(10_000), { index: 4, completed: false, scrollTop: 200 })
  assert.equal(position(33_000).index, 5)
})

test('반복 중 BPM 변경, 일시정지, 재개, 해제에서 조작 시점 위치를 유지한다', () => {
  const slower = updatePlayback(repeatRun, { type: 'tempo', bpm: 60 }, 11_000, scoreEnd)
  assert.equal(getPlaybackQuarter(slower, 11_000), 18)
  const paused = updatePlayback(slower, { type: 'pause' }, 12_000, scoreEnd)
  assert.equal(getPlaybackQuarter(paused, 20_000), 19)
  const resumed = updatePlayback(paused, { type: 'start', bpm: 120 }, 20_000, scoreEnd)
  assert.equal(getPlaybackQuarter(resumed, 21_000), 21)
  const released = updatePlayback(resumed, { type: 'repeat' }, 28_000, scoreEnd)
  assert.equal(getPlaybackQuarter(released, 28_000), 35)
  assert.equal(getPlaybackPosition(longScore, getPlaybackQuarter(released, 29_000)).index, 9)
  assert.equal(updatePlayback(released, { type: 'frame' }, 35_000, scoreEnd).kind, 'completed')
})

test('범위 변경 시 안에 있으면 유지하고 밖에 있으면 시작 마디로 이동한다', () => {
  const inside = updatePlayback(repeatRun, {
    type: 'repeat', range: getRepeatRange(longScore, '6', '9'),
  }, 3_000, scoreEnd)
  assert.equal(getPlaybackQuarter(inside, 3_000), 22)
  const single = updatePlayback(inside, {
    type: 'repeat', range: getRepeatRange(longScore, '12', '12'),
  }, 3_000, scoreEnd)
  assert.equal(getPlaybackQuarter(single, 3_000), 44)
  assert.equal(getPlaybackQuarter(single, 5_000), 44)
  assert.equal(updatePlayback(single, { type: 'frame' }, 5_000, scoreEnd).kind, 'playing')
  const reset = updatePlayback(single, { type: 'reset' }, 5_000, scoreEnd)
  assert.equal(reset.quarter, 0)
  assert.deepEqual(reset.repeat, single.repeat)
  const restarted = updatePlayback(reset, { type: 'start', bpm: 120 }, 6_000, scoreEnd)
  assert.equal(restarted.quarter, 44)
})

// 마디 전환 경계를 가짜 시각으로 재현하기 위함.
test('120 BPM에서 4/4 마디를 2초마다 전환하고 끝에서 마지막 마디를 유지한다', () => {
  assert.equal(positionAt(measures, 2_999).index, 0)
  assert.equal(positionAt(measures, 3_000).index, 1)
  assert.equal(positionAt(measures, 5_000).index, 2)
  assert.equal(positionAt(measures, 6_999).completed, false)
  assert.deepEqual(positionAt(measures, 7_000), {
    index: 2, completed: true, scrollTop: 200,
  })
})

test('프레임을 건너뛰어도 같은 시각의 마디와 스크롤 위치는 같다', () => {
  const frequentFrames = Array.from({ length: 181 }, (_, index) => startMs + index * (1000 / 60))
  const delayedFrames = [startMs, 1_017, 2_650, 4_000]
  const sample = (frames: number[]) => frames.map(now => positionAt(measures, now)).at(-1)
  assert.deepEqual(sample(frequentFrames), sample(delayedFrames))
  assert.deepEqual(sample(delayedFrames), { index: 1, completed: false, scrollTop: 100 })
})

test('못갖춘마디와 3쿼터 마디는 분석된 길이에 따라 전환한다', () => {
  const mixed = [
    { startQuarter: 0, durationQuarters: 1, systemTop: 0 },
    { startQuarter: 1, durationQuarters: 3, systemTop: 0 },
    { startQuarter: 4, durationQuarters: 4, systemTop: 120 },
  ]
  assert.equal(positionAt(mixed, 1_499).index, 0)
  assert.equal(positionAt(mixed, 1_500).index, 1)
  assert.equal(positionAt(mixed, 3_000).index, 2)
})

test('일시정지 중에는 마디와 스크롤 위치가 고정되고 재개 시 대기 시간은 더하지 않는다', () => {
  const paused = updatePlayback(run, { type: 'pause' }, 4_000, endQuarter)
  assert.deepEqual(paused, { kind: 'paused', quarter: 6 })
  assert.deepEqual(getPlaybackPosition(measures, getPlaybackQuarter(paused, 30_000)), positionAt(measures, 4_000))

  const resumed = updatePlayback(paused, { type: 'start', bpm: 60 }, 30_000, endQuarter)
  assert.equal(getPlaybackQuarter(resumed, 30_000), 6)
  assert.equal(getPlaybackQuarter(resumed, 32_000), 8)
})

test('두 번의 실시간 BPM 변경에도 각 변경 직전 위치와 경과 시간이 보존된다', () => {
  const slower = updatePlayback(run, { type: 'tempo', bpm: 60 }, 4_000, endQuarter)
  assert.equal(getPlaybackQuarter(slower, 4_000), getPlaybackQuarter(run, 4_000))
  assert.equal(getPlaybackQuarter(slower, 5_000), 7)

  const faster = updatePlayback(slower, { type: 'tempo', bpm: 240 }, 5_000, endQuarter)
  assert.equal(getPlaybackQuarter(faster, 5_000), 7)
  assert.equal(getPlaybackQuarter(faster, 5_500), 9)
  assert.equal(updatePlayback(faster, { type: 'start', bpm: 120 }, 5_500, endQuarter), faster)
})

test('악보 끝에서는 늦은 일시정지와 BPM 변경도 완료로 처리하고 다시 시작은 첫 마디에서 한다', () => {
  const completed = updatePlayback(run, { type: 'frame' }, 7_000, endQuarter)
  assert.deepEqual(completed, { kind: 'completed', quarter: 12 })
  assert.deepEqual(updatePlayback(run, { type: 'pause' }, 7_000, endQuarter), completed)
  assert.deepEqual(updatePlayback(run, { type: 'tempo', bpm: 60 }, 8_000, endQuarter), completed)
  assert.equal(getPlaybackQuarter(completed, 30_000), 12)
  const restarted = updatePlayback(completed, { type: 'start', bpm: 60 }, 30_000, endQuarter)
  assert.equal(getPlaybackQuarter(restarted, 30_000), 0)
  assert.equal(getPlaybackQuarter(restarted, 31_000), 1)
})

test('초기화는 재생·일시정지·완료 상태에서 첫 마디로 이동한 뒤 정지한다', () => {
  const paused = updatePlayback(run, { type: 'pause' }, 4_000, endQuarter)
  const completed = updatePlayback(run, { type: 'frame' }, 7_000, endQuarter)
  for (const state of [run, paused, completed]) {
    const reset = updatePlayback(state, { type: 'reset' }, 30_000, endQuarter)
    assert.deepEqual(reset, ready)
    assert.equal(getPlaybackPosition(measures, getPlaybackQuarter(reset, 31_000)).index, 0)
    assert.equal(updatePlayback(reset, { type: 'frame' }, 31_000, endQuarter), reset)
  }
})
