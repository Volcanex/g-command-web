"""The Inbox panel. Its id stays "tickets": the dash layouts and the apps name it."""
from core.panels import builder
from core.panels.helpers import chip, encoded, plain, rel

LIMIT = 20
TONES = {"blocker": "danger", "critical": "danger", "major": "warn"}


def _link(item):
    url = item.get("url") or ""
    if url.startswith("/") and not url.startswith("//"):
        return url
    # Clients follow command paths only, so an outside link opens its row on /inbox.
    return "/inbox?item=" + encoded(item.get("key") or "")


@builder("tickets")
def build(ctx):
    data = ctx.get("/api/inbox") or {}
    items = data.get("items") or []
    failed = [s.get("label") or name for name, s in (data.get("sources") or {}).items() if not s.get("ok", True)]
    meta = f"{len(items)} open"
    if not items and not failed:
        return {"meta": meta, "state": "empty", "message": "Nothing in the inbox."}
    ordered = [i for i in items if i.get("from_person")] + [i for i in items if not i.get("from_person")]
    rows = []
    for item in ordered[:LIMIT]:
        severity = str(item.get("severity") or "")
        row = {"id": str(item.get("key") or ""), "title": plain(item.get("title") or ""),
               "detail": plain(item.get("project") or ""), "trail": chip(rel(item.get("created"), ctx.now), "muted"),
               "link": _link(item)}
        if severity:
            row["lead"] = chip(severity[:1].upper() + severity[1:], TONES.get(severity, "plain"), True)
        if item.get("from_person"):
            row["marks"] = [chip("", "accent", icon="user", tip="From " + plain(item.get("by") or "a person"))]
        rows.append(row)
    blocks = [{"type": "rows", "empty": "Nothing in the inbox.", "rows": rows}]
    if failed:
        blocks.append({"type": "line", "items": [chip(", ".join(failed) + " did not answer", "muted")]})
    return {"meta": meta, "blocks": blocks}
