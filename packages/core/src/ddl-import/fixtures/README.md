# Dump fixtures

The two files here are the golden DDL (`packages/core/src/ddl/golden/`) loaded into a real server and dumped back (`docs/specs/ddl-import.md`, FR-14). The content comes from the public example model. The files are kept byte for byte as the dump tools wrote them.

| File                 | Image            | Tool                               |
| -------------------- | ---------------- | ---------------------------------- |
| `shop.pg_dump.sql`   | `postgres:17.11` | `pg_dump` 17.11                    |
| `shop.mysqldump.sql` | `mysql:8.4.13`   | `mysqldump` 10.13 (Distrib 8.4.13) |

## How they were made

From the repository root, with the containers of `docker-compose.test.yml` up (`docker compose -f docker-compose.test.yml up -d --wait`). `<db>` is a throwaway database named `erdmaker_<12 hex digits>`, dropped at the end.

```bash
c='docker compose -f docker-compose.test.yml exec -T'
g=packages/core/src/ddl/golden
f=packages/core/src/ddl-import/fixtures

$c postgres psql -U postgres -v ON_ERROR_STOP=1 -q -c 'CREATE DATABASE <db>'
$c postgres psql -U postgres -v ON_ERROR_STOP=1 -q -d <db> < $g/shop.postgresql.sql
$c postgres pg_dump -U postgres --schema-only <db> > $f/shop.pg_dump.sql
$c postgres psql -U postgres -q -c 'DROP DATABASE <db>'

$c mysql mysql -uroot -perdmaker-test --default-character-set=utf8mb4 -e 'CREATE DATABASE <db>'
$c mysql mysql -uroot -perdmaker-test --default-character-set=utf8mb4 <db> < $g/shop.mysql.sql
$c mysql mysqldump -uroot -perdmaker-test --default-character-set=utf8mb4 --no-data <db> > $f/shop.mysqldump.sql
$c mysql mysql -uroot -perdmaker-test -e 'DROP DATABASE <db>'
```

`--default-character-set=utf8mb4` is needed on both MySQL clients: without it the Korean comments are broken.

Lines that differ on every dump: the text of `\restrict` and `\unrestrict` in `shop.pg_dump.sql`, and the database name (`-- Host: … Database:`) and the time (`-- Dump completed on`) in `shop.mysqldump.sql`.
