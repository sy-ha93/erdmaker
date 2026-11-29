# F05 `core-dictionary` 분석 보고서

**분석일**: 2026-11-29
**대상**: 사전 명령 9종, 순수 함수 넷(`decomposeTerm`, `namingFor`, `resolveType`, `checkNaming`), `writeChanges`의 사전 저장, CLI `check-naming`과 `checkNamingProject` (브랜치 `feature/core-dictionary`)
**스펙**: [docs/specs/core-dictionary.md](../specs/core-dictionary.md) FR-01~FR-13, AC-01~AC-15, 부록 A~C. 결정 기록 [docs/decisions/core-dictionary.md](../decisions/core-dictionary.md) D-00~D-02. F04 계획 2장(제약), 5장(품질 관문)
**환경**: Node 22.23.3, WSL2. 기준 커밋 `515ebf7`(`docs/handoff/core-dictionary-base.txt`), 스펙 커밋 `65989b7`(`-spec.txt`).

표기: **[확인: 방법]** 이 세션에서 실행하거나 파일을 읽어 확인함. **[미확인]** 구현 중에 확인해야 함.
실험은 저장소를 건드리지 않으려고 저장소 사본(`spikes/`, `.git` 제외)에서 했다: `/tmp/claude-1000/-home-pc-workspace-erdmaker/b8f44d43-ccc8-4fde-9628-61167fb5c8ee/scratchpad/f05/repo`(새로 `pnpm build`). 스크립트는 같은 폴더의 `scripts/` 아래에 있다(저장소 밖, 사라질 수 있다): `big.mjs`(큰 사전 측정), `naming-ref.mjs`(FR-03~FR-07의 종류·수만 옮긴 버리는 참조 구현), `example-naming.mjs`, `naming-perf.mjs`, `ac04.mjs`, `folders.mjs`. FR-10의 영향은 사본의 `write-changes.ts`만 고쳐 기존 테스트를 돌려 봤다.

## 0. 요약

1. **스펙의 예제 수는 따로 짠 참조 구현에서 그대로 나온다.** 대상 27, 준수 4(`customer.cust_no`, `customer.cust_nm`, `order.ord_no`, `order.ord_dtm`), 판정 불가 0, 14.8%, 위반 23이 모두 `unknown-word`, `order`의 위반은 `ship_addr_no`·`bill_addr_no`·`total_amt`·`created_at`. 단어 `상품`(`PROD`)을 더하면 6 / 21 / 22.2. `cust`의 약어를 `CUSTOMER`로 바꾸면 용어 검사 `abbreviation` 2건이 더해지고 세 수는 그대로다. [확인: `example-naming.mjs`]
2. **부록 C의 바이트 재현은 지금 직렬화기로 된다.** 키를 거꾸로 넣고 목록을 `domains, terms, words` 순으로 넣은 데이터를 `serializeItem`에 넣어도 예제 `dictionary/standard.yaml`과 바이트가 같다. 정규형(`canonical`)이 스키마 순서로 다시 놓기 때문이다. 재료 규칙으로 만든 ID도 `cust, ord, no, nm, dtm`과 `cust_no, cust_nm, ord_no, ord_dtm`. `{}` → `{}\n`, `{ words: [] }` → `words: []\n`. [확인: `ac04.mjs`]
3. **FR-12의 "고칠 테스트" 목록에서 셋이 빠졌다**(5장 S1). FR-10을 최소로 넣은 사본에서 실패한 테스트는 다섯이다. 스펙이 꼽은 둘 말고 `write-changes.test.ts`의 "only items whose object differs are serialized and read"(401행: 사전을 `data: {}`로 바꾼 뒤 `order` 하나만 써진다고 단언)와 "a path after's manifest or a dictionary holds is not removed"(1009행)가 실패했다. 다섯째는 패치의 전개 연산자 때문이었다(`source-guard.test.ts`). 실행하지 않고 찾은 것이 하나 더 있다: `cli/src/core-entry.test.ts` 41행의 `toHaveLength(26)`. [확인: 사본에서 `vitest run --project unit packages/core/src`. 84개 파일, 1903개 중 5개 실패]
4. **큰 사전 한 파일에서 사전 명령 하나는 이 컴퓨터에서 약 4.2 s다**(관문 10 s). 단어 10,000·용어 30,000·도메인 8, 6.02 MB, 290,112줄: `loadModel` 8,164 ms, `validateModel` 273 ms, `serializeModel` 1,749 ms, 사전 항목 하나의 `serializeItem` 1,765 ms, `createEditor` 283 ms. 처리를 흉내 내어 단어 하나를 고치면 사본 0.3 ms, `endModel` 3,899 ms(전후 `serializeItem` 둘과 정규형 확인 둘), `validateModel` 247 ms다. 이어지는 `writeChanges`(FR-10 패치)가 1,752 ms. 엔터티만 고치는 `attribute.update`도 231 ms다. 명령마다 `validateModel`이 사전 전체를 스키마로 보기 때문이다. [확인: `big.mjs`, 3회 중 최솟값]
5. **AC-12의 `word.update` 시간 테스트는 그 하나로 `pnpm test`에 약 25~30 s를 더한다**(준비 1회와 5회 × 약 4.2 s, 모델 만들기 별도). F04 계획이 정한 "더하는 시간 15 s"와 15번 되풀이 관문(약 7분)에 닿는다. 스펙은 조건을 정했고 이 비용은 적지 않았다(9장 권고 4).
6. **이름 묶음(FR-03)은 꾸밈이 아니다.** 같은 이름의 용어 30,000개와 속성 15,000개에서 후보를 속성마다 훑으면 15~20 s다. 스펙대로 물리명 → 도메인 집합으로 미리 묶어야 1,000 ms 관문에 든다. FR-11 모델(엔터티 1,000 × 속성 15, 단어 1만·용어 3만)에서 참조 구현은 색인 69~102 ms + 검사 63~77 ms였다(`checked` 15,000, `compliant` 5,000). [확인: `naming-perf.mjs`]
7. **검증기의 읽는 도우미는 대부분 내보내져 있지 않고 `validate/rules/`는 고칠 수 없다**(AC-14). 내보낸 것은 `readEntity`, `readDictionary` 등이고 `readAttribute`, `attributeType`, `text`는 모듈 안의 것이다. `readEntity`로 엔터티와 속성(`id`, `name`, `scope`, `domain`, `term`, `rolenamed`, `migratedFrom`, `index`)을 읽고, `physical.name`·`type` 객체·`physical.types`는 `index`로 날것 항목을 다시 찾아 `plain.ts`의 `field`로 읽게 된다. `attributeType`의 "`domain`이 이긴다"는 새 코드에 다시 적는다. `readDictionary`는 단어·용어의 `name`과 약어를 읽지 않으므로 색인에는 쓸 수 없다.
8. **`writeChanges`의 여섯 목록은 "모델 폴더 안" 조건과 떨어뜨려야 한다.** `readModelShape`(`model-shape.ts` 172~176행)는 `items`(다섯 목록)만 모델 폴더 안에 있는지 보고, 사전은 `dictionaries`로 따로 모은다. `SAVED_LISTS`에 사전을 넣으면 `../dictionary/…`가 `is outside the model folder`로 막힌다. 저장만 `items`와 `dictionaries`를 함께 돌아야 한다.

