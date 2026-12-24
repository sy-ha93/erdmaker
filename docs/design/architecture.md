# 전체 설계서

2026-12-24 기준(1단계의 F16까지). erdmaker가 무엇으로 이루어져 있고 왜 그렇게 나뉘었는지를 한 번에 읽는 문서다. 기능마다의 자세한 규칙은 `docs/specs/`에 있고, 여기서는 그 위치를 가리킨다.

## 1. 무엇을 만드는가

웹 기반 오픈소스 ERD 모델러다. 논리 모델과 물리 모델을 한 객체로 다루고, 표준 단어사전을 따르게 하며, 모델을 Git 저장소 안의 텍스트 파일로 저장한다. 사람은 브라우저에서, 자동화는 명령줄에서, AI 에이전트는 MCP로 같은 모델을 고친다.

요구사항의 근거는 [기획 문서](../planning.md) 3장이다.

### 지키는 원칙

| 원칙 | 뜻 | 코드에서 지키는 것 |
| --- | --- | --- |
| 원본은 파일 | DB도 서버도 없다. 모델 폴더의 YAML·JSON이 전부다 | 편집마다 바뀐 파일만 쓴다 |
| 모든 변경은 명령 | 화면, CLI, MCP, AI 대화가 같은 명령을 쓴다 | 모델을 고치는 길은 `createEditor`의 `execute`·`undo`·`redo`뿐이다 |
| 파일 접근은 어댑터 하나 | 코어와 화면은 파일 API를 직접 부르지 않는다 | `FileSystemAdapter` 구현 셋(브라우저, Node, 메모리) |
| Git은 읽기만 | 커밋·브랜치는 사용자의 도구가 한다 | Git을 쓰는 코드가 없다 |
| ID는 바뀌지 않는다 | 이름을 바꿔도 참조와 파일명이 그대로다 | 이름을 고치는 명령이 ID를 받지 않는다 |
| AI는 제안만 | 사람이 받아야 모델이 바뀐다 | MCP의 변경안, 대화창의 제안. MCP의 `--auto-apply`는 사용자가 켤 때만 |

## 2. 전체 그림

```mermaid
flowchart LR
  subgraph 사용자
    P[모델러<br>Chrome·Edge]
    D[개발자·CI<br>터미널]
    A[AI 에이전트<br>MCP 클라이언트]
  end
  subgraph erdmaker
    W[web<br>PWA]
    C[cli<br>erdmaker]
    M[mcp<br>erdmaker-mcp]
    K[core<br>모델·명령·검증·사전·DDL]
  end
  F[(모델 폴더<br>YAML·JSON<br>Git 저장소)]
  L[LLM<br>Claude API·로컬 서버]
  P --> W
  D --> C
  A -->|stdio| M
  W --> K
  C --> K
  M --> K
  W -->|도구 상자| M
  W -->|사용자의 키| L
  K -->|어댑터| F
```

- `web`이 `mcp`에서 쓰는 것은 브라우저에서도 도는 `@erdmaker/mcp/toolbox` 하나다. 서버 프로세스를 띄우지 않는다.
- 서버가 없으므로 화면이 바깥과 통신하는 것은 AI 대화를 쓸 때 사용자가 고른 LLM 주소뿐이다.

## 3. 패키지

| 패키지 | 하는 일 | 들어오는 길 | 주된 의존성 |
| --- | --- | --- | --- |
| `packages/core` | 모델 읽기·쓰기, 검증, 명령과 실행 취소, 사전 조회와 준수 검사, DDL·DBML 내보내기·가져오기, Mermaid, 엑셀 정의서 | `@erdmaker/core`(브라우저·Node), `@erdmaker/core/node`(Node 어댑터) | Ajv, YAML 파서, fflate |
| `packages/cli` | `validate`, `check-naming`, `export`(ddl, dbml, mermaid, docs, template), `import`(ddl, dbml), `diff` | 실행 파일 `erdmaker` | core |
| `packages/mcp` | 도구 29개의 stdio 서버, 변경안 파일, 브라우저용 도구 상자 | 실행 파일 `erdmaker-mcp`, `@erdmaker/mcp`, `@erdmaker/mcp/toolbox`, `@erdmaker/mcp/changeset` | core, `@modelcontextprotocol/server` |
| `packages/web` | 뷰어, 편집, 저장, 비교와 변경안, 그림과 HTML 뷰어 내보내기, AI 대화 | 브라우저 | core, mcp/toolbox, mcp/changeset, isomorphic-git, React, React Flow, zustand, elkjs, `@anthropic-ai/sdk` |

