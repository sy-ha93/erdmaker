# F10 `canvas-edit-entity` 스펙 부록

[canvas-edit-entity.md](./canvas-edit-entity.md)의 부록이다. 본문의 FR이 규칙이고 여기는 그 표와 예다. 둘이 어긋나면 본문이 맞다.

## A. 배치 명령 (FR-01, AC-05~07)

### A.1 `layout.placeNodes`

```jsonc
{
  "type": "object",
  "additionalProperties": false,
  "required": ["type", "nodes"],
  "properties": {
    "type": { "const": "layout.placeNodes" },
    "subjectArea": { "$ref": "urn:erdmaker:format:0.1:common#/$defs/id" }, // 없으면 모델 전체의 배치
    "nodes": {
      "type": "object",
      "minProperties": 1,
      "propertyNames": { "$ref": "urn:erdmaker:format:0.1:common#/$defs/id" },
      "additionalProperties": {
        "type": "object",
        "additionalProperties": false,
        "required": ["x", "y"],
        "properties": {
          "x": { "type": "integer" }, // layout.schema.json의 노드 x·y를 옮겨 적는다(schemas.test.ts의 nodes 가지가 견준다)
          "y": { "type": "integer" },
        },
      },
    },
  },
}
```

`x`·`y`의 범위는 F03 FR-03의 수 검사(안전한 정수)가 정한다. 노드 수의 한도는 명령의 값 한도(100,000개. 노드 하나가 값 셋)다.

### A.2 `layout.update`

```jsonc
{
  "type": "object",
  "additionalProperties": false,
  "required": ["type"],
  "properties": {
    "type": { "const": "layout.update" },
    "subjectArea": { "$ref": "urn:erdmaker:format:0.1:common#/$defs/id" },
    "set": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "display": {
          "type": "object",
          "additionalProperties": false,
          "required": [],
          "properties": {
            "level": { "enum": ["entity", "key", "attribute"] }, // layout.schema.json의 display를 그대로 옮겨 적는다(schemas.test.ts가 견준다)
            "names": { "enum": ["logical", "physical", "both"] },
          },
        },
      },
    },
    "unset": {
      "type": "array",
      "uniqueItems": true,
      "items": { "enum": ["display", "display.level", "display.names"] },
    },
  },
}
```

F03 부록 A의 표에 더할 줄:

| `type`              | 필드                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------- |
| `layout.placeNodes` | `subjectArea?`, `nodes`(엔터티 ID → `{ x, y }`, 1개 이상)                                   |
| `layout.update`     | `subjectArea?`, `set?`(`display`(`level`, `names`)), `unset?`(`display`, `display.level`, `display.names`) |

### A.3 거부 문구

| `code`             | 경우                                     | `message`                                                                                                     |
| ------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `invalid-command`  | 스키마                                   | F03 부록 B의 꼴. 예: `/nodes must NOT have fewer than 1 properties`, `/nodes/order must have required property 'y'`, `/set/display/names must be equal to one of the allowed values` |
| `not-found`        | 없는 주제영역                            | `subject area "<id>" does not exist`(F03 그대로)                                                              |
| `ambiguous-target` | 주제영역이 둘                            | `subject area "<id>" is not unique in the model`(F03 그대로)                                                  |
|                    | 배치가 둘                                | `layout of subject area "<id>" is not unique in the model`, `layout of the whole model is not unique in the model` |
| `validation`       | 고칠 수 없는 배치                        | `layout <file> cannot be edited: its nodes are not an object`, `layout <file> cannot be edited: its display is not an object` |
|                    | 새 배치 파일이 사전 폴더 안              | `layout of <대상> cannot be created: <file> is inside the dictionary folder <folder>`. `<대상>`은 `subject area "<id>"`나 `the whole model` |
|                    | 끝의 검증(F03 FR-04)                     | F03 그대로. 예: `The command would break the model: layouts/party.json: entity "order" is not in subject area "party"` |

`validation`의 위 두 경우(고칠 수 없는 배치, 사전 폴더 안의 새 배치 파일)는 문구 앞에 `The command would break the model: `이 **붙지 않는다**. 검증 규칙을 어긴 것이 아니라 배치를 고칠 수 없는 입력이기 때문이다(코어 `handlers/layout.ts`, 시험 `layout.test.ts`). F05의 사전 문구("고칠 수 없는 사전 항목", "사전 파일을 만들 수 없음")에는 붙고, 끝의 검증에는 F03대로 붙는다. 화면의 토스트는 어느 쪽이든 `고치지 못했습니다: ` 뒤에 그 문구를 그대로 잇는다(부록 E.4).

`issues`는 F03 FR-04의 규칙 그대로다. 한 명령의 거부 순서는 스키마 → 주제영역 찾기 → 배치 찾기 → 고칠 수 없는 배치 → 새 파일의 자리다.

### A.4 예

예제의 `party`(배치 없음)에 `{ "type": "layout.placeNodes", "subjectArea": "party", "nodes": { "address": { "x": 400, "y": 60 } } }`를 실행하면 새 항목 `layouts/party.json`이 생기고 써진 글은 다음이다(F02의 배치 쓰기 규칙. 화면은 격자 고정의 노드 셋을 함께 담는다. 결정 6):

```json
{
  "formatVersion": "0.1",
  "subjectArea": "party",
  "nodes": {
    "address": { "x": 400, "y": 60 }
  }
}
```

이어서 `{ "type": "layout.update", "subjectArea": "party", "set": { "display": { "level": "key" } } }`이면 `nodes` 앞에 `"display": { "level": "key" }`가 든다(스키마의 키 순서). `sales`의 `order`에 `placeNodes`(`x: 400, y: 60`)를 하면 그 줄이 `"order": { "x": 400, "y": 60, "width": 240 }`이 되고 엣지와 `display`는 그대로다.

## B. 새 배치 파일의 자리 (FR-02)

`dir`은 모델 폴더다(연 폴더 자신이면 `''`).

| 대상                     | 첫 경로                     | 쓰이고 있으면                                   |
| ------------------------ | --------------------------- | ----------------------------------------------- |
| 주제영역 `sales`         | `<dir>/layouts/sales.json`  | `<dir>/layouts/sales_2.json`, `_3`…의 처음 비는 것 |
| 모델 전체                | `<dir>/layouts/_model.json` | `<dir>/layouts/_model_2.json`, …                |

