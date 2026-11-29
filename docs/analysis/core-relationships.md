# F04 `core-relationships` 분석 보고서

**분석일**: 2026-11-28
**대상**: 관계·서브타입 명령 9종, 키 이주(`migratedFrom`)와 전파(엔터티 단위 맞추기와 고정점 단계), 바뀌는 F03 명령, 받는 규칙의 (다) 조건 (브랜치 `feature/core-relationships`)
**스펙**: [docs/specs/core-relationships.md](../specs/core-relationships.md) FR-01~FR-12, AC-01~AC-14, 부록 A~D. 결정 기록 [docs/decisions/core-relationships.md](../decisions/core-relationships.md) D-00~D-04. F03 스펙 FR-04·FR-06·FR-07·FR-10·8장·부록 A·B·D, F03 계획 7장
**환경**: Node 22.23.3, WSL2. 측정은 이 세션에서 `pnpm --filter @erdmaker/core build`로 새로 만든 `packages/core/dist`로 했다(`bae799e` 위, 작업 트리는 `spikes/`만 추적 밖).

표기: **[확인: 방법]** 이 세션에서 실행하거나 파일을 읽어 확인함. **[미확인]** 확인하지 못함. 구현 중에 실행해서 확인해야 한다.
실험 스크립트는 `/tmp/claude-1000/-home-pc-workspace-erdmaker/b8f44d43-ccc8-4fde-9628-61167fb5c8ee/scratchpad/f04-analysis/` 아래에 있다(저장소 밖, 재부팅하면 사라질 수 있다): `engine.mjs`(FR-02~FR-05를 모델 전체에 대해 순진하게 옮긴 참조 구현. 분석용), `example.mjs`(벗긴 예제에서 부록 D 1~12를 참조 구현으로, 13~24를 F03 편집기로 돌려 파일 29개를 비교), `gen.mjs`(엔터티 1001개 모델 셋: 2장의 나무, 식별 사슬, 1000갈래), `perf.mjs`(시간), `canon.mjs`(정규형과 다시 읽은 글의 비교).

## 0. 요약

1. **스펙의 이주 규칙은 예제를 그대로 만든다.** 벗긴 예제(정확히 `R09` 하나)에서 부록 D 1~12를 FR-03·FR-04 규칙의 참조 구현으로 실행하면 이주 속성 12개가 예제의 속성과 깊이 같고(ID, 이름, `term`, `domain`, `nullable`, `physical.name`, `rolenamed`, 출처 순서), PK 소속도 같다(식별·서브타입 대상만 PK에 든다). 이어서 F03 편집기로 13~24를 실행하면 `serializeModel`의 파일 29개가 예제와 **바이트까지 같고** 오류가 0개다. 오류 수는 6번 전까지 1, 그 뒤 0이다(AC-05와 같다). 맞추기는 13번(엔터티마다 한 번, 서브타입 명령에서 둘)이다. 다른 점 0개. [확인: `example.mjs`]
2. **(다) 조건을 "직렬화한 글을 다시 읽어" 보면 시간 관문을 넘는다.** 엔터티 1001개(속성 15개)를 `parseYaml(serializeItem(…))` 뒤 스키마로 보면 2.25~2.28 s다. 시작과 끝 항목 둘이면 약 4.5 s가 더해진다. `canonical()`의 결과를 평범한 데이터로 바꿔 같은 Ajv 검사기에 넣으면 36.5~41.1 ms이고, 그 데이터는 다시 읽은 데이터와 3003/3003개(생성 모델 셋), 29/29개(예제 27개 + 까다로운 값 둘)에서 깊이 같다. **(다)는 글이 아니라 정규형(`Canon`)으로 본다.** FR-09·FR-10의 "직렬화한 글을 쓴다"는 고쳐 적기를 권한다. [확인: `perf.mjs`, `canon.mjs`]
3. **3000 ms 관문은 이 컴퓨터에서 약 2배 여유다.** 1001개 모델에서 손댄 엔터티 1001개의 끝 비교(전후 `serializeItem` 둘)와 `validateModel`만으로 1.30~1.34 s다(F03 묶음으로 1000개를 고친 실측 1.32~1.35 s와 같다). 여기에 정규형 스키마 확인(약 80 ms)과 맞추기를 더해 **약 1.5 s**로 어림한다. CI가 2배 느리면 경계에 닿는다. 비용의 거의 전부는 F03의 끝 비교 직렬화이고, 이를 줄이려면 `writable.test.ts`의 `serializeItem` 호출 단언(240~270행)을 바꿔야 한다(FR-11이 막는다). [확인: `perf.mjs`]
4. **"시작 상태"(하위 명령이 시작할 때의 모델)는 지금 작업 상태에 없다.** `Working.start`(`working.ts` 203행)는 `execute` 전체의 시작이다. 단일 명령에서는 이것이 곧 시작 상태지만, 묶음의 둘째 하위 명령부터는 작업 상태가 가진 항목을 제자리에서 고치므로(`own`, `ownMember`: `working.ts` 508~520, 352~361행) 그 시점의 모습이 남지 않는다. 하위 명령마다 모델 사본을 뜨면 F03 묶음 일의 수 테스트(`batch.test.ts`의 `Δ500 ≤ 500·c`)를 깬다. **필요한 사실만 작은 사전 이미지 기록으로 든다**: 그 하위 명령에서 처음 바뀌거나 지워진 관계·서브타입 항목의 사본, 처음 바뀌거나 지워진 속성의 FR-03 표 필드 참조, 모델의 속성 수·링크 수 계수(4.4).
5. **FR-11의 "고칠 F03 테스트" 목록이 모자란다.** 적힌 다섯 곳은 맞지만 다음이 빠졌다: `policy.test.ts` 290~292행 `appendix D has its ten rows`(10 → 8), `schemas.test.ts`의 동기화 테스트 몸통(307~345행. `members`, `rolenames`, `resync`, `clearRolenames`가 지금 가지 셋 어디에도 맞지 않는다)과 옮겨 적은 자리 고정 목록(419~451행), 그리고 새 모듈을 `source-guard.test.ts`의 `UNGUARDED`(49~57행)에 넣기로 하면 그 표. F03 스펙에도 FR-11이 꼽지 않은 자리가 넷 있다(4장 표 41행, FR-04 127행 "처리가 스스로 거부하는 것은 넷뿐", FR-05 141~147행과 FR-06 151행의 "엔터티와 주제영역", FR-07 178행 "edges는 건드리지 않는다"). [확인: 파일 읽기]
6. **스펙 안의 모순 하나**: FR-04는 단계가 "ID가 코드 단위 순으로 가장 앞선 것"을 꺼낸다고 하고, FR-10은 "위쪽부터 꺼내는 순서(단계가 시작할 때 링크를 따라 잰 깊이)"가 마름모를 줄인다고 한다. 둘은 다른 순서다. 결과(새 속성의 자리, 맞추기 횟수)가 순서에 달려 있으므로 하나로 정해야 한다. FR-04를 따르고 FR-10의 문장을 고치기를 권한다(5장 S1).
7. **뿌리 걷기의 "이미 지난 속성에 다시 닿으면 뿌리가 없다"를 전역 방문 집합으로 읽으면 틀린다.** 단일화된 속성(출처 둘이 같은 뿌리로 가는 마름모)은 같은 뿌리를 두 번 지나므로 뿌리가 없어지고, 그 속성에 셋째 경로를 합치는 명령이 `R04`로 거부된다. "지금 걷는 경로 위의 속성"(고리)으로 읽고, 끝난 속성은 기억한 뿌리를 돌려줘야 한다. 기억의 무효화도 "그 단계가 고친 속성의 것"만으로는 아래쪽 속성의 기억이 낡는다(5장 S2, S3).
8. **작업 상태의 복사 함수가 관계·서브타입·배치 엣지를 위해 넓어져야 한다.** `copyData`는 배치의 `nodes`만 새로 만들고(`working.ts` 88~92행) `edges`는 시작 모델의 객체를 나눠 가진다. 관계·서브타입은 얕은 사본뿐이라(93~94행) 서브타입의 `members` 배열도 시작 모델 것이다. 엣지 빼기와 멤버 넣고 빼기를 제자리에서 하면 처음 모델이 바뀐다. F03 카운트를 흔들지 않도록 엣지는 빼는 도우미가 처음 쓸 때만 복사한다(2.2).
9. **처리의 거부 코드에 `validation`이 없다.** `find.ts` 6행 `Refusal.code`가 `not-found | ambiguous-target | id-taken`뿐이다. FR-03(이주된 속성의 값 변경)과 FR-04(갈림, 언 속성, 끝나지 않는 이주)는 처리와 단계에서 `validation`(`issues: []`)을 낸다. 편집기의 `refuse(done.code, done.message, at)`(`editor.ts` 216행)는 `issues`의 기본값이 `[]`라 그대로 쓸 수 있다. 묶음 안에서는 `index`와 `commands[<i>]: ` 접두가 붙는다(부록 B가 명시하지 않는다. 5장 S9).
10. **소유 필드 일곱 가운데 검증기가 보는 것은 둘(`name`, `domain`·`type`)뿐이다.** `term`, `physical.name`, `physical.types`, `nullable`, `scope`는 스펙만의 소유다. 그래서 (가) F03에서 `order.cust_no`의 `physical.name`을 바꿔 저장한 모델은 오류가 없지만, F04에서 그 엔터티가 맞춰지는 순간 값이 원본으로 돌아간다. (나) 단일화된 속성의 원본들이 물리명만 다르면 검증은 통과하는데 그 엔터티에 닿는 명령은 갈림 문구로 거부된다. FR-08 표의 "(`R06`)"는 이 경우를 덮지 못한다(4.3).

## 1. 관련 코드 탐색 결과

### 1.1 기존 파일

