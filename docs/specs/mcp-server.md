# F08 `mcp-server` 스펙

작성: 2026-12-01 (초안. 리뷰 전) · 기준 문서: [stage1-backlog.md](../stage1-backlog.md) F08·F14, [planning.md](../planning.md) 4.1절·5장, [format-v0.md](../format-v0.md), [core-commands.md](./core-commands.md)(F03), [core-relationships.md](./core-relationships.md)(F04), [core-dictionary.md](./core-dictionary.md)(F05), [ddl-export.md](./ddl-export.md)(F06), [core-model-io.md](./core-model-io.md)(F02), [결정 기록](../decisions/mcp-server.md), `CLAUDE.md` · 부록: [mcp-server-appendix.md](./mcp-server-appendix.md)(도구별 입력과 결과, 오류 문구, 변경안 예와 수용 시나리오, 등록 예)

- **상태**: Draft
- **브랜치**: `feature/mcp-server`
- **분량**: 3일

"F03 FR-04"처럼 적은 것은 그 스펙의 절이고, 접두 없는 `FR-`와 `AC-`는 이 문서의 것이다. **연 폴더**는 서버를 띄울 때 준 폴더(프로젝트 폴더나 모델 폴더)다. **변경안**은 `.erdmaker/changesets/` 아래의 파일 하나이고, 파일이 있는 동안 **대기 중**이다. **보기**는 도구가 읽는 모델로, 파일 그대로이거나 대기 중인 변경안 하나를 얹은 것이다. **편집 도구**는 `create_entity`, `add_attribute`, `create_relationship`, `rename` 넷이고 `apply_changeset`은 따로 부른다. **호출**은 `tools/call` 한 번이다.

## 1. 목적

Claude Code 같은 외부 에이전트가 MCP(stdio)로 모델을 읽고, 고칠 것을 변경안으로 내고, 검증하고, DDL을 받는다. 서버는 `@erdmaker/core`의 공개 함수만 부르는 얇은 층이다. 모델을 바꾸는 길은 F03의 `createEditor(…).execute`와 `writeChanges` 하나뿐이고, 변경안은 그 명령의 목록이다. 뒤에 F14(화면의 변경안 수락·거절)가 같은 파일을 읽는다.

## 2. 지금 상태

- `packages/mcp`는 빈 패키지다(`src/index.ts` 하나, 의존성은 `@erdmaker/core`뿐, `bin`과 `version`이 없다). `vitest.config.ts`가 `packages/*/src/**/*.test.ts`를 돌고 `pnpm lint`가 `packages/mcp`의 `typecheck`를 부르므로 테스트와 린트의 자리는 이미 있다.
- 코어가 내는 것 가운데 이 기능이 쓰는 것: `findModels`, `loadModel`, `validateModel`, `validateProject`, `createEditor`, `commandSchemas`(35종), `writeChanges`, `listReservedFiles`, `rolenameNeeds`, `namingFor`, `checkNaming`, `exportDdl`, `ddlDialects`, `FileNotFoundError`, `createNodeFileSystem`(`@erdmaker/core/node`). 더할 것은 없다(결정 30).
- `findModels`는 점으로 시작하는 폴더에 들어가지 않고, `loadModel`은 `model.yaml`, 다섯 폴더, 사전 폴더의 `*.yaml`만 읽는다. 그래서 모델 폴더 안의 `.erdmaker/`는 지금도 검증과 가져오기에 보이지 않는다.

**돌려 본 것**(요구가 아니다. 2026-12-01, 이 개발 컴퓨터(WSL2), Node 22.23.3, `pnpm build` 뒤. 스크립트는 스펙 담당의 임시 폴더에 있고 저장소에 없다):

| 본 것                                                                                            | 결과                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm의 MCP SDK                                                                                    | `@modelcontextprotocol/server` 2.4.0(2026-10-23, Apache-2.0, `engines.node >=20`, 의존성 `zod ^4.2.0`·`@modelcontextprotocol/core` 2.4.0뿐). README가 "v2, the stable release line"이라 적는다. v1 `@modelcontextprotocol/sdk`는 1.32.2(MIT, `node >=18`, 의존성 17개에 `express`·`hono`·`cors` 포함). `@modelcontextprotocol/client` 2.4.0(Apache-2.0)과 그 의존성 열(MIT 8, ISC 2), `zod` 4.6.7(MIT)의 라이선스를 설치된 `package.json`에서 읽었다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| SDK의 동작 (2.4.0, 메모리 연결과 stdio 자식 프로세스 둘 다)                                      | `McpServer.registerTool(name, { inputSchema: fromJsonSchema(<JSON Schema>) , annotations }, handler)`가 되고 `tools/list`가 그 스키마를 그대로 낸다. `outputSchema` 없이 `structuredContent`를 돌려줄 수 있고 `isError: true`와 함께도 된다. SDK의 기본 검사에 걸린 입력은 프로토콜 오류가 아니라 `isError` 결과(`Input validation error: Invalid arguments for tool strict: data must NOT have additional properties, data/name must be string`)다. `fromJsonSchema`의 둘째 인자로 모두 받는 검사기를 주면 처리기가 입력을 그대로 받는다. 처리기가 던지면 그 문구의 `isError` 결과가 된다. 모르는 도구는 프로토콜 오류 `-32602`(`Tool nope not found`)다. `server.server.getClientVersion()`이 클라이언트의 `name`·`version`을 준다. SDK 클라이언트와는 `2025-11-25`로 맞춰졌고, `protocolVersion: 2025-06-18`인 `initialize` 한 줄에는 `2025-06-18`로 답했다. stdin이 닫히면 종료 0이다. `console.error`는 프로토콜에 섞이지 않았다 |
| 수용 시나리오(코어 명령만, 예제의 사본)                                                          | `entity.create`(배송, `DELIVERY`) → `attribute.create` 둘 → `key.create` → `relationship.create`(비식별, `order` → `delivery`)를 호출마다 "쌓인 명령 + 새 명령"의 `batch`로 다시 실행했다. 만든 ID는 `delivery`, `dlvr_no`, `dlvr_dtm`, `pk`, `order_delivery`다. ID를 명령에 적어 다시 실행한 모델이 적지 않은 것과 `serializeModel`까지 같았다. `writeChanges`가 쓴 파일은 `entities/delivery.yaml`, `relationships/order_delivery.yaml` 둘이고 `validateProject`의 문제는 0개, 수는 엔터티 11·관계 12다. `delivery`에는 `ord_no`(주문번호)가 이주돼 있다. 같은 묶음을 다시 실행하면 `id-taken`(`commands[0]: entity id "delivery" is already used`)이다. 그 모델의 DDL은 PostgreSQL 197줄·7,061바이트, MySQL 148줄·5,115바이트(테이블 11, 컬럼 38, FK 13)이고 문제가 없다                                                                                                                                                          |
| 거부의 문구                                                                                      | 부록 C.3의 표에 적은 일곱 줄(`invalid-command` 둘, `not-found`, `R03`, `R04`와 `rolenameNeeds`, `R11`, `R02`)을 예제에서 그대로 받았다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 363 테이블(임시로 만든 PostgreSQL DDL을 `erdmaker import ddl`로 가져온 것. 속성 5,081, 관계 362) | 5회 중 최솟값: `findModels` 5 ms, `loadModel` 1,865 ms, `listReservedFiles` 2 ms, `createEditor` 37 ms, 편집기를 만들고 명령 넷의 `batch` 75 ms, `validateProject` 1,853 ms, `checkNaming` 19 ms, `exportDdl` 55 ms. 엔터티 행(부록 B.1) 363개의 JSON은 33,504바이트, 100개는 9,151바이트다. `checkNaming`의 위반은 5,081건·JSON 약 1.5 MB, DDL은 13,428줄·494,027바이트다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 낡은 변경안과 밖의 변경(코어 명령만)                                                             | 위 변경안을 만든 뒤 `entities/tag.yaml`의 이름을 밖에서 고치고 같은 `batch`를 다시 읽은 모델에 실행하면 성공하고, 쓴 파일은 같은 둘이며 밖에서 고친 이름이 남고 문제가 0개다. `entities/order.yaml`을 지운 사본에서는 `not-found`(`commands[4]: entity "order" does not exist`, `index: 4`)다. `key.update`로 PK에 새 속성을 더하는 묶음(`attribute.create` 뒤 `key.update`)도 받는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Ajv                                                                                              | `commandSchemas` 35종의 `$ref`를 공통 정의로 바꿔 넣은 스키마가 Ajv(코어의 8.x) 기본 설정으로 모두 컴파일된다. 다만 엄격 모드의 알림(`strict mode: use allowUnionTypes …`)을 콘솔에 쓴다. `attribute.create`에 `{ name: 3, zz: 1 }`을 주면 `/ must NOT have additional properties`, `/name must be string` 둘이다. `$ref`를 푼 `attribute.create` 스키마는 JSON으로 3,294자다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `.erdmaker/`                                                                                     | Node 어댑터로 `<모델>/.erdmaker/.gitignore`(`*`)와 `changesets/<id>.json`을 쓰고 나열하고 지웠다(없는 폴더는 써질 때 생긴다). 그 폴더가 있어도 `findModels`·`validateProject`·`erdmaker validate`의 결과가 같았고 `git status`에 나오지 않았다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Claude Code                                                                                      | 2.1.333의 `claude mcp add --help`: `claude mcp add [options] <name> <commandOrUrl> [args...]`, stdio가 기본, `-s <local\|user\|project>`, `-e KEY=value`, 예 `claude mcp add my-server -- my-command --some-flag arg1`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## 3. 범위

**포함**: `packages/mcp`의 stdio 서버와 실행 파일 `erdmaker-mcp`, 도구 13개(읽기 5, 편집 4와 `apply_changeset`, 검증 2, 생성 1), 변경안 파일의 형식과 읽기·쓰기·적용, 자동 적용 설정, 오류의 모양, 테스트.

