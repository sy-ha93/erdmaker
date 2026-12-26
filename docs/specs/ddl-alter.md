# `ALTER` 초안 (`ddl-alter`)

모델의 두 버전에서 앞의 DB를 뒤의 DB로 바꾸는 SQL의 **초안**을 만든다. 실행하지 않는다. 2단계의 셋째다(2026-12-26).

## 1. 규칙

### FR-01 `ddlAlter(전, 후, 'mysql' | 'postgresql')`

순수 함수다. `text`, 실행할 문장의 수(`statements`), 주석으로 둔 문장의 수(`commented`), `warnings`, 두 쪽의 내보내기 문제(`issues`)를 낸다. 어느 쪽이든 `exportDdl`의 오류가 있으면 `text`는 `''`이다. 같은 입력이면 바이트까지 같은 글이다.

- **출발점**은 앞 버전의 `exportDdl`이 만드는 DB다. 실제 DB가 다르면(특히 키의 이름) 문장이 실패할 수 있다.
- 테이블과 컬럼은 모델의 ID로 짝짓고, 남은 것은 물리명으로 짝짓는다. 테이블은 스키마와 이름을 나눠 견준다. 그래서 모델에서 바꾼 이름은 `RENAME`이다. 키와 외래 키는 컬럼으로 짝짓는다.
- 견주는 것: 테이블·컬럼·키·외래 키의 이름, 스키마, 타입, NOT NULL, 기본값, 주석, 키의 컬럼, 외래 키의 참조와 동작. 컬럼의 순서는 견주지 않는다(새 컬럼은 맨 뒤다).

### FR-02 문장의 차례

1. 없어지거나 길을 막는 외래 키, 키와 인덱스를 뗀다.
2. 이름을 바꾼다. 서로 맞바꾸거나 옮길 곳을 다른 것이 쓰고 있으면, 아무도 쓰지 않는 임시 이름을 거친다.
3. 새 테이블, 컬럼(타입, 기본값, NOT NULL), 키, 주석.
4. 데이터를 잃는 `DROP`(주석).
5. 외래 키를 단다.

- 그대로인 외래 키도 딛고 선 키나 컬럼의 타입이 바뀌면 뗐다가 다시 단다.
- PostgreSQL은 `BEGIN`과 `COMMIT`으로 감싼다. MySQL은 문장마다 확정되어 감쌀 수 없고, 글에 그렇게 적는다.

### FR-03 데이터를 잃는 것

- 테이블과 컬럼의 `DROP`은 `-- `로 시작하는 주석이다. 앞의 `-- `를 지우면 실행된다.
- 없어질 것의 이름을 다른 것이 쓰면, 없어질 것의 이름을 `<이름>_old`로 바꿔 둔다. PostgreSQL에서는 인덱스와 테이블이 이름을 나눠 쓰므로 인덱스의 이름도 본다.
- PostgreSQL의 IDENTITY는 종류만 바뀌면 `SET GENERATED`로 고쳐 번호가 이어진다. 새로 붙이면 `setval`로 있는 값의 다음부터 센다.

### FR-04 주의(`warnings`)

글 안에도 `-- warning: `으로 그 문장 앞에 있다.

| `code` | 뜻 |
| --- | --- |
| `drop-table`, `drop-column` | 주석으로 둔 `DROP`이다 |
| `kept-not-null` | 지우기 전까지 새 행에 값이 있어야 하는 컬럼이다 |
| `add-not-null` | 기본값 없는 새 NOT NULL 컬럼. 행이 있으면 실패하거나 빈 값이 찬다 |
| `set-not-null` | NOT NULL이 된다. 빈 행이 있으면 실패한다 |
| `length-reduced`, `type-changed` | 넘치거나 바꿀 수 없는 값이 있으면 실패한다. PostgreSQL에서 길이가 있는 문자 타입으로는 `USING` 없이 바꾼다(캐스트를 적으면 오류 없이 잘린다) |
| `values-cut` | 오류 없이 값이 반올림되거나 일부가 사라진다(소수를 정수로, 일시를 날짜로, `double`을 `real`로) |
| `time-zone` | 시간대가 있는 일시와 없는 일시 사이. 실행하는 세션의 시간대로 읽거나 쓴다 |
| `zeros-added` | PostgreSQL의 `bit(n)`이 길어진다. 오른쪽에 0이 붙는다 |
| `add-unique`, `add-foreign-key` | 겹치는 값, 부모 없는 행이 있으면 실패한다 |
| `auto-increment` | 자동 증가가 생기거나 없어진다 |
| `name-in-use` | 없어질 것의 이름을 바꿔 두었다 |
| `prerequisite` | 새 스키마나 사용자 타입. 초안은 만들지 않는다 |

