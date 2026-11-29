# F06 `ddl-export` 구현 계획

**작성일**: 2026-11-29 (계획 리뷰 1회차 반영)
**스펙**: [docs/specs/ddl-export.md](../specs/ddl-export.md) (FR-01~FR-16, AC-01~AC-15, 결정 1~43), [부록](../specs/ddl-export-appendix.md) A~C. 고정한 커밋은 `docs/handoff/ddl-export-spec.txt`(`244dcaa`)
**분석 보고서**: [docs/analysis/ddl-export.md](../analysis/ddl-export.md) · **결정 기록**: [docs/decisions/ddl-export.md](../decisions/ddl-export.md) (D-00~D-03)
**브랜치**: `feature/ddl-export` · **기준 커밋**: `docs/handoff/ddl-export-base.txt`(`46c7fd4`)
**기준선**: `docs/handoff/ddl-export-baseline.txt`(테스트 파일 127개, 2405 통과, 2 건너뜀, `pnpm test` 103.94초)
**상태**: 완료 (단계 9/9 완료)

스펙과 분석이 다르면 스펙을 따른다. 분석의 S1~S22는 스펙에 이미 들어갔다(D-03). 그래서 분석 3장의 "권고"와 9장의 "계획 전에 스펙을 고칠 것"은 낡았다. 분석에서 지금도 쓰는 것은 1장(코드의 사실), 2장(잰 수), 4장(재사용과 자리), 6장(위험)이다. 이 계획은 스펙의 규칙을 다시 적지 않는다. 구현자는 FR·AC 번호와 부록의 행으로 스펙을 찾아 읽는다. "F05 계획"은 [core-dictionary.md](./core-dictionary.md)다. 기준선 파일의 `spec:` 줄(`a405e2b`)은 잰 때의 값이고, 관문이 쓰는 스펙 커밋은 `ddl-export-spec.txt`다.

**구현자 규칙(D-00). 다음을 만나면 한쪽을 골라 구현하지 않고 멈추고 리드에게 알린다**: (1) 스펙의 두 글이, 또는 글과 AC가, 또는 본문과 부록이 서로 맞지 않는다 (2) 결과(`text`의 바이트, `counts`, 문제의 `code`·심각도·수·`file`·`path`·`message`, CLI의 stdout·stderr·종료 코드)가 달라지는 경우를 스펙이 정하지 않았다 (3) 규칙대로 했더니 오류 없는 모델에서 틀린 DDL이 나온다(DB가 거부하거나 뜻이 다르다) (4) FR-15의 표에 없는 앞 기능의 테스트를 고쳐야 통과한다 (5) 구현의 출력이 스펙 2장의 수나 부록 C의 글과 다르다. 스펙이 열어 둔 **결과를 바꾸지 않는 세부**(내부 모듈의 나눔, 일의 종류 이름, 테스트의 접속 정보)는 구현자가 한 가지로 정해 모든 자리에서 같게 쓰고 7장 "정한 세부"에 적는다. 이 계획이 미리 정한 것은 2장의 표다.

## 1. 요구사항 요약

| 요구사항 | 내용 | 단계 |
| --- | --- | --- |
| FR-01 | `exportDdl`, `DdlExport`, `DdlIssue`, `ddlDialects`, 차례, 문제의 순서, 순수함. `exportDdlProject` | 1(뼈대, 순서), 5(문제 표 전부), 7(`exportDdlProject`) |
| FR-02 | 방언 인터페이스, 중간 표현, 방언의 잘못, 세 번째 방언 | 1(모양 검사, 감싸기), 5(맡는 것), 7(세 번째 방언) |
| FR-03 | 범위, 테이블, 참조만 되는 테이블, 이름, 컬럼, 테이블 순서 | 1, 3(`linked`와 FK) |
| FR-04 | 타입 풀기, `domainSources`, 매개변수 거르기, `mapType`, 부록 A·B | 1(타입, 부록 A·B), 2(`domainSources`), 6(`indexOf` 한 번) |
| FR-05 | NULL 여부, 기본값, 물려받은 것, 주석, 쓸 수 없는 글자 | 2 |
| FR-06 | 키·인덱스, 만든 이름, 길이·글자·겹침·모호함 | 2(키 읽기, `key-column`, `key-type`), 3(FK의 만든 이름), 4(이름 검사 전부) |
| FR-07 | FK, 타입 견주기, 참조 동작, 다대다, FK 순서 | 3 |
| FR-08 | 문제의 표(26개 코드) | 1~4(조건이 생기는 단계에서 행마다), 5(행 전부의 대조) |
| FR-09 | 글의 모양, 글자 적는 법, 방언별 문장 | 1(틀, 컬럼 줄), 2(리터럴, 기본값, 주석, 키 줄), 3(FK 문장), 5(예제 전문) |
| FR-10 | 결정성 | 5 |
| FR-11 | CLI `export ddl` | 7 |
| FR-12 | 오류가 있는 모델과 드문 모양 | 1~4(행이 닿는 단계), 5(행 전부) |
| FR-13 | 실제 DB 테스트, `test:db`, compose, CI 작업 `db` | 8 |
| FR-14 | 성능, 일의 종류, 시간 관문 | 1~4(세는 자리), 6 |
| FR-15 | 앞 스펙과 테스트에서 바뀌는 것, 공개 이름 | 7(테스트 넷, 공개 이름), 8(설정), 9(앞 스펙 넷) |
| FR-16 | 형식 변경 없음, 의존성, 문서 | 모든 단계의 관문, 8(의존성), 9(문서) |

DB 스키마, HTTP API, 화면 요구사항은 없다.

### 수용 기준과 단계

AC 하나는 단계 하나에서만 닫는다. "먼저"는 그 단계에 있는 것만으로 되는 사례를 미리 쓰는 단계다. 경로는 `packages/core/src/` 아래이고(`cli`는 `packages/cli/src/`) `describe` 이름은 스펙 6장의 이름으로 시작한다(`-t '<이름>'`이 찾는다). `describe`는 한국어, `test`는 영어다.

| AC | 테스트 파일 · `describe` | 먼저 | 닫는 단계 |
| --- | --- | --- | --- |
| AC-01 | `ddl/example.test.ts` "예제 내보내기" | | 5 |
| AC-02 | `ddl/dialect-check.test.ts` "방언이 맡는 것: 방언의 잘못", `ddl/dialect-contract.test.ts` "방언이 맡는 것" | 1(잘못) | 5 |
| AC-03 | `cli`의 `third-dialect.test.ts` "세 번째 방언" | | 7 |
| AC-04 | `ddl/scope.test.ts` "범위와 순서" | 1(`linked`의 FK 문장을 뺀 전부) | 3 |
| AC-05 | `ddl/data-types.test.ts` "타입", `ddl/dialects/foreign-key-type.test.ts` "타입: 이주된 컬럼의 날것 타입" | | 1 |
| AC-06 | `ddl/columns.test.ts` "NULL, 기본값, 주석, 글자", `command/dictionary/domain-sources.test.ts` "NULL, 기본값, 주석, 글자: 색인의 도메인 출처" | | 2 |
| AC-07 | `ddl/names.test.ts` "키와 이름" | 2(`key-column`, `key-type`) | 4 |
| AC-08 | `ddl/determinism.test.ts` "결정성" | | 5 |
| AC-09 | `ddl/foreign-keys.test.ts` "FK와 참조 동작" | | 3 |
| AC-10 | `ddl/issues.test.ts` "문제와 드문 모양", `ddl/issue-order.test.ts` "문제와 드문 모양: 순서와 자리" | 1(순서, `invalid-model`) | 5 |
| AC-11 | `cli`의 `export-ddl.test.ts` "export ddl", `project/ddl.test.ts` "export ddl: exportDdlProject" | | 7 |
| AC-12 | `testing/ddl/postgresql.dbtest.ts`, `testing/ddl/mysql.dbtest.ts`(`pnpm test:db`) | 5(표 모델 도우미) | 8 |
| AC-13 | `ddl/ddl-work.test.ts` "DDL 일의 양", `ddl/ddl.perf.test.ts` | 1~4(세는 자리) | 6 |
| AC-14 | 5장의 "그대로인 것" 증명, 문서 확인, `cli`의 `core-entry.test.ts` | 7 | 9 |
| AC-15 | 5장의 단계 관문과 `dependencies` 확인, `cli`의 `bundle.test.ts` | 7 | 9 |

## 2. 분석 보고서 반영과 설계

분석에서 가져온 것: 새 코드의 자리(0장 7, 4.1) → 결정 1. CLI의 출력 길(0장 8, 4.4) → 단계 7. 재사용할 것(4.3) → 아래 표. 흐름(4.4) → 단계 1~4의 순서. 위험(6장) → 6장. 권하는 단계(9장) → 결정 2에서 다시 나눴다.

### 재사용할 코드

| 대상 | 위치(`packages/core/src/` 아래) | 쓰는 곳 |
| --- | --- | --- |
| `indexOf`(모듈을 거쳐 부른다. AC-13이 바꿔치기한다) | `command/dictionary/index-cache.ts` | 색인 한 번(단계 1) |
| `resolveWith` | `command/dictionary/resolve.ts` | 컬럼마다 타입(단계 1) |
| `readDataType`, `readPhysicalType`, `readScope`, `readText` | `command/dictionary/read.ts` | 던지지 않는 읽기 |
| `field`, `indexed`, `listed` | `validate/plain.ts` | Proxy·getter에 던지지 않는 읽기 |
| `validateModel` | `validate/index.ts` | `invalid-model`(단계 1) |
| `placeIssue`의 방법, `compareIssues`의 차례 | `validate/issues.ts` | 위치 채우기와 정렬(꼴이 달라 따로 짠다) |
| `compareCodeUnits` | `compare.ts` | 모든 정렬 |
| `joinPath` | `fs/path.ts` | `invalid-model`·`internal`의 `file` |
| `isJsonNumber` | `validate/json-value.ts` | 수 기본값 |
| `readProject`, `project/naming.ts`의 꼴 | `project/validate.ts` | `exportDdlProject`(단계 7) |
| `passedModels`, `issueLine`의 꼴, `describeError`, `folderProblem` | `packages/cli/src/main.ts` | CLI(단계 7) |
| `exampleFiles`, `EXAMPLE_DIR` | `testing/example.ts` | 예제를 쓰는 테스트 |
| `bestTime`, `expectLinearTime` | `testing/timing.ts` | 시간 테스트(단계 6) |
| `Random` | `testing/generate.ts` | 결정성의 뒤섞기(단계 5) |
| `zeroDictionaryWork`, `workByKind`의 꼴 | `testing/dictionary-work.ts` | `testing/ddl-work.ts`(단계 1) |

있던 `testing/*.ts` 도우미는 가져다 쓰기만 하고 고치지 않는다(관문이 본다).

### 계획에서 정한 것

| # | 항목 | 선택지 | 고른 것 | 이유 |
| --- | --- | --- | --- | --- |
| 1 | 새 코드의 자리 | (가) `command/ddl/` (나) `packages/core/src/ddl/` | **(나)**: `ddl/{types,export,dialect-check,read,columns,keys,links,names,issues,text}.ts`, `ddl/dialects/{postgresql,mysql,index}.ts`. `exportDdlProject`만 `project/ddl.ts` | `command/` 아래는 `source-guard.test.ts`가 한 식짜리 목록 작업을 막는다(분석 0장 7). 그 테스트와 `UNGUARDED`는 고치지 않는다. 파일 이름은 권고이고 달라지면 7장에 적는다 |
| 2 | 단계 | (가) 분석 9장의 6단계 (나) 9단계 | **(나)** 단계 1~9 | (가)는 단계 1과 2가 닫는 AC가 없고 단계 3이 FK·이름·글·기준 파일을 한꺼번에 한다. (나)는 단계 1부터 AC가 닫히고 독립 리뷰 대상(타입, FK, 이름)이 따로 선다 |
| 3 | 글을 내는 때 | (가) 중간 표현을 다 만든 뒤 단계 5에서 문장을 잇는다 (나) 단계 1부터 머리말과 `CREATE TABLE`이 나온다 | **(나)** | 단계마다 테스트가 `text`의 줄을 단언한다. 내장 방언의 `createTable`은 단계 1에 컬럼 이름과 타입, 단계 2에 `NOT NULL`·기본값·주석·키, 단계 3에 `addForeignKey`가 붙는다 |
| 4 | `domainSources` | — | `command/dictionary/dictionary-index.ts`에서 도메인 항목과 같은 반복에 더한다. `IndexedDomain`과 `dictionary-index.test.ts`는 그대로다. 새 테스트는 새 파일 `domain-sources.test.ts`에 둔다 | 스펙 FR-04, D-03의 S2. 그 파일은 source-guard의 검사를 받는다: 전개 연산자, `.map(`, `.filter(`, `.join(` 같은 한 식짜리 목록 작업을 쓰지 않고 있던 `listOf`의 `[index, entry]` 반복 안에서 한 항목씩 넣는다. `noteWork`의 칸 수는 늘리지 않는다(F05의 칸 수 단언이 그대로다) |
| 5 | 일의 종류 | (가) F03~F05의 종류를 다시 쓴다 (나) DDL용을 따로 | **(나)** `command/work.ts`에 `DdlWorkKind`와 오버로드를 더한다(F03 서명이 마지막). 이름은 `'ddl-object'`(읽은 엔터티·속성·키의 속성·링크·옮긴 속성), `'ddl-name'`(이름 공간의 찾기), `'ddl-issue'`(낸 문제), `'ddl-text'`(낸 조각의 코드 단위 수)를 권한다. 0칸은 알리지 않는다 | 스펙 FR-14. F03~F05 일의 양 테스트의 수가 그대로다. `resolveWith`가 세는 `'dictionary-lookup'`은 사전 종류라 "DDL용 칸"에 들지 않는다. 이름이 달라지면 7장에 적는다 |
| 6 | 의존성 | (가) `packages/core`의 `devDependencies` (나) 루트의 `devDependencies` | **(나)** `pg`, `mysql2`, `@types/pg`를 루트 `package.json`에. 단계 8에서만 | 스펙 FR-13, FR-16. `packages/core`·`packages/cli`의 `package.json`은 끝까지 그대로다(관문). 방법은 단계 8 |
| 7 | CI의 접속 주소 | (가) 환경 변수 둘로 준다 (나) 서비스의 포트를 compose와 같게 연다 | **(나)** 호스트 포트 55432·53306. 환경 변수는 주지 않는다 | 스펙 FR-13이 계획에 맡겼다. 로컬과 CI가 같은 기본 주소로 돌아 길이 하나다 |
| 8 | 테스트용 접속 정보 | — | PostgreSQL은 사용자 `postgres`, MySQL은 `root`. 비밀번호는 두 컨테이너에 같은 테스트 전용 글자 하나를 쓰고 compose, CI 작업, 테스트의 기본 주소 세 곳에 같게 적는다. compose는 `127.0.0.1`에만 연다 | 버리는 컨테이너의 값이다. 밖에서 닿지 않게 한다. 글자는 구현자가 정해 7장에 적는다 |
| 9 | 기준 파일 | — | `ddl/golden/shop.postgresql.sql`, `shop.mysql.sql`(스펙 6장). 단계 5에서 둔다. 방법은 단계 5.2 | 스펙 7장: 구현의 출력을 부록과 눈으로 견준 뒤에 둔다 |
| 10 | 표 모델의 자리 | (가) DB 테스트 파일 안 (나) 따로 둔 도우미 | **(나)** `testing/ddl/table-model.ts`의 방언 ID와 16진수를 받는 함수. 단계 5에서 만든다 | AC-08이 "AC-12의 표 모델과 같은 것"을 쓴다. `pg`·`mysql2`를 가져오지 않아 `pnpm test`에서 돈다 |
| 11 | `.gitattributes` | (가) `*.sql text eol=lf`를 더한다 (나) 더하지 않는다 | **(나)** | 스펙 FR-15의 새 파일 목록에 없다. CI는 ubuntu다. Windows 체크아웃의 줄 끝은 6장의 위험으로 남긴다 |
| 12 | 방언 함수의 호출 수 | — | `mapType`은 낸 컬럼마다 한 번 부르고 결과를 컬럼에 둔다(FK 견주기에서 다시 부르지 않는다). `foreignKeyType`은 이주된 날것 속성마다 한 번이다. `comparableType`은 FK의 (쌍, 날것인 쪽)마다 한 번이다 | AC-02가 수를 단언한다(예제에서 `mapType` 16번). 참조만 되는 부모의 논리 타입에는 견주기 때 `mapType`을 따로 부른다(FR-03) |
| 13 | DB 테스트의 제한 시간 (리뷰 1회차 2) | — | `vitest.db.config.ts`에 `hookTimeout: 60_000`과 `testTimeout: 60_000`. 접속 한 번의 제한은 2초(`pg`의 `connectionTimeoutMillis`, `mysql2`의 `connectTimeout`). 다시 시도는 **지난 시간으로** 30초에서 끊는다(횟수가 아니다) | Vitest 5.1.2의 기본 `hookTimeout`은 10초라 `beforeAll`의 30초 기다리기가 그 전에 끊긴다. 드라이버의 기본 접속 제한이 길면 한 번의 시도가 30초 예산을 넘긴다. 30초(기다리기) + 정리가 60초 안에 든다 |

### 제약

F05 계획 2장 "제약"을 잇는다(던지지 않는다, 사용자 데이터를 재귀로 걷지 않는다, 제곱 코드 없음, ES2022와 Node 없는 코어, 문구는 `toBe`·`toEqual`로 전체를 견준다, 시간 단언은 `*.perf.test.ts`에만, 스테이징은 경로 지정·`git add -A`와 `git clean` 금지, 단계마다 커밋 하나·영어 명령형·push와 PR 없음, 범위를 늘리지 않는다). 이 기능에서 더하거나 강조하는 것:

- **테스트를 먼저 쓴다.** 걸음마다 테스트를 쓰고 구현 전에 실패를 본다. 쓰자마자 통과하는 테스트(단계 5, 6)는 적힌 변이로 실패를 본다.
- **기대값은 스펙에서 온다.** 테스트의 기대 글자(타입, 문구, DDL의 줄)는 스펙과 부록의 글을 옮겨 적는다. 제품 코드의 출력을 붙여 넣지 않는다. 기준 파일만 예외이고 그 절차는 단계 5.2다.
- **중간 표현으로 기대값을 만들지 않는다.** 테스트는 모델의 데이터에서 직접 읽거나 값으로 적는다(FR-13). `DdlTable`을 단언하는 것은 AC-02뿐이다.
- **`ddl/` 아래의 코드는 `process`, `Date`, `Math.random`, `Intl`, `localeCompare`, `toLocale*`, Node 모듈을 쓰지 않는다**(FR-10). 정렬은 `compareCodeUnits`뿐이다. 맵을 훑는 순서로 결과를 정하지 않는다.
- **방언의 함수는 감싼 길로만 부른다**(`dialect-check.ts`). 공통 생성기의 다른 자리에서 `dialect.<함수>(`를 직접 부르지 않는다. `ddl/` 아래에 `toy`라는 글을 쓰지 않는다(AC-03).
- **고치지 않는 것**: `format/`, `packages/core/src/generated/`, `packages/core/src/validate/`, `packages/core/src/command/source-guard.test.ts`, `packages/core/package.json`, `packages/cli/package.json`, `vitest.config.ts`, 루트 `package.json`의 `scripts.test`, `spikes/`(추적되지 않는 폴더다. 읽지도 쓰지도 스테이징하지도 않는다), 스펙 두 파일, 분석, 결정 기록. 단계 8 전에는 루트 `package.json`, `pnpm-lock.yaml`, `.github/workflows/ci.yml`도 그대로다.
- **`pnpm test`에 더하는 시간은 20초까지다**(5장 "시간 테스트"의 어림 약 14초). 단계마다 잰 값을 7장에 적는다. 넘으면 겹치는 사례와 크기를 줄이고(조건은 낮추지 않는다) 그래도 넘으면 멈추고 알린다.
- **변이**: 단계의 테스트가 통과한 뒤 "깨뜨려 확인할 것"을 하나씩 넣어 그 동작을 가리키는 단언이 실패하는지 보고 되돌린다. 결과를 7장에 적는다.

### 리뷰 방식

- **단계 N의 리뷰는 단계 N+1의 구현과 함께 돈다.** 리드가 단계 N의 커밋을 `git worktree add <저장소 밖의 폴더> <커밋>`으로 떼어 리뷰어에게 준다. 리뷰어는 그 폴더에서 `pnpm install --frozen-lockfile`과 `pnpm build`를 따로 한다. 구현자의 작업 폴더를 건드리지 않는다.
- **리뷰어의 차례**: (1) 스펙과 부록만 읽는다. 구현과 구현자의 테스트를 열기 전이다. (2) 그 단계의 AC에서 기대값을 먼저 적는다(모델과 기대 `text`의 줄, 문제의 `code`·수·`path`·`message`). (3) 자기 판정기를 먼저 쓴다. 단계 1은 부록 A·B의 표를 옮긴 표 판정기, 단계 3은 FK의 컬럼 쌍과 순서, 단계 4는 이름 공간의 겹침 판정, 단계 5는 예제의 수와 순서를 모델에서 따로 세는 스크립트다. 판정기는 `packages/core/src/ddl/`의 값을 가져오지 않는다. (4) 그 뒤에 구현을 돌려 견준다. (5) **자기가 고른 변이를 넣는다**(구현자의 "깨뜨려 확인할 것" 목록을 보기 전에 고른다). 살아남은 변이는 지적이다. (6) `git diff <기준 해시> -- <FR-15 표의 파일>`로 표 밖의 단언이 바뀌지 않았는지 본다.
- **독립 리뷰 대상**: 단계 1(타입, 부록 A·B), 단계 3(FK), 단계 4(이름), 단계 5(기준 파일과 결정성). 단계 8은 리뷰어가 `pnpm test:db`를 따로 돌린다(데이터베이스 이름이 파일마다 달라 같은 컨테이너를 함께 써도 된다).
- **시간 테스트를 겹치지 않는다.** `perf` 프로젝트는 처리 시간을 견준다. 구현자의 단계 관문(`pnpm test`)과 리뷰어의 전체 테스트를 같은 때 돌리지 않는다. 리뷰어는 평소 `pnpm exec vitest run --project unit <파일>`만 돌린다. 전체 `pnpm test`나 `--project perf`는 리드에게 알리고 구현자가 관문을 돌리지 않는 때에 돌린다. 구현자도 관문을 돌리기 전에 리드에게 알린다. 겹친 것으로 보이는 시간 테스트의 실패는 혼자일 때 다시 돌려 판정하고 7장에 적는다(한도를 올리지 않는다).
- 지적은 "단계 N 리뷰 대응" 커밋으로 넣는다(실패하는 테스트 먼저). 리뷰 뒤에 코드를 고쳤으면 그 커밋을 다시 리뷰한다(D-00). 끝에 최종 Codex 리뷰를 받는다(표준 입력을 닫는다).

## 3. 영향 분석 (Dry-Run)

### 전체 위험도: 높음

새 코드가 대부분이다. 높음인 까닭은 셋이다: CI에 작업이 하나 늘고 병합이 그것에 걸린다. 루트에 개발 의존성 셋과 잠금 파일의 변경이 생긴다. CLI의 사용법 문구(공개 동작)가 바뀐다. DB 스키마, 인증 변경은 없다. 저장소에서 지우는 파일은 없다.

**파괴적 작업**: `validate`·`check-naming`에서 명령이 없거나 모를 때의 stderr 한 줄이 바뀐다(FR-11, FR-15. 스펙이 정했다). 그 밖에는 없다.

