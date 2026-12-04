# F09 `web-viewer` 분석 보고서

**분석일**: 2026-12-02
**대상**: `packages/web`의 읽기 전용 PWA 뷰어 (브랜치 `feature/web-viewer`, 스펙 고정 커밋 `f4ec9bd`)
**스펙**: [docs/specs/web-viewer.md](../specs/web-viewer.md) FR-01~FR-21, AC-01~AC-30, 결정 1~29, [부록](../specs/web-viewer-appendix.md) A~I. 결정 기록 [docs/decisions/web-viewer.md](../decisions/web-viewer.md) D-00~D-06. 입력 [P4 보고서](./web-viewer-canvas-spike.md), [브라우저 API 점검](./web-viewer-probe.md)
**환경**: WSL2 Linux 6.18(ext4), Node 22.23.3, pnpm 10.34.9, TypeScript 6.0.3, Vite 8.4.0(rolldown), Vitest 5.1.2, `@playwright/test` 1.65.2, 헤드리스 Chrome for Testing 159.0.8154.6(`channel: 'chromium'`, 비영속 컨텍스트). 시제품은 세션 임시 폴더의 git worktree(`proto/f09-analysis`, `f4ec9bd`에서 갈라짐)에서 `pnpm install`로 스펙이 적은 패키지를 더해 돌렸고, 끝난 뒤 worktree와 가지를 지웠다. 저장소의 `packages/core`·`cli`·`mcp`와 `spikes/`는 건드리지 않았다.

표기: **[확인]** 이 세션에서 돌려 본 것. **[읽기]** 원본·문서를 읽은 것. **[어림]** 돌리지 않은 판단.

## 0. 요약

1. **7장의 12항목을 CI 쪽만 빼고 모두 돌렸다(7은 대충).** 그대로 맞은 것 6(1, 2, 3, 6, 9, 10), 돌려 보니 스펙을 고쳐야 하는 것 4(4 매니페스트 `id`, 8 `errored` 처리, 11은 맞되 숫자를 적을 것, 12 새 버전 시험의 HTTP 캐시), 대충 잰 것 1(7), 돌리지 못한 것 1(5의 CI 쪽. 이 컴퓨터에서는 맞다). 표는 2장.
2. **차단 하나**: AC-05의 "매니페스트 링크를 뺀 페이지는 `no-manifest`"는 서비스 워커가 페이지를 맡고 있으면 나오지 않는다. 우리 SW가 모든 탐색에 캐시한 `index.html`(매니페스트 있음)을 주기 때문이다. `serviceWorkers: 'block'` 컨텍스트에서는 `in-incognito`, `no-manifest`가 나온다(6장 W4). [확인]
3. **새 버전 시험(AC-30)은 된다**: `update()` → 새 워커 `installed`·`activating`·`activated` → `controllerchange` → 새로 열면 캐시 이름 하나, 고친 이름이 보인다(약 1.2초). **다만** 서버가 `Cache-Control: max-age=600`(GitHub Pages의 기본값)을 보내면 새 워커의 `addAll`이 HTTP 캐시의 옛 `example-shop.json`을 담아 **새 캐시에 옛 내용**이 들어간다. `new Request(url, { cache: 'reload' })`로 받으면 통과한다. `vite preview`는 `no-cache`라 이 문제를 가린다(W5). [확인]
4. **매니페스트 `id: "./"`는 하위 경로를 뜻하지 않는다**: `/erdmaker/`에 올려도 앱 ID가 출처의 `/`다. `id`를 빼면 `start_url`(`/erdmaker/`)이 ID가 된다(W3). [확인]
5. **브라우저의 `loadModel`(363 테이블, 844 파일)은 2.24~2.44초**(OPFS와 끌어놓은 진짜 폴더가 같다). 5초 아래라 9장 질문 2로 올리지 않는다. 시간의 약 2/3가 파일을 하나씩 읽는 I/O(1.55초)이고, 핸들 어댑터로 읽을 때는 50 ms를 넘는 긴 작업이 **0개**였다(메모리에서 한꺼번에 파싱하면 0.6~0.8초짜리 긴 작업 하나). 워커는 필요 없다. 예제(29 파일)는 `loadModel` 78~90 ms, 훑기 20~23 ms다. 부록 I.3의 식으로 가장 늦은 반영은 약 3.6초라 8초 한도는 넉넉하다. [확인]
6. **진짜 폴더(CDP 끌어놓기)를 옮기거나 지우면** OPFS와 같다: `entries().next()`가 `NotFoundError`, 권한은 `granted` 그대로, 어댑터 `list('')`가 `[]`, 감시는 `disappeared ''` 다음 `errored`. 되돌리거나 같은 이름으로 다시 만들면 옛 핸들이 다시 산다. `probeRoot`의 판정은 그대로 맞다. [확인]
7. **관계선 층의 겹침 차례**(React Flow `Background` 점 격자, `MiniMap`, 절대 위치 범례와 함께): 상자 > 선 > 바탕 격자, 범례·미니맵 > 선. 화면을 찍어 눈으로도 보았다. [확인]
8. **통합의 함정 넷**(3장): ① `eslint-plugin-react-hooks` 7을 `packages/web/**`에 걸면 Playwright 픽스처의 `use(…)`가 `rules-of-hooks` 오류다(W8). ② `public/sw.js`가 ESLint `no-undef` 19건이다. ③ TypeScript 6에서 `@xyflow/react/dist/style.css`의 부수 효과 import가 `TS2882`이고 `import.meta.env`가 없다. `types: ["vite/client"]`로 풀린다. ④ 루트에서 `playwright test`를 부르면 설정을 루트에서 찾으므로 스펙의 `.gitignore` 경로(`packages/web/test-results/`)와 어긋난다.
9. **예제의 숫자**(AC-01, AC-03, AC-15, AC-18~20, 부록 B·E.2·E.4)는 코어로 돌려 모두 맞았다. 다만 부록 E.4의 "꺾임점이 있는 선이 변의 나눔 자리를 차지하는가"가 정해지지 않았고, 차지하지 않는다고 읽으면 `order_ships_to`가 `order_bills_to`와 5 px 떨어져 72 px를 나란히 간다(W11). [확인]
10. **새 의존성**은 잠금 파일에 88개(이름@판)가 더해지고 GPL·AGPL은 없다. MIT 68, ISC 12, Apache-2.0 5, BSD-3-Clause 1(d3-ease, 번들에 들어간다), BSD-2-Clause 1(entities, happy-dom), CC-BY-4.0 1(caniuse-lite, 린트 도구만). 번들은 766 KB(gzip 239 KB). [확인]
11. **설계 권고**: `design_recommendation: none`. 스펙이 화면, 상태, 기하, 시험을 정했다. 고칠 것은 6장의 문장들이다.

## 1. 돌려 본 것

