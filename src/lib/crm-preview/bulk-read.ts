/*
 * Reading a big list fast (3 Dec: Keyes moved 84,386 agents to Prospects in one click, and its Prospects page never
 * loaded — every part of it read one request after another: the list itself 1,000 rows at a time (~56 s), the agents
 * 150 at a time (~4 min), and which of them are in the client's campaigns 150 at a time (~3.5 min)).
 *
 * Pure helpers, no database of their own, so the rules are under test: a few requests at once (never a flood on the
 * shared databases), pages read in waves until one comes back short, a list's order put back exactly, and agents
 * remembered by id so a list that grows reads only its new agents.
 */

/** Run these jobs, at most `n` at once; the results in the jobs' own order. */
export async function pooled<T>(jobs: ReadonlyArray<() => Promise<T>>, n: number): Promise<T[]> {
  const out = new Array<T>(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, jobs.length)) }, async () => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await jobs[i]();
    }
  }));
  return out;
}

/**
 * Every page of a list, `wave` pages at once: page k holds rows k*size … k*size+size-1. Reading stops after the wave
 * in which a page came back short (the end of the list); pages after a short one are dropped, so a row is never read
 * twice. `fetchPage` returns null when the list can't be read at all (a missing table) — then so does this.
 */
export async function readAllPages<T>(fetchPage: (from: number, to: number) => Promise<T[] | null>, size = 1000, wave = 6, maxRows = 2_000_000): Promise<T[] | null> {
  const out: T[] = [];
  for (let first = 0; first * size < maxRows; first += wave) {
    const pages = await Promise.all(Array.from({ length: wave }, (_, i) => fetchPage((first + i) * size, (first + i) * size + size - 1)));
    for (const page of pages) {
      if (page === null) return null;
      out.push(...page);
      if (page.length < size) return out;
    }
  }
  return out;
}

/**
 * A Postgres timestamptz as PostgREST writes it ("2026-12-02T21:45:48.872123+00:00", the fraction trimmed of trailing
 * zeros or absent), as microseconds since 1970 — exact, where Date keeps milliseconds only. Unreadable: -Infinity.
 */
export function micros(ts: string | null | undefined): number {
  if (!ts) return -Infinity;
  const m = /^(.*?T\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d(?::?\d\d)?)?$/.exec(ts.trim());
  if (!m) return -Infinity;
  const zone = !m[3] || m[3] === "Z" ? "Z" : m[3].length === 3 ? `${m[3]}:00` : m[3].includes(":") ? m[3] : `${m[3].slice(0, 3)}:${m[3].slice(3)}`;
  const ms = Date.parse(`${m[1]}${zone}`);
  if (!Number.isFinite(ms)) return -Infinity;
  return ms * 1000 + Number((m[2] ?? "").padEnd(6, "0"));
}

/**
 * Rows read in the database's own agent_id order (ORDER BY agent_id), put in `ORDER BY added_at DESC, agent_id ASC`
 * order: newest first, and — the sort being stable — the database's agent_id order (its collation, not JavaScript's)
 * among rows added at the same moment. Exactly the order one `order=added_at.desc,agent_id.asc` query gives.
 */
export function newestFirst<T extends { added_at: string | null }>(byAgentId: readonly T[]): T[] {
  const at = new Map<T, number>(byAgentId.map((r) => [r, micros(r.added_at)]));
  return [...byAgentId].sort((a, b) => (at.get(b) as number) - (at.get(a) as number));
}

/** Split into parts of `size`. */
export function parts<T>(all: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < all.length; i += size) out.push(all.slice(i, i + size));
  return out;
}

/*
 * Agents remembered by id (shared by every page of every portal): an agent read once is served from here for
 * `ttlMs`, then still served while it is read again in the background — so a list of 84,386 agents is read once, a
 * list that grows reads only its new agents, and nobody waits on a refresh. An id the agent database doesn't have is
 * remembered as missing too (and asked again after `ttlMs`). At most `max` agents; past it the oldest go.
 */
export interface AgentMemory<R> {
  /** These agents, in the order of `ids`, the ones the database doesn't have left out. */
  get(ids: readonly string[]): Promise<R[]>;
  /** How many are remembered (tests, logs). */
  size(): number;
}

export function agentMemory<R extends { id: string }>(
  read: (ids: readonly string[]) => Promise<R[]>,
  opts: { ttlMs: number; max: number; now?: () => number; store?: Map<string, { row: R | null; at: number }> },
): AgentMemory<R> {
  const now = opts.now ?? Date.now;
  const rows = opts.store ?? new Map<string, { row: R | null; at: number }>();
  // The read under way for an agent, if any. Emptied whenever no read is running (never grows past the reads in flight).
  const reading = new Map<string, Promise<void> | null>();
  let running = 0;

  const remember = (asked: readonly string[], got: readonly R[], at: number) => {
    const byId = new Map(got.map((r) => [String(r.id), r]));
    for (const id of asked) rows.set(id, { row: byId.get(id) ?? null, at });
    // Past `max`: the first remembered go (a Map keeps the order agents were first remembered in).
    if (rows.size > opts.max) {
      const keep = [...rows.entries()].slice(rows.size - opts.max);
      rows.clear();
      for (const [id, e] of keep) rows.set(id, e);
    }
  };
  const start = (ids: readonly string[]): Promise<void> => {
    const at = now();
    running++;
    const p: Promise<void> = read(ids).then((got) => remember(ids, got, at)).finally(() => {
      for (const id of ids) if (reading.get(id) === p) reading.set(id, null);
      if (--running === 0) reading.clear();
    });
    for (const id of ids) reading.set(id, p);
    return p;
  };
  const busy = (id: string) => !!reading.get(id);

  return {
    size: () => rows.size,
    async get(asked) {
      // Each agent once, as an `id=in.(…)` read gives it.
      const ids = [...new Set(asked)];
      const t = now();
      const missing = ids.filter((id) => !rows.has(id) && !busy(id));
      const waits = new Set<Promise<void>>();
      for (const id of ids) if (!rows.has(id) && busy(id)) waits.add(reading.get(id) as Promise<void>);
      if (missing.length) waits.add(start(missing));
      await Promise.all(waits);
      // Old ones are served as they are and read again in the background; a failed refresh keeps them (logged).
      const old = ids.filter((id) => { const e = rows.get(id); return !!e && t - e.at >= opts.ttlMs && !busy(id); });
      if (old.length) start(old).catch((err) => console.error("[crm-preview] agents refresh", err instanceof Error ? err.message : err));
      const out: R[] = [];
      for (const id of ids) { const r = rows.get(id)?.row; if (r) out.push(r); }
      return out;
    },
  };
}