**제외**(백로그): HTTP 전송, DB 도구(`introspect_database` 등), 버전 도구(`commit`, `open_pull_request`, `diff` 등), `lint`, `generate_migration`.

**하지 않는 것**(있으면 좋지만 수용 기준에 필요 없다):

- 삭제·키·주제영역·서브타입·사전을 고치는 도구. 편집 도구 넷이 만드는 명령은 FR-06의 것이 전부다. 변경안 파일은 어떤 명령이든 담을 수 있으므로(FR-03) 손으로 쓴 변경안은 `apply_changeset`으로 적용된다.
- 변경안을 나열하거나 버리는 도구, 변경안의 일부만 적용하기, 적용한 변경안의 기록. 버리기는 파일을 지우는 것이고 F14가 화면에서 한다.
- 변경안의 diff 표시(F14), 변경안끼리의 순서나 의존 관계.
- 읽은 모델의 캐시와 파일 감시. 호출마다 다시 읽는다(결정 17).
- 사전으로 물리명·도메인을 채워 넣기. 에이전트가 `lookup_term`의 답을 `add_attribute`에 적어 넘긴다. 화면의 자동 채움은 F13이다.
- 주제영역 단위나 엔터티 단위의 DDL. `exportDdl`이 모델 전체만 낸다.
- MCP의 resources·prompts·sampling·elicitation, 진행 알림, 도구 목록의 변경 알림, `outputSchema`.
- npm 배포와 `npx` 실행(릴리스 R), 설정 파일, 환경 변수 설정.
- 모델 폴더를 새로 만들기(`import ddl`은 CLI에 있다), `model.yaml` 편집, 배치(`layouts/`) 편집.

## 4. 정한 것

