#!/bin/bash
# 범용성·회귀 측정 (사용자 PC 전용 경로 — 회사 자료는 저장소 밖에 있음).
# 장(chapter)마다: 자동 프로필 만들기 → 그 장 TC 실행 → 원본 QA와 비교. 결과 요약은 out/generality.txt
# 4(Search)를 넣으면 끝에 Search 틀린 TC 검출·기준 실행과 조건별 비교까지 한다.
#
#   bash tools/generality.sh 8 2 0 1 5 6 3 4 7     # 전체 (Home 때문에 30~40분)
#   bash tools/generality.sh 4 7                   # 회귀만 (Search·Settings, 약 25분)
#
# 머지 기준(퇴보 금지): Search 18/23·틀린 Pass 0·틀린 TC 전부 검출, Settings 6/16·틀린 Pass/Fail 0,
# 자동 프로필 차이 0 (차이가 나면 이유를 확인한 뒤에만). 대상 앱이 잠깐 죽어 "앱이 준비되지 않음"이 나온 실행은 버리고 다시 잰다.
cd "$(dirname "$0")/.." || exit 1
# Node 22 (fnm). Git Bash의 $APPDATA는 "C:\Users\..."라 PATH 구분자(:)와 섞여 깨지므로 cygpath로 /c/Users/... 꼴로 바꾼다.
# 다른 버전·폴더면 QA_NODE_DIR로 준다. 폴더가 없으면 PATH를 건드리지 않는다 (이미 Node 22면 그대로)
NODE_DIR="${QA_NODE_DIR:-${APPDATA:-}/fnm/node-versions/v22.23.5/installation}"
command -v cygpath > /dev/null 2>&1 && NODE_DIR="$(cygpath -u "$NODE_DIR")"
[ -d "$NODE_DIR" ] && export PATH="$NODE_DIR:$PATH"
DL="${QA_DOWNLOADS:-C:/Users/twin/Downloads}"
SPEC="${QA_SPEC:-C:/Users/twin/Documents/project_auto_qa/spikes/p0-8-e2e/ux}"
TC_SRC="${QA_TC:-$DL/TravelPlus_앱_TC_v2.0.3.xlsx}"
TRUTH="${QA_TRUTH:-$DL/TravelPlus_앱_QA_결과보고서_v2.0.3.xlsx}"
SEED="${QA_SEED:-$DL/profile-d.local.json}"
# 목업 그림이 든 화면설계서 내보내기 (섹션 화면 찾기). 회사 자료라 out/ 아래에만 둔다. 없으면 그림 없이.
# 끄려면 QA_SPEC_IMAGES=none
SPEC_IMAGES="${QA_SPEC_IMAGES:-out/ux-img}"
IMG_ARGS=()
[ -n "$SPEC_IMAGES" ] && [ -e "$SPEC_IMAGES" ] && IMG_ARGS=(--spec-images "$SPEC_IMAGES")
# 코드·AI 교차 확인 (D-054 초안): QA_AI_CHECK=1이면 Search(4) 실행·틀린 TC 실행에 --ai-check(표시만, 판정은 코드대로)를 붙여
# 같은 AI 답으로 두 방식(표시만 / 일치 시에만 확정)을 나란히 잰다. 로컬 Ollama 모델 필요 (QA_AI_MODEL, 기본 gemma4:e4b)
AI_ARGS=()
[ "${QA_AI_CHECK:-}" = "1" ] && AI_ARGS=(--ai-check --ai-model "${QA_AI_MODEL:-gemma4:e4b}")
# 로컬 AI 해석·연결 보조 (D-055 초안): QA_AI_ASSIST=1이면 자동 프로필·TC 실행 모두에 --ai-assist (코드가 정하지 못한 곳만 물음)
ASSIST_ARGS=()
[ "${QA_AI_ASSIST:-}" = "1" ] && ASSIST_ARGS=(--ai-assist --ai-model "${QA_AI_MODEL:-gemma4:e4b}")
# 씨앗 없이 (결정로그 초안 2026-12-03-씨앗없는자동프로필): QA_NO_SEED=1이면 자동 프로필에 --no-seed. 씨앗 프로필(QA_SEED)은
# 채점 정답으로만 쓴다 (① 진입·② 연결 채점, 앱 주소·테스트 데이터). 기준 실행(씨앗 있음)과의 차이 비교는 뜻이 없어 건너뛴다
SEED_ARGS=()
[ "${QA_NO_SEED:-}" = "1" ] && SEED_ARGS=(--no-seed)
# 비교 기준 (12-02 머지 시점의 좋은 실행, out/에만 있음)
BASE_SEARCH_PROFILE="${QA_BASE_SEARCH_PROFILE:-out/auto-2026-12-01T23-13-31}"
BASE_SEARCH_RUN="${QA_BASE_SEARCH_RUN:-out/tc-2026-12-01T23-15-07}"
BASE_SETTINGS_PROFILE="${QA_BASE_SETTINGS_PROFILE:-out/auto-2026-12-02T00-07-25}"
# 기준 폴더가 이 out/에 없으면(다른 폴더에서 잰 경우) 비교를 건너뛰고 그 사실을 결과에 적는다 (QA_BASE_*로 경로를 준다)
base_ok() {
  if [ "${QA_NO_SEED:-}" = "1" ]; then
    echo "$2 기준 비교 건너뜀: 씨앗 없이 잰 실행" >> out/generality.txt
    return 1
  fi
  [ -e "$1" ] && return 0
  echo "$2 기준 비교 건너뜀: 기준 $1 없음 (QA_BASE_* 환경 변수로 기준 실행 경로를 주세요)" >> out/generality.txt
  return 1
}

