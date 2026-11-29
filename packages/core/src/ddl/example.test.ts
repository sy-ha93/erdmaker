import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { cachedExampleFiles, loadFiles } from '../testing/editing.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';

const DIALECTS = ['postgresql', 'mysql'] as const;
type Dialect = (typeof DIALECTS)[number];

/** The example exported with a built-in dialect. */
const exported = async (dialect: Dialect) =>
  exportDdl(await loadFiles(cachedExampleFiles()), ddlDialects[dialect]);

/** The statements of a text after its header, each without its `;`. */
function statementsOf(text: string): string[] {
  const out: string[] = [];
  const body = text.replace(/^(?:-- [^\n]*\n){3}/, '');
  for (const piece of body.split(';\n')) {
    const statement = piece.replace(/^\n/, '');
    if (statement !== '') out.push(statement);
  }
  return out;
}

/** The statements that start with each prefix, counted. */
function countByKind(text: string, kinds: readonly string[]) {
  const counts: Record<string, number> = {};
  for (const kind of kinds) counts[kind] = 0;
  for (const statement of statementsOf(text)) {
    const kind = kinds.find((one) => statement.startsWith(one));
    if (kind === undefined) throw new Error(`Unknown statement: ${statement}`);
    counts[kind]! += 1;
  }
  return counts;
}

// Spec section 2, item 3.
const SIZES: Record<
  Dialect,
  { statements: number; lines: number; bytes: number }
> = {
  postgresql: { statements: 68, lines: 182, bytes: 6560 },
  mysql: { statements: 22, lines: 137, bytes: 4767 },
};

const KINDS: Record<Dialect, Record<string, number>> = {
  postgresql: {
    'CREATE TABLE ': 10,
    'CREATE INDEX ': 1,
    'COMMENT ON ': 45,
    'ALTER TABLE ': 12,
  },
  mysql: { 'CREATE TABLE ': 10, 'ALTER TABLE ': 12 },
};

// Appendix C, "두 글의 순서".
const TABLE_ORDER = [
  'ADDRESS',
  'CATEGORY',
  'CORPORATE_CUSTOMER',
  'CUSTOMER',
  'ORDERS',
  'ORDER_ITEM',
  'PERSONAL_CUSTOMER',
  'PRODUCT',
  'PRODUCT_TAG',
  'TAG',
];

const FOREIGN_KEY_ORDER = [
  'ADDRESS_customer_has_address',
  'CATEGORY_category_has_subcategory',
  'CORPORATE_CUSTOMER_customer_is_corporate',
  'FK_ORDERS_CUSTOMER',
  'ORDERS_order_bills_to',
  'ORDERS_order_ships_to',
  'ORDER_ITEM_order_contains_item',
  'ORDER_ITEM_product_ordered_as_item',
  'PERSONAL_CUSTOMER_customer_is_personal',
  'PRODUCT_category_classifies_product',
  'PRODUCT_TAG_product_tag_product',
  'PRODUCT_TAG_product_tag_tag',
];

// The SQL blocks of appendix C, copied as the spec writes them.
const APPENDIX_C: Record<Dialect, string[]> = {
  postgresql: [
    `-- erdmaker DDL export
-- model: shop
-- dialect: postgresql
`,
    `CREATE TABLE "ORDERS" (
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
`,
    `ALTER TABLE "ORDERS"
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
`,
  ],
  mysql: [
    `CREATE TABLE \`ORDERS\` (
  \`ORD_NO\` bigint NOT NULL COMMENT '주문번호',
  \`CUST_NO\` bigint NOT NULL COMMENT '고객번호',
  \`SHIP_ADDR_NO\` bigint NOT NULL COMMENT '배송주소번호',
  \`BILL_ADDR_NO\` bigint COMMENT '청구주소번호',
  \`ORD_DTM\` datetime NOT NULL COMMENT '주문일시',
  \`CREATED_AT\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성일시',
  PRIMARY KEY (\`ORD_NO\`),
  INDEX \`IX_ORDERS_CUST_DTM\` (\`CUST_NO\`, \`ORD_DTM\`)
) COMMENT = '주문';
`,
    `ALTER TABLE \`ORDERS\`
  ADD CONSTRAINT \`FK_ORDERS_CUSTOMER\` FOREIGN KEY (\`CUST_NO\`)
  REFERENCES \`CUSTOMER\` (\`CUST_NO\`)
  ON DELETE RESTRICT
  ON UPDATE RESTRICT;

ALTER TABLE \`ORDERS\`
  ADD CONSTRAINT \`ORDERS_order_bills_to\` FOREIGN KEY (\`BILL_ADDR_NO\`)
  REFERENCES \`ADDRESS\` (\`ADDR_NO\`)
  ON DELETE SET NULL;

ALTER TABLE \`ORDERS\`
  ADD CONSTRAINT \`ORDERS_order_ships_to\` FOREIGN KEY (\`SHIP_ADDR_NO\`)
  REFERENCES \`ADDRESS\` (\`ADDR_NO\`);
`,
  ],
};

