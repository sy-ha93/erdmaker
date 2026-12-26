# erdmaker

웹 기반 오픈소스 ERD 모델러다. 논리/물리 모델, 표준 단어사전, MCP를 다루며 모델은 Git 저장소 안의 텍스트 파일로 저장한다. 라이선스는 Apache-2.0이다.

## 먼저 읽을 문서

- `docs/planning.md`: 요구사항, 구조, 로드맵, 확정된 결정
- `docs/stage1-backlog.md`: 1단계 기능 16개(F01~F16)의 범위, 수용 기준, 의존 관계
- `docs/format-v0.md`: 모델 파일 형식과 검증 규칙
- `docs/README.md`: 문서 목록(설계, 매뉴얼). `docs/status.md`: 단계마다 사용자가 알아야 할 것과 확인할 것. 단계를 끝낼 때 고친다

## 지금 상태

모노레포 골격(pnpm 워크스페이스, 패키지 `core`·`cli`·`mcp`·`web`, CI `.github/workflows/ci.yml`)과 모델 파일 형식 초안(`format/v0/`)이 있다. F16(`export-image-viewer`)까지 1단계의 기능이 모두 들어왔다(F10은 구현과 자동 검증, 정식판 Chrome의 사람 확인 H1~H5까지 끝났다. 선택인 H6(화면 읽기 프로그램)은 하지 않았다).

