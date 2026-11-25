# Phase 10 운영 점검

2026-11-25 · 기존 Vercel·EC2 서비스 및 로컬 작업본 기준

## 검증 결과

| 대상 | 실행 및 결과 |
| --- | --- |
| 프런트엔드 | `npm.cmd --prefix frontend run build`, `run lint`, `test` 통과. 재생 로직 11개 통과. 지연 로드되는 OSMD 청크는 1,454 kB(gzip 381 kB)로 Vite 크기 경고가 남는다. |
| 로컬 백엔드 | Uvicorn을 127.0.0.1:8000에서 실행한 뒤 `backend/.venv/Scripts/python.exe -m unittest discover -s backend/tests -v` 6개 통과. `pip check` 통과. |
| 로컬 Docker | Docker Desktop 시작 후 Engine 28.1.1 연결 확인. `docker build --tag sheet-scroller-backend:local ./backend` 통과. 이미지를 컨테이너로 실행해 `healthy` 상태와 HTTP API 테스트 6개를 확인했다. |
| 배포된 백엔드 | `SCORE_TEST_URL`에 Actions의 공개 API 주소를 지정하고 같은 HTTP 테스트 6개 통과. 정상 4/4·3/4·6/8·못갖춘마디, 정확히 10 MiB인 파일과 그보다 큰 파일·스트림, 잘못된 입력의 오류 계약을 확인했다. |
| 배포된 브라우저 | Edge 헤드리스에서 `SCORE_APP_URL=https://sheet-scroller.vercel.app`로 `node frontend/tests/phase9-browser.mjs` 실행. 수용 시나리오 1~10 및 분석·렌더링 독립 실패 통과. |
| HTTPS와 CORS | EC2 HTTP는 HTTPS로 308 리다이렉트. 신뢰 체인과 IP SAN이 검증된 HTTPS에서 `/api/health` 200. Vercel 출처의 분석 preflight는 200과 정확한 허용 출처를 반환했고, 다른 출처는 400을 반환했다. |
| 배포 스크립트 | `bash -n deploy/rollout.sh` 및 `docker compose --env-file deploy/.env.example -f deploy/compose.yaml config --quiet` 통과. 임시 디렉터리에서 Docker와 HTTPS 응답을 대역으로 바꿔 정상 배포, 배포 실패 후 복구, 복구 후 HTTPS 검사 실패를 확인했다. 실패한 배포는 복구 성공 여부와 관계없이 실패 코드로 끝난다. |

## 배포 경로와 롤백