| 파일 | 지금 내용 | 이 기능과의 관계 |
| --- | --- | --- |
| `command/editor.ts` | `run`(185~257행): 하위 명령마다 `checkCommand` → `handlerOf(type)(sub, working)` → 끝에 `endModel` → `validateModel` → (가) `unwritable`(230~237행) → (나) 오류 수(239~248행) → 커밋 | 하위 명령마다 처리 뒤 맞추기 단계를 돌린다. (가)와 (나) 사이에 (다)를 넣는다 |
| `command/changes.ts` | `endList`(54~94행): 작업 상태가 가진 항목만 전후로 `serializeItem`(26~32행)하고 글이 같으면 시작 항목으로 되돌린다. `endModel`(104~137행), 오류 키, `reuseIssues` | (다)의 판정 자리. 이미 손댄 항목과 그 시작 항목을 한 번씩 직렬화하므로, 성공한 것에만 정규형 스키마 확인을 더한다 |
| `command/working.ts` | `Working`: 목록 쓰기 시 복사, 구멍 남기기, ID 색인(`positions`는 `'entities' | 'subjectAreas'`만, 227행), 멤버 색인, `copyData`(71~96행), `ownMember`(352~361행), `removeFromKeys`(368~406행), 경로 키 계수, 접미사 기억 | 링크 색인(부모별·자식별·ID별), 관계·서브타입 목록 도우미, 엣지 빼기, PK 넣고 빼기, 속성 만들기·고치기·지우기, 사전 이미지 기록, 계수를 더한다. `source-guard.test.ts`가 보지 않는 유일한 목록 작업 자리다 |
| `command/work.ts` | `WorkKind = 'copy' | 'scan' | 'index-build'`, `noteWork` 빈 함수 | 단계 전용 종류를 더한다(예: `'reconcile'`, `'root'`). AC-11의 "맞추기 단계가 센 일"은 이 종류만 센다(3.1) |
| `command/find.ts` | `Refusal`(4~8행), `findEntity`·`findSubjectArea`·`findMember`(속성·키) | `findRelationship`, `findSubtype`, `findSubtypeMember`(이름이 겹치지 않게), 코드에 `validation` |
| `command/registry.ts` | 16종 `HANDLERS`(47~88행) | 9종을 더한다. 처리는 모듈을 거쳐 부른다(바꿔치기용) |
| `command/handlers/*.ts` | `entity`, `attribute`, `key`, `subject-area`, 공통 `members`(찾기, ID, `updateMember`), `update`(`applyUpdate`) | 새 `relationship.ts`, `subtype.ts`. 기존 처리에 표시 호출, `attribute.update`의 FR-03 거부, `entity.delete`의 FR-06 연쇄 |
| `command/ids.ts` | `IdSpace`(22~40행: `entity`, `subject area`, `attribute`·`key`), `idBase`(81~94행), `taken`(101~106행), `idProblem`(139~150행: `files`가 없으면 이유 1만), `chooseId` | 종류 `relationship`(파일 있음), `subtype`(파일 있음), `member`(파일 없음 → 이유 1만). 재료 셋. 문구 `<kind> id "<id>" is already used`가 그대로 맞다 |
| `command/paths.ts` | `NewItemFolder = 'entities' | 'subject-areas'`(8행), `newItemFile`, `fileSpace`, `listReservedFiles`(287~299행, 292행에 두 폴더) | 폴더 둘을 더한다. `listReservedFiles`는 네 폴더를 나열하고 정렬한다 |
| `command/schemas.ts`, `types.ts`, `check.ts` | 17종 스키마(손으로 쓴 TS, 깊이 얼림), 타입, 종류별 지연 컴파일 | 9종 스키마와 타입. `check.ts`는 그대로 |
| `command/model-shape.ts`, `write-changes.ts` | 다섯 목록(`SAVED_LISTS`에 관계·서브타입이 이미 있다), 새 경로의 부모 폴더 나열은 경로에서 일반적으로 구한다 | 바꿀 것 없음. `relationships/`, `subtypes/`의 새 파일과 지우기도 같은 길이다 [확인: 코드 읽기] |
| `validate/rules/links.ts` | 링크 하나의 `R02`(12~27행), `R08`(29~41행), `parentKey`의 `R02`·`R04`(44~63행), PK 없음(64~72행), `found n`(78~87행), `R05` 둘(88~112행) | 맞추기가 만들 모양의 정의. 바꾸지 않는다(FR-12, AC-13) |
| `validate/rules/entities.ts` | 속성의 `R08`(169~176행), 출처마다 `R02`(221~230, 251~257행), 자식 아님·다대다 `R04`(231~247행), `R06` 타입(260~271행)·이름(272~279행), 키 밖 `R04`(280~288행), `R07`(290~297행) | 4.3 |
| `validate/rules/context.ts` | `primaryKey`는 첫 PK(88~95행), `migratedKey`(98~102행), `targets`가 한 속성 안의 같은 쌍을 한 번 센다(118~141행) | FR-02의 "맞출 수 있음"은 이보다 엄하다(PK가 둘이면 맞출 수 없음). 대상 찾기는 `targets`와 같은 세기 |
| `validate/rules/index.ts` | `addLinks`(251~299행): 관계 다음 멤버, 이미 있는 ID의 멤버는 `R01` 하고 링크로 넣지 않는다 | 링크 ID는 관계와 멤버가 한 이름 공간 |
| `validate/index.ts`, `validate/schema.ts` | `validateModel`은 항목마다 **메모리 데이터**에 `itemIssues`(80~91행). `validatorIssues(file, validate, data)`(26~63행)가 Ajv 오류를 F02 꼴 `Issue`로 | (다)는 정규형을 `schemaValidator(name)`으로 본다. 오류 꼴이 필요하면 `validatorIssues`를 그대로 쓴다 |
| `model/canonical.ts` | `canonical(file, data, root)`(112~201행): 스키마 순서, 기본값 빼기(175~177행), 기본값만 들어 비게 된 선택 객체 빼기(185~194행). 결과는 `Canon` 나무 | (다)의 "정규형"이 이것이다. `Canon` → 평범한 데이터 변환 하나만 더하면 된다 |
| `model/serialize-item.ts` | `checkItemData`, `itemText`(144~163행, 안에서 `canonical`), `serializeItem`(172~179행) | 그대로 둔다(테스트가 `serializeItem` 호출을 센다) |
| `model/types.ts` | `RelationshipData`(147~173행), `SubtypeData`(176~190행), `LayoutData.edges?`(223~229행), `AttributeData.migratedFrom?`·`rolenamed?`(113~114행) | 그대로 |
| `testing/*` | `example.ts`, `editing.ts`(`exampleModel`, `handModel`, `entityItem`), `commands.ts`(표본 17종, 570행), `wide-model.ts`, `timing.ts`, `recording-fs.ts` | 표본 9종, 벗긴 예제, 손으로 만든 모델 도우미(관계·서브타입 항목), 1001개 모델 생성기 셋 |
| `format/v0/schema/relationship.schema.json` | `cardinality`의 `if/then/else`(`child: exactly` ↔ `count`), 최상위 `allOf`(식별이면 `cardinality.parent: one`, 다대다면 `cardinality`·`parentKey`·`referentialIntegrity`·`physical`이 `false`, 아니면 `resolvedBy`가 `false`). 기본값 `cardinality.parent: one`, `child: zero-or-more` | 명령 스키마가 옮겨 적을 규칙. 다대다의 `cardinality: { parent: one }`은 메모리에서는 `schema` 오류 둘(`/cardinality boolean schema is false`, `/ must match "then" schema`)이고 정규형에서는 0개다 [확인: `canon.mjs`] |
| `format/v0/schema/subtype.schema.json` | `members` `minItems: 1`, 멤버 `id`·`entity`·`discriminatorValue`(글·수·불리언), `completeness`·`exclusivity` 기본값 | 마지막 멤버를 빼면 묶음을 지운다(FR-06) |
| `format/v0/schema/entity.schema.json` | 속성 `migratedFrom` `minItems: 1`, `rolenamed` 기본값 `false`, `nullable` 기본값 `true`, `keys`에 `minItems` 없음 | 출처가 모두 떼어진 속성은 지워야 한다(빈 목록은 스키마 오류). `keys: []`는 받는다 |

### 1.2 명령 하나의 흐름 (F04 뒤)

```
execute(command)
  readCommand → (batch면 하위 명령마다 checkCommand)
  working = new Working(editor.model, places)
  하위 명령마다:
    working.beginSubCommand()            ← 새: 사전 이미지 기록을 비우고 계수를 찍는다
    handler(sub, working)                 찾기 → 겹친 링크 ID → id-taken → 롤네임 조건 → 자기 항목 고치기
       └─ working.mark…(엔터티 ID)        ← 새: FR-04의 표시
    runPhase(working, marks, rolenames)   ← 새: 고정점. reconcile(E)를 ID 순으로, 끝에 갈림·언 속성 확인
       └─ 거부면 refuse('validation', …, index)
  endModel(working)                       끝의 비교 + 손댄 항목의 정규형 스키마 판정(새)
  validateModel(model)
  (가) unwritable → (다) unreadable(새) → (나) 오류 수
  커밋(이력 한 칸)
```

- 맞추기와 표시는 작업 상태의 도우미만 거친다. 맞추기 자체는 "엔터티 E와 들어오는 링크들의 지금 모습 + 시작 사실 + 롤네임 → 바꿀 것" 순수 함수로 두고, 바꿀 것이 없으면 E를 소유하지 않는다(소유하면 끝 비교에서 직렬화가 둘 늘고 F03 호출 수 단언이 흔들린다).

### 1.3 재사용할 것

| 대상 | 위치 | 쓰는 곳 |
| --- | --- | --- |
| `findEntity`, `findMember`, `only` | `find.ts` 16~62행 | 관계·서브타입 찾기와 문구 꼴 |
| `applyUpdate` | `handlers/update.ts` | `relationship.update`, `subtype.update`, `subtype.updateMember`의 `set`/`unset`(`physical` 키 단위, 나머지 통째) |
| `memberId`, `chooseId`, `idProblem`, `idBase` | `handlers/members.ts`, `ids.ts` | 관계·서브타입·멤버·롤네임 속성의 ID. 롤네임 속성은 `memberSpace(entity, 'attributes')`의 속성 규칙 그대로 |
| `removeFromKeys`, `dropEmptyKeys`, `insertMember`, `removeMember`, `ownMember` | `working.ts` | 맞추기의 속성 지우기(F03 `attribute.delete` 연쇄와 같은 동작), 속성 끝에 붙이기, 값 고치기 |
| `removeAreaNodes`의 꼴 | `working.ts` 438~453행 | 엣지 빼기: ID마다 배치마다 `Object.hasOwn` 한 번(FR-10 "지운 링크 수 × 배치 수") |
| `canonical`, `rootSchema`, `schemaValidator`, `validatorIssues` | `model/canonical.ts` 112행, `schema/resolve.ts` 53행, `schema/ajv.ts` 348행, `validate/schema.ts` 26행 | (다)의 정규형 스키마 확인 |
| `slugify`, `fitId` | `slug.ts` | 재료 `<parent>_<child>`, `<supertype>_<entity>`, `<supertype>_type`, 롤네임 이름 |
| `compareCodeUnits` | `compare.ts` | 링크 ID 순, 엔터티 ID 순, 문구의 "코드 단위 순" |
| `expectLinearTime`, `bestTime` | `testing/timing.ts` | AC-12는 `bestTime`(준비 1 + 5회 최솟값) |

외부 의존성은 더하지 않는다(AC-14).

## 2. 영향 범위

### 2.1 만들 파일 (제안하는 배치)

