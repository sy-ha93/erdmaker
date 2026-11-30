# F07 `ddl-import` 스펙

작성: 2026-11-30 (Codex 스펙 리뷰 3회 반영) · 기준 문서: [stage1-backlog.md](../stage1-backlog.md) F07·P5·D3, [format-v0.md](../format-v0.md), [ddl-export.md](./ddl-export.md)(F06)와 [그 부록](./ddl-export-appendix.md), [core-relationships.md](./core-relationships.md)(F04), [core-commands.md](./core-commands.md)(F03), [core-model-io.md](./core-model-io.md)(F02), [결정 기록](../decisions/ddl-import.md), `CLAUDE.md` · 부록: [ddl-import-appendix.md](./ddl-import-appendix.md)(읽는 문법, 타입 표, 예제의 기대값, 파서 실험, 대체 스키마)

- **상태**: 스펙 초안
- **브랜치**: `feature/ddl-import`
- **분량**: 5일

"F06 FR-06"처럼 적은 것은 그 스펙의 절이고, 접두 없는 `FR-`와 `AC-`는 이 문서의 것이다. **방언**은 `mysql`과 `postgresql` 둘이다. **링크**는 F04의 뜻(다대다가 아닌 관계와 서브타입 멤버)이고 가져오기가 만드는 링크는 관계뿐이다. **날것 타입**은 `physical.types`에 적힌 글자, **아는 타입**은 F06의 방언이 논리 타입에서 만든 글자다(F06과 같은 말). **철자**는 타입 글자를 견주려고 정리한 꼴이다(부록 B). **기준 DDL**은 F06의 `packages/core/src/ddl/golden/shop.{postgresql,mysql}.sql`이다.

## 1. 목적

있는 DB의 DDL 글 하나를 형식 v0의 새 모델로 바꾼다. 테이블은 엔터티, 컬럼은 속성, 키와 인덱스는 키 그룹, FK는 관계와 `migratedFrom`이 되고, 주석이 논리명이 된다. 모르는 것은 지어내지 않는다: 읽지 못한 문장과 모델에 담지 못한 것은 **모델에 넣지 않고 입력의 위치와 함께 알린다.** 가져온 모델은 언제나 `validateModel`을 통과하고, 그것을 같은 방언으로 내보낸 DDL을 다시 가져오면 같은 파일들이 나온다(FR-11). **가져오기는 초안을 만드는 일이다**: 결과는 사람이 고칠 모델이고, 읽지 못한 문장이 있어도 나머지로 모델을 만든다(결정 6).

## 2. 지금 상태

- DDL을 읽는 코드는 없다. `packages/core/src/index.ts`에 가져오기에 관한 공개 이름이 없고 CLI는 `validate`, `check-naming`, `export ddl` 셋이다(`packages/cli/src/main.ts`의 `USAGE`, `EXPORT_USAGE`, `COMMAND_USAGE`).
- 기획의 기술 선택은 SQL 파서로 `node-sql-parser`를 적었다(`docs/planning.md` 5.3절, `CLAUDE.md`의 표). 이 스펙은 그것을 쓰지 않는다(결정 1, 부록 D).
- F06이 넘긴 것(F06 7장): 이름은 인용돼 글자 그대로다. 주석이 논리명이다. MySQL의 PK에는 이름이 없다. `none`은 `NO ACTION`으로 적히고 절이 없는 것과 다르다. MySQL의 식 기본값은 괄호 안에 있다. 이주된 컬럼의 `bigserial`·`AUTO_INCREMENT`는 자동 증가를 뗀 타입으로 나간다. 키와 FK에 `physical.name`이 없으면 이름이 `<테이블명>_<ID>`로 만들어진다(F06 FR-06).
- 명령 API(F03, F04)로 만들 수 없는 것(코드와 스펙을 읽어 확인했다): `model.yaml`(`schemas`, `areaGroups`, `targets`)과 배치 파일을 만드는 명령이 없다. `batch`는 명령 1,000개까지다. `relationship.create`는 이주된 속성을 **새로 만들어** 자식의 속성 목록 끝에 붙인다(F04 FR-03의 7). 있는 컬럼을 이주된 속성으로 삼는 명령은 없다.
- 검증기가 가져온 모델에 요구하는 것(`packages/core/src/validate/rules/`): 이주된 속성의 `domain`이나 `type`이 부모 속성과 같다(`R06`. `physical.types`는 견주지 않는다). `rolenamed`가 아니면 `name`이 부모와 같다(`R06`). 자기 참조로 이주된 속성은 `rolenamed`다(`R07`). 식별 관계의 이주 속성은 자식 PK에 들고, 비식별 관계의 이주 속성 하나가 자식 PK의 전부일 수 없다(`R05`). 참조하는 키는 부모의 PK이거나 `parentKey`가 가리키는 `alternate` 키다(`R04`).
- F04의 맞추기(FR-03의 6)는 이주된 속성의 타입 필드(`type`과 `physical.types`)를 부모의 것으로, `nullable`을 링크에서 계산한 값으로 덮는다. 롤네임이 아닌 대상은 `name`·`term`·`physical.name`도 부모의 것이 된다. 가져온 모델이 이것과 어긋나면 사용자가 관계를 고칠 때 손대지 않은 컬럼이 바뀐다.
- **돌려 본 것**(2026-11-30, WSL2, Node 22.23.3, Docker 29, 이미지 `postgres:17.11`·`mysql:8.4.13`. 빌드돼 있던 `packages/core/dist`와, 이 스펙의 규칙을 옮긴 임시 스크립트(렉서 약 160줄, 파서와 모델 만들기 약 800줄). 구현은 아직 없다).
  1. **파서 실험**(부록 D): `node-sql-parser` 5.4.0은 기준 DDL 둘을 통째로 읽는다(68문장, 22문장). `pg_dump`와 `mysqldump`의 글은 통째로는 던진다(`\restrict` 줄, `DELIMITER`). 문장을 나눠 주어도 사용자 정의 타입의 컬럼이 하나 있는 `CREATE TABLE` 전체, `DEFERRABLE`·`NOT VALID`인 FK, 한글 이름을 읽지 못한다. 타입은 조각난 AST로만 주고 원문 글자를 주지 않는다.
  2. **기준 DDL 가져오기**(부록 C. `modelId: 'shop'`으로): 두 방언 모두 문제 0개, 엔터티 10, 속성 35, 관계 12, 파일 25개다. 그 모델을 내보낸 글이 **기준 DDL과 바이트까지 같다.** 다시 가져온 모델의 파일들이 처음과 바이트까지 같다.
  3. **실제 덤프**: 기준 DDL을 두 컨테이너에 넣고 `pg_dump --schema-only`(688줄, 106문장)와 `mysqldump --no-data`(205줄, 68문장)로 뜬 글을 가져왔다. `mysqldump`의 결과는 2의 모델과 파일이 바이트까지 같다. `pg_dump`의 결과는 스키마 `public`이 적힌 것(엔터티마다 `physical.schema`, `model.yaml`의 `schemas`)만 다르다. 뷰, 트리거, 함수, 열거형, 배열, identity, `CHECK`, 부분·식·FULLTEXT 인덱스, `ON UPDATE CURRENT_TIMESTAMP`, 문자 집합을 넣은 덤프 둘(13·12 테이블)도 검증을 통과했고, 내보낸 글이 빈 데이터베이스에 오류 없이 들어갔으며(PostgreSQL은 스키마 둘과 열거형 타입을 먼저 만들었다), 그 DB를 다시 뜬 덤프를 가져온 모델이 처음과 같았다.
  4. **363 테이블**: 임시 생성기의 스키마(테이블 363, 컬럼 4,109, FK 427. `pg_dump` 꼴 602,644바이트·6,362문장, `mysqldump` 꼴 411,125바이트·729문장)를 가져오면 두 방언 모두 문제 0개, 엔터티 363, 관계 427, 주제영역 11개, 파일 813개이고 검증 오류가 없다. 왕복(FR-11)이 바이트까지 같다. 내보낸 글이 두 컨테이너에 오류 없이 들어갔다. 시간은 5회 중 가장 빠른 것이 약 110 ms다(렉서 14~25, 파서 14, 모델 만들기 42, `validateModel` 30). 테이블 5,000개(8.7 MB)는 약 2초였다.
  5. **명령으로 쌓기**: 같은 363 테이블을 `entity.create`·`attribute.create`·`key.create` 5,096개(관계 없이)로 만들면 `batch` 여섯 번에 562 ms다. 묶음이 여섯으로 갈려 한 번에 되돌릴 수 없다.
  6. **다시 맞추기**: 4의 모델과 기준 DDL의 모델에서 모든 관계에 `relationship.update`의 `resync: true`를 실행해도 파일이 바뀌지 않는다. 바뀌거나 거부되는 경우는 넷이고 모두 경고가 난 모델이다: 자식과 부모의 타입이 다른 FK, identity 컬럼을 참조하는 FK, NULL 허용이 섞인 복합 FK(이 셋은 파일이 바뀐다), 한 컬럼이 타입 글자가 서로 다른 두 부모를 참조하는 것(`resync`가 `validation`으로 거부된다. 8장).
  7. **실제 DB를 거친 왕복**에서 달라지는 것 둘: PostgreSQL은 스키마 없는 테이블을 `public.`으로 적어 돌려주고, 두 DBMS 모두 적어 넣은 `NO ACTION`을 덤프에 적지 않는다(`none`이 사라진다).
  8. 큰 입력: 363 테이블 뒤에 `INSERT` 문장 15만 개(16 MiB)를 붙인 글이 1.5초, 60만 개(64 MiB)가 5.8초였다(임시 스크립트는 건너뛴 문장의 토큰을 쥐고 있어 힙이 2.1 GB까지 갔다. FR-15).
  9. **리뷰 뒤에 컨테이너에서 확인한 DBMS의 동작**: (가) MySQL은 `text`·`tinytext`·`mediumtext`·`longtext`·`blob`·`json`·`geometry` 컬럼의 리터럴 기본값(`DEFAULT 'x'`)을 오류 1101로 거부하고 괄호로 싼 것(`DEFAULT ('x')`)은 받는다. (나) 한정되지 않은 FK 부모: PostgreSQL은 `search_path`의 첫 일치를 고른다(`search_path = b, a`에서 `a.c`의 `REFERENCES p`가 `b.p`가 됐고, 경로에 없으면 자식의 스키마 `a`에 `p`가 있어도 오류다). MySQL은 **자식 테이블의 데이터베이스**에서만 찾는다(`USE xb` 뒤의 `xa.c`가 `xa.p`를 참조했고, 자식의 데이터베이스에 없으면 오류 1824다). (다) 선언만으로 NOT NULL이 되는 것: PostgreSQL의 `serial`과 `GENERATED ALWAYS\|BY DEFAULT AS IDENTITY`, MySQL의 `AUTO_INCREMENT`와 `serial`(PK가 아니어도). `integer DEFAULT nextval('sq')`는 NULL을 허용한다. (라) `pg_dump`는 serial 컬럼을 `integer NOT NULL`, `CREATE SEQUENCE`, `ALTER SEQUENCE <시퀀스> OWNED BY <테이블>.<컬럼>`, `ALTER TABLE ONLY … ALTER COLUMN … SET DEFAULT nextval('<시퀀스>'::regclass)`로 적고, 손으로 `DEFAULT nextval('sq')`를 적은 컬럼은 `CREATE TABLE` 안에 기본값을 그대로 적는다(`OWNED BY` 없음). (마) PostgreSQL은 컬럼절의 `UNIQUE NULLS NOT DISTINCT`, `PRIMARY KEY DEFERRABLE INITIALLY DEFERRED`, `UNIQUE USING INDEX TABLESPACE …`, 인덱스 요소의 `COLLATE pg_catalog."C" pg_catalog.text_pattern_ops`, `COMMENT ON … IS $$…$$`, 컬럼 목록이 있는 `CREATE TABLE d2 (a) AS SELECT 1`을 받는다. MySQL은 `CREATE TABLE n (b int) SELECT 2 AS a`를 받고(컬럼이 `b`, `a`) 테이블 `COMMENT 'a' 'b'`(이어 쓴 리터럴)는 문법 오류다.
  10. **3회차 리뷰 뒤에 컨테이너에서 확인한 것**: (가) MySQL의 `id SERIAL`은 `bigint unsigned NOT NULL AUTO_INCREMENT`와 **컬럼명과 같은 이름의 UNIQUE 인덱스**(`id`)가 된다. `SERIAL PRIMARY KEY`는 PK와 그 UNIQUE 인덱스 둘 다 생긴다. `mysqldump`는 그것을 `bigint unsigned NOT NULL AUTO_INCREMENT`와 `UNIQUE KEY \`id\` (\`id\`)`로 적는다. `p(id SERIAL)`을 참조하는 FK는 만들어진다. `id serial, CONSTRAINT id UNIQUE (id)`는 오류 1061(같은 키 이름)이고 `id bigint unsigned AUTO_INCREMENT NOT NULL, CONSTRAINT \`id\` UNIQUE (\`id\`)`는 받는다. (나) MySQL의 `FOREIGN KEY idx (a) REFERENCES …`에서 `idx`는 **인덱스의 이름**이다: FK 제약의 이름은 `f1_ibfk_1`이고 인덱스가 `idx`다. `CONSTRAINT cn FOREIGN KEY idx2 (a)`는 제약도 인덱스도 `cn`이다(`idx2`는 쓰이지 않는다). `MODIFY id SERIAL`을 되풀이하면 UNIQUE 인덱스가 `id`, `id_2`, `id_3`으로 늘고, `id`라는 인덱스가 이미 있는 테이블의 `MODIFY id SERIAL`은 `id_2`를 만들며, `id SERIAL UNIQUE`는 인덱스가 `id` 하나다. 한 테이블의 둘째 `SERIAL` 컬럼은 오류 1075다. (다) MySQL 8.4.13은 `MATCH`가 적힌 FK의 동작을 **무시하지 않는다**: `MATCH SIMPLE ON DELETE CASCADE ON UPDATE SET NULL`의 `REFERENTIAL_CONSTRAINTS`가 `DELETE_RULE = CASCADE`, `UPDATE_RULE = SET NULL`, `MATCH_OPTION = NONE`이고, `MATCH FULL ON DELETE CASCADE`는 `CASCADE`와 `MATCH_OPTION = FULL`이다(리뷰가 든 문서의 말과 다르다). (라) PostgreSQL에서 `set_config('search_path', '', false)` 뒤의 한정하지 않은 `CREATE TABLE t1 (a int)`는 `no schema has been selected to create in` 오류다. (마) 사용자 정의 타입 `public.identity`의 컬럼은 NULL을 허용한다. (바) PostgreSQL은 괄호 없는 `DEFAULT CASE WHEN TRUE THEN NULL ELSE 0 END NOT NULL`을 받고, `DEFAULT 'a' || 'b' COLLATE "C"`의 `COLLATE`는 기본값의 식에 들지 않는다(`pg_get_expr`이 `('a'::text || 'b'::text)`). 괄호 없는 `DEFAULT 0 IS NOT NULL`, `DEFAULT 1 + NOT NULL`, `DEFAULT true AND false`, `DEFAULT NOT true`는 문법 오류이고 `DEFAULT (0 IS NOT NULL)`, `DEFAULT 1 + 2 NOT NULL`은 받는다.

## 3. 범위

**포함**: 순수 함수 `importDdl`(렉서, 문장 나누기, 읽는 문장의 파서, 모델 만들기). 테이블·컬럼·타입·NULL 여부·기본값·주석, PK·UNIQUE·인덱스, FK와 참조 동작. 스키마와 `schemas`. 주제영역 초안과 격자 배치, 초안을 끄는 옵션. 가져올 때의 문제 22종(FR-10). CLI `erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir>`. 공개용 대체 스키마의 생성기와 덤프 표본. 실제 DB에 내보낸 글을 넣어 보는 테스트(`pnpm test:db`)와 비공개 스키마용 선택 테스트.

**제외**:

- FK 제약이 없는 스키마의 관계 추정, 뷰·트리거·프로시저(백로그). 시퀀스, 사용자 정의 타입, 권한도 가져오지 않는다(시퀀스는 `OWNED BY`만 읽어 serial을 되돌리는 데 쓴다).
- `CHECK`·`EXCLUDE` 제약, 부분·식·접두 길이·FULLTEXT·SPATIAL 인덱스, 지연 제약: **경고와 함께** 버린다(FR-10).
- 테이블 옵션(엔진, 문자 집합, 콜레이션, 행 형식, `PARTITION BY`, `WITH (…)`, `TABLESPACE`): **조용히** 버린다(FR-10의 "조용한 것". 덤프의 모든 테이블에 붙어 있어 경고가 뜻이 없다). 테이블 옵션 가운데 경고가 나는 것은 `INHERITS` 하나다(컬럼을 잃는다).
- 있는 모델에 합치기(다시 가져오기, 변경분 반영), 사전 만들기(단어·용어·도메인), 서브타입과 다대다의 추정, 논리 전용 객체. `term`, `domain`, `definition`, `validValues`는 채우지 않는다.
- 마이그레이션 이력의 재생. 읽는 `ALTER TABLE`은 덤프가 쓰는 꼴뿐이다(부록 A).
- DB에 접속해 읽기, UTF-8이 아닌 입력, 다른 DBMS, `ANSI_QUOTES`인 MySQL의 글.
- 형식과 검증 규칙의 변경(없다. FR-16). MCP 도구와 화면에 붙이기.

## 4. 정한 것

번호는 결정 기록에 옮길 때 쓴다. "버린 안"이 `—`이면 다른 쓸 만한 안이 없었다.

