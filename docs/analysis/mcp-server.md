# F08 `mcp-server` 분석 보고서

**분석일**: 2026-12-01
**대상**: `packages/mcp`의 stdio MCP 서버 `erdmaker-mcp`, 도구 13개, 변경안 파일(`.erdmaker/changesets/`), 자동 적용 (브랜치 `feature/mcp-server`, HEAD `ad301de`)
**스펙**: [docs/specs/mcp-server.md](../specs/mcp-server.md) FR-01~FR-15, AC-01~AC-26, 결정 1~32, [부록](../specs/mcp-server-appendix.md) A~E. 결정 기록 [docs/decisions/mcp-server.md](../decisions/mcp-server.md) D-00~D-04
**환경**: Node 22.23.3, WSL2, TypeScript 6.0.3(저장소의 것). 빌드돼 있던 `packages/core/dist`(20:50 빌드)를 썼다. 저장소의 `pnpm test`는 돌리지 않았다(같은 때 돌던 기준 실행은 5,539 통과·3 건너뜀, 165초). SDK는 저장소 밖 임시 폴더에만 설치했다(`npm install @modelcontextprotocol/server@2.4.0 @modelcontextprotocol/client@2.4.0 ajv@8`).

표기: **[확인: 스크립트]** 이 세션에서 실행해 확인함(스크립트는 저장소 밖 임시 폴더 `analyze/proto/`에 있고 올리지 않는다). **[읽기]** 코드·문서를 읽어 확인함. **[어림]** 돌려 보지 않고 판단함.

## 0. 요약

1. **시제품으로 부록 D가 끝까지 돈다.** 스펙대로 짠 임시 서버(도구 13개 전부, JS 약 520줄, `@erdmaker/core`의 빌드만 가져옴)를 SDK 클라이언트로 **stdio** 에 이어 부록 D의 1~12를 보냈다. ID 다섯(`delivery`, `dlvr_no`, `dlvr_dtm`, `pk`, `order_delivery`), 변경안 ID `20261201t093012z-3f9a1c`, `commands` 4 → 5, `pending`, `generated` 하나와 `generatedKeys: []`, 모델 파일이 예제와 바이트까지 같음, `.gitignore`가 `*\n`, 적용 뒤 `written` 둘·`removed: []`·`issues {0,0}`, 엔터티 11·관계 12, DDL PostgreSQL 197줄·7,061바이트·테이블 11·컬럼 38·FK 13, MySQL 148줄·5,115바이트, 12의 문구까지 **모두 스펙과 같다**. [확인: `scenario.mjs`]
2. **스펙과 다른 것 둘**(시나리오 안): 부록 D.6의 변경안 글은 `"attributes": ["dlvr_no"]`를 한 줄로 적었는데 FR-03의 쓰기 규칙(`JSON.stringify(값, null, 2)`)은 배열을 여러 줄로 쓴다. 그래서 "author만 다르다"는 바이트 비교가 깨진다(1,442 대 1,426바이트, 다른 곳은 그 배열 하나). 부록 B.1의 예 `search_model { "query": "주문" }`의 `total` 12는 스펙 자신의 규칙으로 **11**이다(속성이 5가 아니라 4). [확인: `d6bytes.mjs`, `scenario.mjs`의 1b, `grep`]
3. **부록 C.3의 11줄과 AC-05의 글 세 줄이 문구까지 그대로 나온다.** 그 호출 동안 어댑터 쓰기는 0번이다. AC-06, AC-10, AC-11, AC-17, AC-18, AC-19(999,957 코드 단위), AC-20~AC-26도 시제품에서 스펙이 적은 대로 나왔다. [확인: `c3.mjs`, `acs.mjs`, `holes.mjs`, `ac19.mjs`]
4. **스펙 7장의 확인 항목**(B): `fromJsonSchema(schema, validator?: jsonSchemaValidator)`이고 검사기는 `{ getValidator<T>(schema): (input) => { valid, data, errorMessage } }`다. 모두 받는 검사기를 주면 처리기가 받은 값을 그대로 받고 SDK의 Ajv는 만들어지지도 않는다. `arguments`를 빼면 처리기는 `{}`를 받고, 객체가 아닌 `arguments`는 SDK가 프로토콜 오류 `-32602`로 막는다. **`serveStdio`의 공장 함수는 한 연결에서 두 번 불릴 수 있다**(`server/discover`로 떠본 뒤 `initialize`로 돌아오는 클라이언트). 메모리 어댑터는 점 폴더를 Node 어댑터와 같게 나열한다(다른 것은 빈 폴더가 남느냐뿐). Ajv(`strict: false`)는 35종을 모두 컴파일하고 아무것도 쓰지 않는다. [확인: `raw.mjs`, `ctx-client.mjs`, `dots.mjs`, `ajvcheck.mjs`]
5. **새로 찾은 것**: SDK 2.4.0은 프로토콜 2026-07-28("modern")도 말한다. 그 길에서는 `server.server.getClientVersion()`이 `undefined`라 변경안의 `author.client`·`clientVersion`이 빠진다. 클라이언트 정보는 처리기의 `ctx.mcpReq.envelope['io.modelcontextprotocol/clientInfo']`에 있다. SDK 클라이언트의 기본은 예전 길(2025-11-25)이고 `versionNegotiation: { mode: 'auto' }`를 주면 modern이 된다. [확인: `era.mjs`, `ctx-client.mjs`]
6. **라이선스**(C): 서버의 실행 의존성은 `@modelcontextprotocol/server`·`core` 2.4.0(Apache-2.0)과 `zod` 4.6.7(MIT) 셋뿐이다. 서버의 `dist`에는 ajv·ajv-formats·fast-uri·json-schema-traverse·fast-deep-equal·@cfworker/json-schema·content-type이 **묶여 들어가 있고**(MIT, fast-uri만 BSD-3-Clause), 테스트용 클라이언트가 MIT 8·ISC 2를 더한다. GPL·AGPL·모름은 없다. [확인: 설치한 `package.json`, 소스맵, `npm view`]
7. **기록 확인의 구멍**(E): 8장의 둘(기록 없는 손으로 쓴 변경안, 가리킨 뒤 지우는 변경안)은 스펙 말대로 조용히 엉뚱한 속성을 고친다. 지나치게 막는 경우도 말대로다. 다만 **서브타입 멤버 ID의 구멍은 없다**: 밖에서 같은 ID의 관계가 생기면 멤버가 `order_tag_2`가 되어 `subtype.updateMember`가 코어의 `not-found`(`stale: true`)로 걸린다. 8장의 그 문장이 틀렸다. [확인: `holes.mjs`]
8. **시간**(F): 합성 363 테이블(속성 4,041, 관계 478)에서 읽기 도구 한 번이 중앙값 1.65~1.74초, 편집 도구가 1.85~1.92초, `apply_changeset`이 1.71초다. `loadModel` 하나가 1.64초다. "약 1.9초"는 편집 쪽의 값으로 맞다. [확인: `timing.mjs`, 5회]
9. **범위**(G): 내 어림으로 스펙 전체는 약 4.4일이다. 리뷰어가 꼽은 셋 가운데 `search_model`의 정확히 같은 것 먼저와 `check_naming.kinds`는 합쳐 한 시간도 안 되므로 덜어 봐야 소용이 없다. 큰 모델의 준수 검사 나누기 테스트는 일이 아니라 **시간**이 문제다: 기본 쪽(100)으로 37쪽을 돌면 약 43초(잰 값), DDL 25쪽이 약 29초(어림)로 `pnpm test`에 1분 넘게 더한다. `limit: 500`·`maxLines: 2000`으로 돌면 합쳐 약 17초다. 권고는 기능은 남기고 그 테스트의 쪽 크기만 키우는 것, 그리고 계획을 4일로 잡는 것이다(5장).
10. **설계 권고**: `design_recommendation: none`. 스펙이 층, 파일 형식, 오류의 모양까지 정했다. 고칠 것은 스펙의 문장 몇 개다(2장).