## 1. 관련 코드 탐색 결과

### 1.1 기존 파일과 이 기능

| 파일(`packages/core/src/`) | 지금 | F05에서 |
| --- | --- | --- |
| `command/types.ts` 333~367행 | `SubCommand` 26종, `Command`, `CommandType` | 9종의 인터페이스. 공개 이름 6개의 타입(새 파일에 두어도 된다) |
| `command/schemas.ts` 389행~ | `commandSchemas: { readonly [T in CommandType] }`, 깊이 얼림, 옮겨 적은 규칙 상수(`ENTITY_NAME` 등), `idList()`(21~26행, `uniqueItems: true`를 늘 붙인다) | 9종. 용어 `words`는 `uniqueItems`가 없는 ID 배열(`minItems: 1`)이라 `idList`를 쓸 수 없다. `file`은 명령만의 필드(`minLength: 1`) |
| `command/check.ts` | 종류별 지연 컴파일, `prepareSchema` | 그대로. `synonyms`의 `uniqueItems`는 준비 단계가 바꿔 넣는다 |
| `command/registry.ts` 69~134행 | `HANDLERS` 26종, 모듈을 거쳐 부른다(바꿔치기용) | 9종 |
| `command/find.ts` 9~33행 | `Refusal`(`validation` 포함), `only(positions, missing, shared)` | 사전 찾기 `findWord`/`findTerm`/`findDomain`. 문구 `… is not unique in the dictionary` |
| `command/ids.ts` 23~59, 99~131, 138~143, 249행 | `IdSpace` 종류, `firstSlug`(모듈 안), `idBase`, `taken`(`<kind> id "<id>" is already used`), `chooseId`(`_2`, `_3`…, `files`가 없으면 이유 1만) | 종류 `word`, `term`, `domain`(파일 없음 → `member`처럼 이유 1만, Windows 이름 검사도 없음). `IdSource`에 셋, 재료는 결정 2 |
| `command/slug.ts` | `slugify`: 앞 256 코드 단위, NFKC, 한글 로마자(부록 C), 63자 | 그대로. `고객` → `gogaek`, `번호` → `beonho`, `!!!` → `""` [확인: `ac04.mjs`] |
| `command/paths.ts` 211~258, 261~288, 296~308행 | `dictionaryFolders`, `dictionaryFolderOf`(구성요소를 `pathKey`로 견준다), `fileSpace`(폴더가 `NewItemFolder` 넷뿐), `listReservedFiles`(네 폴더) | 새 사전 파일의 자리와 "다른 종류의 폴더 안" 판정. `listReservedFiles`는 그대로(결정 21) |
| `command/working.ts` 24~31, 93~140, 549행~ | `LIST_NAMES`에 `dictionaries`가 이미 있다. `copyData`의 `default`는 데이터 객체의 얕은 사본(138행). `own`(1352행), `append`(1308행), `positions`(884행: 네 목록뿐), `isUsedKey`(1652행, private), `files`(1641행, private) | 사전 항목 소유(`words`/`terms`/`domains` 가운데 손댄 목록만 사본), 사전 ID 색인(종류 → ID → (항목 자리, 목록 안 자리)), 새 사전 파일의 경로 질문 |
| `command/changes.ts` 15~22, 80~139행 | `SCHEMAS`에 `dictionaries → dictionary`가 이미 있다. `endList`는 손댄 항목마다 전후 `serializeItem`과 정규형 확인 | 바꿀 것 없음. 비용은 4장 |
| `command/editor.ts` 229~310행 | 처리 → `runPhase` → `endModel` → `validateModel` → (가)(다)(나) → 이력 | 바꿀 것 없음. 사전 명령은 표시하지 않으므로 `runPhase`가 아무것도 하지 않는다 |
| `command/model-shape.ts` 5~19, 129~176행 | `SAVED_LISTS` 다섯, `items`와 `dictionaries`를 따로 모은다 | 그대로 두기를 권한다(0장 8) |
| `command/write-changes.ts` 14, 43~75, 110~208행 | 다섯 목록만 쓰고 지운다. 142행이 사전 경로를 `held`에 넣어 지우지 않게 한다. 대소문자 검사도 다섯 목록 | 여섯 목록(FR-10). 2장 |
| `command/work.ts` | `WorkKind` 셋, `LinkWorkKind` 여섯, 오버로드(F03 서명이 마지막이어야 한다: 23~27행) | 사전용 종류(예: `'dictionary-index'`, `'decompose'`, `'follow'`)를 새 오버로드로 더하고 F03 서명은 마지막에 둔다 |
| `model/types.ts` 154~189행 | `DictionaryData`의 단어·용어·도메인은 이름 없는 인라인 타입. 도메인 `type`은 필수 | 스펙의 메모리 모양과 같다. 필요하면 `DictionaryData['words'][number]`로 꺼낸다 |
| `model/load.ts` 169~185행 | 사전 폴더마다 `*.yaml`(하위 폴더 포함) 한 번씩, 처음 찾은 순서. 스키마 오류 파일은 빠지고 그 `issues`만 남는다 | 결정 21: 부르는 쪽이 `LoadResult.issues`의 `file`을 `reservedFiles`에 넣는다(모델에 든 파일은 `reservedPaths`가 뺀다) |
| `validate/plain.ts` | `field`, `indexed`, `listed`, `ownStrings`(모두 던지지 않음) | 색인과 조회의 읽기 |
| `validate/rules/read.ts` 182~226, 298~315행 | 0장 7 | `readEntity`만 쓸 수 있다 |
| `validate/rules/index.ts` 128~176행 | 사전의 `R01`(종류별 이름 공간, 첫 것이 이긴다)과 용어의 `R02` 문구 | 문구가 AC-05와 같다 |
| `validate/issues.ts` | `placeIssue`, `finishIssues`, `FilePositions` | 위반의 `line`·`column`(`Issue`가 아니므로 꼴을 맞춰 부른다) |
| `project/validate.ts` 100~132행 | 모델마다 `loadModel` → `validateModel`, `positions`는 매니페스트 것만 남긴다 | `checkNamingProject`가 같은 반복을 쓰도록 안쪽 함수로 뺀다("한 번씩만 읽는다") |
| `index.ts` | 공개 이름 | 값 5, 타입 6 |
| `cli/src/main.ts` 16, 98~119, 146~195행 | `USAGE` 하나, `okLines`(P01·P02에 걸린 모델을 고른다), `oneLine`, `describeError`, 종료 코드 | 명령 분기, 사용법 문구 셋, `Naming:` 줄은 `okLines`와 같은 판정으로 고른다 |

