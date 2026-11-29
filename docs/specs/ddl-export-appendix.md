# F06 `ddl-export` 스펙의 부록

[ddl-export.md](./ddl-export.md)의 일부다. 규범이고, 본문과 어긋나면 본문을 멈추고 보고한다. "실행"은 2026-11-29에 PostgreSQL 17.11과 MySQL 8.4.13 컨테이너에 문장을 넣어 본 것이고(한도는 한도 밖의 값이 거부되는 것까지), "기억"은 문서도 실행도 거치지 않은 것이다. 공식 문서의 쪽은 보지 않았다.

## 부록 A. 타입 표

`mapType`이 받는 것은 본문 FR-04가 거른 타입이다. "카탈로그"는 넣은 뒤 `information_schema.columns`의 `column_type`(MySQL)과 `format_type`(PostgreSQL)이 보여 준 글자이고 AC-12가 이 칸과 견준다. 오류의 `<이유>`는 따옴표 안의 글자 그대로다.

| `base`와 매개변수 | `postgresql` | 카탈로그 | `mysql` | 카탈로그 | 확인 |
| --- | --- | --- | --- | --- | --- |
| `string`, `length` n | `varchar(n)`. n > 10,485,760은 오류 `length is over 10485760` | `character varying(n)` | `varchar(n)`. n > 16,383은 오류 `length is over 16383` | `varchar(n)` | 실행(두 한도 포함. 16,383은 NULL을 허용하는 컬럼 하나짜리 테이블에서 받는 가장 큰 값이다) |
| `string`, 길이 없음 | `text` | `text` | `longtext`, `keyable: false` | `longtext` | 실행(MySQL이 키에서 거부하는 것 포함) |
| `integer` | `integer` | `integer` | `int` | `int` | 실행 |
| `decimal`, `precision` p와 `scale` s | `numeric(p,s)`. 오류: `precision is over 1000`, `scale is over 1000` | `numeric(p,s)` | `decimal(p,s)`. 오류: `precision is over 65`, `scale is over 30`, `scale is over the precision` | `decimal(p,s)` | 실행(PostgreSQL이 s > p를 받는 것, MySQL의 세 한도 포함) |
| `decimal`, `precision` p만 | `numeric(p)` | `numeric(p,0)` | `decimal(p)` | `decimal(p,0)` | 실행 |
| `decimal`, 둘 다 없음 | `numeric` | `numeric` | `decimal`, `note`: `decimal without a precision is decimal(10,0) in mysql` | `decimal(10,0)` | 실행 |
| `decimal`, `scale`만 | 오류 `a scale needs a precision` | | 같다 | | 규칙(실행할 것이 없다) |
| `float`, 정밀도 없음 | `double precision` | `double precision` | `double` | `double` | 실행 |
| `float`, `precision` p | `float(p)`. 오류 `precision is over 53` | 24 이하 `real`, 그 위 `double precision` | `float(p)`. 같은 오류 | 24 이하 `float`, 그 위 `double` | 실행(10, 30, 54의 거부). 24와 25의 경계는 기억 |
| `boolean` | `boolean` | `boolean` | `tinyint(1)` | `tinyint(1)` | 실행 |
| `date` | `date` | `date` | `date` | `date` | 실행 |
| `time`, 정밀도 없음 | `time` | `time without time zone` | `time` | `time` | 실행 |
| `time`, `precision` p | `time(p)`. 오류 `precision is over 6` | `time(p) without time zone` | `time(p)`. 같은 오류 | `time(p)` | 실행(PostgreSQL은 7을 경고와 함께 6으로 줄인다. 그래서 방언이 막는다) |
| `datetime`, 정밀도 없음 | `timestamp` | `timestamp without time zone` | `datetime` | `datetime` | 실행 |
| `datetime`, `precision` p | `timestamp(p)`. 오류 `precision is over 6` | `timestamp(p) without time zone` | `datetime(p)`. 같은 오류 | `datetime(p)` | 실행(3, 6). 7의 거부는 `time`에서만 실행했고 `datetime`은 기억 |
| `binary`, `length` n | `bytea`, `note`: `bytea has no length; length <n> is not enforced` | `bytea` | `varbinary(n)`. n > 65,532는 오류 `length is over 65532` | `varbinary(n)` | 실행(65,532는 NULL을 허용하는 컬럼 하나짜리 테이블에서 받는 가장 큰 값이고 65,533부터 행 크기로 거부된다) |
| `binary`, 길이 없음 | `bytea` | `bytea` | `longblob`, `keyable: false` | `longblob` | 실행. `longblob`이 키에서 거부되는 것은 `longtext`의 실행에서 미룬 기억 |
| `json` | `json`, `keyable: false` | `json` | `json`, `keyable: false` | `json` | 실행(두 DBMS가 키에서 거부하는 것 포함) |
| `uuid` | `uuid` | `uuid` | `char(36)` | `char(36)` | 실행 |

