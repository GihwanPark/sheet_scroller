import type { PlaybackState } from './playback'

type PlayerControlsProps = {
  tempo: string
  onTempoChange: (value: string) => void
  measureNumber?: number
  state: PlaybackState['kind']
  canControl: boolean
  validTempo: boolean
  measureCount: number
  repeatStart: string
  repeatEnd: string
  repeatEnabled: boolean
  validRepeat: boolean
  onRepeatStartChange: (value: string) => void
  onRepeatEndChange: (value: string) => void
  onRepeatToggle: (enabled: boolean) => void
  onStart: () => void
  onPause: () => void
  onReset: () => void
}

export default function PlayerControls({
  tempo, onTempoChange, measureNumber, state, canControl, validTempo, onStart, onPause, onReset,
  measureCount, repeatStart, repeatEnd, repeatEnabled, validRepeat,
  onRepeatStartChange, onRepeatEndChange, onRepeatToggle,
}: PlayerControlsProps) {
  const playing = state === 'playing'
  const completed = state === 'completed'
  return (
    <aside className="player panel" aria-labelledby="player-heading">
      <h2 id="player-heading">연습 설정</h2>
      {/* ## 타이머가 계산한 마디 순서를 표시하는 영역 */}
      <div className="position">
        <span>예상 현재 마디</span>
        <strong>{measureNumber ?? '—'}</strong>
      </div>
      {/* ## 4분음표 기준 템포를 입력하는 기능 */}
      <label className="field">
        템포 <span className="field-unit">BPM</span>
        <input type="number" min={1} max={Number.MAX_SAFE_INTEGER} step={1} value={tempo} aria-invalid={!validTempo}
          onChange={event => onTempoChange(event.currentTarget.value)} aria-describedby="tempo-hint" />
      </label>
      <p className="hint" id="tempo-hint">
        {validTempo ? '4분음표 1개를 한 박으로 계산합니다.' : playing
          ? '유효한 양의 정수 BPM을 입력해 주세요. 재생에는 마지막 유효 BPM을 사용합니다.'
          : '유효한 양의 정수 BPM을 입력해 주세요.'}
      </p>
      {/* 기보 순번으로 반복할 시작·끝 마디를 선택하는 기능 */}
      <fieldset className="repeat-fields" disabled={!canControl} aria-describedby="repeat-hint">
        <legend>구간 반복</legend>
        <label className="repeat-toggle">
          <input type="checkbox" checked={repeatEnabled} disabled={!repeatEnabled && !validRepeat}
            onChange={event => onRepeatToggle(event.currentTarget.checked)} /> 반복 사용
        </label>
        <div className="range-fields">
          <label className="field">시작 마디
            <input type="number" min={1} max={measureCount || undefined} step={1}
              value={canControl ? repeatStart : ''} aria-invalid={canControl && !validRepeat}
              onChange={event => onRepeatStartChange(event.currentTarget.value)} />
          </label>
          <label className="field">끝 마디
            <input type="number" min={1} max={measureCount || undefined} step={1}
              value={canControl ? repeatEnd : ''} aria-invalid={canControl && !validRepeat}
              onChange={event => onRepeatEndChange(event.currentTarget.value)} />
          </label>
        </div>
        <p className="hint" id="repeat-hint" aria-live="polite">
          {!canControl ? '악보 분석이 완료되면 사용할 수 있습니다.' : validRepeat
            ? '악보에 표시된 순서 기준이며 양 끝 마디를 포함합니다.'
            : `1~${measureCount} 사이의 정수를 시작 ≤ 끝 순서로 입력해 주세요.${repeatEnabled ? ' 마지막 유효 구간을 유지합니다.' : ''}`}
        </p>
      </fieldset>
      <div className="transport" aria-label="재생 제어">
        <button type="button" disabled={!canControl || !validTempo || playing} onClick={onStart}>
          {state === 'paused' ? '재개' : completed ? '다시 시작' : '시작'}
        </button>
        <button type="button" disabled={!canControl || !playing} onClick={onPause}>일시정지</button>
        <button type="button" disabled={!canControl || (state === 'ready' && measureNumber === 1)}
          onClick={onReset}>초기화</button>
      </div>
      {completed && <p className="hint transport-hint" role="status">악보 끝에 도달했습니다.</p>}
    </aside>
  )
}
