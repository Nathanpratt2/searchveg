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

        is_skipped = status.strip().lower() == "skipped"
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


