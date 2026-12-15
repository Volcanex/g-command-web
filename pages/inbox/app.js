// Inbox: everything waiting on Gabriel, from the brain's GET /api/inbox (people-filed first,
// then by source). Brain tickets open in place with Done and Drop. View contract: pages/CLAUDE.md.
import { html, useState, useEffect, PageHead, Loaded, Empty, Badge, Button, SkeletonRows, toast, useJson, mount } from "../../core/app/boot.js";
import "./app.css";

const API = (window.BRAIN_API || "/api/brain") + "/api";
const ORDER = ["brain", "gadmin", "fasra", "github"];
const SEVERITY = { blocker: "danger", critical: "danger", major: "warn" };

function age(iso) {
  const t = Date.parse(iso);
  if (!t) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const plain = (t) => String(t || "").replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2").replace(/\*\*|`/g, "");
const external = (url) => /^https?:\/\//.test(url || "");

async function close(item, status, reload) {
  const slug = item.key.slice("brain:".length);
  const r = await fetch(`${API}/tickets/${encodeURIComponent(slug)}`, {
    method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, note: status === "done" ? "Closed from the inbox." : "Dropped from the inbox." }),
  });
  if (!r.ok) { toast({ title: "Not saved", desc: "The brain did not accept the change. Try again in a minute." }); return; }
  toast(status === "done" ? "Marked done" : "Dropped");
  reload();
}

function Row({ item, open, setOpen, reload }) {
  const [busy, setBusy] = useState("");
  const brain = item.source === "brain";
  const who = item.by ? `from ${item.by}` : "";
  const lines = html`<span>${plain(item.title)}</span><span class="sub">${[item.project, who].filter(Boolean).join(", ")}</span>`;
  const main = brain
    ? html`<button class="main" type="button" aria-expanded=${open} onClick=${() => setOpen(open ? "" : item.key)}>${lines}</button>`
    : html`<a class="main" href=${item.url || "/inbox"} target=${external(item.url) ? "_blank" : undefined} rel=${external(item.url) ? "noopener" : undefined}>${lines}</a>`;
  const act = (status) => async () => { setBusy(status); await close(item, status, reload); setBusy(""); };
  return html`<div class=${`list-item ${open ? "is-target" : ""}`} id=${item.key} key=${item.key}>
    ${main}
    <span class="end">
      ${item.severity && html`<${Badge} kind=${SEVERITY[item.severity] || "plain"}>${item.severity[0].toUpperCase() + item.severity.slice(1)}<//>`}
      <span class="when num">${age(item.created)}</span>
    </span>
    ${brain && open && html`<div class="inbox-body">
      <pre>${item.detail || "No details."}</pre>
      <div class="actions">
        <${Button} kind="primary" size="sm" icon="check" busy=${busy === "done"} onClick=${act("done")}>Mark done<//>
        <${Button} kind="secondary" size="sm" icon="x" busy=${busy === "dropped"} onClick=${act("dropped")}>Drop<//>
      </div>
    </div>`}
  </div>`;
}

function Group({ title, items, open, setOpen, reload }) {
  if (!items.length) return null;
  return html`<section class="inbox-group">
    <h2 class="card-title">${title}<span class="num">${items.length}</span></h2>
    <div class="card inbox-list"><div class="list">
      ${items.map((i) => html`<${Row} key=${i.key} item=${i} open=${open === i.key} setOpen=${setOpen} reload=${reload} />`)}
    </div></div>
  </section>`;
}

function Inbox({ data, reload }) {
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).get("item") || "");
  useEffect(() => {
    const el = open && document.getElementById(open);
    if (el) el.scrollIntoView({ block: "center" });
  }, []);
  const sources = data.sources || {};
  const items = data.items || [];
  const people = items.filter((i) => i.from_person);
  const rest = items.filter((i) => !i.from_person);
  const names = [...ORDER.filter((s) => sources[s]), ...Object.keys(sources).filter((s) => !ORDER.includes(s))];
  return html`
    <div class="inbox-counts">
      ${names.map((s) => html`<span key=${s} class="num">${sources[s].label || s} ${sources[s].ok ? sources[s].count : ""}</span>`)}
    </div>
    ${names.filter((s) => !sources[s].ok).map((s) => html`<p key=${s} class="page-sub muted">${sources[s].label || s} did not answer: ${sources[s].error || "no reason given"}. Its items are missing until it does.</p>`)}
    ${!items.length && html`<${Empty} title="Nothing waiting" desc="No open requests, tickets or fixes." />`}
    <${Group} title="From people" items=${people} open=${open} setOpen=${setOpen} reload=${reload} />
    ${names.map((s) => html`<${Group} key=${s} title=${sources[s].label || s} items=${rest.filter((i) => i.source === s)} open=${open} setOpen=${setOpen} reload=${reload} />`)}`;
}

function Page() {
  const state = useJson(`${API}/inbox`);
  return html`
    <${PageHead} title="Inbox" sub="What is waiting on you, people first." />
    <${Loaded} state=${state} skeleton=${html`<${SkeletonRows} rows=${6} />`}>
      ${(data) => html`<${Inbox} data=${data} reload=${state.reload} />`}
    <//>`;
}

mount(Page);
