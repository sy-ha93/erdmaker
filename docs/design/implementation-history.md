# 구현 과정

2026-11-27부터 2026-12-26까지 무엇을 어떤 차례로 왜 만들었는지 적는다. 기능마다의 자세한 과정은 표의 문서에 있다: **분석**은 만들기 전에 본 것, **계획**은 단계와 잰 값, **결정**은 고른 것과 이유다.

## 1. 차례

화면보다 코어를 먼저 만들었다. 키 이주 같은 규칙을 화면 없이 시험으로 굳히고, 그 위에 명령줄, MCP, 화면을 얇게 얹기 위해서다.

| 기능 | PR | 병합 | 만든 것 | 기록 |
| --- | --- | --- | --- | --- |
| 기획과 형식 | #1, #2, #4 | 11-27 | 기획, 백로그, 형식 v0, 디자인 규칙 | [기획](../planning.md), [백로그](../stage1-backlog.md) |
| F01 골격 | #3 | 11-27 | 워크스페이스, 도구, CI | [스펙](../specs/repo-scaffold.md), [분석](../analysis/repo-scaffold.md), [계획](../plans/repo-scaffold.md) |
| F02 읽기·검증 | #5 | 11-28 | 모델 읽기·쓰기, 규칙 R01~R12, `validate` | [스펙](../specs/core-model-io.md), [분석](../analysis/core-model-io.md), [계획](../plans/core-model-io.md), [결정](../decisions/core-model-io.md) |
| F03 명령 | #6 | 11-28 | 편집기, 실행 취소, 바뀐 파일만 쓰기 | [스펙](../specs/core-commands.md), [분석](../analysis/core-commands.md), [계획](../plans/core-commands.md), [결정](../decisions/core-commands.md) |
| F04 관계 | #7 | 11-29 | 키 이주, 전파, 롤네임, 서브타입 | [스펙](../specs/core-relationships.md), [분석](../analysis/core-relationships.md), [계획](../plans/core-relationships.md), [결정](../decisions/core-relationships.md) |
| F05 사전 | #8 | 11-29 | 단어·용어·도메인, `check-naming` | [스펙](../specs/core-dictionary.md), [분석](../analysis/core-dictionary.md), [계획](../plans/core-dictionary.md), [결정](../decisions/core-dictionary.md) |
| F06 DDL 내보내기 | #9 | 11-30 | MySQL·PostgreSQL, 실제 DB 시험 | [스펙](../specs/ddl-export.md), [분석](../analysis/ddl-export.md), [계획](../plans/ddl-export.md), [결정](../decisions/ddl-export.md) |
| F07 DDL 가져오기 | #10 | 12-01 | 자체 파서, 주제영역 초안, 왕복 | [스펙](../specs/ddl-import.md), [분석](../analysis/ddl-import.md), [계획](../plans/ddl-import.md), [결정](../decisions/ddl-import.md) |
| F08 MCP | #11 | 12-02 | 도구 13개, 변경안 | [스펙](../specs/mcp-server.md), [분석](../analysis/mcp-server.md), [계획](../plans/mcp-server.md), [결정](../decisions/mcp-server.md) |
| F09 뷰어 | #12 | 12-04 | PWA, 폴더 감시, 캔버스 | [스펙](../specs/web-viewer.md), [분석](../analysis/web-viewer.md), [계획](../plans/web-viewer.md), [결정](../decisions/web-viewer.md) |
| F10 편집 | #13, #14 | 12-20 | 엔터티·속성 편집, 저장, 충돌 | [스펙](../specs/canvas-edit-entity.md), [분석](../analysis/canvas-edit-entity.md), [계획](../plans/canvas-edit-entity.md), [결정](../decisions/canvas-edit-entity.md) |
| 캔버스 모양 | #15 | 12-23 | 촘촘한 상자, 끌 때 선이 따라옴 | [결정](../decisions/canvas-box-style.md) |
| MCP 수정·삭제 | #16 | 12-23 | 도구 13개에서 29개로 | [스펙](../specs/mcp-server.md), [결정](../decisions/mcp-server.md) |
| AI 대화 | #17 | 12-23 | AI 탭, 제안 | [스펙](../specs/ai-chat.md), [결정](../decisions/ai-chat.md) |
| F11 관계 편집 | #18 | 12-23 | 관계 그리기와 폼, 문제로 이동, 촘촘한 패널, 이 문서 묶음 | [스펙](../specs/canvas-edit-relationship.md), [결정](../decisions/canvas-edit-relationship.md) |
| F12 자동 배치 | #19 | 12-24 | 묶음마다 ELK, 작업 스레드, 화살표 키 | [스펙](../specs/canvas-layout.md), [결정](../decisions/canvas-layout.md) |
| 화면의 DDL | #20 | 12-24 | 가져오기, 내보내기, 관문 M2 | [스펙과 결정](../specs/ddl-screen.md) |
| F13 사전 화면 | #21 | 12-24 | 사전 탭, 이름 채우기, 준수 검사 | [스펙과 결정](../specs/dictionary-ui.md) |
| F14 모델 비교 | #22 | 12-24 | `erdmaker diff`, Git의 버전 읽기 | [스펙과 결정](../specs/model-diff.md) |
| F14 화면의 비교 | #23 | 12-24 | 변경 내역 탭, 캔버스 표시, 변경안 받기 | [스펙과 결정](../specs/changeset-review.md) |
| F15 산출물 | #24 | 12-24 | 엑셀 정의서와 서식, DBML, Mermaid | [스펙과 결정](../specs/export-docs.md) |
| F16 그림과 뷰어 | #25 | 12-24 | SVG·PNG·PDF, 단일 파일 HTML 뷰어 | [스펙과 결정](../specs/export-image-viewer.md) |
| Codex 리뷰 | #26 | 12-25 | 리뷰 67건 확인, 거부의 이유를 한국어로, 작은 문제들 | [결정](../decisions/codex-review.md) |
| 사용자 관점 검수 | #29, #30 | 12-25 | 27건 가운데 고친 것과 남긴 것. 타입 고치기, 새 모델, 키와 인덱스, 관계선, 문제 알림 | [기록](../analysis/user-review.md) |
| 보기 설정 | #31 | 12-26 | 이름과 표시 수준을 브라우저에 기억 | [스펙](../specs/view-settings.md) |
| DB와 합치기 | #32 | 12-26 | 바뀐 DDL을 있는 모델에 골라 옮기기 | [스펙](../specs/ddl-merge.md) |
| `ALTER` 초안 | #33 | 12-26 | 두 버전 사이의 SQL 초안 | [스펙](../specs/ddl-alter.md) |
| 사전 주고받기 | #34 | 12-26 | 단어사전을 엑셀·CSV로 받고 넣기 | [스펙](../specs/dictionary-import.md) |
| Codex 셋째 리뷰 | #35, #36 | 12-26 | #27~#34를 다시 보고 고침, 성능 다시 재기 | [결정](../decisions/codex-review.md) |
| PR 보고서 | #37 | 12-26 | `erdmaker report`, GitHub 액션 | [스펙](../specs/pr-report.md) |
| 모델 병합 | #38 | 12-26 | 모델 단위 3-way 병합, `erdmaker merge` | [스펙](../specs/model-merge.md) |
| 화면의 병합 | #39 | 12-26 | 멈춘 병합을 화면에서 이어하기 | [스펙](../specs/merge-screen.md) |