```
packages/core/src/command/
  sync/
    links.ts         링크 보기: 관계와 멤버를 한 꼴(id, parent, child, 식별 여부, 다대다, 선택 관계, scope, parentKey)로.
                     맞출 수 있음(FR-02 1~4)과 고른 키. 읽기만 한다
    roots.ts         뿌리(FR-05): 명시적 스택, "경로 위"의 고리 판정, 단계마다의 기억과 무효화, noteWork('root')
    reconcile.ts     맞추기(E) 순수 함수(FR-03 1~7): 입력 스냅숏 → 바꿀 것(지울 속성, 고칠 값, 새 속성, 출처, PK 넣고 빼기)
                     또는 갈린 대상 표시. 모듈을 따로 둬 AC-11이 바꿔치기한다
    phase.ts         고정점(FR-04): ID 순 우선순위 큐, 엔터티별 횟수와 끝남 한도, 바꿀 것 적용(working 도우미),
                     키가 바뀌면 나가는 링크의 자식 넣기, 끝의 갈림·언 속성 확인과 부록 B 문구
    marks.ts         처리들이 부르는 표시 도우미: 링크의 자식, 나가는 링크의 자식 모두, PK 수가 둘 이상 → 하나 이하
    start.ts         하위 명령의 시작 사실을 묻는 창구(링크가 있었는지와 종류, 속성의 표 필드 값, 계수). 기록은 working.ts에
    values.ts        FR-03 표 필드 여섯의 같음(5장 S5)과 사본 만들기
  handlers/
    relationship.ts  relationship.create / update / delete
    subtype.ts       subtype.create / update / delete / addMember / updateMember / removeMember
    links.ts         둘이 함께 쓰는 것: 겹친 링크 ID 검사(FR-01), 롤네임 조건(FR-05), 엣지 빼기 호출, 링크 ID 만들기
packages/core/src/model/
  canonical-data.ts  canonicalData(file, data, schema): canonical()의 결과를 평범한 JSON 데이터로(Object.defineProperty로 키를 만든다)
packages/core/src/testing/
  stripped-example.ts  벗긴 예제(스펙 6장)
  link-models.ts       2장의 1001개 나무, 길이 n의 식별 사슬, n갈래, 마름모, AC-11의 모임 모델
  (commands.ts에 표본 9종)
테스트(이름은 AC의 describe 그대로)
  command/migration.test.ts        "이주 규칙" (AC-02)
  command/propagation.test.ts      "전파와 실행 취소" (AC-03)
  command/relationship-delete.test.ts "관계 삭제" (AC-04)
  command/recreate.test.ts         "예제 다시 만들기" (AC-05)
  command/kinds.test.ts            "전환과 롤네임" (AC-06)
  command/unification.test.ts      "단일화" (AC-07)
  command/f03-changes.test.ts      "바뀐 F03 명령" (AC-08, 부록 C 행마다)
  command/broken-links.test.ts     "오류가 있는 모델" (AC-09)
  command/m2m-subtype.test.ts      "다대다와 서브타입", "ID와 경로" (AC-10)
  command/sync-work.test.ts        "고리와 일의 양" (AC-11)
  command/sync/reconcile.test.ts   맞추기 순수 함수의 표 테스트(FR-03 1~7, FR-08 표)
  command/sync/roots.test.ts       뿌리 걷기(마름모, 고리, 길이 2000, 기억)
  command/sync.perf.test.ts        AC-12 (command/*.perf.test.ts 꼴)
```

- `reconcile.ts`를 따로 두는 이유: AC-11의 "맞추기가 부를 때마다 PK에 새 속성 하나를 더하도록 바꿔치기"는 `vi.mock('./sync/reconcile.js', …)`로 한다. 단계와 한 파일이면 닿지 않는다(F03의 처리·레지스트리 분리와 같은 이유).
- 링크 색인은 `working.ts` 안에 둔다. FR-10이 "그 뒤의 수정은 `working.ts`의 도우미가 색인과 함께 한다"고 하고, 목록을 훑는 코드를 둘 수 있는 곳이 거기뿐이다(3.1).
- `sync/*.ts`와 `handlers/*.ts`는 `source-guard.test.ts`가 자동으로 본다(새 파일은 `UNGUARDED`에 적기 전까지 검사된다. 49~57행).

### 2.2 고칠 파일

| 파일 | 변경 | 위험 |
| --- | --- | --- |
| `command/work.ts` | `WorkKind`에 단계 전용 종류(`'reconcile'`, `'root'`, 필요하면 `'mark'`) | 낮음. F03 테스트는 종류별 하한과 전체 합의 선형성만 본다. 다만 F03 명령(관계 없는 모델)에서 새 종류를 세면 `batch.test.ts`의 `Δ500 ≤ 500·c`(c = 4, 6) 여유를 먹는다. 관계가 없으면 아무것도 세지 않게 한다 |
| `command/working.ts` | (1) `copyData`: `relationships`는 데이터(지금과 같다), `subtypes`는 `members` 배열까지, `layouts`는 그대로 두고 엣지는 빼는 도우미가 처음 쓸 때 `edges`를 복사. (2) `positions`를 `relationships`·`subtypes`에도. (3) 링크 색인(ID별, 부모별, 자식별)을 처음 물을 때 한 번 만들고 관계 append/remove, 멤버 넣기/빼기, `entity.delete` 연쇄에서 이어 고친다. (4) 링크 이름 공간(관계 + 멤버, 접미사 기억 하나), 서브타입 이름 공간, 파일 공간 `relationships`·`subtypes`. (5) 맞추기용: 속성 끝에 붙이기, 표 필드 바꾸기(값은 사본), 출처 목록 바꾸기, PK에 넣기(없으면 `pk` 키를 끝에), PK에서 빼기(빈 PK 지우기). (6) `beginSubCommand()`와 사전 이미지 기록(4.4), 속성 수·링크 수 계수. (7) `removeEdges(ids)` | **높음**. 처음 모델을 고치지 않는다는 보장(F03 단계 5 리뷰의 경고 자리)이 여기서 깨지기 쉽다. 깊이 얼린 예제로 9종 표본과 섞인 묶음을 돌리는 테스트(F03 `batch.test.ts`·`handlers.test.ts`의 꼴)를 새 종류에도 둔다 |
| `command/changes.ts` | `endList`가 `written`이 성공한 손댄 항목마다 정규형 스키마 판정을 하고, 시작 항목은 직렬화가 성공했을 때만 판정한다. `endModel`이 `unreadable`(걸린 파일 목록)을 돌려준다 | 중. `serializeItem` 호출 수는 그대로여야 한다(`writable.test.ts` 240~270행, `batch.test.ts` 437·506행) |
| `command/editor.ts` | 하위 명령마다 `beginSubCommand` → 처리 → 단계. (가) 뒤 (다): 걸린 파일을 코드 단위 순으로, `issues`는 `found`에서 그 파일들의 `schema` 오류(파일 순), 문구 `The command would break the model: <첫 파일>: <그 파일 첫 Issue의 message>` | 중 |
| `command/find.ts` | `Refusal.code`에 `'validation'`. 관계·서브타입·서브타입 멤버 찾기와 부록 B 문구 | 낮음 |
| `command/ids.ts` | `IdSpace`에 `relationship`(파일), `subtype`(파일), `member`(파일 없음). `IdSource`에 셋의 재료(`physical.name` → `name` → `<parent>_<child>`, `<supertype>_<entity>`, `<supertype>_type`) | 낮음. `taken`과 `idProblem`은 종류 이름만 쓰므로 문구가 부록 B와 그대로 맞다 |
| `command/paths.ts` | `NewItemFolder`에 `relationships`, `subtypes`. `listReservedFiles`의 폴더 넷 | 낮음 |
| `command/schemas.ts`, `types.ts`, `registry.ts` | 9종 | 중(동기화 테스트가 커진다, 3.2) |
| `command/handlers/entity.ts` | `entity.create`: 자신과 그 ID를 `parent`로 적은 링크의 자식 표시. `entity.update`: `scope`가 바뀌면 자신. `entity.delete`: 겹친 링크 ID 검사(먼저), 끝인 관계 지우기(엣지 포함), 슈퍼타입인 서브타입 지우기, 멤버 빼기(마지막이면 묶음 지우기), `resolvedBy` 지우기, 남는 자식 표시 | 중 |
| `command/handlers/attribute.ts`·`members.ts` | `attribute.update`: `migratedFrom`이 있는 속성의 소유 필드를 실제로 바꾸면 `validation`(부록 B). 키에 적힌 속성의 생김·없어짐·표 필드 변경이면 나가는 링크의 자식 표시. `attribute.create`·`delete`도 | 중. 공통 `updateMember`는 키에도 쓰이므로 속성 쪽에서만 판정한다 |
| `command/handlers/key.ts` | 키의 생김·없어짐·`kind`·`attributes` 변경이면 나가는 링크의 자식. PK 수가 둘 이상 → 하나 이하이면 자신도 | 낮음 |
| `testing/commands.ts` | 표본 9종(`items` 포함) | 중(`hostile.test.ts`, `serializable.test.ts`, `undo-roundtrip.test.ts`, `handlers.test.ts`가 함께 쓴다) |
| `docs/specs/core-commands.md`, `docs/format-v0.md`, `CLAUDE.md` | FR-11, FR-12. 5장의 빠진 자리까지 | 낮음 |

바꾸지 않는 것: `format/`, `packages/core/src/generated/`, `packages/core/src/validate/rules/`(AC-13), `model/serialize-item.ts`, `packages/core/package.json`의 `dependencies`(AC-14), `spikes/`.

### 2.3 바뀌는 F03 테스트 (FR-11과 대조)

| FR-11의 항목 | 파일과 행 | 판정 |
| --- | --- | --- |
| 부록 D의 `entity.delete` `tag`와 `customer.cust_no` 이름 변경 | `policy.test.ts` 16~37행, 131~152행(`APPENDIX_D`) | 맞다. 다른 여덟 행은 F04에서도 같은 `issues`로 거부된다(부록 C와 대조했다: `key.create` PK 셋째는 `order_item`이 표시되지만 링크를 맞출 수 없어 언다, `entity.update` `scope: logical`은 `order`를 맞추지만 대상의 `scope` 키가 이미 없다) |
| (빠짐) 행 수 | `policy.test.ts` 290~292행 `appendix D has its ten rows`가 `toBe(10)` | **고쳐야 한다**(8) |
| `an end with more errors is a validation refusal without an index` | `batch.test.ts` 164~178행(171행 `entity.delete` `tag`) | 맞다. `key.delete` `order.pk`로 |
| `a migrated attribute takes changes the relationships do not see, and moves` | `cascade.test.ts` 163~186행(172~176행 `nullable`, 178~182행 `physical.name`) | 맞다 |
| 17종을 세는 곳 | `schemas.test.ts` 14행 `APPENDIX_A`, 231행, 474행. `handlers.test.ts` 67~71행. `undo-roundtrip.test.ts` 41행. `testing/commands.ts` 570행 | 맞다 |
| (빠짐) 동기화 테스트 | `schemas.test.ts` 143~161행 `formatPosition`(관계·서브타입 자리가 없다), 164~174행 `TRANSCRIBED`, 307~345행(배열은 ID 목록이어야 하고 `minItems`는 `attributes`와 두 영역 명령만: `members`는 객체 배열, `clearRolenames`는 `minItems: 1`, `rolenames`·`resync`는 형식에 자리가 없다), 419~451행(옮겨 적은 자리 18개를 고정) | **고쳐야 한다**. FR-01이 "동기화 테스트에 더한다"고는 했지만 FR-11 목록에 없다 |
| `paths.test.ts`의 `listReservedFiles` | 431~450행(`list` 2번과 호출 목록), 452~469행(호출 목록), 471~491행(흉내 어댑터가 `entities`가 아닌 모든 폴더에 `z.yaml`) | 맞다. 셋 모두 |
| (선택) 방지선 | `source-guard.test.ts` 49~57행 `UNGUARDED` | 맞추기를 방지선 밖에 두기로 하면 고쳐야 한다. 권하지 않는다(3.1) |

