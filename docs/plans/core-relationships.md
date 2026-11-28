# F04 `core-relationships` 구현 계획

**작성일**: 2026-11-28 (계획 리뷰 3회차와 사용자 결정 셋 반영. 리뷰는 여기서 끝났다)
**스펙**: [docs/specs/core-relationships.md](../specs/core-relationships.md) (FR-01~FR-12, AC-01~AC-16, 부록 A~D)
**분석 보고서**: [docs/analysis/core-relationships.md](../analysis/core-relationships.md)
**결정 기록**: [docs/decisions/core-relationships.md](../decisions/core-relationships.md)
**브랜치**: `feature/core-relationships`
**상태**: 완료 (단계 0~10. PR 검사와 병합은 리드)

스펙과 분석이 다르면 스펙을 따른다. 스펙은 분석 뒤에 다섯 번 고쳐졌다(분석 반영, 사용자 결정 D-05, 계획 리뷰 1·2·3회차). 그래서 분석의 다음 내용은 낡았다: 이주된 속성의 값 변경을 모두 거부한다는 것(이제 FR-07), 공개 이름이 늘지 않는다는 것(이제 둘 는다), 5장 S1~S16과 11장 Q1~Q7(답이 스펙 본문에 있다). 이 계획은 스펙의 규칙을 다시 적지 않는다. 구현자는 FR·AC 번호와 부록의 행으로 스펙을 찾아 읽는다. "F03 계획"은 [core-commands.md](./core-commands.md)다.

**스펙 안에서, 또는 스펙과 이 계획 사이에서 모순이나 빈 곳을 찾으면 한쪽을 골라 구현하지 않는다. 멈추고 리드에게 알린다**(D-00, 6장 위험 1·12). 이 계획에 "3회차 결정"이라고 적은 사례가 스펙의 글과 맞지 않을 때도 같다(그 결정들은 이 계획을 쓸 때 스펙에 옮겨지는 중이었다).

## 1. 요구사항 요약

| 요구사항 | 내용 | 단계 | 닫는 수용 기준 |
| --- | --- | --- | --- |
| FR-01 | 명령 9종의 스키마·찾기·겹친 링크 ID·ID·파일·수정 | 2(찾기), 3(관계 ID), 5(관계, 네 폴더), 6(서브타입) | AC-01, AC-10 |
| FR-02 | 링크, 고른 키, 맞출 수 있음, 언 속성 | 2(링크), 3(언 속성) | AC-09 |
| FR-03 | `맞추기(E)` 1~7, 시작 상태, 정규형으로 견주고 옮기기 | 1(시작 사실), 3 | AC-02, AC-03 |
| FR-04 | 표시, 고정점, 갈림·언 속성의 확인, 끝남, 방향 | 4(단계), 5~7(표시를 부르는 처리) | AC-03, AC-09, AC-11 |
| FR-05 | 롤네임의 조건, 자기 참조, 뿌리, 단일화, 제안 이름, 거부의 문구, `rolenameNeeds` | 2(뿌리), 3(판정, 제안, `rolenameNeeds`), 5·6(조건, 문구) | AC-06, AC-07, AC-15 |
| FR-06 | 링크 항목의 사본, 삭제와 연쇄, 엣지 빼기 | 1(사본, `removeEdges`), 5, 6, 7(`entity.delete`) | AC-04, AC-08 |
| FR-07 | `kind`(맞출 수 없는 식별 링크의 전환 거부 포함), `parentKey`, 다대다, 서브타입, `resync`, 살아 있는 쌍, 자식에서 고치는 이름과 `nullable`, 타입 필드와 `scope`의 거부 | 5, 6, 7(자식에서 고치기) | AC-06, AC-10, AC-16 |
| FR-08 | 이미 오류가 있는 모델 | 3, 4, 7, 8 | AC-09 |
| FR-09 | 받는 규칙의 (다) | 1(`canonicalData`), 8 | AC-09 |
| FR-10 | 색인, 맞추기 한 번의 일, 횟수, 시간 관문 | 2, 3, 4(세는 자리), 9 | AC-11, AC-12 |
| FR-11 | 바뀌는 F03 스펙과 테스트, 공개 이름 둘 | 2, 3, 5, 6, 7, 8, 10 | AC-08, AC-13 |
| FR-12 | 형식 변경 없음, 문서 | 모든 단계의 관문, 10 | AC-13, AC-14 |

DB, API, 화면 요구사항은 없다.

### 수용 기준과 단계

AC 하나는 단계 하나에서만 닫는다. "먼저"는 그 단계에 있는 명령만으로 되는 사례를 미리 쓰는 단계다. 테스트 파일은 `packages/core/src/command/` 아래이고 `describe` 이름은 스펙 6장의 이름 그대로다.

| AC | 테스트 파일 · `describe` | 먼저 | 닫는 단계 |
| --- | --- | --- | --- |
| AC-01 | `schemas.test.ts` "명령 스키마", `serializable.test.ts` "명령 직렬화", `link-refusals.test.ts` "거부 문구: 관계와 서브타입"(부록 B의 행마다. 2장 결정 6) | 5, 6, 7 | 8 (부록 B의 마지막 행과 "모든 행" 단언이 거기서 생긴다) |
| AC-02 | `migration.test.ts` "이주 규칙" | 3 | 5 |
| AC-03 | `propagation.test.ts` "전파와 실행 취소" | 4 | 7 |
| AC-04 | `relationship-delete.test.ts` "관계 삭제" | 5 | 6 |
| AC-05 | `recreate.test.ts` "예제 다시 만들기" | 3(예제 참조) | 9 |
| AC-06 | `kinds.test.ts` "전환과 롤네임" | 5 | 7 |
| AC-07 | `unification.test.ts` "단일화" | 3, 5 | 7 |
| AC-08 | `f03-changes.test.ts` "바뀐 F03 명령"(부록 C의 행마다 테스트 하나) | | 7 |
| AC-09 | `broken-links.test.ts` "오류가 있는 모델", `model/canonical-data.test.ts`(정규형 = 다시 읽기) | 1, 4, 7 | 8 |
| AC-10 | `m2m-subtype.test.ts` "다대다와 서브타입", "ID와 경로" | 3(관계 ID), 5 | 6 |
| AC-11 | `sync-work.test.ts` "고리와 일의 양" | 2, 4 | 9 |
| AC-12 | `sync.perf.test.ts`(테스트 하나. 확인은 5장의 명령) | | 9 |
| AC-13 | FR-11의 F03 테스트, 5장의 "그대로인 것" 증명, 10.4의 대조표와 문서 스크립트 | 7, 8 | 10 |
| AC-14 | 5장의 단계 관문과 `dependencies` 확인 | | 10 |
| AC-15 | `rolename-needs.test.ts` "롤네임 안내", `packages/cli/src/core-entry.test.ts`(공개 이름) | 3(함수), 5(문구, 관계와 맞음) | 6(멤버 문구) |
| AC-16 | `child-fk.test.ts` "자식에서 고치는 FK" | | 7 |

## 2. 분석 보고서 반영과 설계

**분석 9장의 권고 16개**는 이렇게 반영했다. 1(목록별 복사) → 단계 1.1, 링크 항목 안의 기록도 사본으로(FR-06). 2(링크 색인) → 2.2. 3(`beginSubCommand`와 사전 이미지) → 1.2와 4, 속성 수의 계수는 결정 4로 바꿨다. 4(순수 함수와 표 테스트) → 3. 5·6(뿌리, ID 순) → 2.3과 4, 규칙은 스펙에 있다. 7(새 일의 종류, 하한, 변이) → 결정 3. 8(`validation` 거부) → 1.3. 9((다)는 정규형으로) → 1.4와 8. 10(AC-12, 여유 1.5배) → 9.4. 11~13 → 스펙에 들어갔다. 14(도우미 먼저) → 3.1. 15(변이, `git worktree` 리뷰) → 단계마다와 "리뷰 방식". 16(관문) → 5장. 모듈 배치는 분석 2.1절에 `sync/needs.ts`(제안 이름과 `rolenameNeeds`)를 더한 것이다. 고칠 파일은 2.2절, 재사용할 것은 1.3절, 읽을 자리는 8장, 피할 것은 7장 끝 문단이다.

### 계획에서 정한 것

1. **단계는 0~10이다.** 분석 10장과 다른 점: (가) 단계 1은 기존 테스트 파일을 하나도 고치지 않는다. 관계의 ID 공간은 단계 3(결정 7), `listReservedFiles`의 네 폴더와 서브타입·멤버의 ID 공간은 단계 5에서 한다. (나) 통합(9)과 문서(10)를 나눴다. (다) F03 처리가 표시를 부르는 것은 단계 7이라 AC-03·AC-06·AC-07은 단계 7에서 닫는다.
2. **종류 수는 단계 5에서 17 → 20, 단계 6에서 20 → 26이다.** 한 종류의 스키마, 타입, 레지스트리 등록, 처리는 같은 단계의 같은 커밋에 들어간다(스키마만 있고 처리가 없는 종류는 `internal`을 돌려준다. 그런 상태를 커밋하지 않는다). 종류 수나 표본 수를 적어 둔 테스트는 두 단계에서 한 번씩 고친다(5장의 표). 단계 5~8의 커밋을 따로 병합하지 않는다.
3. **일의 종류 여섯을 더한다**(`work.ts`): `'link-index'`(링크 색인을 처음 만드는 일), `'link-update'`(색인을 이어 고치는 일), `'reconcile'`(맞추기가 실제로 본 속성·출처·키 칸·들어오는 링크·쌍마다 1, 바뀐 엔터티에서 본 나가는 링크마다 1: 여럿이 같은 자식을 넣어도 링크마다 센다), `'queue'`(큐에 넣고 꺼내면서 견준 후보마다 1. 힙이면 오르내린 칸, 훑는 구현이면 훑은 칸), `'root'`(새로 걸은 출처 사슬 한 칸에 1), `'guard-count'`(결정 4의 속성 수 세기). 세는 것은 **구조의 방문**이다(견주거나 옮긴 값의 크기는 세지 않는다. FR-10의 시간 한도에는 그 크기가 든다). 세는 호출은 그 칸을 보는 자리에 둔다(입력 크기로 한 번에 셈하지 않는다. 숨은 되풀이 훑기가 수에 보여야 한다). F03의 세 종류로는 세지 않고, 0칸이면 부르지 않는다. 그래서 링크가 없는 모델의 F03 일의 수 테스트는 수가 그대로다.
4. **끝남 한도의 속성 수는 미리 세지 않는다.** 한 엔터티의 맞춘 횟수가 (링크 수 + 1)을 넘을 때 처음 센다. 단계마다 많아야 한 번이고(FR-10) `'guard-count'`로 센다(링크 수는 색인이 안다). 끝나는 전파는 모델의 다른 부분의 크기에 닿지 않는다(AC-11의 "상관없는 1000개").
5. **벗긴 예제**(`testing/stripped-example.ts`)는 빈 `keys`를 키째 지운다(F03의 연쇄와 같은 모양. 끝의 바이트는 어느 쪽이든 같다).
6. **부록 B의 거부는 테스트 하나가 가진다**: `link-refusals.test.ts`, `describe('거부 문구: 관계와 서브타입')`. 부록 B의 행(한 행에 문구가 여럿이면 문구)마다 **실제 명령으로 일으킨** 사례 하나가 `code`, `message` 전체, `issues`를 단언하고, 같은 명령을 `batch`의 둘째 하위 명령으로 넣어 `index`와 접두를 단언한다(끝의 검증이 낸 거부는 `index`가 없음을 단언한다). 단계의 거부도 여기에 든다: 갈린 묶음, 언 속성이 따라가지 못함, 그리고 `reconcile`을 바꿔치기해 일으킨 끝나지 않는 이주. 부록 A의 찾는 순서도 여기서 종류마다 본다(관계 명령, `subtype.create`, 멤버 명령. AC-01의 "없는 `id`와 겹친 멤버 ID를 함께 가진 명령은 `not-found`" 포함). 행은 그 거부를 만들 수 있는 단계에서 채운다(5: 관계, 롤네임, 맞출 수 없는 식별 링크의 전환, 갈림, 끝나지 않는 이주. 6: 서브타입·멤버와 멤버 문구. 7: FR-07의 행 모두(고칠 수 없는 언 속성, 낡은 출처, 타입 필드와 `scope`, 나눠 가진 속성 둘, 멤버, 식별의 `nullable`)와 언 속성이 따라가지 못함. 8: (다)). 단계 8에서 부록 B의 모든 행이 표에 있는지 행 이름의 목록으로 단언하고 **AC-01을 거기서 닫는다**. `hostile.test.ts`의 "거부 문구"(한 줄 처리)는 그대로 둔다.
7. **`rolenameNeeds`는 판정도 ID도 다시 적지 않는다.** `reconcile`이 만들지 않은 쌍마다 이유(`self-reference`, `name-clash`)와 겹친 속성(자식의 속성 순서로 첫 것)을 결과에 싣는다. `sync/needs.ts`의 `rolenameNeeds`는 모델에서 자식의 스냅숏을 만들고 "만든다면"의 링크 하나를 더해 **같은 `reconcile`을 불러** 그 링크 자신의 쌍만 옮긴다. 그 링크의 ID는 `id`를 줬으면 그것, 아니면 **`relationship.create`가 쓰는 바로 그 ID 함수**가 낸 것이다. 그래서 관계의 ID 공간과 재료(`ids.ts`의 종류 `relationship`, 관계와 멤버를 합친 이름 공간을 "쓰이는지"로 답하는 인터페이스)를 단계 3에서 만들고, 단계 5의 처리는 `Working`으로 같은 인터페이스를 채워 같은 함수를 부른다. 제안 이름은 `needs.ts`의 함수 하나이고 거부의 문구(결정 8)와 `rolenameNeeds`가 함께 쓴다. `needs.ts`에 FR-03의 4·5의 조건식이나 ID 후보 규칙이 있으면 리뷰에서 막는다. 단계 3에서 `src/index.ts`로 내보낸다(값 `rolenameNeeds`, 타입 `RolenameNeed`).
8. **롤네임 문구(사용자 결정 C)는 끝의 모델에서 구한다.** 단계가 건너뛴 쌍을 기록해 두지 않는다(FR-05). 편집기는 끝의 검증이 거부할 때, 돌려줄 `issues`의 `R04` `found 0`마다 그 링크의 자식을 끝 모델에서 순수 `reconcile`로 한 번 보고, 살아 있는 쌍이면서 지금도 만들어지지 않는 것만 모아 문구를 만든다(자식 ID, 쌍 순서). 관계의 문구는 단계 5, 멤버 문구는 단계 6이다. 이유: 문구는 끝의 검증에서 나오므로 실제 명령이 있어야 끝에서 끝까지 시험되고, AC-02(단계 5에서 닫는다)가 `self-reference` 문구를 요구한다.
9. **자식에서 고치는 이름과 `nullable`(사용자 결정 A, B)은 단계 7이고, 조건의 확인(살아 있는 쌍 포함)도 단계 7에 있다**(단계 8의 (다)가 생기기 전이다. 낡은 출처의 편집을 (다)에 기대어 막지 않는다). 이름은 FR-07대로 처리가 그 속성의 이름 필드에 `set`/`unset`을 적용하고 `rolenamed: true`를 적는다(FR-03의 "처리는 이주된 속성을 직접 고치지 않는다"의 FR-07이 정한 예외로 읽는다. 관계의 `rolenames`와 같은 결과가 아니다). `nullable`은 속성에 적지 않고 `relationship.update`가 쓰는 카디널리티 변경 함수(`handlers/links.ts`)로 링크의 `cardinality.parent`만 바꾼 뒤 그 링크의 자식을 표시한다.
10. **기준선 다섯을 `docs/handoff/`에 둔다**(무시 대상): `core-relationships-base.txt`(병합 기준 커밋의 해시), `-spec.txt`(리뷰받은 스펙과 이 계획이 든 커밋의 해시. 결정 11), `-spikes-before.sha256`, `-f03-tests.list`(기준 커밋의 테스트 파일과 `src/testing/` 파일), `-baseline.txt`(시작 테스트 파일 수, 테스트 수, `pnpm test` 시간). 모두 **없을 때만** 만들고 단계 10까지 고치지 않는다(`-spec.txt`만 결정 11의 경우에 리드가 고친다). 코드의 비교는 `main`이 아니라 적어 둔 기준 해시와 한다.
11. **리뷰받은 스펙이 모든 단계의 조상이다.** 리드가 고친 스펙과 이 계획을 **한 커밋으로, 단계 0의 다른 일보다 먼저** 올리고, 그 해시가 `-spec.txt`에 적힌다. 리뷰용 작업 폴더는 그 커밋의 자손에서만 뗀다. 단계 관문이 스펙 파일이 그 커밋과 같은지 본다. 스펙을 고쳐야 하면 리드가 고쳐 커밋하고 `-spec.txt`를 새 해시로 바꾸며 그 사실(무엇을, 왜, 어느 단계에서)을 7장에 적는다. 그렇게 기록되지 않은 스펙의 차이가 있는 트리에서는 어떤 단계도 시작하지 않는다.

### 제약

F03에서 이어 오는 작업 규칙이다(F03 계획 2장 "제약"과 7장). 여기 한 번만 적고 리뷰는 이 목록으로 본다.

- **던지지 않는다.** `execute`와 `rolenameNeeds`는 어떤 모델과 입력에도 던지지 않는다. `createEditor`는 스키마를 어긴 항목이 든 모델도 받으므로(예: `members: null`인 서브타입), 링크 색인과 맞추기가 읽는 모든 항목은 모양을 확인하고 읽는다. 고리, 끝나지 않는 이주, 깨진 링크는 거부이거나 "그대로 둠"이지 예외가 아니다.
- **사용자 데이터를 재귀로 걷지 않는다.** 뿌리 걷기와 고정점은 명시적 스택과 큐다.
- **제곱 코드를 두지 않는다.** 조회는 `Map`·`Set`이다. 사용자 글(ID)을 평범한 객체의 키로 쓰지 않는다(`rolenames`는 `Map`으로 옮긴다). 사본 객체의 키는 `Object.defineProperty`로 만든다.
- **목록과 색인의 수정은 모두 `working.ts`의 도우미를 거치고, 도우미와 `sync/`는 본 칸을 `noteWork`에 알린다**(결정 3). `source-guard.test.ts`가 `command/` 아래의 새 파일을 자동으로 본다. 새 파일을 만드는 단계에서 그 테스트의 "보는 파일" 단언(`expect.arrayContaining`)에 새 경로를 더한다. `UNGUARDED`에는 아무것도 더하지 않는다. `// work-ok:`는 한 엔터티나 한 명령 크기임을 이유로 적을 때만 쓴다. 방지선이 보지 못하는 `command/` 밖에 모델 목록을 훑는 제품 코드를 두지 않는다.
- **`@erdmaker/core`는 Node의 것을 가져오지 않는다. ES2022까지만 쓴다.**
- **문구는 글자 그대로 시험한다.** 부록 B의 문구와 부록 C의 `Issue`는 `toBe`·`toEqual`로 전체를 비교한다.
- **시간 단언은 `*.perf.test.ts`에만 둔다.** 이 기능의 것은 `sync.perf.test.ts`의 테스트 하나이고 그 파일은 AC-12만 한다. 무작위 테스트에도 시간 단언을 두지 않는다.
- **테스트를 먼저 쓴다.** 걸음마다 새 테스트를 쓰고 **구현 전에 돌려 실패하는 것을 본 뒤** 구현한다. 이미 있는 구현 위에 쓰는 뒤 단계의 통합 테스트(단계 9)처럼 쓰자마자 통과하는 테스트는, 그 걸음에 적힌 변이를 넣어 실패하는 것을 보는 것으로 대신한다. 기준선과 문서 걸음은 저마다의 스크립트가 관문이다.
- **단계의 테스트가 통과한 뒤 "깨뜨려 확인할 것"을 하나씩 코드에 넣는다.** 변이마다 그 동작을 가리키는 단언이 실패해야 한다(다른 이유로 실패한 것은 치지 않는다). 실패하지 않으면 테스트를 더한다. 본 실패를 7장에 적고 되돌린다.
- **일의 수 테스트는 모양마다 그 모양에서 구한 0이 아닌 하한을 증가 단언 앞에 둔다**(단계 9.3). 세는 호출을 지우면 실패해야 한다.
- **F03의 테스트는 FR-11에 적힌 곳 말고는 단언을 바꾸지 않고 통과한다.** 고쳐도 되는 기존 파일은 5장의 표뿐이다. `writable.test.ts`의 `serializeItem` 호출 수, `batch.test.ts`와 `cascade-work.test.ts`의 일의 수, `random.test.ts`의 20초 제한이 그대로 지켜져야 한다.
- **`pnpm test`의 시간**: 지금 약 78초다(시작 값은 단계 0에서 잰다). 이 기능이 더하는 것은 **잠정으로 약 10초**다(AC-12가 1001개 모델의 명령을 6번 실행하게 하고, 한 번의 약 1.5초는 잰 값이 아니다). 구현자는 단계마다 잰 값을 7장에 적고, 단계 9에서 더한 시간을 리드에게 알린다. 15초를 넘으면 겹치는 사례와 크기를 줄이고(조건은 낮추지 않는다) 그래도 넘으면 멈추고 알린다. 큰 모델은 `sync.perf.test.ts`와 일의 수 테스트에서만 만든다.
- `format/`, `packages/core/src/generated/`, `packages/core/src/validate/rules/`, `packages/core/src/model/serialize-item.ts`, `spikes/`, `packages/core/package.json`, `pnpm-lock.yaml`, `.github/workflows/ci.yml`을 고치지 않는다. 의존성을 더하지 않는다. `src/index.ts`에는 `rolenameNeeds`와 `RolenameNeed`만 더한다. `docs/specs/core-relationships.md`는 구현자가 고치지 않는다(결정 11).
- 스테이징은 경로를 지정한다. `git add -A`, `git add .`, `git clean`을 쓰지 않는다. **단계마다 커밋 하나, 메시지는 영어 명령형이다. push와 PR 생성을 하지 않는다.**
- 범위를 늘리지 않는다: 연관 엔터티 자동 생성, 엣지를 만드는 명령, `parent`·`child` 바꾸기, 검증 규칙이나 그 문구의 변경, 어긋난 이주의 자동 수리, 롤네임을 코어가 지어 넣는 것(D-02~D-05).

### 리뷰 방식

- **단계마다 코드 리뷰는 별도 작업 폴더에서 돈다.** 리드가 그 단계의 커밋을 `git worktree add`로 떼어 리뷰에 넘기고(결정 11의 커밋의 자손이어야 한다), 구현자는 기다리지 않고 다음 단계를 시작한다. 지적은 "단계 N 리뷰 대응" 커밋으로 따로 넣고 7장에 적는다(실패하는 테스트를 먼저 쓴다).
- **단계 3(`reconcile`)과 단계 4(단계)는 독립 리뷰를 하나 더 받는다.** 범위는 좁게: 단계 3은 `sync/reconcile.ts`·`values.ts`·`needs.ts`와 스펙 FR-02·FR-03·FR-05만, 단계 4는 `sync/phase.ts`·`marks.ts`·`start.ts`와 FR-04·FR-10만. 이전 리뷰 결과 파일을 읽히지 않는다(D-00). 3회차 결정은 여기서 처음으로 실제 확인을 받는다(6장 위험 12).
- 브랜치 전체의 Codex 리뷰, push, PR, `gh pr checks`, 스쿼시 병합은 리드가 한다. 구현 중에 요구를 바꿔야 하면 그 자리에서 리드에게 알려 Codex 확인을 붙인다.

## 3. 영향 분석 (Dry-Run)

### 전체 위험도: 높음

새 코드가 대부분이지만 F03의 중심(`working.ts`, `editor.ts`, `changes.ts`, 처리 넷)을 고치고, F03에서 거부되던 명령이 다른 엔터티와 관계의 파일까지 고치게 된다. `entity.delete`가 관계·서브타입 파일을 지운다(지우는 것은 `writeChanges`의 기존 길이고 테스트는 메모리 어댑터에서만 돈다). DB, API, 인증 변경은 없다. 저장소에서 지우는 파일은 없다. 파괴적 작업: F03의 공개 동작 변경(부록 C. 스펙이 정한 것이다)과 공개 이름 둘 추가.

### 새로 만드는 파일 (모두 `packages/core/src/` 아래)

| 파일 | 위험 | 단계 |
| --- | --- | --- |
| `model/canonical-data.ts`, `model/canonical-data.test.ts`, `command/{working-links,working-start,handler-refusal}.test.ts` | 낮음 | 1 |
| `command/sync/{links,roots}.ts`, `command/sync/{links,roots}.test.ts`, `command/{working-link-index,find-links}.test.ts` | 낮음 | 2 |
| `command/sync/{reconcile,values,needs}.ts`, `command/sync/reconcile.test.ts`, `command/{rolename-needs,link-ids}.test.ts`, `testing/{link-models,stripped-example,naive-sync}.ts`, `testing/stripped-example.test.ts` | 중간 | 3 |
| `command/sync/{phase,marks,start}.ts`, `command/sync/{phase,phase-random}.test.ts`, `command/phase-editor.test.ts` | 중간 | 4 |
| `command/handlers/{relationship,links}.ts`, `command/{migration,relationship-delete,kinds,unification,m2m-subtype,link-refusals}.test.ts` | 중간 | 5 |
| `command/handlers/subtype.ts`, `command/handlers-links.test.ts` | 중간 | 6 |
| `command/{f03-changes,propagation,broken-links,child-fk}.test.ts` | 낮음 | 7 |
| `command/{recreate,sync-work}.test.ts`, `command/sync.perf.test.ts` | 낮음 | 9 |

### 고치는 파일

| 파일 | 위험 | 내용 | 단계 |
| --- | --- | --- | --- |
| `command/working.ts` | **높음** | 목록별 복사, `positions` 넓히기, `removeEdges`, 사전 이미지(1). 링크 색인(2). 맞추기 결과 넣기와 멤버 색인 무효화(4). 링크 이름 공간과 파일 공간(5) | 1, 2, 4, 5 |
| `command/work.ts`, `command/find.ts` | 낮음 | 일의 종류 여섯, `Refusal`의 `validation`(1). 관계·서브타입·멤버 찾기(2) | 1, 2 |
| `command/editor.ts` | 중간 | `beginSubCommand`(1), 하위 명령마다 단계(4), 롤네임 문구(5, 6), (가)·(다)·(나)(8) | 1, 4, 5, 6, 8 |
| `command/changes.ts` | 중간 | 손댄 항목의 정규형 스키마 판정 | 8 |
| `command/{schemas,types,registry}.ts`, `ids.ts`, `paths.ts` | 중간 | 관계의 ID 공간과 `RolenameNeed`(3), 9종과 서브타입·멤버의 ID 공간과 폴더 넷(5, 6) | 3, 5, 6 |
| `command/handlers/{entity,attribute,members,key}.ts` | 중간 | 표시 호출, FR-07의 자식에서 고치기와 거부, FR-06 연쇄 | 7 |
| `src/index.ts` | 낮음 | `rolenameNeeds`, `RolenameNeed` | 3 |
| 기존 테스트와 도우미 | 중간 | 5장 "고쳐도 되는 기존 파일"의 표 | 2~7, 9 |
| `docs/specs/core-commands.md` | 낮음 | FR-11의 자리 | 7, 8, 10 |
| `docs/format-v0.md`, `CLAUDE.md`, `docs/stage1-backlog.md` | 낮음 | FR-12, F04 상태 줄 | 10 |
| `docs/plans/core-relationships.md` | 낮음 | 체크박스와 7장. 각 단계의 커밋에 넣는다 | 전부 |

지우는 파일은 없다. 저장소 밖: `docs/handoff/`의 기준선 다섯(결정 10), `packages/*/dist`(관문마다 지우고 다시 만든다).

**되돌리기**: 브랜치를 지우지 않는다(스펙, 분석, 계획, 결정 기록이 여기 있다). 커밋 전에는 고친 추적 파일을 `git restore --staged --worktree -- <경로>`로 되돌리고 새 파일은 경로를 하나씩 지정해 지운다. 커밋 뒤에는 구현 커밋을 뒤에서부터 `git revert`한다. 단계 4의 커밋까지는 F03의 명령 동작이 바뀌지 않으므로(단계 3의 공개 함수 하나만 는다) 단계 5 이후만 되돌려도 F03과 같은 동작이다.

## 4. 구현 순서

모든 단계는 5장의 "단계 관문"과 "그대로인 것" 증명을 통과하고 커밋 하나로 끝난다. 이 파일의 체크박스와 7장 기록은 그 단계의 커밋에 넣는다. 시간 테스트 15번은 5장이 정한 단계에서만 돌린다. 일정의 목표: 첫날 단계 0~2, 둘째 날 3~4, 셋째 날 5~7, 넷째 날 8~10. 넘길 것 같으면 범위나 조건을 줄이지 말고 알린다.

### 단계 0: 기준선

**목표**: 리뷰받은 스펙과 계획이 한 커밋에 있고 기준선 다섯이 있다. 구현 커밋은 없다. · **위험**: 낮음 · **상태**: ✅ 완료

- [x] 0.1 **(리드, 다른 어떤 일보다 먼저)** 고친 `docs/specs/core-relationships.md`, `docs/decisions/core-relationships.md`, 이 계획을 경로로 스테이징해 **한 커밋**으로 올린다(`Add the F04 plan and the reviewed spec`). 구현자는 이 커밋이 있기 전에 시작하지 않는다(결정 11).
- [x] 0.2 저장소 루트에서 실행한다(Bash 4.4 이상). 종료 상태가 0이 아니면 멈추고 알린다(브랜치를 바꾸지 않는다).

  ```bash
  (set -euo pipefail
   br=$(git branch --show-current)
   test "$br" = feature/core-relationships
   mkdir -p docs/handoff
   t=$(mktemp -d)
   docs=(docs/specs/core-relationships.md docs/plans/core-relationships.md)
   s=docs/handoff/core-relationships-spec.txt
   if [ ! -e "$s" ]; then
     git diff --quiet HEAD -- "${docs[@]}"
     git diff --cached --quiet HEAD -- "${docs[@]}"
     git rev-parse --verify HEAD > "$t/spec"
     mv "$t/spec" "$s"
   fi
   h=docs/handoff/core-relationships-base.txt
   if [ ! -e "$h" ]; then
     git rev-parse --verify --quiet 'main^{commit}' > /dev/null
     git merge-base HEAD main > "$t/base"
     test -s "$t/base"
     mv "$t/base" "$h"
   fi
   base=$(cat "$h")
   git rev-parse --verify --quiet "$base^{commit}" > /dev/null
   git cat-file -e "$base:packages/core/src/command/editor.ts"
   b=docs/handoff/core-relationships-spikes-before.sha256
   if [ ! -e "$b" ]; then
     find spikes -type f -print0 | sort -z | xargs -0 -r sha256sum > "$t/files"
     find spikes -type l -printf '%p -> %l\n' | sort > "$t/links"
     cat "$t/files" "$t/links" > "$t/spikes"
     test -s "$t/spikes"
     mv "$t/spikes" "$b"
   fi
   l=docs/handoff/core-relationships-f03-tests.list
   if [ ! -e "$l" ]; then
     git ls-tree -r --name-only "$base" -- packages > "$t/tree"
     grep -E '(\.test\.ts$|^packages/core/src/testing/)' "$t/tree" > "$t/list"
     test -s "$t/list"
     mv "$t/list" "$l"
   fi
   for x in "$s" "$h" "$b" "$l"; do git check-ignore -q "$x"; done
   rm -rf "$t")
  ```

- [x] 0.3 5장의 단계 관문을 한 번 돌린다. `docs/handoff/core-relationships-baseline.txt`가 **없을 때만** 테스트 파일 수, 테스트 수, `pnpm test` 시간, 목록 파일의 줄 수, 두 해시를 그 파일에 적는다. 같은 값은 단계 1의 커밋에서 7장에 적는다.

### 단계 1: F03 바탕

**목표**: 작업 상태가 관계·서브타입·엣지를 안전하게 고칠 수 있고, 하위 명령의 시작 사실을 기록하며, 처리가 `validation`으로 거부할 수 있고, 정규형 데이터 함수가 있다. **동작은 그대로다: 기존 테스트 파일을 하나도 고치지 않는다.** 새 기록은 F03의 길(링크가 이미 있는 모델 포함)에서 결과와 센 일을 바꾸지 않는다.
**위험**: 높음 · **상태**: ✅ 완료 · **요구사항**: FR-03(시작 상태), FR-06(사본, 엣지), FR-09(정규형) · **AC**: 없음(AC-09의 정규형 문장을 먼저)

- [x] 1.1 **테스트**: `command/working-links.test.ts`, `describe('작업 상태: 관계와 서브타입')`. 관계·서브타입 항목의 더하기·바꾸기·빼기와 `positions('relationships' | 'subtypes', id)`. **링크 항목 안의 기록은 고치기 전에 사본이 된다**(FR-06): 관계의 `physical`과 `cardinality`, 서브타입의 `members`와 멤버 하나하나. `removeEdges(ids)`: 처음 쓸 때만 그 배치의 `edges`를 복사하고, 비게 된 `edges`는 키째 지우며, 한 엣지가 두 배치에 있으면 둘 다 빠지고, 일이 ID 수 × 배치 수다(하한 먼저). 깊이 얼린 예제에서 도우미마다 실행해도 던지지 않고 시작 모델이 스냅숏과 같다. 노드만 고치는 배치 변경(F03의 길)은 `edges`를 복사하지 않고 센 칸이 전과 같다. **구현**: `working.ts`, `work.ts`(결정 3).
- [x] 1.2 **테스트**: `command/working-start.test.ts`, `describe('작업 상태: 하위 명령의 시작 사실')`. 기록하는 것은 FR-03 "시작 상태"의 사실이다: 그 하위 명령에서 처음 바뀌거나 지워진 링크(관계, 멤버)의 있었는지·종류·양 끝, 처음 바뀌거나 지워진 속성(이주 속성이든 **보통의 키 속성**이든)의 출처 목록·이름 필드·타입 필드·PK 소속. 사례는 모두 **앞 하위 명령이 그 항목을 이미 소유하게 만든 뒤의 둘째 하위 명령**에서 본다(소유한 객체는 제자리에서 고쳐진다). 둘째 하위 명령 안에서 (가) 같은 속성을 두 번 고침 (나) 같은 관계를 두 번 고침 (다) `physical.name`을 지움 (라) PK에서 속성을 빼고, PK의 `attributes`를 바꾸고, PK를 지움 (마) 이미 소유한 서브타입의 멤버를 고치고 뺌 (바) 배치의 노드만 고침 (사) 링크가 있는 예제에서 F03 명령만 실행. 그 뒤에도 답(값, 출처 목록, PK 소속, 링크의 사실)이 **처음의 것**이다. 기대값은 "첫 하위 명령만 실행한 다른 편집기의 모델"에서 읽는다(독립 참조). 단일 명령에서는 `working.start`에서 읽은 것과 같다. `beginSubCommand()`가 기록을 비운다. (바)와 (사)에서 센 일이 기록이 없을 때와 같다. **구현**: `working.ts`, `editor.ts`가 하위 명령마다 `beginSubCommand()`를 부른다.
- [x] 1.3 **테스트**: `command/handler-refusal.test.ts`, `describe('처리의 거부')`. 레지스트리를 바꿔치기해 `validation`을 돌려주는 처리: 결과가 `validation`, `issues`가 `[]`, 모델이 전과 `toBe`이고 묶음에서는 `index`와 `commands[<i>]: ` 접두가 붙는다(부록 B 머리말). **구현**: `find.ts`의 `Refusal.code`.
- [x] 1.4 **테스트**: `model/canonical-data.test.ts`, `describe('정규형 데이터')`. 예제의 항목 29개와 생성한 항목(다섯 목록, 기본값과 빈 선택 키가 섞인 것, 값 `yes`·`NO`·`-0`·`1:30`·`=`, `ext`의 `__proto__` 키)마다 `canonicalData`의 결과가 `serializeItem`의 글을 다시 읽은 데이터와 깊이 같고(`-0`은 `Object.is`), 그것을 스키마로 본 답이 그 글을 `loadModel`이 받는지와 같다. `cardinality: { parent: one }`이 적힌 다대다는 메모리 데이터로는 스키마를 어기고 정규형으로는 지킨다. **구현**: `model/canonical-data.ts`(내보내지 않는다).
- [x] 1.5 **깨뜨려 확인할 것**: (1) `removeEdges`가 `edges`를 복사하지 않음 (2) 멤버를 시작 모델의 `members`에 넣음 (3) 관계의 `physical`이나 `cardinality`를 복사하지 않음 (4) 빈 `edges`를 `{}`로 남김 (5) `removeEdges`의 `noteWork`를 지움 (6) **사전 이미지를 쓸 때마다 덮어씀**(1.2의 (가)·(나)가 한 하위 명령 안의 두 번 쓰기로 잡는다) (7) `beginSubCommand`가 기록을 비우지 않음 (8) 속성의 사전 이미지에 PK 소속이나 출처 목록을 빼먹음 (9) 이주 속성만 기록하고 보통의 키 속성을 빼먹음 (10) `canonicalData`가 기본값 키를 남김 (11) `canonicalData`가 `out[key] = v`로 키를 만듦.
- [x] 1.6 **검증**: 단계 관문, 증명(`changed`는 빈 목록). 커밋(`Prepare the working state for relationships and subtypes`).

### 단계 2: 찾기와 뿌리

**목표**: 링크를 한 꼴로 보고, 맞출 수 있는지와 고른 키를 답하고, 링크 색인과 뿌리 걷기가 있다.
**위험**: 낮음 · **상태**: ✅ 완료 · **요구사항**: FR-01(찾기), FR-02, FR-05(뿌리), FR-07(살아 있는 쌍), FR-10 · **AC**: 없음(AC-11의 사슬과 기억을 먼저)

