# F06 `ddl-export` 스펙

작성: 2026-11-29 (Codex 스펙 리뷰 3회 반영, 분석 뒤 수정) · 기준 문서: [stage1-backlog.md](../stage1-backlog.md) F06, [format-v0.md](../format-v0.md), [core-dictionary.md](./core-dictionary.md)(F05), [core-relationships.md](./core-relationships.md)(F04), [core-commands.md](./core-commands.md)(F03), [core-model-io.md](./core-model-io.md)(F02), [결정 기록](../decisions/ddl-export.md), `CLAUDE.md` · 부록: [ddl-export-appendix.md](./ddl-export-appendix.md)(타입 표, 이주된 컬럼의 날것 타입, 예제의 `ORDERS`)

- **상태**: 구현 완료 (2026-11-30, 브랜치 `feature/ddl-export`)
- **브랜치**: `feature/ddl-export`
- **분량**: 3일

"F05 FR-06"처럼 적은 것은 그 스펙의 절이고, 접두 없는 `FR-`와 `AC-`는 이 문서의 것이다. **방언**은 DBMS 하나의 DDL 문법을 맡는 객체(FR-02)이고, **링크**는 F04의 뜻 그대로 다대다가 아닌 관계와 서브타입 멤버다. **날것 타입**은 `physical.types`나 도메인의 `physicalTypes`에 적힌 글자(`resolveType`의 `kind: 'physical'`)이고 **아는 타입**은 방언이 논리 타입에서 만든 글자다.

## 1. 목적

모델의 물리 쪽을 MySQL과 PostgreSQL의 `CREATE TABLE` 스크립트로 내보낸다. 같은 모델은 언제나 같은 바이트가 되고, 모델이 말하는 것을 DDL로 옮길 수 없으면 틀린 DDL을 내는 대신 이유를 알리고 내지 않는다. **이 약속은 내보내기가 뜻을 아는 것까지다.** 날것 타입과 기본값의 식은 뜻을 모른 채 들어간다: 그것이 틀렸는지, 날것 타입에 리터럴 기본값이 맞는지, FK의 두 쪽 타입이 맞는지는 경고까지만 하거나 보지 않는다(FR-05, FR-07). 아는 타입에서도 글 기본값의 **내용**(`date`에 `'x'`)과 수의 자릿수는 보지 않는다. DBMS마다 다른 것은 방언 객체 하나에 모아 세 번째 DBMS를 코어 수정 없이 더할 수 있게 한다.

## 2. 지금 상태

- DDL을 만드는 코드는 없다. `packages/core/src/index.ts`의 공개 이름에 DDL에 관한 것이 없고, CLI는 `validate`와 `check-naming` 둘이다(`packages/cli/src/main.ts`의 `COMMAND_USAGE`).
- 타입은 F05의 `resolveType(model, attribute, dbms)`가 푼다. 공개 함수는 부를 때마다 `indexOf(model)`로 색인을 얻는데, 이것은 캐시를 찾으려고 **사전 항목(파일)을 모두 거친다**(`command/dictionary/index-cache.ts`의 약한 맵 사슬). 속성마다 부르면 일이 (속성 수 × 사전 파일 수)가 된다. 색인을 받아 푸는 내부 함수 `resolveWith(index, attribute, dbms)`가 따로 있다(`command/dictionary/resolve.ts`). 색인의 도메인 항목은 `id`, `type`(읽지 못하면 없다), `physicalTypes`만 싣고 `default`는 싣지 않는다(`command/dictionary/dictionary-index.ts`의 `IndexedDomain`).
- 형식의 논리 타입은 `base` 열한 가지와 `length`, `precision`, `scale`뿐이다(`format/v0/schema/common.schema.json`의 `dataType`). **시간대, 자동 증가(identity), 열거형을 적는 자리는 형식에 없다.** 세 매개변수는 스키마상 어느 `base`에나 적을 수 있다.
- 검증기가 이미 보장하는 것(`packages/core/src/validate/rules/`): `R01`(ID), `R02`(참조), `R03`(PK 하나 이하), `R04`(링크마다 부모 키의 속성 하나가 자식 속성 정확히 하나로 이주, `parentKey`는 `alternate` 키), `R05`, `R06`(이주된 속성의 `domain`이나 `type`이 부모와 같다. **`physical.types`는 견주지 않는다**), `R08`(속성과 링크의 `scope`가 엔터티를 넘지 않는다), `R10`, `R11`.
- 검증기가 보지 **않는** 것(코드를 읽어 확인했다): 한 엔터티 안의 컬럼명 겹침(F03 8장이 "F06에서 정한다"고 적었다). `R11`은 `physical.name`이 없는 엔터티를 세지 않는다. 키의 `scope`와 그 속성의 `scope`, PK 속성의 `nullable`, 식별자의 길이와 글자는 어떤 규칙도 보지 않는다. F04 8장은 다섯 가지를 "F06이 내보낼 때 오류로 알릴 것"으로 넘겼다: 물리 관계의 부모 키 속성이 논리 전용인 것, 한 테이블의 같은 컬럼명, `nullable: false`인 FK의 `set-null`, 부모 속성의 `scope`가 관계보다 좁은 것, 다대다의 `resolvedBy`가 실제 연관 엔터티·관계와 맞지 않는 것.
- CLI의 출력은 한 줄씩 `oneLine`을 거친다(`main.ts`의 `Output`). DDL은 그 길(`oneLine`)로 쓸 수 없다. `Output`을 바꾸지 않고 글을 줄로 나눠 `oneLine` 없이 `output.out`에 넘긴다(FR-11). Node용 어댑터는 연 폴더 밖의 사전 폴더(`../dictionary`)를 읽는다(`cli/src/validate.test.ts`의 "a dictionary folder outside the model").
- 루트의 `test` 스크립트는 `vitest run`이고 `vitest.config.ts`의 `unit` 프로젝트가 `packages/*/src/**/*.test.ts`를 돈다. `packages/core`의 빌드는 `src/**/*.test.ts`, `src/node`, `src/testing`을 빼고(`tsconfig.json`), 타입 검사는 `src` 전부를 본다(`tsconfig.test.json`).
- **돌려 본 것**(2026-11-29, WSL2, Node 22.23.3, Docker 29.2.1, 이미지 `postgres:17.11`과 `mysql:8.4.13`. 빌드돼 있던 `packages/core/dist`와 이 스펙의 규칙을 옮긴 임시 스크립트. 구현은 아직 없다. 리뷰어가 1과 2의 수를 예제 파일에서 따로 다시 셌고, 분석에서 따로 짠 생성기와 같은 두 이미지로 1~4를 다시 확인했다).
  1. 예제 `format/v0/examples/shop`: 문제 0개. 테이블 10개, 컬럼 35개(속성 36개에서 `scope: logical`인 `order.total_amt`를 뺀다), `nullable: false` 29개, `default`가 있는 컬럼 2개(`order.created_at`의 식, `order_item.qty`의 `1`), PK 10개, `alternate` 키 3개, `inversion` 키 1개, FK 12개(다대다가 아닌 관계 10개와 서브타입 멤버 2개). PK 속성 가운데 NULL을 허용하는 것은 없다.
  2. 타입: `postgresql`은 날것 19개와 논리 16개, `mysql`은 18개와 17개(차이는 `product.spec`의 `jsonb`). 타입 없는 것은 없다.
  3. 임시 생성기의 예제 DDL(식별자를 언제나 인용한 것): PostgreSQL 68문장(`CREATE TABLE` 10, `CREATE INDEX` 1, `COMMENT ON` 45, `ALTER TABLE` 12), 182줄, 6,560바이트. MySQL 22문장(`CREATE TABLE` 10, `ALTER TABLE` 12), 137줄, 4,767바이트. 만든 이름(FR-06)이 22개다(PK 9, `alternate` 2, FK 11).
  4. 두 글을 빈 데이터베이스에 그대로 넣어 오류 없이 끝났고 카탈로그가 1의 수와 같았다(테이블 10, 컬럼 35, NOT NULL 29, PK 10, UNIQUE 3, FK 12, PostgreSQL의 주석 45개, MySQL의 테이블 주석 10개와 컬럼 주석 35개). PostgreSQL의 테이블 이름이 `ORDERS`처럼 대문자 그대로다. 행을 넣어 `CREATED_AT`의 기본값이 채워지고, 청구 주소를 지우면 `BILL_ADDR_NO`가 NULL이 되고, 주문이 있는 고객의 삭제가 거부되는 것을 두 DBMS에서 봤다. 다만 주문의 주소가 그 고객의 것이면 MySQL은 `FK_ORDERS_CUSTOMER`(`RESTRICT`)가 아니라 연쇄 경로(`ADDRESS`의 `CASCADE` 뒤 `ORDERS_order_ships_to`의 `NO ACTION`)에서 오류 1451로 거부한다. 그래서 FR-13의 2는 주소를 다른 고객의 것으로 넣는다. MySQL은 FK 일곱에 받칠 인덱스를 스스로 만들었다(부록 C).
  5. FR-05~FR-09와 부록의 "확인" 표시는 같은 두 컨테이너에서 문장을 넣어 본 것이다. 예상과 달랐던 것: MySQL 8.4.13은 `ON DELETE SET DEFAULT`를 받아 카탈로그에 적지만 부모 행의 삭제를 그 FK로 막는다. BMP 밖의 글자가 든 이름을 오류 없이 `?`로 바꿔 만든다. 자기 참조 FK의 `ON UPDATE CASCADE`·`SET NULL`은 갱신을 거부한다. PostgreSQL 17은 `numeric(5,6)`을 받고, `integer` 컬럼이 `bigint`를 참조하는 FK를 받는다.
  6. 엔터티 1,000개(속성 15개씩, 관계 999개)의 메모리 모델에서 `validateModel` 79 ms, 15,000번의 `resolveType`과 줄 만들기 12 ms(사전 파일 하나).

## 3. 범위

**포함**: 순수 함수 `exportDdl`과 방언 인터페이스 `DdlDialect`, 내장 방언 둘(`mysql`, `postgresql`). 테이블, 컬럼, 타입, NULL 여부, 기본값, PK·AK·인덱스, FK와 참조 동작, 주석. `scope: logical` 객체의 제외. 내보낼 때의 오류와 경고(FR-08): F04가 넘긴 NULL 허용 PK 속성의 문구, F05가 넘긴 논리 타입 표와 타입 없는 속성의 처리. `exportDdlProject`. CLI `erdmaker export ddl <dir> --dialect <mysql|postgresql>`. 실제 MySQL과 PostgreSQL에 넣어 카탈로그와 행으로 확인하는 테스트와 그 CI 작업.

**제외**:

- ALTER·마이그레이션 생성, 트리거, 뷰, 다른 DBMS(백로그).
- `CHECK` 제약, `CREATE SCHEMA`·`CREATE DATABASE`, `DROP`, 테이블 옵션(엔진, 문자 집합), 부분·함수·내림차순 인덱스, 지연 제약(9장).
- 행 크기와 키 길이의 계산(엔진, 문자 집합, 행 형식에 달려 있고 모델이 그것을 갖지 않는다. 8장).
- 파일로 쓰기(`--out`), 여러 모델을 한 번에 내보내기, `targets`로 방언 고르기(9장).
- 형식, 검증 규칙, 예제의 변경. 없다(FR-16). MCP `generate_ddl`(F08)과 화면에 붙이기.

## 4. 정한 것

번호는 결정 기록에 옮길 때 쓰는 것이다. 1~32는 첫 초안의 번호이고(12, 16, 30은 리뷰 뒤에 바뀌었다) 33부터는 리뷰 뒤에 더했다. "버린 안"이 `—`이면 다른 쓸 만한 안이 없었다.