## 1. 돌려 본 것과 결과

시제품은 스펙의 규칙을 그대로 옮긴 것이고 구현이 아니다. 저장소의 빌드된 코어(`packages/core/dist`)를 절대 경로로 가져오고 SDK 2.4.0과 Ajv 8.20.0(`ajv/dist/2020.js`)을 쓴다. 공통 정의는 실행 중에 `format/v0/schema/common.schema.json`에서 읽어 `$ref`를 펼쳤다.

### 1.1 부록 D 수용 시나리오 (AC-01, AC-02, AC-09) [확인: `scenario.mjs`, stdio, SDK 클라이언트 이름 `claude-code`/`2.1.333`]

| # | 부록 D | 실측 |
| --- | --- | --- |
| 프로토콜 | SDK가 맞추는 대로 | `2025-11-25`, 서버 정보 `{ name: 'erdmaker', version: '0.0.0' }`, 도구 13개 |
| 1 | `results`에 `order`(주문, `ORDERS`) | 맞다. 차례 `order`(이름이 통째로 같음) → `customer`(정의) → `order_item` |
| 2 | `entity.keys[0]` = `{ id: 'pk', kind: 'primary', attributes: ['ord_no'] }` | 맞다 |
| 3 | `naming.status`가 `unmatched` | 맞다(`unmatched: ['배송']`). `고객번호`는 B.1의 예와 같다(`term`, `cust_no`, `domains`에 `number`) |
| 4 | `applied: false`, `changeset {id, file, commands: 4, created: true}`, `added` ID 차례, `pending` 하나 | 맞다 |
| 5 | `commands: 5`, `created: false`, `order_delivery`, 자식의 끝 속성 `ord_no`와 `migratedFrom`, `pending` 둘 | 맞다 |
| 6 | 변경안 글이 아래 글과 같다(author만 다르다), `.gitignore` `*\n`, 다른 파일은 바이트까지 같다 | **JSON으로는 같고 바이트로는 다르다**(2장 S2). `.gitignore`와 모델 파일은 맞다 |
| 7 | `not-found` | 맞다(`entity "delivery" does not exist`) |
| 8 | 속성 셋 | `dlvr_no`, `dlvr_dtm`, `ord_no` |
| 9 | `applied: true`, `commands: 5`, `written` 둘, `removed: []`, `issues {0,0}`, 변경안 파일 없음 | 맞다. Node 어댑터에서는 빈 `changesets/` 폴더와 `.gitignore`가 남는다 |
| 10 | `ok: true`, 엔터티 11, 관계 12 | 맞다(`counts`의 나머지는 예제와 같다) |
| 11 | 197줄, 테이블 11·컬럼 38·FK 13, 7,061바이트 | 맞다. `content`가 둘이고 둘째가 `text`와 같다. MySQL 148줄·5,115바이트 |
| 12 | `changeset-not-found`(`No open changeset for model ".". Pending: none`) | 맞다 |
| stderr | 시작 한 줄 | 시작 줄만(시제품이 일부러 찍은 공장 호출 줄은 빼고) |

### 1.2 부록 C.3와 그 밖의 수용 기준 [확인: `c3.mjs`, `acs.mjs`, `holes.mjs`, `ac19.mjs`, `ac11.mjs`, `rawbin.mjs`, 메모리 어댑터]

- **C.3의 11줄**: `code`, `message`, `index`, `issues[0]`의 `rule`·`file`·`path`, `rolenameNeeds`가 표와 글자까지 같다. 편집 도구의 거부에는 `command`가 실린다. AC-05의 도구 오류 글 세 줄도 같다. 그 호출들 동안 어댑터의 `writeText`·`remove`가 0번이다(AC-04).
- **AC-17**: `generate_ddl`·`check_naming`이 `model-invalid`, 문구 `The model has 2 validation error(s); see validate_model`, `issues`가 `entities/bad.yaml`의 `schema` 둘. `validate_model`은 `ok: false`, `errors: 2`.
- **AC-20**: `validate_model {}`의 앞 둘이 `P01`(`a/model.yaml`, `b/model.yaml`). `check_naming { model: 'a' }`는 `checked: 27`, `generate_ddl { model: 'a', dialect: 'mysql' }`은 137줄. 모델 없이 `list_entities`는 `model-required`(`Several models (2): a, b; pass "model"`, `models: ['a','b']`, AC-10).
- **AC-24**: 부록 D의 값과 같다(`model: { dir: 'a' }`, `errors: 5`, 앞 둘의 `schema` 오류와 `line`·`column`, 나머지 셋 `R12`, `b`는 `{ dir: 'b' }`, `{}`는 `model` 키 없음, `list_entities { model: 'a' }`와 변경안을 준 `validate_model`은 `model-unreadable`).
- **AC-25**: 얹은 보기의 `check_naming` 위반(`path: /attributes/0/name`, `attribute: newattr`)과 `generate_ddl` 경고(`physical-name-missing`, `/attributes/0`)에 `line`·`column`이 없다. 파일 그대로면 위반 27개 모두 자리가 있고 `checked 27`, `compliant 4`, `rate 14.8`, `violationCount 23`.
- **AC-21**: 빈 `commands`는 세 길 모두 `invalid-command`(`/commands must NOT have fewer than 1 items`), `changeset: 'empty'`, `stale`·`index` 없음.
- **AC-26**: 대상 엔터티를 지운 뒤 13개 도구 모두 `not-found`, `stale: true`, `index`, `changeset`.
- **AC-22**: 지우기만 실패하는 어댑터에서 `io`(`The model was written, but the changeset file could not be removed: EACCES: permission denied`). 실패를 풀고 다시 부르면 만드는 변경안은 `id-taken`(`stale: true`), `rename` 하나의 변경안은 성공.
- **AC-18, AC-23**: 부록 D의 문구 그대로 `changeset-stale`이고 `generated` / `generatedKey`가 실린다. `changeset`을 준 `get_entity`와 이어 붙이는 `rename`도 같다. AC-23의 두 갈래의 `added`와 `generatedKeys`가 부록 D와 같다.
- **AC-19**: 코어가 `id` 없이 받는 가장 긴 `note`는 999,957 코드 단위이고, 그 값의 `create_entity`는 `invalid-command`(`command has more than 1000000 characters of text`)이며 변경안 파일이 생기지 않는다. 10 줄이면 받고 적용된다.
- **AC-11**: 새 `createServer`(열린 변경안의 맵이 빈 것)에서 `changeset`으로 이어 붙이면 `created: false`, `commands: 2`. `newChangeset: true`면 파일이 둘이다.
- **AC-06**: 자동 적용에서 `create_entity`(PK 속성 하나)는 `applied: true`, `added`가 명령 셋, `written: ['entities/delivery.yaml']`, 어댑터의 쓰기가 그 파일 하나뿐이고 `.erdmaker/`가 없다.
- **AC-13에 해당하는 stdio**: stdout의 모든 줄이 JSON-RPC이고 stdin을 닫으면 종료 0. 시작의 실패(인자 둘, `--auto-apply` 둘, `-x`, 빈 글 인자, 없는 폴더, 파일)는 종료 2, stdout 0바이트, FR-01의 줄 하나. 처리를 한 번에 하나씩 하는 대기열이 있어도 SDK가 막은 요청(객체가 아닌 `arguments`)의 답은 앞의 호출보다 먼저 나간다(응답 순서는 요청 순서가 아니다).