- [x] 2.1 **테스트**: `command/sync/links.test.ts`, `describe('링크와 맞출 수 있음')`. FR-02의 조건 (1)~(4)를 하나씩 어긴 표, 고른 키(`parentKey`가 있을 때와 없을 때, `alternate`가 아닌 키도 고른다), 다대다는 빈 키, 멤버는 식별 링크, 선택 관계, 링크의 `scope`(멤버는 묶음의 것). FR-08 표의 첫 두 행과 넷째 행. **살아 있는 쌍과 낡은 출처**(FR-07): 링크가 없음, 겹침, 맞출 수 없음, 다대다(금지된 `parentKey`가 적힌 것 포함), 원본이 고른 키에 없음마다. **구현**: `sync/links.ts`.
- [x] 2.2 **테스트**: `command/working-link-index.test.ts`, `describe('작업 상태: 링크 색인')`. ID별·부모별·자식별 색인이 처음 물을 때 한 번 만들어진다(`'link-index'` 1번, 칸은 관계 수 + 멤버 수. 묻지 않으면 0번). **색인이 살아 있는 뒤의 정해진 순서**(관계 더하기, 그 관계 빼기, 같은 ID로 다시 더하기, 양 끝을 바꾼 항목으로 갈아 끼우기, 멤버 넣기·빼기, 마지막 멤버를 뺀 묶음 지우기)의 걸음마다 세 색인이 "칸에서 다시 만든 것"과 같고, 그 일은 `'link-update'`로만 세어진다. 씨앗을 고정한 무작위 200걸음은 덧붙이는 확인이다. 관계와 멤버가 같은 ID이면 그 ID에 둘이 있다. **모양이 틀린 항목**(`members: null`인 서브타입, `parent`가 글이 아닌 관계, 멤버가 객체가 아닌 것)이 든 모델에서 색인 만들기가 던지지 않고 그 항목만 빠진다. **구현**: `working.ts`.
- [x] 2.3 **테스트**: `command/sync/roots.test.ts`, `describe('뿌리')`. 자기가 뿌리, 사슬, 두 경로로 같은 뿌리(있다), 경로마다 다른 뿌리(없다), 서로 이주했다고 적은 두 속성(없다, 던지지 않는다), 링크나 원본이 하나로 찾아지지 않음(없다), 길이 2000의 사슬(스택이 넘치지 않는다). **맞추는 중인 E의 묶음**(FR-05): 옛 출처 목록으로는 뿌리가 없고 떼어 낸 묶음으로는 뿌리가 있는 속성에서, 묶음을 준 물음과 주지 않은 물음의 답이 다르고 한쪽의 기억이 다른 쪽에 쓰이지 않는다. 기억: 같은 물음의 둘째는 `'root'`가 0칸이고, 세대를 올리면 위쪽 속성의 출처가 바뀐 뒤 아래쪽 속성의 답이 새것이다. 처음 걷는 일은 사슬 길이에 선형이다(n과 2n, 하한 n, 비 2.2 이하). **구현**: `sync/roots.ts`.
- [x] 2.4 **테스트**: `command/find-links.test.ts`, `describe('관계와 서브타입 찾기')`. 부록 B의 대상 문구(`not-found` 셋, `ambiguous-target` 둘)와 겹친 링크 ID 문구(관계끼리, 멤버끼리, 관계와 멤버)를 글자 그대로. **구현**: `find.ts`. `source-guard.test.ts`의 보는 파일 단언에 `sync/links.ts`, `sync/roots.ts`를 더한다.
- [x] 2.5 **깨뜨려 확인할 것**: (1) PK가 둘인 부모를 첫 PK로 맞출 수 있다고 봄 (2) 자식 PK 수의 조건 (4)를 뺌 (3) 고른 키가 `parentKey`를 무시 (4) 키가 적은 속성이 부모에 없어도 맞출 수 있다고 봄 (5) 다대다의 출처를 살아 있는 쌍으로 봄 (6) 뿌리의 고리 판정을 전역 방문 집합으로 (7) 세대를 올려도 기억을 버리지 않음 (8) 묶음을 준 물음에 옛 목록의 기억을 돌려줌 (9) 관계를 뺄 때 자식별 색인을 고치지 않음(정해진 순서의 "빼기" 걸음이 잡는다) (10) 갈아 끼울 때 옛 부모의 색인에 남김 (11) `'root'`·`'link-index'`·`'link-update'`의 `noteWork`를 지움 (12) 멤버를 링크 ID 공간에서 뺌 (13) 색인이 `members`를 확인 없이 읽음.
- [x] 2.6 **검증**: 단계 관문, 증명(`changed`에 `source-guard.test.ts`). 커밋(`Add link views, the link index and root lookup`).

### 단계 3: `맞추기(E)` 순수 함수와 `rolenameNeeds`

**목표**: `reconcile`이 스냅숏에서 E의 이주 속성 전체를 정한다(편집기도 작업 상태도 쓰지 않는다). 같은 함수와 관계의 ID 함수 위에 `rolenameNeeds`가 있다.
**위험**: 중간 · **상태**: ✅ 완료 · **요구사항**: FR-01(관계 ID), FR-02(언 속성), FR-03 1~7, FR-05, FR-08, FR-11(공개 이름) · **AC**: 없음(AC-02, AC-05, AC-07, AC-10, AC-15를 함수 수준에서 먼저) · **독립 리뷰 대상**

`reconcile(input)`은 입력을 고치지 않고 "바뀐 것 없음" 또는 E의 새 `attributes`·`keys` 목록(바뀌지 않은 항목은 같은 객체)과, 키나 키 속성이 바뀌었는지, PK 수가 둘 이상에서 하나 이하가 됐는지, 출처 목록이 바뀌었는지, 갈린 대상, 만들지 않은 쌍(결정 7)을 돌려준다. 다른 모양이 낫다고 보면 표 테스트가 끝의 `attributes`·`keys`를 `toEqual`로 단언할 수 있는 한 바꿔도 되고 7장에 적는다.

- [x] 3.1 **도우미**: `testing/link-models.ts`(손으로 만든 관계·서브타입 항목, PC, 사슬, 마름모, 모든 PK가 `name`이 같은 `id`인 엔터티 셋), `testing/stripped-example.ts`(결정 5)와 `testing/stripped-example.test.ts`(`validateModel`의 결과가 스펙 6장의 `R09` 하나).
- [x] 3.2 **테스트**: `command/sync/reconcile.test.ts`, `describe('맞추기(E)')`. FR-03의 1~7마다, FR-05의 줄마다, FR-08 표의 행마다 사례를 두고 끝의 `attributes`와 `keys`를 `toEqual`로 단언한다. 순서가 뜻인 곳은 **출처 배열의 순서와 객체의 키 순서를 따로 단언한다**(`toEqual`은 키 순서를 보지 않는다. `Object.keys`를 견준다). 꼭 있어야 하는 사례:
  - **순서**: 들어오는 링크를 섞어 넣어도 결과가 같다. 고른 키가 사전 역순(`[nm, id]`)이고 그 사이의 쌍 하나에 새 롤네임이 있을 때 새 대상들이 쌍 순서의 제자리에 있다. 있던 묶음에 더 작은 ID의 링크가 합쳐지면 `migratedFrom`이 다시 정렬된다(AC-07 "출처의 순서"). 키 안의 자리가 바뀌면 출처가 다시 정렬된다.
  - **언 속성**: (가)·(나)·(다)마다, 녹이면 값·출처·PK 소속이 **모두** 달라질 대상이 그 셋 모두 그대로다. 없는 링크의 출처는 떼어진다. 얼지 않은 속성의 같은 쌍 두 번은 하나가 되고 언 속성의 것은 남는다.
  - **있는 대상과 롤네임**: 묶음이 빈 속성은 사용자 키에서도 빠지고 빈 키가 지워진다. **지우기가 새 대상의 ID 정하기보다 먼저다**(3회차 결정 5): 한 맞추기에서 `c.x`가 지워지고 같은 ID를 받을 새 쌍이 생기면 새 대상이 `x`를 다시 쓴다(`x_2`가 아니다). 롤네임이 묶음에서 떨어져 나온다. 있던 대상에 다른 롤네임 `id`를 주면 부록 B의 `id-taken`이다. `clearRolenames`와 `rolenames`가 한 쌍에 있으면 `rolenames`가 남는다. 관계의 롤네임은 이름 필드를 갈아 끼운다(`term`을 지우고, 주지 않은 `physical.name`을 지운다). 자기 참조는 롤네임 없이 만들지 않는다. **식별인 자기 참조**: 고른 키가 PK이면 대상이 다시 쌍이 되고, `parentKey`로 고른 대체 키가 그 컬럼을 갖지 않으면 "바뀐 것 없음"에 닿는다(FR-05).
  - **합치기**: 네 조건(롤네임 아님, 같은 뿌리, 같은 이름, 같은 이름 필드·타입 필드)과 후보가 여럿인 경우, FR-03의 5의 한 번뿐인 확인(물린 쌍은 만들지 않고 PK를 다시 구한다).
  - **PK**: 넣기, 없으면 만들기, "시작 상태에 식별 출처가 있던 것만" 빼기, 빈 PK 지우기, PK 수의 전환이 결과에 실림.
  - **값**: 표의 네 줄(롤네임 대상과 아닌 것). **정규형**: 키 순서만 다른 `type`은 바뀐 것이 아니고(결과가 "바뀐 것 없음"), 사본의 키는 스키마 순서이며, `physical.types`는 키 순서가 다르면 바뀐 것이다. 객체 값은 원본과 다른 객체다. 갈린 대상은 6만 건너뛰고 출처와 PK는 정해진다. 그 밖에: 입력이 같으면 "바뀐 것 없음", 입력이 깊이 얼어 있어도 던지지 않음, `'reconcile'`이 본 칸만큼 세어짐(하한 사례 하나).

  **구현**: `sync/reconcile.ts`, `sync/values.ts`(정규형 견주기와 사본). 보는 파일 단언에 더한다.
- [x] 3.3 **독립 참조 1(예제, 필수)**: 같은 파일 `describe('맞추기(E): 예제와 견주기')`. (가) 예제의 엔터티 10개는 저마다 고정점이다. (나) 벗긴 예제의 엔터티에 예제의 링크와 부록 D 2·5·6의 롤네임을 주고 자식마다 한 번 맞추면, 이주 속성의 집합이 예제의 것과 깊이 같고(ID, 값, 출처) PK의 구성이 같으며 새 속성이 목록의 끝에 쌍 순서로 있다. 기대값은 예제 파일에서 읽는다.
- [x] 3.4 **독립 참조 2(순진한 구현)**: `testing/naive-sync.ts`. 모델 전체를 훑어 FR-02~FR-05를 옮긴 작은 참조(색인·기억·`working.ts` 없음, `sync/`의 코드를 가져오지 않음). 분석 머리말의 `engine.mjs`가 **남아 있으면** 옮겨 쓰되 지금 스펙에 맞춘다(경로 위의 고리, 합치기의 값 같음과 끝 `R05` 확인, 출처 정렬, 정규형 견주기, 지운 뒤에 ID 정하기, 맞추기가 줄인 PK 수의 다시 넣기). **없으면** 스펙만 보고 `reconcile.ts`를 쓰기 전에 쓴다. 이 단계에서는 3.2의 표를 참조에도 돌려 같은 답인지 본다. 반나절을 넘길 것 같으면 줄이지 말고 알린다.
- [x] 3.5 **테스트**: `command/link-ids.test.ts`, `describe('ID 만들기: 관계')`: 재료의 순서(`physical.name`, `name`, `<parent>_<child>`), 관계와 멤버를 합친 이름 공간, `con`은 이유 2, `a_b_2`. 인터페이스를 가짜로 채워 시험한다(F03 계획 결정 7의 방식). **구현**: `ids.ts`(종류 `relationship`. 결정 7. 함수는 테스트가 감시할 수 있게 모듈의 이름 있는 내보내기 하나로 둔다).
- [x] 3.6 **테스트**: `command/rolename-needs.test.ts`, `describe('롤네임 안내')`의 함수 사례(AC-15의 `rolenameNeeds` 문단 가운데 명령이 필요 없는 것). 답의 순서는 키에 적힌 순서, `reason` 둘, 없는 엔터티·PK 없는 부모·다대다·`null`인 모델·모양이 틀린 항목에 던지지 않고 `[]`. **링크의 ID**: 있던 `m`(`q` → `c`)의 대상이 없고 `q.x`와 `p.x`의 이름이 같고 뿌리가 다르며 `c`가 빈 모델에서, `id: 'a'`이면 `needed`가 없고 `id: 'z'`이면 있다. `id`를 주지 않으면 3.5의 함수가 낸 ID로 셈한 답이다(그 ID를 직접 준 답과 같다). **그 링크의 쌍만**: 있던 비식별 `b` → `a`가 있는 모델에서 식별 `a` → `b`를 물으면 `needed`가 없다(있던 링크에 생기는 필요는 답하지 않는다). **진짜 합치기**: 같은 뿌리로 합쳐지는 쌍(AC-07 합성의 `s_k`)은 `needed`가 아니고, 뿌리가 다른 같은 이름은 `needed`다. **제안**: 논리명과 물리명의 규칙. 부모의 이름이 `P`, 키 속성의 이름이 `ID`와 `P ID`, `c`가 `ID`를 가진 모델에서 첫 쌍의 제안이 `P ID 2`다(둘째 쌍이 `P ID`로 이주된다). 이름이 같은 두 원본의 제안이 서로 다르다. 자식의 속성 순서만 뒤섞은 모델에서 제안이 같다. `self-reference`에는 제안이 없다. 예제에서 관계를 하나씩 뺀 모델과 `id` 셋의 모델에서, 링크마다 답의 `needed`가 "그 링크 항목을 데이터로 넣고 자식을 `reconcile`한 결과에서 대상이 생기지 않은 쌍"과 같다. `packages/cli/src/core-entry.test.ts`에 공개 이름 둘. **구현**: `sync/needs.ts`(결정 7), `types.ts`의 `RolenameNeed`, `src/index.ts`. `rolenameNeeds`는 모델만 받으므로 편집기의 `reservedFiles`와 처음 경로는 모른다. 그것들이 ID를 바꾸는 경우는 부르는 쪽이 `id`를 준다(스펙의 `id?`. 6장 위험 9).
- [x] 3.7 **깨뜨려 확인할 것**: (1) 언 속성을 맞춤(값만, 출처만, PK만 따로 세 번) (2) 쌍의 순서를 링크 ID 역순이나 입력 순서로 (3) 합칠 때 출처를 끝에 붙이고 정렬하지 않음 (4) PK에서 뺄 때 시작 상태를 보지 않음 (5) 뿌리가 달라도 이름만 같으면 합침 (6) 롤네임 대상에 합침 (7) 끝 PK의 `R05` 확인을 뺌 (8) `nullable`을 "모든 출처가 필수"로 계산 (9) E의 `scope`가 `logical`인데 속성 `scope`를 적음 (10) `type`을 원본과 같은 객체로 넣거나 키 순서를 원본대로 옮김 (11) `type`을 키 순서까지 견줌 (12) 갈린 묶음에 첫 원본의 값을 넣음 (13) 식별인 자기 참조를 고른 키와 상관없이 만들지 않음 (14) 새 대상의 ID를 지우기 전에 정함(`x_2`가 된다) (15) 제안을 지금의 자식 이름에만 견줌(이주될 쌍과 앞선 제안을 잡아 두지 않음) (16) 제안이 자식의 속성 순서에 따라 달라짐 (17) `rolenameNeeds`가 `reconcile`을 부르지 않고 이름만 견줌("진짜 합치기"가 잡는다) (18) `rolenameNeeds`가 준 `id`를 무시하거나 ID를 스스로 지음 (19) 있던 다른 링크의 쌍까지 답에 넣음.
- [x] 3.8 **검증**: 단계 관문, 증명(`changed`에 `core-entry.test.ts`). 커밋(`Add reconcile(E) and rolenameNeeds as pure functions`).

### 단계 4: 맞추기 단계

**목표**: 고정점 단계가 편집기에 붙어 있다. 표시가 없으면 아무 일도 하지 않으므로 F03의 동작과 테스트가 그대로다.
**위험**: 중간 · **상태**: ✅ 완료 · **요구사항**: FR-03(시작 상태), FR-04, FR-10 · **AC**: 없음(AC-03, AC-09, AC-11을 먼저) · **독립 리뷰 대상**

- [x] 4.1 **테스트**: `command/sync/phase.test.ts`, `describe('맞추기 단계')`. 손으로 만든 모델의 `Working`에 테스트가 표시를 넣고 단계를 직접 돌린다.
  - **표시**(`marks.ts`의 도우미마다): 링크의 자식, 나가는 링크의 자식 모두, PK가 둘 이상에서 하나 이하가 되면 자신도. 키 속성의 이름 필드와 타입 필드는 **그 속성이 롤네임 속성이든 아니든 둘 다** 본다(`p` → `b` 식별의 롤네임 대상이 `b`의 PK에 있고 `b` → `c`가 있을 때 그 롤네임 속성의 이름이 바뀌면 `c`가 표시된다). 키 속성의 `nullable`·`scope`·`definition`만 바뀐 것은 표시하지 않는다. 표시된 ID의 엔터티가 둘이면 건너뛴다.
  - **고정점**: 사슬의 끝까지 닿는다. 키나 키 속성이 바뀐 엔터티에서만 나가는 자식이 들어간다. 단계 도중에 맞출 수 있게 된 링크가 닿는다. **맞추기가 줄인 PK 수**: AC-09의 그 묶음을 도우미로 옮긴 사례에서 `b`가 다시 맞춰져 `b.x`가 새 값이다. 자기 참조 `id → t1 → t2 → t3`은 맞추기 여러 번으로 끝나고 한 번의 맞추기는 시작할 때 읽은 값만 쓴다. **식별 링크의 고리**(3회차 결정 6): 키의 자람이 한 바퀴를 다 돌 때만 끝나지 않는다. 한쪽은 PK를, 다른 쪽은 대체 키를 고른 두 엔터티의 고리는 고정점에 닿는다.
  - **순서와 시작 상태**: 꺼낸 ID의 기록이 코드 단위 순이다(`e10`이 `e2`보다 먼저). 표시를 넣는 순서를 뒤집어도 결과가 `toEqual`이고, 마름모에서 출처의 순서를 글자 그대로 단언한다. 묶음의 둘째 하위 명령은 자기 시작의 사실을 쓴다(첫 하위 명령이 식별로 바꾼 링크를 둘째가 비식별로 되돌리면 대상이 PK에서 빠진다).
  - **끝남**: 바꿔치기한 `reconcile`이 N번(N = 시작 상태의 속성 수 + 링크 수 + 1) 뒤에 멈추면 성공이고 한 번 더 필요하면 부록 B의 끝나지 않는 이주 문구다. 따로따로 다시 맞춰지는 두 엔터티가 저마다 N번까지 된다(한도는 엔터티마다). 그 사례에서 `'guard-count'`가 정확히 1번이고(횟수가 링크 수 + 1을 넘은 뒤), 넘지 않는 단계에서는 0번이다.
  - **끝의 확인**: **갈린 묶음과 언 속성의 어긋남이 한 단계에 함께 있는 사례**에서 문구가 갈림의 것이다. 단계 중에 갈렸다가 끝에 같아지거나 지워지거나 언 대상은 거부가 아니다. 언 속성은 "시작에는 같았고 지금은 다른" 출처만 거부하고(시작부터 달랐던 것은 통과), 보통의 원본이 바뀐 경우의 "시작"은 1.2가 기록한 그 원본의 옛 값이다. 여럿일 때의 첫 것과 문구를 글자 그대로. 거부면 `issues`가 `[]`다.
  - **뿌리 기억**: 한 단계의 두 맞추기 사이에서, 앞 맞추기가 출처를 바꾼 속성을 지나는 뿌리를 뒤 맞추기가 새로 구한다(낡은 기억이면 합치기의 답이 달라지는 사례).
  - **낡은 멤버 색인**: `Working`의 속성·키 색인을 먼저 데운 뒤 맞추기가 그 엔터티의 `attributes`와 `keys`를 바꿔 넣고, 이어서 F03의 찾기와 고치기(새 이주 속성, 자리가 밀린 옛 속성, 지워진 속성의 ID)를 한 결과가 옳고 그 엔터티의 사전 이미지가 처음의 것이다.
  - **일**: 표시가 없으면 `reconcile` 0번, 색인 만들기 0번, 새 종류의 `noteWork` 0번. 길이 n의 사슬 전파에서 `'reconcile'`이 하한(맞춘 엔터티 n × 2 이상)을 넘고 n과 2n의 비가 2.2 이하다. 바뀐 엔터티에서 같은 자식으로 가는 링크 n개는 `'reconcile'`에 n 이상으로 세어진다.
- [x] 4.2 **테스트**: `command/sync/phase-random.test.ts`, `describe('맞추기 단계: 참조와 견주기')`. 고정한 씨앗 20개의 작은 모델(엔터티 6개, 링크 8개 이하. 자기 참조, 합성 키, 깨진 링크 포함)과 무작위 표시에서 단계의 끝 모델이나 거부가 3.4의 참조와 같다. 시간 단언은 없다.
- [x] 4.3 **테스트**: `command/phase-editor.test.ts`, `describe('편집기와 맞추기 단계')`. 예제에 F03의 표본 명령을 실행하면 `reconcile`이 0번 불린다(감시). 단계가 던지면 그 하위 명령의 `internal`이다(묶음에서는 `index`). **구현**: `sync/phase.ts`(큐는 이진 힙과 들어 있음 집합), `sync/marks.ts`, `sync/start.ts`, `working.ts`(결과 넣기 도우미가 그 엔터티의 멤버 색인을 버린다), `editor.ts`. 보는 파일 단언에 셋을 더한다.
- [x] 4.4 **깨뜨려 확인할 것**: (1) 처리가 PK를 하나 이하로 만들었을 때 자신을 표시하지 않음 (2) **맞추기가** PK를 하나 이하로 만들었을 때 다시 넣지 않음 (3) 롤네임인 키 속성의 표시를 타입 필드로만 견줌 (4) 큐를 넣은 순서로 꺼냄 (5) 끝남 한도를 하나 줄이거나 늘림 (6) 한도를 모든 엔터티의 합으로 셈 (7) 키 속성의 값만 바뀌었을 때 나가는 자식을 넣지 않음 (8) 바뀐 것이 없어도 나가는 자식을 넣음 (9) 시작 사실을 `execute`의 시작 모델에서 읽음 (10) 맞추기가 출처를 바꿔도 뿌리 기억을 버리지 않음 (11) 갈림을 단계 도중에 바로 거부 (12) 끝의 두 확인의 순서를 바꿈 (13) 언 속성의 확인이 시작 상태와 견주지 않음 (14) 결과를 넣고 멤버 색인을 버리지 않음 (15) 속성 수를 단계마다 미리 세거나 넘을 때마다 다시 셈 (16) 식별 링크의 고리를 그래프만 보고 미리 거부(PK와 대체 키의 고리가 거부된다).
- [x] 4.5 **검증**: 단계 관문, 증명, F03 시간 테스트 15번. 커밋(`Run the reconcile phase after each sub-command`).

### 단계 5: 관계 처리

**목표**: `relationship.create`·`update`·`delete`가 있고 종류가 20이다. 롤네임이 빠진 거부가 F04의 문구로 나온다.
**위험**: 중간 · **상태**: ✅ 완료 · **요구사항**: FR-01, FR-05(조건, 문구), FR-06, FR-07 · **AC**: AC-02를 닫는다(AC-01, AC-04, AC-06, AC-07, AC-10, AC-15를 먼저)

- [x] 5.1 **테스트**(스키마, 타입, 등록, 처리는 이 단계에 함께. 결정 2): `schemas.test.ts` "명령 스키마"(20종, 분석 3.2의 동기화 갈래), `testing/commands.ts`의 표본 셋과 AC-01의 `invalid-command` 사례(관계의 것), 종류 수를 적어 둔 곳을 17 → 20으로(`handlers.test.ts`, `undo-roundtrip.test.ts`, `core-entry.test.ts`, 그리고 `serializable.test.ts`·`hostile.test.ts`에 수가 적혀 있으면 그곳).
- [x] 5.2 **테스트**: `paths.test.ts`의 `listReservedFiles` 셋(네 폴더. FR-11), `m2m-subtype.test.ts` "ID와 경로"의 관계 사례(`reservedFiles`와 `a_b_2`). **같은 ID 함수**: `ids.js`의 3.5의 함수를 감시해(`vi.mock`으로 원래 구현을 감싼다) `id` 없는 `relationship.create`가 **그 함수 객체**를 한 번 부르고 그 반환값이 결과의 `id`임을 단언한다(결과가 같은 것만으로는 구현이 둘인지 알 수 없다). **구현**: `ids.ts`(종류 `subtype`, `member`), `paths.ts`, `working.ts`(이름 공간과 파일 공간이 3.5의 인터페이스를 채운다).
- [x] 5.3 **테스트**: `migration.test.ts` "이주 규칙"(AC-02 전부. `self-reference` 문구 포함), `relationship-delete.test.ts` "관계 삭제"(관계의 행과 교체. 한 엣지가 두 배치에 있는 사례), `kinds.test.ts`·`unification.test.ts`(관계 명령만으로 되는 사례), `m2m-subtype.test.ts`(다대다), `link-refusals.test.ts`(결정 6: 관계와 롤네임의 행, 갈림, 바꿔치기로 일으킨 끝나지 않는 이주, 관계 명령의 찾는 순서, FR-05의 조건 순서: `clearRolenames` 먼저, `Object.keys` 순서, `not-found` → `ambiguous-target` → 고칠 수 없는 속성).
  - **식별 링크와 고리**(AC-06, 3회차 결정 6): 식별인 자기 참조는 PK를 고르면 거부, 대체 키를 고르면 성공이다. 한쪽이 PK, 다른 쪽이 대체 키를 고른 두 엔터티의 식별 고리는 성공하고, 둘 다 PK를 고르면 거부다.
  - **맞출 수 없는 식별 링크의 전환**(FR-07, 3회차 결정 1): 링크를 맞출 수 없거나 그 대상 가운데 언 것이 있을 때 `kind`를 식별에서 다른 것으로 바꾸는 `relationship.update`는 `validation`(고칠 수 없는 속성 문구)이고 모델이 전과 `toBe`다. `[부모의 PK를 지움, 비식별로 바꿈, PK를 다시 만듦]`의 `batch`는 둘째 하위 명령에서 거부되고(`index` 1), 전환을 PK가 온전할 때 하는 순서의 `batch`는 성공한다. 거울 사례(맞출 수 없는 채 식별로 바꿈, 언 대상을 가진 식별 링크의 삭제)는 스펙이 정한 결과를 사례 하나씩으로 고정한다.
  - **롤네임 문구**(`rolename-needs.test.ts`, 결정 8. AC-15의 문구 사례 가운데 멤버를 뺀 것): `name-clash`와 제안, ` (and <n> more)`, `self-reference`. **끝의 `issues`로만 정한다**: (가) 겹치는 `r`을 만들고, 지우고, PK 없는 부모로 다른 관계를 만드는 `batch`는 F03의 문구다. (나) 필요한 쌍 둘 가운데 하나만 뒤 명령이 채운 채 거부되는 `batch`는 남은 하나만 적고 ` (and …)`가 없다. (다) 걸리는 관계를 지우고 같은 `id`로 걸리지 않는 관계를 만든 뒤 다른 이유로 거부되는 `batch`는 F03의 문구다. (라) **순서 셋이 모두 다른 사례**: 자식 `z`로 가는 관계를 `id: a_rel`로 먼저, 자식 `a`로 가는 관계를 `id: z_rel`로 나중에 만든 `batch`(둘 다 겹침)는 `a`의 쌍(`z_rel`)을 적는다(만든 순서와 `issues`의 파일 순서는 `a_rel`이 먼저이고 자식 ID 순서만 `a`가 먼저다). (마) 오류가 있던 모델에서 돌려주지 않는 옛 `R04`의 쌍은 문구에 들지 않는다. 문구의 거부에는 `index`가 없고 `issues`는 F03 그대로다.
  - **`rolenameNeeds`와 맞음**(3회차 결정 2): **오류 없는 모델**(`id` 셋의 모델, 예제에서 관계 하나를 빼고 그 이주 속성도 뺀 것 가운데 오류가 0개인 것)에서는 링크마다 답이 롤네임 없는 `relationship.create`의 결과와 맞는다(`needed`가 없으면 성공, 있으면 `validation`이고 `message`의 속성과 제안이 답의 첫 `needed` 항목과 같다. `id`를 준 것과 주지 않은 것 둘 다). **오류가 남는 모델**(자기 참조 관계를 뺀 예제: `R02` 하나가 남는다)에서는 거부를 단언하지 않는다(F03의 수 규칙이 1 → 1을 받는다). 결과의 `issues`에 그 링크의 쌍마다 `R04` `found 0`이 있는지가 답의 `needed`와 쌍마다 같음을 단언한다. 제안이 있는 쌍의 제안을 그대로 주면 그 쌍들이 만들어진다. 3.6의 "그 링크의 쌍만" 모델에서는 답에 `needed`가 없는데 명령은 있던 링크의 쌍으로 거부된다.
  - **감시로 보는 것 셋**. 표시하지 않는 수정: `set.verbPhrase`, RI 값, 선택 여부를 바꾸지 않는 `set.cardinality`에서 `reconcile`이 0번이고, 고칠 수 있는 어긋난 대상(`R06` 1개)이 있는 모델에서 그 수정 뒤에도 어긋남이 남는다. 롤네임 입력이 새지 않음: 한 `batch`에서 롤네임을 주며 만든 관계를 지우고 같은 ID로 롤네임 없이 다시 만들면 뒤의 것은 롤네임 대상이 아니다. 겹친 링크 ID는 먼저: 거부된 명령에서 `working.ts`의 고치는 도우미가 한 번도 불리지 않는다.

  **구현**: `schemas.ts`, `types.ts`, `registry.ts`, `handlers/links.ts`, `handlers/relationship.ts`, `editor.ts`(결정 8). 보는 파일 단언에 더한다.
- [x] 5.4 **깨뜨려 확인할 것**: (1) 생성이 자식을 표시하지 않음 (2) 삭제가 엣지를 빼지 않거나 첫 배치에서만 뺌 (3) `set.verbPhrase`가 자식을 표시 (4) 선택 여부를 바꾸는 `set.cardinality`가 표시하지 않음 (5) 롤네임 입력이 다음 하위 명령까지 남음 (6) 한 쌍에 둘 다 있을 때 `clearRolenames`가 이김 (7) `rolenames`를 `clearRolenames`보다 먼저 검사 (8) 겹친 링크 ID 검사를 항목을 고친 뒤에 함 (9) 다대다가 이주함 (10) 언 속성이 하나뿐인 대상인 쌍에 롤네임을 받음 (11) `set.kind`의 조건부 규칙을 `set`에 적용하지 않음 (12) 맞출 수 없는 식별 링크의 전환을 받음(자식의 PK에 주인 없는 컬럼이 남는다) (13) 롤네임 문구가 첫 쌍을 만든 순서나 `issues`의 순서로 고름((라)가 둘 다 잡는다) (14) 문구를 단계가 건너뛴 기록으로 만듦((가)·(나)·(다)가 잡는다) (15) 돌려주지 않는 `R04`의 쌍을 셈 (16) 롤네임 문구의 거부에 `index`를 붙이거나 `issues`를 비움 (17) 처리가 3.5의 함수 대신 같은 규칙의 ID 코드를 따로 가짐(5.2의 감시가 잡는다).
- [x] 5.5 **검증**: 단계 관문, 증명. 커밋(`Add the relationship commands`).

### 단계 6: 서브타입 처리

**목표**: 서브타입 명령 여섯이 있고 `commandSchemas`가 26종이다.
**위험**: 중간 · **상태**: ✅ 완료 · **요구사항**: FR-01, FR-05(멤버 문구), FR-06, FR-07 · **AC**: AC-04, AC-10, AC-15를 닫는다(AC-01은 먼저)

- [x] 6.1 **테스트**(스키마, 타입, 등록, 처리는 함께): `schemas.test.ts`(26종, `members`·`resync` 갈래), 표본 여섯, 5.1에서 20으로 고친 곳을 26으로. `command/handlers-links.test.ts`, `describe('명령 동작: 관계와 서브타입')`: 깊이 얼린 예제에서 9종의 표본과 섞인 묶음을 실행하고 되돌려도 시작 모델이 그대로다.
- [x] 6.2 **테스트**: `m2m-subtype.test.ts`의 서브타입과 멤버 ID 사례(AC-10 전부. 저장하고 다시 읽기 포함. **이미 이주한 멤버가 있는 묶음의 `scope` 변경**: `subtype.update`의 `scope: physical` 뒤 멤버 엔터티의 이주 속성에 `scope: physical`이 적히고, `unset` 뒤 지워진다), `relationship-delete.test.ts`의 `subtype.removeMember`·`subtype.delete` 행(AC-04 전부. **멤버 ID의 엣지를 손으로 넣은 배치**에서 그 엣지가 빠지고 묶음 ID나 다른 ID의 엣지는 남는다. 예제의 배치에는 멤버 엣지가 없다. **언 대상을 가진 멤버의 `subtype.removeMember`**는 스펙이 정한 결과다: 3회차 결정 1), `link-refusals.test.ts`(서브타입·멤버의 행, `subtype.create`와 멤버 명령의 찾는 순서, **없는 `subtype`과 겹친 멤버 ID를 함께 가진 멤버 명령은 `not-found`**, 겹친 링크 ID가 `id-taken`보다 먼저), `rolename-needs.test.ts`의 멤버 문구(AC-15 전부). `discriminatorValue`만 바꾼 `subtype.updateMember`와 `subtype.update`의 `completeness`는 `reconcile`이 0번이다(감시). **구현**: `schemas.ts`, `types.ts`, `registry.ts`, `handlers/subtype.ts`, `editor.ts`(멤버 문구). 보는 파일 단언에 더한다.
- [x] 6.3 **깨뜨려 확인할 것**: (1) 만든 멤버 ID를 직접 준 ID보다 먼저 정함 (2) 마지막 멤버를 빼고 빈 묶음을 남김 (3) `subtype.update`의 `scope` 변경이 멤버 엔터티를 표시하지 않음 (4) 멤버를 비식별로 다룸 (5) `before`를 무시 (6) `subtype.delete`가 엣지를 묶음 ID로 뺌 (7) 멤버 ID를 관계와 다른 이름 공간에 둠 (8) `discriminatorValue`만 바꾼 수정이 표시함 (9) 멤버의 겹친 이름에 관계의 `name-clash` 문구를 씀.
- [x] 6.4 **검증**: 단계 관문, 증명. 커밋(`Add the subtype commands`).

### 단계 7: 바뀌는 F03 명령 (부록 C, 사용자 결정 A·B)

**목표**: F03 처리가 표시를 부르고, 이주된 속성의 이름과 `nullable`을 자식에서 고칠 수 있으며, 부록 C의 행마다 적힌 대로 된다. FR-11의 F03 테스트와 F03 스펙이 고쳐져 있다.
**위험**: 중간 · **상태**: ✅ 완료 · **요구사항**: FR-04(표시, 방향), FR-06(`entity.delete`), FR-07, FR-08, FR-11 · **AC**: AC-03, AC-06, AC-07, AC-08, AC-16을 닫는다(AC-01, AC-09, AC-13을 먼저)

- [x] 7.1 **테스트**: `f03-changes.test.ts` "바뀐 F03 명령"(부록 C의 행마다, AC-08의 `written`·`removed`까지). `propagation.test.ts` "전파와 실행 취소"(AC-03 전부. "키 순서만 다른 타입" 포함). `kinds.test.ts`와 `unification.test.ts`의 남은 사례. `broken-links.test.ts` "오류가 있는 모델"((다)를 뺀 사례. "맞추기가 줄인 PK 수"와 "자식의 PK 수" 포함). 덧붙이는 사례:
  - 표시하지 않는 변경(키에 없는 속성의 값, 자리 옮기기, 정의, 키 속성의 `nullable`)은 `reconcile`이 0번이다(감시). **롤네임인 키 속성의 이름 변경**은 아래 자식에 닿는다(4.1의 모델을 명령으로).
  - **부모의 `entity.create`**: 끝이 없던 관계의 부모를 만들면 자식이 한 번 맞춰진다(감시. 결과는 부록 C대로 `R04`가 남는다). **낡은 `scope`**: 엔터티의 `scope`가 `both`일 때 적힌 속성 `scope`가 `entity.update`의 `scope: logical` 뒤에 지워진다.
  - **`entity.delete`의 겹친 ID**: 거부된 명령에서 `working.ts`의 고치는 도우미가 한 번도 불리지 않는다(되돌리기 전의 감시. 결과만 보면 늦은 검사도 같아 보인다).
  - **모양이 틀린 다른 항목**: `members: null`인 서브타입이 든 모델에서 상관없는 엔터티의 `key.update`(색인을 묻는다)가 성공한다.
  - **한 묶음의 낡은 색인**: 자식의 속성을 고치고(색인을 데운다), 부모의 PK를 넓혀 자식에 새 이주 속성이 생기게 하고, 그 새 속성을 `attribute.move`로 옮기고 옛 속성을 고치는 `batch`가 성공하고 결과가 차례로 따로 실행한 것과 같다.
