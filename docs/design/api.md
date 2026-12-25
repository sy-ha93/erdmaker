# API 설명서

2026-12-24 기준. erdmaker에는 HTTP API가 없다. 바깥에서 부르는 길은 다섯이고, 이 문서는 각각이 무엇을 받고 무엇을 하며 어떻게 실패하는지 적는다.

| 길 | 부르는 쪽 | 절 |
| --- | --- | --- |
| 코어 라이브러리 `@erdmaker/core` | TypeScript 코드 | 1 |
| 코어 명령(JSON) | 화면, MCP, 스크립트 | 2 |
| 명령줄 `erdmaker` | 사람, CI | 3 |
| MCP 서버 `erdmaker-mcp` | AI 에이전트 | 4 |
| `window.__erd` | 시험, 브라우저 콘솔 | 5 |

명령과 도구의 필드는 [API 필드 표](./api-tables.md)에 있다(코드에서 만든 것이라 언제나 맞다).

## 1. 코어 라이브러리

### 파일

| 이름 | 하는 일 | 실패 |
| --- | --- | --- |
| `FileSystemAdapter` | `readText`, `writeText`, `list`, `remove` 넷을 가진 인터페이스. 경로는 연 폴더 기준이고 `/`를 쓴다 | 없는 파일의 `readText`는 `FileNotFoundError` |
| `createMemoryFileSystem(files)` | 메모리 구현. 시험과 미리 보기용 | |
| `createNodeFileSystem(root)` | Node 구현(`@erdmaker/core/node`) | 심볼릭 링크는 읽지 않는다 |

### 모델 읽기와 쓰기

| 이름 | 하는 일 | 돌려주는 것 |
| --- | --- | --- |
| `loadModel(fs, dir)` | 모델 폴더를 읽는다. 읽지 못한 파일은 빼고 문제로 적는다 | `{ model, issues, positions }`. `positions`는 문제의 줄·칸을 찾는 색인 |
| `validateModel(model)` | 파일 사이의 규칙을 본다 | `Issue[]` |
| `serializeModel(model)` | 모델을 파일 글로 바꾼다. 쓰지 않는다 | 경로와 글의 목록 |
| `writeModel(fs, model)` | 모델의 파일 가운데 디스크와 글이 다른 것을 쓴다 | 쓴 파일의 목록 |
| `findModels(fs, dir)` | 프로젝트에서 모델 폴더를 찾는다 | `{ models, issues }`. `issues`는 모델 안의 모델(P02) |
| `validateProject(fs, dir)` | 찾은 모델을 모두 읽고 검증한다. P01·P02를 더한다 | 모델마다의 결과 |

`Issue`는 `rule`, `severity`(`error`, `warning`), `file`, `path`(JSON Pointer), `message`, 있으면 `line`, `column`이다.

### 편집

| 이름 | 하는 일 |
| --- | --- |
| `createEditor(model, { reservedFiles })` | 편집기를 만든다 |
| `listReservedFiles(fs, dir)` | 모델에 읽히지 않았지만 자리를 차지한 파일. 새 파일이 덮어쓰지 않게 편집기에 준다 |
| `editor.execute(command)` | 명령 하나를 실행한다. 거부되면 모델이 그대로다 |
| `editor.undo()`, `editor.redo()` | 100칸까지 되돌리고 다시 한다 |
| `writeChanges(fs, before, after)` | 두 모델 사이에 바뀐 파일만 쓰고 지운다. `{ written, removed }`를 돌려준다 |
| `rolenameNeeds(model, query)` | 만들려는 관계에 롤네임이 필요한지, 왜인지, 제안할 이름 |
| `slugify(text)` | 이름에서 ID 재료를 만든다(한글은 로마자) |
| `commandSchemas` | 명령 종류마다의 JSON Schema |

