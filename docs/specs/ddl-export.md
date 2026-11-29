# F06 `ddl-export` 스펙

작성: 2026-11-29 · 기준 문서: [stage1-backlog.md](../stage1-backlog.md) F06, [format-v0.md](../format-v0.md), [core-dictionary.md](./core-dictionary.md)(F05), [core-relationships.md](./core-relationships.md)(F04), [core-commands.md](./core-commands.md)(F03), [core-model-io.md](./core-model-io.md)(F02), [결정 기록](../decisions/ddl-export.md), `CLAUDE.md`

- **상태**: Draft
- **브랜치**: `feature/ddl-export`
- **분량**: 3일

"F05 FR-06"처럼 적은 것은 그 스펙의 절이고, 접두 없는 `FR-`와 `AC-`는 이 문서의 것이다. **방언**은 DBMS 하나의 DDL 문법을 맡는 객체(FR-02)이고, **링크**는 F04의 뜻 그대로 다대다가 아닌 관계와 서브타입 멤버다.

## 1. 목적

모델의 물리 쪽을 MySQL과 PostgreSQL의 `CREATE TABLE` 스크립트로 내보낸다. 같은 모델은 언제나 같은 바이트가 되고, 모델이 말하는 것을 DDL로 옮길 수 없으면 틀린 DDL을 내는 대신 이유를 알리고 내지 않는다. DBMS마다 다른 것은 방언 객체 하나에 모아 세 번째 DBMS를 코어 수정 없이 더할 수 있게 한다.

## 2. 지금 상태

- DDL을 만드는 코드는 없다. `packages/core/src/index.ts`의 공개 이름에 DDL에 관한 것이 없고, CLI는 `validate`와 `check-naming` 둘이다(`packages/cli/src/main.ts`의 `COMMAND_USAGE`).
- 타입은 F05의 `resolveType(model, attribute, dbms)`가 푼다(`packages/core/src/command/dictionary/resolve.ts`). 속성의 `physical.types[dbms]`, 도메인의 `physicalTypes[dbms]` 순으로 찾아 `kind: 'physical'`(DDL에 그대로 들어가는 글)을, 없으면 `kind: 'logical'`(논리 타입)을, 타입이 없으면 `kind: 'none'`을 돌려준다. 논리 타입을 DBMS 글자로 바꾸는 표와 `none`의 처리, 도메인의 `default`·`validValues`가 속성에 미치는 것은 F06으로 넘어와 있다(F05 FR-06, 8장).
- 형식의 논리 타입은 `base` 열한 가지와 `length`, `precision`, `scale`뿐이다(`format/v0/schema/common.schema.json`의 `dataType`). **시간대, 자동 증가(identity), 열거형을 적는 자리는 형식에 없다.** 세 매개변수는 스키마상 어느 `base`에나 적을 수 있다(`integer`에 `length`도 스키마를 통과한다).
- 검증기가 이미 보장하는 것(`packages/core/src/validate/rules/`): ID의 유일함(`R01`), 모든 참조(`R02`), PK 하나 이하(`R03`), 링크마다 부모 키의 속성 하나가 자식 속성 정확히 하나로 이주하고 `parentKey`는 `alternate` 키라는 것(`R04`), 식별 이주 속성이 자식 PK에 든다는 것(`R05`), 속성과 링크의 `scope`가 엔터티를 넘지 않는다는 것(`R08`), 스키마 이름(`R10`), 한 스키마 안의 테이블명(`R11`).
- 검증기가 보지 **않는** 것(코드를 읽어 확인했다): 한 엔터티 안의 컬럼명 겹침(F03 스펙 8장이 "F06에서 정한다"고 적었다). `R11`은 `physical.name`이 없는 엔터티를 세지 않고 대소문자를 가려 견준다(`rules/index.ts`의 `physicalIssues`). 키의 `scope`와 그 속성의 `scope`가 맞는지, PK 속성의 `nullable`, 식별자의 길이와 예약어는 어떤 규칙도 보지 않는다. F04 스펙 8장은 다섯 가지를 "F06이 내보낼 때 오류로 알릴 것"으로 넘겼다: 물리 관계의 부모 키 속성이 논리 전용인 것, 한 테이블의 같은 컬럼명, `nullable: false`인 FK의 `set-null`, 부모 속성의 `scope`가 관계보다 좁은 것, 다대다의 `resolvedBy`가 실제 연관 엔터티·관계와 맞지 않는 것.
- CLI의 출력은 한 줄씩 `oneLine`을 거친다(`main.ts`의 `Output`). DDL은 여러 줄이고 글 리터럴 안에 줄바꿈이 들 수 있어 그 길로 쓸 수 없다(FR-11).
- Node용 어댑터는 연 폴더 밖의 사전 폴더(`../dictionary`)를 읽는다(`packages/cli/src/validate.test.ts`의 "a dictionary folder outside the model"). 그래서 공용 사전을 쓰는 모델도 모델 폴더 하나를 열어 내보낼 수 있다.
- **돌려 본 것**(2026-11-29, WSL2, Node 22.23.3, Docker 29.2.1. 빌드돼 있던 `packages/core/dist`(마지막 커밋은 문서뿐이라 소스와 같다)와 이 스펙의 규칙을 옮긴 임시 스크립트. 구현은 아직 없다).
  1. 예제 `format/v0/examples/shop`: `loadModel`과 `validateModel`의 문제 0개. 엔터티 10개가 모두 테이블이고(논리 전용 엔터티 없음) 속성 36개 가운데 `order.total_amt` 하나가 `scope: logical`이라 컬럼은 35개다. `nullable: false`가 29개, `default`가 있는 컬럼이 2개(`order.created_at`의 식, `order_item.qty`의 `1`), PK 10개, `alternate` 키 3개, `inversion` 키 1개. FK는 12개다: 관계 11개에서 다대다 하나(`product_has_tag`, `scope: logical`)를 뺀 10개와 서브타입 멤버 2개. PK 속성 가운데 NULL을 허용하는 것은 없다.
  2. `resolveType`: `postgresql`은 `physical` 19개와 `logical` 16개, `mysql`은 `physical` 18개와 `logical` 17개(차이는 `product.spec`: PostgreSQL에만 `jsonb`가 적혀 있다). `none`은 어느 쪽에도 없다. `logical`인 것은 `string`(길이 1, 10, 100, 200, 320), `integer`, `decimal(15, 2)`, `datetime`, `date`, `json`이다.
  3. 임시 생성기가 낸 예제 DDL: PostgreSQL 68문장(`CREATE TABLE` 10, `CREATE INDEX` 1, `COMMENT ON` 45, `ALTER TABLE` 12), 182줄, 6,126바이트. MySQL 22문장(`CREATE TABLE` 10, `ALTER TABLE` 12), 137줄, 4,767바이트. 이름이 적혀 있지 않아 FR-06으로 만든 이름이 22개다(PK 9, `alternate` 2, FK 11).
  4. 두 글을 `postgres:17`(17.11)과 `mysql:8.4`(8.4.13) 컨테이너의 빈 데이터베이스에 그대로 넣어 오류 없이 끝났고, 카탈로그가 1의 수와 같았다: 테이블 10, 컬럼 35, NOT NULL 29, PK 10, UNIQUE 3, FK 12, PostgreSQL의 주석 45개, MySQL의 컬럼 주석 35개.
  5. 부록 A의 표와 FR-08의 여러 행은 같은 두 컨테이너에 문장을 넣어 확인했다(행마다 표시했다). 그 가운데 예상과 달랐던 것: MySQL 8.4.13은 `ON DELETE SET DEFAULT`를 받아 카탈로그에 그대로 적지만 부모 행을 지울 때는 막는다(`NO ACTION`처럼 군다). PostgreSQL 17은 `numeric(5,6)`(자릿수보다 큰 소수 자릿수)을 받는다.
  6. 엔터티 1,000개(속성 15개씩, 관계 999개)의 메모리 모델에서 `validateModel` 79 ms, 15,000번의 `resolveType`과 줄 만들기 12 ms.

## 3. 범위

**포함**: 순수 함수 `exportDdl`과 방언 인터페이스 `DdlDialect`, 내장 방언 둘(`mysql`, `postgresql`). 테이블, 컬럼, 타입, NULL 여부, 기본값, PK·AK·인덱스, FK와 참조 동작, 주석. `scope: logical` 객체의 제외. 내보낼 때의 오류와 경고(FR-08): F04가 넘긴 NULL 허용 PK 속성의 문구, F05가 넘긴 논리 타입 표와 타입 없는 속성의 처리. 프로젝트에서 읽어 내보내는 `exportDdlProject`. CLI `erdmaker export ddl <dir> --dialect <mysql|postgresql>`. 실제 MySQL과 PostgreSQL에 넣어 카탈로그로 확인하는 테스트와 그 CI 작업.

**제외**:

- ALTER·마이그레이션 생성, 트리거, 뷰, 다른 DBMS(백로그).
- `CHECK` 제약(유효값, 서브타입 구분자), `CREATE SCHEMA`·`CREATE DATABASE`, `DROP`, 테이블 옵션(엔진, 문자 집합, 테이블스페이스), 부분·함수·내림차순 인덱스, 지연 제약. 형식에 적을 자리가 없거나 백로그의 범위 문장에 없다(9장).
- 파일로 쓰기(`--out`), 여러 모델을 한 번에 내보내기, `model.yaml`의 `targets`로 방언을 고르기(9장).
- 형식, 검증 규칙, 예제의 변경. 없다(FR-16).
- MCP `generate_ddl`(F08)과 화면에 붙이기.

## 4. 정한 것

번호는 결정 기록에 옮길 때 쓰는 것이다. "버린 안"이 `—`이면 다른 쓸 만한 안이 없었다.

