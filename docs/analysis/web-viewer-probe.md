# F09 `web-viewer` 가능성 점검 (2026-12-02)

## 결론: PWA로 간다(go). `serve`로 바꿀 이유는 찾지 못했다

폴더 열기, 변경 감지, `.git`에서 `main` 읽기는 셋 다 막히지 않았다. 다만 스펙에 적어야 할 제약이 다섯 가지 있다.

1. **어댑터는 연 폴더 위로 올라가지 못한다.** 핸들에는 부모가 없어서 `..`로 갈 수 없다. 형식이 허용하는 `dictionaries: [../dictionary]`(모델 폴더 밖의 공용 사전)를 쓰려면 사용자가 **프로젝트 폴더(저장소 루트)**를 골라야 한다. 모델 폴더만 고르면 사전이 "없는 파일"이 된다.
2. **FileSystemObserver는 이벤트를 놓친다.** 새로 만든 폴더 안에 곧바로 생긴 파일은 알려 주지 않았다(Linux). 그래서 감지는 "다시 읽을 때라는 신호"로만 써야 한다. 기록을 모아 두었다가(debounce) 모델을 통째로 다시 읽는 방식이 안전하다. 콜백은 기록 하나마다 따로 불렸고, 앱이 직접 쓴 것도 돌아온다.
3. **E2E에서 진짜 폴더는 읽기 권한까지만 얻는다.** 폴더 선택 창은 자동화할 수 없지만, CDP 끌어놓기(drag-and-drop)로 진짜 폴더 핸들을 얻을 수 있었다. 권한은 읽기뿐이었고, 쓰기 권한 요청은 headless에서 거부되거나 답이 오지 않았다. 쓰기 흐름은 OPFS("예제 모델 열기")로 시험해야 한다.
4. **이 Chrome에서는 거의 모든 페이지가 설치 가능하다고 나온다.** 영속 프로필에서는 매니페스트가 없는 페이지도 설치 조건 오류가 없었다(Chrome의 "아무 사이트나 설치"). 의미 있는 자동 검사는 4절에 적은 조합 하나뿐이다.
5. **core의 Ajv는 실행 중에 `new Function`으로 스키마를 컴파일한다.** 엄격한 CSP(`unsafe-eval` 없음)를 걸면 core가 돌지 않는다. GitHub Pages는 CSP를 걸지 않으므로 지금은 문제가 없다. CSP를 걸 거라면 Ajv standalone으로 미리 컴파일하는 작업이 필요하다.

## 환경

- **브라우저**: Playwright 1.65.2가 받는 Chrome for Testing **159.0.8154.6**(revision 1255)이다. 처음 깔려 있던 147.0.7727.15는 새로 설치할 때 지워졌다. 159는 오늘의 stable보다 앞선 채널일 수 있다. 실제 Chrome/Edge stable에서는 돌리지 않았다.
- **OS**: WSL2 Linux 6.18, 파일 시스템은 ext4다. headed 실행은 WSLg로 됐다.
- **도구**: Vite 7.3.8 개발 서버(localhost:4399), `vite preview`(localhost:4398), playwright-core 1.65.2.
- **core**: `packages/core/dist/index.js`를 alias로 그대로 가져왔다. 저장소는 고치지 않았다.
- **기계 부하**: 다른 측정 작업과 겹친 기계라 시간 값은 참고용이다.

## 점검용 파일과 실행 방법

위치는 `docs/reference/web-viewer-probe/`이다.

