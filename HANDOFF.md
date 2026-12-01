# 인수인계 (다음 작업자용)

이 저장소는 여러 AI가 번갈아 작업합니다. 작업을 시작하기 전에 이 파일을 읽고, 끝낼 때 맨 아래 "작업 기록"에 한 줄을 남기고 이 파일을 고쳐 주세요.
기준 시각: 2026-12-02 03:20 KST · 브랜치 `feat/settings-family-entry` (그 전 PR #36~#40은 main에 머지됨, #34 닫음) · 작성: Claude

## 1. 무엇을 만드는가 (고정 기획 D-044 — 사용자 승인 없이 바꾸지 않음)

- 웹 기술 TV 앱(LG TravelPlus, React+Enact)을 **TC 엑셀 기준**으로 리모컨 키로 조작해 자동 검수하고, 결과를 **고객 TC 원본 양식 그대로**(P/F 드롭다운 값 + Issue Detail, 열 추가 금지, 쓰기 전 백업) 기록한다.
- TC = 판정 기준. UX 시나리오(화면설계서) = 화면 구성·요소 대략 위치·진입 경로(길 찾기)용, 판정 기준 아님. GUI = TC 실행과 분리된 별도 디자인 비교(나중).
- 애매하면 `Passed` + `[확인 필요]` + 이유. AI 혼자 Pass를 확정하지 않는다 (틀린 Pass 금지).
- 정확도는 ① 화면 진입 ② 콜아웃↔앱 요소 연결 ③ 판정을 따로 잰다.

**원칙**: 판정은 결정적 코드, AI는 보조. AI는 로컬 LLM(Ollama)만. 회사 자료(TC·화면설계서·Figma·앱 소스)를 외부 AI·외부 도구로 보내지 않는다. 화면설계서 해석·요소 연결은 사람이 손으로 적지 않고 제품(코드·로컬 LLM)이 한다. 예시 화면(검색)에 맞춘 규칙 금지, 앱마다 다른 것은 프로필로. 고정 sleep 금지(안정화 대기), 수치는 설정으로. 방향을 바꿔야 하면 코드보다 먼저 사용자에게 이유·대안을 묻는다. 자세한 규칙은 `CLAUDE.md`.

**화면설계서 원문 취급 (D-050 초안, 사용자 선택)**: 화면설계서 원문은 PC 밖(채팅·커밋·PR)으로 내보내지 않는다. 콘솔·보고에는 `maskText`로 가린 문형과 번호만 쓴다. 회사 자료·프로필은 `*.local.json`, `out/`로만 두고 커밋하지 않는다.

## 2. 지금 목표와 진척

목표(사용자 지시): **Search 시트 23단계에서 원본 QA와 같은 판정 80% 이상(23개 전체 기준)** + 일부러 틀린 TC에서 Fail 검출, 그다음 다른 시트로 범용성 확인. 다음 주 실제 TV(webOS) 시연(`--device`)도 고려.

| 실행                                                               | 원본 QA와 같은 판정          | 비고                                                                      |
| ------------------------------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------- |
| 손 프로필 profile-d (11-27)                                        | 16/23                        | 사람이 적은 연결 (정답용으로만 씀)                                        |
| 자동 프로필, 부분 화면설계서 `spec/` (11-27)                       | 14/23                        | PR #34 시점                                                               |
| 자동 프로필, 부분 화면설계서 (12-01, 62d1c23)                      | **16/23**, 틀린 Pass 0       | 격자 규칙으로 Search!39·45 Pass                                           |
| 자동 프로필, 전체 UX 내보내기 `ux/` (12-01, ec9e359)               | 14/23, 틀린 Pass 0           | Search!68 새로 Pass. Search!65·67·23이 새로 어긋남 (아래 4번)             |
| 자동 프로필, 전체 UX 내보내기 `ux/` (12-01, f9e2d21)               | 16/23, 틀린 Pass 0           | Search!65·66·67 다시 Pass (입력란 회귀 해결)                              |
| 자동 프로필, 전체 UX 내보내기 `ux/` (12-01, TC 글 규칙)            | 17/23, 틀린 Pass 0           | Search!23 Pass (`tcWords.ts`). 틀린 TC 검출 16/16                         |
| 자동 프로필, 전체 UX 내보내기 `ux/` (12-02, 단계 데이터·예외 항목) | **19/23 (83%)**, 틀린 Pass 0 | Search!46·47 Pass (검색어 `inche`). 틀린 TC 검출 17/17. **목표 80% 넘음** |

남은 불일치(전체 UX 기준): 3(VKB 정책, TV) · 7(4.1.1 자동 완성, TV) · 24(사용자 판단: TC와 앱이 달라 Fail이 맞음 → 원본 QA와는 항상 불일치) · 34(사용자 판단: TV에서 정할 때까지 Fail). 남은 넷 모두 사용자가 정했거나 TV 전용이라 브라우저에서는 더 올릴 것이 없음.
다음 목표: 다른 시트로 범용성 확인 (아래 4번).

**다른 시트 (범용성)** — 시트별 자동 판정 단계(사람 P/F 있는 것)와 원본 QA와 같은 판정:

| 시트 (장)                                              | 같은 판정      | 틀린 Pass | 틀린 Fail | 비고                                                                                                                                                                                                     |
| ------------------------------------------------------ | -------------- | --------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings (7), 자동 프로필 `--screen 7` 처음 (12-02)    | 0 (화면 0개)   | 0         | 0         | 이동 지도로 7장에 들어가는 선이 없음                                                                                                                                                                     |
| Settings (7), 메뉴 진입·탭·이전 페이지·라벨 줄 (12-02) | 5/16 (31%)     | 0         | 0         | PR #40                                                                                                                                                                                                   |
| Settings (7), 가족 조건을 바탕 화면에서 (12-02)        | **6/16 (38%)** | 0         | 0         | 31 Pass. 23(확인 전 입력 상태 — 브라우저에서 유지 안 됨, TV), 25(목록 연결 못 함), 30(▼ 뒤 포커스 사라짐 → 확인 필요), "포커스/선택 시 우측에 … 정보 제공" 3단계, 2(콜아웃 없는 단계), 5·61, 19(VKB, TV) |

시트 크기 (자동 단계 수): Home 171, My Luggage 67, Destinations 52, Policy 43, Video Player 29, Search 23, Settings 23, General 18, Account 5, Exit App 2. Autoplay(Settings!33~47)는 TC에 화면설계서 참조가 없어 선택되지 않음.

## 3. 이번에 한 것

브랜치 `feat/settings-family-entry` (Settings 7.3.x):

- 가족 조건 이동의 앞 화면에 입력란이 없으면 바탕 화면(같은 콜아웃의 가족 조건 없는 이동이 가는 화면)의 입력란에서 만든다 (`familyBase`), "검색 완료" = 넣고 확인. "검색어 입력"(확인 전)은 브라우저에서 유지되지 않아 만들지 않음(TV)
- 가족 화면의 애매한 콜아웃은 바탕 화면에 없던 후보로 (`preferNew`), 확인 없이 넣은 뒤 앱 반응 기다리기 (`timing.typingResponseMs`), "이전 페이지"는 같은 패널을 건너뜀 (`previousPage`), 키 뒤 포커스가 사라지면 확인 필요

브랜치 `feat/settings-sheet` (Settings 시트로 범용성 확인, PR #40 머지):

- 메뉴로 들어가는 장: TC "GNB -> Settings 버튼 선택 시" + 씨앗 GNB 경로 → 7.1 진입 (`menuEntry.ts`), 탭 화면(7.3·7.5·7.6)은 메뉴 화면에서 같은 글자의 포커스 요소로, 그 뒤는 이동 지도대로 (`extendPlan`)
- "이전 페이지로 이동" = 앞 화면(from), "3-1)스크롤에 포커스 된 상태에서" 하위 묶음은 다른 요소의 키(`focusSubject`, 묶음 제목 "N-M)" 인식), 다른 화면 이름을 부른 키 대상은 포커스한 요소 글자로만 Pass, 라벨 줄의 조작 요소(`labelControl`)
- Search 회귀 없음: 자동 프로필 다시 만들어도 이전과 차이 0

브랜치 `feat/flight-card-exception` (Search!46·47):

- 단계마다 다른 테스트 데이터: `testData`의 `이름@화면#콜아웃`이 그 단계에서만 이름을 대신함 (`stepData.ts`). 데이터가 다르면 같은 화면이어도 다시 들어감. 씨앗 `Downloads\profile-d.local.json`에 `query@4.5#3-1`·`query@4.5#4` = `inche` 추가(백업 `profile-d.local.before-stepdata.json`)
- 목록 예외 항목 "(3-1)": 목록 콜아웃 3 + TC 자리표시 제목 `{City} Flight Deals` → 그 글자를 가진 항목 (손 연결 없음). 화면 밖이면 키로 찾아감. 제목은 문형 맞추기, "좌상단 … 미노출"은 다른 항목 모서리와 비교 (`packages/focus/src/corner.ts`, ES2017)
- "맨 위로" 버튼: 자동 프로필에서 그 콜아웃의 데이터(`inche`)로 다시 들어가 찾음. 다시 찾기 루프가 포커스 이름이 같으면 멈추던 버그 수정(실제 요소·위치로 비교). 실행 때는 그려지지 않은 목표를 추정 길보다 먼저 위치 쪽으로 찾아감, `timing.revealStallKeys`(2)
- 기본 포커스 판정은 TC 먼저 (`tcEntryFocus`: Search!45 "좌측 첫 번째 항목에 포커스되어 제공"), 겹친 콜아웃의 키 확인은 단계 콜아웃·가장 안쪽 (`focusedCallout`)
- 새 자동 프로필 `out/auto-2026-12-01T14-33-26`(이전 것과 차이는 4.5 ④ 하나), 실행 `out/tc-2026-12-01T14-51-56`(19/23), 틀린 TC `TC_test38-mut` 17/17. lint·typecheck·test 646개 통과

브랜치 `feat/review-guide-report` (사용자 결정 2026-12-01, 결정로그에 옮겨 적을 것 — 가번호 D-052 초안):

- **확인 필요 = 캡처 + 이유 + 자동 QA가 확인한 방법.** 웹 결과 화면에서 사람이 예/아니요(통과/실패 확정)를 고르던 버튼을 없애고, 단계마다 캡처(도착 순간·OK 전후)와 이유·확인한 방법(리모컨 경로, 조건별 수단·결과)·직접 확인 방법을 보여 준다 (`apps/web/src/review.ts`). 판정은 바꾸지 않고 AI도 쓰지 않는다.
- **마지막 내려받기 2개 (기획 그대로)**: 결과 TC 엑셀(원본 양식) + 결과 보고서 zip(`결과보고서.html` + `captures/`, `apps/web/server/report.ts`, `GET /api/runs/:id/report`). 23단계 실행 기준 약 25MB.
- 사용자가 준 항공권 검색어: **`inche`** (결과 58개, 23번째 "Incheon Flight Deals"). 결과가 적어 Search!47(맨 위로 버튼)에도 쓸 수 있어 보임 — 다음 작업

브랜치 `feat/tc-words-arrival`:

- 나타남 문장("선택 시 - … 메뉴 제공")이 화면 이름 대신 그 화면에 있는 것을 부르면, 그 말을 자기 TC 단계에 쓰는 화면이 (지금 화면 말고) 하나뿐일 때 도착 화면으로 봄 (`spikes/p0-8-e2e/tcWords.ts`, `tc.ts`의 OK 판정). 4.4는 화면설계서 이름이 영문 하나뿐이고 이동 지도에 4.2 ⑤→4.4 선도 없어, 화면설계서 제목을 이름에 넣는 원래 안(이미 들어 있었음)으로는 안 풀렸음
- lint·typecheck·test(623개) 통과. 틀린 TC 검출 16/16·놓침 0 (key·count·exact-text). 단, 바꾸기 종류에 "도착 화면"이 없어 이 규칙의 Fail 쪽은 단위 테스트로만 확인

이전 브랜치 `claude/project-thread-ja1888` (PR #36, main에 머지):

- `62d1c23` 가상 격자의 줄 → 격자 전체(`@auto-qa/planner` `gridOfRows`), 전체 UX 내보내기에서 같은 장 화면 우선·바탕 제목이 기본 화면(`buildScreenGraph`), 글자 수 초과 진입(`@over-limit:N`), 같은 진입 중복 방지
- `a53cb52` 스크롤해야 보이는 콜아웃 다시 찾기(`reveal.ts`), 글자 수 상한을 TC 기대 결과에서, 자동 프로필은 TC 장(`--screen`)만 들어감(`limitPlan`)
- `ec9e359` 같은 이름 콜아웃은 같은 요소로(`borrowSameName`, 4.8 ② 추천 키워드), 화면 밖 목업은 새로 나타난 항목을 가로 위치로, 못 찾으면 고르지 않음
- `f9e2d21` 입력란 조건의 넣는 글자를 테스트 검색어(`testData.query`)로, 확정 뒤에도 입력란이 편집 중이면 Fail 대신 확인 필요 (실제 앱에서 확인함)
- README(`spikes/p0-8-e2e/README.md`)의 `--link`·`--graph`·`--auto` 절에 규칙을 적어 둠

## 4. 바로 다음 할 일 (순서대로)

1. ~~입력란 회귀(Search!65·67)~~ 완료 (12-01): 3/3 Pass.
2. ~~Search!23 (4.4 화면 이름)~~ 완료 (12-01): TC 글 규칙으로 Pass. 남은 것: 4.4 ① "Search Option"과 4.2 ⑤ "Search Option 메뉴"가 TC 키 문장 "Option 버튼"에서 겹침 (Search!34 이유 문장에만 영향).
3. ~~Search!47 맨 위로 버튼~~ 완료 (12-02, `inche`로 Pass). 아래는 원래 메모. 버튼: 실험 결과 버튼(`go-top-button`)은 **결과 목록 끝까지 내려야** 나타난다. 테스트 검색어 "b"는 12,676건이라 끝에 못 간다. "jeju"는 ▼ 39번째에 나타남. 사용자에게 "목록 끝까지 갈 수 있는 검색어를 testData에 하나 더 둘지" 물어 둔 상태(답 대기). "b"를 바꾸면 Search!39(카테고리 순서)가 깨진다. 4.2 ⑥(Search!24)도 같은 문제로 못 이음.
4. ~~Search!46 항공권 카드~~ 완료 (12-02, 3개 조건 Pass). 남은 것: 썸네일 "배경색 브랜드 컬러·정중앙 로고(화이트)"는 지금 "보이는지"만 봄 — 배경 단색·가운데 위치는 코드로 볼 수 있음(다음에), 흰색 로고는 픽셀이라 확인 필요 대상.
5. ~~흔들리는 판정~~ 해결 (12-02, 브랜치 `fix/motion-start-stable`): Search!31 Marquee 시작 시점이 흔들린 원인은 포커스가 언제 들어왔는지 모르는 채 잰 것(이미 2초가 지나 움직이는 중이면 확인 필요, 아니면 Pass). 포커스를 새로 넣고 재니 앱의 Marquee는 **포커스 약 0.7초 뒤** 시작 (TC는 2초) → 늘 확인 필요로 일정해짐. 이전의 Pass는 잘못 잰 것이었음. Search 일치율은 18/23으로 일정 (원본 QA는 Pass — 사람 눈으로 시간을 재지 않은 듯, TV에서 시간 확인 필요).
6. **다음: 다른 시트로 범용성 확인.** Search가 80%를 넘었으므로 TC의 다른 시트(장)를 `--screen`으로 골라 자동 프로필 → 실행 → 일치율. 예시 화면(검색)에 맞춘 규칙이 섞였는지 여기서 드러남.
7. 틀린 TC(Fail 검출): 12-02 17/17 검출. 다음엔 바꾸기 종류에 "도착 화면 이름 바꾸기"를 더하면 TC 글 규칙의 Fail 쪽도 실제로 잴 수 있음.
8. ~~PR 정리~~ 완료: #34 닫음, #36·#37·#38 머지. `gh`는 `C:\Program Files\GitHub CLI\gh.exe`에 설치·로그인됨 (Git Bash PATH엔 없을 수 있어 `"/c/Program Files/GitHub CLI/gh.exe"`로). 사용자 지시(2026-12-01): "묻지 말고 계속 개발, 스스로 머지. 다만 퇴보하거나 기획에서 벗어나지 말 것" → 머지 전 일치율·틀린 Pass 0·틀린 TC 검출을 재고, 떨어지면 머지하지 않음.
9. 결정로그: 프로젝트 파일 `결정로그-초안/2026-11-27-손매핑없이.md`(가번호 D-047~D-051)에 규칙들(격자의 줄, 같은 장 우선·바탕 제목, 글자 수 초과 진입, 스크롤 다시 찾기·같은 이름 빌리기, TC 글로 도착 화면, 단계 데이터 `이름@화면#콜아웃`, 목록 예외 항목·모서리 비교, 기본 포커스 TC 먼저)과 D-052 초안(확인 필요 안내·결과 보고서)을 덧붙여야 함 — claude.ai 프로젝트 파일이라 사용자가 옮겨 적음.

## 5. 환경 (사용자 PC, Windows)

- 폴더: `C:\Users\twin\Documents\project_auto_qa` = **시연 폴더(8093)** — 코드 갱신·브랜치 전환 금지. 개발·실행은 `project_auto_qa-link`(이 브랜치), 개발용 웹 UI는 `project_auto_qa-dev`(8094).
- Node: fnm. QA 도구는 Node 22 (`fnm use 22`, Git Bash에서는 `export PATH="$APPDATA/fnm/node-versions/v22.23.5/installation:$PATH"`). 대상 앱은 Node 16.
- 대상 앱: `C:\travelplus_app\lg_travel_service_app`에서 `npm run serve`(Node 16) → http://localhost:8091. 백엔드·DB는 외부.
- 자료(커밋 안 함): TC 원본 `Downloads\TravelPlus_앱_TC_v2.0.3.xlsx`(실행할 땐 `TC_testNN.xlsx`로 복사해서), 정답 `Downloads\TravelPlus_앱_QA_결과보고서_v2.0.3.xlsx`, 씨앗 프로필 `Downloads\profile-d.local.json`, 화면설계서 전체 `project_auto_qa\spikes\p0-8-e2e\ux\`, 부분 `...\spec\`.
- `git config core.autocrlf=true`라 `pnpm format`(prettier --check)은 모든 파일을 CRLF로 잡는다. 바뀐 파일만 `npx prettier --check --end-of-line auto <파일>`로 확인. CI(리눅스)는 정상.
- 실행은 헤드리스(기본). 종료 팝업에서 OK 금지, BACK 길게 누르기 금지.

```bash
# 자동 프로필 만들기 (TC는 이름·글자 수 상한 근거로만 읽고 쓰지 않음)
pnpm spike:tc-run "C:/Users/twin/Downloads/TC_testNN.xlsx" --auto --profile "C:/Users/twin/Downloads/profile-d.local.json" --spec "C:/Users/twin/Documents/project_auto_qa/spikes/p0-8-e2e/ux"
# Search 시트 실행 + 일치율 (TC 사본에 기록)
pnpm spike:tc-run "C:/Users/twin/Downloads/TC_testNN.xlsx" --profile spikes/p0-8-e2e/out/auto-<시각>/auto-profile.local.json --spec "<같은 화면설계서>" --truth "C:/Users/twin/Downloads/TravelPlus_앱_QA_결과보고서_v2.0.3.xlsx" [--only Search!65]
```

- 최근 산출물(`spikes/p0-8-e2e/out/`, 이 PC에만): 전체 UX 자동 프로필 `auto-2026-12-01T12-36-35`, 그 실행 `tc-2026-12-01T12-37-58`(14/23), 부분 화면설계서 실행 `tc-2026-12-01T11-47-53`(16/23).
- 진단 도구: `snapChain.ts`(조상 줄, 글자 없음), `out/dev/`의 `relink.ts`·`relink2.ts`(저장된 스냅숏으로 다시 연결), `navlist.ts`(가린 화면 목록), `tcrows.ts`(TC 행 보기) — `out/`이라 커밋 안 됨.

## 6. 사용자에게 받은 것·기다리는 것

- 받음: 80% 목표(23개 전체 기준), TV 전용 단계는 브라우저에서 불일치로 둠, Search!24는 Fail이 맞음, Search!34는 다음 주 TV에서 정함, AI만 본 Pass는 확인 필요 유지, 화면설계서는 가린 문형만 밖으로.
- 기다림: 맨 위로 버튼용 두 번째 검색어(3번), 항공권 결과 검색어(Search!46), GitHub 로그인(PR 만들기).

## 7. 작업 기록 (최신이 위)

- 2026-12-02 Claude: Search!31 Marquee 시작 판정 흔들림 해결 — 포커스를 새로 넣고 재니 앱은 약 0.7초 뒤 시작(TC 2초) → 늘 확인 필요, Search 18/23 일정·틀린 TC 17/17·Settings 6/16. 사용자 지시로 정확도는 여기서 멈추고 범용성 체크로. 브랜치 fix/motion-start-stable.
- 2026-12-02 Claude: Settings 7.3.x 가족 화면 — Settings 6/16·틀린 Pass/Fail 0. 처음엔 7.3.2~7.3.4가 틀린 Fail 4개를 내서(헤더에 잘못 연결, 이전 페이지 오해, 확인 전 입력 상태 유지 안 됨, 포커스 사라짐) 하나씩 고치고 못 고치는 확인 전 입력 상태는 만들지 않음. 브랜치 `feat/settings-family-entry`.
- 2026-12-02 Claude: Settings 시트 범용성 1차 — 메뉴 진입·탭·이전 페이지·하위 묶음·라벨 줄 → Settings 5/16·틀린 Pass/Fail 0, Search 19/23 그대로(조건별 차이 0)·틀린 TC 17/17. 라벨 줄 규칙이 처음엔 Search!23 틀린 TC를 놓쳐(다른 콜아웃) 좁혔고, 하위 묶음 규칙이 Search!31·34·45 키를 빼던 것을 첫 키 묶음은 늘 제 것으로 고침. 브랜치 `feat/settings-sheet`.
- 2026-12-02 Claude: Search!46·47 Pass (단계 데이터 `inche`, 목록 예외 항목, 모서리 비교, TC 기본 포커스, 겹친 콜아웃) → Search 19/23(83%)·틀린 Pass 0·틀린 TC 17/17. 브랜치 `feat/flight-card-exception`.
- 2026-12-01 Claude: 확인 필요를 캡처+이유+확인한 방법으로 보여 주고 결과 보고서 zip 내려받기 추가 (브랜치 `feat/review-guide-report`). 항공권 검색어 `inche` 받음.
- 2026-12-01 Claude: PR #36 머지·#34 닫음. Search!23을 TC 글 규칙으로 Pass → Search 17/23·틀린 Pass 0, 틀린 TC 16/16 검출. 브랜치 `feat/tc-words-arrival`.
- 2026-12-01 Claude: 4번 1항 확인 — 전체 UX 자동 프로필로 Search!65·66·67 Pass(입력란 회귀 해결), Search 전체 14→16/23·틀린 Pass 0. 코드 변경 없음. 참고: Git Bash에서 `pnpm`이 fnm 경로를 못 찾으면 `spikes/p0-8-e2e`에서 `npx tsx tc.ts ...`로 직접 실행.

- 2026-12-01 Claude: 자동 프로필 14→16/23(부분 화면설계서), 전체 UX 내보내기 지원 시작. 입력란 회귀(65·67)와 4.4 이름(23) 남김.
