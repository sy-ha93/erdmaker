# erdmaker

I can't find an ERD creation tool that I really like. Let's just make one.

웹 기반 오픈소스 ERD 모델러다. 모델을 Git 저장소 안의 텍스트 파일로 저장하고, 사람은 브라우저에서, CI는 명령줄에서, AI는 MCP로 같은 모델을 다룬다. 아직 공개 배포 전이다.

```bash
corepack enable pnpm
pnpm install && pnpm build
pnpm --filter web dev      # http://localhost:4310, Chrome이나 Edge
```

첫 화면의 "예제 모델 열기"로 바로 써 볼 수 있다.

- [모델러 매뉴얼](docs/manual/modeler.md)
- [AI 사용 매뉴얼](docs/manual/ai.md)
- [모든 문서](docs/README.md)

License: Apache-2.0