- "쓰이고 있다"와 "대소문자만 다르다"는 F03 FR-06의 뜻이다(지금 모델의 항목, 예약 경로, 처음 모델의 경로, 비교 키 `NFKC` + 소문자).
- 영역 ID가 `_model`일 수는 없다(ID 패턴이 `_`로 시작하지 못한다). 그래서 둘은 겹치지 않는다.
- 예: 배치가 없는 영역 `sales`의 `layouts/sales.json` 자리에 로더가 뺀 깨진 파일이 있으면(예약 경로에 든다) `layouts/sales_2.json`이다. `reservedFiles` 없이 만든 편집기에서는 `sales.json`을 고르고 저장이 `Cannot save: layouts/sales.json already exists and is not part of the model`로 거부된다(F03 FR-09).
- `listReservedFiles`의 순서: `entities`, `subject-areas`, `relationships`, `subtypes`, `layouts`. 돌려주는 것은 다섯 폴더 바로 아래의 모든 항목을 코드 단위 순으로 모은 것이다.

## C. 화면 동작과 명령 (FR-09~15)

### C.1 새 엔터티 폼

| 칸     | 규칙                                                                                                                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 논리명 | 필수. 앞뒤 공백을 뗀 글이 비면 "논리명을 적어 주세요"                                                                                                                                                                         |
| 물리명 | 선택. 비면 `physical`이 없다                                                                                                                                                                                                 |
| ID     | 비면 제안: `b = slugify(물리명)`, 비면 `slugify(논리명)`, 그것도 비면 `entity`. 모델에 `b`인 엔터티 ID가 없으면 `b`, 있으면 `b_2`, `b_3`…의 처음 없는 것(63자를 넘으면 `b`의 끝을 잘라 맞춘다). 적은 값은 `^[a-z0-9][a-z0-9_-]{0,62}$`가 아니면 "ID는 영문 소문자·숫자·`_`·`-`로 63자까지입니다" |

만들기의 명령(주제영역 탭 `sales`, 격자 엔터티 없음):

```json
{
  "type": "batch",
  "commands": [
    { "type": "entity.create", "id": "delivery", "name": "배송", "physical": { "name": "DELIVERY" }, "subjectArea": "sales" },
    { "type": "layout.placeNodes", "subjectArea": "sales", "nodes": { "delivery": { "x": 612, "y": 284 } } }
  ]
}
```

전체 탭이면 두 명령 모두 `subjectArea`가 없다. 격자 엔터티가 있으면 `nodes`에 그 자리들이 함께 든다.

### C.2 동작과 명령

`E`는 고른 엔터티, `A`는 그 속성, `P`는 `E`의 첫 `primary` 키, `T`는 열린 탭(주제영역 ID나 전체)이다. "격자 고정"은 결정 6의 노드들이다.

| 동작                                  | 명령                                                                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 상자를 끌어 놓음                      | `layout.placeNodes { subjectArea: T?, nodes: { E: {x, y}, …격자 고정 } }`                                                                                              |
| 이름 전환·표시 수준(쓰기 권한 있음)   | `layout.update { subjectArea: T?, set: { display: { names } } }` 또는 `{ level }`                                                                                       |
| 엔터티 폼의 논리명                    | `entity.update { id: E, set: { name } }`                                                                                                                              |
| 엔터티 폼의 물리명·스키마             | `set: { physical: { name } }`·`{ physical: { schema } }`, 비우면 `unset: ['physical.name']`·`['physical.schema']`                                                       |
| 엔터티 폼의 범위·정의·메모            | `set: { scope }`(양쪽이면 `unset: ['scope']`), `set: { definition }`·`{ note }`, 비우면 `unset`                                                                          |
| 주제영역 체크 켬·끔                   | `subjectArea.addEntities { id: <영역>, entities: [E] }`·`subjectArea.removeEntities { … }`                                                                              |
| 지우기 대화상자                       | `entity.delete { id: E }` 또는 `subjectArea.removeEntities { id: T, entities: [E] }`                                                                                     |
| 이름 칸(논리명 보기)                  | `attribute.update { entity: E, id: A, set: { name } }`                                                                                                                 |
| 이름 칸(물리명 보기)                  | `set: { physical: { name } }`, 비우면 `unset: ['physical.name']`                                                                                                       |
| 타입 칸                               | 도메인: `set: { domain }`. 타입: `set: { type }`. 비움: `unset: ['domain', 'type']`(없는 키는 무시된다)                                                                   |
| NOT NULL 켬·끔                        | `set: { nullable: false }`·`unset: ['nullable']`                                                                                                                       |
| 속성 폼의 범위                        | 엔터티를 따름이면 `unset: ['scope']`, 아니면 `set: { scope }`(`both` 포함. 속성의 `scope`는 기본값이 없다)                                                               |
| PK 켬, `P` 없음                       | `key.create { entity: E, kind: primary, attributes: [A] }`                                                                                                             |
| PK 켬, `P` 있음                       | `key.update { entity: E, id: P, set: { attributes: [...P.attributes, A] } }`                                                                                           |
| PK 끔, `P`에 둘 이상                  | `key.update { …, set: { attributes: P.attributes에서 A를 뺀 것 } }`                                                                                                    |
| PK 끔, `A`뿐                          | `key.delete { entity: E, id: P }`                                                                                                                                     |
| PK 켬이고 `A.nullable`이 `false`가 아님 | 위의 키 명령과 `attribute.update { …, set: { nullable: false } }`의 `batch`                                                                                          |
| 속성 추가                             | `attribute.create { entity: E, name }`(물리명 보기면 `physical: { name }`도 같은 글)                                                                                    |
| 속성 지우기                           | `attribute.delete { entity: E, id: A }`                                                                                                                               |
| 위로·아래로                           | `attribute.move { entity: E, id: A, before: 앞 속성 }`·`{ before: 두 칸 뒤 속성 }`(없으면 `before` 없음)                                                                  |
| 실행 취소·다시 실행                   | 편집기의 `undo()`·`redo()`                                                                                                                                             |

값이 지금과 같으면(같은 글, 같은 체크) 명령을 내지 않는다. 앞뒤 공백은 떼지 않는다(논리명의 빈 검사만 뗀 글로 한다).

### C.3 타입 칸의 문법

글 `s`(앞뒤 공백을 뗀다)를 차례로 본다.

