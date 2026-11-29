# F06 `ddl-export` 분석 보고서

**분석일**: 2026-11-29
**대상**: 순수 함수 `exportDdl`·`exportDdlProject`, 방언 인터페이스 `DdlDialect`와 내장 방언 둘(`postgresql`, `mysql`), CLI `erdmaker export ddl`, 실제 DB 테스트(`pnpm test:db`) (브랜치 `feature/ddl-export`)
**스펙**: [docs/specs/ddl-export.md](../specs/ddl-export.md) FR-01~FR-16, AC-01~AC-15, 결정 1~43, [부록](../specs/ddl-export-appendix.md) A~C. 결정 기록 [docs/decisions/ddl-export.md](../decisions/ddl-export.md) D-00~D-02
**환경**: Node 22.23.3, WSL2, Docker 29.2.1. 기준 커밋 `86f7e9b`. 빌드돼 있던 `packages/*/dist`를 썼다(`pnpm build`, `pnpm test`는 돌리지 않았다).

표기: **[확인: 방법]** 이 세션에서 실행하거나 파일을 읽어 확인함. **[어림]** 돌려 보지 않고 코드를 읽어 판단함. **[미확인]** 구현 중에 확인해야 함.
임시 스크립트(저장소 밖, 사라질 수 있다): `/tmp/claude-1000/-home-pc-workspace-erdmaker/d36fa142-914f-43e7-88ed-f333ba500f56/scratchpad/analyze/` 아래의 `gen.mjs`(스펙 FR-03~FR-09를 예제에 필요한 만큼 옮긴 버리는 생성기, `shop.postgresql.sql`·`shop.mysql.sql`을 쓴다), `ex.mjs`(예제의 수), `rules.mjs`(검증기가 보는 것과 보지 않는 것), `perf.mjs`(1,000 엔터티 모델), `rows.sql`(행 넣기).

## 0. 요약

1. **예제의 수와 DDL 크기는 스펙 규칙에서 그대로 나온다.** 따로 짠 생성기로 PostgreSQL 68문장(`CREATE TABLE` 10, `CREATE INDEX` 1, `COMMENT ON` 45, `ALTER TABLE` 12)·182줄·6,560바이트, MySQL 22문장(10, 12)·137줄·4,767바이트. `counts`는 두 방언 모두 테이블 10, 컬럼 35, NOT NULL 29, 기본값 2, PK 10, AK 3, 인덱스 1, FK 12. 타입은 `postgresql` 날것 19·논리 16, `mysql` 18·17, 없는 것 0. 만든 이름 22개(PK 9, AK 2, FK 11), MySQL 글에 나오는 것 13개. 부록 C의 다섯 SQL 블록이 생성기 출력 안에 글자 그대로 있다. 테이블과 FK의 순서도 부록 C와 같다. [확인: `gen.mjs`, `ex.mjs`]
2. **두 글을 `postgres:17.11`과 `mysql:8.4.13`에 넣으면 오류 없이 끝나고 카탈로그가 1의 수와 같다.** PostgreSQL: 테이블 10, 컬럼 35, NOT NULL 29, PK 10, UNIQUE 3, FK 12, 인덱스 14(모델의 것뿐), 주석 45. MySQL: 같은 수, 인덱스 21(14 + 서버가 만든 7개. 이름이 부록 C의 일곱과 같다), 테이블 주석 10, 컬럼 주석 35. 행을 넣으면 `QTY` 1, `CREATED_AT` 채워짐, 청구 주소 삭제 뒤 `BILL_ADDR_NO` NULL. 컨테이너는 지웠다. [확인: `docker run`, `psql`, `mysql`]
3. **주문이 있는 고객의 삭제를 MySQL은 `RESTRICT` 때문이 아니라 연쇄 경로 때문에 거부한다.** PostgreSQL은 `FK_ORDERS_CUSTOMER`로 거부하지만, MySQL은 `CUSTOMER` → `ADDRESS`(`CASCADE`) → `ORDERS_order_ships_to`(`NO ACTION`)에서 오류 1451을 낸다. FR-13의 2(`RESTRICT`)는 MySQL에서 그 동작을 증명하지 못한다(3장 S5). [확인: `rows.sql`]
4. **스펙의 모순·어긋남은 차단 0, 주요 4(S1~S4), 경미 18(S5~S22)이다**(3장). 주요는 다음 넷이다. 도메인 기본값의 `default-type`이 날것 타입 컬럼에서 정해지지 않는다(S1). FR-15의 "고칠 테스트가 전부"에서 `dictionary-index.test.ts`가 빠졌다(S2). AC-15가 요구하는 번들 테스트 추가가 FR-15에 없다(S3). 마지막으로, 로컬 `docker-compose.test.yml`이 기본 포트를 쓰면 이 컴퓨터에서는 5432가 이미 쓰이고 있다(S4, 위험).
5. **리뷰받지 않은 마지막 수정(`unencodable-text` 문구에서 목록의 자리를 뺀 것)은 FR-05, FR-08, FR-10, AC-06, AC-08과 서로 맞는다.** 경로 자리가 정해지지 않은 것은 식 기본값(`default.expression`) 하나뿐이다(S13). 문구에 목록의 자리나 파일 경로를 담는 다른 행도 없다(FR-08의 26개 코드를 모두 대조했다).
6. **2장의 코드 주장은 모두 맞다**(1장 표). 바로잡을 것이 셋 있다. `IndexedDomain.type`은 선택 필드다. `resolve.ts`와 `dictionary-index.ts`는 `command/dictionary/` 아래에 있다. `resolveWith`는 `'dictionary-lookup'` 일을 센다.
7. **새 코드는 `packages/core/src/ddl/`에 둔다.** `command/` 아래에 두면 `command/source-guard.test.ts`가 `.map(`, `.join(`, 전개 연산자 같은 한 식짜리 목록 작업을 막는다. `command/` 아래 파일은 하나도 빠짐없이 검사되고, 예외는 목록에 적은 것뿐이다. 다만 색인을 고치는 `command/dictionary/dictionary-index.ts`는 이 검사를 받는다(4장).
8. **CLI가 DDL을 바이트 그대로 쓰는 데 `Output`을 바꿀 필요가 없다.** `text`는 언제나 `\n`으로 끝나므로 `text.split('\n')`의 마지막 빈 조각을 뺀 줄마다 `output.out(line)`을 부르면 된다(`oneLine`을 거치지 않는다). `cli`가 줄마다 `\n`을 붙이고 `stopped`를 보므로 바이트가 같고, 닫힌 출력의 처리도 그대로다. `Output`에 필수 멤버를 더하면 `main.test.ts` 33행의 객체 리터럴이 타입 검사(`pnpm lint`)에서 깨진다(4.4).

