#!/usr/bin/env python3
"""
SearchVeg Watch — Free Daily YouTube Shorts Aggregator (Zero API Key)
Fetches UUSH Shorts-only Atom feeds from verified 100%-vegan recipe channels,
filters out non-recipe clips, resolves written recipe links via a 3-tier waterfall
(description URL -> fuzzy match against SearchVeg's data.json -> creator hub),
classifies categories using taxonomy.json, and writes interleaved videos.json.
"""

import json
import math
import os
import re
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape as xml_escape
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from email.utils import format_datetime

try:
    from recipe_classifier import detect_non_vegan_pivot_text
except Exception:
    def detect_non_vegan_pivot_text(title="", summary=""):
        return []

ROOT = os.path.dirname(os.path.abspath(__file__))
CHANNELS_FILE = os.path.join(ROOT, "shorts_channels.json")
TAXONOMY_FILE = os.path.join(ROOT, "taxonomy.json")
DATA_FILE = os.path.join(ROOT, "data.json")
VEGAN_AUDIT_FILE = os.path.join(ROOT, ".vegan_audit.json")
OUTPUT_FILE = os.path.join(ROOT, "videos.json")
OUTPUT_INITIAL_FILE = os.path.join(ROOT, "videos-initial.json")
VIDEO_SITEMAP_FILE = os.path.join(ROOT, "video-sitemap.xml")
WATCH_FEED_FILE = os.path.join(ROOT, "watch", "feed.xml")
INDEXNOW_QUEUE_FILE = os.path.join(ROOT, "indexnow_queue.json")

MAX_VIDEOS = 3600
INITIAL_VIDEOS = 30
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36"
}

ATOM_NS = {
    "atom": "http://www.w3.org/2005/Atom",
    "yt": "http://www.youtube.com/xml/schemas/2015",
    "media": "http://search.yahoo.com/mrss/",
}

# DO NOT ADD BACK: Creators/channels permanently excluded from Watch Shorts videos.
# High Carb Hannah (@HighCarbHannah / UCs1uwp7bB1J_3r5xN2ioL_w) is intentionally excluded
# from Watch videos because her Shorts feed contains many weight-loss/postpartum vlogs;
# her written blog recipes in data.json / creators/high-carb-hannah/ remain intentionally included.
EXCLUDED_SHORTS_CHANNEL_IDS = {
    "UCs1uwp7bB1J_3r5xN2ioL_w",  # High Carb Hannah (keep written recipes, exclude videos)
}
EXCLUDED_SHORTS_HANDLES = {
    "@highcarbhannah",
}
EXCLUDED_SHORTS_CREATORS = {
    "high carb hannah",
    "high-carb-hannah",
}


def is_excluded_shorts_entry(
    channel_id: str = "",
    handle: str = "",
    creator: str = "",
    creator_slug: str = "",
) -> bool:
    cid = (channel_id or "").strip()
    h = (handle or "").strip().lower()
    c = (creator or "").strip().lower()
    slug = (creator_slug or "").strip().lower()
    return (
        cid in EXCLUDED_SHORTS_CHANNEL_IDS
        or h in EXCLUDED_SHORTS_HANDLES
        or c in EXCLUDED_SHORTS_CREATORS
        or slug in EXCLUDED_SHORTS_CREATORS
    )


def load_quarantined_blogs(audit_path: str = VEGAN_AUDIT_FILE) -> set[str]:
    """Loads lowercased blogger names quarantined in .vegan_audit.json (pauses future Shorts ingestion only)."""
    if not os.path.exists(audit_path):
        return set()
    try:
        with open(audit_path, "r", encoding="utf-8") as f:
            payload = json.load(f)
        bloggers = payload.get("bloggers") if isinstance(payload, dict) else {}
        if not isinstance(bloggers, dict):
            return set()
        return {
            str(bname).strip().lower()
            for bname, info in bloggers.items()
            if isinstance(info, dict) and info.get("quarantined")
        }
    except Exception:
        return set()


def is_quarantined_shorts_channel(channel: dict, quarantined_blogs: set[str]) -> bool:
    if not quarantined_blogs:
        return False
    names = {
        str(channel.get("blog_name") or "").strip().lower(),
        str(channel.get("name") or "").strip().lower(),
    }
    names.discard("")
    return any(n in quarantined_blogs for n in names)

# Skip obvious non-recipe shorts (vlogs, promos, giveaways, commentary, date-only uploads)
NON_RECIPE_PATTERNS = [
    r"\bgiveaway\b",
    r"\bbook tour\b",
    r"\bpre-?order my book\b",
    r"\bcookbook is (?:here|out|now)\b",
    r"\bautographed copies\b",
    r"\blivestream\b",
    r"\bpodcast\b",
    r"\bunboxing\b",
    r"\bmerch\b",
    r"\bhouse tour\b",
    r"\bkitchen tour\b",
    r"\bq\s*&\s*a\b",
    r"\bannouncement\b",
    r"\bbehind the scenes\b",
    r"\bthank you for \d+[km]?\b",
    r"\bsubscribe\b",
    r"\bsponsor(?:ed)?\b",
    r"\bin real life\b",
    r"\btravel with me\b",
    r"\bbook thailand\b",
    r"\bputting on red lips\b",
    r"\bmy heart goes out\b",
    r"\bgo back to korea\b",
    r"\btrump\b",
    r"\banti-aapi\b",
    r"\bwerbung\b",
    r"\banzeige\b",
    r"\bvegan food app\b",
    r"\bstole my heart\b",
    r"\bwhere was i for the last\b",
    r"\bit[’']s officially here\b",
    r"\bdiesel is up\b",
    r"\blast chance to (?:book|get)\b",
    r"\bis veganism over\b",
    r"\bwhy are so many vegan creators\b",
    r"\bgoing back to eating meat\b",
    r"\blab-grown meat\b",
    r"\bmental health\b",
    r"\bworking out\b",
    r"\bwhat[’']s in my gym bag\b",
    r"\bon sale now\b",
    r"\bmeal prep trick\b",
    r"\bstops your vegetables from rotting\b",
    r"\bvlog\b",
    r"\bday in the life\b",
    r"\bkitchen gifts?\b",
    r"\bgift guide\b",
    r"\bprint my first cookbook\b",
    r"\bvegan cookbooks? for christmas\b",
    r"\ba sharp knife\b",
    r"\bcoffee scale\b",
    r"\bquit juicing\b",
    r"\bmy first veggie garden\b",
    r"\binstant pot out of the box\b",
    r"\bfrozen meal secret\b",
    r"\brest in peace\b",
    r"\bpolitical ad\b",
    r"\btrauma\b",
    r"\bloses her husband\b",
    r"\beconomic crisis\b",
    r"\bmurder inspired\b",
    r"\baccept compliments\b",
    r"\boverstimulated\b",
    r"\bcan[’']t get anything done\b",
    r"\bfood poisoning\b",
    r"\bcarbs are not the enemy\b",
    r"\bfor an in-depth look at your health\b",
    r"\btasting menu in\b",
    r"\bvegans in lisbon\b",
    r"\beat at this restaurant\b",
    r"\bflavor test\b",
    r"\bwhy white tempeh is a scam\b",
    r"\bdanger zone of making\b",
    r"\bcut onions without tears\b",
    r"\broutine was destroying\b",
    r"\btravel breakfast tips\b",
    r"\bif gluttony is a sin\b",
    r"\bthreats are not protected\b",
    r"\bcome with me to a 100% vegan cafe\b",
    r"\bfood guilt\b",
    r"\bonly red flag\b",
    r"\bcan never go vegan\b",
    r"\b30 snacks a day\b",
    r"^\s*(?:\d{1,2}\s+)?(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:,?\s*\d{4})?\s*$",
    r"^\s*\d{1,2}\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{4}\s*$",
]
NON_RECIPE_RE = re.compile("|".join(NON_RECIPE_PATTERNS), re.IGNORECASE)

# Link shorteners that often wrap a creator's actual recipe blog post (resolved safely via HEAD redirect)
SHORTENER_DOMAINS = {
    "bit.ly",
    "tinyurl.com",
    "goo.gl",
    "geni.us",
    "ow.ly",
    "rb.gy",
    "rebrand.ly",
    "shorturl.at",
    "buff.ly",
    "t.co",
}

# Domains that are NOT recipe articles when scanning descriptions
IGNORED_URL_DOMAINS = {
    "youtube.com",
    "youtu.be",
    "instagram.com",
    "tiktok.com",
    "facebook.com",
    "fb.com",
    "twitter.com",
    "x.com",
    "pinterest.com",
    "threads.net",
    "amazon.com",
    "amzn.to",
    "amzn.eu",
    "a.co",
    "shopmy.us",
    "ltk.app",
    "rstyle.me",
    "linktr.ee",
    "beacons.ai",
    "stan.store",
    "patreon.com",
    "ko-fi.com",
    "buymeacoffee.com",
    "spotify.com",
    "apple.com",
    "apple.co",
    "apps.apple.com",
    "play.google.com",
    "howl.me",
    "go.magik.ly",
    "shareasale.com",
    "substack.com",
    "mailchi.mp",
    "convertkit.com",
    "flodesk.com",
    "vimeo.com",
    "trovatrip.com",
    "thegetawayco.com",
    "talkshop.live",
}

