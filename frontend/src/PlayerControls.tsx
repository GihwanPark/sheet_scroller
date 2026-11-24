export default function PlayerControls() {
  return (
    <aside className="player panel" aria-labelledby="player-heading">
      <h2 id="player-heading">연습 설정</h2>
      {/* ## 타이머가 준비되면 예상 현재 마디를 표시하는 영역 */}
      <div className="position">
        <span>예상 현재 마디</span>
        <strong aria-label="대기 중">—</strong>
      </div>
      {/* ## 4분음표 기준 템포를 입력하는 기능 */}
      <label className="field">
        템포 <span className="field-unit">BPM</span>
        <input type="number" min={1} step={1} defaultValue={120} aria-describedby="tempo-hint" />
      </label>
      <p className="hint" id="tempo-hint">4분음표 1개를 한 박으로 계산합니다.</p>
      {/* ## 반복 마디 범위와 재생 버튼을 준비하는 영역 */}
      <fieldset className="repeat-fields" disabled>
        <legend>구간 반복</legend>
        <label className="repeat-toggle"><input type="checkbox" /> 반복 사용</label>
        <div className="range-fields">
          <label className="field">시작 마디<input type="number" min={1} placeholder="—" /></label>
          <label className="field">끝 마디<input type="number" min={1} placeholder="—" /></label>
        </div>
      </fieldset>
      <div className="transport" aria-label="재생 제어">
        <button type="button" disabled>시작</button>
        <button type="button" disabled>일시정지</button>
        <button type="button" disabled>초기화</button>
      </div>
      <p className="hint transport-hint">현재는 악보를 볼 수 있습니다. 자동 스크롤과 구간 반복은 준비 중입니다.</p>
    </aside>
  )
}