### 1.3 스펙 7장의 확인 항목 (과제 B)

| 항목 | 결과 |
| --- | --- |
| `fromJsonSchema`의 검사기 | 선언은 `fromJsonSchema<T = unknown>(schema: JsonSchemaType, validator?: jsonSchemaValidator): StandardSchemaWithJSON<T, T>`. `jsonSchemaValidator`는 `{ getValidator<T>(schema: JsonSchemaType): JsonSchemaValidator<T> }`, 돌려줄 함수는 `(input: unknown) => { valid: true; data: T; errorMessage: undefined } \| { valid: false; data: undefined; errorMessage: string }`. `getValidator`는 `fromJsonSchema`를 부를 때 한 번 불린다. 둘째 인자가 없을 때만 SDK가 안에 묶은 Ajv(`DefaultJsonSchemaValidator`)를 만든다. TypeScript 6.0.3에서 `getValidator<T>(_schema: JsonSchemaType): JsonSchemaValidator<T> { return (input) => ({ valid: true, data: input as T, errorMessage: undefined }); }`가 `skipLibCheck` 켜고 끄고 모두 통과한다 [확인: `ts/check.ts`] |
| SDK의 입력 검사를 끌 수 있나 | 된다. 모두 받는 검사기를 준 도구에 `{ name: 3, zz: 1 }`을 보내면 처리기가 그대로 받고, 시제품의 Ajv가 `invalid-input`을 낸다. `arguments`가 없으면 처리기는 `{}`를 받는다. `arguments`가 객체가 아니면(`"x"`) SDK가 `tools/call`의 요청 검사에서 `-32602`(`Invalid tools/call request: …`)를 내고 처리기에 오지 않는다. FR-11의 "깨진 요청"에 든다 [확인: `raw.mjs`, `rawbin.mjs`] |
| `serveStdio`의 공장 함수가 불리는 수 | **보통 한 번, 두 번일 수 있다.** SDK 클라이언트(기본, `auto`, `pin: 2026-07-28`)로는 한 번이었다. 같은 프로세스에 `server/discover`(modern 봉투)를 보낸 뒤 예전 `initialize`를 보내면 `factory 1 era=modern`, `factory 2 era=legacy`로 두 번이고 첫 인스턴스는 버려진다. 공장은 `{ era }`를 받는다. 클라이언트의 `auto`는 stdio에서 형제 프로세스를 하나 더 띄워 떠보므로 서버 프로세스가 두 번 뜬다(그 프로세스의 stderr는 버려진다) [확인: `raw.mjs`, `era.mjs`, `stdio.mjs`의 `serveStdio` 읽기] |
| 메모리 어댑터와 점 폴더 | 같다. 두 어댑터 모두 `.erdmaker`를 디렉터리로, `.gitignore`를 파일로 나열하고, `findModels`·`validateProject`·`loadModel`·`listReservedFiles`의 답이 변경안 폴더가 있든 없든 같다. 다른 것: 변경안을 다 지우면 Node는 빈 `changesets/`를 남기고 메모리는 폴더가 사라진다. 어댑터의 `list`는 순서를 약속하지 않으므로(Node 쪽은 `readdir` 순서) 서버가 정렬해야 한다 [확인: `dots.mjs`, 읽기: `core/src/node/fs.ts:342`] |
| Ajv `strict: false` | `commandSchemas` 35종을 공통 정의로 펼친 스키마가 `Ajv2020({ allErrors: true, strict: false })`로 모두 컴파일되고 알림이 없다. 기본 설정은 알림 9종(`allowUnionTypes` 7, `missing type "object"` 2)을 `logger.warn`으로 쓴다. 쓰인 키워드는 `allOf`·`if`·`then`·`else`·`oneOf`·`not`·`propertyNames`·`uniqueItems`. 조건 키워드가 맞게 돈다: `many-to-many`에 `cardinality.parent`를 주면 거부, `child: 'exactly'`에 `count`가 없으면 `/cardinality must have required property 'count'`(코어의 `invalid-command`와 같은 문구), `default: [1]`은 코드 단위 순 첫 문구가 `/default must be object`(코어와 같다). `domain`과 `dataType`을 함께 주면 `/ must NOT be valid`다 [확인: `ajvcheck.mjs`] |
| TypeScript 6과 `"types": ["node"]` | 저장소의 `tsc` 6.0.3, `NodeNext`, `types: ["node"]`로 SDK 2.4.0의 `McpServer`·`fromJsonSchema`·`serveStdio`·`CLIENT_INFO_META_KEY`와 `ajv/dist/2020.js`를 쓰는 파일이 통과한다. `ctx.mcpReq.envelope`의 타입이 `Partial<{}>`라(묶은 `.d.mts`에서 `RequestMetaEnvelope = {}`) 캐스트가 필요하다 [확인: `ts/check.ts`] |
| 클라이언트 정보 | 예전 길은 `getClientVersion()`이 `{ name, version }`, modern 길은 `undefined`이고 `ctx.mcpReq.envelope[CLIENT_INFO_META_KEY]`에 있다. `getClientVersion`은 2.4.0에서 `@deprecated`다(린트는 타입 정보 규칙을 쓰지 않아 걸리지 않는다) [확인: `ctx-client.mjs`] |
| 능력 | `capabilities: { tools: {} }`를 줘도 SDK가 `tools.listChanged: true`를 알린다. `{ tools: { listChanged: false } }`면 `false`다 [확인: `cap.mjs`] |
| stdin이 닫힐 때 | 종료 0이다. SDK 문서가 "stdin이 끝날 때 처리 중인 요청은 중단되고 답하지 않는다"고 적는다. 테스트는 답을 다 읽은 뒤 stdin을 닫아야 한다 [확인: `rawbin.mjs`, 읽기: `stdio.d.mts`] |

