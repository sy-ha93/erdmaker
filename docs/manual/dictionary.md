# 표준 담당자 매뉴얼

단어, 용어, 도메인을 정하고 모델이 표준을 지키는지 보는 사람을 위한 문서다.

화면의 왼쪽 "단어사전" 탭에서 고친다. 사전 파일을 직접 고치거나 AI에게 시켜도 된다. 필드의 정확한 정의는 [형식 문서의 단어사전 절](../format-v0.md)에 있다.

## 1. 세 가지

| 것 | 뜻 | 예 |
| --- | --- | --- |
| 단어 | 이름의 가장 작은 조각과 약어 | 고객 = `CUST`, 번호 = `NO` |
| 도메인 | 함께 쓰는 타입 | 번호 = 정해 둔 숫자 타입 |
| 용어 | 단어를 이은 속성 이름. 물리명과 도메인이 정해진다 | 고객번호 = 고객 + 번호 → `CUST_NO` |

## 2. 사전 파일

모델 폴더의 `dictionary/` 아래 YAML이다. 예제는 `format/v0/examples/shop/dictionary/standard.yaml`이다.

```yaml
words:
  - id: cust
    name: 고객
    englishName: customer
    abbreviation: CUST
    synonyms:
      - 손님
    forbiddenWords:
      - 회원
  - id: "no"
    name: 번호
    englishName: number
    abbreviation: "NO"
    classifier: true
terms:
  - id: cust_no
    name: 고객번호
    words:
      - cust
      - "no"
    physicalName: CUST_NO
    domain: number
```

- `no`와 `NO`는 따옴표로 싼다. YAML 도구에 따라 "아니오"로 읽힌다.
- `classifier: true`는 이름 끝에 오는 분류 단어다(번호, 명, 일시).
- `forbiddenWords`는 이 단어 대신 쓰면 안 되는 말이다.
- 쓰이고 있는 단어, 용어, 도메인을 지우면 검증 오류가 난다.

### 여러 모델이 함께 쓰기

모델마다 `model.yaml`에 공용 사전 폴더를 적는다. 경로는 모델 폴더 기준이다.

```yaml
dictionaries:
  - ../dictionary
```

화면에서는 프로젝트 폴더를 열어야 공용 사전이 보인다. 모델 폴더만 열면 그렇다고 알린다.

## 3. 준수 검사

```bash
node packages/cli/dist/bin.js check-naming <모델이나 프로젝트 폴더>
```

예제의 결과다.

```
Naming: 4 of 27 attributes comply (14.8%), 0 not assessable, 23 violation(s)
```

| 위반 | 뜻 | 고치는 법 |
| --- | --- | --- |
| `unknown-word` | 이름에 사전에 없는 단어가 있다 | 단어를 더하거나 이름을 바꾼다 |
| `term` | 용어와 어긋난다 | 용어의 이름과 물리명에 맞춘다 |
| `abbreviation` | 물리명이 약어 규칙과 다르다 | 약어를 이은 이름으로 바꾼다 |
| `domain` | 용어가 정한 도메인이 아니다 | 도메인을 맞춘다 |
| `unassessable` | 판정할 수 없다 | 이름을 확인한다 |

위반이 있어도 종료 코드는 0이다. 저장과 DDL 생성을 막지 않는다.

### 화면에서

1. 왼쪽 "단어사전" 탭을 연다. 오른쪽에 준수율과 위반이 보이고, 캔버스의 상자마다 위반 수가 붙는다.
2. 위반을 누르면 그 속성으로 간다.
3. 옆의 버튼으로 고친다. "단어 추가"는 새 단어 폼을 열고, "사전대로"는 물리명과 도메인을 바로 맞추고, "용어 떼기"는 어긋난 용어를 속성에서 뗀다.

단어·용어·도메인은 목록에서 골라 가운데에서 고친다. 칸은 Enter나 다른 곳을 누를 때 저장되고 Ctrl+Z로 돌아온다. 새 용어는 이름만 적으면 단어 조합과 물리명이 나온다. 쓰는 곳이 있는 항목은 지워지지 않는다.

## 4. AI로 정리하기

AI 탭이나 MCP로 연결한 에이전트에게 이렇게 시킬 수 있다.

- "표준 준수 검사를 하고 사전에 없는 단어를 많이 쓰인 순서로 보여 줘"
- "상품, 가격, 수량을 단어로 더해 줘. 약어는 PROD, PRC, QTY"
- "주문 테이블의 이름을 사전에 맞게 고쳐 줘"

## 5. 권하는 차례

1. 사전 탭이나 `check-naming`으로 지금 상태를 본다.
2. 자주 나오는 단어부터 더한다.
3. 도메인을 정하고 용어에 잇는다.
4. 다시 검사해 준수율을 본다.
5. 사전 파일을 PR로 올려 팀이 확인한다.