| 파일                                                                        | 하는 일                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`, `node_modules/`                                             | vite 7.3.8, playwright-core 1.65.2, isomorphic-git 1.44.20, yaml 2.9.1, ajv 8.20.0, buffer 6.0.3                                                                                                                                |
| `vite.config.js`                                                            | `@erdmaker/core`를 저장소의 `packages/core/dist/index.js`로 alias한다. 저장소 폴더 읽기를 허용한다                                                                                                                              |
| `index.html`                                                                | 매니페스트 링크, SW 등록, `#hash`를 화면에 찍기, `src/main.js`·`src/git.js` 로드                                                                                                                                                |
| `src/browser-fs.js`                                                         | **어댑터 시제품** `createHandleFileSystem(handle)`: `FileSystemAdapter` 네 메서드를 `FileSystemDirectoryHandle` 위에 구현한다                                                                                                   |
| `src/main.js`                                                               | `window.probe`: `ua()`, `features()`(API 유무), `core()`(shop을 OPFS에 복사하고 `findModels`·`loadModel`·`validateProject`를 실행), `adapterEdges()`(경계 동작), `observe()`(OPFS에서 FileSystemObserver 기록 수집)             |
| `src/git.js`                                                                | `handleFs(handle)`: isomorphic-git용 읽기 전용 fs 셈. `window.probeGit()`는 `.git`을 OPFS에 복사한 뒤 `resolveRef`·`readBlob`·`log`·`listFiles`와 전체 읽기를 잰다. `window.probeGitWalk()`는 `git.walk`로 `main` 전체를 읽는다 |
| `src/buffer-shim.js`                                                        | `globalThis.Buffer`에 `buffer` 패키지를 넣는다(isomorphic-git에 필요)                                                                                                                                                           |
| `src/core-only.js`, `src/core-all.js`, `src/git-only.js`                    | 번들 크기를 재기 위한 진입점                                                                                                                                                                                                    |
| `public/manifest.webmanifest`, `public/icon-192.png`, `public/icon-512.png` | PWA 매니페스트와 아이콘                                                                                                                                                                                                         |
| `public/sw.js`                                                              | 손으로 쓴 SW: `precache.json`의 목록을 미리 캐시하고, 캐시를 먼저 보며(`ignoreVary`), 탐색 요청은 `/`로 돌린다                                                                                                                  |
| `public/shop.json`, `public/gitdir.json`                                    | `scripts/gen.mjs`가 만든 fixture: shop 예제와 실험 저장소의 `.git`을 `{경로: base64}`로 담는다                                                                                                                                  |
| `gitrepo/`                                                                  | 실험 git 저장소: 커밋 `one` 뒤 `git gc`(pack), `two`·`three`는 느슨한 객체, `feature` 브랜치                                                                                                                                    |
| `realdir/`                                                                  | 진짜 폴더 시험용 `gitrepo` 사본(감시, 링크, 권한 시험)                                                                                                                                                                          |
| `big/`                                                                      | 폴링 시험용 파일 764개 폴더                                                                                                                                                                                                     |
| `scripts/gen.mjs`                                                           | `node scripts/gen.mjs <폴더> <출력.json>`: 폴더를 JSON fixture로 만든다                                                                                                                                                         |
| `scripts/icon.mjs`                                                          | 단색 PNG 아이콘 두 개를 만든다                                                                                                                                                                                                  |
| `scripts/run.mjs`                                                           | `node scripts/run.mjs http://localhost:4399/ '<식>' …`: 페이지를 열고 식마다 결과 JSON을 찍는다. 예: `'probe.core()' 'probe.adapterEdges()' 'probe.observe()' 'probeGit()' 'probeGitWalk()'`                                    |
| `scripts/picker.mjs`, `scripts/picker2.mjs`                                 | `showDirectoryPicker` 자동화 시험(Playwright `filechooser`, CDP 가로채기 유무)                                                                                                                                                  |
| `scripts/drop.mjs`                                                          | CDP `Input.dispatchDragEvent`로 진짜 폴더를 끌어놓아 핸들, 권한, 쓰기를 확인한다                                                                                                                                                |
| `scripts/observe-real.mjs`                                                  | 끌어놓은 진짜 폴더(`realdir`)를 감시하고, Node에서 파일과 git 조작을 하며 기록을 찍는다                                                                                                                                         |
| `scripts/symlink.mjs`                                                       | 진짜 폴더에서 심볼릭 링크와 FIFO가 어떻게 보이는지 확인한다                                                                                                                                                                     |
| `scripts/poll.mjs`                                                          | `big/`(764 파일) 폴링 비용을 잰다                                                                                                                                                                                               |
| `scripts/persist.mjs`                                                       | 영속 프로필에서 핸들을 IndexedDB에 저장한 뒤, 새로고침과 브라우저 재시작 후의 권한을 확인한다                                                                                                                                   |
| `scripts/pwa.mjs`                                                           | `vite preview`에서 설치 조건, 캐시 목록, `setOffline` 뒤 새 페이지·hash 주소·core 실행·새로고침을 확인한다                                                                                                                      |
| `scripts/pwa2.mjs`                                                          | 서버를 죽인 뒤(`PREVIEW_PID`) 오프라인 시작을 확인한다                                                                                                                                                                          |
| `scripts/inst.mjs`, `scripts/inst2.mjs`, `scripts/inst3.mjs`                | 실행 방식(headless shell, 새 headless, headed, 영속 프로필)별 `Page.getInstallabilityErrors`와 `beforeinstallprompt` 비교. `inst2.mjs <headless\|headed> [chromium] [/경로,…]`                                                  |

실행 순서는 다음과 같다. 개발 서버는 끝낼 때 껐다.

```bash
cd <probe>
npx vite --port 4399 --strictPort &                         # run/picker/drop/observe-real/symlink/poll/persist
node scripts/run.mjs http://localhost:4399/ 'probe.core()'
npx vite build    # 그다음 dist/precache.json을 만든다(산출물 목록 + "/shop.json"; 만드는 줄은 아래)
node node_modules/vite/bin/vite.js preview --port 4398 --strictPort & PID=$!
node scripts/pwa.mjs; PREVIEW_PID=$PID node scripts/pwa2.mjs
node scripts/inst2.mjs headless chromium                    # 의미 있는 설치 조건 검사
```

`precache.json`을 만든 방법은 이렇다. `dist`의 파일 목록(json과 sw.js를 빼고, `/index.html`은 `/`로)에 `/shop.json`을 더했다. dist에 손으로 넣은 `bad.html`, `bad.webmanifest`, `none.html`, `nosw.html`은 설치 조건 비교용이다.

---

## 1. `FileSystemAdapter`를 핸들 위에 구현하기

### 돌려 보고 본 것

`src/browser-fs.js`에 메서드 네 개(`readText`, `writeText`, `list`, `remove`)를 `FileSystemDirectoryHandle` 위에 구현했다.

- 쓰기는 `createWritable()`로 쓰고 `close()`로 끝낸다.
- 오류는 `NotFoundError`, `TypeMismatchError`, `TypeError`(허용되지 않는 이름)를 `FileNotFoundError`로 바꾼다.

shop 예제를 OPFS `proj/models/shop/`에 복사하고 브라우저에서 core를 돌렸다(`probe.core()`).

```
copiedFiles 29, ms: copy 99, findModels 16, loadModel 239, validateProject 168
found.models ["models/shop"], issues []
counts: entities 10, relationships 11, subtypes 1, subjectAreas 3, layouts 2, words 5, terms 4, domains 8, issues 0
projectIssues 0
```