### 1.2 명령 하나의 흐름 (F03·F04에서 그대로)

```
execute → readCommand(스키마) → Working → handler(찾기 → 들어갈 항목 → id-taken → 고치기)
        → runPhase(표시 없음: 아무 일 없음) → endModel(손댄 사전 항목 전후 serializeItem, 정규형 확인)
        → validateModel(모든 항목의 스키마 + R01~R12) → (가) unwritable → (다) unloadable → (나) 오류 수 → 이력
```

- F03/F04의 한 종류는 이렇게 이어진다: `schemas.ts` 상수와 `command()` → `types.ts` 인터페이스 → `registry.ts` 한 줄 → `handlers/<x>.ts`(찾기는 `find.ts`, ID는 `ids.ts`, 목록 작업은 `working.ts`의 도우미만) → 받는 규칙은 편집기 몫 → 테스트(`testing/commands.ts`의 표본 하나와 `items`, 종류마다 거부 문구 표, 일의 수, 시간).
- 표본(`SampleCommand`, `testing/commands.ts` 43~56행)은 `start`, `before`, `items(model)`(파일 → 데이터, 지운 것은 `null`)이다. `dataAt`(58~69행)는 다섯 목록만 찾으므로 사전 파일 표본에는 넓혀야 한다.

### 1.3 재사용할 것

