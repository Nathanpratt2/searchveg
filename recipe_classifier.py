import json
import os
import re
from urllib.parse import parse_qs, parse_qsl, urlencode, urlparse, urlunparse

MASK_MEAL = 1
MASK_SWEET = 2
MASK_PROTEIN = 4
MASK_HAS_NUT = 8
MASK_HAS_SOY = 16
MASK_FRESH = 32
MASK_COMFORT = 64
MASK_IMPRESS = 128
MASK_COZY = 256
MASK_SNACK = 512
MASK_TRAVEL = 1024

FREE_NEGATION_RE = re.compile(
    r"\b(?:nut|peanut|almond|cashew|walnut|pecan|hazelnut|pistachio|macadamia|soy|soya|tofu|gluten|dairy|oil|sugar)[-\s]?free\b",
    re.IGNORECASE,
)

TRACKING_QUERY_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
    "fbclid", "gclid", "mc_cid", "mc_eid", "ref", "hl", "sub_confirmation",
}

DATE_ARCHIVE_PATH_RE = re.compile(r"^/\d{4}/\d{2}(?:/\d{2})?/?$")

NON_RECIPE_TITLE_PATTERNS = [
    re.compile(r"^\s*\d+\s+(?:best|easy|delicious|healthy|festive|holiday|fall|winter|summer|spring|quick|simple|cheap|budget|favorite|top|amazing|ultimate|vegan|plant[- ]based|gluten[- ]free)[\w\s,&'-]*recipes?\b", re.IGNORECASE),
    re.compile(r"\b(?:best foods for|juice cleanse|troubleshooting|cloudflare|follow on instagram|youtube channel|youtube icon)\b", re.IGNORECASE),
    re.compile(r"\b(?:recipes to make|top \d+ vegan|gift guide|meal plan|grocery haul|what i eat in a day)\b", re.IGNORECASE),
]

SUSPICIOUS_IMAGE_PATTERNS = (
    "gravatar.com",
    "pixel",
    "spacer",
    "1x1",
    "blank.",
    "placeholder",
    "default-avatar",
    "avatar",
    "favicon",
    "site-icon",
    "spinner",
    "loading.",
    "data:image",
    ".svg",
    "logo.png",
    "cloudflare.com",
)

CANONICAL_INGREDIENTS = [
    ("peanut", r"\bpeanuts?\b"),
    ("almond", r"\balmonds?\b"),
    ("cashew", r"\bcashews?\b"),
    ("walnut", r"\bwalnuts?\b"),
    ("pecan", r"\bpecans?\b"),
    ("hazelnut", r"\bhazelnuts?\b"),
    ("pistachio", r"\bpistachios?\b"),
    ("macadamia", r"\bmacadamias?\b"),
    ("pine nut", r"\bpine nuts?\b"),
    ("chestnut", r"\bchestnuts?\b"),
    ("nut butter", r"\bnut butters?\b"),
    ("tofu", r"\btofu\b"),
    ("tempeh", r"\btempeh\b"),
    ("edamame", r"\bedamame\b"),
    ("miso", r"\bmiso\b"),
    ("soy", r"\b(?:soy|soya|soybeans?|tamari|soy sauce)\b"),
    ("tvp", r"\b(?:tvp|textured vegetable protein)\b"),
    ("seitan", r"\b(?:seitan|vital wheat gluten)\b"),
    ("soy curl", r"\bsoy curls?\b"),
    ("lentil", r"\blentils?\b"),
    ("chickpea", r"\b(?:chickpeas?|garbanzo beans?)\b"),
    ("black bean", r"\bblack beans?\b"),
    ("kidney bean", r"\bkidney beans?\b"),
    ("pinto bean", r"\bpinto beans?\b"),
    ("cannellini", r"\b(?:cannellini|white beans?)\b"),
    ("quinoa", r"\bquinoa\b"),
    ("hemp seed", r"\bhemp (?:seeds?|hearts?)\b"),
    ("chia seed", r"\bchia seeds?\b"),
    ("flax", r"\b(?:flax|flaxseeds?)\b"),
    ("nutritional yeast", r"\b(?:nutritional yeast|nooch)\b"),
    ("jackfruit", r"\bjackfruit\b"),
    ("tahini", r"\btahini\b"),
    ("sesame", r"\bsesame\b"),
    ("pumpkin seed", r"\b(?:pumpkin seeds?|pepitas?)\b"),
    ("sunflower seed", r"\bsunflower seeds?\b"),
    ("avocado", r"\bavocados?\b"),
    ("broccoli", r"\bbroccoli\b"),
    ("cauliflower", r"\bcauliflower\b"),
    ("spinach", r"\bspinach\b"),
    ("kale", r"\bkale\b"),
    ("sweet potato", r"\bsweet potato(?:es)?\b"),
    ("potato", r"\bpotato(?:es)?\b"),
    ("mushroom", r"\bmushrooms?\b"),
    ("tomato", r"\btomato(?:es)?\b"),
    ("eggplant", r"\beggplants?\b"),
    ("zucchini", r"\bzucchinis?\b"),
    ("squash", r"\b(?:butternut |acorn |spaghetti )?squash\b"),
    ("pumpkin", r"\bpumpkin\b"),
    ("corn", r"\bcorn\b"),
    ("cabbage", r"\bcabbage\b"),
    ("brussels sprout", r"\bbrussels? sprouts?\b"),
    ("asparagus", r"\basparagus\b"),
    ("carrot", r"\bcarrots?\b"),
    ("beet", r"\bbeets?\b"),
    ("garlic", r"\bgarlic\b"),
    ("onion", r"\bonions?\b"),
    ("ginger", r"\bginger\b"),
    ("lemon", r"\blemons?\b"),
    ("lime", r"\blimes?\b"),
    ("coconut", r"\bcoconut\b"),
    ("pasta", r"\bpasta\b"),
    ("noodle", r"\bnoodles?\b"),
    ("rice", r"\brice\b"),
    ("oat", r"\boats?\b"),
    ("apple", r"\bapples?\b"),
    ("banana", r"\bbananas?\b"),
    ("blueberry", r"\bblueberr(?:y|ies)\b"),
    ("strawberry", r"\bstrawberr(?:y|ies)\b"),
    ("raspberry", r"\braspberr(?:y|ies)\b"),
    ("mango", r"\bmango(?:es|s)?\b"),
    ("pineapple", r"\bpineapples?\b"),
    ("chocolate", r"\b(?:chocolate|cocoa|cacao)\b"),
    ("maple", r"\bmaple\b"),
    ("matcha", r"\bmatcha\b"),
    ("cilantro", r"\bcilantro\b"),
    ("basil", r"\bbasil\b"),
    ("bell pepper", r"\bbell peppers?\b"),
    ("jalapeno", r"\bjalape[nñ]os?\b"),
    ("olive", r"\bolives?\b"),
    ("artichoke", r"\bartichokes?\b"),
    ("pea", r"\b(?:green |sweet |snap )?peas\b"),
    ("cranberry", r"\bcranberr(?:y|ies)\b"),
    ("orange", r"\boranges?\b"),
    ("cinnamon", r"\bcinnamon\b"),
    ("curry", r"\bcurry\b"),
    ("pesto", r"\bpesto\b"),
    ("hummus", r"\bhummus\b"),
]
COMPILED_CANONICAL_INGREDIENTS = [
    (name, re.compile(pattern, re.IGNORECASE)) for name, pattern in CANONICAL_INGREDIENTS
]


