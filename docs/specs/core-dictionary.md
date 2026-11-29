# F05 `core-dictionary` 스펙

작성: 2026-11-29 (리뷰 전 초안) · 기준 문서: [stage1-backlog.md](../stage1-backlog.md) F05, [format-v0.md](../format-v0.md), [core-commands.md](./core-commands.md)(F03), [core-relationships.md](./core-relationships.md)(F04), [core-model-io.md](./core-model-io.md)(F02), [결정 기록](../decisions/core-dictionary.md), `CLAUDE.md`

- **상태**: Draft
- **브랜치**: `feature/core-dictionary`
- **분량**: 3일

"F03 FR-04"처럼 적은 것은 그 스펙의 절이고, 접두 없는 `FR-`와 `AC-`는 이 문서의 것이다. F03과 F04가 정한 것(편집기, 입력 검사, 받는 규칙 (가)(다)(나), 묶음, 이력, 이주)은 다시 적지 않는다.

## 1. 목적

사전(단어·용어·도메인)을 명령으로 고치고, 한글 이름을 사전 단어로 분해해 물리명을 만들고, 속성의 타입을 DBMS별로 풀고, 모델의 속성이 사전을 따르는지 검사해 준수율을 낸다. 분해가 여러 가지면 모두 돌려주고 코어가 하나를 고르지 않는다.

## 2. 지금 상태

- 사전은 이미 읽히고 검증된다. `loadModel`이 `model.yaml`의 `dictionaries`(없으면 `dictionary`) 아래의 `*.yaml`을 파일마다 항목 하나로 읽고(`packages/core/src/model/load.ts`, `dictionary-entries.ts`), 검증기가 단어·용어·도메인 ID의 겹침(`R01`)과 용어의 `words`·`domain`, 속성의 `term`·`domain`이 가리키는 것(`R02`)을 본다(`validate/rules/index.ts`, `entities.ts`). 사전 폴더는 모델 폴더 밖일 수 있고 여러 모델이 함께 쓴다.
- 명령 26종에 사전을 고치는 것은 없다. `attribute.create`·`attribute.update`는 `term`과 `domain`을 저장만 한다(F03 FR-07). `writeChanges`는 사전 항목을 쓰지도 지우지도 않는다(F03 FR-09, `command/model-shape.ts`의 `SAVED_LISTS`가 다섯 목록이다). 편집기의 끝 비교와 (가)(다)는 사전 목록에도 이미 스키마가 이어져 있다(`command/changes.ts`).
- F04는 이주된 속성의 `name`·`term`·`physical.name`을 이름 필드, `domain`·`type`·`physical.types`를 타입 필드로 다룬다(F04 FR-03의 6, `command/sync/values.ts`). 검증 규칙 `R06`은 `term`을 견주지 않는다.
- 형식 v0에 물리명의 구분자·대소문자를 정하는 설정과, 논리 타입(`dataType`)을 DBMS 타입으로 바꾸는 표는 없다(`format/v0/schema/`의 여덟 파일과 `docs/format-v0.md`를 읽어 확인했다). DBMS별 타입이 적히는 곳은 속성의 `physical.types`와 도메인의 `physicalTypes` 둘이다.
- **돌려 본 것**(2026-11-29, WSL2, Node 22.23.3, 빌드돼 있던 `packages/core/dist`와 이 스펙의 규칙을 옮긴 임시 스크립트. 구현은 아직 없다).
  1. 예제 사전의 용어 넷은 이름을 FR-04로 분해하면 후보가 하나씩이고 그 단어와 물리명이 용어의 `words`·`physicalName`과 같다.
  2. 예제의 속성 36개 가운데 이주된 것이 12개(롤네임 3개)다. FR-07의 대상은 27개, 준수 4개(`customer.cust_no`, `customer.cust_nm`, `order.ord_no`, `order.ord_dtm`), 위반 23건(모두 `unknown-word`)이다. 예제 사전의 단어가 `고객`, `주문`, `번호`, `명`, `일시` 다섯뿐이라서다. 단어 `상품`(`PROD`) 하나를 더하면 준수 6, 위반 21이다.
  3. AC-05의 `R02`들은 예제 사전에서 그 항목을 뺀 메모리 모델에 `validateModel`을 돌려 얻었다. 예제에서 `customer.cust_no`의 `term`을 지우는 `attribute.update`는 엔터티 파일 다섯을 바꾼다(F04의 전파).
  4. 빈 사전 데이터 `{}`는 `{}\n`으로 써지고 다시 읽힌다. 빈 목록은 `words: []`로 써진다. 0바이트 파일은 `schema` 오류다.
- **관찰**(요구가 아니다). 단어 10,000개와 용어 30,000개가 한 파일인 사전(6.4 MB, 29만 줄): `serializeModel` 1,860 ms, `validateModel` 212 ms, `loadModel` 7,770 ms(메모리 어댑터), 그 모델에서 예제 속성 하나의 `attribute.update` 301 ms. 엔터티 1,000개(속성 15개씩)에 그 사전으로 임시 스크립트의 검사 한 번은 색인까지 193 ms다.

## 3. 범위

**포함**: 명령 9종(부록 A): 단어·용어·도메인의 생성·수정·삭제. 순수 함수 넷: `decomposeTerm`(분해), `namingFor`(이름의 기준), `resolveType`(타입 풀기), `checkNaming`(준수 검사와 준수율). `writeChanges`가 사전 항목을 쓰고 지우는 것(FR-10). CLI `erdmaker check-naming <dir>`과 그것이 쓰는 `checkNamingProject`.

**제외**:

- 엑셀 가져오기. 동의어·금칙어의 해석(`synonyms`, `forbiddenWords`는 저장만 한다).
- 사전 변경을 엔터티 파일에 스스로 옮겨 적는 것(FR-02). 속성을 고치는 새 명령. 용어·도메인을 속성에 넣는 것은 F03의 `attribute.update`다.
- 논리 타입을 DBMS 타입 글자로 바꾸는 표(F06의 방언). 엔터티의 테이블명, 키·제약 이름의 검사.
- 목록 안의 자리를 옮기는 명령, 사전 파일을 나누거나 합치는 명령. 화면과 MCP에 붙이기(F13, F08).
- 형식과 검증 규칙의 변경. 없다(FR-13).

## 4. 정한 것

번호는 결정 기록에 옮길 때 쓰는 것이다. "버린 안"이 `—`이면 다른 쓸 만한 안이 없었다.

