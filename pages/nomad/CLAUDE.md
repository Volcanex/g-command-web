# nomad

nomad drawn in Command at `/nomad` (a Life tab after Pulse): a globe of nomad
cities coloured by living cost against the pound, cheap-flight arcs from the
base, visa and UK FCDO layers for the travellers, and the Deals, Missed and
Living costs tabs. nomad keeps running as its
own service (unit `nomad`, port 8186, repo `/home/gabriel/nomad`) and owns
every fare, rate and price level; this page renders what it returns.

## Data flow

```
app.js -> /api/nomad/<path>             pages/nomad/api.py, this site's gate
       -> $NOMAD_URL/api/nomad/<path>   nomad, loopback, its admin cookie added here
app.js -> /api/nomad/static/<file>   -> $NOMAD_URL/static/<file>
app.js -> /api/nomad/layers[/<name>] -> $NOMAD_URL/api/layers[/<name>]
```

Routes used: `GET state`, `GET airports?q=`, `POST base {iata}`,
`POST settings {uk_monthly_gbp}` and `{travellers}`, `GET climatology` (once, lazily),
`GET fares_near?date=` (when a trip date is set), and nomad's layer API:
`GET layers`, `GET layers/visa?passports=GB,IE`, `GET layers/<name>`.
The contract is nomad's (its CLAUDE.md).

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
- **Two front ends.** `nomad.gabrielpenman.com` is nomad's own page again
  (behind its own login), not a redirect here. This page keeps its extra
  views (temperature, comfort, air, the trip date) and shares nomad's
  modules rather than forking them: `globe.js` and `links.js` both load
  from `/api/nomad/static/app/`. When nomad's page gains a feature, port the
  rendering here and keep the logic in nomad's modules.
- **Phone.** Under 860px the globe sits on top (44dvh) and the pane follows
  in the page scroll.

## Overlays and the trip date

- The bar above the globe picks what colours it: Cost and Currency fill
  countries (`setCountries`), Temperature, Comfort and Air shade the sphere
  from a grid (`setOverlay`). The key sits top left inside the stage.
- The trip date resolves in `resolveDate`: inside the 7-day forecast it is
  that day; further out it is that month's climate normals (NASA POWER);
  air quality has 5 days and says so past that. Fares switch to
  `fares_near`. Mode and date persist in localStorage `nm-view`.
- Comfort is the Holiday Climate Index: Urban (nomad's `nomad/hci.py`); the
  city pane re-derives the four sub-ratings to say why a month scores what
  it does. Keep the JS tables in step with nomad's.
- A selected city draws a cost flower on the globe, one petal per ICP
  category in the pane's order; the pane shows the same as bars.

## Travellers, layers and Check on links

- Travellers are nomad's setting `travellers` (`[{name, passports: [iso2]}]`),
  read from `state.settings` and saved by `POST settings {travellers}`.
  The header sub line names the party; Edit travellers opens the editor.
- The overlay bar lists every readable layer from `/api/layers` after the
  five built-in views. Visa and UK FCDO have their own colours; any other
  layer fills the countries its rows name by `iso2` or `dest`. They draw
  with globe.js `setOverlay({mode: "layer", fill})`, keyed through
  `state.iso_numeric`. Visa is per person (`layers/visa?passports=`); the
  party's option is the worst of each person's best, as on nomad's page.
  A UK FCDO country click opens its GOV.UK page (globe `onCountry`).
- "Check on" links (Kayak, Google Flights, Hostelworld, Booking.com,
  Airbnb) come from nomad's `links.js` (`window.NomadLinks`), sized for
  the party. Deal rows show quiet flight links; the detail shows buttons
  for the flight and for stays.