def is_suspicious_image_url(url):
    """Detects empty, non-HTTP, placeholder, avatar, pixel, or non-photo image URLs."""
    raw = str(url or "").strip()
    if not raw or not raw.startswith(("http://", "https://")) or len(raw) < 16:
        return True
    low = raw.lower()
    return any(tok in low for tok in SUSPICIOUS_IMAGE_PATTERNS)


def pick_best_hero_image(recipes, fallback="https://searchveg.com/default.png"):
    """Selects the first clean, non-suspicious food photo URL for featured/OG hero slots."""
    for r in recipes or []:
        img = str(r.get("image") or "").strip()
        if not is_suspicious_image_url(img):
            return img
    return fallback


def extract_ingredients_from_text(text):
    """Extracts sorted canonical pantry ingredients from recipe text/titles (ignoring X-free negations)."""
    if not text:
        return []
    clean = re.sub(r"<[^>]+>", " ", str(text))
    clean = FREE_NEGATION_RE.sub(" ", clean)
    found = set()
    for name, regex in COMPILED_CANONICAL_INGREDIENTS:
        if regex.search(clean):
            found.add(name)
    return sorted(found)


def enrich_missing_ingredients_from_titles(recipes):
    """Populates `ing` from recipe titles for records lacking scraped ingredients without overwriting existing `ing`."""
    enriched = 0
    for r in recipes:
        if not r.get("ing"):
            found = extract_ingredients_from_text(r.get("title") or "")
            if found:
                r["ing"] = found
                enriched += 1
    return enriched


def load_taxonomy(path="taxonomy.json"):
    base = os.path.dirname(os.path.abspath(__file__))
    target = path if os.path.isabs(path) else os.path.join(base, path)
    with open(target, "r", encoding="utf-8") as f:
        return json.load(f)


def canonicalize_url(url):
    """Strips tracking parameters (utm_*, fbclid, etc.) and normalizes scheme/whitespace."""
    raw = str(url or "").strip()
    if not raw or not raw.startswith(("http://", "https://")):
        return raw
    try:
        parsed = urlparse(raw)
        clean_params = [
            (k, v)
            for k, v in parse_qsl(parsed.query, keep_blank_values=False)
            if k.lower() not in TRACKING_QUERY_PARAMS and not k.lower().startswith("utm_")
        ]
        clean_query = urlencode(clean_params)
        scheme = "https" if parsed.scheme == "http" and "annarborvegankitchen.com" in parsed.netloc.lower() else parsed.scheme
        normalized = urlunparse((scheme, parsed.netloc, parsed.path, parsed.params, clean_query, ""))
        return normalized
    except Exception:
        return raw


def is_non_recipe_url(url, taxonomy=None):
    """Returns True for non-recipe domains, error pages, bare homepages, or date-archive URLs."""
    raw = str(url or "").strip()
    if not raw.startswith(("http://", "https://")):
        return True
    try:
        parsed = urlparse(raw)
        host = parsed.netloc.lower()
        if host.startswith("www."):
            host_bare = host[4:]
        else:
            host_bare = host
        blocked = (taxonomy or {}).get("NON_RECIPE_DOMAINS", [
            "cloudflare.com", "developers.cloudflare.com", "instagram.com", "youtube.com", "youtu.be",
            "facebook.com", "twitter.com", "x.com", "pinterest.com", "tiktok.com", "amazon.com", "amzn.to",
            "huffingtonpost.ca", "huffpost.com", "foxlightdesigns.com",
        ])
        for dom in blocked:
            if host == dom or host_bare == dom or host.endswith("." + dom):
                return True
        path = (parsed.path or "").strip()
        if path in ("", "/") and not parsed.query:
            return True
        if DATE_ARCHIVE_PATH_RE.match(path) and not parsed.query:
            return True
        if "/error-520" in path.lower() or "5xx-error" in path.lower():
            return True
        return False
    except Exception:
        return True


def is_non_recipe_title(title):
    """Detects numbered recipe roundups, error pages, and non-recipe health/channel titles."""
    t = str(title or "").strip()
    if not t or len(t) < 3:
        return True
    return any(pat.search(t) for pat in NON_RECIPE_TITLE_PATTERNS)


def normalize_url_key(url):
    """Normalized key for deduplicating identical recipe URLs across main and GF feeds."""
    canon = canonicalize_url(url)
    try:
        parsed = urlparse(canon)
        host = parsed.netloc.lower()
        if host.startswith("www."):
            host = host[4:]
        path = parsed.path.rstrip("/").lower()
        return f"{host}{path}?{parsed.query.lower()}" if parsed.query else f"{host}{path}"
    except Exception:
        return canon.lower().rstrip("/")


def compute_recipe_masks(recipe, taxonomy):
    """Computes compact pre-evaluated filter bitmask (m) and cuisine bitmask (cz) for a recipe."""
    title = str(recipe.get("title") or "").lower()
    blog = str(recipe.get("blog_name") or "").lower()
    ing_text = " ".join(str(x) for x in (recipe.get("ing") or [])).lower()

    m = 0

    has_meal = any(k in title for k in taxonomy["MEAL_KEYWORDS"])
    has_sweet = any(k in title for k in taxonomy["SWEET_KEYWORDS"])
    is_false_sweet = any(k in title for k in taxonomy["FALSE_SWEETS_IN_MEALS"])
    is_explicit_dessert = (
        any(k in title for k in taxonomy["EXPLICIT_DESSERT_KEYWORDS"])
        and not any(k in title for k in taxonomy["EXPLICIT_DESSERT_EXCEPTIONS"])
    )
    is_side = ("sauce" in title or "dressing" in title or "side" in title or "treats" in title)
    if has_meal and (not has_sweet or is_false_sweet) and not is_explicit_dessert and not is_side:
        m |= MASK_MEAL

    is_false_meal = any(k in title for k in taxonomy["FALSE_MEALS_IN_SWEETS"])
    is_strict_savory = any(k in title for k in taxonomy["STRICT_SAVORY"])
    if has_sweet and (not has_meal or is_false_meal) and not is_strict_savory:
        m |= MASK_SWEET

    snack_kws = taxonomy.get("SNACK_SIDE_DRINK_KEYWORDS", [])
    has_snack_kw = any(k in title for k in snack_kws)
    if (has_snack_kw and not (m & MASK_MEAL) and not (m & MASK_SWEET)) or (
        is_side and not (m & MASK_SWEET)
    ) or any(k in title for k in ("dip", "hummus", "salsa", "guacamole", "dressing", "smoothie", "latte", "cocktail", "mocktail", "crackers", "popcorn", "granola", "energy ball", "energy bite", "bliss ball")):
        m |= MASK_SNACK

    protein_hay = f"{title} {ing_text}"
    if any(k in protein_hay for k in taxonomy["PROTEIN_KEYWORDS"]):
        m |= MASK_PROTEIN

    clean_title = FREE_NEGATION_RE.sub(" ", title)
    allergen_hay = f"{clean_title} {ing_text}"
    if any(k in allergen_hay for k in taxonomy["NUT_KEYWORDS"]):
        m |= MASK_HAS_NUT
    if any(k in allergen_hay for k in taxonomy["SOY_KEYWORDS"]):
        m |= MASK_HAS_SOY

    moods = taxonomy["MOOD_KEYWORDS"]
    if (
        any(k in title or k in blog for k in moods["Fresh"])
        and "pasta salad" not in title
        and "macaroni" not in title
    ):
        m |= MASK_FRESH
    if any(k in title or k in blog for k in moods["Comfort"]):
        m |= MASK_COMFORT
    if any(k in title or k in blog for k in moods["Impress"]):
        m |= MASK_IMPRESS
    if any(k in title or k in blog for k in moods["Cozy"]):
        m |= MASK_COZY

    travel_kws = taxonomy.get("TRAVEL_KEYWORDS", [])
    travel_excludes = taxonomy.get("TRAVEL_EXCLUDE_KEYWORDS", [])
    if any(k in title for k in travel_kws) and not any(ex in title for ex in travel_excludes):
        m |= MASK_TRAVEL

    cz = 0
    cuisine_bits = taxonomy["CUISINE_BITS"]
    for cname, bit in cuisine_bits.items():
        kws = taxonomy["CUISINE_KEYWORDS"].get(cname, [])
        if any(k in title for k in kws):
            cz |= bit

    return m, cz