시제품은 스펙의 규칙을 일부 옮긴 것이고 구현이 아니다. 저장소의 빌드된 코어(`@erdmaker/core`의 `dist`)를 워크스페이스 링크로 가져왔다.

| 무엇 | 내용 |
| --- | --- |
| 의존성 | `pnpm --filter @erdmaker/web add react@^19.3.1 react-dom@^19.3.1 @xyflow/react@^13.0.3 zustand@^5.0.15`, `-D @vitejs/plugin-react@^6.3.0 @types/react @types/react-dom happy-dom@^21 @testing-library/react@^16 @testing-library/user-event@^14 @testing-library/dom@^10`, 루트 `-D @playwright/test@^1.65.2 eslint-plugin-react-hooks@^7.1.1`. 받은 판: react·react-dom 19.3.1, @xyflow/react 13.0.3(@xyflow/system 1.0.1), zustand 5.1.0(React Flow와 한 벌), @types/react 19.3.3, @types/react-dom 19.3.0, happy-dom 21.0.4, RTL 16.3.3, dom 10.4.2, user-event 14.6.14, @vitejs/plugin-react 6.3.0, Playwright 1.65.2, react-hooks 7.1.1 |
| 화면 | `src/fs/handle-fs.ts`(어댑터 시제품: 경로 정규화, `TextDecoder('utf-8', { ignoreBOM: true })`, 정렬한 `list`, `probeRoot`, 훑기 서명), `src/fs/dom.d.ts`(권한·감시·끌어놓기 타입), `src/App.tsx`(React Flow + `Background` 점 + `MiniMap` + `ViewportPortal` SVG 층 + 범례), `src/main.tsx`(`window.__proto`: OPFS 쓰기, 시간 재기, 끌어놓기 받기, 감시 기록, `visibilitychange` 기록) |
| 빌드 | `vite.config.ts`: `base: './'`, 플러그인 셋(`@vitejs/plugin-react`, 예제 JSON을 개발 서버의 미들웨어와 빌드의 `emitFile`로 내는 것, `closeBundle`에서 `dist/sw.js`를 다시 쓰는 것). `sw-build.ts`: `precacheVersion`과 `writeServiceWorker(dist, 틀)`. `public/sw.js`(틀), `public/manifest.webmanifest`, 아이콘(점검의 것) |
| 단위 | `vitest.config.ts`에 프로젝트 `web-dom`(`packages/web/src/**/*.test.tsx`, `environment: 'happy-dom'`). `src/state/store.test.ts`(Node), `src/ui/Toggle.test.tsx`(RTL + user-event + zustand) |
| Playwright | `packages/web/playwright.config.ts`(`channel: 'chromium'`, `webServer`가 `vite preview`, 프로젝트 `e2e`·`perf`). `e2e/` 아래 `fixture`, `items`(BOM·진짜 폴더), `big`·`split`(363 테이블), `watch`, `zindex`, `pwa`·`pwa2`, `schema2`. 도우미 `support/drop.ts`(CDP 끌어놓기), `support/static.ts`(기준 경로와 `Cache-Control`을 고르는 정적 서버) |
| 관계선 비용(7) | 점검의 관계선 시험 사본(`docs/reference/web-viewer-rf-edge-check`)을 임시 폴더에 복사해 `npm ci --prefer-offline`, 선 굵기를 고르는 인자 `sw` 하나를 더해 `bench.mjs`를 1px·2px로 한 번씩 |
| 예제 숫자 | `geo.mjs`: 코어로 예제를 읽어 높이, 줄, 붙는 점, 격자, `resolveType`을 계산 |

명령(시제품 안에서): `pnpm build`(8.3초. 코어 → CLI·MCP·웹 순서), `pnpm -r typecheck`, `pnpm exec vitest run --project web-dom --project unit packages/web`(0.6초), `pnpm exec playwright test -c packages/web --project=e2e <파일>`, `node bench.mjs --actions panZ1,zoomZ1,panFit,zoomFit "<설정>&layer=own&sw=1" "…&sw=2"`.

## 2. 7장 항목별 결과

