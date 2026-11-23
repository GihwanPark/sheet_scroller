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
