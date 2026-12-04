# F09 `web-viewer` 구현 계획

**작성일**: 2026-12-02 (계획 리뷰 1회차(Codex REVISE 7건)와 2회차(2건) 반영)
**스펙**: [docs/specs/web-viewer.md](../specs/web-viewer.md) (FR-01~FR-21, AC-01~AC-30, 결정 1~29), [부록](../specs/web-viewer-appendix.md) A~I. 고정한 커밋은 `docs/handoff/web-viewer-spec.txt`(`2ea6aa1`. 단계 10에서 리드가 다시 고정한다. 4장 10.0)
**분석 보고서**: [docs/analysis/web-viewer.md](../analysis/web-viewer.md) (W1~W17은 스펙에 들어갔다. D-07) · **결정 기록**: [docs/decisions/web-viewer.md](../decisions/web-viewer.md) (D-00~D-08)
**브랜치**: `feature/web-viewer` · **기준 커밋**: `docs/handoff/web-viewer-base.txt`(`e28d64d`, F08을 병합한 `main`)
**기준선**: `CLAUDE.md`의 값(테스트 파일 200개, 6,572 통과, 3 건너뜀, `pnpm test` 약 156초)을 관문에 적었다. 리드가 단계 0에서 `pre`를 겹치지 않게 돌려 확인하고, 다르면 관문의 `BASE`와 이 줄을 고친다
**리드의 답**: `docs/handoff/web-viewer-pending-spec.md`의 P-01~P-06(2026-12-02. P-03은 2회차에 고쳐졌다). 이 계획은 그 답을 따른다(6장 "스펙에서 걸린 것")
**상태**: ⏳ 계획 (리뷰 3회차 전)

스펙과 분석이 다르면 스펙을 따른다. 분석에서 지금도 쓰는 것은 1장(시제품이 돌린 것), 3장(통합 사실. 아래 2장 "계획에서 정한 것"으로 옮겼다), 4장(코어의 공개 이름과 시험이 다시 쓸 것), 5장(예제의 숫자), 7장(위험)이다. 이 계획은 스펙의 규칙을 다시 적지 않는다. 구현자는 FR·AC 번호와 부록의 절로 스펙을 찾아 읽는다.

**범위(D-08)**: 스펙 10장의 "덜어낼 것"을 하나도 덜지 않는다. 스펙 전체(FR-01~FR-21)를 만든다. 단계는 스펙 10장의 여섯 단계를 따르되, 한 구현 세션(약 1~1.5일)에 끝나고 혼자 리뷰할 수 있게 나눴다(4장). 스펙의 단계와의 대응: 스펙 1 → 단계 1, 스펙 2 → 단계 2·3, 스펙 3 → 단계 4·5, 스펙 4 → 단계 6·7, 스펙 5 → 단계 8, 스펙 6 → 단계 9·10.

**구현자 규칙. 다음을 만나면 한쪽을 골라 구현하지 않고 멈추고 리드에게 묻는다**:

1. 스펙의 두 글이, 또는 글과 AC가, 또는 본문과 부록이 서로 맞지 않는다(아래 6장 "스펙에서 걸린 것"에 이미 적은 것은 거기 적은 답을 따른다).
2. 결과(화면의 글과 `data-testid`, `window.__erd`가 돌려주는 값, 주소, 기억하는 값의 모양, 상태의 전이, 알림 띠의 종류, 좌표와 크기, 서비스 워커의 캐시와 목록)가 달라지는 경우를 스펙이 정하지 않았다. 해석 하나로 결과가 바뀌면 그 해석은 리드가 정한다.
3. 구현의 출력이 스펙의 수(부록 B의 표, 부록 E의 좌표·높이, AC-01·AC-18~AC-20의 값, 부록 G.1의 기대)와 다르다. 스펙을 고치지 않는다. 원인을 적어 리드에게 넘긴다.
4. 스펙(`docs/specs/web-viewer.md`, `docs/specs/web-viewer-appendix.md`), 분석 보고서, `packages/core/`·`packages/cli/`·`packages/mcp/`(한 글자도. AC-27), `format/`, `spikes/`를 고쳐야 통과한다. **구현자는 이것들을 어떤 경우에도 고치지 않는다**(스펙에 답을 옮기는 것은 리드의 일이다. 4장 10.0). `spikes/`는 추적되지 않는 폴더다. 읽지도 쓰지도 스테이징하지도 않는다(해시가 `docs/handoff/web-viewer-spikes-before.sha256`에 있다).
5. 앞 기능의 테스트(`docs/handoff/web-viewer-prior-tests.list`의 204개)를 고쳐야 통과한다.
6. 의존성을 더해야 한다(FR-01의 목록 밖. `globals`, `fake-indexeddb`, `jsdom`, `vite-plugin-pwa`, `idb-keyval`, `elkjs`, `isomorphic-git`은 더하지 않는다).
7. React Flow 13.0.3, happy-dom 21, Playwright 1.65가 분석 3장·스펙 2장과 다르게 돈다(예: `ViewportPortal`의 좌표, `onlyRenderVisibleElements`의 동작, `getInstallabilityErrors`의 값, CDP `Storage.clearDataForOrigin`의 동작).

리드의 답은 `docs/handoff/web-viewer-pending-spec.md`에 번호를 붙여 모은다(F08의 `mcp-server-pending-spec.md`와 같은 꼴: 항목마다 자리(FR·AC·부록), 답, 물은 단계). 답은 받은 때부터 스펙의 일부로 따른다. **스펙 파일에 옮기는 것은 단계 10의 첫 일(10.0)이고 리드가 한다**: 리드의 커밋 하나가 답과 승인한 AC 좁히기만 본문·부록에 옮기고, 리드가 `web-viewer-spec.txt`를 그 커밋으로 다시 고정한 뒤 관문 10을 다시 돈다. 관문은 언제나 고정한 커밋과 견주며 스펙의 변경을 통째로 허용하는 길은 없다. 구현자는 답을 받으면 그 항목 번호를 7장 "멈추고 물은 것"에 적는다.

스펙이 열어 둔 **결과를 바꾸지 않는 세부**(내부 모듈의 나눔, 함수의 이름, 상태 저장소 안의 필드 이름, 테스트 글의 이름)는 구현자가 한 가지로 정해 7장 "정한 세부"에 적는다. 이 계획이 미리 정한 것은 2장의 표다. **테스트 파일의 이름을 바꾸거나 더하면** 관문의 파일 표와 AC 표(5장)도 바꿔야 하므로 리드에게 알린다.

**작업 규칙**: `git add -A`, `git add .`, `git commit -a`, `git clean`을 쓰지 않는다. 스테이징은 경로를 하나씩 적는다(단계마다 적은 경로. 폴더 하나를 통째로 적을 때는 그 폴더 아래가 모두 이 단계의 것인지 `git status --short <폴더>`로 먼저 본다). 단계마다 커밋 하나이고 영어 명령형이다. push와 PR은 리드가 한다. 비공개 프로젝트의 이름, 경로, 스키마를 어떤 파일(테스트, 커밋 글, 이 계획의 7장)에도 적지 않는다. `packages/web`에 로컬 경로(`/home/…`, `/Users/…`, 드라이브 문자 경로)와 `spikes`라는 글을 쓰지 않는다(관문의 7이 `packages/web` 전부와, 루트 설정 파일은 기준 커밋에 견줘 **더한 줄**을 본다. 시험의 문자열에 `C:\x` 같은 꼴이 필요하면 글자를 이어 붙여 만든다. P4의 `summarize`를 옮길 때 출처 주석에 `spikes/`를 적지 않는다). 테스트의 임시 폴더는 `os.tmpdir()` 아래에 `mkdtemp`로 만들고 끝나면 지운다.

**이 컴퓨터의 제약**: `pnpm test`는 약 2분 40초다. 무거운 일(코어의 `*.perf.test.ts`, MCP의 `large.test.ts`·`bin.test.ts`, `pnpm test:e2e:perf`, 리뷰어의 전체 테스트)을 관문 실행과 겹치지 않는다(관문의 0이 다른 vitest·playwright 프로세스를 보면 멈춘다). 포트 4310(개발 서버)과 4311(미리보기, Playwright의 `webServer`)은 `strictPort`라 관문 전에 비어 있어야 한다(관문의 0이 `ss -Htln`으로 본다. 이 WSL에서는 `/dev/tcp`로 붙어 보면 멎는다. 아래와 같은 원인이다). `pnpm test:e2e`가 시험 전에 약 2분 기다릴 때가 있다(분석 3.6의 "첫 실행 2.3분"). 원인은 이 WSL(`networkingMode=mirrored`)이 한동안 아무도 듣지 않은 `127.0.0.1` 포트로 간 SYN을 RST 없이 버려, Playwright가 서버를 띄우기 전에 4311이 비었는지 붙어 보는 것이 커널의 SYN 재시도(`tcp_syn_retries=6`, 127초)를 다 기다리는 것이다(단계 1 리뷰가 재현. 7장 "시간"). 시험 파일이나 브라우저와 상관없고 CI 러너와도 무관하다(닫힌 포트에 RST를 준다). 시험의 한도는 늘리지 않는다. 이 컴퓨터에서 줄이려면 `sudo sysctl -w net.ipv4.tcp_syn_retries=2`(약 7초)이고, 방금 쓴 포트는 잠시 바로 거부되므로 곧바로 다시 돌리면 몇 초다.

## 1. 요구사항 요약

| 요구사항 | 내용 | 단계와 테스트 |
| --- | --- | --- |
| FR-01 | 패키지, 의존성, 스크립트, Vite·TS·ESLint·Prettier·Vitest·Playwright 설정, CI `e2e` | 1(`package`, `boot`, PW `boot`). 관문의 8이 설정을 본다 |
| FR-02 | 브라우저 어댑터, 경로, 한도, `probeRoot` | 2(`path`, `handle-fs`, `probe`, PW `adapter`) |
| FR-03 | 여는 길 넷, 기억, 권한, 공용 사전의 띠 | 3(`open`, `StartScreen`. `reopen-folder` → 파일 층의 `requestReadAccess`까지), 4(`controller`, `notices`), 5(PW `reopen`, `dictionary`), 4(PW `drop`) |
| FR-04 | 예제 번들과 열기 | 2(`example-bundle`), 3(`open`), 4(`controller`), 7(PW `example`) |
| FR-05 | 시작 화면과 안내 화면 | 3(`StartScreen`, PW `unsupported`) |
| FR-06 | 모델 고르기·읽기·보이기·전환, IDEF1X 띠 | 4(`controller`), 5(PW `models`) |
| FR-07 | 감시, 거르기, `errored`, 훑기, 모으기, 다시 읽기, 한도, 같으면 그대로, 남는 것, 폴더를 잃음 | 3(`watch`, `signals`), 4(`reload`), 8(PW `watch`) |
| FR-08 | 상태, 기억, 세대, 다른 폴더를 열 때 | 4(`generation`, `memory`, `controller`), 5(`generation`의 G1 주소 단언) |
| FR-09 | 주소 | 5(`url`, `reveal`), 8(PW `url`) |
| FR-10 | 화면 틀, 상단 바, 알림 띠 | 5(`Shell`, `TopBar`, `Notices`), 8(오른쪽 패널의 너비 조절) |
| FR-11 | 트리, 스키마 필터, 목록, 통합 검색 | 5(`tree`, `filter`, `search`, `LeftPanel`, PW `tree`), 7(PW `filter`), 8(PW `search`) |
| FR-12 | 탭 줄, 상자, 자리, 머리, 속성 줄, 선택 | 6(`nodes`, `types`, `grid`), 7(`TabBar`, PW `canvas`·`example`) |
| FR-13 | 관계선, 끝 기호, 서브타입, 범례 | 6(`routes`, `markers`, `subtype`), 7(PW `canvas`·`structure`) |
| FR-14 | React Flow 설정, 관계선 층, 단계, 미니맵, 화면 맞춤, 탭의 뷰포트, 드러내기 | 5(`reveal`의 탭·이름·필터), 6(`cull`), 7(`viewport`, PW `structure`), 8(PW `url`·`search`의 목록·검색·주소 세 길) |
| FR-15 | 오른쪽 패널(속성 탭, 속성 표, 키·관계 목록, 검증 탭) | 8(`RightPanel`, `IssuesTab`, PW `broken`) |
| FR-16 | 상태 화면, 명암, 키보드, 크기, 글 | 3(시작·안내), 8(`Screens`, `contrast`, `testids`, PW `a11y`) |
| FR-17 | 매니페스트, 서비스 워커, 버전 | 9(`pwa-build`, PW `pwa`) |
| FR-18 | `window.__erd` | 4(`debug`. `view()`는 단계 6까지 임시), 6(`view()`) |
| FR-19 | 경계 검사 | 2(`boundary`. 단계 3부터 상태·화면은 파일 층의 중립 이름만. 2장 17), 관문 10의 이름 뒷받침 검사 |
| FR-20 | 테스트 전부 | 1~9. 성능은 9(PW `perf`), `agent-browser`는 리드(단계 10 뒤), 사람은 부록 H |
| FR-21 | 문서 | 10 |

DB 스키마와 HTTP API는 없다. 화면 요구사항은 FR-05·FR-10~FR-16과 Design System이다.

### 수용 기준과 단계

AC 하나는 단계 하나에서 닫는다. "먼저"는 그 단계 전에 그 AC의 일부를 미리 보는 테스트다. 테스트 파일은 `packages/web/` 아래다(`src/…`는 Vitest, `e2e/…`는 Playwright 프로젝트 `e2e`, `perf.spec`은 프로젝트 `perf`). `describe`는 한국어, `test`는 영어다. **AC를 보는 테스트는 이름(조상 `describe`와 `test`를 이은 것)에 `AC-<nn>`을 담는다.** `AC-<nn>`은 아래 표의 둘째 칸에 적힌 파일에만 단다. 관문은 **그 AC에 적힌 파일마다** 이름에 그 번호를 담은 통과 테스트가 하나 이상인지 보고(AC-14는 `structure.spec` 5개, AC-29는 `generation.test` 8개, AC-28은 `url.spec` 3개·`search.spec` 5개), `packages/web`의 다른 테스트 파일에 `AC-<nn>`이 붙어 있으면 실패한다(5장). 코어·CLI·MCP 테스트의 같은 번호는 세지 않는다.

| AC | 테스트 파일 | 먼저 | 닫는 단계 | 그 밖에 닫는 사람 |
| --- | --- | --- | --- | --- |
| AC-01 | `src/view/nodes.test.ts`, `e2e/example.spec.ts` | 6(`nodes`) | 7 | 리드 AB S1 |
| AC-02 | `src/state/memory.test.ts`, `e2e/models.spec.ts` | 4(`memory`) | 5 | |
| AC-03 | `src/view/tree.test.ts`, `e2e/tree.spec.ts` | | 5 | 리드 AB S2 |
| AC-04 | `src/view/filter.test.ts`, `e2e/filter.spec.ts` | 5(목록·검색·트리의 수) | 7 | |
| AC-05 | `e2e/pwa.spec.ts` | | 9 | CI `e2e`의 첫 실행(스펙 7장 5. 좁히면 4장 10.0의 절차) |
| AC-06 | `e2e/pwa.spec.ts`(P-03의 두 사례 모두) | | 9 | |
| AC-07 | — | | 10 뒤 | **사람 H4**(리드가 사용자와) |
| AC-08 | `e2e/drop.spec.ts` | | 4 | |
| AC-09 | `src/ui/StartScreen.test.tsx`, `e2e/reopen.spec.ts` | 3(`StartScreen`: 진짜로 이은 `reopen-folder` → `requestReadAccess`) | 5 | |
| AC-10 | — | | 10 뒤 | **사람 H1, H2** |
| AC-11 | `src/fs/watch.test.ts`, `src/state/signals.test.ts`, `src/state/reload.test.ts`, `e2e/watch.spec.ts` | 3(`watch`, `signals`), 4(`reload`) | 8 | 리드 AB S5 |
| AC-12 | `src/boundary.test.ts` | | 2(자동 몫) | 리드: 모든 PW·AB가 세 길로 들어가는지 단계 10 뒤 확인 |
| AC-13 | `e2e/perf.spec.ts`(프로젝트 `perf`) | | 9 | 리드가 잰 값을 결정 기록에 |
| AC-14 | `e2e/structure.spec.ts`(다섯 테스트: 가~마) | 6(`cull`) | 7 | |
| AC-15 | `src/state/url.test.ts`, `src/state/reveal.test.ts`, `e2e/url.spec.ts` | 5(`url`, `reveal`) | 8 | 리드 AB S6 |
| AC-16 | `src/ui/StartScreen.test.tsx`, `e2e/unsupported.spec.ts` | | 3 | |
| AC-17 | `src/fs/handle-fs.test.ts`, `e2e/adapter.spec.ts` | | 2 | |
| AC-18 | `src/view/nodes.test.ts`, `e2e/canvas.spec.ts` | 6 | 7 | 리드 AB S3, 디자인 리뷰 |
| AC-19 | `src/view/nodes.test.ts`, `e2e/canvas.spec.ts` | 6 | 7 | 리드 AB S3 |
| AC-20 | `src/view/ghosts.test.ts`, `e2e/canvas.spec.ts` | 6(`ghosts`), 7(바깥 상자의 선택) | 8(주제영역 링크) | |
| AC-21 | `src/view/search.test.ts`, `e2e/search.spec.ts` | 5(`search`) | 8 | 리드 AB S4 |
| AC-22 | `src/state/controller.test.ts`, `e2e/broken.spec.ts` | 4(`controller`) | 8 | |
| AC-23 | `src/state/notices.test.ts`, `e2e/dictionary.spec.ts` | 4(`notices`) | 5 | 사람 H5 |
| AC-24 | `src/state/reload.test.ts`, `src/ui/Screens.test.tsx`, `e2e/watch.spec.ts` | 4(`reload`) | 8 | |
| AC-25 | `src/ui/testids.test.tsx`, `src/ui/contrast.test.ts`, `e2e/canvas.spec.ts`, `e2e/a11y.spec.ts` | 3·5·7(구성요소마다) | 8 | 리드 디자인 리뷰 |
| AC-26 | `src/boundary.test.ts` | | 2 | |
| AC-27 | 관문 `stage=10`(코어·CLI·MCP가 기준과 같음. 3), CI `check` | 단계마다 | 10 | CI |
| AC-28 | `src/state/reveal.test.ts`, `e2e/url.spec.ts`(주소 셋), `e2e/search.spec.ts`(목록·검색 다섯) | 5(`reveal`) | 8 | |
| AC-29 | `src/state/generation.test.ts`(G1~G8 여덟. G1의 주소 단언은 단계 5에 하나 더) | | 4 | |
| AC-30 | `src/pwa-build.test.ts`, `e2e/pwa.spec.ts` | | 9 | |

**사람이 닫는 것**(부록 H, 병합 전): AC-07(H4), AC-10(H1, H2), 그리고 H3(편집기와 `git checkout`의 반영. AC-11의 실제 확인), H5(공용 사전. AC-23의 실제 확인). 리드가 사용자에게 부탁하고 결과를 결정 기록에 적는다. **리드의 `agent-browser`**(부록 G.1 S1~S8, 개발 서버 4310)와 **디자인 리뷰**(Design System 대조, S3의 찍은 화면)는 단계 10 뒤 병합 전에 리드가 한다. 그 결과가 고칠 것을 내면 "Address the design review" 커밋으로 넣고 관문 10을 다시 돈다.

## 2. 분석 보고서 반영과 설계

분석에서 가져온 것: 설계 권고 `none`(10장) → 화면·상태·기하·시험은 스펙 그대로다. 통합 사실(3장) → 아래 "계획에서 정한 것" 3~9와 단계 1. 위험(7장) → 6장. 시제품의 사본(`docs/reference/web-viewer-analysis/web/`)은 **참고만** 한다. 베끼더라도 스펙에 맞게 다시 쓰고(시제품은 스펙의 일부만 옮긴 것이다), 그 폴더의 파일을 저장소에 그대로 두지 않는다.

### 재사용할 코드

| 대상 | 위치 | 쓰는 곳 |
| --- | --- | --- |
| `findModels`, `loadModel`, `validateModel`, `resolveType`, `FileNotFoundError`, 타입(`FileSystemAdapter`, `FileEntry`, `ReadonlyModel`, `Issue`, `Side`, `Scope`, `LayoutData` 등) | `@erdmaker/core`(공개 이름만. `packages/core/src/index.ts`) | 제품 코드 전부. `resolveType`은 `src/view/`의 `typeText` 하나만 부른다(부록 E.1) |
| `createMemoryFileSystem` | `@erdmaker/core` | 단위 시험의 바탕(다시 읽기, 세대, 컨트롤러) |
| `importDdl`, `serializeModel` | `@erdmaker/core`(시험에서 `dist`로) | 363 테이블 픽스처(PW `filter`, `search`, `structure`, `perf`) |
| `syntheticSchema`, `syntheticDdl`, `SYNTHETIC_SEED` | `packages/core/src/testing/ddl-import/synthetic.ts`(상대 경로. 가져오는 것이 없다) | PW 도우미 `e2e/support/big.ts`, 단위의 스키마 둘 모델 |
| `exampleFiles` | `packages/core/src/testing/example.ts`(Node 전용) | 단위 시험의 예제(`src/testing/example.ts`가 감싼다), `example-bundle.test.ts`의 견줌 |
| `normalizePath`와 표본 15줄 | `packages/core/src/fs/path.ts`, `path.test.ts` | `src/fs/path.test.ts`가 가져와 견준다(FR-19가 허용. 표본은 옮겨 적는다) |
| Node 어댑터의 한도와 문구 | `packages/core/src/node/fs.ts` 47~82행 | `src/fs/path.ts`의 한도(옮겨 적는다) |
| 경계 검사의 틀(TypeScript 파서로 import 세기) | `packages/mcp/src/boundary.test.ts` | `src/boundary.test.ts`(베낀다) |
| CDP 끌어놓기, 정적 서버 | `docs/reference/web-viewer-analysis/web/e2e/support/drop.ts`, `static.ts` | `e2e/support/drop.ts`, `e2e/support/static.ts`(다시 쓴다) |
| 측정 입력과 `summarize` | `docs/reference/web-viewer-p4/canvas-perf/bench.mjs`, `trace.mjs` | `e2e/perf/`(옮긴다. 출처 주석에 경로를 적지 않는다) |
| 관계선 층의 원형 | `docs/reference/web-viewer-rf-edge-check/src/main.jsx` 296~370행 | `src/ui/canvas/RelationshipLayer.tsx`(다시 쓴다) |
| SW 도우미, 예제 플러그인 | `docs/reference/web-viewer-analysis/web/sw-build.ts`, `vite.config.ts`, `public/sw.js` | `build/sw.ts`, `build/example.ts`, `public/sw.js`(다시 쓴다) |

### 계획에서 정한 것

| # | 항목 | 고른 것 | 이유 |
| --- | --- | --- | --- |
| 1 | 폴더 | FR-01의 다섯(`src/fs/`, `src/state/`, `src/view/`, `src/ui/`, `src/debug.ts`)에 더해: `src/testing/`(단위 시험 도우미. 제품 코드가 가져오지 않는다. `boundary.test.ts`가 본다), `src/test-setup.ts`(16), `build/`(Vite 플러그인이 부르는 Node 모듈: `example.ts`, `sw.ts`), `public/`, `e2e/`와 `e2e/support/`, `e2e/perf/`. 가짜 핸들은 스펙대로 `src/fs/testing/fake-handle.ts` | AC-30의 시험이 `vite.config.ts`를 가져오면 플러그인까지 딸려 온다(분석 3.5). `build/`는 `tsconfig.json`의 `include`(`src`)에 들지 않아 화면의 빌드에 끼지 않는다 |
| 2 | 상태의 틀 | zustand의 `createStore`(vanilla) 하나에 부록 F의 `state()`가 요약하는 값을 둔다. 상태를 바꾸는 일(폴더 열기, 모델 고르기, 다시 읽기, 기억 쓰기, 세대)은 **컨트롤러**(`src/state/controller.ts`의 `createController(deps)`)가 맡고, React는 선택자로 구독만 한다. 컨트롤러가 받는 `deps`: `kv`(부록 C의 `KeyValueStore`), `win`(`isSecureContext`, `location`, `history`, `addEventListener`. 파일 API의 속성은 읽지 않는다), `doc`(`visibilityState`, 이벤트), `clock`(`setTimeout`·`clearTimeout`·`now`), `frames`(두 프레임을 기다리는 함수), 그리고 **파일 층 `files`**(기본값은 모두 `src/fs/`가 내보내는 것: `isSupported(win)`, `pickFolder(win)`, `folderFromDrop(items)`, `queryReadAccess(handle)`, `requestReadAccess(handle)`, `getOpfsRoot()`, `openOpfs(name)`, `copyExample(json, root)`, `probeRoot(root)`, `fsFor(handle)`(= `createHandleFileSystem`), `watch`(= `watchFolder`)), `fetchExample()`. 컨트롤러는 `dispose()`를 가진다: 감시를 멈추고, `win`·`doc`에 건 듣는 것을 모두 떼고, 예약한 일(모으기, 훑기, 기억 쓰기, 300 ms 다시 읽기)을 모두 물린다 | 단위 시험이 모든 바깥(시계, 문서, 핸들, IndexedDB, 감시)을 대역으로 바꾼다(부록 I.2). React 밖의 `window.__erd`, 주소, 감시가 같은 저장소를 본다(결정 2). 파일 API의 이름은 `src/fs/` 안에만 있다(17). `dispose()`는 시험의 정리(16)가 쓴다 |
| 3 | 단위 시험의 어댑터 | 컨트롤러 시험의 어댑터는 `@erdmaker/core`의 `createMemoryFileSystem`(빌드한 코어) 위에 둔다. 코어 원본의 `testing/` 도우미가 만든 어댑터를 컨트롤러에 주지 않는다. 미룬 약속 어댑터(`src/testing/deferred-fs.ts`)는 그 위를 감싼다 | 코어 원본과 빌드가 각각 `FileNotFoundError`를 가져, 원본의 어댑터가 던진 것을 빌드의 `loadModel`이 `instanceof`로 알아보지 못한다(F08 계획 2장 5) |
| 4 | 시간 | 단위 시험은 `vi.useFakeTimers()`를 쓰지 않고 `deps.clock`에 가짜 시계(`src/testing/clock.ts`: `advance(ms)`가 차례로 울린다, `pending()`이 남은 예약 수)를 준다. 두 프레임도 대역(`frames`)이다 | 부록 I.3의 `T + 2,999`·`T + 3,000`·`T + 3,299`·`T + 3,300` 같은 경계를 흔들림 없이 본다. zustand·React가 실제 타이머를 쓰는 것과 섞이지 않는다 |
| 5 | 캔버스와 구성요소 시험 | 구성요소 시험(`*.test.tsx`)은 캔버스를 그리지 않는다: `src/ui/canvas/Canvas.tsx`를 `vi.mock`으로 `<div data-testid="canvas-stub">`로 바꾼다. 부록 D에서 확인이 "PW"인 것은 구성요소 시험이 단언하지 않는다 | 스펙 FR-20 "캔버스는 여기서 그리지 않는다(자리만 대역)" |
| 6 | 전체 탭의 값(P-04) | 상태·기억·`state().tabs`·`view().tab`에서 **전체** 탭은 `'*'`이다. 주소는 `/all`, `data-testid`는 `tab-all`·`tree-all`. 영역 ID `all`(가져오기로 생긴 것)은 `'all'`, `tab-area-all`, `/area/all`이다 | P-04. 둘이 섞이지 않게 바꾸는 곳을 `src/state/url.ts`와 `data-testid` 만드는 도우미 둘로 모은다 |
| 7 | `adapter.spec`이 어댑터를 부르는 길(P-01) | 시험이 Vite의 `build()` API(루트 devDependency `vite`. 새 의존성이 아니다)로 `src/fs/handle-fs.ts`를 IIFE 하나로 묶어(`e2e/support/adapter-bundle.ts`, 시험이 돌 때 임시 폴더에) `page.addScriptTag({ content })`로 미리보기 페이지에 넣고 `globalThis.__adapterUnderTest`로 부른다. `dist`에는 들지 않는다. `__erd`에 더하지 않는다 | P-01. 같은 원본(`createHandleFileSystem`)을 묶으므로 AC-12의 "다른 어댑터 구현이 `src`에 없다"와 어긋나지 않는다 |
| 8 | 첫 화면의 시간(AC-13, P-02) | 컨트롤러가 모델을 다 읽고 상태에 적는 때 `performance.mark('erd:model-loaded')`, 캔버스가 노드를 측정한 뒤 두 프레임 뒤에 `performance.mark('erd:canvas-ready')`를 남긴다(모든 빌드. 단계 7에서 둘 다 넣는다). `perf.spec`(단계 9)은 같은 두 이름 사이를 잰다. 이름은 이 둘뿐이고 바꾸지 않는다(관문 10이 원본과 빌드에서 본다) | P-02. 사용자에게 보이는 결과는 바뀌지 않는다 |
| 9 | 설정의 세부 | `vite.config.ts`: `build.chunkSizeWarningLimit: 1000`(코드 나누기를 하지 않는다). `playwright.config.ts`: `reuseExistingServer: false`, `retries: 0`, `forbidOnly: !!process.env.CI`, `timeout: 60_000`, `outputDir: 'test-results'`, 리포터 `list`. 프로젝트 `perf`는 파일 하나(`perf.spec.ts`)라 기본 설정에서도 작업자 하나로 돈다. `workers`를 프로젝트에 적는 것이 타입에서 막히면(시제품이 `as never`로 넘겼다) 적지 않고 파일 안에서 `test.describe.configure({ mode: 'serial' })`로 둔다. ESLint의 `public/sw.js` 블록은 전역을 손으로 적는다(`self`, `caches`, `fetch`, `Request`, `Response`, `URL`, `console`. `globals` 패키지를 더하지 않는다). 기준에 있는 `globalIgnores`의 `'spikes/**'`는 그대로 둔다(새로 더하는 줄에는 `spikes`를 쓰지 않는다). SW 틀의 자리 표시는 글자 `'__ERDMAKER_VERSION__'`, `'__ERDMAKER_FILES__'`다(식별자로 두면 `no-undef`. 분석 3.4). 어댑터가 잡아서 다른 오류로 던질 때는 `new Error(…, { cause })`(`preserve-caught-error`) | 분석 3.4~3.6 |
| 10 | 예제 JSON | `build/example.ts`의 `exampleJson(dir)`이 `format/v0/examples/shop` 아래 파일을 모두 읽어 경로의 코드 단위 순으로 `{ 경로: 글 }`을 낸다(Node `readFileSync(…, 'utf8')`. BOM을 떼지 않는다). 개발 서버는 미들웨어로 `/example-shop.json`, 빌드는 `emitFile`로 `example-shop.json` | FR-04. 분석 3.5에서 두 길을 확인했다 |
| 11 | 서비스 워커의 등록 | `src/pwa.ts`의 `registerServiceWorker()`가 `import.meta.env.PROD`일 때만 `navigator.serviceWorker.register('./sw.js')`. 실패는 조용히 넘긴다(`console.warn` 한 줄) | FR-17. `navigator.serviceWorker`는 FR-19의 금지 목록에 없다 |
| 12 | 기억의 저장소 | `src/state/kv.ts`에 인터페이스와 메모리 구현(`createMemoryKeyValueStore`. 단위 시험이 쓴다). IndexedDB 구현은 `src/fs/idb.ts`의 `createIdbKeyValueStore()`(DB `erdmaker` 버전 1, 저장소 `kv`). 열기가 거부되면 `get`은 `undefined`, `put`은 아무것도 하지 않는다 | 부록 C "IndexedDB를 못 쓰면 기억 없이 돈다". `indexedDB`는 `src/fs/`에만(FR-19) |
| 13 | 감시와 모으기의 나눔 | `src/fs/watch.ts`의 `watchFolder(root, onSignal, deps)`는 **신호를 내는 것**까지(감시·거르기·`errored`·훑기·서명. 종류를 `onKind('observer'\|'polling'\|'off')`로 알린다). **모으기**(300 ms, 가장 길게 2초, 다시 읽는 동안 온 신호의 줄 세우기, `visibilitychange`·`focus`)는 `src/state/signals.ts`의 `createSignalCollector(deps)`다. 둘 다 멈추는 함수를 돌려준다 | 파일 API는 `src/fs/`, 시간 규칙은 `src/state/`에 있어 FR-19와 시험이 각각 닫힌다 |
| 14 | `pnpm test`에 더하는 시간 (목표) | +15초 이하. 웹의 단위·구성요소 시험은 메모리 어댑터와 예제(29 파일)만 쓴다. 363 테이블은 PW에서만 쓴다(단위의 검색 한도 시험은 합성 엔터티 60개를 손으로 만든다) | `pnpm test`는 이미 약 2분 40초다 |
| 15 | PW의 픽스처 | 363 테이블 모델은 시험 안에서 만든다(`e2e/support/big.ts`: `syntheticDdl(syntheticSchema(SYNTHETIC_SEED, 363, schemas), 'postgresql')` → `importDdl(…, { modelId: 'big', modelName: 'big', subjectAreas: false })` → `serializeModel`). 파일을 저장소에 두지 않는다. OPFS에 쓰는 것은 `page.evaluate`가 `navigator.storage.getDirectory()`로 한다(시험 코드이므로 FR-19의 대상이 아니다) | 분석 2장 3, 4.3 |
| 16 | 시험의 정리 | `src/test-setup.ts`를 `vitest.config.ts`의 `web-dom` 프로젝트 `setupFiles`(`['packages/web/src/test-setup.ts']`)에 둔다. 내용은 `afterEach(() => cleanup())`(`@testing-library/react`의 `cleanup`, `vitest`의 `afterEach`) 하나다. 그 밖에 **시험마다** 새 저장소(`createAppStore`)와 새 컨트롤러·가짜 시계·가짜 문서를 만들고(파일의 꼭대기나 `beforeAll`에서 만들어 나눠 쓰지 않는다), 그 시험의 `afterEach`(또는 시험 끝)에서 컨트롤러의 `dispose()`, 감시·모으기의 멈추기, 구독 해제를 부른다. 컨트롤러를 쓰는 시험 파일은 정리 뒤 `clock.pending()`이 0이고 가짜 문서에 남은 듣는 것이 0인지 한 번 단언한다. `unit` 프로젝트(`*.test.ts`)도 같은 규칙이다(그쪽은 DOM이 없어 `cleanup`만 빠진다). `test-setup.ts`는 `tsconfig.json`의 `exclude`에 두고 제품 코드가 가져오지 않는다(`boundary.test.ts`) | 구성요소 시험에서 DOM·구독이 남으면 겹친 역할 조회나 늦은 상태 갱신으로 순서에 따라 실패한다(계획 리뷰 1회차 7) |
| 17 | 파일 층의 중립 이름(FR-19) | FR-19의 열하나(`showDirectoryPicker`, `getAsFileSystemHandle`, `getFileHandle`, `getDirectoryHandle`, `createWritable`, `removeEntry`, `FileSystemObserver`, `navigator.storage`, `queryPermission`, `requestPermission`, `indexedDB`)는 `src/fs/` 안의 원본에만 쓴다. `src/fs/`가 바깥에 내보내는 함수·타입·필드의 이름에는 그 낱말이 들지 않는다: 권한은 `queryReadAccess(handle)`·`requestReadAccess(handle)`, OPFS 뿌리는 `getOpfsRoot()`, 지원 판정은 `isSupported(win)`, 고르기는 `pickFolder(win)`, 끌어놓기는 `folderFromDrop(items)`. `src/state/`·`src/ui/`·`src/debug.ts`는 이 이름만 가져오고, 가져오기 구문·변수·주석·문자열에도 열하나를 쓰지 않는다(`boundary.test.ts`는 글자로 본다). 시험 파일(`*.test.ts(x)`)과 `src/testing/`·`src/fs/testing/`은 FR-19의 대상이 아니다 | 계획 리뷰 2회차 1. 경계 검사의 예외를 늘리지 않는다 |