```ts
const fs = createNodeFileSystem('./shop');
const { model } = await loadModel(fs, '');
const editor = createEditor(model, {
  reservedFiles: await listReservedFiles(fs, ''),
});
const result = editor.execute({
  type: 'attribute.create',
  entity: 'order',
  name: '등록일시',
  physical: { name: 'REG_DTM' },
  dataType: { base: 'datetime' },
});
if (result.ok) await writeChanges(fs, model, editor.model);
else console.error(result.code, result.message);
```

### 사전

| 이름 | 하는 일 |
| --- | --- |
| `decomposeTerm(model, name)` | 이름을 사전 단어로 나눈 후보를 50개까지 낸다. 코어가 하나를 고르지 않는다 |
| `namingFor(model, { name, term })` | 이름의 기준(적은 용어, 같은 이름의 용어, 분해)과 물리명·도메인 후보 |
| `resolveType(model, attribute, dbms)` | 속성의 `domain`, `type`, `physical.types`로 그 DBMS에서의 타입과 그것이 어디서 왔는지 |
| `checkNaming(model, positions)` | 속성마다 준수·위반·판정 불가와 준수율 |
| `checkNamingProject(fs, dir)` | `validateProject`에 준수 검사를 더한 것 |

### DDL

| 이름 | 하는 일 |
| --- | --- |
| `exportDdl(model, dialect)` | `text`(SQL), `issues`, `counts`. 오류가 있으면 `text`가 빈 글이다 |
| `importDdl(text, dialect, { modelId, modelName, subjectAreas })` | `model`(오류가 없을 때), `issues`, `counts` |
| `ddlDialects.mysql`, `ddlDialects.postgresql` | 내장 방언. `DdlDialect`를 구현하면 다른 방언을 넘길 수 있다 |
| `exportDbml(model, dialect?)`, `importDbml(text, { dialect, modelId, … })` | DDL의 둘과 같은 꼴. 문제의 자리는 DBML의 줄과 칸 |
| `exportMermaid(model, { names, dialect })` | Mermaid `erDiagram` 글 |
| `exportDocs(model, { template, dialect, date })`, `docsTemplate()` | 엑셀 파일의 `bytes`(서식에 문제가 없을 때), `problems`, `counts`. 기본 서식 |
| `ddlPrerequisites(model, dialect)` | DDL이 쓰지만 만들지 않는 스키마와 사용자 타입, 먼저 실행할 SQL |
| `exportDdlProject(fs, dir, dialect)` | 프로젝트의 모델마다 내보내기 |

### 비교

| 이름 | 하는 일 |
| --- | --- |
| `planDdlMerge(model, imported, dialect, { renames })` | 물리 구조의 다른 것(`items`)과 이름이 바뀐 후보(`candidates`) |
| `ddlMergeCommand(model, imported, dialect, { renames, chosen, subjectArea })` | 고른 것을 옮기는 `batch` 하나 |
| `readWorkbook(bytes)` | `.xlsx`의 시트마다 행 번호와 칸의 글 |
| `ddlAlter(before, after, dialect)` | `ALTER` 초안의 `text`, `statements`, `commented`, `warnings`, 두 쪽의 `issues` |
| `diffModels(before, after)` | ID로 짝지어 추가·삭제·변경의 `items`와 `counts`를 낸다. 배치는 견주지 않는다 |
| `diffProjects` | 어댑터의 폴더 둘을 모델 `id`로 짝지어 비교한다. 읽지 못한 파일이 있으면 비교하지 않고 알린다 |

규칙은 [model-diff 스펙](../specs/model-diff.md)이다.

## 2. 코어 명령의 동작

모두 `{ "type": "…" }`인 JSON이다. 공통 규칙:

- `id`를 주지 않는 `create`는 이름에서 ID를 만들어 결과의 `id`로 돌려준다.
- `set`에 적은 필드만 바뀐다. 지우려면 `unset`에 이름을 적는다.
- `before`는 그 항목 앞에 넣는다. 없으면 맨 끝이다.
- 실행한 결과에 **전에 없던 검증 오류**가 있으면 거부한다.