| # | 7장의 말 | 한 것과 본 것 | 판정 |
| --- | --- | --- | --- |
| 1 | `TextDecoder('utf-8', { ignoreBOM: true })`가 BOM을 남겨 Node `readFile('utf8')`과 같은 글인지 | OPFS에 바이트 넷(BOM + CRLF + 한글 + 끝 줄바꿈 없음, BOM만, BOM 둘 + `A`, `x 0xFF 0xFE y 0xC3`)을 쓰고 어댑터로 읽어 Node의 `readFileSync(…, 'utf8')`과 견주었다. **넷 다 같다**(U+FEFF가 남고 틀린 바이트와 잘린 끝이 U+FFFD 하나씩). 견줌으로 쓴 `File.text()`는 BOM을 떼서 BOM이 든 셋이 다르다 [확인: `items.spec`] | 맞다. `File.text()`를 쓰면 안 된다는 것을 어댑터 주석에 남길 만하다 |
| 2 | plugin-react 6.3.0이 선택 peer 없이 Vite 8.4에서 도는지, Vitest 5.1의 `environment: 'happy-dom'`과 RTL 16이 React 19.3에서 도는지 | plugin-react의 peer는 `vite ^8.0.0`과 선택 셋(`@rolldown/plugin-babel`, `babel-plugin-react-compiler`, `oxc-transform-react`)이고 셋 없이 개발 서버와 빌드가 된다(빌드 0.5초). `web-dom` 프로젝트에서 RTL `render`, `userEvent.click`, `getByRole('radio', { name })`, zustand `useStore`가 React 19.3.1로 통과한다. 루트 설정에 React 플러그인이 없어도 `.tsx`의 JSX가 자동 런타임으로 변환된다. happy-dom에 `ResizeObserver`는 있고 `indexedDB`·`navigator.storage`·`showDirectoryPicker`는 없다 [확인] | 맞다. happy-dom에 IndexedDB가 없는 것은 W15 |
| 3 | Playwright가 `synthetic.ts`(안에서 `.js` 상대 경로를 가져온다)를 바로 가져오는지 | `synthetic.ts`는 **가져오는 것이 하나도 없다**(전제가 틀렸다). `.js` 상대 경로를 가져오는 `testing/example.ts`까지 시험 파일에서 `…/synthetic.js`·`…/example.js`로도 `.ts`로도 가져와 돌았고, `tsc -p tsconfig.test.json`(`moduleResolution: Bundler`)도 통과한다. 363 테이블 픽스처 만들기(`syntheticDdl` → `importDdl` → `serializeModel`)가 시험 안에서 약 0.7초 [확인: `fixture.spec`] | 맞다. 픽스처 파일(`*.fixture.test.ts`)은 필요 없다. 서명은 W1 |
| 4 | 매니페스트 `id: "./"`가 하위 경로에서 뜻한 값인지 | `Page.getAppId`로 보았다. `/`에서는 `http://localhost:<p>/`. **`/erdmaker/`에서도 `http://localhost:<p>/`**(`recommendedId`는 `/erdmaker/`). `id`를 빼면 `/erdmaker/`, `id: "/erdmaker/"`면 기준 경로와 상관없이 `/erdmaker/`. `Page.getAppManifest`의 `errors`는 모두 0 [확인: `pwa.spec`, `pwa2.spec`] | **스펙 수정**(W3) |
| 5 | CI 러너의 `Page.getInstallabilityErrors`가 `in-incognito`인지 | 이 컴퓨터에서는 `/`와 `/erdmaker/` 모두 `["in-incognito"]`. CI는 돌리지 못했다(이 세션에서 GitHub Actions를 띄우지 않았다). 대조 페이지의 문제는 W4 | 로컬은 맞다. CI는 구현 PR에서 처음 본다 |
| 6 | 브라우저의 `loadModel`(363 테이블, OPFS와 진짜 폴더) | 3회씩(ms): OPFS `findModels` 20~23, `loadModel` 2,305~2,440, `validateModel` 29~37. 끌어놓은 진짜 폴더 `findModels` 45~49, `loadModel` 2,373~2,393, `validateModel` 26~30. 나누어 보면 파일 844개를 하나씩 읽기 1,551~1,578, 메모리 어댑터의 `loadModel` 597~785(긴 작업 하나). 핸들 어댑터로 읽는 동안 50 ms 넘는 긴 작업은 0개. OPFS에 844 파일 쓰기 2.6초(예제 복사와 무관) [확인: `big.spec`, `split.spec`] | 맞다(5초 아래). 결정 기록에 적을 값 |
| 7 | 363 격자에서 부록 E.4의 길(2px 등)이 P4 예산을 지키는지 | 길 자체는 짜지 않았다. 스파이크의 우리 층을 선 굵기 1px과 2px로 한 번씩(ms, 바쁨/프레임 · BMF p95): 100% 이동 3.6·4.7 / 3.6·4.7, 100% 확대 3.8·14.4 / 3.9·13.6, 전체 보기 이동 5.9·7.8 / 6.0·7.7, 전체 보기 확대 4.5·17.8 / 4.5·17.3. 2px에서 바뀌는 것은 래스터 작업(다른 스레드)뿐이다(12.6 → 19.8). 첫 그리기 412·415, 힙 23 MB [확인: `edge7/item7.jsonl`] | 대충 맞다. 변 나누기·선택 강조는 AC-13이 잰다 |
| 8 | `errored` 뒤 다시 걸기, OPFS에서 `visibilitychange`와 겹친 신호가 한 번으로 모이는지 | OPFS에서 연 폴더를 지우면 `disappeared a.yaml`, `disappeared ''`, `errored ''`. **죽은 핸들에 다시 `observe`하면 `NotFoundError`로 거부**. 같은 이름으로 다시 만든 뒤에는 옛 핸들로 다시 걸리고 기록이 온다. 살아 있는 폴더에서 `errored`를 일으킬 길은 없었다(출처 한도·권한 회수는 자동화 밖). 헤드리스에서는 다른 탭을 앞에 두거나(`bringToFront`) 수명 주기를 얼려도(`Page.setWebLifecycleState`) `visibilityState`가 `visible` 그대로이고 `visibilitychange`·`focus`·`blur`가 한 번도 오지 않는다 [확인: `watch.spec`] | **스펙 수정**(W6, W7). 겹친 신호의 모으기는 우리 코드의 성질이라 단위 시험(가짜 시계, 가짜 문서)이 본다 |
| 9 | 관계선 층의 `z-index: -1`이 미니맵·범례·`Background`와 함께인 화면에서도 상자 아래·바탕 위인지 | 1280×720, 상자 둘, 선 넷(상자·범례·미니맵을 가로지름). 선의 `<path>`에만 일시로 `pointer-events: stroke`를 주고 `elementsFromPoint`로 차례를 보았다: 상자 위 `node` → `path` → pane → `rect`(바탕), 선만 있는 곳 `path` → … → 바탕, 범례 위 `legend` → `path`, 미니맵 위 미니맵 → `path`. 계산된 `z-index`: 바탕 -1, 뷰포트 2, 렌더러 4, 미니맵 패널 5. 찍은 화면에서 선이 점 격자를 덮고 상자·범례·미니맵 아래로 지난다 [확인: `zindex.spec`] | 맞다 |
| 10 | 진짜 폴더를 지우거나 옮긴 뒤 `entries().next()`가 `NotFoundError`인지 | 헤드리스에서 CDP 끌어놓기로 된다. 옮김·지움 모두 `NotFoundError`, 하위 폴더도 `NotFoundError`, 권한 `granted`, `probeRoot` `missing`, 어댑터 `list('')` `[]`. 감시는 `disappeared ''`·`errored ''`(17 ms 안). 되돌리면 `alive`, 같은 이름으로 새로 만들면 `alive`이고 새 내용이 읽힌다 [확인: `items.spec`] | 맞다 |
| 11 | 훑기의 8초 계산 | 예제(진짜 폴더, 5회): 훑기 `S` 20~23 ms, `findModels` 7~9, `loadModel` 78~179(첫 회만 179), `validateModel` 1~4. 부록 I.3의 `3.3초 + 2S + L`에 그리기 몫 0.1초를 더해도 약 3.6초. 844 파일의 `S`는 OPFS 374~452 ms, 진짜 폴더 476~515 ms(점검의 764 파일 370 ms와 비슷) [확인] | 맞다. 부록 I.3에 잰 값을 적는다 |
| 12 | `pwa.spec`의 새 버전 시험이 `dist`의 사본과 작은 정적 서버로 되는지 | 된다(정적 서버 약 40줄, `listen(0)`). 차례: 사본 열기 → `controller` 기다림 → 사본의 `example-shop.json`을 고치고 `writeServiceWorker`로 `sw.js`를 다시 만듦 → `reg.update()` → 새 워커 `installed`·`activating`·`activated`와 `controllerchange` → 새로 열기 → `caches.keys()`가 새 이름 하나, 이름 `태그2`. 걸린 시간 약 1.2초. **`Cache-Control: max-age=600`이고 `cache: 'reload'`가 없으면 실패**(새 캐시에 옛 `태그`. 10초 되풀이 끝까지). 머리글 없음은 통과, `vite preview`는 `Cache-Control: no-cache`, `Vary: Origin` [확인: `pwa.spec`] | **스펙 수정**(W5) |

## 3. 계획에 넣을 통합 사실

### 3.1 의존성과 잠금 파일 [확인]