1. 빈 글: 도메인과 타입을 지운다.
2. 모델 사전의 도메인 가운데 `name`이 `s`와 같은 것(여럿이면 사전 목록의 첫 것), 없으면 `id`가 `s`인 것: `domain`.
3. `^([a-z]+)(?:\((\d+)(?:,\s*(\d+))?\))?$`이고 첫 묶음이 형식의 `base` 열한 개 가운데 하나:
   - `string`, `binary`: `(n)`이면 `length: n`. `(p,s)`는 틀림.
   - `decimal`: `(p)`면 `precision`, `(p,s)`면 `precision`, `scale`.
   - `float`, `time`, `datetime`: `(p)`면 `precision`. `(p,s)`는 틀림.
   - `integer`, `boolean`, `date`, `json`, `uuid`: 괄호가 있으면 틀림.
   - 수는 1 이상의 정수(`scale`은 0 이상)이고 안전한 정수다.
4. 첫 묶음이 열한 개의 하나인데 괄호가 3에 맞지 않으면: 틀림(`integer(1)`).
5. SQL 타입(2026-12-25): `importDdl`이 읽는 컬럼 하나로 풀어 논리 타입을 얻는다(`varchar(10)`은 `string(10)`). 그 논리 타입이 DDL에서 다른 타입이 되는 DBMS에는 적은 글(소문자)을 `physical.types`에 함께 적는다(`bigint`).
6. 그 밖: 틀림. 칸 아래 "타입을 읽지 못했습니다. 예: varchar(100), bigint, decimal(12,2), 또는 도메인 이름"이고 명령이 없다.

타입이나 도메인이 바뀌면 전 타입의 `physical.types`를 같은 명령에서 지우고 토스트로 알린다. 남기면 DDL이 옛 타입을 쓰기 때문이다. 도메인의 타입과 `physicalTypes`도 같다.

칸을 열 때의 글은 F09 부록 E.1의 논리 표기(도메인이면 도메인의 `name`, 사전에 없으면 그 ID)다. 그래서 열고 그대로 Enter면 명령이 없다.

## D. `data-testid` (FR-09~17, AC-22)

F09 부록 D의 줄은 그대로 있다. "확인"은 F09와 같은 뜻이다(구성요소, PW).

| 구역        | `data-testid`                                                                                                                                                               | 확인(상태)                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 상단 바     | `undo`, `redo`                                                                                                                                                              | 구성요소(끔·켬 둘)                                                                            |
| 상단 바     | `sync-status`에 `data-state`: `same`·`reading`·`polling`·`saving`·`saved`·`failed`·`conflict`·`lost`                                                                         | 구성요소(상태마다)                                                                             |
| 알림        | `notice-<종류>`, `-close`, `-action`. 새 종류: `permission`, `drop-readonly`, `save-failed`, `save-partial`, `external-change`. `-action`은 `permission`·`drop-readonly`("폴더 열기"), `save-failed`("다시 시도") | 구성요소                                                                                       |
| 토스트      | `toast`, `toast-close`                                                                                                                                                      | 구성요소(거부 하나를 낸 상태)                                                                  |
| 대화상자    | `dialog-delete`, `dialog-delete-remove-from-area`, `dialog-delete-entity`, `dialog-delete-cancel`, `dialog-conflict`, `dialog-conflict-take-theirs`, `dialog-conflict-take-theirs-note`, `dialog-conflict-keep-mine`, `dialog-unsaved`, `dialog-unsaved-discard`, `dialog-unsaved-cancel` | 구성요소                                                                                       |
| 탭 줄       | `add-entity`(탭 줄 오른쪽 끝. `canvas-empty` 덮개 밖)                                                                                                                         | PW(빈 탭에서도 누를 수 있다)                                                                   |
| 오른쪽      | `new-entity-form`, `new-entity-name`, `new-entity-physical`, `new-entity-id`, `new-entity-create`, `new-entity-cancel`, `new-entity-error`                                 | 구성요소                                                                                       |
| 오른쪽      | `entity-form`, `entity-field-<필드>`(`name`, `physical-name`, `schema`, `scope`, `definition`, `note`), `entity-area-<주제영역 id>`(체크 상자), `entity-delete`              | 구성요소(`order`를 고른 때)                                                                    |
| 오른쪽      | `attr-row-<id>-pk`, `attr-row-<id>-name`, `attr-row-<id>-type`, `attr-row-<id>-notnull`, `attr-row-<id>-up`, `attr-row-<id>-down`, `attr-row-<id>-name-error`, `attr-row-<id>-type-error`                   | 구성요소(`order`. 이주된 `cust_no`의 칸이 꺼진 것도)                                          |
| 오른쪽      | `attr-add`, `attr-add-error`                                                                                                                                                | 구성요소                                                                                       |
| 오른쪽      | `attr-form`, `attr-field-<필드>`(`name`, `physical-name`, `scope`, `type`, `notnull`, `definition`, `note`), `attr-delete`                                                 | 구성요소(`order.ord_dtm`을 고른 때)                                                            |

**F09에서 바뀜**: `entity-header`는 `entity-form` 안에 남는다(F09의 머리 글이 폼의 읽기 칸이 된다). `entity-area-link-<id>`는 켠(멤버인) 영역의 이름에만 남아 누르면 F09대로 그 탭에서 드러낸다. 끈 영역의 이름은 링크가 아닌 글이다(체크 상자와 이름이 따로다). 주제영역이 없으면 `entity-areas-empty`다. `attr-row-<id>`는 그대로이고 안의 칸이 위와 같다. 상태 속성: 편집 중인 칸은 `data-editing="true"`, 꺼진 칸은 `aria-disabled="true"`, 끌리고 있는 상자는 `data-dragging="true"`.

## E. 화면 문구 (FR-06, 07, 16)

### E.1 `sync-status`

위에서부터 처음 맞는 것이다. 점의 색은 Design System의 `--success`·`--warning`·`--destructive`다.

| `data-state` | 조건                                                    | 글                                         | 점          |
| ------------ | ------------------------------------------------------- | ------------------------------------------ | ----------- |
| `lost`       | 폴더를 잃음(F09 FR-07)                                  | 폴더에 접근할 수 없음                      | destructive |
| `conflict`   | 충돌 대화상자가 떠 있다                                 | 밖에서 바뀐 파일과 겹침                    | destructive |
| `failed`     | 마지막 쓰기가 실패했고 아직 저장하지 않은 편집이 있다    | 저장하지 못함                              | destructive |
| `saving`     | 쓰기가 줄에 있거나 돈다                                 | 저장 중                                    | warning     |
| `reading`    | 다시 읽는 중(F09)                                       | 읽는 중                                    | warning     |
| `saved`      | 이 모델에서 쓰기가 한 번 이상 성공했다                  | 파일에 저장됨(훑기면 뒤에 " · 주기적으로 확인 중") | success     |
| `polling`    | 훑기(F09)                                               | 주기적으로 확인 중                         | success     |
| `same`       | 그 밖                                                   | 폴더와 같음                                | success     |