| # | 항목 | 선택 | 버린 안 | 이유 |
| --- | --- | --- | --- | --- |
| 1 | API의 모양 | 코어의 순수 함수 `exportDdl(model, dialect, positions?)`. 방언은 **객체**로 받는다. 결과는 글, 문제 목록, 수 | 방언 이름을 받고 코어 안의 등록부에서 찾는 것(`registerDialect`) | 객체로 받으면 세 번째 방언이 코어 밖에서 만들어져 그대로 넘어온다. 등록부는 바뀌는 전역 상태다 |
| 2 | 검증과의 관계 | `exportDdl`이 먼저 `validateModel`을 부르고 오류가 하나라도 있으면 내보내지 않는다(`invalid-model`) | 검증 없이 읽을 수 있는 만큼 내보내는 것 | 끊긴 참조, 겹친 ID, 깨진 필드마다 DDL에서의 뜻을 따로 정하지 않아도 된다. 앞선 기능의 스펙 구멍이 거기서 났다. 비용은 1,000 엔터티에서 약 80 ms다(2장) |
| 3 | 오류가 있을 때의 글 | 내보내기 오류가 하나라도 있으면 `text`는 `''`다. 경고만 있으면 글이 나온다 | 오류가 난 객체만 빼고 나머지를 내는 것 | FK나 컬럼이 조용히 빠진 스크립트가 DB에 들어가는 것이 가장 나쁜 결과다 |
| 4 | 오류와 경고의 기준 | **모델이 말하는 것을 그 방언의 DDL로 옮길 수 없으면 오류**, DBMS가 뜻을 하나로 정해 주어 DDL이 그 뜻을 그대로 적으면 경고, 형식이 뜻을 정해 둔 제외(`scope`)는 조용히 | 조건마다 따로 정하는 것 | FR-08의 표가 이 한 문장에서 나온다 |
| 5 | NULL 허용 PK 속성(F04에서 넘어옴) | 경고 `nullable-primary-key`. 그 컬럼은 `NOT NULL`로 낸다 | 오류로 막는 것 | 두 DBMS 모두 PK 컬럼을 NOT NULL로 만든다(2장에서 확인). F04가 일부러 받는 모델이라 내보내기를 막지 않는다 |
| 6 | 타입 없는 속성(F05에서 넘어옴) | 오류 `no-type` | 정해 둔 타입(`text` 등)으로 내는 것 | 코어가 타입을 지어내지 않는다 |
| 7 | 타입의 우선순위 | `resolveType(model, attribute, dialect.id)` 그대로: 속성의 `physical.types`, 도메인의 `physicalTypes`, 그다음 논리 타입을 방언의 `mapType`으로 | — | F05가 정한 순서다. 두 번 적지 않는다 |
| 8 | 방언이 옮길 수 없는 타입 매개변수 | 범위를 넘으면 오류 `unsupported-type`, 뜻이 달라지면 경고 `type-approximated`, 그 `base`에 뜻이 없는 매개변수는 경고 `type-parameter-ignored`와 함께 버린다 | 조용히 줄이거나 버리는 것 | 결정 4 |
| 9 | 도메인의 `default` | 속성에 `default`가 없고 속성의 `domain`이 있으면 도메인의 `default`를 쓴다. 속성의 것이 있으면 그것만 쓴다 | 도메인의 것을 쓰지 않는 것 | 도메인은 타입과 함께 기본값을 정하는 자리다(F05 8장이 넘긴 물음) |
| 10 | `validValues`와 `CHECK` | `CHECK`를 만들지 않는다. 속성과 도메인의 `validValues`는 DDL에 나가지 않는다 | `CHECK (col IN (…))`를 내는 것(MySQL은 8.0.16부터 지킨다) | 백로그의 범위 문장에 없다. 있던 DB에 없던 제약이 생겨 데이터를 거부하게 된다(9장) |
| 11 | 문장의 순서 | 테이블을 스키마 이름, 테이블명의 코드 단위 순으로 모두 만든 뒤, FK를 모두 `ALTER TABLE … ADD CONSTRAINT`로 더한다 | 의존 순서로 늘어놓고 FK를 `CREATE TABLE` 안에 두는 것 | 자기 참조와 고리가 있어도 되고 순서가 모델의 목록 순서에 달려 있지 않다 |
| 12 | 식별자 인용 | 방언이 정한다. MySQL은 언제나 역따옴표, PostgreSQL은 필요할 때만 큰따옴표(평범한 이름이 아니거나 예약어일 때) | 둘 다 언제나 인용 | PostgreSQL에서 대문자 이름을 인용하면 그 뒤의 모든 질의가 따옴표를 써야 한다. MySQL은 인용해도 뜻이 같고 예약어 목록이 필요 없다 |
| 13 | 물리명이 없을 때 | 테이블과 컬럼은 그 객체의 `id`를 그대로 쓰고 경고 `physical-name-missing` | 오류로 막는 것. 조용히 쓰는 것 | ID는 유일하고 바뀌지 않는다. 논리명만 적은 초기 모델도 내보낼 수 있다 |
| 14 | 키·FK 이름이 없을 때 | `<테이블명>_<키 ID>`, `<자식 테이블명>_<링크 ID>`로 만든다. 경고는 없다 | DBMS가 짓게 이름을 빼는 것 | DBMS가 지은 이름은 버전에 달려 있다. 만든 이름은 유일하고(ID가 유일하다) 대소문자를 바꾸지 않아 결정적이다 |
| 15 | 긴 식별자 | 방언의 한도를 넘으면 오류 `identifier-too-long`. 자르지 않는다(만든 이름도) | 잘라서 내는 것 | 자른 이름은 서로 겹칠 수 있고, PostgreSQL은 스스로 잘라 카탈로그가 모델과 달라진다(2장에서 확인) |
| 16 | 이름의 겹침 | 한 테이블의 컬럼명, 방언이 한 이름 공간이라고 한 것들(FR-02의 `nameGroups`)을 ASCII 대소문자를 접어 견준다. 겹치면 오류 `duplicate-name` | 글자 그대로 견주는 것 | MySQL은 컬럼명의 대소문자를 가리지 않고, PostgreSQL은 인용하지 않은 이름을 소문자로 접는다 |
| 17 | 스키마 | `physical.schema`가 있으면 `스키마.테이블`로 적는다. `CREATE SCHEMA`와 `CREATE DATABASE`는 내지 않는다 | 스키마를 만드는 문장을 앞에 두는 것 | 만드는 데 필요한 것(소유자, 문자 집합, 권한)이 모델에 없다 |
| 18 | `role: linked` 스키마의 엔터티 | 테이블을 만들지 않는다. 우리 테이블에서 그 테이블로 가는 FK는 낸다. 그 테이블이 자식인 FK는 내지 않는다 | 다른 테이블처럼 만드는 것 | 형식이 "다른 시스템의 스키마"라고 정했다. 남의 테이블을 만들거나 고치지 않는다 |
| 19 | MySQL의 테이블 옵션 | 내지 않는다(`ENGINE`, `CHARSET`, `COLLATE` 없음) | `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`를 고정으로 붙이는 것 | 형식에 적을 자리가 없고, 고정 값은 그 데이터베이스가 정해 둔 기본값을 덮는다. MySQL 8의 기본값이 InnoDB와 utf8mb4다(2장의 컨테이너에서 확인) |
| 20 | 주석 | 테이블과 컬럼의 주석은 논리명(`name`)이다. `definition`은 내지 않는다 | `definition`을 내거나 둘을 이어 붙이는 것 | F07이 주석을 논리명 후보로 읽는다. 내보낸 것을 다시 가져오면 논리명이 돌아온다 |
| 21 | 참조 동작 | `parentDelete`와 `parentUpdate`만 `ON DELETE`·`ON UPDATE`가 된다. 나머지 네 키가 적혀 있으면 경고 `referential-action-not-expressed`. 방언에 없는 동작은 오류 | 네 키를 조용히 버리는 것 | 나머지는 트리거로만 지킬 수 있고 트리거는 범위 밖이다 |
| 22 | 물리 다대다 | `scope`가 `logical`이 아닌 다대다는 `resolvedBy`의 엔터티와 두 끝에서 오는 물리 관계가 있어야 한다. 없으면 오류 `many-to-many-unresolved` | 경고만 하고 빼는 것 | 물리 모델에 있다고 적은 관계가 DDL에 없으면 결정 4의 오류다. 문구가 고칠 두 길(`resolvedBy`, `scope: logical`)을 말한다 |
| 23 | 서브타입 | 엔터티마다 테이블 하나, 멤버마다 멤버 PK에서 슈퍼타입 PK로 가는 FK 하나. `discriminator`, `completeness`, `exclusivity`는 내지 않는다 | 통합·분리 변환 | 서브타입의 물리 변환은 형식 v0에 없다(`format-v0.md` "v0에 넣지 않은 것") |
| 24 | "같은 모델"의 뜻 | 항목들의 **내용**이 같은 모델. 목록 안의 항목 순서(엔터티·관계·서브타입·사전), 객체의 키 순서, 파일 경로, DDL에 나가지 않는 필드가 달라도 같은 바이트다. 속성·키·키의 속성 순서는 내용이다 | 메모리 객체가 같은 순서일 때만 같은 것 | 폴더를 읽는 순서와 손으로 고친 키 순서가 DDL을 바꾸면 Git diff가 생긴다 |
| 25 | 머리말 | 세 줄: 도구 이름, 모델 ID, 방언 ID. 시각과 도구 버전은 없다 | 생성 시각을 적는 것 | 바이트가 같아야 한다 |
| 26 | CLI의 출력 | DDL은 stdout에만 쓴다. `--out`은 없다 | `--out <file>`로 파일에 쓰는 것 | 셸의 `>`로 충분하고, 파일을 쓰지 않으면 덮어쓰기와 경로의 규칙이 필요 없다(9장) |
| 27 | 모델이 여럿인 폴더 | 종료 2로 거부하고 모델 폴더들을 알려 준다. 모델 폴더 하나를 주면 된다 | 모델마다 이어 붙이는 것. 모델을 고르는 인자 | 한 스크립트에 두 모델을 섞으면 이름이 겹칠 수 있다. 공용 사전을 쓰는 모델도 모델 폴더로 열린다(2장) |
| 28 | `--dialect` | 반드시 준다 | 없으면 `model.yaml`의 `targets` 첫 항목을 쓰는 것 | 백로그의 명령 모양이다. 필수 인자를 나중에 선택으로 바꾸는 것은 호환된다(9장) |
| 29 | CLI의 종료 코드 | 0은 DDL을 냈음, 1은 검증 오류나 내보내기 오류가 있어 내지 않았음, 2는 실행하지 못함 | 경고가 있으면 1 | `validate`·`check-naming`과 같은 뜻이다(경고는 상관없다) |
| 30 | 실제 DB 테스트 | `pg`와 `mysql2`로 접속하는 테스트를 `pnpm test`와 따로 둔다(`pnpm test:db`). CI는 서비스 컨테이너 둘을 띄운 별도 작업에서 돌린다 | PGlite와 MySQL 컨테이너. Vitest에서 testcontainers. `pnpm test` 안에서 도는 것 | `pnpm test`가 Docker 없는 컴퓨터에서 그대로 통과한다. 두 DBMS를 같은 방법으로 본다(FR-13) |
| 31 | DB 버전 | PostgreSQL 17과 MySQL 8.4(LTS) | 여러 버전의 행렬 | 2장에서 돌려 본 버전이다. 행렬은 CI 시간을 곱한다(9장) |
| 32 | 한도와 시간 | 일은 모델 크기에 선형(정렬만 n log n). 엔터티 1,000개 × 속성 15개에서 `exportDdl` 1,000 ms 미만 | — | 2장의 값(약 0.1 s)에 CI의 느림을 더했다 |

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

- 차례: (1) `model.manifest`가 없거나 `validateModel(model)`에 오류(`severity: 'error'`)가 있으면 `invalid-model` 하나만 돌려준다(FR-12). (2) FR-03~FR-07로 물리 모델을 읽어 방언과 상관없는 중간 표현(`DdlTable`, `DdlForeignKey`)을 만들며 FR-08의 문제를 모은다. (3) 오류가 없으면 방언에게 문장을 받아 FR-09대로 잇는다.
- `counts`는 낸 것의 수다: 만든 테이블, 그 컬럼, PK, `alternate` 키, `inversion` 키, FK. 오류가 있으면 모두 0이다. 예제에서 10, 35, 10, 3, 1, 12다.
- `positions`를 주면 `validateModel`과 같은 방법으로 `line`과 `column`을 채운다. 문제의 순서는 `file`, 위치 없는 것 먼저, `line`, `column`, `code`, `message`다(`validate/issues.ts`의 `compareIssues`와 같은 차례, 글은 코드 단위 순).
- **순수하다.** 모델을 바꾸지 않고, 시계·환경 변수·로캘·난수·파일을 읽지 않는다. Node API를 쓰지 않는다(코어의 기본 진입점에 든다). 결과는 부를 때마다 새 객체다.
- **던지지 않는다.** 방언의 함수가 던지거나 글이 아닌 것을 돌려줘도 예외가 밖으로 나가지 않고 `internal` 오류 하나와 `text: ''`가 된다. 지원하는 입력은 F05 FR-03과 같다(JSON 값만 담은 모델).
- `dialect.id`가 `model.yaml`의 `targets`에 있는지는 보지 않는다(F05 FR-06과 같다).
- `exportDdlProject(fs: FileSystemAdapter, dir: string, dialect: DdlDialect): Promise<DdlProjectResult>`. `DdlProjectResult`는 `{ issues: Issue[]; models: (ModelResult & { ddl?: DdlExport })[] }`이고 `validateProject`의 결과와 값이 같다. `ddl`은 **자기 `issues`에 오류가 없는 모델에만** 있다(그 모델의 `exportDdl(model, dialect, positions)`). `checkNamingProject`와 같은 모양이다(`project/naming.ts`). 모델은 한 번씩만 읽고 어댑터의 실패는 거부한다.

### FR-02 방언 인터페이스