| #   | 주제                         | 선택                                                                                                                                                                                                                                                                                                                                                     | 다른 선택지                                                                | 이유                                                                                                                                                                                                                                                                          |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | SDK                          | **`@modelcontextprotocol/server` 2.4.0**(v2). 테스트에만 `@modelcontextprotocol/client` 2.4.0(devDependency)                                                                                                                                                                                                                                             | v1 `@modelcontextprotocol/sdk` 1.32.2                                      | v2가 안정판 줄이고 의존성이 둘뿐이다(v1은 HTTP 서버 프레임워크까지 17개를 끌어온다. HTTP는 제외 범위다). Apache-2.0이라 방침에 맞고 `node >=20`이라 저장소의 `^22.13.0`에 든다. 2장에서 두 전송으로 돌려 보았다                                                               |
| 2   | 도구의 입력 스키마           | JSON Schema를 `fromJsonSchema`로 넘긴다. 명령의 필드는 `commandSchemas`의 `properties`를 **실행 중에 가져다** 만들고(`type`을 빼고 봉투 필드를 더한다), `$ref`가 가리키는 형식 공통 정의 일곱만 `packages/mcp`에 옮겨 적는다                                                                                                                             | zod로 다시 쓴다. 코어가 `$ref`를 푼 스키마를 낸다                          | 필드의 이름과 규칙이 코어와 어긋날 수 없다. 옮겨 적은 정의는 동기화 테스트가 `format/v0/schema/common.schema.json`과 견준다(F03이 하는 방식). 코어를 고치지 않는다                                                                                                            |
| 3   | 입력 검사                    | SDK의 검사는 끈다(모두 받는 검사기). 처리기가 도구의 입력 스키마로 Ajv 검사를 한 번 하고(`invalid-input`), 명령은 코어가 다시 본다(`invalid-command`)                                                                                                                                                                                                    | SDK 기본 검사에 맡긴다                                                     | SDK의 거부에는 `code`도 `structuredContent`도 없고 문구가 SDK의 것이다. 오류의 모양을 하나로 한다(결정 24). `ajv`는 코어가 이미 쓰는 것(MIT)을 `packages/mcp`의 의존성으로 더한다                                                                                             |
| 4   | 변경안의 내용                | 봉투(JSON) 안에 **코어 명령의 목록**(`commands`). 적용은 그 목록을 `batch` 하나로 실행하는 것이다                                                                                                                                                                                                                                                        | 파일 패치(YAML diff), 바뀐 뒤의 파일 사본, 도구 호출의 기록                | 모델을 바꾸는 길이 명령뿐이고(F03), F03이 `batch`를 "F08의 변경안 적용이 쓴다"고 두었다. 명령은 뜻 단위라 파일이 조금 바뀐 뒤에도 다시 실행된다(결정 9). `batch`의 전부 아니면 전무와 한도 1,000개가 그대로 변경안의 것이 된다                                                |
| 5   | 변경안의 자리                | `<모델 폴더>/.erdmaker/changesets/<id>.json`                                                                                                                                                                                                                                                                                                             | 연 폴더 아래, 프로젝트(Git 저장소) 뿌리 아래                               | 변경안은 모델 하나를 고친다. 화면(F09·F14)이 프로젝트를 열든 모델 폴더를 열든, 서버가 어느 쪽을 열든 같은 자리를 본다. 연 폴더 기준이면 여는 깊이에 따라 서로 못 본다. `findModels`와 `loadModel`이 지금도 그 폴더를 읽지 않는다(2장)                                         |
| 6   | 변경안의 ID와 파일 이름      | ID는 파일 이름에서 `.json`을 뗀 것이고 봉투에 `id`를 두지 않는다. 형식의 ID 패턴(`^[a-z0-9][a-z0-9_-]{0,62}$`)을 따른다. 서버가 만드는 ID는 `<YYYYMMDD>t<HHMMSS>z-<16진수 6자>`(UTC, 소문자)                                                                                                                                                             | 봉투의 `id`, 일련번호, UUID                                                | 출처가 하나다. 이름순이 만든 순서이고, 대소문자를 가리지 않는 파일 시스템에서도 같고, 서로 모르는 두 프로세스가 겹치지 않는다. 손으로 쓴 `fix-order.json`도 받는다                                                                                                            |
| 7   | 변경안의 수명                | **파일이 있으면 대기 중**이다. 적용에 성공하면 서버가 파일을 지우고, 거절은 파일을 지우는 것이다. `status` 필드가 없다                                                                                                                                                                                                                                   | `status: pending/applied/rejected`를 적고 남긴다. `applied/` 폴더로 옮긴다 | F14의 수용 기준이 "거절하면 변경안 파일만 사라진다"다. 적용된 내용의 기록은 모델 파일의 Git 이력이다. 남기면 지울 사람이 없고 어댑터에 옮기기가 없다                                                                                                                          |
| 8   | Git                          | 기본은 **올리지 않는다**. 서버가 변경안을 처음 쓸 때 `<모델 폴더>/.erdmaker/.gitignore`가 없으면 `*` 한 줄로 만든다. 있으면 건드리지 않는다. 서버는 Git을 부르지 않는다                                                                                                                                                                                  | 올린다. 문서로만 안내한다. 저장소 뿌리의 `.gitignore`를 고친다             | 대기 중인 변경안은 한 사람의 작업 폴더에서 검토를 기다리는 것이고, 남과 나누는 길은 적용한 뒤의 PR이다. 올리면 남의 `main`에 낡은 변경안이 쌓인다. 폴더 안의 `.gitignore`는 파일 하나를 쓰는 일이고 사용자의 뿌리 파일을 건드리지 않는다. 올리고 싶은 사람은 그 파일을 고친다 |
| 9   | 낡은 변경안                  | 따로 감지하지 않는다. **적용은 지금 파일에 명령을 다시 실행하는 것**이고, 맞지 않으면 코어가 거부한다(`not-found`, `id-taken`, `validation` …). 그 거부를 변경안 ID, 명령 색인과 함께 돌려주고 파일은 남긴다                                                                                                                                             | 기준 모델의 해시를 적고 다르면 거부한다. 기준 파일의 사본을 둔다           | 해시는 상관없는 엔터티를 고쳐도 거부하게 만들어, 화면과 에이전트가 같은 폴더를 함께 쓰는 방식(기획 3.7)을 막는다. 명령은 가리키는 대상이 있으면 뜻이 그대로이고, 코어의 거부 규칙(F03 FR-04)이 깨진 모델을 막는다. 두 번 적용은 적어 둔 ID가 `id-taken`이 되어 걸린다(2장)    |
| 10  | 변경안에 쌓기                | 편집 도구는 **이 서버 프로세스가 그 모델에 열어 둔 변경안**에 명령을 잇는다. 없으면 만든다. `changeset`으로 다른 대기 중인 변경안을, `newChangeset: true`로 새 변경안을 고를 수 있다                                                                                                                                                                     | 호출마다 변경안 하나. 변경안 ID를 언제나 받는다                            | 호출마다 하나면 "엔터티를 만들고 그 엔터티에 관계를 잇는" 둘째 변경안이 첫째에 기대게 되어 순서와 의존을 정해야 한다. 언제나 ID를 받으면 에이전트가 빠뜨린 호출이 딴 변경안이 된다. "배송을 추가하고 주문과 연결"이 변경안 하나로 남는다                                      |
| 11  | 뒤 호출이 앞 호출을 보는 법  | 편집 도구는 호출마다 파일을 다시 읽고 **"쌓인 명령 + 새 명령"의 `batch` 하나를 새 편집기에서 실행**해 받을지를 정한다. 받은 명령만 파일에 잇는다                                                                                                                                                                                                         | 편집기를 메모리에 들고 있는다. 새 명령만 실행한다                          | 적용이 하는 실행과 같은 실행이다. 그래서 파일이 그대로면 적용은 반드시 성공한다(편집기는 결정적이다. F03 FR-01). 메모리의 편집기는 화면이 그 사이 고친 파일을 모른다                                                                                                          |
| 12  | 만든 ID                      | 생성 명령이 만든 ID를 결과에서 받아 **명령에 `id`로 적어** 파일에 둔다                                                                                                                                                                                                                                                                                   | 적지 않고 적용 때 다시 만든다                                              | 뒤 호출이 그 ID를 가리킨다(`batch` 안에서는 앞 명령에 `id`를 직접 줘야 한다. F03 FR-08). 적용 전에 다른 `delivery`가 생겼을 때 조용히 `delivery_2`가 되지 않고 `id-taken`으로 드러난다. 코어가 만든 값을 옮겨 적을 뿐이다                                                     |
| 13  | 읽기 도구가 변경안을 보는 법 | 읽기·검증·생성 도구는 기본으로 **파일 그대로**를 본다. `changeset`을 주면 그 변경안을 얹은 보기를 본다                                                                                                                                                                                                                                                   | 언제나 열린 변경안을 얹는다. 얹는 길을 두지 않는다                         | 파일이 원본이다. 기본이 얹은 것이면 화면이나 CLI와 답이 달라진다. 길이 없으면 에이전트가 방금 만든 엔터티를 확인하지 못한다. 편집 도구의 결과가 이미 바뀐 대상을 싣고(FR-05), 얹는 일은 결정 11의 실행 하나다                                                                 |
| 14  | 자동 적용                    | 서버 인자 `--auto-apply`. 기본은 꺼짐. 켜면 편집 도구가 변경안 파일을 만들지 않고 명령을 바로 실행해 `writeChanges`로 쓴다                                                                                                                                                                                                                               | 환경 변수, 폴더 안의 설정 파일, 도구의 인자                                | 켜는 사람은 서버를 등록하는 사람이다. 등록 줄에 보이는 인자가 가장 드러난다. 폴더 안의 파일과 도구 인자는 에이전트가 스스로 켤 수 있다. 길을 하나만 둔다                                                                                                                      |
| 15  | 연 폴더                      | `erdmaker-mcp [<dir>] [--auto-apply]`. `<dir>`이 없으면 현재 폴더. 시작할 때 폴더가 아니면 종료 2. 모델이 없는 것은 시작을 막지 않고 호출마다 본다                                                                                                                                                                                                       | 폴더를 도구 인자로 받는다. 모델이 없으면 시작하지 않는다                   | Claude Code는 프로젝트 폴더에서 stdio 서버를 띄운다. 폴더를 도구가 받으면 에이전트가 아무 폴더나 쓰게 된다. 모델은 뒤에 생길 수 있다(`import ddl`)                                                                                                                            |
| 16  | 모델을 가리키는 법           | 도구의 `model`은 **연 폴더 기준의 모델 폴더 경로**(연 폴더 자신은 `.`)다. 모델이 하나면 생략한다. 여럿인데 없으면 오류가 폴더를 나열한다                                                                                                                                                                                                                 | `model.yaml`의 `id`                                                        | 폴더는 `findModels`가 나열만으로 주고 언제나 유일하다. `id`는 모든 모델의 `model.yaml`을 읽어야 알고 `P01`(겹침)일 때 가리키지 못한다. CLI의 출력(`<모델 폴더>: …`)과 문제의 `file`이 같은 기준이다                                                                           |
| 17  | 다시 읽기와 동시성           | 서버는 모델을 들고 있지 않는다. 호출마다 `findModels`와 `loadModel`을 한다. 호출은 **한 번에 하나씩** 온 순서로 처리한다. 프로세스가 기억하는 것은 모델마다의 "열린 변경안 ID"뿐이다                                                                                                                                                                     | 캐시와 파일 감시, 잠금 파일                                                | 원본은 파일이고 화면·CLI·Git이 밖에서 바꾼다(기획 3.7). 363 테이블에서 읽기가 약 1.9초다(2장). 에이전트의 호출 간격에 견주어 받을 만하고, 캐시는 어댑터에 변경 시각이 없어 감시를 새로 만들어야 한다. 읽고 쓰는 사이에 밖에서 바뀐 것은 막지 못한다(8장)                      |
| 18  | 편집 도구의 입력             | 명령의 필드 이름 그대로다(`type`만 없다). `create_entity`는 `attributes`(속성의 목록, 항목마다 `primaryKey`)를, `add_attribute`는 `primaryKey`를 더 받고 여러 명령으로 푼다(FR-06)                                                                                                                                                                       | 도구 하나가 명령 하나. 키 도구를 더한다                                    | 백로그의 도구에 키를 만드는 것이 없어, 명령 하나씩이면 에이전트가 PK 있는 엔터티를 만들 수 없다. 도구를 늘리지 않고 넷 안에서 푼다. 푼 것은 코어 명령의 나열이다                                                                                                              |
| 19  | `rename`                     | 대상은 엔터티, 속성, 키, 관계, 주제영역. 논리명 `name`과 물리명 `physicalName`(주제영역은 논리명만) 가운데 준 것을 `*.update`의 `set`으로 넘긴다. ID와 파일 이름은 바뀌지 않는다                                                                                                                                                                         | 엔터티와 속성만. 사전 항목까지                                             | F03이 이름 변경을 `*.update`로 두었다. 다섯 종류가 같은 모양이라 표 하나다. 사전 항목의 이름은 준수 검사의 답을 바꾸므로 F13에 둔다                                                                                                                                           |
| 20  | 결과의 모양                  | 성공은 `structuredContent`(객체)와 그것을 `JSON.stringify`한 글 한 덩이. `generate_ddl`만 DDL을 둘째 글 덩이로 따로 낸다. `outputSchema`는 선언하지 않는다                                                                                                                                                                                               | 사람이 읽는 글만. `outputSchema`까지                                       | 클라이언트가 어느 쪽을 모델에게 보이는지는 클라이언트마다 다르다(확인하지 않았다). 둘에 같은 것을 싣는다. `outputSchema`는 도구 13개의 스키마를 더 쓰는 일이고 수용 기준에 없다                                                                                               |
| 21  | 큰 결과                      | 목록은 `limit`과 `cursor`로 나눈다. 기본 100(검색 50), 최대 500(검색 200). `cursor`는 앞 결과의 `nextCursor`다. 결과에 전체 수 `total`이 있다                                                                                                                                                                                                            | 한 번에 다 낸다. 바이트 한도로 자른다                                      | 363 테이블에서 엔터티 목록이 33 KB, 위반 목록이 1.5 MB다(2장). 기본 쪽 크기는 9 KB쯤이다                                                                                                                                                                                      |
| 22  | DDL의 크기                   | `generate_ddl`은 글을 **줄 단위**로 나눈다(`startLine`, `maxLines`. 기본 500, 최대 2,000)                                                                                                                                                                                                                                                                | 통째로. 파일로 쓴다. 엔터티를 골라 낸다                                    | 363 테이블의 DDL이 494 KB다. 같은 모델은 같은 바이트라(F06) 줄 번호가 흔들리지 않는다. 골라 내기는 코어에 없다. 파일로 쓰면 모델 폴더 밖에 쓰는 길이 생긴다                                                                                                                   |
| 23  | 검증·준수·내보내기의 실패    | `validate_model`은 오류가 있어도 도구 오류가 아니다(`ok: false`). `check_naming`과 `generate_ddl`은 검증 오류가 있는 모델에서 도구 오류다. `generate_ddl`은 내보내기 오류가 있어도 도구 오류이고 글이 없다                                                                                                                                               | 모두 성공 결과로                                                           | 검증은 문제를 알리는 것이 일이다. 나머지 둘은 CLI와 코어의 규칙을 따른다(F05 FR-08, F06 FR-01)                                                                                                                                                                                |
| 24  | 오류의 모양                  | 프로토콜 오류는 SDK가 내는 것(모르는 도구, 깨진 JSON-RPC)뿐이다. 그 밖의 모든 실패는 `isError: true`인 결과이고 `structuredContent.error`에 `code`, `message`, `issues`가 있다. **코어의 `RejectionCode`, `Issue.rule`, `DdlIssue.code`, 위반의 `kind`를 그대로 싣는다.** 서버의 코드는 코어가 답하지 않는 일(모델 고르기, 변경안 파일, 입출력)에만 있다 | 프로토콜 오류로 낸다. 서버의 코드로 다시 분류한다                          | MCP는 도구의 실패를 모델이 읽고 고치도록 결과로 내게 한다. 코어의 문구와 규칙 ID가 이미 "어느 규칙을 어겼는지"다(F03 결정 "거부의 모양")                                                                                                                                      |
| 25  | 사람의 확인                  | 서버는 `apply_changeset`을 사람에게 묻지 않는다. 묻는 것은 클라이언트의 도구 권한이다. 도구에 `annotations`를 단다(읽기·검증·생성은 `readOnlyHint`, `apply_changeset`은 `destructiveHint`)                                                                                                                                                               | elicitation으로 묻는다                                                     | 수용 기준 1이 에이전트가 적용하는 흐름이다. 화면의 수락·거절은 F14다. 자동 적용이 아닌 한 편집 도구는 모델 파일을 쓰지 않는다                                                                                                                                                 |
| 26  | 파일 접근                    | 모델과 변경안의 모든 읽기·쓰기는 `createNodeFileSystem(<연 폴더>)` 하나를 거친다. 예외는 시작할 때 폴더인지 보는 `stat` 한 번이다(CLI와 같다). 프로세스를 띄우지 않는다                                                                                                                                                                                  | 변경안만 `node:fs`로                                                       | 방침이다(기획 5.2). 어댑터가 심볼릭 링크와 깊이의 규칙을 이미 지킨다. F14가 브라우저 어댑터로 같은 코드를 쓴다                                                                                                                                                                |
| 27  | stdout                       | 프로토콜 전용이다. 서버의 글은 stderr로만 간다(시작 한 줄, 예기치 못한 오류). `console.log`를 쓰지 않는다                                                                                                                                                                                                                                                |                                                                            | stdio 전송에서 stdout의 다른 글은 연결을 깬다                                                                                                                                                                                                                                 |
| 28  | 변경안 코드의 자리           | 봉투를 읽고 쓰고 검사하는 모듈은 `packages/mcp/src/changeset/`에 두고, **`@erdmaker/core`만 가져온다**(Node와 SDK를 가져오지 않는다. 파일은 받은 어댑터로 다룬다)                                                                                                                                                                                        | 지금 코어에 둔다                                                           | 코어를 고치지 않는다는 방침이다. F14가 브라우저에서 같은 형식을 읽어야 하므로, 그때 파일째 코어로 옮길 수 있게 경계를 지금 지킨다(FR-13이 검사한다)                                                                                                                           |
| 29  | 테스트                       | 도구마다 단위 테스트, SDK 클라이언트를 메모리로 이은 시나리오 테스트, 빌드한 실행 파일을 stdio로 띄우는 테스트 하나. LLM은 쓰지 않는다. 사람은 Claude Code로 한 번 해 본다(AC-15)                                                                                                                                                                        | LLM을 부르는 테스트                                                        | 관문은 단위 테스트다(백로그). LLM이 어느 도구를 고르는지는 결정적이지 않다                                                                                                                                                                                                    |
| 30  | 코어의 변경                  | **없다**                                                                                                                                                                                                                                                                                                                                                 | `$ref`를 푼 명령 스키마, 변경안 모듈, 한 줄 도우미를 코어가 낸다           | 필요한 것이 모두 공개돼 있다(2장). 옮겨 적는 것은 공통 정의 일곱과 한 줄 이스케이프이고 둘 다 테스트로 묶는다                                                                                                                                                                 |