const QUOTES: Record<Dialect, string> = { postgresql: '"', mysql: '`' };

/** The bytes of the golden file of `dialect` (spec section 6). */
const golden = (dialect: Dialect): Buffer =>
  readFileSync(new URL(`./golden/shop.${dialect}.sql`, import.meta.url));

/** The quoted names after `prefix` at the start of a line, in text order. */
function namesAfter(text: string, dialect: Dialect, prefix: string): string[] {
  const quote = QUOTES[dialect];
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith(`${prefix}${quote}`)) continue;
    const start = prefix.length + 1;
    out.push(line.slice(start, line.indexOf(quote, start)));
  }
  return out;
}

describe('예제 내보내기', () => {
  describe.each(DIALECTS)('%s', (dialect) => {
    test('exports the example without issues and with its counts', async () => {
      const result = await exported(dialect);
      expect(result.issues).toEqual([]);
      expect(result.counts).toEqual({
        tables: 10,
        columns: 35,
        primaryKeys: 10,
        uniqueKeys: 3,
        indexes: 1,
        foreignKeys: 12,
      });
    });

    test('writes line feeds only, one at the end and no two blank lines', async () => {
      const { text } = await exported(dialect);
      expect(text).not.toContain('\r');
      expect(text.endsWith('\n')).toBe(true);
      expect(text.endsWith('\n\n')).toBe(false);
      expect(text).not.toContain('\n\n\n');
    });

    test('starts with the three lines of the header', async () => {
      const { text } = await exported(dialect);
      expect(text.split('\n').slice(0, 4)).toEqual([
        '-- erdmaker DDL export',
        '-- model: shop',
        `-- dialect: ${dialect}`,
        '',
      ]);
    });

    test('ends its statements with a semicolon and a line feed, by kind', async () => {
      const { text } = await exported(dialect);
      expect(text.split(';\n').length - 1).toBe(SIZES[dialect].statements);
      expect(countByKind(text, Object.keys(KINDS[dialect]))).toEqual(
        KINDS[dialect],
      );
    });

    test('has the lines and the UTF-8 bytes of spec section 2', async () => {
      const { text } = await exported(dialect);
      expect(text.split('\n').length - 1).toBe(SIZES[dialect].lines);
      expect(new TextEncoder().encode(text).length).toBe(SIZES[dialect].bytes);
    });

    test('leaves out the logical attribute total_amt', async () => {
      const { text } = await exported(dialect);
      expect(text).not.toContain('TOTAL_AMT');
      expect(text).not.toContain('total_amt');
    });

    test('creates the tables in the order of appendix C', async () => {
      const { text } = await exported(dialect);
      expect(namesAfter(text, dialect, 'CREATE TABLE ')).toEqual(TABLE_ORDER);
    });

    test('adds the foreign keys in the order of appendix C', async () => {
      const { text } = await exported(dialect);
      expect(namesAfter(text, dialect, '  ADD CONSTRAINT ')).toEqual(
        FOREIGN_KEY_ORDER,
      );
    });

    test('holds the SQL blocks of appendix C', async () => {
      const { text } = await exported(dialect);
      for (const block of APPENDIX_C[dialect]) expect(text).toContain(block);
    });

    test('writes the bytes of the golden file', async () => {
      const { text } = await exported(dialect);
      // The text first, so a failure shows where they differ; then the bytes.
      expect(text).toBe(golden(dialect).toString('utf8'));
      const bytes = Buffer.from(text, 'utf8');
      expect(bytes.equals(golden(dialect))).toBe(true);
    });

    test('has the SQL blocks of appendix C in the golden file', () => {
      const file = golden(dialect).toString('utf8');
      for (const block of APPENDIX_C[dialect]) expect(file).toContain(block);
    });
  });

  test('quotes the name after every CREATE TABLE of PostgreSQL', async () => {
    const { text } = await exported('postgresql');
    const after: string[] = [];
    for (let at = text.indexOf('CREATE TABLE '); at !== -1;) {
      after.push(text.charAt(at + 'CREATE TABLE '.length));
      at = text.indexOf('CREATE TABLE ', at + 1);
    }
    expect(after).toEqual(Array<string>(10).fill('"'));
  });
});
