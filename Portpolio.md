# 드럼 악보 스크롤러 포트폴리오

아래 링크는 GitHub에서 설명에 해당하는 코드 줄로 이동합니다. 로컬에서는 링크에 표시된 파일과 줄 번호를 IDE에서 열면 됩니다.

## 기술 선택 이유

| 기술 | 이 프로젝트에서 선택한 이유 | 코드 위치 |
| --- | --- | --- |
| React + TypeScript | 파일 선택, 분석 대기, 재생 중처럼 화면이 여럿으로 바뀝니다. React로 현재 상태에 맞는 화면을 그리고, TypeScript의 상태 타입으로 각 상태에서 사용할 값을 구분했습니다. | [App.tsx 10행](frontend/src/App.tsx#L10) · [playback.ts 9행](frontend/src/playback.ts#L9) |
| OSMD | MusicXML을 읽고 음표·보표를 배치하는 기능을 활용했습니다. 덕분에 앱 코드는 악보 조판보다 현재 마디를 찾아 강조하고 스크롤하는 데 집중할 수 있습니다. | [ScoreViewer.tsx 207행](frontend/src/ScoreViewer.tsx#L207) · [scoreAnalysis.ts 93행](frontend/src/scoreAnalysis.ts#L93) |
| FastAPI + music21 | 파일 업로드와 응답은 FastAPI가 맡고, music21은 MusicXML을 파트·마디·음표로 해석합니다. 코드에서는 그 결과를 원본 기보와 대조해 재생에 필요한 마디 길이만 사용합니다. | [main.py 81행](backend/main.py#L81) · [score_analysis.py 90행](backend/score_analysis.py#L90) |
| Vercel + EC2/Docker | Vercel은 빌드한 웹앱을 제공하고, EC2는 파일을 분석하는 Python API를 컨테이너로 실행합니다. 화면과 API를 별도로 배포할 수 있습니다. | [vercel.json 1행](frontend/vercel.json#L1) · [compose.yaml 1행](deploy/compose.yaml#L1) |

## 코드로 읽는 설계

| 주제 | 구현에서 볼 부분 | 코드 위치 |
| --- | --- | --- |
| 렌더링과 분석의 책임 분리 | React가 화면 상태를 관리하고 OSMD가 브라우저에서 악보를 그립니다. FastAPI와 music21은 MusicXML을 받아 마디별 시간 정보를 계산합니다. 브라우저는 파일을 열 때 분석을 요청하고, 이후 재생은 받은 시간표로 처리합니다. | [ScoreViewer.tsx 217행](frontend/src/ScoreViewer.tsx#L217) · [score_analysis.py 69행](backend/score_analysis.py#L69) |
| API 응답과 마디 매핑 | TypeScript 타입은 서버가 실제로 보낸 JSON을 검사하지 않으므로 프런트에서 응답 구조를 검증합니다. 악보에 인쇄된 마디 번호는 중복될 수 있어, 브라우저는 기보 순서와 리듬을 확인해 서버 응답을 화면의 마디와 연결합니다. | [scoreAnalysis.ts 37행](frontend/src/scoreAnalysis.ts#L37) · [93행](frontend/src/scoreAnalysis.ts#L93) |
| 단조 시계와 BPM 변경 | `performance.now()`는 시스템 시각을 바꿔도 경과 시간 계산에 쓸 수 있는 단조 시계입니다. `requestAnimationFrame`은 화면 갱신을 예약합니다. BPM을 바꿀 때는 기존 BPM으로 조작 시점의 위치를 구하고, 그 위치에서 새 BPM을 적용합니다. | [ScoreViewer.tsx 90행](frontend/src/ScoreViewer.tsx#L90) · [playback.ts 39행](frontend/src/playback.ts#L39) · [49행](frontend/src/playback.ts#L49) |
| 반복 범위와 스크롤 | 시작 마디의 시작부터 끝 마디가 끝나는 시점까지를 반복합니다. 프레임이 늦어져도 구간 길이로 나눈 나머지를 쓰면 반복 구간 안의 위치를 구할 수 있습니다. 화면에서는 줄의 마지막 마디를 진행할 때 다음 보표 줄로 조금씩 이동합니다. | [playback.ts 20행](frontend/src/playback.ts#L20) · [39행](frontend/src/playback.ts#L39) · [90행](frontend/src/playback.ts#L90) |
| 실패 시 보기 전용 | 렌더링과 시간 분석의 상태를 따로 관리합니다. 악보를 그렸지만 분석이나 마디 대응에 실패하면 악보는 그대로 보여 주고 시작·반복 컨트롤을 비활성화합니다. 화면 너비가 바뀌면 새 배치로 악보를 그리고 마디 좌표를 다시 구합니다. | [ScoreViewer.tsx 78행](frontend/src/ScoreViewer.tsx#L78) · [171행](frontend/src/ScoreViewer.tsx#L171) · [229행](frontend/src/ScoreViewer.tsx#L229) · [271행](frontend/src/ScoreViewer.tsx#L271) |
| 시간을 기다리지 않는 테스트 | 재생 함수에 현재 시각을 인자로 전달합니다. 테스트에서는 가짜 시각으로 120 BPM의 2초 경계나 반복 끝을 바로 검증할 수 있습니다. | [playback.test.ts 34행](frontend/tests/playback.test.ts#L34) · [77행](frontend/tests/playback.test.ts#L77) |

## API 계약과 지원 범위

- `GET /api/health`는 정상 응답으로 `{"status":"ok"}`를 반환합니다. [main.py 64행](backend/main.py#L64)
- `POST /api/scores/analyze`는 `multipart/form-data`의 `file` 필드로 비압축 MusicXML 파일 하나를 받습니다. 브라우저는 `.mxl`의 내부 악보 XML을 추출해 전송합니다. 파일 상한은 10 MiB입니다. [main.py 69행](backend/main.py#L69) · [compressedScore.ts 25행](frontend/src/compressedScore.ts#L25)
- 성공 응답의 `measureCount`와 `referencePart`는 마디 수와 파트 ID입니다. `measures`에는 0부터 시작하는 기보 순번 `index`, 원본 마디 번호 `label`, 4분음표 단위의 `startQuarter`와 `durationQuarters`, 대응 확인용 `rhythm`이 들어갑니다. 화면에서는 마디를 1부터 셉니다. [score_analysis.py 19행](backend/score_analysis.py#L19)
- 잘못된 입력은 400, 크기 초과는 413, 분석할 수 없는 악보 구조는 422, 서버 내부 오류는 500으로 응답합니다. [main.py 107행](backend/main.py#L107)
- 자동 스크롤은 마디 대응을 확인할 수 있는 단일 파트·스태프의 `score-partwise` 악보를 대상으로 합니다. 동시 타격, 여러 성부, 잇단음표는 리듬이 일치할 때 처리합니다. 다중 파트·스태프, 꾸밈음, 빈 마디 등은 분석 범위 밖이며, 렌더링에 성공하면 보기 전용으로 표시합니다. 진행 순서는 화면에 보이는 마디 순서를 따릅니다. [score_analysis.py 69행](backend/score_analysis.py#L69) · [scoreAnalysis.ts 93행](frontend/src/scoreAnalysis.ts#L93)

## 프로젝트 한계

- **복잡한 악보와 연주 순서** · 단일 파트·스태프의 마디 대응이 확인된 경우 자동 스크롤을 제공합니다. 진행 순서는 기보 순서이며, 반복 기호나 악보 안의 템포 변경을 따라가려면 별도의 연주 순서와 시간표가 필요합니다. [score_analysis.py 69행](backend/score_analysis.py#L69) · [playback.ts 90행](frontend/src/playback.ts#L90)
- **대형 악보 성능** · 악보 전체를 그리고 화면 너비가 바뀌면 다시 렌더링합니다. 마디 수가 많은 악보의 로딩 시간과 메모리 사용량은 아직 계측하지 않았습니다. [ScoreViewer.tsx 220행](frontend/src/ScoreViewer.tsx#L220) · [운영 점검 기록](docs/PHASE_10_OPERATIONS.md#렌더링과-재생-검토)
- **서버 가용성** · 분석 API가 중단되면 새 악보의 자동 스크롤과 반복을 시작할 수 없습니다. OSMD로 표시 가능한 악보는 이때도 보기 전용으로 열 수 있습니다. 현재 API는 단일 EC2에서 운영합니다. [ScoreViewer.tsx 271행](frontend/src/ScoreViewer.tsx#L271) · [운영 복구 범위](docs/PHASE_10_OPERATIONS.md#비용-인증서와-복구-한계)

## 로컬에서 실행

Windows PowerShell에서 저장소 루트를 기준으로 실행합니다. Node.js 24 이상과 Python 3.13을 준비합니다.

**터미널 1 · 백엔드**

```powershell
py -3.13 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
backend/.venv/Scripts/python.exe -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Docker Desktop을 사용한다면 터미널 1의 명령 대신 아래 명령으로 같은 포트에서 백엔드를 실행할 수 있습니다. 실행을 마치면 `Ctrl+C`로 종료합니다.

```powershell
docker build --tag sheet-scroller-backend:local ./backend
docker run --rm --publish 127.0.0.1:8000:8000 sheet-scroller-backend:local
```

**터미널 2 · 프런트엔드**

처음 실행할 때 `frontend/.env.example`을 `frontend/.env.local`로 복사합니다. 이미 환경 파일이 있으면 `VITE_API_BASE_URL=http://127.0.0.1:8000`인지 확인합니다.

```powershell
curl.exe --fail http://127.0.0.1:8000/api/health
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

브라우저에서 `http://127.0.0.1:5173`을 열고 [8마디 샘플 악보](frontend/tests/fixtures/four-four.musicxml)를 불러오면 됩니다.

## 배포와 롤백

Vercel은 `frontend`를 빌드해 게시합니다. 프런트의 `VITE_API_BASE_URL`에는 EC2의 HTTPS API 주소를 지정하고, 백엔드의 `CORS_ORIGINS`에는 Vercel 출처를 허용합니다. CORS는 브라우저가 다른 출처의 API 응답을 읽을 수 있는지를 제어합니다. [vercel.json 1행](frontend/vercel.json#L1) · [배포 설정과 수동 복구 절차](docs/PHASE_10_OPERATIONS.md#배포-경로와-롤백)

GitHub Actions는 백엔드 이미지를 헬스체크한 뒤 커밋 SHA로 태그해 GHCR에 게시합니다. EC2는 해당 이미지를 Docker Compose로 실행합니다. EC2 내부의 배포 검증에 실패하면 스크립트가 직전 이미지와 설정을 복원하고 다시 상태를 확인합니다. 커밋 SHA를 사용하면 어떤 코드로 만든 이미지인지 추적하고 복구할 버전을 지정할 수 있습니다. [backend.yml 17행](.github/workflows/backend.yml#L17) · [rollout.sh 26행](deploy/rollout.sh#L26)

## 검증 결과

| Phase 11 실행 항목 | 결과 |
| --- | --- |
| `npm.cmd --prefix frontend test` | 재생 로직 11개 통과 |
| `npm.cmd --prefix frontend run build` | 통과. OSMD 번들 크기 경고가 남음 |
| `npm.cmd --prefix frontend run lint` | 통과 |
| `backend/.venv/Scripts/python.exe -m unittest discover -s backend/tests -v` | 실행 중인 로컬 API에서 7개 통과. 이번 검증은 `SCORE_TEST_URL=http://127.0.0.1:8011`을 사용 |

이전 Phase에서 수행한 배포 브라우저, Docker, 롤백 검증은 별도 기록에 있습니다. 지원 범위는 위의 현재 구현 기준을 따릅니다. [Phase 9 브라우저 테스트 기록](docs/PHASE_9_TEST_RESULTS.md) · [Phase 10 운영 테스트 기록](docs/PHASE_10_OPERATIONS.md)