| # | 항목 | 선택 | 버린 안 | 이유 |
| --- | --- | --- | --- | --- |
| 1 | API의 모양 | 코어의 순수 함수 `exportDdl(model, dialect, positions?)`. 방언은 **객체**로 받는다 | 방언 이름과 코어 안의 등록부 | 세 번째 방언이 코어 밖에서 만들어져 그대로 넘어온다 |
| 2 | 검증과의 관계 | `exportDdl`이 먼저 `validateModel`을 부르고 오류가 있으면 내보내지 않는다(`invalid-model`) | 읽을 수 있는 만큼 내보내는 것 | 끊긴 참조, 겹친 ID, 깨진 필드마다 DDL에서의 뜻을 정하지 않아도 된다. 1,000 엔터티에서 약 80 ms다 |
| 3 | 오류가 있을 때의 글 | 내보내기 오류가 하나라도 있으면 `text`는 `''`다. 문제 목록은 고칠 것을 모두 말한다 | 오류가 난 객체만 빼고 내는 것 | 빠진 것이 있는 스크립트가 온전한 것으로 쓰이는 일이 가장 나쁘다. 문서 산출물(F15)은 DDL의 성공과 상관없이 만들어진다 |
| 4 | 오류와 경고의 기준 | 모델이 말하는 것을 그 방언의 DDL로 옮길 수 없으면 오류. DBMS가 뜻을 하나로 정해 주어 DDL이 그것을 그대로 적거나, 내보내기가 뜻을 모르는 글(날것 타입)에서 의심이 가면 경고. 형식이 정한 제외(`scope`)는 조용히 | 조건마다 따로 | FR-08의 표가 이 문장에서 나온다 |
| 5 | NULL 허용 PK 속성(F04에서) | 경고 `nullable-primary-key`, 컬럼은 `NOT NULL` | 오류 | 두 DBMS 모두 PK 컬럼을 NOT NULL로 만든다. F04가 일부러 받는 모델이다 |
| 6 | 타입 없는 속성(F05에서) | 오류 `no-type` | 정해 둔 타입으로 내는 것 | 코어가 타입을 지어내지 않는다 |
| 7 | 타입의 우선순위 | F05의 순서 그대로: 속성의 `physical.types`, 도메인의 `physicalTypes`, 논리 타입을 `mapType`으로 | — | 두 번 적지 않는다 |
| 8 | 옮길 수 없는 타입 매개변수 | 한도를 넘으면 오류, 뜻이 달라지면 경고, 그 `base`에 뜻이 없으면 경고와 함께 버린다 | 조용히 줄이는 것 | 결정 4 |
| 9 | 도메인의 `default` | 속성에 `default`가 없고 `domain`이 있으면 도메인의 것 | 쓰지 않는 것 | F05 8장이 넘긴 물음이다 |
| 10 | `validValues`와 `CHECK` | `CHECK`를 만들지 않는다. **유효값은 DB에서 지켜지지 않는다. 알고 고른 손실이다** | `CHECK (col IN (…))` | 백로그의 범위에 없고, 있던 DB에 없던 제약이 생겨 데이터를 거부한다. 값의 뜻은 모델에 남아 정의서(F15)가 보여 준다. F07이 가져온 `CHECK`를 담을 수 있게 되면 다시 본다(9장) |
| 11 | 문장의 순서 | 테이블을 모두 만든 뒤 FK를 모두 `ALTER TABLE … ADD CONSTRAINT`로 | 의존 순서와 테이블 안의 FK | 자기 참조와 고리가 있어도 되고 목록 순서에 달려 있지 않다 |
| 12 | 식별자 인용 (리뷰 뒤 바뀜) | **두 방언 모두 언제나 인용한다**(PostgreSQL 큰따옴표, MySQL 역따옴표) | PostgreSQL은 필요할 때만 인용 | 모델의 물리명이 글자 그대로 DB에 생긴다. 인용하지 않으면 `Customer`가 `customer`가 되어 F07의 왕복이 깨진다. 예약어 목록이 필요 없다. 값은 8장의 첫 항목이다 |
| 13 | 물리명이 없을 때 | 테이블과 컬럼은 `id`를 그대로 쓰고 경고 | 오류. 조용히 | ID는 유일하고 바뀌지 않는다 |
| 14 | 키·FK 이름이 없을 때 | `<테이블명>_<키 ID>`, `<자식 테이블명>_<링크 ID>`. 경고 없음 | DBMS가 짓게 두는 것 | DBMS가 지은 이름은 버전에 달려 있다 |
| 15 | 긴 식별자 | 방언의 한도를 넘으면 오류. 자르지 않는다(만든 이름도) | 자르는 것 | 자른 이름은 겹칠 수 있고 PostgreSQL은 스스로 잘라 카탈로그가 모델과 달라진다 |
| 16 | 이름의 겹침 (리뷰 뒤 바뀜) | 방언의 `nameKey`로 견준다. PostgreSQL은 글자 그대로, MySQL은 ASCII 대소문자를 접는다 | 두 방언에 같은 접기 | 인용한 PostgreSQL 이름은 대소문자가 다르면 다른 이름이다. MySQL은 컬럼·인덱스·FK 이름의 대소문자를 언제나 가리지 않고(2장의 컨테이너에서 확인) 테이블명은 서버의 `lower_case_table_names`에 달려 있어 가리지 않는 쪽으로 본다 |
| 17 | 스키마 | `physical.schema`가 있으면 `스키마.테이블`. `CREATE SCHEMA`·`CREATE DATABASE`는 내지 않는다 | 스키마를 만드는 문장 | 만드는 데 필요한 것(소유자, 문자 집합, 권한)이 모델에 없다 |
| 18 | `role: linked` 스키마의 엔터티 | 테이블을 만들지 않는다. 그 테이블로 가는 FK는 낸다. 그 테이블이 자식인 FK는 내지 않는다. **전제**: 그 테이블과 참조되는 키가 DB에 이미 있다(FR-09) | 다른 테이블처럼 만드는 것 | 형식이 "다른 시스템의 스키마"라고 정했다. 남의 테이블을 만들거나 고치지 않는다 |
| 19 | MySQL의 테이블 옵션 | 내지 않는다 | `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4` 고정 | 형식에 자리가 없고 고정 값은 그 데이터베이스의 기본값을 덮는다 |
| 20 | 주석 | 논리명(`name`). `definition`은 내지 않는다 | `definition`, 둘을 잇는 것 | F07이 주석을 논리명 후보로 읽는다 |
| 21 | 참조 동작 | `parentDelete`와 `parentUpdate`만 `ON DELETE`·`ON UPDATE`. 나머지 네 키는 경고. 방언에 없는 동작은 오류 | 조용히 버리는 것 | 나머지는 트리거로만 지킬 수 있다 |
| 22 | 물리 다대다 | `scope`가 `logical`이 아닌 다대다는 `resolvedBy`의 엔터티와 두 끝에서 오는 물리 관계가 있어야 한다. 없으면 오류 | 경고만 하고 빼는 것 | 물리 관계는 모델의 약속이고 문구가 고칠 두 길을 말한다. 덜 된 모델은 문서 산출물로 볼 수 있다 |
| 23 | 서브타입 | 엔터티마다 테이블, 멤버마다 슈퍼타입으로 가는 FK. 구분자·완전성·배타성은 내지 않는다 | 통합·분리 변환 | 형식 v0에 없다 |
| 24 | "같은 모델"의 뜻 | 항목들의 내용이 같은 모델. 항목 순서, 키 순서, 파일 경로가 달라도 **`text`와 `counts`**가 같다 | 메모리 객체의 순서까지 같을 때만 | 읽는 순서가 DDL을 바꾸면 Git diff가 생긴다 |
| 25 | 머리말 | 세 줄: 도구 이름, 모델 ID, 방언 ID. 시각과 버전은 없다 | 생성 시각 | 바이트가 같아야 한다 |
| 26 | CLI의 출력 | stdout에만 쓴다 | `--out <file>` | 셸의 `>`로 충분하고 파일 쓰기의 규칙이 필요 없다 |
| 27 | 모델이 여럿인 폴더 | 종료 2로 거부하고 모델 폴더들을 알려 준다 | 이어 붙이기. 고르는 인자 | 한 스크립트에 두 모델을 섞으면 이름이 겹칠 수 있다 |
| 28 | `--dialect` | 반드시 준다. **형식 문서의 "`targets`의 첫 항목이 DDL 생성 기본값"을 CLI는 아직 쓰지 않는다**(예외로 적는다. FR-16) | `targets`의 첫 항목 | 자동화와 MCP에서 무엇이 나올지 인자만 보고 안다. 필수를 선택으로 바꾸는 것은 나중에도 호환된다 |
| 29 | CLI의 종료 코드 | 0은 냈음, 1은 검증·내보내기 오류, 2는 실행 못 함 | 경고가 있으면 1 | `validate`·`check-naming`과 같은 뜻이다 |
| 30 | 실제 DB 테스트 (리뷰 뒤 바뀜) | `pg`·`mysql2`로 접속하는 테스트를 **따로 둔 Vitest 설정 파일**로 돌린다(`pnpm test:db`). 루트의 `test`와 `vitest.config.ts`는 그대로다. CI는 서비스 컨테이너 둘을 띄운 별도 작업 | 있던 설정에 프로젝트를 더하는 것(`vitest run`이 그것도 돈다). PGlite. testcontainers | `pnpm test`가 DB 테스트를 시작하는 길이 없어야 한다 |
| 31 | DB 버전 | PostgreSQL 17과 MySQL 8.4. **맞는다고 말하는 것은 이 둘뿐이다.** CI의 이미지는 패치 버전까지 고정한다 | 움직이는 태그, 버전 행렬 | 돌려 본 것만 약속한다 |
| 32 | 한도와 시간 | 일은 모델과 사전의 크기에 선형(정렬만 n log n). 1,000 × 15에서 1,000 ms 미만 | — | 2장의 값에 CI의 느림을 더했다 |
| 33 | FK의 타입 | 두 쪽이 아는 타입이면 같은 글자다(`R06`이 보장하므로 따로 볼 것이 없다). 한쪽이라도 날것이면 두 쪽을 **견주는 꼴**(방언의 `comparableType`, 그다음 공백과 대소문자 접기)로 바꿔 견주고 다르면 **경고** `foreign-key-type` | 오류로 막는 것. 보지 않는 것 | 날것 타입의 뜻을 모른다(`int4`와 `integer`). 모르는 것으로 내보내기를 막지 않는다 |
| 34 | FK 컬럼의 자동 증가 | 이주된 속성의 날것 타입을 **낼 때** 방언의 `foreignKeyType`을 거친다: `bigserial` → `bigint`, `AUTO_INCREMENT` 낱말 제거(부록 B의 닫힌 표). 조용히. 따옴표나 주석 표시가 든 글과 표에 없는 자동 증가 꼴(`GENERATED … AS IDENTITY`, `nextval`)은 그대로 두고 경고. 견주기(결정 33)는 다른 함수다 | 알려진 한계로 두는 것 | F04가 부모의 `physical.types`를 자식에 옮겨 적는다. 값이 생기는 곳은 부모 하나다 |
| 35 | MySQL의 식 기본값 | 괄호로 감싼다. 시각 컬럼의 `CURRENT_TIMESTAMP` 계열만 그대로 둔다(FR-09) | 언제나 그대로. 언제나 괄호 | `DEFAULT UUID()`는 문법 오류다. 예제의 `DEFAULT CURRENT_TIMESTAMP`는 MySQL이 스스로 적는 꼴이다 |
| 36 | 쓸 수 없는 이름 | 방언마다 닫힌 표(FR-06)에 걸리면 오류 `identifier-not-allowed` | DBMS에 맡기는 것 | 인용해도 안 되는 이름이 있고 MySQL은 BMP 밖의 글자를 말없이 `?`로 바꾼다 |
| 37 | MySQL 주석의 길이 | 한도(컬럼 1,024자, 테이블 2,048자)를 넘으면 오류 | 알려진 한계로 두는 것 | 쉽게 알 수 있는 실패다 |
| 38 | 스키마가 적히지 않은 테이블 | 겹침 검사에서 자기 이름 공간이다. 방언이 스키마 단위라고 한 이름(테이블, PostgreSQL의 인덱스와 PK·UNIQUE 이름, MySQL의 FK 이름)이 스키마 없는 쪽과 있는 쪽에 함께 있으면 경고 `ambiguous-schema` | 오류. 보지 않는 것 | 겹치는지는 접속의 기본 스키마에 달려 있어 내보내기가 알 수 없다 |
| 39 | `linked`인 연관 엔터티 | 물리 다대다를 **푼 것으로 본다** | 풀지 못한 것으로 보는 것(코디네이터의 기본안) | 그 테이블은 다른 시스템에 이미 있다고 모델이 말한다(결정 18의 전제). 풀지 못했다고 하면 고칠 길이 다대다를 `logical`로 적는 것뿐인데 그것은 사실이 아니다 |
| 40 | 타입 풀기의 비용 | 색인을 한 번 얻어 `resolveWith`로 푼다. 색인에 도메인의 `default`와 자리를 싣는 맵(`domainSources`)을 따로 더한다. 도메인 항목(`IndexedDomain`)은 그대로다 | 속성마다 공개 `resolveType` | 공개 함수는 부를 때마다 사전 파일을 모두 거친다(2장) |
| 41 | 방언의 잘못 | 고정된 문구의 `internal` 오류(FR-08). 예외의 글은 싣지 않는다 | 예외의 `message`를 싣는 것 | 글이 아닌 것을 던지는 방언에서도 문구가 정해진다 |
| 42 | 리터럴 기본값과 아는 타입 | 닫힌 표(FR-05)로 맞는지 보고 안 맞으면 오류 `default-type`: 불리언은 `boolean`에만, 수는 `integer`(정수만)·`decimal`·`float`에만, 글은 수와 불리언이 아닌 타입에만. 날것 타입과 식은 보지 않는다 | 보지 않고 DBMS에 맡기는 것. DBMS마다 받는 것만 막는 것 | `integer DEFAULT TRUE`는 PostgreSQL이 거부하고 MySQL이 `1`로 받는다. `integer DEFAULT 1.5`는 둘 다 말없이 `2`로 만든다. 방언과 상관없이 같은 답을 낸다 |
| 43 | 물려받은 것의 문제 | 도메인의 `default`나 `physicalTypes` 글자가 잘못이면 **그 도메인에 한 번** 알린다(사전 파일의 그 필드). 쓰는 속성의 수와 상관없고, 낸 컬럼이 하나도 쓰지 않으면 읽지 않는다. 도메인 기본값의 `default-type`은 쓰는 낸 컬럼 가운데 아는 타입인 것이 있을 때만 본다 | 쓰는 속성마다 알리는 것 | 고칠 자리가 하나다. 속성에는 그 필드가 없어 가리킬 경로가 없다 |

## 5. 요구사항

### FR-01 `exportDdl`

```ts
exportDdl(model: ReadonlyModel, dialect: DdlDialect, positions?: FilePositions): DdlExport

interface DdlExport {
  text: string;        // 오류가 하나라도 있으면 ''
  issues: DdlIssue[];  // FR-08. 정렬돼 있다
  counts: { tables: number; columns: number; primaryKeys: number; uniqueKeys: number; indexes: number; foreignKeys: number };
}
interface DdlIssue {
  code: DdlIssueCode;                                           // FR-08의 표
  severity: 'error' | 'warning';
  file: string; path: string; line?: number; column?: number;   // Issue와 같은 뜻
  message: string;                                              // 한 줄로 만들지 않은 글
}
const ddlDialects: { readonly mysql: DdlDialect; readonly postgresql: DdlDialect };  // 얼려 있다
```

- 차례: (1) 방언의 모양을 본다(FR-02의 끝). (2) `model.manifest`가 없거나 `validateModel(model)`에 오류가 있으면 `invalid-model` 하나만 돌려준다. (3) FR-03~FR-07로 물리 모델을 읽어 중간 표현(`DdlTable`, `DdlForeignKey`)을 만들며 FR-08의 문제를 모은다. (4) 오류가 없으면 방언에게 문장을 받아 FR-09대로 잇는다.
- `counts`는 낸 것의 수다(만든 테이블, 그 컬럼, PK, `alternate` 키, `inversion` 키, FK). 오류가 있으면 모두 0이다. 예제에서 10, 35, 10, 3, 1, 12다.
- `positions`를 주면 `validateModel`과 같은 방법으로 `line`과 `column`을 채운다. 문제의 순서는 `file`, 위치 없는 것 먼저, `line`, `column`, `path`, `code`, `message`다(글은 코드 단위 순. `validate/issues.ts`의 `compareIssues`에 `path`를 더한 차례다). `file`, `path`, `code`, `message`가 모두 같은 두 문제는 있을 수 있지만(문구의 인용을 50 코드 포인트에서 자르므로 앞 50자가 같은 두 링크 ID의 `foreign-key-type`, 컬럼명이 같은 FK 컬럼 둘의 `set-null-not-null`) 그런 두 문제는 값까지 같아 순서가 결과를 바꾸지 않는다.
- **순수하다.** 모델을 바꾸지 않고 시계·환경 변수·로캘·난수·파일을 읽지 않는다. Node API를 쓰지 않는다. 결과는 부를 때마다 새 객체다. **던지지 않는다**(FR-02의 끝, F05 FR-03의 지원하는 입력).
- `dialect.id`가 `model.yaml`의 `targets`에 있는지는 보지 않는다(F05 FR-06과 같다).
- `exportDdlProject(fs: FileSystemAdapter, dir: string, dialect: DdlDialect): Promise<DdlProjectResult>`. `DdlProjectResult`는 `{ issues: Issue[]; models: (ModelResult & { ddl?: DdlExport })[] }`이고 `validateProject`의 결과와 값이 같다. `ddl`은 자기 `issues`에 오류가 없는 모델에만 있다(`checkNamingProject`와 같은 모양. `project/naming.ts`). 모델은 한 번씩만 읽고 어댑터의 실패는 거부한다.

### FR-02 방언 인터페이스

```ts
interface DdlDialect {
  /** resolveWith에 주는 DBMS 키이고 머리말에 적힌다. 형식의 dbms 패턴(^[a-z][a-z0-9]*$). */
  readonly id: string;
  /** 식별자 하나의 한도. bytes는 UTF-8 바이트, characters는 코드 포인트. */
  readonly identifierLimit: { readonly max: number; readonly unit: 'bytes' | 'characters' };
  /** 주석의 한도(코드 포인트). 없으면 한도가 없다. */
  readonly commentLimit?: { readonly table: number; readonly column: number };
  /** 서로 달라야 하는 이름의 묶음. 어느 묶음에도 없는 종류의 이름은 이 방언이 쓰지 않는다. */
  readonly nameGroups: readonly { readonly within: 'schema' | 'table'; readonly kinds: readonly DdlNameKind[] }[];
  /** 두 이름이 이 DBMS에서 같은 이름인지 견주는 열쇠. */
  nameKey(name: string): string;
  /** 인용해도 쓸 수 없는 이름이면 그 이유(FR-06의 표), 아니면 undefined. */
  identifierProblem(name: string, kind: 'schema' | 'column' | DdlNameKind): string | undefined;
  /** 논리 타입 하나를 이 DBMS의 글자로. 매개변수는 FR-04가 거른 것만 온다. */
  mapType(type: DataType): DdlTypeMapping;
  /** 이주된 속성의 컬럼에 **낼** 날것 타입(부록 B). identity는 "자동 증가로 보이는데 그대로 뒀다". */
  foreignKeyType(text: string): { text: string; identity?: true };
  /** FK 두 쪽을 **견줄** 때 날것 타입을 바꿔 놓는 꼴(부록 B). 부모 쪽에도 부른다. */
  comparableType(text: string): string;
  /** 참조 동작의 글자. 이 DBMS가 하지 못하면 undefined, 하되 뜻이 줄면 note. */
  referentialAction(action: ReferentialAction, on: 'delete' | 'update', selfReference: boolean): { text: string; note?: string } | undefined;
  /** 테이블 하나의 문장들: CREATE TABLE과 그 테이블의 인덱스·주석. 끝의 ;와 줄바꿈 없이. 하나 이상. */
  createTable(table: DdlTable): string[];
  /** FK 하나의 문장들. 끝의 ;와 줄바꿈 없이. 하나 이상. */
  addForeignKey(foreignKey: DdlForeignKey): string[];
}
type DdlNameKind = 'table' | 'primaryKey' | 'uniqueKey' | 'index' | 'foreignKey';
type DdlTypeMapping =
  | { text: string; keyable?: false; note?: string }  // keyable: false는 키·인덱스에 쓸 수 없는 타입, note는 type-approximated의 문구
  | { unsupported: string };                          // unsupported-type의 이유

interface DdlTable {
  schema?: string; name: string; comment: string;
  columns: DdlColumn[];           // 속성 순서
  primaryKey?: DdlKey; uniqueKeys: DdlKey[]; indexes: DdlKey[];  // 키 목록의 순서
}
interface DdlColumn {
  name: string;
  type: string;                   // DDL에 들어갈 글
  mapped?: DataType;              // 아는 타입일 때만. 날것이면 없다
  notNull: boolean;
  default?: { kind: 'string'; value: string } | { kind: 'number'; text: string } | { kind: 'boolean'; value: boolean } | { kind: 'expression'; text: string };
  comment: string;
}
interface DdlKey { name: string; columns: string[] }
interface DdlForeignKey {
  table: { schema?: string; name: string }; name: string; columns: string[];
  references: { schema?: string; name: string }; referencedColumns: string[];
  onDelete?: string; onUpdate?: string;   // referentialAction이 준 글자
}
```

| 맡는 쪽 | 정하는 것 |
| --- | --- |
| 공통 생성기 | 무엇이 테이블·컬럼·키·FK인가(`scope`, `linked`), 이름(물리명, 없을 때의 규칙), 컬럼·제약·테이블·FK의 순서, 타입의 우선순위와 매개변수 거르기, 이주된 속성에 `foreignKeyType`을 쓰는 것, FK 두 쪽의 타입을 견주는 것, NULL 여부, 기본값과 주석의 출처, 리터럴 기본값이 타입에 맞는지, 이름의 겹침·길이·글자 검사를 **하는 것**, 모든 문제의 문구, 머리말, 문장 끝의 `;`, 줄바꿈과 빈 줄 |
| 방언 | 논리 타입의 글자와 한도, 식별자의 인용, 글 리터럴의 이스케이프, 주석의 문법, 인덱스의 문법, 기본값을 적는 법, 참조 동작의 글자와 지원 여부, 식별자와 주석의 한도, 쓸 수 없는 이름, 어떤 이름들이 한 이름 공간이고 어떻게 견주는가, 이주된 컬럼의 날것 타입과 견주는 꼴 |

- 이름은 인용하지 않은 날것으로 건네고 방언이 인용한다. 방언은 받은 순서를 바꾸지 않는다.
- **문장의 순서는 공통이 정한다**(결정 11). FK를 뒤에 더할 수 없는 DBMS(SQLite)는 이 인터페이스로 만들 수 없다(8장).
- **세 번째 방언을 더하는 법**: `DdlDialect`를 지키는 객체를 만들어 `exportDdl`에 준다. 모델에 그 `id`의 `physical.types`·`physicalTypes`가 있으면 그대로 쓰인다. 코어의 파일은 바뀌지 않는다. CLI의 `--dialect`에 이름을 더하는 것은 CLI의 한 줄이다.
- **그것을 보이는 테스트**(AC-03): `packages/cli/src`의 테스트가 `@erdmaker/core`, `@erdmaker/core/node`(예제를 읽는 어댑터), Node 내장 모듈에서만 가져와 장난감 방언을 만드는 함수(`id: 'toy'`, 대괄호 인용, 자기 타입 글자와 문장 모양, 한도는 인자)를 그 파일 안에 정의하고, 한도 64 `characters`인 것으로 예제를 내보내고 한도 10인 것으로 거부를 본다. 코어의 소스에 `toy`라는 글이 없다.
- **방언의 잘못**(결정 41). 아래는 모두 `internal` 오류 하나와 `text: ''`가 되고 예외가 밖으로 나가지 않는다. `<멤버>`는 인터페이스에 적힌 순서로 처음 걸린 것이다.

  | 경우 | `message` |
  | --- | --- |
  | 시작할 때: `id`가 `dbms` 패턴의 글이 아니다. `identifierLimit`가 `max`(1 이상의 안전한 정수)와 `unit`(둘 중 하나)을 가진 객체가 아니다. `commentLimit`가 있는데 두 수가 1 이상의 안전한 정수가 아니다. `nameGroups`가 위 모양의 배열이 아니다. 여덟 함수 가운데 함수가 아닌 것이 있다 | `DDL export failed: the dialect is malformed (<멤버>)` |
  | 함수가 던졌다(무엇을 던졌든) | `DDL export failed: <함수 이름> threw` |
  | 함수가 선언한 모양이 아닌 것을 돌려줬다(`nameKey`는 글, `identifierProblem`은 글이나 `undefined`, `mapType`은 `text`가 비지 않은 글인 객체(`note`가 있으면 글이고 `keyable`이 있으면 `false`다)나 `unsupported`가 글인 객체, `foreignKeyType`은 `text`가 비지 않은 글인 객체(`identity`가 있으면 `true`다), `comparableType`은 글, `referentialAction`은 `text`가 비지 않은 글인 객체(`note`가 있으면 글이다)나 `undefined`, 두 문장 함수는 비지 않은 글들의 비지 않은 배열) | `DDL export failed: <함수 이름> returned an unexpected value` |