def deduplicate_and_clean_recipes(recipes, taxonomy):
    """Removes non-recipe URLs/titles, strips tracking query params, and deduplicates by canonical URL then title."""
    cleaned = []
    removed = {"bad_url": 0, "bad_title": 0, "dup_url": 0, "dup_title": 0, "stripped_utm": 0}

    for r in recipes:
        orig_link = str(r.get("link") or "").strip()
        canon_link = canonicalize_url(orig_link)
        if canon_link != orig_link:
            removed["stripped_utm"] += 1
        if is_non_recipe_url(canon_link, taxonomy):
            removed["bad_url"] += 1
            continue
        if is_non_recipe_title(r.get("title")):
            removed["bad_title"] += 1
            continue
        copy_r = dict(r)
        copy_r["link"] = canon_link
        cleaned.append(copy_r)

    def merge_pair(existing, candidate):
        exist_is_gf = "GF" in existing.get("blog_name", "")
        cand_is_gf = "GF" in candidate.get("blog_name", "")
        if cand_is_gf and not exist_is_gf:
            winner, loser = dict(candidate), existing
        elif exist_is_gf and not cand_is_gf:
            winner, loser = dict(existing), candidate
        elif candidate.get("date", "") > existing.get("date", ""):
            winner, loser = dict(candidate), existing
        else:
            winner, loser = dict(existing), candidate

        merged_tags = sorted(set((winner.get("special_tags") or []) + (loser.get("special_tags") or [])))
        if merged_tags:
            winner["special_tags"] = merged_tags
        if not winner.get("ing") and loser.get("ing"):
            winner["ing"] = loser["ing"]
        if loser.get("is_trending") and not winner.get("is_trending"):
            winner["is_trending"] = True
            winner["trending_score"] = loser.get("trending_score", 0)
        return winner

    # Pass 1: Deduplicate by canonical URL
    by_url = {}
    for r in cleaned:
        key = normalize_url_key(r["link"])
        if key not in by_url:
            by_url[key] = r
        else:
            by_url[key] = merge_pair(by_url[key], r)
            removed["dup_url"] += 1

    # Pass 2: Deduplicate by exact title (preserving GF & ing)
    by_title = {}
    for r in by_url.values():
        tkey = r["title"]
        if tkey not in by_title:
            by_title[tkey] = r
        else:
            by_title[tkey] = merge_pair(by_title[tkey], r)
            removed["dup_title"] += 1

    result = list(by_title.values())
    result.sort(key=lambda x: x.get("date", ""), reverse=True)
    return result, removed


def annotate_and_compact_recipes(recipes, taxonomy):
    """Attaches precomputed bitmasks (m, cz) and strips empty/default fields to cut data.json size."""
    compacted = []
    for r in recipes:
        m, cz = compute_recipe_masks(r, taxonomy)
        item = {
            "blog_name": r["blog_name"],
            "title": r["title"],
            "link": r["link"],
            "image": r["image"],
            "date": r["date"],
            "m": m,
        }
        if cz:
            item["cz"] = cz
        if r.get("special_tags"):
            item["special_tags"] = r["special_tags"]
        if r.get("ing"):
            item["ing"] = r["ing"]
        if r.get("is_disruptor"):
            item["is_disruptor"] = True
        if r.get("is_trending"):
            item["is_trending"] = True
            item["trending_score"] = r.get("trending_score", 0)
        compacted.append(item)
    return compacted


def filter_recipes_by_category(recipes, cat, taxonomy):
    """Canonical category filter shared by SEO hub generation and validation tests (supports single & combo specs)."""
    kind = cat["kind"]
    val = cat.get("value")
    out = []
    cuisine_bits = taxonomy["CUISINE_BITS"]
    mood_bit_map = {
        "Fresh": MASK_FRESH,
        "Comfort": MASK_COMFORT,
        "Impress": MASK_IMPRESS,
        "Cozy": MASK_COZY,
    }

    for r in recipes:
        m = r.get("m")
        cz = r.get("cz", 0)
        if m is None:
            m, cz = compute_recipe_masks(r, taxonomy)
        tags = r.get("special_tags") or []

        if kind == "type":
            if val == "trending" and r.get("is_trending"):
                out.append(r)
            elif val == "meal" and (m & MASK_MEAL):
                out.append(r)
            elif val == "sweet" and (m & MASK_SWEET):
                out.append(r)
            elif val == "snack" and (m & MASK_SNACK):
                out.append(r)
        elif kind == "tag":
            if val == "Protein":
                if m & MASK_PROTEIN:
                    out.append(r)
            elif val == "Travel":
                if m & MASK_TRAVEL:
                    out.append(r)
            elif val in tags:
                out.append(r)
        elif kind == "diet":
            if val == "Nut Free" and not (m & MASK_HAS_NUT):
                out.append(r)
            elif val == "Soy Free" and not (m & MASK_HAS_SOY):
                out.append(r)
        elif kind == "cuisine":
            bit = cuisine_bits.get(val, 0)
            if bit and (cz & bit):
                out.append(r)
        elif kind == "combo":
            ok = True
            ctype = cat.get("type")
            if ctype == "meal" and not (m & MASK_MEAL):
                ok = False
            elif ctype == "sweet" and not (m & MASK_SWEET):
                ok = False
            elif ctype == "snack" and not (m & MASK_SNACK):
                ok = False
            elif ctype == "trending" and not r.get("is_trending"):
                ok = False

            if ok and cat.get("tags"):
                for tg in cat["tags"]:
                    if tg == "Protein":
                        if not (m & MASK_PROTEIN):
                            ok = False
                            break
                    elif tg == "Travel":
                        if not (m & MASK_TRAVEL):
                            ok = False
                            break
                    elif tg not in tags:
                        ok = False
                        break

            if ok and cat.get("any_tags"):
                matched_any = False
                for tg in cat["any_tags"]:
                    if tg == "Protein" and (m & MASK_PROTEIN):
                        matched_any = True
                        break
                    if tg == "Travel" and (m & MASK_TRAVEL):
                        matched_any = True
                        break
                    if tg in tags:
                        matched_any = True
                        break
                if not matched_any:
                    ok = False

            if ok and cat.get("diets"):
                for dt in cat["diets"]:
                    if dt == "Nut Free" and (m & MASK_HAS_NUT):
                        ok = False
                        break
                    if dt == "Soy Free" and (m & MASK_HAS_SOY):
                        ok = False
                        break

            if ok and cat.get("moods"):
                if not any(m & mood_bit_map.get(md, 0) for md in cat["moods"]):
                    ok = False

            if ok and cat.get("cuisines"):
                if not any(cz & cuisine_bits.get(cn, 0) for cn in cat["cuisines"]):
                    ok = False

            if ok and cat.get("keywords"):
                title_low = str(r.get("title") or "").lower()
                if not any(kw in title_low for kw in cat["keywords"]):
                    ok = False

            if ok:
                out.append(r)

    if val == "trending" or cat.get("type") == "trending":
        out.sort(key=lambda x: x.get("trending_score", 0), reverse=True)
    return out