## 1. 스펙 2장(지금 상태)의 주장과 코드

| 스펙의 주장 | 코드의 사실 | 판정 |
| --- | --- | --- |
| DDL 코드 없음. CLI는 `validate`·`check-naming`(`COMMAND_USAGE`) | `packages/cli/src/main.ts` 22~27행 `USAGE`, `COMMAND_USAGE` 두 키. `index.ts`에 DDL 이름 없음. `git grep toy packages/core/src` 결과 없음 | 맞다 [확인: 읽기, `git grep`] |
| `resolveType(model, attribute, dbms)`가 부를 때마다 `indexOf(model)` | `command/dictionary/naming.ts` 161~176행: `resolveWith(indexOf(model), attribute, dbms)`, 예외는 `none` | 맞다 [확인: 읽기] |
| `indexOf`가 사전 항목을 모두 거친다(약한 맵 사슬) | `command/dictionary/index-cache.ts` 26~45행: 항목마다 `WeakMap` 한 단계. 항목이 객체가 아니면 매번 `buildIndex` | 맞다 [확인: 읽기] |
| 내부 `resolveWith(index, attribute, dbms)`(`resolve.ts`) | `command/dictionary/resolve.ts` 15행. 도메인을 찾을 때마다 `noteWork('dictionary-lookup', 1)`(30행) | 맞다. 경로 앞에 `command/dictionary/`가 빠졌다. DDL이 이 함수를 부르면 사전 종류의 일이 생긴다(AC-13의 "DDL용 칸"과 따로 센다) |
| 도메인 항목은 `id`, `type`, `physicalTypes`만, `default` 없음(`IndexedDomain`) | `dictionary-index.ts` 78~83행. `type`은 **선택**(`readDataType`이 못 읽으면 없다). 도메인은 id마다 첫 것 | 맞다 |
| 논리 타입은 `base` 11가지와 `length`·`precision`·`scale`, 시간대·identity·열거형 자리 없음 | `format/v0/schema/common.schema.json` `dataType`: `additionalProperties: false`, 세 매개변수는 어느 `base`에나 | 맞다 [확인: 읽기] |
| `R03` PK 하나 이하 | `validate/rules/entities.ts` 85~91행. 키의 `scope`와 상관없이 `kind: primary`를 센다 | 맞다 |
| `R04` 부모 키 속성마다 자식 속성 정확히 하나, `parentKey`는 `alternate` | `links.ts` 42~91행 | 맞다 |
| `R06` 이주 속성의 `domain`/`type`이 같다, `physical.types`는 안 본다 | `entities.ts` 144~153행. `read.ts` 173행 `attributeType`: `domain:<id>` → `type:<필드>` → `'none'`. `physical.types`는 보지 않는다. `address.cust_no`에 `physical.types: { mysql: int, postgresql: text }`를 적어도 문제가 0개다 | 맞다 [확인: `rules.mjs`] |
| `R08` 속성·링크의 `scope`가 엔터티를 넘지 않는다 | `context.ts` 32행 `scopeFits(inner, outer) = outer === 'both' \|\| inner === outer`. 링크는 부모와 자식 둘 다 본다 | 맞다. 그래서 FR-07의 "물리 링크면 두 엔터티가 물리"가 성립한다 |
| 한 엔터티 안의 컬럼명 겹침은 안 본다 | `entities.ts`에 `physical.name` 검사가 없다. 같은 물리명 `X`인 두 속성이 문제 0개다 | 맞다 [확인: `rules.mjs`] |
| `R11`은 물리명 없는 엔터티를 세지 않는다 | `rules/index.ts` 230행: `scope: logical`이거나 이름이 없으면 건너뛴다. 글자 그대로 견준다 | 맞다. 물리명 없는 `t`와 `physical.name: t`는 0개, `SELECT`/`select`도 0개, `T`/`T`는 `R11` 하나 [확인: `rules.mjs`] |
| 키의 `scope`와 속성의 `scope`, PK 속성의 `nullable`, 식별자 길이·글자는 어느 규칙도 안 본다 | `entities.ts` 65~93행의 키 규칙은 `R01`·`R02`·`R03`뿐. 논리 속성이 든 PK가 0개다. ID는 스키마 패턴 `^[a-z0-9][a-z0-9_-]{0,62}$`(63자까지. 64자는 `schema` 오류) | 맞다 [확인: `rules.mjs`] |
| F04 8장이 넘긴 다섯 가지 | `docs/specs/core-relationships.md` 250행의 다섯 항목과 같다 | 맞다 |
| CLI 출력은 `oneLine`을 거친다(`Output`) | `main.ts` 16~19, 206~207행 | 맞다 |
| Node 어댑터가 `../dictionary`를 읽는다(`validate.test.ts` "a dictionary folder outside the model") | 343행의 테스트가 바깥 사전 폴더를 잠가 `Cannot read`를 본다. 읽으러 간다는 증거다 | 맞다 |
| 루트 `test`는 `vitest run`, `unit`이 `packages/*/src/**/*.test.ts` | `package.json`, `vitest.config.ts`. `unit`은 `*.perf.test.ts`를 뺀다 | 맞다 |
| 코어 빌드는 `*.test.ts`·`src/node`·`src/testing` 제외, 타입 검사는 `src` 전부 | `packages/core/tsconfig.json` `exclude`. `src/node`는 `tsconfig.node.json`이 따로 빌드한다. `tsconfig.test.json`은 `include: ["src"]`, `exclude: []` | 맞다 |
| 예제: 문제 0, 테이블 10, 컬럼 35(속성 36 − `order.total_amt`), NOT NULL 29, 기본값 2, PK 10, AK 3, inversion 1, FK 12(관계 10 + 멤버 2), NULL 허용 PK 속성 0 | `loadModel` 문제 0, `validateModel` 0, 엔터티 10, 속성 36, 관계 11(다대다 `logical` 1), 멤버 2, 키 `primary` 10·`alternate` 3·`inversion` 1, 물리명 없는 엔터티·속성 0, NULL 허용 PK 속성 0, 이주 속성 12개(모두 날것 `bigint`) | 맞다 [확인: `ex.mjs`, `gen.mjs`] |
| 타입: PG 날것 19·논리 16, MySQL 18·17 | 날것 `bigint` 18 + PG `jsonb` 1. 논리는 `string(10)` 2, `string(100)` 4, `string(200)` 1, `string(1)` 1, `string(320)` 1, `datetime` 2, `integer` 2, `decimal(15,2)` 2, `date` 1, MySQL만 `json` 1 | 맞다 [확인: `ex.mjs`] |
| 예제 DDL 68문장·182줄·6,560B / 22문장·137줄·4,767B, 만든 이름 22 | 0장 1 | 맞다 [확인: `gen.mjs`] |
| 두 DBMS에 넣으면 카탈로그가 1과 같다. MySQL이 FK 일곱에 인덱스를 만든다 | 0장 2 | 맞다 [확인: 컨테이너] |
| 1,000 엔터티(속성 15, 관계 999): `validateModel` 79 ms, `resolveType` 15,000번 12 ms | 같은 모양의 메모리 모델에서 `validateModel` 228(처음, 스키마 컴파일 포함)·91·78 ms, `resolveType` 15,000번 17·12·11 ms(사전 파일 하나) | 맞다 [확인: `perf.mjs`, 3회]. 처음 한 번은 3배쯤이라 AC-13의 "준비 1회"가 필요하다 |
| `validate/json-value.ts`의 `isJsonNumber` | 16행. 정수는 안전한 정수, 아니면 유한 | 맞다 |
| `compareIssues`의 차례 | `validate/issues.ts` 27~36행: file, 위치 없는 것 먼저, line, column, **rule**, message | 맞다. `DdlIssue`에는 `rule`이 없고 `code`가 있으므로 따로 짜야 한다(`path`도 넣는다) |

