# erdmaker

웹 기반 오픈소스 ERD 모델러다. 논리/물리 모델, 표준 단어사전, MCP를 다루며 모델은 Git 저장소 안의 텍스트 파일로 저장한다. 라이선스는 Apache-2.0이다.

## 먼저 읽을 문서

- `docs/planning.md`: 요구사항, 구조, 로드맵, 확정된 결정
- `docs/stage1-backlog.md`: 1단계 기능 16개(F01~F16)의 범위, 수용 기준, 의존 관계
- `docs/format-v0.md`: 모델 파일 형식과 검증 규칙

## 지금 상태

모노레포 골격(pnpm 워크스페이스, 패키지 `core`·`cli`·`mcp`·`web`, CI `.github/workflows/ci.yml`)과 모델 파일 형식 초안(`format/v0/`)이 있다. F09(`web-viewer`)까지 들어왔다.

- `core`: 형식 v0 모델 폴더를 메모리 모델로 읽고(`loadModel`) 다시 쓴다(`serializeModel`, `writeModel`). 스키마 검사와 파일 간 규칙(R01~R12), 프로젝트에서 모델 찾기(`findModels`, `validateProject`, P01·P02)를 한다. 파일 접근은 어댑터(`FileSystemAdapter`)로만 한다. 기본 진입점은 브라우저와 Node 양쪽에서 돌고, Node용 어댑터는 `@erdmaker/core/node`에 있다. 스키마는 `src/generated/schemas.ts`에 내장한다(생성물이다. 스키마를 고치면 `pnpm --filter @erdmaker/core generate:schemas`).
- `cli`: `erdmaker validate <dir>`, `erdmaker check-naming <dir>`, `erdmaker export ddl <dir> --dialect <mysql|postgresql>`, `erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]` 넷(아래 "명령").
- `mcp`(F08): stdio MCP 서버와 실행 파일 `erdmaker-mcp`(아래 "명령"). 코어의 공개 함수만 부르는 얇은 층이고 코어는 고치지 않았다. 도구 13개: 읽기 다섯(`list_entities`, `get_entity`, `search_model`, `get_subject_area`, `lookup_term`), 편집 넷(`create_entity`, `add_attribute`, `create_relationship`, `rename`)과 `apply_changeset`, 검증 둘(`validate_model`, `check_naming`), 생성 하나(`generate_ddl`). 편집 도구는 모델 파일을 쓰지 않고 코어 명령을 **변경안** `<모델 폴더>/.erdmaker/changesets/<id>.json`에 쌓는다(한 서버에서 이어진 편집은 같은 변경안에. 처음 쓸 때 `.erdmaker/.gitignore`(`*`)를 없으면 만든다). 받을지는 "쌓인 명령 + 새 명령"을 `batch` 하나로 실행해 정하고, 만든 ID를 명령에 적어 두며 이주로 생긴 속성과 코어가 만든 키는 봉투의 `generated`·`generatedKeys`에 적는다. `apply_changeset`이 지금 파일에 그 `batch`를 다시 실행해 `writeChanges`로 쓰고 변경안 파일을 지운다(맞지 않으면 코어의 거부나 `changeset-stale`이고 파일이 남는다). `--auto-apply`면 변경안 없이 바로 쓴다. 읽기·검증·생성 도구는 파일 그대로를 보고 `changeset`을 주면 그 변경안을 얹은 보기를 본다. 호출마다 모델을 다시 읽고 호출은 하나씩 처리한다. 모델이 여럿이면 `model`(연 폴더 기준의 모델 폴더 경로)로 고른다. 실패는 모두 `isError` 결과이고 `structuredContent.error`에 `code`(코어의 `RejectionCode`와 서버의 `invalid-input`, `model-*`, `changeset-*`, `export-failed`, `io` 등), `message`, `issues`(코어의 `Issue` 그대로)가 있다. 목록은 `limit`·`cursor`로, DDL은 줄로(`startLine`, `maxLines`) 나눈다. 공개 이름은 `createServer({ fs, autoApply?, now?, random? })` 하나이고 메서드 `newMcpServer()`가 도구를 등록한 `McpServer`를 만든다. 변경안을 읽고 쓰고 다시 실행하는 모듈 `packages/mcp/src/changeset/`은 `@erdmaker/core`만 가져온다(F14가 브라우저에서 같은 형식을 쓸 때 코어로 옮길 수 있게. `boundary.test.ts`가 지킨다). 규칙은 `docs/specs/mcp-server.md`와 부록, 결정은 `docs/decisions/mcp-server.md`.
- `web`(F09): 모델 폴더를 열어 읽기 전용으로 보는 PWA다. React 19, `@xyflow/react` 13, zustand 5, Vite 8이고 코어는 고치지 않았다(공개 함수 `findModels`·`loadModel`·`validateModel`·`resolveType`만 부른다). 폴더는 `src/fs/`(브라우저 어댑터 `createHandleFileSystem`, 폴더 열기와 기억(IndexedDB `erdmaker`의 `kv`), 감시, 폴더의 생사 `probeRoot`), `src/state/`(저장소 하나, 컨트롤러, 주소, 기억, 세대), `src/view/`(순수 함수: 트리, 필터, 검색, 캔버스의 노드와 선, 격자, 선의 길), `src/ui/`(구성요소), `src/debug.ts`(`window.__erd`), `public/`(매니페스트, 아이콘, `sw.js` 틀), `build/`(예제 묶기, 서비스 워커의 목록과 버전), `e2e/`(Playwright)다. 파일 API의 이름(`showDirectoryPicker`, `FileSystemObserver`, `indexedDB` 등 열하나)은 `src/fs/` 밖에 없다(`src/boundary.test.ts`가 지킨다).
  - **여는 길**은 넷이다: "폴더 열기"(읽기 권한), 창에 폴더 끌어놓기, "예제 모델 열기", 기억한 폴더 다시 열기(권한이 `prompt`면 시작 화면의 "다시 열기" 버튼 하나). 예제는 빌드가 `format/v0/examples/shop`을 `example-shop.json` 하나로 묶은 것이고, 누를 때마다 OPFS의 `example-shop/`에 새로 써서 같은 어댑터로 연다. 프로젝트 폴더면 모델을 찾아 상단 바에서 전환한다(다른 모델은 고를 때 읽는다).
  - **감시**: `FileSystemObserver`의 기록은 신호다. `.git`·`.erdmaker`·`node_modules` 아래와 `.crswap`만 거르고, 300 ms 모아(가장 길게 2초) 지금 모델을 통째로 다시 읽는다. 결과가 전과 같으면 아무것도 바꾸지 않는다. 감시가 없거나 실패하면 3초마다 훑는다. 밖에서 쓴 것은 감시면 3초, 훑기면 8초 안에 보인다. 겹친 비동기 일은 폴더·모델 세대로 마지막에 고른 것만 남긴다.
  - **주소**: `#/m/<모델>[/all | /area/<id>][/table/<id>]`. `<모델>`은 모델 폴더 경로를 `encodeURIComponent`한 것이고 연 폴더 자신은 `.`이다(예: `#/m/./area/sales/table/order`). `history.replaceState`로 고친다. `table`이 있으면 그 엔터티를 드러낸다(그 엔터티를 가진 탭을 열고, 가려졌으면 이름 설정과 필터를 바꾸고, 배율 1로 가운데에 둔다).
  - **캔버스**: 상자는 React Flow의 노드(보이는 것만 그린다)이고, 관계선은 React Flow 엣지가 아니라 뷰포트 안의 우리 SVG 층 하나(`data-testid="relationships"`)다. 비식별 점선은 선분마다 `<path>` 하나, 배율 0.5 아래는 머리만, 0.3 아래는 글 없는 상자다. 배치가 없는 엔터티는 격자(ID 순, `ceil(sqrt(n))`열, 열 간격 340)로 화면에서만 놓고 파일에 쓰지 않는다. 격자는 필터와 이름 설정으로 움직이지 않는다. 바깥 상자(영역 밖에서 이어진 엔터티)는 영역의 오른쪽에 한 줄로 선다.
  - **`window.__erd`**: `state()`, `model()`, `issues()`, `view()`, `whenIdle()`, `openOpfsFolder(name)`. 모든 빌드에 있다. 성능 표시는 `performance.mark`의 `erd:model-loaded`(모델을 상태에 적은 때)와 `erd:canvas-ready`(그 뒤 캔버스가 준비된 때)다. F10이 `execute`·`undo`·`redo`를 더한다.
  - **PWA**: 서비스 워커는 손으로 쓴 `public/sw.js`이고 운영 빌드에서만 등록한다. 빌드가 미리 캐시할 목록(`sw.js` 말고 산출물 전부, `index.html`은 `./`)과 버전(목록의 경로와 바이트의 SHA-256 앞 16자)을 넣는다. 파일이 한 바이트만 달라도 새 워커가 새 캐시 `erdmaker-<버전>`으로 갈아탄다. 매니페스트에는 `id`가 없다(릴리스 R에서 정한다). 코드 나누기를 하지 않는다.
  - 규칙은 `docs/specs/web-viewer.md`와 부록, 결정은 `docs/decisions/web-viewer.md`(잰 값 포함).