- `core`: 형식 v0 모델 폴더를 메모리 모델로 읽고(`loadModel`) 다시 쓴다(`serializeModel`, `writeModel`). 스키마 검사와 파일 간 규칙(R01~R12), 프로젝트에서 모델 찾기(`findModels`, `validateProject`, P01·P02)를 한다. 파일 접근은 어댑터(`FileSystemAdapter`)로만 한다. 기본 진입점은 브라우저와 Node 양쪽에서 돌고, Node용 어댑터는 `@erdmaker/core/node`에 있다. 스키마는 `src/generated/schemas.ts`에 내장한다(생성물이다. 스키마를 고치면 `pnpm --filter @erdmaker/core generate:schemas`).
- `cli`: `erdmaker validate <dir>`, `erdmaker check-naming <dir>`, `erdmaker export ddl <dir> --dialect <mysql|postgresql>`, `erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]`, `erdmaker diff <a> [<b>]`와 F15의 `export docs|template|dbml|mermaid`, `import dbml`(아래 "명령"). 여러 명령이 쓰는 것은 `src/common.ts`, F15의 명령은 `src/documents.ts`에 있다.
- `mcp`(F08): stdio MCP 서버와 실행 파일 `erdmaker-mcp`(아래 "명령"). 코어의 공개 함수만 부르는 얇은 층이고 코어는 고치지 않았다. 도구 29개: 읽기 다섯(`list_entities`, `get_entity`, `search_model`, `get_subject_area`, `lookup_term`), 편집 스물(`create_entity`, `add_attribute`, `create_relationship`, `rename`과 2026-12-23에 더한 `update_entity`·`update_attribute`·`update_relationship`, `create_key`·`update_key`, `create_subject_area`·`update_subject_area`, `create_subtype`·`update_subtype`, `create_word`·`update_word`, `create_term`·`update_term`, `create_domain`·`update_domain`, 그리고 무엇이든 지우는 `delete_object`. 부록 A.5)과 `apply_changeset`, 검증 둘(`validate_model`, `check_naming`), 생성 하나(`generate_ddl`). 편집 도구는 모델 파일을 쓰지 않고 코어 명령을 **변경안** `<모델 폴더>/.erdmaker/changesets/<id>.json`에 쌓는다(한 서버에서 이어진 편집은 같은 변경안에. 처음 쓸 때 `.erdmaker/.gitignore`(`*`)를 없으면 만든다). 받을지는 "쌓인 명령 + 새 명령"을 `batch` 하나로 실행해 정하고, 만든 ID를 명령에 적어 두며 이주로 생긴 속성과 코어가 만든 키는 봉투의 `generated`·`generatedKeys`에, 명령이 속성 목록을 통째로 바꾸는 키의 그때 속성은 `expectedKeys`에 적는다. `apply_changeset`이 지금 파일에 그 `batch`를 다시 실행해 `writeChanges`로 쓰고 변경안 파일을 지운다(맞지 않으면 코어의 거부나 `changeset-stale`이고 파일이 남는다). `--auto-apply`면 변경안 없이 바로 쓴다. 읽기·검증·생성 도구는 파일 그대로를 보고 `changeset`을 주면 그 변경안을 얹은 보기를 본다. 호출마다 모델을 다시 읽고 호출은 하나씩 처리한다. 모델이 여럿이면 `model`(연 폴더 기준의 모델 폴더 경로)로 고른다. 실패는 모두 `isError` 결과이고 `structuredContent.error`에 `code`(코어의 `RejectionCode`와 서버의 `invalid-input`, `model-*`, `changeset-*`, `export-failed`, `io` 등), `message`, `issues`(코어의 `Issue` 그대로)가 있다. 목록은 `limit`·`cursor`로, DDL은 줄로(`startLine`, `maxLines`) 나눈다. 공개 이름은 `createServer({ fs, autoApply?, now?, random? })` 하나이고 메서드 `newMcpServer()`가 도구를 등록한 `McpServer`를 만든다. 변경안을 읽고 쓰고 다시 실행하는 모듈 `packages/mcp/src/changeset/`은 `@erdmaker/core`만 가져온다(F14가 브라우저에서 같은 형식을 쓸 때 코어로 옮길 수 있게. `boundary.test.ts`가 지킨다). 규칙은 `docs/specs/mcp-server.md`와 부록, 결정은 `docs/decisions/mcp-server.md`.
- `web`(F09·F10): 모델 폴더를 열어 보고 고치는 PWA다. F09가 읽기 전용 뷰어를, F10이 엔터티·속성 편집과 저장을 만들었다. React 19, `@xyflow/react` 13, zustand 5, Vite 8이고 코어의 공개 이름만 부른다(`findModels`·`loadModel`·`validateModel`·`resolveType`, F10의 `listReservedFiles`·`createEditor`·`writeChanges`·`slugify`·`FileNotFoundError`). 폴더는 `src/fs/`(브라우저 어댑터 `createHandleFileSystem`, 폴더 열기와 기억(IndexedDB `erdmaker`의 `kv`), 감시, 폴더의 생사 `probeRoot`, 쓰기 권한 `permission.ts`), `src/state/`(저장소 하나, 컨트롤러, 주소, 기억, 세대, F10의 편집 세션 `edit.ts`·저장 줄 `save.ts`·디스크 글 기록 `disk-record.ts`), `src/view/`(순수 함수: 트리, 필터, 검색, 캔버스의 노드와 선, 격자, 선의 길, F10의 편집 명령 만들기 `edit-commands`·`new-entity`·`type-text`), `src/ui/`(구성요소. 대화상자는 `dialogs/`), `src/debug.ts`(`window.__erd`), `public/`(매니페스트, 아이콘, `sw.js` 틀), `build/`(예제 묶기, 서비스 워커의 목록과 버전), `e2e/`(Playwright)다. 파일 API의 이름(`showDirectoryPicker`, `FileSystemObserver`, `indexedDB` 등 열하나)은 `src/fs/` 밖에 없고, `createEditor`는 `src/state/edit.ts`, `writeChanges`는 `src/state/save.ts`에서만 부른다(`src/boundary.test.ts`가 지킨다).
  - **여는 길**은 넷이다: "폴더 열기"(읽기 권한), 창에 폴더 끌어놓기, "예제 모델 열기", 기억한 폴더 다시 열기(권한이 `prompt`면 시작 화면의 "다시 열기" 버튼 하나). 예제는 빌드가 `format/v0/examples/shop`을 `example-shop.json` 하나로 묶은 것이고, 누를 때마다 OPFS의 `example-shop/`에 새로 써서 같은 어댑터로 연다. 프로젝트 폴더면 모델을 찾아 상단 바에서 전환한다(다른 모델은 고를 때 읽는다).
  - **감시**: `FileSystemObserver`의 기록은 신호다. `.git`·`.erdmaker`·`node_modules` 아래와 `.crswap`만 거르고, 300 ms 모아(가장 길게 2초) 지금 모델을 통째로 다시 읽는다. 결과가 전과 같으면 아무것도 바꾸지 않는다. 감시가 없거나 실패하면 3초마다 훑는다. 밖에서 쓴 것은 감시면 3초, 훑기면 8초 안에 보인다. 겹친 비동기 일은 폴더·모델 세대로 마지막에 고른 것만 남긴다.
  - **주소**: `#/m/<모델>[/all | /area/<id>][/table/<id>]`. `<모델>`은 모델 폴더 경로를 `encodeURIComponent`한 것이고 연 폴더 자신은 `.`이다(예: `#/m/./area/sales/table/order`). `history.replaceState`로 고친다. `table`이 있으면 그 엔터티를 드러낸다(그 엔터티를 가진 탭을 열고, 가려졌으면 이름 설정과 필터를 바꾸고, 배율 1로 가운데에 둔다).
  - **캔버스**: 상자는 React Flow의 노드(보이는 것만 그린다)이고, 관계선은 React Flow 엣지가 아니라 뷰포트 안의 우리 SVG 층 하나(`data-testid="relationships"`)다. 비식별 점선은 선분마다 `<path>` 하나, 배율 0.5 아래는 머리만, 0.3 아래는 글 없는 상자다. 배치가 없는 엔터티는 격자(ID 순, `ceil(sqrt(n))`열, 열 간격 340)로 화면에서만 놓는다. 그 탭에서 상자를 끌거나 엔터티를 만들면 격자 엔터티의 지금 자리도 같은 명령으로 배치 파일에 적는다(F10 결정 6. 그 뒤로 그 탭에 격자 엔터티가 없다). 격자는 필터와 이름 설정으로 움직이지 않는다. 바깥 상자(영역 밖에서 이어진 엔터티)는 영역의 오른쪽에 한 줄로 선다. 끄는 동안에는 옮긴 자리를 `buildView`의 `moved`로 주어 선·바깥 상자·서브타입 기호를 놓았을 때와 같게 그리고(바뀌지 않은 노드와 선은 같은 객체를 둔다), 고른 엔터티와 이어지지 않은 것은 흐리게 그린다(`src/view/focus.ts`).
  - **편집**(F10): 오른쪽 패널의 속성 표 칸(PK 체크, 이름, 타입, NOT NULL), 엔터티 폼과 속성 폼, 속성 더하기·지우기·순서(버튼과 `Alt+↑`·`Alt+↓`), 탭 줄 오른쪽 끝의 "엔터티 추가"(새 엔터티 폼. ID를 제안하고 `batch`(`entity.create` + `layout.placeNodes`) 하나로 만든다), 지우기 대화상자("이 주제영역에서 빼기"·"모델에서 지우기"), 상자 끌기(4px 넘게 움직여야 시작한다. 놓으면 `layout.placeNodes` 하나), 표시 설정(이름과 표시 수준은 이 브라우저에만 기억하고(IndexedDB `state`의 `display`) 명령을 내지 않는다. 범례의 "기본으로 저장"(`save-display`)만 `layout.update`로 배치 파일에 쓴다. `docs/specs/view-settings.md`). 칸·필드는 Enter나 초점을 잃을 때 명령 하나를 내고 `Escape`는 버린다. 이주된 속성은 타입·PK·범위를 고치지 못하고, 이름은 출처가 관계 하나일 때, NOT NULL은 그 관계가 비식별일 때만 고친다(F11 `attributeEdits`). 코어가 거부하면 토스트 하나(`고치지 못했습니다: <이유>`, 6초. 코어의 영어 문구는 `src/view/refusal-text.ts`의 `refusalText`가 한국어로 옮기고, 규칙에 없으면 그대로 낸다. 코어의 거부 문구를 더하거나 고치면 거기도 고친다. `__erd.execute`의 결과는 영어 그대로다. 검증 탭과 내보내기·가져오기의 문제는 `src/view/issue-text.ts`가 옮기고, 코어에 문제의 `code`를 더하면 거기에도 더해야 빌드된다)이고, 빈 논리명·읽지 못한 타입·틀린 ID는 명령 없이 칸 아래 글이다. 실행 취소·다시 실행은 `Ctrl+Z`·`Ctrl+Shift+Z`·`Ctrl+Y`(macOS는 `Cmd`)와 상단 바 버튼이고 한 모델을 보는 동안 코어의 100칸이다.
  - **검수에서 더한 편집**(2026-12-25, `docs/specs/user-review.md`): 타입 칸은 SQL 타입도 읽고(`src/view/type-text.ts`가 코어의 `importDdl`로 푼다), 타입이나 도메인이 바뀌면 옛 `physical.types`를 같은 명령에서 지우고 토스트로 알린다(남기면 DDL이 옛 타입을 쓴다. MCP의 `update_attribute`·`update_domain`도 같다). 속성 폼에 DBMS 타입·기본값·허용값, 속성 탭에 키와 인덱스(`right/KeyList.tsx`), 트리 위에 주제영역 관리(`dialogs/Areas.tsx`), 시작 화면에 새 모델 만들기(`dialogs/NewModel.tsx`, 상태 `ddl: 'new'`. 쓰기는 `src/state/create.ts`)가 있다.
  - **관계**(F11): 고른 상자 옆 손잡이(`src/ui/canvas/Connector.tsx`)를 다른 상자에 끌어 놓으면 고른 쪽을 부모로 비식별 관계를 만들고(`src/ui/relate.ts`), 롤네임이 필요하면 먼저 대화상자(`dialogs/Rolenames.tsx`)로 묻는다. 선은 좌표로 고른다(`src/view/hit.ts`. 투명 경로를 두지 않는다). 고른 관계는 상태의 `relationship`이고 고른 엔터티와 함께 있지 않으며, 속성 탭이 관계 폼(`right/RelationshipForm.tsx`)이 된다. 명령은 `src/view/relationship-edit.ts`가 만든다. 검증 문제의 대상과 캔버스의 `!` 표시는 `src/view/issue-target.ts`다. 규칙은 `docs/specs/canvas-edit-relationship.md`, 결정은 `docs/decisions/canvas-edit-relationship.md`.
  - **자동 배치**(F12): 탭 줄의 "자동 배치"(`src/ui/AutoLayout.tsx`)가 `src/layout/`의 작업 스레드에서 자리를 구해 `layout.placeNodes`(`resetEdges: true`) 하나로 적용한다. 이어진 것을 20개까지 묶어(`cluster.ts`) 묶음마다 ELK로 놓고 붙인다(`pack.ts`). `elkjs`는 `src/layout/`에서만 쓰고 파일을 고치지 않는다(EPL-2.0). 화살표 키는 초점이 있는 상자를 20px(Shift 100px) 옮긴다. 규칙은 `docs/specs/canvas-layout.md`, 결정은 `docs/decisions/canvas-layout.md`.
  - **DDL**(`ddl-screen`): 상단 바의 "내보내기"와 시작 화면의 "DDL·DBML에서 만들기"(둘 다 `open-ddl`)가 대화상자 하나(`src/ui/dialogs/Ddl.tsx`, 상태 `ddl`)를 연다. F15·F16이 형식(DBML, Mermaid, 엑셀, 그림, HTML 뷰어)을 더했다(`src/view/ddl.ts`). 내보내기는 `exportDdl`의 글 그대로다. 가져오기는 고른 빈 폴더에 `writeModel`로 쓰고(`src/state/create.ts`에서만) 그 폴더를 연다. 규칙과 결정은 `docs/specs/ddl-screen.md`.
  - **그림과 HTML 뷰어**(F16): 같은 대화상자의 형식 둘이다. `src/export/svg.ts`의 `viewSvg`가 `buildView`의 결과를 SVG 글로 쓰고(DOM을 읽지 않는다. 캔버스의 모양을 바꾸면 여기도 바꾼다), PNG는 `canvas`, PDF는 숨은 `iframe`의 인쇄다. 뷰어는 `src/viewer/main.ts`(React 없음, `src/view/`를 함께 쓴다)를 `build/viewer.ts`가 `viewer.js`로 묶고 `viewerPage`가 모델과 함께 HTML 하나에 넣는다. 규칙과 결정은 `docs/specs/export-image-viewer.md`.
  - **단어사전**(F13): 왼쪽 패널의 "단어사전" 탭(상태 `leftTab`, `dictionary`)과 가운데를 덮는 항목 상세(`src/ui/dictionary/`), 검증 탭과 속성 폼의 준수 검사(`src/ui/right/NamingCheck.tsx`). 논리명을 적으면 `src/view/naming.ts`의 `withNaming`이 용어·물리명·도메인을 같은 명령에 채운다(물리명은 비었을 때만, 도메인은 비었거나 사전에서 온 것만. 답이 하나일 때만). 명령 만들기는 `src/view/dictionary.ts`다. 규칙과 결정은 `docs/specs/dictionary-ui.md`.
  - **멈춘 병합**(2026-12-26): `fs/git.ts`의 `readStoppedMerge`가 멈춘 병합과 세 버전을 읽고(공통 조상은 자체 구현), 코어의 `readMergeVersions`(`src/merge/folder.ts`. `erdmaker merge`와 같은 코드)가 합쳐 쓸 파일을 정한다. 상태는 `stoppedMerge`·`merging`, 처리는 `src/state/stopped-merge.ts`와 컨트롤러의 `writeMerge`(편집 명령을 거치지 않고 파일을 쓰는 예외), 화면은 `dialogs/StoppedMerge.tsx`, 글은 `src/view/stopped-merge.ts`. 규칙과 결정은 `docs/specs/merge-screen.md`.
  - **비교와 변경안**(F14): 왼쪽 패널의 "변경 내역" 탭(`src/ui/changes/`)과 알림 띠 자리의 요약 띠. 상태는 `compare`(버전이나 변경안), `versions`, `changesets`이고, 비교 중에는 편집할 수 없다(`editing`의 `open()`과 `canEdit`). 캔버스는 `loaded.model`이 아니라 `shownModel(state)`(`src/view/compare.ts`. 삭제된 것을 더한 모델)를 그린다. Git은 `src/fs/git.ts`가 읽기만 하고 `isomorphic-git`은 거기서만, `buffer/`는 `src/fs/buffer.ts`에서만 쓴다. 변경안 파일은 `@erdmaker/mcp/changeset`으로 다루고 3초마다 본다(감시가 `.erdmaker`를 거른다). 받기는 `batch` 하나이고 모델이 쓰인 뒤 파일을 지운다. 규칙과 결정은 `docs/specs/changeset-review.md`.
  - **저장**(F10): 편집마다 바뀐 파일만 곧바로 쓴다(`writeChanges`, 한 줄로 하나씩. 편집은 쓰기를 기다리지 않는다). 쓰기 전에 손댄 파일을 읽어 디스크 글 기록(경로마다 마지막으로 읽거나 쓴 글)과 견주고, 다르면 쓰지 않고 충돌 대화상자("밖의 것 받기"·"내 편집으로 덮어쓰기")다. 쓰기가 아무것도 바꾸지 못했으면 `save-failed` 띠와 "다시 시도", 일부 바꿨으면 `save-partial` 띠와 다시 읽기다. 저장 상태는 상단 바의 동기화 표시가 겸한다("저장 중", "파일에 저장됨", "저장하지 못함", "밖에서 바뀐 파일과 겹침"). 저장하지 않은 편집을 두고 다른 모델·폴더로 가면 저장 줄을 기다린 뒤 `dialog-unsaved`로 묻는다(세대를 올리는 길은 모두 `beforeLeave()`를 거친다).
  - **권한과 밖의 변경**(F10): 열 때는 읽기 권한이고, 첫 편집 동작의 사용자 동작 안에서 `requestPermission({ mode: 'readwrite' })`를 청해 받은 뒤에 실행한다. 받지 못하면 적은 글이 칸에 남고 `permission` 띠다(권한은 `denied`로 굳히지 않는다). OPFS(예제)는 언제나 쓸 수 있고, `denied`면 편집할 수 없다. 다시 읽은 글이 디스크 글 기록과 다르면 밖의 변경이라 편집기를 새로 만들고 실행 취소 기록을 비운다(비울 것이 있었으면 `external-change` 띠). 제가 쓴 것은 밖의 변경이 아니다. 저장하지 않은 편집이 있는 동안은 다시 읽기를 미룬다.
  - **`window.__erd`**: `state()`, `model()`, `issues()`, `view()`, `whenIdle()`, `openOpfsFolder(name)`와 F10의 `execute(command)`·`undo()`·`redo()`(화면의 편집과 같은 길: 편집할 수 있는지, 권한, 기록, 저장. 상태가 바뀐 뒤 풀리고 쓰기는 기다리지 않는다), `commands()`(그 폴더의 명령 기록. 실행·실행 취소·다시 실행·편집기 갈기(`reset`)를 1,000줄까지, 얼린 사본). `state().edit`는 `permission`·`save`·`pending`·`canUndo`·`canRedo`이고, `whenIdle()`은 쓰기도 기다린다(저장이 멈춰 사용자를 기다리면 기다리지 않는다). 모든 빌드에 있다. 성능 표시는 `performance.mark`의 `erd:model-loaded`(모델을 상태에 적은 때)와 `erd:canvas-ready`(그 뒤 캔버스가 준비된 때)다.
  - **PWA**: 서비스 워커는 손으로 쓴 `public/sw.js`이고 운영 빌드에서만 등록한다. 빌드가 미리 캐시할 목록(`sw.js` 말고 산출물 전부, `index.html`은 `./`)과 버전(목록의 경로와 바이트의 SHA-256 앞 16자)을 넣는다. 파일이 한 바이트만 달라도 새 워커가 새 캐시 `erdmaker-<버전>`으로 갈아탄다. 매니페스트에는 `id`가 없다(릴리스 R에서 정한다). 코드 나누기를 하지 않는다.
  - 규칙은 `docs/specs/web-viewer.md`와 부록, 결정은 `docs/decisions/web-viewer.md`(잰 값 포함). F10의 편집은 `docs/specs/canvas-edit-entity.md`와 부록, 결정은 `docs/decisions/canvas-edit-entity.md`(잰 값과 남은 사람 확인 포함).
  - **검수 둘째 묶음**(2026-12-25, `docs/specs/user-review.md` FR-08~12): 관계선은 `src/view/avoid.ts`가 상자를 피해 돌린다(탭의 상자가 `AVOID_LIMIT` 150개를 넘으면 곧게. 끄는 동안 프레임마다 다시 돌기 때문이다). 물리명 보기의 타입은 코어의 `ddlTypes`다. DDL 내보내기의 오류는 검증 탭의 `ddl-errors`에도 있고, 문제에서 자리로 가는 길은 `src/ui/go-to-issue.ts` 하나다. DDL은 논리명이 물리명과 같으면 주석을 쓰지 않는다.