## 2. 실측

### 2.1 예제의 수 [확인: `ex.mjs`, `gen.mjs`]

| 항목 | 스펙 | 실측 |
| --- | --- | --- |
| 테이블 / 컬럼 / NOT NULL / 기본값 | 10 / 35 / 29 / 2 | 10 / 35 / 29 / 2 |
| PK / AK / 인덱스 / FK | 10 / 3 / 1 / 12 | 10 / 3 / 1 / 12 |
| 타입 PG(날것/논리), MySQL | 19/16, 18/17 | 19/16, 18/17 |
| `mapType` 호출(AC-02, `postgresql`) | 16 | 16(논리 컬럼 수) |
| 만든 이름(PG 글 / MySQL 글) | 22 / 13 | 22 / 13 |
| 적힌 이름 | 넷(`PK_CUSTOMER`, `UK_CUSTOMER_EMAIL`, `IX_ORDERS_CUST_DTM`, `FK_ORDERS_CUSTOMER`) | 넷 |

### 2.2 예제 DDL [확인: `gen.mjs`]

| | 문장(`;\n`) | 종류 | 줄(LF 수) | 바이트(UTF-8) |
| --- | --- | --- | --- | --- |
| PostgreSQL | 68 | `CREATE TABLE` 10, `CREATE INDEX` 1, `COMMENT ON` 45, `ALTER TABLE` 12 | 182 | 6,560 |
| MySQL | 22 | `CREATE TABLE` 10, `ALTER TABLE` 12 | 137 | 4,767 |

- 두 글 모두 `\n\n\n`이 없고 `;\n`으로 끝나며 `TOTAL_AMT`/`total_amt`가 없다. 테이블 순서는 `ADDRESS, CATEGORY, CORPORATE_CUSTOMER, CUSTOMER, ORDERS, ORDER_ITEM, PERSONAL_CUSTOMER, PRODUCT, PRODUCT_TAG, TAG`, FK 순서도 부록 C와 같다.
- 부록 C의 SQL 블록 다섯(PG 머리말 61B, PG `ORDERS` 693B, PG FK 셋 439B, MySQL `ORDERS` 421B, MySQL FK 셋 439B)이 생성기 출력의 부분 문자열이다.
- 생성기는 스펙을 읽고 따로 짠 것이다. 예제에 쓰이지 않는 규칙(문제 수집, 이름 검사, MySQL 괄호 리터럴, 식 기본값의 예외 일부)은 옮기지 않았다. 그래서 이 일치가 증명하는 것은 "예제가 닿는 규칙의 글 모양"까지다.

### 2.3 컨테이너 [확인: `postgres:17.11`, `mysql:8.4.13`, 끝난 뒤 `docker rm -f`]

- PostgreSQL: `psql -v ON_ERROR_STOP=1`로 넣어 오류 0. 카탈로그는 0장 2와 같다.
- MySQL: `mysql --default-character-set=utf8mb4`로 넣어 종료 0. 서버가 만든 인덱스 일곱은 부록 C의 일곱과 이름이 같다.
- 행(`rows.sql`): 두 DBMS 모두 `QTY` 1, `CREATED_AT IS NOT NULL`, 청구 주소를 지운 뒤 `BILL_ADDR_NO IS NULL`. 고객 삭제는 두 DBMS 모두 오류였다. 거부한 FK는 PG가 `FK_ORDERS_CUSTOMER`, **MySQL이 `ORDERS_order_ships_to`**다(S5).
- 정규식(FR-09 MySQL 예외): `CURRENT_TIMESTAMP`, `now()`, `current_timestamp ( 3 )`, `LOCALTIME`은 맞고 `CURRENT_DATE`, `NOW`, `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`, `now(7)`은 맞지 않는다. AC-06과 같다 [확인: `node -e`].
- 테스트 파일 이름: picomatch 4.0.7에서 `packages/*/src/**/*.test.ts`는 `…/shop.dbtest.ts`에 맞지 않고, `*.dbtest.ts`는 맞는다. `pnpm test`가 DB 테스트를 줍지 않는다 [확인: `node -e`].