- `core`의 명령 API: `createEditor`가 돌려주는 편집기의 `execute`·`undo`·`redo`가 모델을 고치는 유일한 길이다. 명령은 평범한 JSON이고 종류마다 스키마가 있다(`commandSchemas`). 저장은 `writeChanges`(바뀐 파일만 쓰고 지운다), 새 파일 자리를 피하려면 `listReservedFiles`. 명령은 35종이다: 엔터티·속성·키·주제영역 명령과 `batch`의 17종(F03), 관계·서브타입 9종(`relationship.create`·`update`·`delete`, `subtype.create`·`update`·`delete`·`addMember`·`updateMember`·`removeMember`. F04), 그리고 사전 9종(`word.create`·`update`·`delete`, `term.create`·`update`·`delete`, `domain.create`·`update`·`delete`. F05). 관계를 만들면 부모 키가 자식으로 이주하고(`migratedFrom`), 부모 키가 바뀌면 자식과 손자까지 한 실행 안에서 따라 바뀐다. 롤네임이 필요한지는 실행 전에 순수 함수 `rolenameNeeds`로 물을 수 있다. 규칙은 `docs/specs/core-relationships.md`. 사전 명령은 사전 항목 하나만 바꾸고 엔터티 파일에 옮겨 적지 않으며, `writeChanges`가 사전 파일(모델 폴더 밖의 공용 사전 포함)도 쓴다(규칙은 `docs/specs/core-dictionary.md`).
- `core`의 사전 조회: 순수 함수 `decomposeTerm`(이름을 사전 단어로 분해한 후보를 정해진 순서로 50개까지. 코어가 하나를 고르지 않는다), `namingFor`(이름의 기준: 적은 용어, 같은 이름의 용어, 분해), `resolveType`(속성의 `physical.types`, 도메인의 `physicalTypes`, 없으면 논리 타입을 `logical`로), `checkNaming`(속성마다 준수·위반·판정 불가와 준수율). `checkNamingProject`는 프로젝트의 모델마다 `validateProject`의 결과에 `checkNaming`을 더한다. 준수 검사는 검증기(`validateModel`)와 따로다. 규칙은 `docs/specs/core-dictionary.md`.
- `core`의 DDL 내보내기(F06): 순수 함수 `exportDdl(모델, 방언)`이 물리 모델(범위가 `logical`인 것을 뺀다)에서 DDL 글 하나(`text`), 문제(`DdlIssue`, 26개 `code`), 만든 것의 수(`counts`)를 낸다. 검증 오류가 있는 모델과 내보내기 오류가 하나라도 있으면 `text`는 `''`이다. 같은 모델이면 바이트까지 같은 글이다. 내장 방언은 `ddlDialects.mysql`·`ddlDialects.postgresql`(얼려 있다)이고, 방언은 인터페이스 `DdlDialect`라 코어를 고치지 않고 세 번째 방언을 만들어 넘길 수 있다(`cli`의 `third-dialect.test.ts`). `exportDdlProject`는 프로젝트의 모델마다 `validateProject`의 결과에 `ddl`을 더한다(오류 없는 모델에만). 예제의 기대 글은 `packages/core/src/ddl/golden/shop.{postgresql,mysql}.sql`이다. 사전 색인에 도메인의 출처 맵 `domainSources`가 더해졌다. 규칙은 `docs/specs/ddl-export.md`와 부록.
- `core`의 DDL 가져오기(F07): 순수 함수 `importDdl(글, 방언, { modelId, modelName, subjectAreas })`가 MySQL·PostgreSQL DDL 글에서 새 모델(`model`), 문제(`DdlImportIssue`, 22개 `code`, 자리는 입력 글의 줄과 칸), 수(`counts`. 문장의 네 수와 만든 것의 수)를 낸다. 파서는 코어 안에 손으로 짠 것이다(`packages/core/src/ddl-import/`. 의존성 없음). 테이블·컬럼·주석(논리명)·PK·UNIQUE·인덱스·FK(관계와 `migratedFrom`)를 읽고, 읽지 못한 문장은 버리지 않고 자리와 함께 경고한다. 스키마는 `schemas`가 되고, 주제영역 초안(스키마와 이름 접두로 묶음)과 격자 배치를 만든다(`subjectAreas: false`면 끈다). 오류가 하나라도 있으면 `model`이 없고, 낸 모델은 언제나 `validateModel`을 통과한다. 쓰기는 있는 `writeModel`이다. 가져오기와 `exportDdl`에 오류가 없으면 내보낸 글을 다시 가져온 것이 같은 모델이고(왕복), 기준 DDL(`ddl/golden/`)을 가져와 내보내면 바이트까지 같다. 던지는 것은 인자가 틀린 `TypeError`뿐이다. 공개 이름에 F03의 `slugify`가 더해졌다(CLI가 `modelId`를 만든다). 공개용 대체 스키마(363 테이블)의 생성기는 `packages/core/src/testing/ddl-import/synthetic.ts`, 덤프 표본은 `packages/core/src/ddl-import/fixtures/`. 규칙은 `docs/specs/ddl-import.md`와 부록.