- **AI 대화**(`ai-chat`): 오른쪽 패널의 "AI" 탭. 브라우저가 사용자의 키로 Claude API(`@anthropic-ai/sdk`, 기본 `claude-opus-5-6`)나 OpenAI 호환 서버(Ollama, LM Studio, 게이트웨이)를 바로 부른다. 코드는 `packages/web/src/chat/`(`llm.ts` 제공자의 꼴, `claude.ts`, `compatible.ts`, `chat.ts` 대화와 제안의 저장소, `workspace.ts` 메모리 사본, `settings.ts`, `prompt.ts`)와 `src/ui/right/ChatTab.tsx`·`ChatSettings.tsx`다. 도구는 `@erdmaker/mcp/toolbox`(브라우저에서 도는 도구 상자. MCP 도구 29개에서 `apply_changeset`을 뺀 28개, 처리기는 서버와 같은 `packages/mcp/src/calls.ts`)이고 화면의 모델을 옮긴 메모리 사본에서 돈다. 편집은 제안 하나에 쌓이고 사람이 "적용"을 눌러야 `batch` 하나로 `execute`에 들어간다(실행 취소 한 번). 설정은 IndexedDB `kv`의 `chat`이고 키는 저장을 켰을 때만 적는다. `createMemoryFileSystem`은 `chat/workspace.ts`, `@anthropic-ai/sdk`는 `chat/claude.ts`에서만 쓴다(`boundary.test.ts`). 시험의 가짜 모델 서버는 `src/testing/llm.ts`다. 규칙은 `docs/specs/ai-chat.md`, 결정은 `docs/decisions/ai-chat.md`.
- `core`의 명령 API: `createEditor`가 돌려주는 편집기의 `execute`·`undo`·`redo`가 모델을 고치는 유일한 길이다. 명령은 평범한 JSON이고 종류마다 스키마가 있다(`commandSchemas`). 저장은 `writeChanges`(바뀐 파일만 쓰고 지운다), 새 파일 자리를 피하려면 `listReservedFiles`. 명령은 37종이다: 엔터티·속성·키·주제영역 명령과 `batch`의 17종(F03), 관계·서브타입 9종(`relationship.create`·`update`·`delete`, `subtype.create`·`update`·`delete`·`addMember`·`updateMember`·`removeMember`. F04), 사전 9종(`word.create`·`update`·`delete`, `term.create`·`update`·`delete`, `domain.create`·`update`·`delete`. F05), 그리고 배치 2종(`layout.placeNodes`·`layout.update`. F10). 배치 명령은 `subjectArea`(없으면 모델 전체)로 배치를 가리키고, 그 배치가 없으면 만든다(새 파일은 `layouts/<영역 ID>.json`, 전체는 `layouts/_model.json`이고 자리가 차 있으면 `_2`, `_3`…). `layout.placeNodes`는 노드의 `x`·`y`만 바꾸고 `width`·`height`·`color`를 둔다(`resetEdges: true`면 그 배치의 `edges`를 없앤다. F12). `layout.update`는 `display`의 `level`·`names`를 바꾼다. `listReservedFiles`는 다섯 폴더(`entities`, `subject-areas`, `relationships`, `subtypes`, `layouts`)를 나열한다. 규칙은 `docs/specs/canvas-edit-entity.md`의 FR-01·FR-02와 부록 A·B. 관계를 만들면 부모 키가 자식으로 이주하고(`migratedFrom`), 부모 키가 바뀌면 자식과 손자까지 한 실행 안에서 따라 바뀐다. 롤네임이 필요한지는 실행 전에 순수 함수 `rolenameNeeds`로 물을 수 있다. 규칙은 `docs/specs/core-relationships.md`. 사전 명령은 사전 항목 하나만 바꾸고 엔터티 파일에 옮겨 적지 않으며, `writeChanges`가 사전 파일(모델 폴더 밖의 공용 사전 포함)도 쓴다(규칙은 `docs/specs/core-dictionary.md`).
- `core`의 사전 조회: 순수 함수 `decomposeTerm`(이름을 사전 단어로 분해한 후보를 정해진 순서로 50개까지. 코어가 하나를 고르지 않는다), `namingFor`(이름의 기준: 적은 용어, 같은 이름의 용어, 분해), `resolveType`(속성의 `physical.types`, 도메인의 `physicalTypes`, 없으면 논리 타입을 `logical`로), `checkNaming`(속성마다 준수·위반·판정 불가와 준수율). `checkNamingProject`는 프로젝트의 모델마다 `validateProject`의 결과에 `checkNaming`을 더한다. 준수 검사는 검증기(`validateModel`)와 따로다. 규칙은 `docs/specs/core-dictionary.md`.
- `core`의 모델 비교(F14): 순수 함수 `diffModels(전, 후)`가 ID로 짝지어 엔터티(속성·키는 그 아래)·관계·서브타입·주제영역·사전·`model.yaml`의 추가·삭제·변경(`items`)과 수(`counts`)를 낸다. 배치는 견주지 않는다. `diffProjects`는 어댑터의 폴더 둘을 모델 `id`로 짝지어 비교하고, 읽지 못한 파일이 있으면 비교하지 않는다. 규칙은 `docs/specs/model-diff.md`.
- `core`의 DDL 내보내기(F06): 순수 함수 `exportDdl(모델, 방언)`이 물리 모델(범위가 `logical`인 것을 뺀다)에서 DDL 글 하나(`text`), 문제(`DdlIssue`, 26개 `code`), 만든 것의 수(`counts`)를 낸다. 검증 오류가 있는 모델과 내보내기 오류가 하나라도 있으면 `text`는 `''`이다. 같은 모델이면 바이트까지 같은 글이다. 내장 방언은 `ddlDialects.mysql`·`ddlDialects.postgresql`(얼려 있다)이고, 방언은 인터페이스 `DdlDialect`라 코어를 고치지 않고 세 번째 방언을 만들어 넘길 수 있다(`cli`의 `third-dialect.test.ts`). `exportDdlProject`는 프로젝트의 모델마다 `validateProject`의 결과에 `ddl`을 더한다(오류 없는 모델에만). 예제의 기대 글은 `packages/core/src/ddl/golden/shop.{postgresql,mysql}.sql`이다. 사전 색인에 도메인의 출처 맵 `domainSources`가 더해졌다. 규칙은 `docs/specs/ddl-export.md`와 부록.
- `core`의 DDL 가져오기(F07): 순수 함수 `importDdl(글, 방언, { modelId, modelName, subjectAreas })`가 MySQL·PostgreSQL DDL 글에서 새 모델(`model`), 문제(`DdlImportIssue`, 22개 `code`, 자리는 입력 글의 줄과 칸), 수(`counts`. 문장의 네 수와 만든 것의 수)를 낸다. 파서는 코어 안에 손으로 짠 것이다(`packages/core/src/ddl-import/`. 의존성 없음). 테이블·컬럼·주석(논리명)·PK·UNIQUE·인덱스·FK(관계와 `migratedFrom`)를 읽고, 읽지 못한 문장은 버리지 않고 자리와 함께 경고한다. 스키마는 `schemas`가 되고, 주제영역 초안(스키마와 이름 접두로 묶음)과 격자 배치를 만든다(`subjectAreas: false`면 끈다). 오류가 하나라도 있으면 `model`이 없고, 낸 모델은 언제나 `validateModel`을 통과한다. 쓰기는 있는 `writeModel`이다. 가져오기와 `exportDdl`에 오류가 없으면 내보낸 글을 다시 가져온 것이 같은 모델이고(왕복), 기준 DDL(`ddl/golden/`)을 가져와 내보내면 바이트까지 같다. 던지는 것은 인자가 틀린 `TypeError`뿐이다. 공개 이름에 F03의 `slugify`가 더해졌다(CLI가 `modelId`를 만든다). 공개용 대체 스키마(363 테이블)의 생성기는 `packages/core/src/testing/ddl-import/synthetic.ts`, 덤프 표본은 `packages/core/src/ddl-import/fixtures/`. 규칙은 `docs/specs/ddl-import.md`와 부록.
- `core`의 DB 합치기(2026-12-26): 순수 함수 `planDdlMerge(모델, 가져온 모델, 방언, { renames })`가 물리 구조의 다른 것(`items`. 함께 받을 `needs`와 `suggested`)과 이름이 바뀐 후보(`candidates`)를 내고, `ddlMergeCommand`가 고른 것을 `batch` 하나로 만든다(`src/ddl-merge/`). 있는 컬럼을 외래 키로 쓰는 `relationship.create`의 `adopt`와 컬럼을 남기는 `relationship.delete`의 `keepAttributes`가 더해졌다. 화면은 `web`의 `dialogs/Merge.tsx`와 `src/view/merge.ts`다. 규칙과 결정은 `docs/specs/ddl-merge.md`.
- `core`의 `ALTER` 초안(2026-12-26): 순수 함수 `ddlAlter(전, 후, 방언)`이 두 모델 사이의 SQL 글과 주의(`warnings`)를 낸다(`src/ddl-alter/`. DBMS마다의 문장은 `words.ts`). 테이블·컬럼의 `DROP`은 주석이다. 주의의 `code`를 더하면 `web`의 `src/view/alter.ts`에도 더한다. 화면은 비교 띠의 `dialogs/Alter.tsx`, 실제 DB 시험은 `testing/ddl-alter/alter.dbtest.ts`다. 규칙과 결정은 `docs/specs/ddl-alter.md`.
- **사전의 엑셀·CSV 주고받기**(2026-12-26): 코어의 `readWorkbook`(`src/docs/workbook.ts`)이 `.xlsx`를 글로 읽고, `web`의 `src/view/dictionary-import.ts`가 열을 잡아 `batch` 하나로 만든다. 화면은 `dialogs/Dictionary.tsx`(상태 `ddl: 'dictionary'`). `batch`의 한도는 20,000개다(`MAX_BATCH`). 명령 하나의 값은 400,000개까지다(`command/copy.ts`). 받는 엑셀은 `exportDocs`의 `readBack: true`라 식(`=`), 헷갈리는 글(따옴표)에 표시가 있다. 규칙과 결정은 `docs/specs/dictionary-import.md`.
- `core`의 3-way 병합(2026-12-26): 순수 함수 `mergeModels(공통 조상, 내 것, 상대 것, { take, prefer })`가 합친 모델과 충돌(`conflicts`. 열쇠 `entity:order/attribute:qty/type`)을 낸다(`src/merge/`). 충돌은 정할 때까지 내 것이다. 배치는 묻지 않는다. 한쪽이 지운 것을 다른 쪽이 새로 쓰면 `used` 충돌이다. 이주된 속성은 합친 부모를 F04의 규칙으로 따라간다(`follow.ts`). 규칙과 결정은 `docs/specs/model-merge.md`.
- `core`의 산출물(F15): `exportDocs(모델, { template, dialect, date })`가 `{{목록.이름}}`이 든 `.xlsx` 서식을 채운다(`src/docs/`. 압축은 `fflate`, 기본 서식은 `docsTemplate()`이 코드로 만든다). `exportDbml`은 `exportDdl`과 같은 중간 꼴(`exportPhysical`)을 쓰고, `importDbml`은 DBML을 DDL 글로 바꿔(`src/dbml/lower.ts`) `importDdl`에 넣은 뒤 문제의 자리를 DBML로 되돌린다. 왕복한 모델의 `exportDdl`은 바이트까지 같다. `exportMermaid`는 논리명이나 물리명으로 그린다. 규칙과 결정은 `docs/specs/export-docs.md`.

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
| 자동 배치   | elkjs `^0.12.2`(F12. 작업 스레드. 배치 없는 엔터티는 격자로 놓는다)                                              |
| 실행 방식   | PWA(손으로 쓴 서비스 워커). 폴더 접근은 File System Access API, 변경 감지는 FileSystemObserver(없으면 3초 훑기)  |
| Git 읽기    | 화면은 isomorphic-git, CLI는 시스템의 `git`                                                                      |
| SQL 파서    | 코어 안의 자체 파서(의존성 없음. `docs/specs/ddl-import.md`의 결정 1)                                            |
| 엑셀        | 코어 안의 서식 엔진과 `fflate` `^0.8.4`(MIT. 압축만)                                                             |
| MCP         | 공식 TypeScript SDK v2 `@modelcontextprotocol/server` 2.4.0(Apache-2.0), stdio. 입력 검사는 Ajv(코어와 같은 8.x) |
| 테스트·린트 | Vitest(구성요소는 happy-dom과 Testing Library), Playwright 1.65(Chromium), ESLint, Prettier                      |