TRENDING_ACTION_POINTS = {
    "watch_complete_xs": 1.5,   # < 15s clip (lowest of any real event; cannot clear hot floor alone)
    "watch_complete_s": 2.0,    # 15-29s clip (cannot clear hot floor alone)
    "watch_complete": 3.0,      # Legacy / unknown-duration watch completion
    "watch_complete_m": 3.0,    # 30-44s clip
    "click": 3.5,               # Homepage / browse click
    "click_similar": 4.0,       # Deliberate click from Similar Recipes
    "watch_complete_l": 4.0,    # 45-59s clip
    "watch_recipe_click": 4.5,  # Watch Short -> Full Recipe conversion
    "click_search": 5.0,        # Explicit search result click
    "watch_complete_60": 5.0,   # 60-89s (1 min+ full watch)
    "watch_complete_90": 5.5,   # 90s+ (capped at 5.5; stays below explicit Save/Meal Plan/Share)
    "save": 6.0,                # Bookmark recipe
    "watch_save": 6.0,          # Bookmark from Watch
    "meal_plan": 7.0,           # Manually added to Weekly Meal Plan
    "save_search": 7.0,         # Searched + bookmarked
    "share": 7.5,               # Shared recipe
    "watch_share": 7.5,         # Shared from Watch
    "share_search": 8.5,        # Searched + shared
}

TRENDING_IGNORED_ACTIONS = frozenset({
    "search_appear",
    "search_query",
    "filter_click",
    "mood_click",
    "feeling_lucky",
})

TRENDING_BURST_WINDOW_SEC = 300.0
TRENDING_BURST_CAP = 13.0


def get_trending_action_family(action):
    """Maps related action variants into canonical families for single-user session grouping."""
    if not action:
        return "other"
    if action in ("click", "click_search", "click_similar"):
        return "click"
    if action in ("save", "save_search", "watch_save"):
        return "save"
    if action in ("share", "share_search", "watch_share"):
        return "share"
    if action.startswith("watch_complete"):
        return "watch_complete"
    if action in ("meal_plan", "watch_recipe_click"):
        return action
    return action


def calculate_trending_map(
    interactions,
    valid_links_set,
    now_utc,
    half_life_days=3.0,
    min_hot_score=2.5,
    burst_window_sec=TRENDING_BURST_WINDOW_SEC,
    burst_cap=TRENDING_BURST_CAP,
):
    """Computes exponentially decayed trending scores with single-session burst diminishing returns.

    Events for the same link are grouped into virtual user sessions within `burst_window_sec`
    whenever their action families are distinct (e.g., 1 user clicking + reading + saving within
    5 minutes). Multiple distinct users firing the same action family (e.g., 5 users clicking a
    viral recipe simultaneously) open separate sessions and are never penalized.
    """
    events_by_link = {}
    latest_time = {}
    for row in interactions:
        link = row.get("link")
        action = row.get("action")
        ts = row.get("created_at_dt")
        if not link or link not in valid_links_set or not ts:
            continue
        if action in TRENDING_IGNORED_ACTIONS:
            continue
        try:
            weight_mult = max(0.0, float(row.get("weight", 1.0) if row.get("weight") is not None else 1.0))
        except (TypeError, ValueError):
            weight_mult = 1.0
        if weight_mult <= 0.0:
            continue
        pts = TRENDING_ACTION_POINTS.get(action, 1.0) * weight_mult
        family = get_trending_action_family(action)
        events_by_link.setdefault(link, []).append((ts, pts, family))
        if link not in latest_time or ts > latest_time[link]:
            latest_time[link] = ts

    scores = {}
    for link, evs in events_by_link.items():
        evs.sort(key=lambda item: item[0])
        sessions = []  # each: {"last_ts": dt, "families": set(), "pts": []}
        for ts, pts, family in evs:
            placed = False
            for sess in reversed(sessions):
                gap_sec = (ts - sess["last_ts"]).total_seconds()
                if gap_sec <= burst_window_sec and family not in sess["families"]:
                    sess["families"].add(family)
                    sess["pts"].append(pts)
                    if ts > sess["last_ts"]:
                        sess["last_ts"] = ts
                    placed = True
                    break
            if not placed:
                sessions.append({"last_ts": ts, "families": {family}, "pts": [pts]})

        total_score = 0.0
        for sess in sessions:
            ordered_pts = sorted(sess["pts"], reverse=True)
            session_raw = 0.0
            for idx, p in enumerate(ordered_pts):
                if idx == 0:
                    session_raw += p
                elif idx == 1:
                    session_raw += p * 0.45
                else:
                    session_raw += p * 0.20
            session_raw = min(session_raw, burst_cap)
            age_days = max(0.0, (now_utc - sess["last_ts"]).total_seconds() / 86400.0)
            weight = 0.5 ** (age_days / half_life_days)
            total_score += session_raw * weight

        scores[link] = total_score

    hot = {l: s for l, s in scores.items() if s >= min_hot_score}
    return hot, scores, latest_time



def optimize_image_url(url, width=600):
    """Applies safe native host resize hints (Photon, Blogger, Squarespace, Cloudinary, Imgix, Reddit)."""
    if not url or not isinstance(url, str) or not url.startswith("http"):
        return url
    try:
        parsed = urlparse(url)
        host = parsed.netloc.lower()
        q = parse_qs(parsed.query, keep_blank_values=True)

        # WordPress Jetpack Photon (i0..i3.wp.com)
        if re.match(r"^i[0-3]\.wp\.com$", host):
            q.pop("resize", None)
            q["w"] = [str(width)]
            q["ssl"] = ["1"]
            return urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, urlencode(q, doseq=True), parsed.fragment))

        # Blogger / Google User Content
        if host.endswith("bp.blogspot.com") or host.endswith("googleusercontent.com"):
            new_path = re.sub(r"/s\d+(?:-[a-z0-9-]+)?/", f"/s{width}/", parsed.path, flags=re.IGNORECASE)
            if new_path != parsed.path:
                return urlunparse((parsed.scheme, parsed.netloc, new_path, parsed.params, parsed.query, parsed.fragment))
            if re.search(r"=s\d+$", url, flags=re.IGNORECASE):
                return re.sub(r"=s\d+$", f"=w{width}", url, flags=re.IGNORECASE)

        # Squarespace CDN
        if host.endswith("squarespace-cdn.com"):
            q["format"] = ["500w" if width <= 500 else "750w"]
            return urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, urlencode(q, doseq=True), parsed.fragment))

        # Cloudinary
        if "cloudinary.com" in host and "/upload/" in parsed.path and "/w_" not in parsed.path:
            new_path = parsed.path.replace("/upload/", f"/upload/w_{width},f_auto,q_auto/", 1)
            return urlunparse((parsed.scheme, parsed.netloc, new_path, parsed.params, parsed.query, parsed.fragment))

        # Imgix
        if host.endswith("imgix.net"):
            q["w"] = [str(width)]
            q["auto"] = ["format,compress"]
            return urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, urlencode(q, doseq=True), parsed.fragment))

        # Reddit preview
        if host == "preview.redd.it":
            q["width"] = [str(max(width, 640))]
            return urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, urlencode(q, doseq=True), parsed.fragment))

        # Existing explicit ?w= query param larger than target
        if "w" in q and q["w"]:
            try:
                cur_w = int(q["w"][0])
                if cur_w > width:
                    q["w"] = [str(width)]
                    return urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, urlencode(q, doseq=True), parsed.fragment))
            except ValueError:
                pass
    except Exception:
        pass
    return url


