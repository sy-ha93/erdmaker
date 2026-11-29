# F05 `core-dictionary` 구현 계획

**작성일**: 2026-11-29 (계획 리뷰 1·2회차 반영)
**스펙**: [docs/specs/core-dictionary.md](../specs/core-dictionary.md) (FR-01~FR-13, AC-01~AC-15, 부록 A~C. 고정한 커밋은 `docs/handoff/core-dictionary-spec.txt`)
**분석 보고서**: [docs/analysis/core-dictionary.md](../analysis/core-dictionary.md) · **결정 기록**: [docs/decisions/core-dictionary.md](../decisions/core-dictionary.md) (D-00~D-03)
**브랜치**: `feature/core-dictionary` · **기준 커밋**: `515ebf7` (`docs/handoff/core-dictionary-base.txt`)
**상태**: 대기

스펙과 분석이 다르면 스펙을 따른다. 분석 뒤에 스펙이 고쳐져(D-03, 계획 리뷰 1회차의 FR-12 보완) 분석의 다음은 낡았다: 0장 5와 S5(시간 관문은 이제 단어 2,000·용어 6,000, 3,000 ms), S1(FR-12의 표에 들어갔다), S3(읽히지 않는 항목은 없는 것), S6과 4.3의 `[.]`(이제 거부), 머리말의 스펙 커밋. 이 계획은 스펙의 규칙을 다시 적지 않는다. 구현자는 FR·AC 번호와 부록의 행으로 스펙을 찾아 읽는다. "F04 계획"은 [core-relationships.md](./core-relationships.md)다.

**구현자 규칙(D-00). 다음을 만나면 한쪽을 골라 구현하지 않고 멈추고 리드에게 알린다**: (1) 스펙의 두 글이, 또는 글과 AC가 서로 맞지 않는다 (2) 결과(모델, 준수·위반·판정 불가, 위반의 `kind`, 거부 `code`, 써지는 파일)가 달라지는 경우를 스펙이 정하지 않았다 (3) 규칙대로 했더니 오류 없는 모델에서 틀려 보이는 결과가 나온다 (4) FR-12의 표에 없는 앞 기능의 테스트를 고쳐야 통과한다. 스펙이 열어 둔 **문구의 세부와 거부 순서의 세부**(결과의 종류를 바꾸지 않는 것)는 구현자가 한 가지로 정해 모든 자리에서 같게 쓰고 7장 "정한 세부"에 적는다. 이 계획이 미리 정한 것은 2장 결정 12다.

## 1. 요구사항 요약

| 요구사항 | 내용 | 단계 |
| --- | --- | --- |
| FR-01 | 명령 9종의 스키마·찾기·ID·들어갈 항목·새 사전 파일·수정·삭제·거부 순서 | 1(생성 셋), 2(수정·삭제 여섯) |
| FR-02 | 사전 명령은 사전 항목 하나만 바꾼다. 참조와 `R02` | 1, 2, 3(`resolveType`과 함께 보는 사례) |
| FR-03 | 읽는 규칙, 정규화, 색인, 이름 묶음, 떼어 낸 결과 | 1(항목 거름), 3, 4 |
| FR-04 · FR-05 · FR-06 | `decomposeTerm` · `namingFor` · `resolveType` | 3 |
| FR-07 | `checkNaming`: 대상, 세 결과, 따라가기, 기준의 수, 용어 검사, 순서 | 4 |
| FR-08 | `checkNamingProject`, CLI `check-naming` | 6 |
| FR-09 | 오류가 있는 사전과 모델 | 1, 2(명령), 3, 4(조회) |
| FR-10 | `writeChanges`의 사전 저장 | 1 |
| FR-11 | 일의 한도, 세는 자리, 시간 관문 | 1~4(세는 자리와 하한 하나씩), 5 |
| FR-12 | 바뀌는 앞 스펙과 테스트, 공개 이름 | 1, 2, 3, 4, 6, 7 |
| FR-13 | 형식 변경 없음, 문서 | 모든 단계의 관문, 7 |

DB, API, 화면 요구사항은 없다.

### 수용 기준과 단계

AC 하나는 단계 하나에서만 닫는다. "먼저"는 그 단계에 있는 것만으로 되는 사례를 미리 쓰는 단계다. 경로는 `packages/core/src/` 아래이고 `describe` 이름은 스펙 6장의 이름으로 시작한다(`-t '<이름>'`이 찾는다). `describe`는 한국어, `test`는 영어다.

| AC | 테스트 파일 · `describe` | 먼저 | 닫는 단계 |
| --- | --- | --- | --- |
| AC-01 | `command/schemas.test.ts` "명령 스키마", `command/dictionary-schemas.test.ts` "명령 스키마: 사전"(9종의 `invalid-command`), `command/serializable.test.ts` "명령 직렬화", `command/dictionary-refusals.test.ts` "거부 문구: 사전"(부록 B의 명령 행마다) | 1 | 2 |
| AC-02 | `command/dictionary-ids.test.ts` "사전의 ID와 파일" | | 1 |
| AC-03 | `command/dictionary-edit.test.ts` "사전 수정과 삭제" | | 2 |
| AC-04 | `command/dictionary-recreate.test.ts` "예제 사전 다시 만들기" | | 1 |
| AC-05 | `command/dictionary-references.test.ts` "사전과 참조" | 2 | 3 (`resolveType` 문장) |
| AC-06 | `command/dictionary/decompose.test.ts` "분해", `decompose-random.test.ts` "분해: 참조와 견주기" | 3 | 4 ("떼어 낸 결과"의 `checkNaming`) |
| AC-07 | `command/dictionary/naming-for.test.ts` "이름의 기준" | | 3 |
| AC-08 | `command/dictionary/resolve-type.test.ts` "타입 풀기" | | 3 |
| AC-09 | `command/dictionary/check-naming.test.ts` "준수 검사", `check-naming-random.test.ts` "준수 검사: 따로 만든 판정과 견주기" | | 4 |
| AC-10 | `command/dictionary-broken.test.ts` "오류가 있는 사전", `command/dictionary/read-validator.test.ts` "오류가 있는 사전: 검증기와 같은 읽기" | 2(명령 행), 3 | 4 |
| AC-11 | `command/dictionary-save.test.ts` "사전 저장" | 1 | 2 (`word.update`) |
| AC-12 | `command/dictionary/naming-work.test.ts` "사전 일의 양", `command/dictionary/naming.perf.test.ts`, `command/dictionary-command.perf.test.ts` | 1~4 | 5 |
| AC-13 | `packages/cli/src/check-naming.test.ts` "check-naming", `project/naming.test.ts` "check-naming: checkNamingProject" | | 6 |
| AC-14 | 5장의 "그대로인 것" 증명, 문서 스크립트, 7.4의 대조표, `packages/cli/src/core-entry.test.ts` | 3, 4, 6 | 7 |
| AC-15 | 5장의 단계 관문과 `dependencies` 확인 | | 7 |

## 2. 분석 보고서 반영과 설계

분석 9장의 권고: 1(FR-12 보완) → 스펙에 들어갔다. 2 → 결정 2. 3 → 결정 6, 7. 4 → 5.3과 5장 "시간 테스트". 5 → 1.0과 5장. 6 → 5장의 표. 7 → 결정 9. 재사용할 것은 분석 1.3, 읽을 자리는 8장, 피할 것은 7장 끝 문단이다.

### 계획에서 정한 것

| # | 항목 | 선택지 | 고른 것 | 이유 |
| --- | --- | --- | --- | --- |
| 1 | 단계 | (가) 분석 10장의 8단계 그대로 (나) 저장을 생성 명령과, 색인·분해를 기준·타입과 합치고 일의 양·시간을 따로 뗀 7단계 | **(나)** 단계 1~7 | (가)는 단계 1(저장)과 2(분해)가 닫는 AC가 없다: AC-11은 `word.update`, AC-06은 네 함수 모두("떼어 낸 결과"), AC-09는 `word.create`·`word.update`가 있어야 닫힌다. 명령을 앞에 두면 단계마다 AC가 닫힌다. 독립 리뷰 대상(분해, 준수 검사)은 단계 3, 4로 남는다 |
| 2 | 새 코드의 자리 | (가) `packages/core/src/dictionary/`에 두고 `source-guard.test.ts`가 그 폴더도 보게 고친다 (나) `command/dictionary/`와 `command/handlers/dictionary.ts` | **(나)**: `command/dictionary/{types,read,text,dictionary-index,decompose,basis,resolve,follow,check,messages,naming}.ts`. `checkNamingProject`만 `project/naming.ts` | (가)는 FR-12의 표에 없는 테스트를 고친다. (나)는 방지선이 자동으로 본다(`UNGUARDED`에 더하지 않는다). 글 다루기(`.slice(`, `.join(`)는 `text.ts` 한 파일에 모으고 `// work-ok: a string: one name (at most 100 code points)` 꼴의 이유를 단다. `project/naming.ts`는 모델 목록을 훑지 않고 `checkNaming`만 부른다 |
| 3 | 색인의 자리와 기억 | (가) 모듈 변수에 마지막 하나(사전 항목을 강하게 잡는다) (나) `model.dictionaries` 배열이 키인 `WeakMap`(같은 항목의 다른 배열은 다시 만든다) (다) 첫 사전 항목이 키인 `WeakMap`에 항목 목록과 색인(첫 항목이 살아 있는 동안 다른 모델의 뒤 항목과 색인까지 남는다: 리뷰 1회차 8) (라) **항목마다 한 층인 `WeakMap`의 사슬**: 뿌리 `WeakMap<첫 항목, 마디>`, 마디는 `WeakMap<다음 항목, 마디>`와 "여기서 끝나는 목록"의 색인 하나를 가진다 | **(라)**, `dictionary-index.ts`의 `indexOf(model)`. 사전 항목을 차례로 따라 내려가 끝 마디의 색인을 쓰고 없으면 만들어 둔다. 사전 항목이 0개면 얼린 빈 색인 하나. 색인은 사전 **항목 객체**(`{ file, data }`)를 잡지 않는다(그 `file` 글과 `data` 안의 값만 읽어 둔다) | FR-03의 조건("사전 항목 객체의 목록이 순서까지 같은 동안")과 글자 그대로 같다: 길과 깊이가 같아야 맞는다. 색인에 닿는 길이 목록의 모든 항목을 약한 키로 지나므로 **그 목록의 항목 하나라도 사라지면 그 색인이 거둬진다**. 모델 A와 B가 첫 항목을 나눠도 A가 닫히면 A의 색인이 남지 않는다. 모듈은 강한 참조를 하나도 갖지 않는다. 찾는 일은 사전 파일 수만큼이다(세지 않는다). 색인을 만드는 함수 `buildIndex`와 기준 함수 `basisOf`(`basis.ts`)는 모듈을 거쳐 부른다(AC-10의 바꿔치기, 스펙 7장) |
| 4 | `writeChanges`의 사전 | (가) `SAVED_LISTS`에 `dictionaries`를 넣는다 (나) `write-changes.ts`만 `shape.items`와 `shape.dictionaries`를 함께 돈다 | **(나)**. `model-shape.ts`는 고치지 않는다(관문이 본다) | (가)는 FR-01 조건 4가 `../dictionary/…`를 막고 `model-shape.test.ts`가 바뀐다(분석 S2). `owned`·`kept`·`writes`·대소문자 쌍은 여섯 목록, `held`에 따로 더하는 것은 매니페스트뿐, 새 경로는 "`before`의 어느 항목도 갖지 않은 경로"다 |
| 5 | 공개 이름 | (가) 타입을 `command/types.ts`에 (나) 조회의 타입은 `command/dictionary/types.ts`, 명령 9종의 인터페이스는 `command/types.ts` | **(나)**. `src/index.ts`에 값 `decomposeTerm`·`namingFor`·`resolveType`(단계 3), `checkNaming`(4), `checkNamingProject`(6)와 타입 여섯. 그 밖은 내보내지 않는다 | 조회는 명령 타입과 묶이지 않는다. `NamingProjectResult`는 `project/naming.ts`에 둔다(`ModelResult` 옆) |
| 6 | 일의 종류 | (가) F03·F04의 종류를 다시 쓴다 (나) 사전용 다섯 | **(나)** `work.ts`의 `DictionaryWorkKind`: `'dictionary-target'`(명령이 대상 색인에 넣은 항목), `'dictionary-index'`(조회 색인에 넣은 항목과 용어의 `words` 칸), `'dictionary-lookup'`(FR-04의 맵 찾기와 기준을 정하는 찾기), `'dictionary-walk'`(후보를 걸은 자리), `'dictionary-follow'`(FR-07 따라가기의 약어 집합 찾기와 자리 옮기기**만**). 오버로드를 더하고 F03 서명은 마지막에 둔다. 0칸은 알리지 않는다(`testing/dictionary-work.ts`가 본다) | F03·F04 일의 수 테스트의 수가 그대로다(FR-11). "색인을 뺀 칸"(AC-12)과 FR-07의 식(따라가기만 센다)을 종류로 가른다. 세는 호출은 그 칸을 보는 자리에 둔다(입력 크기로 한 번에 셈하지 않는다) |
| 7 | 작업 상태의 사전 | (가) 처리가 목록을 직접 훑는다 (나) `working.ts`의 도우미 | **(나)**: 종류별 대상 색인(ID → (항목 자리, 목록 자리)들. 처음 물을 때 한 번, 더하기·빼기 때 이어 고친다), 손댄 목록만 사본으로 하는 소유(`copyData`의 사전 갈래), 새 사전 파일의 경로 질문. **고칠 수 없는 항목은 소유하기 전에 거부한다** | 분석 3장: 기본 사본은 `{ ...data }`라 `data: 3`이 `{}`로 바뀐다. **항목을 읽을 수 있는지는 `dictionary/read.ts`의 함수 하나가 정하고 대상 색인과 조회 색인이 함께 쓴다**(FR-03 "명령의 대상 찾기와 `id-taken`도 같은 거름", D-00의 교훈 3) |
| 8 | 종류 수 | (가) 9종을 한 커밋에 (나) 단계 1에서 26 → 29, 단계 2에서 29 → 35 | **(나)** | 스키마·타입·등록·처리는 같은 커밋이다(F04 결정 2). FR-12 표의 수 단언은 두 번 고친다. 표본은 종류마다 정확히 하나다(`phase-editor.test.ts`의 `SAMPLE_COMMANDS.length - 9`가 그대로 맞고, 그 테스트가 사전 표본에 "맞추기 0번"을 덤으로 본다) |
| 9 | 독립 참조 구현 | (가) 테스트 파일 안에 (나) `src/testing/`에 따로 | **(나)** `testing/naive-decompose.ts`(모든 덮기를 재귀로 늘어놓는다), `testing/naming-oracle.ts`(세 결과의 판정). 둘 다 **제품 코드보다 먼저, 스펙의 글만 보고** 쓰고 `packages/core/src/`의 어떤 값도 가져오지 않는다(`import type`만). 그 파일의 `import` 줄을 읽는 테스트가 이것을 단언한다. **늘어놓는 크기에는 한도가 있다**: 무작위 입력은 이름 6 코드 포인트 이하, 같은 이름의 단어 둘 이하로 만들고, 참조는 한 물음에서 늘어놓은 것(분해, 또는 조각의 덮기)이 2,000개를 넘으면 `too-many`를 돌려준다. 그 씨앗은 건너뛰고 세며, **견준 것이 전체의 90% 이상**임을 단언한다. 한도 안에서는 빠짐없이 늘어놓는다 | AC-09가 요구한다. 같은 오해를 나누지 않게 한다(F04 위험 10). 한도가 없으면 이름이 같은 단어 8개와 8글자 이름이 8⁸개의 분해를 낸다(리뷰 1회차 5). 큰 모호함과 50·51의 경계는 참조 없이 정해진 사례로 본다(3.3) |
| 10 | 고치지 않는 테스트 | — | `command/source-guard.test.ts`(보는 파일 단언에 새 경로를 더하지 않는다), `packages/cli/src/bundle.test.ts`, `testing/commands.ts`의 `REJECTED_INPUTS`와 `schemas.test.ts`의 `typeRows` 5·`schemaRows` 13 단언 | FR-12의 표에 없거나 표가 "그대로"라고 적었다. 새 파일은 자동으로 방지선 안이고 AC-15는 번들 테스트가 "그대로 통과"다. 사전의 `invalid-command` 입력은 새 도우미 `testing/dictionary-inputs.ts`와 새 테스트 `command/dictionary-schemas.test.ts`에 둔다 |
| 11 | 기준선 | — | `docs/handoff/`(무시 대상)의 다섯: 이미 있는 `core-dictionary-base.txt`·`-spec.txt`, 1.0이 만드는 `-spikes-before.sha256`·`-prior-tests.list`·`-baseline.txt`. 없을 때만 만들고 고치지 않는다 | 비교의 기준은 `main`이 아니라 적어 둔 해시다. 스펙을 고쳐야 하면 리드가 고쳐 커밋하고 `-spec.txt`를 바꾸며 7장에 적는다(리뷰 1회차의 FR-12 보완이 그 첫 사례다: `-spec.txt`가 그 커밋을 가리켜야 1.0이 통과한다) |
| 12 | 미리 정한 세부 | — | (가) `unknown-word` 문구의 조각은 겹쳐도 왼쪽부터 3개를 `"<조각>"`으로 `, `로 잇고 `<n>`은 (조각 수 − 3)이다. 조각도 50 코드 포인트에서 자른다 (나) 생성의 "들어갈 항목" 안에서는 폴더 없음(`not-found`) → 새 경로의 두 폴더 판정 → 고칠 수 없는 항목 순이다(두 폴더 판정은 함께 걸리지 않는다) (다) 날것 길이 검사는 색인을 얻기 전에 한다(AC-12의 10칸). **`decomposeTerm`과, `term`을 주지 않은 `namingFor`의 길에서만이다**: `term`을 줬으면 FR-05의 1~3이 먼저라 이름이 비었거나 너무 길어도 `unknown-term`이나 `term-name`이다 (라) 조회의 `try`/`catch`는 `naming.ts`의 공개 함수 넷에만 둔다 | 결과의 종류를 바꾸지 않는 세부다. 스펙과 맞지 않는 것을 보면 구현자 규칙으로 간다 |

### 제약

F04 계획 2장 "제약"을 그대로 잇는다(던지지 않는다, 사용자 데이터를 재귀로 걷지 않는다, 제곱 코드 없음, 사용자 글은 `Map`·`Set`의 키로만, ES2022와 Node 없는 코어, 문구는 `toBe`·`toEqual`로 전체를 견준다, 시간 단언은 `*.perf.test.ts`에만, 스테이징은 경로 지정·`git add -A`와 `git clean` 금지, 단계마다 커밋 하나·영어 명령형·push와 PR 없음, 범위를 늘리지 않는다). 이 기능에서 더하거나 강조하는 것:

- **테스트를 먼저 쓴다.** 걸음마다 테스트를 쓰고 구현 전에 실패를 본다. 쓰자마자 통과하는 테스트(단계 5)는 적힌 변이로 실패를 본다.
- **시나리오 테스트는 공개 API로 하고 `testing/dictionary-scenario.ts`의 도우미 넷이 경우마다 단언한다.** 시작 모델은 언제나 깊이 얼린다.
  - **바뀐 성공**(`changed`): `ok: true`, `canUndo`가 `true`. `undo`는 전 모델과, `redo`는 가운데 모델과 `toBe`다. 오류 0개인 시작이면 `issues`가 0개다. 저장하면 `written`·`removed`가 "항목 객체가 달라진 파일"의 목록과 같고 나머지 파일의 바이트가 그대로이며, `loadModel`로 다시 읽어 `issues`가 0개이고 `serializeModel`이 같다.
  - **바뀌지 않은 성공**(`unchanged`. 빈 수정, 예제의 생성·삭제 묶음): `ok: true`, `editor.model`이 전과 `toBe`, `canUndo`·`canRedo`가 그대로(이력에 들지 않는다), 저장의 `written`·`removed`가 `[]`다.
  - **거부**(`refused`): `code`와 `message` 전체, `editor.model`이 전과 `toBe`, `canUndo`·`canRedo`와 `issues`가 그대로다.
  - **깨진 시작 모델의 성공**(`changedBroken`. 스키마를 어긴 사전 항목이 남는 AC-10의 사례): 이력과 `undo`·`redo`는 "바뀐 성공"과 같고, 오류 수가 늘지 않았음과 **남아야 하는 값이 그대로임**(`3`, `{ id: 5 }`가 같은 자리에 같은 값으로), 저장한 파일의 **기대 바이트**를 직접 단언한다. 다시 읽은 것과의 같음은 단언하지 않는다(`loadModel`이 그 파일을 뺀다).
- **변이**: 단계의 테스트가 통과한 뒤 "깨뜨려 확인할 것"을 하나씩 넣어 그 동작을 가리키는 단언이 실패하는지 본다. **단계 리뷰어는 자기가 고른 변이를 따로 넣는다**(D-00의 교훈 1). 그래서 테스트는 `ok: true`만이 아니라 결과(모델의 값, 후보의 순서, 세 수, 문구 전체, 써진 바이트)를 단언한다.
- **일의 수 테스트는 그 모양에서 구한 0이 아닌 하한을 상한·증가 단언 앞에 둔다.** 세는 호출을 지우면 실패해야 한다. 스펙에 식이 있는 한도(FR-04, FR-07)는 **테스트가 그 사례의 n, m, W, K를 사례의 데이터에서 따로 셈해** 식의 값과 견준다(제품 코드가 낸 수를 쓰지 않는다).
- 고치지 않는 것: `format/`, `packages/core/src/generated/`, `packages/core/src/validate/rules/`, `packages/core/src/model/serialize-item.ts`, `packages/core/src/command/model-shape.ts`, `spikes/`(추적되지 않는 폴더다. 읽지도 쓰지도 스테이징하지도 않는다), 두 `package.json`, `pnpm-lock.yaml`, `.github/workflows/ci.yml`, `docs/specs/core-dictionary.md`. 의존성을 더하지 않는다.
- **`pnpm test`에 더하는 시간은 15초까지다**(5장 "시간 테스트"의 어림 약 11초). 단계마다 잰 값을 7장에 적는다. 넘으면 겹치는 사례와 크기를 줄이고(조건은 낮추지 않는다) 그래도 넘으면 멈추고 알린다.
- **리뷰**: 단계마다 리드가 그 커밋을 `git worktree add`로 떼어 리뷰에 넘긴다. 단계 3(분해)과 단계 4(준수 검사)는 스펙만 본 독립 리뷰를 하나 더 받는다. 지적은 "단계 N 리뷰 대응" 커밋으로 넣는다(실패하는 테스트 먼저).

## 3. 영향 분석 (Dry-Run)

### 전체 위험도: 높음

새 코드가 대부분이지만 `working.ts`와 `write-changes.ts`를 고치고, `writeChanges`가 처음으로 사전 파일(모델 폴더 밖 포함)을 쓰고 지운다. 파괴적 작업: F03의 공개 동작 변경(FR-10. 스펙이 정했다), CLI 사용법 문구 변경, 공개 이름 11개 추가. DB, API, 인증 변경은 없다. 저장소에서 지우는 파일은 없다.