- 잠금 파일 +827줄, 새 이름@판 88개, 바뀐 것은 `vitest@5.1.2`의 peer 꼬리표 하나(`happy-dom` peer가 붙은 변형이 된다). 목록은 `docs/reference/web-viewer-analysis/lock-delta.txt`.
- 무엇이 끌어오나: `eslint-plugin-react-hooks` 7이 `@babel/core`와 그 열 17개, `hermes-parser`, `zod-validation-error`(zod는 F08로 이미 있다)를 끌어온다(린트 전용). `@babel/helper-compilation-targets`를 거쳐 `browserslist`·`caniuse-lite`(CC-BY-4.0. 데이터 라이선스, 허용적)·`electron-to-chromium`(ISC)이 온다. React Flow가 `d3-*` 9개(ISC 8, `d3-ease` BSD-3-Clause), `classcat`(MIT), `react-compiler-runtime` 1.0.0(MIT)을 끌어온다. happy-dom이 `entities` 7.0.1(BSD-2-Clause), `ws`, `whatwg-mimetype`을, Playwright가 `playwright`·`playwright-core`(Apache-2.0)를 끌어온다.
- **번들에 들어가는 것**: react, react-dom, scheduler, @xyflow/react·system, classcat, d3-*(ISC, BSD-3-Clause), zustand, react-compiler-runtime, 그리고 코어의 ajv·yaml·fast-uri(이미 있음). 모두 허용적이다. elkjs는 F09에 없다.
- `@testing-library/dom`은 RTL 16과 user-event 14의 **peer**라 직접 적는 것이 맞다(W9). pnpm 10은 peer를 저절로 깔지만 잠금에 남는 꼴이 같다면 적어 두는 편이 읽기 쉽다.
- happy-dom을 `packages/web`의 devDependency에만 두어도 루트의 Vitest가 찾는다(잠금의 `vitest@5.1.2(…)(happy-dom@21.0.4)` 변형. pnpm이 워크스페이스의 peer를 이어 준다). 루트에 `node_modules/happy-dom`은 없다.

### 3.2 TypeScript [확인]

- `packages/web/tsconfig.json`: `jsx: "react-jsx"`, `types: ["vite/client"]`(없으면 `TS2882 Cannot find module or type declarations for side-effect import of '@xyflow/react/dist/style.css'`와 `import.meta.env` 없음), `exclude`에 `src/**/*.test.ts(x)`(빌드의 `tsc --noEmit`이 시험을 보지 않게. 코어와 같다).
- `DOM.Iterable`은 더하지 않아도 된다: TypeScript 6의 `lib.dom.iterable.d.ts`·`lib.dom.asynciterable.d.ts`는 "이제 본 파일에 들어 있다"는 빈 파일이고 `FileSystemDirectoryHandle.entries()`의 `for await`가 `lib: ["ES2022", "DOM"]`만으로 된다. 더해도 해는 없다.
- `src/fs/dom.d.ts`에 적어야 하는 것: `FileSystemHandle.queryPermission`·`requestPermission`, `FileSystemObserver`와 기록 타입, `DataTransferItem.getAsFileSystemHandle`, `Window.showDirectoryPicker`. `entries()`, `getFileHandle`, `createWritable`, `removeEntry`, `navigator.storage.getDirectory`는 TS 6의 DOM에 이미 있다.
- `tsconfig.test.json`: `rootDir: "../.."`(코어의 `src/testing`을 가져오므로. CLI·MCP와 같다), `types: ["node", "vite/client"]`, `include: ["src", "e2e", "vite.config.ts", <SW 도우미>]`. 시험 파일이 `../../core/src/testing/…/synthetic.js`처럼 `.js`로 가져오면 `allowImportingTsExtensions`가 필요 없다.
- `pnpm -r typecheck`가 `packages/web`의 `typecheck` 스크립트를 저절로 부른다(지금은 스크립트가 없어 건너뛴다).

### 3.3 Vitest [확인]

```ts
{
  test: {
    name: 'web-dom',
    include: ['packages/web/src/**/*.test.tsx'],
    environment: 'happy-dom',
    sequence: { groupOrder: 0 },
  },
},
```

- `unit` 프로젝트의 `packages/*/src/**/*.test.ts`가 웹의 `.test.ts`를 Node 환경으로 이미 덮는다(바꿀 것 없음). 두 프로젝트를 합쳐 0.6초(환경 준비가 절반).
- `@erdmaker/core`는 시험에서도 `dist`로 풀린다. `pnpm build`가 먼저다(지금과 같다).

### 3.4 ESLint와 Prettier [확인]

```js
import reactHooks from 'eslint-plugin-react-hooks';
// …
{
  files: ['packages/web/src/**/*.{ts,tsx}'],
  ...reactHooks.configs.flat['recommended-latest'],
},
```

- 7.1.1의 `configs.flat`은 `recommended`, `recommended-latest` 둘이고 `rules-of-hooks`·`exhaustive-deps`에 React Compiler 규칙 14개(`set-state-in-effect`, `refs`, `purity`, `immutability` 등. 대부분 `error`)가 함께 켜진다. 일부러 틀린 구성요소에서 `rules-of-hooks`, `set-state-in-effect`, `exhaustive-deps`가 났다.
- **범위를 `packages/web/src/**`로**: `packages/web/**`면 Playwright 픽스처의 `await use(값)`이 `React Hook "use" is called in function "opened" …`(`rules-of-hooks`) 오류다(W8).
- **`public/sw.js`**: 서비스 워커 전역(`self`, `caches`, `fetch`, `Request`, `URL`)이 없어 `no-undef` 19건. 그 파일에 `languageOptions.globals`를 주는 블록이 필요하다(`globals` 패키지는 루트에 없다. 이름 몇 개를 손으로 적거나 `globals`(MIT)를 더한다). 자리 표시를 `__FILES__` 같은 식별자로 두면 그것도 `no-undef`라 `'__FILES__'` 같은 글자로 두고 바꾸는 편이 낫다.
- ESLint 10 권장의 `preserve-caught-error`가 어댑터의 "잡고 다른 오류로 던지기"에 걸린다(`new Error(…, { cause })`로 푼다).
- `globalIgnores`와 `.prettierignore`에 `packages/web/test-results/`, `packages/web/playwright-report/`를 넣는다. 안 넣으면 `prettier --check .`이 `test-results/.last-run.json`에서 실패한다(본 것).

### 3.5 Vite와 빌드 [확인]