| 대상 | 위치 | 쓰는 곳 |
| --- | --- | --- |
| `applyUpdate` | `handlers/update.ts` 21행 | 9종의 `set`/`unset`(사전에는 `physical`이 없어 모두 통째로 바뀐다) |
| `copyFields`, `idTaken` 꼴 | `handlers/members.ts`, `handlers/subject-area.ts` | 생성 명령 |
| `chooseId`, `idBase`, `idProblem` | `ids.ts` | 재료 셋을 더한 사전 ID |
| `dictionaryFolders`, `pathKey`, `InitialPaths.otherCase` | `paths.ts` | 새 사전 파일의 폴더, 쓰인 경로, 대소문자 |
| `field`, `indexed`, `ownStrings` | `validate/plain.ts` | FR-03의 표 |
| `readEntity` | `validate/rules/read.ts` 212행 | 대상 엔터티와 속성 |
| `placeIssue` | `validate/issues.ts` 13행 | `positions`가 있을 때의 줄과 칸 |
| `compareCodeUnits` | `compare.ts` | 위반의 순서 |
| `oneLine`, `describeError`, `okLines`의 판정 | `cli/src/main.ts` | `check-naming` |
| `bestTime`, `expectLinearTime` | `testing/timing.ts` | AC-12 |
| `Random`, `randomString` | `testing/generate.ts` | AC-09의 무작위 비교 |
| `recordingFileSystem` | `testing/recording-fs.ts` | AC-11 |

외부 의존성은 더하지 않는다. NFC는 `String.prototype.normalize('NFC')`, 코드 포인트는 `for…of`·`codePointAt`, 공백은 `/\s/u`로 된다(모두 ES2015, `tsconfig`의 `ES2022` 안). NFD로 적은 `부서장`과 `부 서장`, ` `·`　`·`﻿`는 NFC·공백 빼기 뒤 `부서장`과 같고, `​`(폭 없는 공백)는 `\s`가 아니라 남는다. NFC가 코드 포인트를 늘리는 글자가 있다(`क़` → 2개, `שּׁ` → 3개). 날것 400 코드 단위에서 자르므로 정규화한 글은 1,200 코드 포인트를 넘지 않는다. 짝 없는 서로게이트에도 던지지 않는다. [확인: `node -e`] `isWellFormed`(ES2024)와 `Intl.Segmenter`는 쓰지 않는다.

## 2. 영향 범위

### 2.1 만들 파일 (제안)

```
packages/core/src/command/dictionary/      ← command/ 아래: source-guard가 자동으로 본다
  read.ts       FR-03의 표: 단어·용어·도메인·속성 읽기, 이름 정규화(raw 400 → NFC → \s 빼기 → 100)
  index.ts      색인 하나(ID 첫 것, 이름 → 단어들, 이름 → 약어 집합(약어 길이별), 이름 묶음, 용어 물리명), 마지막 하나 기억
  decompose.ts  FR-04: 뒤에서부터 덮임·최소 안 맞음, 깊이 우선 후보 50개, truncated
  basis.ts      FR-05의 기준을 정하는 내부 함수 하나(namingFor와 checkNaming이 함께 쓴다. 테스트가 바꿔치기)
  follow.ts     FR-07 4의 따라가기(i, j)
  naming.ts     공개 함수 넷: 바깥에서 예외를 잡아 빈 답
  messages.ts   부록 B의 위반 문구, 50 코드 포인트 자르기
packages/core/src/command/handlers/dictionary.ts   9종의 처리
packages/core/src/project/naming.ts                checkNamingProject
```

`command/` 밖에 두면 `source-guard.test.ts`가 보지 않는다(F04 계획의 제약: "방지선이 보지 못하는 command/ 밖에 모델 목록을 훑는 제품 코드를 두지 않는다"). 대신 그 검사는 `.slice(`, `.join(`, `.includes(`, `...`를 막으므로 글 다루기가 많은 이 코드에 `// work-ok:` 표시가 늘어난다. 이름이 100 코드 포인트 이하이고 물리명이 10,099 코드 단위 이하라서 이유는 "한 이름" 하나로 적힌다. `UNGUARDED`에 넣지 않는다.

### 2.2 고칠 파일

| 파일 | 고칠 것 |
| --- | --- |
| `command/types.ts`, `schemas.ts`, `registry.ts`, `find.ts`, `ids.ts`, `working.ts`, `work.ts` | 1.1의 표 |
| `command/paths.ts` | 사전 파일 경로 질문(`FileSpace`의 폴더가 고정 넷이라 새 함수) |
| `command/write-changes.ts` | `owned`/`writes`/`held`/대소문자를 `items`와 `dictionaries` 모두로. 머리 주석 81~108행 |
| `project/validate.ts` | 안쪽 반복을 빼서 `checkNamingProject`와 함께 쓴다(`validateProject`의 결과는 그대로) |
| `index.ts`, `cli/src/main.ts` | 공개 이름, 명령 분기 |

### 2.3 테스트 영향 (FR-12와 견줌)