### 제약

- **코어·CLI·MCP를 고치지 않는다**(결정 8, AC-27). 필요한 것이 공개되지 않았으면 옮겨 적고(경로 정규화, 한도) 시험으로 묶는다.
- **기대값은 스펙에서 온다.** 좌표, 높이, 줄, 문구, 주소의 표는 스펙과 부록, 분석 5장에서 옮겨 적는다. 제품 코드의 출력을 붙여 넣지 않는다.
- **테스트를 먼저 쓴다.** 단계마다 테스트를 쓰고 구현 전에 실패를 본다. 쓰자마자 통과하는 것은 "깨뜨려 확인할 것"으로 실패를 본다.
- **단계의 테스트는 그 단계까지 있는 것만 단언한다.** 뒤 단계가 바꿀 임시 동작(7장 "임시 동작")을 단언하지 않는다. 단언이 뒤 단계의 기능(예: 주소)에 기대면 그 단언은 그 기능이 생기는 단계에서 더한다(예: G1의 주소 단언은 단계 5).
- **시험은 서로 상태를 나누지 않는다**(2장 16).
- **파일 API의 이름은 `src/fs/` 안에만**(2장 17).
- **화면의 글은 한국어, 코어의 문구는 그대로**(검증 탭의 문구는 영어).
- 예제 폴더(`format/v0/examples/shop`)에 쓰지 않는다. 끌어놓기 시험은 임시 폴더의 사본을 쓴다.
- 정렬은 코드 단위 순뿐이다(`localeCompare`를 쓰지 않는다).
- `src`의 원본은 코어에서 `@erdmaker/core`만 가져온다. `node:*`는 `build/`, `vite.config.ts`, 시험만.

### 리뷰 방식

F08과 같다. 단계 N의 리뷰는 단계 N+1의 구현과 함께 한다. 리드가 `git worktree add <폴더> <단계 N의 커밋>`으로 뗀 폴더에서, 리뷰어가 `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm exec vitest run --project unit --project web-dom packages/web`, `pnpm lint`를 돌린다(단계 1부터는 `pnpm exec playwright test -c packages/web --project=e2e`도. 뗀 폴더에서 4311을 쓰므로 주 폴더의 관문과 같은 때 돌리지 않는다). 리뷰어는 스펙만 보고 기대값을 먼저 적고, 자기가 고른 변이를 넣어 테스트가 잡는지 본다. 지적은 "Address the phase N review" 커밋으로 단계 N+1의 커밋과 따로 넣는다.

- 뗀 폴더에는 `docs/handoff/`가 없다(올리지 않는 폴더). 관문 스크립트는 주 작업 폴더에서만 돈다.
- 리뷰어의 전체 테스트와 구현자의 관문을 같은 때 돌리지 않는다.
- 독립 리뷰 대상: 단계 2(부록 A의 줄마다. 리뷰어가 가짜 핸들과 진짜 OPFS의 답을 따로 견준다), 단계 4(세대. 리뷰어가 부록 I.2의 여덟을 스펙만 보고 다시 적어 견준다), 단계 6(기하. 리뷰어가 부록 E.4의 예와 AC-01·AC-18~AC-20의 수를 코어로 따로 계산한다. 분석의 `geo.mjs`를 써도 된다), 단계 9(서비스 워커의 버전과 `cache: 'reload'`).

## 3. 영향 분석 (Dry-Run)

### 전체 위험도: 🟡 중간

새 코드가 대부분이고 `packages/web` 밖의 제품 코드는 바뀌지 않는다. 중간인 까닭: 새 의존성이 많다(잠금 파일에 이름@판 88개. 분석 3.1), 루트 설정 일곱 파일(`package.json`, `pnpm-lock.yaml`, `vitest.config.ts`, `eslint.config.js`, `.github/workflows/ci.yml`, `.gitignore`, `.prettierignore`)을 단계 1에서 고친다, CI에 브라우저 작업이 처음 생긴다(돌려 보지 않았다), 서비스 워커는 배포 뒤 옛 캐시를 남길 수 있다(AC-30이 막는다). DB, 인증, API 제거는 없다. 사용자의 폴더에는 쓰지 않는다(예제의 OPFS 복사만).

### 만드는 파일 (`packages/web/` 아래)

| 파일 | 위험 | 단계 |
| --- | --- | --- |
| `tsconfig.test.json`, `vite.config.ts`, `playwright.config.ts`, `src/main.tsx`, `src/ui/App.tsx`, `src/styles.css`, `src/test-setup.ts`, `src/package.test.ts`, `src/ui/boot.test.tsx`, `e2e/boot.spec.ts` | 🟡 | 1 |
| `src/fs/{dom.d.ts,path.ts,handle-fs.ts,probe.ts,idb.ts}`, `src/fs/testing/fake-handle.ts`, `src/state/kv.ts`, `build/example.ts`, `src/{fs/path,fs/handle-fs,fs/probe,example-bundle,boundary}.test.ts`, `e2e/adapter.spec.ts`, `e2e/support/{adapter-bundle,opfs}.ts` | 🟢 | 2 |
| `src/fs/{watch,open}.ts`, `src/state/{store,signals}.ts`, `src/ui/{StartScreen,UnsupportedScreen,DropOverlay}.tsx`, `src/testing/{clock,doc}.ts`, `src/{fs/watch,fs/open,state/signals}.test.ts`, `src/ui/StartScreen.test.tsx`, `e2e/unsupported.spec.ts` | 🟢 | 3 |
| `src/state/{controller,memory,notices,generation-guard}.ts`, `src/debug.ts`, `src/testing/{deferred-fs,example}.ts`, `src/{state/controller,state/generation,state/reload,state/memory,state/notices,debug}.test.ts`, `e2e/drop.spec.ts`, `e2e/support/{drop,idle,poll}.ts` | 🟡 | 4 |
| `src/state/{url,reveal}.ts`, `src/view/{tree,filter,search,names}.ts`, `src/ui/{Shell,TopBar,Notices,LeftPanel,SchemaFilter,Tree,SearchBox,EntityList}.tsx`, `src/{state/url,state/reveal,view/tree,view/filter,view/search}.test.ts`, `src/ui/{Shell,TopBar,LeftPanel,Notices}.test.tsx`, `e2e/{tree,models,reopen,dictionary}.spec.ts` (`src/state/generation.test.ts`에 G1의 주소 단언을 더한다) | 🟢 | 5 |
| `src/view/{boxes,types,grid,ghosts,routes,markers,subtype,cull,view}.ts`, `src/view/{nodes,types,grid,ghosts,routes,markers,subtype,cull}.test.ts` | 🟢 | 6 |
| `src/ui/canvas/{Canvas,EntityNode,GhostNode,SubtypeNode,RelationshipLayer,Legend,ZoomButtons}.tsx`, `src/ui/TabBar.tsx`, `src/state/viewport.ts`, `src/ui/TabBar.test.tsx`, `src/state/viewport.test.ts`, `e2e/{example,canvas,structure,filter}.spec.ts`, `e2e/support/big.ts`, `e2e/support/scenes.ts` | 🟡 | 7 |
| `src/ui/right/{RightPanel,AttributesTab,AttrTable,KeyList,RelationshipList,IssuesTab,Resizer}.tsx`, `src/ui/screens/{Loading,NoModel,ModelError,EmptyTab,ErrorBoundary}.tsx`, `src/ui/theme.ts`, `src/ui/{RightPanel,IssuesTab,Screens,testids}.test.tsx`, `src/ui/contrast.test.ts`, `e2e/{url,search,watch,broken,a11y}.spec.ts`, `e2e/support/logical-copy.ts` | 🟡 | 8 |
| `public/{manifest.webmanifest,sw.js,icon-192.png,icon-512.png}`, `build/sw.ts`, `src/pwa.ts`, `src/pwa-build.test.ts`, `e2e/{pwa,perf}.spec.ts`, `e2e/support/static.ts`, `e2e/perf/{summarize,inputs}.ts` | 🟠 | 9 |

### 고치는 파일

| 파일 | 위험 | 내용 | 단계 |
| --- | --- | --- | --- |
| `packages/web/package.json` | 🟡 | 의존성·devDependency·스크립트(FR-01) | 1 |
| `packages/web/tsconfig.json` | 🟢 | `jsx: react-jsx`, `types: ["vite/client"]`, `exclude`에 `src/**/*.test.ts(x)`·`src/test-setup.ts`·`src/testing`·`src/fs/testing` | 1 |
| `packages/web/index.html` | 🟢 | `lang="ko"`, `src/main.tsx`(1), 매니페스트 링크·`theme-color`(9) | 1, 9 |
| `package.json`(루트) | 🟡 | devDependency 둘, 스크립트 `test:e2e`·`test:e2e:perf` | 1 |
| `pnpm-lock.yaml` | 🟡 | `pnpm add`로만. 단계 1 뒤에는 바뀌지 않는다(관문) | 1 |
| `vitest.config.ts` | 🟢 | 프로젝트 `web-dom`(분석 3.3의 블록에 `setupFiles: ['packages/web/src/test-setup.ts']`) | 1 |
| `eslint.config.js` | 🟢 | react-hooks(`packages/web/src/**/*.{ts,tsx}`), `public/sw.js`의 전역, 무시 목록 둘(기준의 `'spikes/**'`는 그대로) | 1 |
| `.gitignore`, `.prettierignore` | 🟢 | `packages/web/test-results/`, `packages/web/playwright-report/` | 1 |
| `.github/workflows/ci.yml` | 🟡 | 작업 `e2e`를 **맨 끝에 더한다**(`check`, `db`는 한 바이트도 바꾸지 않는다. 관문이 본다) | 1 |
| `docs/specs/web-viewer.md`, `docs/specs/web-viewer-appendix.md` | 🟡 | **리드만**: `pending-spec`의 답과 승인한 AC 좁히기를 옮긴다(4장 10.0). 구현자는 고치지 않는다 | 10(리드) |
| `CLAUDE.md`, `docs/planning.md`, `docs/stage1-backlog.md` | 🟢 | FR-21 | 10 |
| `docs/plans/web-viewer.md` | 🟢 | 체크박스와 7장. 단계마다의 커밋에 넣는다 | 전부 |
| `docs/decisions/web-viewer.md` | 🟢 | 구현 중의 결정과 잰 값(리드가 쓴다) | 리드 |

`packages/core/`, `packages/cli/`, `packages/mcp/`, `format/`, `tsconfig.base.json`, `pnpm-workspace.yaml`, `vitest.db.config.ts`, `docker-compose.test.yml`은 바뀌지 않는다(관문이 본다).

### 지우는 파일

| 파일 | 위험 | 설명 |
| --- | --- | --- |
| `packages/web/src/main.ts` | 🟢 | 지금 비어 있는 진입점. 단계 1에서 `src/main.tsx`로 바뀐다(`git mv`) |

### 파괴적 작업

없다. 화면은 사용자가 연 폴더에 쓰지 않는다(FR-03의 읽기 권한). OPFS의 `example-shop/`을 지우고 다시 쓰는 것은 출처 전용 저장소이고 스펙이 정한 동작이다(FR-04). `pwa.spec`의 CDP `Storage.clearDataForOrigin`(IndexedDB만)은 시험의 비영속 컨텍스트 안이다.

### 되돌리기

브랜치를 지우지 않는다(스펙, 분석, 계획, 결정 기록이 여기 있다). 커밋 전에는 `git restore --staged --worktree -- <경로>`와 새 파일을 경로로 하나씩 지운다. 커밋 뒤에는 구현 커밋을 뒤에서부터 `git revert`한다. 단계 1을 되돌리면 잠금 파일과 루트 설정이 기준으로 돌아가므로 `pnpm install --frozen-lockfile`을 다시 돌린다. 단계 2~9는 `packages/web` 안만 바꾸므로 되돌려도 F01~F08의 동작과 테스트는 그대로다. 단계 10은 문서만이다. 리드의 스펙 이관 커밋(10.0)을 되돌리면 `web-viewer-spec.txt`도 앞 커밋으로 되돌린다. 배포는 이 기능에 없으므로(호스팅 배포는 제외) 서비스 워커의 되돌리기는 필요 없다. DB 마이그레이션은 없다.

## 4. 구현 순서

모든 단계는 5장의 관문(`bash docs/handoff/web-viewer-gate.sh <단계>`)을 통과하고 **커밋 하나**로 끝난다. 분량은 **목표**다. 스펙의 추정 9.5~10.5일에 단계를 나눈 몫(단계마다의 관문 실행과 Playwright 첫 실행)을 더해 약 10.85일이다. 넘길 것 같으면 범위를 줄이지 말고 알린다(D-08).

| 단계 | 내용 | 분량(일, 목표) | 새 테스트 파일(단위 · PW) · 통과 하한 | 스펙 10장 |
| --- | --- | --- | --- | --- |
| 0 | 기준선과 관문(리드) | 0.1 | — | — |
| 1 | 틀: 의존성, 설정, Vitest `web-dom`과 정리 파일, Playwright, CI `e2e`, 빈 화면 | 1.0 | 2 · 1 · 10 | 1 |
| 2 | 파일 층 I: 경로, 어댑터, `probeRoot`, 키-값, 예제 번들, 경계 검사 | 1.0 | 5 · 1 · 79 | 2 |
| 3 | 파일 층 II: 감시와 훑기, 모으기, 여는 길과 중립 이름, 저장소의 뼈대, 시작·안내 화면, `reopen-folder`의 권한 요청 | 1.0 | 4 · 1 · 52 | 2 |
| 4 | 컨트롤러: 열기·읽기·전환, 세대, 다시 읽기, 기억, 알림, `window.__erd` | 1.25 | 6 · 1 · 60 | 3 |
| 5 | 주소, 화면 틀, 상단 바, 알림 띠, 트리, 필터, 목록, 검색, 드러내기, G1의 주소 단언 | 1.25 | 9 · 4 · 95 | 3 |
| 6 | 캔버스의 계산: 상자, 타입, 격자, 바깥 상자, 길, 끝 기호, 서브타입, 고르기, `view()` | 1.0 | 8 · 0 · 71 | 4 |
| 7 | 캔버스 그리기: React Flow, 노드 셋, 관계선 층, 단계, 미니맵·범례·확대, 탭 줄, 뷰포트, 성능 표시 | 1.25 | 2 · 4 · 27 | 4 |
| 8 | 오른쪽 패널, 검증 탭, 상태 화면, 접근성, 너비 조절, AC-28의 브라우저 사례 | 1.5 | 5 · 5 · 70 | 5 |
| 9 | PWA(매니페스트, SW, 오프라인 두 사례, 새 버전), 성능 | 1.0 | 1 · 2 · 10 | 6 |
| 10 | 리드의 스펙 이관과 다시 고정, 문서(FR-21)와 마무리 | 0.5 | 0 | 6 |
| 합 | | 약 10.85 | 42 · 19 · 474 | |

### 단계 0: 기준선과 관문 (리드)

**목표**: 기준선을 확인하고 관문이 헛돌지 않음을 본다. 저장소의 파일은 바뀌지 않는다(이 계획의 커밋은 리드가 단계 0 전에 한다). · **위험**: 🟢 · **분량**: 0.1일

- [ ] 0.1 `bash docs/handoff/web-viewer-gate.sh pre`를 다른 일과 겹치지 않게 돌린다. 테스트 파일 수, 통과 수, 건너뜀 수, `pnpm test`의 초를 7장 "기준선과 단계별 수"에 적는다. `CLAUDE.md`의 값(200, 6,572, 3)과 다르면 관문의 `BASE`를 고친다.
- [ ] 0.2 `docs/handoff/web-viewer-prior-tests.list`가 기준 커밋의 추적된 테스트 파일 전부인지 본다: `git ls-tree -r --name-only "$(cat docs/handoff/web-viewer-base.txt)" | grep -E '\.(test|dbtest)\.tsx?$' | LC_ALL=C sort | diff - docs/handoff/web-viewer-prior-tests.list`가 비어야 한다(계획 단계에서는 셸을 쓰지 못해 작업 폴더에서 모았다. 204개).
- [ ] 0.3 헛돌지 않음(하나씩 넣고 관문이 0이 아닌지 본 뒤 되돌린다): `packages/core/src/`에 빈 새 파일, 목록의 테스트 파일 하나에 한 줄, `docs/specs/web-viewer.md`에 한 줄, `packages/web/src/x.ts`에 `'/home/x'`, 계획 밖의 문서(예: `README.md`) 한 줄을 **커밋한 것**, 포트 4311을 연 채(`python3 -m http.server 4311`), `spikes/` 아래 파일 하나의 시각만 바꾼 것(해시는 같아야 하므로 통과)과 한 바이트 바꾼 것(실패. 바로 되돌린다). 스크립트가 돌 때마다 먼저 도는 자기 시험 넷(바뀐 경로, 경로 무늬와 "더한 줄" 거르기, 잠금의 `packages:` 절 세기, AC 셈기)이 통과하는지 본다. 결과를 7장에 적는다.
- [ ] 0.4 `docs/handoff/web-viewer-pending-spec.md`에 P-01~P-06이 있는지 본다(2026-12-02의 답. P-03은 CDP로 지우는 판).

**관문**: `pre`와 같다(파일 수와 통과 수가 기준과 정확히 같다).

### 단계 1: 틀

**목표**: `packages/web`이 FR-01의 의존성·스크립트·설정을 갖고, `pnpm build`·`pnpm test`(구성요소 시험 포함)·`pnpm lint`·`pnpm test:e2e`에 들어가며, 빌드한 페이지가 뜬다. CI에 작업 `e2e`가 생긴다. · **위험**: 🟡 · **분량**: 1.0일 · **요구사항**: FR-01 전부, FR-16의 `<html lang="ko">`, FR-20의 CI · **AC**: 없다(AC-27을 먼저)

- [x] 1.1 **의존성**(이 세 줄로만. 범위 글자는 관문이 그대로 본다):
  ```bash
  pnpm --filter @erdmaker/web add @xyflow/react@^13.0.3 react@^19.3.1 react-dom@^19.3.1 zustand@^5.0.15
  pnpm --filter @erdmaker/web add -D @vitejs/plugin-react@^6.3.0 @types/react@^19.3.3 @types/react-dom@^19.3.0 happy-dom@^21.0.4 @testing-library/react@^16.3.3 @testing-library/dom@^10.4.2 @testing-library/user-event@^14.6.14
  pnpm add -Dw @playwright/test@^1.65.2 eslint-plugin-react-hooks@^7.1.1
  ```
  잠금 파일의 새 이름@판을 분석의 `docs/reference/web-viewer-analysis/lock-delta.txt`(88개)와 견준다. 다른 것이 있으면 그 라이선스를 보고(GPL·AGPL이면 멈춘다) 7장에 적는다. `zustand`가 잠금의 `packages:` 절에서 한 판(React Flow와 같은 것)인지 본다(`snapshots:` 절의 peer 조합 키는 같은 판을 또 적은 것이라 세지 않는다. 관문의 8도 그렇게 센다). `pnpm install --frozen-lockfile --offline`이 도는지 본다.
- [x] 1.2 **스크립트**: `packages/web`의 `dev`·`build`·`preview`·`typecheck`(FR-01 그대로), 루트의 `test:e2e`(`playwright test -c packages/web --project=e2e`), `test:e2e:perf`(`playwright test -c packages/web --project=perf`).
- [x] 1.3 **TypeScript**: `tsconfig.json`에 `jsx: "react-jsx"`, `types: ["vite/client"]`, `exclude: ["src/**/*.test.ts", "src/**/*.test.tsx", "src/test-setup.ts", "src/testing", "src/fs/testing"]`(`rootDir`·`lib`·`moduleResolution`은 그대로). `tsconfig.test.json`: `extends: "./tsconfig.json"`, `rootDir: "../.."`, `types: ["node", "vite/client"]`, `allowImportingTsExtensions: true`(`noEmit`이므로 된다), `include: ["src", "e2e", "build", "vite.config.ts", "playwright.config.ts"]`, `exclude: []`.
- [x] 1.4 **Vite**: `vite.config.ts`에 `base: './'`, `server: { port: 4310, strictPort: true }`, `preview: { port: 4311, strictPort: true }`, `@vitejs/plugin-react`, `build.chunkSizeWarningLimit: 1000`. 예제 플러그인은 단계 2, SW 플러그인은 단계 9.
- [x] 1.5 **Vitest**: `vitest.config.ts`에 프로젝트 `web-dom`(분석 3.3의 블록에 `setupFiles: ['packages/web/src/test-setup.ts']`를 더한다. `unit`·`perf`는 그대로). `src/test-setup.ts`(2장 16): `import { cleanup } from '@testing-library/react'; import { afterEach } from 'vitest'; afterEach(() => { cleanup(); });`.
- [x] 1.6 **ESLint와 Prettier**: `eslint.config.js`에 `eslint-plugin-react-hooks`의 `configs.flat['recommended-latest']`를 `files: ['packages/web/src/**/*.{ts,tsx}']`로, `packages/web/public/sw.js`에 전역 블록(2장 9), `globalIgnores`에 `packages/web/test-results/**`, `packages/web/playwright-report/**`(있는 `'spikes/**'`는 그대로. 관문의 7은 더한 줄만 본다). `.gitignore`와 `.prettierignore`에 `packages/web/test-results/`, `packages/web/playwright-report/`.
- [x] 1.7 **Playwright**: `packages/web/playwright.config.ts`(2장 9. `testDir: 'e2e'`, `use: { channel: 'chromium', baseURL: 'http://localhost:4311/' }`, `webServer: { command: 'pnpm --filter web preview', url: 'http://localhost:4311/', reuseExistingServer: false, timeout: 30_000 }`, 프로젝트 `e2e`(`testIgnore: /perf\.spec\.ts/`)와 `perf`(`testMatch: /perf\.spec\.ts/`)). `pnpm exec playwright install chromium`(이 컴퓨터에 없으면).
- [x] 1.8 **CI**: `.github/workflows/ci.yml`의 끝에 작업 `e2e`: `check`와 같은 머리(체크아웃, Node 22, `corepack enable pnpm`, `pnpm install --frozen-lockfile`) 뒤 `pnpm build`, `pnpm exec playwright install --with-deps chromium`, `pnpm test:e2e`. `timeout-minutes: 30`(첫 실행이 느릴 수 있다). 실패 때 산출물 올리기는 넣지 않는다(액션의 판을 이 저장소에서 확인한 적이 없다. 리드가 PR에서 정한다). `test:e2e:perf`는 넣지 않는다.
- [x] 1.9 **빈 화면**: `git mv packages/web/src/main.ts packages/web/src/main.tsx`. `index.html`에 `<html lang="ko">`, `<div id="root">`, `<script type="module" src="/src/main.tsx">`. `main.tsx`가 `createRoot`로 `App`을 그린다. `App.tsx`는 임시로 제품 이름 `erdmaker` 하나를 보인다(**임시 1**: 단계 3이 상태에 따른 화면으로 바꾼다). `src/styles.css`에 Design System의 글꼴·바탕(결정 20).
- [x] 1.10 **테스트**: `src/package.test.ts` "패키지"(6개 이상): 의존성 다섯과 devDependency 일곱의 키와 범위, 스크립트 넷, `private`·`license`·`type`, 루트의 스크립트 둘, `tsconfig.json`의 `jsx`·`types`. `src/ui/boot.test.tsx` "첫 화면"(2개 이상): happy-dom에서 `App`이 그려지고 오류가 없음, `document.documentElement.lang`을 바꾸지 않음(두 시험이 각각 그리므로 `test-setup.ts`의 `cleanup`이 없으면 둘째 시험의 역할 조회가 둘을 찾는다). `e2e/boot.spec.ts` "빌드한 페이지"(2개 이상): `/`가 200이고 `html[lang=ko]`, 콘솔 오류 0.
- [x] 1.11 **깨뜨려 확인할 것**: (1) `web-dom` 프로젝트를 빼면 `boot.test.tsx`가 돌지 않아 관문이 파일 수로 실패 (2) `setupFiles`를 빼면 `boot.test.tsx`의 둘째 시험이 실패(관문의 8도 실패) (3) react-hooks 블록을 `packages/web/**`로 넓히면 `e2e/` 픽스처가 생기는 단계에서 린트가 실패한다는 것을 7장에 적는다(분석 W8. 지금은 픽스처가 없다).
- [x] 1.12 **검증**: `bash docs/handoff/web-viewer-gate.sh 1`. 커밋(`Set up the web package, its tests and the e2e job`). 스테이징: `git add packages/web/package.json packages/web/tsconfig.json packages/web/tsconfig.test.json packages/web/index.html packages/web/vite.config.ts packages/web/playwright.config.ts packages/web/src/main.tsx packages/web/src/main.ts packages/web/src/ui/App.tsx packages/web/src/styles.css packages/web/src/test-setup.ts packages/web/src/package.test.ts packages/web/src/ui/boot.test.tsx packages/web/e2e/boot.spec.ts package.json pnpm-lock.yaml vitest.config.ts eslint.config.js .gitignore .prettierignore .github/workflows/ci.yml docs/plans/web-viewer.md`.

**관문**: 단계 1부터 의존성·설정의 검사(5장의 8. `setupFiles`와 `test-setup.ts` 포함), `pnpm test:e2e`, 파일 하한. 단계 2부터 `pnpm-lock.yaml`은 이 커밋 뒤로 바뀌지 않고, 루트 설정은 커밋하지 않은 변경이 없어야 한다.

### 단계 2: 파일 층 I

**목표**: `createHandleFileSystem`이 부록 A의 줄마다 적힌 대로이고, `probeRoot`가 셋을 가르며, 기억의 키-값 저장소와 예제 번들이 있고, 경계 검사가 선다. · **위험**: 🟢 · **분량**: 1.0일 · **요구사항**: FR-02, FR-04(번들), FR-08(키-값), FR-19 · **AC**: AC-17, AC-26, AC-12(자동 몫) · **독립 리뷰 대상** · **따르는 답**: P-01(2장 7)