### FR-03 무엇을 내보내는가

- **범위**: 엔터티의 범위는 `scope`, 없으면 `both`다. 속성의 범위는 속성의 `scope`, 없으면 엔터티의 것이다. 키·관계·서브타입의 범위는 `scope`, 없으면 `both`다. **범위가 `logical`인 것은 내보내지 않는다.** `physical`과 `both`는 같게 다룬다.
- **테이블**: 범위가 `logical`이 아닌 엔터티마다 하나. 엔터티의 스키마는 `physical.schema`이고 없는 것과 `""`는 같다(`R11`과 같다).
- **참조만 되는 테이블**: 스키마가 `model.yaml`의 `schemas`에서 `role: linked`인 엔터티. `CREATE TABLE`, 인덱스, 주석을 내지 않고 `counts`에 세지 않는다. **그 엔터티에서 읽는 것은 낸 FK가 참조하는 것뿐이다**: 스키마 이름, 테이블명, 참조되는 키와 그 속성의 `scope`(FR-07의 `foreign-key-not-physical`), 참조되는 키의 컬럼명과 그 타입(FR-07의 타입 견주기에만. 날것이면 `comparableType`에 준다). 그 컬럼의 논리 타입을 `mapType`에 준 결과는 견주기에만 쓰고 문제를 내지 않는다. `unsupported`이면 그 쌍의 견주기를 건너뛴다. 그 컬럼들의 `default`, `nullable`, 주석은 읽지 않는다. 그 이름들에는 `physical-name-missing`, `identifier-too-long`, `identifier-not-allowed`, `unencodable-text`가 적용되고, 그 밖의 검사(`no-type`, `unsupported-type`, `type-approximated`, `type-parameter-ignored`, `no-columns`, `key-column`, `key-type`, `nullable-primary-key`, `default-type`, `duplicate-name`, `ambiguous-schema`, 주석의 길이, 타입 글자의 `unencodable-text`)는 적용되지 않는다. 어느 FK도 참조하지 않는 `linked` 엔터티는 아무것도 읽지 않는다.
- **이름**: 테이블명은 `physical.name`, 없으면 엔터티 `id`. 컬럼명은 속성의 `physical.name`, 없으면 속성 `id`. 없어서 `id`를 쓴 객체마다 경고 `physical-name-missing`이다. ID는 글자를 바꾸지 않고 쓴다.
- **컬럼**: 범위가 `logical`이 아닌 속성마다 하나, 속성 순서로. 컬럼이 하나도 없는 테이블은 오류 `no-columns`다(PostgreSQL은 컬럼 없는 테이블을 받지만 MySQL은 받지 않는다. 방언과 상관없이 같은 답을 내려는 내보내기의 정책이다).
- **테이블의 순서**: 스키마 이름(없는 것이 먼저), 테이블명, 엔터티 ID 순. 모두 코드 단위 순이다(`compare.ts`의 `compareCodeUnits`. 예제에서 `ORDERS`가 `ORDER_ITEM`보다 앞이다).
- 주제영역, 배치, 단어와 용어, `definition`, `note`, `ext`, `nameSource`, `term`, `validValues`, 카디널리티, 동사구는 DDL에 영향을 주지 않는다.

### FR-04 타입

- 시작할 때 사전 색인을 **한 번** 얻고(`indexOf(model)`) 컬럼마다 `resolveWith(index, attribute, dialect.id)`로 푼다(결정 40). 공개 `resolveType`과 답이 같다. 색인의 도메인 항목(`IndexedDomain`)은 그대로 두고, 색인(`DictionaryIndex`)에 맵 `domainSources`를 따로 더한다: 도메인 id → `{ default?, file, index }`(그 도메인의 `default`, 사전 파일, `domains` 목록 안의 자리. `ReadonlyMap`). 도메인 항목과 같은 반복에서 읽고 id마다 첫 것이다. FR-05가 쓴다. `default`를 읽는 법은 형식의 `defaultValue`이고 아니면 없는 것이다. 색인의 다른 필드와 F05의 칸 수는 그대로다.

  | `kind` | 타입 글자 |
  | --- | --- |
  | `physical`(날것) | 속성에 `migratedFrom`이 있으면 `dialect.foreignKeyType(text).text`, 없으면 `text` 그대로. 그 밖에는 고치지 않는다(글자의 검사는 `unencodable-text`뿐이다. FR-05) |
  | `logical` | 아래의 거르기를 거친 타입을 `dialect.mapType`에 준 결과의 `text`(아는 타입) |
  | `none` | 없다. 오류 `no-type` |

- **이주된 속성의 날것 타입**(결정 34): `foreignKeyType`이 바꾼 것은 조용히 쓴다(부록 B의 표가 내장 방언의 전부다). `identity: true`가 오면 글자는 그대로 쓰고 경고 `identity-on-foreign-key`다. **낼 타입을 바꾸는 것은 이 함수뿐이고 이주되지 않은 속성(값이 생기는 곳)의 타입에는 부르지 않는다.** FK 두 쪽을 견줄 때 쓰는 `comparableType`은 다른 함수이고 낼 글을 바꾸지 않는다(FR-07).
- **매개변수 거르기**(공통): `length`는 `string`·`binary`에만, `precision`은 `decimal`·`float`·`time`·`datetime`에만, `scale`은 `decimal`에만 뜻이 있다. 그 밖의 자리에 적힌 매개변수는 버리고 매개변수마다 경고 `type-parameter-ignored`다(`length`, `precision`, `scale` 순).
- **`mapType`의 결과**: `{ unsupported }`이면 오류 `unsupported-type`(이유는 하나. 차례는 부록 A). `note`가 있으면 경고 `type-approximated`. `keyable: false`인 타입의 컬럼이 범위가 `logical`이 아닌 키에 들어 있으면 그 (키, 속성)마다 오류 `key-type`이다(날것 타입은 보지 않는다).
- 내장 방언의 표는 **부록 A**다. 형식에 없는 것(시간대가 있는 시각, 자동 증가, 열거형, 부호 없는 정수)은 `physical.types`에 그 DBMS의 글자를 적는다: `timestamptz`, `bigserial`, `bigint AUTO_INCREMENT`. 글자 뒤에 `NOT NULL`, 기본값, 주석이 붙어도 두 DBMS가 받는다(2장에서 확인).

### FR-05 NULL 여부, 기본값, 주석

- **NULL 여부**: `nullable: false`인 속성, 그리고 범위가 `logical`이 아닌 PK에 든 속성의 컬럼이 `NOT NULL`이다. 뒤의 경우에 `nullable`이 `false`가 아니면(없는 것은 `true`다) 그 속성마다 경고 `nullable-primary-key`다. 낸 컬럼만 본다: PK에 든 `logical` 속성은 컬럼이 아니고 `key-column` 오류뿐이다. NULL을 허용하는 컬럼에는 아무것도 적지 않는다.
- **기본값의 출처**: 속성에 `default`가 있으면 그것. 없고 속성에 `domain`이 있으면 색인의 `domainSources`에 있는 그 도메인의 `default`(날것 타입으로 덮은 속성에도 적용된다). 둘 다 없으면 없다. 이주된 속성도 자기에게 적힌 것과 자기 도메인으로 정한다.
- **기본값의 모양**(값의 YAML 타입으로 정한다). 적는 법은 FR-09다. 형식의 `default`에 `null`은 없다(`defaultValue`가 글, 수, 불리언, 식뿐이다).

  | 값 | `DdlColumn.default` |
  | --- | --- |
  | `{ expression: e }` | `{ kind: 'expression', text: e }` |
  | 글 | `{ kind: 'string', value }` |
  | 수 | `{ kind: 'number', text: String(값) }`. `-0`은 `0`이다. 형식의 수는 유한하고 정수는 안전한 정수다(`validate/json-value.ts`의 `isJsonNumber`) |
  | `true`, `false` | `{ kind: 'boolean', value }` |

- **리터럴과 아는 타입**(결정 42). 컬럼의 타입이 **아는 타입**이고 기본값이 식이 아니면 `mapped.base`와 값의 종류를 이 표로 본다. `×`이면 오류 `default-type`이다. 날것 타입의 컬럼과 식 기본값은 보지 않는다. 글의 내용(`date`에 `'x'`, `uuid`에 `'x'`)과 수의 크기·자릿수(`decimal(3,1)`에 `1000`)도 보지 않는다(8장).

  | 값의 종류 | `boolean` | `integer` | `decimal`, `float` | `string`, `date`, `time`, `datetime`, `uuid`, `json`, `binary` |
  | --- | --- | --- | --- | --- |
  | 불리언 | 된다 | × | × | × |
  | 수 | × | 정수(`Number.isInteger`)면 된다. 아니면 × | 된다 | × |
  | 글 | × | × | × | 된다 |

  컨테이너에서 본 것: `integer DEFAULT TRUE`, `numeric DEFAULT FALSE`, `boolean DEFAULT 1`, `date DEFAULT 1`, `json DEFAULT 1`·`TRUE`는 PostgreSQL이 거부하고 MySQL은 받는다(`json`은 행을 넣을 때 실패한다). `varchar DEFAULT TRUE`는 PostgreSQL에서 `true`, MySQL에서 `1`이 된다. `integer DEFAULT 1.5`는 둘 다 `2`가 된다. `integer DEFAULT 'x'`와 `numeric DEFAULT 'x'`는 둘 다, `boolean DEFAULT 'yes'`는 MySQL이 거부한다. 수 타입의 `'5'`와 `varchar DEFAULT 1`은 둘 다 받지만 표는 종류가 맞는 것만 받는다(모델에서 수나 글로 고쳐 적으면 된다).
- **물려받은 것의 문제**(결정 43). 도메인에서 온 기본값의 `default-type`·`unencodable-text`와 도메인에서 온 날것 타입(`physicalTypes[<d>]`)의 `unencodable-text`는 **그 도메인에 한 번** 알린다: `file`은 그 도메인의 사전 파일, `path`는 `/domains/<i>/default`(식의 `unencodable-text`는 `/domains/<i>/default/expression`)나 `/domains/<i>/physicalTypes/<d>`, 문구의 `<객체>`는 `domain "<id>"`다. **낸 컬럼 가운데 그 값을 쓰는 것이 하나라도 있을 때만** 읽는다: 도메인의 `default`는 자기 `default`가 없는 속성이, `physicalTypes[<d>]`는 자기 `physical.types[<d>]`가 없는 속성이 쓴다. `logical` 속성과 참조만 되는 테이블의 속성만 쓰는 도메인은 읽지 않는다. `unencodable-text`는 쓰는 낸 컬럼이 하나라도 있으면 본다. **도메인의 `default-type`은 그 `default`를 쓰는 낸 컬럼 가운데 아는 타입인 것이 하나라도 있을 때만 본다**(그 컬럼의 타입이 도메인의 논리 타입이다). 그때 도메인의 `default`와 도메인의 `type`으로 본다. 쓰는 낸 컬럼이 모두 날것 타입이면(도메인의 `physicalTypes[<d>]`나 속성 자신의 `physical.types[<d>]`) 보지 않는다. 그래서 `{ type: integer, physicalTypes: { postgresql: bigint }, default: true }`인 도메인은 `mysql`에서 오류이고 `postgresql`에서는 문제가 없다. 사전 파일과 목록 안의 자리는 색인의 `domainSources`가 싣는다(FR-04).
- **주석**: 테이블의 주석은 엔터티의 `name`, 컬럼의 주석은 속성의 `name`이다. 낸 테이블과 컬럼마다 하나씩 있다. 키, 인덱스, FK에는 없다. `commentLimit`가 있고 `name`의 코드 포인트 수가 그것을 넘으면 오류 `comment-too-long`이다(내장 방언에서는 `mysql`만: 테이블 2,048, 컬럼 1,024. 한글 1,024자가 통과하고 1,025자가 거부되는 것, 2,048과 2,049를 확인했다).
- **쓸 수 없는 글자**: DDL에 들어가는 글(스키마 이름, 테이블명, 컬럼명, 키·FK의 적힌 이름, 날것 타입, 기본값의 글과 식, 주석)에 U+0000이나 짝 없는 서로게이트가 있으면 **그 필드마다** 오류 `unencodable-text`다(한 속성의 `name`과 `default`가 둘 다 그러면 둘. 도메인에서 온 것은 위의 규칙대로 도메인에 한 번). 식 기본값(`{ expression: e }`)의 필드는 `default/expression`이고 `path`는 `/attributes/<i>/default/expression`이다. 그 밖의 글자는 모두 보존한다(FR-09의 표).

### FR-06 키, 인덱스, 이름

- 범위가 `logical`이 아닌 키마다: `primary`는 `primaryKey`, `alternate`는 `uniqueKeys`, `inversion`은 `indexes`에 키 목록의 순서로 든다. 컬럼은 키의 `attributes` 순서다. 그 속성 가운데 범위가 `logical`인 것이 있으면 속성마다 오류 `key-column`이다.
- **만든 이름**: 키는 `physical.name`, 없으면 `<테이블명>_<키 ID>`. FK는 관계의 `physical.name`, 없으면 `<자식 테이블명>_<링크 ID>`(서브타입 멤버는 언제나 만든 이름이다). 스키마는 붙이지 않고 글자를 바꾸지 않는다: `ORDERS_pk`, `ORDERS_order_ships_to`. 키의 `name`(논리 쪽 이름)은 쓰지 않는다.
- **이름마다 보는 것**. 대상은 스키마 이름, 테이블명, 컬럼명, 그리고 방언의 `nameGroups`에 든 종류의 키·FK 이름이다(만든 이름 포함).
  1. **길이**: `identifierLimit`를 넘으면 오류 `identifier-too-long`.
  2. **글자**: `identifierProblem`이 이유를 주면 오류 `identifier-not-allowed`.
  3. **겹침**: `nameKey`가 같으면 같은 이름이다. (가) 한 테이블 안의 컬럼명은 서로 달라야 한다. (나) `nameGroups`의 묶음마다 그 `within` 안에서 `kinds`에 든 종류의 이름은 서로 달라야 한다. `schema`는 `nameKey`가 같은 스키마 이름의 테이블들이고 **스키마가 적히지 않은 테이블들은 그들끼리 한 이름 공간이다**. FK는 자식 테이블에 속한다. 이름을 가진 객체(테이블, 키, FK)를 **글에 나오는 순서**로 훑는다: 테이블 순서(FR-03)로 테이블마다 테이블명, PK, `alternate`들, `inversion`들(목록 순서), 그 뒤에 FK들(FR-07의 순서). 객체마다 자기가 든 묶음을 모두 보고, 어느 묶음에서든 `nameKey`가 같은 앞선 객체가 있으면 오류 `duplicate-name` **하나**다(여러 묶음에서 겹쳐도 하나). 문구가 말하는 상대는 그 앞선 객체들 가운데 **글에서 가장 먼저 나오는 것**이다(묶음의 순서와 상관없다). MySQL에서 테이블 `B`에 인덱스 `f`가 있고 `A`와 `B`의 FK가 둘 다 `f`이면, `B`의 FK에 오류 하나이고 상대는 `B`의 인덱스다(테이블이 FK보다 먼저 나온다). 컬럼(가)은 테이블마다 속성 순서로 따로 훑고 둘째부터 속성마다 하나다.
  4. **스키마의 모호함**(결정 38): `within`이 `schema`인 묶음마다, 스키마가 적히지 않은 테이블에 속한 그 `kinds`의 이름(테이블명, 그 키나 FK의 이름)이 스키마가 적힌 테이블에 속한 그 `kinds`의 이름과 `nameKey`로 같으면, **스키마 없는 쪽 객체**에 경고 `ambiguous-schema` 하나다(객체마다 하나. 상대는 글에서 가장 먼저 나오는 것). PostgreSQL에서 스키마 없는 테이블 `T`의 PK 이름이 `X`이고 `public.X`라는 테이블이 있으면 그 PK에 경고다(PK의 인덱스가 테이블과 한 이름 공간이다).
- **내장 방언의 값**(모두 2장의 컨테이너에서 확인했다. 길이는 ASCII와 한글 둘 다로).

  | | `postgresql` | `mysql` |
  | --- | --- | --- |
  | `identifierLimit` | 63 `bytes`(한글 21자 통과, 22자는 서버가 잘라 만든다) | 64 `characters`(한글 64자 통과, 65자 거부) |
  | `nameKey` | 글자 그대로 | `A`~`Z`를 `a`~`z`로 |
  | `nameGroups` | `schema`: `table`, `primaryKey`, `uniqueKey`, `index`. `table`: `primaryKey`, `uniqueKey`, `foreignKey` | `schema`: `table`. `schema`: `foreignKey`. `table`: `uniqueKey`, `index`, `foreignKey`. PK의 이름은 쓰지 않는다 |
  | `identifierProblem` | 컬럼명이 `tableoid`, `xmin`, `cmin`, `xmax`, `cmax`, `ctid` 가운데 하나(글자 그대로. `CTID`는 된다): `is a system column name` | 어느 종류든 U+FFFF보다 큰 코드 포인트가 있다: `has a character outside the Basic Multilingual Plane`. 스키마·테이블·컬럼 이름이 U+0020으로 끝난다: `ends with a space`. `uniqueKey`·`index`·`foreignKey`의 이름이 ASCII 대소문자를 접어 `primary`다: `is reserved for the primary key` |

