# F04 `core-relationships` 스펙

작성: 2026-11-28 (Codex 스펙 리뷰 3회와 코드 분석 반영) · 기준 문서: [stage1-backlog.md](../stage1-backlog.md) F04, [format-v0.md](../format-v0.md), [core-commands.md](./core-commands.md)(F03), [core-model-io.md](./core-model-io.md)(F02), [결정 기록](../decisions/core-relationships.md), `CLAUDE.md`

- **상태**: Draft
- **브랜치**: `feature/core-relationships`
- **분량**: 4일

"F03 FR-04"처럼 적은 것은 F03 스펙의 절이고, 접두 없는 `FR-`와 `AC-`는 이 문서의 것이다. F03이 정한 것(편집기, 입력 검사, 묶음, 이력, 저장)은 다시 적지 않는다.

## 1. 목적

관계와 서브타입 묶음을 명령으로 만들고 고치고 지운다. 관계를 만들면 부모 키가 자식의 속성으로 이주하고, 부모 키가 바뀌면 자식과 손자까지 한 번의 실행 안에서 따라 바뀐다. F03에서 "관계가 가리키고 있어서" 거부되던 명령 가운데 뜻이 하나로 정해지는 것은 전파로 바꾼다.

## 2. 지금 상태

- F03의 명령 17종은 관계와 서브타입 항목을 만들거나 고치지 못하고 속성의 `migratedFrom`과 `rolenamed`를 받지 않는다. 예제의 엔터티 10개는 모두 관계에 묶여 있어 지우거나 키 속성의 이름을 바꿀 수 없다(F03 8장, 부록 D).
- 검증 규칙 `R04`~`R07`이 "맞는 이주"를 정의한다(`validate/rules/links.ts`, `entities.ts`). 명령은 그 규칙이 받는 모양만 만든다. 규칙이 정하지 않는 것(속성의 ID, 자리, `term`, `nullable`, 물리명, 단일화)은 이 스펙이 정한다.
- **돌려 본 것**(2026-11-28, 구현은 아직 없다). (1) 스크립트로 예제 파일을 읽어, 이주 12건(다대다를 뺀 관계 10개, 서브타입 멤버 2개)마다 FR-03의 규칙으로 만든 속성 데이터가 예제의 속성과 깊이 같고 식별·서브타입의 대상만 자식 PK에 든 것을 확인했다. 예제에 단일화된 속성은 없다. 규칙으로 나오지 않는 것은 속성의 자리뿐이다. (2) 부록 C의 "F03" 칸은 빌드한 코어(`packages/core/dist`)에 그 명령을 실행해 얻은 `Issue`다(예제, 그리고 합성 키, `parentKey`, 깨진 시작 상태는 손으로 만든 작은 모델).
- **관찰**(요구가 아니다). 같은 날, WSL2, Node 22.23.3, 엔터티 1001개(루트 1, 자식 100, 손자 900, 속성 15개씩)와 식별 관계 1000개인 메모리 모델, 준비 1회 뒤 5회 중 최솟값: `validateModel` 57 ms, `serializeModel` 482 ms. 1000개 엔터티에 닿는 전파는 손댄 항목의 직렬화(전과 후)가 대부분이라 1초쯤으로 어림한다(재지 않았다).

## 3. 범위

**포함**: 명령 9종(부록 A): 관계의 생성·수정·삭제, 서브타입 묶음의 생성·수정·삭제와 멤버 넣기·고치기·빼기. 이주(`migratedFrom`), 부모 키 변경의 전파, 식별 ↔ 비식별 전환, 참조하는 키 바꾸기(`parentKey`), 롤네임, 자기 참조, 단일화, 카디널리티와 참조 무결성 동작 값의 저장, 다대다와 `resolvedBy`의 저장, 지워진 관계와 멤버의 배치 엣지 정리. F03 명령 가운데 전파로 바뀌는 것(부록 C)과 F03 거부 규칙의 조건 하나(FR-09).

**제외**:

- 서브타입의 물리 변환, N항 관계, RI 트리거 생성(2단계). 화면과 MCP에 붙이기(F08, F11).
- 다대다의 연관 엔터티를 자동으로 만드는 것(FR-07). 배치 엣지를 만들거나 고치는 명령(F10·F12).
- 관계의 `parent`·`child`와 서브타입의 `supertype`을 바꾸는 것. 지우고 다시 만들며, 그것은 보존이 없는 교체다(FR-06).
- 형식과 검증 규칙의 변경. 없다(FR-12).

## 4. 정한 것

| 항목 | 선택 | 이유 |
| --- | --- | --- |
| 맞추는 단위 | 자식 엔터티 하나. `맞추기(E)`가 E로 들어오는 모든 링크와 그 부모들의 지금 키에서 E의 이주 속성 전체를 다시 정한다(FR-03) | 단일화된 속성은 여러 링크가 함께 가진다. 링크 단위로 맞추면 출처를 빼거나 한쪽만 바뀔 때마다 규칙이 필요하다 |
| 전파의 모양 | 처리는 자기 항목만 고치고 맞출 엔터티를 표시한다. 하위 명령마다 끝에 고정점 단계 하나가, 바뀐 것이 있는 동안 아래 엔터티를 맞춘다(FR-04) | 실제로 바뀐 것이 다음 일을 부르므로 단계 도중에 맞출 수 있게 된 링크도 닿는다. 앞뒤를 견줄 때는 언제나 "하위 명령이 시작할 때의 상태" 하나만 쓴다 |
| 대상 찾기 | 자식 속성 가운데 `migratedFrom`에 (링크 ID, 부모 속성 ID)를 적은 것 | `R04`가 세는 방법 그대로다. 자리와 순서를 사용자가 바꿔도 대상이 유지된다 |
| 이주된 속성의 값 | 이름, 용어, 타입, 물리명, 물리 타입, `nullable`, `scope`는 출처가 정한다. 다르게 하려면 롤네임을 쓴다 | 만든 순서와 고친 순서가 결과를 바꾸지 않는다 |
| 이주된 속성의 ID와 자리 | ID는 부모 속성의 ID(롤네임이면 F03 FR-05의 속성 규칙), 겹치면 `_2`. 자리는 속성 목록의 끝, 식별이면 자식 PK의 끝에도 | 예제의 12건이 이 ID 규칙으로 나온다. 예제의 자리에는 규칙이 없어 옮기는 명령으로 맞춘다 |
| 단일화 | 뿌리 속성과 이름이 같고 롤네임이 아닌 이주 속성 하나와만 합친다 | 이름만 보면 서로 다른 부모의 `id`끼리 합쳐진다. 참고 문서 7장의 규칙이다 |
| 롤네임이 필요한 쌍 | 자기 참조이거나 자식에 이름이 같은 속성이 있으면 대상을 만들지 않는다. 처리가 거부하지 않고 끝의 검증이 `R04`로 알린다 | 같은 묶음의 뒤 명령이 롤네임을 줄 수 있다. 새 검사와 새 문구가 없다 |
| 맞출 수 없는 링크 | 그 출처를 가진 속성은 "언 속성"이라 아무것도 바꾸지 않는다 | 추측하지 않는다. 이 규칙 하나가 깨진 링크에 관한 경우를 모두 덮는다 |
| 고치기 | 표시된 엔터티만 맞춘다. 어긋난 이주를 맞추라고 시키는 길은 `resync: true` 하나다 | 동사구를 고쳤는데 컬럼 타입이 바뀌는 일이 없다 |
| 관계를 지울 때 | 이주된 속성도 지운다. 롤네임 속성도 같다. 단일화된 속성은 출처만 빠진다 | 롤네임은 FK의 다른 이름이다(참고 문서 4장). 남기면 부모 없는 FK 모양의 컬럼이 남는다. 실행 취소 한 번으로 돌아온다 |
| 거부 코드 | 늘리지 않는다 | 새 경우는 `not-found`, `ambiguous-target`, `id-taken`, `validation`의 문구로 구분된다(부록 B) |

## 5. 요구사항

### FR-01 명령과 대상

- 명령 9종의 필드는 부록 A다. 종류마다 `commandSchemas`의 스키마 하나와 처리 하나를 더한다. 입력 사본, 스키마 준비, 문구의 한 줄 처리는 F03 FR-03 그대로다.
- **스키마**: 값은 형식의 공통 정의(`id`, `scope`, `ext`)를 `$ref`로 가리키고, 그 밖의 필드 규칙은 관계·서브타입 스키마의 것을 옮겨 적는다(F03의 동기화 테스트에 더한다). 형식의 조건부 규칙도 옮긴다: `cardinality`의 `child: exactly`와 `count`의 짝, `relationship.create`에서 `kind`가 `identifying`이면 `cardinality.parent`는 `one`, `many-to-many`이면 `cardinality`·`parentKey`·`referentialIntegrity`·`physical`·`rolenames`가 없고 그 밖의 종류이면 `resolvedBy`가 없다. `relationship.update`는 `set.kind`가 있을 때 같은 조건을 `set`에 적용한다. 지금 종류를 알아야 하는 나머지는 FR-09가 끝에서 본다.
- **바로 찾는 것**(`not-found`, `ambiguous-target`): 고치거나 지우는 관계·서브타입·멤버, `before`의 멤버, 만드는 명령의 엔터티(`relationship.create`의 `parent`·`child`, `subtype.create`의 `supertype`과 멤버의 `entity`, `subtype.addMember`의 `entity`). 수정과 삭제는 끝의 엔터티를 찾지 않는다(끝이 없는 관계도 고치고 지울 수 있다). **저장만 하는 것**: `parentKey`, `resolvedBy`, `discriminator`.
- **겹친 링크 ID**: 관계와 멤버를 합쳐 같은 ID가 둘 이상이면, 그 ID를 대상으로 하는 명령과 그 ID의 링크를 연쇄로 지우거나 그 출처·엣지를 빼게 되는 명령(`entity.delete`, `subtype.delete` 포함)은 아무것도 바꾸기 전에 `ambiguous-target`이다(부록 B). 출처와 엣지가 ID로만 이어져 있어 누구의 것인지 알 수 없다.
- **ID**: 관계와 멤버는 한 이름 공간, 서브타입은 따로다. 직접 주지 않으면 F03 FR-05의 후보 순서로 만든다. 재료는 관계가 `physical.name`, `name`, `<parent>_<child>` 순, 멤버가 `<supertype>_<entity>`, 서브타입이 `<supertype>_type`이다. `subtype.create`는 먼저 직접 준 멤버 ID를 멤버 순서로 보고(있던 ID와 같은 명령의 앞 멤버가 준 ID에 걸리면 `id-taken`), 그 뒤에 나머지를 멤버 순서로 만든다. 만든 ID가 뒤 멤버가 직접 준 ID를 차지하는 일이 없다.
- **파일**: 새 관계는 `relationships/<id>.yaml`, 새 서브타입은 `subtypes/<id>.yaml`이다. F03 FR-05의 이유 2~5와 FR-06의 경로 규칙을 이 둘에도 적용한다(멤버는 이유 1만). `listReservedFiles`는 `relationships/`와 `subtypes/` 바로 아래도 돌려준다.
- **수정**: `set`과 `unset`은 F03 FR-07과 같다. `verbPhrase`, `cardinality`, `referentialIntegrity`, `ext`는 통째로 바꾼다. 결과의 `id`는 `relationship.create`, `subtype.create`, `subtype.addMember`가 만든 ID다.

### FR-02 링크와 맞출 수 있음