- [x] 7.2 **테스트**: `child-fk.test.ts` "자식에서 고치는 FK"(AC-16 전부), 그리고 `link-refusals.test.ts`에 FR-07의 행 모두와 언 속성이 따라가지 못함(결정 6), FR-07의 보는 순서(타입 필드와 `scope` → 이름 필드 → `nullable`). `child-fk.test.ts`에 덧붙이는 사례(FR-07의 줄마다):
  - **이름은 결과로 정한다**(3회차 결정 4): 두 길(자식의 `set.name`, 같은 이름을 준 `relationship.update`의 `rolenames`)을 결과의 `name`, `term`, `physical.name`, `rolenamed` 넷으로 견준다. 원본에 `term`과 `physical.name`이 있으면 자식의 길은 둘을 남기고 관계의 길은 둘을 지워 결과가 다르고, 원본에 둘이 없으면 넷이 같다. 자식의 다른 속성과 같은 이름도 받는다.
  - **이미 롤네임인 대상**(3회차 결정 3): 이름 변경은 그 속성에 적히고, 원본과 같은 이름으로 고쳐도 `rolenamed`가 남는다(뒤의 부모 이름 변경이 닿지 않는다). **조건은 롤네임 대상에도 차례로 다 본다**: 언 속성이면 고칠 수 없는 속성 문구, 없는 관계를 적은 출처를 가진 롤네임 `c.x`의 `set.name`은 낡은 출처 문구다. 이주된 속성의 `definition`·`note`·`ext` 변경은 조건을 보지 않는 보통의 F03 편집이다(낡은 출처가 있어도 된다). **이름을 고치고 지우기**: 시작할 때 롤네임이 아니고 원본과 맞아 있던 속성에서 이름을 고치고 같은 `batch`에서 `clearRolenames`를 하면 `model`이 전과 `toBe`이고 이력이 늘지 않는다. 이미 롤네임이던 속성에서는 원본의 값으로 돌아가 바뀐 명령이다.
  - **조건의 순서**(이름: 출처 둘 이상 → 얼음 → 낡은 출처 → 멤버. `nullable`: 출처 둘 이상 → 얼음 → 낡은 출처 → 비식별 관계가 아님): 두 조건에 함께 걸리는 사례마다 앞의 문구다. 타입 필드와 `scope`는 출처가 하나라도 있으면(낡은 출처뿐이어도) 거부다.
  - **낡은 출처**: 금지된 `parentKey: ak`가 적힌 다대다 `r`과 낡은 출처 `(r, x)`, `nullable: false`인 `c.x`를 가진 손으로 만든 모델에서 `c.x`의 `set.nullable: true`와 `set.name`이 낡은 출처 문구로 거부되고 모델이 전과 `toBe`다(`c.x`가 지워지지 않는다). 없는 링크의 출처도 같다.
  - **`nullable`의 세부**: `cardinality: { child: exactly, count: 2 }`인 관계에서 `true`는 `parent: zero-or-one`만 더하고, `false`는 `parent`만 지운다. 비게 된 `cardinality`는 키째 없다. 키가 없는 것과 `true`는 같은 값이라 `set.nullable: true`가 바뀐 것 없는 명령이다. 합성 키 `[x, y]`에서 `c.y`만 다른 필수 관계와 나눠 가졌을 때 `c.x`의 편집은 되고 `c.y`는 `false`로 남으며, `c.y`의 편집은 나눠 가진 속성 문구다.
  - **부모 키를 갈아 끼우는 묶음**(3회차 결정 5): `[c.x를 고침, 부모 키의 x를 y로 바꿈]`에서 이름 편집은 대상과 함께 사라지고 `nullable` 편집은 링크에 남아 새 대상에 적용된다. 순서를 뒤집은 것은 둘이다. **새 대상의 ID가 다른 사례**: 둘째 하위 명령이 없어진 `c.x`를 찾아 `not-found`, `index` 1이다. **새 대상이 비워진 ID를 다시 쓰는 사례**(새 원본의 ID가 `x`): 둘째 하위 명령은 그때의 모델에서 찾으므로 새 `c.x`를 고친다(그 결과를 단언한다). 성공한 묶음은 `undo` 한 번에 전 모델과 `toBe`이고, 거부된 묶음은 `canUndo`와 이력이 그대로다.
- [x] 7.3 **고칠 F03 테스트**(FR-11에 적힌 것만, 적힌 대로): `policy.test.ts`(두 사례와 행 수 8), `batch.test.ts`(`key.delete` `order.pk`로), `cascade.test.ts`(성공은 그대로. 테스트의 이름과 끝의 속성 데이터 기대만: `nullable`은 관계의 카디널리티, `physical.name`은 롤네임 속성). 고치기 전에 지금 코드에서 통과하는 것을 보고, 구현 뒤에 고친 단언으로 통과하는 것을 본다.
- [x] 7.4 **구현**: `handlers/attribute.ts`·`members.ts`(결정 9. 값을 실제로 바꿀 때만. 조건은 아무것도 고치기 전에), `handlers/key.ts`, `handlers/entity.ts`(겹친 링크 ID 검사가 먼저, FR-06의 연쇄, 표시).
- [x] 7.5 **F03 스펙**: `docs/specs/core-commands.md`에서 FR-11의 첫 항목이 꼽은 자리를 (다)만 빼고 고친다(10.4의 대조표). 고친 자리는 F04 스펙을 가리킨다. F03 스펙 6.1의 스크립트는 건드리지 않는다.
- [x] 7.6 **깨뜨려 확인할 것**: (1) `key.update`가 나가는 자식을 표시하지 않음 (2) 키에 없는 속성의 변경이 표시함 (3) 자기 키를 고친 엔터티를 표시함(방향 규칙) (4) `entity.create`가 그 ID를 `parent`로 적은 링크의 자식을 표시하지 않음 (5) `entity.delete`가 `resolvedBy`를 남김 (6) `entity.delete`의 겹친 ID 검사를 연쇄 도중에 함 (7) `entity.update`의 `scope` 변경이 자신을 표시하지 않음 (8) 원본과 같은 값을 주는 `set.name`이 롤네임 속성을 만듦 (9) 이미 롤네임인 속성을 원본의 이름으로 고치면 `rolenamed`를 지움 (10) 이미 롤네임인 속성의 이름 변경에 조건(얼음, 낡은 출처)을 보지 않음 (11) **합쳐진 속성(출처 둘)의 이름 변경을 받음** (12) **이름 변경이 `rolenamed`를 적지 않음**(뒤의 부모 이름 변경이 덮는다) (13) 이름 변경이 건드리지 않은 `term`이나 `physical.name`을 지움 (14) **`nullable` 변경을 속성에 적고 관계를 그대로 둠**(`written`에 관계 파일이 없다) (15) **식별 출처를 가진 속성의 `nullable` 변경을 받음** (16) **낡은 출처의 확인을 뺌**(다대다 사례에서 `c.x`가 지워진다) (17) 낡은 출처를 얼음보다 먼저 봄 (18) `nullable` 변경이 `cardinality`를 통째로 갈아 `child`·`count`를 잃음 (19) 빈 `cardinality`를 남김 (20) `set.type`과 `set.name`을 함께 준 명령이 이름 문구로 거부 (21) `definition` 변경에 낡은 출처 조건을 봄 (22) 뒤 하위 명령이 묶음 시작의 모델에서 대상을 찾음(다시 쓴 ID의 사례가 잡는다).
- [x] 7.7 **검증**: 단계 관문, 증명, F03 시간 테스트 15번, `random.test.ts`를 혼자 돌린 시간(20초 제한 안)을 7장에. 커밋(`Propagate from the F03 commands and edit foreign keys in the child`).

### 단계 8: 받는 규칙의 (다)

**목표**: 손댄 항목의 정규형이 스키마를 지켜야 받는다. 판단 순서는 (가), (다), (나)다.
**위험**: 중간 · **상태**: ✅ 완료 · **요구사항**: FR-09, FR-11 · **AC**: AC-01, AC-09를 닫는다

- [x] 8.1 **테스트**: `broken-links.test.ts`의 (다) 사례 전부와 "쓸 수 없던 항목과 (다)"(AC-09. 쓸 수 없는 값 둘, 오류 수를 앞뒤 따로 단언: 2 → 2로 받아들여진다). 덧붙이는 사례: **(가)와 (다)가 함께 걸리면** 문구가 (가)의 것이다. (다)와 (나)가 함께 걸리면 (다)의 것이다. **걸린 두 파일을 경로의 역순으로 만드는 묶음**에서 문구가 코드 단위 순으로 첫 파일의 것이고 `issues`에 두 파일의 것이 파일 순으로 있다. 새 항목도 본다. (다)의 거부에는 `index`가 없다. 사례마다 `serializeItem` 호출 수가 (다)가 없을 때와 같다(감시). `writable.test.ts`와 `policy.test.ts`는 고치지 않은 채 통과한다. `link-refusals.test.ts`에 (다)의 행과 "부록 B의 모든 행이 표에 있다"(결정 6. AC-01이 닫힌다).
- [x] 8.2 **구현**: `changes.ts`(`endList`가 직렬화에 성공한 손댄 항목만 `canonicalData` → 스키마로 본다. 명령 전 항목은 직렬화가 성공했을 때만), `editor.ts`.
- [x] 8.3 **F03 스펙**: FR-04에 (다)를 FR-09의 글 그대로 적는다.
- [x] 8.4 **깨뜨려 확인할 것**: (1) 정규형이 아니라 메모리 데이터를 스키마로 봄 (2) "명령 전의 정규형이 이미 어긴 항목"을 빼지 않음 (3) 명령 전에 직렬화할 수 없던 항목에도 적용(AC-09의 `ext` 사례가 거부로 바뀐다) (4) (다)를 (가)보다 먼저 판단 (5) (나)를 (다)보다 먼저 판단 (6) 첫 파일을 목록이나 만든 순서로 고름 (7) `issues`에 첫 파일의 것만 넣음 (8) 새 항목을 보지 않음 (9) 판정하려고 `serializeItem`을 한 번 더 부름 (10) (다)의 거부에 `index`를 붙임.
- [x] 8.5 **검증**: 단계 관문, 증명, F03 시간 테스트 15번. 커밋(`Refuse commands whose items would not load back`).

### 단계 9: 통합

**목표**: 예제를 명령으로 다시 만들고, 일의 양과 시간 관문을 닫는다. 이 단계의 테스트는 대부분 쓰자마자 통과한다. 걸음마다 적힌 변이로 실패를 본다(2장 제약).
**위험**: 중간 · **상태**: ✅ 완료 · **요구사항**: FR-10, 전체 · **AC**: AC-05, AC-11, AC-12를 닫는다

- [x] 9.1 **테스트**: `recreate.test.ts` "예제 다시 만들기". 부록 D의 24개를 차례로(모두 `ok: true`, `issues` 수가 6번 전까지 1, 그 뒤 0, `writeChanges` 뒤 파일 29개가 예제와 바이트까지 같다), 새 편집기에서 `batch` 하나로도 같다. 덧붙여: 저장한 것을 `loadModel`로 다시 읽으면 `issues` 0개이고 `serializeModel`의 결과가 같다. `undo` 24번(묶음은 한 번) 뒤 `editor.model`이 시작 모델과 `toBe`이고 저장하면 벗긴 예제의 바이트다. 변이: 9.5의 (6).
- [x] 9.2 **테스트**: `packages/cli/src/bundle.test.ts` "브라우저 번들"에 걸음 하나: 번들 안에서 `rolenameNeeds`를 부르고, `relationship.create`와 부모 PK 속성의 이름 변경을 실행해 자식이 따라 바뀐다. 변이: `sync/`의 한 파일에 `node:` 가져오기를 넣는다.
- [x] 9.3 **테스트**: `sync-work.test.ts` "고리와 일의 양"(AC-11 전부). 모양마다 종류를 따로 세고, **그 모양에서 구한 하한**을 먼저 단언한 뒤 n과 2n의 비가 2.2 이하다(`'queue'`만은 n·log n이라 `queue(n) ≤ 4·n·⌈log₂ n⌉`으로 본다). 세는 것은 구조의 방문이라 속성 값의 크기를 키워도 수가 같다(결정 3). **깊은 사슬**(끝까지 닿는 PK 속성 추가): `'reconcile'` ≥ 3n(엔터티마다 들어오는 링크 1, 쌍 1, 나가는 링크 1)이고 `'root'`는 n과 상관없이 같다. **퍼짐**(자식 n개): `'reconcile'` ≥ 3n(자식마다 링크 1과 쌍 1, 부모의 나가는 링크 n), `'queue'` ≥ n이고 위의 한도 안이다(훑는 큐는 n²/2쯤이라 넘는다). **부모에서 고치는 모임**(`p` → `b` n개, `b`에서 n개): `'reconcile'` ≥ 4n(`b`의 링크 n과 출처 n, 자식 n × 2)이고 `b`는 한 번 맞춰진다. **같은 자식으로 가는 링크 n개**: 바뀐 부모에서 `'reconcile'` ≥ n(큐에는 한 번만 들어가도 링크마다 센다). **넓은 키**(속성 n개): `'reconcile'` ≥ 2n(쌍 n, 새 속성 n). **처음 걷는 사슬**(길이 n, `c`는 상수 크기): `'root'` ≥ n이고 `'reconcile'`은 n과 상관없이 같다. 덧붙여: 한 `execute`에서 `'link-index'`는 1번이고 하위 명령 n개의 묶음에서 `'link-update'`가 n에 선형이다. **기억한 뿌리**: 같은 사슬을 한 단계에서 두 번 물으면 둘째가 0칸이다. **바뀐 것 없는 맞추기**(`resync: true`인데 어긋남이 없음)는 엔터티를 소유하지 않고 `serializeItem` 호출이 0번이며 `model`이 전과 `toBe`다. **상관없는 1000개**: 사슬의 사례와, **한 엔터티가 두 번 맞춰지는 사례**(자식의 ID가 부모보다 앞선 사슬) 둘 다에서 엔터티와 관계 1000개를 더해도 `'reconcile'`, `'root'`, `'queue'`, `'link-update'`가 같고 `'guard-count'`가 0이다. **한도를 넘는 사례**: `reconcile`을 바꿔치기해 한 엔터티를 (링크 수 + 1)번보다 많이 맞추게 한 명령에서 `'guard-count'`가 정확히 1번이고 칸이 모델의 속성 수다(AC-11의 끝나지 않는 이주 사례와 같은 바꿔치기다). 표시가 없는 명령은 맞추기 0번. 길이 2000의 사슬에서 스택이 넘치지 않는다. 모델 생성기는 `testing/link-models.ts`에 둔다. 변이: 9.5의 (1)~(5), (7)~(9).
- [x] 9.4 **테스트**: `sync.perf.test.ts`. **AC-12만 한다**: 2장의 1001개 나무에서 준비 1회와 잰 5회, 재는 구간은 `execute` 하나뿐이고, 구간 밖에서 매번 `ok: true`, `issues` 0개, 엔터티 1001개 모두의 그 속성 이름이 새 값임을 단언한다. 제한 시간을 명시하고 잰 값을 `annotate`로 남긴다. 5장의 시간 테스트를 15번 돌려 잰 값을 7장에 적는다. **가장 빠른 값이 2000 ms를 넘으면(여유 1.5배 미만) 한도를 건드리지 말고 리드에게 알린다.** 변이: 한도를 1 ms로 바꾸면 실패한다(테스트가 정말 재는지만 본다. 이 모델은 1001개가 모두 바뀌므로 다른 변이는 9.3이 가진다).
- [x] 9.5 **깨뜨려 확인할 것**: (1) `sync/`와 링크 도우미의 `noteWork(` 호출을 모두 `void (`로: 일의 테스트가 **모두** 실패 (2) `'root'`의 호출만 지움: "처음 걷는 사슬"이 실패(다른 종류의 양수가 가리지 않는다) (3) 링크 색인을 하위 명령마다 다시 만듦 (4) 뿌리 기억을 끔(둘째 물음이 0칸이 아니다) (5) 큐에서 가장 앞선 ID를 훑어서 찾음("퍼짐"의 `'queue'` 한도) (6) 이주 속성을 목록의 앞에 붙임(AC-05의 바이트) (7) 바뀐 것이 없는 엔터티도 소유함("바뀐 것 없는 맞추기"의 `serializeItem` 0번) (8) 끝남 한도의 속성 수를 단계마다 미리 셈("상관없는 1000개"의 `'guard-count'` 0) (9) 나가는 링크를 자식이 새로 들어갈 때만 셈("같은 자식으로 가는 링크").
- [x] 9.6 **검증**: 단계 관문, 증명(`changed`에 `bundle.test.ts`), 시간 테스트 둘 15번씩. `pnpm test`가 기준선보다 얼마나 늘었는지 7장에 적고 리드에게 알린다. 커밋(`Recreate the example by commands and gate the work`).

### 단계 10: 문서와 마무리

**목표**: 문서가 FR-11, FR-12대로이고 모든 AC가 닫혔다.
**위험**: 낮음 · **상태**: ✅ 완료 · **요구사항**: FR-11, FR-12 · **AC**: AC-13, AC-14를 닫는다

- [x] 10.1 `docs/format-v0.md`: "관계" 절에 ID와 이주 속성의 규칙이 `docs/specs/core-relationships.md`에 있다는 문장, "서브타입" 절에 멤버가 "슈퍼타입의 PK"를 이주한다는 문장.
- [x] 10.2 `CLAUDE.md` "지금 상태": F04까지 들어왔다는 것, 관계·서브타입 명령(`relationship.create` 등 9종)과 `rolenameNeeds`. "관계·사전 명령은 아직 없다"를 사전만 남게 고친다. `pnpm exec prettier --write CLAUDE.md`.
- [x] 10.3 `docs/stage1-backlog.md`의 F04 절에 F03과 같은 모양의 상태 줄(`- **상태**: 완료 (<날짜>, PR #7). …`). **PR 번호는 리드가 PR을 연 뒤 바로잡는다**(지금은 `#7`로 적는다).
- [x] 10.4 **F03 스펙 대조표**(AC-13의 증명. 자리마다 고친 글을 읽고 표시한다): [x] 4장 "참조된 것의 삭제" 행 [x] FR-04 "넷뿐이다" [x] FR-04의 (다)(FR-09의 글 그대로) [x] FR-05의 쓸 수 없는 ID [x] FR-06의 새 경로 [x] FR-06 `listReservedFiles` 네 폴더 [x] FR-07 "관계와 서브타입이 가리키는 것" [x] FR-07 "이주된 속성" [x] FR-07 "배치의 `edges`는 건드리지 않는다" [x] 8장의 첫 한계 [x] 부록 D의 두 행 [x] AC-01과 AC-06의 "17종" [x] AC-07의 "부록 D의 행마다" [x] AC-10의 이주된 속성 문장 [x] 고친 자리마다 F04 스펙을 가리킨다.
- [x] 10.5 **검증**: 5장의 AC별 확인 전부, 단계 관문, 증명, 시간 테스트 둘 15번씩. 커밋(`Document the relationship commands`). 리드에게 넘긴다.

## 5. 품질 관문

모두 저장소 루트에서 Bash 4.4 이상으로 실행한다. **판정은 괄호 묶음의 종료 상태다.** 뒤에 `echo`를 붙이지 않는다(상태를 보려면 `s=$?; echo "exit=$s"; (exit "$s")`). 명령은 한 줄에 하나씩 둔다. 다음 꼴을 쓰지 않는다: `test -z "$(git …)"`(출력을 변수에 받는 줄을 따로 둔다), 부정한 `grep`, `awk -v`로 넘기는 정규식(`ENVIRON`으로 넘긴다), **`{ A; B; } | C`**(묶음의 상태는 마지막 명령의 것이라 A의 실패가 가려진다. 만드는 쪽마다 임시 파일에 받아 저마다의 상태로 판정한 뒤 견준다), **빈 배열이나 빈 연관 배열의 `${#a[@]}`에 기대는 셈**(처음부터 0인 스칼라로 센다), 입력이 비었을 때의 `xargs`(`-r`을 붙인다). 고리는 실패에서 0이 아닌 상태로 끝나야 한다. 비교의 기준은 `main`이 아니라 단계 0이 적어 둔 해시다.

### 단계 관문 (모든 단계의 "검증"에서)

```bash
(set -euo pipefail
 base=$(cat docs/handoff/core-relationships-base.txt)
 git rev-parse --verify --quiet "$base^{commit}" > /dev/null
 spec=$(cat docs/handoff/core-relationships-spec.txt)
 git merge-base --is-ancestor "$spec" HEAD
 git diff --quiet "$spec" -- docs/specs/core-relationships.md
 git diff --cached --quiet "$spec" -- docs/specs/core-relationships.md
 rm -rf ./packages/core/dist ./packages/cli/dist ./packages/mcp/dist ./packages/web/dist
 pnpm build
 pnpm test
 pnpm lint
 pnpm validate:format
 out=$(find packages/core/dist packages/cli/dist packages/mcp/dist \
   \( -name '*.test.*' -o -path '*/testing/*' \))
 test -z "$out"
 kept=(format packages/core/src/generated packages/core/src/validate/rules
   packages/core/src/model/serialize-item.ts
   packages/core/package.json pnpm-lock.yaml .github/workflows/ci.yml)
 git diff --quiet "$base" -- "${kept[@]}"
 git diff --cached --quiet "$base" -- "${kept[@]}"
 extra=$(git status --porcelain --ignored -- format packages/core/src/generated \
   packages/core/src/validate/rules)
 test -z "$extra"
 t=$(mktemp -d)
 find spikes -type f -print0 | sort -z | xargs -0 -r sha256sum > "$t/files"
 find spikes -type l -printf '%p -> %l\n' | sort > "$t/links"
 cat "$t/files" "$t/links" > "$t/spikes"
 test -s docs/handoff/core-relationships-spikes-before.sha256
 diff docs/handoff/core-relationships-spikes-before.sha256 "$t/spikes" > /dev/null
 rm -rf "$t")
```

종료 상태가 0이어야 한다. 순서를 바꾸지 않는다. 0이 아니면 하나씩 따로 돌려 어느 것인지 본다. `pnpm test`의 시간과 테스트 수를 7장에 적는다. 앞의 네 줄은 결정 11을 본다(지금 커밋이 리뷰받은 스펙의 커밋에서 내려왔고 스펙 파일이 그 커밋과 같다). **`spikes/`의 확인이 보는 것은 일반 파일의 바이트와 심볼릭 링크의 대상이다**(파일이 생기고 없어진 것 포함). 빈 폴더와 파일 권한은 보지 않는다.

### "그대로인 것" 증명 (모든 단계)

기준 커밋에 있던 테스트와 도우미 파일 가운데 아래 표에 없는 것이 작업 폴더와 색인 양쪽에서 기준 커밋과 바이트까지 같다. 목록 파일은 기준 커밋에서 다시 만든 것과 **통째로** 견준다. `changed`에는 그 단계까지 표에 든 경로를 모두 적는다(기준 커밋에 없는 경로를 적으면 실패한다. 단계 1은 빈 목록이다).

```bash
(set -euo pipefail
 base=$(cat docs/handoff/core-relationships-base.txt)
 git rev-parse --verify --quiet "$base^{commit}" > /dev/null
 l=docs/handoff/core-relationships-f03-tests.list
 t=$(mktemp -d)
 git ls-tree -r --name-only "$base" -- packages > "$t/tree"
 grep -E '(\.test\.ts$|^packages/core/src/testing/)' "$t/tree" > "$t/list"
 diff "$l" "$t/list" > /dev/null
 rm -rf "$t"
 changed=()   # 표의 경로를 그 단계까지 모두
 declare -A ok=()
 allowed=0
 for p in "${changed[@]}"; do
   git cat-file -e "$base:$p"
   if [ -z "${ok[$p]:-}" ]; then ok["$p"]=1; allowed=$((allowed + 1)); fi
 done
 mapfile -t all < "$l"
 kept=0
 keep=()
 for p in "${all[@]}"; do
   if [ -z "${ok[$p]:-}" ]; then keep+=("$p"); kept=$((kept + 1)); fi
 done
 test "$kept" -gt 0
 test "$kept" -eq $(( ${#all[@]} - allowed ))
 git diff --quiet "$base" -- "${keep[@]}"
 git diff --cached --quiet "$base" -- "${keep[@]}")
```

| 고쳐도 되는 기존 파일 (`packages/core/src/` 아래, `cli`라고 적은 것은 `packages/cli/src/`) | 단계 | 고치는 것 |
| --- | --- | --- |
| `command/source-guard.test.ts` | 2~6 | 보는 파일 단언에 새 경로만 더한다. `FORBIDDEN`과 `UNGUARDED`는 그대로 |
| `cli`의 `core-entry.test.ts` | 3, 5, 6 | 공개 이름 둘(3), `commandSchemas`의 키 수 17 → 20(5) → 26(6) |
| `command/schemas.test.ts`, `testing/commands.ts` | 5, 6 | 종류 표와 수 17 → 20 → 26, 동기화 갈래, 표본 셋(5)과 여섯(6) |
| `command/handlers.test.ts`, `command/undo-roundtrip.test.ts` | 5, 6 | 종류 수 17 → 20 → 26 |
| `command/serializable.test.ts`, `command/hostile.test.ts` | 5, 6 | 수가 적혀 있을 때 그 수만. 없으면 고치지 않는다 |
| `command/paths.test.ts` | 5 | `listReservedFiles`의 세 테스트 |
| `command/policy.test.ts`, `command/batch.test.ts`, `command/cascade.test.ts` | 7 | FR-11에 적힌 사례만 |
| `cli`의 `bundle.test.ts` | 9 | 걸음 하나 추가 |

표의 파일에서도 적힌 것 밖의 단언은 바꾸지 않는다(리뷰가 `git diff <기준 해시> -- <파일>`로 본다). 표에 없는 기존 테스트를 고쳐야 통과한다면 멈추고 알린다.

### 시간 테스트

15번 되풀이는 **그 시간 테스트가 실행하는 코드를 고친 단계에서만** 돌린다. F03의 것(`editor.perf.test.ts`)은 단계 4, 7, 8, 9, 10(편집기의 길, F03 처리, 끝의 비교가 바뀐다), 이 기능의 것(`sync.perf.test.ts`)은 단계 9, 10과 그 뒤 `command/`나 `model/`을 고친 모든 커밋 전이다. 단계 1, 2, 3, 5, 6은 `pnpm test` 안의 한 번으로 본다(그 단계가 F03 시간 테스트의 길에 든 함수의 본문을 고쳤으면 15번을 돌린다). **AC-12의 확인 명령은 아래에서 `f`가 `sync.perf.test.ts`인 것이다**(한 번은 `pnpm exec vitest run --project perf packages/core/src/command/sync.perf.test.ts`).

```bash
(set -euo pipefail
 f=packages/core/src/command/sync.perf.test.ts   # 또는 editor.perf.test.ts
 for ((i = 1; i <= 15; i++)); do
   pnpm exec vitest run --project perf "$f" ||
     { echo "failed at run $i" >&2; exit 1; }
 done)
```

15번 모두 통과해야 한다. 실패하면 한도를 올리거나 재시도를 더하지 않는다. 원인을 찾아 코드를 고치고 잰 값과 함께 7장에 적는다. 250 ms와 3000 ms는 스펙의 것이라 바꾸지 않는다.

### AC별 확인 (단계 10)

- [x] AC-01~AC-11, AC-15, AC-16: 1장의 표가 적은 `describe` 이름마다 `pnpm exec vitest run -t '<이름>'`에서 통과한 테스트가 1개 이상이다(0개가 돈 것을 통과로 치지 않는다).
- [x] AC-12: 위의 시간 테스트 명령(15번).
- [x] AC-13: 단계 관문과 증명, 10.4의 대조표, 그리고 아래가 종료 0이다. 글은 모두 고정 문자열로 견주고(`grep -F`), 절을 먼저 떼어 그 안에서만 찾는다. "없어야 하는 글"은 `grep`의 상태가 정확히 1일 때만 통과다. PR 번호는 닫는 괄호까지 견준다(`PR #70)`이 통과하지 않는다).

  ```bash
  (set -euo pipefail
   sect() { from="$1" to="$2" awk '$0 ~ ENVIRON["from"] {on=1; next}
     on && $0 ~ ENVIRON["to"] {on=0} on' "$3"; }
   has() { grep -qF -- "$1" <<< "$2"; }
   gone() { local s=0; grep -qF -- "$1" "$2" || s=$?; test "$s" -eq 1; }
   rel=$(sect '^### 관계$' '^##' docs/format-v0.md)
   sub=$(sect '^### 서브타입$' '^##' docs/format-v0.md)
   now=$(sect '^## 지금 상태$' '^## ' CLAUDE.md)
   f04=$(sect '^### F04 ' '^##' docs/stage1-backlog.md)
   has 'docs/specs/core-relationships.md' "$rel"
   has '슈퍼타입의 PK' "$sub"
   has 'relationship.create' "$now"
   has 'rolenameNeeds' "$now"
   gone '관계·사전 명령은 아직 없다' CLAUDE.md
   status=$(grep -F -- '- **상태**: 완료' <<< "$f04")
   has ', PR #7).' "$status"
   has 'core-relationships.md' "$status"
   gone '처리가 스스로 거부하는 것은 넷뿐이다' docs/specs/core-commands.md
   gone 'F03은 관계를 지우지 않으므로' docs/specs/core-commands.md
   gone '편집기와 명령 17종' docs/specs/core-commands.md)
  ```

  PR 번호가 `#7`이 아니게 되면 리드가 10.3의 줄과 이 스크립트의 `PR #7`을 함께 고친다. F03 스펙의 나머지 자리는 글로 판정할 수 없어 10.4의 대조표가 증명이다.
- [x] AC-14: 단계 관문, 그리고 `node -e "const d = require('./packages/core/package.json').dependencies; process.exit(JSON.stringify(Object.keys(d).sort()) === '[\"ajv\",\"yaml\"]' ? 0 : 1)"`가 종료 0이다.
- [ ] PR 검사(`gh pr checks`)는 리드가 닫는다.

**결과**(단계 10, 2026-11-29, 커밋 `Document the relationship commands` 바로 전의 트리. `-t`는 `pnpm exec vitest run --project unit -t '<이름>'`이고 수는 통과한 테스트다. 건너뛴 것은 다른 이름의 테스트다):

| AC | 명령 | 결과 |
| --- | --- | --- |
| AC-01 | `-t '명령 스키마'`, `-t '명령 직렬화'`, `-t '거부 문구: 관계와 서브타입'` | 109, 32, 18 통과. 부록 B의 모든 행은 `-t '거부 문구'`의 "부록 B의 모든 행"(단계 8)이 본다 |
| AC-02 | `-t '이주 규칙'` | 12 통과 |
| AC-03 | `-t '전파와 실행 취소'` | 18 통과 |
| AC-04 | `-t '관계 삭제'` | 11 통과 |
| AC-05 | `-t '예제 다시 만들기'` | 5 통과 |
| AC-06 | `-t '전환과 롤네임'` | 23 통과 |
| AC-07 | `-t '단일화'` | 17 통과 |
| AC-08 | `-t '바뀐 F03 명령'` | 30 통과 |
| AC-09 | `-t '오류가 있는 모델'` | 29 통과. "예제의 항목 29개 … 정규형 = 다시 읽기"는 `model/canonical-data.test.ts` "정규형 데이터"(단계 1)가 본다 |
| AC-10 | `-t '다대다와 서브타입'`, `-t 'ID와 경로'` | 18, 7 통과 |
| AC-11 | `-t '고리와 일의 양'` | 24 통과. 받아들여진 명령마다의 고정점은 `scenario`/`step`이, 무작위는 `phase-random.test.ts`가 본다 |
| AC-12 | 5장 시간 테스트 명령, `f=packages/core/src/command/sync.perf.test.ts`, 15번 | `exit=0`. 가장 빠른 값 1059.0~1088.3 ms(한도 3000 ms) |
| AC-13 | 단계 관문, 증명(`changed`에 단계 9의 열), 10.4의 대조표, 위의 AC-13 스크립트 | 모두 `exit=0`. F03 스펙 6.1의 스크립트도 `exit=0` |
| AC-14 | 단계 관문(`pnpm build`·`test`·`lint`·`validate:format`), `dependencies` 확인 `node -e …` | 둘 다 `exit=0`. 101개 파일 1970개 통과 |
| AC-15 | `-t '롤네임 안내'` | 26 통과 |
| AC-16 | `-t '자식에서 고치는 FK'` | 36 통과 |

## 6. 위험과 참고

| # | 위험 | 가능성 | 대응 |
| --- | --- | --- | --- |
| 1 | **스펙과 계획 사이에 아직 드러나지 않은 어긋남이 있을 수 있다.** 스펙은 리뷰 여섯 번(스펙 3, 계획 3) 동안 매번 고쳐졌고 사용자 결정 셋(D-05)이 세 번 리뷰받은 규칙을 바꿨다 | 중간 | 구현 중에 문장끼리, 문장과 AC가, 스펙과 계획이 맞지 않으면 **멈추고 리드에게 알린다**(예: FR-03의 "처리는 이주된 속성을 직접 고치지 않는다"와 FR-07의 이름 편집. 결정 9의 읽기가 틀렸으면 여기다). 스펙은 결정 11의 길로만 고친다 |
| 2 | **F04의 동작은 한 번도 실행된 적이 없다.** 스펙 6장과 부록 B·C의 "F04" 칸은 규칙을 읽고 쓴 기대값이다. 실행해 본 것은 F03의 지금 동작과 앞 판 규칙의 참조 구현(예제의 24개 명령)뿐이고, AC-15·AC-16은 종이 위의 것이다 | 높음 | 기대값이 틀리면 같은 조건을 검사하도록 기대값을 고치고 7장에 적는다. 조건을 낮추지 않는다. 기대값이 아니라 규칙이 틀린 것이면 위험 1이다 |
| 3 | **3000 ms 관문은 잰 값이 아니다.** 약 1.5초는 F03의 끝 비교와 검증을 잰 1.30~1.34초에 (다)와 맞추기를 더한 어림이고, 맞추기 자체와 CI에서는 재지 않았다. `pnpm test`에 더해지는 약 10초도 같은 어림이다 | 중간 | 단계 9.4에서 처음 잰다. 2000 ms를 넘으면 리드에게 알린다. 후보는 끝 비교를 정규형끼리 견주는 것인데 F03의 `writable.test.ts`를 바꾸는 결정이라 구현자가 고르지 않는다(분석 4.6) |
| 4 | **표시 없이 다른 값은 덮인다.** F03이 이주된 속성에 받아 준 값(`rolenamed` 없는 `physical.name`·`term`, `nullable`, `scope`, 타입)은 그 엔터티가 처음 맞춰질 때 소리 없이 원본과 링크의 값이 된다(스펙 8장). F04부터는 같은 편집이 롤네임이나 카디널리티로 남는다 | 확실 | 스펙이 정한 동작이다. 막거나 경고하는 코드를 넣지 않는다. AC-16의 마지막 사례가 고정한다 |
| 5 | **이름이 같으면 롤네임이 필요하다.** 모든 PK가 `id`인 모델에서는 관계마다 롤네임을 줘야 한다. 이제 거부의 문구가 속성과 제안을 알려 주고 `rolenameNeeds`가 미리 답하지만, 코어가 채워 주지는 않고 서브타입 멤버에는 롤네임의 길이 없다. `rolenameNeeds`는 그 링크의 쌍만 답해, 있던 다른 링크에 생기는 필요는 명령의 거부로만 알게 된다(스펙 8장) | 확실 | 사용자가 정한 것이다(D-05). 제안을 모델에 넣는 코드를 더하지 않는다. `issues`의 `R04`는 검증기의 글 그대로다 |
| 6 | `working.ts`가 처음 모델을 고치거나 사전 이미지를 잃는다(엣지, 멤버, 관계의 `physical`·`cardinality`, 이미 소유한 항목의 거듭 쓰기) | 중간 | 단계 1.1의 깊이 얼린 모델, 1.2의 "소유한 뒤의 둘째 하위 명령" 사례들, 6.1 |
| 7 | **모양이 틀린 항목과 낡은 색인.** `createEditor`는 스키마를 어긴 항목이 든 모델을 받는데, F04는 상관없는 항목까지 훑는 색인을 처음 들인다. 맞추기가 `attributes`·`keys`를 통째로 바꿔 넣으면 `Working`의 멤버 색인이 낡는다. 낡은 출처를 가진 속성의 자식 쪽 편집은 그 속성을 지울 수 있었다(리뷰 2회차의 막는 지적) | 중간 | 단계 2.2(색인이 던지지 않고 그 항목만 뺀다), 4.1(낡은 멤버 색인), 7.1의 두 사례, 7.2의 낡은 출처 사례, 변이 2.5 (13)·4.4 (14)·7.6 (16) |
| 8 | 일의 수 테스트가 무뎌지거나 세는 곳이 빠진다. 방지선은 한 식으로 훑는 꼴만 본다(고리와 `command/` 밖은 보지 못한다). 세는 것은 구조의 방문이라 큰 값을 견주고 옮기는 비용은 수에 보이지 않는다 | 중간 | 모양마다의 하한과 종류별 세기(9.3), 변이 9.5의 (1)·(2)·(5)·(8)·(9), 리뷰가 `sync/`의 고리마다 세는 호출이 있는지 읽는다. 값의 크기는 시간 관문(9.4)이 본다 |
| 9 | `rolenameNeeds`와 `relationship.create`가 어긋난다. 답이 링크의 ID에 달려 있고, `rolenameNeeds`는 모델만 받아 편집기의 `reservedFiles`와 처음 경로를 모른다(그것들이 만들어질 ID를 바꿀 수 있다) | 낮음 | 같은 `reconcile`과 같은 ID 함수를 부른다(결정 7. 5.2의 감시). 5.3이 링크마다 견준다. 편집기 쪽 사정으로 ID가 달라지는 경우는 부르는 쪽이 `id`를 준다. 그것으로 모자란 사례를 찾으면 멈추고 알린다 |
| 10 | 독립 참조(3.4)가 구현과 같은 오해를 나눠 가진다 | 중간 | 참조를 `reconcile.ts`보다 먼저 쓰고 코드를 나눠 쓰지 않는다. 예제 참조(3.3)와 손으로 쓴 표(3.2)가 따로 있다. 단계 3·4의 독립 리뷰 |
| 11 | 단계 5~7에 AC 열이 몰리고 단계 7이 사용자 결정 둘로 커졌다. `random.test.ts`도 느려질 수 있다(`entity.delete`가 받아들여지고 이주된 속성의 편집이 관계까지 고친다) | 중간 | 나흘을 넘길 것 같으면 알린다. 사례를 줄이지 않는다. 크면 단계 5를 `create`·`delete`와 `update`로, 단계 7을 표시(7.1)와 자식에서 고치기(7.2)로 나눠 커밋 둘로 한다. `random.test.ts`는 7.7에서 혼자 재고, 제한을 올리지 않고 알린다 |
| 12 | **3회차의 수정은 다시 리뷰받지 않았다.** 이 계획과 스펙은 계획 리뷰 세 번과 스펙 리뷰 세 번을 거쳤고, 마지막 회차의 결정 일곱(맞출 수 없는 식별 링크의 전환 거부와 거울 사례, 오류가 남는 모델에서의 AC-15, 롤네임 대상에도 보는 조건, 두 이름 길의 같음과 이력 단언의 범위, 지운 뒤에 ID 정하기와 뒤집은 순서의 두 사례, 한 바퀴를 도는 고리만 거부, 일의 수와 시간 한도의 구분)을 스펙과 이 계획에 옮긴 것은 아무도 다시 보지 않았다. 이 계획은 그 결정들이 스펙에 다 옮겨지기 전에 쓰였다 | 높음 | **단계 3, 4, 5, 7의 구현자는 이 일곱에 관한 글이 서로, 또는 AC와 맞지 않으면 고르지 말고 멈추고 알린다**("스펙이 정한 결과"라고만 적은 거울 사례의 결과가 스펙에 없을 때도 같다). `reconcile`과 단계의 독립 리뷰(단계 3, 4)가 이 결정들의 첫 실제 확인이다 |