def evaluate_feed_alerts(report_rows, streak_state=None, today_str=None, fail_threshold=3, stale_days=180):
    """
    Tracks consecutive failing/empty runs per feed and identifies:
      - failing_feeds: feeds whose status indicates error/empty for >= fail_threshold consecutive runs
      - stale_feeds: feeds with latest recipe date older than stale_days
    Returns (updated_streak_state, alerts_dict).
    """
    from datetime import datetime as _dt

    streaks = dict(streak_state or {})
    today_dt = _dt.strptime(today_str, "%Y-%m-%d") if today_str else _dt.utcnow()
    today_label = today_dt.strftime("%Y-%m-%d")

    failing_feeds = []
    stale_feeds = []

    for row in report_rows:
        name = row.get("name", "")
        if not name:
            continue
        status = str(row.get("status") or "")
        total = int(row.get("total") or 0)
        latest = str(row.get("latest") or "N/A")

        is_skipped = (
            status.strip().lower() == "skipped"
            or "quarantined" in status.lower()
            or status.strip().startswith("🛑")
        )
        is_error = (
            any(tok in status for tok in ("❌", "Error", "Failed", "Timeout", "Empty", "403", "404", "500", "502", "503"))
            or (total == 0 and not is_skipped)
        )

        prev = streaks.get(name, {"fail_streak": 0, "last_ok": None, "last_status": ""})
        if is_skipped:
            fail_streak = int(prev.get("fail_streak", 0))
            last_ok = prev.get("last_ok")
        elif is_error:
            fail_streak = int(prev.get("fail_streak", 0)) + 1
            last_ok = prev.get("last_ok")
        else:
            fail_streak = 0
            last_ok = today_label

        streaks[name] = {
            "fail_streak": fail_streak,
            "last_ok": last_ok,
            "last_status": status,
            "latest": latest,
        }

        if fail_streak >= fail_threshold:
            failing_feeds.append({
                "name": name,
                "fail_streak": fail_streak,
                "status": status,
                "total": total,
                "latest": latest,
            })

        if latest and latest != "N/A":
            try:
                latest_dt = _dt.strptime(latest[:10], "%Y-%m-%d")
                days_old = (today_dt - latest_dt).days
                if days_old >= stale_days:
                    stale_feeds.append({
                        "name": name,
                        "days_since_post": days_old,
                        "latest": latest[:10],
                        "total": total,
                    })
            except ValueError:
                pass

    failing_feeds.sort(key=lambda x: (-x["fail_streak"], x["name"]))
    stale_feeds.sort(key=lambda x: (-x["days_since_post"], x["name"]))

    alerts = {
        "updated": today_label,
        "fail_threshold": fail_threshold,
        "stale_days": stale_days,
        "failing_count": len(failing_feeds),
        "stale_count": len(stale_feeds),
        "failing_feeds": failing_feeds,
        "stale_feeds": stale_feeds,
    }
    return streaks, alerts


def _build_ingredient_regex(term):
    t = str(term or "").strip().lower()
    if not t:
        return None
    if t.endswith("y") and len(t) > 3:
        stem = re.escape(t[:-1])
        return re.compile(rf"\b{stem}(?:y|ies)\b", re.IGNORECASE)
    return re.compile(rf"\b{re.escape(t)}(?:e?s)?\b", re.IGNORECASE)


def match_ingredient_term(recipe, term, aliases=None):
    """Matches a single ingredient term (or alias) against a recipe title and `ing` array using word boundaries."""
    terms = [term] + list(aliases or [])
    title = str(recipe.get("title") or "")
    ing_list = [str(i).lower() for i in (recipe.get("ing") or [])]
    ing_blob = " | ".join(ing_list)
    for t in terms:
        tl = str(t or "").strip().lower()
        if not tl:
            continue
        if tl in ing_list:
            return True
        pat = _build_ingredient_regex(tl)
        if pat and (pat.search(title) or (ing_blob and pat.search(ing_blob))):
            return True
    return False


def filter_seasonal_recipes(recipes, taxonomy, month=None, produce=None):
    """Returns (season_info, matched_recipes) for a given calendar month (1-12) and optional produce item."""
    from datetime import datetime as _dt

    calendar = taxonomy.get("SEASONAL_CALENDAR") or {}
    m_num = int(month) if month is not None else _dt.utcnow().month
    if m_num < 1 or m_num > 12:
        m_num = _dt.utcnow().month
    season_info = dict(calendar.get(str(m_num)) or {
        "month": _dt(2026, m_num, 1).strftime("%B"),
        "season": "Seasonal",
        "emoji": "🌿",
        "tagline": "Fresh peak-season vegan produce",
        "items": [],
    })
    season_info["month_num"] = m_num
    items = list(season_info.get("items") or [])

    if produce:
        target = str(produce).strip().lower()
        matched = [r for r in recipes if match_ingredient_term(r, target)]
        return season_info, matched

    scored = []
    for idx, r in enumerate(recipes):
        hits = [it for it in items if match_ingredient_term(r, it)]
        if hits:
            scored.append((len(hits), float(r.get("trending_score") or 0), -idx, r, hits))
    scored.sort(key=lambda x: (x[0], x[1], x[2]), reverse=True)
    return season_info, [x[3] for x in scored]


# =============================================================================
# Non-Vegan Recipe Gatekeeper & Periodic Blogger Drift Auditor
# =============================================================================

NON_VEGAN_PIVOT_PATTERNS = [
    re.compile(r"\b(?:no longer|not)\s+(?:strictly\s+)?vegan(?:\s+anymore)?\b", re.IGNORECASE),
    re.compile(r"\b(?:stopped|quit|quitting|leaving|left)\s+(?:being\s+)?vegan(?:ism)?\b", re.IGNORECASE),
    re.compile(r"\b(?:why\s+i(?:'m|\s+am)?\s+)?(?:not|no\s+longer)\s+vegan\b", re.IGNORECASE),
    re.compile(r"\b(?:re-?introducing|introduced|adding\s+back|eating)\s+(?:animal\s+products|meat|eggs|fish|seafood|dairy)\s*(?:again|back)?\b", re.IGNORECASE),
    re.compile(r"\bgoing\s+back\s+to\s+eating\s+(?:meat|eggs|fish|dairy|animal\s+products)\b", re.IGNORECASE),
]

# Plant-based qualifiers that neutralize animal-named mock/substitute ingredients on the SAME line
PLANT_QUALIFIER_RE = re.compile(
    r"\b(?:"
    r"vegan|plant[- ]based|dairy[- ]free|egg[- ]free|eggless|meatless|non[- ]dairy|"
    r"fish[- ]free|cruelty[- ]free|faux|mock|imitation|substitute|alternative|replacement|"
    r"tofu|tempeh|seitan|tvp|soy|soya|soy\s+curls?|oat|almond|cashew|coconut|hemp|"
    r"rice|pea|flax|flaxseed|chia|aquafaba|chickpea|lentil|bean|jackfruit|mushroom|"
    r"shiitake|king\s+oyster|cauliflower|eggplant|aubergine|walnut|sunflower|pumpkin|"
    r"peanut|cocoa|cacao|apple|shea|nut|seed|kombu|kelp|nori|wakame|vegetable|veggie|"
    r"miyoko|violife|earth\s+balance|country\s+crock\s+plant|kite\s+hill|follow\s+your\s+heart|"
    r"just\s+egg|beyond|impossible|gardein|daring|meati|tuno|quorn\s+vegan|"
    r"nutritional\s+yeast|nooch|agar|pectin|maple|agave|date|dandelion|biscoff|annie'?s|"
    r"vegetarian\s+oyster|mushroom\s+oyster|vegan\s+worcestershire"
    r")\b",
    re.IGNORECASE,
)