`saved`는 다른 모델·폴더를 열거나 밖의 변경으로 편집기를 새로 만들면 풀린다.

`saved`에 훑기가 붙은 글은 화면에서 두 줄("파일에 저장됨" / "주기적으로 확인 중")로 보이고, 화면 읽기 프로그램에는 위의 한 글로 읽힌다. 상자는 가장 긴 한 줄에 맞춘 고정 너비라 어느 상태의 글도 잘리지 않는다.

### E.2 알림 띠

| 종류              | 글                                                                                                     | 버튼(`-action`) |
| ----------------- | ------------------------------------------------------------------------------------------------------ | --------------- |
| `permission`      | 이 폴더에 쓸 권한이 없어 편집하지 못했습니다.                                                          | 폴더 열기       |
| `drop-readonly`   | 끌어놓은 폴더는 편집할 수 없습니다. '폴더 열기'로 다시 여세요.                                         | 폴더 열기       |
| `save-failed`     | 파일에 쓰지 못했습니다: `<이유>`                                                                       | 다시 시도       |
| `save-partial`    | 파일을 쓰다 멈춰 폴더를 다시 읽었습니다. 저장되지 않은 편집이 있을 수 있습니다: `<이유>`               | —               |
| `external-change` | 폴더의 파일이 밖에서 바뀌어 다시 읽었습니다. 실행 취소 기록을 비웠습니다.                               | —               |

F10이 더한 화면의 글은 모두 이 부록 E의 것이고 '~습니다' 꼴이다(본문 FR은 글을 옮겨 적지 않고 여기를 가리킨다). F09의 글 가운데 분석 5.3이 고친 것은 둘("폴더에 접근할 수 없습니다", "모델을 읽지 못했습니다")뿐이고, 나머지 F09 글은 `~다` 꼴로 남아 있다(2026-12-20의 코드: "폴더를 다시 읽지 못했습니다: …", "주소가 가리키는 … 찾지 못했습니다", "이 주제영역에 보일 엔터티가 없습니다", "엔터티를 고르면 속성이 보입니다", "… `model.yaml`이 있는 폴더가 없습니다", "화면을 그리다 오류가 났습니다", 시작 화면의 "이 폴더를 읽을 권한이 없습니다"·"폴더를 찾지 못했습니다"·"예제를 받지 못했습니다: …". 결정 기록의 남은 한계). `external-change`는 비울 실행 취소·다시 실행 기록이 있었을 때만 뜬다(FR-07). 같은 띠가 이미 있으면 새로 쌓지 않는다.

`<이유>`는 오류의 `message`(없으면 `String(오류)`)의 앞 200자이고 한 줄로 이스케이프한다(F09의 띠와 같다).

### E.3 대화상자

- **지우기**(`dialog-delete`): 제목 "`<보이는 이름>` 지우기". 본문의 첫 줄은 경우마다 하나다.
  - 주제영역 탭, 그 영역의 엔터티: "이 주제영역에서만 빼거나 모델에서 지울 수 있습니다." 버튼 "이 주제영역에서 빼기"(보조), "모델에서 지우기"(위험), "취소".
  - 주제영역 탭의 바깥 상자: "이 엔터티는 이 주제영역에 없습니다. 모델에서 지울 수만 있습니다." 버튼 "모델에서 지우기", "취소".
  - 전체 탭: "모델에서 지웁니다." 버튼 "모델에서 지우기", "취소".
  - 둘째 줄은 함께 없어지는 것이 있을 때만: "모델에서 지우면 관계 `<n>`개, 서브타입 `<m>`개, 주제영역 `<k>`곳의 자리와 자식 엔터티의 이주된 속성도 없어집니다."(FR-10의 세 수. `<k>`는 그 엔터티를 멤버로 가진 주제영역의 수이고 그 영역 배치의 자리도 함께 빠진다. 0인 것은 뺀다. 관계가 0이면 끝이 "…의 자리도 없어집니다."처럼 "와 자식 엔터티의 이주된 속성"이 없이 "도 없어집니다."다. 셋 다 0이면 줄이 없다). "취소"는 보조이고 `Escape`다.
- **충돌**(`dialog-conflict`): 제목 "밖에서 바뀐 파일". 본문 "저장하려던 파일이 이 창 밖에서 바뀌었습니다: `<경로 셋까지, 쉼표로>`(외 `<n>`개)". 버튼: "밖의 것 받기"(주. 저장하지 않은 편집을 버립니다), "내 편집으로 덮어쓰기"(보조). 버리는 것은 툴팁이 아니라 본문 아래의 보조 글(`dialog-conflict-take-theirs-note`, 12px) "밖의 것 받기는 저장하지 않은 편집을 버립니다."로 보이고 그 버튼의 `aria-describedby`다.
- **저장하지 않은 편집**(`dialog-unsaved`, FR-06의 전환): 제목 "저장하지 않은 편집". 본문 "파일에 쓰지 못한 편집이 있습니다. 옮기면 그 편집은 없어집니다." 버튼: "버리고 옮기기"(위험. `-discard`), "취소"(보조. `-cancel`, `Escape`).

### E.4 토스트와 칸 아래 글

