# 개발자 매뉴얼 (명령줄과 CI)

모델을 명령줄과 CI에서 쓰는 사람을 위한 문서다. erdmaker 자체를 고치는 사람은 [기여자 매뉴얼](./contributor.md)을 본다.

## 1. 설치

아직 npm에 올리지 않았다. 저장소에서 빌드한다. Node 22.13 이상의 22 버전이 필요하다.

```bash
corepack enable pnpm
pnpm install && pnpm build
alias erdmaker="node $PWD/packages/cli/dist/bin.js"
```

아래의 `erdmaker`는 이 별칭이다.

## 2. 새 모델 만들기

**빈 모델**: 화면의 "새 모델 만들기"나, 폴더에 `model.yaml` 하나면 된다.

```yaml
formatVersion: "0.1"
id: mydb
name: My DB
targets:
  - dbms: postgresql
```

**있는 DB에서**: 구조만 덤프해 가져온다.

```bash
pg_dump --schema-only mydb > schema.sql        # PostgreSQL
mysqldump --no-data mydb > schema.sql          # MySQL
erdmaker import ddl schema.sql --dialect postgresql --out ./mydb
```

- `--out`은 없거나 빈 폴더여야 한다.
- 컬럼 주석이 논리명이 된다. 논리명이 물리명과 같으면 DDL에 주석을 쓰지 않는다.
- 읽지 못한 문장은 줄·칸과 함께 경고로 나온다. 버려진 것이 없는지 경고를 읽는다.
- 주제영역 초안이 싫으면 `--no-subject-areas`를 붙인다.

## 3. 검증

```bash
erdmaker validate ./mydb
```

문제가 있으면 `파일:줄:칸: 문구 [규칙]`으로 나온다. 규칙 번호의 뜻은 [데이터 설계서](../design/data.md)에 있다.

이름이 단어사전을 따르는지는 `erdmaker check-naming ./mydb`로 본다([표준 담당자 매뉴얼](./dictionary.md) 3절).

## 4. DDL 만들기

화면에서도 된다([모델러 매뉴얼](./modeler.md)의 5절).

```bash
erdmaker export ddl ./mydb --dialect mysql > schema.sql
```

- 전체 DDL이다. 있는 DB를 고칠 때는 `erdmaker export alter <앞 버전> [<폴더>] --dialect <mysql|postgresql>`로 `ALTER` 초안을 만든다. 버전은 `main`, `HEAD~1` 같은 Git 버전이나 폴더다. 테이블과 컬럼의 `DROP`은 주석이고, 주의는 stderr에 나온다([규칙](../specs/ddl-alter.md)).
- `note:`로 시작하는 줄은 DDL이 만들지 않는 스키마나 타입이다. DB에 먼저 만든다.
- 경고는 표준 오류로 나온다. 타입을 비슷한 것으로 바꾼 자리를 확인한다.
- 같은 모델이면 결과가 바이트까지 같다. 저장소에 함께 두고 차이를 볼 수 있다.

### 정의서와 다른 형식

```bash
erdmaker export docs ./mydb --out mydb.xlsx                          # 테이블·컬럼·인덱스·엔터티 정의서, 용어사전
erdmaker export template --out template.xlsx                         # 기본 서식. 엑셀에서 고친다
erdmaker export docs ./mydb --out mydb.xlsx --template template.xlsx # 고친 서식으로
erdmaker export dbml ./mydb > mydb.dbml
erdmaker export mermaid ./mydb > mydb.mmd                            # 물리명은 --names physical
erdmaker import dbml mydb.dbml --out ./newdb                         # 새 폴더에
```

- `--out`의 엑셀 파일은 있으면 덮어쓴다.
- 서식에서 쓸 수 있는 `{{…}}`의 이름은 [스펙](../specs/export-docs.md)의 표에 있다. 이름이 틀리면 시트와 칸을 알려 준다.

## 5. CI에 붙이기

PR이 모델에서 무엇을 바꾸는지 댓글로 받는다. 검증 결과, 바뀐 것, 바뀐 엔터티의 관계도, `ALTER` 초안과 주의, 새로 생긴 표준 위반이 들어 있다. 모델에 오류가 있으면 그 검사가 실패한다.

