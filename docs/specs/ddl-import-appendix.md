# F07 `ddl-import` 스펙의 부록

[ddl-import.md](./ddl-import.md)의 일부다. 규범이고, 본문과 어긋나면 구현을 멈추고 보고한다. "실행"은 2026-11-30에 본문 2장의 임시 스크립트나 PostgreSQL 17.11·MySQL 8.4.13 컨테이너로 돌려 본 것, "규칙"은 돌려 보지 않고 정한 것, "기억"은 문서도 실행도 거치지 않은 것이다. 공식 문서의 쪽은 보지 않았다. 분석 뒤에 고친 곳은 본문의 결정 47~58과 2장의 11이 가리킨다.

## 부록 A. 읽는 글

### 1. 렉서

**공통**

- **공백 글자**는 여섯이다: U+0020, U+0009, U+000A, U+000D, U+000C, U+000B.
- **낱말**: 첫 글자가 `A`~`Z`, `a`~`z`, `_`, U+0080 이상이고, 이어서 그 글자들과 `0`~`9`, `$`. 낱말을 견줄 때(키워드)는 ASCII 대소문자를 가리지 않는다. 인용된 식별자와 글 리터럴은 키워드가 아니다.
- **수**: `<숫자들>[.<숫자들>][e|E[+|-]<숫자들>]` 또는 `.<숫자들>[…]`. 수 바로 뒤에 낱말 글자가 붙어 있으면 통째로 낱말 하나다(`0x1F`, `2fa_code`).
- **기호**: 그 밖의 글자 하나. `::`만 두 글자가 한 토큰이다.
- 토큰마다 입력에서의 시작과 끝을 든다. 글자를 잇는 법(본문 FR-05)과 자리(본문 FR-01)가 이것을 쓴다.