### 1.4 기록 확인의 알려진 구멍 (스펙 8장, 과제 E) [확인: `holes.mjs`]

| 8장의 말 | 실측 | 판정 |
| --- | --- | --- |
| 기록(`generated`)이 없는 손으로 쓴 변경안은 확인하지 않는다 | `relationship.create` + `attribute.update`(`delivery.ord_no`)를 기록 없이 두고, 밖에서 상관없는 `ord_no`를 더한 뒤 적용하면 성공한다. 결과 `ord_no:배송주문번호 ord_no_2:주문번호(이주)`: 엉뚱한 속성이 고쳐졌다 | 말대로 |
| 같은 변경안을 서버가 만들면 걸린다(AC-18) | `generated` 하나가 적히고 적용·얹어 읽기·이어 붙이기 모두 `changeset-stale` | 말대로 |
| 가리킨 뒤 다시 없애는 변경안은 기록에 없다 | 위 둘에 `relationship.delete`를 더하면 기록이 `[]`이고, 밖의 `ord_no`를 더한 뒤 적용이 성공해 밖의 `ord_no` 이름이 바뀐다 | 말대로 |
| 지나치게 막는 경우(밖의 식별 관계가 `pk`를 먼저 만듦) | `changeset-stale`(`delivery.pk`). 코어만으로는 성공하고 그 `pk`(`[cust_no, ord_no]`)의 이름이 바뀐다 | 말대로 |
| 서브타입 멤버 ID: "밖의 그 관계가 같은 자식 속성에 같은 부모 속성을 이주시키면 걸리지 않는다" | `subtype.create`(멤버 ID 없음) + `subtype.updateMember`(`order_tag`)에 기록을 붙여 두고, 밖에서 같은 ID의 관계 `order_tag`(`order` → `tag`)를 만들면 기록 확인은 지나가지만, 코어가 멤버에 `order_tag_2`를 주어 **`updateMember`가 `not-found`**(`commands[1]: member "order_tag" does not exist in subtype "order_kind"`, `stale: true`)다 | **말과 다르다.** 조용히 다른 것을 고치지 않는다(2장 S13) |

### 1.5 시간 (과제 F) [확인: `timing.mjs`, Node 어댑터, 5회, 기준 테스트가 끝난 뒤]

모델은 `synthetic.ts`(시드 20261201, 363 테이블)의 PostgreSQL 글을 `importDdl`과 `writeModel`로 쓴 폴더다: 엔터티 363, 속성 4,041, 관계 478, 주제영역 13, 사전 없음. 스펙 2장의 모델(속성 5,081, 관계 362)과 다르다.

| 잰 것 | 최솟값 | 중앙값 | 최댓값 (ms) |
| --- | --- | --- | --- |
| 코어 `loadModel` | 1,633 | 1,640 | 1,797 |
| 코어 `validateModel`(자리 포함) / `createEditor` / `checkNaming` / `exportDdl` | 32 / 31 / 16 / 63 | 33 / 34 / 17 / 67 | |
| 코어 `findModels` / `listReservedFiles` | 2 / 2 | | |
| 도구 `list_entities`, `get_entity`, `search_model`, `lookup_term` | 1,623~1,643 | 1,654~1,690 | |
| 도구 `validate_model`, `check_naming`, `generate_ddl` | 1,643~1,684 | 1,659~1,738 | |
| 도구 `create_entity`(새 변경안, 단계 셋) | 1,904 | 1,915 | 1,981 |
| 도구 `create_relationship`(이어 붙임) | 1,833 | 1,850 | 1,904 |
| 도구 `get_entity` + `changeset` / `apply_changeset` | 1,679 / 1,697 | 1,701 / 1,713 | |

거의 모두 `loadModel`이다. 편집 도구의 `batch` 다시 실행(단계마다 새 편집기)은 한 번에 30~70 ms다. 메모리 어댑터에서는 `loadModel`이 1.1~1.2초다.

결과의 크기(같은 모델, 기본 쪽): `list_entities` 100행 9.6 KB, `check_naming` 100건 32 KB(500건 163 KB), `generate_ddl` 500줄 23 KB(2,000줄 93 KB, 전체 12,240줄·548,940바이트), `search_model { query: '번호' }` 50건 7.5 KB, `tools/list` 전체 18.7 KB(`create_relationship` 스키마 4.3 KB). 쪽을 이은 DDL이 `exportDdl`의 글과 같고, `list_entities` 네 쪽이 100·100·100·63에 겹침이 없다(AC-12). [확인: `pages.mjs`]

## 2. 스펙을 고쳐야 할 곳

중요도: **차단**은 그대로 두면 스펙대로 짠 테스트가 실패한다. **주요**는 구현자가 모양이나 동작을 지어내야 한다. **경미**는 문장의 정확성.