| # | 항목 | 선택 | 버린 안 | 이유 |
| --- | --- | --- | --- | --- |
| 1 | 명령 | `word`·`term`·`domain`마다 `create`·`update`·`delete`, 모두 9종 | 사전 파일을 통째로 바꾸는 명령 하나 | F03의 "종류마다 스키마 하나와 처리 하나"에 그대로 든다. 통째로 바꾸면 ID 규칙과 대상 찾기가 부르는 쪽으로 넘어간다 |
| 2 | ID의 재료 | 단어는 `abbreviation`, `englishName`, `name` 순. 용어는 `physicalName`, `name` 순. 도메인은 `name`. 한글은 F03 부록 C의 로마자 | 언제나 `name`의 로마자 | 예제의 단어 5개와 용어 4개의 ID가 이 규칙으로 나온다(`cust`, `no`, `cust_no`). 도메인은 영문 필드가 없어 예제의 `number` 같은 ID는 직접 준다 |
| 3 | 들어갈 파일 | 생성 명령의 `file?`(모델에 있는 사전 항목의 `file`). 없으면 그 종류의 목록을 가진 첫 사전 항목, 없으면 첫 사전 항목 | 언제나 정해진 파일 하나 | 형식이 파일마다 세 목록을 나눠 갖게 한다. 나눠 둔 사전에서 단어가 단어 파일로 간다 |
| 4 | 새 사전 파일 | 모델에 사전 항목이 하나도 없을 때만, 첫 사전 폴더의 `standard.yaml`(차지됐으면 `standard_2.yaml`…) | `file`에 새 경로를 받는 것 | 새 경로를 받으면 폴더 안인지, 대소문자, 예약 경로, 밖의 공용 폴더를 모두 따져야 한다. 1단계에 파일을 나누는 화면이 없다(F13의 제외) |
| 5 | 가리켜진 것의 삭제 | 연쇄가 없다. 용어가 쓰는 단어, 속성·용어가 쓰는 도메인, 속성이 쓰는 용어를 지우면 `R02`가 생겨 F03 FR-04가 거부한다 | 가리키는 쪽의 `term`·`domain`을 함께 지우는 연쇄 | 처리가 이주된 속성의 이름 필드를 직접 고치면 F04의 "맞추기만 바꾼다"와 부딪친다. `R06`이 `term`을 보지 않아 자식에만 남은 `term`도 있다. 도메인은 대신 넣을 타입이 정해지지 않는다 |
| 6 | 수정의 전파 | 없다. 사전 명령 9종은 사전 항목 하나만 바꾸고 엔터티 파일을 건드리지 않는다 | 용어의 물리명·도메인이 바뀌면 그 용어를 따르는 속성을 함께 고치는 것 | 공용 사전은 다른 모델도 쓰는데 편집기는 한 모델만 본다. 어긋남은 `checkNaming`이 알리고 `attribute.update`가 고친다. 부모 키 속성을 고치면 F04의 맞추기가 자식에 옮긴다 |
| 7 | 약어가 바뀐 단어 | 용어의 `physicalName`을 다시 쓰지 않는다. 적힌 `physicalName`이 단어 약어를 이은 것과 다른 용어를 `checkNaming`이 알린다 | 용어의 물리명을 언제나 단어에서 계산하는 것 | 적힌 물리명이 그 용어의 표준이다(형식의 필드이고 erd-editor와 맞춘 것이다). 알리지 않으면 약어 변경이 어디에도 드러나지 않는다 |
| 8 | 분해 | 모든 분해를 정해진 순서로 50개까지. 단위는 NFC로 정규화하고 공백을 뺀 코드 포인트. 대소문자를 가린다 | 가장 긴 단어부터 맞춘 하나 | 백로그의 수용 기준이다. 긴 것 우선은 순서에만 쓴다 |
| 9 | 안 맞는 부분 | 안 맞은 코드 포인트가 가장 적은 덮기의 안 맞은 조각들 | 왼쪽부터 가장 긴 단어를 집는 탐욕 | 더할 단어를 알려 주는 것이 쓰임새다(`상위카테고리번호` → `상위카테고리`). 탐욕은 앞에서 잘못 집으면 뒤의 맞는 단어까지 안 맞았다고 한다 |
| 10 | 물리명의 모양 | 약어를 적힌 그대로 `_`로 잇는다. 고정이다 | 설정으로 받는 것 | 형식 v0에 그 설정을 적을 자리가 없다(열린 질문 1) |
| 11 | 이름의 기준 | 속성의 `term`, 없으면 이름이 같은 용어, 없으면 단어 분해. 용어가 있으면 분해를 보지 않는다 | 언제나 분해 | 등록된 용어가 그 이름의 표준이고 도메인은 용어에만 있다. 용어가 없어도 단어가 모두 있으면 따른 것이다(F13: 단어를 더하면 경고가 사라진다) |
| 12 | API의 모양 | 계산은 순수 함수, 고치는 것은 명령. 명령은 사전에서 값을 계산해 넣지 않는다. `checkNaming`은 속성마다 `namingFor`의 답만으로 판단하고 CLI는 `checkNaming`만 쓴다 | 용어를 속성에 적용하는 명령(`attribute.applyTerm`) | 명령이 계산하지 않으면 조회와 명령이 다른 답을 낼 수 없다. 코어가 후보를 고르지 않는다는 요구와도 맞는다 |
| 13 | 타입 풀기 | 속성의 `physical.types[dbms]`, 도메인의 `physicalTypes[dbms]`, 논리 타입 순. 논리 타입은 글자로 바꾸지 않고 그대로 돌려준다 | 논리 타입 → DBMS 타입 표를 F05에 두는 것 | 형식에 그 표가 없고 방언은 F06이 인터페이스로 둔다(열린 질문 2) |
| 14 | 도메인 불일치 | 기준 용어에 `domain`이 있는데 속성의 `domain`이 그 ID가 아닌 것. `physical.types`로 덮은 것은 위반이 아니다 | 풀린 타입을 견주는 것 | ID 비교는 DBMS와 상관없이 답이 하나다. 덮어쓰기는 형식이 둔 길이다 |
| 15 | 검사의 대상 | 속성. 롤네임이 아닌 이주 속성은 빼고, 롤네임 속성은 이름만 본다 | 모든 속성을 세는 것 | F04가 그 속성들의 이름·타입을 원본에서 받아 적는다. 원본 하나의 위반이 자식 수만큼 불어나지 않고, 고칠 자리가 하나다 |
| 16 | 위반의 종류 | `unknown-word`, `term`, `abbreviation`, `domain` 넷. 모두 경고다 | 백로그의 셋만 | `term`(없는 용어, 용어와 다른 이름)이 없으면 그런 속성을 준수로도 위반으로도 셀 수 없다 |
| 17 | 준수율 | 위반이 없는 대상 속성 수 ÷ 대상 속성 수. 백분율은 소수 첫째 자리까지 버림 | 반올림 | 하나라도 어기면 `100.0`이 나오지 않는다 |
| 18 | 검증기와의 관계 | `checkNaming`은 따로 부른다. `validateModel`과 `editor.issues`에 넣지 않는다 | 검증기의 경고 규칙으로 더하는 것 | 명령마다 사전 색인과 전체 검사를 돌리지 않는다. `erdmaker validate`의 출력이 그대로다 |
| 19 | CLI의 종료 코드 | 위반은 종료 코드를 바꾸지 않는다. 0은 검증 오류 없음, 1은 검증 오류, 2는 검사 못 함 | 위반이 있으면 1 | `validate`와 뜻이 같다(경고는 상관없다). 예제도 지금 준수율이 14.8%다(열린 질문 3) |
| 20 | 오류가 있는 모델과 CLI | 검증 오류가 있는 모델은 준수 검사를 하지 않고 그 오류를 찍는다 | 그대로 검사하는 것 | 스키마 오류가 있는 사전 파일은 읽히지 않아 모든 이름이 위반이 된다. 틀린 준수율을 내지 않는다 |
| 21 | 새 경로의 예약 | `listReservedFiles`를 바꾸지 않는다. 부르는 쪽이 `loadModel`이 뺀 파일의 경로를 `reservedFiles`에 더한다 | `listReservedFiles`가 `model.yaml`을 읽어 사전 폴더도 나열하는 것 | 주지 않아도 저장이 차지된 경로를 덮어쓰지 않는다(F03 FR-09). 함수의 서명과 F03 테스트가 그대로다 |
| 22 | 거부 코드 | 늘리지 않는다 | — | `not-found`, `ambiguous-target`, `id-taken`, `validation`의 문구로 구분된다(부록 B) |

## 5. 요구사항

### FR-01 명령과 대상

- 명령 9종의 필드는 부록 A다. 종류마다 `commandSchemas`의 스키마 하나와 처리 하나를 더한다. 값은 형식의 공통 정의(`id`, `dataType`, `physicalTypes`, `validValues`, `defaultValue`, `ext`)를 `$ref`로 가리키고, 그 밖의 필드 규칙은 `dictionary.schema.json`의 것을 옮겨 적어 F03의 동기화 테스트에 더한다(`name`의 `minLength: 1`, `synonyms`·`forbiddenWords`의 `uniqueItems`, 용어 `words`의 `minItems: 1`).
- **바로 찾는 것**: 수정·삭제의 `id`(모델의 모든 사전 항목에서 그 종류의 목록을 훑는다), 생성의 `file`. 없으면 `not-found`, `id`가 둘 이상이면 `ambiguous-target`이다. **저장만 하는 것**: 용어의 `words`와 `domain`. 끝의 검증(`R02`)이 본다. 그래서 `batch`에서는 용어를 단어보다 먼저 만들어도 된다.
- **ID**: 이름 공간은 셋이고(단어끼리, 용어끼리, 도메인끼리. 형식 검증 규칙 1) 모델의 사전 항목 전체에 걸친다. 직접 주지 않으면 F03 FR-05의 슬러그와 접미사(`_2`, `_3`…)로 만든다. 재료는 결정 2의 순서이고 모두 비면 `word`, `term`, `domain`이다. 쓸 수 없는 이유는 F03 FR-05의 1(이미 있음)뿐이다(ID가 파일 이름이 아니다). 직접 준 `id`가 있으면 `id-taken`이다. ID는 어떤 명령으로도 바뀌지 않는다.
- **들어갈 항목**(생성): `file`이 있으면 그 `file`을 가진 사전 항목(글자가 정확히 같아야 한다). 없으면 모델의 사전 목록 순서로 그 종류의 목록(자기 키이고 배열인 것. 비어 있어도 된다)을 가진 첫 항목, 없으면 첫 항목이다. 새 것은 그 목록의 끝에 붙고 목록이 없으면 만든다.
- **새 사전 파일**: 모델에 사전 항목이 하나도 없을 때만 만든다. 폴더는 편집기의 사전 폴더(F03 FR-06의 그 함수) 가운데 첫째이고 없으면(`dictionaries: []`, 절대 경로뿐) `not-found`다. 경로는 `joinPath(폴더, 'standard.yaml')`, 그 경로가 쓰이고 있거나 처음 모델의 경로와 대소문자만 다르면(둘 다 F03 FR-06의 뜻이고 예약 경로를 포함한다) `standard_2.yaml`, `standard_3.yaml`…의 처음 비는 것이다. 새 항목은 사전 목록의 끝에 붙고 데이터는 그 목록 하나다. 폴더가 모델 폴더 밖이어도 된다(F03 FR-01의 조건 4가 사전을 빼 둔다).
- **수정**: `unset`을 먼저, `set`을 나중에 한다(F03 FR-07). 값은 모두 통째로 바꾼다(`words`, `synonyms`, `type`, `physicalTypes`, `validValues`, `ext`). `set`도 `unset`도 비었으면 바뀌는 것이 없다.
- **삭제**: 그 항목을 목록에서 뺀다. 명령이 목록의 마지막 항목을 지우면 그 목록의 키도 지운다(F03의 `keys`와 같다). 사전 항목은 데이터가 `{}`가 돼도 남고, 파일은 `{}`로 써진다. 명령은 사전 항목을 없애지 않는다.
- 고친 사전 항목은 그 데이터와 손댄 목록을 사본으로 바꾼 뒤 고친다(F03 FR-02). 받는 규칙 (가)(다)(나)는 사전 항목에도 그대로다((다)의 스키마는 `dictionary`). 결과의 `id`는 생성 명령이 만든 ID다.
- **거부 순서**: 스키마 → 찾기(생성은 `file`, 그 밖은 `id`. `not-found` 다음 `ambiguous-target`) → 들어갈 항목(새 파일의 폴더, 고칠 수 없는 항목) → `id-taken` → 끝의 검증.

### FR-02 사전 명령과 엔터티

**사전 명령 9종은 사전 항목 하나만 바꾼다. 엔터티, 관계, 그 밖의 항목을 바꾸지 않고 맞추기 단계(F04 FR-04)에 아무것도 표시하지 않는다.** 참조는 ID이고 ID는 바뀌지 않으므로 수정으로 끊기는 참조가 없다.