| # | 항목 | 선택 | 버린 안 | 이유 |
| --- | --- | --- | --- | --- |
| 1 | 파서 | **코어 안에 직접 짠다**: 방언별 렉서, 문장 나누기, 읽는 문장(부록 A)만의 재귀 하강 파서. 의존성을 더하지 않는다 | `node-sql-parser`(기획의 선택). 문장 나누기만 직접 하고 문장마다 그것을 부르는 것 | 통째로는 덤프를 읽지 못해 문장 나누기를 어차피 직접 해야 한다. 문장마다 불러도 낯선 타입 하나가 테이블 전체를 잃게 하고, 타입과 식의 원문 글자를 주지 않아 왕복이 깨진다. 위치를 일부 노드에만 준다. 방언 둘에 584 KB(gzip 111 KB)다(부록 D) |
| 2 | 타입과 식을 읽는 법 | 뜻을 풀지 않고 **입력의 조각 그대로** 든다. 논리 타입은 닫힌 표(부록 B)로만 되돌린다 | 타입 문법 전체를 파싱 | F06이 날것 타입과 식을 뜻 없이 적어 넣는다. 같은 글자가 돌아가야 왕복이 같다 |
| 3 | API의 모양 | 순수 함수 `importDdl(text, dialect, options?)`가 메모리 모델과 문제 목록을 낸다. 파일로 쓰는 것은 있는 `writeModel`이다 | 어댑터를 받아 쓰기까지 하는 함수 | F06과 같은 층. 화면과 MCP가 쓰기 전에 결과를 보여 줄 수 있다 |
| 4 | 방언을 받는 법 | 이름(`'mysql' \| 'postgresql'`). 안에서 F06의 `ddlDialects[이름]`을 쓴다 | 가져오기용 방언 인터페이스 공개 | 백로그가 세 번째 방언을 요구하지 않는다. 렉서 규칙까지 계약으로 굳히지 않는다 |
| 5 | 명령 API와의 관계 | **모델을 직접 만들고 `validateModel`로 검사한다.** "모든 변경은 명령 API를 거친다"는 **있는 모델을 고치는 일**의 규칙이고, 가져오기는 없던 모델을 만든다. 대신 결과가 명령이 받는 모델이고(AC-13) F04의 맞추기를 돌려도 바뀌지 않게 만든다(FR-05, FR-08) | 빈 모델에 명령을 쌓는 것 | `model.yaml`과 배치를 만드는 명령이 없다. 이주된 속성을 있는 컬럼 자리에 둘 수 없다. `batch`가 1,000개라 한 번에 되지 않는다(2장의 5) |
| 6 | 읽지 못한 문장 | **경고**이고 나머지로 모델을 만든다. 종료 코드는 0이다 | 오류로 보고 아무것도 쓰지 않는 것. `--strict` 인자 | 백로그가 "버리지 않고 위치와 함께 보고"라고 적었다. 363 테이블 가운데 낯선 문장 둘 때문에 전부를 거부하면 쓸 수 없다. 결과는 사람이 검토하는 초안이고 빠진 문장이 모두 적힌다. CLI의 요약 줄이 읽지 못한 수를 적는다 |
| 7 | 오류인 것 | 모델을 만들 수 없을 때뿐이다: 입력이 한도보다 크다, 테이블이 하나도 없다, 결과가 검증을 통과하지 못한다(구현의 잘못) | 문제마다 오류와 경고를 가르는 것 | 결정 6. 오류면 `model`이 없다 |
| 8 | 결과의 검증 | `importDdl`이 끝에 `validateModel`을 부른다. 오류가 있으면 `internal` 하나를 내고 모델을 내지 않는다 | 부르는 쪽에 맡기는 것 | "모델이 있으면 검증을 통과한다"가 계약이 된다. 363 테이블에서 약 30 ms다 |
| 9 | 건너뛰는 문장 | 세 가지로 가른다(부록 A의 표): **조용히 건너뛰는 것**(`SET`, `INSERT`, 권한, 시퀀스 등. 수만 센다), **가져오지 않는다고 알리는 것**(뷰, 트리거, 함수 등. `unsupported-statement`), **읽지 못한 것**(`unparsed-statement`) | 모두 알리는 것 | 데이터 덤프의 `INSERT` 수십만 개가 경고가 되면 쓸 수 없다 |
| 10 | 문제의 한도 (리뷰 뒤 바뀜) | **한도가 없다.** 읽지 못한 문장과 가져오지 않는 문장은 하나도 빠짐없이 자리와 함께 `issues`에 싣는다. CLI도 모두 찍는다. 문제 하나는 작다(자리 둘, 코드, 인용을 50 코드 포인트에서 자른 문구) | 1,000개까지만 싣고 나머지는 수로(첫 초안). CLI의 표시만 줄이는 것 | 백로그의 "해석하지 못한 문장은 버리지 않고 위치와 함께 보고"가 수와 상관없이 지켜져야 한다. CLI의 표시를 줄이면 CLI를 쓰는 사람에게는 같은 손실이다. 문장 수는 입력의 한도(결정 37)가 묶는다. 값은 SQL이 아닌 큰 파일에서 문제가 문장 수만큼 생기는 것이다(8장) |
| 11 | 타입을 두는 곳 | 논리 타입(`type`)을 표로 되돌리고, **그 논리 타입을 F06이 내보낸 글자의 철자가 입력과 다를 때만** 입력의 글자를 `physical.types.<방언>`에 둔다. 표에 없는 타입은 `type` 없이 `physical.types`만 | 언제나 `physical.types`. 논리 타입만 | `varchar(100)`은 `string`·100 하나로 끝난다. `bigint`는 `integer`와 날것 `bigint`가 된다. 논리 모델에 타입이 보이고 내보낸 글자가 입력과 같다 |
| 12 | 컬럼의 부가 절 | 모델에 자리가 없는 절(`AUTO_INCREMENT`, `ON UPDATE …`, `CHARACTER SET`, `COLLATE`, `GENERATED …`)은 **타입 글자에 이어 붙인다** | 버리고 경고 | F06이 날것 타입 뒤에 `NOT NULL`과 기본값을 붙여 내고 두 DBMS가 그 순서를 받는다(확인했다). F06 8장이 `ON UPDATE`를 그렇게 적으라고 했다 |
| 13 | `pg_dump`의 serial (리뷰 뒤 좁힘) | 기본값이 `nextval('<시퀀스>'::regclass)`이고 타입이 정수이며 **컬럼이 NOT NULL이고, 그 시퀀스를 그 컬럼에 맡기는 `ALTER SEQUENCE … OWNED BY`가 있고**, 그 시퀀스를 쓰는 컬럼이 하나뿐일 때만 타입을 `smallserial`·`serial`·`bigserial`로 바꾸고 기본값을 버린다. 아니면 식으로 두고 경고(`sequence-not-imported`) | 시퀀스를 쓰는 컬럼이 하나이기만 하면 바꾸는 것(첫 초안). 언제나 식으로 두는 것 | `serial`은 NOT NULL을 만든다(2장의 9). NULL을 허용하던 컬럼을 바꾸면 없던 제약이 생긴다. `pg_dump`가 serial에 내는 모양이 정확히 이 조건이다. 식으로 남으면 내보낸 글이 시퀀스 없이는 실행되지 않으므로 알린다 |
| 14 | 기본값 | 타입에 맞는 리터럴이면 리터럴, 아니면 입력의 글 그대로 식(`{ expression }`). `NULL`은 기본값 없음. MySQL에서 날것 타입이 TEXT·BLOB·JSON·공간 계열인 컬럼은 글 기본값도 식으로 둔다 | 모두 식으로. MySQL의 그 컬럼도 리터럴로 | `mysqldump`가 수를 따옴표로 적는다(`DEFAULT '0.50'`). 그대로 글로 두면 F06이 `default-type`으로 거부한다. MySQL은 그 계열 컬럼의 리터럴 기본값을 거부하고(2장의 9) F06은 날것 타입의 글 기본값을 괄호 없이 낸다(F06 8장). 식이면 F06이 괄호로 감싼다 |
| 15 | 논리명 | 주석 전체를 글자 그대로 `name`으로 쓴다(`nameSource: comment`). 주석이 없거나, 비었거나, 공백뿐이거나, 물리명과 같으면 물리명이 `name`이다(`nameSource: inferred`) | 첫 줄만 쓰고 나머지를 `definition`으로 | F06이 `name`을 주석으로 낸다. 가르면 왕복에서 `definition`이 사라진다. 물리명과 같은 주석을 "없음"으로 봐야 주석 없는 테이블의 왕복이 같다 |
| 16 | PK 컬럼의 NULL | PK에 든 컬럼은 `NOT NULL`이 적히지 않았어도 `nullable: false` | 적힌 대로 | 두 DBMS가 그렇게 만든다. 아니면 F06이 경고와 함께 `NOT NULL`을 붙여 왕복이 달라진다 |
| 17 | 식별과 비식별 | FK의 컬럼이 **모두** 자식 PK에 들면 식별, 아니면 비식별 | — | `R05`와 F04의 규칙 그대로다 |
| 18 | 카디널리티 | 비식별이고 FK 컬럼 가운데 NULL을 허용하는 것이 있으면 `cardinality.parent: zero-or-one`. FK 컬럼의 집합이 자식의 PK나 `alternate` 키 하나와 같으면 `cardinality.child: zero-or-one`. 그 밖에는 적지 않는다 | 언제나 기본값 | F04가 `nullable`을 카디널리티에서 계산한다. 1:1은 키에서 알 수 있다 |
| 19 | 롤네임 | 이주된 속성의 `name`이나 `physical.name`이 부모 속성과 다르거나 자기 참조이면 `rolenamed: true` | `name`만 견주는 것(`R06`의 조건) | 물리명만 다른 컬럼을 롤네임 없이 두면 F04의 맞추기가 컬럼명을 부모의 것으로 바꾼다 |
| 20 | FK의 타입 | FK로 이어진 컬럼들을 한 묶음으로 보고 **논리 타입 하나**를 준다(`R06`). 자기 글자가 부모와 맞으면 부모의 타입 필드를 옮겨 적고, 다르면(또는 부모들끼리 다르면) 자기 글자를 `physical.types`에 지키고 경고(`foreign-key-type`) | 타입이 다른 FK를 관계로 만들지 않는 것 | PostgreSQL과 MySQL은 길이가 다른 문자 컬럼끼리의 FK를 받는다. 관계를 잃는 것이 더 큰 손실이다 |
| 21 | 관계로 만들 수 없는 FK | 경고와 함께 만들지 않는다. 컬럼은 보통 속성으로 남는다: 없는 테이블·컬럼, 부모에 맞는 키가 없음, 컬럼이 자기를 참조, FK의 일부만 PK에 들고 그것이 PK의 전부 | 부모 쪽에 키나 `linked` 엔터티를 지어내는 것 | 없는 제약과 테이블을 만들지 않는다 |
| 22 | 참조 동작 | `ON DELETE`·`ON UPDATE`만. `NO ACTION`은 `none`, 절이 없으면 키가 없다 | 절이 없는 것을 `none`으로 | F06이 둘을 다르게 낸다 |
| 23 | 키와 관계의 ID와 이름 | 이름이 `<테이블명>_<ID가 될 수 있는 글>` 꼴이면 **만든 이름**으로 보고 그 뒷부분을 ID로, `physical.name`은 적지 않는다. 그 밖의 이름은 슬러그가 ID이고 `physical.name`에 적는다. 이름이 없으면 종류 낱말(`pk`, `ak`, `ie`)이나 `<부모>_<자식>`이 ID다(FR-07) | 언제나 `physical.name`을 적는 것 | F06이 이름 없는 키와 FK를 `<테이블명>_<ID>`로 낸다. 그 꼴을 되읽어야 이름 없는 제약의 왕복이 같고, 기준 DDL을 가져오면 예제의 관계 ID(`order_ships_to`)가 돌아온다. PostgreSQL의 기본 이름(`orders_pkey`)도 같은 꼴이다 |
| 24 | 엔터티 ID의 스키마 접두 | 같은 테이블명이 두 스키마 이상에 있으면 스키마가 적힌 **모든** 테이블의 ID에 `<스키마>_`를 붙인다 | F03 FR-05처럼 뒤에 온 것에만 | 가져오기는 테이블을 한꺼번에 본다. 문장의 순서가 ID를 정하지 않는다 |
| 25 | `schemas` | 스키마가 적힌 테이블이 하나라도 있으면 나온 스키마 이름을 모두 싣는다(`role`은 적지 않는다). MySQL의 `USE`와 PostgreSQL의 `SET search_path`를 따른다 | 스키마가 하나면 버리는 것 | 입력이 말한 것을 지킨다. `mysqldump --databases`는 `USE`로만 스키마를 말한다 |
| 26 | MySQL이 FK에 만든 인덱스 | 이름이 그 테이블의 FK 이름과 같고 컬럼이 그 FK의 컬럼과 같은 비유일 인덱스는 가져오지 않는다. 조용히 | 가져오는 것 | `mysqldump`가 FK마다 이 줄을 적는다. 가져오면 F06이 MySQL에서 `duplicate-name`으로 거부한다(F06 FR-06) |
| 27 | 인덱스의 손실 | 컬럼만으로 된 인덱스는 키가 된다. `DESC` 같은 옵션은 버리고 경고(`option-ignored`). 식·접두 길이·`WHERE`·FULLTEXT·SPATIAL은 인덱스 전체를 버리고 경고(`index-skipped`) | 모두 버리는 것 | 형식의 키는 속성의 목록이다 |
| 28 | 주제영역 초안 | 스키마마다, 테이블명을 `_`로 나눈 첫 토큰으로 묶는다. 모든 테이블이 같은 토큰으로 시작하면 그 토큰을 건너뛴다. 테이블 **3개 이상**인 묶음이 영역이 되고 나머지는 "기타"다. 테이블 하나는 영역 하나에만 든다 | 묶음의 최소 2개. 관계로 묶기 | 2개면 탭이 너무 잘게 갈린다. `TB_` 같은 공통 접두를 건너뛰어야 한다. 관계로 묶는 것은 FK가 없으면 못 쓴다 |
| 29 | 스키마가 여럿일 때 | 스키마마다 `areaGroups` 항목 하나, 영역은 그 묶음 안에 둔다 | 영역 이름에 스키마를 붙이는 것 | 형식의 묶음이 한 단계이고 스키마가 그 자리에 맞는다 |
| 30 | 초안을 끌 때 | 모든 테이블을 담은 영역 `all`("전체") 하나를 만든다 | 영역을 만들지 않는 것 | 화면은 주제영역을 탭으로 연다. 영역이 없으면 열 것이 없고, 백로그의 "모든 테이블이 주제영역 하나 이상"이 옵션과 상관없이 지켜진다 |
| 31 | 배치 | 영역마다 격자. 엔터티 ID 순, 열 수 `ceil(sqrt(n))`, 열 간격 340, 줄 높이는 그 줄에서 속성이 가장 많은 상자로 정한다(FR-09). 엣지는 적지 않는다 | elkjs 자동 배치 | 백로그가 "격자"라고 적었다. 자동 배치는 화면의 일이다(F09) |
| 32 | "같은 모델" | `serializeModel`이 내는 **파일 경로와 바이트**가 같은 것 | 정규화해 견주는 것 | 가장 센 정의이고 테스트가 한 줄이다. 임시 스크립트에서 지켜졌다(2장) |
| 33 | 왕복의 조건 | 처음 가져오기와 내보내기에 오류가 없을 때다. 처음 가져오기에서 버린 것(경고가 말한 것)은 왕복에 들지 않는다 | — | F06이 거부하는 모델(긴 만든 이름 등)은 다시 가져올 글이 없다(8장) |
| 34 | CLI의 출력 | `--out <dir>`에 모델 폴더를 쓴다. 폴더가 있고 비어 있지 않으면 거부한다. 덮어쓰지 않는다 | 있는 폴더에 합치기. stdout으로 내기 | 모델은 파일 여럿이다. 합치기는 범위 밖이다 |
| 35 | 모델의 `id`와 `name` | CLI는 `--out`의 마지막 경로 요소에서 만든다(`id`는 슬러그). `importDdl`의 기본은 `imported` | `--id` 인자 | 인자를 줄인다. 폴더 이름이 모델 이름인 것이 예제와 같다 |
| 36 | 입력의 인코딩 | UTF-8만. 아니면 CLI가 종료 2로 거부한다. BOM은 뗀다 | 인코딩 추측 | 틀린 글자의 논리명을 조용히 만들지 않는다 |
| 37 | 입력의 한도 | UTF-16 코드 단위 67,108,864개(2²⁶)까지. 넘으면 오류 `input-too-large` | 한도 없음 | 2장의 8. 그보다 큰 것은 데이터 덤프이고 `--no-data`로 다시 뜨면 된다 |
| 38 | 대체 스키마 | 저장소 안의 결정적 생성기(`packages/core/src/testing/ddl-import/`)가 363 테이블의 글을 두 방언의 덤프 꼴로 만든다. 비공개 스키마는 환경 변수로 경로를 받는 선택 테스트다 | 생성한 글을 커밋하는 것. `spikes/`의 생성기를 쓰는 것 | `spikes/`는 추적하지 않는 폴더다. 글이 600 KB라 생성기만 둔다. 덤프 도구가 낸 진짜 글은 예제의 것 둘을 표본으로 둔다(FR-14) |
| 39 | 실제 DB 테스트 | `pnpm test:db`에 더한다: 가져온 모델을 내보낸 글이 두 DB에 들어가고 카탈로그의 수가 모델과 같다 | 덤프 도구를 테스트에서 부르는 것 | `pg_dump`와 `mysqldump`는 컨테이너 안에 있다. CI의 서비스 컨테이너에서 부를 길이 없다 |
| 40 | 한정되지 않은 FK 부모 (리뷰 뒤 바뀜) | 방언마다 다르다. PostgreSQL은 그 FK의 문장 때의 `search_path`를 차례로, MySQL은 자식 테이블의 스키마에서만 찾는다 | 두 방언 모두 자식의 스키마 먼저(첫 초안) | 2장의 9에서 본 두 DBMS의 동작 그대로다. 틀리면 다른 테이블로 관계가 이어진다 |
| 41 | 선언에서 생기는 NOT NULL | 타입 글자가 자동 증가를 말하면(PostgreSQL의 serial 계열과 `… AS IDENTITY`, MySQL의 `AUTO_INCREMENT`와 `serial`) `NOT NULL`이 적히지 않았어도 `nullable: false` | 적힌 대로 | 두 DBMS가 그렇게 만든다(2장의 9). 아니면 관계의 선택 여부(결정 18)까지 틀린다 |
| 42 | 컬럼 수준 제약의 옵션 | 컬럼절의 PK·UNIQUE·REFERENCES 뒤에 오는 옵션(`NULLS NOT DISTINCT`, `DEFERRABLE`, `INCLUDE` 등)을 테이블 제약과 같은 표로 읽는다. 타입 글자에 넣지 않는다 | 읽는 절이 아닌 것은 모두 타입 글자(첫 초안) | 타입 글자에 섞이면 `int NULLS NOT DISTINCT` 같은 틀린 DDL이 나간다 |
| 43 | 값이 필요한 리터럴 자리 | 주석, 기본값, `search_path` 항목. 값이 없는 리터럴(풀지 못한 `E'…'`)은 기본값에서만 원문 식이 되고 나머지 자리에서는 그 문장이 읽지 못한 것이 된다. 이어 쓴 리터럴(`'a' 'b'`)은 어느 자리에서든 그 문장이 읽지 못한 것이다 | 자리마다 따로 | 값을 지어내지 않고, 실패가 문장 하나에 머문다 |
| 44 | MySQL의 `SERIAL` | 타입 글자의 `serial`을 `bigint unsigned AUTO_INCREMENT`로 바꾸고, `nullable: false`로 하고, 그 컬럼 하나만의 PK나 `alternate` 키가 없을 때만 그런 `alternate` 키(이름은 컬럼명) 하나를 더한다. 조용히 | 날것 `serial`로 두는 것(첫 초안) | `SERIAL`은 UNIQUE 인덱스를 품는다(2장의 10). 날것으로 두면 그 컬럼을 참조하는 FK가 키를 찾지 못해 버려진다. 키를 따로 적고 타입을 `serial`로 두면 내보낸 글에서 키가 두 번 생기거나 이름이 겹친다. 바꾼 꼴은 `mysqldump`가 적는 꼴이고 서버가 받는다. 서버는 `SERIAL PRIMARY KEY`와 되풀이한 `MODIFY … SERIAL`에 겹친 UNIQUE 인덱스(`id_2`)를 더 만들지만 그것은 옮기지 않는다: 그대로 옮기면 서버가 붙이는 이름 규칙을 흉내 내야 하고, 같은 이름의 키 둘은 내보내기가 거부한다 |
| 45 | 컬럼 정의의 알아보지 못한 토큰 | 타입 글자가 되는 것은 **이름 바로 뒤의 첫 조각**과, 읽는 절 뒤에서 **닫힌 목록의 속성 낱말로 시작하는 조각**뿐이다. 그 밖의 조각은 그 문장을 읽지 못한 것으로 한다. 기본값은 `CASE … END`를 괄호처럼 센다 | 읽는 절이 아닌 것은 모두 타입 글자(첫 초안) | 잘못 끊긴 식의 꼬리나 모르는 절이 타입 글자에 조용히 섞이면 틀린 DDL이 나간다. 모르면 알리고 그 문장을 버린다 |
| 46 | MySQL의 `MATCH`가 적힌 FK | `ON DELETE`·`ON UPDATE`를 그대로 읽는다. `MATCH FULL`·`PARTIAL`만 경고 | 동작을 버리는 것(리뷰가 든 문서) | 8.4.13에서 동작이 카탈로그에 그대로 들어갔다(2장의 10). 맞는다고 말하는 버전이 그것 하나다 |

## 5. 요구사항

### FR-01 `importDdl`

```ts
importDdl(text: string, dialect: DdlImportDialect, options?: DdlImportOptions): DdlImport

type DdlImportDialect = 'mysql' | 'postgresql';
interface DdlImportOptions {
  modelId?: string;        // 형식의 ID 패턴. 기본 'imported'
  modelName?: string;      // 비지 않은 글. 기본은 modelId
  subjectAreas?: boolean;  // 기본 true. false면 영역 초안을 끈다(FR-09)
}
interface DdlImport {
  model?: Model;           // 오류가 없을 때만 있다
  issues: DdlImportIssue[];  // FR-10. 정렬돼 있다
  counts: {
    statements: { imported: number; ignored: number; unsupported: number; unparsed: number };
    entities: number; attributes: number;
    primaryKeys: number; alternateKeys: number; inversionKeys: number;
    relationships: number; subjectAreas: number;
  };
}
interface DdlImportIssue {
  code: DdlImportIssueCode;       // FR-10의 표
  severity: 'error' | 'warning';
  line?: number; column?: number; // 입력 글 안의 자리. 둘 다 1부터
  message: string;                // 한 줄로 만들지 않은 글
}
```

- **차례**: (1) 인자를 본다. (2) 길이가 한도를 넘으면 `input-too-large` 하나로 끝낸다. (3) 맨 앞의 U+FEFF 하나를 뗀다. (4) 글을 문장으로 나누며(FR-02) 문장마다 분류하고 읽어(FR-03) 테이블의 중간 표현에 쌓는다. (5) 글이 끝나면 FR-04~FR-09로 모델을 만든다. (6) 테이블이 없으면 `no-tables`. (7) `validateModel(model)`에 오류가 있으면 `internal`. (8) 오류가 하나라도 있으면 `model`을 내지 않는다.
- **모델**: `dir`은 `''`, 항목의 `file`은 `model.yaml`, `entities/<id>.yaml`, `relationships/<id>.yaml`, `subject-areas/<id>.yaml`, `layouts/<주제영역 id>.json`이다. `subtypes`와 `dictionaries`는 `[]`다. `model.yaml`은 `formatVersion: "0.1"`, `id`, `name`, `targets: [{ dbms: <방언> }]`, 있으면 `schemas`와 `areaGroups`(FR-09)뿐이다. 엔터티의 목록은 엔터티 ID 순, 관계는 관계 ID 순, 주제영역과 배치는 영역 ID 순이다(코드 단위 순).
- **`counts`**: `statements`의 네 수의 합은 문장의 수다(FR-03). 나머지는 낸 모델의 수이고 오류가 있으면 모두 0이다(`statements`는 오류여도 센 값이다. `input-too-large`면 모두 0). `attributes`는 모든 엔터티의 속성 수, 키 셋은 `kind`마다의 수다.
- **자리**: `line`과 `column`은 BOM을 뗀 글에서 센다. 줄은 U+000A로 끝나고(그 앞의 U+000D는 앞줄에 든다. 혼자 있는 U+000D는 줄을 나누지 않는다) `column`은 그 줄 안의 UTF-16 코드 단위 자리다. F02의 `Issue`와 같은 세는 법이다.
- **문제의 순서**: 자리 없는 것이 먼저, 그다음 `line`, `column`, `code`, `message`(글은 코드 단위 순).
- **순수하다.** 시계·환경 변수·로캘·난수·파일을 읽지 않고 Node API를 쓰지 않는다. 결과는 부를 때마다 새 객체이고 평범한 JSON 값이다. 같은 `(text, dialect, options)`면 `issues`, `counts`, `serializeModel(model)`이 같다(FR-11).
- **던지는 것**은 부르는 쪽의 잘못뿐이고 `TypeError`다. 문구는 `Cannot import: ` 뒤에 아래 표의 글이고, 표의 위에서 아래로 보아 **처음 걸린 것 하나**다. 그 밖의 어떤 글에도 던지지 않는다.

  | # | 조건 | 문구(`Cannot import: ` 뒤) |
  | --- | --- | --- |
  | 1 | `typeof text !== 'string'` | `text is not a string` |
  | 2 | `dialect`가 글 `'mysql'`이나 `'postgresql'`이 아니다(`'MySQL'`, `'toString'`, `undefined` 포함) | `unknown dialect` |
  | 3 | `options`가 `undefined`가 아닌데 객체가 아니다(`null`, 글, 수, 함수, 배열) | `options is not an object` |
  | 4 | `options.modelId`가 `undefined`가 아닌데 ID 패턴 `^[a-z0-9][a-z0-9_-]{0,62}$`에 맞는 글이 아니다 | `modelId is not an id` |
  | 5 | `options.modelName`이 `undefined`가 아닌데 글이 아니거나 빈 글이다 | `modelName is not a non-empty string` |
  | 6 | `options.subjectAreas`가 `undefined`가 아닌데 불리언이 아니다 | `subjectAreas is not a boolean` |

  세 옵션은 이 순서로 한 번씩 읽는다. 표에 없는 키는 읽지 않고 무시한다. 값이 `undefined`인 키는 없는 것이다.