mkdir -p out
: > out/generality.txt
for CH in "$@"; do
  TC="$DL/TC_gen-$CH.xlsx"
  cp "$TC_SRC" "$TC"
  npx tsx tc.ts "$TC" --auto --screen "$CH" --profile "$SEED" "${SEED_ARGS[@]}" --spec "$SPEC" "${IMG_ARGS[@]}" "${ASSIST_ARGS[@]}" > "out/gen-auto-$CH.log" 2>&1
  P=out/$(grep -o "auto-20[0-9T-]*" "out/gen-auto-$CH.log" | tail -1)
  echo "## chapter $CH profile $P" >> out/generality.txt
  grep -E "^- 화면 [0-9]+개|^- 콜아웃 연결|^- ① 화면 진입|^메뉴 (찾음|를 찾지)|로컬 AI (연결|해석) 보조|^  [0-9.]+ .*로컬 AI" "out/gen-auto-$CH.log" >> out/generality.txt
  [ "$CH" = "4" ] && base_ok "$BASE_SEARCH_PROFILE/auto-profile.local.json" "Search 자동 프로필" && node tools/diff-profile.mjs "$BASE_SEARCH_PROFILE/auto-profile.local.json" "$P/auto-profile.local.json" | tail -1 | sed 's/^/Search 자동 프로필 기준 대비 /' >> out/generality.txt
  [ "$CH" = "7" ] && base_ok "$BASE_SETTINGS_PROFILE/auto-profile.local.json" "Settings 자동 프로필" && node tools/diff-profile.mjs "$BASE_SETTINGS_PROFILE/auto-profile.local.json" "$P/auto-profile.local.json" | tail -1 | sed 's/^/Settings 자동 프로필 기준 대비 /' >> out/generality.txt
  cp "$TC_SRC" "$TC"
  RUN_AI=()
  [ "$CH" = "4" ] && RUN_AI=("${AI_ARGS[@]}")
  timeout 4200 npx tsx tc.ts "$TC" --screen "$CH" --profile "$P/auto-profile.local.json" --spec "$SPEC" --truth "$TRUTH" "${RUN_AI[@]}" "${ASSIST_ARGS[@]}" > "out/gen-run-$CH.log" 2>&1
  grep -E "로컬 AI 해석 보조|^  확정 |코드 추정 .*로컬 AI|코드·AI 교차 확인|^\| (방식|표시만|일치 시에만)|^- (단계 [0-9]+개 교차|불일치 단계|일치\(교차)|자동 대상 단계|원본 QA와 같은|틀린 Pass|^Pass [0-9]|^Fail [0-9]|^확인 필요|^진입|^요소 대응|^문장 해석|^검사 종류|^콜아웃 표시|^단계 [0-9]+개|^미실행|앱이 준비되지 않음" "out/gen-run-$CH.log" >> out/generality.txt
  echo "" >> out/generality.txt
done
echo ALLDONE >> out/generality.txt

case " $* " in *" 4 "*)
  D=out/$(grep -o "tc-20[0-9T-]*" out/gen-run-4.log | tail -1)
  P4=out/$(grep -o "auto-20[0-9T-]*" out/gen-auto-4.log | tail -1)
  echo "## Search 조건별 판정: 기준 실행 대비 (차이 0이어야 함 — 차이가 나면 원인 확인 전 머지 금지)" >> out/generality.txt
  base_ok "$BASE_SEARCH_RUN/result.json" "Search 조건별" && node tools/diff-result.mjs "$BASE_SEARCH_RUN/result.json" "$D/result.json" >> out/generality.txt
  npx tsx mutate.ts "$TC_SRC" --baseline "$D/result.json" --out "$DL/TC_gen-mut.xlsx" --sheet Search --kinds key,count,exact-text > /dev/null 2>&1
  npx tsx tc.ts "$DL/TC_gen-mut.xlsx" --profile "$P4/auto-profile.local.json" --spec "$SPEC" --mutations "$DL/TC_gen-mut.xlsx.mutations.json" "${AI_ARGS[@]}" > out/gen-mut.log 2>&1
  grep -E "^틀린 TC 검출" out/gen-mut.log | tail -1 >> out/generality.txt
  grep -E "코드·AI 교차 확인|^\| (방식|표시만|일치 시에만)" out/gen-mut.log >> out/generality.txt
  echo MUTDONE >> out/generality.txt
;; esac