모델 폴더 자체를 루트로 연 경우(`loadModel(fs, '')`)도 이슈가 0이었다. shop은 사전을 모델 안의 `dictionary/`에 둔다.

`features()` 결과는 다음과 같다.

```
showDirectoryPicker true, FileSystemObserver true, storage.getDirectory true,
FileSystemFileHandle.prototype.move true, FileSystemDirectoryHandle.prototype.move false,
queryPermission true, remove true, DataTransferItem.getAsFileSystemHandle true, isSecureContext true
```

OPFS에서 본 경계 동작(`probe.adapterEdges()`)은 다음과 같다.

| 경우                                                 | 결과                                                                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| CRLF, 한글, 끝 줄바꿈 없는 글의 왕복                 | 같다                                                                                                    |
| 없는 파일, 폴더 읽기, 파일을 지나는 경로, `../x.txt` | 모두 `FileNotFoundError`                                                                                |
| 없는 폴더나 파일을 `list`                            | `[]`                                                                                                    |
| 폴더를 `remove`                                      | 거부한다. 어댑터가 종류를 먼저 확인하기 때문이다. 확인 없이 `removeEntry`를 부르면 빈 폴더는 지워진다   |
| 폴더 위에 쓰기, 파일을 지나 쓰기                     | `TypeMismatchError`(DOMException)로 거부                                                                |
| 이름 `..`, `a/b`, `a\b`, `''`                        | `TypeError: … Name is not allowed.`                                                                     |
| 이름에 NUL(`x\0y`)                                   | **OPFS는 받아들인다**                                                                                   |
| 300자 이름                                           | **OPFS는 받아들인다**(가상 파일 시스템이다). 255자도 된다                                               |
| `Case.txt`로 쓰고 `case.txt`로 읽기                  | 없음. OPFS는 대소문자를 구분한다                                                                        |
| 목록 순서                                            | 정렬되지 않는다. `zeta, alpha, Mid, 10, 9, 가` 순서로 만들었는데 `가, zeta, alpha, Mid, 9, 10`이 나왔다 |
| `File`이 주는 값                                     | `size`, `lastModified`, `type`뿐이다(ino, mode, ctime 없음)                                             |
| `FileSystemFileHandle.move()`                        | 이름 바꾸기와 다른 폴더로 옮기기 모두 된다. 폴더 핸들에는 `move`가 없다                                 |
| `resolve()`                                          | `["ord","alpha.y"]`                                                                                     |

진짜 폴더에서는 CDP 끌어놓기로 얻은 핸들(2절)로 `scripts/symlink.mjs`를 돌렸다.

```
{"list":[".git:directory","fifo:file","note.txt:file","shop:directory"],
 "getLinkDir":"NotFoundError","getLinkFile":"NotFoundError","fifo":"file"}
```

- **심볼릭 링크**(폴더 링크, 파일 링크, 깨진 링크)는 목록에 아예 나오지 않고, 이름으로 열어도 `NotFoundError`다. Node 어댑터가 링크를 따라가지 않도록 맞춘 설계와 같다.
- **FIFO**는 `kind: "file"`로 보인다. Node 어댑터는 FIFO를 없는 것으로 보지만 브라우저는 그렇지 않다. 읽으면 막힐 수 있다(읽어 보지는 않았다).

### 번들 크기(esbuild minify, gzip -9)

| 가져온 것                                           | 원본   | gzip   |
| --------------------------------------------------- | ------ | ------ |
| core의 `loadModel`·`validateProject`·`findModels`만 | 301 KB | 91 KB  |
| core 전체(`export *`)                               | 512 KB | 159 KB |

앞 줄의 구성은 ajv 115 KB, yaml 98 KB, core 68 KB, fast-uri 18 KB다. 번들에 `new Function`이 하나 있다(Ajv. 결론 5번).

### Node 어댑터와 대응되지 않는 것(스펙에 적을 것)

- **`..`**: 핸들에는 부모가 없다(결론 1번). 시제품에서는 읽기는 없음, 목록은 `[]`, 쓰기는 `TypeError`로 처리했다.
- **이름 제약이 Node와 다르다.** OPFS는 NUL과 255바이트를 넘는 이름을 받는다. Node처럼 "있을 수 없는 경로"로 보려면 어댑터가 직접 검사해야 한다. 진짜 폴더에서 그런 이름이 어떻게 되는지는 시험하지 않았다.
- **대소문자**: OPFS와 Linux는 구분한다. Windows와 macOS의 진짜 폴더는 보통 구분하지 않는다.
- **목록 순서**는 보장되지 않는다. shop의 결과는 같았지만, core가 순서에 기대지 않는지 확인해야 한다.
- **쓰기는 원자적이다.** `createWritable()`은 임시 파일에 쓰고 `close()` 때 옮긴다. 진짜 폴더에서는 Chromium이 옆에 `<이름>.crswap`을 만든다고 알려져 있다(읽은 것이다. 진짜 폴더의 쓰기 권한을 받지 못해 보지 못했다). 다른 감시자나 `git status`에 잠깐 보일 수 있다.
- **링크와 FIFO**: 링크는 브라우저가 숨긴다. FIFO는 어댑터가 막을 수단이 없다(`size`나 `type`으로 가릴 수 있는지는 시험하지 않았다).

---

## 2. FileSystemObserver

### 읽은 것

