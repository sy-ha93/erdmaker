# F10 `canvas-edit-entity` 구현 계획

**작성일** 2026-12-17 · **브랜치** `feature/canvas-edit-entity` · **상태** 계획 (1·2회차 리뷰 반영)  
**스펙** [본문](../specs/canvas-edit-entity.md)(결정 1~25, FR-01~FR-21, AC-01~AC-24), [부록](../specs/canvas-edit-entity-appendix.md) A~J  
**분석 보고서** [canvas-edit-entity.md](../analysis/canvas-edit-entity.md) · **화면 기준** [CLAUDE.md Design System](../../CLAUDE.md#design-system)  
**범위** 스펙의 전체 범위를 분석 6장의 여섯 단계로 만든다. 스펙과 다른 동작은 아래 2장의 분석 5장 결정을 따른다. 스펙과 결정 기록에 옮기는 일은 단계 6에 있다.

## 1. 요구사항 요약

| 요구사항 | 내용                                                                                      | 결정                 |
| -------- | ----------------------------------------------------------------------------------------- | -------------------- |
| FR-01    | 배치 명령 둘. 대상은 주제영역 또는 전체이며 실행·검증·실행 취소는 코어의 기존 흐름을 탄다 | 1, 2, 4              |
| FR-02    | `layouts/<영역 id>.json`과 `layouts/_model.json`, 예약 경로와 접미사                      | 3                    |
| FR-03    | 명령 37종, 하위 명령 36종, 형식 스키마와 맞춤, 기존 단언 갱신                             | 4, 5                 |
| FR-04    | 모델마다 편집기 하나, 문제·선택·리비전·명령 기록 갱신                                     | 9, 12, 20, 24, 25    |
| FR-05    | 첫 편집의 쓰기 권한, 거부 뒤 입력 보존, 쓰기 권한 재요청                                  | 17, 25, 분석 5.1     |
| FR-06    | 한 번에 한 쓰기, 자동 저장, 실패 복구, 저장 뒤 전환                                       | 13, 16, 분석 5.2·5.4 |
| FR-07    | 디스크 글 기록, 자기 쓰기와 밖의 변경, 쓰기 전 충돌 확인                                  | 13~16                |
| FR-08    | 실행 취소·다시 실행 버튼과 단축키, 입력 중인 칸의 취소                                    | 9, 12, 19            |
| FR-09    | 새 엔터티 폼, ID 제안, 캔버스 가운데에 배치, 생성과 배치 명령을 묶음으로                  | 6, 7                 |
| FR-10    | 모델에서 지우기, 주제영역 넣고 빼기, 연쇄의 영향 표시                                     | 21                   |
| FR-11    | 상자 끌기, 격자 고정, 놓은 뒤 선 다시 그리기                                              | 6, 22                |
| FR-12    | 배치의 이름·표시 수준과 탭별 덮어쓰기, 예전 기억 호환                                     | 4, 18, 분석 5.5      |
| FR-13    | 속성 표의 네 열과 키보드 편집, 논리 타입 파서, 이주 속성 제한                             | 8~11                 |
| FR-14    | 엔터티·속성 폼, 필드별 명령, AK·IE와 관계는 읽기 전용                                     | 8~10, 24             |
| FR-15    | 속성 추가·삭제·순서, 연속 입력과 키보드 조작                                              | 9, 10                |
| FR-16    | 저장 표시, 알림 띠 다섯, 토스트, 대화상자와 초점                                          | 19, 21, 24, 25       |
| FR-17    | F09와 F10 화면을 Design System에 맞추고 엔터티 상자 기하와 F09 성능 예산 유지             | 23, 분석 5.3         |
| FR-18    | `window.__erd`에 편집 동작과 명령 기록을 더하고 `whenIdle()` 확장                         | 20                   |
| FR-19    | 화면의 파일 API와 코어 편집·쓰기 진입점을 경계 시험으로 지킴                              | 5, 12, 13            |
| FR-20    | 코어·웹 단위, 구성요소, Playwright, 성능, 브라우저와 사람 확인                            | 1~25                 |
| FR-21    | 공개 문서와 결정 기록 갱신                                                                | 1~25, 분석 5장       |

수용 기준은 5장의 표에서 닫는다. 백로그 B1은 AC-01(만들기와 속성 셋, CLI 검증), B2는 AC-02(배치 파일만 바뀜), B3는 AC-03·04·19(명령 기록의 같은 결과와 경계)다. AC-05~07은 코어, AC-08~12·15·20·22~23은 편집과 화면, AC-16~18은 저장·감시·권한, AC-13·14·21은 성능과 디자인, AC-24는 전체 관문이다.

## 2. 분석 보고서 반영과 설계

분석 2장의 기존 시험을 바뀌는 단계에 둔다. 분석 3장의 패턴을 쓰고 4장의 위험은 각 단계와 6장에서 본다. 분석 7장의 설계 권고는 `none`이다. 단계 1의 제품 코드는 core, 단계 2~6의 제품 코드는 web이다. CLI는 단계 1에서 공개 진입점 시험만 고친다. MCP에는 코어의 예약 경로와 변경안의 명령 목록을 통해 새 동작이 들어간다.

### 재사용할 코드

| 대상             | 위치                                                                                                                                                                            | 쓰는 곳                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 명령 처리와 찾기 | `packages/core/src/command/handlers/subject-area.ts:55`, `command/find.ts:22`, `command/handlers/dictionary.ts:17,107,221`                                                      | 처리 모듈, 유일한 대상 찾기, 복사 전 거부, 바뀐 것 없는 결과  |
| 중첩 값·경로     | `packages/core/src/command/handlers/update.ts:5,21`, `command/paths.ts:267,365`, `command/working.ts:118,1246,1563,1568`                                                        | `display.*`, 예약 경로, 배치 목록과 복사                      |
| 코어 시험        | `packages/core/src/testing/editing.ts`, `testing/recording-fs.ts`, `command/undo-roundtrip.test.ts:70`, `command/dictionary-ids.test.ts:213`, `command/source-guard.test.ts:49` | 경로 충돌, 바이트 왕복, 반복문 표시                           |
| 권한·전환        | `packages/web/src/fs/open.ts:113`, `state/store.ts:233`, `state/controller.ts:1056,1132,1416`                                                                                   | 사용자 동작 안에서 요청, 중복 차단, `whenIdle`                |
| 저장 줄·알림     | `packages/web/src/state/signals.ts:36`, `state/notices.ts:5,43`, `testing/deferred-fs.ts:18`, `packages/mcp/src/changeset/save.ts:31`                                           | running·queued, 알림 중복 방지, 미루는 어댑터, 저장 거부의 꼴 |
| 배치와 격자      | `packages/web/src/view/boxes.ts:33,104`, `state/tabs.ts:13`, `view/view.ts:125`                                                                                                 | 공통 배치 찾기, 상자 높이, `gridPlaces()`                     |
| 폼의 값          | `packages/web/src/view/names.ts`, `view/panel.ts:14`, `view/types.ts:8`, `state/url.ts:23`, `packages/core/src/command/ids.ts:249`                                              | 이름과 키 표시, 타입 표기, ID 검사, 접미사와 길이             |
| 구성요소         | `packages/web/src/testing/app.tsx`, `ui/RightPanel.test.tsx:1`, `ui/TopBar.tsx:22,36`                                                                                           | 화면 시험, 입력 중 판정, 라디오 역할과 세그먼트               |
| E2E              | `packages/web/e2e/support/opfs.ts:65`, `support/big.ts:13`, `support/example.ts:8,22`, `support/idle.ts`, `support/poll.ts:23`, `support/canvas.ts:36,44`                       | OPFS 바이트, Node의 코어 호출, 여는 길과 기다림               |

같은 칸의 둘째 경로부터는 첫 경로의 `packages/<패키지>/src/` 또는 `packages/web/e2e/`를 기준으로 한다. 코어의 비공개 ID 도우미는 웹에서 가져오지 않는다. 공개 `slugify`를 부르고 접미사 규칙만 웹에서 쓴다.

### 분석 5장의 결정

| 분석 | 계획에서 따르는 것                                                                                                                                                         | 스펙에서 맞출 자리                                      | 작업             |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------- |
| 5.1  | 권한 요청이 실패하거나 거부되면 칸은 `data-editing`인 채 입력을 보존한다. `permission` 띠를 내고 Escape에서 원래 값으로 돌아간다                                           | FR-05, AC-18, 부록 I.2 W11b와 H1의 칸 기대              | 2.08, 3.04, 6.21 |
| 5.2  | `writeText`가 새로 만든 빈 파일은 쓰기 실패 시 정리한다. 정리 실패에도 처음 오류를 던진다. 감싼 어댑터는 실패 경로를 한 번 다시 읽고 기록과 다르면 `save-partial`로 올린다 | FR-06의 성공 횟수만으로 가르던 실패, AC-17, 부록 I.2 W7 | 2.02, 2.06, 6.21 |
| 5.3  | F09의 두 문구도 “폴더에 접근할 수 없습니다”, “모델을 읽지 못했습니다”로 맞춘다                                                                                             | FR-16·17, 부록 E와 관련 F09 화면·시험                   | 5.06, 6.21       |
| 5.4  | 모든 세대 전환 경로를 `beforeLeave()`로 모은다. 사용자 동작 안에서 핸들을 얻고, 편집을 막은 뒤 저장 줄을 기다리고, 그 뒤에 세대를 올린다                                   | FR-06의 두 진입점 설명, 부록 I.1                        | 2.15~2.18, 6.21  |
| 5.5  | 배치 찾기를 `view/boxes.ts`의 `layoutOf`로 합친다                                                                                                                          | FR-12 값의 출처                                         | 2.19, 6.21       |
| 5.6  | `gridPlaces()`를 뽑아 `buildView`와 격자 고정이 같은 좌표를 쓴다                                                                                                           | 결정 6, FR-09·11의 격자 고정                            | 4.01, 6.21       |

1~3은 스펙의 동작과 시험 기대를 바꾼다. 4~6은 분석이 정한 내부 구현이다.

### 제약

- React 19, zustand 5, React Flow 13, Vite 8, Vitest(happy-dom 포함), Playwright Chromium을 쓴다. 코드 나누기와 의존성 추가는 없다. 서비스 워커의 등록·캐시·버전·파일 목록 규칙은 F09 그대로다. 매니페스트는 FR-17의 두 색만 바꾼다.
- 브라우저의 파일 API는 앱의 `packages/web/src/fs/` 안에 둔다. 파일은 어댑터를 거친다. 코어는 브라우저와 Node 양쪽에서 돌고 웹은 공개 이름만 가져온다. 모델 변경은 `edit.ts`에서 `createEditor`의 `execute`·`undo`·`redo`로, 저장은 `save.ts`에서 `writeChanges`로 한다. `src/boundary.test.ts`가 기존 파일 API·코어 가져오기·Git 경계와 새 진입점을 지킨다.
- 원본은 모델 파일이다. 앱은 Git을 읽는 용도로만 쓴다. PWA는 사용자가 연 폴더를 쓰고 로그인·서버·DB가 없다. ID는 생성 뒤 그대로다. 논리·물리는 한 객체에 두고 `scope`를 따른다. 프로젝트·모델·주제영역의 경계는 그대로다.
- `format/`, `packages/core/src/generated/`, `packages/mcp/src`는 AC-24의 보호 경로다. `generate:schemas`는 필요 없다. CLI 명령과 MCP 도구 목록은 그대로다. 공개 예제와 합성 모델만 쓴다. 시험은 예제의 OPFS 복사나 임시 폴더에서 쓴다.
- 화면의 수치와 토큰은 CLAUDE.md Design System을 따른다. 부록 D의 ID와 E의 문구는 분석 5장 결정을 반영한다. 웹 시험 이름에 F10의 AC·W 번호를 붙인다. F09의 동명 AC는 F09로 구분한다.

## 3. 영향 분석 (Dry-Run)

**전체 위험도 High.** 쓰기와 다시 읽기 또는 전환이 겹치면 파일과 메모리 모델이 어긋날 수 있다. 단계별로 변경·실패·복구를 함께 확인한다.

| 단계 | 만드는 파일                                                                                                                                                   | 고치는 파일                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 지우는 파일 | 위험   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------ |
| 1    | `packages/core/src/command/{handlers/layout.ts,layout.test.ts}`                                                                                               | 코어의 `src/command/{types,schemas,paths,find,working,handlers/update,registry}.ts`, `src/testing/commands.ts`, `src/command/{handlers,undo-roundtrip,schemas,paths,phase-editor}.test.ts`(마지막은 재확인 뒤 필요 시), `packages/cli/src/core-entry.test.ts`                                                                                                                                                                                                                                                                                                 | 없음        | Medium |
| 2    | `src/fs/permission{,.test}.ts`, `src/state/{edit,save,disk-record,edit-session.test}.ts`                                                                      | `src/fs/{handle-fs.ts,handle-fs.test.ts,testing/fake-handle.ts}`, `src/state/{controller,store,memory,tabs,reveal,notices}.ts`, `src/state/{controller,races,generation,memory,url,reload,reveal,notices}.test.ts`, `src/testing/{controller,deferred-fs}.ts`, `src/testing/app.tsx`, `src/{debug.ts,debug.test.ts,boundary.test.ts}`, `src/ui/TopBar.test.tsx`의 표시 상태 단언, `e2e/{url,search,models,perf}.spec.ts`, `e2e/perf/inputs.ts`                                                                                                                | 없음        | High   |
| 3    | `src/view/{new-entity,type-text,edit-commands}{,.test}.ts`, `src/ui/right/{EntityForm,AttrForm,NewEntityForm,EditableCell}.tsx`, `src/ui/dialogs/Delete.tsx`  | `src/ui/right/{AttrTable,AttributesTab,RightPanel,IssuesTab}.tsx`, `src/ui/{RightPanel,IssuesTab,testids}.test.tsx`, `src/styles.css`, `e2e/{canvas,a11y}.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                            | 없음        | High   |
| 4    | `src/ui/{Toast.tsx,shortcuts.ts,dialogs/Conflict.tsx,dialogs/Unsaved.tsx,EditFeedback.test.tsx}`                                                              | `src/view/{view.ts,grid.test.ts,edit-commands.ts,edit-commands.test.ts}`, `src/ui/canvas/{Canvas.tsx,nodes.tsx,nodes.test.tsx}`, `src/ui/{TabBar,TopBar,Notices,App,Shell}.tsx`, `src/ui/{TabBar,TopBar,Notices,testids}.test.tsx`, `src/styles.css`, `e2e/{canvas,a11y}.spec.ts`                                                                                                                                                                                                                                                                             | 없음        | High   |
| 5    | 없음                                                                                                                                                          | `src/styles.css`, `src/ui/{theme.ts,contrast.test.ts,TopBar.tsx,Notices.tsx,LeftPanel.tsx,Tree.tsx,EntityList.tsx,SearchBox.tsx,SchemaFilter.tsx,TabBar.tsx}`, `src/ui/canvas/{Canvas,nodes,Legend,ZoomButtons}.tsx`, `src/ui/canvas/nodes.test.tsx`, `src/ui/right/`의 표·폼·탭, `src/ui/{StartScreen,UnsupportedScreen,DropOverlay}.tsx`, `src/ui/screens/*.tsx`, 단계 3·4에서 만든 대화상자와 토스트, `src/ui/{Notices,Screens,Shell,TopBar}.test.tsx`, `public/manifest.webmanifest`, `index.html`의 브라우저 테마 색, `e2e/{canvas,a11y,broken}.spec.ts` | 없음        | Medium |
| 6    | `e2e/{edit-entity,edit-attr,move,display,undo,external,same-result,design}.spec.ts`, `e2e/support/{drag,validate}.ts`, `docs/decisions/canvas-edit-entity.md` | `e2e/support/{opfs,big}.ts`, `e2e/perf.spec.ts`, `e2e/perf/inputs.ts`, `CLAUDE.md`, `docs/{format-v0,stage1-backlog}.md`, `docs/specs/{core-commands,core-relationships,mcp-server,web-viewer,web-viewer-appendix,canvas-edit-entity,canvas-edit-entity-appendix}.md`                                                                                                                                                                                                                                                                                         | 없음        | Medium |

단계 2~6에서 접두 없는 파일 경로는 `packages/web/` 기준이다. `docs/`와 `CLAUDE.md`는 저장소 루트 기준이다. 기존 웹 E2E의 바뀐 기대는 동작을 바꾸는 단계 2~5에서 함께 고친다. 각 단계에서 `watch`·`reopen`·`drop`·`models`·`example`·`structure`를 포함한 기존 E2E 전체를 돌린다. 이 표는 구현 때의 영향이고 이 계획을 작성하는 동안에는 계획 파일 하나만 쓴다.

### 파괴적 작업

저장소 파일 삭제와 DB 마이그레이션은 없다. 제품의 데이터 삭제·덮어쓰기는 다음과 같다.

| 단계 | 동작                                                                                             | 범위와 확인                                                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 새 배치 생성을 실행 취소한 뒤 저장, 주제영역 삭제의 연쇄                                         | 코어 시험의 메모리 사본에서 배치 파일 제거 확인                                                                                          |
| 2    | 실패한 새 파일 정리, 충돌에서 내 편집으로 덮어쓰기, 일부 저장 뒤 다시 읽기, 전환에서 편집 버리기 | 새로 만든 파일만 정리한다. 덮어쓰기와 버리기는 선택을 받은 뒤 한다. 예제 다시 열기의 기존 OPFS 재복사는 `beforeLeave()`를 통과한 뒤 한다 |
| 3·4  | 엔터티 삭제의 연쇄, 주제영역 멤버 제거, 속성 삭제                                                | 엔터티는 대화상자에서 확인한다. 속성 삭제는 기존 코어의 연쇄와 실행 취소를 쓴다                                                          |
| 6    | 파일 변경과 삭제의 실제 확인                                                                     | 비영속 Chromium의 OPFS와 공개 예제의 임시 사본에서만 한다                                                                                |

## 4. 구현 순서

| 단계 | 내용             | 선행 |
| ---- | ---------------- | ---- |
| 1    | 코어             | —    |
| 2    | 편집 세션        | 1    |
| 3    | 오른쪽 패널      | 2    |
| 4    | 캔버스와 상단 바 | 3    |
| 5    | 디자인 시스템    | 4    |
| 6    | E2E·성능·문서    | 5    |

단위 시험의 기대를 먼저 쓰고 해당 기능이 없어 실패하는 것을 본 뒤 구현한다. 단계 관문은 구현과 기존 단언 갱신 뒤에 빌드부터 돈다. 단계 6의 새 E2E는 부록 G.2 순서로 시나리오와 바이트 기대를 먼저 적고 정상 빌드에서 확인한다. 단계 4까지 화면이 만들어지므로 단계 6에서만 쓴 E2E가 첫 실행에 통과할 수 있다. 각 단계의 경로와 관문 결과는 7장에 남긴다.

### 단계 1. 코어

목표는 기존 명령 호출과 배치 직렬화 경로에서 새 명령 둘을 실행하고, 저장·실행 취소에서 파일까지 일치시키는 것이다. 아래 1.01~1.03의 시험을 먼저 쓴다.

- [x] **1.01** `packages/core/src/command/layout.test.ts`에 부록 A·B의 거부 순서와 성공을 쓴다. 빈 노드, 잘못된 좌표와 display, 없는·겹친 영역, 겹친 배치, 잘못된 nodes·display, R09, 사전 폴더, 메타데이터 보존, unset 뒤 set·빈 display·바뀐 것 없음, 영역·전체 생성과 충돌 접미사를 본다. 입력 모델을 깊이 얼리고 이전 스냅숏과 비교한다. (FR-01·02·20, AC-05·06)
- [x] **1.02** 같은 `layout.test.ts`에 `entity.create`와 배치의 묶음(`ids`의 `null`), 엔터티 삭제·영역에서 빼기·영역 삭제의 연쇄, 저장 뒤 실행 취소·다시 실행의 파일 목록과 바이트 왕복을 쓴다. (FR-01·20, AC-05~07)
- [x] **1.03** `packages/core/src/command/{paths,schemas}.test.ts`의 기존 단언을 갱신한다. paths 431~460행의 `layouts/main.json`과 list 5회, 464~506행의 `billing/layouts`와 `layouts/z.yaml`을 본다. schemas의 `APPENDIX_A`, `formatPosition`, `TRANSCRIBED`, `seen`에 배치를 더하고 display 전체와 nodes의 ID·x·y를 형식과 견준다. 20·548·908행의 35종 표기도 37종으로 고친다. (FR-02·03·20, AC-06·07)
- [x] **1.04** `packages/core/src/command/{types,schemas}.ts`에 부록 A의 타입과 스키마를 더한다. 하위 명령 합과 batch 스키마에 두 종류를 넣고, 기존 `set()`·`unset()`의 기본 동작을 지킨다. (FR-01·03, AC-06)
- [x] **1.05** `packages/core/src/command/paths.ts`에 `layouts`와 `newLayoutPath`를 더한다. .json, `_model`, 예약·현재·처음 파일의 NFKC/소문자 비교, 단조 증가 접미사, 사전 폴더 거부와 코드 단위 순의 다섯 폴더를 본다. (FR-02, AC-05·07)
- [x] **1.06** `packages/core/src/command/{find,working}.ts`에 영역 또는 전체의 배치 찾기와 추가를 넣는다. `handlers/update.ts`의 기존 `applyUpdate`가 중첩 키 맵을 인자로 받아 `display.*`에도 쓰이게 한다. (FR-01·02, AC-05·06)
- [x] **1.07** `packages/core/src/command/handlers/layout.ts`에서 노드·display를 새 객체로 바꾸고 바뀐 것 없는 결과를 낸다. 부록 A.3 순으로 거부하고, 끝의 검증과 연쇄는 기존 코어에 맡긴다. 필요한 반복문에 `// work-ok:`를 달고 `registry.ts`에 등록한다. (FR-01, AC-05~07)
- [x] **1.08** `packages/core/src/testing/commands.ts`의 표본을 더하고 `packages/core/src/command/{handlers,undo-roundtrip}.test.ts`(67·70행, 41행)와 `packages/cli/src/core-entry.test.ts`(73행)의 수를 37로 바꾼다. `packages/core/src/command/phase-editor.test.ts` 83~86행의 링크를 뺀 표본에서 두 명령이 실행되는지 확인하고 표본 조건이 요구할 때만 고친다. (FR-03·20, AC-06·24)
- [x] **1.09** `packages/mcp/src/model.test.ts` 502~524행의 예약 경로 동작을 MCP 관문으로 확인한다. `packages/mcp/src`의 기존·새 파일을 5장의 보호 경로 명령으로 확인한다. (FR-03, AC-24)

**관문**

```bash
pnpm build
pnpm test
pnpm lint
pnpm validate:format
```

| 위험  | 등급   | 확인과 대응                                                   |
| ----- | ------ | ------------------------------------------------------------- |
| R4    | Medium | 노드·display를 새 객체로 만든다. 얼린 입력과 undo 왕복을 본다 |
| R6    | Medium | MCP의 예약 경로만 달라진다. MCP 시험과 보호 경로를 본다       |
| R5·R7 | Low    | 새 배치 삭제와 대소문자 충돌을 코어 시험에서 확인한다         |

### 단계 2. 편집 세션

목표는 쓰기 권한, 편집기 수명, 저장 줄, 디스크 기록, 전환과 디버그를 화면과 독립적으로 확인하는 것이다. W1~W13과 가지는 각 구현보다 먼저 쓴다. `src/`는 `packages/web/src/`다.

- [x] **2.01** `src/fs/permission.test.ts`와 `src/fs/testing/fake-handle.ts`로 read/readwrite를 가르고 prompt·denied·OPFS 분기를 만든다. `src/fs/permission.ts`가 중립 함수 `writePermission`·`askWritePermission`을 내보내게 한다. (FR-05·19, AC-18·23)
- [x] **2.02** `src/fs/handle-fs.test.ts`로 새 파일의 createWritable·write·close 실패, 정리 실패, 기존 파일 보존을 먼저 확인한다. `handle-fs.ts`에서 이번 호출이 만든 파일을 실패 시 정리하고 최초 오류를 유지한다. (FR-06, AC-17, W7 변형)
- [x] **2.03** `src/state/edit-session.test.ts`에 W4(쓰기 A 정지 중 B·C → 두 번만, 직렬)와 W7·W7b·W8(첫째 실패·재시도, undo로 실패 전 상태 복구, 둘째 실패 → 강제 읽기·`partial-save`)를 쓴다. `src/testing/{controller,deferred-fs}.ts`에 정지·실패·가짜 감시를 연결한다. (FR-06·20, AC-17)
- [x] **2.04** 같은 시험에 W5·W6(손댄 파일 변경 → 쓰기 0회 → 밖의 것 받기·덮어쓰기), W13(충돌 확인과 버린 읽기는 기록을 굳히지 않음)과 다른 파일만 바뀐 경우를 쓴다. (FR-07·20, AC-17)
- [x] **2.05** `src/state/disk-record.ts`에서 처음 읽기·다시 읽기·충돌 확인마다 임시 기록을 둔다. 현재 모델 폴더와 그 모델이 쓰는 사전만 기록하며, 다른 모델의 탐색과 `writeChanges` 내부 읽기는 제외한다. 처음 읽기·적용한 읽기와 성공한 쓰기에서만 글·없음을 굳힌다. (FR-07, AC-16·17, W1~W3·W9·W13)
- [x] **2.06** `src/state/save.ts`에 `S`와 `M`의 객체 비교, 쓰기 하나와 합쳐진 다음 쓰기 하나, 경로 순 충돌 확인과 두 결정, 재시도를 넣는다. `writeChanges`만 부르고 성공한 경로를 기록한다. 실패 경로는 한 번 다시 읽어, 바뀐 글이 있거나 이미 성공한 쓰기·삭제가 있으면 `save-partial`과 강제 다시 읽기로 간다. 첫 실패의 `pending`과 undo로 같아질 때의 띠·상태 복구를 확인한다. (FR-06·07·19, AC-17, W4~W8·W13)
- [x] **2.07** `src/state/edit-session.test.ts`에 W11·W11b를 쓴다. 두 편집의 청하기 한 번, 첫 편집만 통과, 거부·닫힘·`NotAllowedError` 뒤 다시 조회하고 재요청을 본다. 권한을 잃은 쓰기는 `prompt`가 되고 재시도 클릭 안에서 청하는 경우를 더한다. (FR-05·06, AC-18)
- [x] **2.08** `src/state/edit.ts`에서 권한을 첫 await 전에 청하고 대기 중 편집을 막는다. 편집할 수 없는 때와 `denied`를 가르고 권한 거부를 `not-writable`로 돌려준다. 입력 보존은 3.04에서 이 결과를 사용한다. `controller.ts`에서 연 폴더의 권한을 조회하고 끌어놓기 분기와 OPFS를 연결한다. (FR-04·05, AC-18·23, W11·W11b)
- [x] **2.09** `src/state/edit.ts`와 `controller.ts`에서 처음 읽기·전환·밖의 변경에 편집기를 만든다. `listReservedFiles` 실패 시 예약 목록 없이 만들고 첫 표시 전에 준비한다. 성공은 모델·리비전·문제·선택·저장을 갱신하고 같은 객체 성공은 기록만 한다. 읽기 문제, 위치 없는 검증 문제, P02 순을 유지한다. `edit-session.test.ts`에서 이력 100칸, 같은 값, 사라진 선택과 결정 25의 차단을 확인한다. (FR-04·08·18, AC-01·19·23)
- [x] **2.10** `src/state/store.ts`에 마지막 거부 토스트 하나를 두고 `edit.ts`가 코어 거부에 부록 E.4의 문구를 넣는다. 새 거부는 앞의 토스트와 타이머를 바꾸고, 6초가 지나거나 닫으면 비운다. `edit-session.test.ts`에서 문구와 가짜 시계로 교체·만료·닫기를 시험한다. 권한 거부·편집 불가·`nothing-to-undo`에는 토스트를 내지 않는지 본다. (FR-04·08·16·20, AC-10·22)
- [x] **2.11** `src/state/edit-session.test.ts`에 W1·W2·W3·W9를 쓴다. 자기 쓰기와 주석 정규화에는 이력·리비전 유지, 밖의 변경에는 탭·선택을 보존하며 reset, 읽기 중 저장에는 그 결과를 버리고 다시 읽기 한 번을 단언한다. (FR-07·20, AC-16·17)
- [x] **2.12** `src/state/edit-session.test.ts`에 W12를 쓴다. 실패한 상태에서 모으기 구간을 넘어 신호 열 번을 보내도 다시 읽기·재예약이 없고 `whenIdle()`이 풀리며, undo로 `M === S`면 미룬 읽기 하나가 도는지 본다. (FR-06·07·18, AC-17·19)
- [x] **2.13** `src/state/{disk-record,controller}.ts`에서 다시 읽은 디스크 글·누락 경로·항목 경로 집합을 견줘 밖의 변경을 판정한다. 비교는 임시 기록으로 하고, 충돌 확인과 버린 읽기에서 굳힌 기록이 그대로인지 W13으로 본다. (FR-07, AC-16·17, W1~W3·W9·W13)
- [x] **2.14** `src/state/controller.ts`에서 다시 읽기 판정을 적용한다. 자기 쓰기는 모델과 편집기를 유지하고 모델 목록·위치 있는 문제만 갱신한다. 밖의 변경과 강제 읽기는 편집기를 갈고, 비울 이력이 있을 때의 `external-change`와 `reloads`·성능 표시 순서를 확인한다. 세대로 버린 읽기와 저장으로 버린 읽기를 가르고, 저장으로 미룬 읽기는 쓸 것이 없어질 때 신호 하나로 잇는다. (FR-04·06·07·18, AC-16·17·19, W1~W3·W5·W8·W9·W12·W13)
- [x] **2.15** `src/state/{edit-session,controller,races,generation}.test.ts`에서 모델·주소 전환의 W10·W10b를 먼저 쓴다. `selectModel`, `onHashChange`, `applyReload`의 세 갈래에서 저장 전 세대 유지, 저장 뒤 전환, 실패 때 취소·버리기, 마지막 요청 우선과 `whenIdle()`을 본다. (FR-06·18·20, AC-17·19·23)
- [x] **2.16** `src/state/{controller,store}.ts`에 `beforeLeave()`를 만들고 `selectModel`, `onHashChange`, `applyReload`의 세 갈래에 적용한다. 기다리기 전에 편집을 막고 `track()`으로 저장 줄을 기다린 뒤 세대를 올린다. `busy()`는 저장 줄과 전환을 보다가 대화상자에서 사용자 선택을 기다릴 때 풀린다. (FR-06·18, AC-17·19·23, W10·W10b·W12)
- [x] **2.17** `src/state/{edit-session,controller,races,generation}.test.ts`에서 W10·W10b·W10c의 폴더 변형을 먼저 쓴다. `openFolder`, `openDropped`, `openOpfsFolder`, `reopenLost`, `start`, 시작 화면의 다시 열기·예제 열기를 확인한다. 핸들을 사용자 동작 안에서 먼저 얻는 순서와 `beginFolder` 전의 대기, 취소 시 얻은 핸들을 열거나 기억하지 않는지, 예제 재복사가 시작되지 않는지 본다. (FR-05·06·18·20, AC-17·19·23)
- [x] **2.18** `src/state/{controller,store}.ts`에서 2.17의 여는 길을 `beforeLeave()`에 잇는다. `reopenRemembered`·`onFolderGranted`와 `openExample`까지 포함한다. 핸들 획득 뒤 `beginFolder` 전에 기다리고 마지막 요청만 이어 간다. 예제 OPFS 재복사는 떠나기로 한 뒤에 시작한다. (FR-05·06·18, AC-17·19·23, W10·W10b·W10c)
- [x] **2.19** `src/state/{store,controller,memory,tabs,reveal}.ts`에서 `layoutOf`를 같이 쓰고 탭에는 `Partial` 덮어쓰기만 둔다. 기본→배치→덮어쓰기 순으로 계산하고 `both`는 논리명으로 본다. 기억 버전 1의 옛 display 키는 허용하고 무시한다. `memory.test.ts` 51~95·140~162·225~262행, `url.test.ts` 205~215행, `reveal.test.ts`, `controller.test.ts` 593·708행과 `src/ui/TopBar.test.tsx`의 display 단언을 이 단계에서 맞춘다. 특수 ID와 모델·폴더 전환도 본다. (FR-12·20, AC-15)
- [x] **2.20** `src/state/{store,controller}.ts`에서 쓰기 가능하고 granted일 때만 이름·수준을 `layout.update`로 내고 바꾼 축만 덮어쓰기에서 뺀다. 그 밖은 보기만 바꾸며 권한을 청하지 않는다. `reload.test.ts` 100~116행의 `setNames`를 `layouts/sales.json` 쓰기와 뒤 읽기로 갱신한다. `src/ui/TopBar.test.tsx`의 토글은 저장과 표시를 기다려 확인한다. 같은 선택과 드러내기에서 파일·기록이 그대로인지 본다. (FR-12·20, AC-15·16)
- [x] **2.21** `e2e/{url,search}.spec.ts`의 F09 AC-28을 이 단계에서 고친다. url 70~120행 (1)~(3)에서 드러내기의 덮어쓰기는 새로고침 때 사라지고 세그먼트로 저장한 이름은 배치에서 읽는지 본다. search 137~183행 (1)~(4)의 새로고침 뒤 기대는 배치 글로 바꾼다. (3)·(4)는 OPFS 파일 값으로 확인하고, 185행의 (5)도 다시 돌린다. (FR-12·20·21, AC-15)
- [x] **2.22** `e2e/models.spec.ts` 6~54행의 F09 AC-02를 다시 확인한다. 제목과 주석에서 탭과 열린 탭은 IndexedDB에서, 이름·표시 수준은 배치 파일에서 돌아온다고 적는다. 모델을 바꾸기 전에 OPFS의 `a/layouts/sales.json`에서 표시 값이 저장됐는지 보고 모델별 기억 단언을 유지한다. (FR-06·12·20, AC-15)
- [x] **2.23** `src/state/notices.ts`와 `notices.test.ts`에 새 알림 다섯의 중복·수명과 이유 한 줄을 넣는다. 저장 재시도와 충돌·전환의 선택 동작은 저장 줄과 컨트롤러에 연결한다. 상태를 그리는 구성요소는 4.06~4.07에서 잇는다. (FR-05~07·16, AC-16~18·22)
- [x] **2.24** `src/debug.ts`와 `debug.test.ts`(27~36·45~60행)에 새 키 넷, `state().edit`, 버전 1과 기존 여섯 메서드, `whenIdle()`을 확인한다. `edit.ts`의 기록에 origin·seq·reset 이유·거부를 넣고, 1,000줄 상한·폴더를 바꿀 때 초기화·얼린 사본·복제할 수 없는 입력의 `null`과 코어 거부를 시험한다. (FR-04·18, AC-03·19)
- [x] **2.25** `src/boundary.test.ts`에서 `createEditor`와 `writeChanges`의 제품 코드 위치를 검사한다. `src/ui/`에 쓰기 호출이 있는 소스 조각에 검사기가 실패하는 시험과 기존 파일 API·Git·코어 경계를 같이 돌린다. `src/testing/app.tsx`의 기본 픽스처는 공개 예제와 가짜 권한으로 연다. (FR-19·20, AC-04·24)
- [x] **2.26** `e2e/perf.spec.ts`에 제목에 `AC-14`가 있는 363 테이블 시험을 만들고, `e2e/perf/inputs.ts`에서 `__erd.execute`로 속성 정의를 바꾸는 호출부터 뒤 두 프레임까지 잰다. 새 컨텍스트에서 세 번 실행하고 각 값, 중앙값, 측정 구간의 50 ms 초과 긴 작업 수를 출력한다. 쓰기와 그 뒤의 다시 읽기는 측정 구간 밖으로 빼고, 스펙 7.4의 편집기 준비와 예약 경로 비용은 별도로 확인한다. 예비 측정용 `ERDMAKER_AC14_RECORD_ONLY=1`에서는 예산 초과를 기록만 한다. 기본 실행은 예산을 검사한다. 이 환경 변수와 분기는 6.15에서 지운다. 예비 값이 한도를 넘으면 4.08에서 바뀐 노드만 다시 만드는 조정을 검토한다. (FR-04·06·20, AC-14, R8)

**관문** 2.21·2.22에서 `url`·`search`·`models`의 기대를 맞춘 뒤 기존 E2E 전부를 돌린다. 마지막 명령은 AC-14 예비 값을 기록한다. 250 ms와 긴 작업 수는 단계 6에서 판정한다.

```bash
pnpm build
pnpm test --project unit --project web-dom packages/web
pnpm lint
pnpm test:e2e
ERDMAKER_AC14_RECORD_ONLY=1 pnpm test:e2e:perf --grep "AC-14"
```

| 위험            | 등급   | 확인과 되돌리기                                                                                                                                 |
| --------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| R1              | High   | 2.15~2.18의 모델·주소와 폴더 경로에서 이전 세대의 결과를 확인한다. 실패하면 전환 연결을 되돌리고 쓰기 기능을 함께 내려 읽기 전용으로 재검증한다 |
| R2              | High   | W3·W12·W13으로 신호와 기록을 본다. 실패하면 저장·다시 읽기 연결을 함께 되돌려 F09의 읽기·세대 동작을 복구한다                                   |
| R11             | High   | W7 변형으로 빈 파일과 일부 쓰기를 본다. 실패하면 저장 진입을 닫고 정리·재시도 변경을 함께 되돌린다. 남은 파일은 시험 사본에서 기록과 대조한다   |
| P1              | High   | W11b로 권한 상태와 재요청을 본다. 입력을 잃는 경로가 확인되면 그 UI 진입을 열기 전에 권한 연결을 되돌린다                                       |
| R8·R12          | Medium | 편집 지연을 미리 재고 이전 IndexedDB를 읽는 시험을 둔다                                                                                         |
| 2-a·2-b·2-d·2-e | Medium | 가짜 핸들로 분기를 고정하고 실제 활성화·OPFS는 6.06·6.17에서 확인한다                                                                           |

### 단계 3. 오른쪽 패널

목표는 오른쪽 패널의 칸과 폼을 편집 세션에 연결하고, 지우기와 주제영역 변경을 실제 명령으로 내는 것이다. `src/`는 `packages/web/src/`다.

- [x] **3.01** `src/view/type-text.test.ts`에서 부록 C.3의 도메인 이름·ID 우선, 열한 base, 인자 수·안전한 정수·0인 scale·빈 값·잘못된 타입을 먼저 본다. `type-text.ts`에서 논리 표기를 읽고 `view/types.ts`의 기존 표기를 편집 초기값에 쓴다. (FR-13·14·20, AC-08)
- [x] **3.02** `src/view/edit-commands.test.ts`에 부록 C.2의 PK 생성·수정·마지막 키 삭제, NOT NULL 묶음, 속성 순서의 before, 탭별 삭제 선택과 연쇄 수를 쓴다. `edit-commands.ts`에서 모델을 읽어 JSON 명령만 만든다. (FR-10·13·15, AC-09·11·22)
- [x] **3.03** `src/view/new-entity.test.ts`에 `gogaek`, `customer_2`, 63자, 빈 ID 제안과 ID 패턴, 중심 좌표·반올림·24px 겹침 회피와 50회 한도를 쓴다. `new-entity.ts`의 순수 함수는 화면 좌표 변환과 격자 목록을 인자로 받는다. 실제 좌표 연결은 4.03에서 한다. (FR-09·20, AC-20)
- [x] **3.04** `src/ui/RightPanel.test.tsx`에 Enter·blur 한 번 커밋, Ctrl+Enter, 같은 값, Escape, 빈 논리명, 밖의 변경이 와도 남는 입력, 권한 거부·닫힘·사용자 동작 없는 blur 뒤 보존을 쓴다. `right/EditableCell.tsx`에서 결정 9와 분석 5.1을 구현한다. 떨어진 초점에서 재요청할 때 같은 글이 남고, Escape는 모델의 값으로 돌아가야 한다. (FR-04·05·13·14, AC-08·12·18·23, W11b)
- [x] **3.05** `src/ui/right/{AttrTable,AttributesTab}.tsx`에서 키·이름·타입·NOT NULL과 순서 버튼을 연결한다. 이름 두 줄, 물리명 공란과 ID 자리 표시, 타입 datalist, 이주된 속성의 잠금과 title을 적용한다. `RightPanel.test.tsx` 55~130행의 옛 머리·물리명·정의·NULL 기대를 바꾸고 Tab·Enter·Space와 칸 아래 오류를 시험한다. (FR-13, AC-08·09·22·23)
- [x] **3.06** `src/ui/right/{EntityForm,AttrForm,AttributesTab}.tsx`에서 필드별 set·unset, 즉시 커밋 선택, 읽기 필드와 이주 출처를 보인다. 모든 주제영역을 트리 순서로 보이고 멤버인 영역의 이름만 링크로 둔다. 정의 저장, R08 거부 시 2.10의 토스트 상태와 모델 보존, 체크 상자와 격자 멤버십을 `RightPanel.test.tsx`에서 본다. (FR-10·14, AC-10·22)
- [x] **3.07** `src/ui/right/{AttrTable,AttrForm}.tsx`에 속성 추가·삭제·위아래 동작을 잇는다. 표 끝의 `attr-add` 줄은 `<tfoot>`에 둔다. `e2e/url.spec.ts` 41~42행의 `tbody tr` 일곱 줄 단언을 그대로 통과시킨다. 빈 입력, 연속 추가와 초점, 코어 거부 시 입력·오류 유지, R04 거부 시 2.10의 토스트 상태, 첫·끝 줄 버튼, 입력 안의 Delete와 줄의 Delete·Alt+화살표를 `RightPanel.test.tsx`에서 본다. (FR-15, AC-01·09)
- [x] **3.08** `src/ui/right/{NewEntityForm,RightPanel}.tsx`에 새 폼, ID 제안·오류, 취소·선택 시 닫기와 기존 선택 복귀를 넣는다. 폼은 생성 명령을 만드는 함수를 인자로 받고 결과를 편집 세션에 넘긴다. `RightPanel.test.tsx`는 이미 있는 ID의 `entity.create`를 돌려주는 가짜 생성 함수로 코어의 `id-taken`, ID 아래 문구, 폼 보존과 비활성 상태를 본다. 실제 격자와 가운데 좌표가 든 묶음 함수는 4.03에서 연결한다. (FR-09, AC-20·22·23)
- [x] **3.09** `src/ui/dialogs/Delete.tsx`에서 부록 E.3의 세 경우, 연쇄 수와 취소, 초점 가두기와 복귀를 적용한다. 엔터티 폼으로 열고 코어 명령은 확인 버튼 뒤에만 낸다. `RightPanel.test.tsx`와 `testids.test.tsx`에 영역에서 빼기·모델 삭제·바깥 상자·전체 탭을 넣는다. (FR-10·16, AC-11·22)
- [x] **3.10** `src/ui/right/IssuesTab.tsx`와 `src/ui/IssuesTab.test.tsx`에서 편집 직후의 위치 없는 문제를 파일과 경로로 그린다. `src/ui/testids.test.tsx`에 부록 D의 폼·칸·추가·멤버 링크·지우기 ID와 `data-editing`·`aria-disabled`를 넣고 F09 ID가 남는지 확인한다. (FR-04·16·17·20, AC-08·22·23)
- [x] **3.11** `e2e/canvas.spec.ts` 209행에서 바깥 상자 선택 뒤 `entity-form`의 `entity-field-name` 값이 `카테고리`인지 본다. `entity-header`가 보이는 기존 단언도 유지한다. (FR-14·20·21, AC-22)
- [x] **3.12** `e2e/a11y.spec.ts` 50~64행의 정의 열 단언을 키·이름·타입·NOT NULL과 순서 버튼으로 바꾼다. `src/styles.css`에서 표와 새 입력·버튼에 필요한 배치와 포커스를 붙이고, 오른쪽 패널 320px에서 가로로 넘치지 않는지 본다. (FR-13·17·20·21, AC-21·22)

**관문** 3.11·3.12의 두 기대를 맞추고 전체 E2E를 돌린다.

```bash
pnpm build
pnpm test --project unit --project web-dom packages/web
pnpm lint
pnpm test:e2e
```

| 위험           | 등급   | 확인과 되돌리기                                                                                                 |
| -------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| P1             | High   | 구성요소에서 권한 거부 뒤 초안이 남는지 확인한다. 실패하면 관련 편집 진입을 닫고 이전의 읽기 표·폼으로 되돌린다 |
| R13            | Medium | 글을 지우는 키와 엔터티·속성을 지우는 키를 초점별로 시험한다                                                    |
| R4의 연쇄 영향 | Medium | 삭제는 코어에 맡기고 공개 사본에서 파일·관계 수와 undo를 확인한다                                               |

### 단계 4. 캔버스와 상단 바

목표는 끌기·새 상자의 자리·표시 설정·실행 취소를 연결하고 파일 저장과 충돌 상태를 화면에서 조작할 수 있게 하는 것이다.

- [x] **4.01** `src/view/{grid.test.ts,edit-commands.test.ts}`에서 배치가 없는 탭의 격자 고정과 필터·이름 전환에 불변인 좌표를 먼저 본다. `view.ts`에서 `gridPlaces()`를 뽑아 `buildView`와 `edit-commands.ts`가 공유한다. (FR-09·11, AC-02·20)
- [x] **4.02** `src/ui/canvas/{Canvas,nodes}.tsx`에서 편집 가능한 실제 엔터티만 끈다. 임시 좌표와 `data-dragging`, 선택, 놓을 때 반올림, 같은 자리, 권한 거부 시 복귀를 넣는다. 놓는 이벤트 안에서 권한을 청하고 `layout.placeNodes`와 격자 고정을 한 번 내며 승인 뒤 선을 다시 그린다. `nodes.test.tsx`에 상자와 끌기 상태 단언을 맞춘다. (FR-05·11·20, AC-02·18·22·23)
- [x] **4.03** `src/ui/{TabBar,Shell}.tsx`와 `src/ui/canvas/Canvas.tsx`에서 `add-entity`를 빈 탭 덮개 밖에 두고 속성 탭의 폼을 연다. 화면 가운데를 흐름 좌표로 바꿔 3.03의 자리 함수에 넘긴다. `edit-commands.ts`에서 `entity.create`와 4.01의 격자 포함 `layout.placeNodes`를 batch로 만드는 함수를 3.08의 폼에 넘긴다. 성공 뒤 필터를 풀어 드러내고 `attr-add`에 초점을 둔다. `TabBar.test.tsx`와 `testids.test.tsx`에서 버튼·비활성 상태·폼 연결을 먼저 확인한다. (FR-09·16, AC-01·20·22·23)
- [x] **4.04** `src/ui/shortcuts.ts`를 만들고 `src/ui/App.tsx`에서 연결한다. 기존 검색과 입력 판정을 공유해 Ctrl/Cmd+Z·Shift+Z·Y, 캔버스 초점의 Delete·Backspace, 대화상자에서의 무효화를 잇는다. 캔버스의 React Flow 삭제 키는 꺼 둔다. (FR-08·10, AC-11·12)
- [x] **4.05** `src/ui/TopBar.test.tsx` 151~175행과 버튼 단언에 부록 E.1의 순서·data-state, 켜짐과 꺼짐, 편집 중 mousedown의 기본 동작 차단을 쓴다. `TopBar.tsx`에 undo·redo·저장 표시를 붙이고 2.20의 표시 설정 액션을 사용한다. 입력 중에는 버튼으로 해당 입력만 취소한다. (FR-06·08·12·16, AC-12·15·22·23)
- [x] **4.06** `src/ui/Notices.test.tsx`에서 다섯 띠의 문구·액션·닫기를 먼저 시험한다. `Notices.tsx`에 폴더 열기와 사용자 동작 안에서의 재시도를 붙인다. `Toast.tsx`는 2.10의 토스트가 있을 때만 그 안에 `role="status"`를 붙여 그린다. 닫기 버튼은 저장소의 닫기 동작을 부른다. 토스트가 없거나 만료·닫기로 없어지면 토스트 영역도 사라져 `e2e/a11y.spec.ts` 107~112행의 빈 알림 영역 한 개 단언을 유지한다. (FR-05~07·16, AC-10·16~18·22)
- [x] **4.07** `src/ui/EditFeedback.test.tsx`에 부록 E.3의 충돌 두 선택, 경로 셋과 나머지 수, 전환의 버리기·취소, 모달의 초점·Escape와 토스트가 나타나고 사라질 때의 상태 영역을 시험한다. `dialogs/{Conflict,Unsaved}.tsx`를 만들고 `App.tsx`·`Shell.tsx`에서 편집 세션의 상태와 동작에 잇는다. `testids.test.tsx`에 대화상자·알림·토스트 ID를 더한다. (FR-06·07·16·20, AC-17·22·23)
- [x] **4.08** `src/ui/canvas/Canvas.tsx`에서 끄는 동안 임시 노드 자리만 반영되는지 확인한다. 2.26에서 예산을 넘었으면 바뀐 엔터티의 노드 재계산만으로 줄일 수 있는지 본다. `nodes.test.tsx`와 기존 캔버스 순수 시험으로 상자 크기, 선택과 관계선의 보기를 유지하는지 확인한다. (FR-11·17·20, AC-02·13·14)
- [x] **4.09** `e2e/canvas.spec.ts`에 끌 수 있는 엔터티와 고정된 바깥 상자, 빈 탭의 추가 버튼, 검증 탭에서 속성 탭의 새 폼이 열리는 시험을 넣는다. (FR-09·11·16·20·21, AC-02·22)
- [x] **4.10** `src/styles.css`에서 새 상단 바의 undo·redo를 32px 작은 버튼으로 놓고 새 대화상자 조작부를 기존 초점 스타일에 맞춘다. `e2e/a11y.spec.ts` 21~45행은 새 작은 버튼 높이 32px와 기존 버튼·탭의 기대를 구분한다. (FR-08·16·17·20, AC-12·21·22)

**관문** 4.09·4.10의 캔버스와 새 버튼 단언을 포함해 전체 E2E를 돌린다.

```bash
pnpm build
pnpm test --project unit --project web-dom packages/web
pnpm lint
pnpm test:e2e
```

| 위험                  | 등급   | 확인과 되돌리기                                                                                                                             |
| --------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| R1·R2의 대화상자 연결 | High   | 취소·덮어쓰기·버리기 액션을 상태 시험과 맞댄다. 잘못 연결되면 새 대화상자와 연결된 편집 진입을 함께 되돌려 사용자가 파일을 쓰기 전에 막는다 |
| R8·R9·R13             | Medium | 편집 지연, 임시 좌표, 입력 초점과 단축키를 본다. 끌기의 파일 결과는 6.09에서 확인한다                                                       |
| 2-a·2-e               | Medium | 놓는 이벤트가 권한을 바로 청하는지 확인한다. 실제 확인은 6.17에서 한다                                                                      |

### 단계 5. 디자인 시스템

목표는 F09와 새 화면을 CLAUDE.md Design System 값으로 맞추고 상자 기하와 접근성을 지키는 것이다.

- [x] **5.01** `src/ui/contrast.test.ts` 42~123행의 색 읽기를 `:root`와 `var()`를 푸는 방식으로 먼저 고친다. 부록 J의 근사값과 실제 사용 쌍, 4.5:1 이상, 옛 색의 잔류와 16진 색 위치를 확인한다. React Flow와 미니맵의 라이브러리 기본값은 제외하고 앱이 넘기는 색은 검사한다. 정적 색의 위치를 볼 때는 `index.html`의 테마 색 한 곳도 허용하고 매니페스트 값과 일치하는지 본다. (FR-17·20, AC-21)
- [x] **5.02** `src/styles.css`의 `:root`에 토큰과 선택 바탕·포커스 고리·배경별 보조 글자·뱃지 쌍을 두고 분석 3.1의 색을 값별로 치환한다. `src/ui/theme.ts`는 같은 값의 근사색, `textPairs`, 사용자 배치 색 위의 글자 판정을 맞춘다. Design System의 글꼴·줄 높이·굵기·간격·모서리·숫자 표기를 넣는다. (FR-17, AC-21)
- [x] **5.03** `src/ui/{TopBar,Notices,LeftPanel,Tree,EntityList,SearchBox,SchemaFilter,TabBar}.tsx`와 `styles.css`에서 세그먼트, 뱃지, 목록·탭 44px, 일반 버튼·입력 40px, 작은 버튼 32px, 탭 밑줄과 알림 띠를 맞춘다. `TopBar.test.tsx`로 라디오 역할과 클래스·상태를 유지하는지 본다. 창 너비 1,024px에서 상단 바를 다시 잰다: 4단계 리뷰 2회차 수정 뒤 모델 이름은 약 20px, 폴더 이름은 0px까지 줄고, 문제 버튼이 "오류 n · 경고 n"이면 약 40px 넓어져 넘칠 수 있다(e2e `fit.spec.ts`에 문제 있는 모델로 시험을 더한다). (FR-16·17, AC-21·22)
- [x] **5.04** `src/ui/canvas/{Canvas,nodes,Legend,ZoomButtons}.tsx`와 `styles.css`에 16px 점, 미니맵·범례 카드, 상자의 8px 모서리·안쪽 1px 선·3px 포커스 고리를 놓는다. `boxHeight`, 배치 너비와 낮은 배율의 표시를 유지한다. `src/ui/canvas/nodes.test.tsx` 101~117행의 머리 글자색을 `#0c0a09` 기준으로 다시 계산하고 흰색·검은색으로 가는 사례도 남긴다. 123~129행의 `.entity-head` 검사에서 토큰을 적용한 배경·글자 변수를 확인하고 4.5:1 단언을 유지한다. (FR-17·20, AC-13·21)
- [x] **5.05** `src/ui/right/`의 표·탭·폼, `src/ui/dialogs/`와 `Toast.tsx`에 표 머리 40·행 48, 라벨과 체크 상자, 카드·위험 버튼·토스트를 적용한다. `StartScreen.tsx`, `UnsupportedScreen.tsx`, `screens/`, `DropOverlay.tsx`의 제목·카드·버튼도 맞춘다. 최소 패널 너비 320px에서 표를 확인한다. (FR-16·17, AC-21·22)
- [x] **5.06** `src/ui/Notices.tsx`와 `src/ui/screens/ModelError.tsx`에서 분석 5.3의 F09 문구를 적용하고 `src/ui/{Notices,Screens,Shell}.test.tsx`의 기대를 고친다. `e2e/broken.spec.ts` 76~88행의 시험 이름과 본문도 이 단계에서 고친다. 저장 표시 문구는 부록 E.1의 상태별 기대를 유지한다. (FR-16·17·20, AC-21·22)
- [x] **5.07** `public/manifest.webmanifest`에서 `background_color`를 `#eef0f4`, `theme_color`를 `#1447e6`으로 바꾼다. `index.html`의 `<meta name="theme-color">`도 유지하고 값을 `#1447e6`으로 맞춘다. `src/pwa-build.test.ts`와 `src/sw.test.ts`로 캐시·버전·목록 규칙을 다시 확인한다. (FR-17·20, AC-21·24)
- [x] **5.08** `e2e/a11y.spec.ts` 21~45·84~85행의 계산된 스타일을 최종 버튼 높이 32·40px, 탭·목록 44px 이상, `--primary`의 16%를 섞은 3px 포커스와 새 명암 쌍에 맞춘다. 3.12의 320px 표와 함께 확인한다. `e2e/canvas.spec.ts`에는 16px 점 격자 단언을 더하고 `e2e/structure.spec.ts` 다섯 시험은 그대로 돌린다. (FR-17·20·21, AC-13·21)

**관문** 5.06·5.08의 문구와 계산된 스타일 단언을 맞추고 전체 E2E를 돌린다.

```bash
pnpm build
pnpm test --project unit --project web-dom packages/web
pnpm lint
pnpm test:e2e
```

| 위험              | 등급   | 확인과 대응                                                                         |
| ----------------- | ------ | ----------------------------------------------------------------------------------- |
| R14               | Medium | CSS 변수와 계산된 스타일을 각각 확인한다. 원본 색 검사에서 라이브러리 기본값만 뺀다 |
| R8·R9의 화면 영향 | Medium | 기하와 렌더링 기준은 기존 구조 시험과 6.15에서 비교한다                             |

### 단계 6. E2E·성능·문서

목표는 파일 바이트까지 화면 결과와 코어 결과를 대조하고, 기존 화면·성능·경계의 관문과 문서 이관을 닫는 것이다. `e2e/`는 `packages/web/e2e/`다.

- [x] **6.01** `e2e/support/{opfs,big}.ts`의 바이트 읽기와 빌드한 코어 호출을 재사용한다. `e2e/support/validate.ts`에 바이트를 임시 폴더에 복원해 `node packages/cli/dist/bin.js validate <폴더>`를 부르고 성공·실패 뒤 모두 정리하는 도우미를 둔다. (FR-20, AC-01·02·03)
- [x] **6.02** `e2e/support/drag.ts`에서 `page.mouse.down`·10단계 이동·`up`을 만든다. 여는 길과 기다림은 기존 `support/{canvas,example,idle,poll}.ts`를 쓴다. (FR-11·20, AC-02·03)
- [x] **6.03** `e2e/edit-entity.spec.ts`에서 배송을 만들고 속성 셋을 더한다. 생성과 배치의 batch, 이어지는 `attribute.create` 세 줄, OPFS의 엔터티·영역 멤버십과 CLI 검증 종료 0을 확인한다. (FR-04·06·09·15·20, AC-01)
- [x] **6.04** `e2e/edit-entity.spec.ts`에서 정의의 `entity.update`, 범위를 바꿀 때의 R08 토스트와 모델 보존, 주제영역 체크 뒤 격자 멤버십을 확인한다. (FR-10·14·16·20, AC-10)
- [x] **6.05** `e2e/edit-entity.spec.ts`의 삭제 사례에서 관계 수와 대화상자 선택지를 본다. 영역에서 빼면 엔터티 파일이 남고, 모델에서 지우면 엔터티와 두 관계 파일이 사라지며 오류가 0이어야 한다. 전체 탭의 삭제 선택지도 본다. (FR-10·16·20, AC-11)
- [x] **6.06** `e2e/edit-entity.spec.ts`에서 OPFS를 쓰는 예제는 권한 확인 창 없이 편집되고 파일에 저장되는지 본다. 거부와 재요청은 단계 2·3의 가짜 핸들 시험과 6.17에서 확인한다. (FR-05·06·20, AC-18)
- [x] **6.07** `e2e/edit-entity.spec.ts`에서 ID 제안·잘못된 ID·`id-taken` 뒤 폼 보존, 캔버스 가운데와 24px 겹침 회피, 스키마 필터가 걸린 상태에서 새 엔터티가 드러나는지 확인한다. (FR-09·20, AC-20)
- [x] **6.08** `e2e/edit-attr.spec.ts`에서 논리·물리 이름, Escape·잘못된 값·도메인·NOT NULL·이주된 칸, PK 네 갈래, 속성 이동·삭제의 정확한 명령과 파일을 본다. (FR-13~15·20, AC-08·09)
- [x] **6.09** `e2e/move.spec.ts`에서 `sales`의 기존 배치만 바뀌고 `party`의 새 배치만 생기는지 본다. `party`의 격자 셋은 끌기 전 좌표를 지키고 끈 노드 좌표는 명령과 OPFS 파일에서 같아야 한다. (FR-11·20, AC-02)
- [x] **6.10** `e2e/display.spec.ts`에서 `catalog`의 이름 설정과 새로고침, `party`의 새 빈 nodes 배치, 드러내기의 파일·기록 무변경을 본다. 쓰기 권한이 prompt인 경우는 2.20의 가짜 핸들 단위 시험에서 닫는다. (FR-12·20, AC-15)
- [x] **6.11** `e2e/undo.spec.ts`에서 이름 편집 뒤 Ctrl+Z·Ctrl+Shift+Z의 칸과 파일 바이트, 입력 안의 브라우저 실행 취소와 편집 중 버튼의 초안 취소를 본다. (FR-08·20, AC-12)
- [x] **6.12** `e2e/external.spec.ts`에서 자기 쓰기 뒤 감시와 이력, OPFS 밖 변경의 3초 한도, 탭·선택·reset, 편집한 적 없는 경우, 부록 G.2의 주석 정규화를 본다. 훑기 경로는 기존 한도 8초를 지킨다. (FR-07·20, AC-16)
- [x] **6.13** `e2e/same-result.spec.ts`에서 부록 G.2의 순서대로 화면을 조작하고 `whenIdle()` 직후 OPFS를 읽는다. Node에서 예제를 읽고 예약 경로를 구해 편집기를 만든 뒤 같은 기록을 재생하고 `writeChanges`로 쓴 파일 목록·바이트와 `ok`·`code`를 견준다. AC-03의 삭제와 거부 비교는 같은 파일의 별도 재생 사례로 포함해 G.2의 주 시나리오 순서를 지킨다. (FR-04·18~20, AC-03·19)
- [x] **6.14** `e2e/design.spec.ts`에서 부록 J의 계산된 스타일, 16px 점, 상자·탭·버튼·표·초점과 옛 세 색의 잔류를 확인한다. 브라우저가 그린 색으로 5.01의 명암 판정도 맞댄다. (FR-17·20, AC-21)
- [x] **6.15** `e2e/perf.spec.ts`와 `e2e/perf/inputs.ts`에 끌기 바쁨/프레임 측정을 더하고 15 ms 참고값과 연속 편집 중 버린 읽기의 긴 작업 수를 기록한다. 2.26에서 쓴 임시 환경 변수 `ERDMAKER_AC14_RECORD_ONLY`와 기록 전용 분기를 `e2e/perf.spec.ts`에서 지운다. `pnpm test:e2e:perf`에서 AC-14 예산을 항상 검사하고, 기존 구조 시험과 AC-13·14의 5장 예산을 최종 확인한다. (FR-04·06·17·20, AC-13·14, R9·R10)
- [x] **6.16** 부록 G.1 E1~E6을 `pnpm --filter @erdmaker/web dev --port 4310`에서 `agent-browser`로 본다. 명령 기록, 다시 그려진 선, 실행 취소와 이주된 칸, 밖의 변경, 삭제, 1440×900의 Design System 화면을 확인해 결정 기록에 남긴다. (FR-20·21, AC-01·02·08·11·12·16·21)
- [ ] **6.17** (자동 부분 완료, 사람 확인 대기) 부록 H1~H6(H6은 선택)을 빌드한 미리보기의 실제 Chrome에서 공개 예제의 사본으로 확인한다. H1 거부 시 입력을 보존하고 Escape로 되돌린다. H2 드롭과 H3 다시 열기에서 권한을 보고, H4 외부 수정·되돌림과 H5의 파일 차이를 읽는다. OPFS 권한, blur·pointerup·Enter의 활성화와 스펙 7장의 나머지 확인을 적는다. (FR-05~07·20·21, AC-02·15·16·18)
- [x] **6.18** 5장의 최종 명령을 순서대로 돌리고 보호 경로의 diff와 미추적 파일 출력을 확인한다. 특히 `packages/mcp/src`는 테스트까지 바이트 그대로다. F09의 서비스 워커 규칙과 코드 나누기 제약, 변경 경로 3장과의 일치를 점검한다. (FR-03·19·20, AC-04·24)
- [x] **6.19** `CLAUDE.md`의 지금 상태(명령 37종, 편집·저장·권한·밖의 변경·디버그), 명령의 실제 시험 수·시간·성능(`test:e2e:perf`의 AC-13·14 판정과 6.15의 최종 측정값), Design System의 상단 바·폼·추가·토스트·대화상자·위험 버튼 문구를 고친다. `docs/stage1-backlog.md`에는 상태·진행·승인된 5~5.5일 추정과 F11·F12로 넘긴 일을 적는다. (FR-21, AC-13·14·24)
- [x] **6.20** `docs/format-v0.md`에 `_model.json`·height·both의 뜻을, `docs/specs/core-commands.md`에 배치 명령과 예약 폴더 다섯을 적는다. `docs/specs/core-relationships.md` 29행의 몫을 F11·F12로, `docs/specs/mcp-server.md` FR-03의 34종을 36종으로 고친다. `docs/specs/web-viewer.md`와 부록에 표시 기억·끌기·표·점 격자·AC-28의 바뀐 자리를 연결한다. (FR-03·21, AC-06·15·24)
- [x] **6.21** `docs/specs/canvas-edit-entity.md`와 부록에 분석 5장의 결정을 반영한다. `docs/decisions/canvas-edit-entity.md`를 만들고 결정 1~25와 분석 5장 여섯 항목, 리뷰 처리, 스펙 7장의 확인, 성능 수치·환경, G.1·H 결과와 남은 한계를 적는다. 문서 반영 뒤 최종 관문 결과를 확인한다. (FR-21, AC-13·14·18·21·24)

**관문**

```bash
pnpm build
pnpm test
pnpm lint
pnpm validate:format
pnpm test:e2e
pnpm test:e2e:perf
```

| 위험    | 등급   | 확인과 대응                                                                                            |
| ------- | ------ | ------------------------------------------------------------------------------------------------------ |
| R9·R10  | Medium | 끌기와 겹친 다시 읽기를 따로 기록한다. 기존 예산과 편집 예산은 그대로 적용한다                         |
| R14     | Medium | 단위 색 검사와 PW 계산값, 화면 리뷰를 맞댄다                                                           |
| 2-a·2-e | Medium | 정식 Chrome에서 결과와 OS·버전을 적는다. 드롭 권한 승격 실패는 FR-05의 `drop-readonly` 분기로 확인한다 |
| R6      | Low    | MCP 소스·테스트와 보호 경로의 변경이 없는지 최종 확인한다                                              |

## 5. 품질 관문

모든 시험·린트·형식 검증·미리보기는 `pnpm build` 뒤에 한다. 패키지에는 개별 `test` 스크립트가 없어서 단계 1과 6은 전체 `pnpm test`를 돌리고 단계 2~5는 웹 Vitest와 전체 `pnpm test:e2e`를 돌린다. 최종 관문은 6단계의 명령 그대로다. Playwright의 Chromium 설치가 필요한 환경에서만 `pnpm exec playwright install chromium`을 먼저 한다. 4310·4311의 개발 서버와 미리보기는 해당 검사가 끝나면 닫고, 성능과 전체 시험을 겹쳐 돌리지 않는다.

| 명령                   | CLAUDE.md 기준과 기대                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `pnpm build`           | 네 패키지 빌드 성공. 기준 시간은 문서에 없다                                                                                  |
| `pnpm test`            | 약 2분 45초. 2026-12-03 기준 163초, 247파일, 7,435 통과, 3 건너뜀. F10의 증가분을 단계 6에서 잰다                             |
| `pnpm lint`            | ESLint, Prettier 검사, 패키지별 테스트 포함 타입 검사 통과. 기준 시간은 문서에 없다                                           |
| `pnpm validate:format` | 저장소의 공개 예제 검증 성공. 기준 시간은 문서에 없다                                                                         |
| `pnpm test:e2e`        | 약 3분 30초. 2026-12-03 기준 214초, 18파일 72개. WSL의 첫 미리보기 연결은 약 127초가 추가될 수 있다. 4311은 Playwright가 연다 |
| `pnpm test:e2e:perf`   | 약 2분. 2026-12-02 기준 122초. 작업자 1, 다른 작업과 겹치지 않게 돌린다. CI의 perf 실행은 없다                                |
| 부록 H                 | 정식 Chrome의 미리보기 확인 약 15분(부록 H)                                                                                   |

AC-13은 363 테이블, 전체 탭, 1920×1080, 새 컨텍스트, 3회 중앙값을 쓴다. 첫 화면 2,000 ms와 힙 64 MB, 이동·확대 네 입력의 바쁨/프레임 15 ms, 확대 둘의 BeginMainFrame p95 50 ms를 지킨다. 기본 성능 반복은 기존 `perf.spec.ts`의 재측정 규칙을 유지한다. AC-14는 `__erd.execute`로 속성의 정의를 바꾼 뒤 두 프레임까지 중앙값 250 ms와 50 ms 초과 긴 작업 한 개 이하를 본다. 쓰기와 그 뒤의 다시 읽기는 별도 구간이다. F09 구조 시험 다섯과 (라)의 상자 크기는 그대로 통과한다.

AC-24의 보호 경로는 단계 1과 6에서 확인한다. 아래 두 출력이 모두 비어 있어야 한다. 첫 줄은 커밋·색인·작업 폴더의 추적 파일을, 둘째 줄은 새 미추적 파일을 본다.

```bash
git diff --stat main -- format/ packages/core/src/generated/ packages/mcp/src
git ls-files --others --exclude-standard -- format/ packages/core/src/generated/ packages/mcp/src
```

### 요구사항과 수용 기준의 확인

| FR    | 작업                                           | FR    | 작업                                                                            |
| ----- | ---------------------------------------------- | ----- | ------------------------------------------------------------------------------- |
| FR-01 | 1.01, 1.02, 1.04, 1.06, 1.07                   | FR-12 | 2.19~2.22, 4.05, 6.10                                                           |
| FR-02 | 1.01, 1.03, 1.05                               | FR-13 | 3.01, 3.02, 3.04, 3.05, 3.12, 6.08                                              |
| FR-03 | 1.03, 1.04, 1.08, 1.09, 6.20                   | FR-14 | 3.01, 3.04, 3.06, 3.11, 6.04                                                    |
| FR-04 | 2.08~2.10, 2.14, 2.24, 3.04, 3.10              | FR-15 | 3.02, 3.07, 4.03, 6.08                                                          |
| FR-05 | 2.01, 2.07, 2.08, 2.17, 2.18, 3.04, 4.02, 6.17 | FR-16 | 2.10, 2.23, 3.09, 4.05~4.07, 5.03, 5.06                                         |
| FR-06 | 2.02, 2.06, 2.12, 2.14~2.18, 4.05, 4.07        | FR-17 | 3.12, 4.10, 5.01~5.08, 6.14, 6.15                                               |
| FR-07 | 2.04~2.06, 2.11~2.14, 4.07, 6.12               | FR-18 | 2.09, 2.16, 2.18, 2.24, 6.13                                                    |
| FR-08 | 2.09, 4.04, 4.05, 6.11                         | FR-19 | 2.25, 6.13, 6.18                                                                |
| FR-09 | 3.03, 3.08, 4.01, 4.03, 4.09, 6.03, 6.07       | FR-20 | 1.01~1.03, 2.03, 2.21, 2.22, 2.25, 2.26, 3.10~3.12, 4.09, 4.10, 5.08, 6.01~6.18 |
| FR-10 | 3.02, 3.06, 3.09, 4.04, 6.04, 6.05             | FR-21 | 2.21, 3.11, 3.12, 4.09, 5.06, 5.08, 6.19~6.21                                   |
| FR-11 | 4.01, 4.02, 4.09, 6.02, 6.09                   |       |                                                                                 |

| AC    | 닫는 작업과 확인                                                 |
| ----- | ---------------------------------------------------------------- |
| AC-01 | 3.07, 4.03, 6.03, 6.16 E1 · `edit-entity.spec`와 CLI             |
| AC-02 | 4.01, 4.02, 4.09, 6.09, 6.16 E2 · `move.spec`의 전후 바이트      |
| AC-03 | 2.24, 6.13 · 화면 기록과 Node 재생의 같은 결과                   |
| AC-04 | 2.25, 6.18 · `boundary.test.ts`의 자기 시험                      |
| AC-05 | 1.01, 1.02, 1.05, 1.07 · 배치 노드·경로·거부·undo                |
| AC-06 | 1.01, 1.03, 1.07, 1.08 · 배치 표시와 스키마·37종                 |
| AC-07 | 1.02, 1.03, 1.05 · 연쇄와 예약 경로                              |
| AC-08 | 3.01, 3.04, 3.05, 6.08, 6.16 E3 · 타입·칸·파일                   |
| AC-09 | 3.02, 3.07, 6.08 · PK·순서·속성 삭제                             |
| AC-10 | 2.10, 3.06, 4.06, 6.04 · 폼·토스트·주제영역                      |
| AC-11 | 3.09, 4.04, 6.05, 6.16 E5 · 대화상자·모델 파일과 연쇄            |
| AC-12 | 3.04, 4.04, 4.05, 6.11, 6.16 E3 · 실행 취소와 초점               |
| AC-13 | 5.04, 5.08, 6.15, 6.21 · 구조 다섯·기하·기존 예산·결정 기록      |
| AC-14 | 2.26, 4.08, 6.15 · 예비 측정과 최종 편집 예산                    |
| AC-15 | 2.19~2.22, 4.05, 6.10 · 배치와 덮어쓰기                          |
| AC-16 | 2.11, 2.13, 2.14, 6.12, 6.16 E4 · 자기·밖의 변경                 |
| AC-17 | 2.02~2.06, 2.11~2.18, 4.07 · W 차례와 대화상자                   |
| AC-18 | 2.01, 2.07, 2.08, 3.04, 6.06, 6.17 · 분석 5.1의 입력 보존과 권한 |
| AC-19 | 2.24, 6.13 · 디버그 표면·기록·저장까지 기다림                    |
| AC-20 | 3.03, 3.08, 4.03, 6.07 · ID·자리·폼·드러내기                     |
| AC-21 | 3.12, 4.10, 5.01~5.08, 6.14, 6.16 E6 · 토큰·계산값·명암·화면     |
| AC-22 | 2.10, 3.09~3.12, 4.03, 4.05~4.07, 4.09 · 부록 D와 빈 탭          |
| AC-23 | 2.08, 2.09, 2.15~2.18, 3.05, 3.08, 4.03, 4.07 · 편집 잠금        |
| AC-24 | 1.09, 6.18, 6.21 · 보호 경로와 최종 관문                         |

| 부록 I.2 | 먼저 쓰는 시험 작업 | 구현·추가 확인                |
| -------- | ------------------- | ----------------------------- |
| W1       | 2.11                | 2.05, 2.13, 2.14, 6.12        |
| W2       | 2.11                | 2.05, 2.09, 2.13, 2.14, 6.12  |
| W3       | 2.11                | 2.05, 2.13, 2.14              |
| W4       | 2.03                | 2.06                          |
| W5       | 2.04                | 2.06, 2.14, 4.07              |
| W6       | 2.04                | 2.06, 4.07                    |
| W7       | 2.02, 2.03          | 2.06, 2.07의 쓰기 권한 재시도 |
| W7b      | 2.03                | 2.06, 2.12                    |
| W8       | 2.03                | 2.06, 2.14                    |
| W9       | 2.11                | 2.05, 2.13, 2.14, 6.12        |
| W10      | 2.15, 2.17          | 2.16, 2.18                    |
| W10b     | 2.15, 2.17          | 2.16, 2.18, 4.07              |
| W10c     | 2.17                | 2.18                          |
| W11      | 2.07                | 2.01, 2.08                    |
| W11b     | 2.07, 3.04          | 2.08, 3.04, 6.17              |
| W12      | 2.12                | 2.06, 2.14, 2.16              |
| W13      | 2.04                | 2.05, 2.06, 2.13, 2.14        |

### 매핑하지 못한 것

없다. FR 21개, AC 24개, W1~W13과 W7b·W10b·W10c·W11b에 작업 번호가 있다.

## 6. 위험과 대응

| 위험                                          | 등급   | 막는 시험                                                 | 실패 시 되돌리기                                                                                             |
| --------------------------------------------- | ------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| R1. 저장을 남긴 채 세대가 바뀜                | High   | 2.15~2.18의 모델·주소와 폴더 경로, 대화상자와 마지막 요청 | 편집 진입과 전환 변경을 함께 내려 F09 열기·세대를 복구하고, W10 계열이 맞기 전 쓰기를 다시 연다              |
| R2. 쓰기와 감시가 반복되거나 밖의 변경을 놓침 | High   | W1~W3·W9·W12·W13, `external.spec`                         | 저장과 다시 읽기 연결을 함께 되돌린다. 저장본·기록을 먼저 대조하고 읽기 전용에서 감시와 선택 보존을 확인한다 |
| R11. 쓰기 실패 뒤 새 파일이 걸림              | High   | W7의 새 파일·정리 실패 변형, W8                           | 쓰기를 막고 정리와 저장 실패 분류를 되돌린다. 남은 파일과 사용자 파일을 대조한 뒤 시험 사본만 정리한다       |
| P1. 권한이 없는 blur에서 초안 소실            | High   | W11b, 3.04, H1~H3                                         | 실패한 진입을 비활성화하거나 해당 칸을 읽기 전용으로 돌린다. 보존과 Escape를 확인한 뒤 다시 연다             |
| R4·R6. 코어 스냅숏과 MCP 예약 경로            | Medium | deep-freeze·왕복·CLI/MCP 관문                             | 웹의 새 명령 사용을 먼저 되돌리고 코어 명령과 표본·스키마 시험을 함께 되돌린다                               |
| R8~R10. 화면과 편집 비용                      | Medium | 2.26, 6.15와 기존 구조 시험                               | 바뀐 노드 계산과 끌기 연결을 점검한다. 성능 한도를 넘기는 변경을 되돌린 뒤 원래 예산으로 다시 잰다           |
| R12~R14. 표시 기억·단축키·디자인 회귀         | Medium | 이전 기억, 초점, 명암, PW 계산값                          | 덮어쓰기·단축키·스타일의 해당 변경과 시험을 같은 범위로 되돌린다                                             |
| R5·R7. 배치 파일 삭제와 경로 충돌             | Low    | 새 파일의 undo, 대소문자·접미사 시험                      | 배치 경로와 코어의 예약 목록을 함께 되돌린다                                                                 |

되돌릴 때는 영향을 받은 단계와 그 단계에 기대는 후속 작업을 뒤에서부터 되돌리고 3장의 경로를 하나씩 확인한다. 계획 착수 전에 있던 스펙·분석·문서 변경을 보존한다. 먼저 `pnpm build`를 하고 단계 관문을 다시 돈다. 실제 모델 파일은 코드 되돌리기로 복구되지 않는다. 파일을 이미 쓴 경우 더 쓰기 전에 남은 파일을 비교한다. 세션이 살아 있고 저장이 온전하면 코어 undo로 돌리고, 일부 쓰기가 남았으면 상태를 다시 읽은 뒤 원래 파일과 비교해 사용자 사본에서 복구한다. 충돌 확인과 쓰기 사이의 외부 변경, 오래 이어지는 편집 중 감시 지연은 스펙 8장의 남은 한계에 기록한다.

## 7. 구현 기록

### 단계 1. 코어 (2026-12-17 23:10)

- **작업**: 1.01~1.09 완료. 1.01~1.03의 시험을 먼저 쓰고 실패(3파일 69개)를 본 뒤 1.04~1.08을 구현했다.
- **만든 파일(2)**: `packages/core/src/command/handlers/layout.ts`(처리 둘), `packages/core/src/command/layout.test.ts`(57개. 부록 A·B의 거부와 성공, 얼린 입력, 묶음, 연쇄, 저장·실행 취소 왕복).
- **고친 파일(13)**: 코어 `command/{types,schemas,paths,find,working,registry}.ts`, `command/handlers/update.ts`(`applyUpdate`의 다섯째 인자 `NestedKeys`. 기본은 `physical`), `testing/commands.ts`(표본 넷), 시험 `command/{paths,schemas,handlers,undo-roundtrip}.test.ts`, `packages/cli/src/core-entry.test.ts`(37).
- **지운 파일**: 없음. 파괴적 작업 없음. `packages/mcp/src`, `format/`, `packages/core/src/generated/`는 그대로다.
- **계획·스펙과 다른 것**
  - 부록 A.3의 "고칠 수 없는 배치"와 "사전 폴더 안" 문구는 표 그대로 `The command would break the model: ` 앞말 없이 낸다(F05의 사전 문구는 앞말이 있다). 끝의 검증(`R09`)은 F03 그대로 앞말이 있다.
  - "바뀐 것 없음"을 배치가 없을 때뿐 아니라 있는 배치에도 적용했다: 같은 좌표의 `placeNodes`, 지금 값과 같은 `layout.update`는 항목을 복사하지 않고 같은 모델 객체를 돌려주며 이력이 늘지 않는다.
  - 데이터가 객체가 아닌 배치는 어느 대상에도 속하지 않는다(찾지 않는다).
  - `paths.test.ts`에 `newLayoutPath`의 단위 시험 둘을 더했다. `phase-editor.test.ts`는 새 표본이 링크 명령이 아니어서(수 `- 9` 그대로) 고치지 않았다.
- **관문**(모두 통과)

  | 명령                                                         | 결과                                                         | 시간             |
  | ------------------------------------------------------------ | ------------------------------------------------------------ | ---------------- |
  | `pnpm build`                                                 | 통과                                                         | 6 s              |
  | `pnpm test`                                                  | 247파일 통과·1 건너뜀, 7,542 통과·3 건너뜀(F09 뒤 7,435에서 +107) | 160 s(실제 2분 40초) |
  | `pnpm lint`                                                  | ESLint·prettier·타입 검사 통과                               | 31 s             |
  | `pnpm validate:format`                                       | `OK: 10 entities, …, 2 layouts, …`                           | 0.6 s            |
  | `git diff --stat -- packages/mcp/src`                        | 비어 있음(`main` 기준 `format/`, `generated/`도 비어 있음)   | —                |
  | `packages/mcp/src/model.test.ts`(예약 경로, 1.09)            | 통과                                                         | —                |

### 단계 1 리뷰 1회차 수정 (2026-12-17 23:25)

- **좌표 비교**(`handlers/layout.ts`의 `placeNodes`): `===`를 `Object.is`로 바꿨다. `0`과 `-0`은 스키마가 둘 다 받고 배치 파일에 다른 바이트(`-0`)로 쓰이므로 바꾼 것이다. 시험: `sales`의 `order`를 0 → -0 → 0으로 옮기면 단계마다 새 모델이고 `layouts/sales.json`만 쓰이며, 실행 취소 셋과 다시 실행 둘에서 단계마다 파일의 바이트가 돌아온다. 같은 -0을 다시 주면 바뀐 것 없음.
- **보기 비교**(`sameDisplay`): 값과 객체가 아닌 `display` 모두 `Object.is`로 비교한다. 손으로 만든 `NaN`(`display.level`이나 `display` 자체)이 있어도 빈 `layout.update`는 같은 모델이고 이력이 늘지 않는다. 시험 하나(그 옆 키를 바꾸면 한 단계인 것도 본다).
- **거부 순서 시험**: 이름을 확인하는 것(not-found > ambiguous-target > 고칠 수 없는 배치)으로 고치고, 고칠 수 없는 배치(있는 배치)와 새 파일의 자리(없는 배치)는 한 명령에서 만나지 않는다고 적었다. 더한 시험 둘: 틀린 명령과 없는 주제영역은 `invalid-command`가 먼저, 사전 폴더 안의 새 배치가 R09도 어기면 사전 폴더 거부가 먼저.
- **`working.ts`**: `NewLayoutFile`을 `NewDictionaryFile`의 JSDoc과 타입 사이에서 `NewDictionaryFile` 뒤로 옮겼다(JSDoc이 각자에 붙는다).
- **데이터가 객체가 아닌 배치**(`layoutPositions`의 `isRecord`): 데이터가 `null`·`[]`·`'x'`인 `layouts/_model.json`과 `layouts/p.json`을 가진 손 모델에서 주제영역 없는 `placeNodes`는 `layouts/_model_2.json`, `p`의 `layout.update`는 `layouts/p_2.json`을 만들고 얼린 입력은 그대로다(시험 3개).
- 새 시험 넷은 고치기 전 코드(또는 가드를 뺀 코드)에서 실패함을 확인했다. `layout.test.ts`는 57개에서 64개가 됐다. 거부 문구의 앞말은 바꾸지 않았다(단계 6 문서에서 정한다).
- **관문**(모두 통과): `pnpm build`, `vitest run packages/core/src/command`(79파일, 1,754 통과·2 건너뜀), `pnpm test`(247파일 통과·1 건너뜀, 7,549 통과·3 건너뜀, 170 s), `pnpm lint`, `pnpm validate:format`(`OK: 10 entities, …`). `git diff --stat main -- packages/mcp/src format`은 비어 있다.

### 단계 1 리뷰 2회차 수정 (2026-12-17 23:40)

- **배치의 `subjectArea`를 자기 값 속성으로만 읽는다**(`working.ts`): `layoutPositions`가 `data.subjectArea`를 바로 읽어, 손 모델의 배치 하나에 던지는 getter가 있으면 다른 배치를 겨눈 명령까지 모두 `internal`이었다. 새 함수 `layoutArea`가 `Object.getOwnPropertyDescriptor`로 읽고(getter를 부르지 않는다), 데이터가 객체가 아니거나 `subjectArea`가 접근자이면 어느 대상에도 속하지 않는다(값 속성이 없으면 전체 모델, 상속한 속성도 없는 것으로 본다). 검증기의 `field()`(`validate/plain.ts`)와 같이 자기 값 속성만 보되, 접근자는 "없음"이 아니라 "대상 아님"이다.
- **같은 종류의 읽기 셋**(`removeAreaNodes`·`removeLayoutsOf`·`removeNodes`): 배치 데이터의 `subjectArea`·`nodes`를 `validate/plain.ts`의 `field`(가져온 이름 `ownValue`)로 읽는다. 데이터가 `null`이거나 getter가 던져도 그 배치는 그대로 두고 지나간다. `removeAreaNodes`는 `nodes`가 객체가 아니면 건너뛴다(`removeNodes`와 같다).
- **시험 6개**(`layout.test.ts` 64 → 70): (1) `subjectArea`가 던지는 getter인 `layouts/_model.json`(얼림)과 보통 `layouts/p.json`: `p`의 `placeNodes`·`update`는 `p.json`을 고치고, 주제영역 없는 `placeNodes`·`update`는 `layouts/_model_2.json`을 만들며 입력은 그대로(속성 서술자까지). (2) getter가 `'p'`를 돌려주는 접근자: `p`는 같고, 전체 모델은 검증기가 그 배치를 전체 모델의 것으로 보므로 R09(`second layout for the whole model`)로 거부되고 모델이 그대로. (3)~(6) 데이터가 `null`·`[]`·`'x'`·던지는 getter(`subjectArea`·`nodes`)인 배치가 있는 손 모델에서 `entity.delete`·`subjectArea.removeEntities`·`subjectArea.delete`가 성공하고 그 배치는 같은 항목으로 남는다.
- 고치기 전 코드에서 4개가 실패했다: 던지는 getter 둘(`internal: Unexpected error: subjectArea read`, `nodes read`), 접근자 `'p'`(`ambiguous-target`), `null` 데이터(`internal: Cannot read properties of null (reading 'nodes')`). `[]`·`'x'`는 고치기 전에도 통과했다(속성 읽기가 던지지 않는다).
- **겨눈 배치의 접근자**(같은 회차에 더한 지적. `handlers/layout.ts`, `working.ts`의 `copyData`·`removeEdges`): 겨눈 배치의 `nodes`·`display`, 노드 하나, 노드의 `x`·`y`도 자기 값 속성으로만 읽는다(`ownValue`). 접근자는 기존 규칙의 "객체가 아닌 값"과 같다: `nodes`가 접근자면 `placeNodes`는 고칠 수 없는 배치 거부(`its nodes are not an object`), `layout.update`는 `display`를 고치고 `nodes` 접근자를 그대로 둔다. `display`가 접근자이거나 키 하나라도 접근자이면 `set.display`는 고칠 수 없는 배치 거부(`its display is not an object`. 합치면 그 getter를 부르거나 잃으므로), `unset: ['display']`는 지운다. 접근자 노드나 `x`가 접근자인 노드는 `placeNodes`가 바꾼다(노드의 다른 값 속성은 남는다). 새 함수 `copyOwn`(getter를 부르지 않는 얕은 복사. 접근자는 접근자로, 지우거나 바꿀 수 있게 `configurable`로 옮긴다)과 `setOwn`(`defineProperty`로 값 속성을 둔다)을 `working.ts`에 두고 배치 복사와 처리에 쓴다. 검증기는 접근자를 "없음"으로 읽고 Ajv는 getter를 불러 스키마 오류를 내므로, 남긴 접근자는 오류 수를 바꾸지 않는다. `copyOwn`은 `source-guard`가 보는 글 꼴(`...`, `Object.keys`)이 아니어서 그 줄의 `work-ok` 표시를 뗐다(복사의 일은 전과 같이 `copyData`가 센다).
- **시험 4개 더**(`layout.test.ts` 70 → 74. 모두 얼린 손 모델의 `layouts/p.json`): 던지는 `nodes` getter(`placeNodes` 거부, `update` 성공과 접근자 그대로), 던지는 `display` getter와 `display.level` getter(각각 `set.display` 거부, `unset` 성공, `placeNodes` 성공), 던지는 노드 getter와 노드의 `x` getter(`placeNodes`가 `{ x, y }`로, `width`는 남김). 입력은 항목·데이터·서술자까지 그대로다. 고치기 전 코드에서 4개 모두 실패했다(셋은 `internal`, 하나는 `internal: Unexpected error: x read`).
- **관문**(모두 통과): `pnpm build`, `vitest run packages/core/src/command`(79파일, 1,764 통과·2 건너뜀), `pnpm test`(247파일 통과·1 건너뜀, 7,559 통과·3 건너뜀, 149 s), `pnpm lint`, `pnpm validate:format`(`OK: 10 entities, …`). `git diff --stat main -- packages/mcp/src format`은 비어 있다.

### 단계 1 리뷰 3회차 수정(리뷰 없이 사용자 승인으로 진행) (2026-12-18 16:41)

- **배열 데이터의 배치에서 getter가 불렸다**(`working.ts`의 `copyData`): 데이터가 배열이고 자기 `nodes`에 지울 엔터티의 노드와 열거되는 던지는 `subjectArea` getter가 있으면, `entity.delete`의 연쇄가 `removeNodes` → `own` → `copyData`에서 `isRecord`가 아닌 데이터를 `{ ...data }`로 복사해 getter를 불렀다(`internal: Unexpected error: subjectArea read`). 원인은 둘이다: 연쇄 셋(`removeNodes`·`removeAreaNodes`·`removeEdges`)이 데이터가 객체인지 보지 않고 `nodes`·`edges`를 읽었고, 배치의 복사가 객체가 아닌 경우에 퍼뜨리기를 썼다. 새 함수 `layoutField`(데이터가 객체(배열 아님)일 때만 `field`)로 셋이 읽고, `removeAreaNodes`·`removeLayoutsOf`는 `layoutArea`로 주제영역을 읽어 `layoutPositions`와 같이 배열 데이터의 배치를 어느 대상에도 넣지 않고 지나간다(배열의 색인 밖 키는 파일에 쓰이지 않는다). `copyData`는 객체이면 모두 `copyOwn`으로 복사하고, 원시값만 전과 같이 둔다.
- **`copyOwn`이 키를 잃지 않는다**(`working.ts`): `Object.keys` 대신 `Reflect.ownKeys`로 문자열과 심볼, 열거되지 않는 키까지 서술자 그대로(열거 여부 유지, 값 속성은 `writable`·`configurable`, 접근자는 `configurable`) 옮긴다. 검증기의 `field`·`layoutArea`가 열거되지 않는 자기 값 속성도 읽으므로 복사가 그 키를 지우면 배치의 뜻이 바뀌었다(Claude 리뷰의 정보 둘): 열거되지 않는 `subjectArea`가 복사로 사라져 그 배치가 전체 모델의 것이 됐고, 열거되지 않는 `edges`는 복사본에 없어 `removeEdges`가 `Object.keys(undefined)`로 던졌다(`internal`). `isEmpty`는 열거되는 키가 없을 때만 `Object.getOwnPropertyNames`로 열거되지 않는 키를 더 본다(빈 `edges`만 지운다).
- **`dataOnly`가 모든 자기 키를 본다**(`handlers/layout.ts`): `set.display`의 합치기(`applyUpdate`의 퍼뜨리기)는 열거되는 getter를 부르고 접근자와 열거되지 않는 키를 잃으므로, `Reflect.ownKeys`의 키가 하나라도 열거되는 값 속성이 아니면 고칠 수 없는 배치 거부(`its display is not an object`)다. 전에는 `Object.keys`만 봐서 열거되지 않는 접근자 `display.level`이 있어도 `set.display.names`가 성공하고 그 접근자를 잃었다. `sameDisplay`도 `Object.getOwnPropertyNames`로 비교한다(`copyOwn`이 남긴 열거되지 않는 키를 `unset`이 지운 것도 바뀐 것으로 본다).
- **시험 6개**(`layout.test.ts` 74 → 80): (1)·(2) 얼린 손 모델의 `display.level`이 열거되지 않는 던지는 getter, 열거되지 않는 값 속성일 때 `layout.update { set: { display: { names } } }`는 `validation` 거부, 모델·항목·서술자 그대로, getter는 명령에서 불리지 않는다(편집기를 만들 때의 `validateModel`은 Ajv가 부르므로 그 뒤부터 센다). (3)·(4) 예제에 `layouts/odd.json`(데이터가 보통 객체 / 배열, `nodes`에 `order`·`customer`, 열거되는 던지는 `subjectArea` getter)을 더해 `entity.delete order`: 성공, getter 0회, 객체는 `order` 노드만 빠지고 접근자가 남으며 배열은 같은 항목으로 남는다. 입력 그대로. (5) `layouts/sales.json`의 `edges`가 열거되지 않는 값 속성일 때 `relationship.delete order_bills_to`는 `internal`이 아니라 `validation`(`edge for unknown relationship "order_bills_to"`) 거부이고 모델이 그대로다: 열거되지 않는 키는 쓰이지 않아 글이 같으므로 끝의 비교(FR-08)가 처음 항목을 남기고, 검증기는 그 간선을 읽는다. (6) 열거되지 않는 `subjectArea: 'p'`인 배치에서 `entity.delete a` 뒤에도 복사본이 `subjectArea`를 서술자째 가지고, 이어서 `p`의 `placeNodes`가 같은 `layouts/p.json`을 고친다.
- 고치기 전 코드에서 5개가 실패했다: (1) 성공함, (2) 성공함, (4) `internal: Unexpected error: subjectArea read`, (5) `internal`, (6) 복사본에 `subjectArea` 없음. (3)(보통 객체)은 고치기 전에도 통과했다(지난 회차의 `copyOwn`이 이미 덮었다. 회귀 시험으로 둔다).
- 남긴 것: `display`에 열거되지 않는 키와 열거되는 키가 함께 있을 때 안쪽 키 `unset`으로 열거되는 키가 모두 빠지면, `applyUpdate`의 빈 검사(`Object.keys`, F03 공용)가 `display`를 지워 열거되지 않는 키도 함께 사라진다. 손 모델에서만 생기고 공용 코드라 고치지 않았다.
- **관문**(모두 통과): `pnpm build`, `vitest run packages/core/src/command`(79파일, 1,770 통과·2 건너뜀), `pnpm test`(247파일 통과·1 건너뜀, 7,565 통과·3 건너뜀, 176 s), `pnpm lint`, `pnpm validate:format`(`OK: 10 entities, …`). `git diff --stat main -- packages/mcp/src format`은 비어 있다.

### 단계 2 (전반 2.01~2.14) (2026-12-18 17:06)

- **작업**: 2.01~2.14 완료. W 시험을 먼저 쓰고(2.03·2.04·2.07은 `execute`가 없어 18개 모두 실패), 2.05·2.06·2.08·2.09로 구현한 뒤 2.09~2.12의 시험을 더했다. 2.15~2.26은 후반 몫이다.
- **만든 파일(7)**: `packages/web/src/fs/permission{,.test}.ts`(`writePermission`·`askWritePermission`, OPFS는 `{ opfs: true }`로 언제나 `granted`, 시험 13개), `src/state/disk-record.ts`(`Reading`, `readingFileSystem`, `createDiskRecord`, `modelFiles`, `isOutsideChange`), `src/state/save.ts`(`createSaveLine`, `conflictCandidates`), `src/state/edit.ts`(`createEditing`, `EditResult`·`CommandLogEntry`·`EditState`·`Dialog`·`Toast` 타입, 토스트 6초), `src/state/edit-session.test.ts`(37개: W1~W9·W11·W11b·W12·W13, 편집 세션, 토스트).
- **고친 파일(12)**: `src/fs/{handle-fs.ts,handle-fs.test.ts,testing/fake-handle.ts}`(새 파일을 만든 호출만 실패 시 지운다, 시험 6개. 가짜 핸들의 `writePermission`·`writeRequestAnswer`·`requestPermission` 실패 지점, 쓰는 호출은 쓰기 권한을 본다), `src/state/{controller,store,notices}.ts`, `src/testing/{controller,deferred-fs}.ts`(쓰기 권한 손잡이, 작업별 `hold`, 호출 `log`), `src/ui/Notices.tsx`(새 다섯의 부록 E.2 글과 버튼만), 기존 시험 `src/{boundary.test.ts,state/reload.test.ts,ui/Notices.test.tsx}`.
- **지운 파일**: 없음. 파괴적 작업: 실패한 쓰기가 만든 새 파일 지우기(그 호출이 만든 것만), "밖의 것 받기"·`save-partial`의 편집 버리기(선택 뒤). 코어와 `packages/mcp/src`는 그대로다.
- **설계(후반이 쓸 것)**
  - 저장소: `AppState`에 `edit: EditState`(부록 F), `dialog: { kind: 'conflict'; paths } | { kind: 'unsaved' } | null`(`unsaved`는 타입만), `toast: { message, seq } | null`. 동작 `execute(command, origin = 'ui')`, `undo(origin)`, `redo(origin)`(→ `EditResult`, 거부하지 않는다), `retrySave()`, `resolveConflict('theirs' | 'mine')`, `closeToast()`. `NO_EDIT`가 폴더 없음의 값이다.
  - 컨트롤러: `Controller.commands()`가 기록의 얼린 사본이다(디버그 연결은 2.24). `ControllerFiles`에 `writePermission(root, place)`·`askWritePermission(root, place)`. 하네스는 `writeAccess`·`writeAnswers`(기본 `granted`)와 `writeRequests`.
  - `Editing`(edit.ts): `attach(source, reason)`가 편집기·디스크 기록·저장 줄을 새로 만들고 `reset`을 적는다. `detach()`, `setPermission()`, `run()`, `retry()`, `resolveConflict()`, `pending()`·`busy()`·`halted()`·`writes()`·`idle()`(저장 줄이 빌 때), `history()`, `block(bool)`(2.16의 `beforeLeave()`가 기다리기 전에 세운다), `editable()`(결정 25: 컨트롤러의 `open()`은 `ready`·`switching === null`·폴더를 잃지 않음), `clearLog()`(`beginFolder`가 부른다).
  - 저장 줄(save.ts): 편집기마다 하나. 상태 `idle|saving|saved|failed|conflict`, 멈춤 `failed|conflict|partial`. `kick()`(편집 뒤. 실패 중 `M === S`면 실패 전 값으로 돌아오고 `clean`), `retry()`, `overwrite()`. 사건 `changed`·`failed`·`partial`·`conflict`·`clean`·`settled`. `writeChanges`에는 세는 어댑터를 주고 성공하면 쓴 글·지운 경로·그 호출이 읽은 글로 기록을 굳힌다.
  - 디스크 기록: `loadModel`에만 기록 어댑터를 준다(`findModels`와 `writeChanges`의 읽기는 기록하지 않는다). 처음 읽기·전환은 `attach`로, 밖의 변경이 아닌 다시 읽기는 `record.replace`로 굳힌다. 충돌 확인은 기록에 쓰지 않는다.
  - 다시 읽기: `reload()`는 `M !== S`나 쓰기 중이면 시작하지 않고 `owed`만 남긴다. 결과를 적기 전 `overtaken()`이 그 뒤 쓰기 시작·`M !== S`·쓰기 중이면 버린다(쓸 것이 남았으면 `owed`, 이미 다 썼으면 신호 하나). `clean`이 `owed`를 신호 하나로 잇는다. 강제 다시 읽기(`forcing`: `conflict`·`partial-save`)는 수집기 신호로 하고, 그 전에 시작한 읽기는 버린다. 세대로 버린 읽기는 F09의 `dropped()` 그대로다.
  - `whenIdle`의 `busy()`에 `editing.busy()`(쓰기가 도는 동안만)를 더했다. 멈춘 저장과 `owed`는 기다리지 않는다.
- **계획·스펙·분석과 다른 것**
  - 거부 기록: `not-editable`·`not-writable`은 명령 기록에 적지 않는다(코어의 결과만 적는다. AC-03의 다시 실행이 같은 `code`를 낼 수 없다). 2.24에서 다시 볼 것.
  - `nothing-to-redo`도 `nothing-to-undo`와 같이 토스트를 내지 않는다(FR-08은 앞의 것만 적었다).
  - `denied`를 알게 되면(열 때 포함) `permission` 띠를 낸다. `granted`가 되면 내린다.
  - 끌어놓은 폴더는 고른 폴더와 같은 길(권한 요청)이다. `drop-readonly`는 종류와 글만 있고 내는 곳이 없다(7장 1의 확인 H2 뒤에 정한다).
  - 강제 다시 읽기는 수집기의 `signal()`로 하므로 300 ms 모으기 뒤에 돈다(`signals.ts`를 고치지 않았다). 그동안 편집은 막힌다.
  - 충돌 확인에서 기록에 없는 경로는 "없음"(`null`)과 견준다.
  - F09 시험 셋을 F10의 뜻에 맞췄다: `reload.test.ts`의 "문제만 바뀜"은 FR-07 3번대로 `revision` 그대로·같은 모델 객체(전에는 +1), `boundary.test.ts` AC-12는 감싼 어댑터 두 파일(`state/disk-record.ts`, `state/save.ts`)을 허용, `Notices.test.tsx`는 새 다섯을 픽스처에 넣고 버튼이 있는 종류에 `permission`·`drop-readonly`·`save-failed`를 더했다. 경계 검사의 `createEditor`·`writeChanges` 위치 검사와 알림 수명·이유 한 줄은 2.25·2.23 몫으로 남겼다.
  - 밖의 변경이 아닌 다시 읽기에서 상태의 모델이 편집기의 모델과 다르면(시험이 상태를 직접 바꾼 경우) 편집기의 모델로 되돌린다(`Screens.test.tsx` AC-24의 "다시 읽기"가 화면을 되살린다).
  - `readKey`(`JSON.stringify`)를 지웠다. 모델이 없는 폴더의 비교(`lastRead`)만 남았다.
- **관문**(모두 통과)

  | 명령                                                         | 결과                                   | 시간   |
  | ------------------------------------------------------------ | -------------------------------------- | ------ |
  | `pnpm build`                                                 | 통과(JS 957.5 kB, gzip 302.5 kB)      | —      |
  | `pnpm test --project unit --project web-dom packages/web`    | 49파일, 948 통과(F09 뒤 약 860에서)    | 9 s    |
  | `pnpm lint`                                                  | ESLint·prettier·타입 검사 통과          | —      |
  | `pnpm test:e2e`                                              | 72 통과(18파일). 실패 없음              | 4.2 분 |

  `e2e`의 `url`·`search`·`models`(2.21·2.22)는 아직 F09 기대 그대로 통과한다: 표시 설정의 IndexedDB 기억이 2.19까지 그대로이기 때문이다.

### 단계 2 (후반 2.15~2.26) (2026-12-18 17:45)

- **작업**: 2.15~2.26 완료. 2.15·2.17의 W10 계열(18개)을 먼저 써서 16개가 실패하는 것을 본 뒤 2.16·2.18을, 2.19·2.20의 AC-15 표시 시험(10개, 8개 실패)을 쓴 뒤 구현했다. 2.23·2.24·2.25도 시험을 먼저 썼다(각 4·9·5개 실패 또는 검사 함수 없음).
- **만든 파일**: 없음(시험은 기존 파일에 더했다).
- **고친 파일(24)**
  - 제품: `packages/web/src/state/{controller,edit,store,tabs,reveal,notices}.ts`, `src/debug.ts`
  - 시험: `src/state/{edit-session,notices,controller,memory,url,reload,generation,races}.test.ts`, `src/{debug,boundary}.test.ts`, `src/ui/TopBar.test.tsx`, `src/testing/app.tsx`(`writeAccess`·`writeAnswer` 선택)
  - E2E: `e2e/{url,search,models,perf}.spec.ts`, `e2e/perf/inputs.ts`(`measureEdit`), `e2e/support/{opfs,example}.ts`(`layoutDisplayIn`, `EXAMPLE`)
- **지운 파일**: 없음. 파괴적 작업: "버리고 옮기기"(`dialog-unsaved`의 선택 뒤에만) — 저장하지 않은 편집을 버린다. 예제 OPFS 재복사는 떠나기로 정한 뒤에만 시작한다. 코어와 `packages/mcp/src`는 그대로다.
- **설계(단계 3 이후가 쓸 것)**
  - `beforeLeave(go)`(controller.ts): 세대를 올리는 모든 전환의 한 입구. 쓸 것도 쓰는 중도 없으면 곧바로 `go()`. 아니면 `editing.block(true)`로 편집을 막고, `track()`으로 감싼 일 안에서 저장 줄이 빌 때까지 기다린 뒤, 같은 일 안에서 동기로 `go()`를 부른다(`whenIdle()`이 틈을 보지 않게). 기다린 끝에 `M !== S`면 `dialog: { kind: 'unsaved' }`를 띄우고 그동안은 추적하지 않는다(`whenIdle()`이 풀린다). 표 번호(`leaves`)로 마지막 요청만 이어 가고, 앞의 요청은 조용히 끝난다.
  - 들어가는 곳: `selectModel`(→ `switchModel`), `openRoot`(→ `openFolder`·`openDropped`·`openOpfsFolder`·`reopenLost`·`start`·`onFolderGranted`), `openExample`(→ `copyAndOpen`). 핸들은 언제나 그 전에 사용자 동작 안에서 얻는다. 주소가 지금 모델을 가리키면 `stayHere()`가 기다리는 전환을 버린다. `applyReload`의 세 갈래는 `overtaken()`이 이미 "쓸 것 없음·쓰는 중 아님"을 보장해 기다릴 것이 없다(주석으로 적었다).
  - 저장소 동작 `resolveUnsaved('discard' | 'cancel')`. "취소"는 덮었던 대화상자(충돌)를 되돌린다. "버리고 옮기기"는 그 클릭 안에서 세대를 올린다. 편집은 새 편집기(`attach`)나 `beginFolder`의 `detach`가 버린다.
  - 표시 설정: `state.display`는 이제 **탭별 덮어쓰기**(`Partial`)만 담는다. 값은 `tabDisplay(model, tab, override)` = 배치의 `display`(`both`는 논리명) 위에 덮어쓰기. 배치 찾기는 `view/boxes.ts`의 `layoutOf` 하나다(`tabs.ts`가 가져온다). `setNames`·`setLevel`은 같은 값이면 아무것도 하지 않고, 배치가 이미 그 값이면 그 축의 덮어쓰기만 지우며, 아니면 저장소 의존 `saveDisplay`(컨트롤러가 `editing.runGranted`로 `layout.update`를 낸다. 편집 가능·`granted`일 때만, 묻지 않는다)를 부르고 실패하면 덮어쓰기에 둔다. 드러내기는 덮어쓰기만 바꾼다. 기억(IndexedDB)에는 `display`를 쓰지 않고 읽어도 무시한다(검증기는 그대로 받는다).
  - `Editing.runGranted(command)`: 권한을 청하지 않고 동기로 실행(`null`이면 실행할 수 없음). `retry()`는 막혔거나 편집할 수 없을 때 아무것도 하지 않는다. `attach`가 `save-failed`를 내린다.
  - 알림(notices.ts): `noticeReason(error)`(message 또는 `String`, 앞 200 코드 포인트, CLI와 같은 한 줄 이스케이프, 던지지 않음)를 F10의 띠가 쓴다. `leftModelNotices`가 다른 모델을 보일 때(`showModel`) `save-failed`·`save-partial`·`external-change`·`drop-readonly`를 내린다. 다른 폴더는 F09대로 띠를 모두 비운다. `permission`은 권한을 받을 때만 내린다.
  - `window.__erd`: `execute`·`undo`·`redo`(`origin: 'debug'`), `commands()`(깊게 얼린 사본), `state().edit`. `version`은 1 그대로.
  - 경계(`boundary.test.ts`): `editEntryProblems`가 식별자와 문자열로 `createEditor`는 `state/edit.ts`, `writeChanges`는 `state/save.ts` 밖에서 잡는다(별칭 가져오기와 `core['writeChanges']`도. 주석은 아니다).
- **계획·스펙·분석과 다른 것**
  - 2.15·2.17의 시험은 `races`·`generation`·`controller.test.ts`에 나누지 않고 `edit-session.test.ts`의 두 묶음(모델·주소, 폴더의 여는 길)에 모았다. `races`·`generation`·`controller`의 기존 시험은 그대로 통과한다(G4·N4는 `setLevel` 대신 `setRightPanelWidth`로 기억을 바꾸게 고쳤다: 쓸 수 있는 폴더에서 `setLevel`은 이제 배치 파일을 쓴다).
  - "버리고 옮기기" 뒤 전환의 읽기가 실패하면(앞 모델 그대로) 편집은 버려지지 않고 `save-failed`인 채 남는다. 편집은 새 편집기를 만들 때 버려지기 때문이다. 잃는 것보다 남는 것이 안전해 그대로 두었다.
  - 이름·표시 수준을 배치가 이미 가진 값으로 고르면 `layout.update` 없이 그 축의 덮어쓰기만 지운다(스펙 FR-12는 언제나 명령 하나. 배치에 `display`가 없을 때 논리명을 눌러 파일만 바뀌는 쓰기를 피했다).
  - 2.24 재판단: `not-editable`·`not-writable`은 명령 기록에 적지 않는 전반의 선택을 유지한다. 편집이 코어에 가지 않았고, AC-03의 다시 실행이 그 `code`를 낼 수 없다(부록 F의 "거부 줄은 같은 `code`"와 맞지 않는다). `debug.test.ts`에 그 뜻을 시험으로 적었다.
  - `drop-readonly`를 내는 곳은 아직 없다. 끌어놓은 핸들을 `readwrite`로 올릴 수 있는지(사람 확인 H2)를 단계 6(6.06·6.17)에서 본 뒤 정한다. 종류·글·버튼·수명(다른 모델에서 내림)은 있다.
  - F09의 `reload-error` 띠의 이유는 이스케이프하지 않은 그대로다(F10의 띠에만 `noticeReason`).
  - AC-14 측정 구간의 쓰기: `execute`가 시작한 쓰기는 비동기로 같이 돌고(충돌 확인 읽기와 한 파일 쓰기라 JS 일이 작다), 감시의 다시 읽기는 300 ms 모으기 뒤라 구간 밖이다. 편집기 준비 비용은 브라우저가 아닌 Node에서 쟀다(아래).
- **관문**(모두 통과)

  | 명령                                                         | 결과                                                     | 시간                       |
  | ------------------------------------------------------------ | -------------------------------------------------------- | -------------------------- |
  | `pnpm build`                                                 | 통과. JS 959.44 kB(gzip 303.11 kB), CSS 26.25 kB          | —                          |
  | `pnpm test --project unit --project web-dom packages/web`    | 49파일, 991 통과(전반 뒤 948에서)                         | 9 s                        |
  | `pnpm lint`                                                  | ESLint·prettier·타입 검사 통과                            | —                          |
  | `pnpm test:e2e`                                              | 72 통과(18파일). 실패 없음                                | 4.2 분(실시간 3분 57초)    |
  | `ERDMAKER_AC14_RECORD_ONLY=1 pnpm test:e2e:perf --grep "AC-14"` | 1 통과. 아래 값                                        | 3.2 분(시험 54 s)          |
  | `pnpm test`(전체 한 번)                                       | 249파일 통과·1 건너뜀, 7,665 통과·3 건너뜀                | 2분 53초                   |

  AC-14 예비 값(363 테이블, 전체 탭, 1920×1080, 헤드리스, 회마다 새 컨텍스트, `attribute.update`의 `definition`)

  | 회     | 호출부터 두 프레임 뒤까지 | 50 ms 넘는 긴 작업 |
  | ------ | ------------------------- | ------------------ |
  | 1      | 98.6 ms                   | 1                  |
  | 2      | 86.8 ms                   | 1                  |
  | 3      | 87.2 ms                   | 1                  |
  | 중앙값 | **87.2 ms**(예산 250)     | **1**(예산 1 이하) |

  편집기 준비(Node, 같은 모델, 관문 아님): `listReservedFiles` 1.7 ms(예약 경로 843개), `createEditor` 52.8 ms. 예산 안이라 4.08의 "바뀐 노드만 다시 만들기"는 지금 필요 없다. 번들은 F09 뒤 전반의 957.5 kB에서 959.44 kB(+1.9 kB)다.

### 단계 2 리뷰 1회차 수정 (2026-12-18 18:05)

- **시험을 먼저 썼다**: `edit-session.test.ts`의 새 묶음 "단계 2 리뷰 1회차"(15개)와 `debug.test.ts`의 하나(#9). 고치기 전 코드에서 16개 모두 지적한 까닭으로 실패했다(예: #1 쓰기 2번, #2 `granted`, #4 `save: 'failed'`, #8 `first`, #9 `Cannot freeze array buffer views with elements`, #11 줄바꿈 그대로). 경합은 손으로 답하는 권한 요청(`askWritePermission` 대체), 손으로 답하는 폴더 선택 창, 지연 어댑터(`hold`·`failNext`)로 차례를 정해 쓴다.
- **권한 요청**(`edit.ts`, #1·#2·#5·#6): 요청은 하나뿐이다(`request`). 다시 누른 "다시 시도"는 그 요청에 붙는다. 바깥에서 권한을 정하면(다른 폴더, 없음) `epoch`가 올라 그 전 요청의 답은 버린다(`null`: `execute`는 `not-editable`, 다시 시도는 아무것도 하지 않는다). 다시 시도는 답이 온 뒤에도 막힘·버림·`open()`·같은 저장 줄을 다시 본다. 요청이 도는 동안 `waiting()`이 참이고 컨트롤러의 `busy()`가 그것을 센다. 답 뒤의 일(다시 쓰기의 시작)이 끝난 다음 `settled`로 `whenIdle`을 깨운다.
- **"버리고 옮기기"는 누른 때 버린다**(`edit.ts`의 `discard`, `controller.ts`의 `resolveUnsaved`, #3): 저장 줄을 멈추고 저장한 모델 `S`로 편집기와 저장 줄을 새로 만들어(같은 디스크 기록) 화면에 `S`를 보이고 기록에 `reset`(`switch`)을 적은 뒤 미룬 다시 읽기를 풀고(`clean`), 그다음 전환을 시작한다. 그래서 전환의 읽기가 실패하거나(`reload-error`) 새 선택으로 버려져도 편집은 없고, 충돌에서 왔어도 `halt`가 남지 않아 편집과 다시 읽기가 이어진다. 단계 2 후반 기록의 "전환의 읽기가 실패하면 편집이 `save-failed`인 채 남는다"는 이것으로 바뀌었다. 전환이 성공하면 기록 끝은 전처럼 새 모델의 `reset`(`switch`)이다(폴더를 여는 길은 기록을 비운다).
- **쓰는 중 실행 취소로 `S`에 돌아온 뒤 그 쓰기가 실패**(`save.ts`의 `halted`, #4): 실패(변경 없음)와 충돌은 그때 `M === S`면 멈추지 않고 `recover()`(앞 상태, `clean`)한다. 그래서 `save-failed`가 없고 미룬 다시 읽기가 돈다. 디스크를 바꾼 실패(`partial`)는 전처럼 다시 읽는다.
- **버린 편집은 남은 편집이 아니다**(`edit.ts`의 `pending`, `controller.ts`의 `dropMootUnsaved`, #7): `save-partial`이나 "밖의 것 받기"로 편집을 버린 뒤에는 `pending()`과 `state().edit.pending`이 거짓이라 떠나기가 묻지 않는다(쓰기를 기다리던 떠나기도 곧바로 간다). 새 편집기가 남은 것 없이 붙으면(`attachEditor`) 떠 있는 `dialog-unsaved`와 그 막힘을 거둔다. 이 둘째는 첫째 뒤로는 알려진 흐름에서 생기지 않는 지킴이다.
- **떠나기의 차례는 물은 때다**(`controller.ts`의 `askLeave`·`entered`, #8): 여는 길(`openFolder`·`openDropped`·`openOpfsFolder`·`reopenLost`·`start`)은 핸들을 사용자 동작 안에서 먼저 청한 뒤 곧바로 번호를 받고, 핸들이 온 뒤 `beforeLeave`에 그 번호를 낸다. 더 나중에 물은 떠나기가 이미 들어왔으면 버린다. 선택 창이 늦게 답한 앞의 "폴더 열기"가 뒤의 것이나 뒤에 고른 모델 전환을 덮지 않는다. 선택 창을 닫으면(핸들 없음) 번호만 쓰이고 기다리던 떠나기는 그대로다.
- **`stayHere`는 모델 전환만 버린다**(#10): 기다리는 떠나기의 종류(`model`·`folder`)를 적어 두고, 지금 모델을 가리키는 주소(`#/m/./table/x`, 뒤로 가기)는 가장 새 떠나기가 모델 전환일 때만 그것을 버린다. 기다리는 폴더 열기는 남는다.
- **`reload-error`의 이유도 한 줄**(#11): F09의 띠 네 곳(`failed`, `openFailed`, 전환 실패, 다시 읽기 실패)이 `noticeReason`을 쓴다(부록 E.2의 "F09의 띠와 같다"). 단계 2 후반 기록의 "이스케이프하지 않은 그대로"는 이것으로 바뀌었다. 예제 열기 실패의 `exampleError`(시작 화면의 글)는 띠가 아니라 그대로다. F09 시험의 기대(`'boom'` 등 한 줄)는 바뀌지 않았다.
- **기록의 사본**(`debug.ts`의 `deepFreeze`, #9): 원소가 있는 형식 배열은 얼릴 수 없어(`Object.freeze`가 던진다) 그 값만 얼리지 않고 사본으로 둔다. 기록은 `structuredClone` 그대로이고(부록 F) `commands()`는 던지지 않는다. 호출자가 사본을 고쳐도 기록은 그대로다.
- **스펙을 코드에 맞췄다**(#12~15. 코드는 그대로): AC-23(권한 `denied`도 `not-editable`, `not-writable`은 `prompt`에서 받지 못했을 때뿐. 시험 "denied when opened"와 `debug.test.ts`의 AC-23이 그 `code`를 본다), FR-04 1·2번과 부록 F(코어에 가기 전의 거부는 기록에 적지 않는다), FR-08과 부록 E.4(`nothing-to-redo`도 기록에만 적고 토스트가 없다), FR-12(배치가 이미 가진 값을 고르면 명령 없이 그 축의 덮어쓰기만 지운다).
- **고친 파일**: `packages/web/src/state/{edit,save,controller}.ts`, `src/debug.ts`, 시험 `src/state/edit-session.test.ts`(+15), `src/debug.test.ts`(+1), 문서 `docs/specs/canvas-edit-entity{,-appendix}.md`, 이 계획. 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                                                   | 시간          |
  | --------------------------------------------------------- | ------------------------------------------------------ | ------------- |
  | `pnpm build`                                              | 통과                                                   | —             |
  | `pnpm test --project unit --project web-dom packages/web` | 49파일, 1,007 통과(991에서 +16)                        | 10 s          |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                         | —             |
  | `pnpm test:e2e`                                           | 72 통과(18파일)                                        | 4.0 분        |
  | `pnpm test`(전체)                                         | 249파일 통과·1 건너뜀, 7,681 통과·3 건너뜀             | 2분 49초      |

  `git diff --stat main -- packages/core packages/mcp/src format`은 단계 1의 코어 변경(12파일)뿐이다.

### 단계 2 리뷰 2회차 수정 (2026-12-18 18:27)

- **시험을 먼저 썼다**: `edit-session.test.ts`의 새 묶음 "단계 2 리뷰 2회차"(11개). 고치기 전 코드에서 7개가 지적한 까닭으로 실패했다: #1 끌어놓기·OPFS 열기의 "A 핸들이 먼저 옴"(둘 다 `A`가 열림. "B가 먼저 옴"은 고치기 전에도 통과했다. 세대 검사가 뒤의 B를 버린 것이고, 다른 리뷰어의 "뒤의 것이 이긴다"는 B가 먼저 올 때만 맞았다), #2 둘(`permission: 'granted'`), #3(쓰기 2번), #4 "저장한 적 있음"(`save: 'idle'`), #5(`reload-error`). 나머지 넷(#1의 "B가 먼저" 둘, #4 "저장한 적 없음", #6 기록의 꼴)은 지금 동작을 못 박는 시험이다.
- **떠나기의 차례는 번호만 본다**(`controller.ts`의 `openDropped`·`openOpfsFolder`, #1): 핸들을 기다린 뒤의 세대 검사(`gens.isCurrent(held)`)를 뺐다. 먼저 든 떠나기가 `beginFolder`로 세대를 올리면 뒤에 물은 것이 버려졌다. 이제 `beforeLeave`의 번호(`asked < entered`)만 차례를 정한다. 끌어놓은 것이 폴더가 아닐 때의 `dropRefused`는 그 뒤로 다른 떠나기를 묻지 않았을 때(`asked === asks`)만 적는다.
- **`NotAllowedError`는 어느 길이든 권한을 `prompt`로**(`save.ts`의 새 사건 `threw`, `edit.ts`, #2): 충돌 확인의 읽기나 `writeChanges`가 던지면 결과(실패, 일부 저장, 실행 취소로 인한 `recover`)를 가르기 전에 `threw(error)`를 먼저 알린다. 편집 세션은 그것이 `NotAllowedError`면 `showPermission('prompt')`한다. `failed`에 있던 같은 줄은 뺐다.
- **"다시 시도"는 `granted`일 때만 곧바로 쓴다**(`edit.ts`의 `retry`, #3): `prompt`는 청하고, `denied`(와 `none`)는 아무것도 하지 않는다.
- **버린 뒤의 저장 상태**(`save.ts`의 `rest`, `edit.ts`의 `discard`, #4): 저장 줄이 "쓸 것이 없을 때의 상태"(`rest`: 이 줄이나 이어받은 줄에서 쓰기가 성공했으면 `saved`, 아니면 `idle`)를 내보이고, `discard`가 새 줄을 그 값으로 시작한다. 전환이 실패하거나 밀려 원래 모델에 남아도 "파일에 저장됨"이 남는다.
- **실패한 다시 읽기도 저장에 밀린다**(`controller.ts`의 `reloadFolder`, #5): 실패 길에서도 폴더를 잃은 경우(`Lost`)가 아니면 성공 길과 같이 `overtaken(begun)`을 본다. 저장이 앞지른 읽기는 `reload-error`를 내지 않고 미룬 한 번을 더 읽는다. 폴더를 잃은 것은 저장과 상관없이 그대로 알린다(멈춘 저장 동안 미루면 영영 알리지 않게 된다).
- **스펙**(#6·#7과 위의 것): FR-06의 "전환과 세대"에 "버리고 옮기기"는 누른 때 편집을 버리고 떠나는 모델의 `reset`(`switch`)을 적으며 `edit.save`는 쓸 것이 없을 때의 값이고, 성공하면 새 모델의 `reset`이 뒤에 붙는다는 것, 그리고 차례는 요청한 때이며 지금 모델을 가리키는 주소는 기다리는 모델 전환만 버린다는 것을 더했다. 부록 I.2의 W10b도 같다. FR-05 "중간에 잃음"에 모든 `NotAllowedError` 길과 "다시 시도"의 세 경우를, FR-07 다시 읽기 1번에 실패한 읽기도 같다는 것을 적었다.
- **고친 파일**: `packages/web/src/state/{edit,save,controller}.ts`, 시험 `src/state/edit-session.test.ts`(+11), 문서 `docs/specs/canvas-edit-entity{,-appendix}.md`, 이 계획. 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                                       | 시간     |
  | --------------------------------------------------------- | ------------------------------------------ | -------- |
  | `pnpm build`                                              | 통과                                       | —        |
  | `pnpm test --project unit --project web-dom packages/web` | 49파일, 1,018 통과(1,007에서 +11)          | 9 s      |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과             | —        |
  | `pnpm test:e2e`                                           | 72 통과(18파일)                            | 3.9 분   |
  | `pnpm test`(전체)                                         | 249파일 통과·1 건너뜀, 7,692 통과·3 건너뜀 | 2분 51초 |

  `git diff --stat main -- packages/core packages/mcp/src format`은 단계 1의 코어 변경(12파일)뿐이다.

### 단계 2 리뷰 3회차 수정(리뷰 없이 사용자 승인으로 진행) (2026-12-18 20:55)

리뷰의 마지막 세 지적을 고쳤다. 사용자 결정으로 따로 리뷰를 돌리지 않았다. 2회차의 `openDropped`·`openOpfsFolder`처럼 차례는 요청한 때 받은 번호 하나로만 정하고, 답이 온 뒤의 세대·세션 검사로 뒤의 요청을 버리지 않는다.

- **시험을 먼저 썼다**: `edit-session.test.ts`의 새 묶음 "단계 2 리뷰 3회차"(14개). 고치기 전 코드에서 4개가 지적한 까닭으로 실패했다: #1 "A 다시 열기 → B 폴더 열기, A가 먼저 답함"(A가 열림. 답 뒤에 받은 번호가 B보다 컸다)과 "B → A, B가 먼저 옴"(B가 열림. 세대 검사가 뒤의 A를 버렸다), #2 잃은 폴더의 다시 열기(골라 연 폴더, OPFS) "B → A, B가 먼저 옴"(B가 열림. `session !== s`가 뒤의 다시 열기를 버렸다). 나머지 열(#1·#2의 다른 차례, `start()`와 사용자의 OPFS 열기의 두 차례)은 지금 동작을 못 박는 시험이다. `start()`의 번호는 언제나 가장 앞이라 세대 검사가 뒤의 요청을 버린 적은 없었다.
- **시작 화면의 "다시 열기"**(`store.ts`의 `reopenRemembered`, 새 의존 `askLeave`, `controller.ts`의 `onFolderGranted`, #1): 읽기 권한을 클릭 안에서 먼저 청한 뒤 곧바로 번호를 받고, 허락되면 `onFolderGranted(handle, asked)`로 그 번호를 `openRoot`를 거쳐 `beforeLeave`에 낸다. 허락 뒤의 세대·`remembered` 검사는 뺐다(뒤에 물은 것이 이미 들어왔으면 `beforeLeave`가 버린다). 거절(`denied`)을 시작 화면에 적는 것은 떠나기가 아니라 그대로 `remembered`와 폴더 세대가 같을 때만 한다. `askLeave`가 없는 저장소(시작 화면 구성요소 시험)는 번호 없이(`undefined`) 부르고 `beforeLeave`가 그때 번호를 받는다. `StartScreen.test.tsx`의 AC-09 기대를 `(handle, undefined)`로 고쳤다.
- **잃은 폴더의 "다시 열기"와 시작**(`controller.ts`의 `reopenLost`·`start`, #2): `reopenLost`는 답 뒤의 `session !== s`를 빼고 `disposed`만 본다(골라 연 폴더와 OPFS 둘 다). `start`는 답 뒤의 `!gens.isCurrent(held)`를 `asked < entered`(뒤에 물은 떠나기가 이미 들어옴)와 `disposed`로 바꿨다. 기억한 폴더의 권한 상태를 시작 화면에 적는 것은 전처럼 `commit(held)`다.
- **스펙**(#3와 위의 것): FR-06 "실패"에 성공한 `writeText`·`remove`가 없어도 실패한 경로를 한 번 다시 읽어 디스크 글 기록과 다르면 `save-partial`이라는 것(분석 5.2, 2.06, `save.ts`의 `untouched`. 다시 읽기가 실패하면 "아무것도 안 바꿈")을 더했다. FR-06 "전환과 세대"의 차례에 두 다시 열기와 `start`를 적고, 답 뒤에는 번호만 본다는 것을 더했다.
- **고친 파일**: `packages/web/src/state/{store,controller}.ts`, 시험 `src/state/edit-session.test.ts`(+14), `src/ui/StartScreen.test.tsx`(기대 하나), 문서 `docs/specs/canvas-edit-entity.md`, 이 계획. 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                                       | 시간     |
  | --------------------------------------------------------- | ------------------------------------------ | -------- |
  | `pnpm build`                                              | 통과                                       | —        |
  | `pnpm test --project unit --project web-dom packages/web` | 49파일, 1,032 통과(1,018에서 +14)          | 11 s     |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과             | —        |
  | `pnpm test:e2e`                                           | 72 통과(18파일)                            | 4.0 분   |
  | `pnpm test`(전체)                                         | 249파일 통과·1 건너뜀, 7,706 통과·3 건너뜀 | 2분 45초 |

  `git diff --stat main -- packages/core packages/mcp/src format`은 단계 1의 코어 변경(12파일)뿐이다.

### 단계 3 (전반 3.01~3.06) (2026-12-18 22:38)

- **작업**: 3.01~3.06 완료. 과제마다 시험을 먼저 써서 실패를 본 뒤 구현했다(3.01~3.03·3.04는 모듈이 없어 실패, 3.05는 17개, 3.06은 14개 실패). 3.07~3.12는 후반 몫이다.
- **만든 파일(9)**
  - 순수 함수: `packages/web/src/view/type-text{,.test}.ts`(부록 C.3 파서 `parseTypeText`, 처음 글 `typeEditText`, 도메인 이름 목록 `domainChoices`, 시험 13개), `src/view/edit-commands{,.test}.ts`(부록 C.2의 명령: `pkCommand`, `notNullCommand`, `moveCommand`, `deleteChoice`·`deleteCommand`, `attributeNameCommand`, `typeCommand`, `entityFieldCommand`, `attributeFieldCommand`, `areaCommand`, 시험 24개), `src/view/new-entity{,.test}.ts`(ID 제안 `suggestEntityId`, ID 검사 `entityIdError`, 자리 `newEntityPlace`, 만들기 묶음 `newEntityCommand`, 시험 11개)
  - 구성요소: `src/ui/right/EditableCell.tsx`(결정 9와 분석 5.1), `src/ui/right/editable.ts`(`canEdit`: 상태로 본 결정 25), `src/ui/right/EntityForm.tsx`(엔터티 폼, `FormField`·`ChoiceField`, 주제영역 체크), `src/ui/right/AttrForm.tsx`(속성 폼과 읽기 필드)
- **고친 파일(5)**: `src/ui/right/{AttrTable,AttributesTab}.tsx`, `src/ui/RightPanel.test.tsx`(F09의 머리·열 머리·칸 기대를 새 표와 폼으로 바꾸고 편집 칸 12개, 속성 표 13개, 엔터티 폼 8개, 속성 폼 5개를 더했다), `src/styles.css`(새 칸·입력·체크 상자·작은 버튼·폼의 자리. 끝에 한 덩어리), `src/ui/theme.ts`(칸 아래 오류 글자 `dangerText` `#c10007`과 흰 바탕의 짝).
- **지운 파일**: 없음. 파괴적 작업: 없음(속성 표의 PK 끔이 마지막 키면 `key.delete`이고, 코어가 거부하면 토스트다). 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **설계(후반이 쓸 것)**
  - `EditableCell`(`kind`): `cell`은 닫힌 동안 버튼(`display`를 보임)이고 누르거나 Enter면 입력란으로 열린다. `field`는 언제나 입력란, `text`는 글상자(Ctrl+Enter). `data-testid`는 닫힌 버튼과 열린 입력란이 같은 값을 갖는다. 초안은 컴포넌트 상태라 모델이 바뀌어도 남고, 입력이 모델의 값과 다를 때만 `data-editing="true"`다. 커밋은 `toEdit(text)`(`FieldEdit`: `{ command }`·`{ error }`·`{}`)를 커밋한 때의 모델로 부르고, 명령은 이벤트 안에서 곧바로 `store.execute`에 넘긴다(권한 요청이 사용자 동작 안에 든다). 답을 기다리는 동안 두 번째 커밋(Enter 뒤의 blur)은 무시한다. 거부(권한·코어 모두)면 글이 남고, 성공이나 같은 값이면 닫히며 Enter·Escape면 초점이 닫힌 버튼으로 돌아온다. 한글 조합 중의 Enter는 무시한다.
  - `canEdit(state)`: `status === 'ready'`, `switching === null`, 폴더를 잃지 않음, 권한 `granted`·`prompt`, 대화상자 없음. 권한 요청이 도는 동안(`waiting`)은 상태에 없어 보지 않는다(그 칸만 커밋을 막는다). 칸은 꺼지면 `aria-disabled="true"`이고 체크 상자·선택 상자는 `disabled`도 단다. 순서 버튼은 `aria-disabled`만 달고 탭 순서에 남는다.
  - 속성 표: 열은 키(PK 체크 `attr-row-<id>-pk`와 `FK`·`AK` 글 `.attr-marks`), 이름(`-name`, 지금 이름 설정의 이름. 다른 쪽 이름은 `.attr-other-name`), 타입(`-type`, 닫힌 칸은 F09의 두 줄, 열면 논리 표기와 표의 `datalist`), NOT NULL(`-notnull`), 순서(`-up`·`-down`, 머리는 숨긴 글 "순서"). 이름·타입 칸의 입력 오류는 같은 `attr-row-<id>-error`다. 줄을 누르면 그 속성을 고른다. 위·아래 버튼의 클릭은 연결했다. 3.07은 `attr-add` 줄(`<tfoot>`), 지우기, 줄의 `Delete`·`Alt+화살표`를 더한다.
  - 이주된 속성의 잠금 글은 `AttrTable.tsx`의 `MIGRATED_TITLE`이다. 속성 폼은 이름 둘·범위·타입·NOT NULL을 잠그고 정의·메모는 연다.
  - 엔터티 폼: `entity-form` 안의 `entity-header`(`h2`에 논리명, `entity-id`)와 필드 `entity-field-{name,physical-name,schema,scope,definition,note}`. 폼 필드의 입력 오류는 `<testid>-error`(예: `entity-field-name-error`, `attr-field-type-error`)다. 주제영역은 `entity-areas` 목록(트리 차례)의 체크 `entity-area-<id>`와 멤버만의 링크 `entity-area-link-<id>`, 없으면 `entity-areas-empty`. `entity-delete`는 아직 없다(3.09가 대화상자와 함께 단다. 꺼진 버튼으로 미리 두지 않았다).
  - 속성 폼: `attr-form`(`attr-id`), `attr-field-{name,physical-name,scope,type,notnull,definition,note}`, 읽기 필드 `attr-facts`(기본값, 허용값, 용어 `이름 (ID)`, 물리 타입은 `typeText(…, 'physical')`, 이주 출처 `<관계>: <부모 논리명>.<부모 속성 논리명>`). `attr-delete`는 3.07 몫이다.
  - `AttributesTab`은 폼·표·속성 폼을 엔터티(와 속성) ID로 키를 달아 다른 엔터티로 옮기면 초안이 따라가지 않는다.
  - 3.08이 쓸 것: `suggestEntityId`, `entityIdError`, `NAME_REQUIRED`, `ENTITY_ID_ERROR`, `newEntityCommand({ id, name, physicalName, tab, place, pinned })`. 4.03이 쓸 것: `newEntityPlace(center, toFlow, taken)`. 3.09가 쓸 것: `deleteChoice(model, tab, entity)`(`area`·`outside`·`all`과 관계·서브타입 수), `deleteCommand`.
- **계획·스펙·분석과 다른 것**
  - 타입 칸의 명령은 다른 쪽을 함께 지운다: 도메인이면 `set: { domain }, unset: ['type']`, 타입이면 `set: { type }, unset: ['domain']`(부록 C.2는 `set`만 적었다). 형식이 둘을 함께 받지 않는다(`entity.schema.json`의 `not: required [domain, type]`). 같은 도메인·같은 타입이면 명령이 없다.
  - 부록 C.1의 ID 글 "ID는 영문 소문자·숫자·`_`·`-`로 63자까지입니다"의 역따옴표는 문서의 꼴로 보고 화면 글에는 넣지 않았다.
  - 칸 아래 오류 글자의 색은 Design System의 `#c10007`이고 `theme.ts`에 짝을 더했다(F09 대비 시험이 글자 색을 모두 본다). 보조 글자는 아직 F09의 `#5a6577`이다. 새 칸의 포커스는 Design System의 고리(`--primary` 16%, 3px)다.
  - 부록 D에 없는 ID를 더했다: `entity-id`, `entity-areas`, `attr-id`, `attr-facts`, 폼 필드의 `-error`.
  - 속성의 허용값은 그 속성 자신의 `validValues`만 보인다(도메인의 것은 보이지 않는다).
- **후반이 알아야 할 것**: 표가 바뀌어 `e2e/a11y.spec.ts`의 둘이 실패한다(3.12 몫). 50행의 "정의 열 160px"는 마지막 열이 순서 버튼이라서, 66행의 "Tab이 닿는 곳의 2px 고리"는 오른쪽 패널의 탭 멈춤이 늘어 80번 안에 `search-input`에 닿지 못하고 새 칸의 고리 색이 F09의 강조색이 아니라서다. `canvas.spec.ts` 209행(`entity-header`의 `카테고리`)과 `url.spec.ts`의 `tbody tr` 일곱 줄, `search.spec.ts`의 강조 줄은 그대로 통과한다.
- **관문**

  | 명령                                                                                       | 결과                                                     | 시간   |
  | ------------------------------------------------------------------------------------------ | -------------------------------------------------------- | ------ |
  | `pnpm build`                                                                               | 통과. JS 973.80 kB(gzip 307.46 kB), CSS 28.49 kB          | —      |
  | `pnpm test --project unit --project web-dom packages/web`                                  | 52파일, 1,117 통과(1,032에서 +85)                         | 11 s   |
  | `pnpm lint`                                                                                | ESLint·prettier·타입 검사 통과                            | —      |
  | `pnpm exec playwright test -c packages/web e2e/{a11y,canvas,url,search}.spec.ts`(확인용)   | 28 통과, 2 실패(`a11y` 50행·66행. 위의 까닭, 3.12 몫)     | 2.9 분 |

  E2E 파일은 고치지 않았고 전체 `pnpm test:e2e`는 이 반에서 돌리지 않았다.

### 단계 3 (후반 3.07~3.12) (2026-12-18 23:06)

- **작업**: 3.07~3.12 완료. 과제마다 시험을 먼저 써서 실패를 본 뒤 구현했다(3.07은 명령 함수 3개·구성요소 11개, 3.08은 9개, 3.09는 7개, 3.10의 문제 줄은 2개 실패. 3.10의 `testids`와 3.11·3.12의 E2E는 앞 과제의 구현 위에서 쓴 확인이다). 단계 3이 끝났다.
- **만든 파일(2)**: `packages/web/src/ui/right/NewEntityForm.tsx`(새 엔터티 폼), `src/ui/dialogs/Delete.tsx`(지우기 대화상자 `DeleteDialog`)
- **고친 파일(15)**
  - 구성요소: `src/ui/right/AttrTable.tsx`(`<tfoot>`의 `attr-add` 줄, 줄의 `tabIndex=0`과 `Delete`·`Alt+↑↓`, 그 뒤 초점), `AttrForm.tsx`(`attr-delete`), `EntityForm.tsx`(`entity-delete`와 대화상자), `RightPanel.tsx`(폼이 열리면 속성 탭 자리에 새 엔터티 폼)
  - 상태: `src/state/store.ts`(`newEntity`, `openNewEntity(make)`, `closeNewEntity()`. `select`가 엔터티를 고르거나 `revealEntity`가 드러내면 폼을 닫는다), `src/state/controller.ts`(폴더·모델을 열 때 `newEntity: null`)
  - 순수 함수: `src/view/edit-commands.ts`(`addAttributeCommand`, `deleteAttributeCommand`), `src/view/panel.ts`(`issuePlace`: 줄이 없으면 `<file> <path>`, 경로가 `''`이면 파일만)
  - 모양: `src/styles.css`(표의 `table-layout: fixed`와 키 56·NOT NULL 52·순서 80px, 이름·타입 칸의 `overflow-wrap: anywhere`, 줄의 포커스 고리, `.button.small`·`.button.destructive`·`[aria-disabled]`, `.form-actions`, 대화상자의 바탕·카드·제목·버튼. F09의 `.attr-definition` 규칙은 지웠다), `src/ui/theme.ts`(`foreground` `#0c0a09`, `destructive` `#e7000b`와 두 짝)
  - 시험: `src/view/edit-commands.test.ts`(+3), `src/ui/RightPanel.test.tsx`(+28: 더하기·지우기·순서 12, 새 엔터티 폼 9, 지우기 대화상자 7), `src/ui/IssuesTab.test.tsx`(+2), `src/ui/testids.test.tsx`(+7), `e2e/canvas.spec.ts`(209행 뒤 `entity-field-name`의 `카테고리`), `e2e/a11y.spec.ts`(아래)
- **지운 파일**: 없음. 파괴적 작업: 화면에서 내는 `attribute.delete`(묻지 않는다. 실행 취소가 있다)와 대화상자 뒤의 `entity.delete`·`subjectArea.removeEntities`. 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **설계(단계 4가 쓸 것)**
  - 새 엔터티 폼: 4.03의 `add-entity`는 `openNewEntity(make)`를 부른다. `make({ id, name, physicalName })`가 누를 때의 명령을 만든다(탭·가운데 자리·격자 고정은 여는 쪽이 안다. `newEntityCommand`에 넘기면 된다). 폼은 `make`의 명령을 그 클릭 안에서 `execute`에 넘기고, 성공하면 `revealEntity(id)`(필터가 가리면 푸는 F09 FR-14)로 고르며 폼이 닫힌다. `id-taken`이면 ID 칸 아래 `new-entity-error`에 코어의 문구, 그 밖의 거부는 토스트·띠이고 폼과 글이 남는다. 논리명 칸에 처음 초점이 간다. **성공 뒤 `attr-add`로 초점 옮기기는 하지 않았다**(4.03 몫).
  - `new-entity-error`는 하나이고 그 오류의 칸(논리명이나 ID) 아래에 붙는다.
  - 지우기 대화상자는 `EntityForm`의 지역 상태다(저장소의 `dialog`가 아니다. 저장소의 `dialog`가 있으면 결정 25로 편집이 막혀 확인 버튼의 명령이 거부된다). 4.04가 캔버스의 `Delete`로 열려면 `DeleteDialog({ model, tab, entity, onClose })`를 그대로 쓰고 열림 상태를 위로 올린다. 대화상자는 `deleteChoice`·`deleteCommand`로 명령을 만들고 고른 뒤 닫고서 `execute`한다. 처음 초점은 "취소"이고 닫히면 연 곳(살아 있으면)으로 돌아간다. 초점 가두기는 대화상자 안의 버튼 사이 `Tab`·`Shift+Tab`이다. 글은 부록 E.3이고 둘째 줄은 0인 수를 빼고 `…와 자식 엔터티의 이주된 속성도 없어집니다.`다.
  - 속성 표: 줄(`attr-row-<id>`)이 탭 멈춤이고 `Delete`·`Alt+↑↓`는 이벤트가 줄 자체에서 났을 때만이다(칸의 입력란·체크 상자·버튼 안에서는 그것의 키다). 지우면 같은 자리의 줄(없으면 끝 줄, 그것도 없으면 `attr-add`)로, 옮기면 그 줄로 초점이 간다(모델이 바뀐 뒤의 `useLayoutEffect`. 거부면 초점 예약을 지운다). `attr-add`는 공백뿐인 글이면 아무것도 하지 않고, 성공하면 비우며 초점이 남는다. 코어의 거부만 `attr-add-error`(코어의 문구)이고 `not-editable`·`not-writable`은 띠의 몫이라 칸 아래 글이 없다.
- **계획·스펙·분석과 다른 것**
  - `attr-add-error`의 구성요소 시험은 저장소의 `execute`를 거부를 돌려주는 가짜로 바꿔서 본다. 코어의 `attribute.create`가 화면에서 낼 수 있는 이름(빈 글 말고)을 사실상 모두 받아(같은 물리명, 제어 문자, 5,000자도 통과) 실제 거부를 만들 방법이 없었다.
  - 새 엔터티 폼의 열림을 저장소의 상태(`newEntity`)로 두었다. 계획은 파일만 적었지만 4.03의 탭 줄 버튼이 열고 FR-09대로 다른 엔터티를 고르면 닫혀야 해서다. 엔터티를 고르지 않는 `select(null)`(필터로 선택이 풀림 등)은 폼을 닫지 않는다.
  - 3.12의 E2E: 표 시험은 열 머리 `키·이름·타입·NOT NULL·순서`, 일곱 줄의 여섯 칸이 보이는지, 420px와 구분선을 `ArrowRight`로 좁힌 320px에서 `.panel-content`가 옆으로 넘치지 않고 순서·NOT NULL 칸이 패널 오른쪽 끝을 넘지 않는지(속성 폼을 연 채)를 본다. 포커스 시험은 한 바퀴(처음 멈춘 곳에 돌아올 때까지, 600번 한도)를 돌고, 고리는 F09의 2px 강조색이나 Design System의 3px(`--primary` 16%. 브라우저가 계산한 `oklab` 값과 끝자리 0.001 안에서 같은지) 둘 중 하나면 된다. 닿아야 할 곳에 `entity-field-name`, `entity-area-sales`, `entity-delete`, `attr-row-ord_no`와 그 다섯 칸, `attr-add`를 더했다. F09의 `outline` 2px 강조색 고리는 Phase 5가 바꿀 때까지 그대로 받는다.
  - 표의 열 너비를 고정해 320px에서 이름·타입 칸은 약 42px 안쪽이라 긴 이름은 여러 줄로 꺾인다(넘치지 않게 하는 쪽을 골랐다).
  - 이 컴퓨터의 Playwright Chromium이 `chromium-1259`뿐이라 첫 E2E가 실행 파일이 없어 실패했다. CLAUDE.md의 `pnpm exec playwright install chromium`으로 `1255`의 헤드리스 셸을 받은 뒤 통과했다(저장소 변경 없음).
- **관문**

  | 명령                                                      | 결과                                                     | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 981.78 kB(gzip 309.57 kB), CSS 30.12 kB          | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 52파일, 1,157 통과(1,117에서 +40)                         | 13 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                            | —      |
  | `pnpm test:e2e`                                           | 72 통과(18파일)                                           | 3.9 분 |

### 단계 3 리뷰 1회차 수정 (2026-12-18 23:26)

- **시험을 먼저 썼다**: `view/edit-commands.test.ts`의 묶음 "appendix C.3: the opening text committed unchanged gives no command"(4개)와 멤버 수 하나, `ui/RightPanel.test.tsx`의 새 묶음 "단계 3 리뷰 1회차"(6개)와 "좁은 속성 표"(2개). 타입 칸의 넷은 고치기 전 코드에서 지적한 까닭대로 실패했다(`scale`이 빠진 명령, 첫 도메인으로 바뀜, `integer` 도메인으로 바뀜, 사전에 없는 도메인 ID가 오류). 이름 초안·`Escape`·대화상자 단축키 셋은 고친 줄을 잠시 되돌려 실패하는 것을 보았다.
- **타입 칸을 그대로 커밋하면 명령이 없다**(`edit-commands.ts`의 `typeCommand`, 부록 C.3): 뗀 글이 칸을 연 글(`typeEditText`)과 같으면 읽기 전에 `{}`다. 다른 글을 적은 때만 C.3의 차례(도메인 이름이 먼저)로 읽는다.
- **이름 초안은 연 이름에 묶인다**(`AttrTable.tsx`의 `NameCell`, 결정 9·분석 5.1): 스펙에 이름 전환 때의 초안 규칙이 없어, 적은 글을 잃지 않는 분석 5.1을 따라 버리지 않고 묶었다. `EditableCell`의 새 `onDraft`로 초안이 생길 때의 이름 설정을 기억하고, 커밋하거나 버릴 때까지 칸의 라벨·값·명령이 그 이름의 것이다. 끝나면 다시 이름 설정을 따른다.
- **새 엔터티 폼의 `Escape`**(`NewEntityForm.tsx`): `section`에서 받아 만들기·취소 버튼에 초점이 있어도 닫는다. 조합 중(`isComposing`)이면 그대로다. `Enter`는 입력란에서만 만든다.
- **대화상자의 초점 가두기**(`TopBar.tsx`, `dialogs/Delete.tsx`): 전역 `/`·`Ctrl+K`는 `[role="dialog"][aria-modal="true"]`가 떠 있으면 아무것도 하지 않는다(4.04가 대화상자 상태를 저장소로 올려도 그대로 맞다). 바탕을 누르면 `mousedown`의 기본 동작을 막아 초점이 `body`로 빠지지 않는다.
- **지우기의 멤버 수**(`deleteChoice`의 `areas`, 부록 E.3 고침): FR-10대로 멤버인 주제영역의 수를 둘째 줄에 더했다. 글은 "모델에서 지우면 관계 `<n>`개, 서브타입 `<m>`개, 주제영역 `<k>`곳의 자리와 자식 엔터티의 이주된 속성도 없어집니다."이고 관계가 0이면 "…도 없어집니다."로 끝난다(이주된 속성은 관계가 있을 때만 말한다). 부록 E.3과 결정 21의 글을 맞췄다.
- **칸 아래 글의 ID**: 이름 칸은 `attr-row-<id>-name-error`, 타입 칸은 `attr-row-<id>-type-error`다(부록 D·E.4 고침, `testids.test.tsx`가 둘을 따로 본다).
- **스키마 선택**(`EntityForm.tsx`의 `schemaOptions`): 매니페스트에 없는 `physical.schema`는 그 값을 선택지로 더해 보인다("없음"이 아니다).
- **CSS**(`styles.css`): 편집 중·틀린 입력란도 초점이면 3px 고리를 함께 둔다. 표 안 입력란은 높이 40이다(줄 높이 48 안에 든다). `.visually-hidden`은 표준 꼴(`margin -1px`, `padding 0`, `border 0`, `clip`, `clip-path`)이고 `.panel-content`가 `position: relative`라 숨긴 "순서" 머리가 페이지를 7px 늘이지 않는다. 표의 고정 열은 칸 여백 4를 넣어 키 48·NOT NULL 36·순서 56의 140px이고(320px 패널에서 이름·타입이 각 78px), NOT NULL 머리는 보이는 글 `NN`(`aria-hidden`)과 숨긴 글 "NOT NULL", `title`이다. 순서 버튼은 24px 둘이 나란하다. 이름·타입 칸은 `overflow-wrap: break-word`이고 물리명은 `_` 뒤에 `<wbr>`를 둔다(`breakable`, 이름 칸과 다른 쪽 이름). 폼 제목(엔터티 이름, "속성 …", "새 엔터티")은 카드 제목 16/24 · 600, `-0.03em`(`.form-title`)이고 속성 폼은 표와 24px 떨어져 1px `--border` 구분선 아래에 있다. 새 엔터티 폼의 만들기·취소는 대화상자 버튼과 같은 40px, 주 `#1447e6`, 보조 안쪽 1px `#e7e5e4`다(`theme.ts`의 `textPairs`에 흰 글자 on `primary`를 더했다).
- **접근성**: 닫힌 칸 버튼의 이름은 `<라벨>: <값>`(빈 물리명이면 자리 표시 글인 ID)이다. 폼 필드는 `FormField`가 `<label htmlFor>`로 이름을 주고 입력란·선택·체크 상자의 `aria-label`을 뺐다(`FormField`의 자식이 함수면 그 ID를 받는다). 멤버가 아닌 주제영역의 이름은 그 체크 상자의 `<label>`이라 누르면 켜진다(멤버인 영역의 이름은 F09 링크라 체크 상자가 `aria-label`을 지닌다).
- **E2E**(`e2e/a11y.spec.ts`): 열 머리는 접근 가능한 이름(`columnheader`)으로 `키·이름·타입·NOT NULL·순서`를 본다. 320px에서 가장 좁은 이름·타입 칸이 72px 이상인지, 420px와 320px에서 `document.documentElement.scrollHeight`가 창 높이와 같고 페이지가 내려가 있지 않은지를 더했다.
- **남긴 것**(지시대로 단계 5): 순서 버튼의 Feather 아이콘, 표 칸 여백·행 높이의 디자인 시스템 값, 체크 상자 초점 고리의 안쪽 선, 잠긴 칸의 `disabled`와 `aria-disabled`, `aria-describedby` 연결.
- **고친 파일**: `packages/web/src/view/edit-commands.ts`, `src/ui/right/{AttrTable,AttrForm,EditableCell,EntityForm,NewEntityForm}.tsx`, `src/ui/dialogs/Delete.tsx`, `src/ui/TopBar.tsx`, `src/ui/theme.ts`, `src/styles.css`, 시험 `src/view/edit-commands.test.ts`(+5), `src/ui/RightPanel.test.tsx`(+8, 지우기 글 둘과 열 머리 고침), `src/ui/testids.test.tsx`, `e2e/a11y.spec.ts`, 문서 `docs/specs/canvas-edit-entity{,-appendix}.md`, 이 계획. 코어와 `packages/mcp/src`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                              | 시간   |
  | --------------------------------------------------------- | --------------------------------- | ------ |
  | `pnpm build`                                              | 통과                              | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 52파일, 1,170 통과(1,157에서 +13) | 13 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과    | —      |
  | `pnpm test:e2e`                                           | 72 통과(18파일)                   | 3.9 분 |

### 단계 3 리뷰 2회차 수정 (2026-12-18 23:46)

- **시험을 먼저 썼다**: `ui/RightPanel.test.tsx`의 새 묶음 "단계 3 리뷰 2회차"(6개)와 `e2e/a11y.spec.ts`의 새 시험 하나. 고치기 전 코드에서 다섯이 지적한 까닭대로 실패했다(대화상자에 `tabindex`가 없음, 대화상자 안 `Ctrl+K`의 기본 동작이 그대로, 둘째 줄이 이름 설정을 따라 `주문일시`, 검증 탭에 다녀오면 물리명이 빈 글, 오류가 칸 안이라 `colspan`이 없음). 오류 줄 위의 `Delete`·`Alt+↑` 시험은 고치기 전에는 오류 줄이 없어 통과했고, 줄을 고른 선택자(`tr.attr-row`)를 잠시 `tr`로 되돌려 실패하는 것을 보았다. E2E는 머리의 줄바꿈 CSS를 잠시 빼서 320px에서 옆으로 밀리는 것(`sideways: true`)을 보았다.
- **대화상자 안의 누름**(`dialogs/Delete.tsx`): 바탕만이 아니라 제목·글 등 버튼이 아닌 곳의 `mousedown`도 기본 동작을 막아 초점이 있던 버튼에 그대로 있다. 대화상자 상자는 `tabIndex={-1}`이라 그래도 초점이 옮겨지면(터치 등) 상자 안에 남는다(`Tab`은 서지 않고 `.dialog:focus`는 선이 없다). 1회차 시험의 "상자 안 누름은 그대로"는 "버튼 위 누름은 그대로"로 고쳤다.
- **대화상자가 떠 있을 때의 `Ctrl+K`**(`TopBar.tsx`): 아무것도 하지 않지만 `preventDefault`는 한다(브라우저의 주소창 검색이 뜨지 않는다). `/`는 그대로 둔다.
- **이름 초안과 둘째 줄**(`AttrTable.tsx`): 초안이 묶인 이름(`bound`)을 `NameCell`에서 줄(`AttrRow`)로 올렸다. 둘째 줄(`.attr-other-name`)은 그 이름의 다른 쪽이다. 논리명 초안 중에 물리명으로 바꾸어도 위는 논리명 입력란, 아래는 물리명이고, 초안이 끝나면 다시 이름 설정을 따른다.
- **새 엔터티 폼과 검증 탭**(`RightPanel.tsx`): 폼이 열려 있는 동안은 검증 탭에서도 내리지 않고 `hidden`인 `div` 안에 둔다. 돌아오면 논리명·물리명·ID와 칸 아래 글이 그대로다(저장소의 `newEntity`는 그대로 `make`만 지닌다).
- **칸 아래 글의 자리**(`AttrTable.tsx`, `EditableCell.tsx`, 디자인 P1): 속성 표의 이름·타입 칸 오류는 칸 안이 아니라 그 줄 바로 아래의 줄(`tr.attr-error-row` > `td colSpan=5`)에 둔다. `EditableCell`의 새 `onError`가 오류를 알리고, 받으면 칸이 글을 스스로 그리지 않는다(폼 필드는 전처럼 입력란 아래). ID `attr-row-<id>-name-error`·`-type-error`와 `role="alert"`는 그대로이고 그 줄은 글이 있는 동안만 있다. 글 안의 예(`string(100)`, `decimal(12,2)`)는 `.error-token`(`white-space: nowrap`)이고 줄은 `overflow-wrap: break-word`다. 속성 줄에는 `attr-row` 클래스를 두어 `Delete`·`Alt+화살표` 뒤 초점을 줄 때 오류 줄을 세지 않는다. 고른 줄의 바탕은 그 아래 오류 줄까지 잇고, 둘 사이의 구분선은 없다. 표 안 입력란의 `datalist` 화살표(`::-webkit-calendar-picker-indicator`)는 숨긴다(Chromium의 기본 규칙이 `!important`라 이쪽도 `!important`다. 목록은 적을 때 그대로 뜬다). 부록 E.4에 그 줄의 자리를 적었다.
- **긴 ID**(`styles.css`): 엔터티 폼 머리(`.entity-header`)는 `flex-wrap: wrap`이고 그 자식과 `.form-title`은 `min-width: 0`, `overflow-wrap: anywhere`라 63자 ID가 320px 패널에서 줄을 바꾼다(속성 폼의 "속성 <id>"도).
- **짧은 물리명**(디자인 P2): 표 안 닫힌 칸 버튼과 둘째 줄의 가로 여백을 8에서 4로 줄였다. 320px에서 `ORD_NO`·`CUST_NO`는 한 줄이다(`ORD_DTM`·`CREATED_AT`는 여전히 `_` 뒤에서 나뉜다). 이름·타입 칸 72px 이상은 그대로 통과한다.
- **E2E**(`e2e/a11y.spec.ts`의 "F10 FR-13·14: at 320px a 63-character ID …"): `__erd.execute`로 ID 63자의 엔터티와 속성을 `sales`에 만들고 320px에서 엔터티 폼·속성 폼이 옆으로 밀리지 않는지, 타입 칸에 `???`를 커밋해 오류가 표 너비이고 세 줄 이하이며 예가 한 줄씩인지, 표 안의 `datalist` 화살표를 숨기는 규칙이 있는지를 본다. 오류가 없을 때 `tbody tr`이 7줄이라는 `url.spec.ts`·`a11y.spec.ts`의 셈은 그대로다(오류 줄을 세는 곳은 없다).
- **남긴 것**(지시대로 단계 5): 지우기 버튼의 위험 글자색, 대화상자 보조 버튼 글자색 토큰, 1회차까지 미룬 P2.
- **고친 파일**: `packages/web/src/ui/right/{AttrTable,EditableCell,RightPanel}.tsx`, `src/ui/dialogs/Delete.tsx`, `src/ui/TopBar.tsx`, `src/styles.css`, 시험 `src/ui/RightPanel.test.tsx`(+6, 1회차 시험 둘의 단언 고침), `e2e/a11y.spec.ts`(+1), 문서 `docs/specs/canvas-edit-entity-appendix.md`(E.4), 이 계획. 코어와 `packages/mcp/src`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                              | 시간   |
  | --------------------------------------------------------- | --------------------------------- | ------ |
  | `pnpm build`                                              | 통과                              | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 52파일, 1,176 통과(1,170에서 +6)  | 14 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과    | —      |
  | `pnpm test:e2e`                                           | 73 통과(18파일)                   | 4.2 분 |

### 단계 3 리뷰 3회차 수정(사용자 승인으로 4회차 리뷰) (2026-12-19 08:32)

리뷰의 마지막 네 지적을 고쳤다. 사용자 결정으로 따로 리뷰를 돌리지 않았다. 코어와 `packages/mcp/src`는 고치지 않았다.

- **시험을 먼저 썼다**: `ui/RightPanel.test.tsx`의 새 묶음 "단계 3 리뷰 3회차"(9개), `e2e/a11y.spec.ts`의 새 시험 둘(고른 줄의 초점 고리, 320px의 긴 물리명). 고치기 전 코드에서 단위 시험 일곱이 지적한 까닭대로 실패했다(연 칸이 밖의 변경 뒤에도 연 때의 값 `주문일시`를 보이고 `Enter`·`blur`가 그 값을 다시 씀, 실행 취소 뒤 `Enter`가 되돌린 값을 덮음, 글을 모델의 값으로 되돌린 필드가 밖의 변경을 따르지 않음, 칸을 열기만 해도 `onDraft(true)`, 표의 타입 칸이 밖에서 바꾼 도메인 대신 `일시`, 표의 이름 칸이 열기만 해도 논리명에 묶임). 남은 둘(적은 글상자가 밖의 변경을 견딤, 연 칸의 `Escape`)은 지금 동작을 못 박는 시험이다. E2E 둘은 고치기 전 CSS·`breakable`로 빌드해 실패를 보았다(줄의 셀이 고리를 덮어 `line: false`, `["shipment","_","tracking_","referenc","e"]`의 `lone _ before tracking`). 좁은 표 시험의 `<wbr>` 수(1 → 2)를 고쳤다.
- **연 칸은 초안이 아니다**(`EditableCell.tsx`, FR-04·결정 9, #1): 칸을 열 때 초안을 만들지 않는다. 입력이 모델의 값과 다를 때만 초안이고(`onChange`에서 글이 지금 모델의 값과 같으면 초안을 버린다), 초안이 없으면 입력란은 그때의 모델 값을 보이며 `Enter`·`blur`는 명령 없이 칸을 닫고 `Escape`도 모델 값으로 돌아간다. 다른 글을 적은 뒤에는 전처럼 초안이 밖의 변경을 견디고 커밋은 그때의 모델에 낸다. `onDraft`는 진짜 초안만 알린다(열기에는 없고, 다른 글을 적으면 `true`, 커밋·버림·모델 값으로 되돌림에 `false`). 그래서 표의 이름 칸은 열기만 했을 때 이름 설정을 따르고 글을 적은 뒤에만 그 이름에 묶인다. 같은 `EditableCell`을 쓰는 엔터티·속성 폼의 글 필드와 표의 타입 칸도 같다. 새 엔터티 폼은 모델 값이 없는 만들기 폼이라 해당하지 않는다.
- **고른 줄의 초점 고리**(`styles.css`, #2): 줄(`tr.attr-row:focus-visible`)의 `box-shadow`는 고른 줄의 셀 바탕(`#e9effd`)이 덮었다. 고리를 셀(`> td`)에 그린다: 위·아래(첫 셀은 왼쪽, 끝 셀은 오른쪽도) 1px `--primary`와 그 안의 3px 포커스 고리(`color-mix(in oklab, #1447e6 16%, transparent)`). 16% 고리는 고른 줄의 바탕(≈ `--primary` 8%) 위에서 거의 보이지 않아 입력란의 포커스처럼 1px `--primary` 선을 함께 둔다. AC-25의 "Tab이 닿는 곳마다 고리" 시험은 줄이면 그 셀들의 그림자를 본다.
- **물리명의 줄바꿈**(`AttrTable.tsx`의 `breakable`, #3): `_`의 앞과 뒤 모두에 `<wbr>`를 둔다(`ORD<wbr>_<wbr>DTM`). 320px의 이름 칸(글 자리 약 62px)에서 `shipment_tracking_reference`는 `shipment`·`_tracking`·…로 낱말 사이에서 나뉜다. 그 칸보다 넓은 낱말(`reference`)은 어떤 규칙으로도 한 줄에 들지 않아 그 안에서 나뉜다. E2E는 "칸에 드는 낱말은 나뉘지 않고, 칸에 드는 낱말 앞의 `_`는 홀로 서지 않는다"를 낱말의 너비를 재어 보고, `ORD_NO`가 한 줄인지도 본다. 이름·타입 칸 72px 이상은 그대로 통과한다.
- **오류 줄의 한국어**(`styles.css`, #4): `.attr-table .attr-error-row td`는 `word-break: keep-all`과 `overflow-wrap: anywhere`다(한국어 낱말이 갈라지지 않고, 줄보다 긴 낱말만 나뉜다). 예(`.error-token`)는 그대로 `nowrap`이다. 63자 ID 시험이 그 셀의 계산된 값을 본다.
- **고친 파일**: `packages/web/src/ui/right/{EditableCell,AttrTable}.tsx`, `src/styles.css`, 시험 `src/ui/RightPanel.test.tsx`(+9, 좁은 표 시험 하나 고침), `e2e/a11y.spec.ts`(+2, AC-25의 줄 판정과 63자 ID 시험의 단언 하나), 이 계획. 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                              | 시간   |
  | --------------------------------------------------------- | --------------------------------- | ------ |
  | `pnpm build`                                              | 통과                              | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 52파일, 1,185 통과(1,176에서 +9)  | 16 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과    | —      |
  | `pnpm test:e2e`                                           | 75 통과(18파일)                   | 3.9 분 |

  `git diff --stat main -- packages/core packages/mcp/src format`은 단계 1의 코어 변경(12파일)뿐이다.

### 단계 3 리뷰 4회차 수정(리뷰 없이 사용자 승인으로 진행) (2026-12-19 09:08)

4회차 리뷰의 네 지적을 고쳤다. 사용자 승인으로 다시 리뷰하지 않고 단계 4로 간다. 코어와 `packages/mcp/src`는 고치지 않았다.

- **시험을 먼저 썼다**: `ui/RightPanel.test.tsx`의 새 묶음 "단계 3 리뷰 4회차"(8개)와 "타입 칸의 줄바꿈"(1개), `view/edit-commands.test.ts`의 `lostDraftMessage` 묶음(2개), `e2e/a11y.spec.ts`의 새 시험 하나(320px의 타입). 고치기 전 코드에서 단위 시험 일곱이 지적한 까닭대로 실패했다(`X이름`을 적고 밖에서 `X이름` → `Y이름`으로 바꾸면 입력란이 `X이름`, 모델이 초안과 같아져도 필드가 `onDraft(false)`를 알리지 않음, 이름 설정을 바꾼 뒤 논리명 값으로 되돌려 적으면 초점 있는 입력란이 `물리명`으로 바뀜, 초안 아래의 속성·엔터티가 없어지거나 실행 취소로 사라져도 토스트가 없음 셋, 타입이 `string(200)` 그대로라 `<wbr>`가 없음). 남은 둘(초안이 모델과 같아진 표의 이름 칸이 묶인 이름을 지님, 대상이 남은 채 내려가거나 초안 없이 열린 칸이면 토스트 없음)은 지금 동작을 못 박는 시험이다. `lostDraftMessage`의 둘은 새 함수라 없어서 실패했다. E2E는 고치기 전 `AttrTable.tsx`로 빌드해 `["string(20","0)"]`로 실패하는 것을 보았다. 3회차의 `onDraft` 시험 하나는 새 약속(칸은 닫힐 때까지 쥔다)으로 고쳤다.
- **모델이 초안과 같아지면 초안이 없다**(`EditableCell.tsx`, FR-04, #1): `value`가 바뀔 때(`useLayoutEffect([value])`) 초안이 새 값과 같으면 버린다. 칸 제 커밋이 들어온 것(`pending`)은 그 답이 칸을 닫으므로 건드리지 않고, 거부된 커밋의 글이 그사이 모델의 값이 되었으면 답에서 버린다. 그래서 밖의 변경·MCP 자동 적용·실행 취소/다시 실행으로 모델이 적은 글과 같아진 뒤의 변경은 입력란에 보이고 `blur`는 명령을 내지 않는다.
- **이름 칸은 닫힐 때까지 묶인 이름을 지닌다**(`EditableCell.tsx`의 `onDraft`, `AttrTable.tsx`, #1의 info): `onDraft(false)`를 필드는 초안이 끝날 때, 칸(`kind="cell"`)은 칸이 닫힐 때 알린다(`held`). 표의 이름 칸은 글을 적은 때의 이름(논리명·물리명)을 칸이 열려 있는 동안 지녀서, 이름 설정을 바꾼 뒤 글을 그 이름의 값으로 되돌려 적거나 모델이 그 값이 되어도 초점 있는 입력란의 라벨·값이 바뀌지 않는다. 닫히면 다시 이름 설정을 따른다(FR-04에 한 줄).
- **사라진 대상의 초안은 토스트로 알린다**(`EditableCell.tsx`의 `target`, `view/edit-commands.ts`의 `lostDraftMessage`, `state/{edit,controller,store}.ts`의 `refuse`, #3): FR-04의 "입력은 남고 커밋하면 코어의 `not-found`"를 그대로 하려면 대상이 없는 폼을 계속 그려야 하는데, FR-04 4번이 그 고르기를 풀어 폼이 내려간다. 그래서 칸을 남기지 않고, 초안이 있는 칸이 내려갈 때 그 대상(엔터티, 속성)이 지금 모델에 없으면 명령 없이 편집 세션의 같은 토스트(2.10, `Editing.refuse` → `toast`)에 `고치지 못했습니다: <그 초안이 낼 명령이 받을 코어의 not-found 문구> — 적은 글 "<글>"은 저장하지 않았습니다`를 낸다(글은 공백을 모은 한 줄, 30자 넘으면 `…`). 대상이 남은 채 내려가면(다른 엔터티를 고름), 커밋이 진행 중이면(그 명령이 코어의 토스트를 낸다), 폴더·모델 세대가 달라졌으면(전환) 토스트가 없다. 기록에는 아무것도 적지 않는다(코어에 가지 않았다). 표의 이름·타입 칸, 엔터티 폼과 속성 폼의 글 필드가 `target`을 준다. FR-04에 이 경우만 좁힌다는 한 줄을, 부록 E.4에 글을 더했다.
- **타입은 한 덩어리**(`AttrTable.tsx`의 `typeToken`, `styles.css`, 디자인 P1, #2): 표의 타입 칸의 논리 타입과 물리 타입은 첫 `(` 뒤에만 `<wbr>`가 있어 칸에 들지 않을 때 `string(` / `200)`처럼 바탕과 인자 사이에서만 나뉜다. `overflow-wrap: break-word`는 칸보다 넓은 한 조각만 나누는 마지막 수단으로 남겼다(타입 칸이 NOT NULL 열을 넘지 않는다). 통째로 `nowrap`하면 칸보다 넓은 타입이 고정 표(`table-layout: fixed`)에서 줄지 않고 옆 열로 넘치므로 쓰지 않았다(재지 않고 정했다). E2E는 320px의 `address.addr`에서 `string(200)`의 줄이 통째이거나 `["string(","200)"]`인지, 물리 타입도 같은지, 타입 글이 셀이나 패널을 넘지 않는지 본다. 72px 이상과 옆 스크롤 없음은 그 시험 그대로다.
- **물리명의 `<wbr>`는 `_`의 양쪽 그대로**(#4, 지시와 다르게 둠): `_` 뒤에만 두고 빌드해 보니 320px에서 `["shipment","_","tracking_","referenc","e"]`였다. `shipment`는 들지만 `shipment_`가 들지 않아 칸의 비상 줄바꿈(`overflow-wrap`)이 `_` 앞에서 끊어 `_`가 홀로 섰다(`_` 앞의 `<wbr>` 탓이 아니다). 양쪽에 두면 브라우저가 뒤의 것을 먼저 써서 `word_`가 들면 `_` 뒤에서(`ORD_` / `DTM`), 들지 않을 때만 `_` 앞에서 나뉜다(`shipment` / `_tracking`). 그래서 3회차의 `breakable`을 두고 주석과 부록 E.4에 까닭을 적었다. E2E는 "칸에 드는 낱말은 나뉘지 않음, 칸에 드는 낱말 앞의 `_`는 홀로 서지 않음, 앞 줄에 `_`가 들었는데 `_`로 시작하는 줄이 없음, `ORD_NO`는 한 줄"로 고쳤다. 칸보다 넓은 낱말(`reference`) 앞의 `_`는 그 낱말이 어차피 안에서 나뉘어 어떤 `<wbr>`로도 막지 못한다(`["shipment","_tracking","_","referenc","e"]`).
- **고친 파일**: `packages/web/src/ui/right/{EditableCell,AttrTable,AttrForm,EntityForm}.tsx`, `src/view/edit-commands.ts`, `src/state/{edit,controller,store}.ts`, `src/styles.css`, 시험 `src/ui/RightPanel.test.tsx`(+9, 3회차 `onDraft` 시험 고침), `src/view/edit-commands.test.ts`(+2), `e2e/a11y.spec.ts`(+1, 긴 물리명 시험의 판정 고침), 문서 `docs/specs/canvas-edit-entity{,-appendix}.md`(FR-04 두 줄, E.4 두 줄), 이 계획. 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                               | 시간   |
  | --------------------------------------------------------- | ---------------------------------- | ------ |
  | `pnpm build`                                              | 통과                               | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 52파일, 1,196 통과(1,185에서 +11)  | 17 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과     | —      |
  | `pnpm test:e2e`                                           | 76 통과(18파일)                    | 4.0 분 |

  `git diff --stat main -- packages/core packages/mcp/src format`은 단계 1의 코어 변경(12파일)뿐이다.

### 단계 4 (전반 4.01~4.05) (2026-12-19 09:38)

- **작업**: 4.01~4.05 완료. 과제마다 시험을 먼저 써서 실패를 본 뒤 구현했다(4.01은 7개, 4.02는 모듈이 없어 `drag.test.ts`와 `data-dragging` 1개, 4.03은 `newEntityBatch`가 없어 5개와 `add-entity` 6개, 4.04는 모듈이 없어 `shortcuts.test.tsx`, 4.05는 16개 실패). `testids`의 `add-entity`와 `bridge.test.ts`는 구현 위에서 쓴 확인이다. 4.06~4.10은 후반 몫이다.
- **만든 파일(7)**
  - `packages/web/src/ui/canvas/drag{,.test}.ts`: 끄는 동안의 임시 자리 `withDrag(nodes, drag)`(끌리는 노드만 새 객체, `dragging: true`. 나머지는 같은 객체라 React Flow와 `memo`한 상자가 그것만 다시 그린다)와 놓을 때의 자리 `dropPlace(start, end)`(움직이지 않았으면 `null`, 아니면 반올림하고 처음 자리와 같으면 `null`). 시험 6개.
  - `src/ui/canvas/bridge{,.test}.ts`: 캔버스의 가운데를 흐름 좌표로 알려 주는 `CanvasBridge`(`flowCenter()`, `serve(fn)`)와 `createCanvasBridge`, 컨텍스트 `CanvasBridgeContext`. 시험 1개.
  - `src/ui/shortcuts{.ts,.test.tsx}`: `modalOpen`·`typing`(`TopBar.tsx`에서 옮김), `isMac`, 순수 판정 `editShortcut(event, mac)`, 창의 키 `useEditShortcuts()`. 시험 25개.
  - `src/ui/right/drafts.ts`: 지금 초안이 있는 칸의 버리기 함수 모음(`holdDraft`, `dropDrafts`).
- **고친 파일(23, 시험 7 포함)**
  - 순수 함수: `src/view/view.ts`(`gridPlaces(model, tab, level)`를 뽑았다. `buildView`는 그것을 부르고, 보이지 않는 엔터티의 `boxRows`는 더 만들지 않는다), `src/view/edit-commands.ts`(`placeNodesCommand(model, tab, level, moved)`, `newEntityBatch(model, tab, level, center, fields)`)
  - 캔버스: `src/ui/canvas/Canvas.tsx`(편집할 수 있을 때 `nodesDraggable`과 엔터티만 `draggable`, `onNodesChange`의 `position`으로 임시 자리, `onNodeDragStop`에서 명령 하나, 다리에 가운데를 알림, `.canvas`의 `tabIndex={-1}`), `src/ui/canvas/nodes.tsx`(`data-dragging`)
  - 탭 줄과 틀: `src/ui/TabBar.tsx`(`.tab-row` 안에 탭 목록과 `add-entity`), `src/ui/Shell.tsx`(다리를 만들어 탭 줄과 캔버스에 준다), `src/ui/App.tsx`(`useEditShortcuts`)
  - 상단 바: `src/ui/TopBar.tsx`(`undo`·`redo`, 부록 E.1의 `sync-status`와 점, 검색 키는 `shortcuts.ts`의 판정을 쓴다)
  - 오른쪽 패널: `src/ui/right/{NewEntityForm,EntityForm,RightPanel,EditableCell}.tsx`, `src/ui/dialogs/Delete.tsx`(`DeleteHost`)
  - 상태: `src/state/store.ts`(`deleting`, `askDelete`, `closeDelete`), `src/state/controller.ts`(폴더·모델을 열 때 `deleting: null`)
  - 모양: `src/styles.css`(끝에 `.tab-row`·`.add-entity`, `.canvas:focus`, `.top-icon`, `.sync-status`의 점)
  - 시험: `src/view/{grid,edit-commands}.test.ts`(+4, +8), `src/ui/canvas/nodes.test.tsx`(+2), `src/ui/TabBar.test.tsx`(+6), `src/ui/testids.test.tsx`(+1), `src/ui/TopBar.test.tsx`(+14, `sync-status` 두 시험에 `data-state`), `e2e/a11y.spec.ts`(아래)
- **지운 파일**: 없음. 파괴적 작업: 캔버스의 `Delete`·`Backspace`가 여는 지우기 대화상자(3.09와 같은 것. 명령은 확인 버튼 뒤에만). 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **설계(후반이 쓸 것)**
  - **격자 고정**(결정 6): 화면이 내는 `layout.placeNodes`는 모두 `gridPlaces(model, tab, level)`의 자리를 담는다. `level`은 그 탭이 지금 그려진 수준이다(캔버스는 `state.level`, 새 엔터티는 만들기를 누를 때 `tabDisplay(model, tab, display[tab]).level`). 격자는 필터와 이름 설정에 상관없이 그 탭의 배치 없는 엔터티 모두다.
  - **끌기**(FR-11): 끌기 상태는 `Flow`의 지역 상태 `drag`(`{ id, x, y }`)이고 `nodes = withDrag(placed, drag)`다. 끄는 동안 `view`가 그대로라 관계선은 움직이지 않는다(결정 22). `onNodeDragStop`은 놓은 자리를 `drag`로 둔 채 `execute(placeNodesCommand(...))`를 그 이벤트 안에서 부르고(권한 요청이 `pointerup`의 사용자 동작 안에 든다), 답이 오면(성공·거부 모두) 그 `drag`일 때만 비운다. 성공이면 모델이 새 자리를 가지고, 거부면 처음 자리로 돌아간다. 끌기가 끝나며 오는 `dragging: false`의 `position` 변경도 `drag`를 비운다(멀티터치 등으로 놓기 없이 끝난 끌기). 고르기는 React Flow의 `selectNodesOnDrag`가 내는 `select` 변경 그대로다. 4.08이 볼 것: 편집 한 번마다 `view`가 다시 만들어져 노드 객체가 모두 새것이다(끄는 프레임에는 끌리는 노드 하나만 새것이다).
  - **엔터티 추가**(FR-09): 누를 때 그 탭과 캔버스 가운데(`CanvasBridge.flowCenter()`. 캔버스가 없으면 `null`이고 상자는 격자의 원점 `(40, 40)` 쪽)를 잡고, 만들기를 누를 때 그때의 모델로 격자·겹침을 보아 `newEntityBatch`를 만든다. 성공하면 폼이 `revealEntity(id)`(필터를 푼다) 뒤 다음 프레임에 같은 `.panel-content` 안의 `attr-add`에 초점을 둔다. `add-entity`는 열린 탭이 있고 `canEdit`일 때 켜지고 아니면 `aria-disabled`(누르면 아무것도 하지 않는다)다.
  - **폼이 열린 채 다시 누름**: 적은 글을 남기고 새 `make`(그때의 탭과 가운데)를 받으며 논리명 칸에 초점이 간다(`NewEntityForm`의 `useEffect([make])`). 버리고 새로 여는 쪽(React 키)을 고르지 않았다. 적은 글을 잃지 않는 분석 5.1을 따랐다. `TabBar.test.tsx`의 마지막 시험이 이것을 본다.
  - **지우기 대화상자**: 저장소의 `deleting`(엔터티 ID)이다. 결정 25의 `dialog`가 아니라 `canEdit`이 그대로이고 확인 버튼의 명령이 막히지 않는다. `RightPanel` 안의 `DeleteHost` 하나가 그리고, 엔터티 폼의 `entity-delete`와 캔버스의 키가 `askDelete(id)`로 연다. 엔터티가 없어지면 닫히고 `deleting`도 비운다. 초점은 전처럼 연 곳(상자, 캔버스 바탕, 지우기 버튼)으로 돌아간다.
  - **단축키**(`useEditShortcuts`, App의 `Screen`): 판정은 `editShortcut`(Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y. macOS는 Cmd이고 그때 Ctrl은 아무것도 아니다. Alt가 있으면 아니다. `Delete`·`Backspace`는 다른 키 없이). 초점이 `input`·`textarea`·`select`·`contenteditable`이거나 `[role="dialog"][aria-modal="true"]`가 있으면 앱이 받지 않는다. 실행 취소·다시 실행은 `preventDefault` 뒤 `state.undo()`·`redo()`(편집할 수 없거나 없으면 세션이 거부·기록한다). 지우기는 초점이 `[data-testid="canvas"]` 안이고 고른 엔터티가 있고 `canEdit`일 때만 연다. 캔버스 바탕을 누르면 `.canvas`(`tabIndex={-1}`)가 초점을 받는다. React Flow의 `deleteKeyCode`는 F09부터 `null`이다. 검색 키(`/`, Ctrl+K)는 `TopBar`에 그대로 있다.
  - **상단 바**: `fit-view` 뒤에 `undo`, `redo`(Feather `rotate-ccw` 아이콘과 좌우를 뒤집은 것, `aria-label`·`title`). `canEdit`이 거짓이거나 `edit.canUndo`·`canRedo`가 거짓이면 `disabled`. `mousedown`의 기본 동작을 언제나 막는다. 누르면 먼저 `dropDrafts()`: 초안이 있는 칸(`EditableCell`이 `data-editing`인 동안 `holdDraft`로 등록)이 있으면 그 칸을 `Escape`처럼 버리기만 하고 실행 취소하지 않는다. `sync-status`는 `data-state`와 앞의 점(`.sync-dot`, `data-tone`이 `success`·`warning`·`destructive`)이고 부록 E.1의 차례다: `lost`(`folderLost`), `conflict`(`dialog.kind === 'conflict'`), `failed`·`saving`(`edit.save`), `reading`(F09), `saved`(`edit.save === 'saved'`. 훑기면 뒤에 " · 주기적으로 확인 중"), `polling`, `same`. 이름·표시 수준 세그먼트는 2.20의 `setNames`·`setLevel` 그대로다.
- **계획·스펙·분석과 다른 것**
  - 4.10의 일 일부를 앞당겼다: 새 상단 바 버튼은 지시대로 Design System의 32px(`.button.small`)이라 `e2e/a11y.spec.ts`의 "상단 바 버튼 36~40px"에서 `undo`·`redo`를 빼고 둘이 32px인지 따로 본다(그러지 않으면 관문이 실패한다). 4.10은 대화상자 조작부의 초점 스타일과 나머지 작은 버튼을 맡는다.
  - 지우기 대화상자의 열림을 저장소(`deleting`)에 두었다(계획은 파일만 적었다). 캔버스 키와 엔터티 폼이 같은 대화상자를 열어야 해서고, 결정 25의 `dialog`와는 따로다.
  - 캔버스의 `.canvas`에 `tabIndex={-1}`을 두었다. FR-10의 "캔버스 바탕에 초점"이 React Flow의 바탕만으로는 생기지 않는다(누르면 `body`로 간다). `Tab`은 서지 않고 `.canvas:focus`는 선이 없다.
  - 새 엔터티의 자리는 "엔터티 추가"를 누를 때의 가운데다(만들기를 누를 때가 아니다). 만들기 전에 탭을 바꿔도 연 탭에 만든다.
  - 캔버스는 구성요소 시험에서 모의(`vi.mock`)라 끌기는 순수 함수(`withDrag`, `dropPlace`, `placeNodesCommand`)와 실제 브라우저로 확인했다. 지울 임시 Playwright 시험(`party` 탭에서 `customer`를 끌면 `layouts/party.json`이 생기고 격자의 셋이 그 자리에 고정, `data-dragging`, 상자·바탕의 `Delete`, `Ctrl+Z`, 엔터티 추가 뒤 `attr-add` 초점)을 한 번 돌려 통과를 본 뒤 지웠다. 저장소에 남는 E2E는 4.09 몫이다.
  - `shortcuts.test.tsx`는 캔버스 모의를 초점 받는 상자와 바탕(`data-testid="canvas"`, `node-order`)으로 바꿔 `Delete`·`Backspace`를 본다.
- **후반이 알아야 할 것**: 4.06의 `Toast.tsx`는 아직 없다(2.10의 `toast` 상태만 있다). 4.07의 충돌 대화상자가 뜨면 `sync-status`가 `conflict`가 된다(`dialog.kind`로 본다). 4.09의 E2E는 위 임시 시험의 흐름을 그대로 쓸 수 있다(실제 끌기는 `page.mouse`의 `down`·`move(steps)`·`up`으로 된다). 4.10은 `.top-icon`·`.add-entity`·`.tab-row`의 자리 CSS를 Design System 값으로 다듬는다.
- **관문**

  | 명령                                                      | 결과                                                | 시간   |
  | --------------------------------------------------------- | --------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과                                                | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 55파일, 1,262 통과(1,196에서 +66)                   | 18 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                      | —      |
  | `pnpm test:e2e`                                           | 76 통과(18파일)                                     | 4.0 분 |

  `git diff --stat main -- packages/core packages/mcp/src format`은 단계 1의 코어 변경(12파일)뿐이다.

### 단계 4 (후반 4.06~4.10) (2026-12-19 09:55)

- **작업**: 4.06~4.10 완료. 과제마다 시험을 먼저 썼다. 실패를 본 것은 4.06(`Toast` 모듈이 없어 파일 전체)과 4.07(`EditFeedback.test.tsx` 11개 중 8개. 남은 셋은 대화상자가 없어도 맞는 토스트·초점 단언)이다. 4.06의 다섯 띠, 4.07의 `testids` 셋, 4.08의 끌기 시험, 4.09의 E2E 넷, 4.10의 `add-entity` 32px는 구현이 이미 있어(2.23의 띠, 전반의 끌기·추가 버튼) 처음부터 통과한 확인 시험이다.
- **만든 파일(6)**
  - `packages/web/src/ui/Toast.tsx`: 저장소의 `toast`가 있을 때만 그린다(`role="status"`, `toast`, `toast-close`(`aria-label` "닫기")가 `closeToast()`를 부른다). `seq`를 React 키로 써서 같은 문구의 새 거부도 새 영역으로 읽힌다.
  - `src/ui/dialogs/Modal.tsx`: 대화상자의 틀 하나(`role="dialog"`, `aria-modal`, 제목의 `aria-labelledby`, `initial`(없으면 상자 자신)에 초점, `Tab`·`Shift+Tab` 가두기, `onEscape`(없으면 `Escape`가 아무것도 하지 않는다), 닫히면 연 곳으로 초점, 바탕·글의 `mousedown` 기본 동작 막기). 3.09의 `Delete.tsx`에 있던 것을 그대로 옮겼다.
  - `src/ui/dialogs/Conflict.tsx`: `ConflictDialog`(저장소 `dialog.kind === 'conflict'`일 때)와 순수 함수 `conflictText(paths)`(경로 셋까지 `, `로, 넘치면 `(외 <n>개)`). "밖의 것 받기"(주, `title` "저장하지 않은 편집을 버립니다") → `resolveConflict('theirs')`, "내 편집으로 덮어쓰기"(보조) → `'mine'`. 취소와 `Escape`가 없고 초점은 상자 자신이다(둘 다 무엇인가를 잃으므로 `Enter`가 어느 쪽도 고르지 않는다).
  - `src/ui/dialogs/Unsaved.tsx`: `UnsavedDialog`(`dialog.kind === 'unsaved'`). "버리고 옮기기"(위험) → `resolveUnsaved('discard')`, "취소"(보조, 처음 초점, `Escape`) → `'cancel'`.
  - `src/ui/EditFeedback.test.tsx`: 충돌(제목·경로·두 선택·셋까지와 `(외 n개)`·`Escape` 무시·초점 가두기·떠 있는 동안 `sync-status`의 `conflict`·닫히면 초점 복귀), 저장하지 않은 편집(글·위험 버튼·처음 초점·세 선택·가두기), 토스트의 상태 영역(거부 하나로 둘째 영역, `TOAST_TIME` 뒤와 닫기로 하나). 시험 10개.
- **고친 파일(10, 시험 5 포함)**
  - `src/ui/Shell.tsx`: 끝에 `<Toast />`, `<ConflictDialog />`, `<UnsavedDialog />`. 둘 다 `Shell` 안이다(편집과 전환은 폴더를 연 뒤에만 있다).
  - `src/ui/dialogs/Delete.tsx`: 틀을 `Modal`로 바꿨다(동작과 `data-testid`는 그대로).
  - `src/ui/theme.ts`: `textPairs`에 토스트의 글자(`panel` on `foreground`, 약 19.8:1).
  - `src/styles.css`: `.toast`(Design System: 최소 높이 56, 모서리 12, `#0c0a09` 바탕, 흰 14px, 그림자 `0 8px 24px rgba(0,0,0,.18)`, 아래 가운데 고정)와 `.toast-close`(32px, 흰 초점 고리). 대화상자의 `.button.primary`(`#1447e6` 바탕)와 그것을 보조 버튼의 안쪽 선 규칙에서 뺌. `.button.small:focus-visible`이 안쪽 1px `--border`를 지키고 3px 고리를 더한다. `.top-icon`은 32×32 고정, `.add-entity`는 여백 대신 `.tab-row`의 `gap: 8px`·`padding-right: 8px`와 아이콘을 위한 `inline-flex`·`gap: 8px`.
  - 시험: `src/ui/Notices.test.tsx`(+8: 다섯 띠의 글·버튼 이름·클릭 안의 `openFolder`·`retrySave`·닫기, 토스트 넷), `src/ui/testids.test.tsx`(+3: 충돌·저장하지 않은 편집 대화상자, 새 띠 다섯과 `-action` 셋, `toast`·`toast-close`), `src/ui/canvas/drag.test.ts`(+1: 끌리는 노드가 크기·`measured`·`selected`를 지킨다), `e2e/canvas.spec.ts`(+4, 아래), `e2e/a11y.spec.ts`(+1과 `add-entity` 32px 단언).
- **E2E(4.09)**: `canvas.spec.ts`의 묶음 "F10 캔버스 편집": (1) `sales`의 엔터티 상자는 `react-flow__node.draggable`, 바깥 상자와 `party`의 서브타입 기호는 아니다. (2) `party`(배치 없음)에서 `customer`를 `page.mouse`의 `down`·`move(steps: 10)`·`up`으로 끌면 끄는 동안 `data-dragging="true"`, 놓은 뒤 OPFS에 `layouts/party.json`이 생기고 `customer`는 정수 새 자리, 나머지 셋은 끌기 전 격자 자리 그대로 고정된다. (3) 빈 주제영역(`subject-areas/empty.yaml`을 더한 예제 사본, `openOpfsText`)에서 `canvas-empty` 덮개 밖의 `add-entity`로 `배송`(`DELIVERY`, `delivery`)을 만들면 상자가 보이고 덮개가 사라지며 `attr-add`에 초점, 파일 `entities/delivery.yaml`과 영역의 `- delivery`. (4) 검증 탭에서 `add-entity`를 누르면 속성 탭으로 바뀌고 새 엔터티 폼의 논리명 칸에 초점.
- **4.08 판단**: 끄는 동안은 `withDrag`가 끌리는 노드 하나만 새 객체로 만들고 관계선은 `view.edges` 그대로다(전반에 확인). 편집 한 번마다 모든 노드 객체가 새것이지만 2.26의 AC-14 예비 값(중앙값 87.2 ms, 긴 작업 1)이 예산 250 ms·1개 안이라 바뀐 엔터티만 다시 만드는 최적화는 하지 않았다. 최종 판정은 6.15다.
- **지운 파일**: 없음. 파괴적 작업: 없음(새 대화상자는 세션의 기존 동작 `resolveConflict`·`resolveUnsaved`를 부를 뿐이다). 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **계획·스펙·분석과 다른 것**
  - 대화상자 틀 `Modal.tsx`를 새로 두고 `Delete.tsx`를 그 위로 옮겼다(계획은 `Conflict`·`Unsaved` 두 파일만 적었다). 초점 가두기를 세 벌 두지 않으려는 것이다.
  - 충돌 대화상자의 처음 초점은 버튼이 아니라 상자 자신이다(스펙은 정하지 않았다). 지우기의 "취소"처럼 잃지 않는 선택이 없어서다.
  - "밖의 것 받기"의 "(저장하지 않은 편집을 버립니다)"는 버튼의 `title`로 두었다(부록 E.3은 괄호로 뜻만 적었다).
  - 두 대화상자는 계획의 `App.tsx`가 아니라 `Shell.tsx`에만 둔다. 편집과 전환이 열린 폴더에서만 있어 시작 화면에서는 뜰 일이 없다.
  - `EditFeedback.test.tsx`의 "진짜 `resolveUnsaved('cancel')`" 시험은 지웠다. 기다리는 떠나기 없이 `dialog`만 세운 상태에서는 컨트롤러가 아무것도 하지 않는 것이 맞고, 실제 흐름은 `edit-session.test.ts`가 본다. 구성요소 시험은 저장소 동작을 모의로 바꿔 선택만 본다.
  - 토스트의 모양(아래 가운데 고정)은 Design System의 토스트 값으로 이 단계에서 정했다. 5.05가 다시 볼 수 있다.
- **단계 5가 알아야 할 것**: 대화상자 버튼은 이제 40px와 3px 고리가 E2E로 묶여 있다(`a11y.spec.ts`의 "F10 FR-17"). 알림 띠의 색(`#fff6e0`/`#6b4500`)과 탭 줄의 선(`#dde3ec`)은 F09 값 그대로이고 5.03의 몫이다. 상단 바의 다른 버튼은 아직 36~40px 단언이다.
- **관문**

  | 명령                                                      | 결과                                                | 시간   |
  | --------------------------------------------------------- | --------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과                                                | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 56파일, 1,284 통과(1,262에서 +22)                   | 15 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                      | —      |
  | `pnpm test:e2e`                                           | 81 통과(18파일, 76에서 +5)                          | 4.0 분 |

  첫 관문 실행에서 `contrast.test.ts`가 새 `.toast`의 글자·바탕 쌍(`#ffffff on #0c0a09`)이 `textPairs`에 없어 실패했고, 쌍을 더해 통과했다. `git diff --stat main -- packages/core packages/mcp/src format`은 단계 1의 코어 변경(12파일)뿐이다.

### 단계 4 리뷰 1회차 수정 (2026-12-19 10:19)

- **시험을 먼저 썼다**: 구성요소 시험 여섯(`ui/shortcuts.test.tsx` 하나, `ui/TabBar.test.tsx` 하나, `ui/EditFeedback.test.tsx` 넷)과 E2E 넷(`e2e/canvas.spec.ts` 셋, `e2e/a11y.spec.ts` 하나)이고 이름은 모두 "단계 4 리뷰 1회차"로 시작한다. 고치기 전 코드에서 지적한 까닭대로 실패했다: 확대 버튼의 `Delete`가 지우기 대화상자를 엶, 바깥으로 옮긴 초점이 대화상자로 돌아오지 않음, 새 엔터티를 만들 때 연 충돌 대화상자 뒤에 `attr-add`가 초점을 받음, "밖의 것 받기"의 글이 없음, 토스트가 `canvas-region` 밖, 3px 흔들림이 상자를 옮김(E2E), 끄는 상자의 그림자가 선택 고리뿐(E2E), 토스트 가운데가 캔버스 가운데에서 60.5px 어긋남(E2E), 실행 취소 아이콘이 16×16이 아님(E2E). 대화상자 둘이 겹칠 때의 시험(아래)은 고친 뒤에 더한 것이라 실패를 보지 않았다.
- **캔버스의 `Delete`·`Backspace`**(`ui/shortcuts.ts`의 `onCanvas`, FR-10): 키의 대상이 캔버스(`data-testid="canvas"`) 자신이거나 그 안의 `.react-flow__node`(상자와 그 안)일 때만이다. React Flow 패널 안의 확대·축소와 범례 버튼은 캔버스가 아니다. 시험의 대역 캔버스를 실제 꼴(`.react-flow__node` 감싸개, 패널 안 버튼 둘)로 바꿨다.
- **대화상자의 초점**(FR-16): `dialogs/Modal.tsx`는 열려 있는 동안 `document`의 `focusin`을 듣고 초점이 밖으로 나가면 처음 자리(`initial`이나 상자)로 되돌린다. 나간 곳이 다른 `aria-modal` 대화상자(지우기 위에 뜬 충돌)면 그대로 두어 서로 당기지 않는다. `right/NewEntityForm.tsx`는 만든 뒤 `requestAnimationFrame`의 `attr-add` 초점을 대화상자가 떠 있으면(`modalOpen()`) 하지 않는다.
- **토스트의 자리**(FR-16): `Toast`를 `Shell`의 `main.canvas-region` 안에 그린다(`position: relative`). `.toast`는 `position: absolute`, 좌우 16px, `width: fit-content`, `max-width: 640px`, `margin: 0 auto`라 캔버스 영역의 가운데에 있고 그보다 넓지 않다. `Toast.tsx`의 `useClearOfCorners`가 영역 안의 미니맵(`.react-flow__minimap`)과 범례(`legend`) 위로 16px 띄워 `bottom`을 정하고(가장 낮게 24px, 영역 위로는 넘지 않게), `ResizeObserver`로 범례를 접고 펼 때와 창 크기에 따라 다시 정한다. 1440×900에서 캔버스 영역은 719px, 미니맵 위끝이 아래에서 165px, 펼친 범례 149px라 토스트의 아래 끝은 181px다. 상태 영역은 그대로 토스트가 있을 때만 생긴다(E2E의 "빈 영역 하나" 단언 통과).
- **충돌 대화상자의 글**(부록 E.3 고침): 버튼의 `title`을 빼고 본문 아래에 보조 글 "밖의 것 받기는 저장하지 않은 편집을 버립니다."(`dialog-conflict-take-theirs-note`, 12/16 · 500, `#5a6577`)를 두어 그 버튼의 `aria-describedby`로 잇는다. 글자색은 `contrast.test.ts`가 보는 쌍(`#5a6577 on #ffffff`)이다(Design System의 `#79716b`는 쌍에 없어 첫 관문이 실패했고 바꿨다). 부록 D의 대화상자 줄과 `testids.test.tsx`에 새 ID를 더했다.
- **끌기의 문턱**(`canvas/Canvas.tsx`): React Flow의 `nodeDragThreshold`를 4px(`NODE_DRAG_THRESHOLD`, 기본 1)로 했다. 3px 흔들린 누름은 상자를 옮기지 않고 배치 파일을 쓰지 않으며 엔터티를 고른다(E2E). 끌기 시험은 80·60px를 10걸음으로 움직여 그대로 통과한다.
- **실행 취소·다시 실행 아이콘**(`styles.css`): `.button.small.top-icon`으로 `padding: 0`이 `.button.small`의 12px를 이긴다. `.top-icon .icon`은 `flex: none`, 16×16. E2E가 두 아이콘의 16×16을 본다.
- **동기화 표시**(`TopBar.tsx`의 `SyncStatus`, `styles.css`): 부록 E.1은 차례를 정하지 않지만 CLAUDE.md "Design System"의 상단 바 차례(… 문제 수, 동기화 표시)가 있어 옮기지 않고 상자를 고정했다. `.sync-status`는 `flex: none`, 너비 152px, `white-space: nowrap`, 글은 `.sync-text`(넘치면 `…`)이고 상자의 `title`이 온 글이다. `.sync-dot`은 `flex: none`. 1440×900의 Chromium에서 잰 글 너비는 "밖에서 바뀐 파일과 겹침" 124px가 가장 길어 한 상태의 글은 모두 들고(점과 사이 12px 포함 136px), "파일에 저장됨 · 주기적으로 확인 중"(181px)만 `…`로 끝난다. 상단 바는 1440px에서 넘치지 않았다. E2E가 `same`에서 `saved`로 바뀔 때 실행 취소의 x가 같고, 점이 6px, `title`이 "파일에 저장됨"인지 본다.
- **끄는 상자의 그림자**(`styles.css`): `.entity-box[data-dragging='true']`에 Design System 토스트의 그림자 `0 8px 24px rgba(0,0,0,.18)`, 고른 상자면 3px 고리와 함께 둔다. 크기와 테두리는 그대로다(E2E).
- **남긴 것**(지시대로): 끄는 동안 관계선이 따라오는 것(결정 22, F12), 새 상자가 선을 피하는 것(F12), 토스트를 화면 읽기 프로그램이 읽는지의 확인과 긴 끌기의 시작(6.17).
- **고친 파일**: `packages/web/src/ui/{shortcuts.ts,Shell.tsx,Toast.tsx,TopBar.tsx}`, `src/ui/dialogs/{Modal,Conflict}.tsx`, `src/ui/right/NewEntityForm.tsx`, `src/ui/canvas/Canvas.tsx`, `src/styles.css`, 시험 `src/ui/{shortcuts,TabBar,EditFeedback,testids}.test.tsx`, `e2e/{canvas,a11y}.spec.ts`, 문서 `docs/specs/canvas-edit-entity-appendix.md`(D·E.3), 이 계획. 코어와 `packages/mcp/src`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 994.94 kB(gzip 313.95 kB), CSS 34.12 kB   | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 56파일, 1,290 통과(1,284에서 +6)                   | 16 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | —      |
  | `pnpm test:e2e`                                           | 85 통과(18파일, 81에서 +4)                         | 3.9 분 |

### 단계 4 리뷰 2회차 수정 (2026-12-19 10:45)

- **시험을 먼저 썼다**: 구성요소 시험 여덟(새 `ui/dialogs/Modal.test.tsx` 넷, `ui/EditFeedback.test.tsx` 둘, `ui/TopBar.test.tsx` 하나, `ui/shortcuts.test.tsx` 하나)과 새 E2E 파일 `e2e/fit.spec.ts`의 넷이고 이름은 모두 "단계 4 리뷰 2회차"로 시작한다. 고치기 전 코드에서 지적한 까닭대로 실패했다: 위 대화상자가 떠 있을 때 아래 대화상자로 옮긴 초점이 그대로 있음, 위 대화상자의 돌아갈 자리가 없어졌을 때 초점이 `body`로 감(아래 대화상자가 있을 때와 없을 때 둘), 충돌 경로가 고정폭 요소가 아님, 나중에 생긴 범례를 토스트가 피하지 않음(`24px` 그대로), `sync-status`에 줄 요소가 없음, 미니맵·범례 몸통을 누른 뒤의 `Delete`가 지우기 대화상자를 엶, 훑기 중 저장의 글이 `…`로 잘림(E2E), 1024px에서 `level-entity`가 47px로 두 줄(E2E), 63자 ID 경로가 충돌 카드 밖으로 나감(E2E). 위 대화상자를 닫으면 아래로 돌아가는 시험과 한 줄 글 여덟이 상자에 드는 E2E는 고치기 전에도 통과했다(지금 동작을 묶어 둔 것이다).
- **겹친 대화상자의 초점**(`dialogs/Modal.tsx`, FR-16): 모듈 안의 연 순서 목록(`stack`)을 두고 맨 위 대화상자만 `focusin`에서 초점을 되돌린다. 아래 대화상자는 위가 떠 있는 동안 당기지 않고, 아래 대화상자로 들어간 초점도 맨 위가 다시 가져간다. 닫을 때(`closed`) 돌아갈 자리가 문서에 없거나 `body`면 아래 대화상자(그 처음 자리), 없으면 캔버스(`data-testid="canvas"`), 그것도 없으면 오른쪽 패널의 첫 초점 가능 요소로 간다. 맨 위가 아닌 대화상자가 닫히면 초점을 옮기지 않는다.
- **동기화 표시**(`TopBar.tsx`의 `SyncStatus`, `styles.css`, 부록 E.1에 한 줄): 훑기 중 `saved`는 두 줄(`.sync-line` "파일에 저장됨" / "주기적으로 확인 중")이고 사이의 " · "는 `visually-hidden`이라 `textContent`와 읽는 글은 E.1 그대로다. `title`과 `text-overflow: ellipsis`를 뺐다. `.sync-status`는 고정 너비 148px(152px에서), 12/16 · 500(Design System 보조), `.sync-text`는 세로 flex다. 1440×768 Chromium에서 잰 가장 긴 줄은 "밖에서 바뀐 파일과 겹침" 124.25px라 점과 사이 12px를 더해 136px로 든다. E2E가 실제로 만든 `same`·`saved`·`polling`·훑기 중 `saved`와, 같은 자리에 넣어 본 E.1의 한 줄 글 여덟이 상자 안에서 넘치지 않고(`scrollWidth <= clientWidth`) 상자 너비와 실행 취소의 x가 그대로인지, 두 줄이 각 16px로 상단 바 안에 있는지 본다. `a11y.spec.ts`의 `title` 단언은 글 단언과 "`title` 없음"으로 바꿨다.
- **1024px의 상단 바**(`styles.css`, `TopBar.tsx`): `.top-bar .button`·`.top-bar .radio`는 `flex: none; white-space: nowrap`, `.radios`와 `.product-name`은 `flex: none`. `.model-name`·`.folder-name`은 `min-width: 0`과 `…`로 줄고 온 이름은 `title`이다. 폴더 이름이 먼저 준다(`flex-shrink: 3`). `.model-select`도 줄 수 있다. 1024×768에서 상단 바는 `scrollWidth` 1024 = `clientWidth` 1024이고 버튼은 모두 36px(실행 취소·다시 실행 32px)다(E2E). 다만 예제에서 이름을 다 보이려면 약 1,127px가 들어 1024px에서는 모델 이름이 19.8px("쇼…"), 폴더 이름이 0px다(`flex-shrink: 3` 없이는 6px·14px로 둘 다 `…`뿐이었다). 문제 수가 "오류 n · 경고 n"이면 버튼이 40px쯤 넓어져 이름을 다 줄여도 넘칠 수 있다(시험 모델에 문제가 없어 E2E로 재지 못했다). 상단 바의 버튼을 Design System 크기로 바꾸는 단계 5가 1024px 너비를 다시 정해야 한다.
- **충돌 대화상자의 경로**(`dialogs/Conflict.tsx`, `styles.css`): 문자열 함수 `conflictText`를 구성요소 `ConflictText`로 바꿔 경로마다 `<code class="dialog-path">`(Design System 고정폭 `"SF Mono", ui-monospace, Menlo, monospace`)로 그린다. 글은 그대로다. `.dialog-text`에 `overflow-wrap: anywhere`. E2E는 실제 충돌을 만든다: 63자 ID 엔터티를 만들어 저장하고, 한 `evaluate` 안에서 OPFS의 그 파일 끝에 줄을 더한 뒤 감시의 300 ms 전에 같은 엔터티를 고쳐 쓰기 전 충돌 확인에 걸리게 한다. 카드·본문이 넘치지 않고 경로 요소가 카드 안이며 글꼴에 `SF Mono`가 있는지 본다.
- **토스트의 자리**(`Toast.tsx`): `ResizeObserver`에 더해 영역의 `MutationObserver`(`childList`, `subtree`)가 미니맵·범례 목록이 바뀔 때만 다시 관찰하고 자리를 정한다(모델·탭을 바꿔 나중에 그려진 것). 시험은 대역 `ResizeObserver`로 나중에 붙인 범례를 관찰하는지, 접은 범례로 `bottom`이 165px에서 56px로 바뀌는지 본다.
- **미니맵·범례를 누른 뒤의 `Delete`**(`shortcuts.ts`, `canvas/Canvas.tsx`의 주석): `useEditShortcuts`가 `window`의 `pointerdown`을 캡처 단계에서 듣고(미니맵의 d3는 전파를 막는다) 마지막 누름이 `.react-flow__panel` 안이었는지 기억한다. 초점이 캔버스 자신이고 마지막 누름이 패널 안이면 캔버스가 아니다. 상자(`.react-flow__node`) 안의 키는 그대로 캔버스다. 시험의 대역 캔버스 패널에 초점을 받지 않는 몸통(`panel-body`)을 더했다.
- **남긴 것**(지시대로): 토스트 닫기의 44px 목표, 좁은 캔버스에서 범례와 미니맵이 겹치는 것, 항목 3에 필요한 것 밖의 F09 상단 바 다듬기(단계 5).
- **고친 파일**: `packages/web/src/ui/{TopBar,Toast}.tsx`, `src/ui/shortcuts.ts`, `src/ui/dialogs/{Modal,Conflict}.tsx`, `src/ui/canvas/Canvas.tsx`(주석), `src/styles.css`, 시험 `src/ui/dialogs/Modal.test.tsx`(새), `src/ui/{EditFeedback,TopBar,shortcuts}.test.tsx`, `e2e/fit.spec.ts`(새), `e2e/a11y.spec.ts`, 문서 `docs/specs/canvas-edit-entity-appendix.md`(E.1), 이 계획. 코어와 `packages/mcp/src`는 그대로다(`git diff --stat`은 단계 1의 코어 12파일뿐).
- **관문**(모두 통과)

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 996.16 kB(gzip 314.38 kB), CSS 34.54 kB   | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 57파일, 1,298 통과(1,290에서 +8)                   | 20 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | —      |
  | `pnpm test:e2e`                                           | 89 통과(19파일, 85에서 +4)                         | 4.2 분 |

### 단계 4 리뷰 3회차 수정(사용자 승인으로 4회차 리뷰) (2026-12-19 22:19)

- **시험을 먼저 썼다**: 구성요소 시험 넷(`ui/dialogs/Modal.test.tsx` 둘, `ui/RightPanel.test.tsx` 하나, `ui/TopBar.test.tsx` 하나)과 `e2e/fit.spec.ts`의 E2E 셋이고 이름은 모두 "단계 4 리뷰 3회차"로 시작한다. 고치기 전 코드에서 지적한 까닭대로 실패했다: 돌아갈 자리가 꺼졌을 때 초점이 `body`로 감(아래 대화상자가 없을 때와 있을 때 둘), 1024px 창에서 패널이 720px 그대로, 1280px 아래에서도 "다른 폴더 열기"가 글 버튼, 두 모델의 선택 상자가 19.8px(E2E), 검증 오류가 있을 때 모델 이름이 0px(E2E), 1024px에서 `aria-valuemax`가 720(E2E). 숨긴(`hidden`) 돌아갈 자리는 happy-dom이 그래도 초점을 주어 구성요소 시험으로 재지 못한다(Chromium에서는 같은 길로 실패한다).
- **닫을 때의 초점**(`dialogs/Modal.tsx`의 `closed`, FR-16): 돌아갈 자리가 문서에 있어도 `focus()` 뒤 `document.activeElement`가 그것이 아니면(꺼졌거나 숨겨졌다) 아래 대화상자 → 캔버스 → 오른쪽 패널의 첫 초점 가능 요소로 이어 간다.
- **1024px의 상단 바**(`TopBar.tsx`, `styles.css`, 새 `ui/window-width.ts`): `.model-name`은 `min-width: 96px`, `.model-select`는 `min-width: 120px`과 `…`, 선택 상자에도 온 이름의 `title`. 창 너비는 `useWindowWidth`(`resize`를 듣는 `useSyncExternalStore`)로 읽는다. 1,280px 아래는 "다른 폴더 열기"가 32px 아이콘 버튼(`button small top-icon`, Feather `folder` 16px·선 2)이고 이름은 `aria-label`·`title`이다. 1,200px 아래는 폴더 이름이 `hidden`(`display: none`)이고 그 버튼의 이름이 "다른 폴더 열기 (<폴더>)"가 된다. `data-testid`와 버튼 역할은 그대로다. 그래도 1024px에서 "오류 n · 경고 n"과 96px 모델 이름을 함께 두면 6px 넘쳐(scrollWidth 1030), 1,280px 아래의 글 버튼(검색, 화면 맞춤, 문제 수)은 Design System 작은 버튼의 좌우 12px를 쓴다(16px에서. 24px 줄어든다). 1440px의 모양은 그대로다. CLAUDE.md "Design System"의 상단 바와 오른쪽 패널 줄에 좁은 창의 모양을 한 마디씩 더했다.
- **좁은 창의 오른쪽 패널**(`state/store.ts`의 `rightPanelMaxFor`, `right/{RightPanel,Resizer}.tsx`, `styles.css`): 그리는 너비는 `min(기억한 너비, max(320, min(720, 창 − 300 − 360 − 1)))`이다. 1은 패널 왼쪽 테두리(`content-box`라 너비 밖)이고 이것을 빼지 않으면 캔버스가 359px였다(E2E). 1024px에서 가장 넓게 363px. 기억한 값은 그대로이고(웹 뷰어 스펙의 "범위 밖이면 잘라 쓴다") 창이 다시 넓어지면 돌아온다. `aria-valuemax`·`aria-valuenow`는 그리는 값이고, 화살표와 끌기는 그리는 너비에서 움직여 그리는 최대에서 멈춘다(최대에서 왼쪽 화살표는 기억한 값을 바꾸지 않는다). 창 크기가 바뀌면 다시 정한다. `.toast`에 받침으로 `min-width: min(280px, calc(100% - 32px))`. E2E는 1024×768에서 화살표 30번으로 최대까지 가 `aria-valuenow = aria-valuemax = 363`, 캔버스 영역 ≥ 360px, 거부된 명령의 토스트가 280px 이상이고 영역 안, `add-entity`가 영역과 탭 줄(`.tab-row`) 안인지 본다.
- **고친 기대값**: happy-dom의 창이 1024px라 패널 너비를 보는 구성요소 시험 넷(`RightPanel.test.tsx`의 구분선 셋, `Shell.test.tsx`의 하나)은 시험 안에서 창을 1440px로 한다(대역 `testing/viewport.ts`의 `setWindowWidth`, 끝나면 1024로). `TopBar.test.tsx`의 "다른 폴더 열기" 글 시험도 1440px다. `fit.spec.ts` 2회차의 1024px 시험은 아이콘이 된 `open-other-folder`를 32px로 본다. E2E의 다른 패널 시험(a11y의 320px, canvas의 1280×720에서 580px)은 새 최대 안이라 그대로 통과했다.
- **고친 파일**: `packages/web/src/ui/{TopBar.tsx,window-width.ts(새)}`, `src/ui/right/{RightPanel,Resizer}.tsx`, `src/ui/dialogs/Modal.tsx`, `src/state/store.ts`, `src/styles.css`, 시험 `src/ui/dialogs/Modal.test.tsx`, `src/ui/{RightPanel,TopBar,Shell}.test.tsx`, `src/testing/viewport.ts`(새), `e2e/fit.spec.ts`, 문서 `CLAUDE.md`(Design System 두 줄), 이 계획. 코어와 `packages/mcp/src`는 그대로다(`git diff --stat main`은 단계 1의 코어 12파일뿐).
- **관문**(모두 통과)

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 997.06 kB(gzip 314.67 kB), CSS 34.76 kB   | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 57파일, 1,302 통과(1,298에서 +4)                   | 17 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | —      |
  | `pnpm test:e2e`                                           | 92 통과(19파일, 89에서 +3)                         | 4.0 분 |

### 단계 4 리뷰 4회차 수정 (2026-12-19 22:45)

- **시험을 먼저 썼다**: `e2e/fit.spec.ts`에 E2E 하나이고 이름은 "단계 4 리뷰 4회차"로 시작한다. 1024×768에서 모델 둘(`a`, `b`)의 프로젝트를 열고, `a`의 엔터티 파일마다 모르는 키(`bogus: 1`)를 넣어 문제 버튼이 두 자리 오류("오류 59 · 경고 0")를 보이게 한 뒤 모델 선택이 96px 이상이고 상단 바가 넘치지 않는지(`expectBarFits`) 본다. 고치기 전 코드에서 리뷰가 잰 그대로 실패했다(`scrollWidth` 1038 > `clientWidth` 1024). 구성요소 시험은 더하지 않았다: 넘침은 배치로 정해지는데 happy-dom은 배치를 하지 않는다.
- **까닭**: 모델이 하나일 때의 이름(`.model-name`)은 최소 96px인데 둘 이상일 때의 선택 상자(`.top-bar .model-select`)는 최소 120px였다. 1,280px 아래의 글 버튼 여백 축소(3회차)는 모델이 하나인 경우에 맞춘 것이라, 모델이 둘이면 같은 상단 바가 24px 더 넓었다. 다른 항목은 모두 `flex: none`이라 줄어들 곳이 선택 상자뿐이다.
- **고친 것**(`styles.css`): `.top-bar .model-select`의 `min-width`를 120px에서 96px로 내렸다. Design System 상단 바 줄의 "모델 선택 … 96px 아래로 줄지 않는다"와 같은 값이고, 모델 이름의 96px(3회차의 결정)는 그대로다. 문제 버튼의 글, 접근 가능한 이름, `title`은 바꾸지 않았다(글을 줄이는 쪽은 E.1·Design System의 "오류 n·경고 n"을 바꾸게 된다). 이제 모델 둘의 상단 바는 모델 하나와 너비가 같다. 고친 뒤 1024×768에서 잰 항목: 모델 선택 96px, 문제 버튼 120.36px, 동기화 표시의 오른쪽 끝 1013.92px(`scrollWidth` 1024 = `clientWidth` 1024). 상단 바의 오른쪽 여백 12px 가운데 약 2px를 쓰고 있어 남는 자리가 거의 없다. 오류나 경고가 한 자리 더 늘면(약 8px) 모델 수와 상관없이 다시 넘칠 수 있다. 단계 5가 상단 바를 Design System 크기로 바꿀 때 1024px 너비를 다시 정한다.
- **CLAUDE.md**: Design System 상단 바 줄에 "창이 1,280px보다 좁으면 글 버튼(검색, 화면 맞춤, 문제 수)의 좌우 여백이 작은 버튼의 12px다(16px에서)" 한 문장을 더했다(`styles.css`의 `@media (max-width: 1279px)`, `.top-bar .button:not(.top-icon)`과 같다).
- **남긴 것**(지시대로): 토스트 닫기의 44px 목표, 좁은 캔버스에서 범례와 미니맵이 겹치는 것, 그 밖의 F09 상단 바 다듬기(단계 5).
- **고친 파일**: `packages/web/src/styles.css`, 시험 `e2e/fit.spec.ts`, 문서 `CLAUDE.md`(Design System 상단 바 줄의 한 문장), 이 계획. 코어와 `packages/mcp/src`는 그대로다(`git diff --stat main`은 단계 1의 코어 12파일뿐).
- **관문**(모두 통과)

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 997.06 kB(gzip 314.67 kB), CSS 34.76 kB   | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 57파일, 1,302 통과(그대로)                         | 17 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | 32 s   |
  | `pnpm test:e2e`                                           | 93 통과(19파일, 92에서 +1)                         | 4.3 분 |

### 단계 5 (전반 5.01~5.04) (2026-12-19 23:25)

- **작업**: 5.01~5.04 완료. 5.05~5.08은 후반 몫이다. 과제마다 시험을 먼저 써서 실패를 본 뒤 구현했다: 5.01은 새 `contrast.test.ts` 13개 가운데 10개(변환 셋만 통과), 5.03은 `TopBar.test.tsx`의 셋(세그먼트 클래스, 뱃지 톤, 좁은 창의 아이콘 버튼)과 `fit.spec.ts`의 하나, 5.04는 `nodes.test.tsx`의 `.entity-box` 토큰 단언 하나(머리 글자색 여덟 사례는 5.02의 `theme.ts` 뒤라 처음부터 통과)와 `canvas.spec.ts`의 둘.
- **5.01 명암 시험**(`src/ui/contrast.test.ts`): `styles.css`의 `:root`를 맵으로 읽어 `var()`를 풀고, `oklch()`와 `color-mix(in oklab, …)`(불투명한 둘)를 시험 안의 OKLab 변환으로 16진값으로 바꾼다(Design System의 ≈ 값 넷과 맞는지 먼저 본다). 본다: `:root`에 토큰 21개(`--primary`~`--success`, `--white`, `--selected`, `--focus-ring`, `--secondary-on-muted`, 뱃지 바탕·글자 여섯, `--canvas-dot`)의 값, `theme.ts`의 색마다 같은 이름 토큰의 값(채널마다 1 이하 차이), Design System 값, `textPairs` 4.5:1, 부록 J의 쌍 열하나가 `textPairs`에 있음, 글자색(`color`, 바탕이 아닌 `fill`)이 모두 쌍에 있는 토큰, 글자와 바탕을 같이 적는 규칙의 쌍, `--muted`·`--panel`·`--hover`·선택 바탕 위에 `#79716b`가 없음(`.state-screen`과 `.radio`는 `--secondary-on-muted`), React Flow 표시 링크, 16진 색은 `:root`·`theme.ts`·`index.html`의 테마 색 하나뿐이고 그 값이 매니페스트의 `theme_color`와 같음, F09의 옛 색 열하나(16진과 `rgb()` 셋)가 화면 원본(`src/`의 시험·`testing/` 밖)에 없음. 규칙을 읽을 때 CSS 주석은 뺀다. 라이브러리 기본값(`@xyflow/react/dist/style.css`)은 원본 밖이라 보지 않는다(R14).
- **5.02 토큰**(`styles.css`, `ui/theme.ts`): `:root`에 위 토큰과 `--card-shadow`, 글꼴(`--font-sans`: Design System 목록, `--font-mono`: `"SF Mono", ui-monospace, Menlo, monospace`), 14/20, `tabular-nums`. 옛 `--color-*`를 지우고 분석 3.1대로 값마다 치환했다. `#5a6577`은 `--muted-foreground`이고, `--panel`·hover·선택 바탕 위에 놓일 수 있는 보조 글자(상태 화면, 시작 화면의 힌트, 트리 수, 목록의 다른 이름, 범위 표시, 속성 표의 키·물리 타입·다른 이름·자리 글, 캔버스의 선 수·서브타입 글)는 `--secondary-on-muted`로 손으로 골랐다. 반투명 `rgb()` 둘(끌어놓기 덮개, 상태 덮개)은 `color-mix(… 90%, transparent)`. 13px→14px, 22px→28/36 · 700(-0.03em), `min-height: 36px`는 `.button`·입력·`.link-button`·`.key-line`이 40, 세그먼트 32, 확대 버튼 32. `.button`은 Design System 꼴로 다시 썼다(inline-flex, 테두리 대신 안쪽 1px `--border`, 주·위험, `.small` 32, 초점 3px 고리, 끈 상태 0.4). 대화상자·새 엔터티 폼만 따로 두던 버튼 규칙 아홉을 지웠다(같은 모양이 기본이 됐다). `theme.ts`의 `colors`는 토큰 이름의 낙타 꼴(`secondaryOnMuted` 등 20개, `selected` ≈ `#ebf2ff`, `canvasDot` ≈ `#c7cbd1`), `textPairs`는 21쌍, `headTextColor`는 `foreground`→`white`→검정이다.
- **5.03 상단 바와 왼쪽**(`TopBar.tsx`, `Notices.tsx`, `SearchBox.tsx`, `TabBar.tsx`, 새 `ui/icons.tsx`, `styles.css`): 이름·표시 수준은 세그먼트(`radios segment`, 바깥 40 · 안의 버튼 32, 고른 것 흰 바탕·본문 글자·그림자. 역할·`data-testid` 그대로). 문제 수는 테두리 없는 버튼(`issues-button`) 안의 뱃지(`data-tone` `danger`·`warning`·`success`, 6px 점. 글은 그대로). 글 버튼 40px. 알림 띠는 주의 뱃지 색, 모서리 8, 띠 사이 8, 작은 버튼, 닫기는 32px 아이콘(Feather x). 트리·목록 줄 44 · hover `--hover` · 선택 `--selected` · 고른 트리 600, 범위 표시는 태그, 입력·선택 40(포커스는 안쪽 1px `--primary`와 3px 고리), 검색어 지우기 40px 아이콘. 탭 44, 고른 탭 2px `--primary`와 600, 탭 사이 세로선을 없앴고 닫기는 16px 아이콘. `icons.tsx`는 Feather 여섯(x, folder, search, maximize, plus, minus)이고 `FolderIcon`을 `TopBar.tsx`에서 옮겼다.
- **1,024px 상단 바를 다시 쟀다**(아래 "벗어난 점"): Design System 크기(14px 글, 세그먼트 안쪽 4px, 버튼 좌우 12~16px)로는 4회차 규칙만으로 1024px에서 약 60px 넘친다. 그래서 1,280px 아래에서 "검색"·"화면 맞춤"도 "다른 폴더 열기"처럼 32px 아이콘 버튼(`BarButton`. 이름은 `aria-label`, `title`은 "검색 (Ctrl+K, /)"·"화면 맞춤")이 되고, 세그먼트 안 버튼의 좌우 여백이 8px(12px에서)다. 4회차의 "글 버튼 좌우 12px" 미디어 규칙은 지웠다(줄일 글 버튼이 문제 수뿐이다). 임시 Playwright 시험으로 모델 둘·"오류 400 · 경고 11"에서 잰 값(모두 `scrollWidth = clientWidth`): 1024px 남는 자리(`.top-bar-gap`) 39.5px, 1199px 214px, 1200px 157px(폴더 이름 51px), 1279px 236px, 1280px 25.6px(글 버튼으로 돌아옴. 폴더 이름도 줄 수 있다), 1440px 186px. 모델 선택은 언제나 96px 이상, 문제 버튼 142px. 모델 이름·선택 최소 96px, 폴더 이름 숨김(1,200px), `flex: none; nowrap`, 동기화 표시 148px 고정 폭, E.1 문구는 그대로다.
- **5.04 캔버스**(`Canvas.tsx`, `ZoomButtons.tsx`, `styles.css`): React Flow `<Background>`는 `gap={16}`, `size={2}`(반지름 1px)이고 색은 CSS의 `--xy-background-pattern-color: var(--canvas-dot)`(앱이 넘기는 16진 색이 없다). 캔버스 영역의 바탕도 같은 16px 점이다. 미니맵의 노드 색은 `var(--canvas-dot)`(인라인 `style.fill`이라 `var()`가 풀린다), 미니맵·범례는 카드(흰 바탕, `--card-shadow`, 모서리 12), 확대·축소는 32px 카드 버튼과 Feather plus·minus. 상자: 모서리 8, `outline: 1px solid var(--border); outline-offset: -1px`(안쪽이라 `view()` 크기 그대로), 흰 바탕, `color: var(--foreground)`, 머리 12px 600, PK 600, 고르면 `--primary` 선과 3px `--focus-ring`, 끄는 상자의 그림자 그대로. 머리·행의 좌우 여백 10→12, 행 사이 6→8, 키 칸 30→28. 바깥 상자는 1px 회색 점선(`--muted-foreground`, 줄 높이 30). 상자 기하(196/32/24, PK 아래 1px 선 하나), `boxHeight`, 낮은 배율 표시는 그대로다(구조 시험 다섯 통과).
- **좁은 캔버스의 범례와 미니맵**(4단계 리뷰가 미룬 것): `.canvas`를 크기 컨테이너(`container: canvas / inline-size`)로 하고, 캔버스가 440px 이하면 범례가 미니맵 위 8px에 선다(`margin-bottom: 15 + 150 + 8`). 1024px 창(캔버스 360px)에서 펼침·접음 모두 겹치지 않고, 넓은 캔버스에서는 전처럼 아래에 나란하다(E2E).
- **`nodes.test.tsx`**: 머리 글자색 사례를 `#0c0a09` 기준으로 다시 썼다: 어두운 `#0c0a09`·`--primary` → 흰색, 밝은 `#fff0e0`·흰색·`#808080`(이제 4.99:1)·`#4caf50` → `#0c0a09`, `#777777`(본문 4.41, 흰색 4.48)·`#787878`(4.47, 4.42) → 검정. `.entity-head`의 `--head-color`·`--head-text` 단언에 `.entity-box`의 `--head-color: var(--white)`, `background: var(--white)`, `color: var(--foreground)`와 그 쌍의 4.5:1을 더했다.
- **E2E(최소한으로 맞춘 것)**: `a11y.spec.ts`: 상단 바 버튼 36~40px 단언에서 세그먼트의 라디오를 빼고 따로 32px, 확대·축소 32px(전에는 36~40), 초점 고리의 F09 강조색 `rgb(56, 104, 233)`을 `--primary`의 `rgb(20, 71, 230)`로, 고른 속성 행의 바탕은 `var(--selected)`를 이 브라우저가 계산한 값(탐침)으로. `fit.spec.ts`: 상단 바 버튼의 상한 36→40, 1,280px 아래 32px 아이콘 목록 `NARROW_ICONS`(실행 취소·다시 실행·폴더·검색·화면 맞춤), 새 시험 "단계 5"(모델 둘, `entities/bad_<k>.yaml` 100개의 세 자리 오류와 관계 파일 주석의 두 자리 경고, 1024×768에서 넘치지 않음, 모델 선택 96px 이상, 아이콘 32×32, 세그먼트 40/32). `canvas.spec.ts`: 새 묶음 "단계 5"의 둘(위 범례·미니맵, 상자의 모서리 8·1px `--border` 안쪽 선·고른 상자의 `--primary` 선과 3px 고리).
- **계획·스펙·분석과 다른 것**
  - 상단 바: 1,280px 아래 아이콘 버튼에 "검색"·"화면 맞춤"을 더하고 세그먼트 여백을 줄였다(위). Design System 크기로 4회차의 남는 자리 약 2px가 −60px가 되어서다. 글을 줄이는 쪽(E.1·"오류 n·경고 n" 바꿈)은 고르지 않았다. CLAUDE.md "Design System" 상단 바 줄을 실제 값으로 고쳤다(세그먼트 40/32, 글 버튼 40, 문제 수 뱃지, 1,280px 아래 아이콘 셋과 8px, 1,024px의 약 40px 여유).
  - 목록 줄·트리·탭·캔버스 노드의 키보드 초점은 3px 고리가 아니라 F09의 2px 안쪽 선을 `--primary`로 남겼다. 왼쪽 패널의 스크롤 상자가 바깥 고리를 자르고, 속성 행(F10)처럼 칸마다 그리는 길은 이 단계 범위를 넘는다. 버튼·입력·세그먼트·확대·범례 토글은 Design System의 3px 고리다. 5.08이 a11y 단언을 정리할 때 다시 볼 수 있다.
  - 상태 화면의 문제 목록(`.state-screen .issue-place`·`.issue-rule`)도 `--panel` 위라 `--secondary-on-muted`로 했다(5.05의 화면이지만 명암 4.5:1을 지키려면 지금 필요했다).
  - 미니맵 노드 색을 `--border`가 아니라 `--canvas-dot`으로 했다(흰 카드 위에서 `--border`는 1.2:1로 거의 보이지 않는다).
  - 범례 토글은 12px · 600의 32px 버튼이다(J는 "버튼 32"만 적었다).
- **후반이 알아야 할 것**
  - 남은 F09 값: 오른쪽 패널의 `.entity-header-name`·`.panel-section-title`(14px 700), `.issue-severity`(700), `.toast-close`(18px ×, 32px. 44px 목표는 5.05), `.attr-table`의 칸 여백 4px와 순서 버튼(5.05), `StartScreen`·`screens/`·`DropOverlay`의 카드·제목(색과 28/36만 바뀌었다). 문구(분석 5.3)는 5.06, 매니페스트·`index.html`의 `#3868e9`·`#f6f8fb`는 5.07이다. `contrast.test.ts`는 `index.html`의 테마 색이 매니페스트의 `theme_color`와 같은지만 보므로 5.07이 둘을 함께 `#1447e6`으로 바꾸면 그대로 통과한다.
  - `.button`이 이제 inline-flex이고 기본이 보조 버튼이다. 새 버튼은 `button`·`button primary`·`button destructive`·`button small`만 쓰면 된다. `.icon-button`도 inline-flex로 가운데에 놓는다.
  - 5.08의 a11y 단언: 상단 바 글 버튼은 1,280px 이상에서 40px, 아래에서 아이콘 32px다(Playwright 기본 창 1280×720은 글 버튼이다). 세그먼트 라디오와 확대·축소는 32px로 이미 묶었다. 옛 세 색이 계산된 스타일로 남지 않는지 훑는 시험(6.14)에서는 React Flow 기본 CSS의 색(`#91919a` 점 등)이 우리 변수로 덮였는지 본다(점 색은 `--xy-background-pattern-color`, 미니맵 바탕은 `--xy-minimap-background-color`. 미니맵 가림막 `rgba(240, 240, 240, 0.6)`은 라이브러리 기본 그대로다).
  - 좁은 캔버스의 범례 높이 판정은 미니맵 크기(200×150, 여백 15)를 CSS에 숫자로 둔다. 미니맵 크기를 바꾸면 `@container canvas` 규칙도 고친다.
- **고친 파일**: `packages/web/src/styles.css`, `src/ui/{theme.ts,TopBar.tsx,Notices.tsx,SearchBox.tsx,TabBar.tsx,icons.tsx(새)}`, `src/ui/canvas/{Canvas,ZoomButtons}.tsx`, 시험 `src/ui/{contrast.test.ts,TopBar.test.tsx}`, `src/ui/canvas/nodes.test.tsx`, `e2e/{a11y,fit,canvas}.spec.ts`, 문서 `CLAUDE.md`(Design System 상단 바 줄), 이 계획. 지운 파일 없음, 파괴적 작업 없음. 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **관문**(모두 통과)

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 998.43 kB(gzip 315.10 kB), CSS 38.65 kB   | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 57파일, 1,313 통과(1,302에서 +11)                  | 18 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | 36 s   |
  | `pnpm test:e2e`                                           | 96 통과(19파일, 93에서 +3)                         | 4.1 분 |

  첫 E2E 실행(96 통과, 4.3분)은 상태 화면 문제 목록의 색을 고치기 전 빌드였다. 고친 뒤 빌드·웹 시험·린트·E2E를 다시 돌린 값이 위 표다. `git diff --stat main -- packages/mcp/src format`은 비어 있고 `packages/core`의 변경은 단계 1의 12파일뿐이다. 4310·4311은 비어 있다.

### 단계 5 (후반 5.05~5.08) (2026-12-19 23:59)

- **작업**: 5.05~5.08 완료. 과제마다 시험을 먼저 써서 실패를 본 뒤 구현했다: 5.05는 구성요소 시험 14개(`RightPanel.test.tsx` 7, `StartScreen.test.tsx` 4, `Screens.test.tsx` 2, `Notices.test.tsx` 1)가 모두 실패했고 E2E `a11y.spec.ts`의 63자 ID 시험이 표 칸 여백 8 때문에 실패했다(아래). 5.06은 고친 기대 넷(`Notices`·`Screens` 둘·`Shell`)이 실패했고 `broken.spec.ts`는 옛 빌드로 실패를 보았다. 5.07은 `contrast.test.ts`의 새 매니페스트 시험 하나. 5.08의 E2E 넷(오른쪽 패널의 계산값, 시작 화면, 명암 훑기, 점 격자)은 5.05 뒤에 썼다. 오른쪽 패널 시험에 더한 고정 열 너비 단언은 처음 빌드의 잘못(아래 "고친 잘못")을 스크린숏으로 찾은 뒤 더했다.
- **5.05 오른쪽 패널**(`right/{AttrTable,AttrForm,EntityForm,EditableCell,NewEntityForm}.tsx`, 새 `right/Check.tsx`, `styles.css`)
  - 표: 머리 40(`th`는 `border-box`, 12/16 · 500 보조), 칸 여백 8(`td` 사방 8이라 32px 칸의 행이 48), 행 사이 1px `--border`. 고정 열은 키 36·NOT NULL 36·순서 64(여백 포함, 머리가 `border-box`라 `width`가 그 값이다)이고 320px 패널에서 이름·타입이 각 80px다. 이름·타입 칸의 닫힌 칸 버튼과 열린 입력란은 좌우 4px씩 칸 여백 안으로 들어가(`margin: 0 -4px`, 입력란은 사방 `-4px`) 글이 열 가장자리에서 시작하고, 입력란(40)을 열어도 행이 48 그대로다. 그래서 320px에서 `ORD_NO`는 한 줄이고 이름·타입 칸 72px 이상도 그대로다. 둘째 줄(다른 쪽 이름)의 좌우 여백 4를 뺐다.
  - 순서 버튼: `↑`·`↓` 글자를 Feather `arrow-up`·`arrow-down`(`icons.tsx`, 16px·선 2)으로. 24×32, 이름 "위로"·"아래로" 그대로.
  - 체크 상자(`Check.tsx`): Design System 꼴(`appearance: none`, 20, 모서리 4, 켜면 `--primary` 바탕에 흰 체크(SVG 데이터 URI, 선 색은 이름 `white`), 끄면 흰 바탕과 안쪽 1px `--muted-foreground`). 포커스는 입력란과 같은 안쪽 1px `--primary`와 3px 고리라 둘 다 모서리 4를 따른다. 표 안에서는 위아래 6px로 32px 줄이다.
  - **잠긴 조작부의 통일**: 체크 상자(PK, NOT NULL, 속성 폼 NOT NULL, 주제영역)와 선택 상자(범위, 스키마)도 칸·순서 버튼·지우기처럼 `aria-disabled="true"`만 달고 `disabled`를 뗐다. 탭 순서에 남아 잠긴 까닭의 `title`에 닿는다. 체크 상자는 누름의 기본 동작을 막고 `onToggle`을 부르지 않는다. 선택 상자는 `mousedown`과 `Tab`·`Escape` 밖의 키를 막아 열리거나 값이 걸음질하지 않고, 그래도 온 `change`는 명령을 내지 않는다(React가 값을 되돌린다). 상단 바의 실행 취소·다시 실행은 F09 꼴 버튼이라 `disabled` 그대로다(오른쪽 패널의 조작부만 통일했다).
  - `aria-describedby`: 칸 아래 글이 있는 동안 그 글이 입력란을 설명한다. `EditableCell`의 자기 글(폼 필드), 속성 표의 오류 줄(`AttrRow`가 이름·타입 오류 줄의 ID를 만들어 새 속성 `describedBy`로 칸에 준다), "속성 추가"의 `attr-add-error`, 새 엔터티 폼의 `new-entity-error`(그 오류가 붙은 필드만).
  - 지우기(`entity-delete`, `attr-delete`): `button small danger-text`(보조 꼴에 위험 뱃지 글자 `--danger-text`, 쌍 `dangerText on white` 5.9:1). 대화상자 안의 확인은 그대로 `button destructive`다. 대화상자 보조 버튼의 글자색은 전반이 `.button`의 `var(--foreground)` 토큰으로 이미 바꿨다.
  - 폼 머리의 ID: `entity-id`·`attr-id` 모두 `form-id mono`(12/16 · 500, `--muted-foreground`, 자간 보통). 옛 `.entity-id` 규칙을 바꿨다. 구역 제목(`.panel-section-title`, 키·관계)은 카드 제목 16/24 · 600, `.issue-severity`는 600, F09의 `.entity-header-name` 14px · 700 규칙은 지웠다(폼의 카드 제목 규칙만 남는다).
  - 토스트: 닫기가 44×44 목표에 Feather x 16px(`×` 글자에서), 토스트의 위아래 여백 6이라 한 줄 글에서 높이 56 그대로다.
  - 화면: 시작·지원 안 됨 화면은 카드 하나(`card start-card`, 흰 바탕·모서리 16·안쪽 24·카드 그림자) 안에 화면 제목 28/36 · 700. 기억한 폴더가 기다리지 않으면 "폴더 열기"가 주 버튼이다(화면마다 주 버튼 하나). 힌트는 흰 카드 위라 `--muted-foreground`. 끌어놓기 덮개는 글을 카드(`card drop-card`)에 넣고 글은 화면 제목(`drop-title`, `--primary`). 상태 화면 다섯(모델 없음, 모델 오류, 빈 탭, 읽는 중, 그리기 오류)은 카드(`card state-card`) 안에 첫 `p`가 구역 제목 20/28 · 600(`state-title`)이고 "모델 없음"의 "폴더 열기"와 "다시 읽기"가 주 버튼이다. 카드가 흰 바탕이라 전반이 더한 `.state-screen .issue-place`·`.issue-rule`의 `--secondary-on-muted` 규칙은 지웠다(검증 탭과 같은 `--muted-foreground on white`). `.state-screen`의 글자색 규칙은 `contrast.test.ts`가 보므로 그대로다.
- **5.06 문구**(분석 5.3): 알림 띠 `folder-lost` "폴더에 접근할 수 없습니다", 모델 오류 화면 "모델을 읽지 못했습니다". 기대를 고친 시험: `Notices.test.tsx`, `Screens.test.tsx`(둘), `Shell.test.tsx`, `e2e/broken.spec.ts`의 시험 이름과 본문(카드와 구역 제목 20/28 · 600 단언을 더했다). 저장 표시 E.1의 "폴더에 접근할 수 없음" 등은 그대로다(`fit.spec`·`watch.spec`가 본다).
- **5.07 매니페스트**: `background_color` `#eef0f4`, `theme_color` `#1447e6`, `index.html`의 `theme-color`도 `#1447e6`. `id`는 넣지 않았다. `contrast.test.ts`에 시험 하나(배경이 `--panel`의 ≈ 값이자 `colors.panel`, 테마가 `colors.primary`, `id` 없음, `index.html`과 같음). `pwa-build.test.ts`·`sw.test.ts`(29개) 통과: 목록·버전 규칙은 바이트에서 나오므로 그대로다.
- **5.08 E2E**
  - `a11y.spec.ts` 첫 시험: 1280px의 상단 바 버튼과 검색 입력란이 정확히 40(36~40에서), 화면의 모든 `.button`이 `small`이면 32·아니면 40. 초점 고리 시험의 이름을 "2px `--primary` 안쪽 선 또는 `--primary` 16%의 3px 고리"로 고쳤다(단언은 전반 그대로).
  - 새 시험 "단계 5: the right panel …": 머리 40, 속성 행 7개 48 이상, 모든 칸의 좌우 여백 8, 고정 열 36·36·64와 그 안의 조작부가 여백 8 안, "속성 추가" 40과 그 칸 48, 칸을 열어도 행 높이 그대로, 켠·끈 체크 상자(20, 모서리 4, `rgb(20, 71, 230)`와 체크 그림 / 흰 바탕과 `rgb(121, 113, 107)` 안쪽 선), `Tab`으로 온 체크 상자의 안쪽 1px `--primary`와 3px 고리, 순서 버튼 24×32와 16px 아이콘, 폼 제목·ID·구역 제목·라벨의 글꼴, 지우기의 `rgb(193, 0, 7)`, 대화상자 카드 16·24와 위험 바탕, 토스트 56·모서리 12·`--foreground`·닫기 44×44.
  - 새 시험 "every text in sight is 4.5:1 …": 보이는 글마다 글자색과 그 밑의 바탕(위로 올라가며 불투명할 때까지 섞음)을 캔버스로 sRGB로 읽어(`oklch()`·`color-mix()`도 브라우저가 그리는 대로) 4.5:1(큰 글 3:1) 아래를 모은다. 불투명도가 1보다 작은 조상 아래(끈 조작부, WCAG가 빼는 것), 숨긴 글, SVG 글(캔버스의 선 수)은 보지 않는다. 처음 화면, 토스트·검증 탭·물리명 전환 뒤, 시작 화면에서 빈 목록이다.
  - 새 묶음 "단계 5: 화면 제목과 카드": 시작 화면의 카드(16·24·흰 바탕), 제목 28px/36px 700, 버튼 40.
  - `canvas.spec.ts`의 새 시험(전반은 점 격자 단언을 더하지 않았다): React Flow 배경 패턴의 간격이 배율로 나누어 16×16, 점 반지름 1, 점 색이 `var(--canvas-dot)`, `.react-flow` 바탕이 `var(--panel)`이고 확대 뒤에도 같다. 캔버스 영역의 CSS 바탕도 `16px 16px` 방사 그라디언트다.
  - `structure.spec.ts` 다섯은 고치지 않고 통과했다. 3.12의 320px 표 시험 넷도 통과한다(아래 하나만 고쳤다).
- **고친 잘못**(구현 중): 표 머리를 `box-sizing: border-box`로 한 뒤에도 고정 열 `width`를 내용 폭(20·20·48)으로 두어 열이 여백을 빼고 4px만 남았다(체크 상자가 이름 칸으로 넘쳐 붙어 보였다). 320px 스크린숏으로 찾았고 너비를 여백 포함 값(36·36·64)으로 고쳐 위 E2E로 묶었다.
- **계획·스펙과 다른 것**
  - 63자 ID 시험의 "오류 줄이 표 너비"는 `> 표 − 16`에서 `≥ 표 − 16 − 0.5`로 고쳤다. 칸 여백이 사방 8이 되어 오류 줄의 글 폭이 정확히 표 − 16이다(뜻은 "타입 열이 아니라 표 너비"로 같다).
  - 체크 상자를 끈 테두리는 Design System에 없어 `--border`가 아니라 `--muted-foreground`로 했다(1.2:1이면 보이지 않는다). CLAUDE.md "Design System"의 체크 상자 줄에 이것과 포커스·잠금을 적었다.
  - 폼의 "지우기"는 대화상자의 채운 위험 버튼이 아니라 보조 꼴에 위험 글자색이다(한 화면에 채운 위험 버튼이 둘이 되지 않게. 속성 지우기는 묻지 않고 실행 취소로 돌린다). CLAUDE.md 버튼 줄에 "위험은 두 꼴"을 적었다.
  - 표의 "행 48"은 가장 낮은 높이로 읽었다. 속성 행은 이름이 두 줄(이름과 다른 쪽 이름)이라 64px쯤이다. CLAUDE.md 표 줄에 한 마디 더했다. 토스트 닫기의 44px도 토스트 줄에 적었다.
  - 상태 화면과 시작 화면의 주 버튼을 하나씩 정했다("폴더 열기", "다시 읽기"). 동작은 그대로다.
  - 전반의 "목록 줄·트리·탭·노드의 2px 안쪽 선"은 그대로 두었다(5.08이 다시 볼 수 있다고 했던 것). 왼쪽 패널 스크롤 상자가 3px 바깥 고리를 자르는 까닭이 그대로다.
- **6단계가 알아야 할 것**
  - 옛 색 쓸어내기(6.14): 원본에는 옛 색이 없다(`contrast.test.ts`). 계산된 스타일 훑기는 새 명암 훑기(`lowContrast`)의 꼴(캔버스로 색 읽기)을 그대로 쓸 수 있다. 남는 라이브러리 기본값은 전반 기록 그대로다(미니맵 가림막 `rgba(240, 240, 240, 0.6)`).
  - 분석 5.3이 정한 둘 밖에 F09의 `~다` 꼴 글이 남아 있다: "폴더를 다시 읽지 못했다", "주소가 가리키는 … 찾지 못했다", "이 주제영역에 보일 엔터티가 없다", "엔터티를 고르면 속성이 보인다", "`<폴더>`에 `model.yaml`이 있는 폴더가 없다", "화면을 그리다 오류가 났다", 시작 화면의 문제 셋. 바꿀지는 6단계(문서 6.21)에서 정한다. `docs/specs/web-viewer.md`의 두 문구(154·169·333·335행)는 6.21의 몫이라 고치지 않았다.
  - 체크 상자의 체크 그림은 CSS의 데이터 URI라 `currentColor`를 쓰지 못한다. 켠 바탕을 바꾸면 흰 체크와의 명암을 다시 본다.
  - 오른쪽 패널의 조작부는 이제 모두 `aria-disabled`다. 새 조작부도 `disabled`를 쓰지 않는다(`Check`, `ChoiceField`).
- **고친 파일**: `packages/web/src/styles.css`, `src/ui/{icons,Toast,StartScreen,UnsupportedScreen,DropOverlay,Notices}.tsx`, `src/ui/right/{AttrTable,AttrForm,EntityForm,EditableCell,NewEntityForm,Check(새)}.tsx`, `src/ui/screens/{NoModel,ModelError,EmptyTab,Loading,ErrorBoundary}.tsx`, `public/manifest.webmanifest`, `index.html`, 시험 `src/ui/{RightPanel,StartScreen,Screens,Notices,Shell}.test.tsx`, `src/ui/contrast.test.ts`, `e2e/{a11y,canvas,broken}.spec.ts`, 문서 `CLAUDE.md`(Design System 버튼·표·체크 상자·토스트 줄), 이 계획. 지운 파일 없음, 파괴적 작업 없음. 코어와 `packages/mcp/src`, `format/`는 그대로다.
- **관문**(모두 통과. 마지막 코드로 돌린 값)

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 999.77 kB(gzip 315.43 kB), CSS 40.02 kB   | 7 s    |
  | `pnpm test --project unit --project web-dom packages/web` | 57파일, 1,328 통과(1,313에서 +15)                  | 19 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | 43 s   |
  | `pnpm test:e2e`                                           | 100 통과(19파일, 96에서 +4)                        | 4.2 분 |

  `git diff --stat main -- packages/mcp/src format`은 비어 있고 `packages/core`의 변경은 단계 1의 12파일뿐이다. 개발 서버는 띄우지 않았고(스크린숏은 지운 임시 Playwright 시험으로 찍었다) 4310·4311은 비어 있다.

### 단계 5 리뷰 1회차 수정 (2026-12-20 00:50)

- **시험을 먼저 썼다**: 구성요소·단위 시험 21개와 E2E 여섯(고친 단언 다섯, 새 시험 하나)이고 이름은 모두 "단계 5 리뷰 1회차"로 시작하거나 그 말을 단 단언이다. 고치기 전 코드에서 지적한 까닭대로 실패했다: 새 `src/ui/styles.test.ts` 9개 모두(상태 화면 제목 20/28 · 600, 캔버스 밖의 10·11px, 키 표시 뱃지 없음, 12px 글의 줄 높이 20, 오른쪽 패널 보조 글자, 노드 초점, 16px 넘는 제목의 자간, 트리 묶음 초점, 6px 간격), `contrast.test.ts`의 둘(검증 목록의 색, 자리 글 색), `EditFeedback.test.tsx`의 넷(닫기·만료·교체·돌아갈 자리 없음에서 초점이 `body`), `LeftPanel.test.tsx`의 하나(`▾` 글자), `RightPanel.test.tsx`의 둘(키 표시, `+` 글자)과 뱃지 텍스트로 바꾼 기존 둘. E2E(옛 빌드): `broken.spec.ts`의 둘("오류"가 `rgb(194, 65, 12)`, 제목 `20px/28px 600 -0.6px`), `a11y.spec.ts`의 셋(오류 줄의 줄 높이 20px, Tab 순회에서 `rf__node-*` 넷과 `tree-group-*` 둘이 맨 상자에 가려 고리 없음, 키 표시 뱃지 없음), `canvas.spec.ts`의 새 하나(초점 온 상자의 테두리 `rgb(231, 229, 228)`, 고리 없음, 노드 자신의 2px 선). `contrast.test.ts`의 16진·`rgb()`·이름 색 훑기 둘은 원본에 그런 값이 없어 처음부터 통과했다(지킴이다).
- **A. 상태 화면 제목**(`styles.css`): `.state-screen .state-title`을 부록 J의 화면 제목 28/36 · 700(자간 -0.03em, `overflow-wrap: anywhere` 그대로)으로. 시작 화면(`.start-title`)과 끌어놓기 덮개(`.drop-title`)는 이미 28/36 · 700이었고 상태 화면 다섯(모델 없음, 모델 오류, 빈 탭, 읽는 중, 그리기 오류)은 모두 같은 `state-title`이다. 주석과 `broken.spec.ts`의 단언(`28px/36px 700 -0.84px`)을 맞추고, 1024×768(캔버스 영역 360px)에서 카드와 제목이 영역 안이고 제목이 넘치지 않음을 더했다. 320px 창은 지원하는 배치가 아니다(왼쪽 패널 300px만으로 찬다. 그때 캔버스 영역은 32px이고 문서가 옆으로 넘치는 것은 전과 같다). 제목 자신은 그때도 넘치지 않는다(`scrollWidth = clientWidth`, 임시 시험으로 잼).
- **B. 키 표시 뱃지**(`right/AttrTable.tsx`, `styles.css`): `FK`·`AK`를 `<span class="key-marks">` 안의 `.key-badge`(한 줄에 하나)로 그린다. 12px · 600, 줄 16·높이 20, 안쪽 여백 4, 모서리 4, `--muted` 바탕에 `--secondary-on-muted` 글자(`secondaryOnMuted on muted` 쌍, 7:1 넘음). `PK`는 그대로 체크 상자다(편집 조작부라 뱃지를 겹쳐 두지 않았다). 키 열은 여백 안 20px라 Design System 뱃지(여백 8)는 들어가지 않는다. 그래서 여백을 4로 하고 왼쪽 여백 안으로 4px 들어가게 했다(약 24px, 36px 열 안). 열 너비(36/80/80/36/64)는 바꾸지 않았다. 물리 타입은 12px 고정폭(11px에서), 옛 `.attr-marks`·`.attr-key` 10px 규칙은 지웠다. 320px 패널 스크린숏과 E2E(뱃지가 칸 안, 글이 넘치지 않음, 계산값)로 확인했다.
- **C. 보조 글자 12/16 · 500**(`styles.css`): `.panel-more`, `.entity-facts dt`, `.entity-areas-label`, `.attr-type-physical`, `.attr-other-name`, `.key-kind`, `.relationship-role`, `.relationship-kind`, `.issue-place`, `.field-error`를 묶은 규칙 하나로 12/16 · 500을 주고 각 규칙의 `font-size`를 뺐다. 그 밖에 12px을 적은 규칙은 이미 줄 16이었다(`styles.test.ts`가 "12px이면 줄 16, 범위 태그 20과 바깥 상자 30만 예외"로 묶는다). `a11y.spec.ts` 63자 ID 시험은 줄 수를 계산된 `lineHeight`로 나누고 그 값이 16px인지 본다. 오른쪽 패널 시험에 "패널의 모든 글이 12px 이상이고 12px이면 12/16 · 500 이상" 훑기를 더했다.
- **D. 검증 목록의 오류 색**(`styles.css`): `.issue-row.error .issue-severity`를 `--danger-text`(`#c10007`, 흰 바탕 5.9:1)로, 새 `.issue-row.warning .issue-severity`를 `--warning-text`로. 글("오류"·"경고")은 그대로다. 검증 탭과 모델 오류 화면이 같은 `IssueLine`이다. `textPairs`의 `warningText on white` 설명을 "경고"로 고쳤고 `dangerText on white`에 "오류"를 더했다. `broken.spec.ts`가 줄마다 글과 색의 짝(`오류 rgb(193, 0, 7)`, `경고 rgb(194, 65, 12)`)을 본다.
- **E. 캔버스 노드의 키보드 초점**(`styles.css`): `.react-flow__node:focus-visible`는 `outline: none`이고, 그 안의 `.entity-box`·`.ghost-box`가 고른 상자와 같은 규칙(`--primary` 선과 `0 0 0 3px var(--focus-ring)`)을 받는다. 끄는 중이면 고리와 들림 그림자를 함께 그린다. 상자 크기·기하(196/32/24)는 그대로다(선은 `outline-offset: -1px`, 바깥 상자는 테두리 색만). 초점을 받는 노드는 엔터티와 바깥 상자뿐이다(서브타입은 `focusable: false`). 필터·큰 그림자는 넣지 않았다. E2E: `canvas.spec.ts`의 새 시험(Tab으로 온 엔터티 상자와 바깥 상자의 계산값, 너비 196, 바깥 상자 196×32), `a11y.spec.ts` Tab 순회는 노드면 상자를, 트리 묶음이면 머리 줄을 보고 `rf__node-order`를 거쳐야 할 곳에 더했다.
- **F. 토스트가 사라질 때의 초점**(`ui/Toast.tsx`의 `useFocusBack`): 카드가 생길 때의 초점 요소를 기억하고, 카드가 사라질 때(닫기·만료·교체 모두 `ToastCard`가 내려가는 길) 초점이 카드 안이면 그 요소(문서에 있고 초점을 받으면) → 캔버스(`[data-testid="canvas"]`) 차례로 보낸다. 레이아웃 효과의 정리라 카드가 문서에서 빠지기 전에 옮겨 `body`로 떨어지지 않는다. 초점이 카드 밖이면 건드리지 않는다. 구성요소 시험 다섯(닫기 → 전 요소, 만료·전 요소 없음 → 캔버스, 교체 → 전 요소이고 새 토스트, 전 요소가 빠짐 → 캔버스, 초점이 밖이면 그대로). 구성요소 시험의 캔버스 대역에 진짜와 같은 `data-testid="canvas"`(`tabIndex -1`)를 넣었다.
- **G. 2px 안쪽 선을 쓰는 곳**: CLAUDE.md "색"에 "키보드 초점" 줄을 더했다(3px 고리: 입력란·버튼·세그먼트·체크 상자·아이콘 버튼·확대·범례 토글·속성 표 칸, 상자는 고른 꼴, 속성 행은 칸들이 안쪽에. 2px 안쪽 선: 목록 줄·트리 줄(묶음은 머리 줄)·패널 탭과 캔버스 탭·탭 닫기·링크 버튼·링크·크기 조절 손잡이. 토스트 닫기는 흰색 40% 고리). 포커스 고리 표 줄과 엔터티 상자 줄에 "Tab으로 온 상자"를 더했다. 단계 5 전반·후반 기록의 "노드는 2px 안쪽 선"은 이 회차로 바뀌었다.
- **H. 색 훑기**(`contrast.test.ts`): 16진 정규식을 `#rgb`·`#rgba`·`#rrggbb`·`#rrggbbaa`(뒤에 글자·숫자·`_`·`-`가 붙지 않음)로 넓히고 자기 시험을 더했다(`#root`, `#12`, 9자리는 아니다). 새 시험: 원본의 `rgb()`·`rgba()`는 반투명이고 허용한 넷(그림자의 검정과 `16,24,40`, 대화상자 뒤 `--foreground`, 어두운 토스트 위의 흰색) 가운데 하나, CSS 값과 TSX 문자열에 이름 색이 없음(`url()` 안의 체크 그림 `white`와 `theme.ts`의 키 이름은 뺀다). 지금 원본은 모두 통과한다. 규칙 읽기는 새 `src/testing/css.ts`로 옮겨 두 시험 파일이 함께 쓴다.
- **I. `textPairs`**(`ui/theme.ts`): 설명을 지금 쓰임대로 다시 적었고 쓰이지 않는 두 쌍(`primary on selected`: 끌어놓기 제목이 이제 흰 카드 위, `foreground on muted`: 세그먼트의 고른 칸은 흰 바탕)을 뺐다. 19쌍이고 값(명암비)은 그대로다.
- **J. 대화상자 제목**: `.dialog-title`에 `letter-spacing: -0.03em`. `styles.test.ts`가 "16px 이상·600 이상의 제목은 모두 -0.03em"으로 묶는다.
- **K. Feather 아이콘**(`ui/icons.tsx`, `Tree.tsx`, `right/AttrTable.tsx`): 새 `ChevronDownIcon`·`ChevronRightIcon`(16px, 선 2)이 트리 묶음의 `▾`·`▸` 대신이고(`aria-hidden` 칸, `aria-expanded` 그대로), 캐럿 칸이 16px라 영역 줄의 왼쪽 여백을 28→32px로 맞췄다. "속성 추가"의 `+`는 자리 글에서 빼고(이제 "속성 추가") 입력란 앞 8px에 `PlusIcon`(`--muted-foreground`, 누름을 지나감)을 두었다. 입력란 왼쪽 여백 32px(아이콘 16과 사이 8). 이름(`aria-label` "속성 추가")·높이 40·칸 48은 그대로다.
- **L. 트리 묶음의 초점**: `.tree-group:focus-visible`은 `outline: none`이고 `> .tree-group-head`가 2px 안쪽 선을 그린다(머리 줄의 모서리 8을 따른다).
- **M. 자리 글**: `::placeholder { color: var(--muted-foreground); opacity: 1 }`(흰 바탕 4.6:1, `mutedForeground on white` 쌍).
- **N. 6px 간격**: `.issue-row`는 `gap: 4px 8px`(줄 바꿈 사이 4, 옆 8)·위아래 여백 8, `.sync-status`의 점과 글 사이 8. 동기화 칸은 고정 148px 그대로이고 가장 긴 E.1 줄이 점·사이와 합쳐 약 140px라 넘치지 않는다(`fit.spec.ts` 통과, 주석의 138을 140으로).
- **남긴 것**(지시대로): 버튼 hover 표시, 닫기 버튼 목표 크기 차이(탭 닫기 32×44, 띠 닫기 32×32), 미니맵·범례 카드 모서리 12, 세그먼트 라디오의 Tab 순서, 6단계의 6.14 옛 색 쓸어내기와 6.21의 다른 F09 `~다` 문구, 상단 바 되돌리기·다시하기의 네이티브 `disabled`. 그 밖에 이 회차가 손대지 않은 6px: 토스트의 위아래 여백(44px 닫기로 56), 표 안 체크 상자의 위아래 6(32px 줄), 표 칸 버튼의 위아래 6(32px 칸)은 높이를 맞추는 값이라 그대로다.
- **고친 파일**: `packages/web/src/styles.css`, `src/ui/{Toast,Tree,icons}.tsx`, `src/ui/right/AttrTable.tsx`, `src/ui/theme.ts`, 시험 `src/ui/{styles.test.ts(새),contrast.test.ts,EditFeedback.test.tsx,LeftPanel.test.tsx,RightPanel.test.tsx}`, `src/testing/css.ts`(새), `e2e/{a11y,broken,canvas}.spec.ts`, 문서 `CLAUDE.md`(Design System의 포커스 고리·키보드 초점·입력란·뱃지·검증 목록·엔터티 상자 줄), 이 계획. 지운 파일 없음, 파괴적 작업 없음. 코어와 `packages/mcp/src`, `format/`는 그대로다. 스크린숏은 지운 임시 Playwright 시험으로 찍었고 개발 서버는 띄우지 않았다.
- **관문**(모두 통과. 마지막 코드로 돌린 값)

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 1,000.52 kB(gzip 315.64 kB), CSS 40.91 kB | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 58파일, 1,349 통과(1,328에서 +21)                  | 16 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | 32 s   |
  | `pnpm test:e2e`                                           | 101 통과(19파일, 100에서 +1)                       | 4.2 분 |

  `git diff --stat main -- packages/mcp/src format`은 비어 있고 `packages/core`의 변경은 단계 1의 12파일뿐이다. 4310·4311은 비어 있다.

### 단계 5 리뷰 2회차 수정 (2026-12-20 03:50)

- **시험을 먼저 썼다**: 구성요소·단위 시험 다섯과 E2E 둘을 새로 쓰고 E2E 하나에 단언을 더했다. 고치기 전 코드에서 지적한 까닭대로 실패했다: `Screens.test.tsx`의 새 시험(실제 `styles.css`를 문서에 넣고 계산값을 봄. 제목 칸의 글이 500자 문구까지 품어 `화면을 그리다 오류가 났다:`가 아님), `canvas.spec.ts`의 새 시험(옛 빌드에서 `.entity-key`의 `white-space`가 `normal`. 같은 옛 빌드를 임시 시험으로 재니 `order_item`의 키 칸 높이가 `PK FK` 32px, `PK`·`FK` 16px), `a11y.spec.ts`의 새 시험(옛 빌드에서 뱃지 왼쪽이 체크 상자보다 -4px, 이름 칸 둘째 줄과 어긋남), `styles.test.ts`의 셋(D: at-rule 안의 첫 규칙 `valueOf`가 `undefined`. G: `word-break`를 잠시 빼고 돌려 실패 확인. H: 굵기 `undefined`). C의 회귀 시험은 새 검사 함수(`strayColors`)의 시험이라 옛 정규식과 견주지 않았지만, 옛 정규식은 `lightblue`·`rebeccapurple`(목록에 없음), `rgb(100% 0% 0%)`(숫자 뒤 `%`에서 맞지 않음), `hsl()`(검사 없음)을 놓쳤고 `rgb(0 0 0 / 50%)`는 알파를 50으로 읽어 잘못 거부했다.
- **A. 그리기 오류 화면**(`ui/screens/ErrorBoundary.tsx`, `styles.css`): `<p class="state-error">` 안에 제목 `<span class="state-title">화면을 그리다 오류가 났다:</span>`와 문구 `<span class="state-error-text">`를 각각 블록으로 둔다. 제목만 28/36 · 700이고 문구는 본문 14/20 · 400, `--muted-foreground`(흰 카드 위 4.6:1, `mutedForeground on white` 쌍), `overflow-wrap: anywhere`, 제목과 사이 8px, 최대 높이·스크롤 없음. `p`의 `textContent`는 전과 같아(`화면을 그리다 오류가 났다: x…`) AC-24 시험은 그대로 통과한다.
- **B. 캔버스 키 표시**(`styles.css`): `.entity-key`를 폭 36px(28에서)과 `white-space: nowrap`으로. 10px · 600은 그대로다. `PK FK`가 한 줄(16px 이하)이고 24px 줄 안이다. 상자 너비(196 또는 배치의 너비)·머리 32·줄 24, 낮은 배율 규칙, 관계선, `boxHeight`·배치 너비는 그대로이고 이름 칸이 8px 줄어 넘치면 전처럼 말줄임이다. 새 E2E는 영업 탭의 모든 줄을 논리명·물리명 둘 다에서 본다: 키 칸 높이 16 이하, `nowrap`, 칸 안, 줄 24, 키·이름·타입이 겹치지 않고 줄 안, 상자 너비가 노드 너비. `order_item`이 `PK FK`·`PK`·`FK`·빈 칸 넷을 다 가진다.
- **C. 색 검사**(`ui/contrast.test.ts`): 새 `strayColors(text, css)`가 `rgb()`·`rgba()`를 숫자·퍼센트·쉼표·공백·`/` 알파 어느 꼴이든 읽어 허용한 넷(그림자의 검정과 `16,24,40`, 덮개의 `12,10,9`, 어두운 토스트 위의 흰색)의 반투명만 통과시키고, 그 밖의 색 함수(`hsl()`·`hsla()`·`hwb()`·`lab()`·`lch()`·`oklab()`·`oklch()`·`color()`)는 모두 거부하고, CSS 이름 색 148개 전체(`NAMED_COLORS`)를 CSS 값의 낱말(`url()` 안 제외)과 TSX의 따옴표 낱말에서, 시스템 색(`Canvas`·`CanvasText` 등)을 CSS 값에서 찾는다. 이름을 받는 속성(`container`, `grid-area`, `font-family` 등)의 값은 색이 아니라 뺀다(`container: canvas / inline-size`). 회귀 시험은 이름 색 148개 모두(값과 TSX 문자열), 퍼센트 `rgb()`, 불투명 알파, 색 함수 열여섯 꼴이 거부되고 허용 반투명 일곱 꼴과 색이 아닌 값이 통과함을 본다. 지금 앱 원본에는 위반이 없다.
- **D. `src/testing/css.ts`**: 정규식 대신 새 `parseRules(css)`가 글자를 따라 읽는다. 블록 at-rule(`@media`·`@container`·`@supports`)의 안으로 들어가 그 안의 규칙이 저마다 제 선택자로 나오고, 문장 at-rule(`@import …;`)은 건너뛴다. 설명을 그대로 고쳤다. `valueOf('.top-bar .radio', /padding-right/)`는 `8px`, `valueOf('.canvas .react-flow__panel.legend', /margin-bottom/)`는 `calc(15px + 150px + 8px)`이고 `@`가 든 선택자는 없다. 이 도우미를 쓰는 `styles.test.ts`·`contrast.test.ts`는 모두 통과한다.
- **E. 시험 이름과 주석**: `broken.spec.ts`의 시험 이름·주석과 `Screens.test.tsx`의 시험 이름에서 "section title"을 "screen title (28/36 · 700)"로 고치고 중복 주석 한 줄을 뺐다. 같은 시험의 1024px 단언이 창을 줄인 바로 뒤에 재어, 오른쪽 패널이 줄기 전(영역 303px)을 잡는 경합이 있었다(1회차부터. 이번 첫 E2E 실행과 단독 세 번 중 한 번에 실패). 영역이 360px가 될 때까지 기다린 뒤 재도록 고쳤다(단독 6회 통과).
- **F. 속성 표의 FK 뱃지**(`styles.css`): `.key-badge`를 높이 16(줄 16)으로 하고 `.key-marks`의 위 여백 4와 왼쪽 -4를 뺐다. 체크 상자의 32px 줄(`margin: 6px 0`) 바로 아래, 이름 칸의 둘째 줄 자리에 서서 행 높이를 늘리지 않는다. **왼쪽도 맞췄다**: 뱃지 왼쪽 끝이 체크 상자·머리글 "키"와 같은 8px이고, 약 24px라 열의 오른쪽 여백으로 4px 들어가 36px 열 안에 있다(열 너비 36/80/80/36/64 그대로). 새 E2E가 420px와 320px에서 뱃지가 체크 상자 아래 6px(둘째 줄 자리), 이름 칸 내용 안, 왼쪽 0, 키 열 안이고(420px에서는 다른 이름과 같은 줄), 모든 행의 "행 높이 − 이름 칸 내용 높이"가 FK 유무와 상관없이 하나임을 본다. FK와 AK를 함께 가진 속성은 둘째 뱃지(4px 간격)가 행을 늘릴 수 있다(예제에는 없다). CLAUDE.md 뱃지 줄의 예외 문장을 이대로 고쳤다.
- **G. 상태 화면 제목**(`styles.css`): `.state-screen .state-title`에 `word-break: keep-all`. 긴 영문·경로는 있던 `overflow-wrap: anywhere`가 맡는다. `broken.spec.ts`의 1024px 경계 단언(카드와 제목이 영역 안, 제목이 넘치지 않음)에 계산된 `wordBreak: keep-all`을 더했다.
- **H. 고정폭 보조 글자**(`styles.css`): `.folder-name`과 `.entity-row-other`(물리명이면 고정폭이 아닌 꼴도 같은 규칙)를 12/16 · 500으로. `.mono`는 글꼴만 바꾼다. `fit.spec.ts`의 상단 바 맞춤 시험(1,024px의 두 모델과 "오류 400 · 경고 11")은 통과한다.
- **고친 파일**: `packages/web/src/styles.css`, `src/ui/screens/ErrorBoundary.tsx`, `src/testing/css.ts`, 시험 `src/ui/{Screens.test.tsx,styles.test.ts,contrast.test.ts}`, `e2e/{a11y,broken,canvas}.spec.ts`, 문서 `CLAUDE.md`(Design System의 뱃지 줄, 속성 줄), 이 계획. 지운 파일 없음, 파괴적 작업 없음. 코어와 `packages/mcp`, `format/`는 그대로다. 고치기 전 측정은 지운 임시 Playwright 시험으로 했고 개발 서버는 띄우지 않았다.
- **남긴 것**(지시대로): 고른 상자와 Tab으로 초점만 받은 상자가 같은 꼴인 것, 토스트 초점이 캔버스로 돌아올 때 `.canvas:focus`의 표시가 없는 것, 1·2회차에서 미룬 것(버튼 hover, 닫기 버튼 목표 크기 차이, 미니맵·범례 카드 모서리 12, 세그먼트 라디오 Tab 순서, 6.14의 라이브러리 기본색, 6.21의 다른 F09 `~다` 문구, 상단 바 되돌리기·다시하기의 네이티브 `disabled`).
- **관문**(모두 통과. 마지막 코드로 돌린 값)

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 1,000.64 kB(gzip 315.66 kB), CSS 41.17 kB | —      |
  | `pnpm test --project unit --project web-dom packages/web` | 58파일, 1,354 통과(1,349에서 +5)                   | 15 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | 31 s   |
  | `pnpm test:e2e`                                           | 103 통과(20파일 중 perf 빼고, 101에서 +2)          | 1.7 분 |

  `git diff --stat main -- packages/mcp/src format`은 비어 있다. 4310·4311은 비어 있다.

### 단계 6 (전반 6.01~6.08) (2026-12-20 04:35)

- **작업**: 6.01~6.08 완료. 6.09 이후는 다음 부분의 몫이다. 시험은 결과를 명령 기록(`__erd.commands()`의 새 줄을 `toEqual`로 통째로), OPFS 파일(전후 `{ 경로: 글 }`의 더함·지움·바뀜 목록과 코어 `loadModel`로 읽은 값), 빌드한 CLI의 `validate` 종료 코드로 본다. 기다림은 `whenIdle()`과 Playwright의 `expect`뿐이고 `waitForTimeout`은 없다. 새 시험 17개는 기존 `canvas.spec.ts`와 함께 `--repeat-each=3`(작업자 5)으로 123개가 모두 통과했다.
- **6.01 도우미**: `e2e/support/validate.ts`의 `validateFiles(bytes)`는 `readOpfsFiles`의 바이트를 `os.tmpdir()`의 새 폴더(`erdmaker-e2e-*`)에 풀어 `node packages/cli/dist/bin.js validate <폴더>`를 `spawnSync`로 부르고, 통과·실패·예외 모두 `finally`에서 폴더를 지운다. `{ code, stdout, stderr, folder }`를 돌려준다(`folder`는 지운 뒤의 경로라 시험이 정리를 볼 수 있다). 경로 조각이 빈 것·`.`·`..`이면 던진다. `validateOpfs(page, folder)`는 그 OPFS 폴더의 지금 바이트로 같은 일을 한다. 도우미 자신의 시험(`edit-entity.spec.ts`의 "6.01 CLI 검증 도우미")이 예제는 종료 0, 모르는 키를 넣은 `tag`는 종료 1과 stderr의 파일 이름, 두 경우 모두 폴더가 없어졌음을 본다.
- **6.02 도우미**: `e2e/support/drag.ts`의 `dragNode(page, testId, by, whileDragging?)`는 상자 머리(`.entity-head`)의 가운데에서 `down` → `move`(10단계, `DRAG_STEPS`) → `whileDragging` → `up`이다. `canvas.spec.ts`의 끌기 시험 둘(`party`의 배치 생성, 끄는 상자의 그림자)을 이 도우미로 바꿔 도우미를 확인했다(흔들림 시험은 3px·3단계라 그대로다).
- **더한 도우미(계획에 없던 것)**: `e2e/support/files.ts`(`opfsTexts`, `asTexts`(UTF-8 아니면 실패), `fileChanges(before, after)` → `{ added, removed, changed }` 정렬, `loadTexts`(메모리 어댑터의 `loadModel`), `coreAnswer(files, command)`(그 파일의 모델로 새 편집기를 만들어 같은 명령의 코어 답. 화면의 거부 문구를 코어의 말과 견준다)), `e2e/support/log.ts`(`LogLine`, `commandLog`, `logMark`, `logSince`, `debugExecute`). `e2e/support/idle.ts`의 `state()` 타입에 `edit`를 더했다.
- **`e2e/edit-entity.spec.ts`(12)**
  - 6.03 AC-01: `sales`에서 "엔터티 추가" → `배송`/`DELIVERY`(ID 비움, 제안 `delivery`) → 만들기 → 초점이 `attr-add` → `배송번호`·`배송일시`·`수령인`. 새 기록 넷이 정확히 `batch`(`entity.create` `{ id: delivery, name: 배송, physical: { name: DELIVERY }, subjectArea: sales }` + `layout.placeNodes` `{ subjectArea: sales, nodes: { delivery: <view()의 자리> } }`, `ids: [delivery, null]`)와 `attribute.create` 셋(`id`는 파일의 속성 ID)이다. 파일은 `entities/delivery.yaml` 더함, `layouts/sales.json`·`subject-areas/sales.yaml` 바뀜뿐이고 CLI는 종료 0과 `OK: 11 entities, …` 한 줄이다.
  - 6.04 AC-10: `order`의 정의(`Ctrl+Enter`)는 `entity.update` 하나와 `entities/order.yaml`만. 범위 `logical`은 기록에 `ok: false, code: validation` 한 줄, 토스트 글이 `고치지 못했습니다: ` + 코어(`coreAnswer`)의 문구 그대로이고 코어의 문제에 `R08`이 있으며, 파일·`revision`·`edit`·선택 상자 값(`both`)이 그대로다. `catalog` 체크는 `subjectArea.addEntities` 하나와 `subject-areas/catalog.yaml`만 바뀌고, `catalog` 탭에서 `order`가 격자 `(40, 193 + 80)`(배치 상자 가운데 가장 낮은 `product`의 끝. 물리 전용 `product_tag`는 논리명에서 그려지지 않고 그 끝 121은 더 위)이며 탭을 열어도 파일이 그대로다.
  - 6.05 AC-11: `catalog`에서 `node-tag`를 누르고 `Delete` → 대화상자 제목 "태그 지우기", 두 줄(E.3의 영역 문구와 "모델에서 지우면 관계 2개, 주제영역 1곳의 자리와 자식 엔터티의 이주된 속성도 없어집니다."), 버튼 셋. "이 주제영역에서 빼기"는 `subjectArea.removeEntities`이고 `layouts/catalog.json`·`subject-areas/catalog.yaml`만 바뀌며 `entities/tag.yaml`은 바이트까지 같다. "모델에서 지우기"는 `entity.delete`이고 `entities/tag.yaml`, `relationships/product_has_tag.yaml`, `relationships/product_tag_tag.yaml`이 지워지고 `entities/product_tag.yaml`, `layouts/catalog.json`, `subject-areas/catalog.yaml`이 바뀌며 `issues`가 0·0, `issues()`에 오류 없음, CLI 종료 0. 전체 탭은 "모델에서 지웁니다."와 버튼 둘, `sales`의 바깥 상자 `ghost-tag`는 바깥 문구와 버튼 둘이고, 취소·`Escape` 뒤 기록과 파일이 그대로다.
  - 6.06 AC-18: `addInitScript`로 `FileSystemHandle.prototype`의 `queryPermission`·`requestPermission` 호출을 모드와 함께 적는다. 예제를 열면 `edit.permission`이 `granted`이고, `attr-add`로 속성 하나를 더하면 기록 `ok`, 알림 없음, `edit`가 `{ granted, saved, pending: false, canUndo: true, canRedo: false }`, `sync-status`가 `saved`, 파일에 속성이 있다. 그동안 쓰기 권한의 질의와 요청이 하나도 없다(두 함수가 있는 것도 본다). F09의 `probeRoot`가 하는 읽기 권한 질의(`queryPermission:read`)만 있다.
  - 6.07 AC-20: 논리명 `고객`이면 ID 칸의 제안이 `gogaek`, 물리명 `CUSTOMER`를 더하면 `customer_2`. `Bad ID`는 칸 아래 글이고 기록이 없다. `order`는 기록에 `ok: false, code: id-taken` 한 줄, ID 칸 아래 글이 코어의 문구(`commands[0]: entity id "order" is already used`, `coreAnswer`로 구함) 그대로이고 폼과 세 칸의 값이 남으며 파일이 그대로다. 자리: 맞춘 `sales`에서 캔버스 가운데(`.react-flow__viewport`의 변환 행렬로 흐름 좌표로 바꾸고 `(98, 16)`을 빼 반올림)가 첫 상자의 자리와 같고, 드러내기가 새 상자를 가운데에 두므로 곧바로 하나 더 만들면 같은 자리라 `(24, 24)` 옆이다(명령과 `view()` 둘 다). 스키마 필터: 예제 사본(`model.yaml`에 `schemas: shop`, `order`에 `schema: shop`)에서 `shop`을 고르면 `order`만 그려지고, 스키마 없는 `delivery`를 만들면 필터가 풀리고(`schemaFilter` 없음, 선택 상자 "전체 스키마") 그 상자가 보이며 고른 엔터티다.
- **`e2e/edit-attr.spec.ts`(5)**
  - 6.08 AC-08 이름: `ord_dtm` 이름 칸 `주문시각` Enter는 `attribute.update { set: { name } }` 하나와 `entities/order.yaml`만. `Escape`, 공백뿐인 논리명(줄 아래 "논리명은 비울 수 없습니다", `aria-invalid`)은 기록과 파일이 그대로다. `names-physical`(쓰기 가능이라 `layout.update { subjectArea: sales, set: { display: { names: physical } } }`) 뒤 칸이 `ORD_DTM`이고 `ORDER_DTM`은 `set: { physical: { name } }`이다.
  - 6.08 AC-08 타입·NOT NULL: `decimal(12,2)`는 `set: { type: { base: decimal, precision: 12, scale: 2 } }, unset: ['domain']`, 도메인 이름 `번호`는 `set: { domain: number }, unset: ['type']`(3단계 기록의 "다른 쪽을 함께 지운다" 그대로), `varchar(20)`은 줄 아래 C.3의 글이고 명령이 없다. NOT NULL 끔은 `unset: ['nullable']`. 파일에서 각 값을 코어로 읽어 본다.
  - 6.08 이주된 칸: `cust_no`의 이름·타입·NOT NULL·PK가 `aria-disabled="true"`와 E.4의 `title`이고, 눌러도(아래) 칸이 열리지 않고 체크가 바뀌지 않으며 기록·파일이 그대로다.
  - 6.08 AC-09 PK 네 갈래: `order_item.qty`(NOT NULL) 켬은 `key.update` 하나, 새 속성 `비고`(NULL 허용) 켬은 `batch`(`key.update` + `attribute.update { set: { nullable: false } }`, `ids: [null, null]`), 새 엔터티 `메모`의 새 속성 켬은 `batch`(`key.create { kind: primary }` + NOT NULL, `ids: [<키 ID>, null]`), 그것을 끄면 `key.delete`. 파일의 키와 `nullable`, 마지막에 CLI 종료 0.
  - 6.08 AC-09 순서·지우기: `line_no` 위로는 `before: ord_no`, 끝에서 둘째가 된 `qty` 아래로는 `before`가 없다. 처음 줄의 위로·끝 줄의 아래로는 `aria-disabled`. 속성 폼의 "지우기"와 줄에 초점을 둔 `Delete`는 `attribute.delete`. 파일의 속성 차례를 단계마다 보고 바뀐 파일은 `entities/order_item.yaml` 하나, CLI 종료 0.
- **계획에서 벗어난 점**
  - 도우미 파일 둘(`files.ts`, `log.ts`)을 더했다. 부록 G.2가 공통 도우미로 적은 "`{ 경로: 글 }` 읽기(전후 비교)"이고, 6.09~6.13이 같은 꼴로 기록과 파일을 견주게 하려는 것이다.
  - 6.02의 도우미를 기존 `canvas.spec.ts` 끌기 시험 둘에 바로 썼다(새 소비자 6.09보다 먼저 도우미가 맞는지 보려고).
  - AC-20의 "같은 자리에 또 만들면": 둘째 엔터티는 `배송항목`/`DELIVERY_ITEM`이다. 같은 물리명 `DELIVERY`는 코어가 `table name "DELIVERY" is already used …`로 거부한다(시험을 처음 쓸 때의 잘못이었다. 제품 결함이 아니다).
  - 잠긴 조작부(`aria-disabled`)는 Playwright가 "꺼짐"으로 보아 `click()`이 끝없이 기다리므로 `click({ force: true })`로 사람처럼 누른다.
  - 기록의 `model`은 연 폴더 자신이 `''`다(`state().model`과 같은 코어의 모델 폴더 경로. 주소에서만 `.`이다). 시험이 그대로 본다.
- **제품에서 발견한 결함**: 없다. 고친 웹 코드가 없다. 결함은 아니지만 적어 둘 것: 새 엔터티 폼의 `id-taken`은 ID 칸 아래 글과 함께 거부 토스트도 뜬다(결정 24의 "코어가 거부하면 토스트"와 FR-09의 "ID 칸 아래"가 둘 다 맞는다. 부록 E.4는 둘 중 하나를 빼라고 적지 않았다). 시험은 토스트를 단언하지 않는다. 겹쳐 보이는 것이 거슬리면 6.21이나 디자인 리뷰에서 정한다.
- **고친 파일**: 새 `packages/web/e2e/{edit-entity,edit-attr}.spec.ts`, `e2e/support/{validate,drag,files,log}.ts`, 고친 `e2e/canvas.spec.ts`(끌기 둘을 `dragNode`로), `e2e/support/idle.ts`(`edit` 타입), 이 계획. 웹 원본·코어·`packages/mcp`·`format/`은 그대로다.
- **다음 부분이 알아야 할 것**
  - 기록 비교: `const mark = await logMark(page)` → 조작 → `whenIdle` → `expect(await logSince(page, mark)).toEqual([...])`. 화면의 성공 줄은 `{ seq, kind: 'execute', origin: 'ui', model: '', command, ok: true, changed: true }`에 만든 것이 있으면 `id`, 묶음이면 `ids`(하위 명령마다 만든 ID나 `null`)다. 거부 줄은 `{ …, ok: false, code }`(문구가 없다).
  - 파일 비교: `const before = await opfsTexts(page, EXAMPLE)` → … → `fileChanges(before, await opfsTexts(page, EXAMPLE))`. 값은 `loadTexts(files)`의 `model`에서 읽는다. 화면 거부의 문구는 `coreAnswer(before, command)`로 코어의 것을 구해 견준다.
  - CLI: `validateOpfs(page, EXAMPLE)` → `{ code, stdout, stderr }`. `pnpm build` 뒤라야 한다(미리보기와 같다).
  - 끌기: `dragNode(page, 'node-customer', { x: 80, y: 60 }, async () => { /* 끄는 동안 */ })` 뒤 `whenIdle`. 6.09의 전후 바이트 비교는 `fileChanges`로 `changed: ['layouts/sales.json']`·`added: ['layouts/party.json']`를 바로 단언할 수 있다.
  - 엔터티 고르기는 목록 줄(`entity-row-<id>`), 속성 줄 고르기는 칸을 열지 않게 줄의 왼쪽 위(`click({ position: { x: 2, y: 2 } })`)를 누른다. 칸 편집은 닫힌 칸(버튼)을 누르면 같은 `data-testid`의 입력란이 열린다.
  - 6.13(같은 결과)의 재생은 `files.ts`의 `loadTexts`·`coreAnswer`와 같은 꼴에 `listReservedFiles`와 `writeChanges`를 더하면 된다.
- **관문**

  | 명령                                                      | 결과                                               | 시간   |
  | --------------------------------------------------------- | -------------------------------------------------- | ------ |
  | `pnpm build`                                              | 통과. JS 1,000.64 kB(gzip 315.66 kB), CSS 41.17 kB | 6 s    |
  | `pnpm test --project unit --project web-dom packages/web` | 58파일, 1,354 통과(그대로. 웹 원본을 고치지 않았다) | 15 s   |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                     | 31 s   |
  | `pnpm test:e2e`                                           | 120 통과(21파일 중 perf 빼고, 103에서 +17)         | 4.2 분 |

  새 시험의 안정성: `playwright test -c packages/web e2e/edit-entity.spec.ts e2e/edit-attr.spec.ts e2e/canvas.spec.ts --repeat-each=3`이 123 통과(작업자 5, 1.4분). 첫 실행이 시험 전에 약 127초를 기다린 것은 CLAUDE.md의 WSL 연결 지연이다.

### 단계 6 (중반 6.09~6.15) (2026-12-20 05:10)

- **작업**: 6.09~6.15 완료. 6.16 이후는 마지막 부분의 몫이다. 시험은 전반과 같이 명령 기록(`logSince`의 새 줄을 `toEqual`로 통째로), OPFS 파일(이번에는 글이 아니라 **바이트**: 새 `asHex`·`opfsHex`의 16진 글을 `fileChanges`로 견준다), `view()`·`state()`로 본다. 기다림은 `whenIdle()`, Playwright의 `expect`·`expect.poll`, 그리고 밖의 변경을 보는 곳에서만 F09의 한도(감시 3초, 훑기 8초) 안의 100 ms 표본이다. `waitForTimeout`은 새 시험에 없다. 새 E2E 시험 25개는 파일마다 `--repeat-each=3`으로 모두 통과했다(아래 표).
- **`e2e/move.spec.ts`(2, 6.09 AC-02)**
  - `sales`에서 `node-customer`를 끌면 새 기록이 `layout.placeNodes { subjectArea: sales, nodes: { customer: <놓은 자리> } }` 하나다(`sales`에는 격자 엔터티가 없어 고정 노드가 없다). 끌기 전후의 바이트를 견주면 `layouts/sales.json` 하나만 다르고, 그 파일은 줄 수가 같고 다른 줄이 하나(`    "customer": { "x": 40, "y": 40 },` → 명령의 값)뿐이다(`order`의 `width`, `product`의 `color`, `display`, 엣지의 꺾임점과 차례가 그대로). `view()`의 `customer`가 그 자리이고 다른 넷은 그대로, 고른 엔터티가 `customer`다.
  - `party`(배치 없음)에서 `node-address`를 끌면 새 기록이 `layout.placeNodes { subjectArea: party, nodes: { address: <놓은 자리>, corporate_customer·customer·personal_customer: 끌기 전 view()의 자리 } }` 하나이고, 바이트 비교의 결과가 `added: ['layouts/party.json']`뿐이며 그 파일이 `{ formatVersion: '0.1', subjectArea: 'party', nodes }`(명령의 노드 그대로)다. 끈 뒤 `view()`에서 셋의 자리가 그대로다.
  - 놓은 자리는 끌기 전 자리 + 이동 거리/배율의 반올림으로 **정확히** 계산해 단언한다(아래 "발견" 1).
- **`e2e/display.spec.ts`(3, 6.10 AC-15)**
  - `catalog`에서 `names-physical`은 `layout.update { subjectArea: catalog, set: { display: { names: physical } } }` 하나, 바뀐 파일은 `layouts/catalog.json` 하나이고 그 JSON이 전 값에 `display: { names: physical }`만 더한 것이며 키 차례가 `formatVersion, subjectArea, display, nodes`(부록 A.4)다. 새 페이지(같은 컨텍스트, 기억한 폴더)에서 `catalog`·물리명이고 `view()`의 제목이 `PRODUCT`·`PRODUCT_TAG`다.
  - `party`에서 `level-key`는 `layout.update { subjectArea: party, set: { display: { level: key } } }` 하나와 새 `layouts/party.json` 하나이고 그 글이 바이트까지 `{ formatVersion, subjectArea: party, display: { level: key }, nodes: {} }`의 정규형이다. 엔터티 넷은 격자에 그대로다.
  - `party`에서 `entity-row-product_tag`(물리 전용)를 누르면 `catalog`가 열리고 물리명이 되지만 기록이 비고 파일 바이트가 그대로다. 이어 `level-key`는 `layout.update { …catalog, set: { display: { level: key } } }`만 내고(`names`는 쓰지 않는다) 덮어쓴 물리명이 남는다(FR-12 "바꾼 축만"). 새로고침하면 `catalog`의 배치에 `names`가 없어 논리명, 수준은 `key`다.
  - 쓰기 권한이 `prompt`인 경우는 2.20의 단위 시험(`src/state/edit-session.test.ts`의 "AC-15 표시 설정")이 닫는다는 것을 파일 머리 주석에 적었다.
- **`e2e/undo.spec.ts`(3, 6.11 AC-12)**
  - 처음에 `undo`·`redo`가 꺼져 있다. `ord_dtm` 이름 칸 `주문시각` Enter 뒤(초점은 닫힌 칸 버튼) `Ctrl+Z`면 칸이 `주문일시`, OPFS 바이트가 처음과 같고 `edit`가 `{ pending: false, canUndo: false, canRedo: true }`, 버튼이 꺼짐·켜짐이다. `Ctrl+Shift+Z`면 칸과 바이트가 고친 뒤와 같다. 다시 `Ctrl+Z`, `Ctrl+Y`도 같다. 기록은 고침 뒤 `undo`·`redo`·`undo`·`redo` 네 줄(`origin: ui`, `ok: true`)이다.
  - 칸의 입력란 안에서 글자를 친 뒤 `Ctrl+Z`는 브라우저의 되돌리기다: 입력란이 열린 채 값이 `주문시각`으로 돌아가고 기록·`revision`·바이트가 그대로이며, 그대로 Enter도 명령이 없다.
  - 칸을 편집하는 중에 `undo` 버튼을 누르면 그 칸만 닫히고(버튼으로 돌아가 글이 모델 값) 기록·바이트가 그대로이며 `canUndo`가 참으로 남는다. 엔터티 폼의 정의 초안도 같다. 편집 중인 것이 없을 때 누르면 고침을 되돌린다(`undo` 한 줄).
- **`e2e/external.spec.ts`(5, 6.12 AC-16)**: 감시(`observer`)와 훑기(`polling`, `FileSystemObserver`를 지운 페이지)에서 같은 두 시험을 돌고, 주석 시험 하나.
  - 자기 쓰기: `watchHeld` 뒤 AC-01의 흐름(만들기와 속성 셋, `revision` +4) 다음, **그 방식의 한도 전체 동안** 100 ms마다 `external-change` 띠가 없고 `canUndo`가 참이며 `revision`이 그대로인지 본다(되풀이 단언). 끝에 `reloads`가 편집 전보다 크고, 기록의 `reset`은 `open` 하나뿐이다.
  - 그 뒤 OPFS의 `entities/tag.yaml`의 이름을 밖에서 고치면 한도 안에 `external-change` 띠(부록 E.2의 글)가 뜨고 `canUndo` 거짓, `revision` +1, `undo` 꺼짐, 목록 줄이 `꼬리표`, 기록 끝이 `{ kind: reset, reason: external }`, 탭·열린 탭·고른 엔터티가 그대로이고 앞서 쓴 `delivery`가 파일과 캔버스에 남는다.
  - 편집 없이 연 예제의 밖의 변경: 한도 안에 `revision` +1, 그동안과 뒤에 띠가 없고 기록이 `reset open`·`reset external` 둘, 탭·고른 엔터티 그대로.
  - 부록 G.2의 주석: 밖에서 `entities/order.yaml` 끝에 `# 메모` 줄을 더하면 다시 읽히되 띠가 없다(비울 이력이 없다. 부록 G.2는 "뜨면 닫는다"이지만 뜨지 않음을 단언했다). 화면에서 `order`의 정의를 고치면 그 파일이 주석 없는 정규형(예제의 원문에서 정의 한 줄만 바꾼 글과 바이트까지 같다)이 되고, 그 뒤 한도 전체 동안 띠 없음·`canUndo` 참·`revision` 그대로이며 `reloads`가 오른다.
- **`e2e/same-result.spec.ts`(2, 6.13 AC-03·19)**: 새 도우미 `e2e/support/replay.ts`의 `replay(start, log)`가 기록을 Node에서 다시 실행한다: 메모리 어댑터에 `start`, `reset` 줄에서 (쓸 것이 있으면 먼저 `writeChanges`) `loadModel` → `listReservedFiles` → `createEditor({ reservedFiles })`, `execute`·`undo`·`redo` 줄마다 그 편집기, 끝에 `writeChanges(fs, 저장한 모델, 지금 모델)`. 답(`seq`, `ok`, `code`, `id`, `ids`)과 메모리 폴더의 `{ 경로: 글 }`을 낸다. `pageAnswers(log)`가 화면 기록의 같은 필드다.
  - 주 시나리오(부록 G.2의 차례 그대로): 예제를 연 직후 OPFS 바이트가 저장소의 예제와 같음을 먼저 본 뒤, `sales`에서 `배송`(`DELIVERY`) → 속성 셋 → 둘째 속성 PK → 셋째 속성 위로 → 첫 속성 타입 `string(20)` → `order` 정의 → `tag`를 `sales`에 → `node-delivery` 끌기 → `names-physical` → `Ctrl+Z` 둘, `Ctrl+Shift+Z` 하나(입력란에 초점이 없음을 확인) → `whenIdle()` 직후 OPFS를 읽는다. 기록의 꼴이 `reset open, batch, attribute.create ×3, batch, attribute.move, attribute.update, entity.update, subjectArea.addEntities, layout.placeNodes, layout.update, undo, undo, redo`이고 모두 `ok`이며, 다시 실행한 답이 같고, **파일 목록과 바이트가 같다**.
  - 둘째 사례(AC-03의 지우기와 거부): `catalog`에서 `tag`를 "모델에서 지우기", `order` 범위 `logical`(코어 `validation`), 새 엔터티 ID `order`(`id-taken`), `product`의 마지막 속성 지우기와 `undo`·`redo` 버튼. 기록이 `reset open, entity.delete, entity.update ✗ validation, batch ✗ id-taken, attribute.delete, undo, redo`이고 다시 실행한 `ok`·`code`가 같으며 파일 목록·바이트가 같다(`tag.yaml`과 관계 둘이 없다).
  - 시험이 헛돌지 않는지: 다시 실행할 기록에서 끝 줄을 뺀 임시 변형으로 두 시험이 모두 실패함을 보고 되돌렸다.
- **`e2e/design.spec.ts`(10, 6.14 AC-21)**: 머리 주석에 부록 J의 줄마다 "이 파일"과 "다른 시험"(5단계가 넣은 `a11y`·`canvas`·`fit`·`broken`·`structure`의 단언, `contrast.test.ts`) 대응표를 두고, 다른 시험이 본 단언은 복사하지 않았다. 색은 모두 캔버스로 그린 sRGB로 견준다(채널마다 1 이하).
  - J1 토큰: `colors`의 21개를 요소에서 `var(--…)`로 풀어 그린 색이 `theme.ts`의 16진값과 같다(`oklch()`·`color-mix()` 토큰 포함). `textPairs` 19쌍을 그린 색과 16진값으로 각각 계산해 판정이 같고 모두 4.5:1 이상(스펙 7장 7). `:root`의 글꼴 목록(차례까지), 14/20, `tabular-nums`, 바탕 `--panel`, 글자 `--foreground`.
  - J2 상단 바: 56, 흰 바탕, 아래 1px `--border`. 문제 수 뱃지의 톤(`state().issues`에서 정함)과 그 바탕·글자, 24·모서리 4·12px·600, 6px 점. 저장 표시의 6px `--success` 점과 12/16 · 500 `--muted-foreground`.
  - J3 알림 띠: 편집 뒤 밖의 변경으로 낸 `external-change` 띠가 주의 뱃지 색, 모서리 8, 닫기 32×32와 16px·선 2px 아이콘.
  - J4 왼쪽 패널(스키마가 있는 사본): 흰 바탕, hover 줄 `--hover`, 고른 줄 선택 바탕, 고른 트리 줄 600과 선택 바탕, 트리 수 `tabular-nums`, 스키마 선택 40·모서리 8.
  - J5 탭(탭 줄과 오른쪽 패널): 고른 탭 하나가 2px `--primary`와 600, 나머지 500과 투명한 2px, 탭 닫기 아이콘 16×16.
  - J6 상자: 흰 바탕, 머리 12px · 600, PK 이름 12px · 600, 나머지 이름 400, 타입 11px 고정폭 목록, 키 10px · 600.
  - J7 범례·확대 버튼·미니맵: 모서리 12·8·8·12, 카드 그림자(1px `--border` 고리와 `rgba(16, 24, 40, 0.04) 0 1px 2px`), 흰 바탕.
  - J8 지원 안 됨 화면: 카드 하나(16·24·흰 바탕)와 28/36 · 700 제목.
  - J9 빌드가 낸 매니페스트: `background_color #eef0f4`, `theme_color #1447e6`, `id` 없음, `theme-color` 메타.
  - J10 옛 색: 시작 화면, `sales`·`order`·`ord_dtm`, 물리명·검증 탭, 새 엔터티 폼, 토스트, 지우기 대화상자, 지원 안 됨 화면의 일곱에서 모든 요소와 `::before`·`::after`·`::placeholder`·`::marker`의 색 속성 열여덟(테두리 넷, 그림자, 배경 그림, `fill`·`stroke` 등)의 모든 색이 `#3868e9`·`#f6f8fb`·`#1c2433`·`#dde3ec`(지시의 셋과 AC-21의 `#dde3ec`)에서 채널마다 1보다 멀다. 훑기 자신의 시험으로 그림자와 `::before` 바탕에 심은 옛 색 둘을 찾는지 먼저 본다.
- **6.15 성능**(`e2e/perf.spec.ts`, `e2e/perf/inputs.ts`)
  - `ERDMAKER_AC14_RECORD_ONLY`와 기록 전용 분기를 지웠다. AC-14는 언제나 `expect(over).toEqual([])`다(계획 2.26의 기록과 183행의 명령은 그때의 기록이라 그대로 두었다).
  - 새 시험 "R9·R10 끌기와 연속 편집 (기록)": 363 테이블 전체 탭, 새 컨텍스트 3회. 감시가 잡힌 뒤 가운데 상자를 배율 1로 드러내고(`toView('zoom1')`), `grabBox`(머리 가운데에서 누름) → 추적 시작 → `dragMoves`(이동과 같은 길 250번, 버튼은 누른 채) → 추적 끝 → 놓기. 끌기의 바쁨/프레임·BeginMainFrame p95·프레임 수를 낸다. 상자가 움직였고 `data-dragging`인지 확인하고(헛잰 측정 방지), 놓은 뒤 기록 끝이 `layout.placeNodes` 성공이며 그 쓰기의 다시 읽기를 기다린다. 이어 `measureBurst`: 같은 엔터티의 속성 정의를 600 ms 간격으로 8번(모으기 300 ms보다 길어 다시 읽기가 시작되고 다음 쓰기가 버린다) 바꾸며 첫 편집부터 마지막 편집의 300 ms 뒤까지의 50 ms 넘는 긴 작업 수·가장 긴 것·적용된 다시 읽기 수, 그 뒤 적용되는 다시 읽기가 끝날 때까지의 같은 값을 낸다. 끝에 띠 없음, `save: saved`, `pending: false`, `canUndo: true`를 단언한다. 끌기의 15 ms는 참고값이라 로그에만 "within/over"로 적고 관문으로 두지 않았다(계획 4장 단계 6의 R9·R10 줄 "따로 기록한다").
- **계획에서 벗어난 점**
  - 도우미를 더했다: `support/files.ts`의 `asHex`·`opfsHex`(바이트 비교), `support/replay.ts`(`replay`·`pageAnswers`). 부록 G.2의 "명령 기록을 Node에서 코어로 다시 실행해 메모리 폴더의 `{ 경로: 글 }`을 내기"가 이것이다.
  - 6.10의 드러내기 시험은 `party` 탭에서 시작한다. `sales`에서는 `product_tag`가 바깥 상자로 있어 드러내기가 `sales`에서 그 바깥 상자를 고르고 탭·이름 설정을 바꾸지 않는다(F09 그대로).
  - 6.12의 "되풀이 단언"은 한도 **전체** 동안 표본을 본다. 처음에는 "`reloads`가 오를 때까지"로 썼으나 감시 경로에서는 자기 쓰기의 다시 읽기가 `whenIdle()`(쓰기를 기다림) 전에 이미 끝나 있어 기준값을 잘못 잡았다(시험의 잘못. 제품 결함이 아니다). 기준을 편집 전 `reloads`로 바꾸고, 뒤늦은 감시 기록도 한도 안이면 보도록 한도 끝까지 표본을 본다.
  - 6.14는 지시의 옛 세 색에 AC-21의 `#dde3ec`을 더해 넷을 본다. `#1c2433`은 스펙 AC-21에 없고 지시에 있어 둘을 합쳤다.
  - 6.15의 끌기 측정은 추적을 놓기 전에 끝낸다(놓기의 `layout.placeNodes`와 쓰기는 구간 밖). 놓기의 비용은 AC-14처럼 따로 재지 않았다.
  - 시험을 만드는 동안의 반복 실행은 `vite preview`를 손으로 띄우고 `webServer` 없는 임시 설정(`packages/web/pw-scratch.config.ts`, 끝나고 지웠다)으로 돌렸다. `pnpm test:e2e`의 첫 연결이 매번 약 127초를 기다려서다(CLAUDE.md의 WSL 지연). 관문은 원래 명령으로 돌렸다.
- **제품에서 발견한 것**: 고친 웹 원본이 없다(결함 없음). 적어 둘 것 둘.
  1. **끈 상자는 포인터의 첫 이동만큼 덜 간다.** React Flow(`@xyflow/system` 1.0.1의 `XYDrag`)는 `nodeDragThreshold`(앱은 4px. `Canvas.tsx`의 `NODE_DRAG_THRESHOLD`)를 넘은 그 이동에서 끌기를 시작하고 그 자리를 기준으로 상자를 옮긴다(`startDrag`의 `getDragItems(…, pointerPos)`). 그래서 `dragNode`(10단계, 첫 이동 10px)로 80·60px를 끌면 상자는 72·54px/배율만 간다. 사람의 마우스에서는 문턱을 넘는 첫 몇 px(약 4~5px)만큼 상자가 포인터에 뒤진다. 스펙(FR-11 "놓으면 그 자리를 정수로 반올림")을 어기지 않고 명령·파일·`view()`가 서로 같으므로 결함이 아니라 라이브러리의 동작으로 기록하고, `move.spec`은 이 차이를 식(`(BY × 9/10) / zoom`)으로 정확히 단언한다. 바꾸려면 문턱을 0으로 하거나(흔들림 시험 "a press with a few pixels of jitter"가 막는다) 끌기 시작 때 누른 자리로 보정해야 한다. F12(끌기의 몫)나 디자인 리뷰에서 정한다.
  2. **R10의 긴 작업**: 8번의 연속 편집 동안 50 ms 넘는 긴 작업은 0~2개(중앙값 1, 가장 긴 것 53~56 ms)였고, 적용된 다시 읽기는 그 구간에 0, 뒤에 1이며 그 다시 읽기에는 50 ms 넘는 긴 작업이 없었다. 구간의 긴 작업은 AC-14가 보는 `execute` 자신(약 50~55 ms)과 같은 크기라, 버린 다시 읽기가 낸 것이라기보다 편집 자신으로 보인다(구간 안에서 둘을 가르는 표지는 없다).
- **고친 파일**: 새 `packages/web/e2e/{move,display,undo,external,same-result,design}.spec.ts`, `e2e/support/replay.ts`. 고친 `e2e/support/files.ts`(`asHex`·`opfsHex`), `e2e/perf.spec.ts`(기록 전용 분기 지움, R9·R10 시험), `e2e/perf/inputs.ts`(`grabBox`·`dragMoves`·`measureBurst`·`BurstTiming`), 이 계획. 웹 원본(`packages/web/src`)·코어·`packages/mcp`·`format/`은 그대로다. 지운 파일은 내가 만든 임시 설정 하나뿐이고 파괴적 작업은 없다.
- **마지막 부분(6.16~6.21)이 알아야 할 것**
  - 6.19의 CLAUDE.md 수치: `pnpm test:e2e`는 145개(27파일. perf 빼고)이고 약 4.5분이다. 성능 표는 아래 값으로 고친다(첫 3회에서 예산 안, 재측정 없음). R9·R10 시험이 하나 늘어 `pnpm test:e2e:perf`가 약 4분(3 시험)이다.
  - 6.16 E2의 "선이 다시 그려졌다"를 볼 때 위 발견 1(상자가 포인터에 약간 뒤진다)이 눈에 띌 수 있다. 결정 기록(6.21)에 남길지 정한다.
  - `replay`는 `reset` 줄마다 디스크 모델로 편집기를 새로 만든다(`external`·`conflict`·`partial-save`의 재생도 같은 길이다). 지금 시나리오에는 `open` 하나뿐이다.
  - `design.spec` 머리의 대응표가 부록 J의 열한 줄을 모두 덮는다. 결정 기록에 AC-21의 PW 근거로 옮길 수 있다.
- **성능**(`pnpm test:e2e:perf`, 2026-12-20, 이 개발 컴퓨터(WSL2, Linux 6.18), Playwright Chromium 헤드리스, 1920×1080, 363 테이블 합성 모델, 전체 탭, 회마다 새 컨텍스트, 다른 일과 겹치지 않게 혼자)

  AC-13(1회차의 3회에서 예산 안이라 재측정 없음)

  | 잰 것                                            | 1회          | 2회          | 3회          | 중앙값           | 예산     |
  | ------------------------------------------------ | ------------ | ------------ | ------------ | ---------------- | -------- |
  | 첫 화면(`erd:model-loaded` → `erd:canvas-ready`) | 174 ms       | 170 ms       | 168 ms       | **170 ms**       | 2,000 ms |
  | 첫 화면의 힙                                     | 23.6 MB      | 36.6 MB      | 23.6 MB      | **23.6 MB**      | 64 MB    |
  | 100% 이동, 바쁨/프레임 · p95                     | 3.6 · 3.7 ms | 3.9 · 4.7 ms | 3.7 · 4.2 ms | **3.7 · 4.2 ms** | 15 · —   |
  | 100% 확대, 바쁨/프레임 · p95                     | 2.3 · 7.6 ms | 2.0 · 7.4 ms | 1.9 · 7.0 ms | **2.0 · 7.4 ms** | 15 · 50  |
  | 전체 보기 이동, 바쁨/프레임 · p95                | 6.6 · 7.1 ms | 6.0 · 6.4 ms | 6.0 · 6.4 ms | **6.0 · 6.4 ms** | 15 · —   |
  | 전체 보기 확대, 바쁨/프레임 · p95                | 2.4 · 7.0 ms | 2.2 · 7.1 ms | 2.3 · 7.2 ms | **2.3 · 7.1 ms** | 15 · 50  |

  그려진 것은 100%에서 상자 10·선 191, 전체 보기에서 363·478(F09 관문과 같다).

  AC-14(`__erd.execute`의 `attribute.update` `definition`, 호출부터 두 프레임 뒤까지)

  | 회     | 지연        | 50 ms 넘는 긴 작업 |
  | ------ | ----------- | ------------------ |
  | 1      | 70.9 ms     | 1                  |
  | 2      | 73.3 ms     | 1                  |
  | 3      | 65.7 ms     | 1                  |
  | 중앙값 | **70.9 ms** | **1**              |
  | 예산   | 250 ms      | 1 이하             |

  편집기 준비(Node, 관문 아님): `listReservedFiles` 0.9 ms(예약 경로 843개), `createEditor` 36.2 ms.

  R9·R10(기록. 끌기의 15 ms는 참고값)

  | 회     | 끌기 바쁨/프레임 · p95 · 프레임 | 연속 편집 구간의 긴 작업 · 가장 긴 것 · 적용된 다시 읽기 | 그 뒤의 긴 작업 · 다시 읽기 |
  | ------ | ------------------------------- | -------------------------------------------------------- | --------------------------- |
  | 1      | 4.8 · 2.5 ms · 250              | 1 · 54 ms · 0                                            | 0 · 1                       |
  | 2      | 4.7 · 2.8 ms · 253              | 2 · 55 ms · 0                                            | 0 · 1                       |
  | 3      | 4.8 · 2.6 ms · 253              | 0 · — · 0                                                | 0 · 1                       |
  | 중앙값 | **4.8 · 2.6 ms · 253**(참고 15) | **1 · 54 ms · 0**                                        | **0 · 1**                   |

  끌기 중 그려진 노드는 10개(배율 1). 단독으로 먼저 돌린 한 번(같은 날)도 끌기 4.6 ms, 구간 긴 작업 1이었다.
- **관문**(모두 통과. 마지막 코드로 돌린 값)

  | 명령                                                      | 결과                                                         | 시간                     |
  | --------------------------------------------------------- | ------------------------------------------------------------ | ------------------------ |
  | `pnpm build`                                              | 통과. JS 1,000.64 kB(gzip 315.66 kB), CSS 41.17 kB(그대로)   | 6 s                      |
  | `pnpm test --project unit --project web-dom packages/web` | 58파일, 1,354 통과(그대로. 웹 원본을 고치지 않았다)          | 16 s                     |
  | `pnpm lint`                                               | ESLint·prettier·타입 검사 통과                               | 31 s                     |
  | `pnpm test:e2e`                                           | 145 통과(27파일 중 perf 빼고, 120에서 +25)                   | 4.5 분(실시간 4분 29초)  |
  | `pnpm test:e2e:perf`(혼자)                                | 3 통과(AC-13, AC-14, R9·R10). 위 표                          | 4.2 분(실시간 4분 12초)  |

  새 시험의 안정성(`--repeat-each=3`, 미리보기를 띄운 임시 설정, 작업자 기본값): `move` 6, `display` 9(`move`와 함께 15), `undo` 9, `external` 15, `same-result` 6, `design` 30 모두 통과. `git diff --stat main -- format/ packages/core/src/generated/ packages/mcp/src`와 같은 경로의 미추적 파일 목록은 비어 있다. 4310·4311은 비어 있다.

### 단계 6 (후반 앞 6.16~6.18) (2026-12-20 05:40)

- **작업**: 6.16·6.18 완료, 6.17은 자동으로 할 수 있는 부분만 하고 사람 확인을 남겼다(체크하지 않았다. 까닭은 아래 "6.17"). 6.19~6.21(문서)은 다음 부분의 몫이다. 고친 웹 원본·시험이 없고(제품 결함을 찾지 못했다), 이 기록과 체크 상자만 바꿨다. 스크린숏과 사람 확인 목록은 저장소 밖 임시 폴더에 두었다(커밋하지 않는다).
- **브라우저와 OS**: `agent-browser` 0.33.2가 띄운 **Chrome for Testing 158.0.8127.88**(헤드리스, `--headless=new`, 세션마다 새 임시 프로필, UA `HeadlessChrome/158.0.0.0`, 브랜드 `Chromium 158`). 정식판 Chrome이 아니다. OS는 WSL2 `Linux 6.18.58.1-microsoft-standard-WSL2 x86_64`. 창 1440×900.
- **6.16 부록 G.1**(개발 서버 `pnpm --filter @erdmaker/web dev --port 4310`, 한 세션에서 E1→E6 차례로)

  | #  | 한 일 | 본 것 | 기대와 | 스크린숏 |
  | -- | ----- | ----- | ------ | -------- |
  | E1 | `open-example` → `tree-area-sales` → `add-entity` → `배송`/`DELIVERY`(ID 칸 제안 `delivery`) → 만들기 → 초점이 `attr-add` → `배송번호`·`배송일시`·`수령인` Enter | 기록 끝 넷: `batch`(`entity.create { id: delivery, name: 배송, physical: { name: DELIVERY }, subjectArea: sales }` + `layout.placeNodes { subjectArea: sales, nodes: { delivery: { x: 262, y: 384 } } }`, `ids: [delivery, null]`), `attribute.create` 셋(`id` `baesongbeonho`·`baesongilsi`·`suryeongin`), 모두 `ok`. `sync-status`가 `saved`("파일에 저장됨"), `edit`가 `{ granted, saved, pending: false, canUndo: true }`. 상자 머리의 가운데(660, 501)가 캔버스 영역의 가운데(659.5, 500)다 | 같음 | `e1-delivery.png`, `e1-node.png` |
  | E2 | `node-customer`의 머리를 눌러 오른쪽으로 120px(12px씩 10번) 끌어 놓음 | 끄는 동안 `data-dragging="true"`이고 관계선은 그대로(결정 22). 놓은 뒤 기록 끝이 `layout.placeNodes { subjectArea: sales, nodes: { customer: { x: 148, y: 40 } } }` 하나, `view()`의 `customer`가 (148, 40). 선 셋이 다시 그려졌다: `customer_has_address` 시작 (105,169)→(213,169), `customer_places_order` (236,105)→(344,105), 서브타입 기호 줄 (171,169)→(279,169) | 같음. 상자는 120이 아니라 108 갔다(6.15 발견 1의 문턱 차이 그대로: 120 × 9/10) | `e2-dragging.png`, `e2-after-drag.png` |
  | E3 | 목록에서 `order` → `ord_dtm` 이름 칸 → `주문시각` Enter → `Ctrl+Z` → `Ctrl+Shift+Z` | 칸(닫힌 버튼)의 글이 `주문시각` → `주문일시` → `주문시각`, 초점은 내내 그 칸. 기록 `attribute.update { set: { name: 주문시각 } }`, `undo`, `redo`(모두 `origin: ui`, `ok`). 이주된 `cust_no`의 이름·타입·NOT NULL·PK가 모두 `aria-disabled="true"`와 `title` "관계에서 이주된 속성이라 여기서 고치지 못합니다"이고 눌러도 칸이 열리지 않고 기록이 그대로 | 같음 | `e3-1-renamed.png`, `e3-2-undo.png`, `e3-3-redo.png`, `e3-4-migrated.png` |
  | E4 | 페이지에서 OPFS `example-shop/entities/tag.yaml`의 `name: 태그`를 `name: 꼬리표`로 `createWritable`로 고쳐 씀(실행 취소할 것이 있는 상태) | 쓴 뒤 **433 ms**에 `notice-external-change`("폴더의 파일이 밖에서 바뀌어 다시 읽었습니다. 실행 취소 기록을 비웠습니다."), `canUndo` 거짓, `undo` 꺼짐, `revision` 8→9, 기록 끝 `{ kind: reset, reason: external }`, 목록 줄 `꼬리표 TAG`, `sync-status`가 `same`(밖의 변경으로 편집기를 새로 만들어 `saved`가 풀린다. 부록 E.1) | 같음 | `e4-external.png` |
  | E5 | 띠 닫기 → `catalog` 탭 → 화면 맞춤 → `node-tag` 누름 → `Delete` → "모델에서 지우기" | 대화상자: 제목 "꼬리표 지우기"(E4의 이름), "이 주제영역에서만 빼거나 모델에서 지울 수 있습니다.", "모델에서 지우면 관계 2개, 주제영역 1곳의 자리와 자식 엔터티의 이주된 속성도 없어집니다.", 버튼 셋. 지운 뒤 기록 `entity.delete { id: tag }`, `node-tag` 없음, `issues`가 0·0, `issues()`에 오류 없음. OPFS에서 `entities/tag.yaml`, `relationships/product_has_tag.yaml`·`product_tag_tag.yaml`이 없다 | 같음 | `e5-1-dialog.png`, `e5-2-deleted.png` |
  | E6 | 1440×900에서 시작 화면, 상단 바·트리·목록·탭·캔버스, 오른쪽 엔터티 폼과 속성 표, 새 엔터티 폼(`고객` → 제안 `gogaek`), 지우기 대화상자, 거부 토스트(`order` 범위 `논리`), 알림 띠(E4), 검증 탭 | 상단 바 56, 왼쪽 300, 오른쪽 421(구분선 1 포함), `add-entity` 32, 실행 취소 32×32, 탭 줄 44, 상자 모서리 8과 고른 상자의 3px 고리(`--primary` 16%), 토스트 `role="status"`·`--foreground` 바탕·닫기 버튼, 위험 버튼 빨강, 주의 띠 색. 대화상자·충돌·저장하지 않은 편집 대화상자 가운데 충돌과 `dialog-unsaved`는 개발 서버에서 낼 길이 없어 찍지 않았다(구성요소 시험과 `design.spec` J10이 본다) | 대체로 같음. 아래 "E6에서 본 것" | `e6-01-start.png`, `e6-02-main-entity-form.png`, `e6-03-attr-table.png`, `e6-04-new-entity-form.png`, `e6-05-toast.png`, `e6-06-issues-tab.png` |

  이어서 그 OPFS 폴더(E1~E5 뒤)를 꺼내 `node packages/cli/dist/bin.js validate`가 종료 0(`OK: 10 entities, 9 relationships, …, 2 layouts, …`)이고, 저장소 예제와의 `diff -rq`가 `delivery.yaml` 더함, `tag.yaml`·관계 둘 없음, `order.yaml`·`product_tag.yaml`·`layouts/{catalog,sales}.json`·`subject-areas/{catalog,sales}.yaml` 바뀜뿐이다(만든 것·옮긴 것·지운 것의 몫 그대로). 끝나고 개발 서버를 내렸고 4310이 비었다.

  **E6에서 본 것**(결함으로 보지 않았다. 6.21이나 디자인 리뷰가 정한다)
  1. 새 엔터티 `배송`의 상자가 화면 가운데에 놓여 `sales`의 관계선 둘 위에 겹친다(새 상자가 선을 피하는 것은 F12. 단계 4 리뷰 1회차의 "남긴 것").
  2. 코어 문구가 긴 거부 토스트는 두 줄로 접혀 높이가 56보다 크다(Design System의 토스트 높이 56. `max-width: 640px`라 접힌다).
  3. 이 컴퓨터의 헤드리스 Chrome은 12px의 한글 `배` 글리프를 주황·파랑으로 칠해 찍는다(`배송번호`의 `배송`, `배송주소번호`의 `배`). 계산된 색은 `rgb(12, 10, 9)`(`--foreground`)이고 앱 밖의 시험 글(`NanumGothic`·`sans-serif`·`DejaVu Sans`)에서도 같아 앱이 아니라 글꼴 그리기의 문제다.
  4. 지운 뒤 화면 맞춤을 다시 하지 않으므로 `catalog`가 배율 0.37 그대로 왼쪽에 작게 남는다(지우기 전 맞춤이 `tag`(1060)와 바깥 상자까지 담았다. F09의 "뷰포트는 남는다" 그대로).
- **6.17 부록 H**(빌드한 미리보기 `pnpm --filter web preview`, 4311, 위 Chrome for Testing)
  - **왜 체크하지 않았나**: 부록 H는 "사람이 한 번 확인할 것"이고 정식판 Chrome의 폴더 선택 창·쓰기 권한 확인 창·창에 끌어놓기·브라우저를 껐다 켠 뒤 다시 열기가 핵심인데, 이것들은 자동화로 누를 수 없다(CLAUDE.md "Test Environment"). 해 본 척하지 않고 아래 "사람 확인 필요"로 남겼다.
  - **자동으로 한 것**: 예제를 연 뒤 페이지에서 OPFS의 `example-shop`을 `h-copy`로 복사하고, `window.showDirectoryPicker`를 그 폴더를 주는 함수로, `FileSystemHandle.prototype.queryPermission`(`readwrite`)을 정한 값(`prompt`·`granted`·`denied`)을 주는 함수로, `requestPermission`을 부른 때의 `window.event.type`과 `navigator.userActivation.isActive`를 적고 정한 답(허용이면 실제 `requestPermission`도 부름, 거부는 `denied`, 또는 `NotAllowedError` 거부)을 주는 함수로 바꿨다. 그다음 "다른 폴더 열기"를 실제 클릭으로 눌러 앱이 `h-copy`를 **선택한 폴더**(`folder.kind: picked`, OPFS 지름길이 아님)로 열게 했다. 클릭·키·끌기는 모두 CDP의 실제 입력(신뢰된 이벤트)이다.

    | 확인 | 본 것 | 판정 |
    | ---- | ----- | ---- |
    | 스펙 7장 2: OPFS 권한 | OPFS 루트와 그 아래 폴더의 `queryPermission({ mode: 'readwrite' })`·`read`가 모두 `granted`. 사용자 동작 없이 부른 `requestPermission({ mode: 'readwrite' })`도 `granted` | FR-05의 "OPFS는 언제나 `granted`로 친다"와 맞다 |
    | 스펙 7장 3: `Enter` | 칸 커밋의 `requestPermission`이 `event: keydown`, `isActive: true`에서 불렸다. 허용이면 `attribute.update` 한 줄, `edit`가 `{ granted, saved }`, 파일에 새 이름, 띠가 내려감 | 활성화 안에서 청한다 |
    | 스펙 7장 3: 칸을 떠남(다른 곳 `mousedown`) | 표 머리를 눌러 칸을 떠나면 `event: focusout`, `isActive: true`. 허용이면 명령 하나와 파일 저장 | 활성화 안에서 청한다 |
    | 스펙 7장 3: 끌어 놓기 | `고객` 상자를 끌어 놓으면 `event: mouseup`(React Flow의 끌기는 마우스 이벤트), `isActive: true`. 허용이면 `layout.placeNodes` 한 줄과 저장 | 활성화 안에서 청한다 |
    | H1 거부(분석 5.1, AC-18) | `prompt`에서 `주문시각` Enter → 거부: 칸이 열린 채(`data-editing="true"`, 값 `주문시각`, 초점 유지), `notice-permission`("이 폴더에 쓸 권한이 없어 편집하지 못했습니다." + "폴더 열기"), 기록·파일 그대로, 권한은 `prompt`로 남음(`denied`로 굳지 않음). `Escape`면 칸이 닫히고 `주문일시` | 같음 |
    | H1 `NotAllowedError` | 칸을 떠나는 커밋에서 `NotAllowedError`: 같은 결과(입력 보존, 같은 띠가 하나만, 권한 `prompt`) | 같음 |
    | AC-23 `denied` | `denied`로 다시 열면 `add-entity`가 `aria-disabled="true"`, 칸이 `aria-disabled="true"`, `notice-permission`과 "폴더 열기", `__erd.execute`가 `{ ok: false, code: not-editable, message: 'the model cannot be edited now' }` | 같음 |
    | H5 일부 | 위 편집(이름 둘, 끌기 하나) 뒤 `h-copy`를 꺼내 저장소 예제와 `diff -r`: `entities/order.yaml`의 `name` 한 줄과 `layouts/sales.json`의 `customer` 한 줄뿐, CLI `validate` 종료 0 | 같음 |
    | 토스트의 접근성(단계 4 리뷰 1회차가 6.17로 넘김) | 토스트가 `role="status"`이고 접근성 트리에 `status` 안의 글과 "닫기" 버튼으로 나온다. 화면 읽기 프로그램이 실제로 읽는지는 사람 확인 | 자동 부분만 |

    거부 흐름은 단계 2·3의 가짜 핸들 단위 시험(부록 I.2 W11b, `edit-session.test.ts`)이 이미 닫았고, 위는 그것을 실제 Chrome의 이벤트로 다시 본 것이다. 끝에 서비스 워커 등록 1개를 풀고 캐시 `erdmaker-c63f1b1d6eab2e0e`, IndexedDB `erdmaker`, OPFS의 `h-copy`·`example-shop`, `localStorage`를 지운 뒤(풀고 나서 등록 0, 캐시 0) 브라우저를 닫고 미리보기를 내렸다. 4311이 비었다.
  - **사람 확인 필요**(자동화로 누를 수 없다. 단계와 기대는 아래 H1~H6 표). 준비: `pnpm build`, 예제를 Git 저장소인 임시 폴더(Windows Chrome이면 `C:\erd-h\shop`, WSL에서 `/mnt/c/erd-h/shop`)에 복사해 `git init`·첫 커밋, `pnpm --filter web preview`, **정식판 Chrome**으로 `http://localhost:4311`, `chrome://version`의 버전·OS를 적는다. 항목마다 `git status --short`·`git diff`로 보고 되돌린다.

    | #  | 단계 | 기대 |
    | -- | ---- | ---- |
    | H1 | 1) "폴더 열기"로 사본을 고른다(읽기 허용). 2) `주문` → `주문일시` 이름 칸을 `주문시각`으로, Enter. 3) 쓰기 권한 확인 창에서 거부. 4) Escape. 5) 다시 고치고 Enter → 허용. 6) 되돌리고 새로 열어 `prompt`인 상태에서 고친 뒤 Enter 대신 표 머리를 눌러 칸을 떠난다 | 2) 확인 창이 뜬다. 3) 칸이 열린 채 입력 보존, 띠 "이 폴더에 쓸 권한이 없어 편집하지 못했습니다.", 바뀐 파일 없음. 4) `주문일시`로 돌아옴. 5) "파일에 저장됨", `git diff`가 `shop/entities/order.yaml`의 `name` 한 줄. 6) 칸을 떠날 때도 확인 창이 뜬다 |
    | H2 | 1) 사본 폴더를 탐색기에서 창으로 끌어놓는다. 2) `주문` 탭에서 `고객` 상자를 끌어 놓는다. 3) 끄는 느낌을 본다 | 2) 놓을 때 쓰기 권한 확인 창이 뜨고 허용하면 `git status`가 `shop/layouts/sales.json` 하나(`customer` 한 줄). 뜨지 않거나 허용해도 저장되지 않으면 그 모습을 적는다(스펙 7장 1의 답, FR-05 `drop-readonly` 갈래의 근거. 지금은 `drop-readonly`를 내는 곳이 없다). 3) 처음 4px쯤은 상자가 움직이지 않고 그 뒤 포인터보다 몇 px 뒤에서 따라온다(6.15 발견 1), 끄는 동안 선은 그대로이고 놓으면 다시 그려진다(결정 22). 거슬리는지 적는다 |
    | H3 | 1) H1의 허용 상태에서("방문할 때마다 허용"이 보이면 무엇을 골랐는지 적는다) Chrome을 모두 닫고 다시 켠다. 2) 4311의 시작 화면에서 기억한 폴더 "다시 열기"(읽기 허용). 3) 이름 칸을 고치고 Enter | 쓰기 권한을 또 묻는지, "방문할 때마다 허용"이면 묻지 않고 저장되는지. 저장되면 `git diff`가 그 한 줄 |
    | H4 | 1) 폴더를 열고 `주문일시`를 `주문시각`으로 고친다. 2) 편집기로 `shop/entities/tag.yaml`의 `name: 태그`를 `꼬리표`로 저장. 3) 띠를 닫고 `git checkout -- shop/entities/tag.yaml` | 2) 3초 안에 `external-change` 띠, 목록 `꼬리표`, 실행 취소 꺼짐, `주문시각`은 남음. 3) 3초 안에 `태그`로 돌아오고 띠가 새로 뜨지 않는다(비울 기록이 없다. FR-07) |
    | H5 | 각각 되돌린 뒤: 1) `주문` 탭에서 `배송`/`DELIVERY` 만들기. 2) `고객` 상자 옮기기. 3) `상품` 탭에서 "물리명" | 1) `?? shop/entities/delivery.yaml`, ` M shop/layouts/sales.json`, ` M shop/subject-areas/sales.yaml`. 2) `shop/layouts/sales.json` 하나(`customer` 한 줄). 3) `shop/layouts/catalog.json` 하나, `display`(`names: physical`) 줄 더함 |
    | H6 | (선택) 화면 읽기 프로그램(NVDA 등)을 켜고 `주문`의 범위를 "논리"로 바꾼다 | 토스트 "고치지 못했습니다: …"를 읽는다. 읽지 않으면 적는다 |

    끝나면 미리보기 탭의 개발자 도구에서 서비스 워커 Unregister와 "Clear site data", 미리보기를 끄고 4311이 비었는지, 임시 폴더를 지운다. 결과(Chrome 버전·OS·항목마다 같음/다름)는 결정 기록(6.21)에 들어간다.
- **6.18 최종 관문**(이 순서로 하나씩, 겹치지 않게. 2026-12-20, 이 개발 컴퓨터)

  | 명령 | 결과 | 시간 |
  | ---- | ---- | ---- |
  | `pnpm build` | 통과. 웹 JS 1,000.64 kB(gzip 315.66 kB) **한 덩어리**, CSS 41.17 kB, `example-shop.json` 14.78 kB(전과 같다) | 6.0 s |
  | `pnpm test` | **258파일 통과·1파일 건너뜀(259), 8,028 통과·3 건너뜀(8,031)**. 건너뛴 파일은 비공개 스키마 시험(`ddl-import/private.test.ts`), 건너뛴 시험 수 3은 F09 관문(2026-12-03, 247파일 7,435 통과·3 건너뜀)과 같다 | 157 s(Vitest 159.75 s) |
  | `pnpm lint` | ESLint·prettier·네 패키지 타입 검사 통과 | 31.4 s |
  | `pnpm validate:format` | `OK: 10 entities, 11 relationships, 1 subtype clusters, 3 subject areas, 2 layouts, 5 words, 4 terms, 8 domains` | 0.6 s |
  | `pnpm test:e2e` | **145 통과**(27파일, perf 빼고. 작업자 5). 재시도·불안정 없음. 이번에는 WSL의 첫 연결 대기가 없었다 | 266 s(시험 4.5 분) |
  | `pnpm test:e2e:perf`(혼자) | **3 통과**(AC-13, AC-14, R9·R10). 첫 3회가 예산 안이라 재측정 없음. 시험 자체는 2.1 분 + 44 s + 1.4 분이고, 나머지 약 2분은 시험 전 WSL의 첫 연결 대기(CLAUDE.md의 약 127초)다 | 383 s(6.5 분) |

  성능(마지막 코드, 위 실행. 1920×1080, Playwright Chromium 헤드리스, 363 테이블 합성 모델, 전체 탭, 회마다 새 컨텍스트)

  | 잰 것 | 1회 | 2회 | 3회 | 중앙값 | 예산 |
  | ----- | --- | --- | --- | ------ | ---- |
  | 첫 화면(`erd:model-loaded` → `erd:canvas-ready`) | 170 ms | 172 ms | 170 ms | **170 ms** | 2,000 ms |
  | 첫 화면의 힙 | 23.6 MB | 23.6 MB | 23.6 MB | **23.6 MB** | 64 MB |
  | 100% 이동, 바쁨/프레임 · p95 | 3.9 · 4.1 ms | 3.8 · 4.0 ms | 3.8 · 4.2 ms | **3.8 · 4.1 ms** | 15 · — |
  | 100% 확대, 바쁨/프레임 · p95 | 2.3 · 7.7 ms | 2.0 · 7.4 ms | 1.9 · 7.2 ms | **2.0 · 7.4 ms** | 15 · 50 |
  | 전체 보기 이동, 바쁨/프레임 · p95 | 6.1 · 6.7 ms | 6.2 · 6.8 ms | 6.2 · 6.8 ms | **6.2 · 6.8 ms** | 15 · — |
  | 전체 보기 확대, 바쁨/프레임 · p95 | 2.3 · 7.1 ms | 2.2 · 7.0 ms | 2.3 · 7.0 ms | **2.3 · 7.0 ms** | 15 · 50 |
  | AC-14 `execute`에서 두 프레임 뒤까지 · 50 ms 넘는 긴 작업 | 75.7 ms · 1 | 72.3 ms · 1 | 68.1 ms · 1 | **72.3 ms · 1** | 250 ms · 1 이하 |
  | R9 끌기 바쁨/프레임 · p95 · 프레임(기록) | 4.7 · 2.8 ms · 251 | 4.6 · 2.5 ms · 250 | 4.7 · 2.6 ms · 252 | **4.7 · 2.6 ms · 251** | 참고 15 |
  | R10 연속 편집 구간 긴 작업 · 가장 긴 것 · 적용된 다시 읽기 / 그 뒤 긴 작업 · 다시 읽기(기록) | 2 · 55 ms · 0 / 0 · 1 | 1 · 56 ms · 0 / 0 · 1 | 1 · 57 ms · 0 / 0 · 1 | **1 · 56 ms · 0 / 0 · 1** | — |

  그려진 것은 100%에서 상자 10·선 191, 전체 보기에서 363·478(F09와 같다). 편집기 준비(Node): `listReservedFiles` 1.2 ms(예약 경로 843개), `createEditor` 39 ms. 6.15의 값과 같은 범위다(AC-14 중앙값 70.9 → 72.3 ms).
- **보호 경로**
  - `git diff --stat main -- packages/mcp format`와 `git status --short packages/mcp format`가 비어 있다. 5장의 두 명령(`git diff --stat main -- format/ packages/core/src/generated/ packages/mcp/src`, `git ls-files --others --exclude-standard -- format/ packages/core/src/generated/ packages/mcp/src`)도 비어 있다. `packages/mcp/src`는 테스트까지 바이트 그대로다.
  - `packages/core`의 변경은 단계 1의 것뿐이다: 고친 `src/command/{find,paths,registry,schemas,types,working}.ts`, `src/command/handlers/update.ts`, `src/testing/commands.ts`, 시험 `src/command/{handlers,paths,schemas,undo-roundtrip}.test.ts`(12파일, +495/−63), 새 `src/command/handlers/layout.ts`, `src/command/layout.test.ts`. `phase-editor.test.ts`는 고치지 않았다(계획 3장 "재확인 뒤 필요 시"). `packages/cli`는 `src/core-entry.test.ts` 하나(단계 1).
  - 미추적 파일(`git status --short | grep '^??'`, 54줄): 문서 넷(`docs/analysis/canvas-edit-entity.md`, `docs/plans/canvas-edit-entity.md`, `docs/specs/canvas-edit-entity{,-appendix}.md`), 코어 둘(위), 웹 E2E 열넷(`e2e/{design,display,edit-attr,edit-entity,external,fit,move,same-result,undo}.spec.ts`, `e2e/support/{drag,files,log,replay,validate}.ts`), 웹 원본·시험(`src/fs/permission{,.test}.ts`, `src/state/{disk-record,edit,save}.ts`, `src/state/edit-session.test.ts`, `src/testing/{css,viewport}.ts`, `src/ui/{EditFeedback.test.tsx,Toast.tsx,icons.tsx,shortcuts.ts,shortcuts.test.tsx,styles.test.ts,window-width.ts}`, `src/ui/canvas/{bridge,drag}{,.test}.ts`, `src/ui/dialogs/`, `src/ui/right/{AttrForm,Check,EditableCell,EntityForm,NewEntityForm}.tsx`, `src/ui/right/{drafts,editable}.ts`, `src/view/{edit-commands,new-entity,type-text}{,.test}.ts`), 그리고 `spikes/`. 모두 의도한 새 파일이다. `spikes/`는 F10 전(2026-11-26)부터 있던 사용자의 추적하지 않는 스파이크 폴더라(`docs/plans/ddl-export.md`의 "읽지도 쓰지도 스테이징하지도 않는다") 건드리지 않았다. 임시 설정·로그·스크린숏은 저장소 안에 없다. 무시되는 `packages/web/test-results/`(Playwright의 `.last-run.json` 하나, `.gitignore` 14행)는 이번 실행이 만든 것이라 지웠다.
  - 디자인 참고 파일의 경로·회사 이름: `grep -rIl` 결과가 비어 있다(무시되는 파일까지 없다).
- **F09 제약**
  - 서비스 워커: `packages/web/{vite.config.ts,build/,public/sw.js,package.json}`와 `src/pwa.ts`가 `main`과 같다. 등록은 `src/pwa.ts`의 `import.meta.env.PROD`일 때뿐이고, 빌드한 `dist/sw.js`에 미리 캐시 목록(`./`, JS·CSS 하나씩, `example-shop.json`, 아이콘 둘, 매니페스트)과 버전 `c63f1b1d6eab2e0e`가 들어 있다. 미리보기에서 실제로 캐시 `erdmaker-c63f1b1d6eab2e0e` 하나가 깔렸다.
  - 코드 나누기 없음: `dist/assets`가 JS 하나·CSS 하나이고 JS 안에 `import(`가 없으며 `src`(시험 밖)에도 동적 `import(`가 없다. Vite의 "1000 kB보다 큰 덩어리" 경고는 F09 때부터의 것이다(1,000.64 kB).
  - 매니페스트에 `id`가 없다(`design.spec` J9).
- **계획 3장과의 일치**: 바뀐 경로는 3장 표의 단계 1~5와 같고, 표에 없는 새 파일(`ui/canvas/{bridge,drag}`, `ui/{icons,window-width,styles.test,shortcuts.test}`, `ui/right/{Check,drafts,editable}`, `testing/{css,viewport}`, `ui/right/Resizer.tsx`, `view/panel.ts`, `e2e/fit.spec.ts`, `e2e/support/{files,log,replay}.ts`)은 모두 각 단계의 기록("계획에서 벗어난 점", "고친 파일")에 있다. 3장의 단계 6 가운데 `e2e/support/big.ts`는 고칠 일이 없어 그대로이고, 문서(`CLAUDE.md`·`docs/` 아래)와 `docs/decisions/canvas-edit-entity.md`는 6.19~6.21의 몫이다(`CLAUDE.md`와 `docs/stage1-backlog.md`는 앞 단계가 이미 고친 것이 있다: +67/−32).
- **발견한 결함과 처리**: 제품 결함은 없다. 고친 코드가 없다. 기대와 다르게 보인 것은 위 "E6에서 본 것" 넷과 E2의 문턱 차이(6.15 발견 1, 108/120)이고, 모두 결함이 아닌 알려진 한계·라이브러리 동작·환경으로 적었다.
- **문서 부분(6.19~6.21)이 알아야 할 것**
  - `pnpm test`: 259파일(258 통과·1 건너뜀), 8,031개(8,028 통과·3 건너뜀), 약 2분 40초(157 s). F09 관문(163 s, 247파일 7,435 통과)보다 12파일·593개 늘었고 시간은 비슷하다.
  - `pnpm test:e2e`: 145개(27파일), 약 4.5분(266 s). WSL의 첫 연결 대기가 있으면 약 2분이 더 든다.
  - `pnpm test:e2e:perf`: 3 시험, 시험만 약 4.2분(대기가 있으면 6.5분). 성능 표의 최종값은 위 표(AC-13 첫 화면 170 ms, 힙 23.6 MB, 이동·확대 3.8·4.1 / 2.0·7.4 / 6.2·6.8 / 2.3·7.0 ms. AC-14 72.3 ms·긴 작업 1). 6.15의 표와 같은 범위다.
  - 빌드: JS 1,000.64 kB(gzip 315.66 kB), CSS 41.17 kB.
  - 스펙 7장 2(OPFS `granted`)와 3(`keydown`·`focusout`·`mouseup` 모두 활성화 안)은 자동으로 답했다(위 표). 7장 1(끌어놓은 핸들의 `readwrite`)과 H1~H6의 정식판 Chrome 결과는 사람 확인 뒤 결정 기록에 넣는다. 7장 4·5는 6.15와 이 관문의 성능 표, 6은 `external.spec`(PW), 7은 `design.spec` J1이 답했다.
  - 이 확인에 쓴 브라우저는 Chrome for Testing 158.0.8127.88(헤드리스)이지 정식판이 아니다. 결정 기록에는 둘을 가른다.

### 단계 6 (후반 6.19~6.21) (2026-12-20 08:45)

- **작업**: 6.19~6.21 완료(문서만). 코드와 시험은 고치지 않았다. 6.17은 사람 확인이 남아 체크하지 않은 그대로다. 사용량 한도로 `CLAUDE.md`의 "지금 상태"를 고치던 중 멈췄다가 같은 자리부터 이어서 했다(앞서 고친 첫 문단과 `web` 문단은 다시 쓰지 않았다).
- **고친 문서**
  - `CLAUDE.md`(6.19): "지금 상태"의 첫 줄(F10까지, 사람 확인 H1~H6 남음), `web` 문단(F09·F10, 부르는 코어 이름, 새 모듈), 새 묶음 셋(편집, 저장, 권한과 밖의 변경), 캔버스의 격자 고정, `window.__erd`(`execute`·`undo`·`redo`·`commands()`·`state().edit`, `whenIdle()`이 쓰기도 기다림), 규칙·결정 문서 줄, 코어 명령 37종(배치 2종과 그 동작, 예약 폴더 다섯). "명령" 절의 `pnpm test`(157초, 259파일, 8,028 통과·3 건너뜀, 웹 58파일 1,354개), `pnpm test:e2e`(145개 27파일 266초), `pnpm test:e2e:perf`(시험 셋, 시험만 약 4분 10초)와 성능 표(2026-12-20 중앙값, AC-14와 끌기 줄을 더함, Node의 편집기 준비). Design System의 머리 줄, 상단 바(실행 취소·다시 실행, 동기화 표시의 148px·점·F10 글), 오른쪽 패널(폼과 표), 캔버스("엔터티 추가", 끌기, `Delete`), 알림 띠(F10 종류), 새 "토스트와 대화상자" 줄(위험 버튼 포함), 뱃지 줄(FK+AK면 65→85px), 토스트 줄(접히면 56보다 큼), 속성 줄(키 칸 36px와 긴 물리명), 저장 표시. `pnpm exec prettier --write CLAUDE.md`로 표를 맞췄다.
  - `docs/stage1-backlog.md`(6.19): F10 절에 상태(구현과 자동 검증 끝, H1~H6 남음), 분량(4일 → 5~5.5일, 사용자 승인), 한 것, 잰 것, 수용 기준의 상태, 뒤 기능으로 넘긴 것(F11: 이주된 속성 편집과 엣지, F12: 끄는 동안 선, 키보드 옮기기, 새 상자가 선 피하기, 끌기 문턱의 늦음). 7장 표에 F10 줄(시작 2026-12-17, 병합·실제 일수는 비움).
  - `docs/format-v0.md`(6.20): 배치 줄 아래에 파일 이름(로더는 이름을 보지 않음, 도구는 `layouts/<영역>.json`·`_model.json`), `height`(쓰지 않고 지킴), `display.names: both`(논리명으로 보임). 형식 변경이 아니라고 적었다.
  - `docs/specs/core-commands.md`(6.20): 25행(배치 명령은 F10 스펙 FR-01), FR-06의 "새 배치 파일을 만들지 않는다"(F10의 배치 명령은 만든다, FR-02), `listReservedFiles`의 다섯 폴더와 차례.
  - `docs/specs/core-relationships.md`(6.20): 29행의 배치 엣지 명령을 F11·F12로.
  - `docs/specs/mcp-server.md`(6.20): FR-03 표의 `commands`를 36종(F10의 배치 명령 둘 포함)으로.
  - `docs/specs/web-viewer.md`와 부록(6.20): 결정 17(표시 기억), 결정 25(`window.__erd`), "모델을 읽지 못했습니다"·"폴더에 접근할 수 없습니다"(FR-06·07, AC-22·24), FR-12의 선택 색과 `nodesDraggable`, React Flow 설정의 점 격자 16px, FR-15의 표 열, AC-28의 새로고침, 9장의 `height`·`both`. 부록 C의 `display` 기억(F10부터 쓰지도 읽지도 않음), D의 `sync-status`(했음), F의 F10 더한 것.
  - `docs/specs/canvas-edit-entity.md`(6.21): 머리의 상태, FR-01·FR-02의 거부 문구 앞말(붙지 않음과 까닭), FR-05의 거부 뒤 칸(분석 5.1), FR-06의 `beforeLeave()`(5.4), FR-11의 `gridPlaces()`(5.6), FR-12의 `layoutOf`(5.5), AC-18.
  - `docs/specs/canvas-edit-entity-appendix.md`(6.21): A.3 표 아래 앞말 문단, E.2 머리의 남은 F09 `~다` 글(5.3), H1의 기대, I.2 W11b.
  - 새 `docs/decisions/canvas-edit-entity.md`(6.21): 맨 위에 사람 확인 H1~H6이 끝나지 않았다는 알림. D-00 범위·진행(단계 5의 Codex가 gpt-6.1-sol), D-01 결정 1~25, D-02 분석 5장 여섯, D-03 거부 문구의 앞말, D-04·D-05 스펙·계획 리뷰, D-06 단계마다의 리뷰, D-07 사용자 결정, D-08 스펙 7장, D-09 잰 값과 환경, D-10 G.1, D-11 부록 H(자동 부분과 빈 결과 칸), D-12 남은 한계.
- **계획·코드와 다른 곳**
  - 명령 수: 코드는 37종(`commandSchemas`, `packages/cli/src/core-entry.test.ts`)이고 MCP의 하위 명령은 36종이다. 스펙 2장과 `docs/specs/mcp-server.md`의 18·31·36행, 412행의 "35종"은 F08 때의 사실이라 그대로 두었다.
  - 분석 5.2는 스펙 FR-06에 이미 있어 고치지 않았다. 부록 I.2에 W7의 변형을 따로 더하지 않았다.
  - 5.3은 F09 글 둘만 고친 것이 코드와 같다. 나머지 F09 `~다` 글(부록 E.2와 결정 기록 D-12의 목록)은 코드에 남아 있다(이 부분은 문서만이라 고치지 않았다).
  - 6.16~6.18 기록에 적혀 있던 저장소 밖 임시 폴더의 경로는 단계 6 리뷰 1회차 수정에서 지웠다(공개 저장소). 다른 문서에 옮기지 않았다.
- **비워 둔 곳**: 백로그 7장 F10의 병합 날짜와 실제 일수, 결정 기록 D-11의 H1~H6 결과 칸, 스펙 7장 1의 답(H2 뒤), `drop-readonly`의 갈래(H2 뒤).
- **관문**: `pnpm lint` 통과(ESLint, `prettier --check .`, 네 패키지 타입 검사. 30 s). 빌드는 6.18의 것이고 문서만 바꿨으므로 `pnpm build`·`pnpm test`·E2E는 다시 돌리지 않았다. 6.18의 수(시험 수·시간·성능)가 `CLAUDE.md`, 백로그, 결정 기록에서 서로 같다. 디자인 참고 파일의 경로·회사 이름, 상태 파일·인계 문서 경로를 이번에 고친 문서에 쓰지 않았다(`grep`으로 확인).

### 단계 6 리뷰 1회차 수정 (2026-12-20 09:00)

- **시험을 먼저 썼다**: 밖의 변경을 기다리는 반복을 `e2e/support/poll.ts`의 `sampleWithin(take, { since, limit, done, each, clock })`으로 뽑고(표본을 받는 함수와 시계를 인자로 받는다), 먼저 **옛 순서 그대로**(기한을 부른 때부터, `done`을 한도 검사보다 먼저) 옮긴 뒤 새 시험 `e2e/sample-within.spec.ts`(5, 가짜 표본과 가짜 시계, 페이지 없음)를 돌렸다. 셋이 지적한 까닭대로 실패했다: 한도를 1 ms 넘겨 받은 성공 표본이 돌려짐, `since`에서 3,062 ms 뒤에 받은 첫 성공 표본이 돌려짐(기한이 부른 때부터라), 끝내 성공하지 않는 표본이 한도 뒤 하나를 더 받음(4번, 기대 3번). 한도 안의 성공과 `each`의 두 시험은 옛 순서에서도 통과했다.
- **A. 밖의 변경의 기한**(`e2e/support/poll.ts`, `e2e/external.spec.ts`): `sampleWithin`이 표본을 받은 **직후** 시각에서 `since`를 빼고, `each`를 단언한 뒤 그 값이 `limit`을 넘으면 `done`이든 아니든 실패시키고(`Not seen within <limit> ms (sample at <n> ms)`), 그다음에야 `done`을 본다. 시계는 단조 시계(`performance.now()`, `systemClock`)다. `external.spec`의 `sampleUntil`을 `changeOutside(page, path, text, done, each)`로 바꿔, 한도를 읽은 뒤 `since`를 찍고 **바로 그다음** OPFS에 쓴다. 기한이 외부 쓰기 직전부터다. 세 호출(편집 뒤 `tag.yaml`, 편집 없이 `tag.yaml`, 주석 한 줄)이 모두 이 길이다. `sampleThroughLimit`(한도 끝까지 되풀이 단언)은 그대로다.
  - **새 시험의 자리**: Vitest의 `unit` 프로젝트는 `packages/*/src/**/*.test.ts`만 보고(`packages/web/src`는 이번에 고치지 않는다), Playwright의 `testDir`(`e2e`)는 기본 `testMatch`라 `e2e` 아래의 `*.test.ts`도 모은다. 그래서 설정을 고치지 않고 Playwright 시험 `e2e/sample-within.spec.ts`로 두었다. `pnpm test`에는 들지 않고 `pnpm test:e2e`의 `e2e` 프로젝트에 든다(브라우저를 띄우지 않아 5개가 합쳐 약 20 ms). `perf` 프로젝트의 `testMatch`(`perf\.spec\.ts`)에는 맞지 않는다.
  - **같은 결함을 찾은 결과**: `packages/web/e2e`(성능 측정 `e2e/perf/` 빼고)에서 `Date.now`·`performance.now`·`setTimeout`·`for (;;)`·`while (`로 한도를 재는 반복은 이 파일의 둘(`sampleUntil`, `sampleThroughLimit`)뿐이었다. 다른 기다림은 Playwright의 `expect.poll`(`poll.ts`의 `expectWithinLimit`·`watchHeld`, `watch.spec`의 `expectSeen`)이고, Playwright 1.65.2의 `pollAgainstDeadline`은 콜백을 기한과 경주시켜(`raceAgainstDeadline`) 기한 뒤에 돌아온 값을 시간 초과로 버리므로 순서 오류가 없다. `expectWithinLimit`은 기한이 부른 때부터라 쓰기 뒤 `changeLimit`의 `evaluate` 하나(몇 ms)만큼 느슨하지만 F09의 도우미이고 F09 시험(`watch.spec`, `broken.spec`의 F09 줄)만 부르므로 이번에 고치지 않았다.
  - 고친 뒤 `sample-within.spec` 5 통과, `external.spec`을 `--repeat-each=3`으로 단독으로 15 통과(35 s).
- **B. 로컬 절대 경로**: 이 계획의 단계 6 기록에서 저장소 밖 임시 폴더의 경로 둘(스크린숏 폴더, 사람 확인 목록 파일)을 지웠다. 스크린숏은 "저장소 밖 임시 폴더에 두었다(커밋하지 않는다)", 사람 확인 목록은 "아래 H1~H6 표"만 가리킨다. 후반 6.19~6.21 기록의 "고치지 않았다" 문장을 지운 사실로 바꿨다. F10의 추적 문서(이 계획, 스펙과 부록, 분석, 결정 기록, `CLAUDE.md`, 백로그, 6.20이 고친 F09·F03·F04·F08 스펙과 형식 문서)에서 임시 폴더·스크래치 폴더·홈 폴더의 경로를 `grep`으로 찾으니 남은 것이 없다. 단계 5 이하의 기록에는 이런 경로가 없었다. 옛 `docs/plans/ddl-export.md`의 스크래치 폴더 경로는 이번 범위가 아니라 그대로다.
- **C. H6**: 스펙 부록 H 표에 H6 줄(선택. 화면 읽기 프로그램을 켜고 `주문`의 범위를 "논리"로 바꾸면 거부 토스트(`role="status"`, 결정 24) "고치지 못했습니다: …"를 읽는다. 읽지 않으면 결정 기록에 적는다)을 더하고, 머리에 결정 24와 "H6은 선택이다"를 더했다. 스펙 5행과 결정 기록 5행의 "부록 H의 H1~H6"이 이제 맞는다. 4장 6.17의 "부록 H1~H5"를 "H1~H6(H6은 선택)"으로 고쳤다. 다른 곳(스펙 7장·`CLAUDE.md`·백로그·결정 기록 D-11)은 이미 H1~H6이거나 "부록 H"다.
- **D.** 결정 기록 D-11의 "H5의 일부"를 사실대로: 꺼낸 OPFS 사본을 저장소 예제와 `diff -r`로 견줬고 그 사본은 Git 저장소가 아니며, 사람이 할 H5의 `git status`·`git diff`는 아래 표에 남았다.
- **E.** 스펙 부록 E.2 아래 문단의 첫 문장을 "F10이 더한 화면의 글은 모두 … '~습니다' 꼴이다"로 좁혔다.
- **F.** 백로그 F10의 "뒤 기능으로 넘긴 것"에 F09의 `~다` 글 아홉(알림 띠 둘, 빈 탭, 속성 탭, 모델 없음, 그리기 오류, 시작 화면 셋. 부록 E.2와 D-12의 목록)을 `~습니다` 꼴로 맞추는 일(F11 이후)을 더했다. 코드는 고치지 않았다.
- **수를 맞춘 곳**: E2E가 150개(28파일)가 되어 `CLAUDE.md`의 `pnpm test:e2e` 줄(150개 28파일, 265초)과 결정 기록 D-09의 최종 관문 줄 끝(이 수정으로 150 통과)을 고쳤다.
- **고친 파일**: 새 `packages/web/e2e/sample-within.spec.ts`, 고친 `packages/web/e2e/support/poll.ts`(`SampleClock`·`systemClock`·`SampleWithin`·`sampleWithin`을 더함. 있던 함수는 그대로), `packages/web/e2e/external.spec.ts`(`sampleUntil` → `changeOutside`), 문서 `docs/specs/canvas-edit-entity-appendix.md`(H6, E.2 문단), `docs/decisions/canvas-edit-entity.md`(D-09, D-11), `docs/stage1-backlog.md`, `CLAUDE.md`, 이 계획. `packages/web/src`·`packages/core`·`packages/mcp`·`format/`·설정 파일은 그대로다. `waitForTimeout`을 더하지 않았다. 실행이 만든 무시되는 `packages/web/test-results/`는 지웠다.
- **관문**(모두 통과. 마지막 코드로 돌린 값)

  | 명령                                                      | 결과                                                         | 시간                    |
  | --------------------------------------------------------- | ------------------------------------------------------------ | ----------------------- |
  | `pnpm build`                                              | 통과. JS 1,000.64 kB(gzip 315.66 kB), CSS 41.17 kB(그대로)   | 6 s                     |
  | `pnpm test --project unit --project web-dom packages/web` | 58파일, 1,354 통과(그대로. 새 시험은 Playwright 쪽이다)      | 15 s                    |
  | `pnpm lint`                                               | ESLint·prettier·네 패키지 타입 검사 통과                     | 32 s                    |
  | `pnpm validate:format`                                    | `OK: 10 entities, 11 relationships, …`                       | 1 s                     |
  | `pnpm test:e2e`                                           | 150 통과(28파일 중 perf 빼고, 145에서 +5)                    | 4.6 분(실시간 4분 25초) |

  4310·4311은 비어 있다.

### 단계 7 정리 (2026-12-20 09:22)

동작을 바꾸지 않는 읽기 쉬운 정리만 했다. 공개 이름(코어의 export, `window.__erd`), `data-testid`, 화면의 글, CSS 값, 스키마, 의존성은 그대로다.

- **죽은 코드**: `view/panel.ts`의 `areasHolding`(F10이 엔터티 머리를 폼으로 바꾸며 마지막 호출이 사라졌고 시험도 없다)과 그 `areasInTreeOrder` 가져오기, `state/controller.ts`의 `defaultFetchExample`(F09부터 쓰는 곳이 없다)을 지웠다.
- **중복 합치기**: `view/new-entity.ts`가 따로 두던 `Point`를 `view/routes.ts`의 것으로 바꿨다. `state/save.ts`의 `MANIFEST_LISTS`와 `state/disk-record.ts`의 `modelFiles`가 각각 적던 모델의 여섯 목록을 `disk-record.ts`의 `ITEM_LISTS` 하나로 모았다(순서 그대로). `state/store.ts`의 "편집할 수 없음" 문구를 `state/edit.ts`의 `NOT_EDITABLE_MESSAGE`로 바꿨다(`store.ts` → `edit.ts`의 값 가져오기만 생기고 `edit.ts`는 `store.ts`를 타입으로만 가져와 순환이 없다). `ui/right/AttrTable.tsx`의 `isMigrated`를 내보내 `AttrForm.tsx`가 같은 식을 다시 쓰지 않게 했다. `ui/TopBar.tsx`의 `TurnIcon`을 `ui/icons.tsx`로 옮겨 공통 `Icon`(선택 `transform` 하나를 더함. 그린 SVG의 속성과 순서는 같다)을 쓰게 했다. E2E의 `edit-attr.spec`·`edit-entity.spec`에 똑같이 있던 `entityIn`을 `e2e/support/files.ts`로 옮겼다.
- **읽기 쉽게**: `state/edit.ts`의 파일 끝 타입 별칭 `AppStoreNotices`를 `Notice[]`로 바꿨다. `state/reveal.ts`가 같은 `tabDisplay`를 두 번 부르던 것을 한 번으로. `state/controller.ts`의 `saveDisplay`가 `layout.update`를 두 벌 적던 것을 `placeNodesCommand`처럼 조건부 펼침 하나로(키 순서 같음). `ui/dialogs/Modal.tsx`에서 `Modal`의 설명 주석이 `interface Open` 위에 있던 것을 `Modal` 위로 옮기고 Tab 순환의 겹친 삼항을 `if`/`else`로. `ui/right/RightPanel.tsx`의 겹친 삼항을 `formOpen` 하나로 풀고 가져오기 순서를 맞췄다. 코어 `command/handlers/layout.ts`의 `sameDisplay` 주석 줄바꿈을 고쳤다.
- **일부러 건드리지 않은 것**: 파일 안에서만 쓰는 export 가운데 내보낸 함수의 인자·결과 타입(`EditingDeps`, `SaveLineDeps`, `SaveEvents`, `EditableCellProps`, `NewEntity`, `TypeEdit`, `DeleteChoice` 등)과 이웃과 짝인 상수(`LEFT_PANEL_WIDTH`·`CANVAS_MIN_WIDTH`는 `RIGHT_PANEL_MAX`와, `REASON_LENGTH`, `NO_EDIT`), 시험하기 좋은 순수 함수(`conflictCandidates`, `schemaOptions`)는 export를 남겼다. 코어 `layout.ts`의 지역 `isRecord`는 코어의 다른 모듈(`working.ts`, `sync/*`)과 같은 관례라 두었다. `view/boxes.ts`·`view/panel.ts`의 `migratedFrom?.length` 식(F09, 캔버스 그리기)은 옮기지 않았다. E2E의 `withoutObserver`(`watch.spec`은 F09 파일)·`openOrder`(기다림이 다르다)·`kept`(값이 다르다)는 두었다. 컨트롤러의 떠나기·다시 읽기 흐름(`beforeLeave`, `overtaken`, `applyReload`)은 길지만 순서가 뜻이라 나누지 않았다.
- **성능에 닿는 코드**: `state/reveal.ts`(같은 순수 함수 호출 하나를 줄임)와 `state/store.ts`(상수 값의 출처만)를 고쳤다. 격자·선·캔버스 그리기(`view/` 격자·선, `ui/canvas/`)는 고치지 않았고 `test:e2e:perf`는 돌리지 않았다.
- **고친 파일**: `packages/web/src/view/panel.ts`, `view/new-entity.ts`, `state/controller.ts`, `state/disk-record.ts`, `state/save.ts`, `state/edit.ts`, `state/store.ts`, `state/reveal.ts`, `ui/dialogs/Modal.tsx`, `ui/right/RightPanel.tsx`, `ui/right/AttrTable.tsx`, `ui/right/AttrForm.tsx`, `ui/icons.tsx`, `ui/TopBar.tsx`, `packages/web/e2e/support/files.ts`, `e2e/edit-attr.spec.ts`, `e2e/edit-entity.spec.ts`, `packages/core/src/command/handlers/layout.ts`(주석만)
- **관문**(모두 통과. 마지막 코드로 돌린 값)

  | 명령                   | 결과                                                                         | 시간                    |
  | ---------------------- | ---------------------------------------------------------------------------- | ----------------------- |
  | `pnpm build`           | 통과. JS 1,000.30 kB(gzip 315.48 kB. 1,000.64에서 −0.34), CSS 41.17 kB(그대로) | —                       |
  | `pnpm test`            | 259파일(258 통과·1 건너뜀), 8,028 통과·3 건너뜀(그대로)                      | 173 s(실시간 167 s)     |
  | `pnpm lint`            | ESLint·prettier·네 패키지 타입 검사 통과                                     | —                       |
  | `pnpm validate:format` | `OK: 10 entities, 11 relationships, …`                                       | 1 s                     |
  | `pnpm test:e2e`        | 150 통과(28파일, 그대로)                                                     | 4.6 분(실시간 4분 27초) |

  4310·4311은 비어 있다.
