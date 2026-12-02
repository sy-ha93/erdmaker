# F09 `web-viewer` 스펙 부록

[web-viewer.md](./web-viewer.md)의 부록이다. 본문의 FR이 규칙이고 여기는 그 표와 예다. 둘이 어긋나면 본문이 맞다.

## A. 브라우저 어댑터의 동작 (FR-02, AC-17)

"Node" 열은 `packages/core/src/node/fs.ts`의 동작이다. "브라우저" 열이 `createHandleFileSystem`의 요구다.

| 경우                                            | Node                                                       | 브라우저                                                                                                                               |
| ----------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `readText`: 없는 파일, 폴더, 파일을 지나는 경로 | `FileNotFoundError`                                        | 같다                                                                                                                                   |
| `readText`: 글                                  | `readFile('utf8')`(BOM을 남긴다)                           | 같은 글(`TextDecoder`, `ignoreBOM: true`). CRLF·한글·끝 줄바꿈 없는 글이 그대로다                                                      |
| `list`: 없는 폴더, 파일인 경로                  | `[]`                                                       | 같다                                                                                                                                   |
| `list`: 순서                                    | 약속하지 않는다                                            | 이름의 코드 단위 순                                                                                                                    |
| `writeText`: 없는 부모 폴더                     | 만든다                                                     | 같다                                                                                                                                   |
| `writeText`: 폴더 위에, 파일을 지나서           | 거부(`… it is not a regular file` 또는 시스템의 오류)      | 거부. 폴더 위: `Error('Cannot write <path>: it is not a regular file')`. 파일을 지남: 브라우저의 `TypeMismatchError` 그대로            |
| `remove`: 없는 파일                             | 아무것도 하지 않는다                                       | 같다                                                                                                                                   |
| `remove`: 폴더                                  | 거부(시스템의 오류)                                        | 거부: `Error('Cannot remove <path>: it is not a file')`. `removeEntry`를 부르지 않는다                                                 |
| 앞의 `/`, 빈 토막, `.`                          | 연 폴더 기준으로 읽는다                                    | 같다                                                                                                                                   |
| 가운데의 `..`(`a/../b`)                         | `b`                                                        | 같다                                                                                                                                   |
| 정규화한 뒤 `..`으로 시작(`../x`)               | 연 폴더의 부모에서 읽고 쓴다                               | 연 폴더 밖: 읽기 `FileNotFoundError`, `list` `[]`, `remove` 없음, 쓰기 `Error('Cannot write <path>: it is outside the opened folder')` |
| `''`                                            | `list('')`는 연 폴더. `readText('')`는 `FileNotFoundError` | 같다                                                                                                                                   |
| 4,096자를 넘는 경로, 폴더 32단 초과             | 읽기·목록·지우기는 없는 것, 쓰기는 `TypeError`             | 같다(문구도 같은 꼴: `Cannot write <200자까지>: its path is longer than 4096 characters`, `… has more than 32 folders`)                |
| 토막에 NUL                                      | 없는 것 / 쓰기 `TypeError`                                 | 같다(OPFS는 받아들이므로 어댑터가 먼저 막는다)                                                                                         |
| 토막에 `\`                                      | Windows에서만 없는 것                                      | **어디서나** 없는 것 / 쓰기 `TypeError`(브라우저의 핸들이 그 이름을 받지 않는다)                                                       |
| 255바이트를 넘는 토막                           | 없는 것 / 쓰기 `TypeError`(Windows는 255 코드 단위)        | 255바이트(UTF-8)로 어디서나                                                                                                            |
| `list`의 있을 수 없는 이름                      | 뺀다                                                       | 같다                                                                                                                                   |
| 심볼릭 링크                                     | 목록에서 빼고 없는 것으로                                  | 브라우저가 숨긴다(같은 결과)                                                                                                           |
| FIFO, 소켓, 장치                                | 없는 것                                                    | 일반 파일로 보인다(한계)                                                                                                               |
| 권한이 없음                                     | 시스템의 오류로 거부                                       | `NotAllowedError`(DOMException)로 거부. 바꾸지 않는다                                                                                  |

가짜 핸들(`src/fs/testing/fake-handle.ts`)은 `FileSystemDirectoryHandle`·`FileSystemFileHandle`에서 어댑터와 감시가 쓰는 것만 흉내 낸다: `kind`, `name`, `entries()`, `getFileHandle(name, { create })`, `getDirectoryHandle(name, { create })`, `removeEntry(name)`, `getFile()`(`arrayBuffer`, `size`, `lastModified`), `createWritable()`(`write`, `close`, `abort`), `queryPermission`, `requestPermission`. 오류는 진짜와 같은 `name`의 `DOMException`이다. 권한을 바꾸는 손잡이가 있다. 진짜 OPFS와 같은 답인지는 PW `adapter.spec`이 같은 표본으로 본다.

## B. 주소 (FR-09, AC-15)

```
hash   = "#/m/" model [ view ] [ "/table/" id ]
view   = "/all" / ( "/area/" id )
model  = "." / 1*( unreserved / pct-encoded )     ; encodeURIComponent(모델 폴더 경로). 연 폴더 자신은 "."
id     = 형식의 ID: ^[a-z0-9][a-z0-9_-]{0,62}$
```

- 빈 것(`''`, `#`, `#/`)은 주소가 없는 것이다. 끝의 `/` 하나는 받아들인다. 그 밖에 문법에 맞지 않는 것은 틀린 주소다.
- `model`은 `decodeURIComponent`한 뒤 `findModels`의 경로와 글자 그대로 견준다(`.`은 `''`와). 모델 폴더가 `models/shop`이면 `#/m/models%2Fshop/…`이다.
- 화면이 쓰는 꼴은 언제나 `view`가 있다: `#/m/shop/area/sales`, `#/m/shop/area/sales/table/order`, `#/m/./all`.
- 주소에는 프로젝트 안의 상대 경로와 ID만 든다. 폴더 이름이 방문 기록에 남는다.

