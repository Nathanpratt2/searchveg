#!/usr/bin/env python3
"""
Auto-post new items from SearchVeg RSS feeds to Bluesky and Mastodon.
Uses only Python's standard library (zero pip dependencies).

Environment variables:
  BLUESKY_HANDLE         e.g. searchveg.bsky.social
  BLUESKY_APP_PASSWORD   Bluesky App Password (Settings -> Privacy and security -> App passwords)
  MASTODON_INSTANCE      e.g. https://mastodon.social
  MASTODON_ACCESS_TOKEN  Mastodon access token (Preferences -> Development -> New Application)
"""

import html
import json
import os
import re
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

FEEDS = [
    ("https://searchveg.com/feed.xml", "#vegan #plantbased #veganrecipes"),
    ("https://searchveg.com/watch/feed.xml", "#vegan #plantbased #veganfood"),
]
STATE_FILE = "posted_guids.json"
MAX_POSTS_PER_RUN = 3


def strip_html(text: str) -> str:
    if not text:
        return ""
    cleaned = re.sub(r"<[^>]+>", " ", html.unescape(text))
    return re.sub(r"\s+", " ", cleaned).strip()


def load_state() -> set[str]:
    if not os.path.exists(STATE_FILE):
        return set()
    with open(STATE_FILE, "r", encoding="utf-8") as f:
        return set(json.load(f))


def save_state(guids: set[str]) -> None:
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(sorted(guids)[-500:], f, indent=2)


def fetch_feed(url: str) -> list[dict]:
    req = urllib.request.Request(url, headers={"User-Agent": "SearchVeg-RSS-Bot/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        root = ET.fromstring(resp.read())

    items = []
    for item in root.findall(".//item"):
        title = strip_html(item.findtext("title", ""))
        link = (item.findtext("link", "") or "").strip()
        guid = (item.findtext("guid", "") or link).strip()
        desc = strip_html(item.findtext("description", ""))[:180]
        if title and link:
            items.append({"guid": guid, "title": title, "link": link, "desc": desc})
    return items


def http_json(url: str, payload: dict, headers: dict | None = None) -> dict:
    data = json.dumps(payload).encode("utf-8")
    req_headers = {"Content-Type": "application/json", "User-Agent": "SearchVeg-RSS-Bot/1.0"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=data, headers=req_headers, method="POST")
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def build_bluesky_facets(text: str, link: str) -> list[dict]:
    facets = []
    # Link facet
    idx = text.find(link)
    if idx != -1:
        b_start = len(text[:idx].encode("utf-8"))
        b_end = b_start + len(link.encode("utf-8"))
        facets.append({
            "index": {"byteStart": b_start, "byteEnd": b_end},
            "features": [{"$type": "app.bsky.richtext.facet#link", "uri": link}],
        })
    # Hashtag facets
    for m in re.finditer(r"#([A-Za-z0-9_]+)", text):
        b_start = len(text[:m.start()].encode("utf-8"))
        b_end = len(text[:m.end()].encode("utf-8"))
        facets.append({
            "index": {"byteStart": b_start, "byteEnd": b_end},
            "features": [{"$type": "app.bsky.richtext.facet#tag", "tag": m.group(1)}],
        })
    return facets


def create_bluesky_session(handle: str, password: str) -> dict:
    return http_json(
        "https://bsky.social/xrpc/com.atproto.server.createSession",
        {"identifier": handle, "password": password},
    )


def post_bluesky(session: dict, title: str, link: str, desc: str, tags: str) -> None:
    text = f"{title}\n\n{link}\n\n{tags}"
    if len(text) > 300:
        max_title = max(10, 300 - len(f"\n\n{link}\n\n{tags}") - 1)
        text = f"{title[:max_title]}…\n\n{link}\n\n{tags}"

    record = {
        "$type": "app.bsky.feed.post",
        "text": text,
        "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "facets": build_bluesky_facets(text, link),
        "embed": {
            "$type": "app.bsky.embed.external",
            "external": {
                "uri": link,
                "title": title[:100],
                "description": desc or "100% vegan recipes on SearchVeg",
            },
        },
    }
    http_json(
        "https://bsky.social/xrpc/com.atproto.repo.createRecord",
        {"repo": session["did"], "collection": "app.bsky.feed.post", "record": record},
        headers={"Authorization": f"Bearer {session['accessJwt']}"},
    )


def post_mastodon(instance: str, token: str, title: str, link: str, tags: str) -> None:
    base = instance.rstrip("/")
    status = f"{title}\n\n{link}\n\n{tags}"[:500]
    http_json(
        f"{base}/api/v1/statuses",
        {"status": status, "visibility": "public"},
        headers={"Authorization": f"Bearer {token}"},
    )


def main() -> None:
    bsky_handle = os.getenv("BLUESKY_HANDLE", "").strip()
    bsky_pass = os.getenv("BLUESKY_APP_PASSWORD", "").strip()
    masto_inst = os.getenv("MASTODON_INSTANCE", "").strip()
    masto_token = os.getenv("MASTODON_ACCESS_TOKEN", "").strip()

    has_bsky = bool(bsky_handle and bsky_pass)
    has_masto = bool(masto_inst and masto_token)

    if not has_bsky and not has_masto:
        print("No Bluesky or Mastodon credentials configured; skipping without modifying posted_guids.json.")
        return

    bsky_session = None
    if has_bsky:
        try:
            bsky_session = create_bluesky_session(bsky_handle, bsky_pass)
        except Exception as e:
            print(f"[Bluesky] Auth failed: {e}")

    if not bsky_session and not has_masto:
        print("No active social target available; exiting without modifying posted_guids.json.")
        return

    seen = load_state()
    first_run = not os.path.exists(STATE_FILE)
    posted_count = 0
    state_changed = False

    try:
        for feed_url, tags in FEEDS:
            try:
                items = fetch_feed(feed_url)
            except Exception as e:
                print(f"Failed to fetch {feed_url}: {e}")
                continue

            # On first run, seed older items and only post the newest 1 per feed
            if first_run and len(items) > 1:
                for old in items[1:]:
                    seen.add(old["guid"])
                state_changed = True
                items = items[:1]

            for item in reversed(items):
                if item["guid"] in seen:
                    continue
                if posted_count >= MAX_POSTS_PER_RUN:
                    break

                posted_any = False
                if bsky_session:
                    try:
                        post_bluesky(bsky_session, item["title"], item["link"], item["desc"], tags)
                        print(f"[Bluesky] Posted: {item['title']}")
                        posted_any = True
                    except Exception as e:
                        print(f"[Bluesky] Failed to post '{item['title']}': {e}")

                if has_masto:
                    try:
                        post_mastodon(masto_inst, masto_token, item["title"], item["link"], tags)
                        print(f"[Mastodon] Posted: {item['title']}")
                        posted_any = True
                    except Exception as e:
                        print(f"[Mastodon] Failed to post '{item['title']}': {e}")

                if posted_any:
                    seen.add(item["guid"])
                    posted_count += 1
                    state_changed = True
    finally:
        if state_changed:
            save_state(seen)

    print(f"Done. Posted {posted_count} new item(s).")


if __name__ == "__main__":
    main()
