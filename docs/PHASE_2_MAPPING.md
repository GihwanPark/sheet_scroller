# Phase 2 — music21·OSMD 마디 매핑

## 검증 방법

외부 악보를 사용하지 않고 단일 타악기 파트, 단일 스태프·성부의 네 MusicXML을 직접 작성했다. 모든 샘플은 마디마다 다른 리듬 배열을 갖는다. 4/4의 처음 두 마디는 원본 표시 번호와 길이가 같다.

1. [Python 검증](../backend/tests/Phase2Test.py)은 music21의 마디 배열에서 시작 offset, 실제 길이, 명목 길이, 번호와 음표·쉼표 배열을 추출한다. 원본 XML의 마디 순서와 음표·쉼표 배열, 샘플별 기대 길이를 독립적으로 대조한다.
2. [브라우저 검증](../frontend/tests/Phase2Test.ts)은 같은 MusicXML을 OSMD에 넘겨 렌더링한다. `Sheet.SourceMeasures`의 `AbsoluteTimestamp`, `Duration`, 음표·쉼표의 시작과 길이를 Python 결과와 비교한다. OSMD의 온음표 단위 `RealValue`는 4를 곱해 쿼터 단위로 바꾼다.
3. `GraphicSheet.MeasureList[index][0].parentSourceMeasure`가 해당 소스 마디와 동일 객체인지 확인한다. `getSVGGElement()`에서 연결된 고유 SVG 그룹을 얻고 `getBoundingClientRect()`로 악보 컨테이너 기준 CSS 픽셀 좌표를 측정한다. 폭 1200px → 340px 변경 뒤 명시적으로 `render()`를 호출하고, 이전 그룹의 DOM 연결 해제와 새 좌표의 세로 이동을 검사한다.

