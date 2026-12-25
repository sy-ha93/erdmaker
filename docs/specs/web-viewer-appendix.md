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
| 연 폴더 자체가 사라짐                           | `list('')`는 `[]`, `readText`는 `FileNotFoundError`        | 같다(어댑터의 약속은 그대로다). 가르는 것은 `probeRoot`다: `missing`. 살아 있는 폴더의 없는 하위 폴더에서는 `alive`다                  |
| 연 폴더의 권한이 회수됨                         | —                                                          | `probeRoot`가 `denied`. 어댑터의 호출은 위 줄대로 `NotAllowedError`로 거부한다                                                         |

가짜 핸들(`src/fs/testing/fake-handle.ts`)은 `FileSystemDirectoryHandle`·`FileSystemFileHandle`에서 어댑터와 감시가 쓰는 것만 흉내 낸다: `kind`, `name`, `entries()`, `getFileHandle(name, { create })`, `getDirectoryHandle(name, { create })`, `removeEntry(name)`, `getFile()`(`arrayBuffer`, `size`, `lastModified`), `createWritable()`(`write`, `close`, `abort`), `queryPermission`, `requestPermission`. 오류는 진짜와 같은 `name`의 `DOMException`이다. 권한을 바꾸는 손잡이와 루트를 지우는 손잡이가 있다(지운 뒤에는 진짜 OPFS처럼 `entries().next()`와 `getDirectoryHandle`이 `NotFoundError`이고 `queryPermission`은 `granted` 그대로다. 본문 2장에서 돌려 본 값). 진짜 OPFS와 같은 답인지는 PW `adapter.spec`이 같은 표본으로 본다: 시험이 Vite의 빌드 API로 `src/fs/handle-fs.ts`를 묶어 페이지에 넣고 OPFS 핸들로 부른다(`window.__erd`에 더하지 않는다).

## B. 주소 (FR-09, AC-15)

```
hash   = "#/m/" model [ view ] [ "/table/" id ]
view   = "/all" / ( "/area/" id )
model  = "." / 1*( unreserved / pct-encoded / "!" / "'" / "(" / ")" / "*" )   ; encodeURIComponent(모델 폴더 경로)가 내는 글자다(이 다섯은 그대로 둔다). 연 폴더 자신은 "."
id     = 형식의 ID: ^[a-z0-9][a-z0-9_-]{0,62}$
```

단위 테스트의 왕복 표본에 문장 부호가 든 폴더 이름을 넣는다: 모델 폴더 `models/shop!()*'`의 주소는 `#/m/models%2Fshop!()*'/all`이고 읽으면 같은 경로가 나온다.

- 빈 것(`''`, `#`, `#/`)은 주소가 없는 것이다(폴더가 열린 뒤의 `hashchange`면 아무것도 바꾸지 않고 지금 상태의 주소로 다시 쓴다. FR-09). 끝의 `/` 하나는 받아들인다.
- 전체 탭은 주소에서만 `/all`이고 상태·기억에서는 `'*'`다(FR-08). 주제영역 `all`은 `/area/all`이다. 그 밖에 문법에 맞지 않는 것은 틀린 주소다.
- `model`은 `decodeURIComponent`한 뒤 `findModels`의 경로와 글자 그대로 견준다(`.`은 `''`와). 모델 폴더가 `models/shop`이면 `#/m/models%2Fshop/…`이다.
- 화면이 쓰는 꼴은 언제나 `view`가 있다: `#/m/shop/area/sales`, `#/m/shop/area/sales/table/order`, `#/m/./all`.
- 주소에는 프로젝트 안의 상대 경로와 ID만 든다. 폴더 이름이 방문 기록에 남는다.

예제를 `shop/`에 둔 프로젝트에서:

| 주소                                                             | 결과                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#/m/shop/area/catalog`                                          | `catalog` 탭, 선택 없음                                                                                                                                                                                                                                                                                               |
| `#/m/shop/area/sales/table/order`                                | `sales` 탭, `order` 선택, 가운데·배율 1                                                                                                                                                                                                                                                                               |
| `#/m/shop/table/order`                                           | 기억한 열린 탭이 `order`를 가지면 그 탭, 아니면 `sales`(`order`를 `entities`에 둔 첫 영역. 트리에서 먼저인 `party`는 `order`를 바깥 상자로만 가지므로 세지 않는다). 주소는 고른 탭을 넣어 고쳐진다(`sales`를 골랐으면 `#/m/shop/area/sales/table/order`, 기억한 `party`가 이겼으면 `#/m/shop/area/party/table/order`) |
| `#/m/shop/all/table/tag`                                         | 전체 탭, `tag` 선택                                                                                                                                                                                                                                                                                                   |
| `#/m/shop/area/party/table/order`                                | `party` 탭 그대로다. `order`는 `party`의 바깥 상자이므로(`customer_places_order`, `order_ships_to`, `order_bills_to`) 그 바깥 상자를 고르고 가운데에 둔다                                                                                                                                                             |
| `#/m/shop/area/party/table/product`                              | `party`는 `product`를 갖지 않는다(상자도 바깥 상자도 아니다): 탭이 없는 주소처럼 고른다(기억한 열린 탭이 `product`를 가지면 그 탭, 새 세션이면 `catalog`). 주소도 그 탭으로 고쳐진다                                                                                                                                  |
| `#/m/shop/area/catalog/table/product_tag`                        | `catalog` 탭, 이름 설정이 물리명 보기로 바뀌고(물리 전용) `product_tag` 선택. 그 탭의 기억도 물리명 보기가 된다                                                                                                                                                                                                       |
| `#/m/shop/table/product_tag`                                     | 새 세션이면 위와 같다(기본 탭 `catalog`가 갖는다). 기억한 열린 탭이 `sales`면 `sales`가 물리명 보기로 바뀌고 바깥 상자 `product_tag`를 고른다(물리명 보기의 `sales`가 그것을 바깥 상자로 갖는다)                                                                                                                      |
| `#/m/shop/area/nope`                                             | 기억한 열린 탭(새 세션이면 트리의 첫 주제영역 `catalog`), 띠 "주소가 가리키는 주제영역을 찾지 못했습니다"                                                                                                                                                                                                                 |
| `#/m/shop/area/sales/table/nope`                                 | `sales` 탭, 선택 없음, 띠(엔터티)                                                                                                                                                                                                                                                                                     |
| `#/m/nope/area/sales`                                            | 주소 없이 연 것처럼(기억, 없으면 첫 모델), 띠(모델)                                                                                                                                                                                                                                                                   |
| `#/m/%E0%A4%A/all`, `#/x`, `#/m/shop/area`, `#/m/shop/table/A B` | 틀린 주소: 주소 없이 연 것처럼, 띠(모델)                                                                                                                                                                                                                                                                              |