예제를 `shop/`에 둔 프로젝트에서:

| 주소                                                             | 결과                                                                                                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `#/m/shop/area/catalog`                                          | `catalog` 탭, 선택 없음                                                                                                                     |
| `#/m/shop/area/sales/table/order`                                | `sales` 탭, `order` 선택, 가운데·배율 1                                                                                                     |
| `#/m/shop/table/order`                                           | 기억한 열린 탭이 `order`를 가지면 그 탭, 아니면 `sales`(트리에서 `order`가 든 첫 영역). 주소는 `#/m/shop/area/sales/table/order`로 고쳐진다 |
| `#/m/shop/all/table/tag`                                         | 전체 탭, `tag` 선택                                                                                                                         |
| `#/m/shop/area/party/table/order`                                | `party` 탭에 `order`가 없다: `order`를 고르고 바깥 상자로도 없으면 `table`만 있는 주소처럼 탭을 다시 고른다(`sales`)                        |
| `#/m/shop/area/nope`                                             | 기본 탭, 띠 "주소가 가리키는 주제영역을 찾지 못했다"                                                                                        |
| `#/m/shop/area/sales/table/nope`                                 | `sales` 탭, 선택 없음, 띠(엔터티)                                                                                                           |
| `#/m/nope/area/sales`                                            | 주소 없이 연 것처럼(기억, 없으면 첫 모델), 띠(모델)                                                                                         |
| `#/m/%E0%A4%A/all`, `#/x`, `#/m/shop/area`, `#/m/shop/table/A B` | 틀린 주소: 주소 없이 연 것처럼, 띠(모델)                                                                                                    |

## C. 기억하는 것 (FR-03, FR-08)

IndexedDB의 DB `erdmaker`(버전 1), 객체 저장소 `kv`(키는 글자). 키 둘이다.