## 5. 요구사항

### FR-01 서버와 시작

- **패키지**: `packages/mcp`(`@erdmaker/mcp`, 비공개 그대로). `package.json`에 `"bin": { "erdmaker-mcp": "dist/bin.js" }`, 의존성 `@erdmaker/core`(workspace), `@modelcontextprotocol/server`(`^2.4.0`), `ajv`(코어와 같은 범위), devDependency `@modelcontextprotocol/client`(`^2.4.0`)를 둔다. `dist/bin.js`의 첫 줄은 `#!/usr/bin/env node`다.
- **부르기**: 빌드한 뒤 `node packages/mcp/dist/bin.js [<dir>] [--auto-apply]`. 인자는 어느 순서로든 온다. `<dir>`은 없거나 하나이고 없으면 `.`(현재 폴더)이다. `-`로 시작하는 `<dir>`은 `./-x`처럼 준다.
- **시작의 실패**(종료 2, stderr에 한 줄, stdout은 비어 있다. 줄은 CLI와 같은 한 줄 규칙을 따른다):
  - `<dir>`이 둘 이상, `--auto-apply`가 둘 이상, `-`로 시작하는 다른 인자, 빈 글인 인자: `Usage: erdmaker-mcp [<dir>] [--auto-apply]`
  - 폴더가 아님(없는 것 포함): `Not a folder: <dir>`. 그 밖의 `stat` 실패: `Cannot read <dir>: <이유>`(이유는 500 코드 포인트에서 자른다. CLI의 `describeError`와 같은 규칙)
- **시작**: 위를 지나면 stderr에 `erdmaker-mcp: serving <dir의 절대 경로> (auto-apply <on|off>)` 한 줄을 쓰고 `serveStdio`로 연결을 받는다. 모델이 없어도 시작한다.
- **끝**: stdin이 닫히면 종료 0이다. 예기치 못한 오류로 프로세스가 죽을 때는 stderr에 `Unexpected error: <문구>` 한 줄, 종료 2다. 호출 하나의 예외는 프로세스를 죽이지 않는다(FR-11의 `internal`).
- **서버 정보**: `name`은 `erdmaker`, `version`은 상수 `0.0.0`(릴리스 R에서 패키지 버전으로 바꾼다). 능력은 `tools`뿐이다. 프로토콜 버전은 SDK가 맞추는 대로다(이 스펙은 버전을 고정하지 않는다). `instructions`는 부록 E.3의 영어 글이다.
- **도구**: 부록 A의 13개를 그 이름으로 등록한다. 도구의 `description`과 필드의 `description`은 영어다(부록 A에 뜻을 적었고 글자는 구현이 정한다. 도구 설명은 무엇을 하는지, 모델 파일을 쓰는지, 다음에 부를 도구를 한 문단으로 적는다).
- **공개 이름**: `packages/mcp/src/index.ts`가 `createServer(options)`를 낸다. `options`는 `{ fs: FileSystemAdapter; autoApply?: boolean; now?: () => Date; random?: () => string; }`이고 `McpServer`를 돌려준다. `bin`은 인자를 읽고 `createNodeFileSystem`과 `createServer`를 `serveStdio`에 잇는 것뿐이다. 테스트는 `createServer`를 메모리 전송에 잇는다.

### FR-02 모델 고르기와 보기

호출마다 다음을 차례로 한다. 실패의 코드와 문구는 부록 C.2다.

1. `findModels(fs, '')`. 어댑터가 실패하면 `io`.
2. **모델 고르기**: 도구의 `model`이 있으면 그 글이 찾은 폴더 가운데 하나와 같아야 한다(`.`은 연 폴더 자신인 `''`이다. 다른 정리는 하지 않는다). 없으면 `model-not-found`. `model`이 없으면 찾은 모델이 하나일 때 그것이고, 없으면 `no-model`, 여럿이면 `model-required`다. `validate_model`만 `model` 없이 여러 모델을 받는다(FR-09).
3. `loadModel(fs, <모델 폴더>)`. `model.yaml`이 없어졌거나(`FileNotFoundError`) 읽은 모델에 `manifest`가 없으면(스키마 오류로 빠진 것) `model-unreadable`이고 `issues`에 그 파일의 문제를 싣는다. 어댑터의 다른 실패는 `io`.
4. **보기**: `changeset`이 없으면 읽은 모델 그대로다. 있으면 그 변경안을 읽고(FR-03) FR-04의 실행으로 얹는다.

- 결과에는 언제나 `model: { dir, id, name }`이 있다. `dir`은 2에서 고른 폴더(연 폴더 자신은 `.`), `id`와 `name`은 `model.yaml`의 것이다.
- 보기의 **문제**는 `loadModel`의 `issues`와 `validateModel`의 것을 합친 것이다. 파일 그대로면 `validateModel(model, positions)`(줄과 칸이 있다), 변경안을 얹었으면 편집기의 `issues`(줄과 칸이 없다)다.
- 편집기를 만들 때는 `reservedFiles`로 `listReservedFiles(fs, <모델 폴더>)`와 `loadModel`의 오류가 가리키는 파일 경로를 합쳐 준다(F03 FR-06).

### FR-03 변경안 파일

- **자리**: `joinPath(<모델 폴더>, '.erdmaker/changesets/<id>.json')`. 그 폴더 바로 아래에서 이름이 `.json`으로 끝나고 앞부분이 형식의 ID 패턴에 맞는 파일만 변경안이다. 다른 이름과 하위 폴더는 보지 않는다.
- **내용**: UTF-8 JSON 객체 하나. 키는 아래 표가 전부이고 다른 키는 오류다.

  | 키            | 값          | 필수   | 뜻                                                                                                                                                       |
  | ------------- | ----------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `version`     | `1`         | 예     | 이 봉투의 버전. 호환을 깨면 올린다                                                                                                                       |
  | `model`       | 글          | 예     | 대상 모델의 `model.yaml` `id`. 적용할 때 지금 모델의 `id`와 같아야 한다(다른 모델로 옮겨진 파일을 막는다)                                                |
  | `title`       | 글          | 아니오 | 목록에 보일 한 줄                                                                                                                                        |
  | `description` | 글          | 아니오 | 왜 고치는지                                                                                                                                              |
  | `createdAt`   | 글          | 예     | `YYYY-MM-DDTHH:MM:SSZ`(UTC)                                                                                                                              |
  | `updatedAt`   | 글          | 아니오 | 마지막으로 쓴 때. 같은 꼴                                                                                                                                |
  | `author`      | 객체        | 아니오 | `tool`(글, 서버는 `erdmaker-mcp`), `toolVersion`(글), `client`(글, `initialize`의 클라이언트 이름), `clientVersion`(글). 넷 다 선택이고 다른 키는 오류다 |
  | `commands`    | 객체의 배열 | 예     | 코어의 하위 명령(F03 부록 A, F04·F05의 것 포함 34종). `batch`는 담지 못한다                                                                              |
  | `ext`         | 객체        | 아니오 | 다른 도구의 부가 정보. 서버는 읽지 않고 다시 쓸 때 그대로 둔다                                                                                           |

- **읽기와 검사**: 다음 순서에서 처음 걸린 것 하나로 `changeset-invalid`다(문구는 부록 C.2). (1) JSON이 아니다. (2) 객체가 아니다. (3) `version`이 `1`이 아니다. (4) 표에 없는 키, 빠진 필수 키, 값의 종류가 다른 키(표의 순서로). (5) `model`이 지금 모델의 `id`와 다르다. `commands`의 항목은 객체인지만 본다. 명령의 모양과 개수(1~1,000)는 실행할 때 코어가 본다(`invalid-command`).
- **쓰기**: 서버가 쓰는 파일은 표의 순서대로 키를 놓고 `JSON.stringify(값, null, 2)`에 줄바꿈 하나를 붙인 것이다. 없는 선택 키는 쓰지 않는다. 명령은 받은 키 순서 그대로이고, 적어 넣는 `id`(FR-04)는 끝에 붙는다.
- **ID 만들기**: `createdAt`의 시각에서 `<YYYYMMDD>t<HHMMSS>z-`를 만들고 `random()`이 준 16진수 6자를 붙인다(기본은 `node:crypto`의 난수 3바이트). 그 이름의 파일이 이미 있으면 난수를 다시 받고, 다섯 번 겹치면 `internal`이다.
- **`.gitignore`**: 변경안을 쓰기 전에 `<모델 폴더>/.erdmaker/.gitignore`를 읽어 없을 때만(`FileNotFoundError`) `*`와 줄바꿈으로 쓴다.
- **쓰는 때**: 서버는 편집 도구가 명령을 받았을 때만 변경안을 쓰고(새로 만들거나 통째로 다시 쓴다), `apply_changeset`이 성공했을 때만 지운다. 변경안을 얹어 읽는 도구는 아무것도 쓰지 않는다.
- **F14가 쓰는 것**: 나열(위의 자리), 읽기와 검사(이 절), 미리 보기(`createEditor(모델).execute({ type: 'batch', commands })`의 결과 모델을 지금 모델과 견준다), 수락(FR-07의 차례), 거절(파일 지우기). 쓰는 도중의 파일을 읽으면 (1)에 걸리므로 다시 읽는다(8장). F14는 이 절의 형식을 바꾸지 않고 쓴다. 바꿔야 하면 `version`을 올린다.