# Phrases that mention animal words in completely vegan culinary contexts
SAFE_CULINARY_PHRASES_RE = re.compile(
    r"\b(?:"
    r"eggplant|butternut|butterhead|butter\s+lettuce|butter\s+beans?|buttercup\s+squash|"
    r"peanut\s+butter|almond\s+butter|cashew\s+butter|sunflower(?:\s+seed)?\s+butter|"
    r"sunbutter|pumpkin\s+seed\s+butter|cookie\s+butter|apple\s+butter|pumpkin\s+butter|"
    r"cocoa\s+butter|cacao\s+butter|shea\s+butter|nut\s+butter|seed\s+butter|biscoff\s+butter|"
    r"coconut\s+milk|almond\s+milk|oat\s+milk|soy\s+milk|soya\s+milk|rice\s+milk|"
    r"cashew\s+milk|hemp\s+milk|pea\s+milk|hazelnut\s+milk|macadamia\s+milk|pistachio\s+milk|"
    r"flax\s+milk|walnut\s+milk|plant\s+milk|non[- ]dairy\s+milk|dairy[- ]free\s+milk|"
    r"coconut\s+cream|cashew\s+cream|oat\s+cream|soy\s+cream|cream\s+of\s+tartar|"
    r"creamed\s+corn|creamed\s+coconut|cream\s+of\s+coconut|"
    r"oyster\s+mushrooms?|king\s+oyster(?:\s+mushrooms?)?|chicken\s+of\s+the\s+woods|"
    r"hen\s+of\s+the\s+woods|lobster\s+mushrooms?|beefsteak\s+tomato(?:es)?|lamb'?s\s+lettuce|"
    r"honeydew|honeynut|honeycrisp|honey\s+crisp|milkweed|milk\s+thistle|"
    r"poultry\s+seasoning|steak\s+seasoning|seafood\s+seasoning|chicken\s+seasoning|"
    r"chicken[- ]style|beef[- ]style|pork[- ]style|fish[- ]style|cheese[- ]style|cheddar[- ]style|"
    r"parmesan[- ]style|mayo[- ]style|beefless|chickenless|fishless|meatless|eggless|"
    r"chick'?n|chik'?n|ch\*cken|ch!cken|bac'?n|be'?f|cheeze|cheez|egg\s+replacer|"
    r"coconut\s+meat|nut\s*meat|avocado\s+meat|vegetarian\s+oyster\s+sauce|mushroom\s+oyster\s+sauce|"
    r"kombu\s+dashi|shiitake\s+dashi|kelp\s+dashi|mushroom\s+dashi"
    r")\b",
    re.IGNORECASE,
)

# Optional swap phrasing like "or vegan butter" / "or egg-free version" / "or maple syrup"
OPTIONAL_VEGAN_SWAP_RE = re.compile(
    r"\bor\s+(?:a\s+)?(?:vegan|plant[- ]based|dairy[- ]free|egg[- ]free|eggless|vegetarian|meatless|maple\s+syrup|agave)",
    re.IGNORECASE,
)

# Tier 1: Unambiguous animal ingredients that 100%-vegan blogs do NOT write unqualified
HARD_ANIMAL_INGREDIENT_PATTERNS = [
    ("chicken", re.compile(r"\b(?:chicken\s+(?:breast|thighs?|wings?|drumsticks?|tenders?|cutlets?|fillets?|broth|stock|bouillon|fat|skin|legs?|carcass)|rotisserie\s+chicken|ground\s+chicken|shredded\s+chicken|diced\s+chicken|cooked\s+chicken|boneless\s+(?:skinless\s+)?chicken)\b", re.IGNORECASE)),
    ("turkey", re.compile(r"\b(?:ground\s+turkey|turkey\s+(?:breast|thighs?|legs?|broth|stock|bacon|sausage|mince))\b", re.IGNORECASE)),
    ("beef", re.compile(r"\b(?:ground\s+beef|beef\s+(?:chuck|brisket|sirloin|tenderloin|short\s+ribs?|roast|stew\s+meat|mince|strips?|broth|stock|bouillon|tallow|fat)|ribeye|filet\s+mignon|flank\s+steak|skirt\s+steak|sirloin\s+steak)\b", re.IGNORECASE)),
    ("pork", re.compile(r"\b(?:pork\s+(?:belly|chops?|tenderloin|shoulder|loin|ribs?|butt|mince|fat)|ground\s+pork|pulled\s+pork|prosciutto|pancetta|guanciale|salami|pepperoni|mortadella|jamon|lard|schmaltz|tallow|suet)\b", re.IGNORECASE)),
    ("lamb/veal/duck", re.compile(r"\b(?:ground\s+lamb|lamb\s+(?:chops?|shanks?|shoulder|leg|mince)|veal|venison|bison|duck\s+(?:breast|legs?|fat|confit)|goose\s+fat)\b", re.IGNORECASE)),
    ("seafood/fish", re.compile(r"\b(?:salmon(?:\s+fillets?)?|tuna\s+(?:steaks?|fillets?|in\s+(?:oil|water)|cans?)|canned\s+tuna|cod\s+fillets?|tilapia|halibut|trout|mackerel|sardines?|anchov(?:y|ies)|anchovy\s+paste|shrimp|prawns?|langoustines?|crab\s+meat|lump\s+crab|lobster\s+tail|scallops?|clams?|mussels?|raw\s+oysters?|squid|calamari|octopus|fish\s+fillets?|white\s+fish|bonito\s+flakes?|katsuobushi|fish\s+sauce|oyster\s+sauce|shrimp\s+paste|belacan)\b", re.IGNORECASE)),
    ("eggs", re.compile(r"\b(?:(?:\d+(?:[./-]\d+)?|one|two|three|four|five|six|large|medium|small|extra[- ]large|whole|beaten|whisked|lightly\s+beaten|hard[- ]boiled|soft[- ]boiled|poached|fried|scrambled|organic|free[- ]range|pasture[- ]raised)\s+(?:(?:large|medium|small|whole|organic|free[- ]range|pasture[- ]raised|room[- ]temperature)\s+)*eggs?|egg\s+yolks?|egg\s+whites?|liquid\s+eggs?)\b", re.IGNORECASE)),
    ("gelatin/bone/whey", re.compile(r"\b(?:gelatin(?:e)?|collagen(?:\s+peptides?)?|bone\s+broth|whey(?:\s+protein)?|casein|ghee|clarified\s+butter|beeswax)\b", re.IGNORECASE)),
    ("dairy (explicit)", re.compile(r"\b(?:heavy\s+(?:whipping\s+)?cream|whipping\s+cream|double\s+cream|half[- ]and[- ]half|whole\s+milk|skim\s+milk|2%\s+milk|cow'?s?\s+milk|sweetened\s+condensed\s+milk|evaporated\s+milk|buttermilk|greek\s+yogh?urt|skyr|cottage\s+cheese|halloumi|burrata|paneer|pecorino(?:\s+romano)?|parmigiano[- ]reggiano|gruy[eè]re|camembert|brie\s+cheese|roquefort|gorgonzola|mascarpone|cr[eè]me\s+fra[iî]che|unsalted\s+butter|salted\s+butter|kewpie\s+mayo(?:nnaise)?)\b", re.IGNORECASE)),
    ("honey", re.compile(r"\b(?:raw\s+honey|wildflower\s+honey|manuka\s+honey|clover\s+honey|local\s+honey|hot\s+honey|honey)\b", re.IGNORECASE)),
]