| 명령 | 동작 | 함께 바뀌는 것 |
| --- | --- | --- |
| `entity.create` | 엔터티를 만든다 | `subjectArea`를 주면 그 영역에 넣는다 |
| `entity.update` | 이름, 정의, 범위, 테이블명 등을 고친다 | |
| `entity.delete` | 엔터티를 지운다 | 그 관계와 서브타입 소속, 자식으로 이주했던 속성, 주제영역과 배치의 자리 |
| `attribute.create` | 속성을 더한다 | |
| `attribute.update` | 속성을 고친다 | 부모 키의 속성이면 자식의 이름·타입. 이주된 속성의 이름을 고치면 롤네임이 된다 |
| `attribute.delete` | 속성을 지운다 | 키에서 빠지고, 이주한 자식 속성도 사라진다 |
| `attribute.move` | 컬럼 순서를 바꾼다 | |
| `key.create`, `key.update`, `key.delete`, `key.move` | PK, AK, 인덱스를 만들고 고치고 지우고 옮긴다 | 관계가 참조하는 키면 자식 속성 |
| `subjectArea.create`, `subjectArea.update` | 주제영역(탭)을 만들고 고친다 | |
| `subjectArea.delete` | 주제영역을 지운다. 엔터티는 남는다 | 그 배치 |
| `subjectArea.addEntities`, `subjectArea.removeEntities` | 엔터티를 넣고 뺀다 | 뺀 엔터티의 배치 자리 |
| `relationship.create` | 관계를 만들고 부모 키를 자식으로 이주한다 | 자식의 속성, 식별이면 자식의 PK. `many-to-many`는 이주하지 않는다 |
| `relationship.update` | 종류, 카디널리티, 참조 키, 참조 동작, 롤네임을 고친다 | 자식의 속성과 PK. `resync: true`는 어긋난 이주를 다시 맞춘다 |
| `relationship.delete` | 관계를 지운다 | 그 관계로만 온 자식 속성 |
| `subtype.create`, `subtype.addMember` | 서브타입 묶음과 멤버를 만든다 | 슈퍼타입의 PK가 멤버의 PK로 이주한다 |
| `subtype.update`, `subtype.updateMember` | 구분 속성, 완전성, 배타성, 구분 값을 고친다 | |
| `subtype.removeMember`, `subtype.delete` | 멤버를 빼거나 묶음을 지운다 | 이주했던 PK. 마지막 멤버를 빼면 묶음도 없어진다 |
| `word.*`, `term.*`, `domain.*` | 사전 항목을 만들고 고치고 지운다 | 엔터티 파일에 옮겨 적지 않는다. 쓰이는 항목을 지우면 거부된다 |
| `layout.placeNodes` | 상자의 `x`, `y`를 적는다 | 그 주제영역의 배치가 없으면 만든다. `resetEdges: true`면 선의 꺾임점과 붙는 변을 없앤다 |
| `layout.update` | 표시 수준과 이름 설정을 적는다 | 위와 같다 |
| `batch` | 명령 여럿을 하나로 실행한다 | 하나라도 거부되면 모두 없던 일. 실행 취소도 한 번. 묶음 안에 묶음은 두지 못한다 |

### 거부 코드

| `code` | 뜻 | 부르는 쪽이 할 일 |
| --- | --- | --- |
| `invalid-command` | 모양이 틀렸다(모르는 필드, 빠진 필드, 너무 큼) | 명령을 고친다 |
| `not-found` | 가리킨 것이 없다 | ID를 확인한다 |
| `ambiguous-target` | 같은 ID가 둘 이상이다 | 파일의 중복을 먼저 고친다 |
| `id-taken` | ID나 파일 자리가 쓰이고 있다 | 다른 ID를 준다 |
| `validation` | 모델이 깨진다. `issues`에 규칙이 있다 | 규칙에 맞게 고친다 |
| `nothing-to-undo`, `nothing-to-redo` | 기록이 없다 | |
| `internal` | 예기치 못한 오류 | 버그로 알린다 |