- **링크**는 관계 하나, 또는 서브타입 멤버 하나(부모가 슈퍼타입, 자식이 멤버의 엔터티)다. **식별 링크**는 `kind`가 `identifying`인 관계와 모든 멤버다. 다대다는 고른 키가 언제나 빈 목록인 링크다.
- 링크가 **고른 키**는 `parentKey`가 있으면 부모에서 그 ID의 키, 없으면 부모의 PK다. **출처**는 `migratedFrom`의 항목 하나이고, **쌍** (L, a)는 링크 L과 그 고른 키의 속성 a다. 쌍의 **대상**은 자식에서 그 출처를 가진 속성, **원본**은 부모의 속성 a다.
- 링크는 다음을 모두 지킬 때만 **맞출 수 있다**. (1) 그 ID의 링크가 하나뿐이다. (2) `parent`와 `child`가 각각 엔터티 정확히 하나다. (3) 다대다가 아니면 고른 키가 정확히 하나 있고(`parentKey`가 없으면 부모의 PK가 정확히 하나), 그 키가 적은 속성마다 부모에 정확히 하나 있다. (4) 식별 링크이면 자식의 PK가 하나 이하다.
- **언 속성**: 엔터티 E의 속성 가운데 출처 하나라도 (가) 맞출 수 없는 링크의 것이거나 (나) E로 들어오지 않는 링크의 것이거나 (다) 다른 속성과 같은 쌍을 나눠 가진 것(`R04`의 `found 2`). 맞추기는 언 속성의 어떤 것도 바꾸지 않는다: 값, `nullable`, 출처 목록, 키 소속 모두 그대로다. 맞출 수 없는 링크에 관한 규칙은 이것 하나다.
- 모델에 없는 링크 ID를 적은 출처는 얼리지 않는다. 가리킬 것이 없으므로 맞출 때 떼어진다(관계를 지우면 이렇게 속성이 없어진다).

### FR-03 엔터티 하나를 맞춘다

맞추는 단위는 링크가 아니라 **자식 엔터티**다. `맞추기(E)`는 E의 지금 데이터, E로 들어오는 모든 링크, 그 부모들의 지금 고른 키, 그리고 **시작 상태**만 보고 E가 가져야 할 이주 속성 전체를 처음부터 계산해 차이만 적용한다. 처리는 이주된 속성과 그 키 소속을 직접 고치지 않는다. 그 일은 모두 여기서 한다. 입력이 같으면 바뀌는 것이 없다. 한 번의 맞추기는 시작할 때 읽은 E와 부모들의 값으로 계산한다(자기 참조에서 이 맞추기가 바꾼 값은 다음 맞추기의 입력이다).

**시작 상태**는 이 하위 명령이 시작할 때의 사실이고, 앞뒤를 견주는 곳은 모두 이것을 쓴다(단계가 따로 기억하는 것은 명령이 준 롤네임뿐이다). 답해야 하는 것은 둘이다: 하위 명령이 손대거나 단계가 닿은 링크마다 그때 있었는지와 그 종류·양 끝, 맞춘 엔터티의 이주 속성마다 그때의 출처와 FR-03 표의 여섯 값(`name`부터 `physical.types`까지)과 PK에 들어 있었는지. 하위 명령마다 모델 전체를 복사할 필요가 없고, 복사해서는 안 된다(FR-10).

1. **바라는 쌍**: 맞출 수 있는 들어오는 링크마다 고른 키의 속성 하나가 쌍 하나다. 쌍의 순서는 언제나 링크 ID의 코드 단위 순, 같은 링크 안에서는 원본 속성이 고른 키에 적힌 자리 순이다. 새 대상은 이 순서로 만들어지고, 대상의 `migratedFrom`도 이 순서로 적힌다. 다대다는 쌍이 없다.
2. **있는 대상**: 얼지 않은 이주 속성 X마다, X의 출처 가운데 바라는 쌍인 것이 X의 묶음이다. 나머지 출처(키에서 빠진 속성, 없어진 링크, 다대다가 된 링크)는 떼어진다. 묶음이 빈 X는 지운다(F03 `attribute.delete`의 연쇄: E의 모든 키에서 빠지고 빈 키는 지워진다). 있는 대상은 정체(ID, 자리)를 지키고 스스로 갈리거나 합쳐지지 않는다. 언 속성이 가진 쌍은 이미 채워진 것으로 본다.
3. **롤네임**(이 하위 명령이 준 것, FR-05): 롤네임을 받은 쌍은 언제나 혼자인 대상이다(새로 만들 때는 4의 새 쌍과 함께 1의 쌍 순서의 제자리에서 만든다). 그 쌍의 대상 X가 그 쌍만 가졌으면 X가 롤네임 대상이 되고, 다른 쌍과 함께였으면 X에서 떨어져 새 대상이 된다.
4. **새 쌍**(대상이 없는 바라는 쌍, 1의 순서로):
   - L이 자기 참조(부모가 E)이면 만들지 않는다.
   - 아니면 E의 묶음(있던 것과 이번에 만든 것) 가운데 롤네임이 아니고, 뿌리(FR-05)가 원본의 뿌리와 같고, `name`이 원본과 같은 것이 정확히 하나이고, 그 묶음의 다른 원본들과 아래 표의 값이 같으면 그 묶음에 **합친다**(출처를 끝에 붙인다).
   - 아니면 E에 원본과 `name`이 같은 속성이 없을 때 **새 대상**을 만든다.
   - 그 밖에는 만들지 않는다. 이 쌍에는 롤네임이 필요하다.

   만들지 않은 쌍은 그대로 남아 끝의 검증이 `R04`(`found 0`)로 알리고, 같은 묶음의 뒤 명령이 롤네임을 주지 않으면 F03 FR-04가 거부한다.
5. **PK**. 묶음의 출처에 식별 링크가 하나라도 있으면 그 대상은 E의 PK에 든다(없으면 PK 목록 끝에 붙이고, E에 PK가 없으면 `{ id, kind: primary, attributes }`를 키 목록 끝에 만든다. ID는 F03 FR-05의 키 규칙이라 보통 `pk`다). 식별 링크의 출처가 없는 대상은, **시작 상태에서 식별 링크의 출처를 하나라도 가졌던 속성일 때만** PK에서 뺀다(빈 PK는 지운다). 시작 상태의 출처, 그 링크가 있었는지와 그 종류로 본다. 종류가 바뀐 링크, 지워진 링크, 롤네임으로 다른 대상에 옮겨 간 출처가 모두 여기에 든다. 시작 상태에 식별 출처가 없던 대상의 PK 소속은 사용자의 것이라 건드리지 않는다. **합치기의 확인**: 4의 합치기는, 이 맞추기가 끝났을 때의 PK에서 그 대상이 PK의 전부이면서 출처에 비식별 링크가 있게 되면(`R05`) 하지 않는다(그 쌍은 4의 다음 줄로 간다). 가운데 상태가 아니라 끝의 PK로 한 번 본다.
6. **값**. 묶음마다 원본에서 정한다.

   | 필드 | 롤네임이 아닌 대상 | 롤네임 대상(`rolenamed: true`) |
   | --- | --- | --- |
   | `name`, `term`, `physical.name` | 원본의 것과 같다(원본에 없으면 지운다) | 자기 것이다(롤네임이 준 값). 맞추기가 건드리지 않는다 |
   | `domain`·`type`, `physical.types` | 원본의 것과 같다. `domain`과 `type`의 선택까지 그대로이고 원본에 둘 다 없으면 둘 다 지운다 | 같다 |
   | `nullable` | 묶음의 출처 가운데 하나라도 식별 링크이거나 선택 관계가 아닌 비식별이면 `false`, 아니면 키를 지운다 | 같다 |
   | `scope` | 묶음의 모든 출처의 링크가 `scope: physical`이면 `physical`, 모두 `logical`이면 `logical`, 그 밖에는 없다. E의 `scope`가 없거나 `both`일 때만 적고 아니면 키를 지운다(E의 것을 물려받는다) | 같다 |

   **선택 관계**는 `cardinality.parent`가 `zero-or-one`인 비식별 관계다. 객체 값은 사본을 쓴다. 값이 같다는 것은 객체의 키 순서까지 같다는 뜻이다(F03 FR-02와 같고 `R06`보다 엄하다). 한 묶음의 원본들이 위 두 줄의 값(`name`부터 `physical.types`까지)에서 서로 다르면 그 대상은 이번에는 그대로 두고 단계가 끝날 때 다시 본다(FR-04).
7. **새 대상의 모양**: E의 속성 목록 끝에 붙인다. `id`는 원본의 ID(E에 있으면 F03 FR-05의 접미사), 롤네임 대상은 준 `id`, 없으면 F03 FR-05의 속성 규칙(준 `physical.name`, 없으면 `name`)이다. 롤네임 대상의 `name`과 `physical.name`은 준 것이고 `term`은 없다. `migratedFrom`은 그 출처 하나, 그 밖의 키(`definition` 등)는 없다. IE 키를 자동으로 만들지 않는다.

맞추기가 손대지 않는 것: `definition`, `note`, `default`, `validValues`, `nameSource`, `ext`, 목록 안의 자리, 사용자가 만든 키의 소속.

**이주된 속성의 값은 속성 명령으로 바꿀 수 없다.** `migratedFrom`이 있는 속성에서 위 표가 정하는 필드(롤네임 대상은 아래 세 줄)의 값을 실제로 바꾸는 `attribute.update`는 처리가 `validation`으로 거부한다(부록 B). 부모 속성을 고치거나 롤네임을 준다. 롤네임 대상의 `name`, `term`, `physical.name`과 표에 없는 필드, `attribute.move`는 F03 그대로 된다.

### FR-04 맞추기 단계

- **표시**. 처리는 자기 일(F03 FR-07의 연쇄, 항목 만들고 지우기, 엣지 빼기)만 하고 맞출 엔터티를 표시한다.
  - 링크를 만들거나, 지우거나, 그 `kind`·`parentKey`·`scope`·선택 관계 여부를 바꾸거나, 롤네임을 주거나 지우거나, `resync: true`를 받은 명령: 그 링크의 **자식**.
  - 엔터티의 키가 생기거나 없어지거나 키의 `kind`·`attributes`가 바뀌었을 때, 그리고 어느 키에 ID가 적힌 속성이 생기거나 없어지거나 그 FR-03 표의 필드가 바뀌었을 때: 그 엔터티에서 **나가는 링크의 자식 모두**. 키의 변경으로 그 엔터티의 PK가 둘 이상에서 하나 이하가 됐으면 **그 엔터티 자신**도(들어오는 식별 링크가 맞출 수 있게 된다).
  - `entity.create`: 새 엔터티 자신과, 그 ID를 `parent`로 적은 링크의 자식. `entity.update`가 `scope`를 바꿨으면 그 엔터티 자신. `subtype.update`가 `scope`를 바꿨으면 멤버 엔터티 모두(멤버 링크의 `scope`는 묶음의 것이다).
  - 그 밖의 변경(동사구, 정의, RI 값, `ext`, `resolvedBy`, `discriminator`, 선택 여부를 바꾸지 않는 카디널리티, 자리 옮기기, 키에 없는 속성의 값)은 아무것도 표시하지 않고 맞추기를 부르지 않는다.