### FR-05 명령줄: `erdmaker export alter <a> [<b>] --dialect <mysql|postgresql>`

- `<a>`와 `<b>`(없으면 현재 폴더)는 `erdmaker diff`와 같이 폴더나 Git 버전이다. 양쪽에 모델이 하나씩이어야 한다.
- 초안은 stdout, 주의는 stderr에 `warning: <문구> [<code>]`다. 양쪽 DDL의 경고도 함께 낸다. 문제의 줄은 앞에 `<쪽>: `이 붙는다.
- 종료 코드: 0 초안을 썼다(바꿀 것이 없어도), 1 어느 쪽에 검증·내보내기 오류가 있다, 2 하지 못했다. 1과 2면 stdout은 비어 있다.

### FR-06 화면

"변경 내역" 탭에서 버전과 비교하거나 변경안을 미리 볼 때, 요약 띠의 "ALTER 초안"(`compare-alter`)이 대화상자(`dialog-alter`)를 연다. DBMS를 고르고, 글을 복사하거나 `<모델>.alter.<방언>.sql`로 받는다. 주의는 한국어다(`src/view/alter.ts`). 뒤 버전의 DDL 경고도 함께 보인다.

## 2. 수용 기준

- AC-1: 앞 버전의 DDL로 만든 실제 DB에 초안을 (주석까지 풀어) 실행하면, 뒤 버전의 DDL로 만든 DB와 컬럼·키·인덱스·이름·주석이 같다. 무작위로 고친 모델에서 앞뒤 양쪽으로 본다.
- AC-2: 초안을 그대로 실행하면 행이 하나도 사라지지 않는다.
- AC-3: 이름을 바꾼 테이블과 컬럼은 `RENAME`이다.
- AC-4: 화면과 명령줄의 글이 같은 함수에서 나온다.

시험은 `packages/core/src/testing/ddl-alter/alter.dbtest.ts`(실제 DB. `pnpm test:db`와 CI), `packages/core/src/ddl-alter/alter.test.ts`, `packages/cli/src/export-alter.test.ts`, `packages/web/src/ui/Changes.test.tsx`, `packages/web/e2e/compare.spec.ts`다.

## 3. 결정

| 정할 것 | 고른 것 | 이유 |
| --- | --- | --- |
| 실행 | 하지 않는다 | DB에 접속하지 않는다. 사람이 확인하고 돌린다 |
| 테이블·컬럼의 `DROP` | 주석 | 되돌릴 수 없다 |
| 인덱스·키·외래 키의 `DROP` | 그대로 실행 | 데이터를 잃지 않고, 떼지 않으면 뒤의 문장이 막힌다 |
| `DdlDialect`에 `ALTER`를 더하기 | 따로 둔다(`ddl-alter/words.ts`) | 셋째 방언을 만든 사람의 코드가 깨지지 않는다 |
| 데이터 옮기기, 무중단 절차 | 넣지 않는다 | 업무마다 다르다. 주의로 알린다 |

## 4. 알려진 한계

- 뷰, 트리거, CHECK, 생성 컬럼, 파티션을 모른다. 그것이 쓰는 컬럼을 바꾸면 실패할 수 있다.
- 모델에 키 이름을 적지 않으면 모델이 만든 이름(`<테이블>_<키 ID>`)으로 본다. DB의 이름이 다르면 그 문장을 고쳐야 한다.
- PostgreSQL의 `serial`을 떼면 쓰던 시퀀스가 남는다.
- MySQL의 큰 테이블에서 걸리는 시간과 잠금은 알려 주지 않는다.