# Tier 2: Ambiguous animal/dairy terms that some vegan bloggers use in shorthand (e.g. "1 tbsp butter")
SOFT_ANIMAL_INGREDIENT_PATTERNS = [
    ("butter", re.compile(r"\bbutter\b", re.IGNORECASE)),
    ("milk", re.compile(r"\bmilk\b", re.IGNORECASE)),
    ("cream cheese", re.compile(r"\bcream\s+cheese\b", re.IGNORECASE)),
    ("sour cream", re.compile(r"\bsour\s+cream\b", re.IGNORECASE)),
    ("cheese", re.compile(r"\b(?:parmesan|mozzarella|cheddar|feta|ricotta|monterey\s+jack|pepper\s+jack|gouda|swiss\s+cheese|goat\s+cheese|blue\s+cheese)\b", re.IGNORECASE)),
    ("yogurt", re.compile(r"\byogh?urt\b", re.IGNORECASE)),
    ("mayonnaise", re.compile(r"\bmayo(?:nnaise)?\b", re.IGNORECASE)),
    ("bacon/sausage/ham", re.compile(r"\b(?:bacon|sausage|ham|chorizo)\b", re.IGNORECASE)),
]

# Explicit non-vegan WordPress category/tag names (exact match after lowercasing)
NON_VEGAN_CATEGORY_TERMS = frozenset({
    "chicken", "chicken recipes", "poultry", "beef", "beef recipes", "pork", "pork recipes",
    "seafood", "seafood recipes", "fish", "fish recipes", "salmon", "shrimp", "shellfish",
    "turkey", "lamb", "duck", "meat", "meat recipes", "eggs", "egg recipes",
    "pescatarian", "non-vegan", "omnivore", "carnivore",
})

# Pre-fetch title keywords that warrant checking JSON-LD ingredients before admitting a post
SUSPICIOUS_TITLE_RE = re.compile(
    r"\b(?:"
    r"chicken|turkey|beef|steak|pork|bacon|ham|prosciutto|pancetta|salami|pepperoni|"
    r"lamb|veal|venison|duck|salmon|tuna|cod|tilapia|halibut|trout|mackerel|sardines?|"
    r"anchov(?:y|ies)|shrimp|prawns?|crab|lobster|scallops?|clams?|mussels?|oysters?|"
    r"squid|calamari|octopus|seafood|fish|eggs?|omelette?|frittata|quiche|shakshuka|"
    r"honey|greek\s+yogh?urt|cottage\s+cheese|halloumi|burrata|paneer|pecorino|parmigiano|"
    r"gruy[eè]re|brie|mascarpone|buttermilk|heavy\s+cream|brown\s+butter|bone\s+broth|"
    r"collagen|whey|ghee|kewpie"
    r")\b",
    re.IGNORECASE,
)


def detect_non_vegan_pivot_text(title="", summary=""):
    """Detects explicit blogger posts/announcements about leaving a vegan diet."""
    blob = f"{title or ''} {summary or ''}".strip()
    if not blob:
        return []
    hits = []
    for pat in NON_VEGAN_PIVOT_PATTERNS:
        m = pat.search(blob)
        if m:
            hits.append(m.group(0).strip())
    return hits


def _strip_safe_phrases(text):
    return SAFE_CULINARY_PHRASES_RE.sub(" ", str(text or ""))


def analyze_recipe_vegan_integrity(
    title="",
    categories=None,
    ingredient_lines=None,
    summary="",
    suitable_diets=None,
    url="",
):
    """
    Analyzes a recipe's title, RSS categories, JSON-LD ingredient lines, and diet metadata
    to detect non-vegan content while resisting false positives on vegan mock-meat/dairy blogs.

    Returns:
      {
        "is_non_vegan": bool,
        "needs_page_verify": bool,
        "is_pivot_post": bool,
        "confidence": "high" | "medium" | "none",
        "reasons": list[str],
      }
    """
    title_str = str(title or "").strip()
    summary_str = re.sub(r"<[^>]+>", " ", str(summary or "")).strip()
    cats = [str(c).strip() for c in (categories or []) if str(c).strip()]
    cats_lower = [c.lower() for c in cats]
    diets_lower = [str(d).strip().lower() for d in (suitable_diets or []) if str(d).strip()]
    ing_list = [str(x).strip() for x in (ingredient_lines or []) if str(x).strip()]

    reasons = []

    # 1. Explicit creator pivot announcement ("Why I'm No Longer Vegan", etc.)
    pivot_hits = detect_non_vegan_pivot_text(title_str, summary_str[:600])
    if pivot_hits:
        return {
            "is_non_vegan": True,
            "needs_page_verify": False,
            "is_pivot_post": True,
            "confidence": "high",
            "reasons": [f"pivot: {pivot_hits[0]}"],
        }

    # Check whether the recipe itself declares vegan/plant-based status in title, tags, URL, or schema
    has_vegan_title = bool(re.search(r"\b(?:vegan|plant[- ]based|dairy[- ]free|egg[- ]free)\b", title_str, re.IGNORECASE))
    has_vegan_cat = any(re.search(r"\b(?:vegan|plant[- ]based)\b", c) for c in cats_lower)
    has_vegan_schema = any("vegandiet" in d or d == "vegan" for d in diets_lower)
    has_vegan_url = bool(re.search(r"\bvegan\b", str(url or "").replace("-", " ").replace("/", " "), re.IGNORECASE))
    has_plant_anchor_in_title = bool(PLANT_QUALIFIER_RE.search(title_str))
    is_explicitly_marked_vegan = has_vegan_title or has_vegan_cat or has_vegan_schema or has_vegan_url

    # 2. Check explicit non-vegan categories/tags (e.g. "Chicken", "Seafood", "Pork")
    bad_cats = []
    if not has_vegan_cat:
        for c, cl in zip(cats, cats_lower):
            if cl in NON_VEGAN_CATEGORY_TERMS and not PLANT_QUALIFIER_RE.search(cl):
                bad_cats.append(c)

    # 3. Inspect real ingredient lines (highest precision signal)
    hard_hits = []
    soft_hits = []
    optional_swap_hits = []
    if ing_list:
        for raw_line in ing_list:
            line = re.sub(r"<[^>]+>", " ", raw_line).strip()
            if not line:
                continue
            # If the line offers "X or vegan/egg-free version", record as soft mixed signal rather than immediate hard fail
            if OPTIONAL_VEGAN_SWAP_RE.search(line):
                optional_swap_hits.append(line[:80])
                continue
            # If the ingredient line itself is plant-qualified (e.g. "vegan butter", "tofu", "almond milk"), it's safe
            if PLANT_QUALIFIER_RE.search(line):
                continue
            cleaned = _strip_safe_phrases(line)
            matched_hard = False
            for label, pat in HARD_ANIMAL_INGREDIENT_PATTERNS:
                m = pat.search(cleaned)
                if m:
                    hard_hits.append(f"ingredient({label}): {m.group(0).strip()}")
                    matched_hard = True
                    break
            if not matched_hard:
                for label, pat in SOFT_ANIMAL_INGREDIENT_PATTERNS:
                    m = pat.search(cleaned)
                    if m:
                        soft_hits.append(f"dairy/meat({label}): {m.group(0).strip()}")
                        break

        if hard_hits:
            reasons.extend(hard_hits[:4])
            if bad_cats:
                reasons.append(f"category: {', '.join(bad_cats[:2])}")
            return {
                "is_non_vegan": True,
                "needs_page_verify": False,
                "is_pivot_post": False,
                "confidence": "high",
                "reasons": reasons,
            }

        # Multiple unqualified soft animal/dairy ingredients when recipe isn't marked vegan
        if len(soft_hits) >= 2 and not is_explicitly_marked_vegan:
            reasons.extend(soft_hits[:4])
            if bad_cats:
                reasons.append(f"category: {', '.join(bad_cats[:2])}")
            return {
                "is_non_vegan": True,
                "needs_page_verify": False,
                "is_pivot_post": False,
                "confidence": "medium",
                "reasons": reasons,
            }

        # Explicit non-vegan category + at least 1 unqualified soft hit (or optional swap)
        if bad_cats and (soft_hits or optional_swap_hits):
            reasons.append(f"category: {', '.join(bad_cats[:2])}")
            reasons.extend((soft_hits or optional_swap_hits)[:2])
            return {
                "is_non_vegan": True,
                "needs_page_verify": False,
                "is_pivot_post": False,
                "confidence": "high",
                "reasons": reasons,
            }

        # Ingredients were inspected and came back clean!
        return {
            "is_non_vegan": False,
            "needs_page_verify": False,
            "is_pivot_post": False,
            "confidence": "none",
            "reasons": [],
        }

    # 4. Pre-fetch RSS / metadata-only check (no ingredient lines yet)
    cleaned_title = _strip_safe_phrases(title_str)
    title_suspect = bool(SUSPICIOUS_TITLE_RE.search(cleaned_title)) and not has_plant_anchor_in_title

    if bad_cats and title_suspect and not has_vegan_title:
        return {
            "is_non_vegan": True,
            "needs_page_verify": True,
            "is_pivot_post": False,
            "confidence": "medium",
            "reasons": [f"category: {', '.join(bad_cats[:2])}", f"title: {title_str[:80]}"],
        }

    if bad_cats or title_suspect:
        if bad_cats:
            reasons.append(f"category: {', '.join(bad_cats[:2])}")
        if title_suspect:
            reasons.append(f"suspicious_title: {title_str[:80]}")
        return {
            "is_non_vegan": False,
            "needs_page_verify": True,
            "is_pivot_post": False,
            "confidence": "none",
            "reasons": reasons,
        }

    return {
        "is_non_vegan": False,
        "needs_page_verify": False,
        "is_pivot_post": False,
        "confidence": "none",
        "reasons": [],
    }