- **단계는 고정점이다.** 하위 명령 하나의 처리가 끝날 때마다(묶음이 아니면 한 번) 돈다. 표시된 엔터티 가운데 **ID가 코드 단위 순으로 가장 앞선 것**을 꺼내 맞추고, 그 맞추기가 E의 키나 키에 ID가 적힌 속성을 바꿨으면 E에서 나가는 링크의 자식을 모두 넣는다. 빌 때까지 되풀이한다. 실제로 바뀐 것이 다음 일을 부르므로 단계 도중에 맞출 수 있게 된 링크도 닿는다. 꺼내는 순서와 FR-03의 쌍 순서가 정해져 있어 **결정적이다**: 시작 상태와 하위 명령이 같으면 결과(새 속성의 ID와 자리, 출처의 순서까지)가 같다.
- **갈린 묶음**: 단계가 비었을 때, 단계 중에 원본이 갈려 그대로 둔 대상(FR-03의 6)을 다시 본다. 여전히 갈려 있으면 `validation`으로 거부한다(부록 B의 갈림 문구, `issues`는 `[]`). 여럿이면 엔터티 ID, 그다음 속성 순서로 첫 것이다.
- **언 속성의 확인**: 그다음, 이 단계에서 맞춘 엔터티의 언 속성마다, 맞출 수 있는 링크의 출처를 하나씩 원본과 견준다(FR-03 표의 `name`부터 `physical.types`까지, 롤네임 대상은 뒤 둘). 시작 상태에서는 같았고 지금은 다른 출처가 있으면 `validation`으로 거부한다(부록 B의 언 속성 문구, `issues`는 `[]`). 여럿이면 엔터티 ID, 속성 순서, 출처 순서로 첫 것이다. 얼어서 따라가지 못한 변경을 조용히 받지 않는다. 깨진 쪽 링크를 고치거나 지운 뒤에 다시 한다.
- **끝남**: 한 단계에서 한 엔터티를 (시작 상태의 모델에 있는 속성 수 + 링크 수 + 1)번보다 많이 맞추게 되면 `validation`으로 거부한다(부록 B의 끝나지 않는 이주 문구에 그 엔터티, `issues`는 `[]`). 키가 끝없이 자라는 이주를 막는 안전판이고 끝나는 전파는 여기에 닿지 않는다: 한 엔터티를 다시 맞추게 하는 것은 그 엔터티의 있던 속성 하나가 마지막 값으로 바뀌는 일이거나 새 속성 하나가 생기는 일인데, 앞의 것은 속성 수만큼뿐이고 뒤의 것은 되돌아온 속성이 이름이 같은 속성을 만나 FR-03의 4에서 멈춘다(식별 관계의 고리와 식별인 자기 참조는 그래서 `R04`로 거부된다).
- **방향**: 그 밖에는 엔터티 자신의 키나 속성을 고쳐도 그 엔터티가 표시되지 않는다. 이주된 속성을 지우거나 식별 대상을 자식 PK에서 빼는 명령은 전처럼 `R04`, `R05`로 거부된다(부록 C).

### FR-05 롤네임, 자기 참조, 단일화

- **롤네임이 사는 곳**: 형식은 롤네임을 대상 속성(`rolenamed`, `name`)에만 적는다. 대상이 없는 쌍의 롤네임을 담아 둘 자리가 없다. 그래서 명령의 `rolenames`와 `clearRolenames`는 **그 하위 명령의 맞추기 단계에만** 입력으로 쓰인다.
- **받는 조건**: `rolenames`의 키는 그 링크가 지금 고른 키의 속성 ID여야 한다(같은 묶음의 앞 명령이 키에 넣은 것 포함). 링크를 맞출 수 없거나 그 속성이 고른 키에 없으면 `not-found`, 그 쌍의 대상이 둘 이상이면 `ambiguous-target`이다(부록 B). `rolenames`나 `clearRolenames`가 가리킨 쌍의 하나뿐인 대상이 언 속성이면 `validation`, 부록 B의 언 속성 문구다(깨진 링크를 먼저 고치거나 지운다). 그래서 키를 바꾸는 일과 롤네임은 한 `batch`에서 "키를 바꾸고, 그다음 롤네임을 준다"의 순서로 한다. 검증은 묶음의 끝에 한 번이라 가운데의 `R04`는 보지 않는다.
- **롤네임 주기**: FR-03의 3이다. 있던 대상이 롤네임 대상이 될 때는 `rolenamed: true`와 준 `name`을 적고 `term`을 지우며 `physical.name`을 준 것으로 한다(주지 않으면 지운다). 속성의 ID는 바뀌지 않는다.
- **롤네임 지우기**(`clearRolenames`): 그 쌍의 대상에서 `rolenamed`를 지운다. 그 대상은 정체를 지킨 채 보통 대상이 돼 이름·용어·물리명이 원본의 것으로 돌아간다. 다른 속성과 합치지 않는다. 대상이 없거나 롤네임이 아니면 바뀌는 것이 없다.
- **자기 참조**(`parent`와 `child`가 같다): 쌍마다 롤네임이 있어야 대상이 생긴다(`R07`). 없으면 그 쌍이 비어 `R04`로 거부된다(부록 B). 한 엔터티에 자기 참조가 여럿이어도 된다. 식별인 자기 참조는 롤네임을 줘도 PK에 든 대상이 다시 쌍이 되어 `R04`로 거부된다.
- **뿌리**: `migratedFrom`이 없는 속성은 자기가 뿌리다. 있으면 출처마다 원본의 뿌리를 구하고 모두 같은 속성일 때 그것이 뿌리다(두 경로로 같은 뿌리에 닿는 단일화 속성은 그 뿌리를 가진다). 링크나 원본을 하나로 찾지 못하거나, 경로마다 뿌리가 다르거나, **지금 걷는 경로 위의** 속성에 다시 닿으면(고리) 뿌리가 없고 합칠 묶음도 없다. 뿌리의 답은 마지막으로 출처 목록이 바뀐 때보다 오래된 것이어서는 안 된다(기억해 두는 방법은 구현이 정한다).
- **단일화**는 FR-03의 4와 5가 전부다. 뿌리와 이름이 같은 묶음 하나와만 합치고, 사용자가 만든 속성과는 합치지 않는다. 합쳐진 것을 가르는 길은 롤네임뿐이다. 합쳐진 묶음의 원본들이 뒤에 서로 달라지면 그 명령이 갈림 문구로 거부된다(FR-04).
- **롤네임이 필요한 경우**(FR-03의 4에서 만들지 않는 쌍): 자기 참조, E에 이름이 같은 속성이 이미 있는 것(뿌리가 다른 같은 이름, 사용자가 만든 같은 이름, 합치기가 `R05`나 값의 차이로 막힌 묶음, 뿌리가 없어 합칠 수 없는 것). 서브타입 멤버는 롤네임을 받지 않으므로 이런 쌍이 생기는 멤버는 `R04`로 거부되고, 고치는 길은 위쪽이다(8장).

### FR-06 삭제와 연쇄

- **`relationship.delete`**: 관계 항목을 없애고, 모든 배치의 `edges`에서 그 ID의 엣지를 빼고(`R09`가 엣지는 실제 링크만 가리키게 한다. 그래서 비게 된 `edges`는 키째 지운다), 자식을 표시한다. 이주 속성은 맞추기가 정리한다: 그 링크의 출처가 떼어지고, 출처가 남지 않은 속성은 롤네임 속성까지 지워지며(사용자가 만든 키에서도 빠진다), 단일화된 속성은 남은 출처로 값·`nullable`·PK 소속이 다시 정해진다.
- **`subtype.removeMember`**, **`subtype.delete`**: 멤버마다 같다(엣지는 멤버 ID의 것). 마지막 멤버를 빼면 묶음도 지운다(형식이 멤버 하나 이상을 요구한다).
- **`entity.delete`**: F03의 연쇄에 더해, 그 엔터티가 `parent`나 `child`인 관계를 위와 같이 지우고, `supertype`인 서브타입을 지우고, 멤버로 든 서브타입에서 그 멤버를 빼고, `resolvedBy`가 그 엔터티인 다대다에서 `resolvedBy`를 지운다.
- 자식의 PK가 비어 없어졌는데 그 PK를 고르는 링크가 남으면 그 링크는 맞출 수 없어 손자의 대상이 언 채 남고 `R04`로 명령이 거부된다. 손자의 키를 추측해 지우지 않는다.
- **같은 ID로 지우고 다시 만드는 것은 보존이 없다.** 엣지의 모양(붙는 변, 꺾임점), 이주된 속성의 자리와 손으로 넣은 값(`definition` 등), 사용자가 만든 키에서의 소속, 롤네임이 사라지고 새 속성이 끝에 생긴다.

### FR-07 종류, 키, 다대다, 서브타입, 다시 맞추기

- **`set.kind`**: 처리는 값을 바꾸고 자식을 표시한다. 맞추기가 나머지를 한다: 비식별 → 식별이면 대상이 PK에 들고, 식별 → 비식별이면 다른 식별 출처가 없는 대상이 PK에서 빠지고, 다대다로 바꾸면 그 출처가 모두 떼어지고, 다대다에서 바꾸면 대상이 생긴다. 대상 속성의 ID, 자리, 롤네임은 유지되고 `nullable`은 다시 정해진다.
- **`parentKey`**: 넣거나 바꾸거나 지우면 새 키에 없는 속성의 출처가 떼어지고 새 키의 속성이 이주한다. 속성 ID가 두 키에 모두 있으면 그 대상은 유지된다.
- **다대다**: 관계 항목만 만들고 이주하지 않는다. `resolvedBy`는 엔터티 ID를 저장할 뿐이다. 연관 엔터티와 그 식별 관계 둘을 만들지도, 있는지 보지도 않는다(`R02`가 엔터티가 있는지만 본다). 부르는 쪽이 `entity.create`, `relationship.create` 둘, `set.resolvedBy`를 한 `batch`로 보낸다.
- **서브타입**: 묶음의 데이터(`supertype`, `discriminator`, `completeness`, `exclusivity`, 멤버의 `entity`와 `discriminatorValue`)를 저장하고, 멤버마다 슈퍼타입의 PK를 식별 관계처럼 멤버 엔터티의 PK로 이주한다(`R05`와 예제가 그렇다. 참고 문서 6장). 멤버에는 `rolenames`와 `parentKey`가 없다. 배타·완전 여부가 뜻하는 제약과 물리 변환은 2단계다.
- **`resync: true`**(`relationship.update`, `subtype.updateMember`): 그 링크의 자식을 표시할 뿐이다. 받을지는 다른 명령과 같이 FR-09와 F03 FR-04가 정한다. 이주를 다시 계산하라고 시키는 다른 길은 없다.

### FR-08 이미 오류가 있는 모델

규칙은 위에 있는 것이 전부다. **언 속성은 건드리지 않는다**(FR-02). **표시된 엔터티만 맞춘다**(FR-04). 맞춰지는 엔터티에서는 얼지 않은 이주 속성이 모두 다시 정해지므로, 같은 엔터티로 들어오는 다른 링크의 어긋남도 함께 맞춰진다. **처리와 단계가 스스로 거부하는 것은 대상 찾기와 겹친 ID(FR-01), 롤네임의 조건(FR-05), 이주된 속성의 값 변경(FR-03), 갈린 묶음과 끝나지 않는 이주(FR-04)뿐이고 나머지는 FR-09와 F03 FR-04가 정한다.**

| 상태 | 일어나는 일 |
| --- | --- |
| 부모에 PK가 없거나 둘 이상이다(`R03`). `parentKey`의 키가 없거나 겹친다. 고른 키가 없는 속성을 적고 있다. 식별 링크의 자식에 PK가 둘 이상이다 | 링크를 맞출 수 없다. 만들거나 고치는 명령은 항목만 바꾸고 그 링크의 대상은 언 채다. `rolenames`를 줬으면 `not-found`. 오류가 없던 모델에서는 `R04`나 `R02`가 늘어 `validation`이다. 뒤 명령(`key.create`, `attribute.create`, PK 하나를 지우는 `key.delete`)이 자식을 표시하면 그때 맞춰진다 |
| `parentKey`의 키가 `alternate`가 아니다 | 맞출 수 있다(그 키로 이주한다). `R04`는 검증이 알린다 |
| 끝이 없는 엔터티를 가리키는 관계(`R02`) | `relationship.create`는 `not-found`. 있던 관계의 수정과 삭제는 된다. 그 ID의 `entity.create`가 자식을 표시한다. 새 엔터티가 자식이면 대상이 생기고, 부모이면 PK가 없어 맞출 수 없는 채 `R04`로 남는다 |
| 링크 ID나 엔터티 ID가 겹친다(`R01`) | FR-01의 `ambiguous-target`. 그런 링크는 맞출 수 없어 그 대상이 언다 |
| 한 쌍의 대상이 둘 이상이다(`R04`의 `found 2`) | 그 속성들이 언다. 하나를 지우는 `attribute.delete`는 F03 그대로 된다. 롤네임 주기는 `ambiguous-target` |
| 대상이 없거나(`found 0`), 값이 원본과 다르거나(`R06`), 식별 대상이 PK에 없거나(`R05`), 키에 없는 속성이나 없는 링크를 가리키는 출처가 있다 | 그 엔터티가 표시되지 않으면 그대로다. `resync: true`나 그 엔터티에 닿는 변경이 맞춘다 |
| 단일화된 속성의 원본들이 FR-03 표의 어느 값에서든 서로 다르다(검증기가 보지 않는 `term`, `physical.*`만 다를 수도 있다) | 그 엔터티가 맞춰지는 명령은 갈림 문구로 거부된다. 원본을 같게 하거나, 한쪽에 롤네임을 주는 명령은 된다 |
| 언 속성이 낀 단일화(출처 하나가 맞출 수 없는 링크의 것) | 그 속성은 그대로다. 맞출 수 있는 쪽 원본을 바꿔 그 속성과 어긋나게 하는 명령은 언 속성 문구로 거부된다(FR-04). 깨진 링크를 먼저 고치거나 지운다 |