| # | 중요도 | 자리 | 본 것 (재현) | 선택지 | 권고 |
| --- | --- | --- | --- | --- | --- |
| S1 | 차단 | 부록 B.1 끝의 예 `search_model { "query": "주문" }`의 `total` 12(엔터티 3, 속성 5, …) | 부록 A.1의 대상과 필드로 세면 11이다. 속성은 `order.ord_no`, `order.ord_dtm`, `order.ord_amt`, `order_item.ord_no` 넷. "주문"이 든 나머지는 관계의 `verbPhrase`(주문한다)뿐이고 A.1이 보지 않는다 [확인: `scenario.mjs` 1b, `grep -rn 주문 format/v0/examples/shop`] | (가) 11(속성 4)로 고친다 (나) `verbPhrase`를 찾는 글에 더한다(그래도 "속성 5"는 아니다) | (가) |
| S2 | 차단 | 부록 D.6의 변경안 글, AC-01("변경안 파일이 아래 글과 같다") | FR-03 쓰기 규칙의 결과는 `"attributes": [\n        "dlvr_no"\n      ],`이고 부록은 `"attributes": ["dlvr_no"],`다. 다른 곳은 없다(`diff`) [확인: `d6bytes.mjs`] | (가) 부록의 그 배열을 여러 줄로 고친다(`docs/`는 prettier 밖이라 그대로 남는다) (나) 테스트를 JSON 비교로 바꾼다 | (가). 바이트 비교가 FR-03의 쓰기 규칙도 함께 본다 |
| S3 | 차단 | 결정 2·30, FR-13의 4("공통 정의 일곱") | `physicalTypes`가 `propertyNames: { $ref: '#/$defs/dbms' }`로 여덟째 정의 `dbms`를 가리킨다. 일곱만 옮기면 `physicalTypes`를 펼칠 수 없다 [확인: `common.schema.json`] | (가) 여덟(`dbms` 포함)을 옮기고 동기화 테스트도 여덟을 본다 (나) 일곱을 옮기며 `physicalTypes` 안의 `dbms`를 펼친다(그러면 `$defs`와 깊이 같지 않다) | (가) |
| S4 | 주요 | 결정 2, FR-01, FR-13의 4 | `tools/list`에 내는 스키마가 `$ref`를 펼친 것인지 `$defs`를 둔 것인지 적혀 있지 않다. 시제품은 펼쳤고 전체 18.7 KB다 [확인: `c3.mjs`] | (가) 펼친다 (나) 도구마다 `$defs`를 두고 `#/$defs/…`로 가리킨다 | (가). 클라이언트마다 `$ref` 처리가 다르고, 동기화 테스트가 이미 "펼친 뒤" 견준다 |
| S5 | 주요 | FR-11의 입력 검사, FR-13의 1(허용 목록 `ajv`) | 코어는 `ajv/dist/2020.js`의 `Ajv2020`을 쓴다. 기본 `ajv` 내보내기는 draft-07 클래스다. 펼친 스키마는 둘 다 돌지만 지정자가 다르다 [확인: `ajvcheck.mjs`, 읽기: `core/src/schema/ajv.ts:1`] | (가) `Ajv2020`(`ajv/dist/2020.js`)으로 적고 허용 목록에 그 지정자를 넣는다 (나) `ajv` 기본 | (가) |
| S6 | 주요 | FR-03의 `author.client`("`initialize`의 클라이언트 이름"), 부록 D.6 | 2026-07-28 길에서는 `initialize`가 없고 `getClientVersion()`이 `undefined`라 `client`·`clientVersion`이 빠진다. 정보는 `ctx.mcpReq.envelope[CLIENT_INFO_META_KEY]`에 있다 [확인: `era.mjs`, `ctx-client.mjs`] | (가) 봉투의 것을 먼저, 없으면 `getClientVersion()` (나) 그대로 둔다(키가 선택이라 깨지지는 않는다) | (가). 한 줄이고, 2.4.0이 `getClientVersion`을 폐기 예정으로 적었다 |
| S7 | 주요 | 7장 둘째 줄("공장 함수가 연결마다 한 번 불리는지. 열린 변경안의 맵은 공장 밖에 둔다"), FR-01의 `createServer` | 공장은 한 연결에서 두 번 불릴 수 있고(`server/discover` 뒤 `initialize`) `{ era }`를 받는다. 버려지는 첫 인스턴스는 `tools/call`을 받지 않는다. 한편 `createServer(options)`에는 맵을 넘길 자리가 없어 "공장 밖"과 맞지 않는다 [확인: `raw.mjs`] | (가) 맵은 `createServer` 안에 두고, FR-01에 "공장은 두 번 불릴 수 있고 도구를 부르는 것은 마지막 인스턴스뿐"이라 적는다 (나) `options`에 맵을 더한다 | (가). AC-11이 바라는 "새 서버는 빈 맵"과도 맞다 |
| S8 | 주요 | 부록 B.2 `changeset.file` | 기준 폴더가 없다. 부록 D는 연 폴더가 모델 폴더라 구별되지 않는다. 다른 모든 `file`(`Issue.file`, `pending.file`, `written`)은 연 폴더 기준이다 | (가) 연 폴더 기준(`shop/.erdmaker/changesets/<id>.json`) (나) 모델 폴더 기준 | (가). 부록 D의 값은 그대로다 |
| S9 | 주요 | FR-14 "큰 모델", AC-12 | 기본 쪽 크기로 모든 쪽을 돌면 메모리 어댑터에서 `check_naming` 37쪽 42.8초(잰 값), `generate_ddl` 25쪽 약 29초와 `list_entities` 4쪽 약 5초(호출당 약 1.15초로 어림). `pnpm test`(오늘 165초)에 1분 넘게 더한다. `limit: 500`이면 8쪽 9.3초(잰 값), `maxLines: 2000`이면 7쪽(약 8초, 어림) [확인: `memtime.mjs`, `pages.mjs`] | (가) `list_entities`는 기본(AC-12의 100·100·100·63), 나머지 둘은 최대 쪽으로 돌고 테스트 한도를 늘린다 (나) 그 테스트를 뺀다 (다) 그대로 | (가) |
| S10 | 주요 | 부록 C.2 | 문구가 없는 것: ① 읽기 도구의 `ambiguous-target`(코어는 `entity "<id>" is not unique in the model`, `subject area "<id>" is not unique in the model`, `core/src/command/find.ts:38-51`) ② 변경안 ID가 다섯 번 겹친 `internal` ③ 열린 변경안의 파일이 사라진 뒤의 `apply_changeset {}`가 두 문구 가운데 무엇인지 ④ 도구 오류 글의 `… <n> more`의 `<n>`이 `issueTotal`에서 센 것인지 잘린 `issues`에서 센 것인지 | ① 코어 문구 그대로 ② `Cannot choose a changeset id: 5 names were taken` ③ FR-05 3.1처럼 "열린 것 없음"으로 보고 맵을 비운 뒤 `No open changeset …` ④ `issueTotal - 20` | 각 권고안 |
| S11 | 주요 | 부록 B.4 `check_naming.rate`, B 머리의 "값이 없는 선택 키는 싣지 않는다" | `checkNaming`은 `checked`가 0이면 `rate: null`이다(`command/dictionary/types.ts:62`) | (가) 키를 뺀다 (나) `null`을 싣는다 | (가). B의 규칙과 맞는다 |
| S12 | 경미 | 부록 C.2 `changeset-not-found`의 `<ID들>`, FR-11의 `changesets` | 순서가 없다. Node 어댑터의 `list`는 순서를 약속하지 않는다 | 코드 단위 순(= 만든 순) | 코드 단위 순 |
| S13 | 경미 | 8장 "손으로 쓴 변경안의 ID"의 마지막 문장 | 멤버 ID가 밀리면 뒤 명령이 코어의 `not-found`(`stale: true`)로 걸린다. 조용히 다른 것을 고치는 경우가 없다 [확인: `holes.mjs`] | 문장을 "기록 확인은 지나가지만 코어가 `not-found`로 거부한다"로 고친다 | 고친다 |
| S14 | 경미 | FR-01 "능력은 `tools`뿐", 3장 "도구 목록의 변경 알림"을 하지 않는다 | SDK가 `tools.listChanged: true`를 저절로 알린다 [확인: `cap.mjs`] | `capabilities: { tools: { listChanged: false } }`로 만든다고 적는다 | 적는다 |
| S15 | 경미 | 부록 A.2 `rename`의 `name`("그 종류의 `name` 규칙") | 한 스키마로 종류마다 `minLength`를 다르게 적으려면 `if`/`then`이 필요하다. 시제품처럼 글로만 받으면 엔터티의 빈 이름은 코어의 `invalid-command`(`commands[0]: /set/name must NOT have fewer than 1 characters`, `index: 0`, `command`)다 [확인: `misc.mjs`] | (가) 스키마는 `{ type: 'string' }`, 빈 이름은 코어가 거부한다고 적는다 (나) `allOf`/`if`로 적는다 | (가) |
| S16 | 경미 | FR-03의 읽기와 검사 (4) | "표에 없는 키, 빠진 필수 키, 종류가 다른 키(표의 순서로)"에서 표에 없는 키가 먼저인지, `createdAt`·`updatedAt`의 꼴(`YYYY-MM-DDTHH:MM:SSZ`)을 보는지가 열려 있다 | 표에 없는 키를 파일의 키 순서로 먼저, 그다음 표의 순서. 시각의 꼴은 보지 않는다(종류만) | 그렇게 적는다 |
| S17 | 경미 | 2장·결정 17·결정 32·8장의 "363 테이블에서 약 1.9초" | 합성 모델에서 읽기 도구 중앙값 1.65~1.74초, 편집 1.85~1.92초, `loadModel` 1.64초 [확인: `timing.mjs`] | "읽기 약 1.7초, 편집 약 1.9초"로 나눠 적는다 | 그대로 둬도 된다(위가 더 정확하다) |