```ts
interface DdlDialect {
  /** resolveType에 주는 DBMS 키이고 머리말에 적힌다. 형식의 dbms 패턴(^[a-z][a-z0-9]*$)이어야 한다. */
  readonly id: string;
  /** 식별자 하나의 한도. bytes는 UTF-8 바이트, characters는 코드 포인트. */
  readonly identifierLimit: { readonly max: number; readonly unit: 'bytes' | 'characters' };
  /** 서로 달라야 하는 이름의 묶음. 어느 묶음에도 없는 종류의 이름은 이 방언이 쓰지 않는 이름이다. */
  readonly nameGroups: readonly { readonly within: 'schema' | 'table'; readonly kinds: readonly DdlNameKind[] }[];
  /** 논리 타입 하나를 이 DBMS의 글자로. 매개변수는 FR-04가 거른 것만 온다. */
  mapType(type: DataType): DdlTypeMapping;
  /** 참조 동작의 글자. 이 DBMS가 하지 못하면 undefined. */
  referentialAction(action: ReferentialAction): string | undefined;
  /** 테이블 하나의 문장들: CREATE TABLE과 그 테이블의 인덱스·주석. 끝의 ;와 줄바꿈 없이. */
  createTable(table: DdlTable): string[];
  /** FK 하나의 문장들. 끝의 ;와 줄바꿈 없이. */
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
  mapped?: DataType;              // mapType이 낸 타입일 때만. physical 글자면 없다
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
| 공통 생성기 | 무엇이 테이블·컬럼·키·FK인가(`scope`, `linked`), 이름(물리명, 없을 때의 규칙), 컬럼과 제약의 순서, 테이블과 FK의 순서, 타입의 우선순위와 매개변수 거르기, NULL 여부, 기본값의 출처, 주석의 출처, 이름의 겹침과 길이 검사, 모든 문제의 문구, 머리말, 문장 끝의 `;`, 줄바꿈과 빈 줄 |
| 방언 | 논리 타입의 글자와 한도, 식별자의 인용, 글 리터럴의 이스케이프, 주석의 문법(`COMMENT` 절이나 `COMMENT ON`), 인덱스의 문법(테이블 안이나 `CREATE INDEX`), 기본값을 적는 법, 참조 동작의 글자와 지원 여부, 식별자의 한도, 어떤 이름들이 한 이름 공간인가 |

- 이름은 인용하지 않은 날것으로 건네고 방언이 인용한다. 방언은 받은 순서를 바꾸지 않는다.
- **문장의 순서는 공통이 정한다**(결정 11): 방언은 "FK를 테이블 안에 적어야 한다"고 말할 수 없다. FK를 뒤에 더할 수 없는 DBMS(SQLite)는 이 인터페이스로 만들 수 없다(8장).
- **세 번째 방언을 더하는 법**: `DdlDialect`를 지키는 객체를 만들어 `exportDdl`에 준다. 모델에 그 `id`의 `physical.types`·`physicalTypes`가 있으면 그대로 쓰인다(형식의 `dbms`가 열린 집합이다). 코어의 파일은 바뀌지 않는다. CLI의 `--dialect`에 이름을 더하는 것은 CLI의 한 줄이다(FR-11).
- **그것을 보이는 테스트**(AC-03): `packages/cli/src`의 테스트가 `@erdmaker/core`의 공개 이름만 가져와 장난감 방언(`id: 'toy'`, 대괄호 인용, 한도 10 `characters`, 자기 타입 글자, 자기 문장 모양)을 그 파일 안에 정의하고 내보낸다. 코어의 소스에 `toy`라는 글이 없다.

### FR-03 무엇을 내보내는가

- **범위**: 엔터티의 범위는 `scope`, 없으면 `both`다. 속성의 범위는 속성의 `scope`, 없으면 엔터티의 것이다. 키·관계·서브타입의 범위는 `scope`, 없으면 `both`다. **범위가 `logical`인 것은 내보내지 않는다.** `physical`과 `both`는 같게 다룬다.
- **테이블**: 범위가 `logical`이 아닌 엔터티마다 하나. 엔터티의 스키마(`physical.schema`. 없는 것과 `""`는 같다. `R11`과 같다)가 `model.yaml`의 `schemas`에서 `role: linked`이면 **참조만 되는 테이블**이다: `CREATE TABLE`, 인덱스, 주석을 내지 않고 `counts`에 세지 않지만 이름 검사(FR-06)와 FK의 참조 대상에는 든다.
- **이름**: 테이블명은 `physical.name`, 없으면 엔터티 `id`. 컬럼명은 속성의 `physical.name`, 없으면 속성 `id`. 없어서 `id`를 쓴 객체마다 경고 `physical-name-missing`이다. ID는 글자를 바꾸지 않고 쓴다(소문자, `-`가 들 수 있다).
- **컬럼**: 범위가 `logical`이 아닌 속성마다 하나, 속성 순서로. 컬럼이 하나도 없는 테이블은 오류 `no-columns`다(참조만 되는 테이블은 보지 않는다).
- **테이블의 순서**: 스키마 이름(없는 것이 먼저), 테이블명, 엔터티 ID 순. 모두 코드 단위 순이다(`compare.ts`의 `compareCodeUnits`. 예제에서 `ORDERS`가 `ORDER_ITEM`보다 앞이다).
- 주제영역, 배치, 사전의 단어와 용어, `definition`, `note`, `ext`, `nameSource`, `term`, `validValues`, 카디널리티, 동사구는 DDL에 영향을 주지 않는다.

### FR-04 타입

- 컬럼마다 `resolveType(model, attribute, dialect.id)`를 부른다.

  | `kind` | 타입 글자 |
  | --- | --- |
  | `physical` | `text` 그대로. 다듬거나 검사하지 않는다(형식: "DDL에 들어가는 그대로") |
  | `logical` | 아래의 거르기를 거친 타입을 `dialect.mapType`에 준 결과의 `text` |
  | `none` | 없다. 오류 `no-type` |

- **매개변수 거르기**(공통): `length`는 `string`·`binary`에만, `precision`은 `decimal`·`float`·`time`·`datetime`에만, `scale`은 `decimal`에만 뜻이 있다. 그 밖의 자리에 적힌 매개변수는 버리고 매개변수마다 경고 `type-parameter-ignored`를 낸다. `mapType`은 거른 타입을 받는다.
- **`mapType`의 결과**: `{ unsupported }`이면 오류 `unsupported-type`. `note`가 있으면 경고 `type-approximated`. `keyable: false`인 타입의 컬럼이 범위가 `logical`이 아닌 키에 들어 있으면 오류 `key-type`이다(`physical` 글자는 방언이 뜻을 모르므로 보지 않는다).
- 내장 방언 둘의 표는 **부록 A**다. 형식에 없는 것(시간대가 있는 시각, 자동 증가, 열거형, 부호 없는 정수)은 `physical.types`에 그 DBMS의 글자를 적는다: `timestamptz`, `bigint GENERATED ALWAYS AS IDENTITY`, `bigint AUTO_INCREMENT`. 글자 뒤에 `NOT NULL`, 기본값, 주석이 붙어도 두 DBMS가 받는다(2장에서 확인).
- 같은 속성의 문제는 `no-type`이면 그것 하나, 아니면 `type-parameter-ignored`들 다음에 `unsupported-type`이나 `type-approximated`다.

### FR-05 NULL 여부, 기본값, 주석

- **NULL 여부**: `nullable: false`인 속성, 그리고 범위가 `logical`이 아닌 PK에 든 속성의 컬럼이 `NOT NULL`이다. 뒤의 경우에 `nullable`이 `false`가 아니면(없는 것은 `true`다) 경고 `nullable-primary-key`다. NULL을 허용하는 컬럼에는 아무것도 적지 않는다.
- **기본값의 출처**: 속성에 `default`가 있으면 그것. 없고 속성에 `domain`이 있으면 그 도메인의 `default`(도메인은 `resolveType`과 같은 색인으로 찾는다. `physical.types`로 타입을 덮은 속성에도 적용된다). 둘 다 없으면 기본값이 없다. 이주된 속성도 자기에게 적힌 것과 자기 도메인으로 정한다.
- **기본값의 모양**(값의 YAML 타입으로 정하고 컬럼의 타입은 보지 않는다).

  | 값 | `DdlColumn.default` | 두 내장 방언이 적는 것 |
  | --- | --- | --- |
  | `{ expression: e }` | `{ kind: 'expression', text: e }` | `DEFAULT e`. 글자 그대로다(`CURRENT_TIMESTAMP`). 괄호도 붙이지 않는다 |
  | 글 | `{ kind: 'string', value }` | `DEFAULT '<리터럴>'`(FR-09의 이스케이프) |
  | 수 | `{ kind: 'number', text: String(값) }` | `DEFAULT <text>`. `-0`은 `0`이다. 형식의 수는 유한하다(`validate/json-value.ts`의 `isJsonNumber`) |
  | `true`, `false` | `{ kind: 'boolean', value }` | `DEFAULT TRUE`, `DEFAULT FALSE`(MySQL도 받고 `1`, `0`으로 적는다. 2장에서 확인) |

- **주석**: 테이블의 주석은 엔터티의 `name`, 컬럼의 주석은 속성의 `name`이다. `name`은 형식상 비어 있지 않으므로 낸 테이블과 컬럼마다 주석이 하나씩 있다. 키, 인덱스, FK에는 주석이 없다.
- **쓸 수 없는 글자**: DDL에 들어가는 글(이름, 스키마 이름, `physical` 타입 글자, 기본값의 글과 식, 주석)에 U+0000이나 짝 없는 서로게이트가 있으면 그 객체마다 오류 `unencodable-text`다. 그 밖의 글자(줄바꿈, 탭, 따옴표, 역슬래시)는 방언이 리터럴과 인용 안에 그대로 또는 이스케이프해 적는다.

### FR-06 키, 인덱스, 이름

- 범위가 `logical`이 아닌 키마다: `primary`는 `primaryKey`, `alternate`는 `uniqueKeys`, `inversion`은 `indexes`에 키 목록의 순서로 든다. 컬럼은 키의 `attributes` 순서다.
- 그 키의 속성 가운데 범위가 `logical`인 것이 있으면 속성마다 오류 `key-column`이다(컬럼이 없다).
- **이름**: 키는 `physical.name`, 없으면 `<테이블명>_<키 ID>`. FK는 관계의 `physical.name`, 없으면 `<자식 테이블명>_<링크 ID>`(서브타입 멤버는 언제나 만든 이름이다. 형식에 적을 자리가 없다). 테이블명은 FR-03의 것이고 스키마는 붙이지 않는다. 글자를 바꾸지 않는다: 예제의 `ORDERS_pk`, `ORDERS_order_ships_to`. 키의 `name`(논리 쪽 이름)은 쓰지 않는다.
- **길이**: 스키마 이름, 테이블명, 컬럼명, 그리고 방언의 `nameGroups`에 든 종류의 키·FK 이름이 `identifierLimit`를 넘으면 오류 `identifier-too-long`이다. 만든 이름도 같고 문구가 물리명을 적으라고 말한다.
- **겹침**: 이름을 견줄 때는 `A`~`Z`를 `a`~`z`로 접는다(그 밖의 글자는 그대로). 스키마도 같은 방법으로 접어 묶는다.
  1. 한 테이블 안의 컬럼명은 서로 달라야 한다(공통).
  2. `nameGroups`의 묶음마다, 그 `within`(`schema`는 같은 스키마의 테이블들, `table`은 한 테이블) 안에서 `kinds`에 든 종류의 이름은 서로 달라야 한다. FK는 자식 테이블과 그 스키마에 속한다.
  3. 겹친 것은 정해진 차례로 훑어 **둘째부터** 오류 `duplicate-name`이고 문구가 첫째를 말한다. 차례는 테이블 순서(FR-03), 그 안에서 테이블명, PK, `alternate`, `inversion`(목록 순서), 컬럼(속성 순서), 그리고 FK(FR-07의 순서)다.
- 내장 방언의 값(2장의 컨테이너에서 확인했다).

  | 방언 | `identifierLimit` | `nameGroups` |
  | --- | --- | --- |
  | `postgresql` | 63 `bytes` | `schema`: `table`, `primaryKey`, `uniqueKey`, `index`(관계의 이름 공간). `table`: `primaryKey`, `uniqueKey`, `foreignKey`(제약의 이름 공간) |
  | `mysql` | 64 `characters` | `schema`: `table`. `schema`: `foreignKey`. `table`: `uniqueKey`, `index`. PK의 이름은 쓰지 않는다(언제나 `PRIMARY`다) |

### FR-07 FK와 참조 동작

- **FK가 되는 링크**: 범위가 `logical`이 아닌 관계 가운데 `kind`가 `many-to-many`가 아닌 것, 범위가 `logical`이 아닌 서브타입의 멤버(부모는 `supertype`, 자식은 멤버의 `entity`). 검증을 통과했으므로 부모와 자식이 있고 둘 다 테이블이다(`R02`, `R08`). 자식이 참조만 되는 테이블이면 그 FK는 내지 않는다(결정 18).
- **참조되는 키**: `parentKey`가 있으면 그 키, 없으면 부모의 PK다(`R04`가 있음과 종류를 보장한다). 그 키의 범위가 `logical`이면 오류 `foreign-key-not-physical`이다(참조할 유일 제약이 없다).
- **컬럼**: 키의 속성 순서로, 부모 속성 `a`마다 자식에서 `migratedFrom`에 `{ relationship: <링크 ID>, attribute: a }`를 가진 속성 하나(`R04`가 하나임을 보장한다). 부모 속성이나 자식 속성의 범위가 `logical`이면 그 쌍마다 오류 `foreign-key-not-physical`이다. 자식 속성은 엔터티마다 (링크, 부모 속성) → 속성의 맵으로 한 번에 찾는다.
- **참조 동작**: `referentialIntegrity.parentDelete`가 `onDelete`, `parentUpdate`가 `onUpdate`다. 값은 `dialect.referentialAction`에 주고 `undefined`면 오류 `unsupported-action`이다. 키가 없으면 절을 내지 않는다(DBMS의 기본, `NO ACTION`). `none`은 `NO ACTION`을 **적는다**(없는 것과 구분된다). 서브타입 멤버의 FK에는 동작이 없다.

  | 형식의 값 | `postgresql` | `mysql` |
  | --- | --- | --- |
  | `cascade` | `CASCADE` | `CASCADE` |
  | `restrict` | `RESTRICT` | `RESTRICT` |
  | `set-null` | `SET NULL` | `SET NULL` |
  | `set-default` | `SET DEFAULT` | 없다(`undefined`). 8.4.13은 문장을 받지만 동작하지 않는다(2장) |
  | `none` | `NO ACTION` | `NO ACTION` |

- `parentDelete`나 `parentUpdate`가 `set-null`인데 FK 컬럼 가운데 `NOT NULL`인 것(FR-05. PK라서 NOT NULL인 것 포함)이 있으면 그 동작마다 오류 `set-null-not-null`이다(MySQL은 문장을 거부하고 PostgreSQL은 지울 때 실패한다).
- `parentInsert`, `childInsert`, `childUpdate`, `childDelete` 가운데 적힌 것이 있으면 그 관계에 경고 `referential-action-not-expressed` 하나다(값과 상관없다).
- **다대다**: 범위가 `logical`인 다대다는 아무것도 내지 않고 보지도 않는다. 아니면 세 가지를 차례로 보고 처음 어긴 것 하나로 오류 `many-to-many-unresolved`다: `resolvedBy`가 있다. 그 엔터티의 범위가 `logical`이 아니다. FK가 되는 관계 가운데 자식이 그 엔터티이고 부모가 다대다의 `parent`인 것과 `child`인 것이 있다(두 끝이 같은 엔터티면 서로 다른 관계 둘).
- **FK의 순서**: 자식의 스키마 이름(없는 것이 먼저), 자식 테이블명, FK 이름, 링크 ID. 코드 단위 순이다.

### FR-08 내보낼 때의 문제

표가 전부다. 오류가 하나라도 있으면 `text`는 `''`이고, 오류가 여럿이면 모두 알린다(`invalid-model`과 `internal`은 그것 하나만). 경고만 있으면 글이 나온다. "조용히"는 문제를 내지 않는다는 뜻이다. `<e>`는 엔터티 ID, `<a>`는 속성 ID, `<k>`는 키 ID, `<r>`은 링크 ID다. `<링크>`는 `relationship "<r>"`이나 `subtype member "<r>"`이고, 링크의 `file`은 관계 파일이나 서브타입 파일(`path`가 `/members/<i>`로 시작한다)이다. `"<…>"` 안의 이름은 F05 부록 B처럼 코드 포인트 50개까지이고 넘으면 `…`가 붙는다. `<d>`는 `dialect.id`다.

| 조건 | `code` | 심각도 | `file`과 `path` | `message` | DDL |
| --- | --- | --- | --- | --- | --- |
| `model.manifest`가 없다 | `invalid-model` | 오류 | `joinPath(model.dir, 'model.yaml')`, `""` | `the model has no model.yaml; DDL is not exported` | 없음 |
| `validateModel`의 오류가 `<n>`개(1 이상) | `invalid-model` | 오류 | 매니페스트 파일, `""` | `the model has <n> validation error(s); DDL is not exported` | 없음 |
| 방언의 함수가 던졌거나 글(의 배열)이 아닌 것을 돌려줬다 | `internal` | 오류 | 매니페스트 파일, `""` | `DDL export failed: <예외의 message, 500 코드 포인트까지>` | 없음 |
| 속성의 타입이 없다(`resolveType`이 `none`) | `no-type` | 오류 | 엔터티 파일, `/attributes/<i>` | `attribute "<a>" of entity "<e>": no type; give it a domain or a type` | 없음 |
| `mapType`이 `{ unsupported: <이유> }` | `unsupported-type` | 오류 | 엔터티 파일, `/attributes/<i>/domain`(타입이 도메인의 것) 또는 `/attributes/<i>/type` | `attribute "<a>" of entity "<e>": <d> cannot express <타입>: <이유>`. `<타입>`은 `string(length 70000)`, `decimal(precision 70, scale 2)`, `json`처럼 `base`와 거른 매개변수다 | 없음 |
| `mapType`이 `note`를 줬다 | `type-approximated` | 경고 | 같다 | `attribute "<a>" of entity "<e>": <note>` | 나온다 |
| 그 `base`에 뜻이 없는 매개변수(FR-04) | `type-parameter-ignored` | 경고 | 같다 | `attribute "<a>" of entity "<e>": <length\|precision\|scale> does not apply to <base>; ignored` | 나온다. 매개변수 없이 |
| 범위가 `logical`이 아닌 PK의 속성이 NULL을 허용한다(F04에서 넘어옴) | `nullable-primary-key` | 경고 | 엔터티 파일, `/attributes/<i>` | `attribute "<a>" of entity "<e>": in the primary key but allows NULL; exported as NOT NULL` | 나온다. `NOT NULL`로 |
| 엔터티에 `physical.name`이 없다 | `physical-name-missing` | 경고 | 엔터티 파일, `""` | `entity "<e>": no physical name; exported as "<e>"` | 나온다. ID로 |
| 속성에 `physical.name`이 없다(물리명 없는 롤네임 포함. ID가 달라 컬럼명이 겹치지 않는다) | `physical-name-missing` | 경고 | 엔터티 파일, `/attributes/<i>` | `attribute "<a>" of entity "<e>": no physical name; exported as "<a>"` | 나온다. ID로 |
| 키·FK에 `physical.name`이 없다 | — | 조용히 | | | 나온다. FR-06의 만든 이름으로 |
| 테이블에 컬럼이 없다(속성이 없거나 모두 `logical`) | `no-columns` | 오류 | 엔터티 파일, `""` | `entity "<e>": no physical attributes; a table needs at least one column` | 없음 |
| 한 테이블에 같은 컬럼명이 둘(F04에서 넘어옴) | `duplicate-name` | 오류 | 엔터티 파일, 둘째 속성의 `/attributes/<i>` | `attribute "<a>" of entity "<e>": column name "<n>" is already used by attribute "<첫째>"` | 없음 |
| 한 스키마에 같은 테이블명이 둘(`R11`이 보지 않는 것: ID로 낸 이름, 대소문자만 다른 이름) | `duplicate-name` | 오류 | 둘째 엔터티의 파일, `""` | `entity "<e>": table name "<n>" is already used by entity "<첫째>"` | 없음 |
| 방언의 한 이름 공간에서 그 밖의 이름이 겹친다(키, FK, 테이블과 키) | `duplicate-name` | 오류 | 둘째 객체의 파일. 키는 `/keys/<i>`, 링크는 그 `path` | `<객체>: name "<n>" is already used by <첫째 객체>`. `<객체>`는 `entity "<e>"`, `key "<k>" of entity "<e>"`, `<링크>` | 없음 |
| 식별자가 방언의 한도를 넘는다(적힌 이름) | `identifier-too-long` | 오류 | 그 객체. 스키마 이름은 엔터티 파일의 `/physical/schema` | `<객체>: name "<n>" is <길이> <bytes\|characters> long; <d> allows <max>` | 없음 |
| 만든 이름(FR-06)이 한도를 넘는다 | `identifier-too-long` | 오류 | 그 키나 링크 | 위의 문구 뒤에 `; give it a physical name`. 서브타입 멤버는 `; shorten the table name`(적을 자리가 없다) | 없음 |
| 예약어인 이름, 평범하지 않은 이름(공백, 한글, `-`, 숫자로 시작) | — | 조용히 | | | 나온다. 방언이 인용한다(FR-09) |
| DDL에 들어갈 글에 U+0000이나 짝 없는 서로게이트 | `unencodable-text` | 오류 | 그 객체, 그 필드의 경로 | `<객체>: <필드 경로> holds a character that cannot be written to DDL` | 없음 |
| 범위가 `logical`이 아닌 키에 범위가 `logical`인 속성 | `key-column` | 오류 | 엔터티 파일, `/keys/<i>/attributes/<j>` | `key "<k>" of entity "<e>": attribute "<a>" is logical only, so the key has no column for it` | 없음 |
| 그 키의 컬럼 타입이 `keyable: false` | `key-type` | 오류 | 같다 | `key "<k>" of entity "<e>": <d> cannot index the type <text> of attribute "<a>"` | 없음 |
| 링크가 참조하는 부모 키의 범위가 `logical` | `foreign-key-not-physical` | 오류 | 링크 | `<링크>: key "<k>" of entity "<부모>" is logical only, so there is nothing to reference` | 없음 |
| 그 키의 부모 속성이 `logical`(F04에서 넘어옴: 부모 키 속성이 논리 전용, 부모 속성의 `scope`가 관계보다 좁음) | `foreign-key-not-physical` | 오류 | 링크 | `<링크>: attribute "<부모>.<a>" is logical only, so there is no column to reference` | 없음 |
| 그 쌍의 자식 속성이 `logical` | `foreign-key-not-physical` | 오류 | 링크 | `<링크>: attribute "<자식>.<x>" is logical only, so the foreign key has no column for "<부모>.<a>"` | 없음 |
| `set-null`인데 FK 컬럼이 `NOT NULL`(F04에서 넘어옴) | `set-null-not-null` | 오류 | 관계 파일, `/referentialIntegrity/parentDelete`(또는 `parentUpdate`) | `relationship "<r>": <parentDelete\|parentUpdate> is set-null, but column "<컬럼명>" of entity "<자식>" is NOT NULL` | 없음 |
| 방언에 없는 참조 동작 | `unsupported-action` | 오류 | 같다 | `relationship "<r>": <d> has no <값> action for <parentDelete\|parentUpdate>` | 없음 |
| `parentInsert`·`childInsert`·`childUpdate`·`childDelete`가 적혀 있다 | `referential-action-not-expressed` | 경고 | 관계 파일, `/referentialIntegrity` | `relationship "<r>": <적힌 키들, 형식의 순서로 쉼표와 공백으로> cannot be expressed in DDL` | 나온다. 두 동작만 |
| 물리 다대다에 `resolvedBy`가 없다 | `many-to-many-unresolved` | 오류 | 관계 파일, `""` | `relationship "<r>": a many-to-many relationship has no table of its own; name an association entity in resolvedBy or set scope: logical` | 없음 |
| `resolvedBy`의 엔터티가 `logical` | `many-to-many-unresolved` | 오류 | 관계 파일, `/resolvedBy` | `relationship "<r>": association entity "<x>" is logical only` | 없음 |
| 그 엔터티로 오는 물리 관계가 한 끝에서 없다(F04에서 넘어옴) | `many-to-many-unresolved` | 오류 | 같다 | `relationship "<r>": association entity "<x>" has no physical relationship from entity "<끝>"`(`parent` 쪽을 먼저 본다) | 없음 |
| 범위가 `logical`인 엔터티·속성·키·관계·서브타입 | — | 조용히 | | | 그것 없이 나온다 |
| `scope: physical`인 엔터티·속성·키·관계 | — | 조용히 | | | `both`와 똑같이 나온다 |
| `role: linked` 스키마의 엔터티 | — | 조용히 | | | 테이블은 없고 그리로 가는 FK는 나온다 |
| 서브타입의 `discriminator`·`completeness`·`exclusivity`, `validValues`, 카디널리티 | — | 조용히 | | | 나가지 않는다 |
| PK가 없는 테이블, 스키마가 적히지 않은 엔터티 | — | 조용히 | | | PK 없이, 스키마 없이 나온다 |
| `dialect.id`가 `targets`에 없다 | — | 조용히 | | | 나온다 |

### FR-09 글의 모양

- **틀**(공통). 글은 LF만 쓰고(CR 없음) 줄바꿈 하나로 끝난다. BOM이 없다. CLI는 UTF-8로 쓴다.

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

  머리말은 세 줄이고 시각, 도구 버전, 모델의 `name`이 없다. 묶음(테이블 하나, FK 하나)의 문장마다 뒤에 `;`와 줄바꿈을 붙이고, 묶음 사이에 빈 줄 하나를 둔다. 테이블도 FK도 없으면 글은 머리말 세 줄이다(빈 줄 없음).
- **두 내장 방언에 공통인 것**: 키워드는 대문자, 만든 타입 글자는 소문자, 들여쓰기는 공백 2칸, 목록의 구분은 `, `(쉼표와 공백)다. 컬럼 줄은 `<이름> <타입>[ NOT NULL][ DEFAULT <값>]` 순이다. FK는 아래 모양이고 `ON DELETE`가 `ON UPDATE`보다 앞이며 없는 절의 줄은 없다.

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
  | 식별자 | `^[A-Za-z_][A-Za-z0-9_]*$`에 맞고 소문자로 바꾼 것이 예약어가 아니면 그대로, 아니면 `"…"`(안의 `"`는 `""`). 예약어는 `pg_get_keywords()`의 `catcode`가 `R`, `T`인 낱말이다(17.11에서 78개와 23개, 모두 101개. 목록을 방언에 내장한다) | 언제나 `` `…` ``(안의 `` ` ``는 ``` `` ```) |
  | 스키마가 있는 이름 | `<스키마>.<테이블>`, 각각 인용 규칙대로 | 같다(MySQL의 스키마는 데이터베이스다) |
  | 글 리터럴 | `'…'`, 안의 `'`는 `''`. 역슬래시와 줄바꿈은 그대로(`standard_conforming_strings`가 켜져 있다고 본다) | `'…'`, 안의 `\`는 `\\`, `'`는 `''`. 줄바꿈은 그대로 |
  | PK | `CONSTRAINT <이름> PRIMARY KEY (<컬럼들>)` | `PRIMARY KEY (<컬럼들>)` |
  | `alternate` 키 | `CONSTRAINT <이름> UNIQUE (<컬럼들>)`(`CREATE TABLE` 안) | 같다 |
  | `inversion` 키 | `CREATE TABLE` 뒤의 문장 `CREATE INDEX <이름> ON <테이블> (<컬럼들>)` | `CREATE TABLE` 안의 `INDEX <이름> (<컬럼들>)` |
  | 테이블 안의 순서 | 컬럼들, PK, `alternate`들 | 컬럼들, PK, `alternate`들, `inversion`들 |
  | 주석 | `CREATE TABLE`과 인덱스 뒤의 문장들: `COMMENT ON TABLE <테이블> IS <리터럴>`, 컬럼 순서로 `COMMENT ON COLUMN <테이블>.<컬럼> IS <리터럴>` | 컬럼 줄 끝의 ` COMMENT <리터럴>`, 닫는 괄호 뒤의 ` COMMENT = <리터럴>` |
  | 기본값 | FR-05의 표 그대로 | 같다. 다만 `mapped`의 글자가 `longtext`, `longblob`, `json`인 컬럼의 글·수·불리언 기본값은 괄호로 감싼다(`DEFAULT ('x')`. 리터럴 기본값을 받지 않는 타입이다. 2장에서 확인) |
  | 닫는 줄 | `)` | `)` 뒤에 주석 절. 엔진·문자 집합 옵션은 없다(결정 19) |