문구 전부는 [core-commands 부록 B](../specs/core-commands.md)에 있다.

## 3. 명령줄

| 명령 | 하는 일 | 종료 0 | 종료 1 | 종료 2 |
| --- | --- | --- | --- | --- |
| `erdmaker validate <dir>` | 모델이나 프로젝트를 검증한다 | 오류 없음 | 오류 있음 | 검사하지 못함 |
| `erdmaker check-naming <dir>` | 사전 준수율과 위반을 낸다 | 검증 오류 없음(위반은 상관없다) | 검증 오류 | 검사하지 못함 |
| `erdmaker export ddl <dir> --dialect <mysql\|postgresql>` | DDL을 표준 출력에 쓴다 | 썼다 | 오류가 있어 쓰지 않았다 | 내보내지 못함 |
| `erdmaker import ddl <file> --dialect <…> --out <dir> [--no-subject-areas]` | DDL 파일에서 새 모델 폴더를 만든다 | 만들었다 | 오류가 있어 만들지 않았다 | 가져오지 못함 |
| `erdmaker export docs <dir> --out <file.xlsx> [--template <file.xlsx>] [--dialect <…>]` | 엑셀 정의서와 용어사전을 쓴다(덮어쓴다) | 썼다 | 모델이나 서식의 오류 | 내보내지 못함 |
| `erdmaker export template --out <file.xlsx>` | 기본 서식 파일을 쓴다(덮어쓴다) | 썼다 | | 쓰지 못함 |
| `erdmaker export dbml <dir> [--dialect <…>]` | DBML을 표준 출력에 쓴다 | 썼다 | 오류가 있어 쓰지 않았다 | 내보내지 못함 |
| `erdmaker export mermaid <dir> [--names <logical\|physical>] [--dialect <…>]` | Mermaid를 표준 출력에 쓴다 | 썼다 | 검증 오류 | 내보내지 못함 |
| `erdmaker import dbml <file> --out <dir> [--dialect <…>] [--no-subject-areas]` | DBML 파일에서 새 모델 폴더를 만든다 | 만들었다 | 오류가 있어 만들지 않았다 | 가져오지 못함 |
| `erdmaker diff <a> [<b>]` | 폴더나 Git 버전 둘의 모델 차이를 낸다 | 비교했다(차이가 있어도) | 모델로 읽지 못한 파일이 있다 | 비교하지 못함 |

문제는 표준 오류에 `파일:줄:칸: 문구 [규칙]` 한 줄씩 나온다. 인자의 자세한 규칙과 문구는 [CLAUDE.md의 "명령"](../../CLAUDE.md)에 있다.

npm 배포 전이라 지금은 `node packages/cli/dist/bin.js`로 부른다.

## 4. MCP 서버

`erdmaker-mcp [<dir>] [--auto-apply]`. MCP 클라이언트가 띄우는 stdio 서버다. 연결 방법은 [AI 사용 매뉴얼](../manual/ai.md)에 있다.

### 읽기 도구: 아무것도 쓰지 않는다

| 도구 | 동작 |
| --- | --- |
| `list_entities` | 엔터티 목록. 주제영역으로 좁힌다 |
| `get_entity` | 엔터티 하나의 전부와 그 관계, 서브타입, 주제영역 |
| `search_model` | 이름, 물리명, 정의, 사전에서 글을 찾는다 |
| `get_subject_area` | 주제영역 목록이나 하나 |
| `lookup_term` | 이름을 사전에서 찾아 물리명과 도메인 후보를 준다 |

`changeset`을 주면 그 변경안을 얹은 모습을 본다.

### 편집 도구: 변경안에 쌓는다