단언을 바꾸지 않고 통과해야 하는 것 가운데 부담이 있는 것: `writable.test.ts` 240~270행(편집기가 `b`, `b`, `c`, `c`를 직렬화. 끝 비교의 직렬화 방식을 바꾸지 못한다), `batch.test.ts`의 일의 수 셋(세 크기에서 `index-build` 호출 수가 같아야 한다. 링크 색인은 `execute`마다 한 번만 만든다), `cascade-work.test.ts`(`|Δ500 − 2·Δ250| ≤ 2`), `random.test.ts`(예제에서 `entity.delete`가 이제 받아들여져 연쇄가 커진다. 20초 제한 안).

### 2.4 순서 제약

| # | 제약 | 근거 |
| --- | --- | --- |
| C1 | 작업 상태의 복사 함수 확장과 사전 이미지 기록은 F03 테스트가 바뀌지 않고 통과하는 커밋으로 먼저 | 뒤 단계가 모두 그 위에 선다 |
| C2 | 링크 보기와 뿌리 걷기가 맞추기보다 먼저 | 맞추기의 2·4·5단계가 쓴다 |
| C3 | 단계(phase)는 관계 처리보다 먼저 F03 편집기에 붙인다(표시가 없으면 아무것도 하지 않는다) | F03 테스트로 "표시 없음 = 0 일"을 확인할 수 있다 |
| C4 | (다)는 `relationship.update`가 생긴 뒤에야 AC-09의 사례로 시험된다 | 다대다의 `cardinality` 사례 |
| C5 | AC-05(예제 다시 만들기)는 9종과 바뀐 F03 명령이 모두 있어야 한다 | 부록 D 13~24는 F03 명령이다 |
| C6 | `spikes/` 기준선은 첫 명령으로 | F03 계획 단계 0과 같다 |

## 3. 아키텍처 분석과 따를 규칙

### 3.1 F03에서 이어지는 규칙

| 규칙 | 근거 | 새 코드에 |
| --- | --- | --- |
| 목록과 색인의 수정은 `working.ts` 도우미만 | `source-guard.test.ts` 27~36행 `FORBIDDEN`: `.slice/.filter/.find/.map/.some/.includes/.sort/.join/.keys…(`, `Array.from`, `Object.values/entries/keys`, `structuredClone`, 따옴표 이름의 대괄호 접근, `...` | `sync/*.ts`, `handlers/*.ts`는 펼치기(`{...x}`)와 `.sort(`도 표시가 필요하다. 링크 ID 순 정렬, 속성 사본, 쌍 맵은 `working.ts`의 도우미로 두거나, 한 엔터티·한 명령 크기임을 적은 `// work-ok: <이유>`로. 방지선 밖에 두는 것(UNGUARDED)은 F03 테스트 변경이라 피한다 |
| 일은 `noteWork`로 센다 | `work.ts`, F03 계획 단계 5·6 | 단계 전용 종류로: 맞추기 한 번에 (E의 속성 수 + 출처 수 + 키에 적힌 속성 수 + 들어오는 고른 키 속성 수), 뿌리 사슬 한 칸에 1. AC-11의 "1000개를 더해도 같다"는 이 종류만 세야 성립한다(F03의 `endList`는 목록 길이만큼 `scan`과 `index-build`를 센다: `changes.ts` 60·63행) |
| 세는 곳을 지우면 실패한다 | F03 계획 "마지막 리뷰 대응" 3 | AC-11 테스트마다 종류별 하한(0이 아님)을 먼저 둔다 |
| 던지지 않는다 | `editor.ts` `guard`(159~169행), 처리 예외는 `internal` | 단계가 던지면 그 하위 명령의 `internal`(`index` 포함). 고리·끝없음은 거부로, 예외가 아니다 |
| 재귀하지 않는다 | F02·F03의 명시적 스택 | 뿌리 걷기와 고정점은 스택과 큐. AC-11 "길이 2000의 사슬" |
| 사용자 글을 키로 쓰는 곳은 `Map`/`Set` | F02 D-11 | `rolenames`의 키(속성 ID)는 `Map`으로 옮긴다. 사본 객체는 `Object.defineProperty` |
| 문구는 글자 그대로 테스트 | F03 `rules.test.ts`, 부록 B | 부록 B의 새 문구 다섯과 부록 C의 `Issue` 전부를 `toEqual` |
| 변이로 증명한다 | F03 계획 단계마다 "깨뜨려 확인한 것" | 계획에 변이 목록을 미리 적는다: 쌍 순서를 링크 ID 역순, 언 속성을 맞춤, 시작 상태 대신 `execute` 시작, 합치기의 `R05` 확인 빼기, 뿌리 기억을 버리지 않음, 큐를 삽입 순서로, 끝남 한도 `+1` 빼기, (다)를 메모리 데이터로, 엣지 복사 빼기 |
| 리뷰는 별도 작업 폴더에서, 다음 단계 구현과 겹쳐서 | D-00 | 단계마다 `git worktree`로 리뷰본을 떼어 Codex에 범위를 좁혀 보낸다. 이전 리뷰 파일을 읽히지 않는다 |
| 찾기와 우선순위 | F03 FR-07, `handlers/members.ts` | 적힌 필드 순, 필드마다 `not-found` 다음 `ambiguous-target`. F04 부록 A: 찾기 → 겹친 링크 ID → `id-taken` → 롤네임 → 단계 → 끝의 검증. `attribute.update`의 FR-03 거부는 찾기 바로 뒤 |
| 단일 명령도 묶음의 길 | F03 분석 E8 | 단계도 하위 명령마다 같은 함수 |

### 3.2 명령 스키마 (17 → 26종)

- 관계의 `kind`, `name`, `definition`, `verbPhrase`, `cardinality`(안의 `if/then/else`까지), `referentialIntegrity`, `physical`, 서브타입의 `discriminator`, `completeness`, `exclusivity`, `definition`, 멤버의 `discriminatorValue`는 형식에서 옮겨 적고 `schemaAt`과 `toEqual`로 묶는다. `id`, `parent`, `child`, `parentKey`, `resolvedBy`, `supertype`, `entity`, `subtype`, `before`는 공통 `id`의 `$ref`, `scope`·`ext`도 `$ref`다.
- 형식에 자리가 없는 것: `rolenames`(키가 ID 패턴인 맵. `propertyNames: { $ref: id }`. `prepareSchema`가 `propertyNames`를 펼친다: `schema/ajv.ts` 34~45행. 값의 `name`·`physical.name`은 **엔터티 스키마의 속성 자리**에서 옮긴다), `clearRolenames`(ID 목록, `minItems: 1`), `resync`(`const: true`), `members`(객체 배열, `minItems: 1`).
- 최상위 조건부(`relationship.create`의 식별 → `cardinality.parent: one`, 다대다 → 다섯이 없음, 그 밖 → `resolvedBy` 없음)는 형식의 `allOf`에 `rolenames`가 더해진 것이라 `toEqual`로 묶을 수 없다. 동기화 테스트는 "형식 `allOf`의 각 조건이 명령 `allOf`의 같은 조건에 들어 있다"를 본다. `relationship.update`의 `set.kind` 조건은 `set`에 같은 꼴을 둔다.
- 동기화 테스트의 고칠 곳은 2.3 표. `formatPosition`에 `relationship`·`subtype`·멤버 자리, 배열 분기에 `members`·`clearRolenames`, 새 분기 `rolenames`·`resync`, 고정 목록에 새 자리(대략 `relationship.cardinality/definition/kind/name/physical/referentialIntegrity/verbPhrase`, `subtype.completeness/definition/discriminatorValue/exclusivity`, 롤네임의 `name`·`physical`).

### 3.3 공통 관심사

| 관심사 | 방식 |
| --- | --- |
| 파일 접근 | 바뀌지 않는다. `listReservedFiles`만 폴더 넷 |
| 오류 처리 | 거부 코드는 여덟 그대로. 처리·단계의 `validation`은 `issues: []` |
| 검증 | 끝에 `validateModel` 한 번(F03 그대로) + 손댄 항목의 정규형 스키마(새). 단계의 거부 넷은 검증기 밖의 판정 |
| 캐시 | 링크 색인, 뿌리 기억(단계마다), 사전 이미지(하위 명령마다). 모두 `execute` 안에서 만들고 버린다(F03 단계 5 정한 것 7) |

### 3.4 컴포넌트 사이의 계약

| 보내는 쪽 → 받는 쪽 | 계약 |
| --- | --- |
| 처리 → 단계 | `working.mark(entityId)`(또는 `marks.ts`의 도우미)와 롤네임 맵(`linkId → Map<부모 속성 ID, { name, id?, physical? }>`), `clearRolenames` 집합 |
| 단계 → 맞추기 | `reconcile(input): Patch | Diverged`. 입력: E의 데이터, 들어오는 링크(맞출 수 있는지, 고른 키, 부모 속성), 시작 사실(속성별 "식별 출처가 있었는가"), 롤네임, 뿌리 함수. 출력은 데이터를 고치지 않는다 |
| 단계 → 작업 상태 | 패치를 도우미로 적용. 적용 뒤 "키나 키에 적힌 속성이 바뀌었는가" |
| 편집기 → 끝 비교 | `endModel(working) → { model, unwritable, unreadable }` |

## 4. 위험과 확인 결과

### 4.1 스펙의 주장과 코드 대조

