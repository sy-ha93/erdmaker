# F10 `canvas-edit-entity` 분석 보고서

**분석일**: 2026-12-17
**대상**: 브랜치 `feature/canvas-edit-entity`
**스펙**: [docs/specs/canvas-edit-entity.md](../specs/canvas-edit-entity.md)(결정 1~25, FR-01~21, AC-01~24)와 [부록](../specs/canvas-edit-entity-appendix.md) A~J. 리뷰 3회차에 승인됐다.
**방법**: 분석가 셋이 따로 봤다. 하나는 영향 범위, 하나는 다시 쓸 패턴, 하나는 위험이다. 이 보고서는 셋을 맞대어 엇갈린 곳을 정하고, 아무도 보지 않은 곳은 리드가 원본을 읽어 채웠다. 파일은 고치지 않았다.

표기: **[읽기]**는 원본을 읽은 것, **[어림]**은 돌리지 않은 판단이다.

## 0. 요약

1. **스펙이 빠뜨린 기존 시험이 있다.** 구현 계획에 넣어야 한다. 표는 2장이다.
   - 코어: `undo-roundtrip.test.ts:41`, `schemas.test.ts:548·908`, `paths.test.ts:464-482·484-506`
   - 웹: `ui/contrast.test.ts:42-123`, `state/memory.test.ts`, `state/url.test.ts:205-215`, `state/reload.test.ts:100-116`, `debug.test.ts`, `RightPanel.test.tsx`
   - 부록 G.2의 `url.spec.ts` 범위는 79~101행이 아니라 70~120행이다.
2. **위험이 높은 넷**(4장).
   - R1: 세대를 올리는 곳이 스펙이 적은 두 곳 말고도 여덟 곳 더 있다.
   - R2: 다시 읽기 막기와 신호 모으기가 맞물려야 하고, 기록의 범위를 정해야 한다.
   - R11: 쓰기가 실패하면 빈 새 파일이 남는다.
   - P1: 초점 잃기(blur)로 커밋할 때는 권한 요청에 쓸 사용자 동작이 없어, 적은 글을 잃는다.
   - 넷 모두 계획의 첫 단계들에서 시험으로 막는다.
3. **스펙과 다르게 정하는 것이 셋 있다**(5장). 결정 기록에 적고 구현 단계의 문서 일(FR-21)에서 스펙에 반영한다.
   - 권한 요청이 실패하면 칸을 원래 값으로 되돌리지 않고 편집 중으로 남긴다.
   - 쓰기에 실패하면 새로 만든 빈 파일을 지운다.
   - F09 문구도 `~습니다` 꼴로 맞춘다.
4. **패턴은 대부분 있다.**
   - 코어: 처리 모듈의 꼴은 `subject-area.ts`, `set`·`unset`은 `update.ts`를 일반화, 새 경로는 `newDictionaryPath`를 복사한다.
   - 웹: 저장 줄은 `signals.ts`의 running·queued 꼴, 미루는 어댑터는 `testing/deferred-fs.ts`에 이미 있다. E2E가 OPFS를 읽는 도우미와 코어를 부르는 길도 있다.
   - 새로 만들 도우미는 E2E의 끌기와 CLI `validate` 부르기뿐이다.
5. **표시 설정의 상태 모양을 바꿔야 한다.** 지금은 탭마다 결정된 값을 통째로 들고 있어 배치보다 앞선다. 덮어쓰기만 담는 꼴(`Partial`)로 바꾸고, 보일 때 `{...layoutDisplay, ...override}`로 계산한다(패턴 2.1, 위험 R12. 두 분석이 같은 결론이다).
6. **스타일**: `styles.css`(894행)에는 변수가 넷뿐이고 16진 색을 바로 쓴다.
   - `:root`에 Design System의 토큰 이름을 그대로 두고, 값마다 한 번씩 기계적으로 바꾼다.
   - `contrast.test.ts`는 CSS의 `color: #hex`를 정규식으로 읽으므로 `var()`를 풀어 주도록 함께 고친다.
7. **설계 권고**: `none`.
   - 스펙의 결정 25개와 부록 I(저장·다시 읽기·전환의 차례, 단위 시험 W1~W13)가 이미 설계 수준이다.
   - 가장 큰 설계 위험인 R1은 "세대를 올리는 길을 함수 하나로 모은다"로 정해 계획에 넘긴다(4장).