- `pnpm build`(`pnpm -r build`)가 의존 순서로 코어를 먼저 짓고 웹의 `tsc --noEmit && vite build`가 0.5초쯤 더한다(전체 8.3초).
- `base: './'`면 `index.html`의 `/manifest.webmanifest`가 `./manifest.webmanifest`로, 스크립트·CSS가 `./assets/…`로 바뀐다. 스크립트에는 `crossorigin`이 붙는다(점검의 `ignoreVary` 함정이 그대로다).
- 빌드 경고 둘: 묶음 하나가 500 KB를 넘는다는 경고(코드 나누기를 하지 않으므로 `build.chunkSizeWarningLimit`을 1,000쯤으로), `react-compiler-runtime`의 `"use no memo"` 지시문이 보존되지 않는다는 rolldown 경고(해가 없다).
- 산출물: JS 766 KB(gzip 239 KB), CSS 16 KB, `example-shop.json` 14,780 바이트. 미리 캐시할 목록은 7개(`./`, JS, CSS, 예제, 아이콘 둘, 매니페스트).
- 예제 플러그인은 개발 서버에서 미들웨어로 `/example-shop.json`을 내고 빌드에서는 `emitFile`로 낸다(둘 다 확인). SW 플러그인은 `apply: 'build'`의 `closeBundle`에서 `public/`이 복사된 뒤 `dist/sw.js`를 덮어쓰면 된다. AC-30의 시험이 같은 함수를 부르려면 그 함수(`precacheVersion`, `sw.js` 만들기)를 `vite.config.ts` 밖의 모듈(예: `packages/web/build/sw.ts`)에 두고 `tsconfig.test.json`의 `include`에 넣는다(시험이 `vite.config.ts`를 가져오면 플러그인까지 딸려 온다).

### 3.6 Playwright와 CI [확인, CI는 어림]

- 설정을 `packages/web/playwright.config.ts`에 두고 루트 스크립트를 `playwright test -c packages/web --project=e2e`로 하면 출력이 `packages/web/test-results/`에 생겨 FR-01의 무시 목록과 맞는다(W10). `testDir: 'e2e'`, `use: { channel: 'chromium', baseURL }`, 프로젝트 `e2e`(`testIgnore: /perf\.spec\.ts/`)와 `perf`(`testMatch`, `workers: 1`).
- `webServer: { command: 'pnpm --filter web preview', url: 'http://localhost:4311/' }`: `vite preview`는 `localhost`에 듣고 1초 안에 뜬다. Playwright가 먼저 `::1`과 `127.0.0.1` 둘 다 거절을 확인한 뒤 띄운다. 끝날 때 서버를 끄는 데 10 ms. `pnpm build`가 먼저다(`webServer`는 빌드하지 않는다). 사람이 4311을 쓰고 있으면 `strictPort` 때문에 실패하므로 `reuseExistingServer`는 끄고 그 사실을 `CLAUDE.md`에 적는다.
- 시험 시간: 서버 시작 약 1초 + 시험. 시제품의 시험 파일 하나는 2.3~5초였다. 두 번, 새 시험 파일을 처음 돌릴 때 전체가 2.3분 걸렸고 같은 파일을 다시 돌리면 3초였다(원인을 찾지 못했다. 변환 캐시를 지운 실행은 3.7초라 그것은 아니다).
- 시험에서 `importDdl`·`serializeModel`은 `@erdmaker/core`(dist)로, `syntheticSchema`·`syntheticDdl`·`exampleFiles`는 상대 경로로 가져온다(2장 3).
- 같은 컴퓨터의 `pnpm exec playwright install --dry-run chromium`은 Chrome for Testing 159.0.8154.6(revision 1255), 같은 판의 headless shell, FFmpeg 1013을 받는다. `channel: 'chromium'`은 headless shell을 쓰지 않는다.
- CI 작업 `e2e`(어림): `check`와 같은 머리(체크아웃, Node 22, `corepack enable pnpm`, `pnpm install --frozen-lockfile`) 뒤 `pnpm build`, `pnpm exec playwright install --with-deps chromium`, `pnpm test:e2e`. 실패하면 `packages/web/test-results/`를 artifact로 올리면 트레이스를 볼 수 있다. 브라우저 캐시는 선택이다.

## 4. 코어의 공개 API와 다시 쓸 것

### 4.1 화면이 부르는 것 [읽기, 확인]

| 이름 | 꼴과 사실 |
| --- | --- |
| `findModels(fs, dir)` | `{ models: string[], issues: Issue[] }`. `models`는 코드 단위 순, 연 폴더가 모델 폴더면 `['']`. 점으로 시작하는 폴더와 `node_modules`에 들어가지 않고 깊이 3까지. `P02`를 `issues`로 낸다(`packages/core/src/project/find.ts:32`) |
| `loadModel(fs, dir)` | `{ model, issues, positions }`. 목록을 스스로 이름순으로 정렬한다(`load.ts`의 `filesUnder`). **`model.yaml`이 없으면 거부**(`FileNotFoundError`)하고 어댑터의 다른 실패도 거부한다. 목록에 있던 파일이 읽을 때 없으면 조용히 뺀다. 깨진 `model.yaml`이면 `manifest`가 없는 모델(`load.ts:94` 이하) |
| `validateModel(model, positions?)` | `Issue[]`(`validate/index.ts:59`) |
| `resolveType(model, attribute, dbms: string)` | `{ kind: 'physical', text, from, domain? }`, `{ kind: 'logical', type, from, domain? }`, `{ kind: 'none' }`. 안에서 던진 것은 `none`(`command/dictionary/naming.ts:161`). 예제 `order`의 `postgresql`: 번호 도메인 넷은 `physical bigint`, `ord_dtm`·`created_at`은 `logical datetime`, `total_amt`는 `logical decimal(15,2)` |
| `createMemoryFileSystem(files)` | 단위 시험의 바탕(`fs/memory.ts:22`) |
| `serializeModel(model)` | **`{ file, text }[]`**(`path`가 아니다. `model/serialize.ts:8`) |
| `importDdl(text, dialect, { modelId, modelName, subjectAreas })` | `{ model?, issues, counts }`. `subjectAreas: false`도 영역 `all`(`전체`) 하나와 `layouts/all.json`을 만든다(W2) |
| `FileNotFoundError`, `FileSystemAdapter`, `FileEntry`, `ReadonlyModel`, `Issue`, `Side`, `Scope`, `LayoutData` 등 | 타입은 모두 `@erdmaker/core`의 공개 이름이다(`packages/core/src/index.ts`) |
| `normalizePath`·`joinPath` | 공개가 아니다(스펙대로 어댑터가 제 것을 갖는다). 표본은 `packages/core/src/fs/path.test.ts`의 15줄 |

### 4.2 시험이 다시 쓸 것 [읽기]