## C. 기억하는 것 (FR-03, FR-08)

IndexedDB의 DB `erdmaker`(버전 1), 객체 저장소 `kv`(키는 글자). 키 둘이다. 앱은 이것을 키-값 인터페이스로 주입받는다(FR-08):

```ts
interface KeyValueStore {
  get(key: string): Promise<unknown>; // 없으면 undefined
  put(key: string, value: unknown): Promise<void>;
}
```

IndexedDB 구현은 `src/fs/`에 있다(FR-19의 `indexedDB`가 그 폴더 안에만 있다). 단위 시험은 `Map`을 쓰는 메모리 구현을 주고, 진짜 IndexedDB는 Playwright(`models.spec`, `reopen.spec`)가 본다.

```ts
// 키 'folder'
type RememberedFolder =
  | { kind: 'picked'; name: string; handle: FileSystemDirectoryHandle }
  | { kind: 'opfs'; name: string }; // OPFS 루트 아래의 폴더 이름. 예제는 'example-shop'

// 키 'state' (연 폴더 하나의 것. 다른 폴더를 열면 지운다. 같은 폴더를 다시 열면 이어 받고, 예제 열기는 언제나 지운다. FR-03)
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
        // 탭의 키는 주제영역 ID나 '*'(전체)
        [tab: string]: {
          names?: 'logical' | 'physical';
          level?: 'entity' | 'key' | 'attribute';
        };
      };
    };
  };
}
```

`display[tab].names`는 사용자의 전환과 드러내기(FR-14의 2번)가 똑같이 바꾼다. 2026-12-26부터 다시 쓰고 읽는다([보기 설정](./view-settings.md)). 그 전에는 F10부터 `display`를 쓰지도 읽지도 않았다(읽어도 무시한다. 버전 1 그대로이고 그 키는 없어도 맞는 모양이다). 탭의 표시 설정은 배치 파일의 `display`와 이 창의 덮어쓰기로 정한다([F10 스펙](./canvas-edit-entity.md) FR-12). `version`이 다르거나 모양이 틀리면 버리고 처음부터다. IndexedDB를 못 쓰면(거부) 기억 없이 돈다(오류를 띄우지 않는다).

## D. `data-testid` (FR-10~16, AC-25)

`<id>`는 그 객체의 ID 그대로다. 전체 탭은 `all`을 쓴다(`tab-all`, `tab-all-close`, `tree-all`. 상태의 `'*'`가 아니다. 주제영역 `all`의 탭은 `tab-area-all`이라 겹치지 않는다. FR-08). "확인"은 그 줄을 보는 테스트다: **구성요소**는 happy-dom의 구성요소 테스트(캔버스를 그리지 않는다), **PW**는 Playwright(React Flow 안에 있어 진짜 브라우저에서만 생긴다). 괄호는 그 `data-testid`가 생기는 상태이고, 적지 않은 것은 예제를 연 `ready` 상태다. 뒤 기능의 자리는 "뒤" 열이다.

| 구역        | `data-testid`                                                                                                                                                        | 확인(상태)                                                                                                                                                                     | 뒤                                                                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 화면        | `screen-unsupported`, `screen-start`, `screen-loading`, `screen-no-model`, `screen-model-error`, `screen-error`                                                      | 구성요소(`status`마다 하나씩. `screen-loading`은 읽기가 200 ms를 넘긴 때, `screen-error`는 자식이 던지는 대역)                                                                 |                                                                                          |
| 시작        | `open-folder`, `open-example`, `reopen-folder`, `drop-overlay`                                                                                                       | 구성요소(`start`. `reopen-folder`는 기억한 `picked` 폴더의 권한이 `prompt`일 때, `drop-overlay`는 폴더를 끌고 들어온 동안. `open-folder`·`open-example`은 `no-model`에도 있다) |                                                                                          |
| 틀          | `app-shell`, `top-bar`, `left-panel`, `canvas-region`, `right-panel`, `right-panel-resizer`                                                                          | 구성요소                                                                                                                                                                       |                                                                                          |
| 상단 바     | `model-select`, `model-name`, `folder-name`, `open-other-folder`                                                                                                     | 구성요소(`model-select`는 모델이 둘 이상, `model-name`은 하나일 때)                                                                                                            | F14: 브랜치 표시가 `folder-name` 뒤                                                      |
| 상단 바     | `names-logical`, `names-physical`, `level-entity`, `level-key`, `level-attribute`                                                                                    | 구성요소                                                                                                                                                                       | F11: 표기법 전환이 그 뒤                                                                 |
| 상단 바     | `focus-search`, `fit-view`, `issues-button`, `sync-status`                                                                                                           | 구성요소                                                                                                                                                                       | F12: 자동 배치가 `fit-view` 뒤. F14: 비교. F10: `sync-status`가 "파일에 저장됨"을 겸한다(F10이 했다) |
| 알림        | `notice-<종류>`, `notice-<종류>-close`, `notice-<종류>-action`. 종류: `dictionary`, `notation`, `reload-error`, `folder-lost`, `model-moved`, `url`                  | 구성요소(종류마다 그 띠를 띄운 상태. `-action`은 버튼이 있는 `dictionary`와 `folder-lost`("다시 열기")에만. `folder-lost`의 "폴더 열기"에는 `data-testid`가 없다)              |                                                                                          |
| 왼쪽        | `schema-filter`                                                                                                                                                      | 구성요소(스키마가 둘인 모델. 예제에서는 없음을 본다)                                                                                                                           | F13·F14: 패널 맨 위에 탭 줄                                                              |
| 왼쪽        | `tree`, `tree-all`, `tree-group-<id>`, `tree-group-none`, `tree-area-<id>`, `tree-area-<id>-count`                                                                   | 구성요소(`tree-group-none`은 묶음 없는 주제영역이 있는 모델)                                                                                                                   |                                                                                          |
| 왼쪽        | `search-input`, `search-clear`, `search-results`, `search-result-entity-<id>`, `search-result-attribute-<엔터티 id>.<속성 id>`, `search-more`, `search-empty`        | 구성요소(`search-clear`와 결과는 검색어가 있을 때, `search-more`는 50건을 넘는 모델, `search-empty`는 결과가 없을 때)                                                          |                                                                                          |
| 왼쪽        | `entity-list`, `entity-row-<id>`                                                                                                                                     | 구성요소                                                                                                                                                                       |                                                                                          |
| 캔버스 위   | `tab-bar`, `tab-all`, `tab-area-<id>`, `tab-all-close`, `tab-area-<id>-close`                                                                                        | 구성요소(전체 탭과 주제영역 탭을 연 상태)                                                                                                                                      |                                                                                          |
| 캔버스 자리 | `canvas-empty`, `clear-filter`                                                                                                                                       | 구성요소(엔터티 상자가 없는 탭. `clear-filter`는 필터를 풀면 상자가 생길 때)                                                                                                   |                                                                                          |
| 캔버스      | `canvas`, `relationships`, `minimap`, `zoom-in`, `zoom-out`, `legend`, `legend-toggle`                                                                               | PW                                                                                                                                                                             | F16: 내보내기가 같은 `view()`를 쓴다                                                     |
| 캔버스      | `node-<id>`, `node-<id>-attr-<속성 id>`                                                                                                                              | PW(예제 `sales` 탭, 화면 맞춤. 속성 줄은 단계 `full`, 표시 수준 `key`·`attribute`일 때. `head`·`box`와 `entity`에서 없음도 본다)                                               |                                                                                          |
| 캔버스      | `ghost-<id>`                                                                                                                                                         | PW(예제 `sales` 탭. **전체** 탭에서 없음도 본다)                                                                                                                               |                                                                                          |
| 캔버스      | `subtype-<id>`, `subtype-link-<서브타입 id>-<멤버 엔터티 id>`, `subtype-link-<서브타입 id>-super`                                                                    | PW(예제 `party` 탭)                                                                                                                                                            |                                                                                          |
| 캔버스      | `edge-<id>`: 그 관계의 `<g>`이고 선분과 기호가 그 안에 있다                                                                                                          | PW(예제 `sales` 탭. 단계 셋에서 안의 `<path>` 수가 FR-14대로다)                                                                                                                |                                                                                          |
| 오른쪽      | `panel-tab-attributes`, `panel-tab-issues`                                                                                                                           | 구성요소                                                                                                                                                                       | F10: 편집 폼은 속성 탭 안. F11: 경고 패널이 검증 탭을 넓힌다                             |
| 오른쪽      | `entity-empty`, `entity-header`, `entity-area-link-<주제영역 id>`, `attr-table`, `attr-row-<속성 id>`, `key-list`, `relationship-list`, `relationship-row-<관계 id>` | 구성요소(`entity-empty`는 선택이 없을 때, 나머지는 `order`를 고른 때. `key-list`는 AK나 IE가 있는 엔터티를 고른 때)                                                            |                                                                                          |
| 오른쪽      | `issue-list`, `issue-row-<순번>`, `issue-more`, `issue-empty`. 순번은 0부터                                                                                          | 구성요소(문제가 있는 모델, 200건을 넘는 모델, 없는 모델. 검증 탭에만 있고 `screen-model-error`의 문제 줄에는 없다)                                                             |                                                                                          |

