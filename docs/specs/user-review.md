# 사용자 검수에서 나온 편집의 빈틈 (user-review)

2026-12-25의 [사용자 관점 검수](../analysis/user-review.md)에서 나온 것 가운데 편집과 DDL의 규칙을 바꾼 것이다. 번호(U-…)는 그 문서의 것이다.

## 1. 규칙

### FR-01 타입을 바꾸면 DDL에도 반영된다 (U-01, U-04)

- 속성의 타입이나 도메인을 바꾸면 전 타입의 `physical.types`를 같은 명령에서 지운다. 화면은 지운 것을 토스트로 알린다. 도메인의 타입과 `physicalTypes`도 같다.
- 사전이 도메인을 채울 때, 속성에 제 DBMS 타입이 있으면 채우지 않는다.
- MCP의 `update_attribute`와 `update_domain`도 같다. 같은 호출에서 DBMS 타입을 적었거나 지웠으면 그대로 둔다. 부모에서 온 외래 키 속성은 건드리지 않는다.
- 타입 칸은 SQL 타입도 받는다. 읽는 법은 [F10 부록 C.3](./canvas-edit-entity-appendix.md)이다.

### FR-02 속성 폼에서 더 고친다 (U-03)

- **DBMS 타입**: 모델의 `targets`마다 한 칸(`attr-field-type-<dbms>`). 비우면 논리 타입에서 만든다.
- **기본값**(`attr-field-default`): 글이나 수를 그대로 적는다. `=CURRENT_TIMESTAMP`처럼 `=`로 시작하면 식이고, 따옴표로 감싸면 언제나 글이다.
- **허용값**(`attr-field-values`): 한 줄에 하나, `값: 뜻`.

### FR-03 키와 인덱스 (U-03)

- 속성 탭의 "고유 키와 인덱스"에서 인덱스(`inversion`)와 고유 키(`alternate`)를 만들고 고치고 지운다. 컬럼의 순서는 고른 차례다. 기본 키는 전처럼 표의 체크 상자다.
- 명령은 코어의 `key.create`·`key.update`·`key.delete` 하나다.

### FR-04 새 모델 (U-02)

- 시작 화면과 "모델이 없습니다" 화면의 "새 모델 만들기"(`new-model`)가 이름과 DBMS를 묻고, 고른 빈 폴더에 `model.yaml`을 쓰고 연다. `.git`만 있는 폴더는 빈 폴더로 본다.

### FR-05 주제영역 (U-08)

- 모델 탭의 "주제영역 관리"(`areas-manage`)에서 만들고, 이름과 묶음을 고치고, 지운다. 지워도 엔터티는 남는다.

### FR-06 DDL이 만들지 않는 것 (U-05)

- `ddlPrerequisites(model, dialect)`가 DDL이 쓰지만 만들지 않는 스키마(`public` 말고)와 PostgreSQL의 사용자 타입을 낸다. DDL 글은 바뀌지 않는다.
- 화면은 글 위에, 명령줄은 stderr의 `note:` 줄로, MCP `generate_ddl`은 `prerequisites`로 알린다. 종료 코드는 그대로다.

### FR-07 작은 것 (U-24, U-25)

- MCP는 모르는 필드의 이름을 오류에 적는다.
- `erdmaker --help`(`-h`, `help`)는 여러 줄 도움말을 stdout에 내고 종료 0이다.

## 2. 수용 기준

- AC-1: DDL을 가져와 타입, 기본값, 인덱스를 화면에서 고치고 내보내면 셋이 DDL에 있다.
- AC-2: 빈 폴더에서 모델, 주제영역, 엔터티를 화면만으로 만들고 `erdmaker validate`가 종료 0이다.

시험은 `packages/web/e2e/ddl.spec.ts`, `packages/web/src/ui/UserReview.test.tsx`, `packages/web/src/view/user-review.test.ts`, `packages/core/src/ddl/prerequisites.test.ts`다.

## 3. 결정

| 정할 것 | 고른 것 | 이유 |
| --- | --- | --- |
| 옛 DBMS 타입 | 지우고 알린다 | 남기면 DDL이 고친 타입과 다르게 조용히 나온다. 되돌리기는 한 번이다 |
| 코어의 `attribute.update` | 바꾸지 않는다 | 저장된 명령과 변경안의 뜻이 바뀐다. 화면과 MCP의 도구가 명령에 `unset`을 넣는다 |
| 스키마를 DDL에 넣기 | 넣지 않고 알린다 | 같은 글이 바이트까지 같다는 약속과 권한이 없는 DB를 지킨다 |