```yaml
# .github/workflows/erd.yml
name: ERD
on: pull_request
permissions:
  contents: read
  pull-requests: write
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
jobs:
  report:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 2
      - uses: sy-ha93/erdmaker/.github/actions/report@main
        with:
          path: ./model
          dialect: postgresql   # 없으면 모델의 targets
```

- `path`는 모델 폴더나 모델이 여럿인 폴더다. 한 PR에서 여러 번 부르면 `path`마다 댓글이 하나씩 생긴다(`id`로 이름을 줄 수도 있다). 워크플로 파일을 여럿 두면 `name`을 서로 다르게 한다. 같으면 서로를 멈춘다.
- 포크에서 온 PR에는 댓글을 달지 못한다. 그 작업의 요약(Summary)에 있다.
- npm에 올리기 전이라 돌 때마다 erdmaker를 빌드한다. 제품 이름이 바뀌면 `uses`의 주소도 바뀐다.

다른 CI에서는 명령을 직접 부른다. 종료 코드는 0 성공, 1 모델의 오류(보고서는 나온다), 2 실행하지 못함이다.

```bash
erdmaker report origin/main ./model > report.md   # 폴더 둘도 된다
```

## 6. Git으로 함께 쓰기

무엇이 바뀌었는지 모델 단위로 본다. Git은 읽기만 하고, 상자를 옮긴 것은 나오지 않는다.

```bash
cd ./mydb && erdmaker diff main        # main에서 지금 폴더로
erdmaker diff main ./mydb              # 위와 같다
erdmaker diff v1.0 main                # 두 버전
erdmaker diff ./old ./new              # 폴더 둘(Git이 없어도 된다)
```

첫 줄이 요약(`Summary: 1 entity added, 1 attribute changed (1 type)`)이고 아래가 상세다. 차이가 있어도 종료 코드는 0이다.

- 엔터티 하나가 파일 하나라 서로 다른 엔터티를 고치면 충돌이 나지 않는다.
- **충돌이 나면** 표시(`<<<<<<<`)를 손으로 고치지 말고 `erdmaker merge`를 쓴다. 다른 곳을 고친 것은 알아서 합치고, 같은 값을 다르게 고친 것만 묻는다([규칙](../specs/model-merge.md)). 화면에서도 된다([모델러 매뉴얼](./modeler.md) 7절).

  ```bash
  git merge feature/coupon                 # CONFLICT로 멈춘다
  erdmaker merge ./mydb                    # 정할 것과 그 열쇠를 보여 준다. 아직 쓰지 않는다
  erdmaker merge ./mydb --take 'entity:customer/attribute:email/type=theirs'
  git add ./mydb && git commit
  ```

  | 옵션 | 뜻 |
  | --- | --- |
  | `--take <열쇠>=<ours\|theirs>` | 하나를 정한다. 여러 번 쓸 수 있다. 열쇠는 앞의 출력에서 복사한다 |
  | `--ours`, `--theirs` | 나머지를 모두 한쪽으로 |
  | `--base <버전>` | 공통 조상이 여럿이거나 병합 커밋을 체리픽·되돌릴 때 어디서부터 볼지 |
  | `--overwrite` | 병합이 멈춘 뒤 손으로 고친 파일도 덮는다. 없으면 쓰지 않고 멈춘다 |

  - **`git rebase` 중에는 `ours`가 옮겨 갈 브랜치, `theirs`가 내 커밋이다.** 병합과 반대다. 끝나면 `git add` 뒤 `git rebase --continue`다.
  - 종료 코드는 0 썼다(할 것이 없을 때도), 1 정할 것이나 읽지 못한 파일이 있어 쓰지 않았거나, 썼지만 합친 모델에 오류가 있다, 2 하지 못했다.
- 병합 뒤에는 꼭 `validate`를 돌린다. Git이 충돌 없이 합쳐도 모델이 깨질 수 있다(한쪽이 지운 키를 다른 쪽이 참조하는 경우).
- 파일을 손으로 고쳐도 된다. YAML 주석은 다음 저장 때 사라지므로 설명은 `definition`이나 `note`에 적는다.
- `.erdmaker/`는 AI의 변경안이고 스스로 Git에서 빠진다.

## 7. 코드에서 쓰기

[API 설명서](../design/api.md)의 1절과 2절을 본다. 모델을 고칠 때는 파일을 직접 쓰지 말고 `createEditor`의 명령을 쓴다. 키 이주와 검증이 함께 된다.