| 새 파일(`packages/core/src/` 아래, `cli`는 `packages/cli/src/`) | 위험 | 단계 |
| --- | --- | --- |
| `ddl/{types,export,dialect-check,read,issues,text}.ts`, `ddl/dialects/{postgresql,mysql,index}.ts`, `testing/ddl-work.ts`, `testing/ddl/models.ts`, `ddl/{data-types,dialect-check,scope,issue-order}.test.ts`, `ddl/dialects/foreign-key-type.test.ts` | 낮음 | 1 |
| `ddl/{columns,keys}.ts`, `ddl/{columns,names}.test.ts`, `command/dictionary/domain-sources.test.ts` | 낮음 | 2 |
| `ddl/links.ts`, `ddl/foreign-keys.test.ts` | 낮음 | 3 |
| `ddl/names.ts`(`names.test.ts`는 단계 2에서 생겼고 여기서 늘어난다) | 낮음 | 4 |
| `ddl/golden/shop.postgresql.sql`, `ddl/golden/shop.mysql.sql`, `ddl/{example,dialect-contract,issues,determinism}.test.ts`, `testing/ddl/{table-model,shuffle}.ts`, `testing/ddl/table-model.test.ts` | 낮음 | 5 |
| `ddl/ddl-work.test.ts`, `ddl/ddl.perf.test.ts`, `testing/ddl/big-model.ts` | 낮음 | 6 |
| `project/ddl.ts`, `project/ddl.test.ts`, `cli`의 `export-ddl.test.ts`, `third-dialect.test.ts` | 낮음 | 7 |
| `vitest.db.config.ts`, `docker-compose.test.yml`, `testing/ddl/{connect,postgresql.dbtest,mysql.dbtest}.ts` | 중간 | 8 |

| 고치는 파일 | 위험 | 내용 | 단계 |
| --- | --- | --- | --- |
| `packages/core/src/command/work.ts` | 중간 | `DdlWorkKind` 오버로드(결정 5) | 1 |
| `packages/core/src/command/dictionary/dictionary-index.ts` | 중간 | `domainSources`(결정 4). source-guard 검사를 받는다 | 2 |
| `packages/core/src/index.ts` | 낮음 | 값 `exportDdl`·`ddlDialects`와 타입 열(단계 1), `exportDdlProject`와 `DdlProjectResult`(단계 7) | 1, 7 |
| `packages/cli/src/main.ts` | 중간 | `export ddl`의 인자 해석, 사용법 문구, `Several models`, `Unknown dialect`, DDL 문제 줄과 DDL 출력. `Output`의 모양은 그대로다 | 7 |
| `packages/cli/src/{validate,check-naming,core-entry,bundle}.test.ts` | 중간 | FR-15의 표뿐 | 7 |
| 루트 `package.json`, `pnpm-lock.yaml` | **높음** | `scripts.test:db`, `devDependencies` 셋과 잠금 파일 | 8 |
| `.github/workflows/ci.yml` | **높음** | 작업 `db`. 있던 `check`는 그대로 | 8 |
| `docs/specs/{core-model-io,core-commands,core-relationships,core-dictionary}.md`, `docs/format-v0.md`, `CLAUDE.md`, `docs/stage1-backlog.md` | 낮음 | FR-15, FR-16 | 9 |
| `docs/plans/ddl-export.md` | 낮음 | 체크박스와 7장. 각 단계의 커밋에 넣는다 | 전부 |

지우는 파일은 없다.

**되돌리기**: 브랜치를 지우지 않는다(스펙, 분석, 계획, 결정 기록이 여기 있다). 커밋 전에는 `git restore --staged --worktree -- <경로>`와 새 파일을 경로로 하나씩 지운다. 커밋 뒤에는 구현 커밋을 뒤에서부터 `git revert`한다. 단계 8을 되돌리면 루트 `package.json`, `pnpm-lock.yaml`, `ci.yml`이 기준 커밋과 같아지고 `pnpm install --frozen-lockfile`이 전처럼 된다(작업 `db`가 사라진다). 단계 7을 되돌리면 CLI가 두 명령과 옛 사용법 문구로 돌아간다. 단계 1~6은 새 파일과 공개 이름, 색인의 맵 하나만 더하므로 되돌려도 F02~F05의 동작은 그대로다. 로컬 컨테이너는 `docker compose -f docker-compose.test.yml down -v`로 지운다. DB 마이그레이션은 없다.

## 4. 구현 순서

모든 단계는 5장의 "단계 관문"과 "그대로인 것" 증명을 통과하고 **커밋 하나**로 끝난다. 단계의 "관문" 줄은 5장의 공통 관문에 더하는 그 단계의 조건이다. 일정: 첫날 단계 1~3, 둘째 날 4~6, 셋째 날 7~9. 넘길 것 같으면 범위나 조건을 줄이지 말고 알린다.

### 단계 0: 기준선 확인

**목표**: 고치기 전의 나무가 기준선과 같고 5장의 스크립트가 적힌 그대로 돈다. 커밋은 없다. 단계별 하한은 적용하지 않는다.

- [x] 0.1 5장의 단계 관문을 `stage=0`으로, 증명을 `changed=()`로 고치기 전의 나무에서 돌린다. 둘 다 종료 0이어야 한다. `pnpm test`의 끝 줄이 기준선과 **정확히** 같아야 한다: 127파일, 2405 통과, 2 건너뜀(5장 표의 "0" 행. 단계 1의 하한 132·2504는 여기에 쓰지 않는다). 다르면 멈추고 알린다. `docs/handoff/`의 파일은 고치지 않는다.
- [x] 0.2 증명이 헛돌지 않음을 본다: 목록에 든 테스트 파일 하나에 한 줄을 더하면 종료가 0이 아니고, 기준 커밋에 없는 경로를 `changed`에 적으면 0이 아니다. 되돌린다.
- [x] 0.3 5장 "단계 9의 문서 포맷 확인"의 기준 표시를 만든다(고칠 문서마다 지금 `prettier --check`를 통과하는지 7장에 적는다).
- [x] 0.4 결과(스크립트를 고쳤는지 포함)를 7장 "기준선과 단계별 수"에 적는다.

### 단계 1: 뼈대, 방언 검사, 범위와 타입

**목표**: `exportDdl`이 머리말과 테이블마다 컬럼 이름·타입만 든 `CREATE TABLE`을 낸다. 방언의 잘못과 검증 오류가 문제 하나로 돌아온다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-01, FR-02, FR-03, FR-04, FR-08(타입과 이름 없는 것의 행), FR-09(틀), 부록 A·B · **AC**: AC-05를 닫는다(AC-02, AC-04, AC-10을 먼저) · **독립 리뷰 대상**

- [x] 1.1 **도우미**: `testing/ddl/models.ts`(손으로 만든 작은 메모리 모델을 짓는 함수: 엔터티 하나에 속성 하나, 사전 항목, `linked` 스키마. 깊이 얼려 돌려준다), `testing/ddl-work.ts`(DDL 종류와 "0칸 보고 없음").
- [x] 1.2 **테스트**: `ddl/dialect-check.test.ts`. FR-02의 표의 경우마다 `internal` 하나, 문구 전체, `text: ''`, `counts` 모두 0. AC-02가 적은 열 가지와 `<멤버>`가 인터페이스 순서로 처음 걸린 것임(둘이 함께 잘못인 방언), 글이 아닌 것(`undefined`, 객체)을 던지는 함수, 매니페스트가 없고 방언도 잘못이면 `internal`이고 `file`이 `joinPath(model.dir, 'model.yaml')`임. 이 단계에서 부를 수 있는 함수(`mapType`, `foreignKeyType`, `createTable`)의 "던졌다"와 "모양이 아니다"를 본다. 나머지 함수의 것은 그 함수가 불리는 단계(2~4)에서 이 파일에 더한다.
- [x] 1.3 **테스트**: `ddl/issue-order.test.ts`. `invalid-model`의 두 문구와 `<n>`, FR-01의 순서(`file`, 위치 없는 것 먼저, `line`, `column`, `path`, `code`, `message`)를 문제를 직접 준 정렬 함수로, `positions`의 `line`·`column`, 인용의 50 코드 포인트 경계(50은 그대로, 51은 `…`, 서로게이트 쌍을 가르지 않음).
- [x] 1.4 **테스트**: `ddl/data-types.test.ts`. 부록 A의 행마다 두 방언(표를 테스트에 옮겨 적는다. 글자, 오류의 `<타입>`과 이유, `note`), 한도의 경계(한도 값은 통과, 하나 위는 오류), 여럿 어긋날 때의 차례, `type-parameter-ignored`의 수와 순서, 날것 타입은 `mapType`이 불리지 않음, `no-type` 하나뿐, `scope: logical`이면 문제 없음, 도메인의 타입이면 `path`가 `/attributes/<i>/domain`. `ddl/dialects/foreign-key-type.test.ts`: 부록 B의 행마다 두 함수를 직접 부른 답(공백 글자 여섯, 대소문자, 손대지 않는 글의 표시 여섯, 6행에서 낱말이 남지 않는 경우, `comparableType(t)`가 `foreignKeyType(t).text`와 같음)과 AC-05의 이주 사례(모델을 거쳐. `identity-on-foreign-key`의 문구).
- [x] 1.5 **테스트(먼저)**: `ddl/scope.test.ts`. AC-04에서 FK 문장을 보는 두 문장만 뺀 전부(`logical`의 제외, `physical`과 `both`가 같은 글, 테이블 순서, `physical-name-missing`, `no-columns`, `linked` 엔터티의 `CREATE TABLE` 없음과 `counts`, 참조되지 않는 `linked` 엔터티를 읽지 않음). 빈 모델의 머리말 세 줄.
- [x] 1.6 **구현**: `ddl/types.ts`, `dialect-check.ts`, `issues.ts`, `text.ts`, `read.ts`, `export.ts`, `dialects/*`(`mapType`, `foreignKeyType`, `comparableType`, 식별자 인용, 컬럼 이름과 타입만 적는 `createTable`. 나머지 함수는 모양만 갖춘다), `command/work.ts`, `src/index.ts`(값 둘과 타입 열).
- [x] 1.7 **깨뜨려 확인할 것**: (1) 한도를 `>=`로, 한도 차례를 `scale` 먼저로 (2) MySQL `decimal`의 `scale is over the precision`을 뺌, PostgreSQL에 그것을 넣음 (3) `keyable: false`를 `longtext`에서 뺌 (4) 매개변수를 거르지 않고 `mapType`에 줌, 모델의 타입 객체를 그대로 줌 (5) 날것 타입에 `mapType`을 부름, 이주되지 않은 속성에 `foreignKeyType`을 부름 (6) 부록 B: 앞뒤 공백을 떼지 않음, 탭을 낱말 구분으로 보지 않음, 따옴표가 든 글을 고침, 6행에서 남는 낱말이 없는데 빈 글을 냄, `identity`를 `comparableType`의 경고로 씀 (7) `no-type`인 속성에 다른 타입 문제도 냄 (8) 테이블 순서를 스키마 있는 것 먼저로, `localeCompare`로 (9) `linked`를 스키마 이름이 아니라 엔터티로 판정 (10) 방언 검사를 `validateModel` 뒤로, `<멤버>`를 마지막 것으로 (11) 방언이 던진 글을 `message`에 실음 (12) 정렬에서 `path`를 뺌 (13) 인용을 코드 단위 50에서 자름.
- [x] 1.8 **검증**: 단계 관문(`stage=1`), 증명(`changed=()`). 커밋(`Add the DDL export skeleton, the dialect checks and the type tables`).

**관문**: `pnpm exec vitest run --project unit packages/core/src/ddl` 통과. 새 테스트는 `data-types.test.ts` 60개 이상, `foreign-key-type.test.ts` 14개 이상, `dialect-check.test.ts` 12개 이상, `scope.test.ts` 8개 이상, `issue-order.test.ts` 5개 이상. `-t '타입'`이 1개 이상 돈다. `pnpm test` 전체가 132파일 이상, 2504 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 부록 A의 "기억" 칸(`float` 24·25, `datetime`의 7)은 실행으로 확인되지 않았다. 단위 테스트는 표의 글자만 본다. 실제 확인은 단계 8이다.

### 단계 2: 키, NULL 여부, 기본값, 주석, 글자

**목표**: 컬럼 줄이 `NOT NULL`·`DEFAULT`·주석까지 적히고 PK·`alternate`·`inversion`이 방언대로 나온다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-04(`domainSources`), FR-05, FR-06(키 읽기, `key-column`, `key-type`), FR-08(그 행들), FR-09(리터럴, 기본값, 주석, 키) · **AC**: AC-06을 닫는다(AC-07을 먼저)

- [x] 2.1 **테스트**: `command/dictionary/domain-sources.test.ts`. 도메인 id → `{ default?, file, index }`, id가 겹치면 첫 것, `default`가 `defaultValue`의 모양이 아니면 키가 없음(`null`, 배열, `{ expression: '' }`, `NaN`), 사전 파일이 둘일 때의 `file`과 `index`, `IndexedDomain`의 모양이 그대로임, 색인을 만드는 칸 수가 `domainSources` 전과 같음(같은 모델에서 `'dictionary-index'`의 수를 값으로 적어 단언). **구현**: `dictionary-index.ts`(결정 4). `command/source-guard.test.ts`와 `dictionary-index.test.ts`가 고치지 않은 채 통과해야 한다.
- [x] 2.2 **테스트**: `ddl/columns.test.ts`. AC-06의 굵은 묶음마다 `describe` 안의 묶음 하나: NULL 여부와 `nullable-primary-key`, 기본값의 네 모양과 `-0`, 맞지 않는 리터럴(FR-05의 표의 열두 칸과 `integer`의 `1.5`. 문구 전체), 물려받은 것(도메인에 한 번, `file`·`path`·문구, 쓰는 컬럼이 없으면 읽지 않음), 날것 타입과 갈리는 방언, 식(MySQL 예외의 여덟 식과 시각 컬럼의 세 경우), MySQL의 괄호 리터럴, 글자(식별자와 리터럴의 이스케이프, CR LF, 날것 타입의 보존), `unencodable-text`의 경로와 필드(식 기본값 포함), 주석의 길이 경계 넷.
- [x] 2.3 **테스트(먼저)**: 새 파일 `ddl/names.test.ts`에 여섯 개 이상: `key-column`, `key-type` 둘(MySQL의 길이 없는 `string` PK, 두 방언의 `json` `alternate`), `logical`인 키가 빠지고 `NOT NULL`을 붙이지 않는 것, 키 줄의 모양(PostgreSQL의 `CONSTRAINT … PRIMARY KEY`와 뒤따르는 `CREATE INDEX`, MySQL의 이름 없는 `PRIMARY KEY`와 안쪽 `INDEX`), 만든 키 이름 `<테이블명>_<키 ID>`.
- [x] 2.4 **구현**: `ddl/columns.ts`, `ddl/keys.ts`, 내장 방언의 `createTable`(컬럼 줄 전부, 키, 인덱스, 주석 문장), `commentLimit`. `dialect-check.test.ts`에 `createTable`이 받는 중간 표현으로 생기는 경우를 더한다.
- [x] 2.5 **깨뜨려 확인할 것**: (1) 속성의 `default`가 있는데 도메인의 것을 씀, 날것 타입으로 덮은 속성에 도메인의 `default`를 안 씀 (2) 도메인의 `default-type`을 쓰는 속성마다 냄, 쓰는 컬럼이 모두 날것인데 냄, `logical` 속성만 쓰는데 냄 (3) `default-type`을 날것 타입이나 식에도 봄, `integer`의 `1.5`를 받음, `decimal`에 불리언을 받음 (4) MySQL: 모든 식을 괄호 없이, 모든 식을 괄호로, 시각 컬럼이 아닌데 그대로, `now(7)`을 그대로, 식을 떼어서 적음 (5) MySQL 글 리터럴의 `\`를 그대로, PostgreSQL에서 `\`를 두 배로 (6) `'`와 `"`·`` ` ``의 이스케이프를 뺌 (7) `nullable` 없는 PK 속성을 NULL 허용으로 냄, `logical` 키의 속성에 `NOT NULL`을 붙임, PK의 `logical` 속성에 경고를 냄 (8) 주석을 `definition`에서, 주석 한도를 코드 단위로, 한도를 `>=`로 (9) `unencodable-text`를 속성에 하나만, 식의 경로를 `/default`로, 문구에 목록의 자리를 넣음 (10) `inversion`을 PostgreSQL의 `CREATE TABLE` 안에, MySQL의 PK에 이름을 붙임 (11) `domainSources`를 뒤의 것으로, 전개 연산자로 만들어 source-guard가 실패하는지 (12) `-0`을 `-0`으로.
- [x] 2.6 **검증**: 단계 관문(`stage=2`), 증명. F05의 시간 테스트 `command/dictionary/naming.perf.test.ts`를 15번(`dictionary-index.ts`를 고쳤다. 5장의 명령). 커밋(`Export nullability, defaults, comments and keys`).

**관문**: `columns.test.ts` 60개 이상, `domain-sources.test.ts` 6개 이상, `names.test.ts` 6개 이상(새 파일 셋). `-t 'NULL, 기본값, 주석, 글자'`가 1개 이상 돈다. `pnpm test` 전체가 135파일 이상, 2576 통과 이상, 건너뜀 2. F05의 시간 테스트 15번 모두 통과. `pnpm lint` 통과.
**위험**: 색인의 변경이 F05의 칸 수나 시간에 닿는다. 그래서 칸 수 단언과 15번 되풀이를 이 단계에 둔다.

### 단계 3: FK, 참조 동작, 다대다, 참조만 되는 테이블

**목표**: 모든 테이블 뒤에 FK가 FR-07의 순서로 나온다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-03(`linked`), FR-06(FK의 만든 이름), FR-07, FR-08(그 행들), FR-09(FK 문장), FR-12(링크의 행) · **AC**: AC-09, AC-04를 닫는다 · **독립 리뷰 대상**

- [x] 3.1 **테스트**: `ddl/foreign-keys.test.ts`. AC-09의 굵은 묶음마다: 예제의 FK 12개의 순서와 `ORDERS`의 셋(부록 C의 글을 테스트에 옮겨 적는다), 절의 유무와 `none`, `set-default`, 자기 참조의 `note` 둘과 없는 경우 둘, `set-null-not-null`의 넷과 PK에 든 FK 컬럼, `referential-action-not-expressed`(적힌 키를 형식의 순서로), 여러 컬럼 키의 순서, `parentKey`, 고리, `foreign-key-not-physical`의 세 문구와 "키가 `logical`이면 하나뿐"(타입 견주기와 `set-null-not-null`도 없음), 서브타입 멤버, 타입 견주기(스펙의 예 문구를 문자열로, 헛경고가 없는 두 경우, 참조만 되는 부모, `unsupported`와 `note`), 다대다의 세 문구와 문제 없는 세 경우. 단일화(한 컬럼이 FK 둘에)와 세 단계 식별 관계(FR-12).
- [x] 3.2 **테스트**: `ddl/scope.test.ts`에 `linked`의 나머지 넷 이상(부모로 한 FK는 있고 자식으로 한 FK는 없음, 참조되는 `linked` 엔터티의 `physical-name-missing`과 참조되지 않는 속성에는 없음). AC-04가 닫힌다. `dialect-check.test.ts`에 `comparableType`, `referentialAction`, `addForeignKey`의 "던졌다"와 "모양이 아니다".
- [x] 3.3 **구현**: `ddl/links.ts`(엔터티마다 (링크, 부모 속성) → 속성의 맵을 한 번, 다대다의 (자식, 부모) 맵), 내장 방언의 `referentialAction`·`addForeignKey`, `counts.foreignKeys`.
- [x] 3.4 **깨뜨려 확인할 것**: (1) FK 순서를 링크 ID로만, 부모 테이블명으로 (2) 컬럼 순서를 자식의 속성 순서로(참조되는 키의 순서가 아님) (3) `parentKey`를 무시하고 PK를 참조 (4) `none`에서 절을 뺌, 키가 없을 때 `NO ACTION`을 적음 (5) MySQL `set-default`를 그대로 냄 (6) 자기 참조의 `note`를 `delete`에도, 자기 참조가 아닌 것에도 (7) `set-null-not-null`을 관계마다 하나로, PK라서 NOT NULL인 컬럼을 뺌 (8) 키가 `logical`인데 쌍마다의 오류와 타입 경고도 냄 (9) 타입 견주기: 둘 다 아는 타입인데 견줌, `comparableType`을 자식에만 부름, 문구에 줄이기 전의 글을 적음, `createTable`이 받는 `type`을 견주는 꼴로 바꿈 (10) 자식이 `linked`인 링크의 FK를 냄, 그 링크를 검사함 (11) 다대다: `linked`인 연관 엔터티를 풀지 못한 것으로, `child` 쪽을 먼저 봄, 두 끝이 같은 엔터티일 때 관계 하나로 통과 (12) 서브타입 멤버의 FK에 `ON` 절 (13) 자식 속성을 속성 목록을 훑어 찾음(단계 6의 일의 양이 잡는다. 여기서는 답이 같음을 본다).
- [x] 3.5 **검증**: 단계 관문(`stage=3`), 증명. 커밋(`Export foreign keys and referential actions`).

**관문**: `foreign-keys.test.ts` 40개 이상, `scope.test.ts`가 12개 이상으로 늘어난다(+4). `-t 'FK와 참조 동작'`과 `-t '범위와 순서'`가 각각 1개 이상 돈다. `pnpm test` 전체가 136파일 이상, 2620 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 예제가 닿지 않는 규칙(다대다, `linked`, 타입 견주기)은 분석의 생성기가 돌려 보지 않았다. 독립 리뷰가 첫 확인이다.

### 단계 4: 이름의 길이, 글자, 겹침, 스키마의 모호함

**목표**: FR-06의 네 검사가 방언의 값대로 문제를 낸다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-06, FR-08(이름의 행들), FR-12(이름의 행) · **AC**: AC-07을 닫는다 · **독립 리뷰 대상**

- [x] 4.1 **테스트**: `ddl/names.test.ts`의 나머지. AC-07의 굵은 묶음마다: 예제의 만든 이름(PostgreSQL 글에 22개, MySQL 글에 13개, 적힌 이름 넷, MySQL에 `PK_CUSTOMER` 없음), 겹침(문장마다 사례 하나. 방언마다 갈리는 것은 두 방언의 답을 함께), 여러 묶음(문구 전체), 스키마의 모호함 셋, 길이의 경계(ASCII 63·64·65, 한글 21·22, 만든 이름의 두 꼬리 문구), 글자(FR-06의 표의 행마다 걸리는 것과 통과하는 것). **스키마 이름의 수**(FR-08, 스펙 `244dcaa`): 한도를 넘는 같은 스키마 이름을 엔터티 둘이 적으면 `identifier-too-long`이 **둘**이고 저마다 자기 엔터티 파일의 `/physical/schema`다(스키마 이름마다 하나가 아니다). MySQL에서 U+0020으로 끝나는 같은 스키마 이름을 엔터티 둘이 적으면 `identifier-not-allowed`도 둘이다. 참조되는 `linked` 엔터티의 스키마 이름과 테이블명에도 두 검사가 닿는다. `dialect-check.test.ts`에 `nameKey`, `identifierProblem`의 "던졌다"와 "모양이 아니다".
- [x] 4.2 **구현**: `ddl/names.ts`(이름을 가진 객체를 글에 나오는 순서로 한 번 훑는다. 묶음마다 `nameKey` → 가장 먼저 나온 객체의 맵), 내장 방언의 `identifierLimit`·`nameKey`·`nameGroups`·`identifierProblem`.
- [x] 4.3 **깨뜨려 확인할 것**: (1) PostgreSQL의 `nameKey`를 접음, MySQL의 것을 그대로 (2) 길이: PostgreSQL을 글자 수로, MySQL을 바이트로, 한도를 `>=`로 (3) 만든 이름을 길이 검사에서 뺌, 꼬리 문구를 서로 바꿈 (4) 겹침을 묶음마다 하나씩 냄(여러 묶음 사례가 둘이 된다), 상대를 묶음 순서로 고름(`A`의 FK를 말한다) (5) 컬럼의 겹침을 첫째에도 냄, 스키마가 다른 테이블끼리도 냄 (6) 스키마 없는 테이블을 스키마 있는 것과 한 이름 공간으로(경고가 오류가 된다) (7) `ambiguous-schema`를 스키마 있는 쪽에, 양쪽에 (8) MySQL에서 PK 이름을 검사함, PostgreSQL에서 FK를 스키마 묶음에 넣음 (9) `identifierProblem`: `CTID`를 막음, 테이블명 `ctid`를 막음, 컬럼명 `PRIMARY`를 막음, 앞 공백을 막음 (10) `linked` 엔터티에 `duplicate-name`을 냄 (11) 테이블 수만큼 다시 훑어 겹침을 찾음(답이 같음을 본다. 일의 양은 단계 6) (12) **스키마 이름의 문제를 스키마 이름마다 한 번만 냄**(둘이 하나가 된다).
- [x] 4.4 **검증**: 단계 관문(`stage=4`), 증명. 커밋(`Check exported names for length, characters and clashes`).