참고한 라이브러리 자료는 [music21 Stream·Measure 공식 문서](https://music21.org/music21docs/moduleReference/moduleStreamBase.html), [OSMD 공식 위키](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay/wiki) 및 설치 패키지의 `SourceMeasure.d.ts`, `GraphicalMusicSheet.d.ts`, `GraphicalMeasure.d.ts`다.

## 실행 결과

music21 10.5.2에서 네 샘플 모두 원본 XML과 기보 순서 및 리듬 배열이 일치했다.

| 샘플 | 마디 수 | music21 시작 쿼터 | 실제 길이 (쿼터) | 명목 길이 (쿼터) |
| --- | ---: | --- | --- | --- |
| 4/4 | 8 | 0, 4, 8, 12, 16, 20, 24, 28 | 모두 4 | 모두 4 |
| 3/4 | 3 | 0, 3, 6 | 모두 3 | 모두 3 |
| 6/8 | 3 | 0, 3, 6 | 모두 3 | 모두 3 |
| 못갖춘마디 + 4/4 | 3 | 0, 1, 5 | 1, 4, 4 | 모두 4 |

music21은 4/4의 중복 번호 `1, 1`과 못갖춘마디 번호 `0, 1, 2`를 보존했다. 브라우저 검증 스크립트의 TypeScript strict 검사와 기존 프론트엔드 빌드도 통과했다.

Windows의 Chrome Headless Shell 158.0.8127.36에서 OSMD 2.3.1로 네 샘플을 실행했다. 브라우저 결과는 `data-status="passed"`였다. 두 폭에서 총 17개 마디가 각각 대응했고, 재렌더 전 SVG 그룹은 모두 DOM에서 해제됐다.

| 샘플 | 1200px 폭의 마디별 y (CSS px) | 340px 폭의 마디별 y (CSS px) |
| --- | --- | --- |
| 4/4 | 모두 149 | 149, 259, 259, 369, 369, 479, 589, 699 |
| 3/4 | 모두 149 | 149, 259, 259 |
| 6/8 | 모두 149 | 149, 259, 369 |
| 못갖춘마디 + 4/4 | 모두 149 | 149, 259, 259 |

4/4에서 OSMD의 첫 두 내부 번호는 `1, 2`였다. 원본과 music21에서는 `1, 1`이었지만 파트, 타임라인, 리듬, 그래픽 소스 참조가 대응했다. 분석 응답에서 마디 하나를 빠뜨린 경우와 번호·시작·길이 필드를 유지한 채 첫 두 마디의 리듬 배열만 맞바꾼 경우 모두 거부했고, 두 경우 모두 렌더된 SVG가 유지됐다.

명시적인 재렌더와 좌표 재수집까지 실행했다. 자동 리사이즈 이벤트 연동, 실제 보기 전용 UI, 스크롤 동작, 다른 브라우저와 복잡 기보는 이 실험에서 실행 범위 밖이다.

## API 응답 제안

`POST /api/scores/analyze`의 성공 응답은 기존 시간표 구조에 마디별 `rhythm`을 추가한다. 아래는 한 마디짜리 응답 형태의 예다.

```json
{
  "measureCount": 1,
  "referencePart": "P1",
  "measures": [
    {
      "index": 0,
      "label": "0",
      "startQuarter": 0,
      "durationQuarters": 1,
      "rhythm": [[0, 1, false]]
    }
  ],
  "warnings": []
}
```

- `measureCount`와 `index`는 정수다. `index`는 기보 순서의 0 기반 연속 인덱스다. `referencePart`는 원본 MusicXML 파트 ID 문자열이다. `label`은 원본 번호 문자열 또는 `null`이다. `warnings`는 문자열 배열이다.
- `startQuarter`와 `durationQuarters`는 유한한 JSON 숫자다. 시작은 0부터 앞 마디 길이를 누적하며 길이는 양수다. 검증 범위의 정상 마디와 첫 못갖춘마디에서는 music21에서 관측한 실제 길이를 사용한다.
- `rhythm`은 기보 이벤트 순서의 `[마디 내 시작 쿼터, 길이 쿼터, 쉼표 여부]` 배열이다. 검증 코드의 `events`에 대응한다. `music21Label`과 `nominalQuarters`는 검증 출력용이다. 일반 분수로 확장할 때는 정규화 또는 비교 오차 규칙을 함께 확정해야 한다.
- 오류는 기존 `{ "code": string, "message": string }` 계약을 따른다. 분석할 수 없는 구조에는 `UNSUPPORTED_SCORE`를 사용한다.

## 매핑과 보기 전용 판정

같은 파일 바이트를 양쪽에서 읽고, 응답이 현재 파일 요청에 속하는지 확인한다. 원본 파트 ID, 마디 수와 연속 인덱스, 시작과 길이, 리듬 배열, 그래픽 객체의 소스 참조를 순서대로 대조한다. 번호는 표시용이다. 이번 리듬 배열은 음고나 원본 노드의 고유 식별자를 담지 않는다. 동일한 리듬이 반복되어 별도 원본 구조 증거로 순서를 확정할 수 없다면 보수적으로 보기 전용으로 둔다. 단일 스태프·성부의 샘플만 근거로 삼으며 다른 구조의 정렬은 별도 검증이 필요하다.

렌더가 성공하면 분석 실패, 다른 요청의 응답, 지원 범위 밖 구조, 마디 수·시간·리듬·소스 참조 불일치 또는 유효한 스크롤 위치 부재 시 SVG를 유지하고 자동 스크롤과 반복을 비활성화한다. 스크롤 위치는 확보했고 강조용 영역만 없는 경우에는 강조만 생략한다. 재렌더 후 기존 측정값을 폐기하고 동일 검사를 수행한다. 렌더 자체가 실패하면 악보 표시 오류로 처리한다.

## 재현

저장소 루트에서 실행한다. 필요한 버전은 기존 백엔드·프론트엔드 의존성 파일에 있다.

```powershell
backend/.venv/Scripts/python.exe backend/tests/Phase2Test.py
npm --prefix frontend run dev -- --host 127.0.0.1
```

Vite 터미널의 `Local` 주소 뒤에 `tests/index.html`을 붙여 연다. 예를 들어 `Local`이 `http://127.0.0.1:5173/`이면 `http://127.0.0.1:5173/tests/index.html`이다. 포트가 사용 중이면 Vite가 다음 포트로 넘어간다. HTML의 `#result[data-status]`가 `passed`이면 네 샘플과 실패 판정 검사를 통과한 것이다. Python이 만드는 `analysis.local`은 로컬 검증 산출물이다.

헤드리스 실행은 `chrome-headless-shell.exe --dump-dom --virtual-time-budget=15000 http://127.0.0.1:5173/tests/index.html`처럼 실행 중인 포트를 지정한다. 브라우저 종료 코드와 HTML의 `data-status`를 함께 확인한다.
