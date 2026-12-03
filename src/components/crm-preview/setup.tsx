"use client";

/*
 * The redesign's Setup wizard (Setup-1-Team … Setup-6-Done, and the -Empty
 * variants), on the client's real lists: their team, My Agents, DNC List,
 * market and prospects. The design draws it full-page, without the sidebar.
 * Moving between steps works; anything that would add, remove or save is
 * inert (k.ts RO). The design shows each step's "-Empty" variant when its
 * list is empty; so does the preview.
 *
 * On the Demo Portal (22 Oct) the wizard's own lists save, as the pages do
 * (demo-save.ts): the team (add, edit, remove, the switch), My Agents and DNC
 * (add by hand, Import CSV, remove). Ticking agents from the market is shown
 * on the page only and never saved — those are real agents (the Demo's sample
 * market), and a DNC address would also stop the reply agent answering that
 * person for every client (the user, 22 Oct: "Show only, don't save").
 * "Who we email" (prospects) and "Your offer" stay as drawn.
 *
 * The two market steps (My Agents, Who we email) filter with Market's own
 * filter bar (market.tsx MarketFilters, 28 Oct) — the same panels, the same
 * query, so a count here is the count on Market.
 *
 * Names here are the setup family's (scripts/crm-preview-css.mjs): .sbulk
 * .sacts .snx .ssec.
 */

import { useEffect, useMemo, useState } from "react";

import type { TeamMember } from "@/lib/tools/master-inbox/portals/stages-shared";
import type { AgentEntry, DncEntry } from "@/lib/tools/master-inbox/portals/portal-data";
import { abbrevUsd, formatPhone, initials, SETUP_OFFERS, type PortalOffer } from "@/lib/crm-preview/model";
import { MAX_EXCEPT, maxPage, SETUP_PAGE_SIZE } from "@/lib/crm-preview/market-model";

import { csvRowToAgent, csvRowToDnc } from "@/lib/tools/master-inbox/portals/csv";

import { Icon } from "./icons";
import { k, off, RO, withIds } from "./k";
import { anyPicks, Chip, MarketFilters, NO_PICKS, pickParams, type Picks, type Row } from "./market";
import { DncAddDialog, ImportDialog, TeamAddForm } from "./dialogs";
import { importCsv, useDemo } from "./demo-save";
import { firstName } from "@/lib/crm-preview/signed-in";
import logo from "./brokerstaffer-logo.png";

const STEPS = ["Welcome and your team", "My Agents", "DNC List", "Who we email", "Your offer"] as const;
const PER = SETUP_PAGE_SIZE;

export interface SetupClient {
  id: string;
  name: string;
  contactName: string | null;
  /** The signed-in person's address: their team row is "You" (and can't be removed). */
  youEmail?: string | null;
  /** What the client's record says it covers (areas, else MLS), for the welcome line. */
  coverage: string | null;
}

const fmt = (n: number) => n.toLocaleString("en-US");
const has = (q: string, ...vals: Array<string | null | undefined>) => {
  const s = q.trim().toLowerCase();
  return !s || vals.some((v) => (v ?? "").toLowerCase().includes(s));
};

/* The List column's tags (Setup-2/3/4): My Agents, DNC List, Prospects — each its page's own name (23 Nov: "My agent"
 * was a typo); anything else as plain grey text. */
function ListTag({ list }: { list: string }) {
  if (list === "My Agents") return <span className={k("tag ok")}>My Agents</span>;
  if (list === "DNC List") return <span className={k("tag no")}>DNC List</span>;
  if (list === "Prospects") return <span className={k("tag ltg")}>Prospects</span>;
  return <span className={k("sub")}>{list}</span>;
}

/* "1-8 of 41,870 matching agents" · Previous · Next, as the design writes it. */
function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  if (total === 0) return null;
  const from = (page - 1) * PER + 1;
  const to = Math.min(total, page * PER);
  return (
    <div className={k("tf")}>
      <span>{fmt(from)}-{fmt(to)} of {fmt(total)} matching agents</span>
      <div className={k("pg")}>
        <button className={k("btn sm")} type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button className={k("btn sm")} type="button" disabled={to >= total || page >= maxPage(PER)} title={page >= maxPage(PER) && to < total ? "A search shows its first 1,000 agents — narrow the filters to see others" : undefined} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

function Head({ step, title, text, actions }: { step: number; title: string; text: string; actions?: React.ReactNode }) {
  return (
    <div className={k("hd")}>
      <div>
        <span className={k("ey")}>Step {step} of 5 · {STEPS[step - 1]}</span>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {actions ? <div className={k("sacts")}>{actions}</div> : null}
    </div>
  );
}

function Tabs<T extends string>({ tabs, on, onTab }: { tabs: Array<{ id: T; label: string; count: number | null }>; on: T; onTab: (id: T) => void }) {
  return (
    <div className={k("ctabs")} role="tablist" aria-label="List">
      {tabs.map((t) => (
        <button key={t.id} className={k(t.id === on ? "ctab on" : "ctab")} type="button" role="tab" aria-selected={t.id === on} onClick={() => onTab(t.id)}>
          {t.label}<span>{t.count === null ? "…" : fmt(t.count)}</span>
        </button>
      ))}
    </div>
  );
}

const Divider = () => <span style={{ width: 1, height: 20, background: "#ebedf0", margin: "0 4px" }} />;

/* A table with nobody in it says why (a client with no MLS on record has no market). */
function NoRows({ cols, why }: { cols: number; why: string }) {
  return <tr><td /><td colSpan={cols - 1} className="cpv-muted" style={{ padding: "18px 0" }}>{why}</td></tr>;
}

/* The design's search box is 280px for "Search all 41,870 agents in your market"; a longer count widens it rather than cutting the word off. */
const searchWidth = (placeholder: string) => Math.max(280, 280 + (placeholder.length - 39) * 7);

/** A page of the client's market or prospects, eight at a time, from the preview's market route — filtered as Market filters (pickParams). */
function useMarket(clientId: string, list: "market" | "prospects", page: number, q: string, f: Picks, enabled = true, version = 0, dncOnly = false) {
  const [state, setState] = useState<{ total: number | null; rows: Row[]; loading: boolean; unavailable: string | null }>({ total: null, rows: [], loading: true, unavailable: null });
  const fKey = JSON.stringify(f);
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    const sp = new URLSearchParams({ client: clientId, list, page: String(page), per: String(PER) });
    if (q) sp.set("q", q);
    // Only the agents on the client's DNC List (Setup › Your DNC List), with every Market filter (market.ts dncOnly).
    if (dncOnly) sp.set("onlist", "dnc");
    pickParams(sp, f);
    setState((s) => ({ ...s, loading: true }));
    fetch(`/api/crm-preview/market?${sp.toString()}`, { signal: ctrl.signal })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        // A refusal or a server error is said, never shown as "no agents" with a count of 0 (22 Oct audit) — the total stays unknown.
        if (!r.ok) return setState({ total: null, rows: [], loading: false, unavailable: j.error ?? "The agent database could not be read just now. Please try again." });
        setState({ total: j.unavailable ? 0 : j.total ?? 0, rows: j.rows ?? [], loading: false, unavailable: j.unavailable ?? null });
      })
      .catch((err) => { if (err?.name !== "AbortError") setState({ total: null, rows: [], loading: false, unavailable: "Couldn't reach the server. Please try again." }); });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fKey stands for f
  }, [clientId, list, page, q, fKey, enabled, version, dncOnly]);
  return state;
}

function useDebounced(value: string) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value.trim()), 400);
    return () => clearTimeout(t);
  }, [value]);
  return v;
}

// ------------------------------------------------------------- the steps ---

