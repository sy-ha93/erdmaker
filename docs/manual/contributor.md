# 기여자 매뉴얼

erdmaker 자체를 고치는 사람을 위한 문서다.

## 1. 시작

필요한 것: Node 22.13 이상의 22 버전, Git. DB 시험에는 Docker, E2E에는 Playwright의 Chromium.

```bash
corepack enable pnpm
pnpm install
pnpm build          # 언제나 먼저. 다른 명령이 dist를 읽는다
pnpm test
pnpm --filter web dev
```

`npm install`은 쓰지 않는다.

## 2. 먼저 읽을 것

1. [전체 설계서](../design/architecture.md): 패키지와 경계
2. [데이터 설계서](../design/data.md)와 [형식 v0](../format-v0.md)
3. [CLAUDE.md](../../CLAUDE.md): 바꾸지 않는 결정, 명령, 디자인 시스템
4. 고칠 기능의 `docs/specs/`와 `docs/decisions/`

## 3. 어디를 고치나

| 하려는 것 | 자리 | 함께 할 것 |
| --- | --- | --- |
| 형식에 필드 더하기 | `format/v0/schema/` | `pnpm --filter @erdmaker/core generate:schemas`, 형식 문서, 예제 |
| 명령 더하기 | `packages/core/src/command/` | 스키마, 타입, 시험, `node scripts/api-tables.mjs` |
| DBMS 방언 | `packages/core/src/ddl/` | `DdlDialect` 구현. 코어 밖에서도 넘길 수 있다 |
| 병합의 규칙 | `packages/core/src/merge/` | 명령줄과 화면이 함께 쓴다. `mergeModels`는 규칙, `folder.ts`는 세 버전을 읽고 쓸 파일을 정하는 것 |
| DB 합치기, `ALTER` 초안 | `packages/core/src/ddl-merge/`, `ddl-alter/` | `pnpm test:db`(`ALTER`). 주의의 `code`는 `web`의 `src/view/alter.ts`에도 |
| 명령줄의 명령 | `packages/cli/src/` | 사용법 줄, `--help`, CLAUDE.md의 "명령" |
| MCP 도구 | `packages/mcp/src/tools/`, `schemas/tools.ts` | 설명 글, 스펙 부록 A, `node scripts/api-tables.mjs` |
| 화면의 계산 | `packages/web/src/view/` | 순수 함수와 단위 시험 |
| 화면의 모양 | `packages/web/src/ui/`, `styles.css` | CLAUDE.md의 Design System, `data-testid` |

## 4. 지킬 것

- 모델은 코어의 명령으로만 고친다. 화면과 MCP에서 데이터를 직접 바꾸지 않는다.
- 파일 API는 어댑터 안에서만 부른다(`boundary.test.ts`가 본다).
- 의존성은 MIT·Apache-2.0 같은 허용적 라이선스만. GPL, AGPL은 안 된다.
- 비공개 프로젝트의 이름, 경로, 스키마를 커밋하지 않는다. 공개 저장소다.

## 5. 올리기 전

| 관문 | 명령 | 언제 |
| --- | --- | --- |
| 빌드 | `pnpm build` | 언제나 |
| 단위 | `pnpm test`(약 3분) | 언제나 |
| 정적 검사 | `pnpm lint` | 언제나 |
| 예제 | `pnpm validate:format` | 언제나 |
| E2E | `pnpm test:e2e`(약 5분) | 화면을 고쳤을 때 |
| DB | `docker compose -f docker-compose.test.yml up -d --wait` 뒤 `pnpm test:db` | DDL을 고쳤을 때 |
| 성능 | `pnpm test:e2e:perf` | 캔버스나 편집 경로를 고쳤을 때. CI에서는 돌지 않는다 |

시간 한도가 있는 시험은 다른 일과 겹치면 넘을 수 있다. 실패한 파일만 혼자 다시 돌려 본다.

## 6. 병합

`feature/<이름>` 브랜치 하나에 기능 하나. PR의 CI 셋이 통과하면 스쿼시 병합한다. 문서도 같은 PR에서 고친다: 스펙, 결정 기록, 백로그, [상태 문서](../status.md), 바뀐 매뉴얼.