- **출시**: chromestatus 4622243656630272 "FileSystemObserver interface"는 **데스크톱 Chrome 133부터 기본으로 켜져 있다**. origin trial은 129~134였고 Android에는 없다. Edge는 Chromium을 따른다. Firefox와 Safari에는 없다.
- **기록 종류**:
  - `appeared`, `disappeared`, `modified`
  - `moved`: `relativePathMovedFrom`이 함께 온다
  - `unknown`: 놓친 것이 있으니 다시 훑으라는 뜻이다
  - `errored`: 관찰이 끝났다는 뜻이다. 출처별 한도에 닿았거나, 루트가 지워지거나 옮겨졌거나, 권한이 회수됐을 때 온다
- **범위**: `{recursive: true}`면 하위 폴더까지 본다. OPFS와 고른 폴더 둘 다 대상이다. 출처별 관찰 한도는 OS가 정하며 미리 알 수 없다. 해제는 `disconnect()`뿐이다(`unobserve` 없음).
- **OS 차이**:
  - Windows에서는 폴더 사이의 이동이 `moved`가 아니라 `disappeared`와 `appeared`로 온다.
  - OS에 따라 하위 폴더의 변경이 `unknown` 하나로만 올 수 있다.
  - Linux와 macOS에 대한 별도 설명은 없다.

### 돌려 보고 본 것: OPFS(`probe.observe()`)

| 단계                     | 받은 기록                                                                    |
| ------------------------ | ---------------------------------------------------------------------------- |
| 새 파일 쓰기             | `appeared file m/entities/b.yaml`, 이어서 같은 경로에 `modified`             |
| 고쳐 쓰기                | `modified file m/entities/a.yaml`                                            |
| 지우기                   | `disappeared m/entities/b.yaml`(`changedHandle.kind`가 없다)                 |
| `move('a2.yaml')`        | `moved file m/entities/a2.yaml`, from `m/entities/a.yaml`                    |
| 다른 폴더로 move         | `moved file m/moved.yaml`, from `m/entities/a2.yaml`                         |
| 폴더 만들기              | `appeared directory newdir`                                                  |
| `removeEntry(recursive)` | 안쪽부터 `disappeared` 넷: `m/moved.yaml`, `m/model.yaml`, `m/entities`, `m` |
| 파일 10개 연속 쓰기      | `appeared directory burst`, 그 뒤 `appeared`와 `modified` 짝이 10개          |
| 재귀 아닌 관찰           | `top.txt`(appeared, modified)는 받았고 `burst/deep.txt`는 받지 않았다        |
| 파일 핸들 관찰           | 된다. `modified`, path `''`, root `top.txt`                                  |

- **콜백이 기록 하나마다 한 번씩 불렸다.** 이 실행 전체에서 콜백 36번에 기록 36개였다.
- 앱이 직접 쓴 것도 기록으로 돌아온다. 자기가 쓴 것을 걸러 내거나, 다시 읽은 결과가 같으면 무시해야 한다.

### 돌려 보고 본 것: 진짜 Linux 폴더(`scripts/observe-real.mjs`)

핸들은 CDP `Input.dispatchDragEvent`에 `data.files: ['<절대 경로>']`를 주어 얻었다. `drop`에서 `getAsFileSystemHandle()`이 진짜 `FileSystemDirectoryHandle`을 돌려준다. 권한은 `read=granted`, `readwrite=denied`였고, 관찰은 읽기 권한만으로 됐다. 파일 변경은 Node에서 직접 했다. 출력은 `단계 | 콜백 번호 | 종류 | kind | 경로 | from`이다.

```
create | 1 | appeared | file | shop/entities/new.yaml |
create | 2 | modified | file | shop/entities/new.yaml |
modify | 3 | modified | file | shop/entities/new.yaml |
delete | 4 | disappeared |  | shop/entities/new.yaml |
rename | 5 | moved | file | shop/entities/tag2.yaml | shop/entities/tag.yaml
atomicSave | 6 | appeared | file | shop/entities/.order.yaml.swp |
atomicSave | 7 | modified | file | shop/entities/.order.yaml.swp |
atomicSave | 8 | appeared | file | shop/entities/order.yaml.tmp |
atomicSave | 9 | modified | file | shop/entities/order.yaml.tmp |
atomicSave | 10 | moved | file | shop/entities/order.yaml | shop/entities/order.yaml.tmp
atomicSave | 11 | disappeared |  | shop/entities/.order.yaml.swp |
mkdirNested | 12 | appeared | directory | shop/x |
mkdirNested | 13 | appeared | directory | shop/x/y |          ← x/y/z.yaml은 오지 않았다
gitCheckoutDot | 14 | appeared | file | .git/index.lock |
gitCheckoutDot | 15 | disappeared |  | shop/entities/order.yaml |
gitCheckoutDot | 16 | appeared | file | shop/entities/order.yaml |
gitCheckoutDot | 17 | modified | file | shop/entities/order.yaml |
gitCheckoutDot | 18 | appeared | file | shop/entities/tag.yaml |
gitCheckoutDot | 19 | modified | file | shop/entities/tag.yaml |
gitCheckoutDot | 20 | modified | file | .git/index.lock |
gitCheckoutDot | 21 | moved | file | .git/index | .git/index.lock
gitCheckoutDot | 22 | disappeared |  | shop/entities/tag2.yaml |
gitCheckoutDot | 23 | disappeared |  | shop/x/y/z.yaml |
gitCheckoutDot | 24 | disappeared |  | shop/x/y |
gitCheckoutDot | 25 | disappeared |  | shop/x |
gitCheckoutBranch | 26 | appeared | file | .git/index.lock |
gitCheckoutBranch | 27 | disappeared |  | note.txt |
gitCheckoutBranch | 28 | appeared | file | note.txt |
gitCheckoutBranch | 29 | modified | file | note.txt |
gitCheckoutBranch | 30 | modified | file | .git/index.lock |
gitCheckoutBranch | 31 | moved | file | .git/index | .git/index.lock
gitCheckoutBranch | 32 | appeared | file | .git/HEAD.lock |
gitCheckoutBranch | 33 | modified | file | .git/logs/HEAD |
gitCheckoutBranch | 34 | modified | file | .git/HEAD.lock |
gitCheckoutBranch | 35 | moved | file | .git/HEAD | .git/HEAD.lock
gitCheckoutMain | 36~45 | (gitCheckoutBranch와 같은 꼴)
gitCommit | 46 | modified | file | note.txt |
gitCommit | 47 | appeared | file | .git/index.lock |
gitCommit | 48 | appeared | directory | .git/objects/41 |     ← 그 안의 객체 파일은 오지 않았다
gitCommit | 49 | modified | file | .git/index.lock |
gitCommit | 50 | modified | file | .git/COMMIT_EDITMSG |
gitCommit | 51 | appeared | directory | .git/objects/39 |
gitCommit | 52~57 | HEAD.lock, refs/heads/main.lock, logs/HEAD, logs/refs/heads/main
gitCommit | 58 | moved | file | .git/refs/heads/main | .git/refs/heads/main.lock
gitCommit | 59 | disappeared |  | .git/HEAD.lock |
gitCommit | 60 | moved | file | .git/index | .git/index.lock
gitCommit | 61~63 | .git/objects/maintenance.lock appeared, modified, disappeared
```