- MySQL에서 FK 이름이 그 테이블의 인덱스 이름 공간에 드는 이유: 받칠 인덱스가 없으면 서버가 FK 이름으로 인덱스를 만든다(다른 컬럼의 `INDEX f`와 FK `f`는 `Duplicate key name`). 같은 이름의 인덱스가 바로 그 FK의 컬럼을 받치는 경우는 서버가 받지만 내보내기는 그것도 겹침으로 본다(8장).

### FR-07 FK와 참조 동작

- **FK가 되는 링크**: 범위가 `logical`이 아닌 관계 가운데 `kind`가 `many-to-many`가 아닌 것, 범위가 `logical`이 아닌 서브타입의 멤버(부모는 `supertype`, 자식은 멤버의 `entity`). 검증을 통과했으므로 부모와 자식이 있고 둘 다 범위가 `logical`이 아니다(`R02`, `R08`). **자식이 참조만 되는 테이블이면 그 링크는 FK를 내지 않고 이 절의 검사도 받지 않는다**(결정 18).
- **참조되는 키**: `parentKey`가 있으면 그 키, 없으면 부모의 PK다(`R04`). 그 키의 범위가 `logical`이면 오류 `foreign-key-not-physical`이 링크에 하나이고, 그 링크에서는 아래의 쌍마다의 `foreign-key-not-physical`도, 그 링크의 타입 견주기(`foreign-key-type`)와 `set-null-not-null`도 내지 않는다(키의 속성이 함께 `logical`이어도 하나다. 낼 FK가 없으므로 그 FK의 검사도 없다).
- **컬럼**: 키의 속성 순서로, 부모 속성 `a`마다 자식에서 `migratedFrom`에 `{ relationship: <링크 ID>, attribute: a }`를 가진 속성 하나(`R04`). 부모 속성이나 자식 속성의 범위가 `logical`이면 그 쌍마다 오류 `foreign-key-not-physical`이다. 자식 속성은 엔터티마다 (링크, 부모 속성) → 속성의 맵으로 한 번에 찾는다.
- **타입 견주기**(결정 33). 컬럼의 쌍마다 두 쪽의 타입 글자를 본다(둘 다 풀린 때만. 타입이 없는 쪽이나 `mapType`이 `unsupported`를 준 쪽이 있으면 건너뛴다).
  - 둘 다 아는 타입이면 볼 것이 없다: `R06`이 두 속성의 `domain`이나 `type`이 같다고 보장하고 같은 방언의 `mapType`이 같은 글자를 낸다.
  - 한쪽이라도 날것이면 두 글자를 **견주는 꼴**로 바꿔 견준다: 날것은 `dialect.comparableType(풀린 글자)`(이주되지 않은 부모와 참조만 되는 부모에도 부른다), 아는 타입은 그대로. 그다음 부록 B의 공백 글자가 이어진 것을 공백 하나로 줄이고 앞뒤를 떼고 `A`~`Z`를 `a`~`z`로. 다르면 그 쌍마다 경고 `foreign-key-type`이고 **문구는 두 쪽의 견주는 꼴을 적는다**(공백을 줄이고 소문자로 접은 **뒤**의 글이다. 날것 `BIGINT  Unsigned`는 `bigint unsigned`로 적힌다). 부모의 날것이 `" BIGSERIAL "`, 자식의 날것이 `int8`이면 PostgreSQL에서 `bigint`와 `int8`이라 경고다: `relationship "r": column "pid" of entity "c" has the type "int8", but the referenced column "id" of entity "p" has "bigint"; the export cannot tell whether postgresql accepts this`. 부모와 자식이 둘 다 `bigserial`이면 둘 다 `bigint`라 경고가 없다. 예제의 `address.cust_no`에 `physical.types: { mysql: int }`를 적으면 부모의 `bigint`와 달라 경고이고 MySQL은 그 FK를 거부한다. 같은 타입의 다른 철자(`int4`와 `integer`)도 경고가 된다.
- **참조 동작**: `referentialIntegrity.parentDelete`가 `onDelete`, `parentUpdate`가 `onUpdate`다. `dialect.referentialAction(값, 'delete'|'update', 부모와 자식이 같은 엔터티인가)`를 부른다. `undefined`면 오류 `unsupported-action`, `note`가 있으면 경고 `referential-action-limited`. 키가 없으면 절을 내지 않는다(DBMS의 기본, `NO ACTION`). `none`은 `NO ACTION`을 **적는다**. 서브타입 멤버의 FK에는 동작이 없다.

  | 형식의 값 | `postgresql` | `mysql` |
  | --- | --- | --- |
  | `cascade` | `CASCADE` | `CASCADE`. 자기 참조의 `update`이면 `note`: `mysql refuses the update instead of cascading it on a self-referencing foreign key` |
  | `restrict` | `RESTRICT` | `RESTRICT` |
  | `set-null` | `SET NULL` | `SET NULL`. 자기 참조의 `update`이면 `note`: `mysql refuses the update instead of setting NULL on a self-referencing foreign key` |
  | `set-default` | `SET DEFAULT` | `undefined`. 8.4.13은 문장을 받지만 동작하지 않는다(2장) |
  | `none` | `NO ACTION` | `NO ACTION` |

  자기 참조의 두 `note`는 컨테이너에서 확인했다(갱신이 오류 1451로 거부된다. 삭제의 `CASCADE`는 동작한다. PostgreSQL은 자기 참조의 갱신도 연쇄한다). 고리를 도는 연쇄와 MySQL의 연쇄 깊이 한도는 보지 않는다(8장).
- `parentDelete`나 `parentUpdate`가 `set-null`인데 FK 컬럼 가운데 `NOT NULL`인 것(FR-05. PK라서 NOT NULL인 것 포함)이 있으면 **그 (동작, 컬럼)마다** 오류 `set-null-not-null`이다.
- `parentInsert`, `childInsert`, `childUpdate`, `childDelete` 가운데 적힌 것이 있으면 그 관계에 경고 `referential-action-not-expressed` 하나다.
- **다대다**: 범위가 `logical`인 다대다는 보지 않는다. 아니면 세 가지를 차례로 보고 처음 어긴 것 하나로 오류 `many-to-many-unresolved`다: `resolvedBy`가 있다. 그 엔터티의 범위가 `logical`이 아니다. 범위가 `logical`이 아니고 다대다가 아닌 관계 가운데 자식이 그 엔터티이고 부모가 다대다의 `parent`인 것과 `child`인 것이 있다(두 끝이 같은 엔터티면 서로 다른 관계 둘). 그 엔터티가 참조만 되는 테이블이어도 된다(결정 39): 그 관계들은 FK를 내지 않지만 조건에는 센다.
- **FK의 순서**: 자식의 스키마 이름(없는 것이 먼저), 자식 테이블명, FK 이름, 링크 ID. 코드 단위 순이다.

### FR-08 내보낼 때의 문제

표가 전부다. 오류가 하나라도 있으면 `text`는 `''`이고 오류가 여럿이면 모두 알린다(`invalid-model`과 `internal`은 그것 하나만). "수"는 그 조건에서 문제가 몇 개 나는가다. `<e>`는 엔터티 ID, `<a>`는 속성 ID, `<k>`는 키 ID, `<r>`은 링크 ID, `<d>`는 `dialect.id`다. `<객체>`는 `entity "<e>"`, `attribute "<a>" of entity "<e>"`, `key "<k>" of entity "<e>"`, `relationship "<r>"`, `subtype member "<r>"`, `domain "<id>"`(FR-05의 물려받은 것) 가운데 하나이고 `<링크>`는 그 가운데 관계와 멤버다. 링크의 `file`은 관계 파일이나 서브타입 파일(`path`가 `/members/<i>`로 시작한다)이다. `"<…>"` 안의 이름과 타입 글자는 F05 부록 B처럼 코드 포인트 50개까지이고 넘으면 `…`가 붙는다.

| 조건 | `code` | 심각도 | 수 | `file`, `path` | `message` |
| --- | --- | --- | --- | --- | --- |
| `model.manifest`가 없다 | `invalid-model` | 오류 | 1 | `joinPath(model.dir, 'model.yaml')`, `""` | `the model has no model.yaml; DDL is not exported` |
| `validateModel`의 오류가 `<n>`개 | `invalid-model` | 오류 | 1 | 같다(매니페스트가 있으면 그 파일과 같은 값이다), `""` | `the model has <n> validation error(s); DDL is not exported` |
| 방언의 잘못(FR-02) | `internal` | 오류 | 1 | 같다(매니페스트가 없어도 이 값이다), `""` | FR-02의 표 |
| 타입이 없다 | `no-type` | 오류 | 속성마다 1. 그 속성의 다른 타입 문제는 없다 | 엔터티 파일, `/attributes/<i>` | `attribute "<a>" of entity "<e>": no type; give it a domain or a type` |
| `mapType`이 `{ unsupported: <이유> }` | `unsupported-type` | 오류 | 속성마다 1 | `/attributes/<i>/domain`(도메인의 타입) 또는 `/attributes/<i>/type` | `attribute "<a>" of entity "<e>": <d> cannot express <타입>: <이유>`. `<타입>`은 `string(length 70000)`, `decimal(precision 70, scale 80)`, `json`처럼 `base`와 거른 매개변수 |
| `mapType`이 `note`를 줬다 | `type-approximated` | 경고 | 속성마다 1 | 같다 | `attribute "<a>" of entity "<e>": <note>` |
| 그 `base`에 뜻이 없는 매개변수 | `type-parameter-ignored` | 경고 | 매개변수마다 1 | 같다 | `attribute "<a>" of entity "<e>": <length\|precision\|scale> does not apply to <base>; ignored` |
| 리터럴 기본값이 아는 타입에 맞지 않는다(FR-05의 표) | `default-type` | 오류 | 속성마다 1. 도메인의 것은 도메인마다 1(그 값을 쓰는 낸 컬럼 가운데 아는 타입인 것이 있을 때만) | `/attributes/<i>/default` 또는 사전 파일의 `/domains/<i>/default` | `<객체>: a <boolean\|number\|string> default does not fit the type <base>`. 정수가 아닌 수와 `integer`는 `<객체>: the default <수의 글자> is not an integer, but the type is integer` |
| 이주된 속성의 날것 타입에 `foreignKeyType`이 `identity`를 줬다 | `identity-on-foreign-key` | 경고 | 속성마다 1 | `/attributes/<i>` | `attribute "<a>" of entity "<e>": the type "<글자>" generates values, but this column takes its value from the parent; it is exported as written` |
| PK에 든 낸 컬럼의 속성이 NULL을 허용한다(F04에서) | `nullable-primary-key` | 경고 | 속성마다 1 | `/attributes/<i>` | `attribute "<a>" of entity "<e>": in the primary key but allows NULL; exported as NOT NULL` |
| 엔터티·속성에 `physical.name`이 없다(물리명 없는 롤네임 포함. ID끼리는 겹치지 않는다. 다른 물리명과 겹치면 `duplicate-name`이다) | `physical-name-missing` | 경고 | 객체마다 1 | 엔터티 파일, `""` 또는 `/attributes/<i>` | `<객체>: no physical name; exported as "<id>"` |
| 컬럼이 없는 테이블 | `no-columns` | 오류 | 엔터티마다 1 | 엔터티 파일, `""` | `entity "<e>": no physical attributes; the export does not write a table without columns` |
| 한 테이블에 같은 컬럼명(F04에서) | `duplicate-name` | 오류 | 둘째부터 속성마다 1 | `/attributes/<i>` | `attribute "<a>" of entity "<e>": column name "<n>" is already used by attribute "<첫째>"` |
| 한 이름 공간에 같은 이름(테이블, 키, FK) | `duplicate-name` | 오류 | 뒤의 객체마다 1(여러 묶음에서 겹쳐도. 상대는 글에서 가장 먼저 나오는 것) | 엔터티는 `""`, 키는 `/keys/<i>`, 링크는 그 `path` | `<객체>: name "<n>" is already used by <첫째 객체>` |
| 스키마 단위의 이름이 스키마 없는 쪽과 있는 쪽에 함께 있다 | `ambiguous-schema` | 경고 | 스키마 없는 쪽 객체마다 1 | 엔터티는 `""`, 키는 `/keys/<i>`, 링크는 그 `path` | `<객체>: name "<n>" is also used by <상대 객체> in schema "<s>"; they clash if "<s>" is the default schema of the connection` |
| 이름이 한도를 넘는다 | `identifier-too-long` | 오류 | 이름마다 1. 스키마 이름은 그것을 적은 엔터티의 필드마다 1(`unencodable-text`와 같다) | 그 객체. 스키마 이름은 `/physical/schema` | `<객체>: name "<n>" is <길이> <bytes\|characters> long; <d> allows <max>`. 만든 이름이면 뒤에: 키와 관계는 `; it is made of the table name and the id: give it a physical name`, 서브타입 멤버는 `; it is made of the table name and the member id, and a member has no physical name` |
| 쓸 수 없는 이름 | `identifier-not-allowed` | 오류 | 이름마다 1. 스키마 이름은 엔터티의 필드마다 1 | 같다 | `<객체>: <d> does not allow the name "<n>": it <이유>` |
| 주석이 한도를 넘는다 | `comment-too-long` | 오류 | 객체마다 1 | 엔터티는 `/name`, 속성은 `/attributes/<i>/name` | `<객체>: the name is <길이> characters long; <d> allows a comment of <max>` |
| U+0000이나 짝 없는 서로게이트 | `unencodable-text` | 오류 | 필드마다 1. 도메인의 것은 도메인의 필드마다 1 | 그 필드의 경로(`/physical/name`, `/attributes/<i>/default`, 사전 파일의 `/domains/<i>/default` 등. 식 기본값은 `/attributes/<i>/default/expression`, `/domains/<i>/default/expression`) | `<객체>: <필드> holds a character that cannot be written to DDL`. `<필드>`는 `path`에서 `<객체>`까지의 앞부분(`/attributes/<i>`, `/keys/<i>`, `/domains/<i>` 등 목록의 자리를 담은 부분)을 뺀 나머지를 앞의 `/` 없이 적은 것이다: `physical/name`, `default`, `default/expression`(식 기본값), `physical/types/mysql`, 도메인이면 `default`, `default/expression`, `physicalTypes/mysql`. 목록의 자리는 `path`에만 있고 문구에는 없다(FR-10) |
| 물리 키에 `logical` 속성 | `key-column` | 오류 | (키, 속성)마다 1 | `/keys/<i>/attributes/<j>` | `key "<k>" of entity "<e>": attribute "<a>" is logical only, so the key has no column for it` |
| 키의 컬럼 타입이 `keyable: false` | `key-type` | 오류 | (키, 속성)마다 1 | 같다 | `key "<k>" of entity "<e>": <d> cannot index the type <글자> of attribute "<a>"` |
| 참조되는 부모 키가 `logical` | `foreign-key-not-physical` | 오류 | 링크마다 1(아래 두 행은 내지 않는다) | 링크 | `<링크>: key "<k>" of entity "<부모>" is logical only, so there is nothing to reference` |
| 그 키(`logical`이 아니다)의 부모 속성이 `logical`(F04에서) | `foreign-key-not-physical` | 오류 | 쌍마다 1 | 링크 | `<링크>: attribute "<부모>.<a>" is logical only, so there is no column to reference` |
| 그 쌍의 자식 속성이 `logical`(키는 `logical`이 아니다) | `foreign-key-not-physical` | 오류 | 쌍마다 1 | 링크 | `<링크>: attribute "<자식>.<x>" is logical only, so the foreign key has no column for "<부모>.<a>"` |
| FK 두 쪽의 타입 글자가 다르다(한쪽 이상이 날것) | `foreign-key-type` | 경고 | 쌍마다 1 | 엔터티 파일(자식), `/attributes/<i>` | `<링크>: column "<자식 컬럼>" of entity "<자식>" has the type "<자식의 견주는 꼴>", but the referenced column "<부모 컬럼>" of entity "<부모>" has "<부모의 견주는 꼴>"; the export cannot tell whether <d> accepts this`. 견주는 꼴은 공백을 줄이고 소문자로 접은 뒤의 글이다(FR-07) |
| `set-null`인데 FK 컬럼이 `NOT NULL`(F04에서) | `set-null-not-null` | 오류 | (동작, 컬럼)마다 1 | 관계 파일, `/referentialIntegrity/parentDelete`나 `/referentialIntegrity/parentUpdate` | `relationship "<r>": <parentDelete\|parentUpdate> is set-null, but column "<컬럼명>" of entity "<자식>" is NOT NULL` |
| 방언에 없는 참조 동작 | `unsupported-action` | 오류 | 동작마다 1 | 같다 | `relationship "<r>": <d> has no <값> action for <parentDelete\|parentUpdate>` |
| 방언이 `note`를 준 참조 동작 | `referential-action-limited` | 경고 | 동작마다 1 | 같다 | `relationship "<r>": <note>` |
| 나머지 네 키가 적혀 있다 | `referential-action-not-expressed` | 경고 | 관계마다 1 | 관계 파일, `/referentialIntegrity` | `relationship "<r>": <적힌 키들, 형식의 순서로 쉼표와 공백으로> cannot be expressed in DDL` |
| 물리 다대다에 `resolvedBy`가 없다 | `many-to-many-unresolved` | 오류 | 관계마다 1(처음 어긴 것) | 관계 파일, `""` | `relationship "<r>": a many-to-many relationship has no table of its own; name an association entity in resolvedBy or set scope: logical` |
| `resolvedBy`의 엔터티가 `logical` | 같다 | 오류 | | `/resolvedBy` | `relationship "<r>": association entity "<x>" is logical only` |
| 한 끝에서 오는 물리 관계가 없다(F04에서) | 같다 | 오류 | | `/resolvedBy` | `relationship "<r>": association entity "<x>" has no physical relationship from entity "<끝>"`(`parent` 쪽을 먼저 본다) |