## 3. 스펙의 모순과 어긋남

심각도: **차단**(구현 전에 고쳐야 함), **주요**(구현자가 둘 중 하나를 골라야 하고 AC가 갈린다), **경미**(문구·명확성).

| # | 심각도 | 스펙의 자리 | 사실 | 어느 쪽이 틀렸나 | 권고 |
| --- | --- | --- | --- | --- | --- |
| S1 | 주요 | FR-05 "리터럴과 아는 타입"(날것 컬럼은 보지 않는다)과 "물려받은 것"(도메인의 `default-type`은 도메인의 `type`으로 보고, 낸 컬럼 가운데 그 값을 쓰는 것이 하나라도 있으면 읽는다), FR-08 `default-type` 행 | 도메인 `{type: integer, physicalTypes: {postgresql: bigint}, default: true}`를 쓰는 속성은 PG에서 날것 `bigint`, MySQL에서 논리 `integer`다(`resolveType` 실측). 뒤 문장대로면 PG에서도 오류다. 앞 문장과 괄호("그 기본값이 쓰이는 컬럼이 아는 타입이면")대로면 PG에서는 문제가 없다. 예제의 도메인 `number`가 바로 이 모양이다. 자기 `physical.types`가 있는 속성이 도메인 기본값을 쓸 때도 같다 | 스펙 안의 모순 | 도메인 기본값의 `default-type`은 "그 값을 쓰는 낸 컬럼 가운데 **아는 타입(도메인의 논리 타입)인 것**이 하나라도 있을 때"만 본다. `unencodable-text`는 지금대로 "쓰는 컬럼이 하나라도 있을 때"로 둔다. AC-06에 PG/MySQL 갈림 사례를 하나 더한다 |
| S2 | 주요 | FR-04 "색인의 도메인 항목에 `default`, 사전 파일, 목록 안의 자리를 더한다", FR-15 "고칠 테스트 … 이 목록이 전부다", "색인의 테스트 포함 … 단언을 바꾸지 않고" | `command/dictionary/dictionary-index.test.ts` 74~77행이 `expect(index.domains.get('d2')).toEqual({ id: 'd2', physicalTypes: undefined })`다. `file: 'a.yaml'`, `index: 0`을 더하면 `toEqual`이 실패한다(값이 있는 키가 늘어난다). 색인 전체를 `toEqual`하는 테스트는 없다 | FR-15의 목록이 틀렸다 | (가) `IndexedDomain`은 그대로 두고 `DictionaryIndex`에 `domainSources: ReadonlyMap<id, { default?, file, index }>`를 더한다. 테스트는 바뀌지 않는다. (나) `IndexedDomain`을 넓히고 그 테스트를 FR-15 표에 더한다. (가)를 권한다. 어느 쪽이든 `cells`는 그대로다(같은 반복에서 읽는다) |
| S3 | 주요 | AC-15 "F02의 브라우저 번들 테스트가 `exportDdl`을 부르는 번들로도 통과", FR-15 "`bundle.test.ts` … 단언을 바꾸지 않고", 표가 전부 | 지금 `bundle.test.ts`는 `validateProject`, `createEditor`, `writeChanges`, `rolenameNeeds`만 번들 안에서 부른다. 번들은 `dist/index.js` 전체라서 `exportDdl`은 저절로 들어가지만, 부르는 단언은 더해야 한다 | FR-15의 목록이 틀렸다 | `bundle.test.ts`에 `exportDdl(…, ddlDialects.postgresql)`을 부르는 단계를 **더한다**(있던 단언은 그대로). FR-15 표에 "더한다"로 적는다 |
| S4 | 주요(위험) | FR-13 "로컬: `docker compose -f docker-compose.test.yml up -d --wait`", 접속 주소 기본값 | 이 컴퓨터에서 다른 컨테이너(`pg_vector_ko`)가 `0.0.0.0:5432`를 이미 쓰고 있다 [확인: `docker ps`] | 스펙이 포트를 정하지 않았다 | compose의 호스트 포트를 기본이 아닌 값으로 한다(예: 55432, 53306). 기본 접속 주소도 같은 값으로. CI 서비스는 따로 정해도 된다 |
| S5 | 경미 | FR-13 2 "주문이 있는 고객의 삭제는 오류다(`RESTRICT`)", 2장 4 | MySQL은 연쇄 경로(`customer_has_address` `CASCADE` → `order_ships_to` `NO ACTION`)에서 오류 1451을 낸다(2.3). 테스트는 통과하지만 MySQL에서 `RESTRICT`를 증명하지 못한다 | 테스트 설계가 약하다 | 주문의 두 주소를 **다른 고객**의 것으로 넣고 주문한 고객을 지운다. 또는 오류의 제약 이름이 `FK_ORDERS_CUSTOMER`인지 본다 |
| S6 | 경미 | FR-08 `physical-name-missing` 행의 괄호 "(물리명 없는 롤네임 포함. ID가 달라 컬럼명이 겹치지 않는다)" | 물리명 없는 속성의 컬럼명 `id`는 **다른 속성의 물리명**과 겹칠 수 있다. AC-07은 엔터티에서 바로 그 경우(`t`와 `physical.name: t`)를 `duplicate-name`으로 본다 | 괄호가 틀렸다 | "ID끼리는 겹치지 않는다. 다른 물리명과 겹치면 `duplicate-name`이다"로 고친다 |
| S7 | 경미 | FR-12 "`physical.schema`가 `""` … 통과" | `schemas`가 있으면 `physical.schema: ""`는 `R10`(`physical.schema "" is not listed`)이다. 스키마 이름은 `minLength: 1`이다 | 표가 조건을 빠뜨렸다 | "`schemas`가 없을 때" 또는 "`R10`"을 적는다 |
| S8 | 경미 | FR-01 차례 (1) 방언 검사 → (2) 매니페스트 검사, FR-08 `internal`의 `file` "매니페스트 파일" | 매니페스트가 없고 방언도 잘못이면 `file`이 정해지지 않는다 | 스펙의 빈틈 | `internal`·`invalid-model`의 `file`을 언제나 `joinPath(model.dir, 'model.yaml')`로 한다(매니페스트가 있으면 같은 값이다) |
| S9 | 경미 | FR-03 참조만 되는 테이블: 적용하는 검사 넷 외에는 "적용되지 않는다", FR-07 타입 견주기 | 참조되는 컬럼이 논리 타입이고 `mapType`이 `unsupported`이면 견줄 글자가 없다. 그 컬럼의 `type-parameter-ignored`·`type-approximated`도 목록에 없다 | 스펙의 빈틈 | "`linked` 컬럼의 `mapType` 결과는 견주기에만 쓰고 문제를 내지 않는다. `unsupported`이면 그 쌍의 견주기를 건너뛴다"를 적는다. FR-03의 "읽는 것" 목록에 FR-07이 보는 키·속성의 `scope`도 더한다 |
| S10 | 경미 | FR-05 `nullable-primary-key` "범위가 `logical`이 아닌 PK에 든 속성마다" | PK에 든 `logical` 속성은 컬럼이 아니고 `key-column` 오류다. 경고도 함께 내는지 정해져 있지 않다 | 스펙의 빈틈 | "낸 컬럼만"으로 한정한다 |
| S11 | 경미 | FR-07/FR-08 `foreign-key-not-physical` 세 행 | 키가 `logical`이면서 속성도 `logical`일 때 쌍마다의 오류를 더하는지 | 스펙의 빈틈 | 키가 `logical`이면 링크에 하나만 낸다 |
| S12 | 경미 | FR-04 "날것: 그 밖에는 다듬거나 검사하지 않는다" | FR-05의 `unencodable-text`는 날것 타입도 본다 | 표현이 어긋난다 | "고치지 않는다(`unencodable-text`만 본다)" |
| S13 | 경미 | FR-08 `unencodable-text`(마지막 수정), FR-05 | 식 기본값 `{ expression: e }`의 `path`가 `/attributes/<i>/default`인지 `/default/expression`인지, 그래서 `<필드>`가 `default`인지 `default/expression`인지 정해져 있지 않다. 그 밖의 자리(엔터티 `physical/name`·`physical/schema`·`name`, 키 `physical/name`, 관계 `physical/name`, 도메인 `default`·`physicalTypes/<d>`)는 규칙대로 정해진다. 서브타입 멤버는 적힌 이름이 없어 이 문제가 나지 않는다 | 빈틈(새 문구와 FR-10·AC-08은 맞는다) | `/default/expression`, `default/expression`으로 정한다. `positions` 색인에 그 경로가 있다 |
| S14 | 경미 | 부록 B 2~5행 | 2행만 "앞뒤 공백 글자를 뗀"이라 적었고, 대소문자를 가리지 않는다는 것도 "견줄 때"로만 적었다. AC-05(`BigSerial` → `bigint`)와 FR-07 예(`" BIGSERIAL "` → `bigint`)는 2~5행 모두 떼고 접는다고 가정한다 | 표현이 모자란다 | 표 위에 "2~6행은 앞뒤 공백 글자를 떼고 ASCII 대소문자를 가리지 않고 견준다"를 적는다 |
| S15 | 경미 | FR-07 `foreign-key-type` 문구 "두 쪽의 견주는 꼴" | 공백 줄이기와 소문자화 **전**의 글인지 **후**의 글인지 예(`int8`, `bigint`)로는 갈리지 않는다 | 빈틈 | 줄이고 접은 **뒤**의 글로 정한다 |
| S16 | 경미 | FR-02 방언의 반환 모양 | `mapType`의 `note`가 글이 아니거나 `keyable`이 `false`가 아닌 값일 때, `referentialAction`의 `note`가 글이 아닐 때가 정해져 있지 않다 | 빈틈 | 모양 검사에 넣는다(`returned an unexpected value`) |
| S17 | 경미 | AC-03 "`@erdmaker/core`에서만 가져와" | 예제를 읽으려면 `@erdmaker/core/node`의 `createNodeFileSystem`이나 `node:fs`가 필요하다 | 표현이 너무 좁다 | "`@erdmaker/core`, `@erdmaker/core/node`, Node 내장 모듈에서만"으로 고친다 |
| S18 | 경미 | FR-01 "`file`, `path`, `code`, `message`가 모두 같은 두 문제는 없으므로" | 50 코드 포인트 자르기 때문에 앞 50자가 같은 두 링크 ID의 `foreign-key-type`(단일화된 한 속성)이나, 같은 컬럼명인 FK 컬럼 둘의 `set-null-not-null`은 모든 필드가 같은 두 문제가 된다 | 주장이 틀렸다(해는 없다. 같은 값이라 순서가 결과를 바꾸지 않는다) | "그런 두 문제는 값까지 같아 순서가 결과를 바꾸지 않는다"로 고친다 |
| S19 | 경미 | AC-07 "스키마 없는 `T`와 `public.T`는 … `ambiguous-schema` 경고 하나" | PG에서 두 테이블에 이름 없는 PK가 있으면 만든 이름 `T_pk`도 스키마 묶음에서 겹쳐 경고가 둘이다. MySQL은 PK 이름을 쓰지 않아 하나다 | AC가 모델을 덜 적었다 | "PK가 없는 두 테이블" 또는 "PK 이름을 다르게"를 적는다 |
| S20 | 경미 | FR-13 3 `linked` 스키마(MySQL) | MySQL에서 스키마는 데이터베이스다. 테스트가 미리 만드는 `linked` 데이터베이스는 `erdmaker_<hex>`를 지우는 규칙에 들지 않는다 | 빈틈 | 이름에 같은 16진수를 붙이고 `afterAll`에서 함께 지운다 |
| S21 | 경미 | AC-11 "stdout을 첫 조각 뒤에 닫으면" | 예제 DDL은 6.5 KB라 파이프 버퍼(64 KB)에 다 들어가 `EPIPE`가 나지 않을 수 있다 [어림] | 테스트 조건이 빠졌다 | `validate.test.ts`의 닫힌 출력 테스트처럼 큰 모델(수백 KB의 DDL)로 한다 |
| S22 | 경미 | 스펙 머리 "(Codex 스펙 리뷰 2회 반영)", "상태: Draft" | 결정 기록 D-02는 세 번 리뷰받고 확정했다고 적는다 | 문서끼리 어긋난다 | "3회", "Settled"(또는 확정)로 맞춘다 |