IGNORED_PATH_HINTS = (
    "/shop",
    "/store",
    "/merch",
    "/book",
    "/cookbook",
    "/course",
    "/newsletter",
    "/subscribe",
    "/about",
    "/contact",
    "/privacy",
    "/app",
    "/links",
    "/products/",
    "/foodproducts",
    "/vegan-trips",
    "/trips",
)

STOPWORDS = {
    "vegan", "plant", "based", "plantbased", "recipe", "recipes", "easy", "best",
    "the", "and", "with", "for", "from", "this", "that", "your", "you", "how",
    "make", "made", "quick", "simple", "healthy", "delicious", "amazing", "yummy",
    "shorts", "short", "food", "cooking", "cook", "kitchen", "homemade", "style",
    "ever", "will", "love", "need", "try", "must", "only", "just", "minutes",
    "minute", "min", "mins", "high", "protein", "dinner", "lunch", "breakfast",
    "snack", "dessert", "meal", "prep", "bowl", "one", "pot", "pan", "super",
    "creamy", "crispy", "cheesy", "spicy", "sweet", "savory", "dairy", "free",
    "gluten", "oil", "no", "bake", "baked", "roasted", "fried", "grilled", "air",
    "fryer", "ep", "episode", "part", "day", "week", "ideas", "idea", "hack",
}

URL_RE = re.compile(r"https?://[^\s<>\"')\]}]+", re.IGNORECASE)
NOTE_BOILERPLATE_RE = re.compile(
    r"(?:subscribe|follow me|instagram|tiktok|pinterest|facebook|twitter|threads|"
    r"my cookbook|pre-?order|amazon|affiliate|shop my|discount code|coupon|"
    r"business inquiries|email me|link in bio|comment .* for|music by|"
    r"filmed on|camera gear|check out my|full recipe (?:is )?(?:on|at|in|here|below|linked)|"
    r"get the recipe|written recipe|grab the recipe|find the recipe|"
    r"recipe link|free ebook|newsletter|patreon|merch|watch full video)",
    re.IGNORECASE,
)
MEASURE_OR_ING_RE = re.compile(
    r"(?:^\s*[-•*▪▫✓✔▸▹➤\d]|"
    r"\b(?:\d+\s*/\s*\d+|\d+(?:\.\d+)?)\s*(?:cup|cups|tbsp|tsp|tablespoon|teaspoon|oz|ounce|lb|lbs|g|kg|ml|l|clove|cloves|can|cans|pinch|dash|bunch|slice|slices|stalk|stalks|head|medium|large|small)\b|"
    r"\b(?:ingredients?|instructions?|directions?|method|for the sauce|for the marinade|for the dressing|to serve|topping|toppings)\s*:)",
    re.IGNORECASE,
)


def extract_recipe_notes(description: str) -> list[str]:
    """Extract clean ingredient or quick-step lines when a creator pastes recipe details in the description."""
    if not description:
        return []
    raw_lines = [ln.strip() for ln in description.replace("\r\n", "\n").split("\n")]
    cleaned_lines = []
    has_structured_recipe = False

    for ln in raw_lines:
        if not ln:
            continue
        # Remove URLs and inline hashtags
        txt = URL_RE.sub("", ln)
        txt = re.sub(r"(?:^|\s)#[\w-]+", "", txt).strip()
        txt = re.sub(r"\s+", " ", txt).strip(" -–—|:•")
        if len(txt) < 3 or len(txt) > 140:
            continue
        if NOTE_BOILERPLATE_RE.search(txt):
            continue
        if MEASURE_OR_ING_RE.search(ln):
            has_structured_recipe = True
            cleaned_lines.append(txt)
        elif has_structured_recipe and len(cleaned_lines) < 10 and not txt.endswith("?"):
            cleaned_lines.append(txt)
        if len(cleaned_lines) >= 10:
            break

    if has_structured_recipe and len(cleaned_lines) >= 2:
        return cleaned_lines[:10]
    return []


def clean_description_for_matching(description: str) -> str:
    """Return first ~420 chars of non-boilerplate description text for Tier-2 recipe fuzzy matching."""
    if not description:
        return ""
    kept = []
    for ln in description.replace("\r\n", "\n").split("\n"):
        txt = URL_RE.sub(" ", ln)
        txt = re.sub(r"(?:^|\s)#[\w-]+", " ", txt)
        txt = re.sub(r"\s+", " ", txt).strip()
        if not txt or NOTE_BOILERPLATE_RE.search(txt):
            continue
        kept.append(txt)
        if sum(len(x) for x in kept) >= 420:
            break
    return " ".join(kept)[:420]


def clean_title(raw: str) -> str:
    t = (raw or "").strip()
    # Strip hashtags like #shorts #vegan #plantbased
    t = re.sub(r"(?:^|\s)#[\w-]+", "", t)
    # Strip trailing pipes/dashes left over after stripping hashtags
    t = re.sub(r"\s*[\|•·–—-]\s*$", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t or (raw or "").strip()


def normalize_tokens(text: str) -> set[str]:
    words = re.findall(r"[a-z]{3,}", (text or "").lower())
    out = set()
    for w in words:
        if w in STOPWORDS:
            continue
        # Light plural stemming
        if len(w) > 4 and w.endswith("ies"):
            w = w[:-3] + "y"
        elif len(w) > 4 and w.endswith("es"):
            w = w[:-2]
        elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]
        if w not in STOPWORDS and len(w) >= 3:
            out.add(w)
    return out


def strip_tracking_params(url: str) -> str:
    url = re.sub(r"[\u200b-\u200f\u2060\ufeff]", "", url or "").strip().rstrip(".,;:!?")
    try:
        parsed = urllib.parse.urlsplit(url)
        qs = urllib.parse.parse_qsl(parsed.query, keep_blank_values=False)
        clean_qs = [
            (k, v)
            for k, v in qs
            if not k.lower().startswith(("utm_", "fbclid", "gclid", "mc_", "adt_", "ref"))
        ]
        return urllib.parse.urlunsplit(
            (parsed.scheme, parsed.netloc, parsed.path, urllib.parse.urlencode(clean_qs), "")
        )
    except Exception:
        return url


_SHORTENER_CACHE: dict[str, str | None] = {}


def resolve_shortener_url(url: str) -> str | None:
    """Safely resolve a link shortener redirect via HEAD (fallback GET) to recover recipe blog URLs."""
    if url in _SHORTENER_CACHE:
        return _SHORTENER_CACHE[url]
    resolved = None
    for method in ("HEAD", "GET"):
        try:
            req = urllib.request.Request(url, method=method, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=5) as resp:
                final_url = resp.geturl()
                if final_url and final_url.startswith(("http://", "https://")):
                    resolved = strip_tracking_params(final_url)
                    break
        except Exception:
            continue
    _SHORTENER_CACHE[url] = resolved
    return resolved


def strip_www(host: str | None) -> str:
    h = (host or "").strip().lower()
    return h[4:] if h.startswith("www.") else h


def extract_description_recipe_url(description: str, channel_domain: str | None) -> str | None:
    if not description:
        return None
    urls = URL_RE.findall(description)
    if not urls:
        return None

    domain_matches = []
    other_matches = []
    shortener_candidates = []
    target_dom = strip_www(channel_domain)

    def classify_candidate(candidate_url: str):
        try:
            parsed = urllib.parse.urlsplit(candidate_url)
        except Exception:
            return
        host = strip_www(parsed.netloc)
        path_low = (parsed.path or "/").lower()
        if not host or any(host == d or host.endswith("." + d) for d in IGNORED_URL_DOMAINS):
            return
        if any(host == d or host.endswith("." + d) for d in SHORTENER_DOMAINS):
            return
        if path_low in ("", "/"):
            return
        if any(path_low.startswith(h) or h in path_low for h in IGNORED_PATH_HINTS):
            return
        if target_dom and (host == target_dom or host.endswith("." + target_dom)):
            domain_matches.append(candidate_url)
        else:
            other_matches.append(candidate_url)

    for raw_url in urls:
        cleaned = strip_tracking_params(raw_url)
        try:
            parsed = urllib.parse.urlsplit(cleaned)
        except Exception:
            continue
        host = strip_www(parsed.netloc)
        if host and any(host == d or host.endswith("." + d) for d in SHORTENER_DOMAINS):
            if len(shortener_candidates) < 3:
                shortener_candidates.append(cleaned)
            continue
        classify_candidate(cleaned)

    if domain_matches:
        return domain_matches[0]

    # Only follow shortener redirects if we haven't already found a direct creator-domain recipe link
    for short_url in shortener_candidates:
        resolved = resolve_shortener_url(short_url)
        if resolved:
            classify_candidate(resolved)
        if domain_matches:
            return domain_matches[0]

    if other_matches:
        return other_matches[0]
    return None


def normalize_recipe_url(url: str) -> str:
    if not url:
        return ""
    u = url.strip().lower().split("#")[0].split("?")[0].rstrip("/")
    return re.sub(r"^https?://(?:www\.)?", "", u)