`batch`의 가운데 상태는 검증하지 않는다(F03 FR-08). `order.pk`를 지우고 같은 속성의 PK를 다시 만드는 묶음은 가운데에서 링크가 맞출 수 없는 상태라 자식이 그대로이고, 끝이 시작과 같다.

### FR-09 받는 규칙에 더하는 조건

F03 FR-04의 (가)와 (나) 사이에 조건 하나를 더한다. **(다) 손댄 항목이 써졌을 때 읽힌다.** 끝의 비교 뒤에 바뀌었거나 새로 생긴 항목마다, 그 **정규형**이 형식 스키마를 지켜야 한다. 정규형은 F02의 정규화가 낸 것(기본값과 빈 선택 키가 빠진 모양)을 평범한 데이터로 바꾼 객체이고, 그것을 형식 스키마로 본 답은 써진 글을 다시 읽어 본 답과 같아야 한다(AC-09). 이 조건은 항목이 새것이거나, 명령 전(`execute`가 시작할 때. 묶음이면 묶음 전)의 그 항목(같은 목록, 같은 `file`)이 직렬화됐고 그 정규형이 스키마를 지켰을 때만 본다. 명령 전에 직렬화할 수 없던 항목에는 이 조건이 없고 F03의 (가)만 본다(F03의 동작 그대로다). 명령 전에 직렬화됐고 명령 뒤에 안 되는 항목은 (가)가 이미 거부한다. 명령 전의 정규형이 이미 스키마를 어긴 항목도 뺀다. 항목마다 "지킨다, 어긴다"만 보고 오류끼리 같은지는 정하지 않는다((가)와 같은 모양이다. F03 결정 D-12). 걸린 항목이 여럿이면 문구는 `file`의 코드 단위 순으로 첫 항목의 것이고 `issues`는 새 모델의 `validateModel`이 걸린 파일들에 낸 `schema` 오류다(파일 순, 그 안에서 F02의 순서).

이유: `schema` 오류가 있는 파일은 파일 간 규칙에서 빠지고 `loadModel`이 읽지 않는다. 그런 항목은 자기의 다른 오류를 가려 오류 수를 줄일 수 있어 (나)만으로는 다시 읽을 때 사라지는 파일을 받게 된다. 메모리의 데이터가 아니라 정규형을 보는 것은, 메모리에서는 어겨도 쓰면 지켜지는 항목(다대다에 적힌 기본값뿐인 `cardinality`)이 있어서다. 그런 항목은 "전에도 어겼다"로 빠지면 안 된다. 판단 순서는 (가), (다), (나)다.

### FR-10 성능

- 단계는 처음 쓸 때 한 번 색인을 만든다: 부모별 링크, 자식별 링크, 링크 ID별 링크(관계 수 + 멤버 수에 선형). 그 뒤의 수정은 `working.ts`의 도우미가 색인과 함께 한다.
- **맞추기 한 번**의 일은 (E의 속성 수 + 출처 수 + 키에 적힌 속성 수) + (E로 들어오는 링크들의 고른 키 속성 수의 합)에 선형이다. 출처마다, 쌍마다 상수 번 찾는다(쌍 → 대상의 맵을 맞추기마다 한 번 만든다). 여기에 뿌리를 찾으려고 **새로 걸은 출처 사슬의 길이**가 더해진다. 처음 걷는 사슬은 그 길이에 선형이다. 뿌리는 단계 안에서 기억하되 어느 맞추기든 출처 목록을 더하거나 빼거나 바꾸면 기억을 모두 버린다(FR-05). 그래서 출처가 바뀌지 않는 단계(이름·타입의 전파)에서는 사슬의 각 속성이 많아야 한 번 걸리고, 출처가 바뀌는 단계에서는 그 바뀐 횟수만큼 다시 걸릴 수 있다.
- **맞추기의 횟수**: 꺼내는 순서는 FR-04의 ID 순 하나다. 엔터티는 들어오는 링크의 부모가 바뀔 때마다 한 번 맞춰진다. 닿는 엔터티가 나무를 이루면 ID가 어떤 순서든 엔터티마다 한 번이다(부모가 한 번 바뀐다). 한 엔터티에 여러 경로가 닿으면(마름모) 부모가 바뀐 횟수만큼, 곧 많아야 들어오는 경로의 수만큼 맞춰진다. 모델의 나머지와는 상관없다. 시작 상태는 FR-03이 적은 사실만 손댄 것에 한해 적어 두므로 그 비용은 위의 합 안이다.
- 엣지 빼기는 지운 링크 수 × 배치 수다. `validateModel`, 손댄 항목의 직렬화와 (다)의 스키마 확인(손댄 항목마다 한 번. 직렬화 횟수는 늘지 않는다)은 F03 FR-10에 더해진다.
- 시간 관문 하나: 2장의 1001개 모델에서 루트 PK 속성의 이름을 바꾸는 `attribute.update`가 3000 ms 안이다.

### FR-11 F03에서 바뀌는 것

- **F03 스펙**: FR-04에 (다)를 FR-09의 글 그대로(정규형, 여러 항목일 때의 문구와 `issues`) 적는다. FR-07의 "관계와 서브타입이 가리키는 것"과 "이주된 속성" 항목, FR-06의 `listReservedFiles`(네 폴더), 8장의 첫 한계, 부록 D의 두 행(`entity.delete` `tag`, `customer.cust_no`의 이름)을 고친다. 그 밖에 4장의 "참조된 것의 삭제" 행, FR-04의 "처리가 스스로 거부하는 것은 넷뿐이다", FR-05의 쓸 수 없는 ID와 FR-06의 새 경로(관계·서브타입이 더해진다), FR-07의 "배치의 `edges`는 건드리지 않는다"도 고친다. 수용 기준은 AC-01과 AC-06의 "17종", AC-07의 "부록 D의 행마다"(두 행이 빠진다), AC-10의 "이주된 속성 `order.cust_no`의 `definition`, `nullable`, `physical.name` 변경"(`nullable`과 `physical.name`은 거부가 된다)을 고친다. 고친 자리는 이 문서를 가리킨다.
- **고칠 F03 테스트**(파일을 읽어 확인했고 Codex 2회차가 단언을 대조했다).
  - `policy.test.ts`: 부록 D의 `entity.delete` `tag`와 `customer.cust_no` 이름 변경의 두 사례(성공으로 바뀐다)와, 행 수를 10으로 단언하는 "appendix D has its ten rows"(8이 된다).
  - `batch.test.ts`의 "an end with more errors is a validation refusal without an index": 실패를 만드는 데 `entity.delete` `tag`를 쓴다. 여전히 거부되는 `key.delete` `order.pk`로 바꾼다.
  - `cascade.test.ts`의 "a migrated attribute takes changes the relationships do not see, and moves": `order.cust_no`의 `nullable`과 `physical.name` 변경이 성공한다고 단언한다. 둘은 FR-03의 거부가 되고 `definition`과 `attribute.move`는 그대로다.
  - `schemas.test.ts`의 동기화 테스트: 형식의 자리를 찾는 `formatPosition`과 옮겨 적은 필드의 집합 `TRANSCRIBED`(관계·서브타입 자리가 없다), "copies the format rules it does not point at"(배열은 ID 목록이라고 본다), "each copied rule is found in the format schema where expected"(고정 목록). 형식에 자리가 없거나 모양이 다른 새 필드 `members`, `rolenames`, `clearRolenames`, `resync`는 따로 갈래를 둔다.
  - 17종을 세는 곳: `schemas.test.ts`(종류 표와 두 테스트), `handlers.test.ts`, `undo-roundtrip.test.ts`. 표본 `testing/commands.ts`에 9종을 더한다(`serializable.test.ts`, `hostile.test.ts`가 함께 쓴다).
  - `paths.test.ts`의 `listReservedFiles`: 두 폴더와 `list` 두 번을 단언하고, 흉내 어댑터가 `entities`가 아닌 모든 폴더에 같은 목록을 돌려준다. 네 폴더에 맞게 고친다.
- 그 밖의 F03 테스트(`write-changes.test.ts`, `random.test.ts`, `editor.test.ts`의 결정성 포함)는 단언을 바꾸지 않고 통과해야 한다.
- 공개 이름은 늘지 않는다. `Command` 타입과 `commandSchemas`의 키가 26종이 된다.

### FR-12 형식과 문서

- 형식 변경은 없다. 스키마 파일 8개, 생성 모듈, 규칙 `R01`~`R12`는 바뀌지 않는다.
- `docs/format-v0.md`: "관계" 절에 ID와 이주 속성의 규칙이 이 스펙에 있다는 문장을, "서브타입" 절에 멤버가 슈퍼타입의 PK를 이주한다는 문장을 더한다. `CLAUDE.md`의 "지금 상태"에 관계와 서브타입 명령이 있음을 적는다.

## 6. 수용 기준

실행 방법, "예제", "빈 모델"은 F03 6장과 같다. "손으로 만든 모델"은 빈 모델에 항목 데이터를 넣은 것이다. 속성의 타입은 따로 적지 않으면 `{ base: integer }`다.

- **PC**: 명령으로 만든 엔터티 `p`(속성 `id`, `nm`, PK `[id]`)와 `c`(속성 `seq`, PK `[seq]`).
- **사슬**: `a`(속성 `id`, PK `[id]`), `b`, `c`, `d`(속성 없음)와 관계 `a_b`(식별, a → b), `b_c`(식별, b → c), `b_d`(비식별, b → d)를 명령으로 만든 것. 그 뒤 `b`, `c`의 PK는 `[id]`이고 `d`에는 키가 없다.
- **벗긴 예제**: 예제에서 테스트 도우미가 데이터로 관계 파일 11개와 서브타입 파일 1개를 빼고, 엔터티에서 `migratedFrom`이 있는 속성을 지우고 그 ID를 키에서 빼고 빈 키를 지운 것. `validateModel`의 결과가 정확히 `R09`, `layouts/sales.json`, `/edges/order_bills_to`, `edge for unknown relationship "order_bills_to"` 하나다.