**관문**: `names.test.ts`가 45개 이상이다(단계 2의 6개에 39개 이상을 더한다. 새 파일은 없다). `-t '키와 이름'`이 1개 이상 돈다. `pnpm test` 전체가 136파일 이상, 2659 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 여러 묶음의 규칙과 `ambiguous-schema`는 스펙 리뷰에서 가장 늦게 고쳐졌다. 독립 리뷰어의 판정기와 견준다.

### 단계 5: 예제 기준 파일, 방언이 맡는 것, 문제의 표, 결정성

**목표**: 예제의 글이 기준 파일과 바이트까지 같고, FR-08과 FR-12의 행이 모두 시험되고, 순서와 경로가 달라도 같은 바이트가 나온다. 이 단계의 테스트는 대부분 쓰자마자 통과하므로 5.6의 변이로 실패를 본다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-01, FR-02, FR-08, FR-09, FR-10, FR-12 · **AC**: AC-01, AC-02, AC-08, AC-10을 닫는다(AC-12를 먼저) · **독립 리뷰 대상**

- [x] 5.1 **테스트**: `ddl/example.test.ts`. AC-01에서 기준 파일과의 비교만 뺀 전부를 먼저 쓴다: `issues`가 `[]`, `counts`, `\r` 없음, `\n` 하나로 끝남, `\n\n\n` 없음, 머리말 세 줄, `;\n` 문장 68개와 22개(종류별 수: 10·1·45·12와 10·12), `TOTAL_AMT`·`total_amt` 없음, PostgreSQL의 `CREATE TABLE ` 다음이 언제나 `"`, 테이블과 FK의 순서가 부록 C의 두 목록, **부록 C의 SQL 블록 다섯이 `text`의 부분 글자열**(블록을 테스트에 옮겨 적는다). 줄 수 182·137과 UTF-8 바이트 수 6,560·4,767(스펙 2장의 3).
- [x] 5.2 **기준 파일**. 5.1이 통과한 뒤에만 한다. (가) 버리는 스크립트로 `exportDdl(예제, 방언).text`를 스크래치 폴더에 쓴다(저장소 밖). (나) 두 글을 처음부터 끝까지 읽어 부록 C와 눈으로 견준다: 머리말, `ORDERS`의 묶음, FK 셋, 두 순서 목록, 그리고 나머지 아홉 테이블의 컬럼·타입·NULL·주석을 예제 파일과. 분석의 임시 생성기 출력이 남아 있으면(`…/scratchpad/analyze/shop.*.sql`) `cmp`로 견주고 결과를 7장에 적는다(참고다. 없으면 건너뛴다). (다) 다르면 멈추고 알린다(구현자 규칙 5). 같으면 두 글을 `ddl/golden/`에 바이트 그대로 둔다(끝의 LF 하나, BOM 없음). (라) `example.test.ts`에 기준 파일과의 바이트 비교(`Buffer` 비교)와 "기준 파일 안에 부록 C의 블록이 있다"를 더한다. 기준 파일은 그 뒤로 손으로 고치지 않는다. 고쳐야 하면 (가)~(다)를 다시 한다.
- [x] 5.3 **테스트**: `ddl/dialect-contract.test.ts`. AC-02에서 "방언의 잘못"을 뺀 전부(기록하는 방언. 호출 수와 순서는 결정 12, `mapType`이 받은 것이 사본, `comparableType`의 결과가 `type`을 바꾸지 않음, `ORDERS`의 `columns`·`default`·`mapped`, `['A', 'B']`가 `A;\nB;\n`, `ddlDialects`가 얼려 있음과 방언 객체를 고치려는 시도). 받은 이름이 인용되지 않은 날것임.
- [x] 5.4 **테스트**: `ddl/issues.test.ts`. **FR-08의 행마다** 모델 하나(행 이름 목록으로 "표의 행이 모두 있다"를 단언한다): `code`, 심각도, 수, `file`, `path`, `message` 전체, 오류면 `text`가 `''`이고 `counts`가 모두 0. 오류 둘을 함께 알림, `positions`, AC-10의 순서 사례 둘, 여러 파일·여러 `code`의 기대 배열. **FR-12의 행마다** 사례 하나. 던지는 getter, Proxy, 얼린 모델, 호출 전후의 `toEqual`, 결과가 부를 때마다 새 객체.
- [x] 5.5 **테스트**: `testing/ddl/table-model.ts`(결정 10. FR-13의 3이 적은 것을 방언마다)와 `table-model.test.ts`(두 방언에서 오류 없이 내보내지고 `validateModel`이 통과). `testing/ddl/shuffle.ts`(씨앗을 정한 뒤섞기: 네 목록과 멤버, 모든 객체의 키 순서, `domains`, 항목의 `file`). `ddl/determinism.test.ts`: AC-08 전부(두 번 부름, 쓰고 다시 읽음, 20번 뒤섞기, 문제의 여러 벌, 자리가 바뀌어도 같은 문구, 영향 없는 필드, 속성 자리를 바꾸면 다름, `Date.now`와 `Math.random`을 던지게 함). 뒤섞은 모델이 `validateModel`을 통과함도 단언한다.
- [x] 5.6 **깨뜨려 확인할 것**: (1) 테이블 순서를 엔터티 목록 순으로, FK를 관계 목록 순으로(결정성과 예제가 실패) (2) 서브타입 멤버를 목록 순으로 (3) 도메인을 `domains`의 뒤의 것으로 (4) 묶음 사이의 빈 줄을 둘로, 끝에 빈 줄을 더함, 머리말에 모델 `name`을 넣음 (5) `;`를 방언에 맡김 (6) 오류가 있을 때 `counts`를 남김, 경고만 있을 때 `text`를 비움 (7) 기준 파일의 한 바이트를 바꿈(비교가 실패하는지) (8) `mapType`을 FK 견주기에서 다시 부름(16번이 아니게 된다) (9) 방언이 돌려준 문장의 순서를 바꿈 (10) `ddlDialects`를 얼리지 않음 (11) 문제의 `message`에 `path`의 자리를 넣음(뒤섞기에서 여러 벌이 달라진다) (12) 모델의 객체를 정렬해 제자리에서 바꿈(얼린 모델에서 `internal`).
- [x] 5.7 **검증**: 단계 관문(`stage=5`), 증명. `pnpm lint`가 기준 파일을 건드리지 않음을 본다(`prettier --check`가 `.sql`을 건너뛴다는 분석의 어림을 여기서 확인한다. 걸리면 멈추고 알린다). 커밋(`Pin the example DDL and test the issue table and determinism`).

**관문**: `example.test.ts` 10개 이상, `dialect-contract.test.ts` 8개 이상, `issues.test.ts` 45개 이상, `determinism.test.ts` 12개 이상, `table-model.test.ts` 2개 이상. `-t '예제 내보내기'`, `-t '방언이 맡는 것'`, `-t '문제와 드문 모양'`, `-t '결정성'`이 각각 1개 이상 돈다. `git diff --stat`에 기준 파일 둘이 새 파일로 있다. `pnpm test` 전체가 141파일 이상, 2736 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 기준 파일을 구현의 출력으로 만들므로 틀린 출력이 굳을 수 있다. 5.1의 수와 부록 C의 블록(스펙에서 옮긴 것), 5.2의 눈 대조, 독립 리뷰어의 따로 센 수, 단계 8의 실제 DB가 막는다.

### 단계 6: 일의 양과 시간

**목표**: FR-14의 한도가 0이 아닌 하한과 함께 시험되고 시간 관문이 있다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-04(`indexOf` 한 번), FR-14 · **AC**: AC-13을 닫는다

- [x] 6.1 **도우미**: `testing/ddl/big-model.ts`(FR-14의 모양: 엔터티 n개, 속성 15개씩, `inversion` 키 하나씩, 관계 n − 1개. 물리명과 타입이 모두 있어 `issues`가 `[]`다. `loadModel` 없이 메모리에서 만든다). 있던 `testing/big-model.ts`는 고치지 않는다.
- [x] 6.2 **테스트**: `ddl/ddl-work.test.ts`(`../command/work.js`를 바꿔치기해 종류별로 센다). AC-13의 "일의 양" 사례마다 **0이 아닌 하한 → 비 2.2 이하** 순: 엔터티 500·1,000(하한: 속성 수 이상), 한 테이블의 컬럼 1,000·2,000(전부가 키 하나에), 한 부모의 자식 1,000·2,000, 같은 컬럼명 1,000쌍·2,000쌍(문제 수 이상). 사전 파일 200·400: `../command/dictionary/index-cache.js`의 `indexOf`가 각각 한 번, DDL용 칸이 같고 0이 아님. 주석 1,000자·2,000자인 컬럼 1,000개: 비 2.2 이하. 하한은 테스트가 사례의 데이터에서 셈한다(제품 코드가 낸 수를 쓰지 않는다).
- [x] 6.3 **테스트**: `ddl/ddl.perf.test.ts`(방언마다 테스트 하나: 준비 1회 뒤 5회 중 가장 빠른 것이 1,000 ms 미만. 구간 밖에서 `counts`와 `issues: []`를 단언한다. 제한 시간을 명시하고 잰 값을 `annotate`로 남긴다). **가장 빠른 값이 700 ms를 넘으면 한도를 건드리지 말고 알린다.**
- [x] 6.4 **깨뜨려 확인할 것**: (1) `ddl/`의 `noteWork(`를 모두 `void (`로: 일의 테스트가 모두 실패 (2) 종류 하나의 호출만 지움 (3) 컬럼마다 공개 `resolveType`을 부름(`indexOf`가 한 번이 아니다) (4) 자식 속성을 링크마다 속성 목록을 훑어 찾음(한 부모의 자식 사례의 비) (5) 겹침을 앞선 이름을 모두 훑어 찾음(같은 컬럼명 사례의 비) (6) 키의 컬럼을 `indexOf`류의 배열 찾기로(컬럼 2,000개 사례의 비) (7) 글을 조각마다 `+=`로 잇고 길이만큼 다시 셈 (8) 시간 한도를 1 ms로(재는지만 본다).
- [x] 6.5 **검증**: 단계 관문(`stage=6`), 증명, 새 시간 테스트를 15번(5장의 명령). `pnpm test`가 기준선보다 얼마나 늘었는지 7장에 적고 리드에게 알린다. 커밋(`Gate the work and time of the DDL export`).

**관문**: `ddl-work.test.ts` 7개 이상, `ddl.perf.test.ts` 2개. `-t 'DDL 일의 양'`이 1개 이상 돈다. 시간 테스트 15번 모두 통과. `pnpm test` 전체가 143파일 이상, 2745 통과 이상, 건너뜀 2이고 기준선(103.94초)에 더한 시간이 20초 이하다. `pnpm lint` 통과.
**위험**: `validateModel`의 첫 호출은 스키마 컴파일로 약 3배다(분석 5장). 준비 1회를 지킨다. `validateModel`이 안에서 `indexOf`를 부르면 "한 번"의 단언이 어긋난다. 그때는 세는 자리를 낮추지 말고 멈추고 알린다.

### 단계 7: `exportDdlProject`, CLI `export ddl`, 세 번째 방언

**목표**: `erdmaker export ddl <dir> --dialect <mysql|postgresql>`이 FR-11대로 쓰고 끝난다. 코어 밖에서 만든 방언으로 예제가 나온다. · **위험**: 중간 · **상태**: 완료 · **요구사항**: FR-01(`exportDdlProject`), FR-02(세 번째 방언), FR-11, FR-15(테스트 넷, 공개 이름) · **AC**: AC-11, AC-03을 닫는다(AC-14, AC-15를 먼저)

- [x] 7.1 **테스트**: `project/ddl.test.ts`. 결과가 `validateProject`의 것과 `toEqual`(`ddl`을 뺀 값), 오류 없는 모델에만 `ddl` 키(`'ddl' in`이 `false`), 기록하는 어댑터에서 파일마다 읽기 1번, 어댑터의 실패는 거부, `loadModel`이 뺀 파일이 있는 모델에 `ddl`이 없음, `positions`가 넘어가 `line`·`column`이 있음. **구현**: `project/ddl.ts`, `src/index.ts`. `cli`의 `core-entry.test.ts`에 새 테스트(값 셋과 타입 열하나가 `@erdmaker/core`에서 가져와짐. 있던 단언은 그대로).
- [x] 7.2 **테스트**: `cli`의 `export-ddl.test.ts`(`bin`을 자식 프로세스로. AC-11의 문장마다 사례 하나: stdout·stderr 전체와 종료 코드). stdout은 `Buffer`로 받아 기준 파일과 바이트로 견준다. CR LF 사례, 경고 줄의 위치, `no-type`, 스키마 오류, 모델 둘과 넷(`, …`), 사용법 사례 아홉, `Unknown dialect`, 없는 폴더, 닫힌 출력(DDL이 수백 KB인 모델. `validate.test.ts`의 "closed output"과 같은 방법), `validate`·`check-naming`의 예제 출력이 전과 같음. **`--dialect` 바로 뒤의 토큰은 언제나 값이다**(FR-11, 스펙 `244dcaa`): `export ddl a --dialect -x`는 종료 2이고 stderr가 `Unknown dialect: -x. Usage: …` 한 줄이다(사용법 줄만이 아니다). `export ddl a --dialect --dialect`는 `Unknown dialect: --dialect. …`다. `export ddl --dialect mysql -x`(값 자리가 아닌 `-x`)는 사용법 줄이다. `export ddl --dialect a`(값이 `a`가 되어 `<dir>`이 없다)도 사용법 줄이다. `cli`의 `validate.test.ts`의 `COMMANDS_USAGE`와 `check-naming.test.ts`의 `USAGE`를 FR-11의 문구로(그것을 쓰는 두 테스트씩만 달라진다). **구현**: `main.ts`. `Output`의 모양은 바꾸지 않는다. `text`를 `\n`으로 나눠 마지막 빈 조각을 뺀 줄마다 `oneLine` 없이 `output.out`에 넘긴다(스펙 7장). 방언은 이름이 `ddlDialects`의 **자기 키**일 때만 고른다. `cli/src/main.test.ts`는 고치지 않고 통과해야 한다.
- [x] 7.3 **테스트**: `cli`의 `third-dialect.test.ts`. AC-03 전부. 장난감 방언을 만드는 함수를 그 파일 안에 정의한다. 가져오는 것은 `@erdmaker/core`, `@erdmaker/core/node`, Node 내장 모듈뿐이다(그 파일의 `import` 줄을 읽어 단언한다). `cli`의 `bundle.test.ts`에 번들 안에서 `exportDdl(모델, ddlDialects.postgresql)`을 부르는 단계를 더한다(있던 단언은 그대로).
- [x] 7.4 **깨뜨려 확인할 것**: (1) DDL을 `oneLine`을 거쳐 씀(CR LF 사례가 `\r\n` 글자로 바뀐다) (2) 글 끝에 줄바꿈을 하나 더 씀, 마지막 줄바꿈을 뺌 (3) 경고가 있으면 종료 1, 오류가 있는데 DDL을 씀 (4) 검증 오류가 있는 모델에 `[invalid-model]` 줄을 찍음 (5) `<n> error(s)`에 경고를 셈, 검증 오류와 내보내기 오류를 따로 찍음 (6) 모델이 둘일 때 첫 모델을 냄, 넷을 모두 적음 (7) `--dialect constructor`와 `--dialect toString`을 방언으로 받음(`Unknown dialect`여야 한다) (8) `--dialect=`를 빈 이름의 `Unknown dialect`로 (9) `export` 뒤가 `ddl`이 아닐 때 모르는 명령의 문구를 냄 (10) `validate`에 인자 수가 틀릴 때의 문구를 새 사용법으로 바꿈 (11) 위치 없는 문제에 `:undefined:undefined` (12) `ddl`을 `undefined` 값의 키로 둠, 모델을 두 번 읽음 (13) 장난감 방언의 한도 10에서 일부만 알림 (14) **`--dialect` 뒤의 `-x`를 "다른 인자"로 봄**(사용법 줄이 된다), `--dialect`가 마지막일 때 `Unknown dialect: undefined`.
- [x] 7.5 **검증**: 단계 관문(`stage=7`), 증명(`changed`에 5장 표의 네 파일). 커밋(`Add erdmaker export ddl`).

**관문**: `project/ddl.test.ts` 5개 이상, `export-ddl.test.ts` 25개 이상(`--dialect -x`의 사례 포함), `third-dialect.test.ts` 3개 이상, `core-entry.test.ts`에 새 테스트 1개 이상. `-t 'export ddl'`과 `-t '세 번째 방언'`이 각각 1개 이상 돈다. 5장의 "단계 7부터 더 보는 것"(`toy`와 CLI의 바이트)이 종료 0. `pnpm test` 전체가 146파일 이상, 2779 통과 이상, 건너뜀 2. `pnpm lint` 통과.
**위험**: 자식 프로세스 테스트가 `pnpm test`의 시간을 늘린다(사례마다 프로세스 하나). 사용법 사례는 한 테스트 안의 표로 묶지 않는다(실패가 어느 사례인지 보여야 한다). 대신 큰 모델은 한 번만 만든다.

### 단계 8: 실제 DB 테스트와 CI 작업 `db`

**목표**: `pnpm test:db`가 PostgreSQL 17.11과 MySQL 8.4.13에서 FR-13의 1, 2, 3을 통과하고 CI가 그것을 돈다. · **위험**: 높음 · **상태**: 완료 · **요구사항**: FR-13, FR-15(설정), FR-16(의존성) · **AC**: AC-12를 닫는다

- [x] 8.1 **의존성**(결정 6). 저장소 루트에서 `pnpm view pg license`, `pnpm view mysql2 license`, `pnpm view @types/pg license`가 모두 `MIT`임을 먼저 본다(아니면 멈추고 알린다). `pnpm add -D -w pg mysql2 @types/pg`로 루트 `package.json`의 `devDependencies`에 넣는다(`mysql2`는 타입을 함께 싣는다). `pnpm-lock.yaml`이 함께 바뀌고 같은 커밋에 넣는다. `npm install`은 쓰지 않는다. 넣은 뒤 `pnpm install --frozen-lockfile`이 종료 0이고, `pnpm licenses list`의 새 항목에 GPL·AGPL이 없음을 본다. `packages/core/package.json`과 `packages/cli/package.json`은 바뀌지 않는다. 넣은 버전을 7장에 적는다.
- [x] 8.2 **설정**: `vitest.db.config.ts`(`include: ['packages/*/src/**/*.dbtest.ts']`, `fileParallelism: false`, **`hookTimeout: 60_000`, `testTimeout: 60_000`**. 결정 13), 루트 `scripts.test:db`(`vitest run --config vitest.db.config.ts`), `docker-compose.test.yml`(이미지 `postgres:17.11`, `mysql:8.4.13`. 호스트 포트 55432 → 5432, 53306 → 3306을 `127.0.0.1`에만. 상태 확인 포함. 결정 8). `vitest.config.ts`와 `scripts.test`는 한 글자도 바꾸지 않는다.
- [x] 8.3 **접속 도우미**: `testing/ddl/connect.ts`. FR-13 "접속의 방법"의 표에 더해 다음을 지킨다(결정 13).
  - **주소**: 환경 변수 `ERDMAKER_TEST_POSTGRES_URL`·`ERDMAKER_TEST_MYSQL_URL`, 없으면 `localhost`의 55432·53306. 건너뛰지 않는다.
  - **기다리기**: 접속 한 번의 제한은 2초다(`pg`의 `connectionTimeoutMillis`, `mysql2`의 `connectTimeout`. 드라이버의 기본값에 맡기지 않는다). 실패하면 그 접속을 닫고 1초 뒤 다시 한다. **지난 시간이 30초를 넘으면** 마지막 오류와 주소(비밀번호를 뺀 것)를 담아 실패한다. 그래서 `beforeAll`은 30초 남짓에서 끝나고 `hookTimeout` 60초 안에 든다.
  - **정리 장부**: 도우미는 연 접속과 만든 데이터베이스(MySQL의 `_linked` 포함)를 **만든 그 줄에서** 장부에 적는다. `beforeAll`의 초기화가 도중에 던지면(관리 접속은 됐는데 `CREATE DATABASE`가 실패, 데이터베이스는 만들었는데 작업 접속이 실패, 서버 설정 단언이 실패) 장부대로 정리한 뒤 다시 던진다. `afterAll`도 같은 정리를 부른다. 정리는 여러 번 불러도 되고, 한 걸음이 실패해도 나머지를 계속한 뒤 처음 오류를 던진다. 차례는 작업 접속 닫기 → `DROP DATABASE`(PostgreSQL은 `WITH (FORCE)`) → 관리 접속 닫기다.
  - 시작할 때의 서버 설정 단언, `version()` 한 줄 찍기는 FR-13의 표대로다.