| 새 파일 (`packages/core/src/` 아래, `cli`는 `packages/cli/src/`) | 위험 | 단계 |
| --- | --- | --- |
| `command/dictionary/read.ts`(항목 거름), `command/handlers/dictionary.ts`, `command/{working-dictionary,dictionary-ids,dictionary-recreate,dictionary-save,dictionary-refusals,dictionary-schemas}.test.ts`, `testing/{dictionary-models,dictionary-scenario,dictionary-work,dictionary-inputs}.ts` | 중간 | 1 |
| `command/{dictionary-edit,dictionary-references,dictionary-broken}.test.ts` | 낮음 | 2 |
| `command/dictionary/{types,text,dictionary-index,decompose,basis,resolve,naming}.ts`, `command/dictionary/{read,dictionary-index,decompose,decompose-random,naming-for,resolve-type}.test.ts`, `testing/naive-decompose.ts`, `testing/naive-decompose.test.ts` | 중간 | 3 |
| `command/dictionary/{follow,check,messages}.ts`, `command/dictionary/{check-naming,check-naming-random,read-validator,shared-basis}.test.ts`, `testing/naming-oracle.ts`, `testing/naming-oracle.test.ts` | 중간 | 4 |
| `command/dictionary/naming-work.test.ts`, `command/dictionary/naming.perf.test.ts`, `command/dictionary-command.perf.test.ts` | 낮음 | 5 |
| `project/naming.ts`, `project/naming.test.ts`, `cli`의 `check-naming.test.ts` | 낮음 | 6 |

| 고치는 파일 | 위험 | 내용 | 단계 |
| --- | --- | --- | --- |
| `command/write-changes.ts` | **높음** | 결정 4, 머리 주석 | 1 |
| `command/working.ts` | **높음** | 결정 7 | 1, 2 |
| `command/{schemas,types,registry,find,ids,paths,work}.ts` | 중간 | 9종(1: 셋, 2: 여섯), 찾기, ID 종류 `word`·`term`·`domain`과 재료, 새 사전 파일의 경로와 폴더 판정, 일의 종류 | 1, 2 |
| `src/index.ts` | 낮음 | 결정 5 | 3, 4, 6 |
| `project/validate.ts` | 중간 | 모델마다의 반복을 안쪽 함수로 뺀다(`validateProject`의 결과는 그대로) | 6 |
| `cli`의 `main.ts` | 중간 | 명령 분기, 사용법 문구 셋, `Naming:` 줄 | 6 |
| 앞 기능의 테스트와 도우미 | 중간 | 5장 "고쳐도 되는 기존 파일"의 표(FR-12)뿐 | 1, 2, 3, 4, 6 |
| `docs/specs/{core-commands,core-relationships,core-model-io}.md`, `docs/format-v0.md`, `CLAUDE.md`, `docs/stage1-backlog.md` | 낮음 | FR-12, FR-13 | 7 |
| `docs/plans/core-dictionary.md` | 낮음 | 체크박스와 7장. 각 단계의 커밋에 넣는다 | 전부 |

**되돌리기**: 브랜치를 지우지 않는다(스펙, 분석, 계획, 결정 기록이 여기 있다). 커밋 전에는 `git restore --staged --worktree -- <경로>`와 새 파일을 경로로 하나씩 지운다. 커밋 뒤에는 구현 커밋을 뒤에서부터 `git revert`한다. 단계 3~5는 새 파일과 공개 이름만 더하므로 그것만 되돌려도 명령과 저장은 단계 2의 동작이다. 단계 1을 되돌리면 `writeChanges`가 F03의 동작(사전을 쓰지 않음)으로 돌아간다.

## 4. 구현 순서

모든 단계는 5장의 "단계 관문"과 "그대로인 것" 증명을 통과하고 **커밋 하나**로 끝난다. FR-12의 표는 행의 이름으로 부른다: "저장 넷"(`write-changes.test.ts`의 네 테스트), `APPENDIX_A`, `TRANSCRIBED`(와 자리 목록), `tied`, "배열 갈래", "`formatPosition`과 `file` 갈래", "종류 수"(`schemas.test.ts`의 둘, `handlers.test.ts`, `undo-roundtrip.test.ts`, `core-entry.test.ts`), `SAMPLE_COMMANDS`, `dataAt`, "공개 이름"(`core-entry.test.ts`), "사용법"(`validate.test.ts`). 표가 "그대로다"라고 적은 두 행("%s has the fields of appendix A, and only them", 거부 표와 `REJECTED_INPUTS`)은 고치지 않는다. **행 밖의 앞 기능 테스트를 고쳐야 하면 멈추고 알린다.** 일정: 첫날 단계 1~2, 둘째 날 3~4, 셋째 날 5~7. 넘길 것 같으면 범위나 조건을 줄이지 말고 알린다.

**"배열 갈래"와 "`formatPosition`과 `file` 갈래"**(리뷰 1회차 1. 스펙 FR-12에 더해진 행 그대로): `schemas.test.ts`의 "%s copies the format rules it does not point at"에서 있던 배열 갈래(`schema.type === 'array' && field !== 'commands'`) **앞에** 갈래 둘을 더한다: (1) 단어·용어 명령의 `synonyms`·`forbiddenWords`는 형식의 그 자리와 `toEqual` (2) 용어 명령의 `words`는 `{ type: array, items: { $ref: …#/$defs/id }, minItems: 1 }`과 `toEqual`이고 `uniqueItems`가 없다. `formatPosition`에 `word`·`term`·`domain`의 자리를 더하고, 형식에 자리가 없는 `file`은 갈래 하나로 `{ type: string, minLength: 1 }`과 `toEqual`이다. **있던 갈래의 단언(`uniqueItems: true`, `minItems`의 네 경우)과 `$ref`·`rolenames`·`resync`·`members`·`TRANSCRIBED` 갈래의 단언은 글자 그대로 두고, 앞의 26종은 모두 있던 갈래로 간다**(새 갈래의 조건이 앞 26종의 어떤 필드에도 맞지 않음을 그 테스트 안에서 단언한다).

### 단계 1: 저장과 생성 명령 셋

**목표**: `writeChanges`가 사전 항목을 쓰고 지우며 `word.create`·`term.create`·`domain.create`가 있다(26 → 29종). · **위험**: 높음 · **상태**: 완료 · **요구사항**: FR-01, FR-02, FR-09, FR-10, FR-12 · **AC**: AC-02, AC-04를 닫는다(AC-01, AC-11을 먼저)

- [x] 1.0 **기준선**(커밋 전, 한 번). 저장소 루트에서 실행하고 0이 아니면 멈추고 알린다. 이어서 5장의 단계 관문을 한 번 돌려 `docs/handoff/core-dictionary-baseline.txt`가 없을 때만 날짜, 테스트 파일 수, 테스트 수, `pnpm test` 시간, 목록의 줄 수, 두 해시를 적는다.

  ```bash
  (set -euo pipefail
   br=$(git branch --show-current)
   test "$br" = feature/core-dictionary
   h=docs/handoff/core-dictionary-base.txt
   s=docs/handoff/core-dictionary-spec.txt
   test -s "$h"
   test -s "$s"
   base=$(cat "$h")
   spec=$(cat "$s")
   git rev-parse --verify --quiet "$base^{commit}" > /dev/null
   git merge-base --is-ancestor "$base" "$spec"
   git merge-base --is-ancestor "$spec" HEAD
   git cat-file -e "$base:packages/core/src/command/write-changes.ts"
   git diff --quiet "$spec" -- docs/specs/core-dictionary.md
   git diff --cached --quiet "$spec" -- docs/specs/core-dictionary.md
   t=$(mktemp -d)
   b=docs/handoff/core-dictionary-spikes-before.sha256
   if [ ! -e "$b" ]; then
     find spikes -type f -print0 | sort -z | xargs -0 -r sha256sum > "$t/files"
     find spikes -type l -printf '%p -> %l\n' | sort > "$t/links"
     cat "$t/files" "$t/links" > "$t/spikes"
     test -s "$t/spikes"
     mv "$t/spikes" "$b"
   fi
   l=docs/handoff/core-dictionary-prior-tests.list
   if [ ! -e "$l" ]; then
     git ls-tree -r --name-only "$base" -- packages > "$t/tree"
     grep -E '(\.test\.ts$|^packages/core/src/testing/)' "$t/tree" > "$t/list"
     test -s "$t/list"
     mv "$t/list" "$l"
   fi
   for x in "$h" "$s" "$b" "$l"; do git check-ignore -q "$x"; done
   rm -rf "$t")
  ```

- [x] 1.1 **테스트(저장)**: `command/write-changes.test.ts`의 네 테스트를 FR-12 "저장 넷"의 새 결과로 고친다(그 밖의 단언은 그대로). 새 파일 `command/dictionary-save.test.ts`, `describe('사전 저장')`에 명령 없이 되는 사례를 손으로 만든 `before`·`after`와 `recordingFileSystem`으로: 객체가 달라진 사전 항목만 직렬화·읽기·쓰기, `../dictionary/standard.yaml`이 그 경로로 써짐, `before`만 가진 사전 경로의 삭제(모델 폴더 밖 포함), 매니페스트는 쓰지도 지우지도 않음, 모델에 없는데 이미 있는 새 사전 경로는 `Cannot save: … already exists and is not part of the model`, `standard.yaml`·`Standard.yaml` 쌍의 거부, 엔터티만 바뀐 `after`는 사전을 읽지도 직렬화하지도 않음. `describe('사전 저장: 순진한 판정과 견주기')`: 고정한 씨앗 20개(`SAVE_SEEDS`로 늘린다)의 작은 모델 쌍에서 `written`·`removed`가 "파일마다 전후 글을 견준" 테스트 안의 판정과 같다. **구현**: `write-changes.ts`(결정 4).
- [x] 1.2 **도우미**: `testing/dictionary-models.ts`(부서 사전, 손으로 만든 사전 항목, 부록 C의 명령 17개, 큰 사전 생성기), `testing/dictionary-scenario.ts`(2장 제약의 도우미 넷), `testing/dictionary-work.ts`(다섯 종류와 "0칸 보고 없음"), `testing/dictionary-inputs.ts`(결정 10: 사전 명령의 `invalid-command` 입력과 기대 문구).
- [x] 1.3 **테스트(작업 상태)**: `command/working-dictionary.test.ts`, `describe('작업 상태: 사전')`. 깊이 얼린 모델에서 더하기·바꾸기·빼기가 던지지 않고 시작 모델이 스냅숏과 같다. 손댄 목록만 새 배열이고 다른 두 목록과 다른 사전 항목은 같은 객체다. 대상 색인은 처음 물을 때 한 번 만들어지고(`'dictionary-target'`의 하한: 읽히는 항목 수 이상) 묶음의 하위 명령 n개에서 n번 만들어지지 않는다. `3`, `{ id: 5 }`, `{ id: w }`(이름 없음)는 색인에 없고 `{ id: w }` 뒤의 온전한 `w`는 하나로 찾아진다. 도메인은 `id`만 본다. `data: 3`과 `words: 3`은 소유 전에 걸러진다. 사전 명령 뒤 `marks()`가 비어 있다. **구현**: `dictionary/read.ts`(항목 거름만. 결정 7), `working.ts`, `work.ts`(결정 6), `find.ts`.
- [x] 1.4 **테스트(명령)**: (가) `schemas.test.ts`: `APPENDIX_A`(생성 셋의 행), `TRANSCRIBED`(생성이 쓰는 필드와 자리), `tied`(`term.create`의 `words`), **"배열 갈래"와 "`formatPosition`과 `file` 갈래"**(위의 문단. 새 갈래 셋과 자리를 이 단계에서 모두 더한다), "종류 수" 26 → 29. `handlers.test.ts`, `undo-roundtrip.test.ts`, `cli`의 `core-entry.test.ts`의 수 29. `testing/commands.ts`: 표본 셋(종류마다 하나)과 `dataAt`가 사전 목록도 찾는 것**뿐이다**(`REJECTED_INPUTS`는 그대로다). (나) 새 파일 `command/dictionary-schemas.test.ts`, `describe('명령 스키마: 사전')`: `testing/dictionary-inputs.ts`의 입력마다 `execute`가 `invalid-command`이고 문구 전체가 같으며 모델이 `toBe`다. 이 단계에는 생성의 것(`words: []`, `dataType` 없음, `file: ""`, 같은 글 둘인 `synonyms`). 받아들여져야 하는 것도 본다: 같은 ID가 둘인 `term.create`의 `words`, 글 하나인 `synonyms`. (다) `dictionary-ids.test.ts` "사전의 ID와 파일": AC-02의 문장마다 사례 하나. 모델 폴더 문구와 다른 종류 폴더 문구는 전체를 `toBe`. (라) `dictionary-recreate.test.ts` "예제 사전 다시 만들기": AC-04 전부(차례로, `batch` 하나로, 용어를 도메인보다 먼저 하나씩이면 `R02`의 `validation`). (마) `dictionary-refusals.test.ts` "거부 문구: 사전": 부록 B의 명령 행 가운데 생성으로 일으키는 것(`file` 없음, 폴더 없음, `id-taken` 셋, 고칠 수 없는 항목, 두 폴더 문구)을 실제 명령으로, 같은 명령을 `batch`의 둘째로 넣어 `index`와 접두까지. 거부 순서(FR-01의 끝 줄)를 두 거부가 함께 걸리는 명령으로 쌍마다. **구현**: `schemas.ts`, `types.ts`, `registry.ts`, `ids.ts`(재료는 `firstSlug`), `paths.ts`(새 사전 파일의 경로와 폴더 판정. `listReservedFiles`는 그대로), `handlers/dictionary.ts`.
- [x] 1.5 **깨뜨려 확인할 것**: (1) `SAVED_LISTS`에 사전을 넣음(바깥 사전이 거부된다) (2) 사전을 `held`에만 두고 쓰지 않음 (3) 대소문자 쌍을 다섯 목록으로만 (4) `before`의 사전 경로를 지우지 않음, 매니페스트를 지움 (5) 새 경로를 "`before`의 사전에 없음"으로 판단("저장 넷"의 넷째가 거부로 바뀐다) (6) **ID 재료**: 슬러그가 빈 재료에서 다음 재료로 가지 않음(`!!!` + `customer`가 `word`), 순서를 `name` 먼저로, 용어가 `name`을 `physicalName`보다 먼저 (7) 단어와 용어의 이름 공간을 합침 (8) 들어갈 항목: 빈 배열 목록을 "없음"으로, 언제나 첫 항목, `file`을 대소문자 접어 견줌 (9) **거부되는 자리**: `entities-old`를 안으로 봄(접두 비교), `Layouts`를 밖으로, `entities/dict`를 밖으로, `[.]`이나 `billing`의 `[..]`를 받아 줌, `billing`의 `[subtypes]`를 연 폴더 기준으로 견줌, 사전 항목이 이미 있는데도 폴더를 따짐 (10) `reservedFiles`와 처음 경로의 대소문자를 보지 않음 (11) 고칠 수 없는 항목을 소유한 뒤 거부(모델이 `toBe`가 아니다) (12) **읽히지 않는 항목**을 `id-taken`이나 대상으로 셈 (13) `id-taken`을 `file`의 `not-found`보다 먼저 (14) 새 항목을 시작 모델의 배열에 넣음 (15) 처리가 `working.mark`를 부름 (16) `'dictionary-target'`의 `noteWork`를 지움 (17) 스키마: `term.create`의 `words`에 `uniqueItems`를 붙임, `synonyms`의 `uniqueItems`를 뺌, `file`의 `minLength`를 뺌.
- [x] 1.6 **검증**: 단계 관문, 증명(`changed`는 5장 표의 단계 1 행), F03·F04 시간 테스트 15번씩(`working.ts`를 고쳤다). 커밋(`Save dictionary files and add the dictionary create commands`).

### 단계 2: 수정·삭제 명령 여섯

**목표**: 9종이 모두 있다(29 → 35종). 부록 B의 명령 문구가 모두 시험된다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-01, FR-02, FR-09, FR-10, FR-12 · **AC**: AC-01, AC-03, AC-11을 닫는다(AC-05, AC-10을 먼저)

- [x] 2.1 **테스트**: `schemas.test.ts`의 `APPENDIX_A`·`TRANSCRIBED`·`tied`(여섯의 행, `set`·`unset`의 필드, `term.update`의 `set.words`)와 "종류 수" 35. 단계 1에서 더한 갈래가 `set` 안의 `synonyms`·`forbiddenWords`·`words`에도 그대로 맞는다(갈래를 더 고치지 않는다). 다른 세 파일의 수 35, `testing/commands.ts`의 표본 여섯. `dictionary-schemas.test.ts`와 `testing/dictionary-inputs.ts`에 AC-01의 나머지 `invalid-command`(`set`에 `id`, `word.update`의 `unset: [name]`, `domain.update`의 `unset: [type]`).
- [x] 2.2 **테스트**: `dictionary-edit.test.ts` "사전 수정과 삭제"(AC-03 전부. 예제의 생성·삭제 `batch`는 `unchanged`, 빈 모델의 같은 `batch`는 `{}` 항목과 `{}\n`). **같은 필드의 `set`과 `unset`**(리뷰 1회차 6): `word.update`(`cust`, `set: { abbreviation: 'NEW' }`, `unset: ['abbreviation']`) 뒤 약어가 `NEW`다(`unset`이 먼저다). 스키마가 이 명령을 거부하면 멈추고 알린다. **빈 수정**: `set`도 `unset`도 없는 것, `set: {}`와 `unset: []`인 것이 세 종류 모두에서 `unchanged`다. `dictionary-save.test.ts`에 AC-11의 명령 사례 전부(나머지 28개의 바이트, `attribute.update` 뒤 사전을 읽지 않음, `undo` 뒤 `removed`). `dictionary-refusals.test.ts`에 대상 `not-found` 셋과 `ambiguous-target` 셋, 그리고 **"부록 B의 명령 행이 모두 표에 있다"**(행 이름 목록으로 단언. AC-01이 닫힌다).
- [x] 2.3 **테스트(먼저)**: `dictionary-references.test.ts` "사전과 참조": AC-05에서 `resolveType` 문장만 뺀 전부(`R02`의 수와 `file`·`path`·문구. 순서는 단언하지 않는다. 묶음의 `written` 여섯, 엔터티 쪽 다섯 목록의 `toBe`, F04와 함께의 두 사례). `dictionary-broken.test.ts` "오류가 있는 사전": AC-10의 명령 사례(겹친 ID, 없는 단어, 오류를 맞바꾸는 삭제, 고칠 수 없는 항목, 읽히지 않는 앞 항목의 `word.update`, 자식에만 남은 `term`). `3`과 `{ id: 5 }`가 낀 사전의 `word.update`는 `changedBroken`으로 본다(두 값이 그대로, 저장한 바이트).
- [x] 2.4 **구현**: `handlers/dictionary.ts`(`applyUpdate`를 쓴다), `schemas.ts`, `types.ts`, `registry.ts`, `working.ts`(빼기, 마지막 항목 뒤 목록 키 지우기).
- [x] 2.5 **깨뜨려 확인할 것**: (1) **`set`을 `unset`보다 먼저**(같은 필드 사례에서 약어가 없어진다) (2) 빈 수정이 항목을 사본으로 바꿔 이력에 듦 (3) `words`·`synonyms`를 합침 (4) `domain.update`의 `set.type`이 `physicalTypes`를 지움 (5) 마지막 항목을 지운 뒤 `words: []`를 남김, 빈 사전 항목을 목록에서 뺌 (6) 겹친 ID에서 첫 것을 고침 (7) 읽히지 않는 앞 `{ id: w }` 때문에 `ambiguous-target` (8) `not-found`와 `ambiguous-target`의 순서 (9) 삭제가 가리키는 쪽의 `term`·`domain`을 함께 비움(연쇄) (10) 사전 명령이 엔터티 항목을 사본으로 바꿈(`toBe`가 깨진다) (11) 고친 항목을 제자리에서 고침(얼린 모델에서 `internal`) (12) 예제의 생성·삭제 묶음이 바뀐 명령으로 남음 (13) 대상 색인을 하위 명령마다 다시 만듦 (14) 지운 ID가 색인에 남아 같은 묶음의 재생성이 `id-taken` (15) 깨진 항목 `3`을 고치는 김에 걸러 냄.
- [x] 2.6 **검증**: 단계 관문, 증명, F03·F04 시간 테스트 15번씩. 커밋(`Add the dictionary update and delete commands`).

### 단계 3: 색인, 분해, 이름의 기준, 타입 풀기

**목표**: `decomposeTerm`, `namingFor`, `resolveType`이 공개돼 있고 색인과 기준 함수가 하나씩 있다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-02, FR-03, FR-04, FR-05, FR-06, FR-09, FR-11, FR-12 · **AC**: AC-05, AC-07, AC-08을 닫는다(AC-06, AC-10, AC-12를 먼저) · **독립 리뷰 대상**

