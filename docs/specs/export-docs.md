# 산출물: 엑셀 정의서, DBML, Mermaid (export-docs)

백로그의 F15다. 코어의 순수 함수와 CLI, 화면의 대화상자를 함께 적는다.

## 1. 범위

- **한다**: 엑셀 산출물(테이블·컬럼·엔터티 정의서, 용어사전)과 서식 바꾸기, DBML 내보내기와 가져오기, Mermaid `erDiagram` 내보내기.
- **하지 않는다**: 엑셀 가져오기, Mermaid 가져오기, ORM 스키마, 마이그레이션 파일.

## 2. 엑셀

### FR-01 `exportDocs(model, { template?, dialect?, date? })`

- 돌려주는 것은 `bytes`(`.xlsx`), `problems`, `counts`다. `problems`가 있으면 `bytes`가 없다.
- 같은 입력이면 바이트까지 같다. 날짜는 코어가 만들지 않고 받는다(CLI와 화면은 오늘을 준다).
- DDL을 만들 수 없는 모델도 문서는 나온다. 쓸 수 없는 타입의 칸은 비어 있다.
- 테이블과 컬럼에는 범위가 `logical`인 것과 다른 팀의 스키마(`role: linked`)를 넣지 않는다. 엔터티에는 범위가 `physical`인 것을 넣지 않는다.
- 차례는 스키마, 물리명 순이고 컬럼은 모델의 순서다.
- 칸 하나의 글은 32,767자까지다(엑셀의 한계). 넘으면 `…`로 끝난다. `=`로 시작하는 글도 수식이 아니라 글이다.

기본 서식(`docsTemplate()`)의 시트는 테이블 정의서, 컬럼 정의서, 인덱스 정의서, 엔터티 정의서, 용어사전, 단어, 도메인 일곱이다.

### FR-02 서식 파일

서식은 `{{…}}`가 든 보통의 `.xlsx`다. 기본 서식을 받아 엑셀에서 고치면 된다. 색, 너비, 글꼴, 로고, 시트의 수와 이름은 그대로 남는다.

- `{{model.…}}`은 그 자리에 한 번 들어간다.
- 목록의 자리가 든 **행**은 항목마다 되풀이된다. 같은 목록의 행이 붙어 있으면 그 묶음이 함께 되풀이된다.
- `column`과 `index`의 행에는 `table.…`을, `attribute`의 행에는 `entity.…`을 함께 쓸 수 있다. 그 밖에는 한 행에 목록 하나다.
- 되풀이로 아래 행이 밀리면 병합, 필터, 표, 조건부 서식, 이름, 수식의 자리도 따라간다. 되풀이되는 행을 가리키던 범위는 늘어난다(`SUM(F5:F5)` → `SUM(F5:F14)`).
- 항목이 없는 목록은 빈 행 하나를 남긴다.
- 칸이 `{{…}}` 하나뿐이고 값이 수이면 수로 들어간다.
- 칸 안에서 글자마다 다르게 준 글꼴은 남는다. `{{…}}`가 여러 글꼴에 걸치면 첫 글자의 것을 쓴다.
- 밀린 행은 조건부 서식과 데이터 유효성의 수식에서도 따라간다. 표의 열 이름(`Scores[F6]`)은 칸의 주소가 아니라 그대로 둔다.

| 목록 | 쓸 수 있는 이름 |
| --- | --- |
| `model`(한 번) | `id`, `name`, `definition`, `dbms`, `date`, `tables`, `columns`, `entities`, `terms`, `words`, `domains`(수) |
| `table` | `no`, `id`, `name`, `physicalName`, `schema`, `definition`, `note`, `areas`, `groups`, `columns`(수), `primaryKey` |
| `column` | `no`, `order`, `id`, `name`, `physicalName`, `type`, `physicalType`, `domain`, `term`, `null`(Y·N), `key`(PK, FK, AK), `references`, `default`, `validValues`, `definition`, `note` |
| `index` | `no`, `id`, `physicalName`, `unique`(Y·N), `columns`, `names`(컬럼의 논리명) |
| `entity` | `no`, `id`, `name`, `physicalName`, `definition`, `note`, `areas`, `groups`, `attributes`(수), `identifier`, `parents`, `children` |
| `attribute` | `column`과 같고 `physicalName`, `physicalType`이 없다 |
| `term` | `no`, `id`, `name`, `physicalName`, `words`, `domain`, `type`, `synonyms`, `definition` |
| `word` | `no`, `id`, `name`, `englishName`, `abbreviation`, `classifier`(Y), `synonyms`, `forbiddenWords`, `definition` |
| `domain` | `no`, `id`, `name`, `category`, `type`, `physicalTypes`, `default`, `validValues`, `definition` |