def build_recipe_index(data_path: str):
    """Index SearchVeg's existing recipes by domain, blog_name, and normalized URL."""
    by_domain: dict[str, list[tuple[set[str], str, str]]] = {}
    by_blog: dict[str, list[tuple[set[str], str, str]]] = {}
    by_url: dict[str, dict] = {}
    if not os.path.exists(data_path):
        return by_domain, by_blog, by_url
    try:
        with open(data_path, "r", encoding="utf-8") as f:
            recipes = json.load(f)
    except Exception:
        return by_domain, by_blog, by_url

    for r in recipes:
        link = r.get("link") or ""
        title = r.get("title") or ""
        blog = (r.get("blog_name") or "").lower().strip()
        if not link or not title:
            continue
        by_url[normalize_recipe_url(link)] = {
            "title": title,
            "m": int(r.get("m") or 0),
        }
        toks = normalize_tokens(title)
        if not toks:
            continue
        try:
            host = strip_www(urllib.parse.urlsplit(link).netloc)
        except Exception:
            host = ""
        item = (toks, link, title)
        if host:
            by_domain.setdefault(host, []).append(item)
        if blog:
            by_blog.setdefault(blog, []).append(item)
    return by_domain, by_blog, by_url


def fuzzy_match_recipe(
    title: str,
    description: str,
    channel: dict,
    by_domain: dict,
    by_blog: dict,
) -> str | None:
    title_tokens = normalize_tokens(title)
    desc_tokens = normalize_tokens(clean_description_for_matching(description)) if description else set()
    combined_tokens = title_tokens | desc_tokens
    if not combined_tokens:
        return None
    dom = strip_www(channel.get("domain"))
    blog = (channel.get("blog_name") or "").lower().strip()

    pool = []
    seen_links = set()
    if dom and dom in by_domain:
        for item in by_domain[dom]:
            if item[1] not in seen_links:
                pool.append(item)
                seen_links.add(item[1])
    if blog and blog in by_blog:
        for item in by_blog[blog]:
            if item[1] not in seen_links:
                pool.append(item)
                seen_links.add(item[1])
    if not pool:
        return None

    best_score = 0.0
    best_link = None
    for r_tokens, r_link, _ in pool:
        t_overlap = len(title_tokens & r_tokens) if title_tokens else 0
        c_overlap = len(combined_tokens & r_tokens)

        score = 0.0
        # Strong title-to-title match
        if len(title_tokens) >= 2 and t_overlap >= 2:
            score = max(
                score,
                (t_overlap / len(title_tokens)) * 0.65 + (t_overlap / len(r_tokens)) * 0.35,
            )
        # Single distinctive dish keyword in short title (e.g. "Tiramisu" or "Bolognese")
        elif len(title_tokens) == 1 and t_overlap == 1 and len(r_tokens) <= 2:
            tok = next(iter(title_tokens))
            if len(tok) >= 6:
                score = max(score, 0.56)

        # Title + description combined match (catches vague titles whose description names the dish)
        if c_overlap >= 2 and (t_overlap >= 1 or len(title_tokens) <= 2):
            denom = min(len(combined_tokens), max(len(title_tokens) + 4, 6))
            desc_score = (c_overlap / max(1, denom)) * 0.45 + (c_overlap / len(r_tokens)) * 0.55
            if t_overlap >= 1:
                desc_score += 0.08
            score = max(score, desc_score)

        if score > best_score:
            best_score = score
            best_link = r_link

    return best_link if best_score >= 0.52 else None


def _compile_word_list(words: list[str]) -> re.Pattern:
    cleaned = sorted({re.escape(w.strip().lower()) for w in words if w and w.strip()}, key=len, reverse=True)
    if not cleaned:
        return re.compile(r"(?!)")
    return re.compile(r"\b(?:" + "|".join(cleaned) + r")s?\b", re.IGNORECASE)


_CLASSIFIER_CACHE: dict[str, re.Pattern] = {}


def _get_classifier_patterns(taxonomy: dict) -> dict[str, re.Pattern]:
    if _CLASSIFIER_CACHE:
        return _CLASSIFIER_CACHE
    sweet_extra = [
        "tiramisu", "ferrero rocher", "baked oats", "overnight oats", "banana bread", "pumpkin bread",
        "zucchini bread", "buttercream", "icing", "ganache", "granola", "rice krispie", "cookie dough",
        "bliss ball", "energy ball", "protein ball", "peanut butter ball", "energy bite", "protein bite",
        "biscoff", "panqué de elote", "panque de elote", "french toast", "chia pudding", "nice cream",
        "milkshake", "cinnamon bun", "baked oatmeal", "apple crisp", "peach cobbler", "berry crisp",
        "sweet treat", "bakery", "chocolate bark", "chocolate nut bites", "chocolate bites",
        "peanut butter cup", "fudge", "baumstriezel", "sugar skull", "lemon curd", "custard",
        "freezie", "freezies", "popsicle", "ice pop",
    ]
    explicit_dessert_extra = [
        "tiramisu", "chocolate", "brownie", "cookie", "cheesecake", "buttercream", "frosting",
        "ice cream", "fudge", "truffle", "candy", "churro", "cinnamon roll", "gelato", "sorbet",
        "bakery", "baked oats", "overnight oats", "banana bread", "pumpkin bread", "biscoff",
        "ferrero rocher", "baumstriezel", "panqué de elote", "panque de elote",
        "peanut butter ball", "lemon curd", "custard", "freezie", "freezies", "popsicle", "ice pop",
    ]
    drink_words = [
        "coffee", "cold brew", "espresso", "latte", "matcha", "tea", "chai", "milk tea", "boba",
        "smoothie", "juice", "juicing", "margarita", "cocktail", "mocktail", "cider", "lemonade",
        "punch", "eggnog", "hot chocolate", "hot cocoa", "horchata", "holiday drink", "milkshake",
        "infused water",
    ]
    explicit_side_words = [
        "appetizer", "starter", "side dish", "thanksgiving side", "holiday side",
        "dinner roll", "bread roll", "garlic bread", "focaccia", "sourdough", "naan", "pita",
        "flatbread", "tortilla", "bagel", "biscuit", "bruschetta", "crostini",
        "puff pastry bites", "stuffed mushrooms", "cracker", "crackers", "chips", "popcorn",
        "trail mix", "mixed seeds", "toasted seeds", "pickled", "pickles", "kimchi", "sauerkraut",
        "mashed potato", "mashed sweet potato", "smashed brussels", "brussels sprouts", "hasselback",
        "potato stacks", "smashed potatoes", "marinated chickpeas", "marinated feta",
        "corn casserole", "green bean casserole", "greenbean casserole", "scarpaccia", "cheese log",
        "vegan brie", "blue cheese", "tofu feta", "tofu ricotta", "vegan ricotta", "instead of cream",
        "black sesame cheese", "roasted veggies", "roasted carrots", "harissa carrots", "roasties",
        "snacky",
    ]
    condiment_words = [
        "sauce", "gravy", "dip", "hummus", "toum", "dressing", "vinaigrette", "pesto", "salsa",
        "guacamole", "aioli", "mayo", "mayonnaise", "frosting", "buttercream", "walnut meat",
        "beyond beef", "whipped ricotta", "oat chia wraps", "vegan cheese", "curry paste",
    ]
    strong_meal_words = [
        "dinner", "lunch", "meal prep", "bento", "meal of the week", "holiday main", "happy meal",
        "soup", "stew", "chili", "chowder", "bisque", "gumbo", "minestrone", "menudo",
        "curry", "dal", "dahl", "daal", "masala", "tikka", "korma", "biryani", "paneer",
        "pasta", "spaghetti", "penne", "ziti", "rigatoni", "fettuccine", "lasagna", "ravioli",
        "gnocchi", "orzo", "carbonara", "alfredo", "bolognese", "ragu", "macaroni",
        "mac and cheese", "mac & cheese", "mac ‘n’ cheese", "mac n cheese", "noodle", "ramen",
        "udon", "pho", "pad thai", "yaki udon", "japchae", "lo mein", "chow mein",
        "stir fry", "stir-fry", "fried rice", "mushroom rice", "brothy rice", "dirty rice",
        "spanish rice", "jollof rice", "coconut rice", "tofu rice", "risotto", "paella", "tabbouleh",
        "taco", "burrito", "enchilada", "quesadilla", "fajita", "tostada", "arayes", "tamales",
        "empanada", "arepa", "nachos", "pizza", "calzone", "stromboli", "burger", "sliders",
        "sandwich", "panini", "gyro", "shawarma", "falafel", "meatball", "meatloaf", "lentil loaf",
        "nut roast", "wellington", "shepherd", "pot pie", "casserole", "stuffed shells",
        "stuffed peppers", "stuffed squash", "bulgogi", "nuggets", "wings", "tenders", "katsu",
        "schnitzel", "salisbury steak", "steak", "ribs", "dumpling", "gyoza", "bao", "pierogi",
        "sushi", "kimbap", "poke", "grain bowl", "rice bowl", "buddha bowl", "noodle bowl",
        "burrito bowl", "tofu bowl", "tempeh bowl", "chickpea bowl", "lentil bowl", "protein bowl",
        "quiche", "frittata", "omelet", "omelette", "tofu scramble", "scramble",
        "breakfast sandwich", "breakfast burrito", "shakshuka", "potato tortilla", "hot pockets",
        "arancini", "tofu turkey", "roast pork", "scallion pancake", "potato pancake", "savory pancake",
        "cold tofu", "orange tofu", "crispy garlic tofu", "sesame tofu", "kung pao tofu", "mapo tofu",
        "beans on toast", "cauliflower cheese", "stroganoff", "tetrazzini", "moussaka", "jambalaya",
        "salad", "eggplant parm", "eggplant parmesan", "chicken parm", "tofu parm",
        "pattie", "patties", "skewers", "skewer", "kebab", "kabob", "dinner breakfast", "potato dish",
    ]
    protein_words = list(taxonomy.get("PROTEIN_KEYWORDS", [])) + ["high protein", "high-protein"]

    _CLASSIFIER_CACHE["sweet"] = _compile_word_list(list(taxonomy.get("SWEET_KEYWORDS", [])) + sweet_extra)
    _CLASSIFIER_CACHE["explicit_dessert"] = _compile_word_list(list(taxonomy.get("EXPLICIT_DESSERT_KEYWORDS", [])) + explicit_dessert_extra)
    _CLASSIFIER_CACHE["explicit_dessert_ex"] = _compile_word_list(list(taxonomy.get("EXPLICIT_DESSERT_EXCEPTIONS", [])))
    _CLASSIFIER_CACHE["false_sweet"] = _compile_word_list(list(taxonomy.get("FALSE_SWEETS_IN_MEALS", [])))
    _CLASSIFIER_CACHE["strict_savory"] = _compile_word_list(list(taxonomy.get("STRICT_SAVORY", [])))
    _CLASSIFIER_CACHE["drink"] = _compile_word_list(drink_words)
    _CLASSIFIER_CACHE["side"] = _compile_word_list(explicit_side_words)
    _CLASSIFIER_CACHE["condiment"] = _compile_word_list(condiment_words)
    _CLASSIFIER_CACHE["meal"] = _compile_word_list(strong_meal_words)
    _CLASSIFIER_CACHE["protein"] = _compile_word_list(protein_words)
    return _CLASSIFIER_CACHE