|                     | `postgresql`                                                                                                                                                                                        | `mysql`                                                                                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 줄 주석             | `--`부터 줄 끝                                                                                                                                                                                      | `--` 뒤가 공백 글자·U+0020 미만의 글자·글의 끝일 때 줄 끝까지(`--x`는 주석이 아니다). `#`부터 줄 끝                                                                                                           |
| 묶음 주석           | `/* … */`. 겹친다(`/* a /* b */ c */`가 하나)                                                                                                                                                       | `/* … */`. 겹치지 않는다                                                                                                                                                                                      |
| 조건부 주석         | 없다                                                                                                                                                                                                | `/*!`와 `/*M!` 뒤에 숫자들이 이어진 것까지가 공백이고, 그 안의 글은 보통 글처럼 읽는다. 짝이 되는 `*/`가 공백이다(열린 조건부 주석이 있을 때의 `*/`). 문장의 끝 글자 뒤에서 닫혀도 된다(`/*!40101 SET … */;`) |
| 글 리터럴           | `'…'`. 안의 `''`는 `'`. `\`는 글자다                                                                                                                                                                | `'…'`와 `"…"`. 안의 같은 따옴표 둘은 하나. `\`는 이스케이프: `\0`(U+0000), `\b`, `\n`, `\r`, `\t`, `\Z`(U+001A), `\%`와 `\_`는 두 글자 그대로, 그 밖의 `\x`는 `x`                                             |
| 이스케이프 리터럴   | 낱말 `E`나 `e` 바로 뒤에 `'`가 붙은 것. 아래 "이스케이프 리터럴의 값"대로 푼다. `''`와 `\'`는 `'`                                                                                                   | 없다                                                                                                                                                                                                          |
| 달러 인용           | `$<꼬리표>$ … $<꼬리표>$`. 꼬리표는 빈 글이거나 `$` 없는 낱말. **글 리터럴 토큰 하나**이고 값은 두 꼬리표 사이의 글 그대로다(이스케이프가 없다). 건너뛰는 문장(함수 본문) 안에서는 값을 쓰지 않는다 | 없다                                                                                                                                                                                                          |
| 인용된 식별자       | `"…"`. 안의 `""`는 `"`                                                                                                                                                                              | `` `…` ``. 안의 ` `` `는 `` ` ``                                                                                                                                                                              |
| 그 밖의 접두 리터럴 | `U&'…'`, `B'…'`, `X'…'`는 낱말(과 기호)과 글 리터럴이 붙은 토큰들이다. 리터럴 하나가 아니므로 기본값에서는 식이 되고 `COMMENT ON`에서는 읽지 못한 문장이다                                          | `_utf8mb4'x'`, `N'x'`, `b'0'`도 같다(기본값은 식)                                                                                                                                                             |
| 문장의 끝           | `;`                                                                                                                                                                                                 | 끝 글자(처음에는 `;`). 문장의 첫 토큰이 낱말 `DELIMITER`이면 그 줄의 나머지에서 앞뒤 공백을 뗀 글이 새 끝 글자다(비었으면 그대로). 그 줄이 문장 하나다                                                        |
| 줄 하나짜리 문장    | 문장의 첫 토큰 자리의 `\`부터 줄 끝까지(psql 메타 명령)                                                                                                                                             | `DELIMITER` 줄                                                                                                                                                                                                |
| 데이터 줄           | 첫 낱말이 `COPY`이고 끝의 두 낱말이 `FROM stdin`인 문장의 `;` 뒤부터, `\.`뿐인 줄까지(그 줄 포함. 없으면 글의 끝까지) 건너뛴다                                                                      | 없다                                                                                                                                                                                                          |

**이스케이프 리터럴의 값**(PostgreSQL의 `E'…'`). **`\` 바로 뒤의 글자 하나로 행을 고른다**(`b`·`f`·`n`·`r`·`t`, `0`~`7`, `x`, `u`, `U`, 그 밖). 고른 행의 조건을 지키지 못하면 다른 행으로 넘어가지 않고 그 리터럴이 **풀지 못한 리터럴**이다: `\x` 뒤에 16진 숫자가 없는 것과 `\u00`(숫자가 모자람)은 "그 밖의 글자"로 풀리지 않는다. `8`과 `9`는 8진 숫자가 아니라 "그 밖의 글자"다(`\8`은 `8`).

| `\` 뒤                                       | 값                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------- |
| `b`, `f`, `n`, `r`, `t`                      | U+0008, U+000C, U+000A, U+000D, U+0009                                             |
| 8진 숫자 1~3개(`0`~`7`. 가장 길게)           | 그 값의 글자. 값이 1~127일 때만                                                    |
| `x`와 16진 숫자 1~2개(가장 길게)             | 그 값의 글자. 값이 1~127일 때만                                                    |
| `u`와 16진 숫자 정확히 4개, `U`와 정확히 8개 | 그 코드 포인트. 0이 아니고 서로게이트(U+D800~U+DFFF)가 아니며 U+10FFFF 이하일 때만 |
| 그 밖의 글자 하나                            | 그 글자(`\\`는 `\`, `\'`는 `'`)                                                    |

위에서 "일 때만"을 어긴 것(`\0`, `\x80` 이상, `\377`, 숫자가 모자란 `\u00`, `\x` 뒤에 16진 숫자가 없는 것, 서로게이트)이 하나라도 있으면 그 리터럴은 **풀지 못한 리터럴**이다. 128 이상의 8진·16진 값은 서버 인코딩의 바이트라 글자 하나로 옮길 수 없다. 풀지 못한 리터럴은 토큰으로는 글 리터럴이지만 값이 없다: 기본값에서는 원문 그대로의 식이 되고(본문 FR-06의 4), `COMMENT ON`에서는 그 문장이 `unparsed-statement`(`an escape that cannot be read`, 자리는 그 리터럴)다. `E'\x41'`, `E'\101'`, `E'\u0041'`, `E'\U00000041'`은 모두 `A`다.

"실행": 렉서 표의 행마다 본문 2장의 덤프나 손으로 쓴 글로 돌렸다. `/*M!`, `\Z`·`\%`, 겹친 주석, `--x`, 이스케이프 리터럴의 8진·16진·유니코드 꼴(임시 스크립트는 `\n`·`\t`·`\r`·`\b`·`\f`만 풀었다), 빈 인용된 식별자의 거부는 규칙이다.

**빈 인용된 식별자**(`""`, ` `` `)는 토큰이 되지만 이름으로 받지 않는다: 읽는 문장의 문법이 이름을 바라는 자리에서 만나면 그 문장이 `unparsed-statement`(`an empty quoted identifier`, 자리는 그 토큰)다.

### 2. 문장의 분류

문장의 첫 낱말들로 정한다. 위에서부터 보고 처음 맞는 행이다. `[OR REPLACE]`는 `CREATE` 바로 뒤에서 건너뛴다. 표의 **`TABLE` + 이름**은 `TABLE` 뒤의 `[IF NOT EXISTS]`를 건너뛴 다음의 한정이름(3의 이름 문법: 이름을 `.`으로 이은 것 셋까지. `public."ADDRESS"`)이고, "이름 뒤"는 그 한정이름 바로 다음 토큰이다. 그 자리에서 한정이름을 읽을 수 없으면(`CREATE TABLE;`, `CREATE TABLE (a int)`) 그 문장은 **읽는 문장**이고 문법이 거부한다(`unparsed-statement`. 자리는 이름이 있어야 할 토큰, 문장이 끝났으면 마지막 토큰과 `unexpected end of statement`). **이름을 기억한다**가 붙은 행은 본문 FR-03의 "가져오지 않은 이름"에 그 이름을 적어 둔다(결정 51): 그 행의 이름 자리에서 한정이름을 읽을 수 있을 때만이다. `CREATE TABLE`의 이름을 읽지 못하면 바로 앞의 규칙(읽는 문장이고 문법이 거부한다)이 먼저다. 그 밖의 이름을 기억하는 행(`CREATE VIEW` 등)은 이름을 읽지 못해도 분류가 그대로이고 기억만 하지 않는다.

| 첫 낱말들                                                                                                                                                                                                                                                                                   | 분류                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (PostgreSQL) psql 메타 명령 줄. (MySQL) `DELIMITER` 줄                                                                                                                                                                                                                                      | 조용히                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `CREATE` + `TEMPORARY`·`TEMP`(앞의 `GLOBAL`·`LOCAL`은 건너뛴다)                                                                                                                                                                                                                             | 알림. 표시 `CREATE TEMPORARY TABLE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `CREATE` + [`GLOBAL`·`LOCAL`·`UNLOGGED`] + `TABLE` + 이름 + `( … )`이고, 그 닫는 괄호 뒤의 괄호 깊이 0에 낱말 `AS`가 있거나 (MySQL) 낱말 `SELECT`가 있다                                                                                                                                    | 알림. 표시 `CREATE TABLE … AS`(컬럼 목록이 있는 CTAS. 컬럼을 읽지 않는다). 이름을 기억한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `CREATE` + [`GLOBAL`·`LOCAL`·`UNLOGGED`] + `TABLE`                                                                                                                                                                                                                                          | 이름 뒤가 `(`이면 **읽는다**. 단, (MySQL) 그 `(` 바로 다음 토큰이 낱말 `LIKE`이면 알림이고 표시가 `CREATE TABLE … LIKE`다(`CREATE TABLE t2 (LIKE t1)`. 결정 55. PostgreSQL의 괄호 안 `LIKE`는 3의 요소다). 이름 뒤가 `(`가 아니면 알림: 뒤의 낱말이 `PARTITION`이면 표시 `CREATE TABLE … PARTITION OF`, `LIKE`이면 `CREATE TABLE … LIKE`, `AS`이면 `CREATE TABLE … AS`, 그 밖에는(문장이 이름에서 끝난 것 포함) `CREATE TABLE without a column list`. 알림인 것은 모두 이름을 기억한다                                                                                                                |
| `CREATE` + [`UNIQUE`] + [(MySQL) `FULLTEXT`·`SPATIAL`] + `INDEX`                                                                                                                                                                                                                            | **읽는다**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `CREATE` + `SCHEMA`, `DATABASE`, `SEQUENCE`, `EXTENSION`, `ROLE`, `USER`, `TABLESPACE`, `COLLATION`, `PUBLICATION`, `SUBSCRIPTION`, `SERVER`, `LANGUAGE`, `STATISTICS`, `OPERATOR`, `CAST`, `CONVERSION`, `ACCESS`, `TEXT`, `LOGFILE`                                                       | 조용히                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 그 밖의 `CREATE`                                                                                                                                                                                                                                                                            | 알림. 표시는 `CREATE <다음 낱말을 대문자로>`(`CREATE VIEW`, `CREATE TRIGGER`, `CREATE FUNCTION`, `CREATE PROCEDURE`, `CREATE TYPE`, `CREATE DOMAIN`, `CREATE DEFINER`, `CREATE ALGORITHM`), 다음 토큰이 낱말이 아니면 `CREATE`. 다음 낱말이 `MATERIALIZED`·`FOREIGN`·`RECURSIVE`이고 그 뒤의 토큰도 낱말이면 그것까지 적는다(`CREATE MATERIALIZED VIEW`, `CREATE FOREIGN TABLE`, `CREATE RECURSIVE VIEW`. 결정 57). **(PostgreSQL) 이름을 기억한다**: `CREATE [RECURSIVE] VIEW`, `CREATE MATERIALIZED VIEW [IF NOT EXISTS]`, `CREATE TYPE`, `CREATE FOREIGN TABLE [IF NOT EXISTS]` 바로 뒤의 한정이름 |
| `ALTER TABLE`                                                                                                                                                                                                                                                                               | 아래 "동작"의 표. 조용히 건너뛰는 동작뿐이면 조용히, 아니면 **읽는다**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| (PostgreSQL) `ALTER SEQUENCE` + [`IF EXISTS`] + 한정이름 + `OWNED BY`                                                                                                                                                                                                                       | **읽는다**(3의 `alter-sequence`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 그 밖의 `ALTER`                                                                                                                                                                                                                                                                             | 조용히                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `DROP TABLE`                                                                                                                                                                                                                                                                                | **읽는다**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `DROP INDEX`                                                                                                                                                                                                                                                                                | 알림. 표시 `DROP INDEX`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 그 밖의 `DROP`                                                                                                                                                                                                                                                                              | 조용히                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| (PostgreSQL) `COMMENT ON TABLE`, `COMMENT ON COLUMN`                                                                                                                                                                                                                                        | **읽는다**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| (PostgreSQL) 그 밖의 `COMMENT ON`                                                                                                                                                                                                                                                           | 조용히                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| (MySQL) `USE`                                                                                                                                                                                                                                                                               | **읽는다**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| (PostgreSQL) `SET search_path`(둘째 토큰이 그 낱말)                                                                                                                                                                                                                                         | **읽는다**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `SET`, `SELECT`, `BEGIN`, `START`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`, `LOCK`, `UNLOCK`, `GRANT`, `REVOKE`, `INSERT`, `UPDATE`, `DELETE`, `REPLACE`, `TRUNCATE`, `COPY`, `ANALYZE`, `VACUUM`, `REINDEX`, `CLUSTER`, `REFRESH`, `RESET`, `SHOW`, `CALL`, `DO`, `FLUSH`, `SECURITY` | 조용히                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 그 밖(첫 토큰이 낱말이 아닌 것 포함)                                                                                                                                                                                                                                                        | 읽지 못했다(`statement: not a statement the import reads`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

조용히 건너뛰는 문장과 알리는 문장은 첫 낱말들(과 "이름을 기억한다"의 한정이름)만 보고 나머지를 읽지 않는다(문법을 검사하지 않는다. 쓸 수 없는 글자와 빈 인용된 식별자도 보지 않는다: 본문 FR-02).

**`ALTER TABLE [IF EXISTS] [ONLY] <이름> [*] <동작>[, <동작>…]`의 동작**. 괄호 깊이 0의 쉼표로 나눈다. 동작을 모두 읽은 뒤에 적용한다(하나라도 문법에 맞지 않으면 문장 전체가 읽지 못한 것이다). 조용히 건너뛰는 동작이 아닌 동작이 하나라도 있는데 테이블이 없으면 `unknown-table` 하나로 끝난다.

| 동작의 첫 낱말들                                                                                                                                                                              | 하는 일                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ADD` + [`CONSTRAINT` …] `PRIMARY KEY`·`UNIQUE`·`FOREIGN KEY`·`CHECK`·`EXCLUDE`                                                                                                               | 테이블 제약(3). `CHECK`·`EXCLUDE`는 `constraint-ignored`. `EXCLUDE`는 PostgreSQL에서 다음 토큰이 `USING`이나 `(`일 때만 제약이다(결정 49. 아니면 아래의 컬럼 더하기다: `ADD exclude int`)                                                                                                                                                                                                                    |
| (MySQL) `ADD` + [`UNIQUE`·`FULLTEXT`·`SPATIAL`] `KEY`·`INDEX`                                                                                                                                 | 키(3)                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ADD PARTITION`                                                                                                                                                                               | `unsupported-alter`                                                                                                                                                                                                                                                                                                                                                                                          |
| 그 밖의 `ADD [COLUMN] [IF NOT EXISTS]`                                                                                                                                                        | 컬럼 정의(3)를 컬럼 목록 **끝에** 붙인다. MySQL에서 끝의 `FIRST`나 `AFTER <컬럼>`은 떼고 `option-ignored`다                                                                                                                                                                                                                                                                                                  |
| (MySQL) `MODIFY [COLUMN]`                                                                                                                                                                     | 컬럼 정의(3)로 그 이름의 컬럼을 **통째로 바꾼다**(자리와 처음 적힌 이름은 그대로, 타입 글자·NULL 여부·기본값·주석은 새 정의의 것). 컬럼 절의 `PRIMARY KEY`·`UNIQUE`는 키를 더한다(`MODIFY`를 되풀이하면 그때마다 더한다. 둘째 PK는 `duplicate-primary-key`). `SERIAL`이 품은 키는 여기서 더하지 않고 글이 끝난 뒤에 한 번 본다(본문 FR-05). 끝의 `FIRST`·`AFTER`는 위와 같다. 컬럼이 없으면 `unknown-column` |
| `ALTER [COLUMN] <c>` + `SET DEFAULT <식>`, `DROP DEFAULT`, `SET NOT NULL`, `DROP NOT NULL`                                                                                                    | 그 컬럼의 기본값과 NULL 여부를 고친다                                                                                                                                                                                                                                                                                                                                                                        |
| (PostgreSQL) `ALTER [COLUMN] <c> ADD GENERATED … AS IDENTITY [( … )]`                                                                                                                         | 본문 FR-05                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ALTER [COLUMN] <c>` + `SET STATISTICS`·`SET STORAGE`·`SET COMPRESSION`·`SET (`·`RESET (`                                                                                                     | 조용히                                                                                                                                                                                                                                                                                                                                                                                                       |
| 그 밖의 `ALTER [COLUMN] <c>`(`TYPE`, `SET DATA TYPE`, `DROP IDENTITY` 등)                                                                                                                     | `unsupported-alter`                                                                                                                                                                                                                                                                                                                                                                                          |
| `OWNER`, `ENABLE`, `DISABLE`, `CLUSTER`, `REPLICA`, `FORCE`, `NO`, `VALIDATE`, `RESET`, `AUTO_INCREMENT`, `ENGINE`, `DEFAULT`, `CONVERT`, `ROW_FORMAT`, `SET`(`SET SCHEMA`는 아니다), 빈 동작 | 조용히                                                                                                                                                                                                                                                                                                                                                                                                       |
| 그 밖(`DROP …`, `RENAME …`, `CHANGE …`, `ATTACH PARTITION`, `SET SCHEMA`, `INHERIT` 등)                                                                                                       | `unsupported-alter`                                                                                                                                                                                                                                                                                                                                                                                          |

### 3. 읽는 문장의 문법

`[x]`는 없어도 되는 것, `{x}`는 0번 이상, `(pg)`·`(my)`는 그 방언에서만이다. 이름은 낱말이나 인용된 식별자이고, 한정된 이름은 `.`으로 이은 것 셋까지다(마지막이 테이블, 그 앞이 스키마, 셋이면 맨 앞은 버린다). **컬럼까지 적는 자리**(`comment-on`의 `COLUMN`, `alter-sequence`의 `OWNED BY`)는 이름을 `.`으로 이은 것 **둘에서 넷까지**를 한꺼번에 읽어 마지막 조각을 컬럼, 그 앞의 하나에서 셋을 한정이름으로 삼는다(`t.id`, `public.t.id`, `db.public.t.id`. 조각이 하나뿐이거나 다섯 이상이면 문법에 맞지 않는다). 문법이 받지 못한 첫 토큰이 `unparsed-statement`의 자리다.

```
create-table  := CREATE … TABLE [IF NOT EXISTS] 한정이름 "(" 요소 {"," 요소} ")" 테이블옵션
요소          := 테이블제약 | (pg) LIKE …            ← option-ignored(LIKE), 요소를 버린다
              | 컬럼
컬럼          := 이름 {타입토큰 | 생성절 | 값속성 | 컬럼절}
생성절        := GENERATED ( (pg) (ALWAYS | BY DEFAULT) AS IDENTITY ["(" … ")"]
                           | ALWAYS AS "(" … ")" [STORED | VIRTUAL] )      ← 전체가 타입토큰(결정 47)
값속성        := (STORAGE | (pg) COMPRESSION | (my) COLUMN_FORMAT) 토큰          ← 둘 다 타입토큰(결정 47)
테이블제약    := [CONSTRAINT [이름]] ( PRIMARY KEY [(my) USING 낱말] "(" 키요소들 ")"
                                   | UNIQUE [(my) KEY|INDEX] [(my) 이름] [(pg) NULLS [NOT] DISTINCT] [USING 낱말] "(" 키요소들 ")"
                                   | FOREIGN KEY [(my) 이름] "(" 이름들 ")" 참조
                                   | CHECK "(" … ")" | (pg) EXCLUDE (USING | "(") … ) 꼬리
              | (my) (KEY|INDEX) [이름] [USING 낱말] "(" 키요소들 ")" 꼬리
              | (my) (FULLTEXT|SPATIAL) [KEY|INDEX] [이름] "(" 키요소들 ")" 꼬리
참조          := REFERENCES 한정이름 ["(" 이름들 ")"]
                 { MATCH 낱말 | ON (DELETE|UPDATE) 동작 | [NOT] DEFERRABLE | INITIALLY 낱말 | NOT VALID }
동작          := CASCADE | RESTRICT | NO ACTION | SET (NULL|DEFAULT) ["(" … ")"]
키요소        := 이름 {ASC | DESC | NULLS 낱말 | COLLATE 한정이름 | 한정이름}  ← 끝의 한정이름은 연산자 클래스
              | (my) 이름 "(" 수 ")"                                      ← 접두 길이: index-skipped
              | 그 밖(괄호로 시작하는 것, 이름 뒤에 다른 것이 오는 것)     ← 식: index-skipped
create-index  := CREATE [UNIQUE] [(my) FULLTEXT|SPATIAL] INDEX [CONCURRENTLY] [IF NOT EXISTS] [이름]
                 [(my) USING 낱말] ON [ONLY] 한정이름 [USING 낱말] "(" 키요소들 ")"
                 { INCLUDE … | NULLS [NOT] DISTINCT | WHERE … | (my) USING 낱말 | 그 밖의 토큰 }
comment-on    := COMMENT ON (TABLE 한정이름 | COLUMN 이름 "." 이름 {"." 이름}) IS (글리터럴 | NULL)   ← 조각 둘에서 넷, 마지막이 컬럼
drop-table    := DROP TABLE [IF EXISTS] 한정이름 {"," 한정이름} [CASCADE | RESTRICT]
alter-sequence:= ALTER SEQUENCE [IF EXISTS] 한정이름 OWNED BY (NONE | 이름 "." 이름 {"." 이름})   ← (pg). 조각 둘에서 넷, 마지막이 컬럼
use           := USE 이름
search-path   := SET search_path (= | TO) 항목 {"," 항목}        ← 항목은 낱말(접는다), 인용된 식별자, 글 리터럴
```

- `create-table`의 `…`는 분류 표가 건너뛴 낱말들이다. 요소가 하나도 없는 `( )`는 문법에 맞지 않는다. 값이 없는 `DEFAULT`와 `DEFAULT ()`도 그렇다(본문 FR-06).
- **요소가 테이블 제약인지**: 첫 토큰이 낱말 `CONSTRAINT`, `PRIMARY`, `UNIQUE`, `FOREIGN`, `CHECK`, (MySQL) `KEY`, `INDEX`, `FULLTEXT`, `SPATIAL`이면 테이블 제약, PostgreSQL에서 `LIKE`이면 그 요소, 아니면 컬럼이다. **`EXCLUDE`**(결정 49)는 PostgreSQL에서 다음 토큰이 낱말 `USING`이나 `(`일 때만 테이블 제약이고, 그 밖에는(MySQL에서는 언제나) 컬럼이다: `exclude integer`는 컬럼 `exclude`다. `ALTER TABLE … ADD`의 뒤도 같은 법으로 가른다. 실행: PostgreSQL은 `constraint`·`primary`·`unique`·`foreign`·`check`·`like`를 인용하지 않은 컬럼 이름으로 받지 않고 `exclude`는 받으며 `pg_dump`가 그것을 인용 없이 적는다. `key`·`index`·`fulltext`·`spatial`도 PostgreSQL에서는 컬럼 이름이 된다(PostgreSQL에서는 이 낱말들이 테이블 제약을 열지 않는다). MySQL은 `exclude int`를 받고 `fulltext int`는 오류 1064다(나머지 MySQL 낱말은 돌려 보지 않았다. `mysqldump`는 이름을 모두 인용한다).
- **컬럼절**(읽는 절. 괄호 깊이 0에서 그 낱말로 시작한다): `NOT NULL`. `NULL`. `DEFAULT <기본값의 글>`. (MySQL) `COMMENT <글 리터럴>`. `PRIMARY KEY`. (MySQL) `KEY` 혼자(= `PRIMARY KEY`). `UNIQUE [(my) KEY]`. `CONSTRAINT <이름>`(바로 다음의 `NOT NULL`·`NULL`·`PRIMARY KEY`·`UNIQUE`·`REFERENCES`·`CHECK`의 이름. PK·UNIQUE·FK의 것만 쓴다). `참조`. `CHECK "(" … ")"`. 그리고 **제약의 옵션**(아래). **생성절과 값속성이 먼저다**(결정 47): 괄호 깊이 0에서 낱말 `GENERATED`나 `STORAGE`·(PostgreSQL) `COMPRESSION`·(MySQL) `COLUMN_FORMAT`을 만나면, 그것이 타입 이름의 조각(이름 바로 뒤의 토큰이거나 바로 앞 토큰이 `.`인 낱말: `x generated`, `x public.storage`)이 아닌 한, 읽는 절을 보기 전에 위 문법의 생성절이나 값속성을 통째로 읽어 타입토큰으로 삼는다. 그 안의 `DEFAULT`(`GENERATED BY DEFAULT`, `STORAGE DEFAULT`, `COLUMN_FORMAT DEFAULT`)는 `DEFAULT` 절이 아니고, 생성절의 괄호 안과 `ALWAYS`·`AS`·`IDENTITY`·`STORED`·`VIRTUAL`도 따로 보지 않는다. 생성절이 문법에 맞지 않거나 값속성의 값 토큰이 없으면 그 문장이 읽지 못한 것이다(본문 FR-05). 생성절과 값속성은 앞의 조각에 이어지거나(`int GENERATED …`), 읽는 절 뒤에서 새 조각을 연다(`GENERATED`·`STORAGE`와 PostgreSQL의 `COMPRESSION`, MySQL의 `COLUMN_FORMAT`은 아래 목록의 속성 낱말이다). MySQL의 `[GENERATED ALWAYS] AS (…)`에서 `GENERATED ALWAYS`가 없는 꼴은 속성 낱말 `AS`로 시작하는 보통 조각이다. (MySQL) 타입토큰인 낱말 `SERIAL` 바로 뒤에 `DEFAULT VALUE`가 오면 그 문장이 읽지 못한 것이다(결정 55. 본문 FR-05). 그 밖의 토큰은 **타입토큰**이다. 타입토큰의 조각은 이름 바로 뒤의 첫 조각이거나 아래 **속성 낱말**로 시작해야 하고, 아니면 그 문장이 읽지 못한 것이다(본문 FR-05, 결정 45). `NOT` 뒤가 `NULL`·`DEFERRABLE`·`ENFORCED`가 아니면 `NOT`도 타입토큰이다(첫 조각 밖에서는 속성 낱말이 아니라 문장이 읽지 못한 것이 된다).
- **속성 낱말**(읽는 절 뒤에서 타입 글자의 조각을 시작할 수 있는 낱말. 닫힌 목록): PostgreSQL은 `COLLATE`, `GENERATED`, `STORAGE`, `COMPRESSION`. MySQL은 `AUTO_INCREMENT`, `ON`(`ON UPDATE …`), `CHARACTER`, `CHARSET`, `COLLATE`, `GENERATED`, `AS`, `VIRTUAL`, `STORED`, `UNSIGNED`, `ZEROFILL`, `VISIBLE`, `INVISIBLE`, `COLUMN_FORMAT`, `STORAGE`, `SRID`, `ENGINE_ATTRIBUTE`, `SECONDARY_ENGINE_ATTRIBUTE`. 이름 바로 뒤의 첫 조각에는 이 제한이 없다(`geometry(Point,4326)`, `public.mood`, `bigint unsigned`).
- **컬럼절의 제약 옵션**(결정 42). 아래 낱말로 시작하는 것은 컬럼 정의의 어디에 있든 읽는 절이고 타입토큰이 아니다. **그 컬럼 정의에서 바로 앞에 읽은 제약**(PK, UNIQUE, 참조, CHECK)의 것이다. 앞에 그런 제약이 없으면(`a int DEFERRABLE`) 조용히 버린다.

  | 옵션                                                                                              | 방언  | 앞의 제약이 PK·UNIQUE | 앞의 제약이 참조                  | 앞의 제약이 CHECK이거나 없음 |
  | ------------------------------------------------------------------------------------------------- | ----- | --------------------- | --------------------------------- | ---------------------------- |
  | `NULLS DISTINCT`, `NULLS NOT DISTINCT`(`UNIQUE` 뒤)                                               | pg    | 본문 FR-07의 표       | 조용히                            | 조용히                       |
  | `DEFERRABLE`, `INITIALLY DEFERRED`                                                                | pg    | 본문 FR-07의 표(경고) | `참조`가 읽는다(본문 FR-08: 경고) | 조용히                       |
  | `NOT DEFERRABLE`, `INITIALLY IMMEDIATE`                                                           | pg    | 조용히                | 조용히                            | 조용히                       |
  | `INCLUDE "(" … ")"`                                                                               | pg    | 본문 FR-07의 표(경고) | 조용히                            | 조용히                       |
  | `USING INDEX TABLESPACE <이름>`                                                                   | pg    | 조용히                | 조용히                            | 조용히                       |
  | `WITH "(" … ")"`(`WITH` 바로 뒤가 `(`일 때만. `timestamp with time zone`의 `with`는 타입토큰이다) | pg    | 조용히                | 조용히                            | 조용히                       |
  | `NO INHERIT`                                                                                      | pg    | 조용히                | 조용히                            | 조용히                       |
  | `ENFORCED`, `NOT ENFORCED`                                                                        | 둘 다 | 조용히                | 조용히                            | 조용히                       |

  MySQL의 컬럼 속성(`AUTO_INCREMENT`, `VISIBLE`, `COLUMN_FORMAT` 등)과 PostgreSQL의 `COLLATE <한정이름>`·`GENERATED …`·`STORAGE`·`COMPRESSION`은 제약의 옵션이 아니라 타입토큰이다. `INITIALLY` 뒤가 `DEFERRED`도 `IMMEDIATE`도 아니면 문법에 맞지 않는다.

- **기본값의 멈춤 낱말**(괄호 깊이 0이고 `CASE … END`의 밖, 값의 둘째 토큰부터. 끊긴 값이 연산자나 `IS`·`NOT`·`AND` 같은 낱말로 끝나면 그 문장은 읽지 못한 것이다. 본문 FR-06): 두 방언 공통 `NOT`, `NULL`, `DEFAULT`, `PRIMARY`, `UNIQUE`, `REFERENCES`, `CHECK`, `CONSTRAINT`, `COLLATE`, `GENERATED`, `STORAGE`, `COMPRESSION`, `DEFERRABLE`, `INITIALLY`. MySQL은 더해서 `COMMENT`, `KEY`, `ON`, `AS`, `AUTO_INCREMENT`, `CHARACTER`, `CHARSET`, `VISIBLE`, `INVISIBLE`, `COLUMN_FORMAT`, `SRID`, `ENGINE_ATTRIBUTE`, `SECONDARY_ENGINE_ATTRIBUTE`. PostgreSQL에 `CHARACTER`가 없는 것은 `DEFAULT 'x'::character varying` 때문이다(실행).
- **꼬리**: 테이블 제약의 닫는 괄호(FK는 `참조`) 뒤의 토큰이다. **키의 옵션은 본문 FR-07의 표가 전부다**: 괄호 앞뒤의 `USING <방법>`, 괄호 뒤의 `INCLUDE`·`DEFERRABLE`·`INITIALLY DEFERRED`, `UNIQUE` 뒤의 `NULLS NOT DISTINCT`는 그 표대로 경고하고, 표의 "그 밖의 꼬리"만 조용히 버린다. `CHECK`와 FK의 꼬리(`NOT ENFORCED`, `NO INHERIT`)는 조용하다.
- **제약의 이름**: FK의 이름은 `CONSTRAINT`가 준 것뿐이다. MySQL의 `FOREIGN KEY idx (…)`의 `idx`는 인덱스의 이름이라 읽고 버린다(`CONSTRAINT`가 없으면 이름 없는 FK다. 본문 FR-08. 실행: 서버가 FK를 `t_ibfk_1`, 인덱스를 `idx`로 만든다). MySQL의 `UNIQUE`는 **뒤의 인덱스 이름이 있으면 그것, 없으면 `CONSTRAINT`의 이름**이다(결정 48. 실행: `CONSTRAINT c UNIQUE KEY i (a)`의 인덱스와 제약이 `i`, `CONSTRAINT c5 UNIQUE (b)`가 `c5`. `CREATE TABLE` 안과 `ALTER TABLE … ADD` 모두). MySQL의 `KEY`·`INDEX`는 인덱스 이름뿐이다(문법에 `CONSTRAINT`가 없다: `CONSTRAINT c KEY i (a)`는 서버에서도 오류 1064이고 여기서도 문법에 맞지 않는다). MySQL의 PK는 이름을 버린다.
- **테이블옵션**: 닫는 괄호 뒤의 토큰. MySQL의 `COMMENT [=] <글 리터럴>`은 테이블 주석이다. PostgreSQL의 `INHERITS`는 `option-ignored`다. 그 밖은 조용히 버린다(`ENGINE=`, `DEFAULT CHARSET=`, `COLLATE=`, `AUTO_INCREMENT=`, `ROW_FORMAT=`, `PARTITION BY …`, `WITH (…)`, `TABLESPACE`).
- **`create-index`**: 옵션(`USING`, `INCLUDE`, `NULLS … DISTINCT`, `WHERE`)의 처리는 본문 FR-07의 표다. MySQL에서 괄호 뒤의 `USING <방법>`(`CREATE INDEX i ON t (a) USING HASH`)은 괄호 앞의 것과 같이 본다(`btree`가 아니면 경고). PostgreSQL에서 괄호 뒤의 `USING`은 "그 밖의 토큰"이라 조용하다(그런 문법이 없다). 이름이 없는 인덱스는 이름 없는 키다(본문 FR-07의 둘째 무리).
- **`comment-on`**: 한정이름의 마지막 조각이 컬럼이다. 값이 빈 글이면 주석이 없는 것이다.
- **리터럴의 값을 쓰는 자리**(결정 43). 이 넷이 전부다. "값이 없는 리터럴"은 풀지 못한 이스케이프 리터럴(1)이다. **이 넷 자리의** 리터럴의 값에 U+0000이나 짝 없는 서로게이트가 있으면 그 문장이 읽지 못한 것이다(본문 FR-02, 결정 50). 기본값 자리에서 값을 보는 것은 (MySQL의 괄호 한 겹을 벗긴 뒤) 본문 FR-06의 표의 4행의 꼴인 리터럴 하나뿐이다: 그 밖의 기본값 식 안의 리터럴(`DEFAULT (concat('a\0b', 'c'))`)은 값을 보지 않고 토큰의 원문을 본다. 그 밖의 자리의 리터럴도 값을 쓰지 않으므로 값을 보지 않는다(`CHECK`의 식, 인덱스의 `WHERE`, 생성절의 식).

  | 자리                                               | 받는 것                                                                      | 값이 없는 리터럴                                                                                                             | 바로 뒤에 또 글 리터럴(이어 쓴 것)                                                                     | 글 리터럴이 아닌 것(`U&'…'`, `_utf8mb4'x'`, 낱말)                                              |
  | -------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
  | (my) 컬럼의 `COMMENT`, 테이블 옵션의 `COMMENT [=]` | 글 리터럴 하나(`'…'`, `"…"`)                                                 | 없다(MySQL에는 그런 리터럴이 없다)                                                                                           | 그 문장이 `unparsed-statement`(`unexpected "<둘째 리터럴>"`, 자리는 둘째 리터럴)                       | 그 문장이 `unparsed-statement`(`unexpected "<토큰>"`, 자리는 `COMMENT`(와 `=`) 다음의 그 토큰) |
  | (pg) `COMMENT ON … IS`                             | 글 리터럴 하나(`'…'`, `E'…'`, 달러 인용)나 `NULL`. 문장이 거기서 끝나야 한다 | 그 문장이 `unparsed-statement`(`an escape that cannot be read`, 자리는 그 리터럴)                                            | 그 문장이 `unparsed-statement`(`unexpected "<둘째 리터럴>"`, 자리는 둘째 리터럴)                       | 그 문장이 `unparsed-statement`(`unexpected "<토큰>"`, 자리는 `IS` 다음의 그 토큰)              |
  | 기본값(`DEFAULT`, `SET DEFAULT`)                   | 본문 FR-06의 표                                                              | 원문 그대로의 식(FR-06의 5)                                                                                                  | 그 문장이 `unparsed-statement`(`unexpected "<둘째 리터럴>"`, 자리는 둘째 리터럴)                       | 식(FR-06의 5)                                                                                  |
  | (pg) `SET search_path`의 항목                      | 낱말, 인용된 식별자, 글 리터럴                                               | 그 문장이 `unparsed-statement`(`an escape that cannot be read`, 자리는 그 리터럴)이고 **지금 스키마의 목록은 바뀌지 않는다** | 그 문장이 `unparsed-statement`(`unexpected "<둘째 리터럴>"`, 자리는 둘째 리터럴). 목록은 바뀌지 않는다 | 그 문장이 `unparsed-statement`(`unexpected "<토큰>"`, 자리는 그 토큰). 목록은 바뀌지 않는다    |

  serial 되돌리기(본문 FR-05)는 리터럴의 값이 아니라 기본값을 이은 글을 정규식으로 본다. 건너뛰는 문장과 알리는 문장 안의 리터럴은 값을 쓰지 않는다.

- **`search-path`**: 둘째 토큰이 낱말 `search_path`일 때만이다(`SET LOCAL search_path`와 `SET SESSION search_path`는 조용히 건너뛰는 `SET`이다. 규칙).

### 4. 덤프에서 읽는 것(실행)

| 덤프가 적는 것                                                                                                                                                                                                                                                                                                          | 결과                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pg_dump`: `\restrict <글>`, `\unrestrict <글>`, `SET …`, `SELECT pg_catalog.set_config(…)`, `CREATE SCHEMA`, `ALTER … OWNER TO`, `CREATE SEQUENCE`                                                                                                                                                                     | 조용히                                                                                                  |
| `pg_dump`: `ALTER SEQUENCE … OWNED BY <테이블>.<컬럼>`                                                                                                                                                                                                                                                                  | 읽는다(임시 스크립트는 조용히 건너뛰었다. 2회차 리뷰 뒤의 규칙)                                         |
| `pg_dump`: `CREATE TABLE public."ADDRESS" ( … )`(컬럼과 `CHECK`만), `COMMENT ON`, `ALTER TABLE ONLY … ADD CONSTRAINT … PRIMARY KEY\|UNIQUE\|FOREIGN KEY`, `CREATE INDEX … USING btree`, `ALTER TABLE ONLY … ALTER COLUMN … SET DEFAULT nextval(…)`, `ALTER TABLE … ALTER COLUMN … ADD GENERATED ALWAYS AS IDENTITY (…)` | 읽는다                                                                                                  |
| `pg_dump`: `CREATE TYPE`, `CREATE FUNCTION … AS $$ … $$`, `CREATE VIEW`, `CREATE TRIGGER`                                                                                                                                                                                                                               | 알림                                                                                                    |
| `mysqldump`: `/*!40101 SET … */`, `/*!50001 DROP VIEW IF EXISTS … */`, `DELIMITER ;;`                                                                                                                                                                                                                                   | 조용히                                                                                                  |
| `mysqldump`: `DROP TABLE IF EXISTS`, `CREATE TABLE … ( 컬럼, PRIMARY KEY, UNIQUE KEY, KEY, CONSTRAINT … FOREIGN KEY ) ENGINE=… COMMENT='…'`, `DEFAULT NULL`, `DEFAULT '0.50'`                                                                                                                                           | 읽는다(`DROP`은 없는 테이블이라 하는 일이 없고 `imported`에 센다). FK와 이름·컬럼이 같은 `KEY`는 버린다 |
| `mysqldump`: `/*!50003 CREATE*/ /*!50017 DEFINER=…*/ /*!50003 TRIGGER … */`, `/*!50001 CREATE VIEW … */`, `/*!50001 CREATE ALGORITHM=UNDEFINED */`                                                                                                                                                                      | 알림(표시 `CREATE DEFINER`, `CREATE VIEW`, `CREATE ALGORITHM`)                                          |

## 부록 B. 타입 되돌리기

**철자**는 견주는 데만 쓰고 모델에 적지 않는다.

1. **정리**: 타입 글자를 **그 방언의 렉서(부록 A의 1)로 토큰으로 나눈다**(따옴표를 따로 찾지 않는다. 글 리터럴과 인용된 식별자의 경계는 렉서의 것이라 MySQL의 `\'`도 리터럴 안이다). 낱말 토큰은 `A`~`Z`를 `a`~`z`로 바꾸고, 글 리터럴·인용된 식별자·수·기호 토큰은 원문 그대로 둔다. 토큰을 차례로 잇는다: 타입 글자에서 붙어 있던 두 토큰은 붙이고 떨어져 있던 두 토큰 사이에는 U+0020 하나를 두되, `(`의 앞뒤·`,`의 앞뒤·`)`의 **앞**에는 두지 않는다(`)` 뒤의 공백은 둔다: `timestamp(3) with time zone`, `varchar(10) character set latin1`). 타입 글자는 컬럼 정의의 토큰에서 왔으므로 닫히지 않은 리터럴이 없다. `NUMERIC(10, 2)`는 `numeric(10,2)`, `ENUM('a  b', 'C')`는 `enum('a  b','C')`다. MySQL의 `ENUM('a\'B', 'c')`는 `enum('a\'B','c')`다. `enum('a  b')`와 `enum('a b')`는 철자가 다르다(그래서 그 둘 사이의 FK는 `foreign-key-type` 경고이고 부모의 글자를 옮겨 적지 않는다).
2. **이름 찾기**: 아래 표의 이름 가운데, 정리한 글이 그 이름으로 시작하고 바로 뒤의 글자가 `a`~`z`·`0`~`9`·`_`·`$`가 아닌 것 중 **가장 긴 것**. 없으면 논리 타입이 없고 철자는 정리한 글이다.
3. **매개변수와 시간대**: 이름 바로 뒤의 `(<숫자들>)`이나 `(<숫자들>,<숫자들>)`. PostgreSQL에서 찾은 이름이 `timestamp`나 `time`이고 그 뒤(매개변수 뒤)가 ` with time zone`이나 ` without time zone`이면 그것까지 읽고 **행을 바꾼다**: `with`면 `timestamp with time zone`·`time with time zone`의 행(철자 칸이 없다), `without`이면 `timestamp without time zone`·`time without time zone`의 행이다. 매개변수는 그대로 그 행의 `precision`이다. 그 뒤에 남은 글이 **나머지**다. `timestamp(3) with time zone`은 `datetime`·3이고 철자가 정리한 글 그대로(`timestamp(3) with time zone`)라 날것을 지킨다. `timestamp(3) without time zone`은 철자가 `timestamp(3)`이라 `type`만이다(`pg_dump`가 정밀도 있는 시각을 이 꼴로 적는다). 임시 스크립트는 `)` 뒤의 공백도 없애서 이 글의 날것을 지켰다. 여기 적은 것이 규칙이다.
4. **논리 타입**: 행의 "매개변수" 칸대로다. 맞지 않으면(받지 않는 매개변수, `length`·`precision`이 1 미만, 안전한 정수가 아님) 논리 타입이 없고 철자는 정리한 글이다. 나머지가 `[`로 시작하면(배열) 논리 타입이 없다.
5. **철자**: 나머지가 비었고 행에 "철자" 칸이 있으면 그 칸의 글(매개변수를 그대로 붙인다), 아니면 정리한 글이다.

"매개변수" 칸: `n`은 `length`(없어도 된다), `n1`은 `length`(없으면 1), `p`는 `precision`(없어도 된다), `ps`는 `precision`과 `scale`(없어도 된다), `너비`는 수를 버린다(표시 너비), `없음`은 매개변수를 받지 않는다.

### `postgresql`

| 이름                                                                                                       | 논리 타입  | 매개변수 | 철자               | 그래서                                                                                            | 확인                                                              |
| ---------------------------------------------------------------------------------------------------------- | ---------- | -------- | ------------------ | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `integer`, `int4`, `int`                                                                                   | `integer`  | 없음     | `integer`          | `type`만                                                                                          | 실행(카탈로그가 셋 다 `integer`)                                  |
| `smallint`, `int2`, `bigint`, `int8`                                                                       | `integer`  | 없음     | —                  | 날것을 지킨다                                                                                     | 실행(`int8`은 `bigint`, `int2`는 `smallint`로 생긴다)             |
| `smallserial`, `serial2`, `serial`, `serial4`, `bigserial`, `serial8`                                      | `integer`  | 없음     | —                  | 날것을 지킨다                                                                                     | 실행                                                              |
| `numeric`, `decimal`                                                                                       | `decimal`  | `ps`     | `numeric[(p[,s])]` | `type`만                                                                                          | 실행(`decimal(10,2)`가 `numeric(10,2)`)                           |
| `double precision`, `float8`                                                                               | `float`    | 없음     | `double precision` | `type`만                                                                                          | 실행                                                              |
| `float`                                                                                                    | `float`    | `p`      | `float[(p)]`       | `float(p)`는 `type`만. 정밀도 없는 `float`는 날것을 지킨다(`mapType`이 `double precision`을 낸다) | 실행(`float`가 `double precision`, `float(10)`이 `real`로 생긴다) |
| `real`, `float4`                                                                                           | `float`    | 없음     | —                  | 날것을 지킨다                                                                                     | 실행                                                              |
| `boolean`, `bool`                                                                                          | `boolean`  | 없음     | `boolean`          | `type`만                                                                                          | 실행                                                              |
| `character varying`, `varchar`                                                                             | `string`   | `n`      | `varchar[(n)]`     | 길이가 있으면 `type`만. 길이가 없으면 날것(`mapType`이 `text`를 낸다)                             | 실행                                                              |
| `bpchar`                                                                                                   | `string`   | `n`      | —                  | 날것을 지킨다. 길이 없는 `bpchar`는 길이가 없다(길이 1이 아니다. 결정 58)                         | 실행(카탈로그와 `pg_dump`가 `bpchar` 그대로)                      |
| `character`, `char`                                                                                        | `string`   | `n1`     | —                  | 날것을 지킨다                                                                                     | 실행(`char`가 `character(1)`)                                     |
| `text`                                                                                                     | `string`   | 없음     | `text`             | `type`만                                                                                          | 실행                                                              |
| `bytea`                                                                                                    | `binary`   | 없음     | `bytea`            | `type`만                                                                                          | 규칙                                                              |
| `date`                                                                                                     | `date`     | 없음     | `date`             | `type`만                                                                                          | 실행                                                              |
| `time without time zone`, `time`                                                                           | `time`     | `p`      | `time[(p)]`        | `type`만                                                                                          | 실행                                                              |
| `time with time zone`, `timetz`(`time(p) with time zone`은 이름이 아니라 3의 "행을 바꾼다"로 이 행에 온다) | `time`     | `p`      | —                  | 날것을 지킨다(`time(3) with time zone` → `time`·3과 날것)                                         | 실행(`time(3) with time zone`)                                    |
| `timestamp without time zone`, `timestamp`                                                                 | `datetime` | `p`      | `timestamp[(p)]`   | `type`만                                                                                          | 실행                                                              |
| `timestamp with time zone`, `timestamptz`(`timestamp(p) with time zone`은 3으로 이 행에 온다)              | `datetime` | `p`      | —                  | 날것을 지킨다(`timestamp(3) with time zone` → `datetime`·3과 날것 `timestamp(3) with time zone`)  | 실행(`timestamp(3) with time zone` 포함)                          |
| `json`                                                                                                     | `json`     | 없음     | `json`             | `type`만                                                                                          | 규칙                                                              |
| `jsonb`                                                                                                    | `json`     | 없음     | —                  | 날것을 지킨다                                                                                     | 실행(기준 DDL의 `SPEC`)                                           |
| `uuid`                                                                                                     | `uuid`     | 없음     | `uuid`             | `type`만                                                                                          | 규칙                                                              |

### `mysql`

정리한 글이 정확히 `tinyint(1)`이면 표보다 먼저 `boolean`이고 철자가 `tinyint(1)`이다.

| 이름                                         | 논리 타입  | 매개변수                             | 철자               | 그래서                                                                 | 확인                                                                     |
| -------------------------------------------- | ---------- | ------------------------------------ | ------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `int`, `integer`                             | `integer`  | 너비                                 | `int`              | `type`만(`int(11)`도). `unsigned`가 붙으면 나머지가 있어 날것을 지킨다 | 실행(`int(11)`과 `integer`가 `int`, `int(10) unsigned`가 `int unsigned`) |
| `tinyint`, `smallint`, `mediumint`, `bigint` | `integer`  | 너비                                 | —                  | 날것을 지킨다                                                          | 실행(`bigint(20)`이 `bigint`)                                            |
| `year`                                       | `integer`  | 너비                                 | —                  | 날것을 지킨다                                                          | 실행                                                                     |
| `decimal`, `numeric`, `dec`, `fixed`         | `decimal`  | `ps`                                 | `decimal[(p[,s])]` | `type`만                                                               | 실행(`dec(5)`가 `decimal(5,0)`, `fixed`가 `decimal(10,0)`)               |
| `double precision`, `double`, `real`         | `float`    | 없음(단, `(m,d)`는 받고 철자가 없다) | `double`           | `type`만. `double(10,2)`는 날것                                        | 실행                                                                     |
| `float`                                      | `float`    | `p`                                  | `float[(p)]`       | `float(p)`는 `type`만. `float`는 날것(`mapType`이 `double`을 낸다)     | 실행                                                                     |
| `boolean`, `bool`                            | `boolean`  | 없음                                 | `tinyint(1)`       | `type`만                                                               | 실행                                                                     |
| `varchar`                                    | `string`   | `n`                                  | `varchar[(n)]`     | `type`만                                                               | 실행                                                                     |
| `char`                                       | `string`   | `n1`                                 | —                  | 날것을 지킨다                                                          | 실행                                                                     |
| `tinytext`, `text`, `mediumtext`             | `string`   | 없음                                 | —                  | 날것을 지킨다                                                          | 실행(`text`)                                                             |
| `longtext`                                   | `string`   | 없음                                 | `longtext`         | `type`만                                                               | 실행                                                                     |
| `varbinary`                                  | `binary`   | `n`                                  | `varbinary[(n)]`   | `type`만                                                               | 규칙                                                                     |
| `binary`                                     | `binary`   | `n1`                                 | —                  | 날것을 지킨다                                                          | 규칙                                                                     |
| `tinyblob`, `blob`, `mediumblob`             | `binary`   | 없음                                 | —                  | 날것을 지킨다                                                          | 규칙                                                                     |
| `longblob`                                   | `binary`   | 없음                                 | `longblob`         | `type`만                                                               | 규칙                                                                     |
| `date`                                       | `date`     | 없음                                 | `date`             | `type`만                                                               | 실행                                                                     |
| `time`                                       | `time`     | `p`                                  | `time[(p)]`        | `type`만                                                               | 규칙                                                                     |
| `datetime`                                   | `datetime` | `p`                                  | `datetime[(p)]`    | `type`만                                                               | 실행                                                                     |
| `timestamp`                                  | `datetime` | `p`                                  | —                  | 날것을 지킨다                                                          | 규칙                                                                     |
| `json`                                       | `json`     | 없음                                 | `json`             | `type`만                                                               | 실행                                                                     |

- "그래서" 칸은 본문 FR-05의 자기 글자 규칙을 이 표와 F06 부록 A에 적용한 결과다(따로 정한 것이 아니다). `mapType`이 `unsupported`를 주는 매개변수(MySQL의 `varchar(70000)`)는 날것을 지킨다.
- 표에 없는 이름은 논리 타입이 없다: `enum(…)`, `set(…)`, `bit`, `geometry`, `interval`, `money`, `inet`, `xml`, 사용자 정의 타입(`public.mood`, `"char"`), `national varchar`. `uuid`는 MySQL에 없고 `char(36)`은 `string`·36과 날것 `char(36)`이다(F06이 `uuid`를 `char(36)`으로 내지만 되돌리지 않는다).
- 타입 글자에 부가 절이 붙으면(`bigint AUTO_INCREMENT`, `integer GENERATED ALWAYS AS IDENTITY`, `varchar(10) CHARACTER SET latin1`) 나머지가 비지 않아 날것을 지킨다. 논리 타입은 이름에서 그대로 나온다.
- 타입 글자 뒤의 순서: F06은 `<타입 글자> [NOT NULL] [DEFAULT …]`와 MySQL의 `COMMENT`를 낸다. 컨테이너가 받는 것을 확인한 글: MySQL `datetime(3) ON UPDATE CURRENT_TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT 'x'`, `int GENERATED ALWAYS AS (a*2) VIRTUAL NOT NULL`, `bigint unsigned AUTO_INCREMENT NOT NULL`, `varchar(10) CHARACTER SET latin1 COLLATE latin1_bin`. PostgreSQL `integer GENERATED ALWAYS AS IDENTITY NOT NULL`. PostgreSQL의 `text COLLATE "C" NOT NULL`과 `int GENERATED ALWAYS AS (…) STORED`는 가져오고 내보낸 글까지만 봤고 DB에 넣지 않았다.

## 부록 C. 기준 DDL의 기대값

`importDdl(기준 DDL, 방언, { modelId: 'shop' })`의 결과다(실행. 본문 2장의 2). 두 방언이 같고 다른 곳은 적었다.

- **문제**: 없다. **문장**: PostgreSQL 68(모두 읽는다), MySQL 22.
- **엔터티 10개**(ID): `address`, `category`, `corporate_customer`, `customer`, `order_item`, `orders`, `personal_customer`, `product`, `product_tag`, `tag`. 모두 `nameSource: comment`이고 `physical.schema`가 없다. `name`은 예제의 논리명이다(`orders`가 `주문`).
- **속성 35개**: `nullable: false` 29, `default` 2(`orders.created_at`의 `{ expression: CURRENT_TIMESTAMP }`, `order_item.qty`의 `1`), `type` 35(`integer` 20, `string` 9, `datetime` 2, `decimal` 2, `date` 1, `json` 1), `physical.types` PostgreSQL 19(`bigint` 18, `jsonb` 1)·MySQL 18(`bigint`), `migratedFrom` 12(모두 항목 하나), `rolenamed` 3(`orders.ship_addr_no`, `orders.bill_addr_no`, `category.parent_ctgr_no`), `nameSource: comment` 35. 예제의 논리 전용 속성 `total_amt`는 없다.
- **키 14개**: PK 10(ID `pk`. PostgreSQL에서 `customer`만 `pk_customer`와 `physical.name: PK_CUSTOMER`), `alternate` 3(`corporate_customer.ak_biz_reg_no`, `tag.ak_tag_nm`은 이름 없음, `customer.uk_customer_email`은 `physical.name: UK_CUSTOMER_EMAIL`), `inversion` 1(`orders.ix_orders_cust_dtm`, `physical.name: IX_ORDERS_CUST_DTM`). `physical.name`이 있는 키는 PostgreSQL 3개, MySQL 2개다.
- **관계 12개**. `physical.name`은 `fk_orders_customer`에만 있다(`FK_ORDERS_CUSTOMER`). 나머지 열하나의 ID가 예제의 관계·멤버 ID와 같다.

  | ID                            | `kind` | `parent` → `child`                | `cardinality`         | `referentialIntegrity`                             |
  | ----------------------------- | ------ | --------------------------------- | --------------------- | -------------------------------------------------- |
  | `category_classifies_product` | 비식별 | `category` → `product`            |                       |                                                    |
  | `category_has_subcategory`    | 비식별 | `category` → `category`           | `parent: zero-or-one` |                                                    |
  | `customer_has_address`        | 비식별 | `customer` → `address`            |                       | `parentDelete: cascade`                            |
  | `customer_is_corporate`       | 식별   | `customer` → `corporate_customer` | `child: zero-or-one`  |                                                    |
  | `customer_is_personal`        | 식별   | `customer` → `personal_customer`  | `child: zero-or-one`  |                                                    |
  | `fk_orders_customer`          | 비식별 | `customer` → `orders`             |                       | `parentUpdate: restrict`, `parentDelete: restrict` |
  | `order_bills_to`              | 비식별 | `address` → `orders`              | `parent: zero-or-one` | `parentDelete: set-null`                           |
  | `order_contains_item`         | 식별   | `orders` → `order_item`           |                       | `parentDelete: cascade`                            |
  | `order_ships_to`              | 비식별 | `address` → `orders`              |                       |                                                    |
  | `product_ordered_as_item`     | 비식별 | `product` → `order_item`          |                       |                                                    |
  | `product_tag_product`         | 식별   | `product` → `product_tag`         |                       | `parentDelete: cascade`                            |
  | `product_tag_tag`             | 식별   | `tag` → `product_tag`             |                       | `parentDelete: cascade`                            |

- **주제영역 1개**: `all`(`전체`), 엔터티 10개. `areaGroups`와 `schemas`가 없다. **파일 25개**: `model.yaml`, 엔터티 10, 관계 12, `subject-areas/all.yaml`, `layouts/all.json`.
- 이 모델을 내보낸 글이 기준 DDL과 바이트까지 같다(PostgreSQL 6,560바이트, MySQL 4,767바이트).
- **덤프 표본**: `mysqldump`의 글(68문장: 읽는다 20, 조용히 48)은 위와 파일이 바이트까지 같다. `pg_dump`의 글(106문장: 읽는다 81, 조용히 25)은 엔터티마다 `physical.schema: public`, `model.yaml`에 `schemas: [{ name: public }]`가 더해진 것만 다르다(단위가 하나라 `areaGroups`는 없다).

`model.yaml`(PostgreSQL)과 `layouts/all.json`:

```yaml
formatVersion: '0.1'
id: shop
name: shop
targets:
  - dbms: postgresql
```

```json
{
  "formatVersion": "0.1",
  "subjectArea": "all",
  "nodes": {
    "address": { "x": 40, "y": 40 },
    "category": { "x": 380, "y": 40 },
    "corporate_customer": { "x": 720, "y": 40 },
    "customer": { "x": 1060, "y": 40 },
    "order_item": { "x": 40, "y": 240 },
    "orders": { "x": 380, "y": 240 },
    "personal_customer": { "x": 720, "y": 240 },
    "product": { "x": 1060, "y": 240 },
    "product_tag": { "x": 40, "y": 480 },
    "tag": { "x": 380, "y": 480 }
  }
}
```

`entities/orders.yaml`(PostgreSQL. MySQL은 `physical.types`의 키가 `mysql`이다):

```yaml
id: orders
name: 주문
nameSource: comment
physical:
  name: ORDERS
attributes:
  - id: ord_no
    name: 주문번호
    type:
      base: integer
    nullable: false
    physical:
      name: ORD_NO
      types:
        postgresql: bigint
    nameSource: comment
  - id: cust_no
    name: 고객번호
    type:
      base: integer
    nullable: false
    physical:
      name: CUST_NO
      types:
        postgresql: bigint
    migratedFrom:
      - relationship: fk_orders_customer
        attribute: cust_no
    nameSource: comment
  - id: ship_addr_no
    name: 배송주소번호
    type:
      base: integer
    nullable: false
    physical:
      name: SHIP_ADDR_NO
      types:
        postgresql: bigint
    migratedFrom:
      - relationship: order_ships_to
        attribute: addr_no
    rolenamed: true
    nameSource: comment
  - id: bill_addr_no
    name: 청구주소번호
    type:
      base: integer
    physical:
      name: BILL_ADDR_NO
      types:
        postgresql: bigint
    migratedFrom:
      - relationship: order_bills_to
        attribute: addr_no
    rolenamed: true
    nameSource: comment
  - id: ord_dtm
    name: 주문일시
    type:
      base: datetime
    nullable: false
    physical:
      name: ORD_DTM
    nameSource: comment
  - id: created_at
    name: 생성일시
    type:
      base: datetime
    nullable: false
    default:
      expression: CURRENT_TIMESTAMP
    physical:
      name: CREATED_AT
    nameSource: comment
keys:
  - id: pk
    kind: primary
    attributes:
      - ord_no
  - id: ix_orders_cust_dtm
    kind: inversion
    attributes:
      - cust_no
      - ord_dtm
    physical:
      name: IX_ORDERS_CUST_DTM
```

## 부록 D. 파서 실험

2026-11-30, `node-sql-parser` 5.4.0(Apache-2.0. 의존성 `big-integer`(Unlicense), `@types/pegjs`(MIT). npm 레지스트리에서 확인). 저장소 밖의 임시 폴더에 설치해 돌렸다.

| 물은 것                                        | 결과                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 기준 DDL 둘을 통째로                           | 읽는다. PostgreSQL 68문장 32 ms, MySQL 22문장 22 ms                                                                                                                                                                                                                                                                                                                                                                       |
| `pg_dump --schema-only`의 글을 통째로          | 던진다. 5행 1열(`\restrict` 줄). 결과가 없다                                                                                                                                                                                                                                                                                                                                                                              |
| `mysqldump --no-data --triggers`의 글을 통째로 | 던진다. `DELIMITER ;;`의 자리. 결과가 없다                                                                                                                                                                                                                                                                                                                                                                                |
| 한 문장의 실패                                 | **전체가 실패한다**(예외 하나, 부분 결과 없음). 문장 나누기를 부르는 쪽이 해야 한다                                                                                                                                                                                                                                                                                                                                       |
| 위치                                           | 오류에는 줄과 칸이 있다. AST에는 `includeLocations` 옵션으로 일부 노드에만 있다(MySQL의 컬럼 참조에는 있고 PostgreSQL의 컬럼에는 없었다)                                                                                                                                                                                                                                                                                  |
| 손으로 나눈 `pg_dump` 135문장                  | 132개를 읽는다. 못 읽은 것: 컬럼 타입이 `public.mood`(사용자 정의 타입)인 `CREATE TABLE`(테이블 전체를 잃는다), `ALTER TABLE … ADD GENERATED ALWAYS AS IDENTITY`, `ALTER VIEW … OWNER TO`                                                                                                                                                                                                                                 |
| 손으로 나눈 `mysqldump` 110문장                | `DELIMITER` 둘만 못 읽는다(조건부 주석 안의 트리거와 뷰는 읽는다)                                                                                                                                                                                                                                                                                                                                                         |
| PostgreSQL의 문장 35가지                       | 19개를 읽는다. 못 읽은 것: 스키마로 한정한 사용자 정의 타입(`public.mood`. 인용한 `"Mood"`는 읽는다), `interval year to month`, `GENERATED ALWAYS AS (…) STORED`, `INHERITS`, `WITH (…)`, `DEFERRABLE INITIALLY DEFERRED`, `NOT VALID`, `SET NULL (컬럼)`, `EXCLUDE`, `UNIQUE NULLS NOT DISTINCT`, `COMMENT … IS E'…'`, `COMMENT ON CONSTRAINT`, `ATTACH PARTITION`, `COPY … FROM stdin`, 인용하지 않은 한글 이름, `LIKE` |
| MySQL의 문장 29가지                            | 24개를 읽는다. 못 읽은 것: `ROW_FORMAT=DYNAMIC STATS_PERSISTENT=1`, 프로시저, 인용하지 않은 한글 이름, `serial`, `double(10,2)`가 든 컬럼 목록                                                                                                                                                                                                                                                                            |
| AST의 모양                                     | 타입이 조각으로 온다(`{ dataType: 'TIMESTAMP', length: 3, suffix: ['WITH','TIME','ZONE'] }`). 원문 글자가 없다. 글 리터럴의 값이 이스케이프를 풀지 않은 것이다(`it''s`). 기본값은 식의 트리다                                                                                                                                                                                                                             |
| 브라우저                                       | 방언별 빌드가 CommonJS·UMD의 평범한 JS(PEG 생성 파서)라 돈다. 번들해서 돌려 보지는 않았다                                                                                                                                                                                                                                                                                                                                 |
| 크기                                           | `build/mysql.js` 275,999바이트(gzip 53,072), `build/postgresql.js` 308,145바이트(gzip 58,298). 전체 빌드 `index.js`는 2,505,457바이트                                                                                                                                                                                                                                                                                     |

직접 짠 임시 파서(렉서 약 160줄, 문장과 모델 약 800줄)는 같은 덤프 넷과 손으로 쓴 글 24가지를 본문 2장대로 읽었다. 대안으로 본 것: `sql-parser-cst`(GPL이라 쓸 수 없다. 기획의 표), `pgsql-parser`·`libpg-query`(PostgreSQL의 실제 파서를 WASM으로 품는다. MySQL이 없고 번들이 크다. 돌려 보지 않았다).

## 부록 E. 대체 스키마의 생성기

`packages/core/src/testing/ddl-import/synthetic.ts`. 테스트(AC-14)가 아래를 모두 단언한다. 수는 "이상"이고 정확한 값은 구현이 테스트의 상수로 고정한다.

**스키마**(방언에 중립인 데이터)

- 씨앗과 테이블 수를 받는다. 기본은 테이블 **363개**다. 같은 인자면 같은 결과다. 난수는 파일 안의 정수 PRNG 하나다.
- 테이블명은 ASCII 소문자와 숫자를 `_`로 이은 2~4토큰이고 서로 다르다. 첫 토큰(업무 접두)이 10가지 이상이고 고르지 않다: 테이블이 60개 이상인 접두가 있고, 3개 미만인 접두가 하나 이상 있다(그래서 "기타"가 생긴다).
- 컬럼이 3,000개 이상이다. 테이블의 80% 이상이 컬럼 4~15개이고, 25개 이상인 테이블이 3개 이상 있다.
- 모든 테이블에 PK가 있다. 한 컬럼 PK와, 부모의 PK에 자기 순번을 더한 복합 PK(식별 자식)가 있다. 식별 관계가 3단 이상 내려가는 사슬이 하나 이상 있다(PK가 세 컬럼 이상인 테이블).
- FK가 400개 이상이다. 들어 있어야 하는 모양: `NOT NULL`인 비식별 FK, NULL을 허용하는 비식별 FK, 부모와 컬럼명이 같은 FK와 다른 FK(롤네임), 자기 참조, 두 컬럼 이상의 FK, 한 부모로 가는 FK가 둘인 테이블.
- 참조 동작: 절 없음, `ON DELETE CASCADE`, `RESTRICT`, `SET NULL`(NULL을 허용하는 컬럼에만), `NO ACTION`, `ON UPDATE CASCADE`가 각각 하나 이상.
- UNIQUE 키가 30개 이상, 인덱스가 100개 이상(한 컬럼과 두 컬럼).
- 컬럼의 타입: 큰 정수, 정수, 길이가 있는 문자, 한 글자 고정 길이 문자, 소수(15,2)와 (5,2), 날짜, 시각, 긴 글.
- 기본값: 글, 정수, 소수, 현재 시각이 각각 하나 이상.
- 자동 증가인 한 컬럼 PK가 100개 이상이다.
- 모든 테이블과 컬럼에 한글 주석이 있다. 모든 제약에 이름이 있고, 이름이 두 방언의 한도 안이며, FK 이름이 스키마 안에서 서로 다르다.
- **스키마 둘 변형**(인자 하나): 테이블을 `app`과 `ref`에 나누고, 두 스키마에 같은 이름의 테이블이 3쌍 이상 있으며(테이블 수는 그대로 363), 스키마를 넘는 FK가 하나 이상 있다.

**글**(스키마와 방언에서 만든다. LF, 끝에 줄바꿈 하나)

|           | `postgresql`(`pg_dump` 꼴)                                                                                                                                                                                                                                                                                                                                   | `mysql`(`mysqldump` 꼴)                                                                                                                                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 머리      | `--` 주석 줄, `SET client_encoding = 'UTF8';`. **스키마 둘 변형에서만** `SELECT pg_catalog.set_config('search_path', '', false);`와 `CREATE SCHEMA` 둘(이름을 모두 한정하므로 된다). 스키마 하나 변형은 이름을 한정하지 않으므로 `search_path`를 건드리지 않는다(비우면 `CREATE TABLE`이 실패한다. 실행)                                                     | `--` 주석 줄, `/*!40101 SET NAMES utf8mb4 */;`, `/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;`                                                                                                                                                                                                                   |
| 이름      | 인용하지 않는다. 스키마 하나 변형은 한정하지 않고, 둘 변형은 모두 한정한다                                                                                                                                                                                                                                                                                   | 역따옴표로 인용한다. 둘 변형은 한정한다                                                                                                                                                                                                                                                                                                                 |
| 테이블    | `CREATE TABLE`에 컬럼만: `<이름> <타입> [DEFAULT …] [NOT NULL]`. 타입은 `bigint`, `integer`, `character varying(n)`, `character(1)`, `numeric(p,s)`, `date`, `timestamp without time zone`, `text`                                                                                                                                                           | `DROP TABLE IF EXISTS` 뒤에 `CREATE TABLE`: 컬럼(`<타입> [NOT NULL \| DEFAULT NULL] [AUTO_INCREMENT] [DEFAULT …] COMMENT '…'`), `PRIMARY KEY`, `UNIQUE KEY`, `KEY`, FK마다 `KEY <FK 이름> (…)`, `CONSTRAINT … FOREIGN KEY … REFERENCES …`, 끝에 `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='…'`. 수 기본값은 따옴표 안에 |
| 주석      | `COMMENT ON TABLE`, `COMMENT ON COLUMN`                                                                                                                                                                                                                                                                                                                      | 위의 `COMMENT`                                                                                                                                                                                                                                                                                                                                          |
| 자동 증가 | 컬럼은 `bigint NOT NULL`. `CREATE SEQUENCE … ;`, `ALTER SEQUENCE <시퀀스> OWNED BY <테이블>.<컬럼>;`, `ALTER TABLE ONLY … ALTER COLUMN … SET DEFAULT nextval('<시퀀스>'::regclass);`(시퀀스와 테이블의 이름을 같은 꼴로 적는다: 둘 변형은 둘 다 한정한다. 본문 FR-05의 serial 되돌리기의 조건을 모두 지켜 `bigserial`이 되고 `sequence-not-imported`가 없다) | 컬럼의 `AUTO_INCREMENT`                                                                                                                                                                                                                                                                                                                                 |
| 키        | `ALTER TABLE ONLY … ADD CONSTRAINT <테이블>_pkey PRIMARY KEY (…);`, `… UNIQUE (…);`, `CREATE INDEX … ON … USING btree (…);`                                                                                                                                                                                                                                  | 테이블 안                                                                                                                                                                                                                                                                                                                                               |
| FK        | 글의 끝에 `ALTER TABLE ONLY … ADD CONSTRAINT … FOREIGN KEY (…) REFERENCES …(…) [ON UPDATE …] [ON DELETE …];`                                                                                                                                                                                                                                                 | 테이블 안. 끝에 `/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;`                                                                                                                                                                                                                                                                           |

- 글을 가져오면 문제가 0개이고(생성기는 가져오기가 읽는 것만 낸다) 내보내기에 오류가 없다.
- **스키마 하나 변형**의 글이 빈 데이터베이스에 그대로 들어간다(본문 FR-14의 4. AC-12와 AC-14가 보는 것이 이 변형이다. 스키마 둘 변형은 가져오기와 왕복(AC-02, AC-09)에만 쓰고 DB에 넣지 않는다. MySQL은 `FOREIGN_KEY_CHECKS=0`이라 테이블의 순서와 상관없다).
- 본문 2장의 4에서 쓴 임시 생성기는 이 조건을 다 지키지는 않았다(같은 이름의 테이블 쌍이 없었고 원래 글을 DB에 넣어 보지 않았다). 거기의 수(컬럼 4,109, FK 427, 영역 11)는 참고다.