| 명령 | 가리키는 것이 있을 때 |
| --- | --- |
| `word.create`, `term.create`, `domain.create` | 없는 ID를 가리키던 `R02`가 있었으면 사라진다 |
| `word.update` | 용어는 그대로다. `abbreviation`이 바뀌면 분해로 기준을 얻는 속성의 기준이 곧바로 달라지고, 그 단어를 쓰는 용어는 적힌 `physicalName`이 남아 FR-07의 용어 검사에 걸린다. `name`이 바뀌어도 용어의 `name`과 `words`는 그대로다 |
| `word.delete` | 그 단어를 `words`에 적은 용어마다 `R02`(`term "<t>": unknown word "<w>"`)가 생겨 F03 FR-04로 판단된다 |
| `term.update` | 그 용어를 따르는 속성은 그대로다. 용어의 `name`·`physicalName`·`words`·`domain`이 바뀌면 FR-07이 그 속성들을 `term`, `abbreviation`, `domain`으로 알린다 |
| `term.delete` | `term`에 그 ID를 적은 속성마다(이주된 속성도) `R02`(`attribute "<a>": unknown term "<t>"`)가 생긴다 |
| `domain.update` | `domain`에 그 ID를 적은 속성은 파일이 그대로이고 `resolveType`의 답이 곧바로 달라진다. `R06`은 도메인을 ID로 견주므로 이주된 속성과 원본이 어긋나지 않는다 |
| `domain.delete` | 그 ID를 적은 속성과 용어마다 `R02`(`unknown domain`)가 생긴다 |

- **지우는 길**: 가리키는 쪽을 먼저 고치는 명령과 `batch`로 묶는다. 속성의 `term`과 `domain`은 **그 값을 자기 것으로 가진 속성**에서 고친다: `migratedFrom`이 없는 속성, 그리고 `term`은 롤네임 속성에서도. 롤네임이 아닌 이주 속성은 원본을 고치면 맞추기가 옮긴다(부모 키 속성의 `term`을 지우면 자식과 손자에서도 지워진다). 원본에는 없고 자식에만 남은 `term`(`R06`이 보지 않는다)은 그 관계의 `resync: true`가 지운다.
- **용어·도메인을 속성에 넣기**는 F03의 `attribute.create`·`attribute.update`다(`set: { term, domain, physical: { name } }`). 값은 `namingFor`가 준 후보에서 부르는 쪽이 고른다. F04의 규칙이 그대로다: 부모 키 속성에 넣으면 롤네임이 아닌 대상들이 이름 필드와 타입 필드를 따라 받고, 롤네임 속성에는 이름 필드만 넣을 수 있고(`set.domain`은 F04 부록 B의 타입 필드 문구로 거부), 롤네임이 아닌 이주 속성의 이름 필드를 고치면 그 속성이 롤네임 속성이 된다(F04 FR-07). 그래서 FR-07은 롤네임이 아닌 이주 속성을 검사 대상에 넣지 않는다.
- **공용 사전**: 편집기는 자기 모델만 검증한다. 다른 모델이 쓰는 용어나 도메인을 지우면 그 모델에 `R02`가 생기고, `erdmaker validate <프로젝트 폴더>`가 알린다(8장).

### FR-03 사전을 읽는 규칙

네 함수와 CLI는 모델의 사전을 같은 내부 색인 하나로 읽는다. 색인이 정하는 것:

- 사전 항목을 모델의 목록 순서로, 항목 안에서는 `words`, `terms`, `domains`를 적힌 순서로 읽는다. 이 순서가 **사전 순서**다.
- 항목은 객체이고 `id`와 `name`이 글일 때만 읽는다. 데이터가 객체가 아닌 사전 항목, 배열이 아닌 목록, 그런 항목이 아닌 것은 없는 것으로 친다. 자기 데이터 속성만 읽고 어떤 입력에도 던지지 않는다.
- **같은 ID가 여럿이면 사전 순서로 첫 것만 쓴다**(F02 부록 A의 `R01`과 같다). 뒤의 것은 분해에도, 용어의 `words`를 풀 때도 쓰이지 않는다.
- **이름의 정규화**: `normalize('NFC')` 뒤에 ECMAScript의 공백(`\s`)인 코드 포인트를 모두 뺀 것. 단위는 코드 포인트다. 대소문자는 가린다(`ID`와 `id`는 다른 이름이다). 단어, 용어, 속성의 이름을 견주는 곳은 모두 이것을 쓴다.
- **단어의 약어**: `abbreviation`이 글이고 비어 있지 않을 때만 있다.
- **용어의 물리명**: `physicalName`이 글이고 비어 있지 않으면 그것. 아니면 `words`가 있고 그 ID가 모두 색인에 있으며 모두 약어가 있을 때 약어를 `_`로 이은 것. 그 밖에는 없다.
- 이름이 같은 단어 여럿(ID가 다른 동음이의어), 이름이 같은 용어 여럿은 모두 쓴다.
- 색인은 사전 항목 객체의 목록이 순서까지 같은 동안 다시 만들지 않는다(마지막 하나만 기억해도 된다). 엔터티만 바꾼 명령 뒤의 모델에서 다시 만들지 않는다.

### FR-04 분해 `decomposeTerm`

```ts
decomposeTerm(model: ReadonlyModel, name: string): Decomposition
interface Decomposition {
  status: 'matched' | 'unmatched' | 'blank' | 'too-long';
  candidates: { words: string[]; physicalName?: string }[];  // matched일 때만 1개 이상
  truncated: boolean;                                         // 후보가 50개를 넘어 잘렸다
  unmatched: string[];                                        // unmatched일 때만 1개 이상
}
```

- 입력을 FR-03으로 정규화한다. 코드 포인트가 0개면 `blank`, 100개를 넘으면 `too-long`이고 둘 다 후보가 없다. 정규화한 이름이 비었거나 100개를 넘는 단어는 어디에도 맞지 않는다.
- **분해**는 정규화한 입력을 처음부터 끝까지 빈틈없이 덮는 단어의 열이다. 단어는 정규화한 이름이 그 자리의 코드 포인트들과 같을 때 맞는다. 용어, 동의어, 금칙어는 보지 않는다.
- **후보의 순서**: 자리마다 그 자리에서 맞는 단어를 긴 것부터, 길이가 같으면(같은 이름) 사전 순서로 늘어놓고, 앞자리의 선택이 먼저인 사전식 순서다(깊이 우선으로 걸어 나오는 순서). `부서장`에 단어 `부서`, `장`, `부`, `서장`이 있으면 `[부서, 장]`, `[부, 서장]` 순이다. 이름이 같은 단어가 둘이면 그 자리에서 후보가 둘로 갈린다.
- **한도**: 이 순서로 앞의 50개만 돌려주고 더 있으면 `truncated: true`다. 끝까지 덮을 수 없는 자리로는 걸어 들어가지 않는다(먼저 뒤에서부터 "이 자리에서 끝까지 덮인다"를 구한다). 그래서 일은 (입력 길이 × 가장 긴 단어의 길이)번의 찾기와 (돌려준 후보 수 × 입력 길이)에 묶인다.
- 후보의 `words`는 단어 ID의 열, `physicalName`은 약어를 적힌 그대로 `_`로 이은 것이다. 약어가 없는 단어가 하나라도 있으면 그 후보에 `physicalName`이 없다. 대소문자를 바꾸지 않는다.
- **분해가 없으면** `unmatched`다. 입력을 조각(단어 하나, 또는 안 맞은 코드 포인트 하나)으로 덮는 방법 가운데 안 맞은 코드 포인트가 가장 적고, 그 가운데 조각 수가 가장 적은 것을 고른다. 그래도 여럿이면 처음 갈리는 자리에서 단어가 안 맞은 것보다, 긴 단어가 짧은 것보다 앞선다. `unmatched`는 그 덮기에서 이어진 안 맞은 코드 포인트를 하나로 묶은 글들이고 왼쪽부터다(같은 글이 두 번 나올 수 있다). `상품번호` → `["상품"]`, 단어 `부`만 있을 때 `가나부다` → `["가나", "다"]`.
- 순수하고 결정적이며 던지지 않는다. `name`이 글이 아니면 `blank`다.

### FR-05 이름의 기준 `namingFor`

```ts
namingFor(model: ReadonlyModel, of: { name: string; term?: string }): Naming
interface Naming {
  status: 'term' | 'words' | 'unknown-term' | 'term-name' | 'unmatched' | 'blank' | 'too-long';
  candidates: { term?: string; words: string[]; physicalName?: string; domain?: string }[];
  truncated: boolean;
  unmatched: string[];
}
```

차례로 보고 처음 맞는 것이 답이다.

1. `term`을 줬다. 그 ID의 용어가 없으면 `unknown-term`(후보 없음). 용어의 이름과 `name`이 정규화해서 다르면 `term-name`이고 후보는 그 용어 하나다(무엇과 다른지 보여 준다). 같으면 `term`이고 후보는 그 용어 하나다.
2. 정규화한 이름이 같은 용어가 하나 이상 있다: `term`, 후보는 그 용어들 모두(사전 순서). 분해는 보지 않는다.
3. `decomposeTerm(name)`의 답: `matched`이면 `words`(후보, `truncated` 그대로), 아니면 그 `status`와 `unmatched` 그대로다.

- 용어 후보는 `{ term: <ID>, words: <용어의 words, 없으면 []>, physicalName: <FR-03의 용어 물리명>, domain: <용어의 domain> }`이고 없는 값의 키는 없다. `domain`은 적힌 ID 그대로다(없는 도메인이어도. `R02`의 일이다).
- 화면(F13)이 논리명을 받을 때 부르고, `checkNaming`이 속성마다 부른다. 후보가 여럿이면 고르는 것은 부르는 쪽이다.

### FR-06 타입 풀기 `resolveType`

```ts
resolveType(model: ReadonlyModel, attribute: { domain?: string; type?: DataType; physical?: { types?: PhysicalTypes } }, dbms: string): ResolvedType
type ResolvedType =
  | { from: 'attribute' | 'domain'; physical: string; domain?: string }  // DDL에 그대로 들어가는 글
  | { from: 'attribute' | 'domain'; type: DataType; domain?: string }    // 논리 타입(사본)
  | { from: 'none' };
```