- **거부 토스트**: `고치지 못했습니다: <한국어로 옮긴 message>`(`refusalText`). 묶음이면 끝에 `(명령 <n>)`이 붙는다(1부터). `__erd.execute`의 결과는 코어의 영어 그대로다. 권한 거부·편집할 수 없음은 토스트가 아니라 띠다. `nothing-to-undo`·`nothing-to-redo`는 토스트가 없다(FR-08).
- **사라진 대상의 초안**(FR-04 "편집 중인 칸"): 초안이 있는 칸·필드의 엔터티나 속성이 모델의 변경(밖의 변경, 실행 취소·다시 실행, MCP)으로 없어져 칸이 내려가면, 명령 없이 같은 토스트에 `고치지 못했습니다: <코어의 not-found 문구> — 적은 글 "<글>"은 저장하지 않았습니다`를 낸다. 문구는 그 초안이 낼 명령이 받을 것(`entity "<id>" does not exist`, 엔터티가 있으면 `attribute "<id>" does not exist in entity "<id>"`)이고, `<글>`은 공백을 한 칸으로 모은 한 줄에 30자(코드 포인트)를 넘으면 30자 뒤 `…`다. 대상이 남은 채 칸이 내려가면(다른 엔터티를 고름) 토스트가 없고, 폴더나 모델이 바뀌어 내려가면(세대가 다름) 토스트가 없다.
- **칸 아래 글**(`attr-row-<id>-name-error`·`-type-error`, `new-entity-error`, 폼 필드 아래): "논리명은 비울 수 없습니다", C.3의 타입 글, C.1의 ID 글, `id-taken`이면 코어의 문구 그대로. `attr-add-error`는 코어가 `attribute.create`를 거부했을 때의 코어 문구다(빈 글은 오류 없이 아무것도 하지 않는다). 속성 표의 `attr-row-<id>-name-error`·`-type-error`는 칸 안이 아니라 그 속성 줄 바로 아래의 줄(`<td colSpan={5}>`, 표의 너비)에 있고 글이 있는 동안만 그 줄이 있다. 글 안의 예(`string(100)`, `decimal(12,2)`)는 줄을 바꾸지 않는다.
- **속성 표의 줄바꿈**: 물리명은 `_`에서 줄을 바꾼다. `_`가 앞 줄 끝에 들면 그 뒤에서, 들지 않을 때만 그 앞에서 바꾸어 `_`가 홀로 서지 않는다(`<wbr>`를 `_`의 양쪽에 두고 브라우저가 뒤의 것을 먼저 쓴다). 타입(`string(200)`, `VARCHAR(200)`)은 한 덩어리이고 칸에 들지 않을 때 첫 `(` 뒤에서만 바꾼다(`string(` / `200)`). 칸보다 넓은 한 조각만 그 안에서 나뉜다.
- **그 밖의 글**: 이주된 속성 칸의 `title` "관계에서 이주된 속성이라 여기서 고치지 못합니다", 주제영역이 없을 때 `entity-areas-empty` "주제영역이 없습니다", 물리명이 없는 이름 칸의 자리 표시 글은 속성 ID.

## F. `window.__erd`에 더하는 것 (FR-18)

F09 부록 F의 `ErdDebug`에 더한다. `version`은 1 그대로다.

```ts
interface ErdDebug {
  // F09의 여섯은 그대로
  execute(command: unknown): Promise<EditResult>;
  undo(): Promise<EditResult>;
  redo(): Promise<EditResult>;
  commands(): readonly CommandLogEntry[]; // 얼린 사본, 오래된 것 먼저
}

type EditResult =
  | { ok: true; id?: string; ids?: (string | null)[]; changed: boolean } // changed: 모델 객체가 바뀌었다
  | {
      ok: false;
      code: RejectionCode | 'not-editable' | 'not-writable';
      message: string;
      index?: number;
    };

type CommandLogEntry =
  | {
      seq: number; // 1부터, 폴더를 열 때 다시 1
      kind: 'execute';
      origin: 'ui' | 'debug';
      model: string; // 모델 폴더 경로
      command: unknown; // 받은 그대로의 JSON 사본(코어가 복사하기 전)
      ok: boolean;
      code?: string; // 거부의 code
      id?: string;
      ids?: (string | null)[];
      changed?: boolean;
    }
  | {
      seq: number;
      kind: 'undo' | 'redo';
      origin: 'ui' | 'debug';
      model: string;
      ok: boolean;
      code?: string;
    }
  | {
      seq: number;
      kind: 'reset'; // 편집기를 새로 만듦
      model: string;
      reason: 'open' | 'switch' | 'external' | 'conflict' | 'partial-save';
    };

// state()에 더하는 것
interface ErdState {
  // F09의 것은 그대로
  edit: {
    permission: 'granted' | 'prompt' | 'denied' | 'none'; // none: 열린 폴더가 없다
    save: 'idle' | 'saving' | 'saved' | 'failed' | 'conflict';
    pending: boolean; // 저장하지 않은 편집이 있다(지금 모델 !== 저장한 모델)
    canUndo: boolean;
    canRedo: boolean;
  };
}
```

- `not-editable`의 문구는 `the model cannot be edited now`, `not-writable`은 `no permission to write the folder`다(영어. 코어의 문구와 같은 꼴).
- `execute`가 받은 값은 `structuredClone`할 수 없으면 기록의 `command`에 `null`을 적고 코어에 그대로 넘긴다(코어가 `invalid-command`로 답한다).
- 기록의 `execute` 줄은 코어의 거부도 적는다. 기록에 적는 것은 코어가 답한 것뿐이다: 코어에 가기 전의 거부(`not-editable`, `not-writable`. FR-04 1·2번)는 답만 하고 적지 않는다(다시 실행해도 그 `code`를 낼 수 없다). 같은 결과 시험(AC-03)은 `ok`인 줄과 `undo`·`redo`를 차례로 다시 실행하고, 거부 줄은 같은 `code`가 나오는지만 본다. `reset` 줄을 만나면 그때 디스크의 모델로 편집기를 새로 만든다(그 시나리오에는 `open` 하나뿐이다).

## G. E2E

### G.1 `agent-browser` 시나리오 (개발 서버 4310)

| #   | 하는 일                                                                                                                              | 확인                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| E1  | `open-example` → `tree-area-sales` → `add-entity` → 논리명 `배송`, 물리명 `DELIVERY` → 만들기 → `attr-add`에 속성 셋                  | `node-delivery`가 화면 가운데쯤에 있고 `__erd.commands()`의 끝 넷이 AC-01의 것. `sync-status`가 `saved`. 화면을 찍는다                      |
| E2  | `node-customer`를 끌어 옆으로 놓는다                                                                                                | 끝 줄이 `layout.placeNodes`, `view()`의 `customer` 자리가 그 값. 선이 다시 그려졌다(찍은 화면)                                               |
| E3  | `order`를 고르고 `ord_dtm`의 이름 칸을 고친 뒤 `Ctrl+Z`, `Ctrl+Shift+Z`                                                             | 칸의 글이 바뀌고 돌아오고 다시 바뀐다. 이주된 `cust_no`의 칸이 꺼져 있다                                                                    |
| E4  | 페이지에서 OPFS의 `example-shop/entities/tag.yaml`의 `name`을 고쳐 쓴다(F09 G.1 S5의 방법)                                           | 3초 안에 `notice-external-change`, `undo`가 꺼짐                                                                                           |
| E5  | `catalog` 탭에서 `tag`를 고르고 `Delete` → "모델에서 지우기"                                                                         | `node-tag`가 없고 `issues`가 0·0                                                                                                           |
| E6  | 디자인 리뷰: 시작 화면, 상단 바, 트리와 목록, 탭, 캔버스, 오른쪽 패널(표·폼), 대화상자, 토스트, 알림 띠를 1440×900에서 찍는다         | Design System의 값과 견준다(부록 J). 결과를 결정 기록에 적는다                                                                              |