여기서 알게 된 것:

- **편집기식 원자 저장**(임시 파일에 쓰고 rename)은 대상이 원래 이름인 `moved`로 온다. 임시 파일과 스왑 파일의 기록이 섞여 온다.
- **새 폴더 안의 파일을 놓친다**(`z.yaml`, `.git/objects/41/*`). inotify가 새 폴더에 감시를 붙이기 전에 생긴 파일이다. `unknown` 기록도 오지 않았다. 그래서 `appeared directory`를 받으면 그 폴더를 다시 훑어야 한다.
- **`.git` 아래 기록이 많다.** 걸러 내야 한다.
- **`git checkout`은 파일을 지우고 다시 만든다**(`disappeared` 뒤 `appeared`). 몰아서 다시 읽는 debounce가 필요하다.
- macOS와 Windows에서는 돌려 보지 않았다.

### 무엇을 자동화할 수 있나(돌려 본 것)

| 방법                                                            | 결과                                                                                                                                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Playwright `filechooser` 이벤트(`scripts/picker.mjs`)           | 이벤트가 오지 않는다. `showDirectoryPicker`는 `AbortError: … Intercepted by Page.setInterceptFileChooserDialog().`로 끝난다                                                                 |
| CDP `Page.setInterceptFileChooserDialog`(`scripts/picker2.mjs`) | `Page.fileChooserOpened {"mode":"selectSingle"}`은 오지만 `backendNodeId`가 없어 답할 방법이 없다. 결과는 AbortError                                                                        |
| 가로채지 않음(headless)                                         | `AbortError: … The user aborted a request.`                                                                                                                                                 |
| **CDP `Input.dispatchDragEvent` + `files`**(`scripts/drop.mjs`) | **진짜 폴더 핸들을 얻는다.** `entries:["m"]`, `read=granted`, `rw=denied`, 첫 줄 읽기 성공. `requestPermission({mode:'readwrite'})`는 `denied`, `getFileHandle(create)`는 `NotAllowedError` |

정리하면 E2E가 진짜 폴더로 할 수 있는 것은 읽기, 외부 변경 감지, IndexedDB 저장까지다. 쓰기와 권한 대화 상자는 자동화할 수 없다. 그래서 수용 기준대로 "예제 모델 열기"(OPFS)가 E2E의 길이다. 끌어놓아 열기를 F09에 넣을지(사용자에게도 쓸모가 있다)는 스펙에서 정할 일이다.

### 감시가 없을 때의 폴링 비용(`scripts/poll.mjs`, 돌려 본 것)

진짜 폴더 `big/`(엔터티 363, 관계 400, model.yaml, 모두 764 파일)를 훑으며 파일마다 `getFile()`의 `size`와 `lastModified`를 모았다.

```
{"files":764,"pollMs":[383,368,366,370,362],"readAllMs":896}
```

한 번 훑는 데 약 370 ms, 내용까지 모두 읽으면 896 ms였다(WSL2, 다른 작업과 겹친 상태). 2~5초 간격의 폴링은 가능하지만 공짜는 아니다. 감시가 있으면 `unknown`이나 `appeared directory`를 받았을 때만 다시 훑기를 권한다.

---

## 3. 핸들 기억하기와 권한 다시 받기

### 돌려 보고 본 것(`scripts/persist.mjs`, 새 headless, 영속 프로필, 끌어놓은 핸들)

```
1 dropped+stored: realdir read=granted
2 after reload: FileSystemDirectoryHandle realdir read=prompt rw=prompt
2b request without gesture: no answer in 3s
3 after browser restart: realdir read=prompt list="NotAllowedError"
3b request with click (headless): undefined (3초 안에 답이 없음)
```