| # | 요구사항 | 확인 방법 | 통과 조건 |
| --- | --- | --- | --- |
| AC-01 | FR-01 | `core` 테스트 "명령 스키마", "명령 직렬화", "거부 문구" | `commandSchemas`의 키가 F03의 17종과 부록 A의 9종이다. 9종의 표본 명령마다 F03 AC-01의 단언을 통과하고, 옮겨 적은 필드 규칙이 형식 스키마의 그 자리와 `toEqual`이다. `invalid-command`인 것: `kind: many-to-many`와 `cardinality`를 함께 준 생성, `kind: identifying`과 `cardinality.parent: zero-or-one`, `child: exactly`에 `count` 없음, `count`만 있음, 다대다에 `rolenames`, `set`에 `parent`·`child`·`id`, `set.kind: many-to-many`와 `set.cardinality`, 수정의 `rolenames` 값에 `id`, `resync: false`. 부록 B의 문구가 사례마다 문자열로 같다. 찾는 순서: 없는 `id`와 겹친 멤버 ID를 함께 가진 명령은 `not-found`다 |
| AC-02 | FR-03, FR-05 (백로그 1) | `core` 테스트 "이주 규칙" | PC에서 따로따로. **식별**: `c`의 속성 목록 끝에 `{ id: id, name, type, nullable: false, migratedFrom }`이 생기고 PK가 `[seq, id]`다. **비식별**: 같은 속성이 생기고 `c.keys`가 전과 `toEqual`이다. **선택**(`cardinality.parent: zero-or-one`): 속성에 `nullable` 키가 없다. **자기 참조**: `id: p_p`인 `p` → `p` 비식별을 `rolenames` 없이 만들면 `validation`이고 `issues`가 `R04`, `relationships/p_p.yaml`, `""`, `"p_p": p.id must migrate to exactly one attribute of "p" (found 0)` 하나다. `rolenames: { id: { name: 상위 } }`이면 성공하고 속성 `sangwi`가 `rolenamed: true`, `term` 없음, PK 밖이다. 둘째 자기 참조를 다른 롤네임으로 만들면 속성이 둘이다. 롤네임을 준 **식별** 자기 참조는 `validation`(`R04`)이다. **합성 키**: `p`의 PK가 `[nm, id]`이면 `c`에 `nm`, `id` 순(키에 적힌 순서)으로 붙고, 식별이면 `c`의 PK 끝에도 그 순서로 든다. **PK 없는 자식**: 식별이면 `{ id: pk, kind: primary, attributes: [id] }`가 생긴다. **AK**: `p`의 `alternate` 키 `[nm]`을 `parentKey`로 주면 `nm`만 이주한다. **값**: `p.id`에 `term`, `physical: { name, types }`, `type: { base: decimal, precision: 10 }`을 준 뒤 만들면 대상이 다섯 값을 모두 갖고 `type`과 `physical.types`가 원본과 다른 객체다. **같은 이름**: `c`가 `name`이 `p.id`와 같은 자기 속성을 가졌으면 롤네임 없는 생성은 `validation`(`R04`, `found 0`)이고 롤네임을 주면 성공한다. 성공 사례마다 `issues`가 0개다 |
| AC-03 | FR-03, FR-04 (백로그 2) | `core` 테스트 "전파와 실행 취소" | 사슬에서 `a`에 속성 `x`를 만들고 `key.update`로 PK를 `[id, x]`로 하면: `b`, `c`에 `x`가 생겨 각자의 PK 끝에 들고 `d`에 `x`가 생기며 `d`에 키가 없고 `issues`가 0개다. 저장의 `written`이 엔터티 파일 넷이다. `undo` 한 번에 `editor.model`이 실행 전 모델과 `toBe`이고 저장하면 바이트가 실행 전과 같으며, `redo` 뒤에는 가운데 상태와 같다. **더한 뒤의 상태에서 따로따로**: `a.x`의 `name`, `type`(다른 `base`로), `physical.name`, `physical.types` 변경이 `b.x`, `c.x`, `d.x`에 같은 값으로 닿는다. `a.x`의 `type`을 `unset`하면 셋에서 `type`과 `domain`이 모두 없다. `b.x`의 `physical.name`이나 `scope`를 바꾸는 `attribute.update`는 부록 B의 이주된 속성 문구로 거부되고 `definition` 변경은 성공하며 `c.x`가 그대로다. PK를 `[id]`로 되돌리면 `x`가 셋에서 사라진다. **길이가 다른 경로**: `a` → `c`(식별, 롤네임 `r1`)와 `a` → `b` → `e` → `c`(식별, 마지막에 롤네임 `r2`), `c` → `d`(식별)인 모델에서 `a.id`의 타입을 바꾸면 `d`의 두 대상이 모두 새 타입이고 `issues`가 0개다. **두 순서**: `p.pk`를 `[new_id]`로 바꾸는 `key.update`와 `p.new_id`를 만드는 `attribute.create`의 `batch`는 어느 순서로도 성공하고 끝의 `c`가 `toEqual`이다(`id` 대상이 없고 `new_id` 대상이 있다). **마름모**: 식별 관계 `z`(`p` → `c`, `scope: physical`), `m`(`p` → `b`), `a`(`b` → `c`)로 `c.id`가 합쳐진 모델(엔터티의 `scope`는 모두 없음)에서 `p`에 `x`를 만들어 PK에 넣으면 `c.x`가 하나이고 `migratedFrom`이 `a`, `z` 순, `scope` 키가 없으며, 같은 시작에서 두 번 실행해 저장한 파일들이 바이트까지 같다. `a`의 `scope`도 `physical`로 한 모델에서는 `c.x`의 `scope`가 `physical`이다. **단계 도중에 맞출 수 있게 되는 링크**: `a` → `b` 식별, `b`의 `alternate` 키 `ak` `[old]`를 고른 `b` → `c` 비식별, `a`의 키 밖 속성 `x`가 있는 모델에서 `b.ak`를 `[x]`로 바꾸고 `a.pk`를 `[id, x]`로 바꾸는 `batch`는 성공하고 `c`에 `old`가 없고 `x`가 있으며 `issues`가 0개다 |
| AC-04 | FR-06 (백로그 3) | `core` 테스트 "관계 삭제" | 예제에서 따로따로, 매번 `issues` 0개이고 `undo` 뒤 저장하면 예제의 바이트로 돌아온다. `order_ships_to`: 롤네임 속성 `order.ship_addr_no`가 없어지고 `removed`가 그 관계 파일, `written`이 `entities/order.yaml`이다. `customer_places_order`: `order.cust_no`가 없어지고 `ie_ord_dtm`이 `[ord_dtm]`이다. `order_bills_to`: `layouts/sales.json`에 `edges` 키가 없고(명령이 비운 `edges`는 F03의 빈 `physical`처럼 지운다) `nodes`가 그대로다. 손으로 엣지 `order_ships_to`를 더한 예제에서는 그 엣지가 남는다. `order_contains_item`: `order_item`의 PK가 `[line_no]`다. `product_has_tag`: 엔터티 파일이 바뀌지 않는다. `subtype.removeMember`(`customer_is_personal`): `personal_customer`의 `cust_no`와 `keys`가 없어지고 묶음에 `customer_is_corporate`만 남는다. `subtype.delete`: 두 멤버 엔터티가 모두 그렇게 되고 `removed`가 `subtypes/customer_type.yaml`이다. 멤버를 하나씩 둘 다 빼도 같은 파일이 지워진다. **교체**: `order_bills_to`를 지우고 같은 `id`와 값, 부록 D의 6번과 같은 `rolenames`로 다시 만드는 `batch`는 성공하고, `bill_addr_no`가 `order`의 속성 목록 끝에 있으며 `sales.json`에 그 엣지가 없다 |
| AC-05 | 전체 (백로그 4) | `core` 테스트 "예제 다시 만들기" | 벗긴 예제를 메모리 어댑터에 쓰고 읽어 편집기를 만든다. 부록 D의 명령 24개를 차례로 실행하면 모두 `ok: true`이고, `issues`의 수가 6번 명령 전까지 1(위의 `R09`), 그 뒤로 0이다. `writeChanges` 뒤 어댑터의 파일 29개가 경로마다 예제와 바이트까지 같다. 새 편집기에서 같은 24개를 `batch` 하나로 실행해도 같다 |
| AC-06 | FR-05, FR-07 | `core` 테스트 "전환과 롤네임" | PC에 비식별 관계 `r`을 만든 뒤 따로따로: `set.kind: identifying`이면 `c.id`가 같은 ID와 자리로 남고 PK가 `[seq, id]`다. 다시 `non-identifying`이면 PK가 `[seq]`다. `set.cardinality: { parent: zero-or-one }`이면 `c.id`의 `nullable`이 없어지고 `unset: [cardinality]`이면 `false`다. `set.verbPhrase`만 준 명령은 `c`의 항목이 전과 `toBe`다. `rolenames: { id: { name: 담당 } }`은 `c.id`의 ID를 두고 `name`, `rolenamed`를 바꾸며 `clearRolenames: [id]`가 `p.id`의 이름으로 되돌린다. 롤네임 뒤 `p.id`의 `name` 변경에 `c.id`의 이름은 그대로이고 타입 변경은 따라온다. `rolenames: { nm: … }`은 부록 B의 `not-found`다. `parentKey`를 AK `[nm]`으로 바꾸면 `c.id`가 없어지고 `c.nm`이 생긴다. `c`의 PK에 `id`를 손으로 넣은 뒤(`[seq, id]`, 비식별) `set.verbPhrase`와 `resync: true`는 PK를 그대로 둔다. **물려받은 PK뿐인 자식**: 속성 없는 `c2`로 `p` → `c2` 식별을 만든 뒤(PK `[id]`) 비식별로 바꾸면 `c2.keys`가 없고 `issues`가 0개다. **자기 참조와 PK**: 예제의 `category`에 속성 `x`를 만든 뒤 PK를 `[ctgr_no, x]`로 하는 `key.update`는 `validation`, `issues`가 `R04`, `relationships/category_has_subcategory.yaml`, `""`, `"category_has_subcategory": category.x must migrate to exactly one attribute of "category" (found 0)` 하나다. `attribute.create`, 그 `key.update`, `relationship.update`(`category_has_subcategory`, `rolenames: { x: { name: 상위X } }`)의 `batch`는 성공하고 `category`에 롤네임 속성 `sangwix`가, `product`에 `x`가 있다. **자기 FK를 PK에**: `p`(PK `[id]`)와 롤네임 `manager_id`인 비식별 자기 참조에서, PK를 `[id, manager_id]`로 하는 `key.update`와 `rolenames: { manager_id: { name: grand_manager_id } }`의 `batch`는 성공하고 PK가 `[id, manager_id]`, `grand_manager_id`가 PK 밖이며 `issues`가 0개다. 같은 방법을 한 번 더 해 `id` → `t1` → `t2` → `t3`(PK `[id, t1, t2]`)를 만든 모델에서 `id`의 타입 변경은 성공하고 네 속성의 타입이 모두 새 값이다. 예제에서 `clearRolenames: [ctgr_no]`는 `validation`(`R07`)이다 |
| AC-07 | FR-03, FR-04, FR-05, FR-06 | `core` 테스트 "단일화" | **합성**: `e`(PK `[emp]`), `s`(자기 속성 `sno`), `k`와 관계 `e_s`(식별), `e_k`(비식별)를 만들고 `s`의 PK를 `[emp, sno]`로 한 모델에서 `s_k`(식별)를 만들면 `k.emp` 하나의 `migratedFrom`이 `e_k`, `s_k` 순의 두 항목이고 `k`의 PK가 `[emp, sno]`이며 `issues`가 0개다(`s`의 PK가 `[sno, emp]` 순이어도 `k.emp`는 하나다). `s_k`를 지우면 항목이 `e_k` 하나이고 `k.keys`가 없다. 대신 `e_k`를 지우면 항목이 `s_k` 하나이고 PK가 그대로다. `e.emp`의 이름 변경은 `s.emp`와 `k.emp`에 닿는다. `relationship.update`(`s_k`, `rolenames: { emp: { name: 배우자사번 } }`)는 둘로 가른다: `k.emp`의 출처가 `e_k` 하나이고 PK 밖이며, 새 롤네임 속성이 PK에 든다. **PK의 전부**: `s`의 PK가 `[emp]`뿐이면 `s_k`(식별)의 생성은 `validation`, `issues`가 `R04`, `"s_k": s.emp must migrate to exactly one attribute of "k" (found 0)` 하나이고 같은 명령에 롤네임을 주면 성공한다. **이름이 다른 같은 뿌리**: `e_s`의 대상이 롤네임 `boss`이면 `s_k`가 `k`에 `boss`를 따로 만든다. **뿌리가 다른 같은 이름**: `x.id`가 이주된 자식에 이름이 같은 `y.id`를 롤네임 없이 이주하면 `validation`(`R04`, `found 0`)이다. **`nullable`과 출처 빼기**: `k`에 자기 PK `[kid]`가 있을 때 `e` → `k` 비식별 둘(`l1` 선택, `l2` 필수)을 어느 순서로 만들어도 `k.emp`가 출처 둘, `nullable: false`이고, `l2`를 지우면 `nullable` 키가 없다. `l2`가 식별이면 PK가 `[kid, emp]`이고, `l2`를 다대다로 바꾸면 `k.emp`의 출처가 `l1` 하나, `nullable` 키가 없고 PK가 `[kid]`다. **갈림**: `p` → `b` 식별(`p.x`의 물리명이 `X`이고 그 롤네임도 이름이 같고 물리명이 `X`), `p` → `c`와 `b` → `c` 비식별로 `c.x`가 합쳐진 모델에서 그 롤네임의 물리명만 `BX`로 바꾸면 `validation`, 부록 B의 갈림 문구(`"c"`, `"x"`)이고 모델이 전과 `toBe`다. `c.x`가 `p.x`(integer)와 `q.x`(string)의 출처를 가진 손으로 만든 모델(`R06` 1개)에서 `set.verbPhrase`는 `c`를 `toBe`로 두고 `resync: true`는 갈림 문구로 거부된다. **언 속성**: 같은 모델에서 `q`에 PK가 없으면(`R04` 하나와 `R06` 하나) `p`쪽 관계의 `resync: true`가 `c`를 전과 `toBe`로 둔다. 끝이 없는 부모를 가진 식별 관계를 비식별로 바꿔도 자식의 PK가 그대로다. **언 속성의 확인**: `c.x`가 `p.x`와 `q.x`에서 합쳐졌고 셋의 물리명이 `X`이며 `q`에 PK가 없는 모델(`R04` 1개)에서 `p.x`의 물리명을 `PX`로 바꾸면 `validation`, 부록 B의 언 속성 문구(`"c"`, `"x"`, `p`쪽 관계)이고 모델이 전과 `toBe`다. `p.x`의 `definition` 변경은 성공한다. 같은 모델에서 `p`쪽 관계의 `rolenames: { x: … }`와 `clearRolenames: [x]`도 언 속성 문구로 거부된다. **셋째 경로**: 합성의 모델에 `e` → `d`(식별), `d` → `k`(비식별)를 더하면 `k.emp`의 출처가 셋이다(두 경로로 같은 뿌리에 닿는 속성에도 합쳐진다) |
| AC-08 | FR-04, FR-06, FR-11 | `core` 테스트 "바뀐 F03 명령" | 부록 C의 행마다 적힌 시작 모델과 명령으로. "전파" 행은 `ok: true`, `issues` 0개이고 적힌 결과다. `entity.delete` `tag`: `removed`가 `entities/tag.yaml`, `relationships/product_has_tag.yaml`, `relationships/product_tag_tag.yaml`, `written`이 `entities/product_tag.yaml`, `layouts/catalog.json`, `subject-areas/catalog.yaml`이고 `product_tag`의 PK가 `[prod_no]`다. `entity.delete` `customer`: 서브타입 파일과 관계 둘이 지워지고 엔터티 넷에서 `cust_no`가 없어진다. `entity.delete` `product_tag`: `product_has_tag`에 `resolvedBy`가 없다. `customer.cust_no`의 `set.name`: `written`이 엔터티 파일 다섯이다. "그대로 거부" 행은 `validation`이고 `issues`가 그 행의 F03 칸(F03 부록 D의 행은 그 표)과 `rule`, `file`, `path`, `message`까지 같다. "그대로 성공" 행은 `ok: true`이고 F03의 기대(F03 AC-05)와 같다. "거부" 행은 부록 B의 문구다. "성공, 오류 남음" 행은 `ok: true`이고 `issues`가 적힌 하나다 |
| AC-09 | FR-02, FR-08, FR-09 | `core` 테스트 "오류가 있는 모델" | 손으로 만든 모델에서(`p`는 속성 `id`, `c`는 속성 없음, 관계 `r`은 `p` → `c` 비식별). **PK 없는 부모**: 오류 없는 모델에서 `relationship.create`는 `validation`, `issues`가 `R04`, `relationships/r.yaml`, `""`, `"r": parent "p" has no primary key to migrate` 하나다. 뒤에 `key.create`(`p`, `primary`, `[id]`)를 둔 `batch`는 성공하고 `c`에 대상이 생긴다. **PK 둘**(`R03` 1개): 만들면 `validation`이고 PK 하나를 지우는 `key.delete`를 앞에 둔 `batch`는 성공한다. **없는 `parentKey`**: `R02`, `/parentKey`, `"r": parent "p" has no key "nope" to migrate`. **`inversion`인 `parentKey`**: `R04`, `/parentKey`, `"r": parentKey "ie" must be an alternate key of "p"` 하나로 거부된다. **대상 셋**(F03 AC-07 (다)의 모델): `resync: true`가 세 속성을 전과 `toBe`로 둔다. **대상 없음**(`R04` 1개): `set.verbPhrase`는 성공하고 `c`가 `toBe`이며 `R04`가 남는다. `resync: true`는 대상을 만들고 `issues`가 0개다. **이름이 다른 대상**(`R06` 1개): `resync: true`가 고친다. **없는 링크의 출처**(`R02` 1개): 그 엔터티로 다른 관계를 만들면 그 속성이 없어진다. **끝이 없는 관계**(`child: gone`, `R02`): `relationship.delete`가 성공한다. **겹친 ID**: ID `l`인 관계 둘(`q` → `c`, `p` → `c`)과 `l`의 출처 하나를 가진 모델에서 `relationship.update`·`relationship.delete`(`l`)와 `entity.delete`(`p`)가 `ambiguous-target`, `relationship "l" is not unique in the model`이고 모델이 전과 `toBe`다. 관계와 멤버가 같은 ID일 때도 같다. **(다)**: 논리 전용 엔터티 둘 사이의 다대다(`scope` 없음, `resolvedBy: missing`. `R08` 둘과 `R02` 하나)에서 `set.cardinality: { child: one-or-more }`만 준 `relationship.update`는 `validation`이고 `issues`가 그 파일의 `schema` 오류다(오류 수는 줄어든다). `cardinality: { parent: one }`이 적힌 다대다 `r`을 가진 모델(메모리에서는 `schema` 오류, 쓰면 읽힌다)에서 `unset: [cardinality]`와 `set: { parentKey: ak }`인 수정은 `validation`이다. 한 `batch`가 두 관계를 그렇게 만들면 문구가 경로 순으로 첫 파일의 것이고 `issues`에 두 파일의 것이 모두 있다. 정규형이 전에도 스키마를 어긴 관계는 `set.name`을 받는다. 예제의 항목 29개와 생성한 항목들(다섯 목록, 기본값과 빈 선택 키가 섞인 것)마다 정규형 객체를 스키마로 본 답이 써진 글을 `loadModel`이 받는지와 같다. **자식의 PK 수**: `p`(PK `[x]`)와 `c`(PK `[seq]`)에서 `c`에 둘째 `primary` 키를 만들고, `p` → `c` 식별을 만들고, 둘째 PK를 지우는 `batch`는 성공하고 `c.x`가 `c`의 PK에 든다. **쓸 수 없던 항목**: F03 AC-07 (바)의 바꿔치기 사례들이 그대로 통과한다((다)는 시작 상태에서 직렬화할 수 없던 항목을 보지 않는다). 벗긴 예제(`R09` 1개)에서 다른 관계를 만드는 명령과 F03 AC-13의 `order.pk` 묶음이 성공한다 |
| AC-10 | FR-01, FR-07 | `core` 테스트 "다대다와 서브타입", "ID와 경로" | **다대다**: 속성 없는 엔터티 `a`, `b`에서 만들면 두 엔터티가 전과 `toBe`이고 관계의 `file`이 `relationships/a_b.yaml`이다. `resolvedBy: nope`은 `validation`, `issues`가 `R02`, `relationships/a_b.yaml`, `/resolvedBy`, `unknown resolvedBy entity "nope"` 하나이고, 같은 `batch`의 뒤에서 `id: nope`인 엔터티를 만들면 성공한다. **서브타입**: `s`(속성 `id`, `kind_cd`, PK `[id]`)와 속성 없는 `m1`, `m2`, `m3`에서 `subtype.create`(`supertype: s`, `discriminator: kind_cd`, 멤버 `m1`(값 `A`), `m2`(값 `B`))는 `id`가 `s_type`, 멤버가 `s_m1`, `s_m2` 순이고 두 엔터티에 `id`와 PK `[id]`가 생기며, 저장한 파일의 키가 `id`, `supertype`, `discriminator`, `members`뿐이다. `subtype.addMember`(`m3`, `before: s_m2`)의 뒤 순서는 `s_m1`, `s_m3`, `s_m2`다. `subtype.updateMember`의 `discriminatorValue` 넣기와 지우기, `subtype.update`의 `completeness`·`exclusivity`와 없는 `discriminator`(`R02`로 `validation`)를 기대값과 비교한다. `subtype.delete`는 세 멤버 엔터티에서 `id`와 `keys`를 없앤다. 멤버의 엔터티가 슈퍼타입이면 `validation`(`R04`, `found 0`)이다. **ID**: 관계 `s_m1`이 이미 있으면 만든 멤버 ID가 `s_m1_2`이고 직접 준 `s_m1`은 `id-taken`이다. 첫 멤버는 ID 없이 `m1`, 둘째가 `id: s_m1`인 `subtype.create`는 첫 멤버가 `s_m1_2`다. 두 멤버가 같은 `id`를 주면 `id-taken`이다. 관계 ID `con`은 F03 부록 B의 이유 2, 이름 없는 둘째 `a` → `b` 관계는 `a_b_2`다. `listReservedFiles`가 네 폴더의 것을 돌려주고 `reservedFiles`에 `relationships/a_b.yaml`이 있으면 새 ID가 `a_b_2`다. 만든 모델을 저장하고 다시 읽으면 `issues` 0개이고 `serializeModel`의 결과가 같다 |
| AC-11 | FR-04, FR-10 | `core` 테스트 "고리와 일의 양" | **고리**: PC에서 `p` → `c` 식별이 있을 때 `c` → `p` 식별의 생성은 `validation`이고 `issues`가 모두 `R04`의 `found 0`이며 `editor.model`이 전과 `toBe`다. 비식별로만 이어진 `a` → `b` → `a`에서 `a`의 PK 속성 이름 변경은 성공한다. 서로가 서로에게서 이주됐다고 손으로 적은 두 속성(검증은 통과한다)에서 한쪽 관계의 `resync: true`는 던지지 않고 끝난다. 맞추기가 부를 때마다 그 엔터티의 PK에 새 속성 하나를 더하도록 바꿔치기한 테스트(자기 참조가 있는 엔터티)에서 명령은 부록 B의 끝나지 않는 이주 문구로 거부된다. **일의 양**(맞추기 단계가 센 일. n을 두 배로 하면 2.2배 이하이고 0이 아니다): 길이 n의 식별 사슬 끝까지 닿는 PK 속성 추가. 자식 n개로 퍼지는 추가. **부모에서 고치는 모임**: `p` → `b` 식별 링크 n개가 `b.x` 하나로 합쳐지고 `b`에서 `[x]`를 고른 링크 n개가 나가는 모델에서 `p.x`의 타입 변경. 속성 n개인 키 하나의 이주. **처음 걷는 사슬**: `p.x`가 길이 n의 식별 사슬로 `b.x`까지 오고 `c`가 `p.x`를 직접 이주해 가진 모델에서 `b` → `c` 비식별의 생성(`c`의 크기는 n과 상관없다. `c.x` 하나에 합쳐진다). 전파와 상관없는 엔터티와 관계 1000개를 더해도 색인 만들기를 뺀 일이 같다. 표시가 없는 명령(`set.verbPhrase`)은 맞추기를 한 번도 부르지 않는다. 길이 2000의 사슬에서 스택이 넘치지 않는다 |
| AC-12 | FR-10 | `core` 시간 테스트 `command/*.perf.test.ts` | 2장의 1001개 모델에서 루트 PK 속성의 이름을 두 값으로 번갈아 바꾸는 `attribute.update`를 준비 1회 뒤 5회 재서 가장 빠른 것이 3000 ms 미만이다. 구간 밖에서 매번 `ok: true`, `issues` 0개, 그리고 엔터티 1001개 모두에서 그 속성의 이름이 새 값임을 단언한다 |
| AC-13 | FR-11, FR-12 | `pnpm test`, 병합 기준 커밋과의 `git diff` | FR-11에 적은 F03 테스트가 새 결과를 단언하고 나머지 F03 테스트는 단언이 그대로다. `format/`, `packages/core/src/generated/`, `packages/core/src/validate/rules/`에 차이가 없다. F03 스펙과 `docs/format-v0.md`가 FR-11, FR-12대로 고쳐져 있다 |
| AC-14 | 전체 | `pnpm build && pnpm test && pnpm lint && pnpm validate:format` | 모두 성공이다. `packages/core/package.json`의 `dependencies`가 그대로다 |