- [x] 3.1 **독립 참조(구현보다 먼저)**: `testing/naive-decompose.ts`. FR-03의 정규화와 FR-04의 글만 보고: 모든 분해를 재귀로 늘어놓아 FR-04의 순서로 정렬하고(앞 50개, 그 수로 `truncated`), 분해가 없으면 조각(단어 하나 또는 코드 포인트 하나)의 모든 덮기를 늘어놓아 세 기준으로 고른다. 늘어놓은 것이 2,000개를 넘으면 `too-many`다(결정 9). `testing/naive-decompose.test.ts`, `describe('분해의 참조 구현')`: 스펙의 예(`부서장`, `부서장명`, `가나다라`, `상위카테고리번호`)가 참조에서 그대로 나오고, 이름이 같은 단어 8개와 `가` 8개는 `too-many`이며, 그 파일이 값을 가져오지 않는다.
- [x] 3.2 **테스트**: `dictionary/read.test.ts`, `describe('사전 읽기')`: FR-03 표의 행마다 "읽는 법"과 "아니면" 한 쌍씩, 정규화(NFC, `\s` 빼기, 대소문자를 가림, 코드 포인트 단위)와 경계. `dictionary/dictionary-index.test.ts`, `describe('사전 색인')`: 사전 순서, 겹친 ID의 첫 것, 동음이의어 모두, 용어 물리명의 세 갈래, 이름 묶음의 내용(물리명 → 도메인 집합, 앞 3개와 나머지 수), `'dictionary-index'`의 하한(단어 + 용어 + 도메인 + `words` 칸 이상)과 1,000·2,000의 비 2.2 이하. **기억**(결정 3): 같은 모델에 두 번 물으면 만들기 1번, 항목이 같은 다른 배열도 1번, 항목 하나를 새 객체로 바꾸면 다시 1번, **앞 항목이 같은 세 모델**(`[S, A2]`, `[S, B2]`, `[S]`)을 번갈아 물어도 답이 저마다의 새로 만든 답과 같고 저마다 1번씩만 만든다, 사전 항목 0개인 모델 둘이 섞이지 않는다. 색인의 값 어디에도 사전 항목 객체가 없다(색인을 걸어 항목 객체와 `===`인 값이 없음을 본다. 거둬지는지는 테스트로 단언하지 않는다). **구현**: `read.ts`, `text.ts`, `dictionary-index.ts`.
- [x] 3.3 **테스트**: `dictionary/decompose.test.ts` "분해": AC-06에서 `checkNaming`의 떼어 낸 결과만 뺀 전부. **안 맞은 조각의 갈림**(리뷰 1회차 6): 단어 `가나`, `나다`에서 `가나다`는 `["다"]`다(`["가"]`가 아니다: 안 맞은 수와 조각 수가 같고, 처음 갈리는 자리에서 단어가 앞선다). **큰 모호함과 경계(참조 없이)**: 이름이 `명`인 단어 50개에서 `명`은 후보 50개에 `truncated: false`, 51개에서는 후보 50개에 `truncated: true`이고 두 경우 모두 후보가 사전 순서다. `가` 100개(AC-06). 일의 식: `'dictionary-walk'`가 후보 수 이상이고 (후보 수 + 1) × n 이하, `'dictionary-lookup'`이 n 이상이고 n × min(n, W) 이하(n과 W는 사례의 데이터에서 셈한다). `dictionary/decompose-random.test.ts` "분해: 참조와 견주기": 고정한 씨앗 200개(`DECOMPOSE_SEEDS=<n>`, `DECOMPOSE_FROM=<m>`. F04의 `PHASE_SEEDS`와 같은 꼴)의 작은 사전(글자 4종, 단어 8개 이하, 같은 이름의 단어 둘 이하, 약어 없는 단어 포함)과 이름(6 코드 포인트 이하)에서 답 전체(`status`, 후보의 순서, `truncated`, `unmatched`)가 3.1과 `toEqual`이다. `too-many`인 씨앗은 건너뛰어 세고 **견준 씨앗이 90% 이상**, `matched`·`unmatched`·`blank`가 각각 한 번 이상, 후보가 둘 이상인 것과 안 맞은 조각이 둘 이상인 것이 각각 한 번 이상 나왔음을 단언한다. **구현**: `decompose.ts`(명시적 스택), `naming.ts`의 `decomposeTerm`.
- [x] 3.4 **테스트**: `dictionary/naming-for.test.ts` "이름의 기준"(AC-07 전부, 일곱 상태의 네 키, 예제 속성 아홉의 재현). **`term`을 준 못 쓰는 이름**(리뷰 1회차 6): 이름이 공백뿐인 용어 `t`와 `{ name: '  ', term: 't' }`는 `term-name`이고 후보가 그 용어다(`term`도 `blank`도 아니다). 날것 401 코드 단위인 이름과 `term: 'cust_no'`, 정규화해 101 코드 포인트인 이름과 `term: 'cust_no'`도 `term-name`이고(`too-long`이 아니다), 같은 이름에 `term: 'nope'`은 `unknown-term`, `term` 없이는 `too-long`이다. `dictionary/resolve-type.test.ts` "타입 풀기"(AC-08 전부와 FR-06의 (1)~(4)마다, `dbms`가 글이 아닌 경우, `type`이 다른 객체). 두 파일에 떼어 낸 결과(돌려받은 것을 고친 뒤 다시 부른 답과 모델의 직렬화). `dictionary-references.test.ts`에 `domain.update` 뒤 `resolveType`의 새 값(AC-05가 닫힌다). `dictionary-broken.test.ts`에 세 함수의 "던지지 않음"과 겹친 ID·읽히지 않는 앞 항목의 `decomposeTerm`. `cli`의 `core-entry.test.ts`에 값 셋과 타입("공개 이름"). **구현**: `types.ts`, `basis.ts`, `resolve.ts`, `naming.ts`, `src/index.ts`.
- [x] 3.5 **깨뜨려 확인할 것**: (1) **후보의 순서**: 짧은 단어부터, 동음이의어를 사전 역순으로, 너비 우선으로 (2) **한도의 경계**: 날것 400을 `>=`로·정규화 뒤에 검사, 코드 포인트 100을 `>=`로·코드 단위로 셈, 약어 100을 `>=`로·101을 약어로, 후보 50을 49·51로, 정확히 50개일 때 `truncated: true` (3) NFC를 뺌, 공백을 남김, 대소문자를 접음 (4) **안 맞은 조각**: 긴 것부터 집음(`가나다라` → `다`, `라`), 조각 수 기준을 뺌, 이어진 조각을 묶지 않음, **갈리는 자리에서 안 맞은 것을 단어보다 앞세움**(`가나다` → `가`) (5) 약어 없는 단어의 후보에 `physicalName`을 빈 글이나 `undefined` 키로 둠 (6) 겹친 ID의 뒤 것을 씀, **읽히지 않는 앞 항목**이 ID를 차지함 (7) **적은 `term`은 그 용어 하나**: 이름이 같은 다른 용어도 후보에 넣음, `term-name`의 후보를 비움, 용어가 있는데 분해 후보도 냄, 이름으로 찾은 후보를 51개 냄 (8) **못 쓰는 이름의 순서**: `term`을 보기 전에 `blank`·`too-long`으로 돌아감, 둘 다 비었으면 "같다"로 보아 `term` (9) 용어 물리명: `words` 일부에만 약어가 있어도 이음, `physicalName`보다 `words`를 먼저 (10) **`domain`이 `type`을 이긴다**: `type`을 먼저 봄, 없는 도메인에서 속성 `type`으로 넘어감, `physicalTypes`를 `in`으로 읽음(`constructor`), `length: 0`을 실음, `type`을 모델의 객체로 돌려줌 (11) 기억: 첫 항목만 따라감(`[S, A2]`의 색인이 `[S, B2]`에 쓰인다), 깊이를 보지 않음(`[S]`에 `[S, A2]`의 색인) (12) 후보가 색인의 배열을 그대로 돌려줌 (13) 세 종류의 `noteWork`를 하나씩 지움.
- [x] 3.6 **검증**: 단계 관문, 증명, `DECOMPOSE_SEEDS=5000`으로 한 번(견준 수를 7장에). 커밋(`Add the dictionary index, decomposeTerm, namingFor and resolveType`).

### 단계 4: 준수 검사 `checkNaming`

**목표**: `checkNaming`이 공개돼 있고 `namingFor`와 같은 기준 함수·색인을 쓴다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-03, FR-07, FR-09, FR-11, FR-12 · **AC**: AC-06, AC-09, AC-10을 닫는다(AC-12를 먼저) · **독립 리뷰 대상**

- [x] 4.1 **독립 판정(구현보다 먼저)**: `testing/naming-oracle.ts`. FR-03~FR-07의 글에서 따로 적는다: 자기 정규화와 읽기, 재귀로 모든 분해(결정 9의 한도와 `too-many`), FR-05의 표로 기준 고르기, FR-07의 1~4. 답은 속성마다 `{ outcome: 'compliant' | 'violation' | 'unassessable', kinds: string[] }`다. 코어의 어떤 값도 가져오지 않는다(3.1의 참조도 가져오지 않는다). `testing/naming-oracle.test.ts`, `describe('준수 판정의 참조')`: AC-09의 손으로 쓴 사례 여섯(같은 후보, 적은 용어만, 섞인 후보 셋)과 4.2의 "글자 그대로의 약어"가 판정에서 그대로 나오고 `import` 줄이 `import type`뿐이다.
- [x] 4.2 **테스트**: `dictionary/check-naming.test.ts` "준수 검사": AC-09의 굵은 글씨 묶음마다 `describe` 안의 테스트 묶음 하나(예제의 수와 첫 위반, 종류마다, 같은 후보, 도메인 문구의 나머지, 적은 용어만, `domain`이 이긴다, 판정 불가, 섞인 후보, 범위, 이주, 여러 분해, 목록과 순서에 달려 있지 않음, 용어 검사, 준수율, 순서와 `positions`). 문구는 전체를 `toBe`, `expected`는 `toEqual`, 세 수와 `rate`는 사례마다 단언한다. **글자 그대로의 약어**(리뷰 1회차 6): 단어 `가`(약어 `A_`), `나`(약어 `_B`)에서 이름 `가나`에 물리명 `A___B`인 속성은 준수이고(`A_` + `_` + `_B`), `A_B`와 `A__B`는 `abbreviation`이며 `expected.physicalNames`가 `["A___B"]`다. 떼어 낸 결과(`expected`를 고친 뒤 다시 부른 답. AC-06이 닫힌다). **따라가기의 일**(리뷰 1회차 4, 2회차. AC-12의 사례를 먼저. `./follow.js`와 `../work.js`를 감시한다. n, m, K, 닿는 상태의 수 S는 테스트가 사례의 데이터에서 셈한다): 어느 사례에서나 **(가) 진입 함수 `followPhysicalName`의 호출이 그 속성에 정확히 1번**(분해가 기준이고 범위가 `logical`이 아니며 물리명이 있는 대상 속성마다 1번, 그 밖의 속성에는 0번), **(나) `'dictionary-follow'`가 S × 2K 이하**(상태마다 약어 집합 찾기 K번과 옮기기 K번까지), (다) 식 (n + 1) × (m + 1) × max(K, 1) 이하, (라) 그 속성의 사전 종류 합이 100,000 이하(AC-12의 상한)다. `'dictionary-lookup'`은 따로 n 이상이고 n × min(n, W) 이하다. **한 길 사례**(AC-12): 단어 `가`(`A`), `가가`(`AA`), 이름 `가` 100개. 물리명이 `A` 100개를 `_`로 이은 것(m = 199)이면 **준수**, 그 끝에 `X`를 붙인 것(m = 200)이면 **`abbreviation`**이다. K = 2, 닿는 상태는 (i, 2i)뿐이라 S = 101이고 (나)는 404, (다)는 40,400과 40,602다(`AA`는 어디서도 맞지 않아 길이 하나다. 따라가기를 두 번 하면 약 598·596칸이라 식으로는 잡히지 않고 (가)와 (나)가 잡는다). 하한은 n이다. **모이는 길 사례**: 단어 `가`(`A`), `가가`(`A_A`), 이름 `가` 30개(n = 30). 물리명이 `A` 30개를 `_`로 이은 것(m = 59)이면 **준수**, 그 마지막 `A`를 `B`로 바꾼 것이면 **`abbreviation`**이다. 어느 쪼개기로 가도 이름의 자리 i는 물리명의 자리 2i에 닿으므로 S = 31, K = 2((1, 1)과 (2, 3))이고 (나)는 124, (다)는 31 × 60 × 2 = 3,720이다. 쪼개기는 F(31) = 1,346,269가지이고 위반 사례에서는 모든 길이 끝에서 막히므로, 닿은 (i, j)를 기억하지 않는 구현은 적어도 F(30) = 832,040칸을 써서 (나)와 (다)를 모두 넘는다(준수 사례는 첫 길에서 끝날 수 있어 이 변이의 관문이 아니다).
- [x] 4.3 **테스트**: `dictionary/check-naming-random.test.ts` "준수 검사: 따로 만든 판정과 견주기": 고정한 씨앗 300개(`NAMING_SEEDS=<n>`, `NAMING_FROM=<m>`)의 AC-09가 적은 크기의 사전(같은 이름의 단어 둘 이하. `_`가 든 약어 포함)과 속성에서 속성마다 결과와 `kind` 목록이 4.1과 같다. `too-many`인 속성은 건너뛰어 세고 **견준 속성이 90% 이상**, **준수·위반·판정 불가가 각각 한 번 이상**, 용어 기준과 분해 기준이 각각 한 번 이상, 다섯 `kind`가 각각 한 번 이상 나왔음을 단언한다. `namingFor`의 `status`와 위반 종류의 맞음(AC-09의 "덧붙여")도 여기서 본다. 같은 씨앗에서 사전 항목의 순서를 뒤집은 모델의 결과와 `kind`가 같다. 시간 단언은 없다.
- [x] 4.4 **테스트**: `dictionary/shared-basis.test.ts`, `describe('이름의 기준: 같은 내부 함수')`: `./basis.js`의 `basisOf`를 바꿔치기하면 `namingFor`와 `checkNaming`의 답이 함께 바뀌고, 한 `checkNaming`에서 색인 만들기가 1번이다. `dictionary/read-validator.test.ts` "오류가 있는 사전: 검증기와 같은 읽기": AC-10의 두 무작위 비교(`readEntity`의 일곱 값, 스키마를 지키는 속성에서 `R02`의 자리). `dictionary-broken.test.ts`에 AC-10의 나머지(없는 도메인, 분모의 사례마다 `checked`, 조회의 공개 타입 모양, getter와 Proxy, `buildIndex`를 던지게 한 빈 답 넷). `cli`의 `core-entry.test.ts`에 `checkNaming`과 타입("공개 이름").
- [x] 4.5 **구현**: `follow.ts`(진입 함수는 `followPhysicalName` 하나이고 `check.ts`가 모듈을 거쳐 부른다. 4.2의 감시), `check.ts`, `messages.ts`, `naming.ts`의 `checkNaming`, `src/index.ts`. 위치는 `validate/issues.ts`의 `placeIssue`와 같은 방법으로 채운다.
- [x] 4.6 **깨뜨려 확인할 것**: (1) **같은 후보**: 물리명과 도메인을 서로 다른 후보에 맞춰도 준수(`(CUST_NO, code)`) (2) 적은 `term` 대신 이름 묶음 전체를 기준으로(`term: t1`의 `(CUSTOMER_ID, code)`가 준수) (3) **`domain`이 이긴다**: 함께 적힌 `type` 때문에 `path`가 `…/type`, 바탕 + `type`이 위반 (4) **섞인 후보**: 표의 둘째 줄과 셋째 줄을 바꿈(`(X, code)`가 `domain`), 넷째 줄을 `unassessable`로(`(X, number)`), 약어 없는 단어가 든 분해가 있는데 `X`를 `abbreviation`으로, 준수인 분해가 있는데 `unassessable`로 (5) 분해 기준을 50개 목록으로 판정(`A51`이 위반), 사전 순서에 따라 답이 달라지게 (6) **문구의 나머지**: 도메인 문구에 `moreDomains`를 그대로 씀(1 → 0, 4 → 2), 물리명 문구가 넷을 찍음, 잘린 목록에서 `at least`를 뺌, 0일 때 `(and 0 more)`를 붙임 (7) **기준 3개**를 2·4개로, 겹친 기준을 따로 셈 (8) 판정 불가를 `checked`에 넣음, `rate`를 반올림(66.6 → 66.7), `checked` 0에서 0을 냄 (9) 롤네임이 아닌 이주 속성을 셈, 롤네임 속성의 도메인을 봄, `migratedFrom: [null]`을 이주로 읽음 (10) `scope: logical`에서 도메인을 안 봄, 엔터티의 범위를 무시 (11) `term: 5`를 `term`으로, `name` 없는 엔터티를 뺌, `id` 없는 엔터티를 셈 (12) 순서: `domain`을 `abbreviation` 앞에, 파일 순을 목록 순으로 (13) 용어 검사를 세 수에 셈, `physicalName`만 있는 용어도 알림 (14) 따라가기: 이름이 끝났는데 P가 남아도 같다고 봄(끝의 `X`), `_`를 확인하지 않음, 10,099를 넘는 P를 따라감 (15) **P를 `_`로 쪼개 약어와 견줌**(`A___B`가 위반이 된다), 약어의 앞뒤 `_`를 떼고 견줌(`A_B`가 준수가 된다) (16) **따라가기를 두 번 함**(답은 같다. 4.2의 (가) 호출 1번과 한 길 사례의 (나) 404가 실패한다), **닿은 (i, j)를 기억하지 않음**(답은 같다. 모이는 길의 위반 사례에서 (나) 124와 (다) 3,720이 실패한다), 범위가 `logical`이거나 물리명이 없는 속성에도 따라감((가)의 0번) (17) 따라가기의 찾기를 `'dictionary-lookup'`으로 셈(식의 종류가 섞인다) (18) 용어 위반에 `entity`를 실음, `unknown-word`가 아닌 것에 `unmatched`를 실음 (19) 공개 함수의 `catch`를 뺌 (20) `'dictionary-follow'`의 `noteWork`를 지움.
- [x] 4.7 **검증**: 단계 관문, 증명, `NAMING_SEEDS=5000`으로 한 번(견준 수를 7장에). 커밋(`Add checkNaming with the three outcomes`).

### 단계 5: 일의 양과 시간

**목표**: FR-11의 한도가 0이 아닌 하한과 함께 시험되고 시간 관문 셋이 있다. 이 단계의 테스트는 대부분 쓰자마자 통과하므로 5.4의 변이로 실패를 본다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-11 · **AC**: AC-12를 닫는다

- [x] 5.1 **테스트**: `dictionary/naming-work.test.ts` "사전 일의 양"(**`../work.js`**를 바꿔치기해 종류별로 센다. `work.ts`는 한 폴더 위 `command/`에 있다. AC-12의 "일의 양" 전부). 사례마다 **하한 → 상한이나 비** 순이다: 속성 1,000·2,000개(색인을 뺀 칸이 속성 수 × 이름의 자리 수 이상, 비 2.2 이하), 색인 1,000·2,000(3.2의 것), 사전만 늘림(색인을 뺀 칸이 같고 0이 아니다), 색인의 기억(`namingFor` 두 번에 1번, `attribute.update` 뒤 0번, `word.update` 뒤 1번), 끝까지 덮이지 않는 접두(100칸 이상 400칸 이하, `unmatched`가 `["나"]`), **따라가기**(4.2의 네 단언 (가)~(라)를 그대로, `./follow.js`도 감시한다. 한 길 사례 둘: 호출 1번, `'dictionary-follow'`가 100 이상이고 400 이하(S = 100. 7장 단계 5), 식 40,400·40,602 이하, `'dictionary-lookup'`이 100 이상 200 이하, 합이 100,000 이하, 결과는 준수와 `abbreviation`. 모이는 길 사례 둘: 호출 1번, `'dictionary-follow'`가 30 이상이고 120 이하(S = 30), 식 3,720 이하, 결과는 준수와 `abbreviation`. 속성 1,000개 모델에서 호출 수가 "분해가 기준이고 범위가 `logical`이 아니며 물리명이 있는 대상 속성"의 수와 같다), 이름이 같은 용어 30,000개와 15,000개(색인을 뺀 칸이 같고 15,000 이상, `checked` 15,000, `expected`의 수), 날것의 길이(10칸 이하이고 색인 만들기 0번, `too-long`), 1,000,000 코드 단위의 약어. 명령 쪽: 사전 항목 n개와 2n개에서 `word.update`의 `'dictionary-target'`이 n 이상이고 비 2.2 이하다.
- [x] 5.2 **테스트**: `dictionary/naming.perf.test.ts`(테스트 둘: FR-11의 모델, 이름이 같은 용어 모델. 각각 준비 1회 뒤 5회 중 가장 빠른 것이 1,000 ms 미만이고, 구간 밖에서 `checked`·`compliant`·`unassessable`과 위반 속성 수를 단언한다. 사전 항목은 회마다 새 객체다). 모델은 `loadModel` 없이 메모리에서 만든다.
- [x] 5.3 **테스트**: `command/dictionary-command.perf.test.ts`(**이 테스트 하나만**: 단어 2,000·용어 6,000이 한 파일인 사전에서 `definition`을 두 값으로 번갈아 바꾸는 `word.update`가 3,000 ms 미만, 구간 밖에서 `ok: true`와 `issues` 0개). 제한 시간 60초를 명시하고 잰 값을 `annotate`로 남긴다. **가장 빠른 값이 2,000 ms를 넘으면 한도를 건드리지 말고 알린다.**
- [x] 5.4 **깨뜨려 확인할 것**: (1) `command/dictionary/`와 사전 도우미의 `noteWork(`를 모두 `void (`로: 일의 테스트가 모두 실패 (2) 종류 하나의 호출만 지움(다른 종류의 양수가 가리지 않는다) (3) 색인을 부를 때마다 다시 만듦 (4) 이름 묶음을 쓰지 않고 속성마다 같은 이름의 용어를 훑음("이름이 같은 용어"의 같은 칸과 1,000 ms) (5) 덮이지 않는 자리로 걸어 들어감(400칸) (6) 날것의 길이를 정규화 뒤에 봄(10칸) (7) 따라가기를 두 번 함(호출 1번과 한 길 사례의 404가 실패), 닿은 (i, j)를 기억하지 않음(모이는 길의 위반 사례가 124와 3,720을 넘는다: 적어도 832,040칸), 따라가기가 동음이의어마다 따로 감(상태마다 2K를 넘는다) (8) 대상 색인을 훑어서 찾음 (9) 시간 한도를 1 ms로(재는지만 본다).
- [x] 5.5 **검증**: 단계 관문, 증명, 새 시간 테스트 둘 15번씩. `pnpm test`가 기준선보다 얼마나 늘었는지 7장에 적고 리드에게 알린다. 커밋(`Gate the work and time of the dictionary functions`).

### 단계 6: `checkNamingProject`와 CLI `check-naming`

**목표**: `erdmaker check-naming <dir>`이 FR-08대로 찍고 끝난다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-08, FR-12 · **AC**: AC-13을 닫는다

- [x] 6.1 **테스트**: `project/naming.test.ts`, `describe('check-naming: checkNamingProject')`: 결과가 `validateProject`의 것과 `toEqual`(`naming`을 뺀 값), 오류 없는 모델에만 `naming` 키(오류 있는 모델은 `'naming' in`이 `false`), `id`가 같은 두 모델 모두에 `naming`, 기록하는 어댑터에서 파일마다 읽기 1번, 어댑터의 실패는 거부. `project`의 기존 테스트는 그대로 통과한다. **구현**: `project/validate.ts`(안쪽 반복), `project/naming.ts`, `src/index.ts`. `cli`의 `core-entry.test.ts`에 `checkNamingProject`와 `NamingProjectResult`("공개 이름").
- [x] 6.2 **테스트**: `cli`의 `check-naming.test.ts`, `describe('check-naming')`(`bin`을 자식 프로세스로. AC-13의 문장마다 사례 하나: stdout·stderr 전체와 종료 코드). `cli`의 `validate.test.ts`: "no arguments"와 모르는 명령의 문구만 FR-08의 것으로("사용법"). `validate`의 예제 출력이 전과 같다. **구현**: `main.ts`(`okLines`와 같은 판정으로 모델을 고른다. `oneLine`과 종료 코드의 길은 그대로 쓴다).
- [x] 6.3 **깨뜨려 확인할 것**: (1) 위반이 있으면 종료 1 (2) 검증 오류가 있는 모델도 검사해 줄을 찍음 (3) `P01`에 걸린 모델의 `Naming:` 줄을 찍음 (4) `<n>`에 `unassessable`을 셈, 용어 위반을 뺌 (5) `toFixed(1)`을 뺌 (6) `naming`을 `undefined` 값의 키로 둠 (7) 모델을 두 번 읽음 (8) `validate`에 폴더가 없을 때의 문구를 새 사용법으로 바꿈 (9) 위반 줄을 `oneLine` 없이 찍음 (10) 위치 없는 위반에 `:undefined:undefined`.
- [x] 6.4 **검증**: 단계 관문, 증명(`changed`에 `validate.test.ts`). 커밋(`Add erdmaker check-naming`).

### 단계 7: 문서와 마무리

