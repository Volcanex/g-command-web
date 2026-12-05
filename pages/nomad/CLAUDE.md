# nomad

nomad drawn in Command at `/nomad` (a Life tab after Pulse): a globe of nomad
cities coloured by living cost against the pound, cheap-flight arcs from the
base, and the Deals, Missed and Living costs tabs. nomad keeps running as its
own service (unit `nomad`, port 8186, repo `/home/gabriel/nomad`) and owns
every fare, rate and price level; this page renders what it returns.

## Data flow

```
app.js -> /api/nomad/<path>             pages/nomad/api.py, this site's gate
       -> $NOMAD_URL/api/nomad/<path>   nomad, loopback, its admin cookie added here
app.js -> /api/nomad/static/<file>   -> $NOMAD_URL/static/<file>
```

Routes used: `GET state`, `GET airports?q=`, `POST base {iata}`,
`POST settings {uk_monthly_gbp}`. The contract is nomad's (its CLAUDE.md).

## Gotchas

- **The cookie is signed in server-side.** `api.py` checks `cookie_ok`
  first, then sends nomad's admin cookie (`NOMAD_COOKIE_VALUE`, from
  `/etc/g-secrets/nomad-admin.env` via the `zz-nomad.conf` drop-in) on the
  upstream call. The value never reaches the browser. Without it every call
  answers 503.
- **Static comes through the proxy.** d3, topojson, the coastlines and
  `globe.js` load from `/api/nomad/static/...`, the one copy nomad ships.
  Do not copy the globe into this repo; change it in nomad. `app.js` loads it
  with `loadScript` and drives `window.NomadGlobe(canvas, opts)`
  (`setLand`, `setBorders`, `setData`, `focus`, `select`, `stopIdle`).
- **Globe colours are tokens.** globe.js reads `--chart-3/4/5` (the cost
  ramp), `--chart-1` (deals) and the surface greys, and re-reads them on a
  theme change.
- **Tabs are kit markup with Preact state.** The costs table carries
  `data-sort-init` so g-ui's sortable never reorders rows Preact owns.
- **Old links.** `nomad.gabrielpenman.com` 301s page loads here; its `/api/`
  and `/static/` keep answering for scripts.
- **Phone.** Under 860px the globe sits on top (44dvh) and the pane follows
  in the page scroll.