상태를 알리는 속성: 선택된 것은 `aria-selected="true"`(탭, 트리 줄)나 `aria-checked="true"`(`role="radio"`. `aria-pressed`는 쓰지 않는다), 선택된 상자와 목록 줄은 `data-selected="true"`, 강조된 속성 줄은 `data-highlighted="true"`, 캔버스는 `data-tier="full|head|box"`다.

## E. 캔버스의 기하 (FR-12~14)

좌표는 React Flow의 흐름 좌표(배치 파일의 `x`, `y`와 같다)이고 상자의 `x`, `y`는 왼쪽 위다. 모두 `src/view/`의 순수 함수가 낸다.

### E.1 타입 글자

**2026-12-25에 바뀜**(검수 U-11): 물리명 보기는 DDL이 쓰는 타입을 보인다(코어의 `ddlTypes(model, dialect)`. 예: `string(200)` 대신 `varchar(200)`). 대상 DBMS가 MySQL이나 PostgreSQL이 아니거나 DDL의 타입을 정할 수 없으면 아래 표의 값이다.

| 속성                          | 논리명 보기     | 물리명 보기                                                                                                |
| ----------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------- |
| `domain`이 있고 사전에 있다   | 도메인의 `name` | `resolveType(model, attribute, dbms)`가 `physical`이면 그 `text`, `logical`이면 그 `type`의 논리 타입 표기 |
| `domain`이 있는데 사전에 없다 | `domain`의 ID   | 위와 같다(`none`이면 빈 칸)                                                                                |
| `type`만 있다                 | 논리 타입 표기  | 위와 같다                                                                                                  |
| 둘 다 없다                    | 빈 칸           | 위와 같다(속성의 `physical.types`만으로 `physical`이 올 수 있다. `none`이면 빈 칸)                         |

논리 타입 표기는 `base`, 길이가 있으면 `base(length)`, 정밀도가 있으면 `base(precision)`이나 `base(precision,scale)`다. `dbms`는 `model.manifest?.data.targets?.[0]?.dbms`이고, 글이 아니면(`targets`가 없거나 비었거나 `model.yaml`이 깨졌다) **빈 글 `''`**이다. 코어의 서명은 `resolveType(model, attribute, dbms: string)`이라 셋째 인자를 빼면 타입 검사에 걸린다. `''`를 주면 코어는 속성과 도메인의 `physical.types['']`를 찾고, 스키마가 DBMS 키를 `^[a-z][a-z0-9]*$`로 묶으므로 검증을 통과한 모델에서는 언제나 못 찾아 논리 타입(`logical`)이나 `none`을 준다(예제의 속성 36개에서 돌려 봄: 모두 `logical`). 스키마를 어긴 모델에 빈 키가 있어 `physical`이 오면 그 `text`를 그대로 보인다(문제 목록에 그 오류가 있다). 화면의 도우미 `typeText(model, attribute, names)`(`src/view/`) 하나만 `resolveType`을 부른다. 테스트: `targets`를 뺀 예제의 사본에서 물리명 보기의 타입이 논리 타입 표기와 같다.

### E.2 격자 (결정 6)

- 놓을 엔터티는 그 탭의 엔터티 전부 가운데 배치 노드가 없는 것이다(필터·이름 설정과 상관없다. 격자는 그 둘에 따라 움직이지 않는다). 놓은 뒤에 그리지 않을 것을 뺀다.
- 놓을 엔터티를 ID의 코드 단위 순으로, 열 수 `ceil(sqrt(n))`, 왼쪽에서 오른쪽, 위에서 아래로 놓는다.
- 열 간격 340(상자 너비 196), 첫 상자 `(40, 40)`. 한 줄의 높이는 그 줄에서 가장 큰 상자의 **배치용 높이** + 80이다. 배치용 높이는 그 탭의 표시 수준으로 계산하되 이름 설정의 범위로 속성 줄을 빼지 않은 높이다(논리 전용과 물리 전용 속성을 모두 센다. P-48). 그래서 이름 설정을 바꿔도 격자가 움직이지 않는다. 그려지는 상자의 높이는 FR-12대로이고 배치용 높이보다 작거나 같다.
- 배치 파일이 일부만 놓았으면 격자의 첫 줄은 `y = (놓인 상자들의 가장 아래) + 80`, `x = 40`에서 시작한다. "놓인 상자들의 가장 아래"도 그 탭의 배치 노드가 있는 엔터티 전부의 배치용 높이로 잰다.
- 예제의 `party`(표시 수준 `attribute`, 논리명): `address`, `corporate_customer`, `customer`, `personal_customer`가 2열로 `(40, 40)`, `(380, 40)`, `(40, y2)`, `(380, y2)`이고 `y2 = 40 + max(배치용 높이(address), 배치용 높이(corporate_customer)) + 80`이다(이 넷에는 한쪽 전용 속성이 없어 그려지는 높이와 같다).

