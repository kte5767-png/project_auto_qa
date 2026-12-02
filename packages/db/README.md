# 결과·이력 저장 (`@auto-qa/db`)

검수 실행(run)과 단계 판정(step)을 PostgreSQL에 저장하고, 이력을 읽습니다 (D-007·D-016, 결정 초안 D-053).
캡처 그림은 지금처럼 실행 폴더 파일(BlobStore)에 두고, DB에는 파일 이름만 둡니다.

## 켜기

저장소 루트 `.env`에 `DATABASE_URL`을 넣습니다 (`.env.example` 참고). 비어 있으면 DB를 쓰지 않고 결과는 파일에만 남습니다.

| 경우                   | `DATABASE_URL`                                     | 준비                                                                        |
| ---------------------- | -------------------------------------------------- | --------------------------------------------------------------------------- |
| PostgreSQL 서버 (기본) | `postgresql://autoqa:autoqa@localhost:5432/autoqa` | `pnpm db:up` (Docker, `docker-compose.yml`) 또는 PC에 설치한 PostgreSQL     |
| Docker가 없는 PC       | `pglite:./.data/pglite`                            | 없음. PostgreSQL 엔진을 WebAssembly로 내장한 PGlite가 `.data/pglite`에 저장 |

- **이 PC 안 DB만** 받습니다 (`localhost`·`127.x`·`::1`·유닉스 소켓). TC 문구·판정 설명이 들어가므로 다른 PC의 DB 주소는 거절합니다 (회사 자료 외부 반출 금지, D-026과 같은 원칙).
- 표는 처음 연결할 때 만들어집니다 (`migrations.ts`, `schema_migrations`에 적용 기록).

```bash
pnpm db:status                 # 연결 확인, 저장된 실행·단계 수
pnpm db:migrate                # 표 만들기 (웹 화면도 켤 때 알아서 함)
pnpm db:import [out 폴더]       # 명령줄로 돌린 실행(spikes/p0-8-e2e/out/tc-*)을 DB에 넣기
```

## 무엇이 저장되나

- `runs`: 실행 폴더 이름(id), TC 파일 이름·경로, 앱 주소, 대상(브라우저·TV), 시작한 곳(웹·명령줄), 상태(실행 중·완료·중지됨), 시작·끝 시각, 종료 코드, 계획한 단계, 사람 판정 비교(`--truth`로 실행했을 때)
- `run_steps`: 단계(시트!행)마다 판정(P/F/확인 필요/미실행), Issue Detail 설명, 근거, 막힌 곳 층(화면 진입·요소 연결·판정 등), 시간, 캡처 파일 이름, 조건별 판정·리모컨 경로(jsonb)

## 누가 저장하나

- **웹 화면** (`apps/web/server/db.ts`): 검수를 시작하면 '실행 중'으로, 끝나면(정상·중지·오류) 그 실행 폴더의 `result.json`·`progress.json`을 읽어 단계까지 저장합니다. 목록·이력을 볼 때 명령줄로 돌린 실행 폴더도 맞춰 넣습니다.
- **명령줄**: `pnpm db:import`.
- DB가 꺼져 있거나 연결이 안 되면 검수와 결과 파일은 그대로 되고, 웹 화면에 "DB 연결 안 됨"이 보입니다. 10초 뒤 다시 연결합니다.

## 읽기 (`ResultStore`)

`listRuns`(실행별 판정 수·시트·층별 수·정확도), `getRun`(결과 화면), `stepHistory`(한 단계의 실행별 판정), `compareWithPrevious`(단계마다 같은 단계를 가진 바로 앞의 끝난 실행과 비교), `stats`.

## 테스트

`store.test.ts`는 같은 테스트를 **내장 PostgreSQL(PGlite, 늘)** 과 **PostgreSQL 서버(`TEST_DATABASE_URL`이 있을 때)** 에서 돌립니다. CI는 PostgreSQL 17 서비스로 돌립니다. 서버 쪽은 이름에 `test`가 든 DB만 쓰고 시작할 때 표를 비웁니다.