서식의 오류는 시트와 칸을 적어 모두 알리고 파일을 만들지 않는다: 모르는 이름, 한 행의 서로 다른 목록, 공유 수식과 배열 수식, `.xlsx`가 아닌 파일, `{{…}}`가 하나도 없는 파일.

## 3. DBML

### FR-03 `exportDbml(model, dialect?, positions?)`

- 이름, 타입, 키, 외래 키, 문제(`issues`)가 같은 방언의 `exportDdl`과 같다. DDL을 만들 수 없으면 DBML도 만들지 않는다.
- 논리명은 `note`로 나간다.
- 다른 팀의 스키마를 가리키는 외래 키는 `// Ref …` 주석이다. DBML에 그 테이블이 없어 그대로 두면 읽는 도구가 거절한다.

### FR-04 `importDbml(text, { dialect?, modelId?, modelName?, subjectAreas? })`

- `importDdl`이 만드는 것과 같은 새 모델을 만든다. 돌려주는 것은 `model`(오류가 없을 때), `dialect`, `issues`(자리는 DBML의 줄과 칸), `counts`다.
- DBMS는 준 것, 없으면 글의 `database_type`, 그것도 없으면 PostgreSQL이고 경고 `dialect-assumed`가 나온다.
- 읽는 것: `Project`, `Table`(별칭, 짧은 설정, `indexes`, `Note`), `Ref`(짧은 꼴, 긴 꼴, 컬럼 안, 여러 컬럼), `Enum`.

| code | 뜻 |
| --- | --- |
| `unparsed-dbml` | 읽지 못한 줄. 나머지는 읽는다 |
| `unsupported-dbml` | DBML이지만 모델에 둘 곳이 없다(다대다 `<>`, 식 인덱스, `TableGroup`, 모르는 설정) |
| `dialect-assumed` | 글이 DBMS를 말하지 않아 PostgreSQL로 읽었다 |
| `enum-not-imported` | PostgreSQL의 `Enum`. 값은 버려진다(MySQL은 `enum('a',…)`이 된다) |

이 넷은 경고다. 그 밖의 `code`는 `importDdl`의 것이다.

- 닫히지 않은 따옴표는 그 줄만 버리고 나머지를 읽는다.
- `public.a`와 `a`는 같은 테이블이다. 둘 다 선언했으면 `public.a`를 빼고 알린다.
- 인덱스의 설정 가운데 담지 못하는 것(`type: hash` 등)은 `unsupported-dbml`로 알린다.
- 우리가 내보낸 `// Ref …` 주석(다른 팀의 스키마를 가리키는 외래 키)은 관계가 되지 않고 `unsupported-dbml`로 알린다.

### FR-05 왕복

DBML로 내보내고 다시 가져온 모델의 `exportDdl`은 처음 모델의 것과 바이트까지 같다. 논리 모델에만 있는 것(정의, 주제영역, 사전, 서브타입)은 DBML에 없으므로 돌아오지 않는다.

왕복에서 남지 않는 것은 둘이다: 모델의 `id`(가져올 때 정한다. `import ddl`과 같다)와 다른 팀의 스키마를 가리키는 외래 키.

## 4. Mermaid

### FR-06 `exportMermaid(model, { names?, dialect? })`

- `names`는 `logical`(기본)이나 `physical`이다. 다른 쪽 이름은 주석으로 붙는다.
- 식별은 실선, 비식별은 점선이다. 다대다는 논리에만 있다. 서브타입은 1:0..1 선이다.
- 보여 주기 위한 것이다. Mermaid가 받지 않는 글자는 바꾼다(이름의 공백은 `_`, 큰따옴표는 작은따옴표).

이름이 `PK`, `FK`, `UK`로 시작하면 앞에 `_`를 붙인다. Mermaid가 키 표시로 읽어 그림 전체가 실패하기 때문이다.

## 5. 명령줄

### FR-07