**확인해서 맞았던 것**(모순 없음): FR-08의 26개 코드와 본문·AC의 코드 이름·심각도가 모두 같다(본문에 나오는 kebab 코드를 모두 대조했다). FR-06의 여러 묶음 예(`B`의 인덱스가 상대)와 FR-06 3의 훑는 순서가 맞는다. AC-07의 길이 경계(61+`_pk`=64, 1+`_`+63=65, 한글 22자=66 바이트)가 ID 패턴(63자) 안에서 만들어진다. AC-07의 PG 22/MySQL 13, AC-02의 16, AC-13의 `counts`가 FR-01·FR-14의 정의와 맞는다. FR-09의 MySQL 정규식과 AC-06의 사례가 맞는다. FR-10의 표와 AC-08이 맞는다(문구에 목록 자리·파일 경로가 없다). 결정 33("두 쪽이 아는 타입이면 `R06`이 같은 글자를 보장")은 `attributeType`이 도메인을 먼저 보므로 성립한다.

## 4. 재사용과 영향 범위

### 4.1 새 파일 (권고)

| 자리 | 내용 |
| --- | --- |
| `packages/core/src/ddl/export.ts` | `exportDdl`: 방언 검사 → `validateModel` → 중간 표현과 문제 → 문장. `command/` 밖에 두어 source-guard 검사를 받지 않게 한다(0장 7) |
| `packages/core/src/ddl/types.ts` | `DdlDialect`, `DdlExport`, `DdlIssue`, `DdlIssueCode`, `DdlTable`, `DdlColumn`, `DdlKey`, `DdlForeignKey`, `DdlTypeMapping`, `DdlNameKind` |
| `packages/core/src/ddl/dialect-check.ts` | FR-02 모양 검사와 함수 감싸기(`internal`) |
| `packages/core/src/ddl/names.ts`, `issues.ts`, `text.ts` | 이름 공간(FR-06), 문제의 정렬·자리(`compareDdlIssues`: `compareIssues`에 `path`를 넣고 `rule` 대신 `code`), 50 코드 포인트 인용, `unencodable` 검사 |
| `packages/core/src/ddl/dialects/postgresql.ts`, `mysql.ts`, `index.ts` | 내장 방언과 `ddlDialects`(깊이 얼림을 권한다. 스펙은 바깥만 얼리라고 적었다) |
| `packages/core/src/project/ddl.ts` | `exportDdlProject`, `DdlProjectResult`. `project/naming.ts`와 같은 꼴로 `readProject(fs, dir, each)`를 쓴다 |
| `packages/core/src/ddl/golden/shop.postgresql.sql`, `shop.mysql.sql` | 기준 파일. tsc는 `.sql`을 내보내지 않고 prettier는 파서가 없는 확장자를 건너뛴다 [어림]. `.gitattributes`가 없어 Windows의 `autocrlf`에서 CRLF가 될 수 있다(CI는 ubuntu) |
| `packages/core/src/ddl/*.test.ts`, `ddl.perf.test.ts` | AC-01·02·04~10·13 |
| `packages/core/src/testing/ddl/*.dbtest.ts` | AC-12. 빌드에서 빠지고 `tsconfig.test.json`이 타입 검사한다. `pg`·`mysql2`는 루트 `node_modules`에서 풀린다(루트 `devDependencies`) [어림] |
| `packages/core/src/testing/ddl-work.ts` | `DDL_WORK_KINDS`와 `zeroDdlWork`(`dictionary-work.ts`, `link-work.ts`와 같은 꼴) |
| `packages/cli/src/export-ddl.test.ts`, `third-dialect.test.ts` | AC-11, AC-03 |
| `vitest.db.config.ts`, `docker-compose.test.yml` | FR-13. S4의 포트 |

