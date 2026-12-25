# F08 `mcp-server` 스펙 부록

[mcp-server.md](./mcp-server.md)의 부록이다. A는 도구의 입력, B는 결과, C는 오류의 코드와 문구, D는 수용 시나리오와 변경안 파일의 예, E는 등록 예와 서버의 안내 글이다. 본문의 `FR-`와 `AC-`를 그대로 가리킨다.

## A. 도구의 입력

입력은 모두 JSON 객체이고 표에 없는 키는 `invalid-input`이다(`additionalProperties: false`). "필수"가 아닌 필드는 생략한다(`null`을 받지 않는다). 설명 글(`description`)은 영어로 쓴다.

### A.0 공통 필드

| 필드                   | 받는 도구   | 값                     | 뜻                                                                                            |
| ---------------------- | ----------- | ---------------------- | --------------------------------------------------------------------------------------------- |
| `model`                | 전부        | 글, 1~4096자           | 연 폴더 기준의 모델 폴더(연 폴더 자신은 `.`). 모델이 하나면 생략한다(FR-02)                   |
| `changeset`            | 전부        | 형식의 ID 패턴의 글    | 읽기·검증·생성 도구: 얹어 볼 변경안. 편집 도구: 이을 변경안. `apply_changeset`: 적용할 변경안 |
| `newChangeset`         | 편집 넷     | 불리언                 | `true`면 새 변경안을 만든다. `changeset`과 함께 주지 못한다                                   |
| `title`, `description` | 편집 넷     | 글, 1~200자 / 1~2000자 | 변경안의 `title`, `description`을 이 값으로 바꾼다                                            |
| `limit`, `cursor`      | 나누는 도구 | 정수 / 글              | FR-10                                                                                         |

`limit`, `startLine`, `maxLines`의 스키마에는 아래 표의 기본값을 JSON Schema의 `default`로 적는다(주석 키워드라 검사에 상관없다. 값이 없으면 처리기가 같은 기본값을 쓴다).

도구의 `annotations`:

| 도구                                                                                                                               | `readOnlyHint` | `destructiveHint` | `idempotentHint` |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------- | ---------------- |
| `list_entities`, `get_entity`, `search_model`, `get_subject_area`, `lookup_term`, `validate_model`, `check_naming`, `generate_ddl` | `true`         |                   | `true`           |
| `create_entity`, `add_attribute`, `create_relationship`, `rename`                                                                  | `false`        | `false`           | `false`          |
| `apply_changeset`                                                                                                                  | `false`        | `true`            | `false`          |

편집 넷의 `destructiveHint`는 자동 적용이 켜져 있으면 `true`로 등록한다(그때는 모델 파일을 쓴다).

### A.1 읽기 도구

| 도구               | 필드          | 값                                    | 필수 | 뜻                                                                       |
| ------------------ | ------------- | ------------------------------------- | ---- | ------------------------------------------------------------------------ |
| `list_entities`    | `subjectArea` | ID                                    |      | 그 주제영역의 엔터티만                                                   |
|                    | `limit`       | 1~500, 기본 100                       |      |                                                                          |
|                    | `cursor`      | 글                                    |      |                                                                          |
| `get_entity`       | `entity`      | ID                                    | 예   | 엔터티 ID                                                                |
| `search_model`     | `query`       | 글, 1~200자                           | 예   | 찾을 글                                                                  |
|                    | `kinds`       | 아래 종류의 배열, 1개 이상, 겹침 없음 |      | 기본은 전부                                                              |
|                    | `limit`       | 1~200, 기본 50                        |      |                                                                          |
|                    | `cursor`      | 글                                    |      |                                                                          |
| `get_subject_area` | `subjectArea` | ID                                    |      | 없으면 주제영역의 목록                                                   |
|                    | `limit`       | 1~500, 기본 100                       |      | `subjectArea`가 있을 때의 엔터티 행                                      |
|                    | `cursor`      | 글                                    |      |                                                                          |
| `lookup_term`      | `name`        | 글, 0~1000자                          | 예   | 논리명. 빈 글과 긴 글의 처리는 `namingFor`의 것이다(`blank`, `too-long`) |
|                    | `term`        | ID                                    |      | 속성에 적힌 용어 ID                                                      |

`search_model`의 종류와 보는 글(이 순서가 결과의 종류 순이다):

| `kinds`의 값   | 대상     | `id` | 이름(`name`) | 물리 쪽 이름(`physicalName`)                                                             | `definition` |
| -------------- | -------- | ---- | ------------ | ---------------------------------------------------------------------------------------- | ------------ |
| `entity`       | 엔터티   | `id` | `name`       | `physical.name`                                                                          | `definition` |
| `attribute`    | 속성     | `id` | `name`       | `physical.name`                                                                          | `definition` |
| `relationship` | 관계     | `id` | `name`       | `physical.name`                                                                          | `definition` |
| `subjectArea`  | 주제영역 | `id` | `name`       |                                                                                          | `definition` |
| `word`         | 단어     | `id` | `name`       | `abbreviation`, `englishName`(둘 중 하나가 맞으면. 행의 `physicalName`은 `abbreviation`) | `definition` |
| `term`         | 용어     | `id` | `name`       | `physicalName`                                                                           | `definition` |
| `domain`       | 도메인   | `id` | `name`       |                                                                                          | `definition` |

글이 아닌 값과 없는 값은 보지 않는다. `matched`에는 `id`, `name`, `physicalName`, `definition` 가운데 맞은 것을 이 순서로 적는다.

### A.2 편집 도구

명령의 필드는 `commandSchemas`의 해당 항목에서 가져오며(결정 2) 규칙은 F03·F04의 부록 A다. 아래는 이름만 적는다.

