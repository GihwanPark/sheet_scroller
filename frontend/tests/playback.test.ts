import assert from 'node:assert/strict'
import test from 'node:test'
import { getPlaybackPosition, getPlaybackQuarter, updatePlayback, type PlaybackState } from '../src/playback.ts'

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