- [x] 2.1 `src/fs/dom.d.ts`: 분석 3.2의 것만(`queryPermission`·`requestPermission`, `FileSystemObserver`와 기록 타입, `getAsFileSystemHandle`, `showDirectoryPicker`).
- [x] 2.2 `src/fs/path.ts`: 정규화(FR-02), 연 폴더 밖, 있을 수 없는 경로(4,096자, 32단, NUL, `\`, 255바이트)와 쓰기의 `TypeError` 문구(부록 A의 꼴).
- [x] 2.3 `src/fs/handle-fs.ts`: `createHandleFileSystem(root)`. `readText`는 `getFile()` → `arrayBuffer()` → `TextDecoder('utf-8', { ignoreBOM: true })`(`File.text()`를 쓰지 않는다는 주석. 분석 2장 1), `list` 정렬, `writeText`의 부모 만들기·`abort`, `remove`의 종류 먼저 보기, 오류의 바꿈(FR-02 "오류").
- [x] 2.4 `src/fs/probe.ts`: `probeRoot(root)`(FR-02 "루트의 생사").
- [x] 2.5 `src/state/kv.ts`(인터페이스와 메모리 구현), `src/fs/idb.ts`(2장 12).
- [x] 2.6 `src/fs/testing/fake-handle.ts`: 부록 A 끝 문단의 흉내(권한 손잡이와 부른 기록(`requestPermission`이 언제 불렸는지), 루트 지우기 손잡이, `size`·`lastModified`, `DOMException`의 `name`).
- [x] 2.7 `build/example.ts`와 `vite.config.ts`의 예제 플러그인(2장 10).
- [x] 2.8 **테스트**: `src/fs/path.test.ts` "경로"(20개 이상): 코어의 `normalizePath`(상대 경로로 가져온다)와 표본 15개·만든 입력(`''`, `.`, `..`, `a//b`, `./a/../..` 등)에서 같은 답, 한도 다섯의 경계. `src/fs/handle-fs.test.ts` "`AC-17` 어댑터"(40개 이상): 부록 A의 줄마다 하나 이상(가짜 핸들), BOM·CRLF·틀린 바이트의 글. `src/fs/probe.test.ts`(5개 이상): `alive`, `missing`(지운 루트), `denied`(권한 손잡이, `NotAllowedError`), 살아 있는 루트의 없는 하위 폴더는 `alive`. `src/example-bundle.test.ts`(3개 이상): `exampleJson`의 키가 29개이고 코드 단위 순이며 글이 `exampleFiles()`와 바이트까지 같다. `src/boundary.test.ts` "`AC-26`·`AC-12` 경계"(8개 이상. MCP의 것을 베낀다): `src/fs/` 밖의 원본(시험과 시험 도우미 빼고)에 FR-19의 이름 열하나가 글자로 없음, 원본이 코어에서 `@erdmaker/core`만 가져옴(`@erdmaker/core/node`·상대 경로 없음), `src/testing/`·`src/fs/testing/`·`src/test-setup.ts`를 제품 코드가 가져오지 않음, `git`·`.git`·`isomorphic-git` 없음, `FileSystemAdapter`를 구현하는 것이 `createHandleFileSystem` 하나(AC-12. `readText`·`writeText`·`list`·`remove`를 함께 정의한 객체가 `src/fs/handle-fs.ts` 밖에 없음), 일부러 `src/ui/x.tsx`에 `showDirectoryPicker`를 쓴 글과 `src/state/x.ts`에 `import { requestPermission } from '../fs/open'`을 쓴 글을 검사 함수가 잡고(AC-26), `import { requestReadAccess } from '../fs/open'`은 통과시킴(2장 17).
- [x] 2.9 **PW**: `e2e/adapter.spec.ts` "`AC-17` OPFS의 어댑터"(3개 이상): 2장 7의 길로 (1) 예제의 29 파일을 어댑터로 쓰고 읽은 글이 저장소의 글과 같음(시험이 Node에서 읽어 넘긴다) (2) BOM 넷(스펙 7장 1의 바이트)을 `navigator.storage`로 쓰고 어댑터로 읽은 글이 Node의 `readFileSync(…, 'utf8')`과 같음 (3) 거꾸로 만든 이름들의 `list`가 코드 단위 순. 도우미 `e2e/support/opfs.ts`(OPFS에 파일 묶음 쓰기·지우기).
- [x] 2.10 **깨뜨려 확인할 것**: (1) `ignoreBOM`을 뺀다 → `handle-fs.test.ts`와 `adapter.spec`의 BOM 사례가 실패 (2) `list`의 정렬을 뺀다 → 둘 다 실패 (3) `probeRoot`가 `NotFoundError`를 `alive`로 → `probe.test.ts` 실패 (4) `src/ui/App.tsx`에 `indexedDB` 한 줄 → `boundary.test.ts` 실패(관문 10의 이름 검사도 실패).
- [x] 2.11 **검증**: 관문 2. 커밋(`Add the browser file adapter and the boundary check`). 스테이징은 3장 표의 단계 2 파일, `packages/web/vite.config.ts`, `docs/plans/web-viewer.md`.

### 단계 3: 파일 층 II — 감시, 모으기, 여는 길, 시작·안내 화면

**목표**: 감시와 훑기가 거른 신호를 내고, 모으기가 한도대로 다시 읽기를 부르며, 여는 길 넷의 파일 쪽 동작과 권한 절차가 중립 이름으로 있고, 시작·안내 화면이 저장소의 상태로 그려지며, `reopen-folder`를 누르면 진짜로 권한을 요청한다. · **위험**: 🟢 · **분량**: 1.0일 · **요구사항**: FR-03(여는 길, 권한), FR-05, FR-07(감시, 거르기, `errored`, 훑기, 모으기), FR-16(시작·안내), FR-19(2장 17), 결정 11 · **AC**: AC-16(AC-09, AC-11을 먼저)

- [x] 3.1 `src/fs/watch.ts`(2장 13): 거르기 규칙(FR-07. `moved`는 두 경로, `unknown`은 신호), `errored` → `probeRoot` → 잃음/다시 걸기/훑기, 훑기(앞 훑기가 끝난 뒤 3초, 숨겨진 문서면 쉼, 서명 `size`·`lastModified`, 세 이름의 폴더에 들어가지 않음, `.crswap` 안 셈). 멈추는 함수가 감시와 예약한 훑기를 모두 물린다.
- [x] 3.2 `src/state/signals.ts`(2장 13): 300 ms·2초, 읽는 동안 온 신호의 줄, `visibilitychange`(보이게 될 때만)·`focus`를 신호 하나로. 멈추는 함수가 타이머와 듣는 것을 모두 뗀다.
- [x] 3.3 `src/fs/open.ts`(2장 17의 중립 이름으로만 내보낸다): `isSupported(win)`(결정 11), `pickFolder(win)`(`{ id: 'erdmaker', mode: 'read' }`. `AbortError`는 `null`), `folderFromDrop(items)`(첫 폴더. 파일뿐이면 `'not-folder'`), `getOpfsRoot()`, `copyExample(json, opfsRoot)`(`example-shop/`을 지우고 어댑터의 `writeText`로), `openOpfs(name)`, `queryReadAccess(handle)`(안에서 `handle.queryPermission({ mode: 'read' })`), `requestReadAccess(handle)`(안에서 `handle.requestPermission({ mode: 'read' })`을 **자기 몸의 첫 문장에서 `await` 없이** 부르고 그 약속을 돌려준다. 그래서 부른 쪽의 호출 스택 안에서 권한 요청이 나간다). 반환값은 `'granted' | 'denied' | 'prompt'`. 실제 `handle.requestPermission`·`queryPermission`은 이 파일 밖에 없다.
- [x] 3.4 `src/state/store.ts`: 상태의 모양(부록 F `state()`의 필드를 담는 것, 그리고 시작 화면이 쓰는 기억한 폴더의 핸들과 권한 상태)과 `createAppStore(deps)`. `deps`는 2장 2의 파일 층 `files` 가운데 `isSupported`·`requestReadAccess`와 `onFolderGranted`다(기본은 `src/fs/open.ts`의 것과 빈 함수). 처음 `status`는 `files.isSupported(win)`에 따라 `unsupported`·`start`. 저장소의 동작 `reopenRemembered()`: 기억한 `picked` 핸들로 **첫 문장에서, `await` 전에** `files.requestReadAccess(handle)`을 부르고, 그 결과를 기다려 `granted`면 `deps.onFolderGranted(handle)`을 부른다. `denied`면 시작 화면 그대로다. `deps.onFolderGranted`의 기본은 아무것도 하지 않는 함수이고 단계 4의 컨트롤러가 그 자리에 읽기를 넣는다. `store.ts`에는 FR-19의 이름이 글자로 없다(가져오기 구문 포함).
- [x] 3.5 `src/ui/App.tsx`를 `status`에 따라 고르게 바꾸고(**임시 1을 지운다**), `StartScreen.tsx`(제품 이름 22px, 한 줄 설명, `open-folder`, `open-example`, `reopen-folder`, 끌어놓기 안내), `UnsupportedScreen.tsx`(`screen-unsupported`, 버튼 없음), `DropOverlay.tsx`(`drop-overlay`). **`reopen-folder`의 `onClick`은 이 단계에서 저장소의 `reopenRemembered()`를 `await` 없이 바로 부른다**(사용자 활성화가 있는 클릭의 호출 스택 안에서 권한을 요청해야 하므로. AC-09). 화면 파일에도 FR-19의 이름을 쓰지 않는다. 권한을 얻은 뒤의 모델 읽기와 `open-folder`·`open-example`·끌어놓기의 동작은 단계 4가 채운다(**임시 2**).
- [x] 3.6 **테스트**: `src/fs/watch.test.ts` "`AC-11` 감시와 훑기"(20개 이상. 가짜 감시·가짜 핸들·가짜 시계): 점으로 시작하는 YAML을 고치고 지운 기록이 신호, `.git`·`.erdmaker`·`node_modules` 아래와 `.crswap`은 아님, `moved`의 두 경로, `unknown`, `errored`의 세 갈래(잃음이면 다시 걸지 않음, `alive`면 한 번 다시 걸고 거부되면 훑기), 부록 I.3의 가짜 시계 시험 그대로, 숨겨진 문서는 훑지 않음, 멈춘 뒤 `clock.pending()`이 0. `src/state/signals.test.ts` "`AC-11` 모으기"(10개 이상): 300 ms, 2초 상한, 겹친 신호와 `visibilitychange`·`focus`가 다시 읽기 한 번, 읽는 동안 온 신호는 끝난 뒤 한 번 더, 멈춘 뒤 듣는 것과 예약이 0. `src/fs/open.test.ts`(12개 이상): 지원 판정 넷, `AbortError`, 끌어놓은 것의 첫 폴더와 파일뿐, 예제 복사가 지우고 다시 씀(먼저 있던 파일이 남지 않음), 권한 세 갈래(`queryReadAccess`·`requestReadAccess`), `requestReadAccess`가 돌려준 약속이 풀리기 전에 가짜 핸들의 `requestPermission`이 이미 불렸음(같은 호출 스택). `src/ui/StartScreen.test.tsx` "`AC-16`·`AC-09` 시작 화면"(9개 이상. 시험마다 새 저장소): 버튼 둘과 안내 줄, 기억한 `picked`의 `prompt`면 `reopen-folder`, **진짜 저장소와 진짜 `src/fs/open.ts`(기본 `files`)로 `reopen-folder`를 누르면 가짜 핸들의 `requestPermission`이 그 클릭 처리기 안에서(클릭을 보낸 함수가 돌아오기 전. 핸들의 부른 기록으로) 한 번**, 허락되면 `onFolderGranted`가 그 핸들로 한 번, 거부되면 시작 화면 그대로이고 `onFolderGranted`가 0번, `unsupported`면 `screen-unsupported`만 있고 `button`이 0개, 끌고 들어오는 동안 `drop-overlay`. 시험 파일은 FR-19의 대상이 아니라 가짜 핸들의 `requestPermission`을 이름으로 불러도 된다. `boundary.test.ts`(단계 2)가 새 `store.ts`·`StartScreen.tsx`와 함께 그대로 통과한다.
- [x] 3.7 **PW**: `e2e/unsupported.spec.ts` "`AC-16` 안내 화면"(1개 이상): `showDirectoryPicker`를 지우는 초기 스크립트로 연 페이지에 `screen-unsupported`가 있고 `button`이 0개.
- [x] 3.8 **깨뜨려 확인할 것**: (1) 거르기에서 "토막 하나가 `.git`" 대신 "점으로 시작" → `watch.test.ts`의 점 YAML 사례 실패 (2) 다음 훑기를 앞 훑기의 **시작**에서 3초로 → 부록 I.3 사례 실패 (3) 2초 상한을 뺀다 → `signals.test.ts` 실패 (4) `reopenRemembered()`가 `requestReadAccess`를 `await` 뒤에 부른다(또는 `requestReadAccess` 안에서 `handle.requestPermission` 앞에 `await`) → `StartScreen.test.tsx`(와 `open.test.ts`) 실패 (5) `reopen-folder`의 `onClick`을 뗀다 → `StartScreen.test.tsx`의 권한 사례 실패 (6) `store.ts`가 `handle.requestPermission`을 직접 부른다 → `boundary.test.ts`와 관문 10의 이름 검사 실패.
- [x] 3.9 **검증**: 관문 3. 커밋(`Add folder watching, the open paths and the start screens`).

### 단계 4: 컨트롤러 — 열기·읽기·전환, 세대, 다시 읽기, 기억, `window.__erd`

**목표**: 네 길로 연 폴더에서 모델을 고르고 읽고 전환하며, 감시의 신호로 다시 읽고, 세대가 옛 일을 버리고, 기억을 쓰고 되살리며, `window.__erd`가 부록 F의 모양으로 답한다(`view()`만 단계 6까지 빈 값). · **위험**: 🟡 · **분량**: 1.25일 · **요구사항**: FR-03(연 뒤, 기억, 시작할 때, 공용 사전의 판정), FR-04(열기), FR-06, FR-07(다시 읽기, 한도의 바탕, 같으면 그대로, 남는 것, 폴더를 잃음), FR-08, FR-18 · **AC**: AC-08, AC-29(AC-02, AC-11, AC-22, AC-23, AC-24를 먼저) · **독립 리뷰 대상**

- [x] 4.1 `src/state/controller.ts`(2장 2. 파일 API는 `files`로만 부른다. 2장 17): 여는 길 넷(세대를 올린 그 자리에서 옛 감시·타이머·기억 쓰기를 물림. FR-08), `findModels` → 모델 고르기(FR-06. 주소는 단계 5가 넘긴다) → `loadModel`·`validateModel`(문제는 `P02` 포함) → `ready`·`no-model`·`model-error`, 모델 전환, 다시 읽기(`probeRoot` 두 번, 300 ms 한 번 더, `reload-error` 띠, 같으면 `reloads`만, 다르면 `revision`, 남는 것과 사라진 것의 처리, `model-moved` 띠, 폴더를 잃음과 `folder-lost` 띠), 시작할 때 기억한 `picked`의 권한은 `files.queryReadAccess(handle)`로 봄, `whenIdle()`(부록 I.1의 "기다린다" 셋과 두 프레임), `dispose()`(2장 2).
- [x] 4.2 세대: `src/state/generation-guard.ts`에 "쥔 세대가 지금 것인가"를 한 곳에 둔다. 컨트롤러의 `await` 뒤 쓰는 자리마다 이것을 거친다(부록 I.1의 표).
- [x] 4.3 `src/state/memory.ts`: 부록 C의 `RememberedFolder`·`RememberedState`(직렬화, `version`, 모양이 틀리면 버림), 500 ms 뒤 쓰기, 한 줄로 서고 폴더 세대만 봄, 가리키는 것이 없으면 그 항목만 버림. 모델마다의 이름 기억.
- [x] 4.4 `src/state/notices.ts`: 띠의 종류 여섯(`dictionary`, `notation`, `reload-error`, `folder-lost`, `model-moved`, `url`)과 띄우기·닫기. 공용 사전의 판정(모델 폴더 + `dictionaries` 항목을 정규화한 경로가 `..`으로 시작).
- [x] 4.5 `src/debug.ts`: `window.__erd`(부록 F). 돌려주는 값은 얼린 사본(`structuredClone` 뒤 깊이 `Object.freeze`). `view()`는 `{ tab: <열린 탭>, nodes: [], edges: [] }`(**임시 3**: 단계 6이 채운다). `openOpfsFolder(name)`는 `src/fs/open.ts`의 `openOpfs`를 거친다.
- [x] 4.6 시작 화면의 `open-folder`·`open-example`·끌어놓기, 저장소의 `onFolderGranted`(권한을 얻은 뒤의 읽기), 시작할 때의 기억한 폴더(FR-03 "시작할 때")를 컨트롤러에 잇는다(**임시 2를 지운다**). `ready`에서는 단계 5까지 모델 이름 한 줄을 보인다(**임시 4**).
- [x] 4.7 **테스트**(컨트롤러를 쓰는 파일은 시험마다 새 컨트롤러를 만들고 `afterEach`에서 `dispose()`한 뒤 `clock.pending()`이 0이고 가짜 문서의 듣는 것이 0인지 한 번 단언한다. 2장 16): `src/state/generation.test.ts` "`AC-29` 세대"(8개 이상): 부록 I.2의 G1~G8을 하나씩(미룬 약속 어댑터 `src/testing/deferred-fs.ts`, 메모리 키-값, 가짜 감시·시계·프레임). G1은 이 단계에서 주소를 뺀 것(상태·기억·세대)을 단언한다. 주소의 보존은 주소가 생기는 단계 5에서 같은 파일에 시험 하나로 더한다(5.6). G3·G4는 키-값의 `folder`·`state`를 단언한다. `src/state/reload.test.ts` "`AC-11`·`AC-24` 다시 읽기"(14개 이상): 같으면 `revision` 그대로 `reloads` +1, 다르면 `revision` +1, 남는 것(탭·선택·필터·이름 설정. 상태에 넣고 본다), 사라진 탭·엔터티·스키마의 처리, 지금 모델의 폴더가 사라지면 첫 모델과 `model-moved` 띠, 읽기 거부 → 300 ms 뒤 한 번 더 → `reload-error` 띠와 앞 모델 그대로, AC-24 (가) 권한 오류(가짜 핸들) → `notice-folder-lost`와 마지막 모델, (나) 루트를 지움 → 같은 띠이고 `status` `ready` 그대로, (다) `model.yaml`을 모두 지움 → `no-model`이고 띠 없음(셋을 따로), 읽는 사이에 루트가 사라짐(두 번째 `probeRoot`). `src/state/controller.test.ts` "`AC-22` 열기와 읽기"(14개 이상): 모델 없음과 `probeRoot`, 모델 고르기의 차례, 깨진 엔터티 파일(그 엔터티 없이 읽히고 오류 수), 깨진 `model.yaml` → `model-error`, `notation: idef1x` → `notation` 띠, 예제를 누를 때마다 처음 상태, 다른 폴더를 열면 앞의 기억을 지움, 기억한 `opfs`는 바로 열고 `picked`는 `queryReadAccess`로 권한을 봄, `dispose()` 뒤에는 신호가 와도 읽지 않음. `src/state/memory.test.ts` "`AC-02` 기억"(10개 이상): 모델 둘의 탭·열린 탭·필터·탭마다의 이름과 수준이 되살아남, 500 ms, `version` 다름, 모양 틀림, 키-값 거부 → 기억 없이. `src/state/notices.test.ts` "`AC-23` 공용 사전"(6개 이상): 모델 폴더를 연 `../dictionary` → 띠와 적힌 경로, 프로젝트 폴더를 열면 없음(사전 수가 0이 아님), 프로젝트에서도 밖을 가리키면 띠. `src/debug.test.ts`(6개 이상): 이름 여섯과 `version: 1`, 얼린 사본(바꿔도 상태가 그대로), `generation`, `reloads`.
- [x] 4.8 **PW**: `e2e/drop.spec.ts` "`AC-08` 끌어놓기"(2개 이상): 임시 폴더의 예제 사본을 CDP로 끌어놓아(`e2e/support/drop.ts`) `state().folder.kind`가 `picked`이고 `status`가 `ready`, 파일만 놓으면 열리지 않음. 도우미 `e2e/support/idle.ts`(`whenIdle`), `e2e/support/poll.ts`(FR-07 한도의 `expect.poll`).
- [x] 4.9 **깨뜨려 확인할 것**: (1) 다시 읽기가 쓰기 전에 세대를 보지 않음 → G1 실패 (2) 다른 폴더를 열 때 기억 쓰기를 물리지 않음 → G4 실패 (3) 두 번째 `probeRoot`를 뺌 → `reload.test.ts`의 "읽는 사이에 사라짐" 실패 (4) `whenIdle()`이 모으기 타이머를 기다리지 않음 → G6 실패 (5) `dispose()`가 모으기를 멈추지 않음 → 정리 단언(`clock.pending()`)이 실패.
- [x] 4.10 **검증**: 관문 4. 커밋(`Add the app controller, generations, reloading and memory`).

### 단계 5: 주소, 화면 틀, 상단 바, 왼쪽 패널, 드러내기

**목표**: 4구역의 틀과 상단 바·알림 띠가 있고, 트리·필터·목록·검색이 돌며, 주소를 읽고 쓰고, 드러내기의 탭·이름 설정·필터·선택이 정해진다(가운데 두기는 단계 7). 세대 G1이 주소까지 지킨다. · **위험**: 🟢 · **분량**: 1.25일 · **요구사항**: FR-09, FR-10(오른쪽 패널 안과 너비 조절 빼고), FR-11, FR-14(드러내기 1~3과 선택), FR-12(선택이 그려진 상자만: 상태 쪽), FR-08(G1의 주소) · **AC**: AC-02, AC-03, AC-09, AC-23(AC-04, AC-15, AC-21, AC-28을 먼저. AC-29의 G1 주소 단언을 더한다)

- [x] 5.1 `src/state/url.ts`: 부록 B의 문법(`!'()*`, 끝의 `/` 하나, 틀린 인코딩), 읽기·쓰기(`replaceState`, 폴더가 열리기 전에는 간직), `hashchange`. 전체 탭의 `'*'` ↔ `/all`(2장 6). `hashchange`의 듣는 것은 컨트롤러의 `dispose()`가 뗀다.
- [x] 5.2 `src/state/reveal.ts`: FR-14 드러내기 1~3과 선택, "가운데에 두기" 요청(배율 `max(지금, 0.5)`, 주소면 1)을 상태에 남긴다(단계 7이 받는다). 주소의 `table`과 목록·검색이 이것을 부른다. 선택이 그려지지 않게 되면 푼다(FR-12).
- [x] 5.3 `src/view/tree.ts`(FR-11 순서, 필터를 거친 수), `src/view/filter.ts`(항목, 거르기, 보임 여부), `src/view/search.ts`(NFC·소문자·부분 일치·차례·50건), `src/view/names.ts`(보이는 이름, 범위 표시).
- [x] 5.4 `src/ui/Shell.tsx`(`app-shell`, `top-bar`, `left-panel`, `canvas-region`, `right-panel`. 오른쪽 패널의 안은 단계 8, 캔버스 자리는 단계 7까지 열린 탭 이름 한 줄. **임시 4를 지운다**, **임시 5**), `TopBar.tsx`(부록 D의 상단 바 셋째 줄까지: `model-select`/`model-name`, `folder-name`, `open-other-folder`, 이름·수준 `radiogroup`(P-06: `role="radio"`와 `aria-checked`), `focus-search`(`Ctrl+K`, `/`), `fit-view`(단계 7까지 아무것도 하지 않음. **임시 6**), `issues-button`(오류 n·경고 n·"문제 없음". 오른쪽 패널 탭을 바꾸는 상태만), `sync-status`), `Notices.tsx`(`role="status"`, 닫기, `dictionary`·`folder-lost`의 `-action`), `LeftPanel.tsx`와 `SchemaFilter`·`Tree`(`role="tree"`, `aria-expanded`, `aria-selected`)·`SearchBox`(`Escape`)·`EntityList`(`<button>` 44px, `data-selected`).
- [x] 5.5 탭의 상태(열기, 닫기, 열린 탭, 마지막 하나는 닫지 못함)와 기본 탭(FR-08). 탭 줄의 화면은 단계 7.
- [x] 5.6 **테스트**: `src/state/url.test.ts` "`AC-15` 주소"(25개 이상): 부록 B의 표 줄마다, 왕복 표본 `models/shop!()*'`, 빈 것 셋, 틀린 주소 넷, 쓰는 꼴(언제나 `view`), 폴더 전에는 간직. `src/state/reveal.test.ts` "`AC-28`·`AC-15` 드러내기"(12개 이상): `product_tag`(논리명 → 물리명으로, 기억도), 논리 전용 엔터티를 더한 사본(물리명 → 논리명), `order`는 그대로, 주어진 탭·열린 탭·첫 영역(`entities`만)·전체의 차례, 바깥 상자로 가진 탭(`party/table/order`), 갖지 않는 탭(`party/table/product`), 필터 풀기. `src/state/generation.test.ts`에 "`AC-29` G1 address"(1개): 부록 I.2 G1의 주소 보존(옛 다시 읽기가 버려진 뒤 주소가 새 상태의 것 그대로). `src/view/tree.test.ts` "`AC-03` 트리"(6개 이상): 예제의 순서와 이름, `order`가 같은·없는·묶음 없는 것을 섞은 모델, "묶음 없음", 필터를 거친 수. `src/view/filter.test.ts`(6개 이상. AC 번호는 단계 7에서 단다): 항목(스키마 없음 포함), 예제에는 없음, 목록·검색·트리의 수가 거른 것. `src/view/search.test.ts` "`AC-21` 검색"(10개 이상): `주문`의 차례, 같은 것 → 앞이 같은 것 → 나머지, 엔터티 먼저, NFC(조합형 한글), 50건과 나머지 수(합성 엔터티 60개). 구성요소(시험마다 새 저장소. DOM 정리는 `test-setup.ts`): `Shell.test.tsx`(4개 이상), `TopBar.test.tsx`(8개 이상: 모델 하나·둘, 라디오가 열린 탭의 값, `issues-button`의 글 셋, 단축키), `LeftPanel.test.tsx`(10개 이상: `tree-*`, `schema-filter`(스키마 둘인 모델. 예제는 없음), `search-*` 다섯 상태, `entity-row-*`), `Notices.test.tsx`(6개 이상: 종류마다 `notice-<종류>`·`-close`, `-action`은 둘에만).
- [x] 5.7 **PW**: `e2e/tree.spec.ts` "`AC-03`"(2개 이상): 예제 트리의 글과 순서, 누르면 탭 하나·다시 눌러도 하나. `e2e/models.spec.ts` "`AC-02`"(1개 이상): OPFS에 모델 둘(`a`, `b`. 예제 사본 둘)을 쓰고 부록 그대로 → 새로고침 → `a`, 다시 `b`로 가면 탭 둘과 열린 탭(진짜 IndexedDB). `e2e/reopen.spec.ts` "`AC-09`"(2개 이상): OPFS 폴더를 연 뒤 새로고침하면 고르지 않고 같은 모델·탭, 주소가 없을 때와 있을 때. `e2e/dictionary.spec.ts` "`AC-23`"(2개 이상): 모델 폴더를 열면 `notice-dictionary`, 프로젝트 폴더를 열면 없고 `model()`의 사전 수가 0이 아님.
- [x] 5.8 **깨뜨려 확인할 것**: (1) 드러내기의 첫 영역을 바깥 상자까지 셈 → `reveal.test.ts`의 `table/order`가 `party`로 가 실패 (2) 검색의 NFC를 뺌 → 조합형 사례 실패 (3) 주소 문법에서 `!'()*`를 뺌 → 왕복 표본 실패 (4) 기억의 쓰기가 탭을 빠뜨림 → `models.spec` 실패 (5) 옛 다시 읽기가 버려진 뒤에도 주소를 씀 → `generation.test.ts`의 G1 address 실패.
- [x] 5.9 **검증**: 관문 5(`generation.test.ts`의 하한이 이 단계부터 9). 커밋(`Add the address, the frame, the top bar and the left panel`).

### 단계 6: 캔버스의 계산

**목표**: `src/view/`의 순수 함수가 열린 탭의 노드와 엣지(부록 F의 `view()`)를 내고, 부록 E의 기하가 예제의 수 그대로다. DOM이 없다. · **위험**: 🟢 · **분량**: 1.0일 · **요구사항**: FR-12(대상, 자리, 크기, 머리, 속성 줄), FR-13(대상, 선의 종류, 길, 끝 기호, 서브타입), FR-14(고르기의 타일 셈), FR-18(`view()`), 결정 6·18·19 · **AC**: 없다(AC-01, AC-04, AC-14, AC-18~AC-20을 먼저) · **독립 리뷰 대상**

- [x] 6.1 `boxes.ts`(대상: 영역·전체, 필터, 범위. 높이 `32 + 줄 × 24 (+1)`, 너비 `width`·196, `color`, 머리 글, 줄의 차례와 키 표시), `types.ts`(`typeText`. 부록 E.1. `dbms`는 첫 `targets`나 `''`), `grid.ts`(부록 E.2), `ghosts.ts`(부록 E.3), `routes.ts`(부록 E.4의 1~6. 반올림, 꺾임점 있는 선의 빈 자리, 재귀, `stroke-dashoffset`), `markers.ts`(부록 E.5. 관계마다 `d` 하나), `subtype.ts`(부록 E.6), `cull.ts`(부록 E.7의 타일 한 변·화면 사각형·길 사각형 40), `view.ts`(`buildView(model, tabState)` → 부록 F `view()`. 서브타입 선 ID `<서브타입 id>:<멤버 엔터티 id | super>`).
- [x] 6.2 `src/debug.ts`의 `view()`가 `buildView`를 부른다(**임시 3을 지운다**).
- [x] 6.3 **테스트**: `src/view/nodes.test.ts` "`AC-01`·`AC-18`·`AC-19` 노드와 엣지"(20개 이상. 예제의 세 영역과 전체): `sales` 상자 다섯의 자리와 `order` 너비 240, `order_bills_to`의 길 `(236, 380) → (520, 380) → (520, 217)`, `order_ships_to`의 `(236, 406) → (308, 406) → (308, 158) → (380, 158)`, `party`의 격자(`y2 = 249`), 선의 종류와 선분 수, `party`의 서브타입 선 셋, `catalog`의 범위(논리명에 `product_tag` 없고 `product_has_tag` 있음, 물리명은 반대), `order`의 `key` 줄 넷·`entity` 0, `주문` ↔ `ORDERS`, 논리명의 `order`에 `created_at` 없음·물리명에 `total_amt` 없음, 높이 `address` 129·`order` 177. `types.test.ts`(8개 이상): 부록 E.1의 네 줄, `targets`를 뺀 사본에서 물리명 = 논리 타입 표기, 예제 `order`의 `postgresql`(분석 4.1의 값). `grid.test.ts`(4개 이상): 열 수, 줄 높이, 일부만 놓인 배치. `ghosts.test.ts` "`AC-20` 바깥 상자"(6개 이상): `sales`의 넷(논리 `tag`, 물리 `product_tag`)과 `x = 1060`, `y` 40·120·200·280, 전체 탭에는 없음, 필터와 범위. `routes.test.ts`(12개 이상): 변 고르기 셋, 나누기의 두 열쇠(서브타입 선 포함, 분석 W13의 `customer` 아래 변), 꺾임점의 빈 자리, 직각 두·세 토막, `right`·`right`, 재귀 네 토막, 대시 이어짐. `markers.test.ts`(8개 이상): 기호 다섯과 조합, `exactly`의 글, 다대다. `subtype.test.ts`(5개 이상): 기호 자리, 묶음 둘의 44, 밑줄 셋, 판별 속성. `cull.test.ts`(8개 이상): 타일 한 변(배율 1, 0.4, 0.05), 부록 E.7 (a)(b)(c)의 길이 화면 사각형과 겹침, 타일 열쇠가 같은 화면 이동에서 그대로.
- [x] 6.4 **깨뜨려 확인할 것**: (1) 꺾임점 있는 선을 `n`에서 뺌 → `(236, 406)` 사례 실패 (2) 바깥 상자의 간격을 48로 → `ghosts.test.ts` 실패 (3) `resolveType`의 셋째 인자를 뺌 → 타입 검사(`pnpm lint`)가 실패 (4) 길의 사각형을 끝 상자로만 → `cull.test.ts`의 (a) 실패.
- [x] 6.5 **검증**: 관문 6. 커밋(`Compute the canvas nodes, routes and markers`).

### 단계 7: 캔버스 그리기

**목표**: React Flow가 상자를, 뷰포트 안의 우리 SVG 층이 관계선과 서브타입 선을 그리고, 단계·미니맵·범례·확대 버튼·탭 줄·탭마다의 뷰포트·화면 맞춤·드러내기의 가운데 두기가 돈다. 성능 표시 둘을 남긴다. · **위험**: 🟡 · **분량**: 1.25일 · **요구사항**: FR-12(탭 줄, 선택), FR-13(선 그리기, 범례), FR-14 전부, FR-18(`whenIdle`의 두 프레임) · **AC**: AC-01, AC-04, AC-14, AC-18, AC-19(AC-20, AC-25를 먼저) · **따르는 답**: P-02(2장 8)

- [x] 7.1 `Canvas.tsx`(FR-14의 설정. `nodesDraggable={false}`, 잇기 없음, `Handle` 없음, 엣지 없음, `Background` 점 20px, `MiniMap`(`minimap`), "React Flow" 표시 그대로(결정 26), `data-testid="canvas"`와 `data-tier`), `EntityNode`·`GhostNode`·`SubtypeNode`(`node-<id>`, `node-<id>-attr-<속성>`, `ghost-<id>`, `subtype-<id>`. 단계별 글, `data-selected`, 선택 고리), `RelationshipLayer.tsx`(부록 E.7: `ViewportPortal` 안의 `<svg data-testid="relationships">`, 선마다 `memo`, 타일 열쇠 선택자, 단계 선택자, 선택에 닿은 선은 강조색), `Legend.tsx`(`legend`, `legend-toggle`), `ZoomButtons.tsx`(`zoom-in`, `zoom-out`, `aria-label`).
- [x] 7.2 `src/state/viewport.ts`: 단계 선택자(0.5, 0.3), 탭마다의 뷰포트(세션), 처음 열 때 화면 맞춤, 드러내기의 가운데 두기를 받음, `fit-view`(**임시 6을 지운다**).
- [x] 7.3 `TabBar.tsx`(`tab-bar`, `tab-all`, `tab-area-<id>`, `-close`, `role="tablist"`, 화살표, 마지막은 닫지 못함). 캔버스 자리(**임시 5를 지운다**).
- [x] 7.4 `whenIdle()`의 두 프레임을 캔버스가 그린 뒤로(부록 I.1). 성능 표시(P-02): 컨트롤러가 모델을 상태에 적는 때 `performance.mark('erd:model-loaded')`, 캔버스가 노드를 측정한 뒤 두 프레임 뒤에 `performance.mark('erd:canvas-ready')`. 두 이름은 글자 그대로 쓴다(관문 10이 원본과 `dist/assets`에서 찾는다).
- [x] 7.5 **테스트**: `src/ui/TabBar.test.tsx`(6개 이상), `src/state/viewport.test.ts`(6개 이상: 단계의 경계 0.5·0.3, 탭을 바꿨다 돌아오면 뷰포트, 처음 열 때만 맞춤, 드러내기의 배율). `src/view/filter.test.ts`에 `view()`의 필터 사례를 더하고 이름에 `AC-04`를 단다(스키마 둘인 합성 모델의 작은 판. 한쪽 끝이 가려진 관계 없음, 서브타입 기호의 남은 멤버).
- [x] 7.6 **PW**: `e2e/example.spec.ts` "`AC-01`"(2개 이상): 예제를 열어 `model().manifest.data.id`, `state().model`, 트리 셋, `layouts` 둘, `sales`·`party`의 `view()` 값, 문제 0, `performance.getEntriesByName('erd:model-loaded')`·`('erd:canvas-ready')`가 하나씩 있고 차례가 맞음. `e2e/canvas.spec.ts` "`AC-18`·`AC-19`·`AC-20`·`AC-25` 캔버스"(6개 이상): `order_ships_to`의 `<g>` 안 대시 `<path>`들과 `order_contains_item`의 대시 없는 `<path>`, `party`의 서브타입 기호와 선 셋, `catalog`의 범위 둘, 수준 `key`·`entity`와 이름 전환의 DOM, 바깥 상자 넷을 누르면 선택(AC-20의 링크는 단계 8에서 더한다), 부록 D의 "PW" 줄 전부(단계 `head`·`box`와 `entity`에서 없음, 전체 탭에 `ghost-*` 없음, `edge-<id>` 안의 `<path>` 수가 단계마다). `e2e/structure.spec.ts` "`AC-14` 구조"(5개: 가~마. 363 테이블은 `e2e/support/big.ts`, (마)는 `e2e/support/scenes.ts`가 OPFS에 쓴 작은 모델 셋). `e2e/filter.spec.ts` "`AC-04`"(2개 이상): 스키마 둘 합성 모델(`syntheticSchema(SYNTHETIC_SEED, 363, 2)`)에서 한 스키마 → 목록·검색·`view()`가 그 스키마뿐이고 가려진 관계 없음, "전체 스키마" → 처음과 같음, 예제에 `schema-filter` 없음.
- [x] 7.7 **깨뜨려 확인할 것**: (1) 비식별 선을 `d` 하나로 → 구조 (가) 실패 (2) 단계 선택자 대신 배율 전체를 구독 → 성능은 단계 9가 보지만 구조 (나)는 그대로일 수 있음을 7장에 적는다 (3) 관계선 층의 고르기를 끝 상자 사각형으로 → 구조 (마) 실패 (4) `onlyRenderVisibleElements`를 끔 → 구조 (다) 실패 (5) 표시 이름을 바꿈 → `example.spec`과 관문 10 실패.
- [x] 7.8 **검증**: 관문 7. 커밋(`Draw the read-only canvas`).

### 단계 8: 오른쪽 패널, 검증 탭, 상태 화면, 접근성

**목표**: 오른쪽 패널의 속성·검증 탭과 너비 조절, 상태 화면 전부, 명암·키보드·크기가 스펙대로이고, 감시·주소·검색·깨진 모델의 끝에서 끝 시험과 AC-28의 목록·검색·주소 세 길의 브라우저 시험이 돈다. · **위험**: 🟡 · **분량**: 1.5일 · **요구사항**: FR-10(오른쪽 너비, 문제 수 버튼이 검증 탭으로), FR-15, FR-16, FR-07(PW 한도), FR-14(드러내기의 세 길) · **AC**: AC-11, AC-15, AC-20, AC-21, AC-22, AC-24, AC-25, AC-28 · **따르는 답**: P-05(읽는 중의 200 ms), P-06(라디오)

- [x] 8.1 `src/ui/right/`: `RightPanel`(`panel-tab-attributes`·`panel-tab-issues`, `role="tablist"`), `AttributesTab`(`entity-empty`, `entity-header`, `entity-area-link-<id>`(드러내기), `attr-table`(`<th scope="col">`, `attr-row-<id>`, `data-highlighted`, 타입 칸 두 줄), `key-list`, `relationship-list`·`relationship-row-<id>`(드러내기)), `IssuesTab`(`issue-list`, `issue-row-<n>`, `issue-more`, `issue-empty`. 오류 먼저, 200건), `Resizer`(`right-panel-resizer`, `role="separator"`, 320~720, 화살표 16px, 기억).
- [x] 8.2 `src/ui/screens/`: `screen-loading`(200 ms. P-05: 처음 열기와 모델 전환 모두 같은 구성요소, 같은 규칙), `screen-no-model`, `screen-model-error`, `canvas-empty`·`clear-filter`, `screen-error`(오류 경계, 500자, "다시 읽기").
- [x] 8.3 `src/ui/theme.ts`(Design System의 밝은 테마 값), 초점 고리 2px, 크기(36~40, 44), 아이콘 버튼의 `aria-label`.
- [x] 8.4 **테스트**(시험마다 새 저장소·컨트롤러, 2장 16): `src/ui/RightPanel.test.tsx`(12개 이상: `order`의 속성 일곱과 열 여섯, `논리`·`물리` 표시, 타입 칸, 키 목록(AK·IE가 있는 엔터티), 관계 목록, 링크를 누르면 드러내기), `src/ui/IssuesTab.test.tsx`(5개 이상: 차례, 줄의 꼴, 200건과 나머지, 문제 없음), `src/ui/Screens.test.tsx` "`AC-24` 상태 화면"(8개 이상: 화면 여섯, 200 ms 안이면 읽는 중이 안 보임(처음 열기와 전환 둘 다), `folder-lost`에서도 마지막 모델과 띠, 빈 탭과 필터 풀기), `src/ui/testids.test.tsx` "`AC-25` data-testid"(15개 이상: 부록 D에서 확인이 "구성요소"인 줄마다 그 상태를 만들어 모두 있는지. 줄의 목록을 시험 안에 표로 옮겨 적는다), `src/ui/contrast.test.ts` "`AC-25` 명암"(3개 이상: 쓰는 색 쌍마다 4.5 이상. WCAG 상대 휘도 공식).
- [x] 8.5 **PW**. AC-28의 사례는 모두 같은 것을 확인한다: 이름 전환 라디오(`role="radio"`의 `aria-checked`)가 요구대로인지, `node-<id>`가 있고 `data-selected`인지, 그 뒤 기억이 쓰이기를 기다려(`whenIdle`) 새로고침하면 바뀐 이름 설정이 남는지(`order` 대조는 처음 설정 그대로). 논리 전용 엔터티를 더한 사본은 도우미 `e2e/support/logical-copy.ts`가 예제 사본에 `scope: logical` 엔터티 하나(`catalog` 영역)를 더해 OPFS에 쓴다(저장소의 예제는 고치지 않는다).
  - `e2e/url.spec.ts` "`AC-15`·`AC-28` 주소"(6개 이상): `AC-15` 셋: `table/order`(선택, `node-order`, 표의 일곱), `area/catalog`, `area/party/table/order`(바깥 상자). `AC-28` 셋: (1) 새 세션의 `table/product_tag`(논리명에서 물리명으로, 새로고침 뒤 기억) (2) 논리 전용 사본의 `table/<논리 전용 id>`(물리명에서 논리명으로) (3) `order` 대조: 물리명·논리명 각각에서 `table/order`로 가도 설정 그대로.
  - `e2e/search.spec.ts` "`AC-21`·`AC-28` 검색과 목록"(8개 이상): `AC-21` 셋: `주문`의 차례, 363 테이블의 흔한 낱말 50건과 `search-more`, 속성 결과 → 선택과 `data-highlighted`. `AC-28` 다섯: (1) 논리명에서 목록의 `entity-row-product_tag`를 누름 → 물리명, `node-product_tag` 선택, 새로고침 뒤 기억 (2) 논리명에서 `product_tag`를 검색해 누름 → 같음 (3) 논리 전용 사본, 물리명에서 목록의 그 줄을 누름 → 논리명 (4) 같은 사본, 물리명에서 검색해 누름 → 논리명 (5) `order` 대조: 목록과 검색으로 눌러도 설정 그대로.
  - `e2e/watch.spec.ts` "`AC-11`·`AC-24` 밖에서 고치기"(8개 이상): OPFS(시험이 직접 쓴다)와 끌어놓은 임시 폴더(Node가 고친다) 각각 (가)~(라), 무시하는 폴더 셋(`reloads` 그대로), 같은 내용(`revision` 그대로), 탐색 수 0과 탭·선택·뷰포트 그대로, 훑기(`FileSystemObserver`를 지운 페이지, 한도 8초), AC-24 (나)(다)(OPFS). 단언은 `e2e/support/poll.ts`의 되풀이(감시 3초, 훑기 8초).
  - `e2e/broken.spec.ts` "`AC-22`"(2개 이상): 엔터티 파일을 어긋나게 → 그 엔터티 없이, `issues-button`의 오류 수, 검증 탭의 줄. `model.yaml`을 깸 → `screen-model-error`. 고치면 돌아옴.
  - `e2e/a11y.spec.ts` "`AC-25` 접근성"(3개 이상): 목록 줄·탭·트리 줄의 높이 44 이상, Tab으로 닿는 대상의 초점 고리, `aria-label`.
  - `e2e/canvas.spec.ts`에 AC-20의 주제영역 링크 사례를 더한다.
- [x] 8.6 **깨뜨려 확인할 것**: (1) 감시의 모으기를 1초로 → `watch.spec`은 통과할 수 있으나 `signals.test.ts`가 실패(둘이 다른 것을 본다는 확인) (2) 오류 경계를 뺌 → `Screens.test.tsx` 실패 (3) 목록 줄을 40px로 → `a11y.spec` 실패 (4) 속성 표가 이름 설정을 따름 → `RightPanel.test.tsx` 실패 (5) 목록의 클릭이 드러내기를 거치지 않고 선택만 바꿈 → `search.spec`의 AC-28 (1)(3) 실패 (6) 드러내기가 이름 설정을 기억에 쓰지 않음 → AC-28 사례의 새로고침 단언 실패.
- [x] 8.7 **검증**: 관문 8. 커밋(`Add the right panel, the state screens and accessibility`).

### 단계 9: PWA와 성능

**목표**: 설치할 수 있고 오프라인에서 열리며(P-03의 두 사례), 새 빌드가 새 캐시로 갈아타고, 363 테이블이 예산 안이다. · **위험**: 🟠(서비스 워커는 배포 뒤 되돌리기 어렵다. 배포는 이 기능에 없다) · **분량**: 1.0일 · **요구사항**: FR-17, FR-20(성능) · **AC**: AC-05, AC-06, AC-13, AC-30 · **독립 리뷰 대상** · **따르는 답**: P-02(잴 때의 표시), P-03

- [x] 9.1 `public/manifest.webmanifest`(FR-17 그대로. `id` 없음), 아이콘 192·512(단색 바탕의 글자. 우리가 만든 PNG), `index.html`의 매니페스트 링크와 `theme-color`.
- [x] 9.2 `public/sw.js`(틀. 약 40줄: `install`에서 `new Request(경로, { cache: 'reload' })`로 받아 `erdmaker-<버전>`에 넣고 `skipWaiting()`, `activate`에서 다른 `erdmaker-*`를 지우고 `clients.claim()`, `fetch`는 같은 출처 `GET`만, 탐색은 `./`, 나머지는 `cache.match(request, { ignoreVary: true })` 먼저), `build/sw.ts`(`precacheVersion`, `writeServiceWorker(dist, 틀)`: 목록은 `sw.js`를 뺀 산출물 전부, `index.html`은 `./`), `vite.config.ts`의 SW 플러그인(`apply: 'build'`, `closeBundle`), `src/pwa.ts`(2장 11).
- [x] 9.3 **테스트**: `src/pwa-build.test.ts` "`AC-30` 버전"(5개 이상): 내용 한 바이트만 달라도 다른 값, 경로가 달라도 다른 값, 차례와 무관, 임시 폴더의 가짜 `dist`에서 `writeServiceWorker`가 자리 표시를 모두 바꾸고 목록에 `sw.js`가 없고 `./`가 있음, 같은 입력이면 같은 `sw.js`.
- [x] 9.4 **PW**: `e2e/pwa.spec.ts` "`AC-05`·`AC-06`·`AC-30` PWA"(4개 이상):
  - **설치 가능 검사**(AC-05): 본 페이지 `["in-incognito"]`, `serviceWorkers: 'block'` 컨텍스트의 대조 페이지 `["in-incognito", "no-manifest"]`, 같은 컨텍스트의 본 페이지 `["in-incognito"]`.
  - **오프라인 (가)**(AC-06, P-03): 한 번 예제를 연 뒤 `setOffline(true)`, 새 페이지 `#/m/./table/order`가 200이고 기억한 예제가 저절로 열리며 `order` 선택.
  - **오프라인 (나)**(AC-06, P-03. 필수): (가)와 같은 컨텍스트(예제를 한 번 열어 기억이 있고, 서비스 워커가 캐시를 가진 상태)에서, 오프라인인 채로 (1) `about:blank` 페이지 하나를 연다(앱을 부팅하지 않는다. 같은 출처의 탐색이 아니므로 서비스 워커가 `./`를 주지 않는다) (2) 그 컨텍스트의 **앱 페이지를 모두 닫는다**(남은 것은 `about:blank` 하나. `context.pages()`로 확인) (3) `context.newCDPSession(blank)`로 `Storage.clearDataForOrigin({ origin: <baseURL의 출처>, storageTypes: 'indexeddb' })`을 보내고 끝을 기다린다(캐시 저장소와 OPFS는 지우지 않는다) (4) 새 페이지로 `./`를 연다 → 기억이 없으므로 저절로 열리지 않고 시작 화면(`state().status`가 `start`, `open-example`이 보임) → `open-example`을 눌러 예제가 열리고 `state().folder.kind`가 `opfs`. 페이지 안의 `indexedDB.deleteDatabase`는 쓰지 않는다(관문 10이 본다).
  - **새 버전**(AC-30): `e2e/support/static.ts`(`dist` 사본, `Cache-Control: max-age=600`, 기준 경로를 고를 수 있음. 부록 G.2 그대로, 한도 10초).
  - `e2e/perf.spec.ts` "`AC-13` 성능"(프로젝트 `perf`. 1개 이상): FR-20의 절차, `erd:model-loaded`에서 `erd:canvas-ready`까지(P-02), 3회의 중앙값, 넘으면 한 번 더, 잰 값을 모두 출력, `e2e/perf/`의 `summarize`와 입력 넷.
- [x] 9.5 **깨뜨려 확인할 것**: (1) `install`에서 `cache: 'reload'`를 뺌 → 새 버전 시험 실패(분석에서 재현됨) (2) 버전을 경로만으로 → `pwa-build.test.ts`와 새 버전 시험 실패 (3) 매니페스트에 `id: "./"` → 관문의 매니페스트 검사 실패 (4) (나)에서 `clearDataForOrigin`을 빼면 기억한 예제가 저절로 열려 시작 화면 단언이 실패(시험이 지우기에 기대고 있다는 확인).
- [x] 9.6 **검증**: 관문 9(성능까지 돈다. 다른 일과 겹치지 않게). 잰 값(3회와 중앙값)을 7장에 적고 리드에게 넘긴다(결정 기록). 커밋(`Make the viewer an installable offline app and measure it`). 관문이 단계 9의 수를 `docs/handoff/web-viewer-stage9-counts.json`에 적는다.

### 단계 10: 스펙 이관(리드), 문서와 마무리

**목표**: 리드가 받은 답을 스펙에 옮겨 다시 고정하고, FR-21의 문서가 구현을 따른다. · **위험**: 🟢 · **분량**: 0.5일 · **요구사항**: FR-21 · **AC**: AC-27

- [x] 10.0 **스펙 이관(리드. 10.1 전에)**:
  1. 리드가 `docs/handoff/web-viewer-pending-spec.md`의 답(P-01~ 끝 번호)과 **승인한** AC 좁히기(예: CI 결과에 따른 AC-05. 스펙 7장 5)만 `docs/specs/web-viewer.md`와 `docs/specs/web-viewer-appendix.md`에 옮긴다. 다른 파일(특히 `CLAUDE.md`, `planning.md`, `stage1-backlog.md`, 코드)은 이 커밋에 넣지 않는다. 커밋 하나(`Record the implementation answers in the web viewer spec`).
  2. 리드가 그 커밋의 문서 diff(`git diff <앞 고정> <새 커밋> -- docs/specs`)를 항목마다 `pending-spec`과 견줘, 답과 승인한 좁히기 밖의 변경이 없음을 본다. 결정 기록에 "스펙 다시 고정: <앞 커밋> → <새 커밋>, 옮긴 항목 P-..."를 적는다.
  3. 리드가 `docs/handoff/web-viewer-spec.txt`를 새 커밋으로 바꾼다. 관문은 그 뒤로 새 고정과 견준다(2의 고정 문서, 5의 면제는 기준에서 고정까지 바뀐 경로 가운데 구현·설정 경로를 뺀 것뿐이다).
  4. 관문 9가 남긴 수(`web-viewer-stage9-counts.json`)는 그대로 둔다.
  - 병합 전에 AC를 더 좁히게 되면(R.3) 같은 절차(이관 커밋 → diff 확인 → 다시 고정)를 되풀이하고 관문 10을 다시 돈다. 구현자는 스펙을 고치지 않는다.
- [x] 10.1 `CLAUDE.md`: FR-21의 다섯 곳(지금 상태의 `web`, 기술 스택 표, 명령(`pnpm --filter web dev`, `test:e2e`, `test:e2e:perf`, `pnpm exec playwright install chromium`, 포트 4310·4311과 `strictPort`, 새 `pnpm test` 시간과 파일 수, CI 작업 셋), Test Environment(`open-example`, P3 풀림, 예제의 관계 수), Design System(F09가 넣은 것과 뒤 기능의 것)). "채택 여부는 … 판정 뒤에 확정한다"를 지운다. 미리보기 4311을 사람이 쓴 뒤 옛 서비스 워커를 개발자 도구에서 지우는 법을 적는다.
- [x] 10.2 `docs/planning.md`(3.7, 5.2, 5.3 표, 6장 주소, 7.3), `docs/stage1-backlog.md`(F09 상태, 첫날의 결과, P3·P4, 진행 기록, F10·F11·F12·F14로 넘긴 것). `docs/format-v0.md`는 고치지 않는다.
- [x] 10.3 7장을 채운다(단계별 수, 시간, 정한 세부, 임시 동작이 모두 지워졌는지).
- [x] 10.4 **검증**: 관문 10(새 고정과 견준다). 커밋(`Document the web viewer`).

### 병합 전 (리드)

- [ ] R.1 `agent-browser` 시나리오 S1~S8(부록 G.1, 개발 서버 4310. 관문과 겹치지 않게)과 디자인 리뷰(Design System 대조, S3의 찍은 화면). 고칠 것이 나오면 커밋하고 관문 10을 다시.
- [ ] R.2 사람 확인 H1~H5(사용자와 실제 Chrome 정식판. 가능하면 Edge). AC-07, AC-10을 닫는다. 결정 기록에 브라우저 판·OS·결과.
- [ ] R.3 결정 기록: 성능 3회 값(AC-13), 구현한 길로 잰 관계선 비용, 브라우저의 `loadModel` 값, CI의 설치 가능 검사 결과(AC-05. 다르면 스펙 7장 5대로 좁히고 10.0의 절차로 옮겨 다시 고정한다).
- [ ] R.4 Codex 마지막 리뷰, PR, CI 작업 셋(`check`, `db`, `e2e`) 통과, 스쿼시 병합.

## 5. 품질 관문

### 관문 스크립트

`docs/handoff/web-viewer-gate.sh`(올리지 않는 폴더. 리드가 `pre`를 돌려 고친다). 쓰기: `bash docs/handoff/web-viewer-gate.sh <pre|0-10>`. 보는 것:

| # | 무엇 | 단계 |
| --- | --- | --- |
| 0 | 다른 vitest·playwright 실행이 없고(`GATE_ALLOW_BUSY=1`이면 넘긴다) 포트 4310·4311에 듣는 소켓이 없다(`ss -Htln`) | 전부 |
| 1 | 브랜치 `feature/web-viewer`, 기준 커밋과 스펙 커밋(`web-viewer-spec.txt`. 단계 10에서 리드가 다시 고정)이 있고 차례가 맞다 | 전부 |
| 2 | 고정한 문서: 스펙·부록·분석 셋·`format-v0.md`는 언제나, `CLAUDE.md`·`planning.md`·`stage1-backlog.md`는 단계 10 전까지 고정한 스펙 커밋 그대로. 스펙을 통째로 허용하는 길은 없다(바꾸려면 10.0의 다시 고정) | 전부 |
| 3 | 고치지 않는 경로(`packages/core`·`cli`·`mcp`, `format`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.db.config.ts`, `docker-compose.test.yml`)가 기준과 같고 추적되지 않는 새 파일도 없다. 단계 1 전에는 `packages/web`과 루트 설정 일곱도 | 전부 |
| 4 | 앞 기능의 테스트 204개(`web-viewer-prior-tests.list`)가 기준에 있고 바뀌지 않았다 | 전부 |
| 5 | 계획 밖의 변경이 없다(커밋·색인·작업 폴더·추적되지 않는 것. 이름 바꾸기는 둘 다. 자기 시험 먼저). 허용: 계획·결정 기록, 단계 1부터 `packages/web/`과 루트 설정 일곱, 단계 10에 문서 셋. 기준에서 고정한 스펙 커밋까지 바뀐 경로는 면제하되 구현·설정 경로(`packages`, `format`, 루트 설정 등)는 면제에서 뺀다 | 전부 |
| 6 | `spikes/`를 추적·스테이징하지 않고 해시가 그대로 | 전부 |
| 7 | 로컬 경로와 `spikes`라는 글: `packages/web`은 전부(추적되지 않는 것 포함), 루트 설정(`package.json`, `vitest.config.ts`, `eslint.config.js`, `ci.yml`, `.gitignore`, `.prettierignore`)은 **기준 커밋에 견줘 더한 줄만**(기준 `eslint.config.js`의 `'spikes/**'`는 통과한다). 무늬와 "더한 줄" 거르기의 자기 시험 먼저 | 전부(루트는 1~) |
| 8 | 의존성(키와 범위 글자), 루트 `package.json`이 기준 + 둘, 잠금의 `packages:` 절에서 받은 판과 없어야 할 것, `zustand`가 `packages:` 절에서 한 판(`snapshots:`의 peer 키는 세지 않는다. 한 판·두 판 표본으로 자기 시험 먼저), 잠금은 단계 1 커밋 하나에서만, 단계 2부터 루트 설정의 커밋하지 않은 변경 없음, 설정의 글(Vitest의 `web-dom`과 `setupFiles`의 `test-setup.ts`, 그 파일의 `afterEach`·`cleanup`, ESLint, 무시 목록, Playwright, Vite, tsconfig의 `exclude`, CI의 `check`·`db`가 기준 그대로이고 `e2e`가 끝에 있음, `.github`에 다른 새 파일 없음), 오프라인 설치 | 1~ |
| 9 | 빌드, `pnpm test`(JSON 보고서), 린트, `validate:format`, `dist`에 시험 파일(`test-setup` 포함) 없음 | 전부 |
| 10 | FR-19 이름의 뒷받침 검사(`src/fs/`·시험·시험 도우미 밖의 `packages/web/src`에 열하나가 글자로 없음. 본 검사는 `boundary.test.ts`)와 `dist/example-shop.json`이 예제 29 파일 그대로(2~), 성능 표시 `erd:model-loaded`·`erd:canvas-ready`가 원본과 빌드에 있음(7~), 매니페스트·`sw.js`·`index.html`과 `pwa.spec`의 `Storage.clearDataForOrigin`(`'indexeddb'`)이 있고 `deleteDatabase`가 없음(9~) | 2~ |
| 11 | `pnpm test:e2e`(JSON 보고서, 건너뜀·실패·flaky 0)(1~), `pnpm test:e2e:perf`(9~) | 1~ |
| 12 | 수: 파일마다의 하한(뒤 단계에서 오르는 하한 포함: `generation.test`는 5부터 9), 단계의 합, AC마다 그 파일의 태그(셈기의 자기 시험 먼저), 단계 9의 수를 적고 단계 10이 줄지 않음 | 전부 |
| 13 | 문서(FR-21) | 10 |

파일 표와 AC 표는 스크립트 안(`counts.cjs`)에 있고 이 계획의 1장·4장과 같다. 고치면 둘을 함께 고친다.

- (단계 8) (1) 모으기를 1초로(`GATHER_QUIET`) 하면 `signals.test.ts` 8개가 실패하고 `watch.spec`은 8개 모두 통과했다(둘이 다른 것을 본다). (2) `App`에서 오류 경계를 빼면 `Screens.test.tsx`의 앱 경계 시험, 경계가 오류를 잡지 않게(`getDerivedStateFromError`가 다시 던짐) 하면 두 시험이 실패했다. 200 ms를 0으로 하면 `Screens.test.tsx` 2개가 실패했다. (3) 목록 줄을 40px로 하면 `a11y.spec`의 크기 시험이 실패했다. (4) 속성 표가 이름 설정을 따르게 하면 `RightPanel.test.tsx` 3개가 실패했다. (5) 목록 줄의 클릭이 `select`만 하면 `search.spec`의 AC-28 (1)~(4)가 실패했다(검색 결과도 같은 `EntityRow`를 쓴다). (6) 드러내기가 탭의 `display`에 이름 설정을 쓰지 않게(위의 `names`만) 하면 `url.spec`의 AC-28 (1)(2)와 `search.spec`의 AC-28 (1)~(4)가 새로고침 뒤 단언에서 실패했다. 모두 되돌림.
- (단계 9) (1) `sw.js`의 `install`에서 `cache: 'reload'`를 빼면 AC-30 시험이 `Expected: "꼬리표" Received: "태그"`로 실패했다(새 캐시에 HTTP 캐시의 옛 `example-shop.json`). (2) 버전을 경로만으로 하면 `pwa-build.test.ts` 4개와 AC-30 시험(`expect(second).not.toBe(first)`)이 실패했다. (3) 매니페스트에 `id: "./"`를 넣으면 관문 10의 매니페스트 검사(같은 `node` 글을 떼어 돌림)가 `id (FR-17: not written)`로 실패했다. (4) (나)에서 `clearDataForOrigin`을 빼면 기억한 예제가 저절로 열려 `Expected: "start" Received: "ready"`로 실패했다. (5) P-47의 `dropModelLoaded()`를 빼면 새 `marks.test.ts` 시험이 `erd:canvas-ready`를 받아 실패했다(구현 전에 먼저 본 실패). 모두 되돌림.
### 시간

기준은 리드의 `pre`다. 아래는 목표이고 단계 4·8에서 겹치지 않게 재어 7장에 적는다.

| 무엇 | 목표 |
| --- | --- |
| `pnpm test`에 더하는 시간 | +15초 이하(웹 파일 42개. 메모리 어댑터와 예제만) |
| `pnpm test:e2e` | 단계 8에서 약 2~3분(파일 18개 × 2~8초 + 서버 1초). 이 컴퓨터에서는 그 앞에 약 127초를 더 기다릴 때가 있다: WSL(`networkingMode=mirrored`)이 한동안 쉰 `127.0.0.1` 포트로의 SYN을 버려, Playwright가 서버를 띄우기 전에 4311을 붙어 보는 것이 SYN 재시도(`tcp_syn_retries=6`)를 다 기다린다(머리의 "이 컴퓨터의 제약". CI와 무관) |
| `pnpm test:e2e:perf` | 약 2~4분(363 테이블 3회, 넘으면 한 번 더) |
| 관문 한 번 | 단계 1~8 약 7~9분, 단계 9·10 약 10~13분 |
- (단계 9 리뷰) 관문 `9` 한 번 540초(`pnpm test` 164초, `test:e2e` 213초, `test:e2e:perf` 124초). 새 웹 Vitest 시험은 합쳐 0.1초 안쪽이다. 첫 두 번은 0초에 멈췄다: 다른 세션이 남긴 기다리는 셸(`pgrep -f 'web-viewer-gate.sh 9'`가 제 명령줄에 걸려 끝나지 않는 `sleep` 고리. 시험을 돌리지 않는다)이 관문 0에 걸려 `vitest`·`playwright` 프로세스가 없음을 확인하고 `GATE_ALLOW_BUSY=1`로 돌렸고(포트 검사는 그대로), 한 번은 시험 글의 `keys:\n`이 경로 무늬에 걸려 정규식 `/^keys:$/m`으로 바꿨다.
- (단계 10) 관문 `10` 한 번 539초(`pnpm test` 163초, `test:e2e` 213초, `test:e2e:perf` 122초). 단계 9 리뷰 커밋의 관문과 같은 이유로 `GATE_ALLOW_BUSY=1`(다른 세션의 끝나지 않는 기다림 셸. `vitest`·`playwright` 프로세스와 4310·4311의 듣는 소켓이 없음을 먼저 확인했다). `CLAUDE.md`의 시간과 수는 이 관문의 값이다.

### AC별 확인 (단계 10)

| AC | 확인 |
| --- | --- |
| AC-01~AC-06, AC-08, AC-09, AC-11~AC-26, AC-28~AC-30 | 관문 `stage=10`의 12: AC마다 **그 AC에 적힌 파일마다** 이름에 `AC-<nn>`을 담은 통과 테스트(AC-14는 5, AC-29는 8, AC-28은 `url.spec` 3·`search.spec` 5 이상), 다른 웹 파일에 붙은 태그 없음, 단계 9의 수보다 줄지 않음 |
| AC-07, AC-10 | 사람(부록 H4, H1·H2). 4장 R.2 |
| AC-12의 나머지 | 리드가 모든 PW 파일과 AB 시나리오의 들어가는 길을 읽어 본다(R.1) |
| AC-13 | 관문 9·10의 `perf`와 결정 기록의 값(R.3) |
| AC-27 | 관문 10의 3(`git diff --stat main -- packages/core packages/cli packages/mcp`와 같은 뜻)과 CI `check` |

## 6. 위험과 대응

| # | 위험 | 가능성 | 대응 |
| --- | --- | --- | --- |
| 1 | **CI의 `e2e`를 돌려 본 적이 없다**(설치 가능 검사, 브라우저 설치, 첫 실행 시간) | 중간 | 단계 1에서 작업을 만들고 리드가 PR 초안을 일찍 올려 한 번 돌린다. 설치 가능 검사가 다르면 스펙 7장 5대로 AC-05의 단언을 좁힌다(리드 판단. 스펙에는 10.0의 절차로 옮긴다). `timeout-minutes: 30` |
| 2 | **밖에서 고친 것의 시험이 흔들린다**(감시 3초·훑기 8초, WSL의 파일 시스템) | 중간 | 단언은 한도까지 되풀이(`expect.poll`). 시간의 성질(모으기, 훑기의 주기)은 단위의 가짜 시계가 본다. 흔들리면 한도를 늘리지 말고 원인을 7장에 적고 묻는다 |
| 3 | **성능 예산을 넘는다**(구현한 길, 2px, 선택 강조, 변 나누기는 재지 않았다) | 낮음~중간 | 단계 7의 구조 시험이 조건 셋을 지킨다. 단계 9에서 넘으면 단계 선택자·타일 열쇠 구독을 먼저 본다. 예산은 바꾸지 않는다 |
| 4 | **React Compiler 규칙**(`set-state-in-effect`, `refs`, `purity` 등 대부분 `error`)이 흔한 꼴을 막는다 | 중간 | 상태는 zustand 선택자로, 효과 안의 `setState` 대신 저장소의 동작으로. 규칙을 끄지 않는다. 막히면 7장에 적고 묻는다 |
| 5 | **이 컴퓨터에서 `test:e2e`가 시험 전에 약 127초 기다린다**(WSL `networkingMode=mirrored`가 한동안 쉰 `127.0.0.1` 포트로의 SYN을 RST 없이 버려, Playwright의 시작 전 4311 확인이 SYN 재시도 127초를 다 기다린다. 시험 파일·브라우저와 상관없고 CI 러너는 RST를 주므로 무관), 관문이 길다 | 높음(이 컴퓨터) | 관문 하나에 두 번 돌리지 않는다. 시험의 한도는 늘리지 않는다. 줄이려면 `tcp_syn_retries=2`(머리의 "이 컴퓨터의 제약"). 시간을 7장에 적는다. CI 한도 30분 |
| 6 | **세대의 구멍**: `await` 뒤 쓰는 자리를 하나 빠뜨린다 | 중간 | 2장 2·4.2의 한 곳 거치기. 부록 I.2의 여덟과 리뷰어의 독립 재작성(단계 4), G1의 주소 단언(단계 5) |
| 7 | **happy-dom의 빈 곳**(`indexedDB`, OPFS, 측정 없음) | 낮음 | 키-값 주입(2장 12), 캔버스 대역(2장 5). 진짜는 PW |
| 8 | **서비스 워커가 개발을 방해한다**(미리보기 4311에 옛 워커) | 중간 | Playwright는 비영속 컨텍스트라 매번 새것이다. 사람이 4311을 쓴 뒤에는 개발자 도구에서 워커를 지운다(10.1에 적는다). 개발 서버에서는 등록하지 않는다 |
| 9 | **잠금 파일이 크다**(+827줄, 린트 전용 babel 열) | 낮음 | 분석 7장: 7.1.1 그대로. 관문이 단계 1 커밋 하나에서만 바뀌는지 본다 |
| 10 | **관문 스크립트를 돌려 보지 않았다**(계획 단계에 셸이 없었다) | 높음 | 리드가 `pre`와 단계 0의 헛돌지 않음 시험을 한다(4장 0.3). 자기 시험 넷이 무늬를 먼저 본다. 단계 1의 잠금 무늬(`packages:` 절의 `^  react@19.3.1:` 꼴)와 Playwright JSON의 모양은 단계 1의 첫 실행에서 리드가 고친다 |
| 11 | **시험 사이에 남는 DOM·구독·타이머**가 순서에 따른 실패를 낸다 | 중간 | 2장 16(`test-setup.ts`의 `cleanup`, 시험마다 새 저장소·컨트롤러, `dispose()`와 정리 단언) |
| 12 | **비공개 정보와 로컬 경로가 들어간다** | 낮음 | 관문의 7. 시험은 예제와 합성 모델만 쓴다 |
| 13 | **예제의 수가 구현과 다르다**(부록 E의 좌표, AC-01·AC-18~20) | 낮음 | 분석 5장과 D-07의 Codex 확인이 코어로 두 번 계산했다. 다르면 구현자 규칙 3 |
| 14 | **오프라인 (나)의 CDP 지우기가 듣지 않는다**(1.65의 Chromium에서 `Storage.clearDataForOrigin`의 `indexeddb`가 열린 연결이나 서비스 워커 때문에 남는 등) | 낮음~중간 | 앱 페이지를 모두 닫은 뒤 앱을 부팅하지 않는 `about:blank`에서 보낸다. 시작 화면 단언이 지워졌음을 밖에서 보여 준다(남아 있으면 앱이 저절로 열려 크게 실패한다). 다르게 돌면 구현자 규칙 7로 멈추고 묻는다 |
| 15 | **권한 요청이 사용자 활성화를 잃는다**(중간 층의 `await`) | 낮음 | `requestReadAccess`와 `reopenRemembered()`가 첫 문장에서 부른다(3.3·3.4). 단위 시험이 같은 호출 스택을 보고, 실제 확인은 사람 H1·H2 |

### 스펙에서 걸린 것과 답 (`pending-spec` P-01~P-06. 리드가 10.0에서 스펙에 옮긴다)

1. **AC-17의 PW 몫과 FR-18** → **P-01**: 시험이 Vite의 빌드 API로 `src/fs/handle-fs.ts`를 묶어 페이지에 넣고 OPFS 핸들로 부른다. `__erd`에 더하지 않는다(2장 7).
2. **AC-13 "캔버스 첫 화면"의 시작점** → **P-02**: `performance.mark('erd:model-loaded')`(모델을 다 읽어 상태에 적은 때)와 `performance.mark('erd:canvas-ready')`(노드 측정 뒤 두 프레임). 성능 시험이 둘 사이를 잰다(2장 8, 7.4, 9.4).
3. **AC-06의 "예제 열기가 되며"** → **P-03**: 둘 다 필수로 본다. (가) 기억한 예제가 오프라인에서 저절로 열리고 `order`가 선택된다 (나) 앱 페이지를 모두 닫고 CDP `Storage.clearDataForOrigin`(`storageTypes: "indexeddb"`. 캐시 저장소는 남는다)으로 기억을 지운 뒤 오프라인 새 페이지에서 `open-example`을 눌러 열린다. 앱 페이지로 탐색하면 서비스 워커가 앱을 부팅하므로 페이지 안의 `deleteDatabase`를 쓰지 않는다(9.4).
4. **FR-20 성능의 `workers: 1`**: 프로젝트 설정의 `workers`는 시제품에서 타입이 막혀 `as never`로 넘겼다. 파일이 하나라 어차피 작업자 하나다(2장 9). 결과는 같다(묻지 않은 것. 결과가 같아 계획에서 정했다).
5. **전체 탭의 이름** → **P-04**: 상태·기억·`view().tab`·`state().tabs`는 `'*'`, 주소는 `/all`, `data-testid`는 `tab-all`·`tree-all`(2장 6).
6. **모델 전환 중의 "읽는 중"** → **P-05**: FR-16과 같은 200 ms 규칙을 따른다(8.2).
7. **부록 D의 라디오 상태** → **P-06**: `role="radiogroup"` 안의 `role="radio"`와 `aria-checked`. `aria-pressed`는 쓰지 않는다(5.4).
8. **FR-03 "그 클릭 안에서 `requestPermission`"과 FR-19 "`src/fs/` 밖에 `requestPermission`이 없다"**: 둘 다 지킨다. 클릭 처리기는 파일 층의 중립 이름 `requestReadAccess`를 `await` 전에 부르고, 그 함수가 `src/fs/open.ts` 안에서 `handle.requestPermission`을 바로 부른다(2장 17, 3.3~3.5. 리드 판정, 계획 리뷰 2회차). 결과는 스펙 그대로라 `pending-spec`에 더하지 않는다.

### 남은 확인 (아직 열린 것. 모두 단계 1의 첫 관문에서 리드가 본다)

1. 잠금 파일의 꼴: 관문 8의 `packages:` 절 거르기와 키 무늬가 실제 잠금 파일에 맞는지.
2. Playwright JSON 보고서의 꼴(`suites[].file`, `specs[].tests[].status`)과 `PLAYWRIGHT_JSON_OUTPUT_FILE`이 1.65에서 그대로인지.
3. `pnpm install --frozen-lockfile --offline`이 새 의존성으로도 도는지.

## 7. 구현 기록

(구현하면서 적는다. 이 절의 변경은 각 단계의 커밋에 넣는다)

### 기준선과 단계별 수

| 단계 | 날짜 | Vitest 파일 | 통과 | 건너뜀 | `pnpm test`(초) | PW 파일 · 통과 | `test:e2e`(초) | 비고 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| pre | | | | | | — | — | 리드 |
| 1 | 2026-12-02 | 202 | 6,582 | 3 | 163 | 1 · 2 | 130 | 웹 +2파일 +10. 관문 한 번 325초 |
| 2 | 2026-12-02 | 207 | 6,755 | 3 | 158 | 2 · 7 | 129 | 웹 +5파일 +173(`path` 49, `handle-fs` 60, `probe` 10, `example-bundle` 4, `boundary` 50), PW `adapter` 5. 관문 한 번 323초 |
| 3 | 2026-12-02 | 211 | 6,834 | 3 | 160 | 3 · 9 | 130 | 웹 +4파일 +77(`watch` 30, `signals` 13, `open` 22, `StartScreen` 12), PW `unsupported` 2. 관문 한 번 약 330초 |
| 4 | 2026-12-02 | 218 | 6,952 | 3 | 160 | 4 · 11 | 130 | 웹 +6파일 +69(`generation` 8, `reload` 17, `controller` 19, `memory` 12, `notices` 6, `debug` 7), PW `drop` 2. 관문 한 번 324초 |
| 5 | 2026-12-02 | 227 | 7,126 | 3 | 159 | 8 · 18 | 134 | 웹 +9파일 +125(`url` 55, `reveal` 14, `tree` 6, `filter` 6, `search` 11, `Shell` 5, `TopBar` 9, `LeftPanel` 11, `Notices` 7, `generation` +1), PW `tree` 2, `models` 1, `reopen` 2, `dictionary` 2. 관문 한 번 330초 |
| 6 | 2026-12-02 | 236 | 7,288 | 3 | 162 | 8 · 18 | 133 | 웹 +8파일 +90(`nodes` 25, `types` 9, `grid` 6, `ghosts` 8, `routes` 16, `markers` 9, `subtype` 7, `cull` 8, `debug` +2). PW는 그대로. 관문 한 번 332초 |
| 7 | 2026-12-02 | 238 | 7,331 | 3 | 161 | 12 · 34 | 192 | 웹 +2파일 +43(`TabBar` 7, `viewport` 13, `filter` +5, 나머지 18은 "Address the stage 5 review" 커밋의 것. `Shell`은 바꿔 수 그대로), PW `example` 2, `canvas` 7, `structure` 5, `filter` 2. 관문 한 번 392초 |
| 8 | 2026-12-02 | 243 | 7,401 | 3 | 163 | 17 · 62 | 209 | 웹 +5파일 +56(`RightPanel` 16, `IssuesTab` 6, `Screens` 12, `testids` 18, `contrast` 4), PW `url` 6, `search` 8, `watch` 8, `broken` 2, `a11y` 3, `canvas` +1. 관문 한 번 412초 |
| 9 | 2026-12-02 | 245 | 7,416 | 3 | 162 | 18 · 69, perf 1 · 1 | 212, perf 123 | 웹 +1파일 +10(`pwa-build` 9, `marks` +1(P-47)), PW `pwa` 4, `perf` 1(프로젝트 `perf`). 관문 한 번 536초 |
| 10 | 2026-12-02 | 246 | 7,432 | 3 | 163 | 18 · 71, perf 1 · 1 | 213, perf 122 | 단계 9 커밋 뒤의 두 리뷰 커밋으로 Vitest +1파일 +16, PW +2(단계 9 리뷰 커밋: `sw` 5, `pwa-build` +1, `contrast` +1, `grid` +2(P-48). 나머지는 단계 8 리뷰 커밋). 이 단계는 문서만 바꿨다. 관문 한 번 539초 |

### 정한 세부

- (단계 1) 프로젝트 `perf`에 `workers: 1`을 적었다. Playwright 1.65의 `TestProject` 타입에 `workers?: number | string`이 있어 `as never`가 필요 없다(2장 9의 대안은 쓰지 않았다).
- (단계 1) `boot.test.tsx`와 `boot.spec.ts`는 제품 이름 같은 임시 1의 글을 단언하지 않는다(2장 "제약": 뒤 단계가 바꿀 임시 동작). 단언은 그 뒤에도 참인 것만: `#root`(happy-dom은 렌더 컨테이너)에 그려진 요소가 있음, 콘솔 오류·페이지 오류 0, `lang`, 응답 200. 정리의 확인은 역할 조회 대신 `document.body.childElementCount === 1`(앞 시험의 컨테이너가 남으면 2)로 한다. 단계 3의 안내 화면(happy-dom에는 폴더 API가 없다)에서도 그대로 통과한다.
- (단계 1) `main.tsx`는 `StrictMode`로 그린다. `#root`가 없으면 던진다.
- (단계 1) `styles.css`는 결정 20의 글꼴 두 벌을 변수(`--font-sans`, `--font-mono`)로, 본문 13px, 바탕 `#f6f8fb`, 글자 `#1c2433`만 둔다. 나머지 색은 단계 8의 `theme.ts`와 함께.
- (단계 1) ESLint의 `globalIgnores`는 `packages/web/test-results/**`, `packages/web/playwright-report/**`. `public/sw.js` 블록의 전역은 2장 9의 일곱(`self`, `caches`, `fetch`, `Request`, `Response`, `URL`, `console`).
- (단계 2) `src/fs/path.ts`: `normalizeSegments`·`normalizePath`(코어와 같은 답), `locate(path, folder)`가 `inside`(토막들)·`outside`·`impossible`(쓰기가 던질 `TypeError`)을 낸다. 검사 차례는 Node 어댑터와 같이 길이 → NUL → `\` → 255바이트 토막(정규화 **전**의 토막. Node의 `badPath`와 같다) → 정규화 → 밖(`..`) → 32단(정규화 **뒤**에 센다. `list`는 토막 모두, 나머지는 마지막을 뺀 수). 그래서 있을 수 없는 경로가 밖인 경로보다 먼저다(`../a\0`는 쓰기에서 `TypeError`). NUL·`\`는 경로 전체에서 본다(Node와 같다).
- (단계 2) 쓰기의 `TypeError` 문구: 부록 A가 적은 둘(`… its path is longer than 4096 characters`, `… its path has more than 32 folders`. 경로는 200자까지)과, 적지 않은 셋은 Node 어댑터의 꼴을 따랐다: `A path cannot hold a NUL character: <path>`, `A path cannot hold a backslash: <path>`(Node의 "on Windows"를 뺐다. 어디서나이므로), `Cannot write <path>: the name <name> is longer than 255 bytes`.
- (단계 2) `writeText('')`와 `remove('')`: 연 폴더는 폴더이므로 `Cannot write : it is not a regular file`, `Cannot remove : it is not a file`로 거부한다(부록 A의 "폴더 위"·"폴더"의 줄. Node도 둘 다 거부한다). 폴더 위 쓰기는 `getFileHandle(name, { create: true })`의 `TypeMismatchError`를 그 문구로 바꾸고(`cause`에 원래 오류), 부모를 만들다 파일을 만난 `TypeMismatchError`는 그대로 던진다. `remove`는 `getFileHandle(name)`으로 종류를 보고(`TypeMismatchError`면 폴더) 그 뒤에 `removeEntry`를 부른다.
- (단계 2) `list`는 Node 어댑터처럼 그 이름으로는 다시 넘길 수 없는 항목을 뺀다: 이름이 있을 수 없는 것, `dir/name`이 4,096자를 넘는 것(Node와 같은 `4096 - dir.length - 1`), 폴더가 이미 32단이면 하위 폴더.
- (단계 2) `probeRoot`에서 `queryPermission` 자체가 거부하면 그대로 거부한다(스펙이 정하지 않은 경우. 진짜 OPFS·고른 폴더에서 거부를 본 적이 없다).
- (단계 2) 기억: `src/state/kv.ts`의 `createMemoryKeyValueStore(entries?)`는 값을 복제하지 않는다(가짜 핸들이 같은 객체로 돌아와야 한다). `src/fs/idb.ts`의 `createIdbKeyValueStore(factory = globalThis.indexedDB)`는 여는 것을 한 번만 하고, 팩토리가 없거나 열기가 실패·막힘이면 기억 없이 돈다. `get`·`put`은 어떤 경우에도 거부하지 않는다(트랜잭션 실패도 `undefined`·무시). 단위 시험은 없다(Node에 IndexedDB가 없다. 진짜는 단계 5의 PW `reopen`·`models`).
- (단계 2) 가짜 핸들 `src/fs/testing/fake-handle.ts`의 `createFakeFolder(files, name)`: 핸들은 부를 때마다 루트에서 경로로 항목을 찾는다(진짜 OPFS처럼 지웠다 같은 이름으로 만들면 옛 핸들이 다시 산다). 손잡이: `permission`(`granted`가 아니면 모든 호출이 `NotAllowedError`), `requestAnswer`, `calls`(`queryPermission`, `requestPermission`, `removeEntry <경로>`, `abort <경로>`. 부른 **때** 적는다), `removeRoot()`·`restoreRoot()`, `failNext(지점, 오류)`, `files()`·`text()`·`put()`·`makeFolder()`·`delete()`. 이름 검사는 Chromium처럼 `''`·`.`·`..`·`/`·`\`만 `TypeError`이고 NUL은 받는다(OPFS가 받는다). 목록은 만든 차례다.
- (단계 2) 예제: `build/example.ts`의 `exampleJson(dir)`은 객체를 내고, 플러그인 `erdmaker-example`(`vite.config.ts` 안)이 `JSON.stringify`해 개발 서버의 `…/example-shop.json`과 빌드의 `emitFile`로 낸다. `example-bundle.test.ts`는 `vite.config.ts`를 가져와 그 플러그인의 `generateBundle`을 가짜 `emitFile`로 불러 본다.
- (단계 2) `adapter.spec`의 묶음(P-01): `e2e/support/adapter-bundle.ts`가 Vite `build()`를 `write: false`, `lib.formats: ['iife']`, `name: '__adapterUnderTest'`로 불러 메모리에서 글을 받는다(임시 폴더도 쓰지 않는다. 약 0.1초). 시험은 계획의 셋에 둘을 더했다: 부록 A의 줄 21개를 진짜 OPFS에서 가짜 핸들의 시험과 같은 기대로 보는 것, 지운 연 폴더의 `list('')`가 `[]`이고 파일이 없는 것. 진짜 OPFS의 답이 모두 가짜 핸들과 같았다(폴더 위 `getFileHandle(create)`·파일을 지나는 `getDirectoryHandle(create)`가 `TypeMismatchError`).
- (단계 2) 경계 검사(`boundary.test.ts`)가 보는 것: FR-19의 열하나를 `src/fs/` 밖 원본의 **글자**로(주석·문자열 포함), 가져오기(`@erdmaker/` 가운데 `@erdmaker/core`만, `src` 밖 상대 경로 없음, Node 모듈(`node:*`와 내장 이름) 없음, 시험·`testing/`·`fs/testing/`·`test-setup` 없음, 이름에 `git` 낱말이 든 꾸러미 없음, 글자가 아닌 `import()` 없음), Git(글 `'git'`과 `.git` 안으로의 경로 글 없음. 글 `'.git'` 하나만 `src/fs/watch.ts`에 허용한다(단계 3의 거르기). `package.json`의 의존성에 Git 꾸러미 없음), AC-12(`readText`·`writeText`·`list`·`remove`를 모두 정의한 객체 글자·클래스가 `src/fs/handle-fs.ts`에 하나뿐이고 다른 원본에 없음, `createMemoryFileSystem`·`createNodeFileSystem`이라는 글이 없음). 원본은 `src` 아래 스크립트 가운데 시험 전용(`*.test.*`, `testing/`, `fs/testing/`, `test-setup`)을 뺀 것(`.d.ts` 포함)이다.
- (단계 3) 감시 `src/fs/watch.ts`의 `watchFolder(root, onSignal, deps)`: `deps`는 `clock`, `doc`(`visibilityState`), `observer`(감시 클래스. 키가 없으면 브라우저의 `FileSystemObserver`, `undefined`면 없음), `probe`(기본 `probeRoot`), `onKind(kind)`, `onLost(state)`(`missing`·`denied`. 2장 13의 `onKind`에 더한 것: "폴더를 잃음"을 컨트롤러에 알리는 길이고, 알린 뒤 감시는 멈춰 있다). 거르기 `isWatchedPath(토막들)`: 토막 하나가 `.git`·`.erdmaker`·`node_modules`면 아님, 마지막 토막이 `.crswap`으로 끝나면 아님(그 이름의 폴더 아래는 신호). `moved`는 두 경로 중 하나, `unknown`은 경로와 상관없이 신호. 한 번에 온 기록 묶음은 신호 하나. `errored`는 그 자체로 신호가 아니고(같은 묶음의 다른 기록은 신호), 감시를 끊고 `probe` → `alive`면 새 감시 객체로 한 번 다시 걸고 거부되면 훑기, 아니면 `onKind('off')`·`onLost` 뒤 멈춤. `probe`가 거부하면 `denied`로 친다. 끊은 옛 감시 객체의 기록은 버린다.
- (단계 3) 훑기: 첫 훑기는 시작하자마자이고 기준 서명만 잡는다(신호 아님). 다음 훑기는 앞 훑기가 끝난 때에서 3초(`SCAN_INTERVAL`). 문서가 `visible`이 아니면 그 차례는 훑지 않고 3초 뒤를 다시 잡는다(그래서 숨겨진 동안의 변경은 보이게 된 뒤 첫 훑기가 신호로 낸다). 서명은 파일마다 `경로 NUL size NUL lastModified`를 코드 단위 순으로 이은 글. 세 이름의 폴더에 들어가지 않고 그 이름의 파일과 `.crswap` 파일을 세지 않는다. 훑기가 실패하면(도중에 파일이 사라진 것 포함) `probe`: `alive`면 앞 서명을 둔 채 다음 훑기, 아니면 폴더를 잃음.
- (단계 3) 모으기 `src/state/signals.ts`의 `createSignalCollector({ clock, doc, win, reload })`는 `{ signal(), stop() }`. 타이머는 하나이고 `min(마지막 신호 + 300, 첫 신호 + 2,000)`에 울린다. 다시 읽는 동안 온 신호(몇 개든)는 끝난 **바로 뒤** 다시 읽기 한 번이다(300 ms를 다시 기다리지 않는다). `reload`의 거부는 삼킨다(띠는 다시 읽기가 낸다). `visibilitychange`는 `visible`이 될 때만, `focus`는 언제나 신호. 시계·문서의 최소 인터페이스는 `src/state/clock.ts`(`Clock`, `Listenable`, `VisibleDocument`)에 두었다(새 제품 파일. 시험 파일은 늘지 않았다). 시험 도우미 `src/testing/clock.ts`(`createFakeClock`: `advance`가 울릴 때마다 진짜 이벤트 루프 한 바퀴로 약속을 비운다, `flush`, `pending`), `src/testing/doc.ts`(`createFakeDocument`의 `setVisibility`, `createFakeWindow`의 `fire`, 둘 다 `listeners()`).
- (단계 3) 여는 길 `src/fs/open.ts`: 창의 타입은 `HostWindow`(`isSecureContext`만. 고르기 창은 이 파일 안에서 형 변환으로 읽는다. 내보내는 이름에 FR-19의 낱말이 없게). `folderFromDrop`은 끌어놓은 항목 가운데 `kind === 'file'`인 것마다 `await` 전에 핸들을 모두 청하고(놓기 이벤트가 끝나면 항목이 죽는다), 실패한 항목은 건너뛰며, 폴더가 없으면(글자를 끈 것 포함) `'not-folder'`. `getOpfsRoot(storage = navigator.storage)`, `openOpfs(name, opfsRoot?)`는 없는 폴더를 만들지 않는다(`NotFoundError`). `copyExample(files, opfsRoot)`는 `removeEntry('example-shop', { recursive: true })`(없으면 넘김) 뒤 만들고 JSON의 차례대로 어댑터로 쓴다. 가짜 핸들의 `removeEntry`가 `{ recursive: true }`를 받게 고쳤다.
- (단계 3) 저장소 `src/state/store.ts`의 `createAppStore({ win, files?, onFolderGranted? })`는 부록 F `state()`의 필드 모두(처음 값: `names` `logical`, `level` `attribute`, `schemaFilter` `undefined`, `zoom` 1, `tier` `full`, `watch` `off`, 세대 0·0)와 `remembered`(`{ name, handle, access: 'prompt' | 'denied' | 'missing' }`), `dragging`, 동작 `reopenRemembered()`·`setDragging()`. `reopenRemembered()`의 답이 `granted`면 `onFolderGranted(handle)`만 부르고 `remembered`는 그대로(단계 4의 열기가 화면을 바꾼다), `denied`면 `access`를 `denied`로(FR-03의 "이 폴더를 읽을 권한이 없다"를 보인다), `prompt`(창을 닫음)면 그대로다. React는 `src/ui/store-context.ts`의 `StoreContext`·`useApp(선택자)`로 구독하고, `App`은 `store`를 받는다(`main.tsx`가 `createAppStore({ win: window })`를 만든다. `boot.test.tsx`도 그렇게 그린다).
- (단계 3) 화면의 글: 시작 화면은 `erdmaker`(22px, 700), 한 줄 설명 "모델 폴더를 열어 ERD를 봅니다", 버튼 `reopen-folder`("`<이름>` 다시 열기", 채운 버튼. 있을 때 맨 앞)·`open-folder`("폴더 열기")·`open-example`("예제 모델 열기"), 끝 줄 "폴더를 이 창에 끌어놓아도 됩니다". 기억한 폴더의 `access`가 `denied`면 "이 폴더를 읽을 권한이 없다", `missing`이면 "폴더를 찾지 못했다"(스펙의 따옴표 글 그대로, 경고 색)이고 `reopen-folder`가 없다. 안내 화면은 제목, FR-05의 문장, 까닭 한 줄 "이 브라우저에 폴더 접근 기능(File System Access API)이 없거나, 주소가 보안 연결(HTTPS나 localhost)이 아닙니다."(두 조건을 가르지 않는다). 덮개의 글은 "폴더를 놓으면 엽니다". 끌어놓기는 창 전체를 덮는 `drop-area`가 받고(안내 화면에는 없다), `dataTransfer.types`에 `Files`가 있을 때만 덮개를 보이며, 자식으로 옮겨 갈 때 깜박이지 않게 `dragenter`·`dragleave`를 센다(`relatedTarget`은 happy-dom이 넘기지 않아 쓰지 않았다). `dragover`와 `drop`은 `preventDefault`(브라우저가 파일을 스스로 열지 않게).
- (단계 3) `e2e/unsupported.spec.ts`는 계획의 하나에 하나를 더했다: 폴더 API가 있는 미리보기(`localhost`는 보안 문맥)에서는 시작 화면이고 안내 화면이 없음(`isSupported`가 진짜 Chromium에서 참인지). 고르기 창은 Chromium에서 `Window.prototype`에 있어 초기 스크립트가 프로토타입과 창 둘 다에서 지운다.
- (단계 4) 컨트롤러 `src/state/controller.ts`의 `createController({ kv, win, doc, clock, frames, files?, fetchExample? })`는 `{ store, start(), openOpfsFolder(name), whenIdle(), dispose() }`. 파일 층 `files`는 2장 2의 열하나에 `openOpfs(name)`과 `sameFolder(a, b)`(새로 `src/fs/open.ts`에. `isSameEntry`의 래퍼. P-08)를 더했다. 저장소의 동작으로 `openFolder()`·`openExample()`·`openDropped(items)`·`selectModel(dir)`·`reopenLost()`를 컨트롤러가 채우고(저장소는 `actions`로 받는다), 화면이 쓸 상태 `switching`, `loaded`(`{ model, issues }`), 탭마다의 `display`, `notices`, `rightPanelWidth`, `dropRefused`와 동작 `closeNotice`·`openTab`·`setNames`·`setLevel`·`setSchemaFilter`·`select`를 더했다(단계 5가 쓴다). `main.tsx`는 컨트롤러를 만들고 `installDebug(window, …)` 뒤 `start()`한다.
- (단계 4) 세대 `src/state/generation-guard.ts`의 `standing(held)`는 `current`·`model-changed`·`folder-changed`. 일마다 쥔 세대를 `await` 뒤마다 보고(`check`), 폴더가 바뀌었으면 아무것도 쓰지 않고, 다시 읽기에서 모델 세대만 바뀌었으면 그 결과를 버리고 새 세대로 한 번 더 읽는다(부록 I.1의 "신호로 친다"). 다시 읽기는 전환 중이면 전환하는 모델(`switching`)을 읽는다(G8: 전환과 모으기 타이머가 겹치면 전환한 모델로 끝난다). 지금 모델의 폴더가 사라져 첫 모델로 갈 때 그 일의 세대를 `nextModel()`로 올린다(`model-moved`).
- (단계 4) `revision`은 새 폴더를 열 때 0이고 다시 읽기의 결과가 앞과 다를 때만 오른다(모델이 없어짐, 지금 모델의 폴더가 사라져 첫 모델로 감을 포함. 처음 열기와 사용자의 모델 전환은 올리지 않는다). 같고 다름은 읽은 결과(모델 목록, 모델, 문제)의 JSON으로 견준다. 같으면 상태의 `loaded`를 바꾸지 않는다(같은 객체). 사라진 것의 처리: 영역이 없어진 탭은 닫고, 열린 탭이었으면 그 왼쪽에서 남은 가장 가까운 탭, 없으면 기본 탭(목록에 없으면 더한다). 엔터티가 없어진 선택은 `null`, 스키마가 없어진 필터는 `undefined`, 닫힌 탭의 `display` 항목은 지움.
- (단계 4) 기본 탭(`defaultTab`): 트리 차례(`src/view/tree.ts`의 `areasInTreeOrder`. 단계 5가 트리에 쓰려고 먼저 만들었다: 묶음 차례, 묶음 안은 `order`가 있는 것을 먼저 `order`·ID 순, 묶음 없는 것은 끝)의 첫 영역, 영역이 없으면 `'*'`. 탭의 `display` 기본값은 레이아웃의 `display`(`both`는 `logical`), 없으면 `logical`·`attribute`.
- (단계 4) 기억 `src/state/memory.ts`: 쓰기는 `folder` 다음 `state`이고 `put`마다 직전에 폴더 세대를 본다. 새 폴더를 열면 기다리는 쓰기를 바로 물린다(`discard`). 상태가 바뀔 때마다 기억할 값의 JSON이 앞과 다르면 500 ms를 다시 잡고, `loading` 동안은 잡지 않는다. 모델 이름(`models.<dir>.name`)은 읽은 모델마다 적어 두어 모델 목록에 쓴다(읽지 않은 모델은 폴더 이름). 기억이 가리키는 것이 없으면 그 항목만 버린다(탭, 열린 탭 → 남은 첫 탭, 필터 → `undefined`, `display`의 항목, `lastModel` → 첫 모델). `rightPanelWidth`도 폴더와 함께 기억한다.
- (단계 4) 같은 폴더(P-08): picked는 기억한 핸들과 `sameFolder`, opfs는 같은 이름이면 `state`를 이어 받는다. 예제 열기는 언제나 `state`를 지우고 다시 복사한다. 시작할 때 기억한 opfs는 바로 열고, picked는 `queryReadAccess`가 `granted`이고 `probeRoot`가 `alive`일 때만 열며 아니면 `remembered.access`(`prompt`·`denied`·`missing`)로 시작 화면에 남는다.
- (단계 4) 띠 `src/state/notices.ts`: 종류마다 하나이고 같은 종류는 제자리에서 바뀐다. 모델에서 나오는 `dictionary`·`notation`은 모델을 보일 때마다 다시 계산하고, 사용자가 닫은 종류는 그 폴더를 여는 동안 다시 띄우지 않는다(폴더를 다시 열면 다시 뜬다). 공용 사전의 판정은 모델 폴더와 항목을 이어 정규화한 경로가 `..`으로 시작하는 것이고, 띠에는 적힌 글 그대로를 싣는다.
- (단계 4) `whenIdle()`: 지금 세대의 일, 모으기 타이머와 줄 선 다시 읽기, 300 ms 다시 읽기, 기억 쓰기가 모두 끝난 뒤 두 프레임(`frames()`)을 기다리고, 그 사이 상태가 바뀌었으면 처음부터 다시 본다. `dispose()`는 감시·모으기·타이머·기억 쓰기를 멈추고 기다리는 `whenIdle()`을 풀어 준다.
- (단계 4) `__erd`(`src/debug.ts`의 `installDebug(host, controller)`): 얼린 사본은 `structuredClone` 뒤 깊이 `Object.freeze`. `state().notices`는 종류의 배열. `openOpfsFolder(name)`은 없는 폴더면 `NotFoundError`로 거부한다.
- (단계 4) 시험 도우미(계획의 둘에 둘을 더했다): `src/testing/deferred-fs.ts`(`hold(접두)`·`release`·`failNext(동작, 접두, 오류)`), `src/testing/example.ts`(예제 파일, `under`, `replaceIn`, `tinyModel`, `lines`), `src/testing/frames.ts`(가짜 프레임. 손으로 풀 수 있다), `src/testing/controller.ts`(`setUpController`: 가짜 시계·문서·창·프레임·키-값·감시·핸들과 `settle()`(시계를 100 ms씩 움직이며 `whenIdle()`), `tearDown()`(정리 뒤 타이머나 듣는 것이 남으면 던짐)). YAML 글은 관문의 경로 무늬(`[A-Za-z]:\\`)에 걸리지 않게 `lines(…)`로 줄을 잇는다.
- (단계 4) 시험의 수: `generation` 8, `reload` 17, `controller` 19, `memory` 12, `notices` 6, `debug` 7(웹의 Vitest 18파일 380개), PW `drop` 2. `drop.spec`은 `os.tmpdir()` 아래 `mkdtemp`에 예제를 복사해 CDP `Input.dispatchDragEvent`(`dragEnter`·`dragOver`·`drop`, `data.files`)로 놓는다.
- (단계 5) 주소 `src/state/url.ts`: `parseAddress(hash)`는 `none`·`wrong`·`address`(`{ model, tab?, entity? }`. 전체 탭은 `'*'`)이고 `formatAddress(model, tab, entity?)`는 언제나 탭을 적는다. `'*'` ↔ `/all`은 이 파일 하나에서만 바뀐다. 모델 토막은 `encodeURIComponent`가 내는 글자(영숫자, `-_.~!'()*`, `%XX`)만 받고 `decodeURIComponent`가 던지면 틀린 주소다. 끝의 `/`는 하나만 뗀다(`#/m/shop//`는 틀림).
- (단계 5) 컨트롤러의 주소: `deps.win`에 `location.hash`와 `history.replaceState`(`AddressWindow`)를 더했다. 만들 때의 `location.hash`를 간직하고, 폴더가 열리기 전의 `hashchange`는 그 값을 바꾼다. 간직한 주소는 **처음** 모델을 고르는 폴더 열기 하나가 쓰고 비운다(그래서 두 번째로 연 폴더는 앞 폴더가 쓴 주소를 읽지 않는다. 시험 하나). 모델을 보인 뒤 `applyAddress`가 탭(모르는 주제영역이면 지운 뒤 기억한 열린 탭 그대로. P-18), 엔터티(있으면 `revealEntity(…, { tab, fromAddress: true })`, 없으면 그 탭만 엶), 띠 `url`(모델 → 주제영역 → 엔터티 중 먼저 걸린 것. P-20)을 적는다. 쓰기는 저장소의 구독 하나(`writeAddress`)가 `model`·`activeTab`·`selection`에서 만들어 다르면 `replaceState`한다. 세션이 없거나 `loaded`·`activeTab`이 없으면 쓰지 않는다. 세대가 버린 일은 상태를 쓰지 않으므로 주소도 쓰지 않는다. `hashchange`: 폴더가 열려 있으면 빈 주소는 지금 상태로 다시 쓰고, 틀리거나 모르는 모델은 띠 `url`(모델)과 다시 쓰기, 다른 모델이면 `selectModel(dir, address)`(읽은 뒤 주소를 얹는다), 같은 모델이면 바로 `applyAddress`. 듣는 것은 `dispose()`가 뗀다. 시험 하네스의 창에 `location`·`history`(`replaced`에 적음)와 `goTo(hash)`를 더했다.
- (단계 5) 드러내기 `src/state/reveal.ts`의 `reveal(model, view, entity, { tab?, attribute?, fromAddress? })`는 바뀐 보기를 돌려준다(엔터티가 없으면 `undefined`). "가진다"는 `src/view/filter.ts`의 `tabDraws(model, tab, 이름, undefined, E)`(이름은 2번대로 돌린 값)이고, 1번의 셋째는 `areasInTreeOrder`에서 `entities`에 `E`를 둔 첫 영역이다. 필터는 `E`가 지금 필터로 그 탭에 그려지지 않을 때 푼다. 가운데 두기 요청은 상태 `focus: { entity, zoom, seq }`(`seq`는 요청마다 오른다. 단계 7이 받는다). 저장소 동작 `revealEntity`. 선택 풀기(FR-12)는 `keptSelection`이 같은 `tabDraws`로 보고 `openTab`·`setNames`·`setSchemaFilter`와 다시 읽기의 `keepView`가 부른다(`setLevel`은 그리는 것을 바꾸지 않는다). 캔버스의 `select`는 그대로 둔다.
- (단계 5) 바깥 상자의 판정(P-17): `tabMembers(model, tab, names, filter)`가 상자(영역의 엔터티 가운데 범위·필터를 지나는 것. 전체 탭은 모든 엔터티)와 바깥 상자(영역 밖이고 범위·필터를 지나며, 이름 설정에 맞는 관계나 서브타입(슈퍼타입 ↔ 멤버)으로 상자와 바로 이어진 것. 전체 탭에는 없다)의 ID 집합을 낸다. 단계 6의 `ghosts.ts`가 자리를 계산할 때 이 집합을 쓴다.
- (단계 5) 탭 도우미를 `src/state/tabs.ts`(새 제품 파일)로 옮겼다: `ALL_TAB`, `layoutDisplay`, `defaultTab`, `isTab`(드러내기와 저장소가 함께 쓰므로 순환을 피했다. `store.ts`는 `ALL_TAB`을 다시 내보낸다). 저장소에 상태 `focus`, `query`(검색어. 기억하지 않는다), `rightTab`(`attributes`·`issues`)과 동작 `closeTab`(마지막 하나는 닫지 않고, 닫은 탭의 `display`를 지우며, 열린 탭을 닫으면 왼쪽 이웃, 없으면 새 첫 탭), `revealEntity`, `setQuery`, `setRightTab`을 더했다. `showModel`은 `focus`를 비우고, 새 폴더는 `focus`·`query`를 비운다.
- (단계 5) 보기 계산: `src/view/names.ts`(보이는 이름, 다른 쪽 이름(논리 전용에 물리명이 없으면 없음), `논리`·`물리` 표시, `fitsNames`), `src/view/filter.ts`(`filterOptions`: 항목은 전체, `schemas`의 이름, 스키마 없는 엔터티가 있으면 `(스키마 없음)`. `schemas`가 없어도 스키마를 가진 엔터티가 있으면 보인다), `src/view/tree.ts`의 `treeOf`(전체와 영역의 수는 있는 엔터티 가운데 필터를 지나는 것, 빈 묶음도 보임, 모르는 묶음의 영역은 "묶음 없음"), `src/view/search.ts`(`entityList`, `search`: 필드 여섯 가운데 가장 좋은 등급, 정렬의 이름은 열린 탭의 보이는 이름, 50건은 엔터티와 속성을 합친 수).
- (단계 5) 화면: `App`은 `start`가 아니면 `Shell`(4구역. 오른쪽 패널은 너비만 있는 빈 상자). 캔버스 자리는 열린 탭의 이름 한 줄이고 `loading`·`no-model`·`model-error`의 글도 여기 보인다(임시 4의 글을 옮겼다). 상단 바: 제품 이름, 모델 선택(`<select>`, 값은 `switching ?? model`, 이름표는 결정 12)·`model-name`, `folder-name`, `open-other-folder`("다른 폴더 열기"), 라디오 둘(`role="radio"`·`aria-checked`, 열린 탭이 없으면 `disabled`), `focus-search`("검색"), `fit-view`("화면 맞춤"), `issues-button`("문제 없음" 또는 "오류 n · 경고 n", 누르면 `rightTab`이 `issues`), `sync-status`("읽는 중"은 `loading`이거나 전환 중일 때만. 다시 읽기는 상태를 바꾸지 않으므로 "폴더와 같음". 훑기면 "주기적으로 확인 중"). `Ctrl+K`(맥은 `Meta+K`도)와 `/`(입력란·`select`·편집 가능한 곳에서는 글자)가 검색 입력란에 초점을 준다. 띠: `role="status"` 하나 안에 종류마다 `notice-<종류>`, 닫기(`aria-label="닫기"`), `dictionary`의 `-action`("폴더 열기"), `folder-lost`의 `-action`("다시 열기")과 `data-testid` 없는 "폴더 열기"(P-19). 문구는 스펙 그대로이고 `model-moved`는 "모델 폴더 `<from>`을 찾지 못해 `<이름표>`를 엽니다"(P-19), `url`은 "주소가 가리키는 `<모델|주제영역|엔터티>`를 찾지 못했다". 왼쪽 패널: 필터(`<select>`의 값은 항목의 자리), 트리(`role="tree"`, 묶음은 `aria-expanded`인 `treeitem`이고 머리를 누르거나 Enter·Space로 접음, 영역과 전체는 `aria-selected`, Enter·Space로 엶), 검색 입력란(`search-clear`는 `aria-label="검색어 지우기"`), 목록 또는 결과(속성 결과의 글 "`<속성>` · `<엔터티>`", 누르면 `revealEntity(e, { attribute })`).
- (단계 5) 시험 도우미: `src/testing/app.tsx`(구성요소 시험이 컨트롤러 하네스로 연 앱을 `StoreContext`로 그린다. happy-dom에서는 `import.meta.url`이 파일 주소가 아니라 코어의 `exampleFiles()`를 부르지 못해, 작업 폴더에서 위로 `pnpm-workspace.yaml`을 찾아 `build/example.ts`의 `exampleJson`으로 읽는다), `src/testing/model-text.ts`(`lines`·`under`·`replaceIn`·`tinyModel`을 `example.ts`에서 떼어 냈다. `example.ts`는 다시 내보낸다), `e2e/support/example.ts`(예제 글, `under`, `openOpfsText`: OPFS에 쓰고 `__erd.openOpfsFolder`). 새 PW 시험은 기억만 보려고 `about:blank`를 거쳐 주소 없는 `/`로 다시 연다.
- (단계 5) 시험의 수: `url` 55, `reveal` 14, `generation` 27(G1 address +1), `tree` 6, `filter` 6, `search` 11, `Shell` 5, `TopBar` 9, `LeftPanel` 11, `Notices` 7(웹의 Vitest 27파일 554개), PW `tree` 2, `models` 1, `reopen` 2, `dictionary` 2.
- (단계 6) 보기 계산 `src/view/`: `types.ts`(`typeText`·`logicalTypeText`·`dbmsOf`. 논리명 보기의 도메인 이름은 코어의 색인처럼 `model.dictionaries` 차례의 첫 같은 ID), `boxes.ts`(`layoutOf`, `boxRows`, `boxHeight`, `boxTitle`), `grid.ts`(`gridPositions(items, placedBottom?)`), `ghosts.ts`(`ghostPositions`), `routes.ts`(`pickSides`, `orthogonal`, `throughWaypoints`, `loop`, `routeLines(rects, lines)`, `dashOffsets`), `markers.ts`(`endMarks`, `markerPath`), `subtype.ts`(`symbolCenter`, `symbolBox`, `symbolTop`·`symbolBottom`, `symbolShape`), `cull.ts`(`tileSize`, `screenTiles`, `tileKey`, `tileBounds`, `lineBounds`, `overlaps`, `visibleLines`), `view.ts`(`buildView(model, { tab, names, level, filter })` → `CanvasView`, `publicView`). `CanvasView`는 부록 F의 필드에 그리기만 쓰는 것(`color`, 서브타입의 `symbol`, 엣지의 `dashOffsets`·`markers`)을 더한 것이고, `__erd.view()`(`src/debug.ts`의 `viewOf`)는 `publicView`로 부록 F의 필드만 낸다. 활성 탭이나 모델이 없으면 `{ tab, nodes: [], edges: [] }`.
- (단계 6) 리드의 답 P-21~P-32: 격자는 탭의 엔터티 전부(이름 설정·필터와 상관없이) 가운데 배치 노드가 없는 것을 놓고 "놓인 상자들의 가장 아래"도 배치 노드가 있는 탭의 엔터티 전부로 잰다(높이는 지금 표시 수준·이름 설정. P-21). 노드 차례는 상자·바깥 상자·서브타입 기호, 각각 ID 순, 엣지는 모두 ID 순(P-22). 서브타입 노드는 ID가 서브타입 ID, 28 × 36 상자(`x = cx - 14`, `y = cy - 14`), 제목은 판별 속성의 보이는 이름(없으면 `''`, 속성을 못 찾으면 그 ID)(P-23). 서브타입 선의 `parent`·`child`: `:super`는 슈퍼타입 → 서브타입 ID, 멤버 선은 서브타입 ID → 멤버(P-24). 직각인 두 변은 시작 변에서 곧게 나가는 모서리 하나(P-25). 길이 0인 토막만 빼고 한 줄로 이어진 토막은 합치지 않는다(P-26). 계산한 좌표는 모두 `Math.round`(P-27). 기호 쪽 끝은 나누지 않는다: 슈퍼타입 선은 기호의 위 가운데, 멤버 선은 기호의 아래 가운데에서 시작하고, 기호의 가운데(나누기 열쇠)는 28 × 36 상자의 가운데(P-28). 재귀는 배치의 변·꺾임점을 쓰지 않는다(P-29). 다대다는 두 끝의 까치발뿐, `completeness`·`exclusivity`가 없으면 형식 스키마의 기본값 `incomplete`·`exclusive`(P-30). 서브타입은 범위가 맞고 슈퍼타입이 그려졌고 멤버 선이 하나 이상일 때 그린다(멤버 선은 멤버가 그려졌고 둘 다 바깥 상자가 아닐 때). 44씩 미는 것은 그려진 묶음만 센다(P-31). PK는 `kind: primary`인 첫 키(키의 범위는 보지 않는다), FK는 `migratedFrom`이 있는 속성(P-32). 바깥 상자의 자리는 부록 E.3대로 **그려진** 영역 상자로 잰다(필터·이름 설정에 따라 옮겨질 수 있다. 리드에게 알림).
- (단계 6) 그 밖에 정한 것: 변 고르기의 "겹치지 않음"은 엄격히 작다(맞닿으면 겹침). 같은 방향의 변은 `left`·`top`도 바깥(작은 쪽)으로 24. 꺾임점이 변 밖이면 내린 점을 변의 끝으로 자르고, 그 뒤 4번의 모서리가 붙는다. 끝 기호의 방향은 그 끝 토막(점이 하나뿐이면 변의 바깥 방향), `d`는 `M x yL x y`(소수 둘째 자리까지, 정수면 정수)이고 차례는 부모 끝(까치발 → 막대 → 동그라미) 다음 자식 끝, 동그라미는 `A4 4 0 1 0` 호 둘. 선의 수직 방향 `v`는 진행 방향 `u`를 반시계로 90° 돌린 `(-u.y, u.x)`, `exactly`의 수는 붙는 점에서 26 들어가 `v` 쪽 8 옆. 서브타입의 X는 반지름 14의 45° 대각선 둘, 판별 속성 글은 `(cx + 22, cy)`에서 왼쪽 맞춤. 타일의 넓힘은 `floor`·`ceil`(맞닿음은 겹침), 열쇠의 `-0`은 `0`. 없는 엔터티를 가리키는 영역 항목·관계·서브타입 멤버, 같은 ID의 두 번째 것은 건너뛴다.
- (단계 6) 시험의 수: `nodes` 25, `types` 9, `grid` 6, `ghosts` 8, `routes` 16, `markers` 9, `subtype` 7, `cull` 8(+88), `debug` +2(`view()` 둘).
- (단계 7) 노드 측정(P-02의 "노드 측정"): React Flow 노드에 `view()`의 `width`·`height`를 `width`·`height`·`measured`로 준다. 측정을 기다리지 않아 `useNodesInitialized()`가 바로 참이고 `onlyRenderVisibleElements`의 고르기가 첫 그림부터 정확하다(상자의 CSS 크기도 그 값이다). `erd:canvas-ready`는 그 뒤(노드가 없으면 바로) 두 `requestAnimationFrame` 뒤에 찍고, 모델을 읽을 때마다 한 번이다(`src/state/marks.ts`의 깃발. 탭을 바꾸거나 이름 설정을 바꿔도 다시 찍지 않는다). `erd:model-loaded`는 컨트롤러의 `showModel`이 상태를 적은 바로 뒤다.
- (단계 7) `whenIdle()`의 프레임(부록 I.1): 한 프레임 → `canvasActivity.settled()`(맞춤·복원·가운데 두기·첫 그림이 끝날 때까지) → 두 프레임. 캔버스의 일은 `createCanvasActivity()`(`begin()`이 끝내는 함수를 주고 두 번 불러도 한 번)로 센다.
- (단계 7) 탭마다의 뷰포트(세션 메모리. 기억에 쓰지 않는다): 열쇠는 `폴더\0모델\0탭`이고 `ReactFlowProvider`를 그 열쇠로 새로 만든다(탭마다 새 React Flow). 처음 들어온 탭은 맞춤(`fitView`, 여백 0.1, 배율 0.05~2), 다시 들어오면 떠날 때의 뷰포트, 드러내기(`focus`)는 그 배율로 상자의 가운데를 화면 가운데에(`centerOn`). 같은 `focus` 객체는 한 번만 받고(StrictMode의 두 번 그리기와 탭 되돌아오기에서 다시 움직이지 않는다), 그 탭이 그리지 않는 엔터티의 드러내기는 들어올 때의 계획(맞춤·복원)을 따른다. 주소의 `/table/<id>`로 연 탭은 배율 1이다.
- (단계 7) 단계: 배율 0.5 이상 `full`, 0.3 이상 0.5 미만 `head`, 그 아래 `box`(`tierOf`). 노드와 관계선 층은 단계 선택자(`useTier`)만 구독한다. 상태의 `zoom`·`tier`(`setZoom`)는 움직임이 끝날 때(`onMoveEnd`)와 버튼·맞춤·복원 뒤에, 값이 바뀔 때만 적는다. `zoom-in`·`zoom-out`은 React Flow의 `zoomIn`·`zoomOut`(1.2배)이다: 1에서 축소 다섯 번이 약 0.402(`head`), 아홉 번이 약 0.194(`box`)이고 구조 (나)·(라)가 이것을 쓴다.
- (단계 7) 선택: 상자·바깥 상자의 클릭과 초점을 둔 상자의 Enter는 React Flow의 `select` 변경을 받아 저장소의 `select`로 보낸다. 서브타입 기호는 고르지도 초점을 받지도 않는다. 바탕 클릭은 선택을 푼다. 선택 표시(`data-selected`, 고리)는 저장소에서 읽는다(React Flow의 `selected`는 쓰지 않는다). 선택한 엔터티에 닿은 선의 `<g>`에 `highlighted`(강조색). 지우기·여러 선택·영역 선택 키는 `null`, 두 번 눌러 확대와 초점의 자동 이동은 끈다.
- (단계 7) 미니맵: React Flow가 `MiniMap`의 `data-testid`를 자기 것(`rf__minimap`)으로 덮으므로 `display: contents`인 `<div data-testid="minimap">`로 싼다. "React Flow" 표시와 미니맵은 둘 다 오른쪽 아래다(결정 26).
- (단계 7) 탭 줄: 탭이 하나 남으면 닫기 단추가 없다. 고른 탭만 Tab 차례에 있고(`tabIndex` 0), 왼·오른쪽 화살표는 옆 탭을 열고 초점을 옮기며 끝에서 돌아간다. 닫기의 `aria-label`은 "`<탭 이름>` 닫기". `data-testid`는 `labels.ts`의 `tabTestId`(`tab-all`, `tab-area-<id>`).
- (단계 7) 범례는 처음에 펼쳐져 있다(식별 관계, 비식별 관계(점선), 다른 주제영역의 엔터티, `PK`·`FK`). `legend-toggle`이 `aria-expanded`로 접는다.
- (단계 7) 서브타입의 React Flow 노드 ID는 처음부터 `subtype:<서브타입 id>`다(P-35. `view()`가 같은 ID를 내도록 옮기는 것은 "Address the stage 6 review" 커밋).
- (단계 7) 구조 검사의 363 테이블은 `e2e/support/big.ts`(합성 스키마 → `importDdl(…, { modelId: 'big', subjectAreas: false })` → `serializeModel`, OPFS)를 `#/m/./all/table/acct_addr`(전체 탭, 배율 1)로 연다. (마)의 장면 셋(`e2e/support/scenes.ts`)은 부록 E.7의 (a)~(c)를 작은 모델로 쓰고, 선이 없는 `camera` 엔터티를 `#/m/./area/s/table/camera`로 드러내 화면을 놓는다(캔버스 너비는 예제를 먼저 열어 잰다). 장면마다 끝 상자가 DOM에 없음(React Flow가 그리지 않음)과 선의 `<g>`가 있고 캔버스와 겹침을 본다.
- (단계 7) 시험의 수: `TabBar` 7, `viewport` 13, `filter` +5(`AC-04`), `Shell`은 임시 5의 시험을 "탭 줄과 캔버스" 시험으로 바꿈(수 그대로). PW `example` 2, `canvas` 7, `structure` 5, `filter` 2. 구성요소 시험은 `vi.mock('./canvas/Canvas')`로 캔버스를 대역으로 둔다(2장 5).
- (단계 8) 리드의 답 **P-36~P-44**(`pending-spec`): P-36 속성 표의 키 칸은 `PK`(P-32의 첫 기본 키)·`FK`(`migratedFrom`)·`AK`(`alternate` 키에 듦)를 그 차례로 공백으로 잇는다(IE는 적지 않는다). P-37 관계 목록은 그 엔터티가 부모나 자식인 관계를 `model.relationships`의 차례로, 이름 설정·범위와 상관없이(상대가 없는 것은 건너뜀) 관계마다 한 줄: 몫("부모"·"자식"·"재귀"), 종류("식별"·"비식별"·"다대다"), 상대 엔터티 버튼(열린 탭의 이름 설정에 따른 이름. 드러내기. 재귀면 자신), 동사구(부모·재귀면 `parentToChild`, 자식이면 `childToParent`). P-38 주제영역 링크는 `entities`에 그 엔터티를 둔 영역을 트리 차례로, 누르면 `revealEntity(E, { tab })`. P-39 `screen-model-error`는 글과 문제 줄(검증 탭과 같은 꼴, `issue-*` 없음). P-40 `screen-no-model`의 두 버튼은 `open-folder`·`open-example`. P-41 오류 경계는 `App` 안의 화면 전체를 감싸는 하나이고 문구는 앞 500자, "다시 읽기"는 경계를 풀고 감시 신호 하나(저장소 동작 `reread`. 폴더를 잃었으면 아무것도 하지 않는다). P-42 처음 열기와 전환의 "읽는 중"은 200 ms 뒤 캔버스 자리에 "`<폴더 이름>` 읽는 중"이고 전환 때는 캔버스 위에 덮는다. P-43 빈 탭은 열린 탭에 엔터티 상자가 없을 때 캔버스 위에 덮고, 필터가 있고 풀면 상자가 생길 때만 `clear-filter`. P-44 구분선은 `ArrowLeft` +16·`ArrowRight` −16, 320~720로 자르고 포인터로 끈다. 기억한 너비도 자른다. 화면에서 `resolveType`을 부르는 곳은 `src/view/types.ts`의 비공개 `resolvedType` 하나이고 `typeText`와 표의 둘째 줄(`physicalTypeText`)이 그것을 쓴다.
- (단계 8) 오른쪽 패널 `src/ui/right/`: `RightPanel`(탭 둘, 좌우 화살표로 옮김, `tabpanel`), `AttributesTab`(머리: 논리명은 제목, 그 아래 `<dl>`에 물리명(`physical.name`, 없으면 ID. 논리 전용이고 물리명이 없으면 줄 없음), ID, 스키마(있을 때), 범위("논리·물리"·"논리 전용"·"물리 전용"), 정의(있을 때), 그리고 "주제영역" 링크들), `AttrTable`(물리명 칸은 속성의 `physical.name`, 없으면 ID, 그 범위가 논리 전용이면 빈 칸. 타입 칸 첫 줄은 `typeText(…, 'logical')`), `KeyList`(키 종류, 키 ID, 속성 논리명들을 `, `로. AK·IE가 없으면 그리지 않는다), `RelationshipList`, `IssuesTab`(심각도 "오류"·"경고", 자리는 줄이 없으면 `<file>`만(CLI와 같다), 문구는 `lang="en"`), `Resizer`(`aria-valuenow/min/max`, `aria-orientation="vertical"`, 패널 왼쪽 가장자리 8px). 순수 계산은 새 제품 파일 `src/view/panel.ts`(`keyMarks`, `keyLines`, `relationshipLines`, `areasHolding`, `orderedIssues`, `issuePlace`, `severityText`, `ISSUE_LIMIT`). 저장소에 `setRightPanelWidth`(`clampPanelWidth`)와 동작 `reread`를 더했다.
- (단계 8) 상태 화면 `src/ui/screens/`: `Loading`(읽는 동안만 그려지고 그릴 때마다 제 200 ms를 잰다. 구성요소 시험은 진짜 시간을 쓴다), `NoModel`, `ModelError`, `EmptyTab`(`tabMembers`의 상자 수), `ErrorBoundary`(`role="alert"`. 버튼에 testid 없음). `Shell`의 캔버스 자리는 `ready`면 탭 줄과 `canvas-stage`(캔버스와 빈 탭 덮개), 그 밖에는 상태 화면이고, 읽는 중은 그 위에 덮는다. `theme.ts`는 Design System의 밝은 색과 글자·바탕 쌍 열하나다. `<a>`(React Flow 표시의 링크)와 링크 버튼·패널 탭에도 초점 고리를 더했다.
- (단계 8) 시험의 수: `RightPanel` 16, `IssuesTab` 6, `Screens` 12, `testids` 18, `contrast` 4(웹의 Vitest 43파일 829개). `TabBar.test.tsx`의 탭 모으기를 `tab-bar` 안으로 좁혔다(오른쪽 패널에도 `role="tab"`이 생겼다). PW `url` 6, `search` 8, `watch` 8, `broken` 2, `a11y` 3, `canvas` +1(AC-20 주제영역 링크). 새 도우미 `e2e/support/logical-copy.ts`(논리 전용 `wish`를 `catalog`에 더한 사본, OPFS 폴더 `logical-copy`). `watch.spec`의 줄 글은 `page.evaluate`에 인자로 ID를 넘겨 되풀이해 본다(닫힘을 넘길 수 없다). 끌어놓은 진짜 폴더는 `os.tmpdir()`의 `mkdtemp`에 예제를 복사해 Node가 고치고 끝나면 지운다. 무시하는 폴더는 쓴 뒤 1.5초를 기다려 `reloads`가 그대로인지 본다. "겹친 신호가 한 번으로 모인다"는 시간에 기대므로 PW에 두지 않았다(단위 `signals.test.ts`).
- (단계 9) 매니페스트는 FR-17의 값 그대로이고 `id`가 없다. 아이콘 둘(`public/icon-192.png`, `icon-512.png`)은 강조색 `#3868e9` 바탕에 흰 굵은 글자 `erd`이고, Playwright의 Chromium 캔버스로 그려 PNG로 저장했다(우리가 만든 것). `index.html`에는 매니페스트 링크와 `theme-color`만 더했다(파비콘 링크는 없다).
- (단계 9) `public/sw.js`의 자리 표시는 따옴표까지 포함한 글자 `'__ERDMAKER_VERSION__'`, `'__ERDMAKER_FILES__'`이고, `build/sw.ts`의 `writeServiceWorker`가 각각 `'<버전>'`과 JSON 배열로 바꾼다(`split`·`join`이라 `$` 무늬를 타지 않는다. 자리 표시가 없으면 던진다). 목록의 경로는 `./`(= `index.html`)와 `./<dist 안의 경로>`이고 코드 단위 순이다. `precacheVersion`은 그 목록 경로로 계산한다. 탐색은 `new URL('./', registration.scope)`의 캐시를 준다. Vite 플러그인 `erdmaker-sw`는 `apply: 'build'`, `closeBundle`에서 `dist/sw.js`(Vite가 복사한 틀)를 덮어쓴다.
- (단계 9) `src/pwa.ts`의 `registerServiceWorker()`는 `main.tsx`에서 `controller.start()` 뒤에 부른다(`import.meta.env.PROD`이고 `navigator.serviceWorker`가 있을 때만). 미리보기(4311)도 운영 빌드라 모든 PW 시험에서 워커가 깔린다(시험마다 새 컨텍스트라 서로 섞이지 않는다. 관문의 `e2e` 69개가 그대로 통과했다).
- (단계 9) `pwa.spec`: 설치 가능 검사의 본 페이지는 미리보기(보통 컨텍스트, 워커가 맡은 뒤), 대조는 `dist` 사본에 매니페스트 링크를 뺀 `no-manifest.html`을 더해 `e2e/support/static.ts`로 내고 `serviceWorkers: 'block'` 컨텍스트에서 그 페이지와 본 페이지를 본다. 오프라인 (가)·(나)는 한 번 연 뒤 워커가 페이지를 맡을 때까지 기다리고(`ready`와 `controller`) `setOffline(true)`. (나)의 지우기는 `about:blank`에서 연 CDP 세션으로 `Storage.clearDataForOrigin({ origin: baseURL의 출처, storageTypes: 'indexeddb' })`. 새 버전은 정적 서버를 하위 경로 `/erdmaker/`로 열고, 사본의 `entities/tag.yaml`의 이름 `태그`를 `꼬리표`로 바꿔 `writeServiceWorker`로 `sw.js`를 다시 만든다. 새로 연 뒤 `caches.keys()`와 `open-example`로 연 모델의 `tag` 이름(`__erd.model()`)을 10초 되풀이로 보고 목록 줄의 글도 본다.
- (단계 9) 정적 서버(`e2e/support/static.ts`)는 `listen(0, '127.0.0.1')`, 주소는 `http://localhost:<port><base>`, 모든 응답(404 포함)에 `Cache-Control: max-age=600`, 기준 경로 밖은 404, 폴더 밖은 403.
- (단계 9) `perf.spec`: 회마다 새 컨텍스트(1920×1080, 제 OPFS와 기억)에서 `bigModel()`(`syntheticSchema(SYNTHETIC_SEED, 363, 1)` = 기본값)을 OPFS `big`에 쓰고, `about:blank`를 거쳐 `#/m/./all`을 연 뒤 시작 화면임을 보고 `openOpfsFolder('big')`. 첫 화면은 `erd:model-loaded`에서 `erd:canvas-ready`까지(각각 하나뿐임을 단언), 힙은 그 직후 CDP `Runtime.getHeapUsage`의 `usedSize`(정밀 메모리 플래그 없이 V8 힙을 바로 읽는다. 스파이크는 `performance.memory`). 입력 넷(`e2e/perf/inputs.ts`)은 P4의 `bench.mjs` 그대로(이동 250번·4 ms, 휠 120번·12 ms, 20 들어가고 20 나오기 세 번)이고 지표는 `e2e/perf/summarize.ts`(P4의 `summarize`를 타입만 붙여 옮김)의 `task`(바쁨/프레임)와 `mainP95`(BMF p95). 우리 앱에는 `__rf`가 없어 보기를 이렇게 만든다: 전체 보기는 `fit-view`를 누름, 100%는 모든 상자의 가운데에 가장 가까운 엔터티를 주소(`#/m/./all/table/<id>`)로 드러냄(배율 1, 가운데. 주소가 매번 바뀌게 그 이웃을 먼저 드러낸다. 그래서 그 엔터티가 선택되어 강조된 채로 잰다). 끌 자리는 캔버스 안쪽의 빈 판(`.react-flow__pane`). 입력이 캔버스를 실제로 움직였는지(이동은 끝에, 확대는 첫 20번 뒤 `.react-flow__viewport`의 `transform`이 바뀜) 단언한다. 판정은 지표마다의 중앙값이고, 넘으면 3회를 한 번 더 하고 그래도 넘으면 실패, 회마다와 중앙값을 모두 `console.log`한다.
- (단계 9) P-47: 다시 읽기가 `no-model`로 끝나면(`controller.ts`의 다시 읽기의 그 갈래) 기다리던 `erd:*` 짝을 버린다(`dropModelLoaded()`). 시험은 `marks.test.ts`에 하나.

### 임시 동작 (뒤 단계가 바꾸는 것. 지운 단계에 표시한다)

1. ~~`App.tsx`가 제품 이름만 보인다(단계 1 → 3).~~ 단계 3에서 지웠다(`status`에 따라 안내·시작 화면).
2. ~~시작 화면의 `open-folder`·`open-example`·끌어놓기가 아무것도 하지 않고(끌어놓기는 덮개만 보였다 놓으면 사라진다), `reopen-folder`는 권한 요청(`requestReadAccess`)까지만 하고 허락 뒤 모델을 읽지 않는다(`onFolderGranted`가 빈 함수. 단계 3 → 4).~~ 단계 4에서 지웠다(컨트롤러에 이음).
3. ~~`__erd.view()`의 `nodes`·`edges`가 빈 배열이다(단계 4 → 6).~~ 단계 6에서 지웠다(`buildView`).
4. ~~`ready`에서 모델 이름 한 줄만 보인다(단계 4 → 5).~~ 단계 5에서 지웠다(`Shell`). ~~아래의 `loading`·`no-model`·`model-error` 한 줄은 캔버스 자리로 옮겨 단계 8까지 남는다.~~ 단계 8에서 지웠다(상태 화면). 단계 4의 `App.tsx`의 `ModelLine`은 `loading`("`<폴더>` 읽는 중"), `no-model`("`<폴더>`에 model.yaml이 있는 폴더가 없다"), `model-error`("모델을 읽지 못했다")도 한 줄로 보인다(단계 8의 상태 화면이 바꾼다).
5. ~~캔버스 자리에 열린 탭 이름 한 줄(단계 5 → 7).~~ 단계 7에서 지웠다(탭 줄과 캔버스). `loading`·`no-model`·`model-error`의 한 줄은 단계 8까지 남는다.
6. ~~`fit-view`가 아무것도 하지 않는다(단계 5 → 7).~~ 단계 7에서 지웠다(저장소의 `fitView` → 캔버스가 맞춘다).
7. ~~오른쪽 패널이 너비만 있는 빈 상자다(단계 5 → 8). `issues-button`은 상태 `rightTab`만 바꾼다.~~ 단계 8에서 지웠다(속성·검증 탭과 구분선).
8. ~~드러내기의 가운데 두기는 상태 `focus`에 요청만 남긴다(단계 5 → 7).~~ 단계 7에서 지웠다(캔버스가 `focus`를 받아 가운데 둔다).

(단계 10) 위 여덟이 모두 지워졌다. 남은 임시 동작은 없다.

### 깨뜨려 확인한 것

- (단계 1) `vitest.config.ts`에서 `web-dom` 프로젝트를 빼면 `vitest run packages/web`이 1파일 8개만 돌았다(`boot.test.tsx`가 빠져 관문 12의 `src/ui/boot.test.tsx: 0 passed, want 2`와 파일 수로 실패하는 꼴). 되돌림.
- (단계 1) `setupFiles`를 빼면 `boot.test.tsx`의 둘째 시험이 `expected 2 to be 1`로 실패했다(관문 8도 `packages/web/src/test-setup.ts` 글이 없어 실패). 되돌림.
- (단계 1) `packages/web/package.json`의 `zustand` 범위를 `^5.1.0`으로 바꾸면 `package.test.ts`의 의존성 시험이 실패했다. 되돌림.
- (단계 1) react-hooks 블록이 걸리는지: `src/ui/`에 조건 안의 `useState`를 둔 파일을 넣으면 `react-hooks/rules-of-hooks` 오류가 났다(파일은 지웠다). 블록을 `packages/web/**`로 넓히면 Playwright 픽스처의 `await use(…)`가 `rules-of-hooks` 오류가 된다(분석 W8). 지금은 `e2e/`에 픽스처가 없어 드러나지 않으므로 적어만 둔다(픽스처가 생기는 단계 2~4에서 범위를 넓히면 린트가 실패한다).
- (단계 2) `handle-fs.ts`에서 `ignoreBOM: true`를 빼면 `handle-fs.test.ts` 4개(BOM 표본 셋과 "BOM이 남는다")와 `adapter.spec`의 BOM 사례가 실패했다. 되돌림.
- (단계 2) `list`의 정렬을 빼면 `handle-fs.test.ts` 3개와 `adapter.spec` 2개(거꾸로 만든 이름, 부록 A의 줄의 마지막 `list('')`)가 실패했다(진짜 OPFS의 차례도 정렬이 아니다). 되돌림.
- (단계 2) `probeRoot`가 `NotFoundError`에 `alive`를 내면 `probe.test.ts`의 "지운 폴더는 missing"이 실패했다. 되돌림.
- (단계 2) `src/ui/App.tsx`에 `globalThis.indexedDB` 한 줄을 넣으면 `boundary.test.ts`의 "AC-26: no file API name outside src/fs"가 `ui/App.tsx: indexedDB is for src/fs only`로 실패했고, 관문 10의 `git grep`(같은 무늬)도 그 줄을 찾았다. 되돌림.
- (단계 3) 거르기를 "토막이 `.git` 등"에서 "점으로 시작하는 토막"으로 넓히면 `watch.test.ts` 3개(점 YAML의 거르기·감시·훑기)가 실패했다. 되돌림.
- (단계 3) 다음 훑기를 앞 훑기의 **시작**에서 3초로 잡으면 `watch.test.ts`의 "the next scan starts 3 seconds after the previous one ends"(훑기 한 번이 500 ms인 가짜)가 실패했다. 부록 I.3의 가짜 시계 시험은 가짜 핸들의 훑기가 시간 0이라 이 변이를 잡지 못한다(그래서 시험을 하나 더 두었다). 되돌림.
- (단계 3) 모으기의 2초 상한을 빼면(`now + 300`만) `signals.test.ts`의 2초 시험이 실패했다. 되돌림.
- (단계 3) `reopenRemembered()`가 `requestReadAccess` 앞에 `await`를 두면 `StartScreen.test.tsx`의 "within the click"이, `requestReadAccess` 안에서 `requestPermission` 앞에 `await`를 두면 그것과 `open.test.ts`의 "within the caller’s own call stack"이 실패했다. 되돌림.
- (단계 3) `reopen-folder`의 `onClick`을 떼면 `StartScreen.test.tsx`의 권한 사례 셋(클릭 안의 요청, 허락, 거부)이 실패했다. 되돌림.
- (단계 3) `store.ts`가 `remembered.handle.requestPermission(…)`을 직접 부르면 `boundary.test.ts`의 "AC-26: no file API name outside src/fs"가 실패했다. 되돌림.
- (단계 4) (1) 다시 읽기에서 모델을 읽은 뒤와 두 번째 `probeRoot` 뒤의 `check(held)`를 빼면 G1이 실패했다. 처음에는 G1이 모델 목록을 찾기 전(`a/` 전체)에서 멈춰 그 앞의 `check`가 잡았으므로 변이가 살았다. 멈추는 자리를 `a/model.yaml`(목록을 찾은 뒤 모델을 읽는 때)로 옮겼다. 되돌림.
- (단계 4) (2) 새 폴더에서 `memoryWriter.discard()`를 빼면 G4가 실패했다(B를 여는 그 자리에서 A의 타이머가 남음. `clock.pending()`의 단언). 쓰기 직전의 세대 검사가 따로 막으므로, 처음의 G4(B를 연 뒤의 `put`만 봄)는 둘 중 하나만 빼서는 실패하지 않았고 둘 다 빼야 실패했다. 그래서 단언을 더했다. 되돌림.
- (단계 4) (3) 두 번째 `probeRoot`를 빼면(`'alive'`로) `reload.test.ts`의 "the folder gone between the two probes drops what was read"가 실패했다. 되돌림.
- (단계 4) (4) `whenIdle()`이 모으기 타이머(`collector.pending()`)를 보지 않으면 G6, G7과 다시 읽기를 기다리는 시험 14개(모두 16)가 실패했다. 되돌림.
- (단계 4) (5) `dispose()`가 감시와 모으기를 멈추지 않으면 정리 단언(`tearDown`의 `clock.pending()`·듣는 것)으로 59개가 실패했다. 되돌림.
- (단계 5) (1) 드러내기의 셋째 갈래를 "그 탭이 가진(바깥 상자 포함) 첫 영역"으로 바꾸면 `reveal.test.ts`의 "order → sales, not party"와 `url.test.ts`의 `#/m/shop/table/order`가 실패했다(`party`로 감). 되돌림.
- (단계 5) (2) 검색어의 NFC를 빼면 `search.test.ts`의 조합형 사례가 실패했다. 되돌림.
- (단계 5) (3) 주소의 모델 글자에서 `!'()*`를 빼면 `url.test.ts`의 왕복 표본이 실패했다. 되돌림.
- (단계 5) (4) 기억 쓰기가 탭을 빠뜨리면(`tabs: []`) 빌드한 앱에서 `models.spec`이 실패했다(탭 `['catalog', 'sales']`가 기본 탭 하나로). 되돌림.
- (단계 5) (5) 다시 읽기가 버려진 갈래(`catch`의 `dropped`)에서 시작 때 모델의 주소를 `replaceState`하면 `generation.test.ts`의 "G1 address"가 실패했다. 같은 변이를 결과를 적기 직전의 `dropped`에 넣으면 살아남는다: G1의 버려진 읽기는 `attempt` 안의 `check`로 `catch` 갈래에서 끝나기 때문이다(그 자리는 R3 시험들이 본다). 주소는 상태의 구독에서만 쓰므로 상태를 쓰지 않는 버려진 일은 주소도 쓰지 않는다. 되돌림.

- (단계 6) (1) 꺾임점이 있는 선을 변의 나누기(`n`)에서 빼면 `routes.test.ts`의 "keeps its place empty"와 `nodes.test.ts`의 `order_ships_to` `(236, 406)`이 실패했다. (2) 바깥 상자의 간격을 48로 하면 `ghosts.test.ts` 4개가 실패했다. (3) `resolveType`의 셋째 인자를 빼면 타입 검사가 `TS2554`로 실패했다. (4) 길의 사각형을 끝 두 점으로만 잡으면 `cull.test.ts`의 (a)가 실패했다. 모두 되돌림.
- (단계 7) (1) 비식별 선을 `d` 하나(`strokeDasharray`를 단 폴리라인)로 그리면 구조 (가)가 `M3780 9198L2008 9198L2008 117L236 117`로 실패했다. (2) 단계 선택자 대신 배율 전체를 구독하게(`tierOf(useViewportStore(z))`) 하면 구조 (나)는 그대로 통과했다(DOM의 모양은 같고 다시 그리는 수만 는다. 성능은 단계 9의 `perf.spec`이 본다). (3) 관계선 층의 고르기를 끝 두 점(끝 상자의 자리)의 사각형으로 하면 구조 (마)가 장면 (a)의 `edge-a_b`가 없어(`null`) 실패했다. (4) `onlyRenderVisibleElements`를 끄면 구조 (다)가 `Expected: < 363, Received: 363`으로 실패했다. (5) `'erd:canvas-ready'`를 다른 이름으로 바꾸면 `example.spec`의 표시 시험이 `Received length: 0`으로 실패했고, 빌드에서도 그 이름이 사라져 관문 10의 `grep -rqF`가 실패하는 것을 확인했다. 모두 되돌림.
- (단계 9 리뷰) 리뷰의 살아남은 변이 다섯과 P-48을 다시 돌려 모두 죽었다(모두 되돌림): S4(탐색 특례 제거) → `sw.test.ts`의 "answers a navigation …", S6(GET 검사 제거) → "leaves a request that is not GET …", S7(출처 검사 제거) → "leaves a request to another origin …", B6(`precacheVersion`을 `localeCompare`로 정렬) → `pwa-build.test.ts`의 "orders the paths by code unit …", T2(`textPairs`에서 `warningText`·`panel` 쌍 제거) → `contrast.test.ts`의 "a rule that writes text but no background …". P-48: `view.ts`의 격자 높이를 그려지는 높이(`boxHeight(rows.length)`)로 되돌리면 `grid.test.ts`의 P-48 둘과 `nodes.test.ts` 둘(아래)이 실패했다.
- (마지막 리뷰와 디자인 리뷰) 깨뜨려 확인(모두 되돌림): 목록 줄의 다른 이름을 언제나 고정폭으로 → `LeftPanel.test.tsx`의 "the fixed-width font follows the physical name …" 1개, 보이는 이름을 고정폭으로 두지 않음 → 같은 1개, 속성 결과를 고정폭으로 두지 않음 → 같은 1개, 서브타입 구분자 글을 늘 고정폭이 아님/늘 고정폭 → `canvas/nodes.test.tsx` 각 1개, `sw.js`의 fetch가 `erdmaker-<버전>x`를 엶(리뷰 M12) → `sw.test.ts` 2개, `.relationship-row`를 36px로·`.attr-definition`의 `min-width` 뺌 → `a11y.spec`의 44px 시험(36)과 정의 열 시험(84.06) 각 1개.
- (마지막 Codex 리뷰) 깨뜨려 확인(모두 되돌림): state 1 선택 풀기를 빼면 `url.test.ts`의 "state 1: an address of the same model with no entity …"과 "… unknown entity …", state 2 전환 버리기를 빼면 "state 2:" 둘(두 끝나는 차례), state 3 넘겨받은 주소 적용을 빼면 "state 3: a reload that takes over …", state 7 처음 주소를 고를 때 지우면 "state 7: an initial address outlives …", 다른 폴더가 가져간 주소를 두면 "state 7: a newer folder choice …", state 4 늦은 허락 검사(저장소의 폴더 세대·`remembered`와 컨트롤러의 `disposed`)를 빼면 `races.test.ts`의 "state 4:" 둘, state 5 떠나는 폴더의 기억을 쓰지 않으면 `controller.test.ts`의 "state 5: the same folder opened again …"(IndexedDB처럼 복사하는 kv), `own`·`withOwn`을 보통의 `record[key]`로 되돌리면 "state 6:" 둘, `whenIdle`이 감시의 첫 신호를 기다리지 않으면 "FR-07: whenIdle waits until watching holds …", 감시의 첫 신호를 빼면 `watch.test.ts`의 넷("FR-07: once the observer holds …", "FR-07: a file changed before the first scan ends …" 등), 서브타입 다리의 키를 공개 ID와 같게 하면 `subtype.test.ts`의 "E.6: a member entity named super …", 머리 글자색을 빼면 `nodes.test.tsx`의 "FR-16 레이아웃 색의 머리 글자" 일곱, 범위 표시를 `attribute.scope`로 되돌리면 `RightPanel.test.tsx`의 "FR-15: an attribute without scope …"이 실패했다.
- (whenIdle과 감시) 깨뜨려 확인(모두 되돌림): 59a25b6의 `controller.ts`·`watch.ts`·시험 틀로 되돌리면 새 `controller.test.ts`의 "FR-18:" 셋이 실패했다(숨은 채 열기는 `The controller never went idle`, 첫 훑기가 거듭 실패하는 것과 모델 없는 폴더는 `whenIdle`이 훑기가 될 때까지 기다려 `reloads: 0`이 아니라 1). 첫 훑기(기준)의 신호를 빼면(`before !== undefined && next !== before`) 그 셋과 `watch.test.ts`의 다섯이 실패했다.

### 시간

- (단계 1) 관문 `1` 한 번 325초(빌드, `pnpm test` 163초, 린트, `test:e2e` 130초). 웹의 Vitest 두 파일은 합쳐 약 0.5초(`--project unit --project web-dom packages/web`)라 `pnpm test`의 기준(156초)과의 차이는 흔들림이다.
- (단계 1) `test:e2e`의 첫 실행이 2분 8초(시험 둘은 0.2초씩), 곧바로 다시 돌리면 2.7초였다. 관문 안의 실행(`test-results`를 지우고 돈다)도 130초였다. 분석 3.6의 "첫 실행 2.3분"과 같은 꼴이고 원인은 아직 모른다. 한도는 늘리지 않았다(시험 시간이 아니라 시험 전이다. 6장 5). 관문은 다른 일과 겹치지 않게 돌렸다.
- (단계 1) 리드가 6장 "남은 확인" 셋을 볼 자리: 관문 8의 잠금 무늬(`packages:` 절의 `^  react@19.3.1:` 꼴, zustand 한 판)와 오프라인 설치, 관문 11·12의 Playwright JSON(`PLAYWRIGHT_JSON_OUTPUT_FILE`, `suites[].file`, `specs[].tests[].status`)이 이 첫 실행에서 모두 통과했다(`playwright e2e: expected 2, unexpected 0, flaky 0, skipped 0`, 파일 하한 `e2e:boot.spec.ts` 2).
- (단계 1 리뷰) 위 "`test:e2e` 첫 실행 2분 8초, 원인은 아직 모른다"의 원인: 이 WSL은 `networkingMode=mirrored`이고, 한동안 아무도 듣지 않은 `127.0.0.1` 포트로의 SYN을 RST 없이 버린다. Playwright의 `webServer`는 `reuseExistingServer: false`라 서버를 띄우기 전에 `http://localhost:4311/`이 비었는지 붙어 보는데, 그 연결이 커널의 SYN 재시도(`tcp_syn_retries=6` → 1+2+4+8+16+32+64 = 127초)를 다 기다린 뒤 `ETIMEDOUT`이 되고서야 서버를 띄운다(리뷰어의 로그: `HTTP GET` 17:06:00 → `connect ETIMEDOUT 127.0.0.1:4311` 17:08:07 → 1초 뒤 200, 시험 0.3초). 방금 듣던 포트는 잠시 `ECONNREFUSED`(2~3 ms)라 곧바로 다시 돌리면 몇 초이고, 몇 분 비우면 다시 느려진다. 시험 파일 수·브라우저 첫 실행과 상관없고 `webServer.timeout`(30초)에도 걸리지 않는다. GitHub의 ubuntu 러너는 닫힌 포트에 RST를 주므로 CI `e2e`와 무관하다. 시험의 한도는 늘리지 않는다(계획 머리의 "이 컴퓨터의 제약"을 고쳤다). 관문 1·2의 `test:e2e` 129~130초도 이것이다.
- (단계 2) 관문 `2` 한 번 323초(`pnpm test` 158초, `test:e2e` 129초). 웹의 Vitest 일곱 파일은 합쳐 약 1.5초. `adapter.spec` 혼자는 약 3초(시험 다섯이 0.15~0.5초)이고, 관문의 `test:e2e` 129초는 단계 1과 같은 시험 전의 기다림이다.
- (단계 3) 관문 `3` 한 번 약 330초(`pnpm test` 160초, `test:e2e` 130초). 웹의 Vitest 열한 파일은 합쳐 약 1.3초. `test:e2e`의 130초는 단계 1·2와 같은 시험 전의 SYN 기다림이고(시험 아홉은 0.2~0.6초씩) 시험의 한도는 늘리지 않았다.
- (단계 4) 관문 `4` 한 번 324초(`pnpm test` 160초, `test:e2e` 130초). 웹의 Vitest 18파일 380개는 합쳐 약 3초(`--project unit --project web-dom packages/web`). `drop.spec`의 시험 둘은 1.3초와 0.2초이고, `test:e2e`의 130초는 앞 단계와 같은 시험 전의 SYN 기다림이다. 첫 관문은 0초에 멈췄다: YAML 시험 글의 `s:\n`이 경로 무늬 `[A-Za-z]:\\`에 걸려(`lines(…)`로 고쳤다).
- (단계 5) 관문 `5` 한 번 330초(`pnpm test` 159초, `test:e2e` 134초). 웹의 Vitest 27파일 554개는 합쳐 약 3초. 새 PW 시험 일곱은 1.1~4.6초씩이고 `test:e2e`의 나머지는 앞 단계와 같은 시험 전의 SYN 기다림이다. 첫 관문 둘은 0초에 멈췄다: 시험 글의 `physical:\n`·`dictionaries:\n`이 경로 무늬 `[A-Za-z]:\\`에 걸렸고(`withSchema`와 줄 배열로 고쳤다), 한 번은 JSON 보고서를 쓴 `.vitest/`가 남아 있었다(지웠다).
- (단계 6) 관문 `6` 한 번 332초(`pnpm test` 162초, `test:e2e` 133초). 웹의 `src/view` 11파일 111개는 합쳐 1초 안쪽이다. `test:e2e`는 앞 단계와 같은 시험 전의 SYN 기다림이다(PW 시험은 바뀌지 않았다).
- (단계 7) 관문 `7` 한 번 392초(`pnpm test` 161초, `test:e2e` 192초). 웹 Vitest의 새 시험은 합쳐 1초 안쪽이다. 새 PW 시험 16개 가운데 363 테이블을 OPFS에 쓰는 것 다섯(`structure` 넷, `filter` 하나)이 각 13~15초이고(쓰기와 읽기), 나머지는 1~4초다. `test:e2e`의 나머지는 앞 단계와 같은 시험 전의 SYN 기다림이다.
- (단계 8) 관문 `8` 한 번 412초(`pnpm test` 163초, `test:e2e` 209초). 웹 Vitest의 새 시험 다섯 파일은 합쳐 약 2초(`Screens`의 읽는 중 시험이 진짜 200 ms를 기다린다). 새 PW 시험 가운데 `search`의 363 테이블 시험이 약 12초, `watch`의 훑기 시험이 약 7초, 나머지는 2~4.5초다. 첫 관문은 0초에 멈췄다: `IssuesTab.test.tsx`의 정규식 `yaml:\d`가 로컬 경로 무늬(`[A-Za-z]:\`)에 걸려 `(:[0-9]+){2}`로 고쳤다.
- (단계 9) 관문 `9` 한 번 536초(`pnpm test` 162초, `test:e2e` 212초, `test:e2e:perf` 123초). `pwa.spec` 넷은 0.7~2.8초씩이고, `perf`는 시험 하나가 2.0분(회마다 OPFS 쓰기·열기와 입력 넷). 혼자 돌린 첫 `perf` 실행도 2.0분이었다(앞의 SYN 기다림을 더해 4.3분). 웹 Vitest의 새 시험은 0.2초 안쪽이다.

### 의존성과 라이선스 (단계 1)

- 계획의 세 줄로 설치했다. pnpm 10.34.9가 `package.json`의 범위 글자를 받은 판으로 다시 써(`zustand` `^5.1.0`, `@vitejs/plugin-react` `^6.3.1`) 계획의 글자로 되돌렸고, `@vitejs/plugin-react`는 그새 나온 6.3.1로 풀려 분석이 확인한 6.3.0으로 고정했다(`pnpm --filter @erdmaker/web add -D @vitejs/plugin-react@6.3.0` 뒤 범위를 `^6.3.0`으로, `pnpm install`). 리드의 답(P-07).
- 잠금 파일 +825/−2줄. `packages:` 절의 새 이름@판 87개가 분석의 `lock-delta.txt`와 같고, 하나만 다르다: `electron-to-chromium` 1.5.497(분석 1.5.496. ISC, 린트 전용 `browserslist`의 데이터. 리드가 그대로 받기로 했다). 87개의 라이선스: MIT 67, ISC 12, Apache-2.0 5, BSD-2-Clause 1, BSD-3-Clause 1, CC-BY-4.0 1(`caniuse-lite`). GPL·AGPL 없음.
- `zustand`는 `packages:` 절에 한 판(5.1.0). `pnpm install --frozen-lockfile --offline`이 돈다.
- Playwright 1.65.2의 Chromium(Chrome for Testing 159.0.8154.6, revision 1255)은 이 컴퓨터에 이미 있었다.

### 성능 (단계 9)

363 테이블, `#/m/./all`(전체 탭, 격자), 1920×1080, 헤드리스 Chromium 159.0.8154.6(Playwright 1.65.2), 이 개발 컴퓨터. 단위 ms(힙은 MB). 바쁨은 메인 스레드 바쁨/프레임, p95는 BeginMainFrame p95. 예산: 바쁨 15 이하, 확대 둘의 p95 50 이하, 첫 화면 2,000 이하, 힙 64 이하. 두 번 재어 두 번 다 첫 3회에서 예산 안이었다(다시 재지 않았다).

| 실행 | 회 | 첫 화면 | 힙 | 100% 이동 바쁨 / p95 | 100% 확대 바쁨 / p95 | 전체 보기 이동 바쁨 / p95 | 전체 보기 확대 바쁨 / p95 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 혼자(관문 전) | 1 | 165 | 23.8 | 3.7 / 3.9 | 2.2 / 7.5 | 6.1 / 6.6 | 2.3 / 6.7 |
| | 2 | 168 | 23.8 | 3.8 / 4.0 | 2.1 / 6.8 | 6.2 / 6.6 | 2.2 / 7.4 |
| | 3 | 173 | 23.8 | 3.7 / 3.9 | 1.8 / 6.9 | 6.0 / 6.4 | 2.3 / 6.9 |
| | **중앙값** | **168** | **23.8** | **3.7 / 3.9** | **2.1 / 6.9** | **6.1 / 6.6** | **2.3 / 6.9** |
| 관문 9 | 1 | 185 | 23.8 | 3.7 / 3.7 | 2.3 / 7.6 | 6.2 / 6.7 | 2.3 / 7.1 |
| | 2 | 178 | 23.8 | 3.7 / 4.2 | 2.0 / 6.7 | 6.1 / 6.7 | 2.2 / 7.1 |
| | 3 | 172 | 23.8 | 3.6 / 3.7 | 1.8 / 6.7 | 6.0 / 7.0 | 2.1 / 6.9 |
| | **중앙값** | **178** | **23.8** | **3.7 / 3.7** | **2.0 / 6.7** | **6.1 / 6.7** | **2.2 / 7.1** |

- 프레임 수: 이동 251~257, 100% 확대 264~332, 전체 보기 확대 338~359. 혼자 돌린 첫 실행은 `moved` 단언을 넣기 전이다(입력과 지표는 같다).
- 스파이크(부록 E.7의 우리 층, 1px·선택 강조 없음)의 3.5~3.6 / 3.8~4.0 / 5.9 / 4.5~4.6과 견주면 이동 둘은 거의 같고 확대 둘은 낮다. 100% 보기에 선택된 엔터티가 하나 있다(위 "정한 세부"). 첫 화면은 표시 사이(P-02)라 스파이크의 첫 그리기(393~435, 마운트부터)와 재는 구간이 다르다. 전체 탭은 처음에 맞춘 배율(약 0.1, 단계 `box`)로 그려진다.
- (단계 9 리뷰, I2) `perf.spec`이 입력마다 그리기 전의 `nodesInDom`(`.react-flow__node`)과 `edgesInDom`(`edge-*`·`subtype-link-*`의 `<g>`)을 함께 찍는다. 리뷰 뒤 관문 9의 첫 3회(예산 안): 첫 화면 171·172·168, 힙 23.8·36.3·23.7, 중앙값 바쁨/p95 100% 이동 3.7/4.1, 100% 확대 2.0/7.1, 전체 보기 이동 6.2/6.5, 전체 보기 확대 2.3/6.9. 그려진 것은 100%에서 상자 10·선 191, 전체 보기에서 363·478이다(E.7의 P4는 1920px 캔버스의 30·190, 363·514. 이 화면은 좌우 패널로 캔버스가 약 1,200px라 100%의 상자가 적다. 선 수는 우리 층이 길의 사각형으로 고른 것이다). 둘째 회의 힙 36.3은 혼자 튄 값이고 중앙값과 예산(64)에 들었다.
- (단계 10) 관문 10의 첫 3회(예산 안): 첫 화면 177·176·170, 힙 23.8·23.7·23.8, 중앙값 바쁨/p95 100% 이동 3.8/4.1, 100% 확대 2.1/7.1, 전체 보기 이동 6.2/6.8, 전체 보기 확대 2.3/7.0. 그려진 것은 리뷰 뒤 관문과 같다(10·191, 363·478). `CLAUDE.md`의 표는 이 중앙값이다.

### 멈추고 물은 것, 고친 기대값, 계획과 달라진 점, 리뷰 대응

- (단계 1) **P-07**: 계획의 `pnpm add`가 범위 글자를 받은 판으로 다시 쓰고 `@vitejs/plugin-react`를 6.3.1로 풀어 관문 8의 글자·판(`^5.0.15`, `^6.3.0`, 잠금 `6.3.0`)과 어긋났다. 리드의 답: 범위 글자는 계획 그대로, 잠금은 6.3.0으로 고정, `electron-to-chromium` 1.5.497은 받는다(위 "의존성과 라이선스").

- (단계 1 리뷰, FAIL minor 2와 info) "Address the stage 1 review" 커밋: (1) `eslint.config.js`의 react-hooks 블록을 프리셋을 먼저 펼치고 `files`를 뒤에 두는 순서로 바꿨다(프리셋이 나중 판에서 `files`를 가져도 범위가 덮이지 않게). `package.test.ts`에 ESLint의 `calculateConfigForFile`로 `src/ui/App.tsx`에는 `react-hooks/rules-of-hooks`가 있고 `e2e/boot.spec.ts`에는 react-hooks 규칙이 하나도 없음을 단언하는 시험을 더했다(깨뜨려 확인: 범위를 `packages/web/**/*.{ts,tsx}`로 넓히면 그 시험이 실패했다. 되돌림). (2) 첫 `test:e2e` 2분의 원인을 계획 머리와 7장 "시간"에 적었다. (3) info: `.gitignore`의 Playwright 두 줄을 빈 줄과 제 주석으로 뗐고, `package.test.ts`가 `vite.config.ts`의 `react()` 플러그인을 원본 글로 본다(깨뜨려 확인: `plugins`에서 `react()`를 빼면 실패했다. 되돌림). `package.test.ts`는 8개에서 10개가 됐다.

- (단계 2 리뷰, FAIL major 1·minor 7) "Address the stage 2 review" 커밋(단계 3 커밋 뒤). 리드의 범위 판단대로 여덟 건과 info 둘: (1) 경계 검사는 글자 검사 그대로 두고 견주기 전에 글을 편다(공백·줄바꿈 지움, `?.` → `.`, `['x']`·`?.["x"]` → `.x`). 쓴 그대로의 글과 편 글 둘 다 본다. 구조 분해로 `navigator`에서 `storage`를 꺼내는 꼴(`{ storage } = navigator`, `{ language, storage: s } = window.navigator`, 여러 줄과 `...rest`)도 `navigator.storage`로 잡는다. 거부 표본 여덟(리뷰의 넷 포함)과 통과 표본 셋(`{ language } = navigator`, `{ storage } = settings` 등). (2) `/`로 시작하거나 `:`가 든 지정자를 거부한다(`node:`는 먼저 Node 모듈로 잡힌다). `import.meta.glob`의 글자(배열이면 모두, 앞의 `!`를 떼고)와 `new URL(<글자>, import.meta.url)`의 글자도 지정자로 보아 상대 경로 규칙을 건다(글자가 아니면 `import()`와 같이 거부). (3) Git 꾸러미는 이름에 `git`이 대소문자 없이 들면 모두(`nodegit`, `dugite`, `simple-git`, `@napi-rs/simple-git`), 글은 `^git(\s|$)`(대소문자 무시. `'git status'`, `'GIT'`), `.git` 경로는 대소문자 무시(`'.GIT/HEAD'`). 문구는 `the text "<글>"`로 바뀌었다. `'digit'`·`'github'`·`'.github/x'`는 통과. (4) `src/fs/handle-fs.ts` 밖에서 `as FileSystemAdapter`, `satisfies FileSystemAdapter`, 타입이 그대로 `FileSystemAdapter`인 변수의 초기값이 `createHandleFileSystem(…)` 호출이 아닌 것(초기값 없음 포함)을 "another file system adapter"로 잡는다. 매개변수의 타입과 `createHandleFileSystem`으로 만든 변수는 통과(**단계 4 주의**: 컨트롤러가 `const fs: FileSystemAdapter = files.fsFor(handle)`처럼 타입을 적으면 걸린다. 타입을 적지 않거나 `ReturnType`을 쓴다). (5) `example-bundle.test.ts`에 `a-b.yaml`/`a/x.yaml`(`-` < `/`)과 U+E000/U+1F600(코드 단위와 코드 포인트·UTF-8 순서가 갈린다) 표본. (6) `probe.test.ts`에 `queryPermission`은 `prompt`인데 목록은 읽히는 핸들 → `denied`이고 `entries`를 부르지 않음. (7) 같은 파일에 개발 서버 미들웨어 시험: 가짜 `server.middlewares.use`로 `/example-shop.json`·`/x/example-shop.json?v=1`은 JSON(`content-type: application/json`, 본문이 `exampleJson`과 같음), `/`·`/src/main.tsx`·`/example-shop.json.map`·`/x?f=/example-shop.json`은 `next()`. (8) 새 시험 파일 `src/fs/idb.test.ts`(8개. 관문 표 밖의 파일이라 리드에게 알림): 의존성 없는 가짜 `IDBFactory`로 정상 경로(DB `erdmaker` 1, 저장소 `kv`를 한 번 만들고 한 번만 연다), 팩토리 없음·`open`이 던짐·`onerror`·`onblocked`·닫힌 DB의 `transaction`이 던짐에서 `get`은 `undefined`이고 `put`은 거부하지 않음, `put`의 `DataCloneError`, `get` 요청 실패, 쓰기 `abort`. info: FR-19의 이름 열하나가 스펙 FR-19의 첫 항목에 적힌 목록과 같음을 단언(스펙 파일을 읽는다), `probeRoot`가 첫 걸음 뒤 목록을 `return()`으로 닫는다(시험 하나). 나머지 info(`onversionchange`, `TypeError`를 모두 없는 것으로, PW에서 `probeRoot`)는 하지 않았다. 웹의 Vitest는 12파일 311개가 됐다(`boundary` 50 → 87, `example-bundle` 4 → 6, `probe` 10 → 12, `idb` 8). 관문 3을 다시 돌려 통과(212파일, 6,883 통과, `pnpm test` 157초, `test:e2e` 133초).
- (단계 2 리뷰) 깨뜨려 확인(모두 되돌림): 글 펴기를 빼면 `boundary.test.ts` 4개, 구조 분해 검사를 빼면 3개, `/`·`:` 지정자 거부를 빼면 4개, `import.meta.glob` 읽기를 빼면 2개, `new URL` 읽기를 빼면 2개, Git 꾸러미 무늬를 예전 것으로 되돌리면 2개, Git 글을 `=== 'git'`으로 되돌리면 2개, `.git`을 대소문자를 가려 보면 2개, 타입으로 만든 어댑터 검사를 빼면 4개, 이름 목록에서 `navigator.storage`를 빼면 8개(스펙 목록 단언 포함)가 실패했다. `build/example.ts`의 정렬을 빼면 `example-bundle.test.ts`의 새 표본 시험(리뷰의 M16), 미들웨어를 끄면(`configureServer` 이름을 바꿈) 미들웨어 시험(M25), `probeRoot`의 `queryPermission` 갈래를 빼면 `probe.test.ts` 3개(M14), `return()`을 빼면 1개, `idb.ts`에서 `open`의 `try`를 빼면·`onblocked`를 빼면 각 1개, `put`의 `catch`가 다시 던지면 2개가 실패했다.
- (단계 4) **P-08~P-13**(`pending-spec`): P-08 같은 폴더를 다시 열면 기억을 이어 받는다(picked는 `sameFolder`, opfs는 이름. 예제 열기만 처음 상태. `folderGen`은 언제나 오른다). P-09 처음 열 때 모델이 없고 폴더가 살아 있지 않거나 `NotAllowedError`면 시작 화면(picked는 기억한 폴더에 `missing`·`denied`, opfs는 그냥 시작 화면. 감시하지 않는다). P-10 파일만 놓으면 시작 화면의 문제 줄 "폴더를 놓아 주세요"(`data-testid` 없음, 열면 지움). 폴더가 열려 있으면 아무것도 바꾸지 않는다. P-11 처음 열기·전환의 `loadModel` 거부는 300 ms 뒤 한 번 더, 또 실패하면 처음 열기는 `model-error`와 `reload-error` 띠, 전환은 앞 모델 그대로와 `reload-error` 띠. P-12 띠의 수명(`reload-error`는 다음 읽기가 성공하면 내림, `folder-lost`는 다시 열면, `model-moved`는 닫거나 다른 폴더를 열 때까지, `dictionary`·`notation`은 닫은 종류를 그 폴더 동안 다시 띄우지 않음). P-13 `P02`는 지금 모델 폴더 아래 것만, 차례는 `loadModel` → `validateModel` → `P02`.
- (단계 3 리뷰, FAIL minor 6) "Address the stage 3 review" 커밋(단계 4 커밋 뒤). (1) `watch.ts`: 감시 객체를 만드는 것도 `try` 안에서 하고, 만들지 못하면 훑기로 간다. (2·3) 저장소의 `reopenRemembered()`: 권한 요청이 거부(예외)되면 기억한 폴더의 `access`를 `denied`로 하고(처리되지 않은 거부가 없다), 요청이 나가 있는 동안의 두 번째 클릭은 아무것도 하지 않는다(요청은 여전히 `await` 전에 나간다. 답이 오면 다시 누를 수 있다). (4) **P-14**: 살아 있는 폴더에서 `errored` 뒤 감시를 다시 걸었거나 훑기로 바꾼 뒤 신호 하나를 낸다(훑기의 첫 차례는 기준만 잡으므로 따로 낸다). 단계 3의 시험 셋(다시 건 감시, 거부된 다시 걸기, "errored is not itself a signal")의 기대 신호 수를 이에 맞춰 고쳤다. (5) 살아남은 변이마다 시험 하나: M08(거부된 `observe`의 감시 객체를 끊음), M10(훑기 도중 멈추면 서명이 달라도 신호·다음 훑기가 없음. 뿌리의 `entries`가 불릴 때 멈춘다), M12(`errored` 뒤 `probe`가 거부하면 `denied`로 잃음), M13(멈춘 뒤 늦게 끝난 `observe`는 `onKind`를 부르지 않음), M29(자식에 놓은 뒤 다음 `dragenter`·`dragleave` 한 쌍에서 덮개가 사라짐. `StartScreen.test.tsx`), M32(`controller.test.ts`에서 진짜 `folderFromDrop`으로: 끌어 온 글 항목은 핸들을 묻지 않고, 파일 뒤의 폴더가 열리며, 시작 화면에서 파일뿐이면 `dropRefused`). (6) 경계 검사의 Git: 글은 명령 줄의 꼴 `^git( [a-z-]+)*$`만(대소문자 무시는 단계 2 리뷰의 결정대로 둔다. `'GIT'`은 그대로 걸린다), 꾸러미는 이름의 `/` 토막마다(범위의 `@`를 떼고) `git`이거나 `-`·`.`·`_` 사이의 낱말 `git`을 가진 것, 그리고 `nodegit`·`dugite`. 걸리는 표본에 `git log --oneline`, `git rev-parse --abbrev-ref`, 꾸러미 `git`, `isomorphic-git/http/web`, `@git/core`를, 통과 표본에 `'Git 저장소'`, `'x-digit'`, `'git은 읽지 않는다'`, 탭이 든 `git<탭>status`, 꾸러미 `github-slugger`, `x-digit`, `legit`, `@scope/gitter`를 더했다. 웹의 Vitest는 18파일 398개(`watch` +5, `StartScreen` +3, `controller` +1, `boundary` +9). 관문 4를 다시 돌려 통과(218파일, 6,970 통과, `pnpm test` 158초, `test:e2e` 131초, 한 번 323초).
- (단계 3 리뷰) 깨뜨려 확인(모두 되돌림): 감시 객체를 `try` 밖에서 만들면 "an observer that cannot be made switches to scanning", 두 번째 클릭 막기를 빼면 "clicking twice before the answer asks for permission once", 요청의 `catch`를 빼면 "a permission request that throws is a refusal"이 실패했다. P-14의 신호를 다시 건 쪽에서 빼면 2개, 훑기로 바꾼 쪽에서 빼면 1개가 실패했다. M08·M10·M12·M13·M29·M32를 리뷰의 자리에 넣으면 각 새 시험이 실패했다(M08은 거부된 다시 걸기 시험도). Git 꾸러미 무늬를 예전의 `/git/i`로 되돌리면 통과 표본 4개, 이름 목록을 빼면 `nodegit`·`dugite` 2개, 글 무늬를 예전의 `^git(\s|$)`로 되돌리면 "words that only hold git are no Git"이 실패했다.
- (단계 4 리뷰, FAIL major 3·minor 5) "Address the stage 4 review" 커밋(단계 3 리뷰 커밋 뒤). 리드의 판단대로: (1) 다시 읽기가 전환 중인 모델을 읽어 보이면 모델 세대를 올려 그 전환을 버린다(늦게 끝난 전환이 새 내용을 덮지 않는다). (2) 처음 열 때 `findModels`가 두 번 거부되면(폴더는 살아 있음) P-11처럼 `model-error`와 `reload-error` 띠를 내고 감시를 건다(다음 신호에 다시 읽는다). (3) 다시 읽기가 결과를 적기 바로 앞에서 세대를 다시 본다(`attempt` 뒤 마이크로태스크 틈. 버린 결과는 모델 세대만 바뀌었으면 신호로 친다). (4) 다시 읽기의 모델은 `switching` → 지금 모델 → 첫 모델 순이고, `model-moved` 띠는 지금 모델이 목록에 없을 때만이다. 전환 대상이 사라지면 그 전환을 버린다(세대를 올리고 `switching`을 `null`로). (5) `model-error`(읽은 모델 없음)에서 다시 읽기로 살아나면 기억한 보기로 보인다(`keepView`가 아니라 `showModel`). (6) 기억 쓰기의 `busy()`는 지금 폴더 세대의 쓰기만 센다. 옛 폴더의 쓰기 뒤에 줄 선 쓰기는 바쁨이 아니고, 줄을 설 때 컨트롤러에 알린다(알리지 않으면 `whenIdle()`이 깨지 않았다). 옛 쓰기가 끝나지 않으면 새 폴더의 기억은 그 뒤로 미뤄진다. (7) **P-15**: 예제를 받거나 복사하지 못하면 시작 화면에 문제 줄 "예제를 받지 못했다: <이유>"(상태 `exampleError`. 폴더를 열면 지움). `reopenLost`의 `openOpfs` 거부와 권한 요청 거부, 고르기 창·끌어놓기의 거부도 잡는다. 화면이 부르는 동작 다섯은 `settled()`로 감싸 거부하지 않고, 예상하지 못한 실패는 `reload-error` 띠(열던 중이면 `model-error`)가 된다. `loadFolder`의 예상하지 못한 실패도 같다. (8) 시험: 리뷰의 재현 시험을 옮겼다(`generation.test.ts`의 "세대의 틈": R1 두 차례(다시 읽기가 먼저, 전환이 먼저), R2, R3.0~R3.13. `reload.test.ts`: R4, R5. `controller.test.ts`: R6). 성능 재현(`review-perf`)은 시간을 찍기만 하므로 옮기지 않았다. 살아남은 변이마다: M2(문제만 바뀐 다시 읽기의 `revision`. 모델 폴더 안의 `model.yaml`로 `P02`), M3(왼쪽 이웃이 기본 탭과 다른 표본: catalog, sales, party에서 party를 지우면 sales), M17(처음 열 때 `denied` → 기억한 폴더 `denied`), M21(프레임을 기다리는 동안의 상태 변경), M25(처음 열기의 `loadModel` 두 번 거부 → 띠). 전환의 P-11(두 번 거부 → 앞 모델과 띠, `switching` `null`)과 전환 중 폴더를 잃음, P-15, 다시 연 OPFS 폴더가 여전히 없음, 화면 동작의 처리되지 않은 거부 0(`unhandledRejection`을 센다), `settled()`만 잡는 동기 예외. 도우미: `createSnapshottingFileSystem`(`src/testing/deferred-fs.ts`. 리뷰의 것), 하네스의 `fetchExample` 선택지. 웹의 Vitest는 18파일 429개(`generation` +18, `reload` +3, `controller` +9, `StartScreen` +1). 관문 4를 다시 돌려 통과(218파일, 7,001 통과, `pnpm test` 158초, `test:e2e` 130초, 한 번 323초).
- (단계 4 리뷰) 깨뜨려 확인(모두 되돌림): (1)을 빼면 R1(다시 읽기가 먼저), (2)를 예전처럼 다시 던지면 R6, (3)을 빼면 R3.3·R3.4, 다시 읽기의 모델 고르기에서 지금 모델을 빼면 G1·R1(전환이 먼저)·R5, 사라진 전환을 버리지 않으면 R5, (5)를 빼면 R4, `busy()`가 옛 쓰기를 세면·줄 설 때 알리지 않으면 R2, 예제 실패를 다시 던지면 P-15 시험(띠가 생김), `reopenLost`의 `openOpfs`를 잡지 않으면 그 시험, `settled()`를 빼면 동기 예외 시험이 실패했다. 리뷰의 M2·M3·M17·M21·M25를 넣으면 각 새 시험이 실패했다(M25는 R4도). 리뷰의 M7·M20·M23(살아남은 셋, 리뷰가 동등에 가깝다고 본 것)은 시험을 더하지 않았다.
- (단계 5) **P-17~P-20**(`pending-spec`): P-17 바깥 상자와 "가진다"는 이름 설정에 맞는 관계·서브타입만 센다(물리명 `sales`는 `product_tag`, 논리명은 `tag`). P-18 모르는 주제영역의 "기본 탭"은 기억한 열린 탭, 없으면 트리의 첫 영역, 없으면 전체(`table`이 있으면 탭 없는 주소처럼 드러내기). P-19 `model-moved` 문구는 "모델 폴더 `<from>`을 찾지 못해 `<연 모델의 이름표>`를 엽니다", `folder-lost`의 "폴더 열기"는 `data-testid` 없이. P-20 `url` 띠는 모델 → 주제영역 → 엔터티 중 먼저 걸린 것 하나, 빈 주소의 `hashchange`는 지금 상태로 다시 쓴다.
- (단계 5) 계획과 달라진 점: 새 제품 파일 `src/state/tabs.ts`, `src/ui/labels.ts`와 시험 도우미 `src/testing/app.tsx`, `src/testing/model-text.ts`, `e2e/support/example.ts`를 더했다(시험 파일은 계획의 것 그대로). 계획 2장 6의 "`data-testid` 만드는 도우미"는 탭 줄이 생기는 단계 7로 미뤘다(트리의 `tree-all`은 `Tree.tsx`가 바로 적는다).
- (단계 3·4 고침 리뷰, FAIL major 2·minor 3) "Address the review of the stage 3/4 fixes" 커밋(단계 5 커밋 뒤). 같은 종류의 빠짐(세대 검사 없이 적는 `catch` 갈래)을 구조로 막는다: 컨트롤러에 도우미 `commit(held, write)`를 두고(버려졌거나 `held`가 지금 세대가 아니면 아무것도 하지 않고 `false`), await 뒤에 상태·띠·주소·세션·기억을 건드리는 곳은 `catch` 갈래까지 모두 이것으로만 쓴다(`openModels`의 모든 갈래, `loadFolder`의 세션 시작, `selectModel`, 다시 읽기의 적기와 `catch`, 예제의 `catch`, 끌어놓기의 거부, `start`의 기억한 폴더). 그 위에서: (1) `openModels`의 `Lost` 갈래, (2) `selectModel`의 `catch`(`folderLost`·`reload-error`) — `commit`으로. (3) 기억 쓰기는 폴더 세대마다 제 상태(`runs`)를 가진다. 같은 폴더는 하나씩(뒤의 것은 `again`), 옛 폴더의 쓰기가 아직 돌면 지금 폴더의 쓰기는 기다리지 않고 바로 시작한다. `busy()`는 타이머와 지금 폴더 세대의 쓰기만 센다(N4와 R2 둘 다 통과. 단계 4 리뷰 (6)의 "옛 쓰기가 끝나지 않으면 새 폴더의 기억은 그 뒤로 미뤄진다"는 없어졌다). (5) `failed(held, error)`도 `commit`으로 쓴다. `settled()`는 동작의 동기 부분이 끝난 때의 세대를 쥔다(동기 예외도 거부로 바꿔 같은 길). `hashchange`의 모델 전환도 `settled()`를 거친다. `loadFolder`의 `catch`는 다시 던지지 않으므로 `onFolderGranted`의 `void openRoot`에 처리되지 않은 거부가 없다. F4: 다시 읽기의 `model-moved` 조건에서 닿지 않는 `!found.models.includes(state.model)`를 지웠다(앞 갈래가 이미 지금 모델을 고른다). 시험은 새 파일 `src/state/races.test.ts`: 리뷰의 재현 N1·N2·N3(각 0~11 마이크로태스크)과 N4, 살아남은 변이마다 F13(고르기 창 거부: 띠 없음), F14(끌어놓기 거부: `dropRefused`), F15(잃은 폴더의 권한 요청 거부: `folder-lost`만), F17(열던 중의 예상 못한 실패: `model-error`와 띠), F26(처음 열기의 목록 두 번 거부, 마지막 검사 뒤 0~11 마이크로태스크에 예제를 염: 예제 폴더가 한 번도 `model-error`·띠를 보이지 않음), F27(옛 예제의 실패가 새 폴더를 시작 화면으로 돌리지 않음), F29(허락받은 기억한 폴더의 예상 못한 실패: 처리되지 않은 거부 0), (5)(주소 쓰기가 던지고 0~15 마이크로태스크 뒤 예제를 염: 예제에 띠 없음). F21은 `watch.test.ts`에 "새 감시 객체를 만들지 못하면 훑기와 틈의 신호 하나"(P-14). 웹의 Vitest는 28파일 626개(`races` 71, `watch` +1). 관문 5를 다시 돌려 통과(228파일, 7,198 통과, 건너뜀 3, `pnpm test` 159초, `test:e2e` 133초, 한 번 330초). 첫 재실행은 `races.test.ts`의 `prefer-const`·안 쓴 인자로 린트에서 멈췄다(고쳤다).
- (단계 3·4 고침 리뷰) 깨뜨려 확인(모두 되돌림. 웹 Vitest 전체로): `commit`의 세대 검사를 빼면 12개(G3, F26.3, F27, N1.3 등), (1)을 `commit` 없이 쓰면 N2.3, (2)의 `Lost`를 그러면 N1.3, `reload-error`를 그러면 N3.3, 기억 쓰기가 옛 쓰기 뒤에 줄 서면 N4·R2, `busy()`가 옛 쓰기를 세면 N4·R2, (5)를 `commit` 없이 쓰면 `failed.0~5`, F13·F14·F15(거부를 잡지 않음), F17(`model-error` 없음. F29 시험도), F21(복구 신호 없음), F26(P-16 갈래를 `commit` 없이), F27(예제 `catch`를 `commit` 없이), F29(`loadFolder`가 다시 던짐. F17 시험도)마다 그 시험이 실패했다. (5)와 F26의 첫 시험은 끝 상태만 보아 살아남았다(예제의 `showModel`이 띠를 덮는다): 예제 폴더가 보인 모든 상태를 구독해 모으게 바꾸고 F26은 둘째 `probeRoot`(마지막 검사 뒤)에서 예제를 열게 해 잡았다.

- (단계 6) **P-21~P-32**(`pending-spec`): 부록 E·F의 열두 해석(Q1~Q12)을 물었다. Q1(격자)만 제안과 달리 "탭의 엔터티 전부로, 필터·이름 설정에 따라 움직이지 않게"로 답을 받았고 나머지는 제안대로다(위 "정한 세부"). 바깥 상자의 자리는 부록 E.3의 글대로 그려진 상자로 잰다고 리드에게 알렸다.
- (단계 5 리뷰, FAIL major 1·minor 6) "Address the stage 5 review" 커밋(단계 6 커밋 뒤). (1) 세션은 섰지만 아직 모델을 보이지 않았을 때(첫 모델을 읽는 중, `no-model`, 읽지 못함) 온 `hashchange`를 버리지 않고 `keptAddress`에 간직한다. 처음 열기는 모델을 보이는 `commit` 안에서, 다시 읽기는 처음 모델을 보일 때(`applyReload`) `applyKeptAddress`로 쓴다(다른 모델을 가리키면 `selectModel`로 전환). (2) `openDropped`·`openOpfsFolder`는 `await` 뒤 `gens.isCurrent(held)`가 아니면 아무것도 하지 않는다(결정 28). (3) `model-moved` 띠는 만들 때의 이름표 `to`를 적어 두고 그것을 보인다(P-19. `modelLabel`을 `src/state/tabs.ts`로 옮기고 `src/ui/labels.ts`는 다시 내보낸다). (4) **P-33**: 폴더를 잃은 뒤의 `sync-status`는 "폴더에 접근할 수 없음". 상태 `folderLost`(폴더를 잃을 때 참, 폴더를 열 때 거짓)로 정하므로 띠를 닫아도 그대로다. (5·6) 살아남은 변이마다 시험: M10(`atag`/`tagz`), M18·M19(`closeTab`: 마지막 탭, 가운데 탭을 닫으면 왼쪽 이웃), M30(필터가 선택을 가리면 풂), M24(지금 폴더의 `put`이 도는 동안 `busy()`), M03(`%FF`, `%C0%80`), M26(읽지 않은 연 폴더 자신의 모델은 `.`), M12(영역에 두 번 적힌 엔터티는 한 번. 스키마가 그런 파일을 거부하므로 읽은 모델을 고쳐서 본다). (7) 공백뿐인 검색어에는 `search-clear`가 없고 목록이 그대로다. 재현 R1은 `url.test.ts`(목록을 찾는 중, 고른 모델을 읽는 중, 다른 모델을 가리킴, `no-model`에서 다시 읽기로 보일 때의 넷), R2는 `races.test.ts`(끌어놓기와 OPFS 폴더의 둘)로 옮겼다. 시험의 수: `url` +6(틀린 주소 표본 둘 포함), `races` +2, `controller` +3, `memory` +1, `search` +1, `tree` +1, `TopBar` +2, `Notices` +1, `LeftPanel` +1(웹의 Vitest 36파일 734개). 관문 6을 다시 돌려 통과(236파일, 7,306 통과, 건너뜀 3, `pnpm test` 161초, `test:e2e` 132초, 한 번 331초).
- (단계 5 리뷰) 깨뜨려 확인(모두 되돌림. 웹 Vitest 전체로): M03 2개, M10·M12·M18·M19·M24·M26·M30 각 1개가 실패했다. 고침마다 되돌리면: (1)의 간직을 빼면 3개, `openModels`의 `applyKeptAddress`를 빼면 2개, `applyReload`의 것을 빼면 1개, (2)의 세대 검사를 끌어놓기·OPFS에서 빼면 각 1개, (3)의 `to` 대신 `from`을 보이면 2개, (4)를 빼면 1개, (7)을 빼면 1개가 실패했다. 처음의 R1 시험 둘은 목록을 찾는 동안 멈춰 `openModels`의 `applyKeptAddress`를 빼도 살았다: 고른 모델의 파일(`entities/order.yaml`)에서 멈추는 시험을 더해 잡았다.
- (단계 7) 계획과 달라진 점: 계획의 `EntityNode`·`GhostNode`·`SubtypeNode` 세 파일 대신 `src/ui/canvas/nodes.tsx` 하나(세 구성요소와 `nodeTypes`)와 `tier.ts`(단계 선택자)로 두었다. 시험 도우미 `e2e/support/canvas.ts`(`openExample`, `openArea`, `idleView`, `zoomOutTo` 등)를 더했다. 단계 6 리뷰의 리드 판단(P-34, P-35, 살아남은 변이 11개)은 이 커밋 뒤의 "Address the stage 6 review" 커밋에서 한다. P-35의 React Flow 노드 ID는 이 단계에서 이미 `subtype:<id>`다.
- (단계 6 리뷰, FAIL major 1·minor 3) "Address the stage 6 review" 커밋(단계 7 커밋 뒤). 리드의 판단대로: (1) **P-34**(P-25의 멤버 선 부분을 바꾼다): 멤버 선은 기호 아래 가운데 `(cx, cy + 22)`에서 먼저 24 내려가 버스 높이 `cy + 46`에 닿은 뒤 멤버의 붙는 점으로 간다. 멤버 쪽 변(1번 그대로)이 위·아래면 버스를 따라 그 `x`까지 가서 들어가고, 왼·오른쪽이면 변 바깥 24(`ax ∓ 24`)까지 가서 그 높이로 바꾼 뒤 들어간다. 길이 0 토막은 버린다(P-26). `routes.ts`의 `memberRoute`와 줄의 `member` 표시. 예제 `party`의 `customer_type:corporate_customer`는 `(138, 454) → (138, 478) → (356, 478) → (356, 81) → (380, 81)`이 되어 기호·`customer`·`customer_has_address`(x 138)를 더는 거슬러 오르지 않는다(`personal_customer`는 `… (356, 290) → (380, 290)`). 슈퍼타입 선은 그대로다. (2) **P-35**: 서브타입 노드의 ID는 `view()`와 React Flow 모두 `subtype:<서브타입 id>`이고 서브타입 선의 `parent`·`child`도 그것이다. 엣지 ID(`<st>:super`, `<st>:<멤버>`)와 `data-testid`(`subtype-<id>`, `subtype-link-…`)는 그대로. 캔버스의 `flowNodeId`를 지웠다. (3) 살아남은 변이 11개(M02 M13 M15 M16 M20 M21 M29 M34 M35 M37 M38)를 재현 S1~S11로 잡는다: `nodes.test`(P-21 격자, E.4 2번 같은 자리의 ID 차례, P-32 첫 PK), `subtype.test`(P-31 둘, 자기 멤버, P-23 못 찾은 판별 속성, P-35 같은 ID), `routes.test`(마지막 꺾임점, P-27 반올림, 한 변의 여러 선, P-34 `memberRoute` 넷), `markers.test`(끝 토막 방향). S12는 P-34의 시험이 대신한다. E.5의 끝 기호가 변을 따라 눕는 경우(info)는 손대지 않았다.
- (단계 6 리뷰) 깨뜨려 확인(모두 되돌림): 리뷰의 변이 스크립트를 이 작업 트리의 `src/view` 시험 전체로 돌려 11개가 모두 실패(각 1개)했다. 멤버 선의 `member` 표시를 빼면(예전 길) `subtype.test` 2개, 서브타입 노드 ID를 접두 없이 하면 5개(`nodes` 2, `subtype` 3)가 실패했다.
- (단계 6 리뷰) 관문 `7` 한 번 392초(`pnpm test` 161초, `test:e2e` 192초), Vitest 238파일 7,345 통과(+14: `nodes` +3, `subtype` +6, `routes` +4, `markers` +1), PW 34. 첫 관문은 0초에 멈췄다: 시험의 `physical:\n` 글이 관문의 로컬 경로 무늬(`[A-Za-z]:\\`)에 걸려 `lines(…)`로 바꿨다.
- 계획 리뷰 1회차(Codex, REVISE 7건) 반영(2026-12-02): 관문 7의 루트 설정은 더한 줄만, 관문 8의 판 세기는 `packages:` 절만, 단계 3에서 `reopen-folder`를 권한 요청까지 진짜로 이음과 G1의 주소 단언을 단계 5로, AC-28의 목록·검색·주소 브라우저 사례(단계 8), 스펙 이관과 다시 고정의 절차(10.0), P-02의 표시 이름과 P-03의 두 사례, `test-setup.ts`와 시험의 정리 규칙(2장 16).
- 계획 리뷰 2회차(Codex, REVISE 2건) 반영(2026-12-02): FR-19의 이름을 `src/fs/` 안에만 두고 상태·화면은 `requestReadAccess`·`queryReadAccess`·`getOpfsRoot` 같은 중립 이름만 씀(2장 2·17, 3.3~3.6, 4.1. 컨트롤러의 `win`에서 `showDirectoryPicker`도 뺐다), P-03 (나)를 `about:blank`의 CDP `Storage.clearDataForOrigin`(IndexedDB만)으로 바꾸고 `deleteDatabase`와 IndexedDB의 `versionchange` 닫기를 뺌(9.4, 관문 10).
- (단계 8) **P-36~P-44**(`pending-spec`): 오른쪽 패널·상태 화면의 아홉 해석(Q1~Q9)을 물었고 모두 제안대로 답을 받았다(위 "정한 세부"). 구조 물음(`resolveType`을 부르는 자리)도 제안대로 `src/view/types.ts`의 비공개 함수 하나다. 계획과 달라진 점: 새 제품 파일 `src/view/panel.ts`·`src/ui/right/AttrTable.tsx`·`KeyList.tsx`·`RelationshipList.tsx`, 시험 도우미 `e2e/support/logical-copy.ts`. `a11y.spec`의 셋째 시험은 처음에 `role="status"`가 하나라고 보았으나 띠가 없는 첫 화면에서는 0이라 그 단언을 빼고 `lang`만 본다(띠의 역할은 단위 시험이 본다). `broken.spec`의 오류 수는 1로 두었으나 빠진 엔터티를 가리키는 참조 오류도 세어져 6이라, 버튼 글이 상태의 수와 같은지와 `tag.yaml:3:1 [schema]` 줄을 본다.
- (단계 7 리뷰, FAIL major 1·minor 1) "Address the stage 7 review" 커밋(단계 8 커밋 뒤). 리드의 판단대로: (1) `Canvas.tsx`의 맞춤 여백을 `padding: '10%'`로(@xyflow/system 1.0.1의 `parsePadding`은 맨 숫자를 px로 보고 내려 `0.1`이 0이 되었다). (2) `canvas.spec`에 셋: 맞춘 뒤 `sales`·`party`·`catalog`의 상자(`node-*`의 `entity-box`, `ghost-*`)가 캔버스 네 변에서 8px 넘게 떨어짐, `sales`에서 두 번 축소 → `party`(제 맞춤 배율) → `sales`(축소한 배율), `sales`에서 `order`를 고르면 `order`가 자식인 선(`view()`에서 고름)이 모두 `highlighted`. (3) 엔터티 상자 테두리를 Design System의 `#dde3ec`로, 선택 고리를 `rgba(56, 104, 233, 0.3)` 3px로. (4) **P-45**: `erd:model-loaded`는 모델을 보일 때마다(처음 열기, 전환, 다시 읽기로 모델이 바뀐 때. 제자리 갱신 포함) 상태가 `ready`이면 찍고, `model-error`가 되면(처음 열기·전환·다시 읽기·예기치 못한 실패) 기다리던 짝을 버린다(`marks.ts`의 `dropModelLoaded`). 캔버스의 준비 효과는 `loaded`가 바뀔 때도 다시 돌아 제자리 갱신 뒤의 `erd:canvas-ready`를 찍는다(기다리는 것이 없으면 찍지 않는다). 새 시험 `src/state/marks.test.ts` 5개. (5) 뷰포트 이동(맞춤·복원·드러내기·확대 버튼)의 끝을 `Flow` 안의 집합에 두고, 언마운트 때 남은 것을 부른다(한 번만 끝난다). 이것은 리뷰에서도 재현되지 않아 시험이 없다.
- (단계 7 리뷰) 깨뜨려 확인(리뷰의 변이 스크립트로, 모두 되돌림): W1(선 강조가 부모 끝만), W3(`viewports.save` 뺌), W7(Canvas 키에서 `activeTab` 뺌)이 각각 `canvas.spec` 1개로 죽었다. 여백을 `0.1`로 되돌리면 `canvas.spec` 1개, `showModel`·다시 읽기에서 `model-error`를 버리지 않으면 `marks.test.ts` 2개, 제자리 갱신에서 찍지 않으면 3개가 실패했다. 관문 `8` 한 번 409초(`pnpm test` 163초, `test:e2e` 207초), Vitest 244파일 7,406 통과, PW 65.
- (단계 9) **P-47**(리드가 단계 9를 맡길 때 준 답): 다시 읽기가 `no-model`로 끝나도 `model-error`처럼 기다리던 `erd:*` 짝을 버린다. 이 단계의 커밋에 넣었다(위 "정한 세부"). 멈추고 물은 것은 없다. P-03 (나)의 CDP 지우기는 계획 6장 위험 14의 걱정과 달리 1.65의 Chromium에서 그대로 들었다.
- (단계 8 리뷰, FAIL warning 9·info 2) "Address the stage 8 review" 커밋(단계 9 커밋 뒤). 리드의 판단대로: W1 `watch.spec`: 단언 하나(`expectSeen`)가 `revision`과 목록 줄의 글을 한 `expect.poll`에서 함께 보고, 한도는 그 시험이 기대하는 감시 방식(`observer` 3초, `polling` 8초)에서 정한다(지금 상태에서 고르지 않는다). (가)~(라)의 앞뒤에 `state().watch`를 단언한다(끌어놓은 폴더도 `observer`). 훑기는 OPFS에서 (가)~(라) 모두, 끌어놓은 폴더에서 (가) 하나를 더했다(시험 9개). W2 알림 띠의 `role="status"` 칸을 띠가 없어도 늘 그린다(`a11y.spec`에 첫 화면의 빈 칸 하나 단언). W3 React Flow 표시 링크를 `#5a6577`, 그 바탕을 불투명한 `#ffffff`로. `theme.ts`의 쌍에 `#6b4500`/`#ffffff`(검증 탭의 오류 표시)와 그 링크를 더하고, `contrast.test.ts`에 같은 규칙 안의 글자색·바탕색 쌍이 모두 검사한 쌍인지 보는 시험과 링크 규칙의 시험을 더했다. W4 `broken.spec`: 검증 탭의 `오류`·`경고` 줄 수를 버튼의 수와 견주고, `catalog` 탭에 `node-product`가 보이고 `node-tag`가 없음을 본다. W5 탭 뷰포트 시험이 판을 끌어 옮긴 뒤 `.react-flow__viewport`의 `transform` 전체를 견준다. W6 `RightPanel.test.tsx`에 P-37(상대가 없는 관계), P-38(트리 차례 ≠ 파일 차례인 작은 모델), P-44(기억한 너비 900·100이 720·320으로), 패널 탭의 화살표, `Screens.test.tsx`에 필터를 풀어도 상자가 없는 빈 탭(`clear-filter` 없음). W7 속성 표 칸 `word-break: keep-all`, 범위 알약 `display: inline-block; white-space: nowrap`. W8 오른쪽 패널의 엔터티 이름 13px 700. W9 주소 띠의 조사(`모델을`·`주제영역을`·`엔터티를`)와 세 문구를 그대로 단언하는 시험(앞의 시험은 틀린 `주제영역를`을 기대하고 있었다). I1은 그대로 둔다.
- (단계 8 리뷰) 리드가 더한 것(화면 맞춤과 바깥 상자): 확인해 보니 화면 맞춤은 바깥 상자·서브타입 기호까지 넣고 그때의 캔버스 크기로 맞춘다(React Flow의 `fitView`가 모든 노드와 지금의 크기를 쓴다). 리뷰의 찍은 화면(`sales`에서 `order`를 고름)은 맞춤이 아니라 목록을 눌러 생긴 드러내기(`order`를 가운데에 배율 0.5 이상. FR-14)라 바깥 상자가 가장자리 밖에 있었다. 그래서 제품 코드는 바꾸지 않고, `canvas.spec`에 시험 하나를 더했다: `order`를 골라 오른쪽 패널에 보인 채 맞춤, 창을 1280×720으로 줄여 맞춤, 오른쪽 패널을 580으로 넓혀 맞춤, `party`에서 맞춤마다 엔터티 상자·바깥 상자(`sales`는 넷)·서브타입 기호가 캔버스 가장자리에서 8px보다 멀다. 앞의 여백 시험도 같은 도우미(`expectFitted`)로 서브타입 기호까지 본다.
- (단계 8 리뷰) 깨뜨려 확인(모두 되돌림): 관계 목록이 상대 없는 관계를 건너뛰지 않으면(M05), 영역 링크를 파일 차례로(M15), 패널 탭의 `ArrowRight`를 빼면(M16), 기억한 너비를 자르지 않으면(M13) `RightPanel.test.tsx`가 각 1개, `clear-filter`를 필터만 있으면 내면(M14) `Screens.test.tsx` 1개, 상태 칸을 띠가 없을 때 그리지 않으면 `Notices.test.tsx` 1개, 조사를 빼면 2개, 알림 띠의 글자를 `#2f5bd6`으로 하면 새 쌍 시험, 링크를 `#999999`로 하면 명암 시험 2개가 실패했다. 탭 복원에서 `x`·`y`를 0으로 하면(P02) 탭 뷰포트 시험, 맞춤에서 엔터티 상자만 넣으면 여백 시험 둘(과 바깥 상자 시험 둘)이 실패했다. 끌어놓은 폴더(`shop`)의 감시 걸기를 실패하게 하면 끌어놓은 폴더 시험이 `Expected: "observer" Received: "polling"`으로 실패했다(리뷰에 따르면 전의 시험은 8초 한도로 통과했다). 관문 `9` 한 번(`pnpm test` 164초, `test:e2e` 211초, `test:e2e:perf` 123초): Vitest 245파일 7,423 통과, PW 71, `perf` 1(중앙값 첫 화면 169 ms, 힙 23.8 MB, 바쁨 3.8 / 2.1 / 6.2 / 2.2, p95 4.2 / 7.2 / 6.5 / 6.9). 관문이 `web-viewer-stage9-counts.json`을 이 수로 다시 적었다.

- (단계 9 리뷰, FAIL warning 2·info 4) "Address the stage 9 review" 커밋. 리드의 판단대로: W1 `src/sw.test.ts`(새 파일, 5개): `public/sw.js` 틀을 `node:vm`에서 가짜 `self`·`caches`·`fetch`로 돌려 FR-17의 fetch 규칙을 본다(POST·HEAD와 다른 출처는 `respondWith` 없음, 탐색 `?x=1#…`·`index.html`은 scope의 `./`, 그 밖은 `ignoreVary` match 뒤 없으면 네트워크). AC 태그는 달지 않았다(FR-17, AC 표에 없는 파일). W2 `pwa-build.test.ts`에 `./B`·`./a`의 기대 해시와 목록 차례. I1 `contrast.test.ts`에 "배경을 적지 않은 규칙의 글자색은 패널 흰 바탕과의 쌍이 있다"(검증 탭의 `#6b4500`이 그 예). I2 위 "성능". I3 정적 서버가 틀린 `%`에 400. I4는 그대로(스펙: 워커 틀 자체는 버전에 넣지 않는다). **P-48**(부록 E.2): 격자의 줄 높이와 "놓인 상자들의 가장 아래"를 배치용 높이(`boxes.ts`의 `layoutHeight(entity, level)`: 표시 수준의 속성 수, 이름 설정의 범위로 빼지 않음)로 잰다. 기대값을 고친 기존 시험 둘: `nodes.test.ts`의 전체 탭 셋째 줄 506 → 530(`order`가 논리 전용 `total_amt`와 물리 전용 `created_at`을 가져 그려지는 6줄 177, 배치용 7줄 201), P-21의 숨은 배치 상자 612 → 637(그려지지 않는 `b`의 한 줄을 센다). 새 시험은 `grid.test.ts`의 P-48 둘(`address`에 한쪽 전용 셋씩을 더한 예제: `party`의 둘째 줄과 `sales`의 놓인 상자 아래가 두 이름 설정에서 같다). 관문 9의 수는 246파일 7,432 통과, PW `e2e` 71·`perf` 1(`web-viewer-stage9-counts.json`을 이 값으로 다시 적었다).

- (단계 10) "Document the web viewer" 커밋. FR-21과 10.1·10.2대로 `CLAUDE.md`(지금 상태의 `web`, 기술 스택 표의 화면·캔버스·실행 방식·테스트 줄과 "채택 여부는" 문장 지움, 명령의 Playwright·미리보기·`test:e2e`·`test:e2e:perf`·WSL의 SYN 기다림·옛 서비스 워커 지우기·CI 작업 셋, Test Environment의 4310·4311·`open-example`·P3·예제의 수, Design System의 F09 몫과 뒤 기능의 몫), `docs/planning.md`(3.7, 5.2, 5.3 표, 6장 주소, 7.3), `docs/stage1-backlog.md`(P3·P4 결과, F09 상태·첫날의 결과·잰 것·넘긴 것, 7장 진행 기록)를 고쳤다. `docs/format-v0.md`는 고치지 않았다. 10.0은 리드가 했다(D-10, 고정 88798fb). 멈추고 물은 것은 없다.
- (마지막 리뷰와 디자인 리뷰) "Address the final review and the design review" 커밋. 리드의 판단대로: W1 `docs/stage1-backlog.md`의 "잰 것"을 첫 화면 약 176 ms, 바쁨/프레임 2.1~6.2 ms, 브라우저의 다시 읽기(`loadModel`) 2.3~2.4초(분석 보고서. F09에서 닫음, 스펙 9장 2)로 고쳤다. I1 `sw.test.ts`의 가짜 `caches.open`이 이름을 적고 `erdmaker-0123456789abcdef`를 단언한다. D1 고정폭은 자리가 아니라 이름의 종류를 따른다: 왼쪽 목록·검색의 엔터티 줄은 물리명 보기에서 보이는 이름이 고정폭이고 곁의 논리명은 아니다(논리명 보기는 그 반대), 속성 결과 줄은 물리명 보기에서 고정폭, 캔버스의 서브타입 구분자 글은 물리명 보기에서 `mono`. 시험은 `LeftPanel.test.tsx` +1, 새 `src/ui/canvas/nodes.test.tsx` 2(`ReactFlowProvider` 안에서 `SubtypeNode`를 그린다). D2 `.relationship-row`만 `min-height: 44px`(키 줄은 36 그대로), `a11y.spec`의 44px 목록에 더했다. D3 속성 표의 정의 칸(`attr-definition`)에 `min-width: 160px`. 다른 열은 제 폭을 지키고 넘치면 `.panel-content`(이미 `overflow: auto`)가 옆으로 흐른다(`keep-all` 그대로). 420px 패널에서 정의 칸 172px, `order`의 표 483px(5줄이던 정의가 2줄), 520px쯤부터 흐르지 않는다. `a11y.spec`에 정의 칸 160px 이상과 패널 안쪽 폭 420의 시험 하나를 더했다. D4 범례 접기는 `canvas.spec`의 기존 시험(`legend-toggle`의 `aria-expanded`와 글)이 본다. 새 동작은 더하지 않았다. 웹 글꼴은 그대로다. 관문 10 한 번(2026-12-03): Vitest 247파일 7,435 통과 3 건너뜀(`pnpm test` 163초. 웹 47파일 863), PW e2e 72(214초), perf 1(123초. 중앙값 첫 화면 166 ms, 힙 30.5 MB, 바쁨/프레임 2.1~6.3 ms, 예산 안). `CLAUDE.md`의 수(46파일 860, 246파일 7,432, e2e 71)는 리드가 고친다.
- (마지막 Codex 리뷰, 네 범위 REVISE: state 7·fs 2·view 1·ui 2) "Address the final Codex review" 커밋. 리드의 판단대로: **state 1** 같은 모델의 비지 않은 주소가 드러낼 엔터티를 갖지 않으면 선택을 푼다(빈 주소는 그대로 아무것도 하지 않는다. 모르는 엔터티는 띠도). **state 2** 모델을 가리키는 주소는 보이는 모델을 가리켜도 진행 중인 전환을 버린다(모델 세대를 올리고 `switching`을 비운다). **state 3** 주소가 고른 전환의 주소를 그 선택(`choice`: 모델 세대·폴더·주소)에 두고, 다시 읽기가 그 전환을 넘겨받으면 그 주소를 적용한다. **state 4** 허락이 늦게 오면 그사이 폴더 세대가 바뀌었거나 `remembered`가 바뀌었거나 컨트롤러가 버려졌을 때 버린다. **state 5** `beginFolder`가 떠나는 세션의 기억(쓰지 않은 것 포함)을 넘기고, 같은 폴더(`keep`·`same`, 손잡이나 OPFS 이름이 같음)면 그 기억을 복사해 쓴다(다른 폴더와 예제는 전과 같다). **state 6** 열쇠로 찾는 상태(`display`, 기억의 `models`, 기억의 탭 표시)를 새 `state/own.ts`의 `own`·`withOwn`(자기 속성만, 계산된 키로 쓰기)으로 바꿨다(`store.ts`, `reveal.ts`, `controller.ts`). 형식의 ID 문법(`^[a-z0-9][a-z0-9_-]{0,62}$`)은 `__proto__`를 엔터티·영역 ID로 허락하지 않아, 영역 `constructor`와 엔터티 `constructor`, 모델 폴더 `constructor`·`__proto__`로 시험했다(모델 폴더 `constructor`는 전에 이름 `Object`로 보였다). **state 7** 처음 주소(`kept`)는 그것을 가져간 폴더 세대와 함께 두고 모델이 보일 때까지 남는다. 더 새 주소나 다른 폴더 선택만 그것을 대신한다. **fs 1** 감시가 붙은 뒤(관찰자 등록) 신호 하나, 훑기는 첫 훑기(기준)에서 신호 하나를 낸다. P-14의 되돌아온 길도 이 신호 하나다(훑기로 바뀌면 첫 훑기의 신호). 새 `WatchDeps.onReady`가 그 첫 신호 뒤에 한 번 불리고, 컨트롤러는 그때까지 바쁨으로 센다(`whenIdle`이 그 다시 읽기까지 기다려 E2E가 수를 미리 읽지 않는다). 시험 틀의 가짜 감시는 `onReady`를 곧바로 부르고 첫 신호는 내지 않는다. **view** 서브타입 다리에 내부 키 `key`를 더했다(관계와 구성원 다리는 공개 ID와 같고, 슈퍼타입 다리는 `<subtype>:\u0000super`. 길 찾기와 React 키에 쓴다. 공개 ID와 `data-testid`는 부록 E.6·F대로라 구성원 `super`이면 둘이 같다). **ui 1** 레이아웃 색의 머리 글자는 `#1c2433`이 4.5:1이면 그것, 아니면 흰색이고, 둘 다 못 미치는 가운데 밝기(예: `#808080`)에는 검정이다(검정과 흰색 가운데 하나는 늘 4.5:1 이상. 리드의 "어두운 글자나 흰색"에 셋째를 더한 것이라 보고한다). **ui 2** 속성 표의 범위 표시는 `attribute.scope ?? entity.scope`. **fs 2**(서비스 워커 캐시를 한 출처의 다른 경로 배포끼리 지우는 것)는 고치지 않았다(리드가 릴리스 R의 제한으로 적는다).
- (Codex 다시 보기 1, P2) "Do not wait for the watcher in whenIdle" 커밋. 리드의 판단대로 `whenIdle()`은 감시가 붙기(첫 신호)를 기다리지 않는다(FR-18·부록 I.1: 앞으로의 감시와 훑기는 한가함에서 뺀다). 컨트롤러의 `watchStarting`과 그것만 쓰던 `WatchDeps.onReady`를 지웠다. 감시가 붙은 뒤의 신호 하나(관찰자 등록, 첫 훑기)는 그대로이고, 그 신호가 모은 다시 읽기는 모이는 동안(`collector.pending()`)과 읽는 동안만 바쁨이다. 숨은 화면의 미뤄진 훑기와 실패한 첫 훑기의 다시 하기는 앞으로의 감시라 기다리지 않는다. 시험: `controller.test.ts`의 "FR-07: whenIdle waits until watching holds …"(끝없이 기다리기를 요구)를 지우고 진짜 훑기 감시(`watchFolder`, 관찰자 없음)와 가짜 프레임으로 "FR-18:" 셋(숨은 채 열기, 살아 있는 폴더에서 거듭 실패하는 첫 훑기, 모델 없는 폴더)을 더했다. 셋 모두 지금 일이 끝나면 한가하고(`reloads: 0`), 감시가 되면 다시 읽기가 온다(보이게 된 뒤 2: 보이게 됨 하나와 첫 훑기 하나, 나머지 둘은 1). E2E: `whenIdle`로 처음 다시 읽기를 보던 `watch.spec.ts`의 `openForChange`·`dropCopy`가 새 `support/poll.ts`의 `watchHeld`(FR-07의 한도 안에서 `reloads ≥ 1`을 기다린 뒤 `whenIdle`)를 부른다. 관문 10 한 번(2026-12-03): Vitest 247파일 7,463 통과 3 건너뜀(`pnpm test` 164초), PW e2e 72(231초), perf 1(128초. 중앙값 첫 화면 177 ms, 힙 24 MB, 바쁨/프레임 2.0~6.2 ms, 예산 안).

---

Last Updated: 2026-12-03
Status: 🔄 In Progress (단계 10/10 완료. 병합 전 R.1~R.4는 리드)
