"""nomad proxy, mounted at /api/nomad.

The /nomad page is nomad drawn here (living costs against the pound and flight
deals on a globe). nomad keeps its own process, collectors and data (unit
`nomad`, port 8186 on this host); this router forwards `/api/nomad/<path>` to
its `/api/nomad/<path>` over loopback (and `/api/nomad/static/<file>` to its
`/static/<file>`, and `/api/nomad/layers[/<name>]` to its `/api/layers[/<name>]`, and
`/api/nomad/trips[/...]` to its `/api/trips[/...]` for the /plans page and the Plans panel,
and `/api/nomad/plan` to its `/api/plan` (New plan), so the
globe script, d3 and the coastlines load same-origin from the one copy nomad
ships) behind this site gate, signing in for the visitor server-side, so the
secret never reaches the client and a paired app needs only this site token.

Upstream auth lives in one place, `_upstream_auth()`: nomad's service Bearer
token when NOMAD_TOKEN is set, else nomad's admin cookie.

Env:
  NOMAD_URL           upstream base, default http://127.0.0.1:8186
  NOMAD_COOKIE        nomad cookie name, default nomad_admin
  NOMAD_TOKEN         nomad service Bearer token for Command; wins when set
  NOMAD_COOKIE_VALUE  nomad ADMIN_COOKIE_VALUE, the fallback
  both from /etc/g-secrets/nomad-admin.env (the zz-nomad.conf drop-in)
"""
from __future__ import annotations

import os

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from core.auth import cookie_ok

router = APIRouter(tags=["nomad"])

_DROP = {"content-length", "content-encoding", "transfer-encoding", "connection", "set-cookie"}


def _base() -> str:
    return (os.environ.get("NOMAD_URL") or "http://127.0.0.1:8186").rstrip("/")


def _upstream_auth() -> dict:
    """The one place Command signs in to nomad: httpx client kwargs.
    NOMAD_TOKEN (a service Bearer token) wins; else nomad's admin cookie."""
    if token := os.environ.get("NOMAD_TOKEN", ""):
        return {"headers": {"authorization": f"Bearer {token}"}}
    value = os.environ.get("NOMAD_COOKIE_VALUE", "")
    if not value:
        raise HTTPException(503, "NOMAD_TOKEN or NOMAD_COOKIE_VALUE must be set for g-command")
    return {"cookies": {os.environ.get("NOMAD_COOKIE", "nomad_admin"): value}}


@router.api_route("/{path:path}", methods=["GET", "POST", "PATCH", "DELETE"])
async def forward(path: str, request: Request):
    if not cookie_ok(request.cookies):
        raise HTTPException(401, "admin only")
    if ".." in path.split("/"):
        raise HTTPException(400, "bad path")
    headers = {}
    if ctype := request.headers.get("content-type"):
        headers["content-type"] = ctype
    try:
        async with httpx.AsyncClient(timeout=30, **_upstream_auth()) as c:
            if path.startswith("static/"):
                target = f"{_base()}/{path}"
            elif path.split("/")[0] in ("layers", "trips", "plan"):
                target = f"{_base()}/api/{path}"  # nomad's /api/layers (visa, fcdo, ...), /api/trips and /api/plan
            else:
                target = f"{_base()}/api/nomad/{path}"
            up = await c.request(request.method, target,
                                 params=dict(request.query_params),
                                 content=await request.body(), headers=headers)
    except httpx.HTTPError as exc:
        return JSONResponse({"detail": f"nomad is not answering ({type(exc).__name__})"}, 502)
    out = {k: v for k, v in up.headers.items() if k.lower() not in _DROP}
    return Response(up.content, status_code=up.status_code, headers=out)