## 바꾸지 않는 결정

- **브라우저에 설치하는 웹앱(PWA)이다.** 사용자가 고른 모델 폴더를 화면이 직접 읽고 쓴다(File System Access API). 로그인, DB, 서버가 없다. 편집은 Chrome과 Edge에서만 된다.
- **파일 접근은 어댑터 하나로 모은다.** 화면은 브라우저용, CLI와 MCP는 Node용 구현을 쓴다. 코어와 화면 코드에서 파일 API를 직접 부르지 않는다.
- 브라우저의 폴더 접근이 막히면 같은 화면을 `npx erdmaker serve`(Node 로컬 프로그램)로 낸다. 그 전에는 `serve`를 만들지 않는다.
- **원본은 모델 폴더의 파일이다.** 편집하면 바뀐 파일만 바로 쓰고, 파일이 밖에서 바뀌면 다시 읽는다.
- **앱은 Git을 조작하지 않는다.** 기준 버전과 비교할 때 읽기만 한다.
- **모든 변경은 코어의 명령 API를 거친다.** 화면, CLI, MCP가 같은 명령을 쓴다.
- **논리와 물리는 1:1**로 한 객체에 함께 둔다. 한쪽 전용 객체는 `scope`로 표시한다.
- **묶는 단위는 세 단계다.** 프로젝트(Git 저장소, 모델 폴더 여러 개) → 모델(관계로 이어지는 한 덩어리, DB 스키마 여러 개 가능) → 주제영역(화면의 탭, 묶음 한 단계). 모델 사이에는 관계를 두지 않는다.
- **ID는 처음 이름에서 만들고 바꾸지 않는다.**
- 의존성은 MIT, Apache-2.0 같은 허용적 라이선스를 쓴다. MPL-2.0, EPL-2.0 같은 약한 카피레프트는 수정 없이 의존성으로만 쓰는 한 허용한다(예: elkjs, EPL-2.0). GPL, AGPL은 쓰지 않는다.

## 기술 스택

| 영역        | 선택                                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| 언어        | TypeScript, pnpm 워크스페이스                                                                                    |
| 패키지      | `core`(모델·명령·검증), `cli`, `mcp`, `web`                                                                      |
| 화면        | React 19.3(`react`·`react-dom` `^19.3.1`), 상태는 zustand `^5.0.15`, 빌드는 Vite 8과 `@vitejs/plugin-react` 6.3  |
| 캔버스      | React Flow `@xyflow/react` `^13.0.3`(P4 판정으로 확정. 관계선은 우리 SVG 층)                                     |
| 자동 배치   | elkjs(F12. F09의 화면에는 아직 없고 배치 없는 엔터티는 격자로 놓는다)                                            |
| 실행 방식   | PWA(손으로 쓴 서비스 워커). 폴더 접근은 File System Access API, 변경 감지는 FileSystemObserver(없으면 3초 훑기)  |
| Git 읽기    | 화면은 isomorphic-git, CLI는 시스템의 `git`                                                                      |
| SQL 파서    | 코어 안의 자체 파서(의존성 없음. `docs/specs/ddl-import.md`의 결정 1)                                            |
| MCP         | 공식 TypeScript SDK v2 `@modelcontextprotocol/server` 2.4.0(Apache-2.0), stdio. 입력 검사는 Ajv(코어와 같은 8.x) |
| 테스트·린트 | Vitest(구성요소는 happy-dom과 Testing Library), Playwright 1.65(Chromium), ESLint, Prettier                      |

코어는 브라우저와 Node 양쪽에서 돈다. 파일 접근은 어댑터로 분리한다.

## 명령

다음 명령이 모두 된다(`build`, `test`, `lint`, `format`은 F01에서 생겼다).

```bash
corepack enable pnpm     # 한 번만. package.json의 packageManager에 적힌 pnpm을 쓴다
pnpm install
pnpm build
pnpm test                # pnpm build 뒤에. 약 2분 45초 걸린다
pnpm lint                # ESLint, prettier --check, 패키지마다 테스트 포함 타입 검사. pnpm build 뒤에
pnpm format              # prettier --write
pnpm validate:format     # pnpm build 뒤에. 예제 모델(format/v0/examples/shop)을 형식 v0로 검사
docker compose -f docker-compose.test.yml up -d --wait   # pnpm test:db 전에. PostgreSQL 17.11, MySQL 8.4.13
pnpm test:db             # pnpm build 뒤에. 내보낸 DDL과 가져와 다시 내보낸 DDL을 실제 DB에 넣어 본다
docker compose -f docker-compose.test.yml down -v         # 끝나면
pnpm exec playwright install chromium   # 한 번만. pnpm test:e2e 전에 Playwright의 Chromium을 받는다
pnpm test:e2e            # pnpm build 뒤에. 빌드한 화면을 미리보기(4311)로 띄워 Playwright로 본다
pnpm test:e2e:perf       # pnpm build 뒤에. 363 테이블의 성능(AC-13). 혼자 돈다
pnpm --filter web dev    # 개발 서버 http://localhost:4310
pnpm --filter web preview  # pnpm build 뒤에. 빌드한 화면 http://localhost:4311 (서비스 워커가 깔린다)
```