코어는 브라우저와 Node 양쪽에서 돈다. 파일 접근은 어댑터로 분리한다.

## 명령

다음 명령이 모두 된다(`build`, `test`, `lint`, `format`은 F01에서 생겼다).

```bash
corepack enable pnpm     # 한 번만. package.json의 packageManager에 적힌 pnpm을 쓴다
pnpm install
pnpm build
pnpm test                # pnpm build 뒤에. 약 2분 40초 걸린다
pnpm lint                # ESLint, prettier --check, 패키지마다 테스트 포함 타입 검사. pnpm build 뒤에
pnpm format              # prettier --write
pnpm validate:format     # pnpm build 뒤에. 예제 모델(format/v0/examples/shop)을 형식 v0로 검사
docker compose -f docker-compose.test.yml up -d --wait   # pnpm test:db 전에. PostgreSQL 17.11, MySQL 8.4.13
pnpm test:db             # pnpm build 뒤에. 내보낸 DDL과 가져와 다시 내보낸 DDL을 실제 DB에 넣어 본다
docker compose -f docker-compose.test.yml down -v         # 끝나면
pnpm exec playwright install chromium   # 한 번만. pnpm test:e2e 전에 Playwright의 Chromium을 받는다
pnpm test:e2e            # pnpm build 뒤에. 빌드한 화면을 미리보기(4311)로 띄워 Playwright로 본다
pnpm test:e2e:perf       # pnpm build 뒤에. 363·1,000 테이블의 성능. 혼자 돈다
pnpm --filter web dev    # 개발 서버 http://localhost:4310
pnpm --filter web preview  # pnpm build 뒤에. 빌드한 화면 http://localhost:4311 (서비스 워커가 깔린다)
```