### G.2 Playwright 파일 (`packages/web/e2e/`)

새 파일: `edit-entity`, `edit-attr`, `move`, `display`, `undo`, `external`, `same-result`, `design`. 고치는 파일은 아래 표이고 `structure`는 그대로 통과해야 한다. F09의 나머지 시험은 고치지 않고 통과해야 한다.

| 파일·자리                                | 지금의 단언                                                                  | F10 뒤                                                                                                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url.spec.ts` 79~101행(F09 AC-28)        | 물리명으로 바꾸고 새로고침하면 물리명이 기억돼 있다(IndexedDB)               | 예제(OPFS, 쓰기 가능)에서 바꾸면 `layout.update`가 나가고, 새로고침 뒤 물리명이 **배치 파일에서** 온다. 드러내기가 바꾼 이름 설정은 새로고침 뒤 남지 않는다 |
| `canvas.spec.ts` 209행                   | 바깥 상자를 누른 뒤 `entity-header`가 `카테고리`를 담는다                    | `entity-form` 안의 `entity-field-name`의 값이 `카테고리`다                                                                                                       |
| `a11y.spec.ts` 36~64행                   | 버튼 높이 36~40px, 속성 표의 정의 열 160px 이상                              | 버튼 32(작은 것·세그먼트 안) 또는 40, 탭·목록 줄 44 이상. 정의 열이 없어 표의 칸이 키·이름·타입·NOT NULL이고 오른쪽 패널 320px에서 가로로 넘치지 않는다             |
| `a11y.spec.ts`의 명암                    | F09 색의 쌍                                                                  | 부록 J의 `textPairs`                                                                                                                                             |
| `a11y.spec.ts` 84~85행                   | 포커스 고리가 옛 강조색 `rgb(56, 104, 233)`(`#3868e9`)                       | 포커스 고리가 `--primary`(`#1447e6`)의 16% 섞은 색 3px(Design System). 값은 계산된 스타일로 본다                                                                  |
| `search.spec.ts` 137~183행(F09 AC-28 (1)~(4)) | 드러내기가 바꾼 이름 설정이 새로고침 뒤에도 기억돼 있다                 | 드러내기가 바꾼 이름 설정은 이 창의 덮어쓰기라(FR-12) 새로고침 뒤 `catalog` 배치의 `display`로 돌아간다: (1)(2)는 `logical`(예제에 `display` 없음), (3)(4)는 새로고침 전 OPFS의 `layouts/catalog.json`에 있는 `display.names`(없으면 `logical`. 시험이 파일을 읽어 기대값으로 쓴다). 새로고침 전의 드러내기 단언은 그대로다          |
| `canvas.spec.ts`의 점 격자, 끌기         | 20px 점, `nodesDraggable` 거짓                                               | 16px 점. 예제에서는 상자가 끌린다(`react-flow__node.draggable`)                                                                                                  |
| `perf.spec.ts`                           | F09 예산                                                                     | 같은 예산에 AC-14를 더한다                                                                                                                                       |

공통 도우미 `e2e/support/`에 더한다: OPFS의 모델 폴더를 `{ 경로: 글 }`로 읽기(전후 비교), 그것을 임시 폴더에 써서 빌드한 CLI의 `validate`를 부르기(AC-01), 명령 기록을 Node에서 코어로 다시 실행해 메모리 폴더의 `{ 경로: 글 }`을 내기(AC-03. `loadModel` → `listReservedFiles` → `createEditor` → 줄마다 실행 → `writeChanges`), 마우스로 상자 끌기(`page.mouse`의 `down`·`move` 10단계·`up`).

`same-result.spec`의 시나리오(예제, 한 세션): `add-entity`로 `배송`(`DELIVERY`) 만들기 → 속성 셋 → 둘째 속성 PK 켜기 → 셋째 속성 "위로" → 첫 속성 타입 `string(20)` → `order` 정의 고치기 → `tag`를 `sales`에 넣기 → `node-delivery` 끌기 → `names-physical` → `Ctrl+Z` 두 번 → `Ctrl+Shift+Z` 한 번 → `whenIdle()`. 그다음 OPFS 폴더와 다시 실행한 메모리 폴더를 견준다.

`external.spec`의 "주석 한 줄"(AC-16): 예제를 연 뒤 시험이 OPFS의 `entities/order.yaml` 끝에 `# 메모` 줄을 더하고 다시 읽기를 기다린 다음(`external-change`가 뜨면 닫는다), 화면에서 `order`의 정의를 고친다. 저장이 주석 없는 정규형을 쓰고, 그 뒤의 다시 읽기에서 띠가 없다.

## H. 사람이 한 번 확인할 것 (AC-18, 7장 1·3, 결정 24)

실제 Chrome 정식판에서 `pnpm build` 뒤 `pnpm --filter web preview`(4311). 결과와 브라우저 버전·OS를 결정 기록에 적는다. 약 15분. H6은 선택이다.