**알려진 한계**(이 기능에서 고치지 않는다)는 스펙 8장 그대로다. 구현하다 고치고 싶어지는 것만 적는다: 이주된 속성은 끝에 붙는다, 타입 필드와 `scope`는 자식에서 못 고친다, 자식 쪽에서 FK를 지울 수 없다, 합쳐진 속성은 롤네임으로만 갈린다, PK를 통째로 없애는 것은 전파하지 않는다, 어긋난 모델은 `resync` 없이 고쳐지지 않는다, 끝남 한도까지 가는 모델은 비싸다(분석 F9. 명령으로 닿는 길은 찾지 못했다), 멤버 순서를 바꾸는 명령과 만든 멤버 ID를 돌려주는 자리가 없다.

**구현할 때 참고**

- 분석의 실험 스크립트 폴더는 사라졌을 수 있다. 없으면 분석 본문만으로 진행한다(3.4만 그 폴더를 쓰고, 없을 때의 길이 적혀 있다). 테스트 도우미는 `src/testing/`에만 둔다. 상대 경로 가져오기에 `.js`를 쓴다. `describe`는 한국어 이름, `test`는 영어다.
- 헷갈리기 쉬운 것: "시작 상태"는 FR-03에서는 하위 명령의 시작이고 FR-09의 "명령 전"은 `execute`의 시작이다. 검증기의 `primaryKey`는 첫 PK를 쓰지만 FR-02는 PK가 둘이면 맞출 수 없다. 값은 정규형으로 견준다(`type`은 키 순서를 가리지 않고 `physical.types`는 가린다). 대상에 값을 쓰고 견줄 때는 그 대상이 받는 필드만 보지만, 표시는 바뀐 원본의 이름 필드와 타입 필드를 모두 본다. 멤버 링크의 `scope`는 묶음의 것이다. 다대다는 맞출 수 있는 링크지만 그 출처는 낡은 출처다. 자식의 이름 편집과 관계의 `rolenames`는 결과가 다르다(앞은 건드리지 않은 이름 필드를 남기고 뒤는 갈아 끼운다). 묶음의 뒤 하위 명령은 앞 하위 명령이 만든 모델에서 대상을 찾는다(맞추기가 비운 ID를 새 대상이 다시 썼을 수 있다). 단계 3.3의 "한 번에 맞춘" 순서(링크 ID 순)는 부록 D를 차례로 실행한 순서와 다르다. 롤네임 문구는 끝의 검증의 거부라 `index`가 없고, FR-07의 거부는 처리의 거부라 `index`가 있다.

## 7. 구현 기록

(구현하면서 적는다: 단계 0의 시작 값과 두 해시, 단계마다 테스트 수와 `pnpm test` 시간, 깨뜨려 확인한 것마다 본 실패, 일의 수 테스트의 하한과 잰 수, 시간 테스트 15번의 결과와 잰 값, 고친 기대값과 그 이유, 멈추고 물은 것과 답, 결정 11의 스펙 수정 기록, 계획과 달라진 점, 리뷰 대응. 이 절의 변경은 각 단계의 커밋에 넣는다)

### 단계 0 (2026-11-28)

- 0.1: 리드가 `fc0d59f`(`Add the F04 plan and the spec as reviewed`)로 스펙, 결정 기록, 이 계획을 한 커밋에 올렸다. 구현자는 그 뒤에 시작했다. **리뷰받은 스펙의 커밋은 `fc0d59ffed22a50b5023fc2963d006d5d8db9677`**이다.
- 0.2: 스크립트를 적힌 그대로 돌려 `exit=0`. 기준선 넷이 모두 없어서 새로 만들었다: `-spec.txt`(`fc0d59f…`), `-base.txt`(`9d0eeb4f2bd7ab8e97753a7bac8f866d83df49be`, F03 병합 커밋 `F03: command API in core … (#6)`), `-spikes-before.sha256`(866줄), `-f03-tests.list`(80줄). 넷 모두 `git check-ignore` 통과. 브랜치는 `feature/core-relationships`.
- 0.3: 단계 관문 `exit=0`. 71개 파일 1277개 통과, `pnpm test` 81.13초. `-baseline.txt`가 없어서 이 값과 목록 줄 수(80), 두 해시를 적었다. 구현 커밋은 없다.

### 단계 1 (2026-11-28)

- 1.1: `command/working-links.test.ts`, `describe('작업 상태: 관계와 서브타입')`, 테스트 10개. 구현 전에 8개가 실행에서 실패했고 나머지 둘(`positions('relationships' | 'subtypes')`)은 실행은 통과하고 타입 검사(`pnpm lint`의 `typecheck`)에서 실패했다. `working.ts`:
  - `copyData`: 관계는 `physical`과 `cardinality`를, 서브타입은 `members` 배열과 멤버 하나하나를 사본으로 한다(`members`의 복사는 `'copy'`로 센다). 객체가 아닌 기록(`physical: 'FK'`, `cardinality: null`, `members: null`, 객체가 아닌 멤버)은 그대로 두고 던지지 않는다. 배치는 지금처럼 `nodes`만 복사한다.
  - `positions`를 `'relationships' | 'subtypes'`까지 넓혔다(색인은 F03의 `IdIndex` 그대로).
  - `removeEdges(ids)`: 배치 목록 1칸 + `edges`가 객체인 배치마다 ID 수만큼 `'scan'`. ID를 가진 배치만 소유하고, 그 배치의 `edges`는 이 상태가 처음 쓸 때 한 번 복사해 `'copy'`로 센다(`ownedEdges`). 비게 된 `edges`는 키째 지운다. 노드만 고치는 F03의 길(`removeAreaNodes`)은 `edges`를 그 객체 그대로 두고 센 일이 기준 코드와 같다(`{ calls: 5, scan: 3, copy: 8 }`. 아래 "기준 코드에서 잰 수").
  - `work.ts`: 일의 종류 여섯(`'link-index'`, `'link-update'`, `'reconcile'`, `'queue'`, `'root'`, `'guard-count'`)을 `LinkWorkKind`로 더했다(계획과 달라진 점 1).
- 1.2: `command/working-start.test.ts`, `describe('작업 상태: 하위 명령의 시작 사실')`, 테스트 18개(구현 전 18개 모두 실패). 사례의 (a)~(g)가 계획의 (가)~(사)다. 기대값은 "첫 하위 명령만 실행한 다른 편집기(관계·서브타입은 명령이 아직 없어 다른 `Working`)의 모델"에서 테스트가 직접 읽는다. 구현(`working.ts`):
  - **기록은 처음 바꾸기 직전에만** 한다. 기록이 없는 것은 지금이 곧 시작이다. 그래서 하위 명령마다 모델을 복사하지 않는다.
  - 관계·서브타입: 자리(목록의 구멍이 남으므로 자리가 변하지 않는다)별로, `own`·`remove` 직전에 그때의 `id`·`kind`·`parent`·`child`, 서브타입은 `id`·`supertype`·멤버마다 `id`·`entity`(사본. `'copy'`로 센다). `append`는 "없었다"(`null`).
  - 속성: 엔터티 자리 + 속성 ID별로, `ownMember`·`removeMember` 직전에 출처 목록·`name`·`term`·`physical.name`·`domain`·`type`·`physical.types`. 값은 사본을 뜨지 않고 그대로 든다(처리는 값을 갈아 끼우고 제자리에서 고치지 않는다. 제자리에서 고쳐지는 `physical`은 안의 두 값을 꺼내 든다). 그래서 기록 하나가 상수 칸이다. `insertMember`는 "없었다". 엔터티 삭제는 그 항목을 들어 두고, 기록되지 않은 속성은 그 항목에서 읽는다. 하위 명령이 만든 엔터티는 속성도 PK도 없다.
  - PK 소속: 키 객체별로 처음 바꾸기 직전의 `kind`와 `attributes` 목록(참조). 답은 "지금 키(기록이 있으면 기록) + 기록됐지만 목록에서 빠진 키" 가운데 `primary`의 ID이고, 하위 명령마다 처음 물을 때 한 번 구해 둔다. 키 목록을 참조로 들 수 있도록 `removeFromKeys`가 키의 `attributes`를 제자리에서 줄이지 않고 새 배열로 바꾼다(계획과 달라진 점 2).
  - 묻는 함수: `relationshipAtStart(자리)`, `subtypeAtStart(자리)`, `attributeAtStart(엔터티 자리, ID)`(`inPrimaryKey` 포함), `primaryAtStart(엔터티 자리)`. 기록은 `beginSubCommand()`가 비운다. 묻는 쪽의 일(속성 찾기는 F03 멤버 색인, 키 훑기는 `'scan'`)은 F04의 길에서만 생긴다. ID로 링크를 찾는 창구는 단계 4의 `sync/start.ts`가 링크 색인(단계 2) 위에 만든다.
  - `editor.ts`: 하위 명령마다 처리 직전에 `working.beginSubCommand()`(단일 명령은 한 번).
  - (바)·(사)의 "기록이 없을 때와 같은 일"은 **기준 코드에서 잰 수**와 견준다: 구현 전의 코드에서 같은 묶음을 돌려 잰 값을 테스트에 적었다. (바) `subjectArea.removeEntities` 둘의 묶음 `{ calls: 18, index-build: 13, copy: 17, scan: 20 }`, (사) 예제의 F03 명령 다섯(`entity.update` note, `ord_dtm`의 `definition`·`note`, `attribute.create` `Memo`, `attribute.move`) `{ calls: 11, index-build: 27, copy: 30, scan: 10 }`. 고른 명령은 표시를 부르지 않는 것들이라 단계 7 뒤에도 수가 같아야 한다.
- 1.3: `command/handler-refusal.test.ts`, `describe('처리의 거부')`, 테스트 2개. `handlers/entity.js`의 `updateEntity`를 바꿔치기해 `validation`을 돌려준다: 단일 명령은 `{ ok: false, code: 'validation', message, issues: [] }`이고 모델·`issues`가 `toBe`, `canUndo`가 거짓. 묶음의 둘째에서는 `index: 1`과 `commands[1]: ` 접두. 편집기는 처리의 코드를 이미 그대로 넘기므로 구현 전에도 실행은 통과했고, 실패는 타입 검사(`TS2322: Type '"validation"' is not assignable …`)에서 봤다. 구현: `find.ts`의 `Refusal.code`에 `'validation'`.
- 1.4: `model/canonical-data.test.ts`, `describe('정규형 데이터')`, 테스트 15개(구현 전 모듈이 없어 실패). 예제 29개 항목과 손으로 만든 항목 11개(다섯 목록. 기본값, 이미 빈 `physical: {}`, 빈 `keys`, 값 `yes`·`NO`·`-0`·`1:30`·`=`, `JSON.parse`로 만든 `ext`의 `__proto__` 키, 스키마를 어기는 것 셋)마다 `canonicalData`가 `serializeItem`의 글을 `parseYaml`/`parseJson`으로 다시 읽은 데이터와 `toEqual`(`-0`은 `Object.is`로 본다)이고, 스키마로 본 답이 그 글을 예제 옆에 둔 `loadModel`이 그 항목을 받는지와 같다. `cardinality: { parent: one }`인 다대다는 메모리에서 어기고 정규형에서 지킨다. 구현: `model/canonical-data.ts`(`canonical()`의 `Canon`을 평범한 데이터로. 키는 `Object.defineProperty`. 재귀 깊이는 `canonical`이 `MAX_NESTING`으로 막는다. `src/index.ts`로 내보내지 않는다).
  - **고친 기대값**: 손으로 쓴 기대에서 속성의 `scope: both`가 빠진다고 적었는데, F02의 쓰기는 속성의 `scope`를 기본값이어도 쓴다(기본값이 `$ref` 뒤에 있다. 다시 읽은 글에도 있다). 함수가 아니라 기대가 틀렸으므로 기대를 고쳤다. `nullable: true`와 `rolenamed: false`가 빠지는 단언은 그대로다.
- 1.5 **깨뜨려 확인한 것**(하나씩 넣고 네 테스트 파일을 돌린 뒤 되돌림. 실패한 테스트):

  | # | 변이 | 실패한 테스트 |
  | --- | --- | --- |
  | 1 | `removeEdges`가 `edges`를 복사하지 않음 | working-links 3개(얼린 예제, `removeEdges` 복사, 모양이 틀린 `edges`) |
  | 2 | 멤버를 시작 모델의 `members`에 넣음 | working-links 3개(서브타입 사본, 얼린 예제, 객체 아닌 기록), working-start 2개((e), 단일 명령) |
  | 3 | 관계의 `physical`을 복사하지 않음 / `cardinality`를 복사하지 않음 | 각각 working-links 2개(관계 사본, 얼린 예제) |
  | 4 | 빈 `edges`를 `{}`로 남김 | working-links 2개(`removeEdges` 복사, 모양이 틀린 `edges`) |
  | 5 | `removeEdges`의 ID별 `noteWork`를 지움 | working-links 2개(`removeEdges` 복사의 일, "ID 수 × 배치 수") |
  | 6 | 사전 이미지를 쓸 때마다 덮어씀: 속성 / 링크 / 키 | 속성: (a)·(g). 링크: (b)·(e). 키: (d)의 "PK의 `attributes`를 바꾸고 `alternate`로" |
  | 7 | `beginSubCommand`가 기록을 비우지 않음 | working-start 6개("비운다", (b), (e), 더한 링크, 더한 속성, 지운 엔터티) |
  | 8 | 속성의 사전 이미지에 PK 소속을 빼먹음(키 기록 없음) / 출처 목록을 빼먹음 | PK: working-start 6개((d) 넷, "비운다", 단일 명령). 출처: working-start 9개((a), (d) 다섯, (g), 단일 명령, 지운 엔터티) |
  | 9 | 이주 속성만 기록 | working-start 5개((c), (d)의 보통 키 속성 삭제, (g), "비운다", 지운 엔터티) |
  | 10 | `canonicalData`가 기본값 키를 남김 | canonical-data 6개(생성 항목 넷, 다대다, `-0`·`__proto__`) |
  | 11 | `canonicalData`가 `out[key] = v`로 키를 만듦 | canonical-data 4개(`__proto__`를 가진 생성 항목 셋, `-0`·`__proto__`) |
  | 12 (더함) | `removeFromKeys`가 키의 목록을 다시 제자리에서 줄임 | working-start (d)의 "보통의 키 속성 삭제" |
  | 13 (더함) | 편집기가 `beginSubCommand`를 부르지 않음 | working-start "편집기가 하위 명령마다 부른다" |

  살아남은 변이는 없다. 12와 13은 이 단계의 설계(키 목록을 참조로 드는 것, 편집기의 호출)를 지키려고 더했다.
- 1.6: 단계 관문 `exit=0`(적힌 그대로). "그대로인 것" 증명 `changed=()`로 `exit=0`. **75개 파일 1322개 통과**(1277 + 10 + 18 + 2 + 15), `pnpm test` **79.89초**(단계 0의 81.13초와 같은 범위). 편집기의 `run`과 `Working`의 도우미(`own`, `remove`, `append`, `ownMember`, `insertMember`, `removeMember`, `removeFromKeys`) 본문을 고쳤으므로 5장의 규칙대로 `editor.perf.test.ts`를 15번 돌렸다: 15번 모두 통과(한 번에 0.79~0.83초).
- 계획과 달라진 점:
  1. **일의 종류의 타입**: 계획은 `work.ts`에 종류 여섯을 "더한다"고만 적었다. `WorkKind`에 그대로 더하면 고칠 수 없는 F03 테스트 둘이 타입 검사에서 깨진다(`batch.test.ts` 50행과 `cascade-work.test.ts` 16행의 `work[kind] += entries`가 `TS7053`, `cascade-work.test.ts` 21행의 반환 타입이 `TS2322`. 직접 넣어 보고 확인했다). 그래서 `WorkKind`는 F03의 셋으로 두고 `LinkWorkKind`(여섯)를 따로 내보내며, `noteWork`는 두 겹쳐 쓰기를 가진다. F03의 것을 마지막에 두어 `vi.mocked(noteWork).mock.calls`의 종류가 `WorkKind`로 읽힌다(`Parameters`는 마지막 겹쳐 쓰기를 쓴다). 함수는 하나라서 `vi.mock('./work.js', () => ({ noteWork: vi.fn() }))`로 바꿔치기하는 F03 테스트도 그대로 돈다. 새 테스트는 종류를 글로 센다.
  2. **`removeFromKeys`**: 키의 `attributes`를 제자리에서 줄이던 것을 새 배열로 바꾼다. 결과와 센 일(`noteWork` 호출)은 같다. 이유: 시작 사실이 키의 목록을 사본 없이 참조로 들려면 목록이 제자리에서 바뀌지 않아야 한다(사본을 뜨면 이미 소유한 키를 묶음에서 거듭 고칠 때 키 크기의 일이 세어지지 않고 쌓인다).
  3. **시작 사실의 모양**: 타입 필드에 `domain`을 넣었다(스펙 FR-03의 6: "타입의 선택(`domain`이나 `type`)과 `physical.types`"). 링크는 자리로 묻는다(ID로 묻는 창구는 단계 4).
  4. **기록의 일**: 서브타입 사본만 `'copy'`로 센다(F03은 서브타입을 고치지 않는다). 관계·속성·키의 기록은 상수 칸이라 세지 않는다. 그래야 (바)·(사)의 F03 수가 같다.
- 스펙과 계획 사이의 어긋남: 찾지 못했다. FR-03 "시작 상태"(손대거나 단계가 닿은 링크마다, 맞춘 엔터티의 이주 속성마다, 바꾼 키 속성마다 그때의 사실)와 1.2(처음 바뀌거나 지워진 것을 기록)는 "기록이 없는 것은 지금이 곧 시작"이라 같은 답을 준다. 5장의 명령(0.2, 관문, 증명, 시간 테스트)은 모두 적힌 그대로 돌았다. 고친 명령은 없다.

### 단계 2 (2026-11-28)

- 2.1: `command/sync/links.test.ts`, `describe('링크와 맞출 수 있음')`, 테스트 55개(표 셋: 맞출 수 있음 26행, 스키마를 어긴 링크 11행, 살아 있는 쌍 10행). 구현 전에 모듈이 없어 실패했다. 구현 `sync/links.ts`(읽기만 한다):
  - `LinkView`: 관계와 멤버를 한 꼴로(`id`, `from`, 자리, 멤버 번호, `parent`, `child`, `kind`(멤버는 검증기처럼 `subtype`), `identifying`(식별 관계와 모든 멤버), `manyToMany`, `optional`(비식별이고 `cardinality.parent`가 `zero-or-one`), `scope`(없으면 `both`, 멤버는 묶음의 것), `parentKey`, `wellFormed`). 필드는 `validate/plain.ts`의 `field`(자기 데이터 속성만, 게터를 부르지 않는다)로 읽는다.
  - `linkSync(world, link)`: FR-02 (1)~(4)를 그 순서로 보고 맞출 수 있으면 양 끝의 자리와 고른 키(`{ id, attributes }`, 다대다는 `{ id: undefined, attributes: [] }`), 아니면 이유(`shared-id`, `malformed`, `ends`, `key`, `child-keys`). 고른 키는 `parentKey`가 있으면 종류와 상관없이 그 ID의 키, 없으면 PK이고, 정확히 하나여야 하며 그 속성마다 부모에 정확히 하나 있어야 한다.
  - `originState(world, origin)`: 살아 있는 쌍(FR-07)이면 `{ live: true, link }`, 낡은 출처이면 이유(`missing`, `shared-id`, `unsyncable`, `many-to-many`, `not-in-key`).
  - 키 칸과 키의 속성 칸을 볼 때마다 `'reconcile'` 1.
- 2.2: `command/working-link-index.test.ts`, `describe('작업 상태: 링크 색인')`, 테스트 7개(구현 전 7개 모두 실패). 정해진 순서는 11걸음(관계 더하기, 빼기, 같은 ID로 다시 더하기, 양 끝을 바꾼 항목으로 갈아 끼우기, 슈퍼타입과 멤버를 바꾼 서브타입으로 갈아 끼우기, 멤버 넣기 둘(앞과 끝), 멤버 빼기, 마지막 멤버 둘 빼기, 빈 묶음 지우기, 서브타입 더하기). 걸음마다 색인이 없는 쌍둥이 상태와 일을 견줘 F03의 세 종류가 같고 다른 것은 `'link-update'`뿐(0보다 크다)임을, 세 색인이 그 칸으로 새로 만든 상태의 것과 같음을 단언한다. 씨앗 `20261128`의 무작위 200걸음도 같다. 구현(`working.ts`):
  - `LinkIndex`: ID별·부모별·자식별 `Map<이름, Map<자리 키, 항목>>`. 항목은 링크가 **어디 있는지**(관계의 자리, 서브타입의 자리와 멤버 번호)와 색인한 이름만 들고, 묻는 함수(`linksWithId`, `linksFrom`, `linksInto`)는 지금의 항목에서 보기를 만든다(제자리에서 바뀐 `kind` 등을 그대로 읽는다). 순서는 정하지 않는다(쓰는 쪽이 링크 ID 순으로 정렬한다).
  - 처음 물을 때 한 번 만든다: 관계 칸과 멤버 칸을 하나씩 세어 `'link-index'` 1번(서브타입 칸은 세지 않는다. 계획의 "관계 수 + 멤버 수"). 그 뒤 `append`, `remove`, 새 `replace`(관계·서브타입만), 새 `insertSubtypeMember`·`removeSubtypeMember`가 색인을 이어 고치며 고친 칸마다 `'link-update'` 1(더하기·빼기 한 번에 1, 멤버 항목마다 1). 멤버를 넣거나 빼면 그 서브타입의 멤버를 다시 색인한다(그 서브타입 크기).
  - 새 `onlyAttribute(엔터티 자리, ID)`: 그 ID의 속성이 정확히 하나일 때 그 속성(F03 멤버 색인으로 찾는다).
- 2.3: `command/sync/roots.test.ts`, `describe('뿌리')`, 테스트 20개(구현 전 모듈이 없어 실패). 구현 `sync/roots.ts`의 `Roots`:
  - `of(엔터티 자리, 속성 ID, bundles?)`, `ofOrigins(출처 목록, bundles?)`(새 대상의 묶음), `newGeneration()`(기억을 모두 버린다. 출처 목록이 바뀔 때마다 부르는 쪽이 부른다).
  - 명시적 스택의 후위 걷기. 고리는 **지금 경로 위의** 속성(`path` 집합)뿐이고, 끝난 속성의 답은 기억에서 읽는다(마름모가 뿌리를 가진다). 출처 하나라도 뿌리가 없거나 다르면 그 자리에서 그 속성을 끝낸다.
  - 기억은 묶음 없는 물음의 `Map` 하나와, 묶음을 준 물음의 묶음 객체별 `Map`(`WeakMap`)이다. 그래서 한쪽의 기억이 다른 쪽에 쓰이지 않는다.
  - 일: 새로 걷는 속성마다 1, 읽은 출처마다 1(`'root'`). 같은 물음의 둘째는 0. 사슬 200과 400에서 하한 n 이상, 비 2.2 이하. 길이 2000의 사슬이 통과한다.
- 2.4: `command/find-links.test.ts`, `describe('관계와 서브타입 찾기')`, 테스트 6개(구현 전 실패). 구현(`find.ts`): `findRelationship`, `findSubtype`, `findSubtypeMember`(링크 색인에서 그 ID의 멤버 가운데 그 서브타입의 것. 서브타입 크기에 닿지 않는다), `sharedLinkId(working, ids)`(둘 이상의 링크가 가진 ID 가운데 코드 단위 순으로 첫 것의 `ambiguous-target`). 관계끼리의 겹침은 `findRelationship`도 같은 문구(`relationship "<id>" is not unique in the model`)로 돌려준다. `source-guard.test.ts`의 보는 파일 단언에 `sync/links.ts`, `sync/roots.ts`를 더했다(`FORBIDDEN`·`UNGUARDED`는 그대로, 새 파일에 `work-ok` 표시는 없다).
- 2.5 **깨뜨려 확인한 것**(하나씩 넣고 `sync/`, `working-link-index`, `find-links`, `working-links`, `working-start`를 돌린 뒤 되돌림):

  | # | 변이 | 실패한 테스트 |
  | --- | --- | --- |
  | 1 | PK가 둘인 부모를 첫 PK로 맞출 수 있다고 봄 | links "(3) the parent has two primary keys" |
  | 2 | 자식 PK 수의 조건 (4)를 뺌 | links (4)의 식별 관계와 멤버, 2개 |
  | 3 | 고른 키가 `parentKey`를 무시 | links 7개(`parentKey`의 다섯 행, 살아 있는 쌍 둘) |
  | 4 | 키가 적은 속성이 부모에 없어도 맞출 수 있다고 봄 | links (3)의 "lacks"와 "has twice" |
  | 5 | 다대다의 출처를 살아 있는 쌍으로 봄 | links 살아 있는 쌍의 다대다 두 행 |
  | 6 | 뿌리의 고리 판정을 전역 방문 집합으로(기억보다 먼저 보고 끝나도 빼지 않음) | roots "two paths to one root…"(`none` ≠ `r.x`) |
  | 7 | 세대를 올려도 기억을 버리지 않음 | roots "a second question walks nothing; a new generation forgets…" |
  | 8 | 묶음을 준 물음에 묶음 없는 기억을 씀 | roots "the bundles of the entity being reconciled…" |
  | 9 | 관계를 뺄 때 자식별 색인을 고치지 않음 | link-index 정해진 순서(걸음 "replace it with an item whose ends differ"), 무작위(걸음 0) |
  | 10 | 갈아 끼울 때 옛 항목을 빼지 않음(옛 부모의 색인에 남김) | link-index 정해진 순서(같은 걸음), 무작위(걸음 4) |
  | 11 | `'root'` / `'link-index'` / `'link-update'`의 `noteWork`를 지움 | roots 2개(기억, 선형) / link-index 2개(처음 만들기, 모양이 틀린 항목) / link-index 정해진 순서 |
  | 12 | 멤버를 링크 ID 공간에서 뺌 | 14개(find-links 3, links 8, link-index 3) |
  | 13 | 색인이 `members`를 확인 없이 읽음 | find-links와 link-index의 모양이 틀린 항목, 2개(던진다) |
  | 14 (더함) | `replace`가 F03 ID 색인에서 옛 항목을 빼지 않음 | link-index "a member put in or taken out…" |

  살아남은 변이는 없다. 9는 계획이 적은 "빼기" 걸음이 아니라 다음의 "갈아 끼우기" 걸음에서 잡힌다: 묻는 함수가 지금의 칸에서 보기를 만들므로 빈 칸을 가리키는 낡은 항목은 보이지 않고, 그 자리가 다시 채워질 때 드러난다(목록의 자리는 `replace`로만 다시 채워진다). 14는 `replace`가 이 단계에서 새로 생겨서 더했다(처음 테스트는 ID 색인을 `replace` 뒤에 만들어 그 갱신을 보지 못했다).
- 2.6: 단계 관문 `exit=0`(적힌 그대로). "그대로인 것" 증명 `changed=(packages/core/src/command/source-guard.test.ts)`로 `exit=0`. **79개 파일 1410개 통과**(1322 + 55 + 7 + 20 + 6. `source-guard`는 수가 그대로), `pnpm test` **82.73초**(마지막 관문. 처음 돌린 관문은 83.48초. 단계 1의 79.89초보다 약 3초 길다. 새 테스트 가운데 무거운 것은 길이 2000의 사슬과 무작위 200걸음이다). F03 시간 테스트의 길에서 고친 본문은 `append`·`remove`(색인이 없으면 호출 하나 더)와 `memberIndex`(항목마다 형 확인 하나)라 5장의 규칙대로 `editor.perf.test.ts`를 15번 돌렸다: 아래 "시간 테스트".
- 시간 테스트: `editor.perf.test.ts` 15번 되풀이(5장의 명령 그대로) `exit=0`, 15번 모두 통과(한 번에 0.83~0.93초).
- 정한 것(스펙과 계획이 열어 둔 것):
  1. **모양이 틀린 링크 항목**: 글 `id`를 가진 관계는 무엇을 들었든 ID별 색인에 들고(그래서 겹친 ID로 세어진다), 부모별·자식별 색인에는 그 끝이 글일 때만 든다. 그런 링크는 `malformed`로 맞출 수 없다. 글 `id`를 가진 멤버 기록도 같다. 글 `id`가 없는 관계, 기록이 아니거나 글 `id`가 없는 멤버, `members`가 목록이 아닌 서브타입은 링크가 없다. 이유: 계획 2.2의 "그 항목만 빠진다"를 색인 셋에서 모두 빼는 것으로 읽으면, 그 링크를 적은 출처는 FR-02의 "모델에 없는 링크 ID를 적은 출처"가 돼 맞출 때 떼어지고 속성이 지워진다. 항목은 모델에 있으므로 얼려 두는 쪽(FR-02 "맞출 수 없는 링크 → 언 속성")이 스펙의 뜻이다. 리드가 준 "건너뛰거나 맞출 수 없다고 본다"의 둘째다.
  2. **"읽는 필드는 스키마의 형이어야 한다"**: 관계의 `kind`(셋 가운데 하나), `parent`·`child`(글), `parentKey`(없거나 글), `scope`(없거나 셋 가운데 하나), `cardinality`(없거나 기록이고 그 `parent`가 없거나 `one`·`zero-or-one`), 멤버의 `entity`, 서브타입의 `supertype`(글)과 `scope`. 하나라도 어기면 맞출 수 없다. 고른 키는 글 `id`와, 비지 않고 서로 다른 글로 된 `attributes` 목록을 가져야 한다(스키마의 `minItems`, `uniqueItems`). `keys`가 목록이 아닌 엔터티는 고를 키가 없고, 식별 링크의 자식이면 조건 (4)를 볼 수 없어 맞출 수 없다. 추측하지 않는다(4장 "맞출 수 없는 링크").
  3. **뿌리의 경계**: `migratedFrom`이 없으면 자기가 뿌리, 목록이 아니거나 비었거나 항목이 두 글을 가진 기록이 아니면 뿌리가 없다. 걷기는 FR-05의 글 그대로 "링크가 하나, 그 부모 엔터티가 하나, 원본 속성이 하나"만 보고, 그 링크를 맞출 수 있는지나 자식이 그 속성의 엔터티인지는 보지 않는다(스펙이 요구하지 않는다. 맞추기가 쓰는 묶음은 이미 살아 있는 쌍이다).
  4. **세는 칸**: `'link-index'`는 관계 칸 + 멤버 칸(한 번의 호출, 칸은 본 자리에서 하나씩 더한 것), `'link-update'`는 색인을 고친 호출마다 1과 멤버 항목마다 1, `'root'`는 새로 걷는 속성마다 1과 읽은 출처마다 1, `sync/links.ts`는 키 칸과 키의 속성 칸마다 `'reconcile'` 1. 묻기(`linksWithId` 등)는 세지 않는다(F03의 `positions`와 같다. 쓰는 쪽이 본 링크를 센다).
  5. **찾기와 겹친 링크 ID를 나눴다**: 부록 A의 순서가 "찾기 → 겹친 링크 ID"이고 `before`의 멤버는 대상이 아니므로 `sharedLinkId`를 따로 둔다.
- 계획과 달라진 점:
  1. **`memberIndex`를 단단하게 했다**(F03 코드): 기록이 아니거나 글 `id`가 없는 속성·키 항목은 색인에 넣지 않는다(전에는 `null` 항목에서 던졌다). 뿌리 걷기와 고른 키가 명령이 이름하지 않은 엔터티의 속성을 찾기 때문이다. 센 일은 같고(`'index-build'`는 목록 길이), 잘 된 항목만 든 엔터티에서는 글 ID로 찾는 답도 같다. **(단계 2 리뷰 W2로 바로잡음)** 레코드가 아닌 항목(`null` 등)이 든 엔터티에서는 F03의 동작이 바뀌었다: 전에는 `internal`이던 속성·키 명령이 이제 잘 된 부분에 대해 성공한다. 이 단계에서는 `removeFromKeys`가 아직 `null` 키에서 던졌다(리뷰 대응에서 마저 고쳤다).
  2. **`Working`의 새 도우미**: `replace`(관계·서브타입), `insertSubtypeMember`, `removeSubtypeMember`, `onlyAttribute`, 그리고 경로 계수를 고치는 `countPath`(`append`·`remove`의 같은 코드를 모았다). 2.2의 정해진 순서(갈아 끼우기, 멤버 넣기·빼기)에 필요하다.
  3. **변이 9를 잡는 걸음**(위 2.5).
- 다음 단계가 알아야 할 것(열어 둔 것): 뿌리 걷기와 고른 키는 원본 속성을 F03 멤버 색인(`memberPositions`)으로 찾으므로, 한 `execute`에서 처음 보는 엔터티마다 F03의 `'index-build'`가 그 속성 수만큼 한 번 세어진다(결정 3은 맞추기의 일을 F03 종류로 세지 않는다고 적었다). 링크가 없는 모델에서는 부르지 않으므로 이 단계의 F03 수는 그대로다. 단계 4에서 `batch.test.ts`·`cascade-work.test.ts`의 수가 바뀌면 이 자리를 링크 전용 종류로 옮길지 정한다.
- 스펙과 계획 사이의 어긋남: 멈춰야 할 것은 찾지 못했다(위 정한 것 1은 계획의 글을 스펙과 맞게 읽은 것이고 리드가 준 범위 안이다). 5장의 명령(관문, 증명, 시간 테스트)은 모두 적힌 그대로 돌았다.

### 단계 1 리뷰 대응 (2026-11-28)

리뷰: F03 동작은 그대로(무작위 123,750걸음이 기준과 바이트까지 같다), 경고 1개와 참고 4개. 커밋 `Close the Phase 1 review`.

- **A1(경고)** `noteAddedAttribute`가 멤버 색인이 이미 만들어졌을 때만 읽어, 하위 명령 시작에 있던 ID로 `insertMember`하면 색인 상태에 따라 "없었다"(`null`)나 실제 사실을 기록했다. 실패하는 테스트 먼저: `working-start.test.ts`의 "an attribute put in under an id the entity had at the start answers with that attribute, member index not built / built"(얼린 `e`, 속성 `a`, PK `[a]`). 구현 전 "not built"가 실패했다. 고침: `memberPositions`로 묻는다(필요하면 색인을 만든다). F03의 `attribute.create`는 ID 확인에서 이미 색인을 만들므로 F03의 일의 수는 그대로다. 변이 "언제나 `null`"은 두 사례 모두 실패한다.
- **A2(참고)** `canonicalData`의 문서에 전제(JSON 데이터)와 JSON이 아닌 값이 확인 없이 지나가는 모양을 적었다.
- **A3(참고)** 링크 일의 종류가 0칸으로 알려지는 일이 실제로 있었다: 링크가 없는 모델에서 링크 색인을 만들면 `'link-index'` 0(뿌리 테스트의 "링크가 없다" 사례). `LinkIndex`가 0칸이면 부르지 않게 고쳤다. 확인: `testing/link-work.ts`의 `zeroLinkWork`(링크 종류의 0칸 호출을 모은다)를 `working-link-index`, `working-links`, `working-start`, `sync/roots`의 `noteWork` 흉내에 걸고 `afterEach`에서 빈 목록을 단언한다. 고치기 전에는 뿌리 테스트 하나와 새 테스트 "a model with no links builds its index without reporting a cell"이 실패했다. 이 뒤 단계의 새 테스트도 같은 도우미를 건다.
- **A3의 남은 것(단계 7의 할 일)**: F03의 일의 수 테스트 `batch.test.ts`의 `workByKind`와 `cascade-work.test.ts`의 `takeWork`는 받은 모든 호출을 더하고 세므로(`cascade-work`는 `calls`도 센다), 링크 종류가 오면 수가 바뀐다. 지금은 링크가 없는 모델에서 링크 종류가 불리지 않아 맞는다. 그 도우미에 "링크 종류는 따로 걸러 낸다"를 적어 걸러 내는 것은 그 파일들을 고치는 일인데, 5장의 표에서 `batch.test.ts`는 단계 7에 FR-11의 사례만, `cascade-work.test.ts`는 어느 단계에도 없다. 그래서 지금 고치지 않는다. **단계 7에서 리드가 정한다**: 표에 두 도우미의 걸러 내기를 더할지, 아니면 "링크가 없는 모델에서 링크 종류는 0번"을 단계 7의 새 테스트로 지킬지.

### 단계 2 리뷰 대응 (2026-11-28)

리뷰: 막는 것 0, 경고 3, 참고 6(링크 보기, 맞출 수 있음, 색인, 뿌리 걷기가 독립 참조와 검증기와 수천 개 모델에서 같았다). 커밋 `Close the Phase 2 review`. 변경마다 실패하는 테스트를 먼저 봤다.