- **인자를 바꾸지 않고, 결과가 독립이다.** `options`에 쓰지 않는다(얼린 객체도 된다). 돌려준 `model`, `issues`, `counts`는 부를 때마다 새로 만든 객체이고 `options`나 앞선 결과와 어떤 객체도 나눠 갖지 않는다: 결과를 고쳐도 다음 호출의 결과가 같다.
- 공개 이름: 값 `importDdl`. 타입 `DdlImport`, `DdlImportDialect`, `DdlImportIssue`, `DdlImportIssueCode`, `DdlImportOptions`.
- **파일로 쓰기**는 있는 `writeModel(fs, model)`이다. 부르는 쪽이 어댑터를 새 모델 폴더에 열고, 그 폴더가 비었는지 본 뒤에 부른다(CLI는 FR-13). 코어에 쓰기 함수를 더하지 않는다.

### FR-02 글을 문장으로

렉서는 방언마다 다르고 규칙의 전부가 **부록 A의 1**이다. 요점만 적는다.

- **토큰**: 낱말, 인용된 식별자, 글 리터럴, 수, 기호. 공백과 주석은 토큰이 아니다. MySQL의 조건부 주석(`/*!50503 … */`, `/*M! … */`)은 **안의 글을 그대로 읽는다**(표시와 버전 숫자, 닫는 `*/`만 공백이다).
- **문장의 끝**은 따옴표·주석 밖의 `;`다. MySQL의 `DELIMITER <글>` 줄은 그 뒤의 끝 글자를 바꾼다. PostgreSQL에서 문장의 첫 토큰 자리에 `\`로 시작하는 줄(psql 메타 명령: `\connect`, `\restrict`)은 그 줄 하나가 문장이다. `COPY … FROM stdin;` 뒤의 줄들은 `\.`뿐인 줄까지 건너뛴다. 마지막 문장은 `;`가 없어도 된다. 토큰이 없는 문장(`;;`)은 문장이 아니다.
- **닫히지 않은 것**: 글 리터럴, 인용된 식별자, 주석, 달러 인용이 글의 끝까지 닫히지 않으면 그 문장의 처음부터 글의 끝까지가 `unparsed-statement` 하나다(FR-10). 그 뒤의 테이블은 읽히지 않는다.
- **전제하는 서버 설정**(F06 FR-13과 같다): MySQL은 `NO_BACKSLASH_ESCAPES`와 `ANSI_QUOTES`가 꺼져 있다(글 리터럴 안의 `\`가 이스케이프이고 `"…"`는 글이다). PostgreSQL은 `standard_conforming_strings`가 켜져 있다(`'…'` 안의 `\`는 글자이고 `E'…'`만 이스케이프를 푼다).
- **쓸 수 없는 글자**: 글 리터럴의 값이나 식별자에 U+0000이나 짝 없는 서로게이트가 있으면 그 문장이 `unparsed-statement`다.
- **빈 이름**: 빈 인용된 식별자(PostgreSQL의 `""`, MySQL의 ``` `` ```)가 든 문장은 `unparsed-statement`다(자리는 그 토큰, 이유 `an empty quoted identifier`). 건너뛰는 문장 안의 것은 보지 않는다(읽지 않는다). 형식의 `physical.name`은 한 글자 이상이다.
- 글의 끝까지를 삼키는 것은 닫히지 않은 것뿐이다. 그 밖의 모든 읽지 못함(문법, 쓸 수 없는 글자, 빈 이름, 빈 기본값, 풀지 못한 이스케이프)은 **그 문장 하나의 일**이고 앞뒤 문장은 그대로 읽힌다.
- 문장은 하나씩 읽고 버린다. 건너뛰는 문장의 토큰을 모아 두지 않는다(FR-15).

### FR-03 문장의 분류와 읽는 문장

문장마다 첫 낱말들로 넷 가운데 하나가 되고 `counts.statements`의 한 칸에 센다. 표와 문법의 전부가 **부록 A의 2~3**이다.

| 분류 | 문장 | 하는 일 |
| --- | --- | --- |
| 읽는다(`imported`) | `CREATE TABLE … ( … )`(뒤에 `AS`·`SELECT`가 없는 것), `ALTER TABLE`(부록 A의 동작), `CREATE [UNIQUE] INDEX`, PostgreSQL의 `COMMENT ON TABLE\|COLUMN`, `DROP TABLE`, MySQL의 `USE`, PostgreSQL의 `SET search_path`와 `ALTER SEQUENCE … OWNED BY` | 중간 표현을 고친다. 객체 단위의 경고가 나도 이 칸이다. 동작이 모두 조용히 건너뛰는 것인 `ALTER TABLE`은 아래 칸이다 |
| 조용히 건너뛴다(`ignored`) | 세션·트랜잭션·권한·데이터의 문장, 스키마·데이터베이스·시퀀스·확장을 만들고 고치는 문장, 그 밖의 `ALTER`·`DROP`·`COMMENT ON`, psql 메타 명령, `DELIMITER`(부록 A의 표) | 없다 |
| 가져오지 않는다고 알린다(`unsupported`) | 그 밖의 `CREATE`(뷰, 트리거, 함수, 프로시저, 타입, 도메인 등), 임시 테이블, `CREATE TABLE … AS\|LIKE\|PARTITION OF`(컬럼 목록 뒤에 `AS`나 `SELECT`가 오는 것 포함), `DROP INDEX` | `unsupported-statement` |
| 읽지 못했다(`unparsed`) | 위의 어느 것도 아닌 문장, 읽는 문장인데 문법(부록 A)에 맞지 않는 것, 닫히지 않은 것 | `unparsed-statement`. **그 문장은 중간 표현을 바꾸지 않는다**(반쯤 읽은 테이블을 남기지 않는다) |

- **이름의 접기**: PostgreSQL의 인용하지 않은 이름은 `A`~`Z`를 `a`~`z`로 접고 인용한 이름은 그대로다. MySQL의 이름은 적힌 그대로다. 이것이 `physical.name`과 `physical.schema`가 된다.
- **이름 견주기**: PostgreSQL은 글자 그대로, MySQL은 ASCII 대소문자를 접어 견준다(스키마, 테이블, 컬럼, 키, FK의 이름 모두. F06의 `nameKey`와 같다). MySQL에서 `Customer`와 `customer`는 같은 테이블이다.
- **지금 스키마**: MySQL의 `USE <이름>`은 그 뒤 문장의 스키마를 그 이름 하나로, PostgreSQL의 `SET search_path = a, b`(`TO`도 된다)는 그 목록으로 정한다(`"$user"`, `pg_catalog`, 빈 글은 뺀다). 스키마를 적지 않은 `CREATE TABLE`은 목록의 첫 스키마에 만들어지고, 목록이 비었으면 스키마가 없다. `pg_dump`가 적는 `SELECT pg_catalog.set_config('search_path', '', false)`는 조용히 건너뛰는 문장이다(그 덤프는 이름을 모두 한정한다).
- **테이블 찾기**: 한정된 이름은 그 스키마에서만 찾는다. 한정되지 않은 이름은 지금 스키마의 목록을 차례로, 그다음 스키마 없는 테이블에서 찾는다. `ALTER TABLE`·`CREATE INDEX`·`COMMENT ON`은 **그 문장까지 정의된** 테이블에서 찾고 없으면 `unknown-table`이다. FK의 부모는 **글이 끝난 뒤에** 찾는다(뒤에 정의된 테이블을 참조할 수 있다). 한정되지 않은 부모는 방언마다 다르다(결정 40. 2장의 9): **PostgreSQL**은 그 FK의 문장 때의 지금 스키마 목록을 차례로 보아 처음 있는 것이고, 목록에 없으면 스키마 없는 테이블이다(자식의 스키마를 따로 보지 않는다). **MySQL**은 자식 테이블의 스키마에서만 찾는다(자식에 스키마가 없으면 스키마 없는 테이블에서만. `USE`의 스키마를 보지 않는다).
- **시퀀스의 주인**(PostgreSQL): `ALTER SEQUENCE <한정이름> OWNED BY <한정이름>.<컬럼>`은 그 시퀀스 이름(스키마와 이름. 스키마가 없으면 이름만)에 그 테이블과 컬럼을 적어 둔다(`OWNED BY NONE`은 지운다. 같은 시퀀스에 두 번이면 뒤의 것). FR-05의 serial 되돌리기만 이것을 쓴다. 테이블을 찾지 않으므로 `unknown-table`이 없다. 다른 `ALTER SEQUENCE`와 `CREATE SEQUENCE`는 조용히 건너뛴다.
- **같은 테이블 두 번**: 뒤의 `CREATE TABLE`은 `duplicate-table` 경고이고 버린다(`IF NOT EXISTS`가 있어도 같다). 그 사이에 `DROP TABLE`이 있었으면 새 정의가 된다. `DROP TABLE`은 그때까지의 그 테이블과 거기 딸린 키·주석·**그 테이블이 자식인** FK를 지운다. 없는 테이블의 `DROP`은 아무 일도 하지 않는다.

### FR-04 테이블, 컬럼, 논리명, ID

- **엔터티**: 글이 끝났을 때 남은 테이블마다 하나. `physical.name`은 테이블명, `physical.schema`는 스키마가 있을 때만. `scope`, `definition`, `note`, `ext`는 적지 않는다.
- **테이블의 순서**: 스키마 이름(없는 것이 먼저), 테이블명, 코드 단위 순(F06 FR-03과 같다). ID를 주는 순서와 FR-09의 순서가 이것이다.
- **속성**: 컬럼마다 하나, 컬럼의 순서로(`ADD COLUMN`은 끝에 붙는다). 적는 키는 `id`, `name`, `type`(FR-05), `nullable`, `default`(FR-06), `physical.name`, `physical.types`(FR-05), `migratedFrom`과 `rolenamed`(FR-08), `nameSource`뿐이다. `scope`는 적지 않는다(엔터티의 것을 물려받는다).
- **논리명**(결정 15): 주석이 있고, 비지 않았고, 공백 글자(부록 A의 여섯)가 아닌 글자가 하나라도 있고, 물리명과 글자까지 같지 않으면 `name`은 **주석 그대로**(앞뒤 공백과 줄바꿈도 그대로)이고 `nameSource: comment`다. 아니면 `name`은 물리명이고 `nameSource: inferred`다. 엔터티와 속성이 같다. 주석은 MySQL이 컬럼의 `COMMENT '…'`와 테이블 옵션의 `COMMENT [=] '…'`, PostgreSQL이 `COMMENT ON TABLE|COLUMN … IS '…'`다(`IS NULL`은 주석을 지운다. 같은 대상에 두 번이면 뒤의 것).
- **NULL 여부**: 아래 가운데 하나면 `nullable: false`이고 그 밖에는 키를 적지 않는다. (가) `NOT NULL`이 적혔다(뒤의 `ALTER … SET NOT NULL` 포함. 마지막 `SET`/`DROP NOT NULL`이 이긴다). (나) 가져온 PK에 든 컬럼이다(결정 16). (다) **타입 글자가 자동 증가를 말한다**(결정 41): 타입 글자의 토큰(부록 B의 1) 가운데 괄호 깊이 0의 낱말로, PostgreSQL은 첫 낱말이 `smallserial`·`serial2`·`serial`·`serial4`·`bigserial`·`serial8`이거나 낱말이 차례로 이어진 `GENERATED ALWAYS AS IDENTITY`나 `GENERATED BY DEFAULT AS IDENTITY`가 있고(낱말 `identity` 하나로는 아니다: 사용자 타입 `v identity`는 NULL을 허용한다. 2장의 10), MySQL은 낱말 `AUTO_INCREMENT`가 있거나 첫 낱말이 `serial`이다(대소문자 무시). (다)는 입력에 적힌 타입 글자로 본다(FR-05가 FK 컬럼에서 자동 증가를 떼기 전, serial 되돌리기 전). `DROP NOT NULL`도 (나)와 (다)를 이기지 못한다. 이 `nullable`이 FR-08의 카디널리티와 식별 판정에 쓰인다.
- **ID 주기**(모든 이름 공간에 하나의 규칙: 엔터티, 한 엔터티의 속성, 한 엔터티의 키, 관계, 주제영역, `areaGroups`). 대상마다 **바탕**이 있고, 정해진 순서로 하나씩 준다. (1) 바탕은 언제나 63자 이하다: 슬러그는 F03 FR-05의 `slugify`가 63자로 자르고, 접두를 붙여 만든 바탕(`<스키마>_<테이블>`, `<묶음 ID>_<접두>`, `<부모>_<자식>`)은 붙인 뒤에 앞 63자를 남기고 끝의 `_`를 뗀다(F03의 `fitId`). (2) 바탕이 그 이름 공간에서 쓸 수 있으면 그것이 ID다. (3) 아니면 `_2`, `_3`, …을 붙이고, 붙인 것이 63자를 넘으면 **바탕의 끝을 잘라** 맞춘다(자른 끝의 `_`는 뗀다. F03 FR-05의 3과 같다). 처음 쓸 수 있는 것이 ID다. **쓸 수 없는 ID**는 그 이름 공간에서 이미 준 것, 그리고 파일이 되는 것(엔터티, 관계, 주제영역)에서는 F03 FR-05의 Windows 예약 이름이다. 63자인 슬러그 둘이 겹치면 둘째는 앞 61자에 `_2`다. FR-07의 첫 무리(뒷글이 그대로 ID)만 이 규칙 밖이고, 뒷글은 ID 패턴이라 63자 이하다.
- **엔터티 ID**: 바탕은 테이블명의 슬러그(F03 FR-05의 `slugify`), 비면 `entity`. 같은 테이블명(글자 그대로)이 스키마 둘 이상(스키마 없음도 하나로 센다)에 있고 이 테이블에 스키마가 있으며 그 슬러그가 비지 않으면 바탕은 `<스키마의 슬러그>_<바탕>`의 앞 63자다(결정 24). 테이블의 순서로 준다. 스키마 `crm`과 `sales`의 `member`는 `crm_member`, `sales_member`다. 스키마 없는 `member`가 함께 있으면 그것이 `member`다.
- **속성 ID**: 컬럼명의 슬러그, 비면 `attribute`. 엔터티 안에서 컬럼의 순서로 준다. 한글 컬럼명 `고객번호`는 `gogaekbeonho`다.
- 한 테이블에 같은 컬럼명(FR-03의 견주기로)이 두 번이면 뒤의 것은 `duplicate-column` 경고이고 버린다(`CREATE TABLE` 안에서도, `ADD COLUMN`에서도).

### FR-05 타입

- **타입 글자**(결정 2, 12): 컬럼 정의에서 이름 뒤의 토큰 가운데 **읽는 절**(부록 A의 3의 "컬럼절": `NOT NULL`, `NULL`, `DEFAULT …`, `COMMENT …`, `PRIMARY KEY`, `UNIQUE`, `REFERENCES …`, `CHECK (…)`, `CONSTRAINT <이름>`, 그리고 **그 제약들 뒤에 붙는 옵션**(결정 42: `NULLS [NOT] DISTINCT`, `[NOT] DEFERRABLE`, `INITIALLY …`, `INCLUDE (…)`, `USING INDEX TABLESPACE …`, `WITH (…)`, `NO INHERIT`, `[NOT] ENFORCED`))에 들지 않은 것이다. **아무 토큰이나 되는 것은 아니다**(결정 45): 타입 글자의 조각(읽는 절 사이에 끊기지 않고 이어진 토큰들)은 (가) 이름 바로 뒤의 **첫 조각**(타입 그 자체. 모르는 타입도 그대로 받는다)이거나 (나) 그 방언의 **속성 낱말**(부록 A의 3)로 시작하는 조각이어야 한다. 그 밖의 조각이 있으면 그 문장이 `unparsed-statement`다(자리는 그 조각의 첫 토큰, 이유 `unexpected "<토큰>"`). 토큰의 원문을 입력의 순서로 잇되, 입력에서 붙어 있던 두 토큰은 붙이고 사이에 공백이나 주석이나 읽는 절이 있었으면 U+0020 하나를 둔다. `bigint NOT NULL AUTO_INCREMENT`의 타입 글자는 `bigint AUTO_INCREMENT`, `numeric(10, 2)`는 `numeric(10, 2)`, `varchar(10) CHARACTER SET latin1 COLLATE latin1_bin DEFAULT 'x'`는 `varchar(10) CHARACTER SET latin1 COLLATE latin1_bin`이다. 대소문자를 바꾸지 않는다. 타입 토큰이 없으면 타입이 없다.
- PostgreSQL의 `ALTER TABLE … ALTER COLUMN c ADD GENERATED (ALWAYS | BY DEFAULT) AS IDENTITY [( … )]`는 `ADD` 뒤의 그 낱말들(`GENERATED ALWAYS AS IDENTITY`나 `GENERATED BY DEFAULT AS IDENTITY`. 입력의 대소문자 그대로, U+0020 하나로 이은 것)을 그 컬럼의 타입 글자 끝에 U+0020과 함께 붙인다. 괄호 안(시퀀스 옵션)은 버린다. 낱말이 이 꼴이 아니거나 괄호 뒤에 토큰이 더 있으면 그 동작은 `unsupported-alter`다.
- **MySQL의 `SERIAL`**(결정 44. MySQL만): 타입 글자의 첫 토큰이 낱말 `serial`이면(대소문자 무시) 그 토큰을 `bigint unsigned AUTO_INCREMENT`로 바꾼다(뒤의 토큰은 그대로). 그 컬럼은 `nullable: false`다(FR-04의 (다)). **품은 UNIQUE**는 글이 끝난 뒤에, 컬럼의 마지막 정의가 `SERIAL`인 컬럼마다(`MODIFY`로 다른 타입이 됐으면 아니다) 한 번 본다: 그 테이블의 가져온 키 가운데 **그 컬럼 하나만으로 된 `primary`나 `alternate` 키가 없을 때만** 그 컬럼 하나의 `alternate` 키를 `alternate`들의 끝에 더한다(컬럼의 순서로). 이름은 컬럼명이고, 그 테이블의 가져온 키에 같은 이름(FR-03의 견주기)이 이미 있으면 이름 없는 키다. 조용히 한다. 그래서 겹치는 키가 생기지 않는다: `id SERIAL`은 키 하나(`id`, `physical.name: id`)이고 `mysqldump`가 적는 `id bigint unsigned NOT NULL AUTO_INCREMENT`와 `UNIQUE KEY id (id)`를 가져온 것과 같은 모델이다. `id SERIAL UNIQUE`, `id SERIAL PRIMARY KEY`, `CREATE TABLE t (id SERIAL); ALTER TABLE t MODIFY id SERIAL;`(몇 번을 되풀이해도)은 그 컬럼의 키가 하나뿐이다. **서버와 다른 곳**(2장의 10): 서버는 `SERIAL PRIMARY KEY`에 PK와 UNIQUE 인덱스 `id`를 둘 다 만들고, `MODIFY id SERIAL`을 되풀이할 때마다 UNIQUE 인덱스를 하나씩 더 만든다(`id_2`, `id_3`). 가져오기는 그 겹친 인덱스를 옮기지 않는다(8장). F06은 이 모델을 `bigint unsigned AUTO_INCREMENT NOT NULL`과 `CONSTRAINT \`id\` UNIQUE (\`id\`)`로 내고(서버가 받는다. 2장의 10) 키가 두 번 생기지 않는다.
- **serial 되돌리기**(결정 13, PostgreSQL만): 컬럼의 기본값(FR-06의 잇는 법으로 이은 글)이 `/^nextval\('([^']+)'::regclass\)$/`에 맞고, 아래를 **모두** 지킬 때만 타입 글자를 바꾸고 기본값을 버린다(조용히). (1) 타입 글자를 정리한 글(부록 B의 1)이 `smallint`·`int2`(→ `smallserial`), `integer`·`int`·`int4`(→ `serial`), `bigint`·`int8`(→ `bigserial`) 가운데 하나다. (2) 컬럼이 FR-04의 (가)나 (나)로 `nullable: false`다. (3) 따옴표 안의 글을 PostgreSQL의 렉서로 읽어 한정이름 하나(부록 A의 3의 이름 문법. 인용하지 않은 조각은 접는다)가 되고(안 되면 조건을 어긴 것이다), 그 시퀀스 이름의 "시퀀스의 주인"(FR-03)이 **이 테이블의 이 컬럼**이다. 시퀀스 이름은 스키마와 이름이 둘 다 같아야 같다(한쪽에만 스키마가 있으면 다르다). 주인의 테이블은 글이 끝난 뒤에 FR-03의 테이블 찾기로(그 `ALTER SEQUENCE` 문장 때의 지금 스키마 목록으로) 찾고, 컬럼은 FR-03의 이름 견주기로 견준다. (4) 같은 시퀀스 이름의 `nextval` 기본값을 가진 컬럼이 입력 전체에 이것 하나뿐이다. 하나라도 어기면 기본값은 식으로 남고, **`nextval(` 꼴의 기본값이 식으로 남은 컬럼마다** 경고 `sequence-not-imported`다(시퀀스는 가져오지 않으므로 내보낸 글이 그 시퀀스가 있는 DB에서만 실행된다). `id serial`처럼 타입에 직접 적은 것은 이 절과 상관없이 타입 글자 그대로다.
- **이주된 컬럼의 자동 증가**: FK의 컬럼(FR-08에서 관계가 된 FK의 자식 컬럼)의 타입 글자 `T`는 `ddlDialects[방언].foreignKeyType(T).text`로 바꾼다(F06 부록 B. `bigserial` → `bigint`, `AUTO_INCREMENT` 낱말 제거). 철자가 달라졌으면 경고 `identity-on-foreign-key`다. F06이 내보낼 때 같은 일을 하므로, 가져올 때 해 두어야 왕복이 같다.
- **논리 타입과 철자**(부록 B): 타입 글자에서 표로 `(논리 타입 또는 없음, 철자)`를 얻는다. 이것이 그 컬럼의 **자기 타입**이다.
- **묶음의 논리 타입**(결정 20): 관계가 된 FK마다 자식 컬럼과 부모 컬럼을 잇는다. 이어진 컬럼들의 묶음마다 논리 타입 하나를 정해 묶음의 모든 컬럼의 `type`으로 삼는다: 묶음에서 **어느 FK의 자식 컬럼도 아닌** 컬럼 가운데 (테이블의 순서, 컬럼의 순서)로 첫 것의 자기 논리 타입이고, 그런 컬럼이 없으면(고리) 묶음의 첫 컬럼의 것이다. 없음이면 묶음 전체가 `type`이 없다. FK에 들지 않은 컬럼은 혼자인 묶음이다.
- **`physical.types`**: 컬럼의 **자기 글자 규칙**은 이렇다: `type`을 `ddlDialects[방언].mapType`에 준 결과가 `text`를 갖고 그 철자가 자기 철자와 같으면 `physical.types`를 적지 않는다. 아니면(`type`이 없거나, `unsupported`이거나, 철자가 다르면) `physical.types: { <방언>: <타입 글자> }`다. 타입 글자가 없으면 적지 않는다.
  - FK의 자식이 아닌 컬럼은 자기 글자 규칙이다.
  - FK의 자식 컬럼 `X`는 출처(관계와 부모 컬럼)마다 **맞는지** 본다: `X`의 철자가 `foreignKeyType(부모의 타입 글자).text`의 철자와 같다. 모든 출처에 맞고 그 부모들의 (끝난) `physical.types`가 서로 같으면 `X`는 **부모의 `physical.types`를 그대로 가진다**(없으면 없다). 부모 `bigserial`, 자식 `bigint`이면 자식도 `bigserial`을 갖고 F06이 `bigint`로 낸다. 아니면 자기 글자 규칙이다.
  - 부모가 먼저 정해져야 하므로 부모에서 자식의 차례로 정한다. 고리 안의 컬럼(차례를 줄 수 없는 것)은 자기 글자 규칙이다.
  - 경고 `foreign-key-type`은 `X`마다 많아야 하나다. (가) 어느 출처에든 맞지 않으면 낸다. 문구의 상대는 `migratedFrom`의 순서(FR-08)로 처음 맞지 않는 출처다. (나) 모든 출처에 맞지만 출처가 둘 이상이고 그 부모들의 `physical.types`가 서로 다르면 낸다(부모가 `bigserial`과 `bigint`인 경우). 문구의 두 부모는 `migratedFrom`의 순서로 첫 출처와, 그것과 `physical.types`가 다른 첫 뒤 출처다. F04의 맞추기는 (가)의 컬럼을 부모의 타입으로 바꾸고 (나)의 컬럼에서 거부된다(갈린 묶음. F04 FR-04).