## 7. 구현할 때 확인할 것

- 돌려 본 것은 2장의 둘뿐이다. 6장의 F04 결과와 부록 B·C의 "F04" 칸은 규칙의 코드를 읽고 쓴 것이다. 틀리면 같은 조건을 검사하도록 고친다(조건을 낮추지 않는다).
- 일의 양은 F03의 `noteWork`처럼 테스트가 바꿔치기해 세는 자리 하나로 잰다. 어디에 두고 무엇을 한 칸으로 셀지는 구현이 정하되, 세는 곳을 지우면 AC-11이 실패해야 한다(0이 아님). 색인을 단계마다 한 번만 만드는지는 계획에서 테스트로 정한다.
- FR-04의 "끝남" 안전판에 닿는 모델을 명령으로 만드는 길은 찾지 못했다. 그래서 AC-11은 맞추기를 바꿔치기해 본다.
- 부록 D는 이번 판의 규칙(PK 소속, `scope`, 쌍과 출처의 순서)으로 종이 위에서 다시 따라가 봤고 실행하지는 않았다: 24개 가운데 한 맞추기에서 새 쌍이 둘 이상 생기는 명령이 없고, 예제에 합쳐진 속성과 `scope`가 적힌 이주 속성이 없다.
- 스펙의 모순을 보면 구현을 멈추고 보고한다(결정 기록 D-00).

