# plans

`/plans` and `/plans/<id>` (and `/plans/new`): nomad's saved trips, the list
and the trip page (editable request, rerun, delete, ranked plans, route map),
every trip including the ones agents make. A Life tab beside Nomad, linked
from the Nomad page head.

- **nomad's code, not a copy.** `content.html` loads nomad's
  `static/app/plans.js` and `plans.css` (and d3, topojson) through
  `/api/nomad/static/`. Change the page in nomad.
- **The shim.** plans.js names nomad's root paths (`/api/trips`,
  `/static/vendor/...`). An inline script in `content.html` wraps
  `window.fetch` to send those through `/api/nomad/trips` and
  `/api/nomad/static/` before plans.js loads. Its own links (`/plans`,
  `/plans/<id>`) work as they are: the server's tree-walk fallback serves
  `output/plans.html` for `/plans/<id>`, and plans.js reads the id from
  `location.pathname`.
- **Auth.** `pages/nomad/api.py` proxies `/api/nomad/trips*` (GET, POST,
  PATCH, DELETE) to nomad's `/api/trips*`, signing in server-side through
  `_upstream_auth()`. Trips made here are `created_by` whatever client
  nomad maps that credential to.