| 도구                  | 명령에서 온 필드                                                                                                                                                                                                             | 덧필드                                                                                                                                                                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_entity`       | `entity.create`의 것: `name`(필수), `id`, `definition`, `note`, `scope`, `nameSource`, `physical`(`name`, `schema`), `ext`, `subjectArea`                                                                                    | `attributes`: 1~200개의 배열. 항목은 `attribute.create`의 필드에서 `entity`와 `before`를 뺀 것(`name` 필수, `id`, `definition`, `note`, `scope`, `term`, `domain` 또는 `dataType`, `nullable`, `default`, `validValues`, `physical`(`name`, `types`), `nameSource`, `ext`)과 `primaryKey`(불리언) |
| `add_attribute`       | `attribute.create`의 것: `entity`(필수), `name`(필수), `id`, `definition`, `note`, `scope`, `term`, `domain` 또는 `dataType`, `nullable`, `default`, `validValues`, `physical`, `nameSource`, `ext`, `before`                | `primaryKey`(불리언)                                                                                                                                                                                                                                                                              |
| `create_relationship` | `relationship.create`의 것: `kind`(필수), `parent`(필수), `child`(필수), `id`, `name`, `definition`, `verbPhrase`, `cardinality`, `parentKey`, `referentialIntegrity`, `resolvedBy`, `scope`, `physical`, `ext`, `rolenames` | 없음                                                                                                                                                                                                                                                                                              |
| `rename`              | 없음(아래)                                                                                                                                                                                                                   | `kind`, `id`, `entity`, `name`, `physicalName`                                                                                                                                                                                                                                                    |

`rename`의 필드:

| 필드           | 값                                                             | 필수            | 뜻                                                                             |
| -------------- | -------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------ |
| `kind`         | `entity`, `attribute`, `key`, `relationship`, `subjectArea`    | 예              | 대상의 종류                                                                    |
| `id`           | ID                                                             | 예              | 대상의 ID                                                                      |
| `entity`       | ID                                                             | 속성·키일 때    | 그 속성이나 키가 든 엔터티                                                     |
| `name`         | 글(스키마는 `{ type: 'string' }`. 종류마다의 길이 규칙은 아래) | 둘 중 하나 이상 | 새 논리명                                                                      |
| `physicalName` | 1자 이상의 글                                                  |                 | 새 물리명(테이블, 컬럼, 인덱스, FK 제약의 이름). `subjectArea`에는 주지 못한다 |

| `kind`         | 명령                                            |
| -------------- | ----------------------------------------------- |
| `entity`       | `{ type: 'entity.update', id, set }`            |
| `attribute`    | `{ type: 'attribute.update', entity, id, set }` |
| `key`          | `{ type: 'key.update', entity, id, set }`       |
| `relationship` | `{ type: 'relationship.update', id, set }`      |
| `subjectArea`  | `{ type: 'subjectArea.update', id, set }`       |

`set`은 `name`만 주면 `{ name }`, `physicalName`만 주면 `{ physical: { name: physicalName } }`, 둘 다 주면 `{ name, physical: { name: physicalName } }`이다.

`name`의 종류마다의 규칙(엔터티·속성·주제영역은 1자 이상, 키·관계는 빈 글도 된다)은 도구의 스키마가 아니라 코어가 본다. 한 스키마로 종류마다 `minLength`를 달리 적으려면 조건 키워드가 필요하고, 코어가 같은 규칙을 이미 본다. 그래서 엔터티의 빈 이름은 `invalid-input`이 아니라 코어의 `invalid-command`다: 변경안이 없을 때 `rename { "kind": "entity", "id": "tag", "name": "" }`는 `commands[0]: /set/name must NOT have fewer than 1 characters`, `index: 0`, `command`가 그 `entity.update`다(분석 단계에서 받은 문구. `index`는 최종 묶음 안의 색인이다).

### A.3 `apply_changeset`

`model`, `changeset`뿐이다(A.0).

### A.4 검증과 생성 도구

| 도구             | 필드        | 값                                                                                           | 필수 | 뜻                |
| ---------------- | ----------- | -------------------------------------------------------------------------------------------- | ---- | ----------------- |
| `validate_model` | `limit`     | 1~500, 기본 100                                                                              |      | `issues`의 쪽     |
|                  | `cursor`    | 글                                                                                           |      |                   |
| `check_naming`   | `kinds`     | `unknown-word`, `term`, `abbreviation`, `domain`, `unassessable`의 배열, 1개 이상, 겹침 없음 |      | 기본은 전부       |
|                  | `limit`     | 1~500, 기본 100                                                                              |      | `violations`의 쪽 |
|                  | `cursor`    | 글                                                                                           |      |                   |
| `generate_ddl`   | `dialect`   | `ddlDialects`의 키(`mysql`, `postgresql`)                                                    | 예   | 방언              |
|                  | `startLine` | 1 이상의 정수, 기본 1                                                                        |      | 첫 줄의 번호      |
|                  | `maxLines`  | 1~2000, 기본 500                                                                             |      | 낼 줄 수          |

`search_model.kinds`와 `check_naming.kinds`의 스키마는 `{ type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: [...] } }`다. 항목에 `type: 'string'`이 있어야 한다: 없으면 Ajv의 `uniqueItems`가 모든 쌍을 깊이 견주어 긴 배열에서 제곱 시간이 걸리고(대기열을 막는다) 아주 깊은 배열에서 `RangeError`를 던진다. 받은 문구(Ajv 8.20.0 자신의 것): 겹친 항목은 `/kinds must NOT have duplicate items (items ## 1 and 0 are identical)`(Ajv가 배열을 뒤에서부터 보아 먼저 본 색인을 앞에 적는다), 글이 아닌 항목은 `/kinds/0 must be equal to one of the allowed values`(`type`과 `enum`의 두 오류 가운데 코드 단위 순의 첫 것).

### A.5 고치고 지우는 도구 (2026-12-23)

편집 도구이고 봉투(A.0), 변경안에 잇기, 자동 적용, 결과의 모양(B.2)이 A.2의 넷과 같다. 필드는 `commandSchemas`의 그 명령에서 `type`만 뺀 것이다(결정 2). `unset`의 항목에는 `type: string`을 더한다(Ajv가 겹침을 해시로 보게. 뜻은 같다).

| 도구 | 명령 | 덧필드 |
| --- | --- | --- |
| `update_entity` | `entity.update` | |
| `update_attribute` | `attribute.update`(`set`이나 `unset`이 있을 때) | `primaryKey`: PK의 끝에 넣거나(`true`. PK가 없으면 `key.create`) 뺀다(`false`. 비면 `key.delete`). `before`: `attribute.move`. 이 차례로 만든다 |
| `update_relationship` | `relationship.update` | |
| `create_key`, `update_key` | `key.create`, `key.update` | |
| `create_subject_area` | `subjectArea.create` | |
| `update_subject_area` | `subjectArea.update` | `addEntities`, `removeEntities`: `subjectArea.addEntities`·`removeEntities` |
| `create_subtype` | `subtype.create`. 코어가 만든 멤버 ID도 명령의 `members`에 적는다 | |
| `update_subtype` | `subtype.update` | `addMembers`(항목은 `subtype.create`의 `members`와 같다), `removeMembers`(멤버 ID). 더하기가 먼저다(마지막 멤버가 빠지면 묶음이 지워진다) |
| `create_word`·`update_word`, `create_term`·`update_term`, `create_domain`·`update_domain` | `word.*`, `term.*`, `domain.*` | |
| `delete_object` | `<kind>.delete` | `kind`(필수): `entity`, `attribute`, `key`, `relationship`, `subjectArea`, `subtype`, `word`, `term`, `domain`. `id`(필수). `entity`: `attribute`와 `key`일 때만, 그때는 필수 |

- `result`: 바뀐 객체를 A.2의 넷처럼 싣는다(`entity`, `relationship`과 `child`, `subjectArea`, `subtype`, `word`, `term`, `domain`). `delete_object`는 `deleted: { kind, id, entity? }`이고, 속성이나 키를 지웠으면 남은 `entity`도 싣는다. 함께 지워지거나 바뀌는 파일은 `pending`에 있다.
- `invalid-input`(스키마 밖의 규칙): 고칠 것이 하나도 없는 `update_*`는 `<도구> needs one of <필드들>`, `delete_object`의 `entity`는 `rename`과 같은 두 문구, `update_attribute`가 `primaryKey`만 받았는데 이미 그대로면 `attribute "<id>" is already in the primary key of "<entity>"`(또는 `not in`).
- 지우기의 연쇄와 거부는 코어의 것이다(F03 FR-07, F04 FR-06, F05 FR-02): 엔터티를 지우면 그 관계와 이주된 속성이 함께 없어지고, 쓰이는 도메인·단어·용어는 `validation`으로 거부된다.
- 한계: 변경안 안에서 생겼다가 뒤 명령으로 사라진 이주 속성은 기록(FR-04)에 없다. 그 사이의 명령이 그 속성을 고쳤고 적용 전에 밖에서 같은 ID의 속성이 생기면, 적용은 거부되거나 그 속성을 고칠 수 있다.

## B. 결과

성공한 호출의 `structuredContent`다. 모든 결과의 첫 키는 `model: { dir, id, name }`이다. 다른 것은 `changeset` 없는 `validate_model` 하나다(FR-02의 예외): `model`을 주지 않았으면 `model` 키가 없고, 주었으면 `model: { dir }`뿐이다(`id`와 `name`이 없다). 값이 없는 선택 키는 싣지 않는다. 키는 `model` 다음에 아래 표에 적은 차례로 놓인다(행과 항목 객체의 키도 적은 차례다).

`changeset`을 준 호출의 결과에 든 `Issue`, `NamingViolation`, `DdlIssue`에는 `line`과 `column`이 없다(FR-02의 자리). 도구 오류의 `issues`도 같다.

### B.1 읽기 도구

| 도구                        | 키                                                                                                                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `list_entities`             | `total`, `entities`: 행의 배열, `nextCursor`                                                                                                                                                                                                     |
| `get_entity`                | `file`, `entity`: 저장된 데이터, `relationships`: `{ id, kind, parent, child, name }`의 배열(`id` 순), `subtypes`: `{ id, supertype, member }`의 배열(`id` 순. `member`는 이 엔터티가 멤버일 때 그 멤버의 `id`), `subjectAreas`: ID의 배열(정렬) |
| `search_model`              | `total`, `results`: `{ kind, id, entity, name, physicalName, matched }`의 배열, `nextCursor`                                                                                                                                                     |
| `get_subject_area`(ID 있음) | `file`, `subjectArea`: `{ id, name, group, order, definition }`, `hasLayout`, `total`, `entities`: 행의 배열, `missing`: 모델에 없는 엔터티 ID의 배열(있을 때만), `nextCursor`                                                                   |
| `get_subject_area`(ID 없음) | `areaGroups`: `{ id, name, definition }`의 배열, `subjectAreas`: `{ id, name, group, order, entities }`의 배열(`entities`는 수)                                                                                                                  |
| `lookup_term`               | `naming`: `namingFor`의 답(`status`, `candidates`, `truncated`, `unmatched`), `domains`: 도메인 ID → 그 항목의 데이터                                                                                                                            |

엔터티 **행**: `{ id, name, physicalName, schema, scope, attributes }`. `physicalName`은 `physical.name`, `schema`는 `physical.schema`, `scope`는 적힌 값, `attributes`는 속성 수다.

예: 예제에서 `lookup_term { "name": "고객번호" }`의 `naming`은 `{ "status": "term", "candidates": [{ "term": "cust_no", "words": ["cust", "no"], "physicalName": "CUST_NO", "domain": "number" }], "truncated": false, "unmatched": [] }`이고 `domains`에 `number`가 있다. `{ "name": "배송번호" }`는 `{ "status": "unmatched", "candidates": [], "truncated": false, "unmatched": ["배송"] }`이다. `search_model { "query": "주문" }`의 `total`은 11이다(엔터티 3, 속성 4, 주제영역 1, 단어 1, 용어 2. 속성은 `order`의 `ord_dtm`·`ord_no`·`total_amt`와 `order_item`의 `ord_no`이고, "주문"이 든 관계의 `verbPhrase`는 A.1의 표가 보지 않는다. 분석 단계의 시제품에서 받은 수다).

### B.2 편집 도구

| 키                   | 자동 적용 꺼짐                             | 자동 적용 켜짐                   |
| -------------------- | ------------------------------------------ | -------------------------------- |
| `applied`            | `false`                                    | `true`                           |
| `changeset`          | `{ id, file, commands, created }`          | 없음                             |
| `added`              | 이번에 이은 명령(ID가 적힌 것)의 배열      | 실행한 명령의 배열(ID가 적힌 것) |
| `pending`            | `{ change, kind, id, file }`의 배열(FR-05) | 없음                             |
| `written`, `removed` | 없음                                       | `writeChanges`가 돌려준 경로     |
| `issues`             | 없음                                       | `{ errors, warnings }`           |
| `result`             | 아래                                       | 아래                             |

`pending`의 `kind`는 `entity`, `relationship`, `subtype`, `subjectArea`, `layout`, `dictionary`다.

`changeset.file`은 변경안 파일의 **연 폴더 기준** 경로다(문제의 `file`, `pending`의 `file`, `written`과 같은 기준). 연 폴더가 모델 폴더 자신이면 `.erdmaker/changesets/<id>.json`(D의 4), 한 단계 위면 `shop/.erdmaker/changesets/<id>.json`이다.

`result`(보기에서 읽은, 명령을 얹은 뒤의 데이터):

| 도구                             | `result`                                                                                                                                            |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_entity`, `add_attribute` | `{ entity: <그 엔터티의 데이터> }`                                                                                                                  |
| `create_relationship`            | `{ relationship: <그 관계의 데이터>, child: <자식 엔터티의 데이터> }`. 다대다면 `child`가 없다                                                      |
| `rename`                         | `entity`: `{ entity }`. `attribute`·`key`: `{ entity: <든 엔터티의 데이터> }`. `relationship`: `{ relationship }`. `subjectArea`: `{ subjectArea }` |

### B.3 `apply_changeset`

`{ model, applied: true, changeset, commands, written, removed, issues: { errors, warnings } }`.

### B.4 검증과 생성 도구

| 도구             | 키                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `validate_model` | `ok`, `errors`, `warnings`, `models`: `{ dir, errors, warnings, counts }`의 배열(항목의 `errors`·`warnings`는 그 모델의 문제만 센 것이고 프로젝트 문제는 맨 위의 수에만 든다. `counts`는 `validateProject`의 `ModelCounts`. `changeset`을 얹었으면 보기에서 같은 방식으로 센 것), `total`, `issues`: `Issue`의 배열, `nextCursor`. `changeset`을 주었으면 `model: { dir, id, name }`이 있다. `changeset` 없이 `model`을 주었으면 `model: { dir }`이다(`model.yaml`이 읽히든 아니든 같다. 읽지 못한 모델도 `models`에 항목이 있고 `issues`에 `model.yaml`의 문제가 있다). 둘 다 안 주었으면 `model`이 없다 |
| `check_naming`   | `checked`, `compliant`, `unassessable`, `rate`(코어가 `null`을 줄 때, 곧 `checked`가 0일 때는 없다), `violationCount`, `total`, `violations`: `NamingViolation`의 배열, `nextCursor`                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `generate_ddl`   | `dialect`, `totalLines`, `startLine`, `lines`, `nextLine`, `counts`, `warnings`: `DdlIssue`의 배열(100개까지), `warningTotal`, `text`                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

예: 예제에서 `validate_model {}`은 `{ "ok": true, "errors": 0, "warnings": 0, "models": [{ "dir": ".", … "counts": { "entities": 10, "relationships": 11, "subtypes": 1, "subjectAreas": 3, "layouts": 2, "words": 5, "terms": 4, "domains": 8 } }], "total": 0, "issues": [] }`(연 폴더가 예제 폴더일 때)이다. `check_naming {}`은 `checked: 27`, `compliant: 4`, `unassessable: 0`, `rate: 14.8`, `violationCount: 23`, `total: 23`이다(`CLAUDE.md`에 적힌 `erdmaker check-naming`의 수). `generate_ddl { "dialect": "postgresql" }`은 `totalLines: 182`, `lines: 182`, `nextLine`이 없고 `text`가 `packages/core/src/ddl/golden/shop.postgresql.sql`과 바이트까지 같다(6,560바이트). `mysql`은 137줄·4,767바이트다. 사본 둘(`a`, `b`)을 둔 폴더에서 `a/model.yaml`이 `id: shop`·`name: 3` 두 줄이면 `validate_model { "model": "a" }`는 `{ "model": { "dir": "a" }, "ok": false, "errors": 5, "warnings": 0, "models": [{ "dir": "a", "errors": 5, … }], "total": 5, "issues": [<a/model.yaml의 schema 오류 둘>, <R12 셋>] }`이다(2026-12-01에 `validateProject`에서 받은 수). 멀쩡한 `b`를 고른 `validate_model { "model": "b" }`의 `model`도 `{ "dir": "b" }`뿐이다.

## C. 오류

### C.1 코드

**다시 실행의 거부**: `changeset`을 받은 호출은 무엇이든 그 변경안을 다시 실행한다(FR-04. 편집 넷의 잇기 전 실행, `apply_changeset`, `changeset`을 준 읽기·검증·생성 도구 여덟). 같은 실행이므로 아래 "코어의 것" 여섯 코드는 어느 것이든 그 호출에서 나올 수 있고, 그때는 `changeset`과 `stale: true`가 실린다(`invalid-command`는 `stale` 없이). 표의 "내는 도구"는 다시 실행 말고 **그 도구 자신의 일**에서 나오는 경우만 적는다. `apply_changeset`은 자신의 일이 다시 실행뿐이라 코어의 코드 칸에 따로 적지 않는다.

코어의 것(글자와 문구가 코어 그대로다):

| `code`             | 나온 곳                                                                                                                                                                                                               | 내는 도구                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `invalid-command`  | `execute`의 입력 검사(F03 FR-03). 명령 1,000개 초과, 묶음 전체의 한도(FR-10), 빈 `commands`(손으로 쓴 변경안 파일)도 이것이다. 변경안의 명령만으로 한 실행에서 나오면 `changeset`은 싣고 `stale`은 싣지 않는다(FR-04) | 편집 넷(새 명령)                                                                                |
| `not-found`        | 명령의 대상이 없다(F03 FR-07). 읽기 도구가 못 찾은 엔터티·주제영역도 같은 문구로 낸다                                                                                                                                 | 편집 넷(새 명령의 대상), `list_entities`, `get_entity`, `get_subject_area`                      |
| `ambiguous-target` | 대상의 ID가 겹친다                                                                                                                                                                                                    | 위와 같다                                                                                       |
| `id-taken`         | 쓸 수 없는 `id`(F03 FR-05)                                                                                                                                                                                            | `create_entity`, `add_attribute`, `create_relationship`(새 명령. `rename`은 ID를 만들지 않는다) |
| `validation`       | 거부 규칙(F03 FR-04, F04 FR-09). `issues[].rule`이 `R01`~`R12`나 `schema`다                                                                                                                                           | 위와 같다                                                                                       |
| `internal`         | 코어의 `internal`, 그리고 서버 처리기의 예기치 못한 예외                                                                                                                                                              | 전부                                                                                            |

`nothing-to-undo`와 `nothing-to-redo`는 서버가 `undo`·`redo`를 부르지 않으므로 나오지 않는다.

서버의 것:

| `code`                | 뜻                                                                                                                                                                                                                                                                  | 내는 도구                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `invalid-input`       | 도구의 입력이 스키마나 덧규칙에 맞지 않는다                                                                                                                                                                                                                         | 전부                                         |
| `no-model`            | 연 폴더에 모델이 없다                                                                                                                                                                                                                                               | 전부                                         |
| `model-required`      | 모델이 여럿인데 `model`이 없다                                                                                                                                                                                                                                      | `validate_model`(`changeset` 없이)을 뺀 전부 |
| `model-not-found`     | `model`이 찾은 모델 폴더가 아니다                                                                                                                                                                                                                                   | 전부                                         |
| `model-unreadable`    | `model.yaml`이 없거나 읽히지 않았다                                                                                                                                                                                                                                 | `validate_model`(`changeset` 없이)을 뺀 전부 |
| `model-invalid`       | 보기의 문제(읽을 때의 문제와 검증의 문제. FR-02)에 오류가 있어 하지 않았다. `issues`는 그 오류만이고(경고는 싣지 않는다) `issues[].rule`이 코어의 `Issue`의 것이다                                                                                                  | `check_naming`, `generate_ddl`               |
| `changeset-not-found` | 가리킨 변경안 파일이 없거나 가리킬 것이 없다                                                                                                                                                                                                                        | `changeset`을 받는 전부                      |
| `changeset-invalid`   | 변경안 파일이 FR-03의 검사에 걸렸다                                                                                                                                                                                                                                 | 위와 같다                                    |
| `changeset-stale`     | 변경안의 명령은 실행됐지만 기록 확인에 걸렸다(FR-04): 이주로 생긴 속성이 변경안을 받을 때의 것(`generated`)과 다르거나, 코어가 스스로 만든 키가 그때의 것(`generatedKeys`)과 다르다. `changeset`, `stale: true`, 어긋난 항목(`generated`나 `generatedKey`)을 싣는다 | 위와 같다                                    |
| `export-failed`       | 오류 없는 보기에서 내보내기에 오류가 있어 글이 없다. `issues`는 오류인 `DdlIssue`만이고(`model-invalid`와 같이 경고는 싣지 않는다. FR-09) `issues[].code`가 `DdlIssue`의 것이다                                                                                     | `generate_ddl`                               |
| `io`                  | 어댑터가 실패했다                                                                                                                                                                                                                                                   | 전부                                         |

### C.2 서버의 문구

`<…>`는 값이다. 목록은 10개까지 쉼표와 공백으로 잇고 더 있으면 `, …`를 붙인다. 모델 폴더는 연 폴더 자신을 `.`으로 적는다. `invalid-input`은 스키마의 문구가 먼저이고, 스키마를 지난 입력에서만 아래 서버의 문구를 적힌 차례로 보아 처음 걸린 것 하나다(FR-11).

| `code`                | 문구                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid-input`       | 스키마: `<instancePath 또는 "/"> <Ajv 메시지>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
|                       | `changeset and newChangeset cannot be given together`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
|                       | `rename needs name or physicalName`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
|                       | `rename of <kind> needs entity`(속성, 키) / `rename of <kind> does not take entity`(나머지)                                                                                                                                                                                                                                                                                                                                                                                                                                              |
|                       | `rename of subjectArea does not take physicalName`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|                       | `cursor is not one this tool gave`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `not-found`           | 읽기 도구(코어의 문구 그대로, `index` 없음): `entity "<id>" does not exist` / `subject area "<id>" does not exist`                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ambiguous-target`    | 읽기 도구(같다): `entity "<id>" is not unique in the model` / `subject area "<id>" is not unique in the model`(`packages/core/src/command/find.ts`)                                                                                                                                                                                                                                                                                                                                                                                      |
| `no-model`            | `No model found in the opened folder`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `model-required`      | `Several models (<n>): <폴더들>; pass "model"`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `model-not-found`     | `No model at "<model>". Models: <폴더들>`(모델이 하나도 없으면 `no-model`이 먼저다)                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `model-unreadable`    | `Cannot read the model at <폴더>: <그 파일의 첫 문제의 message, 없으면 "model.yaml is missing">`                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `model-invalid`       | `The model has <n> validation error(s); see validate_model`(`<n>`은 보기의 문제 가운데 오류의 수. 읽지 못한 파일의 오류를 포함한다)                                                                                                                                                                                                                                                                                                                                                                                                      |
| `changeset-not-found` | `No changeset "<id>" for model "<폴더>". Pending: <ID들>` / 가리킨 것이 없을 때 `No open changeset for model "<폴더>". Pending: <ID들>`. 대기 중인 것이 없으면 `Pending: none`. `<ID들>`과 오류의 `changesets`는 ID의 코드 단위 순이다. `changeset` 없이 부른 `apply_changeset`과 편집 도구는 열린 변경안의 파일이 사라졌으면 열린 것이 없는 것으로 보고 맵에서 뺀다. 그래서 `apply_changeset {}`의 문구는 열린 것이 없을 때와 같은 `No open changeset …`이다(FR-07의 1). 오류의 `changesets`는 언제나 있고 대기 중인 것이 없으면 `[]`다 |
| `changeset-invalid`   | `Changeset <id> is not JSON`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
|                       | `Changeset <id> is not an object`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
|                       | `Changeset <id> has version <JSON으로 적은 값, 없으면 "none">; this server reads version 1`                                                                                                                                                                                                                                                                                                                                                                                                                                              |
|                       | `Changeset <id>: unknown key "<키>"` / `Changeset <id>: <키> is missing` / `Changeset <id>: <키> must be <a string\|an object\|a list of objects>`(`author` 안의 키는 `author.<키>`). `generated`와 `generatedKeys`의 항목은 표의 다른 키를 다 본 뒤에 이 순서로 본다(아래 두 줄)                                                                                                                                                                                                                                                        |
|                       | `Changeset <id> is for model "<적힌 id>", not "<지금 id>"`                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
|                       | `Changeset <id>: generated[<색인>] must be an object with entity, attribute, relationship and parentAttribute`(`generated`의 항목이 객체가 아니거나, 네 키 가운데 빠진 것·글이 아닌 것·다른 키가 있을 때. `generated`가 배열이 아니면 위의 `generated must be a list of objects`)                                                                                                                                                                                                                                                        |
|                       | `Changeset <id>: generatedKeys[<색인>] must be an object with entity, key and kind`(`generatedKeys`의 항목이 객체가 아니거나, 세 키 가운데 빠진 것·글이 아닌 것·다른 키가 있을 때. 배열이 아니면 `generatedKeys must be a list of objects`)                                                                                                                                                                                                                                                                                              |
| `changeset-stale`     | `Changeset <id> no longer gives the same attribute ids: "<entity>.<attribute>" is not the attribute migrated from "<parentAttribute>" by "<relationship>"`(`generated`의 어긋난 첫 항목의 값)                                                                                                                                                                                                                                                                                                                                            |
|                       | `Changeset <id> no longer gives the same key ids: "<entity>.<key>" is not a <kind> key made by this changeset`(`generatedKeys`의 어긋난 첫 항목의 값. `generated`에 어긋난 것이 없을 때)                                                                                                                                                                                                                                                                                                                                                 |
| `export-failed`       | `The DDL was not generated: <n> error(s)`(`<n>`은 오류인 `DdlIssue`의 수)                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `io`                  | 그 오류의 문구(`Cannot save: …`, `Cannot write …` 등)를 500 코드 포인트에서 자른 것. `apply_changeset`의 5단계에서는 앞에 `The model was written, but the changeset file could not be removed: `를 붙인다                                                                                                                                                                                                                                                                                                                                |
| `internal`            | 예외의 문구를 500 코드 포인트에서 자른 것. 변경안 ID가 다섯 번 겹쳤을 때(FR-03)는 `Cannot choose a changeset id: 5 names were taken`, 패턴에 맞지 않는 변경안 ID(FR-03)는 `Not a changeset id: <JSON으로 적은 값>`. 잡은 값을 들여다볼 수 없으면 `unknown error`(FR-11)                                                                                                                                                                                                                                                                  |

### C.3 잘못된 입력의 예 (AC-04)

예제의 사본에서, 변경안이 없는 상태로 부른 것이다. 문구는 2026-12-01에 코어에서 받은 그대로다(`invalid-input`의 둘은 같은 스키마 조각을 Ajv 기본 설정으로 돌려 받았다). 분석 단계의 시제품(`Ajv2020`, `strict: false`)으로 MCP를 거쳐 부른 11줄도 `code`, `message`, `index`, `issues[0]`, `rolenameNeeds`가 글자까지 같았다.

| 호출                                                                                     | `code`                | `message`                                                                                                                         | `issues[0]`                                                                                                                                        |
| ---------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_entity {}`                                                                       | `invalid-input`       | `/ must have required property 'name'`                                                                                            |                                                                                                                                                    |
| `create_entity { "name": 3, "bogus": 1 }`                                                | `invalid-input`       | `/ must NOT have additional properties: "bogus"`(둘 가운데 코드 단위 순으로 첫 것. 다른 하나는 `/name must be string`)                     |                                                                                                                                                    |
| `add_attribute { "entity": "nope", "name": "x" }`                                        | `not-found`           | `commands[0]: entity "nope" does not exist` (`index: 0`)                                                                          |                                                                                                                                                    |
| `create_entity { "name": "배송", "id": "order" }`                                        | `id-taken`            | `commands[0]: entity id "order" is already used` (`index: 0`)                                                                     |                                                                                                                                                    |
| `create_entity { "name": "주문2", "physical": { "name": "ORDERS" } }`                    | `validation`          | `The command would break the model: shop/entities/orders.yaml: table name "ORDERS" is already used by "order" in the same schema` | `rule: R11`, `file: shop/entities/orders.yaml`, `path: /physical/name`                                                                             |
| `add_attribute { "entity": "order", "name": "메모", "domain": "nodomain" }`              | `validation`          | `The command would break the model: shop/entities/order.yaml: attribute "memo": unknown domain "nodomain"`                        | `rule: R02`, `path: /attributes/7/domain`                                                                                                          |
| `create_relationship { "kind": "non-identifying", "parent": "order", "child": "order" }` | `validation`          | `The command would break the model: relationship "order_order" needs a rolename for "order.ord_no": a self-reference needs one`   | `rule: R04`, `file: shop/relationships/order_order.yaml`. `rolenameNeeds: [{ "attribute": "ord_no", "needed": true, "reason": "self-reference" }]` |
| `rename { "kind": "attribute", "id": "ord_no", "name": "주문 번호" }`                    | `invalid-input`       | `rename of attribute needs entity`                                                                                                |                                                                                                                                                    |
| `generate_ddl { "dialect": "oracle" }`                                                   | `invalid-input`       | `/dialect must be equal to one of the allowed values`                                                                             |                                                                                                                                                    |
| `get_entity { "entity": "nope" }`                                                        | `not-found`           | `entity "nope" does not exist`                                                                                                    |                                                                                                                                                    |
| `apply_changeset { "changeset": "nope" }`                                                | `changeset-not-found` | `No changeset "nope" for model "shop". Pending: none`                                                                             |                                                                                                                                                    |

표의 `file`은 연 폴더가 예제의 한 단계 위일 때의 것이다(모델 폴더가 `shop`). 연 폴더가 예제 폴더 자신이면 `entities/orders.yaml`처럼 `shop/`이 없다. `not-found`·`id-taken` 줄의 오류에는 `index: 0`과 거부된 명령(`command`)이 있고, `validation` 세 줄에는 코어가 `index`를 주지 않으므로 `index`도 `command`도 없다(FR-04의 잇기).

도구 오류의 글(FR-11)은 위의 `create_relationship` 줄이면 다음 세 줄이다. 첫 줄은 `<code>: <message>`, 둘째는 `issues`의 한 줄, 셋째는 `rolenameNeeds`의 한 줄이다.

```
validation: The command would break the model: relationship "order_order" needs a rolename for "order.ord_no": a self-reference needs one
shop/relationships/order_order.yaml: "order_order": order.ord_no must migrate to exactly one attribute of "order" (found 0) [R04]
rolename needed for "ord_no": self-reference
```

## D. 수용 시나리오

연 폴더는 예제의 사본(`format/v0/examples/shop`을 복사한 폴더) 자신이다. 자동 적용은 꺼져 있다. 시각은 `2026-12-01T09:30:12Z`, 난수는 `3f9a1c`로 고정한다. 클라이언트 이름은 테스트 클라이언트의 것이다.

| #   | 호출                                                                                                                                                                                                                                                                                                                        | 볼 것                                                                                                                                                                                                                                                                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `search_model { "query": "주문", "kinds": ["entity"] }`                                                                                                                                                                                                                                                                     | `results`에 `{ kind: 'entity', id: 'order', name: '주문', physicalName: 'ORDERS', … }`가 있다                                                                                                                                                                                                                                                                              |
| 2   | `get_entity { "entity": "order" }`                                                                                                                                                                                                                                                                                          | `entity.keys[0]`이 `{ id: 'pk', kind: 'primary', attributes: ['ord_no'] }`                                                                                                                                                                                                                                                                                                 |
| 3   | `lookup_term { "name": "배송번호" }`                                                                                                                                                                                                                                                                                        | `naming.status`가 `unmatched`                                                                                                                                                                                                                                                                                                                                              |
| 4   | `create_entity { "name": "배송", "physical": { "name": "DELIVERY" }, "title": "배송 엔터티 추가", "attributes": [{ "name": "배송번호", "domain": "number", "nullable": false, "physical": { "name": "DLVR_NO" }, "primaryKey": true }, { "name": "배송일시", "domain": "datetime", "physical": { "name": "DLVR_DTM" } }] }` | `applied: false`, `changeset: { id: '20261201t093012z-3f9a1c', file: '.erdmaker/changesets/20261201t093012z-3f9a1c.json', commands: 4, created: true }`, `added`의 `id`가 차례로 `delivery`, `dlvr_no`, `dlvr_dtm`, `pk`, 파일의 `generated`와 `generatedKeys`가 `[]`, `pending`이 `[{ change: 'added', kind: 'entity', id: 'delivery', file: 'entities/delivery.yaml' }]` |
| 5   | `create_relationship { "kind": "non-identifying", "parent": "order", "child": "delivery", "verbPhrase": { "parentToChild": "배송된다" } }`                                                                                                                                                                                  | 같은 변경안, `commands: 5`, `created: false`, `added[0].id`가 `order_delivery`, `result.child.attributes`의 끝이 `{ id: 'ord_no', name: '주문번호', …, migratedFrom: [{ relationship: 'order_delivery', attribute: 'ord_no' }] }`, `pending`이 둘(`entities/delivery.yaml`, `relationships/order_delivery.yaml`)                                                           |
| 6   | (파일을 본다)                                                                                                                                                                                                                                                                                                               | 변경안 파일이 아래 글과 바이트까지 같다(`author`만 다르다. `author`까지 같으면 1,484바이트). `.erdmaker/.gitignore`가 `*\n`. 그 밖의 파일은 예제와 바이트까지 같다                                                                                                                                                                                                         |
| 7   | `get_entity { "entity": "delivery" }`                                                                                                                                                                                                                                                                                       | `not-found`                                                                                                                                                                                                                                                                                                                                                                |
| 8   | `get_entity { "entity": "delivery", "changeset": "20261201t093012z-3f9a1c" }`                                                                                                                                                                                                                                               | 속성 셋(`dlvr_no`, `dlvr_dtm`, `ord_no`)                                                                                                                                                                                                                                                                                                                                   |
| 9   | `apply_changeset {}`                                                                                                                                                                                                                                                                                                        | `applied: true`, `commands: 5`, `written: ['entities/delivery.yaml', 'relationships/order_delivery.yaml']`, `removed: []`, `issues: { errors: 0, warnings: 0 }`. 변경안 파일이 없다                                                                                                                                                                                        |
| 10  | `validate_model {}`                                                                                                                                                                                                                                                                                                         | `ok: true`, `models[0].counts.entities`가 11, `relationships`가 12                                                                                                                                                                                                                                                                                                         |
| 11  | `generate_ddl { "dialect": "postgresql" }`                                                                                                                                                                                                                                                                                  | `totalLines: 197`, `counts`가 테이블 11·컬럼 38·FK 13, `text`가 7,061바이트(스펙 담당의 임시 스크립트에서 받은 값이고 구현도 같은 값을 냈다. `mysql`은 148줄·5,115바이트이고 `counts`가 같다)                                                                                                                                                                              |
| 12  | `apply_changeset {}`                                                                                                                                                                                                                                                                                                        | `changeset-not-found`(`No open changeset for model ".". Pending: none`)                                                                                                                                                                                                                                                                                                    |

6의 변경안 파일(코어 명령으로 같은 차례를 돌려 받은 것. `title`과 `author`는 예다. `generated`는 5의 실행에서 읽은 모델에 없던 출처 하나다. `generatedKeys`가 빈 것은 `delivery`의 `pk`가 `id`를 적은 `key.create`의 것이고 코어가 스스로 만든 키가 없기 때문이다). 글은 분석 단계의 시제품이 FR-03의 쓰기 규칙(`JSON.stringify(값, null, 2)`와 줄바꿈 하나)으로 쓴 파일을 그대로 옮긴 것이고, 클라이언트를 `claude-code`·`2.1.333`으로 둔 그 파일은 1,484바이트다. 배열은 짧아도 여러 줄이다(`"attributes": [` 다음 줄에 `"dlvr_no"`). Prettier가 이 블록을 고치지 않도록 앞에 `prettier-ignore` 주석을 둔다:

<!-- prettier-ignore -->
```json
{
  "version": 1,
  "model": "shop",
  "title": "배송 엔터티 추가",
  "createdAt": "2026-12-01T09:30:12Z",
  "updatedAt": "2026-12-01T09:30:12Z",
  "author": {
    "tool": "erdmaker-mcp",
    "toolVersion": "0.0.0",
    "client": "claude-code",
    "clientVersion": "2.1.333"
  },
  "commands": [
    {
      "type": "entity.create",
      "name": "배송",
      "physical": {
        "name": "DELIVERY"
      },
      "id": "delivery"
    },
    {
      "type": "attribute.create",
      "entity": "delivery",
      "name": "배송번호",
      "domain": "number",
      "nullable": false,
      "physical": {
        "name": "DLVR_NO"
      },
      "id": "dlvr_no"
    },
    {
      "type": "attribute.create",
      "entity": "delivery",
      "name": "배송일시",
      "domain": "datetime",
      "physical": {
        "name": "DLVR_DTM"
      },
      "id": "dlvr_dtm"
    },
    {
      "type": "key.create",
      "entity": "delivery",
      "kind": "primary",
      "attributes": [
        "dlvr_no"
      ],
      "id": "pk"
    },
    {
      "type": "relationship.create",
      "kind": "non-identifying",
      "parent": "order",
      "child": "delivery",
      "verbPhrase": {
        "parentToChild": "배송된다"
      },
      "id": "order_delivery"
    }
  ],
  "generated": [
    {
      "entity": "delivery",
      "attribute": "ord_no",
      "relationship": "order_delivery",
      "parentAttribute": "ord_no"
    }
  ],
  "generatedKeys": []
}
```

다른 시나리오(같은 방식으로 본다):

- **낡은 변경안**(AC-07): 4와 5 뒤에 `entities/order.yaml`을 지우고 `apply_changeset {}` → `not-found`, `message`가 `commands[4]: entity "order" does not exist`, `index: 4`, `stale: true`, `changeset`이 그 ID. 변경안 파일은 그대로다.
- **상관없는 변경**(AC-08): 4와 5 뒤에 `entities/tag.yaml`의 `name`을 밖에서 고치고 `apply_changeset {}` → 성공, `written`이 9와 같고 `tag.yaml`의 고친 이름이 남는다. `validate_model`이 `ok: true`다.
- **ID의 충돌**(AC-18): 4와 9로 `delivery`를 파일에 쓴 뒤(관계는 아직 없다), `create_relationship { "kind": "non-identifying", "parent": "order", "child": "delivery" }`과 `rename { "kind": "attribute", "entity": "delivery", "id": "ord_no", "name": "배송주문번호" }`을 부른다. 변경안의 명령은 둘이고 `generated`는 위의 예와 같은 하나다. 밖에서 `entities/delivery.yaml`에 상관없는 속성(`id: ord_no`, `name: 다른번호`, `domain: number`, `physical.name: OTHER_NO`)을 더한다. `apply_changeset {}` → `changeset-stale`, `message`가 `Changeset <id> no longer gives the same attribute ids: "delivery.ord_no" is not the attribute migrated from "ord_no" by "order_delivery"`, `stale: true`, `generated`가 그 항목이다. 모델 파일과 변경안 파일은 그대로다. 코어만으로 같은 묶음을 실행하면 성공하고 상관없는 `ord_no`의 이름이 바뀌며 이주된 속성은 `ord_no_2`가 된다(2장). 그것을 막는 경우다.
- **키 ID의 충돌**(AC-23): 먼저 PK 없는 `delivery`를 파일에 쓴다: `create_entity { "name": "배송", "physical": { "name": "DELIVERY" }, "attributes": [{ "name": "배송순번", "id": "seq", "domain": "number", "nullable": false }] }`와 `apply_changeset {}`. 그 뒤 `create_relationship { "kind": "identifying", "parent": "order", "child": "delivery" }`를 부르면 `result.child.keys`가 `[{ id: 'pk', kind: 'primary', attributes: ['ord_no'] }]`이고(코어가 만든 키다. `added`에 `key.create`가 없다) 파일의 `generatedKeys`가 `[{ "entity": "delivery", "key": "pk", "kind": "primary" }]`이다. 이어서 두 갈래를 따로 본다. (가) `add_attribute { "entity": "delivery", "name": "배송구분", "id": "part", "domain": "number", "nullable": false, "primaryKey": true }` → `added`가 `attribute.create`와 `key.update`(`id: 'pk'`, `set.attributes`가 `['ord_no', 'part']`)다. (나) `rename { "kind": "key", "entity": "delivery", "id": "pk", "name": "배송 PK" }` → `added`가 `key.update` 하나다. 두 갈래 모두 `generatedKeys`는 그대로 그 하나다. 밖에서 `entities/delivery.yaml`에 대체 키(`keys`에 `id: pk`, `kind: alternate`, `attributes: [seq]`)를 더한다. `apply_changeset {}` → 둘 다 `changeset-stale`, `message`가 `Changeset <id> no longer gives the same key ids: "delivery.pk" is not a primary key made by this changeset`, `stale: true`, `generatedKey`가 그 항목이고 `generated`는 없다. 모델 파일과 변경안 파일은 그대로다. 코어만으로 같은 묶음을 실행하면 두 갈래 다 성공하고, 고쳐지는 것은 밖의 대체 키이며 코어가 만든 PK는 `pk_2`가 된다(2장). 밖에서 고치지 않았으면 두 갈래 다 적용되고 `delivery`의 키는 `pk` 하나다((가)는 `['ord_no', 'part']`).
- **깨진 `model.yaml`**(AC-24): 예제의 사본 `a`, `b`를 둔 폴더에서 `a/model.yaml`을 `id: shop`과 `name: 3` 두 줄로 바꾼다. `validate_model { "model": "a" }` → 도구 오류가 아니고 `model`이 `{ dir: 'a' }`, `ok: false`, `errors: 5`, `issues`의 앞 둘이 `{ rule: 'schema', file: 'a/model.yaml', message: "/ must have required property 'formatVersion'", line: 1, column: 1 }`와 `{ rule: 'schema', file: 'a/model.yaml', path: '/name', message: '/name must be string', line: 2, column: 1 }`다. `validate_model { "model": "b" }` → `model`이 `{ dir: 'b' }`뿐이고(`id`와 `name`이 없다. 멀쩡한 모델도 같다) `ok: true`다. `validate_model {}` → `models`가 둘(`a`는 `errors: 5`, `b`는 0)이고 `model` 키가 없다. `list_entities { "model": "a" }`와 `validate_model { "model": "a", "changeset": "x" }` → `model-unreadable`(`Cannot read the model at a: / must have required property 'formatVersion'`. 변경안을 읽기 전에 걸린다).
- **얹은 보기의 자리**(AC-25): `add_attribute { "entity": "order", "name": "New unmapped", "id": "newattr", "domain": "number", "before": "ord_no" }`로 변경안을 만든다. `check_naming { "changeset": <id> }` → `violations`에 `{ kind: 'unknown-word', file: 'entities/order.yaml', path: '/attributes/0/name', attribute: 'newattr', … }`가 있고 어느 위반에도 `line`과 `column`이 없다(파일의 8번째 줄은 `ord_no`의 이름이라, 자리를 붙이면 다른 속성을 가리킨다). `generate_ddl { "dialect": "postgresql", "changeset": <id> }` → `warnings`가 `{ code: 'physical-name-missing', path: '/attributes/0', … }` 하나이고 자리가 없다. `check_naming {}`(파일 그대로)의 위반에는 `line`과 `column`이 있다.
- **다시 실행의 거부**(AC-26): 4와 5 뒤에 `entities/order.yaml`을 지우고, 도구 13개를 하나씩 `"changeset": <id>`와 함께 부른다(예: `lookup_term { "name": "주문번호", "changeset": <id> }`, `search_model { "query": "배송", "changeset": <id> }`, `rename { "kind": "entity", "id": "tag", "name": "태그2", "changeset": <id> }`) → 모두 `not-found`, `message`가 `commands[4]: entity "order" does not exist`, `index: 4`, `stale: true`, `changeset`이 그 ID이고, 변경안 파일과 모델 파일이 그대로다.
- **읽지 못한 파일**(AC-17): 예제의 사본에 `entities/bad.yaml`(`id: bad`와 `name: 3` 두 줄)을 더하고 `generate_ddl { "dialect": "postgresql" }` → `model-invalid`, `message`가 `The model has 2 validation error(s); see validate_model`, `issues`가 `{ rule: 'schema', file: 'entities/bad.yaml', message: "/ must have required property 'attributes'" }`와 `{ rule: 'schema', file: 'entities/bad.yaml', path: '/name', message: '/name must be string' }`다. `exportDdl`은 이 모델에 문제 없이 예제와 같은 글을 내므로(2장) 서버가 부르기 전에 막는다.
- **빈 변경안**(AC-21): `.erdmaker/changesets/empty.json`에 `{ "version": 1, "model": "shop", "createdAt": "2026-12-01T09:30:12Z", "commands": [] }`를 두고 `get_entity { "entity": "order", "changeset": "empty" }`, `rename { …, "changeset": "empty" }`, `apply_changeset { "changeset": "empty" }` → 셋 다 `invalid-command`, `message`가 `/commands must NOT have fewer than 1 items`, `changeset: 'empty'`이고 `stale`과 `index`가 없다. 파일은 그대로다.
- **같은 `id`의 모델 둘**(AC-20): 예제의 사본 `a`, `b`를 둔 폴더에서 `validate_model {}` → `ok: false`, `issues`의 앞 둘이 `P01`(`a/model.yaml`, `b/model.yaml`). `check_naming { "model": "a" }` → `checked: 27`인 성공 결과. CLI의 `check-naming`은 이 두 모델의 `Naming:` 줄을 내지 않는다(FR-09에 적은 차이다).
- **PK에 더하기**: `add_attribute { "entity": "delivery", "name": "배송순번", "primaryKey": true, "changeset": … }` → `added`가 `attribute.create`와 `key.update`(`set.attributes`가 `['dlvr_no', <새 ID>]`)다.

## E. 등록과 안내 글

### E.1 Claude Code에 등록 (AC-15)

배포 전이라 빌드한 파일을 직접 가리킨다. `<저장소>`와 `<폴더>`는 절대 경로다.

```bash
pnpm build
claude mcp add erdmaker -- node <저장소>/packages/mcp/dist/bin.js <폴더>
# 자동 적용을 켤 때
claude mcp add erdmaker -- node <저장소>/packages/mcp/dist/bin.js <폴더> --auto-apply
```

`claude mcp add [options] <name> <commandOrUrl> [args...]`의 꼴과 `--` 뒤가 서버의 인자라는 것은 Claude Code 2.1.333의 도움말에서 확인했다. 등록해서 호출해 보는 것은 AC-15다.

### E.2 `.mcp.json` (프로젝트에 두는 설정)

```json
{
  "mcpServers": {
    "erdmaker": {
      "command": "node",
      "args": ["<저장소>/packages/mcp/dist/bin.js", "<폴더>"]
    }
  }
}
```

AC-15 때(2026-12-02, Claude Code 2.1.333) `claude mcp add -s project`가 쓴 파일은 이 꼴에 `"type": "stdio"`와 `"env": {}`가 더 있었고, 그 파일로 붙여 도구 13개가 보였다.

### E.3 서버의 `instructions`

구현은 다음 줄을 공백 하나로 이은 영어 한 문단이다(줄바꿈은 여기서 읽기 좋게 나눈 것이다).

```
erdmaker serves the data models (logical and physical) stored as files in one folder.
Read with list_entities, get_entity, search_model, get_subject_area and lookup_term.
Edit with create_entity, add_attribute, create_relationship and rename: these do not change
the model files. They append core commands to a pending changeset under
<model>/.erdmaker/changesets/ and return its id. Later edits in this session go to the same
changeset and see the earlier ones. Call apply_changeset to write the changeset to the model
files, then validate_model. Pass "changeset" to a read tool to see the model with a pending
changeset applied. Ids never change: rename changes names only. When the folder holds several
models, pass "model" (a folder path the error lists). Errors carry a code and, for rule
violations, the rule id (R01–R12, P01, P02) of docs/format-v0.md.
```

자동 적용이 켜져 있으면 `these do not change the model files.`부터 `then validate_model.`까지를 `these write the model files at once (auto-apply is on). Call validate_model after editing.`로 바꾼다(`--auto-apply`의 `instructions`에도 `validate_model`을 부를 곳이 남는다).