**조용한 것**(문제를 내지 않는다): 범위가 `logical`인 것의 제외. `scope: physical`(`both`와 같다). 키·FK의 만든 이름. `foreignKeyType`이 바꾼 타입. `linked` 테이블과 그것이 자식인 링크의 제외. 서브타입의 구분자·완전성·배타성, `validValues`, 카디널리티. PK가 없는 테이블. `dialect.id`가 `targets`에 없는 것.

### FR-09 글의 모양

- **실행의 전제**: 글은 대상 스키마(MySQL은 데이터베이스)를 기본으로 고른 접속에서, 글에 이름이 나오는 스키마와 `linked` 테이블이 모두 이미 있을 때 처음부터 끝까지 한 번 실행하는 것이다.
- **틀**(공통). **생성기가 놓는 줄바꿈은 LF뿐이다**(CR을 만들지 않는다). 모델에서 온 글 안의 글자는 CR을 포함해 아래 표대로 보존한다. BOM이 없고 CLI는 UTF-8로 쓴다.

  ```
  -- erdmaker DDL export
  -- model: <모델 id>
  -- dialect: <dialect.id>
  <빈 줄>
  <테이블 1의 문장들>
  <빈 줄>
  <테이블 2의 문장들>
  <빈 줄>
  <FK 1의 문장들>
  …
  ```

  머리말은 세 줄이고 시각, 도구 버전, 모델의 `name`이 없다. 묶음(테이블 하나, FK 하나)의 문장마다 뒤에 `;`와 LF를 붙이고 묶음 사이에 빈 줄 하나를 둔다. 테이블도 FK도 없으면 글은 머리말 세 줄이다.
- **글자를 적는 법**(내장 방언. 표에 없는 글자는 모두 그대로다. 컨테이너에서 이름·주석·기본값에 넣어 읽어 보았다).

  | 글의 종류 | `postgresql` | `mysql` |
  | --- | --- | --- |
  | 식별자(스키마, 테이블, 컬럼, 키, FK) | `"…"`. 안의 `"`는 `""`. 역슬래시, 작은따옴표, LF, CR, 탭, 공백, 한글은 그대로 | `` `…` ``. 안의 `` ` ``는 ``` `` ```. 역슬래시, 따옴표, LF, CR, 탭, 한글은 그대로 |
  | 글 리터럴(주석, 글 기본값) | `'…'`. 안의 `'`는 `''`. 역슬래시, LF, CR, 탭은 그대로(`standard_conforming_strings = on`) | `'…'`. 안의 `\`는 `\\`, `'`는 `''`. LF, CR, 탭은 그대로(`NO_BACKSLASH_ESCAPES`가 꺼진 서버) |
  | 날것(타입 글자, 기본값의 식) | 글자를 이스케이프하지 않고 그대로 적는다. 바뀌는 것은 둘뿐이다: 이주된 속성의 타입 글자(부록 B) | 같다. 그리고 식을 감싸는 괄호(아래. 식 안의 글자는 그대로다) |
  | U+0000, 짝 없는 서로게이트 | 어느 종류에서든 오류 `unencodable-text`(FR-05) | 같다 |

- **두 내장 방언에 공통인 것**: 키워드는 대문자, 만든 타입 글자는 소문자, 들여쓰기는 공백 2칸, 목록의 구분은 `, `다. 스키마가 있는 이름은 `<스키마>.<테이블>`이고 각각 인용한다. 컬럼 줄은 `<이름> <타입>[ NOT NULL][ DEFAULT <값>]` 순이다. 기본값은 글이면 리터럴, 수면 그 글자, 불리언이면 `TRUE`·`FALSE`(MySQL도 받는다), 식이면 그 글자다. FK는 아래 모양이고 없는 절의 줄은 없다.

  ```
  ALTER TABLE <자식>
    ADD CONSTRAINT <이름> FOREIGN KEY (<컬럼들>)
    REFERENCES <부모> (<컬럼들>)
    ON DELETE <동작>
    ON UPDATE <동작>
  ```

- **방언별**.

  | | `postgresql` | `mysql` |
  | --- | --- | --- |
  | PK | `CONSTRAINT <이름> PRIMARY KEY (<컬럼들>)` | `PRIMARY KEY (<컬럼들>)` |
  | `alternate` 키 | `CONSTRAINT <이름> UNIQUE (<컬럼들>)`(`CREATE TABLE` 안) | 같다 |
  | `inversion` 키 | `CREATE TABLE` 뒤의 문장 `CREATE INDEX <이름> ON <테이블> (<컬럼들>)` | `CREATE TABLE` 안의 `INDEX <이름> (<컬럼들>)` |
  | 테이블 안의 순서 | 컬럼들, PK, `alternate`들 | 컬럼들, PK, `alternate`들, `inversion`들 |
  | 주석 | `CREATE TABLE`과 인덱스 뒤의 문장들: `COMMENT ON TABLE <테이블> IS <리터럴>`, 컬럼 순서로 `COMMENT ON COLUMN <테이블>.<컬럼> IS <리터럴>` | 컬럼 줄 끝의 ` COMMENT <리터럴>`, 닫는 괄호 뒤의 ` COMMENT = <리터럴>` |
  | 식 기본값 | `DEFAULT <식>` | `DEFAULT (<식>)`. **예외**: 컬럼이 시각 컬럼이고 식이 현재 시각의 꼴이면 `DEFAULT <식>`(아래) |
  | 글·수·불리언 기본값 | 공통대로 | 공통대로. 다만 아는 타입의 글자가 `longtext`, `longblob`, `json`인 컬럼에서는 괄호로 감싼다(`DEFAULT ('x')`) |

  **주석을 쓰지 않는 때**(2026-12-25, 검수 U-14): 논리명이 물리 이름과 같으면 그 테이블이나 컬럼의 주석을 쓰지 않는다. 주석 없는 DDL을 가져와 다시 내보낼 때 이름과 같은 주석이 생기지 않는다.

- **MySQL 식 기본값의 예외**(결정 35). **시각 컬럼**은 `mapped.base`가 `datetime`이거나, 날것 타입의 앞 공백을 뗀 글이 ASCII 대소문자를 가리지 않고 `datetime`이나 `timestamp`로 시작하는 컬럼이다. **현재 시각의 꼴**은 앞뒤 `\s`를 뗀 식이 `/^(?:(?:current_timestamp|localtime|localtimestamp)(?:\s*\(\s*[0-6]?\s*\))?|now\s*\(\s*[0-6]?\s*\))$/i`에 맞는 것이다. 둘 다이면 식을 적힌 그대로(떼지 않고) 적고, 아니면 `(`와 `)`로 감싼다. 확인한 것: `DEFAULT UUID()`와 `date`의 `DEFAULT CURRENT_DATE`는 문법 오류이고 괄호를 치면 된다. 위 꼴들은 `datetime`·`timestamp`에서 괄호 없이 되고 `varchar`·`int`·`date`에서는 괄호 없이 거부된다. 괄호는 "괄호 없는 식은 못 쓴다"는 문법 제한을 없앨 뿐이고, 식의 값이 그 컬럼의 타입에 맞는지는 여전히 DBMS가 본다(본 것: `varchar(30)`, `int`, `date` 컬럼의 `(CURRENT_TIMESTAMP)`와 `(now())`는 받아들여졌다). 이미 괄호로 싼 식을 한 번 더 싸도 된다(`((UUID()))`).
- 예제의 `ORDERS`의 전문이 **부록 C**다.

### FR-10 결정성

- 같은 방언에서 **`text`와 `counts`**는 아래 오른쪽 "내용"만의 함수다(결정 24). `issues`는 왼쪽을 바꿔도 `code`, `severity`, `message`의 여러 벌(multiset)이 같고, `file`·`path`·위치는 바뀐 파일 경로와 목록 안의 자리를 따라간다(멤버의 순서를 바꾸면 `/members/<i>`가 바뀐다).

  | `text`와 `counts`를 바꾸지 않는 것 | 정하는 것(내용) |
  | --- | --- |
  | `model.entities`·`relationships`·`subtypes`·`dictionaries` 목록 안의 항목 순서, 서브타입 `members`의 순서, 사전 파일 안의 `domains` 순서 | 엔터티의 `attributes` 순서, `keys` 순서, 키의 `attributes` 순서 |
  | 객체의 키 순서(`physical.types`, `physicalTypes` 포함) | FR-03~FR-07이 읽는 필드의 값 |
  | 항목의 `file`, `model.dir` | 모델 `id`(머리말) |
  | 주제영역, 배치, 단어, 용어, FR-03의 끝에 적은 필드 | 방언 |

- 정렬은 모두 `compareCodeUnits`다. `localeCompare`, `toLocaleUpperCase`, `Intl`, `Date`, `Math.random`, `process`를 쓰지 않는다. 맵을 훑는 순서에 결과를 맡기지 않는다.

### FR-11 CLI `erdmaker export ddl <dir> --dialect <mysql|postgresql>`

- **인자**: `export` 다음은 `ddl`이어야 한다. 그 뒤로 `<dir>` 하나와 `--dialect` 하나가 어느 순서로든 온다. `--dialect <이름>`과 `--dialect=<이름>` 둘 다 된다. 이름은 소문자 그대로 견준다. `--dialect` 바로 뒤의 토큰은 `-`로 시작해도 언제나 그 값이다(`--dialect -x`는 `Unknown dialect: -x. …`). `-`로 시작하는 `<dir>`은 `./-x`처럼 준다(`--`는 없다).
- **종료 2와 그 한 줄**(stdout은 비어 있다). 표의 `\|`는 표 안이라 그렇게 적은 것이고 실제 글자는 `|`다. 검사의 차례는 표의 위에서 아래다.

  | 경우 | stderr |
  | --- | --- |
  | 명령이 없다 | `Usage: erdmaker <validate\|check-naming> <dir> \| erdmaker export ddl <dir> --dialect <mysql\|postgresql> \| erdmaker import ddl <file> --dialect <mysql\|postgresql> --out <dir> [--no-subject-areas] \| erdmaker diff <a> [<b>]`([F07 스펙](./ddl-import.md) FR-13이 `import ddl`과 함께 바꾼 줄이다) |
  | 모르는 명령 | `Unknown command: <명령>. ` 뒤에 위의 줄 |
  | `export` 뒤가 없거나 `ddl`이 아니다. `<dir>`이 없거나 둘 이상이다. `--dialect`가 없거나 둘 이상이거나 값이 없다(`--dialect`가 마지막, `--dialect=`). `-`로 시작하는 다른 인자가 있다 | `Usage: erdmaker export ddl <dir> --dialect <mysql\|postgresql>` |
  | 모르는 방언 이름 | `Unknown dialect: <이름>. Usage: erdmaker export ddl <dir> --dialect <mysql\|postgresql>` |
  | 폴더가 아님, 읽기 실패, 모델 없음, 예기치 못한 오류 | `validate`와 같은 문구(F02 FR-11) |
  | 찾은 모델이 둘 이상 | `Several models in <dir> (<n>): <폴더 3개까지, 쉼표와 공백으로>[, …]; give one model folder`. 연 폴더 자신은 `.`로 적는다 |

- **실행**: `exportDdlProject(open(dir), '', ddlDialects[이름])`. 모델이 하나일 때:
  - **stderr**: 먼저 `validate`가 찍는 줄(프로젝트의 `P02`, 모델의 오류와 경고). 그다음 `validate`가 OK 줄을 낼 모델이면(`main.ts`의 `passedModels`) 내보내기 문제를 한 줄씩: `<file>:<line>:<column>: <message> [<code>]`, 경고는 메시지 앞에 `warning: `. 위치가 없으면 `:<line>:<column>`이 없다. 검증 오류나 내보내기 오류가 하나라도 있으면 끝에 빈 줄과 `<n> error(s)`(둘을 합친 수. 경고는 세지 않는다). stderr의 줄은 모두 `oneLine`을 거친다.
  - **stdout**: 오류가 없으면 `ddl.text`를 **바이트 그대로** UTF-8로 쓴다. `oneLine`을 거치지 않고 앞뒤에 아무것도 붙이지 않는다. 오류가 있으면 아무것도 쓰지 않는다.
- **종료 코드**: 0은 DDL을 썼음(경고는 상관없다). 1은 검증 오류나 내보내기 오류가 있어 쓰지 않았음. 2는 위 표.
- **출력이 닫힘**(`… | head -1`): F02 FR-11 그대로다. `EPIPE`면 더 쓰지 않고 조용히 끝내고 스택을 찍지 않는다. 종료 코드는 `main`이 돌려준 것, 그 전이면 2다.
- `validate`와 `check-naming`의 인자, 출력, 종료 코드는 그대로다. 바뀌는 것은 명령이 없거나 모를 때의 한 줄뿐이다(FR-15).

### FR-12 이미 오류가 있는 모델과 드문 모양

`exportDdl`은 검증 오류가 있는 모델을 내보내지 않는다(결정 2). `loadModel`이 낸 문제(문법 오류로 빠진 파일)는 메모리 모델에 남지 않으므로 `exportDdl`을 직접 부르는 쪽(화면, MCP)이 `LoadResult.issues`의 오류를 먼저 본다. `exportDdlProject`와 CLI는 그것을 본다.

| 상태 | `validateModel` | `exportDdl` | CLI |
| --- | --- | --- | --- |
| 끊긴 참조, 겹친 ID, PK 둘, 어긋난 이주, 엔터티보다 넓은 링크의 `scope`(논리 전용 엔터티로 가는 물리 관계), 스키마를 어긴 항목 | `R02`, `R01`, `R03`, `R04`~`R07`, `R08`, `schema` | `invalid-model` 하나, `text` `''` | 그 오류 줄들, `<n> error(s)`, 종료 1. `invalid-model` 줄은 없다(내보내기를 부르지 않는다) |
| `loadModel`이 뺀 파일 | 보이지 않는다 | 남은 모델로 판단한다(부르는 쪽의 일) | 그 오류 줄, 종료 1, DDL 없음 |
| `model.yaml`을 읽지 못한 모델 | 오류 없음일 수 있다 | `invalid-model`(`no model.yaml`) | `loadModel`의 오류 줄, 종료 1 |
| 엔터티가 없는 모델, 엔터티가 모두 `logical`인 모델 | 통과 | `text`가 머리말 세 줄, 문제 0개, `counts` 모두 0 | 그 세 줄, 종료 0 |
| 속성이 없는 엔터티, 속성이 모두 `logical`인 엔터티 | 통과 | `no-columns` | 종료 1 |
| PK가 없는 엔터티 | 통과 | PK 없는 테이블 | 종료 0 |
| 키에 `logical` 속성(엔터티는 `both`) | 통과 | `key-column` | 종료 1 |
| `logical`인 키(속성은 `both`) | 통과 | 그 키 없이 나온다. PK였어도 `NOT NULL`을 억지로 붙이지 않는다 | 종료 0 |
| 부모의 PK가 `logical`인데 관계는 `both`. `both` 관계의 이주 속성만 `logical`(손으로 고친 파일) | 통과 | `foreign-key-not-physical` | 종료 1 |
| `logical` 관계, `logical` 서브타입 | 통과 | FK가 없다. 이주된 컬럼은 자기 범위대로 남는다(`foreignKeyType`은 `migratedFrom`만 보므로 그대로 적용된다) | 종료 0 |
| 자기 참조, 서로를 참조하는 두 테이블 | 통과 | 그대로 나온다 | 종료 0 |
| 한 속성이 두 관계의 FK(단일화). 여러 단계를 내려간 여러 컬럼 키 | 통과 | 그 컬럼이 FK마다 든다. 컬럼 순서는 참조되는 키의 순서 | 종료 0 |
| 이주된 속성의 `physical.types`가 부모와 다르다(`R06`은 보지 않는다) | 통과 | 경고 `foreign-key-type`, DDL은 나온다 | 종료 0 |
| 아는 타입에 맞지 않는 리터럴 기본값(`integer`에 `true`) | 통과 | `default-type` | 종료 1 |
| 한 스키마에 `physical.name`이 글자까지 같은 두 엔터티 | `R11` | `invalid-model`(`duplicate-name`이 아니다) | 종료 1 |
| `schemas`가 없는 모델에서 `physical.schema`가 `""`인 엔터티, `physical.schema`가 적힌 엔터티(`schemas`가 있으면 `""`와 거기 없는 이름은 `R10`이라 `invalid-model`이다) | 통과 | 앞은 스키마 없음, 뒤는 그 이름으로 한정하고 `linked`가 아니다 | 종료 0 |
| 어느 FK도 참조하지 않는 `linked` 엔터티에 타입 없는 속성, 겹친 컬럼명 | 통과 | 문제 없음(읽지 않는다) | 종료 0 |
| 지원하지 않는 입력(Proxy, getter) | 던지지 않는다 | 던지지 않는다. 답은 보장하지 않는다(F05 FR-03과 같다. 던지는 `dictionaries` getter는 사전이 없는 것으로 읽혀 DDL이 나올 수 있다) | — |

### FR-13 실제 DB 테스트

- **두는 곳과 돌리는 법**(결정 30): 파일은 `packages/core/src/testing/ddl/*.dbtest.ts`다. 이름이 `*.test.ts`가 아니라 `vitest.config.ts`의 어느 프로젝트에도 들지 않고, `src/testing`은 코어의 빌드에서 이미 빠져 있다(타입 검사는 본다). 새 설정 파일 `vitest.db.config.ts`(`include: ['packages/*/src/**/*.dbtest.ts']`, `fileParallelism: false`)와 루트 스크립트 `"test:db": "vitest run --config vitest.db.config.ts"`를 더한다. **루트의 `test` 스크립트와 `vitest.config.ts`는 한 글자도 바뀌지 않는다.** 그래서 `pnpm test`가 DB 테스트를 시작하는 길이 없다.
- **건너뛰지 않는다**: `pnpm test:db`는 접속하지 못하면 실패한다. 주소는 환경 변수 `ERDMAKER_TEST_POSTGRES_URL`, `ERDMAKER_TEST_MYSQL_URL`(관리 권한이 있는 계정)이고 없으면 저장소의 `docker-compose.test.yml`이 여는 주소다. 그 파일은 호스트 포트를 기본이 아닌 값으로 연다: PostgreSQL 55432, MySQL 53306(컨테이너 안은 5432, 3306). 기본 접속 주소도 `localhost`의 그 두 포트다. 기본 포트는 개발 컴퓨터의 다른 DB가 쓰고 있을 수 있다(분석할 때 5432가 그랬다).
- **로컬**: `docker compose -f docker-compose.test.yml up -d --wait` 뒤에 `pnpm test:db`. Docker가 없어도 `pnpm build`, `pnpm test`, `pnpm lint`는 전과 같이 통과한다.
- **CI**: `.github/workflows/ci.yml`에 작업 `db`를 더한다. `services`는 `postgres:17.11`과 `mysql:8.4.13`(패치까지 고정한 태그. 둘 다 있는 태그임을 확인했다. `docker-compose.test.yml`도 같은 태그), 상태 확인 포함. 서비스의 포트는 compose와 같게 열거나 두 환경 변수로 주소를 준다(계획에서 정한다). 단계는 `install --frozen-lockfile`, `build`, `test:db`. 있던 작업 `check`는 그대로이고 병합에는 둘 다 통과해야 한다. 태그를 올리는 것은 따로 하는 변경이고 그때 이 테스트가 새 버전의 차이를 알려 준다.
- **선택지와 비용**. CI의 시간은 재지 않은 어림이다.

  | 안 | CI 시간 | Docker 없는 컴퓨터 | 새 의존성(라이선스는 npm 레지스트리에서 확인) |
  | --- | --- | --- | --- |
  | **서비스 컨테이너 둘 + `pg`·`mysql2`, 따로 둔 설정과 작업(고름)** | 작업 하나가 나란히 더 돈다(설치·빌드에 컨테이너 시작 수십 초) | `pnpm test`는 그대로 | `pg`(MIT), `mysql2`(MIT), `@types/pg`(MIT). 루트의 `devDependencies` |
  | PGlite + MySQL 컨테이너 | MySQL 컨테이너는 여전히 든다 | PostgreSQL 쪽만 돈다 | `@electric-sql/pglite`(Apache-2.0), `mysql2` |
  | Vitest에서 testcontainers | `pnpm test` 안이면 이미지 받기와 시작이 더해진다 | 실패하거나 건너뛰는 갈래가 필요하다 | `testcontainers`(MIT), `pg`, `mysql2` |
  | `docker exec`로 `psql`·`mysql` 부르기 | 비슷 | 같다 | 없다. 결과를 글로 파싱해야 하고 `mysql` 클라이언트가 CRLF를 LF로 바꾼다(`--binary-mode`가 없으면. 확인했다) |

  이미지는 테스트가 접속하는 서비스일 뿐 제품이 품거나 링크하지 않는다(MySQL 서버는 GPL이다). `pg`와 `mysql2`는 기획의 기술 선택에 이미 있다(`docs/planning.md`의 "DB 접속").