- 설치는 `pnpm install`로 한다. 루트에서 `npm install`을 쓰지 않는다. 워크스페이스 패키지를 연결하지 않고 `package-lock.json`을 다시 만든다.
- **`pnpm build`가 먼저다.** `test`, `lint`, `validate:format`은 `packages/*/dist`를 읽는다. 빌드 없이 돌리면 `TS2307`이나 파일 없음으로 실패한다(맞는 실패다).
- `pnpm test`는 약 2분 45초(2026-12-02에 163초, 246파일 7,432 통과 3 건너뜀) 걸린다. F08 전에는 143초, F09 전에는 156초쯤(200파일 6,572 통과)이었다. F09의 웹 테스트(46파일 약 860개. 순수 함수와 저장소는 Node, `*.test.tsx`는 프로젝트 `web-dom`의 happy-dom)는 합쳐 몇 초라 시간은 거의 늘지 않았다. 시간 테스트(`*.perf.test.ts`. F07의 가져오기 둘이 혼자 약 30초)는 다른 테스트가 모두 끝난 뒤 한 파일씩 돈다(`vitest.config.ts`의 `perf` 프로젝트). 처리 시간을 비교하므로 다른 일과 겹치면 흔들릴 수 있다. F08의 테스트 가운데 긴 것은 363 테이블 모델을 만들어 쓰는 `packages/mcp/src/large.test.ts`(혼자 약 50초)와 빌드한 실행 파일을 자식 프로세스로 띄우는 `bin.test.ts`다. 이 둘이 CPU를 쓰므로 다른 일과 겹친 실행에서는 코어의 시간 한도 5초인 테스트(예: `command/hostile.test.ts`. 혼자 돌면 2초 안쪽)가 넘을 수 있다.
- `pnpm lint`의 끝은 `pnpm -r typecheck`다. `core`·`cli`·`mcp`의 `src/**/*.test.ts`까지 `tsc --noEmit`으로 보고, `web`은 `tsconfig.test.json`으로 시험과 `e2e/`까지 본다.
- `validate:format`은 `node packages/cli/dist/bin.js validate format/v0/examples/shop`이다. `npm run validate:format`도 된다.
- 스키마(`format/v0/schema/`)를 고치면 `pnpm --filter @erdmaker/core generate:schemas`로 내장 스키마를 다시 만든다. 잊으면 테스트가 실패한다.
- `pnpm test:db`는 `packages/*/src/**/*.dbtest.ts`(지금은 `packages/core/src/testing/ddl/`의 둘과 `packages/core/src/testing/ddl-import/`의 둘)를 `vitest.db.config.ts`로 돈다. `pnpm test`는 이것을 돌지 않고 Docker 없이도 전과 같이 통과한다. 컨테이너는 `docker-compose.test.yml`이 띄우고 호스트 포트는 `127.0.0.1`의 55432(PostgreSQL)와 53306(MySQL)이다(기본 포트는 이 컴퓨터의 다른 컨테이너가 쓴다). 다른 주소는 `ERDMAKER_TEST_POSTGRES_URL`, `ERDMAKER_TEST_MYSQL_URL`로 준다. 접속하지 못하면 건너뛰지 않고 실패한다(30초쯤 기다린 뒤). 테스트 파일마다 데이터베이스 `erdmaker_<16진수 12자>`를 만들고 끝나면 지운다. 약 2분 15초 걸린다(2026-12-01에 134초, 4파일 38테스트. 그날 다른 일과 겹친 실행은 약 3분 20초까지). 거의 모두 MySQL에 363 테이블을 넣는 두 테스트(각 약 50초, 테스트별 한도 240초)이고, F06 때는 약 5초였다.
- `pnpm test`의 건너뜀 하나는 비공개 스키마 테스트(`packages/core/src/ddl-import/private.test.ts`)다. 사람이 `ERDMAKER_PRIVATE_DDL=<파일>`, `ERDMAKER_PRIVATE_DDL_DIALECT=<mysql|postgresql>`, `ERDMAKER_PRIVATE_DDL_TABLES=<테이블 수>` 셋을 주고 돌린다(첫째만 주면 실패한다). 테스트는 수만 찍는다. 비공개 스키마의 경로와 이름은 어떤 파일에도 적지 않는다.
- **Playwright**: 설정은 `packages/web/playwright.config.ts`이고 루트 스크립트가 `-c packages/web`으로 부른다(산출물은 `packages/web/test-results/`). 프로젝트 `e2e`(`e2e/*.spec.ts`, `perf.spec.ts` 빼고)와 `perf`(`perf.spec.ts`, 작업자 1)다. 둘 다 `webServer`가 `pnpm --filter web preview`(4311)를 띄우고(이미 떠 있으면 실패한다. `reuseExistingServer: false`), 시험마다 새 비영속 컨텍스트라 서비스 워커와 기억이 섞이지 않는다. 포트는 `strictPort`라 4310·4311이 쓰이고 있으면 다른 포트로 가지 않고 실패한다.
- `pnpm test:e2e`는 71개(18파일)이고 약 3분 30초(2026-12-02에 213초). 시험 자체는 1분 30초쯤이고 363 테이블을 OPFS에 쓰는 것들이 각 12~15초다. **이 개발 컴퓨터에서는 첫 실행이 시험 전에 약 127초를 기다릴 때가 있다**: WSL(`networkingMode=mirrored`)이 한동안 쉰 `127.0.0.1` 포트로의 SYN을 버려, Playwright가 서버를 띄우기 전에 4311이 비었는지 붙어 보는 연결이 SYN 재시도를 다 기다린다. 시험의 문제가 아니고 CI와 상관없다. 곧바로 다시 돌리면 기다리지 않는다.
- `pnpm test:e2e:perf`는 약 2분(2026-12-02에 122초)이다. 363 테이블 합성 모델의 전체 탭(1920×1080, 헤드리스)을 회마다 새 컨텍스트에서 열어 첫 화면(`erd:model-loaded`에서 `erd:canvas-ready`까지)·힙·입력 넷의 바쁨/프레임과 BeginMainFrame p95를 재고, 3회의 중앙값이 예산을 넘으면 한 번 더 잰다. 처리 시간을 재므로 다른 일과 겹치지 않게 돌린다. CI에서는 돌지 않는다. 2026-12-02 관문의 중앙값은 아래와 같고 첫 3회에서 예산 안이었다(회마다의 값은 `docs/plans/web-viewer.md` 7장).

  | 잰 것                                            | 중앙값       | 예산     |
  | ------------------------------------------------ | ------------ | -------- |
  | 첫 화면(`erd:model-loaded` → `erd:canvas-ready`) | 176 ms       | 2,000 ms |
  | 첫 화면의 힙                                     | 23.8 MB      | 64 MB    |
  | 100% 이동, 바쁨/프레임 · p95                     | 3.8 · 4.1 ms | 15 · —   |
  | 100% 확대, 바쁨/프레임 · p95                     | 2.1 · 7.1 ms | 15 · 50  |
  | 전체 보기 이동, 바쁨/프레임 · p95                | 6.2 · 6.8 ms | 15 · —   |
  | 전체 보기 확대, 바쁨/프레임 · p95                | 2.3 · 7.0 ms | 15 · 50  |

  그려진 것은 100%에서 상자 10·선 191, 전체 보기에서 363·478이다(화면의 좌우 패널로 캔버스가 약 1,200px라 P4의 1920px보다 100%의 상자가 적다).

- **미리보기 4311을 사람이 브라우저로 열면** 그 출처(`http://localhost:4311`)에 서비스 워커가 깔려, 다음에 열 때 캐시한 옛 빌드가 먼저 보일 수 있다(새 빌드는 그다음에 열 때부터). 지우려면 그 탭의 개발자 도구 → Application → Service workers에서 Unregister, Storage에서 "Clear site data"를 누른다. 개발 서버(4310)는 서비스 워커를 등록하지 않고, Playwright는 비영속 컨텍스트라 상관없다.
- CI는 작업 셋이다. `check`는 같은 명령을 `install --frozen-lockfile`, `build`, `test`, `lint`, `validate:format` 순서로 돌린다. `db`는 서비스 컨테이너 `postgres:17.11`, `mysql:8.4.13`(같은 포트)을 띄우고 `install --frozen-lockfile`, `build`, `test:db`를 돌린다. `e2e`는 `install --frozen-lockfile`, `build`, `pnpm exec playwright install --with-deps chromium`, `test:e2e`를 돌린다(`test:e2e:perf`는 돌지 않는다).

### `erdmaker validate <dir>`

빌드한 뒤 `node packages/cli/dist/bin.js validate <dir>`로 부른다. `<dir>`은 모델 폴더나 프로젝트 폴더다. 프로젝트 폴더면 그 아래(깊이 3까지)의 모델을 모두 찾아 검증한다.