| # | 스펙의 주장 | 코드에서 본 것 | 판정 |
| --- | --- | --- | --- |
| V1 | 2장 (1): 이주 12건이 FR-03 규칙으로 예제와 깊이 같다, 자리만 규칙 밖 | 참조 구현으로 12건 모두 같고 PK 소속도 같다. 13~24 뒤 29개 파일이 바이트까지 같다 | 맞다 [확인: `example.mjs`, 4.2] |
| V2 | 2장 관찰: 1001개에서 `validateModel` 57 ms, `serializeModel` 482 ms | 66.0~69.9 / 633.6~669.1 ms(이 생성기는 모든 속성에 `physical.name`이 있어 글이 크다) | 같은 크기다 [확인: `perf.mjs`] |
| V3 | 2장 관찰: 전파는 손댄 항목의 직렬화가 대부분, 약 1초 | 끝 비교 + `validateModel` 1.30~1.34 s, F03 묶음 실측 1.32~1.35 s | 조금 크다. 4.6 |
| V4 | FR-09·FR-10: (다)는 "`serializeItem`이 쓰는 글을 다시 읽은 데이터", "직렬화한 글을 쓴다" | 다시 읽기는 1001개에 2.25 s. 정규형(`canonical`)은 같은 데이터를 37~41 ms에 | **글로 하면 관문을 넘는다.** 정규형으로 하고 문장을 고친다 [확인: `perf.mjs`, `canon.mjs`] |
| V5 | FR-04 "ID 순으로 꺼낸다" / FR-10 "위쪽부터(깊이)" | 둘은 다른 순서다 | **모순** (S1) |
| V6 | FR-05 뿌리: "이미 지난 속성에 다시 닿으면 뿌리가 없다" | 출처 둘이 같은 뿌리로 가는 단일화 속성을 전역 방문 집합으로 걸으면 뿌리가 없다 | **해석이 필요하다** (S2) |
| V7 | FR-10: 뿌리는 "그 단계가 고친 속성의 것은 버린다" | 출처가 바뀐 속성 X를 지나는 아래쪽 속성 Y의 기억이 남는다 | **낡은 기억** (S3) |
| V8 | FR-03 "시작 상태" | `Working.start`는 `execute` 시작(`working.ts` 203행). 묶음 안에서는 제자리 고치기(508~520, 352~361행)로 사라진다 | 사전 이미지가 필요하다 (4.4) |
| V9 | FR-06 `relationship.delete`가 모든 배치의 `edges`에서 뺀다 | `copyData`가 배치의 `nodes`만 복사(`working.ts` 88~92행). `edges`는 시작 모델 객체 | 복사 도우미가 필요하다 |
| V10 | FR-07 서브타입 멤버 넣기·빼기 | `copyData`의 기본은 얕은 사본(93~94행). `members`는 시작 모델 배열 | 복사 함수가 필요하다 |
| V11 | FR-03·FR-04의 처리·단계 `validation` | `find.ts` 6행에 `validation`이 없다. `editor.ts` 216행은 `issues` 기본값 `[]` | 코드 한 곳만 넓힌다 |
| V12 | FR-01 멤버는 이유 1만, 관계·서브타입은 2~5 | `idProblem`은 `'files' in space`일 때만 2~5(`ids.ts` 139~150행). Windows 이름도 그 안 | 공간 종류만 더하면 맞다 |
| V13 | FR-01 문구 `member id "<id>" is already used`, `relationship id "<id>" is already used` | `taken`이 `${space.kind} id "${id}" is already used`(`ids.ts` 104~106행) | 종류 이름 `member`, `relationship`, `subtype`이면 글자 그대로다 |
| V14 | FR-01 `listReservedFiles` 네 폴더 | `paths.ts` 292행 두 폴더. 어댑터의 `list`는 없는 폴더에 `[]`(`fs/adapter.ts` 17행, Node `fs.ts` 344행) | 폴더만 더하면 된다. 서브타입 폴더가 없는 모델도 된다 |
| V15 | FR-11 고칠 테스트 목록 | 2.3 | **빠진 것 셋** |
| V16 | FR-11 고칠 F03 스펙 자리 | F03 스펙 41행(4장 표 "참조된 것의 삭제"), 127행("처리가 스스로 거부하는 것은 넷뿐"), 141~147·151행(이유 2~5와 새 경로가 "엔터티와 주제영역"), 178행("배치의 edges는 건드리지 않는다… F03은 관계를 지우지 않으므로") | **빠진 것 넷** |
| V17 | FR-08 표 "단일화된 속성의 원본들이 서로 다르다(`R06`)" | `R06`은 이름(롤네임 아닐 때)과 타입만 본다(`entities.ts` 260~279행). 물리명·`term`·물리 타입만 다르면 오류가 없는데 갈림으로 거부된다 | 표의 괄호가 좁다 (4.3) |
| V18 | FR-12 "형식과 규칙의 변경은 없다" | 스펙의 모든 사례를 지금 규칙으로 설명할 수 있다(부록 C를 행마다 따라감) | 맞다 |
| V19 | 부록 C "합성" `key.update p.ak` `inversion` → 그대로 거부 | `parentKey`의 키는 있고 종류만 다르다 → 맞출 수 있다(FR-08 표 둘째 행) → `c`가 표시돼 맞춰지지만 바뀌는 것이 없다 → `R04 /parentKey` 하나가 새 오류 | 맞다 |
| V20 | 부록 C `attribute.update customer.cust_no` → 쓰는 파일 다섯 | 대상 넷 가운데 `order.cust_no`는 `ie_ord_dtm`에 적혀 있어 `order_item`까지 표시되지만 바뀌지 않는다. 쓰는 것은 다섯 | 맞다(맞추기 횟수는 다섯) |
| V21 | AC-05 오류 수 "6번 전까지 1, 그 뒤 0" | 참조 구현 실행: 1, 1, 1, 1, 1, 0, 0, … | 맞다 [확인: `example.mjs`] |
| V22 | AC-02 롤네임 `상위` → `sangwi`, AC-06 `상위X` → `sangwix` | 부록 C(F03) 로마자: ㅅ`s`+ㅏ`a`+ㅇ`ng`, ㅇ`-`+ㅟ`wi`. 라틴 글자 사이에 구분자가 없다 | 맞다 |

### 4.2 예제 다시 만들기 (위험 (a))

참조 구현(`engine.mjs`)은 스펙의 규칙을 모델 전체를 훑는 순진한 꼴로 옮겼다: 맞출 수 있음(FR-02), 언 속성 (가)~(다), 바라는 쌍(링크 ID 순, 키 자리 순), 있는 대상과 떼기, 롤네임(3단계), 새 쌍(자기 참조 제외, 뿌리·이름 합치기, 같은 이름이면 만들지 않음), PK(식별 출처 → 넣기, 시작 상태의 식별 출처를 잃으면 빼기), 값(표), 새 대상의 ID(부모 속성 ID, 겹치면 `_2`, 롤네임은 준 `id` 또는 물리명·이름의 슬러그), 고정점(ID 순, 키나 키 속성이 바뀌면 나가는 자식).

| 확인한 것 | 결과 |
| --- | --- |
| 벗긴 예제의 `validateModel` | `R09`, `layouts/sales.json`, `/edges/order_bills_to`, `edge for unknown relationship "order_bills_to"` 하나 |
| 벗긴 뒤 `keys: []`로 남는 엔터티 | `personal_customer`, `product_tag`(PK의 속성이 모두 이주 속성이었다). 스펙은 "빈 키를 지운 것"이라고만 한다. 끝의 바이트는 어느 쪽이든 같다(5장 S12) |
| 1~12 각각의 맞추기 | 그 자식 하나씩. 12번(서브타입)은 `corporate_customer`, `personal_customer` 순(ID 순). 11번(다대다)은 `tag`를 맞추지만 바뀌지 않는다. 한 맞추기에서 새 쌍이 둘 이상인 명령은 없다(스펙 7장과 같다) |
| 이주 속성 12개 | 모두 예제와 깊이 같다: `address.cust_no`, `category.parent_ctgr_no`(롤네임, `nullable` 없음: 선택 관계), `corporate_customer.cust_no`, `order.cust_no`, `order.ship_addr_no`(롤네임, `nullable: false`), `order.bill_addr_no`(롤네임, 선택 관계라 `nullable` 없음), `order_item.ord_no`, `order_item.prod_no`, `personal_customer.cust_no`, `product.ctgr_no`, `product_tag.prod_no`, `product_tag.tag_no`(`product_tag`의 `scope`가 `physical`이라 링크의 `scope: physical`이 속성에 적히지 않는다) |
| PK 소속 | 식별·멤버 대상만 PK: `order_item.ord_no`, `product_tag.prod_no`·`tag_no`, 두 멤버의 `cust_no`. 같다 |
| 옮기기 전의 자리 | `address [addr_no, zip_cd, addr, cust_no]`, `order [ord_no, ord_dtm, total_amt, created_at, cust_no, ship_addr_no, bill_addr_no]`, `order_item [line_no, qty, unit_price, ord_no, prod_no]`(PK `[line_no, ord_no]`), `product [prod_no, prod_nm, price, spec, ctgr_no]`, `personal_customer [birth_dt, cust_no]`, `corporate_customer [biz_reg_no, cust_no]`(키 `[ak_biz_reg_no, pk]`), `category`·`product_tag`·`tag`는 이미 예제 순서. 부록 D 13~24가 정확히 이것을 바로잡는다 |
| 13~24(F03 편집기) 뒤 `serializeModel` | 29개 파일 모두 바이트까지 같다. 오류 0개 |

다른 점은 없다. 참조 구현은 합치기의 값 같음과 끝의 `R05` 확인을 넣지 않았다(예제가 닿지 않는다). 뿌리 걷기는 전역 방문 집합이라 S2의 결함이 있다(예제에서는 닿지 않는다).

### 4.3 소유 필드와 검증 규칙 (위험 (b))

| 필드 | 스펙(FR-03 6) | 검증기 | 판정 |
| --- | --- | --- | --- |
| `name` | 롤네임이 아니면 원본의 것, 롤네임이면 자기 것 | `R06` 이름: 롤네임이 아니면 같아야 한다(`entities.ts` 272~279행) | 같다 |
| `term` | 롤네임이 아니면 원본의 것 | 보지 않는다(없는 용어의 `R02`만, 160~167행) | 스펙만의 소유 |
| `domain`·`type` | 원본의 것(선택까지), 둘 다 없으면 둘 다 지운다 | `R06` 타입: `domain:<id>`, 스칼라 필드를 코드 단위 순으로 이은 `type:…`, `none`을 비교(260~271행, `read.ts` 162~180행). 객체의 키 순서를 가리지 않는다 | 같다. 다만 "같음"의 정의가 다를 수 있다(S5) |
| `physical.name` | 롤네임이 아니면 원본의 것 | 보지 않는다 | 스펙만 |
| `physical.types` | 원본의 것 | 보지 않는다 | 스펙만 |
| `nullable` | 링크로 계산 | 보지 않는다 | 스펙만 |
| `scope` | 출처 링크의 `scope`로 계산, E의 `scope`가 없거나 `both`일 때만 적는다 | `R08`: 속성 `scope ?? E의 scope`가 E 안(169~176행), 링크의 `scope`가 양 끝 안(`links.ts` 29~41행) | 스펙의 규칙은 `R08`을 만들지 않는다 |
| 출처 목록 | 바라는 쌍만, 쌍 순서 | `R04`(자식 아님, 다대다, 키 밖, `found n`), `R02`(없는 링크, 없는 부모 속성) | 같다. `targets`는 한 속성 안의 같은 쌍을 한 번 센다(`context.ts` 123~127행). 한 속성이 같은 출처를 두 번 적은 경우는 스펙에 없다(S10) |
| PK 소속 | 식별 출처가 있으면 PK | `R05` 둘(`links.ts` 88~112행): 식별·멤버 대상은 PK에, 비식별 대상이 PK 전부이면 안 된다 | 같다. 합치기의 끝 PK 확인이 둘째 `R05`를 막는다 |
| `rolenamed` | 롤네임 주기·지우기 | `R07` 자기 참조(290~297행), `R06` 이름 면제 | 같다 |

결과 둘. (1) F03에서 받아들여 저장한 값(`order.cust_no`의 `nullable: true`, `physical.name: CUSTOMER_NO`. F03 `cascade.test.ts` 163~186행이 성공을 단언한다)은 오류가 아니지만, F04에서 그 엔터티가 맞춰지는 순간(부모 PK 변경, `resync`, 그 엔터티로 다른 관계 생성) 소리 없이 원본으로 돌아간다. D-02의 "잃는 것"이 뜻한 바이지만 8장 알려진 한계에 "F03에서 고친 이주 속성의 값은 다음 맞추기에서 되돌아간다"를 적기를 권한다. (2) 단일화된 속성의 원본이 물리명·`term`·물리 타입만 다르면 검증은 통과하지만 그 엔터티가 맞춰지는 명령은 갈림으로 거부된다. FR-08 표의 "(`R06`)"를 "(`R06`, 또는 검증이 보지 않는 필드)"로 넓히기를 권한다.

