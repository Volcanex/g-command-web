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
/* cost now = usual cost (at last year's rate) x the currency effect */
const usualCost = (c) => (c.cost_vs_uk == null || c.gbp_change_365d == null ? null : c.cost_vs_uk * (1 + c.gbp_change_365d));
const fxEffect = (c) => (c.gbp_change_365d == null ? null : 1 / (1 + c.gbp_change_365d) - 1);
const None = ({ children = "No data" }) => html`<span class="nm-none">${children}</span>`;
/* a cost change: cheaper is good news (ok), dearer is bad */
function Effect({ v }) {
  if (v == null || !isFinite(v)) return html`<${None} />`;
  const cls = v < -0.0005 ? "nm-up" : v > 0.0005 ? "nm-down" : "";
  return html`<span class=${`num ${cls}`}>${(v > 0 ? "+" : "") + (v * 100).toFixed(1) + "%"}</span>`;
}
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
/* globe.js is nomad's and cached a day: stamp it with nomad's content hash (state.static_v) */
function loadGlobeLibs(v) {
  const q = v ? `?v=${v}` : "";
  return (globeLibs ||= loadScript(`${STATIC}/vendor/d3-array.min.js${q}`)
    .then(() => Promise.all([loadScript(`${STATIC}/vendor/d3-geo.min.js${q}`), loadScript(`${STATIC}/vendor/topojson-client.min.js${q}`)]))
    .then(() => loadScript(`${STATIC}/app/globe.js${q}`)));
}
/* links.js is nomad's too (window.NomadLinks): the same "Check on" URLs as nomad's own page */
let linkLib = null;
/* planpanel.js is nomad's too (window.NomadPlanPanel): the Plans panel, bottom right of the globe */
let panelLib = null;
const loadPanel = (v) => (panelLib ||= loadScript(`${STATIC}/app/planpanel.js${v ? `?v=${v}` : ""}`).catch(() => { panelLib = null; }));
const loadLinks = (v) => (linkLib ||= loadScript(`${STATIC}/app/links.js${v ? `?v=${v}` : ""}`).catch(() => { linkLib = null; }));

/* ---- travellers and "Check on" links ---- */
const DEFAULT_PARTY = [{ name: "Traveller 1", passports: ["GB"] }];
const partyOf = (settings) => (settings && Array.isArray(settings.travellers) && settings.travellers.length ? settings.travellers : DEFAULT_PARTY);
function partyLabel(t) {
  const codes = [...new Set(t.flatMap((p) => p.passports || []))].join(", ");
  return `${t.length} ${t.length === 1 ? "traveller" : "travellers"}, ${codes}`;
}
function linkSet(kind, input) {
  const L = window.NomadLinks;
  if (!L) return [];
  try { return L[kind](input); } catch { return []; }
}
function Checks({ links, small }) {
  if (!links.length) return null;
  return links.map((l) => html`<a key=${l.label} class=${small ? "nm-check" : "btn btn-secondary btn-sm"} href=${l.url} target="_blank" rel="noopener">${l.label}</a>`);
}
const flightLinks = (origin, dest, depart, back, adults) => linkSet("flights", { from: origin, to: dest, date: depart, back, adults });
function StayBlock({ city, country, fare, adults }) {
  const inn = fare && fare.return ? fare.depart : null, out = fare && fare.return ? fare.return : null;
  const links = linkSet("stays", { city: plain(city), country: plain(country), checkin: inn, checkout: out, adults });
  if (!links.length) return null;
  return html`<h3 class="nm-d-section">Check stays in ${plain(city)}</h3>
    <p class="nm-d-sub">${inn ? `${shortDay(inn)} to ${shortDay(out)}` : "Any dates"}, ${adults} ${adults === 1 ? "adult" : "adults"}</p>
    <div class="nm-checks"><${Checks} links=${links} /></div>`;
}

/* ---- layers from nomad's /api/layers: visa and UK FCDO have their own colours, any other fills the countries it names ---- */
const LAYER_LABEL = { visa: "Visa", fcdo: "UK FCDO", flixbus: "FlixBus" };
const LAYER_TITLE = { visa: "Visa for your party", fcdo: "UK FCDO travel advice", flixbus: "FlixBus" };
const layerLabel = (n) => LAYER_LABEL[n] || plain(n).replace(/^./, (c) => c.toUpperCase());
const SW = { deal: "--chart-1", cheap: "--chart-3", mid: "--chart-4", dear: "--chart-5", green: "--chart-6", mild: "--ok", warm: "--warn", hot: "--danger", muted: "--text-secondary" };
const VISA = [
  ["home", "Home country", "deal"], ["visa_free", "Visa free", "mild"], ["voa", "Visa on arrival", "cheap"],
  ["eta", "ETA", "green"], ["evisa", "eVisa", "warm"], ["visa_required", "Visa needed", "hot"], ["no_admission", "No admission", "dear"],
];
const VISA_RANK = Object.fromEntries(VISA.map((v, i) => [v[0], i]));
const VISA_INFO = Object.fromEntries(VISA.map((v) => [v[0], { label: v[1], key: v[2] }]));
const FCDO = [
  ["none", "No advice against travel", "mild"],
  ["essential_parts", "Against all but essential travel to parts", "warm"],
  ["all_parts", "Against all travel to parts", "hot"],
  ["essential_whole", "Against all but essential travel", ["dear", 0.6]],
  ["all_whole", "Against all travel", "dear"],
];
const FCDO_INFO = Object.fromEntries(FCDO.map((v) => [v[0], { label: v[1], key: v[2] }]));
const getJson = (u) => fetch(u, { credentials: "same-origin" }).then((r) => { if (!r.ok) throw new Error(`${u} answered ${r.status}`); return r.json(); });

