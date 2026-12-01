# F08 `mcp-server` 구현 계획

**작성일**: 2026-12-01 (계획 리뷰 2회차 반영)
**스펙**: [docs/specs/mcp-server.md](../specs/mcp-server.md) (FR-01~FR-15, AC-01~AC-26, 결정 1~32), [부록](../specs/mcp-server-appendix.md) A~E. 고정한 커밋은 `docs/handoff/mcp-server-spec.txt`(`77effa4`)
**분석 보고서**: [docs/analysis/mcp-server.md](../analysis/mcp-server.md) · **결정 기록**: [docs/decisions/mcp-server.md](../decisions/mcp-server.md) (D-00~D-05)
**브랜치**: `feature/mcp-server` · **기준 커밋**: `docs/handoff/mcp-server-base.txt`(`5c2d9d1`)
**기준선**: `docs/handoff/mcp-server-baseline.txt`(테스트 파일 166개(165 통과, 1 건너뜀), 5,539 통과, 3 건너뜀). 리드가 관문 `pre`를 적힌 그대로 돌려 통과했다: 같은 수, `pnpm test` 143초(겹치지 않은 실행. 기준선 파일의 154.24초는 겹친 실행이다)
**상태**: 단계 7 끝 (문서까지. AC-15는 리드가 병합 전에 한다)

스펙과 분석이 다르면 스펙을 따른다. 분석의 S1~S17은 스펙에 이미 들어갔다(D-05). 그래서 분석 2장의 "권고"는 낡았다. 분석에서 지금도 쓰는 것은 1장(시제품이 돌린 결과), 3장(구현자가 정해야 했던 모양. 아래 2장의 "계획에서 정한 것"으로 옮겼다), 4장(라이선스), 6장(재사용과 자리), 7장(위험)이다. 이 계획은 스펙의 규칙을 다시 적지 않는다. 구현자는 FR·AC 번호와 부록의 절로 스펙을 찾아 읽는다.

**계획 리뷰 1회차**(Codex, REVISE: 주요 6, 경미 3)의 지적 아홉을 리드가 모두 받아들였고 이 판에 반영했다: (1) FR-13의 1은 글자 그대로다. 테스트 도우미는 `packages/mcp/testing/`으로 옮겼다 (2) C.1의 코드 × 도구 × 방식 행렬(1장) (3) 명령 만들기의 독립 기대값(`commands.test.ts`)과 변이마다 실패해야 할 테스트 (4) FR-11·FR-02·FR-05·FR-09·FR-01의 이름 붙은 사례 (5) 관문이 JSON 보고서에서 파일마다·AC마다 통과 수를 보고 단계 7을 단계 6의 실제 수와 견준다 (6) 관문이 커밋된 변경도 본다 (7) `validValues`의 `uniqueItems` 예를 뺐다 (8) 파일 하한과 단계 하한을 한 표에서 계산한다. 분량과 시간은 목표다 (9) 관문의 실행 파일 실행에 `timeout`. 그 뒤 리드가 `internal`의 사례와 `io`·`internal`의 가름을 정했다(2장 24).

**계획 리뷰 2회차**(Codex, REVISE: 주요 3. 1회차의 나머지는 고쳐졌다고 확인)의 셋을 리드가 받아들였다: (1) 관문이 `AC-<nn>`을 1장 AC 표가 그 AC에 준 MCP 테스트 파일에서만 세고(다른 기능의 같은 번호를 세지 않는다), 다른 MCP 파일에 붙은 태그는 실패로 하며, 셈기에 자기 시험을 둔다. 단계 6의 기록도 거른 수다 (2) 편집 셋의 `invalid-command` 행은 스키마를 지나고 코어의 글 한도를 넘는 입력(1,000,001자 `note`·`note`·`definition`)이다 (3) `create_entity`의 `ambiguous-target`은 같은 ID의 주제영역 둘을 둔 픽스처로 `subjectArea`를 준다. 그리고 `malformedList` 픽스처에서 던지는 곳은 `loadModel`과 `validateProject`다(`findModels`와 `listReservedFiles`는 그대로 끝난다).

**구현자 규칙. 다음을 만나면 한쪽을 골라 구현하지 않고 멈추고 리드에게 묻는다**:

1. 스펙의 두 글이, 또는 글과 AC가, 또는 본문과 부록이 서로 맞지 않는다.
2. 결과(`structuredContent`의 키와 값, 오류의 `code`·`message`·`issues`·`index`, 도구 오류의 글, 변경안 파일의 바이트, 쓴 파일, stderr의 줄, 종료 코드)가 달라지는 경우를 스펙이 정하지 않았다. 해석 하나로 결과가 바뀌면 그 해석은 리드가 정한다.
3. 구현의 출력이 스펙의 수(부록 B·D의 값, C.2·C.3의 문구, D.6의 바이트, D.11의 줄과 바이트)와 다르다. 부록 D.11은 "다르면 이 줄을 고친다"고 적었지만 구현자는 스펙을 고치지 않는다. 원인을 적어 리드에게 넘긴다.
4. 스펙(`docs/specs/mcp-server.md`, `docs/specs/mcp-server-appendix.md`), 분석 보고서, `packages/core/`(한 글자도), `packages/cli/`, `format/`, `spikes/`를 고쳐야 통과한다. **이 셋은 어떤 경우에도 고치지 않는다: 스펙, `packages/core/src`, `spikes/`.** `spikes/`는 추적되지 않는 폴더다. 읽지도 쓰지도 스테이징하지도 않는다.
5. 앞 기능의 테스트(`docs/handoff/mcp-server-prior-tests.list`의 161개와 `packages/cli`의 테스트)를 고쳐야 통과한다.
6. SDK가 스펙 2장 "분석 단계의 시제품" 줄이나 아래 2장 6과 다르게 돈다(함수의 이름·자리, 처리기가 받는 값, 능력, 공장 함수).
7. 의존성을 더해야 한다(FR-01의 넷 밖).
8. 어댑터가 거부한 것인지를 가릴 수 없다(2장 24): 코어가 어댑터의 거부를 자기 오류로 바꿔 던지면서 그 거부를 `cause`로 남기지 않는 등.

스펙이 열어 둔 **결과를 바꾸지 않는 세부**(내부 모듈의 나눔, 함수의 이름, 테스트 글의 이름)는 구현자가 한 가지로 정해 7장 "정한 세부"에 적는다. 이 계획이 미리 정한 것은 2장의 표다. 테스트 파일의 이름을 바꾸면 관문의 파일 표와 AC 표(5장)도 바꿔야 하므로 리드에게 알린다.

**작업 규칙**: `git add -A`, `git add .`, `git commit -a`, `git clean`을 쓰지 않는다. 스테이징은 경로를 하나씩 적는다(4장의 단계마다 적은 경로). 단계마다 커밋 하나이고 영어 명령형이다. push와 PR은 리드가 한다. 비공개 프로젝트의 이름, 경로, 스키마를 어떤 파일(테스트, 커밋 글, 이 계획의 7장)에도 적지 않는다. 테스트의 임시 폴더는 `os.tmpdir()` 아래에 `mkdtemp`로 만든다(경로를 글로 적지 않는다).

## 1. 요구사항 요약

| 요구사항 | 내용                                                                                                          | 단계와 테스트                                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| FR-01    | 패키지, 의존성, `bin`, 시작과 끝, 서버 정보, 능력, 도구 13개 등록, `createServer`·`newMcpServer`, 상태의 자리 | 0(`package`, `sdk`), 3(`server`), 4(`state`), 6(`main`: 시작의 실패 전부와 공장, `bin`: stdio와 모델 없는 시작)                           |
| FR-02    | 모델 고르기(1~3), 보기(4), 결과의 `model`, `validate_model`의 예외, 보기의 문제, 자리, `reservedFiles`        | 3(`model`, `matrix-read`), 4(`edit`의 "예약 경로" 두 사례), 5(`validate-model`)                                                           |
| FR-03    | 변경안의 자리, 봉투, 읽기와 검사의 차례, 쓰기, ID, `.gitignore`, 쓰는 때                                      | 1(`changeset/*`), 4(`edit`)                                                                                                               |
| FR-04    | 실행, `generated`·`generatedKeys`와 확인, 낡은 변경안, 잇기, ID 적기, 단계별 ID 받기, 최종 묶음               | 1(`record`, `run`), 3(`model`), 4(`edit`, `commands`, `record-flow`, `limits`)                                                            |
| FR-05    | 편집 도구의 공통 동작, `pending`, 자동 적용                                                                   | 4(`edit`의 "pending 여섯 종류", `auto-apply`, `state`), 6(`same-result`의 자동 적용 호출마다)                                             |
| FR-06    | 편집 도구가 만드는 명령, `rename`의 덧규칙, `rolenameNeeds`                                                   | 4(`commands`: 입력과 기대 명령의 독립 짝, `edit`, `c3`)                                                                                   |
| FR-07    | `apply_changeset`                                                                                             | 4(`apply`)                                                                                                                                |
| FR-08    | 읽기 다섯                                                                                                     | 3(`read`, `matrix-read`)                                                                                                                  |
| FR-09    | `validate_model`, `check_naming`, `generate_ddl`                                                              | 5(`validate-model`의 P02 거르기, `check-naming`, `generate-ddl`, `matrix-check`)                                                          |
| FR-10    | 결과의 모양(`content` 하나, `generate_ddl`은 둘), 나누기, 입력의 한도, 결정성                                 | 2(`errors`), 3(`read`), 4(`limits`, `matrix-edit`), 5(`generate-ddl`), 6(`large-*`)                                                       |
| FR-11    | 프로토콜 오류, 도구 오류의 필드와 글, 입력 검사(파일을 읽기 전), 예기치 못한 예외, `io`와 `internal`의 가름   | 2(`errors`, `schemas/check`), 3·4·5(`matrix-*`: `invalid-input`마다 어댑터 호출 0번, `io`와 `internal`), 4(`c3`)                          |
| FR-12    | 어댑터 하나, 쓰는 경로 셋, 한 번에 하나(대기열), 서버 객체의 상태, stdout·stderr                              | 1(`boundary`), 3(`server`), 4(`state`), 6(`bin`, `main`)                                                                                  |
| FR-13    | 코어만 부르는 것의 검사 1~5                                                                                   | 1(`boundary`: 1·2), 2(`schemas/schemas`: 4), 4(`commands`: 3을 받치는 독립 기대값), 6(`same-result`: 3, `scenario`: 5, `boundary` 마무리) |
| FR-14    | 테스트 전부                                                                                                   | 0~6. 도구마다의 오류는 아래 "C.1 오류 행렬", stdio·시나리오·큰 모델은 6                                                                   |
| FR-15    | 문서                                                                                                          | 7                                                                                                                                         |

DB 스키마, HTTP API, 화면 요구사항은 없다.

### 수용 기준과 단계

AC 하나는 단계 하나에서만 닫는다. "먼저"는 그 단계에 있는 것만으로 되는 사례를 미리 쓰는 단계다. 테스트 파일은 `packages/mcp/src/` 아래다. `describe`는 한국어, `test`는 영어다. **AC를 보는 테스트는 이름(조상 `describe`와 `test`를 이은 것)에 `AC-<nn>`을 담는다**(예: `describe('AC-07 낡은 변경안', …)`). `AC-<nn>`은 아래 표의 둘째 칸(테스트 파일)에 적힌 파일에만 단다. 관문은 JSON 보고서에서 **그 AC에 적힌 파일의 통과 테스트만** 세고(다른 기능의 테스트가 같은 번호를 달아도 세지 않는다), 이 기능의 다른 테스트 파일에 `AC-<nn>`이 붙어 있으면 실패한다(5장). 그래서 "먼저" 칸의 파일에는 AC 번호를 달지 않는다.

| AC    | 테스트 파일                                                                                                                       | 먼저                                                            | 닫는 단계 |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------- |
| AC-01 | `scenario.test.ts`                                                                                                                | 4(`edit.test.ts`의 D.4·D.5, `apply.test.ts`의 D.9)              | 6         |
| AC-02 | `edit.test.ts`                                                                                                                    |                                                                 | 4         |
| AC-03 | `boundary.test.ts`(FR-13의 1·2), `schemas/schemas.test.ts`(4), `commands.test.ts`·`same-result.test.ts`(3), `scenario.test.ts`(5) | 1(1·2), 2(4), 4(3의 독립 기대값)                                | 6         |
| AC-04 | `c3.test.ts`                                                                                                                      | 2(`schemas/check.test.ts`의 `invalid-input` 셋)                 | 4         |
| AC-05 | `edit.test.ts`                                                                                                                    | 2(`errors.test.ts`의 글 세 줄)                                  | 4         |
| AC-06 | `auto-apply.test.ts`                                                                                                              |                                                                 | 4         |
| AC-07 | `apply.test.ts`                                                                                                                   |                                                                 | 4         |
| AC-08 | `apply.test.ts`                                                                                                                   |                                                                 | 4         |
| AC-09 | `edit.test.ts`                                                                                                                    | 3(`read.test.ts`: 손으로 둔 변경안을 얹은 `get_entity`)         | 4         |
| AC-10 | `validate-model.test.ts`                                                                                                          | 3(`model.test.ts`의 `model-required`), 4(`edit.test.ts`의 자리) | 5         |
| AC-11 | `state.test.ts`                                                                                                                   |                                                                 | 4         |
| AC-12 | `large.test.ts`(6단계 리뷰로 세 파일을 하나로)                                                                                    |                                                                 | 6         |
| AC-13 | `bin.test.ts`, `main.test.ts`                                                                                                     |                                                                 | 6         |
| AC-14 | `bin.test.ts`(실제 폴더와 CLI)                                                                                                    | 1(`changeset/store.test.ts`), 4(`edit.test.ts`의 `.gitignore`)  | 6         |
| AC-15 | 사람이 한 번(리드). 4장 단계 7의 7.4                                                                                              |                                                                 | 7         |
| AC-16 | 5장의 관문 `stage=7`                                                                                                              | 단계마다                                                        | 7         |
| AC-17 | `generate-ddl.test.ts`, `check-naming.test.ts`, `validate-model.test.ts`                                                          |                                                                 | 5         |
| AC-18 | `record-flow.test.ts`                                                                                                             | 1(`changeset/record.test.ts`)                                   | 4         |
| AC-19 | `limits.test.ts`                                                                                                                  |                                                                 | 4         |
| AC-20 | `validate-model.test.ts`, `check-naming.test.ts`, `generate-ddl.test.ts`                                                          |                                                                 | 5         |
| AC-21 | `apply.test.ts`(잇기, 적용)                                                                                                       | 1(`changeset/run.test.ts`), 3(`model.test.ts`의 얹어 읽기)      | 4         |
| AC-22 | `apply.test.ts`                                                                                                                   |                                                                 | 4         |
| AC-23 | `record-flow.test.ts`                                                                                                             | 1(`changeset/record.test.ts`)                                   | 4         |
| AC-24 | `validate-model.test.ts`                                                                                                          | 3(`model.test.ts`의 `list_entities { model: 'a' }`)             | 5         |
| AC-25 | `check-naming.test.ts`, `generate-ddl.test.ts`, `validate-model.test.ts`                                                          | 3(`model.test.ts`: 얹은 보기의 문제에 자리가 없다)              | 5         |
| AC-26 | `stale-all.test.ts`(도구마다 하나, 13개 통과를 관문이 센다)                                                                       | 3(읽기 다섯), 4(편집 넷과 `apply_changeset`)                    | 5         |

### C.1 오류 행렬 (FR-14 "도구마다 C.1의 코드마다 하나씩")

FR-14는 도구마다 정상 한 가지 이상과, 부록 C.1의 "내는 도구" 칸에 그 도구가 적힌 코드마다 오류 하나씩을 요구한다. 다시 실행의 거부는 도구마다 대표 하나(`stale-all.test.ts`, AC-26)다. 아래 행렬을 `matrix-read.test.ts`(단계 3, 읽기 다섯), `matrix-edit.test.ts`(단계 4, 편집 넷과 `apply_changeset`), `matrix-check.test.ts`(단계 5, 검증·생성 셋)에 `test.each`로 둔다. 행마다 테스트 하나이고 이름은 `<도구> <code> <방식>`이다(AC 번호를 달지 않는다). 정상 사례는 `read`·`edit`·`apply`·`validate-model`·`check-naming`·`generate-ddl.test.ts`에 도구마다 하나 이상 있다.

**공통 행**(도구마다 한 행. 방식은 자동 적용 꺼짐. 문구는 전체를 견준다):

