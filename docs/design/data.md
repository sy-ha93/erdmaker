# 데이터 설계서

2026-12-24 기준. erdmaker에는 DB가 없다. 이 문서는 데이터가 놓이는 곳 다섯과 그 구조, 서로의 관계, 바뀌는 규칙을 적는다.

- **필드마다의 정확한 정의**는 [모델 파일 형식 v0](../format-v0.md)와 `format/v0/schema/`의 JSON Schema다. 여기서 다시 정하지 않는다. 둘이 다르면 스키마가 맞다.
- 명령의 필드는 [API 필드 표](./api-tables.md)에 있다.

## 1. 데이터가 놓이는 곳

| 곳 | 무엇 | 수명 | 누가 쓰나 |
| --- | --- | --- | --- |
| 모델 폴더 | 모델의 원본(YAML·JSON) | Git과 함께 영구 | 화면, CLI, MCP, 사람의 편집기 |
| `<모델>/.erdmaker/changesets/` | MCP의 대기 중인 변경안(JSON) | 적용하거나 지울 때까지. Git에 올리지 않는다 | MCP 서버 |
| 브라우저 IndexedDB `erdmaker` | 마지막 폴더, 탭, 패널 너비, AI 설정 | 사이트 데이터를 지울 때까지 | 화면 |
| 브라우저 OPFS `example-shop/` | 예제 모델의 사본 | "예제 모델 열기"를 누를 때마다 새로 쓴다 | 화면 |
| 메모리 | 모델, 실행 취소 기록(100칸), 대화와 제안 | 창이 열린 동안 | 화면, MCP 서버 |

이 밖에 사람이 내보낸 파일(DDL, DBML, 엑셀, 그림, HTML 뷰어)이 있다. 모두 그때의 사본이고 앱은 다시 읽지 않는다. DDL과 DBML만 새 모델로 가져올 수 있다. HTML 뷰어에는 메모, `ext`, 단어, 용어를 뺀 모델이 JSON으로 들어 있다.

## 2. 묶는 단위

```mermaid
flowchart TB
  P[프로젝트<br>Git 저장소] --> M1[모델<br>model.yaml이 있는 폴더]
  P --> M2[모델]
  P --> DIC[공용 사전 폴더<br>여러 모델이 함께 쓸 수 있다]
  M1 --> G[주제영역 묶음] --> SA[주제영역<br>화면의 탭]
  M1 -.dictionaries.-> DIC
  M2 -.dictionaries.-> DIC
```

프로젝트를 적는 파일은 따로 없다. 연 폴더에서 깊이 3까지 `model.yaml`을 찾는다.

## 3. 모델 폴더의 파일

| 파일 | 한 파일에 담는 것 | 이름 |
| --- | --- | --- |
| `model.yaml` | 형식 버전, 대상 DBMS, 스키마, 사전 경로, 주제영역 묶음 | 고정 |
| `entities/*.yaml` | 엔터티 하나와 그 속성, 키 | 만들 때 `<id>.yaml` |
| `relationships/*.yaml` | 관계 하나 | 같다 |
| `subtypes/*.yaml` | 서브타입 묶음 하나 | 같다 |
| `subject-areas/*.yaml` | 주제영역 하나와 소속 엔터티 ID | 같다 |
| `layouts/*.json` | 주제영역 하나(또는 전체)의 좌표와 표시 설정 | `<주제영역 ID>.json`, 전체는 `_model.json` |
| `dictionary/*.yaml` | 단어, 용어, 도메인의 목록 | 자유 |

읽을 때는 파일 이름이 아니라 안의 `id`를 본다.

### 나눈 이유

- **객체 하나에 파일 하나**: 두 사람이 다른 엔터티를 고치면 Git이 충돌 없이 합친다.
- **좌표를 따로**: 상자를 옮겨도 모델의 차이가 생기지 않는다.
- **FK 속성을 자식 파일에도 적는다**: 엔터티 파일 하나로 테이블의 컬럼 전체를 안다. 부모와 어긋나면 검증기가 잡는다.

## 4. 개체의 관계