- 오류는 stderr에 한 줄씩 `<file>:<line>:<column>: <message> [<rule>]`, 끝에 빈 줄과 `<n> error(s)`. 경고는 메시지 앞에 `warning: `이 붙고 개수에 세지 않는다.
- 오류가 없는 모델은 stdout에 `OK: <n> entities, …` 한 줄. `<dir>`이 모델 폴더가 아니면 줄 앞에 `<모델 폴더>: `가 붙는다. 모델 `id`가 겹치거나(`P01`) 모델 안에 `model.yaml`이 또 있으면(`P02`) 오류다.
- 찍는 줄은 모두 한 줄이다. 제어 문자, 줄 구분 문자, 양방향 제어 문자, 짝 없는 서로게이트는 `\n`, `\t`, `\u{1b}` 같은 이스케이프로 바뀐다.
- 출력이 닫히면(`| head -1` 등) 조용히 끝난다. 스택을 찍지 않는다.

| 종료 코드 | 뜻                                                                                                                                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0         | 찾은 모델이 모두 오류 없음(경고는 상관없다)                                                                                                                                                                                       |
| 1         | 모델에 오류가 하나 이상                                                                                                                                                                                                           |
| 2         | 검사를 하지 못함: 사용법 오류, 모르는 명령, 폴더가 아님, 모델 없음, 읽기 실패(`Cannot read <dir>: …`). stderr에 이유 한 줄, stdout은 비어 있다. 결과를 내기 전에 출력이 닫힌 경우와 예기치 못한 오류(`Unexpected error: …`)도 2다 |

명령이 없으면 `Usage: erdmaker <validate|check-naming> <dir> | erdmaker export ddl <dir> --dialect <mysql|postgresql> | erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]`, 모르는 명령이면 그 앞에 `Unknown command: <명령>. `이 붙는다. 명령은 맞고 인자 수가 틀리면 `Usage: erdmaker validate <dir>`이다.

### `erdmaker check-naming <dir>`

빌드한 뒤 `node packages/cli/dist/bin.js check-naming <dir>`로 부른다. `<dir>`은 `validate`와 같이 모델 폴더나 프로젝트 폴더다. 모델의 속성이 사전(단어·용어·도메인)을 따르는지 검사하고 준수율을 낸다. 규칙은 `docs/specs/core-dictionary.md`의 FR-07, FR-08.

- stderr에 먼저 `validate`가 찍는 줄(프로젝트의 `P01`·`P02`, 모델마다의 오류와 경고)을 그대로 찍는다. 검증 오류가 있는 모델은 준수 검사를 하지 않고, `P01`·`P02`에 걸린 모델은 준수 검사의 줄을 내지 않는다.
- 그 밖의 모델마다 위반을 stderr에 한 줄씩 `<file>:<line>:<column>: warning: <message> [<kind>]`로 찍는다. `<kind>`는 `unknown-word`, `term`, `abbreviation`, `domain`, `unassessable`(판정 불가)이다.
- stdout에는 그 모델마다 `Naming: <준수> of <검사> attributes comply (<준수율>%), <u> not assessable, <n> violation(s)` 한 줄(`OK:` 줄 대신이다). 준수율은 소수 첫째 자리까지 버림이고, `<u>`는 판정 불가인 속성 수, `<n>`은 `unassessable`이 아닌 위반 수(용어 자체의 검사 포함)다. 검사할 속성이 없으면 `Naming: no attributes to check, <u> not assessable, <n> violation(s)`. `<dir>`이 모델 폴더가 아니면 줄 앞에 `<모델 폴더>: `가 붙는다.
- 검증 오류가 있으면 끝에 빈 줄과 `<n> error(s)`(위반은 세지 않는다). 한 줄 규칙, 닫힌 출력, `Cannot read`는 `validate`와 같다.
- 예제(`format/v0/examples/shop`)는 종료 0, `Naming: 4 of 27 attributes comply (14.8%), 0 not assessable, 23 violation(s)`와 `unknown-word` 위반 23줄이다(예제 사전의 단어가 다섯뿐이다).

종료 코드는 `validate`와 뜻이 같고 위반과 상관없다: 0은 찾은 모델이 모두 검증 오류 없음(위반과 경고는 상관없다), 1은 검증 오류가 하나 이상, 2는 검사를 하지 못함(`validate`의 2와 같은 경우. stdout은 비어 있다).

### `erdmaker export ddl <dir> --dialect <mysql|postgresql>`

빌드한 뒤 `node packages/cli/dist/bin.js export ddl <dir> --dialect <mysql|postgresql>`로 부른다. 모델 하나의 DDL을 낸다. `<dir>`은 모델 폴더이거나 모델이 하나뿐인 프로젝트 폴더다. 규칙은 `docs/specs/ddl-export.md`의 FR-11.

- **인자**: `export` 다음은 `ddl`이다. 그 뒤로 `<dir>` 하나와 `--dialect` 하나가 어느 순서로든 온다. `--dialect <이름>`과 `--dialect=<이름>` 둘 다 된다. 이름은 `mysql`이나 `postgresql`(소문자 그대로). `--dialect` 바로 뒤의 토큰은 `-`로 시작해도 그 값이다. `-`로 시작하는 `<dir>`은 `./-x`처럼 준다(`--`는 없다). 형식의 `targets`는 아직 쓰지 않는다.
- **stdout**: 오류가 없으면 DDL을 바이트 그대로(UTF-8, BOM 없음, 줄 끝 LF, 끝에 줄바꿈 하나) 쓴다. 한 줄 규칙의 이스케이프를 거치지 않는다(모델의 글에 든 CR 등이 그대로 나간다). 오류가 있으면 아무것도 쓰지 않는다.
- **stderr**: 먼저 `validate`가 찍는 줄(프로젝트의 `P02`, 모델의 오류와 경고). 검증 오류가 없으면 그다음 내보내기 문제를 한 줄씩 `<file>:<line>:<column>: <message> [<code>]`, 경고는 메시지 앞에 `warning: `이다. 위치가 없으면 `:<line>:<column>`이 없다. 검증 오류가 있는 모델은 내보내지 않는다(`[invalid-model]` 줄은 없다). 검증 오류나 내보내기 오류가 있으면 끝에 빈 줄과 `<n> error(s)`(둘을 합친 수. 경고는 세지 않는다). stderr의 줄은 `validate`와 같은 한 줄 규칙을 따른다.
- **사용법 줄**: 명령이 없으면 `Usage: erdmaker <validate|check-naming> <dir> | erdmaker export ddl <dir> --dialect <mysql|postgresql> | erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]`, 모르는 명령이면 그 앞에 `Unknown command: <명령>. `. `export` 뒤가 `ddl`이 아니거나 없을 때, `<dir>`이 없거나 둘 이상, `--dialect`가 없거나 둘 이상이거나 값이 없을 때(`--dialect`가 마지막, `--dialect=`), `-`로 시작하는 다른 인자가 있을 때는 `Usage: erdmaker export ddl <dir> --dialect <mysql|postgresql>`. 모르는 방언 이름은 `Unknown dialect: <이름>. ` 뒤에 그 줄이다.
- **모델이 여럿**이면 `Several models in <dir> (<n>): <폴더 3개까지, 쉼표와 공백으로>[, …]; give one model folder`(연 폴더 자신은 `.`)이고 종료 2다. 폴더가 아님, 모델 없음, `Cannot read`, 닫힌 출력, 예기치 못한 오류는 `validate`와 같다.
- 예제(`format/v0/examples/shop`)는 두 방언 모두 종료 0이고 stderr가 비어 있다. stdout은 `packages/core/src/ddl/golden/`의 기준 파일과 바이트까지 같다: `postgresql` 182줄·6,560바이트, `mysql` 137줄·4,767바이트. 첫 세 줄은 `-- erdmaker DDL export`, `-- model: shop`, `-- dialect: <방언>`이다.