| 파일 | 무엇 |
| --- | --- |
| `packages/core/src/testing/ddl-import/synthetic.ts` | `syntheticSchema(seed, count = 363, schemas: 1 \| 2 = 1)`, `syntheticDdl(schema, 'postgresql' \| 'mysql')`, `SYNTHETIC_SEED = 20261201`. 가져오는 것이 없다 |
| `packages/core/src/testing/example.ts` | `exampleFiles()`(Node 전용, 29 파일), `replaceOnce`, `exampleFileSystem()` |
| `packages/core/src/testing/recording-fs.ts` | 호출을 기록하고 실패를 넣는 어댑터(`Faults`). 미룬 약속 시험(부록 I.2)의 바탕으로 감쌀 수 있다 |
| `packages/core/src/fs/path.test.ts` | 정규화 표본(W14) |
| `packages/core/src/node/fs.ts:47-82` | Node 어댑터의 한도(4,096자, 32단, 255바이트, NUL)와 문구 |
| `packages/mcp/src/boundary.test.ts` | TypeScript 파서로 import를 세는 경계 검사. FR-19의 바탕 |
| `docs/reference/web-viewer-p4/canvas-perf/bench.mjs`, `trace.mjs` | AC-13의 입력과 `summarize` |
| `docs/reference/web-viewer-probe/scripts/drop.mjs`, `pwa.mjs` | CDP 끌어놓기와 오프라인 시작 |
| `docs/reference/web-viewer-analysis/web/e2e/support/` | 이번 시제품의 `drop.ts`, `static.ts` |

### 4.3 합성 모델의 수 [확인: `schema2.spec`]

| 변형 | 엔터티 | 관계 | 속성 | `schemas` | 영역·배치 | 파일 |
| --- | --- | --- | --- | --- | --- | --- |
| 스키마 하나, `subjectAreas: false` | 363 | 478 | 4,041 | 없음 | 1·1(`all`) | 844(878,048자) |
| 스키마 둘(AC-04), `false` | 363 | 478 | 4,041 | `app` 315, `ref` 48 | 1·1 | — |
| 스키마 둘, `true` | 363 | 478 | 4,041 | 같다 | 13·13 | — |

P4 스파이크의 합성 모델(관계 514, 컬럼 약 4,700)과 다르다. AC-13은 F07의 것으로 잰다.

## 5. 예제의 숫자 대조 [확인: `geo.mjs`, 코어로 계산]

| 스펙의 말 | 계산 | 판정 |
| --- | --- | --- |
| 파일 29, 속성 36, 문제 0, `findModels`가 `['']`, 배치 2, 주제영역 3(AC-01, 2장) | 같다 | 맞다 |
| 트리 `기준 정보`(`상품` order 1, `고객` order 없음), `거래`(`주문`)(AC-03) | `catalog`(order 1) → `party`(없음) | 맞다 |
| `sales` 상자 다섯 자리, `order` 너비 240(AC-01) | 배치 그대로 | 맞다 |
| 부록 E.4의 예: `address`(40, 320) 오른쪽, 부모 끝 (236, 380), 자식 끝 (520, `order`의 아래), 두 토막 | 높이(논리명·속성): `address` 129(줄 4), `order` 177(줄 6, `created_at` 빠짐). `address` 오른쪽 변 y 320~449에 380이 들고, `order` 아래 217. 길 (236, 380) → (520, 380) → (520, 217) | 맞다. 마지막 토막이 아래에서 위로 들어간다 |
| 부록 E.2의 `party` 격자 | `y2 = 40 + max(129, 81) + 80 = 249` | 맞다 |
| `order`의 키 수준 줄 넷(AC-19, S3) | `ord_no`, `cust_no`, `ship_addr_no`, `bill_addr_no`(논리·물리 같다) | 맞다 |
| 논리명의 `order`에 `created_at` 없음, 물리명에 `total_amt` 없음, 속성 표 일곱(AC-15, AC-19) | 같다 | 맞다 |
| `catalog`: 논리명에 `product_tag` 없고 `product_has_tag` 있음, 물리명은 반대(AC-18) | 엔터티 `scope: physical`, 관계 `scope: logical` | 맞다 |
| `party`에 서브타입 기호 하나와 선 셋(AC-18) | `customer_type`: 슈퍼타입 `customer`, 멤버 둘 | 맞다 |
| `sales`의 바깥 상자: `category`, `personal_customer`, `corporate_customer`, 논리명 `tag` / 물리명 `product_tag`(AC-20) | `category_classifies_product`, 서브타입, `product_has_tag`(논리), `product_tag_product`(물리). 물리명의 `tag`는 `product_tag_tag`로만 이어지는데 `product_tag`가 영역 밖이라 아니다 | 맞다 |
| 부록 B의 `party/table/order`(바깥 상자), `party/table/product`(아님), `table/order` → `sales`, `table/product_tag` → `catalog` | 관계로 따져 같다. "`E`가 든 첫 주제영역"은 영역의 `entities`만 센다(바깥 상자로 세면 `party`가 먼저라 `table/order`가 `party`로 간다) | 맞다. "든"의 뜻은 W16 |
| 바깥 상자의 `x`(E.3) | 영역 상자의 가장 오른쪽 916 + 144 = 1,060 | — |

## 6. 스펙 수정 제안

중요도: **차단**은 그대로 두면 스펙대로 짠 시험이 맞는 구현에서 실패한다. **주요**는 구현자가 동작을 지어내야 하거나 배포에서 틀린다. **경미**는 문장의 정확성.