| #   | 하는 일                                                                                                  | 기대                                                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | "폴더 열기"로 예제의 사본(Git 저장소 안)을 고르고 속성 이름을 고쳐 Enter                                  | 쓰기 권한 확인 창이 뜨고, 허용하면 저장된다. `git diff`가 그 엔터티 파일 하나다. 거부하면 칸이 적은 글 그대로 열려 있고(`Escape`면 원래 값) `permission` 띠                  |
| H2  | 같은 사본 폴더를 창에 끌어놓고 상자 하나를 끌어 놓는다                                                    | 쓰기 권한 확인 창이 뜨고 배치 파일 하나만 바뀐다(`git status`). 창이 뜨지 않거나 거부되면 7장 1의 갈래를 결정 기록에 적는다               |
| H3  | 브라우저를 껐다 켜고 H1의 폴더를 다시 연 뒤 편집한다                                                      | 다시 열기의 읽기 권한 뒤에 쓰기 권한을 또 묻는지("방문할 때마다 허용"을 골랐으면 묻지 않는지) 적는다                                     |
| H4  | 화면에서 속성 하나를 고친 뒤, 편집기에서 다른 엔터티 파일을 고쳐 저장하고, `git checkout`으로 되돌린다     | 첫 번은 `external-change` 띠가 뜨고 화면이 따른다. 둘째는 비울 기록이 없어 띠가 새로 뜨지 않고 화면만 따른다(FR-07)                       |
| H5  | 편집한 뒤 `git diff`로 바뀐 파일을 본다(엔터티 만들기, 옮기기, 표시 설정)                                 | 만들기는 엔터티·주제영역·배치 파일, 옮기기는 배치 파일 하나, 표시 설정은 배치 파일의 `display` 한 줄이다                                 |
| H6  | (선택) 화면 읽기 프로그램(NVDA 등)을 켜고 `주문`의 범위를 "논리"로 바꾼다                                | 거부 토스트(`role="status"`, 결정 24) "고치지 못했습니다: …"를 읽는다. 읽지 않으면 결정 기록에 적는다                                   |

## I. 저장과 다시 읽기의 차례 (FR-06, FR-07, AC-17)

### I.1 일마다

| 일                     | 시작 조건                                         | 겹치면                                                                                     | `whenIdle()`         |
| ---------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------- |
| 편집 동작              | 편집할 수 있음(결정 25), 권한 대기가 없음          | 권한을 기다리는 동안 다른 편집 동작은 받지 않는다                                          | 기다리지 않는다(동기) |
| 쓰기                   | `M !== S`, 충돌 대화상자 없음, 쓰기가 돌지 않음    | 도는 동안 편집이 오면 끝난 뒤 하나 더(줄에 하나)                                           | 기다린다. `save-failed`면 기다리지 않는다 |
| 충돌 확인              | 쓰기의 첫 단계                                    | 다르면 대화상자. 쓰기가 멈춘다                                                             | 대화상자면 기다리지 않는다 |
| 다시 읽기(F09)         | F09의 신호와 모으기. 단 `M === S`일 때만 시작      | 시작한 뒤 쓰기가 있었거나 끝날 때 `M !== S`면 결과를 버리고 "쓰기 뒤 다시 읽기" 표시. 표시는 `M === S`가 될 때 신호 하나가 된다. 저장이 멈춘 동안은 표시만 남는다 | F09 그대로. 표시만 남은 것은 기다리지 않는다 |
| 밖의 변경의 처리       | 다시 읽기의 결과가 밖의 변경                      | 편집기를 새로 만든다(이력 비움, `reset`, 띠)                                               | 다시 읽기의 일부      |
| "다시 시도"            | 사용자 동작(권한을 청할 수 있다)                  | 쓰기와 같다                                                                                | 기다린다              |
| 전환(모델·폴더·주소)   | F09 그대로. 폴더 선택 창·끌어놓기의 핸들·다시 열기의 권한 요청은 기다리기 전에(사용자 동작 안) | 핸들을 얻은 뒤, 세대를 올리기 바로 전에 저장 줄이 비기를 기다린다. 그 뒤 `M !== S`면 `dialog-unsaved`(취소면 얻은 핸들을 버린다). 기다리는 동안 온 전환은 마지막 것만 | 기다린다. 대화상자면 기다리지 않는다 |

세대(F09 FR-08)는 그대로이고, 전환이 세대를 올리는 때(`controller.ts`의 `selectModel`의 `gens.nextModel()` 등)를 저장 줄을 기다린 뒤로 옮긴다. 그래서 쓰기는 언제나 자기 세대 안에서 끝나고 그 결과(굳힌 기록, `edit.save`)를 적는다.

디스크 글 기록: 읽기·다시 읽기·충돌 확인은 저마다 임시 기록에 읽고, 굳힌 기록은 처음 읽기의 적용, 성공한 쓰기, 다시 읽기의 적용에서만 바뀐다(FR-07).

### I.2 단위 시험의 차례

F09 부록 I.2와 같은 미루는 어댑터(`createMemoryFileSystem`을 감싼 것)와 가짜 감시로 본다.