### FR-04 변경안의 실행

- **실행**: 명령 목록 `C`를 모델에 얹는다는 것은, 방금 읽은 모델로 편집기를 새로 만들어(FR-02의 `reservedFiles`) `execute({ type: 'batch', commands: C })`를 한 번 부르는 것이다. 성공한 결과의 `model`이 얹은 보기다. `C`가 비었으면 실행하지 않고 읽은 모델이 보기다.
- **낡은 변경안**: 대기 중인 변경안의 명령만으로 한 실행이 거부되면 그 변경안은 지금 파일에 맞지 않는 것이다. 도구는 코어의 `code`, `message`, `issues`, `index`를 그대로 싣고 `changeset`(ID)과 `stale: true`를 더한 오류를 낸다(FR-11). 파일은 건드리지 않는다. 이 검사는 편집 도구(잇기 전), `apply_changeset`, `changeset`을 받은 읽기 도구가 모두 같다.
- **잇기**: 편집 도구가 만든 새 명령 `N`(FR-06)은 `C + N`의 실행이 성공해야 받는다. 거부되면 아무것도 쓰지 않고 코어의 거부를 싣는다. 이때 `index`는 `C + N` 안의 색인이고, 오류에 거부된 명령 자신(`command`)을 함께 싣는다.
- **ID 적기**: 받은 실행의 `ids`에서 `N`의 자리마다 ID가 있고 그 명령에 `id`가 없으면, `id`를 더한 명령을 파일에 둔다. 관계의 `rolenames`가 만드는 속성과 이주된 속성의 ID는 적지 않는다(적을 자리가 없고 적용 때 같은 규칙으로 다시 만들어진다).
- **ID를 먼저 받아야 하는 명령**: `N`의 뒤 명령이 앞 명령이 만들 ID를 가리켜야 하면(FR-06의 `create_entity`와 `primaryKey`), 서버는 앞 명령까지의 묶음(`C + N의 앞부분`)을 새 편집기에서 실행해 `ids`를 받고, 그 ID를 적은 뒤 다음 단계로 간다. 단계마다 새 편집기이고 거부는 그 단계에서 끝난다. 서버는 ID를 스스로 만들지 않는다(`slugify`를 부르지 않는다).
- **보장**: 편집 도구가 변경안을 쓴 뒤 모델 파일과 사전 파일이 바뀌지 않았으면 `apply_changeset`의 실행은 성공한다(같은 모델, 같은 예약 경로, 같은 명령이다).

### FR-05 편집 도구의 공통 동작

네 도구는 `model`, `changeset`, `newChangeset`, `title`, `description`과 도구마다의 필드(부록 A.2)를 받는다.

1. 입력 검사(FR-11의 `invalid-input`). `changeset`과 `newChangeset: true`를 함께 주면 `invalid-input`이다.
2. 모델을 고르고 읽는다(FR-02의 1~3).
3. **자동 적용이 꺼져 있을 때**(기본):
   1. 이을 변경안을 정한다: `changeset`이 있으면 그것(없는 파일이면 `changeset-not-found`), `newChangeset`이 `true`면 없음, 둘 다 없으면 이 프로세스가 이 모델에 열어 둔 변경안이고 그 파일이 사라졌으면 없음이다.
   2. 있으면 읽고 검사하고(FR-03) 그 명령만으로 실행한다(FR-04. 거부되면 낡은 변경안이다).
   3. 그 보기에서 새 명령을 만들고(FR-06) 잇는다(FR-04).
   4. 변경안을 쓴다. 새 변경안이면 `model`, `createdAt`, `author`를 채우고, 있던 것이면 `updatedAt`을 고친다. `title`과 `description`은 준 것만 바꾼다. 이 변경안이 이 모델의 열린 변경안이 된다.
   5. 결과: `applied: false`, `changeset: { id, file, commands, created }`(`commands`는 전체 명령 수), `added`(이번에 이은 명령, ID가 적힌 것), `pending`(변경안 전체가 파일에 대해 바꿀 것. 아래), `result`(도구마다의 대상. 부록 B.2).
4. **자동 적용이 켜져 있을 때**: 변경안을 읽지도 쓰지도 않는다(`changeset`, `newChangeset`, `title`, `description`은 받되 쓰이지 않는다). 읽은 모델에서 새 명령을 만들어 `batch`로 실행하고(FR-04의 단계 포함), 성공하면 `writeChanges(fs, 읽은 모델, 결과 모델)`을 한다. 결과: `applied: true`, `added`, `written`, `removed`(`writeChanges`가 돌려준 것), `result`, `issues`(FR-07과 같은 수).

- **`pending`**: 읽은 모델과 보기의 여섯 목록(엔터티, 관계, 서브타입, 주제영역, 배치, 사전)을 `file`로 짝지어, 보기에만 있으면 `added`, 읽은 모델에만 있으면 `removed`, 둘 다 있고 항목 객체가 다르면 `modified`다(`writeChanges`가 쓸 파일을 고르는 규칙과 같다. F03 FR-02·FR-09). 항목은 `{ change, kind, id?, file }`이고 `file`의 코드 단위 순이다. `id`는 그 항목 데이터의 `id`(배치는 `subjectArea`, 사전 파일은 없음)다.
- 편집 도구는 자동 적용이 꺼져 있으면 `.erdmaker/` 밖에 아무것도 쓰지 않는다.

### FR-06 편집 도구가 만드는 명령

도구의 필드는 명령의 필드와 이름과 규칙이 같다(부록 A.2). 아래의 "그대로"는 봉투 필드(`model`, `changeset`, `newChangeset`, `title`, `description`)와 적힌 덧필드를 뺀 나머지를 명령에 옮긴다는 뜻이다.

