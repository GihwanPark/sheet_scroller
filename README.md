# 드럼 악보 자동 스크롤

## 백엔드 Docker 실행

저장소 루트에서 Docker Desktop의 Linux 엔진을 시작한 뒤 다음 명령을 실행한다.

```powershell
docker build --tag sheet-scroller-backend:local ./backend
docker run --detach --rm --name sheet-scroller-backend --publish 127.0.0.1:8000:8000 sheet-scroller-backend:local
curl.exe --fail --include http://127.0.0.1:8000/api/health
docker stop sheet-scroller-backend
```

서버 시작 후 `GET /api/health`의 정상 응답은 HTTP 200과 `{"status":"ok"}`다. 이미지 안의 FastAPI는 비루트 사용자로 실행하며, 위 명령은 호스트의 로컬 주소에만 포트를 연다.

베이스 이미지는 Python 3.13 및 Debian Bookworm 계열을 사용한다. Python 패치 버전과 간접 의존성은 빌드 시점에 달라질 수 있다. 직접 의존성은 `backend/requirements.txt`에서 `==`로 고정하고 변경 시 이미지를 다시 빌드해 health를 확인한다.

## 악보 분석 API 검증

백엔드를 실행한 뒤 저장소 루트에서 호출한다. Docker 또는 EC2에서 검증할 때는 같은 경로에 해당 서버의 주소를 사용한다.

```powershell
curl.exe --fail-with-body -F "file=@frontend/tests/fixtures/four-four.musicxml" http://127.0.0.1:8000/api/scores/analyze
backend/.venv/Scripts/python.exe -m unittest discover -s backend/tests -v
```

HTTP 테스트는 실행 중인 서버에 요청한다. 기본 주소 외의 서버를 테스트할 때는 먼저 PowerShell에서 `$env:SCORE_TEST_URL`에 해당 주소를 지정한다.

## Vercel 배포

GitHub 저장소를 연결하고 프로젝트의 Root Directory를 `frontend`로 지정한다. Vite 프리셋, `npm ci`, `npm run build`, 출력 디렉터리 `dist`는 `frontend/vercel.json`에서 관리한다.

같은 브랜치에서 마지막으로 성공한 배포 이후 `frontend/`에 변경이 없으면 빌드를 건너뛴다. 루트 문서와 백엔드 변경도 이 기준을 따른다. 첫 배포나 비교할 Git SHA가 없는 경우에는 빌드한다.

`VITE_API_BASE_URL`에 API의 HTTPS 주소를 지정하고 프런트엔드를 다시 배포한다. 값이 비어 있으면 화면에 주소 미설정 상태가 표시된다. 백엔드의 `CORS_ORIGINS`에는 허용할 프런트엔드 주소를 쉼표로 구분해 지정한다. 예를 들어 프로덕션 Vercel URL을 경로와 끝 슬래시 없이 입력한다.

로컬에서 확인하려면 `frontend/.env.example`을 같은 디렉터리의 `.env.local`로 복사한 뒤 백엔드를 실행하고 `frontend/`에서 `npm run dev`를 실행한다.

## EC2 백엔드 배포

서울 리전의 단일 EC2에서 Docker Compose로 백엔드와 Caddy를 실행한다. 운영 접속에는 AWS Systems Manager를 사용하며 보안 그룹 인바운드는 TCP 80과 443만 연다. EC2에는 IMDSv2를 요구하고 루트 디스크는 암호화한다.

EC2의 배포 디렉터리에 `deploy/compose.yaml`과 `deploy/Caddyfile`을 두고, `deploy/.env.example`을 참고해 같은 디렉터리에 `.env`를 작성한다. `BACKEND_IMAGE`에 GHCR의 커밋 SHA 태그, `API_HOST`에 고정 공인 IPv4 또는 해당 IP를 가리키는 DNS 이름, `CORS_ORIGINS`에 Vercel의 프로덕션 출처를 지정한다. 비공개 이미지는 EC2에 GHCR 읽기 권한이 필요하다.

```bash
docker compose config --quiet
docker compose pull
docker compose up -d --wait
docker compose ps
```

Caddy는 Let's Encrypt의 `shortlived` 인증서를 발급하고 갱신한다. 인증서 상태를 보존하도록 `caddy_data` 볼륨을 유지한다. 외부에서 `https://<API_HOST>/api/health`가 신뢰 가능한 TLS로 HTTP 200을 반환하는지 확인한 뒤, Vercel의 `VITE_API_BASE_URL`에 `https://<API_HOST>`를 지정하고 다시 배포한다.

### GitHub Actions 배포

GHCR 패키지의 **Manage Actions access**에서 이 저장소에 **Write** 권한을 준다. AWS IAM에 GitHub OIDC 공급자(`https://token.actions.githubusercontent.com`, 대상 `sts.amazonaws.com`)를 등록하고, [신뢰 정책](docs/iam/github-deploy-trust.json)과 [권한 정책](docs/iam/github-deploy-permissions.json)을 적용한 `sheet-scroller-github-deploy` 역할을 만든다. 저장소의 Actions 변수 `AWS_DEPLOY_ROLE_ARN`, `EC2_INSTANCE_ID`, `API_BASE_URL`은 해당 역할과 EC2 배포 대상을 가리킨다.

`main`의 백엔드 또는 배포 파일이 바뀌면 워크플로가 헬스체크를 거친 이미지를 GHCR에 커밋 SHA로 게시한다. 이어서 SSM으로 EC2의 Compose 배포를 갱신하고 HTTPS health를 확인한다. EC2에서 배포 검증에 실패하면 직전 이미지와 설정 파일을 복원한다.

## 프런트엔드 템플릿

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