| #   | 차례                                                                                                           | 기대                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| W1  | 편집 → 쓰기 끝 → 감시 신호 → 다시 읽기 끝                                                                       | 밖의 변경이 아니다. `canUndo` 참, 띠 없음, `revision` 그대로, `reloads` +1                                   |
| W2  | 편집 → 쓰기 끝 → 시험이 다른 엔터티 파일을 고침 → 신호 → 다시 읽기 끝                                           | 밖의 변경: 편집기가 새것, `canUndo` 거짓, `external-change`, 기록 끝이 `reset`                              |
| W3  | 다시 읽기 시작(읽기를 멈춰 둠) → 편집 → 쓰기 끝 → 읽기를 풀어 줌                                                | 그 다시 읽기의 결과를 버린다(`reloads` 그대로). 쓰기가 끝나 `M === S`이므로 다시 읽기 하나가 더 돌고 밖의 변경이 아니다 |
| W4  | 편집 A → 쓰기 시작(멈춤) → 편집 B, C → 풀어 줌                                                                  | `writeChanges`가 두 번(A, 그다음 B·C를 함께). 겹쳐 부르지 않는다                                             |
| W5  | 편집 → 쓰기 전에 시험이 그 파일을 고침 → 쓰기                                                                    | `dialog-conflict`, 쓰기 0번. "밖의 것 받기"면 밖의 글이 보이고 기록 끝이 `reset`(`conflict`)                  |
| W6  | W5에서 "내 편집으로 덮어쓰기"                                                                                   | 그 파일이 내 글이다. 다음 다시 읽기가 밖의 변경이 아니다                                                     |
| W7  | 첫 `writeText`가 거부되는 어댑터에서 편집                                                                        | `save-failed`, `pending` 참, 파일 그대로. "다시 시도"(어댑터를 고친 뒤)가 쓰고 띠가 내려간다                   |
| W7b | W7의 `save-failed`에서 `undo()`                                                                                  | `M === S`: 띠가 내려가고 `pending` 거짓, `edit.save`가 실패 전 값, 쓰기 0번                                  |
| W8  | 새 파일 둘을 쓰는 편집에서 둘째 `writeText`가 거부됨                                                             | `save-partial`, 곧바로 다시 읽기, 편집기가 새것(`reset`의 `partial-save`)                                    |
| W9  | 주석이 든 파일을 읽은 뒤 그 엔터티를 편집 → 쓰기 → 다시 읽기                                                     | 밖의 변경이 아니다(기록이 쓴 글로 바뀌었다)                                                                  |
| W10 | 쓰기가 도는 동안 다른 모델로 전환                                                                               | 전환이 쓰기를 기다린다(그동안 `modelGen` 그대로). 쓰기가 끝난 뒤 세대가 오르고 새 모델을 읽으며 기록 끝이 `reset`(`switch`) |
| W10b | W10에서 기다린 쓰기가 실패(또는 `save-failed`에서 전환)                                                       | `dialog-unsaved`. "취소"면 모델·세대 그대로, "버리고 옮기기"면 누른 때 떠나는 모델의 `reset`(`switch`)을 적어 편집을 버리고, 전환이 성공하면 새 모델의 `reset`(`switch`)이 뒤에 붙는다 |
| W10c | `save-failed`에서 "폴더 열기"(가짜 `pickFolder`) → "취소"                                                        | `pickFolder`가 첫 `await` 전에 불린다. 대화상자 뒤 `beginFolder`가 불리지 않고 얻은 핸들이 기억되지 않는다      |
| W11 | 권한 `prompt`인 가짜 핸들에서 편집 동작 둘을 잇달아                                                              | `requestPermission`이 한 번, 둘째 동작은 받지 않는다. `granted`면 첫 편집만 실행된다                         |
| W11b | `requestPermission`이 `NotAllowedError`를 던지거나 `prompt`를 돌려줌                                            | 편집이 실행되지 않고 `permission` 띠. 칸은 적은 글 그대로 편집 중이다(`Escape`면 원래 값. 분석 5.1). 권한은 `queryPermission`의 값(`prompt`)이고 `denied`가 아니다. 다음 동작이 다시 청한다 |
| W12 | `save-failed`인 채 감시 신호를 열 번(모으기 시간을 넘겨)                                                         | 다시 읽기 0번(`reloads` 그대로), 다시 예약되지 않으며 `whenIdle()`이 풀린다                                   |
| W13 | 충돌 확인의 읽기 중 시험이 다른 파일을 고침 → "내 편집으로 덮어쓰기", 버린 다시 읽기 하나                         | 굳힌 기록은 쓴 파일만 바뀐다. 다음 다시 읽기가 고친 다른 파일로 밖의 변경을 알아본다                           |

## J. 디자인 시스템 맞추기 (FR-17, AC-21)

왼쪽이 F09 원본의 자리, 오른쪽이 F10 뒤의 값이다. 값은 `CLAUDE.md` Design System(2026-12-17판)의 것이다.

| 자리                                                           | 바뀌는 것                                                                                                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/styles.css`, `src/ui/theme.ts`                            | 토큰을 CSS 변수로. `colors`: `primary #1447e6`, `foreground #0c0a09`, `mutedForeground #79716b`, `secondaryOnMuted #57534e`, `muted ≈#f3f4f8`, `panel ≈#eef0f4`, `hover ≈#eaedf2`, `border #e7e5e4`, `destructive #e7000b`, `warning #ea580c`, `success #00a63e`, 뱃지의 바탕·글자 셋. 글꼴 목록과 크기 |
| `textPairs`(`contrast.test.ts`)                                | 쓰는 쌍을 다시 적는다: 흰 바탕의 본문·보조, `--panel`·`--muted` 위의 보조(`#57534e`), 선택 바탕의 본문, 주 버튼(흰 글자/`--primary`), 위험 버튼(흰/`--destructive`), 세 뱃지, 알림 띠, 토스트(흰/`--foreground`) |
| `TopBar.tsx`                                                   | 높이 56, 흰 바탕, 아래 1px `--border`. 이름 전환·표시 수준은 세그먼트. 문제 수는 뱃지(오류 있으면 위험, 경고만 주의, 없으면 정상). `undo`·`redo`(아이콘 버튼 32). `sync-status`는 점과 보조 글자 |
| `Notices.tsx`                                                  | 주의 뱃지 색(`#fff0e0`/`#c2410c`), 모서리 8, 닫기 아이콘 버튼                                                                                                                                          |
| `LeftPanel.tsx`, `Tree.tsx`, `EntityList.tsx`, `SearchBox.tsx`, `SchemaFilter.tsx` | 흰 바탕, 줄 44 이상, hover `--hover`, 고른 줄 선택 바탕, 입력란·선택 40. 수는 `tabular-nums`                                                                                                           |
| `TabBar.tsx`                                                   | 탭 44, 고른 탭 `--primary` 2px 밑줄과 600, 닫기 아이콘 16                                                                                                                                              |
| `ui/canvas/Canvas.tsx`, `nodes.tsx`                            | 바탕 `--panel`과 16px 점(`oklch(0.84 0.01 264)` 1px). 상자: 흰 바탕, 모서리 8, 1px `--border`, 고르면 `--primary` 1px와 3px 포커스 고리. 안의 선은 F09대로 PK와 나머지 사이 하나(더하지 않는다), 머리 글 12px 600. 크기는 F09의 `boxHeight` 그대로 |
| `Legend.tsx`, `ZoomButtons.tsx`, 미니맵                        | 카드(흰 바탕, 모서리 12~16, 카드 그림자), 버튼 32                                                                                                                                                      |
| `ui/right/*`                                                   | 탭 44, 표(머리 40·12px 500 보조, 행 48), 폼(라벨 14·600 위, 사이 8, 입력란 40), 체크 상자 20, 키 표시 뱃지                                                                                              |
| `StartScreen.tsx`, `UnsupportedScreen.tsx`, `ui/screens/*`, `DropOverlay.tsx` | 화면 제목 28/36 700, 카드, 주·보조 버튼 40                                                                                                                                                             |
| 새 구성요소                                                    | 토스트(56, 모서리 12, `--foreground` 바탕, 흰 14px), 대화상자(카드, 모서리 16), 위험 버튼(주 버튼 꼴, `--destructive` 바탕)                                                                              |
| `public/manifest.webmanifest`                                  | `background_color #eef0f4`, `theme_color #1447e6`                                                                                                                                                       |

모든 꾸밈은 CSS 변수를 거친다. 원본에 16진 색이 남는 곳은 `styles.css`의 `:root`, `theme.ts`, 매니페스트뿐이다(`design.spec`이 계산된 스타일로, 단위 시험이 원본 글로 본다).