- **한도가 여럿 어긋나면** 이유는 하나이고 차례는 `length`, `precision`, `scale`, `scale is over the precision`이다. `decimal(precision 70, scale 80)`은 MySQL에서 `precision is over 65`이고 PostgreSQL에서는 `numeric(70,80)`이다.
- 형식의 `length`·`precision`은 1 이상, `scale`은 0 이상이라 아래쪽 한도는 따로 보지 않는다.
- 이 한도는 **타입 하나의 한도**다. 행 전체의 크기와 키의 길이는 보지 않는다(본문 8장).
- 시각 타입에 시간대가 없다(`timestamp`는 `without time zone`이다). 정밀도를 적지 않은 `datetime`은 PostgreSQL에서 마이크로초, MySQL에서 초 단위다(기억).

## 부록 B. 이주된 컬럼의 날것 타입 (`foreignKeyType`, `comparableType`)

방언의 두 함수다. **`foreignKeyType`**은 이주된 속성(`migratedFrom`이 있는 속성)의 날것 타입을 **낼 때** 쓰고 그 속성에만 부른다(본문 FR-04). **`comparableType`**은 FK의 두 쪽을 **견줄 때** 날것인 쪽마다 부르고(이주되지 않은 부모, 참조만 되는 부모 포함) 낼 글을 바꾸지 않는다(본문 FR-07). 내장 방언에서 `comparableType(t)`는 `foreignKeyType(t).text`와 같다. 표가 전부다.