- [x] 8.4 **테스트**: `postgresql.dbtest.ts`, `mysql.dbtest.ts`. 각각 FR-13의 1(예제의 카탈로그), 2(예제의 행. 주문의 두 주소는 다른 고객의 것, 거부한 제약 이름이 `FK_ORDERS_CUSTOMER`), 3(표 모델. 단계 5의 `table-model.ts`). 기대값은 모델의 데이터와 부록 A의 "카탈로그" 칸에서 적는다. 제한 시간은 설정 파일의 60초에 맡기고 테스트마다 다시 적지 않는다.
- [x] 8.5 **CI**: `.github/workflows/ci.yml`에 작업 `db`를 더한다. `services` 둘(같은 두 이미지, 같은 호스트 포트, 상태 확인, 결정 8의 접속 정보), 단계는 있던 `check`와 같은 차림(`checkout`, `setup-node` 22, `corepack enable pnpm`) 뒤에 `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm test:db`. 있던 작업 `check`의 줄은 바꾸지 않는다.
- [x] 8.6 **표 모델이 실제 DB에서 걸릴 때**: 표 모델은 한 번도 돌려 본 적이 없다(스펙 7장). DB가 거부하면 먼저 테스트의 모델이 FR-13의 3이 적은 것인지 본다. 스펙의 규칙대로 낸 글을 DB가 거부하거나 카탈로그가 부록 A와 다르면 구현자 규칙 (3)이다: 멈추고 알린다. 표 모델을 줄여 통과시키지 않는다.
- [x] 8.7 **깨뜨려 확인할 것**: (1) 컨테이너를 내린 채 `pnpm test:db`: 실패해야 하고 건너뛰지 않으며, **걸린 시간이 파일마다 30초대이고 60초의 `hookTimeout`으로 끊기지 않는다**(실패 문구가 도우미의 것이다. Vitest의 `Hook timed out`이 아니다) (2) `hookTimeout`을 지움: (1)이 `Hook timed out in 10000ms`가 된다(설정이 쓰이는지 본다) (3) 접속 제한 2초를 지움: 닿지 않는 주소(`ERDMAKER_TEST_POSTGRES_URL`을 응답 없는 주소로)에서 30초 예산을 넘는지 본다 (4) **초기화의 도중 실패**: 데이터베이스를 만든 직후에 던지게 함. 끝난 뒤 그 실행의 장부에 적힌 데이터베이스(`_linked` 포함)가 서버에 없고 프로세스가 열린 접속 때문에 매달리지 않는다 (5) 내장 방언의 타입 글자 하나를 바꿈(`varchar` → `char`): 카탈로그 단언이 실패 (6) MySQL 리터럴의 `\` 이스케이프를 뺌: 주석의 글자 비교가 실패 (7) `foreignKeyType`이 `bigserial`을 그대로 둠: 자동 증가 사례가 실패 (8) FK 컬럼 순서를 뒤집음: 키 안의 자리 단언이 실패 (9) `RESTRICT`를 `NO ACTION`으로: 삭제·갱신 규칙의 단언이 실패 (10) `linked` 테이블을 만듦: "그 스키마에 다른 테이블이 생기지 않았다"나 넣기가 실패 (11) 버전 단언의 `17.`을 `16.`으로(단언이 돌고, 실패한 뒤에도 (4)처럼 남는 데이터베이스가 없다).
- [x] 8.8 **검증**: `docker compose -f docker-compose.test.yml up -d --wait` 뒤 `pnpm test:db`를 세 번 잇달아(각 실행의 장부에 적힌 데이터베이스가 남지 않았음을 끝에 본다. 다른 실행의 데이터베이스는 보지 않는다). 단계 관문(`stage=8`. 컨테이너와 상관없이 통과해야 한다), 증명. 끝나면 `docker compose -f docker-compose.test.yml down -v`. 커밋(`Test the exported DDL against PostgreSQL and MySQL`). CI의 작업 `db`는 PR에서 리드가 본다(걸린 시간을 7장에 적는다).

**관문**: `pnpm test:db`가 종료 0이고 파일 2개, 테스트 8개 이상이 통과하며 출력에 두 서버의 `version()` 줄이 있다. 컨테이너를 내리면 `pnpm test:db`가 0이 아니고 실패 문구가 도우미의 것이다. 8.7의 (4) 뒤에 남은 데이터베이스가 없다. `pnpm test`는 단계 7과 같은 수(146파일 이상, 2779 통과 이상, 건너뜀 2)이고 돈 파일에 `.dbtest.ts`가 없다(5장의 확인). 5장의 "단계 8부터 더 보는 것"이 종료 0(`dist`에 `pg`·`mysql2`를 가져오는 줄이 없다). `pnpm lint` 통과(`*.dbtest.ts`의 타입 검사 포함).
**위험**: 이 컴퓨터의 5432는 다른 컨테이너가 쓰고 있다. 그래서 55432·53306이다. CI 작업의 시간은 재지 않았다. `pg`는 CommonJS라 기본 가져오기의 꼴이 `NodeNext`에서 되는지는 어림이다(분석 6장 7). 안 되면 가져오는 꼴만 바꾸고 7장에 적는다. 두 드라이버의 접속 제한 옵션 이름(`connectionTimeoutMillis`, `connectTimeout`)은 문서를 다시 보지 않은 기억이다. 넣은 버전에서 이름이 다르면 같은 뜻의 옵션을 쓰고 7장에 적는다(8.7의 (3)이 그것이 듣는지 본다).

### 단계 9: 문서와 마무리

**목표**: 문서가 FR-15, FR-16대로이고 모든 AC가 닫혔다. · **위험**: 낮음 · **상태**: 완료 · **요구사항**: FR-15, FR-16 · **AC**: AC-14, AC-15를 닫는다

- [x] 9.1 `docs/format-v0.md`: FR-16이 적은 네 문장(엔터티의 물리명과 인용, `referentialIntegrity`의 두 키, `linked` 스키마, `targets`의 예외).
- [x] 9.2 `CLAUDE.md`: "지금 상태"에 F06(`exportDdl`, 방언, `cli`의 세 명령), "명령"에 `pnpm test:db`와 `docker compose` 한 줄, `### erdmaker export ddl <dir> --dialect <mysql|postgresql>`(인자, 출력, 종료 코드), 바뀐 사용법 문구 둘, CI의 작업 `db`. `pnpm test`의 시간과 날짜를 새로 잰 값으로. `pnpm exec prettier --write CLAUDE.md`.
- [x] 9.3 `docs/stage1-backlog.md`의 F06: 상태 줄(F05의 줄과 같은 모양. PR 번호는 리드가 준다), 범위와 수용 기준의 두 문장을 **FR-16의 글 그대로** 바꾼다.
- [x] 9.4 **앞 스펙 대조표**(자리마다 고친 글을 읽고 표시한다. 고친 자리는 이 스펙을 가리킨다): [x] F02 FR-11의 사용법 문구 [x] F02 FR-11의 `Unknown command` 문구 [x] F05 FR-08의 "사용법 문구" 첫 문장 [x] F05 FR-06의 "F06과의 경계" [x] F05 8장의 "`resolveType`은 타입만 푼다" [x] F05 FR-03의 색인 설명에 `domainSources` [x] F03 FR-07의 "DBMS의 식별자 규칙은 F06" [x] F03 8장의 "컬럼명이 겹치는 것은 … F06에서 정한다" [x] F04 8장의 "F06이 내보낼 때 오류로 알릴 것".
- [x] 9.5 **검증**: 5장의 AC별 확인 전부, **"단계 9의 문서 포맷 확인"**, 단계 관문(`stage=9`), 증명, 시간 테스트(새 것과 F05의 `naming.perf.test.ts`) 15번씩, 컨테이너를 띄워 `pnpm test:db` 한 번. 커밋(`Document the DDL export`). 리드에게 넘긴다.

**관문**: 5장 "AC별 확인"의 표가 모두 종료 0이고 대조표의 칸이 모두 표시돼 있다. 5장 "단계 9의 문서 포맷 확인"이 종료 0이다(`.prettierignore`가 `docs/`를 빼므로 `pnpm lint`는 `docs/` 아래의 문서를 보지 않는다. `CLAUDE.md`만 본다). `pnpm test`의 수가 단계 8보다 줄지 않았다. `pnpm lint` 통과.
**위험**: 문서의 문구가 구현과 어긋난다. 예제의 출력(`Naming:` 줄처럼 CLAUDE.md에 적는 것)은 실제로 돌린 것을 옮긴다.

## 5. 품질 관문

모두 저장소 루트에서 Bash 4.4 이상으로 실행한다. **판정은 괄호 묶음의 종료 상태다.** 뒤에 `echo`를 붙이지 않는다. 명령은 한 줄에 하나씩 두고 F04 계획 5장이 금한 꼴(`test -z "$(…)"`, 부정한 `grep`, `{ A; B; } | C`, 빈 배열의 `${#a[@]}`, `-r` 없는 `xargs`)을 쓰지 않는다. 스크립트가 적힌 그대로 돌지 않으면 고치지 말고 멈추고 알린다(고친 것은 리드가 확인하고 7장에 적는다). **단계 0은 리드가 돌려 통과했다(7장).**

### 단계 관문 (단계 0과 모든 단계의 "검증"에서)

`stage`에 그 단계의 번호를 적는다. 기준선 확인은 `stage=0`이다.

```bash
(set -euo pipefail
 stage=0
 br=$(git branch --show-current)
 test "$br" = feature/ddl-export
 base=$(cat docs/handoff/ddl-export-base.txt)
 git rev-parse --verify --quiet "$base^{commit}" > /dev/null
 spec=$(cat docs/handoff/ddl-export-spec.txt)
 git merge-base --is-ancestor "$spec" HEAD
 specs=(docs/specs/ddl-export.md docs/specs/ddl-export-appendix.md)
 git diff --quiet "$spec" -- "${specs[@]}"
 git diff --cached --quiet "$spec" -- "${specs[@]}"
 rm -rf ./packages/core/dist ./packages/cli/dist ./packages/mcp/dist ./packages/web/dist
 pnpm build
 pnpm test
 pnpm lint
 pnpm validate:format
 out=$(find packages/core/dist packages/cli/dist packages/mcp/dist \
   \( -name '*.test.*' -o -name '*.dbtest.*' -o -path '*/testing/*' \))
 test -z "$out"
 kept=(format packages/core/src/generated packages/core/src/validate
   packages/core/src/command/source-guard.test.ts
   packages/core/package.json packages/cli/package.json vitest.config.ts)
 if [ "$stage" -lt 8 ]; then
   kept+=(package.json pnpm-lock.yaml .github/workflows/ci.yml)
 fi
 git diff --quiet "$base" -- "${kept[@]}"
 git diff --cached --quiet "$base" -- "${kept[@]}"
 extra=$(git status --porcelain --ignored -- format packages/core/src/generated \
   packages/core/src/validate)
 test -z "$extra"
 staged=$(git diff --cached --name-only -- spikes)
 test -z "$staged"
 t=$(mktemp -d)
 find spikes -type f -print0 | sort -z | xargs -0 -r sha256sum > "$t/files"
 find spikes -type l -printf '%p -> %l\n' | sort > "$t/links"
 cat "$t/files" "$t/links" > "$t/spikes"
 test -s docs/handoff/ddl-export-spikes-before.sha256
 diff docs/handoff/ddl-export-spikes-before.sha256 "$t/spikes" > /dev/null
 rm -rf "$t")
```

종료 상태가 0이어야 한다. 순서를 바꾸지 않는다. 0이 아니면 하나씩 따로 돌려 어느 것인지 본다. `kept`의 분석 보고서가 기준 커밋 뒤에 고쳐졌거나 `spikes/`의 확인이 `docs/handoff/ddl-export-spikes-before.sha256`을 만든 방법과 달라 단계 0부터 실패하면 멈추고 알린다(결정 기록은 리드가 진행하며 덧붙이므로 `kept`에 넣지 않았다. 구현자는 고치지 않는다). `pnpm test`의 끝 줄(파일 수, 통과 수, 건너뜀 수, 시간)을 7장에 적고 아래 표와 견준다.

| `stage` | 견주는 법 | 테스트 파일 | 통과 | 건너뜀 |
| --- | --- | --- | --- | --- |
| 0 (기준선 확인) | **정확히 같다** | 127 | 2405 | 2 |
| 1 | 이상 | 132 | 2504 | 2 |
| 2 | 이상 | 135 | 2576 | 2 |
| 3 | 이상 | 136 | 2620 | 2 |
| 4 | 이상 | 136 | 2659 | 2 |
| 5 | 이상 | 141 | 2736 | 2 |
| 6 | 이상 | 143 | 2745 | 2 |
| 7, 8, 9 | 이상 | 146 | 2779 | 2 |

- **`stage=0`에는 단계별 하한을 적용하지 않는다.** 고치기 전의 나무이므로 수가 기준선과 정확히 같아야 한다(많아도 실패다: 기준선이 낡았다는 뜻이다).
- 단계 1부터는 통과 수가 하한보다 적거나 건너뜀이 2가 아니면 관문 실패다.
- 하한의 셈: 단계 1은 +99(60 + 14 + 12 + 8 + 5), 단계 2는 +72(60 + 6 + 6. 새 파일 셋), 단계 3은 +44(40 + 4. 새 파일 하나), 단계 4는 +39(`names.test.ts` 45 − 단계 2의 6. 새 파일 없음), 단계 5는 +77(10 + 8 + 45 + 12 + 2. 새 파일 다섯), 단계 6은 +9(7 + 2. 새 파일 둘), 단계 7은 +34(5 + 25 + 3 + 1. 새 파일 셋).
- 사례를 `test.each`로 묶어도 행마다 테스트 하나로 센다. 파일 이름이 결정 1과 달라져 파일 수가 어긋나면 7장에 적고 통과 수로 판정한다.

**단계 7부터 더 보는 것**(`toy`와 CLI의 바이트):

```bash
(set -euo pipefail
 s=0
 git grep -q toy -- packages/core/src ':(exclude)*.test.ts' || s=$?
 test "$s" -eq 1
 g=packages/core/src/ddl/golden
 t=$(mktemp -d)
 node packages/cli/dist/bin.js export ddl format/v0/examples/shop --dialect postgresql > "$t/pg.out"
 cmp "$t/pg.out" "$g/shop.postgresql.sql"
 node packages/cli/dist/bin.js export ddl format/v0/examples/shop --dialect=mysql > "$t/my.out"
 cmp "$t/my.out" "$g/shop.mysql.sql"
 rm -rf "$t")
```

**단계 8부터 더 보는 것**(설정과 의존성):

```bash
(set -euo pipefail
 base=$(cat docs/handoff/ddl-export-base.txt)
 t=$(mktemp -d)
 git show "$base:package.json" > "$t/pkg.json"
 node -e "
 const fs = require('fs');
 const a = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));
 const b = JSON.parse(fs.readFileSync('package.json', 'utf8'));
 const added = Object.keys(b.devDependencies).filter((k) => !(k in a.devDependencies)).sort();
 const same = Object.keys(a.devDependencies).every((k) => a.devDependencies[k] === b.devDependencies[k]);
 const scripts = { ...b.scripts };
 delete scripts['test:db'];
 const ok = same && JSON.stringify(added) === JSON.stringify(['@types/pg', 'mysql2', 'pg']) &&
   JSON.stringify(scripts) === JSON.stringify(a.scripts) &&
   b.scripts['test:db'] === 'vitest run --config vitest.db.config.ts' &&
   b.dependencies === undefined;
 process.exit(ok ? 0 : 1);
 " "$t/pkg.json"
 pnpm install --frozen-lockfile
 pat="(from|import|require)[[:space:]]*\(?[[:space:]]*['\"\`](pg|mysql2)(/[^'\"\`]*)?['\"\`]"
 printf '%s\n' "import 'pg';" "import x from \"pg\";" "await import('pg')" \
   "import('mysql2/promise')" "require('mysql2')" "export * from 'pg/lib/x.js'" > "$t/hits"
 n=$(grep -cE "$pat" "$t/hits")
 test "$n" -eq 6
 printf '%s\n' "import x from './pg.js';" "import 'pgsql';" "from 'mysql2x'" > "$t/misses"
 s=0
 grep -qE "$pat" "$t/misses" || s=$?
 test "$s" -eq 1
 s=0
 grep -rqE "$pat" packages/core/dist packages/cli/dist packages/mcp/dist || s=$?
 test "$s" -eq 1
 rm -rf "$t"
 node -e "const d = require('./packages/core/package.json').dependencies; process.exit(JSON.stringify(Object.keys(d).sort()) === '[\"ajv\",\"yaml\"]' ? 0 : 1)")
```