### E.3 바깥 상자 (결정 18)

- 대상: 탭의 영역에 없고, 그려진 영역 엔터티와 관계(어느 쪽 끝이든)나 서브타입(슈퍼타입이나 멤버)으로 바로 이어진 엔터티. 필터와 범위(FR-12)를 똑같이 거른다. 관계·서브타입은 그려지는 것(이름 설정에 맞는 범위)만 센다(AC-20과 같다). 드러내기의 "가진다"(FR-14)와 선택 풀기(FR-12)도 같은 판정이다.
- 크기 196 × 32(머리만. 이름은 보조 글자색, 테두리는 회색 2px 점선). 표시 수준과 상관없다.
- 자리: ID 순으로 `k = 0, 1, …`이라 하면 `x = (영역 상자들의 가장 오른쪽) + 144`, `y_k = (영역 상자들의 가장 위) + k × 80`이다. 48은 상자 사이의 틈(한 상자의 아래끝에서 다음 상자의 위끝까지)이고 상자 높이 32를 더해 80이다. 영역에 상자가 없으면 바깥 상자도 없다.
- 예(예제 `sales`, 논리명): 영역 상자의 가장 오른쪽은 `product`의 916, 가장 위는 40이다. 바깥 상자 `category`, `corporate_customer`, `personal_customer`, `tag`가 `x = 1060`, `y` 40, 120, 200, 280이다.

### E.4 관계선의 길 (결정 19)

1. **변 고르기**: 배치의 `parentSide`·`childSide`가 있으면 그것. 없는 쪽은 두 상자의 사각형으로 정한다: 가로로 겹치지 않으면(한 상자의 오른쪽 끝이 다른 상자의 왼쪽 끝보다 왼쪽) 마주 보는 `right`·`left`, 아니고 세로로 겹치지 않으면 마주 보는 `bottom`·`top`, 둘 다 겹치면 `right`·`right`다.
2. **붙는 점**: 엔터티 상자의 변마다 거기 붙는 선들(관계선과 서브타입 선. 꺾임점이 있는 선도 든다. 서브타입 기호 쪽 끝은 나누지 않는다: E.6)을 (상대 끝 상자 가운데의 그 변 방향 좌표, `view()`의 엣지 `id`) 순으로 세워 변을 `n + 1`로 나눈 점에 차례로 붙인다. 둘째 열쇠는 관계 ID나 서브타입 선의 `<서브타입 id>:super`·`<서브타입 id>:<멤버 엔터티 id>`(부록 F. `members[].entity`이고 `members[].id`가 아니다)이고 코드 단위 순으로 견준다. 그래서 한 서브타입의 멤버 선끼리는 첫째 열쇠가 같으면 멤버 엔터티 ID의 코드 단위 순이다. 꺾임점이 있는 선은 `n`과 차례에 들어 제 자리를 차지하되 그 자리는 비워 두고, 그 선만 첫(끝) 꺾임점을 그 변에 내린 점(변의 범위로 자른다)에 붙는다. 같은 변의 다른 선이 꺾임점이 있는 선과 붙어 나란히 가지 않게 하려는 것이다. 좌표는 정수로 반올림한다.
3. **꺾임점이 없을 때**: 두 붙는 점을 직각 세 토막으로 잇는다. 마주 보는 가로 변이면 가운데 `x`에서 꺾고, 세로 변이면 가운데 `y`에서 꺾는다. 변의 방향이 서로 직각이면 두 토막(모서리 하나)이고, 첫 토막은 시작 변에 수직으로 나간다: 시작 변이 위·아래면 꺾는 점은 `(sx, ey)`, 왼·오른쪽이면 `(ex, sy)`다(`(sx, sy)`는 시작 끝, `(ex, ey)`는 다른 끝). 시작은 관계의 부모 끝, 슈퍼 선은 슈퍼타입의 아래다(멤버 선은 E.6). 같은 방향의 변(`right`·`right`)이면 더 바깥 쪽 변에서 24 나가서 꺾는 세 토막이다. 길이 0인 토막은 뺀다.
4. **꺾임점이 있을 때**: 붙는 점 → 꺾임점들 → 붙는 점을 차례로 잇는다. 이웃한 두 점이 가로세로로 나란하지 않으면 가로 먼저 가는 모서리 하나를 끼운다.
5. **재귀 관계**: 언제나 이 규칙이다(배치의 변·꺾임점을 쓰지 않는다). 부모 끝은 `right` 변의 위에서 1/3, 자식 끝은 `bottom` 변의 오른쪽에서 1/3. 오른쪽으로 32, 아래로 상자 아래 32까지, 왼쪽으로 자식 끝의 `x`까지, 위로 들어온다(네 토막). 2번의 나누기에 끼지 않는다.
6. **점선의 이어짐**: 비식별 선의 선분 `k`의 `stroke-dashoffset`은 앞 선분들의 길이 합을 10(대시 6 + 틈 4)으로 나눈 나머지다.
7. **토막과 좌표**: 어느 길에서든 길이 0인 토막만 버리고, 한 줄로 이어지는 토막을 합치지 않는다. 계산한 좌표는 모두 `Math.round`한다(붙는 점, 3번의 가운데, 24 나가는 선, 재귀의 1/3 점).

예(예제 `sales`, 표시 수준 `attribute`, 논리명. 높이는 `address` 129, `customer` 129, `order` 177이라 `order`의 아래는 217이다): `order_bills_to`는 `address`(40, 320)의 `right`, `order`(380, 40, 너비 240)의 `bottom`, 꺾임점 `(520, 380)`이다(배치 파일의 것). 부모 끝은 `(236, 380)`, 자식 끝은 `(520, 217)`이고 길은 `(236, 380) → (520, 380) → (520, 217)` 두 토막이다. 비식별이라 `<path>`가 둘이다.