- 핸들은 IndexedDB에 저장되고 브라우저를 다시 띄워도 남는다.
- 끌어놓은 핸들은 새로고침만 해도 권한이 `prompt`로 돌아갔다. 문서는 피커로 얻은 핸들이 새로고침으로는 프롬프트를 띄우지 않는다고 한다. 피커를 자동화할 수 없어 차이를 확인하지 못했다.
- headless에서는 `requestPermission`이 사용자 동작이 있든 없든 답을 주지 않았다(대화 상자를 띄울 곳이 없다).
- 처음 실행에서는 시간 제한 없이 기다리다 120초 시간 초과로 멈췄다. 그래서 3초 race를 넣었다.

### 읽은 것(Chrome 블로그 "Persistent permissions for the File System Access API")

- Chrome 122부터 동작한다. Chrome 120에서는 플래그 두 개(`file-system-access-persistent-permission`, `one-time-permission`)를 켜야 했다.
- **다시 방문**: IndexedDB에 핸들을 저장해 두고 다음 방문에 `requestPermission()`을 부르면 세 갈래 프롬프트가 뜬다. 선택지는 "이번만 허용", "방문할 때마다 허용", "허용 안 함"이다. 프롬프트에는 앞서 접근했던 핸들이 모두 나온다. 세 번 넘게 닫거나 거부하면 예전 프롬프트로 돌아간다.
- **자동 회수**: 탭이 오래 백그라운드에 있어 권한이 자동으로 회수된 뒤 `requestPermission()`을 불러도 세 갈래 프롬프트가 뜬다.
- **설치한 앱**: 한 번 허락하면 권한이 자동으로 유지되고 세 갈래 프롬프트가 뜨지 않는다.
- **유지 기간**: 권한은 그 출처의 마지막 탭을 닫을 때까지 유지된다. 새로고침으로는 프롬프트가 뜨지 않는다.

### 다시 열 때 사용자가 보는 것(문서를 바탕으로 한 판단)

- **설치하지 않았으면**: "폴더 다시 열기" 버튼을 눌러야 한다(사용자 동작 필요). 그 뒤 세 갈래 프롬프트가 뜬다. "방문할 때마다 허용"을 고르면 그 뒤로는 묻지 않는다.
- **설치했으면**: 처음 한 번 허락한 뒤로는 프롬프트가 없다.
- **화면이 할 일**: `queryPermission`이 `prompt`이면 그 버튼을 보여 줘야 한다. 사용자 동작 없이 부른 `requestPermission`은 이 실행에서 답이 오지 않았다.

---

## 4. PWA: 설치 가능과 오프라인 시작

### 돌려 보고 본 것

시험한 매니페스트는 `name`, `short_name`, `start_url "/"`, `scope "/"`, `id "/"`, `display "standalone"`, 192·512 PNG 아이콘을 갖췄다.

**설치 조건**: 실행 방식마다 `Page.getInstallabilityErrors` 결과가 달랐다(`scripts/inst*.mjs`).

| 실행 방식                                           | 좋은 매니페스트                 | display `browser`, 아이콘 없음                                                                                     | 매니페스트 없음               |
| --------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------- |
| Playwright 기본 headless(headless shell)            | `[]`                            | `[]`                                                                                                               | `[]`(검사를 하지 않는다)      |
| 새 headless(`channel:'chromium'`) + 비영속 컨텍스트 | `in-incognito`만                | `in-incognito`, `manifest-display-not-supported`, `manifest-missing-suitable-icon`(144), `no-acceptable-icon`(144) | `in-incognito`, `no-manifest` |
| headed + 비영속                                     | 위와 같다                       | 위와 같다                                                                                                          | 위와 같다                     |
| 영속 프로필(headless, headed 모두)                  | `[]`, `beforeinstallprompt` 1번 | `[]`, 1번                                                                                                          | `[]`, 1번                     |

- **자동 검사 방법**: `channel:'chromium'`과 비영속 컨텍스트를 쓰고, 오류가 `in-incognito` 하나뿐이면 통과로 본다. 영속 프로필에서는 매니페스트가 없어도 통과한다.
- **서비스 워커는 설치 조건이 아니었다.** 매니페스트만 있고 SW가 없는 페이지(`/nosw.html`)도 오류가 `in-incognito` 하나였다.
- `Page.getAppManifest`의 `errors`는 세 경우 모두 0개였다.

**오프라인 시작**: 손으로 쓴 SW로 확인했다.

- 서버를 죽인 경우(`scripts/pwa2.mjs`): `server down` 상태에서 `/#/m/shop/table/order`를 열었다. 결과는 status 200, hash `#/m/shop/table/order`였고, OPFS에 복사한 core도 정상이었다.

  ```
  core offline: [{"dir":"models/shop","entities":10,"relationships":11,"subtypes":1,"subjectAreas":3,"layouts":2,"words":5,"terms":4,"domains":8,"issues":0}]
  ```

- Playwright `context.setOffline(true)`(`scripts/pwa.mjs`): 새 페이지가 200, hash가 그대로, `controller: true`였다. core 결과가 같았고 `offline reload ok`였다. CI에서 이 방법을 쓸 수 있다.
- **함정 하나**: 처음에는 오프라인에서 JS 세 개가 `net::ERR_FAILED`로 뜨지 않았다. 캐시에는 들어 있었다. 원인은 이렇다. Vite가 `<script type="module" crossorigin>`을 넣어 요청에 `Origin` 헤더가 붙는데, 서버는 `Vary: Origin`을 보낸다. 그러면 `cache.match(req)`가 일치하지 않는다. `cache.match(req, { ignoreVary: true })`로 고쳤다.
- 예제 모델(`shop.json`)도 미리 캐시할 목록에 넣어야 오프라인에서 "예제 모델 열기"가 된다.