차례로: (1) 속성의 `physical.types`에 `dbms`가 자기 키로 있으면 그 글, `from: 'attribute'`. (2) 속성에 `domain`이 있고 색인에 그 도메인이 있으면: 도메인의 `physicalTypes`에 `dbms`가 있으면 그 글, 없으면 도메인의 `type`. `from: 'domain'`이고 `domain`에 그 ID가 실린다. (3) 속성에 `domain`이 없고 `type`이 있으면 그것, `from: 'attribute'`. (4) 그 밖에는(둘 다 없음, 없는 도메인) `none`이다. `domain`과 `type`이 함께 적힌 손으로 만든 속성은 `R06`처럼 `domain`을 본다.

- `dbms`는 `model.yaml`의 `targets`에 있는지 보지 않는다. 논리 타입을 그 DBMS의 글자로 바꾸는 것은 F06이다.
- 이주된 속성도 자기에게 적힌 값으로 푼다(F04가 원본과 같게 둔다). 예제: `customer.cust_no`와 `postgresql`은 `{ from: 'domain', domain: 'number', physical: 'bigint' }`, `oracle`은 `{ from: 'domain', domain: 'number', type: { base: 'integer' } }`. `product.spec`과 `postgresql`은 `{ from: 'attribute', physical: 'jsonb' }`.

### FR-07 준수 검사 `checkNaming`

```ts
checkNaming(model: ReadonlyModel, positions?: FilePositions): NamingReport
interface NamingReport { checked: number; compliant: number; rate: number | null; violations: NamingViolation[] }
interface NamingViolation {
  kind: 'unknown-word' | 'term' | 'abbreviation' | 'domain';
  severity: 'warning';
  file: string; path: string; line?: number; column?: number;  // Issue와 같은 뜻
  message: string;
  entity?: string; attribute?: string; term?: string;
  expected?: { physicalNames?: string[]; domains?: string[] };
  unmatched?: string[];
}
```

- **대상 속성**: 모델의 엔터티 항목마다 그 `attributes`의 속성. `migratedFrom`이 있고(항목이 하나 이상) `rolenamed`가 `true`가 아닌 속성은 뺀다. 엔터티의 `scope`와 상관없이 센다. ID가 겹친 엔터티도 항목마다 본다.
- **속성의 범위**: 속성의 `scope`, 없으면 엔터티의 `scope`, 없으면 `both`다.
- **속성 하나의 판단**: `namingFor({ name, term })`을 부른다(`term`은 속성에 적힌 것).
  1. `unknown-term`, `term-name`: `term` 위반 하나. 더 보지 않는다.
  2. `unmatched`, `blank`, `too-long`: `unknown-word` 위반 하나. 더 보지 않는다.
  3. `term`, `words`: 두 가지를 따로 본다.
     - **약어**(범위가 `logical`이 아닐 때): 후보들의 `physicalName` 가운데 있는 것을 겹침 없이 후보 순서로 모은 것이 기준이다. 기준이 하나도 없으면 보지 않는다. 속성의 `physical.name`이 기준의 어느 것과도 글자까지 같지 않으면(없는 것 포함) `abbreviation` 위반이다. 잘린 후보(`truncated`)는 앞의 50개만 기준이다.
     - **도메인**(롤네임 속성은 보지 않는다): 후보들의 `domain` 가운데 있는 것을 같은 방법으로 모은 것이 기준이다. 하나도 없으면 보지 않는다(분해로 얻은 후보에는 없다). 속성의 `domain`이 기준의 어느 것도 아니면(`type`을 직접 적었거나 타입이 없는 것 포함) `domain` 위반이다. 속성의 `physical.types`는 보지 않는다.
- **용어의 검사**(준수율에 들지 않는다): 색인의 용어마다, `physicalName`이 있고 `words`에서 이은 물리명도 구해지는데(FR-03) 둘이 다르면 `abbreviation` 위반이다. `file`은 그 사전 파일, `path`는 `/terms/<i>/physicalName`이다.
- **준수율**: `checked`는 대상 속성 수, `compliant`는 위반이 하나도 없는 대상 속성 수다. `rate`는 `checked`가 0이면 `null`, 아니면 `Math.floor(compliant * 1000 / checked) / 10`이다(백분율, 소수 첫째 자리까지 버림).
- **순서**: `file`의 코드 단위 순, 같은 파일에서는 목록 안의 자리(속성, 용어) 순, 같은 속성에서는 `abbreviation` 다음 `domain`이다.
- **문구**는 부록 B다. 한 줄로 만들지 않은 글이고(`Issue.message`와 같다) CLI가 찍을 때 이스케이프한다. `positions`를 주면 `validateModel`과 같은 방법으로 `line`과 `column`을 채운다.
- `expected`는 위의 기준 목록(있을 때), `unmatched`는 `namingFor`의 것이다. 고치는 것은 부르는 쪽이 `attribute.update`나 사전 명령으로 한다.
- 순수하고 결정적이며 던지지 않는다. 객체가 아닌 엔터티 데이터, 배열이 아닌 `attributes`, 객체가 아니거나 `name`이 글이 아닌 속성은 건너뛰고 세지 않는다.

### FR-08 CLI `erdmaker check-naming <dir>`

- 인자는 `<dir>` 하나이고 `validate`처럼 모델 폴더나 프로젝트 폴더다. 코어의 `checkNamingProject(fs, dir)`를 부른다: `validateProject`의 결과에, 자기 `issues`에 오류가 없는 모델마다 `naming`(그 모델의 `checkNaming(model, positions)`)을 더한 것이다. 모델은 한 번씩만 읽는다.
- **stderr**: 먼저 `validate`가 찍는 줄을 그대로 찍는다(프로젝트의 `P01`·`P02`, 모델마다의 오류와 경고). 그다음 **`validate`가 OK 줄을 내는 모델마다**(자기 오류가 없고 `P01`·`P02`에 걸리지 않은 모델. 모델 순서) 위반을 한 줄씩 찍는다: `<file>:<line>:<column>: warning: <message> [<kind>]`. 위치가 없으면 `:<line>:<column>`이 없다.
- **stdout**: 그 모델마다 한 줄. `Naming: <compliant> of <checked> attributes comply (<rate>%), <n> violation(s)`. `<rate>`는 `rate.toFixed(1)`이고 `<n>`은 그 모델의 위반 수다(용어의 것 포함). `checked`가 0이면 `Naming: no attributes to check, <n> violation(s)`다. `<dir>`이 모델 폴더가 아니면 줄 앞에 `<모델 폴더>: `가 붙는다. 검증 오류가 있는 모델은 줄이 없다.
- 검증 오류가 하나라도 있으면 끝에 빈 줄과 `<n> error(s)`를 stderr에 찍는다(`validate`와 같다. 위반은 세지 않는다).
- **종료 코드**: 0은 찾은 모델이 모두 검증 오류 없음(위반과 경고는 상관없다), 1은 검증 오류가 하나 이상, 2는 검사를 하지 못함(`validate`의 경우 그대로: 사용법, 폴더가 아님, 모델 없음, 읽기 실패, 예기치 못한 오류). 2일 때 stdout은 비어 있다.
- **사용법 문구**: 명령이 없거나 모르는 명령이면 `Usage: erdmaker <validate|check-naming> <dir>`(모르는 명령은 앞에 `Unknown command: <명령>. `). 명령은 맞고 인자 수가 틀리면 `Usage: erdmaker validate <dir>`, `Usage: erdmaker check-naming <dir>`다.
- 한 줄 규칙(`oneLine`), 출력이 닫혔을 때, `Cannot read <dir>: …`는 F02 FR-11 그대로이고 같은 코드를 쓴다.

### FR-09 이미 오류가 있는 사전과 모델

규칙은 위의 것이 전부다. 명령은 대상 찾기, `id-taken`, 고칠 수 없는 항목만 스스로 거부하고 나머지는 F03 FR-04가 판단한다. 조회 함수는 어떤 모델에도 던지지 않는다.

| 상태 | 명령 | 조회(`decomposeTerm`, `namingFor`, `resolveType`, `checkNaming`) |
| --- | --- | --- |
| 단어·용어·도메인 ID가 겹친다(`R01`) | 그 ID의 수정·삭제는 `ambiguous-target`(파일이 달라도). 그 ID를 직접 준 생성은 `id-taken`. 다른 ID의 명령은 된다. 겹친 것은 앱 밖에서 고친다 | 사전 순서로 첫 것만 쓴다 |
| 이름이 같은 단어나 용어가 여럿이다(오류가 아니다) | 상관없다 | 단어는 후보가 갈리고, 용어는 후보가 그 용어들 모두다 |
| 용어가 없는 단어를 적었다(`R02`) | 그 용어의 수정·삭제는 된다. 그 단어를 만드는 `word.create`는 오류를 줄인다. 오류를 늘리는 다른 명령은 거부다 | 그 용어의 물리명은 `physicalName`이 있으면 그것, 없으면 없다. 용어 검사는 건너뛴다 |
| 용어가 없는 도메인을 적었다(`R02`) | 같다 | 그 ID가 그대로 도메인 기준이다. 속성이 같은 ID를 적었으면 `domain` 위반이 아니다 |
| 속성이 없는 용어를 적었다(`R02`) | 사전 명령과 상관없다. 그 ID의 `term.create`가 고친다 | `namingFor`는 `unknown-term`, `checkNaming`은 `term` 위반 |
| 속성이 없는 도메인을 적었다(`R02`) | 같다(`domain.create`) | `resolveType`은 `none`. `domain` 위반인지는 ID만 견준다 |
| 약어가 없거나 빈 단어 | 상관없다 | 분해에는 쓰이고 그 후보에 `physicalName`이 없다 |
| 손으로 만든 모델: 사전 항목의 데이터가 객체가 아니거나 그 종류의 목록이 배열이 아니다 | 그 항목에 만들게 되는 생성 명령은 `validation`(부록 B). 그런 목록에서는 대상을 찾지 못한다(`not-found`) | 없는 것으로 친다 |
| 손으로 만든 모델: 목록의 항목이 객체가 아니거나 `id`·`name`이 글이 아니다 | 찾기에서 건너뛰고 그대로 둔다. 그 파일을 고치는 명령은 (다)를 보지 않는다(전에도 스키마를 어겼다) | 건너뛴다 |
| `loadModel`이 뺀 사전 파일(문법·스키마 오류) | 모델에 없으므로 보이지 않는다. 그 안의 ID와 같은 ID를 만들 수 있고, 파일을 고쳐 다시 읽으면 `R01`이다. 새 사전 파일이 그 경로를 고르면 저장이 거부된다(결정 21) | 그 파일의 단어가 없는 것으로 나온다. CLI는 그 모델을 검사하지 않는다(FR-08) |
| 이주가 어긋난 모델(`R04`~`R07`) | 사전 명령과 상관없다 | 대상은 `migratedFrom`과 `rolenamed`만으로 정한다. 언 속성도 같다 |