**목표**: 문서가 FR-12, FR-13대로이고 모든 AC가 닫혔다. · **위험**: 낮음 · **상태**: 완료 · **요구사항**: FR-12, FR-13 · **AC**: AC-14, AC-15를 닫는다

- [x] 7.1 `docs/format-v0.md`: "사전" 절에 ID의 재료, 새 사전 파일의 자리, 물리명을 잇는 규칙(약어를 그대로 `_`로)과 `docs/specs/core-dictionary.md`를 가리키는 문장. "열린 질문"의 수만 건 사전 항목에 스펙 2장의 잰 값과 같은 가리킴.
- [x] 7.2 `CLAUDE.md`: "지금 상태"에 F05까지, 명령 35종과 사전 명령 9종, 네 함수, `cli`의 두 명령. "사전 명령은 아직 없다(F05)."를 지운다. "명령" 절에 `### erdmaker check-naming <dir>`(출력 두 꼴, 종료 코드). `pnpm exec prettier --write CLAUDE.md`.
- [x] 7.3 `docs/stage1-backlog.md`: F05에 상태 줄(`- **상태**: 완료 (2026-11-29, PR #8). 스펙·분석·계획·결정 기록은 …의 `core-dictionary.md`.` F04의 줄과 같은 모양), 범위와 수용 기준의 두 문장을 **FR-13의 글 그대로** 바꾸고, F06에 "**F05에서 넘어온 것**: …" 한 줄을 FR-13의 글 그대로 더한다. PR 번호가 `#8`이 아니게 되면 리드가 이 줄과 5장의 스크립트를 함께 고친다.
- [x] 7.4 **앞 스펙 대조표**(자리마다 고친 글을 읽고 표시한다. 고친 자리는 F05 스펙을 가리킨다): [x] F03 FR-09 "다섯 목록 … 쓰지도 지우지도 않는다" [x] F03 FR-09 대소문자 규칙의 "다섯 목록" [x] F03 FR-06 "그 넷뿐이라 이것으로 충분하다"(결정 21) [x] F03 FR-05 이름 공간 [x] F03 FR-04 "처리가 스스로 거부하는 것" [x] F03 부록 B의 `<kind>` [x] F04 FR-11 "26종" [x] F04 AC-01 "17종과 9종" [x] F02 FR-11의 사용법 문구 둘.
- [x] 7.5 **검증**: 5장의 AC별 확인 전부, 단계 관문, 증명, 시간 테스트 넷 15번씩. 커밋(`Document the dictionary commands and check-naming`). 리드에게 넘긴다.

## 5. 품질 관문

모두 저장소 루트에서 Bash 4.4 이상으로 실행한다. **판정은 괄호 묶음의 종료 상태다.** 뒤에 `echo`를 붙이지 않는다. 명령은 한 줄에 하나씩 두고 F04 계획 5장이 금한 꼴(`test -z "$(…)"`, 부정한 `grep`, `{ A; B; } | C`, 빈 배열의 `${#a[@]}`, `-r` 없는 `xargs`)을 쓰지 않는다.

### 단계 관문 (모든 단계의 "검증"에서)

```bash
(set -euo pipefail
 base=$(cat docs/handoff/core-dictionary-base.txt)
 git rev-parse --verify --quiet "$base^{commit}" > /dev/null
 spec=$(cat docs/handoff/core-dictionary-spec.txt)
 git merge-base --is-ancestor "$spec" HEAD
 git diff --quiet "$spec" -- docs/specs/core-dictionary.md
 git diff --cached --quiet "$spec" -- docs/specs/core-dictionary.md
 rm -rf ./packages/core/dist ./packages/cli/dist ./packages/mcp/dist ./packages/web/dist
 pnpm build
 pnpm test
 pnpm lint
 pnpm validate:format
 out=$(find packages/core/dist packages/cli/dist packages/mcp/dist \
   \( -name '*.test.*' -o -path '*/testing/*' \))
 test -z "$out"
 kept=(format packages/core/src/generated packages/core/src/validate/rules
   packages/core/src/model/serialize-item.ts packages/core/src/command/model-shape.ts
   packages/core/package.json packages/cli/package.json pnpm-lock.yaml
   .github/workflows/ci.yml)
 git diff --quiet "$base" -- "${kept[@]}"
 git diff --cached --quiet "$base" -- "${kept[@]}"
 extra=$(git status --porcelain --ignored -- format packages/core/src/generated \
   packages/core/src/validate/rules)
 test -z "$extra"
 staged=$(git diff --cached --name-only -- spikes)
 test -z "$staged"
 t=$(mktemp -d)
 find spikes -type f -print0 | sort -z | xargs -0 -r sha256sum > "$t/files"
 find spikes -type l -printf '%p -> %l\n' | sort > "$t/links"
 cat "$t/files" "$t/links" > "$t/spikes"
 test -s docs/handoff/core-dictionary-spikes-before.sha256
 diff docs/handoff/core-dictionary-spikes-before.sha256 "$t/spikes" > /dev/null
 rm -rf "$t")
```

종료 상태가 0이어야 한다. 순서를 바꾸지 않는다. 0이 아니면 하나씩 따로 돌려 어느 것인지 본다. `pnpm test`의 시간과 테스트 수를 7장에 적는다. `spikes/`의 확인은 일반 파일의 바이트와 심볼릭 링크의 대상, 그리고 스테이징된 것이 없음을 본다.

### "그대로인 것" 증명 (모든 단계)

기준 커밋에 있던 테스트와 도우미 파일 가운데 아래 표에 없는 것이 작업 폴더와 색인 양쪽에서 기준 커밋과 바이트까지 같다. `changed`에는 그 단계까지 표에 든 경로를 모두 적는다(기준 커밋에 없는 경로를 적으면 실패한다).

```bash
(set -euo pipefail
 base=$(cat docs/handoff/core-dictionary-base.txt)
 git rev-parse --verify --quiet "$base^{commit}" > /dev/null
 l=docs/handoff/core-dictionary-prior-tests.list
 t=$(mktemp -d)
 git ls-tree -r --name-only "$base" -- packages > "$t/tree"
 grep -E '(\.test\.ts$|^packages/core/src/testing/)' "$t/tree" > "$t/list"
 diff "$l" "$t/list" > /dev/null
 rm -rf "$t"
 changed=()   # 표의 경로를 그 단계까지 모두
 declare -A ok=()
 allowed=0
 for p in "${changed[@]}"; do
   git cat-file -e "$base:$p"
   if [ -z "${ok[$p]:-}" ]; then ok["$p"]=1; allowed=$((allowed + 1)); fi
 done
 mapfile -t all < "$l"
 kept=0
 keep=()
 for p in "${all[@]}"; do
   if [ -z "${ok[$p]:-}" ]; then keep+=("$p"); kept=$((kept + 1)); fi
 done
 test "$kept" -gt 0
 test "$kept" -eq $(( ${#all[@]} - allowed ))
 git diff --quiet "$base" -- "${keep[@]}"
 git diff --cached --quiet "$base" -- "${keep[@]}")
```

이 표는 FR-12의 표와 같아야 한다(파일도, 고치는 것도). 다르면 FR-12가 옳다.

| 고쳐도 되는 기존 파일 (`changed`에 적는 경로) | 단계 | FR-12의 행과 고치는 것 |
| --- | --- | --- |
| `packages/core/src/command/write-changes.test.ts` | 1 | "저장 넷"의 네 테스트만 |
| `packages/core/src/command/schemas.test.ts` | 1, 2 | `APPENDIX_A`, `TRANSCRIBED`와 자리 목록, `tied`, "배열 갈래"(앞에 갈래 둘. 있던 갈래의 단언은 그대로), "`formatPosition`과 `file` 갈래"(단계 1), 종류 수 26 → 29 → 35. "has the fields of appendix A"와 거부 표(`typeRows` 5, `schemaRows` 13)는 그대로 |
| `packages/core/src/command/handlers.test.ts`, `packages/core/src/command/undo-roundtrip.test.ts` | 1, 2 | 종류 수 26 → 29 → 35 |
| `packages/core/src/testing/commands.ts` | 1, 2 | `SAMPLE_COMMANDS`에 표본 셋과 여섯, `dataAt`. 그 밖(`REJECTED_INPUTS`, `ACCEPTED_INPUTS`, `LINK_REJECTED_INPUTS`)은 그대로 |
| `packages/cli/src/core-entry.test.ts` | 1, 2, 3, 4, 6 | 26 → 29 → 35, 새 공개 이름 |
| `packages/cli/src/validate.test.ts` | 6 | "no arguments"와 모르는 명령의 문구 |

표의 파일에서도 적힌 것 밖의 단언은 바꾸지 않는다(리뷰가 `git diff <기준 해시> -- <파일>`로 본다). 29는 FR-12가 적은 35로 가는 길의 값이다(결정 8). **표에 없는 기존 테스트를 고쳐야 통과한다면 멈추고 알린다.**

### 시간 테스트

| 파일 | 재는 것 | 한도 | `pnpm test`에 더하는 시간(어림) |
| --- | --- | --- | --- |
| `packages/core/src/command/dictionary/naming.perf.test.ts` | FR-11 모델의 `checkNaming`, 이름이 같은 용어 30,000개의 `checkNaming` | 1,000 ms씩 | 약 3초(모델 둘 만들기와 6회 × 약 0.2초씩. 분석 4.2) |
| `packages/core/src/command/dictionary-command.perf.test.ts` | 단어 2,000·용어 6,000 한 파일의 `word.update` | 3,000 ms | 약 6초(6회 × 약 0.85초와 편집기 만들기. 스펙 7장) |
| `unit` 프로젝트의 새 테스트(무작위 비교 셋, 일의 양) | 시간 단언 없음 | — | 약 2초(다른 파일과 함께 돈다. 참조의 한도 2,000이 물음 하나의 일을 묶는다) |

합쳐 약 11초이고 예산은 15초다. 어림이므로 단계 5에서 처음 잰다. 15번 되풀이는 그 시간 테스트가 실행하는 코드를 고친 단계에서만 돌린다: F03의 `editor.perf.test.ts`와 F04의 `sync.perf.test.ts`는 단계 1, 2, 7, 새 둘은 단계 5, 7과 그 뒤 `command/`를 고친 모든 커밋 전이다. **AC-12의 확인 명령은 아래에서 `f`가 새 두 파일인 것이다.**

```bash
(set -euo pipefail
 f=packages/core/src/command/dictionary-command.perf.test.ts   # 또는 위 표의 다른 파일
 for ((i = 1; i <= 15; i++)); do
   pnpm exec vitest run --project perf "$f" ||
     { echo "failed at run $i" >&2; exit 1; }
 done)
```

15번 모두 통과해야 한다. 실패하면 한도를 올리거나 재시도를 더하지 않는다. 1,000 ms와 3,000 ms는 스펙의 것이다.

### AC별 확인 (단계 7)

실행한 명령과 결과는 7장 "단계 7"의 AC 표에 적었다.

| AC | 명령 | 통과 조건 |
| --- | --- | --- |
| AC-01~AC-11, AC-13 | 1장의 표가 적은 `describe` 이름마다 `pnpm exec vitest run --project unit -t '<이름>'` | 통과한 테스트가 1개 이상(0개가 돈 것은 통과가 아니다). AC-01은 "부록 B의 명령 행이 모두 표에 있다"가 그 안에 있다 |
| AC-06, AC-09 (넓힌 무작위) | `DECOMPOSE_SEEDS=5000 pnpm exec vitest run --project unit packages/core/src/command/dictionary/decompose-random.test.ts`, `NAMING_SEEDS=5000 pnpm exec vitest run --project unit packages/core/src/command/dictionary/check-naming-random.test.ts` | 통과(견준 것이 90% 이상이라는 단언 포함). 걸린 씨앗은 고정 사례로 옮긴다 |
| AC-12 | `pnpm exec vitest run --project unit -t '사전 일의 양'`, 위의 시간 테스트 명령(새 두 파일, 15번씩) | 통과, `exit=0`. 잰 값을 7장에 |
| AC-14 | 단계 관문. 증명(`changed`에 표의 전부). 아래 스크립트. `pnpm exec vitest run --project unit packages/cli/src/core-entry.test.ts`. 7.4의 대조표 | 명령은 모두 `exit=0`이고 대조표의 칸이 모두 표시돼 있다 |
| AC-15 | 단계 관문, 아래 `node -e`, `pnpm exec vitest run --project unit packages/cli/src/bundle.test.ts` | 모두 `exit=0` |

```bash
(set -euo pipefail
 sect() { from="$1" to="$2" awk '$0 ~ ENVIRON["from"] {on=1; next}
   on && $0 ~ ENVIRON["to"] {on=0} on' "$3"; }
 has() { grep -qF -- "$1" <<< "$2"; }
 infile() { grep -qF -- "$1" "$2"; }
 gone() { local s=0; grep -qF -- "$1" "$2" || s=$?; test "$s" -eq 1; }
 dict=$(sect '^### 사전$' '^##' docs/format-v0.md)
 open=$(sect '^## 열린 질문$' '^## ' docs/format-v0.md)
 now=$(sect '^## 지금 상태$' '^## ' CLAUDE.md)
 cmd=$(sect '^## 명령$' '^## ' CLAUDE.md)
 f05=$(sect '^### F05 ' '^##' docs/stage1-backlog.md)
 f06=$(sect '^### F06 ' '^##' docs/stage1-backlog.md)
 has 'docs/specs/core-dictionary.md' "$dict"
 has 'standard.yaml' "$dict"
 has 'core-dictionary.md' "$open"
 has '35종' "$now"
 has 'word.create' "$now"
 has 'checkNaming' "$now"
 has 'erdmaker check-naming <dir>' "$cmd"
 gone '사전 명령은 아직 없다' CLAUDE.md
 status=$(grep -F -- '- **상태**: 완료' <<< "$f05")
 has ', PR #8).' "$status"
 has 'core-dictionary.md' "$status"
 has '타입을 DBMS별로 풀기: 속성의 `physical.types`, 도메인의 `physicalTypes` 순으로' "$f05"
 has '용어 넷의 물리명이 단어에서 재현되고' "$f05"
 has '**F05에서 넘어온 것**: 논리 타입을 DBMS 타입 글자로 바꾸는 방언 표' "$f06"
 gone 'DBMS별 물리 타입으로 풀기.' docs/stage1-backlog.md
 gone '예제 모델의 물리명이 재현된다.' docs/stage1-backlog.md
 gone '매니페스트와 사전 항목은 쓰지도 지우지도 않는다' docs/specs/core-commands.md
 gone '그 넷뿐이라 이것으로 충분하다' docs/specs/core-commands.md
 infile 'core-dictionary.md' docs/specs/core-commands.md
 infile '35종' docs/specs/core-relationships.md
 infile 'Usage: erdmaker <validate|check-naming> <dir>' docs/specs/core-model-io.md
 gone 'Unknown command: <명령>. Usage: erdmaker validate <dir>' docs/specs/core-model-io.md)
```

`dependencies` 확인(AC-15): `node -e "const d = require('./packages/core/package.json').dependencies; process.exit(JSON.stringify(Object.keys(d).sort()) === '[\"ajv\",\"yaml\"]' ? 0 : 1)"`가 종료 0이고, `packages/cli/package.json`은 관문의 `kept`가 기준 커밋과 같음을 본다. 앞 스펙의 나머지 자리는 글로 판정할 수 없어 7.4의 대조표가 증명이다. PR 검사(`gh pr checks`)는 리드가 닫는다.

## 6. 위험과 참고

| # | 위험 | 가능성 | 대응 |
| --- | --- | --- | --- |
| 1 | **스펙의 마지막 수정들은 리뷰받지 않았다**(D-02의 3회차 뒤 둘, D-03의 여섯, 계획 리뷰 1회차의 FR-12 보완). FR-07의 판정 표와 따라가기의 식, AC-12의 칸 수는 돌려 본 적이 없다(스펙 7장) | 높음 | 구현자 규칙. 기대값(수, 자리)이 틀리면 같은 조건을 검사하도록 고치고 7장에 적는다(조건을 낮추지 않는다). 칸 수가 식보다 크면 식을 따른다. 규칙이 틀린 것이면 멈춘다. 단계 3, 4의 독립 리뷰와 4.3의 무작위 비교가 첫 실제 확인이다 |
| 2 | 독립 참조(3.1, 4.1)가 구현과 같은 오해를 나눈다. 무작위가 읽기가 갈리는 규칙을 건드리지 않는다 | 중간 | 구현보다 먼저 쓰고 코드를 나누지 않는다(`import` 단언). 읽기가 갈리는 규칙은 무작위에 맡기지 않고 정해진 사례로 본다(2.2, 3.3, 3.4, 4.2의 굵은 글씨). 예제의 수(분석 0장 1의 27·4·23)가 따로 있다 |
| 3 | 단계 1이 크다(저장, 작업 상태, ID, 새 파일, 생성 셋, `schemas.test.ts`의 새 갈래) | 중간 | 하루를 넘길 것 같으면 알린다. 사례를 줄이지 않는다. 리드가 정하면 1.1(저장)을 먼저 커밋 하나로 떼고 AC는 그대로 단계 1에서 닫는다 |
| 4 | `working.ts`의 변경이 F03·F04의 길을 느리게 하거나 일의 수를 바꾼다 | 중간 | 사전 색인은 사전 명령이 물을 때만 만든다. 0칸은 알리지 않는다. `phase-editor.test.ts`, `batch.test.ts`, `cascade-work.test.ts`, `writable.test.ts`가 그대로 통과해야 하고 단계 1, 2에서 앞 시간 테스트를 15번 돌린다 |
| 5 | 시간 예산(15초)과 3,000 ms 관문은 어림이다. 분석의 값은 5분의 1 크기에서 잰 것이 아니다 | 중간 | 단계 5에서 잰다. 2,000 ms를 넘거나 더한 시간이 15초를 넘으면 알린다. "전" 직렬화를 기억하는 최적화(분석 4.1)는 `writable.test.ts`에 닿으므로 구현자가 고르지 않는다 |
| 6 | 색인의 기억은 항목 객체를 제자리에서 고친 모델(손으로 만든 얼지 않은 모델)에서 낡는다. 사슬의 마디와 색인은 그 목록의 항목이 **모두** 살아 있는 동안 남는다(편집 이력이 옛 항목을 잡고 있으면 옛 색인도 남는다) | 낮음 | 앞은 스펙이 정한 조건이다(FR-03). 편집기는 제자리에서 고치지 않고 테스트는 항목을 새 객체로 바꾼다. 뒤는 살아 있는 모델의 것만 남는다는 뜻이고 이력의 깊이만큼이다(결정 3). 7장에 한계로 적는다 |
| 7 | 방지선의 표시(`// work-ok:`)가 `command/dictionary/`에서 늘어 뜻을 잃는다 | 중간 | 글 다루기를 `text.ts`에 모은다. 표시의 이유는 "한 이름", "한 결과(후보 50개까지)", "기준 3개" 가운데 하나여야 하고 사전이나 엔터티 목록의 크기에 닿는 줄에는 달지 않는다(리뷰가 표시마다 읽는다) |
| 8 | 저장이 모델 폴더 밖의 파일을 쓰고 지운다 | 낮음 | 테스트는 메모리 어댑터와 임시 폴더에서만 돈다. 새 경로의 보호와 "`before`가 가졌던 경로만 지운다"를 1.1이 고정한다 |

**구현할 때 참고**: 분석의 실험 스크립트 폴더는 사라졌을 수 있다. 없으면 분석 본문만으로 진행한다. 테스트 도우미는 `src/testing/`에만 두고 상대 경로 가져오기에 `.js`를 쓴다(`command/dictionary/` 아래의 테스트에서 `work.ts`는 `../work.js`, 같은 폴더의 것은 `./basis.js`다). 헷갈리기 쉬운 것: 이름의 한도는 날것 400 **코드 단위**와 정규화한 100 **코드 포인트**, 약어는 100 **코드 단위**다. `namingFor`의 후보는 50개까지지만 `checkNaming`의 기준은 이름 묶음 전체다. `expected`의 나머지 수와 문구의 나머지 수는 따로 센다. 약어는 글자 그대로다(`_`가 들어 있어도 쪼개지 않는다). `R01`은 이름과 상관없이 ID를 세지만 사전 코드는 읽히는 항목끼리만 센다. 사전 명령의 `validation` 가운데 처리의 거부(폴더, 고칠 수 없는 항목)는 `issues`가 `[]`이고 `index`가 있으며, 끝의 검증의 거부(`R02`)는 `index`가 없다.

## 7. 구현 기록

(구현하면서 적는다. 이 절의 변경은 각 단계의 커밋에 넣는다)

### 기준선과 단계별 수

- **1.0 (2026-11-29)**: 스크립트를 적힌 그대로 저장소 루트에서 돌려 `exit=0`(브랜치 `feature/core-dictionary`, HEAD `8168f16`, Bash 5.2.21). `-base.txt`(`515ebf7d09adc32bafe1899c9e709c7095c8320b`)와 `-spec.txt`(`7a8befdfb6f0dce85fde5df40b18edc87b6d60a5`)는 있었고, `-spikes-before.sha256`(866줄)과 `-prior-tests.list`(117줄)를 새로 만들었다. 넷 모두 `git check-ignore` 통과. 이어서 단계 관문을 적힌 그대로 돌려 `exit=0`: **101개 파일, 1984개 통과·2개 건너뜀(1986), `pnpm test` 93.01초**. `-baseline.txt`에 날짜, 이 수, 목록 줄 수(117), 두 해시를 적었다. "그대로인 것" 증명도 `changed=()`로 `exit=0`이고, 목록에 든 테스트 파일 하나에 한 줄을 더하면 `exit=1`, 기준 커밋에 없는 경로를 `changed`에 적으면 `exit=128`임을 확인한 뒤 되돌렸다(증명이 헛돌지 않는다). **5장의 스크립트는 모두 적힌 그대로 돌았고 고친 것은 없다.**

### 정한 세부

(구현자 규칙에 따라 정한 문구와 거부 순서의 세부, 자리마다)

### 깨뜨려 확인한 것

(단계와 번호마다 본 실패)

### 일의 수와 시간

(하한과 잰 칸 수, 무작위 비교에서 견준 수와 건너뛴 수, 시간 테스트 15번의 결과와 잰 값, 더한 시간)

### 멈추고 물은 것, 고친 기대값, 계획과 달라진 점, 리뷰 대응

(단계마다 아래 기록의 끝에 적는다)

### 단계 1 (2026-11-29)

단계 1은 **커밋 둘**이다(6장 위험 3의 갈래): 1a는 저장(1.1)만, 1b는 도우미·작업 상태·생성 명령 셋(1.2~1.6). 저장은 F03의 공개 동작을 바꾸는 고위험 변경이고 명령 없이 시험되므로 따로 리뷰받게 했다. AC는 계획대로 단계 1 전체(1b)에서 닫는다.

