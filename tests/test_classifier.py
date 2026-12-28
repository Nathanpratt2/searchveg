import json
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from recipe_classifier import (  # noqa: E402
    MASK_COMFORT,
    MASK_COZY,
    MASK_FRESH,
    MASK_HAS_NUT,
    MASK_HAS_SOY,
    MASK_IMPRESS,
    MASK_MEAL,
    MASK_PROTEIN,
    MASK_SNACK,
    MASK_SWEET,
    MASK_TRAVEL,
    annotate_and_compact_recipes,
    calculate_trending_map,
    canonicalize_url,
    compute_recipe_masks,
    deduplicate_and_clean_recipes,
    evaluate_feed_alerts,
    filter_recipes_by_category,
    filter_seasonal_recipes,
    is_non_recipe_title,
    is_non_recipe_url,
    load_taxonomy,
    match_ingredient_term,
    optimize_image_url,
)


class TestRecipeClassifier(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tax = load_taxonomy(os.path.join(ROOT, "taxonomy.json"))

    def test_meal_vs_sweet_disambiguation(self):
        cases = [
            ("Roasted Sweet Potato Chickpea Bowl", True, False),
            ("Vegan Chickpea Blondies", False, True),
            ("Black Bean Fudge Brownies", False, True),
            ("Crispy Tofu Pad Thai", True, False),
            ("Savory Herb Pot Pie", True, False),
            ("Classic Chocolate Chip Cookies", False, True),
            ("Creamy Mushroom Risotto", True, False),
        ]
        for title, expect_meal, expect_sweet in cases:
            m, _ = compute_recipe_masks({"title": title, "blog_name": "Test Blog"}, self.tax)
            self.assertEqual(bool(m & MASK_MEAL), expect_meal, f"Meal mismatch for: {title}")
            self.assertEqual(bool(m & MASK_SWEET), expect_sweet, f"Sweet mismatch for: {title}")

    def test_allergen_free_negation_and_ingredients(self):
        nut_free_m, _ = compute_recipe_masks(
            {"title": "Nut-Free Chocolate Cupcakes", "blog_name": "Test"},
            self.tax,
        )
        self.assertFalse(nut_free_m & MASK_HAS_NUT, "Nut-Free title should not flag MASK_HAS_NUT")

        nut_ing_m, _ = compute_recipe_masks(
            {"title": "Creamy Vegan Pasta", "blog_name": "Test", "ing": ["cashew", "garlic"]},
            self.tax,
        )
        self.assertTrue(nut_ing_m & MASK_HAS_NUT, "Cashew in ingredients must flag MASK_HAS_NUT")

        soy_free_m, _ = compute_recipe_masks(
            {"title": "Soy-Free Lentil Shepherd's Pie", "blog_name": "Test", "ing": ["lentil", "potato"]},
            self.tax,
        )
        self.assertFalse(soy_free_m & MASK_HAS_SOY)
        self.assertTrue(soy_free_m & MASK_PROTEIN)
        self.assertTrue(soy_free_m & MASK_COZY)

    def test_moods_and_cuisines(self):
        m, cz = compute_recipe_masks(
            {"title": "Spicy Thai Tofu Curry Noodles", "blog_name": "Test"},
            self.tax,
        )
        self.assertTrue(m & MASK_COZY)
        self.assertTrue(m & MASK_PROTEIN)
        self.assertTrue(cz & self.tax["CUISINE_BITS"]["Asian"])

        pasta_salad_m, pasta_salad_cz = compute_recipe_masks(
            {"title": "Italian Pesto Pasta Salad", "blog_name": "Test"},
            self.tax,
        )
        self.assertFalse(pasta_salad_m & MASK_FRESH, "Pasta salad is excluded from Fresh mood")
        self.assertTrue(pasta_salad_cz & self.tax["CUISINE_BITS"]["Italian"])

        impress_m, _ = compute_recipe_masks(
            {"title": "Easy Sheet Pan Broccoli", "blog_name": "Rainbow Plant Life"},
            self.tax,
        )
        self.assertTrue(impress_m & MASK_IMPRESS)
        self.assertTrue(bool(compute_recipe_masks({"title": "Crispy Smash Burger", "blog_name": "Test"}, self.tax)[0] & MASK_COMFORT))

    def test_compact_schema_strips_defaults(self):
        sample = [
            {
                "blog_name": "PlantYou",
                "title": "Crispy Tofu Bowl",
                "link": "https://example.com/1",
                "image": "https://example.com/1.jpg",
                "date": "2026-12-07T00:00:00+00:00",
                "is_disruptor": False,
                "is_trending": False,
                "trending_score": 0,
                "special_tags": [],
                "ing": [],
            },
            {
                "blog_name": "Vegan Richa",
                "title": "Indian Chana Masala",
                "link": "https://example.com/2",
                "image": "https://example.com/2.jpg",
                "date": "2026-12-07T00:00:00+00:00",
                "is_disruptor": True,
                "is_trending": True,
                "trending_score": 12.5,
                "special_tags": ["GF"],
                "ing": ["chickpea", "tomato"],
            },
        ]
        compacted = annotate_and_compact_recipes(sample, self.tax)
        self.assertNotIn("is_disruptor", compacted[0])
        self.assertNotIn("is_trending", compacted[0])
        self.assertNotIn("trending_score", compacted[0])
        self.assertNotIn("special_tags", compacted[0])
        self.assertNotIn("ing", compacted[0])
        self.assertIn("m", compacted[0])
        self.assertTrue(compacted[1]["is_trending"])
        self.assertEqual(compacted[1]["trending_score"], 12.5)
        self.assertTrue(compacted[1]["cz"] & self.tax["CUISINE_BITS"]["Indian"])

        nut_free_items = filter_recipes_by_category(compacted, {"kind": "diet", "value": "Nut Free"}, self.tax)
        self.assertEqual(len(nut_free_items), 2)

    def test_trending_exponential_decay(self):
        now = datetime(2026, 12, 8, 12, 0, 0, tzinfo=timezone.utc)
        valid = {"https://a.com/1", "https://a.com/2"}
        rows = [
            {"link": "https://a.com/1", "action": "share_search", "created_at_dt": now},
            {"link": "https://a.com/2", "action": "click", "created_at_dt": now - timedelta(days=3.0)},
            {"link": "https://a.com/2", "action": "search_appear", "created_at_dt": now},
            {"link": "https://unknown.com/x", "action": "share", "created_at_dt": now},
        ]
        hot, scores, _ = calculate_trending_map(rows, valid, now, half_life_days=3.0, min_hot_score=1.5)
        self.assertAlmostEqual(scores["https://a.com/1"], 8.5, places=4)
        self.assertAlmostEqual(scores["https://a.com/2"], 1.75, places=4)
        self.assertIn("https://a.com/1", hot)
        self.assertIn("https://a.com/2", hot)
        self.assertNotIn("https://unknown.com/x", scores)

    def test_snack_sides_drinks_classification(self):
        snack_titles = [
            "Creamy Garlic Hummus Dip",
            "Matcha Oat Milk Latte",
            "Crispy Homemade Sourdough Crackers",
            "Maple Pecan Granola",
            "5-Minute Tahini Dressing",
        ]
        for title in snack_titles:
            m, _ = compute_recipe_masks({"title": title, "blog_name": "Test"}, self.tax)
            self.assertTrue(bool(m & MASK_SNACK), f"Expected MASK_SNACK for: {title}")

        meal_m, _ = compute_recipe_masks({"title": "Creamy Mushroom Risotto", "blog_name": "Test"}, self.tax)
        self.assertFalse(bool(meal_m & MASK_SNACK), "Main meal risotto should not be MASK_SNACK")

        filtered = filter_recipes_by_category(
            [
                {"title": "Garlic Dip", "blog_name": "Test", "m": MASK_SNACK},
                {"title": "Mushroom Risotto", "blog_name": "Test", "m": MASK_MEAL},
            ],
            {"kind": "type", "value": "snack"},
            self.tax,
        )
        self.assertEqual(len(filtered), 1)
        self.assertEqual(filtered[0]["title"], "Garlic Dip")

    def test_hygiene_canonicalization_and_deduplication(self):
        self.assertEqual(
            canonicalize_url("https://example.com/tacos/?utm_source=rss&utm_medium=feed&page=2"),
            "https://example.com/tacos/?page=2",
        )
        self.assertTrue(is_non_recipe_url("https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-520/", self.tax))
        self.assertTrue(is_non_recipe_url("https://www.instagram.com/veganblog/", self.tax))
        self.assertTrue(is_non_recipe_url("https://www.youtube.com/watch?v=123", self.tax))
        self.assertTrue(is_non_recipe_url("https://example.com/", self.tax))
        self.assertTrue(is_non_recipe_url("https://example.com/2026/05/", self.tax))
        self.assertFalse(is_non_recipe_url("https://plantyou.com/garlic-dip/", self.tax))

        self.assertTrue(is_non_recipe_title("11 Vegan Cookie Recipes"))
        self.assertTrue(is_non_recipe_title("Best Foods for Gut Health"))
        self.assertFalse(is_non_recipe_title("5-Minute Garlic Dip"))

        sample = [
            {
                "blog_name": "Vegan Richa",
                "title": "Vegan Magic Bars",
                "link": "https://www.veganricha.com/magic-bars/?utm_source=rss",
                "date": "2026-12-01T00:00:00+00:00",
                "special_tags": ["Easy"],
                "ing": ["coconut", "pecan"],
            },
            {
                "blog_name": "Vegan Richa GF",
                "title": "Vegan Magic Bars (5 Layer)",
                "link": "https://www.veganricha.com/magic-bars/",
                "date": "2026-12-02T00:00:00+00:00",
                "special_tags": ["GF"],
            },
            {
                "blog_name": "Bad",
                "title": "Cloudflare Error 520",
                "link": "https://developers.cloudflare.com/error-520/",
                "date": "2026-12-02T00:00:00+00:00",
            },
        ]
        cleaned, stats = deduplicate_and_clean_recipes(sample, self.tax)
        self.assertEqual(len(cleaned), 1)
        self.assertEqual(stats["bad_url"], 1)
        self.assertEqual(stats["dup_url"], 1)
        self.assertEqual(cleaned[0]["link"], "https://www.veganricha.com/magic-bars/")
        self.assertEqual(sorted(cleaned[0]["special_tags"]), ["Easy", "GF"])
        self.assertEqual(cleaned[0]["ing"], ["coconut", "pecan"])

    def test_combo_categories_and_image_guardrails(self):
        from recipe_classifier import (
            extract_ingredients_from_text,
            is_suspicious_image_url,
            pick_best_hero_image,
        )

        ings = extract_ingredients_from_text("Creamy Garlic Tofu & Broccoli Curry with Coconut Milk")
        self.assertIn("tofu", ings)
        self.assertIn("broccoli", ings)
        self.assertIn("garlic", ings)
        self.assertIn("coconut", ings)

        self.assertTrue(is_suspicious_image_url("https://example.com/pixel-1x1.gif"))
        self.assertTrue(is_suspicious_image_url("https://example.com/avatar-gravatar.jpg"))
        self.assertFalse(is_suspicious_image_url("https://example.com/tofu-curry-1200x800.jpg"))

        hero = pick_best_hero_image([
            {"image": "https://example.com/site-logo.png"},
            {"image": "https://example.com/tofu-bowl.jpg"},
        ])
        self.assertEqual(hero, "https://example.com/tofu-bowl.jpg")

        sample = [
            {"title": "High-Protein Crispy Tofu Stir Fry", "blog_name": "Test", "special_tags": ["Easy"], "m": MASK_MEAL | MASK_PROTEIN, "cz": 16},
            {"title": "Gluten-Free Chocolate Chip Cookies", "blog_name": "Test", "special_tags": ["GF"], "m": MASK_SWEET, "cz": 0},
        ]
        hp_dinners = filter_recipes_by_category(
            sample,
            {"kind": "combo", "type": "meal", "tags": ["Protein"]},
            self.tax,
        )
        self.assertEqual(len(hp_dinners), 1)
        self.assertEqual(hp_dinners[0]["title"], "High-Protein Crispy Tofu Stir Fry")

        gf_desserts = filter_recipes_by_category(
            sample,
            {"kind": "combo", "type": "sweet", "tags": ["GF"]},
            self.tax,
        )
        self.assertEqual(len(gf_desserts), 1)
        self.assertEqual(gf_desserts[0]["title"], "Gluten-Free Chocolate Chip Cookies")

    def test_production_data_integrity(self):
        data_path = os.path.join(ROOT, "data.json")
        init_path = os.path.join(ROOT, "data-initial.json")
        self.assertTrue(os.path.exists(data_path))
        self.assertTrue(os.path.exists(init_path))
        with open(data_path, "r", encoding="utf-8") as f:
            recipes = json.load(f)
        self.assertGreater(len(recipes), 1000)
        snack_total = sum(1 for r in recipes if r.get("m", 0) & MASK_SNACK)
        self.assertGreater(snack_total, 1000)
        travel_total = sum(1 for r in recipes if r.get("m", 0) & MASK_TRAVEL)
        self.assertGreater(travel_total, 1000)
        ing_populated = sum(1 for r in recipes if isinstance(r.get("ing"), list) and len(r["ing"]) > 0)
        self.assertGreater(ing_populated / len(recipes), 0.60, "Expected >60% ingredient coverage in data.json")
        for r in recipes[:500]:
            self.assertIn("m", r)
            self.assertIsInstance(r["m"], int)
            self.assertTrue(r.get("link", "").startswith("http"))
            self.assertNotIn("utm_", r["link"].lower())
            self.assertNotIn("cloudflare.com", r["link"].lower())

    def test_image_optimization_and_feed_alerts(self):
        # Jetpack Photon
        self.assertIn(
            "w=600",
            optimize_image_url("https://i0.wp.com/example.com/photo.jpg?resize=1200%2C800&ssl=1", 600),
        )
        self.assertNotIn(
            "resize=",
            optimize_image_url("https://i0.wp.com/example.com/photo.jpg?resize=1200%2C800&ssl=1", 600),
        )
        # Blogger / GoogleUserContent
        self.assertEqual(
            optimize_image_url("https://1.bp.blogspot.com/-abc/def/s1600/pasta.jpg", 600),
            "https://1.bp.blogspot.com/-abc/def/s600/pasta.jpg",
        )
        # Squarespace CDN
        self.assertIn(
            "format=750w",
            optimize_image_url("https://images.squarespace-cdn.com/content/v1/abc/cake.jpg", 600),
        )
        # Cloudinary
        self.assertIn(
            "/upload/w_600,f_auto,q_auto/",
            optimize_image_url("https://res.cloudinary.com/demo/image/upload/v1/tacos.jpg", 600),
        )
        # Imgix
        imgix_opt = optimize_image_url("https://demo.imgix.net/bowl.jpg?w=1800", 600)
        self.assertIn("w=600", imgix_opt)
        self.assertIn("auto=format", imgix_opt)
        # Reddit preview
        self.assertIn(
            "width=640",
            optimize_image_url("https://preview.redd.it/abc123.jpg?auto=webp&s=xyz", 600),
        )
        # Existing ?w= larger than target
        self.assertIn("w=600", optimize_image_url("https://cdn.example.com/a.jpg?w=1400", 600))
        # Plain WordPress upload stays untouched
        plain = "https://minimalistbaker.com/wp-content/uploads/2025/01/soup.jpg"
        self.assertEqual(optimize_image_url(plain, 600), plain)

        # Feed alert streak tracking & staleness
        rows = [
            {"name": "Broken Blog", "status": "❌ HTTP 403", "total": 10, "latest": "2026-12-01"},
            {"name": "Recovered Blog", "status": "✅ OK", "total": 40, "latest": "2026-12-08"},
            {"name": "Paused Blog", "status": "Skipped", "total": 25, "latest": "2026-11-01"},
            {"name": "Dormant Blog", "status": "✅ OK", "total": 120, "latest": "2025-01-10"},
        ]
        prev_streaks = {
            "Broken Blog": {"fail_streak": 2, "last_ok": "2026-12-01", "last_status": "❌ HTTP 403"},
            "Recovered Blog": {"fail_streak": 4, "last_ok": "2026-11-20", "last_status": "❌ Timeout"},
            "Paused Blog": {"fail_streak": 3, "last_ok": "2026-11-01", "last_status": "❌ Error"},
        }
        new_streaks, alerts = evaluate_feed_alerts(
            rows,
            streak_state=prev_streaks,
            today_str="2026-12-09",
            fail_threshold=3,
            stale_days=180,
        )
        self.assertEqual(new_streaks["Broken Blog"]["fail_streak"], 3)
        self.assertEqual(new_streaks["Recovered Blog"]["fail_streak"], 0)
        self.assertEqual(new_streaks["Paused Blog"]["fail_streak"], 3)
        failing_names = {f["name"] for f in alerts["failing_feeds"]}
        self.assertIn("Broken Blog", failing_names)
        self.assertIn("Paused Blog", failing_names)
        self.assertNotIn("Recovered Blog", failing_names)
        stale_names = {s["name"] for s in alerts["stale_feeds"]}
        self.assertIn("Dormant Blog", stale_names)
        self.assertNotIn("Recovered Blog", stale_names)

    def test_ingredient_word_boundary_and_seasonal_calendar(self):
        # Word-boundary & plural matching (no false substring collisions)
        self.assertTrue(match_ingredient_term({"title": "Creamy Baked Oats"}, "oat"))
        self.assertFalse(match_ingredient_term({"title": "Crispy Chocolate Coated Almonds"}, "oat"))
        self.assertTrue(match_ingredient_term({"title": "Holiday Stuffed Squash with Cranberries"}, "cranberry"))
        self.assertTrue(match_ingredient_term({"title": "Tuscan White Bean Stew"}, "cannellini", aliases=["white bean"]))
        self.assertTrue(match_ingredient_term({"title": "Quick Green Bowl", "ing": ["jackfruit", "lime"]}, "jackfruit"))

        # Seasonal calendar coverage for all 12 months
        cal = self.tax.get("SEASONAL_CALENDAR") or {}
        self.assertEqual(len(cal), 12)
        for m in range(1, 13):
            self.assertIn(str(m), cal)
            self.assertGreaterEqual(len(cal[str(m)]["items"]), 6)

        sample = [
            {"title": "Roasted Sweet Potato & Cranberry Kale Salad", "ing": ["sweet potato", "cranberry", "kale"], "trending_score": 2.0},
            {"title": "Maple Brussels Sprouts", "ing": ["brussels sprout"], "trending_score": 1.0},
            {"title": "Fresh Summer Tomato Basil Zucchini Pasta", "ing": ["tomato", "basil", "zucchini"], "trending_score": 5.0},
        ]
        dec_info, dec_matches = filter_seasonal_recipes(sample, self.tax, month=12)
        self.assertEqual(dec_info["month"], "December")
        self.assertEqual(len(dec_matches), 2)
        self.assertEqual(dec_matches[0]["title"], "Roasted Sweet Potato & Cranberry Kale Salad")

        dec_cran_info, dec_cran = filter_seasonal_recipes(sample, self.tax, month=12, produce="cranberry")
        self.assertEqual(dec_cran_info["month"], "December")
        self.assertEqual(len(dec_cran), 1)

        jul_info, jul_matches = filter_seasonal_recipes(sample, self.tax, month=7)
        self.assertEqual(jul_info["month"], "July")
        self.assertEqual(len(jul_matches), 1)
        self.assertEqual(jul_matches[0]["title"], "Fresh Summer Tomato Basil Zucchini Pasta")

    def test_shorts_strip_www_preserves_leading_w(self):
        from fetch_shorts import extract_description_recipe_url, strip_www

        self.assertEqual(strip_www("www.wickedkitchen.com"), "wickedkitchen.com")
        self.assertEqual(strip_www("wickedkitchen.com"), "wickedkitchen.com")
        self.assertEqual(strip_www("woonheng.com"), "woonheng.com")
        self.assertEqual(strip_www("wellyourworld.com"), "wellyourworld.com")
        self.assertEqual(strip_www("WWW.WatchLearnEat.com"), "watchlearneat.com")

        matched = extract_description_recipe_url(
            "Gear: https://example.com/pan/ Full recipe: https://wickedkitchen.com/crispy-tofu/",
            "wickedkitchen.com",
        )
        self.assertEqual(matched, "https://wickedkitchen.com/crispy-tofu/")

    def test_shorts_meal_classification_accuracy(self):
        from fetch_shorts import classify_video

        actual_meals = [
            "30-Minute Creamy Tofu Ramen",
            "Black Bean Smash Tacos",
            "Vegan Stuffed Shells with Spinach and Ricotta",
            "Easy Minestrone Soup",
            "Quick 15-Minute Lentil Curry",
            "Buffalo Chickpea Mac and Cheese",
            "The Cozy Lentil Soup I Make When It Snows",
        ]
        for title in actual_meals:
            cats = classify_video(title, "", self.tax)
            self.assertIn("meal", cats, f"Expected 'meal' for: {title} (got {cats})")

        non_meals = [
            "Cold Brew Coffee in 2 hours!",
            "Best EVER Tiramisu Recipe",
            "Banana Bread! It's always a win!",
            "Garlic Dip Hack (Toum)",
            "CRISPY SMASHED BRUSSELS SPROUTS",
            "Cauliflower Alfredo Sauce",
            "Homemade Ferrero Rocher With Just 7 Ingredients!",
            "Best REAL Pumpkin Spice Latte! Refined Sugar Free",
            "Purple Baked Oats",
            "Vegan Brie (Better Brie)",
            "The Best Vegan Gravy",
            "How We Use Up the Last of the Curry Paste",
        ]
        for title in non_meals:
            cats = classify_video(title, "", self.tax)
            self.assertNotIn("meal", cats, f"Did not expect 'meal' for non-meal: {title} (got {cats})")

    def test_watch_video_trending_points(self):
        from datetime import datetime, timedelta, timezone
        from recipe_classifier import calculate_trending_map

        now = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
        rows = [
            {"link": "https://example.com/xs/", "action": "watch_complete_xs", "created_at_dt": now},
            {"link": "https://example.com/s/", "action": "watch_complete_s", "created_at_dt": now},
            {"link": "https://example.com/click/", "action": "click", "created_at_dt": now},
            {"link": "https://example.com/legacy/", "action": "watch_complete", "created_at_dt": now},
            {"link": "https://example.com/similar/", "action": "click_similar", "created_at_dt": now},
            {"link": "https://example.com/m/", "action": "watch_complete_m", "created_at_dt": now},
            {"link": "https://example.com/wrc/", "action": "watch_recipe_click", "created_at_dt": now},
            {"link": "https://example.com/cs/", "action": "click_search", "created_at_dt": now},
            {"link": "https://example.com/l/", "action": "watch_complete_l", "created_at_dt": now},
            {"link": "https://example.com/save/", "action": "save", "created_at_dt": now},
            {"link": "https://example.com/wsave/", "action": "watch_save", "created_at_dt": now},
            {"link": "https://example.com/plan/", "action": "meal_plan", "created_at_dt": now},
            {"link": "https://example.com/saves/", "action": "save_search", "created_at_dt": now},
            {"link": "https://example.com/share/", "action": "share", "created_at_dt": now},
            {"link": "https://example.com/wshare/", "action": "watch_share", "created_at_dt": now},
            {"link": "https://example.com/shares/", "action": "share_search", "created_at_dt": now},
            {"link": "https://example.com/60/", "action": "watch_complete_60", "created_at_dt": now},
            {"link": "https://example.com/90/", "action": "watch_complete_90", "created_at_dt": now},
            {"link": "https://www.youtube.com/shorts/abc123", "action": "watch_complete_60", "created_at_dt": now - timedelta(days=3)},
        ]
        valid = {r["link"] for r in rows}
        hot, scores, _ = calculate_trending_map(rows, valid, now, half_life_days=3.0)
        self.assertAlmostEqual(scores["https://example.com/xs/"], 1.5, places=2)
        self.assertAlmostEqual(scores["https://example.com/s/"], 2.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/click/"], 3.5, places=2)
        self.assertAlmostEqual(scores["https://example.com/legacy/"], 3.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/similar/"], 4.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/m/"], 3.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/wrc/"], 4.5, places=2)
        self.assertAlmostEqual(scores["https://example.com/cs/"], 5.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/l/"], 4.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/save/"], 6.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/wsave/"], 6.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/plan/"], 7.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/saves/"], 7.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/share/"], 7.5, places=2)
        self.assertAlmostEqual(scores["https://example.com/wshare/"], 7.5, places=2)
        self.assertAlmostEqual(scores["https://example.com/shares/"], 8.5, places=2)
        self.assertAlmostEqual(scores["https://example.com/60/"], 5.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/90/"], 5.5, places=2)
        self.assertAlmostEqual(scores["https://www.youtube.com/shorts/abc123"], 2.5, places=2)
        self.assertIn("https://www.youtube.com/shorts/abc123", hot)
        # Short clip completions (<30s) stay positive yet lowest of all events AND cannot clear 2.5 hot floor alone
        self.assertGreater(scores["https://example.com/xs/"], 0)
        self.assertLess(scores["https://example.com/xs/"], scores["https://example.com/click/"])
        self.assertNotIn("https://example.com/xs/", hot)
        self.assertNotIn("https://example.com/s/", hot)
        # Watch completion is capped at 5.5 so passive watching never outweighs Save / Meal Plan / Share
        self.assertLessEqual(scores["https://example.com/90/"], 5.5)
        self.assertLess(scores["https://example.com/90/"], scores["https://example.com/wsave/"])
        self.assertGreater(scores["https://example.com/90/"], scores["https://example.com/60/"])
        self.assertGreater(scores["https://example.com/60/"], scores["https://example.com/l/"])

    def test_trending_burst_and_viral_safeguards(self):
        from datetime import datetime, timedelta, timezone
        from recipe_classifier import calculate_trending_map

        now = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
        rows = [
            # 1 super-fan stacking 5 different actions in 45 seconds -> diminishing returns & capped at 13.0
            # Sorted pts: [7.5, 7.0, 6.0, 5.5, 4.5] -> 7.5 + 0.45*7.0 + 0.20*(6.0+5.5+4.5) = 13.85 -> capped at 13.0
            {"link": "https://example.com/superfan/", "action": "watch_complete_90", "created_at_dt": now - timedelta(seconds=45)},
            {"link": "https://example.com/superfan/", "action": "watch_recipe_click", "created_at_dt": now - timedelta(seconds=35)},
            {"link": "https://example.com/superfan/", "action": "watch_save", "created_at_dt": now - timedelta(seconds=25)},
            {"link": "https://example.com/superfan/", "action": "meal_plan", "created_at_dt": now - timedelta(seconds=15)},
            {"link": "https://example.com/superfan/", "action": "watch_share", "created_at_dt": now},
            # 5 distinct users clicking a viral recipe within 10 seconds -> NOT penalized (5 * 3.5 = 17.5)
            {"link": "https://example.com/viral/", "action": "click", "created_at_dt": now - timedelta(seconds=10)},
            {"link": "https://example.com/viral/", "action": "click", "created_at_dt": now - timedelta(seconds=8)},
            {"link": "https://example.com/viral/", "action": "click", "created_at_dt": now - timedelta(seconds=5)},
            {"link": "https://example.com/viral/", "action": "click", "created_at_dt": now - timedelta(seconds=2)},
            {"link": "https://example.com/viral/", "action": "click", "created_at_dt": now},
            # 2 distinct users watching a <15s Short -> clears 2.5 hot floor (3.0)
            {"link": "https://example.com/two-xs/", "action": "watch_complete_xs", "created_at_dt": now - timedelta(seconds=20)},
            {"link": "https://example.com/two-xs/", "action": "watch_complete_xs", "created_at_dt": now},
            # 1 user doing click_search (5.0) + save_search (7.0) within 30s -> 7.0 + 0.45*5.0 = 9.25
            {"link": "https://example.com/search-save/", "action": "click_search", "created_at_dt": now - timedelta(seconds=30)},
            {"link": "https://example.com/search-save/", "action": "save_search", "created_at_dt": now},
            # 1 user clicking out to read for 4 minutes then returning to save -> merged in 300s window (6.0 + 0.45*3.5 = 7.575)
            {"link": "https://example.com/read-save/", "action": "click", "created_at_dt": now - timedelta(seconds=240)},
            {"link": "https://example.com/read-save/", "action": "save", "created_at_dt": now},
            # Indirect halo weight (0.325) scales event cleanly so shared blog links don't clone 100% score onto 2 Shorts
            {"link": "https://www.youtube.com/shorts/halo1", "action": "click", "created_at_dt": now, "weight": 0.325},
        ]
        valid = {r["link"] for r in rows}
        hot, scores, _ = calculate_trending_map(rows, valid, now, half_life_days=3.0)
        self.assertAlmostEqual(scores["https://example.com/superfan/"], 13.0, places=2)
        self.assertAlmostEqual(scores["https://example.com/viral/"], 17.5, places=2)
        self.assertGreater(scores["https://example.com/viral/"], scores["https://example.com/superfan/"])
        self.assertAlmostEqual(scores["https://example.com/two-xs/"], 3.0, places=2)
        self.assertIn("https://example.com/two-xs/", hot)
        self.assertAlmostEqual(scores["https://example.com/search-save/"], 9.25, places=2)
        self.assertAlmostEqual(scores["https://example.com/read-save/"], 7.58, places=2)
        self.assertAlmostEqual(scores["https://www.youtube.com/shorts/halo1"], 3.5 * 0.325, places=3)
        self.assertNotIn("https://www.youtube.com/shorts/halo1", hot)

    def test_travel_classification(self):
        from fetch_shorts import classify_video

        portable = [
            "Chipotle Black Bean Burrito",
            "No-Bake Almond Butter Energy Bites",
            "Crispy Garlic Roasted Chickpeas",
            "Easy Overnight Oats",
        ]
        for title in portable:
            m, _ = compute_recipe_masks({"title": title, "blog_name": "Test"}, self.tax)
            self.assertTrue(bool(m & MASK_TRAVEL), f"Expected MASK_TRAVEL for: {title}")

        messy = [
            "Creamy Tomato Basil Soup",
            "Homemade Vegan Ice Cream",
            "Popcorn Tofu Bowl",
        ]
        for title in messy:
            m, _ = compute_recipe_masks({"title": title, "blog_name": "Test"}, self.tax)
            self.assertFalse(bool(m & MASK_TRAVEL), f"Did not expect MASK_TRAVEL for: {title}")

        filtered = filter_recipes_by_category(
            [
                {"title": "Tofu Wrap", "blog_name": "Test", "m": MASK_MEAL | MASK_TRAVEL},
                {"title": "Tomato Soup", "blog_name": "Test", "m": MASK_MEAL},
            ],
            {"kind": "tag", "value": "Travel"},
            self.tax,
        )
        self.assertEqual([r["title"] for r in filtered], ["Tofu Wrap"])
        self.assertIn("travel", classify_video("Protein-Packed Tofu Sandwich", "", self.tax))
        self.assertNotIn("travel", classify_video("Creamy Tomato Basil Soup", "", self.tax))

    def test_watch_popularity_scoring(self):
        from fetch_shorts import (
            build_curated_initial_slice,
            compute_video_popularity_scores,
            interleave_by_creator,
            parse_compact_views,
        )

        self.assertEqual(parse_compact_views("290K views"), 290_000)
        self.assertEqual(parse_compact_views("1.4M views"), 1_400_000)
        self.assertEqual(parse_compact_views("1,234 views"), 1_234)
        self.assertEqual(parse_compact_views("290 thousand views"), 290_000)
        self.assertEqual(parse_compact_views("No views"), 0)

        # Small-creator breakout (25K views on 5K creator median) should outrank mega-channel underperformer (25K on 120K median)
        # High like rate (6%) should outrank low like rate (1.2%) at identical views & creator baseline
        samples = [
            {"id": "small_avg1", "creator": "SmallKitchen", "title": "A", "views": 4_500},
            {"id": "small_avg2", "creator": "SmallKitchen", "title": "B", "views": 5_000},
            {"id": "small_avg3", "creator": "SmallKitchen", "title": "C", "views": 5_500},
            {"id": "small_hit", "creator": "SmallKitchen", "title": "Crispy Tofu Hit", "views": 25_000, "likes": 1_500, "recipe_url": "https://example.com/1", "published": "2026-12-10T00:00:00Z"},
            {"id": "mega_hi1", "creator": "MegaChannel", "title": "M1", "views": 110_000},
            {"id": "mega_hi2", "creator": "MegaChannel", "title": "M2", "views": 120_000},
            {"id": "mega_hi3", "creator": "MegaChannel", "title": "M3", "views": 130_000},
            {"id": "mega_flop", "creator": "MegaChannel", "title": "Mega Mild Clip", "views": 25_000, "likes": 300, "recipe_url": "https://example.com/2", "published": "2026-12-10T00:00:00Z"},
            {"id": "sv_trend", "creator": "IndieChef", "title": "Community Favorite Curry", "trending_score": 10.0, "recipe_url": "https://example.com/3", "published": "2026-12-10T00:00:00Z"},
        ]
        scored_n = compute_video_popularity_scores(samples)
        self.assertEqual(scored_n, len(samples))
        by_id = {v["id"]: v for v in samples}
        self.assertGreater(by_id["small_hit"]["pop"], by_id["mega_flop"]["pop"])
        self.assertGreater(by_id["sv_trend"]["pop"], 0.8)

        ranked_mega = interleave_by_creator(
            [
                {"id": "low", "creator": "CreatorX", "title": "Low Clip", "recipe_url": "https://x.com/low", "published": "2026-12-10T00:00:00Z", "pop": 0.12},
                {"id": "high", "creator": "CreatorX", "title": "Viral Clip", "recipe_url": "https://x.com/high", "published": "2026-12-10T00:00:00Z", "pop": 0.92},
            ],
            max_count=10,
        )
        self.assertEqual(ranked_mega[0]["id"], "high")

        # Initial slice quality score elevates high-pop Shorts over low-pop ones
        pool = [
            {"id": f"c{i}", "creator": f"Creator{i}", "title": f"Recipe {i}", "recipe_url": f"https://x.com/{i}", "recipe_match_type": "description", "categories": ["meal"], "published": "2026-12-10T00:00:00Z", "pop": 0.1 if i < 25 else 0.95}
            for i in range(40)
        ]
        sliced = build_curated_initial_slice(pool, 10)
        self.assertTrue(all(v["pop"] >= 0.9 for v in sliced))

    def test_shorts_compound_hashtag_expansion(self):
        from fetch_shorts import classify_video, make_video_slug

        cats = classify_video(
            "#veganlunch #vegansandwich #highproteinvegan #hothoney #veganrecipeshare",
            "",
            self.tax,
        )
        self.assertIn("meal", cats)
        self.assertIn("protein", cats)
        self.assertIn("travel", cats)
        slug = make_video_slug("#veganlunch #vegansandwich #highproteinvegan", "sejShQOJWD8")
        self.assertIn("vegan-lunch-vegan-sandwich", slug)
        self.assertTrue(slug.endswith("-sejShQOJWD8"))

    def test_vegan_integrity_analyzer_precision(self):
        from recipe_classifier import (
            analyze_recipe_vegan_integrity,
            detect_non_vegan_pivot_text,
            is_mixed_vegan_category_blog,
        )

        # False-positive resistance: vegan dishes with mock-meat/dairy & culinary idioms must pass cleanly
        safe_cases = [
            {
                "title": "Vegan Butter Chicken",
                "categories": ["Dinner", "Vegan"],
                "ingredient_lines": [
                    "14 oz extra-firm tofu",
                    "2 tbsp vegan butter",
                    "1 cup full-fat coconut milk",
                    "1 tbsp nutritional yeast",
                ],
            },
            {
                "title": "Steamed Silken Tofu with King Oyster Mushrooms",
                "categories": ["Asian", "Tofu"],
                "ingredient_lines": [
                    "1 block silken tofu",
                    "2 tbsp vegetarian oyster sauce",
                    "200 g king oyster mushrooms",
                    "1 tsp sesame oil",
                ],
            },
            {
                "title": "Crispy Buffalo Cauliflower Wings",
                "categories": ["Appetizers"],
                "ingredient_lines": [
                    "1 head cauliflower",
                    "1 cup unsweetened almond milk",
                    "1/2 cup buffalo hot sauce",
                    "1/4 cup dairy-free butter",
                ],
            },
            {
                "title": "Fudgy Peanut Butter Flax Egg Brownies",
                "categories": ["Desserts"],
                "ingredient_lines": [
                    "2 flax eggs (2 tbsp ground flaxseed + 5 tbsp water)",
                    "1/2 cup creamy peanut butter",
                    "1/4 cup cocoa butter",
                    "1/2 cup maple syrup",
                ],
            },
            {
                "title": "Roasted Butternut Squash Soup",
                "categories": ["Soups"],
                "ingredient_lines": [
                    "1 large butternut squash",
                    "1 cup coconut cream",
                    "2 cups vegetable broth",
                    "1 tsp poultry seasoning",
                ],
            },
            {
                "title": "Easy Stir-Fry Noodles",
                "categories": ["Noodles"],
                "ingredient_lines": [
                    "8 oz rice noodles",
                    "1 tbsp soy sauce",
                    "1 tbsp honey or maple syrup for vegan",
                ],
            },
        ]
        for case in safe_cases:
            verdict = analyze_recipe_vegan_integrity(**case)
            self.assertFalse(verdict["is_non_vegan"], f"False positive on vegan recipe: {case['title']} -> {verdict}")

        # Real non-vegan recipes must be flagged with high/medium confidence
        non_vegan_cases = [
            {
                "title": "Creamy Garlic Chicken Pasta",
                "categories": ["Dinner", "Chicken"],
                "ingredient_lines": ["1 lb boneless skinless chicken breast", "1 cup chicken broth", "8 oz pasta"],
            },
            {
                "title": "Honey Glazed Salmon",
                "categories": ["Seafood"],
                "ingredient_lines": ["4 salmon fillets", "3 tbsp raw honey", "2 tbsp soy sauce"],
            },
            {
                "title": "High-Protein Cottage Cheese Pancakes",
                "categories": ["Breakfast"],
                "ingredient_lines": ["1 cup cottage cheese", "2 large eggs", "1/2 cup Greek yogurt", "1/2 cup oats"],
            },
            {
                "title": "Garlic Shrimp Tacos",
                "categories": ["Seafood", "Dinner"],
                "ingredient_lines": ["1 lb large shrimp, peeled", "8 corn tortillas", "1 lime"],
            },
            {
                "title": "Loaded Pasta Bake",
                "categories": ["Dinner"],
                "ingredient_lines": ["3 tbsp butter", "1 cup grated parmesan", "6 slices bacon", "1 lb penne"],
            },
        ]
        for case in non_vegan_cases:
            verdict = analyze_recipe_vegan_integrity(**case)
            self.assertTrue(verdict["is_non_vegan"], f"Failed to detect non-vegan recipe: {case['title']}")

        # Pre-fetch suspicion check (before ingredient fetch)
        pre_suspect = analyze_recipe_vegan_integrity(title="Honey Garlic Salmon Bowl", categories=["Dinner"])
        self.assertTrue(pre_suspect["needs_page_verify"])
        pre_safe = analyze_recipe_vegan_integrity(title="Crispy Maple Garlic Tofu Bowl", categories=["Dinner"])
        self.assertFalse(pre_safe["needs_page_verify"])

        # Pivot announcements
        self.assertTrue(detect_non_vegan_pivot_text("How I Introduced Animal Products After 8 Years of Being Vegan"))
        self.assertTrue(detect_non_vegan_pivot_text("Life Update: Why I'm No Longer Vegan"))
        self.assertEqual(detect_non_vegan_pivot_text("10 Years Vegan — My Top 20 Weeknight Dinners"), [])

        pivot_verdict = analyze_recipe_vegan_integrity(
            title="Why I'm Not Vegan Anymore",
            summary="After 7 years I started eating eggs and fish again.",
        )
        self.assertTrue(pivot_verdict["is_non_vegan"])
        self.assertTrue(pivot_verdict["is_pivot_post"])

        # Mixed-category blog detector
        self.assertTrue(is_mixed_vegan_category_blog("Cookie and Kate (Vegan Recipes)", "https://cookieandkate.com/category/food-recipes/vegan/feed/"))
        self.assertFalse(is_mixed_vegan_category_blog("My Quiet Kitchen", "https://myquietkitchen.com/feed/"))

    def test_vegan_blogger_audit_lifecycle_and_quarantine(self):
        from recipe_classifier import evaluate_feed_alerts, evaluate_vegan_blogger_audit

        # 1) Clean audit -> stays clean
        state, alerts = evaluate_vegan_blogger_audit(
            {},
            {"My Quiet Kitchen": {"audited": True, "is_mixed": False, "pivot_posts": [], "non_vegan_posts": [], "checked_count": 3}},
            today_str="2026-12-28",
        )
        self.assertEqual(state["bloggers"]["My Quiet Kitchen"]["status"], "clean")
        self.assertEqual(alerts["quarantined_count"], 0)

        # 2) Single non-vegan recipe -> watch (1 strike, not yet quarantined)
        state, alerts = evaluate_vegan_blogger_audit(
            state,
            {
                "Drifting Blog": {
                    "audited": True,
                    "is_mixed": False,
                    "pivot_posts": [],
                    "non_vegan_posts": [{"title": "Honey Salmon", "link": "https://drift.test/salmon", "reasons": ["ingredient(seafood/fish): salmon"]}],
                    "checked_count": 3,
                }
            },
            today_str="2026-12-28",
        )
        self.assertEqual(state["bloggers"]["Drifting Blog"]["status"], "watch")
        self.assertFalse(state["bloggers"]["Drifting Blog"]["quarantined"])
        self.assertEqual(alerts["watch_count"], 1)

        # 3) Second distinct non-vegan recipe -> auto-quarantined
        state, alerts = evaluate_vegan_blogger_audit(
            state,
            {
                "Drifting Blog": {
                    "audited": True,
                    "is_mixed": False,
                    "pivot_posts": [],
                    "non_vegan_posts": [{"title": "Chicken Soup", "link": "https://drift.test/chicken", "reasons": ["ingredient(chicken): chicken breast"]}],
                    "checked_count": 3,
                }
            },
            today_str="2026-12-29",
        )
        self.assertEqual(state["bloggers"]["Drifting Blog"]["status"], "quarantined")
        self.assertTrue(state["bloggers"]["Drifting Blog"]["quarantined"])
        self.assertEqual(len(alerts["newly_quarantined"]), 1)
        self.assertEqual(alerts["newly_quarantined"][0]["name"], "Drifting Blog")

        # 4) Explicit pivot announcement -> immediate auto-quarantine on first strike
        state, alerts = evaluate_vegan_blogger_audit(
            state,
            {
                "Pivot Blog": {
                    "audited": True,
                    "is_mixed": False,
                    "pivot_posts": [{"title": "Why I'm No Longer Vegan", "link": "https://pivot.test/update", "reason": "pivot: no longer vegan"}],
                    "non_vegan_posts": [],
                    "checked_count": 1,
                }
            },
            today_str="2026-12-29",
        )
        self.assertTrue(state["bloggers"]["Pivot Blog"]["quarantined"])

        # 5) Mixed-category blog requires 3 strikes before quarantine
        state, alerts = evaluate_vegan_blogger_audit(
            state,
            {
                "Mixed Blog (Vegan Recipes)": {
                    "audited": True,
                    "is_mixed": True,
                    "pivot_posts": [],
                    "non_vegan_posts": [
                        {"title": "Post 1", "link": "https://mixed.test/1", "reasons": ["ingredient(honey): honey"]},
                        {"title": "Post 2", "link": "https://mixed.test/2", "reasons": ["ingredient(eggs): 2 eggs"]},
                    ],
                    "checked_count": 3,
                }
            },
            today_str="2026-12-29",
        )
        self.assertEqual(state["bloggers"]["Mixed Blog (Vegan Recipes)"]["status"], "watch")
        self.assertFalse(state["bloggers"]["Mixed Blog (Vegan Recipes)"]["quarantined"])

        # 6) Quarantined feed status is treated as paused, NOT a broken/failing feed
        _, feed_alerts = evaluate_feed_alerts(
            [{"name": "Drifting Blog", "status": "🛑 Quarantined (non-vegan drift)", "total": 0, "latest": "2026-12-20"}],
            {},
            today_str="2026-12-29",
        )
        self.assertEqual(feed_alerts["failing_count"], 0)

    def test_blogger_roster_and_quarantine_config(self):
        import re
        from fetch_shorts import is_quarantined_shorts_channel, load_quarantined_blogs

        # Verify The Foodie Takes Flight is quarantined in .vegan_audit.json and removed from shorts_channels.json
        quarantined = load_quarantined_blogs()
        self.assertIn("the foodie takes flight", quarantined)
        self.assertTrue(is_quarantined_shorts_channel({"name": "The Foodie Takes Flight", "blog_name": "The Foodie Takes Flight"}, quarantined))
        self.assertFalse(is_quarantined_shorts_channel({"name": "Nora Cooks", "blog_name": "Nora Cooks"}, quarantined))

        with open(os.path.join(ROOT, "shorts_channels.json"), "r", encoding="utf-8") as f:
            shorts_channels = json.load(f)
        self.assertFalse(any(ch.get("name") == "The Foodie Takes Flight" for ch in shorts_channels))

        # Verify fetch_recipes.py has The Foodie Takes Flight commented out and My Quiet Kitchen + Nourishing Amy active
        with open(os.path.join(ROOT, "fetch_recipes.py"), "r", encoding="utf-8") as f:
            fetch_src = f.read()
        self.assertIsNone(re.search(r'^\s*\("The Foodie Takes Flight",', fetch_src, re.MULTILINE))
        self.assertIsNotNone(re.search(r'^\s*\("My Quiet Kitchen",\s*"https://myquietkitchen\.com/feed/"', fetch_src, re.MULTILINE))
        self.assertIsNotNone(re.search(r'^\s*\("Nourishing Amy",\s*"https://nourishingamy\.com/feed/"', fetch_src, re.MULTILINE))

        with open(os.path.join(ROOT, "creator_summaries.json"), "r", encoding="utf-8") as f:
            summaries = json.load(f)
        self.assertIn("My Quiet Kitchen", summaries)
        self.assertIn("Nourishing Amy", summaries)


if __name__ == "__main__":
    unittest.main(verbosity=2)