같은 탭의 `order_ships_to`(배치에 엣지가 없다)는 변을 1번으로 고른다: 가로로 겹치지 않으므로 `address`의 `right`, `order`의 `left`다. `address`의 오른쪽 변(y 320~449)에는 `order_bills_to`와 `order_ships_to` 둘이 붙어 `n = 2`이고, 첫째 열쇠(`order` 가운데의 y 128.5)가 같아 엣지 `id` 순으로 `order_bills_to`가 첫 자리(y 363, 비워 둠), `order_ships_to`가 둘째 자리 `(236, 406)`이다. `order`의 왼쪽 변(y 40~217)에는 `customer_places_order`(상대 가운데 y 104.5)와 `order_ships_to`(384.5)가 이 차례로 붙어 `(380, 99)`, `(380, 158)`이다. 그래서 `order_ships_to`의 길은 `(236, 406) → (308, 406) → (308, 158) → (380, 158)` 세 토막이고, `order_bills_to`의 첫 토막(y 380)과 26 떨어진다(꺾임점이 있는 선을 `n`에서 빼면 `(236, 385)`에 붙어 5 떨어진 채 x 236~308을 나란히 간다).

### E.5 끝 기호

기호는 붙는 점에서 선을 따라 안쪽으로 그린다(선의 마지막 토막 방향). 길이는 흐름 좌표다. 모두 실선 2px이고 관계마다 `<path>` 하나에 담는다(동그라미는 호 둘).

| 기호     | 모양                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 막대     | 붙는 점에서 10 떨어진 곳에 선과 직각인 길이 12의 선                                                                                   |
| 동그라미 | 붙는 점에서 18 떨어진 곳이 가운데인 반지름 4의 원(채움은 캔버스 바탕색)                                                               |
| 까치발   | 붙는 점에서 12 떨어진 선 위의 점에서 변 위의 세 점(붙는 점, 그 양옆 6)으로 가는 선 셋                                                 |
| 조합     | 까치발과 막대·동그라미가 함께면 막대는 16, 동그라미는 22 떨어진 곳이다. `exactly`의 `count`는 붙는 점에서 26 떨어진 곳 옆에 10px 글자 |

### E.6 서브타입 기호

- 기호(지름 28)의 가운데는 `x = 슈퍼타입 상자의 가운데`, `y = 슈퍼타입의 아래 + 54`다. 한 슈퍼타입에 그려진 묶음(FR-13의 그리는 조건)이 둘 이상이면 그 묶음을 ID 순으로 세어 `x`를 44씩 오른쪽으로 민다.
- 밑줄: 동그라미 아래 4와 8에 길이 28의 가로선(`complete`는 둘, `incomplete`는 위의 하나).
- 기호는 크기 28 × 36의 상자(동그라미와 밑줄)로 본다. 그 상자는 `(cx − 14, cy − 14)`에서 시작하고 가운데는 `(cx, cy + 4)`다(`(cx, cy)`는 동그라미의 가운데).
- 기호 쪽 끝은 나눠 붙이지 않는다(E.4의 2번에 끼지 않는다). 슈퍼 선은 기호 위 가운데 `(cx, cy − 14)`에서 끝나고, 멤버 선은 모두 기호 아래 가운데 `(cx, cy + 22)`에서 나간다. 엔터티 변의 나누기(E.4의 2번)에서 기호 쪽 상대의 가운데는 28 × 36 상자의 가운데 `(cx, cy + 4)`다.
- 슈퍼 선: 슈퍼타입의 `bottom`(E.4의 나누기에 낀다) → 기호의 위. 길은 E.4의 3번이다.
- 멤버 선: 기호 아래 가운데 `(cx, cy + 22)`에서 먼저 24 내려가 `yb = cy + 46`에 닿은 뒤 멤버의 붙는 점 `(ax, ay)`로 간다. 멤버 쪽 변은 28 × 36 상자와 멤버 상자 사이의 E.4의 1번 규칙이다. 그 변이 위·아래면 `(cx, cy + 22) → (cx, yb) → (ax, yb) → (ax, ay)`, 왼·오른쪽이면 `(cx, cy + 22) → (cx, yb) → (ax ∓ 24, yb) → (ax ∓ 24, ay) → (ax, ay)`다(변의 바깥으로 24. 왼쪽 변이면 −, 오른쪽 변이면 +). 길이 0인 토막은 버린다.
- 판별 속성의 이름은 기호 오른쪽 8에 11px 보조 글자다.

### E.7 관계선 층 (결정 27, FR-14)

**층**: `<ViewportPortal>` 안에 `<svg data-testid="relationships">` 하나. `position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; z-index: -1`. 뷰포트의 변환을 그대로 받으므로 안의 좌표는 흐름 좌표다. 관계마다 `<g data-testid="edge-<id>">`(선분 `<path>`들과 끝 기호 `<path>` 하나. 단계 `head`·`box`에서는 실선 `<path>` 하나), 서브타입 선마다 `<g data-testid="subtype-link-…">`다. 선마다 `memo`한 구성요소이고 키는 ID다.

**고르기**: 배율 `z`에서 타일 한 변은 `t = 512 × 2^max(0, ceil(log2(1 / z)))`(흐름 좌표)다. 화면의 흐름 사각형 `[-x/z, -y/z, (W - x)/z, (H - y)/z]`를 바깥쪽 타일 선까지 넓힌 사각형과, 길의 점들을 싼 사각형을 사방 40 넓힌 것이 겹치면 그 선을 그린다. 층은 뷰포트 저장소를 `"t,c0,r0,c1,r1"`(타일 번호) 글자를 내는 선택자로 구독하므로 화면이 타일 선을 넘을 때만 다시 고른다. 단계도 같은 층이 구독해 선마다 넘긴다.

**돌려 본 것**(2026-12-02. 스파이크의 사본, `@xyflow/react` 13.0.3, 헤드리스 Chromium 159.0.8154.6, 창 1000×600. 모두 `onlyRenderVisibleElements`):

| 장면                                                                                                                                                | React Flow의 직접 만든 엣지(길은 `data`의 점들)                                                                                             | 우리 층                |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| (a) 상자 A `(0, 0)`, B `(0, 2000)`, 길 `(196, 40) → (1500, 40) → (1500, 2040) → (196, 2040)`, 화면은 `x` 1200~2200·`y` 800~1400(세로 토막만 지난다) | 엣지의 DOM이 없다                                                                                                                           | 그려지고 화면과 겹친다 |
| (b) 상자 R `(0, 0)` 196×80의 재귀 고리(오른쪽으로 32), 화면은 `x` 200부터                                                                           | 없다. 상자를 화면에 넣으면 생기고 다시 빼면 사라진다                                                                                        | 세 때 모두 그려진다    |
| (c) A는 화면 안, C는 `(50000, 50000)`. 그리고 나중에 더한 D `(-40000, 100)`                                                                         | `Handle`이 있는 노드면 그려진다(노드는 화면 밖이어도 처음에 한 번씩 그려졌다). `Handle`이 없으면 오류 `008`과 함께 어디서도 그려지지 않는다 | 그려진다               |