- **W1** `'link-index'` 0칸 호출: 단계 1 리뷰 대응(`e182f9a`)에서 이미 고쳤다(`if (cells > 0)`). 0칸 확인(`testing/link-work.ts`의 `zeroLinkWork`)을 `sync/links.test.ts`에도 걸었다(그 파일은 `work.js`를 흉내 내지 않았으므로 흉내를 더했다). 변이 "`selectedKey`에 `noteWork('reconcile', 0)`": `links.test.ts` 30개 실패.
- **W2** 레코드가 아닌 멤버: 단단하게 하기를 마저 했다. `removeFromKeys`가 `attributes` 목록이 없는 키 항목을 건너뛰고 그 자리에 둔다(`keyIds`). 나머지 `members()` 읽기(`attributeAtStart`, `onlyAttribute`, `noteAddedAttribute`, `ownMember`, `memberSpace`)는 자리를 멤버 색인에서 얻으므로 이미 레코드만 본다. 새 테스트 `command/odd-members.test.ts`, `describe('명령 동작: 레코드가 아닌 멤버')`, 6개(`attributes: [null, a, b]`, `keys: [null, pk, ak]`에서 `attribute.create/update/move/delete`, `key.create/update/move/delete`, PK를 지운 뒤 그 마지막 속성을 지우는 묶음). 고치기 전에 `attribute.delete`의 둘이 `internal`(`Cannot read properties of null`)로 실패했다. 잘 된 데이터의 센 일은 같다(F03 일의 수 테스트가 그대로 통과). F03 스펙 8장에는 이 동작을 말하는 문장이 없어(처리 중 예외는 `internal`이라는 일반 규칙뿐) 거짓이 된 문장은 없다. **리드에게**: F03의 동작 변경(전에 `internal`이던 명령이 이제 성공)이라 F03 스펙의 알려진 한계나 FR-11에 적을지 정해 달라.
- **W3** 뿌리: (가) `newGeneration()`이 묶음 기억도 버린다는 테스트(같은 묶음 객체가 출처를 바꾼 뒤 `newGeneration` 앞에서는 옛 답, 뒤에서는 새 답). 변이 "보통 기억만 버림": 1개 실패. (나) 뿌리는 `migratedFrom`만으로 정한다: 사슬 가운데의 `rolenamed: true` 속성은 뿌리가 아니다. 변이 "`rolenamed`이면 자기가 뿌리": 1개 실패.
- **N2** 뿌리 기억의 세대: `Working.generation()`이 엔터티·관계·서브타입의 `own`, `append`, `remove`, `replace`마다 올라가고(속성, 키, 출처는 엔터티의 `own`을 거쳐 바뀐다), `Roots`가 물을 때마다 그 수를 견줘 바뀌었으면 기억을 모두 버린다(`RootWorld.generation?`. 없는 세계는 바뀌지 않는다). 테스트: 관계 빼기, 다른 부모로 갈아 끼우기, 같은 ID로 더하기, 엔터티 빼기, 같은 ID의 속성 넣기, 출처 바꾸기, 속성 빼기의 일곱 걸음마다 `newGeneration` 없이 새 답. 변이 "세대를 보지 않음": 7개 실패. `newGeneration()`은 그대로 있다(같은 객체를 제자리에서 다시 고치는 경우, 그리고 단계 4가 쓴다).
- **N3** F04 길의 멤버 찾기: `memberIndex`가 일의 종류를 받는다(`MemberLookup`). F03의 `memberPositions`는 `'index-build'` 그대로, `onlyAttribute`는 `'reconcile'`(고른 키) 또는 `'root'`(뿌리 걷기, `Roots`가 넘긴다), `attributeAtStart`는 `'reconcile'`이다. 링크 종류는 0칸이면 알리지 않는다. 테스트: 엔터티 ID 색인을 데운 뒤 고른 키는 `'index-build'` 없이 `'reconcile'`만, 뿌리 걷기는 `'root'`만. 변이 "`'index-build'`로 셈": 1개 실패. F03의 고정된 일의 수 테스트(`batch`, `cascade-work`, `working-start`의 (바)·(사))는 그대로 통과한다. 엔터티 ID 색인(`positions`)은 모든 F03 명령이 만드는 것이라 F03 종류로 둔다.
- **N4** 길 잃은 `parentKey`를 가진 멤버도 슈퍼타입의 PK를 고른다(`links.test.ts`에 사례 하나).
- **N5** `LinkIndex`의 문서에 제자리에서 고치면 안 되는 필드(관계의 `id`·`parent`·`child`, 서브타입의 `supertype`, 멤버의 `id`·`entity`)를 적었다. `working-link-index.test.ts`에 글 검사 하나: `command/` 아래의 코드에 `.parent =`, `.child =`, `.supertype =`, `members[…].id =`, `members[…].entity =`가 없다(넣어 보면 실패한다).
- 검증: 단계 관문 `exit=0`(적힌 그대로), 증명 `changed=(packages/core/src/command/source-guard.test.ts)`로 `exit=0`. **80개 파일 1432개 통과**, `pnpm test` 80.23초. `own`·`append`·`remove`·`replace`와 `memberIndex`의 본문을 고쳤으므로 `editor.perf.test.ts`를 15번: 모두 통과(0.80~0.83초). 단계 3의 작업 중인 파일(`sync/reconcile.ts`, `sync/values.ts`, `testing/naive-sync.ts`, `canonicalValue`)은 이 관문 동안 작업 폴더에서 뺐다.
- **N1(리드에게, 스펙의 알려진 한계 후보)**: 여기서는 검증기가 자기 파일이나 끝 엔터티의 파일을 `schema` 오류로 뺀 링크도 맞출 수 있다고 본다(메모리 데이터를 읽는다). 그런 링크에는 끝의 검증이 `R02`를 낸다. 스펙은 고치지 않았다.

### 단계 3 (2026-11-28) — 두 번 멈추고 리드의 결정(D-08, D-10) 뒤에 완료

**멈춘 곳(리드의 결정이 필요하다)**: FR-03의 4 둘째·셋째 줄의 "이름이 같은"이 어느 이름인지 스펙이 정하지 않는다. `"아니면 E의 묶음(있던 것과 이번에 만든 것) 가운데 롤네임이 아니고, 뿌리가 원본의 뿌리와 같고, name이 원본과 같은 것이 정확히 하나이고 …"`, `"아니면 E에 원본과 name이 같은 속성이 없을 때 새 대상을 만든다."` 읽기 (가): 맞추기를 시작할 때 E의 속성에 적힌 `name`(FR-03 머리말 "한 번의 맞추기는 시작할 때 읽은 E와 부모들의 값으로 계산한다"). 읽기 (나): 이 맞추기가 끝나면 E가 갖게 될 이름(롤네임이 아닌 대상은 원본의 이름. FR-05 제안의 "자식이 갖게 될 이름들"과 같은 말). 두 읽기는 롤네임 표시 없이 이름이 원본과 다른 대상(`R06`)이나 이번에 `clearRolenames`된 대상이 있을 때 갈린다. 구체적 입력: `p`(속성 `id` 이름 `S`, PK `[id]`), `q`(속성 `k` 이름 `Old`, PK `[k]`), `c`(속성 `id` 이름 `Old`, `migratedFrom: [r.id]`, `rolenamed` 없음), 비식별 `r`(`p` → `c`)과 `q_c`(`q` → `c`)에서 `맞추기(c)`: (가)이면 `(q_c, k)`가 `name-clash`(겹친 속성 `id`)로 만들어지지 않고 `c.id`만 `S`가 된다(명령은 `R04`로 거부되고, 끝 모델에서는 그 쌍이 만들어질 수 있으므로 문구는 F03의 것). (나)이면 `c.id`가 `S`가 되고 `c.k`(이름 `Old`)가 새로 생긴다. 둘 다 검증기와 어긋나지 않아(앞은 `R04` 거부, 뒤는 오류 0) "검증기와 맞는 읽기가 하나뿐인 작은 빈 곳"이 아니다. 무작위 비교의 입력(이름이 원본과 다른 대상, 무작위 `clearRolenames`)이 이 경우에 닿는다. **지금 구현과 참조는 (나)를 쓴다**(`reconcile.ts`의 `nameOf`, `naive-sync.ts`의 `willName`). (가)로 바꾸면 두 함수만 고치면 되고 표의 사례는 이 경우를 쓰지 않는다. 결정이 나기 전에는 커밋하지 않는다.

**리드의 결정(D-08)**: 읽기 (나). 스펙 `2d95842`에 그 문장이 들어갔고 `-spec.txt`가 그 커밋으로 옮겨졌다(결정 11). 구현과 참조는 이미 (나)였으므로 코드는 그대로다. 표에 그 입력의 사례 "the names compared are those E will have (D-08) …"를 더했다(`c.id`가 `S`, 새 `c.k`가 `Old`).

**두 번째 멈춤: 멱등성**. 리드의 요구대로 결과를 한 번 더 맞추면 바뀐 것이 없다는 단언을 붙였더니 손으로 쓴 62개는 통과하고 무작위 비교는 씨앗 1~30000 가운데 373개에서 걸렸다(구현과 참조는 매번 같았다). 갈래: (1) E로 들어오는 자기 참조 353(씨앗 4), (2) PK 수가 둘 이상에서 하나 이하로 줆 15(씨앗 1228), (3) 링크의 고리로 E에 돌아오고 키가 그대로 5(씨앗 29192, 17026, 573). (3)에서는 FR-04가 E를 다시 넣지 않아 단계가 고정점에 못 미친 채 끝날 수 있었다. 멈추고 알렸다.

**리드의 결정(D-10)**: 한 번의 맞추기는 멱등이 아니고, 단계가 고정점에 닿아야 한다. 스펙 `364845c`(FR-03 머리말, FR-04: 맞추기가 E의 무엇이든 바꾸면 E를 다시 넣고, E의 키나 키에 적힌 속성의 이름 필드·타입 필드·출처 목록이 바뀌면 나가는 자식을 넣는다. 거부 없이 끝난 단계가 닿은 엔터티는 한 번 더 맞춰도 바뀌지 않는다. 끝남, FR-10, AC-11의 고정점 단락). `-spec.txt`가 그 커밋으로 옮겨졌다(결정 11).

- **도우미 `both`가 고정점까지 되풀이한다**: 첫 맞추기(`once`, 참조와 견줌) 뒤에 결과에서 E를 다시 맞추기를 바뀐 것이 없을 때까지(또는 거부까지) 하고, 매번 참조와 견준다. 롤네임 입력은 같다. **뒤의 맞추기의 시작 사실은 하위 명령의 시작 그대로다**: FR-03 "시작 상태는 이 하위 명령이 시작할 때의 사실이고, 앞뒤를 견주는 곳은 모두 이것을 쓴다". 한 단계의 맞추기는 모두 한 하위 명령 안에 있으므로 스펙이 정한다(멈출 일이 아니다). 맞춘 횟수(바뀐 것 없는 마지막 한 번 포함)가 끝남 한도(시작 모델의 속성 수 + 링크 수 + 1) 이하임을 단언한다. 손으로 쓴 행은 고정점에 닿아야 하고, 무작위 걸음은 한도의 4배까지 돌려 끝나지 않으면 "끝나지 않음"으로 세되 매번 참조와 같아야 한다(단계 4의 거부가 될 것).
- **횟수의 분포**(무작위 비교, 씨앗 1~30000, 걸음 359616개): 1번 303008, 2번 56215, 3번 393, 4번 이상 0. 끝나지 않은 것 0. **한도를 넘고서야 끝난 유한한 경우 0**(한도의 4배까지 봤다). 최대 3번. 손으로 쓴 행도 모두 한도 안이다.
- **세 갈래의 사례**(`describe('맞추기(E): 고정점과 표시 (D-10)')`): (1) 자기 참조: 이 맞추기가 지우는 키 컬럼에서 롤네임이 대상을 만들고 다음 맞추기가 지운다, 3번. (2) PK 수가 줆: 지운 대상이 둘째 PK를 비워 풀린 식별 링크가 다음에 맞춰진다, 3번(`primaryDropped` 단언). (3) 고리: 손으로 줄인 씨앗 29192, 3번, 첫 맞추기는 `keysChanged`와 `keyAttributesChanged`가 둘 다 거짓. **AC-11 (3)과 다르다**: 스펙은 "각자 부모의 `alternate` 키를 고른 비식별 고리 `a → b → c → a`"를 적었지만, 출처가 맞는 모델에서는 E에 새로 생긴 대상을 걷기가 지나는 길을 만들지 못했다(그런 출처를 적은 속성은 그 대상이 있었을 때만 생긴다). 무작위 비교가 찾은 사례는 `e1.m0`의 출처가 자식이 `e1`이 아닌 링크 `l4`(`e0` → `e2`)를 적은 언 속성이다. 단계 9의 AC-11 사례를 쓸 때 리드가 스펙의 설명을 이 모델로 바꿀지 정해야 한다.
- **단계 4가 쓰는 표시의 재료**(결과의 `change`): `keysChanged`(E의 키가 생기거나 없어지거나 `kind`·`attributes`가 바뀜. 값으로 견준다: 지운 대상이 같은 ID로 다시 생겨 키가 그대로이면 거짓), `keyAttributesChanged`(어느 키(전 또는 뒤)에 ID가 적힌 속성이 생기거나 없어지거나 이름 필드·타입 필드·출처 목록이 바뀜. 앞의 판의 `keysChanged`에서 갈라냈고 출처 목록을 더했다), 그리고 `change`가 있으면 "E의 무엇이든 바뀜". `primaryDropped`, `originsChanged`는 그대로. 행마다 하나씩: 키만, 키 속성의 출처만, 키 속성의 이름만, 둘 다 아님(`nullable`만).
- **참조가 찾은 둘째 잘못**(씨앗 22702): `keysChanged`를 값으로 견주게 하면서 쓴 `sameKeys`가 자리만 맞추고 키의 `id`·`kind`를 보지 않아, 비워져 지워진 `ak [m0]`과 새로 만든 `pk [m0]`을 같다고 봤다. 고쳤고 사례 "a removed key target made again under its id in a new primary key"를 더했다(되돌리면 그 사례가 실패한다). 변이 "키 속성 표시가 출처 목록을 보지 않음"은 4개가 실패한다. 3.7의 변이 20개는 이 판에서 다시 돌려 모두 실패를 봤다.
- **단계 4에 남기는 것**: (가) FR-04의 끝남 한도는 단계 전체에서 엔터티마다 센다. 여기서는 한 엔터티만 되풀이했으므로 여러 엔터티가 번갈아 바뀌는 단계의 횟수는 단계 4의 무작위 테스트가 본다. (나) 접미사 기억은 단계의 맞추기들이 함께 써야 한다(`ReconcileInput.suffixes`). (다) `primaryDropped`는 FR-04의 새 규칙("무엇이든 바뀌면 다시 넣는다")에 덮이지만 단계 4의 사례가 쓰도록 남겼다. (라) 위의 AC-11 (3)의 모델.

- 3.1: `testing/link-models.ts`(속성·엔터티·관계·서브타입 도우미, PC, 사슬, 마름모, 이름이 `ID`인 `id` PK 셋, 무작위 모델 생성기 `randomLinkModel`), `testing/stripped-example.ts`와 `testing/stripped-example.test.ts`, `describe('벗긴 예제')`, 테스트 2개(`validateModel`이 스펙 6장의 `R09` 하나와 `toEqual`). 결정 5대로 빈 `keys`를 키째 지운다.
- 3.2: `command/sync/reconcile.test.ts`, `describe('맞추기(E)')`, 테스트 59개(모양 11, 순서 4, 언 속성 6, 있는 대상과 롤네임 12, 합치기 9, PK 2, 값 8, 오류가 있는 모델 10, 일 1). 모든 행이 도우미 `both`를 지난다: 입력을 깊이 얼려(ES 모듈은 엄격 모드라 쓰면 던진다) `reconcile`과 3.4의 참조를 같은 입력에 돌려, 거부이면 같은 거부, 아니면 끝의 `attributes`(속성마다 `Object.keys`까지), `keys`, 세 표시, 만들지 않은 쌍, 갈린 대상, 언 속성이 같고, 입력이 실행 전의 스냅숏과 같음을 단언한다. 그 위에 사례마다 기대값을 `toEqual`로, 순서가 뜻인 곳은 출처 배열과 `Object.keys`를 따로 단언한다. 구현: `sync/reconcile.ts`, `sync/values.ts`(정규형 견주기와 사본. `model/canonical-data.ts`에 `canonicalValue`를 더했다), `testing/reconcile-harness.ts`(작업 상태를 세계로 쓰고 시작 사실을 시작 모델에서 읽는 실행 도우미).
- 3.3: 같은 파일 `describe('맞추기(E): 예제와 견주기')`, 테스트 2개. (가) 예제의 엔터티 10개가 저마다 고정점(바뀐 것 없음, 언 속성·갈림 없음). (나) 벗긴 예제에 예제의 링크와 부록 D 2·5·6의 롤네임을 주고 자식마다 한 번 맞추면 엔터티마다 이주 속성이 예제의 것과 깊이 같고(ID로 견준 맵), 목록 끝에 링크 ID 순으로 있고, PK의 구성이 같다.
- 3.4: **참조는 옮겨 썼다**. 분석의 `engine.mjs`가 남아 있어 그 구조를 `testing/naive-sync.ts`로 옮기고 지금 스펙에 맞췄다(뿌리는 경로 위의 고리만, 합치기의 값 같음과 한 번의 `R05` 확인, 출처 정렬, 정규형 견주기(`type`은 키 순서 없이, `physical.types`는 순서째), 지운 뒤에 ID 정하기, 시작 모델에서 읽는 PK 빼기, 롤네임의 세 경우와 두 `id-taken`, 언 속성 (가)(나)(다)). `sync/`의 코드를 가져오지 않는다(`slug.js`와 `compare.js`만). `reconcile.ts`보다 먼저 썼다. 3.2의 표는 모두 참조와도 견준다(위 `both`). 무작위 비교: `describe('맞추기(E): 참조와 견주기')`, 씨앗 1~20(테스트에 고정), 씨앗마다 엔터티 6개·링크 8개 이하의 모델에서 세 바퀴 동안 엔터티마다 무작위 롤네임과 `clearRolenames`로 맞추고 매번 견준다. 손으로 씨앗 1~30000을 돌려 모두 같았다(`RECONCILE_SEEDS=30000`, 93초). 씨앗 3000개의 분포: 맞추기 35862번, 바뀜 5625, 언 속성 20481, 출처 둘 이상의 대상 2121, `self-reference` 10097, `name-clash` 9340, 롤네임 `id-taken` 455, PK 수 전환 22, 갈림 5.
  - **무작위 비교가 찾은 구현의 잘못**(씨앗 2113): 처음 구현은 4의 뿌리 걷기에 3이 끝났을 때의 묶음 하나를 썼다("합치기는 같은 뿌리의 출처를 더할 뿐"이라고 보았다). 링크의 고리로 걷기가 E의 방금 합친 대상을 다시 지나면 그 합치기 뒤로 뿌리가 없어지는데, 낡은 묶음은 옛 답을 준다. FR-05("같은 맞추기 안의 앞선 변경 포함")대로 4에서 합치거나 새 대상을 만들 때마다 묶음을 새로 만든다. 사례 "roots are found again after each merge …"를 더했다(변이 20).
- 3.5: `command/link-ids.test.ts`, `describe('ID 만들기: 관계')`, 테스트 5개(재료 순서, 관계와 멤버를 합친 이름 공간 `a_b_2`·`a_b_3`, `con`은 이유 2, 쓰이는 파일은 이유 4, 직접 준 ID의 문구 셋, 63자 자르기). 인터페이스는 가짜로 채웠다. 구현: `ids.ts`의 이름 공간 `relationship`(`hasId`, `files`), 재료 `relationship`, 이름 있는 내보내기 `relationshipId`. `paths.ts`의 `NewItemFolder`에 `relationships`를 더했다(계획은 폴더를 단계 5에 두었지만 `rolenameNeeds`의 파일 공간에 필요하다. `listReservedFiles`는 그대로).
- 3.6: `command/rolename-needs.test.ts`, `describe('롤네임 안내')`, 테스트 10개. 구현 `sync/needs.ts`: `rolenameNeeds`(모델을 `readModelShape`로 확인하고, 편집기와 같은 처음 경로와 사전 폴더로 `Working`을 만들어 "만든다면"의 관계를 `append`하고, `relationshipId`로 ID를 정하고, 같은 `reconcile`을 자식에 한 번 돌려 그 링크의 쌍만 옮긴다), 제안 함수 `suggestions`(단계 5의 문구도 쓴다). `types.ts`에 `RolenameNeed`, `RolenameQuery`, `RolenameSuggestion`. `src/index.ts`에 값 `rolenameNeeds`와 타입 `RolenameNeed`만. `packages/cli/src/core-entry.test.ts`에 테스트 하나. 예제에서 관계 하나와 그 이주 속성을 뺀 10가지와 `id` 셋의 모델 18가지에서 답이 "그 링크를 데이터로 넣고 자식을 맞춘 결과"와 같다.
- 테스트를 먼저 쓴 것: 참조(3.4)는 `reconcile.ts`보다 먼저 썼다. **계획과 달라진 점**: `reconcile.ts`의 첫 초안은 표 테스트보다 먼저 썼다. 표·예제·`rolename-needs` 테스트가 구현 없이 실패하는 것은 `reconcile.ts`·`values.ts`·`needs.ts`를 빼고 돌려 봤다(모듈이 없어 실패). 3.5는 `ids.ts`를 되돌리고 돌려 4개가 실패했다. 그래서 3.7의 변이가 구현 뒤에 쓴 사례의 증명이다.
- 3.7 **깨뜨려 확인한 것**(하나씩 넣고 `reconcile.test.ts`, `rolename-needs.test.ts`, `link-ids.test.ts`를 돌린 뒤 되돌림. 실패한 테스트 수와 대표):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | 언 속성을 맞춤: 값만 / 출처만 / PK만 | 4 / 21 / 3. 셋 다 언 속성의 (가)(나) 표 |
  | 2 | 쌍 순서를 링크 ID 역순 / 입력 순서로 | 18 / 4. "the links in any order …", "a link of a smaller id merged …", `rolename-needs` "the pair order hangs on the link id" |
  | 3 | 합칠 때 출처를 끝에 붙이고 정렬하지 않음 | 3. "a link of a smaller id merged …", "a third path …", 씨앗 8 |
  | 4 | PK에서 뺄 때 시작 상태를 보지 않음 | 1. "a target without an identifying source leaves the primary key only when …" |
  | 5 | 뿌리가 달라도 이름만 같으면 합침 | 7. "the same name with another root is a clash", `rolename-needs` "a real merge …" |
  | 6 | 롤네임 대상에 합침 | 처음에 살아남았다. 사례 "a rolenamed target is never merged into, even with the source’s name and root" 를 더해 1개 실패 |
  | 7 | 끝 PK의 `R05` 확인을 뺌 | 1. "the one R05 check …(AC-07 PK의 전부)" |
  | 8 | `nullable`을 "모든 출처가 필수"로 | 2. "scope: sources of a physical and a logical link … nullable from every source", 씨앗 8 |
  | 9 | E의 `scope`가 `logical`인데 속성 `scope`를 적음 | 3. "scope: physical on an entity of scope logical", 예제 (가)(나) |
  | 10 | `type`을 원본과 같은 객체로 / 원본의 키 순서로 옮김 | 1 / 1. "values: every name and type field is copied as new data …" |
  | 11 | `type`을 키 순서까지 견줌 | 1. "canonical: a type in another key order is no change …" |
  | 12 | 갈린 묶음에 첫 원본의 값을 넣음 | 1. "a diverged bundle skips step 6 only …" |
  | 13 | 식별인 자기 참조를 고른 키와 상관없이 만들지 않음 | 4. 식별 자기 참조 두 사례, 씨앗 5·15 |
  | 14 | 새 대상의 ID를 지우기 전에 정함 | 2. "the removals come before the new ids …", "a rolename id taken … one freed by a removal is not" |
  | 15 | 제안을 지금의 자식 이름에만 견줌(잡아 두지 않음) | 1. `rolename-needs` "suggestions: the names the child will have are held first …" |
  | 16 | 제안이 자식의 속성 순서에 따라 달라짐 | 1. 같은 테스트(뒤섞은 모델) |
  | 17 | `rolenameNeeds`가 `reconcile`을 부르지 않고 이름만 견줌 | 3. "a real merge …", "the pair order hangs …", "without an id …" |
  | 18 | 준 `id`를 무시 / ID를 스스로 지음(`<parent>_<child>`) | 2 / 1. "the pair order hangs …", "without an id it answers for the id relationshipId makes" |
  | 19 | 있던 다른 링크의 쌍까지 답에 넣음 | 2. "the pair order hangs …", "without an id …" |
  | 20 (더함) | 4에서 합친 뒤 묶음을 새로 만들지 않음(위의 잘못) | 1. "roots are found again after each merge …" |

  살아남은 변이: 6 하나였고 사례를 더해 잡았다.
- 3.8 검증: 단계 관문 `exit=0`(적힌 그대로), 증명 `changed=(packages/core/src/command/source-guard.test.ts packages/cli/src/core-entry.test.ts)`로 `exit=0`. **84개 파일 1540개 통과**(1432 + 2 + 90 + 5 + 10 + 1), `pnpm test` **83.10초**(D-10 뒤 마지막 관문. 단계 2 리뷰 대응의 80.23초보다 약 3초 길다: 고정점까지 되풀이하는 도우미와 무작위 20개 씨앗의 세 바퀴). 관문의 스펙 해시 줄은 `364845c`로 통과했다. `idBase`의 본문(F03 `entity.create`의 길)을 고쳤으므로 `editor.perf.test.ts`를 15번: 모두 통과(0.80~0.82초). `source-guard.test.ts`의 보는 파일 단언에 `sync/reconcile.ts`, `sync/values.ts`, `sync/needs.ts`를 더했다. `work-ok` 표시 11개(`reconcile.ts` 8: 한 엔터티로 들어오는 링크, 한 속성의 출처 둘, 한 엔터티의 쌍, 한 엔터티의 대상, 한 키 기록의 키, 한 속성의 키, 한 속성의 `physical`의 키. `values.ts` 3: 속성 스키마의 키를 처음 한 번, 한 값의 키 둘)에 모두 이유가 있다.
- 정한 것(스펙과 계획이 열어 둔 것. 위의 멈춘 곳 말고):
  1. **출처 목록이 목록이 아닌 속성**: `migratedFrom`이 있지만 비지 않은 목록이 아니거나 항목이 두 글을 가진 기록이 아니거나 속성에 글 `id`가 없으면 언 속성처럼 그대로 둔다(추측하지 않는다. 4장 "맞출 수 없는 링크"). 그 잘 된 항목은 쌍을 채운 것으로 본다. 레코드가 아닌 속성·키 항목은 자리에 그대로 둔다. `keys`가 목록이 아니면 키를 건드리지 않는다.
  2. **(다)의 "같은 쌍"**: 바라는 쌍(맞출 수 있고 E로 들어오는 링크의 고른 키 속성)만 센다(`R04`의 `found 2`가 세는 것). 다른 출처를 두 속성이 함께 가지면 둘 다 떼어진다.
  3. **갈린 대상은 6 전체를 건너뛴다**(`nullable`과 `scope`도). 갈린 묶음의 두 출처는 첫 출처와, 받는 필드에서 그것과 다른 첫 뒤 출처.
  4. **거부의 순서**: 있던 대상에 다른 롤네임 `id`(3, 쌍 순서) → 새 대상의 롤네임 `id`가 쓰이는 중(4, 쌍 순서). 롤네임이 언 대상이나 바라지 않는 쌍에 오면 아무것도 하지 않는다(처리가 먼저 거부한다. 단계 5).
  5. **바뀐 대상의 키 순서**: 새로 쓰는 속성 기록은 스키마의 키 순서(모르는 키는 그 뒤에 원래 순서로), `physical`은 `name`, `types`, 나머지. 새 PK는 `{ id, kind, attributes }`. 바뀌지 않은 대상과 키는 같은 객체이고 바뀌지 않은 `keys`는 같은 목록이다.
  6. **정규형을 만들 수 없는 값**(JSON이 아니거나 너무 깊은 값): 같은 객체일 때만 같고, 사본 대신 그대로 옮긴다(끝의 (가)가 그 항목을 거부한다). 던지지 않는다.
  7. **`keysChanged`**: 키 목록이 바뀌었거나, 어느 키(전 또는 뒤)에 ID가 적힌 속성이 생기거나 없어지거나 그 이름 필드·타입 필드가 바뀜. `nullable`·`scope`만 바뀐 것은 세지 않는다(FR-04).
  8. **새 대상의 ID 접미사**: `reconcile`은 E의 속성 이름 공간의 접미사 기억을 선택 입력으로 받는다(F03 FR-05의 "한 `execute` 안에서 커지기만 한다"를 단계 4가 넘긴다). `rolenameNeeds`는 주지 않는다.
  9. **결과의 모양**: 계획의 것에 `frozen`(언 속성의 ID, 단계 4의 확인이 쓴다)과 만들지 않은 쌍의 `parent`(부모 자리, 제안이 쓴다)를 더했다. `R05` 확인으로 물린 쌍은 `name-clash`이고 겹친 속성은 그 이름의 첫 속성이다.
  10. **`rolenameNeeds`의 입력**: 질의에 `name`·`physical.name`이 없으므로 ID는 `<parent>_<child>`에서 만든다(이름을 주는 `relationship.create`의 ID는 다를 수 있어 부르는 쪽이 `id`를 준다. 스펙의 `id?`). 시작 사실은 모델 그대로이고 그 링크만 "없었다". 형이 틀린 질의, 모델이 FR-01의 조건을 어김, ID를 고를 수 없음(사전 폴더)은 `[]`. 부모의 `name`이 글이 아니면 부모 ID로 제안하고, 원본의 `name`이 글이 아니면 제안이 없다.
  11. **한 엔터티 안의 같은 속성 ID**(`R01`): 따로 다루지 않는다(던지지 않는다). 표가 이 입력을 쓰지 않는다. 열어 둔다.
- 열어 둔 것(다음 단계): 단계 4가 `ReconcileStart`(`sync/start.ts`)와 결과 넣기를 만든다. `rolenameNeeds`의 쌍은 `reconcile`의 `unmade`에서 옮기므로 단계 5의 문구도 같은 `suggestions`를 쓴다.

### 단계 3 리뷰 대응 (2026-11-29)

리뷰: 막는 것 0, 경고 3, 참고 3(깨끗한 모델 2만 개에서 고정점이 늘 맞았고, 리뷰어의 참조가 깨끗하고 더러운 걸음 38만 4천 개에서 같았다). 커밋 `Close the Phase 3 review`. 스펙은 리드가 W1에 맞춰 고쳤다(`31f1f78`, FR-05 "뿌리"의 마지막 두 문장. `-spec.txt`가 그 커밋이다). 변경마다 실패하는 테스트를 먼저 봤다.

- **W1** 뿌리 걷기가 맞추는 중인 E를 지날 때, 원본이 모델에 있는지를 묶음보다 먼저 봐서 이번에 만드는 대상은 "없음", 같은 ID의 죽은 속성이 있던 경우는 묶음으로 보였다. 스펙대로 `sourceOf`가 E의 속성을 묶음으로 읽는다(묶음에 그 ID가 있으면 있는 것). 참조(`naive-sync.ts`의 `rootOfAttr`)도 같은 규칙으로 따로 고쳤다. 테스트 `describe('맞추기(E): 단계 3 리뷰')`: 리뷰어의 모델(`p.x`, `q.x`가 맞출 수 없는 `l3`(`c` → `q`, 없는 `parentKey`)에서 왔다고 적음, `l1` `p` → `c`, `l2` `q` → `c`, 빈 `c`)에서 `(l2, x)`는 **합쳐진다**: `c.x` 하나, 출처 `l1`, `l2`, 만들지 않은 쌍 없음. 죽은 `c.x`(`gone`)가 있는 변형도 같다. 고치기 전에는 앞의 것이 `name-clash`였다. **바뀐 사례**: D-10 (3)의 씨앗 29192 모델은 이제 첫 맞추기에서 걷기가 방금 만든 대상을 보므로 합치기가 그 맞추기에 일어나 2번에 끝난다(전에는 3번, 끝 모델은 같다). 테스트 이름과 단언을 고쳤다.
- **W2** 한 맞추기에서 쌍 n개가 한 대상에 합쳐지면 합칠 때마다 묶음을 새로 만들어 기억을 버리고 후보의 출처를 모두 다시 걸었다(n²). 고침: (가) 대상마다 뿌리를 기억하고 합쳐도 그대로 둔다(합쳐진 쌍의 뿌리가 대상의 뿌리다). (나) 묶음을 새로 만드는 것은 지난번 뒤로 어떤 걷기가 E의 묶음을 읽었을 때뿐이다(`Roots.throughBundles`). 읽지 않은 답은 E의 묶음에 달려 있지 않으므로 FR-05의 "출처 목록이 바뀐 때보다 오래된 답" 규칙을 어기지 않는다. (다) 같은 꼴의 다른 n²: 합칠 때마다 출처를 정렬하던 것(끝에 붙을 때는 정렬하지 않는다), 정한 출처 목록을 통째로 다시 만들던 것(끝에 붙인다), 합칠 대상의 모든 원본과 값을 견주던 것(원본끼리 같음을 한 번 구해 두고 첫 원본과만 견준다). 테스트: `p` → `c` 링크 n개(250, 500)의 `'root'`가 0보다 크고 2.2배 이하(500일 때 500 이하), 부모 n개를 지나는 같은 뿌리 n개도 하한 n과 2.2배 이하. 고치기 전에는 비가 3.99였다. 변이 "묶음을 늘 새로" → 두 테스트 실패, "묶음을 새로 만들지 않음" → 씨앗 2113과 "roots are found again after each merge" 실패.
- **W3** 롤네임 대상의 갈림을 이름 필드까지 견주는 변이가 살아남았다. 사례: `c.r`(롤네임, `integer`, 출처 `(a, p.x)`와 `(b, q.y)`, 두 원본은 이름이 다르고 타입이 `string(9)`로 같다) → 타입이 `string(9)`, 갈림 없음. 변이가 이 사례로 실패한다.
- **N2** 단계 4의 결과 넣기(`putReconciled`)는 바꾼 뒤에 세대를 올리고, 단계는 넣는 동안 뿌리를 묻지 않는다(단계 4 기록).
- 검증: 무작위 비교 씨앗 1~30000(`RECONCILE_SEEDS=30000`, 112초) 모두 같다. 고정 씨앗 20개도 같다. 단계 관문 `exit=0`(스펙 해시 줄은 `31f1f78`), 증명 `changed=(packages/core/src/command/source-guard.test.ts packages/cli/src/core-entry.test.ts)`로 `exit=0`. **84개 파일 1545개 통과**(1540 + 5), `pnpm test` 74.48초. F03 시간 테스트의 길은 바뀌지 않았다(`sync/`만 고쳤다).

### 단계 4 (2026-11-29)

- 4.1: `command/sync/phase.test.ts`, `describe('맞추기 단계')`, 테스트 31개(표시 4, 고정점 7, 순서와 시작 상태 3, 끝남 4, 끝의 확인 7, 뿌리 기억 1, 낡은 멤버 색인 1, 일 4). 손으로 만든 모델을 **깊이 얼려** `Working`에 올리고(`testing/phase-harness.ts`의 `workingOf`, `pass`), 처리 흉내(작업 상태 도우미로 고치고 `marks.ts`로 표시)를 한 뒤 단계를 직접 돌린다. 거부 없이 끝난 사례마다 **닿은 엔터티를 한 번 더 맞춰도 바뀌지 않음**(`notFixed`)과, 대부분의 사례에서 독립 참조의 단계(아래)와 끝 모델이 같음을 단언한다. 세 사례(AC-11): `id → t1 → t2 → t3`의 타입 변경(4번, 매번 한 걸음), 맞추기가 줄인 PK 수(AC-09의 묶음을 하위 명령 셋으로, `b` 3번), 씨앗 29192의 줄인 고리(단계 3 리뷰 W1 뒤로 2번). 구현 전에 모듈이 없어 세 파일 모두 실패했다.
- 4.2: `command/sync/phase-random.test.ts`, `describe('맞추기 단계: 참조와 견주기')`, 고정 씨앗 20개(`PHASE_SEEDS`, `PHASE_FROM`으로 손으로 더). 씨앗마다 `randomLinkModel`, 무작위 처리 변경(키 속성의 타입이나 이름, 관계의 식별 여부)과 그 표시, 무작위 표시 1~3개(`gone` 포함), 무작위 롤네임과 `clearRolenames`. 실제 단계와 **참조의 단계**(`naive-sync.ts`의 `naivePhase`, 큐 코드를 보지 않고 FR-04에서 썼다)의 거부나 끝 엔터티(속성의 키 순서까지)와 닿은 엔터티가 같고, 끝나면 고정점이다. 손으로 씨앗 1~30000: **모두 같다**(21초). 거부 627개, **끝남 한도에 닿은 것은 1개(씨앗 28288)이고 참조도 끝나지 않는다**(식별 `l0` `e0` → `e1`과 멤버 `m0` `e1` → `e0`가 모두 PK를 골라 키가 끝없이 자란다. FR-05가 말한 경우다). 유한한 단계가 한도에 닿은 것은 0. 엔터티 하나를 한 단계에서 맞춘 횟수의 분포: 1번 35227, 2번 19596, 3번 1222, 4번 337, 5번 22, 6번 10, 10번 1(씨앗 28288의 한도). **유한한 단계의 최대는 6번**.
- 4.3: `command/phase-editor.test.ts`, `describe('편집기와 맞추기 단계')`, 테스트 6개. F03 표본 명령(`SAMPLE_COMMANDS` 모두, 단일과 묶음)은 `reconcile`을 한 번도 부르지 않고 링크 일의 종류를 하나도 알리지 않는다. 처리를 바꿔치기해 표시를 넣으면 그 하위 명령 뒤에 단계가 돌고 실행 취소된다. 단계가 던지면 그 하위 명령의 `internal`(묶음에서는 `index`와 접두), 단계의 거부는 `validation`, `issues: []`, 묶음에서 `index`와 접두. 접미사 기억은 한 `execute`의 단계들이 함께 쓰고(`x_2` 뒤에 `x_3`) 다음 `execute`에서 다시 시작한다.
- **구현**: `sync/phase.ts`(`runPhase`. 이진 힙과 들어 있음 집합, 꺼낼 때마다 코드 단위 순으로 가장 앞선 ID, 일은 `'queue'`로 본 칸마다), `sync/marks.ts`(`markEntity`, `markChild`, `markChildren`, `markKeys`, `markKeyAttribute`), `sync/start.ts`(`phaseStart`: 시작 사실을 작업 상태의 기록에서 읽는다. ID로 링크의 시작을 묻는 창구), `working.ts`(표시와 롤네임: `mark`, `marks`, `giveRolenames`, `rolenames`. `beginSubCommand`가 비운다. `putReconciled`: 바꾸는 속성과 키의 시작 사실을 먼저 적고, 넣고, 멤버 색인을 버리고, 출처가 바뀌었을 때만 세대를 올린다. `linkCount`, `attributesAtStart`, `attributeSuffixes`, `linkStarts`, `attributeFieldsAtStart`), `editor.ts`(처리가 성공한 하위 명령마다 `runPhase`. 표시가 없으면 아무것도 하지 않고 일도 알리지 않는다). 보는 파일 단언에 셋을 더했다. 새 `work-ok` 표시는 없다.
- **스펙이 이긴 곳**(계획의 단계 4 글은 D-08·D-10 전에 쓰였다):
  1. 다시 넣기: 계획 4.1·4.4 (2)는 "맞추기가 PK 수를 줄였을 때" 다시 넣는다. 스펙(D-10)대로 **맞추기가 무엇이든 바꾸면** E를 다시 넣는다. `primaryDropped`는 쓰지 않는다(변이 (2)는 "줄였을 때 다시 넣지 않음"으로 넣었고 잡힌다).
  2. 나가는 자식: 계획은 "키나 키 속성(이름·타입 필드)이 바뀐 엔터티". 스펙대로 키 속성의 **출처 목록**이 바뀐 것도 든다(`reconcile`의 `keyAttributesChanged`를 그대로 쓴다).
  3. "한 번의 맞추기는 시작할 때 읽은 값만 쓴다"와 고정점: 한 엔터티의 방문 횟수를 하나로 보지 않는다. 바뀐 엔터티마다 바뀐 것 없는 마지막 한 번이 더 든다(FR-10).
  4. 4.2의 비교 대상: 계획은 3.4의 참조(맞추기 하나)와 견준다. 리드의 요구대로 참조에 단계(`naivePhase`)를 더했다. **첫 판(닿은 엔터티를 ID 순으로 한 바퀴씩, 바뀐 것이 없을 때까지)은 씨앗 688에서 끝 모델이 달랐다**: 식별 링크의 고리에서 맞추는 순서가 다르면 다른 고정점에 닿는다. 스펙은 순서(가장 앞선 ID부터)를 정하므로 참조도 그 순서를 따르게 했다: ID 순으로 훑다가 처음 바뀌는 엔터티를 넣고 처음부터 다시 훑는다. 이 판은 30000개 모두 같다. 단계는 순서에 따라 다른 고정점에 닿을 수 있다(스펙은 순서로 결정성을 얻는다. 막을 일은 아니다).
  5. AC-11 (3): 단계 3이 남긴 대로 줄인 씨앗 29192 모델을 쓴다(스펙 6장의 대체 키 고리 설명과 다르다. 리드가 정할 일로 남는다).