```mermaid
erDiagram
  MANIFEST ||--o{ AREA_GROUP : "areaGroups"
  AREA_GROUP |o--o{ SUBJECT_AREA : "group"
  SUBJECT_AREA }o--o{ ENTITY : "entities"
  SUBJECT_AREA ||--o| LAYOUT : "subjectArea"
  LAYOUT ||--o{ NODE : "nodes"
  NODE }o--|| ENTITY : "키가 엔터티 ID"
  ENTITY ||--o{ ATTRIBUTE : "attributes"
  ENTITY ||--o{ KEY : "keys"
  KEY }o--o{ ATTRIBUTE : "attributes"
  ENTITY ||--o{ RELATIONSHIP : "parent"
  ENTITY ||--o{ RELATIONSHIP : "child"
  RELATIONSHIP ||--o{ ATTRIBUTE : "migratedFrom"
  ENTITY ||--o{ SUBTYPE : "supertype"
  SUBTYPE ||--|{ SUBTYPE_MEMBER : "members"
  SUBTYPE_MEMBER }o--|| ENTITY : "entity"
  ATTRIBUTE }o--o| DOMAIN : "domain"
  ATTRIBUTE }o--o| TERM : "term"
  TERM }o--o{ WORD : "words"
  TERM }o--o| DOMAIN : "domain"
```

| 개체 | 식별자 | 유일한 범위 |
| --- | --- | --- |
| 엔터티, 주제영역, 서브타입 | `id` | 모델 안에서 종류마다 |
| 관계와 서브타입 멤버 | `id` | 모델 안에서 둘이 함께 |
| 속성, 키 | `id` | 엔터티 안 |
| 단어, 용어, 도메인 | `id` | 모델이 읽는 사전 전체에서 종류마다 |
| 모델 | `id` | 프로젝트 안(P01) |

### ID

처음 이름에서 만들고 그 뒤로 바꾸지 않는다. 물리명이 있으면 물리명, 없으면 논리명이 재료이고 한글은 로마자로 옮긴다. 겹치면 `_2`, `_3`을 붙인다. 규칙은 [core-commands FR-05](../specs/core-commands.md)다.

## 5. 핵심 데이터 규칙

### 논리와 물리

한 객체에 함께 둔다. `name`이 논리명, `physical.name`이 물리명이다. 한쪽에만 있는 것은 `scope`(`both`, `logical`, `physical`)로 표시한다. 속성의 범위는 엔터티의 범위를 넘지 못한다(R08).

### 타입이 정해지는 차례

1. 속성의 `physical.types`(그 DBMS에 직접 적은 타입)
2. 속성의 `domain`이 가리키는 도메인의 `physicalTypes`
3. 도메인이나 속성의 논리 타입을 그 방언으로 옮긴 것

논리 타입의 기본형은 열하나다: `string`, `binary`, `decimal`, `float`, `time`, `datetime`, `integer`, `boolean`, `date`, `json`, `uuid`.

### 이주된 속성

부모 키의 속성이 자식으로 옮겨 온 것이 FK 속성이다.

| 필드 | 뜻 |
| --- | --- |
| `migratedFrom` | `{ relationship, attribute }` 목록. 둘 이상이면 여러 관계가 한 속성을 함께 쓴다(단일화) |
| `rolenamed: true` | 자식에서 따로 지은 이름이다. 부모 이름이 바뀌어도 따라가지 않는다 |

- 타입은 언제나 부모를 따른다(R06).
- 식별 관계와 서브타입에서 온 속성은 자식의 PK에 든다(R05).
- 비식별 관계의 NOT NULL은 관계의 부모 쪽 카디널리티에서 나온다(필수면 NOT NULL).

### 무결성

파일 하나의 모양은 JSON Schema가, 파일 사이의 규칙은 검증기의 R01~R12가 본다.

