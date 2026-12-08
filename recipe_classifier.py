import json
import os
import re

MASK_MEAL = 1
MASK_SWEET = 2
MASK_PROTEIN = 4
MASK_HAS_NUT = 8
MASK_HAS_SOY = 16
MASK_FRESH = 32
MASK_COMFORT = 64
MASK_IMPRESS = 128
MASK_COZY = 256

FREE_NEGATION_RE = re.compile(
    r"\b(?:nut|peanut|almond|cashew|walnut|pecan|hazelnut|pistachio|macadamia|soy|soya|tofu|gluten|dairy|oil|sugar)[-\s]?free\b",
    re.IGNORECASE,
)

def load_taxonomy(path="taxonomy.json"):
    base = os.path.dirname(os.path.abspath(__file__))
    target = path if os.path.isabs(path) else os.path.join(base, path)
    with open(target, "r", encoding="utf-8") as f:
        return json.load(f)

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

    cz = 0
    cuisine_bits = taxonomy["CUISINE_BITS"]
    for cname, bit in cuisine_bits.items():
        kws = taxonomy["CUISINE_KEYWORDS"].get(cname, [])
        if any(k in title for k in kws):
            cz |= bit

    return m, cz

def annotate_and_compact_recipes(recipes, taxonomy):
    """Attaches precomputed bitmasks (m, cz) and strips empty/default fields to cut data.json size ~40%."""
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
    """Canonical category filter shared by SEO hub generation and validation tests."""
    kind = cat["kind"]
    val = cat["value"]
    out = []
    cuisine_bits = taxonomy["CUISINE_BITS"]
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
        elif kind == "tag":
            if val == "Protein":
                if m & MASK_PROTEIN:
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

    if val == "trending":
        out.sort(key=lambda x: x.get("trending_score", 0), reverse=True)
    return out

def calculate_trending_map(interactions, valid_links_set, now_utc, half_life_days=3.0, min_hot_score=1.5):
    """Computes exponentially decayed trending scores from interaction events."""
    scores = {}
    latest_time = {}
    for row in interactions:
        link = row.get("link")
        action = row.get("action")
        ts = row.get("created_at_dt")
        if not link or link not in valid_links_set or not ts:
            continue
        if action in ("search_appear", "search_query", "filter_click", "mood_click", "feeling_lucky"):
            continue
        age_days = max(0.0, (now_utc - ts).total_seconds() / 86400.0)
        weight = 0.5 ** (age_days / half_life_days)
        if action in ("share_search", "save_search"):
            pts = 8
        elif action == "share":
            pts = 7
        elif action in ("save", "click_search"):
            pts = 6
        elif action == "click":
            pts = 4
        else:
            pts = 1
        scores[link] = scores.get(link, 0.0) + pts * weight
        if link not in latest_time or ts > latest_time[link]:
            latest_time[link] = ts

    hot = {l: s for l, s in scores.items() if s >= min_hot_score}
    return hot, scores, latest_time