8. **레이어**: core, web. 단계는 레이어별로 나뉘어 한 단계에 한 레이어다.
9. **분량**: 원본 약 3,000~4,200줄, 시험·E2E 약 3,000~4,000줄, 새 시험 약 200~300개[어림]. 스펙의 5~5.5일과 맞는다.

## 1. 영향 범위

### 1.1 core (`packages/core/src`)

| 파일 | 바뀌는 것 | FR |
| --- | --- | --- |
| `command/types.ts` | 명령 인터페이스 둘, `SubCommand` 합(:425-459) | FR-01 |
| `command/schemas.ts` | 스키마 둘(부록 A.1·A.2), `set()`·`unset()` 도우미(:375, :386) | FR-01·03 |
| `command/registry.ts` | `HANDLERS`(:85-173)에 두 줄 | FR-01 |
| `command/handlers/layout.ts`(새) | 대상 찾기, 배치 만들기, `nodes`·`display`, 부록 A.3의 거부 | FR-01 |
| `command/find.ts` | `findLayout`(배치에는 `id`가 없다. `only()`와 같은 꼴로 `not-found`·`ambiguous-target`) | FR-01 |
| `command/working.ts` | 배치를 찾고 만드는 도우미. `newFile`(:1563)은 `.yaml`만 만든다 | FR-01·02 |
| `command/handlers/update.ts` | `applyUpdate`의 중첩 키 맵(`PHYSICAL_KEYS` :5-9)을 인자로 일반화해 `display.*`에도 쓴다 | FR-01 |
| `command/paths.ts` | `NewItemFolder`·`RESERVED_FOLDERS`(:8-17)에 `layouts`, `newLayoutPath`(`newDictionaryPath` :267-277을 복사) | FR-02 |
| `testing/commands.ts` | `SAMPLE_COMMANDS`(:1033)에 두 종류의 표본 | FR-03 |
| 새 시험 `command/layout.test.ts` | 부록 A의 거부, `width`·`height`·`color` 지키기, `_2`, 사전 폴더 거부, 연쇄, 실행 취소 왕복 | AC-05~07 |

- `src/generated/schemas.ts`와 형식 스키마는 바뀌지 않는다. `generate:schemas`가 필요 없다(결정 4).
- **MCP 원본은 바뀌지 않는다**(AC-24). 도구는 명령 종류를 나열하지 않는다(`schemas/tools.ts`, `tools/edit.ts:61`, `pending.ts`).
  - 다만 `model.ts:123`의 `listReservedFiles`가 `layouts/*`도 넘기게 된다.
  - `model.test.ts:502-524`는 기대값을 같은 함수로 만들어 통과할 것이다[어림]. 1단계 직후 `pnpm --filter @erdmaker/mcp test`로 확인한다.

### 1.2 web

| 층 | 파일 |
| --- | --- |
| `src/fs` | `permission.ts`(새: `writePermission`, `askWritePermission`. `open.ts:113-126`의 꼴), `handle-fs.ts`(5장 결정 2. 실패 시 새로 만든 빈 파일 지우기), `testing/fake-handle.ts`(권한을 `mode`별로. 지금은 :41-46·:316-325가 `mode`를 무시한다) |
| `src/state` | 새 파일 `edit.ts`(편집기, 명령 기록, 편집할 수 있는지), `save.ts`(`writeChanges`를 부르는 유일한 곳, 감싼 어댑터, 저장 줄, 충돌 확인), `disk-record.ts`(임시와 굳힌 디스크 글). 고칠 파일 `controller.ts`, `store.ts`, `memory.ts`, `tabs.ts`, `reveal.ts`, `notices.ts`, `testing/controller.ts`, `testing/deferred-fs.ts` |
| `src/view` | 새 파일 `new-entity.ts`(ID 제안, 새 상자 자리), `type-text.ts`(부록 C.3의 파서. 처음 글은 `types.ts:8-15`), `edit-commands.ts`(PK, 순서, 격자 고정, 지우기 수). 그리고 `view.ts:125-141`의 격자 계산을 `gridPlaces()`로 빼낸다(결정 6) |
| `src/ui` | 새 파일 `right/EntityForm`, `AttrForm`, `NewEntityForm`, `EditableCell`, `Toast`, `dialogs/{Delete,Conflict,Unsaved}`, `shortcuts.ts`. 고칠 파일 `Canvas.tsx`(:245 `nodesDraggable`, :253 점 격자, :267 미니맵), `nodes.tsx`, `TabBar`, `TopBar`(`Radios`를 세그먼트로, `SyncStatus`에 `data-state`), `AttrTable`(칸 6을 4로), `AttributesTab`, `RightPanel`, `Notices`, `App`·`Shell`, `theme.ts`, 디자인만 바뀌는 F09 구성요소 열다섯 |
| 그 밖 | `src/debug.ts`(`ErdDebug` :57-64, `summarize` :80), `src/boundary.test.ts`(FR-19), `src/styles.css`, `public/manifest.webmanifest:7-8` |
| `e2e` | 새 spec 여덟(부록 G.1), 도우미(끌기, CLI `validate`. OPFS 읽기는 `support/opfs.ts:65`, 코어 다시 실행은 `support/big.ts`의 길로), F09 spec 고치기(2장) |

