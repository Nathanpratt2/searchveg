#!/usr/bin/env python3
"""
Generate a Pinterest Bulk Create Pins CSV from SearchVeg's RSS feed.

Usage:
  python3 pinterest_bulk_csv.py
  python3 pinterest_bulk_csv.py --feed https://searchveg.com/feed.xml --board "Vegan Recipes" --days 30
  python3 pinterest_bulk_csv.py --feed feed.xml --out pinterest_bulk_pins.csv

Upload the resulting CSV in Pinterest Business -> Settings -> Import content -> Upload .csv or .txt file.
"""

import argparse
import csv
import html
import re
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

NS = {
    "media": "http://search.yahoo.com/mrss/",
    "content": "http://purl.org/rss/1.0/modules/content/",
}


def strip_html(text: str) -> str:
    if not text:
        return ""
    cleaned = re.sub(r"<[^>]+>", " ", html.unescape(text))
    return re.sub(r"\s+", " ", cleaned).strip()


def extract_image(item: ET.Element, raw_desc: str) -> str:
    enclosure = item.find("enclosure")
    if enclosure is not None and enclosure.attrib.get("url"):
        return enclosure.attrib["url"]

    media_content = item.find("media:content", NS)
    if media_content is not None and media_content.attrib.get("url"):
        return media_content.attrib["url"]

    media_thumb = item.find("media:thumbnail", NS)
    if media_thumb is not None and media_thumb.attrib.get("url"):
        return media_thumb.attrib["url"]

    img_match = re.search(r'<img[^>]+src=["\']([^"\']+)["\']', raw_desc or "", re.I)
    if img_match:
        return img_match.group(1)

    return ""


def fetch_xml(source: str) -> bytes:
    if source.startswith(("http://", "https://")):
        req = urllib.request.Request(source, headers={"User-Agent": "SearchVeg-Pinterest-CSV/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.read()
    with open(source, "rb") as f:
        return f.read()


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert RSS feed to Pinterest Bulk Create Pins CSV.")
    parser.add_argument("--feed", default="https://searchveg.com/feed.xml", help="RSS feed URL or local file path")
    parser.add_argument("--board", default="Vegan Recipes", help="Exact Pinterest board name")
    parser.add_argument("--days", type=int, default=30, help="Spread pins over N days (max 30 for Pinterest)")
    parser.add_argument("--limit", type=int, default=200, help="Max pins per CSV (Pinterest cap is 200)")
    parser.add_argument("--keywords", default="vegan recipes, plant based, veganuary, easy vegan", help="Comma-separated keywords")
    parser.add_argument("--fallback-image", default="", help="Optional fallback image URL if an RSS item lacks an image")
    parser.add_argument("--out", default="pinterest_bulk_pins.csv", help="Output CSV path")
    args = parser.parse_args()

    xml_bytes = fetch_xml(args.feed)
    root = ET.fromstring(xml_bytes)
    items = root.findall(".//item")

    days = max(1, min(args.days, 30))
    limit = max(1, min(args.limit, 200))
    now = datetime.now(timezone.utc) + timedelta(hours=2)

    rows = []
    for idx, item in enumerate(items):
        if len(rows) >= limit:
            break

        title = strip_html(item.findtext("title", ""))[:100]
        link = (item.findtext("link", "") or "").strip()
        raw_desc = item.findtext("description", "") or item.findtext("content:encoded", "", NS) or ""
        desc = strip_html(raw_desc)[:500]
        media_url = extract_image(item, raw_desc) or args.fallback_image

        if not title or not link or not media_url:
            continue

        # Distribute evenly across the next `days` days (ISO 8601 UTC)
        offset_hours = int((idx * days * 24) / max(1, min(len(items), limit)))
        publish_dt = (now + timedelta(hours=offset_hours)).strftime("%Y-%m-%dT%H:%M:%S")

        rows.append({
            "Title": title,
            "Media URL": media_url,
            "Pinterest board": args.board,
            "Thumbnail": "",
            "Description": desc or f"{title} — find more 100% vegan recipes on SearchVeg.",
            "Link": link,
            "Publish date": publish_dt,
            "Keywords": args.keywords,
        })

    fieldnames = [
        "Title",
        "Media URL",
        "Pinterest board",
        "Thumbnail",
        "Description",
        "Link",
        "Publish date",
        "Keywords",
    ]
    with open(args.out, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)

    print(f"Wrote {len(rows)} pins to {args.out}")


if __name__ == "__main__":
    main()