- **정한 것**(스펙이 열어 둔 것):
  1. 끝남 한도의 수: 속성 수는 **하위 명령의 시작** 모델의 것(지금의 수에서 그 하위 명령이 더하고 뺀 것을 되돌린다. 작업 상태가 `insertMember`, `removeMember`, 엔터티의 `append`·`remove`, `putReconciled`마다 센다), 링크 수는 지금 색인의 수(단계는 링크를 바꾸지 않는다. 계획 결정 4의 "링크 수는 색인이 안다"). 셈은 횟수가 링크 수 + 1을 넘을 때 처음 한 번(`'guard-count'`, 엔터티 칸마다). (N + 1)번째로 꺼낼 때 거부하므로 정확히 N번 맞춘다.
  2. 닿은 엔터티 = 한 번이라도 맞춘 엔터티. 결과의 `reached`는 처음 맞춘 순서다(정렬하지 않는다: 제곱 꼴의 정렬을 두지 않으려고). 끝의 두 확인은 정렬 없이 한 번 훑어 엔터티 ID가 가장 앞선 것을 고른다.
  3. 언 속성의 확인: 원본이 지금 하나로 찾아지지 않으면 "다르다"로, 시작에 그 속성이나 원본이 없었으면 "시작에 같지 않았다"로 본다. 견주는 필드는 그 속성이 받는 것(롤네임이면 타입 필드).
  4. 표시: ID가 엔터티 하나의 것이 아니면 꺼낼 때 건너뛴다(자식도 넣은 뒤 꺼낼 때 거른다). `markKeys`는 키를 ID로 짝지어 `kind`와 `attributes`(순서째)를 견주고, 자리만 옮긴 것은 표시하지 않으며, ID가 겹친 키 목록은 같은 목록일 때만 같다고 본다.
  5. 단계의 거부: `validation` 문구는 `The command would break the model: `까지 단계가 만든다. 롤네임의 `id-taken`은 `reconcile`의 문구 그대로. 둘 다 처리의 거부처럼 편집기가 `index`와 접두를 붙인다.
  6. `putReconciled`가 넣은 속성과 키는 "제자리에서 고쳐도 되는 것"으로 내주지 않는다(바뀌지 않은 값이 시작 모델과 객체를 나눈다). 뒤의 처리가 고치면 먼저 복사한다. 엔터티 목록의 첫 복사는 F03의 `'copy'`로 센다(목록 복사는 한 번이다).
  7. 참조의 끝나지 않음: 참조 단계는 바뀜 100번이 넘으면 "끝나지 않음"이다(유한한 단계는 엔터티 6개 이하를 많아야 6번씩 맞추므로 바뀜은 그보다 적다. 1000으로 두면 씨앗 28288에서 테스트가 5초를 넘었다).
- **단계 3 리뷰 대응과의 관계**: W1~W3은 앞 커밋 `Close the Phase 3 review`에 따로 넣었다(작업 폴더의 단계 4 일을 경로로 `git stash`해 두고 고쳐 관문을 돌린 뒤 커밋하고 되돌렸다). N2: `putReconciled`는 바꾼 뒤에 세대를 올리고, 단계는 넣는 동안 뿌리를 묻지 않는다. 테스트: "뿌리 기억" 사례의 끝에서 단계 전에 만든 `Roots`가 단계가 바꾼 출처를 본다(변이 (10)이 이것으로만 잡힌다: 맞추기는 묶음마다 기억을 따로 두므로 단계 안의 맞추기끼리는 세대에 기대지 않는다).
- 4.4 **깨뜨려 확인한 것**(하나씩 넣고 세 테스트 파일을 돌린 뒤 되돌림. 계획의 16개와 리드의 것):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | 처리가 PK를 하나 이하로 만들 때 자신을 표시하지 않음 | 1. "keys: a change marks the children; two primary keys down to one …" |
  | 2 | 맞추기가 PK 수를 줄였을 때 다시 넣지 않음 | 1. "the reconcile drops the count of primary keys (AC-09) …" |
  | 3 | 롤네임인 키 속성을 타입 필드로만 견줌 | 1. "a key attribute: its name and type fields mark the children, rolenamed or not …" |
  | 4 | 큐를 넣은 순서로 꺼냄 | 1. "the entity taken is the one of the first id in code unit order (e10 before e2)" |
  | 5 | 한도 +1 / −1 | 2 / 4. "a key that keeps growing is refused after exactly …", "the attributes counted are those at the start …", "one that stops at the guard is no refusal …" |
  | 6 | 한도를 모든 엔터티의 합으로 | 20. 무작위 씨앗 여럿, "the guard is per entity …" |
  | 7 | 키 속성만 바뀌었을 때(`keysChanged`만 봄) 나가는 자식을 넣지 않음 | 4. 사슬의 일, "a bundle diverged during the phase …", 뿌리 기억 |
  | 8 | 바뀐 것이 없어도 나가는 자식을 넣음 | 21. 무작위 15개, "only an entity whose keys or key attributes changed …" 등 |
  | 9 | 시작 사실을 `execute`(묶음)의 시작 모델에서 읽음 | 1. "each sub-command uses its own start …" |
  | 10 | 출처가 바뀌어도 뿌리 기억을 버리지 않음(세대를 올리지 않음) | 처음에 살아남았다. 위 N2의 단언을 더해 1개 실패 |
  | 11 | 갈림을 단계 도중에 바로 거부 | 5. "a bundle diverged during the phase and agreeing at its end is no refusal" 등 |
  | 12 | 끝의 두 확인의 순서를 바꿈 | 1. "a diverged bundle and a frozen attribute in one phase: the diverged one is refused first" |
  | 13 | 언 속성의 확인이 시작 상태와 견주지 않음 | 2. "one that did not agree at the start passes …", 씨앗 3 |
  | 14 | 결과를 넣고 멤버 색인을 버리지 않음 | 4. "after a reconcile puts in new attributes and keys …", AC-03 마지막 사례, 고리, 씨앗 8 |
  | 15 | 속성 수를 단계마다 미리 셈 / 넘을 때마다 다시 셈 | 1 / 3. "one that stops at the guard … counted only when a count passes links + 1", "the guard is per entity …" |
  | 16 | 식별 링크의 고리를 그래프만 보고 미리 거부 | 8. "identifying cycles: one of primary and alternate keys reaches a fixpoint …", 무작위 7개 |
  | 17 | 키가 그대로인 바뀜 뒤에 E를 다시 넣지 않음 | 4. "the self-reference id → t1 → t2 → t3 …", 편집기 사례 등 |
  | 18 | 접미사 기억 하나를 `execute`를 넘어 함께 씀 | 1. "the ids a phase makes grow within one execute and start again in the next" |
  | 19 | 맞추기마다 새 접미사 기억 | 1. 같은 테스트 |

  (5)와 (9)는 리드의 "한도 하나 어긋남", "묶음의 시작 사실"과 같다. 살아남은 변이: (10) 하나였고 단언을 더해 잡았다.
- 4.5 검증: 단계 관문 `exit=0`(적힌 그대로, 스펙 해시 줄은 `31f1f78`), 증명 `changed=(packages/core/src/command/source-guard.test.ts packages/cli/src/core-entry.test.ts)`로 `exit=0`. **87개 파일 1603개 통과**(1545 + 31 + 21 + 6), `pnpm test` **74.52초**. `editor.ts`를 고쳤으므로 `editor.perf.test.ts`를 15번: 모두 통과(한 번에 0.76~0.78초).
- 스펙과 계획 사이의 어긋남, 스펙 안의 빈 곳: 멈출 것은 찾지 못했다(위 "스펙이 이긴 곳"과 "정한 것"이 전부다). 5장의 명령은 모두 적힌 그대로 돌았다.


### 단계 4 리뷰 대응 (2026-11-29)

리뷰: 막는 것 1(C1, 스펙의 빈 곳), 경고 2, 참고 4. 리드가 스펙을 고쳤다(`161cc2e`, FR-04 닫기·끝남 한도, `-spec.txt`가 그 커밋이다. D-11). 커밋 `Close the Phase 4 review`. 단계 5의 일은 작업 폴더에서 따로 떼어 두고(경로를 적은 패치와 새 파일) 이 커밋을 먼저 했다. 고치기 전에 새 테스트가 실패하는 것을 봤다(지금 코드 위에 `phase.ts`·`working.ts`만 되돌려 C1·W1과 바뀐 끝남 사례 6개가 실패).

- **C1 닫기**(`sync/phase.ts`): 큐가 비면, 닿은 엔터티 가운데 마지막으로 맞춰진 때의 출처 변경 수가 지금의 출처 변경 수보다 작은 것을 모두 다시 넣는다. 그런 것이 없을 때만 끝난다. 출처 변경 수는 단계 안에서 `originsChanged`인 맞추기마다 1 는다(바뀐 것 없는 맞추기는 출처를 바꾸지 않는다). 닫기의 훑기는 `'queue'`로 닿은 엔터티 수만큼 센다(닿은 것이 없으면 부르지 않는다). 테스트 `describe('맞추기 단계: 단계 4 리뷰')` "C1 …": 리뷰어의 모델(`e`, `g`, `h`, `p`, `q`, 비식별 `lgp`·`lhg`·`lhq`·`lpe`·`lqe`, 표시 `e`·`g`)에서 `e.t`의 출처가 `lpe/pk1`, `lqe/qk`이고 닿은 엔터티가 모두 고정점이며 참조와 같다. **바뀐 기대**: 씨앗 29192의 고리에서 `e0`의 맞추기가 2번 → 3번(닫기가 하나 더한다. 끝 모델은 같다).
- **참조**(`testing/naive-sync.ts`의 `naivePhase`): 앞 판은 "닿은 것을 ID 순으로 훑다 처음 바뀌는 것을 넣고 처음부터"였다. 새 FR-04와 같은 결과를 보장하지 않으므로(닫기 전에는 큐에 없는 엔터티를 훑기가 먼저 맞춘다) 스펙의 글 그대로 다시 썼다: 정렬한 평범한 집합의 큐, 바뀌면 다시 넣기, 키나 키 속성이 바뀌면 자식, 비면 닫기. `sync/`의 코드를 가져오지 않는다.
- **W1 끝남 한도**(`sync/phase.ts`, `working.ts`): (A + L + 1), A는 닿은 엔터티들이 하위 명령 시작에 가진 속성 수의 합(`attributesAtStartOf`: 엔터티마다의 더하고 뺀 수를 `Working`이 센다. 모델 전체를 세던 `attributesAtStart`와 `linkCount`는 지웠다), L은 닿은 엔터티에서 나가거나 들어오는 링크 수(지금 상태, 링크 하나는 한 번). 허용치는 처음 1이고, 어느 엔터티의 횟수가 허용치를 넘을 때 A·L을 세어 새 허용치로 하고 그래도 넘으면 거부한다. 세는 일은 `'guard-count'`로 닿은 엔터티와 그 링크마다 한 칸. 테스트 "W1 …": 키를 늘리게 바꿔치기한 맞추기에서 상관없는 엔터티·관계 2000개를 더해도 거부까지의 맞추기 수(4)와 `'guard-count'`가 같다. 기존 끝남 사례 넷의 수를 새 규칙으로 고쳤다(5 → 4, 시작 속성 수는 `e`의 것으로 바꾼 사례 6, 엔터티마다 사례는 `e` 5·`f` 6, `'guard-count'` 1 → 2 등. 테스트 안의 주석이 셈을 적는다).
- **W2**: (a) 끝의 두 확인에 걸린 엔터티가 둘인 사례(`c`, `d`가 갈림, 그리고 언 속성) — 첫 ID `c`를 적는다. (b) 합성 키 안의 순서만 바꾼 `setKey`가 자식을 표시하고 고정점이며 참조와 같다. 대상 속성의 자리와 출처는 바뀌지 않는다(쌍 순서는 같은 링크 안의 자리라 한 링크의 출처 하나뿐인 대상에서는 보이지 않는다).
- **무작위 비교**(`phase-random.test.ts`): 리뷰어가 쓴 처리 변경(PK에 새 속성, 키 속성 빼기, PK 뒤집기·지우기, 관계 지우기, `parentKey`·선택 카디널리티·`scope` 바꾸기, 물리명·용어 바꾸기)을 `edit`에 더하고, 롤네임을 준 링크의 자식을 반쯤 표시하고, 모델에 "실제 쌍 + 없는 링크의 출처"를 가진 키 밖 속성과 그 속성에서 이주했다고 적은 키 속성을 가끔 더한다(`withStaleOrigins`). **왜 앞 판이 못 잡았나**: 처리 변경이 키 속성의 값과 식별 여부뿐이었고, C1의 모양(키 속성의 출처가 부모의 키 밖 속성을 가리키고, 그 속성이 없는 링크의 출처를 가져 단계 안에서 떼어짐)이 생성기에서 거의 나오지 않는다. 새 생성기로도 **고치기 전 코드가 씨앗 1~100000에서 한 번도 걸리지 않았다**(리뷰어의 씨앗 12868은 리뷰어의 생성기와 씨앗 사상에서만 나온다). 그래서 C1은 이름 붙인 사례가 지킨다. 무작위 비교의 고정점 단언은 앞 판에도 닿은 엔터티 모두(`notFixed(…, reached)`)를 봤다.
- **씨앗 25651**: 끝없이 자라는 식별 고리를 단계가 한도로 거부한 뒤 참조가 그 한도 없이 100번까지 맞추며 뿌리 기억 없는 걷기가 느려져 멈춘 듯했다(제품 코드가 아니다). 한도로 거부된 단계에서는 참조를 그 단계가 한 맞추기 수로 묶는다.
- **손으로 돌린 비교**(씨앗 1~30000, 새 참조): 모두 같다(약 26초). 거부 894, 끝나지 않음 1(씨앗 25651), **유한한 단계가 한도에 닿은 것 0**. 엔터티 하나를 한 단계에서 맞춘 횟수: 1번 26358, 2번 29235, 3번 8330, 4번 820, 5번 165, 6번 11, 7번 6, 12번 1(끝나지 않는 것). 유한한 단계의 최대는 7번(앞 판 6번. 닫기가 더한다).
- **깨뜨려 확인한 것**: 닫기를 뺌 → 2(C1, 씨앗 29192). A를 모델 전체로 → 4(W1 등). 끝의 확인이 마지막 ID를 고름 → 1(W2 (a)). 키 안 속성을 집합으로 견줌 → 1(W2 (b)).
- 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `161cc2e`), 증명 `changed=(packages/core/src/command/source-guard.test.ts packages/cli/src/core-entry.test.ts)`로 `exit=0`. 87개 파일 1607개 통과, `pnpm test` 74.88초. F03 시간 테스트의 길은 바뀌지 않았다(표시가 없으면 단계는 첫 줄에서 돌아간다).


### 단계 5 (2026-11-29)

- **멈춘 곳 한 번**: 일하는 중에 작업 폴더의 스펙이 고정된 해시(`31f1f78`)와 달라졌다(리드의 단계 4 리뷰 수정. 아직 커밋되지 않았다). 관문의 스펙 줄이 실패하고 결정 11이 그런 트리에서의 단계를 막으므로 커밋 전에 멈추고 알렸다. 리드가 `161cc2e`로 커밋하고 `-spec.txt`를 옮긴 뒤, 단계 4 리뷰 대응을 따로 커밋하고(위) 그 위에 이 단계를 다시 얹었다. 리뷰 대응이 바꾼 단계 5의 기대는 없다(모든 테스트와 변이가 그대로 통과·실패했다).
- 5.1: `schemas.test.ts` "명령 스키마": 20종(`APPENDIX_A`에 셋), `formatPosition`의 관계 자리(형식에 자리가 없는 `rolenames`·`clearRolenames`·`resync`는 따로), `TRANSCRIBED`에 `verbPhrase`·`cardinality`·`referentialIntegrity`, 배열 갈래의 `clearRolenames`(`minItems: 1`), 새 갈래 `rolenames`(엔터티 스키마의 속성 `name`과 `physical.name`을 옮긴 것, `id`는 생성에만)와 `resync`(`const: true`), 고정 목록에 관계 자리 아홉. 조건부 규칙: `relationship.create`의 `allOf`가 형식의 두 조건이고 다대다 쪽 `then`에 `rolenames: false`가 더해진 것, `relationship.update`의 `set.allOf`가 `{ if: { required: [kind] }, then: { allOf: <형식의 allOf> } }`인 것을 `toEqual`로. `testing/commands.ts`에 표본 셋(예제에서 `tag` → `category` 생성, `customer_places_order`의 `cardinality`, `order_ships_to` 삭제)과 AC-01의 관계 `invalid-command` 열한 가지(`LINK_REJECTED_INPUTS`, 문구는 F03의 첫 오류 규칙 그대로. 루트의 `if` 실패가 먼저라 다대다 조건은 `/ must match "then" schema`다). 수 17 → 20: `handlers.test.ts`, `undo-roundtrip.test.ts`, `cli`의 `core-entry.test.ts`. `serializable.test.ts`·`hostile.test.ts`는 수가 없어 고치지 않았다(표본 셋을 그대로 돈다). `phase-editor.test.ts`(단계 4의 파일)의 "F03 표본은 맞추기를 부르지 않는다"는 관계·서브타입 표본을 뺀 것으로 돈다.
- 5.2: `paths.test.ts`의 `listReservedFiles` 셋을 네 폴더로. `link-ids.test.ts`에 `describe('ID 만들기: 서브타입과 멤버')`(재료 `<supertype>_type`, `<supertype>_<entity>`, 서브타입은 이유 다섯, 멤버는 이유 1뿐). `m2m-subtype.test.ts` "ID와 경로": `con`, `a_b_2`, 관계·멤버 ID에 걸리는 직접 준 ID, `reservedFiles`의 `relationships/a_b.yaml`, 저장하고 다시 읽기. **같은 ID 함수**: `vi.mock('./ids.js')`로 `relationshipId`를 감싸 `id` 없는 생성이 그 함수 객체를 한 번 부르고 결과의 `id`가 그 반환값이며, `rolenameNeeds`도 같은 함수를 부른다. 구현: `ids.ts`(이름 공간 `member`·`subtype`, 재료 `subtype`·`member`), `paths.ts`(`NewItemFolder`에 `subtypes`, 네 폴더), `working.ts`(`relationshipSpace`, `memberIdSpace`, `subtypeSpace`). `needs.ts`가 손으로 만들던 공간 대신 `working.relationshipSpace()`를 쓴다(같은 파일·이름 공간을 한 곳에서).
- 5.3: 새 테스트 파일과 `describe`: `migration.test.ts` "이주 규칙"(AC-02 전부, 12개. **AC-02를 닫는다**), `relationship-delete.test.ts` "관계 삭제"(관계 행, 교체, 두 배치의 엣지, 7개), `kinds.test.ts` "전환과 롤네임"(16개), `unification.test.ts` "단일화"(14개), `m2m-subtype.test.ts` "다대다와 서브타입", "ID와 경로"(7개), `link-refusals.test.ts` "거부 문구: 관계와 서브타입"과 "관계 명령: 감시"(20개), `rolename-needs.test.ts`에 둘째 `describe('롤네임 안내')`(13개). 모든 사례는 `testing/link-scenario.ts`의 `scenario`/`step`을 지난다: 시작 모델을 깊이 얼리고, 받아들여진 명령마다 끝 모델의 **모든 엔터티**를 한 번 더 맞춰도 바뀌지 않음(일부러 어긋난 시작에서 닿지 않는 엔터티만 이름으로 뺀다), 오류 없던 시작이면 R04~R08이 없음(일부러 만들지 않은 쌍의 R04 `found 0`만 허용), `undo`가 시작 모델과 `toBe`, `redo`가 결과와 `toBe`, 거부면 모델과 `canUndo`가 그대로. 부록 B의 행마다 `link-refusals.test.ts`의 `refusedBoth`가 `code`, `message` 전체, `issues`와 묶음의 둘째 하위 명령으로서의 `index` 1·접두를 본다(끝의 검증 거부는 `index`가 없음을 본다). 롤네임 문구(결정 8)는 끝의 `issues`에서만 구한다: `needs.ts`의 `rolenameMessage`가 돌려줄 `R04` `found 0`의 링크(문구 앞의 따옴표 ID로 찾고, 파일과 문구 전체로 다시 확인한다)의 자식을 끝 상태에서 순수 `reconcile`로 한 번씩 보고, 지금도 만들어지지 않는 쌍을 자식 ID, 쌍 순서로 고른다. `rolenameNeeds`와 맞음: 오류 없는 예제 변형과 `id` 셋의 모델(18)에서 `id`를 준 것과 주지 않은 것 둘 다, 제안을 그대로 주면 만들어짐. 오류가 있는 예제(자기 참조 파일만 뺀 것, `R02` 하나)에서는 거부를 단언하지 않고, `category`로 들어오는 비식별 링크 열 개마다 `issues`의 `R04` `found 0`이 답의 `needed`와 쌍마다 같다. 감시 셋(표시하지 않는 수정은 `reconcile` 0번이고 고칠 수 있는 `R06`이 남음, 롤네임 입력이 다음 하위 명령에 새지 않음, 겹친 링크 ID는 `Working`의 고치는 도우미를 한 번도 부르지 않음). 구현: `handlers/relationship.ts`(생성·수정·삭제), `handlers/links.ts`(링크 보기의 전후, 대상 찾기, FR-05의 조건, FR-07 (1)(2)의 언 대상), `registry.ts`, `types.ts`, `schemas.ts`, `editor.ts`(끝의 검증 (나)의 문구), `sync/reconcile.ts`(`pairKey`와 `frozenBy`를 내보낸다. `isFrozen`은 `frozenBy`를 부른다. 언 속성의 규칙이 한 곳이다). 보는 파일 단언에 `handlers/links.ts`, `handlers/relationship.ts`. 새 `work-ok`는 하나(`rolenames` 기록 하나의 키).
- **테스트를 먼저 쓴 것**: 스키마·경로·ID·표본·수의 테스트는 구현 전에 돌려 35개가 실패하는 것을 봤다. **계획과 달라진 점**: 처리와 문구는 동작 테스트보다 먼저 썼다. 동작 테스트가 구현 없이 실패하는 것은 `registry.ts`와 `editor.ts`만 앞 커밋으로 되돌려 돌려 봤다(새 파일 일곱과 표본을 쓰는 넷에서 99개 실패). 그래서 아래 변이가 동작 테스트의 증명이다.
- 5.4 **깨뜨려 확인한 것**(하나씩 넣고 새 파일 일곱과 `schemas.test.ts`·`handlers.test.ts`를 돌린 뒤 되돌림. 단계 4 리뷰 대응 뒤에 다시 돌려 같은 결과):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | 생성이 자식을 표시하지 않음 | 44. 이주 규칙 전부 등 |
  | 2 | 삭제가 엣지를 빼지 않음 / 첫 배치에서만 뺌 | 3 / 1. "order_bills_to: its edge goes …", "an edge of the id in two layouts goes from both" |
  | 3 | `set.verbPhrase`가 자식을 표시 | 2. "an update that marks nothing reconciles nothing …", "sources that differ: set.verbPhrase leaves c alone …" |
  | 4 | 선택 여부를 바꾸는 카디널리티가 표시하지 않음 | 2. "the cardinality: zero-or-one takes nullable away …", 표본 `relationship.update` |
  | 5 | 롤네임 입력이 다음 하위 명령까지 남음 | 1. "a rolename does not leak to the next sub-command …" |
  | 6 | 한 쌍에 둘 다 있을 때 `clearRolenames`가 이김 | 처음에 명령 수준의 사례가 없어 사례 "a rolename and its clearing for one pair in one command …"를 먼저 더했다. 1 |
  | 7 | `rolenames`를 `clearRolenames`보다 먼저 검사 | 1. "clearRolenames before rolenames" |
  | 8 | 겹친 링크 ID 검사를 항목을 고친 뒤에 | 2. 겹친 ID 사례, "a shared link id is refused before any working-state change" |
  | 9 | 다대다가 이주함(고른 키를 비우지 않음) | 11. 사례 "many-to-many migrates nothing, though its parent has a primary key"를 먼저 더했다(속성 없는 엔터티의 다대다로는 보이지 않는다) |
  | 10 | 언 속성이 하나뿐인 대상인 쌍에 롤네임을 받음 | 3 |
  | 11 | `set.kind`의 조건부 규칙을 `set`에 적용하지 않음 | 47(컴파일된 스키마가 다르다), "set.kind many-to-many and set.cardinality" 포함 |
  | 12 | 언 대상이 있는 식별 링크의 전환을 받음 | 2 |
  | 13 | 문구가 처음 찾은 쌍(만든 순서 = `issues`의 순서)을 고름 | 1. "the first by child id, then pair order …"((라)) |
  | 14 | 문구를 단계들이 건너뛴 쌍의 기록으로 만듦 | 17. (가)(다) "a pair made and gone in the batch …", (마) 등 |
  | 15 | 돌려주지 않는 `R04`의 쌍을 셈 | **처음에 살아남았다.** 사례 "of one link, a pair whose R04 the start had already is not named or counted"(같은 링크의 옛 쌍과 새 쌍)를 더해 1 |
  | 16 | 롤네임 문구의 거부에 `index`를 붙임 / `issues`를 비움 | 16 / 13 |
  | 17 | 처리가 `relationshipId` 대신 같은 규칙의 코드를 따로 가짐 | 1. 감시 사례 |

  살아남은 변이: 15 하나였고 사례를 더해 잡았다. 6과 9는 넣기 전에 명령 수준의 사례가 없음을 보고 먼저 더했다.
- **스펙이 이긴 곳**(계획의 글과 다른 것):
  1. 맞출 수 없는 식별 링크의 전환(계획 5.3 "링크를 맞출 수 없거나 그 대상 가운데 언 것이 있을 때 … 거부"): 스펙 FR-07 (1)은 "그 링크의 대상 가운데 언 속성이 있으면 거부"다. 대상이 없는 맞출 수 없는 식별 링크의 전환은 받는다(AC-07 "끝이 없는 부모를 가진 식별 관계를 비식별로 바꿔도 자식의 PK가 그대로다"의 사례가 그것이다).
  2. 끝남 한도(계획 결정 4, 9.3의 "`'guard-count'`가 0"): 단계 4 리뷰 뒤의 스펙(A + L + 1, 닿은 부분만)이 이긴다. 허용치가 처음 1이라 둘째 맞추기에서 한 번 센다. 단계 9의 "상관없는 1000개에서 `'guard-count'`가 0"은 "같다"로 읽어야 한다(리드가 정할 일).
- **정한 것**(스펙이 열어 둔 것):
  1. FR-05의 조건은 그 명령의 `unset`·`set`을 적용한 **뒤**의 상태("지금 고른 키")에서 본다. 같은 명령의 `set.parentKey`와 그 새 키의 속성에 주는 롤네임이 받아들여진다. 테스트는 이 조합을 쓰지 않는다.
  2. FR-07 (1)은 `set`을 적용하기 전, 롤네임 조건보다 먼저 본다. (2)는 관계 항목을 지운 뒤(지운 링크의 출처는 얼리지 않는다), 엣지를 빼기 전에 본다. 두 거부가 한 명령에 함께 걸리는 사례는 쓰지 않았다.
  3. 언 속성 문구의 `<link>`는 `frozenBy`가 낸 첫 얼린 출처의 링크다. 출처 목록이 기록의 목록이 아니어서 얼었으면 첫 잘 된 출처의 링크다(명령으로는 닿지 않는다).
  4. 롤네임 문구의 "이미 그 이름인" 이름은 원본의 `name`이다(겹친 속성이 갖게 될 이름과 같다). 제안을 만들 수 없으면(이름이 글이 아님) `; for example …`를 뺀다. 제안은 그 자식의 `name-clash`인 만들지 않은 쌍 모두를 쌍 순서로 돌며 구한다(그 링크의 쌍만 도는 `rolenameNeeds`와는 다른 링크의 쌍이 함께 걸릴 때만 다르다).
  5. 수정에 `set`·`unset`이 없으면(롤네임, `resync`만) 관계 항목을 소유하지 않는다. 표시는 링크 보기의 `kind`·`parentKey`·`scope`·선택 여부·`wellFormed`를 전후로 견준다.
  6. AC-15의 오류가 있는 모델: 어떤 링크를 물을지 스펙이 적지 않는다. `category`로 들어오는 비식별 링크 열 개로 했다(식별 링크는 `category`의 키를 넓혀 `product`로 가는 있던 링크에 롤네임이 필요해지고, 그것은 스펙대로 답이 아니라 명령의 거부가 알린다).
- 5.5 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `161cc2e`), 증명 `changed=(packages/core/src/command/source-guard.test.ts packages/cli/src/core-entry.test.ts packages/core/src/command/schemas.test.ts packages/core/src/testing/commands.ts packages/core/src/command/handlers.test.ts packages/core/src/command/undo-roundtrip.test.ts packages/core/src/command/paths.test.ts)`로 `exit=0`. **93개 파일 1729개 통과**(1607 + 122), `pnpm test` **74.63초**. F03 시간 테스트의 길(성공한 `attribute.update`)은 바뀌지 않았다(`editor.ts`는 끝의 검증이 거부할 때만 문구를 구한다).
- 열어 둔 것: 멤버 문구와 멤버의 FR-07 (2)(단계 6), F03 처리가 표시를 부르는 사례들(AC-06의 자기 참조와 PK, `id → t1 → t2 → t3`의 타입 변경, AC-07의 이름 전파·언 속성의 확인, 언 속성이 따라가지 못함의 행. 단계 7).

### 단계 5 리뷰 대응 (2026-11-29)

리뷰: 막는 것 0, 경고 4(모두 테스트가 없거나 스펙에 문장이 없는 곳. D-13). 리드가 구현의 동작을 스펙에 네 문장으로 적었다(`b310bd9`: FR-05 "받는 조건"의 `unset`·`set` 뒤, FR-07의 "그 링크의 대상"은 출처를 가진 속성 모두, 부록 A의 FR-07 (1)·(2)의 자리. `-spec.txt`가 그 커밋이다). 커밋 `Close the Phase 5 review`. 코드는 바꾸지 않았다. 테스트는 `kinds.test.ts`의 `describe('전환과 롤네임: 단계 5 리뷰')` 넷이고, 지금 코드에서 쓰자마자 통과하므로 변이로 실패를 봤다(하나씩 넣고 `command/` 전체를 돌린 뒤 되돌림).

| # | 지적 | 사례 | 변이 | 실패 |
| --- | --- | --- | --- | --- |
| 1 | 관계의 `scope` 변경이 자식을 표시하는지 | PC의 비식별 `r`에 `set.scope: physical` → `c.id`에 `scope: physical`, 이어서 `unset: [scope]` → `scope` 키가 없다 | `syncChanged`에서 `before.scope !== after.scope ||`를 지움 | 1(이 사례) |
| 2 | 롤네임 조건을 그 명령의 `set`/`unset` 뒤에 봄 | `p`(`id`, `nm`, PK `[id]`, AK `ak` `[nm]`), `c`(`seq`, 이름이 `nm`인 `cnm`)에 `r`을 만든 뒤 `{ set: { parentKey: ak }, rolenames: { nm: { name: pnm } } }` → `issues` 0개, `c`에 롤네임 속성 `pnm`(출처 `(r, nm)`)이 끝에 생긴다 | 롤네임 조건을 `applyUpdate` 앞으로 | 1(이 사례. `not-found`가 된다) |
| 3 | FR-07 (1)과 롤네임 조건의 순서 | PK 없는 `p`(`id`), `c`(`seq`, `id` ← `(r, id)`, PK `[seq, id]`), 식별 `r`에 `{ set: { kind: non-identifying }, rolenames: { id: { name: x } } }` → 고칠 수 없는 속성 문구(`"id"`, `"c"`, `"r"`), `not-found`가 아니다 | FR-07 (1)의 확인을 롤네임 조건 뒤로 | 2(이 사례, `link-refusals.test.ts`의 행) |
| 4 | "그 링크의 대상"의 넓은 읽기 | `p`(`id`, `x`, PK `[id]`), PK 없는 `q`(`x`), `c`(`id` ← `(r, id)`, `x` ← `(r, x)`·`(q, x)`, PK `[id, x]`), 식별 `r`, 비식별 `q`에서 `r`을 비식별로 → 고칠 수 없는 속성 문구(`"x"`, `"c"`, `"q"`). `(r, x)`는 `r`이 더는 고르지 않는 낡은 출처다 | `frozenTarget`이 맞출 수 있는 링크에서는 원본이 고른 키에 있는 출처만 대상으로 봄(좁은 읽기) | 1(이 사례). 처음 넣은 변이(쌍을 가진 속성만, 맞출 수 없는 링크에서도)는 너무 넓어 6개가 실패했다. 좁은 읽기만 남기도록 고쳐 넣었다 |

- **서브타입 처리와 새 순서 문장**: `subtype.removeMember`와 `subtype.delete`는 링크(멤버, 마지막이면 묶음째)를 없앤 바로 뒤, `removeEdges` 전, 표시(단계) 전에 FR-07 (2)를 보고 `subtype.delete`는 멤버 순서로 본다(`frozenAfter`). `relationship.delete`도 같은 자리다. FR-07 (1)은 `relationship.update`에만 있고 `unset`·`set` 전, 롤네임 조건 전이다. 고칠 것이 없다.
- 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `b310bd9`), 증명 `changed`는 단계 6과 같은 일곱(`kinds.test.ts`는 기준 커밋에 없는 F04 파일이라 표에 들지 않는다)으로 `exit=0`. **94개 파일 1815개 통과**(1811 + 4), `pnpm test` **76.15초**. F03 시간 테스트의 길은 바뀌지 않았다(테스트만 더했다).

### 단계 6 (2026-11-29)