/* visa for the party: each person's best passport, then the worst person, is the party's option */
async function visaFor(party) {
  const per = await Promise.all(party.map((p) => getJson("/api/nomad/layers/visa?passports=" + encodeURIComponent(p.passports.join(",")))));
  const byIso = {};
  per.forEach((rows, i) => (Array.isArray(rows) ? rows : []).forEach((r) => { (byIso[r.dest] ||= { people: [] }).people[i] = r; }));
  for (const e of Object.values(byIso)) {
    let worst = null;
    for (let i = 0; i < party.length; i++) {
      const r = e.people[i];
      if (!r) { worst = null; break; }
      if (!worst || VISA_RANK[r.req] > VISA_RANK[worst.req]) worst = r;
    }
    e.req = worst && worst.req;
    const days = e.people.filter((r) => r && r.req === "visa_free" && r.days).map((r) => r.days);
    e.days = e.req === "visa_free" && days.length ? Math.min(...days) : null;
  }
  return { name: "visa", byIso };
}
async function layerFor(name) {
  const rows = await getJson("/api/nomad/layers/" + encodeURIComponent(name));
  const byIso = {};
  for (const r of Array.isArray(rows) ? rows : []) { const k = r && (r.iso2 || r.dest); if (typeof k === "string" && k.length === 2) byIso[k] = r; }
  return { name, byIso, count: Object.keys(byIso).length };
}
/* FlixBus: the network at FLIX_MIN+ departures a week as arcs (globe setFlix), a city's full list on click */
const FLIX_MIN = 14;
const flixCities = (raw) => raw.cities.features.map((f, i) => ({ i, id: f.id, name: f.properties.name, iso2: f.properties.iso2,
  stations: f.properties.stations, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
async function flixFor() {
  const raw = await getJson("/api/nomad/layers/flixbus?min_weekly=" + FLIX_MIN);
  const routes = new Set(raw.pairs.map(([a, b]) => (a < b ? a + ":" + b : b + ":" + a))).size;
  return { name: "flixbus", raw, cities: flixCities(raw), pairs: raw.pairs, routes, minWeekly: FLIX_MIN, byIso: {} };
}
/* both directions of each pair touching city c, busiest first */
function flixPairs(cities, pairs, c) {
  const out = new Map();
  for (const [a, b, minutes, weekly] of pairs) {
    if (a !== c.i && b !== c.i) continue;
    const o = cities[a === c.i ? b : a];
    const e = out.get(o.id) || { other: o, out: null, back: null };
    if (a === c.i) e.out = { minutes, weekly }; else e.back = { minutes, weekly };
    out.set(o.id, e);
  }
  return [...out.values()].sort((x, y) => (y.out || y.back).weekly - (x.out || x.back).weekly);
}
const hm = (m) => (m == null ? "" : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}`);
const inTwoWeeks = () => new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
const flixLink = (a, b, date) => `/api/nomad/flixbus/link?src=${encodeURIComponent(a)}&dst=${encodeURIComponent(b)}&date=${date || inTwoWeeks()}`;

function layerFill(d, iso) {
  return (id) => {
    const e = d.byIso[iso[id]];
    if (!e) return null;
    if (d.name === "visa") return e.req && VISA_INFO[e.req] ? VISA_INFO[e.req].key : null;
    if (d.name === "fcdo") return FCDO_INFO[e.level] ? FCDO_INFO[e.level].key : null;
    return "cheap";
  };
}
/* hover lines for a country (iso2) under the current layer */
function layerTip(d, iso2, party) {
  if (!d || !iso2) return [];
  const e = d.byIso[iso2];
  if (d.name === "visa") {
    if (!e || !e.req) return ["No visa data"];
    const head = (VISA_INFO[e.req] ? VISA_INFO[e.req].label : e.req) + (e.days ? `, ${e.days} days` : "") + (party.length > 1 ? " for the party" : "");
    return [head, ...party.map((p, i) => {
      const r = e.people[i];
      const opts = r && r.options ? Object.entries(r.options).map(([pp, o]) => `${pp} ${VISA_INFO[o.req] ? VISA_INFO[o.req].label : o.req}${o.days ? ` ${o.days} days` : ""}`).join(", ") : "no data";
      return party.length > 1 ? `${plain(p.name)}: ${opts}` : opts;
    })];
  }
  if (d.name === "fcdo") {
    if (!e) return ["No UK FCDO page"];
    return [(FCDO_INFO[e.level] || { label: e.level }).label, `UK FCDO advice, updated ${day(e.updated_at)}`, "Click for GOV.UK"];
  }
  return e ? [`${layerLabel(d.name)}: has data`] : [];
}

/* bilinear read of one grid array at a point */
function sample(g, v, lat, lon) {
  if (!g || !v) return null;
  const r = Math.max(0, Math.min(g.rows - 1.0001, (lat - g.lat0) / g.step)), q = ((((lon - g.lon0) / g.step) % g.cols) + g.cols) % g.cols;
  const r0 = Math.floor(r), c0 = Math.floor(q), c1 = (c0 + 1) % g.cols, r1 = Math.min(g.rows - 1, r0 + 1), fr = r - r0, fc = q - c0;
  const at = (a, b) => v[a * g.cols + b];
  if ([at(r0, c0), at(r0, c1), at(r1, c0), at(r1, c1)].some((x) => x == null)) return null;
  return (at(r0, c0) * (1 - fc) + at(r0, c1) * fc) * (1 - fr) + (at(r1, c0) * (1 - fc) + at(r1, c1) * fc) * fr;
}

/* a trip date resolves to a forecast day (inside the 7-day grid), else that month's normals;
   air quality only exists for its 5 forecast days */
function resolveDate(date, grid, air) {
  const iso = date || new Date().toISOString().slice(0, 10);
  const day = grid && grid.days ? grid.days.indexOf(iso) : -1;
  const airDay = air && air.days ? air.days.indexOf(iso) : -1;
  const past = !date || iso <= new Date().toISOString().slice(0, 10);
  return {
    iso, day: day >= 0 ? day : past ? 0 : null,
    airDay: airDay >= 0 ? airDay : past ? 0 : null,
    month: day >= 0 || past ? null : Number(iso.slice(5, 7)) - 1,
  };
}

function tempOf(c, view) {
  const cl = view.clim && view.clim.cities && view.clim.cities[c.id];
  if (view.month != null) return cl ? cl.t_max[view.month] : c.temp_months ? c.temp_months.max[view.month] : view.clim ? sample(view.clim, view.clim.t_max[view.month], c.lat, c.lon) : null;
  return view.grid && view.day != null ? sample(view.grid, view.grid.max[view.day], c.lat, c.lon) : null;
}
function comfortOf(c, view) {
  const cl = view.clim && view.clim.cities && view.clim.cities[c.id];
  if (view.month != null) return cl ? cl.hci[view.month] : c.temp_months && c.temp_months.hci ? c.temp_months.hci[view.month] : view.clim ? sample(view.clim, view.clim.hci[view.month], c.lat, c.lon) : null;
  return view.grid && view.grid.hci && view.day != null ? sample(view.grid, view.grid.hci[view.day], c.lat, c.lon) : null;
}
function airOf(c, view) {
  return view.air && view.airDay != null ? sample(view.air, view.air.aqi[view.airDay], c.lat, c.lon) : null;
}
const HCI_BANDS = [[90, "Ideal"], [80, "Excellent"], [70, "Very good"], [60, "Good"], [50, "Acceptable"], [40, "Marginal"], [10, "Unacceptable"], [0, "Dangerous"]];
const hciBand = (v) => (v == null ? "" : HCI_BANDS.find(([f]) => v >= f)[1]);
/* US EPA AQI categories (airnow.gov/aqi/aqi-basics); the value is
   Open-Meteo's CAMS us_aqi, here the mean of a day's hourly values, which EPA does not define */
const AQI_BANDS = [[301, "Hazardous"], [201, "Very unhealthy"], [151, "Unhealthy"], [101, "Unhealthy for sensitive groups"], [51, "Moderate"], [0, "Good"]];
const aqiBand = (v) => (v == null ? "" : AQI_BANDS.find(([f]) => v >= f)[1]);

const MODES = [["cost", "Cost"], ["pound", "Currency"], ["temp", "Temperature"], ["comfort", "Comfort"], ["air", "Air"]];

/* the overlay control: what colours the globe, and the trip date everything predicts for */
function OverlayBar({ view, setView, layers }) {
  const all = MODES.concat(layers.map((l) => ["layer:" + l.name, layerLabel(l.name), l]));
  return html`<div class="nm-overlay">
    <div class="g-segmented g-segmented-sm" role="radiogroup" aria-label="Colour the globe by">
      ${all.map(([v, l, meta]) => html`<label key=${v} title=${meta && meta.doc ? plain(meta.doc) : null}>
        <input type="radio" name="nm-overlay" value=${v} checked=${view.mode === v} onChange=${() => setView({ mode: v })} />${l}</label>`)}
    </div>
    <label class="nm-date">
      <span class="nm-k">Trip date</span>
      <input class="input" type="date" value=${view.date || ""} min=${new Date().toISOString().slice(0, 10)}
        onChange=${(e) => setView({ date: e.currentTarget.value || null })} />
    </label>
    ${view.date && html`<${Button} kind="tertiary" size="sm" onClick=${() => setView({ date: null })}>Today<//>`}
  </div>`;
}

/* the key: a ramp with ticks placed where the globe's colour math puts them */
const KEYS = {
  cost: { title: "Living cost against the UK", cls: "nm-ramp", ticks: [[0, "30%"], [27.3, "60%"], [63.6, "UK"], [100, "140%"]] },
  temp: { title: "Daily high", cls: "nm-ramp nm-ramp-temp", ticks: [[0, "-10°"], [22.7, "0°"], [45.5, "10°"], [68.2, "20°"], [90.9, "30°C"]] },
  pound: { title: "Cost change from the currency in a year", cls: "nm-ramp nm-ramp-pound", ticks: [[0, "+8%"], [34.8, "0"], [69.6, "-8%"], [100, "-15%"]], sub: "Dearer to cheaper" },
  comfort: { title: "Holiday Climate Index: Urban", cls: "nm-ramp nm-ramp-comfort", ticks: [[0, "30"], [30.8, "50"], [53.8, "65"], [76.9, "80"], [100, "95+"]], sub: "Scott et al. 2016: acceptable 50, good 60, excellent 80, ideal 90" },
  air: { title: "US Air Quality Index (EPA bands)", cls: "nm-ramp nm-ramp-air", ticks: [[0, "30"], [53.8, "100"], [100, "160+"]], sub: "Daily mean of CAMS hourly forecast" },
};
function swatch(k) {
  const [key, a] = Array.isArray(k) ? k : [k, 1];
  const c = `var(${SW[key] || SW.muted})`;
  return a === 1 ? `background:${c}` : `background:color-mix(in srgb, ${c} ${a * 100}%, var(--border-subtle))`;
}
function LayerKey({ name, layer }) {
  if (name === "flixbus") return html`<div class="nm-key" aria-hidden="true">
    <span class="nm-key-title">${LAYER_TITLE.flixbus}, departures a week</span>
    ${!layer ? html`<span>Loading</span>` : layer.failed ? html`<span>Did not load. It tries again on the next refresh.</span>` : html`
      ${[[1, `${layer.minWeekly}+`], [2, "28+"], [3, "84+"]].map(([k, l]) => html`<span key=${l} class="nm-lk"><i class=${`nm-line nm-line-${k}`}></i>${l}</span>`)}
      <span>${layer.cities.length} cities, ${layer.routes} routes. Hover a city for its links</span>`}
  </div>`;
  const items = name === "visa" ? VISA.map((v) => [v[2], v[1]]) : name === "fcdo" ? FCDO.map((v) => [v[2], v[1]])
    : layer && layer.count ? [["cheap", "Countries with data"]] : [];
  const sub = !layer ? "Loading" : layer.failed ? "Did not load. It tries again on the next refresh." : name === "fcdo" ? "Click a country for its GOV.UK page"
    : !items.length ? "No globe view for this layer yet" : null;
  return html`<div class="nm-key" aria-hidden="true">
    <span class="nm-key-title">${LAYER_TITLE[name] || layerLabel(name)}</span>
    ${items.map(([k, l]) => html`<span key=${l} class="nm-lk"><i class="nm-sw" style=${swatch(k)}></i>${l}</span>`)}
    ${sub && html`<span>${sub}</span>`}
  </div>`;
}
function Key({ view, layer }) {
  if (view.mode.startsWith("layer:")) return html`<${LayerKey} name=${view.mode.slice(6)} layer=${layer} />`;
  const k = KEYS[view.mode];
  const when = view.month != null ? `typical for ${MONTHS[view.month]}` : view.date ? shortDay(view.iso) : "today";
  let title = k.title;
  if (view.mode === "temp") title = `Daily high, ${when}`;
  if (view.mode === "comfort") title = `${k.title}, ${when}`;
  if (view.mode === "air") title = view.airDay == null ? "Air quality: no forecast that far ahead" : `${k.title}, ${view.date ? shortDay(view.iso) : "today"}`;
  return html`<div class="nm-key" aria-hidden="true">
    <span class="nm-key-title">${title}</span>
    <i class=${k.cls}></i>
    <span class="nm-key-ticks">${k.ticks.map(([at, l]) => html`<span key=${l} style=${`left:${at}%`}>${l}</span>`)}</span>
    ${k.sub && html`<span>${k.sub}</span>`}
  </div>`;
}

function Globe({ data, selected, focusOn, onPick, view, layer, party, places }) {
  const canvas = useRef(null);
  const globe = useRef(null);
  const planHost = useRef(null);
  const panel = useRef(null);
  const ctx = useRef(null);
  ctx.current = { data, party };
  const pick = useRef(onPick);
  pick.current = onPick;
  const [tip, setTip] = useState(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const firstData = useRef(true);
  const layerRef = useRef(null);
  layerRef.current = { layer, iso: data.iso_numeric || {} };

  useEffect(() => {
    let live = true;
    loadGlobeLibs(data.static_v).then(() => {
      if (!live || !canvas.current) return;
      /* nomad ships the globe: an older or broken copy degrades to the lists */
      if (typeof window.NomadGlobe !== "function") { setFailed(true); return; }
      const g = window.NomadGlobe(canvas.current, {
        onPick: (h) => { if (panel.current && panel.current.pick(h)) return; pick.current(h); },
        onCountry: (h) => {
          const { layer: d, iso } = layerRef.current;
          const e = d && d.name === "fcdo" && d.byIso[iso[h.id]];
          if (e && e.url) window.open(e.url, "_blank", "noopener");
        },
        onHover: (h, x, y) => setTip(h ? { h, x, y } : null) });
      if (!["setLand", "setBorders", "setData", "select", "focus", "stopIdle"].every((m) => typeof g[m] === "function")) { setFailed(true); return; }
      globe.current = g;
      const geo = (f, set) => fetch(`${STATIC}/vendor/${f}${data.static_v ? `?v=${data.static_v}` : ""}`, { credentials: "same-origin" }).then((r) => r.json()).then(set).catch(() => {});
      geo("land-50m.json", globe.current.setLand);
      geo("countries-110m.json", globe.current.setBorders);
      setReady(true);
      /* the Plans panel: nomad's trips and plans, drawn on this globe (globe.js drawPlan) */
      if (g.drawPlan) loadPanel(data.static_v).then(() => {
        if (!live || !planHost.current || !window.NomadPlanPanel || panel.current) return;
        panel.current = window.NomadPlanPanel.mount(planHost.current, {
          globe: g,
          paths: { trips: "/api/nomad/trips", plan: "/api/nomad/plan", search: "/api/nomad/airports?places=1&q=" },
          signedIn: () => true,           // the proxy signs in to nomad as Command (NOMAD_TOKEN)
          signinHref: () => null,
          tripHref: (id) => `/plans/${id}`,
          defaults: () => { const { data: d, party: p } = ctx.current; return { start: (d.base && d.base.iata) || "LHR", ccy: d.ccy || "GBP", party: p }; },
          toast: (kind, title, desc) => toast({ kind, title, desc }),
        });
      });
    }, () => live && setFailed(true));
    return () => { live = false; if (globe.current) globe.current.stopIdle(); };
  }, []);

  useEffect(() => {
    if (!ready) return;
    globe.current.setData({ base: data.base, cities: data.cities, deals: data.deals }, { animateArcs: firstData.current || data.animateArcs });
    if (globe.current.setCountries) globe.current.setCountries(data.countries || {});
    firstData.current = false;
  }, [ready, data]);
  useEffect(() => { if (ready) globe.current.select(selected); }, [ready, selected]);
  useEffect(() => {
    if (!ready || !globe.current.setOverlay) return;
    if (view.mode.startsWith("layer:")) {
      globe.current.setOverlay({ mode: "layer", fill: layer && !layer.failed ? layerFill(layer, data.iso_numeric || {}) : null });
      return;
    }
    globe.current.setOverlay({ mode: view.mode, fill: null, grid: view.grid, air: view.air, clim: view.clim, day: view.mode === "air" ? view.airDay : view.day, month: view.mode === "air" ? null : view.month });
  }, [ready, view.mode, view.grid, view.air, view.clim, view.day, view.airDay, view.month, layer, data.iso_numeric]);
  useEffect(() => { if (ready && focusOn) globe.current.focus(focusOn.lon, focusOn.lat); }, [ready, focusOn]);
  /* towns with scheduled flights, faded in by zoom (globe.js decides which show) */
  useEffect(() => { if (ready && places && globe.current.setPlaces) globe.current.setPlaces(places, data.cities); }, [ready, places, data.cities]);
  useEffect(() => {
    if (!ready || !globe.current.setFlix) return;
    globe.current.setFlix(view.mode === "layer:flixbus" && layer && layer.raw ? layer.raw : null);
  }, [ready, view.mode, layer]);

  let label = "";
  let extra = [];
  if (tip && view.mode.startsWith("layer:") && !["bar", "flix"].includes(tip.h.kind)) {
    const it = tip.h.item;
    const iso2 = tip.h.kind === "country" ? (data.iso_numeric || {})[tip.h.id] : it.country;
    extra = layerTip(layer, iso2, party);
  }
  if (tip) {
    const it = tip.h.item;
    const bar = tip.h.kind === "bar";
    const t = bar ? null : tempOf(it, view), cf = bar ? null : comfortOf(it, view), aq = bar ? null : airOf(it, view);
    const pound = it.gbp_change_365d == null ? "no rate history" : `pound ${(it.gbp_change_365d > 0 ? "+" : "") + (it.gbp_change_365d * 100).toFixed(1)}% on a year`;
    const pc = (v) => (v == null ? "no rate history" : `£1 buys ${(v > 0 ? "+" : "") + (v * 100).toFixed(1)}% on a year`);
    if (tip.h.kind === "place") {
      label = `${plain(it.name)}, ${plain(it.country_name || it.country)}`;
      extra = [`Airports: ${it.airports.map(plain).join(", ")}`, "Click for stays and to make it your base", ...extra];
    } else if (tip.h.kind === "flix") {
      const rows = layer && layer.cities ? flixPairs(layer.cities, layer.pairs, it) : [];
      label = `${plain(it.name)}, ${rows.length} direct ${rows.length === 1 ? "city" : "cities"} at ${FLIX_MIN}+ a week`;
      extra = [...rows.slice(0, 6).map((r) => { const e = r.out || r.back; return `${plain(r.other.name)}, ${hm(e.minutes)}, ${Math.round(e.weekly)} a week`; }),
        "Click for every connection and FlixBus links"];
    } else if (tip.h.kind === "country") {
      const pt = { ...it, id: null };
      const fv = view.mode === "temp" ? tempOf(pt, view) : view.mode === "comfort" ? comfortOf(pt, view) : view.mode === "air" ? airOf(pt, view) : null;
      label = view.mode === "temp" ? `${plain(it.name)}, ${fv == null ? "no data" : "high " + deg(fv)}`
        : view.mode === "comfort" ? `${plain(it.name)}, ${fv == null ? "no data" : `comfort ${Math.round(fv)}, ${hciBand(fv).toLowerCase()}`}`
        : view.mode === "air" ? `${plain(it.name)}, ${fv == null ? "no forecast" : `AQI ${Math.round(fv)}, ${aqiBand(fv).toLowerCase()}`}`
        : !["cost", "pound"].includes(view.mode) ? plain(it.name)
        : `${plain(it.name)}, ${view.mode === "pound" ? pc(it.d365) : it.cost == null ? "no cost data" : pct(it.cost) + " of UK"}`;
    } else if (tip.h.kind === "bar") {
      label = `${it.label} in ${plain(it.city)}: ${pct(it.vs_uk)} of the UK price`;
    } else label = tip.h.kind === "city"
      ? `${plain(it.name)}, ${view.mode === "temp" ? (t == null ? "no temperature" : "high " + deg(t))
        : view.mode === "comfort" ? (cf == null ? "no data" : `comfort ${Math.round(cf)}, ${hciBand(cf).toLowerCase()}`)
        : view.mode === "air" ? (aq == null ? "no forecast" : `AQI ${Math.round(aq)}, ${aqiBand(aq).toLowerCase()}`)
        : view.mode === "pound" ? pound : it.cost_vs_uk == null ? "no cost data" : pct(it.cost_vs_uk) + " of UK"}`
      : `${plain(it.dest_city)}, ${gbp(it.price_gbp)}`;
  }
  return html`<div class="nm-stage">
    <canvas ref=${canvas} class="nm-globe" role="img" aria-label="Globe of nomad cities and flight deals"></canvas>
    ${failed && html`<div class="nm-stage-note"><${Empty} title="The globe did not load" desc="nomad did not send its globe script. The lists still work." /></div>`}
    <${Key} view=${view} layer=${layer} />
    <div ref=${planHost} class="nm-plan-host"></div>
    ${tip && html`<div class="nm-tip" style=${`left:${tip.x + 12}px;top:${tip.y + 12}px`}>
      <span class="nm-tip-row">${label}</span>${extra.map((l, i) => html`<span key=${i} class=${i ? "nm-tip-row nm-tip-k" : "nm-tip-row"}>${l}</span>`)}</div>`}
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
function DealRows({ deals, missed, label, onOpen, cityOf = () => null, adults = 1 }) {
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
        ${!missed && window.NomadLinks && html`<span class="nm-row-meta"><span>Check on</span><${Checks} small links=${flightLinks(d.origin, d.dest, d.depart, d.return, adults)} /></span>`}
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
  { id: "usual", label: "Usually", num: true, get: (c) => usualCost(c) ?? 99 },
  { id: "fx", label: "From currency", num: true, get: (c) => fxEffect(c) ?? 99 },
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
          <td class="r num">${usualCost(c) == null ? html`<${None} />` : pct(usualCost(c))}</td>
          <td class="r"><${Effect} v=${fxEffect(c)} /></td>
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

/* why is it cheap: the usual price level, or the currency this year */
function Why({ c }) {
  const u = usualCost(c), e = fxEffect(c);
  if (c.cost_vs_uk == null) return null;
  if (u == null || e == null) return html`<p class="nm-d-sub">No year of rate history for ${plain(c.ccy || "this currency")}, so the currency's part can't be split out.</p>`;
  const big = Math.abs(e) >= 0.05;
  const dir = e < 0 ? "cheaper" : "dearer";
  return html`<p class="nm-d-sub nm-why">
    Usually <b class="num">${pct(u)}</b> of UK prices at last year's rate. The ${plain(c.ccy)} ${e < 0 ? "has weakened" : "has strengthened"} against the pound, which makes it${" "}<b class=${`num ${e < 0 ? "nm-up" : "nm-down"}`}>${Math.abs(e * 100).toFixed(1)}% ${dir}</b> than a year ago.
    ${big ? (e < 0 ? " That is the currency, not the usual price level: an opportunity while it lasts." : " The currency is working against you here.") : " Most of the price is the usual price level, not the currency."}
  </p>`;
}

/* HCI:Urban sub-ratings, Scott et al. 2016 Tables 3-6 (the same tables as nomad/hci.py) */
const ET = (t, rh) => t - 0.4 * (t - 10) * (1 - rh / 100);
function rateTC(et) { const e = Math.round(et); return e >= 39 ? 0 : e >= 37 ? 2 : e >= 35 ? 4 : e >= 33 ? 5 : e >= 31 ? 6 : e >= 29 ? 7 : e >= 27 ? 8 : e === 26 ? 9 : e >= 23 ? 10 : e >= 20 ? 9 : e >= 18 ? 7 : e >= 15 ? 6 : e >= 11 ? 5 : e >= 7 ? 4 : e >= 0 ? 3 : e >= -5 ? 2 : 1; }
function rateA(c) { c = Math.round(c); return c === 0 ? 8 : c <= 10 ? 9 : c <= 20 ? 10 : c <= 30 ? 9 : c <= 40 ? 8 : c <= 50 ? 7 : c <= 60 ? 6 : c <= 70 ? 5 : c <= 80 ? 4 : c <= 90 ? 3 : c <= 99 ? 2 : 1; }
function rateP(mm) { return mm <= 0 ? 10 : mm < 3 ? 9 : mm < 6 ? 8 : mm < 9 ? 5 : mm <= 12 ? 2 : mm <= 25 ? 0 : -1; }
function rateW(k) { k = Math.round(k); return k === 0 ? 8 : k <= 9 ? 10 : k <= 19 ? 9 : k <= 29 ? 8 : k <= 39 ? 6 : k <= 49 ? 3 : k <= 70 ? 0 : -10; }

/* temperature tint for the month strip, the globe's own stops */
const tempTint = (t) => (t == null ? "" : t < 0 ? "is-cold" : t < 12 ? "is-cool" : t < 24 ? "is-mild" : t < 30 ? "is-warm" : "is-hot");
const comfortTint = (v) => (v == null ? "" : v >= 90 ? "is-ideal" : v >= 80 ? "is-great" : v >= 60 ? "is-good" : v >= 50 ? "is-ok" : "is-poor");

function Climate({ c, view, setMonth }) {
  const cl = view.clim && view.clim.cities && view.clim.cities[c.id];
  const aq = airOf(c, view);
  const m = view.month != null ? view.month : (view.date ? Number(view.iso.slice(5, 7)) - 1 : new Date().getMonth());
  const fc = view.month == null;    /* a forecast day is in range */
  const t = fc ? tempOf(c, view) : cl ? cl.t_max[m] : tempOf(c, view);
  const cf = fc ? comfortOf(c, view) : cl ? cl.hci[m] : comfortOf(c, view);
  const when = fc ? (view.date ? shortDay(view.iso) : "today") : `typical ${MONTHS[m]}`;
  const parts = cl && cl.t_max[m] != null ? [
    ["Thermal comfort", rateTC(ET(cl.t_max[m], cl.rh[m])), 4, `high ${deg(cl.t_max[m])}, humidity ${cl.rh[m]}%, feels ${deg(ET(cl.t_max[m], cl.rh[m]))}`],
    ["Sky", rateA(cl.cloud[m]), 2, `${cl.cloud[m]}% cloud`],
    ["Rain", rateP(cl.rain[m]), 3, `${cl.rain[m]} mm a day`],
    ["Wind", rateW(cl.wind[m]), 1, `${cl.wind[m]} km/h`],
  ] : null;
  return html`
    <div class="nm-stats">
      <${Stat} k=${`High, ${when}`}>${t == null ? "No data" : deg(t)}<//>
      <${Stat} k=${`Comfort, ${when}`}>${cf == null ? "No data" : `${Math.round(cf)}, ${hciBand(cf)}`}<//>
      <${Stat} k=${view.airDay == null ? "Air quality" : `Air quality, ${view.date ? shortDay(view.iso) : "today"}`}>${aq == null ? (view.airDay == null ? "No forecast that far ahead" : "No data") : `AQI ${Math.round(aq)}, ${aqiBand(aq)}`}<//>
    </div>
    ${parts && html`<div class="nm-why-climate">
      <p class="nm-k">Why ${MONTHS[m]} rates ${cl.hci[m]} (${hciBand(cl.hci[m]).toLowerCase()}): Holiday Climate Index: Urban (Scott et al. 2016), 4 × thermal + 2 × sky + 3 × rain + wind, each out of 10.</p>
      ${parts.map(([k, r, w, d]) => html`<div key=${k} class="nm-part">
        <span class="nm-part-k">${k}</span>
        <span class="nm-part-track" aria-hidden="true"><i class=${"nm-part-bar " + (r >= 8 ? "is-good" : r >= 5 ? "is-ok" : "is-poor")} style=${`width:${Math.max(0, r) * 10}%`}></i></span>
        <span class="num nm-part-r">${r}/10</span>
        <span class="nm-k nm-part-d">${d}</span>
      </div>`)}
    </div>`}
    ${(cl || c.temp_months) && html`<div class="nm-months" role="group" aria-label="Climate by month: typical daily high and comfort">
      ${MONTHS.map((mm, i) => {
        const hi = cl ? cl.t_max[i] : c.temp_months.max[i];
        const h = cl ? cl.hci[i] : c.temp_months.hci && c.temp_months.hci[i];
        return html`<button type="button" key=${mm} class=${`nm-month ${tempTint(hi)}${i === m ? " is-now" : ""}`} onClick=${() => setMonth(i)}
          aria-pressed=${i === m ? "true" : "false"} title=${`${mm}: high ${deg(hi)}, comfort ${h ?? "unknown"}`}>
          <span class="nm-k">${mm.slice(0, 3)}</span><span class="num">${deg(hi)}</span>
          ${h != null && html`<span class=${`nm-month-c num ${comfortTint(h)}`}>${h}</span>`}
        </button>`;
      })}
    </div>`}
    <p class="nm-k nm-break-note">Months: NASA POWER climate 2001–2020, typical high and comfort score. Click one to set the trip date to it.</p>`;
}

/* category prices against the UK average, the same petals the globe draws round the city */
function Breakdown({ c, monthly }) {
  const cats = c.categories;
  if (!cats) return null;
  const rows = [{ id: "all", label: "Everything", vs_uk: c.cost_vs_uk }, ...cats];
  const max = 2;
  return html`<div class="nm-break" role="table" aria-label="Prices against the UK average by category">
    ${rows.map((k) => {
      const w = Math.min(max, k.vs_uk) / max * 100;
      const cls = k.vs_uk < 0.95 ? "is-cheap" : k.vs_uk > 1.05 ? "is-dear" : "is-same";
      return html`<div key=${k.id} class=${"nm-break-row" + (k.id === "all" ? " is-all" : "")} role="row">
        <span class="nm-break-label" role="cell">${k.label}</span>
        <span class="nm-break-track" role="cell" aria-hidden="true"><i class=${"nm-break-bar " + cls} style=${`width:${w}%`}></i><i class="nm-break-uk"></i></span>
        <span class="nm-break-v num" role="cell">${pct(k.vs_uk)}</span>
      </div>`;
    })}
    <p class="nm-k nm-break-note">Against the UK average (100%), by the World Bank's 2021 price survey (ICP) scaled to today's rate. National figures, so a capital runs dearer than shown.</p>
  </div>`;
}

function CityStats({ c, monthly }) {
  const m = monthly(c);
  return html`<${Why} c=${c} /><${Breakdown} c=${c} monthly=${monthly} /><div class="nm-stats">
    <${Stat} k="Cost vs UK">${c.cost_vs_uk == null ? "No data" : pct(c.cost_vs_uk) + " of UK"}<//>
    <${Stat} k="Monthly for your budget">${m == null ? "No data" : gbp(m, 0)}<//>
    <${Stat} k=${`Rate, ${plain(c.ccy)} per £`}>${c.per_gbp == null ? "No data" : Number(c.per_gbp).toLocaleString("en-GB", { maximumFractionDigits: c.per_gbp < 10 ? 3 : 1 })}<//>
    <${Stat} k="Pound over 30 days"><${Move} v=${c.gbp_change_30d} /><//>
    <${Stat} k="Pound over 1 year"><${Move} v=${c.gbp_change_365d} /><//>
  </div>
`;
}

/* every direct FlixBus service from one city, loaded on open */
function FlixRows({ c, date }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true;
    setRows(null);
    getJson(`/api/nomad/layers/flixbus?min_weekly=1&city=${encodeURIComponent(c.id)}`).then((d) => {
      if (!live) return;
      const cs = d.cities.features.map((f, i) => ({ i, id: f.id, name: f.properties.name }));
      const me = cs.find((x) => x.id === c.id);
      setRows(me ? flixPairs(cs, d.pairs, me) : []);
    }, () => live && setRows("failed"));
    return () => { live = false; };
  }, [c.id]);
  if (rows === null) return html`<p class="nm-d-sub">Loading connections</p>`;
  if (rows === "failed") return html`<p class="nm-d-sub">Connections did not load. Try again in a minute.</p>`;
  if (!rows.length) return html`<p class="nm-d-sub">No direct services found.</p>`;
  const dir = (e, a, b) => e && html`<span class="nm-row-meta"><span>${plain(a)} to ${plain(b)}</span><span class="num">${hm(e.minutes)}</span>
    <span class="num">${Math.round(e.weekly)} a week</span><a class="nm-check" href=${flixLink(a, b, date)} target="_blank" rel="noopener">Check on FlixBus</a></span>`;
  return html`<table class="table nm-rows" aria-label="FlixBus connections"><tbody>
    ${rows.map((r) => html`<tr key=${r.other.id}><td><div class="nm-row-main"><span class="nm-row-title">${plain(r.other.name)}</span>
      ${dir(r.out, c.name, r.other.name)}${dir(r.back, r.other.name, c.name)}</div></td></tr>`)}
  </tbody></table>`;
}

function Detail({ cur, data, monthly, onOpenDeal, onBack, view, setMonth, adults, onBasePlace }) {
  const back = html`<div class="nm-detail-head"><${Button} kind="tertiary" size="sm" onClick=${onBack}><i class="ph ph-arrow-left nm-ic" aria-hidden="true"></i>Back to list<//></div>`;
  if (cur.kind === "place") {
    const p = cur.item;
    const isBase = data.base_place && data.base_place.id === p.id;
    return html`<section class="nm-detail">${back}
      <h2 class="nm-d-title">${plain(p.name)}</h2>
      <p class="nm-d-sub">${plain(p.country_name || p.country)}, scheduled flights from ${p.airports.map(plain).join(", ")}</p>
      <p class="nm-d-sub">No living-cost or fare data is held for this town; the links below search live.</p>
      <${StayBlock} city=${p.name} country=${p.country_name || p.country} fare=${null} adults=${adults} />
      <div class="nm-d-actions">${isBase ? html`<span class="nm-d-sub">This is your base.</span>`
        : html`<${Button} kind="secondary" size="sm" onClick=${() => onBasePlace(p)}>Make ${plain(p.name)} my base<//>`}</div>
    </section>`;
  }
  if (cur.kind === "flix") {
    const c = cur.item;
    const cn = (data.country_names || {})[c.iso2] || c.iso2;
    return html`<section class="nm-detail">${back}
      <h2 class="nm-d-title">${plain(c.name)} by FlixBus</h2>
      <p class="nm-d-sub">${plain(cn)}, ${c.stations} ${c.stations === 1 ? "station" : "stations"}. Direct services from the FlixBus timetable, departures a week averaged over four weeks.</p>
      <${FlixRows} c=${c} date=${view.date} />
    </section>`;
  }
  if (cur.kind === "city") {
    const c = cur.item;
    const fares = data.deals.filter((d) => d.dest === c.iata || d.dest_city === c.name).sort((a, b) => a.price_gbp - b.price_gbp);
    const best = c.best_fare;
    return html`<section class="nm-detail">
      <div class="nm-detail-head"><${Button} kind="tertiary" size="sm" onClick=${onBack}><i class="ph ph-arrow-left nm-ic" aria-hidden="true"></i>Back to list<//></div>
      <h2 class="nm-d-title">${plain(c.name)}</h2>
      <p class="nm-d-sub">${plain(c.country_name || c.country)}</p>
      <${CityStats} c=${c} monthly=${monthly} />
      <h3 class="nm-d-section">Weather and air</h3>
      <${Climate} c=${c} view=${view} setMonth=${setMonth} />
      <h3 class="nm-d-section">Cheapest fares from ${data.base ? plain(data.base.city) : "your base"}${view.date ? ` around ${shortDay(view.date)}` : ""}</h3>
      ${fares.length ? html`<${DealRows} deals=${fares} label="Fares" adults=${adults} onOpen=${onOpenDeal} />`
        : best ? html`<p class="nm-d-sub"><span class="num">${gbp(best.price_gbp)}</span> from ${plain(best.origin)} on ${day(best.depart)}, ${SOURCE[best.source] || plain(best.source)}.</p>
          <div class="nm-checks"><${Checks} links=${flightLinks(best.origin, c.iata, best.depart, null, adults)} /></div>`
        : html`<p class="nm-d-sub">No fares found to ${plain(c.name)} yet.</p>`}
      <${StayBlock} city=${c.name} country=${c.country_name || c.country} fare=${fares[0]} adults=${adults} />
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
    ${window.NomadLinks && html`<h3 class="nm-d-section">Check this flight on</h3>
      <div class="nm-checks"><${Checks} links=${flightLinks(d.origin, d.dest, d.depart, d.return, adults)} /></div>`}
    <${StayBlock} city=${d.dest_city} country=${d.country_name || d.country} fare=${d} adults=${adults} />
    ${c && html`<h3 class="nm-d-section">Living in ${plain(c.name)}</h3><${CityStats} c=${c} monthly=${monthly} />`}
  </section>`;
}

/* ---- base search ---- */
function BaseAirports({ bp, onPicked }) {
  const [busy, setBusy] = useState(false);
  const change = async (e) => {
    const airports = [...e.currentTarget.querySelectorAll("input:checked")].map((i) => i.value);
    if (!airports.length) { e.target.checked = true; toast({ kind: "warn", title: "One airport is the minimum", desc: "Keep at least one airport ticked." }); return; }
    setBusy(true);
    try {
      await post("/api/nomad/base", { place: bp.id, radius_km: bp.radius_km, airports });
      toast({ kind: "ok", title: `Base airports: ${airports.join(", ")}`, desc: "Fares from the base's airports arrive over the next few minutes." });
      onPicked();
    } catch { toast({ kind: "danger", title: "Airports not saved", desc: "The server did not answer. Try again in a minute." }); }
    finally { setBusy(false); }
  };
  return html`<fieldset class="nm-base-airports" onChange=${change} disabled=${busy}>
    <legend class="label">Airports for ${plain(bp.name)}, within ${Math.round(bp.radius_km)} km</legend>
    ${bp.airports.map((a) => html`<label key=${a.iata} class="nm-base-ap"><input class="checkbox" type="checkbox" value=${a.iata} checked=${!!a.on} />
      <span><b>${plain(a.iata)}</b> ${plain(a.name)}<span class="nm-k">, ${a.km} km</span></span></label>`)}
  </fieldset>`;
}

function BaseSearch({ base, basePlace, onPicked, onClose }) {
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
      fetch("/api/nomad/airports?places=1&q=" + encodeURIComponent(term), { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : []))
        .then((r) => live && setRows(Array.isArray(r) ? r : []), () => live && setRows([]));
    }, 180);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const keyOf = (a) => (a.kind === "place" ? "place:" + a.id : a.iata);
  const choose = async (a) => {
    const place = a.kind === "place";
    if (place ? basePlace && basePlace.id === a.id : base && !basePlace && a.iata === base.iata) { onClose(); return; }
    setBusy(keyOf(a));
    try {
      await post("/api/nomad/base", place ? { place: a.id } : { iata: a.iata });
      toast({ kind: "ok", title: `Base changed to ${plain(place ? a.name : a.iata)}`, desc: "Fares from the new base arrive over the next few minutes." });
      onPicked();
    } catch {
      toast({ kind: "danger", title: "Base not changed", desc: "The server did not accept that base. Try another one." });
    } finally { setBusy(""); }
  };
  return html`<div class="card nm-base-card" onKeyDown=${(e) => e.key === "Escape" && onClose()}>
    <${Field} label="New base: a town or an airport" id="nm-base-q" hint="A town covers every airport with scheduled flights within 100 km. Fares for a new base arrive over the next few minutes.">
      <input class="input" id="nm-base-q" ref=${input} placeholder="Search by city, airport or code" autocomplete="off"
        value=${q} onInput=${(e) => setQ(e.currentTarget.value)} />
    <//>
    ${rows && (rows.length
      ? html`<div class="nm-options" role="listbox" aria-label="Airports">
          ${rows.map((a) => html`<button key=${keyOf(a)} type="button" role="option" aria-selected="false" class="menu-item" disabled=${!!busy} onClick=${() => choose(a)}>
            ${a.kind === "place"
              ? html`<span class="nm-opt-text">${plain(a.name)}, ${plain(a.country_name)}</span><span class="nm-opt-meta num">${busy === keyOf(a) ? "Saving" : a.airports.slice(0, 3).map(plain).join(" ") + (a.airports.length > 3 ? " +" : "")}</span>`
              : html`<span class="nm-opt-text">${plain(a.city)}, ${plain(a.name)}</span><span class="nm-opt-meta num">${busy === keyOf(a) ? "Saving" : plain(a.iata)}</span>`}
          </button>`)}
        </div>`
      : html`<p class="nm-d-sub">No towns or airports match.</p>`)}
    ${basePlace && html`<${BaseAirports} bp=${basePlace} onPicked=${onPicked} />`}
    <div class="nm-base-foot"><${Button} kind="tertiary" size="sm" onClick=${onClose}>Close<//></div>
  </div>`;
}

/* ---- travellers: who is going and on which passports (nomad setting `travellers`) ---- */
function TravellersEdit({ party, onSaved, onClose }) {
  const [rows, setRows] = useState(() => party.map((p) => ({ name: p.name || "", passports: (p.passports || []).join(", ") })));
  const [busy, setBusy] = useState(false);
  const set = (i, k, v) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const save = async (e) => {
    e.preventDefault();
    const out = rows.map((r) => ({ name: r.name.trim(), passports: r.passports.split(/[\s,;\/]+/).map((c) => c.trim().toUpperCase()).filter(Boolean) }));
    if (out.some((r) => !r.passports.length)) { toast({ kind: "danger", title: "Travellers not saved", desc: "Give every traveller at least one passport." }); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/nomad/settings", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ travellers: out }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast({ kind: "danger", title: "Travellers not saved", desc: plain(typeof j.detail === "string" ? j.detail : "The server did not accept them. Check the passport codes.") }); return; }
      const saved = j.travellers || out;
      toast({ kind: "ok", title: "Travellers saved", desc: partyLabel(saved) + "." });
      onSaved(saved);
    } catch { toast({ kind: "danger", title: "Travellers not saved", desc: "The server did not answer. Try again in a minute." }); }
    finally { setBusy(false); }
  };
  return html`<form class="card nm-base-card nm-party" onSubmit=${save} onKeyDown=${(e) => e.key === "Escape" && onClose()} novalidate>
    ${rows.map((r, i) => html`<div key=${i} class="nm-party-row">
      <${Field} label="Name" id=${`nm-pn-${i}`}>
        <input class="input" id=${`nm-pn-${i}`} value=${r.name} placeholder=${`Traveller ${i + 1}`} maxlength="40" onInput=${(e) => set(i, "name", e.currentTarget.value)} />
      <//>
      <${Field} label="Passports" id=${`nm-pp-${i}`}>
        <input class="input" id=${`nm-pp-${i}`} value=${r.passports} placeholder="GB" autocapitalize="characters" spellcheck="false" onInput=${(e) => set(i, "passports", e.currentTarget.value)} />
      <//>
      <${Button} kind="tertiary" size="sm" disabled=${rows.length < 2} onClick=${() => setRows((x) => x.filter((_, j) => j !== i))}>Remove<//>
    </div>`)}
    <span class="hint">Passports as two-letter country codes, comma separated, for example GB, IE.</span>
    <div class="nm-base-foot nm-party-foot">
      <${Button} kind="tertiary" size="sm" disabled=${rows.length >= 12} onClick=${() => setRows((x) => x.concat({ name: "", passports: "" }))}>Add traveller<//>
      <span class="nm-party-end">
        <${Button} kind="tertiary" size="sm" onClick=${onClose}>Close<//>
        <button class="btn btn-primary btn-sm" type="submit" disabled=${busy}>Save travellers</button>
      </span>
    </div>
  </form>`;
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
  const [editParty, setEditParty] = useState(false);
  const [partySaved, setPartySaved] = useState(null);
  const party = partySaved || partyOf(raw.settings);
  const adults = party.length;
  const [layers, setLayers] = useState(null);
  const [layer, setLayer] = useState(null);
  const [, setLinksReady] = useState(!!window.NomadLinks);
  useEffect(() => { loadLinks(raw.static_v).then(() => setLinksReady(!!window.NomadLinks)); }, []);
  useEffect(() => {
    getJson("/api/nomad/layers").then((l) => setLayers((Array.isArray(l) ? l : []).filter((x) => x && x.readable)), () => setLayers([]));
  }, []);
  const [animate, setAnimate] = useState(false);
  const [viewRaw, setViewRaw] = useState(() => { try { return JSON.parse(localStorage.getItem("nm-view")) || {}; } catch { return {}; } });
  const setView = (patch) => setViewRaw((cur) => {
    const v = { ...cur, ...patch };
    try { localStorage.setItem("nm-view", JSON.stringify({ mode: v.mode, date: v.date })); } catch {}
    return v;
  });
  const saveT = useRef(0);
  const pane = useRef(null);

  const data = useMemo(() => ({
    ...raw, cities: raw.cities || [], deals: raw.deals || [], missed: raw.missed || [], settings: raw.settings || {}, animateArcs: animate,
  }), [raw]);
  const grid = raw.climate && raw.climate.grid;
  const air = raw.climate && raw.climate.air;
  const [clim, setClim] = useState(null);
  useEffect(() => {
    fetch("/api/nomad/climatology", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then(setClim, () => {});
  }, []);
  /* a month click: the 15th of its next occurrence (this month means today) */
  const setMonth = (i) => {
    const now = new Date();
    if (i === now.getMonth()) { setView({ date: null }); return; }
    const y = now.getFullYear() + (i < now.getMonth() ? 1 : 0);
    setView({ date: `${y}-${String(i + 1).padStart(2, "0")}-15` });
  };
  const today = new Date().toISOString().slice(0, 10);
  const tripDate = viewRaw.date && viewRaw.date > today ? viewRaw.date : null;
  const modeOk = (m) => MODES.some(([x]) => x === m) || (typeof m === "string" && m.startsWith("layer:") && (layers == null || layers.some((l) => "layer:" + l.name === m)));
  const view = useMemo(() => ({ mode: modeOk(viewRaw.mode) ? viewRaw.mode : "cost", date: tripDate, ...resolveDate(tripDate, grid, air), grid, air, clim }), [viewRaw.mode, tripDate, grid, air, clim, layers]);
  /* the chosen layer's rows; visa depends on the party */
  const partyKey = JSON.stringify(party);
  useEffect(() => {
    if (!view.mode.startsWith("layer:")) { setLayer(null); return; }
    const name = view.mode.slice(6);
    let live = true;
    setLayer(null);
    (name === "visa" ? visaFor(party) : name === "flixbus" ? flixFor() : layerFor(name)).then((d) => live && setLayer(d), () => live && setLayer({ name, byIso: {}, failed: true }));
    return () => { live = false; };
  }, [view.mode, partyKey, raw]);
  /* fares near the trip date replace the "cheapest any time" fare */
  const [near, setNear] = useState(null);
  useEffect(() => {
    if (!tripDate) { setNear(null); return; }
    let live = true;
    fetch(`/api/nomad/fares_near?date=${tripDate}`, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((j) => live && setNear(j), () => live && setNear(null));
    return () => { live = false; };
  }, [tripDate]);
  const shown = useMemo(() => (!near ? data : { ...data, cities: data.cities.map((c) => ({ ...c, best_fare: near.cities[c.id] || null })) }), [data, near]);

  /* every town with scheduled flights, compact rows from /api/nomad/places */
  const [places, setPlaces] = useState(null);
  useEffect(() => {
    getJson("/api/nomad/places").then((d) => {
      const names = raw.country_names || {};
      setPlaces(d.places.map((r) => { const p = Object.fromEntries(d.fields.map((f, i) => [f, r[i]])); p.country_name = names[p.country] || p.country; return p; }));
    }, () => {});
  }, []);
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
    const list = h.kind === "city" ? data.cities : h.kind === "deal" ? data.deals.concat(data.missed) : [];
    const item = list.find((x) => x.id === h.id) || h.item;
    if (item) { setCur({ kind: h.kind, id: h.id, item }); setFocusOn({ lon: item.lon, lat: item.lat }); }
  }, [data]);
  /* keep the open item current across refreshes */
  const live = cur && ((cur.kind === "city" ? shown.cities : cur.kind === "deal" ? data.deals.concat(data.missed) : []).find((x) => x.id === cur.id) || cur.item);
  const selected = useMemo(() => (cur ? { kind: cur.kind, id: cur.id } : null), [cur && cur.kind, cur && cur.id]);

  const b = data.base;
  const bp = data.base_place;
  const onBasePlace = async (p) => {
    try {
      await post("/api/nomad/base", { place: p.id });
      toast({ kind: "ok", title: `Base changed to ${plain(p.name)}`, desc: "Fares from the base's airports arrive over the next few minutes." });
      changed();
    } catch { toast({ kind: "danger", title: "Base not changed", desc: "The server did not accept that town. Try another one." }); }
  };
  const u = data.updated || {};
  const stamp = [u.fares, u.fx, u.ppp].filter(Boolean).sort().pop();
  const baseText = bp ? `${plain(bp.name)}, ${bp.airports.filter((a) => a.on).map((a) => plain(a.iata)).join(" ")}` : b ? `${plain(b.city)}, ${plain(b.iata)}` : "not set";
  const sub = `Base ${baseText}. ${partyLabel(party).replace(/^./, (c) => c.toUpperCase())}. ${stamp ? "Updated " + ago(stamp) + "." : "Not updated yet."}`;
  const deals = useMemo(() => data.deals.slice().sort((a, c) => (c.score || 0) - (a.score || 0)), [data.deals]);
  const missed = useMemo(() => data.missed.slice().sort((a, c) => String(c.gone_at).localeCompare(String(a.gone_at))), [data.missed]);

  const changed = () => {
    setPicking(false);
    setCur(null);
    setAnimate(true);
    state.reload();
  };
  useEffect(() => {
    const f = bp || b;
    if (animate && f) { setFocusOn({ lon: f.lon, lat: f.lat }); setAnimate(false); }
  }, [b && b.iata, bp && bp.id, bp && bp.airports.map((a) => a.on).join()]);

  return html`
    <${PageHead} title="Nomad" sub=${sub}>
      <a class="btn btn-secondary btn-sm" href="/plans"><i class="ph ph-path nm-ic" aria-hidden="true"></i>Plans</a>
      <${Button} kind="secondary" size="sm" onClick=${() => setPicking((p) => !p)} aria-expanded=${picking ? "true" : "false"}><i class="ph ph-airplane-takeoff nm-ic" aria-hidden="true"></i>Change base<//>
      <${Button} kind="secondary" size="sm" onClick=${() => { setEditParty((p) => !p); setPicking(false); }} aria-expanded=${editParty ? "true" : "false"}><i class="ph ph-users nm-ic" aria-hidden="true"></i>Edit travellers<//>
    <//>
    ${picking && html`<${BaseSearch} base=${b} basePlace=${bp} onPicked=${changed} onClose=${() => setPicking(false)} />`}
    ${editParty && html`<${TravellersEdit} party=${party} onSaved=${(t) => { setPartySaved(t); setEditParty(false); }} onClose=${() => setEditParty(false)} />`}
    <div class="nm-app">
      <div class="nm-stage-wrap">
        <${OverlayBar} view=${view} setView=${setView} layers=${layers || []} />
        <${Globe} data=${data} selected=${selected} focusOn=${focusOn} onPick=${onPick} view=${view} layer=${layer} party=${party} places=${places} />
      </div>
      <aside class="card nm-pane" ref=${pane}>
        ${live && html`<${Detail} cur=${{ ...cur, item: live }} data=${shown} view=${view} setMonth=${setMonth} monthly=${monthly} adults=${adults} onBasePlace=${onBasePlace} onOpenDeal=${(d) => open("deal", d)} onBack=${() => setCur(null)} />`}
        <div class="nm-lists" hidden=${!!live}>
          <${Tabs} tabs=${TABS} value=${tab} onChange=${setTab} />
          <div class="nm-panel" id="nm-p-deals" role="tabpanel" aria-labelledby="nm-t-deals" hidden=${tab !== "deals"}>
            ${deals.length ? html`<${DealRows} deals=${deals} cityOf=${cityOf} adults=${adults} label="Deals" onOpen=${(d) => open("deal", d)} />`
              : html`<${Empty} title="No deals yet" desc="Fares from your base are still being collected. Deals show here once prices are known." />`}
          </div>
          <div class="nm-panel" id="nm-p-missed" role="tabpanel" aria-labelledby="nm-t-missed" hidden=${tab !== "missed"}>
            ${missed.length ? html`<${DealRows} deals=${missed} cityOf=${cityOf} missed label="Missed deals" onOpen=${(d) => open("deal", d)} />`
              : html`<${Empty} title="No missed deals" desc="Deals that sell out or end show here." />`}
          </div>
          <div class="nm-panel" id="nm-p-costs" role="tabpanel" aria-labelledby="nm-t-costs" hidden=${tab !== "costs"}>
            <${Costs} cities=${shown.cities} tripDate=${tripDate} budget=${budget} setBudget=${setBudget} monthly=${monthly} onOpen=${(c) => open("city", c)} />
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