차단 셋(S1~S3)은 고치지 않으면 AC-01·부록 D·FR-13의 4를 스펙대로 옮긴 테스트가 실패한다. 나머지는 계획 단계에서 권고안으로 정해도 된다.

## 3. 결과 모양과 문구에서 구현자가 정해야 했던 것 (과제 D)

시제품을 짜며 스펙이 규칙만 주고 모양을 주지 않아 내가 정한 곳이다. 2장에 올린 것(S4, S8, S10~S12, S15, S16)을 빼면 아래가 남는다. 모두 스펙의 다른 규칙에서 하나로 정해지므로 스펙 수정이 꼭 필요하지는 않다. 적어 두면 테스트가 쉽다.

| 자리 | 정한 것 |
| --- | --- |
| B.1 `get_entity.relationships[].name`, `search_model` 행의 `name`·`physicalName`, `get_subject_area.subjectArea`의 `group`·`order`·`definition`, 엔터티 행 | 값이 없으면 키를 뺀다(B 머리의 규칙) |
| B.1 `search_model` 단어의 `matched` | `abbreviation`과 `englishName`이 둘 다 맞아도 `physicalName` 한 번 |
| B.1 `search_model`의 "통째로 같음" | NFKC·소문자 뒤에 `id`·이름·물리 쪽 이름 가운데 하나가 `query`와 같으면(정의는 넣지 않는다) |
| B.2 `pending[].id` | 사전 파일은 키 없음, 배치는 `subjectArea`(배치에 없으면 키 없음) |
| B.2 `pending`의 `modified` | 항목 객체가 다르면(`writeChanges`와 같은 동일성 비교). 예제에서 동일성 비교와 깊은 비교가 같은 답이었다(이름을 바꿨다 되돌리면 둘 다 바뀌지 않음) [확인: `ident.mjs`] |
| B.4 `validate_model`(변경안 있음)의 `counts` | `validateProject`의 `countModel`이 공개되지 않아(`core/src/project/validate.ts:38`) 서버가 같은 셈을 다시 짠다(여덟 수) |
| B.4 `validate_model`의 `models[].dir` | 연 폴더 자신은 `.`(부록 B.4의 예와 같다). `Issue.file`은 코어 그대로 |
| C.2 `model-unreadable`(`model.yaml`이 사라짐) | `issues` 없이 `… : model.yaml is missing` |
| FR-11 글의 `issues` 줄 | `<file>[:<line>:<column>]: [warning: ]<message> [<rule 또는 code>]`. `Issue`는 `rule`, `DdlIssue`는 `code` |
| FR-01 `instructions` | 부록 E.3의 뜻. 글자는 구현이 정한다(그대로 둬도 된다) |

## 4. 라이선스 (과제 C) [확인: 임시 설치의 `package-lock.json`과 각 `package.json`, 묶인 것은 소스맵과 `npm view`]

| 패키지 | 판 | 라이선스 | 어디에 |
| --- | --- | --- | --- |
| `@modelcontextprotocol/server` | 2.4.0 | Apache-2.0 | 실행. `LICENSE`가 "MIT에서 Apache-2.0으로 옮기는 중이고 동의를 받지 못한 기여는 MIT로 남는다"고 적는다 |
| `@modelcontextprotocol/core` | 2.4.0 | Apache-2.0 | 실행(서버의 의존성) |
| `zod` | 4.6.7 | MIT | 실행 |
| 서버 `dist`에 묶인 것: ajv, ajv-formats, json-schema-traverse, fast-deep-equal, @cfworker/json-schema, content-type / fast-uri | | MIT / BSD-3-Clause | 실행(따로 설치되지 않는다). 서버의 `LICENSE`에 이들의 고지가 없다 |
| `ajv` | 8.20.0 | MIT | 실행(`packages/mcp`의 직접 의존성. 저장소에 이미 있다: `pnpm-lock.yaml`의 `ajv@8.20.0`) |
| ajv의 의존성: fast-deep-equal, json-schema-traverse, require-from-string / fast-uri 3.1.9 | | MIT / BSD-3-Clause | 이미 저장소에 있다 |
| `@modelcontextprotocol/client` | 2.4.0 | Apache-2.0 | 테스트만 |
| 클라이언트의 의존성: cross-spawn 7.1.2, eventsource 3.0.7, eventsource-parser 3.1.1, jose 6.2.19, pkce-challenge 5.0.2, path-key 3.1.1, shebang-command 2.0.0, shebang-regex 3.0.0 / isexe 2.0.0, which 2.0.2 | | MIT 8 / ISC 2 | 테스트만 |

GPL·AGPL·약한 카피레프트·라이선스 없음이 없다. 스펙 2장의 목록(클라이언트 쪽 MIT 8·ISC 2)과 같다. BSD-3-Clause는 허용적이고 이미 코어를 거쳐 들어와 있다. 서버 `dist`의 `validators/ajv`·`validators/cf-worker` 진입점이 묶은 것을 쓰지만, 모두 받는 검사기를 주면 그 Ajv는 만들어지지 않는다.

## 5. 범위와 분량 (과제 G) [어림, 시제품을 짠 경험에 근거]