- 드라이버 검사의 `pat`은 정적 `import … from`, 부수 효과 `import '…'`, 동적 `import('…')`, `require('…')`, `export … from`과 하위 경로(`mysql2/promise`, `pg/lib/…`)를 잡는다. 따옴표는 셋(`'`, `"`, `` ` ``)이다. **검사가 헛돌지 않게 먼저 스스로를 시험한다**: 걸려야 하는 여섯 줄이 모두 걸리고 걸리면 안 되는 세 줄이 걸리지 않아야 `dist`를 본다. 자기 시험은 리드가 단계 0에서 돌려 통과했다(7장). 자기 시험이 실패하면 멈추고 알린다.
- `pnpm test`가 `.dbtest.ts`를 돌지 않는다는 것은 `pnpm exec vitest list`의 출력에 `.dbtest.ts`가 없는 것으로 본다(명령의 꼴이 이 Vitest 버전에서 다르면 되는 꼴을 7장에 적는다).
- 마지막 `node -e`의 `["ajv","yaml"]`은 F05 계획의 값이다. 단계 0에서 지금의 `packages/core/package.json`과 같은지 보고 다르면 알린다.

### "그대로인 것" 증명 (단계 0과 모든 단계)

기준 커밋에 있던 테스트 파일(`docs/handoff/ddl-export-prior-tests.list`의 127개)과 `packages/core/src/testing/`의 도우미 가운데 아래 표에 없는 것이 작업 폴더와 색인 양쪽에서 기준 커밋과 바이트까지 같다. `changed`에는 그 단계까지 표에 든 경로를 모두 적는다(기준 커밋에 없는 경로를 적으면 실패한다).

```bash
(set -euo pipefail
 base=$(cat docs/handoff/ddl-export-base.txt)
 git rev-parse --verify --quiet "$base^{commit}" > /dev/null
 l=docs/handoff/ddl-export-prior-tests.list
 test -s "$l"
 t=$(mktemp -d)
 git ls-tree -r --name-only "$base" -- packages > "$t/tree"
 grep -E '\.test\.ts$' "$t/tree" > "$t/list"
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

목록이 기준 커밋의 `*.test.ts`와 다르면(`diff`가 실패하면) 멈추고 알린다. 이 표는 FR-15의 표와 같아야 한다(파일도, 고치는 것도). 다르면 FR-15가 옳다.

| 고쳐도 되는 기존 파일(`changed`에 적는 경로) | 단계 | FR-15의 행과 고치는 것 |
| --- | --- | --- |
| `packages/cli/src/validate.test.ts` | 7 | 상수 `COMMANDS_USAGE`와 그것을 쓰는 "no arguments", "an unknown command" |
| `packages/cli/src/check-naming.test.ts` | 7 | 상수 `USAGE`와 그것을 쓰는 "no arguments", "an unknown command" |
| `packages/cli/src/core-entry.test.ts` | 7 | 새 이름의 테스트를 더한다. 있던 단언은 그대로 |
| `packages/cli/src/bundle.test.ts` | 7 | `exportDdl`을 부르는 단계를 더한다. 있던 단언은 그대로 |

표의 파일에서도 적힌 것 밖의 단언은 바꾸지 않는다(리뷰가 `git diff <기준 해시> -- <파일>`로 본다). 단계 0~6에서 `changed`는 비어 있다. **표에 없는 기존 테스트를 고쳐야 통과한다면 멈추고 알린다**(`dictionary-index.test.ts`, `main.test.ts`, 일의 양 테스트, `source-guard.test.ts` 포함).

### 시간 테스트

| 파일 | 재는 것 | 한도 | `pnpm test`에 더하는 시간(어림) |
| --- | --- | --- | --- |
| `packages/core/src/ddl/ddl.perf.test.ts` | FR-14 모델의 `exportDdl`, 방언마다 | 1,000 ms씩 | 약 4초(모델 만들기와 방언마다 6회 × 약 0.2초. 분석 5장의 `validateModel` 80 ms에서 어림) |
| `unit`의 새 테스트(일의 양, 결정성의 뒤섞기 20번 × 2, 주석 2,000자 × 1,000) | 시간 단언 없음 | — | 약 4초 |
| `cli`의 자식 프로세스 테스트(`export-ddl`, `third-dialect`) | 시간 단언 없음 | — | 약 6초(사례 30여 개. 다른 파일과 함께 돈다) |

합쳐 약 14초이고 예산은 20초다. 어림이므로 단계 6과 7에서 잰다. 15번 되풀이는 그 시간 테스트가 실행하는 코드를 고친 단계에서만 돌린다: F05의 `command/dictionary/naming.perf.test.ts`는 단계 2와 9, 새 `ddl.perf.test.ts`는 단계 6, 9와 그 뒤 `ddl/`을 고친 모든 커밋 전이다. **AC-13의 시간 확인은 아래에서 `f`가 `ddl.perf.test.ts`인 것이다.**

```bash
(set -euo pipefail
 f=packages/core/src/ddl/ddl.perf.test.ts   # 또는 위에 적은 다른 파일
 for ((i = 1; i <= 15; i++)); do
   pnpm exec vitest run --project perf "$f" ||
     { echo "failed at run $i" >&2; exit 1; }
 done)
```

15번 모두 통과해야 한다. 실패하면 한도를 올리거나 재시도를 더하지 않는다. 1,000 ms는 스펙의 것이다. 이 되풀이와 리뷰어의 전체 테스트를 같은 때 돌리지 않는다(2장 "리뷰 방식").

### 단계 9의 문서 포맷 확인

`.prettierignore`에 `docs/`가 있어 `pnpm lint`(`prettier --check .`)는 `docs/` 아래의 문서를 보지 않는다. 단계 9가 고치는 문서는 따로 본다. 무시 목록을 끄는 꼴은 `--ignore-path /dev/null`이다. 이 꼴이 듣는 것은 단계 0.3에서 확인했다(7장).

`docs/` 아래의 문서는 지금까지 Prettier를 거치지 않았을 수 있다(스펙의 표는 칸을 맞추지 않은 꼴이다). 그래서 판정은 "기준선에서 통과하던 문서가 여전히 통과한다"이다. 문서 전체를 새로 포맷하지 않는다(고친 줄과 상관없는 차이가 생긴다).

```bash
(set -euo pipefail
 docs=(docs/specs/core-model-io.md docs/specs/core-commands.md
   docs/specs/core-relationships.md docs/specs/core-dictionary.md
   docs/format-v0.md docs/stage1-backlog.md)
 clean=()   # 단계 0.3에서 통과한 것만 적는다
 probe=$(mktemp --suffix=.md)
 printf '# t\n\n| a | b |\n|---|---|\n| 1 | 2 |\n' > "$probe"
 s=0
 pnpm exec prettier --check --ignore-path /dev/null "$probe" || s=$?
 rm -f "$probe"
 test "$s" -ne 0
 for d in "${docs[@]}"; do test -f "$d"; done
 if [ "${#clean[@]}" -gt 0 ]; then
   pnpm exec prettier --check --ignore-path /dev/null "${clean[@]}"
 fi
 pnpm exec prettier --check CLAUDE.md)
```

- 처음 묶음(`probe`)은 명령이 헛돌지 않음을 본다: 칸을 맞추지 않은 표 하나는 `--ignore-path /dev/null`로 **실패해야** 한다. 통과하면 명령이 파일을 보지 않은 것이므로 멈추고 알린다(임시 파일이 저장소 밖이라 설정이 닿지 않는 경우 포함. 그때는 리드와 꼴을 정한다).
- **단계 0.3**: 고치기 전의 나무에서 `docs`의 파일마다 `pnpm exec prettier --check --ignore-path /dev/null <파일>`을 돌려 통과한 것을 7장에 적는다. 단계 9에서 그 목록을 `clean`에 적는다. 하나도 없으면 `clean`은 비고, 그때 `docs/` 아래 문서의 포맷은 9.4의 대조표를 읽는 것으로 본다(고친 표의 줄이 그 문서의 다른 줄과 같은 꼴인지).
- `clean`에 든 문서를 고친 뒤 실패하면 그 문서에만 `pnpm exec prettier --write --ignore-path /dev/null <파일>`을 쓰고 `git diff`가 고친 자리 밖을 건드리지 않았는지 본다.
- `CLAUDE.md`는 무시 목록 밖이라 `pnpm lint`도 본다. 여기서 한 번 더 보는 것은 실패를 일찍 보려는 것이다.

### AC별 확인 (단계 9)

실행한 명령과 결과는 7장 "단계 9"의 표에 적는다.

| AC | 명령 | 통과 조건 |
| --- | --- | --- |
| AC-01~AC-11, AC-13 | 1장의 표가 적은 `describe` 이름마다 `pnpm exec vitest run --project unit -t '<이름>'` | 통과한 테스트가 1개 이상(0개가 돈 것은 통과가 아니다). AC-10은 "표의 행이 모두 있다"가 그 안에 있다 |
| AC-01, AC-11 (바이트) | 단계 관문의 "단계 7부터 더 보는 것" | 종료 0 |
| AC-03 | 같은 묶음의 `toy` 확인 | 종료 0 |
| AC-12 | `docker compose -f docker-compose.test.yml up -d --wait`, `pnpm test:db`. "단계 8부터 더 보는 것". PR의 작업 `db`(리드) | 종료 0, 출력에 두 `version()` 줄. 컨테이너를 내리면 `pnpm test:db`가 0이 아니다 |
| AC-13 (시간) | 위의 시간 테스트 명령, 15번 | 통과. 잰 값을 7장에 |
| AC-14 | 단계 관문. 증명(`changed`에 표의 넷). `pnpm exec vitest run --project unit packages/cli/src/core-entry.test.ts`. 아래 문서 확인. "단계 9의 문서 포맷 확인". 9.4의 대조표 | 모두 종료 0이고 대조표의 칸이 모두 표시돼 있다 |
| AC-15 | 단계 관문, "단계 8부터 더 보는 것", `pnpm exec vitest run --project unit packages/cli/src/bundle.test.ts` | 모두 종료 0 |

문서 확인(AC-14). 글로 판정할 수 있는 것만이다. 나머지는 9.4의 대조표가 증명이다.

```bash
(set -euo pipefail
 infile() { grep -qF -- "$1" "$2"; }
 gone() { local s=0; grep -qF -- "$1" "$2" || s=$?; test "$s" -eq 1; }
 u='Usage: erdmaker <validate|check-naming> <dir> | erdmaker export ddl <dir> --dialect <mysql|postgresql>'
 infile "$u" docs/specs/core-model-io.md
 infile "$u" CLAUDE.md
 infile 'ddl-export.md' docs/specs/core-dictionary.md
 infile 'domainSources' docs/specs/core-dictionary.md
 infile 'ddl-export.md' docs/specs/core-commands.md
 infile 'ddl-export.md' docs/specs/core-relationships.md
 infile 'erdmaker export ddl' docs/format-v0.md
 infile 'pnpm test:db' CLAUDE.md
 infile 'docker compose -f docker-compose.test.yml up -d --wait' CLAUDE.md
 infile 'exportDdl' CLAUDE.md
 infile 'CLI `erdmaker export ddl <dir> --dialect <mysql|postgresql>`(DDL은 stdout으로 낸다).' docs/stage1-backlog.md
 infile '(CI의 서비스 컨테이너 PostgreSQL 17, MySQL 8.4. `pnpm test:db`)' docs/stage1-backlog.md
 gone '(CI에서 컨테이너 또는 PGlite)' docs/stage1-backlog.md)
```

PR 검사(`gh pr checks`의 `check`와 `db`)는 리드가 닫는다.

## 6. 위험과 참고

| # | 위험 | 가능성 | 대응 |
| --- | --- | --- | --- |
| 1 | **스펙의 수와 글은 임시 스크립트의 답이다.** 구현은 없었다. 예제가 닿지 않는 규칙(문제의 표, 이름 검사, MySQL의 괄호, 타입 견주기)과 표 모델은 한 번도 돌지 않았다 | 높음 | 구현자 규칙. 기대값이 틀리면 같은 조건을 검사하도록 고치고 7장에 적는다(조건을 낮추지 않는다). 규칙이 틀린 것이면 멈춘다. 단계 1, 3, 4, 5의 독립 리뷰와 단계 8이 첫 실제 확인이다 |
| 2 | 기준 파일이 틀린 출력을 굳힌다 | 중간 | 단계 5.1의 수와 부록 C 블록(스펙에서 옮긴 것)이 먼저 통과해야 둔다. 5.2의 눈 대조, 리뷰어의 따로 센 수, 단계 8의 카탈로그 |
| 3 | 리뷰어의 판정기가 구현과 같은 오해를 나눈다 | 중간 | 스펙만 보고 먼저 쓴다. `ddl/`의 값을 가져오지 않는다. 읽기가 갈리는 규칙(여러 묶음의 상대, 도메인의 `default-type`, 부록 B의 1행과 6·7행)은 스펙이 든 예를 정해진 사례로 본다 |
| 4 | 시간 테스트가 구현과 리뷰의 겹친 실행 때문에 흔들린다 | 중간 | 2장 "리뷰 방식". 혼자일 때 다시 돌려 판정한다 |
| 5 | `dictionary-index.ts`의 변경이 F05의 칸 수·시간·방지선에 닿는다 | 중간 | 단계 2: 칸 수를 값으로 단언, F05 시간 테스트 15번, `source-guard.test.ts`와 `dictionary-index.test.ts`를 고치지 않고 통과 |
| 6 | 실제 DB 테스트가 환경에 달려 있다(포트, Docker, 이미지 받기, CI의 시작 시간). 실패한 초기화가 데이터베이스나 접속을 남긴다 | 중간 | 포트 55432·53306, `--wait`, 접속 2초·기다리기 30초·훅 60초(결정 13), 정리 장부(8.3)와 도중 실패의 변이(8.7의 4). `pnpm test`는 DB와 상관없다(관문이 본다). CI 시간은 첫 PR에서 적는다 |
| 7 | 새 의존성과 잠금 파일 | 낮음 | 단계 8에서만. 라이선스를 넣기 전에 본다. `--frozen-lockfile`이 관문이다. 되돌리기는 3장 |
| 8 | 기준 파일의 줄 끝이 Windows 체크아웃에서 CRLF가 된다 | 낮음 | 결정 11. CI는 ubuntu다. 문제가 되면 따로 정한다(`.gitattributes`는 이 기능의 범위가 아니다) |
| 9 | `prettier --check .`나 ESLint가 `.sql`, `vitest.db.config.ts`, `docker-compose.test.yml`에 걸린다 | 낮음 | 단계 5.7과 단계 8의 `pnpm lint`가 본다. YAML과 설정 파일은 `pnpm format`의 꼴로 둔다. 기준 파일이 걸리면 멈추고 알린다(바이트를 바꾸면 안 된다) |
| 10 | 단계 5가 크다(AC 넷) | 중간 | 구현이 아니라 테스트가 대부분이다. 반나절을 넘길 것 같으면 알린다. 리드가 정하면 5.1~5.3을 먼저 커밋 하나로 떼고 AC는 그대로 단계 5에서 닫는다 |
| 11 | 5장의 스크립트를 한 번도 돌리지 못했다(드라이버 검사의 정규식, `--ignore-path /dev/null`, `:(exclude)` 경로 꼴 포함) | 중간 | 단계 0이 처음 돌린다. 정규식과 포맷 확인은 스스로를 먼저 시험한다. 적힌 그대로 돌지 않으면 고치지 말고 알린다 |

**구현할 때 참고**: 분석의 임시 생성기(`…/scratchpad/analyze/gen.mjs`)는 저장소 밖에 있고 사라졌을 수 있다. 참고만 하고 코드를 옮기지 않는다(예제가 닿는 규칙만 옮긴 것이다). 테스트 도우미는 `src/testing/`에만 두고 상대 경로 가져오기에 `.js`를 쓴다. 헷갈리기 쉬운 것: PostgreSQL의 한도는 63 **바이트**, MySQL은 64 **코드 포인트**, 주석의 한도는 **코드 포인트**, 문구의 인용은 50 **코드 포인트**다. `foreignKeyType`은 낼 글을 바꾸고 `comparableType`은 견줄 때만 쓴다. `physical`과 `both`는 같다. PK가 없는 테이블과 `dialect.id`가 `targets`에 없는 것은 조용하다. `none`은 `NO ACTION`을 적고 키가 없으면 절이 없다. MySQL의 PK에는 이름이 없고 그 이름은 검사하지도 않는다. 도메인에서 온 문제는 도메인에 한 번이고 `file`이 사전 파일이다. 스키마 이름의 길이·글자 문제는 그것을 적은 엔터티의 필드마다 하나다. CLI는 검증 오류가 있으면 내보내기를 부르지 않아 `[invalid-model]` 줄이 없다. `--dialect` 바로 뒤의 토큰은 `-`로 시작해도 값이다.

## 7. 구현 기록

(구현하면서 적는다. 이 절의 변경은 각 단계의 커밋에 넣는다)

### 기준선과 단계별 수

(단계 0의 결과: 관문과 증명의 종료 상태, 스크립트를 고쳤는지, 문서마다의 `prettier --check` 결과. 단계마다 `pnpm test`의 파일 수, 통과 수, 건너뜀 수, 시간과 5장의 하한)

- **단계 0 (리드가 2026-11-29에 돌렸다)**: 단계 관문(`stage=0`)과 "그대로인 것" 증명 모두 종료 0. `pnpm test` 127파일, 2405 통과, 2 건너뜀. 돌리기 전에 리드가 고친 것 셋: (1) 단계 관문의 `kept`에서 `docs/analysis/ddl-export.md`를 뺐다(기준 커밋 뒤에 만든 파일이라 언제나 실패한다) (2) 문서 포맷 확인의 뜻 없는 두 줄을 지웠다 (3) `docs/handoff/ddl-export-spikes-before.sha256`을 관문과 같은 방법(파일의 해시 뒤에 링크 5개)으로 다시 만들었다(`spikes/`는 그 사이 바뀌지 않았다).
- **단계 0.3**: `--ignore-path /dev/null`은 듣는다(칸을 맞추지 않은 `probe`가 실패한다). 5장의 `docs` 여섯과 `docs/specs/ddl-export.md`는 모두 실패한다(지금까지 Prettier를 거치지 않았다). 그래서 단계 9의 `clean`은 비고, 문서의 포맷은 9.4의 대조표를 읽는 것으로 본다.
- 단계 8의 드라이버 검사 정규식은 자기 시험에서 여섯 줄이 걸리고 세 줄이 걸리지 않았다. `pnpm exec vitest list`는 `[unit] <파일> > …` 꼴로 낸다. `packages/core/package.json`의 `dependencies`는 `ajv`, `yaml`이다.
- **단계 0.2 (구현자, 2026-11-29)**: 고치지 않은 증명은 종료 0. 목록의 첫 파일 `packages/cli/src/bundle.test.ts`에 한 줄을 더하면 종료 1, 되돌린 뒤 0. `changed=(packages/core/src/nope.test.ts)`(기준 커밋에 없는 경로)는 `git cat-file -e`에서 종료 128. 스크립트는 고치지 않았다(5장에서 그대로 떼어 돌렸다).
- **단계 1 (2026-11-29)**: 단계 관문(`stage=1`) 종료 0, 증명(`changed=()`) 종료 0. `pnpm test` 끝 줄: **132파일, 2646 통과, 2 건너뜀, 107.54초**(하한 132·2504. 기준선보다 241개, 3.6초 늘었다). 새 테스트: `data-types.test.ts` 117(하한 60), `dialects/foreign-key-type.test.ts` 53(14), `dialect-check.test.ts` 52(12), `scope.test.ts` 13(8), `issue-order.test.ts` 6(5). `-t '타입'`은 170개가 돈다. `pnpm exec vitest run --project unit packages/core/src/ddl` 241 통과. `pnpm lint` 통과(관문 안). 관문은 리뷰어의 실행과 겹치지 않는 때에 돌렸다고 보지만 리드에게 미리 알리지는 못했다(혼자 일하는 실행이었다).
- **단계 2 (2026-11-29)**: 단계 관문(`stage=2`) 종료 0, 증명(`changed=()`) 종료 0. `pnpm test` 끝 줄: **135파일, 2851 통과, 2 건너뜀, 109.03초**(하한 135·2576). 그 가운데 단계 1 리뷰 대응 커밋 `f4efa81`("Close the phase 1 test gaps")이 73개(`data-types.test.ts` +73: 매개변수 격자 66, `scale`만 6, `text`+`unsupported` 1. `foreign-key-type.test.ts` +1)를 더했다. 단계 2의 새 테스트: `columns.test.ts` 102(하한 60), `domain-sources.test.ts` 15(6), `names.test.ts` 7(6), `dialect-check.test.ts` +7(52 → 59). `-t 'NULL, 기본값, 주석, 글자'`는 117개가 돈다. F05 시간 테스트 `naming.perf.test.ts` 15번 모두 통과. `pnpm lint` 통과(관문 안). 이번에도 관문 전에 리드에게 알리지 못했다(혼자 일하는 실행).
- **단계 3 (2026-11-29)**: 단계 관문(`stage=3`) 종료 0, 증명(`changed=()`) 종료 0. `pnpm test` 끝 줄: **136파일, 2945 통과, 2 건너뜀, 98.70초**(하한 136·2620). 단계 2보다 94개 늘었다: 단계 2 리뷰 대응 커밋 `f9f0ff1`("Close the phase 2 test gaps")이 3개(`columns.test.ts` 102 → 105), 단계 3이 91개다. 단계 3의 새 테스트: `foreign-keys.test.ts` 74(하한 40), `scope.test.ts` +4(13 → 17), `dialect-check.test.ts` +13(59 → 72). `-t 'FK와 참조 동작'`은 74개, `-t '범위와 순서'`는 17개가 돈다(JSON 보고서로 셌다. `vitest list`는 이름이 같은 `test.each`의 행을 하나로 센다). `pnpm lint` 통과(관문 안). 관문을 돌리는 동안 `packages/core/src/ddl`의 단위 테스트를 한 번(약 2초) 더 돌렸다. 시간 테스트는 모두 통과했다. **단계 3 결정 반영 뒤**("Settle the phase 3 open points"): 단계 관문(`stage=3`)과 증명 다시 종료 0, `pnpm test` **136파일, 2949 통과, 2 건너뜀, 97.47초**(`foreign-keys.test.ts` 74 → 78).

- **단계 4 (2026-11-29)**: 단계 관문(`stage=4`) 종료 0, 증명(`changed=()`) 종료 0. `pnpm test` 끝 줄: **136파일, 3025 통과, 2 건너뜀, 96.24초**(하한 136·2659). 단계 3보다 76개 늘었다: `names.test.ts` 7 → 73(하한 45. +66), `dialect-check.test.ts` 72 → 82(+10). 새 파일은 `ddl/names.ts` 하나이고 테스트 파일은 늘지 않았다. `-t '키와 이름'`은 73개가 돈다(JSON 보고서로 셌다). `pnpm lint` 통과(관문 안). 처음 관문은 Bash 도구에서 `cd … && ( … )`로 돌려 괄호 안의 `set -e`가 듣지 않았고, `pnpm lint`의 타입 검사 실패(`names.test.ts`의 `test.each` 행 타입)를 지나쳐 종료 0이 나왔다. 테스트의 타입을 고친 뒤 5장의 괄호 묶음을 `cd` 없이 그대로 다시 돌린 것이 위의 값이다. 관문 전에 리드에게 알리지 못했다(혼자 일하는 실행). 시간 테스트는 모두 통과했다.

- **단계 5 (2026-11-30)**: 단계 관문(`stage=5`, 5장의 괄호 묶음을 `cd` 없이 적힌 그대로) 종료 0, 증명(`changed=()`) 종료 0. `pnpm test` 끝 줄: **141파일, 3192 통과, 2 건너뜀, 98.10초**(하한 141·2736). 단계 4보다 167개 늘었다: 단계 4 리뷰 대응 커밋 `5841f70`("Close the phase 4 test gaps")이 2개(`names.test.ts` 73 → 75), 단계 5가 165개다. 새 파일 다섯: `example.test.ts` 23(하한 10), `dialect-contract.test.ts` 13(8), `issues.test.ts` 101(45), `determinism.test.ts` 24(12), `testing/ddl/table-model.test.ts` 4(2). JSON 보고서로 센 `describe` 이름별 수: "예제 내보내기" 23, "방언이 맡는 것" 95(`dialect-check.test.ts`의 "방언이 맡는 것: 방언의 잘못" 82 포함), "문제와 드문 모양" 107(`issue-order.test.ts` 6 포함), "결정성" 24. `pnpm lint` 통과(관문 안). `prettier --file-info`가 기준 파일에 `inferredParser: null`을 주고 `prettier --check .`이 통과해 기준 파일을 건드리지 않음을 봤다(분석의 어림대로다). 관문 전에 리드에게 알리지 못했다(혼자 일하는 실행). 시간 테스트는 모두 통과했다.

- **단계 6 (2026-11-30)**: 단계 관문(`stage=6`, 5장의 괄호 묶음을 `cd` 없이 적힌 그대로) 종료 0, 증명(`changed=()`) 종료 0. `pnpm test` 끝 줄: **143파일, 3207 통과, 2 건너뜀, 103.72초**(하한 143·2745). 단계 5보다 15개 늘었다: `ddl-work.test.ts` 13(하한 7), `ddl.perf.test.ts` 2(2). `-t 'DDL 일의 양'`은 13개가 돈다(`ddl.perf.test.ts`의 "DDL 일의 양: 시간"은 `perf` 프로젝트라 `--project unit`에서 돌지 않는다). `pnpm lint` 통과(관문 안). 시간 테스트는 모두 통과했다. 관문 전에 리드에게 알리지 못했다(혼자 일하는 실행. 리뷰어는 시간 테스트를 돌리지 않는다고 들었다).
- **단계 5 리뷰 대응 (2026-11-30)**: 단계 관문(`stage=6`, 적힌 그대로) 종료 0, 증명(`changed=()`) 종료 0. `pnpm test` **143파일, 3209 통과, 2 건너뜀, 99.99초**(단계 6보다 2개: `table-model.test.ts`의 "is frozen all the way down" 둘). `ddl.perf.test.ts` 15번(5장의 명령 그대로) 종료 0, 15번 모두 통과.
- **단계 7 (2026-11-30)**: 단계 관문(`stage=7`, 5장의 괄호 묶음을 `cd` 없이 적힌 그대로) 종료 0, 증명(`changed`에 FR-15 표의 넷: `validate.test.ts`, `check-naming.test.ts`, `core-entry.test.ts`, `bundle.test.ts`) 종료 0, "단계 7부터 더 보는 것"(`toy` 없음, CLI 출력과 기준 파일 `cmp`) 종료 0. `pnpm test` 끝 줄: **146파일, 3277 통과, 2 건너뜀, 103.90초**(하한 146·2779). 단계 5 리뷰 대응보다 68개 늘었다: `project/ddl.test.ts` 9(하한 5), `export-ddl.test.ts` 54(25), `third-dialect.test.ts` 4(3), `core-entry.test.ts` +1(1). `-t 'export ddl'`은 63개, `-t '세 번째 방언'`은 4개가 돈다(빈 값 사례를 더한 뒤로는 `export-ddl.test.ts` 55, 64개). `pnpm lint` 통과(관문 안). 기준선(103.94초)과 거의 같다(자식 프로세스 테스트는 `unit`에서 다른 파일과 함께 돈다).
- **단계 8 (2026-11-30)**: 단계 관문(`stage=8`, 5장의 괄호 묶음을 `cd` 없이 적힌 그대로, 컨테이너를 띄운 채) 종료 0, 증명(`changed`에 FR-15 표의 넷) 종료 0, "단계 7부터 더 보는 것" 종료 0, "단계 8부터 더 보는 것" 종료 0(자기 시험 통과, `dist`에 드라이버 가져오기 없음, `--frozen-lockfile` 종료 0, `core`의 `dependencies`가 `ajv`·`yaml`). `pnpm test` 끝 줄: **146파일, 3282 통과, 2 건너뜀, 104.95초**(하한 146·2779). 단계 7(3278, 빈 값 사례 포함)보다 4개는 단계 7 리뷰 대응 커밋 `99c872f`("Close the phase 7 test gaps", `export-ddl.test.ts` 55 → 59)다. 단계 8은 `pnpm test`의 수를 바꾸지 않는다. `pnpm exec vitest list`에 `.dbtest.ts`가 없다. `pnpm lint` 통과(관문 안. `*.dbtest.ts`, `connect.ts`, `expected.ts`의 타입 검사 포함). **`pnpm test:db`**: 2파일, 24 통과(파일마다 12: 예제 5, 표 모델 7). 관문 전에 리드에게 알리지 못했다(혼자 일하는 실행. 단계 7 리뷰어는 DB와 시간 테스트를 쓰지 않는다고 들었다).
- **단계 9 (2026-11-30)**: 단계 관문(`stage=9`, 5장의 괄호 묶음을 `cd` 없이 적힌 그대로) 종료 0, 증명(`changed`에 FR-15 표의 넷) 종료 0, "단계 7부터 더 보는 것" 종료 0, "단계 8부터 더 보는 것" 종료 0, 문서 확인(AC-14) 종료 0, "단계 9의 문서 포맷 확인"(`clean`은 비어 있다. 단계 0.3) 종료 0. `pnpm test` 끝 줄: **146파일, 3282 통과, 2 건너뜀, 103.62초**(하한 146·2779. 단계 8과 같은 수). 단계 9는 문서만 고쳐 수가 바뀌지 않는다. `pnpm lint` 통과(관문 안, `CLAUDE.md` 포함. `pnpm test`의 시간을 적은 뒤 다시 돌려 통과). **관문은 스펙의 상태 줄을 고치기 전에 돌렸다**: 관문의 `git diff --quiet "$spec" -- docs/specs/ddl-export.md`는 고정 커밋 `fee5fda`와 스펙을 견주므로 상태 줄(`Approved` → `구현 완료`)을 고친 뒤에는 실패한다. 스펙과 `fee5fda`의 차이는 상태 줄 하나다(`git diff fee5fda -- docs/specs/`로 봤다). 다음에 관문을 돌리려면 리드가 `ddl-export-spec.txt`를 이 커밋으로 옮긴다.

### 정한 세부

스펙이 열어 둔 세부를 구현자가 정하면 여기에 적는다. 한 줄에 하나: **자리**(FR·AC·부록의 행), **선택지**, **고른 것**, **이유**, **쓰인 파일**. 결과(`text`, `counts`, 문제, CLI의 출력)를 바꾸는 것은 여기에 적지 않고 멈추고 알린다. 미리 알려진 자리는 다음이다.

| 자리 | 정할 것 | 고른 것 |
| --- | --- | --- |
| 결정 1 | `ddl/` 아래 파일의 나눔과 이름 | 단계 1: `ddl/{types,export,dialect-check,read,issues,text,column-type}.ts`, `ddl/dialects/{postgresql,mysql,raw-type,index}.ts`, 도우미 `testing/ddl/models.ts`, `testing/ddl-work.ts`. 권고에 없는 둘: `column-type.ts`(컬럼마다 타입 풀기, 매개변수 거르기, `foreignKeyType`·`mapType` 부르기와 그 문제), `dialects/raw-type.ts`(부록 B의 공백 여섯·손대지 않는 글·ASCII 소문자·자동 증가 낱말을 두 방언이 함께 쓴다) |
| 결정 5 | 일의 종류의 이름과 세는 자리 | 권고대로 `'ddl-object'`, `'ddl-name'`, `'ddl-issue'`, `'ddl-text'`(`command/work.ts`, F03 서명이 마지막). 단계 1에서 세는 자리: `'ddl-object'`는 읽은 엔터티 항목과 속성 칸(내보내기 한 번에 한 번 알린다), `'ddl-issue'`는 모은 문제 수, `'ddl-text'`는 이은 조각의 코드 단위 수의 합. `'ddl-name'`은 단계 4부터. 0칸은 알리지 않는다(`scope.test.ts`가 `zeroDdlWork`로 본다) |
| 결정 1 (단계 2) | 단계 2 파일의 나눔 | 권고대로 `ddl/columns.ts`(컬럼 하나: 이름, 타입, NULL, 기본값, 주석, `unencodable-text`, `comment-too-long`, `default-type`과 도메인이 물려준 것을 도메인마다 한 번 보는 `DomainUses`), `ddl/keys.ts`(키, `key-column`, `key-type`, PK의 NOT NULL과 `nullable-primary-key`). `defaultValue` 읽기는 `command/dictionary/read.ts`의 `readDefaultValue`(색인과 컬럼이 함께 쓴다. source-guard를 받는다), 색인의 항목 타입 이름은 `DomainSource` |
| FR-09 MySQL "시각 컬럼" | 날것 타입의 "앞 공백"이 어느 글자인가 | 부록 B의 공백 글자 여섯(`raw-type.ts`의 `trimSpaces`). `\s`와 갈리는 것은 앞에 U+00A0 같은 ASCII 밖의 공백이 있는 날것 타입뿐이다(그런 타입은 MySQL이 받지 않는다). 리드가 볼 것으로 아래에도 적었다 |
| FR-05 "쓸 수 없는 글자"의 키 이름 | MySQL PK의 적힌 이름도 보는가 | 방언이 그 종류의 이름을 쓸 때만 본다: 어느 `nameGroups`에도 없는 종류는 "이 방언이 쓰지 않는다"(FR-02)이고 FR-05는 "DDL에 들어가는 글"만 본다. 그래서 MySQL의 PK 이름은 보지 않는다(`columns.test.ts`가 본다) |
| 결정 5 (단계 2) | 세는 자리 | `'ddl-object'`에 키의 속성 칸을 더했다(읽은 칸마다 하나). 색인의 `'dictionary-index'` 칸 수는 그대로다(`domain-sources.test.ts`가 값 7로 본다) |
| 결정 1 (단계 3) | 단계 3 파일의 나눔 | 권고대로 `ddl/links.ts`(링크 모으기, 참조되는 키, 쌍, 참조 동작, `set-null-not-null`, 타입 견주기, 다대다, FK 순서. 부모에서 읽는 것은 `ParentReader`가 엔터티마다 한 번: 키, `linked` 부모의 테이블명·스키마와 참조되는 속성). 권고에 없는 둘: `column-type.ts`의 `keptParameters`(매개변수 거르기를 `linked` 부모의 논리 타입에도 쓴다. 문제는 내지 않는다), `columns.ts`의 `ComparedType`(컬럼마다 견주는 쪽: 풀린 날것 글자나 아는 타입의 글자. `KeyAttribute.compared`로 간다). 자식의 (링크, 부모 속성) → 속성 맵은 `export.ts`의 속성 반복에서 만든다(`migratedFrom` 항목마다, 같은 쌍은 첫 것) |
| 결정 5 (단계 3) | 세는 자리 | `'ddl-object'`에 더했다: `migratedFrom` 항목, 관계·서브타입 항목과 멤버, 참조되는 키의 속성(쌍), 부모 키 목록의 항목(엔터티마다 한 번), `linked` 부모의 속성 칸(엔터티마다 한 번) |
| 결정 12, FR-07 | 방언 함수를 부르는 차례 | 링크는 관계 목록, 그다음 서브타입과 멤버의 순서로 보고 FK는 끝에 FR-07의 순서로 정렬한다. 쌍 하나에서 `comparableType`은 자식 쪽, 부모 쪽 차례(날것인 쪽만). `referentialAction`은 `parentDelete`, `parentUpdate` 차례. `linked` 부모의 논리 타입은 자식이 날것일 때만 `mapType`에 준다(둘 다 아는 타입이면 견주지 않으므로. `foreign-keys.test.ts`가 본다). 글은 FK 순서로만 정해진다 |
| FR-05, FR-07 | 관계의 적힌 FK 이름의 `unencodable-text` | 단계 2의 키 이름과 같게 방언이 `foreignKey` 종류를 어느 `nameGroups`에 둘 때만 본다(`/physical/name`, `relationship "<r>"`, 필드 `physical/name`). 내장 방언은 둘 다 둔다 |
| 결정 1 (단계 4) | 단계 4 파일의 나눔 | 권고대로 `ddl/names.ts`: `checkIdentifier`(이름 하나의 길이와 글자. 스키마·테이블·컬럼·키·FK 이름을 읽는 자리에서 부른다: `export.ts`, `columns.ts`, `keys.ts`, `links.ts`의 FK와 `ParentReader`), `checkColumns`(테이블마다 컬럼명의 겹침), `checkNameGroups`(글의 순서로 훑는 묶음의 겹침과 `ambiguous-schema`). `keys.ts`의 `TableKeys.named`가 키를 글의 순서(PK, `alternate`, `inversion`)로 주고, `links.ts`가 FK 이름을 FR-07 순서로 준다(D-05 Q3대로 쌍 하나가 `logical`인 FK 포함, 키가 `logical`인 링크는 뺀다). 테이블 정렬을 문제를 다 모으기 전으로 옮겼다(결과는 같다). 이름 공간의 열쇠는 `JSON.stringify([묶음, 's' 또는 't', 스키마 열쇠나 테이블 자리, nameKey])`(이름에 어떤 글자가 있어도 열쇠가 섞이지 않는다) |
| 결정 5 (단계 4) | `'ddl-name'`을 세는 자리 | 이름 공간 맵을 찾은 수: 컬럼마다 하나(`checkColumns`), 묶음에 든 객체마다 그 묶음 수(겹침), 스키마 있는 쪽을 모을 때와 스키마 없는 쪽을 찾을 때 `schema` 묶음마다 하나. 내보내기 한 번에 한 번 알린다(0이면 알리지 않는다). `scope.test.ts`의 일 테스트에 `ddl-name`이 알려짐을 더했다 |
| FR-06, FR-08 (단계 4) | 바이트 길이에서 짝 없는 서로게이트 | 3바이트(U+FFFD로 바꿔 세든 WTF-8로 세든 같다. 그 이름은 `unencodable-text` 오류다). 리드 확인(D-05) |
| FR-02 (단계 4) | `nameKey`·`identifierProblem`을 부르는 차례 | `identifierProblem`은 이름을 읽는 자리에서 한 번(테이블명, 스키마, 컬럼, 키, FK, `linked` 부모의 셋). `nameKey`는 컬럼명마다, 묶음에 든 객체마다, 테이블의 스키마마다 한 번. 결과는 차례와 상관없다 |
| 결정 1 (단계 5) | 단계 5 파일의 나눔 | 권고대로 `ddl/{example,dialect-contract,issues,determinism}.test.ts`, `ddl/golden/shop.{postgresql,mysql}.sql`, 도우미 `testing/ddl/{table-model,shuffle}.ts`와 `testing/ddl/table-model.test.ts`. 제품 코드의 변경은 `export.ts`의 `tableCopy`·`foreignKeyCopy` 둘뿐이다 |
| D-05 (단계 3 행) | 방언에 넘기는 중간 표현을 어디서 복사하는가 | 글을 이을 때 `createTable`과 `addForeignKey`를 부르기 바로 전에 부를 때마다 새 객체로 준다: FK는 `table`·`references`·두 컬럼 배열, 테이블은 컬럼마다(그 `mapped`·`default` 포함), 키마다 컬럼 배열까지. 중간 표현을 만드는 자리(`links.ts`의 공유된 `{ schema, name }`)는 그대로다. 결과는 같다(`dialect-contract.test.ts`가 기준 파일과 견준다). **단계 5 리뷰 대응에서 테이블 쪽 복사(`tableCopy`)를 지웠다**(리드 결정: 방언이 받은 표를 고쳐도 그 뒤에 그것을 읽는 곳이 없어 관찰할 수 없다). FK 쪽 복사는 그대로다 |
| FR-13의 3 (단계 5) | 표 모델의 엔터티·컬럼 이름 | `tableModel(dialect, hex)`의 모델 ID는 `tables`. 부록 A 행마다의 컬럼은 테이블 `types`(PK `id`는 `nullable` 없음), 예약어는 테이블 `select`(컬럼 `from`, `group`)와 `order`(`where`), PostgreSQL만 `Mixed`와 `mixed`, 이름은 테이블 `이름 표`의 `a b`·`한글`·`` q"u`o'te ``·`back\slash`, 글자와 기본값은 테이블 `texts`(주석과 글 기본값 `it's \ 한글<CR><LF>line`, `42`, `1.5`, `TRUE`, `CURRENT_TIMESTAMP`, PostgreSQL `gen_random_uuid()`·MySQL `UUID()`), 식별 관계는 `lv1`~`lv3`, `parentKey`는 `ak_parent`·`ak_child`, 단일화는 `uni_a`·`uni_b`·`uni_c`, 자기 참조 `node`, 고리 `mut_a`·`mut_b`, 참조 동작은 `act_parent`와 동작마다 자식 하나(`parentDelete`와 `parentUpdate`에 같은 값. PostgreSQL 다섯, MySQL 넷), `linked`는 `EXT`(`erdmaker_<hex>_linked`)와 `uses_ext`, 자동 증가는 `auto_parent`·`auto_child`. 넣는 행의 값은 단계 8에서 정한다. 오류는 없고 경고는 방언마다 둘(`types.id`의 `nullable-primary-key`, PostgreSQL `bin16`·MySQL `d_none`의 `type-approximated`) |
| AC-08 (단계 5) | 뒤섞기의 모양 | `shuffleModel(model, seed)`: 네 목록과 멤버를 `Random(seed)`로 섞고(Fisher-Yates), 모든 객체의 키를 뒤집고(스택으로 걷는 깊은 복사), 사전마다 `domains`를 뒤집고, 항목마다 `file`을 같은 폴더의 `moved-<n>-<이름>`으로 바꾼다. 씨앗은 1~20. 단계 5 리뷰 대응: 매니페스트도 키를 뒤집고(`schemas`의 `{ name, role }` 포함), `dir`과 모든 파일(매니페스트 포함)을 접두 폴더 `shuffled-<seed>/` 아래로 옮긴다(접두 하나라 파일끼리의 자리는 그대로다) |
| 결정 1 (단계 6) | 단계 6 파일의 나눔 | 권고대로 `ddl/ddl-work.test.ts`, `ddl/ddl.perf.test.ts`, 도우미 `testing/ddl/big-model.ts`(`bigDdlModel(n)`: 엔터티 `e<i>`, 물리명 `T_<i>`, 속성 15개 = PK `id`(`integer`, `nullable: false`) + `a1`~`a13`(일곱 타입을 돌려 씀: `string` 50·200, `integer`, `decimal(15,2)`, `date`, `datetime`, `boolean`) + `up`(`i > 0`이면 `r<i>`로 `e<i-1>.id`에서 이주, `rolenamed`), 키 `pk`와 `inversion` `ix`(`a1`), 관계 `r1`~`r<n-1>`. `ddlModel`로 짓는다). 제품 코드는 바꾸지 않았다 |
| AC-13 (단계 6) | 일의 양 사례의 모양 | 일의 양은 방언마다 사례 여섯(엔터티, 넓은 테이블, 한 부모, **한 자식**, 같은 컬럼명, 사전 파일)과 PostgreSQL만의 주석 사례. 비는 DDL용 네 종류의 합으로 잰다. 하한은 테스트가 데이터에서 셈한다: `objectsOf`(엔터티 + 속성 + 키의 속성 + 관계 + 서브타입 멤버 + `migratedFrom` 항목) ≤ `ddl-object`, 사례마다 더해 엔터티 15n, 넓은 테이블 2n(속성과 키의 속성), 한 부모 n, 한 자식 2n, 같은 컬럼명 `ddl-issue` ≥ n과 `ddl-name` ≥ 2n(문제가 정확히 n개이고 모두 `duplicate-name`), 주석 `ddl-text` ≥ 1,000 × 길이. 같은 컬럼명은 한 테이블 안의 `a<i>`·`b<i>`가 물리명 `C<i>`를 나눈다. 사전 파일은 파일마다 도메인 하나(`d<j>`), 속성 3,000개(엔터티 100 × 30)가 `d0`~`d199`를 돌려 쓴다(파일 400개에서 `d200` 뒤는 쓰이지 않는다). 주석은 1,000 컬럼 한 테이블이고 이름(주석)이 정확히 그 코드 포인트 수다. **주석 사례는 PostgreSQL만**: MySQL의 컬럼 주석 한도 1,024에서 2,000자는 `comment-too-long` 오류라 글이 나오지 않는다(스펙은 방언을 적지 않았다. 결과를 바꾸지 않는 테스트의 선택이다). **한 자식 사례(스펙에 없는 것을 더함)**: 자식 `c` 하나에 부모 n개가 링크 n개로 속성을 하나씩 옮긴다. 6.4의 (4)·단계 3의 (13) "자식 속성을 링크마다 속성 목록을 훑어 찾음"은 한 부모 사례에서는 자식마다 속성이 둘이라 선형이어서 잡히지 않는다(아래 "깨뜨려 확인한 것"). FR-14의 맵 "자식의 (링크, 부모 속성)"을 직접 겨누는 사례로 더했다(조건을 낮추지 않고 더한 것이다) |
| AC-13 시간 (단계 6) | 시간 테스트의 꼴 | `naming.perf.test.ts`와 같은 꼴: 모델은 파일에서 한 번 짓고, 방언마다 `test.for`로 테스트 하나(`test.each`는 문맥의 `annotate`를 주지 않는다), 준비 1회 뒤 5회, 가장 빠른 것 < 1,000 ms, `counts`와 `issues: []`는 재는 구간 밖, 제한 시간 60초, 잰 값은 `annotate` |
| 결정 8 | 테스트용 비밀번호의 글자, 기본 접속 주소의 꼴 | 비밀번호 `erdmaker-test`(compose, CI 작업 `db`, `connect.ts`의 `TEST_PASSWORD` 세 곳). 기본 주소 `postgres://postgres:erdmaker-test@localhost:55432/postgres`, `mysql://root:erdmaker-test@localhost:53306/`. 실패 문구의 주소는 비밀번호를 `***`로 바꾼다(`withoutPassword`). compose는 `127.0.0.1:55432`·`127.0.0.1:53306`에만 연다. CI의 서비스는 `55432:5432`·`53306:3306` |
| 결정 13 | 두 드라이버의 접속 제한 옵션 이름과 값 | 기억대로였다: `pg`의 `connectionTimeoutMillis: 2000`, `mysql2`의 `connectTimeout: 2000`(`CONNECT_TIMEOUT_MS`). 기다리기는 관리 접속에만: 실패하면 1초 쉬고, 실패한 뒤 지난 시간(`performance.now()`)이 30초 이상이면 마지막 오류와 주소로 던진다(`Cannot connect to <주소> in <초> s: <오류>`). 작업 접속은 한 번만 시도한다. 실패한 `pg` 접속은 `end()`로 닫고, 두 드라이버 모두 접속 객체의 `error` 사건을 삼킨다(끊긴 뒤의 사건이 프로세스를 죽이지 않게) |
| FR-01 "`ddlDialects`는 얼려 있다" | 바깥만 얼리는가, 방언 객체와 그 안의 배열까지 얼리는가(분석은 깊이 얼림을 권한다) | 깊이 얼린다: `ddlDialects`, 방언 객체, `identifierLimit`, `commentLimit`, `nameGroups`와 각 묶음과 `kinds`(`dialects/index.ts`. `data-types.test.ts`가 본다) |
| FR-02 방언의 모양 검사 | 멤버를 어떻게 읽는가 | 보통의 속성 읽기(`dialect[member]`)로 인터페이스 순서대로 한 번씩 읽는다. 그래서 클래스 인스턴스의 프로토타입 메서드도 된다. 읽기가 던지면 그 멤버가 `malformed`다. 값은 복사해 두고 함수는 `this`를 받은 방언으로 부른다. 돌려준 값은 모양을 본 뒤 복사해 쓰고, 그 값을 읽다가 던지면(getter, Proxy) `returned an unexpected value`다. `commentLimit`은 `undefined`만 없는 것이다(`null`은 잘못). 빈 `nameGroups`와 빈 `kinds`는 받는다(`dialect-check.ts`) |
| FR-02 단계 1의 내장 방언 | 아직 불리지 않는 함수 | `nameKey`는 스펙의 값(PostgreSQL 그대로, MySQL ASCII 소문자), `addForeignKey`는 FR-09의 FK 모양 그대로 썼다(정해진 글이라 자리만 채우는 것보다 낫다고 봤다). `identifierProblem`과 `referentialAction`은 모양만(`undefined`). 각각 단계 3·4에서 테스트와 함께 채운다 |
| FR-13 "서버 설정 단언" | 단언을 `beforeAll`에 두는가, 테스트 하나로 두는가 | 파일의 `beforeAll`(도우미 `openPostgres`·`openMysql` 안, 작업 접속에서). `@@character_set_database`와 `client_encoding`이 그 데이터베이스·접속의 값이라 데이터베이스를 만든 뒤에 본다. 그래서 단언이 실패하면 장부대로 정리한다(8.7의 11). `version()`은 `postgresql version(): …`, `mysql version(): …` 한 줄, MySQL은 `mysql @@lower_case_table_names: <n>` 한 줄을 더 찍고, 만든 데이터베이스 이름도 `<방언> database: <이름>`으로 찍는다(8.8에서 그 실행의 것만 남았는지 보려고) |
| FR-13의 3 | 표 모델의 엔터티·컬럼 이름과 넣는 행의 값 | 이름은 단계 5의 것. 넣는 행: `texts`에 `id`만(1) 넣어 기본값 여섯을 읽는다(글은 `toBe`, 수는 `Number(값)`, 불리언은 PostgreSQL `true`·MySQL `tinyint(1)`의 `1`, 식은 NULL 아님). `linked`는 PostgreSQL이 테스트 데이터베이스 안에 스키마 `erdmaker_<hex>_linked`와 `"EXT" ("ext_id" integer PRIMARY KEY)`, MySQL이 도우미가 만든 데이터베이스 `…_linked`에 `` `EXT` (`ext_id` int NOT NULL PRIMARY KEY) ``. 그 뒤 `EXT`에 7, `uses_ext`에 `(1, 7)`. 자동 증가는 부모에 값 없이 한 행(`DEFAULT VALUES RETURNING`, `() VALUES ()`의 `insertId`)과 그 키의 자식 한 행. 참조 동작은 카탈로그의 `delete_rule`·`update_rule`로 본다(행으로 보지 않는다) |
| FR-13의 2 | 예제의 행 | 스펙의 "기본값 없는 NOT NULL 컬럼만"에 둘을 더했다: `ORDERS.BILL_ADDR_NO`(NULL 허용이지만 `SET NULL`을 보려면 값이 있어야 한다), `CATEGORY`·`PRODUCT` 한 행씩(`ORDER_ITEM.PROD_NO`가 NOT NULL FK다). 결과를 바꾸지 않는 테스트의 준비다. 고객 1(주문)·2(주소의 주인), 주소 10(배송)·11(청구), 주문 100, 항목 (100, 1). 거부의 확인: PostgreSQL은 오류의 `code` `23503`과 `constraint` `FK_ORDERS_CUSTOMER`, MySQL은 `errno` 1451과 문구의 ``CONSTRAINT `FK_ORDERS_CUSTOMER` `` |
| FR-13의 1·3 | 기대값을 어디에 두는가 | 새 도우미 `testing/ddl/expected.ts`(계획의 파일 목록에 없던 것. 두 DB 테스트가 함께 쓴다. `pg`·`mysql2`를 가져오지 않는다). 값으로 적은 것: 예제 35컬럼의 이름·자리·NULL 여부·카탈로그 타입(부록 A의 "카탈로그"와 날것 `bigint`·`jsonb`), PK 10·UNIQUE 3·인덱스 1·FK 12, 표 모델의 FK 15(MySQL 14)와 `types`의 타입 20. 모델의 데이터에서 읽는 것: 테이블 목록, 테이블마다 컬럼 이름의 순서, 주석(엔터티·속성의 `name`), PK 컬럼, `texts`의 기본값. 카탈로그는 PostgreSQL `information_schema.columns`·`format_type`·`col_description`·`obj_description`, `table_constraints`·`key_column_usage`(`ordinal_position`)·`referential_constraints`(참조 컬럼은 `position_in_unique_constraint`로 짝짓는다), 인덱스 `pg_index.indkey`. MySQL은 `information_schema`의 `COLUMNS`(`COLUMN_TYPE`, `EXTRA`), `TABLES`, `TABLE_CONSTRAINTS`·`KEY_COLUMN_USAGE`·`REFERENTIAL_CONSTRAINTS`, `STATISTICS`(`SEQ_IN_INDEX`). MySQL의 서버가 만든 인덱스는 규칙(이름과 컬럼이 그 테이블의 FK와 같음)과 수 7을 함께 단언한다 |
| FR-13 | 예제와 표 모델을 한 데이터베이스에서 | `describe` 둘(예제, 표 모델)이 차례로 돈다. 예제의 `afterAll`이 예제 테이블을 지운다(PostgreSQL `DROP SCHEMA public CASCADE; CREATE SCHEMA public`, MySQL `FOREIGN_KEY_CHECKS = 0`으로 `DROP TABLE`). 그래서 각 `describe`의 "테이블이 모델의 것뿐"이 선다 |
| 5장 | `pnpm test`가 돈 파일 목록을 얻는 명령의 꼴, 문서 포맷 확인의 꼴 | `pnpm exec vitest list`(종료 0, 1,869줄, `dbtest`가 든 줄 0) |
| 단계 8 | `pg`를 가져오는 꼴, 넣은 세 패키지의 버전 | `import pg from 'pg'`(값은 `pg.Client`, 타입은 `pg.Client`·`pg.QueryResultRow`·`pg.DatabaseError`. `NodeNext`에서 그대로 됐다), `import mysql from 'mysql2/promise'`. 버전: `pg` 8.23.1, `mysql2` 3.24.6, `@types/pg` 8.23.1(`pnpm add -D -w`가 `^`로 적었다) |
| 단계 8 | 출력에 `version()` 줄이 보이게 | `vitest.db.config.ts`에 `reporters: ['verbose']`. Vitest 5.1.2의 기본 보고기는 통과한 파일의 `console.log`를 찍지 않았다(AC-12의 "출력에 두 서버의 `version()`"이 서지 않는다). `pnpm test`의 설정은 그대로다 |
| 결정 1 (단계 7) | 단계 7 파일의 나눔 | 권고대로 `project/ddl.ts`(`exportDdlProject`, `DdlProjectResult`. `project/naming.ts`와 같은 `readProject`의 꼴)와 `project/ddl.test.ts`, `cli`의 `export-ddl.test.ts`, `third-dialect.test.ts`. `main.ts`에 더한 것: `exportArgs`(인자 해석), `exportDdlMain`, `severalModels`, `reportIssues`(`validate` 줄과 오류 수. 세 명령이 함께 쓴다), 공개 `ddlIssueLine`(`violationLine`처럼 단위 테스트한다). `Output`은 그대로다 |
| AC-03 | 장난감 방언의 모양과 가져오기 검사 | `toyDialect(max)`: `id: 'toy'`, 대괄호 인용(`]`를 두 배), 타입 `TOY_*`, 문장 `MAKE TABLE … WITH … END`·`MAKE LOOKUP`·`NOTE`·`LINK … FROM … TO …`, `nameGroups`는 `schema` 묶음 하나에 다섯 종류, `nameKey`는 그대로, `commentLimit` 없음. 가져오기 검사는 `@erdmaker/core`, `@erdmaker/core/node`, `node:` 모듈에 **테스트 실행기 `vitest`**를 더한 것만 받는다(테스트 파일이 `vitest`를 가져오지 않을 수 없다. 방언을 만드는 데는 쓰지 않는다). 한도 10의 기대값은 모델의 데이터에서 이름(테이블, 컬럼, 키의 적힌 이름이나 `<테이블>_<키 ID>`, FK의 적힌 이름이나 `<자식 테이블>_<링크 ID>`, 멤버의 `<테이블>_<멤버 ID>`)을 세어 만든다 |

### 깨뜨려 확인한 것

(단계와 번호마다 본 실패. 리뷰어가 넣은 변이와 살아남은 것)

- **단계 1**(구현자, 스크립트로 넣고 `packages/core/src/ddl`의 단위 테스트를 돌린 뒤 되돌렸다. 23개 모두 실패를 봤다): (1) PostgreSQL `length`의 한도를 `>=`로 → 경계 테스트 1, MySQL `scale`을 `>=`로 → 1, MySQL에서 `scale`을 `precision`보다 먼저 → "several limits" 1 (2) MySQL의 `scale is over the precision`을 뺌 → 2, PostgreSQL에 넣음 → 1 (3) `longtext`의 `keyable: false`를 뺌 → 1 (4) 거르지 않은 타입을 `mapType`에 → 9, 모델의 타입 객체를 그대로 → 10 (5) 날것 타입에 `mapType`을 부름 → 1, 이주되지 않은 속성에 `foreignKeyType`을 부름 → 1 (6) 앞뒤 공백을 떼지 않음 → 2, 탭을 낱말 구분으로 보지 않음 → 2, MySQL에서 손대지 않는 글을 고침 → 7, 6행에서 남는 낱말이 없을 때 빈 글 → 2. "`identity`를 `comparableType`의 경고로 씀"은 단계 1에 `comparableType`을 부르는 자리가 없어 단계 3으로 미뤘다 (7) `no-type`인 속성에 다른 타입 문제도 냄 → 2 (8) 스키마 있는 것 먼저 → 3, `localeCompare` → 1 (9) `linked`를 엔터티 ID로 판정 → 2 (10) 방언 검사를 `validateModel` 뒤로 → 2, `<멤버>`를 마지막 것으로 → 2 (11) 던진 글을 `message`에 실음 → 7 (12) 정렬에서 `path`를 뺌 → 4 (13) 인용을 코드 단위 50에서 자름 → 1(`cite`를 직접 부른 테스트).

- **단계 2**(구현자, 스크립트로 하나씩 넣고 `packages/core/src/ddl`과 `packages/core/src/command`의 단위 테스트를 돌린 뒤 되돌렸다. 34개 모두 실패를 봤다. 수는 실패한 테스트 수): (1) 속성의 `default`가 있는데 도메인의 것 → 2, 날것 타입으로 덮은 속성에 도메인의 것을 안 씀 → 3 (2) 도메인 문제를 쓰는 속성마다 → 3, 쓰는 컬럼이 모두 날것인데 봄 → 2, `logical` 속성만 쓰는데 봄 → 1 (3) 식도 봄 → 17, 날것 타입도 봄 → 2, `integer`의 `1.5`를 받음 → 2, `decimal`에 불리언을 받음 → 7 (4) MySQL 식을 모두 괄호 없이 → 9, 모두 괄호로 → 7, 시각 컬럼이 아닌데 그대로 → 1, `now(7)`을 그대로(`[0-9]`) → 1, 식을 떼어 적음 → 1 (5) MySQL `\`를 그대로 → 2, PostgreSQL에서 `\`를 두 배로 → 2 (6) `'` 이스케이프를 뺌 → 2, `"` → 1, `` ` `` → 1 (7) `nullable` 없는 PK 속성을 NULL 허용으로 → 3, `logical` PK에 `NOT NULL`·PK 줄 → 3, PK의 `logical` 속성에 경고 → 1 (8) 주석을 `definition`에서 → 1, 주석 한도를 코드 단위로 → 1, 한도를 `>=`로 → 2 (9) `unencodable-text`를 객체에 하나만 → 4, 식의 경로를 `/default`로 → 1, 문구에 목록의 자리 → 9 (10) `inversion`을 PostgreSQL `CREATE TABLE` 안에 → 1, MySQL PK에 이름 → 1 (11) `domainSources`를 뒤의 것으로 → 1, `dictionary-index.ts`에 전개 연산자 → 1(`source-guard.test.ts`) (12) `-0`을 `-0`으로 → 2.
- **단계 3**(구현자, 스크립트로 하나씩 넣고 `packages/core/src/ddl`의 단위 테스트를 돌린 뒤 되돌렸다. 25개 모두 실패를 봤다. 수는 실패한 테스트 수): (1) FK 순서를 링크 ID로만 → 9, 부모 테이블명으로 → 11 (2) 컬럼을 키 순서가 아니게(뒤집음) → 4 (3) `parentKey`를 무시하고 PK → 2 (4) `none`에서 절을 뺌 → 2, 키가 없을 때 `NO ACTION` → 28 (5) MySQL `set-default`를 냄 → 1 (6) 자기 참조의 `note`를 `delete`에도 → 1, 자기 참조가 아닌 것에도 → 6 (7) `set-null-not-null`을 관계마다 하나로 → 1, PK라서 NOT NULL인 컬럼을 뺌 → 1 (8) 키가 `logical`인데 쌍마다의 검사도 함 → 2 (9) 둘 다 아는 타입인데 견줌(`linked` 부모를 언제나 `mapType`에) → 1, `comparableType`을 자식에만 → 9, 문구에 줄이기 전의 글 → 5, `createTable`이 받는 `type`을 견주는 꼴로 바꿈 → 2 (10) 자식이 `linked`인 링크를 검사함 → 1 (11) `linked`인 연관 엔터티를 풀지 못한 것으로 → 2, `child` 쪽을 먼저 → 2, 두 끝이 같은 엔터티일 때 관계 하나로 통과 → 1 (12) 서브타입 멤버의 FK에 `ON` 절 → 3. 더한 것: PostgreSQL의 `set-default`를 `undefined`로 → 1, 적힌 FK 이름을 무시 → 7, `linked` 부모의 이름 경고를 FK마다 → 2. **단계 1에서 미룬 것**: "`identity`를 `comparableType`의 경고로 씀"(견줄 때 부모의 날것에 `foreignKeyType(…).identity`면 `identity-on-foreign-key`를 냄) → 6(`foreign-keys.test.ts`의 `GENERATED ALWAYS AS IDENTITY` 부모 사례 포함). **넣지 않은 것 둘**: (10)의 "자식이 `linked`인 링크의 FK를 냄"은 `linked` 엔터티의 속성 맵을 만들지 않아(FR-03) 변이 한 줄로 넣을 수 없다. `scope.test.ts`가 그 FK가 글에 없음을 본다. (13) "자식 속성을 속성 목록을 훑어 찾음"은 답이 같아 단계 6의 일의 양이 잡는다.
- **단계 1 리뷰 대응**(구현자, 커밋 `f4efa81`. 단계 1 커밋을 떼어 둔 작업 폴더에서 넣고 되돌렸다): `column-type.ts`의 `precision` 집합에 `integer` → 격자 2, `postgresql.ts`의 `scale === undefined`를 `!scale`로 → 1(`scale: 0`), `dialect-check.ts`에서 `unsupported`를 먼저 봄 → 1, `cite(written.text)`를 `written.text`로 → 1.

- **단계 4**(구현자, 스크립트로 하나씩 넣고 `packages/core/src/ddl`의 단위 테스트를 돌린 뒤 되돌렸다. 모두 실패를 봤다. 수는 실패한 테스트 수): (1) PostgreSQL `nameKey`를 소문자로 → 8, MySQL `nameKey`를 그대로 → 9 (2) PostgreSQL을 `characters`로 → 9, MySQL을 `bytes`로 → 9, 한도를 `>=`로 → 3 (3) 만든 이름을 길이 검사에서 뺌 → 4, 두 꼬리 문구를 서로 바꿈 → 4 (4) 겹침을 묶음마다 하나씩 → 5, 상대를 묶음 순서로 고름 → 2 (5) 컬럼의 겹침을 첫째에도 → 377, 스키마가 다른 테이블끼리도(스키마 열쇠를 버림) → 7 (6) 스키마 없는 테이블을 `public`과 한 이름 공간으로 → 3 (7) `ambiguous-schema`를 스키마 있는 쪽에 → 443, 양쪽에 → 21 (8) MySQL에서 PK 이름을 검사 → 4, PostgreSQL에서 FK를 스키마 묶음에 → 5 (9) `CTID`를 막음 → 1, 테이블명 `ctid`를 막음 → 1, 컬럼명 `PRIMARY`를 막음 → 1, 앞 공백을 막음 → 1 (10) `linked` 테이블을 이름 묶음에 넣음 → 7(D-05 Q2 사례 포함) (12) 스키마 이름의 길이·글자 문제를 스키마 이름마다 한 번만 → 2. 더한 것: MySQL에서 끝 공백을 BMP보다 먼저 봄 → 1(D-05 Q1), 쌍 하나가 `logical`인 FK를 이름 검사에서 뺌 → 1(D-05 Q3). **넣지 않은 것**: (11) "테이블 수만큼 다시 훑음"은 답이 같아 단계 6의 일의 양이 잡는다.
- **단계 3이 남긴 D-05 (라) 테스트**(`b6e2c6b`): 이제 `identifier-too-long`으로도 막는다. 변이 "키를 보기 전에 `reader.table(parent)`를 부름" → `foreign-keys.test.ts`의 D-05 (라) 1개 실패. 같은 변이에 `ParentReader`의 물리명 `unencodable-text`까지 끄면 그 테스트가 여전히 실패하고, 받은 목록에 더해진 것이 `identifier-too-long`(`entity "p": name "Px…" is 72 bytes long; postgresql allows 63`)임을 봤다(`scope.test.ts`의 `linked` 글자 테스트도 1 실패). 테스트는 고치지 않았다.

- **단계 5**(구현자, 스크립트로 하나씩 넣고 `packages/core/src/ddl`, `packages/core/src/testing/ddl`, `packages/core/src/command/dictionary`의 단위 테스트를 돌린 뒤 되돌렸다. 모두 실패를 봤다. 수는 실패한 테스트 수): (1) 테이블 정렬을 뺌(엔터티 목록 순) → 15(결정성 6 포함), FK 정렬을 뺌(관계 목록 순) → 27(결정성 6, 예제 6) (2) 정렬 뒤 서브타입 멤버의 FK 자리를 멤버 목록 순으로 채움 → 14(결정성 2) (3) 같은 ID의 도메인을 뒤의 것으로 → 3(`domain-sources.test.ts`, `dictionary-index.test.ts`, `dictionary-broken.test.ts`. 결정성은 잡지 못한다: 겹친 도메인 ID가 없는 모델은 뒤섞어도 답이 같다) (4) FK 묶음 앞의 빈 줄을 둘로 → 48, 끝에 빈 줄 → 23, 머리말에 모델 `name` → 23 (5) `;`를 방언에 맡김(생성기는 줄바꿈만, 내장 `createTable`이 `;`를 붙임) → 3(`dialect-contract.test.ts`의 `A;\nB;\n`) (6) 오류일 때 `counts.tables`를 남김 → 74, 경고만 있어도 글을 비움 → 42 (7) 기준 파일 한 바이트 → 1 (8) FK 견주기에서 `mapType`을 다시 부름 → 3(16번 단언 2) (9) `createTable`의 문장 순서를 뒤집음 → 11 (10) `ddlDialects`의 바깥을 얼리지 않음 → 2 (11) `unencodable-text` 문구에 `path`를 씀 → 17(결정성 2) (12) 모델의 엔터티 목록을 제자리에서 정렬 → 192(얼린 모델에서 `TypeError`가 던져져 `internal`이 아니라 테스트가 던진다. `DialectFault`만 잡는 것은 D-05 단계 1의 결정대로다). **D-05의 복사**: `addForeignKey`에 복사 없이 줌 → 1(`dialect-contract.test.ts` "gives each foreign key its own table and reference objects"). `createTable`에 복사 없이 줌 → 0: 지금은 테이블의 객체가 다른 문장과 나눠지지 않아 그 테스트("gives each table its own objects, apart from the foreign keys")는 복사 없이도 통과한다. 지키는 테스트로 두었다.
- **단계 4 리뷰 대응**(구현자, 커밋 `5841f70`, 단계 5와 따로): `names.ts`에서 겹친 객체를 다른 묶음에 등록하지 않음(묶음을 다 본 뒤 겹침이 없을 때만 등록) → 새 "여러 묶음" 테스트 1, 짝 없는 서로게이트를 2바이트로 → 새 "길이" 테스트 1. 처음 넣은 변이(겹침을 찾은 뒤의 묶음만 건너뜀)는 MySQL 묶음의 차례(`schema`의 `foreignKey`가 `table` 묶음보다 앞)에서는 살아남아 위의 꼴로 다시 넣었다.

- **단계 6**(구현자, `scratchpad/mut/mutate.py`로 하나씩 넣고 `ddl-work.test.ts`(8은 `ddl.perf.test.ts`)를 돌린 뒤 되돌렸다. 모두 실패를 봤다. 수는 실패한 테스트 수/13. 일을 늘리는 변이는 훑은 칸을 정직하게 센다(F05 5.4의 꼴)): (1) `export.ts`의 `noteWork(`를 `void (`로 → 13/13 (2) `ddl-object`를 지움 → 11(통과한 둘은 `ddl-object`를 보지 않는 같은 컬럼명 사례), `ddl-name` → 2, `ddl-issue` → 2(둘 다 같은 컬럼명), `ddl-text` → 1(주석) (3) 컬럼마다 `indexOf(model)`을 부름(공개 `resolveType`과 같은 일) → 2(사전 파일 사례의 "한 번") (4) 자식 속성을 링크의 키 속성마다 자식의 속성 목록을 훑어 찾음 → 2(**한 자식 사례만**. 한 부모 사례는 통과한다: 자식마다 속성이 둘이라 일이 선형이다) (5) 컬럼명 겹침을 앞선 이름을 모두 훑어 찾음 → 6(같은 컬럼명, 넓은 테이블, 한 자식) (6) 키의 컬럼을 맵을 훑어 찾음 → 2(넓은 테이블) (7) 조각마다 `+=`로 잇고 이은 글의 길이를 다시 셈 → 7(엔터티, 한 부모, 한 자식, PostgreSQL 넓은 테이블. 주석 사례는 조각 수가 같아 비가 2다) (8) 한도 1 ms → 2/2. **앞 단계에서 미룬 것**: 단계 3의 (13)은 위 (4)와 같은 변이다. 단계 4의 (11) "테이블 수만큼 다시 훑음"(`checkNameGroups`에서 테이블마다 훑은 객체를 모두 다시 셈) → 6(엔터티, 한 부모, 한 자식). (3)~(7)과 (11)을 넣은 채 `packages/core/src/ddl`과 `testing/ddl`의 단위 테스트 785개를 돌리면 실패는 위의 일의 테스트뿐이다(답이 같다).

- **단계 5 리뷰 대응**(구현자, 커밋 "Close the phase 5 review points", 단계 6 커밋 `770f420` 뒤에 따로. 넣고 `packages/core/src/ddl`과 `testing/ddl`의 단위 테스트 787개를 돌린 뒤 되돌렸다): (2) `tableModel`이 `{ ...ddlModel(…) }`를 돌려줌(바깥이 얼지 않음) → 새 "is frozen all the way down" 2 (3) 머리말에 `model.dir`을 붙임 → 결정성의 뒤섞기 4(옛 `shuffle.ts`로는 0), 머리말의 모델 ID를 매니페스트의 둘째 값으로 읽음(키 순서에 기댐) → 4(옛 것으로 0), `linkedSchemas`가 `schemas` 항목의 값을 키 순서로 읽음 → 2(표 모델 둘. 옛 것으로 0). 테이블 복사를 지운 것에는 변이를 넣지 않았다(지시대로). 넷째(던지는 getter)는 고칠 것이 없었다.
- **단계 7**(구현자, `scratchpad/mutate.py`로 하나씩 넣고 빌드한 뒤 `export-ddl.test.ts`와 `validate.test.ts`(12는 `project/ddl.test.ts`, 13은 `third-dialect.test.ts`)를 돌리고 되돌렸다. 20개 모두 실패를 봤다. 수는 실패한 테스트 수): (1) DDL을 `oneLine`으로 → 1(CR LF) (2) 끝에 줄바꿈을 더함 → 7, 마지막 줄바꿈을 뺌 → 7 (3) 경고에 종료 1 → 3, 내보내기 오류를 세지 않고 씀 → 3 (4) 오류 있는 모델에도 `ddl`을 두고 CLI가 첫 모델의 것을 찍음 → 2(`[invalid-model]`) (5) 경고를 셈 → 3, 두 오류 수를 따로 찍음 → 3 (6) 모델이 둘이면 첫 것을 냄 → 3, 넷을 모두 적음 → 1 (7) `in`으로 방언을 고름 → 3(`constructor`, `toString`, `__proto__`) (8) `--dialect=`를 `Unknown dialect`로 → 1 (9) `export` 뒤가 `ddl`이 아닐 때 모르는 명령 → 3 (10) `validate` 인자 수에 새 사용법 → 5 (11) `:undefined:undefined` → 1 (12) `ddl: undefined` 키 → 2, 프로젝트를 두 번 읽음 → 1 (13) 만든 이름의 길이를 보지 않음(한도 10에서 일부만) → 1 (14) `--dialect` 뒤의 `-x`를 다른 인자로 → 2, `--dialect`가 마지막일 때 `Unknown dialect: undefined` → 1.
- **단계 8**(구현자, 하나씩 넣고 `pnpm test:db`를 돌린 뒤 되돌렸다. 모두 실패를 봤다): (1) 컨테이너를 멈춘 채: 종료 1, 파일마다 `Error: Cannot connect to mysql://root:***@localhost:53306/ in 32 s: connect ETIMEDOUT`, `… postgres://postgres:***@localhost:55432/postgres in 32 s: timeout expired`(도우미의 문구. `Hook timed out`이 아니다), 전체 64.70초(파일마다 32초대), 테스트 24개는 `beforeAll` 실패로 돌지 않고 파일 둘이 실패다(통과로 건너뛰지 않는다) (2) `hookTimeout`을 지움: 두 파일 `HookTimeoutError: Hook timed out in 10000ms.`, 20.80초 (3) `pg`의 `connectionTimeoutMillis`를 지우고 `ERDMAKER_TEST_POSTGRES_URL`을 응답 없는 `10.255.255.1:5432`로: `Hook timed out in 60000ms.`(한 번의 시도가 30초 예산을 넘는다). 지우지 않은 채 같은 주소면 32.34초에 도우미의 `in 32 s: timeout expired`이고 문구의 비밀번호는 `***`다 (4) 두 도우미에서 `CREATE DATABASE` 바로 뒤에 던짐: 두 파일이 그 오류로 실패, 1.3초에 끝남(매달리지 않음), 그 실행이 찍은 `erdmaker_96ea6d0b13a0`, `erdmaker_8118d03a8854`, `…_linked`가 서버에 없고 남은 클라이언트 접속 0 (5) 두 방언의 `varchar(n)`을 `char(n)`으로: PostgreSQL 예제 컬럼, 표 모델 타입·기본값, MySQL 표 모델 타입 4개 실패, MySQL 예제는 넣기가 거부된다(`char(320)`) (6) MySQL 글 리터럴의 `\` 이스케이프를 뺌: 표 모델의 주석과 기본값 2 (7) PostgreSQL `bigserial` → `bigserial`(그대로 둠): 자동 증가 1 (8) 두 방언의 FK 컬럼과 참조 컬럼을 뒤집음: PostgreSQL 표 모델 FK 1, MySQL은 표 모델 넣기가 거부된다 (9) 두 방언의 `RESTRICT`를 `NO ACTION`으로: 예제와 표 모델의 FK 4 (10) `linked` 테이블을 만듦: 두 파일의 표 모델 넣기가 거부된다(`EXT`가 이미 있다) (11) 버전 단언을 `16.`으로: PostgreSQL 파일만 실패하고 끝난 뒤 남은 데이터베이스가 없다.
- **단계 7 리뷰 대응**(구현자, 커밋 `99c872f`, 단계 8과 따로. 테스트만 고쳤다. `main.ts`의 변이는 넣고 `cli`를 빌드한 뒤 그 파일을 돌리고 되돌렸다): (가) 물리명 `"A\tB\u001bC\u2028D"`가 겹친 컬럼 → stderr 전체 `…column name "A\tB\u{1b}C\u{2028}D" is already used by attribute "a" [duplicate-name]`(변이: DDL 문제 줄을 `oneLine` 없이 `output.err`로 → 1 실패) (나) 폴더 이름에 줄바꿈이 든 모델 둘 → `Several models … a\nx, b\ny; …` 한 줄(변이: `severalModels`를 `oneLine` 없이 → 1) (다) `chmod 000`인 하위 폴더가 있는 프로젝트 → 종료 2, stdout 비어 있음, `Cannot read <dir>: …` 한 줄, `validate`와 같음. root면 건너뛴다(변이: `exportDdlProject`의 `catch`를 없앰 → 1) (라) 가져오기 검사 정규식을 `^\s*(?:import|export)\b[^;]*?['"]([^'"]+)['"]`로 넓혔다(변이: `import './main.js';`를 더함 → 1. 옛 정규식은 부수 효과 가져오기를 보지 못한다) (마) `./-x`라는 실제 모델 폴더(임시 폴더를 `cwd`로 하는 `runIn`) → 0과 MySQL 기준 파일 바이트(변이: `./-`로 시작하는 인자를 옵션으로 → 2. 있던 "given as ./-x" 사례도 함께). `export-ddl.test.ts` 55 → 59, `third-dialect.test.ts` 4 그대로.

### 일의 수와 시간

(하한과 잰 칸 수, 시간 테스트 15번의 결과와 잰 값, `pnpm test`에 더한 시간, `pnpm test:db`의 시간, CI 작업 `db`의 시간)

- **단계 6 (2026-11-30)**: 일의 양(DDL용 네 종류의 합, n → 2n, 비): PostgreSQL 엔터티 500 → 1,000 659,541 → 1,322,541(2.005), 넓은 테이블 1,000 → 2,000 77,709 → 159,709(2.055), 한 부모 337,230 → 684,230(2.029), 한 자식 332,013 → 676,013(2.036), 같은 컬럼명 5,003 → 10,003(1.999), 주석 1,000 → 2,000자 1,055,892 → 2,055,892(1.947). MySQL 엔터티 398,124 → 797,624(2.003), 넓은 테이블 48,778 → 100,778(2.066), 한 부모 235,602 → 476,602(2.023), 한 자식 233,384 → 474,384(2.033), 같은 컬럼명 5,003 → 10,003(1.999). 사전 파일 200 · 400: `indexOf` 각 1번, DDL용 칸 PostgreSQL 179,728 · 179,728, MySQL 89,333 · 89,333(종류마다 같다). 한도는 2.2다.
- **시간(`ddl.perf.test.ts`, 1,000 엔터티 × 15, 관계 999)**: 처음 잰 값 PostgreSQL 172.3, 167.1, 149.9, 145.0, 146.0 ms(가장 빠른 것 145.0), MySQL 155.0, 137.9, 143.3, 133.9, 135.3 ms(133.9). 700 ms에 멀다. **15번 되풀이**: 5장의 명령 그대로 종료 0, 15번 모두 통과(따로 시간을 찍어 본 15번: 가장 빠른 값 PostgreSQL 135.4~150.1 ms, MySQL 129.6~143.1 ms). 파일 하나가 약 2.3초 걸린다.
- **`pnpm test`에 더한 시간**: 관문의 `pnpm test`는 103.72초로 기준선 103.94초와 거의 같다(-0.22초. 실행마다 수 초씩 흔들린다). 단계 5의 98.10초보다 5.62초 늘었다. 새 두 파일만 따로 재면 `ddl-work.test.ts` 약 1.9초(`unit`, 다른 파일과 함께 돈다), `ddl.perf.test.ts` 약 2.3초(`perf`, 혼자 돈다)다. 단계 1~6에서 단계마다 잰 `pnpm test`는 96.24~109.03초이고 기준선에 더한 것은 가장 많을 때 5.09초(단계 2)다. 예산 20초 안이다.
- **`pnpm test:db` (단계 8, 2026-11-30, 컨테이너를 `up -d --wait`(약 11초)로 띄운 뒤 세 번 잇달아)**: 세 번 모두 종료 0, 2파일, 24 통과. Vitest의 `Duration` 4.82초, 4.87초, 5.40초. 두 서버의 줄: `postgresql version(): PostgreSQL 17.11 (Debian 17.11-1.pgdg13+2) on x86_64-pc-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit`, `mysql version(): 8.4.13`, `mysql @@lower_case_table_names: 0`. 세 실행이 찍은 데이터베이스(PostgreSQL `erdmaker_6fa53f979fd9`, `erdmaker_481d2c2363f0`, `erdmaker_93f6d76d8497`, MySQL `erdmaker_d0ffb7a12620`, `erdmaker_404f40468ee1`, `erdmaker_91fd389f8485`과 각 `_linked`)가 끝에 서버에 없다. 표 모델은 처음 돌린 때부터 두 DB가 받았고 카탈로그가 부록 A의 "카탈로그" 칸과 같았다(구현자 규칙 (3)으로 멈출 일이 없었다. `float(10)` → `real`/`float`, `float(30)` → `double precision`/`double`, `datetime(6)` 포함). CI 작업 `db`의 시간은 PR에서 리드가 본다.
- **의존성(단계 8.1)**: 넣기 전에 `pnpm view`로 `pg`, `mysql2`, `@types/pg`가 모두 `MIT`. 넣은 뒤 설치된 `package.json`의 `license`가 셋 다 `MIT`이고 `LICENSE`(`pg`, `@types/pg`)·`License`(`mysql2`) 파일이 MIT 글이다. 잠금 파일에 더해진 패키지 25개의 라이선스(`pnpm licenses list`): MIT 22, Apache-2.0 1(`long`), ISC 2(`pg-int8`, `split2`). GPL·AGPL 없음. `pnpm install --frozen-lockfile` 종료 0. `packages/core/package.json`과 `packages/cli/package.json`은 그대로다.
- **단계 9 (2026-11-30)**: 시간 테스트 15번을 5장의 명령 그대로, 다른 일과 겹치지 않게 차례로 돌렸다. F05 `command/dictionary/naming.perf.test.ts` 종료 0(15번 모두 `Tests 2 passed`), 새 `ddl/ddl.perf.test.ts` 종료 0(15번 모두 `Tests 2 passed`). 그 뒤 JSON 보고서로 한 번 더 돌린 테스트의 걸린 시간(준비 1회와 잰 5회, 모델 짓기는 밖): `exportDdl` PostgreSQL 1,064 ms, MySQL 868 ms(한 번 150~200 ms꼴. 한도 1,000 ms는 가장 빠른 한 번에 건다), `checkNaming` 1,724 ms, 같은 이름 30,000 용어 1,144 ms. `pnpm test` 103.62초. **`pnpm test:db`**: `docker compose -f docker-compose.test.yml up -d --wait` 뒤 한 번 종료 0, 2파일, 24 통과, `Duration` 4.92초, 출력에 `postgresql version(): PostgreSQL 17.11 …`과 `mysql version(): 8.4.13`(`@@lower_case_table_names: 0`). 끝나고 `down -v`. 다른 컨테이너(`pg_vector_ko`, `deploy-server-1`, `buildx_buildkit_…`)는 그대로다.

### 기준 파일의 대조

(단계 5.2: 견준 날짜, 두 글의 줄 수와 바이트 수, 부록 C와 견준 자리, 분석 생성기 출력과의 `cmp` 결과나 "없었다")

- **2026-11-30(구현자)**: 5.1의 수와 부록 C 블록 다섯이 통과한 뒤 빌드한 `dist`로 버리는 스크립트를 돌려 스크래치 폴더에 썼다. `shop.postgresql.sql` 182줄·6,560바이트, `shop.mysql.sql` 137줄·4,767바이트, 끝의 LF 하나, BOM 없음. 처음부터 끝까지 읽어 견준 것: 머리말 세 줄, `ORDERS`의 묶음과 FK 셋(부록 C와 글자까지), 테이블과 FK의 두 순서 목록, 나머지 아홉 테이블의 컬럼 순서·타입(도메인 `number`의 `bigint`, `name` `varchar(100)`, `code` `varchar(10)`, `customer_type` `varchar(1)`, `amount` `numeric(15,2)`/`decimal(15,2)`, `quantity` `integer`/`int`, `date`, `SPEC`의 PostgreSQL `jsonb`·MySQL `json`)·NULL 여부(NULL 허용 여섯: `ZIP_CD`, `PARENT_CTGR_NO`, `EMAIL`, `BILL_ADDR_NO`, `BIRTH_DT`, `SPEC`)·기본값(`QTY` `1`, `CREATED_AT`)·주석(논리명)을 예제 파일과, 참조 동작을 관계 파일과. 두 글의 FK 부분은 인용 글자만 다르다. **분석 생성기 출력과 `cmp`**: `…/scratchpad/analyze/shop.postgresql.sql`, `shop.mysql.sql` 둘 다 바이트까지 같다. 같은 두 글을 `ddl/golden/`에 그대로 두었다.

### 멈추고 물은 것, 고친 기대값, 계획과 달라진 점, 리뷰 대응

(단계마다 아래 기록의 끝에 적는다)

- **단계 1 (구현자)**: 테스트를 구현보다 먼저 썼지만 처음 돌린 것은 구현 뒤였다(모듈이 없어 실패하는 것만 확인할 수 있었다). 대신 1.7의 변이 23개로 단언이 동작을 가리키는 것을 봤다. 쓰다가 고친 테스트 모델: 이주된 속성에 `rolenamed: true`를 붙였다(R06이 이름이 부모와 다르면 요구한다), 같은 물리명 `Z` 두 테이블로 엔터티 ID 순서를 보려던 사례는 `R11`이라 뺐다(엔터티 ID가 순서를 가르는 경우는 이름이 겹친 오류뿐이라 글에서 볼 수 없다), 논리 서브타입의 멤버에 이주 속성과 논리 PK를 더했다(R04, R05).
- **단계 1에서 정했지만 리드가 볼 것(결과를 바꿀 수 있다)**: (가) 부록 A의 `decimal, scale만` 행은 `scale`의 값과 상관없이 `a scale needs a precision`로 했다(행의 조건이 매개변수의 있고 없음이라고 읽었다). 부록 A의 "한도의 차례"(`length`, `precision`, `scale`, `scale is over the precision`)에 이 이유의 자리가 없어 `scale`만 있고 한도도 넘는 경우(MySQL `scale: 40`, PostgreSQL `scale: 1001`)는 `scale is over …`로 읽을 수도 있다. 테스트는 이 겹친 경우를 고정하지 않았다(`scale: 2`만 본다). (나) `mapType`이 `text`와 `unsupported`를 함께 준 객체: FR-02의 글 그대로면 "`text`가 비지 않은 글인 객체"라 받아야 하므로 `text`가 있으면 `text`의 갈래로 봤다(`unsupported`는 버린다). (다) `foreignKeyType`이 글을 바꾸면서 `identity: true`도 준 경우: FR-04의 표대로 컬럼에는 돌려받은 `text`를 쓰고 경고의 `<글자>`도 그것이다. (나)와 (다)는 세 번째 방언에서만 생기고 내장 방언의 결과는 같다.
- **단계 2 (구현자)**: 테스트를 먼저 쓰고 구현 전에 돌려 실패를 봤다(`domain-sources.test.ts` 15개 중 13 실패, `columns.test.ts` 101개 중 84, `names.test.ts` 7개 중 6, `dialect-check.test.ts`의 새 7개 중 6. 통과한 것은 이미 맞던 동작: 색인의 칸 수와 도메인 항목의 모양, 맞는 리터럴의 칸들, `nullable: false`). 단계 1의 테스트 하나를 고쳤다: `scope.test.ts`의 "a table of the built-in dialects lists its columns with their types"가 컬럼 줄 끝을 `,`나 줄 끝으로 묶어 MySQL의 ` COMMENT '…'`(FR-09)를 막았다. 스펙대로 두 방언의 줄을 글자 그대로 적었다(이 기능의 테스트이고 FR-15의 표 밖 앞 기능 테스트는 고치지 않았다). 고친 기대값: `columns.test.ts`의 리터럴 표에서 `decimal` 컬럼을 `precision: 9`로 했다(정밀도 없는 MySQL `decimal`은 `type-approximated` 경고가 붙어 "문제 없음"과 섞였다. 조건은 그대로다). 예제의 `ORDERS` 묶음을 버리는 스크립트로 내 보니 부록 C의 두 `CREATE TABLE`·인덱스·주석 글과 글자까지 같았다(FK는 단계 3). 덧붙임 D-05의 `scale` 테스트는 리드의 지시로 단계 1 리뷰 대응 커밋에 넣었다.
- **단계 2에서 리드가 볼 것(결과를 바꿀 수 있다)**: (가) MySQL "시각 컬럼"의 앞 공백은 부록 B의 여섯 글자로 뗐다(위 "정한 세부"). (나) `mapType`이 `unsupported`를 준 컬럼은 "아는 타입"이 아니라고 읽어 그 컬럼의 리터럴 기본값에 `default-type`을 보지 않는다(오류 `unsupported-type`만). "아는 타입은 방언이 논리 타입에서 만든 글자"(스펙 머리말)에서 글자가 없으므로 그렇게 읽었고, 어느 쪽이든 `text`는 `''`이다. 도메인 기본값의 "아는 타입인 컬럼"도 같다.
- **단계 2 리뷰 대응 (구현자, 커밋 `f9f0ff1`)**: 리드가 전한 지적 셋을 테스트만 더해 단계 3과 따로 넣었다. 셋 다 변이를 넣어 새 테스트가 실패하는 것을 보고 되돌렸다: `column-type.ts`의 `unsupported` 분기가 `{ text: 'x', mapped: type, keyable: true }`를 돌려줌 → 1, `keys.ts`의 `nullable-primary-key` 경로를 `/attributes/${j}`로 → 1, `mysql.ts`의 `trimSpaces`를 `.trim()`으로 → 1. 셋째 지적의 `' timestamp'`는 앞 글자를 U+00A0으로 읽었다(U+0020이면 부록 B의 공백이라 시각 컬럼이 되어 감싸지 않으므로 지적의 기대값과 맞지 않고, `.trim()` 변이를 가르는 것도 U+00A0이다).
- **단계 3 (구현자)**: 테스트를 먼저 쓰고 구현 전에 돌려 실패를 봤다(`foreign-keys.test.ts` 74개 중 69 실패, `scope.test.ts`의 새 4개 중 3, `dialect-check.test.ts`의 새 13개 모두. 통과한 것은 FK가 없을 때부터 맞던 것: `linked` 자식의 링크가 조용함, 다대다가 아닌 몇 사례). 구현 뒤 실패한 넷은 내 테스트 모델의 잘못이라 모델을 고쳤다(조건은 그대로): 대문자 엔터티 ID(ID 패턴 `^[a-z0-9][a-z0-9_-]{0,62}$`), `undefined` 값을 가진 키(`referentialIntegrity: undefined`, `resolvedBy: undefined`는 스키마 오류다), 컬럼 줄 끝의 쉼표, MySQL에서 부모에 날것 타입을 주지 않은 "`unsupported`인 쪽은 견주지 않음" 사례. 앞 기능의 테스트와 FR-15 표 밖의 파일은 고치지 않았다. 부록 C의 `ORDERS` FK 셋이 두 방언의 글과 글자까지 같다(`foreign-keys.test.ts`).
- **단계 3에서 리드에게 물은 것과 그 결정(D-05, 커밋 "Settle the phase 3 open points")**: 넷 모두 `foreign-keys.test.ts`의 `D-05 (가)`~`(라)` 테스트가 고정하고, 각각 맞는 변이(괄호 안)로 그 테스트 하나가 실패하는 것을 봤다. (가) **참조되는 키가 `logical`인 링크는 문제를 `foreign-key-not-physical` 하나만 낸다**. 참조 동작(`unsupported-action`, `referential-action-limited`, `referential-action-not-expressed`)도 보지 않는다(D-03 "낼 FK가 없으므로 그 FK의 검사도 없다"). 단계 3 커밋은 참조 동작을 냈으므로 `links.ts`를 고쳤다. 사례: 키가 `logical`인 자기 참조에 MySQL `parentDelete: set-default`, `parentUpdate: cascade`, `childInsert: restrict`(변이: 그 갈래에서 참조 동작을 다시 봄). (나) 한 쌍의 부모·자식 속성이 둘 다 `logical`이면 하나이고 부모 쪽 문구다(변이: 자식을 먼저 봄). (다) 쌍 하나가 `logical`이어도 나머지 쌍은 타입을 견주고 `set-null-not-null`을 본다. `logical`인 쌍 자신은 컬럼이 없어 보지 않는다. 사례: 두 쌍 FK의 한 쌍이 `logical`이고 다른 쌍에 `foreign-key-type`과 `set-null-not-null`(변이: 첫 `logical` 쌍에서 멈춤). (라) 키가 `logical`이면 그 링크로는 `linked` 부모의 테이블명·스키마를 읽지 않는다. 사례: 한도를 넘고 U+0000이 든 물리명, 물리명 없음(변이: 키를 보기 전에 부모의 이름을 읽음 → `unencodable-text`·`physical-name-missing`). `identifier-too-long`은 단계 4에서 생기므로 지금은 문제 목록 전체를 `toEqual`로 단언해 그때도 이 테스트가 막는다.
- **단계 4에서 리드에게 물은 것과 그 결정(D-05)**: 스펙이 정하지 않아 결과가 갈리는 셋을 구현 전에 멈추고 물었고 셋 다 제안대로 정해졌다. 각각 `names.test.ts`의 `D-05 Q1`~`Q3` 테스트가 고정한다. Q1: MySQL `identifierProblem`은 FR-06 표의 순서대로 BMP 밖 글자를 먼저 본다(`😀 `는 BMP 이유). Q2: `linked` 테이블의 이름은 겹침 검사의 대상도 상대도 아니다(스키마 없는 `CUSTOMER`와 참조되는 `ext.CUSTOMER`는 경고 없음). Q3: 키는 물리이고 쌍 하나만 `logical`이라 내지 못하는 FK의 이름도 길이·글자·겹침·모호함을 모두 본다. 함께 확인받은 읽기: 길이·글자 문제의 경로는 객체의 경로(엔터티 `""`, 속성 `/attributes/<i>`, 키 `/keys/<i>`, 링크의 `path`, 스키마 이름만 `/physical/schema`), 문구의 `<n>`은 문제가 붙는 쪽의 이름, `<s>`는 상대 테이블의 적힌 스키마, 한 이름이 여러 행에 걸리면 모두 낸다.
- **단계 4 (구현자)**: 테스트를 먼저 쓰고 구현 전에 돌려 실패를 봤다(`names.test.ts` 73개 중 53 실패, `dialect-check.test.ts`의 새 10개 모두. 통과한 20은 단계 2의 7과 "통과하는" 사례·이미 맞던 동작: 예제의 이름, R11, 논리 속성, 키가 `logical`인 링크, D-05 Q2, 한도 안의 길이, 걸리지 않는 글자). 구현 뒤 실패한 둘: 컬럼 겹침의 `<객체>`를 엔터티로 쓴 내 구현의 잘못(속성으로 고쳤다), 단계 3의 `foreign-keys.test.ts` "the order of the foreign keys"가 스키마 없는 `A`와 `s.A`를 함께 둬 이제 맞게 `ambiguous-schema`가 난 것. 이 기능의 테스트이고 조건(스키마가 테이블명보다 먼저 정렬함)을 지키려고 `s`의 테이블명을 `AA`로 바꿨다(`B`, `C`보다 앞이라 뜻이 같다). `scope.test.ts`의 일 테스트에 `ddl-name` 한 줄을 더했다. FR-15 표 밖의 앞 기능 테스트는 고치지 않았다.
- **단계 5 (구현자)**: 테스트를 먼저 쓰고 돌렸다. 제품 코드가 바뀌지 않는 테스트(예제, 방언의 계약, 문제의 표, 결정성, 표 모델)는 계획대로 쓰자마자 통과해 5.6의 변이로 실패를 봤다. 처음 돌렸을 때 실패한 것은 모두 내 테스트의 잘못이었고 조건은 그대로 두고 고쳤다: 예제의 문장을 종류별로 셀 때 머리말과 첫 `CREATE TABLE`이 한 조각인 것을 못 본 도우미, 이주 속성의 `rolenamed`와 PK 속성의 `nullable: false`가 빠진 모델(R06, `nullable-primary-key`), 스키마 오류인 값(`length`를 속성에 둠, `migratedFrom: undefined`), 부모의 유일한 속성을 `logical`로 해 `no-columns`가 더 난 모델(부모에 속성 `n`을 더했다), 쉼표를 빠뜨린 컬럼 줄. D-05의 FK 복사 테스트는 구현 전에 실패하는 것을 보고 `export.ts`를 고쳤다. 기준 파일과 수는 스펙 2장·부록 C와 처음부터 같아 멈출 일이 없었다. 앞 기능의 테스트와 FR-15 표 밖의 파일은 고치지 않았다. `docs/decisions/ddl-export.md`의 작업 폴더 변경(리드의 것)은 건드리지도 스테이징하지도 않았다.
- **단계 6 (구현자)**: 테스트를 먼저 썼고 제품 코드가 이미 선형이라 쓰자마자 통과했다(계획대로 6.4의 변이로 실패를 봤다). 시간 테스트의 첫 꼴(`test.each`에서 `{ annotate }`를 받음)은 `annotate`가 없어 실패해 `test.for`로 바꿨다. `validateModel`은 `indexOf`를 부르지 않는다(사전 파일 사례에서 1번). 계획과 달라진 점: 일의 양에 "한 자식" 사례를 더했다(위 "정한 세부"). 앞 기능의 테스트와 FR-15 표 밖의 파일은 고치지 않았다. `docs/decisions/ddl-export.md`와 `spikes/`는 건드리지 않았다.
- **단계 7 (구현자)**: `project/ddl.test.ts`는 구현 전에 돌려 실패(모듈 없음)를 봤다. `main.ts`는 `export-ddl.test.ts`보다 먼저 고쳤다(순서를 어겼다). 대신 테스트를 쓴 뒤 `main.ts`를 기준 커밋의 것으로 되돌려 빌드하고 돌려 54개 중 50 실패(통과한 넷은 `validate`·`check-naming`이 전과 같음을 보는 사례)를 봤고, 7.4의 변이 20개로 단언이 동작을 가리키는 것을 봤다. `core-entry.test.ts`의 새 테스트는 처음 쓴 모델에 물리명이 없어 `physical-name-missing`이 먼저 나와 실패했고 모델에 물리명을 더했다(조건은 그대로). FR-15 표의 넷은 더하기와 사용법 상수만 고쳤다(`git diff`의 지운 줄은 두 상수 줄뿐이다). **멈추고 물은 것**: `export ddl a --dialect ""`(값 자리의 빈 토큰). 스펙은 "`--dialect` 바로 뒤의 토큰은 언제나 그 값"이라 하고 "값이 없다"의 예로 `--dialect`가 마지막인 것과 `--dialect=`만 든다. 빈 토큰이 사용법 줄인지 `Unknown dialect: . Usage: …`인지 정하지 않았다. **리드의 답(D-05)**: (가) `--dialect=`와 같은 "값이 없다"이므로 사용법 줄, 종료 2, stdout 비어 있음. `export-ddl.test.ts`의 사용법 사례 "--dialect with an empty value"로 고정했고(55개가 됐다) 변이 (15) 빈 값을 이름으로 받음 → 1 실패를 봤다. `vitest`를 가져오기 허용에 넣은 것도 그대로 간다는 답을 받았다. 리드의 지시대로 이 한 줄 뒤에는 `pnpm build`, 바뀐 테스트 파일(`packages/cli/src`와 `project/ddl.test.ts`, 149 통과), `pnpm lint`, 증명만 다시 돌렸다(모두 종료 0. 전체 관문은 그 전에 통과했다)
- **단계 5 리뷰 대응 (구현자, 2026-11-30)**: 리드가 전한 다섯을 단계 6과 섞지 않고 커밋 하나로 넣었다. (1) `export.ts`의 `tableCopy`(와 그것만 쓰던 `keyCopy`)를 지우고 `createTable`에 테이블을 그대로 준다. `dialect-contract.test.ts`의 테스트는 이름을 "a dialect that changes the table it gets changes no other statement and no count"로 바꾸고 `counts`가 내장 방언의 것과 같음을 더했다(글은 전처럼 기준 파일과 견준다). `foreignKeyCopy`와 그 테스트는 그대로. (2) `table-model.ts`의 "Frozen all the way down"은 **사실이었다**: `tableModel`은 `ddlModel`을 돌려주고 `ddlModel`이 `deepFreeze`한다(살펴보니 PostgreSQL 표 모델의 객체 480개가 모두 얼어 있었다). 그래서 주석은 두고 `table-model.test.ts`에 방언마다 "is frozen all the way down"(객체를 스택으로 걸어 얼지 않은 것이 0, 객체가 100개 넘음)을 더해 주석을 테스트로 고정했다. 리드가 지우는 쪽을 원하면 알려 주기 바란다. (3) `shuffle.ts`(위 "정한 세부"). 결정성 테스트는 고치지 않은 채 통과한다. (4) `issues.test.ts`의 던지는 getter 테스트는 이미 `not.toThrow()`만 단언해 고치지 않았다. (5) `example.test.ts`의 바이트 비교 앞에 글 비교(`toBe`)를 더했고, `issues.test.ts`의 `issues: []` 두 행에 `expectedOf`가 만든다는 주석을 달았다. `ddl/`을 고쳤으므로 커밋 전에 단계 관문(`stage=6`), 증명, `ddl.perf.test.ts` 15번을 다시 돌렸다(아래 "기준선과 단계별 수").
- **단계 8 (구현자)**: 멈출 일이 없었다(표 모델을 두 DB가 받았고 카탈로그가 부록 A와 같았다). 테스트를 쓴 뒤 처음 돌린 때 통과해 8.7의 변이로 단언이 동작을 가리키는 것을 봤다. 계획과 달라진 점 셋: 기대값 도우미 `testing/ddl/expected.ts`를 더했다, `vitest.db.config.ts`에 `reporters: ['verbose']`를 더했다, 예제의 행에 `BILL_ADDR_NO`와 `CATEGORY`·`PRODUCT` 한 행을 더했다(위 "정한 세부"). 단계 7 리뷰의 지적은 리드의 지시대로 따로 커밋했다(`99c872f`). 앞 기능의 테스트와 FR-15 표 밖의 파일은 고치지 않았다. `docs/decisions/ddl-export.md`와 `spikes/`는 건드리지 않았다.
- **계획 리뷰 1회차(2026-11-29)**: (1) 기준선 확인을 단계 0(`stage=0`, 정확히 127·2405·2)으로 떼고 단계별 하한을 적용하지 않는다고 적었다 (2) DB 테스트에 `hookTimeout`·`testTimeout` 60초, 접속 한 번 2초, 지난 시간 30초의 기다리기, 정리 장부를 넣었다(결정 13, 8.3, 8.7) (3) 단계 2의 `names.test.ts`를 새 파일 6개 이상으로 세어 누적을 다시 셈했다(135·2576, 136·2620, 136·2659) (4) 드라이버 검사가 정적·동적 `import`, `require`, 하위 경로를 잡고 스스로를 먼저 시험한다 (5) 단계 9에 `--ignore-path /dev/null`의 문서 포맷 확인을 넣었다. 스펙 `244dcaa`의 두 규칙(`--dialect` 뒤 토큰, 스키마 이름의 수)을 단계 7과 4의 사례와 변이에 넣었다.


### 단계 9: AC별 확인과 앞 스펙 대조표 (2026-11-30)

5장 "AC별 확인"의 명령을 돌린 결과다. `-t`의 수는 `--reporter=json`의 `numPassedTests`이고 모두 `numFailedTests` 0, 종료 0이다.

| AC | 명령 | 결과 |
| --- | --- | --- |
| AC-01 | `-t '예제 내보내기'` | 23 통과 |
| AC-02 | `-t '방언이 맡는 것: 방언의 잘못'`, `-t '방언이 맡는 것'` | 82, 95 통과 |
| AC-03 | `-t '세 번째 방언'`, "단계 7부터 더 보는 것"의 `toy` 확인 | 4 통과, 종료 0 |
| AC-04 | `-t '범위와 순서'` | 17 통과 |
| AC-05 | `-t '타입'`, `-t '타입: 이주된 컬럼의 날것 타입'` | 358(이름에 "타입"이 든 다른 `describe` 포함), 54 통과 |
| AC-06 | `-t 'NULL, 기본값, 주석, 글자'`, `-t 'NULL, 기본값, 주석, 글자: 색인의 도메인 출처'` | 120, 15 통과 |
| AC-07 | `-t '키와 이름'` | 75 통과 |
| AC-08 | `-t '결정성'` | 24 통과 |
| AC-09 | `-t 'FK와 참조 동작'` | 78 통과 |
| AC-10 | `-t '문제와 드문 모양'`, `-t '문제와 드문 모양: 순서와 자리'` | 107, 6 통과 |
| AC-11 | `-t 'export ddl'`, `-t 'export ddl: exportDdlProject'` | 68, 9 통과 |
| AC-01, AC-11 (바이트) | "단계 7부터 더 보는 것" | 종료 0(두 방언의 CLI 출력이 기준 파일과 `cmp`로 같다) |
| AC-12 | compose `up -d --wait`, `pnpm test:db`, "단계 8부터 더 보는 것" | 종료 0, 24 통과, 두 `version()` 줄. 컨테이너를 내린 실패는 단계 8.7의 (1)에서 봤다. PR의 작업 `db`는 리드 |
| AC-13 | `-t 'DDL 일의 양'`, 시간 테스트 15번(`ddl.perf.test.ts`) | 13 통과, 15번 모두 통과 |
| AC-14 | 단계 관문, 증명(`changed`에 넷), `core-entry.test.ts`, 문서 확인, 문서 포맷 확인, 9.4의 대조표 | 모두 종료 0(`core-entry.test.ts` 6 통과), 대조표 아홉 칸 모두 표시 |
| AC-15 | 단계 관문, "단계 8부터 더 보는 것", `bundle.test.ts` | 모두 종료 0(`bundle.test.ts` 4 통과) |

**앞 스펙 대조표**(9.4. 고친 글을 읽고 표시했다. 모두 [F06 스펙](../specs/ddl-export.md)을 가리킨다):

| 자리 | 고친 것 |
| --- | --- |
| F02 FR-11 사용법 문구 | `core-model-io.md`의 종료 2 문구: 인자 없음이 FR-11의 줄 |
| F02 FR-11 `Unknown command` | 같은 줄의 `Unknown command: <명령>. ` 뒤가 FR-11의 줄. F05와 F06이 바꾼 문구라고 적었다 |
| F05 FR-08 사용법 문구 첫 문장 | `core-dictionary.md`: FR-11의 줄, F06 FR-11이 바꿨다고 적었다 |
| F05 FR-06 "F06과의 경계" | FR-04의 `mapType`과 부록 A, `none`은 FR-08의 `no-type` |
| F05 8장 "`resolveType`은 타입만 푼다" | 도메인의 `default`는 FR-05, 논리 타입의 글자는 FR-04와 부록 A, `validValues`는 FR-03(영향 없음) |
| F05 FR-03 색인 설명 | `domainSources`(도메인 id → `{ default?, file, index }`) 한 항목을 더했다. 도메인 항목의 모양과 답이 그대로라고 적었다 |
| F03 FR-07 "DBMS의 식별자 규칙은 F06" | FR-06의 길이·글자·겹침, FR-08의 세 `code` |
| F03 8장 "컬럼명이 겹치는 것은 … F06에서 정한다" | FR-06 (가)와 FR-08의 `duplicate-name` |
| F04 8장 "F06이 내보낼 때 오류로 알릴 것" | FR-08의 "(F04에서)" 행들의 `code` |

`docs/format-v0.md`(FR-16의 네 문장: 엔터티의 물리명과 인용, `referentialIntegrity`의 두 키, `linked` 스키마, `targets`의 예외)와 `docs/stage1-backlog.md`(상태 줄, FR-16의 두 문장 그대로)도 고쳤다. 이 문서들은 Prettier를 거치지 않은 꼴이라(단계 0.3) 고친 줄이 같은 문서의 다른 줄과 같은 꼴인지 읽어 봤다. 백로그의 상태 줄에는 PR 번호가 없다(리드가 준다. F05 줄의 `PR #8` 자리).

---

마지막 고침: 2026-11-30
상태: 완료 (단계 9/9 완료)