| 도구 | 동작 |
| --- | --- |
| `create_entity`, `update_entity` | 엔터티(속성과 PK까지 한 번에) 만들기, 고치기 |
| `add_attribute`, `update_attribute` | 속성 더하기, 고치기·옮기기·PK에 넣고 빼기 |
| `create_relationship`, `update_relationship` | 관계 만들기, 종류·카디널리티·롤네임 고치기 |
| `create_key`, `update_key` | PK, AK, 인덱스 |
| `create_subject_area`, `update_subject_area` | 주제영역과 소속 엔터티 |
| `create_subtype`, `update_subtype` | 서브타입 묶음과 멤버 |
| `create_word`·`update_word`, `create_term`·`update_term`, `create_domain`·`update_domain` | 표준 사전 |
| `rename` | 이름만 고치기. ID는 그대로다 |
| `delete_object` | 무엇이든 지우기. 딸린 것도 함께 지운다 |

### 적용, 검증, 생성

| 도구 | 동작 |
| --- | --- |
| `apply_changeset` | 변경안을 지금 파일에 다시 실행해 쓰고 변경안 파일을 지운다 |
| `validate_model` | 규칙 위반을 낸다. 오류가 있어도 도구의 실패는 아니다 |
| `check_naming` | 사전 준수율과 위반 |
| `generate_ddl` | MySQL·PostgreSQL DDL을 줄 단위로 나눠 준다 |

### 오류 코드

코어의 거부 코드에 서버의 것이 더해진다.

| `code` | 뜻 |
| --- | --- |
| `invalid-input` | 입력이 스키마와 다르다 |
| `no-model` | 연 폴더에 모델이 없다 |
| `model-required` | 모델이 여럿이라 `model`을 주어야 한다 |
| `model-not-found` | 그 폴더에 모델이 없다 |
| `model-unreadable`, `model-invalid` | 모델을 읽지 못했거나 검증 오류가 있어 할 수 없다 |
| `changeset-not-found`, `changeset-invalid` | 변경안이 없거나 파일이 깨졌다 |
| `changeset-stale` | 그사이 파일이 바뀌어 변경안이 맞지 않는다 |
| `export-failed` | DDL 내보내기 오류 |
| `io` | 파일을 읽거나 쓰지 못했다 |

### 브라우저용 도구 상자

`@erdmaker/mcp/toolbox`의 `createToolbox({ fs, now, random })`는 같은 처리기를 MCP 없이 부른다. AI 대화창이 쓴다. `apply_changeset`을 뺀 28개이고, `call`, `proposal`, `discard`가 있다.

## 5. `window.__erd`

화면의 상태를 읽고 명령을 실행하는 시험용 길이다. 모든 빌드에 있다. 돌려주는 값은 사본이라 고쳐도 앱이 바뀌지 않는다.

| 이름 | 동작 |
| --- | --- |
| `state()` | 상태 요약: 폴더, 모델, 탭, 고른 것, 확대, 문제 수, 저장 상태 |
| `model()`, `issues()` | 지금 모델과 검증 결과 |
| `view()` | 열린 탭에 그릴 상자와 선의 좌표 |
| `whenIdle()` | 읽기와 쓰기가 끝날 때까지 기다린다 |
| `execute(command)`, `undo()`, `redo()` | 화면의 편집과 같은 길. 권한, 기록, 저장이 같다 |
| `commands()` | 명령 기록(1,000줄까지) |
| `openOpfsFolder(name)` | 브라우저 내부 저장소의 폴더를 연다 |

## 6. 바깥으로 나가는 호출

AI 대화창만 바깥을 부른다.

| 제공자 | 부르는 곳 | 인증 |
| --- | --- | --- |
| Claude API | 공식 SDK로 Messages API를 스트리밍 | 사용자의 API 키 |
| 호환 서버 | `<주소>/chat/completions` 스트리밍 | 있으면 키 |

규칙은 [ai-chat 스펙](../specs/ai-chat.md)이다. 내보낸 HTML 뷰어는 바깥을 부르지 않는다.