- 인용하지 않은 PostgreSQL의 이름은 DBMS가 소문자로 접는다. 예제의 `ORDERS`는 카탈로그에 `orders`로 생긴다(2장에서 확인). 글은 모델에 적힌 대소문자 그대로다.
- 예제의 가장 복잡한 테이블(`order`, 테이블 `ORDERS`)의 전문이 **부록 B**(PostgreSQL)와 **부록 C**(MySQL)다.

### FR-10 결정성

- 같은 방언에서 결과(`text`, `issues`, `counts`)는 아래의 "내용"만의 함수다(결정 24).

  | 결과를 바꾸지 않는 것 | 결과를 정하는 것(내용) |
  | --- | --- |
  | `model.entities`·`relationships`·`subtypes`·`dictionaries` 목록 안의 항목 순서, 서브타입 `members`의 순서, 사전 파일 안의 `domains` 순서 | 엔터티의 `attributes` 순서(컬럼 순서), `keys` 순서, 키의 `attributes` 순서 |
  | 객체의 키 순서(`physical.types`, `physicalTypes` 포함) | 위 FR-03~FR-07이 읽는 필드의 값 |
  | 항목의 `file`(문제의 `file`에만 나타난다), `model.dir` | 모델 `id`(머리말) |
  | 주제영역, 배치, 단어, 용어, FR-03의 끝에 적은 필드 | 방언 |

