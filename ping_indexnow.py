#!/usr/bin/env python3
"""
SearchVeg IndexNow Submitter
Submits newly published Watch Short & hub URLs to the IndexNow API
(Bing, DuckDuckGo, Yandex, Naver, Seznam) immediately after daily deploy.
"""

import json
import os
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
HOST = "searchveg.com"
KEY_FILE = os.path.join(ROOT, "indexnow-key.txt")
QUEUE_FILE = os.path.join(ROOT, "indexnow_queue.json")
INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow"
MAX_URLS = 500


def load_key() -> str:
    env_key = (os.environ.get("INDEXNOW_KEY") or "").strip()
    if env_key:
        return env_key
    if os.path.exists(KEY_FILE):
        with open(KEY_FILE, "r", encoding="utf-8") as f:
            return f.read().strip()
    return ""


def collect_urls(cli_args: list[str]) -> list[str]:
    urls: list[str] = []
    if cli_args:
        urls.extend(cli_args)
    elif os.path.exists(QUEUE_FILE):
        try:
            with open(QUEUE_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            urls.extend(data.get("urls") or [])
        except Exception:
            pass

    cleaned = []
    seen = set()
    for u in urls:
        u = str(u or "").strip()
        if u.startswith(f"https://{HOST}/") and u not in seen:
            seen.add(u)
            cleaned.append(u)
    return cleaned[:MAX_URLS]


def submit_indexnow(urls: list[str], dry_run: bool = False) -> int:
    key = load_key()
    if not key:
        print("IndexNow skipped: missing indexnow-key.txt / INDEXNOW_KEY")
        return 0
    if not urls:
        print("IndexNow skipped: no newly published URLs to submit")
        return 0

    payload = {
        "host": HOST,
        "key": key,
        "keyLocation": f"https://{HOST}/indexnow-key.txt",
        "urlList": urls,
    }
    if dry_run:
        print(f"IndexNow dry-run ready: {len(urls)} URLs (keyLocation: {payload['keyLocation']})")
        return 0

    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        INDEXNOW_ENDPOINT,
        data=body,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "SearchVeg-IndexNow/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            print(f"✓ IndexNow submitted {len(urls)} URLs (HTTP {resp.status})")
            return 0
    except urllib.error.HTTPError as e:
        print(f"⚠️ IndexNow HTTP {e.code}: {e.reason}")
        return 0
    except Exception as e:
        print(f"⚠️ IndexNow request warning: {e}")
        return 0


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--dry-run"]
    dry_run = "--dry-run" in sys.argv[1:]
    urls = collect_urls(args)
    return submit_indexnow(urls, dry_run=dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