```ts
// 키 'folder'
type RememberedFolder =
  | { kind: 'picked'; name: string; handle: FileSystemDirectoryHandle }
  | { kind: 'opfs'; name: string }; // OPFS 루트 아래의 폴더 이름. 예제는 'example-shop'

// 키 'state' (연 폴더 하나의 것. 다른 폴더를 열면 지운다)
interface RememberedState {
  version: 1;
  lastModel?: string; // 모델 폴더 경로
  rightPanelWidth?: number;
  models: {
    [dir: string]: {
      name?: string; // 읽어 본 모델의 이름(전환 목록의 이름표)
      tabs: string[]; // 연 순서. 주제영역 ID나 '*'(전체)
      activeTab?: string;
      schemaFilter?: string | null; // null은 "(스키마 없음)", 없으면 전체
      display?: {
        [tab: string]: {
          names?: 'logical' | 'physical';
          level?: 'entity' | 'key' | 'attribute';
        };
      };
    };
  };
}
```

`version`이 다르거나 모양이 틀리면 버리고 처음부터다. IndexedDB를 못 쓰면(거부) 기억 없이 돈다(오류를 띄우지 않는다).

## D. `data-testid` (FR-10~16, AC-25)

`<id>`는 그 객체의 ID 그대로다. 전체 탭은 `all`을 쓴다. 뒤 기능의 자리는 "뒤" 열이다.

| 구역    | `data-testid`                                                                                                                                                                          | 무엇                                                                                | 뒤                                                                                       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 화면    | `screen-unsupported`, `screen-start`, `screen-loading`, `screen-no-model`, `screen-model-error`, `screen-error`                                                                        | 상태 화면                                                                           |                                                                                          |
| 시작    | `open-folder`, `open-example`, `reopen-folder`, `drop-overlay`                                                                                                                         | 버튼 셋과 끌어놓는 중의 덮개                                                        |                                                                                          |
| 틀      | `app-shell`, `top-bar`, `left-panel`, `canvas-region`, `right-panel`, `right-panel-resizer`                                                                                            | 4구역과 구분선                                                                      |                                                                                          |
| 상단 바 | `model-select`(모델이 하나면 `model-name`), `folder-name`, `open-other-folder`                                                                                                         | 왼쪽 묶음                                                                           | F14: 브랜치 표시가 `folder-name` 뒤                                                      |
| 상단 바 | `names-logical`, `names-physical`, `level-entity`, `level-key`, `level-attribute`                                                                                                      | 라디오 다섯                                                                         | F11: 표기법 전환이 그 뒤                                                                 |
| 상단 바 | `focus-search`, `fit-view`, `issues-button`, `sync-status`                                                                                                                             | 오른쪽 묶음                                                                         | F12: 자동 배치가 `fit-view` 뒤. F14: 비교. F10: `sync-status`가 "파일에 저장됨"을 겸한다 |
| 알림    | `notice-<종류>`, `notice-<종류>-close`, `notice-<종류>-action`                                                                                                                         | 종류: `dictionary`, `notation`, `reload-error`, `folder-lost`, `model-moved`, `url` |                                                                                          |
| 왼쪽    | `schema-filter`                                                                                                                                                                        | `<select>`                                                                          | F13·F14: 패널 맨 위에 탭 줄                                                              |
| 왼쪽    | `tree`, `tree-all`, `tree-group-<id>`(묶음 없음은 `tree-group-none`), `tree-area-<id>`, `tree-area-<id>-count`                                                                         | 트리                                                                                |                                                                                          |
| 왼쪽    | `search-input`, `search-clear`, `search-results`, `search-result-entity-<id>`, `search-result-attribute-<엔터티 id>.<속성 id>`, `search-more`, `search-empty`                          | 검색                                                                                |                                                                                          |
| 왼쪽    | `entity-list`, `entity-row-<id>`                                                                                                                                                       | 목록                                                                                |                                                                                          |
| 캔버스  | `tab-bar`, `tab-all`, `tab-area-<id>`, `tab-all-close`, `tab-area-<id>-close`                                                                                                          | 탭                                                                                  |                                                                                          |
| 캔버스  | `canvas`, `node-<id>`, `node-<id>-attr-<속성 id>`, `ghost-<id>`, `subtype-<id>`, `edge-<id>`, `subtype-link-<서브타입 id>-<멤버 id>`(슈퍼타입 쪽은 `subtype-link-<서브타입 id>-super`) | 상자와 선. `edge-<id>`는 그 관계의 `<g>`이고 선분과 기호가 그 안에 있다             | F16: 내보내기가 같은 `view()`를 쓴다                                                     |
| 캔버스  | `minimap`, `zoom-in`, `zoom-out`, `legend`, `legend-toggle`, `canvas-empty`, `clear-filter`                                                                                            | 조작과 빈 탭                                                                        |                                                                                          |
| 오른쪽  | `panel-tab-attributes`, `panel-tab-issues`                                                                                                                                             | 탭                                                                                  | F10: 편집 폼은 속성 탭 안. F11: 경고 패널이 검증 탭을 넓힌다                             |
| 오른쪽  | `entity-empty`, `entity-header`, `entity-area-link-<주제영역 id>`, `attr-table`, `attr-row-<속성 id>`, `key-list`, `relationship-list`, `relationship-row-<관계 id>`                   | 속성 탭                                                                             |                                                                                          |
| 오른쪽  | `issue-list`, `issue-row-<순번>`, `issue-more`, `issue-empty`                                                                                                                          | 검증 탭. 순번은 0부터                                                               |                                                                                          |

