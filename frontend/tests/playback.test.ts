import assert from 'node:assert/strict'
import test from 'node:test'
import { getPlaybackPosition } from '../src/playback.ts'

const run = { startMs: 1_000, bpm: 120 }
const measures = [
  { startQuarter: 0, durationQuarters: 4, systemTop: 0 },
  { startQuarter: 4, durationQuarters: 4, systemTop: 0 },
  { startQuarter: 8, durationQuarters: 4, systemTop: 200 },
]

test('120 BPM에서 4/4 마디를 2초마다 전환하고 끝에서 마지막 마디를 유지한다', () => {
  assert.equal(getPlaybackPosition(measures, run, 2_999).index, 0)
  assert.equal(getPlaybackPosition(measures, run, 3_000).index, 1)
  assert.equal(getPlaybackPosition(measures, run, 5_000).index, 2)
  assert.equal(getPlaybackPosition(measures, run, 6_999).completed, false)
  assert.deepEqual(getPlaybackPosition(measures, run, 7_000), {
    index: 2, completed: true, scrollTop: 200,
  })
})

test('프레임을 건너뛰어도 같은 시각의 마디와 스크롤 위치는 같다', () => {
  const frequentFrames = Array.from({ length: 181 }, (_, index) => run.startMs + index * (1000 / 60))
  const delayedFrames = [run.startMs, 1_017, 2_650, 4_000]
  const sample = (frames: number[]) => frames.map(now => getPlaybackPosition(measures, run, now)).at(-1)
  assert.deepEqual(sample(frequentFrames), sample(delayedFrames))
  assert.deepEqual(sample(delayedFrames), { index: 1, completed: false, scrollTop: 100 })
})

test('못갖춘마디와 3쿼터 마디는 분석된 길이에 따라 전환한다', () => {
  const mixed = [
    { startQuarter: 0, durationQuarters: 1, systemTop: 0 },
    { startQuarter: 1, durationQuarters: 3, systemTop: 0 },
    { startQuarter: 4, durationQuarters: 4, systemTop: 120 },
  ]
  assert.equal(getPlaybackPosition(mixed, run, 1_499).index, 0)
  assert.equal(getPlaybackPosition(mixed, run, 1_500).index, 1)
  assert.equal(getPlaybackPosition(mixed, run, 3_000).index, 2)
})