우리 층의 겹침 차례(상자를 가로지르는 선 하나): `elementsFromPoint`가 상자 위에서 상자 → 선 → 바탕, 빈 곳에서 선 → 바탕의 차례였고, `pointer-events: none`에서 선 위의 상자를 누르면 상자가 선택됐다.

**비용**(스파이크의 `bench.mjs` 그대로: 1920×1080, 같은 입력과 지표. 설정 `cull=1&dash=lines&lod=0.5&lod2=0.3&mk=path`. 단위 ms. 우리 층은 같은 합성 모델의 관계를 위 규칙으로 그렸다):

| 모델과 방식                          | 100% 이동   | 100% 확대   | 전체 보기 이동 | 전체 보기 확대 | 확대의 BMF p95 | 첫 그리기 | 힙    |
| ------------------------------------ | ----------- | ----------- | -------------- | -------------- | -------------- | --------- | ----- |
| 363, P4 보고서(React Flow 엣지, 3회) | 4.6~4.8     | 5.1~5.3     | 7.0            | 5.7~5.9        | 21.2~24.6      | 465~533   | 28 MB |
| 363, React Flow 엣지(이번에 1회)     | 4.5         | 5.0         | 7.3            | 5.7            | 18.9, 20.9     | 488       | 29 MB |
| **363, 우리 층(3회)**                | **3.5~3.6** | **3.8~4.0** | **5.9**        | **4.5~4.6**    | 14.5~18.4      | 393~435   | 23 MB |
| 1,000, React Flow 엣지(1회)          | 5.5         | 7.3         | 17.7           | 10.5           | 29.9, 38.7     | 1,183     | 74 MB |
| **1,000, 우리 층(1회)**              | **4.0**     | **4.9**     | **12.3**       | **7.0**        | 20.3, 22.7     | 990       | 55 MB |

이동·확대의 값은 프레임당 메인 스레드 바쁨의 평균이다(예산 15 ms). 층이 다시 고른 횟수는 363에서 100% 이동(마우스 이동 250번) 19번 이하, 100% 확대(휠 120번) 59번, 전체 보기 이동 1번, 전체 보기 확대 66번이었다. 100%에서 DOM에 있던 선은 514개 가운데 190개였다(React Flow 엣지는 168개. 타일까지 넓혀 고르기 때문이다).

**이 측정이 말하지 않는 것**: 길은 스파이크의 계단 선 세 토막이고 선 굵기 1px, 선택 강조 없음이다(E.4의 길과 2px는 AC-13이 구현한 것으로 잰다). 분석에서 같은 층을 2px로 한 번 재면 363에서 3.6 / 3.9 / 6.0 / 4.5 ms로 1px와 거의 같았고, 늘어난 것은 다른 스레드의 래스터 작업뿐이다(본문 7장 7). 1,000 테이블과 React Flow 엣지의 재측정은 한 번씩이다. 같은 컴퓨터에서 다른 가벼운 일이 돌고 있었다(부하 평균 0.4~1.9).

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
    tabs: string[]; // 주제영역 ID나 '*'(전체)
    activeTab: string | null; // 주제영역 ID나 '*'
    selection: { entity: string; attribute?: string } | null;
    names: 'logical' | 'physical'; // 열린 탭의 것
    level: 'entity' | 'key' | 'attribute';
    schemaFilter: string | null | undefined; // undefined는 전체
    zoom: number;
    tier: 'full' | 'head' | 'box';
    watch: 'observer' | 'polling' | 'off';
    generation: { folder: number; model: number }; // FR-08의 세대
    revision: number; // 모델이 실제로 바뀐 횟수
    reloads: number; // 다시 읽기를 마친 횟수(같아서 그대로 둔 것 포함)
    issues: { errors: number; warnings: number };
    notices: string[]; // 떠 있는 알림 띠의 종류
  };
  model(): ReadonlyModel | null; // @erdmaker/core의 타입
  issues(): readonly Issue[];
  view(): {
    tab: string | null; // 주제영역 ID나 '*'
    nodes: {
      // 차례: 엔터티 상자(ID 순), 바깥 상자(ID 순), 서브타입 기호(ID 순)
      id: string; // 엔터티 ID. 서브타입 기호는 `subtype:<서브타입 id>`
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
      // 차례: 관계와 서브타입 선 모두를 `id`의 코드 단위 순
      id: string; // 관계 ID, 또는 `<서브타입 id>:<멤버 엔터티 id | super>` (멤버 엔터티 id는 `members[].entity`)
      kind: 'identifying' | 'non-identifying' | 'many-to-many' | 'subtype';
      parent: string; // 노드 id. `<st>:super`는 슈퍼타입, `<st>:<멤버>`는 `subtype:<st>`
      child: string; // 노드 id. `<st>:super`는 `subtype:<st>`, `<st>:<멤버>`는 그 멤버
      dashed: boolean; // 서브타입 선은 false
      points: { x: number; y: number }[]; // 붙는 점과 모서리. 선분 수는 length - 1
    }[];
  };
  whenIdle(): Promise<void>; // 지금 세대가 한가해질 때(FR-18, 부록 I.1)
  openOpfsFolder(name: string): Promise<void>; // 시험용
}
```

서브타입 노드(`kind: 'subtype'`): `id`는 `subtype:<서브타입 id>`(엔터티와 같은 ID여도 겹치지 않는다. React Flow의 노드 ID도 같다), `x = cx − 14`, `y = cy − 14`, `width` 28, `height` 36(부록 E.6의 28 × 36), `title`은 판별 속성의 보이는 이름(판별 속성이 없으면 `''`, 그 속성을 찾지 못하면 그 ID), `rows`는 비어 있다. 서브타입 선의 엣지 `id`와 `data-testid`(`subtype-<id>`, `subtype-link-…`)는 접두 없이 그대로다.

F10이 더한 것: `execute(command)`, `undo()`, `redo()`, `commands()`(실행한 명령의 기록)와 `state().edit`([F10 스펙](./canvas-edit-entity.md) 부록 F). F14가 더할 것: 변경안과 비교의 상태. 이름과 뜻을 바꾸지 않고 더하기만 한다.

## G. E2E

### G.1 `agent-browser` 시나리오 (개발 서버 4310)

| #   | 하는 일                                                                                                           | 확인                                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | 주소를 열고 `open-example`을 누른다                                                                               | `app-shell`이 보이고 `__erd.state()`의 `status`가 `ready`, `folder.kind`가 `opfs`, `issues`가 0·0. `tree-area-catalog`, `-party`, `-sales`가 있다                                   |
| S2  | `tree-area-sales`, `tree-area-party`를 차례로 누른다                                                              | `tab-area-sales`, `tab-area-party`가 있고 `activeTab`이 `party`. 탭은 S1에서 열린 기본 탭 `catalog`까지 셋이다. `tree-area-sales`를 다시 눌러도 셋이고 `activeTab`이 `sales`가 된다 |
| S3  | (S2 끝의) `sales` 탭에서 `names-physical`, `level-key`를 누른다                                                   | `node-order`의 머리가 `ORDERS`, `view()`의 `order` 줄이 넷. 화면을 찍어 실선·점선·까치발을 눈으로 본다(디자인 리뷰)                                                                 |
| S4  | `search-input`에 `주문`을 넣고 첫 속성 결과를 누른다                                                              | `selection.entity`와 `attribute`가 그 결과의 것, `attr-row-<id>`에 `data-highlighted`                                                                                               |
| S5  | 페이지에서 OPFS의 `example-shop/entities/tag.yaml`의 `name`을 고쳐 쓴다(`navigator.storage`를 시험이 직접 부른다) | `revision`이 1 오르고 `entity-row-tag`의 글이 바뀔 때까지 되풀이해 본다(한도 3초. `state().watch`가 `polling`이면 8초). `whenIdle()`만 기다리지 않는다. 탭과 선택은 그대로다        |
| S6  | `#/m/./area/sales/table/order`로 연다(새로고침)                                                                   | 고르지 않고 열리고 `selection.entity`가 `order`, `node-order`에 `data-selected`                                                                                                     |
| S7  | `fit-view`, `zoom-out`을 여러 번 누른다                                                                           | `canvas`의 `data-tier`가 `head`, `box`로 바뀌고 `node-order-attr-ord_no`가 없다                                                                                                     |
| S8  | `entity-row-customer`를 누르고 `panel-tab-issues`를 누른다                                                        | 속성 표가 보였다가 `issue-empty`가 보인다                                                                                                                                           |