### 4.2 바뀌는 기존 파일

| 파일 | 바뀌는 것 | 파급 |
| --- | --- | --- |
| `packages/core/src/index.ts` | 값 3(`exportDdl`, `exportDdlProject`, `ddlDialects`), 타입 11 | `cli/src/core-entry.test.ts`에 새 테스트(있던 `toHaveLength(35)`는 `commandSchemas`의 것이라 그대로) |
| `command/dictionary/dictionary-index.ts` 192~203행 | 도메인의 `default`(형식의 `defaultValue`로 읽기: 글·유한 수·불리언·`{expression: 비지 않은 글}`), `file`, 목록 안의 자리 | S2. source-guard 검사를 받는 파일이라 전개 연산자, `.map(` 같은 식을 쓰지 않는다(`listOf`가 이미 `[index, entry]`를 준다). `cells`는 그대로 |
| `command/work.ts` | `DdlWorkKind` 오버로드. **F03 서명이 마지막이어야 한다**(43행 주석) | F03~F05 일의 양 테스트는 그대로다. DDL 종류는 0칸으로 알리지 않는다 |
| `packages/cli/src/main.ts` | `export ddl`의 인자 해석(지금은 `[command, dir, ...rest]`), `USAGE` 문구, `Several models`, `Unknown dialect`, DDL 문제 줄(`[code]`), DDL 출력 | 0장 8. 줄이 아니라 글을 쓰려면 `output.out(line)`을 `oneLine` 없이 부른다. 출력 조건은 `passedModels`(P01·P02에 걸린 모델 제외)와 내보내기 오류 0이다. 모델 하나에도 P02가 날 수 있다(안쪽 `model.yaml`은 모델이 되지 않는다. `project/find.ts` 27~57행) |
| `cli/src/validate.test.ts` 26행, `check-naming.test.ts` 18행 | 사용법 문구 | FR-15대로 |
| `cli/src/bundle.test.ts` | `exportDdl` 단계 추가 | S3 |
| `dictionary-index.test.ts` 74행 | S2 (나)를 고르면 | S2 |
| 루트 `package.json`, `pnpm-lock.yaml` | `scripts.test:db`, `devDependencies`에 `pg`, `mysql2`, `@types/pg` | `install --frozen-lockfile` 때문에 잠금 파일을 함께 커밋한다. `scripts.test`, `vitest.config.ts`는 그대로 |
| `.github/workflows/ci.yml` | 작업 `db`(services `postgres:17.11`, `mysql:8.4.13`, 상태 확인), 단계 `corepack enable pnpm` → `install --frozen-lockfile` → `build` → `test:db` | 있던 `check`는 그대로 |
| 문서 | FR-15·FR-16의 네 스펙, `format-v0.md`, `CLAUDE.md`, 백로그 | |