### 4.4 시작 상태 (위험 (c))

**지금 있는 것**: `working.start`(`execute`를 시작할 때의 모델, 얼어 있는 `ReadonlyModel`)와 `this.current.issues`. 단일 명령에서는 이것이 FR-03의 시작 상태다. 묶음의 둘째 하위 명령부터는 작업 상태가 앞 하위 명령에서 소유한 항목을 제자리에서 고치므로 그 하위 명령이 시작할 때의 모습이 어디에도 없다.

**스냅숏의 값**: 하위 명령마다 목록 여섯을 떠서 소유 항목을 깊이 복사하면 하위 명령마다 O(목록 길이 + 소유 항목 크기)다. 엔터티 1000개 모델의 1000개 묶음이면 목록 칸만 약 200만, 같은 엔터티를 거듭 고치면 n × 항목 크기가 한 번 더. F03의 묶음 일의 수 테스트(`batch.test.ts`의 `Δ500 ≤ 500·c`, c = 4·6)가 세는 곳에서 하면 실패하고, 세지 않으면 방지선의 뜻을 어긴다.

**필요한 사실만 든다.** 단계가 시작 상태에서 묻는 것은 셋뿐이다.

| 묻는 것 | 쓰는 곳 | 싸게 얻는 법 |
| --- | --- | --- |
| 대상 X가 시작 상태에서 식별 링크의 출처를 가졌는가 | FR-03 5(PK에서 빼기) | X의 시작 출처: 처리는 이주 속성의 출처를 바꾸지 못하므로(스키마가 `migratedFrom`을 받지 않는다) **그 단계에서 E를 처음 맞출 때의 출처**가 시작 출처다. 링크가 있었는지와 종류: 이 하위 명령에서 처음 바뀌거나 지워진 관계·서브타입 항목의 사본(작다. 관계·서브타입 처리에서만 생긴다), 이 하위 명령에서 만든 링크는 "없었다" |
| 언 속성의 출처 원본이 시작 상태에서 같았는가 | FR-04 언 속성의 확인 | 언 속성 X 자신은 바뀌지 않는다(맞추기가 건드리지 않고 처리는 FR-03으로 거부). 원본 속성의 시작 값만 있으면 된다: 이 하위 명령에서 처음 바뀌거나 지워진 속성마다 표 필드 여섯의 참조(값 객체는 통째로 바뀌고 제자리에서 고쳐지지 않는다: `applyUpdate`가 `type`과 `physical`을 새 객체로 넣는다, `update.ts` 44~53행). 이 하위 명령에서 만든 속성은 "없었다" |
| 시작 상태의 속성 수 + 링크 수 | FR-04 끝남 한도 | 작업 상태가 계수를 든다(처음 물을 때 O(모델) 한 번, 그 뒤 도우미가 ±). `beginSubCommand`가 그 값을 찍는다. 한도는 한 엔터티를 두 번째로 맞출 때부터만 필요하므로 대부분의 명령은 계수를 만들지도 않는다 |

기록은 쓰기마다 O(1)이고 `noteWork`를 따로 부르지 않는다(이미 세는 쓰기 하나에 붙는다). F03 명령만 있는 묶음에서는 관계·서브타입 기록이 생기지 않는다.

### 4.5 (다)의 정규형 스키마 확인 (위험 (d))

| 1001개(속성 15개) | 나무 | 사슬 | 1000갈래 |
| --- | --- | --- | --- |
| `serializeItem` | 612.0 ms | 636.2 ms | 634.9 ms |
| `canonical`만 | 16.6 | 16.8 | 16.1 |
| `canonical` → 평범한 데이터 → Ajv | 41.1 | 37.3 | 36.5 |
| 글을 `parseYaml` → Ajv | 2277.2 | 2252.1 | 2263.0 |
| 메모리 데이터 → Ajv | 4.6 | 4.0 | 4.2 |

- 정규형을 글 없이 만들 수 있다: `canonical(file, data, rootSchema(schema))`(F02가 직렬화에 쓰는 바로 그 단계)의 `Canon`을 `map → 객체`, `list → 배열`로 바꾼다. 다시 읽은 데이터와 3003/3003개, 예제 27개와 까다로운 값(`yes`, `NO`, `-0`, `1:30`, `=`, `ext`의 `__proto__` 키, 기본값 `nullable: true`·`rolenamed: false`·`scope: both`) 항목, 다대다 `cardinality: { parent: one }`에서 깊이 같았다(`-0`도 `Object.is`). [확인: `canon.mjs`, `perf.mjs`]
- 손댄 항목 하나에 약 0.04 ms(엔터티). 시작 항목까지 1001개 × 2 ≈ 80 ms.
- `canonical`은 JSON 데이터만 받는다(순환이 있으면 안 된다: `canonical.ts` 106행 주석). `serializeItem`이 성공한 뒤에만 부른다. 그러면 (가)가 먼저라는 판단 순서와도 맞다.
- **더 싸게**(선택): 이 형식에서는 기본값을 빼거나 기본값만 남은 선택 객체를 빼서 스키마 오류가 생기는 자리가 없다(기본값을 가진 필수 키가 없고, `if` 조건이 기본값 키에 걸리지 않는다: `cardinality`의 `if`는 `child: exactly`이고 기본값은 `zero-or-more`). 그러면 "메모리 데이터에 `schema` 오류가 없는 파일은 정규형도 통과한다"이고, `validateModel`이 이미 낸 `found`(편집기 227행)와 `editor.issues`에서 그 파일의 `schema` 오류가 없으면 확인을 건너뛸 수 있다. 성질 테스트(무작위 항목)로 이 단조성을 묶어야 하므로 기본은 언제나 확인하는 쪽을 권한다.
- (다)의 `issues`: 걸린 파일마다 `found`의 `schema` 오류(F03 (가)와 같은 출처. 위 단조성으로 비지 않는다). 정규형의 오류와 다를 수 있다(예: 메모리에는 기본값 키 때문에 둘, 정규형에는 하나). 5장 S7.

### 4.6 시간 (위험 (e))

| 1001개 모델 | 나무(2장) | 식별 사슬 | 1000갈래 |
| --- | --- | --- | --- |
| 엔터티 / 관계 / 속성 / 오류 | 1001 / 1000 / 15015 / 0 | 1001 / 1000 / 15015 / 0 | 1001 / 1000 / 15015 / 0 |
| `validateModel` | 69.9 ms | 68.0 ms | 66.0 ms |
| `serializeModel` | 655.5 ms | 662.6 ms | 659.4 ms |
| 지금 `attribute.update`(루트 PK 속성 이름, 거부) | 71.3 ms, `R06` 100개 | 68.7 ms, `R06` 1개 | 69.4 ms, `R06` 1000개 |
| F03 묶음: 1000개 엔터티의 `id` 이름 변경(끝 비교 + 검증 뒤 거부) | 1323.7 ms | 1348.3 ms | 1342.3 ms |
| 흉내: 손댄 1001개 전후 `serializeItem` + `validateModel` | 1304.8 ms | 1326.4 ms | 1337.4 ms |

(준비 1회 뒤 5회 최솟값. 직렬화 표만 3회.)

- F04의 관문 명령은 이 흉내에 (다) 약 80 ms, 맞추기 1001번(쌍 하나씩, 뿌리 걷기 없음: 새 쌍이 없다), 1001개 엔터티 소유(사본 15칸씩)를 더한다. **약 1.5 s**로 어림한다(맞추기 자체는 구현이 없어 재지 못했다 [미확인]). 관문 3000 ms까지 약 2배다. F03의 250 ms 관문은 4.4배 여유였다.
- 줄일 수 있는 큰 것은 끝 비교의 시작 항목 직렬화(약 0.6 s)다. 정규형 나무끼리 견주면 되지만 `writable.test.ts`(240~270행)가 편집기의 `serializeItem` 호출을 전후 둘씩 단언하므로 F03 테스트를 바꿔야 한다. CI에서 관문이 빠듯할 때의 후보로만 적는다.
- 마름모가 없는 세 모양에서 맞추기 횟수는 엔터티마다 한 번이다(나무와 사슬은 위쪽이 ID 순으로도 먼저다: `r` < `c…` < `g…`, `e0` < `e1`… 은 코드 단위 순이라 `e10`이 `e2`보다 앞이지만 사슬은 한 번에 하나만 표시돼 있어 상관없다).

### 4.7 맞추기 알고리즘의 모호하거나 비싼 곳 (위험 (f))

| # | 자리 | 문제 | 권고 |
| --- | --- | --- | --- |
| F1 | FR-03 "입력"과 "차이만 적용" | 자기 참조에서는 부모가 E 자신이라, 한 번의 맞추기 안에서 바뀌는 값이 같은 맞추기의 다른 쌍의 원본이 된다(AC-06의 `id → t1 → t2 → t3`) | 맞추기는 **시작할 때의 E와 부모들의 스냅숏**으로 계산하는 순수 함수로 한다. 자기 참조 사슬은 맞추기 여러 번(키 속성이 바뀌어 E가 다시 들어간다)으로 퍼진다. AC-06의 사슬은 3번이면 끝난다. 결정적이다 |
| F2 | FR-03 3과 4의 순서 | 3(롤네임)이 4(새 쌍)보다 먼저라 롤네임 대상이 다른 새 대상보다 앞에 붙는다. 1은 "새 대상은 쌍 순서로 만들어진다"고 한다. 합성 키 `[nm, id]`에서 `id`에만 롤네임을 주면 `[id', nm]`인지 `[nm, id']`인지 갈린다 | 한 번의 쌍 순서 훑기에서 롤네임 쌍을 그 자리에서 처리한다(합치기 후보는 롤네임 대상을 빼므로 결과가 같다). 스펙 문장 하나 |
| F3 | FR-03 5 합치기의 끝 PK 확인 | 한 맞추기에서 합치기가 여럿이면 "끝의 PK"가 다른 합치기의 결과에 달려 있다. 하나를 물리면 PK가 달라진다 | 모든 합치기를 해 본 끝 상태로 한 번 보고, 걸린 합치기를 모두 물린 뒤 다시 계산하고, 다시 보지 않는다. 표 테스트로 고정 |
| F4 | FR-03 6 "그대로 두고 단계가 끝날 때 다시 본다" | "그대로"가 값만인지, `nullable`·`scope`·PK까지인지 | 그 대상의 6단계만 건너뛰고(출처와 PK는 2·5대로) `(E, X)`를 갈림 집합에 넣는다. 다시 맞춰져 같아지면 뺀다. 끝에 남은 것만 다시 원본을 읽어 판정 |
| F5 | 언 속성의 정의 시점 | 맞출 수 있음은 단계 도중에 바뀐다(AC-03 "단계 도중에 맞출 수 있게 되는 링크") | 맞추기마다 그때 계산한다. 끝의 "언 속성의 확인"은 끝 상태로 다시 계산한다(그 단계에서 맞춘 엔터티마다) |
| F6 | 언 속성 (다)와 롤네임 | 언 속성이 그 쌍의 유일한 대상이면(언 이유가 (나)) 롤네임 주기가 "언 속성은 바꾸지 않는다"와 "롤네임 쌍은 혼자인 대상"에 동시에 걸린다 | 열린 질문 Q3 |
| F7 | 뿌리 걷기 | S2, S3. 단계마다 기억, 무효화 범위 | 경로 위 고리만 "뿌리 없음". 기억은 출처 구조에만 달려 있으므로 값만 바뀌는 맞추기(이름·타입 전파)는 기억을 버리지 않고, 출처가 바뀌거나 속성·링크가 생기고 없어지면 세대를 올려 통째로 버린다. AC-11 "처음 걷는 사슬"은 값만 바뀌는 경우라 한도를 지킨다 |
| F8 | 고정점의 큐 | ID 순 최솟값을 매번 고르면 단순 구현은 O(큐 크기)씩 | 이진 힙 + 들어 있음 집합. 1000갈래에서 넣기 1000번, 꺼내기 1000번 |
| F9 | 끝남 한도 | (시작 상태의 속성 수 + 링크 수 + 1)은 1001개 모델에서 약 16016번. 정말 끝없이 자라는 경우 엔터티가 매번 한 속성씩 커지므로 한도까지 O(B²) ≈ 1.3억 칸과 속성 1.6만 개를 만든다. 명령으로 닿는 길은 찾지 못했다(스펙 7장) | 스펙 그대로 두고 비용을 8장에 적는다. 한도 계산은 4.4처럼 계수로 |
| F10 | 끝의 확인 순서 | 부록 A: 롤네임 속성의 `id-taken` → 끝나지 않는 이주 → 갈림 → 언 속성. 앞의 둘은 단계 도중에, 뒤의 둘은 끝에 | 도중의 것은 일어난 때 멈춘다. 끝의 둘은 갈림을 모두 본 뒤 언 속성. 문구의 "첫 것"은 엔터티 ID → 속성 자리 → 출처 순 |
| F11 | 갈림 문구의 "값이 다른 첫 둘" | 출처 1 = 2 ≠ 3일 때 (1, 3)인가 (2, 3)인가 | 첫 출처와, 그것과 다른 첫 뒤 출처 |
| F12 | 표시 규칙의 "FR-03 표의 필드" | `nullable`·`scope`도 드는가. 자식의 값은 원본의 그 둘에 달려 있지 않다 | 이름부터 `physical.types`까지 여섯으로 한다(맞추기만 아낀다. 결과는 같다) |
| F13 | 중복 엔터티 ID인 표시 | 그 ID의 엔터티가 둘이면 들어오는 링크를 맞출 수 없다 | 건너뛴다(맞출 것이 없다). 테스트 하나 |
| F14 | 맞추기가 바꾸는 것이 없을 때 | 엔터티를 소유하면 끝 비교에서 직렬화가 둘 는다 | 패치가 비면 소유하지 않는다 |