- 정렬은 모두 `compareCodeUnits`다. `localeCompare`, `toLocaleUpperCase`, `Intl`, `Date`, `Math.random`, `process`를 쓰지 않는다. 맵을 훑는 순서에 결과를 맡기지 않는다(모은 뒤 정렬한다).
- 테스트(AC-08): 두 번 부른 결과가 같다. 저장하고 다시 읽은 모델의 결과가 같다. 위 표의 왼쪽을 뒤섞은 모델의 결과가 같다. 속성 순서를 바꾸면 글이 달라진다. 예제의 글이 저장소에 둔 기준 파일의 바이트와 같다.

### FR-11 CLI `erdmaker export ddl <dir> --dialect <mysql|postgresql>`

- **인자**: `export` 다음은 `ddl`이어야 한다. 그 뒤로 `<dir>` 하나와 `--dialect` 하나가 **어느 순서로든** 온다. `--dialect <이름>`과 `--dialect=<이름>` 둘 다 된다. 이름은 소문자 그대로 견준다. `-`로 시작하는 `<dir>`은 `./-x`처럼 준다(`--`는 없다).
- **종료 2와 그 한 줄**(stdout은 비어 있다).

  | 경우 | stderr |
  | --- | --- |
  | `export` 뒤가 없거나 `ddl`이 아니다. `<dir>`이 없거나 둘 이상이다. `--dialect`가 없거나 둘 이상이거나 값이 없다(`--dialect`가 마지막, `--dialect=`). `-`로 시작하는 다른 인자가 있다 | `Usage: erdmaker export ddl <dir> --dialect <mysql\|postgresql>` |
  | 모르는 방언 이름 | `Unknown dialect: <이름>. Usage: erdmaker export ddl <dir> --dialect <mysql\|postgresql>` |
  | 명령이 없다 | `Usage: erdmaker <validate\|check-naming> <dir> \| erdmaker export ddl <dir> --dialect <mysql\|postgresql>` |
  | 모르는 명령 | `Unknown command: <명령>. ` 뒤에 위의 줄 |
  | 폴더가 아님, 모델 없음, 읽기 실패, 예기치 못한 오류 | `validate`와 같은 문구(F02 FR-11) |
  | 찾은 모델이 둘 이상 | `Several models in <dir> (<n>): <폴더 3개까지, 쉼표와 공백으로>[, …]; give one model folder`. 연 폴더 자신은 `.`로 적는다 |

  표의 `\|`는 표 안이라 그렇게 적은 것이고 실제 글자는 `|`다. 검사의 차례는 표의 위에서 아래다(사용법 → 방언 이름 → 폴더 → 읽기 → 모델 수).
- **실행**: `exportDdlProject(open(dir), '', ddlDialects[이름])`. 모델이 하나일 때:
  - **stderr**: 먼저 `validate`가 찍는 줄(프로젝트의 `P02`, 모델의 오류와 경고). 그다음 `validate`가 OK 줄을 낼 모델이면(`main.ts`의 `passedModels`) 내보내기 문제를 한 줄씩: `<file>:<line>:<column>: <message> [<code>]`, 경고는 메시지 앞에 `warning: `. 위치가 없으면 `:<line>:<column>`이 없다. 검증 오류나 내보내기 오류가 하나라도 있으면 끝에 빈 줄과 `<n> error(s)`(둘을 합친 수. 경고는 세지 않는다).
  - **stdout**: 오류가 없으면 `ddl.text`를 **바이트 그대로** UTF-8로 쓴다. `oneLine`을 거치지 않고 앞뒤에 아무것도 붙이지 않는다(모델 폴더 접두도 없다). 오류가 있으면 아무것도 쓰지 않는다.
  - stderr의 줄은 모두 `oneLine`을 거친다(F02 FR-11).
- **종료 코드**: 0은 DDL을 썼음(경고는 상관없다). 1은 검증 오류나 내보내기 오류가 있어 쓰지 않았음. 2는 위 표.
- **출력이 닫힘**(`erdmaker export ddl … | head -1`): F02 FR-11 그대로다. `EPIPE`면 더 쓰지 않고 조용히 끝내고 스택을 찍지 않는다. 종료 코드는 `main`이 돌려준 것, 그 전이면 2다.
- `validate`와 `check-naming`의 인자, 출력, 종료 코드는 그대로다. 바뀌는 것은 명령이 없거나 모를 때의 한 줄뿐이다(FR-15).

### FR-12 이미 오류가 있는 모델과 드문 모양

`exportDdl`은 검증 오류가 있는 모델을 내보내지 않으므로(결정 2) 아래 표의 앞부분은 모두 같은 답이다. 뒷부분은 검증을 통과하는 드문 모양이다. `loadModel`이 낸 문제(문법 오류로 빠진 파일)는 메모리 모델에 남지 않으므로 `exportDdl`을 직접 부르는 쪽(화면, MCP)이 `LoadResult.issues`의 오류를 먼저 본다. `exportDdlProject`와 CLI는 그것을 본다(FR-01).

| 상태 | `validateModel` | `exportDdl` | CLI |
| --- | --- | --- | --- |
| 끊긴 참조(없는 부모·자식, 없는 도메인, 키의 없는 속성, 없는 `resolvedBy`) | `R02` | `invalid-model` 하나, `text` `''` | 그 오류 줄들, `<n> error(s)`, 종료 1. `invalid-model` 줄은 없다(내보내기를 부르지 않는다) |
| 겹친 ID(엔터티, 속성, 키, 관계, 멤버, 도메인) | `R01` | 같다 | 같다 |
| PK가 둘, 이주가 어긋남, 링크의 `scope`가 엔터티보다 넓음(논리 전용 엔터티로 가는 물리 관계) | `R03`, `R04`~`R07`, `R08` | 같다 | 같다 |
| 스키마를 어긴 항목(`type: 7`, `domain`과 `type`이 함께, 빈 `attributes`의 키) | `schema` | 같다 | 같다 |
| `loadModel`이 뺀 파일(문법 오류) | 보이지 않는다 | 남은 모델로 판단한다(부르는 쪽의 일) | 그 오류 줄, 종료 1, DDL 없음 |
| `model.yaml`을 읽지 못한 모델 | 오류 없음일 수 있다 | `invalid-model`(`no model.yaml`) | `loadModel`의 오류 줄, 종료 1 |
| 엔터티가 없는 모델(매니페스트만) | 통과 | `text`가 머리말 세 줄, 문제 0개, `counts` 모두 0 | 그 세 줄을 쓰고 종료 0 |
| 속성이 없는 엔터티, 속성이 모두 `logical`인 엔터티 | 통과 | `no-columns` | 종료 1 |
| 엔터티가 모두 `logical` | 통과 | 머리말 세 줄 | 종료 0 |
| PK가 없는 엔터티 | 통과 | PK 없는 테이블. 문제 없음 | 종료 0 |
| 키에 `logical` 속성(엔터티는 `both`) | 통과 | `key-column` | 종료 1 |
| `logical`인 키(그 속성은 `both`) | 통과 | 그 키 없이 나온다. PK였다면 `NOT NULL`을 억지로 붙이지 않는다 | 종료 0 |
| 부모의 PK가 `logical`인데 관계는 `both` | 통과 | `foreign-key-not-physical` | 종료 1 |
| `both` 관계의 이주 속성만 `logical`(손으로 고친 파일. F04는 링크의 `scope`를 속성에 적는다) | 통과 | `foreign-key-not-physical` | 종료 1 |
| `logical` 관계, `logical` 서브타입 | 통과 | FK가 없다. 이주된 컬럼은 자기 범위대로 남는다 | 종료 0 |
| 자기 참조, 서로를 참조하는 두 테이블 | 통과 | 그대로 나온다(FK가 모두 뒤에 온다) | 종료 0 |
| 한 속성이 두 관계의 FK(단일화) | 통과 | 그 컬럼이 FK 둘에 든다 | 종료 0 |
| `parentKey`로 `alternate` 키를 참조 | 통과 | 그 키의 컬럼을 참조한다 | 종료 0 |
| `physical.schema`가 `""` | 통과 | 스키마가 없는 것이다 | 종료 0 |
| `schemas`가 없는데 `physical.schema`가 적힌 엔터티 | 통과(`R10`은 목록이 있을 때만 본다) | 그 이름으로 한정한다. `linked`가 아니다 | 종료 0 |
| 지원하지 않는 입력(Proxy, getter) | 던지지 않는다 | 던지지 않는다. `invalid-model`이나 `internal` | — |

### FR-13 실제 DB 테스트

- **방법**(결정 30): `*.db.test.ts` 파일을 Vitest의 따로 떼어 낸 프로젝트 `db`로 돌린다. `pnpm test`는 그 파일들을 돌리지 않고(`unit`의 `exclude`에 더한다) `pnpm test:db`(`vitest run --project db`)가 돌린다. 테스트는 `pg`와 `mysql2`로 접속한다. 주소는 환경 변수 `ERDMAKER_TEST_POSTGRES_URL`, `ERDMAKER_TEST_MYSQL_URL`이고 없으면 저장소의 `docker-compose.test.yml`이 여는 주소다. **건너뛰지 않는다**: 접속하지 못하면 실패다.
- **로컬**: `docker compose -f docker-compose.test.yml up -d --wait` 뒤에 `pnpm test:db`. Docker가 없는 컴퓨터에서도 `pnpm build`, `pnpm test`, `pnpm lint`는 전과 같이 통과한다(타입 검사는 `*.db.test.ts`도 본다).
- **CI**: `.github/workflows/ci.yml`에 작업 `db`를 더한다. `services`에 `postgres:17`과 `mysql:8.4`(상태 확인 포함), 단계는 `install --frozen-lockfile`, `build`, `test:db`다. 있던 작업 `check`는 그대로이고 두 작업이 나란히 돈다. 병합에는 둘 다 통과해야 한다.
- **선택지와 비용**. 로컬의 값은 2장의 컴퓨터에서 본 것이고 CI의 값은 재지 않은 어림이다.

  | 안 | CI 시간 | Docker 없는 컴퓨터 | 새 의존성(라이선스는 npm 레지스트리에서 확인) |
  | --- | --- | --- | --- |
  | **서비스 컨테이너 둘 + `pg`·`mysql2`, 별도 작업(고름)** | 작업 하나가 더 돈다(설치·빌드에 컨테이너 시작 수십 초). 나란히 돌아 전체 시간은 긴 쪽의 것이다 | `pnpm test`는 그대로. `test:db`만 못 돌린다 | `pg` 8.x(MIT), `mysql2` 3.x(MIT), `@types/pg`(MIT). 루트의 `devDependencies` |
  | PGlite + MySQL 컨테이너 | MySQL 컨테이너는 여전히 든다 | PostgreSQL 쪽만 어디서나 돈다 | `@electric-sql/pglite`(Apache-2.0), `mysql2` |
  | Vitest에서 testcontainers | `pnpm test` 안이면 약 1분인 테스트에 이미지 받기와 시작이 더해진다 | `pnpm test`가 실패하거나 건너뛰는 갈래가 필요하다 | `testcontainers`(MIT), `pg`, `mysql2` |
  | `docker exec`로 `psql`·`mysql`을 부르기 | 위와 비슷 | 같다 | 없다. 카탈로그 결과를 글로 파싱해야 한다 |

  PGlite를 버린 이유: 두 DBMS를 보는 길이 둘이 되고 MySQL에는 어차피 컨테이너가 든다. `mysql:8.4`와 `postgres:17` 이미지는 테스트가 접속하는 서비스일 뿐 제품이 품거나 링크하지 않는다(MySQL 서버는 GPL이다). `pg`와 `mysql2`는 기획의 기술 선택에 이미 있다(`docs/planning.md`의 "DB 접속").