- **1.1 (커밋 1a)**: 테스트 먼저. `write-changes.test.ts`의 "저장 넷"을 FR-12의 새 결과로 고쳤다(다른 단언은 그대로):
  1. "the five lists only: a dictionary path with the key of a new one is no pair" → 이름을 "the six lists: … is a pair"로 바꾸고 `letterCase('entities/D.yaml', 'entities/d.yaml')`의 거부와 어댑터 호출 0개.
  2. "only items whose object differs are serialized and read": 사전을 `data: {}`로 바꾼 `after`에서 `written`·직렬화·읽기·쓰기가 `['dictionary/standard.yaml', 'entities/order.yaml']`, 사전 파일의 글이 `{}\n`. 뒷부분(객체가 같으면 아무것도 하지 않음)은 그대로.
  3. "a path after's manifest or a dictionary holds is not removed": 매니페스트 갈래는 그대로, 사전 갈래는 `written: ['x.yaml']`, 호출이 `x.yaml`의 읽기와 쓰기 둘, 글이 `{}\n`, `removed: []`.
  4. "manifest and dictionaries are never read, written or removed" → "the manifest is never read, written or removed; a changed dictionary item is read and written": 매니페스트를 빼고 사전 항목을 새 객체(`ext` 하나 더함)로 바꾸고 `tag`를 지운 `after`에서 `written: ['dictionary/standard.yaml']`, `removed: ['entities/tag.yaml']`, `model.yaml` 호출 없음, 사전 경로의 호출은 읽기와 쓰기 하나씩.

  새 파일 `command/dictionary-save.test.ts`: `describe('사전 저장')` 테스트 9개(사전 항목 둘 가운데 객체가 다른 것만 직렬화·읽기·쓰기, 같은 글의 새 객체는 읽기만, 모델 폴더 밖 `../dictionary/standard.yaml`과 `billing`의 `dictionary/standard.yaml`이 그 경로로 써짐, 밖의 새 사전 경로는 그 폴더 `../dictionary`를 나열한 뒤 읽고 씀, `before`만 가진 사전 경로의 삭제(밖 포함), 매니페스트는 바뀌어도 없어져도 호출 0개, 이미 있는 새 사전 경로의 `Cannot save: dictionary/standard.yaml already exists and is not part of the model`, `Standard.yaml`·`standard.yaml` 쌍은 어느 쪽을 고쳐도 대소문자 거부이고 손대지 않으면 그대로, 엔터티만 바뀐 예제는 사전을 읽지도 직렬화하지도 않음). `describe('사전 저장: 순진한 판정과 견주기')`: 씨앗 20개(`SAVE_SEEDS=<n>`, `SAVE_FROM=<m>`)의 작은 모델 쌍(경로 다섯, 그 하나는 `../shared/e.yaml`. 엔터티와 사전. 같은 객체, 같은 글의 새 객체, 새 데이터, 없앰, 다른 목록으로 옮김)에서 `written`·`removed`가 "파일마다 전후 글을 견준" 테스트 안의 판정과 같고 어댑터의 글이 `after`의 직렬화와 같다. 씨앗들이 다섯 경우(그대로, 새 경로, 바꿈, 다른 목록, 지움)를 모두 만난다는 테스트 하나.

  구현 전에 29개가 실패했다(씨앗 7은 사전을 건드리지 않아 통과). 구현은 `write-changes.ts`뿐이다(결정 4 (나), `model-shape.ts`는 그대로): 여섯 목록의 항목을 함께 도는 `savedItems(shape)`(다섯 목록 다음 사전)로 `owned`·`kept`·`writes`를 만들고 사전의 스키마는 `dictionary`. `held`에 따로 더하는 것은 매니페스트뿐이고, 대소문자 쌍은 여섯 목록의 경로로 본다. 새 경로는 "`before`의 여섯 목록 어느 항목도 갖지 않은 경로"다. 머리 주석을 FR-10대로 고쳤다.

  **1a의 변이**(1.5의 (1)~(5). 하나씩 넣고 `dictionary-save.test.ts`와 `write-changes.test.ts`를 돌린 뒤 되돌림):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1.5(1) | `SAVED_LISTS`에 `dictionaries`를 넣음(`model-shape.ts`) | 43개(바깥 사전 셋을 포함한 사전 저장 전부와 씨앗) |
  | 1.5(2) | 사전을 `held`에만 두고 쓰지 않음(`savedItems`가 사전을 빼먹음) | 29개 |
  | 1.5(3) | 대소문자 쌍을 다섯 목록의 경로로만 | 2개("the six lists …", `Standard.yaml` 쌍) |
  | 1.5(4) | `before`의 사전 경로를 지우지 않음 / 매니페스트를 지움 | 10개(사전 경로 삭제, 씨앗 9개) / 2개(매니페스트 두 테스트) |
  | 1.5(5) | 사전의 새 경로를 "`before`의 사전에 없음"으로 | 6개(씨앗 5개, "저장 넷"의 셋째 `x.yaml`이 거부로 바뀜) |

  살아남은 것은 없다.

  커밋 1a는 `0acf421`(`Save dictionary items in writeChanges`). 커밋 뒤 단계 관문 `exit=0`: **102개 파일, 2014개 통과·2개 건너뜀, `pnpm test` 88.51초**. 증명은 `changed=(packages/core/src/command/write-changes.test.ts)`로 `exit=0`.

- **1.2 (커밋 1b)**: `testing/dictionary-models.ts`(`STANDARD`, `dictionaryItem`, 부서 사전, `manifestNaming`, `dictionaryModel`, 부록 C의 명령 17개 `APPENDIX_C`, 큰 사전 생성기 `bigDictionary`. 생성기는 단계 5가 쓴다), `testing/dictionary-scenario.ts`(`openFiles`·`openModel`과 도우미 넷 `changed`·`unchanged`·`refused`·`changedBroken`. 시작 모델을 깊이 얼리고, `changed`는 저장의 `written`·`removed`를 "항목 객체가 달라진 파일"과 견주고 나머지 파일의 바이트, 다시 읽은 `issues`, `serializeModel`을 본다), `testing/dictionary-work.ts`(다섯 종류, `zeroDictionaryWork`, 종류별 합 `workByKind`), `testing/dictionary-inputs.ts`(생성의 `invalid-command` 13행과 받아들여야 하는 4행).
- **1.3**: `command/working-dictionary.test.ts`, `describe('작업 상태: 사전')` 테스트 12개. 구현 전 12개 모두 실패(`Working`에 사전 도우미가 없다). 구현:
  - `command/dictionary/read.ts`: `DictionaryKind`, 목록 키, **읽히는 항목의 판정 `readEntryId`**(단어·용어는 배열이 아닌 객체이고 `id`·`name`이 글, 도메인은 `id`만. `field`로 읽어 게터를 부르지 않는다)와 `editableList`(데이터가 배열이 아닌 객체가 아니거나 목록이 배열이 아니면 `malformed`, 키가 없으면 `absent`). 대상 색인과 단계 3의 조회 색인이 함께 쓸 함수다.
  - `working.ts`: 종류마다 하나인 `DictionaryTargets`(ID → 자리들, 항목마다 목록 자리에 맞춘 칸. 처음 물을 때 한 번 만들고 본 항목 수를 `'dictionary-target'` 한 번으로 알린다. 더하기는 칸 하나를 붙이고, 빼기는 뒤 칸들의 자리를 하나씩 당긴다. 이 둘은 목록의 일(`'copy'`)이 이미 세므로 따로 알리지 않는다). 사전 항목의 소유는 데이터 객체 한 번(`copyData`의 기본 갈래) + **손댄 목록만** 처음 바꿀 때 한 번 사본. 공개 도우미: `dictionarySpace`, `dictionaryPositions`, `dictionaryEntry`, `dictionaryCount`, `dictionaryWithFile`(글자 그대로), `firstDictionaryWith`, `isEditableDictionary`(소유하지 않는다), `newDictionaryFile`, `addDictionaryItem`, `addDictionaryEntry`, `replaceDictionaryEntry`, `removeDictionaryEntry`(마지막 항목이면 목록 키도 지운다).
  - `work.ts`: `DictionaryWorkKind` 다섯과 오버로드(F03 서명은 마지막). `find.ts`: `findDictionaryEntry`(`not-found` 다음 `ambiguous-target`, 문구는 부록 B).
  - **고친 기대값**: "the dictionary helpers mark nothing …"의 `'dictionary-target'` 합을 3으로 적었는데, 그 테스트는 더하기 뒤에 처음 색인을 묻으므로 단어 넷을 본다. 테스트의 셈이 틀렸으므로 4로 고쳤다(구현은 그대로).
- **1.4**: (가) FR-12의 행대로 `schemas.test.ts`(`APPENDIX_A` 셋, `TRANSCRIBED`에 일곱, `formatPosition`의 `word`·`term`·`domain`, 배열 갈래 **앞의** 두 갈래와 `file` 갈래, 새 갈래가 앞 26종의 필드에 맞지 않는다는 단언, `tied`에 `term.create words`, 자리 목록, 종류 수 29), `handlers.test.ts`·`undo-roundtrip.test.ts`·`cli`의 `core-entry.test.ts`의 수 29, `testing/commands.ts`의 표본 셋(`word.create`·`term.create`는 예제, `domain.create`는 빈 모델에서 새 사전 파일)과 `dataAt`. `REJECTED_INPUTS`와 거부 표의 수는 그대로. (나) `command/dictionary-schemas.test.ts` "명령 스키마: 사전" 테스트 18개. (다) `command/dictionary-ids.test.ts` "사전의 ID와 파일" 테스트 22개(AC-02의 문장마다, 묶음의 접미사, 세 이름 공간, 첫 사전 폴더만, 예약·쓰이는·대소문자만 다른 처음 경로, 다른 종류의 폴더 여섯, 모델 폴더를 품은 폴더 여섯, `entities-old`의 저장과 다시 읽기, 생성이 담는 필드 전부와 이름뿐인 생성). (라) `command/dictionary-recreate.test.ts` "예제 사전 다시 만들기" 테스트 3개(AC-04 전부). (마) `command/dictionary-refusals.test.ts` "거부 문구: 사전" 테스트 10개(부록 B의 생성 행 아홉, 혼자와 묶음의 둘째로. 끝의 검증은 `index` 없음)와 "거부 문구: 사전의 거부 순서" 8개. 구현 전 이 파일들의 사례가 모두 실패했다(77개: 종류가 없어 `unknown command type`). 구현: `types.ts`(세 인터페이스), `schemas.ts`(세 스키마. `synonyms`·`forbiddenWords`는 형식 그대로의 글 목록, 용어 `words`는 `uniqueItems` 없는 ID 목록, `file`은 `minLength: 1`), `registry.ts`, `ids.ts`(`IdSpace`와 `IdSource`에 셋, `idBase`의 재료는 `firstSlug`), `paths.ts`(`newDictionaryPath`, `dictionaryFileProblem`. `listReservedFiles`는 그대로), `handlers/dictionary.ts`(들어갈 항목 → ID → 새 사전 항목과 항목 붙이기).
  - **확인한 미확인 점**(D-04, 사용자가 꼽은 둘): 글 목록의 `uniqueItems`는 준비 단계가 `erdmakerUniqueScalars`로 바꾸고 `__proto__` 둘도 잡는다(문구는 `items ## 1 and 0`. 해시로 보는 Ajv의 순서다). 같은 필드를 `set`과 `unset`에 함께 준 명령은 스키마가 받는다(단계 2의 테스트가 결과를 본다). 둘 다 멈출 일이 아니었다.
  - **나중에 더한 테스트**(구현 뒤에 써서 쓰자마자 통과했다. 아래 변이로 실패를 봤다): "생성이 담는 것" 둘(M2~M6), 다른 목록의 항목이 쓰는 경로(10a), 읽히지 않는 항목은 ID를 차지하지 않음(12a), `data: 3`인 항목의 거부 행(11), 둘 다 단어 목록을 가질 때 첫 항목(8d), 연 폴더의 `[..]`와 `billing`의 `[../..]`(9e).
- **1.5 깨뜨려 확인한 것**(1a의 다섯은 위. 하나씩 넣고 사전 테스트 여덟과 `schemas`·`handlers`·`undo-roundtrip`·`phase-editor`·`hostile`·`serializable`을 돌린 뒤 되돌림. 수는 실패한 테스트):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 6 | 슬러그가 빈 재료에서 다음으로 가지 않음 / 단어의 `name` 먼저 / `englishName`을 약어보다 먼저 / 용어의 `name` 먼저 / 용어의 끝 말을 `word`로 | 1 / 12 / 5 / 7 / 1 |
  | 7 | 단어와 용어의 이름 공간을 합침 | 1 |
  | 8 | 빈 배열 목록을 "없음"으로 / 언제나 첫 항목 / `file`을 대소문자 접어 견줌 / 목록을 가진 마지막 항목 | 2 / 2 / 2 / 29 |
  | 9 | `entities-old`를 안으로(글 앞부분 비교) / `Layouts`를 밖으로(키 없이 비교) / `entities/dict`를 밖으로 / `[.]`을 받음 / 연 폴더의 `[..]`를 받음("`..`뿐인 폴더" 갈래를 지움) / `billing`의 `[subtypes]`를 연 폴더 기준으로 / 사전 항목이 있는데 폴더를 따짐 / 모델 폴더를 키 없이 비교 / 모델 폴더 문구의 `.`을 빈 글로 / 다른 종류 문구에 사전 폴더 | 2 / 2 / 1 / 2 / 1(처음엔 살아남음, 아래) / 1 / 1 / 1 / 2 / 1 |
  | 10 | 예약·쓰이는 경로를 보지 않음 / 처음 경로의 대소문자를 보지 않음 / 접미사를 `_3`부터 | 2 / 1 / 3 |
  | 11 | 고칠 수 없는 항목을 소유한 뒤 판정(`data: 3`이 `{}`가 되어 받아들여진다) | 1 |
  | 12 | 이름 없는 단어를 읽힌다고 봄 / 도메인에도 `name`을 요구 | 2 / 1 |
  | 13 | `id-taken`을 `file`의 `not-found`보다 먼저 | 2 |
  | 14 | 새 항목을 시작 모델의 배열에 넣음 | 15 |
  | 15 | 처리가 `working.mark`를 부름 | 1(`phase-editor`) |
  | 16 | `'dictionary-target'`의 `noteWork`를 지움 / 물을 때마다 색인을 다시 만듦 | 5 / 5 |
  | 17 | 용어 `words`에 `uniqueItems` / `synonyms`의 `uniqueItems`를 뺌 / `file`의 `minLength`를 뺌 | 4 / 6 / 6 |
  | M1 | 그 종류의 목록이 없으면 새 사전 파일 | 8 |
  | M2~M6 | `dataType`을 `dataType` 키로 / `classifier`를 뺌 / 단어의 `ext`를 뺌 / 용어의 `definition`을 뺌 / 도메인의 `default`를 뺌 | 11 / 3 / 1 / 1 / 1 |
  | M7~M10 | 빼기 뒤 자리를 당기지 않음 / 더한 칸의 자리를 하나 밀림 / 지운 ID가 색인에 남음 / 마지막을 지운 뒤 목록 키를 남김 | 1 / 1 / 1 / 1 |
  | M11 | 배열 데이터를 객체로 봄 | 1 |
  | M12 | 새 사전 항목의 경로를 경로 수에서 뺌 | **살아남음(같은 변이로 판단)** |

  9의 "연 폴더의 `[..]`"는 처음에 살아남았다: `billing`의 `[..]`(폴더 `''`)는 빈 앞부분 규칙이 이미 잡아서 "`..`뿐인 폴더" 갈래가 시험되지 않았다. 연 폴더의 `[..]`(폴더 `..`, 파일 `../standard.yaml`)와 `billing`의 `[../..]`를 더해 실패를 봤다. M12는 같은 변이로 판단했다: 사전 항목이 생긴 뒤에는 새 사전 경로를 다시 묻지 않고, 명령이 만드는 다른 새 경로(엔터티·주제영역·관계·서브타입 폴더 안)가 그 사전 경로와 같으려면 사전 폴더가 그 폴더 안이어야 하는데 그런 새 사전 파일은 거부된다.
- **1.6**: F03 `editor.perf.test.ts`와 F04 `sync.perf.test.ts`를 15번씩 따로 돌려 **15/15, 15/15**(한 번에 약 0.86초와 7.5초). 커밋 전 단계 관문 `exit=0`: **107개 파일, 2107개 통과·2개 건너뜀, `pnpm test` 88.76초**(1a보다 5개 파일, 93개 테스트).
- **정한 세부**(구현자 규칙. 결과의 종류를 바꾸지 않는다):
  1. 다른 종류 폴더 문구의 `<folder>`는 `joinPath(model.dir, X)`(형식의 폴더 이름)다: `[Layouts]`이면 `layouts`, `[entities/dict]`이면 `entities`, `billing`의 `[subtypes]`이면 `billing/subtypes`.
  2. "모델 폴더가 사전 폴더와 같거나 그 안"은 구성요소마다 비교 키로 견주고(`billing`의 `[../Billing]`도 품는다. 폴더 이름은 `Billing`), `..`뿐인 사전 폴더는 언제나 품는다(`dictionaryFolderOf`와 같다).
  3. 두 폴더 판정은 다른 종류 먼저, 모델 폴더 나중(함께 걸리지 않는다).
  4. 사전 항목이 있고 그 종류의 목록을 가진 항목이 없으면 "첫 항목"은 자리 0이다(명령은 사전 항목을 없애지 않아 구멍이 없다).
  5. 읽히는 항목과 고칠 수 있는 데이터의 "객체"는 배열이 아닌 객체다(배열 데이터는 `malformed`).
  6. `'dictionary-target'`은 대상 색인을 만들 때 본 항목 수 한 번이다. 이어 고치는 일은 알리지 않는다(F03의 `IdIndex`와 같다). 사전 항목을 훑는 `dictionaryWithFile`·`firstDictionaryWith`는 F03의 `'scan'`으로 센다(사전 파일 수만큼).
  7. 처리가 내는 `validation` 문구는 F04처럼 `The command would break the model: `을 처리 안에서 붙인다.
- **계획과 달라진 점**:
  1. 단계 1을 커밋 둘(1a, 1b)로 나눴다(위).
  2. `working.ts`의 빼기와 마지막 항목 뒤 목록 키 지우기(계획 2.4)를 단계 1에서 만들었다: 1.3의 테스트가 얼린 모델에서의 "더하기·바꾸기·빼기"를 요구한다. 단계 2는 처리만 더한다.
  3. `schemas.test.ts`의 자리 목록("each copied rule is found …")에 `word.file`, `term.file`, `domain.file`이 든다: 그 테스트는 `$ref`도 배열도 아닌 필드를 모두 모으고 그 조건은 바꾸지 않았다(앞에도 `relationship.resync`처럼 옮겨 적지 않은 필드가 들어 있다).
- 스펙과 계획 사이의 어긋남: 찾지 못했다. 멈춘 일은 없다.
- 커밋 1b는 `7c6d798`(`Add the dictionary create commands`). 커밋 뒤 단계 관문 `exit=0`(107개 파일, 2107개 통과·2개 건너뜀, `pnpm test` 88.74초). 증명은 `changed`에 FR-12 표의 단계 1 경로 여섯(`write-changes.test.ts`, `schemas.test.ts`, `handlers.test.ts`, `undo-roundtrip.test.ts`, `testing/commands.ts`, `cli`의 `core-entry.test.ts`)으로 `exit=0`.

### 단계 2 (2026-11-29)

- **2.1**: `schemas.test.ts`의 `APPENDIX_A` 여섯 행, 사전 종류 집합(`DICTIONARY_KINDS`)에 여섯, `tied`에 `term.update set.words`, 종류 수 35. 단계 1의 갈래가 `set` 안의 `synonyms`·`forbiddenWords`·`words`에도 그대로 맞았다(갈래를 고치지 않았다). `handlers.test.ts`·`undo-roundtrip.test.ts`·`cli`의 `core-entry.test.ts`의 수 35, `testing/commands.ts`의 표본 여섯(수정 셋은 예제, 삭제 셋은 빈 모델에서 `before`로 만든 항목을 지운다. 예제의 단어·용어·도메인은 모두 쓰이고 있어 예제에서 지우면 `R02`이고, 얼린 예제로 표본을 돌리는 `handlers.test.ts`는 `before`를 돌리지 않기 때문이다). `testing/dictionary-inputs.ts`에 13행(`set`의 `id` 셋, `word.update`·`term.update`의 `unset: [name]`, `domain.update`의 `unset: [type]`·`[name]`, 빈 `set.words`, `set.synonyms`의 겹침, `unset`의 겹침, 빈 `set.name`, `file`을 가진 삭제, `id` 없는 삭제)과 받아들일 것 셋(같은 필드의 `set`·`unset`, 같은 ID가 둘인 `set.words`, 빈 `set`·`unset`).
- **2.2**: `command/dictionary-edit.test.ts` "사전 수정과 삭제" 테스트 15개(AC-03 전부, 같은 필드의 `set`·`unset`은 `NEW`, 통째로 바꾸기, 두 번째 항목·두 번째 파일의 수정과 삭제, 같은 묶음에서 지운 ID를 다시 만들기, 빈 수정 넷 × 세 종류는 `unchanged`이고 `serializeItem`을 한 번도 부르지 않음, 이미 가진 값으로의 수정, 없는 ID). `dictionary-save.test.ts`에 "사전 저장: 명령 뒤" 6개(AC-11의 명령 사례 전부). `dictionary-refusals.test.ts`에 대상 `not-found` 셋, `ambiguous-target` 셋, "every command row of appendix B is in the table"(행 이름 열넷을 목록으로 단언. AC-01이 닫힌다), 거부 순서 셋.
- **2.3**: `command/dictionary-references.test.ts` "사전과 참조" 테스트 8개(AC-05에서 `resolveType` 문장만 뺀 전부. `R02`의 순서는 단언하지 않는다). `command/dictionary-broken.test.ts` "오류가 있는 사전" 테스트 7개(AC-10의 명령 사례: 겹친 ID, 없는 단어, 오류를 맞바꾸는 삭제, `words: 3`, `3`과 `{ id: 5 }`가 낀 목록의 `changedBroken`(두 값이 그 자리에, 써진 바이트), 읽히지 않는 앞 항목의 수정과 삭제(`changedBroken`), 자식에만 남은 `term`과 `resync`).
- 구현 전에 이 단계의 새·고친 테스트 81개가 실패했다. 구현 전에도 통과한 것은 새 종류를 쓰지 않는 사례뿐이다(F04와 함께의 롤네임 사례, `attribute.update` 뒤의 저장, 단계 1의 `word.create`로 되는 저장 사례).
- **2.4 구현**: `types.ts`(여섯 인터페이스), `schemas.ts`(여섯. `set`은 생성의 필드와 `name`, 도메인은 `type`. `unset`에는 `name`과 도메인의 `type`이 없다), `registry.ts`, `handlers/dictionary.ts`의 `updateEntry`(찾기 → 빈 수정이면 아무것도 소유하지 않고 성공 → 항목의 새 객체에 `applyUpdate`(`unset` 먼저) → 갈아 끼우기)와 `deleteEntry`(찾기 → 빼기. 연쇄 없음). `working.ts`는 단계 1에서 이미 됐다(단계 1 "계획과 달라진 점" 2).
  - 테스트 도우미 고침: `openModel`이 매니페스트 없는 손으로 만든 모델에 빈 모델의 매니페스트를 준다(사전 폴더는 그대로 `dictionary`). `changed`가 저장한 뒤 `loadModel`로 다시 읽어야 하는데 `model.yaml`이 없어 `FileNotFoundError`였다(단계 1의 사례는 `changed`를 쓰지 않아 드러나지 않았다).