- **접속의 방법**.

  | | PostgreSQL(`pg`) | MySQL(`mysql2`) |
  | --- | --- | --- |
  | 기다리기 | 관리 접속을 1초 간격으로 30초까지 다시 시도하고 그 뒤에는 실패. 테스트 하나의 제한 시간은 60초 | 같다 |
  | 데이터베이스 | 테스트 파일마다 `erdmaker_<16진수 12자>` 하나. 관리 접속으로 트랜잭션 밖에서 `CREATE DATABASE`, 끝나면(`afterAll`, 실패해도) 그 접속들을 닫고 `DROP DATABASE … WITH (FORCE)` | 같은 이름 규칙의 `CREATE DATABASE`, 끝나면 `DROP DATABASE` |
  | 여러 문장 | 매개변수 없는 `query(text)` 한 번(단순 질의는 여러 문장을 받는다) | 접속 옵션 `multipleStatements: true`로 `query(text)` 한 번 |
  | 문자 | `client_encoding`이 `UTF8` | 접속 옵션 `charset: 'utf8mb4'` |
  | 시작할 때 단언하는 서버 설정 | `server_version`이 `17.`로 시작, `server_encoding`이 `UTF8`, `standard_conforming_strings`가 `on` | `version()`이 `8.4.`로 시작, `@@default_storage_engine`이 `InnoDB`, `@@character_set_database`가 `utf8mb4`, `@@sql_mode`에 `NO_BACKSLASH_ESCAPES`와 `ANSI_QUOTES`가 없다 |
  | 기록 | `SELECT version()`의 결과를 테스트 출력에 한 줄 찍는다 | 같다. `@@lower_case_table_names`도 찍는다 |