## 5. 스펙이 정하지 않았거나 코드·스펙끼리 맞지 않는 것

| # | 내용 | 제안 |
| --- | --- | --- |
| S1 | 꺼내는 순서: FR-04는 ID 순, FR-10은 깊이 순 | FR-04대로 ID 순. FR-10의 "위쪽부터…깊이" 문장을 "ID 순이라 마름모에서 경로 길이의 가짓수만큼"으로 고친다. 7장의 "줄이는지 계획에서 정한다"도 |
| S2 | 뿌리의 "이미 지난 속성" | "지금 걷는 경로 위의 속성"으로 적는다. 사례: `e → s`(식별), `e → k`, `s → k`로 `k.emp`가 합쳐진 뒤 `e → d`(식별), `d → k`를 만들면 `k.emp`의 뿌리는 `e.emp`여야 합쳐진다(전역 집합이면 `R04`로 거부) |
| S3 | 뿌리 기억의 무효화 | 출처·속성·링크 구조가 바뀌면 단계의 기억 전체를 버린다(F7). FR-10의 한도 문장은 값만 바뀌는 단계에 대한 것으로 |
| S4 | FR-09·FR-10 "글을 다시 읽은 데이터", "직렬화한 글을 쓴다" | "`serializeItem`이 쓰는 정규형(기본값과 빈 선택 키가 빠진 데이터)"으로. 4.5 |
| S5 | 표 필드의 "같다" | 객체의 키 순서도 가리는 깊은 같음(F03이 `physical.types`의 키 순서만 바꾼 것을 바뀐 것으로 친다). `R06`보다 엄하다는 것을 적는다 |
| S6 | 롤네임 쌍과 다른 새 대상의 만드는 순서 | F2 |
| S7 | (다)의 `issues` | `validateModel`이 그 파일에 낸 `schema` 오류(메모리 데이터의 것). 정규형의 오류가 아니다 |
| S8 | FR-09의 "시작 상태" | (다)는 `execute`가 끝에 한 번 보므로 `execute` 시작(`editor.model`)이다. FR-03의 "시작 상태"(하위 명령 시작)와 낱말이 같다. FR-09에 "명령 전"으로 |
| S9 | 단계·처리의 `validation` 거부와 묶음 | 하위 명령의 거부이므로 `index`와 `commands[<i>]: ` 접두가 붙는다고 부록 B에 적는다 |
| S10 | 한 속성이 같은 출처를 두 번 적음 | `R04`는 한 번으로 센다. 맞추기는 첫 것만 남긴다 |
| S11 | 마지막 엣지를 뺀 배치의 `edges` | `edges: {}`로 남길지 키를 지울지. F03의 `physical`·`keys`처럼 명령이 비운 것은 지우기를 권한다(AC-04의 교체 사례가 바이트를 단언하지 않아 어느 쪽이든 통과한다) |
| S12 | 벗긴 예제의 `keys: []` | 테스트 도우미가 정한다. F03 연쇄처럼 `keys`를 지우기를 권한다(끝의 바이트는 같다) |
| S13 | `relationship.create`의 롤네임 `id`가 있던 대상에 닿음 | 모델에 없는 링크 ID를 적은 고아 출처가 새 링크와 같은 ID이면 그 속성이 있는 대상이 되어 "ID는 바뀌지 않는다"와 준 `id`가 부딪친다. 준 `id`를 무시한다(손으로 만든 모델에서만) |
| S14 | FR-11 목록 | 2.3의 빠진 셋과 V16의 F03 스펙 자리 넷을 더한다 |
| S15 | 8장 | F03에서 고친 이주 속성 값이 되돌아감(4.3 (1)), 끝남 한도의 비용(F9), 고아 출처만 가진 속성은 `attribute.update`로 고칠 수 없음(FR-03 거부. 지우기만 된다) |
| S16 | `rolenames` 키 순서("맵에 적힌 키 순서") | 정수 꼴 ID(`123`)는 JS 객체에서 앞으로 간다. 사본의 `Object.keys` 순서라고 적는다 |

설치된 도구로 스펙에 적힌 대로 할 수 없는 것은 찾지 못했다(S4는 적힌 방법으로는 관문을 넘는다는 뜻이다).

## 6. 기술 부채

| 자리 | 문제 | 권장 | 우선 |
| --- | --- | --- | --- |
| `working.ts` | 656줄에 이주 도우미, 링크 색인, 사전 이미지가 더해져 1000줄을 넘는다. 방지선 밖의 유일한 자리라 커질수록 리뷰가 어렵다 | 같은 파일 안에서 절을 나누고, 맞추기 도우미의 일 세기를 테스트로 덮는다. 파일을 나누면 방지선 표(UNGUARDED)를 고쳐야 한다 | 중 |
| 끝 비교의 직렬화 | 손댄 항목마다 전후 `serializeItem`이 F04 관문의 대부분 | 지금은 두고 CI 시간을 본다. 빠듯하면 F03 테스트(`writable.test.ts`)를 바꾸는 결정과 함께 정규형 비교로 | 중 |
| `schemas.test.ts` 동기화 테스트 | 분기가 형식 자리 표와 이름 목록에 묶여 있어 새 종류마다 손이 간다 | 자리 표(명령 종류 → 형식 스키마 자리)를 데이터로 빼고 분기는 그대로 | 낮음 |
| 참조 구현 | 이 분석의 `engine.mjs`는 모델 전체를 훑는다 | 테스트 도우미로 들이지 않는다. 다만 AC-05와 무작위 시험의 "기대값 만들기"에 쓸 수 있는 작은 참조(엔터티 10개 크기)는 가치가 있다 | 낮음 |

## 7. 권장 접근

1. 작업 상태를 먼저 넓힌다: 목록별 복사, 링크 색인, 이름 공간과 파일 공간, 사전 이미지, 계수. F03 테스트가 그대로 통과하는 것이 관문.
2. 링크 보기와 뿌리 걷기를 순수 함수로, 그다음 맞추기를 순수 함수로(스냅숏 → 패치). 스펙의 FR-03 1~7과 FR-08 표를 표 테스트로.
3. 단계(큐, 한도, 끝의 두 확인)를 F03 편집기에 붙인다. 표시가 없으면 0 일.
4. 관계 처리, 서브타입 처리, 바뀌는 F03 처리 순. 처리는 자기 항목만 고치고 표시한다.
5. (다)는 `changes.ts`에서 정규형으로.
6. 예제 다시 만들기, 시간, 문서.

피할 것: 맞추기 안에서 작업 상태를 바로 고치기(순서에 따라 결과가 갈린다), 하위 명령마다 모델 사본, 글을 다시 읽는 (다), 단계에서 F03 일 종류(`copy`·`scan`·`index-build`)로 세기, 재귀 뿌리 걷기, 바뀌는 것 없는 엔터티의 소유, `copyData`에서 배치 `edges`를 언제나 복사하기(F03 카운트가 바뀐다).

## 8. 꼭 읽을 파일 (yyy-plan 전에)

| 파일 | 이유 | 우선 |
| --- | --- | --- |
| `docs/specs/core-relationships.md` | 요구, AC, 부록 A~D | 필수 |
| `docs/decisions/core-relationships.md` | D-00~D-04. 뒤집지 않을 구조(엔터티 단위, 고정점, 언 속성, 시작 상태 하나) | 필수 |
| `packages/core/src/command/working.ts` | 넓힐 자리, 쓰기 시 복사와 소유 규칙, 일 세기 | 필수 |
| `packages/core/src/command/editor.ts`, `changes.ts` | 단계와 (다)를 끼울 자리, 판단 순서 | 필수 |
| `packages/core/src/validate/rules/links.ts`, `entities.ts`, `context.ts` | 맞추기가 만들 모양의 정의 | 필수 |
| `packages/core/src/command/source-guard.test.ts` | 새 모듈이 지킬 글 검사 | 필수 |
| `packages/core/src/command/schemas.test.ts`, `schemas.ts` | 9종이 맞춰야 할 동기화 테스트 | 필수 |
| `packages/core/src/model/canonical.ts` | (다)의 정규형 | 필수 |
| `packages/core/src/command/ids.ts`, `paths.ts`, `find.ts`, `handlers/members.ts`, `handlers/update.ts` | 찾기와 ID의 꼴 | 권장 |
| `packages/core/src/command/batch.test.ts`(일의 수), `writable.test.ts`(240~270행), `cascade-work.test.ts` | 단언을 바꾸지 못하는 부담 | 권장 |
| `docs/plans/core-commands.md` 7장 | 변이 증명, 리뷰 대응, 일 세기의 교훈 | 권장 |
| `format/v0/schema/relationship.schema.json`, `subtype.schema.json`, `entity.schema.json`(속성) | 옮겨 적을 규칙과 기본값 | 권장 |