- **2.5 깨뜨려 확인한 것**(사전 테스트 열하나와 `schemas`·`handlers`·`undo-roundtrip`·`phase-editor`·`hostile`·`serializable`):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | `set`을 `unset`보다 먼저 | 1(같은 필드 사례) |
  | 2 | 빈 수정이 항목을 소유하고 사본을 만듦 | 1(`serializeItem` 호출 0번. 결과는 끝 비교가 시작 항목으로 되돌려 같다) |
  | 3 | `words`·`synonyms`를 합침 | 1 |
  | 4 | `set.type`이 `physicalTypes`를 지움 | 2 |
  | 5 | 마지막 항목 뒤 `words: []`를 남김 / 빈 사전 항목을 목록에서 뺌 | 5 / 4 |
  | 6 | 겹친 ID에서 첫 것을 고침 | 4 |
  | 7 | 읽히지 않는 앞 `{ id: w }`도 읽힘(`ambiguous-target`) | 3 |
  | 8 | `not-found`와 `ambiguous-target`의 순서 | **만들지 않음: 같은 변이다**(자리가 0개이면서 둘 이상일 수 없다. 묶음에서 앞의 거부가 이기는 것은 거부 순서 표에 있다) |
  | 9 | `term.delete`가 속성의 `term`을 함께 지움(연쇄) | 4 |
  | 10 | 사전 명령이 엔터티 항목을 소유함 | 처음엔 **살아남음**: 끝 비교가 글이 같은 항목을 시작 항목으로 되돌려 `toBe`가 맞는다. "명령이 직렬화하는 것은 사전 파일 하나(전후 두 번)"를 단언에 더해 1 |
  | 11 | 항목을 제자리에서 고침 | 17(얼린 모델에서 `internal`) |
  | 12 | 예제의 생성·삭제 묶음이 바뀐 명령으로 남음 | 따로 만들지 않음: 처리에 남길 상태가 없고 판단은 F03의 끝 비교(그대로)가 한다. `unchanged` 사례가 그것을 단언한다 |
  | 13 | 대상 색인을 하위 명령마다 다시 만듦 | 1 |
  | 14 | 지운 ID가 색인에 남음 | 2 |
  | 15 | 깨진 항목 `3`을 사본에서 걸러 냄 | 1 |
  | M13 | `unset`을 무시 | 4 |
  | M14 | 한 자리 뒤에 갈아 끼움 | 28 |
  | M15 | 삭제를 언제나 첫 사전 파일에서 | 처음엔 **살아남음**: 둘째 파일에서 지우는 사례가 없었다. "an update and a delete in the second dictionary file …"을 더해 1 |
  | M16 | 수정을 언제나 첫 사전 파일에서 | 1 |
  | M17 / M18 | `unset: []`를 빈 것으로 보지 않음 / `set: {}`를 빈 것으로 보지 않음 | 1 / 1 |
  | M19 | 삭제가 목록의 마지막을 지움 | 8 |

- **2.6**: F03·F04 시간 테스트 15번씩 **15/15, 15/15**. 커밋 전 단계 관문 `exit=0`: **110개 파일, 2206개 통과·2개 건너뜀, `pnpm test` 90.53초**(기준선 93.01초와 같은 범위. 단계 1·2가 더한 테스트는 `unit` 프로젝트에서 함께 돌아 시간이 거의 늘지 않는다).
- **정한 세부**:
  1. 빈 수정(`set`이 없거나 `{}`이고 `unset`이 없거나 `[]`)은 대상을 찾은 뒤(없으면 `not-found`) 아무것도 소유하지 않고 성공한다. 결과는 소유해도 같지만(끝 비교), 큰 사전 파일 하나에 직렬화 두 번(약 3.5초, 스펙 2장)을 쓰지 않는다.
  2. 수정의 새 항목은 지금 항목의 한 단계 사본이다(값은 통째로 바뀌므로 더 깊이 베끼지 않는다).
  3. 같은 필드의 `set`·`unset`을 스키마가 받는다(확인함). `unset` 먼저라 `set`의 값이 남는다.
- **계획과 달라진 점**: 테스트 도우미 `openModel`의 매니페스트(위). 삭제 표본 셋이 빈 모델에서 시작한다(위).
- 스펙과 계획 사이의 어긋남: 찾지 못했다. 멈춘 일은 없다. AC-01, AC-03, AC-11이 닫혔다(AC-05, AC-10은 단계 3, 4에서 닫는다).

### 단계 3 (2026-11-29)

- **3.1 독립 참조(제품 코드보다 먼저)**: `testing/naive-decompose.ts`를 스펙 FR-03·FR-04의 글만 보고 먼저 썼다. 자기 정규화(`naiveNormalize`), 자기 읽기(`naiveWords`: 사전 항목 순서, `words` 목록, 객체이고 `id`·`name`이 글인 것, ID마다 첫 것, 약어 1~100 코드 단위), 모든 분해의 재귀 나열과 FR-04 순서의 정렬, 분해가 없으면 조각 덮기의 전부를 나열해 세 기준으로 고른다. 한 물음에서 나열이 2,000개를 넘으면 `too-many`. 가져오는 것은 `import type` 하나뿐이다. `testing/naive-decompose.test.ts` "분해의 참조 구현" 3개(스펙의 예, `too-many`의 경계 — 같은 이름 8개에 `가` 8개와 4개는 `too-many`, 3개(512)는 끝까지 나열, `import` 줄이 모두 `import type`이고 동적 `import()`·`require`가 없음).
- **테스트를 먼저 쓰지 못한 곳(구현자 규칙의 기록)**: 참조 뒤 제품 코드(`types`, `text`, `read`의 읽기 함수, `dictionary-index`, `index-cache`, `decompose`, `basis`, `resolve`, `naming`)를 3.2~3.4의 테스트보다 먼저 썼다. 실패를 보이는 증명으로, 테스트를 다 쓴 뒤 제품 파일을 **같은 이름의 빈 구현**(읽기 함수는 모두 `undefined`, `normalizeName`은 `blank`, `buildIndex`는 빈 색인, 세 공개 함수는 `blank`·`none`)으로 바꿔 돌렸다: 이 단계의 테스트 파일 8개에서 **78개 중 56개 실패**. 통과한 22개는 단계 2의 테스트 15개, 단계 1에 있던 `readEntryId`의 테스트 1개, 그리고 빈 구현이 저절로 맞추는 새 테스트 6개(네 키의 모양, `none`, 0칸 보고 없음, 같은 항목 둘인 목록, 떼어 낸 결과, 평범하지 않은 값)다. 그 6개는 아래 변이로 따로 실패를 봤다(12, 13a, 11a, 10b). 파일을 되돌린 뒤 모두 통과.
- **3.2**: `dictionary/read.test.ts` "사전 읽기" 9개(FR-03 표의 행마다 읽는 법과 아니면, 정규화: NFC·ECMAScript 공백 전부·대소문자·코드 포인트·아스트랄 문자, 날것 400과 정규화 100의 경계, NFD 134음절이 402 코드 단위라 정규화 전에 `too-long`). `dictionary/dictionary-index.test.ts` "사전 색인" 7개(사전 순서, 읽히지 않는 것 거름, 겹친 ID의 첫 것, 동음이의어와 약어 길이별 집합, 못 쓰는 이름의 단어·용어, 용어 물리명의 세 갈래, 이름 묶음의 내용, `'dictionary-index'`의 하한 `5 × 크기`와 1,000·2,000의 비 2.2 이하, 빈 사전은 보고 없음)와 "사전 색인: 기억" 7개(같은 모델 두 번에 1번, 같은 항목의 다른 배열도 1번, 항목 하나를 새 객체로 바꾸면 다시, 앞 항목이 같은 다섯 모델 `[S,A]`·`[S,B]`·`[S]`·`[S,A,B]`·`[A,S]`를 세 번씩 번갈아 물어 저마다 1번, 같은 항목 둘인 목록, 사전 0개는 얼린 빈 색인 하나, 객체가 아닌 항목이 낀 목록은 매번, 색인의 어느 값도 사전 항목 객체가 아님).
- **3.3**: `dictionary/decompose.test.ts` "분해" 17개(AC-06에서 `checkNaming`의 떼어 낸 결과만 뺀 전부와 계획의 고정 사례: 같은 이름의 단어는 사전 순서·긴 것 먼저, 깊이 우선 순서(`가나`+`다`+`라`가 `가`+`나다라`보다 먼저), 대소문자를 가림과 아스트랄 문자, 안 맞은 조각의 갈림 `가나`·`나다`의 `가나다` → `["다"]`, 탐욕 실패 `가나다라` → `["라"]`, 조각 수 기준 `가`·`가나`·`나다라마바`·`라마`·`바사`의 `가나다라마바사` → `["사"]`, 두 수가 같을 때 긴 단어 먼저 `가나`·`나라가`·`다나`·`다`의 `나다나라가나다` → `["나", "라"]`(짧은 것 먼저면 `["나", "나"]`. 작은 검색 스크립트로 찾았다), 한도, `가` 100개, 같은 이름 49·50·51·52개, 겹친 ID, 떼어 낸 결과, 던지지 않음, 일의 식(사례 다섯, n과 W는 테스트가 사례의 데이터에서 셈한다. 하나는 `나가`가 덮이지 않는 큰 가지로 이끄는 사례로, 그 가지에 걸어 들어가면 약 17,000걸음이다), 끝까지 덮이지 않는 접두의 100~400칸). `dictionary/decompose-random.test.ts` "분해: 참조와 견주기": 씨앗 200개(`DECOMPOSE_SEEDS`, `DECOMPOSE_FROM`). 글자 넷, 단어 8개 이하, 같은 이름 둘 이하, 약어 없음·빈 약어·101 단위 약어·이름 없는 단어·겹친 ID가 섞이고, 이름의 70%는 단어 이름을 이어 만든다(처음엔 글자만 무작위로 골라 후보 둘 이상이 30,000개 중 736개뿐이었다). 견준 수 90% 이상, `matched`·`unmatched`·`blank`, 후보 둘 이상, 조각 둘 이상을 단언한다.
- **3.4**: `dictionary/naming-for.test.ts` "이름의 기준" 11개(AC-07 전부, 일곱 상태의 네 키, 예제 속성 아홉, 적은 `term`은 그 용어 하나·정규화해 견줌, 못 쓰는 이름과 `term`, 51개, 용어의 `words`·물리명, 없는 도메인 그대로, 용어가 분해를 가림, 떼어 낸 결과, 던지지 않음). `dictionary/resolve-type.test.ts` "타입 풀기" 11개(AC-08 전부, FR-06의 (1)~(4), `dbms`가 글이 아니면 도메인의 글자도 건너뜀, 새 객체). `dictionary-references.test.ts`에 `domain.update` 뒤 `resolveType`(AC-05가 닫힌다), `dictionary-broken.test.ts`에 셋(읽히지 않는 앞 항목의 `decomposeTerm`, 두 파일의 겹친 ID, 깨진 필드·목록·항목과 `null`·수인 모델에서 세 함수의 공개 타입 모양). `cli`의 `core-entry.test.ts`에 값 셋과 타입 셋.
- **구현**: `command/dictionary/`의 `types.ts`(공개 타입 셋과 `NamingCandidate`), `text.ts`(정규화·조각·잇기·따옴표. 글 다루기의 `// work-ok:`은 이 파일의 셋뿐), `read.ts`(읽기 함수 일곱), `dictionary-index.ts`(`buildIndex`와 색인의 모양), `index-cache.ts`(`indexOf`: 결정 3의 약한 참조 사슬), `decompose.ts`(뒤에서부터의 `scanName`, 명시적 스택의 `walkCandidates`, `unmatchedOf`), `basis.ts`(`basisOf`), `resolve.ts`, `naming.ts`(공개 함수 셋과 `try`/`catch`), `src/index.ts`.
- **3.5 깨뜨려 확인한 것**(하나씩 넣고 `command/dictionary/`와 `dictionary-broken`·`dictionary-references`를 돌린 뒤 되돌림. 수는 실패한 테스트):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | 짧은 단어부터 / 동음이의어를 사전 역순으로 / 단어 수가 적은 것부터(너비 우선 흉내) | 4 / 5 / 처음엔 **살아남음** → 깊이 우선 사례를 더해 2 |
  | 2 | 날것 400을 `>=` / 날것을 정규화 뒤에 / 코드 포인트 100을 `>=` / 코드 단위로 셈 / 약어 100을 `<` / 101을 약어로 / 후보 49 / 51 / 정확히 50개에 `truncated` | 2 / 4 / 5 / 1 / 2 / 4 / 2 / 2 / 1 |
  | 3 | NFC를 뺌 / 공백을 남김 / 대소문자를 접음 | 2 / 11 / 처음엔 `read.test.ts` 1개만 → 대소문자 사례를 `decomposeTerm`에 더해 2 |
  | 4 | 긴 것부터 집음 / 조각 수 기준을 뺌 / 이어진 조각을 묶지 않음 / 갈리는 자리에서 안 맞은 것을 앞세움 / 같은 비용에서 짧은 단어를 앞세움 | 2 / 처음엔 무작위 비교만 → 조각 수 사례를 더해 1 / 6 / 1 / 처음엔 **살아남음** → 검색으로 찾은 사례를 더해 1 |
  | 5 | 약어 없는 후보에 `physicalName: ''` / `undefined` 키 | 3 / 1 |
  | 6 | 겹친 ID의 뒤 단어·용어·도메인을 씀 / 읽히지 않는 앞 항목이 ID를 차지 | 4·2·1 / 2 |
  | 7 | 적은 `term`에 이름 묶음 전체 / `term-name`의 후보를 비움 / 용어와 분해 후보를 함께 / 이름으로 찾은 후보 51 | 1 / 3 / 4 / 1 |
  | 8 | `term`을 보기 전에 `blank`·`too-long` / 둘 다 비었으면 같다고 봄 | 1 / 1 |
  | 9 | `words` 일부에만 약어가 있어도 이음 / `words`를 `physicalName`보다 먼저 | 2 / 1 |
  | 10 | 속성 `type`을 먼저 / 없는 도메인에서 속성 `type`으로 / `in`으로 읽음 / `length: 0`을 실음 / 속성의 `type` 객체를 그대로 / 도메인의 `type` 객체를 그대로 | 2 / 1 / 2 / 2 / 2 / 1 |
  | 11 | 첫 항목만 따라감 / 깊이를 보지 않음 / 부를 때마다 다시 만듦 | 4 / 1 / 3 |
  | 12 | 후보의 `words`로 색인의 배열을 그대로 | 1 |
  | 13 | `'dictionary-index'` / 분해의 `'dictionary-lookup'` / 후보 걷기의 `'dictionary-walk'` / 안 맞은 조각 걷기의 `'dictionary-walk'`의 `noteWork`를 지움 | 1 / 2 / 1 / 1 |
  | M1 | 걷기가 끝까지 덮이지 않는 자리로 들어감 | 처음엔 **살아남음**(답이 같고 사례에 큰 죽은 가지가 없었다) → `나가` 사례를 더해 1 |
  | M2 | 찾기를 W가 아니라 n까지 | 2 |
  | M6 | `words` 대신 `matched`를 냄 | 2 |
  | M8 | 적은 `term`의 이름을 정규화하지 않고 견줌 | 처음엔 **살아남음** → 공백·NFD 사례를 더해 1 |
  | M9 | 이름 묶음을 날것 이름으로 | 2 |
  | M11 | `dbms`가 글이 아니어도 도메인의 글자를 봄 | 처음엔 **살아남음** → 사례를 더해 1 |
  | M12 | 용어의 `key`가 없을 때의 갈래를 지움 | **같은 변이**(`undefined !== 글`이 같은 답을 낸다) |
  | M13 | 조각을 코드 포인트가 아니라 코드 단위 자리로 자름 | 처음엔 `read.test.ts` 1개만 → 아스트랄 사례를 더해 2 |

- **3.6**: `DECOMPOSE_SEEDS=30000`으로 한 번: **30,000개 모두 견줌, 건너뜀 0**, `matched`·`unmatched`·`blank` 모두, 후보 둘 이상 3,207, 조각 둘 이상 1,630, `truncated` 30. 어긋남 없음. 기본 200개는 약 25 ms.
- **정한 세부**(결과의 종류를 바꾸지 않는다):
  1. 색인의 도메인은 그 `physicalTypes` 값(데이터 안의 객체)을 들고 있고 DBMS 하나를 물을 때마다 `readPhysicalType`으로 읽는다. 사전 항목 객체는 들지 않는다.
  2. FR-03의 "객체"(`type`, `physicalTypes`/`physical.types`)는 배열이 아닌 객체다.
  3. 사전 목록에 객체가 아닌 값이 끼면(손으로 만든 모델) 그 목록은 기억하지 않고 부를 때마다 색인을 만든다(약한 키가 될 수 없다).
  4. `resolveType`도 언제나 색인을 먼저 얻는다(그래서 색인 만들기가 던지면 속성과 상관없이 `none`이다).
  5. 일의 칸: 색인은 본 목록 항목마다와 용어 `words` 칸마다 1, `basisOf`의 ID·이름 찾기와 `resolveType`의 도메인 찾기는 `'dictionary-lookup'` 1씩, 안 맞은 조각을 고른 덮기를 앞에서 걷는 것도 `'dictionary-walk'`(n 이하)다.
  6. `namingFor`의 `of`는 자기 데이터 속성으로 읽는다(`field`). `term` 없이 이름이 비었거나 너무 길면 색인을 얻기 전에 답한다(계획 결정 12 (다)).
- **계획과 달라진 점**: `buildIndex`는 계획대로 `dictionary-index.ts`에 있고, 기억하는 `indexOf`는 새 파일 `index-cache.ts`에 뒀다. 같은 모듈 안의 호출은 바꿔치기되지 않으므로 `indexOf`가 `buildIndex`를 모듈 너머로 불러야 AC-10의 "던지는 색인 만들기"가 된다. `NamingCandidate` 타입을 더했다(방지선이 `Naming['candidates']`의 따옴표 색인을 막는다. 공개 이름에는 넣지 않았다).
- 스펙과 계획 사이의 어긋남, 참조와 제품의 어긋남: 없었다. 멈춘 일은 없다. AC-05, AC-07, AC-08이 닫혔다.
- **검증**: 커밋 전 단계 관문 `exit=0`: **117개 파일, 2276개 통과·2개 건너뜀, `pnpm test` 107.3초**(단계 2의 90.5초보다 길지만 새 테스트 파일 7개는 함께 돌려 0.7초다. 같은 때 `perf` 프로젝트만 따로 73.9초, `unit`만 24~28초로 이 컴퓨터의 흔들림이다). 증명은 단계 1·2의 `changed` 여섯으로 `exit=0`(이 단계는 FR-12 표의 파일 가운데 `cli`의 `core-entry.test.ts`만 더 고쳤다).

### 단계 1~2 리뷰 대응 (2026-11-29)

독립 리뷰(단계 1~2)가 찾은 테스트의 빈 곳 하나를 닫았다. 단계 3 커밋(`bb1d3d8`) 뒤라 따로 커밋했다.

- **빈 곳**: `dictionary/read.ts`의 `readEntryId`에서 `kind !== 'domain'`을 `kind === 'word'`로 바꾼 변이(이름 없는 **용어**가 읽힌다)가 단계 2까지의 테스트를 모두 통과했다(단어만 시험했다).
- **더한 테스트**(`dictionary-broken.test.ts`): (1) 용어 `[{ id: t }, { id: t, name: T }]`에서 `term.update`(`t`, `set: { definition: d }`)가 둘째를 고친다(`changedBroken`, 써진 바이트) (2) 용어 `[{ id: t }]`에서 `term.create`(`id: t`, `name: N`)가 받아들여진다(`id-taken`이 아니다. YAML이 `N`을 `"N"`으로 쓴다) (3) 리뷰의 덧붙임: `loadModel`이 뺀 사전 파일(`dictionary/broken.yaml`, 이름 없는 단어)에만 있는 ID `w`의 `word.create`가 성공하고 `issues`가 0개다(FR-09의 문장). `dictionary-index.test.ts`의 첫 사례에 이름 없는 앞 용어 `{ id: t1 }`과, `id`만 있는 도메인 `d2`가 뒤의 같은 ID(`type` 있음)를 가리는 것을 더했다.
- **변이**: 리뷰의 변이(`kind === 'word'`)는 이제 4개 실패(새 테스트 둘, 색인의 첫 사례, 단계 3의 `read.test.ts`). 짝 변이 "도메인에도 `name`을 요구"는 7개 실패.
- **리뷰의 다른 두 메모**: `classifier`처럼 기본값이 있는 필드는 단계 3·4의 조회가 읽지 않는다(색인이 읽는 것은 FR-03 표의 필드뿐이고 그중 기본값을 가진 것이 없다). 그래서 "없음과 기본값을 같게 본다"가 걸리는 자리가 없다.

### 단계 4 (2026-11-29)