| # | 중요도 | 자리 | 본 것 | 권고 |
| --- | --- | --- | --- | --- |
| W1 | 주요 | FR-20 성능, 7장 3 | FR-20이 `syntheticDdl('postgresql')`이라 적었는데 서명은 `syntheticDdl(syntheticSchema(SYNTHETIC_SEED), 'postgresql')`이다. 7장 3의 "안에서 `.js` 상대 경로를 가져온다"는 틀렸다(가져오는 것이 없다). 둘 다 Playwright에서 그대로 가져와진다 | 서명을 고치고 7장 3을 "확인됨"으로. `*.fixture.test.ts` 대안을 지운다 |
| W2 | 주요 | 결정 6의 이유, FR-20 성능, AC-13 | `importDdl(…, { subjectAreas: false })`(CLI `--no-subject-areas`)는 배치가 없는 모델이 아니라 영역 `all`(이름 `전체`) 하나와 `layouts/all.json`(F07 격자 좌표)을 만든다(ddl-import 스펙 결정 30, AC-09). 그래서 열면 기본 탭이 영역 `all`이고 자리는 배치 파일의 것이다. 또 트리에 화면의 "전체" 줄과 이름이 같은 영역 "전체"가 함께 보인다 | 결정 6의 "영역 초안을 끈 가져오기가 이 경우다"를 지운다. 성능 시험은 주소 `#/m/./all`로 **전체** 탭을 연다고 적는다(그 탭의 배치는 `subjectArea`가 없는 것이라 없고, 부록 E.2의 격자가 된다). 이름이 같은 두 줄은 8장 한계에 한 줄 |
| W3 | 주요 | FR-17 매니페스트, 7장 4, 결정 15 근처 | `id: "./"`는 출처의 `/`로 풀린다. `/erdmaker/`에 올리면 앱 ID가 `https://<host>/`라 같은 출처의 다른 앱과 겹친다. `id`를 빼면 `start_url`(`/erdmaker/`), `"/erdmaker/"`면 그것 | `id`를 뺀다(ID = `start_url` = 올린 경로). 아니면 릴리스 R에서 절대 경로로 정한다고 적는다. 설치한 뒤 바꾸면 다른 앱이 되므로 첫 배포 전에 정한다 |
| W4 | 차단 | AC-05의 대조, `pwa.spec` | SW가 페이지를 맡으면 매니페스트 링크를 뺀 페이지로의 탐색도 캐시한 `./`(매니페스트 있음)를 받아 `["in-incognito"]`만 나온다. `browser.newContext({ serviceWorkers: 'block' })`에서는 `["in-incognito", "no-manifest"]` | 대조 페이지는 SW를 막은 새 컨텍스트에서 연다고 적는다(그 컨텍스트에서도 본 페이지는 `in-incognito` 하나다) |
| W5 | 주요 | FR-17 `install`, AC-30, 부록 G.2 | 서버가 `Cache-Control: max-age=600`이면 `cache.addAll(목록)`이 HTTP 캐시의 옛 `example-shop.json`을 새 캐시에 담는다(실패를 재현). `new Request(경로, { cache: 'reload' })`로 받으면 통과. `vite preview`는 `no-cache`라 드러나지 않는다 | `install`은 목록을 `cache: 'reload'`로 받는다고 적는다. 부록 G.2의 정적 서버는 `Cache-Control: max-age=600`을 보낸다고 적어 이 회귀를 잡게 한다 |
| W6 | 주요 | FR-07 감시의 `errored` | 연 폴더가 지워지거나 옮겨지면 `disappeared ''` 다음 `errored`가 오고, 죽은 핸들에 다시 `observe`하면 `NotFoundError`다. 지금 문장("끊고 한 번 다시 걸어 보고, 안 되면 훑기로")대로면 잃은 폴더를 훑기로 바꾼다 | `errored`면 감시를 끊고 `probeRoot`를 먼저 본다: `alive`가 아니면 "폴더를 잃음"(감시 `off`), `alive`면 한 번 다시 걸고, 실패하면 훑기. 살아 있는 폴더의 `errored`는 자동화로 일으킬 수 없으므로 단위(가짜 감시)로만 본다고 적는다 |
| W7 | 경미 | FR-07 "문서가 다시 보이면/창이 초점을 얻으면", FR-20 훑기, AC-11, 부록 I.3 | 헤드리스 Chromium에서는 `bringToFront`, 수명 주기 얼리기 어느 것으로도 `visibilityState`가 바뀌지 않고 `visibilitychange`·`focus`·`blur`가 오지 않는다 | 그 신호와 "숨겨져 있으면 훑지 않는다"는 단위 시험(가짜 문서·시계)이 본다고 적는다. PW는 필요하면 합성 이벤트로만 |
| W8 | 주요 | FR-01 ESLint | `packages/web/**/*.{ts,tsx}`에 react-hooks 권장을 걸면 Playwright 픽스처의 `use(…)`가 `rules-of-hooks` 오류다. `public/sw.js`는 `no-undef` 19건 | 범위를 `packages/web/src/**/*.{ts,tsx}`로. `public/sw.js`에 서비스 워커 전역을 주는 블록을 더한다 |
| W9 | 경미 | FR-01 의존성과 TypeScript | `@testing-library/dom`이 목록에 없다(RTL 16·user-event 14의 peer). TS 6에서 `types: ["vite/client"]`가 없으면 `TS2882`(CSS 부수 효과 import)와 `import.meta.env` 오류. `DOM.Iterable`은 TS 6에서 `DOM`에 합쳐져 필요 없다 | devDependency에 `@testing-library/dom` `^10`, `tsconfig`에 `types: ["vite/client"]`. `DOM.Iterable` 문장은 "더하지 않는다(TS 6의 `DOM`에 들어 있다)"로 |
| W10 | 경미 | FR-01 스크립트·무시 목록, FR-20 | 루트 스크립트 `playwright test --project=e2e`는 설정을 루트에서 찾는다. 그러면 산출물이 루트의 `test-results/`에 생겨 무시 목록의 `packages/web/test-results/`와 어긋난다 | 설정을 `packages/web/playwright.config.ts`에 두고 루트 스크립트를 `playwright test -c packages/web --project=e2e`(`perf`도 같다)로 |
| W11 | 주요 | 부록 E.4의 2(붙는 점), 결정 19 | 꺾임점이 있는 선이 `n`에 드는지 정해지지 않았다. 빼고 읽으면 `address`의 오른쪽 변에 `order_ships_to` 하나라 (236, 385)에 붙고, `order_bills_to`의 (236, 380) → (520, 380)과 5 px 간격으로 x 236~308(72 px)을 나란히 간다(둘 다 점선 2px). 넣고 읽으면 `n = 2`라 `order_ships_to`가 (236, 406)이고 26 px 떨어진다 | 꺾임점이 있는 선도 변의 `n`과 차례에 들고(제 자리는 비워 둔다), 그 선만 꺾임점을 내린 점에 붙는다고 적는다. 부록 E.4의 예에 `order_ships_to`의 붙는 점 (236, 406)을 더한다 |
| W12 | 경미 | 부록 E.3 바깥 상자의 자리 | "아래로 48 간격"이 위끝 사이(틈 16)인지 상자 사이의 틈(위끝 사이 80)인지 둘로 읽힌다 | 식으로 적는다: `y_k = top + k × 80`(틈 48) |
| W13 | 경미 | 부록 E.4의 2 정렬 열쇠 | "(…, 관계 ID)"인데 서브타입 선에는 관계 ID가 없다. 예제 `sales`의 `customer` 아래 변에서 `customer_has_address`와 슈퍼타입 선이 상대 가운데 x 138로 같다 | 둘째 열쇠를 `view()`의 엣지 `id`(관계 ID나 `<서브타입 id>:super`)로 |
| W14 | 경미 | FR-19, FR-20 "경로 정규화(코어의 표본과 같은 답)" | 표본은 `packages/core/src/fs/path.test.ts`의 표이고 `normalizePath`는 `src/fs/path.ts`다. FR-19는 시험이 `packages/core/src/testing/`만 상대 경로로 가져온다고 한다 | 시험이 `packages/core/src/fs/path.ts`를 가져와 같은 입력에서 견준다고 허용하거나, 표본 15줄을 옮겨 적는다고 정한다 |
| W15 | 경미 | FR-08 기억, AC-29(나), 부록 I.2 G3·G4 | Node에도 happy-dom 21에도 `indexedDB`가 없다. "IndexedDB의 `state`에 A의 값이 적히지 않는다"를 단위로 보려면 대역이 필요하다 | 기억 쓰기를 `get`·`put` 두 메서드의 저장소 인터페이스로 받고 단위는 메모리 구현을, PW는 진짜 IndexedDB를 본다고 적는다(`fake-indexeddb`를 더하지 않는다) |
| W16 | 경미 | FR-14 드러내기 1번의 "`E`가 든 첫 주제영역" | 같은 줄의 "가진다"는 바깥 상자를 포함하는데 "든"은 영역의 `entities`만이다(부록 B의 `#/m/shop/table/order` → `sales`가 이 뜻일 때만 맞다. 바깥 상자로 세면 `party`가 먼저다) | "`E`를 `entities`에 둔 첫 주제영역"으로 |
| W17 | 경미 | 2장 "돌려 본 것", 7장 6·11, 결정 24 | 잰 값이 생겼다 | 브라우저 `loadModel` 363 테이블 2.24~2.44초(OPFS·진짜 폴더), 예제 78~90 ms, 훑기 예제 20~23 ms·844 파일 0.37~0.52초를 적고 7장 6·11을 닫는다 |