## 9. 계획에 넘길 권고

1. `working.ts`에 목록별 복사를 넓힌다: 서브타입은 `members` 배열까지, 배치 `edges`는 빼는 도우미(`removeEdges`)가 처음 쓸 때만 복사하고 세며, 관계는 지금처럼 데이터만. 깊이 얼린 예제에서 9종 표본을 모두 실행하고 되돌리는 테스트로 처음 모델이 그대로임을 본다.
2. 링크 색인(ID별, 부모별, 자식별)을 `execute`마다 처음 물을 때 한 번 만들고 관계·멤버·엔터티 삭제 도우미가 이어 고친다. `batch.test.ts`의 "`index-build` 호출 수가 세 크기에서 같다"가 그대로 통과해야 한다.
3. `beginSubCommand()`와 사전 이미지 기록 셋(관계·서브타입 항목 사본, 속성의 표 필드 참조, 계수)을 둔다. 시작 사실 창구(`sync/start.ts`)는 "단일 명령이면 `working.start`와 같은 답"을 테스트로 묶는다.
4. 맞추기(`sync/reconcile.ts`)는 스냅숏을 받아 패치를 돌려주는 순수 함수로 두고, 표 테스트를 FR-03 1~7, FR-05, FR-08 표의 행마다 쓴다. 정확한 출력(속성 ID, 자리, 출처 순서, `nullable` 키의 있고 없음)을 `toEqual`로.
5. 뿌리 걷기는 명시적 스택, 고리는 "경로 위"만, 기억은 단계마다 세대 하나(출처 구조가 바뀌면 통째로 버림). 길이 2000 사슬, 단일화 마름모, 서로 이주한 두 속성의 사례를 둔다. 스펙 FR-05·FR-10 문장을 고친다(S2, S3).
6. 꺼내는 순서는 FR-04의 ID 순(이진 힙). FR-10과 7장의 깊이 문장을 고친다(S1). 계획 리뷰 때 Codex가 이 절을 다시 확인한다(D-04).
7. 단계의 일은 새 `WorkKind`로만 센다. 관계가 없는 모델의 F03 명령에서는 아무것도 세지 않는다. AC-11의 테스트마다 종류별 하한을 먼저 두고, `noteWork` 호출을 지우면 실패하는지 변이로 확인한다.
8. 처리의 거부 코드에 `validation`을 더하고(`find.ts` 6행), 묶음에서는 `index`와 접두가 붙음을 부록 B에 적는다(S9).
9. (다)는 `endList`에서 `serializeItem`이 성공한 손댄 항목만 `canonical` → 평범한 데이터 → `schemaValidator`로 본다. 시작 항목은 직렬화가 성공했을 때만. `serializeItem` 호출 수는 바꾸지 않는다. `issues`는 `found`의 그 파일 `schema` 오류(S7). 다시 읽은 데이터와 정규형이 같음을 예제 29개와 무작위 항목으로 묶는 테스트 하나.
10. AC-12(`command/sync.perf.test.ts`)는 2장의 나무 모델로. 재는 값을 `annotate`로 남기고, 관문 여유가 1.5배보다 작으면 F03 `writable.test.ts`를 바꾸는 결정(끝 비교를 정규형으로)을 리드에게 올린다.
11. FR-11을 넓힌다: `policy.test.ts` 행 수(290~292행), `schemas.test.ts` 동기화 테스트의 고칠 곳(143~174, 307~345, 419~451행), F03 스펙의 41·127·141~147·151·178행.
12. 8장에 셋을 더한다: F03에서 고친 이주 속성 값이 다음 맞추기에서 되돌아감, 끝남 한도의 비용, 고아 출처만 가진 속성(S15). FR-08 표의 "(`R06`)"를 넓힌다(V17).
13. 모호한 것은 계획에서 정하고 결정 기록에 남긴다: F2(롤네임 쌍도 쌍 순서), F3(합치기 확인 한 번), F4(갈린 대상은 6단계만 건너뜀), F11, F12, S5, S10, S11, S12, S13, S16. 각각 테스트 하나.
14. 테스트 도우미를 단계 1~2에서 먼저 만든다: 손으로 만든 관계·서브타입 항목, 벗긴 예제, PC·사슬·마름모 모델, 1001개 나무·사슬·갈래 생성기.
15. 변이 목록(3.1의 것)을 계획에 미리 적고 단계마다 "깨뜨려 확인한 것"으로 기록한다. 각 단계 리뷰는 `git worktree`로 떼어 다음 단계 구현과 겹쳐 돌린다.
16. F03의 관문을 이어 쓴다: 단계마다 `pnpm build && pnpm test && pnpm lint && pnpm validate:format`, 시간 테스트 파일 둘(`editor.perf.test.ts`, 새 `sync.perf.test.ts`)은 따로 여러 번. `pnpm test` 시간의 기준선을 단계 0에서 잰다.

## 10. 단계 나눔 (제안)

| 단계 | 내용 | 독립 확인 | 의존 |
| --- | --- | --- | --- |
| 0 | `spikes/` 기준선, 브랜치, 관문 기준(테스트 수, `pnpm test` 시간) | 기준선 파일 | — |
| 1 | **F03 바탕**: `WorkKind` 확장, `NewItemFolder`·`listReservedFiles` 네 폴더, `IdSpace`의 세 종류와 재료, `Refusal`의 `validation`, `Working`의 목록별 복사·`positions`·링크 이름 공간·파일 공간, `canonicalData`, `beginSubCommand`와 사전 이미지·계수 | F03 테스트 전부(바뀌는 것은 `paths.test.ts` 셋뿐), 새 도우미 단위 테스트, 깊이 얼린 모델 | 0 |
| 2 | **찾기와 뿌리**: 링크 보기, 맞출 수 있음(FR-02), 고른 키, 링크 색인과 이어 고치기, 겹친 링크 ID 판정, 뿌리 걷기와 기억 | `roots.test.ts`(마름모, 고리, 2000 사슬, 기억의 세대), 색인의 일 세기 | 1 |
| 3 | **맞추기(E) 순수 함수**: FR-03 1~7, 언 속성, 롤네임 입력, 합치기와 끝 PK 확인, 값 표, 갈린 대상 | `reconcile.test.ts` 표 테스트(FR-03, FR-05, FR-08 행마다), AC-02·AC-07의 함수 수준 사례 | 2 |
| 4 | **단계와 표시**: 큐(ID 순), 횟수와 끝남 한도, 패치 적용, 키가 바뀌면 나가는 자식, 끝의 갈림·언 속성 확인, 부록 B 문구 넷. 편집기에 붙이기(표시 없으면 0 일) | F03 테스트 전부 그대로, AC-11의 바꿔치기 사례, 표시 없음 = 맞추기 0번 | 3 |
| 5 | **관계 처리**: `relationship.create/update/delete` 스키마·타입·처리·표본, 롤네임 조건, 엣지 빼기 | AC-01(관계 셋), AC-02, AC-03, AC-04(관계), AC-06, AC-07, AC-10(다대다·ID) | 4 |
| 6 | **서브타입 처리**: 여섯 종류, 멤버 ID 규칙, 마지막 멤버와 묶음 지우기, `subtype.update`의 `scope` 표시 | AC-01(나머지), AC-04(서브타입), AC-10(서브타입). `commandSchemas` 26종과 FR-11의 17종 테스트 | 5 |
| 7 | **바뀌는 F03 명령과 부록 C**: 표시 호출, `attribute.update`의 FR-03 거부, `entity.delete`의 FR-06 연쇄, 겹친 ID, F03 테스트 셋(policy, batch, cascade) | AC-08(부록 C 행마다), AC-09(대부분), F03 테스트의 바뀐 단언 | 5, 6 |
| 8 | **받는 규칙 (다)**: `endList`의 정규형 스키마 판정, `editor.ts`의 (가)·(다)·(나) | AC-09의 (다) 사례, `writable.test.ts`·`policy.test.ts` 그대로, 정규형 = 다시 읽기 테스트 | 7 |
| 9 | **예제 다시 만들기, 시간, 문서**: AC-05(벗긴 예제, 24개 따로와 묶음 하나), AC-11 일의 양 전부, AC-12, F03 스펙·`format-v0.md`·`CLAUDE.md`, AC-13·AC-14, Codex 브랜치 리뷰 | 해당 AC, `git diff`(형식·생성물·규칙 차이 없음) | 8 |

단계 5가 가장 크다. 나누려면 5A(`create`·`delete`, 엣지)와 5B(`update`: 종류 전환, `parentKey`, 롤네임 주기·지우기, `resync`)로. 단계 8은 단계 5 뒤라면 6·7과 순서를 바꿔도 된다.

## 11. 열린 질문

- **Q1**: 단계가 꺼내는 순서는 FR-04의 "엔터티 ID 순"인가, FR-10의 "깊이 순"인가(S1)? 권고는 ID 순이고 FR-10 문장을 고친다.
- **Q2**: 뿌리 걷기의 "이미 지난 속성"은 지금 경로 위의 속성(고리)인가(S2)? 전역 방문으로 읽으면 단일화된 속성에 셋째 경로를 합치지 못한다.
- **Q3**: 쌍의 대상이 하나인데 그 속성이 언 경우(다른 출처가 E로 들어오지 않는 링크의 것)에 그 쌍에 롤네임을 주면 어떻게 되는가? (가) `ambiguous-target`처럼 거부, (나) 바뀌는 것 없이 성공, (다) 언 속성을 갈라 새 대상. FR-05의 받는 조건이 이 경우를 정하지 않는다. 권고는 (가)이지만 문구가 없다.
- **Q4**: 한 맞추기 안에서 롤네임 쌍과 다른 새 쌍의 만드는 순서는 쌍 순서인가, 3단계(롤네임) 먼저인가(F2)?
- **Q5**: 합쳐질 원본들의 "같은 값"은 객체의 키 순서까지 가리는가(S5)? 가리면 `R06`보다 엄하고, 가리지 않으면 복사할 원본을 정해야 한다.
- **Q6**: (다)로 거부할 때 `issues`는 `validateModel`이 낸 메모리 데이터의 `schema` 오류인가, 정규형을 검사한 오류인가(S7)?
- **Q7**: 명령이 마지막 엣지를 지운 배치의 `edges`는 `{}`로 남는가, 키가 없어지는가(S11)?

이 분석은 저장소의 파일을 바꾸지 않았다(이 보고서와 `pnpm --filter @erdmaker/core build`가 다시 쓴 `packages/core/dist`는 제외. `dist`는 추적하지 않는다). `spikes/`도 건드리지 않았다.

Design Recommendation: architecture (코어 안의 새 구조: 링크 색인, 하위 명령 시작 사실, 엔터티 단위 맞추기와 고정점 단계, 받는 규칙의 셋째 조건. 화면은 없다)
Layer Detection: [core-library (packages/core: command/sync, command/handlers, working·changes·editor, model/canonical-data, testing 도우미), docs (docs/specs/core-commands.md, docs/format-v0.md, CLAUDE.md)]