function TeamStep({ client, team }: { client: SetupClient; team: TeamMember[] }) {
  const first = firstName(client.contactName ?? client.name);
  const you = (client.contactName ?? "").trim().toLowerCase();
  const { live, save } = useDemo();
  const [form, setForm] = useState<"add" | TeamMember | null>(null);
  const addMember = live ? { onClick: () => setForm("add") } : RO;
  const remove = async (m: TeamMember) => { if (window.confirm(`Remove ${m.name} from the team?`)) await save({ type: "team.delete", ids: [m.id] }); };
  return (
    <>
      <Head step={1} title={first ? `Welcome to BrokerStaffer, ${first}.` : "Welcome to BrokerStaffer."} text={client.coverage ?? client.name} />
      <div className={k("card")}>
        <div className={k("ssec")}>
          <div>
            <h2>Your team</h2>
            <p>Add the people who work interested agents, so you can assign agents to them in your pipeline. Who receives them by email is set with our&nbsp;team.</p>
          </div>
          <button className={k("btn")} type="button" {...addMember}><Icon name="plus" size={15} />Add member</button>
        </div>
        {form ? (
          <div style={{ padding: "0 20px 16px" }}>
            <TeamAddForm
              key={form === "add" ? "add" : form.id}
              initial={form === "add" ? undefined : { name: form.name, email: form.email, title: form.title, phone: form.phone }}
              onClose={() => setForm(null)}
              onSave={(v) => (form === "add" ? save({ type: "team.add", name: v.name, email: v.email, title: v.title, phone: v.phone }) : save({ type: "team.edit", id: form.id, name: v.name, email: v.email, title: v.title, phone: v.phone }))}
            />
          </div>
        ) : null}
        <table className={k("tb")} style={{ borderTop: "1px solid #ebedf0" }}>
          <thead>
            <tr>
              <th>Member</th>
              <th>Title</th>
              <th>Email</th>
              <th>Phone</th>
              <th>Active</th>
              <th className={k("r")}><span style={{ position: "absolute", left: -9999 }}>Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {team.map((m) => {
              const isYou = client.youEmail ? (m.email ?? "").trim().toLowerCase() === client.youEmail : !!you && m.name.trim().toLowerCase() === you;
              return (
                <tr key={m.id}>
                  <td>
                    <span className={k("nmw")}>
                      <span className={k("av")}>{initials(m.name)}</span>
                      <span className={k("nm")}>{m.name}</span>
                      {isYou ? <span className={k("tag")}>You</span> : null}
                    </span>
                  </td>
                  <td>{m.title || "–"}</td>
                  <td>{m.email}</td>
                  <td className={k("sub")}>{formatPhone(m.phone) ?? "–"}</td>
                  <td>
                    <span
                      className={k(m.active ? "sw" : "sw off")}
                      role="switch"
                      aria-checked={m.active}
                      aria-label={`${m.name} is active`}
                      {...(live ? { tabIndex: 0, style: { cursor: "pointer" }, onClick: () => void save({ type: "team.active", id: m.id, active: !m.active }), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); void save({ type: "team.active", id: m.id, active: !m.active }); } } } : RO)}
                    />
                  </td>
                  <td className={k("r")}>
                    <button className={k("ib")} type="button" aria-label={`Edit ${m.name}`} {...(live ? { onClick: () => setForm(m) } : RO)}><Icon name="pencil" size={16} /></button>
                    {isYou ? null : <button className={k("ib")} type="button" aria-label={`Remove ${m.name}`} {...(live ? { onClick: () => void remove(m) } : RO)}><Icon name="trash" size={16} /></button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {team.length <= 1 ? (
          <div className={k("addrow")}>
            <span>Add the recruiters and managers who work interested&nbsp;agents.</span>
            <button className={k("btn sm")} type="button" {...addMember}><Icon name="plus" size={14} />Add member</button>
          </div>
        ) : null}
      </div>
    </>
  );
}

function AgentsStep({ clientId, agents }: { clientId: string; agents: AgentEntry[] }) {
  const [tab, setTab] = useState<"market" | "mine">("market");
  const [search, setSearch] = useState("");
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  // Market's own filters (28 Oct, the user: "the same filters ui … that we in markets page"; one pick each of Office, Brokerage, City and Years before).
  const [f, setF] = useState<Picks>(NO_PICKS);
  const [version, setVersion] = useState(0);
  const market = useMarket(clientId, "market", tab === "market" ? page : 1, tab === "market" ? q : "", f, true, version);
  useEffect(() => setPage(1), [tab, q, f]);
  const mine = useMemo(() => agents.filter((a) => has(q, a.name, a.email, a.phone)), [agents, q]);
  // Agents just added show on My Agents at once; the market's reload (a few seconds) then confirms it.
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setAdded(new Set()), [market.rows]);
  const rows: Array<{ id: string; name: string; office: string | null; city: string | null; email: string | null; years: number | null; list: string }> =
    tab === "market"
      ? market.rows.map((r) => ({ id: r.id, name: r.name, office: r.office ?? r.brokerage, city: r.officeCity, email: r.email ?? null, years: r.years ?? null, list: added.has(r.id) ? "My Agents" : r.list }))
      : mine.slice((page - 1) * PER, page * PER).map((a) => ({ id: a.id, name: a.name, office: null, city: null, email: a.email, years: null, list: "My Agents" }));
  const total = tab === "market" ? market.total ?? 0 : mine.length;
  const n = agents.length;
  const demo = useDemo();
  const { live, save } = demo;
  const [importing, setImporting] = useState(false);
  // On the Demo: market ticks live on the page only (never saved — real agents); My Agents ticks pick rows to remove.
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setPicked(new Set()), [agents]);
  /*
   * Select all (24 Nov, client: "a Select All option ... to allow users to select all agents at once"). On the market
   * tab: every agent matching the search and filters, sent as the filters (market.moveAll), as Market's own "Select
   * all" does — every one of them, no limit (24 Nov, Sankalp), asked first: My Agents blocks each agent's email in every
   * campaign, for good. On the My Agents tab: every agent matching the search, for Remove selected.
   */
  const [allMarked, setAllMarked] = useState(false);
  // Unticked after "Select all": left out, everyone else that matches stays selected (3 Dec, Gabriel; as Market).
  const [unmarked, setUnmarked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { setAllMarked(false); setUnmarked(new Set()); }, [tab, q, f]);
  // As the design draws it: a row is ticked when the agent is on My Agents; ticking or unticking would change the list, so it is inert (except on the Demo, above).
  const onList = (r: { list: string }) => r.list === "My Agents";
  const isTicked = (r: { id: string; list: string }) => (live && tab === "mine" ? picked.has(r.id) : onList(r) || (live && (allMarked ? !unmarked.has(r.id) : marked.has(r.id))));
  const ticked = rows.filter(isTicked).length;
  // Unticking one row while "all" is selected leaves out only that agent (3 Dec); ticking it again puts it back.
  const pageMarketIds = () => rows.filter((r) => !onList(r)).map((r) => r.id);
  const tick = (r: { id: string; list: string }) => {
    if (tab === "mine") setPicked((cur) => withIds(cur, [r.id], !cur.has(r.id)));
    else if (!onList(r)) {
      if (allMarked) { setUnmarked((cur) => withIds(cur, [r.id], !cur.has(r.id))); return; }
      setMarked((cur) => withIds(cur, [r.id], !cur.has(r.id)));
    }
  };
  const tickAll = () => {
    const ids = rows.filter((r) => tab === "mine" || !onList(r)).map((r) => r.id);
    // With "all that match": this page's agents left out, or put back if some were.
    if (tab === "market" && allMarked) { const page = pageMarketIds(); const allOn = page.every((id) => !unmarked.has(id)); setUnmarked((cur) => withIds(cur, page, allOn)); return; }
    const on = !ids.every((id) => (tab === "mine" ? picked : marked).has(id));
    (tab === "mine" ? setPicked : setMarked)((cur) => withIds(cur, ids, on));
  };
  const selectAllMine = () => setPicked(new Set(mine.map((a) => a.id)));
  const clearMarked = () => { setMarked(new Set()); setAllMarked(false); setUnmarked(new Set()); };
  const markAll = () => { setAllMarked(true); setUnmarked(new Set()); };
  // Only ticked agents still in the list (search can hide a ticked one — 22 Oct audit: hidden ticks were deleted too).
  const pickedShown = mine.filter((a) => picked.has(a.id)).map((a) => a.id);
  const removePicked = async () => {
    const ids = pickedShown;
    if (ids.length && window.confirm(`Remove ${fmt(ids.length)} ${ids.length === 1 ? "agent" : "agents"} from My Agents?`)) await save({ type: "agent.delete", ids, bulk: true });
  };
  // Ticked market agents onto My Agents (23 Oct, demo-market.ts): by name, brokerage and phone — never the agent database's email.
  const [adding, setAdding] = useState(false);
  const addMarked = async () => {
    // Every agent ticked, on any page or search (only agents not on My Agents can be ticked) — or all that match.
    const ids = [...marked];
    const count = allMarked ? Math.max(0, total - unmarked.size) : ids.length;
    if (!count) { demo.say("Tick the agents on your team first."); return; }
    if (allMarked && unmarked.size > MAX_EXCEPT) { demo.say(`Untick up to ${fmt(MAX_EXCEPT)} after "Select all" — or narrow the search instead.`, true); return; }
    // No limit (24 Nov, Sankalp: "By select all it should select all agents") — asked first, naming how many. Only
    // agents ticked one by one are sent by name, up to the save's limit (as Who we email); "Select all" sends the filters.
    if (!allMarked && ids.length > MAX_TICKED) { demo.say(`Tick up to ${fmt(MAX_TICKED)} at a time — or filter and use "Select all" for more.`, true); return; }
    // Asked first on a client's own portal, as Market asks (28 Oct audit): My Agents are never emailed, by any campaign, for good.
    if (!demo.demo && !window.confirm(`Add ${count === 1 ? "this agent" : `${fmt(count)} agents`} to My Agents? We'll never email them in any campaign. This can't be undone.${allMarked ? " Anyone already on My Agents stays as is." : ""}`)) return;
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    pickParams(sp, f);
    setAdding(true);
    const ok = await save(allMarked ? { type: "market.moveAll", list: "market", query: sp.toString(), to: "My Agents", ...(unmarked.size ? { except: [...unmarked] } : {}) } : { type: "market.move", ids, to: "My Agents" });
    setAdding(false);
    if (ok) { setAdded(new Set(allMarked ? rows.filter((r) => !unmarked.has(r.id)).map((r) => r.id) : ids)); clearMarked(); setVersion((v) => v + 1); }
  };
  const markedCount = allMarked ? Math.max(0, total - unmarked.size) : marked.size;
  useEffect(() => { if (allMarked && total > 0 && unmarked.size >= total) { setAllMarked(false); setUnmarked(new Set()); } }, [allMarked, unmarked, total]);
  const placeholder = `Search all ${fmt(market.total ?? 0)} agents in your market`;
  return (
    <>
      <Head
        step={2}
        title="Find your agents"
        text={"Everyone already on your team. Find your office under the Brokerage filter, tick your agents and add them. We never email anyone on this\u00a0list."}
        actions={<button className={k("btn")} type="button" {...(live ? { onClick: () => setImporting(true) } : RO)}><Icon name="upload" size={15} />Import CSV</button>}
      />
      {importing ? <ImportDialog kind="agents" onClose={() => setImporting(false)} onFile={(f) => importCsv(f, csvRowToAgent, "agent.import", demo)} /> : null}
      <div className={k("card")}>
        <Tabs tabs={[{ id: "market", label: "All agents in your market", count: market.total }, { id: "mine", label: "My Agents", count: n }]} on={tab} onTab={setTab} />
        <div className={k("tbar")} style={{ flexWrap: "wrap" }}>
          <label className={k("srch")} style={{ width: searchWidth(placeholder) }}>
            <Icon name="search" size={15} />
            <input id="crx-setup-agents-search" type="search" placeholder={placeholder} aria-label="Search agents in your market" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          {/* The filters are the market's; My Agents is their own short list, searched only. */}
          {tab === "market" ? (
            <>
              <Divider />
              <MarketFilters clientId={clientId} list="market" value={f} onChange={setF} />
            </>
          ) : null}
          <button className={k("clr")} type="button" onClick={() => { setSearch(""); setF(NO_PICKS); }}>Clear all</button>
        </div>
        {n === 0 ? (
          <div className={k("sbulk idle")}>
            <span className={k("bt")}>No agents added yet. Filter by your office to find them, or import a&nbsp;CSV.</span>
            {live && tab === "market" ? (
              <button className={k("btn sm")} type="button" disabled={adding || markedCount === 0} onClick={() => void addMarked()}>{adding ? "Adding…" : markedCount ? `Add ${fmt(markedCount)} to My Agents` : "Add to My Agents"}</button>
            ) : (
              <button className={k("btn sm")} type="button" disabled>Add to My Agents</button>
            )}
          </div>
        ) : tab === "mine" ? (
          <div className={k("sbulk")}>
            <span className={k("bt")}><b className={k("num")}>{fmt(mine.length)}</b>{" "}agents match ·{" "}<span className={k("sub")}>{live && pickedShown.length ? `${fmt(pickedShown.length)} selected` : `all ${fmt(n)} added to My Agents`}</span>
              {live && mine.length > 0 && pickedShown.length < mine.length ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={selectAllMine}>Select all {fmt(mine.length)}</button></> : null}
              {live && pickedShown.length > 0 ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={() => setPicked(new Set())}>Clear selection</button></> : null}
            </span>
            <button className={k("btn sm")} type="button" {...(live ? { onClick: () => void removePicked(), disabled: pickedShown.length === 0 } : RO)}>Remove selected</button>
          </div>
        ) : (
          <div className={k("sbulk idle")}>
            <span className={k("bt")}><b className={k("num")}>{fmt(total)}</b>{" "}agents match ·{" "}<span className={k("sub")}>{allMarked ? (unmarked.size ? `${fmt(markedCount)} of ${fmt(total)} selected` : `all ${fmt(total)} selected`) : marked.size ? `${fmt(marked.size)} selected` : `${fmt(n)} added to My Agents`}</span>
              {live && total > 0 && !allMarked ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={markAll}>Select all {fmt(total)} that match</button></> : null}
              {live && (allMarked || marked.size > 0) ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={clearMarked}>Clear selection</button></> : null}
            </span>
            {live ? (
              <button className={k("btn sm")} type="button" disabled={adding} onClick={() => void addMarked()}>{adding ? "Adding…" : markedCount ? `Add ${fmt(markedCount)} to My Agents` : "Add to My Agents"}</button>
            ) : (
              <button className={k("btn sm")} type="button" {...RO}>{ticked ? "Remove selected" : "Add to My Agents"}</button>
            )}
          </div>
        )}
        <table className={k("tb")}>
          <thead>
            <tr>
              <th style={{ width: 20 }}><input type="checkbox" aria-label="Select all" checked={rows.length > 0 && ticked === rows.length} {...(live ? { onChange: tickAll } : { readOnly: true, ...RO })} /></th>
              <th>Agent</th>
              <th>Office</th>
              <th>City</th>
              <th>Email</th>
              <th className={k("r")}>Licensed</th>
              <th>List</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !(tab === "market" && market.loading) ? <NoRows cols={7} why={tab === "market" ? market.unavailable ?? "No agents match." : "No agents on My Agents yet."} /> : null}
            {rows.map((r) => (
              <tr key={r.id} className={isTicked(r) ? k("sel") : undefined}>
                <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={isTicked(r)} {...(live && !(tab === "market" && onList(r)) ? { onChange: () => tick(r) } : live ? { readOnly: true, ...off(`${r.name} is on My Agents already — remove them on the My Agents tab.`) } : { readOnly: true, ...RO })} /></td>
                <td className={k("nm")}>{r.name}</td>
                <td>{r.office ?? "–"}</td>
                <td>{r.city ?? "–"}</td>
                <td>{r.email ?? "–"}</td>
                <td className={k("r")}>{r.years !== null ? `${r.years} yrs` : "–"}</td>
                <td><ListTag list={r.list} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pager page={page} total={total} onPage={setPage} />
      </div>
    </>
  );
}

/*
 * Your DNC List — the client (24 Nov): "Display the DNC list with the same selection and filtering functionality as the
 * Markets list", and on being asked (25 Nov): "a single DNC list in the Setup Wizard with the same functionality as the
 * Markets section, allowing clients to search, filter, and select agents". One DNC List, three views of it:
 *   - Your DNC List: its agents in the client's market, with Market's own search and filters, ticking and "Select all
 *     that match" (market.ts dncOnly, ?onlist=dnc) — taken off with Remove (the Market move "Not on a list" with
 *     dncOnly: off the DNC List only, My Agents and Prospects untouched);
 *   - Add from your market: every agent in the market, the same filters — ticked or all that match, added to the DNC
 *     List (market.move / moveAll to "DNC List", no limit — Sankalp, 24 Nov), asked first: never emailed, in any campaign;
 *   - Every entry: the list as it is kept — agents and companies, anyone outside the market too — searched, by
 *     brokerage, selected and removed; added by hand or imported as before.
 */
function DncStep({ clientId, dnc }: { clientId: string; dnc: DncEntry[] }) {
  const [tab, setTab] = useState<"list" | "market" | "entries">("list");
  const [q, setQ] = useState("");
  const qMarket = useDebounced(q);
  const [page, setPage] = useState(1);
  const people = useMemo(() => dnc.filter((d) => d.kind === "agent"), [dnc]);
  const companies = useMemo(() => dnc.filter((d) => d.kind === "company"), [dnc]);
  // Your DNC List and Add from your market: Market's own filters (as Find your agents).
  const [f, setF] = useState<Picks>(NO_PICKS);
  const [version, setVersion] = useState(0);
  const onMarket = tab !== "entries";
  const market = useMarket(clientId, "market", onMarket ? page : 1, onMarket ? qMarket : "", f, onMarket, version, tab === "list");
  // Every entry: the Brokerage filter, the brokerages on the list itself.
  const [brk, setBrk] = useState<string | null>(null);
  const [dncMenu, setDncMenu] = useState<string | null>(null);
  const brokerages = useMemo(() => [...new Set(dnc.map((d) => d.brokerage).filter((b): b is string => !!b && !!b.trim()))].sort((x, y) => x.localeCompare(y)), [dnc]);
  useEffect(() => {
    if (!dncMenu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element)?.closest?.("[data-chip]")) setDncMenu(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [dncMenu]);
  useEffect(() => setPage(1), [tab, q, brk, f]);
  const demo = useDemo();
  const { live, save } = demo;
  // Added by hand: an agent, with their email (3 Nov, the user: no company section — an agent's email is required).
  const [dialog, setDialog] = useState<"agent" | "import" | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  // The list changed (an add, an import, a remove): ticks start over, and the market views read it again.
  useEffect(() => { setPicked(new Set()); setVersion((v) => v + 1); }, [dnc]);
  const opens = (d: "agent" | "import") => (live ? { onClick: () => setDialog(d) } : RO);
  const dialogs = dialog === "import" ? (
    <ImportDialog kind="dnc" onClose={() => setDialog(null)} onFile={(file) => importCsv(file, csvRowToDnc, "dnc.import", demo)} />
  ) : dialog ? (
    <DncAddDialog
      onClose={() => setDialog(null)}
      onSave={(v) => save({ type: "dnc.add", kind: "agent", name: v.name, email: v.email, phone: v.phone, brokerage: v.brokerage, domain: null, notes: v.notes })}
    />
  ) : null;

  // ---- Your DNC List / Add from your market: tick agents, or all that match. ----
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [allMarked, setAllMarked] = useState(false);
  // Unticked after "Select all": left out, everyone else that matches stays selected (3 Dec, Gabriel; as Market).
  const [unmarked, setUnmarked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Agents just added or taken off show so at once; the market's reload then confirms it.
  const [moved, setMoved] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => setMoved(new Map()), [market.rows]);
  useEffect(() => { setAllMarked(false); setMarked(new Set()); setUnmarked(new Set()); }, [qMarket, f, tab]);
  const marketRows = market.rows.map((r) => ({ id: String(r.id), name: r.name, office: r.office ?? r.brokerage, city: r.officeCity, years: r.years ?? null, list: moved.get(String(r.id)) ?? r.list }));
  const marketTotal = market.total ?? 0;
  const onDnc = (r: { list: string }) => r.list === "DNC List";
  // On Your DNC List its agents are ticked to take off; on the market, only agents not on it yet, to add.
  const tickable = (r: { list: string }) => (tab === "list" ? onDnc(r) : !onDnc(r));
  const marking = (id: string) => (allMarked ? !unmarked.has(id) : marked.has(id));
  const isMarked = (r: { id: string; list: string }) => (tab === "market" && onDnc(r)) || (live && tickable(r) && marking(r.id));
  const pageIds = marketRows.filter(tickable).map((r) => r.id);
  const pageAll = pageIds.length > 0 && pageIds.every(marking);
  const mark = (r: { id: string; list: string }) => {
    if (!tickable(r)) return;
    // With "all that match": only this agent left out (or put back) — everyone else stays selected (3 Dec).
    if (allMarked) { setUnmarked((cur) => withIds(cur, [r.id], !cur.has(r.id))); return; }
    setMarked((cur) => withIds(cur, [r.id], !cur.has(r.id)));
  };
  const markPage = () => {
    if (allMarked) { setUnmarked((cur) => withIds(cur, pageIds, pageAll)); return; }
    setMarked((cur) => withIds(cur, pageIds, !pageAll));
  };
  const clearMarked = () => { setMarked(new Set()); setAllMarked(false); setUnmarked(new Set()); };
  const markAll = () => { setAllMarked(true); setUnmarked(new Set()); };
  const markedCount = allMarked ? Math.max(0, marketTotal - unmarked.size) : marked.size;
  useEffect(() => { if (allMarked && marketTotal > 0 && unmarked.size >= marketTotal) { setAllMarked(false); setUnmarked(new Set()); } }, [allMarked, unmarked, marketTotal]);
  const act = async () => {
    const ids = [...marked];
    const count = markedCount;
    const off = tab === "list";
    if (!count) { demo.say(off ? "Tick the agents to take off your DNC List first." : "Tick the agents we should never email first."); return; }
    // No limit (24 Nov, Sankalp: "By select all it should select all agents") — asked first, naming how many. Only
    // agents ticked one by one are sent by name, up to the save's limit (as Who we email); "Select all" sends the filters.
    if (!allMarked && ids.length > MAX_TICKED) { demo.say(`Tick up to ${fmt(MAX_TICKED)} at a time — or filter and use "Select all" for more.`, true); return; }
    if (allMarked && unmarked.size > MAX_EXCEPT) { demo.say(`Untick up to ${fmt(MAX_EXCEPT)} after "Select all" — or narrow the search instead.`, true); return; }
    const who = count === 1 ? "this agent" : `${fmt(count)} agents`;
    // Asked first on a client's own portal: adding is for good, in every campaign; taking off undoes no stop already made.
    if (!demo.demo && !window.confirm(off
      ? `Take ${who} off your DNC List? This takes them off the list only — anyone we've already stopped emailing stays stopped.`
      : `Add ${who} to your DNC List? We'll stop emailing them in every campaign. This can't be undone.${allMarked ? " Anyone already on your DNC List stays as is." : ""}`)) return;
    const sp = new URLSearchParams();
    if (qMarket) sp.set("q", qMarket);
    pickParams(sp, f);
    if (off) sp.set("onlist", "dnc");
    const except = unmarked.size ? { except: [...unmarked] } : {};
    setBusy(true);
    const ok = await save(off
      ? (allMarked ? { type: "market.moveAll", list: "market", query: sp.toString(), to: "Not on a list", dncOnly: true, ...except } : { type: "market.move", ids, to: "Not on a list", dncOnly: true })
      : (allMarked ? { type: "market.moveAll", list: "market", query: sp.toString(), to: "DNC List", ...except } : { type: "market.move", ids, to: "DNC List" }));
    setBusy(false);
    if (ok) {
      const shown = allMarked ? marketRows.filter(tickable).map((r) => r.id).filter((id) => !unmarked.has(id)) : ids;
      setMoved(new Map(shown.map((id) => [id, off ? "Not on a list" : "DNC List"])));
      clearMarked();
      setVersion((v) => v + 1);
    }
  };

  // ---- Every entry: the list itself, to search, filter by brokerage, select and remove. ----
  // Only ticked entries the search shows (22 Oct audit: hidden ticks were deleted too).
  const pickedIn = (rows: DncEntry[]) => rows.filter((d) => picked.has(d.id)).map((d) => d.id);
  const removePicked = async (ids: string[]) => {
    if (ids.length && window.confirm(`Remove ${fmt(ids.length)} ${ids.length === 1 ? "entry" : "entries"} from the DNC List?`)) await save({ type: "dnc.delete", ids, bulk: true });
  };
  const list = dnc.filter((d) => has(q, d.name, d.email, d.brokerage, d.domain) && (!brk || d.brokerage === brk));
  const names = companies.map((c) => c.name);
  const blocked = names.length === 0 ? "" : names.length === 1 ? ` (${names[0]})` : names.length === 2 ? ` (${names[0]} and ${names[1]})` : ` (${names[0]}, ${names[1]} and ${fmt(names.length - 2)} more)`;
  const listPage = list.slice((page - 1) * PER, page * PER);
  const listPageIds = listPage.map((d) => d.id);
  const listPageAll = listPageIds.length > 0 && listPageIds.every((id) => picked.has(id));
  const placeholder = tab === "list" ? "Search your DNC List" : tab === "market" ? `Search all ${fmt(marketTotal)} agents in your market` : "Search every entry";

  return (
    <>
      <Head
        step={3}
        title="Your DNC List"
        text={"Sister offices, referral partners, former agents — anyone we should never email. Search and filter your list as you do Markets, add agents from your market, add one with their email, or import a CSV."}
        actions={<>
          <button className={k("btn")} type="button" {...opens("agent")}><Icon name="plus" size={15} />Add agent</button>
          <button className={k("btn")} type="button" {...opens("import")}><Icon name="upload" size={15} />Import CSV</button>
        </>}
      />
      {dialogs}
      <div className={k("card")}>
        <Tabs
          tabs={[
            { id: "list", label: "Your DNC List", count: tab === "list" ? market.total : null },
            { id: "market", label: "Add from your market", count: tab === "market" ? market.total : null },
            { id: "entries", label: "Every entry", count: dnc.length },
          ]}
          on={tab}
          onTab={(t) => { setTab(t); setQ(""); }}
        />
        <div className={k("tbar")} style={{ flexWrap: "wrap" }}>
          <label className={k("srch")} style={{ width: searchWidth(placeholder) }}>
            <Icon name="search" size={15} />
            <input id="crx-setup-dnc-search" type="search" placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <Divider />
          {onMarket ? (
            <MarketFilters clientId={clientId} list="market" value={f} onChange={setF} />
          ) : (
            // An entry records a brokerage but no office or city: "Your DNC List" filters by everything Market does.
            <Chip id="dnc-brokerage" label="Brokerage" value={brk} show={(v) => v} choices={brokerages} open={dncMenu === "dnc-brokerage"} onOpen={setDncMenu} onPick={(v) => { setBrk(v); setDncMenu(null); }} />
          )}
          <button className={k("clr")} type="button" onClick={() => { setQ(""); setBrk(null); setF(NO_PICKS); }}>Clear all</button>
        </div>

        {onMarket ? (
          <>
            <div className={k("sbulk idle")}>
              <span className={k("bt")}><b className={k("num")}>{market.total === null ? "…" : fmt(marketTotal)}</b>{" "}{tab === "list" ? "agents on your DNC List match" : "agents match"} ·{" "}<span className={k("sub")}>{allMarked ? (unmarked.size ? `${fmt(markedCount)} of ${fmt(marketTotal)} selected` : `all ${fmt(marketTotal)} selected`) : marked.size ? `${fmt(marked.size)} selected` : tab === "list" ? `${fmt(dnc.length)} entries in all` : `${fmt(people.length)} on your DNC List`}</span>
                {live && marketTotal > 0 && !allMarked ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={markAll}>Select all {fmt(marketTotal)} that match</button></> : null}
                {live && (allMarked || marked.size > 0) ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={clearMarked}>Clear selection</button></> : null}
              </span>
              {live ? (
                <button className={k("btn sm")} type="button" disabled={busy || markedCount === 0} onClick={() => void act()}>
                  {busy ? (tab === "list" ? "Removing…" : "Adding…") : tab === "list" ? (markedCount ? `Remove ${fmt(markedCount)} from DNC List` : "Remove from DNC List") : markedCount ? `Add ${fmt(markedCount)} to DNC List` : "Add to DNC List"}
                </button>
              ) : (
                <button className={k("btn sm")} type="button" {...RO}>{tab === "list" ? "Remove from DNC List" : "Add to DNC List"}</button>
              )}
            </div>
            <table className={k("tb")}>
              <thead>
                <tr>
                  <th style={{ width: 20 }}><input type="checkbox" aria-label="Select all on this page" checked={pageAll} {...(live ? { onChange: markPage } : { readOnly: true, ...RO })} /></th>
                  <th>Agent</th>
                  <th>Office</th>
                  <th>City</th>
                  <th className={k("r")}>Licensed</th>
                  <th>List</th>
                </tr>
              </thead>
              <tbody>
                {marketRows.length === 0 && !market.loading ? (
                  <NoRows cols={6} why={market.unavailable ?? (tab === "list" ? (dnc.length ? "No agents on your DNC List match." : "Your DNC List is empty — add agents from your market, add one with their email, or import a CSV.") : "No agents match.")} />
                ) : null}
                {marketRows.map((r) => (
                  <tr key={r.id} className={isMarked(r) ? k("sel") : undefined}>
                    <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={isMarked(r)} {...(live && tickable(r) ? { onChange: () => mark(r) } : live ? { readOnly: true, ...off(tab === "list" ? `${r.name} is off your DNC List now.` : `${r.name} is on your DNC List already.`) } : { readOnly: true, ...RO })} /></td>
                    <td className={k("nm")}>{r.name}</td>
                    <td>{r.office ?? "–"}</td>
                    <td>{r.city ?? "–"}</td>
                    <td className={k("r")}>{r.years !== null ? `${r.years} yrs` : "–"}</td>
                    <td><ListTag list={r.list} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={marketTotal} onPage={setPage} />
            {tab === "list" ? (
              <p style={{ margin: "8px 14px 12px", fontSize: 12, color: "#6b7280" }}>
                Agents of your market on your list. Companies{companies.length ? ` (${fmt(companies.length)})` : ""} and anyone outside your market are under &ldquo;Every entry&rdquo; — so is an agent who stays here after Remove (blocked through their company, or added by an email of theirs).
              </p>
            ) : null}
          </>
        ) : dnc.length === 0 ? (
          <div className={k("emp")} style={{ borderTop: "1px solid #ebedf0" }}>
            <span className={k("ei")}><Icon name="ban" size={22} /></span>
            <h2>Your DNC List is empty</h2>
            <p>Find agents on &ldquo;Add from your market&rdquo; and add them, add one with their email, or import a&nbsp;CSV.</p>
          </div>
        ) : (
          <>
            <div className={k("sbulk idle")}>
              <span className={k("bt")}><b className={k("num")}>{fmt(people.length)}</b>{" "}agents ·{" "}<b className={k("num")}>{fmt(companies.length)}</b>{" "}companies blocked{blocked}{live && pickedIn(list).length ? <> · <span className={k("sub")}>{fmt(pickedIn(list).length)} selected</span></> : null}
                {live && list.length > 0 && pickedIn(list).length < list.length ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={() => setPicked((cur) => withIds(cur, list.map((d) => d.id), true))}>Select all {fmt(list.length)}</button></> : null}
                {live && pickedIn(list).length > 0 ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={() => setPicked(new Set())}>Clear selection</button></> : null}
              </span>
              <button className={k("btn sm")} type="button" {...(live ? { onClick: () => void removePicked(pickedIn(list)), disabled: pickedIn(list).length === 0 } : RO)}>Remove selected</button>
            </div>
            <table className={k("tb")}>
              <thead>
                <tr>
                  <th style={{ width: 20 }}><input type="checkbox" aria-label="Select all on this page" {...(live ? { checked: listPageAll, onChange: () => setPicked((cur) => withIds(cur, listPageIds, !listPageAll)) } : RO)} /></th>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Brokerage</th>
                  <th>Email</th>
                </tr>
              </thead>
              <tbody>
                {listPage.length === 0 ? <NoRows cols={5} why="No entries on your DNC List match." /> : null}
                {listPage.map((d) => (
                  <tr key={d.id} className={live && picked.has(d.id) ? k("sel") : undefined}>
                    <td><input type="checkbox" aria-label={`Select ${d.name}`} {...(live ? { checked: picked.has(d.id), onChange: () => setPicked((cur) => withIds(cur, [d.id], !cur.has(d.id))) } : RO)} /></td>
                    <td className={k("nm")}>{d.name}</td>
                    <td>{d.kind === "company" ? "Company" : "Agent"}</td>
                    <td>{(d.kind === "agent" ? d.brokerage : null) ?? "–"}</td>
                    <td>{d.kind === "company" ? (d.domain ? `@${d.domain}` : "–") : d.email ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={list.length} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}

/*
 * Who we email: the client's market to look through with Market's filters, and their prospects — the agents in their
 * campaigns, and any they added. Since 2 Nov (Eddy: "Add their selected prospects as leads") the client picks here:
 * ticked agents, or every one matching the filters, go onto their Prospects — the Market move, with no limit (Sankalp,
 * 24 Nov: "By select all it should select all agents") — and from there into their campaign
 * (clients/prospect-sync; a new client's first campaign is made when it finishes setup). Anyone on My Agents, the DNC
 * List or the pipeline is left out, as always. Picking needs a viewer who may change the portal (`live`).
 */
/** Agents ticked one by one in one add (the save's limit on named agents, demo-market.ts MAX_MOVE). */
const MAX_TICKED = 1_000;

function TargetStep({ clientId }: { clientId: string }) {
  const { live, save, say } = useDemo();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [allPicked, setAllPicked] = useState(false);
  // Unticked after "Select all": left out, everyone else that matches stays selected (3 Dec, as Market).
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const selectAll = () => { setAllPicked(true); setLeft(new Set()); };
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState<"market" | "prospects">("market");
  const [search, setSearch] = useState("");
  const q = useDebounced(search);
  // Market's own filters (28 Oct), on whichever tab is open.
  const [f, setF] = useState<Picks>(NO_PICKS);
  const [page, setPage] = useState(1);
  const all = useMarket(clientId, "market", 1, "", NO_PICKS, true, version);
  // Every prospect, for the tab's count — a search or filter never empties it.
  const prospectsAll = useMarket(clientId, "prospects", 1, "", NO_PICKS, true, version);
  const prospects = useMarket(clientId, "prospects", page, q, f, tab === "prospects", version);
  const filtered = useMarket(clientId, "market", page, q, f, tab === "market", version);
  useEffect(() => setPage(1), [tab, q, f]);
  // "All that match" meant the agents matching the search then; ticked ones stay ticked through a new search (as Market).
  useEffect(() => { setAllPicked(false); setLeft(new Set()); }, [q, f]);
  const rowIds = filtered.rows.map((r) => String(r.id));
  const isPicked = (id: string) => (allPicked ? !left.has(id) : picked.has(id));
  const pageAll = rowIds.length > 0 && rowIds.every(isPicked);
  const pickRows = (ids: string[], on: boolean) => {
    if (allPicked) { setLeft((cur) => withIds(cur, ids, !on)); return; }
    setPicked((cur) => withIds(cur, ids, on));
  };
  const selected = allPicked ? Math.max(0, (filtered.total ?? 0) - left.size) : picked.size;
  useEffect(() => { if (allPicked && (filtered.total ?? 0) > 0 && left.size >= (filtered.total ?? 0)) { setAllPicked(false); setLeft(new Set()); } }, [allPicked, left, filtered.total]);
  const addToProspects = async () => {
    if (!live || adding || !selected) return;
    // No limit on how many (Sankalp, 24 Nov: "By select all it should select all agents") — asked first, naming how many.
    // Ticked one by one: a thousand at a time (more go as "Select all", which sends the filters, not the names).
    if (!allPicked && picked.size > MAX_TICKED) { say(`Tick up to ${MAX_TICKED.toLocaleString("en-US")} at a time — or filter and use "Select all" for more.`, true); return; }
    if (allPicked && left.size > MAX_EXCEPT) { say(`Untick up to ${MAX_EXCEPT.toLocaleString("en-US")} after "Select all" — or narrow the search instead.`, true); return; }
    const who = selected === 1 ? "this agent" : `${selected.toLocaleString("en-US")} agents`;
    if (!window.confirm(`Add ${who} to your Prospects — the agents we email? Anyone on My Agents, your DNC List or your pipeline is left out.`)) return;
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    pickParams(sp, f);
    setAdding(true);
    const ok = await save(allPicked
      ? { type: "market.moveAll", list: "market", query: sp.toString(), to: "Prospects", setup: true, ...(left.size ? { except: [...left] } : {}) }
      : { type: "market.move", ids: [...picked], to: "Prospects", setup: true });
    setAdding(false);
    if (ok) {
      setPicked(new Set());
      setAllPicked(false);
      setLeft(new Set());
      setVersion((n) => n + 1);
    }
  };
  const any = anyPicks(f) || !!q;
  const shown = tab === "market" ? filtered : prospects;
  const marketTotal = all.total ?? 0;
  // The filtered count is in, for these filters (not the last ones).
  const counted = !filtered.loading && filtered.total !== null;
  // No campaign yet (or none we can read): nothing to list, and nothing for the client to do about it.
  const noProspects = !prospectsAll.loading && (prospectsAll.total ?? 0) === 0;
  return (
    <>
      <Head step={4} title="Who we email" text={live
        ? "Every active agent in your market — filter it, tick the agents you want us to email, and add them to your Prospects. My Agents and your DNC List are always left out."
        : "Every active agent in your market — filter to look through it. Your prospects are the agents in your campaigns, and any you add from Market. My Agents and your DNC List are always left out."} />
      <div className={k("card")}>
        <Tabs tabs={[{ id: "market", label: "All agents in your market", count: all.total }, { id: "prospects", label: "Prospects", count: prospectsAll.total }]} on={tab} onTab={setTab} />
        {tab === "prospects" && noProspects ? (
          <div className={k("emp")} style={{ borderTop: "1px solid #ebedf0" }}>
            <span className={k("ei")}><Icon name="target" size={22} /></span>
            <h2>No prospects yet</h2>
            {live
              ? <p>Pick agents on &ldquo;All agents in your market&rdquo; and add them — they&apos;re who we&nbsp;email.</p>
              : <p>We&apos;re building your first campaign. The agents we email will show here once it&apos;s&nbsp;ready.</p>}
          </div>
        ) : (
          <>
            <div className={k("tbar")} style={{ flexWrap: "wrap" }}>
              <label className={k("srch")} style={{ width: 280 }}>
                <Icon name="search" size={15} />
                <input id="crx-setup-target-search" type="search" placeholder={tab === "market" ? "Search agents in your market" : "Search your prospects"} aria-label={tab === "market" ? "Search agents in your market" : "Search your prospects"} value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <Divider />
              <MarketFilters clientId={clientId} list={tab} value={f} onChange={setF} />
              <button className={k("clr")} type="button" onClick={() => { setF(NO_PICKS); setSearch(""); }}>Clear all</button>
            </div>
            <div className={k("sbulk idle")}>
              {tab === "prospects" ? (
                <span className={k("bt")}><b className={k("num")}>{fmt(prospectsAll.total ?? 0)}</b>{" "}prospects{any && prospects.total !== null && !prospects.loading ? <> ·{" "}<span className={k("sub")}>{fmt(prospects.total)} match</span></> : null}</span>
              ) : !any ? (
                <span className={k("bt")}><b className={k("num")}>{all.total === null ? "…" : fmt(marketTotal)}</b>{" "}active agents in your market ·{" "}<span className={k("sub")}>filter to look through it</span></span>
              ) : counted ? (
                <span className={k("bt")}><b className={k("num")}>{fmt(filtered.total ?? 0)}</b>{" "}agents match these filters ·{" "}<span className={k("sub")}>of {all.total === null ? "…" : fmt(marketTotal)} active in your market</span>
                  {live && (filtered.total ?? 0) > 0 && !allPicked ? <>{" "}·{" "}<button type="button" className="cpv-link" onClick={selectAll}>Select all {fmt(filtered.total ?? 0)}</button></> : null}
                </span>
              ) : (
                // Never "0 agents match" while the count is on its way (28 Oct: a slow first answer showed 0).
                <span className={k("bt")} role="status">{filtered.unavailable ?? "Counting the agents that match…"}</span>
              )}
            </div>
            {tab === "market" && live && selected > 0 ? (
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "8px 14px", background: "#f5f7fc", borderTop: "1px solid #e4e9f5", borderBottom: "1px solid #e4e9f5" }} data-testid="setup-picks">
                <span style={{ fontWeight: 600 }}>{allPicked ? (left.size ? `${fmt(selected)} of ${fmt(filtered.total ?? 0)} selected` : `All ${fmt(selected)} selected`) : `${fmt(selected)} selected`}</span>
                {!allPicked && pageAll && (filtered.total ?? 0) > rowIds.length ? <button type="button" className="cpv-link" onClick={selectAll}>Select all {fmt(filtered.total ?? 0)} that match</button> : null}
                <span style={{ width: 1, height: 18, background: "#d9e1f2", margin: "0 4px" }} />
                <button className={k("btn sm pri")} type="button" disabled={adding} onClick={() => void addToProspects()}><Icon name="plus" size={13} />{adding ? "Adding…" : "Add to Prospects"}</button>
                {!allPicked && picked.size > MAX_TICKED ?<span style={{ fontSize: 12, color: "#b42318" }}>Tick up to {fmt(MAX_TICKED)} at a time — or use Select all.</span> : null}
                <span style={{ flexGrow: 1 }} />
                <button type="button" className={k("dd")} style={{ height: 30, fontSize: 12, color: "#555a64" }} onClick={() => { setPicked(new Set()); setAllPicked(false); setLeft(new Set()); }}><Icon name="x" size={13} />Clear selection</button>
              </div>
            ) : null}
            <table className={k("tb")}>
              <thead>
                <tr>
                  {tab === "market" && live ? <th scope="col" style={{ width: 16 }}><input type="checkbox" className={k("ck")} aria-label="Select all on this page" checked={pageAll} onChange={() => pickRows(rowIds, !pageAll)} /></th> : null}
                  <th>Agent</th>
                  <th>Brokerage</th>
                  <th>City</th>
                  <th className={k("r")}>Sales volume</th>
                  <th className={k("r")}>Units</th>
                  <th className={k("r")}>Licensed</th>
                  <th>List</th>
                </tr>
              </thead>
              <tbody>
                {shown.rows.length === 0 && !shown.loading ? <tr><td colSpan={tab === "market" && live ? 8 : 7} className="cpv-muted" style={{ padding: "18px 20px" }}>{shown.unavailable ?? "No agents match."}</td></tr> : null}
                {shown.rows.map((r) => (
                  <tr key={r.id}>
                    {tab === "market" && live ? <td style={{ width: 16 }}><input type="checkbox" className={k("ck")} aria-label={`Select ${r.name}`} checked={isPicked(String(r.id))} onChange={() => pickRows([String(r.id)], !isPicked(String(r.id)))} /></td> : null}
                    <td className={k("nm")}>{r.name}</td>
                    <td>{r.brokerage ?? "–"}</td>
                    <td>{r.officeCity ?? "–"}</td>
                    <td className={k("r")}>{r.salesVolume !== null ? abbrevUsd(r.salesVolume) : "–"}</td>
                    <td className={k("r")}>{r.units ?? "–"}</td>
                    <td className={k("r")}>{r.years !== null && r.years !== undefined ? `${r.years} yrs` : "–"}</td>
                    <td><ListTag list={r.list} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={shown.total ?? 0} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}

const OFFERS = SETUP_OFFERS;

/* The client's offer is not on record anywhere yet, so the step opens empty (Setup-5-Offer-Empty); ticking and typing work, nothing is kept. */
type OfferDraft = { offers: string[]; whyJoin: string; neverSay: string };

/* Controlled by the wizard, so "Finish setup" can save it (the Demo Portal, 22 Oct); opens with what was saved, else empty (Setup-5-Offer-Empty). */
function OfferStep({ value, onChange }: { value: OfferDraft; onChange: (v: OfferDraft) => void }) {
  const on = new Set(value.offers);
  return (
    <>
      <Head step={5} title="Tell us your offer" text={"We write your emails from this. You'll see them and approve them before anything goes\u00a0out."} />
      <div className={k("card cpad")} style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <fieldset>
          <legend>What do you give agents who join?{" "}<small>Pick everything that applies.</small></legend>
          <div className={k("ckg")}>
            {OFFERS.map((o) => (
              <label key={o} className={k(on.has(o) ? "ckl on" : "ckl")}>
                <input type="checkbox" checked={on.has(o)} onChange={() => onChange({ ...value, offers: on.has(o) ? value.offers.filter((x) => x !== o) : OFFERS.filter((x) => x === o || on.has(x)) })} />
                {o}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={k("slb")}>
          In a sentence or two, why do agents join you?
          <textarea className={k("ta")} rows={3} maxLength={1000} placeholder="e.g. Steady leads from day one and a TC who handles every file" value={value.whyJoin} onChange={(e) => onChange({ ...value, whyJoin: e.target.value })} />
        </label>
        <label className={k("slb")}>
          <span>Anything we should never say?{" "}<small>Optional. Competitors you don&apos;t want named, claims to avoid.</small></span>
          <textarea className={k("ta")} rows={2} maxLength={1000} placeholder="e.g. Don't mention splits in the first email" value={value.neverSay} onChange={(e) => onChange({ ...value, neverSay: e.target.value })} />
        </label>
      </div>
    </>
  );
}

function DoneStep({ client, onExit }: { client: SetupClient; onExit: () => void }) {
  const first = firstName(client.contactName ?? client.name);
  return (
    <div className={k("card")} style={{ padding: "36px 40px", maxWidth: 560, display: "flex", flexDirection: "column", gap: 20 }}>
      <span style={{ width: 44, height: 44, borderRadius: 99, background: "#e9f6ee", color: "#1a7f38", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Icon name="check" size={22} stroke={2.4} />
      </span>
      <h1 style={{ margin: "0", fontSize: 22, fontWeight: 600, letterSpacing: "-0.01em" }}>You&apos;re all set{first ? `, ${first}` : ""}.</h1>
      <div style={{ borderTop: "1px solid #f1f2f4", paddingTop: 16 }}>
        <p className={k("cttl")} style={{ marginBottom: 12 }}>What happens next</p>
        <ol className={k("snx")}>
          <li><span className={k("n")}>1</span><span>We write your emails and send them to you for&nbsp;approval.</span></li>
          <li><span className={k("n")}>2</span><span>Once you approve, your campaign goes&nbsp;live.</span></li>
          <li><span className={k("n")}>3</span><span>Agents who reply interested land in your&nbsp;pipeline.</span></li>
        </ol>
      </div>
      <div>
        <a className={k("btn pri")} href="#" onClick={(e) => { e.preventDefault(); onExit(); }}>Go to your pipeline</a>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ the frame ---

export function SetupWizard({
  client,
  team,
  agents,
  dnc,
  offer,
  step,
  onStep,
  onExit,
}: {
  client: SetupClient;
  team: TeamMember[];
  agents: AgentEntry[];
  dnc: DncEntry[];
  /** The saved offer (the Demo Portal; null — not filled in yet). */
  offer: PortalOffer | null;
  step: number;
  onStep: (n: number) => void;
  onExit: () => void;
}) {
  const [offerDraft, setOfferDraft] = useState<OfferDraft>({ offers: offer?.offers ?? [], whyJoin: offer?.whyJoin ?? "", neverSay: offer?.neverSay ?? "" });
  const offerReady = offerDraft.offers.length > 0 && !!offerDraft.whyJoin.trim();
  const { live, demo, staff, save } = useDemo();
  const [finishing, setFinishing] = useState(false);
  /*
   * "Finish setup" on the Demo Portal saves the offer first (the user, 22 Oct:
   * "yes please save the data"); it moves on only once saved. Everywhere else
   * it moves on, as drawn.
   */
  const finish = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!live) return onStep(6);
    if (finishing) return;
    // Staff on a real portal (29 Oct audit): this saves the CLIENT's offer, and with it their own first-sign-in wizard is done.
    if (staff && !demo && !window.confirm(`Save this as ${client.name}'s offer? It's saved as if they gave it — and they won't be shown the Setup wizard when they first sign in.`)) return;
    setFinishing(true);
    const ok = await save({ type: "offer.save", offers: offerDraft.offers, why_join: offerDraft.whyJoin.trim(), never_say: offerDraft.neverSay.trim() });
    setFinishing(false);
    if (ok) onStep(6);
  };
  const link = (n: number) => (e: React.MouseEvent) => { e.preventDefault(); onStep(n); };
  // The design's -Empty variants: a step with nothing on its list offers "Skip for now", and can't be saved.
  // Who we email (step 4) never holds anyone back: a new client has no prospects until their first campaign (28 Oct).
  const empty = step === 2 ? agents.length === 0 : step === 3 ? dnc.length === 0 : step === 5 ? !offerReady : false;
  const next = step === 5 ? "Finish setup" : "Save and continue";
  return (
    <div className={k("ob")}>
      <header className={k("top")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size logo, as the design draws it */}
        <img src={logo.src} alt="BrokerStaffer" style={{ width: 104, height: 32, objectFit: "contain", objectPosition: "left" }} />
        <span className={k("vr")} />
        <span className={k("lbl")}>Account setup</span>
        <div className={k("hr")} style={{ padding: "0", gap: 10 }}>
          <a className={k("btn")} href="#" onClick={(e) => { e.preventDefault(); onExit(); }}>Save and exit</a>
        </div>
      </header>
      <div className={k("obb")}>
        <nav className={k("steps")} aria-label="Setup steps">
          <span className={k("sh")}>{step >= 6 ? "Setup · all done" : `Setup · ${step - 1} of 5 done`}</span>
          {STEPS.map((label, i) => {
            const n = i + 1;
            return (
              <a key={label} className={k(n < step ? "st done" : n === step ? "st on" : "st")} href="#" aria-current={n === step ? "step" : undefined} onClick={link(n)}>
                <span className={k("n")}>{n < step ? <Icon name="check" size={13} stroke={2.4} /> : n}</span>
                {label}
              </a>
            );
          })}
        </nav>
        <main className={k("obm")}>
          <div className={k("obc")}>
            {step === 1 ? <TeamStep client={client} team={team} />
              : step === 2 ? <AgentsStep clientId={client.id} agents={agents} />
              : step === 3 ? <DncStep clientId={client.id} dnc={dnc} />
              : step === 4 ? <TargetStep clientId={client.id} />
              : step === 5 ? <OfferStep value={offerDraft} onChange={setOfferDraft} />
              : <DoneStep client={client} onExit={onExit} />}
          </div>
          {step === 1 ? (
            <footer className={k("obf")}>
              <div className={k("rt")}><a className={k("btn pri")} href="#" onClick={link(2)}>Save and continue</a></div>
            </footer>
          ) : step <= 5 ? (
            <footer className={k("obf")}>
              <a className={k("btn")} href="#" onClick={link(step - 1)}><Icon name="arrowLeft" size={15} />Back</a>
              <div className={k("rt")}>
                {empty && (step === 2 || step === 3) ? <a className={k("btn")} href="#" style={{ borderColor: "transparent", color: "#555a64" }} onClick={link(step + 1)}>Skip for now</a> : null}
                {empty ? (
                  <button className={k("btn pri")} type="button" disabled style={{ opacity: 0.5, cursor: "default", color: "#fff", borderColor: "#3e6bd1" }}>{next}</button>
                ) : (
                  <a className={k("btn pri")} href="#" onClick={step === 5 ? (e) => void finish(e) : link(step + 1)} aria-busy={finishing}>{step === 5 && finishing ? "Saving…" : next}</a>
                )}
              </div>
            </footer>
          ) : null}
        </main>
      </div>
    </div>
  );
}