_COMPOUND_HASHTAG_RE = re.compile(
    r"(plantbased|high|veganuary|vegan|easy|quick|protein|lunch|dinner|breakfast|meals?|snacks?|sweets?|desserts?|sandwich|kebab|doner|comfort|food|recipes?|share)",
    re.IGNORECASE,
)


def _expand_hashtag_text(text: str) -> str:
    tags = re.findall(r"#([a-zA-Z0-9]+)", text or "")
    if not tags:
        return ""
    expanded = []
    for tag in tags:
        spaced = _COMPOUND_HASHTAG_RE.sub(r" \1 ", tag)
        spaced = re.sub(r"\d+", " ", spaced)
        spaced = re.sub(r"\s+", " ", spaced).strip()
        if spaced:
            expanded.append(spaced)
    return " ".join(expanded)


def classify_video(
    title: str,
    description: str,
    taxonomy: dict,
    matched_recipe: dict | None = None,
) -> list[str]:
    """Classify Watch video categories accurately without defaulting unknowns into 'meal'."""
    rx = _get_classifier_patterns(taxonomy)
    t_low = (title or "").lower()
    r_title = ((matched_recipe or {}).get("title") or "").lower()
    t_expanded = _expand_hashtag_text(t_low) if "#" in t_low else ""
    t_comb = f"{t_low} {t_expanded} {r_title}".strip()
    d_clean = clean_description_for_matching(description)[:220].lower() if description else ""
    hay = f"{t_comb} {d_clean}".strip()

    is_drink = bool(rx["drink"].search(t_comb))
    has_sweet = bool(rx["sweet"].search(t_comb))
    is_explicit_dessert = bool(rx["explicit_dessert"].search(t_comb)) and not bool(rx["explicit_dessert_ex"].search(t_comb))
    is_false_sweet = bool(rx["false_sweet"].search(t_comb))
    is_strict_savory = bool(rx["strict_savory"].search(t_low))
    has_strong_meal = bool(rx["meal"].search(t_comb))
    is_explicit_side = bool(rx["side"].search(t_comb))
    is_condiment_word = bool(rx["condiment"].search(t_low))

    cats: list[str] = []
    # 1. Primary meal vs sweet vs drink vs snack/side disambiguation (never default unknowns to "meal")
    if is_drink and not has_strong_meal:
        cats.append("drink")
        if is_explicit_dessert:
            cats.append("sweet")
    elif is_explicit_dessert and not is_strict_savory:
        cats.append("sweet")
    elif has_sweet and not has_strong_meal and not is_false_sweet and not is_strict_savory:
        cats.append("sweet")
    elif is_explicit_side:
        cats.append("snack")
    elif is_condiment_word and not has_strong_meal:
        cats.append("snack")
    elif has_strong_meal:
        if re.search(r"\bcurry paste\b", t_low) and not re.search(r"\b(soup|noodle|curry\b(?!\s+paste)|rice|bowl|pasta|tofu)\b", t_low):
            cats.append("snack")
        elif re.search(r"\b(sauce|gravy|dip|dressing|icing|curry paste)\s*$", t_low) and not re.search(
            r"\b(pasta|noodle|steak|burger|tofu|soup|curry|bowl|rice)\b", t_low
        ):
            cats.append("snack")
        else:
            cats.append("meal")
    elif matched_recipe and (matched_recipe.get("m", 0) & 2) and not is_strict_savory:
        cats.append("sweet")
    elif matched_recipe and (matched_recipe.get("m", 0) & 1) and not is_explicit_side and not is_condiment_word and not is_drink:
        if rx["meal"].search(r_title):
            cats.append("meal")
        else:
            cats.append("snack")
    elif (
        d_clean
        and not is_explicit_side
        and not is_condiment_word
        and not is_drink
        and not has_sweet
        and not re.search(r"\b(?:what i eat|wieiad|stretch|snacks? a day|simple is best)\b", t_low)
        and re.search(
            r"\b(?:soup|stew|chili|curry|pasta|lasagna|risotto|ramen|noodles?|tacos?|burrito|enchilada|quesadilla|burger|sandwich|wellington|meatloaf|casserole|bolognese|gnocchi|stroganoff|pad thai)\b",
            d_clean,
        )
    ):
        cats.append("meal")
    else:
        cats.append("snack")

    # 2. Secondary nutritional/speed tags
    if rx["protein"].search(hay) or (matched_recipe and (matched_recipe.get("m", 0) & 4)) or re.search(r"\b[2-6]\d\s*g\s*protein\b", hay):
        cats.append("protein")

    if any(k in hay for k in ("5 minute", "5-minute", "10 minute", "10-minute", "15 minute", "15-minute", "20 minute", "20-minute", "quick", "3 ingredient", "3-ingredient", "4 ingredient", "5 ingredient", "easy")):
        cats.append("quick")

    travel_kws = taxonomy.get("TRAVEL_KEYWORDS", [])
    travel_excludes = taxonomy.get("TRAVEL_EXCLUDE_KEYWORDS", [])
    if (matched_recipe and (matched_recipe.get("m", 0) & 1024)) or (
        travel_kws
        and any(k in t_comb for k in travel_kws)
        and not any(ex in t_comb for ex in travel_excludes)
    ):
        cats.append("travel")

    return cats or ["snack"]


def build_food_signal_keywords(taxonomy: dict) -> list[str]:
    kws: set[str] = {
        "recipe", "recipes", "homemade", "what i eat", "wieiad", "meal prep",
        "stir fry", "stir-fry", "air fryer", "one pot", "one-pot", "sheet pan",
        "overnight oats", "oatmeal", "smoothie", "tofu", "tempeh", "seitan",
        "lentil", "chickpea", "hummus", "falafel", "tahini", "miso", "kimchi",
        "ramen", "noodle", "pasta", "risotto", "gnocchi", "lasagna", "curry",
        "soup", "stew", "chili", "salad", "sandwich", "burger", "taco", "burrito",
        "quesadilla", "pizza", "bread", "focaccia", "sourdough", "bagel", "muffin",
        "pancake", "waffle", "brownie", "cookie", "cake", "pie", "tart", "cheesecake",
        "tiramisu", "fudge", "pudding", "ice cream", "chocolate", "caramel", "cheese",
        "sauce", "gravy", "dip", "salsa", "guacamole", "dressing", "butter", "cream",
        "bacon", "sausage", "steak", "ribs", "wings", "nuggets", "dumpling", "bao",
        "avocado", "mushroom", "potato", "sweet potato", "cauliflower", "broccoli",
        "zucchini", "eggplant", "spinach", "kale", "tomato", "garlic", "lemon",
        "banana", "apple", "blueberry", "strawberry", "pumpkin", "squash", "coconut",
        "peanut", "almond", "cashew", "walnut", "oats", "quinoa", "rice", "beans",
    }
    for field in ("MEAL_KEYWORDS", "SWEET_KEYWORDS", "PROTEIN_KEYWORDS", "SNACK_SIDE_DRINK_KEYWORDS"):
        for item in taxonomy.get(field, []) or []:
            k = str(item or "").strip().lower()
            if len(k) >= 3:
                kws.add(k)
    for arr in (taxonomy.get("CUISINE_KEYWORDS") or {}).values():
        for item in arr or []:
            k = str(item or "").strip().lower()
            if len(k) >= 3:
                kws.add(k)
    return sorted(kws, key=len, reverse=True)