- 6.1: `schemas.test.ts` "명령 스키마": 26종(`APPENDIX_A`에 여섯), `formatPosition`의 서브타입 자리(멤버 명령의 필드는 `/properties/members/items/properties/…`, `subtype`·`before`와 `resync`는 자리가 없다), `TRANSCRIBED`에 `completeness`·`exclusivity`·`discriminatorValue`, 새 갈래 `members`(형식의 멤버에서 `id`만 선택으로 바꾼 것. `entity`·`id`는 공통 ID, `discriminatorValue`는 형식의 것을 `toEqual`), 고정 목록에 서브타입 자리 다섯. `testing/commands.ts`에 표본 여섯(`subtype.create`·`addMember`는 빈 모델에 명령으로 만든 `s`·`m`에서, 나머지 넷은 예제의 `customer_type`에서)과 서브타입 `invalid-command` 다섯(멤버 없음, `entity` 없는 멤버, `set.supertype`, 멤버의 `set.entity`, `resync: false`). 수 20 → 26: `handlers.test.ts`, `undo-roundtrip.test.ts`, `cli`의 `core-entry.test.ts`. `serializable.test.ts`·`hostile.test.ts`는 수가 없어 고치지 않았다(표본 여섯을 그대로 돈다). F04의 파일 `phase-editor.test.ts`의 "F03 표본만" 수를 `- 3` → `- 9`로(관계·서브타입 표본 아홉을 거른다). `command/handlers-links.test.ts`, `describe('명령 동작: 관계와 서브타입')`, 테스트 11개: 링크 표본 아홉마다 깊이 얼린 시작에서 기대 항목, 고정점, 시작 모델이 스냅숏과 같음, `undo`가 같은 객체. 아홉 종류를 섞은 예제의 묶음(새 관계, 만들고 고치고 지우는 서브타입, 멤버를 빼고 같은 ID로 다시 넣기, 식별로 바꾸기, 관계 지우기)이 받아들여지고 고정점이며 `undo`·`redo`가 같은 객체다.
- 6.2: `m2m-subtype.test.ts` "다대다와 서브타입"에 7개(AC-10의 서브타입 전부: `s_type`·`s_m1`·`s_m2`, 두 엔터티의 `id`와 PK, 저장한 글의 키가 `id`·`supertype`·`discriminator`·`members`뿐, `before`, `discriminatorValue` 넣기·지우기, `completeness`·`exclusivity`, 없는 `discriminator`의 `R02`, `subtype.delete`의 세 엔터티, 슈퍼타입인 멤버의 `R04` `found 0`, `scope: physical`과 `unset`), "ID와 경로"에 3개(관계 `s_m1`이 있으면 `s_m1_2`이고 직접 준 `s_m1`은 `id-taken`, 첫 멤버 ID 없이·둘째 `s_m1`이면 첫째가 `s_m1_2`, 같은 ID 둘은 `id-taken`, 서브타입 ID의 이름 공간과 이유 2·`reservedFiles`, 멤버 ID가 관계 ID에 걸림, 저장하고 다시 읽기). `relationship-delete.test.ts` "관계 삭제"에 4개(AC-04의 `subtype.removeMember`·`subtype.delete`·하나씩 둘 다, 손으로 넣은 멤버 엣지는 빠지고 묶음 ID와 다른 ID의 엣지는 남음. **AC-04를 닫는다**). `link-refusals.test.ts`에 `describe('거부 문구: 서브타입과 멤버')` 10개(없는 서브타입·멤버·`before`, `subtype.create`와 멤버 명령의 찾는 순서, 서브타입·멤버의 `ambiguous-target`, 겹친 링크 ID가 `id-taken`보다 먼저, **없는 `subtype`이나 없는 `id`와 겹친 멤버 ID를 함께 가진 명령은 `not-found`**, 멤버·서브타입의 `id-taken`과 묶음 ID가 먼저, 언 대상을 가진 멤버의 `removeMember`·`subtype.delete`(FR-07 (2)), 멤버 문구)와 `describe('서브타입 명령: 감시')` 3개(`discriminatorValue`만, `completeness`·`exclusivity`, `discriminator`는 `reconcile` 0번이고 엔터티 목록이 그대로; `resync`와 `scope`는 멤버 엔터티만 맞춤; 겹친 멤버 ID는 `Working`의 고치는 도우미를 한 번도 부르지 않음). `rolename-needs.test.ts`의 둘째 `describe('롤네임 안내')`에 3개(멤버 문구, 관계와 섞이면 쌍 순서로 첫 것과 ` (and 1 more)`, 멤버의 쌍은 제안 이름을 잡아 두지 않음, 슈퍼타입 자신인 멤버는 F03 문구. **AC-10, AC-15를 닫는다**).
- **구현**: `handlers/subtype.ts`(여섯 처리), `schemas.ts`, `types.ts`, `registry.ts`, `sync/needs.ts`(`rolenameMessage`가 멤버 링크도 본다: 파일은 서브타입 항목의 것, 멤버의 `name-clash`는 부록 B의 멤버 문구, 제안 없음). 보는 파일 단언에 `handlers/subtype.ts`. 새 `work-ok`는 없다. 작업 상태의 도우미(`insertSubtypeMember`, `removeSubtypeMember`, `memberIdSpace`, `subtypeSpace`)와 `subtypes` 폴더는 단계 1·5의 것을 그대로 썼다.
- **테스트를 먼저 쓴 것**: 위 테스트를 모두 쓴 뒤 구현 없이 돌려 11개 파일 가운데 10개에서 **83개가 실패**하는 것을 봤다(종류가 없어 `invalid-command`이거나 스키마·표본 단언). 구현 뒤 처음 실행에서 모두 통과했다. 그래서 아래 변이가 동작 테스트의 증명이다. 변이 16을 넣기 전에 그것을 볼 사례가 없어 "멤버의 쌍은 제안 이름을 잡아 두지 않음"을 먼저 더했다(구현 위에서 쓴 테스트라 변이로 실패를 봤다).
- 6.3 **깨뜨려 확인한 것**(하나씩 넣고 위의 테스트 파일 열한 개를 돌린 뒤 되돌림. 계획의 9개와 내 것 14개):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | 만든 멤버 ID를 직접 준 ID보다 먼저 정함(한 번에 훑음) | 1. "member ids: a relationship s_m1 moves …" |
  | 2 | 마지막 멤버를 빼고 빈 묶음을 남김 | 1. "both members taken out one by one remove the same file" |
  | 3 | `subtype.update`의 `scope` 변경이 표시하지 않음 | 3. 섞인 묶음, 감시 "resync … and a scope", "the scope of a subtype is its members’" |
  | 4 | 멤버를 비식별로 다룸(`memberLink`의 `identifying: false`) | 38 |
  | 5 | `before`를 무시 | 4. 표본 `addMember` 둘, "s_m1, s_m3, s_m2", 섞인 묶음 |
  | 6 | `subtype.delete`가 엣지를 묶음 ID로 뺌 | 1. "the edges of a member id go …" |
  | 7 | 멤버 ID를 관계와 다른 이름 공간에(멤버만 봄) | 3. ID 사례 둘, 멤버의 `id-taken` |
  | 8 | `discriminatorValue`만 바꾼 수정이 표시함 | 1. 감시 "a discriminatorValue alone …" |
  | 9 | 멤버의 겹친 이름에 관계의 `name-clash` 문구 | 3. 멤버 행, 멤버 문구, 슈퍼타입 자신인 멤버 |
  | 10 | `updateMember`의 겹친 ID 검사를 항목을 고친 뒤에 | 1. 감시 "a shared member id is refused before …" |
  | 11 | `removeMember`가 FR-07 (2)를 보지 않음 | 1. "validation: a member taken out while another origin freezes …" |
  | 12 | `subtype.delete`가 FR-07 (2)를 보지 않음 | 1. 같은 테스트 |
  | 13 | `addMember`가 `before`의 겹친 ID를 보지 않음(`id-taken`이 먼저 남) | 2 |
  | 14 | `subtype.create`가 멤버 ID를 묶음 ID보다 먼저 봄 | 1. "id-taken: … a subtype id first"(처음 넣은 변이는 순서를 바꾸지 못한 잘못된 변이였다. 고쳐 넣어 실패를 봤다) |
  | 15 | 슈퍼타입 자신인 멤버를 롤네임 문구로 적음 | 1. "a member into its own supertype …" |
  | 16 | 멤버의 쌍이 제안 이름을 잡아 둠 | 1. "a member’s pair holds no suggested name …"(사례를 먼저 더했다) |
  | 17 | 직접 준 멤버 ID끼리 견주지 않음 | 1. "member ids …"(같은 ID 둘) |
  | 18 | `removeMember`가 엣지를 빼지 않음 | 1. 멤버 엣지 사례 |
  | 19 | `subtype.delete`의 겹친 ID 검사를 지운 뒤에 | 2 |
  | 20 | `subtype.create`가 멤버 엔터티를 표시하지 않음 | 19 |
  | 21 | `addMember`가 표시하지 않음 | 9 |
  | 22 | `removeMember`가 표시하지 않음 | 9 |

  살아남은 변이는 없다(14는 변이 자체를 고쳤다).
- **스펙이 이긴 곳**(계획의 글과 다른 것): 계획 6.2의 "언 대상을 가진 멤버의 `subtype.removeMember`"는 단계 5의 기록처럼 스펙 FR-07 (2)로 읽었다: 멤버가 없어진 **뒤에도** 다른 출처 때문에 얼어 있을 대상이 있을 때만 거부한다. 그 멤버의 출처만 가진 대상은(멤버 링크를 맞출 수 없었어도) 맞추기가 지운다. 그 밖에 계획과 스펙이 다른 곳은 찾지 못했다.
- **정한 것**(스펙이 열어 둔 것. 모두 한 명령에서 두 거부가 겹칠 때 무엇을 먼저 말하느냐이거나 문구의 세부이고, 받아들여진 결과 모델은 같다):
  1. **슈퍼타입 자신인 멤버**(`self-reference`인 멤버의 쌍)는 롤네임 문구를 쓰지 않고 F03의 문구 그대로다. 부록 B의 멤버 행은 `attribute "<x>" is already named …; rename one of them`의 꼴뿐이고, 자기 참조에는 겹친 속성이 없으며 이름을 바꿔도 풀리지 않는다. 관계의 `self-reference` 문구는 "롤네임이 필요하다"고 말하는데 멤버는 롤네임을 받지 않는다. 그래서 그 쌍은 적지도 세지도 않는다(`(and n more)`에 들지 않는다).
  2. 멤버의 `name-clash` 쌍에는 제안이 없고(FR-05 "제안 이름"은 롤네임을 위한 것), 같은 자식의 관계 쌍이 받을 제안 이름을 잡아 두지도 않는다.
  3. `subtype.addMember`의 `before`는 찾는 대상(FR-01)이라 겹친 링크 ID 검사를 받는다. 순서는 찾기(`subtype`, `entity`, `before`) → `before`의 겹친 ID → `id-taken`.
  4. `subtype.update`는 서브타입 ID를 대상으로 하므로 겹친 링크 ID를 보지 않는다(겹친 멤버의 링크는 단계가 얼린다). 표시는 멤버 링크의 보기를 전후로 견준다(`syncChanged`: 실제로는 묶음의 `scope`와 그 모양). `set`·`unset`이 없는 `subtype.update`와 `resync`만 든 `subtype.updateMember`는 항목을 소유하지 않는다(단계 5의 정한 것 5와 같다).
  5. `subtype.delete`의 FR-07 (2)는 묶음을 지운 뒤 멤버 순서로 보고 첫 언 대상이 거부한다. 엣지는 멤버 ID가 하나라도 있을 때만 뺀다. `subtype.removeMember`는 지운 뒤(마지막 멤버면 묶음째) 보고, 엣지를 빼기 전이다(관계 삭제와 같은 자리).
  6. "마지막 멤버"는 `members`의 길이가 1인 것이다. 모양이 틀린 다른 항목이 함께 있으면 묶음이 남는다(명령으로는 닿지 않는다).
  7. 새 서브타입의 키 순서는 형식의 순서(`id`, `supertype`, `discriminator`, `completeness`, `exclusivity`, `members`, `definition`, `scope`, `ext`), 멤버는 `id`, `entity`, `discriminatorValue`다. 기본값은 넣지 않는다(AC-10의 저장한 키).
  8. 멤버 ID의 재료에서 슈퍼타입이 글이 아니면(모양이 틀린 서브타입) 빈 글로 본다.
- 6.4 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `161cc2e`), 증명 `changed=(packages/core/src/command/source-guard.test.ts packages/cli/src/core-entry.test.ts packages/core/src/command/schemas.test.ts packages/core/src/testing/commands.ts packages/core/src/command/handlers.test.ts packages/core/src/command/undo-roundtrip.test.ts packages/core/src/command/paths.test.ts)`로 `exit=0`(이 단계에 고친 F03 파일은 `paths.test.ts`를 뺀 여섯이고 단계 5의 표와 같다). **94개 파일 1811개 통과**(1729 + 82), `pnpm test` **75.67초**. F03 시간 테스트의 길(성공한 `attribute.update`)은 바뀌지 않았다(`needs.ts`는 끝의 검증이 거부할 때만 불린다).
- 열어 둔 것: `entity.delete`의 서브타입 연쇄(슈퍼타입인 서브타입 지우기, 멤버로 든 서브타입에서 빼기, FR-06)와 멤버가 이주한 속성을 자식에서 고치는 FR-07의 문구(멤버 문구, 식별의 `nullable`)는 단계 7, 손댄 서브타입 항목의 (다)는 단계 8이다.

### 단계 7 (2026-11-29)

- 7.1: 새 파일 `f03-changes.test.ts` "바뀐 F03 명령"(부록 C의 행마다, 22개. `entity.delete` `tag`·`customer`·`product_tag`의 `written`·`removed`, `customer.cust_no`의 이름·도메인·물리명이 넷에 닿음과 파일 다섯, `order.pk`의 두 전파와 `[nope]`의 그대로 거부·뒤의 `attribute.create`, 합성의 `p.b`, "그대로 거부" 행은 F03 칸의 `issues` 전체, 작은 모델 넷, `order.cust_no`의 도메인·이름·물리명·`nullable`, 부록 D의 나머지 다섯, 주제영역 둘)와 `describe('바뀐 F03 명령: entity.delete의 연쇄')` 4개(`address`의 관계 셋과 엣지, 멤버 엔터티를 지우면 멤버만 빠지고 둘 다면 묶음째, FR-07 (2)로 거부되는 부모 삭제, 자기 참조와 슈퍼타입을 한 번에). `propagation.test.ts` "전파와 실행 취소"(AC-03 전부, 10개: 사슬과 저장 넷·`undo`·`redo`, 이름·타입·물리명·물리 타입, `type`의 `unset`, `b.x`의 타입·`scope` 거부와 `definition`, 키 순서만 다른 타입, PK 되돌리기, 길이가 다른 경로, 두 순서, 마름모와 바이트, 단계 도중에 맞출 수 있게 되는 링크)와 "덧붙인 사례" 4개(롤네임인 키 속성의 이름이 아래에 닿음, 낡은 `scope`가 `entity.update`로 지워짐, `members: null`인 서브타입 옆의 `key.update`, 한 묶음의 낡은 색인). `kinds.test.ts`에 `describe('전환과 롤네임: F03 명령과 함께')` 3개(AC-06의 `category` 자기 참조와 PK, `id` → `t1` → `t2` → `t3`의 타입, FR-07 (3)의 묶음: 맞출 수 없는 `r`을 식별로 바꾸고 `key.create`이면 `resync` 없이 `c`의 PK가 `[seq, id]`). `unification.test.ts`에 `describe('단일화: F03 명령과 함께')` 3개(`e.emp`의 이름이 `s.emp`·`k.emp`에 닿음, 언 속성이 따라가지 못함과 `definition`은 됨, 롤네임의 물리명을 자식에서 고쳐 갈림). `broken-links.test.ts` "오류가 있는 모델"((다)를 뺀 AC-09, 12개. "맞추기가 줄인 PK 수", "자식의 PK 수", 벗긴 예제 포함). `link-refusals.test.ts`에 `describe('F03 명령: 감시')` 4개(표시하지 않는 변경은 `reconcile` 0번, 자기 키를 고친 엔터티는 표시하지 않음, 부모의 `entity.create`는 자식을 한 번 맞춤, 겹친 링크 ID의 `entity.delete`는 `Working`의 고치는 도우미를 한 번도 부르지 않음).
- 7.2: `child-fk.test.ts` "자식에서 고치는 FK"(AC-16 전부, 다섯 `describe` 28개: 이름, `nullable`, 묶음, 거부, 표시 없이 다른 이름). `term`과 `physical.name`이 있는 원본의 사례는 PC 대신 예제의 `order.cust_no`로 했다(손으로 만든 모델의 `term`은 사전이 없어 `R02`가 된다). `link-refusals.test.ts`에 `describe('거부 문구: 자식에서 고치는 FK')` 8개(FR-07의 행 여섯과 언 속성이 따라가지 못함을 `refusedBoth`로 단독·묶음의 둘째 하위 명령으로, 그리고 보는 순서).
- 7.3: FR-11의 F03 테스트 셋. 고치기 전에 지금 코드에서 통과하는 것을 봤고(단계 6 커밋에서 셋 모두 통과), 구현 뒤 고치기 전의 단언으로 셋이 실패하는 것을 봤다(`policy` 두 행이 `ok: true`, `batch`의 `tag`가 받아들여짐). `policy.test.ts`: `APPENDIX_D`에서 `entity.delete` `tag`, `APPENDIX_D_MEMBERS`에서 `customer.cust_no`의 이름 행을 빼고, 둘이 성공함을 보는 `test.each` 하나를 더하고, 행 수 10 → 8("appendix D has its eight rows"). `batch.test.ts`: `entity.delete` `tag` → `key.delete` `order.pk`. `cascade.test.ts`: 테스트 이름만(끝의 속성 데이터를 단언하는 곳이 없다).
- **테스트를 먼저 쓴 것**: 위 새 테스트를 모두 쓴 뒤 구현 없이 돌려 `command/`에서 **7개 파일 71개가 실패**하는 것을 봤다. 구현 위에서 처음부터 통과한 새 테스트(부록 C의 "그대로 거부"와 "그대로 성공" 행, F03이 이미 하던 거부)는 아래 변이로 실패를 봤다. `entity.delete`의 연쇄 넷은 구현 뒤에 더해 변이 27~31로 실패를 봤다.
- **구현**: `handlers/attribute.ts`(`attribute.create`·`delete`·`update`가 `markKeyAttribute`·`markKeys`를 부른다. 이주된 속성의 `attribute.update`: 옆 사본에 `set`/`unset`을 적용해 보고 타입 필드와 `scope` → 이름 필드 → `nullable` 순으로 조건을 다 본 뒤에만 고친다. 이름이 바뀌면 그 `set`/`unset`을 적용하고 `rolenamed: true`, `nullable`은 속성에 적지 않고 링크의 `cardinality.parent`), `handlers/links.ts`(`childEditLink`: 출처 하나 → 얼음 → 살아 있는 쌍 → 멤버/식별. `setOptionalParent`: `cardinality`의 다른 키를 두고 빈 `cardinality`를 지운다), `handlers/key.ts`(`key.create`·`update`·`delete`가 전후 키로 `markKeys`. `key.move`는 표시하지 않는다), `handlers/members.ts`(`memberNow`, `keysNow`, `keySnapshot`. 쓰이지 않게 된 `updateMember`는 지웠다), `handlers/entity.ts`(`entity.create`가 그 ID를 `parent`로 적은 링크의 자식과 자신을, `entity.update`가 `scope`가 바뀌면 자신을 표시. `entity.delete`의 연쇄: 지울 링크 모두의 겹친 ID 검사가 먼저, 그다음 엔터티·주제영역·노드, 관계, 슈퍼타입인 서브타입, 멤버(마지막이면 묶음째), `resolvedBy`, FR-07 (2), 엣지, 남은 자식의 표시). 새 `work-ok`는 열셋(한 속성·한 명령·한 관계의 기록, 한 엔터티의 링크, 한 서브타입의 멤버). 보는 파일 단언(`source-guard.test.ts`)에는 새 파일이 없어 더하지 않았다(바꾼 처리는 이미 보는 파일이다).
- 7.5: `docs/specs/core-commands.md`: 4장 "참조된 것의 삭제" 행, FR-04 "넷뿐이다"(넷이다 + F04의 `validation` 거부), FR-05의 이름 공간과 쓸 수 없는 ID의 이유 2(관계·서브타입), FR-06의 새 경로와 `listReservedFiles` 네 폴더, FR-07의 "배치의 `edges`", "관계와 서브타입이 가리키는 것", "이주된 속성", 8장의 첫 한계, 부록 D의 두 행(빼고 머리에 그 사실), AC-01·AC-06의 "17종", AC-07의 "부록 D의 행마다", AC-10의 이주된 속성 문장. 고친 자리는 모두 F04 스펙을 가리킨다. (다)와 6.1의 스크립트는 건드리지 않았다.
- 7.6 **깨뜨려 확인한 것**(하나씩 넣고 `command/`의 `unit` 테스트 전부를 돌린 뒤 되돌림. 계획의 22개와 내 것 14개):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | `key.update`가 나가는 자식을 표시하지 않음 | 18. 사슬, 이름·타입 전파 등 |
  | 2 | 키에 없는 속성의 변경이 표시함 | 3. `phase-editor`의 처리 바꿔치기, `working-start` (g) 등 |
  | 3 | 자기 키를 고친 엔터티를 표시함 | 4. "the key of an entity changed marks its children, not itself", 링크 없는 모델의 F03 표본 |
  | 4 | `entity.create`가 그 ID를 `parent`로 적은 링크의 자식을 표시하지 않음 | 1. "entity.create of the parent … reconciled once" |
  | 5 | `entity.delete`가 `resolvedBy`를 남김 | 1. `product_tag` 행 |
  | 6 | `entity.delete`의 겹친 ID 검사를 연쇄 도중에 | 1. 감시 "entity.delete with a shared link id …"(결과만 보는 `broken-links`의 사례는 통과한다: 계획이 말한 대로) |
  | 7 | `entity.update`의 `scope` 변경이 자신을 표시하지 않음 | 1. 낡은 `scope` 사례 |
  | 8 | 원본과 같은 값의 `set.name`이 롤네임을 만듦 | 1. "a set.name that gives the source’s name changes nothing" |
  | 9 | 원본의 이름으로 고치면 `rolenamed`를 지움 | 4 |
  | 10 | 이미 롤네임인 속성의 이름 변경에 조건을 보지 않음 | 2. 언 롤네임 대상, 없는 관계의 롤네임 속성 |
  | 11 | 출처 둘인 속성의 이름 변경을 받음 | 4. `k.emp`, 조건의 순서 등 |
  | 12 | 이름 변경이 `rolenamed`를 적지 않음 | 9 |
  | 13 | 이름 변경이 건드리지 않은 `term`을 지움 | 2. 두 길의 차이, `order.cust_no` X |
  | 14 | `nullable`을 속성에 적고 관계를 그대로 둠 | 6. `written`에 관계 파일 등 |
  | 15 | 식별 출처의 `nullable` 변경을 받음 | 3 |
  | 16 | 낡은 출처의 확인을 뺌 | 4. 다대다·없는 링크의 낡은 출처 등 |
  | 17 | 낡은 출처를 얼음보다 먼저 봄 | 3 |
  | 18 | `nullable`이 `cardinality`를 통째로 갈아 `child`·`count`를 잃음 | 1 |
  | 19 | 빈 `cardinality`를 남김 | 2(동작 1: `written`의 사례) |
  | 20 | `set.type`과 `set.name`을 함께 주면 이름 문구 | 2 |
  | 21 | `definition` 변경에 낡은 출처 조건을 봄 | 2. 없는 관계의 롤네임 속성의 `definition`, `working-start` (a) |
  | 22 | 뒤 하위 명령이 묶음 시작의 모델의 대상을 고침 | 3. "an id used again …" 등. 처음 넣은 변이(비교만 시작 모델로)는 조건이 지금의 속성을 보아 실제 동작을 바꾸지 못해 다시 넣었다 |
  | 23 | `attribute.create`가 표시하지 않음 | 3. `[nope]` 묶음, 작은 모델 |
  | 24 | `attribute.delete`가 표시하지 않음 | 1. 합성의 `p.b` |
  | 25 | `key.create`가 표시하지 않음 | 3. 작은 모델, FR-07 (3)의 묶음 |
  | 26 | `key.delete`가 표시하지 않음 | 1. "자식의 PK 수" |
  | 27 | `entity.delete`가 남는 서브타입에서 멤버를 빼지 않음 | 1 |
  | 28 | 슈퍼타입인 서브타입을 지우지 않음 | 2 |
  | 29 | `entity.delete`가 FR-07 (2)를 보지 않음 | 1 |
  | 30 | `entity.delete`가 엣지를 빼지 않음 | 1. `address` |
  | 31 | `entity.delete`가 자식을 표시하지 않음 | 5 |
  | 32 | 멤버가 이주한 속성의 이름 변경을 받음 | 2 |
  | 33 | 받아들인 `nullable` 편집이 링크의 자식을 표시하지 않음 | 5 |
  | 34 | 타입의 확인이 `physical.types`를 보지 않음 | 1 |
  | 35 | `entity.create`가 자신을 표시하지 않음(들어오는 링크가 있어도) | 1. 작은 모델의 `entity.create` `c` |
  | 36 | 식별 링크의 대상에 이름 변경까지 막음 | 3 |

  살아남은 변이는 없다. 19와 22는 실패 가운데 방지선(`source-guard`)의 것을 빼도 동작 테스트가 하나 이상 실패한다.
- **스펙이 이긴 곳과 계획과 다른 곳**: (1) 계획 7.1 "부모의 `entity.create`"와 스펙 FR-04는 새 엔터티 자신을 언제나 표시한다. 구현은 들어오는 링크가 있을 때만 자신을 표시한다. 새 엔터티는 속성이 없어 들어오는 링크가 없으면 맞추기가 아무것도 바꾸지 않으므로 결과는 같고, 링크가 없는 모델에서 맞추기 단계가 돌지 않아 F03의 일의 수 테스트(`batch.test.ts`의 "the work of a batch of creates", 고칠 수 없다)가 그대로다. 항상 표시하면 그 테스트가 실패했다(d500 4000 > 2000). (2) 계획 7.3은 F03 파일 셋만 고친다고 했다. F04 파일 둘도 고쳤다: `phase-editor.test.ts`의 "F03 표본은 맞추기를 부르지 않는다"는 단계 4의 성질이라 단계 7에서 거짓이 되어, 표본을 **링크가 없는 모델**(예제 표본은 벗긴 예제)에서 돌려 링크 일의 종류가 0번임을 보는 테스트로 바꿨다. `working-start.test.ts` (a)의 둘째 하위 명령은 언 이주 속성의 이름을 처리로 고쳤는데 이제 FR-07로 거부되므로, 처리로는 `note`를 고치고 이름 필드는 같은 하위 명령의 둘째 쓰기(직접 `ownMember`)로 옮겼다(단언은 그대로다). (3) 단계 2 리뷰 A3의 남은 일(`batch.test.ts`·`cascade-work.test.ts`의 링크 종류 걸러 내기): 두 F03 파일을 고치지 않고 (2)의 새 단언 "링크가 없는 모델에서 링크 종류는 0번"으로 지킨다. 두 파일의 일의 수는 그대로 통과한다.
- **정한 것**(문구와 어느 거부를 먼저 말하느냐, 결과 모델에는 영향이 없다): (1) 타입 필드와 `scope`도 "실제로 바꿀 때"만 거부한다(같은 값을 주는 명령은 바뀐 것 없는 명령). (2) 이주된 속성의 명령에서 `nullable`은 언제나 속성에 적지 않는다(같은 값이면 링크도 그대로). 받아들인 `nullable` 편집은 링크의 값이 이미 그것이어도 자식을 표시한다(맞추기가 속성의 `nullable`을 링크에 맞춘다). (3) 나눠 가진 속성의 문구는 `migratedFrom` 항목을 적힌 순서로 모두 적는다(겹친 항목도). (4) 멤버가 이주한 속성의 `nullable`은 식별 문구에 멤버 ID를 적는다(`"m" is identifying`). (5) `entity.delete`의 FR-07 (2)는 관계를 목록 순서로, 그다음 서브타입(묶음째 지우는 것과 멤버만 빼는 것)을 목록 순서·멤버 순서로 보고 첫 언 대상이 거부한다. (6) `members`가 목록이 아닌 서브타입은 슈퍼타입이 지워져도 남는다(끝의 검증이 판단한다. 명령으로는 닿지 않는다). (7) `resolvedBy` 찾기는 관계 목록을 한 번 훑고 칸마다 `'reconcile'`로 센다(링크 종류라 링크 없는 모델의 F03 수에 들지 않는다). (8) 모양이 틀린 출처(기록이 아님)는 낡은 출처 문구에 `String`으로 적는다.
- **F03만 쓰는 사람에게 보이는 변화**: 부록 C 그대로다. 그 밖에 F03에서는 받아들여지던 이주된 속성의 `scope`와 `physical.types` 변경(검증기가 보지 않는다)이 이제 타입 필드 문구로 거부된다. 이주된 속성의 `nullable` 편집은 관계 파일을 쓰고, 이름·물리명 편집은 `rolenamed: true`를 쓴다. 엔터티를 지우면 관계·서브타입 파일이 지워지고 배치의 엣지가 빠진다.
- 열어 둔 것: (다)와 그 문구 행(단계 8), 부록 B의 "모든 행" 단언과 AC-01(단계 8), 통합과 일의 양(단계 9).
- 7.7 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `b310bd9`), 증명 `changed`에 단계 6의 일곱과 `policy.test.ts`, `batch.test.ts`, `cascade.test.ts`로 `exit=0`. **98개 파일 1913개 통과**(1815 + 98), `pnpm test` **75.90초**. `editor.perf.test.ts` 15번 모두 통과(한 번에 0.76~0.82초). `random.test.ts` 혼자 1.46초(테스트 약 1.3초, 제한 20초).

### 단계 6 리뷰 대응 (2026-11-29)

리뷰: 틀린 결과 0, 테스트가 없는 곳 여섯. 리드가 스펙에 두 문장을 더했다(`c49ba62`: `subtype.delete`는 멤버를 모두 없앤 뒤의 상태로 FR-07 (2)를 한 번 본다, `entity.create`는 들어오는 링크가 있을 때만 자신을 표시한다. `-spec.txt`가 그 커밋이다). 커밋 `Close the Phase 6 review`. 코드는 바꾸지 않았다: `deleteSubtype`는 이미 묶음째 지운 뒤 멤버 순서로 보고, `entity.create`는 이미 `linksInto(id)`가 있을 때만 자신을 표시한다(단계 7의 "스펙이 이긴 곳" (1)이 이제 스펙과 같다. 변이 7.6 (35)와 `batch.test.ts`의 일의 수가 지킨다). 테스트는 `m2m-subtype.test.ts`의 `describe('다대다와 서브타입: 단계 6 리뷰')` 8개이고, 지금 코드에서 쓰자마자 통과하므로 변이로 실패를 봤다(하나씩 넣고 `m2m-subtype`, `link-refusals`, `rolename-needs`, `relationship-delete`, `handlers-links`를 돌린 뒤 되돌림).

| # | 지적 | 사례 | 변이 | 실패 |
| --- | --- | --- | --- | --- |
| 1 | FR-07 (2)의 받는 쪽(멤버) | PK 없는 `s`, `m`(`id` ← `(s_m, id)`, PK `[id]`), 멤버 `s_m` → `m`. `removeMember`와 `subtype.delete`가 받아들여지고 `m`이 속성·키 없이 `issues` 0개 | (a) `removeMember`가 멤버를 빼기 전에 봄 (b) `deleteSubtype`가 묶음을 지우기 전에 봄 | (a) 2 (b) 2. 이 사례와 5의 사례 |
| 2 | 첫 멤버가 아닌 멤버의 FR-07 (2) | 멤버 `sa` → `a`(괜찮음), `sm` → `m`(`qm`이 얼림)의 `subtype.delete` → 고칠 수 없는 속성 문구(`"id"`, `"m"`, `"qm"`) | `frozenAfter(working, links.slice(0, 1))` | 1(이 사례. 전에는 방지선의 글만 잡았다) |
| 3 | 한 `subtype.create`에서 만든 멤버 ID가 다름 | `members: [{ entity: m1 }, { entity: m1 }]` → `s_m1`, `s_m1_2` | 만든 뒤의 `claimed.add(memberId)`를 지움 | 1 |
| 4 | `subtype.create`가 `exclusivity`, `definition`, `scope`, `ext`를 저장 | 넷을 준 생성의 항목 전체와 멤버 엔터티의 이주 속성에 `scope: physical` | 넷을 하나씩 처리에서 뺌 | 넷 모두 1 |
| 5 | 새 스펙 문장: `subtype.delete`는 끝 상태에서 한 번 | 리뷰어의 모델(`t.t` ← `m1`·`m2`, `t.u` ← `m2`, PK `[t, u]`, 시작에 `R04` `found 2` 하나): `subtype.delete`는 받아들여지고, `[removeMember m1, removeMember m2]`는 `index` 0에서 거부(`"t"`, `"t"`, `"m2"`), `[m2, m1]`은 받아들여져 `subtype.delete`와 같은 모델 | 내 것: `subtype.delete`가 멤버를 하나씩 빼며 볼 때마다 봄 | 1(이 사례) |
| 5 | 슈퍼타입 자신인 멤버의 문구 | `s`(`id`, PK), `m`(`x`, 이름 `id`)에 멤버 `a`(`s`), `b`(`m`) → 멤버 문구가 `b`만 적고 ` (and 1 more)`가 없으며 `issues`는 `R04` 둘 | 내 것: 그 쌍을 적지는 않고 셈 | 1(이 사례. 전에는 그 쌍만 있는 사례뿐이었다) |
| 6 | 손으로 만든 `rolenamed: true` 멤버 대상 | `m.id`(이름 `m id`, `rolenamed: true`, 출처 `(sm, id)`): 검증은 오류 0개이고 `updateMember`의 `resync: true`가 받아들여져 속성이 그대로 | 고정만 한다 | — |

- 6의 결과는 스펙과 맞는다: FR-03 6의 표에서 롤네임 대상의 이름 필드는 "자기 것이다. 맞추기가 건드리지 않는다"이고, "멤버에는 `rolenames`가 없다"(FR-07)와 "멤버는 롤네임을 받지 않는다"(FR-05)는 명령이 줄 수 없다는 뜻이지 그런 데이터를 고친다는 뜻이 아니다. 형식의 검증 6도 `rolenamed`면 이름을 보지 않는다. 그래서 멈추지 않았다.
- 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `c49ba62`), 증명 `changed`는 단계 7과 같은 열로 `exit=0`. **98개 파일 1921개 통과**(1913 + 8), `pnpm test` **76.68초**. F03 시간 테스트의 길은 바뀌지 않았다(테스트만 더했다).

### 단계 8 (2026-11-29)

- 8.1: `broken-links.test.ts`에 `describe('오류가 있는 모델: 받는 규칙의 (다)')` 9개. AC-09의 (다) 셋(논리 전용 엔터티 사이의 다대다에 `set.cardinality`만: 오류 3 → 2인데 `validation`이고 `issues`가 그 파일의 `schema` 오류 둘. 메모리에서만 어기는 `cardinality: { parent: one }`의 다대다에 `unset: [cardinality]`와 `set.parentKey: ak`: `validation`. 정규형이 전에도 어긴 `parentKey: ak`의 다대다에 `set.name`: 받는다), "쓸 수 없던 항목과 (다)"(`ext`에 `NaN`과 `undefined`, 앞 2개·뒤 2개를 따로 단언하고 받아들여진다), 단계 5 리뷰의 메모(**`cardinality.parent: zero-or-one`인 링크의 `set.kind: identifying`**: 전에는 (나)가 자식의 `R02` 문구로 거부했고 이제 (다)의 스키마 문구다. (다)가 (나)보다 먼저인 사례), (가)와 (다)가 함께(부모 속성의 `physical.types`에 든 `NaN`을 이주가 자식에 옮겨 `c`를 쓸 수 없게 하고, 같은 묶음이 다대다에 `cardinality`를 줌: (가)의 문구), 새 항목 둘을 경로의 역순(`z`, 그다음 `a`)으로 만드는 묶음(문구가 `relationships/a.yaml`의 것, `issues`가 두 파일의 것을 파일 순으로, `index`가 없다), (나)만으로는 받을 새 항목(깨진 `r`을 지우고 새 다대다에 `cardinality`), `validateModel`이 그 파일에 `schema` 오류를 내지 않는 경우(바꿔치기. 아래 정한 것 1). `serializeItem`을 진짜 것으로 세어(`vi.fn`) 넷에서 파일 목록을 단언했다. 구현 전에 결과 단언만 부드럽게 바꿔 돌려 같은 목록임을 봤다(그래서 "(다)가 없을 때와 같다"). `link-refusals.test.ts`: (다)의 행(`cardinality.parent: zero-or-one`인 PC의 `r`을 식별로. 단독과 묶음의 둘째에서 같은 문구, `index` 없음)과 `describe('거부 문구: 부록 B의 모든 행')`. 이 파일의 `scenario`가 만난 거부를 모두 모아 두고, 부록 B의 26행(한 칸에 문구가 여럿이면 문구마다)을 `code`와 문구의 정규식으로 적은 표의 행마다 만난 거부가 하나 이상 있음을 단언한다((다)의 행은 `issues`가 모두 그 파일 것으로 시작하는 `schema`이고 문구가 그 첫 `Issue`의 것이어야 든다. F03의 (나)와 문구 꼴이 같아서다). **AC-01을 닫는다.** `writable.test.ts`와 `policy.test.ts`는 고치지 않은 채 통과한다.
- **테스트를 먼저 쓴 것**: 구현 전에 `broken-links`에서 4개, `link-refusals`에서 2개(행과 모든 행)가 실패하는 것을 봤다. 나머지(받아들여지는 사례, (가)가 먼저인 사례, 역순 묶음)는 (다) 없이도 결과가 같아 처음부터 통과했고 아래 변이로 실패를 봤다. 처음 쓴 (다)의 행(PC의 다대다에 `cardinality`)은 오류 없는 모델이라 (나)의 문구도 같아 구현 없이 통과했다. (나)의 문구가 다른 사례(위의 식별 전환)로 바꿨다.
- 8.2 **구현**: `changes.ts`: `endList`가 바뀌었거나 새로 생겼고 직렬화에 성공한 손댄 항목마다, 새것이거나 명령 전 항목이 직렬화됐고 그 `canonicalData`가 스키마를 지켰을 때 끝 항목의 `canonicalData`를 컴파일된 형식 스키마로 본다(`serializeItem`은 더 부르지 않는다. 명령 전 항목의 정규형은 그 항목이 바뀌었을 때만 구한다). 어기는 것을 `unloadable`(파일, 스키마, 정규형)로 목록 순서대로 돌려준다. `editor.ts`: (가) 다음, (나) 전에 `unloadableRefusal`. 문구의 파일은 `file`의 코드 단위 순으로 첫 것, `issues`는 새 모델의 `validateModel`이 그 파일들에 낸 `schema` 오류(이미 파일 순이고 파일 안은 F02의 순서라 한 번 거른다), 문구의 `Issue`는 그 가운데 첫 파일의 첫 것. `index`는 없다(끝의 검증의 거부).
- 8.3 **F03 스펙**: `docs/specs/core-commands.md` FR-04의 거부 규칙을 "세 조건", "(가), (다), (나)의 순서"로 고치고 (가)와 (나) 사이에 (다)를 FR-09의 글 그대로(정규형, 명령 전 항목의 조건, 여러 항목일 때의 문구와 `issues`, 이유) 넣었다. 거부의 `issues` 항목에 (다)의 `issues`와 문구를 더했다. 고친 자리는 F04 스펙을 가리킨다.
- 8.4 **깨뜨려 확인한 것**(하나씩 넣고 `broken-links`, `link-refusals`, `writable`, `policy`를 돌린 뒤 되돌림. 계획의 10개와 내 것 6개):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | 정규형이 아니라 메모리 데이터를 스키마로 봄 | 1. 메모리에서만 어기는 `cardinality`의 사례 |
  | 2 | 명령 전의 정규형이 이미 어긴 항목을 빼지 않음 | 2. `set.name` 사례, 그리고 F03의 `writable.test.ts` "AC-07: deleting an attribute before an old schema error moves the error and is accepted" |
  | 3 | 명령 전에 직렬화할 수 없던 항목에도 적용 | 1. `ext` 사례(받아들임이 거부로) |
  | 4 | (다)를 (가)보다 먼저 | 1. (가)가 먼저인 사례 |
  | 5 | (나)를 (다)보다 먼저 | 3. 식별 전환 사례, (다)의 행, 모든 행 |
  | 6 | 첫 파일을 목록·만든 순서로 | 1. 역순 묶음 |
  | 7 | `issues`에 첫 파일의 것만 | 1. 역순 묶음 |
  | 8 | 새 항목을 보지 않음 | 1. (나)만으로는 받을 새 항목 |
  | 9 | 판정하려고 `serializeItem`을 한 번 더 부름 | 5. 파일 목록 단언 넷과 F03의 `writable.test.ts` "only touched items are serialized …" |
  | 10 | (다)의 거부에 `index` | 7 |
  | 11 | 내 것: `validateModel`에 그 파일의 것이 없을 때 정규형에서 구하는 길을 뺌 | 1. 바꿔치기 사례 |
  | 12 | 내 것: 끝 항목 대신 명령 전 항목을 봄 | 6 |
  | 13 | 내 것: (다)를 통째로 뺌 | 7 |
  | 14 | 내 것: (다)의 행 테스트를 건너뜀 | 1. 모든 행 |
  | 15 | 내 것: 자기 참조 행을 만드는 두 곳을 뺌 | 1. 모든 행(한 곳만 빼면 예제의 `c_c`가 그 행을 채워 통과한다. 맞는 통과다) |
  | 16 | 내 것: 낡은 출처 행 테스트를 건너뜀 | 1. 모든 행 |

  살아남은 변이는 없다.