| 종료 코드 | 뜻                                                                                                             |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| 0         | DDL을 썼다(경고는 상관없다)                                                                                    |
| 1         | 검증 오류나 내보내기 오류가 있어 쓰지 않았다                                                                   |
| 2         | 내보내지 못함: 위의 사용법 줄, 모르는 방언, 모델이 여럿, 그리고 `validate`의 2와 같은 경우. stdout은 비어 있다 |

### `erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]`

빌드한 뒤 `node packages/cli/dist/bin.js import ddl <file> --dialect <mysql|postgresql> --out <dir>`로 부른다. DDL 파일 하나를 가져와 새 모델 폴더 `<dir>`에 쓴다. 규칙은 `docs/specs/ddl-import.md`의 FR-13.

- **인자**: `import` 다음은 `ddl`이다. 그 뒤로 `<file>` 하나, `--dialect` 하나, `--out` 하나, `--no-subject-areas`(없거나 하나. 주제영역 초안을 끈다)가 어느 순서로든 온다. `--dialect <이름>`·`--dialect=<이름>`, `--out <dir>`·`--out=<dir>` 둘 다 된다. `--dialect`와 `--out` 바로 뒤의 토큰은 `-`로 시작해도 그 값이다. 빈 값(`--out=`, `--out ''`)은 값이 없는 것이다. `-`로 시작하는 `<file>`은 `./-x`처럼 준다. 표준 입력은 읽지 않는다.
- **입력**: `<file>`은 UTF-8이어야 한다. 맨 앞의 BOM 하나는 `importDdl`이 뗀다. 모델의 `name`은 `<dir>`의 마지막 폴더 이름(`path.basename(path.resolve(<dir>))`), `id`는 그 슬러그(`slugify`)이고 비면 `model`이다.
- **출력 폴더**: `<dir>`은 없거나 빈 폴더여야 한다(점으로 시작하는 항목 하나도 안 된다). 없으면 만든다. 가져오기에 오류가 있으면 폴더도 만들지 않는다. 쓴 폴더는 `erdmaker validate <dir>`가 종료 0이다.
- **stderr**: 가져오기 문제를 한 줄씩 `<file>:<line>:<column>: <message> [<code>]`, 자리가 없으면 `<file>: <message> [<code>]`. 경고는 메시지 앞에 `warning: `이다. `<file>`은 준 그대로다. 오류가 있으면 끝에 빈 줄과 `<n> error(s)`(경고는 세지 않는다). 줄은 `validate`와 같은 한 줄 규칙을 따른다.
- **stdout**: 쓴 뒤에 두 줄 `Imported: <e> entities, <a> attributes, <r> relationships, <s> subject area(s) into <dir>`와 `Statements: <i> imported, <g> ignored, <u> unsupported, <p> not read`. 오류가 있으면 비어 있다.
- **사용법 줄**: 명령이 없거나 모를 때는 `validate`의 줄과 같다. `import` 뒤가 `ddl`이 아니거나 없을 때, `<file>`이 없거나 둘 이상, `--dialect`나 `--out`이 없거나 둘 이상이거나 값이 없을 때, `--no-subject-areas`가 둘 이상, `-`로 시작하는 다른 인자가 있을 때는 `Usage: erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]`. 모르는 방언 이름은 `Unknown dialect: <이름>. ` 뒤에 그 줄이다.
- **종료 2의 다른 줄**(검사의 차례대로. 쓰다가 실패한 `Cannot write`만 가져온 뒤이고 나머지는 가져오기 전이다): `Not a file: <file>`(없거나 일반 파일이 아님), `Cannot read <file>: <이유>`, `Cannot read <file>: it is not UTF-8 text`, `Not a folder: <dir>`, `Output folder is not empty: <dir>`, `Cannot write <dir>: <이유>`(폴더를 읽지 못했거나 쓰다가 실패. 쓰다가 실패하면 그때까지 쓴 파일이 남을 수 있다). 닫힌 출력과 예기치 못한 오류는 `validate`와 같다.
- 기준 DDL(`packages/core/src/ddl/golden/shop.postgresql.sql`, `--dialect postgresql --out <dir>/shop`)은 종료 0, stderr가 비어 있고 stdout이 `Imported: 10 entities, 35 attributes, 12 relationships, 1 subject area(s) into <dir>/shop`와 `Statements: 68 imported, 0 ignored, 0 unsupported, 0 not read`다(MySQL은 `22 imported`). 파일은 25개이고, 그 폴더를 `export ddl`로 내보내면 기준 DDL과 바이트까지 같다.

| 종료 코드 | 뜻                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 0         | 모델을 썼다(경고와 읽지 못한 문장은 상관없다)                                                                                   |
| 1         | 가져오기 오류가 있어 쓰지 않았다(예: 읽을 수 있는 `CREATE TABLE`이 없음 `[no-tables]`)                                          |
| 2         | 가져오지 못함: 위의 사용법 줄, 모르는 방언, 파일과 출력 폴더의 문제, 쓰기 실패, 닫힌 출력, 예기치 못한 오류. stdout은 비어 있다 |

### `erdmaker-mcp [<dir>] [--auto-apply]`

빌드한 뒤 `node packages/mcp/dist/bin.js [<dir>] [--auto-apply]`로 부른다(`packages/mcp`의 `bin` 이름이 `erdmaker-mcp`다. npm 배포는 아직이다). 사람이 치는 명령이 아니라 MCP 클라이언트(Claude Code 등)가 띄우는 stdio 서버다. 규칙은 `docs/specs/mcp-server.md`의 FR-01과 부록 E.