- Vercel 프로젝트 루트는 `frontend`다. `npm ci`와 `npm run build`를 실행하고 `dist`를 게시한다. `frontend/vercel.json`의 변경 감지 명령은 이전 Vercel SHA가 있고 프런트엔드 경로에 변경이 없을 때 빌드를 건너뛴다. 환경 변수 변경은 새 빌드에서 적용된다. 분석 API 주소를 변경하면 `VITE_API_BASE_URL`을 확인하고, 프런트엔드 출처가 바뀌면 EC2의 `CORS_ORIGINS`도 맞춘다.
- 백엔드 워크플로는 `main`의 `backend/**`, `deploy/**`, 워크플로 변경에 반응한다. 이미지 내부 API가 응답하면 GHCR에 SHA 태그로 게시하고, OIDC로 AWS에 접속해 SSM을 통해 EC2에서 적용한다. 조회한 최근 배포는 [성공한 실행](https://github.com/GihwanPark/sheet_scroller/actions/runs/45399174937)이다. [과거 실패 실행](https://github.com/GihwanPark/sheet_scroller/actions/runs/45162683493)은 이미지 빌드 후 초기 health 요청에서 연결이 재설정되어 게시 단계 이전에 종료됐다. 현재 워크플로는 시작 중 health 응답을 최대 15회 확인하고 최종 실패 시 컨테이너 로그를 출력한다.
- GHCR 게시 전 실패하면 빌드·컨테이너 로그를 확인한다. EC2 갱신 단계가 실패하면 Actions의 SSM 결과에서 이전 배포의 HTTPS 검사 성공 또는 롤백 실패 메시지를 확인한다. 외부 health 검사만 실패한 경우 EC2의 로컬 검사를 이미 통과한 상태이므로, 먼저 HTTPS·DNS/IP·보안 그룹과 SSM에서 확인한 컨테이너 상태를 대조한다. 이 외부 검사는 EC2 스크립트 종료 후 실행된다.
- 수동 복구가 필요하면 SSM 세션에서 `/opt/sheet-scroller`로 이동해 마지막 정상 Actions 실행의 SHA 이미지와 같은 커밋의 Compose·Caddy 설정을 적용한다. 기존 환경 설정과 Caddy 볼륨을 보존한다. `docker compose config --quiet`, `docker compose pull backend`, `docker compose up -d --wait`를 실행하고 Caddy를 다시 로드한다. 외부 HTTPS health, 분석 업로드, 브라우저 재생을 확인한다. 프런트엔드 단독 장애는 Vercel 배포 목록에서 정상 배포를 다시 프로덕션으로 지정하고 같은 브라우저 흐름을 확인한다.

## 보안, 로그와 파일 수명

- 저장소 구성은 Caddy에만 TCP 80·443을 게시한다. FastAPI 8000은 Compose 내부 연결에 사용한다. 운영 보안 그룹의 목표는 TCP 80·443 인바운드와 SSM 운영 접속이다. 실제 규칙, IMDSv2, EBS 암호화는 EC2 계정에서 확인한다.
- 장애 시 SSM 세션에서 `docker compose ps` 및 `docker compose logs --since 30m --tail 200 backend caddy`로 상태와 최근 메시지를 확인한다. FastAPI의 분석 오류 로그에는 예외 타입만 남긴다. 정상 요청의 접근 로그는 Docker의 로그 설정에 따라 보존되므로 호스트에서 로그 드라이버·회전·디스크 사용량을 확인한다. 운영 로그와 Actions 기록에 업로드 원문이나 파일명을 넣지 않는다.
- 업로드 파일은 최대 10 MiB다. multipart 본문의 별도 바이트 상한은 10 MiB + 16 KiB이고, 파일은 한 개를 받는다. 분석 전에 multipart 임시 파일을 닫고 분석 요청 뒤 파일·결과를 영구 저장하지 않는다. 요청 제한은 본문 크기에 적용되며 동시 분석량이나 분석 CPU 시간의 상한은 별도 운영 과제다. 브라우저의 분석 대기 제한은 15초다.
- 적용 버전은 OSMD 2.3.1, React 19.3.1, Vite 8.3.8, FastAPI 0.165.0, Starlette 1.10.0, Uvicorn 0.54.0, music21 10.5.2, python-multipart 0.0.34다. 프런트엔드는 lockfile을, 백엔드는 직접 의존성 버전 고정을 사용한다. 백엔드 전이 의존성 및 컨테이너 베이스 태그는 빌드 시점에 달라질 수 있다. 버전을 변경할 때는 다시 빌드하고 API와 브라우저 수용 테스트를 실행한다. [OSMD 릴리스](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay/releases/tag/2.3.1)

## 렌더링과 재생 검토

OSMD는 파일 로드와 너비 변경 때 악보를 그린다. 리사이즈 이벤트는 프레임 단위로 모아서 처리하고, 다시 그린 뒤 마디 대응과 좌표를 다시 계산한다. 재생 프레임은 `performance.now()`로 위치를 구해 스크롤을 갱신하며, 마디가 바뀔 때 React 상태를 갱신한다. 파일 교체나 컴포넌트 해제 시 분석 요청, 재생·리사이즈 프레임, ResizeObserver, OSMD 인스턴스를 정리한다. 이 Phase는 반응형 동작을 재검증했다. 대형 악보의 렌더링 시간과 메모리 사용량은 계측하지 않았다.

## 비용, 인증서와 복구 한계

- 비용은 서울 리전의 EC2 실행 시간, EBS 프로비저닝 용량과 추가 옵션, 공인 IPv4 보유 시간으로 나뉜다. 공인 IPv4 기본 단가는 사용 중·유휴 모두 시간당 USD 0.005로 30일 계속 보유 시 주소당 USD 3.60이다. EC2를 정지해도 유지한 EBS와 할당 상태의 Elastic IP에는 비용이 남는다. 실청구 금액은 계정에서 확인한다. [EC2](https://aws.amazon.com/ec2/pricing/on-demand/) · [EBS](https://aws.amazon.com/ebs/pricing/) · [공인 IPv4](https://aws.amazon.com/vpc/pricing/)
- Caddy가 관리하는 Let's Encrypt `shortlived` 인증서는 유효 기간이 160시간이다. 점검 시 서비스가 제공한 인증서는 2026-11-30 13:19 KST 만료 예정이었다. 갱신 확인 시 Caddy 로그와 외부 TLS 만료일을 확인하고, 갱신 장애가 발생하면 공인 IP·인바운드·ACME 연결과 `caddy_data` 볼륨 상태를 확인한다. [Let's Encrypt 단기 인증서](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability)
- OS 보안 업데이트는 AMI의 패키지 관리자 또는 SSM으로 적용하고 재부팅 후 Compose 상태와 공개 API를 확인한다. 단일 EC2가 복구 불가하면 기존 Elastic IP를 재연결할 수 있는 호스트에 SSM과 Compose를 구성한 뒤 정상 이미지 SHA와 설정으로 복구한다. 기존 인증서 볼륨을 복원할 수 없으면 Caddy가 새 인증서를 발급해야 한다. 업로드 파일과 분석 결과를 서버 백업에서 복구할 수 없으므로 사용자는 로컬 원본을 다시 연다.
- 지원되는 MusicXML 구조와 보기 전용 조건은 [Phase 9 지원 한계](PHASE_9_TEST_RESULTS.md#지원-한계)를 따른다.

## AWS 콘솔에서 확인할 항목

1. 서울 리전(`ap-northeast-2`)의 **EC2 → Instances**에서 `Project=sheet-scroller` 인스턴스를 선택한다. **Security** 탭에서 연결된 모든 보안 그룹의 인바운드 규칙을 확인한다. 현재 설계에서 공개하는 포트는 TCP 80과 443이고, 운영 접속은 Session Manager를 사용한다. TCP 22·8000 또는 전체 포트 허용 규칙이 있는지 함께 본다. **Details**에서 IMDSv2가 `Required`인지, **Storage**에서 루트 볼륨 ID를 연 뒤 해당 EBS 볼륨이 `Encrypted`인지 확인한다.
2. 인스턴스의 **Connect → Session Manager → Connect**로 접속해 아래 조회 명령을 실행한다. 백엔드가 `healthy`이고 Caddy가 실행 중인지 확인한다. Caddy 로그에서 인증서 발급·갱신 성공과 반복 오류를 확인한다. 최근 7일 로그에 기록이 없으면 갱신 이력은 미확인으로 남긴다. Amazon Linux 2023이면 `dnf check-release-update`로 더 최신 릴리스가 있는지 조회한다.

   ```bash
   cd /opt/sheet-scroller
   sudo docker compose ps
   sudo docker compose logs --since 30m --tail 100 backend
   sudo docker compose logs --since 168h --tail 200 caddy
   cat /etc/os-release
   ```

3. **Billing and Cost Management → Cost Explorer**에서 이번 달을 선택하고 `Unblended cost`를 `Usage type`으로 그룹화한다. 서울 리전의 인스턴스 사용량, EBS 볼륨 사용량, 공인 IPv4 사용량을 확인한다. 이번 달 수치는 진행 중인 비용이다.

## 미확인

`main`의 Phase 10 커밋 `8bf25f8`에 대한 [백엔드 배포 실행](https://github.com/GihwanPark/sheet_scroller/actions/runs/45573807518)은 성공했다. 이 실행에서 새 스크립트로 EC2에 배포했고 외부 HTTPS 검사도 통과했다. 실패 시 이전 설정을 복구하는 분기는 로컬 모의 테스트로 검증했다. 운영 EC2에서 실패와 복구를 재현하는 검증은 남아 있다. AWS CLI에 활성 자격 증명이 없어 보안 그룹 실설정, 호스트 로그·보안 업데이트 상태, 인증서 갱신 이력과 실청구를 확인하지 못했다.