의존 방향은 `core ← cli`, `core ← mcp ← web`이고 거꾸로 가지 않는다. 경계는 시험이 지킨다(`packages/mcp/src/boundary.test.ts`, `packages/web/src/boundary.test.ts`).

## 4. 코어

| 모듈(`packages/core/src/`) | 책임 | 규칙 문서 |
| --- | --- | --- |
| `fs/`, `node/` | 어댑터 인터페이스와 메모리·Node 구현 | [core-model-io](../specs/core-model-io.md) |
| `parse/`, `schema/`, `generated/` | YAML·JSON 읽기, 내장 JSON Schema 검사 | [format-v0](../format-v0.md) |
| `model/` | 메모리 모델, 읽기(`loadModel`), 쓰기(`serializeModel`, `writeModel`) | [core-model-io](../specs/core-model-io.md) |
| `validate/` | 파일 사이의 규칙 R01~R12 | [format-v0의 검증 규칙](../format-v0.md#검증-규칙) |
| `project/` | 폴더에서 모델 찾기, 여러 모델 검사(P01, P02) | [core-model-io](../specs/core-model-io.md) |
| `command/` | 편집기, 명령 37종, 바뀐 파일 쓰기 | [core-commands](../specs/core-commands.md) |
| `command/sync/` | 관계의 키 이주와 전파 | [core-relationships](../specs/core-relationships.md) |
| `command/dictionary/` | 사전 명령, 분해, 이름 기준, 타입 풀기, 준수 검사 | [core-dictionary](../specs/core-dictionary.md) |
| `ddl/` | 물리 모델 → DDL, 방언 인터페이스 | [ddl-export](../specs/ddl-export.md) |
| `ddl-import/` | DDL 글 → 새 모델. 직접 만든 파서 | [ddl-import](../specs/ddl-import.md) |
| `diff/` | 두 모델의 차이 | [model-diff](../specs/model-diff.md) |
| `docs/`, `dbml/`, `mermaid/` | 엑셀 정의서와 서식, DBML, Mermaid | [export-docs](../specs/export-docs.md) |

설계의 핵심 셋:

1. **명령은 평범한 JSON이다.** 스키마로 먼저 검사하고, 사본에 적용한 뒤 검증한다. 새 오류가 생기면 거부하고 모델은 그대로다. 그래서 화면, 파일(변경안), 네트워크(MCP) 어디로든 옮길 수 있다.
2. **거부는 던지지 않고 돌려준다.** `{ ok: false, code, message, issues }`다. 던지는 것은 부르는 쪽이 인자를 잘못 준 때뿐이다.
3. **키 이주는 코어가 한다.** 관계를 만들거나 부모 키를 고치면 자식과 손자의 속성까지 한 실행에서 따라 바뀐다. 화면과 MCP는 이주를 계산하지 않는다.

## 5. 화면

```mermaid
flowchart TB
  UI[src/ui<br>React 구성요소] --> ST[src/state/store.ts<br>zustand 저장소]
  UI --> V[src/view<br>순수 함수: 보기·명령 만들기]
  ST --> CT[src/state/controller.ts<br>폴더·모델·감시·주소·기억]
  CT --> E[src/state/edit.ts<br>편집 세션]
  E --> S[src/state/save.ts<br>저장 줄]
  CT --> FS[src/fs<br>브라우저 어댑터·감시·권한·IndexedDB]
  S --> FS
  CH[src/chat<br>LLM·대화·제안] --> ST
  E --> K[core 편집기]
```

| 층 | 규칙 |
| --- | --- |
| `src/fs/` | 브라우저의 파일·저장소 API 이름은 여기에만 있다 |
| `src/state/` | 상태는 저장소 하나다. 비동기 일은 폴더·모델 세대 번호로 묶어 늦게 온 결과를 버린다 |
| `src/view/` | 모델과 설정을 받아 그릴 것과 명령을 돌려주는 순수 함수다. DOM을 모른다 |
| `src/ui/` | 그리기와 입력. 모델을 직접 고치지 않는다 |
| `src/layout/` | 자동 배치. 작업 스레드에서 돌고 화면은 자리만 받는다 |
| `src/export/`, `src/viewer/` | 보기를 SVG로 쓰는 순수 함수와, 그것으로 그리는 단일 파일 뷰어. 뷰어는 따로 묶여 `viewer.js`가 된다([스펙](../specs/export-image-viewer.md)) |
| `src/chat/` | 제공자 둘을 한 인터페이스로 감싸고, 제안을 메모리 사본에 쌓는다 |

캔버스의 상자는 React Flow 노드(보이는 것만)이고, 관계선은 우리 SVG 층 하나다. 선 고르기는 좌표로 계산한다. 테이블 363개에서도 움직임이 한 프레임 안에 들게 하려는 선택이다(잰 값은 [CLAUDE.md](../../CLAUDE.md)의 "명령" 절).

화면의 모양은 [CLAUDE.md의 Design System](../../CLAUDE.md)이 정한다.

## 6. 배포 모양

| 것 | 지금 | 1.0 전에 할 일 |
| --- | --- | --- |
| 화면 | 개발 서버(4310)와 미리보기(4311)로만 본다 | GitHub Pages(릴리스 R) |
| CLI, MCP | 저장소에서 빌드해 `node packages/.../dist/bin.js` | npm 배포(릴리스 R) |
| CI | GitHub Actions 작업 셋(`check`, `db`, `e2e`) | 배포 작업 추가 |

## 7. 품질을 지키는 방법

| 관문 | 무엇을 보나 | 명령 |
| --- | --- | --- |
| 단위·구성요소 시험 | 코어의 규칙, 화면의 상태와 구성요소 | `pnpm test` |
| DB 시험 | 내보낸 DDL이 실제 MySQL·PostgreSQL에서 도는지 | `pnpm test:db` |
| E2E | 빌드한 화면을 Chromium으로 | `pnpm test:e2e` |
| 성능 | 363 테이블의 첫 화면, 이동·확대, 편집 | `pnpm test:e2e:perf`(CI에서는 돌지 않는다) |
| 정적 검사 | ESLint, Prettier, 타입 | `pnpm lint` |

## 8. 보안과 개인정보

- **모델 파일**: 사용자의 컴퓨터를 떠나지 않는다. 읽기 권한으로 열고 첫 편집 때 쓰기 권한을 청한다.
- **AI 대화**: 대화와 모델의 이름·타입·정의가 사용자가 고른 LLM으로 간다. 데이터 행은 다루지 않는다.
- **API 키**: 기본은 창을 닫으면 없어진다. 저장을 켜면 IndexedDB에 암호화 없이 남는다. 여러 사이트가 한 출처를 나눠 쓰는 곳에 배포하면 그 출처의 다른 페이지가 읽을 수 있다([결정 기록](../decisions/ai-chat.md)).
- **내보낸 HTML 뷰어**: 모델의 정의까지 담긴 파일이다. 메모와 단어사전은 빼고, 파일은 바깥에 아무것도 청하지 않는다(CSP).
- **MCP 서버**: 연 폴더 아래의 모델만 읽고 쓴다. 네트워크를 열지 않는다(stdio).
- **어댑터**: 모델 폴더 안의 심볼릭 링크를 따라가지 않는다.

## 9. 알려진 한계

- 폴더를 편집하려면 Chrome이나 Edge가 필요하다.
- PDF는 브라우저의 인쇄 창을 거친다. 그림과 뷰어는 화면에서만 만든다(명령줄에 없다).
- 화면의 버전 비교는 `.git` 폴더가 있는 폴더를 열었을 때만 된다(워크트리와 서브모듈은 CLI로 한다).
- 관계선이 상자 뒤로 지날 수 있다.
- 모델 사이의 관계는 두지 않는다.
- YAML 주석은 저장하면 사라진다. 설명은 `definition`과 `note`에 적는다.