- 확인한 예(2장의 임시 스크립트와 컨테이너): `varchar(100)` → `type: { base: string, length: 100 }`만. `bigint` → `integer`와 `bigint`. PostgreSQL의 `character varying(10)`·`timestamp without time zone`·`int4`는 철자가 `varchar(10)`·`timestamp`·`integer`라 `physical.types`가 없다. MySQL의 `int(11)`은 `int`와 같은 철자다. `jsonb` → `json`과 `jsonb`. `enum('a','b')`·`public.mood`·`integer[]`·`geometry(Point,4326)` → `type` 없이 날것만. 기준 DDL에서 `physical.types`가 있는 속성은 PostgreSQL 19개, MySQL 18개로 예제 모델과 같다(F06 2장의 2).

### FR-06 기본값

- **기본값의 글**: `DEFAULT` 뒤부터, 괄호 깊이 0에서 그 방언의 **멈춤 낱말**(부록 A의 3)이 나오기 전까지의 토큰이다. 첫 토큰은 멈춤 낱말이어도 값이다(`DEFAULT NULL`). **`CASE … END`는 괄호처럼 센다**: 낱말 `CASE`에서 깊이가 하나 늘고 낱말 `END`에서 하나 줄며(0 아래로는 내려가지 않는다), 그 안의 멈춤 낱말은 멈추지 않는다(`DEFAULT CASE WHEN TRUE THEN NULL ELSE 0 END NOT NULL`의 값은 `END`까지다). 컬럼 정의가 끝났는데 `CASE`가 닫히지 않았으면 그 문장이 `unparsed-statement`다(자리는 그 `CASE`, 이유 `unexpected "CASE"`). **끊긴 식을 받지 않는다**: 이렇게 정한 값의 **마지막 토큰**이 (가) `)`와 `]`가 아닌 기호(연산자, `::`, `.`, `(`, `,`)이거나 (나) 낱말 `IS`, `NOT`, `AND`, `OR`, `IN`, `LIKE`, `ILIKE`, `BETWEEN`, `SIMILAR`, `DISTINCT`, `FROM`, `CASE`, `WHEN`, `THEN`, `ELSE` 가운데 하나이면(대소문자 무시) 그 문장이 `unparsed-statement`다(자리는 그 마지막 토큰, 이유 `unexpected "<토큰>"`). `x int DEFAULT 0 IS NOT NULL`은 값이 `0 IS`에서 끊겨 이 규칙에 걸리고(`0 IS`라는 식과 `NOT NULL`로 조용히 나뉘지 않는다), `DEFAULT 1 + NOT NULL`과 `DEFAULT NOT NULL`(값이 `NOT`)도 같다. PostgreSQL 17.11은 괄호 없는 `DEFAULT 0 IS NOT NULL`, `DEFAULT 1 + NOT NULL`, `DEFAULT true AND false`, `DEFAULT NOT true`를 모두 문법 오류로 거부하고 `DEFAULT (0 IS NOT NULL)`과 `DEFAULT 1 + 2 NOT NULL`은 받는다(컨테이너에서 확인했다). MySQL은 식을 괄호로 싼다. 멈춤 낱말이 없어 끊기지 않은 `DEFAULT true AND false`는 그대로 식이 된다(서버가 거부할 글이지만 가져오기는 식의 뜻을 보지 않는다). FR-05의 잇는 법으로 잇는다. `ALTER … SET DEFAULT`는 그 동작의 끝까지이고(멈춤 낱말을 보지 않는다) `DROP DEFAULT`는 기본값을 지운다.
- **빈 기본값**(두 방언 모두)은 문법에 맞지 않고 그 **문장**이 `unparsed-statement`다. 빈 식을 모델에 넣지 않는다. (가) 값이 `(`와 `)` 두 토큰뿐이다(`DEFAULT ()`): 자리는 그 `)`, 이유는 `unexpected ")"`. (나) `DEFAULT`가 컬럼 정의의 마지막 토큰이다(`a int DEFAULT, b int`, `a int DEFAULT)`): 자리는 정의 바로 뒤의 토큰(`,`나 `)`), 이유는 `unexpected "<그 토큰>"`이고, 문장이 거기서 끝나면 자리는 `DEFAULT`, 이유는 `unexpected end of statement`다.
- **MySQL의 괄호**: 토큰 전체가 짝이 맞는 괄호 한 쌍에 싸여 있으면 그 한 쌍을 벗긴다(한 번만). `DEFAULT (uuid())`는 `uuid()`, `DEFAULT ('x')`는 `'x'`, `DEFAULT ((1))`은 `(1)`이다. F06이 MySQL의 식을 괄호로 감싸 낸다.
- **값의 종류**. 차례로 보고 처음 맞는 것이다. "타입"은 그 컬럼의 끝난 `type`의 `base`다(FR-05).

  | # | 벗긴 뒤의 토큰 | 결과 |
  | --- | --- | --- |
  | 1 | 낱말 `NULL` 하나, 또는 PostgreSQL의 `NULL::<타입 글>` | 기본값 없음 |
  | 2 | 낱말 `TRUE`나 `FALSE` 하나 | 타입이 `boolean`이면 `true`·`false`, 아니면 5 |
  | 3 | 수 토큰 하나, 또는 `-`나 `+`에 수 토큰이 붙은 것 | 아래의 **수 읽기**로 수가 되면 그 수, 아니면 5 |
  | 4 | 글 리터럴 하나(`E'…'`와 달러 인용 포함). PostgreSQL에서는 그 뒤에 `::`와 타입 글(낱말, 인용된 식별자, 수, `.`, `(`, `)`, `,`, `[`, `]`뿐)이 붙은 것도 | 타입이 없거나 `string`·`date`·`time`·`datetime`·`uuid`·`json`·`binary`이면 그 글의 값(이스케이프를 푼 것). 타입이 `integer`·`decimal`·`float`·`boolean`이면 값을 **수 읽기**로 읽어 되면 그 결과, 아니면 5. 이스케이프를 풀지 못한 `E'…'`(부록 A의 1)는 언제나 5다(원문 그대로의 식). **MySQL에서 그 컬럼의 끝난 `physical.types.mysql`이 있고 그 날것 타입의 첫 낱말이 아래 "리터럴 기본값을 받지 않는 타입"이면 언제나 5다**(결정 14) |
  | 5 | 그 밖 | `{ expression: <이은 글> }`. 4의 `::`가 붙은 글이 여기로 오면 `::`와 타입 글도 그대로 든다 |

- **리터럴 기본값을 받지 않는 MySQL의 타입**(날것 타입을 정리한 글의 첫 낱말): `tinytext`, `text`, `mediumtext`, `longtext`, `tinyblob`, `blob`, `mediumblob`, `longblob`, `json`, `geometry`, `point`, `linestring`, `polygon`, `multipoint`, `multilinestring`, `multipolygon`, `geometrycollection`, `geomcollection`. 이 컬럼의 글 기본값은 4가 아니라 5가 되어 `{ expression: "'x'" }`(괄호를 벗긴 원문)이고 F06이 `DEFAULT ('x')`로 낸다. 날것이 없는 컬럼(아는 타입 `longtext`·`longblob`·`json`)은 4대로 리터럴이고 F06이 스스로 괄호를 친다(F06 FR-09). **`json`·`longtext`·`longblob`은 그대로 적으면 날것이 남지 않는 아는 타입이라(부록 B) 이 목록에 걸리는 것은 부가 절이 붙어 날것이 남은 때뿐이다**(`longtext CHARACTER SET latin1 DEFAULT ('x')`는 식 `'x'`, `json DEFAULT ('x')`와 `longtext DEFAULT ('x')`는 리터럴 `x`이고 F06이 `DEFAULT ('x')`로 낸다). 서버가 그 타입들의 리터럴 기본값을 거부하는 것은 `text`·`blob`·`json`·`geometry`로 확인했고(2장의 9) 나머지 공간 타입은 MySQL의 오류 문구("BLOB, TEXT, GEOMETRY or JSON")에서 미룬 규칙이다. 수와 불리언 리터럴(3, 2행)은 이 타입들에서 타입이 맞지 않아 이미 5다.
- **이어 쓴 리터럴**: 값 자리의 글 리터럴 바로 다음 토큰이 또 글 리터럴이면(`'a' 'b'`. 사이의 공백·줄바꿈·주석과 상관없이) 그 문장이 `unparsed-statement`다(자리는 둘째 리터럴, 이유 `unexpected "<토큰>"`). 기본값, 주석, `search_path` 모두 같다(부록 A의 3의 "리터럴의 값을 쓰는 자리").
- **수 읽기**(글 `s`, 타입): `s`가 `/^[+-]?(\d+\.?\d*|\.\d+)$/`에 맞지 않으면(지수 꼴 포함) 안 된다. `v = Number(s)`이고, `s`에서 앞의 `+`, 앞의 0들, 소수부 끝의 0들과 끝의 `.`을 뗀 글(`.5`는 `0.5`, `-0`은 `0`)이 `String(v)`와 다르면 안 된다(자릿수를 잃는 수). **어느 타입이든** `v`가 정수인데 안전한 정수가 아니면 안 된다(형식의 수는 `validate/json-value.ts`의 `isJsonNumber`를 지켜야 한다. `numeric(16,0) DEFAULT 9007199254740992`는 식이 된다). `integer`는 `v`가 정수일 때만 `v`. `decimal`·`float`는 `v`. `boolean`은 MySQL에서 `s`가 `1`이면 `true`, `0`이면 `false`이고 그 밖과 PostgreSQL에서는 안 된다. 다른 타입은 안 된다.
- 확인한 예: MySQL `int DEFAULT '5'` → `5`. `decimal(5,2) DEFAULT '0.50'` → `0.5`. `tinyint(1) DEFAULT '1'` → `true`. `bigint DEFAULT '12345678901234567890'` → `{ expression: "'12345678901234567890'" }`(F06이 `DEFAULT ('1234…')`로 낸다). `int DEFAULT 1.5` → 식 `1.5`. `decimal(20,0) DEFAULT 9007199254740992` → 식(안전한 정수가 아니다. 9007199254740991은 수다). `datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` → 식 `CURRENT_TIMESTAMP`와 타입 글자 `datetime ON UPDATE CURRENT_TIMESTAMP`. `enum('a','b') DEFAULT 'a'` → 글 `a`. MySQL `text DEFAULT ('x')` → 식 `'x'`(스크립트는 리터럴로 냈다. 규칙이 바뀌었다). PostgreSQL `DEFAULT 'x'::character varying` → 글 `x`. `jsonb DEFAULT '{}'::jsonb` → 글 `{}`. `DEFAULT now()` → 식. `DEFAULT (1 + 2)` → 식 `(1 + 2)`(PostgreSQL은 괄호를 벗기지 않는다).
- 만든 리터럴은 F06 FR-05의 표에 언제나 맞는다(불리언은 `boolean`에만, 수는 `integer`(정수)·`decimal`·`float`에만, 글은 수와 불리언이 아닌 타입에만). 그래서 가져온 모델에서 `default-type`은 나지 않는다.

### FR-07 키와 인덱스

- **키가 되는 것**: `PRIMARY KEY`(컬럼 절, 테이블 제약, `ALTER TABLE … ADD`)는 `primary`. `UNIQUE` 제약(MySQL의 `UNIQUE KEY`·`UNIQUE INDEX` 포함)과 `CREATE UNIQUE INDEX`는 `alternate`. MySQL의 `KEY`·`INDEX`와 `CREATE INDEX`는 `inversion`. MySQL에서 컬럼 절의 `KEY` 한 낱말은 `PRIMARY KEY`다.
- **컬럼**: 키의 `attributes`는 적힌 순서의 컬럼의 속성 ID다. 없는 컬럼이 있으면 `unknown-column` 경고이고 그 키를 버린다. 같은 컬럼을 두 번 적은 키는 `index-skipped`(이유 `it lists a column twice`)이고 그 키만 버린다(문장은 읽은 것이다).
- **버리는 인덱스**(결정 27): 요소가 식이거나, MySQL의 접두 길이(`name(10)`)가 있거나, `WHERE`가 있거나, FULLTEXT·SPATIAL이면 `index-skipped` 하나이고 키를 만들지 않는다(PK나 `UNIQUE`여도). **지키되 잃는 것**은 아래 표다. 키가 적힌 자리(**컬럼절의 `PRIMARY KEY`·`UNIQUE`**, 테이블 제약, `ALTER TABLE … ADD`, MySQL의 테이블 안 `KEY`·`INDEX`, `CREATE INDEX`)와 상관없이 같다. 컬럼절에는 괄호가 없으므로 표의 "괄호 앞"은 `UNIQUE` 바로 뒤, "괄호 뒤"는 그 절의 뒤다(부록 A의 3). 경고는 (키, 옵션)마다 `option-ignored` 하나다.

  | 옵션 | 어디에 나오나 | 처리 |
  | --- | --- | --- |
  | 요소의 `DESC`, `NULLS FIRST\|LAST`, `COLLATE <한정이름>`, 연산자 클래스(한정이름: `pg_catalog.text_pattern_ops`) | 괄호 안(모든 자리) | 버리고 경고(`DESC`, `NULLS`, `COLLATE`, `an operator class`) |
  | 요소의 `ASC` | 같다 | 조용히 |
  | `USING <방법>` | 괄호 앞(`CREATE INDEX … ON t USING m (…)`, MySQL의 `KEY k USING m (…)`, `PRIMARY KEY USING m (…)`)과 괄호 뒤(MySQL의 `KEY k (…) USING m`) | `btree`(대소문자 무시)면 조용히. 아니면 버리고 경고(`USING <적힌 글>`). MySQL의 `CREATE INDEX i USING m ON t`도 같다 |
  | `USING INDEX TABLESPACE <이름>` | PostgreSQL 제약의 괄호 뒤 | 조용히(`USING` 다음이 `INDEX`다) |
  | `INCLUDE (…)` | PostgreSQL의 `CREATE INDEX`와 PK·UNIQUE 제약의 괄호 뒤 | 버리고 경고(`INCLUDE`) |
  | `NULLS [NOT] DISTINCT` | PostgreSQL의 `UNIQUE` 제약(괄호 앞), 컬럼절의 `UNIQUE` 바로 뒤, `CREATE UNIQUE INDEX`(괄호 뒤) | `NULLS DISTINCT`는 조용히(기본값), `NULLS NOT DISTINCT`는 버리고 경고 |
  | `DEFERRABLE`, `INITIALLY DEFERRED` | PostgreSQL의 PK·UNIQUE 제약의 괄호 뒤 | 버리고 경고(FK와 같다). `NOT DEFERRABLE`, `INITIALLY IMMEDIATE`는 조용히 |
  | `WHERE …` | `CREATE INDEX`의 괄호 뒤 | 키 전체를 버린다(`index-skipped`) |
  | 그 밖의 꼬리(`WITH (…)`, `TABLESPACE`, `COMMENT '…'`, `VISIBLE`·`INVISIBLE`, `KEY_BLOCK_SIZE`, `WITH PARSER`, `NOT ENFORCED`) | 괄호 뒤 | 조용히 |

  괄호 뒤의 꼬리는 괄호 깊이 0의 낱말만 본다. 임시 스크립트로 확인한 것은 `DESC`, `USING btree`, `WHERE`, 식, FULLTEXT이고 나머지 행은 규칙이다(PostgreSQL이 그 문법들을 받는 것은 2장의 9에서 봤다). MySQL에서 `CONSTRAINT c UNIQUE KEY i (…)`처럼 이름이 둘이면 `CONSTRAINT`의 이름을 쓴다(FK와 같다. 서버가 어느 쪽을 인덱스 이름으로 삼는지는 확인하지 않았다).
- **PK가 둘**: 한 테이블의 둘째 PK부터는 `duplicate-primary-key` 경고이고 버린다.
- **MySQL이 FK에 만든 인덱스**(결정 26): `inversion` 키 가운데, 이름이 있고 그 이름이 **같은 테이블의 관계가 된 FK**(FR-08)의 **제약 이름**(`CONSTRAINT`가 준 것. `FOREIGN KEY` 뒤의 인덱스 이름은 아니다)과 같으며(FR-03의 견주기) 컬럼이 그 FK의 컬럼과 순서까지 같은 것은 버린다. 조용히 한다. MySQL에만 적용한다. 이름 없는 FK(`CONSTRAINT`가 없는 것)는 어떤 인덱스도 버리게 하지 않는다: `mysqldump`가 그런 FK에 적는 `KEY \`idx\` (…)`나 `KEY \`a\` (…)`는 이름이 FK의 제약 이름(`t_ibfk_1`)과 달라 `inversion` 키로 남고, F06이 내는 FK의 이름과도 겹치지 않는다.
- **키 목록의 순서**: `primary`, 그다음 `alternate`들, 그다음 `inversion`들. 같은 종류 안에서는 입력에 나온 순서다. F06이 이 순서로 낸다.
- **이름**: PK의 이름은 PostgreSQL에서만 읽는다(MySQL은 PK의 이름을 버린다). 키에 적는 것은 `id`, `kind`, `attributes`, 있으면 `physical.name`뿐이다.
- **ID와 `physical.name`**(결정 23). 엔터티의 키들에, 그리고 모델의 관계들에(FR-08) 같은 방법을 쓴다. 대상마다 **테이블명**(관계는 자식의 테이블명), **이름**(없을 수 있다), **이름 없을 때의 바탕**이 있다. 바탕은 키가 `pk`·`ak`·`ie`, 관계가 `<부모 엔터티 ID>_<자식 엔터티 ID>`의 슬러그(F03 FR-05의 재료 그대로)다.
  1. **만든 이름의 후보**: 이름이 `<테이블명>_`으로 시작하고(글자 그대로) 그 뒤의 글 `R`이 ID 패턴에 맞으면(관계는 Windows 예약 이름이 아니어야 한다) 후보이고 `R`이 그 **뒷글**이다.
  2. **첫 무리**: 후보 가운데 뒷글이 다른 후보와 겹치지 않는 것은 ID가 `R`이고 `physical.name`을 적지 않는다. 뒷글이 겹치는 후보들은 모두 셋째 무리로 간다. 겹친 뒷글은 둘째 무리가 쓰지 못한다.
  3. **둘째 무리**: 이름이 없는 것. 입력에 나온 순서로, FR-04의 ID 주기로 준다. 2에서 겹친 뒷글도 쓸 수 없는 ID로 친다. `physical.name`을 적지 않는다.
  4. **셋째 무리**: 나머지(이름이 있고 만든 이름이 아닌 것). (스키마 이름, 테이블명, 이름) 순으로(같으면 입력에 나온 순서), 바탕은 이름의 슬러그(비면 `key`·`relationship`)이고 FR-04의 ID 주기로 준다. `physical.name`은 그 이름이다.
- 예: PostgreSQL의 `CONSTRAINT "ORDERS_pk" PRIMARY KEY`는 키 `pk`(이름 없음). `CONSTRAINT "PK_CUSTOMER" PRIMARY KEY`는 키 `pk_customer`와 `physical.name: PK_CUSTOMER`. `orders_pkey`는 키 `pkey`. FK `"ORDERS_order_ships_to"`는 관계 `order_ships_to`. `invoice_orders_id_fkey`와 `pay_orders_id_fkey`는 뒷글 `orders_id_fkey`가 겹쳐 둘 다 이름을 지키고 ID가 이름의 슬러그다. 이름 없는 FK 둘(`orders` → `pay`)은 `orders_pay`, `orders_pay_2`이고 F06이 `pay_orders_pay`, `pay_orders_pay_2`로 내며, 다시 가져오면 첫 무리로 같은 ID가 된다.

### FR-08 FK와 관계

