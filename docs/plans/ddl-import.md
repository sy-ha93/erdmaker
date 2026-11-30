# F07 `ddl-import` 구현 계획

**작성일**: 2026-11-30 (계획 리뷰 1회차 반영)
**스펙**: [docs/specs/ddl-import.md](../specs/ddl-import.md) (FR-01~FR-16, AC-01~AC-16, 결정 1~58), [부록](../specs/ddl-import-appendix.md) A~E. 고정한 커밋은 `docs/handoff/ddl-import-spec.txt`(`8374972`)
**분석 보고서**: [docs/analysis/ddl-import.md](../analysis/ddl-import.md) · **결정 기록**: [docs/decisions/ddl-import.md](../decisions/ddl-import.md) (D-00~D-04)
**브랜치**: `feature/ddl-import` · **기준 커밋**: `docs/handoff/ddl-import-base.txt`(`8a14657`)
**기준선**: `docs/handoff/ddl-import-baseline.txt`(테스트 파일 146개, 3282 통과, 2 건너뜀, `pnpm test` 113.84초. 리드가 단계 0의 관문을 돌린 때는 같은 수에 108.06초였다. 7장)
**상태**: 단계 12/12 완료 (AC-16과 최종 Codex 리뷰는 리드)

스펙과 분석이 다르면 스펙을 따른다. 분석의 I1~I12와 S1~S30은 스펙에 이미 들어갔다(D-04, 결정 47~58). 그래서 분석 2장과 9장의 "권고"는 낡았다. 분석에서 지금도 쓰는 것은 1장(돌려 본 결과), 3장(코드의 사실), 4장(재사용과 자리), 5장(확인하지 못한 것), 6장(임시 파서의 자리)이다. 이 계획은 스펙의 규칙을 다시 적지 않는다. 구현자는 FR·AC 번호와 부록의 행으로 스펙을 찾아 읽는다. "F06 계획"은 [ddl-export.md](./ddl-export.md)다.

**구현자 규칙(D-00). 다음을 만나면 한쪽을 골라 구현하지 않고 멈추고 리드에게 알린다**: (1) 스펙의 두 글이, 또는 글과 AC가, 또는 본문과 부록이 서로 맞지 않는다 (2) 결과(`serializeModel`의 경로와 바이트, `counts`, 문제의 `code`·심각도·수·`line`·`column`·`message`, CLI의 stdout·stderr·종료 코드·쓴 파일)가 달라지는 경우를 스펙이 정하지 않았다 (3) 규칙대로 했더니 `validateModel`이 거부하는 모델이 나오거나(`internal`), 오류 없는 왕복(FR-11)이 깨지거나, 내보낸 글을 DB가 거부한다 (4) FR-16의 표에 없는 앞 기능의 테스트나 `ddl-import/` 밖의 제품 코드(`index.ts`, `cli/src/main.ts` 제외)를 고쳐야 통과한다 (5) 구현의 출력이 스펙 2장의 수, 부록 C의 글, 기준 DDL의 바이트와 다르다 (6) F04의 맞추기(AC-13)가 스펙이 말한 것과 다르게 바뀌거나 거부한다. 스펙이 열어 둔 **결과를 바꾸지 않는 세부**(내부 모듈의 나눔, 중간 표현의 모양, 테스트 글의 이름)는 구현자가 한 가지로 정해 7장 "정한 세부"에 적는다. 이 계획이 미리 정한 것은 2장의 표다.

## 1. 요구사항 요약

| 요구사항 | 내용 | 단계 |
| --- | --- | --- |
| FR-01 | `importDdl`, 인자와 `TypeError`, 차례, 모델을 만드는 차례(13걸음), `counts`, 자리, 문제의 순서, 순수함 | 1(인자, 한도, BOM, 자리, 순서), 2~7(걸음마다), 9(독립성, `internal`), 10(공개 이름) |
| FR-02 | 렉서, 문장의 끝, 닫히지 않은 것, 쓸 수 없는 글자, 빈 이름 | 1(렉서, 나누기), 2(읽는 문장 안의 검사) |
| FR-03 | 분류, 이름 접기와 견주기, 지금 스키마, 테이블 찾기, 가져오지 않은 이름, 시퀀스의 주인, 같은 테이블 두 번 | 1(분류), 2 |
| FR-04 | 엔터티, 테이블의 순서, 속성, 논리명, NULL 여부, ID 주기 | 2((가)), 3((다)), 5((나)) |
| FR-05 | 타입 글자, 생성 절, MySQL `SERIAL`, serial 되돌리기, identity의 `ALTER`, 부록 B, 묶음의 논리 타입, `physical.types` | 2(타입 글자의 문법), 3(혼자인 컬럼의 타입), 4(serial 되돌리기의 기본값과 경고), 5(`SERIAL`이 품은 키), 6(이주된 컬럼, 묶음, FK의 철자 견주기) |
| FR-06 | 기본값의 글, 빈 기본값, MySQL의 괄호, 값의 종류, 수 읽기 | 2(글과 문법), 4 |
| FR-07 | 키가 되는 것, 버리는 키, 옵션, PK 둘, MySQL이 FK에 만든 인덱스, ID 세 무리 | 5, 6(FK의 인덱스, 관계의 ID) |
| FR-08 | FK의 출처, 풀기, 관계, 카디널리티, 참조 동작, 이주, 롤네임, NULL 허용이 섞인 FK | 6 |
| FR-09 | `schemas`, 단위, 접두, 영역, 끄기, 배치 | 7 |
| FR-10 | 문제 22종, "첫 토큰" 표, 문구 | 1~7(조건이 생기는 단계에서 행마다), 9(행 전부의 대조) |
| FR-11 | 왕복, 기준 DDL, 결정성, F04와의 맞음 | 7(기준 DDL), 9 |
| FR-12 | 잘못되거나 낯선 입력 | 1~7(행이 닿는 단계), 9(행 전부) |
| FR-13 | CLI `import ddl` | 10 |
| FR-14 | 생성기, 덤프 표본, 비공개 스키마 테스트, 실제 DB 테스트 | 8(생성기), 9(표본, 비공개), 11(DB) |
| FR-15 | 일의 양, 메모리, 시간 관문, 브라우저 | 1(렉서의 선형), 8(시간), 10(번들) |
| FR-16 | 앞 스펙·테스트·문서에서 바뀌는 것 | 10(테스트 다섯), 12(문서) |

DB 스키마, HTTP API, 화면 요구사항은 없다.

### 수용 기준과 단계

AC 하나는 단계 하나에서만 닫는다. "먼저"는 그 단계에 있는 것만으로 되는 사례를 미리 쓰는 단계다. 경로는 `packages/core/src/` 아래이고(`cli`는 `packages/cli/src/`) `describe` 이름은 스펙 6장의 이름으로 시작한다(`-t '<이름>'`이 찾는다). `describe`는 한국어, `test`는 영어다.

| AC | 테스트 파일 · `describe` | 먼저 | 닫는 단계 |
| --- | --- | --- | --- |
| AC-01 | `ddl-import/golden.test.ts` "기준 DDL 가져오기", `ddl-import/arguments.test.ts` "기준 DDL 가져오기: 인자" | 1(인자) | 7 |
| AC-02 | `ddl-import/roundtrip.test.ts` "왕복" | 7(기준 DDL의 바이트) | 9 |
| AC-03 | `ddl-import/statements.test.ts` "렉서와 문장" | 1(읽는 문장이 아닌 것), 2(주석, `search_path`, 자리) | 4(`DEFAULT E'\xEA'`의 식) |
| AC-04 | `ddl-import/tables.test.ts` "테이블과 이름" | 2(PK 컬럼의 NULL을 뺀 전부) | 5 |
| AC-05 | `ddl-import/types.test.ts` "타입" | 3(혼자인 컬럼의 타입과 NULL 여부), 4(serial 되돌리기의 기본값과 경고), 5(`SERIAL`이 품은 키) | 6 |
| AC-06 | `ddl-import/defaults.test.ts` "기본값" | | 4 |
| AC-07 | `ddl-import/keys.test.ts` "키와 ID" | 5(FK가 닿지 않는 전부) | 6 |
| AC-08 | `ddl-import/foreign-keys.test.ts` "FK와 관계" | | 6 |
| AC-09 | `ddl-import/areas.test.ts` "스키마와 주제영역" | 7(대체 스키마를 뺀 전부) | 8 |
| AC-10 | `ddl-import/issues.test.ts` "문제와 낯선 입력" | 1~7(행마다 그 단계의 파일에서) | 9 |
| AC-11 | `cli`의 `import-ddl.test.ts` "import ddl" | | 10 |
| AC-12 | `testing/ddl-import/postgresql.dbtest.ts`, `mysql.dbtest.ts`(`pnpm test:db`) | | 11 |
| AC-13 | `ddl-import/editor.test.ts` "편집기와의 맞음" | | 9 |
| AC-14 | `testing/ddl-import/synthetic.test.ts` "대체 스키마", `ddl-import/import.perf.test.ts`, `ddl-import/import-large.perf.test.ts` | | 8 |
| AC-15 | 5장의 단계 관문과 증명, `cli`의 `core-entry.test.ts`·`bundle.test.ts`, 문서 확인 | 10 | 12 |
| AC-16 | `ddl-import/private.test.ts`(사람이 환경 변수를 주고 한 번) | 9(테스트 파일) | 병합 전, 리드와 사용자 |

## 2. 분석 보고서 반영과 설계

분석에서 가져온 것: 설계 권고 `none`(7장) → 층과 API는 스펙 그대로다. 새 코드의 자리(4장: `command/` 아래에 두지 않는다) → 결정 1. `chooseId`가 맞지 않는다는 지적과 `WINDOWS_NAMES`(4장) → 결정 4, 5. 사용법 줄을 적은 테스트 셋과 행 번호(3장) → 5장의 표. 확인하지 못한 것(5장) → 단계 8~11과 6장의 위험. 임시 파서(6장) → "리뷰 방식"의 견주기.

### 재사용할 코드

| 대상 | 위치(`packages/core/src/` 아래) | 쓰는 곳 |
| --- | --- | --- |
| `slugify`, `fitId`, `MAX_ID_LENGTH` | `command/slug.ts` | 모든 ID의 바탕과 자르기(단계 2, 5, 6, 7) |
| `ddlDialects[방언].mapType`, `.foreignKeyType`, `.nameKey` | `ddl/dialects/*.ts`, `ddl/types.ts` | 자기 글자 규칙(단계 3), 자동 증가 떼기와 FK의 철자(단계 6), MySQL의 이름 견주기(단계 2) |
| `asciiLower` | `ddl/dialects/raw-type.ts` | 낱말 접기 |
| `validateModel` | `validate/index.ts` | FR-01의 (7)(단계 2부터) |
| `serializeModel`, `writeModel` | `model/serialize.ts`, `model/write.ts` | "같은 모델"의 견주기, CLI의 쓰기 |
| `compareCodeUnits` | `compare.ts` | 모든 정렬 |
| `isJsonNumber` | `validate/json-value.ts` | 수 읽기(단계 4) |
| `Model`과 여섯 목록의 타입 | `model/types.ts` | 만드는 모델 |
| `exportDdl` | `ddl/export.ts` | 왕복 테스트(제품 코드에서는 부르지 않는다) |
| `createEditor`, `writeChanges` | `command/` | AC-13의 테스트 |
| `idProblem` | `command/ids.ts` | 예약 이름의 일치 테스트(결정 4. 제품 코드에서는 부르지 않는다) |
| `oneLine`, `describeError`, `placeOf`의 꼴, `exportArgs`의 인자 꼴, `folderProblem`의 꼴 | `packages/cli/src/main.ts` | CLI(단계 10). `folderProblem`은 "폴더가 아님"만 맞는다. 빈 폴더 검사와 파일 검사는 새로 짠다 |
| `openPostgres`, `openMysql`, `Ledger` | `testing/ddl/connect.ts` | `test:db`(단계 11). 고치지 않는다 |
| `bestTime` | `testing/timing.ts` | 시간 테스트(단계 8) |
| `exampleFiles`, `EXAMPLE_DIR` | `testing/example.ts` | 예제와 견주는 테스트 |

있던 `testing/*.ts` 도우미와 `ddl/`, `command/`, `validate/`, `model/`은 가져다 쓰기만 하고 고치지 않는다(관문이 본다).

### 계획에서 정한 것

| # | 항목 | 선택지 | 고른 것 | 이유 |
| --- | --- | --- | --- | --- |
| 1 | 새 코드의 자리 | (가) `command/ddl-import/` (나) `packages/core/src/ddl-import/` | **(나)**. `types.ts`, `import.ts`(진입점과 차례), `lexer.ts`, `statements.ts`(나누기와 분류), `parser.ts`·`column.ts`(부록 A의 3), `tables.ts`(중간 표현과 문장의 적용), `type-table.ts`(부록 B), `ids.ts`, `issues.ts`, `build/{keys,nullability,serial,foreign-keys,names,types,defaults,areas}.ts`. 파일 이름은 권고이고 달라지면 7장에 적는다 | 스펙 FR-14가 `ddl-import/fixtures`와 `ddl-import/private.test.ts`의 자리를 정했다. `command/` 아래는 `source-guard.test.ts`가 본다(분석 4장) |
| 2 | 단계 | (가) 렉서·파서·모델·CLI의 4단계 (나) FR-01의 "모델을 만드는 차례"를 따른 12단계 | **(나)** | (가)는 한 단계가 AC 여섯을 한꺼번에 닫는다. (나)는 독립 리뷰 대상(타입 표, ID의 세 무리, FK 풀기와 묶음)이 따로 선다. 모델을 만드는 걸음이 단계마다 늘어도 앞 단계의 테스트가 본 필드는 바뀌지 않는다 |
| 3 | 공개 이름을 내는 때 | (가) 단계 2부터 `index.ts`에 (나) CLI와 함께 단계 10에 | **(나)** | 코어의 테스트는 상대 경로(`./import.js`)로 가져온다. 단계 1~9에서 `index.ts`와 `cli`가 기준 커밋과 같아 "그대로인 것"이 넓다 |
| 4 | Windows 예약 이름 (리뷰 1회차 2) | (가) `command/ids.ts`의 `WINDOWS_NAMES`를 내보낸다 (나) `ddl-import/ids.ts`에 같은 **24개**를 두고 일치를 테스트한다 | **(나)**. 24개는 `con`, `prn`, `aux`, `nul`, `com0`~`com9`, `lpt0`~`lpt9`다(`command/ids.ts` 108~109행). 테스트는 (1) 24개마다 `command/ids.ts`의 공개 함수 `idProblem`(파일이 있는 이름 공간을 흉내 낸 것)이 Windows 예약 이름의 문구를 내고 24개 밖의 표본(`con1`, `lpt`, `com10`, `lpt10`)에는 내지 않음 (2) 24개마다 가져오기의 ID 주기가 **파일이 되는 세 이름 공간**(엔터티, 관계, 주제영역)에서 그 이름을 건너뛰어 `<이름>_2`를 줌 (3) **속성과 키의 이름 공간은 같은 이름을 그대로 씀**(스펙 FR-12: 테이블 `con`은 엔터티 `con_2`, 컬럼 `con`은 속성 `con`)을 본다 | `packages/core/src/command/`를 한 글자도 고치지 않는다(관문의 `kept`). 두 목록이 갈리면 테스트가 실패한다 |
| 5 | ID 주기 | (가) `chooseId`를 쓴다 (나) 이름 공간의 집합과 예약 이름만 보는 작은 함수 | **(나)** `ddl-import/ids.ts`. 자르기는 `fitId`, 꼬리는 FR-04의 (3) | `chooseId`는 엔터티에서 "뒤에 온 것에만" 스키마 접두를 넣는다(결정 24와 다르다. 분석 4장). 파일 공간의 검사(사전 폴더, 대소문자)는 새 모델에 뜻이 없다 |
| 6 | 일의 양 | (가) `command/work.ts`에 종류를 더해 센다 (나) 세지 않는다 | **(나)** | AC-14의 "일의 양"은 **시간의 비**(500과 1,000 테이블, 3 이하)다. `work.ts`와 F03~F06의 일의 양 테스트가 그대로다 |
| 7 | 시간 관문의 범위 (리드가 확정) | (가) 2,000 테이블과 16 MiB는 한 방언만 (나) 세 관문과 비 모두 방언마다 | **(나)**. 준비 1회 뒤 5회다. 파일은 둘이다: `import.perf.test.ts`(363 테이블, 500·1,000의 비), `import-large.perf.test.ts`(2,000 테이블, 16 MiB) | 렉서의 인용과 이스케이프의 길이 방언마다 다르다. 큰 것을 따로 두어 15번 되풀이를 가볍게 한다(5장) |
| 8 | 덤프 표본을 만드는 법 | (가) 분석이 뜬 글(`docs/handoff/ddl-import-analyze/shop.*.sql`)을 옮긴다 (나) 단계 9에서 컨테이너로 다시 뜬다 | **(나)**. 명령은 FR-14의 것 그대로이고 `fixtures/README.md`에 적는다. 뜬 글을 분석의 것과 `diff`로 견주어 다른 줄(`\restrict`의 글, 날짜, 데이터베이스 이름)만 다른지 7장에 적는다 | 커밋하는 글의 출처가 README의 명령과 같아야 한다. 분석의 글은 올리지 않는 폴더에 있다 |
| 9 | 생성기의 상수 | — | 부록 E의 조건 테스트가 **먼저** 통과한 뒤에 방언마다 SHA-256과 `counts`를 상수로 적는다(구현의 출력에서 오는 유일한 기대값. 절차는 단계 8.3) | FR-14 "생성기의 고정" |
| 10 | CLI의 차례와 출력 | — | 종료 2의 검사(FR-13의 표, 위에서 아래)를 **모두 `importDdl` 앞에** 한다: 비어 있지 않은 `<dir>`에 테이블 없는 글을 주면 종료 2다. stdout의 두 줄도 `oneLine`을 거친다. 쓰기는 `main`이 받는 `open(<dir>)`의 어댑터와 `writeModel`이다. `Output`의 모양은 그대로다 | FR-13 "검사의 차례는 표의 위에서 아래다". `CLAUDE.md`의 "찍는 줄은 모두 한 줄이다". 테스트가 `open`을 바꿔 쓰기 실패를 만든다 |
| 11 | `private.test.ts`의 모양 | — | 테스트 **하나**다. `ERDMAKER_PRIVATE_DDL`이 없으면 `test.skipIf`로 건너뛴다. 그래서 `pnpm test`의 건너뜀이 단계 9부터 **3**이다 | FR-14. 관문의 수가 정해진다 |
| 12 | `pnpm test`에 더하는 시간 (리뷰 1회차 5) | — | 지금의 약 108초(단계 0에서 잰 값)에 **55초까지**다. **단계 8에서 잰 값**: `pnpm test`가 137.24초로 108.06초보다 29.2초 늘었다(단계 1~8 전부. 시간 테스트 두 파일이 혼자 돌 때 약 30초). 남은 몫은 약 26초이고 CLI(단계 10)의 어림 6~8초가 들어간다. **단계 10에서 잰 값**: `import-ddl.test.ts`가 혼자 약 11.4초(사례 60개, 자식 프로세스 하나씩 차례로)이고 다른 파일과 함께 돌아 `pnpm test`는 141.53초였다(108.06초에 +33.5초. 단계 9의 143.47초와 흔들림 안에서 같다). 남은 몫은 약 21.5초다 | 큰 관문은 잰 값으로 약 20.5초다(방언 2 × 6번 × (2,000 테이블 0.65~0.85초 + 16 MiB 0.6~0.85초)와 글 만들기). 관문 셋을 방언마다 두는 값이다(결정 7) |
| 13 | 내부 모듈의 테스트 | (가) 모두 `importDdl`을 거쳐 (나) 렉서와 분류만 내부 함수로도 | **(나)** `lexer.test.ts`만 토큰과 문장의 경계·분류를 내부 함수로 본다(`ids.test.ts`는 ID 주기 함수를 직접 부른다). 나머지는 `importDdl`의 결과(`serializeModel`의 글, `issues`, `counts`)로 본다 | 단계 1에는 읽는 문장의 파서가 없다. 중간 표현의 모양을 테스트가 굳히지 않는다 |
| 14 | 임시 파서(`docs/handoff/ddl-import-analyze/imp/`) | — | 읽어도 되지만 옮겨 붙이지 않는다. 결정 50·51·53·54·55·57과 FR-10의 문구·자리는 거기 없다(스펙 7장). 리뷰어가 견주기에 쓴다 | 테스트의 기대값은 스펙에서 온다. 그 폴더는 올리지 않는 곳이라 없을 수 있다 |

### 제약

F06 계획 2장 "제약"을 잇는다(사용자 데이터를 재귀로 걷지 않는다, 제곱 코드 없음, ES2022와 Node 없는 코어, 문구는 `toBe`·`toEqual`로 전체를 견준다, 시간 단언은 `*.perf.test.ts`에만, 스테이징은 경로 지정·`git add -A`와 `git clean` 금지, 단계마다 커밋 하나·영어 명령형·push와 PR 없음, 범위를 늘리지 않는다). 이 기능에서 더하거나 강조하는 것:

- **테스트를 먼저 쓴다.** 걸음마다 테스트를 쓰고 구현 전에 실패를 본다. 쓰자마자 통과하는 테스트(단계 7의 기준 DDL, 단계 9)는 적힌 변이로 실패를 본다.
- **기대값은 스펙에서 온다.** 테스트의 기대 글자(타입, 문구, YAML, 자리)는 스펙과 부록의 글을 옮겨 적는다. 제품 코드의 출력을 붙여 넣지 않는다. 예외는 결정 9의 상수뿐이다.
- **단계의 테스트는 그 단계까지 있는 걸음만 단언한다.** 뒤 단계가 채우는 필드(`default`, 키, 관계)를 앞 단계의 테스트가 "없다"로도 단언하지 않는다(뒤 단계에서 고쳐야 하는 테스트가 생기지 않는다).
- **`importDdl`은 어떤 글에도 던지지 않는다.** 던지는 것은 FR-01의 표의 `TypeError` 여섯뿐이다. 렉서와 파서는 재귀의 깊이를 입력에 맡기지 않는다(괄호는 깊이를 세는 수로 건너뛴다. 괄호 10만 겹의 글이 스택을 넘기지 않는다).
- **`ddl-import/` 아래의 제품 코드는 `process`, `Date`, `Math.random`, `Intl`, `localeCompare`, `toLocale*`, Node 모듈을 쓰지 않는다**(FR-11). 정렬은 `compareCodeUnits`뿐이다. 맵을 훑는 순서로 결과를 정하지 않는다.
- **문장은 하나씩 읽고 버린다**(FR-02, FR-15). 나누기는 문장 하나를 돌려주는 반복이고, 건너뛰는 문장과 알리는 문장의 토큰 배열을 만들지 않거나 다음 문장 전에 놓는다. 자리의 줄 번호는 줄 시작의 표에서 이분 탐색으로 찾는다.
- **읽지 못한 문장은 중간 표현을 바꾸지 않는다**(FR-03). 문장을 다 읽은 뒤에 적용한다(`ALTER TABLE`의 동작 여럿 포함).
- **비공개 정보를 적지 않는다.** 비공개 스키마의 경로, 파일 이름, 테이블명, 문구를 저장소의 어떤 파일에도(이 계획의 7장, 결정 기록, 커밋 글 포함) 적지 않는다. 적는 것은 수뿐이다(AC-16).
- **고치지 않는 것**: `format/`, `packages/core/src/{generated,validate,command,ddl,model,project,fs}/`, `packages/core/src/testing/`의 있던 파일, `packages/core/package.json`, `packages/cli/package.json`, 루트 `package.json`, `pnpm-lock.yaml`, `vitest.config.ts`, `vitest.db.config.ts`, `docker-compose.test.yml`, `.github/workflows/ci.yml`, `spikes/`(추적되지 않는 폴더다. 읽지도 쓰지도 스테이징하지도 않는다), 스펙 두 파일, 분석, 결정 기록(리드가 덧붙인다). 그 폴더들에 **새 파일도 두지 않는다**(관문이 추적되지 않는 파일까지 본다). 단계 10 전에는 `packages/core/src/index.ts`와 `packages/cli/`도 그대로다.
- **`pnpm test`에 더하는 시간은 결정 12의 예산까지다.** 단계마다 잰 값을 7장에 적는다. 넘으면 겹치는 사례와 준비를 줄이고(한도와 조건은 낮추지 않는다) 그래도 넘으면 멈추고 알린다.
- **변이**: 단계의 테스트가 통과한 뒤 "깨뜨려 확인할 것"을 하나씩 넣어 그 동작을 가리키는 단언이 실패하는지 보고 되돌린다. 결과를 7장에 적는다.

### 리뷰 방식

F06 계획 2장 "리뷰 방식"과 같다(단계 N의 리뷰는 단계 N+1의 구현과 함께, 리드가 `git worktree`로 뗀 폴더에서, 리뷰어는 스펙만 읽고 기대값과 판정기를 먼저 쓰고 자기가 고른 변이를 넣는다, 시간 테스트를 겹치지 않는다, 지적은 "단계 N 리뷰 대응" 커밋으로, 끝에 최종 Codex 리뷰). 이 기능에서 다른 것:

- **독립 리뷰 대상과 판정기**: 단계 1(렉서: 부록 A의 1의 표를 옮긴 토큰 경계의 표), 단계 3(부록 B의 두 표를 옮긴 타입 판정기), 단계 5(FR-07의 세 무리를 따로 짠 ID 판정기), 단계 6(FR-08의 풀기 표와 묶음의 논리 타입), 단계 7(기준 DDL에서 부록 C의 수를 따로 세는 스크립트), 단계 9(FR-10의 22행과 FR-12의 행). 판정기는 `packages/core/src/ddl-import/`의 값을 가져오지 않는다.
- **임시 파서와의 견주기**(결정 14. 있을 때만): 리뷰어가 단계 7과 9에서 `docs/handoff/ddl-import-analyze/`의 글들(`pg_rare*.sql`, `my_rare*.sql`, `p1*.sql`, `ty*.sql`, `kw.sql`)을 구현과 임시 파서에 넣어 `serializeModel`을 견준다. 다른 것은 스펙으로 판정한다(임시 파서가 옮기지 않은 결정은 스펙 7장의 목록이다). 결과는 수와 규칙 번호로만 7장에 적는다.
- **단계 11**은 리뷰어가 `pnpm test:db`를 따로 돌린다.

## 3. 영향 분석 (Dry-Run)

### 전체 위험도: 중간

새 코드가 대부분이다(구현 2,000~2,500줄 어림. 분석 4장). 있던 제품 코드에서 고치는 것은 둘이다: `packages/core/src/index.ts`(이름을 더한다)와 `packages/cli/src/main.ts`(명령 하나와 사용법 줄). 의존성, 잠금 파일, CI, Vitest 설정, 형식, 검증 규칙은 바뀌지 않는다. DB 스키마와 인증 변경은 없다. 저장소에서 지우는 파일은 없다. 중간인 까닭: CLI의 공개 문구가 바뀌고, 규칙의 상당수가 구현으로는 한 번도 돌지 않았다(스펙 7장).

**파괴적 작업**: 명령이 없거나 모를 때의 stderr 한 줄이 바뀐다(`validate`, `check-naming`, `export ddl`의 그 한 줄. FR-13, FR-16. 스펙이 정했다). 그 밖에는 없다. CLI `import ddl`은 비어 있지 않은 폴더에 쓰지 않는다(결정 34).

| 새 파일(`packages/core/src/` 아래, `cli`는 `packages/cli/src/`) | 위험 | 단계 |
| --- | --- | --- |
| `ddl-import/{types,import,lexer,statements,issues}.ts`, `ddl-import/{arguments,lexer,statements}.test.ts` | 낮음 | 1 |
| `ddl-import/{parser,column,tables,ids}.ts`, `ddl-import/build/names.ts`, `ddl-import/{tables,grammar,ids}.test.ts` | 낮음 | 2 |
| `ddl-import/type-table.ts`, `ddl-import/build/{types,serial,nullability}.ts`, `ddl-import/types.test.ts` | 낮음 | 3 |
| `ddl-import/build/defaults.ts`, `ddl-import/defaults.test.ts` | 낮음 | 4 |
| `ddl-import/build/keys.ts`, `ddl-import/keys.test.ts` | 낮음 | 5 |
| `ddl-import/build/foreign-keys.ts`, `ddl-import/foreign-keys.test.ts` | 낮음 | 6 |
| `ddl-import/build/areas.ts`, `ddl-import/{areas,golden}.test.ts` | 낮음 | 7 |
| `testing/ddl-import/synthetic.ts`, `testing/ddl-import/synthetic.test.ts`, `ddl-import/import.perf.test.ts`, `ddl-import/import-large.perf.test.ts` | 낮음 | 8 |
| `ddl-import/fixtures/{shop.pg_dump.sql,shop.mysqldump.sql,README.md}`, `ddl-import/{issues,roundtrip,editor,private}.test.ts`, `testing/ddl-import/samples.ts`(손으로 쓴 글들) | 낮음 | 9 |
| `cli`의 `import-ddl.test.ts` | 낮음 | 10 |
| `testing/ddl-import/{postgresql,mysql}.dbtest.ts`, `testing/ddl-import/catalog.ts`(카탈로그의 수를 묻는 도우미) | 중간 | 11 |

| 고치는 파일 | 위험 | 내용 | 단계 |
| --- | --- | --- | --- |
| `packages/core/src/index.ts` | 낮음 | 값 `importDdl`·`slugify`와 타입 다섯(FR-01. `slugify`는 D-06 "CLI의 `modelId` 슬러그"로 더했다) | 10 |
| `packages/cli/src/main.ts` | 중간 | 명령 `import`, 인자 해석, 사용법 줄(`USAGE`, `IMPORT_USAGE`), 파일 읽기와 UTF-8 검사, 출력 폴더 검사, 문제 줄, 쓰기, 두 줄의 요약. `Output`과 `main`의 서명은 그대로 | 10 |
| `packages/cli/src/{validate,check-naming,export-ddl,core-entry,bundle}.test.ts` | 중간 | FR-16의 표뿐(5장) | 10 |
| `CLAUDE.md`, `docs/planning.md`, `docs/stage1-backlog.md`, `docs/format-v0.md`, `docs/specs/{core-model-io,core-dictionary,ddl-export}.md` | 낮음 | FR-16 | 12 |
| `docs/plans/ddl-import.md` | 낮음 | 체크박스와 7장. 각 단계의 커밋에 넣는다 | 전부 |

지우는 파일은 없다.

**되돌리기**: 브랜치를 지우지 않는다(스펙, 분석, 계획, 결정 기록이 여기 있다). 커밋 전에는 `git restore --staged --worktree -- <경로>`와 새 파일을 경로로 하나씩 지운다. 커밋 뒤에는 구현 커밋을 뒤에서부터 `git revert`한다. 단계 10을 되돌리면 CLI가 세 명령과 옛 사용법 줄로 돌아가고 공개 이름이 사라진다. 단계 1~9와 11은 새 파일만 더하므로 되돌려도 F02~F06의 동작과 테스트는 그대로다. 의존성과 CI는 건드리지 않았으므로 `pnpm install --frozen-lockfile`은 언제나 전과 같다. 로컬 컨테이너는 `docker compose -f docker-compose.test.yml down -v`로 지운다. DB 마이그레이션은 없다.

## 4. 구현 순서

모든 단계는 5장의 "단계 관문"과 "그대로인 것" 증명을 통과하고 **커밋 하나**로 끝난다. 단계의 "관문" 줄은 5장의 공통 관문에 더하는 그 단계의 조건이다. 일정(스펙의 분량 5일): 첫날 단계 1~2, 둘째 날 3~5, 셋째 날 6~7, 넷째 날 8~9, 닷새째 10~12. 넘길 것 같으면 범위나 조건을 줄이지 말고 알린다.

FR-01의 "모델을 만드는 차례"의 걸음과 단계: 1·8(엔터티와 속성)·12(이름)는 단계 2, 3의 `SERIAL` 바꾸기·4의 (가)(다)·5(타입 글자)·10(혼자인 컬럼)은 단계 3, 5의 기본값 버리기와 11은 단계 4, 2·3의 품은 키·4의 (나)·8(키)은 단계 5, 6·7·8(관계)·9·10(묶음)·12(이주)는 단계 6, 13은 단계 7이다. 단계마다 `import.ts`의 차례에 걸음을 **스펙의 순서 그 자리에** 끼운다(끝에 붙이지 않는다).

### 단계 0: 기준선 확인

**목표**: 고치기 전의 나무가 기준선과 같고 5장의 스크립트가 적힌 그대로 돈다. 커밋은 없다.

- [x] 0.1 (리드가 돌렸다. 7장) 브랜치가 `feature/ddl-import`다. 5장의 단계 관문을 `stage=0`으로, 증명을 `changed=()`로 돌려 둘 다 종료 0이고 `pnpm test`의 끝 줄이 기준선과 **정확히** 같다: 146파일, 3282 통과, 2 건너뜀. **리뷰 1회차로 관문의 스크립트가 바뀌었으므로(추적되지 않는 파일, `git grep --untracked`, 경로 정규식의 자기 시험) 구현자가 단계 1 전에 고친 스크립트로 한 번 더 돌린다.** 다르거나 0이 아니면 멈추고 알린다. `docs/handoff/`의 파일은 고치지 않는다.
- [x] 0.2 증명이 헛돌지 않음을 본다: 목록에 든 테스트 파일 하나에 한 줄을 더하면 종료가 0이 아니고, 기준 커밋에 없는 경로를 `changed`에 적으면 0이 아니다. 관문도 본다: `packages/core/src/ddl/`에 빈 새 파일 하나를 두면(추적되지 않는 파일) 관문이 0이 아니다. 되돌린다.
- [x] 0.3 5장 "문서 확인"의 `infile`·`count` 도우미가 지금의 문서에서 기대대로 실패하는지(새 사용법 줄이 아직 없다) 본다. `packages/core/package.json`의 `dependencies`가 `ajv`, `yaml`인지 본다.
- [x] 0.4 결과(스크립트를 고쳤는지 포함)를 7장 "기준선과 단계별 수"에 적는다.

### 단계 1: 뼈대, 렉서, 문장 나누기와 분류

**목표**: `importDdl`(코어 안의 함수. 아직 공개하지 않는다)이 인자를 검사하고, 글을 문장으로 나눠 분류하고, 읽지 않는 문장의 문제와 `counts.statements`를 낸다. 읽는 문장의 파서는 단계 2다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-01(인자, (1)~(5), 자리, 문제의 순서), FR-02(렉서, 문장의 끝, 닫히지 않은 것), FR-03(분류), FR-10(`input-too-large`, `no-tables`, `unparsed-statement`의 닫히지 않은 것과 모르는 문장, `unsupported-statement`), 부록 A의 1·2 · **AC**: 없다(AC-01, AC-03, AC-10을 먼저) · **독립 리뷰 대상**