- **멈추지 않은 이유**: (다)를 넣은 뒤 `unit` 전부를 돌려 받아들여지던 것이 거부로 바뀐 테스트가 없었고(방지선 하나만 실패해 `editor.ts`의 `.sort(`·`.find(`를 고리로 바꿨다), 예제와 `validate:format`도 그대로다. 받아들여지던 것 가운데 거부로 바뀌는 것은 단계 5 리뷰 메모의 식별 전환이 전부인데, 그것은 전에도 (나)로 거부됐고 문구만 바뀐다.
- **스펙이 이긴 곳**(계획의 글과 다른 것): 없다. 계획 8.1의 사례와 8.2의 구현이 FR-09와 같다. AC-09의 "예제의 항목 29개와 생성한 항목들마다 정규형 객체를 스키마로 본 답이 써진 글을 `loadModel`이 받는지와 같다"는 단계 1의 `model/canonical-data.test.ts` "정규형 데이터"가 이미 단언한다(이 단계에서 고치지 않았다. `describe` 이름이 "오류가 있는 모델"이 아니므로 단계 10의 AC-09 확인에는 들지 않는다).
- **정한 것**(문구와 순서, 결과 모델에는 영향이 없다): (1) 문구의 `Issue`는 새 모델의 `validateModel`이 첫 파일에 낸 첫 `schema` 오류다. 그것이 없으면(메모리의 데이터는 지키고 정규형만 어기는 경우. 정규형은 기본값과 비게 된 선택 키만 빼므로 형식 v0의 스키마로는 닿지 않는다) 정규형을 `schemaIssues`로 보고 F02의 순서로 첫 것이며, `issues`는 그대로 `validateModel`의 것이라 빌 수 있다. (2) 끝의 비교에서 명령 전 항목과 글이 같은 항목은 바뀌지 않은 것이라 보지 않는다. (3) (다)의 거부에는 롤네임 문구를 쓰지 않는다(롤네임 문구는 (나)의 것이다). (4) "모든 행" 테스트는 같은 파일의 앞 테스트가 만난 거부를 본다. 파일의 테스트는 차례로 돌므로, `-t`로 "거부 문구" 테스트 일부만 고르면 이 테스트가 실패한다(단계 10의 `-t '거부 문구'`는 모두를 고른다).
- 8.5 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `c49ba62`), 증명 `changed`는 단계 7과 같은 열로 `exit=0`. **98개 파일 1932개 통과**(1921 + 11), `pnpm test` **80.10초**(단계 6 리뷰 대응의 76.68초보다 3.4초. 판정 하나가 끝의 비교에 더해졌다). `editor.perf.test.ts` 15번 모두 통과: 테스트 0.56~0.58초, 잰 다섯 값 56.6~68.8 ms(가장 빠른 값 56.6~62.4 ms). 같은 날 앞 커밋의 코드로 세 번: 0.54~0.55초, 가장 빠른 값 54.1~55.7 ms. `random.test.ts` 혼자 1.52·1.53초(테스트 약 1.25초, 제한 20초).
- 열어 둔 것: 통합과 일의 양(단계 9), 문서(단계 10).

### 단계 7 리뷰 대응 (2026-11-29)

리뷰: 구현은 맞고, 살아남은 변이가 있다(테스트가 없는 곳). 커밋 `Close the Phase 7 review`. 코드는 바꾸지 않았다. 테스트는 `propagation.test.ts`의 `describe('전파와 실행 취소: 단계 7 리뷰')` 4개와 `f03-changes.test.ts`의 `describe('바뀐 F03 명령: 단계 7 리뷰')` 4개이고, 지금 코드에서 쓰자마자 통과하므로 변이로 실패를 봤다(하나씩 넣고 `command/`의 `unit` 테스트 전부를 돌린 뒤 되돌림).

| # | 변이 | 사례 | 실패 |
| --- | --- | --- | --- |
| 1 | `attribute.ts`의 `before = sideCopy(current)`를 `current` 그대로 | PC의 비식별 `r`에서 `batch[p.id의 set.note, p.id의 set.name: pid]` → `c.id.name`이 `pid`. 같은 꼴로 `set.type` | 2(두 사례. 첫 하위 명령이 `p.id`를 소유해 둘째의 `before`가 고친 객체가 되어 표시하지 않는다) |
| 2 | `entity.update`가 `scope`를 적을 때만 표시(지울 때는 안 함) | `p`(`id`, PK `[id]`), `c`(`seq`, PK `[seq]`, `scope: physical`), `scope: physical`인 비식별 `r` → `c.id`에 `scope` 키가 없다. `entity.update` `c` `unset: [scope]` → `c.id.scope`가 `physical` | 1 |
| 3 | `key.update`가 `set.attributes`를 줄 때만 `markKeys` | `p`(`id`, `nm`, PK `pk` `[id]`, AK `k` `[nm]`), `c`(`seq`)에 비식별 `r` → `batch[p.pk의 set.kind: alternate, p.k의 set.kind: primary]`가 받아들여지고 `c.attributes`가 `[seq, nm]` | 1 |
| 4a | `entity.delete`의 FR-07 (2)를 관계를 지운 바로 뒤에 봄(멤버를 빼기 전). 둘로 나눈 꼴(관계 링크는 관계 뒤, 멤버 링크는 끝)도 넣었다 | `e`의 PK 둘(`R03`), `c.id` ← (`l1`, `id`)·(`m`, `id`), 식별 `l1`(`e` → `c`)과 슈퍼타입 `e`인 서브타입 `st`의 멤버 `m`(→ `c`). `entity.delete` `e`가 받아들여지고 `c`에 속성이 없다 | 통째로 옮긴 꼴 4(이 사례와 4c의 사례, 그리고 예제의 `customer`와 자기 참조·슈퍼타입 사례). **나눈 꼴은 1(이 사례만)**: 리뷰의 변이는 이쪽이었을 것이다 |
| 4b | 비식별 링크의 대상도 봄 | 비식별 `l2`(`e` → `c`)와 PK 없는 `q`(→ `c`)에서 `c.x` ← (`l2`, `x`)·(`q`, `x`). `e`에 없는 도메인의 속성(`R02`, `e`와 함께 없어진다). `entity.delete` `e`가 받아들여지고(오류 2 → 2: 언 `c.x`에 남은 출처의 `R02`, `q`의 `R04`) `c.x`가 그대로 | 1 |
| 4c | 첫 걸림을 거꾸로 찾음 | 슈퍼타입 `e`의 멤버 `m1` → `c1`, `m2` → `c2`, `c1.x`는 `q1`이, `c2.x`는 `q2`가 얼림 → 문구가 `"c1"`, `"q1"` | 1(이 사례. 그리고 `[...gone].reverse()`의 글을 방지선이 잡는다) |
| 4d | 모든 멤버를 채운 엔터티를 지울 때 묶음을 지우지 않음. `list.length === links.length`를 `list.length === 1`로(리뷰의 M13으로 읽었다), 그리고 `false`로 | 멤버 `m1`, `m2`가 모두 `e`인 `st`에서 `entity.delete` `e` → `subtypes`가 빈 목록, `issues` 0개 | `=== 1`은 1(이 사례만). `false`는 2(이 사례와 기존의 "하나씩 둘 다") |

- 4b의 모델: 처음 쓴 것은 `e`의 오류를 `domain`과 `type`을 함께 적어 만들었는데 그것은 `schema` 오류라 `e`가 파일 간 규칙에서 빠졌다(`l2`의 부모가 없는 것으로 보인다). `type` 없이 `domain: nope`만 적어 `R02` 하나로 했다.
- 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `c49ba62`), 증명 `changed`는 단계 7과 같은 열로 `exit=0`. **98개 파일 1940개 통과**(1932 + 8), `pnpm test` **76.79초**. 테스트만 더했으므로 시간 테스트는 `pnpm test` 안의 한 번으로 봤다.

### 단계 9 (2026-11-29)

- 9.1: `command/recreate.test.ts` "예제 다시 만들기", 테스트 5개(**AC-05를 닫는다**). 예제 파일을 담은 메모리 어댑터에 `writeChanges`로 벗긴 예제를 써서(관계 11개와 서브타입 파일이 지워지고 파일 17개) 다시 읽은 모델에서 시작한다. 다시 읽은 모델의 `validateModel`은 정확히 그 `R09` 하나다(`loadModel`의 `issues`는 비어 있다). 부록 D의 24개는 예제의 관계·서브타입 데이터 그대로에 2·5·6번의 롤네임을 더해 만든다. 차례로: 모두 `ok: true`, `issues` 수가 `[1, 1, 1, 1, 1, 0 × 19]`, 저장하면 파일 29개가 예제와 바이트까지 같고, 다시 읽으면 `loadModel`과 `validateModel`의 `issues`가 0개이며 `serializeModel`이 편집기의 것과 같다. 새 편집기에서 `batch` 하나로도 바이트가 같다. `undo` 24번 뒤 `editor.model`이 시작 모델과 `toBe`, `canUndo`가 `false`이고 저장하면 벗긴 예제의 바이트다. 묶음은 `undo` 한 번이다. 쓰자마자 넷이 통과했고(첫 판의 하나는 `R09`를 `loadModel`에서 찾은 내 잘못) 변이 9.5 (6)으로 실패를 봤다.
- 9.2: `cli`의 `bundle.test.ts` "브라우저 번들"의 첫 테스트에 걸음 하나: 번들 안에서 예제를 읽어 `rolenameNeeds(tag → category, 비식별)`가 `[{ attribute: 'tag_no', needed: false }]`, `relationship.create`가 `tag_category`로 `issues` 0개, `tag.tag_no`의 이름 변경 뒤 `category.tag_no`의 이름이 새 값이다. 변이: `sync/needs.ts` 첫 줄에 `node:fs` 가져오기 → `core`를 다시 빌드하면(타입 검사는 실패하지만 `dist`는 나온다) 번들이 `Node built-in imported: node:fs`로 실패. 되돌리고 다시 빌드했다.
- 9.3: `command/sync-work.test.ts` "고리와 일의 양", 테스트 24개(**AC-11을 닫는다**). `reconcile`을 진짜 것을 감싼 `vi.fn`으로, `noteWork`를 종류별 셈으로 바꿔치기한다. 맞추기 안에서 알린 `'reconcile'`과 밖(단계의 나가는 링크, 끝의 확인)에서 알린 것을 따로 센다. 재는 것은 `execute` 하나뿐이다(첫 판은 뒤의 고정점 확인 `unfixed`가 같은 셈에 더해져 상관없는 1000개와 처음 걷는 사슬이 "는다"로 보였다. 내 테스트의 잘못이었고 셈을 `execute` 뒤에 끊었다). 모델 생성기는 `testing/link-models.ts`(`identifyingChain`, `fanModel`, `gatherModel`, `sameChildModel`, `wideKeyModel`, `firstWalkModel`, `withUnrelated`, 그리고 9.4의 `treeModel`)이고 모두 오류가 없고 고정점임을 첫 테스트가 단언한다. n = 100과 200:

  | 모양 | 하한(먼저 단언) | 잰 수(n = 100 → 200) | 증가 |
  | --- | --- | --- | --- |
  | 깊은 사슬, 루트 PK에 속성 추가 | `'reconcile'` ≥ 3n | 하한 통과, 비 ≤ 2.2 | `'queue'`는 아래 한도, `'root'`는 n과 상관없이 같다 |
  | 퍼짐(자식 n개), 같은 명령 | `'reconcile'` ≥ 3n, `'queue'` ≥ n | `'queue'` 3960(n = 100) | `'queue'` ≤ 8·n·⌈log₂ n⌉, `'reconcile'` 비 ≤ 2.2 |
  | 모임(`p` → `b` 식별 n개, `b`에서 n개), `p.x`의 타입 | `'reconcile'` ≥ 4n | `b`는 2번(n과 상관없이) | 비 ≤ 2.2 |
  | 같은 자식으로 가는 링크 n개(`a` → `b` → `c`), `a.x`의 타입 | 맞추기 밖의 `'reconcile'` ≥ n | `c`는 2번 이하 | 비 ≤ 2.2 |
  | 넓은 키(속성 n개)의 관계 생성 | `'reconcile'` ≥ 2n | **고치기 전 비 3.74** → 고친 뒤 통과 | 비 ≤ 2.2 |
  | 처음 걷는 사슬(길이 n), `b<n>` → `c` 생성 | `'root'` ≥ n | `'reconcile'`이 n과 상관없이 같다 | `'root'` 비 ≤ 2.2 |
  | 하위 명령 n개(`relationship.create`)의 묶음 | `'link-index'` 1번, `'link-update'` ≥ n | | 비 ≤ 2.2 |

  덧붙여: 기억한 뿌리(같은 사슬을 한 `Roots`에서 두 번 물으면 둘째가 0칸), 바뀐 것 없는 맞추기(`resync: true`. `reconcile`이 그 자식 한 번, `serializeItem` 0번, `model`이 `toBe`, `canUndo`가 `false`), 값의 크기(부모 속성과 자식 20개의 `physical.types`가 1개와 500개일 때 여섯 종류의 수가 모두 같다), 표시가 없는 명령(`set.verbPhrase`는 맞추기 0번, `'queue'` 0), 상관없는 1000개(사슬, 그리고 자식의 ID가 부모보다 앞선 사슬: `'reconcile'`, `'root'`, `'queue'`, `'link-update'`, `'guard-count'`의 칸과 호출 수, 맞춘 엔터티의 차례가 같고 `'link-index'`만 는다), 길이 2000(처음 걷는 사슬의 뿌리 걷기 2000칸, 식별 사슬 끝까지의 PK 속성 추가). 고정점 네 사례: (1) `id` → `t1` → `t2` → `t3`(명령으로 만든다)의 타입 변경 뒤 모든 엔터티, (2) AC-09의 "맞추기가 줄인 PK 수" 묶음, (3) 씨앗 29192의 줄인 고리(`l1`의 `resync: true`, `e0` 3번, 합쳐진 두 속성), (4) 리뷰어의 `e`·`g`·`h`·`p`·`q` 모델에 PK 없는 `x`와 그 링크 `lxe`·`lxg`를 더해 `entity.delete` `x` 하나가 `e`와 `g`를 표시하게 했다(`e`, `g` 순으로 맞추고 `e`가 다시 맞춰져 `t`의 출처가 `lpe/pk1`, `lqe/qk`). 고리 넷: PC의 `p` → `c` 식별 뒤 `c` → `p` 식별(거부, `issues`가 모두 `R04` `found 0`, 모델 `toBe`), 비식별만의 `a` → `b` → `a`의 PK 이름 변경, 서로에게서 이주했다고 적은 두 속성의 `resync`(던지지 않음), 키를 늘리게 바꿔치기한 맞추기(끝나지 않는 이주 문구, `c`를 4번 = 속성 2 + 링크 1 + 1, 상관없는 엔터티·관계 2000개를 더해도 맞춘 차례와 `'guard-count'`의 호출 수·칸이 같다). 그 밖의 AC-11 "고정점"(AC-02~AC-10, AC-16의 받아들여진 명령마다)은 `testing/link-scenario.ts`의 `scenario`/`step`이 사례마다 이미 단언하고, 무작위는 단계 4의 `phase-random.test.ts`가 한다.
- **고친 결함(제품 코드)**: 넓은 키 사례가 처음에 실패했다(비 3.74, n = 100에서 `selectedKey`의 키 칸만 10200 = 약 n²). `reconcile`의 언 속성 판정(`frozenBy`)이 속성마다 그 출처의 링크를 처음부터 다시 맞출 수 있는지 보았고(`linkSync`가 부모의 고른 키를 한 칸씩 본다), 키가 n칸인 링크에서 온 대상 n개가 n² 칸이 됐다. FR-10의 "맞추기 한 번은 … 고른 키 속성 수의 합에 선형"을 어긴다. 결과 모델은 맞았다(일의 양만). `sync/reconcile.ts`: 들어오는 링크마다 한 번 구한 `linkSync`를 링크 자리의 열쇠(`linkKey`)로 담아 두고 `frozenBy`가 그것을 쓴다. `frozenBy`는 출처의 링크가 E로 들어오지 않으면 맞출 수 있는지를 보기 전에 그 링크를 돌려준다(어느 확인에 걸리든 돌려주는 것은 그 출처의 링크라 순서가 결과를 바꾸지 않는다). 고친 뒤 `core`의 `unit` 테스트 84개 파일 1886개가 그대로 통과했고, 고친 것만 되돌리면 넓은 키 사례 하나가 실패한다. `handlers/links.ts`의 `frozenBy` 호출은 명령 하나에 한 번이라 그대로다.
- 9.4: `command/sync.perf.test.ts`, `describe('맞추기: 시간')`, 테스트 하나(**AC-12를 닫는다**). `treeModel()`(엔터티 1001개 속성 15개씩, 식별 관계 1000개, 이주 모두 만든 것. `issues` 0개를 단언)에서 루트 PK 속성 `t0000.id`의 이름을 두 값으로 번갈아 바꾼다. 준비 1회와 잰 5회, 재는 구간은 `execute` 하나, 구간 밖에서 매번 `ok: true`·`issues` 0개·1001개 모두의 `id` 이름이 새 값. 제한 시간 180초, 잰 값은 `annotate`. 15번 모두 통과: 테스트 한 번 6.71~7.01초, **가장 빠른 값 1029.1~1083.4 ms**(다섯 값 1029.1~1139.1 ms). 2000 ms 아래라 여유가 1.8배 이상이다. 변이: 한도를 1 ms로 → 실패.
- 9.5 **깨뜨려 확인한 것**(하나씩 넣고 `sync-work.test.ts`를 돌린 뒤 되돌림. (6)은 `recreate.test.ts`):

  | # | 변이 | 실패 |
  | --- | --- | --- |
  | 1 | `sync/`의 `noteWork(`를 모두 `void (`로, `working.ts`의 링크 종류와 찾기 색인의 `kind` 호출도 | 12. 일의 테스트 모두(하한이 0이 아님). 첫 판은 `working.ts`의 `noteWork(kind, …)`(뿌리 걷기의 찾기)를 빠뜨려 "기억한 뿌리"가 통과했다. 넣어서 12 |
  | 2 | `'root'` 호출만 지움 | 2. "처음 걷는 사슬", 길이 2000 |
  | 3 | 링크 색인을 하위 명령마다 다시 만듦(`beginSubCommand`가 색인을 버림) | 1. "one execute builds the link index once …" |
  | 4 | 뿌리 기억을 끔 | 1. "a root kept …" |
  | 5 | 큐가 가장 앞선 ID를 훑어서 찾음 | 2. 깊은 사슬, 퍼짐(`'queue'` 한도) |
  | 6 | 이주 속성을 목록의 앞에 붙임 | 4. `recreate.test.ts`의 바이트와 되돌리기 |
  | 7 | 바뀐 것이 없는 엔터티도 소유함 | 1. "a reconcile that changes nothing owns nothing …" |
  | 8 | 끝남 한도를 단계마다 모델 전체로 미리 셈 | 3. 상관없는 1000개 둘, 키를 늘리는 맞추기 |
  | 9 | 나가는 링크를 자식마다 한 번만 셈 | 1. "n links from one changed parent to the same child …" |
  | 10 | 내 것: 9.3의 결함 고침을 되돌림 | 1. 넓은 키 |

  살아남은 변이는 없다((1)은 변이 자체를 고쳤다).
- **스펙이 이긴 곳과 계획과 다른 곳**:
  1. AC-11 (3)의 모델: 스펙 6장의 글(대체 키를 고른 비식별 고리)과 다르게 단계 4의 줄인 씨앗 29192 모델을 쓴다(리드의 지시. 단계 4 기록 5).
  2. 계획 9.3의 "상관없는 1000개에서 `'guard-count'`가 0"과 "한도를 넘는 사례에서 `'guard-count'`가 정확히 1번이고 칸이 모델의 속성 수": D-11·D-12의 좁힌 한도(A + L + 1, 닿은 부분만)에서는 둘째 맞추기에서 한 번 세고 허용치를 넘을 때 다시 센다. 그래서 "상관없는 부분의 크기에 따라 늘지 않는다"(칸과 호출 수가 같다)로 단언한다.
  3. 계획 9.3의 "모임에서 `b`는 한 번 맞춰진다": 스펙 FR-04(D-10)는 무엇이든 바뀐 엔터티를 다시 넣으므로 `b`는 2번이다. "n과 상관없이 2번"으로 단언한다.
  4. 계획 9.3의 `queue(n) ≤ 4·n·⌈log₂ n⌉`: 닿은 엔터티는 표시, 바뀐 뒤 다시 넣기(D-10), 닫기(D-11)로 세 번까지 꺼내지므로 퍼짐 n = 100에서 3960 > 2800이다. 한도를 8·n·⌈log₂ n⌉로 했다(테스트의 주석에 셈). 훑는 큐(변이 5)는 그 위다. 스펙은 상수를 정하지 않는다. `'queue'`는 n·log n이라 깊은 사슬에서도 비 대신 이 한도로 본다(비 2.22·2.35가 나왔다. 닫기가 닿은 엔터티를 한꺼번에 힙에 넣는다).
  5. AC-11 (4): "`e`와 `g`가 표시되는 명령"이 될 실제 명령이 그 모델에 없어, 맞출 수 없는 링크 둘(`x` → `e`, `x` → `g`)과 그 부모 `x`를 더하고 `entity.delete` `x`로 했다. 시작 모델은 깨끗하지 않아(`p`, `q`에 남는 `R04`·`R05`) `ok: true`와 `e`·`g`의 고정점만 단언한다.
  6. `'link-index'` 1번: 색인은 칸이 0이면 알리지 않으므로(결정 3) 시작 모델에 링크 하나를 둔다.
- **정한 것**: 9.1의 시작은 "벗긴 예제를 메모리 어댑터에 쓰고 읽는" 것을 `writeChanges(예제 → 벗긴 예제)`로 했다(파일 17개). 9.3의 크기는 n = 100과 200(시간 테스트는 아니므로 작게), 상관없는 부분은 PK 하나인 엔터티와 논리 다대다 관계로 만든다(이주가 없다).
- `hostile.test.ts`의 "taken: exactly 100000 values": `command/`의 `unit` 테스트를 한꺼번에 돌린 한 번에서 2.61초(제한 5초 안), 관문 두 번에서도 실패하지 않았다. 다시 보지 못했다.
- 9.6 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `c49ba62`. 첫 실행은 `sync-work.test.ts`의 타입 하나로 `lint`가 실패해 고쳤다), 증명 `changed`에 단계 7의 열과 `packages/cli/src/bundle.test.ts`로 `exit=0`. **101개 파일 1970개 통과**(1940 + 30), `pnpm test` **84.53초**(단계 7 리뷰 대응의 76.79초보다 7.7초. 대부분 `sync.perf.test.ts`의 약 7초. 계획의 잠정 10초 안). 시간 테스트 둘 15번씩 모두 통과: `sync.perf.test.ts`는 위, `editor.perf.test.ts`는 테스트 0.52~0.55초, 가장 빠른 값 53.0~55.6 ms.

### 단계 10 (2026-11-29)

- 10.1 `docs/format-v0.md`: "관계" 절 끝에 ID와 이주된 속성을 만들고 고치는 규칙이 `docs/specs/core-relationships.md`에 있다는 줄, "서브타입" 절에 멤버마다 슈퍼타입의 PK가 식별 관계처럼 멤버 엔터티의 PK로 이주한다는 문장(FR-07을 가리킨다).
- 10.2 `CLAUDE.md` "지금 상태": F04까지 들어왔다, 명령 26종(F03의 17종은 `batch`를 넣은 수다)과 관계·서브타입 9종의 이름, 이주와 전파, `rolenameNeeds`, 규칙의 자리. "관계·사전 명령은 아직 없다"는 "사전 명령은 아직 없다(F05)"가 됐다. "명령" 절의 `pnpm test` 시간: "약 1분"을 **"약 1분 30초"**로 고쳤다(이 단계에서 `corepack pnpm test`의 벽시계 83.5초, Vitest의 `Duration` 84.8초).
- 10.3 `docs/stage1-backlog.md`: F04 절에 F03과 같은 꼴의 상태 줄(`완료 (2026-11-29, PR #7)`. PR 번호는 리드가 PR을 연 뒤 바로잡는다). 리드의 지시로 F06 절에 "F04에서 넘어온 것" 한 줄: NULL을 허용하는 PK 속성을 알리는 검증 문구(F04가 일부러 받는 경우의 예와 D-15). 백로그의 F06은 `ddl-export`이고(스펙 8장의 "F06이 내보낼 때 오류로 알릴 것"과 같은 자리), 지시의 "(validation rules)"라는 이름과는 다르다. 그 절에 적었다.
- 10.4 F03 스펙 대조표: 자리마다 글을 읽고 모두 표시했다. 단계 7·8이 고친 것 말고 남은 둘을 이 단계에서 고쳤다: 3장 "포함"의 "편집기와 명령 17종"(AC-13 스크립트의 `gone` 줄이 보는 글. F04가 9종을 더해 26종이 된다는 것과 F04 스펙 부록 A를 가리킨다), 6장 "표본 명령"의 "17종"(F04부터 26종, F04 AC-01을 가리킨다). F03 스펙 6.1의 스크립트는 고치지 않았고 `exit=0`이다.
- 10.5: 5장의 "AC별 확인"을 모두 돌려 결과 표를 그 절에 넣었다. AC-13 스크립트 `exit=0`, AC-14의 `dependencies` 확인 `exit=0`.
- **다 닫히지 않은 것**(그대로 적는다): (1) AC-11 (3)의 모델은 스펙 6장의 글(대체 키를 고른 비식별 고리)이 아니라 단계 4의 줄인 씨앗 29192 모델이다(리드의 지시). (2) AC-11 (4)는 스펙의 모델에 맞출 수 없는 부모 `x`와 그 링크 둘을 더해 실제 명령 하나(`entity.delete` `x`)가 `e`와 `g`를 표시하게 했다. (3) AC-09의 "예제의 항목 29개 … 정규형 = 다시 읽기"는 `describe` 이름이 "정규형 데이터"인 단계 1의 테스트가 본다. (4) PR 검사와 PR 번호는 리드가 닫는다.
- 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `c49ba62`), 증명 `changed`에 단계 9의 열로 `exit=0`. **101개 파일 1970개 통과**, `pnpm test` **84.88초**. 시간 테스트 둘 15번씩 모두 통과: `sync.perf.test.ts`는 테스트 6.86~7.06초, 잰 값 1059.0~1136.8 ms, **가장 빠른 값 1059.0~1088.3 ms**. `editor.perf.test.ts`는 테스트 0.53~0.56초, 잰 값 54.0~63.6 ms, 가장 빠른 값 54.0~56.1 ms.

### 최종 리뷰 대응 (2026-11-29)

외부 QA 리뷰 셋(a, b, c)의 "major" 11건, 치명 0. 리뷰어는 이 저장소의 테스트를 보지 않았으므로 각 지적을 먼저 실패하는 테스트로 재현하고 판단했다. 커밋 `Close the final review`. 스펙은 고치지 않았다(`c49ba62` 그대로).

| # | 재현 | 판단 | 처리 | 테스트 |
| --- | --- | --- | --- | --- |
| c-1 | 예, `id` 없는 관계가 지워진 `extra`를 적은 채 남음 | 결함(FR-06 "그 엔터티가 `parent`나 `child`인 관계를 지운다"). 링크 색인은 문자열 `id`가 없는 항목을 링크로 담지 않아 `linksOf`가 못 봤다 | `entity.delete`가 관계 목록을 한 번 훑을 때(`resolvedBy`를 찾던 훑기) `id` 없이 그 엔터티를 끝으로 적은 관계도 모아 지운다. 겹친 ID 검사와 `removeEdges`는 ID로만 이어져 이런 항목과 상관없다(엣지도 출처도 그것을 가리킬 수 없다) | `바뀐 F03 명령: 최종 리뷰` "entity.delete takes a relationship with no id …" |
| c-2 | 예, `members: []`인 서브타입이 남음 | 결함(FR-06 "supertype인 서브타입을 지운다"). 멤버 링크가 없는 서브타입은 색인에 없다. 단계 7의 정한 것 (6)("`members`가 목록이 아닌 서브타입은 남는다")도 같은 까닭이라 함께 바뀐다 | 서브타입 목록을 한 번 훑어 슈퍼타입이 그 엔터티인 것을 모두 지운다. 같은 훑기에서, 남는 서브타입의 `id` 없는 멤버 가운데 `entity`가 그 엔터티인 것도 뺀다(마지막 멤버 규칙 그대로) | "… a subtype whose supertype it is, though it has no member", "… a member with no id of the entity …" |
| c-3 | 예, 비식별 관계의 `resolvedBy`가 지워짐 | 결함(FR-06은 다대다만) | `kind`가 `many-to-many`인 것만 | "… leaves the resolvedBy of a relationship that is not many-to-many …" |
| c-4 | 예, 상관없는 배치의 `nodes: null`로 `internal`(기준 커밋 `9d0eeb4`에도 있다) | 결함(FR-08: 거부는 열거된 것뿐) | `working.ts`의 `removeNodes`가 `nodes`가 기록이 아닌 배치를 건너뛰고, 배치를 소유할 때의 사본(`copyData`)도 그런 `nodes`를 그대로 둔다(엣지를 빼며 그 배치를 소유하는 길) | "… passes over a layout whose nodes are not a record (F03 gave internal)", `바뀐 F03 명령: 최종 리뷰 (배치)` "… takes the edge out of a layout whose nodes are not a record …" |
| b-2 | 예, `parentKey: 7`인 다대다의 `resync`가 `c.x`를 얼림 | 결함(FR-02: 다대다는 언제나 빈 키를 고른다) | `sync/links.ts`의 `wellFormed`가 다대다에서는 `parentKey`와 `cardinality`를 보지 않는다(읽지 않는 필드다) | `오류가 있는 모델: 최종 리뷰` 둘(`parentKey: 7`, `cardinality: 'many'`) |
| b-1 | 예, `rolenameNeeds`가 `Parent A`, 거부 문구가 `Parent A 2`(시작에 `R04` 1개) | 결함(FR-05: 실제 ID가 같으면 그 링크의 쌍에 대한 답이 명령과 맞는다. 제안은 쌍 순서로 이름을 잡아 둔다) | `rolenameNeeds`가 거부 문구와 같이, 그 자식의 롤네임이 필요한 관계 쌍 모두를 쌍 순서로 돌며 제안을 매기고 그 링크의 것만 낸다(멤버의 쌍은 문구처럼 잡아 두지 않는다). 단계 5의 정한 것 4에 적어 둔 차이가 이것이었다 | `롤네임 안내: 최종 리뷰` "the suggestion holds the names of the other unmade pairs …" |
| a-1 | 예(리뷰의 글로 모델을 다시 만들었다: `R02` 둘). 답은 `a`가 `needed`(`p A`), 명령은 `issues` 0개로 받아들여지고 `e.t` ← (`p_e`, `a`), (`q_e`, `q`) | 스펙의 빈 곳 쪽: `rolenameNeeds`는 맞추기 한 번(결정 7)이고, 같은 단계의 둘째 맞추기에서 새 `e.b` 덕에 `e_q`를 맞출 수 있게 되어 뿌리가 바뀐다. 맞추려면 단계 전체를 돌려야 한다 | **고치지 않음. 리드에게 선택지를 보고**(지시대로) | `롤네임 안내: 최종 리뷰`의 건너뛴 테스트(이유를 주석에 적었다. 건너뛰지 않으면 실패한다) |
| a-2 | 예, 오류 없는 모델. 이름이 같은 키 컬럼 n개: `'reconcile'` 5772 → 19724(n = 64 → 128, ×3.4) | 결함(FR-10) | `mergeInto`가 이름마다의 후보를 뿌리로 한 번씩 색인해(`rootsFound`가 움직이면 다시 시작. 뿌리를 버리는 기존 규칙 그대로다) 쌍이 자기 뿌리의 후보만 본다. 후보의 뿌리를 구하는 차례와 고르는 결과는 같다 | `고리와 일의 양: 최종 리뷰` "a-2: …" |
| a-3 | 예(없는 부모의 링크가 얼린 대상 n개). 맞추기 밖 `'reconcile'` ×3.9 | 결함(FR-10) | `phase.ts`의 언 속성 확인(`unfollowed`)이 엔터티마다 링크별 `linkSync`를 한 번만 구한다(단계 9의 고침과 같은 꼴) | "a-3: …" |
| a-4 | 예, `'root'` 2110 → 8318(n = 32 → 64, ×3.94), 오류가 있는 모델(자식마다 `R04` `found 0`) | 결함이지만 고침이 새 기억 장치를 요구한다: 뿌리의 답이 묶음마다 따로라, 맞추는 엔터티를 지나지 않은 걸음의 답을 나누려면 "어느 걸음이 그 엔터티를 지났는가"로 버리는 새 규칙이 든다 | **만들지 않음. 알려진 한계로 보고**(지시대로) | "a-4: …" 건너뛴 테스트(잰 수를 주석에) |
| a-5 | 예, 정렬 호출 66 → 98(n = 32 → 64) | 결함(FR-10) | 합쳐지는 쌍이 마지막 것 앞에 들어가면 정렬하지 않고 표시만 하고(`unsorted`), 순서를 읽는 때(그 엔터티를 지나는 뿌리 걷기, 그리고 5 전) 한 번 정렬한다. 걷기가 읽는 출처 목록도 그때 만든다 | "a-5: …"(`Array.prototype.sort` 호출 수가 n과 상관없이 35) |

- **테스트를 먼저**: 위 테스트를 모두 고치기 전에 돌려 실패를 봤다(a-5는 처음 쓴 `vi.spyOn(Array.prototype, 'sort')`가 호출을 세지 못해 통과했고, 손으로 바꿔치기해 실패를 봤다). 고친 뒤 고친 부분을 하나씩 되돌려 그 테스트만 실패하는 것을 봤다: c-1, c-2(서브타입, 멤버), c-3, c-4(`removeNodes`, `copyData`), b-2, a-3. a-2, a-5, b-1은 고치기 바로 전의 실패가 그 증명이다.
- **기존 테스트**: 기대를 바꾼 기존 테스트는 없다. `core`의 `unit` 88개 파일 1951개 통과(건너뜀 2). 무작위 비교를 손으로 넓혀 돌렸다: `PHASE_SEEDS=30000` 30001개 통과(25.4초), `RECONCILE_SEEDS=20000` 20075개 통과(76.6초). `source-guard.test.ts`가 `entity.ts`의 쓸데없는 `work-ok` 둘을 잡아 지웠다.
- **F03만 쓰는 사람에게 보이는 변화**: `nodes`가 기록이 아닌 배치가 있는 모델에서 `entity.delete`가 `internal`(`Cannot convert undefined or null to object`) 대신 받아들여진다. 배치를 소유하는 사본도 그런 `nodes`를 그대로 둔다(배열인 `nodes`는 전에는 객체로 바뀌어 복사됐다). 오류가 없는 모델에서는 바뀌는 것이 없다.
- **a-1의 선택지**(리드에게): (가) `rolenameNeeds`가 그 링크를 더한 작업 상태에서 단계 전체(`runPhase`)를 돌린다. 값: 답이 명령과 늘 같다. 대가: 순수 함수가 단계의 끝남 한도·갈림·언 속성 거부까지 끌어오고, 일이 맞추기 한 번에서 그 자식 아래 전파까지로 는다. FR-05 "FR-03의 4·5와 같은 규칙으로 정한다"와 결정 7을 고쳐야 한다. (나) 한계로 적는다: 오류가 있는 모델에서, 맞출 수 없던 링크가 같은 단계에서 맞출 수 있게 될 때 답이 `needed`를 더 말할 수 있다(거짓 경보 쪽이다. 롤네임을 주면 그 쌍은 만들어진다). 스펙 8장에 한 줄. (다) (나)에 더해 `rolenameNeeds`가 그런 경우를 알아보면(그 자식으로 들어오는 링크 가운데 맞출 수 없는 것이 있을 때) 답에 표시를 단다. 공개 타입이 바뀐다. 오류 없는 모델에서 이런 차이를 만드는 길은 찾지 못했다(모든 링크를 맞출 수 있어 한 번의 맞추기 안에서 묶음이 뿌리를 덮는다).
- 검증: 단계 관문 `exit=0`(스펙 해시 줄은 `c49ba62`), 증명 `changed`는 단계 9의 열로 `exit=0`, AC-13 스크립트 `exit=0`. **101개 파일 1982개 통과, 건너뜀 2**, `pnpm test` 84.35초. `reconcile.ts`·`phase.ts`를 고쳤으므로 시간 테스트 둘 15번씩: 모두 통과. `sync.perf.test.ts` 잰 값 1054.0~1142.8 ms, 가장 빠른 값 1054.0~1102.5 ms. `editor.perf.test.ts` 잰 값 53.5~61.9 ms, 가장 빠른 값 53.5~57.2 ms.

---

마지막 수정: 2026-11-29 (최종 리뷰 대응)
상태: ✅ 완료 (단계 0~10. PR 검사와 병합은 리드)