### 읽은 것

- **web.dev "install criteria"**: HTTPS, `name` 또는 `short_name`, 192·512 아이콘, `start_url`, `display`(`fullscreen`, `standalone`, `minimal-ui`, `window-controls-overlay` 가운데 하나), `prefer_related_applications`가 없거나 false. 사용자 참여(클릭 한 번과 30초)도 필요하다. 조건을 채우지 않아도 메뉴에서 설치할 수 있다고 적혀 있다.
- **Chrome 블로그 "Revisiting Chrome's installability criteria"**: SW fetch 핸들러 조건은 메뉴 설치에서 빠졌다(데스크톱 112, 모바일 108). 자동 설치 프롬프트에는 남아 있다고 적혀 있지만 오래된 글일 수 있다.
- **localhost**: 보안 컨텍스트라 HTTPS 없이 된다. 이 실행에서도 `isSecureContext: true`였다.
- **vite-plugin-pwa 2.0.0**: MIT, 2026-10-03 배포다. peer는 `vite ^3 … ^8`, `workbox-build`·`workbox-window ^7.4.1`(MIT, 2026-05-04)이다. 1.3.0이 2026-05, 2.0.0이 2026-10에 나왔으니 유지보수되고 있다.

### 권고(판단)

SW가 할 일은 미리 캐시해 두고 캐시를 먼저 보는 것뿐이라, 손으로 써도 약 40줄이다. vite-plugin-pwa(`generateSW`)는 산출물 목록 만들기와 업데이트 흐름(새 버전 알림)을 덜어 준다. 어느 쪽이든 막히는 것은 없다.

---

## 5. isomorphic-git으로 `main` 읽기

### 돌려 보고 본 것

- **실험 저장소**: 커밋 `one`(shop 전체) 뒤 `git gc`를 돌렸다(pack 1개, 객체 38개). 이어서 커밋 `two`(model.yaml 끝에 `# changed`)와 `three`(note.txt)를 느슨한 객체 10개로 남겼고, `feature` 브랜치를 하나 더 만들었다. 이 `.git`을 OPFS `repo/.git`에 복사했다.
- **fs 셈**: 핸들 위에 읽기 전용 `fs.promises`(`readFile`, `readdir`, `stat`, `lstat`)를 약 70줄로 직접 썼다(`src/git.js`의 `handleFs`).
- **`Buffer` 문제**: 첫 실행이 `[pageerror] Cannot read properties of undefined (reading 'from')`로 실패했다. Vite도 `Module "buffer" has been externalized for browser compatibility` 경고를 냈다. isomorphic-git 1.44.20이 쓰는 `safe-buffer`가 `require('buffer')`를 부르기 때문이다. `buffer@6.0.3`(MIT)을 설치하고 `globalThis.Buffer`에 넣으니 됐다.

`probeGit()` 결과(두 번 실행):

```
oid b177e4e750e557bccbdc5f3467d90751ba21ee69, branch "main"
readBlob(main, shop/model.yaml) 끝 줄 "# changed"   (느슨한 객체)   11.4~18.4 ms
readBlob(main, shop/entities/order.yaml) 1591 B     (pack)          20.8~22.1 ms
resolveRef 13.6~15.3 ms
log ["three","two","one"], listFiles 30개, 둘 합쳐                  62 ms
파일 30개(12,994 B)를 readBlob로 하나씩                             594~626 ms (cache {}를 주면 414 ms)
fs 호출 수: readFile 320, readdir 65, stat 36
```

`probeGitWalk()`로 `git.walk(TREE main)` 한 번에 30개 전부를 읽었다.

```
{"n":30,"bytes":12994,"ms":44~48,"counters":{"readFile":49,"readdir":34,"stat":1}}
```

- F14가 기준 버전 전체를 읽을 때는 파일마다 `readBlob`를 부르지 말고 `walk`를 써야 한다. 363 테이블 규모로는 재 보지 않았다.
- **번들**(esbuild minify): `readBlob`, `resolveRef`, `listFiles`, `log`만 가져오면 274 KB, gzip 84 KB다. 구성은 isomorphic-git 160 KB, pako 46 KB, buffer 25 KB다. F14에서 지연 로드하면 첫 화면에는 영향이 없다.

### 읽은 것과 확인한 것

- **isomorphic-git**: 1.44.20, MIT. 의존성 라이선스를 이 폴더의 `node_modules`에서 세어 확인했다: MIT, Apache-2.0(clean-git-ref, crc-32), MIT AND Zlib(pako), MIT AND BSD-3-Clause(sha.js), ISC.
- **File System Access용 fs 셈 후보**:
  - memfs 4.80.1(Apache-2.0)의 `FsaNodeFs`(`memfs/lib/fsa-to-node`): 핸들 위에 Node `fs`의 비동기 API를 낸다. 시험하지는 않았다.
  - `@zenfs/dom` 1.2.14(WebAccess 백엔드): **LGPL-3.0-or-later**다. 저장소 규칙이 명시적으로 허용하는 목록(MPL, EPL)에 없으므로 피한다.
  - `@isomorphic-git/lightning-fs` 4.10.5(MIT): IndexedDB 기반이라 고른 폴더에는 맞지 않는다.
  - 결론: 읽기만 하는 셈은 직접 써도 약 70줄이라 의존성이 필요 없다.