def has_recipe_title_signal(title: str, food_keywords: list[str]) -> bool:
    t_low = (title or "").lower()
    if not t_low:
        return False
    return any(re.search(rf"\b{re.escape(k)}s?\b", t_low) for k in food_keywords)


def check_embeddable(video_id: str) -> bool | None:
    """Return True if embeddable, False if definitively blocked/missing (401/403/404), None if transient/429."""
    url = f"https://www.youtube.com/oembed?url=https://www.youtube.com/shorts/{video_id}&format=json"
    for attempt in range(2):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=6) as resp:
                return resp.status == 200
        except urllib.error.HTTPError as err:
            if err.code in (401, 403, 404):
                return False
            if err.code == 429 and attempt == 0:
                time.sleep(0.8)
                continue
            return None
        except Exception:
            if attempt == 0:
                time.sleep(0.4)
                continue
            return None
    return None


def check_oar2_available(video_id: str) -> bool | None:
    """Return True if vertical 9:16 oar2.jpg poster exists, False on 404/410, None on transient errors."""
    url = f"https://i.ytimg.com/vi/{video_id}/oar2.jpg"
    try:
        req = urllib.request.Request(url, method="HEAD", headers=HEADERS)
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status == 200
    except urllib.error.HTTPError as err:
        if err.code in (404, 410):
            return False
        return None
    except Exception:
        return None


def fetch_channel_avatar(channel: dict) -> tuple[str | None, bool]:
    """Fetch crisp YouTube channel avatar via og:image and size down to 176px for fast loading."""
    handle = channel.get("handle")
    cid = channel.get("channel_id")
    url = f"https://www.youtube.com/{handle}" if handle else f"https://www.youtube.com/channel/{cid}"
    try:
        req = urllib.request.Request(
            url,
            headers={**HEADERS, "Accept-Language": "en-US,en;q=0.9"},
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            html = resp.read().decode("utf-8", errors="ignore")
        m = re.search(r'<meta\s+property="og:image"\s+content="([^"]+)"', html)
        if not m:
            return None, False
        img_url = m.group(1).strip()
        if "yt3.googleusercontent.com" in img_url or "yt3.ggpht.com" in img_url:
            img_url = re.sub(r"=s\d+-", "=s176-", img_url)
            return img_url, False
    except urllib.error.HTTPError as err:
        return None, err.code == 429
    except Exception:
        return None, False
    return None, False


_COMPACT_VIEWS_RE = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(thousand|million|billion|[kmb])?\s*views?\b",
    re.IGNORECASE,
)


def parse_compact_views(text: str) -> int:
    """Parse YouTube compact view counts ('290K views', '1.4M views', '290 thousand views', 'No views')."""
    s = str(text or "").strip()
    if not s or "no views" in s.lower():
        return 0
    m = _COMPACT_VIEWS_RE.search(s)
    if m:
        num_str = m.group(1).replace(",", "")
        try:
            val = float(num_str)
        except ValueError:
            return 0
        unit = (m.group(2) or "").lower()
        mult = 1
        if unit in ("k", "thousand"):
            mult = 1_000
        elif unit in ("m", "million"):
            mult = 1_000_000
        elif unit in ("b", "billion"):
            mult = 1_000_000_000
        return max(0, int(round(val * mult)))
    digits = re.sub(r"[^\d]", "", s)
    if digits and s.replace(",", "").isdigit():
        return max(0, int(digits))
    return 0


def _clamp_float(val: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, float(val)))


def compute_video_popularity_scores(videos: list[dict]) -> int:
    """Compute a backend-only normalized popularity score (`pop` in [0.0, 1.0]) per video.

    Combines:
      - Global reach (log-scaled YouTube views)
      - Creator-relative breakout performance (views vs creator median so smaller channels' hits shine)
      - Audience love rate (like-to-view ratio when RSS likes are available)
      - First-party SearchVeg engagement (`trending_score` from recipe_interactions)
    Returns count of videos with a computed `pop` score.
    """
    creator_views: dict[str, list[int]] = {}
    all_views: list[int] = []

    for v in videos:
        views = int(v.get("views") or 0)
        if views > 0:
            all_views.append(views)
            creator = v.get("creator") or ""
            if creator:
                creator_views.setdefault(creator, []).append(views)

    global_median = float(statistics.median(all_views)) if all_views else 15000.0
    if global_median <= 0:
        global_median = 15000.0

    creator_baselines: dict[str, float] = {}
    for creator, vlist in creator_views.items():
        c_med = float(statistics.median(vlist))
        n = len(vlist)
        if n >= 3:
            creator_baselines[creator] = max(c_med, 500.0)
        else:
            # Blend sparse creator samples toward global median to avoid noisy outliers
            blended = ((n * c_med) + ((3 - n) * global_median)) / 3.0
            creator_baselines[creator] = max(blended, 500.0)

    scored_count = 0
    for v in videos:
        views = int(v.get("views") or 0)
        likes = int(v.get("likes") or 0)
        ts = float(v.get("trending_score") or 0.0)

        if views > 0:
            v["views"] = views
        else:
            v.pop("views", None)
        if likes > 0:
            v["likes"] = likes
        else:
            v.pop("likes", None)

        yt_score: float | None = None
        if views > 0:
            global_reach = _clamp_float((math.log10(views + 1) - 3.0) / 3.2, 0.0, 1.0)
            baseline = creator_baselines.get(v.get("creator") or "", global_median)
            rel_ratio = max(views / max(baseline, 500.0), 0.125)
            creator_rel = _clamp_float(0.5 + 0.35 * math.log2(rel_ratio), 0.0, 1.0)

            if likes > 0 and views >= 500:
                like_rate = likes / views
                like_quality = _clamp_float((like_rate - 0.01) / 0.055, 0.0, 1.0)
                yt_score = 0.45 * global_reach + 0.40 * creator_rel + 0.15 * like_quality
            else:
                yt_score = 0.52 * global_reach + 0.48 * creator_rel
        elif likes > 0:
            yt_score = _clamp_float((math.log10(likes + 1) - 1.3) / 2.7, 0.0, 1.0)

        sv_score = _clamp_float(ts / 12.0, 0.0, 1.0) if ts > 0 else None

        if yt_score is not None and sv_score is not None:
            pop = _clamp_float(0.68 * yt_score + 0.32 * sv_score + (0.06 if sv_score > 0.25 else 0.0), 0.0, 1.0)
        elif yt_score is not None:
            pop = yt_score
        elif sv_score is not None:
            pop = sv_score
        else:
            pop = None

        if pop is not None:
            v["pop"] = round(pop, 3)
            scored_count += 1
        else:
            v.pop("pop", None)

    return scored_count


def _extract_shorts_tab_models(node, out: list[tuple[str, str, int]]) -> None:
    if isinstance(node, dict):
        if "shortsLockupViewModel" in node:
            vm = node["shortsLockupViewModel"] or {}
            vid = (
                vm.get("onTap", {})
                .get("innertubeCommand", {})
                .get("reelWatchEndpoint", {})
                .get("videoId")
            )
            overlay = vm.get("overlayMetadata", {}) or {}
            title = (
                overlay.get("primaryText", {}).get("content")
                or vm.get("accessibilityText")
                or ""
            )
            parts = overlay.get("secondRow", {}).get("metadataParts", []) or []
            views_texts = [
                str(p.get("text", {}).get("content") or "")
                for p in parts
                if isinstance(p, dict)
            ]
            views_texts.append(str(vm.get("accessibilityText") or ""))
            tab_views = 0
            for vt in views_texts:
                parsed = parse_compact_views(vt)
                if parsed > 0:
                    tab_views = parsed
                    break
            if vid and title:
                out.append((str(vid).strip(), str(title).strip(), tab_views))
            return
        for val in node.values():
            _extract_shorts_tab_models(val, out)
    elif isinstance(node, list):
        for val in node:
            _extract_shorts_tab_models(val, out)