| 도구                  | 만드는 명령 (차례대로)                                                                                                                                                                                                                                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_entity`       | ① `entity.create`(`attributes`를 뺀 그대로). ② `attributes`의 항목마다 `attribute.create`(`primaryKey`를 뺀 그대로, `entity`는 ①의 ID). ③ `primaryKey: true`인 항목이 하나라도 있으면 `key.create`(`entity`는 ①의 ID, `kind: 'primary'`, `attributes`는 그 항목들의 ID를 목록 순서로). ②가 있으면 ①의 ID를, ③이 있으면 ②의 ID를 먼저 받는다(FR-04) |
| `add_attribute`       | ① `attribute.create`(`primaryKey`를 뺀 그대로). ② `primaryKey: true`이면: 보기에서 그 엔터티의 `keys` 가운데 `kind`가 `primary`인 첫 키가 있으면 `key.update`(`set.attributes`는 그 키의 `attributes` 뒤에 ①의 ID), 없으면 `key.create`(`kind: 'primary'`, `attributes`는 ①의 ID 하나). ①의 ID를 먼저 받는다                                       |
| `create_relationship` | `relationship.create`(그대로)                                                                                                                                                                                                                                                                                                                      |
| `rename`              | `kind`에 따라 `entity.update`, `attribute.update`, `key.update`, `relationship.update`, `subjectArea.update` 하나. `id`(속성과 키는 `entity`도)를 옮기고 `set`은 `name`을 주었으면 `name`, `physicalName`을 주었으면 `physical: { name }`이다                                                                                                      |

- `create_entity`의 `attributes`는 1~200개다. `primaryKey`는 불리언이고 `false`는 없는 것과 같다.
- `rename`의 입력 규칙(스키마로 적지 못하는 것은 처리기가 보고 `invalid-input`이다): `name`과 `physicalName` 가운데 하나 이상. `kind`가 `attribute`나 `key`면 `entity`가 있어야 하고 다른 종류면 없어야 한다. `kind`가 `subjectArea`면 `physicalName`이 없어야 한다. 이름을 지우는 길은 없다.
- 이름을 바꿨을 때 따라 바뀌는 것은 코어가 정한다: 부모 키 속성의 이름은 롤네임이 아닌 자식 속성으로 번지고(F04 FR-04), 이주된 속성의 이름을 자식에서 바꾸면 그 속성이 롤네임 속성이 된다(F04 FR-07). 도구의 설명에 "ID와 파일 이름은 바뀌지 않는다"를 적는다.
- `create_relationship`이 `validation`으로 거부됐고 `kind`가 `many-to-many`가 아니면, 서버는 `rolenameNeeds(보기, { parent, child, kind, parentKey, id })`를 불러 `needed: true`인 항목을 오류의 `rolenameNeeds`에 싣는다(FR-11). 거부를 바꾸지는 않는다.
- 서버는 명령의 값을 채우거나 고치지 않는다. 사전에서 물리명을 가져오지 않고, 주제영역에 넣지 않으며(`create_entity`의 `subjectArea`는 명령의 필드다), 배치를 만들지 않는다.

### FR-07 `apply_changeset`

입력은 `model`, `changeset`이다. 자동 적용 설정과 상관없이 같다.

1. 모델을 고르고 읽는다. 변경안은 `changeset`, 없으면 이 프로세스가 이 모델에 열어 둔 것이다. 그것도 없거나 파일이 없으면 `changeset-not-found`이고 문구에 그 모델의 대기 중인 변경안 ID를 10개까지 적는다.
2. 읽고 검사한다(FR-03).
3. 실행한다(FR-04). 거부되면 낡은 변경안의 오류이고 파일은 모델도 변경안도 그대로다.
4. `writeChanges(fs, 읽은 모델, 결과 모델)`. 실패하면 `io`이고 변경안은 남는다(일부 파일이 써졌을 수 있다. 8장).
5. 변경안 파일을 지운다(`fs.remove`). 이 모델의 열린 변경안이 그것이었으면 비운다. 지우다 실패하면 `io`이고 문구에 모델은 이미 써졌다고 적는다.
6. 결과: `applied: true`, `changeset`(ID), `commands`(수), `written`, `removed`, `issues: { errors, warnings }`(결과 모델의 편집기 `issues`와 `loadModel`의 `issues`를 합쳐 센 것).

- 실행이 모델을 바꾸지 않았어도(결과 모델이 읽은 모델과 같은 객체) 4의 `writeChanges`는 아무것도 쓰지 않고, 5는 그대로 한다.
- 오류가 없던 모델은 적용 뒤에도 오류가 없다(F03 FR-04의 보장). 그래서 수용 기준 1의 "적용 뒤 `validate_model`이 통과"는 예제가 통과하는 한 코어가 지킨다.

### FR-08 읽기 도구

다섯 모두 `model`과 `changeset`을 받고 FR-02의 보기를 읽는다. 아무것도 쓰지 않는다. 입력과 결과의 필드는 부록 A.1과 B.1이다.

- **`list_entities`**: 엔터티를 `id`의 코드 단위 순으로 낸다. `subjectArea`를 주면 그 주제영역의 `entities`에 든 것만이다(없는 주제영역은 `not-found`, 문구는 코어와 같은 `subject area "<id>" does not exist`). 행은 `id`, `name`, `physicalName`, `schema`, `scope`, `attributes`(속성 수)이고 없는 값의 키는 없다. 나눈다(FR-10).
- **`get_entity`**: `entity`(ID) 하나의 저장된 데이터 그대로(`entity`), 그 파일(`file`), 그 엔터티가 부모나 자식인 관계(`relationships`: `id`, `kind`, `parent`, `child`, `name`), 슈퍼타입이거나 멤버인 서브타입(`subtypes`: `id`, `supertype`, 멤버이면 `member`), 든 주제영역의 ID(`subjectAreas`). 없으면 `not-found`(`entity "<id>" does not exist`), 그 ID가 둘 이상이면 `ambiguous-target`이다. 나누지 않는다.
- **`search_model`**: `query`(1~200자)를 NFKC로 정규화하고 소문자로 바꾼 글이, 대상의 글(같은 처리)에 들어 있으면 맞은 것이다. 대상과 보는 글은 부록 A.1의 표다(엔터티·속성·관계·주제영역·단어·용어·도메인의 `id`, 이름, 물리 쪽 이름, `definition`). `kinds`로 종류를 고른다(기본은 전부). 순서는 `id`·이름·물리 쪽 이름 가운데 하나가 `query`와 통째로 같은 것이 먼저이고, 그 안에서 `kinds` 표의 종류 순, 엔터티 ID 순(속성만), `id` 순이다. 행은 `kind`, `id`, `entity`(속성만), `name`, `physicalName`, `matched`(맞은 필드 이름의 목록)다. 나눈다(기본 50, 최대 200).
- **`get_subject_area`**: `subjectArea`를 주면 그 주제영역의 `id`, `name`, `group`, `order`, `definition`과 파일, 든 엔터티의 행(`list_entities`와 같은 행과 순서. 나눈다), 그 주제영역의 배치 파일이 있는지(`hasLayout`)다. 모델에 없는 엔터티 ID는 행 없이 `missing`에 싣는다. `subjectArea`가 없으면 모델의 `areaGroups`(매니페스트의 순서)와 주제영역 전부(`id` 순. `id`, `name`, `group`, `order`, `entities`는 수)를 낸다. 주제영역 ID를 알아내는 길이 이것이다.
- **`lookup_term`**: `name`(논리명)과 선택인 `term`(용어 ID)으로 `namingFor(보기, { name, term })`을 부르고 그 답을 `naming`에 그대로 싣는다(상태 일곱, 후보 50개까지. F05 FR-05). 후보가 가리킨 도메인마다 사전의 그 항목 데이터를 `domains`(ID → 데이터)에 싣는다. 사전에 없는 이름도 오류가 아니다(`status: 'unmatched'`). 서버는 후보를 고르지 않는다.

### FR-09 검증과 생성 도구

- **`validate_model`**: `changeset`이 없으면 `validateProject(fs, '')`를 부른다. `model`을 주었으면 그 모델과 그 폴더 아래 파일의 프로젝트 문제(`P01`, `P02`)만, 안 주었으면 찾은 모델 전부와 프로젝트 문제 전부다. 모델이 하나도 없으면 `no-model`이다. `changeset`을 주면 FR-02로 모델 하나를 고르고 얹은 보기의 문제를 낸다(프로젝트 문제는 없다). 결과는 `ok`(오류가 0개), `errors`, `warnings`, `models`(모델마다 `dir`, `errors`, `warnings`, `counts`), `total`, `issues`(프로젝트 문제 다음에 모델 순서로, 그 안에서 코어가 준 순서. 나눈다)다. 문제의 필드는 코어의 `Issue` 그대로(`rule`, `severity`, `file`, `path`, `line`, `column`, `message`)다. **오류가 있어도 `isError`가 아니다.**
- **`check_naming`**: 모델 하나를 고른다. 보기의 문제에 오류가 있으면 `model-invalid`(그 오류를 `issues`에)이고 검사하지 않는다(CLI와 같다. F05 FR-08). 없으면 `checkNaming(보기, positions)`의 답을 낸다: `checked`, `compliant`, `unassessable`, `rate`, `violationCount`(`unassessable`이 아닌 위반 수), `total`, `violations`(코어가 준 순서와 필드 그대로. 나눈다). `kinds`로 위반의 종류를 고를 수 있고 그때 `total`은 고른 것의 수다. 위반이 있어도 `isError`가 아니다.
- **`generate_ddl`**: 모델 하나를 고르고 `dialect`(`ddlDialects`의 키. 지금은 `mysql`, `postgresql`)로 `exportDdl(보기, ddlDialects[dialect], positions)`를 부른다. 답의 `issues`에 오류가 있으면(검증 오류가 있는 모델의 `invalid-model` 포함) `export-failed`이고 `issues`에 `DdlIssue`를 그대로 싣는다. 글은 없다. 오류가 없으면 `totalLines`, `startLine`, `lines`(이번에 낸 줄 수), `nextLine`(남았을 때), `counts`, `warnings`(경고인 `DdlIssue`. 100개까지와 `warningTotal`), `text`다. 줄은 글을 `\n`으로 나눈 것이고(끝의 빈 조각은 줄이 아니다), `text`는 `startLine`부터 `maxLines`줄을 `\n`으로 잇고 끝에 `\n`을 붙인 것이다. `startLine`이 `totalLines`보다 크면 `lines: 0`이고 `text`가 빈 글이다. 모든 쪽을 차례로 이으면 `exportDdl`의 글과 바이트까지 같다. 형식의 `targets`는 쓰지 않는다(F06 결정 28과 같다).

### FR-10 결과와 한도

- **성공**: `structuredContent`는 부록 B의 객체이고, `content`는 `{ type: 'text', text: JSON.stringify(structuredContent) }` 하나다. `generate_ddl`만 `content`가 둘이다: 첫째는 `text` 키를 뺀 객체의 JSON, 둘째는 DDL 조각 그대로다(`structuredContent`에는 `text`가 있다).
- **나누기**: 나누는 도구는 `limit`(정수. 기본과 최대는 부록 A)과 `cursor`를 받는다. `cursor`는 앞 결과의 `nextCursor`이고 그 값은 건너뛴 항목 수의 십진 글이다(`^(0|[1-9][0-9]{0,8})$`가 아니면 `invalid-input`). 결과에 `total`(전체 수)이 있고, 남은 것이 있을 때만 `nextCursor`가 있다. 전체 수를 넘는 `cursor`는 빈 쪽이다. 쪽마다 파일을 다시 읽으므로 그 사이 파일이 바뀌면 쪽이 어긋날 수 있다(8장).
- **입력의 한도**: 글자 수와 배열 길이는 부록 A의 스키마가 정한다. 명령에 들어가는 값은 코어의 한도(깊이 32, 값 100,000개, 글 1,000,000 코드 단위. F03 FR-03)를 그대로 받는다. 변경안 하나의 명령은 `batch`의 한도인 1,000개까지이고, 넘기려는 편집 도구는 코어의 `invalid-command`를 받는다.
- **결정적이다**: 같은 파일과 같은 입력이면 읽기·검증·생성 도구의 결과가 같다. 편집 도구의 결과는 변경안 ID와 시각만 다르다.

### FR-11 오류

- **프로토콜 오류**는 SDK가 내는 것뿐이다: 모르는 도구(`-32602`), 깨진 요청. 서버의 코드는 프로토콜 오류를 던지지 않는다.
- **도구 오류**는 `isError: true`인 결과다. `structuredContent`는 `{ error: { code, message, … } }`이고 필드는 다음이다.

  | 필드                   | 있는 때                                                   | 뜻                                                           |
  | ---------------------- | --------------------------------------------------------- | ------------------------------------------------------------ |
  | `code`                 | 언제나                                                    | 부록 C.1의 하나. 코어의 `RejectionCode`는 그 글자 그대로다   |
  | `message`              | 언제나                                                    | 코어가 준 문구 그대로이거나 부록 C.2의 문구                  |
  | `issues`               | 문제가 있을 때                                            | 코어의 `Issue`(`rule`), `DdlIssue`(`code`) 그대로. 100개까지 |
  | `issueTotal`           | `issues`가 있을 때                                        | 자르기 전의 수                                               |
  | `index`                | 코어가 준 때                                              | `batch` 안의 색인(F03 FR-08)                                 |
  | `command`              | 편집 도구가 새 명령 때문에 거부됐을 때                    | 거부된 명령                                                  |
  | `changeset`, `stale`   | 대기 중인 변경안의 명령이 거부됐을 때                     | 변경안 ID와 `true`                                           |
  | `rolenameNeeds`        | FR-06의 경우                                              | `rolenameNeeds`의 답에서 `needed`인 항목                     |
  | `models`, `changesets` | `model-required`·`model-not-found`, `changeset-not-found` | 고를 수 있는 것(10개까지)                                    |

- **글**: `content`는 글 하나다. 첫 줄은 `<code>: <message>`, 다음에 `issues`를 한 줄씩 `<file>[:<line>:<column>]: [warning: ]<message> [<rule 또는 code>]`(CLI와 같은 꼴) 20개까지와 남았으면 `… <n> more`, `rolenameNeeds`가 있으면 항목마다 `rolename needed for "<attribute>": <reason>`(제안이 있으면 뒤에 `; suggested name: <name>`), `stale`이면 끝에 `The pending changeset <id> no longer applies to the files. Fix the files, or start over with newChangeset: true.` 한 줄이다. 줄마다 CLI의 한 줄 규칙(F02 FR-11의 이스케이프)을 거친다. `structuredContent` 안의 값은 그 처리를 거치지 않는다.
- **입력 검사**(`invalid-input`): 도구의 입력 스키마(부록 A)에 맞지 않으면 문구는 코어의 `invalid-command`와 같은 꼴 `<instancePath 또는 "/"> <Ajv 메시지>`이고, 오류가 여럿이면 문구의 코드 단위 순으로 첫 것이다(Ajv는 `allErrors: true`, `strict: false`). 스키마로 적지 못하는 규칙(FR-05의 1, FR-06의 `rename`, FR-10의 `cursor`)은 부록 C.2의 문구다. 입력 검사는 파일을 읽기 전에 한다.
- **어느 규칙을 어겼는지**(수용 기준 3)가 실리는 자리: 명령의 모양은 `invalid-input`·`invalid-command`의 문구(경로와 키워드), 대상과 ID는 `not-found`·`ambiguous-target`·`id-taken`의 문구, 모델의 규칙은 `validation`의 `issues[].rule`(`R01`~`R12`, `schema`), 프로젝트의 규칙은 `validate_model`의 `issues[].rule`(`P01`, `P02`), 내보내기는 `issues[].code`다.
- **예기치 못한 예외**: 처리기 안의 예외는 모두 잡아 `internal`(`message`는 500 코드 포인트에서 자른 예외의 문구)로 돌려주고 stderr에 `Unexpected error in <도구>: <문구>` 한 줄을 쓴다. 어댑터의 실패(`findModels`, `loadModel`, `writeChanges`, 변경안의 읽기·쓰기·지우기가 거부한 것)는 `io`이고 문구는 그 오류의 것이다.

### FR-12 파일, 동시성, 로그

- 파일은 `options.fs` 하나로만 다룬다. `packages/mcp`의 `bin`만 `createNodeFileSystem`과 `node:fs/promises`의 `stat`을 가져온다. 프로세스를 띄우지 않고(`node:child_process` 금지) 네트워크를 쓰지 않는다. Git을 읽지도 않는다.
- 서버가 쓰는 경로는 셋뿐이다: 변경안 파일, `.erdmaker/.gitignore`, 그리고 `writeChanges`가 쓰고 지우는 모델의 파일(모델 폴더 밖의 공용 사전 포함. F05 FR-10). `model.yaml`과 배치 밖의 다른 파일은 쓰지 않는다.
- **한 번에 하나**: 호출은 도착한 순서로 하나씩 처리한다(앞 호출의 약속이 끝난 뒤 다음을 시작한다). 클라이언트가 호출을 겹쳐 보내도 읽고 쓰는 차례가 섞이지 않는다.
- 호출 사이에 드는 것은 모델 폴더 → 열린 변경안 ID의 맵뿐이다. 서버를 다시 띄우면 비고, 그때는 `changeset`으로 대기 중인 변경안을 가리켜 잇는다.
- 화면이 같은 폴더를 고치고 있어도 된다. 서버는 호출마다 다시 읽고, 서버가 쓴 파일은 화면이 변경 감지로 다시 읽는다(기획 5.2).
- stdout에는 SDK만 쓴다. stderr의 줄은 FR-01의 시작 줄과 `Unexpected error…` 둘뿐이고 한 줄 규칙을 따른다. 도구의 입력과 모델의 내용을 로그에 쓰지 않는다.

### FR-13 코어만 부르는 것의 검사

수용 기준 2를 테스트로 묶는다.

1. **가져오기 경계**: `packages/mcp/src`의 테스트가 아닌 모든 `.ts`의 `import`·`export … from` 지정자를 읽어, 허용 목록에 없으면 실패한다. 허용: `@erdmaker/core`, `@modelcontextprotocol/server`, `@modelcontextprotocol/server/stdio`(`bin`과 그 진입 모듈만), `@erdmaker/core/node`와 `node:fs/promises`·`node:path`·`node:process`(`bin`과 그 진입 모듈만), `node:crypto`(변경안 ID의 난수 한 곳), `ajv`(입력 검사 한 곳), 상대 경로. `src/changeset/` 아래는 `@erdmaker/core`와 상대 경로뿐이다(결정 28).
2. **쓰는 길**: 같은 테스트가 `.writeText(`와 `.remove(`가 `src/changeset/`의 저장 모듈에만, `writeChanges(`가 적용 한 곳(자동 적용과 `apply_changeset`이 함께 쓰는 함수)에만 있는지 본다. `slugify`, `serializeModel`, `writeModel`, `importDdl`, `yaml`은 어디에도 없다.
3. **같은 결과**: 수용 시나리오(부록 D)를 도구로 돌려 적용한 폴더와, 그 변경안 파일의 `commands`를 테스트가 코어로 직접(`loadModel` → `createEditor` → `batch` → `writeChanges`) 적용한 예제의 다른 사본이 파일 목록과 바이트까지 같다. 도구가 명령 말고 더한 것이 없다는 뜻이다.
4. **스키마 동기화**: 편집 도구의 입력 스키마에서 봉투 필드와 덧필드를 뺀 `properties`가 대응하는 `commandSchemas` 항목의 `properties`(`type` 제외)와 깊이 같다(`$ref`를 푼 뒤). 옮겨 적은 공통 정의 일곱이 `format/v0/schema/common.schema.json`의 `$defs`와 깊이 같다.
5. **기록하는 어댑터**: 시나리오 동안 어댑터의 쓰기를 기록해, 적용 전에는 `.erdmaker/` 아래만 써졌고 적용 때 써진 모델 파일이 결과의 `written`과 같은지 본다.

### FR-14 테스트

- **단위**: 도구마다 정상 한 가지 이상과 그 도구의 오류(부록 C.1의 "내는 도구" 칸)를 하나씩. 메모리 어댑터(`createMemoryFileSystem`)에 예제를 올려 `createServer`를 메모리 전송으로 잇는다. 시각과 난수는 `now`·`random`으로 고정한다.
- **시나리오**: 부록 D의 호출 차례를 SDK 클라이언트로 그대로 보낸다(AC-01). 자동 적용, 낡은 변경안, 여러 모델, 서버를 다시 띄운 뒤 잇기를 같은 방식으로 본다.
- **stdio**: 빌드한 `packages/mcp/dist/bin.js`를 임시 폴더의 예제 사본으로 띄워 `initialize`, `tools/list`(13개와 이름), 호출 하나를 하고, stdout의 모든 줄이 JSON-RPC 메시지이고 stdin을 닫으면 종료 0인지 본다. 시작의 실패 셋(사용법, 폴더 아님, 인자 둘)의 종료 코드와 stderr 한 줄도 여기서 본다. `pnpm build` 뒤에 돈다(`pnpm test`의 전제와 같다).
- **큰 모델**: `packages/core/src/testing/ddl-import/synthetic.ts`의 363 테이블을 `importDdl`과 `writeModel`로 메모리 어댑터에 만들어 `list_entities`가 네 쪽에 363개를 겹침 없이 내는지, `check_naming`과 `generate_ddl`의 쪽을 이으면 코어의 답과 같은지 본다. 시간은 재지 않는다(`*.perf.test.ts`를 더하지 않는다).
- 예제 폴더(`format/v0/examples/shop`) 자체에는 쓰지 않는다. 테스트는 사본에 쓴다.

### FR-15 문서에서 바뀌는 것

구현과 함께 고친다(이 스펙의 일이 아니라 구현·문서 단계의 일이다).

- `CLAUDE.md`: "지금 상태"의 `mcp` 줄, 기술 스택 표의 MCP 행(`@modelcontextprotocol/server` 2.x, Apache-2.0), "명령"에 `erdmaker-mcp` 절(인자, 종료 코드, 등록 예), `pnpm test`의 시간.
- `docs/planning.md` 5.3절의 MCP 행(라이선스가 MIT가 아니라 Apache-2.0인 v2 패키지)과 4.1절의 변경안 설명(자리와 수명).
- `docs/format-v0.md`: 모델 폴더의 `.erdmaker/`는 도구의 작업 폴더이고 모델의 일부가 아니라는 한 줄.
- `docs/stage1-backlog.md` F08의 상태. F14의 범위에는 손대지 않는다.
- `docs/specs/core-commands.md` 3장의 "봉투는 F08·F14가 정한다"에 이 스펙의 FR-03을 가리키는 말.

## 6. 수용 기준

| #     | 기준                                                                                                                                                                                                                                                                                                                                                          | 백로그 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| AC-01 | 부록 D의 시나리오: 예제의 사본에서 `create_entity`(배송)와 `create_relationship`(주문 → 배송) 뒤에 변경안 파일 하나가 있고 명령이 다섯이며 모델 파일은 바이트까지 그대로다. `apply_changeset` 뒤에 `written`이 `entities/delivery.yaml`, `relationships/order_delivery.yaml` 둘이고 변경안 파일이 없으며, `validate_model`이 `ok: true`, 엔터티 11, 관계 12다 | 1      |
| AC-02 | 그 변경안의 `commands`는 `entity.create`, `attribute.create` 둘, `key.create`, `relationship.create`이고 다섯 모두 `id`가 적혀 있다(`delivery`, `dlvr_no`, `dlvr_dtm`, `pk`, `order_delivery`)                                                                                                                                                                | 1      |
| AC-03 | FR-13의 다섯 검사가 통과한다                                                                                                                                                                                                                                                                                                                                  | 2      |
| AC-04 | 부록 C.3의 잘못된 입력마다 `isError`이고 적힌 `code`, 문구, `issues[].rule`이 나온다. 그 호출들 뒤에 변경안 파일과 모델 파일이 바뀌지 않았다                                                                                                                                                                                                                  | 3      |
| AC-05 | 자기 참조 관계를 롤네임 없이 만들면 `validation`, `issues[0].rule`이 `R04`이고 `rolenameNeeds`에 `{ attribute: 'ord_no', needed: true, reason: 'self-reference' }`가 있다                                                                                                                                                                                     | 3      |
| AC-06 | `--auto-apply`(`autoApply: true`)에서 `create_entity`가 `.erdmaker/`를 만들지 않고 엔터티 파일을 쓰며 `applied: true`와 `written`을 돌려준다                                                                                                                                                                                                                  |        |
| AC-07 | 변경안을 만든 뒤 `order` 엔터티 파일을 지우고 `apply_changeset`을 부르면 `not-found`, `stale: true`, `index`가 있고 변경안 파일과 나머지 모델 파일이 그대로다. 적용한 변경안의 사본을 다시 적용하면 `id-taken`이다                                                                                                                                            |        |
| AC-08 | 변경안을 만든 뒤 상관없는 엔터티(`tag`)의 파일을 밖에서 고쳐도 `apply_changeset`이 성공하고, 밖에서 고친 내용이 남아 있다                                                                                                                                                                                                                                     |        |
| AC-09 | `create_entity` 뒤에 `changeset` 없이 부른 `get_entity`는 `not-found`이고, 그 변경안 ID를 주면 엔터티가 나온다. 읽기 도구는 어느 경우에도 파일을 쓰지 않는다                                                                                                                                                                                                  |        |
| AC-10 | 모델이 둘인 폴더에서 `model` 없이 부른 `list_entities`는 `model-required`이고 `models`에 두 폴더가 있다. `validate_model`은 둘 다 검증한다. 변경안은 고른 모델의 폴더 아래에 생긴다                                                                                                                                                                           |        |
| AC-11 | 서버를 새로 만들어(`createServer`를 다시 불러) `changeset`으로 앞 변경안을 가리키면 명령이 이어진다. `newChangeset: true`면 파일이 둘이다                                                                                                                                                                                                                     |        |
| AC-12 | 363 테이블 모델에서 `list_entities`의 쪽 넷(100, 100, 100, 63)이 겹치지 않고, `generate_ddl`의 쪽을 이은 글이 `exportDdl`의 글과 같다                                                                                                                                                                                                                         |        |
| AC-13 | stdio 테스트: 도구 13개, stdout의 모든 줄이 JSON-RPC, stdin을 닫으면 종료 0. 시작의 실패는 종료 2와 FR-01의 줄                                                                                                                                                                                                                                                |        |
| AC-14 | 변경안 폴더가 있는 예제 사본에서 `erdmaker validate`의 출력과 종료 코드가 없을 때와 같고, `<모델>/.erdmaker/.gitignore`가 `*` 한 줄이다. 있던 `.gitignore`는 바뀌지 않는다                                                                                                                                                                                    |        |
| AC-15 | **사람이 한 번**: 부록 E.1대로 Claude Code에 등록하고 예제의 사본에서 "예제 모델에 배송 엔터티를 추가하고 주문과 연결해 줘"를 시킨다. 변경안 파일이 생기고, 적용을 시키면 파일에 반영되며, `erdmaker validate <사본>`이 종료 0이다. 본 날짜와 Claude Code 버전, 에이전트가 부른 도구의 차례를 결정 기록에 적는다                                              | 1      |
| AC-16 | `pnpm build`, `pnpm test`, `pnpm lint`, `pnpm validate:format`이 통과한다                                                                                                                                                                                                                                                                                     |        |

## 7. 구현할 때 확인할 것

- `fromJsonSchema`의 둘째 인자(검사기)의 타입과, 모두 받는 검사기를 줬을 때 처리기가 받는 값(2장에서는 준 객체 그대로였다).
- `serveStdio`가 받는 공장 함수가 연결마다 한 번 불리는지. 열린 변경안의 맵은 공장 밖에 둔다.
- TypeScript 6에서 SDK의 타입이 `"types": ["node"]`를 요구한다(SDK README). `packages/mcp/tsconfig.json`에 이미 있다.
- `pnpm install` 뒤 `pnpm-lock.yaml`에 새로 든 패키지의 라이선스(2장의 목록과 같은지). `zod`는 코드에서 직접 쓰지 않는다.
- Ajv는 `strict: false`로 만든다. 기본 설정은 코어의 조각에 엄격 모드의 알림을 콘솔에 쓴다(2장). 서버의 어떤 코드도 콘솔에 쓰지 않는 것을 stdio 테스트가 본다(stdout은 JSON-RPC뿐, stderr는 FR-12의 줄뿐).
- 도구의 입력 스키마에 코어의 조건 키워드(`allOf`·`if`·`then`, `oneOf`)가 그대로 들어간다(관계의 `cardinality`, 속성의 `default`). Claude Code가 그런 스키마의 도구를 받아들이는지 AC-15에서 본다. 못 받으면 `tools/list`에 내는 스키마에서만 조건 키워드를 빼고, 처리기의 검사는 온전한 스키마로 한다.
- 메모리 어댑터(`createMemoryFileSystem`)가 점으로 시작하는 폴더를 Node 어댑터와 같게 나열하는지.
- `claude mcp add`로 등록했을 때 Claude Code가 결과의 글과 `structuredContent` 가운데 무엇을 모델에게 보이는지, 한 호출의 결과 크기에 어떤 한도를 두는지(AC-15에서 본다. 결정 20·21의 기본값을 그때 고칠 수 있다).

## 8. 알려진 한계

- **읽고 쓰는 사이**: 서버가 모델을 읽은 뒤 쓰기 전에 화면이나 다른 도구가 같은 파일을 바꾸면 나중에 쓴 쪽이 남는다. `writeChanges`는 새 파일의 자리가 차 있는 것만 막는다(F03 FR-09). 잠금이 없다.
- **쓰다 만 것**: `writeChanges`가 도중에 실패하면 그때까지 쓴 파일이 남고 변경안도 남는다. 다시 적용하면 대개 `id-taken`이다. 사람이 `validate_model`과 Git으로 정리한다.
- **변경안 쓰기는 한 번에 되지 않는다**: 어댑터에 바꿔치기가 없어, 쓰는 도중에 읽은 쪽은 깨진 JSON을 본다(`changeset-invalid`). 다시 읽으면 된다.
- **쪽 사이의 변화**: 쪽마다 다시 읽으므로 그 사이 모델이 바뀌면 항목이 빠지거나 겹칠 수 있다. `total`이 달라진 것으로만 알 수 있다.
- **읽는 시간**: 호출마다 모델 전체를 읽는다. 363 테이블에서 약 1.9초였다(2장). `validate_model`을 `model` 없이 부르면 프로젝트의 모든 모델을 읽는다.
- **한 프로세스의 기억**: 열린 변경안은 프로세스가 기억한다. 같은 폴더에 서버 둘이 붙으면 변경안이 따로 생긴다(둘 다 대기 중이고 차례로 적용된다. 뒤의 것이 앞의 것에 기대면 낡은 변경안이 된다).
- **다시 만들어지는 ID**: 관계가 이주시킨 속성의 ID는 변경안에 적히지 않는다. 적용 전에 자식 엔터티에 같은 ID의 속성이 생기면 다른 ID가 되고, 변경안의 뒤 명령이 그 ID를 가리켰다면 `not-found`로 거부된다.
- **사람의 확인이 서버에 없다**: 에이전트가 `apply_changeset`을 바로 부를 수 있다. 막는 것은 클라이언트의 도구 권한이다(결정 25).
- **도구가 닿지 않는 편집**: 삭제, 키와 주제영역과 서브타입과 사전의 편집은 도구가 없다(3장).
- **큰 엔터티**: `get_entity`는 나누지 않는다. 속성이 수천 개인 엔터티는 결과가 크다.
- **검색**: 부분 일치뿐이다. 띄어쓰기와 조사, 동의어를 풀지 않는다.

## 9. 열린 질문

- 배포할 때의 실행 파일 이름과 `npx` 줄(릴리스 R. 지금은 `node <저장소>/packages/mcp/dist/bin.js`).
- 변경안 모듈을 코어로 옮길지(F14가 정한다. 결정 28).
- 변경안을 올리고 싶은 팀(검토를 PR 전에 나누는 경우)을 위한 설정이 필요한지. 지금은 `.erdmaker/.gitignore`를 손으로 고친다.
- 편집 도구를 명령 목록에서 생성해 35종을 모두 여는 것(기획 2장의 "액션 목록에서 MCP 도구를 생성"). 1단계의 도구는 백로그의 13개다.