### 1.3 공개 표면

- **`commandSchemas`**: 35종에서 37종이 된다. `batch` 안에 담는 하위 명령은 34종에서 36종이다. 코어의 새 공개 이름은 없다.
- **`listReservedFiles`**: 보는 폴더가 넷에서 다섯이 된다(`layouts/` 포함). MCP 동작도 이만큼 바뀐다.
- **`window.__erd`**: `execute`, `undo`, `redo`, `commands()`를 더한다. `state()`에 `edit`가 생기고 `notices`에 다섯 종류가 든다. `revision`은 편집마다 오른다.
- **`data-testid`**: 부록 D를 더한다. `entity-area-link-<id>`는 멤버인 영역에만 남는다. 지우는 것은 없다.
- **IndexedDB `display` 기억**: 없앤다(결정 18, F09 AC-28의 뜻이 바뀐다).
- **CLAUDE.md "지금 상태"**: 7행(F09까지), 18행(`web`. "코어는 고치지 않았다" 등), 23행(`window.__erd`), 26행(명령 35종)과 명령 절의 시험 수·시간·성능 표.
- **다른 문서**: `docs/format-v0.md:100` 이하, `docs/specs/core-commands.md:25·151`, `core-relationships.md:29`, `mcp-server.md:143`(34종을 36종으로), `web-viewer.md`, `stage1-backlog.md`. 결정 기록 `docs/decisions/canvas-edit-entity.md`는 새로 만든다.

## 2. 고칠 기존 시험(스펙 FR-03·부록 G.2를 보완)

| 시험 | 고칠 것 | 스펙에 있나 |
| --- | --- | --- |
| `cli/src/core-entry.test.ts:73` | 35를 37로 | 있음 |
| `core/src/command/handlers.test.ts:67,70` | 35를 37로 | 있음 |
| `core/src/command/undo-roundtrip.test.ts:41` | 35를 37로 | **없음** |
| `core/src/command/schemas.test.ts` | `APPENDIX_A`(:21-338), `formatPosition`(:343-382)의 `layout` 갈래, `TRANSCRIBED`(:439)에 `display`, `nodes`는 따로 견주는 갈래(:649·:681의 꼴), `seen`(:787-830), 시험 이름의 35(:20, :548, :908) | 대부분 있음. :548·:908은 **없음** |
| `core/src/command/paths.test.ts:431-460` | `layouts/main.json`, `list` 5회 | 있음 |
| `core/src/command/paths.test.ts:464-482`, `:484-506` | `billing/layouts` 호출, `layouts/z.yaml` 결과 | **없음** |
| `web/src/ui/contrast.test.ts:42-123` | `var()`를 풀어 견주기, 옛 색 단언(:109-123), `oklch` 토큰과 `theme.ts` 근사값 짝 | **없음** |
| `web/src/state/memory.test.ts:51-95, :140-162, :225-262` | `display` 기억 없음, 있어도 무시 | **없음** |
| `web/src/state/url.test.ts:205-215` | IndexedDB `display.catalog.names`를 덮어쓰기로 | **없음** |
| `web/src/state/reload.test.ts:100-116` | `setNames`가 명령이 되어 `layouts/sales.json`을 쓴다 | **없음** |
| `web/src/debug.test.ts:27-36, :45-60` | 키 넷, `state()`의 `edit` | **없음** |
| `web/src/ui/RightPanel.test.tsx:55-130` | 머리 글, 열 머리(`물리명`·`NULL`·`정의`) | **없음** |
| `web/src/ui/TopBar.test.tsx:151-175`, `Notices.test.tsx`, `testids.test.tsx`, `canvas/nodes.test.tsx` | `data-state`·새 버튼, 새 종류, 새 ID, 상자 꼴 | 일부 |
| `e2e/url.spec.ts:70-120` | AC-28 (1)~(3). 부록 G.2의 79~101은 좁다 | 범위가 틀림 |
| `e2e/search.spec.ts:137-183`(그리고 :185의 (5) 확인), `e2e/canvas.spec.ts:209`, `e2e/a11y.spec.ts:21-45·50-64·84-85` | 부록 G.2대로 | 있음 |
| `e2e/canvas.spec.ts`의 점 격자와 끌기 | 지금은 단언이 없다. 새로 쓴다 | 표현을 고침 |
| `e2e/broken.spec.ts:76-88`, `ui/Notices.test.tsx`, `Screens.test.tsx`, `Shell.test.tsx` | 5장 결정 3의 문구 | **새로 생김** |
| 다시 확인 | `controller.test.ts:593·708`, `races.test.ts`, `generation.test.ts`(세대가 오르는 때가 바뀜), `phase-editor.test.ts:83-86`(링크 없는 예제에서 배치 표본) | — |