상태를 알리는 속성: 선택된 것은 `aria-selected="true"`(탭, 트리 줄)나 `aria-pressed`/`aria-checked`(라디오), 선택된 상자와 목록 줄은 `data-selected="true"`, 강조된 속성 줄은 `data-highlighted="true"`, 캔버스는 `data-tier="full|head|box"`다.

## E. 캔버스의 기하 (FR-12~14)

좌표는 React Flow의 흐름 좌표(배치 파일의 `x`, `y`와 같다)이고 상자의 `x`, `y`는 왼쪽 위다. 모두 `src/view/`의 순수 함수가 낸다.

### E.1 타입 글자

| 속성                          | 논리명 보기     | 물리명 보기                                                                                                   |
| ----------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------- |
| `domain`이 있고 사전에 있다   | 도메인의 `name` | `resolveType(model, attribute, <첫 targets의 dbms>)`가 `physical`이면 그 `text`, `logical`이면 논리 타입 표기 |
| `domain`이 있는데 사전에 없다 | `domain`의 ID   | 위와 같다(`none`이면 빈 칸)                                                                                   |
| `type`만 있다                 | 논리 타입 표기  | 위와 같다                                                                                                     |
| 둘 다 없다                    | 빈 칸           | 빈 칸                                                                                                         |

논리 타입 표기는 `base`, 길이가 있으면 `base(length)`, 정밀도가 있으면 `base(precision)`이나 `base(precision,scale)`다. `targets`가 없으면 물리명 보기도 DBMS 없이 `resolveType`을 부른 답(논리 타입)이다.

### E.2 격자 (결정 6)

- 놓을 엔터티를 ID의 코드 단위 순으로, 열 수 `ceil(sqrt(n))`, 왼쪽에서 오른쪽, 위에서 아래로 놓는다.
- 열 간격 340(상자 너비 196), 첫 상자 `(40, 40)`. 한 줄의 높이는 그 줄에서 가장 큰 상자의 높이(그 탭의 표시 수준과 이름 설정으로 계산한 값) + 80이다.
- 배치 파일이 일부만 놓았으면 격자의 첫 줄은 `y = (놓인 상자들의 가장 아래) + 80`, `x = 40`에서 시작한다.
- 예제의 `party`(표시 수준 `attribute`, 논리명): `address`, `corporate_customer`, `customer`, `personal_customer`가 2열로 `(40, 40)`, `(380, 40)`, `(40, y2)`, `(380, y2)`이고 `y2 = 40 + max(높이(address), 높이(corporate_customer)) + 80`이다.

### E.3 바깥 상자 (결정 18)

