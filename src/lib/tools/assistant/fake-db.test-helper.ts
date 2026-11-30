/*
 * A small in-memory stand-in for a supabase-js client, for the assistant's tool tests (30 Nov audit). Only reads: the
 * tools never write (read-only.ts), and a write verb here throws. It behaves as PostgREST does where the tools depend
 * on it: at most 1,000 rows per answer (the server's max-rows, whatever .limit() asks), `count: "exact", head: true`,
 * and a table can be made to fail the way a database error comes back — `{ data: null, error }`, never a throw.
 * Comparisons are numeric when both sides are numbers. No I/O.
 */

export type Row = Record<string, unknown>;

const MAX_ROWS = 1000;

type Filter = (r: Row) => boolean;

const cmp = (a: unknown, b: unknown): number => {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const na = Number(a), nb = Number(b);
  if (a !== null && b !== null && a !== "" && b !== "" && Number.isFinite(na) && Number.isFinite(nb) && typeof a !== "boolean") return na - nb;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
};

export class FakeDb {
  readonly tables = new Map<string, Row[]>();
  /** Tables that answer with a database error. */
  readonly failing = new Set<string>();
  /** Every read: the table and the filters as written. */
  readonly reads: Array<{ table: string; filters: string[] }> = [];

  seed(table: string, rows: Row[]): this {
    this.tables.set(table, rows);
    return this;
  }

  client(): { from: (table: string) => FakeQuery; rpc: (fn: string) => Promise<{ data: null; error: { message: string } }> } {
    return {
      from: (table: string) => new FakeQuery(this, table),
      rpc: async (fn: string) => ({ data: null, error: { message: `no rpc ${fn} in the fake` } }),
    };
  }
}

export class FakeQuery implements PromiseLike<{ data: unknown; error: { message: string } | null; count: number | null }> {
  private filters: Filter[] = [];
  private written: string[] = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private from_ = 0;
  private to_: number | null = null;
  private limit_: number | null = null;
  private head = false;
  private counted = false;
  private single: "maybe" | "one" | null = null;
  private readonly db: FakeDb;
  private readonly table: string;

  constructor(db: FakeDb, table: string) {
    this.db = db;
    this.table = table;
  }

  private add(text: string, f: Filter): this {
    this.written.push(text);
    this.filters.push(f);
    return this;
  }

  select(_cols?: string, opts?: { count?: string; head?: boolean }): this {
    this.head = !!opts?.head;
    this.counted = opts?.count === "exact";
    return this;
  }
  eq(col: string, v: unknown) { return this.add(`${col}=eq.${v}`, (r) => r[col] !== null && r[col] !== undefined && cmp(r[col], v) === 0); }
  neq(col: string, v: unknown) { return this.add(`${col}=neq.${v}`, (r) => !(r[col] !== null && r[col] !== undefined && cmp(r[col], v) === 0)); }
  is(col: string, v: null) { return this.add(`${col}=is.${v}`, (r) => (r[col] ?? null) === v); }
  not(col: string, op: string, v: unknown) {
    if (op !== "is" || v !== null) throw new Error(`fake-db: unsupported not.${op}`);
    return this.add(`${col}=not.is.null`, (r) => (r[col] ?? null) !== null);
  }
  in(col: string, vs: readonly unknown[]) { return this.add(`${col}=in.(${vs.length})`, (r) => vs.some((v) => r[col] !== null && r[col] !== undefined && cmp(r[col], v) === 0)); }
  gte(col: string, v: unknown) { return this.add(`${col}=gte.${v}`, (r) => r[col] !== null && r[col] !== undefined && cmp(r[col], v) >= 0); }
  gt(col: string, v: unknown) { return this.add(`${col}=gt.${v}`, (r) => r[col] !== null && r[col] !== undefined && cmp(r[col], v) > 0); }
  lte(col: string, v: unknown) { return this.add(`${col}=lte.${v}`, (r) => r[col] !== null && r[col] !== undefined && cmp(r[col], v) <= 0); }
  lt(col: string, v: unknown) { return this.add(`${col}=lt.${v}`, (r) => r[col] !== null && r[col] !== undefined && cmp(r[col], v) < 0); }
  ilike(col: string, pattern: string) {
    const re = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*")}$`, "i");
    return this.add(`${col}=ilike.${pattern}`, (r) => r[col] !== null && r[col] !== undefined && re.test(String(r[col])));
  }
  order(col: string, opts?: { ascending?: boolean }) { this.orders.push({ col, asc: opts?.ascending !== false }); return this; }
  range(from: number, to: number) { this.from_ = from; this.to_ = to; return this; }
  limit(n: number) { this.limit_ = n; return this; }
  maybeSingle() { this.single = "maybe"; return this; }
  insert(): never { throw new Error("fake-db: the assistant never writes"); }
  update(): never { throw new Error("fake-db: the assistant never writes"); }
  upsert(): never { throw new Error("fake-db: the assistant never writes"); }
  delete(): never { throw new Error("fake-db: the assistant never writes"); }

  private run(): { data: unknown; error: { message: string } | null; count: number | null } {
    this.db.reads.push({ table: this.table, filters: this.written });
    if (this.db.failing.has(this.table)) return { data: null, error: { message: `${this.table} is unreachable` }, count: null };
    let rows = (this.db.tables.get(this.table) ?? []).filter((r) => this.filters.every((f) => f(r)));
    const total = rows.length;
    if (this.head) return { data: null, error: null, count: total };
    for (const o of [...this.orders].reverse()) rows = [...rows].sort((a, b) => (o.asc ? 1 : -1) * cmp(a[o.col] ?? "", b[o.col] ?? ""));
    rows = rows.slice(this.from_);
    const want = Math.min(this.to_ !== null ? this.to_ - this.from_ + 1 : Infinity, this.limit_ ?? Infinity, MAX_ROWS);
    rows = rows.slice(0, want);
    if (this.single) return rows.length > 1 && this.single === "one" ? { data: null, error: { message: "several rows" }, count: null } : { data: rows[0] ?? null, error: null, count: null };
    return { data: rows, error: null, count: this.counted ? total : null };
  }

  then<A = { data: unknown; error: { message: string } | null; count: number | null }, B = never>(
    ok?: ((v: { data: unknown; error: { message: string } | null; count: number | null }) => A | PromiseLike<A>) | null,
    bad?: ((e: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(ok, bad);
  }
}