## 3. 다시 쓸 패턴

- **코어 처리 모듈**
  - 꼴은 `handlers/subject-area.ts:55-65`를 따른다.
  - 거부 문구는 `handlers/dictionary.ts:17-25`를 따른다. 고칠 수 없는 대상은 복사하기 **전에** 거부한다(`dictionary.ts:107-113`).
  - "바뀐 것 없음"은 `dictionary.ts:221-249`를 따른다.
  - 쓰이는 경로인지 판정은 `working.ts:1246-1257`과 같다. 항목 추가는 `working.append('layouts', …)`(:1568)다.
  - 반복문에는 `// work-ok:` 표시를 단다(`source-guard.test.ts:49-57`이 검사한다).
- **코어 시험**
  - `testing/editing.ts`, `testing/recording-fs.ts`를 쓴다.
  - 왕복은 `undo-roundtrip.test.ts:70`, 경로 충돌은 `dictionary-ids.test.ts:213-246`의 꼴이다.
- **저장 줄**: `signals.ts:36-72`의 running·queued 구조를 그대로 쓴다.
- **`whenIdle`**: `busy()`(:1416-1423)에 저장 줄과 기다리는 전환을 더한다.
- **권한 요청**
  - 사용자 동작 안에서 `await` 없이 먼저 부르는 꼴은 `openFolder` :1056, `reopenLost` :1132에 있다.
  - "한 번만 청하기"는 `store.reopenRemembered`(:233-260)의 `reopening` 꼴을 복사한다.
- **알림 띠**: `notices.ts:5-20`에 다섯을 더한다. 같은 띠를 하나만 두는 것은 `showNotice`(:43-52)가 이미 한다.
- **감싼 어댑터**: 감싸는 꼴은 `testing/deferred-fs.ts:18-67`, 거부를 가르는 꼴은 `packages/mcp/src/changeset/save.ts:31-48`이다.
  - `handle-fs.ts`는 감싸기만 하고 고치지 않는다. 다만 5장 결정 2의 정리 하나는 예외다.
- **미루는 어댑터**: `testing/deferred-fs.ts`(`hold`, `release`, `failNext`, `createSnapshottingFileSystem`)가 W4~W13을 덮는다.
- **이름과 ID**: 이름은 `view/names.ts`, 키 표시는 `panel.ts:14`, ID 꼴은 `state/url.ts:23`을 쓴다.
  - `_n` 붙이기는 코어의 `ids.ts:249-255`가 비공개라 웹에 같은 꼴로 옮겨 적는다.
- **배치 찾기가 두 곳에 겹쳐 있다**: `boxes.ts:33-43`과 `tabs.ts:16-20`. 이번에 하나로 합친다.
- **구성요소 시험**: `testing/app.tsx`, 그리고 `RightPanel.test.tsx:1-35`의 꼴을 따른다.
  - 세그먼트는 `TopBar.tsx:36-70`의 `Radios`를 겉모양만 바꾼다.