차단은 W4 하나다. 나머지는 계획 단계에서 권고안으로 정해도 되지만 W2·W3·W5·W6·W11은 시험의 기대값이나 배포 동작을 바꾸므로 스펙에 적는 편이 낫다.

## 7. 위험

- **새 버전과 HTTP 캐시**(W5): 고치지 않으면 GitHub Pages에서 새 빌드가 10분 동안 옛 예제를 새 캐시에 굳힌다. 다음 버전까지 그대로다. [확인]
- **363 테이블의 다시 읽기는 2.3~2.4초다.** "같으면 그대로"는 결과를 바꾸지 않을 뿐 읽기 비용은 매번 든다. 감시가 신호를 자주 내는 큰 프로젝트(편집기의 임시 파일)에서는 모으기(300 ms, 가장 길게 2초) 뒤 2.4초 읽기가 이어진다. 긴 작업은 없어서 화면이 멎지는 않는다. [확인]
- **파일을 하나씩 읽는다.** `loadModel`이 파일마다 `await`하므로 I/O가 2/3다. 어댑터에서 병렬로 미리 읽는 것은 코어를 바꾸지 않고 할 수 있지만 F09의 일이 아니다. [어림]
- **헤드리스의 한계**: 보임·초점 신호(W7), 살아 있는 폴더의 `errored`, 선택 창, 권한 프롬프트는 자동화로 볼 수 없다(사람 확인과 단위 대역의 몫). [확인]
- **서브타입 기호와 선의 겹침**: 예제 `sales`에서 기호(가운데 (138, 223), 밑줄 y 241·245)와 `customer_has_address`의 가운데 꺾임(y 약 245, x 105~138)이 겹친다. 배치 엔진 없는 길의 한계(8장)다. [계산]
- **처음 돈 Playwright 실행이 두 번 2.3분 걸렸다**(원인 모름. 다시 돌리면 3초). CI의 시간 한도를 넉넉히 둔다. [확인]
- **잠금 파일 크기**: react-hooks 7이 린트만을 위해 babel 열을 끌어온다(약 30개). 버전 6으로 낮추면 컴파일러 규칙이 빠진다. 스펙의 7.1.1을 그대로 권한다. [확인]

## 8. 확인하지 못한 것

- CI 러너의 설치 가능 검사(7장 5)와 CI의 `e2e` 작업 전체(GitHub Actions를 돌리지 않았다).
- 부록 E.4의 길 그대로(변 나누기, 선택 강조)의 363 테이블 비용. 굵기 2px만 보았다(7장 7).
- 실제 Chrome·Edge 정식판, 선택 창으로 고른 폴더의 권한 유지, 설치한 앱(부록 H의 몫).
- 다른 폴더를 연 뒤의 세대, `whenIdle()`, 주소, 드러내기 같은 앱 로직은 짜지 않았다(설계이고 단위 시험이 본다).
- 오프라인 시작은 이번에 다시 돌리지 않았다(점검 보고서 4절에서 확인됨).

## 9. 시제품 (올리지 않는다)

`docs/reference/web-viewer-analysis/`(git이 무시한다):

| 파일 | 무엇 |
| --- | --- |
| `web/` | 시제품 `packages/web`(의존성·`dist` 제외): `vite.config.ts`, `sw-build.ts`, `public/sw.js`, `tsconfig*.json`, `playwright.config.ts`, `src/`, `e2e/`(위 1장의 시험들과 `support/drop.ts`, `support/static.ts`) |
| `root-config.diff` | 루트 `package.json`, `vitest.config.ts`, `eslint.config.js`, `packages/web/package.json`의 바꿈 |
| `lock-delta.txt` | 잠금 파일에 더해진 이름@판 |
| `geo.mjs` | 예제의 높이·붙는 점·격자 계산(`node geo.mjs <예제 폴더>`, 코어의 `dist`가 풀리는 곳에서) |
| `edge7/` | 관계선 비용 측정 원본(`item7.jsonl`)과 굵기 인자를 더한 바꿈 |

## 10. Design Recommendation

**design_recommendation**: none

**Rationale**: 스펙이 화면 구역과 `data-testid`, 상태와 세대, 캔버스의 기하, 어댑터의 동작, 시험의 틀을 모두 정했고 Design System이 색과 크기를 정했다. 시제품에서 막힌 것은 6장의 문장 수정(차단 1)뿐이다. UX 시안 단계는 이미 지났다(Design System의 시안).

## 11. yyy-plan이 먼저 읽을 파일

| 파일 | 이유 | 우선 |
| --- | --- | --- |
| `docs/specs/web-viewer.md`, `docs/specs/web-viewer-appendix.md` | 권위. 6장 W4는 고친 뒤 읽는다 | 필수 |
| 이 보고서 3장과 6장 | 통합 사실과 스펙 수정 | 필수 |
| `packages/core/src/index.ts`, `packages/core/src/model/load.ts`(94행 이하), `packages/core/src/project/find.ts` | 부르는 공개 이름과 거부하는 경우 | 필수 |
| `vitest.config.ts`, `eslint.config.js`, `.github/workflows/ci.yml`, `.prettierignore`, `packages/web/package.json`·`tsconfig.json` | 고칠 설정 | 필수 |
| `docs/reference/web-viewer-analysis/web/`(`vite.config.ts`, `sw-build.ts`, `public/sw.js`, `e2e/support/`) | 돌려 본 설정과 도우미 | 권장 |
| `packages/core/src/node/fs.ts`(47~82행), `packages/core/src/fs/path.test.ts`, `packages/core/src/testing/ddl-import/synthetic.ts`, `packages/mcp/src/boundary.test.ts` | 어댑터의 한도, 정규화 표본, 큰 모델, 경계 검사의 틀 | 권장 |
| `docs/reference/web-viewer-p4/canvas-perf/bench.mjs`, `docs/reference/web-viewer-rf-edge-check/src/main.jsx`(296~370행) | AC-13의 측정과 관계선 층의 원형 | 권장 |