- 설치는 `pnpm install`로 한다. 루트에서 `npm install`을 쓰지 않는다. 워크스페이스 패키지를 연결하지 않고 `package-lock.json`을 다시 만든다.
- **`pnpm build`가 먼저다.** `test`, `lint`, `validate:format`은 `packages/*/dist`를 읽는다. 빌드 없이 돌리면 `TS2307`이나 파일 없음으로 실패한다(맞는 실패다).
- `pnpm test`는 약 2분 40초(2026-12-20에 157초, 259파일(258 통과·1 건너뜀) 8,028 통과 3 건너뜀) 걸린다. F08 전에는 143초, F09 전에는 156초쯤(200파일 6,572 통과), F10 전에는 163초(2026-12-03, 247파일 7,435 통과)였다. 웹 테스트(F09가 47파일 약 860개, F10 뒤 58파일 1,354개. 순수 함수와 저장소는 Node, `*.test.tsx`는 프로젝트 `web-dom`의 happy-dom)는 합쳐 15~16초라 시간은 거의 늘지 않았다. 시간 테스트(`*.perf.test.ts`. F07의 가져오기 둘이 혼자 약 30초)는 다른 테스트가 모두 끝난 뒤 한 파일씩 돈다(`vitest.config.ts`의 `perf` 프로젝트). 처리 시간을 비교하므로 다른 일과 겹치면 흔들릴 수 있다. F08의 테스트 가운데 긴 것은 363 테이블 모델을 만들어 쓰는 `packages/mcp/src/large.test.ts`(혼자 약 50초)와 빌드한 실행 파일을 자식 프로세스로 띄우는 `bin.test.ts`다. 이 둘이 CPU를 쓰므로 다른 일과 겹친 실행에서는 코어의 시간 한도 5초인 테스트(예: `command/hostile.test.ts`. 혼자 돌면 2초 안쪽)가 넘을 수 있다.
- `pnpm lint`의 끝은 `pnpm -r typecheck`다. `core`·`cli`·`mcp`의 `src/**/*.test.ts`까지 `tsc --noEmit`으로 보고, `web`은 `tsconfig.test.json`으로 시험과 `e2e/`까지 본다.
- `validate:format`은 `node packages/cli/dist/bin.js validate format/v0/examples/shop`이다. `npm run validate:format`도 된다.
- 스키마(`format/v0/schema/`)를 고치면 `pnpm --filter @erdmaker/core generate:schemas`로 내장 스키마를 다시 만든다. 잊으면 테스트가 실패한다.
- `pnpm test:db`는 `packages/*/src/**/*.dbtest.ts`(지금은 `packages/core/src/testing/`의 `ddl/`에 둘, `ddl-import/`에 둘, `ddl-alter/`에 하나)를 `vitest.db.config.ts`로 돈다. `pnpm test`는 이것을 돌지 않고 Docker 없이도 전과 같이 통과한다. 컨테이너는 `docker-compose.test.yml`이 띄우고 호스트 포트는 `127.0.0.1`의 55432(PostgreSQL)와 53306(MySQL)이다(기본 포트는 이 컴퓨터의 다른 컨테이너가 쓴다). 다른 주소는 `ERDMAKER_TEST_POSTGRES_URL`, `ERDMAKER_TEST_MYSQL_URL`로 준다. 접속하지 못하면 건너뛰지 않고 실패한다(30초쯤 기다린 뒤). 테스트 파일마다 데이터베이스 `erdmaker_<16진수 12자>`를 만들고 끝나면 지운다. 약 2분 15초 걸린다(2026-12-01에 134초, 4파일 38테스트. 그날 다른 일과 겹친 실행은 약 3분 20초까지). 거의 모두 MySQL에 363 테이블을 넣는 두 테스트(각 약 50초, 테스트별 한도 240초)이고, F06 때는 약 5초였다.
- `pnpm test`의 건너뜀 하나는 비공개 스키마 테스트(`packages/core/src/ddl-import/private.test.ts`)다. 사람이 `ERDMAKER_PRIVATE_DDL=<파일>`, `ERDMAKER_PRIVATE_DDL_DIALECT=<mysql|postgresql>`, `ERDMAKER_PRIVATE_DDL_TABLES=<테이블 수>` 셋을 주고 돌린다(첫째만 주면 실패한다). 테스트는 수만 찍는다. 비공개 스키마의 경로와 이름은 어떤 파일에도 적지 않는다.
- **Playwright**: 설정은 `packages/web/playwright.config.ts`이고 루트 스크립트가 `-c packages/web`으로 부른다(산출물은 `packages/web/test-results/`). 프로젝트 `e2e`(`e2e/*.spec.ts`, `perf.spec.ts` 빼고)와 `perf`(`perf.spec.ts`, 작업자 1)다. 둘 다 `webServer`가 `pnpm --filter web preview`(4311)를 띄우고(이미 떠 있으면 실패한다. `reuseExistingServer: false`), 시험마다 새 비영속 컨텍스트라 서비스 워커와 기억이 섞이지 않는다. 포트는 `strictPort`라 4310·4311이 쓰이고 있으면 다른 포트로 가지 않고 실패한다.
- `pnpm test:e2e`는 174개이고 약 5분(2026-12-24. 2026-12-20에는 151개 265초, 작업자 5. F09 때는 72개(18파일) 214초). 363 테이블을 OPFS에 쓰는 것들이 각 12~15초다. **이 개발 컴퓨터에서는 첫 실행이 시험 전에 약 127초를 기다릴 때가 있다**: WSL(`networkingMode=mirrored`)이 한동안 쉰 `127.0.0.1` 포트로의 SYN을 버려, Playwright가 서버를 띄우기 전에 4311이 비었는지 붙어 보는 연결이 SYN 재시도를 다 기다린다. 시험의 문제가 아니고 CI와 상관없다. 곧바로 다시 돌리면 기다리지 않는다.
- `pnpm test:e2e:perf`는 시험 넷이고 약 12분이다(2026-12-24. 넷째는 F12의 1,000 테이블이고 값은 `docs/decisions/canvas-layout.md`). 앞의 셋은 약 4분 10초였다(2026-12-20에 2.1분 + 44초 + 1.4분. 그날은 위의 WSL 대기가 더해져 383초). 363 테이블 합성 모델의 전체 탭(1920×1080, 헤드리스)을 회마다 새 컨텍스트에서 연다. 첫째(AC-13)는 첫 화면(`erd:model-loaded`에서 `erd:canvas-ready`까지)·힙·입력 넷의 바쁨/프레임과 BeginMainFrame p95를 재고, 3회의 중앙값이 예산을 넘으면 한 번 더 잰다. 둘째(AC-14, F10)는 편집 하나(`__erd.execute`의 `attribute.update`)에서 그 뒤 두 프레임까지의 시간과 50 ms를 넘는 긴 작업의 수를 3회 잰다. 셋째는 끌기와 연속 편집의 기록(계획의 R9·R10)이고 관문이 아니다. 처리 시간을 재므로 다른 일과 겹치지 않게 돌린다. CI에서는 돌지 않는다. 2026-12-20 관문의 중앙값은 아래와 같고 첫 3회에서 예산 안이었다(회마다의 값은 `docs/plans/canvas-edit-entity.md` 7장, F09 때의 값은 `docs/plans/web-viewer.md` 7장).

  | 잰 것                                                           | 중앙값       | 예산            |
  | --------------------------------------------------------------- | ------------ | --------------- |
  | 첫 화면(`erd:model-loaded` → `erd:canvas-ready`)                | 170 ms       | 2,000 ms        |
  | 첫 화면의 힙                                                    | 23.6 MB      | 64 MB           |
  | 100% 이동, 바쁨/프레임 · p95                                    | 3.8 · 4.1 ms | 15 · —          |
  | 100% 확대, 바쁨/프레임 · p95                                    | 2.0 · 7.4 ms | 15 · 50         |
  | 전체 보기 이동, 바쁨/프레임 · p95                               | 6.2 · 6.8 ms | 15 · —          |
  | 전체 보기 확대, 바쁨/프레임 · p95                               | 2.3 · 7.0 ms | 15 · 50         |
  | AC-14 편집(`execute`에서 두 프레임 뒤까지) · 50 ms 넘는 긴 작업 | 72.3 ms · 1  | 250 ms · 1 이하 |
  | 끌기, 바쁨/프레임 · p95(기록)                                   | 4.7 · 2.6 ms | 참고 15 · —     |

  2026-12-23에 상자 모양과 끌기 중 선 따라오기를 바꾼 뒤의 중앙값도 예산 안이다: 첫 화면 173 ms, 힙 23.9 MB, 100% 이동 4.1 · 4.9 ms, 100% 확대 2.6 · 8.2 ms, 전체 보기 이동 6.5 · 7.9 ms, 전체 보기 확대 3.5 · 13.0 ms, AC-14 77.5 ms · 1, 끌기 7.6 · 4.3 ms(끄는 동안 선을 다시 긋는 비용. 전에는 4.7).

  2026-12-26(PR #35까지)의 중앙값도 예산 안이다: 첫 화면 201 ms, 힙 42 MB(12-24의 측정부터 이 값이다), 100% 이동 4.3 · 5.5 ms, 100% 확대 2.5 · 9.1 ms, 전체 보기 이동 5.8 · 6.5 ms, 전체 보기 확대 3.2 · 10.1 ms, AC-14 85 ms · 1, 끌기 7.8 · 3.5 ms.

  위 2026-12-20에 그려진 것은 100%에서 상자 10·선 191, 전체 보기에서 363·478이다(화면의 좌우 패널로 캔버스가 약 1,200px라 P4의 1920px보다 100%의 상자가 적다). 편집기 준비는 Node에서 `listReservedFiles` 1.2 ms(예약 경로 843개), `createEditor` 39 ms였다.

- **미리보기 4311을 사람이 브라우저로 열면** 그 출처(`http://localhost:4311`)에 서비스 워커가 깔려, 다음에 열 때 캐시한 옛 빌드가 먼저 보일 수 있다(새 빌드는 그다음에 열 때부터). 지우려면 그 탭의 개발자 도구 → Application → Service workers에서 Unregister, Storage에서 "Clear site data"를 누른다. 개발 서버(4310)는 서비스 워커를 등록하지 않고, Playwright는 비영속 컨텍스트라 상관없다.
- CI는 작업 셋이다. `check`는 같은 명령을 `install --frozen-lockfile`, `build`, `test`, `lint`, `validate:format` 순서로 돌린다. `db`는 서비스 컨테이너 `postgres:17.11`, `mysql:8.4.13`(같은 포트)을 띄우고 `install --frozen-lockfile`, `build`, `test:db`를 돌린다. `e2e`는 `install --frozen-lockfile`, `build`, `pnpm exec playwright install --with-deps chromium`, `test:e2e`를 돌린다(`test:e2e:perf`는 돌지 않는다).

`erdmaker --help`(`-h`, `help`)는 여러 줄 도움말을 stdout에 내고 종료 0이다.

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

명령이 없으면 `Usage: erdmaker <validate|check-naming> <dir> | erdmaker export ddl <dir> --dialect <mysql|postgresql> | erdmaker export dbml <dir> [--dialect <mysql|postgresql>] | erdmaker export mermaid <dir> [--names <logical|physical>] [--dialect <mysql|postgresql>] | erdmaker export docs <dir> --out <file.xlsx> [--template <file.xlsx>] [--dialect <mysql|postgresql>] | erdmaker export template --out <file.xlsx> | erdmaker export alter <a> [<b>] --dialect <mysql|postgresql> | erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas] | erdmaker import dbml <file> --out <dir> [--dialect <mysql|postgresql>] [--no-subject-areas] | erdmaker diff <a> [<b>] | erdmaker report <a> [<b>] [--dialect <mysql|postgresql>] | erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--base <version>] [--overwrite]`, 모르는 명령이면 그 앞에 `Unknown command: <명령>. `이 붙는다. 명령은 맞고 인자 수가 틀리면 `Usage: erdmaker validate <dir>`이다.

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
- **`note:` 줄**(2026-12-25): DDL을 썼고, 그 DDL이 만들지 않는 스키마(`public` 말고)나 PostgreSQL 사용자 타입이 있으면 stderr에 `note: …` 한 줄씩(코어의 `ddlPrerequisites`). 종료 코드는 그대로다.
- **stdout**: 오류가 없으면 DDL을 바이트 그대로(UTF-8, BOM 없음, 줄 끝 LF, 끝에 줄바꿈 하나) 쓴다. 한 줄 규칙의 이스케이프를 거치지 않는다(모델의 글에 든 CR 등이 그대로 나간다). 오류가 있으면 아무것도 쓰지 않는다.
- **stderr**: 먼저 `validate`가 찍는 줄(프로젝트의 `P02`, 모델의 오류와 경고). 검증 오류가 없으면 그다음 내보내기 문제를 한 줄씩 `<file>:<line>:<column>: <message> [<code>]`, 경고는 메시지 앞에 `warning: `이다. 위치가 없으면 `:<line>:<column>`이 없다. 검증 오류가 있는 모델은 내보내지 않는다(`[invalid-model]` 줄은 없다). 검증 오류나 내보내기 오류가 있으면 끝에 빈 줄과 `<n> error(s)`(둘을 합친 수. 경고는 세지 않는다). stderr의 줄은 `validate`와 같은 한 줄 규칙을 따른다.
- **사용법 줄**: 명령이 없으면 `Usage: erdmaker <validate|check-naming> <dir> | erdmaker export ddl <dir> --dialect <mysql|postgresql> | erdmaker export dbml <dir> [--dialect <mysql|postgresql>] | erdmaker export mermaid <dir> [--names <logical|physical>] [--dialect <mysql|postgresql>] | erdmaker export docs <dir> --out <file.xlsx> [--template <file.xlsx>] [--dialect <mysql|postgresql>] | erdmaker export template --out <file.xlsx> | erdmaker export alter <a> [<b>] --dialect <mysql|postgresql> | erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas] | erdmaker import dbml <file> --out <dir> [--dialect <mysql|postgresql>] [--no-subject-areas] | erdmaker diff <a> [<b>] | erdmaker report <a> [<b>] [--dialect <mysql|postgresql>] | erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--base <version>] [--overwrite]`, 모르는 명령이면 그 앞에 `Unknown command: <명령>. `. `export` 뒤가 아는 종류가 아니거나 없을 때는 `export`의 모든 종류의 사용법을 `|`로 이은 한 줄이다. `<dir>`이 없거나 둘 이상, `--dialect`가 없거나 둘 이상이거나 값이 없을 때(`--dialect`가 마지막, `--dialect=`), `-`로 시작하는 다른 인자가 있을 때는 `Usage: erdmaker export ddl <dir> --dialect <mysql|postgresql>`. 모르는 방언 이름은 `Unknown dialect: <이름>. ` 뒤에 그 줄이다.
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
- **사용법 줄**: 명령이 없거나 모를 때는 `validate`의 줄과 같다. `import` 뒤가 `ddl`이나 `dbml`이 아니거나 없을 때는 두 사용법을 `|`로 이은 한 줄이다. `<file>`이 없거나 둘 이상, `--dialect`나 `--out`이 없거나 둘 이상이거나 값이 없을 때, `--no-subject-areas`가 둘 이상, `-`로 시작하는 다른 인자가 있을 때는 `Usage: erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]`. 모르는 방언 이름은 `Unknown dialect: <이름>. ` 뒤에 그 줄이다.
- **종료 2의 다른 줄**(검사의 차례대로. 쓰다가 실패한 `Cannot write`만 가져온 뒤이고 나머지는 가져오기 전이다): `Not a file: <file>`(없거나 일반 파일이 아님), `Cannot read <file>: <이유>`, `Cannot read <file>: it is not UTF-8 text`, `Not a folder: <dir>`, `Output folder is not empty: <dir>`, `Cannot write <dir>: <이유>`(폴더를 읽지 못했거나 쓰다가 실패. 쓰다가 실패하면 그때까지 쓴 파일이 남을 수 있다). 닫힌 출력과 예기치 못한 오류는 `validate`와 같다.
- 기준 DDL(`packages/core/src/ddl/golden/shop.postgresql.sql`, `--dialect postgresql --out <dir>/shop`)은 종료 0, stderr가 비어 있고 stdout이 `Imported: 10 entities, 35 attributes, 12 relationships, 1 subject area(s) into <dir>/shop`와 `Statements: 68 imported, 0 ignored, 0 unsupported, 0 not read`다(MySQL은 `22 imported`). 파일은 25개이고, 그 폴더를 `export ddl`로 내보내면 기준 DDL과 바이트까지 같다.

| 종료 코드 | 뜻                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 0         | 모델을 썼다(경고와 읽지 못한 문장은 상관없다)                                                                                   |
| 1         | 가져오기 오류가 있어 쓰지 않았다(예: 읽을 수 있는 `CREATE TABLE`이 없음 `[no-tables]`)                                          |
| 2         | 가져오지 못함: 위의 사용법 줄, 모르는 방언, 파일과 출력 폴더의 문제, 쓰기 실패, 닫힌 출력, 예기치 못한 오류. stdout은 비어 있다 |

### `erdmaker export docs|template|dbml|mermaid`, `erdmaker import dbml`

F15. 인자, 출력, 서식의 규칙은 `docs/specs/export-docs.md`의 5절이다. `export dbml`과 `export mermaid`는 stdout에, `export docs`와 `export template`은 `--out`의 파일에(있으면 덮어쓴다), `import dbml`은 없거나 빈 폴더에 쓴다. `--dialect`는 모두 없어도 된다(모델의 `targets`, DBML의 `database_type`, 없으면 PostgreSQL). 종료 코드는 0 썼다, 1 모델·서식·입력의 오류, 2 하지 못함이다.

### `erdmaker export alter <a> [<b>] --dialect <mysql|postgresql>`

`<a>`에서 `<b>`(없으면 현재 폴더)로 가는 `ALTER` 초안을 stdout에, 주의를 stderr에 낸다. 두 쪽은 `diff`와 같이 폴더나 Git 버전이다(`packages/cli/src/sides.ts`). 종료 코드는 0 썼다, 1 어느 쪽에 오류, 2 하지 못함이다. 규칙은 `docs/specs/ddl-alter.md`의 FR-05.

### `erdmaker report <a> [<b>] [--dialect <mysql|postgresql>]`

PR을 볼 사람에게 줄 Markdown(검증, 바뀐 것, Mermaid, `ALTER` 초안, 새 표준 위반)을 stdout에 낸다(`packages/cli/src/report.ts`). 종료 코드는 0 `<b>`에 오류 없음, 1 `<b>`에 오류(보고서는 낸다), 2 하지 못함이다. GitHub Action은 `.github/actions/report`이고 이 저장소는 `.github/workflows/erd-report.yml`로 예제에 돌린다. 규칙은 `docs/specs/pr-report.md`.

### `erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--base <version>] [--overwrite]`

Git의 병합·리베이스·체리픽·되돌리기가 충돌로 멈춘 폴더에서, 세 버전을 모델 단위로 합쳐 파일을 쓴다(`packages/cli/src/merge.ts`. 합치고 계획하는 것은 코어의 `src/merge/folder.ts`. Git은 읽기만 하고 `git add`와 커밋은 사람이 한다). 정할 충돌이 있으면 아무것도 쓰지 않고 충돌마다의 열쇠(`--take`에 줄 이름)를 낸다. 손으로 고친 파일은 `--overwrite` 없이 덮지 않는다. 종료 코드는 0 썼다(할 것이 없을 때도), 1 정할 것이 있거나 합친 모델에 오류(이때는 쓴다), 2 하지 못함이다. 규칙은 `docs/specs/model-merge.md`.

### `erdmaker diff <a> [<b>]`

`<a>`에서 `<b>`(없으면 현재 폴더)로 바뀐 모델의 요약과 상세를 stdout에 낸다. 각각 폴더이거나 다른 쪽 폴더의 Git 버전(`main`, `HEAD~1`)이고, 그 이름의 폴더가 있으면 폴더가 먼저다. 시스템의 `git`을 읽기만 한다(`packages/cli/src/git.ts`). 규칙과 출력의 꼴은 `docs/specs/model-diff.md`.

| 종료 코드 | 뜻                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------ |
| 0         | 비교했다(차이가 있어도)                                                                                            |
| 1         | 어느 쪽에 모델로 읽지 못한 파일이 있다(stderr에 `<쪽>: <file>:<line>:<column>: …`). stdout은 비어 있다             |
| 2         | 비교하지 못함: 사용법, 폴더도 Git의 버전도 아님, Git이 아닌 폴더, `git` 없음, 양쪽에 모델 없음. stdout은 비어 있다 |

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
- 설계: `docs/design/`(`api-tables.md`는 `pnpm build` 뒤 `node scripts/api-tables.mjs`로 만드는 생성물. 명령이나 도구를 고치면 다시 만든다)
- 매뉴얼: `docs/manual/`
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

| 영역          | 크기                  | 내용                                                                                                                           |
| ------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 상단 바       | 높이 56px             | 모델 선택(프로젝트 안의 모델 전환), 논리명/물리명 전환, 표시 수준, 검색으로 가기, 화면 맞춤, 문제 수, 동기화 표시, 표기법 전환 |
| 왼쪽 패널     | 너비 300px            | 묶음 → 주제영역 트리, 스키마 필터, 엔터티 목록, 통합 검색, 단어사전 탭, 변경 내역 탭                                           |
| 가운데 캔버스 | 나머지                | 열어 둔 주제영역 탭, 엔터티 상자와 관계선, 미니맵, 범례                                                                        |
| 오른쪽 패널   | 너비 420px, 조절 가능 | 속성 표와 편집 폼, 검증 탭과 경고, AI 대화 탭                                                                                  |

색·글꼴·크기·구성요소는 사용자가 준 디자인 시스템(2026-12-17. 외부 문서라 저장소에 두지 않는다)을 따른다. 그 토큰을 아래에 옮겨 적었고, 화면은 이 절만 본다. 3단 배치와 너비는 erdmaker의 것이다. F10부터 새 화면은 이 절대로 만들고, F09가 만든 화면도 F10에서 이 절에 맞춘다. 구현하며 달라지면 이 절을 고친다.

F09(읽기 전용 뷰어)와 F10(편집)이 만든 것과 뒤 기능의 몫:

- **상단 바**(F09, 왼쪽부터): 제품 이름, 모델 선택(모델이 하나면 이름만. 96px 아래로 줄지 않는다), 폴더 이름과 "다른 폴더 열기"(창이 1,280px보다 좁으면 32px 아이콘 버튼, 1,200px보다 좁으면 폴더 이름을 숨기고 그 버튼의 이름에 넣는다), 이름 전환(논리명·물리명), 표시 수준(엔터티·키·속성), 검색으로 가기(`Ctrl+K`, `/`), 화면 맞춤, 내보내기(`ddl-screen`, F15), 실행 취소·다시 실행(F10. 32px 아이콘 버튼, 할 것이 없거나 편집할 수 없으면 꺼진다), 문제 수(오류 n·경고 n, 누르면 검증 탭), 동기화 표시(148px 고정 폭, 앞에 6px 점(정상·주의·위험 색), 12/16 · 500. 글: "폴더와 같음", "주기적으로 확인 중", "읽는 중", "폴더에 접근할 수 없음"과 F10의 "저장 중", "파일에 저장됨", "저장하지 못함", "밖에서 바뀐 파일과 겹침". 훑는 중에 저장하면 "파일에 저장됨"과 "주기적으로 확인 중" 두 줄). 이름 전환과 표시 수준은 열린 탭의 값이고 세그먼트다(바깥 40px, 안의 버튼 32px). 글 버튼은 40px다. 문제 수는 테두리 없는 버튼 안의 뱃지다(오류가 있으면 위험, 경고만 있으면 주의, 없으면 정상). 창이 1,280px보다 좁으면 "검색", "화면 맞춤", "내보내기"도 32px 아이콘 버튼(이름은 `aria-label`)이고 세그먼트 안 버튼의 좌우 여백이 8px다(12px에서). 그러면 1,024px에서 모델 둘, "오류 400 · 경고 11"에도 약 40px가 남는다. 자동 배치는 탭 줄에 있다(F12). 브랜치와 비교는 왼쪽 "변경 내역" 탭에 있다(F14. 상단 바에 자리가 없다). 표기법 전환은 그 기능이 더한다. 꺼진 버튼으로 미리 두지 않는다.
- **검색**: 입력란은 왼쪽 패널에 하나다. 상단 바에는 그리로 가는 버튼만 있다.
- **왼쪽 패널**(F09): 위에 탭 셋(모델, 단어사전(F13), 변경 내역(F14. 기다리는 변경안의 수를 지름 14의 알약으로)). 모델 탭은 위에서부터 스키마 필터(스키마가 있을 때만), 트리(첫 줄 "전체"), 검색 입력란, 엔터티 목록(검색어가 있으면 결과). 변경 내역 탭은 위에서부터 기준 버전과 비교, 바뀐 것(비교 중에만), 기다리는 변경안의 카드(안쪽 1px `--border`, 모서리 8, 여백 8)다.
- **오른쪽 패널**(F09): 탭 셋(속성, 검증, AI). 너비는 구분선을 끌거나 화살표 키로 320~720px(창이 좁으면 캔버스에 360px를 남기게 줄여 그리고 기억한 값은 그대로다). F10이 속성 탭에 엔터티 폼(논리명, 물리명, 스키마, 범위, 정의, 메모, 주제영역, 지우기), 속성 표(열 키·이름·타입·NOT NULL·순서, 너비 36/80/80/36/64. 칸을 눌러 고친다), 고른 속성의 폼(논리명, 물리명, 범위, 타입, NOT NULL, 정의, 메모와 지우기), 새 엔터티 폼을 더했다. 2026-12-25부터 차례는 이름 두 칸(`EntityForm`), 속성 표, 키와 인덱스, 관계, 나머지 엔터티 칸(`EntityDetails`, `entity-details`)이다. F11: 관계를 고르면 속성 탭이 관계 폼이고, 검증 탭의 문제는 대상이 있으면 줄 전체가 버튼(가장 낮게 44px, hover는 `--hover`)이다.
- **오른쪽 패널 여닫기**(2026-12-23): 탭 줄 오른쪽 끝의 단추(`right-panel-close`)로 닫으면 너비 32px의 띠와 여는 단추(`right-panel-open`)만 남는다. 안의 것은 감출 뿐이라 적던 글과 대화가 남는다. 상태는 `rightPanelOpen`이고 폴더의 기억에 남긴다(닫힌 것만 `rightPanelOpen: false`로). 문제 수를 누르거나(`setRightTab`) "엔터티 추가"를 하면 열리고, 엔터티·관계를 고르는 것으로는 열리지 않는다.
- **AI 탭**(`ai-chat`): 설정이 모자라면 설정 폼(제공자 세그먼트, 입력란, 키 저장 체크 상자), 아니면 위에서부터 모델 이름과 "새 대화"·"설정"(32px), 대화(안에서 스크롤), 제안 카드(가장 높게 45%, 안쪽 1px `--border`, 모서리 8, 여백 12), 입력란 세 줄과 "보내기"(답을 받는 동안 같은 자리가 "멈추기"). 사람의 말은 오른쪽의 `--muted` 상자, AI의 답은 바탕 없는 글, 도구 호출과 안내는 12/16 · 500 보조 글자(거부와 오류는 `#c10007`)다. 제안의 추가·변경·삭제는 diff 표시의 기호와 글자색을 쓴다.
- **캔버스**(F09): 위에 탭 줄, 범례는 왼쪽 아래(접을 수 있고, 창이 1,200px보다 좁으면 접혀 열린다. 바깥 상자를 숨기는 `toggle-outside`가 있다), 미니맵은 오른쪽 아래(캔버스가 420px 이하면 없다), 확대·축소 버튼은 오른쪽 위. 바깥 상자는 영역 상자들의 오른쪽에 ID 순으로 한 줄로 선다. 구석의 "React Flow" 표시는 남긴다. F10: 탭 줄 오른쪽 끝에 "자동 배치"(F12. 너비 112 이상, 도는 동안 "멈추기 n%")와 "엔터티 추가"(작은 보조 버튼 32px), 편집할 수 있으면 상자를 끌 수 있다(4px 넘게 움직여야 시작한다). 캔버스에 초점이 있을 때 `Delete`·`Backspace`는 고른 엔터티의 지우기 대화상자다.
- **알림 띠**: 상단 바 아래에 경고 색으로 쌓이고 띠마다 닫기가 있다(`role="status"`). F10이 `permission`("폴더 열기"), `save-failed`("다시 시도"), `save-partial`, `external-change`를 더했다(`drop-readonly`는 종류와 글만 있고 내는 곳이 없다).
- **토스트와 대화상자**(F10): 코어가 명령을 거부하면 캔버스 영역 아래 가운데에 토스트 하나(`role="status"`, 6초, 미니맵·범례 위로 띄운다). 대화상자의 너비는 `min(480px, 100%)`(DDL만 720px), 안쪽 여백 24, 모서리 16, 카드 그림자, 뒤 `rgba(12,10,9,0.32)`다. 되돌릴 수 없는 버튼("모델에서 지우기", "버리고 옮기기")은 위험 버튼(`--destructive` 바탕, 흰 글자), 폼의 "지우기"는 보조 버튼에 위험 글자색(`#c10007`)이다.

### 색

| 토큰                 | 값                                                         | 쓰는 곳                                                                       |
| -------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `--primary`          | `#1447e6`                                                  | 주 버튼, 링크, 선택, 포커스, 선택한 탭의 밑줄                                 |
| `--foreground`       | `#0c0a09`                                                  | 본문, 제목                                                                    |
| `--muted-foreground` | `#79716b`                                                  | 흰 바탕 위의 보조 글자, 라벨, 표 머리                                         |
| `--muted`            | `oklch(0.968 0.005 264)` (≈ `#f3f4f8`)                     | 타일, 세그먼트 바탕, 태그                                                     |
| `--panel`            | `oklch(0.955 0.006 264)` (≈ `#eef0f4`)                     | 앱 바탕                                                                       |
| `--hover`            | `oklch(0.945 0.008 264)` (≈ `#eaedf2`)                     | 누를 수 있는 줄의 hover                                                       |
| `--border`           | `#e7e5e4`                                                  | 카드, 구분선, 입력란·보조 버튼의 테두리                                       |
| `--destructive`      | `#e7000b`                                                  | 위험, 오류 수, 알림 수(흰 글자의 채운 알약)                                   |
| `--warning`          | `#ea580c`                                                  | 주의(점, 아이콘)                                                              |
| `--success`          | `#00a63e`                                                  | 정상(점, 아이콘)                                                              |
| 흰색                 | `#ffffff`                                                  | 패널, 카드, 엔터티 상자, 입력란                                               |
| 선택 바탕            | `color-mix(in oklab, var(--primary) 8%, white)`            | 선택한 목록 줄                                                                |
| 포커스 고리          | `color-mix(in oklab, var(--primary) 16%, transparent)` 3px | 입력란·버튼의 포커스, 선택하거나 Tab으로 온 엔터티 상자·바깥 상자의 바깥 고리 |

- **키보드 초점**: 입력란·버튼·세그먼트·체크 상자·아이콘 버튼·확대 버튼·범례 토글·속성 표의 칸은 3px 포커스 고리(입력란·체크 상자는 안쪽 1px `--primary`도), 캔버스의 엔터티 상자·바깥 상자는 고른 상자와 같은 꼴(`--primary` 테두리와 3px 고리)을 상자에 그린다. 속성 행은 칸들이 안쪽 1px `--primary`와 안쪽 3px 고리를 그린다. 목록 줄·트리 줄(묶음은 머리 줄에만)·패널 탭과 캔버스 탭·탭 닫기·링크 버튼·링크·오른쪽 패널의 크기 조절 손잡이는 고리 대신 2px `--primary` 안쪽 선이다(왼쪽 패널의 스크롤 상자가 바깥 고리를 자르고, 탭 줄·손잡이는 자리가 좁다). 토스트의 닫기는 어두운 바탕이라 흰색 40%의 3px 고리다.
- **명암비**: 본문 글자는 바탕과 4.5:1 이상을 지킨다. 작은 회색 글자도 같다. 토큰 그대로는 모자라는 조합이 셋이라 글자색을 바꾼다.
  - `--muted`·`--panel` 바탕 위의 보조 글자는 `#57534e`(6.7:1 이상. `#79716b`는 4.2~4.35:1).
  - 위험 뱃지(바탕 `oklch(0.968 0.012 27)` ≈ `#fdf2f0`)의 글자는 `#c10007`(5.85:1).
  - 주의 뱃지(바탕 `#fff0e0`)의 글자는 `#c2410c`(4.63:1).
  - 정상 뱃지는 바탕 `#dcfce7`, 글자 `#008236`(4.5:1).
- **다크 테마**는 정하지 않았다(디자인 시스템에 없다). 만들 때 이 절에 더한다.
- **캔버스 바탕**: `#fbfcfe`(`--canvas-back`)에 20px 간격의 점 격자(`#dde3ee`, `--canvas-dot`).

### 글꼴과 크기

- **글꼴**: `"SF Pro Display", "SF UI Display", "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`. 고정폭(물리명, 타입, 파일 경로)은 `"SF Mono", ui-monospace, Menlo, monospace`. 글꼴 파일은 싣지 않는다(F09 결정 20).
- **크기**(크기/줄 높이 · 굵기): 화면 제목 28/36 · 700, 구역 제목 20/28 · 600, 카드 제목 16/24 · 600, 본문 14/20 · 400(버튼·세그먼트는 500), 보조 12/16 · 500.
- **캔버스의 엔터티 상자는 예외**로 촘촘하게 둔다: 제목 12.5px · 700, 속성 이름 12px, 타입 11px, 키 표시 9.5px · 700.
- **굵기**: 400, 500, 600, 700. 숫자는 `font-variant-numeric: tabular-nums`. 큰 숫자와 제목은 `letter-spacing: -0.03em`.

### 간격, 모서리, 높이

- **간격**: 8의 배수(4 허용): 4, 8, 12, 16, 24, 32, 48, 64. 카드는 안쪽 여백 24, 요소 사이 16.
- **모서리**: 4(뱃지, 태그, 세그먼트 안의 버튼, 체크 상자), 8(버튼, 입력란, 타일, 엔터티 상자), 12(토스트, 코드 블록), 16(카드), 999px(알약: 수, 상태, 브랜치).
- **높이**: 32(작은 버튼, 세그먼트 안의 버튼), 40(버튼, 입력란, 표 머리), 44(누르는 목표의 최소. 목록 항목과 탭은 44 이상), 48(표의 행, 알림 목록의 줄).
- **아이콘**: 선 아이콘(Feather 모양), 16px, 선 굵기 2, 둥근 끝. 큰 자리는 20·24px.

### 양쪽 패널은 촘촘하게

2026-12-23, 사용자 결정. 왼쪽 패널과 오른쪽 패널의 안(`.left-panel`, `.right-panel-body`)은 캔버스 상자의 속성 줄과 같은 글자로 많은 정보를 담는다. 아래 "구성요소"의 크기보다 이 표가 먼저다. 상단 바, 캔버스 탭, 대화상자, 시작 화면은 "구성요소"의 크기 그대로다.

| 것                                                            | 값                                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------------- |
| 본문                                                          | 12/16 · 400, `--erd-text`. 물리명과 경로도 고정폭을 쓰지 않는다     |
| 보조 글자(다른 이름, 물리 타입, 표 머리, 수, ID, 문제의 자리) | 11/14 · 400                                                         |
| 폼·구역 제목 / 라벨                                           | 13/18 · 600 / 12/16 · 600                                           |
| 줄(트리, 엔터티 목록, 관계, 문제)                             | 28px, 모서리 4                                                      |
| 패널 탭                                                       | 32px                                                                |
| 입력란, 버튼, 고르기                                          | 28px, 안쪽 여백 8, 모서리 4. 작은 버튼과 표 안의 칸은 24px          |
| 속성 표                                                       | 머리 24, 행은 가장 낮게 28(위아래 2px, 칸 24), 칸 좌우 여백 8       |
| 체크 상자 / 키 뱃지                                           | 16px / 높이 14, 10px · 600                                          |
| 간격                                                          | 패널 안쪽 8(왼쪽은 4), 폼의 칸 사이 8, 라벨과 칸 사이 2, 구역 위 12 |

누르는 목표는 24px보다 작게 하지 않는다(WCAG 2.5.8).

### 구성요소

- **버튼**: 높이 40(작은 것 32), 안쪽 여백 16(작은 것 12), 모서리 8, 14px · 500, 아이콘과 글 사이 8. 종류: 주(`--primary` 바탕, 흰 글자), 보조(흰 바탕, 안쪽 1px `--border`), 진한(`--foreground` 바탕, 흰 글자), 옅은(`--muted` 바탕, 보조 글자). 끈 버튼은 불투명도 0.4. 위험은 두 꼴이다: 지우기 대화상자의 확인은 주 버튼 꼴에 `--destructive` 바탕, 폼의 "지우기"는 보조 버튼 꼴에 위험 뱃지의 글자색 `#c10007`.
- **입력란**: 높이 40, 모서리 8, 안쪽 1px `--border`, 안쪽 여백 12, 14px, 흰 바탕. 포커스는 안쪽 1px `--primary`와 포커스 고리. 라벨은 위에 14px · 600, 사이 8. 자리 글(placeholder)은 `--muted-foreground`(흰 바탕 4.6:1).
- **세그먼트**(`src/ui/Segment.tsx`. 둘 이상 가운데 하나 고르기: 논리명/물리명, 표시 수준. `Tab`은 고른 것에만 서고 화살표 키로 고른다): `--muted` 바탕, 안쪽 여백 4, 모서리 8. 안의 버튼은 높이 32, 모서리 4, 14px · 500, 보조 글자. 고른 것은 흰 바탕, 본문 글자, 그림자 `0 1px 3px rgba(0,0,0,.08)`.
- **탭**: 고른 탭은 아래에 `--primary` 2px 선과 600 글자.
- **뱃지**: 높이 24, 안쪽 여백 8, 모서리 4, 12px · 600. 위험·주의·정상은 위 명암비의 바탕과 글자, 앞에 6px 점. 수는 지름 20의 알약(`--destructive` 바탕, 흰 글자). 속성 표 키 열의 키 표시(`FK`, `AK`. `PK`는 체크 상자)는 좁은 열(여백 안 20px)에 맞춘 작은 뱃지다: 높이 16(줄 16), 안쪽 여백 4, 모서리 4, 12px · 600, `--muted` 바탕에 `#57534e` 글자, 한 줄에 하나. 체크 상자의 32px 줄 바로 아래, 이름 칸의 둘째 줄 자리에 서고, 왼쪽 끝은 체크 상자와 같다(약 24px라 열의 오른쪽 여백으로 4px 들어가고 36px 열 안이다). 뱃지가 하나면 행 높이를 늘리지 않는다. `FK`와 `AK`를 함께 가진 속성은 둘째 뱃지가 셋째 줄로 내려가 행이 65px에서 85px로 커진다(예제에는 없다).
- **검증 목록**(검증 탭, 모델 오류 화면): "오류"는 위험 뱃지의 글자색 `#c10007`, "경고"는 주의 뱃지의 글자색 `#c2410c`(흰 바탕. 글이 종류를 말하므로 색만으로 구분하지 않는다).
- **카드**: 흰 바탕, 모서리 16, 그림자 `0 0 0 1px var(--border), 0 1px 2px rgba(16,24,40,.04)`.
- **표**: 머리 40(12px · 500, 보조 글자), 행 48, 행 사이 1px `--border`, 칸 여백 8. 행 48은 가장 낮은 높이다(속성 표의 이름 칸처럼 두 줄이면 더 높다).
- **토글**: 44 × 24, 켜면 `--primary`. **체크 상자**: 20, 모서리 4, 켜면 `--primary` 바탕과 흰 체크. 끄면 흰 바탕에 안쪽 1px `--muted-foreground`(`--border`는 흰 바탕과 1.2:1이라 상자가 보이지 않는다. WCAG 1.4.11의 3:1). 포커스는 입력란처럼 안쪽 1px `--primary`와 포커스 고리. 잠기면 `disabled`가 아니라 `aria-disabled`이고 불투명도 0.4다(탭 순서에 남는다).
- **토스트**: 높이 56(글이 한 줄일 때. 가장 넓게 640px라 긴 글은 접혀 더 높아진다), 모서리 12, `--foreground` 바탕, 흰 14px 글자, 그림자 `0 8px 24px rgba(0,0,0,.18)`. 닫기는 44px 목표에 16px x 아이콘(위아래 여백 6).
- **알림 띠**: 주의 뱃지의 바탕(`#fff0e0`)과 글자(`#c2410c`), 모서리 8. 띠마다 닫기가 있다.
- **엔터티 상자**(2026-12-23부터 사용자가 준 참고 화면의 꼴. 그 화면은 저장소에 두지 않는다): 너비는 배치 파일의 `width`, 없으면 글 길이에 맞춰 160~280px(4px 단위. 격자의 열 간격 340을 넘지 않는다). 머리 26px(바탕 `#e9effb`, 아래 선 1px, 제목 12.5px · 700, 물리명 보기면 오른쪽에 스키마 10px), 속성 한 줄 18px, 본문 위아래 4px, PK와 나머지 사이 구분 7px(가운데 1px 선). 흰 바탕, 모서리 3, 테두리 1px `#5a6a86`. 선택하거나 Tab으로 초점이 오면 `--primary` 2px 테두리와 3px 포커스 고리(크기는 그대로). 커서는 옮기기 모양이다.
- **선택**: 엔터티를 고르면 그것과 이어진 엔터티·선(서브타입 기호 포함)만 남기고 나머지 상자는 불투명도 0.35, 선은 0.15다. 이어진 선은 굵기 3이다.
- **끌기**: 끄는 동안 관계선·바깥 상자·서브타입 기호가 놓았을 때와 같은 자리로 따라온다(프레임마다 `buildView`를 다시 돌린다). 끄는 상자는 맨 위에 그린다.
- **속성 줄**: 왼쪽에 키 표시(`PK`, `FK`, 둘 다면 `PF`. 9.5px · 700, 22px 칸. PK와 PF는 `#b45309`, FK는 `#2f5bd3`), 가운데 이름(12px · 400, `#1d2738`, 넘치면 말줄임), 오른쪽에 타입(11px, `#5d6b82`, 논리명·물리명 보기 둘 다). 상자 안은 고정폭 글꼴을 쓰지 않는다.
- **관계선**: `#1f4fbf`, 1.4px. 식별은 실선, 비식별은 점선(6 4). 부모 쪽은 짧은 가로 막대, 자식 쪽은 까치발(기호의 동그라미는 흰 채움). 기본 표기법은 IE다. 끝 기호는 **끝마다 `<path>` 하나**로 둔다(둘을 하나로 묶으면 그 경로의 영역이 선 전체를 덮어 363 테이블의 100% 이동이 4 ms에서 43 ms로 느려졌다).
- **관계 손잡이**(F11): 고른 상자의 오른쪽 6px 밖, 배율과 상관없이 24px. `--primary` 동그라미에 흰 화살표. 끄는 동안 `--primary` 2px 점선과 놓일 상자의 2px 테두리.
- **문제 표시**(F11): 상자 머리의 오른쪽 끝(14px)과 관계선의 가장 긴 선분 가운데(지름 16)에 흰 `!`. 바탕은 오류 `#c10007`, 경고 `#c2410c`이고 관계선도 그 색이다. 색만으로 알리지 않는다.
- **다른 주제영역의 엔터티**(바깥 상자): 회색 점선 상자(바탕 `#e6e8ec`, 선 `#a8b0bd`), 196 × 26의 머리만, 이름은 `#57534e`.
- **서브타입 기호**: 슈퍼타입 아래 지름 28px 동그라미. 배타면 X, 완전이면 밑줄 둘, 불완전이면 하나.
- **낮은 배율**: 0.5 아래는 머리의 이름만, 0.3 아래는 글 없는 상자. 선은 실선 하나이고 끝 기호가 없다.
- **저장 표시**: 저장 버튼은 없다. 상단 바의 동기화 표시가 "파일에 저장됨"을 보인다(F10).
- **브랜치 표시**("변경 내역" 탭): 읽기 전용이다. 누르는 버튼처럼 보이지 않게 한다(옅은 알약).

### diff 표시

| 종류 | 기호 | 글자 / 바탕                          |
| ---- | ---- | ------------------------------------ |
| 추가 | `+`  | `#008236` / `#dcfce7`                |
| 변경 | `~`  | `#c2410c` / `#fff0e0`                |
| 삭제 | `−`  | `#c10007` / `#fdf2f0`, 이름에 취소선 |

- 색만으로 구분하지 않는다. 기호를 항상 함께 쓴다.
- 바뀐 엔터티는 테두리를 3px로 하고 머리에 종류를 적는다.
- 상자 위치만 바뀐 것은 변경으로 세지 않는다.
- 바뀐 속성 줄은 종류의 바탕과 왼쪽 끝의 기호, 관계선은 종류의 글자색과 가운데 지름 16의 기호다.
- 비교 중에는 캔버스가 읽기 전용이고, 알림 띠의 자리에 변경 요약 띠(선택 바탕, 모서리 8, 가장 낮게 48px)를 둔다.

### 단어사전 화면

- 왼쪽 탭은 종류 세그먼트, 검색과 "추가", 목록이다. 고른 항목은 가운데에서 캔버스를 덮는 카드(너비 640 이하, 바탕 `--panel`)이고 닫기로 캔버스가 돌아온다.
- 용어는 단어 조합으로 물리명이 만들어지는 과정(단어와 약어의 타일, `+`, `→`)을 보여 준다.
- 준수 검사 결과는 오른쪽 검증 탭의 문제 아래에 있다(준수율, 위반 줄, 줄 끝에 고치는 버튼). 경고는 저장을 막지 않는다. 약어 없음 같은 판정 불가에는 버튼이 없다.
- 속성 폼의 위반은 주의 뱃지의 바탕과 글자다. 캔버스는 사전 탭이 열린 동안만 상자 머리에 위반 수(높이 14, 10px · 600, 주의 뱃지의 색)를 보인다.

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