- **FK의 출처**: 테이블 제약 `[CONSTRAINT n] FOREIGN KEY (…) REFERENCES …`(`CREATE TABLE` 안과 `ALTER TABLE … ADD`), PostgreSQL의 컬럼 절 `REFERENCES`. **MySQL의 컬럼 절 `REFERENCES`는 FK가 아니다**(서버가 읽고 버린다): `option-ignored` 경고이고 관계를 만들지 않는다. **FK의 이름은 `CONSTRAINT <이름>`이 준 것뿐이다.** MySQL의 `FOREIGN KEY <idx> (…)`의 `<idx>`는 서버가 받칠 인덱스에 붙이는 이름이지 제약의 이름이 아니다(2장의 10): 읽고 버린다(조용히. 그 인덱스를 키로 만들지 않는다. 서버가 스스로 만드는 것이다). `CONSTRAINT`가 없으면 이름 없는 FK다. FK는 입력에 나온 순서로 모아 두고 글이 끝난 뒤에 푼다.
- **풀기**. FK마다 차례로 보고 처음 걸린 것 하나로 그 FK를 버린다(관계를 만들지 않고 컬럼은 그대로다).

  | # | 조건 | 문제 |
  | --- | --- | --- |
  | 1 | 부모 테이블을 찾지 못한다(FR-03) | `foreign-key-unknown-table` |
  | 2 | 자식 컬럼이 없다. 적힌 부모 컬럼이 없다 | `unknown-column`(처음 없는 것 하나) |
  | 3 | 부모 컬럼을 적지 않았는데 부모에 가져온 PK가 없다 | `foreign-key-no-key` |
  | 4 | 두 목록의 수가 다르다. 한 목록에 같은 컬럼이 두 번이다 | `foreign-key-invalid` |
  | 5 | 부모 컬럼의 **집합**이 부모의 가져온 PK나 `alternate` 키 하나의 컬럼 집합과 같지 않다 | `foreign-key-no-key` |
  | 6 | 어느 쌍의 자식 컬럼과 부모 컬럼이 같은 컬럼이다 | `foreign-key-not-representable` |
  | 7 | 자식 컬럼의 일부만 자식 PK에 들고 자식 PK의 컬럼이 하나다 | `foreign-key-not-representable`(`R05`를 지킬 수 없다) |

  부모 컬럼을 적지 않았으면 부모의 PK를 그 순서로 참조한다. 5에서 맞는 키가 여럿이면 PK, 그다음 키 목록의 순서로 첫 `alternate`다. 그 키가 `alternate`이면 `parentKey`에 그 키 ID를 적는다.
- **관계**: 남은 FK마다 하나. `kind`는 자식 컬럼이 모두 자식의 가져온 PK에 들면 `identifying`, 아니면 `non-identifying`(결정 17). `parent`와 `child`는 엔터티 ID. ID와 `physical.name`은 FR-07의 방법이다. 그 밖에 적는 것은 `cardinality`, `parentKey`, `referentialIntegrity`뿐이다(`name`, `verbPhrase`, `scope`는 없다).
- **카디널리티**(결정 18): 비식별이고 자식 컬럼 가운데 `nullable: false`가 아닌 것이 있으면 `cardinality.parent: zero-or-one`. 자식 컬럼의 집합이 자식의 가져온 PK나 `alternate` 키 하나의 컬럼 집합과 같으면 `cardinality.child: zero-or-one`. 둘 다 아니면 `cardinality`가 없다.
- **참조 동작**(결정 22): `ON DELETE`는 `parentDelete`, `ON UPDATE`는 `parentUpdate`. `CASCADE` → `cascade`, `RESTRICT` → `restrict`, `SET NULL` → `set-null`, `SET DEFAULT` → `set-default`, `NO ACTION` → `none`. 절이 없으면 그 키를 적지 않는다. `MATCH FULL|PARTIAL`, `DEFERRABLE`, `INITIALLY DEFERRED`, `NOT VALID`, PostgreSQL의 `SET NULL (<컬럼들>)`·`SET DEFAULT (<컬럼들>)`의 컬럼 목록은 버리고 (FK, 옵션)마다 `option-ignored`다. `MATCH SIMPLE`, `NOT DEFERRABLE`, `INITIALLY IMMEDIATE`는 조용하다. **`MATCH`가 적혀 있어도 `ON DELETE`·`ON UPDATE`는 두 방언 모두 그대로 읽는다**(결정 46): MySQL 8.4.13이 `MATCH SIMPLE ON DELETE CASCADE ON UPDATE SET NULL`의 두 동작을 카탈로그에 그대로 적었다(2장의 10).
- **이주**: 관계의 쌍(자식 컬럼, 부모 컬럼)마다 자식 속성의 `migratedFrom`에 `{ relationship: <관계 ID>, attribute: <부모 속성 ID> }`를 적는다. 한 컬럼이 FK 여럿에 들면 항목이 여럿이다(단일화). 항목의 순서는 관계 ID의 코드 단위 순, 같은 관계 안에서는 부모 속성이 참조되는 키에 적힌 자리 순이다(F04 FR-03의 1과 같다).
- **롤네임**(결정 19): 이주된 속성은 출처 가운데 하나라도 (가) 그 관계가 자기 참조이거나 (나) 부모 속성과 `name`이 다르거나 (다) `physical.name`이 글자까지 같지 않으면 `rolenamed: true`다.
- **NULL 허용이 섞인 FK**: `cardinality.parent`가 `zero-or-one`인 관계의 자식 컬럼 가운데 `nullable: false`이고, **그 컬럼이 든 관계가 모두** `zero-or-one`인 것마다((관계, 컬럼)마다) 경고 `foreign-key-mixed-nullability`다. F04의 맞추기는 식별 관계나 `zero-or-one`이 아닌 비식별 관계에 든 컬럼만 `nullable: false`로 두므로 그 컬럼을 NULL 허용으로 바꾼다. `nullable`은 입력대로 둔다.
- 가져온 관계는 모두 물리 관계이고 다대다, 서브타입, 논리 전용 객체는 만들지 않는다. 예제의 서브타입 멤버 둘은 기준 DDL에서 FK라 식별 관계 둘(`customer_is_corporate`, `customer_is_personal`, `cardinality.child: zero-or-one`)로 돌아온다.

### FR-09 스키마, 주제영역, 배치

- **`schemas`**(결정 25): 스키마가 있는 테이블이 하나라도 있으면 `model.yaml`의 `schemas`는 나온 스키마 이름마다 `{ name }` 하나씩, 이름의 코드 단위 순이다. 없으면 키가 없다. 스키마 없는 테이블과 있는 테이블이 섞여 있어도 된다(`R10`).
- **단위**: 영역 초안은 스키마마다 따로 만든다. 단위의 순서는 스키마 없는 테이블들, 그다음 스키마 이름 순이다. 단위가 **둘 이상**이면 단위마다 `areaGroups`에 `{ id, name }`을 그 순서로 더하고 그 단위의 영역은 `group`에 그 ID를 적는다. 묶음의 `id`는 바탕이 스키마 이름의 슬러그(비면, 그리고 스키마 없는 단위는 `default`)이고 단위의 순서로 FR-04의 ID 주기로 주며 `name`은 스키마 이름(스키마 없는 단위는 `스키마 없음`)이다. 단위가 하나면 `areaGroups`도 `group`도 없다.
- **토큰과 접두**(결정 28): 테이블명을 `_`에서 나눠 빈 조각을 버린 것이 토큰이고, 견줄 때는 `A`~`Z`를 접는다. 건너뛸 수 `k`는 0에서 시작해, 단위의 테이블이 둘 이상이고 모든 테이블이 토큰을 `k + 2`개 이상 가지며 `k`번째 토큰이 모두 같은 동안 1씩 늘린다. 테이블의 **접두**는 `k`번째 토큰이다(없으면 접두가 없다).
- **영역**: 접두가 같은 테이블이 **3개 이상**이면 그 접두의 영역이다. 영역에 들지 못한 테이블이 있으면 그것들이 "기타" 영역이다. 접두의 영역이 하나도 없으면 그 단위는 영역 하나다.

  | 영역 | `id`의 바탕 | `name` | `order` |
  | --- | --- | --- | --- |
  | 접두의 영역 | 접은 접두의 슬러그(비면 `area`). 단위가 둘 이상이면 앞에 `<묶음 ID>_` | 그 영역의 첫 테이블(테이블의 순서)에 적힌 접두 그대로(`ORD`) | 접은 접두의 코드 단위 순으로 1, 2, … |
  | 기타 | `etc`. 단위가 둘 이상이면 `<묶음 ID>_etc` | `기타` | 접두의 영역 수 + 1 |
  | 영역이 하나뿐인 단위 | 단위가 하나면 `all`, 둘 이상이면 묶음 ID | 단위가 하나면 `전체`, 둘 이상이면 묶음의 `name` | 없다 |

  영역 ID는 단위의 순서, 그 안에서 위 표의 순서로 주고, FR-04의 ID 주기로 준다(이름 공간은 모델의 주제영역 전체다). 영역의 `entities`는 엔터티 ID의 코드 단위 순이다. 테이블 하나는 영역 하나에만 든다.
- **끄기**(결정 30): `subjectAreas: false`면 단위도 묶음도 만들지 않고, 모든 엔터티를 담은 영역 하나(`id: all`, `name: 전체`)만 만든다.
- **배치**(결정 31): 영역마다 `layouts/<영역 ID>.json` 하나. `formatVersion: "0.1"`, `subjectArea`, `nodes`뿐이다(`display`, `edges` 없음). 영역의 엔터티 `n`개를 ID 순으로 늘어놓고 열 수 `c = ceil(sqrt(n))`로 줄을 채운다. `i`번째(0부터) 엔터티의 `x`는 `40 + 340 × (i mod c)`, `y`는 그 줄의 위치다: 첫 줄이 40이고, 다음 줄은 앞줄의 위치에 `ceil((32 + 24 × m + 60) / 20) × 20`을 더한다(`m`은 앞줄 엔터티들의 속성 수 가운데 가장 큰 것. 상자 머리 32, 속성 한 줄 24, 줄 사이 60, 20 단위로 올림). 노드에는 `x`와 `y`만 적는다.
- 확인한 예: 기준 DDL은 접두가 3개 이상 겹치는 것이 없어(`PRODUCT`와 `PRODUCT_TAG` 둘뿐) 영역 `all` 하나에 엔터티 10개이고, 열이 4개라 줄의 `y`가 40, 240, 480이다(부록 C). `TB_ORD_BASE`·`TB_ORD_ITEM`·`TB_ORD_HIST`·`TB_CUST_BASE`·`TB_CUST_ADDR`·`TB_CUST_GRADE`·`TB_CODE`·`TB_LOG`는 `TB`를 건너뛰어 `cust`(`CUST`, 1), `ord`(`ORD`, 2), `etc`(`기타`, 3)다.

### FR-10 가져올 때의 문제

표가 전부다(22종). **수에 한도가 없다**(결정 10): 조건에 맞는 것은 모두 싣는다. 오류가 하나라도 있으면 `model`이 없다. "자리"는 `line`·`column`이 가리키는 토큰이다. `"<…>"` 안의 이름과 글은 F05 부록 B처럼 코드 포인트 50개까지이고 넘으면 `…`가 붙는다. `<t>`는 테이블명이고 스키마가 있으면 `<스키마>.<테이블명>`이다(인용 없이, 입력을 접은 뒤의 글). `<종류>`는 `CREATE TABLE`, `CREATE INDEX`, `ALTER TABLE`, `COMMENT ON`, `DROP TABLE`, `USE`, `SET search_path` 가운데 그 문장의 것이고 그 밖에는 `statement`다. `<키>`는 `key "<이름>" of table "<t>"`, 이름이 없으면 `a <primary|unique|index> key of table "<t>"`다. `<FK>`는 `foreign key "<이름>" of table "<t>"`, 이름이 없으면 `a foreign key of table "<t>"`다(`<t>`는 자식).

| `code` | 심각도 | 조건 | 수 | 자리 | `message` |
| --- | --- | --- | --- | --- | --- |
| `input-too-large` | 오류 | `text.length`가 67,108,864보다 크다 | 1(다른 문제는 없다) | 없다 | `the input has <n> UTF-16 code units; the import reads at most 67108864` |
| `no-tables` | 오류 | 글이 끝났을 때 테이블이 없다 | 1 | 없다 | `no table was imported: the input has no CREATE TABLE statement the import could read` |
| `internal` | 오류 | 만든 모델에 `validateModel`의 오류가 `<n>`개 | 1 | 없다 | `DDL import failed: the result has <n> validation error(s)` |
| `unparsed-statement` | 경고 | 읽지 못한 문장(FR-03) | 문장마다 1 | 닫히지 않은 것은 그것이 시작한 자리. 모르는 문장은 첫 토큰. 문법에 맞지 않는 것은 문법이 받지 못한 첫 토큰, 문장이 모자라면 마지막 토큰. 쓸 수 없는 글자는 그 토큰 | `<종류>: <이유>`. 이유는 `unterminated string`, `unterminated quoted identifier`, `unterminated comment`, `unterminated dollar-quoted string`(이 넷의 `<종류>`는 `statement`), `not a statement the import reads`, `unexpected "<토큰의 원문>"`, `unexpected end of statement`, `an empty quoted identifier`, `an escape that cannot be read`, `a character that cannot be stored` 가운데 하나. `<토큰의 원문>`은 50 코드 포인트까지다 |
| `unsupported-statement` | 경고 | 가져오지 않는 문장(FR-03) | 문장마다 1 | 첫 토큰 | `<표시> is not imported`. `<표시>`는 부록 A의 2(`CREATE VIEW`, `CREATE TEMPORARY TABLE`, `CREATE TABLE … AS`, `DROP INDEX`) |
| `unsupported-alter` | 경고 | 읽지 않는 `ALTER TABLE`의 동작(부록 A의 2) | 동작마다 1 | 그 동작의 첫 토큰 | `ALTER TABLE "<t>": <표시> is not imported`. `<표시>`는 그 동작의 처음 두 낱말까지를 대문자로(`DROP COLUMN`, `RENAME TO`, `CHANGE`) |
| `constraint-ignored` | 경고 | `CHECK`(컬럼 절과 테이블 제약), `EXCLUDE` | 제약마다 1 | 그 제약의 첫 토큰 | `table "<t>": a <CHECK\|EXCLUDE> constraint is not imported` |
| `option-ignored` | 경고 | 객체는 가져오고 옵션 하나를 버렸다(FR-07, FR-08, 부록 A) | (객체, 옵션)마다 1 | 그 객체의 첫 토큰 | `<객체>: <옵션> is not imported`. `<객체>`는 `<키>`, `<FK>`, `table "<t>"`, `column "<t>"."<c>"`. `<옵션>`은 `DESC`, `NULLS`, `COLLATE`, `an operator class`, `INCLUDE`, `USING <방법>`, `NULLS NOT DISTINCT`, `MATCH <FULL\|PARTIAL>`, `DEFERRABLE`, `INITIALLY DEFERRED`, `NOT VALID`, `the column list of SET NULL`, `the column list of SET DEFAULT`, `INHERITS`, `LIKE`, `FIRST`, `AFTER`. MySQL의 컬럼 절 `REFERENCES`는 `column "<t>"."<c>": REFERENCES in a column definition is not a foreign key in mysql and is not imported` |
| `index-skipped` | 경고 | 버린 인덱스나 키(FR-07) | 키마다 1(이유는 요소의 순서로 처음 걸린 것, 그다음 `WHERE`) | 그 키의 첫 토큰 | `<키>: not imported: <이유>`. 이유는 `it has an expression`, `it has a prefix length`, `it has a WHERE clause`, `it is a FULLTEXT index`, `it is a SPATIAL index`, `it lists a column twice` |
| `duplicate-table` | 경고 | 이미 있는 테이블의 `CREATE TABLE` | 문장마다 1 | 테이블명 | `table "<t>" is defined twice; the first definition is kept` |
| `duplicate-column` | 경고 | 한 테이블의 같은 컬럼명 | 뒤의 컬럼마다 1 | 컬럼명 | `column "<c>" of table "<t>" is defined twice; the first definition is kept` |
| `duplicate-primary-key` | 경고 | 둘째부터의 PK | 키마다 1 | 그 키의 첫 토큰 | `table "<t>" already has a primary key; this one is not imported` |
| `unknown-table` | 경고 | `ALTER TABLE`(조용히 건너뛰는 동작만 있으면 내지 않는다), `CREATE INDEX`, `COMMENT ON`의 대상이 없다 | 문장마다 1. 그 문장의 다른 문제는 없다 | 테이블명 | `<종류>: table "<t>" is not defined before this statement` |
| `unknown-column` | 경고 | 키, FK(자식과 부모), `COMMENT ON COLUMN`, `ALTER COLUMN`, `MODIFY`가 말한 컬럼이 없다 | 객체마다 1(처음 없는 컬럼) | 키와 FK는 첫 토큰, 그 밖에는 컬럼명 | `<객체>: table "<t>" has no column "<c>"`. `<객체>`는 `<키>`, `<FK>`, `COMMENT ON`, `ALTER TABLE`. FK의 부모 컬럼이면 `<t>`가 부모다 |
| `foreign-key-unknown-table` | 경고 | FR-08의 1 | FK마다 1 | FK의 첫 토큰(컬럼 절이면 `REFERENCES`) | `<FK>: table "<부모>" is not defined in the input` |
| `foreign-key-no-key` | 경고 | FR-08의 3, 5 | FK마다 1 | 같다 | 3은 `<FK>: table "<부모>" has no primary key`, 5는 `<FK>: table "<부모>" has no primary key or unique key on (<부모 컬럼들, 쉼표와 공백으로>)` |
| `foreign-key-invalid` | 경고 | FR-08의 4 | FK마다 1 | 같다 | `<FK>: <n> column(s) reference <m> column(s)` 또는 `<FK>: column "<c>" is listed twice` |
| `foreign-key-not-representable` | 경고 | FR-08의 6, 7 | FK마다 1 | 같다 | 6은 `<FK>: column "<c>" references itself`, 7은 `<FK>: only part of it is in the primary key of table "<t>", and that part is the whole primary key` |
| `foreign-key-type` | 경고 | FR-05의 (가): 자식 컬럼의 철자가 부모가 줄 철자와 다르다. (나): 부모들의 `physical.types`가 서로 다르다 | 컬럼마다 1((가)가 먼저다) | 그 컬럼의 정의에서 컬럼명 | (가) `column "<t>"."<c>" has the type "<자기 철자>", but the referenced column "<부모>"."<pc>" gives "<부모가 줄 철자>"; the column keeps its type until the relationship is edited`. (나) `column "<t>"."<c>" references "<부모1>"."<pc1>" and "<부모2>"."<pc2>", whose types are written differently ("<부모1의 철자>" and "<부모2의 철자>"); the relationships cannot be edited until one of them gets a rolename` |
| `foreign-key-mixed-nullability` | 경고 | FR-08 | (FK, 컬럼)마다 1 | FK의 첫 토큰 | `<FK>: column "<c>" is NOT NULL but another column of the foreign key allows NULL; editing the relationship makes "<c>" nullable` |
| `identity-on-foreign-key` | 경고 | FR-05: 관계가 된 FK의 자식 컬럼에서 자동 증가를 뗐다 | 컬럼마다 1 | 컬럼명 | `column "<t>"."<c>": the type "<입력의 타입 글자>" generates values, but the column takes its value from a foreign key; imported as "<바꾼 글자>"` |
| `sequence-not-imported` | 경고 | FR-05: PostgreSQL에서 `nextval(`로 시작하는 기본값(이은 글. 대소문자 무시)이 식으로 남았다 | 컬럼마다 1 | 컬럼명 | `column "<t>"."<c>": the default "<기본값의 글>" uses a sequence, and sequences are not imported; the exported DDL needs that sequence to exist` |

**조용한 것**(문제를 내지 않는다): 건너뛰는 문장. 테이블 옵션(`ENGINE`, `CHARSET`, `WITH`, `TABLESPACE`, `PARTITION BY` 등). `DEFAULT NULL`. serial 되돌리기(조건을 다 지킨 것). 선언에서 생긴 NOT NULL. MySQL TEXT 계열의 기본값을 식으로 두는 것. MySQL의 `SERIAL`을 풀어 적는 것과 `FOREIGN KEY <idx>`의 인덱스 이름을 버리는 것. 만든 이름을 벗기는 것. MySQL이 FK에 만든 인덱스. MySQL의 PK 이름. `int(11)`의 표시 너비 같은 철자의 차이. `ASC`, `USING btree`, `USING INDEX TABLESPACE`, `NULLS DISTINCT`, 키의 그 밖의 꼬리(FR-07의 표), `MATCH SIMPLE`, `NOT DEFERRABLE`, `INITIALLY IMMEDIATE`. 주석이 없는 것.

### FR-11 왕복과 결정성

- **왕복**(백로그 2, 결정 32·33). 글 `D`와 방언 `d`, 옵션 `o`에 대해 `r1 = importDdl(D, d, o)`에 오류가 없고 `e = exportDdl(r1.model, ddlDialects[d])`에 오류가 없으면, `r2 = importDdl(e.text, d, o)`는 오류가 없고 **`serializeModel(r2.model)`이 `serializeModel(r1.model)`과 파일 경로와 글이 모두 같다.** 그리고 `exportDdl(r2.model, ddlDialects[d]).text === e.text`다.
- **왕복에 들지 않는 것**. 처음 가져올 때 이미 모델에 없으므로 `r1`과 `r2`가 같다. 잃은 것은 `r1.issues`가 말한다.

  | 무엇 | 이유 |
  | --- | --- |
  | `CHECK`·`EXCLUDE`, 버린 인덱스와 옵션, 테이블 옵션, 지연 제약, 뷰·트리거·함수·시퀀스·타입 | 범위 밖(3장). F06도 내지 않는다(F06 결정 10) |
  | 주석이 없던 것 | `r1`의 `name`이 물리명이고 F06이 그것을 주석으로 낸다. `e.text`에는 주석이 있지만 물리명과 같아 `r2`도 `inferred`다 |
  | 식별자의 인용 여부와 대소문자 접기, 타입의 별칭 철자(`int4`), 키워드의 대소문자, 문장의 순서 | `r1`이 접은 뒤의 이름과 정한 타입을 갖는다. `e.text`는 F06의 모양이다 |
  | 이름 없는 제약의 DBMS 기본 이름(`t_ibfk_1`) | 입력에 없다. F06이 `<테이블명>_<ID>`를 만든다 |