- **e2e 도우미**: `support/opfs.ts:65`, `example.ts:8·22`, `idle.ts`, `poll.ts:23`(3초·8초 한도), `canvas.ts:36·44`가 있다.
- **시험 이름**: 웹은 "AC-22 …", "W5: …"처럼 앞에 번호를 쓴다.
- **`data-testid`**: 케밥 꼴로 쓴다. 확인 시험은 `ui/testids.test.tsx`에 모은다.
- **코어 문구**: 영어 소문자로 시작한다. 저장 거부는 `Cannot save: `로 시작한다.

### 3.1 스타일을 바꾸는 길

1. `:root`에 CLAUDE.md Design System의 토큰 이름을 그대로 둔다: `--primary`, `--foreground`, `--muted-foreground`, `--muted`, `--panel`, `--hover`, `--border`, `--destructive`, `--warning`, `--success`, `--selected`, `--focus-ring`. 바탕별 글자 `#57534e`와 뱃지 글자 셋도 토큰으로 둔다. 옛 `--color-*`는 지운다.
2. 값마다 한 번씩 치환한다.
   - `#5a6577`(26곳) → `--muted-foreground`. 다만 `--muted`·`--panel` 바탕 위는 `#57534e`이고, 이것만 손으로 고른다.
   - `#dde3ec`·`#c9d2df` → `--border`
   - `#3868e9`·`#2f5bd6` → `--primary`
   - `#e9effd` → `--selected`
   - `#fff6e0`·`#e3c06a`·`#6b4500` → 주의 뱃지 토큰
   - `#f6f8fb` → `--panel`
   - `#1c2433` → `--foreground`
   - `rgba(56,104,233,.3)` → `--focus-ring`
3. 크기를 바꾼다.
   - 글자 13px은 14/20, 22px은 28/36으로 간다.
   - 18px(1곳)은 Design System에 없어 20/28(구역 제목)로 올린다.
   - 상자 안의 10·11·12px은 그대로 둔다.
   - `min-height: 36px` 7곳은 40으로, 세그먼트 안은 32로 간다.
4. 상자의 테두리는 `styles.css:683-684`의 `outline: 2px`·`outline-offset: -2px`를 `1px`·`-1px`로 바꾼다. 안쪽에 그리므로 `view()`의 크기가 그대로다(결정 23).
5. `theme.ts`의 `colors`는 같은 토큰 이름의 근사 16진값으로 맞춘다. `contrast.test.ts`가 `:root`의 변수를 맵으로 읽어 `var()`를 푼다.
   - 부록 J의 "원본에 16진 색이 남는 곳은 `:root`, `theme.ts`, 매니페스트뿐"이라는 검사를 이 파일에 둔다.
   - React Flow와 미니맵의 기본 색은 이 검사에서 뺀다(위험 R14).

## 4. 위험과 완화