## 8. 알려진 한계

- **자리를 주지 못한다.** 이주된 속성은 끝에 붙고, 옮기는 명령을 더 보내야 한다(AC-05).
- **이주된 속성의 값은 자식에서 못 고친다.** 다르게 하려면 롤네임이고, 롤네임으로도 타입, 물리 타입, `nullable`, `scope`는 출처를 따른다. 선택 관계의 FK를 NOT NULL로 둘 수 없다.
- **이름이 같으면 롤네임이 필요하다.** 모든 테이블의 PK가 `id`인 모델에서는 관계마다 롤네임(`customer_id`)을 줘야 한다. 롤네임이 빠졌을 때의 거부는 검증기의 `R04` `found 0` 문구이고 이 기능은 그 문구를 바꾸지 않는다(규칙 변경이 없다). 화면(F11)이 그것을 롤네임 입력으로 바꿔 보여 주고, 가져오기(F07)는 롤네임을 함께 보낸다. 슈퍼타입의 PK 속성과 논리명이 같은 자기 속성을 가진 엔터티는 멤버가 될 수 없다. 둘 가운데 하나의 이름을 바꾼다.
- **합쳐진 속성은 스스로 갈리지 않고, 갈린 속성은 스스로 합쳐지지 않는다.** 가르는 길은 롤네임이다.
- **롤네임은 대상이 생길 때만 줄 수 있다.** 키를 바꿔 새 쌍에 롤네임이 필요해지면 같은 `batch`에서 키 변경 다음에 롤네임을 준다. 서브타입 멤버에는 그 길이 없다: 멤버가 받을 속성이 멤버 엔터티의 다른 속성과 이름이 같으면 그 변경은 `R04`로 거부되고, 먼저 위쪽에서 겹치는 쪽 원본에 다른 논리명의 롤네임을 준다(예: 같은 뿌리를 AK로 따로 이주하는 관계의 그 속성). `R04`의 문구가 링크와 부모 속성을 알려 준다.
- **PK를 통째로 없애는 것은 전파하지 않는다.** 링크가 고른 키를 지우거나 그 마지막 속성을 지우는 명령, 그 결과 자식의 PK가 없어져 손자의 링크가 끊기는 삭제는 거부된다. 관계를 먼저 지우거나 새 키를 만드는 명령과 묶는다.
- **자식 쪽에서는 FK를 못 지운다.** 이주된 속성의 `attribute.delete`와 식별 대상을 PK에서 빼는 것은 전처럼 거부된다.
- **키가 끝없이 자라는 이주**가 되는 모델은 명령이 거기에 닿을 때 거부된다(FR-04).
- **F03에서 고친 값은 되돌아간다.** F03이 이주된 속성에 넣게 해 준 값(예: `order.cust_no`의 바뀐 `physical.name`)은 그 엔터티가 처음 맞춰질 때 출처의 값으로 덮인다.
- **맞춰지는 엔터티는 통째로 맞춰진다.** 이미 어긋난 이주가 있는 엔터티로 관계를 만들면 얼지 않은 다른 이주 속성도 함께 바로잡히거나, 갈린 묶음이 있으면 그 명령이 거부된다.
- **F06이 내보낼 때 오류로 알릴 것**(F04는 막지 않는다): 물리 관계의 부모 키 속성이 논리 전용이라 참조할 컬럼이 없는 것. 한 테이블에 같은 컬럼명이 둘인 것(논리명이 다르고 물리명이 같은 두 속성, 물리명 없는 롤네임). `nullable: false`인 FK에 `set-null`. 부모 속성의 `scope`가 관계보다 좁은 것(맞추기는 링크의 `scope`만 본다). 다대다의 `resolvedBy`와 실제 연관 엔터티·관계가 맞지 않는 것.
- 이미 오류가 있는 모델에서는 F03 8장의 느슨함이 (나)에 그대로 있다. FR-08에 든 거부와 FR-09의 (다)는 오류 수와 상관없이 언제나 거부다.
- 멤버의 순서를 바꾸는 명령과 `subtype.create`가 만든 멤버 ID를 돌려주는 자리가 없다.
- 큰 전파는 손댄 엔터티의 직렬화가 비용의 대부분이다(2장). 자손이 수천인 키의 변경은 초 단위다.

## 부록 A. 명령

표기는 F03 부록 A와 같다. 찾는 순서는 F03처럼 적힌 필드 순서이고 필드마다 `not-found` 다음 `ambiguous-target`이다.

| `type` | 필드 |
| --- | --- |
| `relationship.create` | `kind`, `parent`, `child`, `id?`, `name?`, `definition?`, `verbPhrase?`(`parentToChild?`, `childToParent?`), `cardinality?`(`parent?`, `child?`, `count?`), `parentKey?`, `referentialIntegrity?`(여섯 키), `resolvedBy?`, `scope?`, `physical?`(`name?`), `ext?`, `rolenames?`(부모 속성 ID → `{ name, id?, physical?: { name? } }`) |
| `relationship.update` | `id`, `set?`(`kind`, `name`, `definition`, `verbPhrase`, `cardinality`, `parentKey`, `referentialIntegrity`, `resolvedBy`, `scope`, `physical`(`name`), `ext`), `unset?`(`name`, `definition`, `verbPhrase`, `cardinality`, `parentKey`, `referentialIntegrity`, `resolvedBy`, `scope`, `physical`, `physical.name`, `ext`), `clearRolenames?`(부모 속성 ID 1개 이상, 겹치지 않음), `rolenames?`(부모 속성 ID → `{ name, physical?: { name? } }`), `resync?`(`true`만) |
| `relationship.delete` | `id` |
| `subtype.create` | `supertype`, `members`(1개 이상: `entity`, `id?`, `discriminatorValue?`), `id?`, `discriminator?`, `completeness?`, `exclusivity?`, `definition?`, `scope?`, `ext?` |
| `subtype.update` | `id`, `set?`(`discriminator`, `completeness`, `exclusivity`, `definition`, `scope`, `ext`), `unset?`(같은 여섯) |
| `subtype.delete` | `id` |
| `subtype.addMember` | `subtype`, `entity`, `id?`, `discriminatorValue?`, `before?`(멤버 ID) |
| `subtype.updateMember` | `subtype`, `id`, `set?`(`discriminatorValue`), `unset?`(`discriminatorValue`), `resync?`(`true`만) |
| `subtype.removeMember` | `subtype`, `id` |

- **한 명령의 거부 순서**: 스키마 → 찾기(위 필드 순서. `relationship.update`와 `relationship.delete`는 `id`뿐이고, `subtype.create`는 `supertype` 다음에 멤버의 `entity`를 멤버 순서로, 멤버 명령은 `subtype`, `entity`, `before`, `id` 순) → 겹친 링크 ID(FR-01) → `id-taken`(묶음 ID, 직접 준 멤버 ID를 멤버 순서로) → 롤네임의 `not-found`·`ambiguous-target`(맵에 적힌 키 순서) → 맞추기 단계의 거부(롤네임 속성의 `id-taken`, 끝나지 않는 이주, 갈린 묶음, 언 속성의 확인 순) → 끝의 검증((가), (다), (나)).
- **한 명령 안의 적용 순서**: `unset` → `set` → 맞추기 단계(`clearRolenames`와 `rolenames`가 그 입력이고, 한 쌍에 둘 다 있으면 `rolenames`가 남는다). `rolenames`는 키가 ID 패턴인 맵이라 한 속성에 롤네임 둘을 줄 수 없다.

## 부록 B. 더하는 거부 문구

코드는 F03 부록 B의 여덟 그대로다. `<kind>`에 `relationship`과 `subtype`이 더해져 F03의 `id-taken` 문구 1~5가 쓰인다. `validation`의 문구는 모두 `The command would break the model: ` 뒤에 붙는다.