- **가져온 뒤 고친 모델**은 이 약속 밖이다. F06이 내지 않는 것(`definition`, `note`, `term`, `domain`, `validValues`, 동사구, 논리 전용 객체, 서브타입, 다대다, 주제영역과 배치의 편집)은 내보낸 DDL에 없어 다시 가져오면 사라진다. 가져오기는 한 번 하는 일이다.
- **기준 DDL**: `exportDdl(importDdl(기준 DDL, d, { modelId: 'shop' }).model, ddlDialects[d]).text`가 기준 DDL과 바이트까지 같다(두 방언. 2장에서 확인했다). **`modelId`가 `shop`이어야 한다**: F06의 머리말 둘째 줄이 `-- model: <모델 id>`라, 기본값 `imported`로는 그 줄이 달라 같을 수 없다. 이 문서에서 기준 DDL의 바이트와 견주는 곳은 모두 이 옵션을 준 것이다.
- **결정성**: `importDdl`의 결과는 `(text, dialect, options)`만의 함수다. 정렬은 모두 `compareCodeUnits`이고 `localeCompare`, `Intl`, `Date`, `Math.random`, `process`를 쓰지 않는다. 맵을 훑는 순서에 결과를 맡기지 않는다. 문장의 순서가 결과를 바꾸는 곳은 이것뿐이다: 컬럼의 순서, 같은 종류 키의 목록 순서, 이름 없는 키·FK의 ID(FR-07의 둘째 무리), "먼저 온 것이 남는" 규칙들(같은 테이블·컬럼·PK 두 번. 주석은 뒤의 것), 앞의 문장에 기대는 문장(`USE`·`search_path` 뒤의 이름, `DROP TABLE`, `ALTER TABLE`·`CREATE INDEX`·`COMMENT ON`의 대상).
- **F04와의 맞음**: `foreign-key-type`, `foreign-key-mixed-nullability` 경고가 없고 FK의 고리(서로를 참조하는 컬럼들)가 없는 결과는, 그 모델로 만든 편집기에서 모든 관계에 `{ type: 'relationship.update', id, resync: true }`를 차례로 실행해도 거부가 없고 `serializeModel`이 바뀌지 않는다(2장의 6). 고리 안의 컬럼은 타입 글자를 각자 지키므로, 글자의 대소문자나 공백이 서로 다르면 맞추기가 한쪽으로 맞춘다(같은 글자면 바뀌지 않는다. 확인했다).

### FR-12 잘못되거나 낯선 입력

`importDdl`은 어떤 글에도 던지지 않는다. "확인"은 임시 스크립트로 돌려 본 것이고 "규칙"은 돌려 보지 않은 것이다.

| 입력 | 결과 | CLI | 확인 |
| --- | --- | --- | --- |
| 빈 글, 공백과 주석뿐인 글 | `no-tables` 오류 하나. `counts.statements`가 모두 0 | 종료 1, 아무것도 쓰지 않는다 | 규칙(스크립트는 빈 모델을 냈다) |
| SQL이 아닌 글(`hello world; 1 2 3;`) | 문장마다 `unparsed-statement`(`statement: not a statement the import reads`), 끝에 `no-tables` | 종료 1 | 확인(오류는 규칙) |
| 읽지 못한 문장이 아주 많은 글(1,001개, 20만 개) | 문장마다 `unparsed-statement` 하나씩, 모두 자리와 함께. 줄이지 않는다 | 모두 찍는다. 테이블이 있으면 종료 0, 없으면 `no-tables`로 종료 1 | 확인(20만 개가 0.3초) |
| 맨 앞의 BOM, 줄 끝 CRLF | BOM은 뗀다. CR은 공백이다. 자리의 `line`이 LF로 센 줄이다 | — | 확인 |
| 마지막 문장에 `;`가 없다 | 읽는다 | — | 확인 |
| 닫히지 않은 따옴표·주석 | 그 문장부터 끝까지 `unparsed-statement` 하나. 앞의 테이블은 남는다 | 가져온 테이블이 남으면 종료 0, 없으면 `no-tables`로 종료 1 | 확인 |
| 문법에 맞지 않는 `CREATE TABLE`(`CREATE TABLE;`, `CREATE TABLE y ();`, `DEFAULT ()`, 빈 인용된 식별자) | `unparsed-statement`. 그 테이블은 없고 다른 문장은 그대로다 | 같다 | 확인(`DEFAULT ()`와 빈 이름은 규칙) |
| 컬럼 목록이 없는 `CREATE TABLE x`, `… AS SELECT`, `… LIKE`, `PARTITION OF`, 임시 테이블. **컬럼 목록이 있는** `CREATE TABLE t (a) AS SELECT 1`, MySQL의 `CREATE TABLE t (b int) SELECT 2 AS a` | `unsupported-statement`(뒤의 둘은 표시 `CREATE TABLE … AS`). 테이블을 만들지 않는다(타입 없는 컬럼의 엔터티가 생기지 않는다) | 같다 | 확인(컬럼 목록이 있는 둘은 규칙) |
| 뷰, 트리거, 함수, 프로시저(`DELIMITER ;;` 안의 것 포함), 타입, 도메인 | `unsupported-statement` 하나씩. 본문 안의 `;`가 문장을 나누지 않는다(달러 인용, `DELIMITER`) | 같다 | 확인 |
| `INSERT`(값에 `;`와 따옴표), `COPY … FROM stdin`의 데이터 줄, `SET`, `GRANT`, psql 메타 명령 | 조용히 건너뛴다 | | 확인 |
| 같은 테이블 두 번 | `duplicate-table`, 첫 정의가 남는다. PostgreSQL에서 `Customer`와 `"Customer"`는 다른 테이블(`customer`, `Customer`)이고, 테이블의 순서로 `Customer`의 엔터티 ID가 `customer`, `customer`의 것이 `customer_2`다. MySQL에서 `con`과 `CON`은 같은 테이블이다 | | 확인 |
| `DROP TABLE` 뒤의 다시 만들기 | 뒤의 정의가 남는다. 경고 없음 | | 확인 |
| 없는 테이블의 `ALTER TABLE`·`CREATE INDEX`·`COMMENT ON` | `unknown-table`. 모델은 그대로다 | | 확인 |
| 없는 테이블을 가리키는 FK, 없는 컬럼, 키가 아닌 컬럼을 참조, 수가 안 맞는 목록 | FR-08의 표대로 경고하고 관계를 만들지 않는다. 컬럼은 보통 속성으로 남는다 | 종료 0 | 확인 |
| 자기 참조 FK | 관계 하나, 자식 속성이 `rolenamed: true` | | 확인 |
| 자기 컬럼을 참조하는 FK(`FOREIGN KEY (id) REFERENCES n(id)`) | `foreign-key-not-representable` | | 확인 |
| 서로를 참조하는 두 테이블(`a.id` ↔ `b.id`) | 식별 관계 둘. 검증 통과. 두 컬럼의 타입 글자가 글자까지 같으면 `resync`에 바뀌지 않는다(FR-11. 대소문자나 공백이 다르면 한쪽으로 맞춰진다) | | 확인(같은 글자일 때) |
| 한 컬럼이 FK 둘에 든 것 | `migratedFrom` 항목 둘 | | 확인 |
| 타입이 다른 FK(`varchar(20)` → `varchar(10)`) | 관계, 자식의 `type`이 부모의 것, `physical.types`에 `varchar(20)`, `foreign-key-type` | | 확인 |
| 한 컬럼(`bigint`)이 `bigserial`인 부모와 `bigint`인 부모를 참조 | 관계 둘, 자식이 자기 글자 `bigint`를 지킨다, `foreign-key-type`의 (나). 그 모델의 `resync`는 `validation`으로 거부된다 | | 확인(문구는 규칙) |
| `ALTER TABLE`의 다른 꼴(`DROP COLUMN`, `RENAME TO`, `CHANGE`, `ATTACH PARTITION`) | 동작마다 `unsupported-alter`. 같은 문장의 읽는 동작은 적용한다 | | 확인 |
| `ALTER TABLE … OWNER TO`, `ENGINE=`, `DISABLE KEYS`(조건부 주석 안) | 조용히 건너뛴다 | | 확인 |
| MySQL의 `ALTER TABLE t ADD PRIMARY KEY (id), ADD KEY k (x)`, `MODIFY id bigint NOT NULL AUTO_INCREMENT` | 키 둘, 컬럼의 정의가 통째로 바뀐다(타입 글자 `bigint AUTO_INCREMENT`) | | 확인 |
| 한글·공백·기호가 든 인용된 이름, 예약어인 이름(`"default"`, `` `order` ``) | 물리명은 그대로, ID는 슬러그(한 테이블의 컬럼 `a b`와 `A-B`는 컬럼의 순서로 `a_b`, `a_b_2`. `___`는 `attribute`) | | 확인 |
| Windows 예약 이름의 테이블(`con`) | 엔터티 ID가 `con_2`다. 컬럼 `con`의 속성 ID는 `con`이다(속성은 파일이 아니다) | | 확인 |
| 모르는 타입(`geometry(Point,4326)`, `interval year to month`, `"char"`, 배열) | `type` 없이 날것. 내보내면 글자가 그대로다 | | 확인 |
| PostgreSQL의 `E'\x41'`·`E'\101'`·`E'\u0041'` | 값이 `A`다. 풀지 못하는 꼴(`E'\xEA'`, `E'\u00'`)은 기본값이면 원문 그대로의 식, `COMMENT ON`이면 그 문장이 `unparsed-statement`(`COMMENT ON: an escape that cannot be read`, 자리는 그 리터럴) | | 규칙 |
| 값이 없는 리터럴이나 이어 쓴 리터럴이 든 `SET search_path`(`SET search_path = E'\xEA'`, `= 'a' 'b'`) | 그 문장이 `unparsed-statement`이고 **지금 스키마의 목록은 앞의 것 그대로다** | | 규칙 |
| 이어 쓴 리터럴의 주석(`COMMENT 'a' 'b'`, `IS 'a'⏎'b'`) | 그 문장이 `unparsed-statement`(MySQL도 문법 오류로 본다. PostgreSQL은 줄을 바꿔 이어 쓴 것을 받지만 읽지 않는다) | | 규칙 |
| `COMMENT ON TABLE t IS $$글$$` | 주석이 `글`이다 | | 규칙 |
| NULL을 허용하는 `n integer DEFAULT nextval('sq')`, `OWNED BY`가 없는 것 | 타입은 그대로, 기본값은 식, `sequence-not-imported` 경고 | | 규칙 |
| PK가 아닌 `id serial`, `id int GENERATED ALWAYS AS IDENTITY`, MySQL의 `id int AUTO_INCREMENT UNIQUE` | `nullable: false` | | 규칙(DBMS의 동작은 2장의 9) |
| 읽는 절 뒤의 모르는 토큰(`x int NOT NULL foo`), 닫히지 않은 `DEFAULT CASE …` | 그 문장이 `unparsed-statement`(자리는 `foo`, `CASE`). 타입 글자에 섞이지 않는다 | 가져온 테이블이 남으면 종료 0 | 규칙 |
| MySQL의 `id SERIAL`과 그것을 참조하는 FK | `bigint unsigned AUTO_INCREMENT`, `nullable: false`, 키 `id`. FK가 관계가 된다 | | 규칙(서버의 동작은 2장의 10) |
| MySQL의 `id SERIAL PRIMARY KEY`, 되풀이한 `ALTER TABLE t MODIFY id SERIAL` | 그 컬럼의 키가 하나뿐이다(서버는 UNIQUE 인덱스를 더 만든다). 내보내기가 된다 | | 규칙(서버의 동작은 2장의 10) |
| 끊긴 기본값(`x int DEFAULT 0 IS NOT NULL`, `DEFAULT 1 + NOT NULL`) | 그 문장이 `unparsed-statement`(자리는 `IS`, `+`). `0 IS`라는 식과 `NOT NULL`로 나뉘지 않는다 | 가져온 테이블이 남으면 종료 0 | 규칙(PostgreSQL이 이 글을 거부하는 것은 확인) |
| MySQL의 `FOREIGN KEY idx (a) REFERENCES …` | 이름 없는 관계. `idx`는 버린다 | | 규칙(서버의 동작은 2장의 10) |
| 인코딩이 UTF-8이 아닌 파일 | `importDdl`은 글을 받는다(판단하지 않는다) | 종료 2 | 규칙 |
| 한도보다 큰 글 | `input-too-large` | 종료 1 | 규칙 |
| `ANSI_QUOTES`로 뜬 MySQL 글(`CREATE TABLE "t"`) | `"t"`가 글 리터럴이라 `unparsed-statement` | | 규칙 |

### FR-13 CLI `erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]`

- **인자**: `import` 다음은 `ddl`이다. 그 뒤로 `<file>` 하나, `--dialect` 하나, `--out` 하나, `--no-subject-areas`(없거나 하나)가 어느 순서로든 온다. `--dialect <이름>`·`--dialect=<이름>`, `--out <dir>`·`--out=<dir>` 둘 다 된다. `--dialect`와 `--out` 바로 뒤의 토큰은 `-`로 시작해도 그 값이다. `-`로 시작하는 `<file>`은 `./-x`처럼 준다. 표준 입력은 읽지 않는다.
- **종료 2와 그 한 줄**(stdout은 비어 있고 아무것도 쓰지 않는다). 검사의 차례는 표의 위에서 아래다. 표의 `\|`는 실제로 `|`다.

  | 경우 | stderr |
  | --- | --- |
  | 명령이 없다 | `Usage: erdmaker <validate\|check-naming> <dir> \| erdmaker export ddl <dir> --dialect <mysql\|postgresql> \| erdmaker import ddl <file> --dialect <mysql\|postgresql> --out <dir> [--no-subject-areas]` |
  | 모르는 명령 | `Unknown command: <명령>. ` 뒤에 위의 줄 |
  | `import` 뒤가 없거나 `ddl`이 아니다. `<file>`이 없거나 둘 이상이다. `--dialect`나 `--out`이 없거나 둘 이상이거나 값이 없다(마지막 인자, `--out=`). `--no-subject-areas`가 둘 이상이다. `-`로 시작하는 다른 인자가 있다 | `Usage: erdmaker import ddl <file> --dialect <mysql\|postgresql> --out <dir> [--no-subject-areas]` |
  | 모르는 방언 이름 | `Unknown dialect: <이름>. ` 뒤에 위의 줄 |
  | `<file>`이 없거나 파일이 아니다 | `Not a file: <file>` |
  | `<file>`을 읽지 못했다 | `Cannot read <file>: <이유>`(`validate`의 `describeError`) |
  | `<file>`이 UTF-8이 아니다(`TextDecoder('utf-8', { fatal: true })`가 던진다) | `Cannot read <file>: it is not UTF-8 text` |
  | `<dir>`이 있고 폴더가 아니다 | `Not a folder: <dir>` |
  | `<dir>`이 있고 항목이 하나라도 있다(점으로 시작하는 것 포함) | `Output folder is not empty: <dir>` |
  | 쓰다가 실패했다 | `Cannot write <dir>: <이유>`. 그때까지 쓴 파일이 남을 수 있다(F02 8장의 한계와 같다) |
  | 예기치 못한 오류, 닫힌 출력 | `validate`와 같다(F02 FR-11) |

- **실행**: `<file>`을 바이트로 읽어 UTF-8로 푼다(파일 하나를 읽는 것이라 `node:fs/promises`로 읽는다. 모델 폴더가 아니다). `modelName`은 `path.basename(path.resolve(<dir>))`이고 비면 `model`, `modelId`는 그 슬러그이고 비면 `model`이다. `importDdl(글, 방언, { modelId, modelName, subjectAreas })`를 부른다.
- **stderr**: 문제를 한 줄씩. 자리가 있으면 `<file>:<line>:<column>: <message> [<code>]`, 없으면 `<file>: <message> [<code>]`이고 경고는 메시지 앞에 `warning: `이 붙는다. `<file>`은 준 그대로다. 오류가 있으면 끝에 빈 줄과 `<n> error(s)`(경고는 세지 않는다). 줄은 모두 `oneLine`을 거친다.
- **쓰기**: 오류가 없으면 `createNodeFileSystem(<dir>)`에 `writeModel`로 쓴다(없는 폴더는 만들어진다). 오류가 있으면 폴더도 만들지 않는다.
- **stdout**: 쓴 뒤에 두 줄이다. 오류가 있으면 비어 있다.

  ```
  Imported: <e> entities, <a> attributes, <r> relationships, <s> subject area(s) into <dir>
  Statements: <i> imported, <g> ignored, <u> unsupported, <p> not read
  ```

- **종료 코드**: 0은 모델을 썼음(경고와 읽지 못한 문장은 상관없다. 결정 6). 1은 가져오기 오류가 있어 쓰지 않았음. 2는 위 표.
- 쓴 폴더는 `erdmaker validate <dir>`가 `OK:` 한 줄과 종료 0을 낸다. `<dir>`이 다른 모델 폴더 안이거나 프로젝트에 같은 `id`의 모델이 있는지는 보지 않는다(`validate`가 `P02`, `P01`로 알린다).
- 기준 DDL의 예: `import ddl shop.postgresql.sql --dialect postgresql --out /tmp/x/shop`은 종료 0, stderr가 비어 있고 stdout이 `Imported: 10 entities, 35 attributes, 12 relationships, 1 subject area(s) into /tmp/x/shop`와 `Statements: 68 imported, 0 ignored, 0 unsupported, 0 not read`다(MySQL은 `22 imported`). 파일은 25개다.
- `validate`, `check-naming`, `export ddl`의 인자·출력·종료 코드는 그대로다. 바뀌는 것은 명령이 없거나 모를 때의 한 줄뿐이다(FR-16).

### FR-14 시험 자료와 실제 DB 테스트

- **대체 스키마의 생성기**(결정 38, 백로그 D3·P5): `packages/core/src/testing/ddl-import/synthetic.ts`. `src/testing`은 코어의 빌드에서 빠져 있다. `spikes/`의 어떤 파일도 읽거나 가져오지 않는다. 함수 둘이다: 씨앗과 테이블 수로 방언에 중립인 스키마를 만드는 것, 그것을 방언의 **덤프 꼴** 글로 적는 것. 난수는 그 파일 안의 32비트 정수 산술 PRNG 하나이고 `Math.random`을 쓰지 않는다. 지킬 것의 전부가 **부록 E**다(테이블 363개, FK 400개 이상, 덤프의 문장 모양, 꼭 들어 있어야 하는 모양들).
- **생성기의 고정**: 생성한 글은 커밋하지 않는다. 테스트가 방언마다 글의 SHA-256과 가져온 결과의 `counts`를 상수로 적어 견준다(생성기를 고치면 테스트가 실패하고, 고친 사람이 상수를 바꾼다). 2장의 4의 수는 임시 생성기의 것이라 구현의 생성기와 다르다.
- **덤프 표본**: 기준 DDL을 `postgres:17.11`과 `mysql:8.4.13`에 넣고 뜬 글 둘을 `packages/core/src/ddl-import/fixtures/shop.pg_dump.sql`, `shop.mysqldump.sql`로 커밋한다(내용이 공개 예제에서 왔다). 뜨는 명령을 그 폴더의 `README.md`에 적는다: `pg_dump -U postgres --schema-only <db>`, `mysqldump -uroot -p… --default-character-set=utf8mb4 --no-data <db>`(문자 집합 인자가 없으면 한글 주석이 깨진다. 확인했다). `pg_dump`의 `\restrict` 줄의 글은 뜰 때마다 다르다.
- **비공개 스키마**(백로그 수용 기준 1): `packages/core/src/ddl-import/private.test.ts`. 환경 변수는 셋이고 **셋 다 필수다**: `ERDMAKER_PRIVATE_DDL`(파일 경로), `ERDMAKER_PRIVATE_DDL_DIALECT`(`mysql`이나 `postgresql`), `ERDMAKER_PRIVATE_DDL_TABLES`(그 스키마의 테이블 수. 1 이상의 정수의 글). `ERDMAKER_PRIVATE_DDL`이 없으면 건너뛴다(`pnpm test`의 다른 결과는 그대로다). 그것이 있는데 나머지 둘 가운데 없거나 틀린 것이 있으면 **실패한다**(건너뛰지 않는다). 단언: 오류가 없다, `validateModel`이 통과한다, **`counts.entities`가 `ERDMAKER_PRIVATE_DDL_TABLES`와 같다**(일부만 읽고 통과하는 길이 없다), 내보내기에 오류가 없으면 왕복(FR-11)이 같다. **테스트는 수만 찍는다**: `counts`와 `code`마다의 문제 수. 이름, 경로, 문구를 찍지 않는다. 경로와 파일 이름을 저장소의 어떤 파일에도 적지 않는다. CI에서는 돌지 않는다.
- **실제 DB 테스트**(결정 39): `packages/core/src/testing/ddl-import/*.dbtest.ts`. F06의 `vitest.db.config.ts`, `pnpm test:db`, `docker-compose.test.yml`, CI의 작업 `db`를 그대로 쓴다(바꾸지 않는다). 접속과 데이터베이스 만들기는 F06 FR-13의 것(`packages/core/src/testing/ddl/connect.ts`)을 쓴다. 방언마다:
  1. 대체 스키마의 글을 가져와 내보낸 글을 빈 데이터베이스에 한 번에 넣는다. 오류가 없어야 한다. 카탈로그의 테이블 수, 컬럼 수, PK·UNIQUE·FK 수가 `counts`와 내보내기의 `counts`와 같다.
  2. 손으로 쓴 글 하나를 가져와 내보낸 글을 넣는다. 오류가 없어야 한다. 담는 것: MySQL은 날것이 남는 `text`·`blob` 컬럼과 아는 타입 `json` 컬럼의 `DEFAULT ('x')`·`DEFAULT ('{}')`(결정 14. 앞의 둘은 식으로, `json`은 리터럴로 가져오고 내보낸 글은 셋 다 괄호 안이다. 괄호 없이 내면 서버가 오류 1101로 거부한다), `id SERIAL`인 부모와 그 FK, 그리고 `MODIFY id SERIAL`을 한 번 더 받은 테이블(결정 44. 내보낸 글에 그 컬럼의 UNIQUE가 한 번이고 서버가 받는다), `MATCH SIMPLE ON DELETE CASCADE`인 FK(넣은 뒤 `DELETE_RULE`이 `CASCADE`다), `ON UPDATE CURRENT_TIMESTAMP`, `AUTO_INCREMENT`인 부모와 그 FK. PostgreSQL은 `pg_dump` 모양의 serial(시퀀스 문장 포함), identity, PK가 아닌 `serial`, 컬럼절의 `UNIQUE NULLS NOT DISTINCT`와 `PRIMARY KEY DEFERRABLE`(내보낸 글에서는 옵션이 빠진다). 넣은 뒤 PK가 아닌 serial·identity·`AUTO_INCREMENT` 컬럼이 카탈로그에서 NOT NULL이다.
  3. 덤프 표본을 가져와 내보낸 글을 넣는다(PostgreSQL은 스키마 `public`이 이미 있다). 테이블 10, 컬럼 35, FK 12다.
  4. 대체 스키마의 **원래 글**(스키마 하나 변형. 1과 AC-14가 쓰는 바로 그 글)도 빈 데이터베이스에 그대로 들어간다(생성기가 실행되는 DDL을 낸다는 확인. PostgreSQL은 시퀀스 문장 포함). 그 PostgreSQL 글은 이름을 한정하지 않으므로 `search_path`를 비우는 줄을 적지 않는다(부록 E. 비우면 `no schema has been selected to create in`으로 실패한다. 2장의 10).