- **4.1 독립 판정(제품 코드보다 먼저)**: `testing/naming-oracle.ts`를 단계 1~2 리뷰 대응 커밋 뒤, `check.ts`·`follow.ts`·`messages.ts`를 쓰기 전에 스펙 FR-03·FR-05·FR-07의 글만 보고 썼다(처음엔 작업 폴더 밖에 써 두고 관문이 끝난 뒤 옮겼다). 자기 정규화·읽기(단어·용어 거름, ID마다 첫 것, 용어 물리명의 FR-03 규칙), 대상 속성(엔터티는 객체이고 `id`가 글, 속성은 객체이고 `id`·`name`이 글, 출처가 있고 롤네임이 아니면 뺌, 범위는 속성 → 엔터티 → `both`), FR-05의 표로 기준(적은 `term`이면 그 용어 하나, 아니면 같은 이름의 용어 모두, 아니면 모든 분해를 재귀로 나열), FR-07 3의 표를 후보마다 `some`으로, 4는 모든 분해의 물리명을 이어 P와 견준다(따라가기 없음). 나열이 2,000개를 넘으면 `too-many`. 용어 검사도 따로 적었다(`oracleTermChecks`). `import type` 하나뿐이고 `naive-decompose.ts`도 가져오지 않는다. `testing/naming-oracle.test.ts` "준수 판정의 참조" 7개(AC-09의 같은 후보, 적은 용어만, 섞인 후보 셋, 글자 그대로의 약어 `A___B`, 대상의 거름과 범위, 용어 검사, `import` 줄).
- **테스트 먼저**: `dictionary/check-naming.test.ts`를 제품 코드보다 먼저 썼고, 공개 타입과 빈 `checkNaming`(세 수 0, `violations` `[]`)·`false`만 내는 `followPhysicalName`으로 돌려 **39개 중 36개 실패**를 봤다(통과한 셋은 빈 답이 저절로 맞추는 "논리 범위는 무엇이든 준수", "뒤집어도 같음", "떼어 낸 결과"). 구현 뒤 처음 돌렸을 때 38/39 통과였고 남은 하나는 테스트의 어림(예제 첫 위반의 칸을 값의 칸 11로 적었는데 위치 색인은 키의 칸 5다)이었다. 위치 색인과 견주는 단언이 함께 있어 기대값만 5로 고쳤다. 무작위 비교·`shared-basis`·`read-validator`·`dictionary-broken`의 단계 4 사례는 구현 뒤에 썼다. 그것들은 `checkWith`를 빈 보고로, `targetsOf`를 아무것도 내지 않게, `followPhysicalName`을 `false`로 바꾼 제품에서 돌려 실패를 봤다(무작위 비교, `read-validator` 둘, `shared-basis` 둘, `dictionary-broken`의 없는 도메인·분모·던지는 색인. 모양만 보는 "던지지 않음" 둘은 그대로 통과).
- **4.2**: `check-naming.test.ts` "준수 검사" 43개. AC-09의 굵은 글씨 묶음마다 `describe`(예제, 종류마다, 같은 후보, 문구의 나머지, `domain`이 이긴다, 판정 불가, 섞인 후보, 섞인 후보: 표의 차례, 범위, 이주, 여러 분해, 목록과 순서에 달려 있지 않음, 용어 검사, 준수율, 순서, 떼어 낸 결과, 따라가기의 일). 문구는 전체를 `toBe`/`toEqual`로 본다. 계획의 고정 사례: 글자 그대로의 약어(`A_`+`_B`는 `A___B`만 준수, `A_B`·`A__B`·`A___B_`·`_A___B`·`A_X_B`는 위반이고 `expected.physicalNames`가 `["A___B"]`), 통째 후보(`가`·`나`·`가나`(`A_B_C`)에서 `A_B_`·`A`·`A_B_C_B`·`AXB`·`A_BXC`는 위반, 물리명이 같은 두 분해는 기준 하나), 섞인 후보, 문구의 나머지(도메인 둘 `(and 1 more)`, 다섯 `(and 4 more)`·`moreDomains: 2`, 물리명 넷 `(and 1 more)`), 51개 동음이의어의 `(and at least 47 more)`, 떼어 낸 결과. **따라가기의 일**: 한 길(n = 100, K = 2, S = 101: 호출 1번, `'dictionary-follow'` 100 이상·404 이하, 식 40,400·40,602 이하, `'dictionary-lookup'` 100 이상·201 이하(FR-04의 200과 이름 찾기 1), 합 100,000 이하)과 모이는 길(n = 30, S = 31, K = 2: 124 이하, 식 이하) 각각 준수와 `abbreviation`. 호출 수는 분해가 기준이고 범위가 `logical`이 아니며 물리명이 있는 대상 속성마다 1번, 그 밖(논리 범위, 물리명 없음, 안 맞음, 없는 `term`, 이주 속성, 용어가 기준)은 0번. 10,100 코드 단위의 P는 따라가지 않는다.
- **4.3**: `dictionary/check-naming-random.test.ts`: 씨앗 300개(`NAMING_SEEDS`, `NAMING_FROM`). 글자 셋, 단어 8개 이하(같은 이름 둘 이하, 약어 없음, `_`가 든 약어), 용어 4개 이하(이름 공유, 물리명·도메인 없음, `words` 있음), 사전 파일 둘, 속성 1~5개(맞는 `term`, 이름이 다른 `term`, 없는 `term`, 안 적음, 세 범위, 엔터티 범위, 롤네임, 이주, 물리명·도메인·`type` 있고 없음). 속성마다 결과와 `kind` 목록이 판정과 같고, 사전 항목을 뒤집은 모델도 같으며, `too-many`가 없을 때 세 수가 같고, 용어 검사의 목록이 같다. 견준 수 90% 이상, 세 결과, 다섯 종류, `namingFor`의 `term`·`words`가 각각 한 번 이상, AC-09 "덧붙여"(상태와 종류의 맞음).
- **4.4**: `dictionary/shared-basis.test.ts` 2개(`basisOf`를 바꿔치기하면 `namingFor`와 `checkNaming`의 답이 함께 바뀜, 한 `checkNaming`에 색인 만들기 1번·대상 속성마다 `basisOf` 1번). `dictionary/read-validator.test.ts` 2개(깨뜨린 엔터티 데이터 300개에서 대상 여부와 일곱 값이 `readEntity`의 답과 같고 `domain`이 있으면 `type`을 읽지 않음, 스키마를 지키는 속성 300개에서 `R02`의 자리와 읽은 `term`·`domain`·출처가 맞음). `dictionary-broken.test.ts`에 다섯(없는 도메인을 함께 적음, 분모의 사례 전부, 깨진 모델에서 `checkNaming`의 모양, 던지는 getter와 모든 트랩이 던지는 Proxy에 네 함수, `buildIndex`를 던지게 한 빈 답 넷). `cli`의 `core-entry.test.ts`에 `checkNaming`과 두 타입(위치까지 `toEqual`).
- **4.5 구현**: `follow.ts`(`followPhysicalName` 하나. 상태 (i, j)를 한 번씩만 넣는 스택, 자리마다 (단어 길이, 약어 길이) 쌍의 약어 집합을 한 번씩 찾는다), `messages.ts`(부록 B의 문구), `check.ts`(대상 속성 `targetsOf`는 검증기의 `readEntity`를 그대로 쓴다. 기준은 `basisOf` 하나, 용어 기준은 이름 묶음의 집합 찾기만, 적은 용어는 상수 크기의 묶음 하나로 만들어 같은 표를 탄다. 분해 기준은 `followPhysicalName`과 FR-04의 `bare` 표시), `naming.ts`의 `checkNaming`(`try`/`catch`), `types.ts`(`NamingReport`, `NamingViolation`, `ViolationKind`), `dictionary-index.ts`(용어의 사전 순서 `order`), `src/index.ts`.
- **4.6 깨뜨려 확인한 것**(하나씩 넣고 `command/dictionary/`와 `dictionary-broken`을 돌린 뒤 되돌림):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | 물리명과 도메인을 다른 후보에 맞춰도 준수 | 2 |
  | 2 | 적은 `term` 대신 이름 묶음 전체 | 2 |
  | 3 | 함께 적힌 `type`으로 `path`가 `…/type` / `type`이 있으면 D를 버림 | 2 / 2 |
  | 4 | 표의 둘째·셋째 줄을 바꿈 / 넷째 줄을 `unassessable`로 / 약어 없는 단어를 무시 / 따라가기보다 약어 없음을 먼저 | 처음엔 무작위 비교만 → "표의 차례" 사례를 더해 2 / 2 / 3 / 10 |
  | 5 | 분해 기준을 50개 목록으로 판정 | 5 |
  | 6 | 도메인 문구에 `moreDomains`를 씀 / 물리명 문구가 넷을 찍음 / `at least`를 뺌 / `(and 0 more)`를 붙임 | 3 / 4 / 1 / 7 |
  | 7 | 기준 2개 / 분해 기준에서 겹친 물리명을 따로 셈 | 4 / 처음엔 **살아남음** → 같은 물리명의 두 분해 사례를 더해 1 |
  | 8 | 판정 불가를 `checked`에 / 반올림 / `checked` 0에 0 | 4 / 1 / 3 |
  | 9 | 롤네임이 아닌 이주 속성을 셈 / 롤네임의 도메인을 봄 / `migratedFrom: [null]`을 이주로 | 12 / 2 / 2 |
  | 10 | `logical`에서 도메인을 안 봄 / 엔터티 범위를 무시 | 2 / 4 |
  | 11 | `term: 5`를 `term`으로 | 2 (`name` 없는 엔터티·`id` 없는 엔터티는 `readEntity`가 정하므로 그 읽기를 바꾸는 9·11과 `read-validator`가 본다) |
  | 12 | `domain`을 `abbreviation` 앞에 / 파일 순을 정렬하지 않음 | 6 / 1 |
  | 13 | 용어 검사를 `checked`에 / `physicalName`만 있는 용어도 알림 | 3 / 10 |
  | 14 | 이름이 끝났는데 P가 남아도 같다 / `_`를 확인하지 않음 / 10,099를 넘는 P를 따라감 | 4 / 처음엔 **살아남음** → `AXB` 사례를 더해 2 / 1 |
  | 15 | P를 `_`로 쪼개 견줌 / 약어 앞뒤의 `_`를 떼고 견줌 | 8 / 1(무작위 비교) |
  | 16 | 따라가기를 두 번 / 닿은 (i, j)를 기억하지 않음 / `logical`에도 따라감 / 물리명이 없어도 따라감 | 3 / 1 / 1 / 1 |
  | 17 | 따라가기의 칸을 `'dictionary-lookup'`으로 | 2 |
  | 18 | 용어 위반에 `entity` / `abbreviation`에 `unmatched` | 1 / 6 |
  | 19 | 공개 함수의 `catch`를 뺌 | 1 |
  | 20 | `'dictionary-follow'`의 `noteWork`를 지움 | 2 |
  | M1 | 판정 불가의 `<t>`를 언제나 도메인 없는 것 / 언제나 D를 가진 것 | 처음엔 사례 없음 → 사례를 더해 1 / 1 |
  | M2 | 안 맞은 조각의 나머지를 겹침 없이 셈 | 사례를 더해 1 |
  | M6 | 읽히지 않는 `type`(`7`)을 적은 타입으로 | 사례를 더해 1 |
  | M7 | 문구의 이름을 정규화한 글로 | 1 |
  | M8 | 분해 기준 위반에 `term`을 실음 | 2 |
  | M9 | `positions`를 무시 | 1 |
  | R | 단계 1~2 리뷰의 변이 `kind === 'word'`(이 단계 전 커밋에서 닫음) | 4 |

  같은 변이로 판단한 것: 행 5의 `abbreviation`의 `<t>`(첫 물리명의 첫 용어)와 묶음의 첫 용어는 행 5에서 모든 후보에 물리명이 있어 같다. 도메인 위반의 `<t>`(첫 도메인을 가진 첫 용어)는 도메인 없는 용어가 있으면 도메인이 맞아 위반이 아니므로 집합의 첫 용어와 같다.
- **4.7**: `NAMING_SEEDS=30000`으로 한 번: **속성 86,163개 모두 견줌, 건너뜀 0, 어긋남 0**. 결과는 위반 58,590·판정 불가 13,251·준수 14,322, 종류는 `abbreviation` 24,117·`term` 10,988·`unassessable` 13,251·`unknown-word` 16,507·`domain` 11,743, 기준은 `words` 30,756·`term` 27,912·`unknown-term` 7,764·`term-name` 3,224·`unmatched` 13,303·`blank` 3,204. 약 7.5초(기본 300개는 0.1초 남짓). 단계 3의 `DECOMPOSE_SEEDS=30000`도 이 단계의 코드로 다시 통과.
- **예제의 수(제품이 낸 것)**: `checked` 27, `compliant` 4, `unassessable` 0, `rate` 14.8, 위반 23건 모두 `unknown-word`, 첫 위반 `entities/address.yaml` `/attributes/0/name`(7줄 5칸). `order`의 위반은 `ship_addr_no`, `bill_addr_no`, `total_amt`, `created_at`. `word.create`(`상품`, `PROD`) 뒤 6 / 21 / 22.2. 스펙 2장·AC-09의 수와 같다.
- **정한 세부**(결과의 종류를 바꾸지 않는다):
  1. 문구의 `<name>`은 속성의 **날것 이름**이다(정규화한 글이 아니다). AC-13의 "줄바꿈이 든 이름의 위반 줄에 `\n`이 보인다"가 날것이어야 된다. `("<용어의 name>")`도 날것이다.
  2. 따옴표 안의 글은 무엇이든(속성·용어 ID, 이름, 물리명, 도메인, 조각) 50 코드 포인트에서 자른다.
  3. `expected`는 `abbreviation`과 `domain`에만 있다. `unassessable`, `term`, `unknown-word`에는 없다(적는 기준 목록이 없다).
  4. `domain` 문구의 갈래 "`type`을 적음"은 FR-03이 읽는 타입이 있을 때다. `type: 7`처럼 읽히지 않는 타입은 "타입 없음"(`/attributes/<i>`, `no type; …`)이다.
  5. 판정 불가(용어)의 `<t>`는 물리명 없는 후보 가운데 도메인이 맞는 첫 용어(사전 순서. 롤네임이면 물리명 없는 첫 용어)다.
  6. 같은 파일 안의 순서는 만든 순서다: 엔터티 파일은 속성 자리 순과 `abbreviation` 다음 `domain`, 사전 파일은 용어 자리 순. 파일 이름만 코드 단위로 한 번 정렬한다(`check.ts`의 `// work-ok:` 하나. 이유가 계획 위험 7의 셋 밖이라 여기 적는다: 보고의 파일 수만큼의 정렬이고 사전·엔터티 목록을 훑지 않는다).
  7. `positions`에 그 `path`가 없으면 `line`·`column` 키가 없다(`placeIssue`와 같다).
  8. 이름 묶음이 기준인 `unknown-word`는 없다(묶음이 있으면 기준이 용어다). 분해 기준의 `abbreviation`에는 `term` 키가 없다.
- **계획과 달라진 점**: `follow.ts`의 감시(4.2의 (가))는 `vi.mock('./follow.js')`로 `followPhysicalName`을 감싸 센다. `check.ts`가 `targetsOf`와 `Target`을 내보낸다(`read-validator.test.ts`가 사전 코드가 읽은 일곱 값과 출처 여부를 직접 본다. 계획의 "사전 코드가 읽은 대상 여부와 일곱 값"). `NamingViolation`의 `kind` 타입을 `ViolationKind`로 뗐다(방지선이 따옴표 색인 타입을 막는다. 공개 이름에는 넣지 않았다).
- **스펙과 계획 사이, 참조와 제품 사이의 어긋남**: 없었다. FR-07의 판정 표와 따라가기 식은 처음 실제로 돌았고, 예제의 수, AC-09의 사례, 한 길·모이는 길의 칸 수가 모두 스펙대로 나왔다. 멈춘 일은 없다. AC-06, AC-09, AC-10이 닫혔다.
- **검증**: 커밋 전 단계 관문 `exit=0`: **122개 파일, 2340개 통과·2개 건너뜀, `pnpm test` 90.9초**(단계 3 뒤 90.5~90.7초. 이 단계의 새 테스트 파일 다섯은 함께 돌려 0.7초). 증명은 `changed` 여섯으로 `exit=0`.

### 단계 5 (2026-11-29)

- **테스트를 먼저 쓰지 못한 곳(구현자 규칙의 기록)**: 이 단계는 제품 코드를 고치지 않았다. 새 테스트는 단계 1~4의 제품에서 쓰자마자 모두 통과했고(계획 5장이 예상한 대로), 실패는 아래 5.4의 변이로 봤다. 한도가 제품의 결함을 드러낸 곳은 **없다**(일의 수와 시간이 모두 스펙의 식과 관문 안이다).
- **5.1**: `command/dictionary/naming-work.test.ts` "사전 일의 양" 18개. `../work.js`, `./follow.js`(감싼 `followPhysicalName`), `./dictionary-index.js`(감싼 `buildIndex`), `../../model/serialize-item.js`를 감시한다. 묶음은 늘어남(속성 1,000·2,000, 색인을 새로 만드는 것 포함, 단어 1,000·2,000의 색인, 단어 1,000·용어 3,000과 그 두 배의 색인), 사전만 늘림, 색인의 기억(예제 편집기에서 `namingFor` 두 번 → 1번, `attribute.update` 뒤 0번, `word.update` 뒤 1번, 속성 300개의 `checkNaming` 한 번에 1번), 끝까지 덮이지 않는 접두, 따라가기(한 길, 모이는 길, 동음이의어 50개, 속성 1,000개의 호출 수), 이름이 같은 용어, 날것의 길이(공백 1,000,000개, 1,000,000 코드 단위 약어), 명령(`word.update` n·2n, `word.update` 100개의 `batch` n·2n, 사전 명령은 사전 파일만 전후 두 번 직렬화하고 엔터티 명령은 그 파일을 직렬화하지 않으며 대상 색인·조회 색인을 만들지 않는다). **식의 n, m, K, S는 테스트의 `followCase`가 사례의 데이터에서 따로 셈한다**(제품을 부르지 않는 작은 도달 탐색. S는 i < n인 닿는 상태의 수). 새 도우미: `testing/dictionary-models.ts`의 `namingModel`(FR-11의 모델: 셋에 하나는 용어를 이름으로 따라 준수, 나머지는 `단어<i>미등록<k>`)과 `sameNameModel`.
- **5.2**: `command/dictionary/naming.perf.test.ts` 2개(FR-11의 모델: 엔터티 1,000 × 속성 15, 단어 10,000·용어 30,000. 이름이 같은 용어 30,000·속성 15,000). 회마다 사전 항목을 새 객체로 바꿔 색인을 새로 만든다. 구간 밖에서 `checked` 15,000, `compliant` 5,000, `unassessable` 0, 위반 속성 10,000(모두 `unknown-word`), 같은 이름 모델은 위반 15,000건 모두 `abbreviation`이고 `morePhysicalNames` 29,997.
- **5.3**: `command/dictionary-command.perf.test.ts` 1개. 매니페스트(`dictionary` 폴더)와 `bigDictionary(2000, 6000)` 한 파일, `w1000`의 `definition`을 두 값으로 번갈아. 구간 밖에서 `issues` `[]`, 모델이 바뀜, 그 단어의 키 전체.
- **잰 일의 수**(제품이 센 칸 / 테스트의 한도):

  | 사례 | 잰 칸 | 한도·하한 |
  | --- | --- | --- |
  | 속성 1,000 (`단어<i>단어<j>`, 자리 9,780) | 색인 뺀 44,900(lookup 39,900, walk 2,000, follow 3,000), 색인 포함 45,900 | lookup ≥ 9,780, walk ≥ 2,000, follow ≥ 1,000 |
  | 속성 2,000 (자리 19,560) | 89,800 / 90,800 | 비 2.00(≥ 2, ≤ 2.2) |
  | 단어 1,000·2,000의 색인 | 1,000 / 2,000 | 비 2.0 |
  | 단어 1,000·용어 3,000 / 2,000·6,000의 색인 | 10,001 / 20,001 | 단어 + 용어 + 도메인 1 + `words` 칸과 **같다**(아래 M4) |
  | 사전만 늘림(`낱말` 1,000개 더함) | 색인 뺀 44,900 → 44,900, 종류별로도 같음. 색인은 +1,000 | 같고 0이 아님 |
  | 끝까지 덮이지 않는 접두(`가` 99개 + `나`) | 색인 2, lookup 199, walk 51(합 252) | 색인 뺀 ≥ 100, 합 ≤ 400 |
  | 한 길(n = 100, m = 199·200, K = 2, S = 100) | follow 298, lookup 200, walk 179, 합 677, 호출 1 | follow ≥ 100, ≤ S × 2K = 400, ≤ 식 40,400·40,602, lookup ≤ 201, 합 ≤ 100,000 |
  | 모이는 길(n = 30, m = 59, K = 2, S = 30) | 준수 follow 68, 위반 follow 88(합 272·292), 호출 1 | follow ≥ 30, ≤ 120, ≤ 3,720 |
  | 동음이의어 50개(약어 길이 하나, n = 20, K = 1, S = 20) | follow 39, 호출 1 | ≥ 20, ≤ 40, ≤ 1,260 |
  | 속성 1,000의 호출 수 | 167(분해 기준·논리 아님·물리명 있음의 수) | 그 수와 같음 |
  | 이름이 같은 용어 30,000 / 15,000, 속성 15,000 | 색인 30,000 / 15,000(만들기 1번), 색인 뺀 15,000 / 15,000(lookup만) | 같고 ≥ 15,000 |
  | 공백 1,000,000 + `가` | 0칸, 색인 만들기 0 | ≤ 10 |
  | `word.update` 단어 1,000·2,000 | target 1,000 / 2,000 | ≥ n, 비 ≤ 2.2 |
  | `word.update` 100개의 `batch` | target 1,000 / 2,000 | ≥ n, ≤ 2n, 비 ≤ 2.2 |

- **계획의 수를 고친 것**(스펙의 식은 그대로): 4.2와 5.1의 S는 한 길 101, 모이는 길 31로 적혀 있었고 S × 2K가 404, 124였다. 테스트가 데이터에서 셈하면 칸을 쓰는 상태(i < n. 끝 (n, m)에는 넣지 않고 찾기·옮기기를 하지 않는다)는 100, 30이라 한도가 **400, 120**이다. 계획의 어림이 끝 자리 하나를 더 센 것이고 제품은 두 값 모두의 안이다(298, 88). 5.1의 글을 400·120으로 고쳤다(4.2는 끝난 단계의 기록이라 두었다. 단계 4의 테스트 `check-naming.test.ts`는 101·31로 그대로이고 더 느슨할 뿐 맞다).
- **5.4 깨뜨려 확인한 것**(하나씩 넣고 `naming-work.test.ts`, 시간 관문에 닿는 것은 시간 테스트 둘도 돌린 뒤 되돌림. 수는 실패한 테스트):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | `command/dictionary/`의 다섯 파일과 대상 색인의 `noteWork(`를 모두 `void (`로 | 13 / 18. 통과한 다섯은 칸을 세지 않는 것(만들기 수, 호출 수, 직렬화한 파일, 1,000,000 코드 단위 약어의 답, 0칸이 기대인 날것의 길이) |
  | 2 | 하나씩 지움: `'dictionary-index'` / 분해의 `'dictionary-lookup'` / 기준의 `'dictionary-lookup'` / `'dictionary-walk'` 둘 / `'dictionary-follow'` / `'dictionary-target'` | 6 / 3 / 1 / 처음엔 **살아남음** → 종류별 하한(walk ≥ 2 × 속성 수, 접두의 walk ≥ 1)을 더해 2 / 4 / 2 |
  | 3 | 부를 때마다 색인을 다시 만듦 | 2 |
  | 4 | 이름 묶음 없이 속성마다 용어를 모두 훑음(칸을 셈) / 훑되 세지 않음 | 일의 테스트 1 + 시간 2(가장 빠른 값 4,582·2,658 ms) / 일의 테스트 1(5초 제한 시간) + 시간 2(7,445·4,816 ms) |
  | 5 | 걷기가 덮이지 않는 자리로 들어감(100,000걸음에서 멈추게 함) / 찾기를 W가 아니라 n까지 | 1 / 2 |
  | 6 | 날것의 길이를 정규화 뒤에 봄 | 1 |
  | 7 | 따라가기를 두 번 / 닿은 (i, j)를 기억하지 않음 / 동음이의어마다 따로 따라감 | 5 / 1 / 1(동음이의어 사례: 40 초과) |
  | 8 | 대상 색인을 찾을 때마다 훑음 | 1(`batch`의 ≤ 2n) |
  | 9 | 시간 한도를 1 ms로 | 시간 3 |
  | M1 | 사전 명령이 엔터티 항목을 소유함 | 1(직렬화한 파일) |
  | M2 | 용어 기준에서 묶음의 용어를 속성마다 걸음(세지 않음) | 일의 테스트 1(제한 시간) + 시간 1(같은 이름 모델 2,582 ms) |
  | M3 | 용어 검사가 용어마다 `'dictionary-lookup'`을 셈 | 1 |
  | M4 | 색인이 용어의 `words` 칸을 두 번 셈 | 처음엔 **살아남음**(하한과 비만 봤다) → 용어 사전 색인의 칸을 식과 `toBe`로 바꿔 1 |
  | M5 | 너무 긴 이름의 `namingFor`가 색인을 먼저 얻음 | 1 |