### FR-10 저장

- `writeChanges`가 보는 목록에 사전을 더한다(여섯 목록). 사전 항목도 `before`의 같은 `file`의 항목과 같은 객체가 아니면 직렬화해 글이 다를 때 쓰고, `before`가 가졌고 `after`가 갖지 않은 사전 경로는 지운다(새 사전 파일을 만든 명령을 되돌린 뒤의 저장뿐이다). 새 경로의 보호, 대소문자 규칙, 다섯 단계의 순서는 F03 FR-09 그대로이고 사전 경로에도 적용한다. 매니페스트는 전처럼 쓰지도 지우지도 않는다.
- 사전 명령 하나는 사전 파일 하나만 쓴다. 엔터티만 바꾼 명령은 사전 파일을 읽지도 쓰지도 않는다.
- 모델 폴더 밖의 사전(`../dictionary/standard.yaml`)도 그 경로로 쓴다. 처음 쓸 때 파일 전체가 정규형이 되고 주석이 사라진다(F02 8장과 같다).

### FR-11 성능

- **색인**: 만드는 일은 (단어 수 + 용어 수 + 도메인 수 + 용어의 `words` 항목 수)와 이름 길이의 합에 선형이다. FR-03대로 다시 만들지 않는다.
- **`decomposeTerm`**: FR-04의 한도다. 사전의 크기와 상관없다(찾기는 이름 → 단어의 맵 한 번이다).
- **`namingFor`**: 맵 찾기 두 번(ID, 이름)과 분해 한 번.
- **`checkNaming`**: 색인 + 대상 속성마다 `namingFor` 한 번 + 용어마다 그 `words`. 속성마다 사전을 훑지 않는다. 문구는 따옴표 안의 글을 50 코드 포인트로, 늘어놓는 것을 3개로 자른다(부록 B).
- **명령**: 대상을 찾는 일은 사전 크기에 선형까지 된다(F03 FR-10). 손댄 사전 항목(파일 하나)의 사본과 직렬화가 든다. 그래서 명령의 비용은 그 **파일**의 크기에 달려 있다(2장의 관찰: 4만 항목 한 파일의 직렬화가 1.9초다).
- 일의 양을 세는 자리는 F03의 `noteWork`에 사전용 종류를 따로 더한다(F03·F04 테스트의 수가 그대로다).
- 시간 관문 둘(AC-12): 엔터티 1,000개(속성 15개씩)와 단어 10,000개·용어 30,000개의 사전에서 색인을 새로 만드는 `checkNaming`이 1,000 ms 안. 그 사전이 한 파일일 때 `word.update` 하나가 10,000 ms 안(어림은 직렬화 두 번과 검증으로 4~5초다. 재지 않았다).

### FR-12 앞 스펙과 테스트에서 바뀌는 것

- **F03 스펙**: FR-09의 "보는 것은 … 다섯 목록이다. 매니페스트와 사전 항목은 쓰지도 지우지도 않는다"와 대소문자 규칙의 "다섯 목록"(여섯 목록, 매니페스트만 그대로). FR-06의 "새 파일이 생기는 자리가 그 넷뿐이라 이것으로 충분하다"(사전 폴더의 새 파일이 더해지고 결정 21을 가리킨다). FR-05의 이름 공간(단어·용어·도메인 셋을 더한다). FR-04의 "처리가 스스로 거부하는 것"(고칠 수 없는 사전 항목을 더한다). 부록 B의 `<kind>`(`word`, `term`, `domain`). 고친 자리는 이 문서를 가리킨다.
- **F04 스펙**: FR-11의 "`commandSchemas`의 키가 26종"과 AC-01의 "17종과 9종"(35종).
- **F02 스펙**: FR-11의 종료 2 문구 가운데 `Usage: erdmaker validate <dir>`의 "인자 없음"과 `Unknown command: <명령>. Usage: erdmaker validate <dir>`(FR-08의 문구가 된다). 폴더 없는 `validate`와 인자가 셋 이상인 경우는 그대로다.
- **고칠 테스트**(파일을 읽어 확인했다).
  - `packages/core/src/command/write-changes.test.ts`: "manifest and dictionaries are never read, written or removed"(매니페스트만 남는다), "the five lists only: a dictionary path with the key of a new one is no pair"(사전 경로도 쌍이 된다).
  - 26종을 세는 곳: `schemas.test.ts`(종류 표, "commandSchemas has the 26 kinds of appendix A", "the samples cover the 26 kinds and each passes its schema"), `handlers.test.ts`("the samples cover the 26 kinds, each with its expected items"), `undo-roundtrip.test.ts`. 표본 `testing/commands.ts`에 9종을 더한다.
  - `schemas.test.ts`의 동기화 테스트: 옮겨 적은 필드의 자리에 `dictionary.schema.json`의 것을 더한다.
  - `packages/cli/src/validate.test.ts`: "no arguments"와 모르는 명령(`Unknown command: check. …`)의 기대 문구. `validate`에 폴더가 없거나 둘인 사례는 그대로다.
- 그 밖의 F02·F03·F04 테스트는 단언을 바꾸지 않고 통과해야 한다(`paths.test.ts`의 `listReservedFiles` 포함).
- 공개 이름: 값 `decomposeTerm`, `namingFor`, `resolveType`, `checkNaming`, `checkNamingProject`, 타입 `Decomposition`, `Naming`, `ResolvedType`, `NamingReport`, `NamingViolation`. `Command`와 `commandSchemas`의 키가 35종이 된다.

### FR-13 형식과 문서

- 형식 변경은 없다. 스키마 파일 8개, 생성 모듈, 규칙 `R01`~`R12`, 예제 파일은 바뀌지 않는다. 의존성도 더하지 않는다.
- `docs/format-v0.md`: "사전" 절에 ID의 재료, 새 사전 파일의 자리, 물리명을 잇는 규칙(약어를 그대로 `_`로)과 이 스펙을 가리키는 문장을 더한다. "열린 질문"의 수만 건 사전 항목에 2장의 관찰 값을 적는다.
- `CLAUDE.md`: "지금 상태"의 명령 수(35종)와 사전 명령, 네 함수, `cli`의 두 명령. "명령" 절에 `erdmaker check-naming <dir>`의 출력과 종료 코드.
- `docs/stage1-backlog.md`: F05의 상태 줄. 수용 기준 "물리명이 재현된다"가 뜻하는 범위(AC-06, AC-07)를 적는다.

## 6. 수용 기준

실행 방법, "예제", "빈 모델"(매니페스트만 있는 모델)은 F03 6장과 같다. "손으로 만든 모델"은 빈 모델에 항목 데이터를 넣은 것이다. **부서 사전**은 단어 `dept`(`부서`, `DEPT`), `head`(`장`, `HEAD`), `sub`(`부`, `SUB`), `chief`(`서장`, `CHIEF`), `nm`(`명`, `NM`), `cnt`(`명`, `CNT`), `cd`(`코드`, 약어 없음)를 이 순서로 가진 사전 파일 하나다.