---

## 6. 라이선스와 현재 버전(npm, 2026-12-02)

| 패키지                                              | 버전    | 라이선스                        | 비고                                                |
| --------------------------------------------------- | ------- | ------------------------------- | --------------------------------------------------- |
| react / react-dom                                   | 19.3.1  | MIT                             |                                                     |
| @xyflow/react                                       | 13.0.3  | MIT                             | 채택은 P4 판정 뒤                                   |
| elkjs                                               | 0.12.2  | **EPL-2.0 OR GPL-3.0-or-later** | 이중 라이선스. EPL-2.0으로 받는다(CLAUDE.md가 허용) |
| vite                                                | 8.4.0   | MIT                             | 시제품은 7.3.8로 했다                               |
| @vitejs/plugin-react                                | 6.3.0   | MIT                             |                                                     |
| vite-plugin-pwa                                     | 2.0.0   | MIT                             | peer: vite ≤8, workbox ^7.4.1                       |
| workbox-build / workbox-window / workbox-precaching | 7.4.1   | MIT                             |                                                     |
| isomorphic-git                                      | 1.44.20 | MIT                             | `buffer` 6.0.3(MIT)이 필요하다                      |
| buffer                                              | 6.0.3   | MIT                             |                                                     |
| yaml                                                | 2.9.1   | ISC                             | core가 이미 쓴다. 브라우저에서 그대로 돈다          |
| ajv                                                 | 8.20.0  | MIT                             | core가 이미 쓴다. `new Function`을 쓴다(CSP)        |
| @playwright/test / playwright                       | 1.65.2  | Apache-2.0                      | Chrome for Testing 159.0.8154.6을 받는다            |
| idb-keyval                                          | 6.3.0   | Apache-2.0                      | 핸들 저장용 후보(직접 써도 된다)                    |
| memfs                                               | 4.80.1  | Apache-2.0                      | 셈을 직접 쓰면 필요 없다                            |
| @zenfs/dom                                          | 1.2.14  | LGPL-3.0-or-later               | 쓰지 않는다                                         |

GPL이나 AGPL만으로 된 것은 없다. elkjs는 EPL 쪽으로 받는다고 적어 두면 된다.

---

## 7. `#…/table/<id>` 주소

### 돌려 보고 본 것

오프라인에서 `/#/m/shop/table/order`를 열면 SW가 `/`를 돌려주고 `location.hash`는 그대로 남았다. hash는 서버에도, SW의 요청 URL에도 오지 않으므로 `scope`나 `start_url`과 부딪히지 않는다.

### 읽은 것과 판단

- **하위 경로 배포**: GitHub Pages는 `https://<user>.github.io/erdmaker/`처럼 하위 경로에 올라간다. 그래서 `start_url`과 `scope`는 `"./"`(상대 경로)로, `id`는 고정값으로 두고, SW도 그 경로 안에 둬야 한다. 시제품은 루트(`/`)에서만 시험했다.
- **404 대체 페이지**: hash 라우트라면 Pages에 필요 없다. history 라우트라면 필요하다.
- **외부 링크**: 설치한 앱에서 `…/#/m/x/table/y` 같은 외부 링크를 눌렀을 때 앱 창으로 열리는지는 링크 캡처와 `launch_handler`의 영역이다. 확인하지 않았고, F09의 수용 기준(그 주소로 열면 선택된 상태)에는 필요 없다.
- **경로 노출**: 해시에 모델 경로를 넣는다면 프로젝트 안의 상대 경로만 넣는다. 폴더 이름이 주소와 방문 기록에 남는다는 점을 스펙에 적어 둘 만하다.

---

## 하지 못한 것

- 실제 stable Chrome과 Edge, macOS, Windows에서는 돌리지 않았다.
- 자동화할 수 없어 보지 못한 것: 피커로 고른 폴더, 진짜 폴더의 쓰기 권한과 `.crswap`, 세 갈래 프롬프트, 설치한 앱에서의 권한 유지. 사람이 한 번 손으로 확인하기를 권한다(5분이면 된다).
- 363 테이블 모델을 브라우저 core로 읽는 시간과, isomorphic-git `walk`로 큰 트리를 읽는 시간은 재지 않았다.
- memfs `FsaNodeFs`는 시험하지 않았다.

## 출처

- [chromestatus: FileSystemObserver interface (4622243656630272)](https://chromestatus.com/feature/4622243656630272), API로 확인: https://chromestatus.com/api/v0/features/4622243656630272
- [Intent to Ship: FileSystemObserver (blink-dev)](https://groups.google.com/a/chromium.org/g/blink-dev/c/6oOaFmia2dc)
- [The File System Observer API origin trial (Chrome 블로그)](https://developer.chrome.com/blog/file-system-observer)
- [MDN FileSystemObserver](https://developer.mozilla.org/docs/Web/API/FileSystemObserver)
- [Persistent permissions for the File System Access API (Chrome 블로그)](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api)
- [web.dev: What does it take to be installable?](https://web.dev/articles/install-criteria)
- [Revisiting Chrome's installability criteria (Chrome 블로그)](https://developer.chrome.com/blog/update-install-criteria)
- [memfs adapters 문서 (FsaNodeFs)](https://unpkg.com/memfs@4.80.0/docs/adapters.md)
- 버전과 라이선스: `npm view <패키지> version license time.modified`(2026-12-02), 의존성 라이선스는 이 폴더 `node_modules`의 `package.json`을 세었다