- **인자**: 어느 순서로든 온다. `<dir>`은 없거나 하나이고 없으면 현재 폴더다. 모델 폴더나 프로젝트 폴더이고 모델은 `validate`와 같이 찾는다. 모델이 없어도 시작하고 도구를 부를 때 `no-model`이다. `-`로 시작하는 `<dir>`은 `./-x`처럼 준다.
- **`--auto-apply`**: 편집 도구가 변경안을 만들지 않고 명령을 바로 실행해 모델 파일을 쓴다(결과에 `applied: true`와 `written`). 기본은 꺼짐이고 그때 편집 도구는 모델 파일을 쓰지 않는다. 켜는 길은 이 인자 하나다(환경 변수나 설정 파일이 없다).
- **stdout**: MCP 프로토콜의 JSON-RPC 줄만 나간다. 서버의 글은 모두 stderr로 간다.
- **stderr**: 시작하면 `erdmaker-mcp: serving <dir의 절대 경로> (auto-apply <on|off>)` 한 줄. 그 뒤에는 호출 안의 예기치 못한 오류(도구 오류 `internal`)마다 `Unexpected error in <도구>: <문구>` 한 줄, 프로세스가 죽을 때 `Unexpected error: <문구>` 한 줄뿐이다. 줄은 `validate`와 같은 한 줄 규칙을 따른다. stderr가 닫혀도 서버는 끝나지 않는다.
- **시작의 실패**(종료 2, stderr에 한 줄, stdout은 비어 있다): `<dir>`이 둘 이상, `--auto-apply`가 둘 이상, `-`로 시작하는 다른 인자(`--`, `--auto-apply=1` 포함), 빈 인자는 `Usage: erdmaker-mcp [<dir>] [--auto-apply]`. 없거나 폴더가 아니면 `Not a folder: <dir>`, 그 밖의 `stat` 실패는 `Cannot read <dir>: <이유>`. 두 줄의 `<dir>`은 준 그대로다.
- **끝**: stdin이 닫히면 종료 0이다. 그때 처리 중인 호출에는 답하지 않는다. 시작한 뒤 잡히지 않은 예외와 거부는 `Unexpected error: <문구>`와 종료 2다. 호출 하나의 실패는 프로세스를 죽이지 않고 그 호출의 도구 오류가 된다.
- **서버 정보**: 이름 `erdmaker`, 버전 `0.0.0`, 능력은 `tools`(`listChanged: false`)뿐이다. `instructions`는 부록 E.3의 영어 한 문단이다.
- **열린 변경안**은 서버 프로세스가 기억한다. 서버를 다시 띄우면 남은 변경안은 `apply_changeset { changeset: <id> }`처럼 ID로 가리킨다(`changeset` 없이 부르면 `changeset-not-found`이고 대기 중인 ID들이 실린다). 버리려면 `<모델 폴더>/.erdmaker/changesets/`의 그 파일을 지운다. `.erdmaker/`는 모델의 일부가 아니라 `validate`·`check-naming`·`export ddl`의 결과가 같다.
- **Claude Code에 등록**(부록 E.1. `<저장소>`와 `<폴더>`는 절대 경로다. `--` 뒤가 서버의 인자이고, 지우기는 `claude mcp remove erdmaker`):

  ```bash
  pnpm build
  claude mcp add erdmaker -- node <저장소>/packages/mcp/dist/bin.js <폴더>
  # 자동 적용을 켤 때
  claude mcp add erdmaker -- node <저장소>/packages/mcp/dist/bin.js <폴더> --auto-apply
  ```

  등록 줄의 꼴은 Claude Code 2.1.333의 `claude mcp add --help`로 확인했다. 등록해 에이전트에게 시켜 보는 것(스펙의 AC-15)은 2026-12-02에 같은 버전으로 해 보았다: `claude mcp add -s project`가 쓴 `.mcp.json`으로 붙였고, 예제의 사본에서 변경안이 생기고 적용 뒤 `erdmaker validate`가 종료 0이었다(`docs/decisions/mcp-server.md`의 D-09).

| 종료 코드 | 뜻                                                                                                                                  |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0         | stdin이 닫혀 끝났다                                                                                                                 |
| 2         | 시작하지 못함(위의 사용법 줄, `Not a folder`, `Cannot read`. stdout은 비어 있다)이나 예기치 못한 오류로 끝남(`Unexpected error: …`) |

## 문서 위치

- 스펙: `docs/specs/`
- 분석: `docs/analysis/`
- 계획: `docs/plans/`
- 올리지 않는 것: `docs/handoff/`, `docs/reference/` (`.gitignore`에 있다)

## 작업 방식

- 기능 하나가 브랜치 하나다. `main`에서 `feature/<이름>`을 만들고 1~2일 안에 스쿼시 병합한다.
- 코어·CLI·MCP 기능의 관문은 단위 테스트다. 화면 기능은 E2E도 통과해야 한다.
- 화면의 조작 대상에는 `data-testid`를 붙이고 명령 API를 `window.__erd`로 노출한다. 캔버스 드래그는 E2E에서 불안정하므로 결과는 명령 API와 파일 내용으로 확인한다.
- 공개 저장소다. 비공개 프로젝트의 이름, 경로, 스키마를 커밋하지 않는다.

## Design System

화면 배치는 3단이다.

| 영역          | 크기                  | 내용                                                                                                                                                                                |
| ------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 상단 바       | 높이 56px             | 모델 선택(프로젝트 안의 모델 전환), 논리명/물리명 전환, 표시 수준, 검색으로 가기, 화면 맞춤, 문제 수, 동기화 표시, 자동 배치, 현재 브랜치(읽기 전용), 기준 버전과 비교, 표기법 전환 |
| 왼쪽 패널     | 너비 300px            | 묶음 → 주제영역 트리, 스키마 필터, 엔터티 목록, 통합 검색, 단어사전 탭, 변경 내역 탭                                                                                                |
| 가운데 캔버스 | 나머지                | 열어 둔 주제영역 탭, 엔터티 상자와 관계선, 미니맵, 범례                                                                                                                             |
| 오른쪽 패널   | 너비 420px, 조절 가능 | 속성 표와 편집 폼, 검증 탭과 경고, AI 대화 탭                                                                                                                                       |

화면 시안(편집기 기본 화면, 단어사전 탭, main과 비교, 다크 테마)을 기준으로 정한 값이다. 시안은 방향을 본 것이고, 구현하며 달라지면 이 절을 고친다.

F09(읽기 전용 뷰어)가 만든 것과 뒤 기능의 몫:

- **상단 바**(F09, 왼쪽부터): 제품 이름, 모델 선택(모델이 하나면 이름만), 폴더 이름과 "다른 폴더 열기", 이름 전환(논리명·물리명), 표시 수준(엔터티·키·속성), 검색으로 가기(`Ctrl+K`, `/`), 화면 맞춤, 문제 수(오류 n·경고 n, 누르면 검증 탭), 동기화 표시(글만: "폴더와 같음", "읽는 중", "주기적으로 확인 중", "폴더에 접근할 수 없음"). 이름 전환과 표시 수준은 열린 탭의 값이다. 자동 배치(F12), 브랜치·비교(F14), 표기법 전환, "파일에 저장됨"(F10)은 그 기능이 더한다. 꺼진 버튼으로 미리 두지 않는다.
- **검색**: 입력란은 왼쪽 패널에 하나다. 상단 바에는 그리로 가는 버튼만 있다.
- **왼쪽 패널**(F09): 위에서부터 스키마 필터(스키마가 있을 때만), 트리(첫 줄 "전체"), 검색 입력란, 엔터티 목록(검색어가 있으면 결과). 패널 안의 탭은 아직 없다(단어사전 탭은 F13, 변경 내역 탭은 F14).
- **오른쪽 패널**(F09): 탭 둘(속성, 검증). 너비는 구분선을 끌거나 화살표 키로 320~720px. 편집 폼은 F10, 경고를 눌러 이동은 F11.
- **캔버스**(F09): 위에 탭 줄, 범례는 왼쪽 아래(접을 수 있다), 미니맵은 오른쪽 아래, 확대·축소 버튼은 오른쪽 위. 바깥 상자는 영역 상자들의 오른쪽에 ID 순으로 한 줄로 선다. 구석의 "React Flow" 표시는 남긴다.
- **알림 띠**: 상단 바 아래에 경고 색으로 쌓이고 띠마다 닫기가 있다(`role="status"`).