| # | 요구사항 | 확인 방법 | 통과 조건 |
| --- | --- | --- | --- |
| AC-01 | FR-01 | `core` 테스트 "명령 스키마", "명령 직렬화", "거부 문구" | `commandSchemas`의 키가 앞의 26종과 부록 A의 9종이다. 9종의 표본마다 F03 AC-01의 단언을 통과하고 옮겨 적은 필드 규칙이 `dictionary.schema.json`의 그 자리와 `toEqual`이다. `invalid-command`인 것: `words: []`인 `term.create`, `dataType` 없는 `domain.create`, `set`에 `id`, `word.update`의 `unset: [name]`, `domain.update`의 `unset: [type]`, `file: ""`, 같은 글이 둘인 `synonyms`. 부록 B의 명령 문구가 사례마다 문자열로 같다 |
| AC-02 | FR-01 | `core` 테스트 "사전의 ID와 파일" | 빈 모델에서 `word.create`(`name: 고객`, `abbreviation: CUST`)는 `id`가 `cust`이고 사전 목록에 `file`이 `dictionary/standard.yaml`, 데이터가 `{ words: [그 단어] }`인 항목 하나가 생긴다. 같은 명령을 한 번 더 하면 `cust_2`이고 `id: cust`를 직접 주면 `id-taken`이다. 약어 없이 `englishName: customer`이면 `customer`, 이름뿐이면 `gogaek`, 이름이 `!!!`이면 `word`다. `term.create`는 `physicalName: CUST_NO`이면 `cust_no`, 이름 `고객번호`뿐이면 `gogaekbeonho`다. `domain.create`(`name: 번호`)는 `beonho`다. 단어와 용어가 같은 `id`를 직접 받아도 된다. `dir`이 `billing`이고 `dictionaries: [../dictionary]`인 빈 모델에서 새 항목의 `file`이 `dictionary/standard.yaml`이다. `dictionaries: []`이면 부록 B의 `not-found`다. `reservedFiles`에 `dictionary/standard.yaml`을 주면 `dictionary/standard_2.yaml`이다. `a.yaml`(`words`만)과 `b.yaml`(`terms`만)이 있는 모델에서 `word.create`는 `a.yaml`, `term.create`는 `b.yaml`, `domain.create`는 `a.yaml`의 끝에 붙고 `file: dictionary/b.yaml`을 준 `word.create`는 `b.yaml`에 `words`를 만든다. 모델에 없는 `file`은 `not-found`다 |
| AC-03 | FR-01 | `core` 테스트 "사전 수정과 삭제" | 예제에서 따로따로. `word.update`(`cust`, `set: { abbreviation: CUSTOMER }`, `unset: [synonyms]`) 뒤 그 단어의 키가 기대와 `toEqual`이고 ID가 그대로다. `term.update`의 `set.words`가 목록을 통째로 바꾼다. `domain.update`(`number`, `set: { type: { base: decimal, precision: 10 } }`)는 `physicalTypes`를 남긴다. 단어 하나뿐인 손으로 만든 사전에서 `word.delete`는 `words` 키를 지우고 항목의 데이터가 `{}`이며 사전 목록의 길이가 그대로다. `word.create` 뒤 그 ID의 `word.delete`인 `batch`는 `model`이 전과 `toBe`이고 `canUndo`가 그대로다. 성공한 명령마다 `undo` 한 번에 전 모델과 `toBe`, `redo` 뒤 가운데 모델과 `toBe`다. 없는 ID는 `not-found`다 |
| AC-04 | 전체 (백로그 1) | `core` 테스트 "예제 사전 다시 만들기" | 빈 모델(예제의 `model.yaml`)을 메모리 어댑터에 쓰고 읽어 편집기를 만든다. 부록 C의 명령 17개를 차례로 실행하면 모두 `ok: true`, `issues` 0개이고 단어와 용어의 `id`가 예제의 것이다. `writeChanges`의 `written`이 `dictionary/standard.yaml` 하나이고 그 바이트가 예제의 파일과 같다. 새 편집기에서 용어 넷을 맨 앞에 둔 순서의 `batch` 하나로 실행해도 같다. 용어를 도메인보다 먼저 하나씩 실행하면 `validation`(`R02`)이다 |
| AC-05 | FR-02 | `core` 테스트 "사전과 참조" | 예제에서 따로따로. **거부**(`validation`, 모델이 전과 `toBe`): `word.delete` `cust`의 `issues`가 `R02` 둘(`dictionary/standard.yaml`, `/terms/0/words/0`과 `/terms/1/words/0`, `term "cust_no": unknown word "cust"`와 `term "cust_nm": …`). `term.delete` `cust_no`는 `R02` 다섯(`address`, `corporate_customer`, `customer`, `order`, `personal_customer`의 `…/term`, `attribute "cust_no": unknown term "cust_no"`). `term.delete` `ord_dtm`은 `entities/order.yaml` `/attributes/4/term` 하나. `domain.delete` `date`는 `entities/personal_customer.yaml` `/attributes/1/domain` `attribute "birth_dt": unknown domain "date"` 하나. `domain.delete` `datetime`은 셋(용어 `ord_dtm`의 `/terms/3/domain`, `order`의 속성 둘). **묶음**: `attribute.update`(`customer.cust_no`, `unset: [term]`)와 `term.delete` `cust_no`의 `batch`는 성공하고 `issues` 0개이며 저장의 `written`이 사전 파일과 엔터티 파일 다섯이다. **엔터티를 건드리지 않음**: `word.update`(`cust`의 약어), `term.update`(`cust_no`의 `physicalName`, `domain`, `name`), `domain.update`(`number`의 `type`)마다 엔터티·관계·서브타입·주제영역·배치 목록의 항목이 모두 전과 `toBe`이고 `written`이 `dictionary/standard.yaml` 하나다. `domain.update` 뒤 `resolveType`(`customer.cust_no`, `oracle`)의 `type`이 새 값이다. **F04와 함께**: `order.ship_addr_no`(롤네임)의 `set.term: cust_no`는 성공하고 `set.domain: code`는 F04의 타입 필드 문구로 거부된다 |
| AC-06 | FR-03, FR-04 (백로그 1, 2) | `core` 테스트 "분해" | **예제**: 용어 넷의 `name`마다 `matched`, 후보가 하나이고 `words`와 `physicalName`이 그 용어의 것과 `toEqual`이다(`고객번호` → `[cust, no]`, `CUST_NO`). `상품번호`는 `unmatched`, `["상품"]`. `상위카테고리번호`는 `["상위카테고리"]`, `고객유형코드`는 `["유형코드"]`. **부서 사전**: `부서장`은 후보가 정확히 둘이고 순서대로 `{ words: [dept, head], physicalName: DEPT_HEAD }`, `{ words: [sub, chief], physicalName: SUB_CHIEF }`다. `부서장명`은 넷이고 `DEPT_HEAD_NM`, `DEPT_HEAD_CNT`, `SUB_CHIEF_NM`, `SUB_CHIEF_CNT` 순이다. `부 서장`(공백)과 NFD로 적은 `부서장`은 `부서장`과 답이 같다. `부서코드`는 후보 하나, `words`가 `[dept, cd]`이고 `physicalName` 키가 없다. `부서장님`은 `["님"]`, `가나부다`는 `["가나", "다"]`. 공백뿐인 이름은 `blank`, 코드 포인트 101개는 `too-long`, 100개는 아니다. **한도**: 단어 `가`(`A`)와 `가가`(`AA`)에서 `가` 100개는 후보가 50개, `truncated: true`, 첫 후보가 `aa` 50개다. **겹친 ID**: ID `nm`인 단어가 둘(`명`, `이름`)이면 `이름`은 `unmatched`다. 같은 모델에 두 번 부른 답이 `toEqual`이고, 글이 아닌 `name`과 `null`인 모델에 던지지 않는다 |
| AC-07 | FR-05 | `core` 테스트 "이름의 기준" | 예제에서 `namingFor({ name: 고객번호 })`는 `status: term`, 후보가 `{ term: cust_no, words: [cust, no], physicalName: CUST_NO, domain: number }` 하나다. `{ name: 고객번호, term: cust_no }`도 같다. `{ name: 고객ID, term: cust_no }`는 `term-name`이고 후보가 그 용어다. `term: nope`은 `unknown-term`, 후보 0개다. `{ name: 주문명 }`은 `words`, 후보가 `{ words: [ord, nm], physicalName: ORD_NM }` 하나이고 `domain` 키가 없다. `{ name: 상품명 }`은 `unmatched`, `["상품"]`. **예제의 재현**: `term`이 적힌 예제 속성 아홉마다 `namingFor({ name, term })`의 후보가 하나이고 그 `physicalName`과 `domain`이 속성의 `physical.name`, `domain`과 같다. **손으로 만든 사전**: 이름이 같은 용어 둘이면 후보가 둘이고 사전 순서다. `physicalName` 없는 용어는 `words`의 약어를 이은 것이 물리명이다. `physicalName`이 없고 `words`에 없는 단어가 있는 용어는 후보에 `physicalName` 키가 없다. 부서 사전에 이름 `부서장`인 용어를 더하면 `{ name: 부서장 }`의 후보가 그 용어 하나다(분해 후보 둘이 나오지 않는다) |
| AC-08 | FR-06 | `core` 테스트 "타입 풀기" | 예제에서 FR-06의 세 사례가 `toEqual`이다. `customer.email`과 `mysql`은 `{ from: 'attribute', type: { base: 'string', length: 320 } }`이고 그 `type`이 모델의 객체와 다른 객체다. `product.spec`과 `mysql`은 `{ from: 'attribute', type: { base: 'json' } }`. `domain: nope`은 `none`, 타입이 없는 속성도 `none`이다. `domain: number`에 `physical.types: { postgresql: integer }`를 적은 속성은 `postgresql`에서 `{ from: 'attribute', physical: 'integer' }`, `mysql`에서 도메인의 `bigint`다. `dbms`가 `constructor`여도 맵에 그 키가 없으면 논리 타입이다 |
| AC-09 | FR-07 (백로그 3) | `core` 테스트 "준수 검사" | **예제**: `checked` 27, `compliant` 4, `rate` 14.8, 위반 23건이 모두 `unknown-word`이고 첫 위반이 `entities/address.yaml`, `/attributes/0/name`, 부록 B의 문구(`"addr_no"`, `"주소번호"`, `"주소"`)다. `order`의 위반이 `ship_addr_no`, `bill_addr_no`, `total_amt`, `created_at` 넷이고 `order.cust_no`의 것은 없다. `word.create`(`상품`, `PROD`) 뒤에는 `compliant` 6, 위반 21, `rate` 22.2다. **종류마다**(손으로 만든 모델, 예제 사전. 바탕은 `{ name: 고객번호, domain: number, physical: { name: CUST_NO } }`인 속성이고 위반이 없다. 적은 것만 바꾼다): `physical.name: CUST_NUM`은 `abbreviation`(`expected.physicalNames`가 `[CUST_NO]`, `path`가 `…/physical/name`), 물리명이 없으면 `abbreviation`(`path`가 그 속성), `domain: code`는 `domain`(`expected.domains`가 `[number]`), `type`을 직접 적어도, 타입이 없어도 `domain`, 둘 다 어기면 `abbreviation` 다음 `domain`의 두 건이고 `compliant`에 들지 않는다. `term: cust_no`에 이름 `고객ID`는 `term` 하나뿐이다. `term: nope`도 `term` 하나다. `physical.types`를 더 적어도 위반이 없다. **범위**: `scope: logical`인 속성과 논리 전용 엔터티의 속성은 물리명이 없어도 `abbreviation`이 없고 `domain`은 본다. `scope: physical`인 속성은 둘 다 본다. **이주**: 롤네임이 아닌 이주 속성은 `checked`에 들지 않는다. 롤네임 속성은 들고, 바탕과 같은 이름에 물리명이 다르면 `abbreviation`이며 `domain`이 `code`여도 `domain` 위반이 없다. **여러 후보**: 부서 사전에서 이름 `부서장`에 물리명 `SUB_CHIEF`는 위반이 없고 `X`는 `abbreviation`, 문구에 두 기준이 순서대로 있다. **용어 검사**: 예제에서 `word.update`(`cust`, `abbreviation: CUSTOMER`) 뒤 위반에 `dictionary/standard.yaml`의 `/terms/0/physicalName`과 `/terms/1/physicalName`의 `abbreviation` 둘이 더해지고 `checked`와 `compliant`가 그대로다. **준수율**: 대상 3에 준수 1은 33.3, 준수 2는 66.6, 대상 1000에 준수 999는 99.9, 대상 0은 `null`이다. 위반이 `file`, 자리, 종류 순이고 `positions`를 주면 `line`과 `column`이 그 `path`의 것이다 |
| AC-10 | FR-09 | `core` 테스트 "오류가 있는 사전" | 손으로 만든 모델에서 FR-09의 행마다. **겹친 ID**: ID `w`인 단어가 두 파일에 있으면 `word.update`·`word.delete`(`w`)가 `ambiguous-target`, `word "w" is not unique in the dictionary`이고 모델이 전과 `toBe`다. 다른 단어의 `word.update`는 성공한다. **없는 단어**: `words: [gone]`인 용어 하나(`R02` 1개)에서 그 용어의 `term.delete`와 `id: gone`인 `word.create`가 성공하고 `issues`가 0개가 된다. 쓰이는 다른 단어의 `word.delete`는 `validation`이다. **없는 도메인**: 용어와 속성이 둘 다 `domain: gone`이면 `checkNaming`에 `domain` 위반이 없다. **고칠 수 없는 항목**: `words: 3`인 사전 항목 하나뿐인 모델에서 `word.create`는 부록 B의 `validation`이고 `word.delete`(`x`)는 `not-found`다. 목록에 `3`과 `{ id: 5 }`가 낀 사전에서 다른 단어의 `word.update`가 성공하고 그 둘이 그대로다. **조회**: 위 모델들과 `entities: [{ file, data: 3 }]`, `attributes: 7`인 엔터티에 네 함수가 던지지 않는다. **자식에만 남은 `term`**: 원본에는 `term`이 없고 롤네임이 아닌 자식에만 `term: t`가 있는 모델에서 `term.delete` `t`는 `validation`(`R02`)이고, 그 관계의 `relationship.update`(`resync: true`)를 앞에 둔 `batch`는 성공한다 |
| AC-11 | FR-10 | `core` 테스트 "사전 저장" | 호출을 기록하는 메모리 어댑터로, 예제에서 `word.update` 뒤의 `writeChanges`: 직렬화된 항목, 읽은 경로, 쓴 경로가 모두 `dictionary/standard.yaml` 하나이고 나머지 28개의 바이트가 같다. `attribute.update`(`order.ord_dtm`의 `definition`) 뒤에는 사전 경로를 읽지도 쓰지도 않는다. 빈 모델에서 `word.create` 뒤 저장하면 `written`이 `dictionary/standard.yaml`이고, `undo` 뒤 저장하면 `removed`가 그 경로이며 파일이 없다. `undo` 없이 저장한 것을 `loadModel`로 다시 읽으면 `issues` 0개이고 `serializeModel`의 결과가 같다. 어댑터에 모델에 없는 `dictionary/standard.yaml`이 이미 있으면 그 저장은 `Cannot save: dictionary/standard.yaml already exists and is not part of the model`이다. `../dictionary/standard.yaml`인 사전의 명령 뒤에는 그 경로가 써진다. `standard.yaml`과 `Standard.yaml`이 모두 사전 항목인 모델에서 하나를 고친 저장은 대소문자 규칙으로 거부된다 |
| AC-12 | FR-03, FR-11 | `core` 테스트 "사전 일의 양", 시간 테스트 `*.perf.test.ts` | **일의 양**(바꿔치기한 `noteWork`가 센 것. n을 두 배로 하면 2.2배 이하이고 0이 아니다): 속성 n개의 `checkNaming`(사전 고정), 단어 n개의 색인. 속성이 같을 때 단어를 두 배로 해도 색인을 뺀 `checkNaming`의 일이 같다. 같은 모델에 `namingFor`를 두 번 부르면 색인은 한 번이고, `attribute.update` 뒤의 모델에서도 다시 만들지 않으며, `word.update` 뒤에는 한 번 다시 만든다. `가` 100개의 분해가 센 일이 정해진 상수 아래다. **시간**(준비 1회 뒤 5회 중 가장 빠른 것, 구간 밖에서 결과를 단언한다): FR-11의 모델에서 사전 항목을 매번 새 객체로 한 `checkNaming`이 1,000 ms 미만이고 `checked`가 15,000이다. 같은 사전에서 단어 하나의 `definition`을 두 값으로 번갈아 바꾸는 `word.update`가 10,000 ms 미만이고 `ok: true`, `issues` 0개다 |
| AC-13 | FR-08 (백로그 3) | `cli` 테스트 "check-naming" (`bin`을 자식 프로세스로) | 예제: 종료 0, stdout이 `Naming: 4 of 27 attributes comply (14.8%), 23 violation(s)` 한 줄, stderr가 23줄이고 첫 줄이 `entities/address.yaml:<줄>:<칸>: warning: attribute "addr_no": name "주소번호" has parts that are not dictionary words: "주소" [unknown-word]`다(줄과 칸은 `loadModel`의 위치 색인에서 `/attributes/0/name`의 것). `format/v0/examples`: stdout 줄 앞에 `shop: `이 붙는다. 속성 없는 모델: `Naming: no attributes to check, 0 violation(s)`. 엔터티 파일 하나에 스키마 오류를 넣은 임시 모델: 종료 1, stdout이 비고 stderr에 그 오류 줄과 `1 error(s)`가 있고 `[unknown-word]`가 든 줄이 없다. 오류 없는 모델과 오류 있는 모델의 프로젝트: 종료 1이고 오류 없는 모델의 `Naming:` 줄만 나온다. 인자 없음과 모르는 명령은 2이고 FR-08의 문구다. `check-naming`에 폴더가 없거나 둘이면 2, `Usage: erdmaker check-naming <dir>`. 모델 없는 폴더, 없는 경로는 2이고 `validate`와 같은 문구다. 속성 이름에 줄바꿈이 든 모델의 위반 줄이 한 줄이고 `\n`이 보인다. `validate`의 출력과 종료 코드는 예제에서 전과 같다 |
| AC-14 | FR-12, FR-13 | `pnpm test`, 병합 기준 커밋과의 `git diff` | FR-12에 적은 테스트가 새 결과를 단언하고 나머지 F02·F03·F04 테스트는 단언이 그대로다. `format/`, `packages/core/src/generated/`, `packages/core/src/validate/rules/`에 차이가 없다. 세 스펙과 `docs/format-v0.md`, `CLAUDE.md`, 백로그가 FR-12, FR-13대로 고쳐져 있다. 새 공개 이름이 `@erdmaker/core`에서 가져와진다 |
| AC-15 | 전체 | `pnpm build && pnpm test && pnpm lint && pnpm validate:format` | 모두 성공이다. `packages/core/package.json`과 `packages/cli/package.json`의 `dependencies`가 그대로이고, F02의 브라우저 번들 테스트가 그대로 통과한다(코어의 기본 진입점에 Node API가 없다) |

