# 문서 목록

처음이면 [전체 설계서](./design/architecture.md)를, 쓰는 법이 궁금하면 아래 매뉴얼을, 지금 무엇을 확인해야 하는지는 [상태 문서](./status.md)를 본다.

## 1. 요청한 문서가 어디 있나

| 요청한 문서 | 어디 | 새로 만들었나 |
| --- | --- | --- |
| 진행한 것과 남은 것, 단계별로 알아야 할 것과 확인할 것 | [status.md](./status.md) | 새로 |
| 전체 설계 | [design/architecture.md](./design/architecture.md). 요구사항은 있던 [planning.md](./planning.md) | 새로 |
| 구현 과정 | [design/implementation-history.md](./design/implementation-history.md). 기능마다의 과정은 있던 `analysis/`, `plans/`, `decisions/` | 요약만 새로 |
| API의 동작 | [design/api.md](./design/api.md), [design/api-tables.md](./design/api-tables.md). 정확한 규칙은 있던 `specs/` | 새로 |
| 프로세스 정리 | [design/processes.md](./design/processes.md) | 새로 |
| 데이터 설계 | [design/data.md](./design/data.md). 파일의 필드는 있던 [format-v0.md](./format-v0.md) | 형식 밖의 것만 새로 |
| 사용자별 매뉴얼 | `manual/`의 여섯 | 새로 |

## 2. 매뉴얼

| 문서 | 읽을 사람 | 내용 |
| --- | --- | --- |
| [modeler.md](./manual/modeler.md) | 화면으로 ERD를 그리는 사람 | 열기, 화면 읽기, 편집, 관계, 내보내기(DDL·엑셀·그림·HTML 뷰어), DB와 합치기, 비교, 멈춘 병합, 단축키, 문제 해결 |
| [viewer.md](./manual/viewer.md) | 내보낸 HTML 파일을 받아 보기만 하는 사람 | 열기, 찾기, 기호, 나누기 |
| [dictionary.md](./manual/dictionary.md) | 표준 담당자 | 단어·용어·도메인, 사전 파일, 엑셀·CSV로 주고받기, 준수 검사 |
| [developer.md](./manual/developer.md) | 명령줄과 CI로 쓰는 개발자 | 설치, 새 모델, 검증, DDL과 `ALTER`, 엑셀 정의서, CI의 PR 보고서, Git의 비교와 병합 |
| [ai.md](./manual/ai.md) | AI로 설계하는 사람 | AI 탭, MCP 연결, 개인정보와 비용 |
| [contributor.md](./manual/contributor.md) | erdmaker를 고치는 사람 | 환경, 고칠 자리, 관문, 병합 |

## 3. 설계

| 문서 | 내용 |
| --- | --- |
| [architecture.md](./design/architecture.md) | 원칙, 패키지, 층, 품질 관문, 보안, 한계 |
| [data.md](./design/data.md) | 데이터가 놓이는 곳, 개체의 관계, 무결성, 브라우저의 기억 |
| [processes.md](./design/processes.md) | 폴더 열기부터 모델 병합까지 흐름 23개 |
| [api.md](./design/api.md) | 라이브러리, 명령, 명령줄, MCP, 시험용 길의 동작과 오류 |
| [api-tables.md](./design/api-tables.md) | 명령 37종과 도구 29개의 필드. 코드에서 만든다 |
| [implementation-history.md](./design/implementation-history.md) | 만든 차례, 방향을 바꾼 곳, 배운 것 |

## 4. 있던 문서

| 문서 | 내용 |
| --- | --- |
| [planning.md](./planning.md) | 요구사항, 구조, 로드맵, 확정된 결정 |
| [stage1-backlog.md](./stage1-backlog.md) | 1단계 기능 16개의 범위, 수용 기준, 일정, 진행 기록 |
| [format-v0.md](./format-v0.md) | 모델 파일의 형식, 검증 규칙, 쓰기 규칙 |
| [CLAUDE.md](../CLAUDE.md) | 명령의 정확한 동작, 디자인 시스템, 작업 방식. AI 도구도 읽는다 |
| [analysis/user-review.md](./analysis/user-review.md) | 1단계를 사용자의 입장에서 검수한 기록. 단계별 경위·결과·수정·제안, 고친 것과 남긴 것 |
| `specs/` | 기능마다의 정확한 규칙과 수용 기준. `-appendix`는 문구와 표 |
| `analysis/` | 만들기 전에 조사한 것 |
| `plans/` | 구현 단계와 잰 값 |
| `decisions/` | 고른 것과 버린 것, 이유 |

## 5. 어느 것이 맞나

문서끼리 다르면 이 차례로 믿는다: 코드와 JSON Schema → `specs/`와 `format-v0.md` → `design/` → `manual/`. `analysis/`와 `plans/`는 그때의 기록이라 고치지 않는다(`user-review.md`의 처리 칸만 고친다).