- 대상: 탭의 영역에 없고, 그려진 영역 엔터티와 관계(어느 쪽 끝이든)나 서브타입(슈퍼타입이나 멤버)으로 바로 이어진 엔터티. 필터와 범위(FR-12)를 똑같이 거른다.
- 크기 196 × 32(머리만. 이름은 보조 글자색, 테두리는 회색 2px 점선). 표시 수준과 상관없다.
- 자리: `x = (영역 상자들의 가장 오른쪽) + 144`, 첫 상자의 `y`는 영역 상자들의 가장 위, 아래로 48 간격, ID 순이다. 영역에 상자가 없으면 바깥 상자도 없다.

### E.4 관계선의 길 (결정 19)

1. **변 고르기**: 배치의 `parentSide`·`childSide`가 있으면 그것. 없는 쪽은 두 상자의 사각형으로 정한다: 가로로 겹치지 않으면(한 상자의 오른쪽 끝이 다른 상자의 왼쪽 끝보다 왼쪽) 마주 보는 `right`·`left`, 아니고 세로로 겹치지 않으면 마주 보는 `bottom`·`top`, 둘 다 겹치면 `right`·`right`다.
2. **붙는 점**: 상자의 변마다 거기 붙는 선들(관계선과 서브타입 선)을 (상대 끝 상자 가운데의 그 변 방향 좌표, 관계 ID) 순으로 세워 변을 `n + 1`로 나눈 점에 차례로 붙인다. 꺾임점이 있는 선은 대신 첫(끝) 꺾임점을 그 변에 내린 점(변의 범위로 자른다)에 붙는다. 좌표는 정수로 반올림한다.
3. **꺾임점이 없을 때**: 두 붙는 점을 직각 세 토막으로 잇는다. 마주 보는 가로 변이면 가운데 `x`에서 꺾고, 세로 변이면 가운데 `y`에서 꺾는다. 변의 방향이 서로 직각이면 두 토막(모서리 하나)이다. 같은 방향의 변(`right`·`right`)이면 더 바깥 쪽 변에서 24 나가서 꺾는 세 토막이다. 길이 0인 토막은 뺀다.
4. **꺾임점이 있을 때**: 붙는 점 → 꺾임점들 → 붙는 점을 차례로 잇는다. 이웃한 두 점이 가로세로로 나란하지 않으면 가로 먼저 가는 모서리 하나를 끼운다.
5. **재귀 관계**: 부모 끝은 `right` 변의 위에서 1/3, 자식 끝은 `bottom` 변의 오른쪽에서 1/3. 오른쪽으로 32, 아래로 상자 아래 32까지, 왼쪽으로 자식 끝의 `x`까지, 위로 들어온다(네 토막). 2번의 나누기에 끼지 않는다.
6. **점선의 이어짐**: 비식별 선의 선분 `k`의 `stroke-dashoffset`은 앞 선분들의 길이 합을 10(대시 6 + 틈 4)으로 나눈 나머지다.

예(예제 `sales`, 표시 수준 `attribute`, 논리명): `order_bills_to`는 `address`(40, 320)의 `right`, `order`(380, 40, 너비 240)의 `bottom`, 꺾임점 `(520, 380)`이다. 부모 끝은 `(236, 380)`, 자식 끝은 `(520, <order의 아래>)`이고 길은 `(236, 380) → (520, 380) → (520, <order의 아래>)` 두 토막이다. 비식별이라 `<path>`가 둘이다.

### E.5 끝 기호

기호는 붙는 점에서 선을 따라 안쪽으로 그린다(선의 마지막 토막 방향). 길이는 흐름 좌표다. 모두 실선 2px이고 관계마다 `<path>` 하나에 담는다(동그라미는 호 둘).

| 기호     | 모양                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 막대     | 붙는 점에서 10 떨어진 곳에 선과 직각인 길이 12의 선                                                                                   |
| 동그라미 | 붙는 점에서 18 떨어진 곳이 가운데인 반지름 4의 원(채움은 캔버스 바탕색)                                                               |
| 까치발   | 붙는 점에서 12 떨어진 선 위의 점에서 변 위의 세 점(붙는 점, 그 양옆 6)으로 가는 선 셋                                                 |
| 조합     | 까치발과 막대·동그라미가 함께면 막대는 16, 동그라미는 22 떨어진 곳이다. `exactly`의 `count`는 붙는 점에서 26 떨어진 곳 옆에 10px 글자 |