## 7. 구현할 때 확인할 것

- 돌려 본 것은 2장의 넷이다. AC의 수(27, 4, 23, 6, 21, `R02`의 자리)는 그 스크립트의 답이고 구현으로 다시 확인한다. 틀리면 같은 조건을 검사하도록 고친다(조건을 낮추지 않는다). AC-05에서 `R02` 둘 이상의 순서는 단언하지 않는다(F02의 정렬이 정한다).
- `checkNaming`이 `namingFor`를, `namingFor`가 `decomposeTerm`과 FR-03의 색인을 실제로 부르는지는 테스트가 그 내부 함수를 바꿔치기해 본다(같은 규칙을 두 번 적지 않았는지).
- 편집기의 끝 비교와 (가)(다)가 사전 항목에 그대로 도는지는 코드를 읽어 판단했다(`command/changes.ts`의 스키마 표). 사전 목록의 사본과 색인을 `working.ts`에 어떻게 둘지는 계획에서 정한다.
- 시간 관문의 10,000 ms는 어림의 두 배쯤이다. 구현 뒤 잰 값으로 줄인다.
- 스펙의 모순을 보면 구현을 멈추고 보고한다(결정 기록 D-00).

## 8. 알려진 한계

- **사전을 고쳐도 속성은 그대로다.** 용어의 물리명을 바꾸면 그 용어를 따르던 속성이 위반이 되고, 속성마다 `attribute.update`를 보내야 한다. 한꺼번에 고치는 명령이 없다(화면은 `batch`로 묶는다).
- **쓰이는 단어·용어·도메인은 바로 지울 수 없다.** 가리키는 쪽을 먼저 고친다(FR-02). 롤네임이 아닌 이주 속성의 `term`을 그 속성에서 지우면 롤네임 속성이 되므로 원본에서 지운다.
- **공용 사전은 한 모델의 눈으로만 검증된다.** 다른 모델이 쓰는 것을 지우거나 그 모델의 다른 사전 폴더와 ID가 겹쳐도 명령은 모른다. 두 편집기가 같은 사전 파일을 저장하면 뒤의 것이 덮는다(F03 8장의 저장 한계와 같다).
- **큰 사전을 한 파일에 두면 사전 명령이 느리다.** 비용이 파일 크기에 달려 있다(FR-11). 파일을 나누면 줄지만 나누는 명령은 없고, 새 항목은 결정 3의 파일로 간다.
- **새 사전 파일은 사전이 하나도 없을 때만 생긴다.** 파일을 더 두려면 앱 밖에서 만든다. 목록 안의 자리를 옮길 수 없다(새 것은 끝에 붙는다).
- **분해는 글자만 본다.** 한 글자 단어(`명`)가 있으면 `설명`이 `설` + `명`으로 맞으려 하고, 공백을 빼고 맞추므로 띄어 쓴 경계를 넘는 분해도 후보가 된다. 대소문자를 가린다. 동의어와 금칙어를 보지 않아 금칙어가 든 이름은 그냥 사전에 없는 단어다.
- **후보가 50개를 넘으면 준수 검사는 앞의 50개와만 견준다.** 51번째 분해와 같은 물리명은 위반으로 나온다.
- **용어의 이름과 `words`가 맞는지는 보지 않는다**(`고객번호`에 `words: [cust, nm]`). 분류어(`classifier`)로 도메인을 짐작하지 않는다: 용어가 없는 이름에는 도메인 기준이 없다.
- **이름이 같은 용어가 여럿이면** 약어와 도메인을 따로 견주므로, 물리명은 한 용어와 도메인은 다른 용어와 맞아도 준수다.
- **테이블명, 키 이름, 제약 이름은 검사하지 않는다.** 예제의 테이블명은 단어 약어를 따르지 않는다(`고객`의 약어는 `CUST`, 테이블은 `CUSTOMER`).
- **`resolveType`은 타입만 푼다.** 도메인의 `default`와 `validValues`를 속성에 어떻게 적용할지, 논리 타입의 DBMS 글자는 F06이 정한다. `nameSource`는 명령이 스스로 적지 않는다.
- 이미 오류가 있는 모델에서는 F03 8장의 느슨함이 그대로다(오류 하나를 없애며 하나를 만드는 사전 명령이 받아들여진다).

