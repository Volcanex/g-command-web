// Nomad: living costs against the pound and flight deals from the base, on a globe.
// nomad (unit `nomad`) owns the data; pages/nomad/api.py proxies it (pages/nomad/CLAUDE.md).
//   Header   PageHead only; the top bar names the page.
//   Globe    nomad's own globe.js, loaded through the proxy, never copied here.
//   Style    app.css, alias tokens only.
import {
  html, useState, useEffect, useRef, useCallback,
  PageHead, Loaded, Empty, Button, Badge, Field, toast, mount, useJson, loadScript,
} from "../../core/app/boot.js";
import { useMemo } from "preact/hooks";
import "./app.css";

const STATIC = "/api/nomad/static";
const SOURCE = { ryanair: "Ryanair", travelpayouts: "Travelpayouts", google: "Google Flights" };
const plain = (s) => (window.g && window.g.plain ? window.g.plain(String(s ?? "")) : String(s ?? ""));

/* ---- formatting ---- */
const gbp = (v, dp) => {
  if (v == null || !isFinite(v)) return "";
  const d = dp ?? (v < 100 && v % 1 ? 2 : 0);
  return "£" + Number(v).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
};
const pct = (v) => Math.round(v * 100) + "%";
const asDate = (s) => new Date(s + (s.length === 10 ? "T00:00:00" : ""));
const day = (s) => (s ? asDate(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const shortDay = (s) => (s ? asDate(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "");
function ago(s) {
  if (!s) return "";
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return m + " min ago";
  const h = Math.round(m / 60);
  if (h < 48) return h + (h === 1 ? " hour ago" : " hours ago");
  return Math.round(h / 24) + " days ago";
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const deg = (v) => (v == null || !isFinite(v) ? "" : Math.round(v) + "°C");
/* the pound is "strong" there when it buys 5% or more than a year ago */
const STRONG = 0.05;
const strong = (c) => c && c.gbp_change_365d != null && c.gbp_change_365d >= STRONG;
const None = ({ children = "No data" }) => html`<span class="nm-none">${children}</span>`;
function Move({ v }) {
  if (v == null || !isFinite(v)) return html`<${None} />`;
  const cls = v > 0.0005 ? "nm-up" : v < -0.0005 ? "nm-down" : "";
  return html`<span class=${`num ${cls}`}>${(v > 0 ? "+" : "") + (v * 100).toFixed(1) + "%"}</span>`;
}

async function post(path, body) {
  const r = await fetch(path, {
    method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${path} answered ${r.status}`);
  return r.json();
}

/* ---- globe ---- */
let globeLibs = null;
function loadGlobeLibs() {
  return (globeLibs ||= loadScript(`${STATIC}/vendor/d3-array.min.js`)
    .then(() => Promise.all([loadScript(`${STATIC}/vendor/d3-geo.min.js`), loadScript(`${STATIC}/vendor/topojson-client.min.js`)]))
    .then(() => loadScript(`${STATIC}/app/globe.js`)));
}

function tempOf(c, view) {
  if (view.month != null) return c.temp_months ? c.temp_months.max[view.month] : null;
  const g = view.grid;
  if (view.day && g && g.max && g.max[view.day]) {
    const r = Math.max(0, Math.min(g.rows - 1.0001, (c.lat - g.lat0) / g.step)), q = ((((c.lon - g.lon0) / g.step) % g.cols) + g.cols) % g.cols;
    const r0 = Math.floor(r), c0 = Math.floor(q), c1 = (c0 + 1) % g.cols, r1 = Math.min(g.rows - 1, r0 + 1), fr = r - r0, fc = q - c0, v = g.max[view.day];
    const at = (a, b) => v[a * g.cols + b];
    if ([at(r0, c0), at(r0, c1), at(r1, c0), at(r1, c1)].some((x) => x == null)) return null;
    return (at(r0, c0) * (1 - fc) + at(r0, c1) * fc) * (1 - fr) + (at(r1, c0) * (1 - fc) + at(r1, c1) * fc) * fr;
  }
  return c.temp_now ? c.temp_now.max : null;
}

/* the overlay control: Cost / Temperature / Pound, and for temperature which day or month */
function OverlayBar({ view, setView, grid }) {
  const days = (grid && grid.days) || [];
  const when = view.month != null ? "m" + view.month : "d" + (view.day || 0);
  return html`<div class="nm-overlay">
    <div class="g-segmented g-segmented-sm" role="radiogroup" aria-label="Colour cities by">
      ${[["cost", "Cost"], ["temp", "Temperature"], ["pound", "Pound"]].map(([v, l]) => html`<label key=${v}>
        <input type="radio" name="nm-overlay" value=${v} checked=${view.mode === v} onChange=${() => setView({ ...view, mode: v })} />${l}</label>`)}
    </div>
    ${view.mode === "temp" && html`<span class="select-wrap"><select class="input select nm-when" aria-label="Temperature for"
      value=${when} onChange=${(e) => { const v = e.currentTarget.value; setView({ ...view, day: v[0] === "d" ? Number(v.slice(1)) : 0, month: v[0] === "m" ? Number(v.slice(1)) : null }); }}>
      <optgroup label="Forecast high">
        ${(days.length ? days : [null]).map((d, i) => html`<option key=${"d" + i} value=${"d" + i}>${i === 0 ? "Today" : shortDay(d)}</option>`)}
      </optgroup>
      <optgroup label="Typical high">
        ${MONTHS.map((m, i) => html`<option key=${"m" + i} value=${"m" + i}>${m}</option>`)}
      </optgroup>
    </select></span>`}
  </div>`;
}

function Globe({ data, selected, focusOn, onPick, view }) {
  const canvas = useRef(null);
  const globe = useRef(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [tip, setTip] = useState(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const firstData = useRef(true);

  useEffect(() => {
    let live = true;
    loadGlobeLibs().then(() => {
      if (!live || !canvas.current) return;
      globe.current = window.NomadGlobe(canvas.current, {
        onPick: (h) => pick.current(h),
        onHover: (h, x, y) => setTip(h ? { h, x, y } : null),
      });
      const geo = (f, set) => fetch(`${STATIC}/vendor/${f}`, { credentials: "same-origin" }).then((r) => r.json()).then(set).catch(() => {});
      geo("land-50m.json", globe.current.setLand);
      geo("countries-110m.json", globe.current.setBorders);
      setReady(true);
    }, () => live && setFailed(true));
    return () => { live = false; if (globe.current) globe.current.stopIdle(); };
  }, []);

  useEffect(() => {
    if (!ready) return;
    globe.current.setData({ base: data.base, cities: data.cities, deals: data.deals }, { animateArcs: firstData.current || data.animateArcs });
    firstData.current = false;
  }, [ready, data]);
  useEffect(() => { if (ready) globe.current.select(selected); }, [ready, selected]);
  useEffect(() => {
    if (ready && globe.current.setOverlay) globe.current.setOverlay({ mode: view.mode, grid: view.grid, day: view.day || 0, month: view.month });
  }, [ready, view.mode, view.grid, view.day, view.month]);
  useEffect(() => { if (ready && focusOn) globe.current.focus(focusOn.lon, focusOn.lat); }, [ready, focusOn]);

  let label = "";
  if (tip) {
    const it = tip.h.item;
    const t = tempOf(it, view);
    const pound = it.gbp_change_365d == null ? "no rate history" : `pound ${(it.gbp_change_365d > 0 ? "+" : "") + (it.gbp_change_365d * 100).toFixed(1)}% on a year`;
    label = tip.h.kind === "city"
      ? `${plain(it.name)}, ${view.mode === "temp" ? (t == null ? "no temperature" : "high " + deg(t)) : view.mode === "pound" ? pound : it.cost_vs_uk == null ? "no cost data" : pct(it.cost_vs_uk) + " of UK"}`
      : `${plain(it.dest_city)}, ${gbp(it.price_gbp)}`;
  }
  return html`<div class="nm-stage">
    <canvas ref=${canvas} class="nm-globe" role="img" aria-label="Globe of nomad cities and flight deals"></canvas>
    ${failed && html`<div class="nm-stage-note"><${Empty} title="The globe did not load" desc="nomad did not send its globe script. The lists still work." /></div>`}
    ${view.mode === "temp" ? html`<div class="nm-legend" aria-hidden="true"><span>-10°C</span><i class="nm-ramp nm-ramp-temp"></i><span>34°C</span></div>`
      : view.mode === "pound" ? html`<div class="nm-legend" aria-hidden="true"><span>Pound weaker</span><i class="nm-ramp nm-ramp-pound"></i><span>Stronger than a year ago</span></div>`
      : html`<div class="nm-legend" aria-hidden="true"><span>Cheaper than UK</span><i class="nm-ramp"></i><span>Dearer</span></div>`}
    ${tip && html`<div class="nm-tip" style=${`left:${tip.x + 12}px;top:${tip.y + 12}px`}>${label}</div>`}
  </div>`;
}

/* ---- tabs (kit .tabs markup, state here) ---- */
function Tabs({ tabs, value, onChange }) {
  const strip = useRef(null);
  const [ind, setInd] = useState("");
  useEffect(() => {
    const el = strip.current && strip.current.querySelector('.tab[aria-selected="true"]');
    if (el) setInd(`width:${el.offsetWidth}px;translate:${el.offsetLeft}px 0`);
  }, [value]);
  const key = (e) => {
    const i = tabs.findIndex((t) => t.id === value);
    const n = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!n) return;
    const next = tabs[(i + n + tabs.length) % tabs.length].id;
    onChange(next);
    requestAnimationFrame(() => strip.current.querySelector(`#nm-t-${next}`)?.focus());
  };
  return html`<div class="tabs" role="tablist" aria-label="Views" ref=${strip} onKeyDown=${key}>
    ${tabs.map((t) => html`<button key=${t.id} id=${`nm-t-${t.id}`} class="tab" role="tab" type="button"
      aria-selected=${t.id === value ? "true" : "false"} aria-controls=${`nm-p-${t.id}`} tabIndex=${t.id === value ? 0 : -1}
      onClick=${() => onChange(t.id)}>${t.label}</button>`)}
    <span class="tab-indicator" style=${ind}></span>
  </div>`;
}

/* ---- deal rows ---- */
function DealRows({ deals, missed, label, onOpen, cityOf = () => null }) {
  return html`<table class="table nm-rows" aria-label=${label}><tbody>
    ${deals.map((d) => html`<tr key=${d.id} onClick=${(e) => !e.target.closest("a") && onOpen(d)}>
      <td><div class="nm-row-main">
        <span class="nm-row-title">${plain(d.dest_city)}, ${plain(d.country_name || d.country)}</span>
        <span class="nm-row-meta">
          <span class="num">${d.return ? `${shortDay(d.depart)} to ${shortDay(d.return)}` : shortDay(d.depart)}</span>
          <span>${plain(d.origin)} to ${plain(d.dest)}</span>
          <span>${plain(d.airline || "")}${d.stops ? `, ${d.stops} stop${d.stops > 1 ? "s" : ""}` : ""}</span>
          ${missed && html`<span>Went ${ago(d.gone_at)}</span>`}
          ${strong(cityOf(d)) && html`<span class="nm-up">Pound +${Math.round(cityOf(d).gbp_change_365d * 100)}% on a year</span>`}
        </span>
        <span class="nm-row-meta"><${Badge} kind="plain">${SOURCE[d.source] || plain(d.source)}<//></span>
      </div></td>
      <td class="r"><div class="nm-row-side">
        <span class="nm-price num">${gbp(d.price_gbp)}</span>
        ${d.pct_below != null && d.usual_gbp != null && html`<span class="nm-below num">${pct(d.pct_below)} below usual ${gbp(d.usual_gbp, 0)}</span>`}
        ${!missed && d.link && html`<a class="btn btn-secondary btn-sm" href=${d.link} target="_blank" rel="noopener">Book</a>`}
      </div></td>
    </tr>`)}
  </tbody></table>`;
}

/* ---- living costs ---- */
const COLS = [
  { id: "name", label: "City", num: false, get: (c) => plain(c.name) },
  { id: "cost", label: "Cost vs UK", num: true, get: (c) => c.cost_vs_uk ?? 99 },
  { id: "monthly", label: "Monthly", num: true, get: (c, m) => m(c) ?? 1e9 },
  { id: "d30", label: "£ 30 days", num: true, get: (c) => c.gbp_change_30d ?? -99 },
  { id: "d365", label: "£ 1 year", num: true, get: (c) => c.gbp_change_365d ?? -99 },
  { id: "fare", label: "Cheapest fare", num: true, get: (c) => (c.best_fare ? c.best_fare.price_gbp : 1e9) },
];

function Costs({ cities, budget, setBudget, monthly, onOpen }) {
  const [sort, setSort] = useState({ id: "cost", dir: 1 });
  const rows = useMemo(() => {
    const col = COLS.find((c) => c.id === sort.id);
    return cities.slice().sort((a, b) => {
      const x = col.get(a, monthly), y = col.get(b, monthly);
      return (col.num ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [cities, sort, monthly]);
  const by = (id) => setSort((s) => ({ id, dir: s.id === id ? -s.dir : 1 }));
  return html`
    <div class="nm-budget">
      <${Field} label="Your UK monthly budget, £" id="nm-budget">
        <input class="input num" id="nm-budget" type="number" min="100" step="50" inputmode="numeric"
          value=${budget} onInput=${(e) => setBudget(e.currentTarget.value)} />
      <//>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table g-sortable nm-costs" data-sort-init="1" aria-label="Living costs">
      <thead><tr>${COLS.map((c) => html`<th key=${c.id} class=${c.num ? "r" : ""} data-sort tabIndex="0"
        aria-sort=${sort.id === c.id ? (sort.dir > 0 ? "ascending" : "descending") : "none"}
        onClick=${() => by(c.id)} onKeyDown=${(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), by(c.id))}>${c.label}</th>`)}</tr></thead>
      <tbody>${rows.map((c) => {
        const m = monthly(c);
        const f = c.best_fare;
        return html`<tr key=${c.id} onClick=${() => onOpen(c)}>
          <td>${plain(c.name)}<span class="nm-k">, ${plain(c.country)}</span></td>
          <td class="r num">${c.cost_vs_uk == null ? html`<${None} />` : pct(c.cost_vs_uk) + " of UK"}</td>
          <td class="r num">${m == null ? html`<${None} />` : gbp(m, 0)}</td>
          <td class="r"><${Move} v=${c.gbp_change_30d} /></td>
          <td class="r"><${Move} v=${c.gbp_change_365d} /></td>
          <td class="r num">${f ? gbp(f.price_gbp) : html`<${None}>None<//>`}</td>
        </tr>`;
      })}</tbody>
    </table></div>` : html`<${Empty} title="No cities yet" desc="Living costs show here once price levels are fetched." />`}`;
}

/* ---- detail ---- */
const Stat = ({ k, children }) => html`<div class="card nm-stat"><span class="nm-k">${k}</span><span class="nm-v num">${children}</span></div>`;

function CityStats({ c, monthly }) {
  const m = monthly(c);
  return html`<div class="nm-stats">
    <${Stat} k="Cost vs UK">${c.cost_vs_uk == null ? "No data" : pct(c.cost_vs_uk) + " of UK"}<//>
    <${Stat} k="Monthly for your budget">${m == null ? "No data" : gbp(m, 0)}<//>
    <${Stat} k=${`Rate, ${plain(c.ccy)} per £`}>${c.per_gbp == null ? "No data" : Number(c.per_gbp).toLocaleString("en-GB", { maximumFractionDigits: c.per_gbp < 10 ? 3 : 1 })}<//>
    <${Stat} k="Pound over 30 days"><${Move} v=${c.gbp_change_30d} /><//>
    <${Stat} k="Pound over 1 year"><${Move} v=${c.gbp_change_365d} /><//>
    <${Stat} k="High today">${c.temp_now ? `${deg(c.temp_now.max)}, low ${deg(c.temp_now.min)}` : "No data"}<//>
  </div>
  ${c.temp_months && html`<div class="nm-months" aria-label="Typical daily high by month">
    ${MONTHS.map((m, i) => html`<div key=${m} class=${"nm-month" + (i === new Date().getMonth() ? " is-now" : "")}>
      <span class="nm-k">${m.slice(0, 3)}</span><span class="num">${deg(c.temp_months.max[i])}</span></div>`)}
  </div>`}`;
}

function Detail({ cur, data, monthly, onOpenDeal, onBack }) {
  if (cur.kind === "city") {
    const c = cur.item;
    const fares = data.deals.filter((d) => d.dest === c.iata || d.dest_city === c.name).sort((a, b) => a.price_gbp - b.price_gbp);
    const best = c.best_fare;
    return html`<section class="nm-detail">
      <div class="nm-detail-head"><${Button} kind="tertiary" size="sm" onClick=${onBack}><i class="ph ph-arrow-left nm-ic" aria-hidden="true"></i>Back to list<//></div>
      <h2 class="nm-d-title">${plain(c.name)}</h2>
      <p class="nm-d-sub">${plain(c.country_name || c.country)}</p>
      <${CityStats} c=${c} monthly=${monthly} />
      <h3 class="nm-d-section">Cheapest fares from ${data.base ? plain(data.base.city) : "your base"}</h3>
      ${fares.length ? html`<${DealRows} deals=${fares} label="Fares" onOpen=${onOpenDeal} />`
        : best ? html`<p class="nm-d-sub"><span class="num">${gbp(best.price_gbp)}</span> from ${plain(best.origin)} on ${day(best.depart)}, ${SOURCE[best.source] || plain(best.source)}.</p>`
        : html`<p class="nm-d-sub">No fares found to ${plain(c.name)} yet.</p>`}
    </section>`;
  }
  const d = cur.item;
  const c = data.cities.find((x) => x.iata === d.dest) || data.cities.find((x) => x.name === d.dest_city);
  const gone = !!d.gone_at;
  const src = SOURCE[d.source] || plain(d.source);
  return html`<section class="nm-detail">
    <div class="nm-detail-head"><${Button} kind="tertiary" size="sm" onClick=${onBack}><i class="ph ph-arrow-left nm-ic" aria-hidden="true"></i>Back to list<//></div>
    <h2 class="nm-d-title"><span class="num">${gbp(d.price_gbp)}</span> to ${plain(d.dest_city)}</h2>
    <p class="nm-d-sub">${plain(d.origin)} to ${plain(d.dest)}, ${plain(d.country_name || d.country)}</p>
    <div class="nm-stats">
      <${Stat} k="Depart">${day(d.depart)}<//>
      <${Stat} k="Return">${d.return ? day(d.return) : "One way"}<//>
      <${Stat} k="Usual price">${d.usual_gbp == null ? "No data" : gbp(d.usual_gbp, 0)}<//>
      <${Stat} k="Below usual">${d.pct_below == null ? "No data" : pct(d.pct_below)}<//>
      <${Stat} k="Per 1000 km">${d.per_1000km == null ? "No data" : gbp(d.per_1000km, 2)}<//>
      <${Stat} k="Airline">${plain(d.airline || "Unknown") + (d.stops ? `, ${d.stops} stop${d.stops > 1 ? "s" : ""}` : ", direct")}<//>
    </div>
    <div class="nm-d-actions">
      ${!gone && d.link && html`<a class="btn btn-primary" href=${d.link} target="_blank" rel="noopener">Book on ${src}</a>`}
      ${gone && html`<span class="nm-d-sub">This deal went ${ago(d.gone_at)}.</span>`}
    </div>
    ${c && html`<h3 class="nm-d-section">Living in ${plain(c.name)}</h3><${CityStats} c=${c} monthly=${monthly} />`}
  </section>`;
}

/* ---- base search ---- */
function BaseSearch({ base, onPicked, onClose }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState("");
  const input = useRef(null);
  useEffect(() => { input.current && input.current.focus(); }, []);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRows(null); return; }
    let live = true;
    const t = setTimeout(() => {
      fetch("/api/nomad/airports?q=" + encodeURIComponent(term), { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : []))
        .then((r) => live && setRows(Array.isArray(r) ? r : []), () => live && setRows([]));
    }, 180);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const choose = async (a) => {
    if (base && a.iata === base.iata) { onClose(); return; }
    setBusy(a.iata);
    try {
      await post("/api/nomad/base", { iata: a.iata });
      toast({ kind: "ok", title: `Base changed to ${plain(a.iata)}`, desc: "Fares from the new base arrive over the next few minutes." });
      onPicked();
    } catch {
      toast({ kind: "danger", title: "Base not changed", desc: "The server did not accept that airport. Try another one." });
    } finally { setBusy(""); }
  };
  return html`<div class="card nm-base-card" onKeyDown=${(e) => e.key === "Escape" && onClose()}>
    <${Field} label="New base airport" id="nm-base-q" hint="Fares for a new base arrive over the next few minutes.">
      <input class="input" id="nm-base-q" ref=${input} placeholder="Search by city, airport or code" autocomplete="off"
        value=${q} onInput=${(e) => setQ(e.currentTarget.value)} />
    <//>
    ${rows && (rows.length
      ? html`<div class="nm-options" role="listbox" aria-label="Airports">
          ${rows.map((a) => html`<button key=${a.iata} type="button" role="option" aria-selected="false" class="menu-item" disabled=${!!busy} onClick=${() => choose(a)}>
            <span class="nm-opt-text">${plain(a.city)}, ${plain(a.name)}</span><span class="nm-opt-meta num">${busy === a.iata ? "Saving" : plain(a.iata)}</span>
          </button>`)}
        </div>`
      : html`<p class="nm-d-sub">No airports match.</p>`)}
    <div class="nm-base-foot"><${Button} kind="tertiary" size="sm" onClick=${onClose}>Close<//></div>
  </div>`;
}

/* ---- page ---- */
const TABS = [{ id: "deals", label: "Deals" }, { id: "missed", label: "Missed" }, { id: "costs", label: "Living costs" }];

function Nomad({ state }) {
  const raw = state.data;
  const [budget, setBudgetRaw] = useState(String(raw.settings?.uk_monthly_gbp ?? ""));
  const [tab, setTab] = useState("deals");
  const [cur, setCur] = useState(null);
  const [focusOn, setFocusOn] = useState(null);
  const [picking, setPicking] = useState(false);
  const [animate, setAnimate] = useState(false);
  const [viewRaw, setViewRaw] = useState(() => { try { return JSON.parse(localStorage.getItem("nm-view")) || {}; } catch { return {}; } });
  const setView = (v) => { setViewRaw(v); try { localStorage.setItem("nm-view", JSON.stringify({ mode: v.mode, month: v.month })); } catch {} };
  const saveT = useRef(0);
  const pane = useRef(null);

  const data = useMemo(() => ({
    ...raw, cities: raw.cities || [], deals: raw.deals || [], missed: raw.missed || [], settings: raw.settings || {}, animateArcs: animate,
  }), [raw]);
  const grid = raw.climate && raw.climate.grid;
  const view = useMemo(() => ({ mode: viewRaw.mode || "cost", day: viewRaw.day || 0, month: viewRaw.month ?? null, grid }), [viewRaw, grid]);
  const cityOf = useCallback((d) => data.cities.find((x) => x.iata === d.dest) || data.cities.find((x) => x.name === d.dest_city), [data.cities]);
  const ukBudget = Number(budget) > 0 ? Number(budget) : data.settings.uk_monthly_gbp || 0;
  const monthly = useCallback((c) => (c.cost_vs_uk == null ? null : c.cost_vs_uk * ukBudget), [ukBudget]);

  useEffect(() => { const t = setInterval(() => document.visibilityState === "visible" && state.reload(), 5 * 60 * 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (document.activeElement?.id !== "nm-budget") setBudgetRaw(String(data.settings.uk_monthly_gbp ?? "")); }, [data.settings.uk_monthly_gbp]);
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && cur && setCur(null);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [cur]);

  const setBudget = (v) => {
    setBudgetRaw(v);
    clearTimeout(saveT.current);
    const n = Number(v);
    if (!(n > 0)) return;
    saveT.current = setTimeout(async () => {
      try { await post("/api/nomad/settings", { uk_monthly_gbp: n }); toast({ kind: "ok", title: "Budget saved", desc: `${gbp(n, 0)} a month in the UK.` }); }
      catch { toast({ kind: "danger", title: "Budget not saved", desc: "The server did not accept it. Try again in a minute." }); }
    }, 700);
  };

  const open = (kind, item, focus = true) => {
    setCur({ kind, id: item.id, item });
    if (focus) setFocusOn({ lon: item.lon, lat: item.lat });
    if (pane.current) pane.current.scrollTop = 0;
  };
  const onPick = useCallback((h) => {
    const list = h.kind === "city" ? data.cities : data.deals.concat(data.missed);
    const item = list.find((x) => x.id === h.id) || h.item;
    if (item) { setCur({ kind: h.kind, id: h.id, item }); setFocusOn({ lon: item.lon, lat: item.lat }); }
  }, [data]);
  /* keep the open item current across refreshes */
  const live = cur && ((cur.kind === "city" ? data.cities : data.deals.concat(data.missed)).find((x) => x.id === cur.id) || cur.item);
  const selected = useMemo(() => (cur ? { kind: cur.kind, id: cur.id } : null), [cur && cur.kind, cur && cur.id]);

  const b = data.base;
  const u = data.updated || {};
  const stamp = [u.fares, u.fx, u.ppp].filter(Boolean).sort().pop();
  const sub = `Base ${b ? `${plain(b.city)}, ${plain(b.iata)}` : "not set"}. ${stamp ? "Updated " + ago(stamp) + "." : "Not updated yet."}`;
  const deals = useMemo(() => data.deals.slice().sort((a, c) => (c.score || 0) - (a.score || 0)), [data.deals]);
  const missed = useMemo(() => data.missed.slice().sort((a, c) => String(c.gone_at).localeCompare(String(a.gone_at))), [data.missed]);

  const changed = () => {
    setPicking(false);
    setCur(null);
    setAnimate(true);
    state.reload();
  };
  useEffect(() => { if (animate && b) { setFocusOn({ lon: b.lon, lat: b.lat }); setAnimate(false); } }, [b && b.iata]);

  return html`
    <${PageHead} title="Nomad" sub=${sub}>
      <${Button} kind="secondary" size="sm" onClick=${() => setPicking((p) => !p)} aria-expanded=${picking ? "true" : "false"}><i class="ph ph-airplane-takeoff nm-ic" aria-hidden="true"></i>Change base<//>
    <//>
    ${picking && html`<${BaseSearch} base=${b} onPicked=${changed} onClose=${() => setPicking(false)} />`}
    <div class="nm-app">
      <div class="nm-stage-wrap">
        <${OverlayBar} view=${view} setView=${setView} grid=${grid} />
        <${Globe} data=${data} selected=${selected} focusOn=${focusOn} onPick=${onPick} view=${view} />
      </div>
      <aside class="card nm-pane" ref=${pane}>
        ${live && html`<${Detail} cur=${{ ...cur, item: live }} data=${data} monthly=${monthly} onOpenDeal=${(d) => open("deal", d)} onBack=${() => setCur(null)} />`}
        <div class="nm-lists" hidden=${!!live}>
          <${Tabs} tabs=${TABS} value=${tab} onChange=${setTab} />
          <div class="nm-panel" id="nm-p-deals" role="tabpanel" aria-labelledby="nm-t-deals" hidden=${tab !== "deals"}>
            ${deals.length ? html`<${DealRows} deals=${deals} cityOf=${cityOf} label="Deals" onOpen=${(d) => open("deal", d)} />`
              : html`<${Empty} title="No deals yet" desc="Fares from your base are still being collected. Deals show here once prices are known." />`}
          </div>
          <div class="nm-panel" id="nm-p-missed" role="tabpanel" aria-labelledby="nm-t-missed" hidden=${tab !== "missed"}>
            ${missed.length ? html`<${DealRows} deals=${missed} cityOf=${cityOf} missed label="Missed deals" onOpen=${(d) => open("deal", d)} />`
              : html`<${Empty} title="No missed deals" desc="Deals that sell out or end show here." />`}
          </div>
          <div class="nm-panel" id="nm-p-costs" role="tabpanel" aria-labelledby="nm-t-costs" hidden=${tab !== "costs"}>
            <${Costs} cities=${data.cities} budget=${budget} setBudget=${setBudget} monthly=${monthly} onOpen=${(c) => open("city", c)} />
          </div>
        </div>
      </aside>
    </div>`;
}

function Page() {
  const state = useJson("/api/nomad/state");
  return html`<${Loaded} state=${state} skeleton=${html`
    <${PageHead} title="Nomad" sub="Loading living costs and fares." />
    <div class="nm-app"><div class="nm-stage skeleton"></div><div class="nm-pane skeleton"></div></div>`}>
    ${() => html`<${Nomad} state=${state} />`}
  <//>`;
}

mount(Page);