| 스펙의 부분 | 어림(일) | 근거 |
| --- | --- | --- |
| 패키지, `bin`, 시작과 끝, 한 줄 규칙의 복사, stdio 테스트 (FR-01, FR-12, AC-13) | 0.3 | `cli`의 `main.ts`(`oneLine` 111행, `describeError` 126행)와 `validate.test.ts`의 실행 패턴을 옮긴다 |
| 스키마(공통 정의 여덟, 펼치기, 도구 13), Ajv 검사, 동기화 테스트 (결정 2·3, FR-13의 4) | 0.35 | 시제품 60줄. 동기화 테스트는 `core/src/command/schemas.test.ts`의 방식 |
| 모델 고르기, 보기, 오류 틀과 글 (FR-02, FR-11, 부록 C.2) | 0.4 | |
| 변경안 모듈(봉투 검사·쓰기·ID·`.gitignore`), 기록 계산과 확인 (FR-03, FR-04) | 0.5 | 봉투 검사의 문구가 여러 줄 |
| 편집 넷(단계별 ID 받기, `pending`, `result`, 자동 적용) (FR-05, FR-06) | 0.45 | |
| `apply_changeset` (FR-07) | 0.1 | |
| 읽기 다섯 (FR-08) | 0.3 | 이 가운데 정확히 같은 것 먼저는 줄 몇 개(0.03), `check_naming.kinds`는 세 줄(0.02) |
| 검증·생성 셋과 나누기 (FR-09, FR-10) | 0.25 | |
| 단위 테스트: 도구마다 정상과 C.1 "내는 도구" 칸의 코드마다 | 0.6 | 13 도구 × 코드 약 60건 |
| 시나리오, AC-17~AC-26, FR-13의 1·2·3·5 | 0.7 | FR-13의 3은 길 14개를 표 하나로 돌리면 싸다 |
| 큰 모델 | 0.1 | `synthetic.ts`를 그대로 쓴다. 실행 시간이 문제다(S9) |
| 문서(FR-15), 린트, 리뷰 반영 | 0.3 | |
| **합** | **약 4.4** | |

**권고**:

- 리뷰어가 꼽은 셋 가운데 **정확히 같은 것 먼저**와 **`check_naming.kinds`는 남긴다.** 둘을 덜어도 한 시간이 안 되고, 앞의 것은 `search_model { query: '주문' }`이 엔터티 `order`를 맨 앞에 두는 이유다(부록 D 1).
- **363 테이블의 준수 검사 쪽 나누기 테스트는 남기되 쪽을 크게 한다**(S9): `check_naming`은 `limit: 500`, `generate_ddl`은 `maxLines: 2000`, `list_entities`만 기본 쪽(AC-12). 테스트 하나의 한도를 60초쯤으로 둔다.
- 3일은 빠듯하다. 시제품이 거의 모든 동작을 이미 확인했으므로 **4일**로 잡는 것이 맞다고 본다. 줄여야 한다면 기능보다 단위 테스트의 짝(C.1의 코드 × 도구)을 대표만 남기는 쪽이 크다(0.2~0.3일).
- 계획의 단계 제안: ① 패키지·스키마·입력 검사·오류 틀·`bin`과 stdio 테스트 ② 모델 고르기·보기와 읽기 다섯·검증 셋·나누기 ③ 변경안 모듈·기록·편집 넷·`apply_changeset`·자동 적용 ④ 시나리오·AC-17~AC-26·FR-13·큰 모델·문서.

## 6. 재사용할 코드와 영향 범위 [읽기]

### 6.1 코어에서 쓰는 것 (코어는 고치지 않는다)

| 파일:행 | 대상 | 쓰는 곳 |
| --- | --- | --- |
| `packages/core/src/index.ts` | 공개 이름 전부. 스펙 2장의 목록이 모두 있다 | 전부 |
| `packages/core/src/project/find.ts:32` | `findModels(fs, dir)`. 점 폴더와 `node_modules`에 들어가지 않는다(20행) | FR-02의 1 |
| `packages/core/src/model/load.ts:94` | `loadModel(fs, dir)` → `{ model, issues, positions }`. `model.manifest`가 없으면 `model-unreadable` | FR-02의 3 |
| `packages/core/src/command/paths.ts:365` | `listReservedFiles(fs, dir)` | 편집기의 `reservedFiles` |
| `packages/core/src/command/editor.ts:320` | `createEditor(model, { reservedFiles })`. 조건이 깨진 모델이면 `TypeError`를 던진다(그때 서버는 `internal`) | FR-04 |
| `packages/core/src/command/types.ts` (`CommandResult`, `RejectionCode`, `RolenameNeed`) | 성공은 `ok, model, issues, ids`, 거부는 `ok, code, message, issues, index` | FR-04, FR-11 |
| `packages/core/src/command/write-changes.ts:128` | `writeChanges(fs, before, after)` → `{ written, removed }`, 코드 단위 순 | FR-05의 4, FR-07 |
| `packages/core/src/command/schemas.ts:444` | `commandSchemas`. `$ref`는 `urn:erdmaker:format:0.1:common#/$defs/<이름>`(6행) | 도구 스키마 |
| `format/v0/schema/common.schema.json` | 공통 정의 여덟(`id`, `scope`, `dbms`, `dataType`, `physicalTypes`, `validValues`, `defaultValue`, `ext`) | 옮겨 적는 원본(S3) |
| `packages/core/src/command/sync/needs.ts:75` | `rolenameNeeds(model, query)` | FR-06 |
| `packages/core/src/validate/index.ts:59` | `validateModel(model, positions?)` | 보기의 문제 |
| `packages/core/src/project/validate.ts:147`, `:9` | `validateProject`, `ModelCounts`. 셈 함수 `countModel`(38행)은 공개가 아니다 | FR-09 |
| `packages/core/src/command/dictionary/naming.ts:82`, `:192` | `namingFor`, `checkNaming`. `rate`가 `null`일 수 있다 | FR-08, FR-09 |
| `packages/core/src/ddl/export.ts:120` | `exportDdl(model, dialect, positions?)` | FR-09 |
| `packages/core/src/command/find.ts:38-51` | `not-found`·`ambiguous-target`의 코어 문구 | 읽기 도구의 같은 문구(S10) |
| `packages/core/src/fs/adapter.ts`, `fs/memory.ts` | `FileSystemAdapter`, `FileNotFoundError`, `createMemoryFileSystem` | 전부, 테스트 |

### 6.2 CLI에서 옮겨 적는 것 (`@erdmaker/cli`를 가져오지 않는다. FR-13의 1)

| 파일:행 | 대상 |
| --- | --- |
| `packages/cli/src/main.ts:96-117` | `oneLine`과 그 정규식(한 줄 규칙) |
| `packages/cli/src/main.ts:120-139` | `MAX_MESSAGE`, `describeError`(500 코드 포인트 자르기) |
| `packages/cli/src/main.ts:142-161` | `issueLine`, `ddlIssueLine`(도구 오류 글의 줄) |
| `packages/cli/src/main.ts:237` | `folderProblem`(시작할 때의 `stat`) |
| `packages/cli/src/bin.ts` | 4줄짜리 진입 |

### 6.3 테스트에서 베낄 것

| 파일 | 무엇 |
| --- | --- |
| `packages/cli/src/validate.test.ts:30-67` | `package.json`의 `bin`을 읽어 `execFile`로 띄우는 `run`(stdio 테스트의 시작 실패 셋) |
| `packages/cli/src/validate.test.ts:380-419` | `spawn`으로 띄워 stdout·stderr를 따로 읽는 틀 |
| `packages/core/src/testing/example.ts:16`, `:60` | `exampleFiles()`, `exampleFileSystem()` |
| `packages/core/src/testing/recording-fs.ts:44` | 호출을 기록하는 어댑터(FR-13의 5). `Faults`에 `remove`가 없어 AC-22는 감싼 어댑터를 따로 짠다 |
| `packages/core/src/testing/ddl-import/synthetic.ts:450`, `:926` | `syntheticSchema`, `syntheticDdl`(큰 모델) |
| `packages/core/src/command/schemas.test.ts` | 스키마를 원본과 견주는 방식(FR-13의 4) |
| `packages/cli/src/main.perf.test.ts:3` | `../../core/src/testing/…`를 상대 경로로 가져오는 예 |