## 9. 열린 질문

범위 밖이라 넣지 않았다. 답이 필요하면 따로 정한다.

1. **물리명의 구분자와 대소문자 설정.** 지금은 `_`와 "적힌 그대로"로 고정이다. 설정으로 받으려면 형식에 키가 하나 필요하다(예: `model.yaml`이나 사전 파일의 `naming: { separator, case }`). 형식 변경이라 넣지 않았다.
2. **백로그의 "DBMS별 물리 타입으로 풀기"가 어디까지인가.** 이 스펙은 덮어쓴 글자가 있으면 그것을, 없으면 논리 타입을 돌려준다. 모든 속성에 DBMS 타입 글자가 나와야 한다면 논리 타입 → DBMS 타입 표가 필요하고, 그것은 F06의 방언과 같은 것이다.
3. **CI에서 준수율로 실패시키는 길.** `check-naming`은 위반이 있어도 0으로 끝난다. `--min-rate <n>` 같은 선택 인자는 백로그에 없어 넣지 않았다.
4. **백로그의 "예제 모델의 물리명이 재현된다"의 범위.** 예제 사전으로 재현되는 것은 용어 넷과 `term`이 적힌 속성 아홉이다. 나머지 대상 속성 23개는 사전에 없는 단어를 쓴다. 예제 전체를 재현하려면 예제 사전에 단어 스무 개쯤을 더해야 하고, 그것은 예제 파일의 변경이다.
5. **큰 사전 파일의 비용.** 한 파일 4만 항목은 읽는 데 7.8초, 사전 명령 하나에 몇 초다(2장). 사전 항목만 항목 단위로 견주거나 파일을 자동으로 나누는 것은 F03의 "바뀌었다"의 뜻과 형식의 쓰기 규칙에 닿는다.
6. **한 번에 여러 속성을 사전에 맞추는 명령**(용어를 고친 뒤 따르는 속성 모두 고치기)이 F13에 필요한지.

## 부록 A. 명령

표기는 F03 부록 A와 같다. 생성 명령 셋은 결과에 `id`를 돌려준다.

| `type` | 필드 |
| --- | --- |
| `word.create` | `name`, `id?`, `englishName?`, `abbreviation?`, `definition?`, `classifier?`, `synonyms?`, `forbiddenWords?`, `ext?`, `file?` |
| `word.update` | `id`, `set?`(`name`, `englishName`, `abbreviation`, `definition`, `classifier`, `synonyms`, `forbiddenWords`, `ext`), `unset?`(`englishName`, `abbreviation`, `definition`, `classifier`, `synonyms`, `forbiddenWords`, `ext`) |
| `word.delete` | `id` |
| `term.create` | `name`, `id?`, `words?`(단어 ID 1개 이상), `physicalName?`, `domain?`, `definition?`, `synonyms?`, `ext?`, `file?` |
| `term.update` | `id`, `set?`(`name`, `words`, `physicalName`, `domain`, `definition`, `synonyms`, `ext`), `unset?`(`words`, `physicalName`, `domain`, `definition`, `synonyms`, `ext`) |
| `term.delete` | `id` |
| `domain.create` | `name`, `dataType`, `id?`, `category?`, `physicalTypes?`, `validValues?`, `default?`, `definition?`, `ext?`, `file?` |
| `domain.update` | `id`, `set?`(`name`, `category`, `type`, `physicalTypes`, `validValues`, `default`, `definition`, `ext`), `unset?`(`category`, `physicalTypes`, `validValues`, `default`, `definition`, `ext`) |
| `domain.delete` | `id` |

`domain.create`의 `dataType`은 도메인의 `type`으로 저장된다(F03의 `attribute.create`와 같은 이유다). `file`은 비어 있지 않은 글이고 모델의 사전 항목이 가진 `file`과 글자가 같아야 한다. 용어의 `words`는 같은 ID를 두 번 적을 수 있다(형식이 그렇다).

## 부록 B. 문구

**명령의 거부.** 코드는 F03 부록 B의 여덟 그대로이고 `<kind>`에 `word`, `term`, `domain`이 더해진다. 묶음 안에서는 F03처럼 `index`와 `commands[<i>]: ` 접두가 붙는다.

| `code` | 경우 | `message` |
| --- | --- | --- |
| `not-found` | 대상 | `word "<id>" does not exist`, `term "<id>" does not exist`, `domain "<id>" does not exist` |
| | 생성의 `file` | `dictionary file "<file>" is not in the model` |
| | 새 사전 파일을 둘 폴더가 없음 | `the model has no dictionary folder for a new dictionary file` |
| `ambiguous-target` | 겹친 ID | `word "<id>" is not unique in the dictionary`, `term "<id>" …`, `domain "<id>" …` |
| `id-taken` | 직접 준 `id`가 이미 있음 | `word id "<id>" is already used`, `term id "<id>" is already used`, `domain id "<id>" is already used` |
| `validation` | 들어갈 사전 항목의 데이터가 객체가 아니거나 그 목록이 배열이 아님. `issues`는 `[]` | `The command would break the model: dictionary file "<file>" cannot be edited: its data is malformed` |
| | 끝의 검증 | F03과 F04의 문구 그대로 |

**위반.** `"<…>"` 안의 이름과 물리명은 코드 포인트 50개까지이고 넘으면 뒤에 `…`가 붙는다. 늘어놓는 것(안 맞은 조각, 기준)은 앞의 3개까지이고 더 있으면 ` (and <n> more)`가 붙는다.

| `kind` | 경우 | `path` | `message` |
| --- | --- | --- | --- |
| `unknown-word` | `unmatched` | `/attributes/<i>/name` | `attribute "<a>": name "<name>" has parts that are not dictionary words: "<u1>", "<u2>"` |
| | `blank` | 같다 | `attribute "<a>": name is blank` |
| | `too-long` | 같다 | `attribute "<a>": name is longer than 100 characters` |
| `term` | `unknown-term` | `/attributes/<i>/term` | `attribute "<a>": unknown term "<t>"` |
| | `term-name` | 같다 | `attribute "<a>": name "<name>" differs from the name of term "<t>" ("<용어의 name>")` |
| `abbreviation` | 물리명이 다름 | `/attributes/<i>/physical/name` | `attribute "<a>": physical name "<p>" differs from the standard "<e>"`. 기준이 여럿이면 `… differs from the standards "<e1>", "<e2>"` |
| | 물리명이 없음 | `/attributes/<i>` | `attribute "<a>": no physical name, the standard is "<e>"`. 여럿이면 `…, the standards are "<e1>", "<e2>"` |
| | 용어 | `/terms/<i>/physicalName` | `term "<t>": physical name "<p>" differs from its words' abbreviations "<e>"` |
| `domain` | 다른 도메인 | `/attributes/<i>/domain` | `attribute "<a>": domain "<d>" differs from the domain "<D>" of term "<t>"` |
| | `type`을 직접 적음 | `/attributes/<i>/type` | `attribute "<a>": its own type differs from the domain "<D>" of term "<t>"` |
| | 타입이 없음 | `/attributes/<i>` | `attribute "<a>": no type, term "<t>" has the domain "<D>"` |

`domain`의 `<D>`와 `<t>`는 도메인 기준의 첫 것과 그 도메인을 가진 첫 후보 용어다. 속성 위반의 `file`은 엔터티 파일이다.

## 부록 C. 예제 사전을 다시 만드는 명령 17개

시작은 예제의 `model.yaml`만 있는 모델이다. 적지 않은 필드는 그 ID의 예제 항목에 있는 값 전부다. 단어와 용어에는 `id`를 주지 않고(만든 ID가 예제의 것과 같아야 한다) 도메인에는 준다.

1. `word.create` 다섯: `고객`, `주문`, `번호`, `명`, `일시`(만든 ID가 `cust`, `ord`, `no`, `nm`, `dtm`)
2. `domain.create` 여덟: `id`가 `number`, `name`, `code`, `amount`, `quantity`, `datetime`, `date`, `customer_type`. 예제의 `type`은 `dataType`으로 준다
3. `term.create` 넷: `고객번호`, `고객명`, `주문번호`, `주문일시`(만든 ID가 `cust_no`, `cust_nm`, `ord_no`, `ord_dtm`). 파일의 키 순서(`words`, `terms`, `domains`)는 만든 순서가 아니라 스키마가 정한다