- **공백 글자**는 여섯이다: U+0020(공백), U+0009(탭), U+000A(LF), U+000D(CR), U+000C(FF), U+000B(VT). **낱말**은 글을 공백 글자가 이어진 곳에서 나눈 조각이다. 견줄 때는 `A`~`Z`와 `a`~`z`를 같게 본다(그 밖의 글자는 그대로).
- **손대지 않는 글**: `'`, `"`, `` ` `` 가운데 하나라도 있거나 `--`, `/*`, `#` 가운데 하나라도 있는 글. 따옴표 안과 주석 안을 가려낼 수 없으므로 표의 "고치는 행"을 적용하지 않고 적힌 그대로 둔다.
- **자동 증가 낱말**(부분 글자열로 찾는다): `postgresql`은 `serial`, `generated`, `identity`, `nextval`. `mysql`은 `auto_increment`, `serial`.
- **2~6행**은 앞뒤 공백 글자를 떼고 ASCII 대소문자를 가리지 않고 견준다(`BigSerial`과 `" BIGSERIAL "`은 4행이다). "글 전체"는 그렇게 뗀 글이다.
- 차례로 보고 처음 맞는 행이 답이다.

| # | 방언 | 조건 | `text` | `identity` | 확인 |
| --- | --- | --- | --- | --- | --- |
| 1 | 둘 다 | 손대지 않는 글이다 | 적힌 그대로 | 자동 증가 낱말이 들어 있으면 `true` | 규칙(`enum('a AUTO_INCREMENT b')`가 바뀌지 않게) |
| 2 | `postgresql` | 글 전체가 `smallserial`, `serial2` | `smallint` | 없다 | 실행(다섯 이름이 그 타입의 컬럼이 되는 것) |
| 3 | `postgresql` | 글 전체가 `serial`, `serial4` | `integer` | 없다 | 실행 |
| 4 | `postgresql` | 글 전체가 `bigserial`, `serial8` | `bigint` | 없다 | 실행(부모 `bigserial`, 자식 `bigint`의 FK. 고치지 않으면 자식에 시퀀스가 따로 생긴다) |
| 5 | `mysql` | 글 전체가 `serial` | `bigint unsigned` | 없다 | 실행(`serial`이 `bigint unsigned NOT NULL AUTO_INCREMENT UNIQUE`인 것) |
| 6 | `mysql` | 낱말 가운데 `auto_increment`인 것이 있다 | 그 낱말들을 빼고 나머지 낱말을 U+0020 하나로 이은 것(`bigint unsigned AUTO_INCREMENT` → `bigint unsigned`, `bigint<탭>AUTO_INCREMENT` → `bigint`) | 없다 | 실행(두 컬럼 PK의 둘째 자리에 `AUTO_INCREMENT`가 있으면 거부, 뺀 것은 FK까지 통과). 탭으로 나눈 것은 규칙 |
| 7 | 둘 다 | 그 밖 | 적힌 그대로 | 자동 증가 낱말이 들어 있으면 `true`(`bigint GENERATED ALWAYS AS IDENTITY`, `bigserial NOT NULL`) | 실행(PostgreSQL은 FK 컬럼의 `GENERATED ALWAYS AS IDENTITY`를 받는다. 그래서 경고다) |

6행에서 남는 낱말이 없으면(`AUTO_INCREMENT`뿐인 글) 고치지 않고 7행으로 간다. `identity: true`는 `foreignKeyType`에서만 경고(`identity-on-foreign-key`)가 되고 `comparableType`에서는 쓰이지 않는다.

## 부록 C. 예제의 `ORDERS`

예제의 `order` 엔터티(속성 7개, 그 가운데 `total_amt`가 `logical`)와 그 FK 셋이다. `bigint`는 도메인 `number`의 `physicalTypes`, `timestamp`와 `datetime`은 도메인 `datetime`의 논리 타입에서 왔다. `ORDERS_pk`, `ORDERS_order_bills_to`, `ORDERS_order_ships_to`는 만든 이름이다. FK 셋은 모든 테이블 뒤에, 다른 FK들 사이의 자기 자리에 있다. 이 글들은 임시 생성기가 낸 것이고 두 컨테이너에 넣어 확인했다(본문 2장).

### PostgreSQL

글 전체의 처음이다.

```sql
-- erdmaker DDL export
-- model: shop
-- dialect: postgresql
```

```sql
CREATE TABLE "ORDERS" (
  "ORD_NO" bigint NOT NULL,
  "CUST_NO" bigint NOT NULL,
  "SHIP_ADDR_NO" bigint NOT NULL,
  "BILL_ADDR_NO" bigint,
  "ORD_DTM" timestamp NOT NULL,
  "CREATED_AT" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ORDERS_pk" PRIMARY KEY ("ORD_NO")
);
CREATE INDEX "IX_ORDERS_CUST_DTM" ON "ORDERS" ("CUST_NO", "ORD_DTM");
COMMENT ON TABLE "ORDERS" IS '주문';
COMMENT ON COLUMN "ORDERS"."ORD_NO" IS '주문번호';
COMMENT ON COLUMN "ORDERS"."CUST_NO" IS '고객번호';
COMMENT ON COLUMN "ORDERS"."SHIP_ADDR_NO" IS '배송주소번호';
COMMENT ON COLUMN "ORDERS"."BILL_ADDR_NO" IS '청구주소번호';
COMMENT ON COLUMN "ORDERS"."ORD_DTM" IS '주문일시';
COMMENT ON COLUMN "ORDERS"."CREATED_AT" IS '생성일시';
```

```sql
ALTER TABLE "ORDERS"
  ADD CONSTRAINT "FK_ORDERS_CUSTOMER" FOREIGN KEY ("CUST_NO")
  REFERENCES "CUSTOMER" ("CUST_NO")
  ON DELETE RESTRICT
  ON UPDATE RESTRICT;

ALTER TABLE "ORDERS"
  ADD CONSTRAINT "ORDERS_order_bills_to" FOREIGN KEY ("BILL_ADDR_NO")
  REFERENCES "ADDRESS" ("ADDR_NO")
  ON DELETE SET NULL;

ALTER TABLE "ORDERS"
  ADD CONSTRAINT "ORDERS_order_ships_to" FOREIGN KEY ("SHIP_ADDR_NO")
  REFERENCES "ADDRESS" ("ADDR_NO");
```

### MySQL

PK에 이름이 없고 인덱스와 주석이 `CREATE TABLE` 안에 있다.

```sql
CREATE TABLE `ORDERS` (
  `ORD_NO` bigint NOT NULL COMMENT '주문번호',
  `CUST_NO` bigint NOT NULL COMMENT '고객번호',
  `SHIP_ADDR_NO` bigint NOT NULL COMMENT '배송주소번호',
  `BILL_ADDR_NO` bigint COMMENT '청구주소번호',
  `ORD_DTM` datetime NOT NULL COMMENT '주문일시',
  `CREATED_AT` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성일시',
  PRIMARY KEY (`ORD_NO`),
  INDEX `IX_ORDERS_CUST_DTM` (`CUST_NO`, `ORD_DTM`)
) COMMENT = '주문';
```

```sql
ALTER TABLE `ORDERS`
  ADD CONSTRAINT `FK_ORDERS_CUSTOMER` FOREIGN KEY (`CUST_NO`)
  REFERENCES `CUSTOMER` (`CUST_NO`)
  ON DELETE RESTRICT
  ON UPDATE RESTRICT;

ALTER TABLE `ORDERS`
  ADD CONSTRAINT `ORDERS_order_bills_to` FOREIGN KEY (`BILL_ADDR_NO`)
  REFERENCES `ADDRESS` (`ADDR_NO`)
  ON DELETE SET NULL;

ALTER TABLE `ORDERS`
  ADD CONSTRAINT `ORDERS_order_ships_to` FOREIGN KEY (`SHIP_ADDR_NO`)
  REFERENCES `ADDRESS` (`ADDR_NO`);
```

### 두 글의 순서

테이블: `ADDRESS`, `CATEGORY`, `CORPORATE_CUSTOMER`, `CUSTOMER`, `ORDERS`, `ORDER_ITEM`, `PERSONAL_CUSTOMER`, `PRODUCT`, `PRODUCT_TAG`, `TAG`.

FK: `ADDRESS_customer_has_address`, `CATEGORY_category_has_subcategory`, `CORPORATE_CUSTOMER_customer_is_corporate`, `FK_ORDERS_CUSTOMER`, `ORDERS_order_bills_to`, `ORDERS_order_ships_to`, `ORDER_ITEM_order_contains_item`, `ORDER_ITEM_product_ordered_as_item`, `PERSONAL_CUSTOMER_customer_is_personal`, `PRODUCT_category_classifies_product`, `PRODUCT_TAG_product_tag_product`, `PRODUCT_TAG_product_tag_tag`.

MySQL 8.4.13은 이 글을 넣을 때 FK를 받칠 인덱스가 없는 일곱 FK에 FK 이름과 같은 이름의 인덱스를 스스로 만들었다: `ADDRESS_customer_has_address`, `CATEGORY_category_has_subcategory`, `ORDERS_order_bills_to`, `ORDERS_order_ships_to`, `ORDER_ITEM_product_ordered_as_item`, `PRODUCT_category_classifies_product`, `PRODUCT_TAG_product_tag_tag`. 나머지 다섯은 PK나 `IX_ORDERS_CUST_DTM`의 앞 컬럼이 받친다.