- [x] 1.1 **테스트**: `ddl-import/arguments.test.ts`. FR-01의 `TypeError` 표의 행마다 문구 전체(`Cannot import: …`), 둘을 함께 어기면 위의 행(`importDdl(1, 'x')`, `importDdl('', 'x', null)`), `'MySQL'`·`'toString'`·`undefined` 방언, 얼린 `options`와 호출 뒤의 `toEqual`, 모르는 키 무시, `undefined`인 키는 없는 것, 세 옵션을 한 번씩 그 순서로 읽음(getter로 센다). `input-too-large`: 길이 67,108,864는 통과하고 67,108,865는 그 오류 하나·`counts` 모두 0·`model` 없음(글은 `' '.repeat(n)`으로 만든다. 문구의 `<n>` 전체).
- [x] 1.2 **테스트**: `ddl-import/lexer.test.ts`(결정 13. 내부 함수). 부록 A의 1의 표의 행마다 두 방언: 낱말·수·기호의 경계(`0x1F`, `2fa_code`, `::`), 줄 주석 셋과 MySQL의 `--x`, 겹친 묶음 주석(PostgreSQL)과 겹치지 않는 것(MySQL), 조건부 주석(`/*!50503 … */`, `/*M!100100 … */`, 문장 끝 뒤에서 닫히는 것), 글 리터럴의 값(MySQL의 이스케이프 행마다, `''`·`""`, PostgreSQL의 `\`는 글자), `E'…'`의 표의 행마다와 풀지 못한 것 여섯(`\0`, `\x80`, `\377`, `\u00`, `\x` 뒤 숫자 없음, 서로게이트), `\8`은 `8`, 달러 인용 둘, 인용된 식별자와 빈 것, 접두 리터럴(`U&'…'`, `_utf8mb4'x'`, `b'0'`)이 리터럴 하나가 아님, `DELIMITER`와 되돌리기, psql 메타 줄, `COPY … FROM stdin`의 데이터(`\.` 줄 포함·없으면 끝까지), 토큰의 시작과 끝, 줄·칸(BOM, CRLF, 혼자인 CR, 서로게이트 쌍 뒤의 칸). 분류 표(부록 A의 2)의 행마다 분류와 표시, "이름을 기억한다"의 한정이름.
- [x] 1.3 **테스트(먼저)**: `ddl-import/statements.test.ts` "렉서와 문장". `importDdl`로: 빈 글과 공백·주석뿐인 글(`no-tables`, `statements` 모두 0), `hello world; 1 2 3;`(문제의 순서: 자리 없는 `no-tables`가 먼저), 닫히지 않은 넷의 문구와 자리(시작한 줄과 칸), 조용히 건너뛰는 행마다 `ignored`, 알리는 행마다 `unsupported`와 문구 전체(결정 57의 셋 포함), 달러 인용과 `DELIMITER` 안의 `;`가 문장을 나누지 않음, 마지막 `;` 없음, `;;`는 문장이 아님, 문제의 순서(`line`, `column`, `code`, `message`).
- [x] 1.4 **구현**: `types.ts`, `lexer.ts`, `statements.ts`, `issues.ts`(정렬, 50 코드 포인트의 인용), `import.ts`(FR-01의 (1)~(5)). 읽는 문장은 단계 2가 채울 자리(`parser.ts`를 부르는 한 곳)로 보낸다. 이 커밋에서 그 자리의 임시 동작을 단언하는 테스트는 없다(7장에 임시 동작을 적는다).
- [x] 1.5 **깨뜨려 확인할 것**: (1) 한도를 `>=`로 (2) `TypeError`의 차례를 바꿈(옵션을 방언보다 먼저) (3) BOM을 떼지 않고 자리를 셈, 혼자인 CR에서 줄을 나눔, 칸을 코드 포인트로 셈 (4) MySQL에서 `--x`를 주석으로, PostgreSQL에서 `#`을 주석으로 (5) PostgreSQL의 겹친 주석을 첫 `*/`에서 닫음 (6) 조건부 주석 안을 통째로 버림 (7) PostgreSQL의 `'a\'`에서 `\`를 이스케이프로, MySQL의 `\%`를 `%`로 (8) `E'\x80'`을 글자로 풂, `\u00`을 "그 밖의 글자"로 풂 (9) `DELIMITER` 뒤에 `;`로도 나눔 (10) `COPY`의 데이터 줄을 문장으로 읽음 (11) 문제의 정렬에서 자리 없는 것을 뒤로 (12) 건너뛰는 문장의 토큰을 배열에 모음(답이 같음을 보고, 단계 8의 16 MiB가 잡는지는 그때 본다) (13) 인용을 코드 단위 50에서 자름.
- [x] 1.6 **검증**: 단계 관문(`stage=1`), 증명(`changed=()`). 커밋(`Add the DDL import skeleton, the lexers and the statement splitter`).

**관문**: `pnpm exec vitest run --project unit packages/core/src/ddl-import` 통과. 새 테스트는 `arguments.test.ts` 12개 이상, `lexer.test.ts` 45개 이상, `statements.test.ts` 20개 이상. `pnpm test` 전체가 149파일 이상, 3359 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 부록 A의 1의 "규칙" 칸(`/*M!`, `\Z`, 이스케이프의 8진·16진)은 분석의 임시 렉서가 돌린 것이고 서버로 본 것이 아니다.

### 단계 2: 읽는 문장의 파서, 테이블과 컬럼, 논리명, ID

**목표**: 읽는 문장 여덟 가지가 부록 A의 3의 문법대로 읽히고, 남은 테이블마다 엔터티와 속성(이름, 논리명, 적힌 `NOT NULL`)이 든 모델이 나와 `validateModel`을 통과한다. 타입·기본값·키·FK는 중간 표현에 실리지만 모델에는 아직 가지 않는다. · **위험**: 높음(문법 전부가 여기다) · **상태**: 완료 · **요구사항**: FR-01((6)~(8), 걸음 1·8·12), FR-02(쓸 수 없는 글자, 빈 이름, 까닭이 여럿), FR-03, FR-04((나)와 (다)를 뺀 전부), FR-05(타입 글자의 조각, 생성 절, 값을 받는 속성 낱말, `SERIAL DEFAULT VALUE`, identity의 `ALTER`의 문법), FR-06(기본값의 글, 빈 기본값, `CASE`, 끊긴 식, 이어 쓴 리터럴의 문법), FR-10(`duplicate-table`, `duplicate-column`, `unknown-table`, 문장의 대상의 `unknown-column`, `unsupported-alter`, `constraint-ignored`, 테이블·컬럼의 `option-ignored`), 부록 A의 3 · **AC**: 없다(AC-03, AC-04, AC-10을 먼저)

- [x] 2.1 **테스트**: `ddl-import/ids.test.ts`(결정 4, 5. ID 주기 함수를 직접 부른다). **예약 이름 24개**(`con`, `prn`, `aux`, `nul`, `com0`~`com9`, `lpt0`~`lpt9`)마다: `idProblem`과의 일치(24개는 걸리고 `con1`·`lpt`·`com10`·`lpt10`은 걸리지 않음), 파일이 되는 세 이름 공간(엔터티, 관계, 주제영역)에서 `<이름>_2`가 됨, 속성과 키의 이름 공간에서는 그 이름 그대로임. 그리고 바탕·`_2`·63자 자르기(63자 슬러그 둘이 `<63자>`, `<앞 61자>_2`), 자른 끝의 `_` 떼기, 만든 ID가 ID 패턴에 맞음.
- [x] 2.2 **테스트**: `ddl-import/grammar.test.ts`("렉서와 문장: 읽는 문장의 문법"). 부록 A의 3의 줄마다: `create-table`의 요소 가르기(결정 49의 `EXCLUDE`, PostgreSQL의 `LIKE` 요소), 컬럼절의 목록, 조각 규칙(`x int NOT NULL foo`의 자리), 속성 낱말의 목록(방언마다 받는 것과 안 받는 것), 생성 절의 세 꼴과 틀린 꼴 넷의 자리(AC-05의 것), 값속성 셋, `SERIAL DEFAULT VALUE`, 컬럼절의 제약 옵션 표의 행, 기본값의 멈춤 낱말(PostgreSQL의 `'x'::character varying`)·`CASE`·끊긴 식 셋·빈 기본값 셋의 자리, 테이블 제약의 다섯 꼴과 MySQL의 `KEY`·`FULLTEXT`, 참조의 옵션, `create-index`의 꼴들, `comment-on`(조각 둘에서 넷), `drop-table`, `alter-sequence`(`IF EXISTS`, `NONE`, 네 조각), `use`, `search-path`(항목의 세 꼴, 빼는 이름 셋, `LOCAL`은 건너뜀), `ALTER TABLE`의 동작 표의 행마다(조용한 것뿐이면 `ignored`, 하나라도 문법에 맞지 않으면 어느 동작도 적용되지 않음), `MODIFY`·`ADD` 끝의 `FIRST`·`AFTER`. 값을 쓰는 네 자리의 표(풀지 못한 리터럴, 이어 쓴 것, 리터럴이 아닌 것)와 `search_path`가 바뀌지 않음. 쓸 수 없는 글자의 세 토큰과 보지 않는 자리(`CHECK`, `INSERT`), 까닭이 여럿이면 가장 앞의 것. 결과는 `importDdl`의 엔터티·속성 이름과 문제로 본다(타입 글자는 단계 3에서 본다).
- [x] 2.3 **테스트(먼저)**: `ddl-import/tables.test.ts` "테이블과 이름". AC-04에서 "PK 컬럼이 `NOT NULL` 없이도"만 뺀 전부(`con`이 `con_2`이고 **그 테이블의 컬럼 `con`의 속성 ID는 `con`**임 포함. FR-12). 그리고 FR-03: 이름의 접기와 견주기(두 방언), 지금 스키마(`USE`, `search_path`의 첫 스키마, 빈 목록), 테이블 찾기(한정된 것, 목록의 순서, 스키마 없는 것), 가져오지 않은 이름(결정 51의 네 꼴과 "테이블이 먼저", `DROP TABLE`이 지우지 않음, MySQL의 뷰는 기억하지 않음), 같은 테이블 두 번과 `DROP` 뒤의 다시 만들기, `DROP TABLE`이 그 테이블이 자식인 것만 지움(관계의 확인은 단계 6에서 더한다), `counts.statements`의 칸(FR-03의 "칸은 분류가 정한다" 문단의 문장마다). `statements.test.ts`에 읽는 문장의 행과 AC-03의 주석·`search_path`·자리 사례를 더한다.
- [x] 2.4 **구현**: `parser.ts`, `column.ts`, `tables.ts`, `ids.ts`, `build/names.ts`, `import.ts`(걸음 1·8·12, `validateModel`과 `internal`, `counts`의 `entities`·`attributes`). 모델은 `model.yaml`과 엔터티뿐이다(영역은 단계 7).
- [x] 2.5 **깨뜨려 확인할 것**: (1) `ALTER TABLE`의 동작을 읽는 대로 적용 (2) 문법 오류인 둘째 `CREATE TABLE`에 `duplicate-table`도 냄, `unknown-table`이 난 문장의 `constraint-ignored`도 냄 (3) `unknown-table` 문장을 `unparsed`에 셈 (4) `exclude integer`를 제약으로 (5) 이름 바로 뒤의 `generated`를 생성 절로, `public.storage`의 `storage`를 값속성으로 (6) `GENERATED BY DEFAULT`의 `DEFAULT`를 기본값 절로 (7) 조각 규칙을 뺌(`foo`가 타입 글자에 섞인다) (8) `CASE` 안의 `NOT`에서 멈춤, 끊긴 식을 받음 (9) PostgreSQL의 멈춤 낱말에 `CHARACTER`를 더함 (10) MySQL에서 이름을 글자 그대로 견줌, PostgreSQL에서 인용한 이름을 접음 (11) 한정되지 않은 테이블을 스키마 없는 것에서 먼저 찾음 (12) 가져오지 않은 이름을 같은 이름의 테이블보다 먼저 봄 (13) 주석이 물리명과 같을 때 `comment`로, 앞뒤 공백을 뗌 (14) 스키마 접두를 뒤에 온 테이블에만(결정 24) (15) `CHECK` 안의 `'\0'`으로 문장을 버림, `INSERT`의 `\0`에 경고 (16) 이어 쓴 리터럴을 이어 붙여 받음 (17) 예약 이름에서 `com0`이나 `lpt0`을 뺌(24개가 22개가 된다), 속성의 이름 공간에도 예약 이름을 적용(컬럼 `con`이 `con_2`가 된다).
- [x] 2.6 **검증**: 단계 관문(`stage=2`), 증명. 커밋(`Parse the statements the DDL import reads and build entities`).

**관문**: `grammar.test.ts` 60개 이상, `tables.test.ts` 30개 이상, `ids.test.ts` 6개 이상, `statements.test.ts`가 30개 이상으로 늘어난다(+10). `-t '테이블과 이름'`이 1개 이상 돈다. `pnpm test` 전체가 152파일 이상, 3465 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 가장 큰 단계다. 반나절을 넘길 것 같으면 알린다. 리드가 정하면 2.2(문법)와 2.3(테이블)을 커밋 둘로 뗀다(AC는 그대로다). 결정 50·51·55·57은 어디서도 돌지 않은 규칙이다(스펙 7장).

### 단계 3: 타입과 NULL 여부 (혼자인 컬럼)

**목표**: FK에 들지 않은 컬럼의 `type`과 `physical.types`가 부록 B와 자기 글자 규칙대로 실리고, 선언에서 생기는 NOT NULL, MySQL `SERIAL`의 바꾸기, serial 되돌리기의 **타입 글자**가 된다. 기본값(`default`와 `sequence-not-imported`)은 단계 4, FK를 사이에 둔 철자 견주기는 단계 6이다(리뷰 1회차 1). · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-04(NULL 여부의 (다)), FR-05(혼자인 컬럼의 타입 글자·자기 타입·자기 글자 규칙, `SERIAL`의 바꾸기, serial 되돌리기의 조건과 타입, identity의 `ALTER`), 부록 B · **AC**: 없다(AC-05를 먼저) · **독립 리뷰 대상**

- [x] 3.1 **테스트**: `ddl-import/types.test.ts` "타입". 이 단계의 테스트는 `type`, `physical.types`, `nullable`과 이 단계에서 나는 문제(`unsupported-alter`)만 단언한다. `default`와 `sequence-not-imported`는 단언하지 않는다(없다고도 하지 않는다. 2장 "제약"). 부록 B의 두 표를 테스트에 옮겨 적고 행의 이름마다 컬럼 하나(`type`, `physical.types`의 유무와 글자), 매개변수 칸의 여섯 꼴(받지 않는 매개변수, 1 미만, 안전한 정수가 아님), `tinyint(1)`, 표에 없는 이름들, 배열, 부가 절이 붙은 것, `mapType`이 `unsupported`인 매개변수(`varchar(70000)`). 타입 글자의 잇기 셋. AC-05의 시간대(내보낸 글에 그 글자가 그대로 있음 포함), **따옴표 안과 이스케이프가 든 따옴표의 날것**(`enum('a  b')`의 `physical.types`가 공백 둘 그대로, MySQL의 `enum('a\'B', 'c')`의 날것이 적힌 그대로. 부모와 자식의 철자를 견주는 문장들은 단계 6), 모르는 타입 넷, **serial 되돌리기의 타입**(좋은 셋이 `smallserial`·`serial`·`bigserial`, 조건을 하나씩 어긴 넷은 타입이 그대로, `id serial`은 그대로. 기본값과 경고는 단계 4), **선언의 NOT NULL** 문단 전부, **MySQL의 `SERIAL`**에서 타입과 `nullable`(키는 단계 5), identity의 `ALTER`(괄호 안 버림, 꼴이 틀리면 `unsupported-alter`의 표시 `ALTER COLUMN`), **생성 절**과 **값을 받는 속성 낱말**의 타입 글자(마지막 사례의 기본값 `3`은 단계 4), **`bpchar`**. `ALTER … SET NOT NULL`·`DROP NOT NULL`의 마지막 것이 이김과 (다)를 이기지 못함.
- [x] 3.2 **구현**: `type-table.ts`(철자의 정리는 렉서의 토큰으로), `build/types.ts`(자기 타입과 자기 글자 규칙. `mapType`은 컬럼마다 한 번), `build/nullability.ts`((가)와 (다)), `build/serial.ts`(걸음 3의 바꾸기와 걸음 5의 조건·타입 글자. 시퀀스의 주인은 단계 2의 중간 표현에서. 되돌린 컬럼의 기본값을 버렸다는 표시를 중간 표현에 남겨 단계 4가 쓴다).
- [x] 3.3 **깨뜨려 확인할 것**: (1) 철자의 정리를 글 전체에 정규식으로(따옴표 안이 바뀌어 `timestamp`·`enum`의 판정이 달라지는 사례로 본다. FK를 사이에 둔 확인은 단계 6) (2) `)` 뒤의 공백을 없앰 (3) 가장 긴 이름이 아니라 첫 이름(`character varying`이 `character`로) (4) `timestamp(3) with time zone`의 날것을 버림, `without`의 날것을 지킴 (5) 길이 없는 `bpchar`를 1로, `char`를 길이 없음으로 (6) `int(11)`의 너비를 `precision`으로 (7) 자기 글자 규칙을 언제나 날것으로, 언제나 버림 (8) serial 되돌리기: NULL 허용인 컬럼도, `OWNED BY` 없이도, 한쪽에만 스키마가 있어도 타입을 바꿈 (9) 낱말 `identity` 하나로 NOT NULL (10) (다)를 serial 되돌리기 뒤의 글자로 봄 (11) `ALTER … ADD GENERATED`의 괄호 안을 남김 (12) MySQL `SERIAL`의 뒤 토큰을 버림.
- [x] 3.4 **검증**: 단계 관문(`stage=3`), 증명. 커밋(`Map column types back to logical types`).

**관문**: `types.test.ts` 72개 이상. `-t '타입'`이 1개 이상 돈다. `pnpm test` 전체가 153파일 이상, 3537 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 부록 B의 "규칙" 칸은 단계 11에서도 다 닿지 않는다(분석 1.3이 손으로 봤다).

### 단계 4: 기본값

**목표**: `default`가 FR-06의 표대로 리터럴이나 식이 되고, serial 되돌리기의 기본값 쪽(버리기, 식으로 남기기, `sequence-not-imported`)이 된다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-06, FR-05(serial 되돌리기의 기본값), FR-01(걸음 5의 기본값, 11), FR-10(`sequence-not-imported`) · **AC**: AC-06, AC-03을 닫는다(AC-05를 먼저)

- [x] 4.1 **테스트**: `ddl-import/defaults.test.ts` "기본값". AC-06의 굵은 묶음마다 묶음 하나: 값의 종류 표의 다섯 행(두 방언), "확인한 예" 전부, MySQL의 괄호 벗기기(한 번만), `DEFAULT NULL`과 `NULL::<타입>`, **MySQL의 TEXT 계열**(목록의 18개 낱말마다 식, 날것이 남지 않는 셋은 리터럴, 내보낸 글의 괄호), **`CASE`**, **끊긴 식**, 안전한 정수가 아닌 둘, **수 읽기**의 열세 가지(`Object.is(값, 0)`), 캐스트가 붙은 글(받는 토큰의 꼴과 5로 가는 것), `SET DEFAULT`(동작의 끝까지)와 `DROP DEFAULT`, 그 컬럼들을 담은 테이블을 내보내면 `default-type`이 없음. `statements.test.ts`에 `DEFAULT E'\xEA'`의 식을 더한다(AC-03이 닫힌다).
- [x] 4.2 **테스트**(단계 3에서 옮긴 것): `types.test.ts`에 **serial 되돌리기의 기본값과 경고**를 더한다. 좋은 셋은 `default`가 없고 경고가 없다. 조건을 하나씩 어긴 넷(NULL 허용, `OWNED BY` 없음, 다른 컬럼의 주인, 두 컬럼이 같은 시퀀스)은 기본값이 식(`nextval(…)`의 이은 글 그대로)이고 `sequence-not-imported`가 하나씩(공유는 둘)이며 문구 전체와 자리(컬럼명)가 FR-10과 같다. `id serial`은 기본값도 경고도 없다. 손으로 쓴 `n integer DEFAULT nextval('sq')`(FR-12). 값을 받는 속성 낱말의 마지막 사례의 기본값 `3`.
- [x] 4.3 **구현**: `build/defaults.ts`(걸음 11. 단계 3의 `type`과 `physical.types`, 되돌린 컬럼의 표시를 쓴다. `sequence-not-imported`는 식으로 남은 `nextval(` 기본값마다).
- [x] 4.4 **깨뜨려 확인할 것**: (1) `-0`을 `-0`으로 (2) `'00000001.50'`을 글로, `'0'`을 `tinyint(1)`에서 `0`으로 (3) 지수 꼴을 수로, 자릿수를 잃는 수를 수로 (4) 9007199254740992를 수로 (5) `integer`에 `1.5`를 수로 (6) PostgreSQL의 `'1'`을 `boolean`의 `true`로 (7) MySQL의 괄호를 두 겹 벗김, PostgreSQL에서 벗김 (8) MySQL `text`의 `('x')`를 리터럴로, 날것 없는 `json`을 식으로 (9) 캐스트를 식에 남기지 않음(5행), 4행에서 캐스트를 값에 넣음 (10) 풀지 못한 `E'…'`를 빈 글로 (11) `TRUE`를 `boolean`이 아닌 타입에서 불리언으로 (12) serial로 되돌린 컬럼에 `nextval` 기본값을 남김, 되돌리지 않은 컬럼의 기본값을 버림 (13) `sequence-not-imported`를 되돌린 컬럼에도 냄, 공유 시퀀스에 하나만 냄, `NEXTVAL(`(대문자)에 안 냄.
- [x] 4.5 **검증**: 단계 관문(`stage=4`), 증명. 커밋(`Read column defaults as literals or expressions`).

**관문**: `defaults.test.ts` 55개 이상, `statements.test.ts` +1, `types.test.ts` +6(72 → 78). `-t '기본값'`과 `-t '렉서와 문장'`이 각각 1개 이상 돈다. `pnpm test` 전체가 154파일 이상, 3599 통과 이상, 건너뜀 2. `pnpm lint` 통과.

### 단계 5: 키와 ID

**목표**: 키가 FR-07대로 가져와지거나 문제 하나로 버려지고, ID와 `physical.name`이 세 무리로 정해진다. PK 컬럼이 `nullable: false`다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-07(FK의 인덱스와 관계의 ID를 뺀 전부), FR-04((나)), FR-05(`SERIAL`이 품은 키), FR-01(걸음 2, 3, 4, 7의 옵션 경고, 8의 키), FR-10(`index-skipped`, `duplicate-primary-key`, 키의 `unknown-column`·`option-ignored`, "첫 토큰" 표) · **AC**: AC-04를 닫는다(AC-05, AC-07을 먼저) · **독립 리뷰 대상**

- [x] 5.1 **테스트**: `ddl-import/keys.test.ts` "키와 ID". AC-07에서 **MySQL이 만든 인덱스**와 FK의 63자 둘만 뺀 전부: 종류와 순서, MySQL의 PK 이름, 버리는 이유 여섯의 문구, 옵션 표의 (행, 자리)마다, 컬럼절 넷, 한정이름의 콜레이션과 연산자 클래스, 둘째 PK, 세 무리(FR-07의 예 가운데 키의 것, `T_pk`·이름 없는 UNIQUE·`PK`), 겹친 뒷글(둘째 무리는 못 쓰고 셋째 무리는 쓴다), 63자, 결정 48의 셋, "버리는 키는 문제 하나"의 다섯 쌍과 "버려진 PK는 세지 않는다", 뒤의 `ADD COLUMN`으로 생긴 컬럼, 자리("첫 토큰" 표의 키 행마다), 이름 없는 키의 세 문구, **이름이 `con`인 인덱스의 키 ID가 `con`**(키는 파일이 아니다. 결정 4). `tables.test.ts`에 PK 컬럼의 `nullable: false`와 `DROP NOT NULL`이 (나)를 이기지 못함을 더한다. `types.test.ts`에 AC-05의 **MySQL의 `SERIAL`**의 키와 **겹치지 않는다** 문단을 더한다(FK의 한 문장은 단계 6).
- [x] 5.2 **구현**: `build/keys.ts`(걸음 2, 3의 품은 키, 7의 옵션 경고, 8의 키. 뒷글과 이름은 맵으로), `build/nullability.ts`의 (나), `counts`의 키 셋.
- [x] 5.3 **깨뜨려 확인할 것**: (1) 버리는 이유의 순서를 바꿈(없는 컬럼을 FULLTEXT보다 먼저) (2) 버린 키의 `DESC` 경고를 냄 (3) 버려진 첫 PK 뒤의 PK를 둘째로 침 (4) 키의 컬럼을 그 문장 때의 컬럼에서 찾음 (5) `USING hash`를 적힌 대로 문구에, `USING BTREE`에 경고 (6) `USING INDEX TABLESPACE`를 `USING INDEX`로 경고 (7) MySQL의 `CONSTRAINT c UNIQUE KEY i`를 `c`로, FK처럼 (8) PostgreSQL에서 PK 이름을 버림, MySQL에서 지킴 (9) 만든 이름: `<테이블명>_`을 접어서 견줌, 뒷글이 겹쳐도 첫 무리로 (10) 둘째 무리를 테이블 순서가 아닌 맵의 순서로 (11) 셋째 무리의 정렬에서 스키마를 뺌 (12) `SERIAL PRIMARY KEY`에 품은 키를 더함, `MODIFY … SERIAL` 때마다 더함, `MODIFY id bigint` 뒤에도 더함 (13) 컬럼절의 `CONSTRAINT n UNIQUE`의 자리를 `CONSTRAINT`로 (14) 키의 이름 공간에 예약 이름을 적용(`con`이 `con_2`가 된다).
- [x] 5.4 **검증**: 단계 관문(`stage=5`), 증명. 커밋(`Import keys and indexes and give them ids`).

**관문**: `keys.test.ts` 55개 이상, `tables.test.ts` +2, `types.test.ts` +6(78 → 84). `-t '키와 ID'`와 `-t '테이블과 이름'`이 각각 1개 이상 돈다. `pnpm test` 전체가 155파일 이상, 3662 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 결정 53(버리는 키의 순서)과 "첫 토큰" 표는 임시 파서에 없다. 리뷰어의 판정기가 첫 확인이다.

### 단계 6: FK와 관계, 이주된 컬럼의 타입

**목표**: FK가 FR-08의 표대로 관계가 되거나 문제 하나로 버려지고, 이주된 속성의 `type`·`physical.types`·`migratedFrom`·`rolenamed`가 `R04`~`R07`과 F04의 맞추기에 맞는다. · **위험**: 높음 · **상태**: 완료 · **요구사항**: FR-08, FR-05(이주된 컬럼의 자동 증가, 묶음의 논리 타입, FK의 자식의 `physical.types`, `foreign-key-type`, 부모와 자식의 철자 견주기), FR-07(FK의 인덱스, 관계의 ID), FR-03(FK의 부모 찾기), FR-01(걸음 6, 7, 8의 관계, 9, 10, 12) · **AC**: AC-08, AC-07, AC-05를 닫는다 · **독립 리뷰 대상**

- [x] 6.1 **테스트**: `ddl-import/foreign-keys.test.ts` "FK와 관계". AC-08의 문장마다: 풀기 표의 일곱 행(문구 전체와 자리, 관계 없음, 컬럼은 남음), 식별·비식별 셋, 카디널리티 둘, 참조 동작 다섯과 절 없음, `parentKey`(PK가 먼저, 그다음 키 목록의 첫 `alternate`), 부모 컬럼을 적지 않은 것, **한정되지 않은 부모**의 넷, 컬럼절의 `REFERENCES p DEFERRABLE`, **MySQL의 인덱스 이름** 셋, **`MATCH`**, 복합 FK의 `migratedFrom` 순서, 단일화, 롤네임의 세 조건, MySQL의 컬럼절 `REFERENCES`, NULL 허용이 섞인 FK((관계, 컬럼)마다, 그 컬럼이 든 관계가 모두 `zero-or-one`일 때만), FK 옵션마다의 문구, `DROP TABLE` 뒤 부모를 다시 찾음, 뒤에 정의된 부모. 관계의 ID 세 무리(FR-07의 예 가운데 FK의 것). **예약 이름**(결정 4): 이름이 `con`인 FK의 관계 ID가 `con_2`이고 `physical.name: con`, 뒷글이 `con`인 만든 이름 꼴(`<테이블명>_con`)은 첫 무리가 아니다(FR-07의 1).
- [x] 6.2 **테스트**: `keys.test.ts`에 **MySQL이 만든 인덱스**의 넷과 조용히 버린 인덱스의 옵션 경고가 없음, FK의 63자 둘. `types.test.ts`에 AC-05의 **FK의 묶음** 문단 전부(문구 둘을 문자열로), `SERIAL` 부모의 FK, 그리고 **단계 3에서 옮긴 철자 견주기**: 부모 `enum('a  b')`·자식 `enum('a b')`의 FK는 `foreign-key-type` 경고이고 자식이 자기 글자를 지킨다, 둘이 같은 글자면 경고가 없다, MySQL의 `enum('a\'B', 'c')`인 부모와 공백만 다르게 적은 `enum('a\'B','c')`인 자식은 철자가 같아 경고가 없고 `B`를 `b`로 적은 자식은 경고다(`B`가 접히지 않고 리터럴이 `\'`에서 끝나지 않는다). AC-07, AC-05가 닫힌다.
- [x] 6.3 **구현**: `build/foreign-keys.ts`(걸음 6, 7, 9, 12), `build/types.ts`의 묶음(합집합 찾기, 부모에서 자식의 차례, 고리는 자기 글자 규칙), `build/keys.ts`의 FK 인덱스 버리기, `ids.ts`의 관계, `counts.relationships`. `foreignKeyType`은 이주된 컬럼마다 한 번 부른다.
- [x] 6.4 **깨뜨려 확인할 것**: (1) 풀기의 차례를 바꿈(4를 2보다 먼저) (2) 부모 키를 순서까지 같아야 맞는 것으로(집합이 아니라) (3) 맞는 키가 여럿일 때 `alternate`를 PK보다 먼저 (4) PostgreSQL의 부모를 자식의 스키마에서, MySQL의 부모를 `USE`의 스키마에서 (5) `NO ACTION`에 키를 빼고, 절 없음에 `none` (6) `MATCH SIMPLE`에 경고, MySQL에서 `MATCH`가 있으면 동작을 버림 (7) `FOREIGN KEY idx`의 `idx`를 FK 이름으로, 키로 (8) 롤네임을 `name`만으로 판정 (9) `migratedFrom`을 입력의 순서로 (10) 자동 증가를 떼지 않음, 떼고 경고를 안 냄, serial 되돌리기 전에 뗌 (11) 묶음의 논리 타입을 자식의 것으로 (12) 부모 `bigserial`·자식 `bigint`에서 자식에 `bigint`를 적음(맞추기가 바꾼다. 단계 9의 AC-13이 잡는지도 본다) (13) (나)의 문구에 철자를 적음 (14) 관계가 되지 못한 FK의 인덱스를 버림, PostgreSQL에서 버림 (15) `foreign-key-mixed-nullability`를 그 컬럼이 다른 필수 관계에 들 때도 냄 (16) 풀기의 7을 자식 PK가 여러 컬럼일 때도 냄 (17) 철자의 정리에서 따옴표 안의 공백을 줄임(`enum('a  b')`와 `enum('a b')`의 경고가 사라진다), 따옴표 안의 대문자를 접음 (18) 관계의 이름 공간에서 예약 이름을 빼먹음(`con`이 그대로 ID가 된다).
- [x] 6.5 **검증**: 단계 관문(`stage=6`), 증명. 커밋(`Turn foreign keys into relationships and migrated attributes`).

**관문**: `foreign-keys.test.ts` 50개 이상, `keys.test.ts` +6, `types.test.ts` +12(84 → 96). `-t 'FK와 관계'`, `-t '키와 ID'`, `-t '타입'`이 각각 1개 이상 돈다. `pnpm test` 전체가 156파일 이상, 3730 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: `validateModel`의 `R04`~`R07`에 걸리면 `internal`이 난다. 그때는 구현자 규칙 (3)이다(규칙이 틀린 것인지 구현이 틀린 것인지 스펙의 예로 먼저 가른다).

### 단계 7: 스키마, 주제영역, 배치, 기준 DDL

**목표**: 모델이 완성된다. 기준 DDL 둘이 부록 C와 같고, 내보낸 글이 기준 파일과 바이트까지 같다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-09, FR-01(걸음 13, 모델의 목록 순서, `counts.subjectAreas`), FR-11(기준 DDL) · **AC**: AC-01을 닫는다(AC-02, AC-09를 먼저) · **독립 리뷰 대상**

- [x] 7.1 **테스트**: `ddl-import/areas.test.ts` "스키마와 주제영역". AC-09에서 대체 스키마를 쓰는 한 문장만 뺀 전부: `schemas`와 `areaGroups`, `USE`와 `search_path`, 기준 DDL에서 모든 엔터티가 정확히 영역 하나(옵션을 켜든 끄든), `TB_` 예, 접두 2개씩, `subjectAreas: false`, 배치의 식(줄의 높이가 그 줄의 가장 많은 속성 수로 정해짐을 속성 수가 다른 글로), `etc`와 `etc_2`, 63자 둘, `a-b`와 `a_b`, `schemas`의 범위, MySQL의 철자, 스키마 없는 단위의 `default`와 `스키마 없음`, 건너뛸 수 `k`의 되풀이(`TB_A_…`가 모두 같을 때)와 멈춤(토큰이 모자란 테이블). **예약 이름**(결정 4): 접두가 `con`인 테이블 셋(`con_a`, `con_b`, `con_c`)의 영역 ID가 `con_2`이고 `name`이 `con`, 배치 파일이 `layouts/con_2.json`이다.
- [x] 7.2 **테스트**: `ddl-import/golden.test.ts` "기준 DDL 가져오기". AC-01의 인자 문단을 뺀 전부(인자는 단계 1의 파일): `issues`, `counts`, 부록 C의 목록과 수(엔터티 ID, 키, 관계의 표 12행, 속성의 수 여섯), 파일 25개의 경로, `entities/orders.yaml`·`layouts/all.json`·`model.yaml`이 부록 C의 블록과 글자까지 같음(블록을 테스트에 옮겨 적는다), `validateModel`, 결과를 고친 뒤 다시 부른 결과의 `toEqual`. 그리고 FR-11의 기준 DDL: `{ modelId: 'shop' }`으로 가져와 내보낸 `text`가 기준 파일의 바이트와 같고 옵션 없이는 둘째 줄만 다르다(AC-02의 먼저).
- [x] 7.3 **구현**: `build/areas.ts`(걸음 13), `import.ts`(모델의 목록 순서, `subjectAreas`).
- [x] 7.4 **깨뜨려 확인할 것**: (1) 묶음의 최소를 2로 (2) 공통 접두를 한 번만 건너뜀, 테이블이 하나인 단위에서도 건너뜀 (3) 접두를 접지 않고 견줌(`ORD`와 `ord`가 갈린다), 영역 `name`을 접은 글로 (4) `order`를 영역 ID 순으로 (5) 단위가 하나인데 `areaGroups`를 적음 (6) `schemas`에 `USE`만 한 이름을 실음 (7) MySQL의 스키마 철자를 뒤의 것으로 (8) 열 수를 `floor(sqrt(n))`로, 줄 높이를 고정으로, 20 단위 올림을 뺌 (9) 엔터티를 입력의 순서로 냄(기준 DDL의 파일 순서는 같아 보이므로 순서를 뒤섞은 글로 본다) (10) `targets`를 뺌 (11) 기준 파일과 견주는 단언에서 `modelId`를 뺌(실패해야 한다) (12) 주제영역의 이름 공간에서 예약 이름을 빼먹음.
- [x] 7.5 **검증**: 단계 관문(`stage=7`), 증명. 기준 DDL의 왕복이 다르면 구현자 규칙 (5)다. 커밋(`Draft subject areas and layouts and pin the example import`).

**관문**: `areas.test.ts` 24개 이상, `golden.test.ts` 12개 이상. `-t '기준 DDL 가져오기'`가 1개 이상 돈다. `pnpm test` 전체가 158파일 이상, 3766 통과 이상, 건너뜀 2. `pnpm lint` 통과.

### 단계 8: 대체 스키마의 생성기와 시간

**목표**: 부록 E의 생성기가 있고, 363 테이블의 글이 문제 없이 가져와지며, FR-15의 시간 관문이 통과한다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-14(생성기, 고정), FR-15, 부록 E · **AC**: AC-14, AC-09를 닫는다

- [x] 8.1 **테스트**: `testing/ddl-import/synthetic.test.ts` "대체 스키마". **부록 E의 조건마다 테스트 하나**(스키마의 데이터에서 센다. 가져오기의 결과로 세지 않는다): 테이블 363과 서로 다른 이름, 접두의 분포, 컬럼 수와 분포, PK의 두 모양과 3단 사슬, FK 400 이상과 여섯 모양, 참조 동작 여섯, UNIQUE 30·인덱스 100, 타입과 기본값의 종류, 자동 증가 PK 100, 주석과 제약의 이름·한도·FK 이름의 유일함, 스키마 둘 변형의 세 조건. 글의 모양(방언마다 부록 E의 표의 칸: 머리, 이름의 인용, 테이블, 주석, 자동 증가, 키, FK. 스키마 하나 변형에 `search_path` 줄이 없음), LF와 끝의 줄바꿈 하나, 두 번 부른 글이 같음, 씨앗이 다르면 다름, 파일에 `spikes`와 `Math.random`이 없음(파일을 읽어 본다).
- [x] 8.2 **구현**: `testing/ddl-import/synthetic.ts`(함수 둘과 32비트 정수 PRNG 하나). `testing/generate.ts`의 `Random`을 쓰지 않는다(스펙이 "그 파일 안의 PRNG 하나"라고 했다).
- [x] 8.3 **상수의 고정**(결정 9). 8.1이 통과한 뒤에만: 방언마다(스키마 하나와 둘 변형) 글을 가져와 `issues`가 `[]`, 엔터티 363, `validateModel` 통과, 내보내기에 오류 없음을 **먼저** 단언하는 테스트를 쓰고 통과를 본다. 그 뒤에 글의 SHA-256과 `counts`를 상수로 적는다. 상수는 그 뒤로 생성기를 고칠 때만 바꾼다. `areas.test.ts`에 대체 스키마 둘의 "모든 엔터티가 정확히 영역 하나"(옵션을 켜든 끄든)를 더한다(AC-09가 닫힌다).
- [x] 8.4 **테스트**: `ddl-import/import.perf.test.ts`(방언마다: 363 테이블 1,000 ms 미만, 500과 1,000 테이블의 비 3 이하), `ddl-import/import-large.perf.test.ts`(방언마다: 2,000 테이블 5,000 ms 미만, `INSERT`를 붙여 16 MiB로 만든 글 5,000 ms 미만이고 엔터티 수가 363). 준비 1회 뒤 5회 중 가장 빠른 것, 구간 밖에서 `counts`와 `issues: []`를 단언, 제한 시간을 명시하고 잰 값을 `annotate`로 남긴다. **가장 빠른 값이 한도의 70%를 넘으면 한도를 건드리지 말고 알린다.**
- [x] 8.5 **깨뜨려 확인할 것**: (1) 생성기의 씨앗 상수를 바꿈(SHA가 실패) (2) FK 하나를 유일 키가 아닌 컬럼으로(문제 0이 실패) (3) PostgreSQL 글의 `OWNED BY`를 뺌(`sequence-not-imported`가 난다) (4) MySQL 글의 FK 인덱스 `KEY <FK 이름>`의 이름을 바꿈(키 수의 상수가 실패) (5) 줄 번호를 글의 처음부터 다시 세어 찾음(비가 3을 넘는지) (6) 테이블을 배열에서 훑어 찾음(비) (7) 건너뛰는 문장의 토큰을 모아 둠(16 MiB의 시간이나 메모리로 드러나는지 보고, 드러나지 않으면 7장에 적는다: 그 규칙은 코드 리뷰가 본다) (8) 시간 한도를 1 ms로.
- [x] 8.6 **검증**: 단계 관문(`stage=8`), 증명, 시간 테스트 되풀이(5장). **`pnpm test`가 단계 0의 108.06초보다 얼마나 늘었는지 재어 7장에 적고, 결정 12와 5장 "시간 테스트"의 어림을 잰 값으로 고쳐 적는다**(CLI의 몫은 단계 10에서). 예산을 넘으면 알린다. 커밋(`Add the synthetic schema generator and gate the import time`).

**관문**: `synthetic.test.ts` 24개 이상, `import.perf.test.ts` 4개, `import-large.perf.test.ts` 4개, `areas.test.ts` +2. `-t '대체 스키마'`와 `-t '스키마와 주제영역'`이 각각 1개 이상 돈다. 시간 테스트의 되풀이가 모두 통과한다. `pnpm test` 전체가 161파일 이상, 3800 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 스펙 2장의 시간은 임시 스크립트의 것이다. 큰 관문 둘이 `pnpm test`를 약 28초 늘린다(방언마다 약 14초. 결정 12).

### 단계 9: 문제의 표, 낯선 입력, 왕복, 편집기, 덤프 표본

**목표**: FR-10의 22행과 FR-12의 행이 모두 시험되고, 왕복과 F04와의 맞음이 기준 DDL·대체 스키마·덤프 표본·손으로 쓴 글에서 지켜진다. 이 단계의 테스트는 대부분 쓰자마자 통과하므로 9.7의 변이로 실패를 본다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-10, FR-11, FR-12, FR-14(덤프 표본, 비공개 스키마 테스트), FR-01(독립성) · **AC**: AC-10, AC-02, AC-13을 닫는다(AC-16을 먼저) · **독립 리뷰 대상**

- [x] 9.1 **덤프 표본**(결정 8). 컨테이너를 띄우고(`docker compose -f docker-compose.test.yml up -d --wait`) 방언마다 빈 데이터베이스에 기준 DDL을 넣은 뒤 FR-14의 명령으로 뜬다(`docker compose exec` 안의 `pg_dump`, `mysqldump`. `mysql` 클라이언트와 `mysqldump`에 `--default-character-set=utf8mb4`). 글을 `ddl-import/fixtures/`에 바이트 그대로 두고 `README.md`에 명령과 이미지 버전을 적는다. 확인: 한글 주석이 깨지지 않았다, 글에 이 컴퓨터의 경로나 사용자 이름이 없다(관문의 `git grep --untracked`), 분석의 글과 `diff`로 견준 결과를 7장에 적는다. 만든 데이터베이스를 지운다.
- [x] 9.2 **테스트**: `ddl-import/issues.test.ts` "문제와 낯선 입력". **FR-10의 행마다** 글 하나(행 이름 22개의 목록으로 "표의 행이 모두 있다"를 단언한다. `internal`은 `validateModel`을 바꿔치기해 낸다): `code`, 심각도, 수, `line`·`column`, `message` 전체. `message`의 꼴마다(`<키>`의 넷, `<FK>`의 둘, `<t>`의 스키마 유무, 찾지 못한 테이블의 이름, 50 코드 포인트의 인용). **FR-12의 행마다** 사례 하나(앞 단계의 파일이 이미 본 행은 그 파일의 테스트 이름을 주석으로 가리키고 여기서는 한 줄로 다시 본다). AC-10의 나머지: 오류면 `model`이 없고 모델 쪽 `counts`가 0, 읽지 못한 문장 1,001개의 자리, "문장 하나만 거부된다"의 글 그대로, 칸과 순서, 가져오지 않은 이름, 쓸 수 없는 글자의 범위와 `unencodable-text` 없음, `unsupported-alter`의 표시 다섯, 씨앗을 정한 임의 바이트 1,000개(던지지 않고, `model`이 있으면 `validateModel` 통과), 괄호 10만 겹과 `CASE` 10만 개의 글에 던지지 않음.
- [x] 9.3 **테스트**: `ddl-import/roundtrip.test.ts` "왕복". 도우미 하나가 FR-11의 조건과 결론을 **차례로, 하나씩 따로** 단언한다: (1) 첫 가져오기에 오류가 없다 (2) **첫 내보내기 `e.issues`에 `severity: 'error'`가 없고 `e.text`가 비지 않았다**(조건이 조용히 거짓이 되어 왕복을 건너뛰는 길이 없다) (3) 둘째 가져오기에 오류가 없다 (4) `serializeModel`의 경로와 글이 같다 (5) 둘째 내보내기에도 오류가 없고 `text`가 첫째와 같다. 입력: 기준 DDL 둘, 대체 스키마 넷(방언 × 변형), 덤프 표본 둘(`mysqldump`의 모델이 기준 DDL의 모델과 파일까지 같고 `pg_dump`의 것은 엔터티 10개와 `model.yaml`만 다름. 문장 수 106 = 81 + 25, 68 = 20 + 48), `testing/ddl-import/samples.ts`의 손으로 쓴 글들(부록 A의 문법을 한 번씩: 분석 1.3의 표의 모양들과 FR-12의 "왕복이 같다" 행들. 분석의 글을 옮길 때는 공개할 수 있는 이름만 쓴다). **결정성**: 같은 인자로 두 번 부른 `issues`·`counts`·`serializeModel`이 같고 결과 객체를 나눠 갖지 않음, `Date.now`와 `Math.random`을 던지게 한 채 통과, 테이블의 문장 순서를 뒤섞은 기준 DDL(FK는 `ALTER`라 순서와 상관없다)의 모델이 같음.
- [x] 9.4 **테스트**(리뷰 1회차 4): `roundtrip.test.ts`의 묶음 "왕복: 내보내기가 거부하는 모델"(결정 33, 스펙 8장 "가져온 모델이 언제나 내보내지는 것은 아니다"). 정해진 글마다 **가져오기에 오류가 없고**(`model`이 있다), **`validateModel(model)`에 오류가 없고**, `exportDdl(model, ddlDialects[방언])`이 **적은 `code`의 오류**를 내며 `text`가 `''`임을 단언한다(왕복 도우미는 쓰지 않는다. 왕복할 글이 없다). 글: (가) PostgreSQL에서 이름 없는 FK의 만든 이름 `<자식 테이블명>_<부모>_<자식>`이 63바이트를 넘는 것(40자 이름의 두 테이블) → `identifier-too-long` (나) MySQL의 `ON DELETE SET DEFAULT` → `unsupported-action`(F06 스펙 273행) (다) MySQL의 한 테이블에 같은 이름의 인덱스 둘, PostgreSQL의 한 스키마에 같은 이름의 인덱스 둘(서로 다른 테이블) → `duplicate-name` (라) MySQL에서 FK와 이름이 같고 컬럼이 다른 인덱스 → `duplicate-name` (마) `NOT NULL` 컬럼의 `ON DELETE SET NULL` → `set-null-not-null`(F06 스펙 284행). 스펙이 말한 것과 다른 `code`가 나거나 내보내기가 거부하지 않으면 구현자 규칙 (1)이다.
- [x] 9.5 **테스트**: `ddl-import/editor.test.ts` "편집기와의 맞음". AC-13 전부(기준 DDL 둘과 대체 스키마 둘의 모든 관계에 `resync`, `entity.update`와 `writeChanges`가 파일 하나만 씀, `foreign-key-type`의 모델에서 `physical.types`가 사라짐). FR-11의 고리(같은 글자의 두 컬럼은 바뀌지 않음)와 (나)의 모델이 `validation`으로 거부됨.
- [x] 9.6 **테스트**: `ddl-import/private.test.ts`(결정 11). 환경 변수 셋의 규칙(FR-14)과 단언 넷. 찍는 것은 `counts`와 `code`마다의 수뿐이다. 파일을 읽는 것은 테스트 안의 `node:fs`다. **구현**: 9.2~9.5에서 드러난 차이만 고친다. 고친 것마다 실패하던 테스트 이름을 7장에 적는다.
- [x] 9.7 **깨뜨려 확인할 것**: (1) 문제에 한도 1,000을 둠 (2) 오류가 있을 때 `model`을 냄, `counts`의 모델 쪽을 남김, `input-too-large`에서 `statements`를 셈 (3) `no-tables` 뒤에 `validateModel`을 부름 (4) `internal`의 `<n>`을 문제 수 전체로(오류만이어야 한다) (5) `<t>`에 지금 스키마를 붙임 (6) 문구의 인용을 51에서 자름 (7) 키와 관계의 목록을 입력의 순서로 냄(왕복이 실패하는지) (8) 주석이 물리명과 같은 것을 `comment`로(왕복) (9) 만든 이름을 벗기지 않음(왕복) (10) `-0`(왕복) (11) 결과의 `issues` 배열을 호출 사이에 나눠 가짐 (12) 덤프 표본의 한 바이트를 바꿈 (13) `private.test.ts`: 테이블 수의 단언을 뺌, 변수 하나만 줬을 때 건너뜀 (14) 왕복 도우미의 입력 하나를 내보내기가 거부하는 글로 바꿈(도우미의 (2)가 실패해야 한다. 조용히 통과하면 도우미가 틀렸다) (15) 같은 이름의 인덱스 둘 가운데 뒤의 것을 가져오기가 버림(9.4의 (다)가 실패한다).
- [x] 9.8 **검증**: 단계 관문(`stage=9`), 증명, `import.perf.test.ts` 15번(`ddl-import/`를 고쳤으면). 커밋(`Test the import issue table, odd input, the round trip and the editor`).

**관문**: `issues.test.ts` 80개 이상, `roundtrip.test.ts` 20개 이상(그 가운데 "내보내기가 거부하는 모델"이 5개 이상), `editor.test.ts` 6개 이상, `private.test.ts` 1개(건너뜀). `-t '문제와 낯선 입력'`, `-t '왕복'`, `-t '편집기와의 맞음'`이 각각 1개 이상 돈다. `git diff --stat`에 표본 둘과 README가 새 파일로 있다. `pnpm test` 전체가 165파일 이상, 3906 통과 이상, **건너뜀 3**. `pnpm lint` 통과(`fixtures/README.md`가 `prettier --check`를 통과하고 `.sql`은 걸리지 않는다. 걸리면 바이트를 바꾸지 말고 알린다).
**위험**: 단계가 크다(AC 셋). 구현이 아니라 테스트가 대부분이다. 반나절을 넘길 것 같으면 알린다. 리드가 정하면 9.1·9.3을 먼저 커밋 하나로 뗀다.

### 단계 10: CLI `import ddl`, 공개 이름, 번들

**목표**: `erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]`가 FR-13대로 쓰고 끝난다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-13, FR-15(브라우저), FR-16(테스트 다섯, 공개 이름) · **AC**: AC-11을 닫는다(AC-15를 먼저)

- [x] 10.1 **테스트**: `cli`의 `core-entry.test.ts`에 새 테스트(값 `importDdl`과 타입 다섯이 `@erdmaker/core`에서 가져와짐. 있던 단언은 그대로). `bundle.test.ts`에 번들 안에서 `importDdl(기준 DDL, 'postgresql', { modelId: 'shop' })`을 부르고 그것을 내보낸 글이 기준 DDL과 같은 단계를 더한다(있던 단언은 그대로). **구현**: `packages/core/src/index.ts`.
- [x] 10.2 **테스트**: `cli`의 `import-ddl.test.ts` "import ddl"(`bin`을 자식 프로세스로. AC-11의 문장마다 사례 하나: stdout·stderr 전체와 종료 코드). 기준 DDL 둘(쓴 폴더의 파일 25개가 `serializeModel`과 바이트까지 같음, `validate` 종료 0, stdout의 두 줄), `--dialect=mysql`·`--out=<dir>`·다른 순서, `--no-subject-areas`, 경고가 나는 글(자리가 있는 줄), 테이블 없는 글(자리 없는 줄, 빈 줄, `1 error(s)`, `<dir>`이 생기지 않음), 종료 2 표의 행마다(AC-11이 든 사용법 사례 아홉과 `--dialect oracle`, 없는 파일, 폴더를 준 것, `0xff`, 비어 있지 않은 `<dir>`(점 파일 하나), 파일인 `<dir>`), 비어 있는 있는 폴더, `--dialect`와 `--out` 바로 뒤의 `-x`는 값(`--out -x`가 폴더 `-x`, `--dialect -x`는 `Unknown dialect: -x. …`), `--no-subject-areas` 둘, `--out=`, 차례(모르는 방언이 없는 파일보다 먼저, 비어 있지 않은 `<dir>`이 테이블 없는 글보다 먼저. 결정 10), 쓰기 실패(`main`에 `open`을 주어: `Cannot write <dir>: …`, 종료 2), 닫힌 출력(문제가 수만 줄인 글. `validate.test.ts`의 "closed output"과 같은 방법), `<file>`과 `<dir>`의 줄바꿈이 `oneLine`으로 한 줄, `modelName`이 `basename(resolve(<dir>))`(`--out .`과 끝의 `/`), `validate`·`check-naming`·`export ddl`의 예제 출력이 전과 같음. `validate.test.ts`의 `COMMANDS_USAGE`, `check-naming.test.ts`의 `USAGE`, `export-ddl.test.ts`의 `COMMANDS_USAGE`를 FR-13의 첫 줄로(그것을 쓰는 두 테스트씩만 달라진다). **구현**: `main.ts`. `cli/src/main.test.ts`는 고치지 않고 통과해야 한다.
- [x] 10.3 **깨뜨려 확인할 것**: (1) 경고가 있으면 종료 1, 읽지 못한 문장이 있으면 종료 1 (2) 오류가 있는데 폴더를 만듦, 씀 (3) 비어 있지 않은 폴더에 씀, 점 파일을 빈 것으로 봄 (4) `<n> error(s)`에 경고를 셈 (5) 자리 없는 문제에 `:undefined:undefined` (6) `modelId`를 `imported`로 둠(쓴 `model.yaml`의 `id`) (7) UTF-8이 아닌 바이트를 대체 문자로 읽음 (8) `--dialect toString`을 받음 (9) `import` 뒤가 `ddl`이 아닐 때 모르는 명령의 문구 (10) `validate`의 인자 수가 틀릴 때의 문구를 새 사용법으로 (11) stdout의 요약을 쓰기 전에 찍음(쓰기 실패 때 stdout이 비어야 한다) (12) 종료 2의 차례를 바꿈(폴더 검사를 파일보다 먼저) (13) `Statements:` 줄의 `not read`에 `unsupported`를 더함.
- [x] 10.4 **검증**: 단계 관문(`stage=10`), 증명(`changed`에 5장 표의 다섯 파일), 5장의 "단계 10부터 더 보는 것". **`pnpm test`의 시간을 재어 CLI 테스트의 몫을 7장에 적고 결정 12와 5장의 어림을 잰 값으로 고쳐 적는다.** 커밋(`Add erdmaker import ddl`).

**관문**: `import-ddl.test.ts` 35개 이상, `core-entry.test.ts`에 새 테스트 1개 이상. `-t 'import ddl'`이 1개 이상 돈다. 5장의 "단계 10부터 더 보는 것"이 종료 0. `pnpm test` 전체가 166파일 이상, 3942 통과 이상, 건너뜀 3. `pnpm lint` 통과.
**위험**: 자식 프로세스 테스트가 `pnpm test`의 시간을 늘린다(사례마다 프로세스 하나, 약 6~8초). 사용법 사례는 한 테스트 안의 표로 묶지 않는다.

### 단계 11: 실제 DB 테스트

**목표**: `pnpm test:db`가 두 DB에서 FR-14의 1~4를 통과하고 F06의 DB 테스트가 그대로 통과한다. 설정, compose, CI는 고치지 않는다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-14(실제 DB 테스트) · **AC**: AC-12를 닫는다

- [x] 11.1 **도우미**: `testing/ddl-import/catalog.ts`(방언마다 그 데이터베이스의 테이블·컬럼·PK·UNIQUE·FK 수와 컬럼의 NOT NULL, FK의 `DELETE_RULE`을 묻는 질의). `testing/ddl/connect.ts`는 가져다 쓰기만 한다(MySQL의 `_linked` 데이터베이스는 만들어지지만 쓰지 않는다).
- [x] 11.2 **테스트**: `testing/ddl-import/postgresql.dbtest.ts`, `mysql.dbtest.ts`. FR-14의 1(대체 스키마: 가져와 내보낸 글이 한 번에 들어가고 카탈로그의 다섯 수가 가져오기의 `counts`와 내보내기의 `counts` 둘 다와 같다), 2(손으로 쓴 글. FR-14가 방언마다 적은 것을 `samples.ts`에 두고, 넣은 뒤 PK가 아닌 serial·identity·`AUTO_INCREMENT` 컬럼이 NOT NULL, MySQL의 `DELETE_RULE`이 `CASCADE`, 내보낸 글에 그 컬럼의 UNIQUE가 한 번), 3(덤프 표본: 테이블 10, 컬럼 35, FK 12. PostgreSQL은 스키마 `public`), 4(대체 스키마의 원래 글, 스키마 하나 변형). 넣기는 테스트마다 새 스키마나 테이블을 지운 뒤에 하거나 파일 안에서 데이터베이스를 걸음마다 비운다(방법을 7장에 적는다). PostgreSQL의 여러 문장은 `client.query(글)` 한 번으로 넣는다(단순 질의 프로토콜).
- [x] 11.3 **DB가 거부할 때**: 먼저 테스트의 글이 FR-14가 적은 것인지 본다. 스펙의 규칙대로 가져와 낸 글을 DB가 거부하거나 카탈로그의 수가 다르면 구현자 규칙 (3)이다: 멈추고 알린다. 글을 줄여 통과시키지 않는다. 생성기의 원래 글(4)이 거부되면 생성기를 고치고 단계 8의 상수를 8.3의 절차로 다시 정한다(7장에 적는다).
- [x] 11.4 **깨뜨려 확인할 것**: (1) 컨테이너를 내린 채 `pnpm test:db`: 실패하고 건너뛰지 않으며 문구가 도우미의 것 (2) MySQL `text`의 식 기본값을 리터럴로 가져옴: 2가 오류 1101로 실패 (3) `SERIAL`의 품은 키를 `MODIFY`마다 더함: 2가 실패 (4) `MATCH SIMPLE`의 동작을 버림: `DELETE_RULE` 단언이 실패 (5) serial 되돌리기를 끔: 내보낸 글이 없는 시퀀스 때문에 실패 (6) 생성기의 PostgreSQL 글에 `search_path`를 비우는 줄을 넣음: 4가 실패 (7) 카탈로그의 FK 수 질의를 다른 데이터베이스까지 셈(수가 어긋나는지).
- [x] 11.5 **검증**: 컨테이너를 띄우고 `pnpm test:db`를 세 번 잇달아(각 실행의 장부에 적힌 데이터베이스가 남지 않았음을 끝에 본다). 단계 관문(`stage=11`. 컨테이너와 상관없이 통과해야 한다), 증명. 끝나면 `docker compose -f docker-compose.test.yml down -v`. 커밋(`Test the imported and re-exported DDL against PostgreSQL and MySQL`). CI의 작업 `db`는 PR에서 리드가 본다(걸린 시간을 7장에 적는다).

**관문**: `pnpm test:db`가 종료 0이고 파일 4개(F06의 둘 포함), 새 테스트 8개 이상이 통과하며 F06의 테스트 수가 전과 같다. 컨테이너를 내리면 0이 아니다. `pnpm test`는 단계 10과 같은 수이고 돈 파일에 `.dbtest.ts`가 없다. `pnpm lint` 통과(`*.dbtest.ts`의 타입 검사 포함).
**위험**: 363 테이블의 글을 한 번에 넣는 시간(`testTimeout` 60초 안인지)을 재지 않았다. 넘으면 설정을 고치지 말고 알린다(FR-16이 `vitest.db.config.ts`를 그대로 두라고 했다). `pnpm test:db`가 약 5초에서 얼마로 느는지 7장에 적는다(`CLAUDE.md`의 값을 단계 12에서 고친다).

### 단계 12: 문서와 마무리

**목표**: 문서가 FR-16대로이고 AC-01~AC-15가 닫혔다. · **위험**: 낮음 · **상태**: 완료 · **요구사항**: FR-16 · **AC**: AC-15를 닫는다

- [x] 12.1 `CLAUDE.md`: "지금 상태"에 F07(`importDdl`, `cli`의 네 명령, 문제 22종, 결과는 언제나 `validateModel`을 통과), "기술 스택"의 "SQL 파서" 칸(FR-16의 글), "명령"에 `### erdmaker import ddl …`(인자, stderr, stdout의 두 줄, 종료 코드, 기준 DDL의 예), 바뀐 사용법 줄 **두 곳**(`validate` 절과 `export ddl` 절), 비공개 스키마 테스트의 환경 변수 셋, `pnpm test`와 `pnpm test:db`의 새로 잰 시간과 날짜, `test:db`가 도는 파일의 자리. `pnpm exec prettier --write CLAUDE.md`.
- [x] 12.2 `docs/planning.md` 5.3절의 "SQL 파서" 행, `docs/stage1-backlog.md`(F07의 상태 줄, 범위의 CLI 문장, P5의 생성기 경로), `docs/format-v0.md`(FR-16의 두 문장).
- [x] 12.3 **앞 스펙 대조표**(자리마다 고친 글을 읽고 표시한다. 고친 자리는 이 스펙을 가리킨다): [x] F02 FR-11의 사용법 줄(`core-model-io.md` 181행 근처) [x] F05 FR-08의 사용법 문구(`core-dictionary.md` 261행 근처) [x] F06 FR-11의 "명령이 없다" 행(`ddl-export.md` 403행 근처) [x] F06 7장의 "F07이 기대는 것" [x] F06 9장의 2.
- [x] 12.4 **검증**: 5장의 "AC별 확인" 전부, "문서 확인", 단계 관문(`stage=12`), 증명, 시간 테스트의 되풀이, 컨테이너를 띄워 `pnpm test:db` 한 번. 커밋(`Document the DDL import`). 리드에게 넘긴다(AC-16과 최종 Codex 리뷰는 리드의 일이다).

**관문**: 5장 "AC별 확인"의 표가 모두 종료 0이고 대조표의 칸이 모두 표시돼 있다. `pnpm test`의 수가 단계 11보다 줄지 않았다. `pnpm lint` 통과.
**위험**: 문서의 문구가 구현과 어긋난다. `CLAUDE.md`에 적는 예의 출력은 실제로 돌린 것을 옮긴다.

### 병합 전 (리드와 사용자): AC-16

비공개 스키마는 사람이 한 번 돌린다(리뷰 1회차 6).

1. **미리 보기**(없어도 된다): 환경 변수 셋을 주고 `pnpm exec vitest run --project unit packages/core/src/ddl-import/private.test.ts`. 그 파일 하나만 돈다.
2. **마지막 확인**(AC-16의 통과 조건): `pnpm build` 뒤에 환경 변수 **셋을 모두** 주고 **`pnpm test` 전체**를 돌린다. `ERDMAKER_PRIVATE_DDL=<경로>`, `ERDMAKER_PRIVATE_DDL_DIALECT=<방언>`, **`ERDMAKER_PRIVATE_DDL_TABLES=363`**(스펙 AC-16의 값). `private.test.ts`가 통과하고(엔터티가 정확히 363개) 건너뜀이 2로 돌아오며 나머지 테스트의 결과가 그대로여야 한다.
3. `ERDMAKER_PRIVATE_DDL`만 주면 그 테스트가 **실패**하는 것, 셋 다 주지 않으면 건너뛴 것으로 나오는 것을 본다.
4. 결과(엔터티 수, `code`마다의 문제 수)를 결정 기록에 **수만** 적는다. 경로와 이름은 명령줄에만 있고 어떤 파일에도 적지 않는다.

처음 나오는 `unparsed-statement`의 종류가 부록 A를 넓힐 근거이면, 표본을 공개할 수 있는 꼴로 줄여 따로 정한다(스펙 7장. 이 계획의 범위 밖이다).

## 5. 품질 관문

모두 저장소 루트에서 Bash 4.4 이상으로 실행한다. **판정은 괄호 묶음의 종료 상태다.** 뒤에 `echo`를 붙이지 않고, `cd … && ( … )`로 감싸지 않는다(괄호 안의 `set -e`가 듣지 않는다. F06 계획 7장의 단계 4). 스크립트가 적힌 그대로 돌지 않으면 고치지 말고 멈추고 알린다(고친 것은 리드가 확인하고 7장에 적는다). **리뷰 1회차 전의 단계 관문과 증명은 리드가 적힌 그대로 돌려 둘 다 종료 0이었다(7장).** 그 뒤에 단계 관문에 더한 세 가지(추적되지 않는 파일의 확인, `git grep --untracked`, 경로 정규식과 그 자기 시험)는 리드가 빌드·테스트 줄을 뺀 판으로 돌렸다: 깨끗한 트리에서 0, `packages/core/src/ddl/`의 추적되지 않는 파일과 `ddl-import/` 안의 `"C:\\Users\\x"`에서 각각 1. 고친 관문 전체는 단계 0.1의 다시 돌리기가 처음이다. "단계 10부터 더 보는 것"과 "문서 확인"은 아직 돌리지 않았다.

### 단계 관문 (단계 0과 모든 단계의 "검증"에서)

```bash
(set -euo pipefail
 stage=0
 br=$(git branch --show-current)
 test "$br" = feature/ddl-import
 base=$(cat docs/handoff/ddl-import-base.txt)
 git rev-parse --verify --quiet "$base^{commit}" > /dev/null
 spec=$(cat docs/handoff/ddl-import-spec.txt)
 git merge-base --is-ancestor "$spec" HEAD
 specs=(docs/specs/ddl-import.md docs/specs/ddl-import-appendix.md)
 git diff --quiet "$spec" -- "${specs[@]}"
 git diff --cached --quiet "$spec" -- "${specs[@]}"
 rm -rf ./packages/core/dist ./packages/cli/dist ./packages/mcp/dist ./packages/web/dist
 pnpm build
 pnpm test
 pnpm lint
 pnpm validate:format
 out=$(find packages/core/dist packages/cli/dist packages/mcp/dist \
   \( -name '*.test.*' -o -name '*.dbtest.*' -o -path '*/testing/*' -o -path '*/fixtures/*' \))
 test -z "$out"
 kept=(format packages/core/src/generated packages/core/src/validate
   packages/core/src/command packages/core/src/ddl packages/core/src/model
   packages/core/src/project packages/core/src/fs
   packages/core/package.json packages/cli/package.json package.json pnpm-lock.yaml
   vitest.config.ts vitest.db.config.ts docker-compose.test.yml .github/workflows/ci.yml)
 if [ "$stage" -lt 10 ]; then
   kept+=(packages/core/src/index.ts packages/cli)
 fi
 git diff --quiet "$base" -- "${kept[@]}"
 git diff --cached --quiet "$base" -- "${kept[@]}"
 untracked=$(git status --porcelain --untracked-files=all -- "${kept[@]}")
 test -z "$untracked"
 extra=$(git status --porcelain --ignored -- format packages/core/src/generated \
   packages/core/src/validate packages/core/src/ddl)
 test -z "$extra"
 pat='spikes|/home/|/Users/|[A-Za-z]:\\'
 t=$(mktemp -d)
 printf '%s\n' 'C:\Users\x' '"C:\\Users\\x"' > "$t/hits"
 n=$(grep -cE "$pat" "$t/hits")
 test "$n" -eq 2
 printf '%s\n' "'a:b'" 'x: 1' 'http://example.com/a' > "$t/misses"
 s=0
 grep -qE "$pat" "$t/misses" || s=$?
 test "$s" -eq 1
 s=0
 git grep --untracked -qE "$pat" -- packages/core/src/ddl-import \
   packages/core/src/testing/ddl-import || s=$?
 test "$s" -eq 1
 staged=$(git diff --cached --name-only -- spikes)
 test -z "$staged"
 find spikes -type f -print0 | sort -z | xargs -0 -r sha256sum > "$t/files"
 find spikes -type l -printf '%p -> %l\n' | sort > "$t/links"
 cat "$t/files" "$t/links" > "$t/spikes"
 test -s docs/handoff/ddl-import-spikes-before.sha256
 diff docs/handoff/ddl-import-spikes-before.sha256 "$t/spikes" > /dev/null
 rm -rf "$t")
```

종료 상태가 0이어야 한다. 순서를 바꾸지 않는다. 0이 아니면 하나씩 따로 돌려 어느 것인지 본다. `pnpm test`의 끝 줄(파일 수, 통과 수, 건너뜀 수, 시간)을 7장에 적고 아래 표와 견준다.

- **추적되지 않는 파일**(리뷰 1회차 3의 가): `git diff`는 추적되지 않는 새 파일을 보지 못한다. 그래서 `kept`의 경로 아래에 추적되지 않는 파일이 하나라도 있으면(고친 파일과 스테이징한 새 파일도 이 줄에 나온다) 실패한다. 무시되는 파일(`dist`, `node_modules`)은 이 줄에 나오지 않는다. 무시되는 파일까지 보는 `--ignored` 확인은 있던 네 폴더에 그대로 둔다.
- **경로의 글**(3의 나, 다): `git grep --untracked`라 커밋 전의 새 파일도 본다(무시되는 파일은 보지 않는다). 그 폴더가 아직 없는 단계에서는 종료 1이다(뜻대로다). Windows 경로의 무늬는 작은따옴표 안의 `[A-Za-z]:\\`(ERE로 역슬래시 **하나**)다: `C:\Users\x`와 소스에 적힌 `"C:\\Users\\x"` 둘 다 걸린다(리드가 확인했다. 역슬래시 넷으로 적은 앞 판은 겹친 역슬래시만 걸렸다). **쓰기 전에 스스로를 시험한다**: 걸려야 하는 두 줄이 모두 걸리고 걸리면 안 되는 세 줄(`'a:b'`, `x: 1`, URL)이 걸리지 않아야 저장소를 본다. 자기 시험이 실패하면 멈추고 알린다.
- `synthetic.test.ts`가 "`spikes`라는 글이 없다"를 단언하면서 그 낱말을 적어야 하면 글자를 나눠 적는다(`'spi' + 'kes'`). Windows 경로를 다루는 테스트 글이 필요하면 `packages/cli/` 쪽에 둔다(이 무늬가 보는 두 폴더 밖이다).
- `spikes/`의 확인이 `docs/handoff/ddl-import-spikes-before.sha256`을 만든 방법과 달라 실패하면 멈추고 알린다(단계 0에서는 통과했다).

| `stage` | 견주는 법 | 테스트 파일 | 통과 | 건너뜀 |
| --- | --- | --- | --- | --- |
| 0 (기준선 확인) | **정확히 같다** | 146 | 3282 | 2 |
| 1 | 이상 | 149 | 3359 | 2 |
| 2 | 이상 | 152 | 3465 | 2 |
| 3 | 이상 | 153 | 3537 | 2 |
| 4 | 이상 | 154 | 3599 | 2 |
| 5 | 이상 | 155 | 3662 | 2 |
| 6 | 이상 | 156 | 3730 | 2 |
| 7 | 이상 | 158 | 3766 | 2 |
| 8 | 이상 | 161 | 3800 | 2 |
| 9 | 이상 | 165 | 3906 | **3** |
| 10, 11, 12 | 이상 | 166 | 3942 | 3 |

- **`stage=0`에는 단계별 하한을 적용하지 않는다.** 수가 기준선과 정확히 같아야 한다(많아도 실패다).
- 단계 1부터는 통과 수가 하한보다 적거나 건너뜀이 표와 다르면 관문 실패다. 건너뜀이 3이 되는 것은 `private.test.ts` 하나 때문이다(결정 11). 관문을 돌릴 때 `ERDMAKER_PRIVATE_DDL`을 주지 않는다.
- 하한의 셈: 단계 1은 +77(12 + 45 + 20), 단계 2는 +106(60 + 30 + 6 + 10), 단계 3은 +72(`types.test.ts` 72), 단계 4는 +62(55 + 1 + `types.test.ts` 6), 단계 5는 +63(55 + 2 + 6), 단계 6은 +68(50 + 6 + `types.test.ts` 12), 단계 7은 +36(24 + 12), 단계 8은 +34(24 + 4 + 4 + 2), 단계 9는 +106(80 + 20 + 6), 단계 10은 +36(35 + 1). `types.test.ts`는 단계 3의 72에서 단계 4에 78, 단계 5에 84, 단계 6에 96 이상이 된다(리뷰 1회차 1: 단계 3에서 기본값의 6개를 단계 4로, FK의 철자 견주기 2개를 단계 6으로 옮겼다. 단계 6까지의 합은 전과 같다).
- 사례를 `test.each`로 묶어도 행마다 테스트 하나로 센다(수는 JSON 보고서로 센다. `vitest list`는 이름이 같은 행을 하나로 센다). 파일 이름이 결정 1과 달라져 파일 수가 어긋나면 7장에 적고 통과 수로 판정한다.

**단계 10부터 더 보는 것**(CLI의 바이트):

```bash
(set -euo pipefail
 g=packages/core/src/ddl/golden
 t=$(mktemp -d)
 for d in postgresql mysql; do
   node packages/cli/dist/bin.js import ddl "$g/shop.$d.sql" --dialect "$d" \
     --out "$t/$d/shop" > "$t/$d.out" 2> "$t/$d.err"
   test ! -s "$t/$d.err"
   n=$(find "$t/$d/shop" -type f | wc -l)
   test "$n" -eq 25
   head -n 1 "$t/$d.out" > "$t/$d.first"
   printf 'Imported: 10 entities, 35 attributes, 12 relationships, 1 subject area(s) into %s\n' \
     "$t/$d/shop" > "$t/$d.want"
   cmp "$t/$d.first" "$t/$d.want"
   node packages/cli/dist/bin.js validate "$t/$d/shop" > /dev/null
   node packages/cli/dist/bin.js export ddl "$t/$d/shop" --dialect "$d" > "$t/$d.sql"
   cmp "$t/$d.sql" "$g/shop.$d.sql"
 done
 node packages/cli/dist/bin.js validate format/v0/examples/shop > /dev/null
 node -e "const d = require('./packages/core/package.json').dependencies; process.exit(JSON.stringify(Object.keys(d).sort()) === '[\"ajv\",\"yaml\"]' ? 0 : 1)"
 rm -rf "$t")
```

### "그대로인 것" 증명 (단계 0과 모든 단계)

기준 커밋에 있던 테스트 파일(`docs/handoff/ddl-import-prior-tests.list`의 148개. `.dbtest.ts` 둘 포함)과 `packages/core/src/testing/`의 도우미 가운데 아래 표에 없는 것이 작업 폴더와 색인 양쪽에서 기준 커밋과 바이트까지 같다. `changed`에는 그 단계까지 표에 든 경로를 모두 적는다(기준 커밋에 없는 경로를 적으면 실패한다). 리드가 `changed=()`로 적힌 그대로 돌려 종료 0이었다(7장).

```bash
(set -euo pipefail
 base=$(cat docs/handoff/ddl-import-base.txt)
 git rev-parse --verify --quiet "$base^{commit}" > /dev/null
 l=docs/handoff/ddl-import-prior-tests.list
 test -s "$l"
 t=$(mktemp -d)
 git ls-tree -r --name-only "$base" -- packages > "$t/tree"
 grep -E '\.(test|dbtest)\.ts$' "$t/tree" > "$t/list"
 diff "$l" "$t/list" > /dev/null
 grep -E '^packages/core/src/testing/' "$t/tree" > "$t/helpers"
 sort -u "$t/list" "$t/helpers" > "$t/all"
 changed=()   # 표의 경로를 그 단계까지 모두
 declare -A ok=()
 allowed=0
 for p in "${changed[@]}"; do
   git cat-file -e "$base:$p"
   if [ -z "${ok[$p]:-}" ]; then ok["$p"]=1; allowed=$((allowed + 1)); fi
 done
 mapfile -t all < "$t/all"
 rm -rf "$t"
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

목록이 기준 커밋의 것과 다르면(`diff`가 실패하면) 멈추고 알린다. 이 표는 FR-16의 표와 같아야 한다. 다르면 FR-16이 옳다.

| 고쳐도 되는 기존 파일(`changed`에 적는 경로) | 단계 | FR-16의 행과 고치는 것 |
| --- | --- | --- |
| `packages/cli/src/validate.test.ts` | 10 | 상수 `COMMANDS_USAGE`(26행)와 그것을 쓰는 "no arguments", "an unknown command" |
| `packages/cli/src/check-naming.test.ts` | 10 | 상수 `USAGE`(18행)와 그것을 쓰는 두 테스트 |
| `packages/cli/src/export-ddl.test.ts` | 10 | 상수 `COMMANDS_USAGE`(28행)와 그것을 쓰는 두 테스트. `USAGE`(27행)와 587~597행은 그대로 |
| `packages/cli/src/core-entry.test.ts` | 10 | 새 이름의 테스트를 더한다. 있던 단언은 그대로 |
| `packages/cli/src/bundle.test.ts` | 10 | `importDdl` 단계를 더한다. 있던 단언은 그대로 |

표의 파일에서도 적힌 것 밖의 단언은 바꾸지 않는다(리뷰가 `git diff <기준 해시> -- <파일>`로 본다). 단계 0~9와 11에서 더하는 경로는 없다. **표에 없는 기존 테스트를 고쳐야 통과한다면 멈추고 알린다**(`main.test.ts`, `source-guard.test.ts`, F06의 `ddl/*.test.ts`와 `testing/ddl/*.dbtest.ts` 포함).

### 시간 테스트

기준은 단계 0에서 잰 **108.06초**다(기준선 파일의 113.84초는 그 전에 잰 값이다). 아래는 어림이고, 단계 8(시간 테스트와 `unit`)과 단계 10(CLI)에서 재어 이 표와 결정 12를 잰 값으로 고쳐 적는다(리뷰 1회차 5).

| 파일 | 재는 것 | 한도 | `pnpm test`에 더하는 시간(어림) |
| --- | --- | --- | --- |
| `packages/core/src/ddl-import/import-large.perf.test.ts` | 2,000 테이블, 16 MiB, 방언마다 | 5,000 ms씩 | 어림 27.6초. **단계 8에서 잰 값 약 20.5초**(파일 혼자. 가장 빠른 값: 2,000 테이블 PostgreSQL 약 0.82~0.85초·MySQL 약 0.65~0.66초, 16 MiB PostgreSQL 약 0.59~0.62초·MySQL 약 0.80~0.85초. 글 만들기 포함) |
| `packages/core/src/ddl-import/import.perf.test.ts` | 363 테이블, 방언마다. 500과 1,000 테이블의 비, 방언마다 | 1,000 ms씩. 비 3 이하 | 어림 6초. **단계 8에서 잰 값 약 9.2초**(파일 혼자. 363 테이블 PostgreSQL 약 140~155 ms·MySQL 약 115~124 ms, 비 2.04~2.21. 글 만들기 포함) |
| `unit`의 새 테스트(임의 바이트 1,000개, 문장 1,001개, 대체 스키마의 왕복 넷과 `resync`) | 시간 단언 없음 | — | 약 4초 |
| `cli`의 자식 프로세스 테스트(`import-ddl`) | 시간 단언 없음 | — | 약 6~8초(사례 35개 남짓. 다른 파일과 함께 돈다). **단계 10에서 잰 값**: 파일 혼자 약 11.4초(사례 60개). 다른 파일과 함께 돌아 `pnpm test`가 141.53초(+33.5초)였다 |

합은 약 **43.6초**(CLI를 6초로 보면)에서 **45.6초**(8초로 보면)다: 27.6 + 6 + 4 + 6 = 43.6, 27.6 + 6 + 4 + 8 = 45.6. 그래서 `pnpm test`는 약 108초에서 약 152~154초가 된다. **단계 8에서 잰 값**: `pnpm test` 137.24초(108.06초에 +29.2초, 단계 7의 113.10초에 +24.1초). CLI를 6~8초로 보면 약 143~145초로 예산(약 163초) 안이다. **예산은 108초에 더해 55초까지다**(결정 12. 약 163초). 관문 셋을 방언마다 두고 준비 1회 뒤 5회를 재는 것은 그대로다(결정 7). 예산을 넘으면 겹치는 사례와 글을 만드는 준비를 줄이고(한도, 방언, 횟수는 낮추지 않는다) 그래도 넘으면 멈추고 알린다.

되풀이는 그 시간 테스트가 실행하는 코드를 고친 단계에서 돌린다: 단계 8, 12와 그 뒤 `ddl-import/`의 제품 코드를 고친 모든 커밋 전이다. **`import.perf.test.ts`는 15번, `import-large.perf.test.ts`는 5번이다.**

```bash
(set -euo pipefail
 f=packages/core/src/ddl-import/import.perf.test.ts   # 15번. import-large.perf.test.ts는 n=5
 n=15
 for ((i = 1; i <= n; i++)); do
   pnpm exec vitest run --project perf "$f" ||
     { echo "failed at run $i" >&2; exit 1; }
 done)
```

모두 통과해야 한다. 실패하면 한도를 올리거나 재시도를 더하지 않는다. 한도는 스펙의 것이다. 이 되풀이와 리뷰어의 전체 테스트를 같은 때 돌리지 않는다.

### AC별 확인 (단계 12)

실행한 명령과 결과는 7장 "단계 12"의 표에 적는다.

| AC | 명령 | 통과 조건 |
| --- | --- | --- |
| AC-01~AC-10, AC-13, AC-14 | 1장의 표가 적은 `describe` 이름마다 `pnpm exec vitest run --project unit -t '<이름>'` | 통과한 테스트가 1개 이상(0개가 돈 것은 통과가 아니다). AC-10은 "표의 행이 모두 있다"가 그 안에 있다 |
| AC-11 | `pnpm exec vitest run --project unit -t 'import ddl'`, "단계 10부터 더 보는 것" | 통과 1개 이상, 종료 0 |
| AC-12 | `docker compose -f docker-compose.test.yml up -d --wait`, `pnpm test:db`. PR의 작업 `db`(리드) | 종료 0, 파일 4개. 컨테이너를 내리면 0이 아니다 |
| AC-14 (시간) | 위의 시간 테스트 명령(15번, 5번) | 통과. 잰 값을 7장에 |
| AC-15 | 단계 관문(`stage=12`). 증명(`changed`에 표의 다섯). `pnpm exec vitest run --project unit packages/cli/src/core-entry.test.ts packages/cli/src/bundle.test.ts`. 아래 문서 확인. 12.3의 대조표 | 모두 종료 0이고 대조표의 칸이 모두 표시돼 있다 |
| AC-16 | 4장 "병합 전"의 2(환경 변수 셋을 준 `pnpm test` 전체, `ERDMAKER_PRIVATE_DDL_TABLES=363`)와 3 | 리드와 사용자가 닫는다 |

문서 확인(AC-15). 글로 판정할 수 있는 것만이다. 나머지는 12.3의 대조표가 증명이다. 옛 사용법 줄은 새 줄의 앞부분이라 "없다"로 볼 수 없으므로 새 줄의 수로 본다.

```bash
(set -euo pipefail
 infile() { grep -qF -- "$1" "$2"; }
 count() { local n; n=$(grep -cF -- "$1" "$2" || true); test "$n" -ge "$3"; }
 gone() { local s=0; grep -qF -- "$1" "$2" || s=$?; test "$s" -eq 1; }
 u='erdmaker export ddl <dir> --dialect <mysql|postgresql> | erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]'
 count "$u" CLAUDE.md 2
 infile "$u" docs/specs/core-model-io.md
 infile "$u" docs/specs/core-dictionary.md
 infile 'ddl-import.md' docs/specs/ddl-export.md
 infile 'importDdl' CLAUDE.md
 infile 'ERDMAKER_PRIVATE_DDL_TABLES' CLAUDE.md
 gone '| SQL 파서    | node-sql-parser' CLAUDE.md
 infile 'ddl-import.md' docs/planning.md
 infile 'ddl-import.md' docs/format-v0.md
 infile 'packages/core/src/testing/ddl-import/synthetic.ts' docs/stage1-backlog.md
 gone 'src/gen.js' docs/stage1-backlog.md
 pnpm exec prettier --check CLAUDE.md)
```

`docs/specs/ddl-export.md`의 사용법 줄은 표 안이라 `|`가 `\|`로 적혀 있다. 그래서 그 파일은 이 스펙을 가리키는지만 글로 보고 줄 자체는 대조표로 본다. `docs/` 아래의 문서는 `.prettierignore`에 있어 `pnpm lint`가 보지 않는다. 고친 줄이 그 문서의 다른 줄과 같은 꼴인지는 대조표를 읽으며 본다(문서 전체를 새로 포맷하지 않는다). PR 검사(`gh pr checks`의 `check`와 `db`)는 리드가 닫는다.

## 6. 위험과 참고

| # | 위험 | 가능성 | 대응 |
| --- | --- | --- | --- |
| 1 | **스펙의 규칙 가운데 구현으로 돈 것이 없다.** 분석의 임시 파서가 대부분을 돌렸지만 결정 50·51·53·54·55·57, FR-10의 문구와 "첫 토큰" 표, 세 오류, CLI, 생성기, `test:db`, 성능은 어디서도 돌지 않았다(스펙 7장) | 높음 | 구현자 규칙. 기대값이 틀리면 같은 조건을 검사하도록 고치고 7장에 적는다(조건을 낮추지 않는다). 규칙이 틀린 것이면 멈춘다. 독립 리뷰 여섯과 단계 11이 첫 실제 확인이다 |
| 2 | 스펙이 크다(본문 약 630행, 부록 약 450행). 구현자가 한 규칙의 예외를 놓친다 | 높음 | 단계마다 읽을 FR과 부록의 절을 적었다. 테스트를 AC의 문장마다 쓴다. 리뷰어가 스펙만 보고 기대값을 먼저 쓴다 |
| 3 | 단계 2가 크고(문법 전부) 뒤 단계가 모두 그 중간 표현에 기댄다 | 중간 | 중간 표현에 타입 글자·기본값의 글·키·FK를 **토큰의 자리와 함께** 싣는다(뒤 단계의 문제가 자리를 쓴다). 모양을 7장 "정한 세부"에 적는다. 뒤 단계에서 모양을 바꿔야 하면 바꾸되 앞 단계의 테스트는 고치지 않고 통과해야 한다(공개 결과만 본다. 결정 13) |
| 4 | 가져온 모델이 `validateModel`에 걸려 `internal`이 난다(특히 `R05`~`R07`) | 중간 | 단계 6의 사례(고리, 3단 사슬, 단일화)와 단계 9의 임의 바이트 1,000개. 걸리면 구현자 규칙 (3) |
| 5 | F04의 맞추기와 어긋난다(이주된 속성의 `physical.types`, `nullable`, 롤네임) | 중간 | 단계 6의 변이 (12)와 단계 9의 AC-13. F04의 코드는 고치지 않는다(스펙 7장) |
| 6 | 생성기의 상수와 기준 DDL의 견주기가 틀린 출력을 굳힌다 | 중간 | 상수는 부록 E의 조건 테스트와 "문제 0" 뒤에만 적는다(8.3). 기준 DDL은 부록 C의 수와 블록(스펙에서 옮긴 것)이 먼저다. 단계 11의 카탈로그가 마지막 확인이다 |
| 7 | 시간 테스트가 `pnpm test`를 약 108초에서 약 152~154초로 늘리고(어림), 겹친 실행에 흔들린다 | 중간 | 결정 7, 12. 큰 것을 따로 둔 파일. 단계 8과 10에서 재어 어림을 고친다. 혼자일 때 다시 돌려 판정한다. 예산(+55초)을 넘으면 알린다 |
| 8 | 덤프 표본에 환경의 흔적이 든다(호스트 이름, 날짜, `\restrict`의 글) | 낮음 | 내용은 공개 예제에서 온다. 관문의 `git grep --untracked`가 커밋 전에도 경로를 본다. `mysqldump`의 머리말과 끝 줄은 주석이라 결과에 닿지 않는다. 다시 뜨면 바이트가 달라지므로 한 번 커밋한 뒤에는 고치지 않는다 |
| 9 | `fixtures/README.md`와 `.sql`이 `prettier --check .`나 ESLint에 걸린다 | 낮음 | 단계 9의 `pnpm lint`. README는 `pnpm format`의 꼴로 둔다. `.sql`이 걸리면 바이트를 바꾸지 말고 알린다(F06의 기준 파일은 걸리지 않았다) |
| 10 | 비공개 스키마의 정보가 저장소에 새어 든다 | 낮음 | 2장 "제약". 테스트가 수만 찍는다. AC-16의 기록은 리드가 수만 적는다 |
| 11 | 5장에서 리뷰 1회차로 더한 줄(추적되지 않는 파일의 확인, `git grep --untracked`, 경로 정규식의 자기 시험)은 리드가 빌드 줄을 뺀 판으로만 돌렸고(통과 0, 오염 사례 1), "단계 10부터 더 보는 것", "문서 확인"은 아직 돌지 않았다. 리뷰 전의 단계 관문과 증명은 리드가 그대로 돌려 통과했다(7장) | 낮음 | 단계 0.1의 다시 돌리기와 0.2의 추적되지 않는 파일 시험이 더한 줄을 처음 돌린다. 적힌 그대로 돌지 않으면 고치지 말고 알린다 |
| 12 | 363 테이블의 글을 DB에 한 번에 넣는 시간이 `testTimeout`을 넘는다 | 낮음 | 단계 11에서 잰다. 설정은 고치지 않는다(FR-16). 넘으면 알린다 |
| 13 | F06이 거부하는 모델(결정 33)의 `code`가 스펙 8장의 말과 다르다. 그 행들은 "규칙"이다(돌려 보지 않았다) | 중간 | 단계 9.4가 처음 돌린다. 다르면 구현자 규칙 (1)이다. F06의 코드는 고치지 않는다 |

**구현할 때 참고**: 헷갈리기 쉬운 것. PostgreSQL은 인용하지 않은 이름을 접고 MySQL은 그대로 두되 견줄 때만 접는다. `physical.types`는 "F06이 낼 철자가 입력과 다를 때만"이다(언제나가 아니다). NULL 여부의 (다)는 **입력에 적힌** 타입 글자로 본다(serial 되돌리기와 자동 증가 떼기 전). 키의 컬럼은 **글이 끝났을 때의** 컬럼에서, `ALTER TABLE`·`CREATE INDEX`·`COMMENT ON`의 테이블은 **그 문장까지의** 테이블에서, FK의 부모는 **글이 끝난 뒤에** 찾는다. `unknown-table`·`duplicate-table` 문장은 `imported`에 세고 그 문장의 다른 문제를 내지 않는다. 버리는 키는 문제 하나이고 그 옵션 경고는 없다. 조용히 버린 FK 인덱스의 옵션 경고도 없다. MySQL `UNIQUE`의 이름은 인덱스 이름이 먼저이고 FK는 `CONSTRAINT`의 이름뿐이다. `EXCLUDE`는 PostgreSQL에서 다음 토큰이 `USING`이나 `(`일 때만 제약이다. Windows 예약 이름은 **24개**이고 파일이 되는 것(엔터티, 관계, 주제영역)에만 걸린다(속성과 키는 쓴다). 문구의 인용은 50 **코드 포인트**, 입력의 한도는 **UTF-16 코드 단위**, `column`도 코드 단위다. `-0`은 `0`이다. 기준 DDL의 바이트와 견줄 때는 `{ modelId: 'shop' }`이다. 왕복은 **내보내기에 오류가 없을 때의** 약속이다(결정 33): 가져온 모델이 언제나 내보내지는 것은 아니다. CLI의 종료 0은 "모델을 썼다"이고 읽지 못한 문장과 상관없다. 테스트 도우미는 `src/testing/`에만 두고 상대 경로 가져오기에 `.js`를 쓴다.

## 7. 구현 기록

(구현하면서 적는다. 이 절의 변경은 각 단계의 커밋에 넣는다)

### 기준선과 단계별 수

(단계 0의 결과: 관문과 증명의 종료 상태, 스크립트를 고쳤는지. 단계마다 `pnpm test`의 파일 수, 통과 수, 건너뜀 수, 시간과 5장의 하한)

- **단계 0.1 (리드가 2026-11-30에 돌렸다. 계획 커밋 `d15e0ee`의 5장 그대로)**: 브랜치는 `feature/ddl-import`다(계획을 쓸 때 본 다른 브랜치 이름은 낡은 스냅숏이었다). 단계 관문(`stage=0`)과 "그대로인 것" 증명(`changed=()`)을 적힌 그대로 돌려 **둘 다 종료 0**. `pnpm test` 끝 줄: **146파일, 3282 통과, 2 건너뜀, 108.06초**(기준선 파일의 113.84초는 그 전에 잰 값이다. 수는 같다). 스크립트는 고치지 않고 돌렸다.
- **계획 리뷰 1회차 뒤에 관문에 더한 것**(리드가 빌드·테스트 줄을 뺀 판으로 돌렸다: 깨끗한 트리 0, 두 오염 사례 각 1. 전체 관문은 구현자가 단계 0.1에서 다시 돌려 여기에 적는다): `kept` 아래의 추적되지 않는 파일 확인, `git grep --untracked`, 경로 정규식 `[A-Za-z]:\\`와 그 자기 시험(걸리는 두 줄, 걸리지 않는 세 줄). 앞 판의 Windows 경로 무늬(역슬래시 넷)는 `C:\Users\x`를 놓쳤다(리드가 확인했다).
- **단계 0.1 다시 돌리기 (구현자, 2026-11-30. 계획 커밋 `3661c9b`의 5장 그대로)**: 5장의 두 스크립트를 계획 파일에서 줄 그대로 떼어 `bash`로 돌렸다(고치지 않았다). 단계 관문(`stage=0`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **146파일, 3282 통과, 2 건너뜀, 109.44초**(기준선과 수가 정확히 같다). 리뷰 1회차로 더한 세 줄(추적되지 않는 파일, `git grep --untracked`, 경로 정규식의 자기 시험)이 전체 관문 안에서 처음 돌아 통과했다.
- **단계 0.2**: 증명이 헛돌지 않는다: 목록의 첫 파일(`packages/cli/src/bundle.test.ts`)에 한 줄을 더하면 종료 1, `changed`에 기준 커밋에 없는 경로(`packages/core/src/ddl-import/nope.test.ts`)를 적으면 종료 128(`git cat-file -e`). 관문: `packages/core/src/ddl/`에 추적되지 않는 빈 파일 하나를 두면 빌드·테스트·린트·`validate:format`을 지난 뒤 종료 1. 모두 되돌렸고 되돌린 뒤 증명은 다시 0이다.
- **단계 0.3**: "문서 확인"의 줄을 도우미와 함께 한 줄씩 돌리면 글을 보는 11줄(`count` 하나, `infile` 여덟, `gone` 둘)이 모두 종료 1이다(새 사용법 줄과 새 이름이 아직 없고, `gone`의 두 글이 아직 있다). 마지막 `prettier --check CLAUDE.md`는 0. 스크립트 전체는 첫 `count`에서 종료 1. `packages/core/package.json`의 `dependencies`는 `ajv`, `yaml` 둘이다.
- **단계 1 (2026-11-30)**: 단계 관문(`stage=1`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **149파일, 3650 통과, 2 건너뜀, 118.82초**(하한 149·3359·2). 새 파일의 테스트 수(JSON 보고서): `arguments.test.ts` **43**(하한 12), `lexer.test.ts` **271**(하한 45), `statements.test.ts` **54**(하한 20). 새 세 파일은 함께 약 0.6초다(한도 바로 아래의 64 Mi 글 둘이 0.25초씩). 108.06초에서 늘어난 10초 남짓은 시간 테스트의 흔들림이다(기준선 파일의 같은 나무가 113.84초였다). 처음 돌린 관문은 종료 1이었다: `lexer.test.ts`가 토큰을 `<kind>:<글>`로 보여 `symbol:\\`·`line:\\connect` 같은 줄이 경로 무늬 `[A-Za-z]:\\`에 걸렸다. 관문은 고치지 않고 테스트의 표시를 `<kind> <글>`로 바꿨다.

- **단계 2 (2026-11-30)**: 단계 관문(`stage=2`) **종료 0**, 증명(`changed=()`) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`만 `stage=2`로 바꿔 돌렸다. `pnpm test` 끝 줄: **152파일, 4100 통과, 2 건너뜀, 118.06초**(하한 152·3465·2. R2의 테스트를 더하기 전의 첫 실행은 4099 통과, 112.60초). 새 파일의 테스트 수(JSON 보고서): `grammar.test.ts` **272**(하한 60), `tables.test.ts` **72**(하한 30), `ids.test.ts` **82**(하한 6), `statements.test.ts` 54 → **78**(+24, 하한 +10). `-t '테이블과 이름'`이 154개 돈다(`tables.test.ts`와 `ids.test.ts`의 `describe`). `ddl-import/`의 테스트 여섯 파일은 함께 약 1.1초다.
- **단계 3 (2026-12-01)**: 단계 관문(`stage=3`) **종료 0**, 증명(`changed=()`) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`만 `stage=3`으로 바꿔 돌렸다. `pnpm test` 끝 줄: **153파일, 4368 통과, 2 건너뜀, 121.94초**(하한 153·3537·2). 새 파일의 테스트 수(JSON 보고서): `types.test.ts` **248**(하한 72). `-t '타입'`은 `types.test.ts`의 `describe`가 돈다. `ddl-import/`의 테스트 일곱 파일은 함께 1,086개다.
- **단계 4 (2026-12-01)**: 단계 관문(`stage=4`) **종료 0**, 증명(`changed=()`) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`만 `stage=4`로 바꿔 돌렸다. `pnpm test` 끝 줄: **154파일, 4569 통과, 2 건너뜀, 107.07초**(하한 154·3599·2). 새 파일과 늘어난 수(JSON 보고서): `defaults.test.ts` **188**(하한 55), `statements.test.ts` 78 → **79**(+1, 하한 +1), `types.test.ts` 248 → **260**(+12, 하한 +6). `-t '기본값'`이 222개, `-t '렉서와 문장'`이 642개 돈다. `ddl-import/`의 테스트 여덟 파일은 함께 1,287개다.
- **단계 5 (2026-12-01)**: 단계 관문(`stage=5`) **종료 0**, 증명(`changed=()`) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`만 `stage=5`로 바꿔 돌렸다. `pnpm test` 끝 줄: **155파일, 4842 통과, 2 건너뜀, 115.59초**(하한 155·3662·2). 새 파일과 늘어난 수(JSON 보고서): `keys.test.ts` **130**(하한 55), `tables.test.ts` 79 → **85**(+6, 하한 +2), `types.test.ts` 297 → **312**(+15, 하한 +6). `ddl-import/`의 테스트 아홉 파일은 함께 1,560개다.
- **단계 6 (2026-12-01)**: 단계 관문(`stage=6`) **종료 0**, 증명(`changed=()`) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`만 `stage=6`으로 바꿔 돌렸다. `pnpm test` 끝 줄: **156파일, 4992 통과, 2 건너뜀, 106.78초**(하한 156·3730·2). 새 파일과 늘어난 수(JSON 보고서): `foreign-keys.test.ts` **123**(하한 50), `keys.test.ts` 130 → **140**(+10, 하한 +6), `types.test.ts` 312 → **329**(+17, 하한 +12. 단계 5 리뷰 대응 전의 수다). `-t 'FK와 관계'` 123개, `-t '키와 ID'` 140개, `-t '타입'` 329개가 돈다. `ddl-import/`의 테스트 열 파일은 함께 1,710개다.
- **단계 7 (2026-12-01)**: 단계 관문(`stage=7`) **종료 0**, 증명(`changed=()`) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`만 `stage=7`로 바꿔 돌렸다. `pnpm test` 끝 줄: **158파일, 5089 통과, 2 건너뜀, 113.10초**(하한 158·3766·2). 새 파일의 테스트 수(JSON 보고서): `areas.test.ts` **40**(하한 24), `golden.test.ts` **31**(하한 12). `-t '기준 DDL 가져오기'`가 74개 돈다(`golden.test.ts`와 `arguments.test.ts`의 두 `describe`). `ddl-import/`의 테스트 열두 파일은 함께 1,807개다. 처음 돌린 관문은 두 번 멈췄다: `import.ts`의 타입(`Model['manifest']`가 없을 수 있다)과 테스트 타입 검사(`manifest!`), 그다음 `areas.test.ts`의 글 `targets:\n`이 경로 무늬 `[A-Za-z]:\\`에 걸렸다(줄 배열을 `join`하는 꼴로 바꿨다. 관문은 고치지 않았다).

- **단계 8 (2026-12-01)**: 단계 관문(`stage=8`) **종료 0**, 증명(`changed=()`) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`만 `stage=8`로 바꿔 돌렸다. `pnpm test` 끝 줄: **161파일, 5171 통과, 2 건너뜀, 137.24초**(하한 161·3800·2). 새 파일의 테스트 수: `synthetic.test.ts` **66**(하한 24), `import.perf.test.ts` **4**, `import-large.perf.test.ts` **4**, `areas.test.ts` 40 → **48**(+8, 하한 +2). `-t '대체 스키마'`가 66개, `-t '스키마와 주제영역'`이 48개 돈다. 시간 테스트 되풀이(5장): `import.perf.test.ts` 15번, `import-large.perf.test.ts` 5번 모두 통과(잰 값은 "시간").

- **단계 9 (2026-12-01)**: 단계 관문(`stage=9`) **종료 0**, 증명(`changed=()`) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`만 `stage=9`로 바꿔 돌렸다. `pnpm test` 끝 줄: **164파일 통과·1 건너뜀(165), 5423 통과, 3 건너뜀, 143.47초**(하한 165·3906·3. 건너뛴 파일과 셋째 건너뜀은 `ERDMAKER_PRIVATE_DDL` 없이 도는 `private.test.ts`). 첫 관문은 `roundtrip.test.ts`의 쓰지 않는 구조 분해 변수 둘(`_schemas`, `_schema`)로 `pnpm lint`에서 종료 1이었고(그때 `pnpm test`는 같은 수에 166.76초. 바로 앞에 변이 실행을 돌린 뒤였다), 복사 뒤 `delete`로 고쳐 다시 돌린 것이 위의 값이다. 새 파일의 테스트 수(JSON 보고서): `issues.test.ts` **194**(하한 80), `roundtrip.test.ts` **27**(하한 20. "내보내기가 거부하는 모델" **7**, 하한 5), `editor.test.ts` **11**(하한 6), `private.test.ts` **1**(건너뜀). `lexer.test.ts` 292 → 294(아래 "멈추고 물은 것"의 구조 테스트). `-t '문제와 낯선 입력'`, `-t '왕복'`, `-t '편집기와의 맞음'`이 각각 돈다(194, 27, 11). 제품 코드(`ddl-import/` 아래의 `.ts`)는 고치지 않아 시간 테스트의 되풀이는 돌리지 않았다(관문의 `pnpm test` 안에서 두 파일이 통과했다).

- **단계 10 (2026-12-01)**: 단계 관문(`stage=10`) **종료 0**, 증명(`changed`에 5장 표의 다섯 파일) **종료 0**, "단계 10부터 더 보는 것" **종료 0**. 세 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`을 `stage=10`으로, `changed=()`를 다섯 경로로만 바꿔 돌렸다. `pnpm test` 끝 줄: **165파일 통과·1 건너뜀(166), 5496 통과, 3 건너뜀, 141.53초**(하한 166·3942·3). 테스트 수(JSON 보고서): `import-ddl.test.ts` **60**(하한 35), `core-entry.test.ts` 6 → **7**(+1, 하한 +1), `bundle.test.ts` 4(있던 테스트에 단계를 더했다), `validate.test.ts` 22·`check-naming.test.ts` 24·`export-ddl.test.ts` 59(상수 한 줄씩만 바꿨다), `main.test.ts` 25(고치지 않았다). `-t 'import ddl'`이 60개 돈다. 테스트를 먼저 써서 구현 전에 돌렸다: `cli`의 205개 가운데 67개 실패(새 파일의 60개 가운데 59개. 통과한 하나는 `validate`의 인자 수 사용법이다. 그리고 사용법 줄 여섯, `core-entry`의 새 테스트, 번들).

- **단계 11 (2026-12-01)**: 단계 관문(`stage=11`) **종료 0**, 증명(`changed`에 5장 표의 다섯 파일) **종료 0**. 두 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`을 `stage=11`로, `changed=()`를 다섯 경로로만 바꿔 돌렸다. `pnpm test` 끝 줄: **165파일 통과·1 건너뜀(166), 5496 통과, 3 건너뜀, 142.17초**(하한 166·3942·3. 단계 10과 같은 수이고 관문의 출력에 `.dbtest`가 없다). `pnpm test:db`: **4파일, 34 통과**(F06의 둘 24개 그대로 + `postgresql.dbtest.ts` 4 + `mysql.dbtest.ts` 6, 하한 새 8), 잇달아 세 번 종료 0. 세 실행의 장부가 만든 데이터베이스 18개(실행마다 PostgreSQL 2, MySQL 4)가 끝에 하나도 남지 않았다. 카탈로그의 수(= 가져오기의 `counts` = 내보내기의 `counts`, 두 방언 같음): 대체 스키마 테이블 363·컬럼 4,041·PK 363·UNIQUE 42·FK 478, 덤프 표본 10·35·10·3·12, 손으로 쓴 글 PostgreSQL 2·7·2·1·1, MySQL 5·14·3·3·2. DB가 거부한 글은 없다. 컨테이너는 다른 리뷰어가 쓰고 있어 내리지 않았다(`down -v`를 하지 않았다).
- **단계 10 리뷰 대응 (2026-12-01)**: 단계 관문(`stage=11`) **종료 0**, 증명(같은 다섯 파일) **종료 0**. `pnpm test` 끝 줄: **165파일 통과·1 건너뜀(166), 5502 통과, 3 건너뜀, 141.67초**(+6, `import-ddl.test.ts` 60 → 66).
- **단계 11 리뷰 대응 (2026-12-01)**: 단계 관문(`stage=11`) **종료 0**, 증명(같은 다섯 파일) **종료 0**. `pnpm test` 끝 줄: **165파일 통과·1 건너뜀(166), 5502 통과, 3 건너뜀, 142.36초**(단계 10 리뷰 대응과 같은 수. 관문의 출력에 `.dbtest`가 없다). `pnpm test:db`: **4파일, 38 통과**(34에 +4: 방언마다 테스트 5의 두 행), 종료 0.

- **단계 12 (2026-12-01)**: 단계 관문(`stage=12`) **종료 0**, 증명(`changed`에 5장 표의 다섯 파일) **종료 0**, "단계 10부터 더 보는 것" **종료 0**, "문서 확인" **종료 0**. 다섯 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`을 `stage=12`로, `changed=()`를 다섯 경로로만 바꿔 돌렸다(시간 되풀이는 `f`와 `n`만). `pnpm test` 끝 줄: **165파일 통과·1 건너뜀(166), 5502 통과, 3 건너뜀, 142.34초**(하한 166·3942·3. 단계 11 리뷰 대응과 같은 수). 문서만 고친 단계다(제품 코드와 테스트는 그대로). 관문은 `CLAUDE.md`의 시간 두 값과 비공개 스키마 줄을 적기 전에 돌렸고, 그 뒤 "문서 확인"의 `prettier --check CLAUDE.md`가 다시 통과했다.

### 정한 세부

(중간 표현의 모양, 파일 이름이 결정 1과 달라진 곳, 단계 1의 임시 동작, `test:db`에서 데이터베이스를 비우는 법, 손으로 쓴 글의 목록, 단계 9.4에서 F06 스펙에서 옮긴 `code`)

**단계 1**

- **모듈**: `types.ts`(공개할 타입. `DdlImportCounts`를 더 두었다), `lexer.ts`(클래스 `Lexer`: `next()`가 지금 문장의 토큰을 하나씩 주고 문장 끝에서 `undefined`이며 `stop`이 까닭(`end`, `eof`, `unterminated`와 무엇·자리)이다. `skipCopyData()`), `statements.ts`(`splitStatements` 생성기와 분류기. 문장마다 `read`(읽는 문장의 종류 여덟과 토큰 전부), `ignored`, `unsupported`(표시, 자리, 기억할 이름), `unparsed`(이유, 자리)), `issues.ts`(`quote`, 정렬, 줄 시작 표와 이분 탐색의 `LineIndex`), `import.ts`. 결정 1의 이름 그대로다.
- **토큰**: 종류는 `word`, `quoted`(인용된 식별자), `string`(글 리터럴·`E'…'`·달러 인용), `number`, `symbol`, 그리고 한 줄 문장인 `line`(psql 메타 명령, MySQL `DELIMITER` 줄). 토큰은 시작·끝(BOM을 뗀 글의 코드 단위 자리), 원문, 값(`quoted`의 이름, `string`의 값. 풀지 못한 `E'…'`는 값이 없다)을 든다.
- **토큰을 모으지 않는다**(FR-02, FR-15): 분류기는 문장의 앞 토큰을 필요한 만큼만 당겨 두고 나머지는 읽고 버린다(`COPY`를 보려고 마지막 두 토큰만 기억한다). 토큰 전부를 배열로 드는 것은 읽는 문장과, 판정에 문장 전체가 드는 `CREATE TABLE … (…)`·`ALTER TABLE`뿐이고 그 배열은 다음 문장 전에 놓는다.
- **MySQL의 끝 글**: 따옴표·주석 밖의 어느 자리에서든 끝 글과 같으면 문장이 끝난다(낱말과 수의 안에서도. `END$$`). 공백·주석을 건너뛴 뒤에 본다. `DELIMITER` 줄의 나머지는 F06의 `trimSpaces`(공백 글자 여섯)로 뗀다.
- **닫히지 않은 것과 조건부 주석**: 글 끝에서 조건부 주석이 열려 있으면 그 안에서 닫히지 않은 따옴표가 있어도 문제는 그 `/*!`의 자리 하나다(FR-02의 "자리가 가장 앞인 것". D-06).
- **`COPY` 데이터**: `;` 뒤 그 줄의 나머지는 데이터이고, 끝 줄은 그다음 줄부터 본다.
- **분류의 세부**: `ALTER [COLUMN] <c>`의 낱말 `COLUMN`은 있으면 언제나 키워드로 먹는다(PostgreSQL의 문법과 같다). `ALTER TABLE`의 `ONLY`도 있으면 먹는다. `ALTER TABLE`의 이름을 읽지 못하면 읽는 문장이다(조용한 동작뿐인지 알 수 없다). `[OR REPLACE]`와 `[IF NOT EXISTS]`·`[IF EXISTS]`는 그 낱말들이 모두 있을 때만 건너뛴다.
- **옵션 읽기**: `TypeError`의 1~3행을 본 뒤 세 옵션을 순서대로 한 번씩 읽고 4~6행을 본다(앞 옵션이 틀려도 세 옵션을 모두 읽는다).
- **인용**: `issues.ts`의 `quote`가 `ddl/text.ts`의 `cite`를 가져다 쓴다(`ddl/`은 고치지 않았다).
- **단계 1의 임시 동작**: 읽는 문장은 `import.ts`의 `readStatement` 한 곳으로 가서 `imported`에 세기만 하고 아무것도 바꾸지 않는다. 그래서 단계 1에서는 어떤 글도 `no-tables`로 끝난다. 이 동작을 단언하는 테스트는 없다.

**단계 2**

- **모듈**: 결정 1의 이름에서 `cursor.ts`(커서, 이름과 한정이름, 괄호, 쉼표로 나누기, FR-02의 값 문제를 모으는 `Reading`)와 `build/entities.ts`(걸음 1·8·12: 테이블 순서, MySQL 스키마 철자, 엔터티·속성 ID, 논리명, 적힌 `NOT NULL`)를 더했다. `parser.ts`는 문장 여덟의 문법과 `ALTER TABLE`의 동작, `column.ts`는 컬럼 정의·기본값·테이블 제약·키 요소·참조·꼬리·테이블 옵션·`create-index`, `tables.ts`는 중간 표현(`Catalog`: 테이블, 지금 스키마, 가져오지 않은 이름, 시퀀스의 주인)과 문장의 적용, `ids.ts`는 이름 공간(`IdNamespace`)과 예약 이름 24개, `build/names.ts`는 논리명이다.
- **읽지 못한 까닭의 선택**(FR-02): 문법 오류는 던지고, 쓸 수 없는 글자·빈 이름·풀지 못한 이스케이프는 문장을 읽는 동안 모은다. 끝에 그 가운데 자리가 가장 앞인 것 하나를 내고, 자리가 같으면 문법의 것이다. 문법 오류 뒤의 토큰은 보지 않는다(그 자리들은 어차피 뒤다). 기본값은 끊긴 식·`()`·이어 쓴 리터럴·닫히지 않은 `CASE`를 모두 본 뒤 가장 앞의 것을 낸다.
- **"문법이 받지 못한 첫 토큰"**: 문법에 맞는 앞부분을 이어 갈 수 없게 되는 첫 토큰이다. 그래서 `CREATE TABLE a.b.c.d (x int)`는 셋째 `.`(`unexpected "."`), `a. (x int)`는 `(`, `COMMENT ON COLUMN`의 다섯 조각은 넷째 `.`, `COMMENT ON COLUMN a IS …`는 `IS`다(D-06 3, 리드가 받았다). 요소나 동작 안에서 토큰이 모자라면 그 뒤의 `,`·`)`, 문장이 끝났으면 마지막 토큰과 `unexpected end of statement`다.
- **중간 표현**: 테이블은 스키마, 처음 적힌 이름, 만든 차례, 컬럼, 주석, 적힌 키(`KeyDef`: 종류, 이름, 첫 토큰, 요소와 그 옵션, 옵션, `WHERE`, FULLTEXT·SPATIAL), 적힌 FK(`ForeignKeyDef`: 이름, 첫 토큰, 컬럼, 부모의 한정이름, 부모 컬럼, 동작, 옵션, 그 문장 때의 지금 스키마 목록)를 든다. 컬럼은 처음 적힌 이름, 지금의 정의(타입 토큰, 기본값 토큰), `NOT NULL`의 (가), 주석, `ADD GENERATED`의 낱말들을 든다. 키·FK의 옵션 경고와 버리기는 단계 5·6이 이것으로 낸다. 시퀀스의 주인은 `(스키마, 이름)`을 글자 그대로 견준 맵이다.
- **문장의 경고**: 한 문장의 경고(`constraint-ignored`, 테이블·컬럼의 `option-ignored`)는 문장을 다 읽고 적용할 때 낸다. 그래서 `duplicate-table`·`unknown-table`로 끝난 문장과 `duplicate-column`으로 버린 컬럼의 것은 나지 않는다(D-06 Q6).
- **`<t>`와 `<c>`**: 찾은 테이블과 컬럼은 정의된 철자다(D-06 Q3). 테이블의 스키마는 그 테이블이 만들어질 때 적용된 철자다(MySQL에서 결정 54의 철자 하나로 맞추는 것은 모델의 일이다). 찾지 못한 컬럼은 적힌 이름을 접은 것이다.
- **키 요소**: `이름 {ASC | DESC | NULLS 낱말 | COLLATE 한정이름 | 한정이름}`에 맞으면 이름 요소이고(MySQL의 `이름(수)` 뒤에도 그 꾸밈이 올 수 있다), 아니면 식이다. 식 요소의 토큰은 보지 않는다(빈 이름도 보지 않는다). 키의 꼬리, 참조의 `MATCH`·`INITIALLY` 뒤 낱말은 너그럽게 읽는다(리드가 받았다).
- **그 밖의 작은 것**(리드가 받았다): 닫히지 않은 `CASE`가 여럿이면 가장 바깥 것. MySQL의 `NOT DEFERRABLE`의 `NOT`은 타입토큰. `ALTER COLUMN c SET NOT NULL foo`와 `DROP DEFAULT x`는 남은 토큰에서 문법 오류. 그리고 내가 정한 것: 컬럼절의 `CONSTRAINT`는 이름이 꼭 있고 바로 뒤가 `NOT NULL`·`NULL`·`PRIMARY`·`UNIQUE`·`REFERENCES`·`CHECK`가 아니면 그 토큰에서 문법 오류다. 테이블 제약의 `CONSTRAINT` 바로 뒤가 `PRIMARY`·`UNIQUE`·`FOREIGN`·`CHECK`·(PostgreSQL) `EXCLUDE`이면 이름 없는 것이다. `CREATE INDEX`의 이름은 다음 낱말이 `ON`(MySQL은 `USING`도)이 아니면 있다. `OWNED BY NONE`은 `NONE`이 마지막 토큰일 때만이다. 컬럼 정의와 기본값에서 깊이 0의 닫는 괄호는 문법 오류다. `MODIFY`는 `ADD GENERATED`로 붙인 낱말도 지운다.
- **`SET search_path = U&'a'`**: `U`는 받는 항목(낱말)이라 받지 못한 첫 토큰은 `&`다(리드가 받았다. 아래).
- **모델**: 이 단계의 모델은 `model.yaml`(`formatVersion`, `id`, `name`, `targets`)과 엔터티뿐이다. 속성은 `id`, `name`, `nameSource`, 적힌 `NOT NULL`의 `nullable: false`, `physical.name`만 갖는다. 엔터티 목록은 엔터티 ID 순이다.
- **테스트 글의 꼴**: 자리는 한 줄 글에서 표식 글자의 n번째 자리로 센다(`grammar.test.ts`의 `at`·`within`, `tables.test.ts`의 `at`은 표식 안의 `^`가 자리다). 뒤 단계가 채우는 필드(`type`, `default`, 키, 관계, 영역)는 단언하지 않는다: 문제 목록 전체를 견주는 사례는 키·FK·타입 경고가 날 수 없는 글만 쓰고, 그 밖은 `unparsed-statement`만 견준다.

**단계 3**

- **모듈**: 결정 1의 이름 그대로다. `type-table.ts`(부록 B의 두 표와 2~5: 정리한 글에서 논리 타입과 철자), `build/types.ts`(타입 글자의 조각 `TypePiece`: 토큰의 종류·원문·앞 토큰에 붙었는지. FR-05의 잇기, 부록 B.1의 정리, 걸음 10의 자기 글자 규칙), `build/nullability.ts`(FR-04의 (다)), `build/serial.ts`(걸음 3의 `SERIAL` 바꾸기와 걸음 5의 되돌리기). `tables.ts`의 `find`를 공개해 지금 스키마 목록을 받게 했고 시퀀스 이름의 키를 `sequenceKeyOf` 하나로 모았다.
- **차례**: `import.ts`가 남은 테이블의 컬럼마다 입력의 타입 글자(타입토큰 뒤에 `ADD GENERATED`의 낱말)를 만들고, 걸음 3(MySQL)과 걸음 4((가)와 (다). (나)는 단계 5)를 한 뒤 걸음 5(PostgreSQL), 걸음 8(`buildEntities`가 (가)·(다)의 `nullable: false`를 적는다), 걸음 10(FK가 아직 없어 모든 컬럼이 자기 글자 규칙) 순서로 한다. 컬럼마다의 중간 값 `Typing`은 지금의 타입 조각, (가), `nullable: false`, 마지막 정의가 `SERIAL`인지(단계 5가 쓴다), 되돌렸는지(`restored`: 단계 4가 기본값을 버리는 표시)를 든다.
- **정리는 컬럼의 토큰으로 한다**(D-06): 이은 글을 렉서로 다시 나누지 않고 그 컬럼의 토큰을 그대로 쓴다(붙어 있었는지는 토큰의 자리로 안다). `ADD GENERATED`의 낱말과 `SERIAL`을 바꾼 낱말은 앞과 떨어진 낱말 조각이다. 다시 나누면 MySQL의 타입 이름 `delimiter` 같은 글이 문장 첫 자리의 규칙을 탄다.
- **이름 바로 뒤의 괄호가 매개변수 꼴이 아니면**(PostgreSQL `numeric(10,-2)` 등) 매개변수가 아니라 나머지다: 논리 타입은 이름의 것(매개변수 없음), 날것을 지킨다(D-06). 매개변수가 하나뿐인 칸(`n`, `n1`, `p`, `너비`)에 수 둘, `없음`에 수가 있으면 받지 않는 매개변수다. MySQL `double`은 수 없음이나 둘만 받는다. 안전한 정수인지는 `scale`에도 본다(아니면 형식이 받지 않는다).
- **(다)의 "첫 낱말"**은 괄호 깊이 0의 첫 낱말 토큰이다(D-06). MySQL `SERIAL` 바꾸기는 스펙대로 첫 토큰이다.
- **` with time zone`·` without time zone`**도 이름처럼 뒤에 낱말 글자가 붙으면 아니다(D-06. `timestamp with time zonex`는 `timestamp`와 나머지).
- **타입 없는 컬럼의 `ADD GENERATED`**(D-06 Q1): 앞에 공백 없이 그 낱말들이 타입 글자다. **serial 되돌리기의 (4)**(D-06 Q2): 같은 시퀀스를 쓰는 컬럼은 남은 테이블의 컬럼의 마지막 기본값으로 센다(`DROP DEFAULT`·`SET DEFAULT`로 바뀐 것, 지운 테이블의 것은 세지 않는다). 둘 다 테스트가 있다.
- **serial 되돌리기의 (2)**는 이 단계에서 (가)만 본다. (나)(가져온 PK)는 단계 5에서 더한다. 그래서 이 단계의 테스트는 `NOT NULL`이 적힌 컬럼만 쓴다.
- **테스트 글의 꼴**: `types.test.ts`는 `type`, `physical.types`, `nullable`과 그 단계의 `unsupported-alter`만 본다. `default`와 키는 보지 않는다. 기대값은 부록 B의 표와 AC-05의 글에서 옮겼다.

**단계 4**

- **모듈**: `build/defaults.ts`(걸음 11의 `defaultOf`, FR-06의 수 읽기 `readNumber`). `column.ts`의 MySQL 괄호 벗기기(`unwrapDefault`)와 "리터럴 하나 또는 PostgreSQL의 캐스트뿐"(`literalOnly`)을 FR-02의 값 검사(단계 2)와 FR-06이 함께 쓴다. 그래서 "4행의 꼴"이 두 곳에서 같다. `tables.ts`의 `labelOf`를 내보냈다. `import.ts`는 걸음 10 뒤에 걸음 11을 둔다.
- **MySQL의 괄호**: 벗기는 괄호는 단계 2의 값 검사와 같이 `(`와 `[`다(D-06의 괄호 깊이). MySQL에는 `[`가 없어 결과는 `(`뿐이다.
- **3행의 "붙은"**: 부호와 수 토큰 사이에 아무것도 없을 때다(토큰의 자리로 본다). `DEFAULT - 5`는 식 `- 5`다. 렉서가 `5.`를 수 `5`와 기호 `.`로 나누므로(부록 A.1) `DEFAULT 5.`는 끊긴 식이다. 수 읽기의 정리 예(`5.`, `+0.`)는 글 리터럴(`'5.'`)로 닿는다.
- **TEXT 계열의 "첫 낱말"**: 끝난 `physical.types.mysql`의 맨 앞에서 `[A-Za-z0-9_$]`가 이어진 글을 ASCII 소문자로 한 것이다(그 글을 렉서로 다시 나누지 않는다. 단계 3의 D-06과 같다).
- **`sequence-not-imported`**: 되돌리지 않은 컬럼의 기본값이 식이고 그 글이 ASCII 대소문자를 무시해 `nextval(`로 시작하면 낸다. PostgreSQL은 괄호를 벗기지 않으므로 식의 글이 FR-05의 이은 글이다. 자리는 그 컬럼 정의의 이름 토큰, `<t>`는 테이블이 만들어질 때의 철자(D-06), `<c>`는 정의된 철자다.
- **테스트 글의 꼴**: `defaults.test.ts`는 키·FK가 없는 테이블 하나로 `default`(와 사례에 따라 `type`, `physical.types`, `nullable`)와 문제 목록 전체를 본다. TEXT 계열 18개는 `<낱말> INVISIBLE`로 날것을 남겨 본다(`longtext`·`longblob`·`json`은 그대로 적으면 날것이 없다). 왕복은 AC-06의 예를 모은 테이블 하나를 방언마다 가져오고, 내보내고(`default-type`과 오류 없음), 다시 가져와 `serializeModel`을 견준다.

**단계 5**

- **모듈**: `build/keys.ts`(걸음 2의 `resolveKeys`, 걸음 3의 키 쪽 `addSerialKeys`, 걸음 7의 `warnKeyOptions`, 걸음 8의 키 `buildKeys`). FR-07의 세 무리는 `ids.ts`의 `giveNamedIds`(항목마다 테이블명, 스키마, 이름, 이름 없을 때의 바탕, 슬러그가 빌 때의 바탕)다. 단계 6의 관계가 같은 함수를 쓴다. `IdNamespace.give`가 둘째 무리를 위해 "이번에만 쓸 수 없는 ID"(겹친 뒷글)를 받는다. 그 ID를 건너뛴 때는 다음 꼬리 수의 기억을 그 자리 앞에 둔다(셋째 무리가 그 ID를 쓸 수 있어야 한다).
- **차례**(`import.ts`): 걸음 2(테이블마다, 글이 끝났을 때의 컬럼 색인으로 찾는다) → 컬럼마다 걸음 3의 타입과 걸음 4((가)·(나)·(다)) → 테이블마다 걸음 3의 품은 키 → 걸음 5 → 걸음 7의 옵션 경고(FK 인덱스 버리기는 단계 6에서 그 앞에 든다) → 걸음 8(엔터티·속성, 그다음 키) → 10 → 11. `Typing.notNull`이 (가) 또는 (나)라 serial 되돌리기의 조건 (2)가 가져온 PK를 본다.
- **옵션 경고**: 요소의 옵션(요소 순)과 키의 옵션을 모아 같은 글은 하나로 낸다(FR-10의 "(객체, 옵션)마다 1"). 같은 자리의 경고 여럿의 차례는 문제의 정렬(`message`)이 정한다.
- **같은 컬럼 두 번**은 찾은 컬럼 객체가 같은지로 본다(그래서 MySQL의 `a`와 `A`가 같다). 없는 컬럼의 `<c>`는 요소의 이름을 접은 것이다(단계 2의 정한 세부와 같다).
- **키 목록과 둘째 무리의 순서**: 가져온 키를 종류(`primary`, `alternate`, `inversion`)로 안정 정렬한 차례가 키 목록이고 둘째 무리가 ID를 받는 차례다. 바탕(`pk`, `ak`, `ie`)이 종류마다 달라 종류 사이의 차례는 결과에 닿지 않는다. `SERIAL`이 품은 키는 적힌 키들 뒤다(D-06. 아래 "멈추고 물은 것").
- **키가 없는 엔터티**는 `keys`를 적지 않는다.
- **테스트 글의 꼴**: `keys.test.ts`는 엔터티의 `keys` 전체와 문제 목록 전체를 견준다(FK가 없는 글만 쓴다). 자리는 `tables.test.ts`의 `at`과 같은 표식이다. 기대값은 FR-07, FR-10, AC-04, AC-05, AC-07의 글에서 옮겼다.

**단계 6**

- **모듈**: `build/foreign-keys.ts`(걸음 6의 `resolveForeignKeys`, 7의 `dropForeignKeyIndexes`, 8의 관계 ID `relationshipNames`, 12의 관계 쪽 `buildRelationships`), `build/types.ts`(걸음 9의 `foreignKeyPieces`, 걸음 10의 `applyTypes`. 단계 3의 `applyType`을 이것이 바꾼다), `tables.ts`의 `foreignKeyLabel`(`<FK>`). `buildKeys`가 키마다 준 ID를 맵에 남긴다(`parentKey`).
- **차례**(`import.ts`): 걸음 2 → 3·4 → 5 → 6 → 7(MySQL) → 키의 옵션 경고 → 8(엔터티·속성·키, 그다음 관계 ID) → 9 → 10 → 11 → 12(관계). 관계 ID는 9 앞에 정해 10의 `migratedFrom` 순서(관계 ID 순)에 쓴다.
- **FK의 입력 순서**: `Catalog`가 FK를 받을 때마다 차례 수(`ForeignKeyDef.order`)를 준다. 걸음 6은 남은 테이블의 FK를 이 차례로 보고, 관계 ID의 둘째 무리와 셋째 무리의 "같으면 입력에 나온 순서"도 이 차례다(D-06 "단계 5 리뷰: 결함 셋"의 "글에 적힌 차례").
- **FK의 옵션 경고**는 FR-01(165행)대로 그 문장을 적용할 때 낸다: 뒤에 버려지는 FK(찾지 못한 부모 등)의 옵션 경고도 난다. 한 FK에 같은 옵션이 둘이면 하나다. `duplicate-table`·`unknown-table`로 끝난 문장과 `duplicate-column`으로 버린 컬럼의 FK는 경고가 없다(단계 2와 같다).
- **풀기의 세부**: 2는 자식 컬럼을 적힌 차례로 먼저, 그다음 적힌 부모 컬럼이다(표의 글 차례). 찾지 못한 컬럼의 `<c>`는 적힌 이름을 접은 것, 4의 `<c>`·5의 부모 컬럼 목록은 정의된 철자다(D-06 "찾은 객체의 철자"). 4는 수를 먼저, 그다음 자식 목록, 부모 목록의 차례로 겹친 첫 컬럼이다. 5의 키 목록은 걸음 2·3의 가져온 키(MySQL `SERIAL`의 품은 키 포함)다.
- **MySQL의 부모 찾기**: 한정된 부모는 그 스키마에서, 한정되지 않은 부모는 자식 테이블의 스키마(만들 때의 철자, 접어서 견줌)에서만, 자식에 스키마가 없으면 스키마 없는 테이블에서만 찾는다.
- **걸음 9**: `ddlDialects[방언].foreignKeyType`을 자식 컬럼마다 한 번 부른다. 글이 바뀌면 조각은 공백으로 나뉜 낱말(붙은 조각의 묶음) 가운데 ASCII 소문자로 `auto_increment`인 것을 뺀 것이고, 그렇게 이은 글이 F06의 글과 다르면(PostgreSQL의 serial 이름, MySQL의 `serial` 하나) F06의 글을 공백으로 나눈 낱말이다. 바뀐 글에는 따옴표와 주석이 없다(F06이 그런 글을 바꾸지 않는다). 경고는 철자(부록 B)가 달라졌을 때다(글이 달라지는 것과 같다).
- **걸음 10**: "부모가 줄 철자"는 부모의 걸음 9 뒤 조각에 같은 `foreignKeyPieces`를 한 철자다(부모 컬럼마다 한 번 셈). 묶음은 합집합 찾기이고 뿌리가 모델 차례로 첫 컬럼이다. `physical.types`의 차례는 자식 → 부모 그래프의 강하게 이어진 성분(타잔, 재귀 없이)을 부모 쪽부터 본다: 둘 이상의 컬럼이 든 성분(고리)은 모두 자기 글자 규칙이고, 고리의 아래에 있는 자식은 고리의 컬럼이 끝난 뒤 보통 자식처럼 본다(FR-05의 "고리 안의 컬럼(차례를 줄 수 없는 것)"을 고리의 성분으로 읽었다). `foreign-key-type`은 모든 `physical.types`가 끝난 뒤에 컬럼마다 본다. (나)의 부모 글자에서 `physical.types`도 `mapType`의 글도 없으면(타입 글자가 없는 부모) 빈 글이다.
- **걸음 12**: `migratedFrom`은 관계 ID 순이다(한 관계에서 자식 컬럼은 하나뿐이다: 풀기의 4). `foreign-key-mixed-nullability`는 관계마다 자식 컬럼의 적힌 차례로 낸다.
- **앞 단계 테스트의 수정**: `grammar.test.ts`의 "`ADD FOREIGN KEY (a) REFERENCES p (id)` is read without an issue"는 글에 `p`가 없어 이제 `foreign-key-unknown-table`이 난다. 그 테스트가 보는 것은 문법이므로 걸러 내는 코드에 `foreign-key-unknown-table`을 더했다(`ddl-import/`의 새 파일이다. FR-16의 표와 상관없다).
- **테스트 글의 꼴**: `foreign-keys.test.ts`는 관계의 데이터 전체나 그 필드, 자식 속성의 `migratedFrom`·`rolenamed`, 문제 목록 전체를 견준다. 자리는 `keys.test.ts`의 `at`과 같은 표식이다. 기대값은 FR-05, FR-07, FR-08, FR-10, AC-05, AC-07, AC-08의 글에서 옮겼다.

**단계 7**

- **모듈**: 결정 1의 이름 그대로 `build/areas.ts`(걸음 13의 `draftAreas`: `schemas`, 단위와 `areaGroups`, 접두의 묶음 `groupByPrefix`, 영역과 배치 `addArea`). `import.ts`는 걸음 12 뒤에 걸음 13을 두고 `model.yaml`에 `schemas`·`areaGroups`를 있을 때만 `targets` 뒤에 적으며 `counts.subjectAreas`를 센다.
- **입력**: `buildEntities`가 낸 엔터티(테이블의 순서, 결정 54로 맞춘 `physical.schema`)만 본다. 단위는 그 순서에서 `physical.schema`가 같은 이어진 엔터티들이다(테이블의 순서가 스키마 없는 것 먼저, 그다음 스키마 이름 순이라 단위의 순서와 같다). 접두의 토큰은 `physical.name`(처음 적힌 테이블명)이다.
- **이름 공간**: 영역은 파일 이름 공간 하나(`IdNamespace(true)`, 모델 전체), 묶음은 파일이 아닌 이름 공간 하나다. 영역 ID는 단위의 순서, 그 안에서 접두의 영역(`order` 순), "기타" 순서로 준다.
- **배치의 줄**: 열 수 `c`마다 줄을 바꾸고, 바꿀 때 앞줄의 가장 많은 속성 수로 높이를 더한다. 노드는 영역의 엔터티 ID 순이다.
- **테스트 글의 꼴**: `areas.test.ts`는 영역을 `file`과 데이터 전체로, `schemas`·`areaGroups`를 값 전체로 견준다. 이름이 대문자인 PostgreSQL 사례는 인용한 이름으로 쓴다(인용하지 않으면 접힌다). `golden.test.ts`의 기대값은 부록 C의 목록·표·블록을 옮겼다. 엔터티의 논리명은 예제 모델(`exampleModel`)에서 물리명이 같은 엔터티의 `name`과, 열하나의 관계 ID는 예제의 관계·멤버 ID와 견준다(부록 C의 "예제의 논리명", "예제의 관계·멤버 ID와 같다").
- **계획의 예를 고친 것**: 7.1의 "접두가 `con`인 테이블 셋(`con_a`, `con_b`, `con_c`)"만으로는 FR-09의 건너뛰기가 공통 토큰 `con`을 건너뛰어(모든 테이블이 토큰 둘 이상이고 첫 토큰이 같다) 영역 `all` 하나가 된다. 테이블 `x`를 더해 접두를 `con`으로 남겼다(영역 `con_2`와 `etc`, 배치 `layouts/con_2.json`). 스펙과 맞지 않는 것이 아니라 계획의 예가 모자란 것이다.

**단계 8**

- **생성기**(`testing/ddl-import/synthetic.ts`): `syntheticSchema(seed, count = 363, schemas: 1 | 2 = 1)`와 `syntheticDdl(schema, dialect)`, 씨앗 상수 `SYNTHETIC_SEED = 20261201`, `SYNTHETIC_TABLES = 363`, 테스트가 쓰는 `sequenceName`. PRNG는 mulberry32(`Math.imul`과 `>>>`의 32비트 정수 산술)이고 확률은 천분율 정수다. 스키마는 테이블의 배열이고 FK의 부모는 배열의 자리다.
- **스키마의 모양**: 접두 12개를 가중치로 나누고(`ord` 200/1000이 가장 크다) `audit` 2개를 더해 섞는다. 테이블명은 접두와 명사 1~3개. 테이블마다 18%로 앞 테이블(PK 컬럼이 4개 미만인 것)의 식별 자식이 되고 PK는 부모 PK에 `<테이블>_sn`(integer)을 더한 것이다. 아니면 PK 한 컬럼 `<테이블>_id`(bigint, 그중 65%가 자동 증가)나 `<테이블>_cd`(`varchar(20)`). 비식별 FK는 앞 테이블로 0~3개, 부모 PK 컬럼과 같은 이름(70%)이나 롤 접두를 붙인 이름. 한 컬럼 FK의 절반이 NULL 허용이고 여러 컬럼 FK는 모두 NOT NULL(섞인 NULL 여부를 만들지 않는다). 한 컬럼이 두 FK에 들지 않는다. 자기 참조는 4%(`upper_<PK>`). 일반 컬럼은 타입 12꼴의 가중치로, 기본값과 NOT NULL은 타입마다의 확률로. UNIQUE와 인덱스는 `text`와 길이 200 넘는 `varchar`가 아닌 일반 컬럼에만. 제약 이름은 `<테이블>_pkey`, `_uk<n>`, `_ix<n>`, `_fk<n>`, 시퀀스는 `<테이블>_<컬럼>_seq`(모두 63자 안).
- **스키마 둘 변형**: 접두 `sys`, `cs`, `stat`, `audit`의 테이블이 `ref`, 나머지가 `app`이고, `ref`의 앞 네 테이블이 `app`의 앞 네 테이블의 이름을 받는다(컬럼과 FK는 스키마 하나 변형과 같다. 테스트가 본다). PRNG를 같은 만큼 쓴다.
- **글**: PostgreSQL은 테이블마다 `CREATE TABLE`, `COMMENT ON`, 자동 증가 컬럼의 `CREATE SEQUENCE`·`ALTER SEQUENCE … OWNED BY`, 그 뒤 모든 `SET DEFAULT nextval(…)`, PK·UNIQUE, `CREATE INDEX`, 끝에 FK(`pg_dump`의 차례). 문자 기본값은 `'Y'::bpchar`·`'NEW'::character varying`, 시각은 `CURRENT_TIMESTAMP`. MySQL은 테이블마다 `DROP TABLE IF EXISTS`와 `CREATE TABLE`(컬럼, `PRIMARY KEY`, `UNIQUE KEY`, `KEY`, FK마다 `KEY <FK 이름>`, `CONSTRAINT`), 동작은 `ON DELETE` 다음 `ON UPDATE`(`mysqldump`의 차례), PostgreSQL은 `ON UPDATE` 다음 `ON DELETE`. 머리의 `--` 줄은 테이블 수와 씨앗만 적는다.
- **시간 테스트**: `import.perf.test.ts`는 363 테이블(준비 1회 뒤 5회)과 500·1,000 테이블(각 준비 1회 뒤 5회, 두 크기를 번갈아. 비는 가장 빠른 것끼리). `import-large.perf.test.ts`의 16 MiB는 363 테이블의 글 뒤에 `INSERT`를 UTF-8 바이트 수가 16 MiB 이상이 될 때까지 붙인다: PostgreSQL `INSERT INTO <t> (<c1>, <c2>) VALUES (<n>, 'row <n>: it''s a \ and a ; in a text');`, MySQL ``INSERT INTO `<t>` VALUES (<n>,'row <n>: it\'s a \\ and a ; in a text'),(<n+1>,NULL);``(따옴표 이스케이프, 역슬래시, 글 안의 `;`). 테스트마다 구간 밖에서 `issues`가 `[]`이고 `counts.entities`가 테이블 수인지 본다. 제한 시간은 60초(363), 120초(나머지).
- **AC-09**: `areas.test.ts` "every entity in exactly one area"에 (방언, 변형, 옵션) 여덟 사례: 문제 0, 엔터티 363, 모든 엔터티가 영역 하나, 옵션을 끄면 `all` 하나, 켜면 영역 둘 이상, `areaGroups`는 둘 변형에 옵션을 켰을 때만 `app`, `ref`.

**단계 9**

- **파일**: 결정 1과 3장의 이름 그대로다(`ddl-import/{issues,roundtrip,editor,private}.test.ts`, `ddl-import/fixtures/{shop.pg_dump.sql,shop.mysqldump.sql,README.md}`, `testing/ddl-import/samples.ts`).
- **`internal`**: `issues.test.ts`가 `vi.mock`으로 `../validate/index.js`를 감싸, 테스트가 값을 줄 때만 `validateModel`이 그 문제 목록을 돌려준다(다른 테스트에서는 진짜를 부른다). 오류 둘과 경고 하나를 주어 `<n>`이 2인지, `no-tables`에서는 부르지 않는지를 본다.
- **"표의 행이 모두 있다"**: 행 테스트가 낸 `code`를 모아(`seen`) 22개 목록(`TABLE`, FR-10의 표 순서)과 같은지를 그 `describe`의 마지막 테스트가 본다. 그래서 `-t`로 그 테스트만 돌리면 실패한다(`-t '문제와 낯선 입력'`은 함께 돈다).
- **임의 바이트 1,000개**: mulberry32(씨앗 20261201)로 길이 1~120의 바이트를 만들어 `TextDecoder`(UTF-8, 대체 문자)로 글로 만든다. 절반은 앞에 `CREATE TABLE t (a int, `를 붙여 모델까지 닿게 한다(모델이 하나 이상 생김을 단언). 방언마다 1,000개다.
- **손으로 쓴 글**(`samples.ts`, 넷): `pg_dump` 모양의 두 스키마 글(인용된 스키마, `set_config`, 열거형·도메인·함수·뷰·구체화 뷰·트리거, `COLLATE`가 `NOT NULL` 뒤, 생성 컬럼, serial 되돌리기, identity의 `ALTER`, 함께 쓰는 시퀀스, 파티션과 `ATTACH`, `INHERITS`, `UNLOGGED`·`WITH`, `EXCLUDE`, 인덱스 옵션·`WHERE`·식, FK 옵션, `COPY` 데이터, 조용한 `ALTER`들), `mysqldump --databases` 모양의 두 DB 글(조건부 주석, `USE`, 다른 DB를 가리키는 FK와 그 인덱스, 날것 타입, 식 기본값, `ON UPDATE`, `SRID`·`INVISIBLE`, 접두·SPATIAL·FULLTEXT·식·`DESC` 키, `CHECK`, 서버가 만든 FK 인덱스, `LOCK TABLES`·`INSERT … _binary`, `DELIMITER ;;`의 트리거와 프로시저, 뷰), FR-12의 "왕복이 같다" 행을 모은 방언마다 하나. 이름은 지어낸 공개 이름이다(분석의 글을 옮기지 않았다).
- **덤프 표본의 비교**: `mysqldump`의 모델은 기준 DDL의 모델과 `serializeModel`이 같다. `pg_dump`의 것은 엔터티마다 `physical.schema`를 빼고 `model.yaml`의 `schemas`를 빼면 데이터가 같고, 다른 파일은 엔터티 10개와 `model.yaml`뿐이다(부록 C).
- **편집기**: 대체 스키마는 PostgreSQL 하나 변형과 MySQL 둘 변형의 둘이다(관계 478개씩에 `resync`. 각 약 1.2초). `writeChanges`는 메모리 어댑터에 `writeModel`로 쓴 뒤 `loadModel`로 읽은 모델로 본다.
- **`private.test.ts`**: 단언은 수만 견준다(`expect(수).toBe(…)`, 같은지는 불린). 실패 문구에도 이름·경로·문구가 나오지 않게 했고, 파일을 읽지 못하면 경로 없이 `ERDMAKER_PRIVATE_DDL cannot be read`로 던진다. `ERDMAKER_PRIVATE_DDL_TABLES`는 `/^[0-9]+$/`이고 1 이상이다. 찍는 것은 `counts`, `code`마다의 수, 내보내기 오류의 수다. 확인(공개 글로): 셋 다 없으면 건너뜀, `ERDMAKER_PRIVATE_DDL`만 주면 실패(방언 단언), 기준 DDL(MySQL)과 `TABLES=10`이면 통과, `TABLES=11`이면 `entities`에서 실패, 없는 경로면 경로 없는 문구로 실패.
- **9.4의 `code`**(F06 스펙에서 옮긴 것): `identifier-too-long`, `unsupported-action`, `duplicate-name`(MySQL 한 테이블의 같은 인덱스 이름, PostgreSQL 한 스키마의 두 테이블의 같은 인덱스 이름, MySQL의 FK와 이름이 같고 컬럼이 다른 인덱스), `set-null-not-null`(두 방언). 일곱 모두 가져오기 오류 없음, `validateModel` 오류 없음, 내보내기 오류가 적은 `code` 하나이고 `text`가 `''`였다. 구현자 규칙 (1)에 걸린 것은 없다.
- **테스트를 고친 것**(제품 출력이 아니라 스펙을 다시 읽고): "ALTER TABLE을 읽지 못하면 앞 동작을 반쯤 적용하지 않는다"의 글을 `…, ADD COLUMN c int,, ;`로 썼다가 통과하지 않았다. 부록 A.2의 표가 **빈 동작을 조용히** 건너뛰라고 하므로 그 글은 읽히는 것이 맞다. 글을 `ADD COLUMN c int NOT NULL foo`로 바꿨다. 기본값의 기대를 `{ value: … }`로 썼다가 형식의 `DefaultValue`(값 그대로, 식은 `{ expression }`)로 고쳤다.

**단계 10**

- **공개 이름**(`packages/core/src/index.ts`): 값 `importDdl`, 타입 `DdlImport`, `DdlImportDialect`, `DdlImportIssue`, `DdlImportIssueCode`, `DdlImportOptions`(FR-01), 그리고 값 `slugify`(D-06 단계 10의 Q1. CLI의 `modelId`가 쓴다. FR-01의 목록은 리드가 문서 단계에서 고친다). `DdlImportCounts`는 내보내지 않았다(FR-01의 목록에 없다).
- **CLI**(`packages/cli/src/main.ts`): `importDdlMain`이 `import` 뒤의 인자를 받는다. 차례는 사용법(`importArgs`: `exportArgs`의 꼴에 `--out`·`--out=`과 `--no-subject-areas`를 더했다. `--dialect`·`--out` 바로 뒤의 토큰은 빈 글이 아니면 값이다) → 모르는 방언(`Object.hasOwn`) → `<file>`(`stat`이 `ENOENT`·`ENOTDIR`이거나 파일이 아니면 `Not a file`, 그 밖의 `stat` 실패와 읽기 실패는 `Cannot read <file>: <describeError>`) → UTF-8 → `<dir>`(`stat`이 폴더가 아니면 `Not a folder`, node `readdir`의 항목이 하나라도 있으면 `Output folder is not empty`, `ENOENT`·`ENOTDIR`이면 없는 것, 그 밖의 `stat`·`readdir` 실패는 `Cannot write <dir>: <describeError>`) → `importDdl` → 문제 줄 → 오류면 빈 줄과 `<n> error(s)`, 1 → `writeModel(open(<dir>), model)`(실패하면 `Cannot write <dir>: …`, 2) → stdout 두 줄, 0. 모든 줄이 `oneLine`을 거친다. `USAGE`는 `EXPORT_USAGE`와 `IMPORT_USAGE`에서 `Usage: `를 떼어 잇는다. `Output`과 `main`의 서명은 그대로다.
- **디코딩**(D-06 단계 10, 리드의 고침): `new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`. BOM을 CLI에서 떼지 않아 `importDdl`이 FR-01의 (3)대로 하나만 뗀다. 그래서 같은 글이면 CLI와 API의 문제와 자리가 같다(테스트: BOM 둘로 시작하는 파일).
- **`modelName`·`modelId`**: `basename(resolve(<dir>))`, 비면 `model`. `slugify(modelName)`, 비면 `model`.
- **테스트 글의 꼴**: `import-ddl.test.ts`는 `bin`을 자식 프로세스로 돌려 stdout·stderr 전체와 종료 코드를 본다. 쓴 파일은 같은 글을 `importDdl`(`@erdmaker/core`)로 가져와 `serializeModel`한 것과 견준다. 쓰기 실패만 `main`을 테스트 안에서 부르고 `open`에 쓰기가 실패하는 어댑터를 준다. 권한으로 만드는 두 사례(읽을 수 없는 파일, 목록을 볼 수 없는 폴더)는 root면 건너뛴다(`test.skipIf`. 이 컴퓨터는 root가 아니라 돌았다). 닫힌 출력은 문제가 4만 줄인 글에서 stderr를 첫 조각 뒤에 닫는다(stdout은 두 줄뿐이라).

**단계 11**

- **파일**: `testing/ddl-import/catalog.ts`(방언마다 다섯 수 `postgresCounts`·`mysqlCounts`, 스키마 하나의 테이블 수 `postgresTables`, NOT NULL `postgresNotNull`·`mysqlNotNull`, 테이블의 FK마다 `DELETE_RULE` `mysqlDeleteRules`, 비우기 `resetPostgres`·`resetMysql`, 가져오기·내보내기의 `counts`를 카탈로그의 이름으로 옮기는 `importedCounts`·`exportedCounts`), `testing/ddl-import/{postgresql,mysql}.dbtest.ts`. 손으로 쓴 글 둘(FR-14의 2)은 `samples.ts`의 `DB_SAMPLES`에 더했다(`DDL_SAMPLES`는 그대로). `testing/ddl/connect.ts`의 `openPostgres`·`openMysql`·`Ledger`는 가져다 쓰기만 했다.
- **다섯 수의 뜻**: 테이블(PostgreSQL `relkind` `r`·`p`, MySQL `BASE TABLE`), 컬럼(그 테이블의 것), `PRIMARY KEY`·`UNIQUE`·`FOREIGN KEY` 제약. 인덱스는 세지 않는다(FR-14가 다섯만 적었다. MySQL은 FK에 인덱스를 만든다). 가져오기 쪽은 `entities`·`attributes`·`primaryKeys`·`alternateKeys`·`relationships`, 내보내기 쪽은 `tables`·`columns`·`primaryKeys`·`uniqueKeys`·`foreignKeys`. PostgreSQL은 연결한 데이터베이스의 시스템이 아닌 스키마 전부(`pg_catalog`, `information_schema`, `pg_toast*`, `pg_temp_*` 밖), MySQL은 주어진 데이터베이스 하나를 센다.
- **데이터베이스를 비우는 법**: 파일마다 데이터베이스 하나(장부)이고 테스트마다 `afterEach`로 비운다. PostgreSQL은 시스템이 아닌 스키마를 모두 `DROP SCHEMA … CASCADE`하고 `CREATE SCHEMA public`(F06의 예제 테스트와 같은 꼴), MySQL은 같은 이름으로 `DROP DATABASE`·`CREATE DATABASE`·`USE`(장부가 끝에 그 이름을 지운다). MySQL의 `_linked` 데이터베이스는 비어 있는 채로 두고 테스트 3에서 다섯 수가 모두 0인 것만 읽는다(변이 (7)을 잡으려고. 아래).
- **테스트(PostgreSQL 4, MySQL 6)**: 방언마다 FR-14의 1~4. 1은 대체 스키마(스키마 하나 변형)를 가져와 내보낸 글을 `query` 한 번으로 넣고 카탈로그의 다섯 수가 가져오기·내보내기 둘의 `counts`와 같음. 2는 손으로 쓴 글(PostgreSQL: `pg_dump` 꼴 serial과 시퀀스 문장, identity의 `ALTER … ADD GENERATED`, PK가 아닌 `serial`, `GENERATED ALWAYS AS IDENTITY`, 컬럼 절 `UNIQUE NULLS NOT DISTINCT`와 `PRIMARY KEY DEFERRABLE INITIALLY DEFERRED`. 내보낸 글에 `DEFERRABLE`·`NULLS NOT DISTINCT`가 없고 넣은 뒤 `n`·`ident`·`g`가 NOT NULL. MySQL: 세 테스트로 나눴다. 기본값(넣은 뒤 `text`·`blob`의 기본값이 식 `'x'`, `json`이 리터럴 `{}`이고 내보낸 글이 셋 다 괄호 안), `SERIAL`(`MODIFY id SERIAL`을 한 번 더 받은 `ms`의 내보낸 `CREATE TABLE`에 ``UNIQUE (`id`)``가 한 번이고 카탈로그의 UNIQUE도 하나, `sp.id`·`ms.id`·PK가 아닌 `AUTO_INCREMENT` `ac.seq`가 NOT NULL), FK(`MATCH SIMPLE ON DELETE CASCADE`인 `ac`의 `DELETE_RULE`이 `CASCADE`, `SERIAL` 부모를 가리키는 `sc`의 FK가 들어감)). 3은 덤프 표본(`{ modelId: 'shop' }`, 테이블 10·컬럼 35·FK 12, PostgreSQL은 `public`의 테이블 10). 4는 생성기의 원래 글을 그대로 넣고 카탈로그의 수가 그 글의 가져오기 `counts`와 같음(PostgreSQL은 글에 `CREATE SEQUENCE`가 있음).
- **MySQL의 큰 넣기 (D-06 "단계 11" 행, 리드의 답)**: 363 테이블을 넣는 두 테스트(1, 4)에만 테스트별 한도 `LARGE_LOAD_MS = 240_000`을 준다. `vitest.db.config.ts`(60초)는 그대로다. 테스트 연결에서만 `SET SESSION sql_log_bin = 0`(재어 보니 약 15% 빨라 남겼다. `SET GLOBAL`은 하지 않는다). 잰 값은 "시간".

### 깨뜨려 확인한 것

(단계마다: 넣은 변이와 실패한 테스트 이름. 살아남은 변이와 더한 테스트)

**단계 1** (1.5의 열셋을 하나씩 넣고 `ddl-import/`의 테스트를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | 한도를 `>=`로 | "67108864 code units are read" 두 방언(2) |
| 2 | 옵션 검사를 방언보다 먼저 | "two broken arguments give the upper row"(1) |
| 3 | BOM을 떼지 않고 셈 / 혼자인 CR에서 줄을 나눔 / 칸을 코드 포인트로 | "the byte order mark is removed…"(2) / "lines end at LF…"(2) / "the column counts UTF-16 code units"(2) |
| 4 | MySQL `--x`를 주석으로 / PostgreSQL `#`을 주석으로 | "mysql: --x is not a comment"(1) / "# runs to the end of the line…"(1) |
| 5 | PostgreSQL 겹친 주석을 첫 `*/`에서 닫음 | 겹친 주석, 닫히지 않은 겹친 주석 둘, 주석뿐인 글(4) |
| 6 | 조건부 주석 안을 통째로 버림 | 조건부 주석의 테스트들과 `CREATE DEFINER`·`CREATE ALGORITHM`의 분류(12) |
| 7 | PostgreSQL `'a\'`의 `\`를 이스케이프로 / MySQL `\%`를 `%`로 | `'a\b'`·`'a\'`(2) / `'\%'`(1) |
| 8 | `E'\x80'`을 글자로 / `\u00`을 "그 밖의 글자"로 | `\x80`·`\xEA`(2) / `\u00`(1) |
| 9 | `DELIMITER` 뒤에 `;`로도 나눔 | `DELIMITER`의 렉서 테스트 둘과 "; inside a DELIMITER block…"(3) |
| 10 | `COPY`의 데이터 줄을 문장으로 읽음 | `COPY`의 분류, 덤프의 조용한 문장, 데이터 건너뛰기 둘(4) |
| 11 | 자리 없는 문제를 뒤로 | `no-tables`가 앞에 오는 테스트 전부(43) |
| 12 | 건너뛰는 문장의 토큰을 배열에 모음 | **없음**(답이 같다. 계획대로 단계 8의 16 MiB에서 다시 본다) |
| 13 | 인용을 코드 단위 50에서 자름 | "a name in a message keeps 50 code points"(1) |

살아남은 변이는 (12) 하나이고 계획이 예상한 것이다.

**단계 2** (2.5의 열일곱을 하나씩 넣고 `ddl-import/`의 테스트 817개(R2의 테스트 전)를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | `ALTER TABLE`의 동작을 읽는 대로 적용(문법 오류 앞까지) | "one action that is not read leaves the statement unapplied" 두 방언과 `SET DEFAULT`의 문법 오류들(11) |
| 2 | 문법 오류인 둘째 `CREATE TABLE`에 `duplicate-table` / `unknown-table` 문장의 `constraint-ignored` | "a second CREATE TABLE that is not read is only unparsed-statement" 외 1(2) / "the ADD COLUMN of a missing table and its constraints are one unknown-table"(1) |
| 3 | `unknown-table` 문장을 `unparsed`에 셈 | "each read statement is imported…", 결정 51의 칸(2) |
| 4 | `exclude integer`를 제약으로 | 결정 49의 테스트(1) |
| 5 | 이름 바로 뒤의 `generated`를 생성 절로 / `public.storage`의 `storage`를 값속성으로 | `x generated`(1) / `x public.generated`, `x public.storage`(2) |
| 6 | `GENERATED BY`에서 생성 절을 끝냄(`DEFAULT`가 기본값 절이 된다) | `GENERATED BY 3 AS IDENTITY`의 자리(1). 타입 글자와 기본값은 모델에 아직 없어 이 단계에서는 그 한 사례로만 잡힌다(단계 3·4가 타입 글자로 다시 본다) |
| 7 | 조각 규칙을 뺌 | 조각 규칙의 행들(11) |
| 8 | `CASE` 안의 멈춤 낱말에서 멈춤 / 끊긴 식을 받음 | `CASE … END NOT NULL`(1) / 끊긴 식의 행들과 `SET DEFAULT 1 +`(8) |
| 9 | PostgreSQL의 멈춤 낱말에 `CHARACTER` | `'x'::character varying NOT NULL`(1) |
| 10 | MySQL에서 이름을 글자 그대로 / PostgreSQL에서 인용한 이름을 접음 | MySQL의 찾기·`duplicate-table`·`duplicate-column`·`MODIFY`(4) / `"Customer"`·`"T"`·`"Shop"`·`"S"` 등(7) |
| 11 | 한정되지 않은 테이블을 스키마 없는 것에서 먼저 | 처음에는 **없음**: 찾기 순서 테스트에 스키마 없는 같은 이름이 없었다. "a table of the search path comes before a table with no schema"를 더하니 실패(1) |
| 12 | 가져오지 않은 이름을 테이블보다 먼저 | "the table comes first…"(1) |
| 13 | 물리명과 같은 주석을 `comment`로 / 주석의 앞뒤 공백을 뗌 | 논리명 테스트 둘(2) / 앞뒤 공백 주석(1) |
| 14 | 스키마 접두를 뒤에 온 테이블에만 | 엔터티 ID의 스키마 테스트들(8) |
| 15 | `CHECK` 안의 리터럴 값을 검사 | `CHECK (a <> '\0')` 두 방언(2). `INSERT`의 경고는 넣을 자리가 없다: 조용히 건너뛰는 문장은 단계 1의 분류에서 끝나 파서에 오지 않는다(`statements.test.ts`와 `grammar.test.ts`의 `INSERT` 사례가 문제 없음을 본다) |
| 16 | 이어 쓴 리터럴을 받음(기본값 / `COMMENT ON` / MySQL `COMMENT`) | (2) / (2) / (3) |
| 17 | 예약 이름에서 `com0`·`lpt0`을 뺌 / 속성에도 예약 이름 | `ids.test.ts`(3) / `con`의 컬럼 `con`(2) |

살아남은 변이는 처음의 (11) 하나였고 테스트를 더해 잡았다.

**단계 3** (3.3의 열둘(나눈 것은 따로)을 하나씩 넣고 `ddl-import/`의 테스트 1,086개를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | 정리를 이은 글 전체에 정규식으로(소문자, 괄호·쉼표 옆 공백 없앰) | **없음** |
| 2 | `)` 뒤의 공백을 없앰 | `time(3) without time zone`, `timestamp(3) without time zone` 둘(3) |
| 3 | 가장 짧은 이름부터 | `character varying(10)`, `character varying`(2) |
| 4 | `with time zone`의 행에 철자 `timestamp` / `without`을 읽지 않음 | `timestamp with time zone` 등(6) / `without` 셋(3) |
| 5 | 길이 없는 `bpchar`를 1로 / `char`를 길이 없음으로 | `bpchar`(1) / `character`, `char`(2) |
| 6 | `int(11)`의 너비를 `precision`으로 | `int(11)`, `INT(11)`, `int(10) unsigned` 등(6) |
| 7 | 언제나 날것 / 언제나 버림 | (76) / (124) |
| 8 | NULL 허용인 컬럼도 / 주인 없이도 / 한쪽에만 스키마가 있어도(없는 쪽을 `public`으로) | (1) / `OWNED BY` 없음·`NONE`·한쪽 스키마(3) / (5) |
| 9 | 낱말 `identity` 하나로 NOT NULL | `identity`, `public.identity`(2) |
| 10 | (다)를 serial 되돌리기 뒤의 글자로 | **없음** |
| 11 | `ADD GENERATED`의 괄호 안을 남김 | "ADD GENERATED BY DEFAULT AS IDENTITY drops what is in brackets"(1) |
| 12 | MySQL `SERIAL`의 뒤 토큰을 버림 | "the tokens after SERIAL stay"(1) |

살아남은 변이는 둘이다. (1): 철자는 나머지가 빈 글자일 때만 표의 철자 칸과 견주어지고, 따옴표가 든 타입 글자는 언제나 나머지가 있어 이 단계에서 정리가 결과에 닿는 길이 없다. 단계 6의 FK 철자 견주기(`enum('a  b')`와 `enum('a b')`)가 잡는다(계획 3.1이 그 사례를 단계 6으로 옮겼다). (10): 되돌리기의 조건 (2)가 이미 NOT NULL을 요구하고 MySQL의 바꾼 글자도 `AUTO_INCREMENT`를 품어, 자동 증가를 떼는 걸음 9(단계 6) 전에는 답이 같다.

**단계 4** (4.4의 열셋(나눈 것은 따로)을 하나씩 넣고 `ddl-import/`의 테스트 1,287개를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | `-0`을 `-0`으로 | `int DEFAULT -0`, `'-0.0'`, MySQL 왕복(4) |
| 2 | `'00000001.50'`을 글로(`decimal`을 글의 타입에) / `tinyint(1)`의 `'0'`을 수 `0`으로 | (15) / (10) |
| 3 | 지수 꼴을 수로 / 자릿수를 잃는 수를 수로 | `1e3`, `'1e3'` 셋(3) / `0.0000001`, `'0.12345678901234567890'`, MySQL 왕복(4) |
| 4 | 9007199254740992를 수로 | 안전한 정수가 아닌 둘, 확인한 예, 왕복(5) |
| 5 | `integer`에 `1.5`를 수로 | (3) |
| 6 | PostgreSQL의 `'1'`·`1`을 `boolean`의 `true`로 | (2) |
| 7 | MySQL의 괄호를 두 겹 / PostgreSQL에서 벗김 | `((1))`, `(('x'))`(2) / (8) |
| 8 | MySQL `text`의 `('x')`를 리터럴로 / 날것 없는 `json`을 식으로 | TEXT 계열 전부(26) / (1) |
| 9 | 5행에서 캐스트를 뺌 / 4행에서 캐스트를 값에 넣음 | (2) / (9) |
| 10 | 풀지 못한 `E'…'`를 빈 글로 | 세 이스케이프와 `statements.test.ts`의 `DEFAULT E'\xEA'`(4) |
| 11 | `TRUE`를 `boolean`이 아닌 타입에서 불리언으로 | (3) |
| 12 | 되돌린 컬럼에 `nextval` 기본값을 남김 / 되돌리지 않은 컬럼의 `nextval` 기본값을 버림 | 좋은 셋(3) / 어긴 넷과 손으로 쓴 것(6) |
| 13 | 되돌린 컬럼에도 경고 / 공유 시퀀스에 경고 하나 / `NEXTVAL(`에 경고 없음 | 좋은 셋(3) / (1) / (1) |

살아남은 변이는 없다.

**단계 5** (5.3의 열넷(나눈 것은 따로)을 하나씩 넣고 `ddl-import/`의 테스트 1,560개를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | 없는 컬럼을 FULLTEXT보다 먼저 | "FULLTEXT with a missing column is FULLTEXT only"(1) |
| 2 | 버린 키의 옵션 경고도 냄 | "a key that is not imported gives no option warning"(1) |
| 3 | 버려진 PK도 첫 PK로 셈 | 버려진 PK 뒤의 PK 넷과 (나)의 두 방언(6) |
| 4 | 키의 컬럼을 그 문장 때의 컬럼에서 찾음(정의가 키보다 앞인 컬럼만) | 뒤의 `ADD COLUMN` 둘, `MODIFY`의 키 둘(4) |
| 5 | `USING` 방법을 적힌 대로 문구에(괄호 뒤 / 괄호 앞) / `USING BTREE`에 경고(괄호 뒤 / 괄호 앞) | (2) / (4) / (2) / (4) |
| 6 | `USING INDEX TABLESPACE`를 `USING INDEX`로 경고 | (1) |
| 7 | MySQL `CONSTRAINT c UNIQUE KEY i`를 `c`로 / 인덱스 이름을 버림(FK처럼) | 결정 48과 자리(2) / (8) |
| 8 | PostgreSQL에서 PK 이름을 버림 / MySQL에서 지킴 | (4) / (2) |
| 9 | `<테이블명>_`을 접어서 견줌 / 뒷글이 겹쳐도 첫 무리로 | (2) / (2) |
| 10 | 둘째 무리를 거꾸로(입력의 순서가 아니게) | (7) |
| 11 | 셋째 무리의 정렬에서 스키마를 뺌 | **없음** |
| 12 | `SERIAL PRIMARY KEY`에 품은 키를 더함 / 품은 키를 하나 더 더함 / `MODIFY id bigint` 뒤에도 더함 | (3) / (6) / (1) |
| 13 | 컬럼절 `CONSTRAINT n UNIQUE`의 자리를 `CONSTRAINT`로 | "postgresql: each place of a key"(1) |
| 14 | 키의 이름 공간에 예약 이름을 적용 | `con`의 두 방언과 24개(3) |

살아남은 변이는 (11) 하나다. 키의 이름 공간은 테이블 하나이고 항목에 스키마가 없어 이 단계에서 닿는 길이 없다. 같은 함수를 쓰는 단계 6의 관계(모델 전체의 이름 공간)에서 잡는다. (12)의 "`MODIFY` 때마다 더함"은 품은 키를 글이 끝난 뒤에 컬럼마다 한 번 보는 구조라 그대로 넣을 수 없어 "하나 더 더함"으로 넣었다(되풀이한 `MODIFY` 사례는 테스트가 있다).

**단계 6** (6.4의 열여덟(나눈 것은 따로)과 앞 단계가 미룬 셋을 하나씩 넣고 `ddl-import/`의 테스트 1,708~1,710개를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | 풀기의 4(수)를 2보다 먼저 | "the first reason wins (2 before 4)" 두 방언(2) |
| 2 | 부모 키를 순서까지 같아야 맞는 것으로 | "the parent columns are a set (5)"(2) |
| 3 | 맞는 키가 여럿이면 `alternate`를 PK보다 먼저 | "the primary key comes before an alternate key…"(2) |
| 4 | PostgreSQL의 부모를 자식의 스키마에서 먼저 / MySQL의 부모를 지금 스키마(`USE`)로 | (3) / (2) |
| 5 | `NO ACTION`에 키를 뺌 / 절 없음에 `none` | (1) / (22) |
| 6 | `MATCH SIMPLE`에 경고 / MySQL에서 `MATCH` 뒤의 동작을 버림 | (2) / (2) |
| 7 | `FOREIGN KEY idx`의 `idx`를 FK 이름으로 / 키로 | (1) / (3) |
| 8 | 롤네임을 `name`만으로 | "mysql: only physical.name differs"(1) |
| 9 | `migratedFrom`을 입력의 순서로 | "a column in two FKs …"(2) |
| 10 | 자동 증가를 떼지 않음 / 떼고 경고를 안 냄 / serial 되돌리기 전에 뗌 | (2) / (2) / (1) |
| 11 | 묶음의 논리 타입을 자식 자기의 것으로 | (2) |
| 12 | 부모 `bigserial`·자식 `bigint`에서 자식에 자기 글자(`bigint`) | (5). AC-13(단계 9)이 잡는지는 단계 9에서 본다 |
| 13 | (나)의 문구에 철자를 적음 | 처음에는 **없음**(`bigserial`·`bigint`는 글과 철자가 같다). "(나) with BIGSERIAL as written"과 "(나) names the texts …"를 더해 잡았다(1) |
| 14 | 관계가 되지 못한 FK의 인덱스도 버림 / PostgreSQL에서도 버림 | (1) / (1) |
| 15 | `foreign-key-mixed-nullability`를 다른 필수 관계에 든 컬럼에도 | (2) |
| 16 | 풀기의 7을 자식 PK가 여러 컬럼일 때도 | (4) |
| 17 | 철자의 정리에서 공백을 줄임 / 글 전체를 접음 | `enum('a  b')`(1) / `enum('a\'b','c')`(1) |
| 18 | 관계의 이름 공간에서 예약 이름을 뺌 | `con`과 `t_con`의 두 방언(4) |
| 단계 3의 (1) | 철자의 정리를 글 전체에 정규식으로(접고 `(`·`,`·`)` 둘레 공백을 지움) / 따옴표를 `'[^']*'`로 보고 그 밖만 정리 | (5) / `enum('a\'B', 'c')`의 둘(2) |
| 단계 3의 (10) | (다)를 걸음 9 뒤의 글자로 봄 | "mysql: AUTO_INCREMENT on a child column is removed, and the column stays NOT NULL"(1) |
| 단계 5의 (11) | 셋째 무리의 정렬에서 스키마를 뺌 | "postgresql: the third group is by schema, then table, then name"(1) |

살아남은 변이는 없다(13은 테스트를 더해 잡았다). 같은 변이 둘: 단계 3의 (10)을 계획에 적힌 꼴("serial 되돌리기 뒤의 글자")로 넣으면 여전히 답이 같다. 되돌리기는 이미 NOT NULL인 컬럼만 하고 MySQL의 바꾼 글자도 `AUTO_INCREMENT`를 품으며, 걸음 4의 결과는 걸음 9 전에 쓰인다. 그래서 걸음 9 뒤의 글자로 넣어 잡았다. 셋째 무리의 정렬에서 "스키마 없는 것이 먼저"만 빼는 것도 같다(스키마 이름은 비지 않아 빈 글과의 견주기가 같은 차례를 준다).

**단계 7** (7.4의 열둘(나눈 것은 따로)을 하나씩 넣고 `ddl-import/`의 테스트 1,805~1,807개를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | 묶음의 최소를 2로 | 기준 DDL의 영역·파일·`counts`·배치 두 방언(11) |
| 2 | 공통 접두를 한 번만 건너뜀 / 테이블이 하나인 단위에서도 건너뜀 | "the skip repeats while all tables share the token"(1) / **없음** |
| 3 | 접두를 접지 않고 견줌 / 영역 `name`을 접은 글로 | "prefixes are compared folded…"(1) / `TB_` 두 방언 포함(5) |
| 4 | `order`를 영역 ID 순으로 | "order is by the folded prefix, not by the id"(1) |
| 5 | 단위가 하나인데 `areaGroups`를 적음 | 결정 25·54의 MySQL 둘(2) |
| 6 | `schemas`에 `USE`만 한 이름을 실음(글 끝의 지금 스키마) | 처음에는 **없음**(`USE x; USE y; CREATE TABLE t`는 지금 스키마가 테이블의 것이다). "a schema named after the last table is not listed" 두 방언을 더해 잡았다(2) |
| 7 | MySQL의 스키마 철자를 뒤의 것으로 | 결정 54의 둘과 묶음 이름, `tables.test.ts`의 둘(4) |
| 8 | 열 수를 `floor(sqrt(n))`로 / 줄 높이를 고정(200)으로 / 20 단위 올림을 뺌 | (6) / (4) / (4) |
| 9 | 엔터티를 입력의 순서로 냄(테이블 순서가 아닌) | 뒤섞은 배치 글 포함(8) |
| 10 | `targets`를 뺌 | `model.yaml` 두 방언 포함(5) |
| 11 | 기준 파일과 견주는 단언에서 `modelId`를 뺌 | 바이트 견주기와 `model.yaml` 두 방언(4) |
| 12 | 주제영역의 이름 공간에서 예약 이름을 빼먹음 | "a prefix con is the area con_2"(1) |

살아남은 변이는 2의 둘째 하나이고 같은 변이다: 테이블이 하나인 단위는 어떤 접두로도 3개 묶음을 만들 수 없어 언제나 영역 하나다. (6)은 계획의 꼴("`USE`만 한 이름")을 글 끝의 지금 스키마를 `schemas`에 더하는 것으로 넣었다.

**단계 8** (8.5의 여덟을 하나씩 넣고 `synthetic.test.ts`·`areas.test.ts`나 시간 테스트를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | 씨앗 상수를 바꿈 | SHA-256 넷과 `counts` 넷(8) |
| 2 | FK 하나의 부모 컬럼을 PK가 아닌 컬럼으로 | 스키마의 FK 조건, 가져오기의 "no issue" 넷, SHA 넷, `counts` 넷, `areas.test.ts`의 여덟(21), `import.perf.test.ts` 넷 |
| 3 | PostgreSQL 글의 `ALTER SEQUENCE … OWNED BY`를 뺌 | 자동 증가의 글 모양, PostgreSQL의 "no issue" 둘(`sequence-not-imported`), SHA 둘, `counts` 둘, `areas.test.ts`의 PostgreSQL 넷(11) |
| 4 | MySQL의 FK 인덱스 `KEY <FK 이름>`을 `<FK 이름>_idx`로 | MySQL의 FK 글 모양, SHA 둘, `counts` 둘(`inversionKeys`)(5) |
| 5 | 줄 번호를 글의 처음부터 다시 세어 찾음(`LineIndex.at`) | **없음**: 비 2.10·2.12(전 2.14·2.11), `ddl-import/` 단위 테스트 1,815개도 통과. 자리는 문제를 낼 때만 찾는데 대체 스키마의 가져오기는 문제가 0개라 닿지 않는다 |
| 6 | 테이블을 배열에서 훑어 찾음(`find`마다 테이블 이름 전부를 접어 견줌) | **없음**: 비 PostgreSQL 2.37·MySQL 2.41(3 이하), 단위 테스트(일의 양 셈 포함)도 통과. 1,000 테이블에서 훑는 몫이 선형인 몫보다 작다 |
| 7 | 건너뛰는 문장의 토큰을 글 끝까지 배열에 모아 둠 | **없음**: 16 MiB의 가장 빠른 값이 PostgreSQL 약 0.63 → 0.76초, MySQL 약 0.86 → 1.09초로 늘었지만 5,000 ms 아래다. 따로 잰 힙 증가는 PostgreSQL 16 MiB 글에서 약 31 MB → 266 MB(건너뛴 문장 176,554개의 토큰)다. 시간 관문은 메모리를 보지 않는다. **단계 1의 살아남은 변이 (12)도 같은 결과다**: FR-02·FR-15의 그 규칙은 코드 리뷰가 본다 |
| 8 | 시간 한도를 1 ms로(두 파일) | 한도를 둔 여섯(비 둘은 한도가 아니라 그대로 통과) |

살아남은 변이는 5, 6, 7이다. 5는 문제가 많은 글의 시간을 재지 않아서이고(시간 관문 셋은 모두 문제 0인 글이다), 6은 비 3이 1,000 테이블에서 가벼운 훑기를 잡지 못해서이며, 7은 계획이 예상한 것이다. 셋 모두 한도나 조건을 바꾸지 않았고 테스트를 더하지 않았다(시간 관문은 스펙의 셋뿐이다).

**단계 9** (9.7의 열다섯(나눈 것은 따로)을 하나씩 넣고 `ddl-import/`와 `testing/ddl-import/`의 단위 테스트 2,134개를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | 문제에 한도 1,000 | 1,001개 두 방언, 20만 개(3) |
| 2 | 오류가 있을 때 `model`을 냄 / `counts`의 모델 쪽을 남김 / `input-too-large`에서 `statements`를 셈 | `internal`(1) / `internal`(1) / `input-too-large` 셋(`arguments.test.ts` 둘 포함)(3) |
| 3 | `no-tables` 뒤에 `validateModel`을 부름 | "no-tables does not call validateModel"(1) |
| 4 | `internal`의 `<n>`을 문제 수 전체로 | `internal`(1) |
| 5 | `<t>`에 지금 스키마를 붙임 | PostgreSQL `search_path`와 MySQL `USE` 뒤의 `unknown-table`(2) |
| 6 | 문구의 인용을 51에서 자름 | "the raw token is cut at 50 code points", `lexer.test.ts`의 인용(2) |
| 7 | 키를 입력의 순서로 / 관계를 입력의 순서로 | 왕복의 `pg_dump` 표본 포함(13) / 기준 DDL의 관계 둘 등(8). 관계 순서는 **왕복으로는 드러나지 않는다**: 두 가져오기가 같은 순서로 내므로 왕복은 같다. 관계 ID 순을 단언하는 테스트가 잡는다 |
| 8 | 주석이 물리명과 같은 것을 `comment`로 | 손으로 쓴 글 넷의 왕복 포함(8) |
| 9 | 만든 이름을 벗기지 않음 | 기준 DDL의 키·관계·파일 포함(34) |
| 10 | `-0`을 남김 | FR-12의 `-0` 두 방언, 손으로 쓴 글 셋의 왕복 포함(9) |
| 11 | 결과의 `issues` 배열을 호출 사이에 나눠 가짐 | 결정성 두 방언, 20만 개(3) |
| 12 | 덤프 표본의 한 바이트(`varchar(200)` → `201`) | 그 표본의 테스트(각 1) |
| 13 | `private.test.ts`: 테이블 수의 단언을 뺌 / `ERDMAKER_PRIVATE_DDL_DIALECT`가 없으면 건너뜀 | 기준 DDL과 `TABLES=11`로 원래는 실패, 변이는 통과 / `ERDMAKER_PRIVATE_DDL`만 주면 원래는 실패, 변이는 건너뜀. 둘 다 그 단언·조건이 일을 한다(`pnpm test`는 변수 없이 돌아 이 변이를 볼 수 없다) |
| 14 | 왕복 도우미의 입력(손으로 쓴 MySQL 글 둘)을 `ON DELETE SET DEFAULT` 글로 | 그 둘(2). 도우미의 (2)(첫 내보내기 오류 없음)에서 실패한다 |
| 15 | 한 테이블의 같은 이름 인덱스 가운데 뒤의 것을 버림 | 9.4의 MySQL `duplicate-name` 포함(8) |

살아남은 변이는 없다. 15는 테이블 안의 꼴만 넣었다(PostgreSQL의 스키마 안 두 테이블 꼴은 넣지 않았다). 7의 둘째는 왕복이 아니라 다른 테스트가 잡는다.

**단계 10** (10.3의 열셋(나눈 것은 따로)과 리드가 고친 디코딩을 하나씩 `main.ts`에 넣고 `cli`를 다시 빌드해 `cli`의 테스트 205개를 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 변이 | 실패한 테스트 |
| --- | --- | --- |
| 1 | 경고가 있으면 종료 1 / 읽지 못한 문장이 있으면 종료 1 | 경고가 나는 글, 읽지 못한 문장, BOM 하나(3) / 읽지 못한 문장, BOM 하나(2) |
| 2 | 오류가 있는데 폴더를 만듦 / 문제 줄과 오류 검사 전에 모델을 씀 | 테이블 없는 글 둘, 파일 아래의 `<dir>`과 테이블 없는 글(3) / 쓰기 실패 둘(2) |
| 3 | 비어 있지 않은 폴더에 씀 / 점 파일을 빈 것으로 봄 | 점 파일 하나, 차례(2) / 점 파일 하나(1) |
| 4 | `<n> error(s)`에 경고를 셈 | 경고·읽지 못한 문장·테이블 없는 글과 경고·BOM 둘·BOM 하나(5) |
| 5 | 자리 없는 문제에 `:undefined:undefined` | 테이블 없는 글 셋, BOM 둘, 한 줄(5) |
| 6 | `modelId`를 넘기지 않음(`imported`) | 기준 DDL 둘, 다른 순서, 옵션 먼저, `--no-subject-areas`, 모델 이름 셋(8) |
| 7 | UTF-8이 아닌 바이트를 대체 문자로 읽음 | `0xff`(1) |
| 8 | `--dialect toString`을 받음(`in`) | `export ddl`의 셋과 `import ddl`의 `toString`(4) |
| 9 | `import` 뒤가 `ddl`이 아닐 때 모르는 명령의 문구 | `import`, `import sql f`(2) |
| 10 | `validate`의 인자 수가 틀릴 때 새 사용법 | `check-naming`·`export-ddl`·`validate`·`import-ddl`의 그 사례들(8) |
| 11 | stdout의 요약을 쓰기 전에 찍음 | 기준 DDL 둘, 경고 등(10) |
| 12 | 종료 2의 차례를 바꿈(폴더 검사를 파일보다 먼저) | "a missing file comes before a folder that is not empty"(1) |
| 13 | `Statements:`의 `not read`에 `unsupported`를 더함 | 경고가 나는 글, 읽지 못한 문장(2) |
| 14 | 디코딩의 `ignoreBOM: true`를 뺌(기본값은 BOM 하나를 뗀다) | BOM 둘(1) |

살아남은 변이는 없다.

**단계 11** (11.4의 일곱을 하나씩 넣고 해당 `.dbtest.ts`를 `-t`로 골라 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수)

| # | 넣은 것 | 실패한 것 |
| --- | --- | --- |
| 1 | 서버가 없음: 두 주소를 `127.0.0.1:1`로(`ERDMAKER_TEST_POSTGRES_URL`, `ERDMAKER_TEST_MYSQL_URL`. 컨테이너는 다른 리뷰어가 쓰고 있어 내리지 않았다) | 두 파일 모두 실패(종료 1). 문구는 도우미의 것: `Cannot connect to postgres://postgres:***@127.0.0.1:1/postgres in 32 s: timeout expired`, `Cannot connect to mysql://root:***@127.0.0.1:1/ in 32 s: connect ETIMEDOUT`. `beforeAll`이 실패해 Vitest는 그 파일의 테스트 10개를 "skipped"로 보이지만 실행은 실패다(F06의 테스트와 같은 꼴) |
| 2 | MySQL `text`의 식 기본값을 리터럴로(`takesNoLiteral`의 줄을 지움) | MySQL 2의 셋(3). 서버가 `ER_BLOB_CANT_HAVE_DEFAULT`, errno **1101**로 거부 |
| 3 | `SERIAL`의 품은 키를 하나 더 넣음(`addSerialKeys`가 키를 두 번 넣는다. `MODIFY`가 한 번 더인 것과 같은 결과) | MySQL 2의 `SERIAL`(1): ``UNIQUE (`id`)``가 2번 |
| 4 | `MATCH SIMPLE` 뒤의 `ON DELETE`를 버림(`column.ts`) | MySQL 2의 FK(1): `NO ACTION` ≠ `CASCADE` |
| 5 | serial 되돌리기를 끔(`restoreSerials`가 바로 돌아감) | PostgreSQL 1·2(2): 서버가 없는 시퀀스로 거부(`42P01`) |
| 6 | 생성기의 PostgreSQL 글(스키마 하나)에 `SELECT pg_catalog.set_config('search_path', '', false);` | PostgreSQL 4(1): `3F000`(no schema has been selected to create in) |
| 7 | MySQL 카탈로그의 FK 수 질의가 다른 데이터베이스의 FK도 셈 | 처음에는 **살아남았다**(서버에 FK가 있는 다른 데이터베이스가 없었다). 테스트 3에 비어 있는 `_linked`의 다섯 수가 0이라는 단언을 더한 뒤 MySQL 3(1)이 실패한다 |

살아남은 변이는 없다(7은 단언을 더해 잡았다). PostgreSQL은 카탈로그가 데이터베이스마다라 (7)의 꼴이 없다.

### 시간

(단계 8, 10, 11, 12: 시간 테스트의 잰 값, 108.06초에 더한 `pnpm test`의 시간과 고쳐 적은 예산, `pnpm test:db`의 시간)

- **단계 8 (2026-12-01, WSL2)**: `pnpm test` 137.24초(관문 안. 108.06초에 +29.2초, 단계 7의 113.10초에 +24.1초). 예산 +55초 안이고 단계 10에 약 26초가 남는다. 되풀이(5장 명령, 혼자): `import.perf.test.ts` 15번 모두 통과, 가장 빠른 값의 범위 363 테이블 PostgreSQL 140.4~155.2 ms·MySQL 114.7~123.8 ms(한도 1,000 ms의 16% 아래), 비 PostgreSQL 2.06~2.19·MySQL 2.04~2.21. `import-large.perf.test.ts` 5번 모두 통과, 2,000 테이블 PostgreSQL 819.2~848.9 ms·MySQL 650.5~663.3 ms, 16 MiB PostgreSQL 590.8~615.7 ms·MySQL 799.2~854.6 ms(한도 5,000 ms의 17% 아래). 70%를 넘은 것은 없다. 파일 하나를 혼자 돌리면 `import.perf.test.ts` 약 9.2초, `import-large.perf.test.ts` 약 20.5초다. `synthetic.test.ts`는 약 3초(가져오기 넷과 검증·내보내기), `areas.test.ts`의 새 여덟은 약 2초다(둘 다 `unit`이라 다른 파일과 함께 돈다).
- **단계 9 (2026-12-01, WSL2)**: `pnpm test` 143.47초(108.06초에 +35.4초, 단계 8에 +6.2초). 예산(약 163초) 안이고 단계 10에 약 19.5초가 남는다. 앞서 변이 실행 바로 뒤에 돈 관문에서는 같은 수에 166.76초였다(되풀이해 잰 값이 아니다). 새 파일을 혼자 돌린 테스트 시간의 합: `roundtrip.test.ts` 약 6.1초(대체 스키마 넷이 약 5.3초), `issues.test.ts` 약 3.7초(괄호·`CASE` 10만 개 약 2.8초), `editor.test.ts` 약 3.7초(대체 스키마 둘의 `resync`). `unit`이라 다른 파일과 함께 돈다.
- **단계 10 (2026-12-01, WSL2)**: `pnpm test` 141.53초(관문 안. 108.06초에 +33.5초. 단계 9의 143.47초와 흔들림 안에서 같다). `import-ddl.test.ts`는 혼자 11.67~11.80초(테스트 시간 합 약 11.4초, 사례 60개. 어림 6~8초보다 길다: 사례가 35개 남짓이 아니라 60개다). 다른 파일과 함께 돌아 전체 시간에 그만큼 더해지지 않았다. 예산(약 163초) 안이고 약 21.5초가 남는다. F7 정리 커밋의 관문은 시간 테스트 되풀이 20번 바로 뒤라 165.94초였다(되풀이해 잰 값이 아니다).
- **단계 11 (2026-12-01, WSL2)**: `pnpm test:db`(4파일, 34테스트: F06 24 + 새 10)를 잇달아 세 번: 120.49초, 200.82초, 201.01초(전에는 약 5초). 거의 모두 MySQL에 363 테이블을 넣는 두 테스트다: 1(가져와 내보낸 글)은 52.97초·133.18초·133.24초, 4(원래 글)는 48.56초·48.54초·47.69초. PostgreSQL의 같은 넣기는 1.0~1.24초다. MySQL 서버(compose 그대로)는 `innodb_flush_log_at_trx_commit=1`, `sync_binlog=1`, `log_bin` ON이라 DDL마다 디스크에 쓴다. `sql_log_bin = 0`의 견주기(같은 날 차례로, `mysql.dbtest.ts` 혼자): 없이 1이 64.75초·4가 57.23초(파일 129.44초), 있으며 55.23초·47.89초(파일 109.33초). 처음(테스트별 한도 없이) 1은 60초 한도에서 끊겼다(정리까지 84.67초). 둘째·셋째 실행의 1이 133초로 는 까닭은 확인하지 못했다(같은 서버를 다른 리뷰어가 쓰고 있었다). 240초 한도 안이다. CI의 작업 `db`의 시간은 PR에서 리드가 본다.
- **단계 11 리뷰 대응 (2026-12-01, WSL2)**: `pnpm test:db`(4파일, 38테스트) 한 번 **133.90초**(`time`으로 2분 13.8초). MySQL의 363 테이블 둘이 53.7초·52.4초, 새 테스트 5는 MySQL 기준 DDL 6.4초·덤프 표본 4.4초, PostgreSQL 둘이 0.06초씩이다. 두 240초 한도는 그대로다. 장부가 만든 데이터베이스 6개(PostgreSQL 2, MySQL 4)가 끝에 남지 않았다.
- **단계 12 (2026-12-01, WSL2)**: `pnpm test` 142.34초(관문 안. 108.06초에 +34.3초, 예산 +55초 안). 되풀이(5장 명령, 혼자): `import.perf.test.ts` 15번 모두 통과(파일 9.11~9.28초), `import-large.perf.test.ts` 5번 모두 통과(파일 19.56~20.04초). `pnpm test:db`(컨테이너는 떠 있던 것, 4파일 38테스트) 한 번 종료 0, **134.13초**(`vitest` 135.60초). `CLAUDE.md`에는 `pnpm test` 약 2분 20초(142초), `pnpm test:db` 약 2분 15초(134초. 겹친 실행은 단계 11의 약 3분 20초까지)를 적었다.
- **최종 리뷰 대응 (2026-12-01, WSL2)**: `pnpm test` 145.79초(관문 안. 단계 12의 142.34초와 흔들림 안). 시간 테스트는 리드의 지시대로 한 번씩(혼자): `import.perf.test.ts` 4 통과(파일 9.21초, 가장 빠른 값 PostgreSQL 153.0 ms·MySQL 120.1 ms), `import-large.perf.test.ts` 4 통과(파일 20.14초, 가장 빠른 값 2,000 테이블 PostgreSQL 819.7 ms·MySQL 686.2 ms, 16 MiB PostgreSQL 628.0 ms·MySQL 859.3 ms). 같은 때 제품 코드만 `HEAD`로 되돌려 돌린 값은 147.3·119.0·809.5·687.7·651.3·866.8 ms로 흔들림 안에서 같다. 옛 빌드와 새 빌드를 번갈아 돈 비교(가장 빠른 값 7회)에서 수가 가득한 MySQL 16 MiB 글이 1.00~1.01배, PostgreSQL 16 MiB 0.99~1.01배, MySQL 363 테이블 0.97~0.99배다(수의 자리마다 끝 글을 묻던 첫 판은 1.26배라 아래 P4처럼 고쳤다).

### 덤프 표본과 생성기의 상수

(뜬 명령과 이미지 버전, 분석의 글과 다른 줄의 종류, SHA-256과 `counts`를 적은 때와 다시 정한 때)

- **생성기의 상수 (단계 8, 2026-12-01)**: 8.3대로 가져오기의 "문제 0, 엔터티 363, `validateModel` 통과, 내보내기 오류 없음" 넷(방언 × 변형)이 통과한 것을 본 뒤에, 같은 실행에서 찍은 값을 `synthetic.test.ts`에 적었다. 씨앗 20261201, 363 테이블. SHA-256(UTF-8): PostgreSQL 하나 `2a5eb857a5f3787dad8ea6ff667492c8f24fce4ee5dcd775feb8da0d6dd2902c`(587,900자), PostgreSQL 둘 `1b7ebcb5ccea1a58928b4b72560c044d3316e2cfe8c507f4df8c6adb47dbc21a`, MySQL 하나 `20f4a58f43c2e29e93e131df7e8cc39a9c0797b795dddd6437703525d667f1e8`(398,633자), MySQL 둘 `44f7e041475d66ac1e7a5ac47eb72c499e8a0ed550e557417bd9db0c97a72551`. `counts`(넷 모두): 엔터티 363, 속성 4,041, PK 363, `alternate` 42, `inversion` 152, 관계 478, 주제영역 13. 문장: PostgreSQL `imported` 6,172·`ignored` 186(둘 변형 189: `set_config`와 `CREATE SCHEMA` 둘), MySQL `imported` 726·`ignored` 3. `unsupported`·`unparsed`는 0. 스펙 2장의 4(임시 생성기: 컬럼 4,109, FK 427, 영역 11)와 다른 것은 생성기가 달라서다.
- **덤프 표본 (단계 9, 2026-12-01)**: 떠 있던 `docker-compose.test.yml`의 컨테이너(`postgres:17.11`, `mysql:8.4.13`)에서 `erdmaker_1ad4b3f649e8`(16진 12자)을 만들어 기준 DDL을 넣고 FR-14의 명령으로 떴다(`docker compose exec -T` 안의 `pg_dump -U postgres --schema-only`, `mysqldump -uroot -p… --default-character-set=utf8mb4 --no-data`. 넣을 때의 `mysql`에도 `--default-character-set=utf8mb4`). 두 데이터베이스는 지웠다(끝에 두 서버의 `erdmaker_%` 목록이 비어 있음을 봤다). 명령은 `fixtures/README.md`에 있다. `shop.pg_dump.sql` 688줄·16,735바이트, `shop.mysqldump.sql` 205줄·9,144바이트(스펙 2장의 3의 줄 수와 같다). 한글 주석이 깨지지 않았다(`file`: UTF-8). 관문의 경로 무늬에 걸리는 것이 없다(MySQL 머리의 `Host: localhost`와 데이터베이스 이름은 걸리지 않는다). 분석의 글(`docs/handoff/ddl-import-analyze/shop.*.sql`)과 `diff`: `pg_dump`는 `\restrict`·`\unrestrict`의 글 두 줄만, `mysqldump`는 `-- Host: … Database:`의 데이터베이스 이름과 `-- Dump completed on`의 시각 두 줄만 다르다. 문장은 `pg_dump` 106(읽음 81, 조용히 25), `mysqldump` 68(읽음 20, 조용히 48)이고 둘 다 문제가 없다.

### 멈추고 물은 것, 고친 기대값, 계획과 달라진 점, 리뷰 대응

(구현자 규칙으로 멈춘 것과 리드의 답, 스펙의 기대값이 틀려 같은 조건으로 고친 것, 리뷰의 지적과 대응 커밋, 임시 파서와 견준 결과의 수)

- **단계 8**: 멈추고 물은 것이 없다. 제품 코드(`ddl-import/`)는 고치지 않았다: 생성기의 네 글이 처음부터 문제 0개로 가져와졌고 검증과 내보내기에도 오류가 없었다. **계획과 다른 점**: 생성기(8.2)를 조건 테스트(8.1)보다 먼저 짰다. 그래서 8.1의 테스트가 실패하는 것을 구현 전에 보지 못했고, 대신 8.5의 변이 1~4가 조건·글 모양·상수의 테스트가 실패하는 것을 보였다. 상수는 8.3의 차례(조건과 "문제 0" 뒤)를 지켰다. 생성기 파일과 테스트는 그 폴더의 이름을 읽지도 가져오지도 않는다(테스트는 그 낱말을 `'spi' + 'kes'`로 적는다).

- **단계 9**: 멈추고 물은 것이 없다(9.4의 일곱이 모두 스펙이 말한 `code`로 거부됐다). 제품 코드(`ddl-import/` 아래의 `.ts`)는 고치지 않았다: 9.2~9.5의 테스트가 처음부터 제품 쪽에서 통과했고, 실패한 둘은 테스트 쪽의 잘못이었다(위 "정한 세부"). 그래서 9.7의 변이로 실패를 봤다. **계획과 다른 점**: 9.6의 "구현"이 없다. 편집기의 대체 스키마는 넷이 아니라 둘(PostgreSQL 하나 변형, MySQL 둘 변형)이다(AC-13의 "대체 스키마의 모델", 계획의 "둘"). **리드가 맡긴 것**: 단계 8의 살아남은 변이 7(건너뛰는 문장의 토큰을 글 끝까지 배열에 모아 둠)을 잡는 구조 테스트를 `lexer.test.ts` "렉서와 문장: 단계 9 메모리"에 두 방언으로 더했다. `Lexer.prototype.next`를 감싸(`vi.spyOn`은 결과를 쥐고 있어 쓰지 않는다) 토큰마다 `WeakRef`를 남기고, `INSERT` 2,000문장을 생성기에서 하나씩 꺼낸 뒤(생성기는 열린 채, 글이 끝나기 전) 새 작업에서 `node:v8`의 `--expose-gc`와 `vm`의 `gc()`로 모으면 살아 있는 토큰이 11개(한 문장의 토큰 수) 이하다. 시간을 재지 않는다. 확인: `splitStatements` 안에 배열을 두고 `finish()`가 버리는 토큰을 모으게 한 변이에서 두 테스트가 살아 있는 토큰 20,001·22,000개로 실패하고, `finish()`가 문장 안에서만 쥐고 다음 문장 전에 놓는 변이(FR-02가 허락하는 꼴)는 통과한다. `pnpm test` 두 번에서 흔들리지 않았다.

- **단계 8 리뷰 대응 (리뷰 FAIL. 결정은 D-06 "단계 8 리뷰" 행 둘(커밋 `9554d99`), 커밋 "Address the stage 8 review")**. 결과는 바뀌지 않는다: 고치기 전(`a2dfc76`)의 `tables.ts`와 고친 것으로 기준 DDL 둘, 덤프 표본 둘, 대체 스키마 넷, 손으로 쓴 글 넷, 씨앗을 정한 임의의 `SET search_path`·`USE`·`CREATE`·`DROP`·`ALTER`·FK 글 600개(모두 612개)를 가져와 `issues`·`counts`·`serializeModel`을 이은 SHA-256이 같았다.
  - **R1** `tables.ts`: 단계 6 대응이 `put`과 `DROP TABLE`에서 이름의 캐시된 경로를 모두 훑던 것(새 제곱 시간)을 고쳤다. 이름마다 마지막 `DROP` 뒤로 넣은 스키마의 목록(`puts`)과 `DROP` 수(`drops`)를 두고, 캐시된 경로는 다음 찾기 때 제 위치부터 그 목록을 따라잡는다(`DROP`이 있었으면 다시 찾는다). `put`과 `DROP`은 경로 수와 상관없다. 구조 테스트(`tables.test.ts` "테이블과 이름: 단계 8 리뷰", N = 1,000): `z.t` 뒤에 `SET search_path = s<k>`·`USE s<k>`와 `DROP TABLE IF EXISTS t`를 N번, `CREATE TABLE s<k>.t`를 N번 한 글에서 `schemasLookedAt` ≤ 10 × 줄 수(두 방언. 고치기 전 코드로는 1,001,000으로 실패). 경로가 만든 뒤와 지운 뒤를 보는 테스트 하나를 더했다.
  - **R2** `statements.ts`: `splitStatements`에 선택 인자 `work`를 두어 남긴 토큰(`pull(true)`)을 센다(`import.ts`는 넘기지 않는다). `lexer.test.ts` "렉서와 문장: 단계 8 리뷰": 테이블 하나와 토큰 약 200개의 `INSERT` 10,000개, 뷰 하나의 글에서 남긴 토큰 ≤ 8 × 문장 수 + 읽는 문장의 토큰(두 방언). **단계 9의 메모리 테스트와 두 변이**: `finish()` → `pull(true)`(문장 안에서만 쥠)는 단계 9의 `WeakRef` 테스트가 잡지 못하고(다음 문장 전에 놓으므로) 이 카운터 테스트가 잡는다. "건너뛴 토큰을 바깥 배열에 모음"은 단계 9의 테스트가 잡고(살아 있는 토큰 20,001·22,000개) 이 카운터는 잡지 못한다(카운터는 `kept`만 센다). 둘을 함께 둔다.
  - **R3** `synthetic.test.ts` "대체 스키마: 단계 8 리뷰": MySQL의 모든 컬럼 줄에 ` NOT NULL`이나 ` DEFAULT `가 있고 기본값 없는 NULL 허용 컬럼은 ` DEFAULT NULL `이다(G1). PostgreSQL의 글 기본값은 `'x'::bpchar`(`char`)나 `'x'::character varying`(`varchar`)이고 둘 다 나온다(G3). 생성기는 고치지 않았다(상수 그대로).
  - **R4** `import-large.perf.test.ts`: 16 MiB 관문이 구간 밖에서 `counts.statements.ignored` = 머리 글의 `ignored` + `INSERT` 수를 단언한다(`INSERT`는 10,000개 넘게).
  - **살아남은 변이**(넣어 그 테스트만 실패함을 봤다): F3(`list?.some` → `list?.slice(0, 1).some`) → `foreign-keys.test.ts` "FK와 관계: 단계 8 리뷰"의 MySQL 같은 이름 FK 둘과 인덱스(`inversionKeys` 0). F4(`onlyZeroOrOne.get(column)` → `get(link.children[0]!)`) → 같은 `describe`의 PostgreSQL 사례(`foreign-key-mixed-nullability`가 `x`의 둘뿐). F6(짧은 경로 갈래의 `break`를 뺌) → `tables.test.ts`의 `SET search_path = a, b` 뒤 FK의 부모가 `a.t`. F13(자릿수를 다 쓴 뒤의 커서 저장 둘을 뺌) → `ids.test.ts` "테이블과 이름: 단계 8 리뷰"(막힌 `ak_2`~`ak_9`로 `give('ak')` 10,000번, `candidatesTried` ≤ 5N). R1의 고친 곳에 넣은 변이 셋(옛 `put`의 훑기를 되살림, 따라잡기를 건너뜀, `DROP`의 무효화를 뺌)도 각각 실패했다. **F7(`canonicalPath`를 건너뜀)은 R1 뒤에 살아남는다**: 리뷰가 준 테스트(`SET search_path = s0`·`DROP TABLE IF EXISTS t` 1,000번 뒤 `CREATE TABLE s<k>.t` 1,000번)를 더했지만, `put`이 경로를 훑지 않게 된 뒤로는 같은 내용의 경로가 배열마다 따로 캐시돼도 찾기 한 번의 일이 그 경로를 만든 `SET`의 길이를 넘지 않아 세는 값이 늘지 않는다(늘어나는 것은 캐시 항목 수, 곧 메모리뿐이고 문장 수에 선형이다). 결과에 닿지 않는 변이라 테스트를 더 만들지 않았다(리드에게 알렸다).
  - 시간 테스트 되풀이(5장 명령): `import.perf.test.ts` 15번, `import-large.perf.test.ts` 5번 모두 통과. 관문(`stage=9`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **164파일 통과·1 건너뜀(165), 5435 통과, 3 건너뜀, 139.42초**. `tables.test.ts` 89 → 94, `lexer.test.ts` 294 → 296, `ids.test.ts` 85 → 86, `foreign-keys.test.ts` 133 → 135, `synthetic.test.ts` 66 → 68.
  - **F7을 정리함 (D-06의 마지막 행, 커밋 "Settle the search-path canonicalisation")**: 단계 6 리뷰의 L6 입력(스키마 `s0`·`s1`에 `p`가 있고 `SET search_path = s<k % 2>`와 `REFERENCES p`의 테이블을 n번)으로 걸음 6(`resolveForeignKeys`)의 일을 셌다. `canonicalPath`가 있을 때 n = 5,000·10,000·20,000·40,000에서 `schemasLookedAt` 2, `foldedNames` 2n + 2, 캐시 항목 2였고, 지운 판(경로를 그대로 키로)에서는 `schemasLookedAt` n, `foldedNames` 3n, 캐시 항목 n이었다(부모는 모두 `s<k % 2>`로 같다). 처음 찾기 한 번은 그 경로의 스키마 수(`SET` 문장의 길이)보다 많이 보지 않으므로 지운 판도 글의 길이에 선형이다. 그래서 D-06대로 `canonicalPath`(와 `paths`·`canonical` 두 맵)를 지웠다. MySQL은 FK마다 새 `[]`를 주지만 경로가 비어 찾기 한 번에 보는 스키마가 0이다. 결과는 바뀌지 않는다: `ddl-import/`의 테스트가 모두 통과한다(F7이 살아남았던 것과 같다). 시간 테스트 되풀이: `import.perf.test.ts` 15번, `import-large.perf.test.ts` 5번 모두 통과. 관문(`stage=9`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **164파일 통과·1 건너뜀(165), 5435 통과, 3 건너뜀, 165.94초**(수는 단계 8 리뷰 대응 뒤와 같다. 시간은 바로 앞에 시간 테스트 되풀이 20번을 돌린 뒤라 단계 9의 139.42~143.47초보다 길다. 단계 10에서 다시 잰다).

- **단계 10에서 멈추고 물은 것 (구현자 규칙 (2), 리드의 답은 결정 기록 D-06)**: (Q1) FR-13의 `modelId`는 "그 슬러그"인데 `slugify`가 `@erdmaker/core`의 공개 이름이 아니다 → `index.ts`에서 내보내고 `core-entry.test.ts`에 테스트를 더한다. (Q2) `--out`의 경로 중간이 파일(`ENOTDIR`)이면 → 표 그대로 없는 폴더로 보고 가져온 뒤 `Cannot write <dir>: …`(종료 2), 가져오기 오류가 있으면 종료 1. (Q3) `<dir>`의 `stat`·`readdir`가 다른 까닭으로 실패하면 → `importDdl` 전에 `Cannot write <dir>: <describeError>`(종료 2). 리드가 더 고친 것: 디코딩은 `ignoreBOM: true`로 BOM을 남겨 `importDdl`이 하나만 떼게 하고, BOM 둘로 시작하는 파일의 테스트를 둔다(내가 적은 "BOM 하나를 뗀다"는 스펙의 `TextDecoder` 기본값이 떼는 것을 말한 것이었고, 그러면 `importDdl`이 하나를 더 떼어 CLI와 API가 달라진다). 답마다 테스트가 있다.
- **단계 11에서 멈추고 물은 것 (계획 단계 11의 "위험", 리드의 답은 결정 기록 D-06)**: MySQL에 363 테이블을 넣는 것이 `vitest.db.config.ts`의 `testTimeout` 60초를 넘었다(원래 글 66.3초, 가져와 내보낸 글은 60초에서 끊김). 답: (가) 그 두 테스트에만 테스트 파일 안의 한도(240초), 설정은 그대로. (나) 테스트 연결에서만 `SET SESSION sql_log_bin = 0`을 재어 보고 도우면 남긴다(남겼다. "시간"). 글을 줄이거나 설정·compose를 고치지 않는다. 그 밖에 손으로 쓴 MySQL 기본값 테스트의 기대값 하나를 스펙을 다시 읽고 고쳤다: 괄호를 벗긴 식은 `'x'`다(FR-06의 MySQL 괄호), 처음 적은 `('x')`가 틀렸다.
- **단계 10 리뷰 대응 (리뷰 FAIL, 테스트의 빈틈만이고 제품 결함 없음. 결정은 D-06 "단계 10 리뷰" 행, 커밋 "Address the stage 10 review")**. `packages/cli/src/import-ddl.test.ts`에 `describe` "단계 10 리뷰"의 테스트 6개만 더했다(`main.ts`는 고치지 않았다). 리뷰가 남긴 `main.ts`의 변이 다섯을 하나씩 넣고 `cli`를 다시 빌드해 이 파일(66개)을 돌린 뒤 되돌렸다. 괄호는 실패한 테스트 수: M2 `subjectAreas: noAreas === 0` → `true`: 스키마 `s0`·`s1`의 두 테이블에서 기본은 주제영역 둘(`subject-areas/s0.yaml`, `s1.yaml`, stdout `2 subject area(s)`), `--no-subject-areas`는 `all.yaml` 하나(1). M3 따로 준 값의 `value === ''` 검사를 뺌: `--out ''`과 `--dialect ''`가 사용법 오류이고 아무것도 쓰지 않음(2). M6 `readInput`의 `ENOTDIR`를 뺌: 파일을 지나는 경로 `<파일>/x`가 `Not a file`(1). M17 `!isFile()` → `isDirectory()`: `/dev/null`이 `Not a file`(1). M18 `-`로 시작하는 다른 인자의 사용법 줄을 뺌: `-x.sql`이 사용법 오류(1). 리뷰의 글에 있던 주제영역 경로 `subjectAreas/`는 실제 폴더 `subject-areas/`로 적었다. 단계 관문(`stage=11`)과 증명은 아래 "기준선과 단계별 수"의 단계 11 행 다음 줄에 적는다.
- **단계 11 리뷰 대응 (리뷰 FAIL, 테스트의 빈틈만이고 제품 결함 없음. 결정은 D-06 "단계 11 리뷰" 행, 커밋 "Address the stage 11 review")**. `packages/core/src/testing/ddl-import/`의 세 파일만 고쳤다(제품 코드, 설정, compose는 그대로). **D1** `postgresql.dbtest.ts` 테스트 2: 넣은 뒤 카탈로그의 키 수가 `{ primaryKeys: 2, uniqueKeys: 1 }`(글의 `parent_pkey`와 `child.id`의 컬럼 `PRIMARY KEY`, `parent.code`의 컬럼 `UNIQUE`). **D2** 방언마다 테스트 5(`test.each` 두 행: 기준 DDL, 덤프 표본): 원래 글을 넣고 카탈로그의 줄을 읽은 뒤 데이터베이스를 비우고 가져와 내보낸 글을 넣어 다시 읽어 `toEqual`로 견준다. 줄은 `catalog.ts`의 `postgresCatalog`·`mysqlCatalog`가 낸다: 컬럼마다 타입(PostgreSQL `format_type`, MySQL `COLUMN_TYPE`), NULL 여부, 기본값(`pg_get_expr(adbin)`, `COLUMN_DEFAULT`), PostgreSQL `attidentity`·`attgenerated`, MySQL `EXTRA`. 제약(PK, UNIQUE, FK)마다 PostgreSQL `pg_get_constraintdef`, MySQL 제약 종류와 `KEY_COLUMN_USAGE`의 컬럼·참조 컬럼, `REFERENTIAL_CONSTRAINTS`의 `UPDATE_RULE`·`DELETE_RULE`. 제약 이름은 넣지 않는다. 줄을 정렬해 견주므로 다르면 다른 줄이 보인다. 단언은 컬럼 35줄, 제약 12줄 초과도 본다. **카탈로그의 차이는 0이다**(두 방언, 두 글 모두. 리뷰어가 잰 것과 같다). 한 개씩 넣는 데이터베이스 둘 대신 같은 데이터베이스를 그 사이에 비운다. PostgreSQL은 `pg_dump` 글의 `\restrict`·`\unrestrict`(psql의 명령) 줄을 빼고 넣고, 그 글이 비운 `search_path`를 `RESET ALL`로 되돌린 뒤 읽는다. `resetPostgres`도 처음에 `RESET ALL`을 한다. **D3** 대조: PostgreSQL `parent.code`, MySQL `sc.sp_id`가 NULL 허용으로 읽힌다. **D4** `SET SESSION sql_log_bin = 0`의 오류가 `errno` 1227(`ER_SPECIFIC_ACCESS_DENIED_ERROR`)이면 넘어가고 다른 오류는 던진다. **변이**(하나씩 넣고 `-t ' [25]: '`로 두 파일의 테스트 2·5만 돌린 뒤 되돌렸다. 제품 코드는 `src`에서 바로 돌아 빌드가 필요 없다. 괄호는 실패한 테스트): (1) `column.ts`의 컬럼 `UNIQUE`의 `column.keys.push(key)`를 뺌: PostgreSQL 2(D1의 상수)와 MySQL 2 셋 (2) `referentialAction`의 `cascade` → `restrict`: 두 방언의 5 넷과 MySQL 2(`DELETE_RULE`) (3) `SET NULL` → 언제나 `set-default`: 두 방언의 5 넷 (4) 기본값을 버림(`import.ts` 단계 11에서 `attribute.default`를 넣지 않음): 두 방언의 5 넷과 MySQL 2(괄호 기본값) (5) 컬럼의 `NOT NULL`을 무시: 두 방언의 5 넷 (6) `postgresNotNull`·`mysqlNotNull`이 언제나 `true`: D3의 대조로 PostgreSQL 2와 MySQL 2(NOT NULL) (7) `sql_log_bin` 대신 없는 변수를 설정(오류 1193): 파일이 실패(종료 1). 같은 변이에서 넘어가는 `errno`를 1193으로 바꾸면 테스트가 돈다(1227의 길을 흉내 냄. root가 아닌 사용자는 만들지 않았다). 모두 실패를 보고 되돌렸다.
- **단계 1에서 멈추고 물은 것 넷 (구현자 규칙 (2), 리드의 답은 결정 기록 D-06, 커밋 `9697270`)**. 스펙 글은 문서 단계 전에 리드가 고친다. 답마다 테스트를 넣었다.
  1. MySQL 조건부 주석이 글 끝까지 닫히지 않음(부록 A.1의 조건부 주석 행과 FR-02의 "닫히지 않은 것"): 닫히지 않은 주석이다. `unparsed-statement` 하나, 자리는 그 `/*!`(`/*M!`), 이유 `unterminated comment`. 앞의 끝난 문장은 그대로이고, 남은 문장에 토큰이 없어도 내며, 남은 문장은 읽지 않는다. 열린 조건부 주석 안의 `/*!숫자`는 겹쳐 세지 않고 공백이며 첫 `*/`가 닫는다. 안의 보통 `/* … */`는 자기 `*/`로 닫힌다. 테스트: `lexer.test.ts` "렉서와 문장: 주석"의 겹침과 보통 주석, "닫히지 않은 것"의 조건부 주석, `statements.test.ts`의 조건부 주석 세 글.
  2. "대문자로"(부록 A.2의 `CREATE <다음 낱말을 대문자로>`, FR-10의 `unsupported-alter`의 `<표시>`): ASCII `a`~`z`만 바꾼다(`statements.ts`의 `asciiUpper`). 테스트: `CREATE straße_é x`가 `CREATE STRAßE_é`.
  3. 넷 이상 이은 이름과 `.` 뒤가 이름이 아닌 것(부록 A.2의 "한정이름 … 셋까지", "읽을 수 없으면 읽는 문장"): 한정이름을 읽지 못한 것이다(B). `CREATE TABLE`이면 읽는 문장이고, 이름을 기억하는 다른 행은 분류가 그대로이고 기억하지 않는다. 문법 오류의 자리와 문구는 단계 2에서 부록 A.3의 규칙으로 정한다. 테스트: `CREATE TABLE a.b.c.d (x int)`, `CREATE TABLE a. (x int)`, `CREATE TABLE a.b.c.d AS SELECT 1`이 읽는 문장, PostgreSQL `CREATE VIEW a.b.c.d AS …`가 기억 없는 알림, `ALTER TABLE a.b.c.d OWNER TO x`가 읽는 문장.
  4. `COPY` 데이터의 끝 줄과 CR(부록 A.1의 "`\.`뿐인 줄", FR-01의 줄): `\.`뿐인 줄이나 `\.` 뒤에 U+000D 하나만 있는 줄이 끝이다. 테스트: CRLF의 `COPY` 두 곳(`lexer.test.ts`, `statements.test.ts`)과 `\. `·`\.x`가 끝이 아닌 것.

- **단계 2에서 멈추고 물은 것 (구현자 규칙 (2), 리드의 답은 결정 기록 D-06, 커밋 `89a420e`)**. 답마다 테스트를 넣었다.
  1. 괄호 깊이에 `[`·`]`도 드는가: 든다. `a int[] DEFAULT ARRAY[1, 2]`가 읽힌다(`grammar.test.ts` 기본값).
  2. 한정된 이름의 `unknown-table`·`duplicate-table`의 자리: 한정이름의 첫 토큰(`tables.test.ts` "the place of unknown-table…").
  3. 찾은 객체의 `<t>`·`<c>`: 정의된 철자(MySQL의 `Con`/`CON`, `A`/`a`).
  4. `ALTER … SET DEFAULT`에도 기본값의 검사(빈 값, `()`, 이어 쓴 리터럴, 끊긴 식)가 든다: `SET DEFAULT 1 +`는 `+`에서 읽지 못한다.
  5. `SET search_path = ""`는 `an empty quoted identifier`.
  6. `duplicate-column`으로 버린 컬럼의 절(키, FK, `CHECK`의 경고)도 함께 버린다.
  그리고 작은 것 넷(가장 바깥 `CASE`, MySQL `NOT DEFERRABLE`, 너그러운 꼬리, `SET NOT NULL foo`)과 D-06 3의 자리(위 "정한 세부")를 리드가 받았다. 그 뒤에 둘을 더 물었고 리드가 둘 다 받았다(D-06, 커밋 `c2f1319`): `SET search_path = U&'a'`의 자리는 `&`, MySQL의 읽을 때 경고의 `<t>`는 결정 54의 맞춘 철자가 아니라 테이블이 만들어질 때의 철자다(`tables.test.ts` "a warning while reading names the schema as its table was made…"가 `shop.b`와 모델의 `Shop`을 본다).
- **단계 5에서 멈추고 물은 것 (구현자 규칙 (2), 리드의 답은 결정 기록 D-06)**: 이름 없는 `SERIAL`의 품은 키가 FR-07 둘째 무리의 "입력에 나온 순서"에서 어디인가. 답은 (가) 적힌 키들 뒤(FR-05 "`alternate`들의 끝에")다: `CREATE TABLE t (id SERIAL, b int, KEY id (b), UNIQUE (b))`에서 `UNIQUE (b)`가 `ak`, 품은 키가 `ak_2`다. 테스트: `types.test.ts` "an unnamed serial key comes after the written unnamed keys (D-06)".
- **단계 5의 테스트 먼저**: 새 테스트와 늘린 테스트를 담은 세 파일을 구현 전에 돌려 144개가 실패했다(통과한 것은 키가 결과에 닿지 않는 사례다). 구현 뒤 실패한 하나는 테스트의 잘못이었다(PostgreSQL에서 인용하지 않은 `t_AK`는 `t_ak`로 접힌다. 인용으로 고쳤다).
- **단계 6**: 멈추고 물은 것이 없다. 스펙의 글로 정했다고 본 셋을 "정한 세부"에 적었다: 풀기 2의 자식 먼저, 고리 아래의 자식(고리의 성분만 자기 글자 규칙), FK의 옵션 경고는 버려지는 FK에도(FR-01 165행). 테스트를 먼저 써서 구현 전에 돌렸다: 새 테스트와 늘린 테스트를 담은 세 파일에서 140개 실패(통과한 것은 관계와 이주가 없어도 맞는 사례다). 리드의 알림(D-06 "단계 5 리뷰: 결함 셋")대로 관계는 글에 적힌 차례로 `giveNamedIds`에 넘긴다.
- **단계 2의 테스트 먼저**: `ids.test.ts`는 구현 전에 실패를 봤다(파일 없음). 파서는 `grammar.test.ts`·`tables.test.ts`·`statements.test.ts`의 새 사례보다 먼저 짰다(계획과 다르다). 그 대신 새 세 파일을 단계 1의 `import.ts`(읽는 문장을 세기만 하는 판)로 돌려 실패를 봤다: 420개 가운데 350개 실패(통과한 70개는 단계 1의 54개와 읽는 문장이 아닌 것만 보는 사례다). 기대값은 스펙의 글에서 옮겼다.

- **단계 3에서 멈추고 물은 것 (구현자 규칙 (2), 리드의 답은 결정 기록 D-06)**. 답마다 테스트를 넣었다(`types.test.ts` "a column with no type takes the words alone (D-06)", "only the final defaults of remaining tables share a sequence (D-06)" 셋).
  1. 타입 토큰이 없는 PostgreSQL 컬럼의 `ADD GENERATED … AS IDENTITY`: 앞 공백 없이 그 낱말들(가).
  2. serial 되돌리기의 (4) "입력 전체": 끝에 남은 테이블의 컬럼과 그 마지막 기본값만(가).
  그리고 결과가 글로 정해지거나 바뀌지 않는다고 본 넷(정리를 컬럼의 토큰으로, 매개변수 꼴이 아닌 괄호는 나머지, (다)의 첫 낱말, 시간대 낱말 뒤의 경계)을 알렸고 리드가 받았다(위 "정한 세부").

- **단계 1 리뷰 대응 (리뷰 FAIL, 결정은 D-06 커밋 `209abac`, 대응 커밋 "Address the stage 1 review")**.
  - 제품의 결함 하나: MySQL 끝 글의 견주기가 낱말 글자마다 `startsWith`라 O(글 × 끝 글)이었다(FR-15). `lexer.ts`의 `DelimiterMatcher`가 끝 글이 정해질 때부터 글을 한 번만 훑는 KMP로 끝 글이 시작하는 자리를 찾는다(렉서는 자리를 앞에서 뒤로만 묻는다. 앞 자리를 다시 물으면 바로 견준다). 견준 글자 수를 `delimiterSteps`로 세어 테스트가 글 길이의 두 배 이하를 본다. 끝 글 4,000자(마지막만 다름)와 2백만 자의 글은 선형일 때만 테스트 시간 안에 끝난다(시간을 단언하지는 않는다).
  - D-06의 셋: `CREATE TEMP|TEMPORARY <x>`의 표시는 `CREATE TEMPORARY <다음 낱말을 대문자로>`이고 낱말이 아니면 `CREATE TEMPORARY`다(단계 1의 테스트 "is CREATE TEMPORARY TABLE"을 이 표시로 고쳤다). 열 목록 뒤의 짝 없는 `)`가 깊이를 0 아래로 내리면 그 뒤에서 CTAS의 `AS`를 찾지 않고 읽는 문장이 되며, 테이블 옵션의 짝 없는 닫는 괄호를 문법이 거부한다(`CREATE TABLE: unexpected ")"`). `COPY`의 데이터는 첫 낱말이 `COPY`이고 괄호 깊이 0에서 낱말 `FROM` 바로 뒤에 낱말 `STDIN`이 있을 때 연다(단계 1의 테스트 "the statement after COPY … FROM stdin data is classified"의 `WITH (FORMAT csv)` 사례를 데이터가 있는 꼴로 고쳤다).
  - D-06 Q1(괄호 깊이에 `[`·`]`)을 분류기에도 맞췄다: CTAS를 찾는 깊이와 `ALTER TABLE`의 동작을 나누는 깊이.
  - 살아남은 변이 아홉(0x80, `--` 뒤 U+001F, `\uDFFF`, 달러 꼬리표의 첫 글자, 조건부 주석의 첫 자리, CTAS 검사의 깊이 0, `RESET` 뒤 `(`, 문제 정렬의 `code`, BOM 하나)마다 `lexer.test.ts` "렉서와 문장: 단계 1 리뷰"에 테스트를 더하고 그 변이를 넣어 실패를 봤다(각 1개 실패). 고친 것의 변이도 넣어 봤다: `startsWith`로 되돌림(긴 끝 글 테스트가 시간 초과로 실패), 깊이 0 아래에서 멈추지 않음과 테이블 옵션의 짝 없는 `)`를 받음(각 1), `COPY`를 끝 두 낱말로(6), 깊이를 보지 않음(1).
  - 관문(`stage=2`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **152파일, 4120 통과, 2 건너뜀, 109.31초**. `lexer.test.ts`는 271 → 291이다.

- **단계 4**: 멈추고 물은 것이 없다. 테스트를 먼저 써서 구현 전에 돌렸다: 새 테스트와 늘린 테스트를 담은 세 파일의 527개 가운데 180개 실패(통과한 것은 단계 3까지의 사례와 기본값이 없어도 맞는 사례다). 기대값은 FR-06, FR-10, AC-03, AC-06의 글에서 옮겼다.

- **단계 2 리뷰 대응 (리뷰 FAIL, 결정은 D-06 "단계 2 리뷰" 행, 커밋 "Address the stage 2 review")**.
  - **P1 짝이 다른 괄호**(결함): `cursor.ts`의 `Brackets`가 `(`는 `)`로, `[`는 `]`로만 닫는다. `parseStatement`가 문장 전체에서 짝이 다른 첫 닫는 토큰을 찾아 문법 오류(`unexpected "<토큰>"`)로 내되, 파서가 낸 문법 오류나 값의 문제가 더 앞이면 그것이 이긴다(FR-02의 "가장 앞인 것"). 그래서 괄호 묶음을 찾는 `rest()`와 컬럼 목록의 닫는 괄호 찾기는 짝이 다른 닫는 토큰에서 던지지 않고 거기서 묶음을 끝낸다(던지면 묶음 안의 더 앞선 오류를 가린다). 분류기: `CREATE TABLE`의 컬럼 목록이나 그 뒤에서 짝이 다른 닫는 토큰을 만나면 CTAS를 찾지 않고 읽는 문장이다(D-06의 "0 아래"와 같다). `ALTER TABLE`에 짝이 다른 닫는 토큰이 있으면 조용한 동작뿐이어도 읽는 문장이다(파서가 거부한다). `COPY`의 `FROM stdin` 깊이는 그대로 둔다. 테스트: `grammar.test.ts` "렉서와 문장: 단계 2 리뷰"의 "짝이 다른 괄호"(`CREATE TABLE t (a int];`이 1:22, `numeric(10,2]`, `CHECK (a > 0]`, `CREATE INDEX i ON u (b];`, `ALTER TABLE … ADD CHECK`, `OWNER TO x(]`, MySQL 키, 기본값 둘, CTAS 셋, 더 앞선 오류, 짝이 맞는 것).
  - **P2 컬럼 찾기**(결함, FR-15): 테이블마다 접은 이름의 맵 `columnIndex`. **P3 `search_path`**(결함): 테이블과 가져오지 않은 이름을 접은 테이블 이름 → (스키마 없음, 접은 스키마 → 테이블)로 두고, 경로마다 한 번 만든 "스키마 → 첫 자리" 맵(경로 배열마다 `WeakMap`에 둔다)으로 그 이름을 가진 스키마들만 본다. `DROP TABLE`은 찾은 테이블 하나를 지운다. 회귀 테스트는 시간을 재지 않고 `Catalog`가 접은 이름의 수(`foldedNames`)를 센다(이전 코드는 컬럼마다, 경로의 스키마마다 접었다): 컬럼 1,001개에 `ADD`·`MODIFY` 2,000개, 스키마 1,000개의 경로에 `COMMENT ON` 1,000개가 각각 문장 수의 10배 이하다. 이 둘은 `tables.test.ts`에서 `Catalog`를 직접 부른다(결정 13의 "나머지는 `importDdl`로"에서 벗어난 점이다. 결과에 닿지 않는다).
  - **P4** `SET search_path TO DEFAULT`·`= DEFAULT`(인용하지 않은 낱말, 값 전체)는 처음 상태(빈 목록)로, 인용된 `"default"`는 스키마다. 목록 안의 인용하지 않은 `DEFAULT`는 그 토큰에서 문법 오류이고 목록은 그대로다(리드에게 물어 (A)로 받았다). **P5** MySQL `ADD COLUMN after int`: 끝의 `FIRST`·`AFTER <컬럼>`은 컬럼 이름과 타입 뒤(이름 다음 둘째 토큰부터)에서만 찾는다. **P6** `NULL`과 `NOT NULL`은 나중 것이 이긴다(두 방언. PostgreSQL이 거부하는 글이다). **P7** `unsupported-alter`의 표시: 첫 토큰이 낱말일 때만 대문자로 하고 둘째 낱말을 붙인다. 아니면 원문 그대로다. 테스트는 같은 `describe`의 넷.
  - **P8** `DelimiterMatcher`의 `at < this.floor` 갈래: 그 갈래에서 던지게 바꾸고 `ddl-import/` 테스트 전부와 무작위 MySQL 글 30만 개(끝 글, 주석, 따옴표, 조건부 주석, `DELIMITER` 조각)를 돌려 한 번도 닿지 않아 지웠다(렉서는 자리를 앞에서 뒤로만 묻는다).
  - **살아남은 변이**(테스트마다 그 변이를 넣어 실패를 봤다): M18 → `lexer.test.ts` "렉서와 문장: 단계 2 리뷰"(1). M04·M06·M07·M09 → `tables.test.ts` "테이블과 이름: 단계 2 리뷰"의 "살아남은 변이"(각 1. M07은 지운 `break` 대신 "스키마 없는 것도 지움", M09는 "가져오지 않은 이름을 빈 경로로 찾음"을 새 코드에 넣어 봤다. M07은 있던 DROP 테스트 둘도 실패). M13·M14·M26 → `grammar.test.ts`의 "살아남은 변이"(각 1). **M22는 같은 변이다**: 컬럼 절의 `switch`에 `default`가 없어 `case 'enforced': break;`를 지워도 하는 일이 같다. 동작을 고정하는 테스트(두 방언)는 두었다. 고친 것의 변이도 넣었다: 짝 검사 없음(8), 분류기의 CTAS 검사(2), 조용한 `ALTER`(1), 컬럼 훑기(1), 경로의 맵을 찾을 때마다 다시 만듦(1), `DEFAULT` 되돌리기 없음(3)과 목록 안 허용(2), 어디서나 `FIRST`·`AFTER`(2), `NULL`이 이기지 않음(2), 언제나 대문자(2).
  - 관문(`stage=4`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **154파일, 4613 통과, 2 건너뜀, 107.13초**. `grammar.test.ts` 272 → 308, `tables.test.ts` 72 → 79, `lexer.test.ts` 291 → 292.

- **단계 3 리뷰 대응 (리뷰 FAIL, 제품 결함 없음. 결정은 D-06 "단계 3 리뷰" 행과 그 뒤 리드의 답 둘, 커밋 "Address the stage 3 review")**.
  - **C1** serial 되돌리기의 조건 (4): 남은 테이블의 컬럼마다 마지막 기본값의 토큰에서 `nextval` 부름을 모두 센다(`build/serial.ts`의 `nextvalCalls`: 낱말 `nextval`(ASCII 대소문자 무시, 한정은 `pg_catalog`만) 바로 뒤가 `(`이고 그 뒤가 값 있는 글 리터럴이면 그 값을 시퀀스 이름으로 읽는다). 기본값 안 어디든 센다(`coalesce(nextval('s'), 0)`, `nextval('s' || '')`도. `nextval(x)`는 아니다. 리드에게 물어 받았다). 되돌릴 후보는 전처럼 기본값 전체가 `::regclass` 꼴인 컬럼이다.
  - **C2** FR-04 (다)의 타입 이름: 타입 글자의 첫 조각이 낱말(ASCII 소문자로 견줌)이나 인용된 식별자(값 그대로)이고 바로 뒤가 `.`이 아닐 때만 그 이름을 본다(`build/nullability.ts`의 `typeName`). `"serial"`은 NOT NULL, `"SERIAL"`, `public.serial`, `"public".serial`, `serial.serial`은 아니다. 단계 3 "정한 세부"의 "(다)의 첫 낱말은 괄호 깊이 0의 첫 낱말"을 이것이 바꾼다. 타입 조각(`TypePiece`)이 인용된 식별자의 값을 든다. MySQL도 같은 함수로 `serial`을 본다.
  - **C3** 부록 B의 이름 경계: 렉서의 `isWordPart`(U+0080 이상, `$`)를 내보내 `type-table.ts`가 쓴다. `inté`, `int$x`, `integerä`, `int€`, MySQL `textä`는 그 이름이 아니다.
  - **C4** 배열: 이름과 매개변수(PostgreSQL의 시간대 낱말 포함) 다음 토큰이 `[`이거나 낱말 `array`면 배열이다(앞의 공백 하나와 상관없다. 리드에게 물어 "매개변수 뒤"로 받았다): `integer []`, `integer ARRAY`, `integer array[3]`, `numeric(10,2) []`, `varchar(10) ARRAY`, `timestamp with time zone []`. `integer arrayx`는 아니다.
  - **살아남은 변이**(테스트마다 변이를 넣어 실패를 봤다. `types.test.ts` "타입: 단계 3 리뷰"): 1(`$`) → "부록 B의 이름 경계"의 `int$x`(이제 렉서의 함수라 렉서에서 `$`를 빼면 렉서 테스트 넷도 실패하고, `type-table.ts`에서만 `$`를 빼면 `int$x` 하나가 실패한다). 2(`[`·`]`를 세지 않음) → `int[generated always as identity]`(1). 3(첫 토큰) → C2의 새 코드에서 "한정을 보지 않음"(`serial.serial`, `"serial".bigserial` 2)과 "인용된 식별자를 보지 않음"(`"serial"`, `"bigserial"` 2). 4(MySQL에 serial 이름들) → `bigserial`(1). 5(`c.end()` 없음) → `nextval('s x'::regclass)`(1). 6(eof 검사 없음) → `nextval('s /*'::regclass)`(1). 고친 것의 변이: `::regclass` 꼴만 셈(7), 아무 한정이나 받음(1), 배열을 붙은 `[`로만(6), 경계를 ASCII로(4).
  - 관문(`stage=4`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **154파일, 4650 통과, 2 건너뜀, 107.20초**. `types.test.ts` 260 → 297.

- **단계 4 리뷰 대응 (리뷰 FAIL, 결정은 D-06 "단계 4 리뷰" 행과 그 뒤 리드의 답, 커밋 "Address the stage 4 review")**.
  - **P1 TEXT 계열의 첫 낱말**(결함): 렉서의 `isWordPart`로 자른다. MySQL `textä`, `text$`, `blobé`의 `DEFAULT 'x'`는 리터럴 `x`다. 단계 4 "정한 세부"의 `[A-Za-z0-9_$]`를 이것이 바꾼다.
  - **P2 `SET DEFAULT`의 값 검사**(결함): `column.ts`의 `readDefault(c, action)` 하나가 `DEFAULT` 절과 `SET DEFAULT`를 읽는다. 다른 것은 `DEFAULT` 절만 멈춤 낱말에서 멈춘다는 것뿐이다. 닫히지 않은 `CASE`는 그 `CASE`, 닫히지 않은 괄호는 FR-02의 "토큰이 모자람"(정의나 동작 뒤의 토큰, 문장이 끝났으면 마지막 토큰과 `unexpected end of statement`)이다. `ALTER TABLE … ADD COLUMN a int DEFAULT f(1`도 같다. 짝이 다른 괄호는 단계 2 리뷰의 검사가 맡는다.
  - **P5는 리드가 거두었다**: `SET DEFAULT`는 FR-06대로 동작의 끝까지이고 멈춤 낱말을 보지 않는다(PostgreSQL 17.11이 `SET DEFAULT 'b' COLLATE "C"`, `SET DEFAULT 1 IS NOT NULL`을 받는다). 단계 4의 테스트는 그대로다.
  - **P3** MySQL `DEFAULT (())`와 `SET DEFAULT (())`: 괄호를 벗긴 값이 `()`이면 빈 기본값이다(자리는 안쪽 `)`). **P4** `sequence-not-imported`: 기본값 안 어디든 `nextval` 부름이 있으면 컬럼마다 하나(단계 3 리뷰 C1의 `nextvalCalls`. 한정은 `pg_catalog`만, 다음 토큰이 `(`. "어디든"은 리드에게 물어 받았다): `nextval ('q')`, `pg_catalog.nextval('q')`, `coalesce(nextval('q'), 0)`, `nextval(x)`는 경고, `nextvalue('q')`, `other.nextval('q')`, `nextval + 1`은 아니다. **P6** 열린 `CASE`가 없는 괄호 깊이 0의 `END`는 그 토큰에서 문법 오류다(두 자리 모두. `f(END)`는 식).
  - 리뷰어의 판정기(`zz-review.test.ts`, 커밋하지 않았다)를 잠시 `ddl-import/`에 두고 돌려 235개 모두 통과한 뒤 지웠다.
  - **살아남은 변이**(`defaults.test.ts` "기본값: 단계 4 리뷰"의 "살아남은 변이". 변이마다 넣어 실패를 봤다): 1 → PostgreSQL `boolean DEFAULT 0`·`'0'`(2). 2(`nextval` 다음 `(`를 보지 않음, P4에 맞춰 옮김) → `nextval + 1`(1). 3 → `NULL + 1` 두 방언과 `NULL::int::text`(3). 4 → `'1.0'`, `+1`, `'01'`(3). 고친 것의 변이: ASCII 첫 낱말(2), 닫히지 않은 괄호 검사 없음(4), 닫히지 않은 `CASE` 검사 없음(5), 안쪽 `()` 검사 없음(2), 맨 앞의 부름만 봄(1, `0 + 1 + 2 + nextval('q')`), 짝 없는 `END`를 받음(5).
  - 관문(`stage=4`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **154파일, 4691 통과, 2 건너뜀, 107.34초**. `defaults.test.ts` 188 → 229.

- **단계 5 리뷰 대응 (리뷰 FAIL, 결정은 D-06 "단계 5 리뷰" 행 둘, 커밋 "Address the stage 5 review")**.
  - **K1** `IdNamespace.give`의 둘째 무리(막힌 ID가 있을 때): 막힌 ID의 집합마다, 바탕마다 "다음에 볼 꼬리 수"를 따로 기억한다(그 아래는 이미 썼거나 막힌 것이다). 막힘 없는 기억은 준 뒤에 쓴 꼬리를 건너 앞으로만 간다(막힌 ID는 쓰지 않았으므로 셋째 무리가 쓸 수 있다). 주는 ID는 전과 같다. 단계 5 "정한 세부"의 "그 ID를 건너뛴 때는 다음 꼬리 수의 기억을 그 자리 앞에 둔다"를 이것이 바꾼다. 회귀 테스트는 시간을 재지 않고 본 후보의 수(`candidatesTried`)를 센다: 막힌 `ak_2`로 1만 번 주면 4만 이하다.
  - **K2** `addSerialKeys`: 키를 한 번 훑어 "한 컬럼뿐인 PK·`alternate`의 컬럼" 집합과 접은 이름의 집합을 만들고, 더한 키도 거기에 넣는다. 이름 견주기는 견주는 함수 대신 접는 함수(`catalog.columnKey`)를 받는다. 회귀 테스트는 키 목록의 원소를 읽은 수를 `Proxy`로 센다(SERIAL 컬럼 2,000개에 2만 이하).
  - **K3** 셋째 무리의 "같으면 입력에 나온 순서"는 글에 적힌 차례다: `Named.order`. 키는 걸음 2·3이 만든 목록의 차례(적힌 차례, `SERIAL`의 품은 키는 그 뒤 컬럼 차례), 관계는 FK의 차례 수다. PostgreSQL `CREATE INDEX foo ON t (a); ALTER TABLE t ADD CONSTRAINT foo UNIQUE (b);`는 인덱스 `foo`, UNIQUE `foo_2`다.
  - **살아남은 변이**(테스트마다 변이를 넣어 실패를 봤다. `keys.test.ts` "키와 ID: 단계 5 리뷰"): M1(`find` → `findLast`) → MySQL `KEY k (b(10), (a+1))`의 `it has a prefix length`(1). M13·M22(K1이 옮긴 코드. 기대 ID는 스펙에서 셌다) → 막힌 `t_ak_2`와 인덱스 `ak`의 `ak_2`, 막힌 `t_ak_2`·`t_ak_3`의 `ak`, `ak_4`, …, `ak_2`. 새 코드에서 그 뜻의 변이(준 뒤 막힘 없는 기억을 `n + 1`로)를 넣으면 셋이 실패한다. 고친 것의 변이: 막힌 집합의 기억 없음(셋 꼴 각 1), 막힘 없는 기억이 막힌 ID를 건넘(6), 셋째 무리를 목록의 차례로(1), SERIAL 컬럼마다 키를 훑음(1).
  - 관문(`stage=6`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **156파일, 5018 통과, 2 건너뜀, 107.42초**. `ids.test.ts` 82 → 83, `keys.test.ts` 140 → 144, `tables.test.ts` 88 → 89.

- **수정분 재리뷰 대응 (리뷰 FAIL, 결정은 D-06 "수정분 재리뷰" 행, 커밋 "Address the review of the fix commits")**.
  - **F1** `unsupported-alter`의 표시: 둘째 토큰이 목록의 인용되지 않은 낱말이면 첫 토큰이 무엇이든 붙인다(`"x" COLUMN`). 단계 2 리뷰의 테스트 "a first token that is not a word is shown as written"은 이 답으로 기대값을 고쳤다(`"x" COLUMN`, `` `x` COLUMN ``).
  - **F2** 짝이 다른 닫는 괄호: `firstMismatch`가 그 괄호가 닫으려던 여는 토큰도 돌려준다. 문법 오류와 값의 문제 가운데 그 여는 토큰보다 **앞**에 있는 것만 짝이 다른 괄호를 이기고(그 가운데 가장 앞의 것), 나머지(괄호를 끊어서 생긴 것)는 버리고 `unexpected "<닫는 토큰>"`이다. `DEFAULT f(1 +]`는 1:36의 `]`, `ARRAY[1,)]`와 `([)`는 `)`이고 `ALTER … ADD`에서도 같다.
  - **F3** 한정되지 않은 이름 찾기: 접은 테이블 이름마다 마지막 경로에서 찾은 것과 그 자리를 기억한다(`Named.found`). 경로(배열)가 바뀌면 다시 찾고, 그 이름의 테이블이 생기면 그 스키마의 자리만 견주어 고치고, 찾은 테이블이 지워지면 잊는다. 회귀 테스트는 시간을 재지 않고 `Catalog.schemasLookedAt`(찾기가 본 스키마 수)를 센다: 스키마 1,000개마다 `t`, 1,000개의 경로, `ALTER TABLE t` 1,000개가 문장 수의 10배 이하다.
  - **F4** 배열 판정은 PostgreSQL에만: MySQL `integer ARRAY`, `varchar(10) array`는 그 이름의 타입과 날것이다. **F5** MySQL에서 괄호를 벗긴 뒤 괄호뿐인 글(`(())`, `((()))`)은 빈 기본값이고 자리는 첫 닫는 괄호다(단계 4 리뷰의 `(())`가 안쪽 `()`의 `)`, 곧 첫 닫는 괄호인 것과 같게 넓혔다).
  - **살아남은 변이**(테스트마다 변이를 넣어 실패를 봤다): 1(`<`를 `<=`로. F2 뒤의 꼴) → `ALTER … SET DEFAULT ([)`의 1:61과 `DEFAULT ([)`(1). 2(`c.i + 1`) → MySQL `ADD COLUMN text first`(1). 3(`rankOf`의 첫 자리) → `SET search_path TO r, s, r`(1). 4(`nextval`의 리터럴 검사) → `nextval("s")`(1). 고친 것의 변이: F1 되돌림(3), F2를 닫는 토큰 앞 기준으로(4), F3 기억 없음(1)·생길 때 고치지 않음(1)·지울 때 잊지 않음(1), F4 되돌림(2), F5를 길이 2로(3).
  - 관문(`stage=6`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **156파일, 5012 통과, 2 건너뜀, 107.05초**. `grammar.test.ts` 308 → 319, `tables.test.ts` 85 → 88, `types.test.ts` 329 → 332, `defaults.test.ts` 229 → 232.

- **단계 7에서 멈추고 물은 것 (구현자 규칙 (1)·(5), 리드의 답은 결정 기록 D-06)**: 부록 C의 `model.yaml` 블록은 `formatVersion: '0.1'`(작은따옴표)인데 `serializeModel`(고치지 않는 `model/`)은 `formatVersion: "0.1"`을 쓴다. 리드가 확인했다: 부록은 커밋 `307e03e`에서 `"0.1"`였고 형식만 고친 커밋 `74a2208`에서 prettier가 작은따옴표로 바꿨다. 답은 (A) `golden.test.ts`가 `"0.1"`을 기대하는 것이다(주석으로 적었다). 부록 C의 다른 블록(`layouts/all.json`, `entities/orders.yaml`)과 목록은 `307e03e`의 글과 같고(표의 칸 맞춤만 다르다) 구현의 출력과 글자까지 같다. 기준 DDL의 왕복은 두 방언 모두 바이트까지 같다(PostgreSQL 6,560, MySQL 4,767). 테스트를 먼저 써서 구현 전에 돌렸다: 새 두 파일의 69개 가운데 42개 실패(통과한 것은 영역 없이도 맞는 엔터티·키·관계·속성의 사례와 내보낸 글의 바이트다. 기준 DDL의 왕복은 단계 6까지로 이미 같았다).

- **단계 6 리뷰 대응 (리뷰 FAIL, 동작은 맞고 선형이 아닌 길 여섯. 결정은 D-06 "단계 6 리뷰" 행 둘(커밋 `7a8a69f`), 커밋 "Address the stage 6 review")**. 결과는 바뀌지 않는다: 고치기 전(`00848ff`)의 `ddl-import/`를 잠시 옆 폴더에 두고 대체 스키마 100개(씨앗 1~25 × 변형 둘 × 방언, 120 테이블)와 리뷰어의 글 18,870개를 둘 다에 넣어 `issues`·`counts`·`serializeModel`이 모두 같음을 본 뒤 그 폴더를 지웠다. 대체 스키마의 SHA-256과 `counts` 상수도 그대로 통과한다.
  - **L1** `dropForeignKeyIndexes`: 테이블마다 관계가 된 이름 있는 FK의 (접은 이름 → 자식 컬럼들) 맵을 한 번 만들고, 그 테이블의 키를 한 번 훑는다(이름은 키마다 한 번 접는다).
  - **L2** `resolveForeignKeys`: 부모마다 한 번 키의 색인(가져온 PK, 컬럼 집합 → 참조할 키: PK가 먼저, 아니면 키 목록의 첫 `alternate`)을 만든다. 컬럼 집합은 컬럼마다 준 번호를 정렬해 이은 글이다(키와 FK의 목록에는 같은 컬럼이 두 번 없다). `primaryOf`도 이 색인이다.
  - **L3** `buildRelationships`: 자식마다 `inversion`이 아닌 키의 컬럼 집합을 한 번 모아 `cardinality.child`를 맵으로 본다. **L4** 섞인 NULL 여부: 컬럼마다 "든 관계가 모두 `zero-or-one`"을 한 번만 셈한다.
  - **L5·L6** `tables.ts`의 찾기: 검색 경로를 내용으로 하나의 배열에 모으고(`canonicalPath`: 배열마다 한 번 `JSON.stringify`, `WeakMap`으로 다시 묻지 않는다) 이름마다의 캐시를 (경로 → 찾은 것과 자리)의 맵으로 바꿨다(새 테이블은 그 이름의 경로마다 자리를 견주어 고치고, `DROP`은 그 테이블을 찾은 항목을 지운다). 처음 찾을 때는 이름이 있는 스키마들과 경로의 스키마들 가운데 적은 쪽을 훑는다. MySQL이 부를 때마다 새 `[]`를 주던 것과 PostgreSQL에서 번갈아 바뀐 경로가 모두 한 번씩만 찾는다.
  - **구조 테스트**(시간 없이. `foreign-keys.test.ts` "FK와 관계: 단계 6 리뷰"의 "찾기는 맵으로", N = 1,000): 걸음 2·6·7을 `importDdl`처럼 부르는 도우미로 L1은 `foldedNames`의 늘어남 ≤ 3N, L2·L3은 키 배열의 원소를 읽은 수(Proxy) ≤ 4N, L4는 새 선택 인자 `work`(`ForeignKeyWork`, `importDdl`은 넘기지 않는다)의 걸음 ≤ 10N이고 0보다 큼, L5·L6은 `schemasLookedAt` ≤ 4N. 고치기 전의 두 제품 파일로 돌리면 다섯 모두 실패한다.
  - **살아남은 변이**(같은 `describe`의 "살아남은 변이". 변이마다 넣어 그 테스트만 실패함을 봤다): M5 → `FOREIGN KEY (a, a) REFERENCES p (x, x)`의 문구 전체(자식 쪽 `a`), M6 → MySQL `KEY f (b, a)`와 `CONSTRAINT f FOREIGN KEY (a, b)`에서 키가 남음, M9 → MySQL `KEY idx (a)`가 있어도 `cardinality`가 `{ parent: zero-or-one }`뿐, M30 → 고리 `a.id int`·`b.id varchar(10)`의 `type`이 둘 다 `integer`, M36 → MySQL `decimal(10, 2) AUTO_INCREMENT` 자식의 문제가 `auto-increment-removed` 하나(문구 전체). M23(`give`의 `advance`)은 단계 7 리뷰의 A1과 같은 함수라 그 커밋에서 고치고 테스트를 더한다.
  - 관문(`stage=8`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **161파일, 5181 통과, 2 건너뜀, 137.24초**(시간 테스트 둘이 그 안에서 통과). `foreign-keys.test.ts` 123 → 133.

- **단계 7 리뷰 대응 (리뷰 FAIL. 결정은 D-06 "단계 7 리뷰" 행(커밋 `f87d527`), 커밋 "Address the stage 7 review")**. 주는 ID는 바뀌지 않는다: 고치기 전(`592a1a3`)의 `ddl-import/`를 잠시 옆 폴더에 두고 두 `IdNamespace`에 같은 호출 96,133개(63자 가까이 잘리는 바탕들, 예약 이름, `take`, 막힌 집합 셋을 섞은 무작위)를 넣어 준 ID가 모두 같음을, 그리고 대체 스키마 100개와 리뷰어의 글 18,870개의 `issues`·`counts`·`serializeModel`이 같음을 본 뒤 지웠다.
  - **A1** `IdNamespace.give`(모든 이름 공간이 쓴다): 커서를 바탕이 아니라 **꼬리 공간**(자릿수 `d`의 꼬리가 붙는 줄기, 63자에 맞게 자른 것. 키 `<d>:<줄기>`)마다 둔다. 자릿수마다 줄기가 다를 수 있어(`_9`와 `_10`) 자릿수를 따로 센다. 한 자릿수의 꼬리가 모두 쓰였으면 커서를 그 끝으로 둔다. 막힌 집합의 커서(단계 5 리뷰 K1)도 같은 키다. 잘려 같은 줄기가 되는 바탕들(영역의 `<묶음>_<접두>`, 긴 테이블명의 엔터티, 관계)이 한 커서를 나눠 다시 2부터 훑지 않는다.
  - **구조 테스트**(`ids.test.ts` "테이블과 이름: 단계 7 리뷰"): 63자로 잘려 줄기가 같은 바탕 600개를 세 번씩 주면 `candidatesTried` ≤ 5 × 1,800이고 ID가 모두 다르며 15번째가 `<s 60개>_11`(고치기 전 코드로는 실패). **M23**(단계 6 리뷰. 같은 함수라 이 커밋에서 더했다): `give('p_c')` 5,000번이 `candidatesTried` ≤ 4N이다(`advance`를 빼면 실패, 고치기 전 코드는 통과).
  - **살아남은 변이**(`areas.test.ts` "스키마와 주제영역: 단계 7 리뷰". 변이마다 넣어 그 테스트만 실패함을 봤다): #2 → MySQL `TB_A_*`·`tb_B_*`가 영역 `a`("A", 1), `b`("B", 2). #5 → PostgreSQL `a`와 `con.b`의 `areaGroups`가 `default`, `con`(묶음은 파일이 아니다. 영역은 `con_2`). #8 → `a`만 컬럼 10개인 아홉 테이블의 `y`가 40·380·500 줄. #14 → 스키마 `a` 62자의 영역 ID가 `<a 61개>_2`, `<a 62개>`, `default`. #15 → MySQL `B_*`·`a_*`의 영역 차례가 접은 접두 순. #21(선택) → 2,501 테이블의 영역은 열이 51개(51번째 노드가 첫 줄).
  - 관문(`stage=8`) **종료 0**, 증명(`changed=()`) **종료 0**. `pnpm test` 끝 줄: **161파일, 5189 통과, 2 건너뜀, 137.23초**(시간 테스트 둘이 그 안에서 통과). `ids.test.ts` 83 → 85, `areas.test.ts` 48 → 54.

- **계획 리뷰 1회차 (Codex, REVISE. 2026-11-30)**: 주요 넷과 경미 둘을 모두 반영했다. (1) 단계 3을 혼자인 컬럼의 타입과 NULL 여부로 좁혔다: serial 되돌리기의 기본값과 `sequence-not-imported`는 단계 4로, FK를 사이에 둔 철자 견주기는 단계 6으로 옮기고 하한을 다시 나눴다(단계 6까지의 합은 같다). (2) Windows 예약 이름을 22개에서 24개로 고치고 세 파일 이름 공간과 속성·키의 사례를 더했다(결정 4, 단계 2·5·6·7). (3) 관문: 추적되지 않는 파일, `git grep --untracked`, 경로 정규식과 자기 시험. (4) 결정 33: 내보내기가 거부하는 모델의 정해진 사례(9.4)와 왕복 도우미의 "내보내기에 오류 없음" 단언. (5) 시간 예산을 108초 기준으로 다시 셈했다(어림 43.6~45.6초, 예산 +55초). (6) AC-16의 마지막 확인을 환경 변수 셋(`ERDMAKER_PRIVATE_DDL_TABLES=363`)을 준 `pnpm test` 전체로 고쳤다.

- **최종 리뷰 대응 (Codex, 주요 2·경미 3. 결정은 D-08, 커밋 "Address the final review")**. 테스트를 먼저 써서 고치기 전 코드로 돌렸다: 새 테스트 30개 가운데 25개 실패(통과한 다섯은 PostgreSQL 수의 그대로, 낱말 안의 끝 글, 짝 맞는 서로게이트 둘, 캐시의 맞음). 변이를 넣어 본 뒤 더한 다섯(`1.23`·`1e23`·`1e-5`·`1E5`의 끝 글, 긴 경로의 따라잡기)까지 35개다.
  - **P1** 이름의 쓸 수 없는 글자(FR-02 (가), 결정 50): 이름을 읽는 두 곳(`Cursor.name`과 키 요소의 이름들)이 새 `Reading.checkName`을 부른다. 인용된 이름은 빈 값과 값을, 인용되지 않은 이름은 원문(접기는 서로게이트를 바꾸지 않는다)을 본다. PostgreSQL·MySQL의 `CREATE TABLE \uD800 (id int);`가 1:14의 `unparsed-statement`(`CREATE TABLE: a character that cannot be stored`)와 `no-tables`이고, 컬럼 이름, 스키마 부분, 키 요소, `ALTER TABLE … ADD`의 컬럼 이름도 그 문장만 거부된다(`issues.test.ts` "문제와 낯선 입력: 최종 리뷰").
  - **P2** 펼쳐 넘기는 호출 넷을 반복으로 바꿨다: `Catalog.remaining`, `addConstraints`의 키, `inputTypeOf`의 identity 낱말, 영역의 `rest`. 앞의 둘은 입력 크기다: 고치기 전 코드는 스키마 13만의 `CREATE TABLE s<i>.t`(약 4 MB)와 컬럼 하나의 `UNIQUE` 13만 개에서 `RangeError`를 던졌다(12만 스키마는 통과). 스키마 13만은 `importDdl` 전체가 약 7.5초라(영역 13만) 단위 테스트는 `Catalog`까지 읽고 `remaining()`을 부른다(`tables.test.ts`. 던지던 자리다. 고치기 전 1.6초에 던졌다). `importDdl` 전체는 손으로 돌려 13만에서 문제 없이 끝남을 봤다. `UNIQUE` 13만은 `importDdl`로(방언마다 약 1.2초). 뒤의 둘은 크기가 정해져 있어(영역의 `rest`는 `SMALLEST_AREA` 미만, identity 낱말은 몇 개) 죽일 테스트가 없다.
  - **P3** 검색 경로 캐시(`Named`): 넣기는 기록(`puts`)에 하나를 더하고, 지우기는 기록을 비우고 `drops`를 올린다(둘 다 O(1)). 찾기는 기억이 없거나 지우기 전의 것이면 다시 찾고(`search`: 경로의 스키마와 그 이름의 스키마 가운데 적은 쪽을 본다), 안 본 넣기가 그 둘의 적은 쪽보다 많으면 다시 찾고, 아니면 안 본 넣기만 따라잡는다. 그래서 찾기 하나가 보는 스키마는 그 경로의 스키마 수를 넘지 않고, 경로를 많이 기억한 뒤의 넣기 N개를 경로마다 다시 보지 않는다. 리뷰의 글(`final-paths.mjs`) `schemasLookedAt`: N=1k/2k/4k에서 1.0M/4.0M/16.0M → **4.0k/8.0k/16.0k**(N=500은 2.0k). 테스트: 그 글 N=1,000·2,000에서 ≤ 4 × 줄 수(`foreign-keys.test.ts` "FK와 관계: 최종 리뷰". 고치기 전 실패), 긴 경로(스키마 1,001)를 기억한 뒤 넣기 하나와 찾기 하나를 1,000번 번갈아도 ≤ 4 × 줄 수(늘 다시 찾는 변이를 죽인다), 넣기 20개와 지우기를 사이에 둔 경로의 맞음. 앞의 구조 테스트(단계 2·6·8 리뷰와 수정분 재리뷰의 `schemasLookedAt` ≤ 10 × 줄 수, ≤ 4N)는 그대로 통과한다. 남는 한계: 긴 경로를 많이 기억해 두고 넣기와 찾기를 덩어리로 번갈면 찾기마다 그 경로 길이까지 볼 수 있다(경로와 이름 집합의 교집합을 묻는 일이라 일반으로 선형은 기대하지 않는다. 브리프의 "O(|path|)"다).
  - **P4** MySQL의 끝 글이 수 안에서 시작하면 거기서 문장이 끝난다(FR-02). 끝 글이 수가 담는 글자(`0-9 . e E + -`)로 시작할 때만(`inNumbers`), 수마다 한 번 `DelimiterMatcher.firstIn(시작+1, 끝)`으로 수 안의 첫 시작을 묻고 있으면 그 앞까지로 수를 다시 읽는다(`numberEnd(start, stop)`). `.5`의 둘째 글자와 `::`의 둘째 `:`도 끝 글이면 거기서 끊는다. `"DELIMITER 2\nSELECT 12\nCREATE TABLE ok (x int)2"`는 `ok`를 가져오고 `imported 1, ignored 2`다. 끝 글의 비교는 그대로 한 번의 KMP라 선형이다(수 2,000,000자리와 늦게 어긋나는 끝 글 4,000자의 `delimiterSteps` ≤ 2 × 길이). 수의 자리마다 묻던 첫 판은 수가 가득한 MySQL 16 MiB에서 1.26배 느려 이렇게 바꿨다(위 "시간").
  - **P5** `CLAUDE.md`의 "종료 2의 다른 줄": "쓰다가 실패한 `Cannot write`만 가져온 뒤이고 나머지는 가져오기 전이다"(FR-13).
  - **결과가 그대로임**(고치기 전 `HEAD`(`5733ad5`)의 `core` 빌드를 저장소 밖에 두고 같은 글을 둘에 넣어 `issues`·`counts`·`serializeModel` 파일을 견줬다. 끝나고 지웠다): 대체 스키마 48개(씨앗 20261201·1·2·3·7·42 × 스키마 1·2 × 방언 × 주제영역 켬·끔) 모두 같음, `HEAD`의 `ddl-import/` 테스트 파일의 글 리터럴 3,078개 × 방언 = 6,156개 모두 같음, 무작위 글자 2,000개 모두 같음, 무작위 `search_path`/`USE`/`CREATE`/`DROP`/`ALTER`/FK/`CREATE INDEX` 글 6,000개 모두 같음, 무작위 토큰 글 8,000개 가운데 4개만 다름. 다른 것은 모두 P1이나 P4로 설명된다: P1로 분류한 것은 짝 없는 서로게이트를 `Z`로 바꾸면 두 빌드가 같아지고, 그래도 다른 것은 모두 MySQL에 끝 글 `2`·`.`·`e`·`+`·`:;`·`5`·`1`이 있는 글이다(`;`·`$$`·`//`인 글은 다르지 않았다). 이 둘을 노린 글 4,000개(이름에 서로게이트, 수, 끝 글)에서 2,869개가 다르고 모두 그렇게 설명된다. 새 테스트의 글 110개 가운데 17개가 다르다(P1 10, P4 7).
  - **변이**(고친 것마다 넣어 테스트가 실패함을 봤다): `checkName`을 인용된 이름에만(10 실패), 키 요소를 인용된 이름에만(2), `remaining`·키의 펼침 되돌림(1, 2), 늘 따라잡기(2), 늘 다시 찾기(1, 테스트를 더한 뒤), 경계를 두 크기의 합으로(2), 수의 정수·소수·지수 자리의 `stop` 빼기(각 1~3, 소수와 지수의 뒤 자리는 테스트를 더한 뒤), `firstIn` 시작 +2(4), `feed` 하나 짧게(6), `.5`·`::` 되돌림, `inNumbers`의 글자 하나씩 빼기(`.`·`e`·`E`·`+`·`-` 각 1~3, `-`와 `E`는 테스트를 더한 뒤). 살아남은 것: `firstIn`의 `< to` 빼기(같은 변이다: 수 끝 뒤의 시작으로 `stop`을 줘도 수가 같다), P2의 크기가 정해진 둘.
  - 관문(`stage=12`) **종료 0**, 증명(`changed`에 5장 표의 다섯 파일) **종료 0**, "단계 10부터 더 보는 것" **종료 0**, "문서 확인" **종료 0**. 네 스크립트는 계획 파일에서 줄 그대로 떼어 `stage=0`을 `stage=12`로, `changed=()`를 다섯 경로로만 바꿔 돌렸다. `pnpm test` 끝 줄: **165파일 통과·1 건너뜀(166), 5537 통과, 3 건너뜀, 145.79초**(+35: `issues.test.ts` +14, `lexer.test.ts` +16, `foreign-keys.test.ts` +4, `tables.test.ts` +1).

### 단계 12: AC별 확인과 앞 스펙 대조표

(5장 "AC별 확인"의 명령과 결과. 2026-12-01, 모두 `pnpm build` 뒤 저장소 루트에서)

| AC | 명령 | 결과 |
| --- | --- | --- |
| AC-01 | `pnpm exec vitest run --project unit -t '기준 DDL 가져오기'` | 종료 0, 74 통과(`golden.test.ts`, `arguments.test.ts`) |
| AC-02 | `-t '왕복'` | 종료 0, 73 통과(`roundtrip.test.ts`와 이름에 "왕복"이 든 다른 `describe`) |
| AC-03 | `-t '렉서와 문장'` | 종료 0, 694 통과 |
| AC-04 | `-t '테이블과 이름'` | 종료 0, 180 통과 |
| AC-05 | `-t '타입'` | 종료 0, 690 통과(이름에 "타입"이 든 `describe` 전부) |
| AC-06 | `-t '기본값'` | 종료 0, 388 통과 |
| AC-07 | `-t '키와 ID'` | 종료 0, 144 통과 |
| AC-08 | `-t 'FK와 관계'` | 종료 0, 135 통과 |
| AC-09 | `-t '스키마와 주제영역'` | 종료 0, 54 통과 |
| AC-10 | `-t '문제와 낯선 입력'` | 종료 0, 194 통과("표의 행이 모두 있다" 포함) |
| AC-11 | `-t 'import ddl'`, "단계 10부터 더 보는 것" | 종료 0, 66 통과. 스크립트 종료 0 |
| AC-12 | `pnpm test:db`(떠 있던 `docker-compose.test.yml`의 컨테이너) | 종료 0, 4파일 38 통과, 134.13초. 컨테이너를 내린 실패는 단계 11.4의 (1)에서 봤다(다른 리뷰어가 쓰는 컨테이너라 이번에는 내리지 않았다). PR의 작업 `db`는 리드 |
| AC-13 | `-t '편집기와의 맞음'` | 종료 0, 11 통과 |
| AC-14 | `-t '대체 스키마'`, 시간 되풀이(15번, 5번) | 종료 0, 72 통과. 되풀이 모두 통과("시간"의 단계 12) |
| AC-15 | 단계 관문(`stage=12`), 증명(다섯 파일), `pnpm exec vitest run --project unit packages/cli/src/core-entry.test.ts packages/cli/src/bundle.test.ts`, 문서 확인, 12.3의 대조표 | 모두 종료 0(두 파일 11 통과). 대조표의 다섯 칸이 표시됐다 |
| AC-16 | 4장 "병합 전" | 리드와 사용자가 닫는다 |

**앞 스펙 대조표**(고친 글을 읽고 표시했다. 각 자리가 `ddl-import.md`를 가리킨다):

| 자리 | 고친 것 |
| --- | --- |
| `docs/specs/core-model-io.md` 181행(F02 FR-11) | 인자 없음과 모르는 명령의 줄을 FR-13의 첫 줄로. 괄호의 출처 설명에 "F07 스펙 FR-13이 `import ddl`과 함께" |
| `docs/specs/core-dictionary.md` 261행(F05 FR-08) | 같은 줄과 출처 설명 |
| `docs/specs/ddl-export.md` 403행(F06 FR-11 "명령이 없다") | 표 안의 줄(`\|`)을 FR-13의 첫 줄로, 끝에 F07 스펙을 가리키는 괄호 |
| `docs/specs/ddl-export.md` 7장 "F07이 기대는 것" | 끝에 "F07은 이것을 받아 F07 스펙(2장, FR-11)에 적었다" |
| `docs/specs/ddl-export.md` 9장의 2 | "F07은 `CHECK`를 가져오지 않고 경고한다(`constraint-ignored`)"와 F07 스펙 9장의 2 |

그 밖에 고친 문서: `CLAUDE.md`("지금 상태"의 F07과 `cli` 네 명령, 기술 스택의 "SQL 파서", 명령 블록과 `pnpm test`·`pnpm test:db`의 시간, `test:db`가 도는 파일, 비공개 스키마의 환경 변수 셋, 사용법 줄 두 곳, `### erdmaker import ddl …` 절), `docs/planning.md` 5.3절 "SQL 파서" 행, `docs/stage1-backlog.md`(F07 상태 줄, 범위의 CLI 문장, P5의 생성기 경로), `docs/format-v0.md`(엔터티 ID와 `nameSource`의 두 문장), 이 계획 3장의 `index.ts` 행(`slugify`. D-06).

---

마지막 수정: 2026-12-01 (최종 리뷰 대응)
상태: 단계 12/12 완료. AC-16과 최종 Codex 리뷰는 리드