| 테스트 | FR-12에 있나 | 바뀌는 것 |
| --- | --- | --- |
| `command/write-changes.test.ts` "manifest and dictionaries are never read, written or removed"(1030행), "the five lists only…"(366행) | 있음 | 사본에서 실패 확인 |
| 같은 파일 "only items whose object differs are serialized and read"(401행) | **없음** | 사전을 `data: {}`로 바꾼 `after`에서 `dictionary/standard.yaml`도 직렬화되고 써진다 |
| 같은 파일 "a path after's manifest or a dictionary holds is not removed"(1009행) | **없음** | 사전 갈래에서 `x.yaml`이 사전 `{}`로 써진다(`written: ['x.yaml']`) |
| `cli/src/core-entry.test.ts` 41행 `toHaveLength(26)` | **없음** | 35. 새 공개 이름의 확인도 여기에 두면 AC-14 |
| `command/schemas.test.ts` 20행 `APPENDIX_A`, 308행 `TRANSCRIBED`, 411·715행 26종, 537~606행 `tied`, 608~655행 옮겨 적은 자리 목록 | "동기화 테스트"로만 | 9종의 행, 옮겨 적은 필드(`englishName`, `abbreviation`, `classifier`, `synonyms`, `forbiddenWords`, `physicalName`, `category`), 용어 `words`의 `minItems` 묶음 |
| `command/handlers.test.ts` 67~72행, `undo-roundtrip.test.ts` 41행 | 있음 | 26 → 35 |
| `testing/commands.ts` 표본, `dataAt` 58~69행 | 표본만 | `dataAt`가 사전을 찾게 |
| `command/phase-editor.test.ts` 86행 `SAMPLE_COMMANDS.length - 9` | — | 새 종류마다 표본이 하나면 그대로 맞다(35 − 9 = 26). 하나보다 많으면 깨진다 |
| `command/hostile.test.ts` 151행, `serializable.test.ts` 33행 | — | 수가 없어 그대로. 새 표본도 "명령과 객체를 나누지 않음"을 지켜야 한다 |
| `command/source-guard.test.ts` | — | `arrayContaining`에 새 경로를 더하는 것은 선택 |
| `cli/src/validate.test.ts` 239·245행 | 있음 | 사용법 문구 |
| `paths.test.ts`, `model-shape.test.ts`, `writable.test.ts`(249~269행 `serializeItem` 호출 수) | — | 그대로여야 한다 |

## 3. 아키텍처와 따를 규칙

- **명령이 계산하지 않는다**(결정 12). 처리는 사전 항목 하나만 바꾸고 `working.mark`를 부르지 않는다. `phase-editor.test.ts`의 "reconcile이 불리지 않음" 단언이 새 표본에도 걸려 FR-02를 덤으로 본다.
- **사전 항목의 소유**: `own('dictionaries', p)`의 기본 사본은 `{ ...data }`다. 데이터가 객체가 아니면(`3`) `{}`가 돼 모델이 바뀐다. 그래서 "고칠 수 없는 항목"(부록 B `validation`)은 **소유하기 전에** 거부한다. `copyData`에 사전 갈래를 더하되 손댄 목록만 새 배열로 하고 고친 항목은 새 객체로 바꾼다(제자리 수정 없음). 이때 `noteWork('copy', 목록 길이)`.
- **ID 색인**: `Working.positions`는 네 목록뿐이다. 사전용으로 종류마다 ID → 자리 목록을 처음 물을 때 한 번 만들고(사전 크기에 선형, FR-11 "명령"), `append`·삭제 때 고친다. 겹친 ID는 `ambiguous-target`, `hasId`는 생성의 `chooseId`가 쓴다. 이름과 `id`가 글이 아닌 항목은 색인에 넣지 않는다(FR-09).
- **새 사전 파일**: `dictionaryFolders(…)[0]`에 `standard.yaml`, `standard_<n>.yaml`. 쓰임은 `isUsedKey`(예약 경로 포함)와 `InitialPaths.otherCase`이고 둘 다 private이므로 `Working`에 공개 질문 하나를 더한다. 다른 종류 폴더 판정은 `dictionaryFolderOf`(paths.ts 239행)처럼 구성요소를 `pathKey`로 견준다.
- **순수 함수 넷**: 공개 함수 바깥에서 `try/catch`로 빈 답(FR-03). 색인과 기준 함수는 다른 모듈에 두고 모듈을 거쳐 부른다(AC-10의 바꿔치기, 7장의 "같은 함수"). 사용자 글은 `Map`/`Set` 키로만 쓴다(`dbms: 'constructor'`).
- **캐시**: `endModel`은 바뀌지 않은 목록에 시작 배열을 그대로 쓴다(`changes.ts` 164~166행). `model.dictionaries` 배열과 항목 객체로 "마지막 하나"를 기억하면 AC-12의 "`attribute.update` 뒤 다시 만들지 않음"이 된다.
- **이주 관계**: 대상 판정은 `migratedFrom`(유효한 출처 하나 이상)과 `rolenamed === true`뿐이다. `readEntity`의 `Attribute.migratedFrom`이 정확히 그 읽기다.

| 관심사 | 패턴 | 위치 |
| --- | --- | --- |
| 오류 처리 | 처리는 `Refusal`을 돌려준다. 편집기가 `internal`로 감싼다. 조회는 던지지 않는다 | `find.ts`, `editor.ts` 196~207행 |
| 검증 | 명령은 Ajv(`commandSchemas`), 모델은 `validateModel`, 받는 규칙 (가)(다)(나) | `check.ts`, `editor.ts` 273~300행 |
| 일의 양 | `noteWork` 바꿔치기, `source-guard` 글 검사 | `work.ts`, `source-guard.test.ts` |
| 파일 | 어댑터만. 코어 기본 진입점에 Node API 없음(`cli/src/bundle.test.ts`) | `fs/adapter.ts` |

## 4. 위험과 확인 결과