| 규칙 | 한 줄 요약 |
| --- | --- |
| R01 | ID가 겹치지 않는다 |
| R02 | 모든 참조가 실제 객체를 가리킨다 |
| R03 | PK는 엔터티마다 하나 이하 |
| R04 | 부모 키의 속성마다 자식 속성이 정확히 하나 |
| R05 | 식별 관계로 온 속성은 자식 PK 안 |
| R06 | 이주된 속성의 타입과 이름이 부모와 같다(이름은 롤네임이면 예외) |
| R07 | 재귀 관계에는 롤네임이 있다 |
| R08 | 범위가 소속 엔터티를 넘지 않는다 |
| R09 | 배치는 그 주제영역의 엔터티와 실제 관계만 가리킨다 |
| R10 | 스키마 이름이 유일하고 목록에 있다 |
| R11 | 같은 스키마 안에서 테이블명이 유일하다 |
| R12 | 주제영역 묶음의 ID가 유일하고 참조가 맞다 |
| P01, P02 | 프로젝트 안에서 모델 ID가 유일하고, 모델 안에 모델이 없다 |

명령은 새 오류를 만들면 거부된다. 밖에서 고친 파일의 오류는 막지 않고 보인다.

## 6. 변경안 파일

`<모델>/.erdmaker/changesets/<id>.json`. MCP 서버가 쓴다. MCP로 적용하거나 화면에서 받거나 거절하면 지워진다.

| 담는 것 | 이유 |
| --- | --- |
| 제목, 설명, 만든 도구와 때 | 무엇인지 알아보게 |
| 쌓인 코어 명령 | 적용은 지금 파일에 이 명령들을 `batch` 하나로 다시 실행하는 것이다 |
| 만든 ID | 다시 실행해도 같은 ID가 나오게 |

모델의 사본을 담지 않는다. 그사이 파일이 바뀌어 명령이 맞지 않으면 적용이 거부되고 파일이 남는다. 정확한 형식은 [mcp-server FR-03](../specs/mcp-server.md)이다.

## 7. 브라우저의 기억

IndexedDB `erdmaker`, 저장소 `kv`. 키 셋이다.

| 키 | 값 | 비고 |
| --- | --- | --- |
| `folder` | 고른 폴더의 핸들이나 OPFS 폴더 이름 | "다시 열기"에 쓴다. 경로는 브라우저가 알려 주지 않는다 |
| `state` | `version`, `lastModel`, `rightPanelWidth`, `rightPanelOpen`(닫았을 때만), 모델마다의 이름·열린 탭·고른 탭·스키마 필터·탭의 보기(`display`) | 모양이 틀리면 통째로 버린다 |
| `chat` | 제공자, 모델, 주소, `keepKeys`, 키 | 키는 저장을 켰을 때만 |

기억하지 않는 것: 확대 비율, 스크롤, 고른 것, 대화 내용. 보기(논리명·물리명, 표시 수준)의 기본값은 배치 파일에 있고, 바꾼 것은 `display`에 있다([스펙](../specs/view-settings.md)).

## 8. 메모리의 구조

| 것 | 구조 |
| --- | --- |
| `Model` | `dir`과 종류마다의 `ModelItem` 목록. 항목은 `data`(파일의 내용), 파일 경로, 줄·칸 색인을 가진다 |
| 편집기 | 지금 모델, 검증 결과, 실행 취소·다시 실행 스택. 모델은 불변이고 바뀐 부분만 새로 만든다 |
| 디스크 글 기록 | 경로마다 마지막으로 읽거나 쓴 글. 쓰기 전에 디스크와 견줘 밖의 변경을 잡는다 |
| 명령 기록 | 실행·취소·다시 실행을 1,000줄까지. 시험과 진단용(`__erd.commands()`) |

## 9. 버전과 호환

- 형식의 버전은 `model.yaml`의 `formatVersion`이고 지금은 `0.1`이다.
- 1.0 전에는 호환을 깨는 변경이 있을 수 있다. 그때 버전을 올리고 변환 명령을 함께 낸다.
- 모르는 키는 오류다. 도구의 부가 정보는 `ext`에만 둔다.
- 같은 모델은 언제나 같은 바이트로 저장된다([쓰기 규칙](../format-v0.md#쓰기-규칙)).

## 10. 크기

| 것 | 값 | 근거 |
| --- | --- | --- |
| 완료 기준의 규모 | 테이블 363개 | 기획 7.1 |
| F12의 목표 | 테이블 1,000개 | 백로그 F12 |
| 명령 하나의 한도 | 깊이 32, 값 100,000개, 글 1,000,000자 | core-commands 부록 B |
| 실행 취소 | 100칸 | core-commands FR-08 |