| `code`                | 도구                                      | 사례(픽스처)                                                                                                                                                                                                                                                                                                                                                                                                                   | 단언                                                                                                                                                                                                                                                                          |
| --------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid-input`       | 13개                                      | 그 도구의 필수 필드를 모두 주고 `bogus: 1`을 더한다. 어댑터는 **모든 호출을 세고 `readText`·`list`가 불리면 던지는 것**(`testing/fs.ts`의 `forbiddenFs`)                                                                                                                                                                                                                                                                       | `/ must NOT have additional properties`, 어댑터 호출 0번(FR-11 "입력 검사는 파일을 읽기 전")                                                                                                                                                                                  |
| `no-model`            | 13개(`validate_model`은 `{}`)             | 빈 메모리 어댑터(`emptyFs`)                                                                                                                                                                                                                                                                                                                                                                                                    | `No model found in the opened folder`                                                                                                                                                                                                                                         |
| `model-required`      | 12개 + `validate_model`(`changeset` 있음) | 예제 사본 `a`, `b`(`twoCopies`)                                                                                                                                                                                                                                                                                                                                                                                                | `Several models (2): a, b; pass "model"`, `models: ['a', 'b']`                                                                                                                                                                                                                |
| `model-not-found`     | 13개                                      | 같은 폴더, `model: 'c'`                                                                                                                                                                                                                                                                                                                                                                                                        | `No model at "c". Models: a, b`, `models`                                                                                                                                                                                                                                     |
| `model-unreadable`    | 12개 + `validate_model`(`changeset` 있음) | `a/model.yaml`을 `id: shop`·`name: 3` 두 줄로(`brokenManifestA`. 부록 D의 "깨진 `model.yaml`"), `model: 'a'`                                                                                                                                                                                                                                                                                                                   | `Cannot read the model at a: / must have required property 'formatVersion'`, `issues`가 그 파일의 문제                                                                                                                                                                        |
| `changeset-not-found` | 13개                                      | 예제 사본, `changeset: 'nope'`, 대기 중인 변경안 둘(`b1`, `a1`)(`withPending`)                                                                                                                                                                                                                                                                                                                                                 | `No changeset "nope" for model ".". Pending: a1, b1`, `changesets: ['a1', 'b1']`                                                                                                                                                                                              |
| `changeset-invalid`   | 13개                                      | `.erdmaker/changesets/bad.json`이 `{`(`brokenChangeset`)                                                                                                                                                                                                                                                                                                                                                                       | `Changeset bad is not JSON`, 쓴 파일 없음                                                                                                                                                                                                                                     |
| `changeset-stale`     | 13개                                      | 부록 D의 "ID의 충돌" 사본(`idCollision`. 밖에서 `delivery`에 상관없는 `ord_no`)                                                                                                                                                                                                                                                                                                                                                | 부록 C.2의 `generated` 문구, `stale: true`, `changeset`, `generated`, 쓴 파일 없음                                                                                                                                                                                            |
| `io`                  | 13개                                      | 예제 사본 위에 연 폴더의 `list`가 `EACCES`로 **거부하는** 어댑터(`listDenied`. `recordingFileSystem`의 `faults.list`)                                                                                                                                                                                                                                                                                                          | `message`가 그 거부의 문구 전체                                                                                                                                                                                                                                               |
| `internal`            | 13개(`validate_model`은 `{}`)             | 예제 사본 위에서 `entities/`를 나열하면 `{ name: 42, kind: 'file' }`을 섞어 **돌려주는**(거부하지 않는) 어댑터(`malformedList`. `testing/fs.ts`의 `malformedListFs`). `findModels`와 `listReservedFiles`는 그대로 끝나고, `loadModel`(모델 하나를 고르는 도구)과 `validateProject`(`changeset` 없는 `validate_model`)가 `TypeError`를 던진다(리뷰 2회차가 빌드한 코어로 확인: `entry.name.endsWith is not a function`). 2장 24 | `code: 'internal'`, `message`가 그 예외의 문구(500 코드 포인트에서 자른 것. 리뷰 2회차의 값은 `entry.name.endsWith is not a function`)이고, stderr에 `Unexpected error in <도구>: <같은 문구>` 한 줄(`console.error`를 엿본다), 쓴 파일 없음. 받은 문구가 다르면 7장에 적는다 |

**도구 자신의 행**:

| 파일·단계        | 도구                                                    | `code`와 사례                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 행 수 |
| ---------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `matrix-read`·3  | `list_entities`, `get_entity`, `get_subject_area`       | `not-found`(없는 주제영역 `x`, 없는 엔터티 `nope`, 없는 주제영역 `x`), `ambiguous-target`(주제영역 `sa_dup` 둘인 사본(`duplicateSubjectAreas`), 엔터티 `dup` 둘인 사본(`duplicateEntities`. 파일 둘에 같은 `id`), 주제영역 `sa_dup`(`duplicateSubjectAreas`)). 문구는 부록 C.2 그대로, `index` 없음                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 6     |
| `matrix-edit`·4  | `create_entity`, `add_attribute`, `create_relationship` | 도구마다 다섯: **`invalid-command`**(스키마는 지나고 코어의 글 한도를 넘는 입력. `hugeText`: `create_entity { name: '배송', note: <1,000,001자> }`, `add_attribute { entity: 'order', name: '메모', note: <1,000,001자> }`, `create_relationship { kind: 'non-identifying', parent: 'order', child: 'tag', definition: <1,000,001자> }`. 문구 `command has more than 1000000 characters of text`. 묶음 전체의 한도라 `index`와 `command`가 없다고 기대한다(스펙 2장의 "묶음 전체를 센다. `index`가 없다", FR-04 "`index`가 없는 거부에는 `command`가 없다"). 코어가 다른 필드를 주면 구현자 규칙 3), `not-found`, **`ambiguous-target`**(`create_entity`: 같은 ID의 주제영역 둘을 둔 사본(`duplicateSubjectAreas`)에서 `subjectArea: 'sa_dup'`, 문구 `commands[0]: subject area "sa_dup" is not unique in the model`. `add_attribute`·`create_relationship`: 엔터티 `dup` 둘인 사본(`duplicateEntities`)에서 `entity: 'dup'`·`child: 'dup'`), `id-taken`, `validation`. 그 밖의 문구는 코어의 것 전체와 `index`, `command` | 15    |
| `matrix-edit`·4  | `rename`                                                | `invalid-command`(엔터티의 빈 이름. 부록 A.2대로 스키마는 지나고 코어가 거부한다: `commands[0]: /set/name must NOT have fewer than 1 characters`, `index: 0`, `command`), `not-found`, `ambiguous-target`(`duplicateEntities`), `validation`(물리명을 다른 엔터티의 것으로: R11)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 4     |
| `matrix-edit`·4  | 편집 넷, 자동 적용 켜짐                                 | 도구마다 `validation` 하나(위 사례를 `autoApply: true`로). 어댑터의 `writeText`·`remove` 0번, `.erdmaker/` 없음                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 4     |
| `matrix-check`·5 | `check_naming`, `generate_ddl`                          | `model-invalid`(`entities/bad.yaml`을 더한 사본(`unreadableEntity`). AC-17과 같은 사례이고 여기서는 도구마다 한 행)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 2     |
| `matrix-check`·5 | `generate_ddl`                                          | `export-failed`: 사본의 `entities/tag.yaml`에서 둘째 속성의 물리명 `TAG_NM`을 `TAG_NO`로(`tagColumnClash`), `dialect: 'mysql'`. `The DDL was not generated: 1 error(s)`, `issues`가 `[{ code: 'duplicate-name', file: 'entities/tag.yaml', path: '/attributes/1', message: 'attribute "tag_nm" of entity "tag": column name "TAG_NO" is already used by attribute "tag_no"', … }]`, 글 없음                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 1     |

행 수: `matrix-read` 5 × 10 + 6 = **56**, `matrix-edit` 5 × 10 + 15 + 4 + 4 = **73**, `matrix-check` 3 × 10 + 2 + 1 = **33**. 합 162. 픽스처는 `packages/mcp/testing/fixtures.ts`에 이름으로 둔다: `emptyFs`, `twoCopies`, `brokenManifestA`, `withPending`, `brokenChangeset`, `idCollision`, `listDenied`, `malformedList`, `duplicateEntities`(같은 `id`의 엔터티 `dup` 둘), `duplicateSubjectAreas`(같은 `id`의 주제영역 `sa_dup` 둘), `hugeText`(1,000,001자 글을 만드는 도우미), `unreadableEntity`, `tagColumnClash`. `now`가 던지는 편집 도구의 `internal`은 `edit.test.ts`의 정상 밖 사례로 따로 둔다(4.2).

## 2. 분석 보고서 반영과 설계

분석에서 가져온 것: 설계 권고 `none`(10장) → 층, 파일 형식, 오류의 모양은 스펙 그대로다. 분량 약 4.4일과 권고(정확히 같은 것 먼저와 `check_naming.kinds`를 남기고, 큰 모델의 테스트는 쪽을 키운다. 5장) → 4장의 분량과 "덜 수 있는 것". 오류 행렬이 더해져 분량은 4장의 목표로 다시 셌다. 구현자가 정한 모양(3장) → 아래 "계획에서 정한 것" 15~19. 위험(7장) → 6장. 테스트의 틀(6.3절) → 단계마다의 테스트.

### 재사용할 코드

| 대상                                                                                                                                                                                                                                       | 위치                                                                          | 쓰는 곳                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `findModels`, `loadModel`, `validateModel`, `validateProject`, `createEditor`, `commandSchemas`, `writeChanges`, `listReservedFiles`, `rolenameNeeds`, `namingFor`, `checkNaming`, `exportDdl`, `ddlDialects`, `FileNotFoundError`, 타입들 | `@erdmaker/core`(공개 이름만. `packages/core/src/index.ts`)                   | 제품 코드 전부                                                                                                                                           |
| `createNodeFileSystem`                                                                                                                                                                                                                     | `@erdmaker/core/node`                                                         | `src/main.ts`만                                                                                                                                          |
| `McpServer`, `fromJsonSchema`, `CLIENT_INFO_META_KEY`, 타입 `CallToolResult`·`ToolAnnotations`                                                                                                                                             | `@modelcontextprotocol/server`(뿌리)                                          | 제품 코드                                                                                                                                                |
| `serveStdio`                                                                                                                                                                                                                               | `@modelcontextprotocol/server/stdio`                                          | `src/main.ts`만                                                                                                                                          |
| `Client`, `InMemoryTransport`(`createLinkedPair()`)                                                                                                                                                                                        | `@modelcontextprotocol/client`(뿌리)                                          | 테스트 도우미(`packages/mcp/testing/connect.ts`)                                                                                                         |
| `oneLine`, `describeError`, `MAX_MESSAGE`, `issueLine`·`ddlIssueLine`의 꼴, `folderProblem`의 꼴                                                                                                                                           | `packages/cli/src/main.ts` 96~161행, 237행                                    | **옮겨 적는다**(`src/text.ts`. `@erdmaker/cli`를 가져오지 않는다. FR-13의 1). `oneLine`과 `describeError`는 단계 2의 테스트가 CLI의 것과 견준다          |
| `joinPath`, `normalizePath`, `compareCodeUnits`                                                                                                                                                                                            | `packages/core/src/fs/path.ts`, `packages/core/src/compare.ts`(공개가 아니다) | 옮겨 적는다(`src/changeset/util.ts`. 변경안 모듈이 단계 1에서 먼저 쓰고, 그 밖의 모듈은 상대 경로로 가져온다). 단계 1의 테스트가 코어 소스의 것과 견준다 |
| `countModel`                                                                                                                                                                                                                               | `packages/core/src/project/validate.ts` 38행(공개가 아니다)                   | 같은 셈을 `src/counts.ts`에 다시 짠다(분석 3장). 단계 5의 테스트가 `validateProject`의 `counts`와 견준다                                                 |
| `exampleFiles`, `replaceOnce`, `EXAMPLE_DIR`                                                                                                                                                                                               | `packages/core/src/testing/example.ts`                                        | 테스트 도우미(상대 경로). 글만 받는다                                                                                                                    |
| `recordingFileSystem`, `accessError`                                                                                                                                                                                                       | `packages/core/src/testing/recording-fs.ts`                                   | 테스트. **둘째 인자 `inner`에 `@erdmaker/core`의 `createMemoryFileSystem`을 준다**(2장 5)                                                                |
| `syntheticDdl`, `SYNTHETIC_SEED`, `SYNTHETIC_TABLES`                                                                                                                                                                                       | `packages/core/src/testing/ddl-import/synthetic.ts`                           | 큰 모델(단계 6)                                                                                                                                          |
| `run`(자식 프로세스), `spawn`으로 stdout·stderr 읽기                                                                                                                                                                                       | `packages/cli/src/validate.test.ts` 30~67행, 380~419행                        | `bin.test.ts`의 꼴(베낀다)                                                                                                                               |
| 스키마를 원본과 견주는 방식                                                                                                                                                                                                                | `packages/core/src/command/schemas.test.ts`                                   | `schemas/schemas.test.ts`                                                                                                                                |
| 기준 DDL                                                                                                                                                                                                                                   | `packages/core/src/ddl/golden/shop.{postgresql,mysql}.sql`                    | `generate-ddl.test.ts`(읽기만)                                                                                                                           |

### 계획에서 정한 것

| #   | 항목                                      | 고른 것                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 이유                                                                                                                                                                                                        |
| --- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 모듈의 자리                               | `src/changeset/`(봉투, ID, 파일, 기록, 다시 실행, 모델 쓰기, 옮겨 적은 경로·정렬, 어댑터의 거부 기록), `src/schemas/`(공통 정의, 펼치기, 도구 스키마, Ajv 검사), `src/text.ts`(한 줄 규칙, 자르기, 목록, 문제 줄), `src/errors.ts`, `src/model.ts`(FR-02), `src/paging.ts`, `src/queue.ts`, `src/server.ts`, `src/instructions.ts`, `src/tools/{define,read,edit,apply,check}.ts`, `src/pending.ts`, `src/client-info.ts`, `src/random.ts`, `src/counts.ts`, `src/main.ts`, `src/bin.ts`, `src/index.ts`. 이름은 권고이고 달라지면 7장에 적는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 단계마다 리뷰할 덩어리가 따로 선다. `src/changeset/`은 결정 28의 경계라 폴더 안에서 닫힌다(F14 때 통째로 옮길 수 있다)                                                                                      |
| 2   | 테스트 도우미의 자리 (리뷰 1회차 1)       | **`packages/mcp/testing/`**(`src` 밖)에 둔다: `connect.ts`, `files.ts`, `fixtures.ts`, `fs.ts`(세는·막는·멈추는·이상한 나열을 돌려주는 어댑터), `direct.ts`, `large.ts`. **`packages/mcp/src/`에는 제품 코드와 `*.test.ts`만 있다.** FR-13의 1은 글자 그대로 `src`의 테스트가 아닌 모든 `.ts`에 건다. 설정: `tsconfig.json`은 그대로(`include: ["src"]`라 `testing/`을 짓지 않는다), `tsconfig.test.json`은 `"rootDir": "../.."`과 `"include": ["src", "testing"]`. ESLint와 Prettier는 루트 설정이 이미 `packages/mcp/testing/**`을 본다(무시 목록에 없다). Vitest의 유리 패턴(`packages/*/src/**/*.test.ts`)은 `testing/`을 테스트로 돌지 않는다. 고칠 설정은 `packages/mcp/tsconfig.test.json` 하나다                                                                                                                                                                                                                                                                                                                                                                                                                                | 스펙에 빌드 산출물 예외가 없다(리뷰 1회차 1). 도우미는 `@modelcontextprotocol/client`, `node:*`, 코어 소스를 가져온다                                                                                       |
| 3   | `bin`과 `main`                            | 단계 6에서 `package.json`의 `bin`, `src/bin.ts`, `src/main.ts`를 함께 더한다(단계 0에는 `bin`이 없다)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `bin`은 서버 객체(단계 3)가 있어야 돈다. 없는 파일을 가리키는 `bin`을 다섯 단계 동안 두지 않는다                                                                                                            |
| 4   | 도구의 등록                               | 단계 3에서 13개를 모두 등록한다(스키마, 설명, `annotations`). 처리기가 아직 없는 도구는 단계 4·5까지 `Error('not implemented')`를 던진다(그래서 `internal`). 이 임시 동작을 단언하는 테스트는 없다(7장 "임시 동작"의 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `tools/list`의 13개와 스키마 행(입력 검사는 처리기 앞이다)을 단계 3부터 본다                                                                                                                                |
| 5   | 테스트의 메모리 어댑터                    | 서버에 주는 어댑터는 언제나 `@erdmaker/core`의 `createMemoryFileSystem`으로 만든다. 코어 소스의 도우미(`exampleFileSystem`, `recordingFileSystem`의 기본 `inner`)가 만든 어댑터를 서버에 주지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 코어 소스와 빌드가 각각 `FileNotFoundError`를 가진다. 소스의 어댑터가 던진 것을 빌드의 `loadModel`·`writeChanges`가 `instanceof`로 알아보지 못한다(`model/load.ts` 143행, `command/write-changes.ts` 208행) |
| 6   | SDK의 이름 (확정)                         | 리뷰 1회차가 설치본으로 확인했다: 서버 뿌리가 `McpServer`, `fromJsonSchema`, `CLIENT_INFO_META_KEY`(`io.modelcontextprotocol/clientInfo`), `InMemoryTransport`, 타입 `CallToolResult`·`ToolAnnotations`·`Transport`를 내고, `serveStdio`는 `@modelcontextprotocol/server/stdio`, 클라이언트 뿌리가 `Client`와 `InMemoryTransport`를 낸다. 메모리 전송을 손으로 짜지 않는다. 새 의존성을 더하지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | FR-01이 의존성을 넷으로 정했다                                                                                                                                                                              |
| 7   | stderr                                    | 서버 코드(`src/main.ts` 밖)는 `console.error`로 한 줄을 쓴다(`oneLine`을 거친다). `console.log`는 어디에도 없다(`boundary.test.ts`가 본다)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `node:process`는 `bin`과 진입 모듈만 가져온다(FR-13의 1)                                                                                                                                                    |
| 8   | 기본 난수                                 | `src/random.ts`의 `randomHex6()`(`node:crypto`의 `randomBytes(3)`). `src/changeset/`은 `random`을 인자로만 받는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | FR-13의 1                                                                                                                                                                                                   |
| 9   | 모델을 쓰는 한 곳                         | `src/changeset/save.ts`의 `saveModel`이 `writeChanges`를 부르는 유일한 곳이다. `.writeText(`와 `.remove(`는 `src/changeset/store.ts`에만 있다(2장 24의 어댑터 감싸기도 그 파일에 둔다)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | FR-13의 2                                                                                                                                                                                                   |
| 10  | 경계 테스트의 시기                        | FR-13의 1·2(`boundary.test.ts`)를 단계 1에 쓰고 단계 6에서 "있어야 할 것이 있다"를 더해 닫는다. 제품 코드의 상대 경로는 `src/` 안을 가리켜야 한다(`../testing/`을 막는다). `src/changeset/`의 상대 경로는 그 폴더 안만이다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 뒤 단계의 코드가 처음부터 경계 안에서 자란다                                                                                                                                                                |
| 11  | 큰 모델의 테스트                          | **파일 하나(`large.test.ts`)**에 테스트 셋을 둔다(처음에는 세 파일이었고 6단계 리뷰로 합쳤다: 모델을 한 번만 만들고 CPU를 한 작업자만 쓴다). 모델은 `testing/large.ts`가 그 파일의 `beforeAll`에서 한 번 만든다. **`beforeAll`에 한도 120초를 따로 준다**(테스트의 한도는 훅을 덮지 않는다). 테스트마다 한도 60초. 시간은 재지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 한 파일이면 약 20초가 한 줄로 이어진다. 세 파일은 CPU를 나눠 쓰므로 벽시계의 이득은 어림이다(5장 "시간"). FR-14가 `*.perf.test.ts`를 더하지 말라고 했다                                                     |
| 12  | `*.perf.test.ts`                          | **더하지 않는다.** 이 기능의 어떤 테스트도 시간을 단언하지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | FR-14                                                                                                                                                                                                       |
| 13  | `pnpm test`에 더하는 시간 (목표)          | 겹치지 않은 기준 143초에 **+40초를 목표**로 한다(약속이 아니다). 단계 4·6에서 같은 설정(기본 작업자 수)으로 겹치지 않게 재어 7장에 적는다. 넘으면 겹치는 사례와 준비를 줄이고(조건과 쪽 크기는 그대로) 그래도 넘으면 알린다. 관문 한 번의 전체 시간(빌드, 테스트, 린트, 형식, 설치 확인)은 따로 적는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 분석 7장, 리뷰 1회차 8                                                                                                                                                                                      |
| 14  | 변경안을 나열하거나 버리는 도구           | **만들지 않는다.** 도구는 부록 A의 13개다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 스펙 3장 "하지 않는 것"                                                                                                                                                                                     |
| 15  | 값이 없는 키                              | 부록 B의 행(엔터티 행, `relationships[].name`, `search_model` 행의 `name`·`physicalName`·`entity`, `get_subject_area.subjectArea`의 `group`·`order`·`definition`)에서 값이 없으면 키를 뺀다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 부록 B 머리의 규칙(분석 3장)                                                                                                                                                                                |
| 16  | `search_model`                            | 단어는 `abbreviation`과 `englishName`이 둘 다 맞아도 `matched`에 `physicalName` 한 번. "통째로 같음"은 NFKC·소문자 뒤에 `id`·이름·물리 쪽 이름 가운데 하나가 `query`와 같은 것(정의는 넣지 않는다)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 분석 3장                                                                                                                                                                                                    |
| 17  | `pending`                                 | `id`: 사전 파일은 키 없음, 배치는 `subjectArea`(없으면 키 없음). `modified`는 항목 객체의 동일성 비교(`!==`. `writeChanges`와 같다)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 분석 3장                                                                                                                                                                                                    |
| 18  | `validate_model`의 `models[].dir`         | 연 폴더 자신은 `.`. `Issue.file`은 코어 그대로                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 부록 B.4의 예                                                                                                                                                                                               |
| 19  | `model-unreadable`(`model.yaml`이 사라짐) | `issues` 없이 `Cannot read the model at <폴더>: model.yaml is missing`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 부록 C.2                                                                                                                                                                                                    |
| 20  | 버전 고정                                 | `package.json`은 스펙대로 `^2.4.0`. 판은 잠금 파일이 고정하고 관문이 `@modelcontextprotocol/{server,client,core}`가 모두 `2.4.0`인지 본다(서버와 클라이언트가 SDK 코어를 정확히 `2.4.0`으로 요구한다. 리뷰 1회차)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 스펙 FR-01과 7장                                                                                                                                                                                            |
| 21  | 진입 모듈의 시험                          | `main(argv, deps?)`가 둘째 인자로 `{ stat, fileSystem, serve, writeError, exit }`를 받는다(기본은 실제의 것). `main.test.ts`가 가짜를 주어 다루기 어려운 시작의 실패(`stat`의 `EACCES`, `serve`가 던짐)와 공장의 쓰임(`createServer` 한 번, 공장을 두 번 불러도 상태가 하나)을 본다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 리뷰 1회차 4의 FR-01. 공장의 자리를 리뷰로만 보던 것을 테스트로 바꾼다                                                                                                                                      |
| 22  | 하한의 자리 (리뷰 1회차 5·8, 2회차 1)     | 파일마다의 하한, AC를 닫는 단계, **AC마다 셀 수 있는 파일**(1장 AC 표의 둘째 칸)을 관문 안의 표에 둔다(5장). 단계의 파일 수와 통과 수의 하한은 파일 표의 합으로 셈한다. AC의 수는 그 AC에 적힌 파일의 통과 테스트만이고, 이 기능의 다른 파일에 붙은 `AC-<nn>`은 실패다. 단계 6의 실제 수(거른 AC 수 포함)를 `docs/handoff/mcp-server-stage6-counts.json`에 적고 단계 7이 그보다 줄지 않는지 본다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 한 파일의 군더더기가 다른 파일의 빠진 테스트를 덮지 못한다. 코어의 테스트에도 `AC-07` 같은 이름이 있다(`packages/core/src/command/history.test.ts`)                                                         |
| 23  | Ajv의 `uniqueItems` (리뷰 1회차 7)        | 서버는 스펙대로 평범한 `Ajv2020`을 쓴다. 코어는 `uniqueItems` 대신 비공개 키워드(`erdmakerUniqueItems`, `erdmakerUniqueScalars`. 스칼라 `__proto__`와 큰 객체 배열을 위한 것)를 쓰지만 **알려진 구현의 차이로 두고** 옮기거나 가져오지 않는다. 펼친 도구 스키마에서 `uniqueItems`는 서버만의 필드 `search_model.kinds`와 `check_naming.kinds`에만 있다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 결정 3, 결정 30. 명령 필드에는 걸리는 자리가 없다                                                                                                                                                           |
| 24  | `io`와 `internal`의 가름 (리드가 정했다)  | FR-11대로 **`io`는 어댑터 호출 자신이 거부한 값뿐이고, 처리기 안의 그 밖의 예외는 모두 `internal`이다.** 어댑터가 이상한 값(예: `name`이 글이 아닌 나열 항목)을 **돌려주어** 코어가 `TypeError`를 던지면 어댑터는 거부하지 않았으므로 `internal`이다(`malformedList`에서 던지는 것은 `loadModel`과 `validateProject`이고, `findModels`와 `listReservedFiles`는 그대로 끝난다. 리뷰 2회차). 구현은 오류의 클래스나 `code`만으로 가르지 않고 **거부가 어디서 왔는지**로 가른다: `createServer`가 받은 어댑터를 한 번 감싸(`src/changeset/store.ts`의 `guardAdapter(fs)`. 네 메서드를 그대로 넘기되 거부한 값을 그대로 다시 던지며, 호출 하나 동안 그 값들의 정체를 기록한다. 거부한 값을 바꾸지 않으므로 코어의 `FileNotFoundError` 판단은 그대로다), 잡은 값이나 그 `cause` 사슬의 값이 이번 호출에서 기록된 거부이면 `io`(문구는 잡은 값의 것), 아니면 `internal`이다. 모델 고르기의 `model-unreadable`(사라진 `model.yaml`)처럼 스펙이 따로 정한 경우는 이 가름 앞이다. 코어가 어댑터의 거부를 자기 오류로 바꿔 던지면서 `cause`를 남기지 않아 출처를 알 수 없으면(예: `writeChanges`의 `Cannot save: …`) 멈추고 묻는다(구현자 규칙 8) | FR-11과 부록 C.1. 리드의 판정(2026-12-01). 행렬의 `internal` 열세 행(1장)이 이 가름을 본다                                                                                                                  |

### 제약

- **코어를 고치지 않는다**(결정 30). 필요한 것이 공개되지 않았으면 옮겨 적고 테스트로 묶는다(위 표의 `src/changeset/util.ts`, `src/text.ts`, `src/counts.ts`).
- **기대값은 스펙에서 온다.** 테스트의 기대 글자(문구, 수, D.6의 글, 부록 B의 예)는 스펙과 부록에서 옮겨 적는다. 제품 코드의 출력을 붙여 넣지 않는다. 기준 DDL의 바이트는 저장소의 파일을 읽어 견준다. 예외는 Ajv 자신의 문구(스펙이 꼴만 정한 것)와 `internal` 행의 코어 예외 문구이고, 그때는 받은 문구를 7장에 적는다.
- **테스트를 먼저 쓴다.** 단계마다 테스트를 쓰고 구현 전에 실패를 본다. 쓰자마자 통과하는 것은 "깨뜨려 확인할 것"으로 실패를 본다. **변이마다 실패해야 할 테스트 파일을 적었다.** 적은 파일이 실패하지 않으면 테스트를 고친다(변이를 바꾸지 않는다).
- **단계의 테스트는 그 단계까지 있는 것만 단언한다.** 뒤 단계가 바꿀 임시 동작(7장 "임시 동작")을 단언하지 않는다.
- **문구는 전체를 견준다**(`toBe`, `toEqual`). 부분 일치는 AC-22의 앞말과 stderr의 `Unexpected error in <도구>: ` 뒤에만 쓴다.
- 시각과 난수는 테스트마다 `now: () => new Date('2026-12-01T09:30:12Z')`, `random: () => '3f9a1c'`로 고정한다(부록 D). 같은 초에 변경안을 둘 만들어야 하면 `random`을 차례로 다른 값을 주는 함수로 준다.
- 예제 폴더(`format/v0/examples/shop`)에는 쓰지 않는다. 실제 폴더가 필요한 테스트(`bin.test.ts`)는 임시 폴더에 복사하고, 실패해도 자식 프로세스를 `afterEach`에서 죽인다.
- 정렬은 코드 단위 순(`compareCodeUnits`)뿐이다. 어댑터의 `list` 순서에 기대지 않는다.

### 리뷰 방식

F06·F07과 같다: 단계 N의 리뷰는 단계 N+1의 구현과 함께 한다. 리드가 `git worktree add <폴더> <단계 N의 커밋>`으로 뗀 폴더에서, 리뷰어가 `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm exec vitest run --project unit packages/mcp`, `pnpm lint`를 돌린다. 리뷰어는 스펙만 보고 기대값을 먼저 적고, 자기가 고른 변이를 넣어 테스트가 잡는지 본다. 지적은 "Address the phase N review" 커밋으로 단계 N+1의 커밋과 따로 넣는다.

- 뗀 폴더에는 `docs/handoff/`가 없다(올리지 않는 폴더). 관문 스크립트는 주 작업 폴더에서만 돈다.
- 리뷰어의 전체 테스트와 구현자의 관문을 같은 때 돌리지 않는다(시간을 잴 때 겹치면 안 된다).
- 독립 리뷰 대상: 단계 1(봉투 검사의 차례와 문구, 기록의 두 규칙), 단계 2(스키마 동기화. 리뷰어가 `commandSchemas`를 따로 펼쳐 견준다), 단계 4(최종 묶음과 단계별 ID, `commands.test.ts`의 기대값을 FR-06에서 따로 적어 견준다).

## 3. 영향 분석 (Dry-Run)

### 전체 위험도: 중간

새 코드가 대부분이고 `packages/mcp` 밖의 제품 코드는 바뀌지 않는다. 중간인 까닭: 새 실행 의존성 둘(`@modelcontextprotocol/server`, `ajv`의 직접 의존)과 잠금 파일의 변경, SDK v2가 빠르게 바뀐다는 것(분석 7장), 사람이 Claude Code로 한 번 해 보는 AC-15가 마지막에 있다는 것이다. DB 변경, 인증 변경, API 제거는 없다.

### 만드는 파일 (`packages/mcp/` 아래)

| 파일                                                                                                                                                                                     | 위험 | 단계 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---- |
| `testing/connect.ts`, `src/package.test.ts`, `src/sdk.test.ts`                                                                                                                           | 낮음 | 0    |
| `src/changeset/{types,util,ids,paths,envelope,store,record,run,save,index}.ts`, `testing/{files,fs}.ts`, `src/changeset/{envelope,ids,store,record,run}.test.ts`, `src/boundary.test.ts` | 낮음 | 1    |
| `src/text.ts`, `src/errors.ts`, `src/schemas/{common,expand,tools,check}.ts`, `src/schemas/{schemas,check}.test.ts`, `src/errors.test.ts`                                                | 낮음 | 2    |
| `src/{server,queue,instructions,model,paging}.ts`, `src/tools/{define,read}.ts`, `testing/fixtures.ts`, `src/{server,model,read,matrix-read}.test.ts`                                    | 중간 | 3    |
| `src/tools/{edit,apply}.ts`, `src/{pending,client-info,random}.ts`, `src/{edit,commands,c3,apply,auto-apply,state,record-flow,limits,matrix-edit}.test.ts`                               | 중간 | 4    |
| `src/tools/check.ts`, `src/counts.ts`, `src/{validate-model,check-naming,generate-ddl,stale-all,matrix-check}.test.ts`                                                                   | 낮음 | 5    |
| `src/main.ts`, `src/bin.ts`, `testing/{direct,large}.ts`, `src/{bin,main,scenario,same-result,large}.test.ts`                                                | 중간 | 6    |

### 고치는 파일

| 파일                                                                                                          | 위험 | 내용                                                                                            | 단계             |
| ------------------------------------------------------------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------- | ---------------- |
| `packages/mcp/package.json`                                                                                   | 중간 | 의존성 셋과 devDependency 하나(단계 0), `bin`(단계 6)                                           | 0, 6             |
| `pnpm-lock.yaml`                                                                                              | 중간 | SDK 셋(`server`, `core`, `client`)과 그 열, `zod`. `pnpm --filter @erdmaker/mcp add`로만 바꾼다 | 0(이 단계에서만) |
| `packages/mcp/tsconfig.test.json`                                                                             | 낮음 | `"rootDir": "../.."`, `"include": ["src", "testing"]`                                           | 0                |
| `packages/mcp/src/index.ts`                                                                                   | 낮음 | 지금 0바이트. `createServer`와 타입을 낸다                                                      | 3                |
| `CLAUDE.md`, `docs/planning.md`, `docs/format-v0.md`, `docs/stage1-backlog.md`, `docs/specs/core-commands.md` | 낮음 | FR-15                                                                                           | 7                |
| `docs/plans/mcp-server.md`                                                                                    | 낮음 | 체크박스와 7장. 단계마다의 커밋에 넣는다                                                        | 전부             |
| `docs/decisions/mcp-server.md`                                                                                | 낮음 | AC-15의 기록(리드가 쓴다)                                                                       | 7(리드)          |

`packages/mcp/tsconfig.json`, `vitest.config.ts`, `vitest.db.config.ts`, `eslint.config.js`, `.prettierignore`, 루트 `package.json`, `.github/workflows/ci.yml`, `packages/core/`, `packages/cli/`, `packages/web/`, `format/`는 바뀌지 않는다(관문이 본다).

### 지우는 파일

없다.

### 파괴적 작업

없다. 서버가 쓰는 것은 사용자의 모델 폴더(`.erdmaker/`와, 적용할 때 `writeChanges`가 고르는 모델 파일)이고 그 규칙은 스펙이 정했다. 테스트는 메모리 어댑터와 임시 폴더에만 쓴다.

### 되돌리기

브랜치를 지우지 않는다(스펙, 분석, 계획, 결정 기록이 여기 있다). 커밋 전에는 `git restore --staged --worktree -- <경로>`와 새 파일을 경로로 하나씩 지운다. 커밋 뒤에는 구현 커밋을 뒤에서부터 `git revert`한다. 단계 0을 되돌리면 `pnpm-lock.yaml`과 `packages/mcp/package.json`이 기준으로 돌아가므로 `pnpm install --frozen-lockfile`을 다시 돌린다. 단계 1~6은 `packages/mcp` 안만 바꾸므로 되돌려도 F02~F07의 동작과 테스트는 그대로다. 단계 7은 문서만이다. DB 마이그레이션은 없다.

## 4. 구현 순서

모든 단계는 5장의 관문(`bash docs/handoff/mcp-server-gate.sh <단계>`)을 통과하고 **커밋 하나**로 끝난다. 단계의 "관문" 줄은 그 스크립트가 보는 것 가운데 그 단계에 새로 걸리는 것이다. 분량과 시간은 **목표**다(리뷰 1회차 8). 분석의 4.4일에 오류 행렬(약 0.4일), 독립 기대값과 이름 붙은 사례(약 0.3일), 진입 모듈의 시험(약 0.1일)을 더해 약 5.2일이고, 리뷰 대응과 관문 실행은 따로다(관문 한 번이 빌드·테스트·린트로 약 5분, 단계마다 두세 번). 넘길 것 같으면 범위나 조건을 줄이지 말고 알린다. 줄여야 하면 이 장 끝의 "덜 수 있는 것"에서 리드가 고른다.

| 단계 | 내용                                                          | 분량(일, 목표) | 새 테스트 파일·통과 하한(5장 표의 합) | `pnpm test`에 더하는 시간(목표) |
| ---- | ------------------------------------------------------------- | -------------- | ------------------------------------- | ------------------------------- |
| 준비 | 기준선 확인(리드. 끝났다)                                     | —              | —                                     | —                               |
| 0    | 패키지, 의존성, 배선, SDK 확인                                | 0.25           | 2 · 11                                | 약 1초                          |
| 1    | 변경안 모듈                                                   | 0.6            | 6 · 77                                | 약 2초                          |
| 2    | 스키마, 입력 검사, 오류의 모양                                | 0.45           | 3 · 45                                | 약 2초                          |
| 3    | 서버 객체, 모델 고르기와 보기, 읽기 다섯, 읽기의 오류 행렬    | 0.9            | 4 · 126                               | 약 4초                          |
| 4    | 편집 넷, `apply_changeset`, 자동 적용, 상태, 편집의 오류 행렬 | 1.3            | 9 · 199                               | 약 8초                          |
| 5    | 검증과 생성 셋, 다시 실행의 거부, 그 오류 행렬                | 0.55           | 5 · 90                                | 약 4초                          |
| 6    | `bin`·`main`, stdio, 시나리오, 같은 결과, 큰 모델             | 0.85           | 7 · 57                                | 약 15초(벽시계, 어림)           |
| 7    | 문서, AC-15(리드), 마무리                                     | 0.3            | 0                                     | 0                               |
| 합   |                                                               | 약 5.2         | 36 · 605                              | 약 36초 → 약 179초              |

### 준비: 기준선 확인 (리드. 끝났다)

- [x] P.1 5장의 스크립트를 `docs/handoff/mcp-server-gate.sh`에 저장하고 `pre`를 돌렸다: 166파일, 5,539 통과, 3 건너뜀, 143초. **이 판의 스크립트는 리뷰 1·2회차로 바뀌었으므로 리드가 단계 0 전에 `pre`를 한 번 더 돌린다.**
- [x] P.2 `spikes/`의 해시 파일을 관문의 꼴로 다시 만들었다(866줄, 심볼릭 링크 줄 5).
- [x] P.3 `docs/handoff/mcp-server-prior-tests.list`는 코어의 161개(`.test.ts` 157, `.dbtest.ts` 4)이고 `git diff --stat 5c2d9d1 77effa4 -- packages format`이 비어 있다.
- [ ] P.4 바뀐 스크립트로 `pre`를 다시 돌리고, 헛돌지 않음을 본다(하나씩 넣고 0이 아닌지 본 뒤 되돌린다): `packages/core/src/`에 빈 새 파일, 목록의 테스트 파일 하나에 한 줄, `docs/specs/mcp-server.md`에 한 줄, `packages/mcp/src/x.ts`에 `'/home/x'`, 계획 밖의 문서(`docs/planning.md` 말고 예: `README.md`) 한 줄을 **커밋한 것**. AC 셈의 자기 시험은 스크립트가 돌 때마다 먼저 돈다. 결과를 7장에 적는다.

### 단계 0: 패키지, 의존성, 배선

**목표**: `packages/mcp`가 의존성 넷을 가지고 빌드·타입 검사·테스트에 들어가며, SDK의 쓸 이름이 2장 6대로 풀린다. · **위험**: 중간 · **분량**: 0.25일 · **요구사항**: FR-01(패키지와 의존성), 스펙 7장의 첫 줄 · **AC**: 없다

- [x] 0.1 **의존성**: `pnpm --filter @erdmaker/mcp add @modelcontextprotocol/server@^2.4.0 ajv@^8.20.0`, `pnpm --filter @erdmaker/mcp add -D @modelcontextprotocol/client@^2.4.0`. `package.json`의 의존성이 FR-01의 넷 그대로인지 본다. 잠금 파일에 든 `@modelcontextprotocol/{server,client,core}`가 모두 `2.4.0`이고 `zod`가 `4.6.7`인지 본다. 다르면 멈추고 알린다(라이선스를 다시 본다). 이어서 `pnpm install --frozen-lockfile --offline`이 이 컴퓨터에서 도는지 본다(6장 "남은 확인"). 루트 `package.json`은 고치지 않는다.
- [x] 0.2 **배선**: `tsconfig.test.json`에 `"rootDir": "../.."`, `"include": ["src", "testing"]`. `tsconfig.json`은 그대로. `src/index.ts`는 그대로(0바이트).
- [x] 0.3 **도우미**: `packages/mcp/testing/connect.ts`(권고 서명):

  ```ts
  export interface Called {
    isError: boolean;
    structuredContent: unknown;
    texts: string[];
  }
  export interface Connected {
    client: Client;
    call(name: string, args?: unknown): Promise<Called>;
    close(): Promise<void>;
  }
  export function connect(
    server: McpServer,
    info?: { name: string; version: string },
  ): Promise<Connected>; // InMemoryTransport.createLinkedPair()
  ```

  기본 클라이언트 정보는 `{ name: 'claude-code', version: '2.1.333' }`(부록 D.6의 바이트가 그 값이다).

- [x] 0.4 **테스트**: `src/package.test.ts` "패키지"(4개 이상): `package.json`의 의존성이 넷 그대로(키의 집합과 범위), `private: true`, `license: 'Apache-2.0'`, `type: 'module'`, `bin`이 아직 없음(**임시. 7장 "임시 동작"의 2**. 단계 6에서 `{ 'erdmaker-mcp': 'dist/bin.js' }`로 바꾼다), `ajv/dist/2020.js`의 `Ajv2020`을 `{ allErrors: true, strict: false }`로 만들어 `commandSchemas` 하나를 공통 스키마와 함께 컴파일할 때 `console.*`가 불리지 않음.
- [x] 0.5 **테스트**: `src/sdk.test.ts` "SDK 2.4.0"(7개 이상): `fromJsonSchema(스키마, 모두 받는 검사기)`로 등록한 도구에서 (1) `tools/list`가 스키마를 그대로 냄 (2) 처리기가 `{ name: 3, zz: 1 }`을 그대로 받음 (3) `arguments` 없이 부르면 `{}` (4) `structuredContent`와 `isError: true`를 함께 (5) `capabilities: { tools: { listChanged: false } }`가 `false`로 보임 (6) 모르는 도구는 `-32602` (7) `server.server.getClientVersion()`이 클라이언트의 `{ name, version }`.
- [x] 0.6 **깨뜨려 확인할 것**: (1) 검사기를 주지 않음 → `sdk.test.ts`의 (2)가 실패 (2) `listChanged: false`를 뺌 → `sdk.test.ts`의 (5)가 실패.
- [x] 0.7 **검증**: `bash docs/handoff/mcp-server-gate.sh 0`. 커밋(`Set up the MCP package and its dependencies`). 스테이징: `git add packages/mcp/package.json packages/mcp/tsconfig.test.json packages/mcp/testing/connect.ts packages/mcp/src/package.test.ts packages/mcp/src/sdk.test.ts pnpm-lock.yaml docs/plans/mcp-server.md`.

**관문**: 새 파일 둘의 하한(5장 표), 잠금 파일의 SDK 판, `package.json`. 단계 1부터 `pnpm-lock.yaml`은 이 커밋 뒤로 바뀌지 않는다.

### 단계 1: 변경안 모듈

**목표**: `src/changeset/`이 봉투를 읽고 검사하고 쓰며, 변경안 ID를 고르고, `.gitignore`를 두고, 명령 목록을 다시 실행해 기록을 만들고 확인하며, 모델을 쓰는 유일한 함수를 가진다. `@erdmaker/core`와 이 폴더 안의 상대 경로만 가져온다. · **위험**: 중간 · **분량**: 0.6일 · **요구사항**: FR-03(전부), FR-04(실행, 기록 두 가지와 확인, 낡은 변경안의 판정), FR-12(쓰는 경로), FR-13의 1·2 · **AC**: 없다(AC-03, AC-14, AC-18, AC-21, AC-23을 먼저) · **독립 리뷰 대상**

공개 함수(권고. `src/changeset/index.ts`가 모두 낸다):

```ts
// types.ts
export interface GeneratedAttribute {
  entity: string;
  attribute: string;
  relationship: string;
  parentAttribute: string;
}
export interface GeneratedKey {
  entity: string;
  key: string;
  kind: string;
}
export interface ChangesetAuthor {
  tool?: string;
  toolVersion?: string;
  client?: string;
  clientVersion?: string;
}
export interface Changeset {
  version: 1;
  model: string;
  title?: string;
  description?: string;
  createdAt: string;
  updatedAt?: string;
  author?: ChangesetAuthor;
  commands: Record<string, unknown>[];
  generated?: GeneratedAttribute[];
  generatedKeys?: GeneratedKey[];
  ext?: Record<string, unknown>;
}
// util.ts (코어의 비공개 함수를 옮겨 적은 것. 이 폴더가 F14 때 통째로 옮겨질 수 있게 폴더 안에 둔다)
export function joinPath(...parts: string[]): string; // packages/core/src/fs/path.ts와 같은 규칙
export function compareCodeUnits(a: string, b: string): number; // packages/core/src/compare.ts와 같다
// ids.ts
export const CHANGESET_ID: RegExp; // /^[a-z0-9][a-z0-9_-]{0,62}$/
export function isChangesetId(id: string): boolean;
export function formatTimestamp(date: Date): string; // '2026-12-01T09:30:12Z'
export function changesetIdPrefix(date: Date): string; // '20261201t093012z-'
// paths.ts
export function changesetPath(modelDir: string, id: string): string; // <모델>/.erdmaker/changesets/<id>.json
export function gitignorePath(modelDir: string): string;
// envelope.ts
export type Parsed =
  { ok: true; changeset: Changeset } | { ok: false; message: string };
export function parseChangeset(
  text: string,
  id: string,
  modelId: string,
): Parsed;
export function serializeChangeset(changeset: Changeset): string;
// store.ts (.writeText와 .remove는 여기에만)
export function listChangesetIds(
  fs: FileSystemAdapter,
  modelDir: string,
): Promise<string[]>;
export function readChangesetText(
  fs: FileSystemAdapter,
  modelDir: string,
  id: string,
): Promise<string | undefined>;
export class ChangesetIdError extends Error {} // 'Cannot choose a changeset id: 5 names were taken'
export function chooseChangesetId(
  fs: FileSystemAdapter,
  modelDir: string,
  date: Date,
  random: () => string,
): Promise<string>;
export function writeChangeset(
  fs: FileSystemAdapter,
  modelDir: string,
  id: string,
  changeset: Changeset,
): Promise<void>;
export function removeChangeset(
  fs: FileSystemAdapter,
  modelDir: string,
  id: string,
): Promise<void>;
// record.ts
export function recordGenerated(
  before: ReadonlyModel,
  after: ReadonlyModel,
): GeneratedAttribute[];
export function recordGeneratedKeys(
  before: ReadonlyModel,
  after: ReadonlyModel,
  commands: readonly Record<string, unknown>[],
): GeneratedKey[];
export type RecordCheck =
  | { ok: true }
  | {
      ok: false;
      message: string;
      generated?: GeneratedAttribute;
      generatedKey?: GeneratedKey;
    };
export function checkRecord(
  id: string,
  record: Pick<Changeset, 'generated' | 'generatedKeys'>,
  before: ReadonlyModel,
  after: ReadonlyModel,
): RecordCheck;
// run.ts
export function runBatch(
  model: ReadonlyModel,
  commands: readonly unknown[],
  reservedFiles: readonly string[],
): CommandResult;
export type Replay =
  | {
      ok: true;
      model: ReadonlyModel;
      issues: readonly Issue[];
      ids: (string | null)[];
    }
  | { ok: false; rejected: Extract<CommandResult, { ok: false }> }
  | { ok: false; stale: Extract<RecordCheck, { ok: false }> };
export function replayChangeset(
  model: ReadonlyModel,
  id: string,
  changeset: Changeset,
  reservedFiles: readonly string[],
): Replay;
// save.ts (writeChanges는 여기에만)
export function saveModel(
  fs: FileSystemAdapter,
  before: ReadonlyModel,
  after: ReadonlyModel,
): Promise<{ written: string[]; removed: string[] }>;
```

- [x] 1.1 **도우미**: `packages/mcp/testing/files.ts`: `exampleCopy(prefix?)`(코어 소스의 `exampleFiles()`에 경로 앞을 붙인다), `memoryFs(files)`(**`@erdmaker/core`의** `createMemoryFileSystem`), `D6_TEXT`(부록 D.6의 글 그대로. 1,484바이트), `withFile`, `withoutFile`. `packages/mcp/testing/fs.ts`: `countingFs(inner)`(호출을 센다), `forbiddenFs(inner)`(세고, `readText`·`list`가 불리면 던진다), `reversedFs(inner)`(나열을 거꾸로). 안쪽은 언제나 빌드한 코어의 어댑터다.
- [x] 1.2 **테스트**: `src/changeset/envelope.test.ts` "변경안 봉투"(25개 이상): 부록 C.2의 `changeset-invalid` 줄마다 문구 전체와 FR-03의 (1)~(5)의 차례(JSON이 아님, 객체가 아님(배열·`null`·글), `version`이 없음(`none`)·`2`·`"1"`, 표에 없는 키가 빠진 필수 키보다 먼저이고 파일의 키 순서로 첫 것, 빠진 필수 키는 표의 순서, 종류가 다른 키의 세 문구, `author` 안의 표에 없는 키와 `author.<키> must be a string`, `generated`·`generatedKeys`의 항목 문구와 그것이 표의 다른 키를 다 본 뒤라는 것, `model`이 다른 것이 맨 마지막). 지나는 것: `commands: []`, 시각의 꼴이 아닌 `createdAt`, `generated`가 없는 파일. **쓰기**: 부록 D.6의 값을 쓰면 `D6_TEXT`와 바이트까지 같음, 키가 표의 순서, 없는 선택 키를 쓰지 않음, `generated`·`generatedKeys`는 빈 배열이라도 씀, 명령의 키 순서 그대로, `ext`가 그대로.
- [x] 1.3 **테스트**: `src/changeset/ids.test.ts` "변경안 ID"(8개 이상): `20261201t093012z-`와 `formatTimestamp`, 0 채움, 패턴이 받는 것과 받지 않는 것(`Fix`, `-a`, 64자, 빈 글), 겹치면 난수를 다시 받고 다섯 번이면 `ChangesetIdError`(문구 전체).
- [x] 1.4 **테스트**: `src/changeset/store.test.ts` "변경안 파일"(12개 이상): `listChangesetIds`가 이름 규칙에 맞는 `.json`만(하위 폴더, `X.json`, `a.txt`, `.json` 빼기), `reversedFs`에서도 코드 단위 순, 폴더가 없으면 빈 목록. `writeChangeset`이 `.gitignore`가 없을 때만 `*\n`(쓰는 차례가 `.gitignore` 먼저), 있던 것은 바이트까지 그대로(AC-14의 앞. AC 번호는 달지 않는다). `readChangesetText`는 없으면 `undefined`, 다른 실패는 그대로 던짐. 경로(`shop/.erdmaker/changesets/<id>.json`, `.erdmaker/changesets/<id>.json`). **동기화**: `util.ts`의 `joinPath`와 `compareCodeUnits`가 코어 소스의 것과 같은 답(`..`, 빈 조각, `.`, 앞의 `/`, 서로게이트 쌍과 BMP 글자).
- [x] 1.5 **테스트**: `src/changeset/record.test.ts` "기록"(18개 이상. 코어 명령만으로 모델을 만들어 견준다. 스펙 2장의 사례): `generated`(부록 D의 묶음 → 하나, `region` 식별 관계 → 손자 포함 둘, PK에 속성을 더하는 `key.update` → `order_item.ord_div`, 롤네임 속성, 코드 단위 순), `generatedKeys`(PK 없는 자식의 식별 관계 → 하나, `id`를 적은 `key.create` → 없음, `id` 없는 `key.create` → 적힘, 같은 묶음에서 관계를 지우면 없음, `relationship.update`로 `identifying` → 적힘), `checkRecord`(그대로면 통과, AC-18의 사본 → `generated`의 문구 전체와 항목, AC-23의 사본 → `generatedKey`의 문구 전체, 둘 다면 `generated` 먼저, 더 있는 출처·키는 통과, 기록이 없으면 확인하지 않음, 같은 `id`의 엔터티가 둘이면 하나라도 맞으면 통과). AC 번호는 달지 않는다.
- [x] 1.6 **테스트**: `src/changeset/run.test.ts` "다시 실행"(8개 이상): 빈 `commands` → 코어의 `invalid-command`(`index` 없음), `order`를 지운 사본 → `not-found`(`commands[4]: …`, `index: 4`), 성공하면 `ids`와 결과 모델, 기록 확인의 실패는 `stale`, `entity.update` 하나는 두 번 다 성공, 준 `reservedFiles`가 편집기에 넘어감. `saveModel`이 `writeChanges`의 답을 그대로.
- [x] 1.7 **테스트**: `src/boundary.test.ts` "AC-03 코어만 부르는 것: 가져오기와 쓰는 길"(6개 이상. FR-13의 1·2 글자 그대로): `packages/mcp/src` 아래의 `*.test.ts`가 아닌 **모든** `.ts`의 `import`·`export … from`·`import(…)` 지정자가 허용 목록 안(파일마다의 예외: `@modelcontextprotocol/server/stdio`, `@erdmaker/core/node`, `node:fs/promises`, `node:path`, `node:process`는 `src/bin.ts`와 `src/main.ts`만, `node:crypto`는 `src/random.ts`만, `ajv/dist/2020.js`는 `src/schemas/check.ts`만), 상대 경로는 `src/` 안(그리고 `src/changeset/`은 그 폴더 안)을 가리킴, `packages/mcp/src/testing/`이라는 폴더가 없음, `.writeText(`·`.remove(`는 `src/changeset/store.ts`에만, `writeChanges(`는 `src/changeset/save.ts`에만, `slugify`·`serializeModel`·`writeModel`·`importDdl`·`'yaml'`·`console.log`·`node:child_process`는 어디에도 없음. 판정기 자체의 시험(허용되지 않은 지정자를 담은 글이 걸린다).
- [x] 1.8 **구현**: 위의 파일들. `parseChangeset`은 FR-03의 (1)~(5)를 그대로 옮긴다. 기록은 두 모델과 명령 목록을 읽을 뿐이다(FR-04).
- [x] 1.9 **깨뜨려 확인할 것**(괄호 안이 실패해야 할 파일): (1) 표에 없는 키를 빠진 키 뒤에 봄(`envelope`) (2) `generated`의 항목을 표의 키 사이에서 봄(`envelope`) (3) `.gitignore`를 언제나 씀(`store`) (4) 목록을 정렬하지 않음(`store`) (5) `generatedKeys`의 (가)를 "그 엔터티에만"으로(`record`) (6) 더 있는 출처도 걸음(`record`) (7) 빈 `generated`를 쓰지 않음(`envelope`) (8) `src/changeset/`에서 `../text.js`를 가져옴(`boundary`) (9) 제품 코드에서 `../testing/files.js`를 가져옴(`boundary`).
- [x] 1.10 **검증**: `bash docs/handoff/mcp-server-gate.sh 1`. 커밋(`Add the changeset module`). 스테이징: `src/changeset/`의 새 파일들, `packages/mcp/testing/files.ts`, `packages/mcp/testing/fs.ts`, `packages/mcp/src/boundary.test.ts`, `docs/plans/mcp-server.md`를 경로로 하나씩.

**관문**: 새 파일 여섯의 하한(5장 표).
**위험**: 기록의 규칙이 코어의 이주와 키 만들기의 결과를 읽는다. 코어의 결과가 스펙 2장의 말과 다르면 구현자 규칙 3이다.

### 단계 2: 스키마, 입력 검사, 오류의 모양

**목표**: 도구 13개의 입력 스키마가 `commandSchemas`에서 실행 중에 만들어지고 `$ref`가 모두 펼쳐지며, Ajv 검사가 `invalid-input`의 문구를 내고, 도구 오류와 성공의 결과를 한 곳에서 만든다. · **위험**: 중간 · **분량**: 0.45일 · **요구사항**: 결정 2·3, FR-01(스키마), FR-10(결과의 모양), FR-11(필드, 글, 입력 검사), FR-13의 4, 부록 A, C.2의 입력 문구 · **AC**: 없다(AC-03의 4, AC-04, AC-05를 먼저) · **독립 리뷰 대상**

공개 함수(권고):

```ts
// src/text.ts
export function oneLine(text: string): string; // CLI의 것과 같은 규칙
export const MAX_MESSAGE = 500;
export function describeError(error: unknown): string; // 500 코드 포인트와 '…'
export function listText(items: readonly string[]): string; // 10개까지 ', '로, 더 있으면 ', …'
export function issueLine(issue: Issue): string; // <file>[:<line>:<column>]: [warning: ]<message> [<rule>]
export function ddlIssueLine(issue: DdlIssue): string; // 같은 꼴, [<code>]
// src/schemas/common.ts
export const COMMON_DEFS: Readonly<
  Record<
    | 'id'
    | 'scope'
    | 'dbms'
    | 'dataType'
    | 'physicalTypes'
    | 'validValues'
    | 'defaultValue'
    | 'ext',
    object
  >
>;
// src/schemas/expand.ts
export function expandRefs(schema: unknown): unknown; // 'urn:erdmaker:format:0.1:common#/$defs/<이름>'과 '#/$defs/<이름>'
// src/schemas/tools.ts
export type ToolName = 'list_entities' | 'get_entity' | /* … */ 'generate_ddl';
export const TOOL_NAMES: readonly ToolName[]; // 부록 A의 13개
export function toolInputSchemas(): Readonly<Record<ToolName, object>>; // 한 번 만들고 얼린다
// src/schemas/check.ts (ajv/dist/2020.js는 여기에만)
export function checkInput(tool: ToolName, input: unknown): string | undefined;
// src/errors.ts
export type ErrorCode =
  | RejectionCode
  | 'invalid-input'
  | 'no-model'
  | 'model-required'
  | 'model-not-found'
  | 'model-unreadable'
  | 'model-invalid'
  | 'changeset-not-found'
  | 'changeset-invalid'
  | 'changeset-stale'
  | 'export-failed'
  | 'io';
export interface ToolErrorBody {
  code: ErrorCode;
  message: string;
  issues?: readonly (Issue | DdlIssue)[];
  issueTotal?: number;
  index?: number;
  command?: unknown;
  changeset?: string;
  stale?: true;
  generated?: GeneratedAttribute;
  generatedKey?: GeneratedKey;
  rolenameNeeds?: readonly RolenameNeed[];
  models?: string[];
  changesets?: string[];
}
export class ToolFailure extends Error {
  readonly body: ToolErrorBody;
}
export function errorResult(body: ToolErrorBody): CallToolResult; // issues 100개로 자르고 issueTotal, 글은 errorText
export function errorText(body: ToolErrorBody): string;
export function successResult(value: Record<string, unknown>): CallToolResult;
export function ddlResult(
  value: Record<string, unknown> & { text: string },
): CallToolResult; // content 둘
```

- [x] 2.1 **테스트**: `src/schemas/schemas.test.ts` "AC-03 코어만 부르는 것: 스키마 동기화"(15개 이상. FR-13의 4 그대로): 편집 셋의 입력 스키마에서 봉투 필드와 덧필드를 `properties`에서 빼고, `commandSchemas`의 항목을 펼친 뒤 `type`을 뺀 것과 **통째로 깊이 같다**(`description`은 어느 깊이에서든 양쪽에서 뺀다). `create_entity`의 `attributes.items`는 `attribute.create`에서 `type`·`entity`·`before`를 뺀 것과 같다(도구 쪽에서 `primaryKey`를 뺀다). 견주는 쪽의 펼치기는 테스트 안에서 따로 짠 것이다. `COMMON_DEFS`가 `format/v0/schema/common.schema.json`의 `$defs`와 키의 집합까지 깊이 같다. 13개 어디에도 `$ref`·`$defs`가 없다. 13개의 이름, 맨 위의 `type: 'object'`·`additionalProperties: false`, 부록 A.1·A.3·A.4의 필드와 한도, 편집 넷에만 `newChangeset`·`title`·`description`.
- [x] 2.2 **테스트**: `src/schemas/check.test.ts` "입력 검사"(12개 이상): 부록 C.3의 `invalid-input` 셋의 문구 전체. 조건 키워드 넷(다대다의 `cardinality.parent`, `child: 'exactly'`에 `count`가 없음, `default: [1]`, `domain`과 `dataType`을 함께)은 같은 입력을 코어의 `execute`에 준 `invalid-command`의 문구에서 `commands[0]: ` 없이 같다(테스트가 코어를 불러 견준다). **겹친 `kinds`**: `search_model { query: 'x', kinds: ['entity', 'entity'] }`와 `check_naming { kinds: ['term', 'term'] }` → `/kinds must NOT have duplicate items (items ## 1 and 0 are identical)`(Ajv 8의 문구 틀에서 옮긴 기대값. 2장 23. 다르면 Ajv가 실제로 낸 문구인지 본 뒤 고치고 7장에 적는다). **글 한도는 스키마가 보지 않는다**: 행렬의 `hugeText` 세 입력(1,000,001자 `note`·`note`·`definition`)이 `checkInput`을 지난다. `cursor`는 스키마로는 글이면 지나간다. 검사기를 만드는 동안과 13개 검사 동안 `console.*`이 불리지 않는다.
- [x] 2.3 **테스트**: `src/errors.test.ts` "오류의 모양"(18개 이상): 부록 C.3 끝의 세 줄을 손으로 만든 몸통에서 그대로 만든다. `issues` 150개 → 100개, `issueTotal` 150, 글의 문제 줄 20개와 `… 130 more`. 자리 없는 줄, `warning: `, `DdlIssue`의 `[code]`, `; suggested name: <name>`, `stale`의 끝 줄, 줄마다 `oneLine`이지만 `structuredContent`는 그대로. `successResult`의 `content` 하나, `ddlResult`의 `content` 둘. `listText`의 10개와 `, …`. **동기화**: `oneLine`과 `describeError`가 `packages/cli/src/main.ts`의 것과 같은 답(U+0000~U+3000, 짝 없는 서로게이트, 500·501 코드 포인트, 서로게이트 쌍이 든 501, `Error`가 아닌 값, `message`를 읽으면 던지는 객체).
- [x] 2.4 **구현**: 위의 파일들. `checkInput`은 `Ajv2020({ allErrors: true, strict: false })` 하나를 처음 쓰일 때 만들고 13개를 한 번씩 컴파일한다. 문구는 `<instancePath 또는 "/"> <message>`의 코드 단위 순 첫 것이다.
- [x] 2.5 **깨뜨려 확인할 것**: (1) `attributes.items`에서 `before`를 빼지 않음(`schemas/schemas`) (2) `COMMON_DEFS.dbms`의 값 하나를 뺌(`schemas/schemas`) (3) `strict: false`를 뺌(`schemas/check`의 콘솔 단언) (4) 문구를 Ajv가 준 순서의 첫 것으로(`schemas/check`의 `{ name: 3, bogus: 1 }`) (5) `… <n> more`를 잘린 `issues`에서 셈(`errors`) (6) 스키마에 `$defs`를 둠(`schemas/schemas`) (7) `kinds`의 `uniqueItems`를 뺌(`schemas/check`).
- [x] 2.6 **검증**: `bash docs/handoff/mcp-server-gate.sh 2`. 커밋(`Add the tool input schemas and the error results`).

**관문**: 새 파일 셋의 하한(5장 표).

### 단계 3: 서버 객체, 모델 고르기와 보기, 읽기 다섯, 읽기의 오류 행렬

**목표**: `createServer(options).newMcpServer()`가 도구 13개를 등록한 `McpServer`를 만들고, 호출이 서버 객체의 대기열에서 하나씩 돌며, 읽기 다섯이 FR-02의 보기에서 FR-08대로 답하고, 읽기 다섯의 C.1 행이 모두 있다. · **위험**: 중간 · **분량**: 0.9일 · **요구사항**: FR-01(정보, 능력, `instructions`, 등록, `annotations`, 공개 이름), FR-02, FR-04(얹어 읽기), FR-08, FR-10(나누기), FR-11(입력 검사가 읽기 전, `io`와 `internal`의 가름), FR-12(대기열), FR-14(행렬의 읽기 쪽) · **AC**: 없다(AC-09, AC-10, AC-21, AC-24, AC-25, AC-26을 먼저)

공개 함수(권고):

```ts
// src/server.ts. src/index.ts가 createServer와 두 타입을 낸다
export interface ServerOptions {
  fs: FileSystemAdapter;
  autoApply?: boolean;
  now?: () => Date;
  random?: () => string;
}
export interface ErdmakerServer {
  newMcpServer(): McpServer;
}
export function createServer(options: ServerOptions): ErdmakerServer; // 맵과 대기열은 이 클로저에 하나씩. fs는 guardAdapter로 한 번 감싼다
export const SERVER_INFO: { name: 'erdmaker'; version: '0.0.0' };
// src/changeset/store.ts에 더한다 (2장 24)
export interface GuardedAdapter extends FileSystemAdapter {
  startCall(): void; // 이번 호출의 거부 기록을 비운다
  rejectedByAdapter(value: unknown): boolean; // value나 그 cause 사슬이 이번 호출에서 어댑터가 거부한 값인가
}
export function guardAdapter(fs: FileSystemAdapter): GuardedAdapter;
// src/queue.ts
export function createQueue(): <T>(task: () => Promise<T>) => Promise<T>; // 앞 약속이 끝난 뒤 다음. 실패해도 다음은 돈다
// src/instructions.ts
export function instructionsFor(autoApply: boolean): string; // 부록 E.3
// src/model.ts
export interface Picked {
  dir: string;
  shown: string;
} // dir은 어댑터 경로('' 가능), shown은 '.'
export function pickModel(
  fs: FileSystemAdapter,
  model: string | undefined,
): Promise<Picked>; // ToolFailure를 던진다
export interface Opened {
  picked: Picked;
  loaded: LoadResult;
  id: string;
  name: string;
  reservedFiles: string[];
}
export function openModel(
  fs: FileSystemAdapter,
  picked: Picked,
): Promise<Opened>; // reservedFiles = listReservedFiles ∪ 문제의 파일
export interface View {
  model: ReadonlyModel;
  issues: Issue[];
  positions?: PositionIndex;
  changeset?: string;
}
export function viewOf(
  fs: FileSystemAdapter,
  opened: Opened,
  changesetId: string | undefined,
): Promise<View>;
export function pendingIds(
  fs: FileSystemAdapter,
  picked: Picked,
): Promise<string[]>;
// src/paging.ts
export function parseCursor(cursor: string | undefined): number; // 'cursor is not one this tool gave'
export function page<T>(
  items: readonly T[],
  limit: number,
  skip: number,
): { total: number; items: T[]; nextCursor?: string };
// src/tools/define.ts
export interface ToolContext {
  fs: GuardedAdapter;
  autoApply: boolean;
  now: () => Date;
  random: () => string;
  openChangesets: Map<string, string>;
  author(): ChangesetAuthor;
}
export interface ToolDefinition {
  name: ToolName;
  description: string;
  annotations: ToolAnnotations;
  run(
    input: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<Record<string, unknown> | CallToolResult>;
}
// src/tools/read.ts
export const readTools: readonly ToolDefinition[];
```

- [x] 3.1 **도우미**: `testing/connect.ts`에 `serve(files | fs, options?)`(어댑터와 `createServer`를 만들어 이은 `Connected`와 어댑터)를 더한다. `testing/fs.ts`에 `malformedListFs(inner, dir)`(그 폴더의 나열에 `{ name: 42, kind: 'file' }`을 섞어 **돌려준다**. 거부하지 않는다. `entities/`에 걸면 `findModels`와 `listReservedFiles`는 그대로 끝나고 `loadModel`과 `validateProject`가 `TypeError`를 던진다)를 더한다. `testing/fixtures.ts`에 1장의 이름 붙은 픽스처를 둔다.
- [x] 3.2 **테스트**: `src/server.test.ts` "서버"(12개 이상): `tools/list`의 이름 13개(부록 A의 차례), `annotations`가 부록 A.0 그대로(자동 적용이 켜지면 편집 넷의 `destructiveHint: true`), 입력 스키마에 `$ref`가 없음, 서버 정보, 능력의 `tools.listChanged: false`이고 다른 능력이 없음, `instructions` 두 판, 모르는 도구는 `-32602`, 대기열(한 서버에 겹쳐 보낸 호출 둘: 첫째의 어댑터 호출이 다 끝난 뒤 둘째가 시작한다). `guardAdapter`(함수를 직접): 어댑터가 거부한 값과 그것을 `cause`로 단 오류는 `rejectedByAdapter`가 참, 어댑터가 돌려준 값 때문에 난 `TypeError`와 다른 호출의 거부는 거짓, 거부한 값이 바뀌지 않고 그대로 다시 던져짐(`FileNotFoundError`가 그대로 `FileNotFoundError`).
- [x] 3.3 **테스트**: `src/model.test.ts` "모델 고르기와 보기"(24개 이상): `.`이 연 폴더, `./a`·`a/`는 다른 글이라 `model-not-found`, 모델이 없으면 `no-model`이 `model-not-found`보다 먼저, 사라진 `model.yaml`은 `model.yaml is missing`과 `issues` 없음(2장 19), 성공한 결과의 첫 키가 `model`이고 `{ dir, id, name }`. **보기**: `D6_TEXT`를 얹은 `get_entity { entity: 'delivery', changeset }`이 속성 셋, `changeset-not-found`의 열한 개 대기(10개와 `, …`)와 `none`, `model`이 다른 변경안, 낡은 변경안(`order.yaml`을 지운 사본: `not-found`, `index: 4`, `stale: true`), 빈 `commands`(`invalid-command`, `stale`·`index` 없음. AC-21의 얹어 읽기), 얹은 보기의 문제에 `line`·`column`이 없음(`viewOf`를 직접), `list_entities { model: 'a' }`가 깨진 `a`에서 `model-unreadable`(AC-24의 앞). **예약 경로**: `openModel`이 준 `reservedFiles`가 `listReservedFiles`의 답과 `loadModel`의 오류가 가리키는 파일의 합(그 함수를 직접 부르는 테스트. 서버의 통합 사례는 단계 4의 4.2). 어느 호출도 `writeText`·`remove`를 부르지 않는다. AC 번호는 달지 않는다.
- [x] 3.4 **테스트**: `src/read.test.ts` "읽기 도구"(34개 이상. 정상 사례. 오류는 행렬로. AC 번호는 달지 않는다): **`list_entities`**: 10행의 `id` 순, 행의 키(2장 15), `subjectArea` 거르기, 쪽(`limit: 3`의 네 쪽, `nextCursor`, `total`), 넘는 `cursor`는 빈 쪽, `cursor: '01'`·`'x'`·`'1000000000'`은 `invalid-input`(`cursor is not one this tool gave`). **`get_entity`**: 부록 D의 2, `file`, `relationships`, `subtypes`(슈퍼타입·멤버), `subjectAreas`. **`search_model`**: `{ query: '주문' }`의 `total` 11과 구성(엔터티 3, 속성 4: `order`의 `ord_dtm`·`ord_no`·`total_amt`와 `order_item`의 `ord_no`, 주제영역 1, 단어 1, 용어 2), 부록 D의 1의 차례, 통째로 같은 것 먼저, 종류의 차례, 속성은 엔터티 ID 순, NFKC와 소문자, 단어의 `matched`(2장 16), 기본 쪽 50. **`get_subject_area`**: ID 없이 `areaGroups`와 `subjectAreas`, ID로 `subjectArea`·`file`·`hasLayout`·행·쪽, `missing`. **`lookup_term`**: 부록 B.1의 두 예, `term`을 준 경우, 빈 글과 1,000자 넘는 글의 상태, 같은 ID의 도메인이 둘이면 `domains`에 그 키가 없음. **얹은 보기**: 다섯 도구가 `changeset`을 받아 얹은 모델에서 답함(AC-09의 앞). 같은 입력에서 결과가 두 번 같음.
- [x] 3.5 **테스트**: `src/matrix-read.test.ts` "C.1 오류 행렬: 읽기"(56개 이상): 1장 "C.1 오류 행렬"의 공통 행 × 읽기 다섯(`io`는 `listDenied`, `internal`은 `malformedList`)과 도구 자신의 행 여섯(`duplicateSubjectAreas`, `duplicateEntities`).
- [x] 3.6 **구현**: 위의 파일들. 등록은 2장 4대로 13개 모두(처리기가 없는 것은 **임시. 7장 "임시 동작"의 1**). 처리기는 `queue(() => run(…))`를 거치고, 호출마다 `fs.startCall()` → 입력 검사(`checkInput`과 덧규칙)를 **어댑터를 부르기 전에** → 실행 → `ToolFailure`는 `errorResult`, 잡은 값이 `fs.rejectedByAdapter(…)`이면 `io`, 아니면 `internal`과 stderr 한 줄(2장 24). `author()`는 단계 4에서 채운다(**임시. 7장 "임시 동작"의 3**: 지금은 빈 객체). 등록은 "낼 스키마"와 "검사할 스키마"를 한 곳에서 고르게 둔다(지금은 같은 것. 6장 위험 3).
- [x] 3.7 **깨뜨려 확인할 것**: (1) 대기열을 `McpServer`마다 둠(이 단계에서는 못 잡는다. 단계 4의 `state`가 잡는지 그때 본다) (2) `model`의 `./a`를 정리해 받음(`model`) (3) 얹은 보기에서 `positions`를 그대로 넘김(`model`) (4) `search_model`이 정의까지 통째로 같은 것에 넣음(`read`) (5) `changesets`를 정렬하지 않음(`matrix-read`의 `changeset-not-found`) (6) `cursor`의 앞 0을 받음(`read`) (7) 입력 검사 전에 `findModels`를 부름(`matrix-read`의 `invalid-input`: 어댑터 호출 0번) (8) `reservedFiles`에서 문제의 파일을 뺌(`model`) (9) `findModels`·`loadModel`에서 잡은 것을 모두 `io`로(`matrix-read`의 `internal`) (10) `TypeError`만 `internal`로, 그 밖의 `Error`는 `io`로(`server`의 `guardAdapter`, `matrix-read`의 `io`·`internal`).
- [x] 3.8 **검증**: `bash docs/handoff/mcp-server-gate.sh 3`. 커밋(`Add the MCP server object and the read tools`).

**관문**: 새 파일 넷의 하한(5장 표).
**위험**: SDK의 처리기 서명(`ctx`의 모양)과 `registerTool`의 인자. 단계 0의 `sdk.test.ts`가 먼저 본 것과 다르면 구현자 규칙 6. 코어가 어댑터의 거부를 `cause` 없이 바꿔 던지면 구현자 규칙 8.

### 단계 4: 편집 넷, `apply_changeset`, 자동 적용, 상태, 편집의 오류 행렬

**목표**: 편집 넷이 FR-05·FR-06대로 명령을 만들어 변경안에 잇거나(꺼짐) 바로 쓰고(켜짐), `apply_changeset`이 FR-07대로 적용하며, 열린 변경안의 맵과 대기열이 서버 객체 하나에 있다. · **위험**: 높음 · **분량**: 1.3일 · **요구사항**: FR-01(상태의 자리), FR-02(예약 경로의 통합), FR-03(쓰는 때, `author`), FR-04(잇기, ID 적기, 단계별 ID, 최종 묶음, 보장), FR-05, FR-06, FR-07, FR-10(입력의 한도), FR-11(C.3), FR-12(함께 쓰는 대기열), FR-13의 3(독립 기대값), FR-14(행렬의 편집 쪽) · **AC**: AC-02, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-11, AC-18, AC-19, AC-21, AC-22, AC-23을 닫는다 · **독립 리뷰 대상**

공개 함수(권고):

```ts
// src/tools/edit.ts
export type Step = {
  commands: Record<string, unknown>[];
  needs?: (ids: (string | null)[]) => Record<string, unknown>[];
};
export function plannedCommands(
  tool: 'create_entity' | 'add_attribute' | 'create_relationship' | 'rename',
  input: Record<string, unknown>,
  view: ReadonlyModel,
): Step[]; // FR-06의 차례
export const editTools: readonly ToolDefinition[];
// src/tools/apply.ts
export const applyTool: ToolDefinition;
// src/pending.ts
export interface PendingChange {
  change: 'added' | 'removed' | 'modified';
  kind:
    | 'entity'
    | 'relationship'
    | 'subtype'
    | 'subjectArea'
    | 'layout'
    | 'dictionary';
  id?: string;
  file: string;
}
export function pendingChanges(
  before: ReadonlyModel,
  after: ReadonlyModel,
): PendingChange[];
// src/client-info.ts
export function clientAuthor(
  envelope: unknown,
  legacy: { name?: string; version?: string } | undefined,
): Pick<ChangesetAuthor, 'client' | 'clientVersion'>;
// src/random.ts
export function randomHex6(): string;
```

- [x] 4.1 **도우미**: `testing/fs.ts`에 `gatedFs(inner)`(정해진 경로의 `writeText`가 풀릴 때까지 기다림. `gate(path)`가 `{ reached; release() }`)와 경로별 `writeText`·`remove` 실패 스위치를 더한다. `testing/fixtures.ts`에 `hugeText(n)`(n자 글)을 더한다.
- [x] 4.2 **테스트**: `src/edit.test.ts` "편집 도구"(44개 이상): **`create_entity`**: 부록 D의 4의 결과 전체, 파일의 `generated`·`generatedKeys`가 `[]`, `attributes` 없이·`attributes`만·`primaryKey: false`. **`create_relationship`**: 부록 D의 5, D.4와 D.5 뒤 변경안 파일이 `D6_TEXT`와 바이트까지 같음(`describe('AC-02 …')`), 다대다면 `result.child`가 없음. **AC-05**(`describe('AC-05 …')`): `validation`, `R04`, `rolenameNeeds`, 도구 오류의 글 세 줄. **`add_attribute`**: `primaryKey` 두 갈래(`key.update`, `key.create`), `before`, 부록 D의 "PK에 더하기". **`rename`**: 다섯 종류의 `result`(부록 B.2), 덧규칙 넷의 문구. **공통**: `changeset`과 `newChangeset: true`를 함께 → `invalid-input`, `newChangeset: true`면 새 파일, `changeset`으로 다른 변경안에 잇기, `title`·`description`은 준 것만, 있던 변경안의 `updatedAt`, `author`(테스트 클라이언트의 이름과 판, `tool`, `toolVersion`), 연 폴더가 예제의 한 단계 위면 `changeset.file`이 `shop/.erdmaker/changesets/<id>.json`, 모델 둘에서 `model: 'b'`의 변경안이 `b/.erdmaker/changesets/` 아래(AC-10의 자리. AC 번호는 달지 않는다), `.gitignore`가 `*\n`이고 있던 것은 그대로(AC-14의 앞. AC 번호는 달지 않는다), 편집 도구가 `.erdmaker/` 밖에 쓰지 않음, **AC-09**(`describe('AC-09 …')`), `now`가 던지면 `internal`(`message: 'boom'`, stderr 한 줄), 같은 초·같은 난수 다섯 번 → `internal`(`Cannot choose a changeset id: 5 names were taken`), `clientAuthor`의 세 갈래(함수를 직접). **pending 여섯 종류**(FR-05. 리뷰 1회차 4): 손으로 쓴 변경안 하나에 `entity.update`(`tag`의 `name`), `relationship.delete`(관계 하나), `subtype.update`(`definition`), `subjectArea.create`(새 주제영역), `entity.delete`(배치에 든 엔터티: 배치 파일이 바뀜), `word.create`(사전 파일이 바뀜)를 두고 그 변경안에 `rename`으로 이으면 `pending`이 손으로 적은 기대 목록 그대로다: `modified`·`removed`·`added`의 여섯 종류, 배치의 `id`가 `subjectArea`, 사전 파일에 `id` 키가 없음, `file`의 코드 단위 순. **예약 경로**(FR-02. 리뷰 1회차 4): 사례 A(`loadModel`의 오류만 아는 경로) 사전 파일 하나뿐인 사본에서 그 사전 파일을 깨뜨리고 `word.create`를 담은 손으로 쓴 변경안을 `apply_changeset` → 새 사전 파일이 깨진 경로가 아니고 깨진 파일이 바이트까지 그대로(코어가 새 사전에 고르는 경로가 그 경로가 아니면 같은 뜻의 사례를 구현자가 골라 7장에 적는다), 사례 B(`listReservedFiles`만 아는 경로) `entities/delivery.yaml/` 폴더(안에 파일 하나)를 둔 사본에서 `create_entity { name: '배송', id: 'delivery' }` → 결과가 그 경로를 쓰지 않음(코어가 내는 것이 다른 파일 이름인지 거부인지는 그 답 그대로 적어 7장에 둔다).
- [x] 4.3 **테스트**: `src/commands.test.ts` "AC-03 코어만 부르는 것: 입력과 명령"(20개 이상. 리뷰 1회차 3): **FR-06에서 따로 적은** 입력 → 기대 명령 목록의 짝(서버의 출력을 붙여 넣지 않는다). 각 행은 `added`와 변경안 파일의 `commands`가 기대와 키 순서까지 같음을 본다. 행: `create_entity { name }`(선택 필드를 하나도 주지 않으면 명령에 `name`과 적어 넣은 `id`뿐), 선택 필드를 모두 준 것(그대로 옮겨지고 봉투 필드 `model`·`title`·`description`은 없음), `attributes` 셋 가운데 둘이 `primaryKey`(`key.create`의 `attributes`가 목록 순서), `primaryKey: false`(키 명령 없음), `add_attribute`의 `primaryKey` 없이·PK 있음(`key.update`의 `set.attributes`가 뒤에 붙음)·PK 없음(`key.create`), `before`가 그대로, `create_relationship`의 최소 입력과 `rolenames`·`cardinality`를 준 것, `rename` 다섯 종류 × `name`만·`physicalName`만·둘 다(`set`의 꼴), 어느 행에도 서버가 채운 값(`nameSource`, `physical`, `subjectArea`, `domain`)이 없음.
- [x] 4.4 **테스트**: `src/c3.test.ts` "AC-04 잘못된 입력"(12개 이상): 부록 C.3의 11행마다 `code`, `message`, `index`, `issues[0]`, `rolenameNeeds`. 11행 뒤 어댑터의 `writeText`·`remove`가 0번이고 파일이 그대로.
- [x] 4.5 **테스트**: `src/apply.test.ts` "apply_changeset"(18개 이상. `describe`를 AC-07, AC-08, AC-21, AC-22로): 부록 D의 9와 12, `changeset`을 주어 적용, 파일이 사라진 열린 변경안은 `No open changeset …`이고 맵에서 빠짐. **AC-07**, **AC-08**, **AC-21**(잇기와 적용), **AC-22**(생성 명령의 변경안과 `rename` 하나의 변경안. 실패를 풀고 다시 → `id-taken`(`stale: true`)과 성공), 모델을 바꾸지 않는 변경안, `writeChanges`의 실패 → `io`와 변경안이 남음, `issues`의 수, 손으로 쓴 변경안(`entity.delete`, `subjectArea.create`)의 적용. (문구 전체, 바이트까지 그대로.)
- [x] 4.6 **테스트**: `src/auto-apply.test.ts` "AC-06 자동 적용"(8개 이상): `create_entity`(PK 속성 하나) → `applied: true`, `added` 셋, `written: ['entities/delivery.yaml']`, `removed: []`, `issues`, `changeset`·`pending` 없음, 쓰기가 그 파일 하나이고 `.erdmaker/` 없음. 넷 모두의 결과 키, `changeset`·`newChangeset`·`title`이 쓰이지 않음, 거부되면 쓰지 않음, `apply_changeset`은 같게 돎.
- [x] 4.7 **테스트**: `src/state.test.ts` "AC-11 상태의 자리와 대기열"(6개 이상. FR-14의 두 문단 그대로: 인스턴스 둘의 열린 변경안, 새 `createServer`의 빈 맵과 `changeset`으로 잇기, `newChangeset`, 함께 쓰는 대기열과 실패 뒤의 다음 호출).
- [x] 4.8 **테스트**: `src/record-flow.test.ts` "AC-18·AC-23 기록 확인"(14개 이상. 부록 D의 두 충돌을 `apply_changeset`, `changeset`을 준 `get_entity`, 잇는 편집 도구의 세 길로. 그대로일 때와 `tag`만 고쳤을 때는 적용. `create_entity`의 `primaryKey`와 식별 관계는 `generatedKeys: []`).
- [x] 4.9 **테스트**: `src/limits.test.ts` "AC-19 한도"(4개 이상. 이분 탐색이 999,957과 같은지 단언, 그 `note`의 거부, 10 줄이면 받고 적용, 명령 1,000개 + 1의 거부).
- [x] 4.10 **테스트**: `src/matrix-edit.test.ts` "C.1 오류 행렬: 편집"(73개 이상): 1장의 공통 행 × 편집 넷과 `apply_changeset`(`internal`은 `malformedList`), 편집 셋의 자신의 행 15(`invalid-command`는 `hugeText`의 1,000,001자 `note`·`note`·`definition`이고 `command has more than 1000000 characters of text`, `index`·`command` 없음. `create_entity`의 `ambiguous-target`은 `duplicateSubjectAreas`와 `subjectArea: 'sa_dup'`), `rename`의 넷(`invalid-command`는 엔터티의 빈 이름), 자동 적용의 넷.
- [x] 4.11 **구현**: 위의 파일들과 `server.ts`의 맵. 편집의 차례는 FR-05의 1~5와 FR-04의 "ID를 먼저 받아야 하는 명령", "최종 묶음이 정한다" 그대로. `author`는 `clientAuthor(ctx.mcpReq.envelope?.[CLIENT_INFO_META_KEY], mcpServer.server.getClientVersion())`(캐스트가 필요하다). `writeChanges`나 변경안 파일의 쓰기·지우기에서 잡은 것도 2장 24의 가름을 따른다. 7장 "임시 동작"의 1(편집 넷과 `apply_changeset`)과 3을 지운다.
- [x] 4.12 **깨뜨려 확인할 것**: (1) 최종 묶음을 다시 실행하지 않음(`limits`) (2) `generated`를 이어 씀(`record-flow`) (3) 맵을 `newMcpServer` 안에 둠(`state`) (4) 대기열을 `newMcpServer` 안에 둠(`state`의 함께 쓰는 대기열) (5) 대기열이 실패 뒤 멈춤(`state`) (6) 적용 뒤 맵을 비우지 않음(`apply`) (7) 지우기 실패에서 앞말 없이 `io`(`apply`) (8) 자동 적용에서 `.gitignore`를 씀(`auto-apply`) (9) 첫 PK 대신 마지막 키(`commands`) (10) 거부에서 `command`를 싣지 않음(`matrix-edit`의 `not-found`) (11) 편집 도구가 `nameSource`를 채움(`commands`) (12) 봉투 필드 `title`이 명령에 남음(`commands`) (13) `pending`에서 배치의 `id`를 뺌(`edit`의 pending 여섯 종류) (14) `reservedFiles`에서 `listReservedFiles`를 뺌(`edit`의 예약 경로 B) (15) 묶음 전체의 거부에도 `command`를 실음(`matrix-edit`의 `invalid-command`).
- [x] 4.13 **검증**: `bash docs/handoff/mcp-server-gate.sh 4`. **`pnpm test`의 시간을 겹치지 않게 재어 7장에 적는다.** 커밋(`Add the edit tools, apply_changeset and auto-apply`).

**관문**: 새 파일 아홉의 하한, AC-02·04·05·06·07·08·09·11·18·19·21·22·23이 각각 그 AC의 파일에서 통과 1개 이상(5장 표).
**위험**: 단계별 ID 받기와 최종 묶음을 잘못 옮기면 변경안의 명령과 적용의 결과가 어긋난다. 리뷰어가 코어만으로 같은 차례를 돌려 파일을 견준다. `writeChanges`가 어댑터의 거부를 `Cannot save: …` 같은 자기 오류로 바꿔 던지면 그 `cause`를 본다(구현자 규칙 8).

### 단계 5: 검증과 생성 셋, 다시 실행의 거부, 그 오류 행렬

**목표**: `validate_model`, `check_naming`, `generate_ddl`이 FR-09대로 답하고, 도구 13개 모두가 낡은 변경안을 같은 오류로 거부하며, 검증·생성 셋의 C.1 행이 모두 있다. · **위험**: 낮음 · **분량**: 0.55일 · **요구사항**: FR-02(`validate_model`의 예외), FR-09, FR-10(DDL의 줄 나누기, `content` 둘), FR-14(행렬의 검증 쪽, 다시 실행의 대표) · **AC**: AC-10, AC-17, AC-20, AC-24, AC-25, AC-26을 닫는다

공개 함수(권고):

```ts
// src/tools/check.ts
export const checkTools: readonly ToolDefinition[]; // validate_model, check_naming, generate_ddl
// src/counts.ts
export function countModel(model: ReadonlyModel): ModelCounts;
```

- [x] 5.1 **테스트**: `src/validate-model.test.ts` "validate_model"(18개 이상. `describe`를 AC-10, AC-17, AC-20, AC-24, AC-25로): 부록 B.4의 예제 결과 전체, `model`을 주면 `model: { dir }`뿐, `changeset`을 주면 `{ dir, id, name }`이고 `counts`가 보기의 것이며 `issues`에 자리 없음, 쪽, `countModel`과 `validateProject`의 `counts`. **AC-10**, **AC-17**, **AC-20**, **AC-24**(부록 D의 "깨진 `model.yaml`" 전부). **P02 거르기**(FR-09. 리뷰 1회차 4): 사본 `a`, `b`와 `b/inner/model.yaml`(P02), 같은 `id`의 사본 `c`(`a`와 P01)를 둔 폴더에서 `validate_model { model: 'a' }`의 `issues`에 `a/model.yaml`의 P01만 있고 `b`의 P02와 `c/model.yaml`의 P01이 **없음**, `{ model: 'b' }`에 P02가 있고 P01이 없음, `{}`에 모두.
- [x] 5.2 **테스트**: `src/check-naming.test.ts` "check_naming"(12개 이상: 예제의 수, 코어와 같은 위반, `kinds`, 속성 없는 모델의 `rate` 없음, 쪽, AC-17·AC-20·AC-25).
- [x] 5.3 **테스트**: `src/generate-ddl.test.ts` "generate_ddl"(14개 이상): 두 방언의 기준 파일과 바이트까지, `totalLines`(182, 137), `content` 둘, `maxLines: 50`의 모든 쪽을 이은 글, `nextLine`, `startLine`이 넘으면 `lines: 0`·`text: ''`, `warnings` 100개와 `warningTotal`, `export-failed`(1장의 `tagColumnClash` 사례와 그 `DdlIssue` 전체), AC-17·AC-20·AC-25.
- [x] 5.4 **테스트**: `src/stale-all.test.ts` "AC-26 다시 실행의 거부"(13개 이상. 도구마다 테스트 하나이고 이름에 `AC-26`. 관문이 이 파일의 13개 통과를 센다).
- [x] 5.5 **테스트**: `src/matrix-check.test.ts` "C.1 오류 행렬: 검증과 생성"(33개 이상): 1장의 공통 행 × 셋(`validate_model`의 `model-required`·`model-unreadable`은 `changeset`과 함께, `internal`은 `malformedList`이고 `validate_model {}`에서는 `validateProject`가 던진다), `model-invalid` 둘, `export-failed` 하나.
- [x] 5.6 **구현**: `src/tools/check.ts`, `src/counts.ts`. 7장 "임시 동작"의 1을 모두 지운다.
- [x] 5.7 **깨뜨려 확인할 것**: (1) `check_naming`이 `validateModel`의 답만으로 관문을 봄(`check-naming`의 AC-17) (2) 얹은 보기에서 `positions`를 줌(`check-naming`의 AC-25) (3) `validate_model { model }`이 `id`를 실음(`validate-model`) (4) `rate: null`을 실음(`check-naming`) (5) 끝의 빈 조각을 줄로 셈(`generate-ddl`) (6) `warnings`를 자르지 않음(`generate-ddl`) (7) `model`을 준 `validate_model`이 프로젝트 문제를 거르지 않음(`validate-model`의 P02 거르기).
- [x] 5.8 **검증**: `bash docs/handoff/mcp-server-gate.sh 5`. 커밋(`Add validate_model, check_naming and generate_ddl`).

**관문**: 새 파일 다섯의 하한, AC-10·17·20·24·25가 각각 그 AC의 파일에서 1개 이상, AC-26이 `stale-all.test.ts`에서 13개 이상(5장 표).

### 단계 6: `bin`·`main`, stdio, 시나리오, 같은 결과, 큰 모델

**목표**: `node packages/mcp/dist/bin.js [<dir>] [--auto-apply]`가 FR-01대로 시작하고 끝나며, 부록 D가 SDK 클라이언트로 끝까지 돌고, 도구의 결과가 코어로 직접 적용한 것과 바이트까지 같고, 363 테이블에서 쪽이 맞는다. · **위험**: 중간 · **분량**: 0.85일 · **요구사항**: FR-01(`bin`, 부르기, 시작의 실패, 시작, 끝, 공장), FR-12(stdout, stderr, `stat` 한 번), FR-13(3, 5, 1·2의 마무리), FR-14(stdio, 시나리오, 큰 모델) · **AC**: AC-01, AC-03, AC-12, AC-13, AC-14를 닫는다

공개 함수(권고):

```ts
// src/main.ts (진입 모듈. @erdmaker/core/node, node:fs/promises, node:path, node:process, @modelcontextprotocol/server/stdio)
export type Start =
  { ok: true; dir: string; autoApply: boolean } | { ok: false; line: string };
export function parseArgs(argv: readonly string[]): Start; // 'Usage: erdmaker-mcp [<dir>] [--auto-apply]'
export interface MainDeps {
  stat(path: string): Promise<{ isDirectory(): boolean }>;
  fileSystem(dir: string): FileSystemAdapter; // 기본 createNodeFileSystem
  serve(factory: () => McpServer): Promise<void>; // 기본 serveStdio
  writeError(line: string): void; // 기본 stderr에 한 줄
  exit(code: number): void;
}
export function main(argv: readonly string[], deps?: MainDeps): Promise<void>; // createServer 한 번
// src/bin.ts
// #!/usr/bin/env node
// import { main } from './main.js';
// await main(process.argv.slice(2));
```

- [x] 6.1 **구현**: `package.json`의 `"bin": { "erdmaker-mcp": "dist/bin.js" }`, `src/main.ts`, `src/bin.ts`. `package.test.ts`의 `bin` 단언을 그 값으로 바꾼다(7장 "임시 동작"의 2를 지운다). 시작의 실패는 CLI의 `folderProblem` 꼴, 줄은 `oneLine`.
- [x] 6.2 **테스트**: `src/main.test.ts` "AC-13 시작과 공장"(6개 이상. 가짜 `deps`): `stat`이 `EACCES`로 거부 → `Cannot read <dir>: EACCES: …`(500 코드 포인트 규칙) 한 줄과 `exit(2)`, `stat`이 `ENOENT` → `Not a folder: <dir>`, 폴더가 아닌 것 → 같은 줄, `serve`가 던짐 → `Unexpected error: <문구>`와 `exit(2)`, 시작 줄 `erdmaker-mcp: serving <절대 경로> (auto-apply on|off)`, **공장**: `serve`가 받은 공장을 두 번 불러 얻은 `McpServer` 둘을 클라이언트에 이어 첫째로 `create_entity`, 둘째로 `changeset` 없이 `add_attribute` → 같은 변경안(`main`이 `createServer`를 한 번만 불렀다는 뜻. FR-01의 "`bin`").
- [x] 6.3 **테스트**: `src/bin.test.ts` "AC-13·AC-14 erdmaker-mcp"(14개 이상. 빌드한 파일을 `package.json`의 `bin`으로 찾아 자식 프로세스로. 실패해도 `afterEach`에서 죽인다): JSON-RPC 줄을 직접 써서 `initialize`, `notifications/initialized`, `tools/list`, `tools/call`을 보내고 답을 다 받은 뒤 stdin을 닫음 → 종료 0, stdout의 모든 줄이 JSON-RPC, 도구 13개, `$ref` 없음, `listChanged: false`, stderr가 시작 줄 하나뿐. `--auto-apply`, 인자 순서, `<dir>` 없이(기대 경로는 같은 `cwd`로 띄운 `node -p process.cwd()`가 찍는 글. `realpath`로 정리하지 않는다). **모델 없는 시작**: 빈 임시 폴더로 띄워 시작 줄, `tools/list` 13개, `validate_model {}` → `no-model`. 시작의 실패: 폴더 둘, `--auto-apply` 둘, `-x`, 빈 글 → 사용법 줄, 없는 폴더와 파일 → `Not a folder: <dir>`(모두 종료 2, stdout 0바이트, stderr 한 줄). **AC-14**: 서버로 `create_entity`를 부른 사본과 `.erdmaker/`를 지운 같은 사본에서 `node packages/cli/dist/bin.js validate`의 출력과 종료 코드가 같고 `.gitignore`가 `*\n`.
- [x] 6.4 **도우미**: `testing/direct.ts`: `applyDirect(files, commandLists)`(코어만으로 목록마다 `loadModel` → `createEditor` → `batch` → `writeChanges`), `filesWithout(fs, '.erdmaker/')`.
- [x] 6.5 **테스트**: `src/scenario.test.ts` "AC-01 수용 시나리오"(14개 이상): 부록 D의 1~12, D.6의 바이트, D.11의 수, MySQL의 수. **FR-13의 5**(`describe('AC-03 …: 기록하는 어댑터')`).
- [x] 6.6 **테스트**: `src/same-result.test.ts` "AC-03 코어만 부르는 것: 같은 결과"(20개 이상. FR-13의 3): 다시 실행의 견주기(적용 직전에 읽은 변경안의 `commands`를 `applyDirect`로 다른 사본에 적용 → `.erdmaker/`를 뺀 파일이 바이트까지 같음)를 길마다: 시나리오, `create_entity` 셋, `add_attribute` 셋, `create_relationship`, `rename` 다섯, 손으로 쓴 변경안. **자동 적용은 호출마다**: 위의 편집 길을 `autoApply: true` 서버로 차례로 부르고, **호출마다** 그 호출의 `added`를 직접 적용한 사본의 파일이 서버의 파일과 바이트까지 같음. 이 견주기는 저장된 명령의 충실함만 보므로, 입력에서 명령으로 옮기는 것은 `commands.test.ts`(단계 4)가 본다.
- [x] 6.7 **도우미와 테스트**: `testing/large.ts`(`largeFs()`. `syntheticDdl`의 PostgreSQL 글을 빌드한 코어의 `importDdl`과 `writeModel`로). `src/large.test.ts`("AC-12 큰 모델". 처음에는 세 파일이었고 6단계 리뷰로 합쳤다): 기본 쪽 네 쪽(100·100·100·63), `limit: 500`의 위반을 이은 것이 `checkNaming`과 같음, `maxLines: 2000`의 글을 이은 것이 `exportDdl`과 같음. `beforeAll(…, 120_000)`, 테스트마다 60초, 시간 단언 없음.
- [x] 6.8 **마무리**: `boundary.test.ts`에 "있어야 할 것이 있다"(`src/main.ts`가 `@erdmaker/core/node`·`@modelcontextprotocol/server/stdio`를 가져오고, `writeChanges(`가 정확히 한 곳, `.writeText(`·`.remove(`가 `store.ts`에 있음).
- [x] 6.9 **깨뜨려 확인할 것**: (1) 시작 줄을 `console.log`로(`bin`, `boundary`) (2) `createServer`를 공장 안에서 부름(`main`의 공장 사례) (3) 적용이 편집기의 모델 대신 다시 읽은 모델을 씀(`same-result`) (4) 자동 적용이 `added`와 다른 명령을 실행함(`same-result`의 호출마다) (5) `nextCursor`를 하나 어긋나게(`large`. 처음에는 `large-list`) (6) stdin이 닫혀도 끝나지 않음(`bin`, 관문의 `timeout`) (7) `stat`의 실패를 `Not a folder`로 뭉갬(`main`).
- [x] 6.10 **검증**: `bash docs/handoff/mcp-server-gate.sh 6`(단계 6의 실제 수를 거른 AC 수와 함께 `docs/handoff/mcp-server-stage6-counts.json`에 적는다). **`pnpm test`의 시간을 겹치지 않게 재어 7장에 적고 2장 13의 목표와 견준다.** 커밋(`Add the erdmaker-mcp bin and the end-to-end tests`).

**관문**: 새 파일 일곱의 하한, AC-01·03·12·13·14가 각각 그 AC의 파일에서 1개 이상, 실행 파일의 확인(5장의 10).
**위험**: 큰 모델의 세 파일이 함께 돌며 느려져 한도를 넘을 수 있다. 넘으면 한도를 올리지 말고 잰 값과 함께 알린다.

### 단계 7: 문서와 마무리

**목표**: FR-15의 문서가 고쳐지고 AC-01~AC-26이 닫혔다. · **위험**: 낮음 · **분량**: 0.3일 · **요구사항**: FR-15 · **AC**: AC-15(리드), AC-16을 닫는다

- [x] 7.1 `CLAUDE.md`: "지금 상태"의 `mcp` 줄, 기술 스택 표의 MCP 행(`@modelcontextprotocol/server` 2.x, Apache-2.0), "명령"에 `### erdmaker-mcp [<dir>] [--auto-apply]` 절(부르기, 시작의 실패와 종료 코드, stdout·stderr, 등록 예 E.1), `pnpm test`의 새로 잰 시간과 날짜. 예의 출력은 실제로 돌린 것. `pnpm exec prettier --write CLAUDE.md`.
- [x] 7.2 `docs/planning.md` 5.3절의 MCP 행과 4.1절의 변경안 설명, `docs/format-v0.md`의 `.erdmaker/` 한 줄, `docs/stage1-backlog.md` F08의 상태(F14는 손대지 않는다), `docs/specs/core-commands.md` 3장의 "봉투는 F08·F14가 정한다"에 이 스펙의 FR-03을 가리키는 말(F03의 스펙이고 FR-15가 고치라고 한 곳이다. 이 기능의 스펙 두 파일은 고치지 않는다).
- [x] 7.3 **검증**: `bash docs/handoff/mcp-server-gate.sh 7`(단계 6의 실제 수보다 줄지 않음을 본다). 7장 "임시 동작"이 모두 지워졌는지 본다. 커밋(`Document the MCP server`). 스테이징: 다섯 문서와 `docs/plans/mcp-server.md`.
- [x] 7.4 **AC-15 (리드, 사람이 한 번. 단계 7의 구현 담당은 하지 않았다. 리드에게 남긴다)**: 부록 E.1대로 등록하고 "예제 모델에 배송 엔터티를 추가하고 주문과 연결해 줘"를 시킨다. 변경안 파일이 생기는지, 적용 뒤 반영되는지, `erdmaker validate <사본>`이 종료 0인지. 조건 키워드를 받는지, 결과의 글과 `structuredContent` 가운데 무엇을 보이는지, 결과 크기의 한도, `claude mcp add -s project`의 `.mcp.json`과 부록 E.2. 날짜, 버전, 도구의 차례를 결정 기록에(임시 폴더의 경로는 적지 않는다). 끝나면 `claude mcp remove erdmaker`.
- [ ] 7.5 **조건 키워드를 받지 못할 때**(7.4의 결과로만, 리드가 지시할 때만): 스펙 7장의 대안대로 `tools/list`에 내는 스키마에서만 `allOf`·`if`·`then`·`else`·`oneOf`·`not`을 빼고 검사와 `schemas.test.ts`는 온전한 스키마로. `server.test.ts`·`bin.test.ts`에 "낸 스키마에 그 키워드가 없다"와 "검사는 여전히 조건을 본다"를 더한다. 따로 커밋(`Leave the conditional keywords out of the published tool schemas`). 그 뒤 관문 `stage=7`을 다시 돌린다. 분량 약 0.1일.

**관문**: 문서 다섯이 고쳐졌고 열쇠말이 있음, `prettier --check CLAUDE.md`, 단계 6의 실제 수(파일마다·거른 AC마다 포함)보다 줄지 않음.

### 병합 전 (리드)

- AC-15(7.4)의 기록, 최종 Codex 리뷰, PR의 `check`와 `db`(`db`는 이 기능이 바꾸지 않는다).

### 덜 수 있는 것 (마지막에 시간이 모자랄 때, 리드가 고른다)

AC를 깨지 않는 것만 적었다. 덜면 7장에 적고 리드가 관문의 파일 표를 고친다.

1. `sdk.test.ts`(단계 0). SDK 자체의 확인이고 단계 3이 같은 길을 다시 본다.
2. 큰 모델을 세 파일로 나누기. 한 파일로 합치면 시간만 는다(관문의 AC 표에서 AC-12의 파일도 고친다).
3. `clientAuthor`의 2026-07-28 길의 단위 테스트(부록 D.6은 예전 길이다).
4. 단계마다의 "깨뜨려 확인할 것" 가운데 다른 변이와 같은 테스트를 가리키는 것.

오류 행렬(1장)은 FR-14의 요구이므로 덜 수 있는 것에 넣지 않는다. 남기는 것: `search_model`의 통째로 같은 것 먼저, `check_naming.kinds`, 큰 모델의 `limit: 500`·`maxLines: 2000`.

## 5. 품질 관문

### 관문 스크립트

아래를 `docs/handoff/mcp-server-gate.sh`에 저장한다(올리지 않는 폴더다). 리드가 단계 0 전에 `pre`로 다시 돈다(4장 P.4). 부르기: 저장소 안 어디서든 `bash docs/handoff/mcp-server-gate.sh <pre|0|1|2|3|4|5|6|7>`. 종료 0이면 통과, 실패하면 stderr에 `gate <단계>: <이유>`와 종료 1, 사용법이 틀리면 2다. 단계 N의 관문은 그 단계의 커밋 **전에** 돈다. 스크립트가 적힌 그대로 돌지 않으면 구현자는 고치지 말고 멈추고 알린다(고치는 것은 리드다. 7장에 적는다). 파일 표(`FILES`)의 이름과 하한은 4장과 같고, AC 표(`AC`)의 파일은 1장 AC 표의 둘째 칸과 같다. 이름을 바꾸면 두 표도 리드가 바꾼다.

```bash
#!/usr/bin/env bash
# F08 mcp-server 단계 관문. 쓰기: bash docs/handoff/mcp-server-gate.sh <pre|0-7>
set -euo pipefail

stage=${1:-}
case "$stage" in
  pre | [0-7]) ;;
  *) echo 'usage: mcp-server-gate.sh <pre|0-7>' >&2; exit 2 ;;
esac
cd "$(git rev-parse --show-toplevel)"

fail() { echo "gate $stage: $*" >&2; exit 1; }
# 이 단계가 $1 이상인가 (pre는 어느 단계보다 앞이다)
atleast() { [ "$stage" != pre ] && [ "$stage" -ge "$1" ]; }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
h=docs/handoff

# 1. 브랜치와 고정한 커밋
br=$(git branch --show-current)
[ "$br" = feature/mcp-server ] || fail "branch is '$br'"
base=$(cat "$h/mcp-server-base.txt")
spec=$(cat "$h/mcp-server-spec.txt")
git rev-parse --verify --quiet "$base^{commit}" > /dev/null || fail "no base commit $base"
git rev-parse --verify --quiet "$spec^{commit}" > /dev/null || fail "no spec commit $spec"
git merge-base --is-ancestor "$base" "$spec" || fail "the base commit is not before the spec commit"
git merge-base --is-ancestor "$spec" HEAD || fail "the spec commit is not in HEAD"

# 2. 고정한 문서: 스펙과 분석은 언제나, FR-15의 문서는 단계 7 전까지 그 커밋 그대로
frozen=(docs/specs/mcp-server.md docs/specs/mcp-server-appendix.md docs/analysis/mcp-server.md)
if [ "$stage" != 7 ]; then
  frozen+=(CLAUDE.md docs/planning.md docs/format-v0.md docs/stage1-backlog.md docs/specs/core-commands.md)
fi
git diff --quiet "$spec" -- "${frozen[@]}" || fail "changed since the spec commit: ${frozen[*]}"
git diff --cached --quiet "$spec" -- "${frozen[@]}" || fail "staged changes to the frozen documents"

# 3. 고치지 않는 경로: 기준 커밋과 같고, 그 아래에 추적되지 않는 새 파일도 없다
kept=(packages/core packages/cli packages/web format package.json pnpm-workspace.yaml
  tsconfig.base.json vitest.config.ts vitest.db.config.ts eslint.config.js
  .prettierignore .gitignore docker-compose.test.yml .github
  packages/mcp/tsconfig.json)
if [ "$stage" = pre ]; then
  kept+=(packages/mcp pnpm-lock.yaml)
fi
git diff --quiet "$base" -- "${kept[@]}" || fail "kept paths differ from the base commit"
git diff --cached --quiet "$base" -- "${kept[@]}" || fail "kept paths are staged"
st=$(git status --porcelain --untracked-files=all -- "${kept[@]}")
[ -z "$st" ] || fail "changed or untracked files under kept paths: $st"

# 4. 앞 기능의 테스트 161개 (packages/cli의 테스트는 3이 본다)
l=$h/mcp-server-prior-tests.list
[ -s "$l" ] || fail "no $l"
mapfile -t prior < "$l"
[ "${#prior[@]}" -eq 161 ] || fail "$l has ${#prior[@]} lines, not 161"
for p in "${prior[@]}"; do
  git cat-file -e "$base:$p" 2> /dev/null || fail "not in the base commit: $p"
done
git diff --quiet "$base" -- "${prior[@]}" || fail "prior test files changed"
git diff --cached --quiet "$base" -- "${prior[@]}" || fail "prior test files are staged"

# 5. 계획 밖의 변경이 없다: 기준 커밋에서 지금까지(커밋, 색인, 작업 폴더) 바뀐 경로와
#    추적되지 않는 경로. 이름 바꾸기는 옛 경로와 새 경로 둘 다로 센다(--no-renames)
changed_paths() {
  {
    git diff --name-only --no-renames "$1"
    git diff --cached --name-only --no-renames "$1"
    git ls-files --others --exclude-standard
  } | LC_ALL=C sort -u
}
# 스스로 시험: 커밋한 이름 바꾸기, 커밋한 새 파일, 추적되지 않는 파일
r=$t/selftest
mkdir -p "$r"
(
  cd "$r"
  g() { git -c user.name=gate -c user.email=gate@example.invalid "$@"; }
  g init -q
  echo a > keep.md
  g add keep.md
  g commit -q -m base
  b=$(g rev-parse HEAD)
  g mv keep.md moved.md
  g commit -q -m rename
  mkdir docs
  echo b > docs/out.md
  g add docs/out.md
  g commit -q -m out
  echo c > u.txt
  changed_paths "$b"
) > "$t/self" || fail "scope self-test did not run"
printf '%s\n' docs/out.md keep.md moved.md u.txt > "$t/self.want"
cmp -s "$t/self.want" "$t/self" || fail "scope self-test: got $(tr '\n' ' ' < "$t/self")"
allowed='^(spikes/|packages/mcp/|docs/plans/mcp-server\.md$|docs/decisions/mcp-server\.md$'
if atleast 0; then allowed+='|pnpm-lock\.yaml$'; fi
if [ "$stage" = 7 ]; then
  allowed+='|CLAUDE\.md$|docs/(planning|format-v0|stage1-backlog)\.md$|docs/specs/core-commands\.md$'
fi
allowed+=')'
git diff --name-only --no-renames "$base" "$spec" > "$t/spec-commits"
bad=$(changed_paths "$base" | grep -vE "$allowed" | grep -vxF -f "$t/spec-commits" || true)
[ -z "$bad" ] || fail "changes outside the plan: $(echo "$bad" | tr '\n' ' ')"

# 6. spikes/: 추적하지 않고, 스테이징하지 않고, 해시가 그대로다
tracked=$(git ls-files -- spikes)
[ -z "$tracked" ] || fail "spikes/ is tracked"
staged=$(git diff --cached --name-only -- spikes)
[ -z "$staged" ] || fail "spikes/ is staged"
{
  find spikes -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum
  find spikes -type l -printf '%p -> %l\n' | LC_ALL=C sort
} > "$t/spikes"
cmp -s "$h/mcp-server-spikes-before.sha256" "$t/spikes" ||
  fail "spikes/ differs from $h/mcp-server-spikes-before.sha256"

# 7. 로컬 경로와 'spikes'라는 글이 packages/mcp에 없다 (무늬를 먼저 스스로 시험한다)
pat='spikes|/home/|/Users/|[A-Za-z]:\\'
printf '%s\n' 'C:\Users\x' '"C:\\Users\\x"' 'a /home/b' > "$t/hits"
n=$(grep -cE "$pat" "$t/hits" || true)
[ "$n" -eq 3 ] || fail "path pattern self-test: $n of 3 hits"
printf '%s\n' "'a:b'" 'x: 1' 'http://example.com/a' > "$t/misses"
n=$(grep -cE "$pat" "$t/misses" || true)
[ "$n" -eq 0 ] || fail "path pattern self-test: $n misses matched"
s=0
git grep --untracked -qE "$pat" -- packages/mcp || s=$?
[ "$s" -eq 1 ] || fail "a local path or 'spikes' in packages/mcp (git grep exit $s)"

# 8. 의존성 (단계 0부터)
if atleast 0; then
  node -e '
    const p = require(process.argv[1]);
    const same = (a, b) => JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b).sort());
    const ok = same(p.dependencies, { "@erdmaker/core": "workspace:*", "@modelcontextprotocol/server": "^2.4.0", ajv: "^8.20.0" })
      && same(p.devDependencies, { "@modelcontextprotocol/client": "^2.4.0" })
      && p.private === true && p.license === "Apache-2.0" && p.type === "module";
    process.exit(ok ? 0 : 1);' "$PWD/packages/mcp/package.json" ||
    fail "packages/mcp/package.json: dependencies, private, license or type"
  if atleast 6; then want='dist/bin.js'; else want='none'; fi
  node -e '
    const b = require(process.argv[1]).bin;
    const got = b === undefined ? "none" : JSON.stringify(b) === JSON.stringify({ "erdmaker-mcp": "dist/bin.js" }) ? "dist/bin.js" : "other";
    process.exit(got === process.argv[2] ? 0 : 1);' "$PWD/packages/mcp/package.json" "$want" ||
    fail "packages/mcp/package.json: bin is not $want"
  v=$({ grep -oE '@modelcontextprotocol/(server|client|core)@[0-9][0-9A-Za-z.+-]*' pnpm-lock.yaml || true; } |
    LC_ALL=C sort -u | tr '\n' ' ')
  [ "$v" = '@modelcontextprotocol/client@2.4.0 @modelcontextprotocol/core@2.4.0 @modelcontextprotocol/server@2.4.0 ' ] ||
    fail "SDK versions in pnpm-lock.yaml: '$v'"
  if atleast 1; then
    git diff --quiet HEAD -- pnpm-lock.yaml || fail "pnpm-lock.yaml changed after phase 0"
    n=$(git rev-list --count "$base"..HEAD -- pnpm-lock.yaml)
    [ "$n" -eq 1 ] || fail "pnpm-lock.yaml changed in $n commits since the base, not 1"
  fi
  pnpm install --frozen-lockfile --offline > "$t/install.log" 2>&1 ||
    { tail -n 20 "$t/install.log" >&2; fail "pnpm install --frozen-lockfile --offline"; }
fi

# 9. 빌드, 테스트(pnpm test와 같은 설정에 JSON 보고서), 수, 린트, 형식
cat > "$t/counts.cjs" << 'EOF'
// 파일마다의 하한(단계, 통과 수). 단계의 하한은 이 표의 합이다.
const FILES = {
  'packages/mcp/src/package.test.ts': [0, 4],
  'packages/mcp/src/sdk.test.ts': [0, 7],
  'packages/mcp/src/changeset/envelope.test.ts': [1, 25],
  'packages/mcp/src/changeset/ids.test.ts': [1, 8],
  'packages/mcp/src/changeset/store.test.ts': [1, 12],
  'packages/mcp/src/changeset/record.test.ts': [1, 18],
  'packages/mcp/src/changeset/run.test.ts': [1, 8],
  'packages/mcp/src/boundary.test.ts': [1, 6],
  'packages/mcp/src/schemas/schemas.test.ts': [2, 15],
  'packages/mcp/src/schemas/check.test.ts': [2, 12],
  'packages/mcp/src/errors.test.ts': [2, 18],
  'packages/mcp/src/server.test.ts': [3, 12],
  'packages/mcp/src/model.test.ts': [3, 24],
  'packages/mcp/src/read.test.ts': [3, 34],
  'packages/mcp/src/matrix-read.test.ts': [3, 56],
  'packages/mcp/src/edit.test.ts': [4, 44],
  'packages/mcp/src/commands.test.ts': [4, 20],
  'packages/mcp/src/c3.test.ts': [4, 12],
  'packages/mcp/src/apply.test.ts': [4, 18],
  'packages/mcp/src/auto-apply.test.ts': [4, 8],
  'packages/mcp/src/state.test.ts': [4, 6],
  'packages/mcp/src/record-flow.test.ts': [4, 14],
  'packages/mcp/src/limits.test.ts': [4, 4],
  'packages/mcp/src/matrix-edit.test.ts': [4, 73],
  'packages/mcp/src/validate-model.test.ts': [5, 18],
  'packages/mcp/src/check-naming.test.ts': [5, 12],
  'packages/mcp/src/generate-ddl.test.ts': [5, 14],
  'packages/mcp/src/stale-all.test.ts': [5, 13],
  'packages/mcp/src/matrix-check.test.ts': [5, 33],
  'packages/mcp/src/main.test.ts': [6, 6],
  'packages/mcp/src/bin.test.ts': [6, 14],
  'packages/mcp/src/scenario.test.ts': [6, 14],
  'packages/mcp/src/same-result.test.ts': [6, 20],
  'packages/mcp/src/large.test.ts': [6, 3],
};
// AC마다 [닫는 단계, 셀 수 있는 파일(1장 AC 표의 둘째 칸)]. 다른 기능의 같은 번호는 세지 않는다.
const S = 'packages/mcp/src/';
const AC = {
  '01': [6, ['scenario']],
  '02': [4, ['edit']],
  '03': [6, ['boundary', 'schemas/schemas', 'commands', 'same-result', 'scenario']],
  '04': [4, ['c3']],
  '05': [4, ['edit']],
  '06': [4, ['auto-apply']],
  '07': [4, ['apply']],
  '08': [4, ['apply']],
  '09': [4, ['edit']],
  '10': [5, ['validate-model']],
  '11': [4, ['state']],
  '12': [6, ['large']],
  '13': [6, ['bin', 'main']],
  '14': [6, ['bin']],
  '17': [5, ['generate-ddl', 'check-naming', 'validate-model']],
  '18': [4, ['record-flow']],
  '19': [4, ['limits']],
  '20': [5, ['validate-model', 'check-naming', 'generate-ddl']],
  '21': [4, ['apply']],
  '22': [4, ['apply']],
  '23': [4, ['record-flow']],
  '24': [5, ['validate-model']],
  '25': [5, ['check-naming', 'generate-ddl', 'validate-model']],
  '26': [5, ['stale-all']],
};
const ALLOWED = Object.fromEntries(
  Object.entries(AC).map(([ac, [, names]]) => [ac, new Set(names.map((x) => `${S}${x}.test.ts`))]),
);
const BASE = { files: 166, passed: 5539, skipped: 3 };
const fs = require('fs');
const [reportPath, stage, recordPath] = process.argv.slice(2);
const fail = (m) => { console.error(`gate ${stage}: ${m}`); process.exit(1); };
const root = process.cwd() + '/';

// 파일마다의 통과 수, 그 AC의 파일에서만 센 AC마다의 통과 수, 이 기능의 다른 파일에 붙은 태그
function tally(testResults) {
  const perFile = {};
  const perAC = {};
  const misplaced = [];
  for (const f of testResults) {
    const rel = f.name.startsWith(root) ? f.name.slice(root.length) : f.name;
    let p = 0;
    for (const a of f.assertionResults) {
      if (a.status !== 'passed') continue;
      p += 1;
      const name = [...(a.ancestorTitles ?? []), a.title].join(' ');
      for (const ac of new Set([...name.matchAll(/\bAC-(\d\d)\b/g)].map((m) => m[1]))) {
        if (ALLOWED[ac]?.has(rel)) perAC[ac] = (perAC[ac] ?? 0) + 1;
        else if (rel.startsWith('packages/mcp/')) misplaced.push(`${rel}: AC-${ac}`);
      }
    }
    perFile[rel] = p;
  }
  return { perFile, perAC, misplaced };
}

// 셈기의 자기 시험: 코어의 같은 번호는 세지 않고, 이 기능의 다른 파일에 붙은 태그는 걸린다
{
  const a = (titles, status = 'passed') => ({ status, ancestorTitles: titles.slice(0, -1), title: titles.at(-1) });
  const self = tally([
    { name: `${root}packages/core/src/command/history.test.ts`, assertionResults: [a(['AC-07 (가) model: x'])] },
    { name: `${root}${S}read.test.ts`, assertionResults: [a(['AC-07 낡은 변경안', 'x'])] },
    { name: `${root}${S}apply.test.ts`, assertionResults: [a(['AC-07 낡은 변경안', 'x']), a(['AC-08', 'y'], 'failed')] },
  ]);
  const got = JSON.stringify([self.perAC, self.misplaced]);
  const want = JSON.stringify([{ '07': 1 }, [`${S}read.test.ts: AC-07`]]);
  if (got !== want) fail(`AC counter self-test: got ${got}, want ${want}`);
}

const r = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const files = r.testResults.length;
const passed = r.numPassedTests;
const skipped = r.numPendingTests + r.numTodoTests;
const failed = r.numFailedTests;
console.error(`gate ${stage}: test files ${files}, passed ${passed}, skipped ${skipped}, failed ${failed}`);
if (failed !== 0) fail(`${failed} tests failed`);
if (skipped !== BASE.skipped) fail(`${skipped} tests skipped, not ${BASE.skipped}`);
const { perFile, perAC, misplaced } = tally(r.testResults);
if (misplaced.length > 0) fail(`AC tags outside their files: ${misplaced.slice(0, 10).join(', ')}`);
const n = stage === 'pre' ? -1 : Number(stage);
let wantFiles = BASE.files;
let wantPassed = BASE.passed;
for (const [path, [phase, min]] of Object.entries(FILES)) {
  if (phase > n) continue;
  wantFiles += 1;
  wantPassed += min;
  if ((perFile[path] ?? 0) < min) fail(`${path}: ${perFile[path] ?? 0} passed, want ${min} or more`);
}
if (stage === 'pre') {
  if (files !== BASE.files || passed !== BASE.passed) fail(`not the baseline (${BASE.files} files, ${BASE.passed} passed)`);
} else if (files < wantFiles || passed < wantPassed) {
  fail(`${files} files and ${passed} passed, want ${wantFiles} and ${wantPassed} or more`);
}
for (const [ac, [phase]] of Object.entries(AC)) {
  if (phase > n) continue;
  const want = ac === '26' ? 13 : 1;
  if ((perAC[ac] ?? 0) < want) fail(`AC-${ac}: ${perAC[ac] ?? 0} passed tests in its files, want ${want} or more`);
}
const now = { files, passed, perFile, perAC };
if (stage === '6') fs.writeFileSync(recordPath, JSON.stringify(now, null, 2) + '\n');
if (stage === '7') {
  if (!fs.existsSync(recordPath)) fail(`no ${recordPath}: run the stage 6 gate first`);
  const before = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  if (files < before.files || passed < before.passed) fail(`fewer tests than at stage 6 (${before.files} files, ${before.passed} passed)`);
  for (const [k, v] of Object.entries(before.perFile)) {
    if ((perFile[k] ?? 0) < v) fail(`${k}: ${perFile[k] ?? 0} passed, ${v} at stage 6`);
  }
  for (const [k, v] of Object.entries(before.perAC)) {
    if ((perAC[k] ?? 0) < v) fail(`AC-${k}: ${perAC[k] ?? 0} passed in its files, ${v} at stage 6`);
  }
}
EOF
# 셈기의 자기 시험을 빌드 전에 먼저 돌린다(보고서 없이: 자기 시험 뒤 보고서를 못 읽어 끝나야 한다)
s=0
node "$t/counts.cjs" "$t/no-report.json" "$stage" /dev/null 2> "$t/selfcount" || s=$?
if grep -q 'self-test' "$t/selfcount"; then fail "$(cat "$t/selfcount")"; fi
[ "$s" -ne 0 ] || fail "AC counter ran without a report"
rm -rf packages/core/dist packages/cli/dist packages/mcp/dist packages/web/dist
pnpm build || fail "pnpm build"
start=$SECONDS
pnpm exec vitest run --reporter=default --reporter=json --outputFile.json="$t/report.json" ||
  fail "tests failed"
echo "gate $stage: tests took $((SECONDS - start)) s" >&2
node "$t/counts.cjs" "$t/report.json" "$stage" "$PWD/$h/mcp-server-stage6-counts.json" ||
  fail "test counts (see the line above)"
pnpm lint || fail "pnpm lint"
pnpm validate:format > /dev/null || fail "pnpm validate:format"
out=$(find packages/core/dist packages/cli/dist packages/mcp/dist \
  \( -name '*.test.*' -o -name '*.dbtest.*' -o -path '*/testing/*' -o -path '*/fixtures/*' \) -print)
[ -z "$out" ] || fail "test files in dist: $out"

# 10. 실행 파일 (단계 6부터). 끝나지 않으면 30초 뒤 실패다
if atleast 6; then
  b=packages/mcp/dist/bin.js
  [ "$(head -n 1 "$b")" = '#!/usr/bin/env node' ] || fail "the first line of $b"
  cp -R format/v0/examples/shop "$t/shop"
  s=0
  timeout 30 node "$b" "$t/shop" < /dev/null > "$t/out" 2> "$t/err" || s=$?
  [ "$s" -ne 124 ] || fail "the bin did not end within 30 s after stdin closed"
  [ "$s" -eq 0 ] || fail "the bin exited $s on a closed stdin"
  [ ! -s "$t/out" ] || fail "the bin wrote to stdout"
  printf 'erdmaker-mcp: serving %s (auto-apply off)\n' "$t/shop" > "$t/want"
  cmp -s "$t/want" "$t/err" || fail "the start line: $(cat "$t/err")"
  [ ! -e "$t/shop/.erdmaker" ] || fail "the bin wrote .erdmaker without a call"
  s=0
  timeout 30 node "$b" "$t/shop" "$t/shop" < /dev/null > "$t/out" 2> "$t/err" || s=$?
  [ "$s" -ne 124 ] || fail "two folders: the bin did not end within 30 s"
  [ "$s" -eq 2 ] || fail "two folders: exit $s, not 2"
  [ ! -s "$t/out" ] || fail "two folders: stdout is not empty"
  printf 'Usage: erdmaker-mcp [<dir>] [--auto-apply]\n' > "$t/want"
  cmp -s "$t/want" "$t/err" || fail "two folders: $(cat "$t/err")"
fi

# 11. 문서 (단계 7)
if [ "$stage" = 7 ]; then
  for f in CLAUDE.md docs/planning.md docs/format-v0.md docs/stage1-backlog.md docs/specs/core-commands.md; do
    if git diff --quiet "$spec" -- "$f"; then fail "$f is not updated (FR-15)"; fi
  done
  grep -qF 'erdmaker-mcp' CLAUDE.md || fail "CLAUDE.md: no erdmaker-mcp"
  grep -qF '@modelcontextprotocol/server' CLAUDE.md || fail "CLAUDE.md: no SDK row"
  grep -qF '@modelcontextprotocol/server' docs/planning.md || fail "planning.md: no SDK row"
  grep -qF '.erdmaker/' docs/format-v0.md || fail "format-v0.md: no .erdmaker/"
  grep -qF 'mcp-server.md' docs/specs/core-commands.md || fail "core-commands.md: no link to the spec"
  pnpm exec prettier --check CLAUDE.md > /dev/null || fail "prettier --check CLAUDE.md"
fi

echo "gate $stage: passed" >&2
```

스크립트의 판단:

- **`kept`**: 코어, CLI, 웹, 형식, 루트 설정, CI, `packages/mcp/tsconfig.json`은 기준 커밋 그대로다. `packages/core` 전체를 보므로 "`packages/core/src` 아래의 변경이 하나도 없다"를 포함한다.
- **계획 밖의 변경(5)**: 기준 커밋과 지금의 작업 폴더·색인을 견주므로 **커밋한 변경도** 걸린다. `--no-renames`라 이름 바꾸기는 옛 경로와 새 경로가 둘 다 나온다. 허용은 `packages/mcp/`, `spikes/`(따로 6이 본다), 이 계획, 결정 기록, 단계 0부터 잠금 파일, 단계 7에 FR-15의 문서 다섯, 그리고 기준 커밋과 스펙 커밋 사이에 바뀐 파일(스펙, 분석, 결정 기록. 2가 그대로인지 본다)이다. 쓰기 전에 임시 저장소에서 스스로를 시험한다.
- **수(9)**: 셈기(`counts.cjs`)는 빌드 전에 자기 시험부터 돈다: 코어 파일의 `AC-07`은 세지 않고, `read.test.ts`에 붙은 `AC-07`은 "제자리 밖"으로 걸리며, `apply.test.ts`의 통과한 `AC-07`만 1로 센다(실패한 테스트는 세지 않는다). 자기 시험이 틀리면 관문이 실패한다. 그 뒤 보고서 하나를 읽어 (가) 실패 0과 건너뜀 3 (나) **이 기능의 파일에 붙은 `AC-<nn>`이 1장 AC 표의 그 AC의 파일 밖에 있으면 실패** (다) 표의 파일마다 통과 하한 (라) 파일 수와 통과 수가 기준선 + 표의 합 이상(`pre`는 기준선과 정확히 같다) (마) 그 단계까지 닫힌 AC마다 **그 AC의 파일에서** 이름에 `AC-<nn>`을 담은 통과 테스트가 1개 이상, AC-26은 `stale-all.test.ts`에서 13개 이상. 다른 기능(코어)의 테스트가 같은 번호를 달아도 세지 않는다 (바) 단계 6은 실제 수(거른 AC 수)를 `docs/handoff/mcp-server-stage6-counts.json`에 적고, 단계 7은 파일 수·통과 수·파일마다·AC마다 그보다 줄지 않았는지 본다. 단계의 하한: 0은 168파일·5,550, 1은 174·5,627, 2는 177·5,672, 3은 181·5,798, 4는 190·5,997, 5는 195·6,087, 6·7은 202·6,144(표의 합이고 스크립트가 셈한다).
- **실행 파일(10)**: 두 실행 모두 `timeout 30`. 124는 "stdin이 닫힌 뒤 끝나지 않음"으로 실패다.
- `pnpm exec vitest run`은 `pnpm test`(`vitest run`)와 같은 설정이다. 플래그와 보고서의 키(`testResults[].name`, `assertionResults[].status`·`ancestorTitles`·`title`, `numPassedTests`, `numPendingTests`, `numTodoTests`, `numFailedTests`)는 리뷰 1회차가 Vitest 5.1.2로 확인했다. `numTotalTestSuites`는 쓰지 않는다(안쪽 묶음까지 센다).

단계 2: 테스트 세 파일을 먼저 썼고 첫 실행에서 셋 다 가져올 모듈이 없어 파일째 실패했다. 구현 뒤 첫 실행에서 `schemas/check.test.ts`의 겹친 `kinds` 둘이 실패했다(Ajv의 실제 문구가 `## 0 and 1`. 기대값을 고쳤다). `text.ts`의 정규식에 쓰는 도구가 U+2028 등을 날글자로 넣어 파싱이 깨진 것을 이스케이프로 고쳤다. `errors.test.ts`의 `C:\\path` 글은 관문 7의 무늬에 걸려 `dir\\file`로 바꿨다. 나머지는 아래 변이(2.5의 일곱. (7)은 두 `kinds`를 따로)로 보았다. 변이는 스크립트로 넣고 적힌 파일 하나만 돌린 뒤 되돌렸다.

| 변이(단계 2)                                                         | 실패한 테스트                                                                                                                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2.5 (1) `attributes.items`에서 `before`를 빼지 않음                  | `schemas/schemas.test.ts`의 "create_entity attributes.items without primaryKey is attribute.create without type, entity and before"                          |
| 2.5 (2) `COMMON_DEFS.dbms`의 `pattern`을 뺌                          | `schemas/schemas.test.ts`의 "the common definitions equal the $defs …" 외 둘(펼친 `physicalTypes`)                                                         |
| 2.5 (3) `strict: false`를 뺌                                         | `schemas/check.test.ts`의 "nothing is written to the console while the checker is made and used"                                                            |
| 2.5 (4) 문구를 Ajv가 준 차례의 첫 것으로                             | `schemas/check.test.ts`의 "of two errors the first in code unit order …", "many-to-many with cardinality.parent …", "default: [1] …"                         |
| 2.5 (5) `… <n> more`를 잘린 `issues`에서 셈                          | `errors.test.ts`의 "150 issues: …", "\"… <n> more\" counts from issueTotal …"                                                                               |
| 2.5 (6) 도구 스키마에 `$defs`를 둠                                   | `schemas/schemas.test.ts`의 "<도구>: no $ref and no $defs anywhere" 13개                                                                                     |
| 2.5 (7) `search_model.kinds`의 `uniqueItems`를 뺌                    | `schemas/check.test.ts`의 "repeated kinds of search_model"                                                                                                  |
| 2.5 (7) `check_naming.kinds`의 `uniqueItems`를 뺌                    | `schemas/check.test.ts`의 "repeated kinds of check_naming"                                                                                                  |

2.5 (4)에서 계획이 꼽은 `{ name: 3, bogus: 1 }`은 그 변이에 걸리지 않는다: Ajv가 `additionalProperties`의 오류를 `properties`의 것보다 먼저 내서 차례가 우연히 같다. 그래서 Ajv의 차례와 코드 단위 순이 다른 사례(`list_entities { subjectArea: 'Bad', limit: 0 }`)를 더했고 그 테스트가 잡는다.

### 시간

기준은 겹치지 않은 143초(리드의 `pre`)다. 아래는 목표이고, 단계 4와 6에서 같은 설정(기본 작업자 수, 다른 일과 겹치지 않음)으로 재어 7장에 적고 이 표를 잰 값으로 고친다.

| 단계 | 새 테스트 파일                                                                                   | 더하는 시간(목표)              | 근거                                                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------ | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `package`, `sdk`                                                                                 | 약 1초                         | Ajv 컴파일 하나, 메모리 연결 몇 번                                                                                                                                            |
| 1    | `changeset/*` 다섯, `boundary`                                                                   | 약 2초                         | 예제 모델을 코어로 몇십 번 읽는다                                                                                                                                             |
| 2    | `schemas/*` 둘, `errors`                                                                         | 약 2초                         | Ajv로 13개 컴파일, CLI의 `oneLine`과 1만 글자 견주기                                                                                                                          |
| 3    | `server`, `model`, `read`, `matrix-read`                                                         | 약 4초                         | 호출 약 160번 × 예제 읽기                                                                                                                                                     |
| 4    | `edit`, `commands`, `c3`, `apply`, `auto-apply`, `state`, `record-flow`, `limits`, `matrix-edit` | 약 8초                         | 호출 약 330번, `limits`의 이분 탐색과 명령 1,000개, `matrix-edit`의 1 MB 입력 셋                                                                                              |
| 5    | `validate-model`, `check-naming`, `generate-ddl`, `stale-all`, `matrix-check`                    | 약 4초                         | 호출 약 120번                                                                                                                                                                 |
| 6    | `main`, `bin`, `scenario`, `same-result`, `large`(처음에는 셋)                                   | 약 15초(벽시계, 어림)          | 자식 프로세스 약 12개(약 3초), 같은 결과 약 25행(약 3초), 큰 모델 한 파일(호출 약 1.15초 × 4·8·7쪽과 모델 만들기 하나. 처음 판은 세 파일이었다. 작업자가 CPU를 나눠 쓰므로 벽시계의 이득이 작을 수 있다) |
| 합   | 36개(도우미는 `src` 밖이라 세지 않는다)                                                          | 약 36초 → `pnpm test` 약 179초 | 목표는 +40초(2장 13)                                                                                                                                                          |

관문 한 번은 빌드, 테스트, 린트, 형식, 설치 확인을 합쳐 약 5분이다(테스트 시간과 따로 적는다). `*.perf.test.ts`는 더하지 않는다.

### AC별 확인 (단계 7)

| AC                                    | 확인                                                                                                                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01~AC-14, AC-17~AC-26 (AC-15 빼고) | 관문 `stage=7`의 9(마): AC마다 **그 AC의 파일에서** 이름에 `AC-<nn>`을 담은 통과 테스트가 1개 이상(AC-26은 13개 이상), 다른 파일에 붙은 태그 없음(나), 단계 6의 거른 수보다 줄지 않음(바) |
| AC-15                                 | 4장 7.4(리드). 결정 기록에 날짜, 버전, 도구의 차례                                                                                                                                        |
| AC-16                                 | `bash docs/handoff/mcp-server-gate.sh 7`이 종료 0                                                                                                                                         |

## 6. 위험과 대응

| #   | 위험                                                                                                                                             | 가능성 | 대응                                                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **SDK v2의 API가 분석이 본 것과 다르다**(처리기의 `ctx`, `registerTool`의 인자, `ctx.mcpReq.envelope`의 타입). 2.4.0에 이미 2026-07-28 길이 있다 | 낮음   | 이름의 자리는 리뷰 1회차가 확인했다(2장 6). 잠금 파일이 2.4.0을 고정하고 관문이 본다. 단계 0의 `sdk.test.ts`가 쓸 길을 먼저 돌린다. 다르면 구현자 규칙 6                                                                                                 |
| 2   | **공장 함수가 한 연결에서 두 번 불린다**(`server/discover` 뒤 `initialize`)                                                                      | 중간   | 맵과 대기열은 `createServer`의 클로저에 하나씩. `state.test.ts`(인스턴스 둘)와 `main.test.ts`(공장을 두 번 불러도 상태가 하나)가 본다                                                                                                                    |
| 3   | **Claude Code가 조건 키워드가 든 스키마를 받지 못한다**                                                                                          | 중간   | AC-15(7.4)에서 본다. 받지 못하면 7.5. 단계 3의 등록이 "낼 스키마"와 "검사할 스키마"를 한 곳에서 고르게 둔다                                                                                                                                              |
| 4   | **Ajv의 ESM 가져오기**: 기본 내보내기는 draft-07 클래스다                                                                                        | 낮음   | `import { Ajv2020 } from 'ajv/dist/2020.js'`(코어와 같다). `boundary.test.ts`가 기본 진입점을 막고 `package.test.ts`가 풀리는지 본다                                                                                                                     |
| 5   | **`bin`의 풀림과 끝**                                                                                                                            | 낮음   | 관문의 10이 빌드한 파일로 첫 줄, 닫힌 stdin(30초 한도), 사용법을 본다. `bin.test.ts`는 실패해도 자식을 죽인다                                                                                                                                            |
| 6   | **두 `FileNotFoundError`**                                                                                                                       | 중간   | 2장 5. 도우미(`testing/files.ts`, `testing/fs.ts`)가 언제나 빌드한 코어의 어댑터를 안쪽에 둔다. `guardAdapter`는 거부한 값을 바꾸지 않는다(2장 24)                                                                                                       |
| 7   | **`io`와 `internal`을 잘못 가른다**: 오류의 클래스로 가르거나, 코어가 어댑터의 거부를 자기 오류로 바꿔 던져 출처를 잃는다                        | 중간   | 2장 24(리드가 정했다): 거부가 어디서 왔는지로 가르고 `cause` 사슬을 본다. 행렬의 `io`(거부하는 어댑터)와 `internal`(이상한 값을 돌려주는 어댑터) 열세 행씩, `server.test.ts`의 `guardAdapter`가 본다. 출처를 알 수 없는 코어 오류를 만나면 구현자 규칙 8 |
| 8   | **Ajv의 `uniqueItems`와 코어의 비공개 키워드의 차이**                                                                                            | 낮음   | 알려진 구현의 차이로 둔다(2장 23). 도구 스키마에서 걸리는 곳은 `kinds` 둘이고 단계 2.2가 본다                                                                                                                                                            |
| 9   | **`pnpm test`가 40초 넘게 는다**                                                                                                                 | 중간   | 2장 11·13. 단계 4·6에서 잰다. 넘으면 겹치는 사례와 모델 만들기를 줄이고 알린다                                                                                                                                                                           |
| 10  | **stdin을 닫을 때 처리 중인 요청은 답이 없다**, SDK가 막은 요청의 답이 먼저 나간다                                                               | 낮음   | `bin.test.ts`는 답을 모두 받은 뒤 닫고 `id`로 짝짓는다                                                                                                                                                                                                   |
| 11  | **스펙의 수가 구현과 다르다**(D.11, 999,957, B.1의 11)                                                                                           | 낮음   | 구현자 규칙 3                                                                                                                                                                                                                                            |
| 12  | **변경안과 모델을 쓰는 사이의 실패**(스펙 8장)                                                                                                   | 낮음   | 스펙이 정한 것(AC-22)만 본다                                                                                                                                                                                                                             |
| 13  | **비공개 정보가 저장소에 든다**                                                                                                                  | 낮음   | 관문의 7. 테스트는 예제와 합성 모델만 쓴다                                                                                                                                                                                                               |
| 14  | **AC 번호가 다른 기능의 테스트와 겹친다**(코어의 `history.test.ts`에 `AC-07`)                                                                    | 높음   | 관문이 AC마다 그 AC의 MCP 파일에서만 센다(2장 22, 리뷰 2회차 1). 셈기가 돌 때마다 자기 시험을 먼저 한다                                                                                                                                                  |

### 남은 확인 (아직 열린 것)

1. **잠금 파일의 꼴**: 단계 0 뒤 실제 잠금 파일에서 `@modelcontextprotocol/{server,client,core}@2.4.0`이 관문의 정규식에 맞게 적혔는지, `zod`가 `4.6.7`인지.
2. **오프라인 설치**: 단계 0 뒤 `pnpm install --frozen-lockfile --offline`이 이 컴퓨터의 저장소로 도는지. 안 되면 리드가 관문의 8에서 `--offline`을 뺀다.

## 7. 구현 기록

(구현하면서 적는다. 이 절의 변경은 각 단계의 커밋에 넣는다)

### 기준선과 단계별 수

| 단계 | 날짜       | 테스트 파일 | 통과  | 건너뜀 | `pnpm test`(초) | 비고                                    |
| ---- | ---------- | ----------- | ----- | ------ | --------------- | --------------------------------------- |
| pre  | 2026-12-01 | 166         | 5,539 | 3      | 143             | 리드. 리뷰 1회차 전의 스크립트로 돌렸다 |
| 0    | 2026-12-01 | 168         | 5,552 | 3      | 143             | 새 파일 둘: `package` 4, `sdk` 9 통과(하한 4·7). 관문 `gate 0: passed` |
| 1    | 2026-12-01 | 174         | 5,726 | 3      | 144             | 새 파일 여섯: `changeset/envelope` 58, `changeset/ids` 20, `changeset/store` 28, `changeset/record` 25, `changeset/run` 9, `boundary` 34 통과(하한 25·8·12·18·8·6). 관문 `gate 1: passed` |
| 2    | 2026-12-01 | 177         | 5,864 | 3      | 153             | 새 파일 셋: `schemas/schemas` 68, `schemas/check` 43, `errors` 27 통과(하한 15·12·18). 관문 `gate 2: passed` |
| 0·1 리뷰 | 2026-12-01 | 177         | 5,906 | 3      | 147             | 커밋 `465b99f`(단계 0·1 리뷰 대응) 뒤의 관문 2. 기록 셋과 ID 검사의 테스트 42개가 더해졌다. `gate 2: passed` |
| 3    | 2026-12-01 | 181         | 6,056 | 3      | 146             | 새 파일 넷: `server` 24, `model` 27, `read` 43, `matrix-read` 56 통과(하한 12·24·34·56). 관문 `gate 3: passed` |
| 4    | 2026-12-02 | 190         | 6,292 | 3      | 163             | 새 파일 아홉: `edit` 46, `commands` 23, `c3` 13, `apply` 18, `auto-apply` 8, `state` 7, `record-flow` 16, `limits` 4, `matrix-edit` 73 통과(하한 44·20·12·18·8·6·14·4·73). 관문 `gate 4: passed` |
| 5    | 2026-12-02 | 195         | 6,433 | 3      | 164             | 새 파일 다섯: `validate-model` 26, `check-naming` 16, `generate-ddl` 17, `stale-all` 14, `matrix-check` 33 통과(하한 18·12·14·13·33). 관문 `gate 5: passed` |
| 6    | 2026-12-02 | 202         | 6,524 | 3      | 165             | 새 파일 일곱: `main` 24, `bin` 19, `scenario` 17, `same-result` 27, `large-list` 1, `large-naming` 1, `large-ddl` 1 통과(하한 6·14·14·20·1·1·1). AC-01·03·12·13·14가 그 파일에서 통과. 관문 `gate 6: passed`(셋째 실행. 아래 "시간") |
| 6 리뷰 | 2026-12-02 | 200         | 6,572 | 3      | 156             | 커밋 `48c4f1e`(단계 6 리뷰 대응) 뒤 리드의 관문 6. 큰 모델 세 파일이 `large.test.ts` 하나가 되어 파일이 둘 줄었다. 이 수를 `docs/handoff/mcp-server-stage6-counts.json`에 적었다(관문 7이 견주는 기준) |
| 7    | 2026-12-02 | 200         | 6,572 | 3      | 176, 159        | 문서만 바꿨다. 수는 단계 6 리뷰 뒤와 같다. 관문을 두 번 돌려 둘 다 `gate 7: passed`(둘째는 계획의 기록까지 마친 최종 상태). 두 실행 모두 다른 리뷰 작업과 겹쳤다(부하 평균 4~6. 아래 "시간") |

### 정한 세부

- `io`와 `internal`의 가름(2장 24): 리드의 판정(2026-12-01). `io`는 어댑터 호출 자신이 거부한 값(또는 그것을 `cause`로 단 오류)뿐이고, 어댑터가 이상한 값을 돌려주어 코어가 던진 `TypeError`는 `internal`이다. `malformedList`에서 던지는 것은 `loadModel`과 `validateProject`다(리뷰 2회차: `entry.name.endsWith is not a function`). 행렬의 `internal` 행에서 도구마다 받은 문구를 여기 적는다.
- `testing/connect.ts`(단계 0): 0.3의 서명 그대로이고 기본 클라이언트 정보를 `DEFAULT_CLIENT_INFO`로 낸다. `call(name)`처럼 `args`를 주지 않으면 요청에 `arguments` 키가 없다(`sdk.test.ts`의 "인자 없음"이 이 길을 쓴다). `texts`는 `content`의 `text` 항목만 차례대로 모은다. `close()`는 클라이언트를 닫고 서버를 닫는다.
- `package.test.ts`(단계 0)가 컴파일하는 명령 스키마는 `attribute.create`다. 기본 설정의 `Ajv2020`이 이 스키마에서 엄격 모드 알림 둘(`allowUnionTypes`)을 쓰므로 `strict: false`를 빼면 테스트가 실패한다. 공통 스키마는 저장소의 `format/v0/schema/common.schema.json`을 읽어 `addSchema`로 준다. 컴파일한 검사기가 맞는 명령을 받고 `name`이 빠진 명령을 `must have required property 'name'`로 거부하는 것도 본다(Ajv 자신의 문구).
- `sdk.test.ts`(단계 0)는 0.5의 일곱에 둘을 더했다: 2장 6의 이름들이 풀린다(`CLIENT_INFO_META_KEY`가 `io.modelcontextprotocol/clientInfo`, 서버 뿌리의 `InMemoryTransport`, `serveStdio`, 클라이언트 뿌리의 `Client`·`InMemoryTransport`), `connect()`의 기본 클라이언트 정보가 `claude-code`/`2.1.333`. 모르는 도구는 `callTool`이 `code: -32602`인 오류로 거부된다(도구 결과가 아니다). SDK는 2장 6과 스펙 2장의 시제품 줄대로 돌았다(구현자 규칙 6에 걸린 것 없음).

- **단계 1의 세부**(결과를 바꾸지 않는 것. 권고 서명은 그대로이고 더한 것만 적는다):
  - `src/changeset/`의 파일은 4장의 열(`types`, `util`, `ids`, `paths`, `envelope`, `store`, `record`, `run`, `save`, `index`) 그대로다. `paths.ts`에 `changesetsDir(modelDir)`(`<모델>/.erdmaker/changesets`)를 더했고 `index.ts`가 그것도 낸다. `util.ts`의 `normalizePath`는 내보내지 않는다(`joinPath`만).
  - `parseChangeset`: 키가 있는지는 `Object.hasOwn`으로 본다. 그래서 파일에 적힌 `"__proto__"`는 표에 없는 키다(`unknown key "__proto__"`). `version`의 값은 `JSON.stringify`로 적는다(`null`은 `null`). `generated`·`generatedKeys`는 표의 차례에서 배열인지만 보고, 항목은 표의 키를 다 본 뒤 `generated`의 앞에서부터, 다음에 `generatedKeys`의 앞에서부터 본다. 항목은 "네(셋) 키만 있고 모두 글"인 객체여야 한다. 지난 값은 고치지 않고 그대로 돌려준다.
  - `serializeChangeset`: `generated`·`generatedKeys`가 `undefined`로 와도 `[]`로 쓴다(FR-03 "언제나 쓴다". 서버의 쓰는 길은 언제나 둘을 준다). `author`는 받은 키 순서 그대로 쓴다(아래 "물은 것"의 1).
  - `chooseChangesetId`: 변경안 폴더를 한 번 나열해 이름(종류와 상관없이 `<id>.json`)이 있는지 보고, 시도마다 `random()`을 한 번 부르며 다섯 번까지다. `ChangesetIdError`의 `name`은 `ChangesetIdError`다. `internal`로 바꾸는 것은 단계 4다.
  - `replayChangeset`: 실행이 거부되면 기록을 보지 않는다. 성공한 결과의 `ids`는 코어의 `ids`(없으면 `[]`)다. `createEditor`가 던지는 것(모양이 틀린 모델)은 그대로 던진다.
  - `recordGenerated`·`recordGeneratedKeys`: 같은 `id`의 엔터티가 둘 이상이면 "읽은 모델의 어느 그 `id` 엔터티"로 본다(스펙의 "같은 엔터티(`id`)"). 결과 모델에 같은 `id`의 엔터티가 둘이라 같은 항목이 두 번 나오면 지우지 않고 둘 다 적는다(코어가 검증 오류로 두는 모델의 일이다).
  - 2장 24의 `guardAdapter`는 단계 1의 할 일 목록에 없어 넣지 않았다. 단계 3·4가 `src/changeset/store.ts`에 더한다(`.writeText(`·`.remove(`의 자리가 그 파일이라 경계 테스트는 그대로다).
  - 테스트 도우미: `testing/files.ts`는 1.1의 다섯에 `readAll(fs, dir?)`(어댑터의 `list`·`readText`로 모든 파일을 경로 순으로 읽는다)을 더했다. `exampleCopy`는 코어 소스의 `exampleFiles()`를 상대 경로(`../../core/src/testing/example.js`)로 가져온다. `D6_TEXT`는 부록 D.6의 줄을 배열로 옮겨 `\n`으로 이은 것이다(1,484바이트를 테스트가 센다). `testing/fs.ts`의 `countingFs`는 `counts`(메서드마다), `calls`(`<op> <path>`의 차례), `total()`을 낸다. `forbiddenFs`는 `readText`·`list`를 세고 안쪽을 부르지 않고 거부한다.
  - `boundary.test.ts`의 판정기: 줄 머리의 `import`·`export`에서 따옴표나 `;` 없이 닿는 `from '<x>'`, 줄 머리의 `import '<x>'`, 어디서든 `import(`를 읽는다(글 안의 `from "…"`은 지정자가 아니다. 처음 판이 오류 문구의 `migrated from "${parentAttribute}"`를 지정자로 읽어 고쳤다). 글자가 아닌 `import(…)`는 걸린다. `yaml`은 `'yaml'`과 `"yaml"` 둘을 찾는다. `src/changeset/`의 열 파일과 `index.ts`가 보이는지도 본다(빈 목록으로 헛돌지 않게).

- **단계 2의 세부**(결과를 바꾸지 않는 것. 권고 서명은 그대로이고 더한 것만 적는다):
  - 파일은 2.4의 열 그대로다(`src/text.ts`, `src/errors.ts`, `src/schemas/{common,expand,tools,check}.ts`). `deepFreeze`는 `src/schemas/common.ts`에 두었다(`expand.ts`와 서로 가져오지 않게).
  - `COMMON_DEFS`는 `common.schema.json`의 `$defs`를 `description`까지 글자 그대로 옮겼고 얼려 있다. `expandRefs`는 `urn:erdmaker:format:0.1:common#/$defs/<이름>`과 `#/$defs/<이름>` 밖의 `$ref`에 던진다. 언제나 새 사본을 만든다.
  - `src/schemas/tools.ts`가 `TOOL_NAMES`(부록 A의 차례), `SEARCH_KINDS`, `NAMING_KINDS`, `PAGE_SIZES`(도구마다 `{ max, default }`), `DDL_LINES`(`{ max: 2000, default: 500 }`)도 낸다(단계 3·5가 쓴다). `toolInputSchemas()`는 처음 부를 때 한 번 만들고 끝까지 얼린다.
  - 스키마의 모양: 편집 셋은 명령 스키마를 펼친 것의 키 차례(`type`, `additionalProperties`, `required`, `properties`, 그리고 `not`·`allOf`) 그대로이고 `properties`는 명령의 필드, 덧필드(`attributes`·`primaryKey`), 봉투(`model`, `changeset`, `newChangeset`, `title`, `description`)의 차례다. 나머지 아홉은 `{ type, additionalProperties, required?, properties }`이고 `required`는 비면 없다. `properties`는 도구의 필드, `limit`·`cursor`, `model`·`changeset`의 차례다. ID인 필드(`changeset` 포함)는 공통 정의 `id`를 펼친 것에 서버의 설명을 단 것이다. `limit`·`startLine`·`maxLines`에는 JSON Schema의 `default`(부록 A의 기본값)를 적었다(주석 키워드라 검사에 상관없다). `generate_ddl.dialect`의 `enum`은 `Object.keys(ddlDialects)`(`mysql`, `postgresql`)다.
  - 필드 설명: 도구의 모든 맨 위 필드에 서버의 영어 설명을 단다(명령에서 온 필드도 코어의 설명을 서버의 것으로 덮는다. 동기화 테스트는 `description`을 빼고 견준다). `create_entity`의 `attributes` 항목의 필드도 `add_attribute`와 같은 설명이다. 그 아래 깊이는 코어·형식의 설명 그대로다.
  - `checkInput`은 스키마만 본다. FR-05의 1, `rename`의 덧규칙, `cursor`의 꼴은 단계 3·4의 처리기가 본다(그 차례는 아래 "물은 것"의 3). Ajv는 첫 호출에서 하나 만들고 13개를 그때 함께 컴파일한다.
  - `errors.ts`: `ToolFailure`(이름 `ToolFailure`, `message`는 몸통의 것). `errorResult`·`errorText`는 받은 몸통을 바꾸지 않고, 키를 FR-11 표의 차례로 놓고, 값이 없는 키와 **빈 `issues`**(그리고 그때의 `issueTotal`)를 뺀다(표의 "문제가 있을 때"). `issueTotal`은 몸통에 있으면 그 값, 없으면 자르기 전 `issues`의 수다. 글의 줄은 `\n`으로 잇고 끝에 줄바꿈이 없다. 줄의 차례는 첫 줄, 문제 20개, `… <n> more`, `rolenameNeeds`, `stale`의 끝 줄이다. `successResult`·`ddlResult`에는 `isError` 키가 없다.
  - `text.ts`의 `oneLine`, `MAX_MESSAGE`, `describeError`, `issueLine`, `ddlIssueLine`은 CLI의 것을 옮겨 적었다(`errors.test.ts`가 CLI 소스를 상대 경로 `../../cli/src/main.js`로 가져와 견준다. U+0000~U+3000 하나씩과 앞뒤 글자를 붙인 것).
  - Ajv 자신의 문구로 받은 것(스펙이 꼴만 정한 것): `/kinds must NOT have duplicate items (items ## 1 and 0 are identical)`(단계 2에서는 `## 0 and 1`이었다. 2단계 리뷰 대응으로 `kinds`의 항목에 `type: 'string'`을 단 뒤의 문구다. 아래 "2단계 리뷰 대응"), `/limit must be <= 500`, `/limit must be >= 1`, `/limit must be integer`, `/query must NOT have fewer than 1 characters`, `/name must NOT have more than 1000 characters`, `/model must NOT have more than 4096 characters`, `/changeset must match pattern "^[a-z0-9][a-z0-9_-]{0,62}$"`, `/cursor must be string`, `/kinds must NOT have fewer than 1 items`, `/kind must be equal to one of the allowed values`.

- **단계 3의 세부**(결과를 바꾸지 않는 것. 권고 서명과 다른 것과 더한 것만 적는다):
  - 파일: `src/server.ts`, `src/queue.ts`, `src/instructions.ts`, `src/model.ts`, `src/paging.ts`, `src/tools/define.ts`, `src/tools/read.ts`, `src/index.ts`는 3장의 열 그대로다. 더한 것: `src/input.ts`(`inputProblem(tool, input)`: `checkInput`의 스키마 문구가 먼저이고, 없으면 서버의 덧규칙을 부록 C.2의 차례로 본다. 리드의 답 6. 덧규칙은 `changeset and newChangeset …`, `rename`의 셋, `cursor`의 다섯이고 편집 도구의 것도 지금 들어 있다. 그 단언은 단계 4의 `c3`·`edit`이 한다), `src/tools/descriptions.ts`(도구 13개의 영어 설명을 한 곳에). `src/random.ts`는 단계 4의 열에 있지만 `createServer`의 기본 `random`이 그것이라 이 단계에서 만들었다(`randomHex6`. 경계 테스트의 `node:crypto` 한 곳 그대로).
  - `ToolDefinition.run`은 언제나 `CallToolResult`를 돌려준다(권고의 `Record | CallToolResult` 대신. 읽기 도구는 `successResult`를 스스로 부르고 단계 5의 `generate_ddl`은 `ddlResult`를 부른다). 처리기가 던지는 `ToolFailure`는 `errorResult`, 그 밖은 2장 24의 가름이다. 처리기가 아직 없는 여덟은 `server.ts`의 `notYet`이 만든다(임시 동작 1).
  - 처리 한 번: 대기열 안에서 `fs.startCall()` → `inputProblem`(어댑터를 부르지 않는다) → `tool.run` → 잡은 것의 가름. `io`·`internal`의 `message`는 `describeError(잡은 값)`(500 코드 포인트)이고 `internal`만 `console.error(oneLine('Unexpected error in <도구>: <문구>'))` 한 줄을 쓴다. **(3단계 리뷰로 고침)**: 위 문장은 처음 판이다. 지금은 `startCall`, `inputProblem`, `tool.run`이 모두 한 `try` 안이고, 잡은 값의 가름(`failure`)도 자기 `try` 안에서 한다. 가름이 던지면(`instanceof`가 던지는 폐기된 Proxy, 트랩이 던지는 Proxy) `{ code: 'internal', message: 'unknown error' }`이고, stderr 줄은 마지막 몸통의 `message`로 `internal`일 때만 쓴다. 그래서 처리기는 어떤 값을 잡아도 던지지 않는다. `changeset`을 준 호출의 도구 오류는 `issues`에서 `line`·`column`을 뺀다(`model.ts`의 `placeless`를 내보냈다. 리드의 판정: 부록 B를 글자대로. `model-unreadable` 포함).
  - `guardAdapter`(`src/changeset/store.ts`): 네 메서드를 `async` 감싸개로 넘겨 어댑터가 동기로 던진 것도 거부로 적는다. 기록은 `Set`이고 `startCall()`이 새것으로 바꾼다(호출은 대기열에서 하나씩이라 하나로 된다). `rejectedByAdapter`는 값 자신, 다음에 `cause` 키가 있는 동안 그 사슬을 32단계까지 본다(고리는 거기서 끝난다. `cause`를 읽다 던지면 거짓). `src/changeset/index.ts`가 `guardAdapter`와 `GuardedAdapter`를 낸다. **(3단계 리뷰로 고침)**: `'cause' in at`도 그 `try` 안이다(처음 판은 `in`이 밖이라 `has` 트랩이 던지는 Proxy나 폐기된 Proxy에서 던졌다). 다른 realm(코어의 다른 빌드)의 `FileNotFoundError`가 `model.yaml`에서 오면 `openModel`의 `instanceof`가 알아보지 못해 그 값은 어댑터의 거부로서 `io`다(코어 자신의 `instanceof`와 같은 판단. 2장 5의 까닭).
  - `src/model.ts`가 권고 밖으로 더 내는 것: `changesetNotFound(fs, picked, head)`(단계 4의 `No open changeset …`도 이것을 쓴다), `readChangeset(fs, opened, id)`, `staleFailure(id, replay)`, `seeModel(fs, input)`(고르기 → 읽기 → 보기를 한 번에. `head`가 결과의 `model`), 타입 `ModelHead`·`Seen`. `View.positions`의 타입은 `LoadResult['positions']`다(코어가 `FilePositions`를 내지 않는다).
  - `openModel`: `loadModel`이 `FileNotFoundError`를 던지면 `model.yaml is missing`(`issues` 없음), 매니페스트가 없으면 `issues`가 `<폴더>/model.yaml`인 문제(읽은 그대로라 `line`·`column`이 있다)이고 문구는 그 첫 것이다. `reservedFiles`는 `listReservedFiles`의 답과 `loadModel`의 문제 가운데 **오류**의 `file`을 합쳐 겹침 없이 코드 단위 순으로 둔다(주석 경고의 파일은 모델에 든 파일이라 넣지 않는다). 변경안이 없는 읽기 도구도 `openModel`에서 `listReservedFiles`를 부른다(권고대로 언제나).
  - `changeset-not-found`는 대기 중인 것이 없어도 `changesets: []`를 싣는다(FR-11 표의 "있는 때"). 얹은 보기의 `issues`는 `loadModel`의 것과 편집기의 것 모두 `line`·`column`을 뺀 사본이다.
  - 읽기 도구: 엔터티 행의 `name`도 값이 없으면 키를 뺀다(스키마상 언제나 있다). `get_entity.subjectAreas`는 겹침을 지우지 않는다(같은 ID의 주제영역 둘이면 두 번). `get_subject_area`의 `missing`은 주제영역에 적힌 차례 그대로다. `search_model`은 사전 파일을 읽은 차례로 단어 → 용어 → 도메인을 보고, 정렬은 "같음", `SEARCH_KINDS`의 자리, 엔터티 ID, ID의 안정 정렬이다(모두 같으면 모델의 차례). `lookup_term.domains`의 키 차례는 후보에 처음 나온 차례다.
  - `instructions`: 부록 E.3의 줄을 공백으로 이은 한 문단이다. 자동 적용이 켜지면 `these do not change the model files.`부터 `then validate_model.`까지를 `these write the model files at once (auto-apply is on). Call validate_model after editing.`로 바꾼다(E.3의 "대신 … 로 바꾼다"에 `validate_model`을 부를 곳을 남겼다. 글자는 구현이 정한다).
  - 등록: `fromJsonSchema(listedSchema(도구), 모두 받는 검사기)`. `listedSchema`는 지금 `toolInputSchemas()`의 것이고 `checkInput`이 컴파일하는 것과 같은 객체다(6장 위험 3의 자리). 얼린 스키마를 SDK에 넘겨도 `tools/list`가 그대로 냈다.
  - 행렬의 `internal` 행에서 받은 문구: 읽기 다섯 모두 `entry.name.endsWith is not a function`(1장의 값과 같다).
  - 테스트 도우미: `testing/connect.ts`에 `FIXED`(`now`, `random`), `Served`(연결과 어댑터), `serve(files | fs, options?, info?)`. `testing/fs.ts`에 `malformedListFs(inner, dir)`. `testing/fixtures.ts`에 1장의 이름(`emptyFs`, `twoCopies`, `brokenManifestA`, `withPending`, `brokenChangeset`, `idCollision`, `listDenied`, `malformedList`, `duplicateEntities`, `duplicateSubjectAreas`)과 `unreadableEntityFiles`(단계 5의 `unreadableEntity`의 파일), 그리고 `changesetText`, `changesetFile`, `handChangeset`, `COLLISION_ID`(`collide`), `over(files)`, 파일만 내는 `*Files`. 픽스처는 모두 세는 어댑터(`countingFs`)를 돌려주어 "쓴 파일 없음"을 센다. `withPending`은 `reversedFs`를 거쳐 서버가 스스로 정렬해야 통과한다(메모리 어댑터의 나열은 이미 정렬돼 있다). `idCollision`은 빌드한 코어의 명령과 `writeChanges`로 `delivery`(D.4)와 밖의 `ord_no`를 쓴 파일에 손으로 쓴 변경안 `collide`(관계와 `attribute.update`, `generated` 하나)를 둔다. `hugeText`와 `tagColumnClash`는 쓰는 단계(4, 5)에서 더한다.
  - `matrix-read`의 자신의 행 가운데 `not-found` 셋은 `twoCopies`에 `model: 'a'`를 주어 부른다(모델을 준 길도 함께 지난다).

- **단계 4의 세부**(결과를 바꾸지 않는 것. 권고 서명과 다른 것과 더한 것만 적는다):
  - 파일: `src/tools/edit.ts`, `src/tools/apply.ts`, `src/pending.ts`, `src/client-info.ts`는 3장의 열 그대로다(`src/random.ts`는 단계 3에서 만들었다). `edit.ts`는 권고의 `Step`·`plannedCommands` 대신 `newCommands(tool, input, view, run)` 하나로 FR-06의 차례를 짠다: `run(commands)`가 "변경안의 명령 `C` + `commands`"를 읽은 모델의 새 편집기에서 실행하고(`runBatch`, `opened.reservedFiles`), 거부되면 `Refused`(그 묶음과 코어의 거부)를 던진다. 앞 명령의 ID가 필요한 단계(`create_entity`의 ①·②, `add_attribute`의 ①)마다 그 앞부분까지를 `run`하고, 끝에 `finish(commands)`가 한 번 돌려 `id`가 없던 명령에 `ids`를 적고, 적은 것이 하나라도 있으면 그 목록을 한 번 더 돌린다(최종 묶음). 적은 것이 없으면 마지막 실행이 최종 묶음이다. `id`가 이미 있는 명령도 단계의 실행을 건너뛰지 않는다(같은 결과다).
  - `editTools`와 `applyTool`은 `annotations` 없는 정의이고 `server.ts`가 `editAnnotations(autoApply)`·`APPLY`를 붙인다(읽기 다섯과 다른 꼴이지만 자동 적용에 따라 바뀌는 것이 편집 넷뿐이라서다).
  - **거부의 `command`**: 코어가 `index`를 준 거부에만 그 묶음의 `batch[index]`(ID를 적은 명령이면 적은 것)를 싣는다. `index`가 없는 거부(묶음 전체의 한도와 **`validation`**. 코어의 `validation`에는 `index`가 없다)에는 `command`가 없다(FR-04 "`index`가 없는 거부에는 `command`가 없다"를 글자대로 읽었다. 부록 C.3의 `validation` 세 줄도 `index`가 없다). `rolenameNeeds`는 `needed`인 항목이 하나도 없으면 키를 싣지 않는다. 묻는 보기는 `C`를 얹은 모델이고, `parentKey`·`id`는 준 것만 넘긴다.
  - **변경안 쓰기**: 새 변경안은 `{ version, model, createdAt, author, commands }`에 `title`·`description`(준 것만), `generated`, `generatedKeys`이고 `updatedAt`이 없다. 잇는 변경안은 읽은 봉투를 그대로 두고 `updatedAt`, `commands`, `generated`, `generatedKeys`(통째로 다시 읽은 것), 준 `title`·`description`만 바꾼다(`author`·`ext`는 그대로). `now()`는 쓰기 직전에 한 번 부르고 그 값으로 `createdAt`/`updatedAt`과 새 ID를 만든다. 열린 변경안의 맵은 쓰기가 끝난 뒤에 고친다(쓰기가 실패하면 맵은 그대로다).
  - **`author`**: `{ tool: 'erdmaker-mcp', toolVersion: SERVER_INFO.version, ...clientAuthor(봉투의 clientInfo, getClientVersion()) }`. `clientAuthor`는 봉투의 값이 객체이면 그것만 보고(글인 `name`·`version`만), 아니면 `initialize`의 것을 본다. 두 출처를 섞지 않는다.
  - **열린 변경안**(`model.ts`에 더한 `openChangeset`): 맵의 ID로 파일을 한 번 읽고, 없으면 맵에서 빼고 "없음"이다. 있으면 그 글을 `checkedChangeset`(단계 3의 `readChangeset`에서 검사 부분을 떼어 낸 것)으로 검사한다. 편집 도구와 `apply_changeset`이 함께 쓴다. `issueCounts`(FR-07 6의 셈)도 `model.ts`에 두었다.
  - **`apply_changeset`의 맵**: 변경안 파일을 지운 **뒤에** 그것이 이 모델의 열린 변경안이면 맵에서 뺀다. 지우기가 실패하면(`io`) 맵은 그대로다. 그래서 AC-22의 "다시 부르면"은 테스트에서 `changeset`을 주어 부른다(맵을 두는지 빼는지에 상관없이 같은 답이 나오는 길. 스펙은 "지운다 → 비운다 → 지우다 실패하면 io"의 차례만 적었다).
  - **`pending`**: 항목 객체의 동일성으로 `modified`를 가른다(2장 17). 키 차례는 `change`, `kind`, `id`(있을 때), `file`이다.
  - 코어에서 받은 문구(스펙에 없는 행렬의 행. 빌드한 코어를 직접 불러 받았고 테스트에 글자 그대로 적었다): `commands[0]: subject area "x" does not exist`, `commands[0]: subject area "sa_dup" is not unique in the model`, `commands[0]: attribute id "ord_no" is already used in entity "order"`, `commands[0]: relationship id "customer_places_order" is already used`, `commands[0]: entity "dup" is not unique in the model`, 엔터티 `tag`의 물리명 `ORDERS`는 `R11`(`entities/tag.yaml`, `/physical/name`). 행렬의 `internal` 행은 편집 넷과 `apply_changeset` 모두 `entry.name.endsWith is not a function`이다(1장의 값).
  - **예약 경로 사례 A**(4.2): 사전 파일 하나(`dictionary/standard.yaml`)를 `words: 3`으로 깨뜨린 사본에 `word.create`의 손으로 쓴 변경안을 적용하면 `written`이 `['dictionary/standard_2.yaml']`이고 깨진 파일은 바이트까지 그대로다(코어가 고른 경로). **사례 B**: `entities/delivery.yaml/x.txt`를 둔 사본에서 `create_entity { name: '배송', id: 'delivery' }`는 코어가 `id-taken`(`commands[0]: entity id "delivery" cannot be used: entities/delivery.yaml is already in use`, `index: 0`, `command`)으로 거부한다. 다른 파일 이름을 고르지 않는다.
  - 코어의 답에서 알게 된 것: `attributes` 없는 `entity.create`가 만든 엔터티 데이터에는 `attributes: []`가 있다(`result.entity`). PK `[dlvr_no]`인 `delivery`에 식별 관계를 이으면 PK가 `['dlvr_no', 'ord_no']`가 된다. 엔터티 `category`를 지우면 그 관계 둘, `product.yaml`(이주된 속성), `catalog`의 주제영역과 배치가 함께 바뀐다(`pending` 여섯 종류의 사례).
  - 테스트 도우미: `testing/fs.ts`에 `gatedFs(inner)`(`gate(path)`가 `{ reached, release() }`. 그 경로의 다음 `writeText` 하나를 잡는다), `faultyFs(inner)`(`failWrite`·`failRemove` 경로 모음. 거부는 `EACCES: permission denied, <open|unlink> '<path>'`), `deniedError`. `testing/fixtures.ts`에 `hugeText(n)`, `D_ID`, `D4`, `D5`, `PKLESS_DELIVERY`.
  - `limits.test.ts`의 이분 탐색은 파일마다 한 번만 돈다(약속을 모듈에 둔다). `state.test.ts`는 4.7의 여섯에 `createQueue`를 직접 부르는 사례 하나를 더했다(처리기가 던지지 않아 "실패 뒤 멈춤"이 서버로는 보이지 않는다. 단계 3과 같은 까닭이고, 4.12 (5)를 이 파일에서 잡기 위해서다).

- **단계 5의 세부**(결과를 바꾸지 않는 것. 권고 서명과 다른 것과 더한 것만 적는다):
  - 파일: `src/tools/check.ts`(`checkTools`: `validate_model`, `check_naming`, `generate_ddl`), `src/counts.ts`(`countModel`. 코어의 비공개 `countModel`과 같은 셈이고 `ModelCounts`는 코어의 공개 타입이다). `server.ts`의 `notYet`을 지웠다(임시 동작 1). 읽기 도구의 `paged`(쪽의 `total`, 목록, `nextCursor`)를 `src/tools/read.ts`에서 `src/paging.ts`로 옮겨 내보냈고(읽기 도구는 그것을 가져온다. 동작은 그대로), `model.ts`가 `noModel()`과 `shownDir`을 내보낸다(`pickModel`도 `noModel()`을 쓴다).
  - `validate_model`(`changeset` 없음): `model`을 주면 `pickModel`(`findModels`, `model-not-found`) 뒤에 `validateProject(fs, '')`를 한 번 부른다. 안 주면 `validateProject`만 부르고 그 `models`가 비면 `no-model`이다(`findModels`를 따로 부르지 않는다. 행렬의 `internal`은 `validateProject`가 던진 것이다). "그 폴더 아래 파일"은 `file`이 `<dir>/`로 시작하는 것이다(연 폴더 자신을 고르면 모두). `ab/model.yaml`은 `a` 아래가 아니다. `issues`는 거른 프로젝트 문제 다음에 고른 모델(들)의 `issues`를 `validateProject`가 준 차례 그대로 잇고 서버가 정렬하지 않는다. `models[]`의 `errors`·`warnings`는 그 모델의 `issues`만 센 것이다(프로젝트 문제는 맨 위의 `errors`·`warnings`에만 든다. 시제품과 같다). `ok`는 맨 위 `errors`가 0인 것이다.
  - `validate_model`(`changeset` 있음): `seeModel`의 보기에서 `issues`는 `View.issues` 그대로(읽을 때의 것 다음에 편집기의 것, 자리 없음), `models`는 그 모델 하나이고 `counts`는 `countModel(보기의 모델)`이다.
  - 관문(`check_naming`, `generate_ddl`): `View.issues`의 오류가 하나라도 있으면 `model-invalid`이고 `issues`는 **오류만**이다(경고는 싣지 않는다. FR-09 "그 오류를"). 경고만 있으면 지난다.
  - `check_naming`: `checkNaming(보기, View.positions)`(얹은 보기에는 `positions`가 없다). `kinds`는 코어의 차례를 그대로 두고 거른다(`kinds`의 차례로 묶지 않는다). `violationCount`는 거르기 전 전체에서 `unassessable`이 아닌 것의 수다. `rate`가 `null`이면 키가 없다.
  - `generate_ddl`: **`export-failed`의 `issues`는 `exportDdl`의 답의 `issues` 전부**(오류와 경고. FR-09 "`DdlIssue`를 그대로")이고 문구의 수는 오류만이다(아래 "넘기는 해석"). **(5단계 리뷰로 고침)**: 이제 `issues`는 **오류만**이다(리드의 판정. 아래 "단계 5 리뷰 대응"의 1). 줄은 `split('\n')`에서 끝의 빈 조각 하나만 뺀 것이다. `startLine`이 `totalLines`보다 크면(`2 ** 60`처럼 안전한 정수를 넘는 값도) 자르기 전에 빈 쪽으로 본다. `nextLine`은 낸 줄이 있고 `startLine + lines <= totalLines`일 때 `startLine + lines`다. `warnings`는 심각도가 `warning`인 `DdlIssue`(오류가 없으므로 답의 `issues` 전부)의 앞 100개다. 결과는 `ddlResult`(첫 글은 `text`를 뺀 JSON, 둘째는 글 그대로).
  - 코어에서 받은 값(스펙에 문구가 없는 것. 빌드한 코어를 직접 불러 받았다): `P01`은 `duplicate model id "shop" (also in c/model.yaml)`(`/id`, 2행 1열), `P02`는 `model.yaml inside another model (b/model.yaml)`(1행 1열). `tagColumnClash`의 `duplicate-name`은 `entities/tag.yaml` 12행 5열(1장이 "…"로 둔 필드). 이름 없는 속성 120개의 `physical-name-missing`은 120개이고 첫 것은 6행 5열이다. 행렬의 `internal` 행은 셋 모두 `entry.name.endsWith is not a function`이다(`validate_model {}`는 `validateProject`에서).
  - 스펙의 수와 같았다: 부록 B.4(예제의 `validate_model {}` 전체, `check_naming {}`의 27·4·0·14.8·23·23, 두 방언의 182줄·6,560바이트와 137줄·4,767바이트), 부록 D의 "깨진 `model.yaml`"(`errors: 5`, 앞 둘, `R12` 셋), AC-17의 둘, **부록 D.11**(D.6의 변경안을 얹은 `generate_ddl { dialect: 'postgresql' }`이 197줄, 테이블 11·컬럼 38·FK 13, 7,061바이트. `generate-ddl.test.ts`가 본다. 단계 6의 시나리오가 다시 본다).
  - 테스트: `matrix-check`의 `validate_model`은 `model-required`를 `{ changeset: 'x' }`, `model-unreadable`을 `{ model: 'a', changeset: 'x' }`로 부르고(1장), 그때 `issues`에는 자리가 없다(리드의 답 8). `stale-all`은 서버로 D.4·D.5를 부른 뒤 `entities/order.yaml`을 지우고 같은 연결로 도구를 부른다(도구마다 새 서버). 표가 도구 13개를 한 번씩 담는지 보는 테스트 하나가 더 있어 이 파일의 `AC-26` 통과는 14개다. 경고 픽스처는 파일 맨 앞의 YAML 주석(`comment` 경고)이다. 새 픽스처: `testing/fixtures.ts`의 `unreadableEntity`, `tagColumnClashFiles`, `tagColumnClash`.

- **단계 6의 세부**(결과를 바꾸지 않는 것. 권고 서명과 다른 것과 더한 것만 적는다):
  - 파일: `src/main.ts`, `src/bin.ts`(세 줄. `#!/usr/bin/env node`, `main`을 가져와 `process.argv.slice(2)`로 부른다), `testing/direct.ts`, `testing/large.ts`. `package.json`의 `bin`은 `license` 다음에 두었다.
  - `main.ts`가 내는 것: `USAGE`, `Start`, `parseArgs`, `MainDeps`, `main`. `MainDeps`는 권고의 다섯에 **`onCrash(handler)`**를 더했다(기본은 `process.on('uncaughtException' | 'unhandledRejection', handler)`). FR-01 "예기치 못한 오류로 프로세스가 죽을 때는 `Unexpected error: <문구>` 한 줄, 종료 2"를 시작 뒤(연결 중)의 던짐에도 지키려는 것이고, 등록은 폴더 검사를 지난 뒤 시작 줄 앞이다. 처리기는 시작의 실패와 같은 `fail`(한 줄, `exit(2)`)이다. `main`의 둘째 인자는 `MainDeps` 전부를 받는다(부분을 섞지 않는다. 테스트가 실제 `process`에 처리기를 달지 않게).
  - 기본 `serve`는 `serveStdio(() => factory())`이고 `onerror`를 주지 않는다(FR-12의 stderr 줄 둘 밖을 쓰지 않는다. SDK는 `onerror`가 없으면 아무것도 쓰지 않는다). 기본 `exit`는 `process.exit(code)`(Linux에서 파이프의 stderr 쓰기는 동기다). 기본 `fileSystem`은 `createNodeFileSystem`이고 **절대 경로**(`path.resolve(<dir>)`, 시작 줄과 같은 값)를 받는다. `stat`과 `Not a folder`·`Cannot read`의 `<dir>`은 준 그대로다.
  - 인자: `--auto-apply` 밖의 `-`로 시작하는 인자와 빈 글은 그 자리에서 사용법 줄이다(`--auto-apply=1`, `-` 포함). 줄은 모두 `oneLine`을 거친다(시작 줄 포함).
  - `testing/direct.ts`: `applyDirect(files, commandLists)`는 목록마다 `loadModel(fs, '')` → `createEditor(model)`(`reservedFiles` 없이. FR-13 3의 글 그대로) → `batch` → `writeChanges`이고 코어가 거부하면 던진다. `filesWithout(fs, prefix)`는 어댑터를 받아 `readAll`에서 그 앞말의 경로를 뺀다.
  - `testing/large.ts`: `largeModel()`이 `{ fs, loaded }`를 준다(권고의 `largeFs()` 대신. 세 파일이 코어의 답(`loadModel`의 모델과 `positions`)을 함께 쓴다). `importDdl`의 `modelId`는 `large`, 방언은 PostgreSQL, 주제영역 초안은 기본(켜짐). `LARGE_SETUP_MS`(120초)와 `LARGE_TEST_MS`(60초)를 낸다. `large-ddl`은 PostgreSQL만 돈다(스펙이 방언을 정하지 않았다). **(6단계 리뷰로 고침)**: 세 파일은 `large.test.ts` 하나가 됐다(아래 "단계 6 리뷰 대응"의 8).
  - `bin.test.ts`: JSON-RPC 줄은 `initialize`(`protocolVersion: '2025-06-18'`, 클라이언트 `claude-code`/`2.1.333`) 다음 `notifications/initialized`다. 답은 `id`로 짝짓고 모두 받은 뒤 stdin을 닫는다. 자식은 `afterEach`와 `afterAll`에서 아직 살아 있으면 `SIGKILL`한다. 한 세션(`beforeAll`, 30초)의 결과를 일곱 테스트가 나눠 본다. "없는 폴더"는 임시 폴더 안의 없는 경로, "파일"은 사본 안에서 `cwd`로 띄운 `model.yaml`이다. AC-14는 `create_entity` 뒤 같은 사본에서 `.erdmaker/`를 지우기 전후로 CLI의 `validate`를 견주고(같은 사본이라 경로가 같다), 있던 `.gitignore`(`changesets/\n`)가 그대로인 사례를 더했다.
  - `scenario.test.ts`: 부록 D의 1~12를 `beforeAll`에서 한 서버(세는 어댑터)로 부르고 테스트마다 한 걸음을 본다. 4의 "파일의 `generated`·`generatedKeys`가 `[]`"는 4까지만 부른 다른 서버로 본다(본 흐름의 파일은 5 뒤의 것이라서다). **MySQL의 수**: 스펙에 MySQL의 값이 없어, 적용 뒤의 `generate_ddl { dialect: 'mysql' }`이 D.11의 셈(테이블 11·컬럼 38·FK 13)과 같고 글과 `counts`가 적용한 파일을 코어의 `exportDdl`로 낸 것과 같다고 본다(아래 "넘기는 해석"). FR-13 5는 세는 어댑터의 `calls`에서 쓰기(`writeText`, `remove`)만 골라, 적용 전에는 `.gitignore`와 변경안 파일 두 번뿐이고, 적용은 `written`의 차례 그대로 쓴 뒤 변경안 파일을 지우며, 그 뒤 쓰기가 없음을 본다.
  - `same-result.test.ts`: 길은 열셋(시나리오, `create_entity` 셋, `add_attribute` 셋, `create_relationship`, `rename` 다섯)이고 변경안 쪽과 자동 적용 쪽에 하나씩, 그리고 손으로 쓴 변경안(`entity.delete` `tag`, `subjectArea.create` `delivery`) 하나로 27개다. `add_attribute`의 `key.create` 갈래는 예제의 엔터티가 모두 PK를 가져 같은 변경안에서 `create_entity { name: '무키', id: 'nopk' }`를 먼저 부른다. 변경안 쪽은 적용 직전에 어댑터에서 변경안 파일을 읽어 `commands`를 얻는다. 자동 적용 쪽은 호출마다 그때까지의 `added` 목록들을 `applyDirect`로 차례로 적용한 사본과 서버의 파일 전체(`.erdmaker/`가 없으므로 빼지 않는다)를 견준다.
  - 부록 D.11은 그대로 나왔다(적용 뒤의 파일에서 197줄, 테이블 11·컬럼 38·FK 13, 7,061바이트).

### 임시 동작 (뒤 단계가 바꾸는 것. 지운 단계에 표시한다)

- [x] 1. 처리기가 없는 도구가 `Error('not implemented')`를 던진다(단계 3에서 생김. 편집 넷과 `apply_changeset`은 단계 4, 검증·생성 셋은 단계 5에서 지운다). 단언하는 테스트 없음. **단계 4에서 편집 넷과 `apply_changeset`의 것을 지웠다**(`server.ts`의 `notYet`은 `validate_model`, `check_naming`, `generate_ddl` 셋에만 남았다. 단계 5가 지우고 이 칸을 채운다). **단계 5에서 모두 지웠다**: `server.ts`의 `notYet`이 없고 셋은 `src/tools/check.ts`의 `checkTools`다.
- [x] 2. `package.test.ts`가 `bin`이 없음을 단언한다(단계 0에서 생김. 단계 6에서 `{ 'erdmaker-mcp': 'dist/bin.js' }`로 바꾼다). **단계 6에서 지웠다**: `package.test.ts`의 "has the bin erdmaker-mcp at dist/bin.js (FR-01)"가 그 값을 단언한다.
- [x] 3. `ToolContext.author()`가 빈 객체다(단계 3에서 생김. 단계 4에서 `clientAuthor`로 채운다). **단계 4에서 지웠다**: `tool`, `toolVersion`, `clientAuthor(…)`를 돌려준다.

단계 7의 검증 전에 셋 다 지워져 있어야 한다. **단계 7에서 확인했다**: 셋 다 `[x]`이고 지운 단계가 적혀 있다.

### 깨뜨려 확인한 것

단계 0은 제품 코드가 없어 0.1(의존성)을 먼저 하고 테스트를 썼다. 첫 실행에서 `package.test.ts`의 Ajv 테스트가 실패했다(테스트의 `dataType`을 글로 적은 잘못. 공통 정의는 `{ base }` 객체다. 테스트를 고쳤다). 그 밖의 실패는 아래 변이로 보았다. 변이는 모두 되돌렸다.

| 변이                                                                         | 실패한 테스트                                                                                                   |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 0.6 (1) `fromJsonSchema`에 검사기를 주지 않음(SDK 안의 Ajv)                  | `sdk.test.ts`의 (2) "receives the arguments unchanged"(도구 오류가 됨)와 (3) "receives {}"(처리기가 불리지 않음) |
| 0.6 (2) `capabilities: { tools: {} }`(`listChanged: false`를 뺌)             | `sdk.test.ts`의 (5) "tools.listChanged: false reaches the client"(받은 값 `{ listChanged: true }`)              |
| `Ajv2020({ allErrors: true })`(`strict: false`를 뺌)                         | `package.test.ts`의 "compiles a command schema … without writing to the console"                               |
| `package.json`에 `bin` `{ 'erdmaker-mcp': 'dist/bin.js' }`                   | `package.test.ts`의 "has no bin yet"                                                                            |
| `package.json`의 `dependencies`에 `yaml`을 더함                              | `package.test.ts`의 "has exactly the dependencies of FR-01"                                                     |
| `connect.ts`의 기본 클라이언트 판을 `2.1.334`로                              | `sdk.test.ts`의 "connect() sends the client info of appendix D.6 by default"                                    |

단계 1: 테스트 여섯 파일을 먼저 썼고 첫 실행에서 다섯(`changeset/*`)은 가져올 모듈이 없어 파일째 실패했고 `boundary.test.ts`는 셋(허용 목록, `.writeText(`·`.remove(`, `writeChanges(`)이 실패했다. 구현 뒤 바로 통과한 나머지는 아래 변이(1.9의 아홉)로 보았다. 변이는 스크립트로 넣고 적힌 파일 하나만 돌린 뒤 되돌렸다. 구현 중 고친 테스트 셋: `ids.test.ts`가 `rejects.toThrow(new Error(…))`로 클래스까지 견주던 것(문구를 `toHaveProperty('message', …)`로), `record.test.ts`의 "다른 엔터티의 같은 `id`" 사례가 `tag`에 이미 있는 `pk`를 만들려 해 코어가 `id-taken`으로 거부한 것(새 엔터티 `x`에 `pk`를 두게), 판정기의 정규식(위 "정한 세부").

| 변이(단계 1)                                                                     | 실패한 테스트                                                                                                                         |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1.9 (1) 표에 없는 키를 빠진 키 뒤에 봄                                           | `changeset/envelope.test.ts`의 "(4) an unknown key comes before a missing key"                                                         |
| 1.9 (2) `generated`의 항목을 표의 키 사이(그 차례)에서 봄                        | `changeset/envelope.test.ts`의 "(4) the items of generated come after every key of the table"                                          |
| 1.9 (3) `.gitignore`를 언제나 씀                                                 | `changeset/store.test.ts`의 "leaves a .gitignore that is there as it is, to the byte" 외 둘                                            |
| 1.9 (4) 목록을 정렬하지 않음                                                     | `changeset/store.test.ts`의 "the same order when the adapter lists in reverse", "code unit order, not locale order"                    |
| 1.9 (5) `generatedKeys`의 (가)를 "그 엔터티(같은 `id`의 첫 엔터티)에만"으로      | `changeset/record.test.ts`의 "a key id that any entity of that id had before is not new"                                               |
| 1.9 (6) 결과 모델에 더 있는 출처도 걸음                                          | `changeset/record.test.ts`의 "more sources and more new keys in the result than written are fine"                                     |
| 1.9 (7) 빈 `generated`를 쓰지 않음                                               | `changeset/envelope.test.ts`의 "appendix D.6 to the byte" 외 셋                                                                        |
| 1.9 (8) `src/changeset/store.ts`에서 `../text.js`를 가져옴                       | `boundary.test.ts`의 "every import of every product file is on the allow list"                                                         |
| 1.9 (9) `src/index.ts`에서 `../testing/files.js`를 가져옴                        | `boundary.test.ts`의 "every import of every product file is on the allow list"                                                         |

### 시간

- 단계 0: 관문의 `pnpm exec vitest run` 143초(다른 일과 겹치지 않음. 기준 143초와 같다. 새 두 파일은 합쳐 1초 안쪽), 관문 한 번 전체(빌드, 테스트, 린트, 형식, 설치 확인) 2분 51초.
- 단계 1: 관문의 `pnpm exec vitest run` 144초(겹치지 않음. 새 여섯 파일은 합쳐 1초 안쪽), 관문 한 번 전체 2분 52초.
- 단계 2: 관문의 `pnpm exec vitest run` 153초(새 세 파일은 합쳐 1초 안쪽. 단계 1보다 9초 긴 것은 리뷰어의 단계 0·1 검사와 같은 때 돌아 겹쳤을 수 있다. 시간 테스트 밖의 차이다), 관문 한 번 전체 3분 4초.
- 단계 3: 관문의 `pnpm exec vitest run` 146초(겹치지 않음. 새 네 파일은 합쳐 약 3초), 관문 한 번 전체 2분 57초. 첫 실행은 관문 7(`[A-Za-z]:\\`)이 테스트 글의 YAML 조각 `s:\n`을 경로로 읽어 걸렸다. 그 글들을 줄의 배열을 `\n`으로 잇는 꼴로 바꿨다(`read.test.ts`, `testing/fixtures.ts`).
- 단계 4: 관문의 `pnpm exec vitest run` 163초(다른 일과 겹치지 않음. 리뷰어의 단계 3 검사는 끝난 뒤였다). 단계 3보다 17초 길고 새 아홉 파일이 합쳐 약 27초(작업자에 나뉘어 돈다. 가장 긴 것은 `record-flow` 약 6초, `edit` 약 5초)다. 기준 143초에서 +20초로 목표 +40초 안이다. 관문 한 번 전체 약 4분 30초. `- [x] 4.13`은 이 관문과 커밋 뒤의 관문으로 닫았다.
- 단계 5: 관문의 `pnpm exec vitest run` 164초(겹치지 않음. 단계 4보다 1초 길다). 새 다섯 파일은 합쳐 약 12초(작업자에 나뉘어 돈다. 가장 긴 것은 `validate-model` 약 3.1초, `stale-all` 약 2.8초)다. 기준 143초에서 +21초로 목표 +40초 안이다. 관문 한 번 전체 3분 17초. `- [x] 5.8`은 이 관문과 커밋 뒤의 관문으로 닫았다.
- 단계 6: 관문의 `pnpm exec vitest run` 165초(셋째 실행. 단계 5보다 1초 길고 기준 143초에서 +22초로 목표 +40초 안이다). 새 일곱 파일만 따로 돌리면 벽시계 약 17초이고 파일마다 `large-naming` 약 19초, `large-ddl` 약 18.5초, `bin` 약 10.6초, `large-list` 약 10초, `same-result` 약 7.3초, `main` 약 1.6초다(작업자에 나뉘어 돈다). 관문 한 번 전체 약 4분. **앞의 두 실행은 실패했다**: 코어의 시간 한도 5초인 테스트가 CPU 경쟁으로 넘었다(첫째: `command/hostile.test.ts`의 "taken: exactly 100000 values" 5.3초와 `ddl-import/tables.test.ts`의 130,000 스키마 5.3초, 테스트 235초. 둘째: 앞의 것 하나 5.5초, 테스트 178초). 그 테스트는 혼자 돌면 1.9초다. 그때 이 컴퓨터에서 리뷰어의 검사와 다른 일(Gradle 데몬 등. 부하 평균 13)이 함께 돌았고, 부하가 내려간 셋째 실행은 통과했다. 큰 모델 세 파일과 `bin`의 자식 프로세스가 CPU를 더 쓰므로 겹친 실행에서 이 코어 테스트가 흔들릴 수 있다(리드에게 알린다). 시간 한도는 고치지 않았다.

- 단계 7: 관문의 `pnpm exec vitest run` 176초(200파일, 6,572 통과, 3 건너뜀). 다른 리뷰 작업과 겹친 실행이다(시작 때 부하 평균 약 2, 끝날 때 약 6). 단계 6 리뷰 뒤 리드의 겹치지 않은 실행은 156초였고 `CLAUDE.md`에는 그 값을 적었다(기준 143초에서 +13초로 목표 +40초 안이다). 실패한 테스트는 없었다(`command/hostile.test.ts`의 "taken: exactly 100000 values"가 3.2초, 한도 5초). 관문 한 번 전체 3분 33초. 계획의 기록을 마친 뒤 둘째 실행: 테스트 159초, 같은 수, 실패 없음, 관문 전체 3분 13초.

### 의존성과 라이선스 (단계 0)

- **남은 확인 1(잠금 파일의 꼴)**: `pnpm --filter @erdmaker/mcp add`(pnpm 10.34.9) 뒤 `pnpm-lock.yaml`에 `'@modelcontextprotocol/client@2.4.0'`, `'@modelcontextprotocol/core@2.4.0'`, `'@modelcontextprotocol/server@2.4.0'`이 따옴표 안에 적혔고 관문 8의 정규식이 정확히 그 셋을 뽑는다. `zod`는 `4.6.7` 하나다. 잠금 파일의 `packages/mcp` 항목: 의존성 `@modelcontextprotocol/server` `^2.4.0` → `2.4.0`, `ajv` `^8.20.0` → `8.20.0`, devDependency `@modelcontextprotocol/client` `^2.4.0` → `2.4.0`. SDK 셋은 `peerDependencies`·`optionalDependencies`가 없다.
- **남은 확인 2(오프라인 설치)**: `pnpm install --frozen-lockfile --offline`이 이 컴퓨터에서 종료 0이다("Lockfile is up to date … Already up to date"). 관문 8을 고칠 일이 없다.
- **라이선스**(잠금 파일의 `snapshots`에서 `@modelcontextprotocol/server`, `ajv`, `@modelcontextprotocol/client`의 의존성을 따라가 설치본의 `package.json`으로 확인): `@modelcontextprotocol/server`·`core`·`client` 2.4.0 Apache-2.0, `zod` 4.6.7 MIT, `ajv` 8.20.0 MIT, `fast-deep-equal` 3.1.3 MIT, `json-schema-traverse` 1.0.0 MIT, `require-from-string` 2.0.2 MIT, `fast-uri` 3.1.9 BSD-3-Clause, 그리고 클라이언트만(테스트): `cross-spawn` 7.0.6 MIT, `eventsource` 3.0.7 MIT, `eventsource-parser` 3.1.1 MIT, `jose` 6.2.19 MIT, `pkce-challenge` 5.0.2 MIT, `path-key` 3.1.1 MIT, `shebang-command` 2.0.0 MIT, `shebang-regex` 3.0.0 MIT, `isexe` 2.0.0 ISC, `which` 2.0.2 ISC. 모두 19개이고 GPL·AGPL·약한 카피레프트·라이선스 없음이 없다. 잠금 파일에 새로 든 것은 SDK 셋, `zod`, `eventsource`, `eventsource-parser`, `jose`, `pkce-challenge`이고 나머지는 이미 있었다.
- 분석 4장은 `cross-spawn` 7.1.2라 적었지만 잠금 파일은 저장소에 이미 있던 7.0.6을 쓴다(같은 MIT. 클라이언트의 범위 안이다). 결과에 상관없다.

### 단계 7 (문서, 2026-12-02)

- **고친 문서**(FR-15의 다섯): `CLAUDE.md`("지금 상태"의 머리 줄과 `mcp` 줄, `web` 줄을 따로, 기술 스택의 MCP 행, `pnpm test`의 줄 둘, "명령"의 `### erdmaker-mcp [<dir>] [--auto-apply]` 절), `docs/planning.md`(4.1절의 변경안 설명에 자리·수명·자동 적용, 5.3절의 MCP 행을 v2 `@modelcontextprotocol/server` 2.4.0·Apache-2.0으로, 표 아래 "확인하지 않았다"에서 MCP SDK를 뺌), `docs/format-v0.md`(폴더 구조 아래에 `.erdmaker/` 한 문단), `docs/stage1-backlog.md`(F08의 **상태** 줄. F07처럼 "구현 완료, 병합 전"이고 AC-15가 남았다고 적었다. F14는 손대지 않았다), `docs/specs/core-commands.md`(3장 범위의 "봉투는 F08·F14가 정한다"에 `mcp-server.md`의 FR-03을 가리키는 말). 이 기능의 스펙 두 파일, 분석, 결정 기록, `packages/`는 고치지 않았다.
- **`CLAUDE.md`의 확인**: 적은 것을 계획에서 옮기지 않고 코드와 빌드한 실행 파일로 확인했다. `pnpm build` 뒤 `node packages/mcp/dist/bin.js`로: 사용법 줄(`a b`, `--auto-apply --auto-apply`, `-x`, 빈 인자, `--`, `--auto-apply=1`)이 모두 종료 2·stdout 0바이트, 없는 경로와 파일이 `Not a folder: <준 그대로>`, 읽기 권한 없는 폴더 아래가 `Cannot read <dir>: EACCES: …`·종료 2, 예제와 인자 없음(현재 폴더)이 시작 줄(절대 경로, `auto-apply on/off`)과 닫힌 stdin에 종료 0, `dist/bin.js` 첫 줄이 `#!/usr/bin/env node`. JSON-RPC 세션(임시 폴더의 예제 사본): `initialize`의 `serverInfo`가 `erdmaker`/`0.0.0`, 능력이 `tools.listChanged: false`, `tools/list`가 도구 13개와 그 `annotations`, stdout의 줄이 모두 JSON-RPC, `create_entity`가 변경안 하나와 `.erdmaker/.gitignore`(`*` 줄바꿈)를 쓰고 모델 파일은 그대로이며 그때 `erdmaker validate`가 엔터티 10·종료 0, `--auto-apply`는 `.erdmaker/` 없이 `entities/delivery.yaml`을 씀, 빈 폴더의 `list_entities`가 `no-model`, **새 프로세스에서 `changeset` 없는 `apply_changeset`은 `changeset-not-found`(대기 중인 ID들)이고 ID를 주면 적용되어 변경안 파일이 지워지고 `validate`가 엔터티 11**(그래서 "열린 변경안은 서버 프로세스가 기억한다"를 적었다). 코드에서 읽은 것: `main.ts`(인자, `stat`의 `ENOENT`·`ENOTDIR`, stderr 오류 처리기, `onCrash`), `server.ts`의 `Unexpected error in <도구>` 줄, `errors.ts`의 코드 목록, `schemas/tools.ts`의 쪽 크기, `index.ts`의 `createServer`, `package.json`의 의존성. 설치된 `package.json`에서 `@modelcontextprotocol/server` 2.4.0·Apache-2.0(의존성 `zod`·`@modelcontextprotocol/core` 둘), `ajv` 8.20.0·MIT. `git diff <기준 커밋> HEAD -- packages/core packages/cli`가 비어 있다(코어를 고치지 않음). `claude mcp add --help`·`claude mcp remove --help`(Claude Code 2.1.333)로 등록 줄의 꼴. 시험에 쓴 사본은 세션의 임시 폴더에 두었고 저장소에 남기지 않았다.
- **수**: `pnpm test`의 수(200파일, 6,572 통과)는 관문 7의 실행과 `docs/handoff/mcp-server-stage6-counts.json`이 같다. 시간은 리드가 준 단계 6 리뷰 뒤의 겹치지 않은 실행(156초)을 `CLAUDE.md`에 적었다. 이번 실행(176초)은 겹쳤다.
- **형식**: `CLAUDE.md`는 `pnpm exec prettier --check`를 지난다. `docs/` 아래 고친 파일 넷과 이 계획은 고치기 전부터 `prettier --ignore-path /dev/null --check`를 지나지 않던 파일이라 통째로 다시 쓰지 않았다(고친 줄만 손으로 맞췄다).
- **계획과 다른 것**: 커밋 메시지는 리드의 지시대로 `F08 phase 7: documents`다(7.3의 `Document the MCP server` 대신). 스테이징은 7.3대로 다섯 문서와 이 계획이다.
- **남긴 것**: 7.4(AC-15, Claude Code에 등록해 사람이 한 번)와 그 결과에 달린 7.5는 리드의 일이라 하지 않았다. `CLAUDE.md`의 등록 절에 "아직 돌려 보지 않았다"고 적었고, AC-15를 마치면 그 문장과 부록 E.2의 확인을 고친다.

### 멈추고 물은 것, 고친 기대값, 계획과 달라진 점, 리뷰 대응

- 단계 0의 커밋 글은 리드의 지시대로 `F08 phase 0: package, dependencies and wiring`이다(0.7에 적힌 `Set up the MCP package and its dependencies` 대신).
- 단계 6의 커밋 글은 리드의 지시대로 `F08 phase 6: bin, stdio, scenario and large-model tests`다(6.10의 `Add the erdmaker-mcp bin and the end-to-end tests` 대신). 멈추고 물은 것은 없다(부록 D.11은 그대로 나왔다). 리드에게 넘기는 것: (1) `MainDeps.onCrash`를 더해 시작 뒤의 잡히지 않은 예외와 거부도 `Unexpected error: <문구>`와 종료 2로 했다(FR-01 "끝") (2) "MySQL의 수"는 스펙에 값이 없어 D.11의 셈과 코어의 `exportDdl`의 글로 보았다(단계 5 리뷰가 148줄·5,115바이트를 꼽았으므로 그 리뷰 대응에서 값을 더한다) (3) 위 "시간"의 코어 테스트의 흔들림.
- 단계 5의 커밋 글은 리드의 지시대로 `F08 phase 5: validate, naming and DDL tools`다(5.8의 `Add validate_model, check_naming and generate_ddl` 대신). 멈추고 물은 것은 없다. 리드에게 넘기는 해석 하나(스펙 글을 글자대로 읽은 것): **`export-failed`의 `issues`**는 `exportDdl` 답의 `issues` 전부(경고 포함)다. FR-09는 `model-invalid`에는 "그 오류를", `export-failed`에는 "`DdlIssue`를 그대로"라고 적어 갈랐다고 읽었다. 문구의 `<n>`은 오류의 수다. 오류와 경고가 함께인 사례를 `generate-ddl.test.ts`가 묶었다(오류만이어야 하면 `check.ts`의 한 줄과 그 테스트를 고친다).
- 단계 4의 커밋 글은 리드의 지시대로 `F08 phase 4: edit tools, apply and changeset state`다(4.13의 `Add the edit tools, apply_changeset and auto-apply` 대신). 멈추고 물은 것은 없다. 리드에게 넘기는 해석 둘(결과의 모양에 닿지만 스펙 글을 글자대로 읽은 것): (1) `validation` 거부에는 코어가 `index`를 주지 않으므로 `command`가 없다(위 "단계 4의 세부") (2) `apply_changeset`의 지우기가 실패하면 열린 변경안의 맵을 그대로 둔다.
- 단계 3의 커밋 글은 리드의 지시대로 `F08 phase 3: server object, model view and read tools`다(3.8의 `Add the MCP server object and the read tools` 대신). 멈추고 물은 것은 없다.
- 단계 2의 커밋 글은 리드의 지시대로 `F08 phase 2: schemas, input checks and error results`다(2.6의 `Add the tool input schemas and the error results` 대신).
- 단계 2의 고친 기대값: 2.2의 겹친 `kinds` 문구 `(items ## 1 and 0 are identical)`은 Ajv 8.20.0이 실제로 `(items ## 0 and 1 are identical)`을 낸다. `kinds`의 `items`에 `type`이 없어 Ajv가 짝마다 견주는 길(`i`가 뒤, `j`가 앞, 문구 틀 `items ## ${j} and ${i}`)을 타기 때문이다(`ajv/dist/vocabularies/validation/uniqueItems.js`로 확인). 스펙은 이 문구를 적지 않았다(Ajv 자신의 문구). **2단계 리뷰 대응으로 바뀌었다**: 항목에 `type: 'string'`을 단 뒤의 문구는 `(items ## 1 and 0 are identical)`이다(아래 "단계 2 리뷰 대응"의 1).
- 단계 2에서 리드에게 넘기는 물음(멈추지 않았다. 단계 2의 결과는 바뀌지 않고 단계 3·4가 정해야 한다):
  3. **입력 검사의 차례**: 스키마 오류와 덧규칙(FR-05의 1, `rename`의 넷, `cursor`)이 함께 있을 때 어느 문구가 먼저인지, 그리고 `rename`의 덧규칙끼리(`needs name or physicalName`, `needs entity`/`does not take entity`, `does not take physicalName`)의 차례를 스펙이 정하지 않았다. 권고: 스키마 먼저, 덧규칙은 C.2의 적힌 차례. 단계 4 전에 정해 주기를 바란다.
- 2장 24의 `guardAdapter`는 단계 1도 단계 2도 만들지 않았다(단계 2의 할 일 목록에 없다). 단계 3이 `src/changeset/store.ts`에 더한다.
- 단계 1의 커밋 글은 리드의 지시대로 `F08 phase 1: changeset module`이다(1.10의 `Add the changeset module` 대신). 1.10의 스테이징 목록에 없는 `src/changeset/index.ts`·`types.ts` 등도 `src/changeset/`의 새 파일이라 함께 넣었다.
- 단계 1에서 리드에게 넘기는 물음(멈추지 않고 한 가지로 구현했다. 스펙이 정하지 않았고 쓰는 바이트가 달라질 수 있는 것):
  1. **다시 쓸 때 `author`의 키 순서**: FR-03의 "표의 순서대로 키를 놓고"가 `author` 안의 넷(`tool`, `toolVersion`, `client`, `clientVersion`)에도 걸리는지. 서버가 만드는 `author`는 처음부터 그 순서라 차이는 손으로 쓴 변경안(키 순서가 다른 `author`)에 편집 도구가 이어 통째로 다시 쓸 때뿐이다. 지금은 받은 순서 그대로 쓴다(`ext`와 같은 취급). 표의 순서로 다시 놓으라면 `serializeChangeset` 한 곳을 고치고 테스트 하나를 더한다.
  2. **`chooseChangesetId`의 "그 이름의 파일이 이미 있으면"**: 같은 이름의 폴더(`<id>.json/`)도 "있다"로 보고 난수를 다시 받는다(쓰면 실패할 자리라서다). 파일만 세라면 한 줄을 고친다.

- **단계 0·1 리뷰 대응**(리드가 넘긴 지적 열. 커밋 `F08: address the phase 0-1 review`, 단계 2의 커밋 뒤에 따로):
  1. `record.ts`: 모델마다 `id` → 엔터티 목록의 `Map`을 한 번 만들어(`WeakMap`에 모델을 키로 둔다. 모델은 읽기 전용이다) 찾는다. `recordGeneratedKeys`는 `key.create`의 `entity`·`id`(둘 다 글일 때)를 `Set`(`<entity>\0<id>`)에 한 번 모은다. 시간을 재지 않는 비례 검사를 `record.test.ts`에 더했다: 엔터티 목록을 세는 `Proxy`로 감싼 합성 모델(엔터티 200과 400)에서 기록 둘과 확인이 읽은 항목 수가 200일 때 800 이하이고 400일 때 200일 때의 두 배 이하다(단계 1의 판은 200에서 약 4만 번 읽어 실패한다). `*.perf.test.ts`가 아니고 시간을 단언하지 않으므로 2장 12와 맞는다.
  2. `changesetPath`와 `chooseChangesetId`가 변경안 ID가 아닌 것(`../../evil`, `Fix`, 빈 글, 64자, 난수 `ZZ/../../x`, 10000년의 시각)에 `TypeError`(`Not a changeset id: <JSON>`)를 던진다. 난수가 틀리면 다시 받지 않는다.
  3. 표에 없는 키의 차례는 `Object.keys`의 차례 그대로다(정수 같은 키가 먼저: `{…,"zzz":1,"0":2}` → `unknown key "0"`). BOM으로 시작하는 글은 `is not JSON`이다. 둘 다 테스트로 묶었고 **스펙 FR-03에 넣을 문장으로 리드에게 남아 있다**(스펙은 고치지 않았다). 단계 1의 물음 둘(`author`의 키 순서, 폴더도 "있다")은 리드가 받아들였다.
  4~9. 테스트를 더했다(아래 변이 표). 7의 "경고가 있는 모델"은 모델 검증에 경고 규칙이 없어(경고는 읽을 때의 `comment`뿐이고 편집기의 `issues`에 들지 않는다) 미리 있던 오류(`subject-areas/catalog.yaml`의 없는 엔터티 `ghost`, R02)로 했다. 편집기는 그 모델에서 `entity.update`를 받고 `issues`에 그 오류 하나를 준다.
  5. `boundary.test.ts`의 판정기: 지정자는 `ts.preProcessFile(text, true, true)`(가져오기, 다시 내보내기, `import x = require()`, 글자인 `import()`·`require()`, 세 빗금 참조)로 읽고, 글자가 아닌 `import(`만 정규식이다. 제품 파일은 `.ts`·`.mts`·`.cts`·`.tsx`(테스트와 `.d.*` 빼고)다. 이름은 `ts.createSourceFile`의 식별자와 글 값으로 읽어 `writeChanges`(`changeset/save.ts`만), `writeText`·`remove`(`changeset/store.ts`만), `process`·`Buffer`·`require`·`getBuiltinModule`·`fetch`(`bin.ts`·`main.ts` 밖 어디에도, `changeset/` 안은 언제나)를 본다. 판정기의 자기 시험에 리뷰가 꼽은 우회(별칭, 구조 분해, 대괄호, 주석 안의 따옴표, 글 이름 내보내기, 확장자 넷, 전역 넷)를 하나씩 넣었다. 판정기의 `typescript`는 루트의 devDependency다(의존성을 더하지 않았다).
  10. `envelope.test.ts`가 부록의 D.6 블록(`<!-- prettier-ignore -->` 다음의 `json` 블록)을 읽어 `D6_TEXT`와 바이트까지(1,484) 견준다.

| 변이(리뷰 대응)                                                        | 실패한 테스트                                                                                         |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1 `record.ts`를 단계 1의 판(이차)으로                                  | `changeset/record.test.ts`의 "recording and checking read each entity a fixed number of times"        |
| 2 `changesetPath`의 ID 검사를 뺌                                       | `changeset/store.test.ts`의 "no path from what is not a changeset id: a TypeError"                    |
| 2 `chooseChangesetId`의 ID 검사를 뺌                                   | `changeset/ids.test.ts`의 "a random value that makes no changeset id …", "a date past the year 9999 …" |
| 4 `checkRecord`에서 `hasKey(before, …)`를 뺌                           | `changeset/record.test.ts`의 "a pk made outside …", `changeset/run.test.ts`의 "only generatedKeys …"   |
| 6 `replayChangeset`이 `{ generated }`만 넘김                           | `changeset/run.test.ts`의 "only generatedKeys no longer holds: stale with the key"                     |
| 7 `replayChangeset`의 `issues: []`                                     | `changeset/run.test.ts`의 "a run that passes gives the issues of the editor"                           |
| 8 규칙 (가)가 `kind`도 견줌                                            | `changeset/record.test.ts`의 "a key id the model had as another kind is not new …"                     |
| 9 파일만 "있다"로 셈                                                   | `changeset/ids.test.ts`의 "a folder of that name is taken too: the next random value"                  |
| 5 판정기의 우회(자기 시험의 사례마다)                                   | `boundary.test.ts`의 "a bypass of the import reader is caught …", "<파일>: <글> is refused"            |

단계 3: 테스트 네 파일을 먼저 썼고 첫 실행에서 넷 모두 가져올 모듈(`createServer`, `guardAdapter`, `model.ts`)이 없어 119개가 실패했다. 구현 뒤 실패한 하나는 테스트의 잘못이었다(`search_model`의 "태그"에서 `product_tag`의 정의에도 "태그"가 있다. 기대값을 고쳤다). 바로 통과한 나머지는 3.7의 변이와 더한 변이로 보았다. 변이는 스크립트로 넣고 적힌 파일만 돌린 뒤 되돌렸다. 3.7 (10)은 처음 쓴 테스트로 잡히지 않아(행렬의 `io` 픽스처는 `Error`, `internal` 픽스처는 `TypeError`라 클래스로 갈라도 답이 같다) `server.test.ts`에 클래스를 엇갈린 두 사례를 더했다. 처리기가 언제나 결과를 돌려주어(던지지 않는다) 대기열의 "실패 뒤에도 다음"은 서버로는 보이지 않으므로 `createQueue`를 직접 부르는 두 사례를 더했다.

| 변이(단계 3)                                                                      | 실패한 테스트                                                                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 3.7 (1) 대기열을 `newMcpServer` 안에서 만듦                                       | 이 단계에서는 없다(계획대로. 한 `McpServer`의 호출은 여전히 하나씩이다). 단계 4의 `state`가 잡는지 그때 본다           |
| 3.7 (2) `model`의 앞 `./`와 끝 `/`를 떼고 받음                                    | `model.test.ts`의 `"./a" is not "a" …`, `"a/" is not "a" either`                                                    |
| 3.7 (3) 얹은 보기에서 `positions`를 그대로 넘김                                   | `model.test.ts`의 "a view with a changeset has no positions …"                                                      |
| 3.7 (4) `search_model`이 정의까지 통째로 같은 것에 넣음                           | `read.test.ts`의 "a definition that is the whole query is not \"the same\""                                         |
| 3.7 (5) `changesets`를 정렬하지 않음(`listChangesetIds`의 정렬을 뺌)               | `matrix-read.test.ts`의 `<도구> changeset-not-found auto-apply off` 다섯                                             |
| 3.7 (6) `cursor`의 앞 0을 받음(`/^[0-9]{1,9}$/`)                                  | `read.test.ts`의 "a cursor with a leading zero is not one this tool gave"                                           |
| 3.7 (7) 입력 검사 전에 `findModels`를 부름                                        | `matrix-read.test.ts`의 `<도구> invalid-input auto-apply off` 다섯(어댑터 호출 0번)                                  |
| 3.7 (8) `reservedFiles`에서 문제의 파일을 뺌                                      | `model.test.ts`의 "reservedFiles are listReservedFiles and the files of the read errors"                            |
| 3.7 (9) 잡은 것을 모두 `io`로                                                     | `matrix-read.test.ts`의 `<도구> internal auto-apply off` 다섯                                                        |
| 3.7 (10) `TypeError`만 `internal`, 그 밖은 `io`                                   | `server.test.ts`의 "a refusal of the adapter is io, whatever its class", "an Error over a value … is internal …". `matrix-read.test.ts`는 통과한다(위) |
| `rejectedByAdapter`가 `cause`를 따라가지 않음                                     | `server.test.ts`의 "an error with a rejected value as its cause is known"                                           |
| 대기열이 실패한 일 뒤에 멈춤(`last = run`)                                        | `server.test.ts`의 "a task that rejects passes its rejection on and the next still runs"                            |

단계 4: 테스트 아홉 파일을 먼저 썼고 첫 실행에서 `edit.test.ts`는 가져올 모듈(`client-info.ts`)이 없어 파일째 실패했고, 나머지 여덟은 208개 가운데 14개만 통과했다(입력 검사 행 열(`c3`의 다섯, `matrix-edit`의 다섯)과 `get_entity`의 빈 변경안, 코어의 이분 탐색, `createQueue`를 직접 부른 것. 모두 단계 2·3이 이미 한 일이다). 구현 뒤 실패한 넷은 테스트의 잘못이었다(변경안 ID의 코드 단위 순 `…z-000001` < `…z-3f9a1c` 둘, 코어가 `attributes: []`를 두는 것, `catalog` 주제영역을 통째로 바꿔 배치와 어긋나 오류가 다섯이 된 것). 변이는 스크립트로 넣고 적힌 파일만 돌린 뒤 되돌렸다.

| 변이(단계 4)                                                                 | 실패한 테스트                                                                                                   |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 4.12 (1) 최종 묶음을 다시 돌리지 않음(`finish`가 첫 실행을 그대로)            | `limits.test.ts`의 "create_entity with that note: invalid-command once its id is written in …"                  |
| 4.12 (2) `generated`를 이어 씀                                               | `record-flow.test.ts`의 "the changeset holds two commands and the one migrated attribute"                       |
| 4.12 (3) 맵을 `newMcpServer`마다                                             | `state.test.ts`의 "two McpServers of one server object share …" 외 둘                                           |
| 4.12 (4) 대기열을 `newMcpServer`마다(단계 3의 3.7 (1)과 같은 변이)            | `state.test.ts`의 "the shared queue: a call of the second McpServer waits for the first …"                      |
| 4.12 (5) 대기열이 실패 뒤 멈춤(`last = run`)                                  | `state.test.ts`의 "the queue itself: a task that throws does not stop the next"                                 |
| 4.12 (6) 적용 뒤 맵을 비우지 않음                                            | `apply.test.ts`의 "a copy of the applied changeset put back: id-taken with stale; and it is not the open one …" |
| 4.12 (7) 지우기 실패에서 앞말 없이 `io`                                       | `apply.test.ts`의 AC-22 둘                                                                                      |
| 4.12 (8) 자동 적용에서 `.gitignore`(와 변경안)를 씀                           | `auto-apply.test.ts`의 "create_entity with one key attribute …" 외 둘                                           |
| 4.12 (9) 첫 PK 대신 마지막 키                                                 | `commands.test.ts`의 "add_attribute with primaryKey on an entity with a primary key …"(손으로 쓴 대체 키 `ak`)  |
| 4.12 (10) 거부에서 `command`를 싣지 않음                                      | `matrix-edit.test.ts`의 `not-found`·`ambiguous-target`·`id-taken` 행 열둘                                        |
| 4.12 (11) 편집 도구가 `nameSource`를 채움                                     | `commands.test.ts`의 `create_entity` 넷                                                                         |
| 4.12 (12) 봉투 필드 `title`이 명령에 남음                                     | `commands.test.ts`의 "create_entity with every optional field …"                                                |
| 4.12 (13) `pending`에서 배치의 `id`를 뺌                                      | `edit.test.ts`의 "pending: the six kinds …"                                                                     |
| 4.12 (14) `reservedFiles`에서 `listReservedFiles`를 뺌                        | `edit.test.ts`의 "B: a folder at entities/delivery.yaml …"                                                      |
| 4.12 (15) 묶음 전체의 거부에도 `command`를 실음                               | `matrix-edit.test.ts`의 `invalid-command`·`validation` 행 열하나                                                |
| 입력 검사를 건너뜀(`inputProblem`이 언제나 없음)                             | `c3.test.ts`의 `invalid-input` 넷, `matrix-edit.test.ts`의 `invalid-input` 다섯                                 |
| `invalid-command`에도 `stale`을 실음                                         | `apply.test.ts`의 AC-21 셋                                                                                      |
| `initialize`의 클라이언트 정보를 읽지 않음                                    | `edit.test.ts`의 "the file after D.4 …", AC-02의 바이트 외 하나                                                 |

단계 5: 테스트 다섯 파일을 먼저 썼고 첫 실행에서 74개 가운데 14개만 통과했다(`validate-model`은 `counts.ts`가 없어 파일째 실패, 나머지는 `not implemented`의 `internal`. 통과한 것은 입력 검사 행과 행렬의 `no-model`·`model-*`·`changeset-*`·`io`처럼 처리기 앞이나 `seeModel` 안에서 끝나는 행). 구현 뒤 실패한 하나는 테스트의 잘못이었다(`validate_model`의 `model-unreadable` 행은 `changeset`을 주므로 `issues`에 자리가 없다. 리드의 답 8). 변이는 스크립트로 넣고 적힌 파일만 돌린 뒤 되돌렸다.

| 변이(단계 5)                                                                   | 실패한 테스트                                                                                                     |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 5.7 (1) `check_naming`의 관문을 `validateModel`의 답만으로                     | `check-naming.test.ts`의 AC-17                                                                                    |
| 5.7 (2) 얹은 보기에서 `positions`를 줌(`viewOf`)                               | `check-naming.test.ts`의 "AC-25 a changeset: the new attribute’s violation …"                                     |
| 5.7 (3) `validate_model { model }`이 `id`를 실음                               | `validate-model.test.ts`의 "model given, no changeset …", P02 거르기 둘, AC-24 둘                                  |
| 5.7 (4) `rate: null`을 실음                                                    | `check-naming.test.ts`의 "no attribute to check: no rate key"                                                     |
| 5.7 (5) 끝의 빈 조각을 줄로 셈                                                 | `generate-ddl.test.ts`의 두 방언, `maxLines: 50`, 꽉 찬 마지막 쪽, 넘는 `startLine` 외 넷(아홉)                    |
| 5.7 (6) `warnings`를 자르지 않음                                               | `generate-ddl.test.ts`의 "120 warnings …", "exactly 100 warnings …"                                               |
| 5.7 (7) `model`을 준 `validate_model`이 프로젝트 문제를 거르지 않음            | `validate-model.test.ts`의 P02 거르기 넷                                                                           |
| `kinds`의 차례로 묶음                                                          | `check-naming.test.ts`의 "kinds in another order keeps the core’s order …"                                        |
| "아래"를 `/` 없는 앞부분으로(`startsWith(dir)`)                                | `validate-model.test.ts`의 "a folder whose name starts with the model folder …"                                   |
| `nextLine`을 하나 늦게 끝냄(`next <= total + 1`)                               | `generate-ddl.test.ts`의 두 방언, `maxLines: 50`, 꽉 찬 마지막 쪽                                                  |
| `generate_ddl`의 관문을 뺌                                                     | `generate-ddl.test.ts`의 AC-17·AC-25, `matrix-check.test.ts`의 `generate_ddl model-invalid`                        |
| `violationCount`를 거른 것에서 셈                                              | `check-naming.test.ts`의 `kinds` 둘                                                                               |
| 얹은 보기의 `counts`를 파일의 모델에서 셈                                      | `validate-model.test.ts`의 "a changeset: model is { dir, id, name } and counts are of the view"                   |
| 모델 문제를 프로젝트 문제보다 앞에                                             | `validate-model.test.ts`의 "project issues come before the model issues …"                                        |
| `countModel`이 `words`를 세지 않음                                             | `validate-model.test.ts`의 `countModel` 둘과 `changeset`을 준 넷                                                   |
| 넘는 `startLine`을 첫 줄부터 자름                                              | `generate-ddl.test.ts`의 "FR-10: two contents …", `maxLines: 50`, 꽉 찬 마지막 쪽                                  |
| 모델이 없는 `validate_model {}`이 성공                                         | `matrix-check.test.ts`의 `validate_model no-model`                                                                |
| `model-invalid`의 `issues`에 경고도 실음                                       | `check-naming.test.ts`의 "the gate carries the errors of the view, not its warnings"(처음 판에서 살아남아 더했다)   |

단계 6: 테스트 일곱 파일을 먼저 쓰고 `main.ts`·`bin.ts`·`package.json`의 `bin` 없이 돌렸다: `main`은 가져올 모듈이 없어 파일째, `bin`은 `package.json`의 `bin`이 없어 파일째 실패했고 `package`의 `bin`과 `boundary`의 "있어야 할 것"이 실패했다. `scenario`·`same-result`·`large-*`는 이미 있는 서버로 도는 것이라 바로 통과할 길이었고(`large-list`는 테스트의 잘못 하나 — 코어 모델의 항목은 `{ data }`라 `entity.data.id` — 를 고친 뒤 통과), 아래 변이로 보았다. 구현 뒤 실패한 하나도 테스트의 잘못이었다(`bin.test.ts`가 `order`의 `keys` 전체를 PK 하나로 견줬다. 부록 D 2대로 `keys[0]`으로 고쳤다). 변이는 스크립트로 넣고(`bin`에 닿는 것은 빌드한 뒤) 적힌 파일만 돌린 뒤 되돌렸다.

| 변이(단계 6)                                                         | 실패한 테스트                                                                                                                                      |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6.9 (1) 시작 줄을 `console.log`로                                    | `bin.test.ts`의 여섯("every stdout line is a JSON-RPC message …", "stderr is the start line alone", "stdin closed at once …" 외), `boundary.test.ts`의 "console.log is in no product file" |
| 6.9 (2) `createServer`를 공장 안에서 부름                            | `main.test.ts`의 "the factory called twice: two McpServers over one server object share the open changeset"                                        |
| 6.9 (3) 적용이 다시 읽은 모델을 씀(`openModel`로 다시 읽은 것)        | `same-result.test.ts`의 변경안 쪽 열넷 전부                                                                                                         |
| 6.9 (4) 자동 적용의 `added`가 실행한 명령과 다름(`added.slice(0, 1)`) | `same-result.test.ts`의 자동 적용 쪽 다섯(한 호출이 명령을 둘 이상 내는 길. 첫 셋은 시나리오, `create_entity`의 속성 있는 둘)                    |
| 6.9 (5) `nextCursor`를 하나 어긋나게(`end - 1`)                      | `large-list.test.ts`의 AC-12(지금은 `large.test.ts`의 첫 테스트)                                                                                                                        |
| 6.9 (6) stdin이 닫혀도 끝나지 않음(`setInterval`)                    | `bin.test.ts`의 여섯("stdin closed at once …", "--auto-apply before the folder …", "no folder …" 외)                                               |
| 6.9 (7) `stat`의 실패를 모두 `Not a folder`로                        | `main.test.ts`의 "stat refused with EACCES …", "the reason of a stat failure is cut at 500 code points"                                            |

- **단계 6 리뷰 대응**(리드가 넘긴 제품 지적 하나, 리드의 판정 하나, 테스트 빈틈 여섯. 커밋 `F08: address the phase 6 review`. 스펙은 `b78e3a0`(D-07)로 다시 고정됐다):
  1. **제품**: 클라이언트가 stderr를 닫으면 시작 줄의 EPIPE가 잡히지 않은 예외가 되어 `initialize` 전에 종료 2였다. `main.ts`의 기본 `writeError`가 처음 쓸 때 `process.stderr.on('error', () => undefined)`를 한 번 단다(로그 통로가 막혀도 서버는 끝나지 않는다. 시작 줄 앞, 시작의 실패 줄 앞에도). 기본 `exit`는 CLI처럼 `process.exitCode = code`를 먼저 두고, 마지막 stderr 쓰기의 콜백에서 `process.exit(code)`, 못 오면 `unref`한 1초 타이머(`EXIT_WAIT_MS`)로 끝낸다. 테스트: 자식의 stderr를 바로 없앤 뒤에도 `initialize`가 답하고 stdin을 닫으면 종료 0.
  2. **리드의 판정(FR-11)**: `writeChanges`가 스스로 낸 저장 거부(`TypeError`가 아닌 `Error`, 문구가 `Cannot save: `로 시작)는 `io`다. `src/changeset/save.ts`의 `saveModel`이 그것을 `SaveRefused`(문구는 코어의 것, `cause`가 코어의 오류)로 바꿔 던지고, `server.ts`의 가름이 `SaveRefused`를 `io`로 낸다(stderr 줄 없음). `writeChanges`의 `TypeError`와 그 밖의 값은 그대로 지나 2장 24의 가름을 받는다(다른 호출의 가름은 그대로). 테스트(`apply.test.ts`, `auto-apply.test.ts`): `testing/fs.ts`의 `strayFs`가 정해진 어댑터 호출(`list entities`의 `n`번째) 바로 앞에 남의 파일 `entities/delivery.yaml`을 둔다. `n`은 같은 호출을 세는 어댑터로 한 번 돌려 센 `list entities`의 수(마지막 것이 `writeChanges`의 것)다. `apply_changeset`과 자동 적용 모두 `{ code: 'io', message: 'Cannot save: entities/delivery.yaml already exists and is not part of the model' }`, `console.error` 0번, 변경안 파일이 그대로(적용)·쓴 파일 0(자동 적용). `saveModel`을 직접 부른 단위 테스트가 `TypeError`(`different folders`)는 그대로, 저장 거부는 `SaveRefused`(`cause`)임을 본다.
  3. `bin.test.ts`: `--require`로 넣은 스크립트가 첫 stdout 쓰기(초기화의 답) 뒤 50밀리초에 던지게 해(시간에 기대지 않게 답에 걸었다) 예외(`boom\nx`)와 거부(`RangeError('rej')`)가 종료 2, stderr가 시작 줄과 `Unexpected error: boom\\nx`(한 줄 규칙)·`Unexpected error: rej`, stdout이 JSON-RPC 한 줄뿐임을 본다. **Node의 기본(`--unhandled-rejections=throw`)은 처리되지 않은 거부를 잡히지 않은 예외로 바꾸므로 `unhandledRejection` 처리기를 빼는 변이와 같은 결과다**. 그래서 거부를 `--unhandled-rejections=warn-with-error-code`로도 돌린다(그 처리기만이 답한다).
  4. `main.test.ts`의 `parseArgs` 표에 `['--']`와 `['--', 'd']`(둘 다 사용법 줄).
  5. `bin.test.ts`: 예제 사본을 가리키는 심볼릭 링크로 띄우면 시작 줄이 링크의 경로이고 닫힌 stdin에 종료 0.
  6. `boundary.test.ts`의 `constructor` 규칙: 진입 파일 밖에서 글이 `constructor`인 식별자와 글자 같은 리터럴(문자열, 바꿀 것 없는 템플릿)을 어디서든 막는다. 클래스의 `constructor()` 선언은 식별자가 아니라 그대로 된다. 자기 시험에 `const { ['constructor']: F } = f`, `({ constructor: F } = f)`, `({ constructor } = f)`, `Object.getOwnPropertyDescriptor(proto, 'constructor').value`, 객체의 `constructor:`·`{ constructor }`·`['constructor']:`를 더했다. **알려진 오탐**: `error.constructor.name`도 막힌다(표에 넣었다. 제품 코드에 없다). 실행 중에 지은 이름은 여전히 보지 못한다. 쓰지 않게 된 `memberName`을 지웠다.
  7. `bin.test.ts`의 자식 프로세스 테스트는 모두 `describe(…, { timeout: 30_000 })`(`CHILD_MS`) 아래다. 시기를 고정한 클라이언트는 `clients`에 넣고 `afterEach`에서 닫는다(그 자식도 함께 끝난다).
  8. 큰 모델의 세 파일을 `src/large.test.ts` 하나로 합쳤다(`beforeAll`에서 `largeModel()`과 연결 하나, 한도 120초. 테스트 셋은 그대로 `AC-12`, 한도 60초). 관문 스크립트는 리드가 고쳤고 이 계획의 사본을 그것과 바이트까지 같게 했다. 계획의 다른 언급(1장 AC 표, 2장 11, 3장의 파일 표, 6.7·6.9, 5장 "시간")도 고쳤다. 단계 6의 기록(표와 변이)은 그때의 파일 이름 그대로 두고 덧붙였다.
  - **기록(코드 변경 없음)**: stdin의 한 메시지가 10 MB를 넘으면 SDK의 전송이 알림 없이 연결을 닫는다(SDK의 한도. `StdioServerTransport`의 `maxBufferSize`). 호출을 처리하는 도중에 stdin이 닫히면 그 호출은 끝까지 돌아 변경안을 쓰지만 답은 나가지 않는다.

| 변이(6단계 리뷰)                                                     | 실패한 테스트                                                                                                     |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1 stderr의 `error` 처리기를 뺌(빌드한 뒤)                            | `bin.test.ts`의 "a closed stderr does not end the server …"                                                       |
| 1 `exit`가 `exitCode`만 둠(타이머도 지움)                            | `bin.test.ts`의 예외·거부 둘                                                                                      |
| 2 `SaveRefused`를 `io`로 내지 않음                                   | `apply.test.ts`·`auto-apply.test.ts`의 "a file put where the save is to write, after the read …"                  |
| 2 `TypeError`도 `SaveRefused`로                                      | `auto-apply.test.ts`의 "saveModel: a TypeError of writeChanges passes on as it is …"                             |
| 3 `unhandledRejection` 처리기를 뺌                                   | `bin.test.ts`의 "a rejection with --unhandled-rejections=warn-with-error-code …"(기본 모드의 둘은 같은 결과라 통과) |
| 3 처리기 둘을 뺌                                                     | `bin.test.ts`의 예외·거부 둘                                                                                      |
| 4 `--`를 폴더로 받음                                                 | `main.test.ts`의 `["--"]`                                                                                         |
| 5 `stat` → `lstat`                                                   | `bin.test.ts`의 "a symbolic link to a model folder starts …"                                                      |
| 6 리터럴을 보지 않음 / 식별자를 보지 않음                            | `boundary.test.ts`의 자기 시험 여섯 / 아홉                                                                       |

- **단계 5 리뷰 대응**(리드가 넘긴 제품 지적 하나와 테스트 빈틈 일곱. 커밋 `F08: address the phase 5 review`, 단계 4 리뷰 대응의 커밋 뒤에 따로):
  1. **제품(리드의 판정)**: `generate_ddl`의 `export-failed`는 `issues`에 **오류만** 싣는다(`model-invalid`와 같다. 문구의 `<n>`은 이미 오류의 수였다). 경고 100개 넘게 앞에 있으면 100개 자르기와 글의 20줄이 하나뿐인 오류를 가렸다. `src/tools/check.ts` 한 줄(`issues: errors`). 단계 5의 해석("`DdlIssue`를 그대로"는 경고 포함)을 따라 묶었던 `generate-ddl.test.ts`의 테스트를 오류만으로 바꿨고, 리뷰어의 픽스처(물리명 없는 속성 120개의 `memo`와 `TAG_NO` 충돌. 경고 120, 오류 1)로 오류가 `issues`와 글에 있고 `issueTotal`이 1인 것을 더했다.
  2. **기록(코드 변경 없음)**: 변경안을 얹은 보기의 `issues`와 `model-invalid`의 목록은 읽을 때의 문제 다음에 검증의 문제를 잇는다(`View.issues`의 차례). `changeset` 없는 `validate_model`은 코어(`validateProject`)가 정렬한 차례 그대로다. 두 길의 차례가 다르다.
  T1~T7. 테스트를 더했다(`generate-ddl`: 남은 줄이 하나일 때의 `nextLine` 182 두 사례와 마지막 쪽, 기본 `maxLines` 500(`memo` 400 속성으로 500줄 넘김 → `lines: 500`, `nextLine: 501`), 오류 하나의 `model-invalid`(`entities/bad.yaml` = `id: bad`, `name: 3`, `attributes: []`), D.6을 얹은 MySQL 148줄·5,115바이트. `check-naming`: 기본 쪽 100(속성 120개), 오류 하나의 `model-invalid`, 사전에 약어 없는 단어 `tag`(`태그`)를 더한 사본의 `checked 25`·`compliant 4`·`unassessable 2`·`rate 16`·`violationCount 21`·`total 23`과 `kinds: ['unassessable']`의 `total 2`·`violationCount 21`. `validate-model`: 이슈 150개(읽지 못한 엔터티 파일 75개)의 기본 쪽 100과 `nextCursor` `'100'`을 `{}`와 `{ changeset }` 둘로, 뿌리의 예제와 `sub/`의 사본에서 `{ model: '.' }`이 `sub/model.yaml`의 P02를 담음, 둘째 사전 파일(단어·용어·도메인 하나씩)과 배치 하나(`layouts/catalog.json`을 뺌)에서 `countModel`이 `validateProject`의 `counts`(`layouts 1`, `words 6`, `terms 5`, `domains 9`)와 같음). 이름이 사실과 달랐던 `validate-model.test.ts`의 "the default page is 100 and the largest 500"은 "limit 500 is taken and 501 is invalid input"으로 바꿨다. 수는 모두 리뷰어가 적은 값 그대로 나왔다. 단계 6에서 넘긴 "MySQL의 수"(148줄·5,115바이트)는 T7로 닫았다. 처음 커밋의 관문은 관문 7에서 걸렸다(`check-naming.test.ts`의 `'\nterms:\n'`의 `s:\`가 경로 무늬에 맞는다. 단계 3의 기록과 같은 덫). 그 글을 줄의 배열로 짓게 고쳐 커밋을 고쳐 쓴 뒤 관문을 다시 돌렸다.

| 변이(5단계 리뷰)                                         | 실패한 테스트                                                                                                     |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1 `export-failed`의 `issues`를 답의 문제 전부로          | `generate-ddl.test.ts`의 "export-failed carries the errors … only …", "export-failed after 120 warnings …"        |
| T1 `nextLine`을 하나 이르게 끝냄(`next < total`)         | `generate-ddl.test.ts`의 "exactly one line left …"                                                                |
| T2 `maxLines`의 기본을 2000으로                          | `generate-ddl.test.ts`의 "the default maxLines is 500 …"                                                          |
| T2 `check_naming`의 기본 쪽을 500으로                    | `check-naming.test.ts`의 "the default page is 100 …"                                                              |
| T2 `validate_model`(`changeset`)의 기본 쪽을 500으로     | `validate-model.test.ts`의 "the default page is 100 with a changeset too"                                        |
| T2 `validate_model`의 기본 쪽을 500으로                  | `validate-model.test.ts`의 "the default page is 100: 150 issues …"                                                |
| T3 관문이 오류 둘부터                                    | `check-naming.test.ts`·`generate-ddl.test.ts`의 "one error is enough for model-invalid …"                        |
| T4 `unassessable: 0`                                     | `check-naming.test.ts`의 "two attributes not assessable …"                                                        |
| T4 `violationCount`에 판정 불가도 셈                     | `check-naming.test.ts`의 "two attributes not assessable …", "kinds unassessable …"                               |
| T5 연 폴더를 고른 것을 "모두"로 보지 않음                | `validate-model.test.ts`의 "model \".\" with a copy in sub/ …"                                                    |
| T6 첫 사전 파일만 셈 / 단어를 마지막 파일로              | `validate-model.test.ts`의 countModel 둘                                                                          |
| T6 배치를 주제영역 − 1로 / 용어·도메인을 마지막 파일로   | `validate-model.test.ts`의 "countModel is validateProject’s with a second dictionary …"                           |

- **단계 4 리뷰 대응**(리드가 넘긴 지적 열셋. 커밋 `F08: address the phase 4 review`, 단계 6의 커밋 뒤에 따로. 제품 코드는 바뀌지 않았고 테스트만 더했다):
  1~6, 10, 11은 `edit.test.ts`의 "편집 도구: 4단계 리뷰"에, 7~9는 `apply.test.ts`의 "apply_changeset: 4단계 리뷰"에, 12는 `bin.test.ts`의 "2026-07-28 클라이언트"에, 13은 `boundary.test.ts`에 두었다(AC 번호를 달지 않았다). 받은 값(코어의 것): `order_item` → `order`의 거부는 `rolenameNeeds`가 `[{ attribute: 'ord_no', needed: true, reason: 'name-clash', suggestion: { name: '주문항목 주문번호', physical: { name: 'ORDER_ITEM_ORD_NO' } } }]`이고 글의 끝 줄이 `rolename needed for "ord_no": name-clash; suggested name: 주문항목 주문번호`, `customer`의 자기 참조에 `parentKey: 'ak_email'`이면 `email`(키를 넘기지 않으면 `cust_no`), D.4를 연 뒤 `delivery`의 자기 참조는 `dlvr_no`, `entities/bad.yaml` 사본의 자동 적용과 적용은 `issues: { errors: 2, warnings: 0 }`. 5는 난수를 `3f9a1c`, `000002`로 차례로 주어 둘째 변경안(`…-000002`)의 쓰기만 거부한다. 12는 SDK의 `StdioClientTransport`가 빌드한 `bin`을 띄우고 클라이언트를 `versionNegotiation: { mode: { pin: '2026-07-28' } }`로 만든다(메모리 전송으로는 이 판이 맞춰지지 않는다. 리뷰어의 확인). 자식은 `client.close()`가 `finally`에서 닫는다. 13: 진입 파일 밖에서 `constructor`라는 멤버를 읽는 것(`a.constructor`, `a['constructor']`, `{ constructor: x }`·`{ constructor }` 구조 분해)을 모두 막는다. 클래스의 `constructor()` 선언은 읽기가 아니라 그대로 된다. 문구는 `a constructor member is not to be read`로 바꿨다. 리뷰어의 세 조각은 받지 못해 같은 세 꼴(`(() => 0).constructor`, `x['constructor']`, `{ constructor: F } = () => 0`)을 자기 시험 표에 더했다. 정보 항목(`rolenameNeeds`가 `input.rolenames`를 보지 않음)은 리드의 지시대로 동작을 바꾸지 않았다.

| 변이(4단계 리뷰)                                                      | 실패한 테스트                                                                                                               |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1 `rolenameNeeds`의 `needed` 거르기를 뺌                              | `edit.test.ts`의 "rolenameNeeds carries only the needed attributes …"                                                       |
| 2 `parentKey`를 `rolenameNeeds`에 넘기지 않음                         | `edit.test.ts`의 "rolenameNeeds asks about the key given …"                                                                 |
| 3 거부의 `rolenameNeeds`를 읽은 모델에 물음                           | `edit.test.ts`의 "rolenameNeeds asks the view with the changeset …"                                                         |
| 4 잇는 호출의 `title`을 쓰지 않음                                      | `edit.test.ts`의 "a new title on a joining call replaces the first"                                                         |
| 5 맵을 쓰기 전에 고침                                                 | `edit.test.ts`의 "a new changeset whose write fails is io and the open changeset stays the one before"                      |
| 6 자동 적용의 `issues`에서 읽은 문제를 뺌                             | `edit.test.ts`의 "auto-apply: issues count the read errors too …"                                                           |
| 7 적용 뒤 맵을 언제나 비움                                            | `apply.test.ts`의 "applying a changeset given by id that is not the open one keeps the open one open"                       |
| 8 지우기 전에 맵을 비움                                               | `apply.test.ts`의 "after the changeset file could not be removed, a plain apply_changeset {} still finds it …"              |
| 9 적용의 `issues`에서 읽은 문제를 뺌                                  | `apply.test.ts`의 "the issues of an apply count the read errors too …"                                                      |
| 10 `pending`의 키 차례 `id` ↔ `file`                                  | `edit.test.ts`의 "pending: the keys in the order change, kind, id, file"                                                    |
| 11 봉투에 글인 `name`이 없으면 `initialize`로                         | `edit.test.ts`의 "clientAuthor: an envelope without a name …", "… not a string is left out"                                 |
| 11 글이 아닌 `version`을 실음                                         | `edit.test.ts`의 "clientAuthor: a name or version that is not a string is left out"                                         |
| 11 `null` 봉투를 봉투로 봄                                            | `edit.test.ts`의 "clientAuthor: a null envelope is no envelope …"                                                           |
| 12 처리기에 봉투 대신 `undefined`(빌드한 뒤)                          | `bin.test.ts`의 "a client pinned to 2026-07-28 over stdio …"                                                                |
| 13 멤버 읽기 규칙을 `.constructor.constructor`만 보던 판으로(부르기 규칙도 뺌) | `boundary.test.ts`의 자기 시험 넷(`[].constructor(…)`, `o['constructor'](…)`, 더한 `(() => 0).constructor`, `x['constructor']`. 구조 분해는 따로 둔 규칙이 잡는다) |

- **단계 3 리뷰 대응**(리드가 넘긴 지적. 커밋 `F08: address the phase 3 review`, 단계 4의 커밋 뒤에 따로):
  1. 처리기가 던지지 않게 했다(위 "단계 3의 세부"의 고친 두 문장). 테스트: 쓰기가 폐기된 Proxy·트랩이 던지는 Proxy로 거부하는 어댑터(`internal`, `unknown error`, stderr 한 줄), `vi.doMock`으로 던지게 한 `inputProblem`(`internal`), `guardAdapter`에 `cause` 게터가 던지는 값·`has` 트랩이 던지는 Proxy·폐기된 Proxy(거짓, 던지지 않음).
  2. `changeset`을 준 호출의 도구 오류 `issues`에 자리가 없다. `model.test.ts`의 깨진 `model.yaml` 사례를 `toEqual`로 바꿨다.
  3. `boundary.test.ts`: 막는 이름에 `global`, `self`를 더했다. 전역 이름은 값 자리의 식별자만 본다(`a.b`의 `b`, 객체·클래스·인터페이스의 키, 열거 멤버의 이름, 글은 아니다. 글 값은 금지어 목록에만 쓴다). `constructor` 멤버를 부르는 것과 `.constructor.constructor`(대괄호 포함)를 막는다. 자기 시험: 막는 넷, 지나는 다섯(키, 글, 멤버, 클래스, 인터페이스), 값 자리 다섯. 판정기의 시험 하나(`process.getBuiltinModule`에서 `getBuiltinModule`도 걸린다는 것)는 그 이름이 이제 멤버 자리라 `getBuiltinModule('node:fs')`로 바꿨다(`process`는 여전히 걸린다). 관문 스크립트는 고치지 않았다.
  4. 위 "단계 3의 세부"에 다른 realm의 `FileNotFoundError`를 적었다.
  5~16. 테스트를 더했다: 파일 이름이 ID 순이 아닌 사본(`misfiled`: `entities/aaa.yaml`이 `tag`, `relationships/a.yaml`이 `order_ships_to`, `subject-areas/a.yaml`이 `sales`, 둘째 서브타입 `subtypes/a.yaml`의 `zz_kind`)으로 `list_entities`(두 길), `get_entity`(관계·서브타입·주제영역), `get_subject_area`, `search_model`의 정렬, 꽉 찬 마지막 쪽, 빈 폴더의 `cursor: 'x'`(어댑터 호출 0번), 깨진 `model.yaml`과 `entities/bad.yaml`(문제는 `model.yaml`의 것만), 파일 그대로의 보기의 `R02`(`viewOf`를 직접), `startCall`과 자르기와 stderr의 한 줄(공유한 오류 하나: 첫 호출은 거부라 `io`, 둘째는 코어가 같은 값을 다시 던져 `internal`), `ddlResult`의 `undefined` 키, 속성 없는 엔터티의 행(`attributes: 0`), `term`이 답을 바꾸는 `lookup_term`, 영역 묶음의 `definition`, 읽지 못한 `entities/bad.yaml` 옆에 `bad`를 만드는 변경안(코어의 `id-taken`, `stale: true`). 그리고 `missing`의 차례와 같은 ID의 주제영역 둘(리뷰어의 M31, M33).
  - 단계 4의 정렬: `pending`의 `file` 순은 "pending 여섯 종류"가 잡는다(목록 차례와 파일 순이 다르다: 사전이 맨 앞). 변경안 ID의 순은 단계 3의 `withPending`이 잡는다. `written`·`removed`는 코어의 답이다.
  - 리뷰어의 변이를 이 판에 다시 돌렸다(`TARGET=packages/mcp`): 지적 5~16의 것은 모두 실패한다. 살아남은 것은 결과가 같은 변이다: M08(`reservedFiles`에 경고의 파일도. 경고는 읽은 파일의 것이라 `listReservedFiles`에 이미 있다), M32(행의 `attributes`를 `optional`로. 형식이 `attributes`를 요구하고 `entity.create`가 `[]`를 두어 값이 `undefined`인 엔터티가 없다), M39(고르기에서 `models`를 자르지 않음. `errors.ts`가 다시 자른다), M54(`await call()`을 둘로 나눔), M35'(`ToolFailure`이면서 어댑터의 거부인 값. 어댑터는 `ToolFailure`를 던지지 않는다). 바뀐 코드에 맞춰 다시 쓴 M03·M04·M28·M01c와 새 변이(가름을 `try` 밖으로, 입력 검사를 `try` 밖으로, `changeset`을 준 오류의 자리를 둠)는 모두 실패한다.

- **단계 2 리뷰 대응**(리드가 넘긴 지적 일곱. 커밋 `F08: address the phase 2 review`, 단계 3의 커밋 뒤에 따로):
  1. `search_model.kinds`와 `check_naming.kinds`의 항목을 `{ type: 'string', enum: [...] }`로 했다(리드의 판정. 부록 A에 넣을 말로 `docs/handoff/mcp-server-pending-spec.md`의 7). 타입이 없으면 Ajv의 `uniqueItems`가 모든 쌍을 깊이 견주어(4만 개에 6~28초, 대기열을 막는다) 깊이 1만의 배열 둘에서 `RangeError`를 던졌다. 타입이 있으면 해시로 보고 글이 아닌 항목은 건너뛴다. 겹친 항목의 문구는 `(items ## 1 and 0 are identical)`이 됐다(Ajv의 해시 길은 배열을 뒤에서부터 돌아 먼저 본 색인을 앞에 적는다). 더한 테스트: 깊은 배열 둘이 던지지 않고 `/kinds/0 must be equal to one of the allowed values`(항목마다 `type`과 `enum` 둘이 나고 코드 단위 순의 첫 것이다. Ajv 자신의 문구), 낸 스키마의 `kinds.items.type`이 `'string'`, 서로 다른 글 2,000개의 `kinds`에서 항목을 읽는 수가 `10 × n` 이하(`Proxy`로 숫자 키의 `get`을 센다. 시간을 재지 않아 결정적이다. 쌍마다 견주면 약 200만 번이라 걸린다).
  2. `boundary.test.ts`: 상대 경로가 `*.test`(확장자를 뗀 이름)로 가면 `<파일>: <지정자> is a test file`이다.
  3. `bin.ts`가 `main.ts`를 가져오는 것 말고 진입 파일(`bin`, `main`)로 가는 상대 경로는 `is an entry file`이다(다시 내보내기로 `node:*`를 우회하지 못하게).
  4. 진입 파일 밖에서 이름 `eval`, `Function`, `globalThis`, `Reflect`를 막는다(전역 다섯과 같은 표). 금지어(`slugify`, `serializeModel`, `writeModel`, `importDdl`, `yaml`, `node:child_process`)는 원문 검색에 더해 파서가 이스케이프를 푼 식별자·글 값과 지정자로도 본다(`needleProblems`). **알려진 남은 구멍**: 계산한 멤버 접근(`o['wri' + 'teText']`, 글을 이어 만든 이름)은 보지 못한다.
  5. 글자가 아닌 `import(…)`는 원문의 정규식 대신 파스 트리(`CallExpression`의 `ImportKeyword`와 글자가 아닌 인자)로 찾는다. 글과 주석 안의 `import (`는 걸리지 않는다.
  6. 살아남은 변이를 잡는 테스트: `create_entity { bogus: 1 }` → `/ must NOT have additional properties`(코드 단위 순은 `N`이 `h`보다 앞이고 로캘 순은 반대임을 같은 테스트가 보인다), 열세 키를 거꾸로 준 몸통의 키 차례, `expandRefs`의 모르는 `$ref`가 던짐과 `allOf` 배열 안의 `$ref`가 펼쳐짐.
  7. `errors.ts`의 `finishBody`가 `models`·`changesets`를 10개로 자른다(부르는 쪽도 이미 자른다. 둘 다 같은 결과다). `successResult`와 `ddlResult`는 값이 `undefined`인 맨 위 키를 `structuredContent`와 글에서 뺀다(부록 B. 맨 위만이다. 도구들은 안쪽 객체를 만들 때 값이 없는 키를 넣지 않는다). 단계 0·1 리뷰 커밋 `465b99f`의 수를 위의 표에 더했다.

| 변이(2단계 리뷰 대응)                                         | 실패한 테스트                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1 `search_model.kinds`의 항목에서 `type`을 뺌                 | `schemas/check.test.ts`의 "a large kinds list …", "repeated kinds of search_model", "two very deep arrays …"; `schemas/schemas.test.ts`의 "the read tools (appendix A.1)", "search_model: the published kinds items are typed strings" |
| 1 `check_naming.kinds`의 항목에서 `type`을 뺌                 | 같은 다섯의 `check_naming` 쪽                                                                                         |
| 2 테스트 파일로 가는 상대 경로를 막지 않음                    | `boundary.test.ts`의 "… './x.test.js' is refused", "… '../model.test.js' is refused"                                 |
| 3 진입 파일로 가는 상대 경로를 막지 않음                      | `boundary.test.ts`의 `main.ts`·`server.ts`·`tools/read.ts`의 "is refused" 셋                                         |
| 4 `eval`·`Function`·`globalThis`·`Reflect`를 표에서 뺌        | `boundary.test.ts`의 "<이름> is refused outside the entry files …" 넷                                                |
| 4 금지어를 원문으로만 찾음                                    | `boundary.test.ts`의 "a needle written with escapes is caught: …"(이스케이프 셋)                                      |
| 5 글자가 아닌 `import(`를 원문 정규식으로                     | `boundary.test.ts`의 "prose and comments that hold \"import (\" are no import()"                                     |
| 6 `checkInput`이 로캘 순으로 고름                             | `schemas/check.test.ts`의 "create_entity { bogus: 1 }: the first in code unit order …"                              |
| 6 `errors.ts`의 키 차례를 바꿈(`generated`↔`generatedKey`, `models`↔`changesets`, `stale`↔`generated`, `generatedKey`↔`rolenameNeeds`) | `errors.test.ts`의 "all thirteen keys, given in reverse …"(넷 모두)                                |
| 6 `expandRefs`가 모르는 `$ref`를 `{}`로                       | `schemas/schemas.test.ts`의 "an unknown $ref throws"                                                                 |
| 6 `expandRefs`가 배열을 펼치지 않음                           | `schemas/schemas.test.ts`의 "a $ref inside an allOf list is expanded"                                               |
| 7 `models`·`changesets`를 자르지 않음                         | `errors.test.ts`의 "models and changesets are cut at ten (FR-11)"                                                    |
| 7 `undefined`인 키를 둠                                       | `errors.test.ts`의 "a success leaves out the keys whose value is undefined (appendix B)"                             |

- 계획 리뷰 1회차(Codex, REVISE, 주요 6·경미 3): 리드가 아홉을 모두 받았다. 반영한 자리는 머리말의 목록.
- `internal`의 사례(리드, 2026-12-01): 이상한 나열을 돌려주는 어댑터를 받아들였다. 가름은 2장 24.
- 계획 리뷰 2회차(Codex, REVISE, 주요 3): 리드가 셋을 모두 받았다. (1) 관문의 AC 셈을 그 AC의 MCP 파일로 거르고 자기 시험을 더했다(5장, 2장 22, 6장 위험 14) (2) 편집 셋의 `invalid-command` 행을 `hugeText`로(1장, 4.10) (3) `create_entity`의 `ambiguous-target`을 `duplicateSubjectAreas`로(1장, 4.10). 그리고 `malformedList`에서 던지는 곳을 바로 적었다(1장, 2장 24, 3.1).

---

Last Updated: 2026-12-02 02:25
Status: 단계 7 끝. AC-15는 2026-12-02에 리드가 했다(결정 기록 D-09). 7.5는 필요 없었다(조건 키워드가 든 스키마를 Claude Code가 받았다)