### 4.1 큰 사전의 비용 [확인: `big.mjs`]

| 단계 | 시간 | 뜻 |
| --- | --- | --- |
| 파일 만들기 `serializeItem` | 1,925 ms(첫 번), 1,765 ms(가장 빠른 것) | 사전 명령 하나에 둘(전후 비교), 저장에 하나 |
| `loadModel`(메모리 어댑터) | 8,164 ms | YAML 읽기. F05 범위 밖(열린 질문 3) |
| `validateModel` | 273 ms | **모든 명령**에 한 번. 엔터티만 고치는 `attribute.update`도 231 ms |
| 흉내 낸 `word.update` | 사본 0.3 ms + `endModel` 3,899 ms + `validateModel` 247 ms ≈ 4.15 s | AC-12의 10 s 관문. CI가 2배 느리면 약 8.3 s |
| 그 뒤 `writeChanges` | 1,752 ms | AC-12 밖. 화면은 명령마다 저장하므로 단어 하나에 약 6 s |
| 이력 | `terms` 배열은 시작 모델과 나눠 갖고 `words`만 새 배열 | 실행 취소 한 칸은 손댄 목록의 칸 수(포인터)만큼. 사전 전체를 베끼지 않는다 |

- 비용은 거의 모두 `endList`(changes.ts 103~121행)의 전후 직렬화다. 줄이는 길: 앞 명령이 끝에서 만든 글을 항목 객체 → 글의 `WeakMap`으로 기억해 다음 명령의 "전" 직렬화를 건너뛴다(약 1.8 s 절약). `writable.test.ts` 249~269행은 새로 만든 편집기의 첫 명령에서 호출 수를 세므로 그 단언은 그대로 맞을 수 있다. 스펙이 요구하지 않으니 계획에서 정한다. **[미확인]**
- 받는 규칙의 (다)는 정규형 확인을 전후 둘 다 한다(114행은 시작 항목이 정규형으로 스키마를 지켰을 때만 끝 항목을 본다). 위 3.9 s에 들어 있다.

### 4.2 조회의 비용 [확인: `naming-perf.mjs`, 참조 구현]

- FR-11 모델: 색인 69~102 ms, 검사 63~77 ms. 관문 1,000 ms에 여유가 크다.
- 같은 이름의 용어 30,000개: 후보를 속성마다 훑으면 15.2~20.3 s다. FR-03의 이름 묶음(물리명 → 도메인 집합, 물리명 없는 용어의 도메인 집합, 앞 3개와 나머지 수)을 색인에서 한 번 만들어야 한다. 그렇게 하면 속성 하나가 맵 찾기 상수 번이다.
- FR-07 4의 따라가기는 참조 구현에서 (i, j) 집합으로 돌렸다. AC-12의 칸 한도(100,000)는 식(40,400, 40,602 + 200)보다 넉넉하다. 세는 자리는 계획에서 정한다.

### 4.3 그 밖의 확인

- **예제의 수**: 0장 1. 속성 36개, 이주 12(롤네임 3), `term`이 적힌 것 9.
- **폴더 판정**: `dictionaries: [entities]`, `[entities/dict]`, `[Layouts]`, `[../dictionary]`인 빈 모델은 `loadModel`과 `validateModel` 오류가 0개다. **`[.]`인 모델은 `loadModel`에서 늘 `model.yaml`의 `schema` 오류 4개가 난다**(사전 폴더가 모델 폴더라 `model.yaml`을 사전으로 읽는다). AC-02의 `[.]` "만들어진다"는 손으로 만든 모델의 편집기에서만 맞고, 저장 뒤 다시 읽으면 오류가 있다(`check-naming`은 그 모델을 검사하지 않는다). [확인: `folders.mjs`]
- **깨진 사전의 저장**: `serializeItem`은 `{ words: [3, { id: 5 }, …] }`, `{ words: 3 }`, `3`을 던지지 않고 그대로 쓴다. `validateModel`은 스키마 오류 셋을 낸다. 그래서 AC-10의 "목록에 `3`과 `{ id: 5 }`가 낀 사전에서 다른 단어의 `word.update`"는 (가)(다)에 걸리지 않고 (나)의 오류 수가 같아 받아들여진다. `abbreviation: ""`와 `physicalName: ""`는 스키마가 받는다(FR-03은 "없다"로 읽는다).
- **위치**: 예제 `entities/address.yaml`의 `/attributes/0/name`은 7:5, `/attributes/0`은 6:5, `/attributes/0/physical/name`은 11:7, 사전의 `/terms/0/physicalName`은 35:5. AC-13의 첫 줄 위치가 있다.
- **CLI 지금**: `validate` 예제 stderr는 비어 있다(경고 없음). 그래서 AC-13의 "stderr 23줄"이 위반 줄만이다. `check-naming`은 지금 `Unknown command: check-naming. Usage: erdmaker validate <dir>`, 종료 2. [확인: `bin.js`]

## 5. 스펙과 코드가 맞지 않는 것, 스펙이 정하지 않은 것