캔버스 모양 뒤로는 분석과 계획 문서를 따로 만들지 않았다. 스펙과 결정 기록만 있다.

## 2. 방향을 바꾼 곳

| 때 | 무엇을 | 왜 |
| --- | --- | --- |
| 11-26 | 실시간 공동 편집을 뺐다 | 파일과 Git이 협업을 맡는다 |
| 11-27 | 로컬 서버에서 브라우저에 설치하는 웹앱으로 | 설치 없이 쓰고 서버를 두지 않는다 |
| 11-27 | 묶는 단위를 프로젝트 → 모델 → 주제영역으로 | 저장소 하나에 모델이 여럿일 수 있다 |
| F07 | 기존 SQL 파서 대신 직접 만든 파서 | 이유는 [ddl-import 스펙](../specs/ddl-import.md)의 결정 1 |
| F09 | 관계선을 캔버스 라이브러리가 아닌 우리 SVG 층으로 | 테이블 363개의 이동이 한 프레임에 들어야 한다 |
| 12-23 | 2단계의 AI 대화를 앞당겼다 | 사용자의 요청 |
| F15 | `@dbml/core` 대신 직접 만든 DBML 파서 | 읽지 못한 줄 하나로 전체를 버리지 않으려고([스펙](../specs/export-docs.md) 8절) |
| F16 | PDF를 라이브러리가 아니라 브라우저의 인쇄로 | 한글 글꼴 파일을 싣지 않으려고([스펙](../specs/export-image-viewer.md) 6절) |

## 3. 겪은 문제와 배운 것

| 문제 | 원인 | 고친 법 |
| --- | --- | --- |
| 큰 모델의 화면 이동이 4 ms에서 43 ms로 | 관계선 끝 기호 둘을 한 경로로 묶어 경로의 영역이 선 전체를 덮음 | 끝마다 경로를 나눴다. 관계 고르기도 경로를 늘리지 않고 좌표로 계산한다 |
| 폴더 감시가 변경을 놓침 | 브라우저의 기록이 빠질 수 있다 | 기록은 신호로만 쓰고 모델을 통째로 다시 읽는다 |
| F10 병합 뒤 `main`의 E2E가 실패 | 시험이 컴퓨터의 글꼴에 기댐 | 시험을 글꼴과 상관없게 고쳤다(#14) |
| 가져온 컬럼의 타입을 고쳐도 DDL이 그대로 | 시험이 고치지 않은 왕복만 봤다. 가져올 때 적은 DBMS 타입이 남아 이겼다 | 타입을 바꾸면 지운다. 고쳐서 내보내는 E2E를 더했다(#29) |
| 시간 한도 시험이 가끔 실패 | 다른 일과 CPU를 나눠 씀 | 시간 시험을 끝에 혼자 돌린다 |

## 4. 시험의 규모

| 때 | 단위 시험 | E2E |
| --- | --- | --- |
| F09 | 6,572(F09 전) | 72 |
| F10 | 8,028 | 151 |
| F11 | 8,433 | 158 |

단위 시험의 F09 칸은 F09를 시작하기 전의 수다. 성능의 값은 [CLAUDE.md](../../CLAUDE.md)의 "명령" 절에 있다.

## 5. 남은 차례

1단계의 기능 F01~F16과 2단계에서 먼저 하기로 한 것이 끝났다. 남은 것은 [상태 문서](../status.md) 0절에 있다.