### 6.4 바뀌는 파일

| 파일 | 바꿈 | 위험 |
| --- | --- | --- |
| `packages/mcp/package.json` | `bin`, 의존성 셋(`@erdmaker/core`, `@modelcontextprotocol/server`, `ajv`), devDependency 하나 | 낮음 |
| `packages/mcp/src/**` | 새로. 지금은 빈 `index.ts` 하나(0바이트) | — |
| `packages/mcp/tsconfig.test.json` | 코어의 테스트 도우미를 상대 경로로 가져오려면 `"rootDir": "../.."`(CLI의 것과 같게) | 낮음 |
| `pnpm-lock.yaml` | 새 패키지(서버 셋, 클라이언트와 그 열) | 낮음 |
| `CLAUDE.md`, `docs/planning.md`, `docs/format-v0.md`, `docs/stage1-backlog.md`, `docs/specs/core-commands.md` | FR-15 | 낮음 |
| `vitest.config.ts`, `eslint.config.js`, `.github/workflows/ci.yml`, 코어 | 바뀌지 않는다(유리 패턴이 `packages/*/src/**`를 덮고 `pnpm -r build`가 의존 순서로 짓는다) | — |

## 7. 위험

- **SDK v2가 빠르게 바뀐다.** 2.4.0에 이미 프로토콜 2026-07-28 길이 있고 공장, 클라이언트 정보, 능력의 동작이 예전 길과 다르다(1.3). `^2.4.0`보다 `2.4.0` 고정이 안전하다(잠금 파일이 있으므로 급하지는 않다). [어림]
- **Claude Code가 조건 키워드를 받는지**는 여기서 볼 수 없다(AC-15, 사람). 받지 못하면 스펙 7장의 대안(내는 스키마에서만 빼기)으로 간다. 그 대안은 동기화 테스트(FR-13의 4)를 내는 스키마가 아니라 검사용 스키마에 걸어야 한다. [어림]
- **`pnpm test` 시간**: S9를 따르지 않으면 1분 넘게 늘어난다. 따라도 약 20초다. `CLAUDE.md`의 시간을 고친다. [확인]
- **stdin을 닫을 때 처리 중인 요청**은 답 없이 끝난다(SDK). 쓰기 중이던 `apply_changeset`은 약속이 끝날 때까지 돈다. stdio 테스트는 답을 받은 뒤 닫는다. [읽기]
- **응답 순서**: SDK가 막은 요청의 답은 대기열의 앞 호출보다 먼저 나간다. 테스트는 `id`로 짝짓는다. [확인]
- **Node 어댑터의 나열 순서**는 정해져 있지 않다. 대기 중인 변경안 목록은 서버가 정렬한다. [읽기]

## 8. 확인하지 못한 것

- Claude Code 2.1.x에 실제로 등록해 부르는 것(AC-15)과 `.mcp.json`의 꼴(부록 E.2).
- 스펙 2장의 363 테이블 모델(속성 5,081) 자체. 합성 모델로 쟀다.
- 두 프로세스가 한 변경안을 쓰는 경우(스펙이 지원하지 않는다고 했다).
- 시제품은 `author`의 하위 키 검사, `ext` 보존, `Unexpected error` 줄의 한 줄 규칙을 대충 짰다. 그 문구는 대조하지 않았다.

## 9. 시제품 (저장소 밖, 올리지 않는다)

임시 폴더 `analyze/` 아래. `npm install`로 SDK 2.4.0·클라이언트·Ajv 8.20.0을 받았다.

| 파일 | 하는 일 |
| --- | --- |
| `proto/server.mjs` | `createServer({ fs, autoApply, now, random })`, 도구 13개, 변경안, 기록, 오류 |
| `proto/bin.mjs` | `erdmaker-mcp [<dir>] [--auto-apply]`, `serveStdio`, 시각과 난수는 환경 변수로 고정 |
| `proto/scenario.mjs`, `d6bytes.mjs` | 부록 D를 stdio로, D.6의 바이트 비교 |
| `proto/c3.mjs`, `acs.mjs`, `ac11.mjs`, `ac19.mjs`, `misc.mjs` | 부록 C.3, AC 여럿, 입력의 가장자리 |
| `proto/holes.mjs` | 8장의 구멍, AC-18, AC-23 |
| `proto/era.mjs`, `ctx-server.mjs`, `ctx-client.mjs`, `raw.mjs`, `rawbin.mjs`, `cap.mjs` | 프로토콜 길, 공장 호출 수, 클라이언트 정보, stdout, 능력 |
| `proto/dots.mjs`, `ajvcheck.mjs`, `ident.mjs` | 점 폴더, Ajv, `pending`의 비교 |
| `proto/timing.mjs`, `pages.mjs`, `memtime.mjs`, `work/mkbig.mjs` | 363 테이블 모델 만들기, 시간, 쪽, 결과 크기 |
| `ts/check.ts` | TypeScript 6으로 SDK 타입 확인 |

## 10. Design Recommendation

**design_recommendation**: none

**Rationale**: 스펙이 패키지 경계(결정 28), 파일 형식(FR-03), 실행 규칙(FR-04), 도구의 입력·결과·오류(부록 A~C)를 모두 정했고 시제품이 그대로 돌았다. 남은 것은 2장의 문장 수정이다. 화면이 없다.

## 11. yyy-plan이 먼저 읽을 파일

| 파일 | 이유 | 우선 |
| --- | --- | --- |
| `docs/specs/mcp-server.md`, `docs/specs/mcp-server-appendix.md` | 권위. 2장 S1~S3은 고친 뒤 읽는다 | 필수 |
| 이 보고서 2장 | 스펙 수정과 결정할 것 | 필수 |
| `packages/core/src/index.ts`, `packages/core/src/command/types.ts` | 쓰는 공개 이름과 결과 모양 | 필수 |
| `packages/core/src/command/schemas.ts`, `format/v0/schema/common.schema.json` | 도구 스키마의 원본 | 필수 |
| `packages/cli/src/main.ts`(90-161행), `packages/cli/src/bin.ts` | 옮겨 적을 한 줄 규칙과 진입 | 필수 |
| `packages/cli/src/validate.test.ts`, `packages/core/src/testing/example.ts`, `recording-fs.ts`, `ddl-import/synthetic.ts` | 테스트 틀 | 권장 |
| `packages/core/src/command/write-changes.ts`(100-160행), `project/validate.ts` | 쓰기와 셈 | 권장 |