- **테스트가 하는 일**(방언마다). 기대 값은 `DdlTable` 같은 중간 표현을 쓰지 않고 모델의 데이터에서 테스트가 직접 읽거나 값으로 적는다.
  1. **예제의 카탈로그**: `exportDdl(예제, 방언).text`를 한 번에 넣는다. 오류가 없어야 한다. 그다음 단언한다: 테이블 10개의 이름(PostgreSQL도 대문자 그대로). 테이블마다 컬럼의 이름, 자리(`ordinal_position`), NULL 여부(35개, NOT NULL 29개), **타입**(부록 A의 "카탈로그" 글자와 날것 타입 `bigint`, `jsonb`). PK 10개·UNIQUE 3개·FK 12개의 컬럼과 **키 안의 자리**(`key_column_usage.ordinal_position`), FK의 부모 테이블·컬럼과 삭제·갱신 규칙. 인덱스의 컬럼과 자리(`statistics.seq_in_index`, PostgreSQL은 `pg_index.indkey`). **인덱스가 모델의 것뿐**: PostgreSQL은 PK 10, UNIQUE 3, `IX_ORDERS_CUST_DTM`의 14개가 전부다. MySQL은 그 밖의 인덱스마다 이름이 그 테이블의 FK 제약 이름과 같고 컬럼이 그 FK의 컬럼과 같아야 한다(서버가 FK를 받치려고 만든 것. 8.4.13에서 일곱 개였다). 테이블 주석 10개와 컬럼 주석 35개가 논리명과 같다.
  2. **예제의 행**: 기본값 없는 NOT NULL 컬럼만 채워 고객 둘(주문하는 고객, 주소의 주인), 주소 둘, 주문, 주문항목을 넣는다. **주문의 두 주소는 주문하는 고객이 아닌 다른 고객의 것이다**(주문하는 고객에게는 주소가 없다. 주소가 그 고객의 것이면 MySQL이 `CUSTOMER` → `ADDRESS`(`CASCADE`) → `ORDERS_order_ships_to`(`NO ACTION`)의 연쇄 경로에서 먼저 거부해 `RESTRICT`를 증명하지 못한다. 2장의 4). `QTY`가 `1`이고 `CREATED_AT`이 NULL이 아니다. 청구 주소를 지우면 `BILL_ADDR_NO`가 NULL이다(`SET NULL`). 주문이 있는 고객(주문하는 고객)의 삭제는 오류이고 오류가 말하는 제약이 `FK_ORDERS_CUSTOMER`다(`RESTRICT`). 그 뒤에 주문을 지우면 주문항목이 없다(`CASCADE`).
  3. **표 모델**(테스트 안에서 만든 메모리 모델. 오류 없이 내보내지는 것만 담는다. 거부되는 타입과 모양은 단위 테스트 AC-05, AC-10의 일이다): 부록 A의 **글자를 내는 행**마다 컬럼 하나이고 매개변수는 이 값이다: `string` 길이 10과 길이 없음, `integer`, `decimal` (15, 2)·(15)·없음, `float` 없음·10·30, `boolean`, `date`, `time` 없음·3, `datetime` 없음·6, `binary` 길이 16과 길이 없음, `json`, `uuid`. 예약어인 이름(`select`, `order`), 대소문자만 다른 두 테이블(PostgreSQL만), 공백·한글·인용 글자·역슬래시가 든 이름. `'`·`\`·CR LF·한글이 든 주석과 글 기본값, 수·불리언·식 기본값(모두 FR-05의 표에 맞는 타입의 컬럼에. MySQL은 `UUID()`와 `CURRENT_TIMESTAMP`). 세 단계를 내려가는 식별 관계(PK가 한 컬럼, 두 컬럼, 세 컬럼)와 그 두 컬럼 FK. `parentKey`로 `alternate` 키를 참조하는 FK. 한 컬럼이 FK 둘에 든 것(단일화). 자기 참조, 서로 참조하는 두 테이블. 그 방언의 참조 동작 전부. `nullable`이 없는 PK 속성. `linked` 스키마의 테이블 하나와 그리로 가는 FK(테스트가 그 스키마와 테이블을 **미리** 만든다. 스키마 이름에는 그 파일의 데이터베이스와 같은 16진수를 붙인다: `erdmaker_<16진수 12자>_linked`. MySQL에서 스키마는 데이터베이스라 `afterAll`에서 테스트 데이터베이스와 함께 `DROP DATABASE`한다. PostgreSQL에서는 테스트 데이터베이스 안의 스키마라 함께 지워진다). **자동 증가**: 부모의 PK가 `physical.types`로 `bigserial`·`bigint AUTO_INCREMENT`이고 자식은 그 FK가 두 컬럼 PK의 둘째인 것. 단언: 넣는 데 오류가 없다. 컬럼의 타입이 부록 A의 "카탈로그"와 같다. 주석이 넣은 글과 글자까지 같다. 기본값은 **카탈로그의 글이 아니라 넣은 행으로** 본다(`INSERT`에서 그 컬럼을 빼고 넣은 뒤 읽은 값이 모델의 글·수·불리언과 같고, 식은 NULL이 아니다). PK 컬럼이 NOT NULL이다. 두·세 컬럼 FK의 컬럼 자리가 참조되는 키의 순서다. `linked` 테이블의 컬럼이 테스트가 만든 그대로이고 그 스키마에 다른 테이블이 생기지 않았다. 자동 증가의 자식 컬럼 타입이 `bigint`이고 자식 테이블에 시퀀스·`auto_increment`가 없으며, 부모에 값을 주지 않고 넣은 행의 키로 자식 행이 들어간다.

### FR-14 성능

- `validateModel` 한 번(F02의 한도)과 사전 색인 한 번(F05 FR-11. 사전의 크기에 선형)에 더해, 일은 (엔터티 수 + 속성 수 + 키의 속성 수 + 링크 수 + 링크가 옮기는 속성 수 + 문제 수 + 낸 글의 길이)에 선형이고 정렬이 n log n이다. **사전 파일의 수는 색인을 얻는 한 번에만 든다**(결정 40). 찾기는 모두 맵이다: 엔터티 ID, 엔터티의 속성 ID, 자식의 (링크, 부모 속성), 이름 공간마다의 `nameKey`, 다대다의 (자식, 부모) 관계.
- 글은 조각의 배열을 모아 한 번 잇는다. 이름과 글의 길이는 낸 글의 길이로만 든다(같은 글을 길이만큼 다시 훑지 않는다). 문구의 인용은 50 코드 포인트로 자른다.
- 일의 양을 세는 자리는 `noteWork`에 DDL용 종류를 따로 더한다(F03~F05 테스트의 수가 그대로다. `command/work.ts`).
- 시간 관문(AC-13): 엔터티 1,000개(속성 15개씩, `inversion` 키 하나씩)와 관계 999개의 모델에서 방언마다 `exportDdl`이 1,000 ms 미만.

### FR-15 앞 스펙과 테스트에서 바뀌는 것

- **F02 스펙**: FR-11의 종료 2 문구 가운데 `Usage: erdmaker <validate|check-naming> <dir>`와 `Unknown command: <명령>. …`(FR-11의 문구가 된다).
- **F05 스펙**: FR-08의 "사용법 문구" 첫 문장(같은 것). FR-06의 "F06과의 경계"와 8장의 "`resolveType`은 타입만 푼다"가 이 문서를 가리킨다. FR-03의 색인 설명에 `domainSources`(도메인의 `default`와 자리)를 더한다.
- **F03 스펙**: FR-07의 "DBMS의 식별자 규칙은 F06"과 8장의 "컬럼명이 겹치는 것은 … F06에서 정한다"가 FR-06, FR-08을 가리킨다.
- **F04 스펙**: 8장의 "F06이 내보낼 때 오류로 알릴 것"이 FR-08의 행들을 가리킨다.
- **고칠 테스트**(파일을 읽어 확인했다. 이 목록이 전부다).

  | 파일 | 테스트나 자리 | 바뀌는 것 |
  | --- | --- | --- |
  | `cli/src/validate.test.ts` | 상수 `COMMANDS_USAGE`(26행)와 그것을 쓰는 "no arguments", "an unknown command" | FR-11의 문구 |
  | `cli/src/check-naming.test.ts` | 상수 `USAGE`(18행)와 그것을 쓰는 "no arguments", "an unknown command" | 같다 |
  | `cli/src/core-entry.test.ts` | 공개 이름의 확인 | 새 이름의 테스트를 더한다. 있던 단언은 그대로다 |
  | `cli/src/bundle.test.ts` | 번들 안에서 코어를 부르는 단계 | `exportDdl(모델, ddlDialects.postgresql)`을 부르는 단계를 **더한다**(AC-15). 있던 단언은 그대로다 |

- 그 밖의 F02~F05 테스트는 단언을 바꾸지 않고 통과해야 한다(`cli/src/main.test.ts`, 일의 양을 세는 테스트, 색인의 테스트 `command/dictionary/dictionary-index.test.ts` 포함). 색인에 `domainSources`를 더해도 도메인 항목(`IndexedDomain`)의 모양, `resolveType`·`checkNaming`의 답과 그 칸 수가 그대로다.
- 새 파일: `vitest.db.config.ts`, `docker-compose.test.yml`. 바뀌는 설정: 루트 `package.json`의 `scripts.test:db`와 `devDependencies`, `.github/workflows/ci.yml`의 작업 `db`. `vitest.config.ts`와 `scripts.test`는 그대로다.
- 공개 이름: 값 `exportDdl`, `exportDdlProject`, `ddlDialects`. 타입 `DdlDialect`, `DdlExport`, `DdlIssue`, `DdlIssueCode`, `DdlTable`, `DdlColumn`, `DdlKey`, `DdlForeignKey`, `DdlTypeMapping`, `DdlNameKind`, `DdlProjectResult`. `commandSchemas`의 35종은 그대로다.

### FR-16 형식과 문서

- 형식 변경은 없다. 스키마 파일 8개, 생성 모듈, 규칙 `R01`~`R12`, 예제 파일은 바뀌지 않는다. `Issue`의 `rule`도 늘지 않는다.
- 의존성: `packages/core`와 `packages/cli`의 `dependencies`는 그대로다. 루트의 `devDependencies`에 `pg`, `mysql2`, `@types/pg`가 더해진다.
- `docs/format-v0.md`: "엔터티"에 물리명이 없으면 DDL에서 `id`가 이름이 되고 이름은 글자 그대로 인용돼 나간다는 문장. "관계"의 `referentialIntegrity`에 DDL로 나가는 것은 `parentUpdate`와 `parentDelete`라는 문장. `model.yaml`의 `schemas`에 `linked` 스키마의 테이블은 DDL에서 만들지 않고 이미 있다고 본다는 문장. `targets`의 "첫 항목이 DDL 생성 기본값"에 **"CLI `erdmaker export ddl`은 아직 이것을 쓰지 않고 `--dialect`를 반드시 받는다"**를 덧붙인다(결정 28).
- `CLAUDE.md`: "지금 상태"에 F06(`exportDdl`, 방언, `cli`의 세 명령). "명령"에 `pnpm test:db`와 `docker compose` 한 줄, `erdmaker export ddl`의 인자·출력·종료 코드, 바뀐 사용법 문구. CI의 작업 `db`.
- `docs/stage1-backlog.md`의 F06: 상태 줄. 범위의 "CLI `erdmaker export ddl --dialect`."를 "CLI `erdmaker export ddl <dir> --dialect <mysql|postgresql>`(DDL은 stdout으로 낸다)."로, 수용 기준의 "(CI에서 컨테이너 또는 PGlite)"를 "(CI의 서비스 컨테이너 PostgreSQL 17, MySQL 8.4. `pnpm test:db`)"로 바꾼다.

## 6. 수용 기준

실행 방법, "예제", "빈 모델", "손으로 만든 모델"은 F05 6장과 같다. AC-12만 실제 DB가 필요하고 나머지는 `pnpm test`의 단위 테스트다. **기준 파일**은 `packages/core/src/ddl/golden/shop.postgresql.sql`과 `shop.mysql.sql`이다.

| # | 요구사항 | 확인 방법 | 통과 조건 |
| --- | --- | --- | --- |
| AC-01 | FR-01, FR-09 (백로그 1) | `core` 테스트 "예제 내보내기" | 예제를 두 내장 방언으로 내보내면 `issues`가 `[]`, `counts`가 `{ tables: 10, columns: 35, primaryKeys: 10, uniqueKeys: 3, indexes: 1, foreignKeys: 12 }`이고 `text`가 기준 파일의 바이트와 같다. 글에 `\r`이 없고 `\n` 하나로 끝나며 `\n\n\n`이 없고 처음 세 줄이 머리말이다. `;\n`으로 끝나는 문장이 PostgreSQL 68개, MySQL 22개다. 기준 파일에서 `ORDERS`의 묶음과 그 FK 셋이 부록 C의 글과 같다. 글에 `TOTAL_AMT`와 `total_amt`가 없다. PostgreSQL의 글에서 `CREATE TABLE ` 다음 글자가 언제나 `"`다 |
| AC-02 | FR-02 | `core` 테스트 "방언이 맡는 것" | 바꿔치기한 방언(함수마다 받은 인자를 기록한다)으로 예제를 내보내면: `mapType`이 논리 타입의 컬럼에만 불리고(`postgresql` ID로 16번) 받은 타입이 모델의 객체가 아닌 사본이다. `foreignKeyType`이 이주된 속성의 날것 타입에만, 속성마다 한 번 불린다. `comparableType`은 FK의 쌍에서 날것인 쪽마다 불리고(이주되지 않은 부모의 날것 타입에도) 그 결과가 `createTable`이 받은 `type`을 바꾸지 않는다. `createTable`이 FR-03의 순서로 10번, `addForeignKey`가 FR-07의 순서로 12번 불린다. `ORDERS`의 `columns` 이름이 속성 순서이고 `CREATED_AT`의 `default`가 `{ kind: 'expression', text: 'CURRENT_TIMESTAMP' }`, `ORD_NO`의 `mapped` 키가 없다. 방언이 돌려준 문장 `['A', 'B']`가 글에서 `A;\nB;\n`이다. `ddlDialects`가 얼려 있다. **방언의 잘못**: FR-02의 표의 경우마다(`id: 'My-SQL'`, `identifierLimit: { max: 0 }`, 함수가 아닌 `mapType`, 글 `'x'`를 던지는 `createTable`, `42`를 돌려주는 `createTable`, `[]`를 돌려주는 `addForeignKey`, `{ text: '' }`·`{ text: 'x', note: 1 }`·`{ text: 'x', keyable: true }`를 돌려주는 `mapType`, `{ text: 'X', note: 1 }`을 돌려주는 `referentialAction`) `issues`가 `internal` 하나이고 문구가 문자열로 같으며 `text`가 `''`다 |
| AC-03 | FR-02 (백로그 3) | `cli` 테스트 "세 번째 방언" | 그 테스트 파일이 `@erdmaker/core`, `@erdmaker/core/node`, Node 내장 모듈에서만 가져와 장난감 방언을 만드는 함수를 정의한다. **한도 64인 것**으로 예제에 `product.spec`의 `physical.types.toy: TOYJSON`을 더한 모델을 내보내면 오류가 없고 머리말 셋째 줄이 `-- dialect: toy`, `SPEC` 컬럼의 타입이 `TOYJSON`, 나머지가 장난감 방언의 글자다. **한도 10인 것**으로 같은 모델을 내보내면 `text`가 `''`이고 10자를 넘는 이름마다 `identifier-too-long`이다(`CORPORATE_CUSTOMER`의 문구가 `18 characters`와 `toy allows 10`을 적는다). `packages/core/src`의 테스트가 아닌 파일에 `toy`가 없다(`git grep`) |
| AC-04 | FR-03 | `core` 테스트 "범위와 순서" | 손으로 만든 모델에서: `scope: logical`인 엔터티·속성·키·관계·서브타입이 글에 없다. `scope: physical`인 것은 `both`일 때와 같은 글이다. 엔터티 목록을 뒤집어도 테이블의 순서가 스키마, 테이블명 순이다(`b.T`, `a.U`, 스키마 없는 `Z`는 `Z`, `a.U`, `b.T`). `physical.name`이 없는 엔터티와 속성은 `id`가 이름이고 경고가 하나씩이다. 컬럼이 없는 테이블은 `no-columns`다. **`linked`**: 그 스키마의 엔터티는 `CREATE TABLE`이 없고 `counts.tables`에 들지 않으며, 그 테이블을 부모로 한 FK는 있고 자식으로 한 FK는 없다. 어느 FK도 참조하지 않는 `linked` 엔터티에 타입 없는 속성과 같은 물리명의 두 속성이 있어도 문제가 없다. 참조되는 `linked` 엔터티에 `physical.name`이 없으면 `physical-name-missing`이고, 참조되지 않는 그 엔터티의 다른 속성에는 없다 |
| AC-05 | FR-04, 부록 A·B (F05에서) | `core` 테스트 "타입" | 부록 A의 행마다 그 타입 하나뿐인 속성을 두 방언에 내보내 타입 글자가 표와 같다. 오류인 행은 `unsupported-type`이고 `<타입>`과 이유가 표와 같다. `decimal(precision 70, scale 80)`은 MySQL에서 `precision is over 65` 하나이고 PostgreSQL에서 `numeric(70,80)`이다. `note`의 행은 `type-approximated`다. `integer`에 `length: 3`과 `scale: 2`를 함께 적으면 `type-parameter-ignored` 둘이다. 날것 타입이 있는 속성은 그 글자가 그대로 나오고 `mapType`이 불리지 않는다. 타입이 없는 속성은 `no-type` 하나뿐이고 `scope: logical`이면 문제가 없다. **이주된 속성의 날것 타입**: 부록 B의 행마다 그 글자가 나온다(`BigSerial` → `bigint`, ` bigint  unsigned AUTO_INCREMENT ` → `bigint unsigned`, 탭으로 나눈 `bigint\tAUTO_INCREMENT` → `bigint`, MySQL의 `serial` → `bigint unsigned`). **따옴표와 주석 표시**: MySQL의 `enum('a AUTO_INCREMENT b')`와 `int /* AUTO_INCREMENT */`는 한 글자도 바뀌지 않고 `identity-on-foreign-key` 경고다. `enum('a','b')`는 그대로이고 경고가 없다. PostgreSQL의 `bigint DEFAULT nextval('s')`와 `bigserial NOT NULL`은 그대로이고 경고다. 같은 날것 타입의 부모 속성(이주되지 않음)은 적힌 그대로다. PostgreSQL에서 이주된 속성의 `bigint GENERATED ALWAYS AS IDENTITY`는 그대로 나오고 `identity-on-foreign-key` 경고다. 도메인의 `physicalTypes`가 `bigserial`인 부모와 자식에서 부모는 `bigserial`, 자식은 `bigint`다 |
| AC-06 | FR-05, FR-09 | `core` 테스트 "NULL, 기본값, 주석, 글자" | `nullable: false`는 `NOT NULL`, `true`와 없는 것은 그 글이 없다. PK 속성에 `nullable`이 없으면 `NOT NULL`과 경고가 있다(두 컬럼 PK에서 둘). 그 키가 `scope: logical`이면 둘 다 없다. PK에 든 `logical` 속성(`nullable` 없음)은 `key-column`이고 `nullable-primary-key`가 없다. 기본값: 글 `it's`는 `DEFAULT 'it''s'`, 글 `a\b`는 PostgreSQL `'a\b'`, MySQL `'a\\b'`, `decimal` 컬럼의 수 `1.5`, `-3`, `1e-7`은 그 글자, `boolean` 컬럼의 `true`는 `TRUE`. **맞지 않는 리터럴**: FR-05의 표의 칸마다(열두 칸. `integer`의 수는 `2`와 `1.5` 둘 다) 아는 타입의 속성 하나가 "된다"이면 문제가 없고 `×`이면 `default-type`의 문구가 같다(`integer`에 `true`: `a boolean default does not fit the type integer`. `integer`에 `1.5`: `the default 1.5 is not an integer, but the type is integer`). 같은 기본값이 날것 타입의 컬럼에 있거나 식이면 문제가 없다. **물려받은 것**: `type: { base: integer }`, `default: true`인 도메인 `d`를 속성 둘이 쓰면 `default-type`이 **하나**이고 `file`이 사전 파일, `path`가 `/domains/0/default`, 문구가 `domain "d": …`다. 도메인의 `default`가 `x\u0000`이면 `unencodable-text` 하나가 같은 자리에 있다. 한 속성이 자기 `default`를 적으면 그 속성은 도메인의 것을 쓰지 않고, 두 속성이 모두 적으면 도메인의 문제가 사라진다. 그 도메인을 `logical` 속성과 참조만 되는 테이블의 속성만 쓰면 문제가 없다. **날것 타입과 갈리는 방언**: `type: { base: integer }`, `physicalTypes: { postgresql: bigint }`, `default: true`인 도메인을 속성 하나가 쓰면 `mysql`에서 `default-type` 하나(도메인에)이고 `postgresql`에서는 문제가 없으며 그 컬럼 줄이 타입 `bigint`와 `DEFAULT TRUE`를 적는다(날것 타입이라 보지 않는다). 그 속성에 `physical.types: { mysql: int }`를 적으면 `mysql`에서도 문제가 없고, 그 도메인을 쓰는 다른 속성(자기 날것 타입 없음)을 더하면 `mysql`에서 다시 하나다. 속성에 `default`가 없고 도메인에 있으면 도메인의 것, 둘 다 있으면 속성의 것이다. **식**: `UUID()`는 PostgreSQL `DEFAULT UUID()`, MySQL `DEFAULT (UUID())`. MySQL에서 `datetime` 컬럼의 `CURRENT_TIMESTAMP`, `now()`, `current_timestamp ( 3 )`, `LOCALTIME`은 적힌 그대로이고 `CURRENT_DATE`, `NOW`, `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`, `now(7)`은 괄호로 감싼다. 날것 타입 `TIMESTAMP(3)`의 컬럼도 시각 컬럼이고 `varchar(30)`인 컬럼의 `CURRENT_TIMESTAMP`는 감싼다. MySQL에서 길이 없는 `string`의 글 기본값은 `DEFAULT ('x')`다. **글자**: `name`이 `a\r\nb'c`인 속성의 주석 리터럴 안에 CR과 LF가 그대로 있고 `'`가 `''`다. 물리명 `a"b`는 PostgreSQL에서 `"a""b"`, `` a`b ``는 MySQL에서 ``` `a``b` ```다. 날것 타입 `x\r\ny`가 그대로 있다. `name`과 글 기본값에 U+0000이 든 속성은 `unencodable-text` 둘이고 경로가 `/attributes/0/name`과 `/attributes/0/default`다. `\ud800` 하나도 같다. 식 기본값 `{ expression: 'x\u0000' }`은 `unencodable-text`의 경로가 `/attributes/0/default/expression`이고 문구의 필드가 `default/expression`이다(도메인의 것은 `/domains/0/default/expression`). **주석의 길이**: 1,025자 논리명의 속성과 2,049자 논리명의 엔터티는 MySQL에서 `comment-too-long`, 1,024자와 2,048자는 통과, PostgreSQL에서는 모두 통과다 |
| AC-07 | FR-06 | `core` 테스트 "키와 이름" | 예제에서 만든 이름이 `<테이블명>_<ID>`다(PostgreSQL의 글에 22개, MySQL의 글에 13개: `ORDERS_pk`, `CORPORATE_CUSTOMER_ak_biz_reg_no`, `PERSONAL_CUSTOMER_customer_is_personal`). 적힌 이름 넷이 그대로 나오되 MySQL의 글에 `PK_CUSTOMER`가 없다. **겹침**: 물리명이 `A`와 `a`인 두 속성은 MySQL에서 `duplicate-name`(둘째에, 첫째를 말한다), PostgreSQL에서 문제 없음. 물리명 `SELECT`와 `select`인 두 테이블도 같다. 글자까지 같은 두 컬럼명은 둘 다 오류다. 물리명 없는 엔터티 `t`와 `physical.name: t`인 다른 엔터티는 `validateModel`을 통과하고(`R11`은 물리명 없는 엔터티를 세지 않는다) 두 방언에서 `duplicate-name`이다. `physical.name`이 둘 다 `T`인 두 엔터티는 `R11`이라 `invalid-model` 하나다. 두 테이블의 `inversion` 키가 같은 이름이면 PostgreSQL에서 오류, MySQL에서 문제 없음. 한 테이블의 `alternate`와 `inversion`이 같은 이름이면 MySQL에서 오류. FK 둘이 같은 이름이면 MySQL은 테이블이 달라도, PostgreSQL은 같은 테이블일 때만 오류. MySQL에서 FK의 이름이 자식 테이블의 `inversion` 키 이름과 같으면 오류(다른 테이블의 것과 같으면 아니다). **여러 묶음**: MySQL에서 테이블 `B`의 `inversion` 키가 `f`이고 `A`와 `B`의 관계 이름이 둘 다 `f`이면 `duplicate-name`이 정확히 하나이고(`B`의 관계에) 문구가 `relationship "<B의 관계>": name "f" is already used by key "<k>" of entity "<B>"`다. PostgreSQL에서 한 테이블의 PK와 `alternate` 키가 같은 이름이면 하나다. **스키마**: 스키마 없는 `T`와 `public.T`(두 테이블 모두 PK가 없다. 이름 없는 PK가 있으면 PostgreSQL에서 만든 이름 `T_pk`도 겹쳐 경고가 둘이 된다)는 오류가 아니고 스키마 없는 쪽에 `ambiguous-schema` 경고 하나다. PostgreSQL에서 스키마 없는 `T`의 PK 이름이 `X`이고 테이블 `public.X`가 있으면 그 PK에 경고 하나이고, MySQL에서는 없다(PK 이름을 쓰지 않는다). MySQL에서 스키마 없는 테이블의 FK와 `s`의 테이블의 FK가 같은 이름이면 스키마 없는 쪽 관계에 경고다. **길이**: ASCII 64자 이름은 PostgreSQL에서 `identifier-too-long`(`64 bytes`, `63`)이고 MySQL에서 통과, 65자는 둘 다 오류. 한글 22자는 PostgreSQL에서 오류(`66 bytes`), MySQL에서 통과다. 테이블명 61자에 이름 없는 PK(만든 이름 64자)는 PostgreSQL에서 `: give it a physical name`으로 끝나는 오류이고 MySQL에서는 문제가 없다. 테이블명 한 글자에 ID가 63자인 서브타입 멤버(만든 이름 65자)는 두 방언에서 `a member has no physical name`으로 끝나는 오류다. **글자**: FR-06의 표의 행마다(컬럼명 `ctid`와 `xmin`, 테이블명 `ctid`는 통과, 컬럼명 `CTID`는 통과. MySQL의 이름 `😀`, 컬럼명 `x `와 테이블명 `t `, 앞이 공백인 이름은 통과, `inversion` 키와 관계의 이름 `Primary`, 컬럼명 `PRIMARY`는 통과) `identifier-not-allowed`의 문구가 같다. 키에 `logical` 속성이 있으면 `key-column`. 길이 없는 `string`이 PK인 것은 MySQL에서 `key-type`이고 PostgreSQL에서 통과, `json`이 `alternate` 키인 것은 둘 다 `key-type`이다 |
| AC-08 | FR-10 (백로그 1) | `core` 테스트 "결정성" | 예제와 손으로 만든 큰 모델(AC-12의 표 모델과 같은 것)에서, 방언마다: 두 번 부른 결과가 `toEqual`이다. `serializeModel`로 메모리 어댑터에 쓰고 `loadModel`로 읽은 모델의 `text`와 `counts`가 같다. 엔터티·관계·서브타입 목록과 멤버를 씨앗을 정한 난수로 뒤섞고, 모든 객체의 키 순서를 뒤집고, 사전의 `domains`를 뒤집고, 항목의 `file`을 바꾼 모델의 `text`와 `counts`가 같다(20번). **문제**: 경고와 오류가 섞인 모델을 같은 방법으로 뒤섞으면 `issues`의 `(code, severity, message)`를 정렬한 것이 같다(`file`과 `path`는 견주지 않는다). 그 모델에는 U+0000이 든 `default`를 가진 도메인과 그것을 물려받는 컬럼이 있어, `domains`를 뒤집어 그 도메인의 자리가 바뀌어도 `unencodable-text`의 문구가 같다(문구에 목록의 자리가 없다). `definition`, 주제영역, 배치, `ext`, `validValues`, 동사구를 고친 모델의 `text`가 같다. 예제에서 `order`의 속성 둘의 자리를 바꾸면 `text`가 다르다. `Date.now`와 `Math.random`을 던지게 바꿔치기해도 결과가 같다 |
| AC-09 | FR-07 | `core` 테스트 "FK와 참조 동작" | 예제의 FK 12개가 FR-07의 순서이고 `ORDERS`의 셋이 부록 C와 같다. `parentUpdate: cascade`만 적으면 `ON UPDATE CASCADE` 줄만 있다. `none`은 `NO ACTION`을 적는다. `set-default`는 PostgreSQL에서 `SET DEFAULT`, MySQL에서 `unsupported-action`이다. **자기 참조**: `parentUpdate`가 `cascade`와 `set-null`인 자기 참조 관계는 MySQL에서 `referential-action-limited` 경고와 DDL이고 PostgreSQL에서 문제가 없다. `parentDelete: cascade`인 자기 참조와 자기 참조가 아닌 `parentUpdate: cascade`는 MySQL에서도 문제가 없다. **`set-null`**: `nullable: false`인 두 컬럼 FK에 `parentDelete`와 `parentUpdate`가 둘 다 `set-null`이면 `set-null-not-null` 넷이다(동작마다, 컬럼마다). PK에 든 FK 컬럼(`nullable` 없음)도 걸린다. `childInsert: restrict`가 적힌 관계는 경고 하나와 FK다. 두 속성 키의 FK는 컬럼이 키의 속성 순서다. `parentKey`가 `alternate` 키면 그 컬럼을 참조한다. 자기 참조와 두 테이블의 고리가 오류 없이 나온다. 부모 PK가 `logical`, 부모 속성이 `logical`, 자식 속성이 `logical`인 세 모델은 각각 FR-08의 문구다. 부모 PK와 그 속성이 둘 다 `logical`이면 `foreign-key-not-physical`이 링크에 하나뿐이다. 서브타입 멤버의 FK에 `ON` 절이 없다. **타입**: 예제의 `address.cust_no`에 `physical.types: { mysql: int, postgresql: text }`를 적으면 `validateModel`이 통과하고 방언마다 `foreign-key-type` 경고 하나와 DDL이 나온다. 부모(이주되지 않음)가 `bigserial`이고 자식에도 `bigserial`이 옮겨 적힌 모델, 자식에 `BIGINT`를 적은 모델은 경고가 없다. 부모가 `" BIGSERIAL "`이고 자식이 `int8`이면 경고이고 문구가 FR-07의 예와 문자열로 같다(`"int8"`과 `"bigint"`). 참조만 되는 부모의 날것 타입도 같은 방법으로 견준다. 참조만 되는 부모의 컬럼이 논리 타입이고 `mapType`이 `unsupported`나 `note`를 주면(자식은 날것) 그 컬럼에 문제가 없고, `unsupported`이면 `foreign-key-type`도 없다. **다대다**: `scope: logical`이면 문제가 없다. `both`에 `resolvedBy`가 없는 것, `resolvedBy`의 엔터티가 `logical`인 것, 한 끝에서 오는 관계가 없는 것이 각각 FR-08의 세 문구다. 예제의 `product_has_tag`를 `scope: both`로 바꾼 모델은 문제가 없고, `product_tag`를 `linked` 스키마에 둔 모델도 문제가 없으며 그 테이블과 두 FK가 글에 없다 |
| AC-10 | FR-08, FR-12 | `core` 테스트 "문제와 드문 모양" | FR-08의 행마다 손으로 만든 모델 하나가 그 `code`, 심각도, "수", `file`, `path`, `message`를 내고(문자열로 같다) 오류면 `text`가 `''`다. 오류 둘(`no-type`과 `duplicate-name`)이 있는 모델은 둘 다 알린다. `positions`를 주면 `line`과 `column`이 그 `path`의 것이다. **순서**: 한 엔터티에 ID가 `a` 50개 뒤에 `1`인 것과 `2`인 것인 PK 속성 둘(`nullable` 없음, 물리명은 짧고 다르다)을 두고 `positions` 없이 부르면 `issues`가 정확히 둘이고 `message`가 같으며 `path`가 `/attributes/0`, `/attributes/1` 순이다(엔터티의 속성 순서를 뒤집어 만든 모델에서도 `path` 순이다). 여러 파일과 여러 `code`가 섞인 모델의 `issues` 전체가 FR-01의 순서로 적은 기대 배열과 `toEqual`이다. FR-12의 행마다: 검증 오류가 있는 모델들은 `issues`가 `invalid-model` 하나(`<n>`이 `validateModel`의 오류 수), `text`가 `''`, `counts`가 모두 0이다. `manifest`가 없는 모델도 같다(문구가 다르다). 빈 모델은 `text`가 머리말 세 줄(`-- dialect: mysql\n`으로 끝난다)이다. `dictionaries`가 던지는 getter인 모델에 던지지 않는다. 모델이 호출 전후로 `toEqual`이고 얼린 모델에도 된다 |
| AC-11 | FR-11 | `cli` 테스트 "export ddl"(`bin`을 자식 프로세스로) | 예제에 `--dialect postgresql`: 종료 0, stdout이 기준 파일의 바이트와 같고 stderr가 비어 있다. `--dialect=mysql`과 `--dialect mysql <dir>` 순서도 된다. `format/v0/examples`도 같은 stdout이다. 주석에 CR LF가 든 모델의 stdout에 그 두 바이트가 날것으로 있다. PK 속성의 `nullable`을 지운 사본: 종료 0, stdout에 DDL, stderr에 `…: warning: … [nullable-primary-key]` 한 줄이고 위치가 `loadModel`의 위치 색인과 같다. 타입 없는 속성을 더한 사본: 종료 1, stdout이 비고 stderr가 `… [no-type]`, 빈 줄, `1 error(s)`다. 스키마 오류가 있는 사본: 종료 1, 그 오류 줄과 `1 error(s)`이고 `[invalid-model]`이 없다. 모델 둘인 폴더: 종료 2, `Several models in <dir> (2): a, b; give one model folder`. 넷이면 셋과 `, …`. FR-11의 사용법 사례마다(`export`, `export sql x`, `export ddl`, `export ddl a b --dialect mysql`, `export ddl a`, `export ddl a --dialect`, `export ddl a --dialect=`, `export ddl a --dialect mysql --dialect mysql`, `export ddl a --out f --dialect mysql`) 종료 2와 그 한 줄. `--dialect oracle`은 `Unknown dialect: oracle. …`. 없는 폴더는 `Not a folder: …`. DDL이 수백 KB가 되는 큰 모델에서(예제의 6.5 KB는 파이프 버퍼에 다 들어가 `EPIPE`가 나지 않는다. `validate.test.ts`의 "closed output" 테스트와 같은 방법) stdout을 첫 조각 뒤에 닫으면 스택이 없고 stderr가 비어 있다. `validate`와 `check-naming`의 예제 출력과 종료 코드가 전과 같다 |
| AC-12 | FR-13 (백로그 2) | `pnpm test:db`(CI의 작업 `db`) | PostgreSQL 17.11과 MySQL 8.4.13에서 FR-13의 1, 2, 3이 통과한다. 접속할 수 없으면 실패한다. 테스트 출력에 두 서버의 `version()`이 있다. 루트 `package.json`의 `scripts.test`와 `vitest.config.ts`가 병합 기준과 같고, `pnpm test`가 돈 파일 목록에 `.dbtest.ts`가 없다. `packages/core/dist`에 `pg`나 `mysql2`를 가져오는 파일이 없다 |
| AC-13 | FR-04, FR-14 | `core` 테스트 "DDL 일의 양", 시간 테스트 `*.perf.test.ts` | **일의 양**(바꿔치기한 `noteWork`가 센 칸): 엔터티 500개와 1,000개(FR-14의 모양), 컬럼 1,000개와 2,000개인 테이블 하나(전부가 키 하나에 든다), 한 부모의 자식 1,000개와 2,000개, 같은 컬럼명 1,000쌍과 2,000쌍에서 두 배일 때 2.2배 이하이고 0이 아니다. **사전 파일**: 속성 3,000개가 같을 때 사전 파일(도메인 하나씩)이 200개인 모델과 400개인 모델에서 색인을 얻는 내부 함수(`indexOf`)가 각각 **한 번** 불리고, DDL용 종류의 칸이 같다. **글의 길이**: 주석이 1,000자와 2,000자인 컬럼 1,000개에서 DDL용 칸이 2.2배 이하다. **시간**(준비 1회 뒤 5회 중 가장 빠른 것): FR-14의 모델에서 방언마다 1,000 ms 미만이고 `counts`가 `{ tables: 1000, columns: 15000, primaryKeys: 1000, uniqueKeys: 0, indexes: 1000, foreignKeys: 999 }`, `issues`가 `[]`다 |
| AC-14 | FR-15, FR-16 | `pnpm test`, 병합 기준 커밋과의 `git diff` | FR-15의 표에 적은 테스트가 새 문구와 더한 것(새 공개 이름, 번들의 `exportDdl` 단계)을 단언하고 나머지 F02~F05 테스트는 단언이 그대로다. `format/`, `packages/core/src/generated/`, `packages/core/src/validate/`에 차이가 없다. 네 스펙과 `docs/format-v0.md`, `CLAUDE.md`, 백로그가 FR-15, FR-16대로 고쳐져 있다. 새 공개 이름이 `@erdmaker/core`에서 가져와진다 |
| AC-15 | 전체 | `pnpm build && pnpm test && pnpm lint && pnpm validate:format` | 모두 성공이다. `packages/core/package.json`과 `packages/cli/package.json`의 `dependencies`가 그대로이고, F02의 브라우저 번들 테스트(`cli/src/bundle.test.ts`)가 번들 안에서 `exportDdl`을 부르는 단계를 더한 채로 통과한다(FR-15의 표) |

## 7. 구현할 때 확인할 것

- 2장의 수와 부록 C의 글은 임시 스크립트의 답이다. 구현으로 다시 확인하고, 다르면 같은 조건을 검사하도록 고친다(조건을 낮추지 않는다). 기준 파일은 구현의 출력을 눈으로 부록과 견준 뒤에 둔다.
- 임시 스크립트가 돌린 것은 예제의 내보내기(인용, 순서, 만든 이름, 두 DBMS에 넣기와 행 넣기)와 규칙 하나하나의 문장이다. **표 모델(FR-13의 3)은 만들어 돌리지 않았다.** 자동 증가와 리터럴 기본값의 칸들은 손으로 쓴 문장으로 봤다.
- 부록의 "확인" 칸이 **기억**인 것은 문서나 실행으로 확인하지 않았다. 웹의 공식 문서는 보지 않았다.
- **확인하지 않은 것**: MySQL에서 인덱스·FK 이름이 공백으로 끝나도 되는지(스키마·테이블·컬럼만 봤다). MySQL 키의 컬럼 수 한도(리뷰가 말한 16). `float`의 24·25 경계. PostgreSQL 16과 MySQL 8.0의 어떤 동작도(맞는다고 말하지 않는다).
- MySQL 8.4.13의 `SET DEFAULT`: 리뷰는 문서가 "InnoDB가 거부한다"고 적었다고 지적했다. 컨테이너에서는 `CREATE TABLE … ON DELETE SET DEFAULT`가 받아들여져 `referential_constraints.delete_rule`이 `SET DEFAULT`였고, 부모 행의 삭제가 그 FK의 오류 1451로 거부됐다. 어느 쪽이든 모델의 뜻대로 동작하지 않으므로 방언은 `undefined`를 돌려준다. AC-12에 넣지 않는다(낼 수 없는 문장이다).
- `main.ts`의 `Output`은 한 줄씩 `oneLine`을 거쳐 쓴다. DDL은 `Output`의 모양을 바꾸지 않고(필수 멤버를 더하면 `main.test.ts`가 타입 검사에서 깨진다) 줄로 나눠 `oneLine` 없이 `output.out`에 넘긴다. 닫힌 출력의 처리(`cli`의 `stopped`)는 그 길에서 그대로 거친다.
- 색인에는 `domainSources`를 따로 둔다(FR-04). F05의 색인 테스트는 바뀌지 않는다. 고치는 `command/dictionary/dictionary-index.ts`는 `command/source-guard.test.ts`의 검사를 받는다. CI의 작업 `db`가 실제로 걸리는 시간은 첫 PR에서 본다.
- F07(가져오기)이 기대는 것: 이름은 인용돼 글자 그대로다. 주석이 논리명이다. MySQL의 PK에는 이름이 없다. `none`은 `NO ACTION`으로 적히고 절이 없는 것과 다르다. MySQL의 식 기본값은 괄호 안에 있다. 이주된 컬럼의 `bigserial`·`AUTO_INCREMENT`는 자동 증가를 뗀 타입으로 나간다. F07은 이것을 받아 [F07 스펙](./ddl-import.md)(2장, FR-11의 왕복과 기준 DDL)에 적었다.
- 스펙의 모순을 보면 구현을 멈추고 보고한다(결정 기록 D-00).

## 8. 알려진 한계

- **PostgreSQL의 이름이 대소문자를 가린다.** 언제나 인용하므로 예제의 테이블은 `"ORDERS"`로 생기고, 손으로 쓰는 질의도 `SELECT * FROM "ORDERS"`처럼 인용해야 한다(`select * from orders`는 찾지 못한다). 소문자 물리명(`orders`)을 쓰는 모델은 인용 없이도 불린다. 인용을 끄는 설정은 없다(9장).
- **형식에 없는 것은 날것 타입으로만 적는다.** 시간대가 있는 시각, 자동 증가, 열거형, 부호 없는 정수. FK 컬럼에서 자동 증가를 떼는 것은 부록 B의 닫힌 표뿐이다: `GENERATED … AS IDENTITY`나 `DEFAULT nextval(…)`을 타입 글자에 적은 PK, 따옴표나 주석 표시가 든 타입 글자의 PK를 참조하는 컬럼은 경고와 함께 그대로 나가고 틀린 DDL이 될 수 있다.
- **날것 타입과 기본값의 식은 뜻을 모른다.** 적힌 그대로 들어가고 틀리면 DBMS가 거부한다. 다른 DBMS의 문법으로 적은 식은 고쳐지지 않는다. MySQL에서 `datetime(3)`의 기본값은 `CURRENT_TIMESTAMP(3)`이어야 하는데 맞춰 주지 않는다. `ON UPDATE CURRENT_TIMESTAMP`는 기본값의 식에 적을 수 없고(괄호 안에 들어가 깨진다) 날것 타입 글자에 적는다(`datetime ON UPDATE CURRENT_TIMESTAMP`. 확인했다). 날것 타입은 `key-type`, `default-type`, MySQL의 괄호 리터럴도 적용받지 않는다. 아는 타입에서도 글 기본값의 내용과 수의 크기·자릿수는 보지 않는다(`date`의 `'x'`는 두 DBMS가 거부하고, `decimal(5,1)`의 `1.25`는 둘 다 `1.3`으로 만든다. 확인했다). FK 두 쪽의 타입은 글자로만 견줘 경고한다: 같은 타입의 다른 철자에 헛경고가 나고, 철자가 같아도 DBMS가 거부하는 것은 잡지 못한다.
- **유효값이 DB에서 지켜지지 않는다**(결정 10). 서브타입의 구분자·완전성·배타성도 같다.
- **참조 동작은 둘뿐이다.** MySQL은 `set-default`를 내보내지 못하고 자기 참조의 갱신 연쇄를 하지 않는다(경고). 고리를 도는 연쇄와 MySQL의 연쇄 깊이 한도는 보지 않는다.
- **스키마, 데이터베이스, `linked` 테이블을 만들지 않는다.** 없으면 글이 실패한다(FR-09의 전제). 스키마가 적히지 않은 테이블이 접속의 기본 스키마에서 다른 테이블과 겹치는지는 경고까지만 한다.
- **MySQL의 행 크기와 키 길이를 보지 않는다.** 엔진, 문자 집합, 행 형식에 달려 있고 모델이 그것을 갖지 않는다. 타입 하나로는 되지만 테이블로는 거부되는 예(확인했다): NULL을 허용하는 `varbinary(65533)` 하나(행 크기 65,535바이트), utf8mb4에서 `varchar(769)`의 PK(키 3,072바이트. 768은 된다). `varchar`의 한도 16,383은 utf8mb4일 때의 것이다. 컬럼이 많은 키의 한도도 보지 않는다.
- **MySQL의 이름 공간은 조심스러운 쪽이다.** 대소문자만 다른 두 테이블명은 `lower_case_table_names = 0`인 서버에서는 함께 만들어지지만 오류로 본다. FK와 같은 이름의 인덱스가 그 FK의 컬럼을 받치는 경우도 오류로 본다. 반대로 MySQL이 같게 보는 다른 글자(악센트)는 잡지 못한다.
- **서버 설정에 기대는 이스케이프.** `NO_BACKSLASH_ESCAPES`인 MySQL에서는 역슬래시가 든 주석과 기본값이 두 배가 되고, `standard_conforming_strings`를 끈 PostgreSQL에서는 역슬래시가 이스케이프로 읽힌다. `mysql` 명령줄 클라이언트는 `--binary-mode` 없이 글 안의 CR LF를 LF로 바꾼다(확인했다).
- **오류 하나가 전체를 막는다.** 일부만 내는 길은 없다. **모델 하나만 내보낸다.**
- **FK를 뒤에 더할 수 없는 DBMS는 이 인터페이스로 만들 수 없다**(SQLite).
- **`exportDdl`은 `validateModel`을 매번 돈다.** 편집기가 이미 가진 검증 결과를 넘겨받는 길이 없다.
- **날것 타입의 MySQL 컬럼에 글 기본값을 괄호 없이 적는다.** 괄호로 감싸는 것은 아는 타입의 글자가 `longtext`, `longblob`, `json`인 컬럼뿐이라(FR-09), 날것 타입 `json`에 글 기본값을 주면 `DEFAULT 'x'`가 나가고 MySQL이 거부한다. 날것 타입의 뜻을 보지 않는다는 1장의 약속 안이다. 그런 컬럼에는 식 기본값(`{ expression: "'x'" }`, MySQL에서 `DEFAULT ('x')`)을 적는다.
- **이주된 컬럼의 기본값은 부모를 따르지 않는다.** 자식 속성에 적힌 것과 자식 속성의 도메인으로 정한다.

## 9. 열린 질문

범위 밖이라 넣지 않았다. 답이 필요하면 따로 정한다.

1. **형식에 자동 증가와 시간대를 적을 자리.** 형식을 바꾼다면 속성에 `identity: true` 같은 키와 `datetime`의 `timeZone: true`가 필요하고 F04의 이주가 `identity`를 옮기지 않아야 한다. 그러면 부록 B의 글자 고치기가 필요 없어진다. 형식의 `default`에 `null`을 적을 자리도 없다. 이 스펙은 형식을 바꾸지 않는 쪽으로 적었다.
2. **`CHECK` 제약**(유효값, 구분자). F07이 가져온 `CHECK`를 모델에 담을 수 있게 된 뒤에 낼지, 속성마다 고를지. F07은 `CHECK`를 가져오지 않고 경고한다(`constraint-ignored`). `CHECK`에서 `validValues`를 만드는 것은 [F07 스펙](./ddl-import.md) 9장의 2다.
3. **`--dialect`가 없을 때 `targets`의 첫 항목 쓰기**와 `targets`에 없는 방언의 경고.
4. **`--out <file>`과 여러 모델의 내보내기.**
5. **MySQL의 엔진·문자 집합·콜레이션.** 형식에 적을 자리가 생기면 행 크기와 키 길이도 볼 수 있다.
6. **`CREATE SCHEMA`를 내는 선택 인자**(2026-12-25부터 글은 그대로 두고 `ddlPrerequisites`가 필요한 것을 알린다: [user-review](./user-review.md))와 `linked` 테이블을 개발용으로 함께 만드는 선택 인자. 접속의 기본 스키마를 인자로 받아 `ambiguous-schema`를 오류나 통과로 가르는 것.
7. **PostgreSQL에서 인용을 줄이는 선택**(소문자로 접어도 되는 모델용). MySQL의 `boolean`과 `uuid`를 다른 타입으로 내는 선택.
8. **만든 이름의 모양.** 지금은 `<테이블명>_<ID>`이고 예제가 손으로 적은 이름은 `PK_CUSTOMER` 꼴이라 한 글에 두 모양이 섞인다.
9. **오류가 있어도 나머지를 내는 길**과 다른 버전(PostgreSQL 16, MySQL 8.0)의 CI.
10. **F15(DBML, 정의서)가 FR-02의 중간 표현을 함께 쓸지.**