- **테스트가 하는 일**(방언마다. 이름이 겹치지 않는 새 데이터베이스를 만들고 끝나면 지운다).
  1. **예제**: `exportDdl(예제, 방언).text`를 한 번의 호출로 그대로 넣는다(여러 문장). 오류가 없어야 한다. 그다음 카탈로그(`information_schema`, PostgreSQL은 `pg_catalog`도)를 읽어 **모델에서 테스트가 따로 계산한 기대**와 견준다: 테이블 10개의 이름. 테이블마다 컬럼의 이름과 순서, NULL 여부(35개, NOT NULL 29개). PK 10개의 컬럼과 순서. UNIQUE 3개와 인덱스 1개의 컬럼. FK 12개의 자식 컬럼, 부모 테이블과 컬럼, 삭제·갱신 규칙(부록 B의 셋은 값으로 적는다). 테이블 주석 10개와 컬럼 주석 35개가 논리명과 같다. `ORDERS.CREATED_AT`의 기본값이 `CURRENT_TIMESTAMP`이고 `ORDER_ITEM.QTY`의 것이 `1`이다. 기대는 방언의 중간 표현(`DdlTable`)을 쓰지 않고 예제의 YAML 데이터에서 테스트가 직접 읽는다. PostgreSQL의 이름은 소문자로 접어 견준다.
  2. **표 모델**(테스트 안에서 만든 메모리 모델): 부록 A의 행마다 컬럼 하나, 예약어인 이름(`select`, `order`), 공백과 한글과 따옴표가 든 이름, `'`·`\`·줄바꿈·한글이 든 주석과 글 기본값, 수·불리언·식 기본값, 두 컬럼 PK와 그것을 참조하는 FK, `parentKey`로 `alternate` 키를 참조하는 FK, 자기 참조, 서로 참조하는 두 테이블, 그 방언이 가진 참조 동작 전부, 스키마가 적힌 테이블(테스트가 그 스키마나 데이터베이스를 미리 만든다), `nullable`이 없는 PK 속성. 넣은 뒤 컬럼의 타입이 부록 A의 "카탈로그" 칸과 같고, 주석과 글 기본값이 넣은 글과 글자까지 같고, PK 컬럼이 NOT NULL이며, FK의 규칙이 모델과 같다.
  3. **예약어**(PostgreSQL): 방언에 내장한 목록이 그 서버의 `pg_get_keywords()`에서 `catcode`가 `R`, `T`인 낱말과 같다.

### FR-14 성능

- `validateModel` 한 번(F02의 한도)에 더해, 일은 (엔터티 수 + 속성 수 + 키의 속성 수 + 링크 수 + 링크가 옮기는 속성 수 + 문제 수)에 선형이고 정렬이 n log n이다. 찾기는 모두 맵이다: 엔터티 ID, 엔터티의 속성 ID, 자식의 (링크, 부모 속성), 이름 공간마다의 접은 이름, 다대다의 (자식, 부모) 관계.
- 글은 조각의 배열을 모아 한 번 잇는다. 문구의 인용은 50 코드 포인트로 자르므로 문제 하나의 크기가 이름의 길이에 달려 있지 않다.
- 일의 양을 세는 자리는 `noteWork`에 DDL용 종류를 따로 더한다(F03~F05 테스트의 수가 그대로다. `command/work.ts`).
- 시간 관문(AC-13): 엔터티 1,000개(속성 15개씩, `inversion` 키 하나씩)와 관계 999개의 모델에서 방언마다 `exportDdl`이 1,000 ms 미만.

### FR-15 앞 스펙과 테스트에서 바뀌는 것

- **F02 스펙**: FR-11의 종료 2 문구 가운데 `Usage: erdmaker <validate|check-naming> <dir>`와 `Unknown command: <명령>. …`(FR-11의 문구가 된다).
- **F05 스펙**: FR-08의 "사용법 문구" 첫 문장(같은 것). FR-06의 "F06과의 경계"와 8장의 "`resolveType`은 타입만 푼다"는 이 문서를 가리킨다.
- **F03 스펙**: FR-07의 "DBMS의 식별자 규칙은 F06"과 8장의 "컬럼명이 겹치는 것은 … F06에서 정한다"가 이 문서의 FR-06, FR-08을 가리킨다.
- **F04 스펙**: 8장의 "F06이 내보낼 때 오류로 알릴 것"이 FR-08의 행들을 가리킨다.
- **고칠 테스트**(파일을 읽어 확인했다. 이 목록이 전부다).

  | 파일 | 테스트나 자리 | 바뀌는 것 |
  | --- | --- | --- |
  | `cli/src/validate.test.ts` | 상수 `COMMANDS_USAGE`(26행)와 그것을 쓰는 "no arguments", "an unknown command" | FR-11의 문구 |
  | `cli/src/check-naming.test.ts` | 상수 `USAGE`(18행)와 그것을 쓰는 "no arguments", "an unknown command" | 같다 |
  | `cli/src/core-entry.test.ts` | 공개 이름의 확인 | 새 이름의 테스트를 더한다. 있던 단언은 그대로다 |
  | `vitest.config.ts` | `unit` 프로젝트의 `exclude` | `*.db.test.ts`를 더하고 프로젝트 `db`를 더한다 |

- 그 밖의 F02~F05 테스트는 단언을 바꾸지 않고 통과해야 한다(`cli/src/bundle.test.ts`의 브라우저 번들, `main.test.ts`의 `oneLine`과 닫힌 출력, 일의 양을 세는 테스트 포함). `validate`에 폴더가 없거나 둘인 사례와 `check-naming`의 같은 사례는 그대로다.
- 공개 이름: 값 `exportDdl`, `exportDdlProject`, `ddlDialects`. 타입 `DdlDialect`, `DdlExport`, `DdlIssue`, `DdlIssueCode`, `DdlTable`, `DdlColumn`, `DdlKey`, `DdlForeignKey`, `DdlTypeMapping`, `DdlNameKind`, `DdlProjectResult`. `commandSchemas`의 35종은 그대로다(명령을 더하지 않는다).

### FR-16 형식과 문서

- 형식 변경은 없다. 스키마 파일 8개, 생성 모듈, 규칙 `R01`~`R12`, 예제 파일은 바뀌지 않는다. `Issue`의 `rule`도 늘지 않는다(내보내기 문제는 `DdlIssue`다).
- 의존성: `packages/core`와 `packages/cli`의 `dependencies`는 그대로다. 루트의 `devDependencies`에 `pg`, `mysql2`, `@types/pg`가 더해진다.
- `docs/format-v0.md`: "엔터티"에 물리명이 없으면 DDL에서 `id`가 이름이 된다는 문장, "관계"의 `referentialIntegrity`에 DDL로 나가는 것은 `parentUpdate`와 `parentDelete`라는 문장, `model.yaml`의 `schemas`에 `linked` 스키마의 테이블은 DDL에서 만들지 않는다는 문장을 더하고 이 스펙을 가리킨다. `targets`의 "첫 항목이 DDL 생성 기본값"은 그대로 두고 CLI가 아직 쓰지 않는다고 적는다(9장).
- `CLAUDE.md`: "지금 상태"에 F06(`exportDdl`, 방언, `cli`의 세 명령). "명령"에 `pnpm test:db`와 `docker compose` 한 줄, `erdmaker export ddl`의 인자·출력·종료 코드, 바뀐 사용법 문구. CI의 순서에 작업 `db`.
- `docs/stage1-backlog.md`의 F06: 상태 줄을 더한다. 범위의 "CLI `erdmaker export ddl --dialect`."를 "CLI `erdmaker export ddl <dir> --dialect <mysql|postgresql>`(DDL은 stdout으로 낸다)."로, 수용 기준의 "(CI에서 컨테이너 또는 PGlite)"를 "(CI의 서비스 컨테이너 PostgreSQL 17, MySQL 8.4. `pnpm test:db`)"로 바꾼다.

## 6. 수용 기준

실행 방법, "예제", "빈 모델"(매니페스트만 있는 모델), "손으로 만든 모델"은 F05 6장과 같다. AC-12만 실제 DB가 필요하고 나머지는 `pnpm test`의 단위 테스트다. **기준 파일**은 `packages/core/src/ddl/golden/shop.postgresql.sql`과 `shop.mysql.sql`이다.

| # | 요구사항 | 확인 방법 | 통과 조건 |
| --- | --- | --- | --- |
| AC-01 | FR-01, FR-09 (백로그 1) | `core` 테스트 "예제 내보내기" | 예제를 `ddlDialects.postgresql`과 `ddlDialects.mysql`로 내보내면 `issues`가 `[]`, `counts`가 `{ tables: 10, columns: 35, primaryKeys: 10, uniqueKeys: 3, indexes: 1, foreignKeys: 12 }`이고 `text`가 기준 파일의 바이트와 같다. 글에 `\r`이 없고 `\n` 하나로 끝나며 `\n\n\n`이 없고 처음 세 줄이 FR-09의 머리말이다. `;\n`으로 끝나는 문장이 PostgreSQL 68개, MySQL 22개다. 기준 파일에서 `ORDERS`의 묶음과 그 FK 셋이 부록 B, C의 글과 같다. 글에 `TOTAL_AMT`와 `total_amt`가 없다 |
| AC-02 | FR-02 | `core` 테스트 "방언이 맡는 것" | 바꿔치기한 방언(함수마다 받은 인자를 기록한다)으로 예제를 내보내면: `mapType`이 `logical`인 컬럼에만 불리고(`postgresql` ID로 16번) 받은 타입이 모델의 객체가 아닌 사본이다. `createTable`이 FR-03의 순서로 10번, `addForeignKey`가 FR-07의 순서로 12번 불린다. `createTable`이 받은 `ORDERS`의 `columns` 이름이 속성 순서이고 `CREATED_AT`의 `default`가 `{ kind: 'expression', text: 'CURRENT_TIMESTAMP' }`, `ORD_NO`의 `mapped` 키가 없다. 방언이 돌려준 문장 `['A', 'B']`가 글에서 `A;\nB;\n`이다. `ddlDialects`가 얼려 있다 |
| AC-03 | FR-02 (백로그 3) | `cli` 테스트 "세 번째 방언" | 그 테스트 파일이 `@erdmaker/core`에서만 가져와 장난감 방언을 정의한다. 예제에 `product.spec`의 `physical.types.toy: TOYJSON`을 더한 모델을 내보내면 `issues`에 오류가 없고 글의 머리말 셋째 줄이 `-- dialect: toy`, `SPEC` 컬럼의 타입이 `TOYJSON`, 나머지 타입이 장난감 방언의 글자다. 한도 10 `characters`에 걸리는 이름마다 `identifier-too-long`이 나오는 것을 따로 본다. `packages/core/src`의 테스트가 아닌 파일에 `toy`가 없다(`git grep`) |
| AC-04 | FR-03 | `core` 테스트 "범위와 순서" | 손으로 만든 모델에서: `scope: logical`인 엔터티·속성·키·관계·서브타입이 글에 없다. `scope: physical`인 것은 `both`일 때와 같은 글이다. 엔터티 목록을 뒤집어도 테이블의 순서가 스키마, 테이블명 순이다(`b.T`, `a.U`, 스키마 없는 `Z`는 `Z`, `a.U`, `b.T`). `role: linked`인 스키마의 엔터티는 `CREATE TABLE`이 없고 `counts.tables`에 들지 않으며, 그 테이블을 부모로 한 FK는 있고 자식으로 한 FK는 없다. `physical.name`이 없는 엔터티와 속성은 `id`가 이름이고 경고가 하나씩이다. 컬럼이 없는 테이블은 `no-columns`다 |
| AC-05 | FR-04, 부록 A (F05에서 넘어옴) | `core` 테스트 "타입" | 부록 A의 행마다 그 타입 하나뿐인 속성을 두 방언에 내보내 컬럼의 타입 글자가 표와 같다. "오류"인 행은 `unsupported-type`이고 문구의 `<타입>`과 이유가 표와 같으며 `text`가 `''`다. "경고"인 행은 `type-approximated`다. `integer`에 `length: 3`, `string`에 `scale: 2`, `date`에 `precision: 3`은 `type-parameter-ignored`이고 글자에 매개변수가 없다. `physical.types`가 있는 속성은 그 글자가 그대로 나오고 `mapType`이 불리지 않는다. 도메인의 `physicalTypes`도 같다. 타입이 없는 속성은 `no-type` 하나다(`type-parameter-ignored`가 함께 나오지 않는다). 타입 없는 속성이 `scope: logical`이면 문제가 없다 |
| AC-06 | FR-05 | `core` 테스트 "NULL, 기본값, 주석" | `nullable: false`는 `NOT NULL`, `nullable: true`와 없는 것은 그 글이 없다. PK 속성에 `nullable`이 없으면 `NOT NULL`이 있고 `nullable-primary-key` 경고가 FR-08의 문구다(`nullable: true`도 같다. 두 컬럼 PK에서 속성마다 하나). 그 키가 `scope: logical`이면 경고도 `NOT NULL`도 없다. 기본값: `{ expression: 'now()' }`는 `DEFAULT now()`, 글 `it's`는 `DEFAULT 'it''s'`, 글 `a\b`는 PostgreSQL에서 `'a\b'`, MySQL에서 `'a\\b'`, 수 `1.5`, `-3`, `1e-7`은 `1.5`, `-3`, `1e-7`, `true`는 `TRUE`. 속성에 `default`가 없고 도메인에 있으면 도메인의 것, 둘 다 있으면 속성의 것이다. MySQL에서 길이 없는 `string`의 글 기본값은 `DEFAULT ('x')`이고 길이 있는 것은 `DEFAULT 'x'`다. 주석: 줄바꿈과 `'`가 든 `name`이 리터럴 안에 줄바꿈 그대로와 `''`로 있다. 이름에 U+0000이나 `\ud800` 하나가 든 속성은 `unencodable-text`다 |
| AC-07 | FR-06 | `core` 테스트 "키와 이름" | 예제에서 이름 없는 키와 FK의 이름이 `<테이블명>_<ID>`다(PostgreSQL의 글에 22개, PK 이름을 쓰지 않는 MySQL의 글에 13개. `ORDERS_pk`, `CORPORATE_CUSTOMER_ak_biz_reg_no`, `PERSONAL_CUSTOMER_customer_is_personal`). 적힌 이름 넷(`PK_CUSTOMER`, `UK_CUSTOMER_EMAIL`, `IX_ORDERS_CUST_DTM`, `FK_ORDERS_CUSTOMER`)이 그대로 나오되 MySQL의 글에는 `PK_CUSTOMER`가 없다. 손으로 만든 모델: 물리명이 `A`와 `a`인 두 속성은 `duplicate-name`(둘째에, 첫째를 말한다). 물리명 없는 엔터티 `t`와 `physical.name: T`인 엔터티도 같다. 두 테이블의 `inversion` 키가 같은 이름이면 PostgreSQL에서 `duplicate-name`, MySQL에서 문제 없음. 한 테이블의 `alternate`와 `inversion`이 같은 이름이면 MySQL에서 `duplicate-name`. FK 둘이 같은 이름이면 MySQL은 테이블이 달라도, PostgreSQL은 같은 테이블일 때만 `duplicate-name`. ASCII 64자 이름은 PostgreSQL에서 `identifier-too-long`(`64 bytes`, `63`)이고 MySQL에서 통과, 65자는 둘 다 오류. 한글 22자(66바이트)는 PostgreSQL에서 오류이고 MySQL에서 통과다. 테이블명 61자에 이름 없는 PK(만든 이름 64자)는 PostgreSQL에서 `; give it a physical name`으로 끝나는 오류이고 MySQL에서는 문제가 없다. 키에 `logical` 속성이 있으면 `key-column`. 길이 없는 `string`이 PK인 것은 MySQL에서 `key-type`이고 PostgreSQL에서 통과, `json`이 `alternate` 키인 것은 둘 다 `key-type`이다 |
| AC-08 | FR-10 (백로그 1) | `core` 테스트 "결정성" | 예제와 AC-12의 표 모델에서, 방언마다: 두 번 부른 결과가 `toEqual`이다. `serializeModel`로 메모리 어댑터에 쓰고 `loadModel`로 읽은 모델의 `text`가 같다. 엔터티·관계·서브타입 목록과 멤버를 씨앗을 정한 난수로 뒤섞고, 모든 객체의 키 순서를 뒤집고, 사전의 `domains`를 뒤집고, 항목의 `file`을 바꾼 모델의 `text`가 같다(20번). `definition`, 주제영역, 배치, `ext`, `validValues`, 동사구를 고친 모델의 `text`가 같다. 예제에서 `order`의 속성 둘의 자리를 바꾸면 `text`가 다르다. `Date.now`와 `Math.random`을 던지게 바꿔치기해도 결과가 같다 |
| AC-09 | FR-07 | `core` 테스트 "FK와 참조 동작" | 예제의 FK 12개가 FR-07의 순서이고 `ORDERS`의 셋이 부록 B와 같다. 손으로 만든 모델: `parentUpdate: cascade`만 적으면 `ON UPDATE CASCADE` 줄만 있다. `none`은 `NO ACTION`을 적는다. `set-default`는 PostgreSQL에서 `SET DEFAULT`, MySQL에서 `unsupported-action`이다. `nullable: false`인 FK 컬럼에 `parentDelete: set-null`은 `set-null-not-null`이고 PK에 든 FK 컬럼(`nullable` 없음)도 같다. `childInsert: restrict`가 적힌 관계는 경고 하나와 FK다. 두 속성 키의 FK는 컬럼이 키의 속성 순서다. `parentKey`가 `alternate` 키면 그 컬럼을 참조한다. 자기 참조와 두 테이블의 고리가 오류 없이 나온다. 부모 PK가 `scope: logical`, 부모 속성이 `logical`, 자식 속성이 `logical`인 세 모델은 각각 FR-08의 `foreign-key-not-physical` 문구다. 서브타입 멤버의 FK에 `ON` 절이 없다. **다대다**: `scope: logical`이면 문제가 없다. `both`에 `resolvedBy`가 없는 것, `resolvedBy`의 엔터티가 `logical`인 것, 한 끝에서 오는 관계가 없는 것이 각각 FR-08의 세 문구이고, 예제의 `product_has_tag`를 `scope: both`로 바꾼 모델은 문제가 없다 |
| AC-10 | FR-08, FR-12 | `core` 테스트 "문제와 드문 모양" | FR-08의 행마다 손으로 만든 모델 하나가 그 `code`, 심각도, `file`, `path`, `message`를 내고(문자열로 같다) "DDL" 칸대로 `text`가 `''`이거나 아니다. 오류 둘(`no-type`과 `duplicate-name`)이 있는 모델은 둘 다 알린다. `positions`를 주면 `line`과 `column`이 그 `path`의 것이다. 문제가 FR-01의 순서다. FR-12의 행마다: 검증 오류가 있는 여섯 모델은 `issues`가 `invalid-model` 하나(문구의 `<n>`이 `validateModel`의 오류 수), `text`가 `''`, `counts`가 모두 0이다. `manifest`가 없는 모델도 같다(문구가 다르다). 빈 모델은 `text`가 머리말 세 줄(`-- dialect: mysql\n`으로 끝난다)이고 문제가 없다. `createTable`이 던지는 방언과 수를 돌려주는 방언은 `internal` 하나다. `dictionaries`가 던지는 getter인 모델에 던지지 않는다. 모델이 호출 전후로 `toEqual`이고 얼린 모델에도 된다 |
| AC-11 | FR-11 | `cli` 테스트 "export ddl"(`bin`을 자식 프로세스로) | 예제에 `--dialect postgresql`: 종료 0, stdout이 기준 파일의 바이트와 같고 stderr가 비어 있다. `--dialect=mysql`과 `--dialect mysql <dir>` 순서도 된다. `format/v0/examples`(모델이 하나인 프로젝트 폴더)도 같은 stdout이다. 주석에 줄바꿈이 든 모델의 stdout에 그 줄바꿈이 날것으로 있다(`\n`이라는 두 글자가 아니다). PK 속성의 `nullable`을 지운 사본: 종료 0, stdout에 DDL, stderr에 `…: warning: … [nullable-primary-key]` 한 줄이고 그 줄의 위치가 `loadModel`의 위치 색인과 같다. 타입 없는 속성을 더한 사본: 종료 1, stdout이 비고 stderr가 `… [no-type]`, 빈 줄, `1 error(s)`다. 스키마 오류가 있는 사본: 종료 1, 그 오류 줄과 `1 error(s)`이고 `[invalid-model]`이 없다. 모델 둘인 폴더: 종료 2, `Several models in <dir> (2): a, b; give one model folder`. 모델 넷이면 셋과 `, …`. FR-11의 사용법 사례마다(`export`, `export sql x`, `export ddl`, `export ddl a b --dialect mysql`, `export ddl a`, `export ddl a --dialect`, `export ddl a --dialect=`, `export ddl a --dialect mysql --dialect mysql`, `export ddl a --out f --dialect mysql`) 종료 2와 그 한 줄. `--dialect oracle`은 `Unknown dialect: oracle. …`. 없는 폴더는 `Not a folder: …`. stdout을 첫 조각 뒤에 닫으면 스택이 없고 stderr가 비어 있다. `validate`와 `check-naming`의 예제 출력과 종료 코드가 전과 같다 |
| AC-12 | FR-13 (백로그 2) | `pnpm test:db`(CI의 작업 `db`) | PostgreSQL 17과 MySQL 8.4에서 FR-13의 1, 2가, PostgreSQL에서 3이 통과한다. 접속할 수 없으면 실패한다(건너뛰지 않는다). `pnpm test`는 `*.db.test.ts`를 돌리지 않는다 |
| AC-13 | FR-14 | `core` 테스트 "DDL 일의 양", 시간 테스트 `*.perf.test.ts` | **일의 양**(바꿔치기한 `noteWork`가 센 칸): 엔터티 500개와 1,000개(FR-14의 모양), 컬럼 1,000개와 2,000개인 테이블 하나(그 전부가 키 하나에 든다), 한 부모의 자식 1,000개와 2,000개, 같은 컬럼명 1,000쌍과 2,000쌍(문제가 그만큼)에서 두 배일 때 2.2배 이하이고 0이 아니다. **시간**(준비 1회 뒤 5회 중 가장 빠른 것, 구간 밖에서 결과를 단언한다): FR-14의 모델에서 방언마다 1,000 ms 미만이고 `counts`가 `{ tables: 1000, columns: 15000, primaryKeys: 1000, uniqueKeys: 0, indexes: 1000, foreignKeys: 999 }`, `issues`가 `[]`다 |
| AC-14 | FR-15, FR-16 | `pnpm test`, 병합 기준 커밋과의 `git diff` | FR-15의 표에 적은 테스트가 새 문구를 단언하고 나머지 F02~F05 테스트는 단언이 그대로다. `format/`, `packages/core/src/generated/`, `packages/core/src/validate/`에 차이가 없다. 네 스펙과 `docs/format-v0.md`, `CLAUDE.md`, 백로그가 FR-15, FR-16대로 고쳐져 있다. 새 공개 이름이 `@erdmaker/core`에서 가져와진다 |
| AC-15 | 전체 | `pnpm build && pnpm test && pnpm lint && pnpm validate:format` | 모두 성공이다. `packages/core/package.json`과 `packages/cli/package.json`의 `dependencies`가 그대로이고, F02의 브라우저 번들 테스트가 `exportDdl`을 부르는 번들로도 통과한다(코어의 기본 진입점에 Node API가 없다) |

## 7. 구현할 때 확인할 것

- 2장의 수와 부록 B, C의 글은 임시 스크립트의 답이다. 구현으로 다시 확인하고, 다르면 같은 조건을 검사하도록 고친다(조건을 낮추지 않는다). 기준 파일은 구현의 출력을 눈으로 부록과 견준 뒤에 둔다.
- 부록 A의 "확인" 칸이 **기억**인 것은 문서나 실행으로 확인하지 않았다(웹의 공식 문서는 보지 않았다). AC-12의 표 모델이 실행으로 확인하는 것은 "받는 값"이고, 한도 밖의 값을 DBMS가 거부하는지는 2장에서 한 번 본 것이다.
- PostgreSQL 16과 MySQL 8.0에서는 돌려 보지 않았다. 부록 A와 FR-09의 문법에 17과 8.4에만 있는 것은 쓰지 않았다고 판단하지만 확인은 아니다.
- 예약어 목록은 PostgreSQL 17.11의 `pg_get_keywords()`에서 뽑아 내장한다(101개). 서버가 새 낱말을 더하면 AC-12의 3이 실패해 알려 준다.
- F05의 색인(`command/dictionary/dictionary-index.ts`)이 도메인의 `default`를 싣고 있는지는 읽지 않았다. 싣지 않으면 색인에 더하거나 따로 읽는다(계획에서 정한다). `resolveType`과 같은 "읽히는 것 가운데 첫 것"이어야 한다.
- `main.ts`의 `Output`은 한 줄씩 `oneLine`을 거쳐 쓴다. DDL을 날것으로 쓰는 길을 더하되 닫힌 출력의 처리(`cli`의 `stopped`)를 함께 거치게 한다.
- CI의 작업 `db`가 실제로 얼마나 걸리는지는 첫 PR에서 본다. 서비스의 상태 확인이 끝나기 전에 테스트가 시작하지 않게 한다.
- F07(가져오기)이 기대는 것: 주석이 논리명이다. PostgreSQL의 인용하지 않은 이름은 DBMS에서 소문자다. MySQL의 PK에는 이름이 없다. `none`은 `NO ACTION`으로 적히고 절이 없는 것과 다르다. "가져오기 → 내보내기 → 다시 가져오기"가 같으려면 F07이 이 넷을 같은 뜻으로 읽어야 한다.
- 스펙의 모순을 보면 구현을 멈추고 보고한다(결정 기록 D-00).

## 8. 알려진 한계

- **형식에 없는 것은 `physical.types`로만 적는다.** 시간대가 있는 시각, 자동 증가, 열거형, 부호 없는 정수. F04가 이주된 속성에 부모의 `physical.types`를 옮겨 적으므로, PK에 `bigserial`이나 `bigint AUTO_INCREMENT`를 적으면 그것을 참조하는 FK 컬럼에도 같은 글자가 들어가 틀린 DDL이 된다. 지금은 피할 길이 없다(9장의 1).
- **`physical` 타입 글자와 기본값의 식은 검사하지 않는다.** 적힌 그대로 들어가고 틀리면 DBMS가 거부한다. 다른 DBMS의 문법으로 적은 식(`now()`)은 방언마다 고쳐지지 않는다. MySQL에서 `datetime(3)`의 기본값은 `CURRENT_TIMESTAMP(3)`이어야 하는데(2장에서 확인) 맞춰 주지 않는다. `physical` 글자의 타입은 `key-type`과 MySQL의 괄호 기본값도 적용받지 않는다.
- **`CHECK`가 없다.** 유효값과 서브타입의 구분자·완전성·배타성은 DDL에 나가지 않는다.
- **참조 동작은 둘뿐이다.** 나머지 넷은 경고만 한다. MySQL은 `set-default`를 내보내지 못한다.
- **스키마와 데이터베이스를 만들지 않는다.** `physical.schema`가 적힌 모델의 DDL은 그 스키마가 있어야 들어간다. `linked` 스키마의 테이블이 없으면 그리로 가는 FK가 실패한다.
- **MySQL의 테이블 옵션이 없다.** 엔진과 문자 집합은 그 데이터베이스의 기본값을 따른다. `varchar`의 한도 16,383은 utf8mb4일 때의 것이고(2장에서 확인) 다른 문자 집합에서는 달라진다. 행 전체의 크기 한도(65,535바이트)는 보지 않는다.
- **MySQL에서 `NO_BACKSLASH_ESCAPES` 모드이면** 역슬래시가 든 주석과 기본값이 두 배가 된다. PostgreSQL에서 `standard_conforming_strings`를 끈 서버에서는 역슬래시가 이스케이프로 읽힌다.
- **PostgreSQL의 이름은 인용하지 않으면 소문자가 된다.** 대소문자를 지키려면 이름에 평범하지 않은 글자가 있어야 하는데, 그것을 고르는 설정은 없다.
- **이름의 겹침은 ASCII 대소문자만 접는다.** MySQL이 같게 보는 다른 글자(악센트)는 잡지 못하고, PostgreSQL에서 인용돼 실제로는 다른 두 이름(`"가 A"`, `"가 a"`)을 겹쳤다고 한다. MySQL이 FK를 위해 스스로 만드는 인덱스의 이름(FK 이름과 같다)이 다른 인덱스와 겹치는 것, 테이블명의 대소문자를 가리는지(`lower_case_table_names`)는 보지 않는다.
- **주석의 길이를 보지 않는다.** MySQL의 주석 한도를 넘는 논리명은 DBMS가 거부한다.
- **오류 하나가 전체를 막는다.** 타입 없는 속성 하나, 풀지 않은 물리 다대다 하나가 있어도 DDL이 나오지 않는다. 일부만 내는 길은 없다.
- **모델 하나만 내보낸다.** 프로젝트의 모델들을 한 스크립트로 묶지 않는다.
- **FK를 뒤에 더할 수 없는 DBMS는 이 인터페이스로 만들 수 없다**(SQLite). 문장의 순서를 방언이 정하지 못한다.
- **`exportDdl`은 `validateModel`을 매번 돈다.** 편집기가 이미 가진 검증 결과를 넘겨받는 길이 없다. 1,000 엔터티에서 약 80 ms다.
- **이주된 컬럼의 기본값은 부모를 따르지 않는다.** 자식 속성에 적힌 것과 자식 속성의 도메인으로 정한다(도메인은 부모와 같으므로 도메인의 기본값은 FK 컬럼에도 붙는다).

## 9. 열린 질문

범위 밖이라 넣지 않았다. 답이 필요하면 따로 정한다.

1. **형식에 자동 증가와 시간대를 적을 자리.** 지금은 `physical.types`뿐이고 FK로 옮겨 가는 문제가 있다(8장). 형식을 바꾼다면 속성에 `identity: true` 같은 키 하나와 `dataType`의 `datetime`에 `timeZone: true`가 필요하고, F04의 이주가 `identity`를 옮기지 않아야 한다. 이 스펙은 형식을 바꾸지 않는 쪽으로 적었다.
2. **`CHECK` 제약**(유효값, 구분자). 낼지, 속성마다 고를지, MySQL 8.0.16 전의 서버를 어떻게 할지.
3. **`--dialect`가 없을 때 `targets`의 첫 항목 쓰기.** 형식 문서가 "DDL 생성 기본값"이라고 적어 뒀다. `targets`에 없는 방언으로 내보낼 때 경고할지도 함께다.
4. **`--out <file>`과 여러 모델의 내보내기.** 파일로 쓰면 어댑터를 거치고 준 경로 밖에 쓰지 않는 규칙이 필요하다.
5. **MySQL의 엔진·문자 집합·콜레이션, 테이블스페이스.** 형식에 적을 자리(`model.yaml`의 `targets` 항목 등)가 필요하다. `ext`는 코어가 해석하지 않는다.
6. **`CREATE SCHEMA`를 내는 선택 인자**와 `linked` 테이블을 개발용으로 함께 만드는 선택 인자.
7. **PostgreSQL에서 이름을 언제나 인용하는 선택**(대소문자 보존). MySQL의 `boolean`을 `tinyint(1)` 대신 다른 것으로, `uuid`를 `binary(16)`으로 내는 선택.
8. **만든 이름의 모양.** 지금은 `<테이블명>_<ID>`다. 예제가 손으로 적은 이름은 `PK_CUSTOMER`, `UK_CUSTOMER_EMAIL`, `FK_ORDERS_CUSTOMER` 꼴이라 한 글에 두 모양이 섞인다. 접두 규칙을 설정으로 받으려면 형식에 자리가 필요하다.
9. **오류가 있어도 나머지를 내는 길**(`--force`류)과 여러 DBMS 버전의 CI 행렬(PostgreSQL 16, MySQL 8.0).
10. **F15(DBML, 정의서)가 FR-02의 중간 표현을 함께 쓸지.** 지금은 `exportDdl` 안에서만 만들고 공개 함수로 내지 않는다.

## 부록 A. 타입 표

`mapType`이 받는 것은 FR-04가 거른 타입이다. "카탈로그"는 넣은 뒤 `information_schema.columns`의 `column_type`(MySQL)과 `format_type`(PostgreSQL)이 보여 준 글자다. "확인"의 **실행**은 2026-11-29에 PostgreSQL 17.11과 MySQL 8.4.13 컨테이너에 그 타입의 컬럼을 만들어 본 것이고(한도는 한도 밖의 값이 거부되는 것까지), **기억**은 문서도 실행도 거치지 않은 것이다. 공식 문서의 쪽은 보지 않았다.

| `base`와 매개변수 | `postgresql` | 카탈로그 | `mysql` | 카탈로그 | 확인 |
| --- | --- | --- | --- | --- | --- |
| `string`, `length` n | `varchar(n)`. n > 10,485,760은 오류(`length is over 10485760`) | `character varying(n)` | `varchar(n)`. n > 16,383은 오류(`length is over 16383`) | `varchar(n)` | 실행(두 한도 포함) |
| `string`, 길이 없음 | `text` | `text` | `longtext`, `keyable: false` | `longtext` | 실행(MySQL에서 키에 쓰면 거부되는 것 포함) |
| `integer` | `integer` | `integer` | `int` | `int` | 실행 |
| `decimal`, `precision` p와 `scale` s | `numeric(p,s)`. p > 1,000이나 s > 1,000은 오류 | `numeric(p,s)` | `decimal(p,s)`. p > 65, s > 30, s > p는 오류 | `decimal(p,s)` | 실행(PostgreSQL이 s > p를 받는 것, MySQL의 세 한도 포함) |
| `decimal`, `precision` p만 | `numeric(p)` | `numeric(p,0)` | `decimal(p)` | `decimal(p,0)` | 실행 |
| `decimal`, 둘 다 없음 | `numeric` | `numeric` | `decimal`, 경고(`decimal without a precision is decimal(10,0) in mysql`) | `decimal(10,0)` | 실행 |
| `decimal`, `scale`만 | 오류(`a scale needs a precision`) | | 같다 | | 규칙(실행할 것이 없다) |
| `float`, 정밀도 없음 | `double precision` | `double precision` | `double` | `double` | 실행 |
| `float`, `precision` p | `float(p)`. p > 53은 오류 | 24 이하 `real`, 그 위 `double precision` | `float(p)`. p > 53은 오류 | 24 이하 `float`, 그 위 `double` | 실행(10과 30, 54의 거부). 24와 25의 경계는 기억 |
| `boolean` | `boolean` | `boolean` | `tinyint(1)` | `tinyint(1)` | 실행 |
| `date` | `date` | `date` | `date` | `date` | 실행 |
| `time`, 정밀도 없음 | `time` | `time without time zone` | `time` | `time` | 실행 |
| `time`, `precision` p | `time(p)`. p > 6은 오류 | `time(p) without time zone` | `time(p)`. p > 6은 오류 | `time(p)` | 실행(PostgreSQL은 7을 경고와 함께 6으로 줄인다. 그래서 방언이 막는다) |
| `datetime`, 정밀도 없음 | `timestamp` | `timestamp without time zone` | `datetime` | `datetime` | 실행 |
| `datetime`, `precision` p | `timestamp(p)`. p > 6은 오류 | `timestamp(p) without time zone` | `datetime(p)`. p > 6은 오류 | `datetime(p)` | 실행(6). 7의 거부는 `time`에서만 실행했고 `datetime`은 기억 |
| `binary`, `length` n | `bytea`, 경고(`bytea has no length; length <n> is not enforced`) | `bytea` | `varbinary(n)`. n > 65,535는 오류 | `varbinary(n)` | 실행(`bytea`, `varbinary(16)`, 65,536의 거부) |
| `binary`, 길이 없음 | `bytea` | `bytea` | `longblob`, `keyable: false` | `longblob` | 실행. `longblob`이 키에서 거부되는 것은 `longtext`의 실행에서 미룬 기억 |
| `json` | `json`, `keyable: false` | `json` | `json`, `keyable: false` | `json` | 실행(두 DBMS가 키에서 거부하는 것 포함) |
| `uuid` | `uuid` | `uuid` | `char(36)` | `char(36)` | 실행 |

- 형식의 `length`·`precision`은 1 이상, `scale`은 0 이상이라 아래쪽 한도는 따로 보지 않는다.
- 실행으로 보지 않은 것(기억): PostgreSQL의 식별자 한도가 문자가 아니라 바이트라는 것과 MySQL의 것이 문자라는 것(ASCII 63·64·65자만 실행했다), MySQL 주석의 길이 한도, PostgreSQL 16과 MySQL 8.0에서의 같은 동작, 표현식 기본값이 MySQL 8.0.13부터이고 `CHECK`가 8.0.16부터 지켜진다는 것.
- `mapped`의 시각 타입에 시간대가 없다(`timestamp`는 `without time zone`이다). 정밀도를 적지 않은 `datetime`은 PostgreSQL에서 마이크로초, MySQL에서 초 단위다(기억).

## 부록 B. PostgreSQL의 `ORDERS`

예제의 `order` 엔터티(속성 7개, 그 가운데 `total_amt`가 `logical`)와 그 FK 셋이다. 타입 `bigint`는 도메인 `number`의 `physicalTypes`, `timestamp`는 도메인 `datetime`의 논리 타입에서 왔다. `ORDERS_pk`, `ORDERS_order_bills_to`, `ORDERS_order_ships_to`는 만든 이름이다. 글의 처음은 머리말이고, FK 셋은 모든 테이블 뒤에 다른 FK들 사이의 자기 자리에 있다.

```sql
-- erdmaker DDL export
-- model: shop
-- dialect: postgresql
```

```sql
CREATE TABLE ORDERS (
  ORD_NO bigint NOT NULL,
  CUST_NO bigint NOT NULL,
  SHIP_ADDR_NO bigint NOT NULL,
  BILL_ADDR_NO bigint,
  ORD_DTM timestamp NOT NULL,
  CREATED_AT timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ORDERS_pk PRIMARY KEY (ORD_NO)
);
CREATE INDEX IX_ORDERS_CUST_DTM ON ORDERS (CUST_NO, ORD_DTM);
COMMENT ON TABLE ORDERS IS '주문';
COMMENT ON COLUMN ORDERS.ORD_NO IS '주문번호';
COMMENT ON COLUMN ORDERS.CUST_NO IS '고객번호';
COMMENT ON COLUMN ORDERS.SHIP_ADDR_NO IS '배송주소번호';
COMMENT ON COLUMN ORDERS.BILL_ADDR_NO IS '청구주소번호';
COMMENT ON COLUMN ORDERS.ORD_DTM IS '주문일시';
COMMENT ON COLUMN ORDERS.CREATED_AT IS '생성일시';
```

```sql
ALTER TABLE ORDERS
  ADD CONSTRAINT FK_ORDERS_CUSTOMER FOREIGN KEY (CUST_NO)
  REFERENCES CUSTOMER (CUST_NO)
  ON DELETE RESTRICT
  ON UPDATE RESTRICT;