| # | 등급 | 위험 | 완화(계획에 넣는다) |
| --- | --- | --- | --- |
| R1 | 높음 | **세대를 올리거나 새 폴더를 시작하는 길이 열 곳이다.** 스펙은 `selectModel`(:1155)과 `beginFolder`(:816) 둘만 적었다. 나머지: `onHashChange`(:533), `applyReload`(:1269·1304·1312), `openFolder`·`openDropped`·`openOpfsFolder`·`reopenLost`(:1059·1083·1124·1135·1146), `start`(:1370·1389), 시작 화면의 "다시 열기"(`onFolderGranted` :400-407, `store.ts:256`), `openExample`(:1093. 그 뒤 `copyExample`가 OPFS 폴더를 통째로 지운다, `open.ts:313`). 또 `switching`을 세대를 올린 **뒤에** 정하므로(:1157), 기다리는 동안 계속 편집하면 저장 줄이 비지 않는다 | 떠나기 전의 일(저장 줄 기다리기, `dialog-unsaved`)을 함수 하나(`beforeLeave()`)로 모은다. 기다리기 **전에** 편집을 막는 표시를 세우고, 기다림을 `track()`으로 감싸 `whenIdle`이 본다. 열 곳마다 W10 계열 단위 시험을 둔다. 사용자 동작 안에서 핸들을 먼저 받는 순서(FR-06)는 그대로 지킨다 |
| R2 | 높음 | `createSignalCollector`(`signals.ts:60-72`)는 `reload()`가 바로 끝나면 일이 끝났다고 본다. 모델이 바뀌어 버린 다시 읽기는 `dropped()`(:1248-1256)가 신호를 다시 낸다. 이것과 저장 때문에 버린 다시 읽기를 섞으면 끝없이 돈다. 같은지 가리는 일은 `readKey`의 `JSON.stringify`(:225, :788, :1335)가 하는데, 이것을 디스크 글 기록으로 바꿔야 한다. `findModels`(:1205)는 다른 모델의 `model.yaml`도 읽고, `writeChanges`도 단계 5에서 스스로 다시 읽는다(`write-changes.ts:199-212`) | "쓰기 뒤 다시 읽기" 표시는 컨트롤러가 따로 든다. 버리는 이유 둘(모델이 바뀜, 쓰기가 남음)을 갈래로 나누고 W12로 시험한다. 기록에는 지금 모델 폴더 안의 경로와 그 모델의 사전만 넣는다. `writeChanges` 안의 읽기는 기록에 넣지 않는다 |
| R11 | 높음 | `handle-fs.ts:84-98`은 `getFileHandle({create:true})`로 빈 파일을 먼저 만든다. 그 뒤 `createWritable`, `write`, `close`가 실패하면 빈 새 파일이 남는다. 그러면 쓴 것이 0개로 세어져 `save-failed`가 되고, "다시 시도"는 단계 4의 "already exists"로 끝없이 거부된다(`write-changes.ts:195`) | 5장 결정 2를 따른다. W7에 "만든 뒤 실패" 변형을 더한다 |
| P1 | 높음 | 창을 바꾸거나 칸이 사라져 생기는 초점 잃기에는 사용자 동작이 없다. 그러면 `requestPermission`이 거부되고, FR-05대로 칸이 원래 값으로 돌아가 **적은 글이 사라진다** | 5장 결정 1을 따른다 |
| R4 | 중간 | `copyData('layouts')`(`working.ts:118-123`)는 `nodes`만 얕게 복사한다. 노드 객체와 `display`를 그 자리에서 고치면 저장한 모델 `S`와 실행 취소 스냅숏이 오염된다 | 노드와 `display`는 언제나 새 객체로 바꾼다. 입력 모델을 deep-freeze 하는 시험을 둔다 |
| R6 | 중간 | MCP의 예약 경로가 바뀐다(1.1). AC-24로 MCP 원본을 고칠 수 없다 | 1단계 끝에 MCP 시험을 돌린다 |
| R8 | 중간 | 편집 하나마다 `buildView`와 363개 노드(`Canvas.tsx:107-123`)를 다시 만든다. AC-14의 250 ms에 `execute`(Node에서 34~56 ms)가 더해진다 | 2단계 끝에 7장 4번을 미리 잰다. 넘으면 바뀐 엔터티의 노드만 다시 만든다 |
| R9 | 중간 | 끌기가 들어가면 `pointermove`마다 노드 배열을 다시 만든다. AC-13은 끌기를 재지 않는다 | perf 시험에 끌기 프레임 측정을 하나 더한다(예산은 이동과 같은 15 ms/프레임. 기록만 하고 관문은 아니다) |
| R10 | 중간 | 제가 쓴 것으로 생긴 감시 기록 때문에, 계속 편집하면 2.3초짜리 다시 읽기가 매번 버려진다 | perf에 그동안의 긴 작업 수를 적는다. 경로 글로 먼저 거르는 것은 F12로 넘긴다 |
| R12 | 중간 | `store.ts:169-183`의 `setDisplay`와 `controller.ts:303-307`의 `keepView`가 결정된 값을 들고 있어 배치보다 앞선다 | 요약 5의 덮어쓰기 꼴. `memory.ts:69`의 검증기는 그 키를 계속 받아들인다(엄격하게 바꾸면 기억 전체가 버려진다) |
| R13 | 중간 | 단축키: `TopBar.tsx:22-37`에 이미 전역 `keydown`과 `typing()`이 있다. Canvas는 `deleteKeyCode={null}`(:250)이다 | 같은 판정을 다시 쓴다. 끌기 결과는 `commands()`와 OPFS 바이트로만 단언한다 |
| R14 | 중간 | 디자인을 맞추면 깨지는 시험이 있다(2장). "옛 색이 없음" 훑기는 React Flow 기본 색을 잡을 수 있다 | 제외 목록을 처음부터 정한다 |
| 2-a·2-e | 중간 | 끌어놓은 핸들을 `readwrite`로 올릴 수 있는지, 한 사용자 동작으로 권한 요청을 두 번 할 수 있는지 | 사람 확인 H2·H3. 단위 시험은 가짜 핸들로 두 갈래를 본다 |
| R5·R7, 2-b·2-d | 낮음 | 실행 취소가 새 배치 파일을 지운다(확인함), 대소문자, OPFS 권한, 폴더를 잃은 뒤의 권한 | 스펙대로. OPFS는 Playwright 탐침 한 줄로 본다 |