def fetch_channel_shorts_tab(channel: dict) -> tuple[list[dict], bool]:
    """Fetch up to ~48 recent Shorts directly from a channel's /shorts tab HTML."""
    cid = channel.get("channel_id", "")
    if not cid.startswith("UC"):
        return [], False
    url = f"https://www.youtube.com/channel/{cid}/shorts"
    try:
        req = urllib.request.Request(
            url,
            headers={**HEADERS, "Accept-Language": "en-US,en;q=0.9"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            html = resp.read().decode("utf-8", errors="ignore")
    except urllib.error.HTTPError as err:
        return [], err.code == 429
    except Exception:
        return [], False

    m = re.search(r"var ytInitialData = (\{.*?\});</script>", html)
    if not m:
        return [], False
    try:
        data = json.loads(m.group(1))
    except Exception:
        return [], False

    pairs: list[tuple[str, str, int]] = []
    _extract_shorts_tab_models(data, pairs)

    items = []
    seen_vids: set[str] = set()
    for vid, raw_title, tab_views in pairs:
        if not vid or vid in seen_vids or not raw_title:
            continue
        seen_vids.add(vid)
        if NON_RECIPE_RE.search(raw_title) or detect_non_vegan_pivot_text(raw_title, ""):
            continue
        title = clean_title(raw_title)
        if len(title) < 4:
            continue
        item = {
            "id": vid,
            "title": title,
            "description": "",
            "published": "",
            "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            "channel": channel,
            "source": "tab",
        }
        if tab_views > 0:
            item["views"] = tab_views
        items.append(item)
    return items, False


def fetch_channel_shorts(channel: dict) -> list[dict]:
    cid = channel.get("channel_id", "")
    if not cid.startswith("UC"):
        return []
    uush = "UUSH" + cid[2:]
    rss_url = f"https://www.youtube.com/feeds/videos.xml?playlist_id={uush}"
    try:
        req = urllib.request.Request(rss_url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=10) as resp:
            xml_text = resp.read().decode("utf-8", errors="ignore")
        root = ET.fromstring(xml_text)
    except Exception:
        return []

    items = []
    for entry in root.findall("atom:entry", ATOM_NS):
        vid_el = entry.find("yt:videoId", ATOM_NS)
        title_el = entry.find("atom:title", ATOM_NS)
        pub_el = entry.find("atom:published", ATOM_NS)
        media_group = entry.find("media:group", ATOM_NS)
        desc_el = media_group.find("media:description", ATOM_NS) if media_group is not None else None
        thumb_el = media_group.find("media:thumbnail", ATOM_NS) if media_group is not None else None
        community_el = media_group.find("media:community", ATOM_NS) if media_group is not None else None
        stats_el = community_el.find("media:statistics", ATOM_NS) if community_el is not None else None
        rating_el = community_el.find("media:starRating", ATOM_NS) if community_el is not None else None

        vid = (vid_el.text or "").strip() if vid_el is not None else ""
        raw_title = (title_el.text or "").strip() if title_el is not None else ""
        published = (pub_el.text or "").strip() if pub_el is not None else ""
        desc = (desc_el.text or "").strip() if desc_el is not None else ""
        if not vid or not raw_title:
            continue

        if NON_RECIPE_RE.search(raw_title) or detect_non_vegan_pivot_text(raw_title, desc[:600]):
            continue

        title = clean_title(raw_title)
        if len(title) < 4:
            continue

        views = 0
        likes = 0
        if stats_el is not None:
            try:
                views = max(0, int(stats_el.attrib.get("views") or 0))
            except (TypeError, ValueError):
                views = 0
        if rating_el is not None:
            try:
                likes = max(0, int(rating_el.attrib.get("count") or 0))
            except (TypeError, ValueError):
                likes = 0

        thumb = (
            thumb_el.attrib.get("url")
            if thumb_el is not None and thumb_el.attrib.get("url")
            else f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
        )
        item = {
            "id": vid,
            "title": title,
            "description": desc,
            "published": published,
            "thumb": thumb,
            "channel": channel,
            "source": "rss",
        }
        if views > 0:
            item["views"] = views
        if likes > 0:
            item["likes"] = likes
        items.append(item)
    return items


def interleave_by_creator(videos: list[dict], max_count: int = MAX_VIDEOS) -> list[dict]:
    """Round-robin interleave quality/popular/fresh Shorts across creators, keeping recipe-linked clips first."""
    now = datetime.now(timezone.utc)

    def rank_key(v: dict) -> tuple[int, float, str]:
        has_recipe = 1 if v.get("recipe_url") else 0
        pop = float(v.get("pop") or 0.0)
        ts = float(v.get("trending_score") or 0.0)
        pub = str(v.get("published") or "")
        freshness = 0.0
        if pub:
            try:
                dt = datetime.fromisoformat(pub.replace("Z", "+00:00"))
                age_days = max(0.0, (now - dt).total_seconds() / 86400.0)
                if age_days < 180:
                    freshness = ((180.0 - age_days) / 180.0) * 1.15
            except Exception:
                pass
        composite = freshness + (pop * 0.85) + min(0.5, ts * 0.05)
        return (has_recipe, composite, pub)

    buckets: dict[str, list[dict]] = {}
    for v in sorted(videos, key=rank_key, reverse=True):
        buckets.setdefault(v["creator"], []).append(v)

    # Order creators prioritizing those whose top clip combines recipe link, freshness, and popularity
    creator_order = sorted(
        buckets.keys(),
        key=lambda c: rank_key(buckets[c][0]),
        reverse=True,
    )

    result = []
    while len(result) < max_count:
        added_any = False
        for c in creator_order:
            if buckets[c]:
                result.append(buckets[c].pop(0))
                added_any = True
                if len(result) >= max_count:
                    break
        if not added_any:
            break
    return result


def main():
    args = sys.argv[1:]
    backfill_mode = "--backfill" in args
    refresh_pop_mode = "--refresh-popularity" in args
    with open(CHANNELS_FILE, "r", encoding="utf-8") as f:
        channels = [
            ch for ch in json.load(f)
            if not is_excluded_shorts_entry(
                channel_id=ch.get("channel_id") or "",
                handle=ch.get("handle") or "",
                creator=ch.get("name") or "",
                creator_slug=ch.get("creator_slug") or "",
            )
        ]
    with open(TAXONOMY_FILE, "r", encoding="utf-8") as f:
        taxonomy = json.load(f)
    food_keywords = build_food_signal_keywords(taxonomy)

    existing_by_id: dict[str, dict] = {}
    prev_channels_active = 0
    if os.path.exists(OUTPUT_FILE):
        try:
            with open(OUTPUT_FILE, "r", encoding="utf-8") as f:
                payload = json.load(f)
                prev_channels_active = int(payload.get("channels_active") or 0)
                for v in payload.get("videos", []):
                    vid = v.get("id")
                    title = v.get("title") or ""
                    if (
                        vid
                        and not NON_RECIPE_RE.search(title)
                        and not is_excluded_shorts_entry(
                            handle=v.get("handle") or "",
                            creator=v.get("creator") or "",
                            creator_slug=v.get("creator_slug") or "",
                        )
                    ):
                        existing_by_id[vid] = v
        except Exception:
            existing_by_id = {}

    channels_by_name = {ch["name"]: ch for ch in channels}
    by_domain, by_blog, by_url = build_recipe_index(DATA_FILE)

    # Fetch missing real channel avatars politely and cache back into shorts_channels.json
    missing_avatar_channels = [ch for ch in channels if not ch.get("avatar")]
    avatars_updated = 0
    if missing_avatar_channels:
        for ch in missing_avatar_channels:
            av, hit_429 = fetch_channel_avatar(ch)
            if av:
                ch["avatar"] = av
                avatars_updated += 1
            if hit_429:
                break
            time.sleep(0.35)
        if avatars_updated:
            with open(CHANNELS_FILE, "w", encoding="utf-8") as f:
                json.dump(channels, f, indent=2, ensure_ascii=False)
                f.write("\n")

    # Rolling embeddability audit (~7% rotating slice per daily run -> full audit every 2 weeks)
    tm_yday = datetime.now(timezone.utc).timetuple().tm_yday
    day_bucket = tm_yday % 14
    audit_ids = [
        vid for idx, vid in enumerate(sorted(existing_by_id.keys()))
        if idx % 14 == day_bucket
    ]
    pruned_unembeddable = 0
    if audit_ids:
        with ThreadPoolExecutor(max_workers=12) as ex:
            futs = {ex.submit(check_embeddable, vid): vid for vid in audit_ids}
            oar_futs = {ex.submit(check_oar2_available, vid): vid for vid in audit_ids}
            for fut in as_completed(futs):
                vid = futs[fut]
                if fut.result() is False:
                    existing_by_id.pop(vid, None)
                    pruned_unembeddable += 1
            for fut in as_completed(oar_futs):
                vid = oar_futs[fut]
                if vid in existing_by_id:
                    has_oar2 = fut.result()
                    if has_oar2 is False:
                        existing_by_id[vid]["no_oar2"] = True
                    elif has_oar2 is True:
                        existing_by_id[vid].pop("no_oar2", None)

    # Refresh creator_slug, avatar, clean URL slug, re-match older videos & refresh categories cleanly
    rematched_existing = 0
    for vid, v in existing_by_id.items():
        v["slug"] = make_video_slug(v.get("title") or "", vid)
        ch = channels_by_name.get(v.get("creator"))
        if ch:
            if ch.get("creator_slug") and not v.get("creator_slug"):
                v["creator_slug"] = ch["creator_slug"]
            if ch.get("avatar"):
                v["avatar"] = ch["avatar"]
            if not v.get("recipe_url"):
                existing_notes = " ".join(v.get("recipe_notes") or [])
                matched_url = fuzzy_match_recipe(v.get("title") or "", existing_notes, ch, by_domain, by_blog)
                if matched_url:
                    v["recipe_url"] = matched_url
                    v["recipe_match_type"] = "index"
                    rematched_existing += 1
        matched_meta = by_url.get(normalize_recipe_url(v.get("recipe_url") or ""))
        existing_notes_txt = " ".join(v.get("recipe_notes") or [])
        v["categories"] = classify_video(v.get("title") or "", existing_notes_txt, taxonomy, matched_recipe=matched_meta)

    quarantined_blogs = load_quarantined_blogs()
    fetch_channels = [
        ch for ch in channels
        if not is_quarantined_shorts_channel(ch, quarantined_blogs)
    ]
    if len(fetch_channels) < len(channels):
        skipped_q = [ch.get("name") for ch in channels if is_quarantined_shorts_channel(ch, quarantined_blogs)]
        print(f"Skipping new Shorts ingestion for quarantined vegan-audit channels (existing videos preserved): {', '.join(skipped_q)}")

    rss_items: list[dict] = []
    rss_active_cids: set[str] = set()
    with ThreadPoolExecutor(max_workers=10) as ex:
        futs = {ex.submit(fetch_channel_shorts, ch): ch for ch in fetch_channels}
        for fut in as_completed(futs):
            ch = futs[fut]
            res = fut.result()
            if res:
                rss_active_cids.add(ch["channel_id"])
                rss_items.extend(res)

    # Secondary /shorts-tab backfill & popularity refresh (full sweep on --backfill/--refresh-popularity; rotating slice otherwise)
    tab_targets: list[dict] = []
    if backfill_mode or refresh_pop_mode:
        tab_targets = list(fetch_channels)
    else:
        for idx, ch in enumerate(fetch_channels):
            if ch["channel_id"] not in rss_active_cids or (idx % 16 == (tm_yday % 16)):
                tab_targets.append(ch)

    tab_items: list[dict] = []
    tab_active_cids: set[str] = set()
    if tab_targets:
        for ch in tab_targets:
            res, hit_429 = fetch_channel_shorts_tab(ch)
            if res:
                tab_active_cids.add(ch["channel_id"])
                tab_items.extend(res)
            if hit_429:
                break
            time.sleep(0.35 if refresh_pop_mode else 0.45)

    active_channels = len(rss_active_cids | tab_active_cids)

    # Deduplicate discovered items: RSS always takes precedence over /shorts-tab stubs
    by_discovered_id: dict[str, dict] = {}
    for item in rss_items:
        by_discovered_id[item["id"]] = item
    for item in tab_items:
        vid = item["id"]
        if vid in by_discovered_id:
            # Fill missing views on RSS item if tab reported them and RSS omitted
            if int(by_discovered_id[vid].get("views") or 0) <= 0 and int(item.get("views") or 0) > 0:
                by_discovered_id[vid]["views"] = int(item["views"])
            continue
        if vid in existing_by_id:
            # Refresh view count on cached non-RSS Shorts without overwriting metadata
            if int(item.get("views") or 0) > 0:
                existing_by_id[vid]["views"] = max(
                    int(existing_by_id[vid].get("views") or 0),
                    int(item["views"]),
                )
            continue
        if refresh_pop_mode and not backfill_mode:
            continue
        title = item["title"]
        ch = item["channel"]
        # Filter undated /shorts-tab items strictly for actual food/recipe relevance
        if not fuzzy_match_recipe(title, "", ch, by_domain, by_blog) and not has_recipe_title_signal(title, food_keywords):
            continue
        by_discovered_id[vid] = item

    raw_items = list(by_discovered_id.values())

    # Check embeddability concurrently only for newly discovered IDs (skip already-verified IDs)
    new_ids = list({it["id"] for it in raw_items if it["id"] not in existing_by_id})
    embeddable_new: set[str] = set()
    new_no_oar2: set[str] = set()
    if new_ids:
        with ThreadPoolExecutor(max_workers=12) as ex:
            futs = {ex.submit(check_embeddable, vid): vid for vid in new_ids}
            for fut in as_completed(futs):
                vid = futs[fut]
                if fut.result() is True:
                    embeddable_new.add(vid)
            if embeddable_new:
                oar_futs = {ex.submit(check_oar2_available, vid): vid for vid in embeddable_new}
                for fut in as_completed(oar_futs):
                    vid = oar_futs[fut]
                    if fut.result() is False:
                        new_no_oar2.add(vid)

    merged: dict[str, dict] = dict(existing_by_id)
    direct_matches = 0
    fuzzy_matches = 0
    creator_only = 0
    notes_extracted = 0

    for item in raw_items:
        vid = item["id"]
        if vid not in existing_by_id and vid not in embeddable_new:
            continue
        # Never overwrite rich RSS-sourced records with descriptionless /shorts-tab stubs
        if item.get("source") == "tab" and vid in existing_by_id:
            continue
        ch = item["channel"]
        title = item["title"]
        desc = item["description"]

        # 3-Tier Recipe Link Resolution (description URL + shortener resolution -> title+desc fuzzy match -> creator hub)
        recipe_url = extract_description_recipe_url(desc, ch.get("domain"))
        match_type = "description"
        if recipe_url:
            direct_matches += 1
        else:
            recipe_url = fuzzy_match_recipe(title, desc, ch, by_domain, by_blog)
            if recipe_url:
                match_type = "index"
                fuzzy_matches += 1
            else:
                match_type = "creator_only"
                creator_only += 1

        matched_meta = by_url.get(normalize_recipe_url(recipe_url or ""))
        categories = classify_video(title, desc, taxonomy, matched_recipe=matched_meta)
        recipe_notes = extract_recipe_notes(desc)
        if recipe_notes:
            notes_extracted += 1

        prev_rec = existing_by_id.get(vid) or {}
        record = {
            "id": vid,
            "slug": make_video_slug(title, vid),
            "title": title,
            "creator": ch["name"],
            "handle": ch.get("handle") or "",
            "creator_slug": ch.get("creator_slug"),
            "channel_url": f"https://www.youtube.com/{ch['handle']}" if ch.get("handle") else f"https://www.youtube.com/channel/{ch['channel_id']}",
            "published": item["published"],
            "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            "recipe_url": recipe_url,
            "recipe_match_type": match_type,
            "categories": categories,
        }
        if ch.get("avatar"):
            record["avatar"] = ch["avatar"]
        if recipe_notes:
            record["recipe_notes"] = recipe_notes
        elif prev_rec.get("recipe_notes"):
            record["recipe_notes"] = prev_rec["recipe_notes"]

        # Preserve SearchVeg trending signals written by fetch_recipes.py and retain/update popularity stats
        if prev_rec.get("is_trending"):
            record["is_trending"] = True
        if prev_rec.get("trending_score"):
            record["trending_score"] = prev_rec["trending_score"]

        views = max(int(item.get("views") or 0), int(prev_rec.get("views") or 0))
        likes = max(int(item.get("likes") or 0), int(prev_rec.get("likes") or 0))
        if views > 0:
            record["views"] = views
        if likes > 0:
            record["likes"] = likes
        if vid in new_no_oar2 or prev_rec.get("no_oar2"):
            record["no_oar2"] = True

        merged[vid] = record

    pop_scored = compute_video_popularity_scores(list(merged.values()))
    interleaved = interleave_by_creator(list(merged.values()), MAX_VIDEOS)
    effective_channels = active_channels if active_channels > 0 else prev_channels_active
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    out_payload = {
        "updated": now_iso,
        "channels_active": effective_channels,
        "total": len(interleaved),
        "videos": interleaved,
    }
    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(out_payload, f, ensure_ascii=False, separators=(",", ":"))

    initial_slice = build_curated_initial_slice(interleaved, INITIAL_VIDEOS)
    init_payload = {
        "updated": now_iso,
        "channels_active": effective_channels,
        "total": len(initial_slice),
        "total_all": len(interleaved),
        "videos": initial_slice,
    }
    with open(OUTPUT_INITIAL_FILE, "w", encoding="utf-8") as f:
        json.dump(init_payload, f, ensure_ascii=False, separators=(",", ":"))

    write_video_sitemap(interleaved, VIDEO_SITEMAP_FILE)
    write_watch_rss_feed(interleaved, WATCH_FEED_FILE)

    newly_added_records = sorted(
        [merged[vid] for vid in embeddable_new if vid in merged],
        key=lambda v: (1 if v.get("recipe_url") else 0, v.get("published") or ""),
        reverse=True,
    )[:250]
    write_indexnow_queue(newly_added_records, INDEXNOW_QUEUE_FILE, now_iso)

    total_linked = sum(1 for v in interleaved if v.get("recipe_url"))
    print(
        f"✓ Watch feed updated: {len(interleaved)} Shorts ({total_linked} with written recipes, "
        f"{pop_scored} popularity-scored) across {effective_channels}/{len(channels)} verified vegan channels "
        f"(direct: {direct_matches}, index fuzzy: {fuzzy_matches}, rematched cached: {rematched_existing}, "
        f"tab candidates: {len(tab_items)}, notes: {notes_extracted}, avatars fetched: {avatars_updated}, "
        f"audited: {len(audit_ids)}, pruned: {pruned_unembeddable}, new_indexnow: {len(newly_added_records)})"
    )


def build_curated_initial_slice(videos: list[dict], limit: int) -> list[dict]:
    """Select a high-satisfaction initial slice: unique creators, balanced categories,
    preferring popular, fresh, recipe-linked Shorts with rich extracted notes."""
    if len(videos) <= limit:
        return list(videos)

    now = datetime.now(timezone.utc)

    def quality_score(v: dict) -> float:
        score = 0.0
        if v.get("recipe_url"):
            score += 3.0 if v.get("recipe_match_type") == "description" else 2.4
        notes = v.get("recipe_notes") or []
        if len(notes) >= 3:
            score += 1.6
        elif len(notes) >= 1:
            score += 0.8
        if v.get("avatar"):
            score += 0.3
        pop = float(v.get("pop") or 0.0)
        score += pop * 2.4
        ts = float(v.get("trending_score") or 0.0)
        if ts > 0:
            score += min(1.5, ts * 0.18)
        pub = v.get("published") or ""
        if pub:
            try:
                dt = datetime.fromisoformat(pub.replace("Z", "+00:00"))
                age_days = max(0.0, (now - dt).total_seconds() / 86400.0)
                if age_days < 60:
                    score += ((60.0 - age_days) / 60.0) * 1.5
            except Exception:
                pass
        return score

    ranked = sorted(videos, key=quality_score, reverse=True)
    selected: list[dict] = []
    seen_ids: set[str] = set()
    used_creators: set[str] = set()

    # Pass 1: Guarantee strong coverage across each major category with unique creators
    cat_quotas = [("meal", 10), ("protein", 6), ("quick", 6), ("sweet", 6)]
    for cat, quota in cat_quotas:
        picked = 0
        for v in ranked:
            if len(selected) >= limit or picked >= quota:
                break
            vid = v.get("id")
            creator = v.get("creator")
            cats = v.get("categories") or []
            if vid in seen_ids or creator in used_creators:
                continue
            if cat in cats:
                selected.append(v)
                seen_ids.add(vid)
                used_creators.add(creator)
                picked += 1

    # Pass 2: Fill remaining slots with top unique-creator Shorts
    for v in ranked:
        if len(selected) >= limit:
            break
        vid = v.get("id")
        creator = v.get("creator")
        if vid in seen_ids or creator in used_creators:
            continue
        selected.append(v)
        seen_ids.add(vid)
        used_creators.add(creator)

    # Pass 3: Fallback if fewer unique creators than limit
    for v in ranked:
        if len(selected) >= limit:
            break
        vid = v.get("id")
        if vid in seen_ids:
            continue
        selected.append(v)
        seen_ids.add(vid)

    return selected[:limit]


def make_video_slug(title: str, video_id: str) -> str:
    """Build deterministic keyword-rich Watch URL slug ending with the YouTube ID."""
    cleaned = re.sub(r"#\w+", "", title or "")
    cleaned = re.sub(r"[^a-zA-Z0-9\s-]", " ", cleaned).lower()
    words = [w for w in re.split(r"[\s-]+", cleaned) if w]
    if not words and "#" in (title or ""):
        expanded = _expand_hashtag_text(title or "").lower()
        words = [w for w in re.split(r"[\s-]+", expanded) if w]
    base = "-".join(words)
    if len(base) > 56:
        cut = base[:56]
        if "-" in cut and cut.rfind("-") > 16:
            cut = cut[: cut.rfind("-")]
        base = cut.rstrip("-")
    if not base:
        base = "vegan-recipe-short"
    return f"{base}-{video_id}"


def write_video_sitemap(videos: list[dict], out_path: str) -> None:
    """Write a Google Video Sitemap (video-sitemap.xml) using clean keyword-rich /watch/<slug>/ URLs."""
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        '        xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">',
    ]
    for v in videos:
        vid = (v.get("id") or "").strip()
        title = (v.get("title") or "").strip()
        creator = (v.get("creator") or "SearchVeg").strip()
        if not vid or not title:
            continue
        slug = (v.get("slug") or make_video_slug(title, vid)).strip()
        loc = f"https://searchveg.com/watch/{urllib.parse.quote(slug, safe='-')}/"
        thumb = v.get("thumb") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
        embed_loc = f"https://www.youtube.com/embed/{vid}"
        pub = (v.get("published") or "").strip()
        lastmod = pub[:10] if len(pub) >= 10 else datetime.now(timezone.utc).strftime("%Y-%m-%d")
        desc = (
            f"Watch {creator} make {title} and grab the written 100% vegan recipe on SearchVeg."
            if v.get("recipe_url")
            else f"Watch {creator} make {title} — 100% vegan recipe Short on SearchVeg."
        )
        uploader_info = (
            f"https://searchveg.com/creators/{v['creator_slug']}/"
            if v.get("creator_slug")
            else (v.get("channel_url") or "https://searchveg.com/watch/")
        )
        tags = ["vegan", "plant-based"]
        for c in (v.get("categories") or [])[:3]:
            if c not in tags:
                tags.append(str(c))
        tags_xml = "".join(f"<video:tag>{xml_escape(t)}</video:tag>" for t in tags[:5])

        lines.append("  <url>")
        lines.append(f"    <loc>{xml_escape(loc)}</loc>")
        lines.append(f"    <lastmod>{xml_escape(lastmod)}</lastmod>")
        lines.append("    <video:video>")
        lines.append(f"      <video:thumbnail_loc>{xml_escape(thumb)}</video:thumbnail_loc>")
        lines.append(f"      <video:title>{xml_escape(title[:100])}</video:title>")
        lines.append(f"      <video:description>{xml_escape(desc[:2000])}</video:description>")
        lines.append(f"      <video:player_loc>{xml_escape(embed_loc)}</video:player_loc>")
        if pub:
            lines.append(f"      <video:publication_date>{xml_escape(pub)}</video:publication_date>")
        lines.append("      <video:family_friendly>yes</video:family_friendly>")
        lines.append(f'      <video:uploader info="{xml_escape(uploader_info)}">{xml_escape(creator)}</video:uploader>')
        if tags_xml:
            lines.append(f"      {tags_xml}")
        lines.append("    </video:video>")
        lines.append("  </url>")

    lines.append("</urlset>")
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def _iso_to_rfc2822(iso_str: str) -> str:
    try:
        dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return format_datetime(dt)
    except Exception:
        return format_datetime(datetime.now(timezone.utc))


def write_watch_rss_feed(videos: list[dict], out_path: str) -> None:
    """Write a dedicated RSS 2.0 + MRSS feed (/watch/feed.xml) for the latest 50 vegan Shorts."""
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    now_rfc = format_datetime(datetime.now(timezone.utc))
    sorted_vids = sorted(videos, key=lambda v: str(v.get("published") or ""), reverse=True)[:50]
    items = []
    for v in sorted_vids:
        vid = (v.get("id") or "").strip()
        title = (v.get("title") or "").strip()
        creator = (v.get("creator") or "SearchVeg").strip()
        if not vid or not title:
            continue
        slug = (v.get("slug") or make_video_slug(title, vid)).strip()
        link = f"https://searchveg.com/watch/{urllib.parse.quote(slug, safe='-')}/"
        og_img = f"https://searchveg.com/api/watch/og?v={urllib.parse.quote(vid, safe='')}"
        poster = (v.get("thumb") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg") if v.get("no_oar2") else f"https://i.ytimg.com/vi/{vid}/oar2.jpg"
        embed_url = f"https://www.youtube.com/embed/{vid}"
        pub_rfc = _iso_to_rfc2822(v.get("published") or "")
        desc = (
            f"Watch {creator} make {title} — 100% vegan recipe Short on SearchVeg Watch. Written recipe: {v['recipe_url']}"
            if v.get("recipe_url")
            else f"Watch {creator} make {title} — 100% vegan recipe Short on SearchVeg Watch."
        )
        cats_xml = "".join(
            f"<category>{xml_escape(str(c))}</category>"
            for c in (["vegan", "shorts"] + list(v.get("categories") or []))[:5]
        )
        items.append(
            "    <item>\n"
            f"      <title>{xml_escape(f'{title} — {creator}')}</title>\n"
            f"      <link>{xml_escape(link)}</link>\n"
            f"      <guid isPermaLink=\"true\">{xml_escape(link)}</guid>\n"
            f"      <pubDate>{xml_escape(pub_rfc)}</pubDate>\n"
            f"      <description>{xml_escape(desc)}</description>\n"
            f"      <enclosure url=\"{xml_escape(og_img)}\" type=\"image/png\" length=\"0\" />\n"
            f"      <media:content url=\"{xml_escape(embed_url)}\" medium=\"video\" />\n"
            f"      <media:thumbnail url=\"{xml_escape(poster)}\" />\n"
            f"      {cats_xml}\n"
            "    </item>"
        )

    rss = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">\n'
        "  <channel>\n"
        "    <title>SearchVeg Watch — Latest 100% Vegan Recipe Shorts</title>\n"
        "    <link>https://searchveg.com/watch/</link>\n"
        '    <atom:link href="https://searchveg.com/watch/feed.xml" rel="self" type="application/rss+xml" />\n'
        "    <description>Daily bite-sized 100% vegan cooking Shorts from verified plant-based creators, paired with written recipes and ingredients on SearchVeg.</description>\n"
        "    <language>en-us</language>\n"
        f"    <lastBuildDate>{xml_escape(now_rfc)}</lastBuildDate>\n"
        + "\n".join(items)
        + "\n  </channel>\n"
        "</rss>\n"
    )
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(rss)


def write_indexnow_queue(new_videos: list[dict], out_path: str, updated_iso: str) -> None:
    """Persist newly discovered Watch URLs so ping_indexnow.py can submit them right after deploy."""
    urls = []
    for v in new_videos:
        vid = (v.get("id") or "").strip()
        title = (v.get("title") or "").strip()
        if not vid:
            continue
        slug = (v.get("slug") or make_video_slug(title, vid)).strip()
        urls.append(f"https://searchveg.com/watch/{urllib.parse.quote(slug, safe='-')}/")
    if urls:
        urls.extend([
            "https://searchveg.com/watch/",
            "https://searchveg.com/watch/feed.xml",
            "https://searchveg.com/video-sitemap.xml",
        ])
    payload = {
        "updated": updated_iso,
        "urls": list(dict.fromkeys(urls)),
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