### G.2 Playwright 파일 (`packages/web/e2e/`)

설정은 `packages/web/playwright.config.ts`이고 루트 스크립트가 `-c packages/web`으로 부른다(FR-01. 산출물이 `packages/web/test-results/`에 생긴다).

`example`, `models`, `tree`, `filter`, `url`, `search`, `canvas`, `watch`, `drop`, `reopen`, `adapter`, `broken`, `dictionary`, `unsupported`, `pwa`, `a11y`, `structure`(이상 프로젝트 `e2e`), `perf`(프로젝트 `perf`). 공통 도우미 `e2e/support/`: OPFS에 파일 묶음을 쓰기, 예제의 사본 만들기, CDP 끌어놓기(`Input.dispatchDragEvent`에 `files`), `whenIdle` 기다리기, 밖에서 쓴 뒤의 되풀이 단언(`expect.poll`에 FR-07의 한도), `FileSystemObserver`를 지우는 초기 스크립트(훑기), 363 테이블 픽스처(시험 안에서 `syntheticDdl(syntheticSchema(SYNTHETIC_SEED), 'postgresql')` → `importDdl` → `serializeModel`. 약 0.7초), `dist`의 사본을 내는 작은 정적 서버(기준 경로를 고를 수 있고 모든 응답에 `Cache-Control: max-age=600`을 보낸다). 끌어놓기 시험은 임시 폴더(`os.tmpdir()` 아래)를 쓰고 끝나면 지운다. 저장소의 예제 원본은 고치지 않는다.

`pwa.spec`의 설치 가능 검사(AC-05): 본 페이지는 보통 컨텍스트에서, 매니페스트 링크를 뺀 대조 페이지는 `browser.newContext({ serviceWorkers: 'block' })`로 만든 새 컨텍스트에서 연다(서비스 워커가 맡은 페이지는 대조 페이지로의 탐색에도 캐시한 `./`를 준다). 그 컨텍스트에서 대조 페이지는 `["in-incognito", "no-manifest"]`다.

`pwa.spec`의 오프라인 시험(AC-06)은 둘 다 본다: (가) 기억한 예제가 오프라인에서 저절로 열리고 `order`가 선택된다. (나) 앱 페이지를 모두 닫고 기억을 지운 뒤(CDP `Storage.clearDataForOrigin`, `storageTypes: "indexeddb"`. 캐시 저장소는 남는다) 오프라인에서 `open-example`을 눌러 열린다. 앱 페이지로 탐색하면 서비스 워커가 앱을 부팅하므로 페이지 안의 `deleteDatabase`를 쓰지 않는다.

`pwa.spec`의 새 버전 시험(AC-30): `dist`를 임시 폴더에 복사해 정적 서버(`Cache-Control: max-age=600`. `vite preview`는 `no-cache`라 HTTP 캐시의 회귀를 가린다)로 열고(캐시 `erdmaker-<v1>`), 사본의 `example-shop.json`에서 엔터티 이름 하나를 고친 뒤 빌드 플러그인의 같은 함수(`precacheVersion`과 `sw.js` 만들기)로 사본의 `sw.js`를 다시 만든다. 페이지에서 `registration.update()`를 부르고 새 워커의 `statechange`가 `activated`가 되고 `controllerchange`가 올 때까지 기다린 뒤 새로 연다. 그다음 `caches.keys()`가 `erdmaker-<v2>` 하나가 되는 것과 "예제 모델 열기"가 고친 이름을 보이는 것을 한도 10초로 되풀이해 단언한다. `whenIdle()`은 서비스 워커를 기다리지 않는다. `install`이 `cache: 'reload'`로 받지 않으면(FR-17) 새 캐시에 옛 `example-shop.json`이 담겨 이 시험이 실패한다(분석에서 재현했다).

`structure.spec`의 (마)는 부록 E.7의 세 장면을 OPFS에 쓴 작은 모델로 연다.

## H. 사람이 한 번 확인할 것 (FR-20, AC-07, AC-10)

실제 Chrome 정식판(가능하면 Edge도)에서 `pnpm build` 뒤 `pnpm --filter web preview`(4311)로 한다. 약 10분. 결과와 브라우저 버전·OS를 결정 기록에 적는다.

| #   | 하는 일                                                                          | 기대                                                                                                                                           |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | "폴더 열기"로 예제의 사본 폴더를 고른다                                          | 읽기 권한 확인 뒤 모델이 열린다                                                                                                                |
| H2  | 브라우저를 완전히 끄고 다시 열어 같은 주소로 간다                                | "다시 열기" 버튼이 보이고, 누르면 권한 확인(세 갈래)이 뜬 뒤 다시 고르지 않고 열린다. "방문할 때마다 허용"을 고른 뒤에는 버튼 없이 바로 열린다 |
| H3  | 연 채로 편집기에서 엔터티 파일을 고쳐 저장하고, `git checkout`으로 되돌린다      | 두 번 다 새로고침 없이 반영된다                                                                                                                |
| H4  | 주소창의 설치 아이콘으로 설치하고, 미리보기 서버를 끈 뒤 앱을 띄운다             | 앱 창이 열리고 예제 열기와 H1의 폴더 다시 열기가 된다                                                                                          |
| H5  | 프로젝트 폴더(모델 둘과 공용 `dictionary/`)와 그 안의 모델 폴더 하나를 각각 연다 | 앞은 사전이 읽히고 뒤는 FR-03의 알림 띠가 뜬다                                                                                                 |