- **S1 (FR-12 목록)**: 2.3의 "없음" 셋(`write-changes.test.ts` 401행과 1009행, `core-entry.test.ts` 41행). 1009행의 사전 갈래는 "엔터티가 있던 경로를 사전이 가진다"는 사례다. FR-10대로면 `x.yaml`이 쓰인다(또는 새 경로로 보면 `occupied`로 거부된다). 어느 쪽이든 단언이 바뀐다. 스펙의 "그 밖의 테스트는 단언을 바꾸지 않고"와 부딪치므로 리드가 FR-12에 더해야 한다. `schemas.test.ts`는 "동기화 테스트"보다 넓게 바뀐다(`APPENDIX_A`, `TRANSCRIBED`, 자리 목록, `tied`).
- **S2 (FR-10 ↔ `model-shape.ts`)**: "보는 목록에 사전을 더한다(여섯 목록)"를 `SAVED_LISTS`에 넣는 것으로 읽으면 바깥 사전이 FR-01 조건 4로 막힌다. 저장만 두 모음을 함께 돌게 적으면 된다(구현 선택이지 모순은 아니다).
- **S3 (FR-03 "같은 ID는 첫 것" ↔ "`name`이 글이 아니면 그 항목이 없다")**: `{ id: w }`(이름 없음) 뒤에 `{ id: w, name: … }`가 있으면 둘째를 쓰는지 정하지 않았다. 검증기의 `R01`은 이름과 상관없이 첫 것을 센다(index.ts 141~144행). 표의 순서대로라면 "없는 항목"을 먼저 거르고 남은 것 가운데 첫 것이다. 그 경우 명령 쪽도 `not-found`와 `id-taken`이 같은 걸러냄을 따르게 맞춘다.
- **S4 (FR-03 ↔ `validate/rules/` 고정)**: "검증기에 같은 필드의 읽는 법이 있으면 그것을 쓴다"인데 `readAttribute`와 `attributeType`이 내보내져 있지 않고 AC-14가 그 폴더의 변경을 막는다. `readEntity`를 쓰고 `attributeType`의 규칙은 다시 적는다(같은 뜻인지는 테스트로 본다).
- **S5 (AC-12 시간)**: 조건은 맞다. 다만 F04 계획의 "더하는 시간 15 s"와 15번 되풀이 관문을 이 테스트 하나가 넘는다(0장 5). 계획에서 "15번은 단계 8에서 한 번"처럼 정하거나 리드가 기준을 고친다.
- **S6 (AC-02 `[.]`)**: 4.3. 모순은 아니고 다시 읽기의 한계다. 8장 한계에 한 줄이 필요하다.
- 스펙이 정하지 않은 것: 사전용 `noteWork` 종류의 이름(FR-11 "따로"), 색인 기억의 자리(모듈 변수 하나), 9종 표본이 시작할 모델(예제/빈 모델).

## 6. 기술 부채

| 자리 | 지금 | 권고 | 우선 |
| --- | --- | --- | --- |
| 명령마다 `validateModel` | 사전 4만 항목에서 엔터티 명령도 약 230 ms | F09 전에 "바뀐 항목만 스키마로 보기"를 따로 다룬다(F05 밖) | 중 |
| `endList`의 전 직렬화 | 사전 명령의 절반(약 1.8 s) | 4.1의 글 기억(선택) | 중 |
| `work.ts` 오버로드 | 종류 모음이 셋째가 된다 | 사전 종류도 `link-work.ts`처럼 "0칸 보고 없음" 도우미 | 낮 |

## 7. 권장 접근

1. 저장(FR-10)을 먼저, 명령 없이 손으로 만든 모델로 시험한다. 바뀌는 F03 테스트 넷이 한 단계에 모인다.
2. 색인 → 분해 → 기준·타입 → 준수 검사 순서로 순수 함수를 쌓는다. 무작위 비교(AC-09)는 코어 함수를 부르지 않는 테스트 판정으로 한다.
3. 명령은 생성 셋(ID·파일 규칙)과 수정·삭제 여섯으로 나눈다. 종류의 스키마와 처리는 같은 커밋에 둔다(F04 결정 2).
4. CLI는 마지막에 한다. `validateProject`의 반복을 빼서 함께 쓴다.
- 피할 것: 명령 안에서 사전을 계산하기, `command/` 밖에 모델을 훑는 코드 두기, 사용자 글을 객체 키로 쓰기, 재귀 걷기(분해의 깊이 우선 걷기도 명시적 스택), 후보 50개로 준수 판정하기.

## 8. 꼭 읽을 파일 (yyy-plan 전에)

| 파일 | 이유 | 우선 |
| --- | --- | --- |
| `packages/core/src/command/working.ts` 24~140, 549~600, 1295~1420, 1585~1673행 | 소유, 사본, 쓰인 경로 | 필수 |
| `packages/core/src/command/changes.ts` 80~139행 | 끝 비교와 비용 | 필수 |
| `packages/core/src/command/write-changes.ts`, `model-shape.ts` 129~176행 | FR-10, S2 | 필수 |
| `packages/core/src/command/ids.ts`, `paths.ts` 199~308행 | ID 재료, 사전 폴더 | 필수 |
| `packages/core/src/command/schemas.ts`, `schemas.test.ts` 15~60, 300~451, 537~655행 | 9종의 스키마와 동기화 | 필수 |
| `packages/core/src/validate/rules/read.ts`, `validate/plain.ts` | FR-03의 읽기, S4 | 필수 |
| `packages/core/src/command/source-guard.test.ts` | `command/` 아래 새 코드의 제약 | 필수 |
| `packages/core/src/testing/commands.ts` 43~69행 | 표본, `dataAt` | 권장 |
| `packages/cli/src/main.ts`, `packages/core/src/project/validate.ts` | FR-08 | 권장 |
| `docs/plans/core-relationships.md` 2장, 5장 | 제약, 관문 스크립트 | 권장 |