- 덤프 도구를 테스트에서 부르지 않는다. DB를 거친 왕복(가져오기 → 내보내기 → DB → 덤프 → 가져오기)은 2장의 3·7에서 손으로 확인한 것이고 자동 테스트가 아니다.

### FR-15 성능과 브라우저

- **일의 양**: 렉서는 글의 길이에 선형이다(같은 글자를 다시 훑지 않는다. 자리의 줄 번호는 줄 시작의 표에서 이분 탐색으로 찾는다). 모델 만들기는 (테이블 + 컬럼 + 키의 컬럼 + FK의 컬럼 + 문제)의 수에 선형이고 정렬이 n log n이다. 찾기는 모두 맵이다: 테이블(스키마와 이름), 테이블의 컬럼, 엔터티 ID, 엔터티의 속성 ID, 테이블마다의 FK 이름(결정 26), 뒷글(FR-07). 컬럼의 묶음(FR-05)은 합집합 찾기다.
- **메모리**: 건너뛰는 문장의 토큰을 쥐고 있지 않는다. 문장 하나를 읽고 분류한 뒤 그 토큰을 버린다. 입력 글 말고 드는 것은 읽은 테이블의 중간 표현과 문제 목록이다.
- **시간 관문**(AC-14. 준비 1회 뒤 5회 중 가장 빠른 것): 대체 스키마(363 테이블)에서 방언마다 `importDdl`이 1,000 ms 미만. 같은 생성기의 2,000 테이블에서 5,000 ms 미만. 대체 스키마 뒤에 `INSERT` 문장을 붙여 16 MiB로 만든 글에서 5,000 ms 미만이고 엔터티 수가 같다. 2장의 값(110 ms, 5,000 테이블 2초, 16 MiB 1.5초)에 CI의 느림을 더한 것이다.
- **브라우저**: `importDdl`은 Node API와 새 의존성을 쓰지 않는다. `packages/core/package.json`의 `dependencies`가 그대로다. 증명은 F02의 브라우저 번들 테스트(`cli/src/bundle.test.ts`)다: Node 내장 모듈을 막은 번들 안에서 `importDdl(기준 DDL, 'postgresql', { modelId: 'shop' })`을 부르고 그 결과를 내보낸 글이 기준 DDL과 같다(AC-15).

### FR-16 앞 스펙·테스트·문서에서 바뀌는 것

- **고칠 테스트**(파일을 읽어 확인했다. 사용법 줄을 적은 파일은 이 셋이 전부다).

  | 파일 | 자리 | 바뀌는 것 |
  | --- | --- | --- |
  | `cli/src/validate.test.ts` | 상수 `COMMANDS_USAGE`(26행)와 그것을 쓰는 "no arguments", "an unknown command" | FR-13의 첫 줄 |
  | `cli/src/check-naming.test.ts` | 상수 `USAGE`(18행)와 그것을 쓰는 두 테스트 | 같다 |
  | `cli/src/export-ddl.test.ts` | 상수 `COMMANDS_USAGE`(28행)와 그것을 쓰는 두 테스트. `USAGE`(27행, `export ddl`의 줄)는 그대로다 | 같다 |
  | `cli/src/core-entry.test.ts` | 공개 이름의 확인 | 새 이름의 테스트를 더한다. 있던 단언은 그대로다 |
  | `cli/src/bundle.test.ts` | 번들 안에서 코어를 부르는 단계 | `importDdl` 단계를 더한다(FR-15). 있던 단언은 그대로다 |

- 그 밖의 F02~F06 테스트는 단언을 바꾸지 않고 통과해야 한다. `vitest.config.ts`, `vitest.db.config.ts`, 루트 `package.json`의 `scripts`와 의존성, `docker-compose.test.yml`, `.github/workflows/ci.yml`은 바뀌지 않는다.
- **형식 변경은 없다.** 스키마 파일 8개, 생성 모듈, 규칙 `R01`~`R12`, 예제 파일, `Issue`의 `rule`, `commandSchemas`의 35종, F06의 `DdlDialect`와 내장 방언이 그대로다.
- **앞 스펙**: F02 FR-11, F05 FR-08, F06 FR-11의 "명령이 없을 때의 사용법 줄"이 FR-13의 것이 된다. F06 7장의 "F07이 기대는 것"과 9장의 2가 이 문서를 가리킨다.
- `docs/format-v0.md`: "엔터티"의 ID 문장에 "DDL 가져오기는 같은 테이블명이 여러 스키마에 있으면 스키마가 적힌 테이블 모두에 스키마 이름을 붙인다(`docs/specs/ddl-import.md`의 FR-04)"를 덧붙인다. `nameSource`에 "가져오기는 주석에서 온 이름에 `comment`, 물리명을 그대로 쓴 이름에 `inferred`를 적는다"를 덧붙인다.
- `CLAUDE.md`: "지금 상태"에 F07(`importDdl`, `cli`의 네 명령). "기술 스택"의 "SQL 파서" 칸을 "코어 안의 자체 파서(의존성 없음. `docs/specs/ddl-import.md`의 결정 1)"로. "명령"에 `erdmaker import ddl`의 인자·출력·종료 코드와 바뀐 사용법 줄, 비공개 스키마 테스트의 환경 변수.
- `docs/planning.md` 5.3절의 "SQL 파서" 행을 같은 내용으로 고친다. `docs/stage1-backlog.md`: F07의 상태 줄, 범위의 "CLI `erdmaker import ddl`."을 FR-13의 꼴로, P5의 "`src/gen.js` 생성기"를 `packages/core/src/testing/ddl-import/synthetic.ts`로.

## 6. 수용 기준

실행은 `pnpm build` 뒤의 `pnpm test`다. AC-12만 실제 DB가 필요하다(`pnpm test:db`). "기준 DDL", "대체 스키마", "덤프 표본"은 위의 뜻이고 "가져온다"는 `importDdl`을 옵션 없이 부르는 것이고, **기준 DDL과 덤프 표본은 언제나 `{ modelId: 'shop' }`을 주어** 가져온다(FR-11).