ALTER TABLE ORDERS
  ADD CONSTRAINT ORDERS_order_bills_to FOREIGN KEY (BILL_ADDR_NO)
  REFERENCES ADDRESS (ADDR_NO)
  ON DELETE SET NULL;

ALTER TABLE ORDERS
  ADD CONSTRAINT ORDERS_order_ships_to FOREIGN KEY (SHIP_ADDR_NO)
  REFERENCES ADDRESS (ADDR_NO);
```

## 부록 C. MySQL의 `ORDERS`

같은 엔터티다. `datetime`은 논리 타입 `datetime`의 MySQL 글자다. PK에 이름이 없고 인덱스와 주석이 `CREATE TABLE` 안에 있다.

```sql
CREATE TABLE `ORDERS` (
  `ORD_NO` bigint NOT NULL COMMENT '주문번호',
  `CUST_NO` bigint NOT NULL COMMENT '고객번호',
  `SHIP_ADDR_NO` bigint NOT NULL COMMENT '배송주소번호',
  `BILL_ADDR_NO` bigint COMMENT '청구주소번호',
  `ORD_DTM` datetime NOT NULL COMMENT '주문일시',
  `CREATED_AT` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성일시',
  PRIMARY KEY (`ORD_NO`),
  INDEX `IX_ORDERS_CUST_DTM` (`CUST_NO`, `ORD_DTM`)
) COMMENT = '주문';
```

```sql
ALTER TABLE `ORDERS`
  ADD CONSTRAINT `FK_ORDERS_CUSTOMER` FOREIGN KEY (`CUST_NO`)
  REFERENCES `CUSTOMER` (`CUST_NO`)
  ON DELETE RESTRICT
  ON UPDATE RESTRICT;