## 9. 계획에 넘길 권고

1. FR-12에 S1의 셋을 더하도록 리드에게 알린다(구현 전에).
2. 새 코드는 `command/dictionary/`에 두고 `source-guard`가 보게 한다. 문자열 도우미 하나에 표시를 모은다.
3. 사전 ID 색인과 새 사전 파일 질문은 `working.ts`에 두고 본 칸을 `noteWork`에 알린다. 0칸은 알리지 않는다(F03 일의 수 테스트는 받은 모든 종류를 합친다).
4. AC-12의 `word.update` 시간 테스트는 모델을 `loadModel` 없이 메모리에서 만든다(8 s 절약). 테스트 제한 시간을 명시하고(약 60 s), 그 파일은 그 테스트만 갖게 한다. 15번 되풀이는 그 파일을 고친 단계와 마지막 단계에서만 한다.
5. 기준선: `docs/handoff/core-dictionary-base.txt`와 `-spec.txt`는 이미 있다(`515ebf7`, `65989b7`). `-spikes-before.sha256`, `-prior-tests.list`(기준 커밋의 `*.test.ts`와 `src/testing/`), `-baseline.txt`(테스트 파일 수, 테스트 수, `pnpm test` 시간)를 단계 1 전에 만든다. 관문 스크립트는 F04 계획 5장 것에서 파일 이름만 바꾸고, 지킬 경로에 `packages/cli/package.json`을 더한다(AC-15).
6. "그대로인 것" 증명의 `changed` 표는 2.3의 행과 같다: `write-changes.test.ts`(1단계), `schemas.test.ts`·`testing/commands.ts`·`handlers.test.ts`·`undo-roundtrip.test.ts`·`cli core-entry.test.ts`(5·6단계), `cli validate.test.ts`(7단계), `source-guard.test.ts`(경로 더하기만).
7. 무작위 비교(AC-09)의 테스트 판정은 테스트 파일 안에 둔다. 코어의 색인·분해·기준 모듈을 가져오지 않음을 import 목록으로 단언한다.

## 10. 단계 나눔 (제안)

| 단계 | 내용 | 닫는 AC | 독립 참조 구현으로 리뷰 |
| --- | --- | --- | --- |
| 1 | 기준선 + 저장(FR-10): 여섯 목록, 대소문자, 사전 지우기. 손으로 만든 모델로 시험 | AC-11(명령 없는 부분) | 예: 파일별 전후 비교로 쓸 것과 지울 것을 내는 순진한 판정과 무작위 모델 비교 |
| 2 | 읽기와 색인(FR-03), `decomposeTerm`(FR-04), 사전 일의 종류 | AC-06, AC-12(색인·분해 칸, 날것 길이) | **예**: 한도 없는 재귀 나열로 후보 순서, `truncated`, 최소 안 맞음 덮기 |
| 3 | `namingFor`(FR-05), `resolveType`(FR-06), 기준 내부 함수 | AC-07, AC-08 | 표 테스트로 충분 |
| 4 | `checkNaming`(FR-07): 따라가기, 이름 묶음, 용어 검사, 위반 문구, 위치 | AC-09, AC-10(조회 행), AC-12(검사 칸, 두 시간 관문) | **예**: AC-09 무작위 비교(스펙이 요구). 단계 2·4는 독립 리뷰를 하나씩 더 받기를 권한다 |
| 5 | 생성 명령 셋: 스키마·타입·처리, ID 재료, 들어갈 항목, 새 사전 파일과 폴더 판정. 종류 수 26 → 29 | AC-02, AC-01(셋), AC-11(명령 있는 부분) | 부분: AC-04의 바이트 재현이 참조 역할 |
| 6 | 수정·삭제 여섯. 29 → 35. 부록 B 표 완성 | AC-01, AC-03, AC-04, AC-05, AC-10(명령 행), AC-12(`word.update` 시간) | 아니오(받는 규칙은 F03 편집기의 것) |
| 7 | `checkNamingProject`와 CLI `check-naming` | AC-13 | 아니오 |
| 8 | 문서(FR-12, FR-13), 통합, 전체 관문 | AC-14, AC-15 | — |

## 11. 열린 질문

1. 사전 명령의 "전" 직렬화를 기억할지(4.1). 스펙 밖의 최적화이고 `writable.test.ts`의 호출 수 단언과 닿는다.
2. AC-12 시간 테스트의 테스트 시간 예산(S5)은 리드가 정한다.
3. S3의 해석(이름 없는 첫 항목)을 스펙에 한 줄로 적을지.

**design_recommendation**: none
**rationale**: API, 규칙, 문구, 거부 순서가 스펙에서 정해졌다. 남은 것은 모듈 배치와 단계, 테스트 예산이고 계획에서 정한다. 화면이 없다.