| `code` | 경우 | `message` |
| --- | --- | --- |
| `not-found` | 대상 | `relationship "<id>" does not exist`, `subtype "<id>" does not exist`, `member "<id>" does not exist in subtype "<s>"`. 엔터티는 F03의 문구다 |
| | 롤네임을 줄 속성이 고른 키에 없거나 링크를 맞출 수 없음 | `attribute "<a>" is not in the key that "<id>" migrates` |
| `ambiguous-target` | 대상 | `subtype "<id>" is not unique in the model`, `member "<id>" is not unique in subtype "<s>"` |
| | 겹친 링크 ID(관계끼리, 멤버끼리, 관계와 멤버). 연쇄에서 여럿이면 코드 단위 순으로 첫 ID | `relationship "<id>" is not unique in the model` |
| | 롤네임을 줄 쌍의 대상이 둘 이상 | `attribute "<a>" migrates through "<id>" to more than one attribute of entity "<c>"` |
| `id-taken` | 멤버 ID, 관계 ID가 링크의 이름 공간에 이미 있음 | `member id "<id>" is already used`, `relationship id "<id>" is already used` |
| | 롤네임 속성의 `id` | F03의 `attribute id "<id>" is already used in entity "<e>"` |
| `validation` | 갈린 묶음(FR-04). `issues`는 `[]`. 두 출처는 그 속성의 `migratedFrom` 순서로 값이 다른 첫 둘 | `attribute "<x>" of entity "<e>" would get different values from "<link1>" (<parent1>.<a1>) and "<link2>" (<parent2>.<a2>): give one of them a rolename` |
| | 언 속성이 따라가지 못함(FR-04). `issues`는 `[]`. `<link>`는 시작 상태에서 같았다가 달라진 출처의 링크, 롤네임의 경우(FR-05)는 그 명령의 링크 | `attribute "<x>" of entity "<e>" cannot follow "<link>" (<parent>.<a>) because another relationship it comes from is broken: repair or remove that relationship first` |
| | 끝나지 않는 이주(FR-04). `issues`는 `[]` | `the key of entity "<e>" would migrate into itself` |
| | 이주된 속성의 값 변경(FR-03). `issues`는 `[]` | `attribute "<a>" of entity "<e>" is migrated: change its parent attribute or give it a rolename` |
| | 써지면 읽히지 않는 항목(FR-09). `issues`는 걸린 파일들의 `schema` 오류 | `<첫 파일>: <그 파일의 첫 Issue의 message>` |
| | 롤네임이 필요한 쌍(자기 참조, 같은 이름) | F03 FR-04 (나)의 문구에 `R04`가 실린다. 예제에서 `id: c_c`인 `category` → `category` 비식별을 롤네임 없이 만들면 `relationships/c_c.yaml: "c_c": category.ctgr_no must migrate to exactly one attribute of "category" (found 0)`, `issues`는 그 `R04` 하나(`path`는 `""`) |

## 부록 C. 바뀌는 F03 명령

"F03" 칸은 2026-11-28에 빌드한 코어에 실행해 얻은 것이다(F03 부록 D에 있는 행은 그 표를 가리킨다). **합성**은 `p`(속성 `a`, `b`, `n`, PK `pk` `[a, b]`, `alternate` 키 `ak` `[n]`), 속성 없는 `c`, 비식별 관계 `r`(PK), `q`(`parentKey: ak`), 그 대상 `c.a`, `c.b`, `c.n`인 오류 없는 모델이다. **작은 모델**은 `p`(속성 `id`), 속성 없는 `c`, 비식별 관계 `r`(`p` → `c`)에서 행에 적은 것만 다르다. "F04" 칸의 **그대로 거부**는 F03 칸의 `issues`로 거부된다는 뜻이고 **그대로 성공**은 F03과 같은 결과로 성공한다는 뜻이다.

| 시작 | 명령 | F03 | F04 |
| --- | --- | --- | --- |
| 예제 | `entity.delete` `tag`, `customer`, `product_tag` | `R02`들로 거부(`tag`는 F03 부록 D) | **전파**. FR-06의 연쇄(AC-08) |
| 예제 | `attribute.update` `customer.cust_no`, `set.name: 고객ID` | `R06` 넷(F03 부록 D) | **전파**. 롤네임이 아닌 대상 넷이 바뀐다. 쓰는 파일은 부모까지 다섯 |
| 예제 | 같은 속성, `set.domain: code` | `R06` 넷: `entities/address.yaml` `/attributes/1`, `corporate_customer.yaml` `/attributes/0`, `order.yaml` `/attributes/1`, `personal_customer.yaml` `/attributes/0`, 문구 `attribute "cust_no": type differs from customer.cust_no` | **전파**. 넷의 `domain`이 `code`다 |
| 예제 | 같은 속성, `set.physical: { name: CUSTOMER_NO }` | 성공, 자식은 그대로 | **전파**. 대상 넷의 물리명이 바뀐다 |
| 예제 | `key.update` `order.pk`, `set.attributes: [ord_no, ord_dtm]` | `R04` `relationships/order_contains_item.yaml` `""` `"order_contains_item": order.ord_dtm must migrate to exactly one attribute of "order_item" (found 0)` | **전파**. `order_item`에 `ord_dtm`이 생겨 PK 끝에 든다 |
| 예제 | `key.update` `order.pk`, `set.attributes: [ord_dtm]` | `R04` 둘: `entities/order_item.yaml` `/attributes/0/migratedFrom/0/attribute` `attribute "ord_no": order.ord_no is not part of the key that "order_contains_item" migrates`, 위 행의 `found 0` | **전파**. `order_item.ord_no`가 지워지고 `ord_dtm`이 생겨 PK가 `[line_no, ord_dtm]`이다 |
| 예제 | `key.update` `order.pk`, `set.attributes: [nope]` | 셋: `R02` `entities/order.yaml` `/keys/0/attributes/0` `key "pk": unknown attribute "nope"`, 위 행의 첫 `R04`, `R04` `"order_contains_item": order.nope must migrate to exactly one attribute of "order_item" (found 0)` | 그대로 거부. 링크를 맞출 수 없어 `order_item`이 그대로다. 뒤에 `attribute.create`(`order`, `id: nope`)를 둔 `batch`는 전파된다 |
| 합성 | `attribute.delete` `p.b` | `R02` `entities/c.yaml` `/attributes/1/migratedFrom/0/attribute` `attribute "b": parent "p" has no attribute "b"` | **전파**. `c.b`가 지워진다 |
| 합성 | `key.update` `p.pk`, `set.attributes: [a]` | `R04` `entities/c.yaml` `/attributes/1/migratedFrom/0/attribute` `attribute "b": p.b is not part of the key that "r" migrates` | **전파**. `c.b`가 지워진다 |
| 예제 | `attribute.delete` `order.ord_no`(PK의 하나뿐인 속성) | `R02`, `R04`(F03 부록 D) | 그대로 거부 |
| 예제 | `key.delete` `order.pk` / `key.update` `order.pk`, `set.kind: alternate` | `R04` `relationships/order_contains_item.yaml` `""` `"order_contains_item": parent "order" has no primary key to migrate` | 그대로 거부. 같은 `batch`에서 PK를 다시 만들면 된다 |
| 합성 | `key.delete` `p.ak` | `R02` `relationships/q.yaml` `/parentKey` `"q": parent "p" has no key "ak" to migrate` | 그대로 거부 |
| 합성 | `key.update` `p.ak`, `set.kind: inversion` | `R04` `relationships/q.yaml` `/parentKey` `"q": parentKey "ak" must be an alternate key of "p"` | 그대로 거부 |
| 합성 | `attribute.delete` `p.n`(AK의 하나뿐인 속성) | `R02` 둘: `entities/c.yaml` `/attributes/2/migratedFrom/0/attribute` `attribute "n": parent "p" has no attribute "n"`, 위의 `/parentKey` `R02` | 그대로 거부 |
| 작은 모델, `p`에 키 없음(`R04` `has no primary key to migrate`) | `key.create` `p`, `primary`, `[id]` | 성공, `R04` `"r": p.id must migrate to exactly one attribute of "c" (found 0)`이 남는다 | **전파**. `c.id`가 생기고 오류가 0개다 |
| 작은 모델, `p`의 PK가 없는 속성 `nid`를 적음(`R02`, `R04`) | `attribute.create` `p`, `id: nid` | 성공, `R04` `"r": p.nid must migrate to exactly one attribute of "c" (found 0)`이 남는다 | **전파**. `c.nid`가 생기고 오류가 0개다 |
| 작은 모델, `p`의 PK `[id]`, `c`가 없음(`R02` `unknown child entity "c"`) | `entity.create` `id: c` | 성공, `R04` `"r": p.id must migrate to exactly one attribute of "c" (found 0)`이 남는다 | **전파**. 새 `c`에 `id`가 생기고 오류가 0개다 |
| 작은 모델, `p`가 없음(`R02` `unknown parent entity "p"`) | `entity.create` `id: p` | 성공, `R04` `"r": parent "p" has no primary key to migrate`가 남는다 | 성공, 오류 남음: 같은 `R04` 하나(새 부모에 PK가 없어 맞출 수 없다) |
| 예제 | `attribute.delete` `order.cust_no`(이주된 속성) | `R04` `found 0`(F03 부록 D) | 그대로 거부. 관계를 지운다 |
| 예제 | `attribute.update` `order.cust_no`, `set.name: X` / `set.domain: code` | `R06` `entities/order.yaml` `/attributes/1/name` `…name differs from customer.cust_no but rolenamed is not set` / `/attributes/1` `…type differs from customer.cust_no` | **거부**(부록 B의 이주된 속성 문구) |
| 예제 | `attribute.update` `order.cust_no`, `set.nullable: true` / `set.physical: { name: CUSTOMER_NO }` | 성공 | **거부**(같은 문구). `set.definition`과 `attribute.move`는 그대로 성공 |
| 예제 | `key.update` `order_item.pk`, `set.attributes: [line_no]` / `key.delete` `order_item.pk` | `R05` `relationships/order_contains_item.yaml` `""` `"order_contains_item": order_item.ord_no must be part of the child's primary key` | 그대로 거부 |
| 예제 | `attribute.delete` `customer.cust_type_cd`(서브타입의 `discriminator`) | `R02` `subtypes/customer_type.yaml` `/discriminator` `supertype "customer" has no attribute "cust_type_cd"` | 그대로 거부. `subtype.update`로 먼저 지운다 |
| 예제 | F03 부록 D의 나머지 다섯 행(`R11`, `R03`, `R08`, 도메인 `R02`, `R12`) | 거부 | 그대로 거부 |
| 예제 | `subjectArea.removeEntities` `sales`, `[order]` / `subjectArea.delete` `sales` | 성공. 남는 배치의 `edges`는 그대로다(F03 AC-05) | 그대로 성공 |

## 부록 D. 예제를 다시 만드는 명령 24개

시작은 벗긴 예제다. 1~12는 ID를 직접 준 생성 명령이고, 적지 않은 필드는 그 ID의 예제 파일에 있는 값 전부다(관계와 서브타입 파일에 `name`이 없어 ID가 이름에서 나오지 않는다).

1. `relationship.create` `category_classifies_product`
2. `relationship.create` `category_has_subcategory`, `rolenames: { ctgr_no: { name: 상위카테고리번호, physical: { name: PARENT_CTGR_NO } } }`
3. `relationship.create` `customer_has_address`
4. `relationship.create` `customer_places_order`
5. `relationship.create` `order_ships_to`, `rolenames: { addr_no: { name: 배송주소번호, physical: { name: SHIP_ADDR_NO } } }`
6. `relationship.create` `order_bills_to`, `rolenames: { addr_no: { name: 청구주소번호, physical: { name: BILL_ADDR_NO } } }`(`R09`가 여기서 없어진다)
7. `relationship.create` `order_contains_item`
8. `relationship.create` `product_ordered_as_item`
9. `relationship.create` `product_tag_product`
10. `relationship.create` `product_tag_tag`(9 다음이라 PK가 `[prod_no, tag_no]`다)
11. `relationship.create` `product_has_tag`
12. `subtype.create` `customer_type`, 멤버 `{ id: customer_is_personal, entity: personal_customer, discriminatorValue: P }`, `{ id: customer_is_corporate, entity: corporate_customer, discriminatorValue: C }` 순
13. `attribute.move` `address.cust_no`, `before: zip_cd`
14. `attribute.move` `order.cust_no`, `before: ord_dtm`
15. `attribute.move` `order.ship_addr_no`, `before: ord_dtm`
16. `attribute.move` `order.bill_addr_no`, `before: ord_dtm`
17. `attribute.move` `order_item.ord_no`, `before: line_no`
18. `attribute.move` `order_item.prod_no`, `before: qty`
19. `attribute.move` `product.ctgr_no`, `before: price`
20. `attribute.move` `personal_customer.cust_no`, `before: birth_dt`
21. `attribute.move` `corporate_customer.cust_no`, `before: biz_reg_no`
22. `key.update` `order_item.pk`, `set.attributes: [ord_no, line_no]`
23. `key.update` `order.ie_ord_dtm`, `set.attributes: [cust_no, ord_dtm]`
24. `key.move` `corporate_customer.pk`, `before: ak_biz_reg_no`
