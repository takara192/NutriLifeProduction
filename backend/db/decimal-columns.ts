import type { Knex } from "knex";

export function decimalColumn(db: Knex, column: string, alias = column) {
  return db.raw("CAST(?? AS CHAR) AS ??", [column, alias]);
}

export function decimalParameter(db: Knex, value: string | null) {
  return value === null ? null : db.raw("CAST(? AS DECIMAL(18, 6))", [value]);
}