| 명령 | 결과 |
| --- | --- |
| `erdmaker export docs <dir> --out <file.xlsx> [--template <file.xlsx>] [--dialect <mysql\|postgresql>]` | 파일. 있으면 덮어쓴다. stdout에 `Wrote: <t> tables, <c> columns, <e> entities, <n> terms to <file>` |
| `erdmaker export template --out <file.xlsx>` | 기본 서식 파일. 있으면 덮어쓴다 |
| `erdmaker export dbml <dir> [--dialect <mysql\|postgresql>]` | stdout |
| `erdmaker export mermaid <dir> [--names <logical\|physical>] [--dialect <mysql\|postgresql>]` | stdout |
| `erdmaker import dbml <file> --out <dir> [--dialect <mysql\|postgresql>] [--no-subject-areas]` | 없거나 빈 폴더 `<dir>`에 새 모델. stdout에 `Imported: …` 한 줄 |

- `--dialect`가 없으면 모델의 `targets` 가운데 둘 중 하나인 첫째, 없으면 PostgreSQL이다. `import dbml`은 FR-04다.
- 종료 코드는 0 썼다, 1 모델·서식·입력의 오류로 쓰지 않았다, 2 하지 못했다(사용법, 파일과 폴더의 문제)다. 1과 2에서는 아무것도 쓰지 않고 stdout이 비어 있다. 쓰다가 실패한 가져오기는 쓴 파일이 남을 수 있다.
- 문제의 줄, 폴더 찾기, 한 줄 규칙은 `validate`·`export ddl`과 같다.

`import dbml`과 `import ddl`은 쓰는 동안 출력 폴더에 `.erdmaker-import`를 만들어 둘이 한 폴더에 쓰지 못하게 하고, 끝나면 지운다. 산출물 명령은 모델 파일을 한 번만 읽는다. 검증한 것과 내보낸 것이 언제나 같다.

## 6. 화면

### FR-08

- 상단 바의 "내보내기"(`open-ddl`)가 여는 대화상자에 형식 세그먼트(DDL, DBML, Mermaid, 엑셀)가 있다. Mermaid는 DBMS 대신 이름(논리명, 물리명)을 고른다.
- 엑셀은 글이 없고 "서식 파일 고르기", "기본 서식 받기", "엑셀로 받기"가 있다. 고른 서식은 대화상자를 닫으면 잊는다.
- 파일 이름은 `<모델 id>.dbml`, `.mmd`, `.xlsx`다.
- 가져오기의 형식은 DDL과 DBML이다. 파일을 고르면 이름(`.dbml`)이나 글로 형식을 정하고 바꿀 수 있다.

## 7. 수용 기준

- AC-1: 363개 테이블 모델의 테이블·컬럼 정의서에 모든 테이블과 컬럼의 행이 있다.
- AC-2: 코드를 고치지 않고 서식 파일만 바꿔 모양과 열이 바뀐다.
- AC-3: FR-05의 왕복이 예제, 363개 합성 스키마, DDL 가져오기의 표본에서 두 방언 모두 성립한다.
- AC-4: 화면에서 받은 DBML을 화면에서 가져오면 DDL이 같다.

시험은 `packages/core/src/{docs,dbml,mermaid}/*.test.ts`, `packages/cli/src/documents.test.ts`, `packages/web/src/ui/Ddl.test.tsx`, `packages/web/e2e/ddl.spec.ts`다.

2026-12-24에 저장소 밖에서 다른 도구로도 읽어 보았다: DBML은 `@dbml/core`, Mermaid는 `mermaid`의 파서, 엑셀은 openpyxl(예제, 그리고 openpyxl로 고친 서식). 엑셀 프로그램으로는 열어 보지 않았다.

## 8. 결정

| 정할 것 | 고른 것 | 이유 |
| --- | --- | --- |
| DBML 파서 | 직접 만든 것. 백로그와 기획의 `@dbml/core`를 쓰지 않는다 | 읽지 못한 줄 하나로 전체를 버리지 않고 자리를 알리려면 자체 파서가 낫다. DDL 가져오기도 같은 까닭으로 직접 만들었다 |
| DBML을 모델로 | DDL 글로 바꿔 `importDdl`에 넣고 문제의 자리만 DBML로 되돌린다 | 타입·키·외래 키의 규칙이 둘이 되지 않는다 |
| 엑셀 라이브러리 | 압축만 `fflate`(MIT), 나머지는 코어의 작은 서식 엔진 | 서식 파일의 모양을 그대로 두고 칸만 채우면 된다. 통째로 읽고 다시 쓰는 라이브러리는 모르는 것을 잃는다 |
| 서식의 문법 | 행을 되풀이하는 `{{목록.이름}}` | 엑셀만 아는 사람이 고칠 수 있다 |
| 화면의 자리 | 있는 DDL 대화상자에 형식을 더한다 | 상단 바에 자리가 없다 |