### E.6 서브타입 기호

- 기호(지름 28)의 가운데는 `x = 슈퍼타입 상자의 가운데`, `y = 슈퍼타입의 아래 + 54`다. 한 슈퍼타입에 묶음이 둘 이상이면 ID 순으로 `x`를 44씩 오른쪽으로 민다.
- 밑줄: 동그라미 아래 4와 8에 길이 28의 가로선(`complete`는 둘, `incomplete`는 위의 하나).
- 선: 슈퍼타입의 `bottom`(E.4의 나누기에 낀다) → 기호의 위. 기호의 아래(밑줄 아래) → 멤버마다 E.4의 3번 규칙(기호는 크기 28 × 36의 상자로 본다. 멤버 쪽 변은 E.4의 1번).
- 판별 속성의 이름은 기호 오른쪽 8에 11px 보조 글자다.

## F. `window.__erd` (FR-18)

```ts
interface ErdDebug {
  readonly version: 1;
  state(): {
    status:
      | 'unsupported'
      | 'start'
      | 'loading'
      | 'no-model'
      | 'ready'
      | 'model-error';
    folder: { kind: 'picked' | 'opfs'; name: string } | null;
    models: { dir: string; name?: string }[];
    model: string | null; // 지금 모델의 폴더 경로
    tabs: string[]; // 주제영역 ID나 '*'
    activeTab: string | null;
    selection: { entity: string; attribute?: string } | null;
    names: 'logical' | 'physical'; // 열린 탭의 것
    level: 'entity' | 'key' | 'attribute';
    schemaFilter: string | null | undefined; // undefined는 전체
    zoom: number;
    tier: 'full' | 'head' | 'box';
    watch: 'observer' | 'polling' | 'off';
    revision: number; // 모델이 실제로 바뀐 횟수
    reloads: number; // 다시 읽기를 마친 횟수(같아서 그대로 둔 것 포함)
    issues: { errors: number; warnings: number };
    notices: string[]; // 떠 있는 알림 띠의 종류
  };
  model(): ReadonlyModel | null; // @erdmaker/core의 타입
  issues(): readonly Issue[];
  view(): {
    tab: string | null;
    nodes: {
      id: string;
      kind: 'entity' | 'ghost' | 'subtype';
      x: number;
      y: number;
      width: number;
      height: number;
      title: string;
      rows: {
        id: string;
        key: '' | 'PK' | 'FK' | 'PK FK';
        name: string;
        type: string;
      }[];
    }[];
    edges: {
      id: string; // 관계 ID, 또는 `<서브타입 id>:<멤버 id | super>`
      kind: 'identifying' | 'non-identifying' | 'many-to-many' | 'subtype';
      parent: string;
      child: string;
      dashed: boolean;
      points: { x: number; y: number }[]; // 붙는 점과 모서리. 선분 수는 length - 1
    }[];
  };
  whenIdle(): Promise<void>;
  openOpfsFolder(name: string): Promise<void>; // 시험용
}
```

F10이 더할 것: `execute(command)`, `undo()`, `redo()`, `commands()`(실행한 명령의 기록). F14가 더할 것: 변경안과 비교의 상태. 이름과 뜻을 바꾸지 않고 더하기만 한다.

## G. E2E

### G.1 `agent-browser` 시나리오 (개발 서버 4310)