- **시간 테스트 15번씩**(가장 빠른 값, 15번의 범위): `naming.perf` FR-11 모델 **15/15**, 211.0~252.5 ms(회마다 다섯 값 211.0~354.5 ms). 같은 이름 모델 **15/15**, 72.8~102.0 ms(다섯 값 72.8~302.0 ms. 리뷰 작업 폴더가 함께 돌던 때라 흔들림이 크다). `dictionary-command.perf`(`word.update`) **15/15**, 595.8~672.7 ms(다섯 값 595.8~1,036.1 ms). 2,000 ms의 알림 선에 한참 못 미친다. 앞 기능: `editor.perf` 58.7 ms(한도 250), `sync.perf` 1,154.9 ms(한도 3,000), 각 1번 통과.
- **`pnpm test`에 더한 시간**: 새 파일 셋을 빼고 잰 것(같은 빌드, 이어서) **91.97초**(벽시계 87.8초. 122개 파일, 2,340개 통과·2개 건너뜀), 넣고 잰 것 **99.19초**(벽시계 93.4초. 125개 파일, 2,360개 통과·2개 건너뜀). **+7.2초**(벽시계 +5.6초)로 예산 15초 안이다. 시간 테스트 셋이 약 7.3초(파일 하나씩 돈다), `naming-work`는 `unit`에서 함께 돌아 2초 남짓이다.
- **정한 세부**: (1) S는 칸을 쓰는 상태(i < n)의 수로 센다(위). (2) "색인을 뺀 칸"은 `dictionary-` 종류 가운데 `'dictionary-index'`를 뺀 합이다(F03·F04 종류는 이 함수들이 내지 않는다). (3) 시간 관문의 "새 객체"는 같은 데이터를 든 새 사전 항목 객체다(데이터는 그대로라 만들기 비용이 회마다 같다).
- 스펙과 계획 사이의 어긋남: 위의 S 말고는 없었다. 멈춘 일은 없다. AC-12가 닫혔다.

### 단계 3~4 리뷰 대응 (2026-11-29)

단계 3~4의 독립 리뷰(스펙만 보고 쓴 분해기와 판정기가 무작위 씨앗 80,000개, 속성 227,558개에서 보고 전체까지 제품과 같았다)는 틀린 결과를 찾지 못했고, 정해진 사례가 잡지 못하는 변이 8개와 두 가지로 읽히는 문구 셋을 알렸다. 단계 5 커밋(`81b8bae`) 뒤에 따로 커밋했다. 제품 코드는 고치지 않았다(테스트만 더했다). 문구 셋은 리드가 지금 동작대로 스펙에 적는다(스펙 고정 해시는 그 뒤에 옮긴다).

- **더한 테스트**: `decompose.test.ts` "분해: 단계 3~4 리뷰 대응" 1개, `resolve-type.test.ts` "타입 풀기: 단계 3~4 리뷰 대응" 1개, `check-naming.test.ts` "준수 검사: 단계 3~4 리뷰 대응" 11개. 모두 쓰자마자 통과했고(제품이 맞다) 아래 변이로 실패를 봤다.

  | # | 자리와 변이 | 사례 | 실패 |
  | --- | --- | --- | --- |
  | 1 | `text.ts` 공백을 먼저 빼고 NFC | 단어 `가`, `decomposeTerm("ᄀ ᅡ")`는 `unmatched`, `["가"]`(자모 둘. 변이는 `matched`) | 1 |
  | 2 | `follow.ts` 물리명 한도 `>`를 `>=` | 약어 100 단위의 `가`, 이름 `가` 100개, P가 정확히 10,099 단위 → 준수 | 1 |
  | 3 | `basis.ts` 적은 용어의 이름을 대소문자 무시로 | 용어 `ab`, 속성 `Ab`·`term: t` → `term` | 1 |
  | 4 | `text.ts` 따옴표 자르기를 코드 단위로 | `𠀀` 30개는 그대로, 51개는 50개와 `…`(문구 전체) | 1 |
  | 5 | `dictionary-index.ts` 도메인 없는 **첫** 용어를 마지막으로 | `t1`, `t2`(`가`, 물리명·도메인 없음), 속성 `가`/`P` → `unassessable`, `term: t1` | 1 |
  | 6 | `check.ts` 롤네임의 판정 불가 용어를 도메인 없는 첫 용어로 | `t1(가, d)`, `t2(가)`, 롤네임 속성(`domain: z`) → `term: t1` | 1 |
  | 7a | `decompose.ts` 나머지가 덮이는지 보지 않고 `bare` | 단어 `가`(A), `가나`(약어 없음), `나다`(ND), 이름 `가나다`, P `X` → `abbreviation`, `expected.physicalNames` `["A_ND"]` | 1 |
  | 7b | `check.ts` 용어 검사의 `path`를 `order`로 | 읽히지 않는 `{ id: nameless }` 뒤의 용어 → `/terms/1/physicalName`(보고 전체) | 1 |
  | 8 | `resolve.ts` (1): `Object.prototype`의 이름을 건너뜀 / 물려받은 값을 읽음 | `physical.types: { constructor: x }`와 `constructor` → 속성의 `x`, `toString` → 속성의 논리 타입 | 1 / 2 |
  | U | (단계 4 기록의 무작위 비교만 잡던 것) 약어 앞뒤의 `_`를 떼고 견줌 | 약어 `A_`, `_A`에 P `A`는 `abbreviation`, `A_`에 P `A_`는 준수 | 2 |
  | (i) | 안 맞은 조각의 나머지를 겹침 없이 셈 | 단어 `가`, 이름 `나가나가나가나가나` → `unmatched` 다섯, 문구 `"나", "나", "나" (and 2 more)` | 2 |
  | (ii) | 도메인 문구의 용어를 후보 전체에서 | `tA(가, X, d1)`, `tB(가, P, d1)`, 속성 `(가, P, d3)` → `term: tB`와 문구 | 2 |
  | (iii) | `unassessable`에 `expected`를 실음 | 용어 기준과 분해 기준의 판정 불가 둘에 `expected` 키가 없음 | 3 |

- **리드의 사례와 다르게 쓴 것**: 7a의 사례(단어 `가`, `가나`(약어 없음), `나`, `다`, 이름 `가다`)는 `가나`가 `가다`의 어느 자리에서도 맞지 않아 그 변이로 답이 바뀌지 않는다. 약어 없는 단어가 맞지만 그 뒤가 덮이지 않는 모양(`가나` + 덮이지 않는 `다`, 덮는 길은 `가` + `나다`)으로 바꿨다. 1의 `unmatched`는 `["가"]`로 보이지만 NFC로 합쳐지지 않은 자모 둘(`가`)이다(테스트는 `ᄀ ᅡ`의 공백을 뺀 그 글과 견준다).
- 테스트 수: `command/dictionary/` 141개 통과(13개 더함).

### 단계 6 (2026-11-29)

- **테스트 먼저**: `project/naming.test.ts`를 먼저 써서 모듈 없음으로 실패를 봤다(파일 전체). `cli`의 `check-naming.test.ts`와 `validate.test.ts`의 사용법 두 행을 고친 뒤, 구현 전의 빌드로 돌려 **43개 중 22개 실패**를 봤다(통과한 21개는 `validate.test.ts`의 다른 사례와 `check-naming`이 없어도 같은 답인 것: `validate`의 예제 출력 등). `core-entry.test.ts`의 새 테스트는 코어를 다시 빌드한 뒤에 처음 돌려 실패를 보지 못했다. 변이 6(`naming: undefined`)이 그 테스트를 실패시키는 것으로 대신 확인했다. 위반 줄 함수 `violationLine`의 단위 테스트 둘과 "오류 없는 모델 둘의 프로젝트" 사례는 구현 뒤에 더했다(아래 변이 10, M6).
- **6.1**: `project/naming.test.ts` "check-naming: checkNamingProject" 5개(예제: `naming`을 뺀 값이 `validateProject`와 `toEqual`, `naming`이 `loadModel`의 위치를 준 `checkNaming`과 같고 첫 위반이 7줄 5칸 / 오류 있는 모델 `a`에는 `'naming' in`이 `false`, 없는 `b`는 파일이 `b/…` / `id`가 같은 두 모델 모두에 `naming` / 기록하는 어댑터에서 파일마다 읽기 1번 / 읽기 실패는 거부). 구현: `project/validate.ts`의 반복을 `readProject(fs, dir, each)`로 뺐다(`validateProject`는 `each`가 결과를 그대로 돌려주는 것. 결과와 기존 `find.test.ts` 등은 그대로 통과), `project/naming.ts`의 `checkNamingProject`와 `NamingProjectResult`, `src/index.ts`. `cli`의 `core-entry.test.ts`에 `checkNamingProject`·`NamingProjectResult`(두 모델, 하나는 `attributes: 3`인 스키마 오류로 `naming` 키 없음).
- **6.2**: `cli`의 `check-naming.test.ts` "check-naming" 20개 + "check-naming: the violation line" 2개 + "check-naming: closed output" 1개. 모든 사례가 종료 코드, stdout, stderr 전체를 견준다. 위반 줄의 기대값은 테스트가 `loadModel`·`checkNaming`의 결과를 FR-08의 꼴로 따로 엮어 만들고(`violationLines`), 첫 줄은 글자 그대로 적는다. 사례: 예제(0, `Naming:` 줄, 23줄), `format/v0/examples`(`shop: `과 `shop/…` 경로), 속성 없는 모델(`no attributes to check`), 모두 준수(`100.0%`), 이름뿐인 용어를 따르는 속성을 더한 예제(`1 not assessable, 23 violation(s)`, `[unassessable]` 한 줄), `cust` 약어를 바꾼 예제(용어 검사 둘이 `25 violation(s)`에 들고 세 수는 그대로), 스키마 오류가 든 엔터티 파일 하나의 임시 모델(1, stdout 빈 것, 그 줄과 `1 error(s)`, `[unknown-word]` 없음), 규칙 오류(`R02`), 경고만 있는 모델(경고 줄 뒤에 위반 줄, 0), 오류 있는 모델과 없는 모델의 프로젝트(1, 없는 모델의 `Naming:` 줄과 위반만), 오류 없는 모델 둘(모델 순서), `id`가 같은 두 모델(1, `P01` 둘, `Naming:`·위반 없음), 안에 `model.yaml`이 있는 모델(`P02`), 사용법 넷, 모델 없는 폴더·없는 경로(2, `validate`와 같은 출력), 이름에 줄바꿈(`\n`이 보이는 한 줄), `validate`의 예제 출력, 닫힌 stdout(900개 모델의 긴 `Naming:` 줄을 첫 덩어리 뒤에 닫아 stderr가 비고 스택이 없음, 종료 0이나 2). `validate.test.ts`는 FR-12의 행대로 "no arguments"와 모르는 명령의 기대 문구만 `Usage: erdmaker <validate|check-naming> <dir>`로 바꿨다(폴더 없음·둘은 그대로).
- **구현**(`cli`의 `main.ts`): 명령 이름표 `COMMAND_USAGE`(명령마다의 사용법), 명령이 없으면 새 사용법, 모르면 `Unknown command: <명령>. ` + 새 사용법, 인자 수가 틀리면 그 명령의 사용법. 폴더 확인·`Cannot read`·`No model found`는 두 명령이 같은 길이다. `okLines`의 판정을 `passedModels`로 떼어 `okLines`와 `check-naming`이 함께 쓴다. `check-naming`은 `validate`의 stderr 줄을 그대로 찍은 뒤 `passedModels`의 모델마다 위반 줄(`violationLine`)을 stderr에, `Naming:` 줄(`namingLine`)을 stdout에 낸다. 모든 줄은 `oneLine`을 거치고 닫힌 출력은 `cli`의 기존 길이다.
- **예제의 출력**(`node packages/cli/dist/bin.js check-naming format/v0/examples/shop`): 종료 0, stdout `Naming: 4 of 27 attributes comply (14.8%), 0 not assessable, 23 violation(s)`, stderr 23줄, 첫 줄 `entities/address.yaml:7:5: warning: attribute "addr_no": name "주소번호" has parts that are not dictionary words: "주소" [unknown-word]`, 끝 줄 `entities/tag.yaml:13:5: … "태그명" … "태그" [unknown-word]`.
- **6.3 깨뜨려 확인한 것**(하나씩 넣고 `pnpm build` 뒤 `cli`의 테스트 넷과 `project`의 테스트 둘을 돌린 뒤 되돌림):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | 위반이 있으면 종료 1 | 9 |
  | 2 | 오류 있는 모델도 검사해 줄을 찍음(코어가 언제나 `naming`, CLI가 `naming` 있는 모델 모두) | 7 |
  | 3 | `P01`·`P02`에 걸린 모델의 `Naming:` 줄을 찍음 | 2 |
  | 4 | `<n>`에 `unassessable`을 셈 / 용어 검사를 뺌 | 1 / 1 |
  | 5 | `toFixed(1)`을 뺌 | 2(`100.0`, `0.0`) |
  | 6 | 오류 있는 모델에 `naming: undefined` 키 | 2(`project/naming`, `core-entry`) |
  | 7 | 모델을 두 번 읽음 | 1 |
  | 8 | `validate`에 폴더가 없을 때 새 사용법 | 2 |
  | 9 | 위반 줄을 `oneLine` 없이 | 1 |
  | 10 | 위치 없는 위반에 `:undefined:undefined` | 바이너리로는 만들 수 없다(`loadModel`의 위치 색인이 모든 위반의 `path`를 가진다). `violationLine`을 내보내 단위 테스트 둘을 더해 1 |
  | M1 | `checked` 0에도 비율 줄 | 1 |
  | M2 | 경고만 있는 모델을 검사하지 않음 | 1 |
  | M3 | `Naming:` 줄에 모델 폴더를 붙이지 않음 | 2 |
  | M4 / M5 | 모르는 명령 / 명령 없음에 `validate`의 사용법 | 2 / 2 |
  | M6 | 첫 모델의 위반만 찍음 | 처음엔 **살아남음** → 오류 없는 모델 둘의 프로젝트 사례를 더해 1 |
  | M7 | 오류가 있으면 위반도 오류 수에 셈 | 1 |

- **정한 세부**(스펙이 열어 둔 문구·순서. `validate`와 같게 했다): (1) `check-naming`의 stdout에는 `OK:` 줄이 없고 그 자리에 `Naming:` 줄만 있다. (2) stderr의 순서는 `validate`가 찍는 줄 전부(프로젝트의 `P01`·`P02`, 모델 순서로 모델마다의 오류와 경고) 다음에 모델 순서로 모델마다의 위반, 끝에 오류가 있으면 빈 줄과 `<n> error(s)`다. (3) 모르는 명령은 인자 수보다 먼저 본다(`check a b`도 `Unknown command`). (4) `no attributes to check`는 `rate`가 `null`일 때(= `checked` 0)이고 판정 불가가 있어도 그 꼴이다. (5) 사용법 오류, 폴더 아님, 모델 없음, 읽기 실패의 문구와 종료 코드는 두 명령이 같다.
- **FR-12의 행 밖의 테스트**: 고치지 않았다. `main.test.ts`는 `main()`의 사용법을 단언하지 않아 그대로 통과했다. 증명의 `changed`에 `packages/cli/src/validate.test.ts`를 더한다.
- 스펙과 계획 사이의 어긋남: 없었다. 멈춘 일은 없다. AC-13이 닫혔다.

### 단계 7 (2026-11-29)

- **스펙 `6fccf24`의 "실리는 것" 표와 제품**: 표의 칸마다 제품의 답을 보는 테스트를 하나 더했다(`check-naming.test.ts` "준수 검사: 실리는 것": 종류와 경우마다 위반의 키 집합 전체를 `toEqual`로, `term`과 `unmatched`의 값도). 처음 돌려 통과했다. **어긋나는 칸이 없다**. 한 가지 글의 점: 표의 `abbreviation`(속성) 행은 `term`을 "문구의 `<t>`(부록 B)"라 적지만 부록 B의 속성 `abbreviation` 문구에는 `<t>`가 찍히지 않는다. 값은 부록 B 머리의 `<t>`의 정의(그 문구의 기준을 준 후보 용어 가운데 사전 순서로 첫 것)로 하나로 정해지고 제품이 그것을 싣는다(적은 용어면 그 용어, 이름 묶음이면 첫 물리명을 가진 첫 용어. 표의 다섯째 줄에서는 모든 후보에 물리명이 있어 묶음의 첫 용어와 같다).
- **7.1** `docs/format-v0.md`: "사전" 절에 ID의 재료, 새 항목이 붙는 파일, 새 사전 파일(`standard.yaml`, `standard_2.yaml`…), 물리명을 잇는 규칙(약어를 적힌 그대로 `_`로, 설정 없음)과 `docs/specs/core-dictionary.md`. "열린 질문"의 수만 건 사전 항목에 스펙 2장의 잰 값과 가리킴.
- **7.2** `CLAUDE.md`: "지금 상태"에 F05까지, `cli`의 두 명령, 명령 35종(17 + 9 + 사전 9의 이름), 사전 명령의 성질, 조회 함수 다섯. "사전 명령은 아직 없다(F05)."를 지웠다. "명령" 절에 `pnpm test` 약 1분 40초(이 단계의 관문에서 99~104초), 새 사용법 문구, `### erdmaker check-naming <dir>`(stderr·stdout의 줄, 예제의 출력, 종료 코드). `prettier --write`.
- **7.3** `docs/stage1-backlog.md`: F05에 상태 줄(`PR #8`), 범위와 수용 기준의 두 문장을 FR-13의 글 그대로, F06에 "**F05에서 넘어온 것**" 한 줄을 FR-13의 글 그대로.
- **7.4** 앞 스펙: `core-commands.md`(FR-04 처리의 거부에 고칠 수 없는 사전 항목과 새 사전 파일의 자리, FR-05 이름 공간 셋, FR-06의 "그 넷뿐이라 이것으로 충분하다"를 사전 폴더의 새 파일과 결정 21로, FR-09의 여섯 목록과 매니페스트만 그대로, 대소문자 규칙의 여섯 목록, 부록 B의 `<kind>`), `core-relationships.md`(FR-11의 26종 뒤에 35종, AC-01의 17종과 9종 뒤에 35종), `core-model-io.md`(FR-11의 사용법 문구 둘). 고친 자리는 모두 F05 스펙을 가리킨다. 대조표의 아홉 칸을 고친 글을 읽고 표시했다.
- **AC별 확인**(5장의 표. 명령은 저장소 루트에서, 빌드 뒤):

  | AC | 명령 | 결과 |
  | --- | --- | --- |
  | AC-01 | `-t` "명령 스키마", "명령 스키마: 사전", "명령 직렬화", "거부 문구: 사전" | 165 / 34 / 44 / 28 통과, `exit=0`. "every command row of appendix B is in the table"가 "거부 문구: 사전" 안에 있다 |
  | AC-02 | `-t '사전의 ID와 파일'` | 22 통과 |
  | AC-03 | `-t '사전 수정과 삭제'` | 14 통과 |
  | AC-04 | `-t '예제 사전 다시 만들기'` | 3 통과 |
  | AC-05 | `-t '사전과 참조'` | 9 통과 |
  | AC-06 | `-t '분해'`, `-t '분해: 참조와 견주기'`, `DECOMPOSE_SEEDS=5000 … decompose-random.test.ts` | 25 / 1 / 1 통과(견준 것 90% 이상의 단언 포함) |
  | AC-07 | `-t '이름의 기준'` | 13 통과 |
  | AC-08 | `-t '타입 풀기'` | 11 통과 |
  | AC-09 | `-t '준수 검사'`, `-t '준수 검사: 따로 만든 판정과 견주기'`, `NAMING_SEEDS=5000 … check-naming-random.test.ts` | 56 / 1 / 1 통과 |
  | AC-10 | `-t '오류가 있는 사전'`, `-t '오류가 있는 사전: 검증기와 같은 읽기'` | 20 / 2 통과 |
  | AC-11 | `-t '사전 저장'` | 36 통과 |
  | AC-12 | `-t '사전 일의 양'`, 시간 테스트 15번씩 | 18 통과. 15/15씩(아래) |
  | AC-13 | `-t 'check-naming'`, `-t 'check-naming: checkNamingProject'` | 29 / 5 통과 |
  | AC-14 | 단계 관문, 증명(`changed`에 FR-12 표의 일곱), 5장의 문서 스크립트, `core-entry.test.ts`, 7.4 대조표 | 모두 `exit=0`, 대조표 아홉 칸 표시 |
  | AC-15 | 단계 관문, `dependencies`의 `node -e`, `bundle.test.ts` | 모두 `exit=0`(`core-entry`와 함께 9 통과) |

  모든 `-t` 실행이 `exit=0`이고 통과가 1개 이상이다. 닫히지 않은 AC는 없다.
- **시간 테스트 15번씩**(7.5. 가장 빠른 값의 범위, 회마다 다섯 값의 범위): `naming.perf` FR-11 모델 **15/15**, 217.2~236.4 ms(217.2~281.8). 같은 이름 모델 **15/15**, 73.8~81.4 ms(73.8~123.0). `dictionary-command.perf` **15/15**, 620.3~658.9 ms(620.3~760.3). `editor.perf` **15/15**, 59.8~63.6 ms. `sync.perf` **15/15**, 1,170.1~1,232.2 ms.
- **검증**: 커밋 전 단계 관문 `exit=0`: **127개 파일, 2,405개 통과·2개 건너뜀, `pnpm test` 103.9초**(기준선 1.0의 93.0초, 단계 4의 90.9초. 단계 5의 시간 테스트 셋이 약 7초를 더했다). 증명은 `changed` 일곱(단계 1·2의 여섯과 `cli`의 `validate.test.ts`)으로 `exit=0`.
- **글을 정하며 망설인 것**: (1) `CLAUDE.md`의 `check-naming` 절에서 `P01`·`P02`에 걸린 모델은 "검사를 하지 않는다"가 아니라 "줄을 내지 않는다"로 적었다(`checkNamingProject`는 그 모델에도 `naming`을 붙이고 CLI가 찍지 않는다. FR-08 그대로). (2) F02 스펙의 사용법 문구는 옛 문구를 지우고 새 문구 둘을 적은 뒤 F05 스펙을 가리켰다(옛 문구를 남기면 5장의 스크립트가 실패한다). (3) F03 스펙 FR-01 조건 4의 "다섯 목록"은 FR-12의 목록에 없어 그대로 두었다(뜻이 지금도 맞다: 조건 4는 다섯 목록에만 적용한다. FR-09 쪽 글에 그렇게 적었다).
- 스펙과 계획 사이의 어긋남: 없었다. 멈춘 일은 없다. AC-14, AC-15가 닫혔고 모든 AC가 닫혔다.