### 4.3 재사용할 것

| 대상 | 위치 | 쓰는 곳 |
| --- | --- | --- |
| `indexOf`(모듈을 거쳐 부른다. AC-13이 바꿔치기한다) | `command/dictionary/index-cache.ts` | FR-04 색인 한 번 |
| `resolveWith` | `command/dictionary/resolve.ts` | 컬럼마다 타입 |
| `readDataType`, `readPhysicalType`, `readScope`, `readText` | `command/dictionary/read.ts` | 모델 읽기(던지지 않는다) |
| `field`, `indexed`, `listed` | `validate/plain.ts` | Proxy·getter에 던지지 않고 읽기 |
| `validateModel` | `validate/index.ts` | 결정 2 |
| `placeIssue`의 방법(`positions.get(file).get(path)`, `""`는 1:1) | `validate/issues.ts` | `DdlIssue`의 위치(꼴이 달라 그대로는 못 쓴다) |
| `compareCodeUnits` | `compare.ts` | 모든 정렬 |
| `joinPath` | `fs/path.ts` | `invalid-model`의 파일 |
| `isJsonNumber` | `validate/json-value.ts` | 수 기본값 |
| `readProject` | `project/validate.ts` 104행 | `exportDdlProject`(모델을 한 번씩 읽는다) |
| `passedModels`, `issueLine`의 꼴, `describeError`, `folderProblem` | `cli/src/main.ts` | CLI |
| `exampleFiles`, `EXAMPLE_DIR` | `testing/example.ts` | 단위 테스트, 표 모델 |
| `bestTime`, `expectLinearTime` | `testing/timing.ts` | AC-13 |
| `Random` | `testing/generate.ts` | AC-08 |
| `zeroDictionaryWork`, `workByKind` | `testing/dictionary-work.ts` | AC-13의 칸 세기 |

### 4.4 흐름 (권고하는 모양)

```
exportDdl(model, dialect, positions?)
  → checkDialect(dialect)                         → internal 1개 / 계속
  → manifest 없음 | validateModel 오류            → invalid-model 1개
  → index = indexOf(model)  (한 번)
  → 엔터티 맵, linked 스키마 집합
  → 테이블: 범위, 이름, 컬럼(resolveWith → foreignKeyType/mapType), NULL, 기본값(속성 → 색인의 도메인)
  → 키: primary/alternate/inversion, key-column, key-type
  → 링크: 참조 키, (링크, 부모 속성) → 자식 속성 맵, 타입 견주기, 참조 동작, 다대다
  → 이름: 길이·글자·겹침(글 순서로 훑기)·ambiguous-schema
  → 도메인 문제를 도메인마다 한 번
  → 오류 0이면 dialect.createTable / addForeignKey (감싼 호출) → 조각 배열을 한 번 join
  → 문제 정렬(file, 위치, line, column, path, code, message)
```

CLI: `main` → 인자 해석 → `folderProblem` → `exportDdlProject(open(dir), '', ddlDialects[name])` → 모델 수 0이면 `No model found`, 2 이상이면 `Several models …`(종료 2) → `validate`의 줄 → `passedModels`면 DDL 문제 줄 → 오류가 없으면 DDL 줄들을 `output.out`(`oneLine` 없이), 있으면 빈 줄과 `<n> error(s)`.

## 5. 기술 검토

- **성능**: `validateModel`은 1,000 × 15에서 따뜻할 때 약 80 ms, 처음 부를 때 약 230 ms(스키마 컴파일)다. 나머지는 맵 찾기와 글 잇기뿐이라 1,000 ms 관문에 여유가 있다 [확인: `perf.mjs`. DDL 부분은 어림]. `resolveType`을 속성마다 부르면 사전 파일 수만큼 약한 맵을 훑는다(400 파일이면 15,000 × 400). 그래서 `resolveWith`를 쓴다(결정 40).
- **보안**: 이름은 언제나 인용하고, 따옴표와 역슬래시는 방언이 이스케이프한다. 날것 타입과 식은 그대로 들어가므로 모델을 쓴 사람이 DDL에 아무 SQL이나 넣을 수 있다. 모델 파일을 신뢰한다는 전제다(8장에 적혀 있다).
- **마이그레이션**: 형식·스키마·예제 변경 없음(FR-16). DB 스키마가 없는 프로젝트다.

## 6. 위험과 열린 점