ALTER TABLE `ORDERS`
  ADD CONSTRAINT `ORDERS_order_bills_to` FOREIGN KEY (`BILL_ADDR_NO`)
  REFERENCES `ADDRESS` (`ADDR_NO`)
  ON DELETE SET NULL;

ALTER TABLE `ORDERS`
  ADD CONSTRAINT `ORDERS_order_ships_to` FOREIGN KEY (`SHIP_ADDR_NO`)
  REFERENCES `ADDRESS` (`ADDR_NO`);
```

두 글에서 테이블의 순서는 `ADDRESS`, `CATEGORY`, `CORPORATE_CUSTOMER`, `CUSTOMER`, `ORDERS`, `ORDER_ITEM`, `PERSONAL_CUSTOMER`, `PRODUCT`, `PRODUCT_TAG`, `TAG`이고, FK의 순서는 `ADDRESS_customer_has_address`, `CATEGORY_category_has_subcategory`, `CORPORATE_CUSTOMER_customer_is_corporate`, `FK_ORDERS_CUSTOMER`, `ORDERS_order_bills_to`, `ORDERS_order_ships_to`, `ORDER_ITEM_order_contains_item`, `ORDER_ITEM_product_ordered_as_item`, `PERSONAL_CUSTOMER_customer_is_personal`, `PRODUCT_category_classifies_product`, `PRODUCT_TAG_product_tag_product`, `PRODUCT_TAG_product_tag_tag`다.
