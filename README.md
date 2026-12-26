# erdmaker

I can't find an ERD creation tool that I really like. Let's just make one.

웹 기반 오픈소스 ERD 모델러다. 모델을 Git 저장소 안의 텍스트 파일로 저장하고, 사람은 브라우저에서, CI는 명령줄에서, AI는 MCP로 같은 모델을 다룬다. 아직 공개 배포 전이다.

```bash
corepack enable pnpm
pnpm install && pnpm build
pnpm --filter web dev      # http://localhost:4310, Chrome이나 Edge
```

첫 화면의 "예제 모델 열기"로 바로 써 볼 수 있다.

| 하려는 것            | 매뉴얼                                   |
| -------------------- | ---------------------------------------- |
| 화면에서 ERD 그리기  | [모델러](docs/manual/modeler.md)         |
| 받은 HTML 파일 보기  | [뷰어](docs/manual/viewer.md)            |
| 단어사전과 표준 관리 | [표준 담당자](docs/manual/dictionary.md) |
| 명령줄, CI, Git      | [개발자](docs/manual/developer.md)       |
| AI로 설계하기        | [AI 사용](docs/manual/ai.md)             |
| erdmaker 고치기      | [기여자](docs/manual/contributor.md)     |

지금 어디까지 됐는지는 [상태 문서](docs/status.md), 나머지는 [문서 목록](docs/README.md)에 있다.

License: Apache-2.0
