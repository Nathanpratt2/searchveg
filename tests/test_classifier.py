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
    MASK_SWEET,
    annotate_and_compact_recipes,
    calculate_trending_map,
    compute_recipe_masks,
    filter_recipes_by_category,
    load_taxonomy,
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
        self.assertAlmostEqual(scores["https://a.com/1"], 8.0, places=4)
        self.assertAlmostEqual(scores["https://a.com/2"], 2.0, places=4)
        self.assertIn("https://a.com/1", hot)
        self.assertIn("https://a.com/2", hot)
        self.assertNotIn("https://unknown.com/x", scores)

    def test_production_data_integrity(self):
        data_path = os.path.join(ROOT, "data.json")
        init_path = os.path.join(ROOT, "data-initial.json")
        self.assertTrue(os.path.exists(data_path))
        self.assertTrue(os.path.exists(init_path))
        with open(data_path, "r", encoding="utf-8") as f:
            recipes = json.load(f)
        self.assertGreater(len(recipes), 1000)
        for r in recipes[:500]:
            self.assertIn("m", r)
            self.assertIsInstance(r["m"], int)
            self.assertTrue(r.get("link", "").startswith("http"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