### 색

| 용도         | 밝은 테마                                        | 다크 테마                                        |
| ------------ | ------------------------------------------------ | ------------------------------------------------ |
| 바탕(캔버스) | `#f6f8fb`                                        | `#0f141c`                                        |
| 패널, 상자   | `#ffffff`                                        | `#171d27` (엔터티 상자 `#1c2330`)                |
| 테두리       | `#dde3ec` (입력란·버튼 `#c9d2df`)                | `#2e3848` (입력란·버튼 `#3a4658`)                |
| 글자         | `#1c2433`                                        | `#e6eaf1`                                        |
| 보조 글자    | `#5a6577`                                        | `#a9b3c3`                                        |
| 강조         | `#3868e9` (글자와 채운 버튼은 `#2f5bd6`)         | `#7da0ff`                                        |
| 선택 바탕    | `#e9effd`                                        | `#23335c`                                        |
| 경고         | 바탕 `#fff6e0`, 테두리 `#e3c06a`, 글자 `#6b4500` | 바탕 `#33270a`, 테두리 `#8a6a1c`, 글자 `#f3d489` |

- 본문 글자는 바탕과 명암비 4.5:1 이상을 지킨다. 작은 회색 글자도 같다.
- 캔버스 바탕에는 20px 간격의 점 격자를 깐다.

### 글꼴과 크기

- **글꼴**: Pretendard, 없으면 Noto Sans KR. 물리명·타입·파일 경로는 고정폭 글꼴.
- **크기**: 본문 13px, 보조 12px, 엔터티 상자 안 12px(타입 11px, 키 표시 10px), 화면 제목 22px.
- **굵기**: 400, 500, 700 세 가지만 쓴다.

### 구성요소

- **모서리**: 8px. 알약 모양 표시(브랜치)는 999px.
- **버튼과 입력란**: 높이 36~40px. 목록 항목과 탭은 44px 이상.
- **탭**: 선택된 탭은 아래에 강조색 2px 선과 굵은 글자.
- **엔터티 상자**: 너비 196px 기준. 머리 32px, 속성 한 줄 24px(줄이 있으면 PK와 나머지 사이에 구분선 1px). 테두리 2px `#dde3ec`. 선택하면 강조색 테두리와 3px 바깥 고리(`rgba(56, 104, 233, 0.3)`).
- **속성 줄**: 왼쪽에 키 표시(`PK`, `FK`, `PK FK`), 가운데 이름, 오른쪽에 타입. PK는 굵게.
- **관계선**: 식별은 실선, 비식별은 점선, 굵기 2px. 부모 쪽은 짧은 가로 막대, 자식 쪽은 까치발. 기본 표기법은 IE다.
- **다른 주제영역의 엔터티**(바깥 상자): 회색 점선 상자, 196 × 32의 머리만, 이름은 보조 글자색.
- **서브타입 기호**: 슈퍼타입 아래 지름 28px 동그라미. 배타면 X, 완전이면 밑줄 둘, 불완전이면 하나.
- **낮은 배율**: 0.5 아래는 머리의 이름만, 0.3 아래는 글 없는 상자. 선은 실선 하나이고 끝 기호가 없다.
- **저장 표시**: 저장 버튼은 없다. 상단 바에 "파일에 저장됨"만 보인다.
- **브랜치 표시**: 읽기 전용이다. 누르는 버튼처럼 보이지 않게 한다.

### diff 표시

| 종류 | 기호 | 밝은 테마 글자 / 바탕                |
| ---- | ---- | ------------------------------------ |
| 추가 | `+`  | `#17663d` / `#e6f6ec`                |
| 변경 | `~`  | `#6b4500` / `#fff6e0`                |
| 삭제 | `−`  | `#a12a1c` / `#fdecea`, 이름에 취소선 |

- 색만으로 구분하지 않는다. 기호를 항상 함께 쓴다.
- 바뀐 엔터티는 테두리를 3px로 하고 머리에 종류를 적는다.
- 상자 위치만 바뀐 것은 변경으로 세지 않는다.
- 비교 중에는 캔버스가 읽기 전용이고, 상단 바 아래에 변경 요약 띠를 둔다.

### 단어사전 화면

- 가운데를 캔버스 대신 용어 상세로 쓴다. 단어 조합으로 물리명이 만들어지는 과정을 보여 준다.
- 오른쪽 패널은 표준 준수 검사 결과다. 경고는 저장을 막지 않고, 경고마다 바로 고치는 버튼을 둔다.

## Test Environment

- **로그인**: 없다. 계정과 비밀번호가 필요 없다.
- **실행**: 화면은 F09에서 만들었다. 개발 서버:

  ```bash
  pnpm --filter web dev --port 4310
  ```

- **주소**: `http://localhost:4310`(개발 서버. `strictPort`라 포트가 쓰이고 있으면 뜨지 않는다). 빌드한 화면의 미리보기는 `http://localhost:4311`(`pnpm --filter web preview`. Playwright가 쓰는 포트다). 폴더 접근 기능은 `localhost`와 HTTPS에서만 동작한다.
- **모델 여는 법**: 폴더 선택 창은 자동화로 누를 수 없다. E2E는 첫 화면의 "예제 모델 열기"(`data-testid="open-example"`)로 들어간다. 예제가 브라우저 내부 저장소(OPFS)에 복사되고, 실제 폴더와 같은 어댑터를 거친다. 결과는 `data-testid`와 `window.__erd`(`state()`, `view()`, `whenIdle()` 등)로 확인한다. 큰 모델은 시험이 OPFS에 쓴 뒤 `window.__erd.openOpfsFolder(name)`로 연다.
- **시험 모델**: `format/v0/examples/shop` (엔터티 10개, 관계 11개, 서브타입 1개, 주제영역 3개(`catalog`, `party`, `sales`), 배치 2개(`party`는 배치가 없어 격자)). 저장소의 원본은 고치지 않는다.
- **브라우저**: 사람의 흐름은 `agent-browser`(개발 서버 4310), 자동 시험은 Playwright의 Chromium(미리보기 4311)이다. `agent-browser`에 필요한 `libasound2t64`는 이 개발 컴퓨터에 설치했다(백로그 P3 풀림). 새 컴퓨터에서 Chrome이 `libasound.so.2`가 없어 뜨지 않으면 `sudo apt install libasound2t64`를 한다.

포트 4310·4311과 `open-example`은 F09 스펙(부록 D, G)에서 확정했다. 바뀌면 이 절을 고친다.