| #   | 하는 일                                                                                                           | 확인                                                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | 주소를 열고 `open-example`을 누른다                                                                               | `app-shell`이 보이고 `__erd.state()`의 `status`가 `ready`, `folder.kind`가 `opfs`, `issues`가 0·0. `tree-area-catalog`, `-party`, `-sales`가 있다 |
| S2  | `tree-area-sales`, `tree-area-party`를 차례로 누른다                                                              | `tab-area-sales`, `tab-area-party`가 있고 `activeTab`이 `party`. `tree-area-sales`를 다시 눌러도 탭이 둘이다                                      |
| S3  | `sales` 탭에서 `names-physical`, `level-key`를 누른다                                                             | `node-order`의 머리가 `ORDERS`, `view()`의 `order` 줄이 넷. 화면을 찍어 실선·점선·까치발을 눈으로 본다(디자인 리뷰)                               |
| S4  | `search-input`에 `주문`을 넣고 첫 속성 결과를 누른다                                                              | `selection.entity`와 `attribute`가 그 결과의 것, `attr-row-<id>`에 `data-highlighted`                                                             |
| S5  | 페이지에서 OPFS의 `example-shop/entities/tag.yaml`의 `name`을 고쳐 쓴다(`navigator.storage`를 시험이 직접 부른다) | 3초 안에 `revision`이 1 오르고 `entity-row-tag`의 글이 바뀐다. 탭과 선택은 그대로다                                                               |
| S6  | `#/m/./area/sales/table/order`로 연다(새로고침)                                                                   | 고르지 않고 열리고 `selection.entity`가 `order`, `node-order`에 `data-selected`                                                                   |
| S7  | `fit-view`, `zoom-out`을 여러 번 누른다                                                                           | `canvas`의 `data-tier`가 `head`, `box`로 바뀌고 `node-order-attr-ord_no`가 없다                                                                   |
| S8  | `entity-row-customer`를 누르고 `panel-tab-issues`를 누른다                                                        | 속성 표가 보였다가 `issue-empty`가 보인다                                                                                                         |

### G.2 Playwright 파일 (`packages/web/e2e/`)

`example`, `models`, `tree`, `filter`, `url`, `search`, `canvas`, `watch`, `drop`, `reopen`, `adapter`, `broken`, `dictionary`, `unsupported`, `pwa`, `a11y`, `structure`(이상 프로젝트 `e2e`), `perf`(프로젝트 `perf`). 공통 도우미 `e2e/support/`: OPFS에 파일 묶음을 쓰기, 예제의 사본 만들기, CDP 끌어놓기(`Input.dispatchDragEvent`에 `files`), `whenIdle` 기다리기, 363 테이블 픽스처. 끌어놓기 시험은 임시 폴더(`os.tmpdir()` 아래)를 쓰고 끝나면 지운다. 저장소의 예제 원본은 고치지 않는다.

## H. 사람이 한 번 확인할 것 (FR-20, AC-07, AC-10)

실제 Chrome 정식판(가능하면 Edge도)에서 `pnpm build` 뒤 `pnpm --filter web preview`(4311)로 한다. 약 10분. 결과와 브라우저 버전·OS를 결정 기록에 적는다.

| #   | 하는 일                                                                          | 기대                                                                                                                                           |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | "폴더 열기"로 예제의 사본 폴더를 고른다                                          | 읽기 권한 확인 뒤 모델이 열린다                                                                                                                |
| H2  | 브라우저를 완전히 끄고 다시 열어 같은 주소로 간다                                | "다시 열기" 버튼이 보이고, 누르면 권한 확인(세 갈래)이 뜬 뒤 다시 고르지 않고 열린다. "방문할 때마다 허용"을 고른 뒤에는 버튼 없이 바로 열린다 |
| H3  | 연 채로 편집기에서 엔터티 파일을 고쳐 저장하고, `git checkout`으로 되돌린다      | 두 번 다 새로고침 없이 반영된다                                                                                                                |
| H4  | 주소창의 설치 아이콘으로 설치하고, 미리보기 서버를 끈 뒤 앱을 띄운다             | 앱 창이 열리고 예제 열기와 H1의 폴더 다시 열기가 된다                                                                                          |
| H5  | 프로젝트 폴더(모델 둘과 공용 `dictionary/`)와 그 안의 모델 폴더 하나를 각각 연다 | 앞은 사전이 읽히고 뒤는 FR-03의 알림 띠가 뜬다                                                                                                 |