def is_mixed_vegan_category_blog(blog_name="", feed_url=""):
    """Returns True for non-exclusive blogs that we ingest specifically via a vegan category/tag feed."""
    bn = str(blog_name or "").lower()
    u = str(feed_url or "").lower()
    if "(vegan recipes)" in bn or "(vegan)" in bn:
        return True
    if any(tok in u for tok in ("/vegan/", "/vegan-recipes/", "diettypes=vegan", "/tag/vegan", "/dietary/vegan")):
        return True
    return False


def evaluate_vegan_blogger_audit(
    audit_state,
    run_findings,
    today_str=None,
    strike_threshold=2,
    mixed_strike_threshold=3,
):
    """
    Merges per-run non-vegan recipe/pivot audit findings into persistent blogger audit state
    and automatically quarantines bloggers exhibiting non-vegan drift.

    Parameters:
      audit_state: existing dict loaded from .vegan_audit.json (or None)
      run_findings: dict[blog_name -> {
          "audited": bool,
          "is_mixed": bool,
          "pivot_posts": [{"title": str, "link": str, "reason": str}],
          "non_vegan_posts": [{"title": str, "link": str, "reasons": list[str]}],
          "checked_count": int,
      }]
    Returns (updated_audit_state, vegan_audit_alerts_dict).
    """
    from datetime import datetime as _dt

    today_label = today_str or _dt.utcnow().strftime("%Y-%m-%d")
    prev_bloggers = dict((audit_state or {}).get("bloggers") or {})
    bloggers = {}
    for bname, info in prev_bloggers.items():
        if isinstance(info, dict):
            bloggers[bname] = dict(info)

    newly_quarantined = []

    for bname, finding in (run_findings or {}).items():
        if not bname or not isinstance(finding, dict):
            continue
        prev = dict(bloggers.get(bname) or {})
        was_quarantined = bool(prev.get("quarantined"))
        is_mixed = bool(finding.get("is_mixed") or prev.get("is_mixed"))

        prev_flagged = list(prev.get("flagged_recipes") or [])
        flagged_by_link = {item.get("link"): item for item in prev_flagged if isinstance(item, dict) and item.get("link")}

        pivot_posts = list(finding.get("pivot_posts") or [])
        non_vegan_posts = list(finding.get("non_vegan_posts") or [])

        for p in pivot_posts:
            lnk = p.get("link") or p.get("title") or today_label
            flagged_by_link[lnk] = {
                "title": str(p.get("title") or "")[:140],
                "link": str(p.get("link") or ""),
                "reasons": [str(p.get("reason") or "pivot announcement")],
                "detected": today_label,
                "pivot": True,
            }

        for nv in non_vegan_posts:
            lnk = nv.get("link") or nv.get("title") or today_label
            flagged_by_link[lnk] = {
                "title": str(nv.get("title") or "")[:140],
                "link": str(nv.get("link") or ""),
                "reasons": list(nv.get("reasons") or [])[:4],
                "detected": today_label,
                "pivot": False,
            }

        # Keep most recent 10 flagged items per blogger
        merged_flagged = list(flagged_by_link.values())[-10:]
        has_pivot = any(item.get("pivot") for item in merged_flagged) or bool(pivot_posts)
        strikes = len(merged_flagged)
        threshold = mixed_strike_threshold if is_mixed else strike_threshold

        quarantined = was_quarantined
        reason = prev.get("reason") or ""

        if has_pivot:
            quarantined = True
            reason = f"Creator pivot announcement detected ({(pivot_posts[0].get('title') if pivot_posts else merged_flagged[-1].get('title')) or 'non-vegan update'})."
        elif strikes >= threshold:
            quarantined = True
            reason = f"Detected {strikes} non-vegan recipes across recent feed audits."
        elif strikes > 0:
            reason = f"{strikes} suspicious/non-vegan recipe blocked; monitoring."
        elif finding.get("audited") and not was_quarantined:
            reason = "Verified vegan on latest periodic audit."

        status = "quarantined" if quarantined else ("watch" if strikes > 0 else "clean")

        entry = {
            "status": status,
            "quarantined": quarantined,
            "is_mixed": is_mixed,
            "strikes": strikes,
            "reason": reason,
            "last_audited": today_label if finding.get("audited") else (prev.get("last_audited") or today_label),
            "checked_count": int(finding.get("checked_count") or prev.get("checked_count") or 0),
            "flagged_recipes": merged_flagged,
        }
        bloggers[bname] = entry

        if quarantined and not was_quarantined:
            newly_quarantined.append({
                "name": bname,
                "strikes": strikes,
                "reason": reason,
                "flagged_recipes": merged_flagged[-3:],
            })

    quarantined_list = []
    watch_list = []
    for bname, info in sorted(bloggers.items()):
        row = {
            "name": bname,
            "status": info.get("status", "clean"),
            "strikes": int(info.get("strikes") or 0),
            "reason": info.get("reason") or "",
            "last_audited": info.get("last_audited") or "",
            "flagged_recipes": (info.get("flagged_recipes") or [])[-3:],
        }
        if info.get("quarantined"):
            quarantined_list.append(row)
        elif info.get("status") == "watch":
            watch_list.append(row)

    updated_state = {
        "updated": today_label,
        "audit_interval_days": 7,
        "bloggers": bloggers,
    }
    alerts_summary = {
        "updated": today_label,
        "quarantined_count": len(quarantined_list),
        "watch_count": len(watch_list),
        "newly_quarantined": newly_quarantined,
        "quarantined_bloggers": quarantined_list,
        "watch_bloggers": watch_list,
    }
    return updated_state, alerts_summary