1. **S1의 결정**이 AC-06과 단위 테스트를 가른다. 계획 단계에서 정한다.
2. **S2의 방식**: 따로 둔 맵을 권한다. `IndexedDomain`을 넓히면 F05 테스트 한 줄을 고쳐야 한다.
3. **MySQL 연쇄 경로**(S5): 행 테스트를 다시 짜지 않으면 MySQL의 `RESTRICT`는 실제 DB에서 검증되지 않는다.
4. **로컬 포트**(S4): 이 컴퓨터에서 `5432`가 쓰이고 있다.
5. **CI 작업 `db`의 시간**: 재지 않았다. MySQL 8.4 컨테이너는 이 컴퓨터에서 약 10초 뒤에 접속됐다(첫 `select 1`까지) [확인. CI에서는 미확인].
6. **`pg`·`mysql2`·`@types/pg`의 라이선스**: 스펙은 npm 레지스트리에서 MIT를 확인했다고 적었다. 이 분석에서는 다시 보지 않았다 [미확인]. 의존성을 더할 때 `pnpm view <pkg> license`로 확인한다.
7. **NodeNext에서 `pg`의 기본 가져오기**: `pg`는 CommonJS다. `module: NodeNext`가 `esModuleInterop`을 켜므로 `import pg from 'pg'`가 될 것이다 [어림]. `tsconfig.test.json`의 `types: ["node"]`는 명시적 `import`로 `@types/pg`를 찾는 것을 막지 않는다 [어림].
8. **기준 파일의 줄 끝**: `.gitattributes`가 없다. Windows 체크아웃에서 바이트 비교가 깨질 수 있다. `*.sql text eol=lf`를 더할지는 따로 정한다(CI는 ubuntu라 상관없다).
9. **source-guard**: DDL 코드를 `command/` 아래에 두면 검사를 받는다. `dictionary-index.ts`를 고칠 때는 그 검사를 받는다.
10. **`Output` 인터페이스**: 필수 멤버를 더하면 `main.test.ts`가 타입 검사에서 깨진다(FR-15는 그 파일을 그대로 두라고 했다). 0장 8의 방식으로 피한다.
11. **MySQL `datetime` 정밀도와 `CURRENT_TIMESTAMP(n)`**: 스펙 8장의 알려진 한계다. AC-06의 `current_timestamp ( 3 )`는 글 모양만 보는 단위 테스트이고, 실제로 `datetime`(정밀도 0)에 넣으면 MySQL이 거부한다 [어림]. 표 모델(FR-13 3)에는 넣지 않는다.

## 7. Design Recommendation

**design_recommendation**: architecture

**Rationale**: 공개 API 셋(`exportDdl`, `exportDdlProject`, `ddlDialects`)과 방언 인터페이스, 중간 표현, 사전 색인 확장(S2), CLI 명령 구조 변경, 새 테스트 계층(`test:db`, CI 작업)이 들어간다. 화면은 없다(F09 전).

## 8. Essential Files (Must Read)

| 파일 | 이유 | 우선 |
| --- | --- | --- |
| `docs/specs/ddl-export.md`, `docs/specs/ddl-export-appendix.md` | 규범(이 보고서 3장의 고침과 함께) | 필수 |
| `packages/core/src/command/dictionary/resolve.ts`, `index-cache.ts`, `dictionary-index.ts`(78~203행), `read.ts`(100~153행) | 타입 풀기와 색인, 고칠 자리 | 필수 |
| `packages/core/src/command/dictionary/dictionary-index.test.ts` 60~80행 | S2 | 필수 |
| `packages/core/src/validate/rules/entities.ts`, `links.ts`, `context.ts`, `index.ts`(180~245행), `read.ts`(173~226행) | 검증기가 보장하는 것 | 필수 |
| `packages/core/src/validate/issues.ts`, `compare.ts`, `validate/plain.ts` | 정렬, 위치, 던지지 않는 읽기 | 필수 |
| `packages/core/src/project/validate.ts`(93~152행), `project/naming.ts`, `project/find.ts` | `exportDdlProject`의 틀, P02 | 필수 |
| `packages/cli/src/main.ts` | 명령 구조, 출력, 닫힌 출력 | 필수 |
| `packages/core/src/command/source-guard.test.ts` 1~80행 | 새 파일 자리의 제약 | 필수 |
| `packages/core/src/command/work.ts`, `testing/dictionary-work.ts` | 일의 양 종류 | 권장 |
| `packages/cli/src/validate.test.ts`, `check-naming.test.ts`, `bundle.test.ts`, `core-entry.test.ts`, `main.test.ts` | 고칠 테스트와 그대로 둘 테스트 | 권장 |
| `vitest.config.ts`, `package.json`, `.github/workflows/ci.yml`, `packages/core/tsconfig*.json`, `eslint.config.js`, `.prettierignore` | 설정 | 권장 |
| `format/v0/examples/shop/**` | 예제 | 권장 |

## 9. yyy-plan에 넘기는 것

### 메모

- 계획 전에 스펙을 고칠 것: S1(결정), S2·S3(FR-15 표), S4(포트). 나머지 경미한 것은 계획과 함께 고친다.
- 기준 파일은 구현의 출력을 부록 C·이 보고서 2.2의 수와 견준 뒤에 둔다(스펙 7장).
- `exportDdl`은 `validateModel`을 매번 부른다. 첫 호출이 느리므로 AC-13 시간 테스트에서 준비 1회를 지킨다.

### 권하는 단계

1. 공개 타입, 방언 모양 검사, 문제의 정렬·자리, 50 코드 포인트 인용(`ddl/types.ts`, `dialect-check.ts`, `issues.ts`).
2. 색인 확장(S2), 범위·이름·컬럼·타입·NULL·기본값(FR-03~FR-05), 내장 방언의 `mapType`과 부록 A·B.
3. 키·FK·참조 동작·다대다·이름 공간(FR-06, FR-07), 문장 만들기와 글 잇기(FR-09), 기준 파일(AC-01).
4. 결정성·문제 표·일의 양·시간(AC-08, AC-10, AC-13), `exportDdlProject`.
5. CLI `export ddl`(AC-11), 세 번째 방언(AC-03), 번들(S3), 공개 이름(core-entry).
6. `test:db`, compose, CI 작업 `db`(AC-12), 문서(FR-15, FR-16).