## I. 세대와 시간 (FR-07, FR-08, FR-18, AC-11, AC-29)

### I.1 일마다의 세대

| 일                                                  | 쥐는 세대  | 견주는 자리(다르면 버린다)                       | `whenIdle()`이 기다리나            |
| --------------------------------------------------- | ---------- | ------------------------------------------------ | ---------------------------------- |
| 폴더 열기(`findModels`, 첫 `loadModel`)             | 폴더, 모델 | `await`마다, 상태를 적기 전                      | 지금 세대의 것만                   |
| 모델 전환의 읽기                                    | 폴더, 모델 | 상태·주소·알림을 적기 전                         | 지금 세대의 것만                   |
| 다시 읽기(두 `probeRoot` 포함)                      | 폴더, 모델 | 같다. 모델 세대만 다르면 버리고 신호 하나로 친다 | 지금 세대의 것만                   |
| 다시 해 보기의 300 ms 타이머                        | 폴더, 모델 | 타이머가 울릴 때                                 | 기다린다                           |
| 감시의 콜백, 훑기 한 번, `visibilitychange`·`focus` | 폴더       | 신호로 치기 전(옛 폴더의 것은 신호가 아니다)     | 기다리지 않는다(아직 오지 않은 것) |
| 모으기 타이머(300 ms, 가장 길게 2초)                | 폴더       | 울릴 때                                          | 기다린다                           |
| 줄 선 다시 읽기(읽는 동안 온 신호)                  | 폴더       | 시작할 때                                        | 기다린다                           |
| 기억 쓰기(500 ms 뒤, `put`)                         | 폴더       | `put` 직전                                       | 기다린다                           |
| 캔버스의 두 프레임                                  | —          | —                                                | 마지막 상태 변경 뒤의 둘           |

버려진 일은 `reloads`를 올리지 않고 알림 띠를 내지 않는다. `whenIdle()`은 위에서 "기다린다"인 것이 지금 세대에 하나도 없을 때 풀리고, 기다리는 사이에 세대가 바뀌면 처음부터 새 세대를 본다. 폴더가 열려 있지 않으면(`start`, `unsupported`) 두 프레임 뒤에 풀린다.

### I.2 미룬 약속 시험 (단위)

어댑터와 감시를 대역으로 바꿔, 읽기가 시험이 풀어 줄 때까지 끝나지 않게 한다(`createMemoryFileSystem`을 감싼 미루는 어댑터).

| #   | 차례                                                                                  | 기대                                                                                                              |
| --- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| G1  | 모델 `a`의 다시 읽기 시작 → `b`로 전환(읽기 끝) → `a`의 읽기를 풀어 줌                | `state().model`이 `b`, 모델·문제·알림·주소가 `b`의 것. 버려진 뒤 `b`의 다시 읽기가 한 번 돈다(신호를 잃지 않는다) |
| G2  | `a`로 전환 시작 → 곧바로 `b`로 전환 시작 → `b`를 먼저, `a`를 나중에 풀어 줌(거꾸로도) | 어느 차례든 `b`다                                                                                                 |
| G3  | 폴더 A의 읽기 시작 → 폴더 B를 엶(끝) → A의 읽기를 풀어 줌                             | B 그대로다. 기억 저장소(메모리 구현. 부록 C)의 `folder`가 B, `state`에 A의 모델이 없다                            |
| G4  | 폴더 A에서 탭을 바꿈(기억 쓰기가 500 ms를 기다리는 중) → B를 엶 → 시계를 1초 돌림     | A의 쓰기가 일어나지 않는다                                                                                        |
| G5  | 폴더 A를 연 채 B를 엶 → A의 감시 콜백을 부름, A의 모으기 타이머가 울림                | 다시 읽기가 시작되지 않는다(`reloads` 그대로). A의 감시는 끊겨 있다(`disconnect`가 불렸다)                        |
| G6  | 신호 하나(모으기 타이머가 도는 중)에서 `whenIdle()`                                   | 다시 읽기가 끝나고 두 프레임 뒤에야 풀린다                                                                        |
| G7  | 다시 읽는 동안 신호가 또 옴 → `whenIdle()`                                            | 줄 선 둘째 다시 읽기까지 끝난 뒤에 풀린다                                                                         |
| G8  | `whenIdle()`을 기다리는 동안 다른 모델로 전환                                         | 새 모델의 읽기가 끝난 뒤에 풀린다                                                                                 |

### I.3 훑기의 시간 (FR-07의 8초)

훑기 한 번의 시간을 `S`, 다시 읽기(읽기와 그리기)를 `L`이라 하자. 가장 늦은 경우는 훑기가 그 파일을 막 지난 뒤에 쓴 것이다: 그 훑기의 나머지(`S`까지) + 3초 + 다음 훑기(`S`. 신호는 훑기가 끝날 때 난다) + 모으기 300 ms + `L`, 곧 `3.3초 + 2S + L`이다. 잰 값(분석, 본문 7장 11): 예제(29 파일, 끌어놓은 진짜 폴더, 5회)의 `S`가 20~23 ms, `loadModel`이 78~90 ms(첫 회만 179), `findModels` 7~9 ms, `validateModel` 1~4 ms다. 식에 넣고 그리기 몫 0.1초를 더해도 가장 늦은 반영이 약 3.6초라 8초 한도는 넉넉하다(8초는 느린 러너의 몫을 둔 한도다). 844 파일의 `S`는 OPFS 0.37~0.45초, 진짜 폴더 0.48~0.52초다(점검 보고서의 764 파일 약 0.37초와 비슷하다).

가짜 시계 시험(단위. 가짜 핸들이라 `S = 0`): 훑기가 `T`에 끝난 뒤 `T + 1 ms`에 파일을 고친다. `T + 2,999 ms`까지 다시 읽기가 시작되지 않고, `T + 3,000 ms`의 훑기가 신호를 내며, `T + 3,299 ms`에도 시작되지 않고 `T + 3,300 ms`에 시작된다. 문서가 숨겨져 있으면 훑지 않고, 다시 보이면 신호 하나다. 보임과 초점은 가짜 문서로 바꾼다(헤드리스 Chromium에서는 `visibilitychange`·`focus`가 오지 않으므로 Playwright는 이것을 보지 않는다. FR-07).