## 5. 분석이 정한 것(스펙과 다른 것은 결정 기록과 FR-21의 문서 일로 스펙에 반영)

1. **권한 요청이 실패해도 글을 잃지 않는다**(P1. FR-05의 "칸은 원래 값"을 바꾼다).
   - 커밋하려다 권한 요청이 실패하거나 거부되면 칸은 편집 중(`data-editing`)으로 남는다. 적은 글을 그대로 두고 `permission` 띠를 낸다.
   - Escape를 누르면 그때 원래 값으로 돌아간다.
2. **쓰기가 실패하면 새로 만든 빈 파일을 지운다**(R11).
   - `createHandleFileSystem`의 `writeText`는 그 호출이 파일을 새로 만들었다면, 실패할 때 그 파일을 지우고 오류를 다시 던진다. 지우기가 실패해도 원래 오류를 던진다.
   - 파일 계층 안의 일이라 경계(`src/fs/`)를 지킨다.
   - 그래도 파일이 남을 수 있으니, 감싼 어댑터는 실패한 경로를 한 번 다시 읽는다. 기록과 다르면 `save-partial`로 올린다.
3. **문구를 `~습니다` 꼴 하나로 맞춘다.**
   - 디자인을 맞추며 모든 화면을 만지므로, F09의 `~다` 꼴 문구 둘("폴더에 접근할 수 없다", "모델을 읽지 못했다")도 바꾼다.
   - 고칠 시험: `Notices.test.tsx`, `Screens.test.tsx`, `Shell.test.tsx`, `e2e/broken.spec.ts:76-88`.
4. **떠나기 전의 일은 `beforeLeave()` 하나로 모은다**(R1). 세대를 올리는 열 곳이 모두 이것을 거친다. 스펙 FR-06의 차례(핸들을 먼저 받고, 기다리고, 그다음 세대를 올린다)를 그대로 따른다.
5. **배치 찾기를 하나로 합친다**(`boxes.ts` `layoutOf`, `tabs.ts`).
6. **격자 계산을 `gridPlaces()`로 빼낸다**(`view.ts:125-141`). `buildView`와 격자 고정이 같은 값을 쓴다.

## 6. 단계(계획에 넘기는 차례)

1. **코어**: types, schemas, paths, find·working, `handlers/layout.ts`, registry, 표본과 37 단언, 새 시험. 끝에 `pnpm build`를 하고 MCP와 CLI 시험을 돌린다.
2. **편집 세션**: `fs/permission.ts`와 가짜 핸들, `handle-fs`의 정리(5장 결정 2), disk-record, `save.ts`, `edit.ts`, controller와 store(`beforeLeave`, 다시 읽기, 표시 덮어쓰기, 기억에서 `display` 빼기), notices, `debug.ts`, boundary. 시험은 W1~W13과 2장의 state 시험이다. 끝에 R8을 미리 잰다.
3. **오른쪽 패널**: view의 순수 함수(`type-text`, `edit-commands`, `new-entity`), `EditableCell`, `AttrTable`, 폼, `NewEntityForm`, 지우기 대화상자.
4. **캔버스와 상단 바**: 끌기와 격자 고정, `add-entity`, 표시 설정 명령, 단축키와 `undo`·`redo`, `sync-status`, 토스트, 충돌·저장하지 않은 편집 대화상자.
5. **디자인 시스템**: 토큰, `theme.ts`, `styles.css`, F09 구성요소, 매니페스트, `contrast.test`, 문구(5장 결정 3).
6. **E2E·성능·문서**: 도우미, 새 spec 여덟, F09 spec 고치기, `test:e2e:perf`(끌기 측정 포함), 사람 확인 H, CLAUDE.md와 문서(1.3), 결정 기록.

## 7. 설계와 레이어

- `design_recommendation`: **none**. 스펙과 이 보고서의 5장이 아키텍처(저장 줄, 디스크 기록, 세대)와 화면(부록 D·E·J, CLAUDE.md Design System)을 정했다.
- `layers`: **["core", "web"]**. 1단계가 core, 2~6단계가 web이다. 한 단계 안에 두 레이어가 함께 들지 않는다.