| # | 요구사항 | 확인 방법 | 통과 조건 |
| --- | --- | --- | --- |
| AC-01 | FR-01, FR-04~FR-09 | `core` 테스트 "기준 DDL 가져오기" | 두 방언에서 `issues`가 `[]`, `counts`가 `{ statements: { imported: 68(MySQL 22), ignored: 0, unsupported: 0, unparsed: 0 }, entities: 10, attributes: 35, primaryKeys: 10, alternateKeys: 3, inversionKeys: 1, relationships: 12, subjectAreas: 1 }`이다. 엔터티 ID, 관계 ID, 키 ID와 `physical.name`의 유무, 관계의 `kind`·`cardinality`·`referentialIntegrity`, 속성의 수들(`nullable: false` 29, `default` 2, `physical.types` 19·18, `migratedFrom` 12, `rolenamed` 3, `nameSource: comment` 35)이 부록 C와 같다. `serializeModel`의 파일이 25개이고 `entities/orders.yaml`과 `layouts/all.json`이 부록 C의 글과 같다. `validateModel`에 문제가 없다. **인자**: FR-01의 표의 행마다 그 `TypeError`와 문구(문자열로 같다)이고, 두 조건을 함께 어기면 위의 행의 문구다(`importDdl(1, 'x')`는 `text is not a string`, `importDdl('', 'x', null)`은 `unknown dialect`). `options`가 얼린 객체여도 되고 호출 뒤에 `toEqual`이다. 모르는 키(`{ dir: 'x' }`)는 무시된다. 한 번 부른 결과의 `model`과 `issues`를 고친 뒤(엔터티를 지우고 문구를 바꾼다) 다시 부른 결과가 처음 결과의 사본과 `toEqual`이다 |
| AC-02 | FR-11 (백로그 2) | `core` 테스트 "왕복" | 기준 DDL 둘, 대체 스키마 둘(스키마 하나짜리와 둘짜리), 덤프 표본 둘, 부록 A의 문법을 한 번씩 쓰는 손으로 쓴 글들에서: 가져오기 → `exportDdl` → 가져오기의 `serializeModel`이 경로와 글까지 같고 둘째 내보내기의 `text`가 첫째와 같다. 기준 DDL은 `{ modelId: 'shop' }`으로 가져와 내보낸 `text`가 기준 파일의 바이트와 같고, 옵션 없이(`imported`) 가져와 내보낸 `text`는 둘째 줄 `-- model: imported`만 다르다 |
| AC-03 | FR-02, FR-03, 부록 A (백로그 3) | `core` 테스트 "렉서와 문장" | 부록 A의 1의 규칙마다 글 하나: 주석 셋(`--`, `#`, `/* */`)과 PostgreSQL의 겹친 주석, MySQL의 `--x`는 주석이 아닌 것, 조건부 주석 안의 `CREATE TABLE`이 읽히는 것, 글 리터럴의 이스케이프(MySQL `'a\'b'`·`'a''b'`·`"q"`, PostgreSQL `'a\b'`가 세 글자(`a`, `\`, `b`)이고 `E'a\nb'`가 세 글자. `COMMENT ON … IS E'\x41\101\u0041'`의 논리명이 `AAA`. `IS E'\xEA'`와 `IS E'\u00'`는 그 문장이 `unparsed-statement`(`COMMENT ON: an escape that cannot be read`)이고 앞뒤 문장은 읽힌다. 기본값 `DEFAULT E'\xEA'`는 식 `E'\xEA'`. `COMMENT ON TABLE t IS $$a'b$$`의 논리명이 `a'b`. `SET search_path = E'\xEA'` 뒤의 `CREATE TABLE`이 앞의 스키마에 만들어지고 그 `SET`이 `unparsed-statement`다. MySQL의 `COMMENT 'a' 'b'`와 PostgreSQL의 `IS 'a'⏎'b'`가 `unparsed-statement`이고 자리가 둘째 리터럴이다), 달러 인용(`$$`, `$tag$`) 안의 `;`, `DELIMITER ;;`와 되돌리기, psql 메타 명령 줄, `COPY … FROM stdin`의 데이터 건너뛰기, 마지막 `;` 없음. 분류 표의 행마다 `counts.statements`의 칸이 맞다. `unparsed-statement`의 자리가 FR-10대로다(닫히지 않은 따옴표는 따옴표가 시작한 줄과 칸, `CREATE TABLE t (a int,, b int)`는 둘째 쉼표). BOM과 CRLF가 든 글에서 `line`·`column`이 FR-01의 세는 법이다 |
| AC-04 | FR-04 | `core` 테스트 "테이블과 이름" | 주석 → `name`과 `nameSource`(주석 없음, 빈 주석, 공백뿐, 물리명과 같은 주석은 `inferred`. 앞뒤 공백이 든 주석은 그대로). PostgreSQL의 `Customer`는 `customer`, `"Customer"`는 그대로. MySQL의 `Customer`는 그대로이고 `customer`의 `ALTER`가 그것을 찾는다. PK 컬럼이 `NOT NULL` 없이도 `nullable: false`다. 엔터티 ID: `crm.member`·`sales.member`가 `crm_member`·`sales_member`, 스키마 없는 `member`가 함께면 `member`. 슬러그가 겹치는 두 테이블은 테이블의 순서로 `A-B`가 `a_b`, `a b`가 `a_b_2`다. `con`이 `con_2`. 한글 테이블명의 로마자. 속성 ID의 겹침과 `attribute`. 같은 컬럼 두 번은 `duplicate-column`이고 첫 것이 남는다. **63자**: 슬러그가 63자로 같은 두 테이블(앞 63자가 같은 70자 이름 둘)이 `<63자>`, `<앞 61자>_2`이고, 한 테이블의 그런 두 컬럼도 같다. 스키마 접두를 붙여 63자를 넘는 바탕은 63자로 잘린다. 만든 ID가 모두 ID 패턴에 맞는다 |
| AC-05 | FR-05, 부록 B | `core` 테스트 "타입" | 부록 B의 표의 행마다 컬럼 하나: `type`과 `physical.types`의 유무·글자가 표와 같다. 타입 글자의 잇기(`numeric(10, 2)`, 주석이 낀 `int /* x */ unsigned`, `bigint NOT NULL AUTO_INCREMENT`). **시간대**: PostgreSQL의 `timestamp(3) with time zone`과 `time(3) with time zone`이 `precision: 3`과 날것(입력의 글자 그대로)을 갖고, 내보낸 글에 그 글자가 그대로 있으며, `timestamp(3) without time zone`은 `type`만이다. **따옴표 안**: `enum('a  b')`의 날것이 공백 둘 그대로이고, 부모 `enum('a  b')`·자식 `enum('a b')`의 FK는 `foreign-key-type` 경고이며 자식이 자기 글자를 지킨다(둘이 같은 글자면 경고가 없다). **이스케이프가 든 따옴표**: MySQL의 `enum('a\'B', 'c')`의 날것이 그대로이고 철자가 `enum('a\'B','c')`다(`B`가 접히지 않고 리터럴이 `\'`에서 끝나지 않는다). 모르는 타입 넷이 `type` 없이 날것이다. **serial 되돌리기**: `pg_dump`의 모양(`NOT NULL`, `OWNED BY`, `SET DEFAULT nextval`) 셋(`smallint`·`integer`·`bigint`)이 serial 계열이 되고 기본값이 없으며 경고가 없다. 조건을 하나씩 어긴 넷은 타입이 그대로이고 기본값이 식이며 `sequence-not-imported` 하나씩이다: NULL을 허용하는 컬럼, `OWNED BY`가 없는 것, `OWNED BY`가 다른 컬럼을 가리키는 것, 시퀀스를 두 컬럼이 쓰는 것(둘 다 경고). `id serial`은 그대로다. **선언의 NOT NULL**: PK가 아닌 `id serial`, `id int GENERATED BY DEFAULT AS IDENTITY`, `ALTER … ADD GENERATED ALWAYS AS IDENTITY`를 받은 컬럼, MySQL의 `id int AUTO_INCREMENT UNIQUE`와 `id serial`이 `nullable: false`이고, `x int GENERATED ALWAYS AS (a * 2) STORED`와 **PostgreSQL의 사용자 타입 `v identity`·`v public.identity`는 아니다**(`type` 없이 날것이 적힌 그대로이고 `nullable`이 없다). **MySQL의 `SERIAL`**: `CREATE TABLE p (id SERIAL, x int)`의 `id`가 `integer`와 날것 `bigint unsigned AUTO_INCREMENT`, `nullable: false`이고 키가 `alternate` 하나(`id`, `physical.name: id`)다. 그 결과가 `id bigint unsigned NOT NULL AUTO_INCREMENT, UNIQUE KEY id (id)`를 가져온 것과 `serializeModel`까지 같다. `c (pid bigint unsigned, FOREIGN KEY (pid) REFERENCES p (id))`가 관계가 되고 `parentKey`가 그 키다(`foreign-key-no-key`가 아니다). 내보낸 글에 `serial`이 없고 `UNIQUE`가 한 번이다. **겹치지 않는다**: `id SERIAL PRIMARY KEY`는 키가 PK 하나, `id SERIAL UNIQUE`는 `alternate` 하나다. `CREATE TABLE t (id SERIAL); ALTER TABLE t MODIFY id SERIAL; ALTER TABLE t MODIFY id SERIAL;`은 키가 `alternate` 하나(`id`)이고 내보내기에 `duplicate-name`이 없다. `CREATE TABLE u (a int, id int, KEY id (a)); ALTER TABLE u MODIFY id SERIAL;`은 `id` 컬럼의 키가 이름 없는 `alternate`(ID `ak`)다. `ALTER TABLE v ADD COLUMN x SERIAL`은 키 `x`다. `MODIFY id SERIAL` 뒤에 `MODIFY id bigint`면 품은 키가 없다. identity의 `ALTER`. **FK의 묶음**: 부모 `bigserial`·자식 `bigint`는 자식도 `physical.types`가 `bigserial`이고 경고가 없다. MySQL 부모 `bigint AUTO_INCREMENT`·자식 `bigint`도 같다. `varchar(20)` → `varchar(10)`은 자식의 `type`이 길이 10, 날것 `varchar(20)`, `foreign-key-type` 하나이고 문구가 FR-10과 문자열로 같다. `integer` → `bigint`도 경고다. 한 컬럼이 `bigserial`인 부모와 `bigint`인 부모를 참조하면 (나)의 문구다. 자식 컬럼에 `AUTO_INCREMENT`가 있으면 `identity-on-foreign-key`이고 글자에서 빠진다. 세 단계를 내려가는 사슬과 서로 참조하는 고리에서 `validateModel`이 통과한다 |
| AC-06 | FR-06 | `core` 테스트 "기본값" | FR-06의 표의 행과 "확인한 예"마다 값이 같다(두 방언). MySQL의 괄호 한 겹 벗기기(`((1))` → `(1)`). `DEFAULT NULL`은 키가 없다. **MySQL의 TEXT 계열**: `text`·`mediumtext`·`blob`·`geometry`와 `longtext CHARACTER SET latin1`인 컬럼(모두 `physical.types.mysql`이 남는다)의 `DEFAULT ('x')`가 식 `'x'`이고 내보낸 글이 `DEFAULT ('x')`다. 날것이 남지 않는 `longtext DEFAULT ('x')`·`json DEFAULT ('x')`는 리터럴 `x`이고 `physical.types`가 없으며 내보낸 글이 `DEFAULT ('x')`다(F06이 아는 타입 `longtext`·`longblob`·`json`의 리터럴에만 괄호를 친다). `varchar(10) DEFAULT 'x'`는 리터럴 `x`이고 내보낸 글이 괄호 없는 `DEFAULT 'x'`다. **`CASE`**: PostgreSQL의 `x integer DEFAULT CASE WHEN TRUE THEN NULL ELSE 0 END NOT NULL`이 식 `CASE WHEN TRUE THEN NULL ELSE 0 END`, 타입 글자 `integer`, `nullable: false`다. `x integer DEFAULT CASE WHEN TRUE THEN 0`(닫히지 않음)과 `x integer DEFAULT 0 NOT NULL foo`(모르는 꼬리)는 그 문장이 `unparsed-statement`이고 자리가 `CASE`와 `foo`다. **끊긴 식**: `x int DEFAULT 0 IS NOT NULL`, `x int DEFAULT 1 + NOT NULL`, `x int DEFAULT NOT NULL`이 `unparsed-statement`이고 자리가 `IS`, `+`, `NOT`이며 앞뒤 문장의 테이블은 남는다. `x boolean DEFAULT (0 IS NOT NULL)`은 식 `(0 IS NOT NULL)`, `x int DEFAULT 1 + 2 NOT NULL`은 식 `1 + 2`와 `nullable: false`다. `numeric(16,0) DEFAULT 9007199254740992`와 MySQL의 `decimal(20,0) DEFAULT '9007199254740992'`가 식이고 `validateModel`이 통과한다(`internal`이 아니다). 가져온 모델을 내보내면 `default-type`이 없다(예의 컬럼 전부를 담은 테이블 하나로) |
| AC-07 | FR-07 | `core` 테스트 "키와 ID" | 키의 종류와 순서(입력이 인덱스, UNIQUE, PK 순이어도 PK, `alternate`, `inversion`). MySQL의 PK 이름이 버려진다. 버리는 인덱스 여섯 이유(식, 접두 길이, `WHERE`, FULLTEXT, SPATIAL, 같은 컬럼 두 번)마다 FR-10의 문구. **FR-07의 옵션 표의 행마다, 그 옵션이 나올 수 있는 자리마다** 글 하나: `INCLUDE`가 `CREATE INDEX`와 `ALTER TABLE … ADD CONSTRAINT … UNIQUE (a) INCLUDE (b)` 둘 다에서 키를 지키고 `option-ignored` 하나, `USING hash`가 `CREATE INDEX`, MySQL의 `KEY k USING HASH (a)`와 `KEY k (a) USING HASH` 셋 모두에서 경고 하나(`USING HASH`)이고 `USING BTREE`는 세 자리 모두 조용하다. `USING INDEX TABLESPACE ts`는 조용하다. `UNIQUE … DEFERRABLE INITIALLY DEFERRED`는 경고 둘이다. **컬럼절**: `a int UNIQUE NULLS NOT DISTINCT`, `b int PRIMARY KEY DEFERRABLE INITIALLY DEFERRED`, `c int UNIQUE USING INDEX TABLESPACE ts`, `d int UNIQUE INCLUDE (a)`의 타입 글자가 모두 `int`(논리 타입만, 날것 없음)이고 키 넷이 생기며 경고가 표대로다(`NULLS NOT DISTINCT` 하나, `DEFERRABLE`과 `INITIALLY DEFERRED`, 없음, `INCLUDE`). 내보낸 글의 그 컬럼 줄에 옵션의 낱말이 없다. **한정이름**: `CREATE INDEX i ON t (a COLLATE pg_catalog."C" pg_catalog.text_pattern_ops)`가 키가 되고 경고가 `COLLATE`와 `an operator class` 둘이다(`index-skipped`가 아니다). 둘째 PK. **MySQL이 만든 인덱스**: `KEY f (a)`와 `CONSTRAINT f FOREIGN KEY (a)`는 인덱스가 없다. 컬럼이 다르면(`KEY f (b)`) 남는다. 그 FK가 관계가 되지 못했으면 남는다. PostgreSQL에서는 남는다. **세 무리**: FR-07의 예 전부. 한 테이블의 `T_pk`(PK)와 이름 없는 UNIQUE와 `PK`라는 이름의 인덱스가 `pk`, `ak`, `pk_2`다. **63자**: 슬러그가 63자로 같은 이름의 인덱스 둘(한 테이블)과 FK 둘(다른 테이블)이 `<63자>`, `<앞 61자>_2`다. 엔터티 ID가 40자인 부모와 자식 사이의 이름 없는 FK 둘이 `<부모>_<자식>`의 앞 63자와 `<앞 61자>_2`다 |
| AC-08 | FR-08 | `core` 테스트 "FK와 관계" | FR-08의 풀기 표의 행마다 그 문제 하나와 관계 없음. 식별·비식별의 판정(FK가 PK에 모두, 일부, 없음). 카디널리티 두 가지. 참조 동작 다섯과 절 없음. `parentKey`. 부모 컬럼을 적지 않은 `REFERENCES p`. **한정되지 않은 부모**(결정 40): PostgreSQL에서 `a.p`와 `b.p`가 있고 `SET search_path = b, a` 뒤의 `CREATE TABLE a.c (pid int REFERENCES p(id))`의 부모가 `b.p`의 엔터티이고, 경로가 `public`뿐이면 `foreign-key-unknown-table`이다(자식의 스키마 `a`를 보지 않는다). MySQL에서 `xa.p`와 `xb.p`가 있고 `USE xb` 뒤의 `CREATE TABLE xa.c (… REFERENCES p (id))`의 부모가 `xa.p`이고, `xa`에 `p`가 없으면 `xb.p`가 있어도 `foreign-key-unknown-table`이다. 컬럼절의 `REFERENCES p DEFERRABLE`은 관계와 `option-ignored`이고 타입 글자에 섞이지 않는다. **MySQL의 인덱스 이름**: `FOREIGN KEY idx (a) REFERENCES p (id)`가 이름 없는 관계이고(`physical.name` 없음, ID가 `<부모>_<자식>`) 키가 생기지 않는다. `CONSTRAINT cn FOREIGN KEY idx2 (a)`의 이름이 `cn`이다. `KEY idx (a)`와 이름 없는 `FOREIGN KEY (a)`가 함께면 그 키가 남는다. **`MATCH`**: 두 방언에서 `MATCH SIMPLE ON DELETE CASCADE ON UPDATE SET NULL`이 `parentDelete: cascade`, `parentUpdate: set-null`이고 경고가 없으며, `MATCH FULL ON DELETE CASCADE`가 `cascade`와 `option-ignored`(`MATCH FULL`) 하나다. 복합 FK의 `migratedFrom` 순서(키의 순서). 한 컬럼이 FK 둘에 든 것. 롤네임의 세 조건(자기 참조, `name`이 다름, `physical.name`만 다름)과 같으면 없는 것. MySQL의 컬럼 절 `REFERENCES`는 관계가 없고 `option-ignored`다. NULL 허용이 섞인 복합 FK의 경고. 버리는 FK 옵션마다 문구 |
| AC-09 | FR-09 (백로그 4, 5) | `core` 테스트 "스키마와 주제영역" | 스키마 둘인 글에서 `schemas`가 두 이름이고 `areaGroups`가 둘이며 이름이 겹치는 테이블의 ID에 스키마가 붙는다. MySQL의 `USE`와 PostgreSQL의 `SET search_path`가 스키마를 정한다. **모든 엔터티가 정확히 영역 하나에 든다**(대체 스키마 둘과 기준 DDL에서, 옵션을 켜든 끄든). FR-09의 `TB_` 예가 그 ID·이름·`order`다. 접두가 2개씩인 글은 영역 `all` 하나다. `subjectAreas: false`는 스키마가 둘이어도 영역 `all` 하나이고 `areaGroups`가 없다. 배치: 영역마다 파일 하나, 노드가 그 영역의 엔터티 전부, 좌표가 FR-09의 식(기준 DDL의 `y`가 40, 240, 480). 영역 ID가 `etc`인 접두의 영역과 "기타"가 함께면 `etc`, `etc_2`다. **63자**: 스키마 둘에서 묶음 ID와 접두를 이은 바탕이 63자를 넘으면 잘리고, 잘려서 같아진 두 영역이 `<63자>`, `<앞 61자>_2`다. 슬러그가 같은 두 스키마 이름(`a-b`, `a_b`)의 묶음이 `a_b`, `a_b_2`다 |
| AC-10 | FR-10, FR-12 | `core` 테스트 "문제와 낯선 입력" | FR-10의 행마다 글 하나가 그 `code`, 심각도, 수, 자리, `message`를 낸다(문자열로 같다). FR-12의 행마다 결과가 표와 같다. 오류면 `model`이 없고 `counts`의 모델 쪽이 0이다. 읽지 못한 문장 1,001개와 테이블 하나인 글에서 `unparsed-statement`가 정확히 1,001개이고 저마다 `line`·`column`이 그 문장의 자리다(마지막 것 포함). **문장 하나만 거부된다**: `CREATE TABLE a (x int); CREATE TABLE b (y int DEFAULT ()); CREATE TABLE "" (z int); CREATE TABLE c (z int);`(PostgreSQL)는 엔터티가 `a`와 `c`이고 `unparsed-statement`가 둘이며 자리가 `)`와 `""`, 문구가 `CREATE TABLE: unexpected ")"`와 `CREATE TABLE: an empty quoted identifier`다. MySQL에서 컬럼 이름이 빈 역따옴표 쌍인 `CREATE TABLE`도 그 문장만 `an empty quoted identifier`다. 문제의 순서가 FR-01대로다. 읽지 못한 `ALTER TABLE`이 앞의 동작을 반쯤 적용하지 않는다. `CREATE TABLE t (a) AS SELECT 1`과 MySQL의 `CREATE TABLE t (b int) SELECT 2 AS a`가 `unsupported-statement`(`CREATE TABLE … AS is not imported`)이고 엔터티가 없다. 임의의 바이트를 글로 만든 입력 1,000개(씨앗을 정한 난수)에 던지지 않고, `model`이 있으면 `validateModel`이 통과한다 |
| AC-11 | FR-13 | `cli` 테스트 "import ddl"(`bin`을 자식 프로세스로) | 기준 DDL을 `--out <임시 폴더>/shop`으로: 종료 0, stderr가 비고 stdout이 FR-13의 두 줄, 쓴 폴더의 파일이 `importDdl(…, { modelId: 'shop', modelName: 'shop' })`의 `serializeModel` 25개와 바이트까지 같고 `validate <dir>`가 종료 0이다. `--dialect=mysql`, `--out=<dir>`, 인자의 다른 순서도 된다. `--no-subject-areas`. 경고가 나는 글: 종료 0, stderr에 `<file>:<line>:<column>: warning: … [<code>]`. 테이블이 없는 글: 종료 1, stdout이 비고 stderr가 `<file>: no table was imported… [no-tables]`, 빈 줄, `1 error(s)`이고 `<dir>`이 생기지 않는다. FR-13의 종료 2 표의 행마다 그 한 줄(없는 파일, 폴더를 준 것, UTF-8이 아닌 바이트 `0xff`, 비어 있지 않은 `<dir>`, 파일인 `<dir>`, 사용법 사례 `import`, `import sql f`, `import ddl`, `import ddl f --dialect mysql`, `import ddl f --out d`, `import ddl f g --dialect mysql --out d`, `import ddl f --dialect mysql --out d --out e`, `import ddl f --dialect mysql --out d --force`, `--dialect oracle`). 비어 있는 있는 폴더에는 쓴다. `validate`·`check-naming`·`export ddl`의 예제 출력과 종료 코드가 전과 같다 |
| AC-12 | FR-14 | `pnpm test:db`(CI의 작업 `db`) | PostgreSQL 17.11과 MySQL 8.4.13에서 FR-14의 1~4가 통과한다. F06의 DB 테스트가 그대로 통과한다 |
| AC-13 | FR-11, 결정 5 | `core` 테스트 "편집기와의 맞음" | 기준 DDL과 대체 스키마의 모델로 `createEditor`를 만들어 모든 관계에 `resync`를 실행하면 거부가 없고 `serializeModel`이 실행 전과 같다. `entity.update`로 정의를 고치고 `writeChanges`로 쓰면 그 엔터티 파일 하나만 바뀐다. `foreign-key-type`이 난 모델(`varchar(20)` → `varchar(10)`)은 `resync` 뒤에 자식의 `physical.types`가 사라진다(경고가 말한 대로다) |
| AC-14 | FR-14, FR-15 | `core` 테스트 "대체 스키마", 시간 테스트 `*.perf.test.ts` | 생성기를 두 번 부른 글이 같고 SHA-256이 상수와 같다. 부록 E의 조건이 모두 참이다. 가져오면 문제가 0개, 엔터티 363, `counts`가 상수와 같고 `validateModel`이 통과한다. 생성기 파일이 `spikes`라는 글을 담지 않는다. **시간**: FR-15의 세 관문. **일의 양**: 테이블 500개와 1,000개의 글에서 걸린 시간의 비가 3 이하다(5회 중 가장 빠른 것끼리) |
| AC-15 | FR-15, FR-16 | `pnpm build && pnpm test && pnpm lint && pnpm validate:format`, 병합 기준과의 `git diff` | 모두 성공이다. `packages/core/package.json`과 `packages/cli/package.json`의 `dependencies`, 루트의 `devDependencies`가 그대로다. 브라우저 번들 테스트가 `importDdl` 단계를 더한 채로 통과한다. FR-16의 테스트 다섯이 표대로 고쳐져 있고 나머지 F02~F06 테스트의 단언이 그대로다. `format/`, `packages/core/src/generated/`, `packages/core/src/validate/`, `packages/core/src/ddl/`(기준 파일 포함)에 차이가 없다. 새 공개 이름이 `@erdmaker/core`에서 가져와진다. FR-16의 문서가 고쳐져 있다 |
| AC-16 | FR-14 (백로그 1) | 환경 변수를 준 `pnpm test`(사람이 한 번) | 환경 변수 셋(`ERDMAKER_PRIVATE_DDL_TABLES=363`)을 준 비공개 스키마에서 `private.test.ts`가 통과한다(엔터티가 정확히 363개). `ERDMAKER_PRIVATE_DDL`만 주면 실패한다. 결과(엔터티 수, `code`마다의 문제 수)를 결정 기록에 수만 적는다. 환경 변수가 없으면 그 테스트는 건너뛴 것으로 나온다 |

## 7. 구현할 때 확인할 것

- 2장의 수와 부록 C의 글은 임시 스크립트의 답이다. 구현으로 다시 확인하고, 다르면 같은 조건을 검사하도록 고친다(조건을 낮추지 않는다).
- **임시 스크립트가 돌리지 않은 규칙**(FR-12의 "규칙" 행 포함): `no-tables`와 `input-too-large`의 오류, 빈 기본값과 빈 인용된 식별자의 거부, `E'…'`의 8진·16진·유니코드 이스케이프, 철자의 정리를 따옴표 밖에만 하고 `)` 뒤의 공백을 두는 것(스크립트는 글 전체에 했고 `)` 뒤의 공백도 없앴다. 그래서 `timestamp(3) without time zone`이 `type`만이 되는 것은 돌려 보지 못했다), FR-07의 옵션 표 가운데 제약의 꼬리에서 읽는 것, 63자를 넘는 ID의 자르기, U+0000과 짝 없는 서로게이트의 거부, `duplicate-column`(스크립트는 `CREATE TABLE` 전체를 읽지 못한 것으로 했다), `index-skipped`의 `it lists a column twice`, 읽지 못한 문장이 중간 표현을 바꾸지 않는 것(스크립트는 `ALTER TABLE`의 동작을 읽는 대로 적용했다), `MODIFY` 끝의 `FIRST`·`AFTER` 떼기, 스키마 없는 단위의 묶음 이름 `스키마 없음`, FR-10의 문구 전체(스크립트는 코드와 자리만 냈다), `counts.statements`의 `unknown-table`·`duplicate-table` 문장을 세는 칸, 문장 단위로 토큰을 버리는 것, CLI 전체, 생성기의 부록 E 조건, `test:db`의 네 단계(손으로 넣어 봤고 테스트로 짜지 않았다. 2는 조각마다 넣어 봤고 가져오기를 거치지는 않았다). 2회차와 3회차 리뷰 뒤에 더한 규칙도 스크립트로 돌리지 않았다(DBMS의 동작만 2장의 9와 10에서 봤다): 방언별 FK 부모 찾기, 선언의 NOT NULL, MySQL `SERIAL`의 바꾸기와 키, 타입 글자의 조각 규칙과 `CASE … END`, 끊긴 기본값의 거부, `SERIAL`이 품은 키를 한 번만 더하는 것, `FOREIGN KEY <idx>`의 이름 버리기, 좁힌 serial 되돌리기와 `sequence-not-imported`, MySQL TEXT 계열의 식 기본값, 컬럼절의 제약 옵션, 한정이름의 콜레이션과 연산자 클래스, 컬럼 목록이 있는 `CREATE TABLE … AS`, 달러 인용의 값, 이어 쓴 리터럴의 거부, 렉서 토큰으로 하는 철자의 정리.
- 부록 B의 "확인" 칸이 **기억**인 것은 문서나 실행으로 확인하지 않았다. 웹의 공식 문서는 보지 않았다.
- 렉서의 낱말 글자(부록 A의 1)는 두 DBMS의 식별자 문법보다 넓다(U+0080 이상을 모두 받는다). 좁히지 않는다: 읽지 못하는 것보다 넓게 읽는 쪽이 낫다.
- F04의 맞추기와의 맞음(AC-13)은 F04의 코드를 바꾸지 않고 지킨다. 맞지 않는 경우를 보면 가져오기의 규칙을 고치고 보고한다.
- 비공개 스키마(AC-16)는 스펙을 쓸 때 돌리지 못했다. 처음 돌릴 때 나오는 `unparsed-statement`의 종류가 부록 A를 넓힐 근거다. 넓힐 때는 표본을 공개할 수 있는 꼴로 줄여 테스트에 더한다.
- 스펙의 모순을 보면 구현을 멈추고 보고한다(결정 기록 D-00).

## 8. 알려진 한계

- **가져오기는 한 번 하는 일이다.** 있는 모델에 합치지 못한다. 가져온 뒤 고친 것은 다시 가져오면 사라진다(FR-11).
- **읽지 못한 문장이 있어도 종료 0이다**(결정 6). 닫히지 않은 따옴표 하나가 그 뒤의 글 전부를 읽지 못하게 한다. stdout의 둘째 줄과 stderr를 봐야 한다.
- **주석 전체가 논리명이다.** 설명을 길게 적은 주석(`고객번호 (FK: customer)`)도 통째로 `name`이 된다. 나누지 않는다(결정 15, 9장).
- **형식에 자리가 없는 것은 타입 글자에 실린다.** 자동 증가, `ON UPDATE`, 문자 집합, 생성 컬럼. 그 컬럼은 `physical.types`가 그 방언에만 있어 다른 방언으로 내보내면 논리 타입으로 나가고 그것들을 잃는다. `type`이 없는 컬럼(열거형, 배열, 사용자 정의 타입)은 다른 방언에서 F06의 `no-type` 오류다.
- **가져온 모델이 언제나 내보내지는 것은 아니다.** F06이 거부하는 경우(확인하지 않은 것은 "규칙"): 이름 없는 제약의 만든 이름이 방언의 한도를 넘는다(`<자식 테이블명>_<부모>_<자식>`. PostgreSQL 63바이트). `NOT NULL` 컬럼의 `SET NULL`(PostgreSQL은 그 DDL을 받는다. 기억). MySQL의 `SET DEFAULT`. MySQL에서 FK와 이름이 같고 컬럼이 다른 인덱스. 그때는 왕복할 글이 없다(결정 33).
- **identity 컬럼을 참조하는 FK는 경고가 난다**(`foreign-key-type`). F06의 `foreignKeyType`이 `GENERATED … AS IDENTITY`를 떼지 않기 때문이다(F06 8장). 내보낸 DDL은 맞지만(자식이 자기 글자를 지킨다) 관계를 고쳐 맞추기가 돌면 자식 컬럼이 identity가 된다.
- **한 컬럼이 타입 글자가 다른 두 부모를 참조하면 그 관계들을 고칠 수 없다**(`foreign-key-type`의 (나)). F04가 한 속성에 두 값을 줄 수 없어 거부한다. F04의 거부 문구가 말하는 대로 한쪽에 롤네임을 주면 풀린다(F04 부록 B의 갈린 묶음).
- **컬럼 정의에 모르는 속성이 있으면 그 문장을 통째로 읽지 못한다**(결정 45). 읽는 절 뒤에 부록 A의 속성 낱말이 아닌 것이 오면(새 버전의 컬럼 속성, 확장의 문법) 그 `CREATE TABLE` 전체가 `unparsed-statement`다. 틀린 타입 글자를 조용히 만드는 것보다 낫다고 봤다. 이름 바로 뒤의 타입 자체는 모르는 것도 받는다.
- **MySQL의 `FOREIGN KEY <idx>`가 준 인덱스 이름과 `SERIAL`이라는 철자를 잃는다.** 앞의 것은 서버가 FK를 받치려고 만드는 인덱스의 이름이고(내보낸 글에서는 서버가 FK 이름으로 만든다), 뒤의 것은 같은 뜻의 `bigint unsigned AUTO_INCREMENT`와 UNIQUE 키가 된다. 서버가 `SERIAL PRIMARY KEY`나 되풀이한 `MODIFY … SERIAL`에 더 만드는 겹친 UNIQUE 인덱스(`id`, `id_2`, …)는 옮기지 않는다: 그 컬럼의 키는 하나다. `mysqldump`로 뜬 글에는 그 인덱스들이 `UNIQUE KEY`로 적혀 있어 그대로 키가 된다.
- **없는 것은 만들지 않는다.** 덤프에 없는 테이블을 가리키는 FK는 관계가 되지 않는다(`linked` 엔터티를 지어내지 않는다). 유일 키가 아닌 컬럼을 참조하는 MySQL의 FK도 같다.
- **서브타입, 다대다, 논리 전용 객체는 돌아오지 않는다.** 예제를 내보내 다시 가져오면 서브타입이 식별 관계 둘, 다대다의 연관 엔터티가 보통 엔터티, `total_amt`(논리 전용)가 없는 모델이 된다. 도메인과 용어도 없다(타입이 속성마다 적힌다). 엔터티 ID는 테이블명에서 오므로 `order`가 아니라 `orders`다.
- **파티션은 테이블이다.** `pg_dump`는 파티션을 보통 `CREATE TABLE`과 `ATTACH PARTITION`으로 적는다. 파티션마다 엔터티가 되고 `ATTACH`는 `unsupported-alter`다. `INHERITS`의 물려받은 컬럼은 없다(`option-ignored`).
- **접두 묶기는 글자만 본다.** `ORDERS`와 `ORDER_ITEM`은 다른 접두다. `_`가 없는 이름(`orderItem`)은 접두가 이름 전체다. 접두가 없는 큰 스키마는 영역 하나에 모두 든다.
- **실제 DB를 거치면 달라지는 것**(2장의 7): PostgreSQL이 스키마 없는 테이블에 `public`을 붙인다. 적어 넣은 `NO ACTION`이 덤프에 없다. MySQL의 `mysql` 명령줄 클라이언트와 `mysqldump`는 문자 집합 인자가 없으면 한글을 깨뜨린다.
- **서버 설정의 전제**(FR-02): `ANSI_QUOTES`인 MySQL의 글과 `standard_conforming_strings`를 끈 PostgreSQL의 글은 잘못 읽힌다. MySQL의 `lower_case_table_names`와 상관없이 테이블명을 대소문자 가리지 않고 견준다.
- **마이그레이션 이력을 재생하지 않는다.** `DROP COLUMN`, `RENAME`, `CHANGE`, `DROP INDEX`가 든 글은 경고와 함께 그 동작 없이 읽힌다.
- **`importDdl`은 글 전체를 메모리에 받는다.** 한도는 67,108,864 코드 단위다.
- **문제의 수에 한도가 없다**(결정 10). SQL이 아닌 큰 파일(짧은 문장이 수백만 개)을 주면 `issues`가 문장 수만큼 커지고 CLI가 그만큼 찍는다. 메모리가 모자라면 실행 환경이 멈춘다(`importDdl`이 막지 않는다). 20만 개까지는 돌려 봤다(0.3초).
- **시퀀스를 가져오지 않는다.** `pg_dump` 모양이 아닌 `nextval` 기본값(NULL 허용, `OWNED BY` 없음, 여러 컬럼이 함께 쓰는 시퀀스)은 식으로 남고 경고가 난다. 내보낸 글은 그 시퀀스가 이미 있는 DB에서만 실행된다. serial로 되돌린 컬럼의 시퀀스는 이름과 옵션(`START`, `INCREMENT`)을 잃는다.
- **이어 쓴 리터럴을 읽지 않는다.** PostgreSQL이 받는 `'a'⏎'b'`도 그 문장을 읽지 못한 것으로 한다.
- **캐스트가 붙은 글 기본값의 캐스트를 버린다**(`'x'::character varying` → `x`). 캐스트의 타입이 컬럼의 타입과 다른 드문 글(`varchar` 컬럼의 `'5'::integer`)에서 뜻이 달라질 수 있다.

## 9. 열린 질문

범위 밖이라 넣지 않았다. 답이 필요하면 따로 정한다.

1. **있는 모델에 다시 가져오기**(DB가 바뀐 뒤의 변경분 반영). ID가 테이블명에서 오므로 짝짓기의 바탕은 있다.
2. **`CHECK`와 열거형에서 `validValues` 만들기**(F06 9장의 2와 짝이다).
3. **주석을 이름과 정의로 가르는 규칙**(첫 줄, 구분 글자)과 그것을 고르는 인자.
4. **F06의 `foreignKeyType`이 identity를 떼게 하는 것**(F06 부록 B의 표에 행을 더한다). 그러면 8장의 identity 경고가 없어진다.
5. **읽지 못한 문장이 있으면 실패하는 `--strict`**, 표준 입력 읽기, 있는 폴더에 덮어쓰는 인자, `--id`·`--name`.
6. **묶음의 최소 크기(3)와 접두 규칙을 바꾸는 인자**, 관계로 묶는 초안, 영역에 이웃 엔터티(FK의 부모)를 함께 넣는 것.
7. **덤프에 없는 부모를 `linked` 스키마의 엔터티로 만드는 것.**
8. **가져오면서 사전 초안(도메인, 용어) 만들기.** 같은 타입과 이름 꼬리(`_NO`, `_CD`)에서.
9. **가져오기용 방언 인터페이스**(세 번째 DBMS). 렉서 규칙과 타입 표가 방언 객체로 나가야 한다.
10. **UTF-8이 아닌 입력**(EUC-KR 덤프)과 `ANSI_QUOTES`.
