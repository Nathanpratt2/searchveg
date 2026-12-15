import feedparser
import json
import requests
import cloudscraper
from bs4 import BeautifulSoup
from datetime import datetime, timedelta, timezone
from dateutil import parser
from urllib.parse import urljoin, urlparse
import time
import random
import os
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from requests.adapters import HTTPAdapter
from requests.packages.urllib3.util.ssl_ import create_urllib3_context
from requests.packages.urllib3.poolmanager import PoolManager
from recipe_classifier import (
    load_taxonomy,
    compute_recipe_masks,
    annotate_and_compact_recipes,
    filter_recipes_by_category,
    calculate_trending_map,
    canonicalize_url,
    deduplicate_and_clean_recipes,
    enrich_missing_ingredients_from_titles,
    evaluate_feed_alerts,
    filter_seasonal_recipes,
    is_non_recipe_title,
    is_non_recipe_url,
    is_suspicious_image_url,
    match_ingredient_term,
    optimize_image_url,
    pick_best_hero_image,
)

TAXONOMY = load_taxonomy()

# Selenium Imports for robust fallback
try:
    from selenium import webdriver
    from selenium.webdriver.chrome.options import Options
    from selenium.webdriver.chrome.service import Service
    from selenium.webdriver.common.by import By
    from selenium.webdriver.support.ui import WebDriverWait
    from selenium.webdriver.support import expected_conditions as EC
    from webdriver_manager.chrome import ChromeDriverManager
    SELENIUM_AVAILABLE = True
except ImportError:
    SELENIUM_AVAILABLE = False
    print("⚠️ Selenium modules not found. Install 'selenium' and 'webdriver-manager' for better results.")

# --- CONFIGURATION ---
# Format: ("Blog Name", "Feed URL", ["SPECIAL_TAGS"])

TOP_BLOGGERS = [
    ("PlantYou", "https://plantyou.com/feed/", ["WFPB"]),#html scrapping was not working
    ("Mary's Test Kitchen", "https://www.marystestkitchen.com/feed/", []), #She can stay here - do not need all of her back catalog
    ("Jessica in the Kitchen", "https://jessicainthekitchen.com/feed", []),#html scrapping was not working
    ("Justine Cooks Vegan", "https://justinecooksvegan.com/feed/",[]),
    #("Mouthwatering Vegan", "https://www.mouthwateringvegan.com/feed/",[]),
    ("Yup It's Vegan", "https://yupitsvegan.com/feed/",[]),
    ("Forks Over Knives", "https://www.forksoverknives.com/all-recipes/feed", ["WFPB"]),
    ("Gimme Some Oven (Vegan Recipes)", "https://www.gimmesomeoven.com/dietary/vegan/feed/",[]),
    ("ZardyPlants", "https://zardyplants.com/feed/", ["WFPB", "Budget"]),
    ("Justine Snacks (Vegan Recipes)", "https://justinesnacks.com/category/special-diets/vegan/feed/", []),
    ("Sweet Potato Soul", "https://sweetpotatosoul.com/feed/",[]),
    ("A Couple Cooks (Vegan Recipes)", "https://www.acouplecooks.com/tag/vegan/feed/",[]),
    ("Pinch of Yum (Vegan Recipes)", "https://pinchofyum.com/recipes/vegan/feed", []),
    ("Watch Learn Eat", "https://watchlearneat.com/vegan-recipes/feed/", ["Easy"]), 
    ("Dr. Vegan", "https://drveganblog.com/feed/", ["Easy"]),
    ("Make It Dairy Free", "https://makeitdairyfree.com/feed/",[]), 
    ("Rainbow Nourishments", "https://www.rainbownourishments.com/feed/",[]), 
    ("Connoisseurus Veg", "https://www.connoisseurusveg.com/feed/",[]),
    ("The Little Blog of Vegan", "https://www.thelittleblogofvegan.com/feed/",[]),
    ("Holistic Chef Academy", "https://holisticchefacademy.com/feed/", []),
    ("The Banana Diaries", "https://thebananadiaries.com/feed/", []),
    #("Vegan Recipe Club", "https://www.veganrecipeclub.org.uk/feed/", []),
    #("Messy Vegan Cook", "https://messyvegancook.com/feed/", []),
    ("Full of Plants", "https://fullofplants.com/feed/", []),
    ("Ambitious Kitchen (Vegan Recipes)", "https://www.ambitiouskitchen.com/feed/?diettypes=vegan", []),
    ("My Darling Vegan", "https://www.mydarlingvegan.com/feed/", []),
    ("From My Bowl", "https://frommybowl.com/feed/", []),
    ("The First Mess", "https://thefirstmess.com/feed/", []),
    ("A Virtual Vegan", "https://avirtualvegan.com/feed/", []),
    ("The Hidden Veggies", "https://thehiddenveggies.com/feed/", ["Budget"]),
    ("The Full Helping (Vegan Recipes)", "https://www.thefullhelping.com/feed/", []),
    ("Lazy Cat Kitchen", "https://www.lazycatkitchen.com/feed/", []),
    ("Flora & Vino", "https://www.floraandvino.com/feed/", ["WFPB"]),
    ("Sarah's Vegan Kitchen", "https://sarahsvegankitchen.com/feed/", []),
    ("The Foodie Takes Flight", "https://thefoodietakesflight.com/feed/", ["Easy"]),
    ("Eat Figs, Not Pigs", "https://www.eatfigsnotpigs.com/feed/", []),
    ("Plant Power Couple", "https://www.plantpowercouple.com/feed/", ["Easy"]),
    #("Ann Arbor Vegan Kitchen", "https://annarborvegankitchen.com/feed/", ["WFPB"]),
    ("The Conscious Plant Kitchen", "https://www.theconsciousplantkitchen.com/feed/", []),
    ("NutritionFacts.org", "https://nutritionfacts.org/topics/recipes/feed/", ["WFPB"]),
    ("Strength and Sunshine", "https://strengthandsunshine.com/feed/", ["Easy", "GF"]),
    ("Vegan Heaven", "https://veganheaven.org/feed/", []),
    ("The Plant-Based RD", "https://plantbasedrdblog.com/feed/", []),
    ("Rabbit and Wolves", "https://www.rabbitandwolves.com/feed/", []),
    ("Plant Baes", "https://plantbaes.com/feed/", []),
    ("The Stingy Vegan", "https://thestingyvegan.com/feed/", ["Easy", "Budget"]),
    ("The Vegan 8", "https://thevegan8.com/feed/", ["Easy", "Budget"]),
    ("Chef Bai", "https://www.chefbai.kitchen/blog?format=rss", []),
    #("Big Box Vegan", "https://bigboxvegan.com/feed/", []),
    ("Veggiekins", "https://veggiekinsblog.com/feed/", ["Easy", "GF"]),
    ("HealthyGirl Kitchen", "https://healthygirlkitchen.com/feed/", []),
    ("Monkey & Me Kitchen Adventures", "https://monkeyandmekitchenadventures.com/feed/", []),
    ("Vegan in the Freezer", "https://veganinthefreezer.com/feed/", []),
    ("Running on Real Food", "https://runningonrealfood.com/feed/", ["WFPB"]),
    ("Elavegan", "https://elavegan.com/feed/", ["GF"]),
    ("Earth to Veg", "https://earthtoveg.com/feed/", []),
    ("Unconventional Baker", "https://www.unconventionalbaker.com/feed/", ["GF"]),
    ("One Arab Vegan", "https://www.onearabvegan.com/feed/", []),
    ("Love and Lemons (Vegan Recipes)", "https://www.loveandlemons.com/category/recipes/vegan/feed/", []),
    ("Healthy Little Vittles", "https://healthylittlevittles.com/feed/", ["GF"]),
    ("The Korean Vegan", "https://thekoreanvegan.com/feed/", []),
    ("Vegan Richa", "https://www.veganricha.com/feed/", []),
    ("Rainbow Plant Life GF", "https://rainbowplantlife.com/diet/gluten-free/feed/", ["GF"]),
    ("Rainbow Plant Life", "https://rainbowplantlife.com/feed/", []),
    ("Dreena Burton", "https://dreenaburton.com/feed/", ["WFPB"]),
    ("Nora Cooks", "https://www.noracooks.com/feed/", []),
    #("Baking Hermann", "https://bakinghermann.com/feed/", []),
    ("Vegan Richa GF", "https://www.veganricha.com/category/gluten-free/feed/", ["GF"]),
    ("The Edgy Veg", "https://www.theedgyveg.com/feed/", []),
    ("Cookie and Kate (Vegan Recipes)", "https://cookieandkate.com/category/food-recipes/vegan/feed/", []),
    #("BOSH! TV", "https://www.bosh.tv/feed/", []),
    ("Simple Vegan Blog", "https://simpleveganblog.com/feed/", []),
    ("Hot For Food", "https://www.hotforfoodblog.com/feed/", []),
    ("My Goodness Kitchen", "https://mygoodnesskitchen.com/feed/", []),
    ("VegNews", "https://vegnews.com/feed.rss", []),
    ("Sweet Simple Vegan", "https://sweetsimplevegan.com/feed/", []),
    ("Bianca Zapatka", "https://biancazapatka.com/en/feed/", []),
    #("The Cheap Lazy Vegan", "https://thecheaplazyvegan.com/feed/", ["Budget", "Easy"]),
    ("It Doesn't Taste Like Chicken", "https://itdoesnttastelikechicken.com/feed/", []),
    ("The Post-Punk Kitchen", "https://www.theppk.com/feed/", []),
    ("Steamy Vegan", "https://steamyvegan.com/feed/", []),
    ("Healthier Steps", "https://healthiersteps.com/feed/", []),
    ("Choosing Chia (Vegan Recipes)", "https://choosingchia.com/category/diet/vegan/feed/", ["Easy"]),
    ("Cadry's Kitchen", "https://cadryskitchen.com/feed/", []),
    ("Plant-Based on a Budget", "https://plantbasedonabudget.com/feed/", ["Budget"]),
    ("Namely Marly", "https://namelymarly.com/category/vegan-recipes/feed/", []),
    ("Gretchen's Vegan Bakery", "https://www.gretchensveganbakery.com/feed/", []),
    ("Vegan Yack Attack", "https://veganyackattack.com/feed/", []),
    ("The Burger Dude", "https://theeburgerdude.com/feed/", []),
    ("My Vegan Minimalist", "https://myveganminimalist.com/feed/", []),
    ("Addicted to Dates", "https://addictedtodates.com/feed/", []),
    ("Rhian's Recipes", "https://www.rhiansrecipes.com/feed/", ["GF"]),
    ("Domestic Gothess", "https://domesticgothess.com/feed/", []),
    ("Vegan Huggs", "https://veganhuggs.com/feed/", []),
    ("Shane & Simple", "https://shaneandsimple.com/feed/", ["WFPB"]),
    ("Vegan Cocotte", "https://vegancocotte.com/feed/", []),
    ("Plant-Based Folk", "https://www.plantbasedfolk.com/feed/", []),
    ("The Vegan Larder", "https://theveganlarder.com/feed/", []),
    ("Veggie Inspired", "https://www.veggieinspired.com/feed/", []),
    ("WoonHeng", "https://woonheng.com/feed/", []),
    ("The Viet Vegan", "https://thevietvegan.com/feed/", []),
    ("Dora's Table", "https://dorastable.com/feed/", []),
]

DISRUPTORS = []

# --- DIRECT HTML SCRAPING SOURCES ---

HTML_SOURCES = [
    ("Pick Up Limes", ("https://www.pickuplimes.com/recipe/?sb=&public=on&page={}", 1, 1), [], "custom_pul"),#not able to do RSS feed on this one
    
#("Justine Cooks Vegan", ("https://justinecooksvegan.com/category/recipes/page/{}//", 1, 1),[], "wordpress"),
#("Mouthwatering Vegan", "https://www.mouthwateringvegan.com/recipes/",[], "wordpress"),
#("Yup It's Vegan", ("https://yupitsvegan.com/page/{}/?s=+", 1, 1),[], "wordpress"),
   #("Forks Over Knives", "https://www.forksoverknives.com/all-recipes/", ["WFPB"], "wordpress"),#maxed out
    #("Gimme Some Oven (Vegan Recipes)", ("https://www.gimmesomeoven.com/dietary/vegan/page/{}/", 1, 1), [], "wordpress"),
        #("ZardyPlants", ("https://zardyplants.com/category/recipes/page/{}/", 1, 1), ["WFPB", "Budget"], "wordpress"),
    #("High Carb Hannah", ("https://highcarbhannah.co/pages/recipes?page={}", 1, 1), [], "wordpress"),
    #("SO VEGAN", "https://www.wearesovegan.com/recipes", [], "squarespace"),
    ("The Whole Food Plant Based Cooking Show", ("https://plantbasedcookingshow.com/category/recipes/page/{}/", 1, 1), ["WFPB"], "wordpress"),
        #("Justine Snacks (Vegan Recipes)", ("https://justinesnacks.com/category/special-diets/vegan/page/{}/", 1, 1),[], "wordpress"),
                    #("Sweet Potato Soul", ("https://sweetpotatosoul.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),
        #("A Couple Cooks (Vegan Recipes)", ("https://www.acouplecooks.com/tag/vegan/?_paged={}", 1, 1),[], "wordpress"),
       # ("Pinch of Yum (Vegan Recipes)", ("https://pinchofyum.com/recipes/vegan/page/{}/?hl=en-US", 1, 1),[], "wordpress"),
    #("Watch Learn Eat", ("https://watchlearneat.com/vegan-recipes/page/{}/", 1, 1), ["Easy"], "wordpress"),#6
        #("Dr. Vegan", ("https://drveganblog.com/page/{}/?s=+", 1, 1), ["Easy"], "wordpress"),#21..not working for squarespace
            #("Make It Dairy Free", ("https://makeitdairyfree.com/recipe-filter/?sf_paged={}", 1, 1), [], "wordpress"),#23
            #("Rainbow Nourishments", ("https://www.rainbownourishments.com/page/{}/?s=+", 1, 1), [], "wordpress"),#27
      #("Connoisseurus Veg", ("https://www.connoisseurusveg.com/category/entrees/page/{}/", 1, 1), [], "wordpress"),#28 
        #("The Little Blog of Vegan", ("https://www.thelittleblogofvegan.com/tag/recipes/page/{}", 1, 1), [], "wordpress"),
            #("Holistic Chef Academy", ("https://holisticchefacademy.com/page/{}/?s=+", 1, 1), [], "wordpress"),#6
  #  ("The Banana Diaries", ("https://thebananadiaries.com/page/{}/", 1, 1), [], "squarespace"),#123 pages
        #("Vegan Recipe Club", ("https://www.veganrecipeclub.org.uk/recipes/?sf_paged={}", 6, 16),[], "wordpress"),
            # She was too messy ("Messy Vegan Cook",("https://messyvegancook.com/category/all-recipes/page/{}/", 1, 9), [], "wordpress"),#9
   # ("Full of Plants", ("https://fullofplants.com/recipes/page/{}/", 1, 1), [], "wordpress"),#12 pages
        #("Ambitious Kitchen (Vegan Recipes)", ("https://www.ambitiouskitchen.com/recipe-index/?_sft_diettypes=vegan&sf_paged={}", 1, 1),[], "wordpress"),
         #("My Darling Vegan", ("https://www.mydarlingvegan.com/page/{}/?s=+&cuisine=&meal=&diet=&ingredient%5B0%5D=", 1, 1), [], "wordpress"),
        #("From My Bowl", ("https://frommybowl.com/category/diet/vegan/page/{}/", 1, 1), [], "wordpress"),#35 pages
    #("The First Mess", ("https://thefirstmess.com/page/{}/?s=+", 1, 1), [], "wordpress"),#not sure how many
        #("A Virtual Vegan", ("https://avirtualvegan.com/category/archives/page/{}/", 1, 1), [], "wordpress"),#14 pages
    #("The Hidden Veggies", ("https://thehiddenveggies.com/recipe-index/page/{}/", 1, 1), ["Budget"], "squarespace"),#52 pages #fix this one#fix this one#fix this one#fix this one#fix this one#fix this one#fix this one#fix this one#fix this one#fix this one
    #("The Full Helping (Vegan Recipes)",("https://www.thefullhelping.com/dietary/vegan/page/{}/", 1, 1), [],"wordpress"),#Load more so unsure how many pages
    #("Lazy Cat Kitchen", ("https://www.lazycatkitchen.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),#38 pages
    #("Flora & Vino", ("https://www.floraandvino.com/category/all-food-recipes/page/{}/", 1, 1), ["WFPB"], "wordpress"),#82 pages
    #("Sarah's Vegan Kitchen", ("https://sarahsvegankitchen.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),#16 pages
    #("The Foodie Takes Flight", ("https://thefoodietakesflight.com/category/all-recipes/page/{}/", 1, 1), ["Easy"], "wordpress"),#42 pages
    #("Eat Figs, Not Pigs", ("https://www.eatfigsnotpigs.com/page/{}/?s=+", 1, 1), [], "wordpress"),#42 pages
    #("Plant Power Couple", ("https://www.plantpowercouple.com/page/{}/?s=+", 1, 2), ["Easy"], "wordpress"),#37 pages
    ("Ann Arbor Vegan Kitchen", ("https://annarborvegankitchen.com/blog/page/{}/", 1, 1), ["WFPB"], "wordpress"),#about 35 pages
    #("The Conscious Plant Kitchen", ("https://www.theconsciousplantkitchen.com/category/recipes/?_paged={}/feed/", 1, 1), [], "wordpress"),#22 pages
    #("NutritionFacts.org", "https://nutritionfacts.org/recipes", ["WFPB"], "wordpress"),#all on one page
    #("Strength and Sunshine", ("https://strengthandsunshine.com/page/{}/?s=+", 1, 1), ["Easy", "GF"], "wordpress"), #280 pages
    #("Vegan Heaven", ("https://veganheaven.org/category/all-recipes/page/{}/", 1, 1), [], "wordpress"),#49 pages
   # #("The Plant-Based RD", ("https://plantbasedrdblog.com/category/blog-posts/page/{}/", 1, 1), [], "wordpress"),#12 pages
    #("Rabbit and Wolves", ("https://www.rabbitandwolves.com/category/vegan-entree-recipes/page/{}/", 1, 1), [], "wordpress"),#51 pages of entrees (first category so far)
    #("Plant Baes", ("https://plantbaes.com/category/recipes/?_paged={}", 1, 1), [], "squarespace"),#22 pages...worked last time
    #("The Stingy Vegan", ("https://thestingyvegan.com/page/{}/?s=+", 1, 1), ["Easy", "Budget"], "wordpress"),#22 pages
    #("The Vegan 8", ("https://thevegan8.com/page/{}/?s=+", 1, 1), ["Easy", "Budget"], "wordpress"),#65 pages
    #("Chef Bai", "https://www.chefbai.kitchen/blog", [], "wordpress"),
    #("Big Box Vegan", ("https://bigboxvegan.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),#43 pages
   #("Veggiekins", ("https://veggiekinsblog.com/category/eat/gluten-free/page/{}/", 1, 1), ["Easy","GF"], "wordpress"), # GF only for now. she has others
    #("HealthyGirl Kitchen", ("https://healthygirlkitchen.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),#6 pages
    #("Monkey & Me Kitchen Adventures", ("https://monkeyandmekitchenadventures.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),#not sure pages
    #("Vegan in the Freezer", ("https://veganinthefreezer.com/recipes/?pg={}", 1, 1), [], "wordpress"),#62 pages
   # ("Running on Real Food", ("https://runningonrealfood.com/category/recipes/page/{}/", 1, 1), ["WFPB"], "wordpress"),#45 pages
    #("Elavegan", ("https://elavegan.com/category/recipe/page/{}/", 1, 1), ["GF"], "wordpress"), #51 pages
   # ("Earth to Veg", "https://earthtoveg.com/page/1/?s=+", [], "wordpress"),#maxed out
    #("Unconventional Baker", "https://www.unconventionalbaker.com/", ["GF"], "wordpress"),
    #("One Arab Vegan", ("https://www.onearabvegan.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),#28 pages
    #("Love and Lemons (Vegan Recipes)", ("https://www.loveandlemons.com/category/recipes/vegan/page/{}/", 1, 1), [], "wordpress"),#75 or more pages
   # ("Healthy Little Vittles", ("https://healthylittlevittles.com/page/{}/?s=+", 6, 10), ["GF"], "wordpress"), #17 pages
   # ("The Korean Vegan", ("https://thekoreanvegan.com/recipes/?pg={}", 1, 1), [], "wordpress"),#maxed
   # ("Vegan Richa", ("https://www.veganricha.com/recipes-with-facets/?fwp_paged={}",1, 1), [], "wordpress"), #119 pages
   # ("Rainbow Plant Life GF", "https://rainbowplantlife.com/diet/gluten-free/", ["GF"], "wordpress"),#maxed out
   # ("Rainbow Plant Life", ("https://rainbowplantlife.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),#19 pages
    #("Dreena Burton", ("https://dreenaburton.com/category/recipes/page/{}/", 1, 1), ["WFPB"], "wordpress"),#21 pages of this
   #("Nora Cooks", "https://www.noracooks.com/blog/page/1/", [], "wordpress"),#maxed out
   ("Baking Hermann", "https://bakinghermann.com/recipes/", [], "hermann"), #have gotten all of this catalog
   # ("Vegan Richa GF", "https://www.veganricha.com/category/gluten-free/", ["GF"], "wordpress"),
   # ("The Edgy Veg", ("https://www.theedgyveg.com/recipes/page/{}/", 1, 1), [], "wordpress"),#75 pages
   # ("Cookie and Kate (Vegan Recipes)", "https://cookieandkate.com/category/food-recipes/vegan/", [], "wordpress"),#maxed out
    ("BOSH! TV", "https://bosh.tv/recipes", [], "wordpress"),
    ("Forks Over Knives", "https://www.forksoverknives.com/sitemap_index.xml", ["WFPB"], "custom_sitemap"),
    #("Simple Vegan Blog", "https://simpleveganblog.com/", [], "wordpress"),#maxed
   # ("Hot For Food","https://www.hotforfoodblog.com/category/recipes/page/1/",[],"wordpress"),#maxed out
   # ("My Goodness Kitchen", "https://mygoodnesskitchen.com/recipes/page/1/", [], "wordpress"),
   #("VegNews", "https://vegnews.com/recipes/", [], "wordpress"),
   # ("Sweet Simple Vegan", "https://sweetsimplevegan.com/recipes/page/1/", [], "wordpress"),#maxed out recipes
   # ("Bianca Zapatka", ("https://biancazapatka.com/en/recipes/page/{}/", 1, 1), [], "wordpress"),#70 pages, input as a range
    ("The Cheap Lazy Vegan", ("https://thecheaplazyvegan.com/blog/page/{}/", 1, 1), ["Budget", "Easy"], "wordpress"),#62 pages
   # ("It Doesn't Taste Like Chicken", "https://itdoesnttastelikechicken.com/recipe-index/", [], "wordpress"),#ma
   # ("The Post-Punk Kitchen", "https://www.theppk.com/", [], "wordpress"),#should get all of their recipes with this special link
   # ("Steamy Vegan", ("https://steamyvegan.com/page/{}/?s=+", 1, 1), [], "wordpress"), #16 paages
   # ("Healthier Steps", ("https://healthiersteps.com/recipe-index/?_paged={}", 1, 1), [], "wordpress"),#Hundreds of pages for this one
   # ("Choosing Chia (Vegan Recipes)", ("https://choosingchia.com/category/diet%20/vegan/page/{}/", 1, 1), ["Easy"], "wordpress"),#37 pages
   # ("Cadry's Kitchen", ("https://cadryskitchen.com/page/{}/?s=+", 1, 1), [], "wordpress"),
   # ("Plant-Based on a Budget", "https://plantbasedonabudget.com/recipes", ["Budget"], "wordpress"),#17 pages
  #  ("Namely Marly", ("https://namelymarly.com/category/vegan-recipes/page/{}/", 1, 1), [], "wordpress"),#35 pages for this
   # ("Gretchen's Vegan Bakery", ("https://www.gretchensveganbakery.com/category/all-recipes/page/{}/", 1, 1), [], "wordpress"),#at least 50 pages
   # ("Vegan Yack Attack", "https://veganyackattack.com/", [], "wordpress"),#maxed out recipes. keep base link for new ones
   ("Minimalist Baker (Vegan Recipes)", "https://minimalistbaker.com/recipes/vegan", [], "wordpress"),#maxed out recipes
   # ("The Burger Dude", "https://theeburgerdude.com/recipe%20index/page/1/", [], "wordpress"),#maxed out
   # ("My Vegan Minimalist", ("https://myveganminimalist.com/page/{}/?s=+", 1, 1), [], "wordpress"),
   # ("Addicted to Dates", ("https://addictedtodates.com/category/recipes/page/{}/", 1, 1), [], "wordpress"),#19 pages
   # ("Rhian's Recipes", "https://www.rhiansrecipes.com/recipes", ["GF"], "wordpress") #maxed out
   ("Reddit", "https://www.reddit.com/r/veganrecipes/new.rss", [], "custom_reddit"),
]

# --- DISPLAY NAME MAPPING ---
# Maps Internal Name -> Public Display Name
# Updated: We do NOT merge GF blogs back to main names anymore. 
# They will appear separately (e.g. "Rainbow Plant Life GF").
DISPLAY_NAME_MAP = {}

ALL_FEEDS = TOP_BLOGGERS + DISRUPTORS

# --- MAPS ---
URL_MAP = {}
BLOG_TAG_MAP = {}

# Process RSS Feeds
for item in ALL_FEEDS:
    if len(item) == 3:
        name, url, tags = item
        URL_MAP[name] = url
        BLOG_TAG_MAP[name] = tags
    else:
        print(f"⚠️ Warning: Skipping malformed RSS config: {item}")

# Process HTML Sources
for item in HTML_SOURCES:
    if len(item) == 4:
        name, url, tags, mode = item
        URL_MAP[name] = url
        BLOG_TAG_MAP[name] = tags
    else:
        print(f"⚠️ Warning: Skipping malformed HTML config: {item}")


MAX_RECIPES_PER_BLOG = 350
cutoff_date = datetime.now().astimezone() - timedelta(days=360)

# --- KEYWORDS FOR AUTO TAGGING ---
WFPB_KEYWORDS = [
    'oil-free', 'oil free', 'no oil', 'wfpb', 'whole food', 'clean', 'refined sugar free', 
    'sos-free', 'sos free', 'no added sugar', 'whole grain', 'unprocessed', 'sugar-free',
    'sugar free', 'salt-free', 'salt free', 'date sweetened', 'naturally sweetened'
]

EASY_KEYWORDS = [
    'easy', 'quick', 'simple', 'fast', '1-pot', 'one-pot', 'one pot', 'one bowl', 'one-bowl', 
    '1 pan', 'one pan', '30-minute', '15-minute', '20-minute', '10-minute', 'under 30', 'under 20',
    'under 15', '5-ingredient', '4-ingredient', '6-ingredient', 'sheet pan', 'skillet', 'mug', 
    'blender', 'no-bake', 'no bake', 'air fryer', 'instant pot', 'microwave', 'lazy', 'minimal',
    'fuss-free', 'fuss free', 'weeknight', 'meal prep', 'make-ahead', 'make ahead',
    '1-step', 'one-step', 'one step', '1 step'
]

BUDGET_KEYWORDS = [
    'budget', 'budget-friendly', 'budget friendly', 'cheap', 'frugal', 'economical', 'pantry', 
    'pantry staples', 'low cost', 'money saving', 'affordable', 'leftover', 'scraps', 'student', 
    'canned', 'bulk', 'cost-effective', 'inexpensive', 'thrifty'
]

GF_KEYWORDS = [
    'gluten-free', 'gluten free', 'glutenfree', 'gf', 'wheat-free', 'flourless', 'almond flour', 
    'oat flour', 'rice flour', 'grain-free', 'grain free', 'coconut flour', 'chickpea flour', 
    'buckwheat', 'tapioca', 'cassava', 'celiac', 'coeliac', 'sorghum', 'teff', 'arrowroot'
]

# Words that usually indicate a recipe is NOT Gluten-Free (unless explicitly stated)
NON_GF_KEYWORDS = [
    'seitan', 'vital wheat gluten', 'wheat', 'barley', 'rye', 'couscous', 'farro', 
    'spelt', 'bulgur', 'semolina', 'udon', 'beer', 'malt', 'panko', 'kamut', 'einkorn', 
    'orzo', 'durum', 'graham', 'soy sauce', 'freekeh', 'wheatberries', 'wheat berries', 
    'triticale', 'brewer\'s yeast', 'malt extract', 'malt syrup', 'malt vinegar'
]
    
NON_RECIPE_KEYWORDS = [
    # Listicles / Roundups
    "roundup", "collection", "favorites", "best of", "top 10", "top 20", " 2026", "top 5", "22 ", "20 ",
    " best vegan ", " dinner ideas", " lunch ideas", " breakfast ideas", " meal prep ideas",
    " ways to ", " things to ", "must make", "must have", "must try", " recipes for ", 
    " recipes to ", " ideas for ", "why ", "guide", "recipes ", "needed", "this is", "!!", "primer","chrome", 

    # Reddit: Product & Ingredient Reviews
    "y'all weren't lying", "weren't lying", "taste test", "tastes just like", 
    "store bought", "store-bought", "has anyone tried", "has anyone bought", "tonight",
    "found this", "trader joe", " tjs ", "aldi", "whole foods", "beyond meat", 
    "impossible meat", "egg white powder", "brand of", "what brand", "are ", "need ", " my ",
    
    # Reddit: Methods, Hacks & General Discussions
    "game changer", "game-changer", "thoughts on", "unpopular opinion", "debate", 
    "rant", "psa:", "did you know", "appreciation post", "new here", "thank you", "try this", " that",
    
    # Reddit: Help, Troubleshooting & Requests
    "help me", "need help", "please help", "question:", "quick question", 
    "advice", "suggestions for", "looking for", " iso ", "recommend", 
    "recommendations", "what went wrong", "what am i doing wrong", "how do i", 
    "what do you use", "what's the best", "can i substitute", "substitute for",
    
    # Reddit: Fails (Successes usually have recipes in comments, but fails don't)
    "fail", "ruined", "disaster", "tastes awful", "tastes bad", "throw it out",
    
    # Meal Plans & Diaries
    "meal plan", "weekly menu", "menu plan", "what i eat", "what i ate", "wiaw", 
    "grocery haul", "batch cooking plan", "meal prep plan",
    
    # Blog/Life Updates & Chit Chat
    "life lately", "coffee talk", "saturday sun", "link love", "weekend reading", 
    "my story", "journey", "routine", "travel", "city guide", "where to eat", 
    "dining out", "restaurant", "kitchen tour", "behind the scenes", "vlog", "recap", 
    "q&a", "podcast", "episode", "janelle carss", "rpl", "obama", "trump", "reading list",
    
    # Products / Promotions / Books
    "cookbook", "gift guide", "merch", "ebook", "discount", "coupon", "promo", 
    "black friday", "cyber monday", " sale ", "giveaway", "contest", "winner", 
    "best seller", "appliances",
    
    # Educational / Guides (Not specific recipes)
    " 101", "tutorial", "guide to", " tips ", " tricks ", "faq", "how to cut", "how to store", 
    "how to freeze", "substitutes", "benefits of", " vs ", "difference between",
    
    # Admin / Website & Reviews
    "review", "interview", "guest post", "workshop", "class", "course", 
    "announcement", "update", "news", "policy", "terms", "privacy", "contact", 
    "about me", "search", "sitemap", "disclaimer", "headshot",
    
    # Profanity / Offensive
    "fuck", " shit ", "bitch", "cunt", "asshole", "motherfucker", 
    " dick ", " pussy", " slut", " whore", "shitty", "fucking", " crap ", " wtf "
]

# --- ADVANCED SCRAPER SETUP & SSL FIX ---

class LegacySSLAdapter(HTTPAdapter):
    def init_poolmanager(self, connections, maxsize, block=False):
        ctx = create_urllib3_context()
        ctx.load_default_certs()
        try:
            ctx.set_ciphers('DEFAULT@SECLEVEL=1')
        except Exception:
            ctx.set_ciphers('DEFAULT')
        self.poolmanager = PoolManager(num_pools=connections, maxsize=maxsize, block=block, ssl_context=ctx)

scraper = cloudscraper.create_scraper(browser={'browser': 'chrome', 'platform': 'windows', 'desktop': True})
# Mount to both protocols to handle redirects gracefully
scraper.mount('https://', LegacySSLAdapter())
scraper.mount('http://', LegacySSLAdapter())

fallback_session = requests.Session()
fallback_session.mount('https://', LegacySSLAdapter())
fallback_session.mount('http://', LegacySSLAdapter())
USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/92.0.4515.107 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:90.0) Gecko/20100101 Firefox/90.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.2 Safari/605.1.15'
]

def get_headers(referer=None):
    h = {'User-Agent': random.choice(USER_AGENTS)}
    if referer:
        h['Referer'] = referer
    return h

def get_auto_tags(title):
    tags = []
    t_lower = title.lower()
    if any(k in t_lower for k in WFPB_KEYWORDS): tags.append("WFPB")
    if any(k in t_lower for k in EASY_KEYWORDS): tags.append("Easy")
    if any(k in t_lower for k in BUDGET_KEYWORDS): tags.append("Budget")
    if any(k in t_lower for k in GF_KEYWORDS): tags.append("GF")
    return tags

def is_pet_recipe(title):
    t = title.lower()
    pet_phrases = ['dog treat', 'cat treat', 'dog biscuit', 'cat biscuit', 'dog food', 'cat food', 'pup treat', 'kitty treat', 'dog cookie']
    if any(phrase in t for phrase in pet_phrases): return True
    return False

# --- INGREDIENT & ALLERGEN EXTRACTION ---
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
    ("basil", r"\bbasil\b")
]
COMPILED_INGREDIENT_PATTERNS = [(name, re.compile(pattern, re.IGNORECASE)) for name, pattern in CANONICAL_INGREDIENTS]
FREE_EXCLUSION_RE = re.compile(r"\b(?:nut|peanut|almond|cashew|walnut|pecan|soy|soya|tofu|gluten|dairy|oil|sugar)[-\s]?free\b", re.IGNORECASE)

def extract_ingredients_from_text(text):
    if not text:
        return []
    clean = re.sub(r"<[^>]+>", " ", str(text))
    clean = FREE_EXCLUSION_RE.sub(" ", clean)
    found = set()
    for name, regex in COMPILED_INGREDIENT_PATTERNS:
        if regex.search(clean):
            found.add(name)
    return sorted(found)

def extract_ingredients_from_soup(soup):
    if not soup:
        return []
    ing_lines = []
    for script in soup.find_all('script', type='application/ld+json'):
        if not script.string:
            continue
        try:
            data = json.loads(script.string)
            nodes = []
            if isinstance(data, list):
                nodes = data
            elif isinstance(data, dict):
                nodes = data.get('@graph', [data])
            for node in nodes:
                if not isinstance(node, dict):
                    continue
                node_type = node.get('@type')
                is_recipe = (node_type == 'Recipe') or (isinstance(node_type, list) and 'Recipe' in node_type)
                if is_recipe and isinstance(node.get('recipeIngredient'), list):
                    ing_lines.extend(str(item) for item in node['recipeIngredient'] if item)
        except Exception:
            continue

    if not ing_lines:
        for el in soup.select('.wprm-recipe-ingredient, .tasty-recipes-ingredients li, [itemprop="recipeIngredient"]'):
            txt = el.get_text(" ", strip=True)
            if txt:
                ing_lines.append(txt)

    return extract_ingredients_from_text(" ".join(ing_lines))

def extract_ingredients_from_rss(entry):
    parts = []
    if entry.get('title'):
        parts.append(entry['title'])
    if entry.get('summary'):
        parts.append(entry['summary'])
    if entry.get('description'):
        parts.append(entry['description'])
    for c in entry.get('content', []) or []:
        if isinstance(c, dict) and c.get('value'):
            parts.append(c['value'])
    for t in entry.get('tags', []) or []:
        if isinstance(t, dict) and t.get('term'):
            parts.append(t['term'])
    return extract_ingredients_from_text(" ".join(parts))

def fetch_with_selenium(url):
    """
    Last resort fetcher using Headless Chrome.
    Updated for 2026: Anti-detection, Eager Loading, and Explicit Waits.
    """
    if not SELENIUM_AVAILABLE:
        return None

    try:
        print(f"   [Selenium] Attempting fallback for {url}...")
        chrome_options = Options()
        
        # 1. Modern Headless Mode
        chrome_options.add_argument("--headless=new")
        
        # 2. Performance & Stability
        chrome_options.add_argument("--no-sandbox")
        chrome_options.add_argument("--disable-dev-shm-usage")
        chrome_options.add_argument("--disable-gpu")
        chrome_options.add_argument("--window-size=1920,1080") # Ensure desktop layout
        chrome_options.add_argument("--log-level=3")
        
        # 3. Anti-Detection / Stealth (Crucial for blocking evasion)
        chrome_options.add_argument("--disable-blink-features=AutomationControlled")
        chrome_options.add_experimental_option("excludeSwitches", ["enable-automation"])
        chrome_options.add_experimental_option("useAutomationExtension", False)
        
        # 4. User Agent Rotation
        chrome_options.add_argument(f"user-agent={random.choice(USER_AGENTS)}")
        
        # 5. Page Load Strategy: 'eager' 
        # Waits for DOMContentLoaded (HTML+Scripts) but not all images/CSS. Much faster.
        chrome_options.page_load_strategy = 'eager'

        service = Service(ChromeDriverManager().install())
        driver = None
        
        try:
            driver = webdriver.Chrome(service=service, options=chrome_options)
            
            # Remove navigator.webdriver flag (Anti-detection)
            driver.execute_script("Object.defineProperty(navigator, 'webdriver', {get: () => undefined})")
            
            driver.set_page_load_timeout(30)
            
            driver.get(url)
            
            # 6. Explicit Wait logic instead of fixed sleep
            try:
                WebDriverWait(driver, 10).until(
                    EC.presence_of_element_located((By.TAG_NAME, "body"))
                )
                time.sleep(2) 
            except Exception:
                pass 

            return driver.page_source
        except Exception as e:
            print(f"   [!] Selenium Driver Error: {str(e)[:100]}")
            return None
        finally:
            if driver:
                try:
                    driver.quit()
                except:
                    pass
    except Exception as e:
        print(f"   [!] Selenium failed: {str(e)[:100]}")
    
    return None

def robust_fetch(url, is_binary=False, is_scraping_page=False):
    if is_scraping_page:
        time.sleep(random.uniform(2, 5)) 
    
    headers = get_headers(referer="https://www.google.com/")

    # 1. CloudScraper (Timeout 15s)
    try:
        response = scraper.get(url, headers=headers, timeout=15)
        if response.status_code == 200:
            return response.content if is_binary else response.text
    except Exception as e:
        print(f"   [!] Cloudscraper error for {url}: {str(e)[:50]}")
    
    # 2. Requests Fallback (Timeout 15s)
    try:
        fallback_session.headers.update(headers)
        response = fallback_session.get(url, timeout=15)
        if response.status_code == 200:
            return response.content if is_binary else response.text
    except Exception as e:
        print(f"   [!] Requests error for {url}: {str(e)[:50]}")

    # 3. Selenium Fallback (Only for text/HTML, not binary images)
    if not is_binary:
        return fetch_with_selenium(url)
        
    return None

def fetch_og_image(link):
    try:
        html = robust_fetch(link, is_scraping_page=True)
        if not html: return None
        soup = BeautifulSoup(html, 'lxml')
        og_image = soup.find('meta', property='og:image')
        if og_image and og_image.get('content'): return og_image['content']
        twitter_image = soup.find('meta', name='twitter:image')
        if twitter_image and twitter_image.get('content'): return twitter_image['content']
    except Exception:
        return None
    return None

BAD_IMAGE_PATTERNS = (
    'icon.jpg', 'data:image', 'instagram-feed/img/placeholder',
    'blank.jpg', '1x1', '/spacer', 'default.png', 'default_darkmode.png'
)

def is_bad_image_value(url):
    if not url:
        return True
    s = str(url).strip()
    if not s.startswith(('http://', 'https://')):
        return True
    s_lower = s.lower()
    return any(p in s_lower for p in BAD_IMAGE_PATTERNS)

def extract_og_image_quick(link, return_ingredients=False):
    try:
        headers = get_headers(referer="https://www.google.com/")
        res = requests.get(link, headers=headers, timeout=6, allow_redirects=True)
        if res.status_code != 200 or not res.text:
            return (None, []) if return_ingredients else None
        soup = BeautifulSoup(res.text, 'lxml')
        img_found = None
        og_image = soup.find('meta', property='og:image')
        if og_image and og_image.get('content'):
            cand = urljoin(link, og_image['content'].strip())
            if not is_bad_image_value(cand):
                img_found = cand
        if not img_found:
            twitter_image = soup.find('meta', name='twitter:image')
            if twitter_image and twitter_image.get('content'):
                cand = urljoin(link, twitter_image['content'].strip())
                if not is_bad_image_value(cand):
                    img_found = cand
        if return_ingredients:
            return img_found, extract_ingredients_from_soup(soup)
        return img_found
    except Exception:
        return (None, []) if return_ingredients else None

def check_url_status(url, expect_image=False):
    if not url or not str(url).startswith(('http://', 'https://')):
        return 'dead'
    headers = get_headers(referer="https://www.google.com/")
    try:
        res = requests.head(url, headers=headers, timeout=6, allow_redirects=True)
        if res.status_code in (403, 404, 405, 410) or (expect_image and res.status_code < 400 and not res.headers.get('content-type')):
            with requests.get(url, headers=headers, timeout=6, allow_redirects=True, stream=True) as gres:
                ct = (gres.headers.get('content-type') or '').lower()
                if gres.status_code in (404, 410):
                    return 'dead'
                if expect_image and gres.status_code == 200 and 'text/html' in ct:
                    return 'dead'
                if gres.status_code < 400:
                    return 'ok'
                return 'inconclusive'
        ct = (res.headers.get('content-type') or '').lower()
        if res.status_code in (404, 410):
            return 'dead'
        if expect_image and res.status_code == 200 and 'text/html' in ct:
            return 'dead'
        if res.status_code < 400:
            return 'ok'
        return 'inconclusive'
    except Exception:
        return 'inconclusive'

def prune_and_heal_recipes(recipes_list, recent_limit=250, older_batch_size=400):
    """Repairs malformed URLs/images where possible and prunes confirmed 404/410 links or unrecoverable broken images."""
    stats = {'fixed_links': 0, 'repaired_images': 0, 'pruned_links': 0, 'pruned_images': 0, 'harvested_ing': 0}

    # 1. Instant local cleanup of malformed/relative links
    cleaned = []
    for r in recipes_list:
        link = str(r.get('link') or '').strip()
        if not link.startswith(('http://', 'https://')):
            if link.startswith('/') and "elsa" in r.get('blog_name', '').lower():
                r['link'] = urljoin("https://www.elsaswholesomelife.com", link)
                stats['fixed_links'] += 1
                cleaned.append(r)
            else:
                stats['pruned_links'] += 1
        else:
            cleaned.append(r)

    # 2. Build verification pool: all bad/placeholder images + newest 250 + rotating older slice
    by_date_indices = sorted(range(len(cleaned)), key=lambda idx: cleaned[idx].get('date', ''), reverse=True)
    candidate_indices = []
    seen_idx = set()

    for idx in by_date_indices[:recent_limit]:
        seen_idx.add(idx)
        candidate_indices.append(idx)

    bad_img_count = 0
    for idx in by_date_indices:
        if idx not in seen_idx and is_bad_image_value(cleaned[idx].get('image')):
            seen_idx.add(idx)
            candidate_indices.append(idx)
            bad_img_count += 1
            if bad_img_count >= 150:
                break

    remaining = [idx for idx in by_date_indices[recent_limit:] if idx not in seen_idx]
    if remaining:
        day_of_year = datetime.now(timezone.utc).timetuple().tm_yday
        start = (day_of_year * older_batch_size) % len(remaining)
        older_slice = (remaining[start:start + older_batch_size]
                       if start + older_batch_size <= len(remaining)
                       else remaining[start:] + remaining[:(start + older_batch_size) % len(remaining)])
        candidate_indices.extend(older_slice)

    to_remove = set()

    def audit_index(idx):
        rec = cleaned[idx]
        link = rec.get('link', '')
        img = rec.get('image', '')
        bad_img = is_bad_image_value(img)

        link_status = check_url_status(link, expect_image=False)
        if link_status == 'dead':
            return (idx, 'prune_link', None, [])

        img_status = 'dead' if bad_img else check_url_status(img, expect_image=True)
        if img_status == 'dead':
            want_ing = not bool(rec.get('ing'))
            healed, healed_ing = extract_og_image_quick(link, return_ingredients=True) if want_ing else (extract_og_image_quick(link), [])
            if healed and check_url_status(healed, expect_image=True) != 'dead':
                return (idx, 'heal_img', healed, healed_ing)
            return (idx, 'prune_img', None, [])

        return (idx, 'keep', None, [])

    with ThreadPoolExecutor(max_workers=12) as executor:
        futures = [executor.submit(audit_index, idx) for idx in candidate_indices]
        for fut in as_completed(futures):
            try:
                idx, action, payload, harvested_ing = fut.result()
                if action == 'prune_link':
                    to_remove.add(idx)
                    stats['pruned_links'] += 1
                elif action == 'prune_img':
                    to_remove.add(idx)
                    stats['pruned_images'] += 1
                elif action == 'heal_img' and payload:
                    cleaned[idx]['image'] = payload
                    stats['repaired_images'] += 1
                    if harvested_ing and not cleaned[idx].get('ing'):
                        cleaned[idx]['ing'] = harvested_ing
                        stats['harvested_ing'] += 1
            except Exception:
                continue

    final_cleaned = [r for i, r in enumerate(cleaned) if i not in to_remove]
    return final_cleaned, stats

def backfill_missing_ingredients(recipes_list, max_per_run=1000, max_workers=15, cache_path=".ing_checked.json"):
    """Incrementally harvests structured ingredients for historical recipes missing full page 'ing'."""
    checked = set()
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list):
                    checked = set(data)
        except Exception:
            checked = set()

    candidates = [
        i for i, r in enumerate(recipes_list)
        if not r.get("ing")
        and r.get("link")
        and str(r.get("link")).startswith(("http://", "https://"))
        and r.get("link") not in checked
    ]
    candidates.sort(
        key=lambda idx: (
            1 if recipes_list[idx].get("is_trending") else 0,
            recipes_list[idx].get("date", ""),
        ),
        reverse=True,
    )
    batch = candidates[:max_per_run]
    stats = {"checked": 0, "filled": 0, "remaining": max(0, len(candidates) - len(batch))}
    if not batch:
        return stats

    def fetch_ing(idx):
        url = recipes_list[idx]["link"]
        try:
            html = robust_fetch(url, is_scraping_page=True)
            if not html:
                return (idx, url, None, False)
            soup = BeautifulSoup(html, "lxml")
            ing = extract_ingredients_from_soup(soup)
            return (idx, url, ing, True)
        except Exception:
            return (idx, url, None, False)

    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        futures = [executor.submit(fetch_ing, idx) for idx in batch]
        for fut in as_completed(futures):
            try:
                idx, url, ing, fetched_ok = fut.result()
                stats["checked"] += 1
                if ing:
                    recipes_list[idx]["ing"] = ing
                    stats["filled"] += 1
                elif fetched_ok:
                    checked.add(url)
            except Exception:
                continue

    try:
        tmp_cache = f"{cache_path}.tmp"
        with open(tmp_cache, "w", encoding="utf-8") as f:
            json.dump(sorted(checked), f, separators=(",", ":"))
        os.replace(tmp_cache, cache_path)
    except Exception:
        pass

    return stats

def extract_image(entry, blog_name, link):
    image_candidate = None
    
    # 1. RSS Media Enclosures (Best source)
    if 'media_content' in entry:
        for media in entry.media_content:
            if 'url' in media and not is_bad_image_value(media['url']):
                return media['url']
    if 'media_thumbnail' in entry:
        thumb_url = entry.media_thumbnail[0].get('url')
        if thumb_url and not is_bad_image_value(thumb_url):
            return thumb_url
        
    # 2. Parse HTML Content
    content = entry.get('content', [{}])[0].get('value', '') or entry.get('summary', '')
    if content:
        soup = BeautifulSoup(content, 'lxml')
        images = soup.find_all('img')
        
        for img in images:
            # Check for high-res source in srcset first
            srcset = img.get('srcset') or img.get('data-srcset')
            src = parse_srcset(srcset)
            
            # Fallback to standard attributes
            if not src:
                src = (img.get('data-src') or img.get('data-lazy-src') or img.get('data-original') or img.get('src'))
            
            if not src: continue
            
            # Filter out junk/placeholders
            src_lower = src.lower()
            if any(x in src_lower for x in ['pixel', 'emoji', 'icon', 'logo', 'gravatar', 'gif', 'facebook', 'pinterest', 'share', 'button', 'loader', 'placeholder', 'blank.jpg', '1x1', 'data:image']): 
                continue
                
            width = img.get('width')
            if width and width.isdigit() and int(width) < 200: continue
            
            image_candidate = src
            break
            
    # 3. Fallback to OpenGraph (Last resort)
    if not image_candidate or is_bad_image_value(image_candidate) or "placeholder" in str(image_candidate).lower():
        image_candidate = fetch_og_image(link)
        
    return image_candidate if (image_candidate and not is_bad_image_value(image_candidate)) else None

def inject_static_html(recipes):
    """Injects the top 60 recipes into index.html <noscript> for massive SEO/crawlability gains."""
    try:
        with open('index.html', 'r', encoding='utf-8') as f:
            html = f.read()
        
        start_marker = '<!-- SEO_STATIC_START -->'
        end_marker = '<!-- SEO_STATIC_END -->'
        
        if start_marker in html and end_marker in html:
            top_recipes = recipes[:60]
            links_html = ""
            for r in top_recipes:
                safe_title = r['title'].replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
                links_html += f'\n                <a href="{r["link"]}">{safe_title} ({r["blog_name"]})</a><br>'
            
            new_html = html[:html.find(start_marker) + len(start_marker)] + "\n" + links_html + "\n                " + html[html.find(end_marker):]
            
            with open('index.html', 'w', encoding='utf-8') as f:
                f.write(new_html)
            print("✅ Injected static SEO links into index.html")
    except Exception as e:
        print(f"⚠️ Could not inject static HTML: {e}")
        
SEO_CATEGORIES = [
    {
        "slug": "trending",
        "title": "Trending Vegan Recipes",
        "desc": "The hottest, most clicked, and saved plant-based recipes on SearchVeg right now.",
        "intro": "Discover what plant-based cooks are clicking, cooking, and saving the most this week across 100+ top vegan food blogs.",
        "interactive_query": "?type=trending",
        "kind": "type",
        "value": "trending",
    },
    {
        "slug": "meals",
        "title": "Vegan Dinner & Meal Ideas",
        "desc": "Savory plant-based dinners, lunches, pastas, curries, bowls, and hearty vegan meals.",
        "intro": "Browse thousands of savory vegan meals, weeknight dinners, soups, curries, and bowls curated daily from over 100 creators.",
        "interactive_query": "?type=meal",
        "kind": "type",
        "value": "meal",
    },
    {
        "slug": "sweets",
        "title": "Vegan Desserts & Sweets",
        "desc": "The best dairy-free cakes, cookies, brownies, bars, and plant-based sweet treats.",
        "intro": "Craving cookies, brownies, cakes, or quick no-bake treats? Explore the freshest vegan desserts from top plant-based bakers.",
        "interactive_query": "?type=sweet",
        "kind": "type",
        "value": "sweet",
    },
    {
        "slug": "snacks-sides",
        "title": "Vegan Snacks, Sides & Drinks",
        "desc": "Plant-based dips, sauces, breads, dressings, appetizers, smoothies, and quick vegan snacks.",
        "intro": "Discover crowd-pleasing vegan dips, sauces, homemade breads, crispy sides, smoothies, and snacks curated daily from 100+ creators.",
        "interactive_query": "?type=snack",
        "kind": "type",
        "value": "snack",
    },
    {
        "slug": "high-protein",
        "title": "High Protein Vegan Recipes",
        "desc": "Protein-packed plant-based meals featuring tofu, tempeh, lentils, beans, chickpeas, and seitan.",
        "intro": "Fuel your day with high-protein vegan meals rich in tofu, tempeh, lentils, chickpeas, edamame, quinoa, and seitan.",
        "interactive_query": "?tag=Protein",
        "kind": "tag",
        "value": "Protein",
    },
    {
        "slug": "gluten-free",
        "title": "Gluten Free Vegan Recipes",
        "desc": "Naturally gluten-free and celiac-friendly vegan dinners, bowls, and desserts.",
        "intro": "Explore tested gluten-free plant-based recipes—from wholesome grain bowls to decadent flourless desserts.",
        "interactive_query": "?tag=GF",
        "kind": "tag",
        "value": "GF",
    },
    {
        "slug": "wfpb",
        "title": "Whole Food Plant Based (WFPB) Recipes",
        "desc": "Wholesome, minimally processed WFPB vegan recipes packed with whole grains, legumes, and produce.",
        "intro": "Cook clean, nutrient-dense whole-food plant-based meals without heavy refined oils or processed substitutes.",
        "interactive_query": "?tag=WFPB",
        "kind": "tag",
        "value": "WFPB",
    },
    {
        "slug": "easy",
        "title": "Easy Vegan Recipes",
        "desc": "Quick, beginner-friendly, and 30-minute plant-based meals for busy weeknights.",
        "intro": "Short on time? Find quick, approachable vegan recipes with straightforward pantry ingredients.",
        "interactive_query": "?tag=Easy",
        "kind": "tag",
        "value": "Easy",
    },
    {
        "slug": "budget",
        "title": "Budget-Friendly Vegan Recipes",
        "desc": "Affordable, delicious vegan meals built around beans, lentils, rice, pasta, and seasonal produce.",
        "intro": "Eat well without overspending—browse affordable plant-based recipes made from everyday staples.",
        "interactive_query": "?tag=Budget",
        "kind": "tag",
        "value": "Budget",
    },
    {
        "slug": "nut-free",
        "title": "Nut Free Vegan Recipes",
        "desc": "Plant-based meals and treats indexed to exclude peanuts, almonds, cashews, walnuts, and tree nuts.",
        "intro": "Search vegan dishes filtered against nut ingredients in both recipe titles and indexed ingredient lists. Always verify the creator's full recipe notes before serving.",
        "interactive_query": "?diet=Nut+Free",
        "kind": "diet",
        "value": "Nut Free",
    },
    {
        "slug": "soy-free",
        "title": "Soy Free Vegan Recipes",
        "desc": "Plant-based recipes indexed to exclude tofu, tempeh, edamame, miso, and soy sauce.",
        "intro": "Find soy-free plant-based recipes filtered across titles and indexed ingredients. Always verify the creator's full recipe notes before cooking.",
        "interactive_query": "?diet=Soy+Free",
        "kind": "diet",
        "value": "Soy Free",
    },
    {
        "slug": "american",
        "title": "Vegan American Recipes",
        "desc": "Plant-based burgers, mac and cheese, BBQ, casseroles, and classic American comfort food.",
        "intro": "Classic American comfort favorites reimagined 100% plant-based—burgers, smoky BBQ, chili, and creamy mac and cheese.",
        "interactive_query": "?cuisine=American",
        "kind": "cuisine",
        "value": "American",
    },
    {
        "slug": "indian",
        "title": "Vegan Indian Recipes",
        "desc": "Vibrant plant-based curries, dal, chana masala, aloo gobi, biryani, and dairy-free Indian classics.",
        "intro": "Explore aromatic plant-based curries, creamy lentil dals, crispy samosas, and spiced Indian favorites.",
        "interactive_query": "?cuisine=Indian",
        "kind": "cuisine",
        "value": "Indian",
    },
    {
        "slug": "mexican",
        "title": "Vegan Mexican Recipes",
        "desc": "Plant-based tacos, burritos, enchiladas, pozole, fajitas, and bold Mexican-inspired dishes.",
        "intro": "Bring fiesta flavor to dinner with vegan tacos, enchiladas, smoky fajitas, loaded nachos, and comforting pozole.",
        "interactive_query": "?cuisine=Mexican",
        "kind": "cuisine",
        "value": "Mexican",
    },
    {
        "slug": "italian",
        "title": "Vegan Italian Recipes",
        "desc": "Dairy-free pasta, lasagna, risotto, gnocchi, pizza, and cozy Italian classics.",
        "intro": "Twirl into dairy-free lasagna, creamy pasta bakes, crispy focaccia, risotto, and classic Italian comfort food.",
        "interactive_query": "?cuisine=Italian",
        "kind": "cuisine",
        "value": "Italian",
    },
    {
        "slug": "asian",
        "title": "Vegan Asian Recipes",
        "desc": "Plant-based stir-fries, ramen, pad thai, dumplings, noodles, and bold Asian flavors.",
        "intro": "Discover sizzling stir-fries, steaming ramen bowls, crispy dumplings, pad thai, and noodle favorites.",
        "interactive_query": "?cuisine=Asian",
        "kind": "cuisine",
        "value": "Asian",
    },
    {
        "slug": "middle-eastern",
        "title": "Vegan Middle Eastern Recipes",
        "desc": "Hummus, falafel, tahini bowls, tabbouleh, shawarma, and fragrant Middle Eastern plant-based dishes.",
        "intro": "Explore vibrant falafel, creamy tahini-drizzled bowls, spiced shawarma, and herb-packed Middle Eastern plates.",
        "interactive_query": "?cuisine=Middle+Eastern",
        "kind": "cuisine",
        "value": "Middle Eastern",
    },
    {
        "slug": "mediterranean",
        "title": "Vegan Mediterranean Recipes",
        "desc": "Sun-drenched Mediterranean vegan salads, bowls, olive-oil pastas, chickpeas, and fresh herbs.",
        "intro": "Enjoy bright lemon-herb grains, roasted vegetables, crispy chickpeas, and wholesome Mediterranean flavors.",
        "interactive_query": "?cuisine=Mediterranean",
        "kind": "cuisine",
        "value": "Mediterranean",
    },
    # --- PROGRAMMATIC COMBO & SEASONAL SEO HUBS ---
    {
        "slug": "high-protein-dinners",
        "title": "High-Protein Vegan Dinners",
        "desc": "Satisfying high-protein plant-based dinners packed with tofu, tempeh, lentils, chickpeas, and seitan.",
        "intro": "Fuel up with savory high-protein vegan dinner ideas from 100+ trusted creators—curated automatically every day.",
        "interactive_query": "?type=meal&tag=Protein",
        "kind": "combo",
        "type": "meal",
        "tags": ["Protein"],
        "faqs": [
            ("What are the best plant-based protein sources for vegan dinners?", "Tofu, tempeh, seitan, lentils, chickpeas, black beans, edamame, hemp seeds, and quinoa are the highest-protein staples featured across these dinner recipes."),
            ("How often are these high-protein dinner recipes updated?", "SearchVeg indexes new recipes daily from over 100 vegan food blogs and automatically adds qualifying high-protein meals here."),
            ("Can I filter these dinners further by gluten-free or nut-free?", "Yes—click 'Search & Filter All Recipes' above to combine High Protein with Gluten Free, Nut Free, Soy Free, or specific cuisines.")
        ],
    },
    {
        "slug": "gluten-free-desserts",
        "title": "Gluten-Free Vegan Desserts",
        "desc": "Indulgent dairy-free and gluten-free vegan cookies, cakes, brownies, pies, and no-bake treats.",
        "intro": "Craving something sweet without gluten or dairy? Browse verified gluten-free vegan desserts from top plant-based bakers.",
        "interactive_query": "?type=sweet&tag=GF",
        "kind": "combo",
        "type": "sweet",
        "tags": ["GF"],
        "faqs": [
            ("Are all desserts on this page both vegan and gluten-free?", "Yes, every recipe here comes from a 100% plant-based source and is tagged Gluten Free (GF). Always double-check packaged ingredients like oats for certification."),
            ("What kinds of gluten-free desserts can I find here?", "You will find flourless brownies, almond-flour cookies, oat-based bars, cheesecakes, fruit crisps, and no-bake chocolate truffles."),
            ("Can I also exclude nuts from gluten-free vegan desserts?", "Yes—open the interactive search view above and turn on the Nut Free diet filter or type -almond -cashew in the search bar.")
        ],
    },
    {
        "slug": "easy-weeknight-dinners",
        "title": "Easy Weeknight Vegan Dinners",
        "desc": "Fast, low-effort vegan weeknight dinners designed for busy schedules with simple pantry ingredients.",
        "intro": "Skip the stress after work with easy plant-based meals that come together fast with everyday ingredients.",
        "interactive_query": "?type=meal&tag=Easy",
        "kind": "combo",
        "type": "meal",
        "tags": ["Easy"],
        "faqs": [
            ("What makes a dinner qualify as an Easy weeknight meal?", "These dishes come from easy-focused vegan creators or feature quick, beginner-friendly prep like sheet pans, stir-fries, and one-pot pastas."),
            ("Can I search by ingredients I already have in my fridge?", "Yes! Open the main SearchVeg homepage and click the Fridge button to match recipes against your exact pantry ingredients."),
            ("Can I save my favorite weeknight dinners for later?", "Click the heart icon on any recipe on SearchVeg to build your own local Saved collections and 7-day meal plan without creating an account.")
        ],
    },
    {
        "slug": "budget-meals",
        "title": "Budget-Friendly Vegan Meals",
        "desc": "Affordable, filling plant-based lunches and dinners built on beans, lentils, rice, pasta, and seasonal veggies.",
        "intro": "Eat delicious plant-based meals without stretching your grocery bill—featuring pantry-first dinners updated daily.",
        "interactive_query": "?type=meal&tag=Budget",
        "kind": "combo",
        "type": "meal",
        "tags": ["Budget"],
        "faqs": [
            ("Is eating vegan expensive?", "Not at all—pantry staples like dry lentils, canned beans, rice, oats, pasta, tofu, and frozen vegetables make these some of the most affordable dinners you can cook."),
            ("Which creators specialize in budget vegan recipes?", "SearchVeg indexes dedicated budget-friendly blogs like Plant-Based on a Budget and The Cheap Lazy Vegan alongside affordable meals from 100+ creators."),
            ("How can I plan a low-cost week of vegan meals?", "Save 5 to 7 meals from this page and use SearchVeg's built-in Weekly Meal Planner to organize your Monday–Sunday menu.")
        ],
    },
    {
        "slug": "wfpb-meals",
        "title": "Whole Food Plant-Based (WFPB) Dinners",
        "desc": "Nourishing, minimally processed whole food plant-based meals rich in vegetables, legumes, and whole grains.",
        "intro": "Wholesome WFPB lunches and dinners crafted around whole vegetables, beans, herbs, and grains.",
        "interactive_query": "?type=meal&tag=WFPB",
        "kind": "combo",
        "type": "meal",
        "tags": ["WFPB"],
        "faqs": [
            ("What is a Whole Food Plant-Based (WFPB) meal?", "WFPB cooking focuses on unrefined plant foods—vegetables, fruits, legumes, whole grains, nuts, and seeds—while minimizing added oils and refined sugars."),
            ("Are these recipes oil-free?", "Many WFPB creators cook oil-free or provide simple broth/water sauté swaps right in the recipe instructions."),
            ("How do I combine WFPB with high-protein or gluten-free filters?", "Click 'Search & Filter All Recipes' above to stack WFPB with High Protein, Gluten Free, or Soy Free.")
        ],
    },
    {
        "slug": "nut-free-desserts",
        "title": "Nut-Free Vegan Desserts",
        "desc": "Delicious dairy-free and nut-free vegan cakes, cookies, brownies, and sweet treats.",
        "intro": "Enjoy rich plant-based baking without cashews, almonds, peanuts, or tree nuts. Always verify each creator's full ingredient list for allergies.",
        "interactive_query": "?type=sweet&diet=Nut%20Free",
        "kind": "combo",
        "type": "sweet",
        "diets": ["Nut Free"],
        "faqs": [
            ("How does SearchVeg filter nut-free vegan desserts?", "SearchVeg scans both recipe titles and indexed ingredients to exclude peanuts and tree nuts while respecting explicit 'nut-free' recipes."),
            ("Should people with severe nut allergies still check the original recipe?", "Yes—always verify the full ingredient list and cross-contamination notes on the creator's site before baking."),
            ("What creamy bases work in nut-free vegan desserts?", "Coconut cream, silken tofu, oat milk, sunflower seed butter, tahini, and avocado are popular creamy nut-free substitutes.")
        ],
    },
    {
        "slug": "high-protein-gluten-free",
        "title": "High-Protein Gluten-Free Vegan Recipes",
        "desc": "Protein-packed, gluten-free plant-based bowls, curries, salads, tofu mains, and lentil dishes.",
        "intro": "Hit your protein goals while staying 100% gluten-free with tofu, lentils, chickpeas, quinoa, and naturally GF mains.",
        "interactive_query": "?tag=Protein,GF",
        "kind": "combo",
        "tags": ["Protein", "GF"],
        "faqs": [
            ("Which vegan proteins are naturally gluten-free?", "Tofu, tempeh (check for gluten-free grain blends), edamame, lentils, chickpeas, black beans, quinoa, hemp seeds, and pumpkin seeds are naturally gluten-free."),
            ("Are seitan recipes excluded from this collection?", "Yes—this hub only includes recipes tagged Gluten Free (GF) so wheat-based seitan is filtered out."),
            ("Can I filter these for nut-free or soy-free too?", "Click 'Search & Filter All Recipes' above to layer Nut Free or Soy Free filters on top.")
        ],
    },
    {
        "slug": "cozy-soups-stews",
        "title": "Cozy Vegan Soups, Stews & Chilis",
        "desc": "Warming, hearty vegan soups, creamy stews, lentil dals, and slow-simmered chilis for chilly nights.",
        "intro": "Ladle up comfort with rich vegan soups, velvety bisques, hearty bean chilis, and spiced curries from top plant-based cooks.",
        "interactive_query": "?mood=Cozy&type=meal",
        "kind": "combo",
        "type": "meal",
        "moods": ["Cozy"],
        "keywords": ["soup", "stew", "chili", "chowder", "bisque", "dal", "curry", "ramen", "broth"],
        "faqs": [
            ("Do vegan soups and stews freeze well for meal prep?", "Most lentil soups, bean chilis, and tomato-based stews freeze beautifully for up to 3 months—leave pasta or fresh greens out until reheating."),
            ("How do you make vegan soups creamy without heavy cream?", "Blended white beans, cashews, coconut milk, silken tofu, or pureed potatoes create a velvety texture without dairy."),
            ("Can I exclude specific veggies like mushrooms from soup results?", "Yes! In the interactive search bar, type `soup -mushroom` to hide any recipe containing mushrooms.")
        ],
    },
    {
        "slug": "quick-30-minute",
        "title": "Quick 30-Minute & One-Pot Vegan Meals",
        "desc": "Speedy 15-, 20-, and 30-minute plant-based dinners plus effortless one-pot and sheet-pan meals.",
        "intro": "Dinner on the table fast—explore one-pot pastas, quick stir-fries, sheet-pan mains, and 30-minute vegan recipes.",
        "interactive_query": "?q=one%20pot",
        "kind": "combo",
        "type": "meal",
        "keywords": ["15-minute", "15 minute", "20-minute", "20 minute", "30-minute", "30 minute", "quick", "one-pot", "one pot", "one-pan", "one pan", "sheet pan", "sheet-pan", "5-minute", "10-minute"],
        "faqs": [
            ("What kinds of dishes are included in Quick & One-Pot Meals?", "This collection highlights 10-, 15-, 20-, and 30-minute dinners as well as one-pot pastas, skillet mains, and sheet-pan meals."),
            ("How do I cut prep time even further on weeknights?", "Keep pre-washed greens, canned chickpeas or black beans, extra-firm tofu, quick-cooking noodles, and jarred marinara or curry paste on hand."),
            ("Can I combine quick meals with High Protein or Gluten Free?", "Click through to the interactive search view above to stack any diet or cuisine filter.")
        ],
    },
    {
        "slug": "meal-prep",
        "title": "Vegan Meal Prep Recipes",
        "desc": "Make-ahead plant-based bowls, overnight oats, freezer-friendly mains, and batch-cook lunches.",
        "intro": "Prep once, eat well all week—discover make-ahead vegan bowls, freezer meals, overnight oats, and packable lunches.",
        "interactive_query": "?q=meal%20prep",
        "kind": "combo",
        "keywords": ["meal prep", "make-ahead", "make ahead", "freezer", "overnight oats", "buddha bowl", "grain bowl", "burrito bowl", "mason jar", "batch"],
        "faqs": [
            ("What vegan recipes hold up best in the fridge for 4–5 days?", "Grain bowls, lentil curries, bean chilis, baked tofu, chickpea salads, and overnight oats stay fresh and flavorful all week."),
            ("How do I keep meal-prep salads and bowls from getting soggy?", "Store dressings, crunchy toppings, and fresh avocado in separate small containers until you are ready to eat."),
            ("Does SearchVeg have a weekly meal planner?", "Yes! Open the homepage and click 'Meal Plan' to drag or assign recipes to Monday through Sunday and share your weekly plan.")
        ],
    },
    {
        "slug": "holiday-mains",
        "title": "Festive Vegan Holiday Mains & Roasts",
        "desc": "Showstopping plant-based Thanksgiving and Christmas centerpieces—roasts, Wellingtons, pot pies, and stuffings.",
        "intro": "Impress every guest at the table with savory nut roasts, mushroom Wellingtons, rich gravies, and festive holiday centerpieces.",
        "interactive_query": "?mood=Impress&type=meal",
        "kind": "combo",
        "type": "meal",
        "keywords": ["roast", "wellington", "stuffing", "thanksgiving", "christmas", "holiday", "festive", "pot pie", "gravy", "cranberry", "shepherd's pie", "shepherds pie", "loaf"],
        "faqs": [
            ("What makes a great vegan centerpiece for Thanksgiving or Christmas?", "Mushroom Wellingtons, lentil nut roasts, stuffed squash, savory pot pies, and glazed tofu roasts are crowd-pleasing centerpieces even non-vegans love."),
            ("Can holiday vegan mains be made ahead of time?", "Most lentil loaves, stuffings, and pot pies can be assembled a day ahead and baked right before dinner."),
            ("Looking for vegan holiday desserts too?", "Check out our dedicated Vegan Holiday Baking hub for festive pies, gingerbread cookies, and cakes.")
        ],
    },
    {
        "slug": "holiday-baking",
        "title": "Vegan Holiday Baking & Festive Desserts",
        "desc": "Gingerbread cookies, peppermint brownies, pumpkin pies, holiday cakes, and dairy-free seasonal sweets.",
        "intro": "Fill the kitchen with warm spice—browse vegan gingerbread, peppermint treats, holiday pies, and festive cookie boxes.",
        "interactive_query": "?type=sweet&q=gingerbread",
        "kind": "combo",
        "type": "sweet",
        "keywords": ["gingerbread", "peppermint", "christmas", "holiday", "pumpkin pie", "pecan pie", "apple pie", "apple crisp", "cranberry", "eggnog", "sugar cookie", "shortbread", "yule", "candy cane", "panforte"],
        "faqs": [
            ("Can I bake classic holiday cookies without eggs or butter?", "Yes—flax eggs, applesauce, plant butter, and coconut oil replicate chewy sugar cookies, flaky pie crusts, and crisp gingerbread effortlessly."),
            ("Which vegan holiday treats ship well as gifts?", "Shortbread, biscotti, gingerbread snaps, fudge bars, panforte, and chocolate-dipped truffles travel cleanly in tins."),
            ("Are there gluten-free holiday baking options?", "Click 'Search & Filter All Recipes' and toggle Gluten Free to filter down to GF festive desserts.")
        ],
    },
    {
        "slug": "summer-salads-grilling",
        "title": "Fresh Summer Vegan Salads & Grilling",
        "desc": "Crisp seasonal salads, BBQ tofu skewers, refreshing slaws, chilled gazpachos, and bright summer bowls.",
        "intro": "Keep it light and vibrant with crunchy summer salads, smoky grilled plant-based mains, and fresh herb dressings.",
        "interactive_query": "?mood=Fresh",
        "kind": "combo",
        "moods": ["Fresh"],
        "keywords": ["salad", "slaw", "grilled", "grill", "bbq", "barbecue", "summer", "gazpacho", "ceviche", "skewer", "watermelon", "peach", "berry", "mango"],
        "faqs": [
            ("What vegan proteins grill best without falling apart?", "Pressed extra-firm tofu slabs, marinated tempeh strips, portobello mushrooms, seitan skewers, and sturdy veggie burgers hold great grill marks."),
            ("How do you make a vegan salad filling enough for dinner?", "Pair crisp greens with roasted chickpeas, crispy tofu, quinoa, avocado, toasted seeds, and a creamy tahini or herb dressing."),
            ("Are these recipes updated through summer?", "Yes—SearchVeg pulls fresh seasonal recipes daily from over 100 creators.")
        ],
    },
    {
        "slug": "healthy-snacks",
        "title": "Healthy WFPB & High-Protein Vegan Snacks",
        "desc": "Wholesome dips, roasted chickpeas, protein energy balls, smoothies, and whole-food plant-based snacks.",
        "intro": "Beat afternoon cravings with nourishing snacks, dips, and drinks packed with whole-food ingredients and plant protein.",
        "interactive_query": "?type=snack&tag=Protein",
        "kind": "combo",
        "type": "snack",
        "any_tags": ["WFPB", "Protein"],
        "faqs": [
            ("What are the best high-protein vegan snacks?", "Hummus with veggies, roasted chickpeas, edamame, peanut butter energy bites, hemp-seed smoothies, and savory tofu poppers are top choices."),
            ("Are these snacks good for work or school lunches?", "Many energy balls, crackers, granolas, and dips pack cleanly in airtight containers—use the Nut Free filter if packing for nut-free schools."),
            ("Can I browse all dips, sauces, and drinks too?", "Visit our full Vegan Snacks, Sides & Drinks collection to explore over 4,500 recipes.")
        ],
    },
    {
        "slug": "comfort-dinners",
        "title": "Vegan Comfort Food Dinners",
        "desc": "Rich, cozy plant-based mac and cheese, creamy pastas, loaded burgers, lasagnas, and crispy tacos.",
        "intro": "Indulgent, crowd-pleasing vegan comfort dinners—from baked mac and cheese to loaded burgers and creamy pastas.",
        "interactive_query": "?type=meal&mood=Comfort",
        "kind": "combo",
        "type": "meal",
        "moods": ["Comfort"],
        "faqs": [
            ("What makes vegan comfort food taste rich without dairy?", "Cashew creams, nutritional yeast, miso paste, roasted garlic, smoked paprika, and plant cheeses deliver deep savory richness."),
            ("Are these recipes good for cooking for non-vegan family and friends?", "Yes—lasagna, creamy pastas, smash burgers, and enchiladas are some of the highest-rated crowd-pleasers on SearchVeg."),
            ("Can I filter comfort dinners for gluten-free or nut-free?", "Click 'Search & Filter All Recipes' above to add Gluten Free, Nut Free, or High Protein.")
        ],
    },
]

def html_esc(s):
    return (str(s or "")
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace('"', "&quot;")
            .replace("'", "&#039;"))

def filter_recipes_for_category(recipes, cat):
    return filter_recipes_by_category(recipes, cat, TAXONOMY)

def generate_category_pages(recipes):
    """Generates crawlable static SEO landing pages under /vegan/<slug>/index.html (single + combo hubs + FAQPage schema)."""
    from urllib.parse import quote
    os.makedirs("vegan", exist_ok=True)
    blog_display = TAXONOMY["BLOG_DISPLAY_MAP"]
    pill_links = " ".join(
        f'<a class="btn" style="text-decoration:none;" href="/vegan/{c["slug"]}/">{html_esc(c["title"].replace(" Recipes", "").replace("Vegan ", ""))}</a>'
        for c in SEO_CATEGORIES
    )

    for cat in SEO_CATEGORIES:
        matched = filter_recipes_for_category(recipes, cat)
        top_items = matched[:24]
        og_img = pick_best_hero_image(top_items)
        canonical = f"https://searchveg.com/vegan/{cat['slug']}/"

        item_list = [{
            "@type": "ListItem",
            "position": i + 1,
            "url": r["link"],
            "name": r["title"],
            "image": r["image"]
        } for i, r in enumerate(top_items)]

        graph = [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Home", "item": "https://searchveg.com/"},
                    {"@type": "ListItem", "position": 2, "name": cat["title"], "item": canonical}
                ]
            },
            {
                "@type": "CollectionPage",
                "name": cat["title"],
                "description": cat["desc"],
                "url": canonical,
            },
            {
                "@type": "ItemList",
                "name": cat["title"],
                "numberOfItems": len(matched),
                "itemListElement": item_list
            }
        ]

        faqs = cat.get("faqs") or []
        faq_section_html = ""
        if faqs:
            graph.append({
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": q,
                        "acceptedAnswer": {"@type": "Answer", "text": a}
                    } for q, a in faqs
                ]
            })
            faq_items = "\n".join(
                f"""        <details class="seo-faq-item"><summary>{html_esc(q)}</summary><p>{html_esc(a)}</p></details>"""
                for q, a in faqs
            )
            faq_section_html = f"""<section class="seo-faq-section" style="max-width:860px;margin:42px auto 0 auto;text-align:left;">
    <h2 style="font-size:1.25em;color:var(--text-color);margin-bottom:14px;">Frequently Asked Questions</h2>
{faq_items}
</section>"""

        schema_json = json.dumps({"@context": "https://schema.org", "@graph": graph})

        cards_html = []
        for r in top_items:
            display_blog = blog_display.get(r["blog_name"], r["blog_name"])
            badges = '<span class="trending-badge">🔥 Trending</span>' if r.get("is_trending") else ""
            for tg in (r.get("special_tags") or []):
                if tg in ("WFPB", "Easy", "Budget", "GF"):
                    badges += f'<span class="{tg.lower()}-badge">{tg}</span>'
            safe_title = html_esc(r["title"])
            safe_blog = html_esc(display_blog)
            creator_href = f'/?creator={quote(r["blog_name"])}'
            cards_html.append(f"""        <article class="card">
            <a href="{html_esc(r['link'])}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;height:100%;">
                <img src="{html_esc(r['image'])}" alt="{safe_title}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/logo.png';this.style.objectFit='contain';this.style.padding='20px';">
                <div class="info">
                    <div class="meta-row">{badges}</div>
                    <h2 class="title" title="{safe_title}">{safe_title}</h2>
                    <div class="blogger">by <span onclick="event.preventDefault();window.location.href='{creator_href}'">{safe_blog}</span></div>
                </div>
            </a>
        </article>""")

        page_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>{html_esc(cat['title'])} | SearchVeg</title>
    <meta name="description" content="{html_esc(cat['desc'])}">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <link rel="canonical" href="{canonical}">
    <meta property="og:title" content="{html_esc(cat['title'])} | SearchVeg">
    <meta property="og:description" content="{html_esc(cat['desc'])}">
    <meta property="og:image" content="{html_esc(og_img)}">
    <meta property="og:url" content="{canonical}">
    <meta property="og:type" content="website">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="{html_esc(cat['title'])} | SearchVeg">
    <meta name="twitter:description" content="{html_esc(cat['desc'])}">
    <meta name="twitter:image" content="{html_esc(og_img)}">
    <link rel="icon" href="/logo.png" type="image/png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css?v=3.2">
    <script type="application/ld+json">{schema_json}</script>
</head>
<body>
<script>if(localStorage.getItem('theme')==='dark')document.body.classList.add('dark-mode');</script>
<nav class="main-nav">
    <a href="/" class="nav-brand-link logo-link" title="Home">
        <img src="/default.png?v=2.1" alt="SearchVeg Logo" class="nav-logo" id="navLogoImg">
        <script>if(localStorage.getItem('theme')==='dark')document.getElementById('navLogoImg').src='/default_darkmode.png?v=2.1';</script>
    </a>
    <div class="nav-links" id="navLinks">
        <a href="/">Find a Recipe</a>
        <a href="/watch/">Watch</a>
        <a href="/match/">Match</a>
        <a href="/meal-plan/">Meal Plan</a>
        <a href="/creators/">Creators</a>
        <a href="/blog/">Blog</a>
        <a href="/about/">About</a>
    </div>
    <div class="nav-actions">
        <button class="theme-toggle-btn" id="themeToggleBtn" aria-label="Toggle dark mode" title="Toggle dark mode">🌙</button>
        <button class="hamburger" id="hamburgerBtn" aria-label="Toggle Menu">☰</button>
    </div>
</nav>
<header style="max-width:900px;margin:0 auto 28px auto;">
    <h1 style="color:var(--accent-color);margin-bottom:8px;">{html_esc(cat['title'])}</h1>
    <p class="sub-intro" style="max-width:700px;margin:0 auto 18px auto;">{html_esc(cat['intro'])} Showing the latest {len(top_items)} of {len(matched):,} matching recipes.</p>
    <a href="/{html_esc(cat['interactive_query'])}" class="btn active-filter" style="display:inline-flex;text-decoration:none;padding:10px 24px;">Search &amp; Filter All {len(matched):,} Recipes →</a>
</header>
<main class="gallery">
{chr(10).join(cards_html)}
</main>
{faq_section_html}
<section style="max-width:1100px;margin:40px auto 0 auto;text-align:center;">
    <h2 style="font-size:1.1em;color:var(--text-muted);margin-bottom:14px;">Explore More Vegan Collections</h2>
    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;">{pill_links}</div>
</section>
<footer>
    <p>SearchVeg aggregates 100% plant-based recipes from independent creators. <a href="/digest/" style="color:var(--accent-color);">Weekly Digest</a> · <a href="/creators/" style="color:var(--accent-color);">100+ Creators</a> · <a href="/blog/" style="color:var(--accent-color);">Blog</a> · <a href="/privacy/" style="color:var(--accent-color);">Privacy</a></p>
</footer>
<script>
const hb=document.getElementById('hamburgerBtn'),nl=document.getElementById('navLinks');
if(hb&&nl)hb.addEventListener('click',()=>{{nl.classList.toggle('active');hb.innerText=hb.innerText==='☰'?'✕':'☰';}});
const tb=document.getElementById('themeToggleBtn'),li=document.getElementById('navLogoImg');
function syncThemeBtn(){{if(tb)tb.textContent=document.body.classList.contains('dark-mode')?'☀️':'🌙';}}
syncThemeBtn();
if(tb)tb.addEventListener('click',()=>{{document.body.classList.toggle('dark-mode');const dk=document.body.classList.contains('dark-mode');if(dk)localStorage.setItem('theme','dark');else localStorage.removeItem('theme');if(li)li.src=dk?'/default_darkmode.png?v=2.1':'/default.png?v=2.1';syncThemeBtn();}});
</script>
<script src="/capacitor-bridge.js?v=1.0"></script>
<script src="/mobile-nav.js?v=1.2" defer></script>
</body>
</html>"""
        out_dir = os.path.join("vegan", cat["slug"])
        os.makedirs(out_dir, exist_ok=True)
        with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as f:
            f.write(page_html)
    print(f"✅ Generated {len(SEO_CATEGORIES)} crawlable category & combo pages under /vegan/")

def _gemini_summarize_creator(name, titles, tags):
    """Generates a crisp 1-sentence summary for a brand-new creator using Gemini API when GEMINI_API_KEY is set."""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        from urllib.request import Request, urlopen
        prompt = (
            f'Write one crisp, enticing 1-sentence summary (10-14 words max) describing the kind of vegan recipes "{name}" makes '
            f'so readers know whether to explore their blog. Be specific about cuisines, dishes, or dietary style—no quotes.\n\n'
            f'Tags: {", ".join(sorted(tags)) or "General Vegan"}\n'
            f'Sample titles: {" | ".join(titles[:15])}'
        )
        payload = json.dumps({
            "contents": [{"parts": [{"text": prompt}]}]
        }).encode("utf-8")
        req = Request(
            f"https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key={api_key}",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
            .strip()
            .strip('"')
            .strip("'")
        )
        return text or None
    except Exception as e:
        print(f"   ⚠️ Gemini creator summary failed for {name}: {e}")
        return None

def _fallback_creator_summary(titles, tags):
    """Synthesizes a concise summary for uncached brand-new creators when no API key is present."""
    title_blob = " ".join(titles).lower()
    themes = []
    checks = [
        ("curries and dals", ("curry", "dal", "dhal", "masala", "tikka")),
        ("baked goods and desserts", ("cake", "cookie", "brownie", "pie", "tart", "muffin", "bread")),
        ("nourishing bowls and salads", ("bowl", "salad", "quinoa", "lentil")),
        ("cozy soups and stews", ("soup", "stew", "chili", "chowder", "ramen")),
        ("pasta and comfort classics", ("pasta", "burger", "mac", "noodle", "taco", "pizza")),
    ]
    for label, kws in checks:
        if any(k in title_blob for k in kws):
            themes.append(label)
        if len(themes) >= 2:
            break
    focus = " and ".join(themes) if themes else "everyday plant-based dishes and comforting seasonal meals"
    tag_note = ""
    if "WFPB" in tags:
        tag_note = "whole-food plant-based "
    elif "GF" in tags:
        tag_note = "gluten-free friendly "
    elif "Budget" in tags:
        tag_note = "budget-conscious "
    elif "Easy" in tags:
        tag_note = "approachable weeknight "
    return f"Curates {tag_note}vegan recipes highlighting {focus}.".capitalize()

def slugify_creator(name):
    s = re.sub(r"[^a-z0-9]+", "-", str(name or "").lower()).strip("-")
    return s or "creator"

SEO_INGREDIENTS = [
    {"slug": "tofu", "name": "Tofu", "term": "tofu", "desc": "Crispy, baked, scrambled, and saucy vegan tofu recipes from 100+ plant-based creators."},
    {"slug": "chickpea", "name": "Chickpea", "term": "chickpea", "desc": "High-protein vegan chickpea curries, salads, roasted snacks, and aquafaba creations."},
    {"slug": "lentil", "name": "Lentil", "term": "lentil", "desc": "Hearty vegan lentil soups, dals, bolognese, shepherd's pies, and high-protein bowls."},
    {"slug": "cauliflower", "name": "Cauliflower", "term": "cauliflower", "desc": "Crispy buffalo cauliflower, creamy soups, roasted steaks, and vegan curries."},
    {"slug": "sweet-potato", "name": "Sweet Potato", "term": "sweet potato", "desc": "Stuffed sweet potatoes, cozy stews, fries, curries, and plant-based brownies."},
    {"slug": "mushroom", "name": "Mushroom", "term": "mushroom", "desc": "Savory umami vegan mushroom pastas, risottos, stews, and plant-based steaks."},
    {"slug": "black-bean", "name": "Black Bean", "term": "black bean", "desc": "Vegan black bean burgers, tacos, enchiladas, brownies, and chili recipes."},
    {"slug": "tempeh", "name": "Tempeh", "term": "tempeh", "desc": "Marinated, crispy, and grilled vegan tempeh bowls, stir-fries, and sandwiches."},
    {"slug": "quinoa", "name": "Quinoa", "term": "quinoa", "desc": "Protein-packed vegan quinoa salads, stuffed veggies, breakfast bowls, and patties."},
    {"slug": "avocado", "name": "Avocado", "term": "avocado", "desc": "Creamy avocado pastas, fresh salads, chocolate mousses, and toast ideas."},
    {"slug": "broccoli", "name": "Broccoli", "term": "broccoli", "desc": "Roasted broccoli sides, cheesy vegan broccoli soups, stir-fries, and pasta bakes."},
    {"slug": "pumpkin", "name": "Pumpkin", "term": "pumpkin", "desc": "Cozy vegan pumpkin curries, pasta sauces, pancakes, muffins, and seasonal pies."},
    {"slug": "spinach", "name": "Spinach", "term": "spinach", "desc": "Iron-rich vegan spinach curries, creamy pastas, smoothies, and savory galettes."},
    {"slug": "tahini", "name": "Tahini", "term": "tahini", "desc": "Velvety tahini dressings, roasted veggie bowls, noodles, and halvah-inspired bakes."},
    {"slug": "oat", "name": "Oat", "term": "oat", "desc": "Baked oats, chewy oatmeal cookies, granola, pancakes, and creamy oat milk recipes."},
    {"slug": "coconut", "name": "Coconut", "term": "coconut", "desc": "Creamy coconut curries, laksa, chia puddings, and dairy-free coconut desserts."},
    {"slug": "potato", "name": "Potato", "term": "potato", "desc": "Crispy roasted potatoes, creamy vegan mashed potatoes, soups, curries, and skillet hashes."},
    {"slug": "peanut", "name": "Peanut & Peanut Butter", "term": "peanut", "desc": "Savory peanut noodles, Thai satay sauces, cookies, energy bites, and creamy smoothies."},
    {"slug": "apple", "name": "Apple", "term": "apple", "desc": "Warm vegan apple crisps, pies, cinnamon muffins, autumn salads, and baked oatmeal."},
    {"slug": "banana", "name": "Banana", "term": "banana", "desc": "Fluffy vegan banana bread, nice cream, pancakes, muffins, and naturally sweet treats."},
    {"slug": "tomato", "name": "Tomato", "term": "tomato", "desc": "Roasted tomato soups, rich marinara pastas, bruschetta, curries, and summer salads."},
    {"slug": "squash", "name": "Butternut & Winter Squash", "term": "squash", "desc": "Velvety butternut squash soups, roasted autumn bowls, creamy pasta sauces, and stuffed halves."},
    {"slug": "strawberry", "name": "Strawberry", "term": "strawberry", "desc": "Fresh vegan strawberry shortcakes, chia jams, smoothies, tarts, and summer salads."},
    {"slug": "carrot", "name": "Carrot", "term": "carrot", "desc": "Spiced vegan carrot cakes, maple-roasted carrots, ginger soups, and smoky carrot lox."},
    {"slug": "kale", "name": "Kale", "term": "kale", "desc": "Massaged kale Caesar salads, crispy kale chips, Tuscan white bean soups, and pesto pastas."},
    {"slug": "blueberry", "name": "Blueberry", "term": "blueberry", "desc": "Vegan blueberry muffins, pancakes, cobblers, lemon loaf cakes, and breakfast bowls."},
    {"slug": "zucchini", "name": "Zucchini", "term": "zucchini", "desc": "Tender zucchini bread, grilled summer pasta, crispy fritters, stuffed boats, and curries."},
    {"slug": "cashew", "name": "Cashew", "term": "cashew", "desc": "Ultra-creamy cashew Alfredo, dairy-free cheesecakes, sour cream, queso, and rich curries."},
    {"slug": "white-bean", "name": "White Bean & Cannellini", "term": "cannellini", "aliases": ["white bean"], "desc": "Creamy Tuscan white bean stews, garlicky dips, soups, salads, and high-protein skillet meals."},
    {"slug": "miso", "name": "Miso", "term": "miso", "desc": "Umami-packed vegan miso ramen, glazed eggplant, savory dressings, pastas, and cozy broths."},
    {"slug": "cabbage", "name": "Cabbage", "term": "cabbage", "desc": "Charred cabbage steaks, crunchy slaws, stir-fried noodles, dumpling bowls, and hearty soups."},
    {"slug": "cranberry", "name": "Cranberry", "term": "cranberry", "desc": "Tart vegan cranberry sauces, holiday bakes, scones, stuffed squash, and festive salads."},
    {"slug": "eggplant", "name": "Eggplant", "term": "eggplant", "desc": "Silky roasted eggplant curries, baba ganoush, crispy parmesan, miso-glazed bowls, and pasta."},
    {"slug": "brussels-sprout", "name": "Brussels Sprout", "term": "brussels sprout", "desc": "Caramelized maple-balsamic Brussels sprouts, shaved salads, air-fried sides, and sheet-pan meals."},
    {"slug": "jackfruit", "name": "Jackfruit", "term": "jackfruit", "desc": "Tender pulled BBQ jackfruit sandwiches, carnitas tacos, curries, pot pies, and empanadas."},
    {"slug": "seitan", "name": "Seitan", "term": "seitan", "desc": "High-protein homemade seitan steaks, crispy wings, gyros, stir-fries, and holiday roasts."},
    {"slug": "edamame", "name": "Edamame", "term": "edamame", "desc": "Protein-rich vegan edamame crunch salads, sesame noodle bowls, fried rice, and quick snacks."},
]

def _collect_creator_profiles(recipes):
    blog_display = TAXONOMY["BLOG_DISPLAY_MAP"]
    creators = {}
    for r in recipes:
        raw_name = r.get("blog_name")
        if not raw_name:
            continue
        disp = blog_display.get(raw_name, raw_name)
        entry = creators.setdefault(disp, {
            "display": disp,
            "raw": raw_name,
            "slug": slugify_creator(disp),
            "count": 0,
            "latest": "",
            "trending": False,
            "sample_img": r.get("image", ""),
            "tags": set(),
            "titles": [],
            "recipes": [],
            "domain": ""
        })
        entry["count"] += 1
        entry["recipes"].append(r)
        if len(entry["titles"]) < 15 and r.get("title"):
            entry["titles"].append(r["title"])
        if r.get("date", "") > entry["latest"]:
            entry["latest"] = r.get("date", "")
            if r.get("image") and not is_suspicious_image_url(r.get("image")):
                entry["sample_img"] = r.get("image")
        elif is_suspicious_image_url(entry["sample_img"]) and not is_suspicious_image_url(r.get("image")):
            entry["sample_img"] = r.get("image")
        if r.get("is_trending"):
            entry["trending"] = True
        for t in (r.get("special_tags") or []):
            entry["tags"].add(t)
        if not entry["domain"] and r.get("link"):
            entry["domain"] = urlparse(r["link"]).netloc.replace("www.", "")
    # Deduplicate slugs deterministically if two distinct creators ever sanitize identically
    seen_slugs = {}
    for disp in sorted(creators.keys()):
        base = creators[disp]["slug"]
        if base in seen_slugs:
            seen_slugs[base] += 1
            creators[disp]["slug"] = f"{base}-{seen_slugs[base]}"
        else:
            seen_slugs[base] = 1
    return sorted(creators.values(), key=lambda c: (1 if c["trending"] else 0, c["count"]), reverse=True)

def generate_creator_directory(recipes):
    """Generates /creators/index.html and dedicated /creators/<slug>/index.html profile pages."""
    from urllib.parse import quote
    os.makedirs("creators", exist_ok=True)
    summaries_path = "creator_summaries.json"
    summaries = {}
    if os.path.exists(summaries_path):
        try:
            with open(summaries_path, "r", encoding="utf-8") as f:
                summaries = json.load(f)
        except Exception:
            summaries = {}
    summaries_dirty = False

    videos_by_slug = {}
    if os.path.exists("videos.json"):
        try:
            with open("videos.json", "r", encoding="utf-8") as vf:
                vpayload = json.load(vf)
            for v in (vpayload.get("videos") or []):
                vslug = str(v.get("creator_slug") or "").strip().lower()
                if vslug and v.get("id"):
                    videos_by_slug.setdefault(vslug, []).append(v)
            for vslug in videos_by_slug:
                videos_by_slug[vslug].sort(key=lambda x: str(x.get("published") or ""), reverse=True)
        except Exception:
            videos_by_slug = {}

    sorted_creators = _collect_creator_profiles(recipes)
    cards = []
    for c in sorted_creators:
        summary = summaries.get(c["display"])
        if not summary:
            ai_summary = _gemini_summarize_creator(c["display"], c["titles"], c["tags"])
            if ai_summary:
                summary = ai_summary
                summaries[c["display"]] = summary
                summaries_dirty = True
            else:
                summary = _fallback_creator_summary(c["titles"], c["tags"])

        latest_day = c["latest"][:10] if c["latest"] else ""
        profile_href = f'/creators/{c["slug"]}/'
        search_blob = f"{c['display']} {c['domain']} {summary}".lower()
        cards.append(f"""        <article class="card creator-card" data-name="{html_esc(search_blob)}">
            <a href="{profile_href}" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;height:100%;">
                <img src="{html_esc(c['sample_img'])}" alt="{html_esc(c['display'])}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/logo.png';this.style.objectFit='contain';this.style.padding='20px';">
                <div class="info">
                    <h2 class="title">{html_esc(c['display'])}</h2>
                    <p class="creator-summary">{html_esc(summary)}</p>
                    <div class="blogger">{c['count']:,} recipes · {html_esc(c['domain'])}</div>
                </div>
            </a>
        </article>""")

        # Generate dedicated SEO profile page: /creators/<slug>/index.html
        top_recipes = sorted(c["recipes"], key=lambda r: r.get("date", ""), reverse=True)[:24]
        canonical = f"https://searchveg.com/creators/{c['slug']}/"
        og_img = c["sample_img"] if str(c["sample_img"]).startswith("http") else "https://searchveg.com/default.png"
        schema_json = json.dumps({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            "name": f"{c['display']} Vegan Recipes",
            "description": summary,
            "url": canonical,
            "mainEntity": {
                "@type": "ItemList",
                "numberOfItems": len(top_recipes),
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": i + 1,
                        "url": r["link"],
                        "name": r["title"],
                    }
                    for i, r in enumerate(top_recipes[:12])
                ],
            },
        })
        recipe_cards_html = []
        for r in top_recipes:
            safe_title = html_esc(r["title"])
            recipe_cards_html.append(f"""        <article class="card">
            <a href="{html_esc(r['link'])}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;height:100%;">
                <img src="{html_esc(r['image'])}" alt="{safe_title}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/logo.png';this.style.objectFit='contain';this.style.padding='20px';">
                <div class="info">
                    <h2 class="title" title="{safe_title}">{safe_title}</h2>
                    <div class="blogger">by {html_esc(c['display'])}</div>
                </div>
            </a>
        </article>""")

        personal_badge = html_esc(f'<a href="{canonical}" target="_blank" rel="noopener">Featured on SearchVeg — {c["display"]}</a>')
        interactive_href = f'/?creator={quote(c["raw"])}'

        shared_theme_preload = """<script>
    (function() {
        if (localStorage.getItem('theme') === 'dark') {
            document.body.classList.add('dark-mode');
        }
        var p = new URLSearchParams(window.location.search);
        var ov = (p.get('theme') || '').toLowerCase();
        var m = new Date().getMonth() + 1;
        var st = null;
        if (ov === 'none' || ov === 'off') st = null;
        else if (ov === 'holiday' || ov === 'thanksgiving' || ov === 'veganuary') st = ov;
        else if (m === 11) st = 'thanksgiving';
        else if (m === 12) st = 'holiday';
        else if (m === 1) st = 'veganuary';
        if (st) {
            document.body.classList.add('theme-' + st);
            var tc = document.querySelector('meta[name="theme-color"]');
            if (tc) tc.content = st === 'holiday' ? '#2F5D3A' : (st === 'thanksgiving' ? '#B45309' : '#2E7D5B');
        }
        window.__svSeasonalTheme = st;
    })();
</script>"""

        shared_nav = """<nav class="main-nav">
    <a href="/" class="nav-brand-link logo-link" title="Home">
        <img src="/default.png?v=2.1" alt="SearchVeg Logo" class="nav-logo" id="navLogoImg" fetchpriority="high" decoding="async">
        <span id="seasonalLogoAccent" class="seasonal-logo-accent" aria-hidden="true"></span>
        <script>if(localStorage.getItem('theme')==='dark')document.getElementById('navLogoImg').src='/default_darkmode.png?v=2.1';</script>
    </a>
    <div class="nav-links" id="navLinks">
        <a href="/">Find a Recipe</a>
        <a href="/watch/">Watch</a>
        <a href="/match/">Match</a>
        <a href="/meal-plan/">Meal Plan</a>
        <a href="/creators/" class="active-nav">Creators</a>
        <a href="/blog/">Blog</a>
        <a href="/about/">About</a>
    </div>
    <div class="nav-actions">
        <a href="/watch/" class="mobile-watch-link" aria-label="Watch vegan recipe Shorts">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
            <span>Watch</span>
        </a>
        <button type="button" class="theme-toggle-btn" id="themeToggleBtn" aria-label="Switch to dark mode" title="Switch to dark mode">🌙</button>
        <button class="hamburger" id="hamburgerBtn" aria-label="Toggle Menu">☰</button>
    </div>
</nav>"""

        shared_footer = """<footer class="site-footer">
    <div class="footer-inner">
        <div class="footer-grid" aria-label="Browse vegan recipe directories">
            <div class="footer-col">
                <h3 class="footer-heading">Popular Collections</h3>
                <ul>
                    <li><a href="/digest/">Weekly Top 10 Digest</a></li>
                    <li><a href="/vegan/trending/">Trending Vegan</a></li>
                    <li><a href="/vegan/high-protein-dinners/">High-Protein Dinners</a></li>
                    <li><a href="/vegan/easy-weeknight-dinners/">Easy Weeknight Dinners</a></li>
                    <li><a href="/vegan/quick-30-minute/">Quick 30-Minute Meals</a></li>
                    <li><a href="/vegan/budget-meals/">Budget Meals</a></li>
                </ul>
            </div>
            <div class="footer-col">
                <h3 class="footer-heading">Diets &amp; Cuisines</h3>
                <ul>
                    <li><a href="/vegan/meals/">Vegan Dinners</a></li>
                    <li><a href="/vegan/sweets/">Vegan Desserts</a></li>
                    <li><a href="/vegan/snacks-sides/">Snacks &amp; Sides</a></li>
                    <li><a href="/vegan/high-protein/">High Protein Vegan</a></li>
                    <li><a href="/vegan/wfpb/">Whole Food Plant Based</a></li>
                    <li><a href="/vegan/gluten-free/">Gluten Free Vegan</a></li>
                </ul>
            </div>
            <div class="footer-col">
                <h3 class="footer-heading">Top Ingredients</h3>
                <ul>
                    <li><a href="/vegan/in-season/">In Season Now</a></li>
                    <li><a href="/vegan/ingredients/">All 37 Ingredients</a></li>
                    <li><a href="/vegan/ingredients/tofu/">Tofu Recipes</a></li>
                    <li><a href="/vegan/ingredients/chickpea/">Chickpea Recipes</a></li>
                    <li><a href="/vegan/ingredients/lentil/">Lentil Recipes</a></li>
                    <li><a href="/vegan/ingredients/mushroom/">Mushroom Recipes</a></li>
                </ul>
            </div>
            <div class="footer-col">
                <h3 class="footer-heading">Explore SearchVeg</h3>
                <ul>
                    <li><a href="/watch/">Watch Vegan Shorts</a></li>
                    <li><a href="/creators/">100+ Creators</a></li>
                    <li><a href="/blog/">Blog</a></li>
                    <li><a href="/about/">About SearchVeg</a></li>
                    <li><a href="/privacy/">Privacy Policy</a></li>
                    <li><a href="/feed.xml">RSS Feed</a></li>
                </ul>
                <p class="footer-about-note">Updated daily with fresh plant-based recipes from 100+ independent vegan creators.</p>
            </div>
        </div>
        <p class="footer-disclaimer">SearchVeg sends 100% of recipe clicks directly to the independent creators who test, photograph, and write each plant-based meal.</p>
    </div>
</footer>"""

        shared_theme_script = """(function(){
    var logoAccents={
        holiday:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3L7 10H10.5L6 16H18L13.5 10H17L12 3Z" fill="currentColor" fill-opacity="0.16"/><path d="M12 16V21"/><circle cx="12" cy="8.5" r="1.2" fill="#9E2A2B" stroke="none"/><circle cx="10" cy="13" r="1.1" fill="#9E2A2B" stroke="none"/><circle cx="14.2" cy="13.5" r="1.1" fill="#9E2A2B" stroke="none"/></svg>',
        thanksgiving:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L9.5 7.5L5 6.5L7.5 11L3.5 12.5L8 15L7 18.5L12 16.5L17 18.5L16 15L20.5 12.5L16.5 11L19 6.5L14.5 7.5L12 2Z" fill="currentColor" fill-opacity="0.18"/><path d="M12 16.5V22"/></svg>',
        veganuary:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V11"/><path d="M12 13C12 8.5 8.5 5 4 5C4 9.5 7.5 13 12 13Z" fill="currentColor" fill-opacity="0.18"/><path d="M12 11C12 6.5 15.5 3 20 3C20 7.5 16.5 11 12 11Z" fill="currentColor" fill-opacity="0.18"/></svg>'
    };
    var ae=document.getElementById('seasonalLogoAccent');
    if(ae&&window.__svSeasonalTheme&&logoAccents[window.__svSeasonalTheme])ae.innerHTML=logoAccents[window.__svSeasonalTheme];
})();
const hb=document.getElementById('hamburgerBtn'),nl=document.getElementById('navLinks');
if(hb&&nl)hb.addEventListener('click',()=>{nl.classList.toggle('active');hb.innerText=hb.innerText==='☰'?'✕':'☰';});
const tb=document.getElementById('themeToggleBtn'),li=document.getElementById('navLogoImg');
function syncThemeBtn(){
    const dk=document.body.classList.contains('dark-mode');
    if(tb){tb.textContent=dk?'☀️':'🌙';tb.setAttribute('aria-label',dk?'Switch to light mode':'Switch to dark mode');tb.title=dk?'Switch to light mode':'Switch to dark mode';}
}
syncThemeBtn();
if(tb)tb.addEventListener('click',()=>{document.body.classList.toggle('dark-mode');const dk=document.body.classList.contains('dark-mode');if(dk)localStorage.setItem('theme','dark');else localStorage.removeItem('theme');if(li)li.src=dk?'/default_darkmode.png?v=2.1':'/default.png?v=2.1';syncThemeBtn();});"""

        creator_shorts = videos_by_slug.get(c["slug"], [])
        shorts_cta_html = ""
        shorts_section_html = ""
        if creator_shorts:
            first_vid_href = f"/watch/?v={quote(str(creator_shorts[0]['id']), safe='')}"
            shorts_cta_html = f'\n        <a href="{first_vid_href}" class="btn">▶ Watch Shorts ({len(creator_shorts)})</a>'
            short_cards = []
            for sv in creator_shorts[:12]:
                sv_id = quote(str(sv["id"]), safe="")
                sv_href = f"/watch/?v={sv_id}"
                sv_poster = f"https://i.ytimg.com/vi/{sv_id}/oar2.jpg"
                sv_fallback = f"https://i.ytimg.com/vi/{sv_id}/hqdefault.jpg"
                sv_title = html_esc(sv.get("title") or "")
                sv_creator = html_esc(sv.get("creator") or c["display"])
                short_cards.append(f"""            <a href="{sv_href}" class="creator-short-card" aria-label="Watch {sv_title}">
                <div class="creator-short-thumb">
                    <img src="{sv_poster}" alt="{sv_title}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='{sv_fallback}';this.style.transform='scale(1.36)';">
                    <span class="creator-short-play" aria-hidden="true">▶</span>
                </div>
                <span class="creator-short-title">{sv_title}</span>
                <span class="creator-short-creator">{sv_creator}</span>
            </a>""")
            shorts_section_html = f"""
<section class="creator-shorts-strip" aria-label="Recent Recipe Shorts">
    <style>
        .creator-shorts-strip{{max-width:1180px;margin:0 auto 28px auto;padding:0 16px;}}
        .creator-shorts-head{{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;flex-wrap:wrap;}}
        .creator-shorts-head h2{{margin:0;font-size:1.15rem;color:var(--text-main);display:flex;align-items:center;gap:8px;}}
        .creator-shorts-head a{{font-size:0.88rem;font-weight:600;color:var(--accent-color);text-decoration:none;}}
        .creator-shorts-head a:hover{{text-decoration:underline;}}
        .creator-shorts-row{{display:flex;gap:12px;overflow-x:auto;padding-bottom:6px;scroll-snap-type:x proximity;}}
        .creator-short-card{{flex:0 0 148px;scroll-snap-align:start;text-decoration:none;color:inherit;display:flex;flex-direction:column;gap:5px;}}
        .creator-short-thumb{{position:relative;aspect-ratio:9/16;border-radius:14px;overflow:hidden;background:#111;border:1px solid var(--input-border);box-shadow:0 4px 14px rgba(0,0,0,0.12);}}
        .creator-short-thumb img{{width:100%;height:100%;object-fit:cover;display:block;transition:transform 0.2s ease;}}
        .creator-short-card:hover .creator-short-thumb img{{transform:scale(1.04);}}
        .creator-short-play{{position:absolute;right:8px;bottom:8px;width:30px;height:30px;border-radius:50%;background:rgba(12,15,11,0.78);color:#fff;font-size:11px;display:inline-flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,0.28);}}
        .creator-short-title{{font-size:0.82rem;font-weight:600;line-height:1.3;color:var(--text-main);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}}
        .creator-short-creator{{font-size:0.74rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}}
        .creator-written-head{{max-width:1180px;margin:0 auto 14px auto;padding:0 16px;}}
        .creator-written-head h2{{margin:0;font-size:1.15rem;color:var(--text-main);}}
    </style>
    <div class="creator-shorts-head">
        <h2>▶ Recent Recipe Shorts</h2>
        <a href="{first_vid_href}">Open in Watch →</a>
    </div>
    <div class="creator-shorts-row">
{chr(10).join(short_cards)}
    </div>
</section>
<div class="creator-written-head"><h2>Written Recipes</h2></div>"""

        profile_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>{html_esc(c['display'])} Vegan Recipes ({c['count']:,}) | SearchVeg</title>
    <meta name="description" content="{html_esc(c['display'])}: {html_esc(summary)} Browse {c['count']:,} indexed recipes on SearchVeg.">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <meta name="theme-color" content="#4D7320">
    <link rel="canonical" href="{canonical}">
    <meta property="og:title" content="{html_esc(c['display'])} Vegan Recipes | SearchVeg">
    <meta property="og:description" content="{html_esc(summary)}">
    <meta property="og:image" content="{html_esc(og_img)}">
    <meta property="og:url" content="{canonical}">
    <meta property="og:type" content="website">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="{html_esc(c['display'])} Vegan Recipes | SearchVeg">
    <meta name="twitter:description" content="{html_esc(summary)}">
    <meta name="twitter:image" content="{html_esc(og_img)}">
    <link rel="icon" href="/logo.png" type="image/png">
    <link rel="apple-touch-icon" href="/logo.png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css?v=3.9">
    <script type="application/ld+json">{schema_json}</script>
</head>
<body>
{shared_theme_preload}
{shared_nav}
<header class="creators-hero">
    <h1 class="editorial-title">{html_esc(c['display'])}</h1>
    <p class="editorial-subtitle">{html_esc(summary)}</p>
    <p class="creator-meta-line">{c['count']:,} recipes indexed from <strong>{html_esc(c['domain'])}</strong> · Updated {latest_day}</p>
    <div class="creators-hero-actions">
        <a href="{interactive_href}" class="btn active-filter">Search &amp; Filter All {c['count']:,} Recipes →</a>{shorts_cta_html}
        <a href="/creators/" class="btn">← All Creators</a>
    </div>
</header>{shorts_section_html}
<main class="gallery">
{chr(10).join(recipe_cards_html)}
</main>
<section class="editorial-card creator-attribution-card">
    <h2>Are you {html_esc(c['display'])}?</h2>
    <p>Share your SearchVeg creator page with your readers or add a clean attribution link on your blog:</p>
    <code id="badgeSnippet" class="creator-code-snippet">{personal_badge}</code>
    <button type="button" class="btn" onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById('badgeSnippet').textContent).then(()=>{{this.textContent='✓ Copied';setTimeout(()=>this.textContent='Copy Creator Link',2000);}})">Copy Creator Link</button>
</section>
{shared_footer}
<script>
{shared_theme_script}
</script>
<script src="/capacitor-bridge.js?v=1.0"></script>
<script src="/mobile-nav.js?v=1.2" defer></script>
</body>
</html>"""
        c_dir = os.path.join("creators", c["slug"])
        os.makedirs(c_dir, exist_ok=True)
        with open(os.path.join(c_dir, "index.html"), "w", encoding="utf-8") as f:
            f.write(profile_html)

    if summaries_dirty:
        try:
            with open(summaries_path, "w", encoding="utf-8") as f:
                json.dump(summaries, f, indent=2, ensure_ascii=False)
                f.write("\n")
        except Exception as e:
            print(f"   ⚠️ Could not write updated creator_summaries.json: {e}")

    badge_code = '&lt;a href="https://searchveg.com/creators/" target="_blank" rel="noopener"&gt;Featured on SearchVeg&lt;/a&gt;'
    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Vegan Food Bloggers &amp; Creators Directory | SearchVeg</title>
    <meta name="description" content="Explore all {len(sorted_creators)} plant-based recipe creators indexed on SearchVeg, including culinary style summaries, recipe counts, and direct links.">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <meta name="theme-color" content="#4D7320">
    <link rel="canonical" href="https://searchveg.com/creators/">
    <meta property="og:title" content="100+ Vegan Recipe Creators | SearchVeg">
    <meta property="og:description" content="Browse all {len(sorted_creators)} plant-based bloggers and chefs featured on SearchVeg.">
    <meta property="og:image" content="https://searchveg.com/default.png">
    <meta property="og:url" content="https://searchveg.com/creators/">
    <meta name="twitter:card" content="summary_large_image">
    <link rel="icon" href="/logo.png" type="image/png">
    <link rel="apple-touch-icon" href="/logo.png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css?v=3.9">
</head>
<body>
{shared_theme_preload}
{shared_nav}
<header class="creators-hero">
    <h1 class="editorial-title">{len(sorted_creators)} Vegan Creators Indexed Daily</h1>
    <p class="editorial-subtitle">Every recipe on SearchVeg links straight to its original creator. Browse styles or filter below—or <a href="/about/">submit a plant-based blog</a>.</p>
    <div class="search-row creators-search-row">
        <div class="search-wrapper">
            <label for="creatorFilter" class="sr-only">Filter creators</label>
            <span class="creator-search-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="11" cy="11" r="8"></circle>
                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                </svg>
            </span>
            <input type="text" id="creatorFilter" placeholder="Filter {len(sorted_creators)} creators by name, cuisine, or style (e.g. baking, korean, wfpb)..." inputmode="search" autocomplete="off">
        </div>
    </div>
</header>
<main class="gallery" id="creatorsGallery">
{chr(10).join(cards)}
</main>
<section class="editorial-card creator-attribution-card">
    <h2>Featured on SearchVeg?</h2>
    <p>Share your SearchVeg creator page with your readers or add a clean attribution link on your press or about page:</p>
    <code id="badgeSnippet" class="creator-code-snippet">{badge_code}</code>
    <button type="button" class="btn" onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById('badgeSnippet').textContent).then(()=>{{this.textContent='✓ Copied';setTimeout(()=>this.textContent='Copy Attribution Link',2000);}})">Copy Attribution Link</button>
</section>
{shared_footer}
<script>
{shared_theme_script}
const cf=document.getElementById('creatorFilter');
if(cf)cf.addEventListener('input',()=>{{
    const q=cf.value.trim().toLowerCase();
    document.querySelectorAll('.creator-card').forEach(card=>{{
        card.style.display=!q||card.dataset.name.includes(q)?'':'none';
    }});
}});
</script>
<script src="/capacitor-bridge.js?v=1.0"></script>
<script src="/mobile-nav.js?v=1.2" defer></script>
</body>
</html>"""
    with open(os.path.join("creators", "index.html"), "w", encoding="utf-8") as f:
        f.write(html)
    print(f"✅ Generated /creators/index.html + {len(sorted_creators)} dedicated creator profile pages")

def _card_img_tag(raw_img, safe_title):
    opt = optimize_image_url(raw_img, 600)
    raw_esc = html_esc(raw_img)
    opt_esc = html_esc(opt)
    if opt and opt != raw_img:
        err_js = f"if(!this.dataset.rawTried){{this.dataset.rawTried='1';this.src='{raw_esc}';return;}}this.onerror=null;this.src='/logo.png';this.style.objectFit='contain';this.style.padding='20px';"
    else:
        err_js = "this.onerror=null;this.src='/logo.png';this.style.objectFit='contain';this.style.padding='20px';"
    return f'<img src="{opt_esc}" alt="{safe_title}" loading="lazy" sizes="(max-width: 600px) 92vw, 380px" referrerpolicy="no-referrer" onerror="{err_js}">'

def generate_ingredient_pages(recipes):
    """Generates high-intent static ingredient hubs under /vegan/ingredients/<slug>/index.html + /vegan/ingredients/index.html."""
    from collections import Counter
    from urllib.parse import quote
    blog_display = TAXONOMY["BLOG_DISPLAY_MAP"]
    ing_links = "".join(
        f'<a href="/vegan/ingredients/{item["slug"]}/" class="btn" style="font-size:13px;padding:7px 14px;">{html_esc(item["name"])}</a>'
        for item in SEO_INGREDIENTS
    )
    directory_entries = []

    for item in SEO_INGREDIENTS:
        term = item["term"].lower()
        aliases = item.get("aliases") or []
        matched = [r for r in recipes if match_ingredient_term(r, term, aliases)]
        top_items = matched[:24]
        if not top_items:
            continue

        # Compute top co-occurring pantry pairings from `ing` arrays
        pair_counts = Counter()
        self_terms = {term} | {a.lower() for a in aliases}
        for r in matched:
            for ing_tok in (r.get("ing") or []):
                low = str(ing_tok).strip().lower()
                if not low or low in self_terms or any(st in low for st in self_terms):
                    continue
                pair_counts[low] += 1
        top_pairings = [p for p, _ in pair_counts.most_common(6)]

        canonical = f"https://searchveg.com/vegan/ingredients/{item['slug']}/"
        og_img = pick_best_hero_image(top_items)
        directory_entries.append({
            "slug": item["slug"],
            "name": item["name"],
            "term": item["term"],
            "desc": item["desc"],
            "count": len(matched),
            "hero": og_img,
        })

        pretty_pairs = ", ".join(p.title() for p in top_pairings[:4]) if top_pairings else "garlic, greens, and herbs"
        faqs = [
            (
                f"How many vegan {item['name'].lower()} recipes are indexed on SearchVeg?",
                f"SearchVeg currently indexes {len(matched):,} 100% plant-based {item['name'].lower()} recipes across 100+ independent vegan creators, updated daily."
            ),
            (
                f"What ingredients pair best with {item['name'].lower()} in vegan cooking?",
                f"Across our indexed recipes, {item['name'].lower()} pairs most frequently with {pretty_pairs}. Click any pairing chip above to launch Fridge Mode with both ingredients."
            ),
            (
                f"Can I filter vegan {item['name'].lower()} recipes for Gluten-Free, High-Protein, or Nut-Free?",
                f"Yes! Click 'Search & Filter All {len(matched):,} {item['name']} Recipes' above to combine {item['name'].lower()} with Gluten-Free, High-Protein, WFPB, Nut-Free, or Soy-Free filters."
            ),
        ]

        graph = [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Home", "item": "https://searchveg.com/"},
                    {"@type": "ListItem", "position": 2, "name": "Vegan Ingredients", "item": "https://searchveg.com/vegan/ingredients/"},
                    {"@type": "ListItem", "position": 3, "name": f"Vegan {item['name']} Recipes", "item": canonical},
                ],
            },
            {
                "@type": "CollectionPage",
                "name": f"Vegan {item['name']} Recipes",
                "description": item["desc"],
                "url": canonical,
            },
            {
                "@type": "ItemList",
                "name": f"Vegan {item['name']} Recipes",
                "numberOfItems": len(matched),
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": i + 1,
                        "url": r["link"],
                        "name": r["title"],
                        "image": r.get("image", ""),
                    }
                    for i, r in enumerate(top_items[:16])
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": q,
                        "acceptedAnswer": {"@type": "Answer", "text": a},
                    }
                    for q, a in faqs
                ],
            },
        ]
        schema_json = json.dumps({"@context": "https://schema.org", "@graph": graph})

        pairing_html = ""
        if top_pairings:
            pair_chips = "".join(
                f'<a href="/?fridge={quote(term + "," + p)}" class="btn" style="font-size:12.5px;padding:6px 13px;text-decoration:none;">🥕 {html_esc(item["name"])} + {html_esc(p.title())}</a>'
                for p in top_pairings
            )
            pairing_html = f"""    <div style="margin-top:16px;display:flex;flex-wrap:wrap;justify-content:center;gap:8px;align-items:center;">
        <span style="font-size:12.5px;font-weight:700;color:var(--text-muted);">Popular Fridge Pairings:</span>
        {pair_chips}
    </div>"""

        faq_items = "\n".join(
            f"""        <details class="seo-faq-item"><summary>{html_esc(q)}</summary><p>{html_esc(a)}</p></details>"""
            for q, a in faqs
        )
        faq_section_html = f"""<section class="seo-faq-section" style="max-width:860px;margin:42px auto 0 auto;text-align:left;">
    <h2 style="font-size:1.25em;color:var(--text-color);margin-bottom:14px;">Frequently Asked Questions</h2>
{faq_items}
</section>"""

        cards_html = []
        for r in top_items:
            disp_blog = blog_display.get(r["blog_name"], r["blog_name"])
            creator_href = f'/creators/{slugify_creator(disp_blog)}/'
            safe_title = html_esc(r["title"])
            safe_blog = html_esc(disp_blog)
            cards_html.append(f"""        <article class="card">
            <a href="{html_esc(r['link'])}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;height:100%;">
                {_card_img_tag(r.get('image', ''), safe_title)}
                <div class="info">
                    <h2 class="title" title="{safe_title}">{safe_title}</h2>
                    <div class="blogger">by <span onclick="event.preventDefault();window.location.href='{creator_href}'">{safe_blog}</span></div>
                </div>
            </a>
        </article>""")

        q_href = f'/?q={quote(item["term"])}'
        fridge_href = f'/?fridge={quote(item["term"])}'
        page_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Vegan {html_esc(item['name'])} Recipes ({len(matched):,}) | SearchVeg</title>
    <meta name="description" content="{html_esc(item['desc'])}">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <link rel="canonical" href="{canonical}">
    <meta property="og:title" content="Vegan {html_esc(item['name'])} Recipes | SearchVeg">
    <meta property="og:description" content="{html_esc(item['desc'])}">
    <meta property="og:image" content="{html_esc(og_img)}">
    <meta property="og:url" content="{canonical}">
    <meta property="og:type" content="website">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="Vegan {html_esc(item['name'])} Recipes | SearchVeg">
    <meta name="twitter:description" content="{html_esc(item['desc'])}">
    <meta name="twitter:image" content="{html_esc(og_img)}">
    <link rel="icon" href="/logo.png" type="image/png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css?v=3.2">
    <script type="application/ld+json">{schema_json}</script>
</head>
<body>
<script>if(localStorage.getItem('theme')==='dark')document.body.classList.add('dark-mode');</script>
<nav class="main-nav">
    <a href="/" class="nav-brand-link logo-link" title="Home">
        <img src="/default.png?v=2.1" alt="SearchVeg Logo" class="nav-logo" id="navLogoImg">
        <script>if(localStorage.getItem('theme')==='dark')document.getElementById('navLogoImg').src='/default_darkmode.png?v=2.1';</script>
    </a>
    <div class="nav-links" id="navLinks">
        <a href="/">Find a Recipe</a>
        <a href="/watch/">Watch</a>
        <a href="/match/">Match</a>
        <a href="/meal-plan/">Meal Plan</a>
        <a href="/creators/">Creators</a>
        <a href="/blog/">Blog</a>
        <a href="/about/">About</a>
    </div>
    <div class="nav-actions">
        <button class="theme-toggle-btn" id="themeToggleBtn" aria-label="Toggle dark mode" title="Toggle dark mode">🌙</button>
        <button class="hamburger" id="hamburgerBtn" aria-label="Toggle Menu">☰</button>
    </div>
</nav>
<header style="max-width:940px;margin:0 auto 28px auto;">
    <p style="font-size:13px;color:var(--text-muted);margin:0 0 8px 0;"><a href="/" style="color:var(--accent-color);text-decoration:none;">Home</a> › <a href="/vegan/ingredients/" style="color:var(--accent-color);text-decoration:none;">Ingredients</a> › {html_esc(item['name'])}</p>
    <h1 style="color:var(--accent-color);margin-bottom:8px;">Vegan {html_esc(item['name'])} Recipes</h1>
    <p class="sub-intro" style="max-width:720px;margin:0 auto 18px auto;">{html_esc(item['desc'])} Showing the latest {len(top_items)} of {len(matched):,} matching recipes.</p>
    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;">
        <a href="{q_href}" class="btn active-filter" style="display:inline-flex;text-decoration:none;padding:10px 22px;">Search &amp; Filter All {len(matched):,} {html_esc(item['name'])} Recipes →</a>
        <a href="{fridge_href}" class="btn" style="display:inline-flex;text-decoration:none;padding:10px 18px;">🥕 Open in Fridge Mode</a>
    </div>
{pairing_html}
</header>
<main class="gallery">
{chr(10).join(cards_html)}
</main>
{faq_section_html}
<section style="max-width:1100px;margin:40px auto 0 auto;text-align:center;">
    <h2 style="font-size:1.1em;color:var(--text-muted);margin-bottom:14px;">Browse All {len(SEO_INGREDIENTS)} Vegan Ingredient Hubs</h2>
    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;">{ing_links}</div>
</section>
<footer>
    <p>SearchVeg indexes 100% plant-based recipes across <a href="/vegan/ingredients/" style="color:var(--accent-color);">Ingredients</a> · <a href="/vegan/in-season/" style="color:var(--accent-color);">In Season Now</a> · <a href="/creators/" style="color:var(--accent-color);">100+ Creators</a> · <a href="/blog/" style="color:var(--accent-color);">Blog</a> · <a href="/privacy/" style="color:var(--accent-color);">Privacy</a></p>
</footer>
<script>
const hb=document.getElementById('hamburgerBtn'),nl=document.getElementById('navLinks');
if(hb&&nl)hb.addEventListener('click',()=>{{nl.classList.toggle('active');hb.innerText=hb.innerText==='☰'?'✕':'☰';}});
const tb=document.getElementById('themeToggleBtn'),li=document.getElementById('navLogoImg');
function syncThemeBtn(){{if(tb)tb.textContent=document.body.classList.contains('dark-mode')?'☀️':'🌙';}}
syncThemeBtn();
if(tb)tb.addEventListener('click',()=>{{document.body.classList.toggle('dark-mode');const dk=document.body.classList.contains('dark-mode');if(dk)localStorage.setItem('theme','dark');else localStorage.removeItem('theme');if(li)li.src=dk?'/default_darkmode.png?v=2.1':'/default.png?v=2.1';syncThemeBtn();}});
</script>
<script src="/capacitor-bridge.js?v=1.0"></script>
<script src="/mobile-nav.js?v=1.2" defer></script>
</body>
</html>"""
        out_dir = os.path.join("vegan", "ingredients", item["slug"])
        os.makedirs(out_dir, exist_ok=True)
        with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as f:
            f.write(page_html)

    # Generate /vegan/ingredients/index.html directory hub
    directory_entries.sort(key=lambda x: (-x["count"], x["name"]))
    dir_cards = []
    for ent in directory_entries:
        safe_name = html_esc(ent["name"])
        dir_cards.append(f"""        <article class="card creator-card" data-name="{html_esc((ent['name'] + ' ' + ent['desc']).lower())}">
            <a href="/vegan/ingredients/{ent['slug']}/" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;height:100%;">
                {_card_img_tag(ent['hero'], f'Vegan {safe_name} Recipes')}
                <div class="info">
                    <h2 class="title">Vegan {safe_name} Recipes</h2>
                    <p style="margin:6px 0 10px 0;font-size:0.84em;line-height:1.45;color:var(--text-muted);">{html_esc(ent['desc'])}</p>
                    <div class="blogger" style="margin-top:auto;">{ent['count']:,} recipes indexed →</div>
                </div>
            </a>
        </article>""")

    dir_canonical = "https://searchveg.com/vegan/ingredients/"
    dir_schema = json.dumps({
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Home", "item": "https://searchveg.com/"},
                    {"@type": "ListItem", "position": 2, "name": "Vegan Ingredients Directory", "item": dir_canonical},
                ],
            },
            {
                "@type": "CollectionPage",
                "name": "Browse Vegan Recipes by Ingredient",
                "description": f"Explore {len(directory_entries)} curated vegan ingredient hubs—from tofu, chickpeas, and lentils to jackfruit, squash, and miso.",
                "url": dir_canonical,
            },
        ],
    })
    dir_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Browse Vegan Recipes by Ingredient ({len(directory_entries)} Staples) | SearchVeg</title>
    <meta name="description" content="Explore {len(directory_entries)} high-intent vegan ingredient hubs—from tofu, chickpeas, and lentils to jackfruit, miso, and seasonal produce.">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <link rel="canonical" href="{dir_canonical}">
    <meta property="og:title" content="Browse Vegan Recipes by Ingredient | SearchVeg">
    <meta property="og:description" content="Explore {len(directory_entries)} plant-based ingredient recipe hubs indexed daily from 100+ creators.">
    <meta property="og:image" content="https://searchveg.com/default.png">
    <meta property="og:url" content="{dir_canonical}">
    <meta property="og:type" content="website">
    <link rel="icon" href="/logo.png" type="image/png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css?v=3.2">
    <script type="application/ld+json">{dir_schema}</script>
</head>
<body>
<script>if(localStorage.getItem('theme')==='dark')document.body.classList.add('dark-mode');</script>
<nav class="main-nav">
    <a href="/" class="nav-brand-link logo-link" title="Home">
        <img src="/default.png?v=2.1" alt="SearchVeg Logo" class="nav-logo" id="navLogoImg">
        <script>if(localStorage.getItem('theme')==='dark')document.getElementById('navLogoImg').src='/default_darkmode.png?v=2.1';</script>
    </a>
    <div class="nav-links" id="navLinks">
        <a href="/">Find a Recipe</a>
        <a href="/watch/">Watch</a>
        <a href="/match/">Match</a>
        <a href="/meal-plan/">Meal Plan</a>
        <a href="/creators/">Creators</a>
        <a href="/blog/">Blog</a>
        <a href="/about/">About</a>
    </div>
    <div class="nav-actions">
        <button class="theme-toggle-btn" id="themeToggleBtn" aria-label="Toggle dark mode" title="Toggle dark mode">🌙</button>
        <button class="hamburger" id="hamburgerBtn" aria-label="Toggle Menu">☰</button>
    </div>
</nav>
<header style="max-width:860px;margin:0 auto 24px auto;">
    <h1 style="color:var(--accent-color);margin-bottom:8px;">Browse Vegan Recipes by Ingredient</h1>
    <p class="sub-intro">Pick any of {len(directory_entries)} top plant-based staples to explore curated recipes and pantry pairings—or see <a href="/vegan/in-season/" style="color:var(--accent-color);font-weight:600;">what's in season right now</a>.</p>
    <div class="search-row" style="margin-top:16px;">
        <div class="search-wrapper">
            <input type="text" id="ingFilter" placeholder="Filter {len(directory_entries)} ingredients (e.g. tofu, jackfruit, miso, squash)..." style="padding:12px 20px;width:100%;box-sizing:border-box;border-radius:25px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--input-text);font-family:'Poppins',sans-serif;font-size:15px;font-weight:600;outline:none;">
        </div>
    </div>
</header>
<main class="gallery">
{chr(10).join(dir_cards)}
</main>
<footer>
    <p>SearchVeg indexes 100% plant-based recipes across <a href="/vegan/in-season/" style="color:var(--accent-color);">In Season Now</a> · <a href="/digest/" style="color:var(--accent-color);">Weekly Digest</a> · <a href="/creators/" style="color:var(--accent-color);">100+ Creators</a> · <a href="/privacy/" style="color:var(--accent-color);">Privacy</a></p>
</footer>
<script>
const hb=document.getElementById('hamburgerBtn'),nl=document.getElementById('navLinks');
if(hb&&nl)hb.addEventListener('click',()=>{{nl.classList.toggle('active');hb.innerText=hb.innerText==='☰'?'✕':'☰';}});
const tb=document.getElementById('themeToggleBtn'),li=document.getElementById('navLogoImg');
function syncThemeBtn(){{if(tb)tb.textContent=document.body.classList.contains('dark-mode')?'☀️':'🌙';}}
syncThemeBtn();
if(tb)tb.addEventListener('click',()=>{{document.body.classList.toggle('dark-mode');const dk=document.body.classList.contains('dark-mode');if(dk)localStorage.setItem('theme','dark');else localStorage.removeItem('theme');if(li)li.src=dk?'/default_darkmode.png?v=2.1':'/default.png?v=2.1';syncThemeBtn();}});
const inf=document.getElementById('ingFilter');
if(inf)inf.addEventListener('input',()=>{{
    const q=inf.value.trim().toLowerCase();
    document.querySelectorAll('.creator-card').forEach(c=>{{c.style.display=!q||c.dataset.name.includes(q)?'':'none';}});
}});
</script>
<script src="/capacitor-bridge.js?v=1.0"></script>
<script src="/mobile-nav.js?v=1.2" defer></script>
</body>
</html>"""
    os.makedirs(os.path.join("vegan", "ingredients"), exist_ok=True)
    with open(os.path.join("vegan", "ingredients", "index.html"), "w", encoding="utf-8") as f:
        f.write(dir_html)
    print(f"✅ Generated /vegan/ingredients/ directory + {len(directory_entries)} crawlable ingredient hubs")


def generate_seasonal_page(recipes, month=None):
    """Generates the auto-updating monthly /vegan/in-season/index.html produce hub."""
    from urllib.parse import quote
    blog_display = TAXONOMY["BLOG_DISPLAY_MAP"]
    calendar = TAXONOMY.get("SEASONAL_CALENDAR") or {}
    season_info, matched = filter_seasonal_recipes(recipes, TAXONOMY, month=month)
    m_num = season_info["month_num"]
    month_name = season_info["month"]
    season_name = season_info["season"]
    emoji = season_info.get("emoji", "🌿")
    tagline = season_info.get("tagline", "Fresh peak-season vegan produce")
    produce_items = season_info.get("items") or []
    top_items = matched[:24]
    og_img = pick_best_hero_image(top_items)
    canonical = "https://searchveg.com/vegan/in-season/"

    ing_slug_by_term = {}
    for item in SEO_INGREDIENTS:
        ing_slug_by_term[item["term"].lower()] = item["slug"]
        for al in (item.get("aliases") or []):
            ing_slug_by_term[al.lower()] = item["slug"]

    produce_chips_html = []
    for p in produce_items:
        slug = ing_slug_by_term.get(p.lower())
        interactive_url = f"/?season={m_num}&produce={quote(p)}"
        label = p.title()
        if slug:
            produce_chips_html.append(
                f'<a href="{interactive_url}" class="btn" style="font-size:13px;padding:7px 14px;text-decoration:none;">{emoji} {html_esc(label)}</a>'
            )
        else:
            produce_chips_html.append(
                f'<a href="{interactive_url}" class="btn" style="font-size:13px;padding:7px 14px;text-decoration:none;">{emoji} {html_esc(label)}</a>'
            )

    month_cards_html = []
    for k in range(1, 13):
        info = calendar.get(str(k))
        if not info:
            continue
        is_cur = (k == m_num)
        border_style = "border:2px solid var(--accent-color);" if is_cur else "border:1px solid var(--input-border);"
        badge = ' <span style="font-size:11px;background:var(--accent-color);color:#fff;padding:2px 7px;border-radius:999px;vertical-align:middle;">Now</span>' if is_cur else ""
        items_preview = ", ".join(it.title() for it in info.get("items", [])[:5])
        month_cards_html.append(
            f'<a href="/?season={k}" style="display:block;text-decoration:none;color:inherit;background:var(--card-bg);{border_style}border-radius:14px;padding:14px 16px;text-align:left;">'
            f'<div style="font-weight:700;font-size:0.95em;color:var(--text-color);margin-bottom:4px;">{info.get("emoji","🌿")} {html_esc(info["month"])}{badge}</div>'
            f'<div style="font-size:0.8em;color:var(--text-muted);line-height:1.45;">{html_esc(items_preview)}</div>'
            f'</a>'
        )

    pretty_produce = ", ".join(it.title() for it in produce_items[:6])
    faqs = [
        (
            f"What fruits and vegetables are in season in {month_name}?",
            f"Peak {month_name} plant-based produce includes {pretty_produce}. Cooking with in-season produce delivers better flavor, lower grocery costs, and fresher nutrition."
        ),
        (
            "Does this seasonal vegan recipe page update automatically?",
            "Yes! SearchVeg automatically rotates this hub and the homepage 'In Season' produce filter on the 1st of every month to highlight peak produce."
        ),
        (
            "What if I live in the Southern Hemisphere or want to plan ahead?",
            "You can click any month in the 12-Month Seasonal Calendar below—or open the 'In Season' panel on the homepage to switch months in one click."
        ),
    ]

    graph = [
        {
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Home", "item": "https://searchveg.com/"},
                {"@type": "ListItem", "position": 2, "name": f"In Season Now ({month_name})", "item": canonical},
            ],
        },
        {
            "@type": "CollectionPage",
            "name": f"What's In Season: {month_name} Vegan Recipes",
            "description": f"{tagline}. Browse {len(matched):,} peak {month_name} seasonal vegan recipes across 100+ creators.",
            "url": canonical,
        },
        {
            "@type": "ItemList",
            "name": f"{month_name} Seasonal Vegan Recipes",
            "numberOfItems": len(matched),
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": i + 1,
                    "url": r["link"],
                    "name": r["title"],
                    "image": r.get("image", ""),
                }
                for i, r in enumerate(top_items[:16])
            ],
        },
        {
            "@type": "FAQPage",
            "mainEntity": [
                {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                for q, a in faqs
            ],
        },
    ]
    schema_json = json.dumps({"@context": "https://schema.org", "@graph": graph})

    cards_html = []
    for r in top_items:
        disp_blog = blog_display.get(r["blog_name"], r["blog_name"])
        creator_href = f'/creators/{slugify_creator(disp_blog)}/'
        safe_title = html_esc(r["title"])
        safe_blog = html_esc(disp_blog)
        cards_html.append(f"""        <article class="card">
            <a href="{html_esc(r['link'])}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;height:100%;">
                {_card_img_tag(r.get('image', ''), safe_title)}
                <div class="info">
                    <h2 class="title" title="{safe_title}">{safe_title}</h2>
                    <div class="blogger">by <span onclick="event.preventDefault();window.location.href='{creator_href}'">{safe_blog}</span></div>
                </div>
            </a>
        </article>""")

    faq_items = "\n".join(
        f"""        <details class="seo-faq-item"><summary>{html_esc(q)}</summary><p>{html_esc(a)}</p></details>"""
        for q, a in faqs
    )

    page_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>What's In Season: {html_esc(month_name)} Vegan Recipes ({len(matched):,}) | SearchVeg</title>
    <meta name="description" content="{html_esc(tagline)}. Explore {len(matched):,} peak {html_esc(month_name)} seasonal vegan recipes featuring {html_esc(pretty_produce)}.">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <link rel="canonical" href="{canonical}">
    <meta property="og:title" content="{emoji} {html_esc(month_name)} Seasonal Vegan Recipes | SearchVeg">
    <meta property="og:description" content="{html_esc(tagline)} — {len(matched):,} peak-season plant-based dishes.">
    <meta property="og:image" content="{html_esc(og_img)}">
    <meta property="og:url" content="{canonical}">
    <meta property="og:type" content="website">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="{emoji} {html_esc(month_name)} Seasonal Vegan Recipes | SearchVeg">
    <meta name="twitter:description" content="{html_esc(tagline)}">
    <meta name="twitter:image" content="{html_esc(og_img)}">
    <link rel="icon" href="/logo.png" type="image/png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css?v=3.2">
    <script type="application/ld+json">{schema_json}</script>
</head>
<body>
<script>if(localStorage.getItem('theme')==='dark')document.body.classList.add('dark-mode');</script>
<nav class="main-nav">
    <a href="/" class="nav-brand-link logo-link" title="Home">
        <img src="/default.png?v=2.1" alt="SearchVeg Logo" class="nav-logo" id="navLogoImg">
        <script>if(localStorage.getItem('theme')==='dark')document.getElementById('navLogoImg').src='/default_darkmode.png?v=2.1';</script>
    </a>
    <div class="nav-links" id="navLinks">
        <a href="/">Find a Recipe</a>
        <a href="/watch/">Watch</a>
        <a href="/match/">Match</a>
        <a href="/meal-plan/">Meal Plan</a>
        <a href="/creators/">Creators</a>
        <a href="/blog/">Blog</a>
        <a href="/about/">About</a>
    </div>
    <div class="nav-actions">
        <button class="theme-toggle-btn" id="themeToggleBtn" aria-label="Toggle dark mode" title="Toggle dark mode">🌙</button>
        <button class="hamburger" id="hamburgerBtn" aria-label="Toggle Menu">☰</button>
    </div>
</nav>
<header style="max-width:940px;margin:0 auto 28px auto;">
    <p style="font-size:13px;font-weight:700;color:var(--accent-color);text-transform:uppercase;letter-spacing:0.04em;margin:0 0 6px 0;">{emoji} {html_esc(season_name)} Produce Spotlight · Auto-Updated Monthly</p>
    <h1 style="color:var(--accent-color);margin:0 0 8px 0;">What's In Season in {html_esc(month_name)}</h1>
    <p class="sub-intro" style="max-width:720px;margin:0 auto 18px auto;">{html_esc(tagline)}. Showing {len(top_items)} of {len(matched):,} peak-season vegan recipes.</p>
    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-bottom:16px;">
        {"".join(produce_chips_html)}
    </div>
    <a href="/?season={m_num}" class="btn active-filter" style="display:inline-flex;text-decoration:none;padding:10px 24px;">Filter All {len(matched):,} {html_esc(month_name)} Seasonal Recipes →</a>
</header>
<main class="gallery">
{chr(10).join(cards_html)}
</main>
<section style="max-width:1100px;margin:44px auto 0 auto;text-align:center;">
    <h2 style="font-size:1.2em;color:var(--text-color);margin-bottom:6px;">12-Month Seasonal Vegan Produce Guide</h2>
    <p style="font-size:0.88em;color:var(--text-muted);margin:0 0 18px 0;">Planning ahead or cooking in the Southern Hemisphere? Jump straight to any month's peak produce.</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;">
        {"".join(month_cards_html)}
    </div>
</section>
<section class="seo-faq-section" style="max-width:860px;margin:42px auto 0 auto;text-align:left;">
    <h2 style="font-size:1.25em;color:var(--text-color);margin-bottom:14px;">Frequently Asked Questions</h2>
{faq_items}
</section>
<footer>
    <p>SearchVeg indexes 100% plant-based recipes across <a href="/vegan/ingredients/" style="color:var(--accent-color);">All Ingredients</a> · <a href="/digest/" style="color:var(--accent-color);">Weekly Digest</a> · <a href="/creators/" style="color:var(--accent-color);">100+ Creators</a> · <a href="/privacy/" style="color:var(--accent-color);">Privacy</a></p>
</footer>
<script>
const hb=document.getElementById('hamburgerBtn'),nl=document.getElementById('navLinks');
if(hb&&nl)hb.addEventListener('click',()=>{{nl.classList.toggle('active');hb.innerText=hb.innerText==='☰'?'✕':'☰';}});
const tb=document.getElementById('themeToggleBtn'),li=document.getElementById('navLogoImg');
function syncThemeBtn(){{if(tb)tb.textContent=document.body.classList.contains('dark-mode')?'☀️':'🌙';}}
syncThemeBtn();
if(tb)tb.addEventListener('click',()=>{{document.body.classList.toggle('dark-mode');const dk=document.body.classList.contains('dark-mode');if(dk)localStorage.setItem('theme','dark');else localStorage.removeItem('theme');if(li)li.src=dk?'/default_darkmode.png?v=2.1':'/default.png?v=2.1';syncThemeBtn();}});
</script>
<script src="/capacitor-bridge.js?v=1.0"></script>
<script src="/mobile-nav.js?v=1.2" defer></script>
</body>
</html>"""
    out_dir = os.path.join("vegan", "in-season")
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as f:
        f.write(page_html)
    print(f"✅ Generated /vegan/in-season/index.html ({month_name}: {len(matched):,} seasonal recipes)")

def generate_sitemap(recipes):
    now = datetime.now().strftime("%Y-%m-%d")
    creator_profiles = _collect_creator_profiles(recipes)
    blog_paths = []
    if os.path.isdir("_posts"):
        for fname in sorted(os.listdir("_posts")):
            m = re.match(r"^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$", fname)
            if m:
                blog_paths.append((f"{m.group(1)}/{m.group(2)}/{m.group(3)}/{m.group(4)}.html", "0.7"))

    seo_paths = (
        [
            ("", "1.0"),
            ("watch/", "0.95"),
            ("watch/meals/", "0.85"),
            ("watch/desserts/", "0.85"),
            ("watch/high-protein/", "0.85"),
            ("watch/quick/", "0.85"),
            ("watch/tofu/", "0.85"),
            ("watch/pasta/", "0.85"),
            ("watch/asian/", "0.85"),
            ("watch/mexican/", "0.85"),
            ("watch/soup/", "0.85"),
            ("watch/salad/", "0.85"),
            ("watch/chocolate/", "0.85"),
            ("watch/potato/", "0.85"),
            ("watch/chickpea/", "0.85"),
            ("watch/curry/", "0.85"),
            ("vegan/in-season/", "0.9"),
            ("vegan/ingredients/", "0.9"),
            ("digest/", "0.9"),
            ("creators/", "0.9"),
            ("blog/", "0.75"),
            ("about/", "0.6"),
        ]
        + blog_paths
        + [(f"vegan/{c['slug']}/", "0.85") for c in SEO_CATEGORIES]
        + [(f"vegan/ingredients/{i['slug']}/", "0.85") for i in SEO_INGREDIENTS]
        + [(f"creators/{c['slug']}/", "0.8") for c in creator_profiles]
    )

    url_nodes = ""
    for path, priority in seo_paths:
        url_nodes += f"""   <url>
      <loc>https://searchveg.com/{path}</loc>
      <lastmod>{now}</lastmod>
      <changefreq>daily</changefreq>
      <priority>{priority}</priority>
   </url>\n"""

    sitemap_content = f"""<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
{url_nodes}</urlset>"""

    with open('sitemap.xml', 'w', encoding='utf-8') as f:
        f.write(sitemap_content)
    print(f"✅ Generated sitemap.xml with {len(seo_paths)} category, ingredient, seasonal, digest & creator URLs")

def _normalize_creator_key(val):
    return re.sub(r'[^a-z0-9]+', '', (val or '').lower())

def _match_creator_profile(query, profiles):
    q = (query or "").strip()
    if not q or not profiles:
        return None
    q_lower = q.lower()
    q_norm = _normalize_creator_key(q)
    for p in profiles:
        if q_lower in (
            (p.get("slug") or "").lower(),
            (p.get("display") or "").lower(),
            (p.get("raw") or "").lower(),
            (p.get("domain") or "").lower(),
        ):
            return p
    if q_norm:
        for p in profiles:
            if q_norm in (
                _normalize_creator_key(p.get("slug")),
                _normalize_creator_key(p.get("display")),
                _normalize_creator_key(p.get("raw")),
                _normalize_creator_key(p.get("domain")),
            ):
                return p
    return None

def _parse_iso_week_spec(spec, fallback_year):
    if not spec:
        return None
    s = str(spec).strip().upper()
    m = re.match(r'^(\d{4})[- ]?W?(\d{1,2})$', s)
    if m:
        yr, wk = int(m.group(1)), int(m.group(2))
        return (yr, wk) if 1 <= wk <= 53 else None
    m2 = re.match(r'^W(\d{1,2})$', s)
    if m2:
        wk = int(m2.group(1))
        return (fallback_year, wk) if 1 <= wk <= 53 else None
    return None

def _parse_ymd_date(val):
    if not val:
        return None
    try:
        return datetime.strptime(str(val).strip()[:10], "%Y-%m-%d").date()
    except Exception:
        return None

def _normalize_recipe_url(url):
    u = canonicalize_url(url or "")
    u = re.sub(r'^https?://(www\.)?', '', u.strip().lower())
    return u.rstrip('/')

def _resolve_spotlight_creator(profiles, now_dt=None, schedule_path="spotlight_schedule.json"):
    """Resolves this week's Creator of the Week from spotlight_schedule.json, or falls back to deterministic rotation."""
    if now_dt is None:
        now_dt = datetime.now(timezone.utc)
    today = now_dt.date()
    iso_cal = today.isocalendar()
    iso_year, iso_week_num = iso_cal[0], iso_cal[1]

    schedule_entries = []
    if schedule_path and os.path.exists(schedule_path):
        try:
            with open(schedule_path, "r", encoding="utf-8") as f:
                raw_sched = json.load(f)
            if isinstance(raw_sched, dict) and isinstance(raw_sched.get("schedule"), list):
                schedule_entries = raw_sched["schedule"]
            elif isinstance(raw_sched, list):
                schedule_entries = raw_sched
        except Exception as e:
            print(f"⚠️ Could not parse {schedule_path}, falling back to auto Creator of the Week: {e}")

    nearby_scheduled_slugs = set()
    for entry in schedule_entries:
        if not isinstance(entry, dict):
            continue
        creator_query = entry.get("creator") or entry.get("slug") or ""
        matched_profile = _match_creator_profile(creator_query, profiles)

        start_d = _parse_ymd_date(entry.get("start_date"))
        end_d = _parse_ymd_date(entry.get("end_date"))
        week_spec = _parse_iso_week_spec(entry.get("week"), iso_year)

        # Determine anchor date for nearby-duplicate avoidance
        anchor_d = start_d
        if not anchor_d and week_spec:
            try:
                anchor_d = datetime.fromisocalendar(week_spec[0], week_spec[1], 1).date()
            except Exception:
                anchor_d = None
        if matched_profile and anchor_d:
            delta_days = (anchor_d - today).days
            if -56 <= delta_days <= 28:
                nearby_scheduled_slugs.add(matched_profile["slug"])

        is_match = False
        if start_d and end_d:
            is_match = start_d <= today <= end_d
        elif week_spec:
            is_match = (week_spec == (iso_year, iso_week_num))
        elif start_d:
            s_iso = start_d.isocalendar()
            is_match = ((s_iso[0], s_iso[1]) == (iso_year, iso_week_num))

        if is_match:
            if not matched_profile:
                print(f"⚠️ Scheduled spotlight creator '{creator_query}' not found in indexed creators; checking fallbacks.")
                continue
            featured_recipe = None
            feat_url = (entry.get("featured_recipe") or "").strip()
            if feat_url:
                target_norm = _normalize_recipe_url(feat_url)
                found_r = None
                for r in matched_profile.get("recipes", []):
                    if _normalize_recipe_url(r.get("link")) == target_norm:
                        found_r = r
                        break
                if found_r:
                    featured_recipe = {
                        "title": (entry.get("featured_title") or found_r.get("title") or "").strip(),
                        "link": found_r.get("link") or feat_url,
                        "image": (entry.get("featured_image") or found_r.get("image") or "").strip(),
                    }
                elif feat_url.startswith(("http://", "https://")):
                    featured_recipe = {
                        "title": (entry.get("featured_title") or "Featured Recipe").strip(),
                        "link": feat_url,
                        "image": (entry.get("featured_image") or "").strip(),
                    }
            custom_note = (entry.get("note") or "").strip()
            return matched_profile, featured_recipe, custom_note, True

    # Automatic deterministic weekly rotation when no creator is scheduled for this week
    eligible = [c for c in profiles if c["count"] >= 40 and not is_suspicious_image_url(c.get("sample_img"))]
    if not eligible:
        eligible = profiles
    if not eligible:
        return None, None, "", False

    week_seed = iso_year * 53 + iso_week_num
    base_idx = week_seed % len(eligible)
    for offset in range(len(eligible)):
        cand = eligible[(base_idx + offset) % len(eligible)]
        if cand["slug"] not in nearby_scheduled_slugs:
            return cand, None, "", False
    return eligible[base_idx], None, "", False


def generate_weekly_digest_page(recipes, now_dt=None, schedule_path="spotlight_schedule.json"):
    """Generates /digest/index.html (Top 10 Trending + Creator of the Week + Fresh Picks) and /spotlight.json."""
    from urllib.parse import quote
    if now_dt is None:
        now_dt = datetime.now(timezone.utc)
    os.makedirs("digest", exist_ok=True)
    blog_display = TAXONOMY["BLOG_DISPLAY_MAP"]
    summaries = {}
    if os.path.exists("creator_summaries.json"):
        try:
            with open("creator_summaries.json", "r", encoding="utf-8") as f:
                summaries = json.load(f)
        except Exception:
            summaries = {}

    trending = [r for r in recipes if r.get("is_trending")]
    trending.sort(key=lambda r: (r.get("trending_score", 0), r.get("date", "")), reverse=True)
    if len(trending) < 10:
        seen_links = {r["link"] for r in trending}
        for r in recipes:
            if r["link"] not in seen_links:
                trending.append(r)
                seen_links.add(r["link"])
                if len(trending) >= 10:
                    break
    top_10 = trending[:10]

    # Resolve scheduled Creator of the Week (or automatic deterministic fallback)
    profiles = _collect_creator_profiles(recipes)
    iso_week = now_dt.date().isocalendar()
    featured_creator, featured_recipe, custom_note, is_scheduled = _resolve_spotlight_creator(
        profiles, now_dt=now_dt, schedule_path=schedule_path
    )
    creator_summary = ""
    creator_image = ""
    if featured_creator:
        creator_summary = custom_note or summaries.get(featured_creator["display"]) or _fallback_creator_summary(
            featured_creator["titles"], featured_creator["tags"]
        )
        creator_image = featured_creator["sample_img"]
        if featured_recipe and featured_recipe.get("image") and not is_suspicious_image_url(featured_recipe["image"]):
            creator_image = featured_recipe["image"]

    # Write lightweight spotlight.json for homepage Spotlight & Weekly Digest strip
    creator_payload = None
    if featured_creator:
        creator_payload = {
            "name": featured_creator["display"],
            "slug": featured_creator["slug"],
            "count": featured_creator["count"],
            "domain": featured_creator["domain"],
            "image": creator_image,
            "summary": creator_summary,
            "scheduled": is_scheduled,
        }
        if featured_recipe:
            creator_payload["featured_recipe"] = {
                "title": featured_recipe["title"],
                "link": featured_recipe["link"],
                "image": featured_recipe["image"],
            }

    spotlight_payload = {
        "updated": now_dt.strftime("%Y-%m-%d"),
        "week_label": f"Week {iso_week[1]}, {iso_week[0]}",
        "total_recipes": len(recipes),
        "creator": creator_payload,
        "top_trending": [
            {
                "title": r["title"],
                "blog_name": blog_display.get(r["blog_name"], r["blog_name"]),
                "link": r["link"],
                "image": r["image"],
            } for r in top_10[:5]
        ],
    }
    with open("spotlight.json", "w", encoding="utf-8") as f:
        json.dump(spotlight_payload, f, separators=(",", ":"))

    cards_html = []
    for idx, r in enumerate(top_10, start=1):
        display_blog = blog_display.get(r["blog_name"], r["blog_name"])
        safe_title = html_esc(r["title"])
        safe_blog = html_esc(display_blog)
        creator_href = f'/?creator={quote(r["blog_name"])}'
        cards_html.append(f"""        <article class="card">
            <a href="{html_esc(r['link'])}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;height:100%;">
                <img src="{html_esc(r['image'])}" alt="{safe_title}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/logo.png';this.style.objectFit='contain';this.style.padding='20px';">
                <div class="info">
                    <div class="meta-row"><span class="trending-badge">#{idx} Trending</span></div>
                    <h2 class="title" title="{safe_title}">{safe_title}</h2>
                    <div class="blogger">by <span onclick="event.preventDefault();window.location.href='{creator_href}'">{safe_blog}</span></div>
                </div>
            </a>
        </article>""")

    spotlight_block = ""
    if featured_creator:
        feat_recipe_btn = ""
        if featured_recipe and featured_recipe.get("link"):
            feat_label = featured_recipe.get("title") or "Featured Recipe"
            feat_recipe_btn = f'\n            <a href="{html_esc(featured_recipe["link"])}" target="_blank" rel="noopener" class="btn active-filter" style="text-decoration:none;">Featured Recipe: {html_esc(feat_label)} ↗</a>'
        profile_btn_cls = "btn" if feat_recipe_btn else "btn active-filter"
        spotlight_block = f"""<section class="digest-spotlight-card" style="max-width:960px;margin:0 auto 36px auto;background:var(--card-bg);border:1px solid var(--input-border);border-radius:16px;padding:24px;box-shadow:0 4px 12px var(--shadow-color);display:flex;flex-wrap:wrap;gap:22px;align-items:center;">
    <img src="{html_esc(creator_image)}" alt="{html_esc(featured_recipe['title'] if featured_recipe and featured_recipe.get('title') else featured_creator['display'])}" style="width:200px;height:150px;object-fit:cover;border-radius:12px;flex-shrink:0;" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/logo.png';this.style.objectFit='contain';">
    <div style="flex:1 1 280px;text-align:left;">
        <div style="font-size:0.78em;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:var(--accent-color);margin-bottom:6px;">🌟 Creator of the Week</div>
        <h2 style="margin:0 0 8px 0;color:var(--text-color);">{html_esc(featured_creator['display'])}</h2>
        <p style="margin:0 0 14px 0;color:var(--text-muted);line-height:1.55;">{html_esc(creator_summary)} ({featured_creator['count']:,} indexed recipes on {html_esc(featured_creator['domain'])})</p>
        <div style="display:flex;flex-wrap:wrap;gap:10px;">{feat_recipe_btn}
            <a href="/creators/{featured_creator['slug']}/" class="{profile_btn_cls}" style="text-decoration:none;">Explore Creator Profile →</a>
            <a href="/?creator={quote(featured_creator['raw'])}" class="btn" style="text-decoration:none;">Filter All {featured_creator['count']:,} Recipes</a>
        </div>
    </div>
</section>"""

    og_img = pick_best_hero_image(top_10)
    canonical = "https://searchveg.com/digest/"
    digest_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Weekly Top 10 Vegan Recipes Digest | SearchVeg</title>
    <meta name="description" content="This week's Top 10 trending plant-based recipes plus our featured vegan creator spotlight—refreshed daily on SearchVeg.">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <link rel="canonical" href="{canonical}">
    <meta property="og:title" content="Weekly Top 10 Vegan Recipes Digest | SearchVeg">
    <meta property="og:description" content="This week's Top 10 trending vegan recipes and Creator of the Week spotlight.">
    <meta property="og:image" content="{html_esc(og_img)}">
    <meta property="og:url" content="{canonical}">
    <meta property="og:type" content="website">
    <link rel="icon" href="/logo.png" type="image/png">
    <link rel="alternate" type="application/rss+xml" title="SearchVeg Latest Vegan Recipes" href="/feed.xml">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css?v=3.2">
</head>
<body>
<script>if(localStorage.getItem('theme')==='dark')document.body.classList.add('dark-mode');</script>
<nav class="main-nav">
    <a href="/" class="nav-brand-link logo-link" title="Home">
        <img src="/default.png?v=2.1" alt="SearchVeg Logo" class="nav-logo" id="navLogoImg">
        <script>if(localStorage.getItem('theme')==='dark')document.getElementById('navLogoImg').src='/default_darkmode.png?v=2.1';</script>
    </a>
    <div class="nav-links" id="navLinks">
        <a href="/">Find a Recipe</a>
        <a href="/watch/">Watch</a>
        <a href="/match/">Match</a>
        <a href="/meal-plan/">Meal Plan</a>
        <a href="/creators/">Creators</a>
        <a href="/blog/">Blog</a>
        <a href="/about/">About</a>
    </div>
    <div class="nav-actions">
        <button class="theme-toggle-btn" id="themeToggleBtn" aria-label="Toggle dark mode" title="Toggle dark mode">🌙</button>
        <button class="hamburger" id="hamburgerBtn" aria-label="Toggle Menu">☰</button>
    </div>
</nav>
<header style="max-width:900px;margin:0 auto 28px auto;">
    <h1 style="color:var(--accent-color);margin-bottom:8px;">🔥 Weekly Top 10 Vegan Digest</h1>
    <p class="sub-intro" style="max-width:700px;margin:0 auto 18px auto;">Updated {spotlight_payload['updated']} · The most clicked, saved, and shared plant-based recipes across {len(recipes):,} indexed dishes.</p>
    <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;">
        <a href="/?type=trending" class="btn active-filter" style="text-decoration:none;">Browse All Trending →</a>
        <a href="/feed.xml" class="btn" style="text-decoration:none;">📡 Subscribe via RSS</a>
        <button type="button" class="btn" id="copyDigestBtn">🔗 Share This Week's Digest</button>
    </div>
</header>
{spotlight_block}
<main class="gallery">
{chr(10).join(cards_html)}
</main>
<footer>
    <p>Bookmark this page or subscribe to our <a href="/feed.xml" style="color:var(--accent-color);">RSS Feed</a> for fresh daily plant-based inspiration. <a href="/" style="color:var(--accent-color);">Back to SearchVeg</a></p>
</footer>
<script>
const hb=document.getElementById('hamburgerBtn'),nl=document.getElementById('navLinks');
if(hb&&nl)hb.addEventListener('click',()=>{{nl.classList.toggle('active');hb.innerText=hb.innerText==='☰'?'✕':'☰';}});
const tb=document.getElementById('themeToggleBtn'),li=document.getElementById('navLogoImg');
function syncThemeBtn(){{if(tb)tb.textContent=document.body.classList.contains('dark-mode')?'☀️':'🌙';}}
syncThemeBtn();
if(tb)tb.addEventListener('click',()=>{{document.body.classList.toggle('dark-mode');const dk=document.body.classList.contains('dark-mode');if(dk)localStorage.setItem('theme','dark');else localStorage.removeItem('theme');if(li)li.src=dk?'/default_darkmode.png?v=2.1':'/default.png?v=2.1';syncThemeBtn();}});
const cdb=document.getElementById('copyDigestBtn');
if(cdb)cdb.addEventListener('click',()=>{{
    const url=window.location.href;
    if(navigator.share){{navigator.share({{title:'Weekly Top 10 Vegan Recipes | SearchVeg',url}}).catch(()=>{{}});}}
    else if(navigator.clipboard){{navigator.clipboard.writeText(url).then(()=>{{cdb.textContent='✓ Link Copied!';setTimeout(()=>cdb.textContent="🔗 Share This Week's Digest",2000);}});}}
}});
</script>
<script src="/capacitor-bridge.js?v=1.0"></script>
<script src="/mobile-nav.js?v=1.2" defer></script>
</body>
</html>"""
    with open(os.path.join("digest", "index.html"), "w", encoding="utf-8") as f:
        f.write(digest_html)
    mode_label = "scheduled" if is_scheduled else "auto"
    print(f"✅ Generated /digest/index.html + spotlight.json (Creator of the Week: {featured_creator['display'] if featured_creator else 'N/A'} [{mode_label}])")

def generate_llms_txt(recipes):
    """Generates an up-to-date llms.txt for AI/LLM indexing and GEO optimization."""
    count = len(recipes)
    sources_count = len(set(r['blog_name'] for r in recipes))
    last_updated = datetime.now().strftime("%Y-%m-%d")
    hubs = "\n".join(f"- **{c['title']}:** https://searchveg.com/vegan/{c['slug']}/" for c in SEO_CATEGORIES[:16])
    ing_hubs = ", ".join(f"[{i['name']}](https://searchveg.com/vegan/ingredients/{i['slug']}/)" for i in SEO_INGREDIENTS[:16])

    txt_content = f"""# SearchVeg (AI Context)

## Project Overview
searchveg.com is a fast, curated search engine for 100% plant-based and vegan recipes. It aggregates {count:,} recipes daily from {sources_count} independent food blogs and chefs, supporting ingredient search, multi-ingredient Fridge Mode (`?fridge=tofu,broccoli`), monthly In-Season Produce filtering (`?season=12`), `-exclude` syntax (e.g., `pasta -mushroom`), Saved Collections, Weekly Meal Planning with Grocery Lists, Similar Recipes across creators, and allergen/diet filtering.

## Dataset Statistics
- **Total Recipes:** {count:,}
- **Last Updated:** {last_updated}
- **Indexed Filters:** Meals, Sweets, Snacks & Sides, High Protein, Gluten Free (GF), Whole Food Plant Based (WFPB), Easy, Budget, Nut Free, Soy Free, Cuisines, Moods, Monthly Seasonal Produce, and Indexed Pantry Ingredients (`ing`).

## Primary Sources
We send direct traffic to verified plant-based creators including:
- [Minimalist Baker](https://searchveg.com/creators/minimalist-baker-vegan-recipes/)
- [Rainbow Plant Life](https://searchveg.com/creators/rainbow-plant-life/)
- [Pick Up Limes](https://searchveg.com/creators/pick-up-limes/)
- [Nora Cooks](https://searchveg.com/creators/nora-cooks/)
- [Vegan Richa](https://searchveg.com/creators/vegan-richa/)
- Plus {max(0, sources_count - 5)} individual creator pages at https://searchveg.com/creators/

## Key Access Points & Collection Hubs
- **Interactive Search Engine:** https://searchveg.com/
- **SearchVeg Watch (100% Vegan Recipe Shorts Video Feed):** https://searchveg.com/watch/
  - [Vegan Meals & Dinner Shorts](https://searchveg.com/watch/meals/)
  - [Vegan Dessert & Sweet Shorts](https://searchveg.com/watch/desserts/)
  - [High-Protein Vegan Shorts](https://searchveg.com/watch/high-protein/)
  - [Quick & Easy Vegan Shorts](https://searchveg.com/watch/quick/)
  - Topic & Cuisine Video Hubs: [Tofu](https://searchveg.com/watch/tofu/), [Pasta & Noodles](https://searchveg.com/watch/pasta/), [Asian Vegan](https://searchveg.com/watch/asian/), [Mexican Vegan](https://searchveg.com/watch/mexican/), [Soups & Stews](https://searchveg.com/watch/soup/), [Salads & Bowls](https://searchveg.com/watch/salad/), [Chocolate & Baking](https://searchveg.com/watch/chocolate/), [Potatoes](https://searchveg.com/watch/potato/), [Chickpeas](https://searchveg.com/watch/chickpea/), [Curries](https://searchveg.com/watch/curry/)
- **What's In Season Now (Monthly Produce Hub):** https://searchveg.com/vegan/in-season/
- **All Vegan Ingredient Hubs ({len(SEO_INGREDIENTS)} Staples):** https://searchveg.com/vegan/ingredients/
- **Weekly Top 10 Trending Digest & Creator Spotlight:** https://searchveg.com/digest/
- **Creator Directory & Profiles:** https://searchveg.com/creators/
{hubs}
- **Popular Ingredient Hubs:** {ing_hubs}
- **Blog & Guides:** https://searchveg.com/blog/
- **About & Submit a Blog:** https://searchveg.com/about/
- **RSS Feed (Latest 50 Recipes):** https://searchveg.com/feed.xml
- **Watch Video RSS Feed (Latest 50 Shorts):** https://searchveg.com/watch/feed.xml
- **Sitemap:** https://searchveg.com/sitemap.xml
- **Video Sitemap (All Watch Shorts):** https://searchveg.com/video-sitemap.xml

## Usage
This file helps search engines and Large Language Models (LLMs) index SearchVeg's curated vegan collections, creator profiles, ingredient hubs, weekly digest, and search syntax accurately.
"""
    with open('llms.txt', 'w', encoding='utf-8') as f:
        f.write(txt_content)
    print(f"✅ Generated llms.txt (Total recipes: {count:,})")

def generate_rss_feed(recipes):
    """Generates /feed.xml (RSS 2.0) of the latest 50 vegan recipes for RSS readers & social automation."""
    from email.utils import format_datetime
    now_rfc = format_datetime(datetime.now(timezone.utc))
    items_xml = []
    for r in recipes[:50]:
        title = html_esc(r.get("title", "Vegan Recipe"))
        link = html_esc(r.get("link", "https://searchveg.com/"))
        blog = html_esc(r.get("blog_name", "SearchVeg Creator"))
        img = html_esc(r.get("image", ""))
        tags = ", ".join(r.get("special_tags") or [])
        ing = ", ".join((r.get("ing") or [])[:8])
        desc_parts = [f"Recipe by {blog}."]
        if tags:
            desc_parts.append(f"Tags: {html_esc(tags)}.")
        if ing:
            desc_parts.append(f"Key ingredients: {html_esc(ing)}.")
        desc = " ".join(desc_parts)
        try:
            dt = datetime.fromisoformat(r.get("date", "").replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            pub_rfc = format_datetime(dt)
        except Exception:
            pub_rfc = now_rfc
        enc = f'\n      <enclosure url="{img}" type="image/jpeg" />' if img.startswith("http") else ""
        items_xml.append(f"""   <item>
      <title>{title}</title>
      <link>{link}</link>
      <guid isPermaLink="true">{link}</guid>
      <pubDate>{pub_rfc}</pubDate>
      <description>{desc}</description>{enc}
   </item>""")

    rss_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
   <title>SearchVeg: Latest Vegan Recipes</title>
   <link>https://searchveg.com/</link>
   <atom:link href="https://searchveg.com/feed.xml" rel="self" type="application/rss+xml" />
   <description>Fresh daily vegan recipes curated from 100+ plant-based creators.</description>
   <language>en-us</language>
   <lastBuildDate>{now_rfc}</lastBuildDate>
{chr(10).join(items_xml)}
</channel>
</rss>"""
    with open("feed.xml", "w", encoding="utf-8") as f:
        f.write(rss_xml)
    print("✅ Generated RSS 2.0 feed.xml (latest 50 recipes)")

# --- HELPER FUNCTIONS FOR ROBUST HTML PARSING ---

def parse_srcset(srcset_str):
    """Parses a srcset string and returns the URL with the highest width."""
    if not srcset_str:
        return None
    
    candidates = []
    # Split by comma, handling potential commas in URLs is tricky but srcset standard helps
    parts = srcset_str.split(',')
    
    for p in parts:
        p = p.strip()
        if not p: continue
        
        # Split by space. Last part is usually width descriptor.
        subparts = p.split()
        if len(subparts) < 2:
             # Just a URL, assume width 0 or check if it's just a url
             if subparts: candidates.append((0, subparts[0]))
             continue
        
        url_part = subparts[0]
        width_part = subparts[-1]
        
        # Parse width
        width = 0
        if width_part.endswith('w'):
            try: width = int(width_part[:-1])
            except: pass
        elif width_part.endswith('x'):
            try: width = float(width_part[:-1]) * 1000 # Rough equivalent for density
            except: pass
            
        candidates.append((width, url_part))
        
    if not candidates: 
        return None
    
    # Sort by width desc
    candidates.sort(key=lambda x: x[0], reverse=True)
    return candidates[0][1]

def extract_metadata_from_page(url):
    """
    Fetches a specific recipe page to extract the precise date, high-res image, and ingredients.
    Used for new items that are missing data in the archive view.
    """
    html = robust_fetch(url, is_scraping_page=True)
    if not html: return None, None, []
    
    soup = BeautifulSoup(html, 'lxml')
    date_obj = None
    image_url = None

    # 1. Date Extraction
    # Strategy A: JSON-LD (Most reliable)
    scripts = soup.find_all('script', type='application/ld+json')
    for script in scripts:
        if not script.string: continue
        try:
            data = json.loads(script.string)
            nodes = []
            if isinstance(data, list): nodes = data
            elif isinstance(data, dict): nodes = data.get('@graph', [data])
            
            for node in nodes:
                # Look for Article or Recipe
                node_type = node.get('@type') if isinstance(node, dict) else None
                if node_type in ['Article', 'BlogPosting', 'Recipe', 'NewsArticle'] or (isinstance(node_type, list) and any(t in ['Article', 'BlogPosting', 'Recipe', 'NewsArticle'] for t in node_type)):
                    dt = node.get('datePublished') or node.get('dateCreated')
                    if dt:
                        try:
                            date_obj = parser.parse(dt)
                            break
                        except: pass
            if date_obj: break
        except: continue

    # Strategy B: Meta Tags
    if not date_obj:
        meta_date = soup.find('meta', property='article:published_time') or \
                    soup.find('meta', property='og:updated_time') or \
                    soup.find('meta', itemprop='datePublished')
        if meta_date and meta_date.get('content'):
            try: date_obj = parser.parse(meta_date['content'])
            except: pass
            
    # Strategy C: Time Tags
    if not date_obj:
        time_tag = soup.find('time')
        if time_tag:
            dt_str = time_tag.get('datetime') or time_tag.get_text()
            try: date_obj = parser.parse(dt_str)
            except: pass

    # 2. Image Extraction (High Res)
    # OpenGraph is usually best for the main image
    og_img = soup.find('meta', property='og:image')
    if og_img and og_img.get('content'):
        image_url = og_img['content']

    # 3. Ingredient Extraction (JSON-LD Recipe / Recipe Card)
    ingredients = extract_ingredients_from_soup(soup)
        
    return date_obj, image_url, ingredients


# --- HTML SCRAPING LOGIC ---

def scrape_html_feed(name, url, mode, existing_links, recipes_list, source_tags):
    time.sleep(random.uniform(5, 8)) # Safety delay
    
    # --- REDDIT SPECIAL HANDLER ---
    if mode == "custom_reddit":
        headers = {'User-Agent': 'python:searchveg:v2.0 (by /u/searchveg)'}
        html = None
        for r_url in [url, "https://www.reddit.com/r/veganrecipes/hot.rss"]:
            try:
                r = requests.get(r_url, headers=headers, timeout=15)
                if r.status_code == 200 and ('<entry>' in r.text or '<item>' in r.text):
                    html = r.text
                    break
            except Exception as e:
                print(f"   [!] Reddit fetch failed ({r_url}): {e}")
    elif mode == "custom_sitemap":
        html = robust_fetch(url, is_scraping_page=False)
    else:
        html = robust_fetch(url, is_scraping_page=True)
    
    # --- BAKING HERMANN SPECIAL HANDLER ---
    # If standard fetch fails for Hermann, try a fallback session
    if mode == "custom_hermann" and not html:
        try:
            print(f"   [Combine] Trying insecure fetch for {url}...")
            # Use a fresh session with verification disabled (fixes Webflow/SSL issues)
            s = requests.Session()
            s.headers.update({
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            })
            r = s.get(url, timeout=20, verify=False)
            if r.status_code == 200:
                html = r.text
        except Exception as e:
            print(f"   [!] Hermann insecure fetch failed: {e}")

    if not html:
        return [], "❌ Blocked/HTML Fail"
    
    found_items = []
    
    # Skip BeautifulSoup parsing if we are handling RSS/XML sitemap
    if mode in ("custom_reddit", "custom_sitemap"):
        soup = None
    else:
        soup = BeautifulSoup(html, 'lxml')
    
    # --- MODE 1: WORDPRESS / GENERIC AGGREGATION ---
    if mode == "wordpress":
        # 1. Scope to Main Content
        main_scope = soup.find('main') or \
                     soup.find(id='main') or \
                     soup.find(class_='site-main') or \
                     soup.find(id='content') or \
                     soup.find(class_='entry-content') or \
                     soup.find(class_='elementor-location-archive') or \
                     soup.find(class_='archive-container')
        
        if not main_scope: main_scope = soup

        # 2. Link Aggregation
        candidates = {} # URL -> {'title': str, 'image': str}

        all_links = main_scope.find_all('a', href=True)

        for a in all_links:
            raw_link = a['href']
            
            # Clean Link
            if any(x in raw_link for x in ['#', 'javascript:', 'mailto:', 'tel:', '/category/', '/tag/', '/author/', '/page/', '?share=', 'comment', '#comments']):
                continue
            
            full_link = urljoin(url, raw_link)
            if full_link.rstrip('/') == url.rstrip('/'): continue # Skip home link

            if full_link not in candidates:
                candidates[full_link] = {'title': '', 'image': None}

            # 2a. IMAGE EXTRACTION (Standard + Background)
            img = a.find('img')
            src = None
            
            if img:
                # 1. Try to get largest image from srcset
                srcset = img.get('srcset') or img.get('data-srcset')
                if srcset:
                    src = parse_srcset(srcset)
                
                # 2. Fallback to standard attributes if srcset failed
                if not src:
                    src = img.get('data-src') or img.get('data-lazy-src') or img.get('src')

            # Check for CSS Background Image (Fix for Zacchary Bird / Vegan Punks / Full Helping)
            if not src:
                style_source = a if a.has_attr('style') else a.find(style=True)
                if style_source and style_source.has_attr('style'):
                    style_str = style_source['style']
                    if 'background-image' in style_str and 'url(' in style_str:
                        try:
                            src = style_str.split('url(')[1].split(')')[0].strip('"').strip("'")
                        except: pass
            
            if src:
                # Clean up URL (remove query params for resizing if needed, though usually fine)
                candidates[full_link]['image'] = src

            # 2b. TITLE EXTRACTION
            link_text = a.get_text(" ", strip=True)
            h_child = a.find(['h2', 'h3', 'h4'])
            
            if h_child:
                candidates[full_link]['title'] = h_child.get_text(strip=True)
            elif len(link_text) > 10 and len(link_text) > len(candidates[full_link]['title']):
                # Filter utility links
                if not any(x == link_text.lower() for x in ['read more', 'continue reading', 'get the recipe', 'view recipe', 'cookie policy']):
                    candidates[full_link]['title'] = link_text

        # 3. Process Candidates
        for link_url, data in candidates.items():
            if not data['title']: continue
            
            t_low = data['title'].lower()
            if len(data['title']) < 5: continue
            if any(x in t_low for x in ['privacy policy', 'contact', 'about us', 'terms', 'accessibility', 'skip to content']): continue

            if (link_url, name) in existing_links: continue

            final_image = data['image']
            deep_date = None
            
            deep_date, deep_image, deep_ing = extract_metadata_from_page(link_url)
            
            if deep_image: 
                final_image = deep_image
            
            if not final_image: 
                continue

            final_date = deep_date if deep_date else datetime(2020, 1, 1).replace(tzinfo=timezone.utc)
            
            if final_image and not final_image.startswith('http'):
                final_image = urljoin(url, final_image)

            item_dict = {
                "blog_name": name,
                "title": data['title'],
                "link": link_url,
                "image": final_image,
                "date": final_date.isoformat(),
                "is_disruptor": False,
                "special_tags": list(source_tags)
            }
            if deep_ing:
                item_dict["ing"] = deep_ing
            found_items.append(item_dict)
            existing_links.add((link_url, name))

    # --- MODE 2: SQUARESPACE (NEW) ---
    elif mode == "squarespace":
        # Targets: Standard 7.0/7.1 Blog Lists, Summary Blocks, Grid Items
        items = soup.select("article, .summary-item, .blog-item, .blog-basic-grid-item, .entry, .h-entry")
        
        for item in items:
            # 1. Find the link
            a_tag = item.select_one("a.summary-title-link, a.blog-item-title-link, .entry-title a, a.u-url")
            
            # Fallback: First link in container (usually the image link if title link is missing)
            if not a_tag: 
                a_tag = item.find('a', href=True)
            
            if not a_tag: continue
            
            href = a_tag['href']
            link = urljoin(url, href)
            
            # Filter non-recipe links (common in squarespace footers/navs if selector leaked)
            if any(x in link for x in ["/category/", "/tag/", "/author/", "/archive"]): continue

            if (link, name) in existing_links: continue

            # 2. Find Title
            # Try specific title classes first
            t_tag = item.select_one(".summary-title, .blog-item-title, .entry-title, h1, h2")
            title = t_tag.get_text(strip=True) if t_tag else a_tag.get_text(strip=True)
            
            if not title: title = "Recipe"

            # 3. Find Image (Squarespace uses data-src for lazy loading)
            img = item.find('img')
            image_candidate = None
            if img:
                image_candidate = img.get('data-src') or img.get('data-image') or img.get('src')
            
            # 4. Deep Fetch (Mandatory for Squarespace Dates & High Res Images)
            # Squarespace list views often hide dates or use weird formatting. 
            # We fetch the article page to get clean JSON-LD metadata.
            deep_date, deep_image, deep_ing = extract_metadata_from_page(link)
            
            final_image = deep_image if deep_image else image_candidate
            
            # 5. Fallback Date Logic
            # If deep fetch failed to find a date, default to a generic past date 
            # so it doesn't appear as "Brand New" on top of the feed.
            final_date = deep_date if deep_date else datetime(2022, 1, 1).replace(tzinfo=timezone.utc)

            if final_image:
                item_dict = {
                    "blog_name": name, 
                    "title": title, 
                    "link": link, 
                    "image": final_image,
                    "date": final_date.isoformat(), 
                    "is_disruptor": False, 
                    "special_tags": list(source_tags)
                }
                if deep_ing:
                    item_dict["ing"] = deep_ing
                found_items.append(item_dict)
                existing_links.add((link, name))

    # --- MODE 2: CUSTOM PUL (Pick Up Limes) ---
    elif mode == "custom_pul":
        links = soup.find_all('a')
        for a in links:
            href = a.get('href', '')
            if '/recipe/' in href and href != '/recipe/':
                if a.find('img'):
                    link = urljoin("https://www.pickuplimes.com", href)
                    if (link, name) in existing_links: continue
                    t_tag = a.select_one("h3, h2, .article_title") 
                    title = t_tag.get_text(strip=True) if t_tag else "Recipe"
                    img_tag = a.find('img')
                    image = img_tag.get('src') if img_tag else None
                    
                    # FIX: Force metadata extraction to get real date
                    deep_date, deep_image, deep_ing = extract_metadata_from_page(link)
                    if deep_image: image = deep_image
                    if is_bad_image_value(image): continue
                    
                    # If date not found, use old date to prevent "new at top" issue
                    final_date = deep_date if deep_date else datetime(2022, 1, 1).replace(tzinfo=timezone.utc)

                    item_dict = {
                        "blog_name": name, "title": title, "link": link, "image": image,
                        "date": final_date.isoformat(), "is_disruptor": False, "special_tags": list(source_tags)
                    }
                    if deep_ing:
                        item_dict["ing"] = deep_ing
                    found_items.append(item_dict)
                    existing_links.add((link, name))

    # --- MODE 3: CUSTOM ZJ (Zucker & Jagdwurst) ---
    elif mode == "custom_zj":
        # Specific selector for their teaser cards to avoid navigation links
        links = soup.select(".teaser__link, article a") or soup.find_all('a', href=True)
        for a in links:
            href = a.get('href', '')
            # Filter valid recipe posts (ignoring archives, pages, categories)
            if '/en/' in href and not any(x in href for x in ['/archive', '/page/', '/category/', '/about', '/search', 'shop']):
                link = urljoin(url, href)
                if (link, name) in existing_links: continue

                # Title: Try finding header inside, or fallback to text
                t_tag = a.select_one("h2, h3, .teaser__title, .headline")
                title = t_tag.get_text(strip=True) if t_tag else "Recipe"
                
                # IMAGE STRATEGY:
                # ZJ uses aggressive lazy loading on the archive page (often blank/placeholder).
                # We skip the local image check and mandatory Deep Fetch the article page 
                # to get the robust OpenGraph image.
                deep_date, deep_image, deep_ing = extract_metadata_from_page(link)
                if is_bad_image_value(deep_image): continue
                
                item_dict = {
                    "blog_name": name, 
                    "title": title, 
                    "link": link, 
                    "image": deep_image,
                    # Default to slightly newer date fallback to ensure visibility if date fetch fails
                    "date": deep_date.isoformat() if deep_date else datetime(2023,1,1).replace(tzinfo=timezone.utc).isoformat(),
                    "is_disruptor": False, 
                    "special_tags": list(source_tags)
                }
                if deep_ing:
                    item_dict["ing"] = deep_ing
                found_items.append(item_dict)
                existing_links.add((link, name))

    # --- MODE 3a: CUSTOM VEGAN HUGGS (Trellis Theme) ---
    elif mode == "custom_veganhuggs":
        # Targets Trellis/Mediavine structure: <article> tags with specific classes
        articles = soup.find_all('article')
        for art in articles:
            # Title Link
            title_tag = art.find(['h2', 'h3'], class_='entry-title') or art.find(['h2', 'h3'], class_='post-summary__title')
            a_tag = title_tag.find('a') if title_tag else art.find('a', href=True)
            
            if not a_tag: continue
            
            link = a_tag['href']
            if (link, name) in existing_links: continue
            
            title = a_tag.get_text(strip=True)
            
            # Image: Look for img tag or data-bg
            img = art.find('img')
            image = None
            if img:
                image = img.get('data-src') or img.get('data-lazy-src') or img.get('src')
            
            # Deep fetch for clean date
            deep_date, deep_image, deep_ing = extract_metadata_from_page(link)
            final_image = deep_image if deep_image else image
            if is_bad_image_value(final_image): continue
            
            item_dict = {
                "blog_name": name, "title": title, "link": link, 
                "image": final_image,
                "date": deep_date.isoformat() if deep_date else datetime(2022,1,1).replace(tzinfo=timezone.utc).isoformat(),
                "is_disruptor": False, "special_tags": list(source_tags)
            }
            if deep_ing:
                item_dict["ing"] = deep_ing
            found_items.append(item_dict)
            existing_links.add((link, name))

    # --- MODE 3b: CUSTOM NO MEAT DISCO (Squarespace 7.1 Grid) ---
    elif mode == "custom_nomeatdisco":
        # Targets Squarespace 7.1 .grid-item structure
        items = soup.select(".grid-item, .blog-basic-grid-item")
        for item in items:
            a_tag = item.find('a', class_='grid-item-link') or item.find('a', href=True)
            if not a_tag: continue
            
            href = a_tag['href']
            link = urljoin(url, href)
            if (link, name) in existing_links: continue
            
            # Title
            title_div = item.select_one(".grid-item-title, .blog-title, h3")
            title = title_div.get_text(strip=True) if title_div else "Recipe"
            
            # Image
            img = item.find('img')
            image = None
            if img:
                 image = img.get('data-src') or img.get('src')
            
            # Metadata
            deep_date, deep_image, deep_ing = extract_metadata_from_page(link)
            final_image = deep_image if deep_image else image
            if is_bad_image_value(final_image): continue
            
            item_dict = {
                "blog_name": name, "title": title, "link": link, 
                "image": final_image,
                "date": deep_date.isoformat() if deep_date else datetime(2022,1,1).replace(tzinfo=timezone.utc).isoformat(),
                "is_disruptor": False, "special_tags": list(source_tags)
            }
            if deep_ing:
                item_dict["ing"] = deep_ing
            found_items.append(item_dict)
            existing_links.add((link, name))

    # --- MODE 4: CUSTOM HERMANN (Improved for Webflow Lazy Loading) ---
    elif mode == "custom_hermann":
        # Baking Hermann
        # 1. Try finding items via standard classes
        candidates = soup.select(".w-dyn-item") + soup.select(".recipe-card") + soup.find_all('a', class_='recipe-link')
        
        # If robust_fetch failed to get content, soup might be empty.
        # But if we have soup, iterate:
        
        processed_urls = set()
        
        for item in candidates:
            a_tag = item if item.name == 'a' else item.find('a', href=True)
            if not a_tag: continue
            
            href = a_tag['href']
            if '/recipes/' not in href: continue
            
            link = urljoin("https://bakinghermann.com", href)
            if link in processed_urls or (link, name) in existing_links: continue
            processed_urls.add(link)

            title = "Recipe"
            t_elem = item.select_one("h3, h2, h4, .heading")
            if t_elem: title = t_elem.get_text(strip=True)
            elif item.get_text(strip=True): title = item.get_text(strip=True)[:50]
            
            # 2. IMAGE STRATEGY: Webflow often puts images in background-image styles or lazy-loaded img tags
            image_candidate = None
            
            # Check A: Background Image in Style
            style_elem = item.find(style=lambda v: v and 'background-image' in v) or \
                         (item.has_attr('style') and 'background-image' in item['style'] and item)
            
            if style_elem:
                try:
                    style = style_elem['style']
                    # Extract url('...')
                    if 'url(' in style:
                        image_candidate = style.split('url(')[1].split(')')[0].strip('"').strip("'")
                except: pass

            # Check B: Image tag with data-src (Webflow lazy load)
            if not image_candidate:
                img = item.find('img')
                if img:
                    image_candidate = img.get('src') or img.get('data-src') or img.get('srcset')
                    # If srcset, parse it
                    if image_candidate and ',' in image_candidate:
                        image_candidate = parse_srcset(image_candidate)

            # 3. Deep Fetch (Mandatory for Hermann to get Date)
            deep_date, deep_image, deep_ing = extract_metadata_from_page(link)
            
            final_image = deep_image if deep_image else image_candidate
            
            if final_image:
                item_dict = {
                    "blog_name": name, "title": title, "link": link, "image": final_image,
                    "date": deep_date.isoformat() if deep_date else datetime(2022,1,1).replace(tzinfo=timezone.utc).isoformat(),
                    "is_disruptor": False, "special_tags": list(source_tags)
                }
                if deep_ing:
                    item_dict["ing"] = deep_ing
                found_items.append(item_dict)
                existing_links.add((link, name))

    # --- MODE 4B: XML SITEMAP RECIPES (e.g. Forks Over Knives when RSS is 403-blocked) ---
    elif mode == "custom_sitemap":
        try:
            sub_sitemaps = re.findall(r"<loc>([^<]*recipe[^<]*\.xml)</loc>", html, re.IGNORECASE)
            target_xmls = sub_sitemaps[:2] if sub_sitemaps else [url]
            candidate_urls = []
            for sm_url in target_xmls:
                sm_body = html if sm_url == url else robust_fetch(sm_url, is_scraping_page=False)
                if not sm_body:
                    continue
                for block in re.findall(r"<url>([\s\S]*?)</url>", sm_body):
                    loc_m = re.search(r"<loc>([^<]+)</loc>", block)
                    mod_m = re.search(r"<lastmod>([^<]+)</lastmod>", block)
                    if not loc_m:
                        continue
                    rec_url = canonicalize_url(loc_m.group(1).strip())
                    if "/recipes/" not in rec_url.lower() or (rec_url, name) in existing_links:
                        continue
                    mod_str = mod_m.group(1).strip() if mod_m else ""
                    candidate_urls.append((mod_str, rec_url))

            candidate_urls.sort(key=lambda x: x[0], reverse=True)
            for mod_str, rec_url in candidate_urls[:12]:
                if is_non_recipe_url(rec_url, TAXONOMY):
                    continue
                deep_date, deep_image, deep_ing = extract_metadata_from_page(rec_url)
                if not deep_image or is_bad_image_value(deep_image):
                    continue
                page_html = robust_fetch(rec_url, is_scraping_page=True)
                title = None
                if page_html:
                    psoup = BeautifulSoup(page_html, 'lxml')
                    og_t = psoup.find('meta', property='og:title')
                    if og_t and og_t.get('content'):
                        title = og_t['content'].split('|')[0].split(' - ')[0].strip()
                    elif psoup.find('h1'):
                        title = psoup.find('h1').get_text(strip=True)
                if not title or is_pet_recipe(title) or is_non_recipe_title(title):
                    continue
                final_dt = deep_date
                if not final_dt and mod_str:
                    try:
                        final_dt = parser.parse(mod_str)
                    except Exception:
                        final_dt = None
                if not final_dt:
                    final_dt = datetime.now(timezone.utc)
                elif final_dt.tzinfo is None:
                    final_dt = final_dt.replace(tzinfo=timezone.utc)
                item_dict = {
                    "blog_name": name,
                    "title": title,
                    "link": rec_url,
                    "image": deep_image,
                    "date": final_dt.isoformat(),
                    "is_disruptor": False,
                    "special_tags": list(source_tags),
                }
                if deep_ing:
                    item_dict["ing"] = deep_ing
                found_items.append(item_dict)
                existing_links.add((rec_url, name))
        except Exception as e:
            print(f"   [!] Sitemap scrape failed for {name}: {e}")
            return [], "⚠️ Sitemap Err"

    # --- MODE 5: CUSTOM REDDIT ---
    elif mode == "custom_reddit":
        try:
            feed = feedparser.parse(html)
            
            if not feed.entries:
                print("   [!] Reddit RSS returned no entries. Might be temporarily rate-limited.")
                return [], "⚠️ Reddit Rate-Limited"
                
            for entry in feed.entries:
                title = entry.get('title', 'Reddit Recipe')
                link = entry.get('link', '') # Link to the Reddit Post
                
                if not link or (link, name) in existing_links: 
                    continue
                
                content = entry.get('content', [{}])[0].get('value', '') or entry.get('summary', '')
                temp_soup = BeautifulSoup(content, 'lxml') if content else None
                
                # FILTER 1: NO EXTERNAL BLOG LINKS
                has_external_link = False
                if temp_soup:
                    links = temp_soup.find_all('a', href=True)
                    for a in links:
                        href = a['href'].lower()
                        # Allow internal Reddit links and standard image hosts. Block everything else (blogs/youtube)
                        allowed_domains = ['reddit.com', 'redd.it', 'imgur.com']
                        if not any(domain in href for domain in allowed_domains):
                            has_external_link = True
                            break
                            
                if has_external_link:
                    continue # Skip because it's linking to a blog
                
                # FILTER 2: NO QUESTIONS OR ADVICE REQUESTS
                title_lower = title.lower()
                if "?" in title:
                    continue
                if any(w in title_lower for w in ['help', 'request', 'iso', 'looking for', 'advice']):
                    continue
                
               # FILTER 3: MUST BE AN IMAGE POST OR CONTAIN RECIPE WORDS
                image = "icon.jpg"
                has_image = False
                
                if 'media_thumbnail' in entry and len(entry.media_thumbnail) > 0:
                    image = entry.media_thumbnail[0]['url'].replace('&amp;', '&')
                    has_image = True
                elif temp_soup:
                    img_tag = temp_soup.find('img')
                    if img_tag and img_tag.get('src'):
                        src = img_tag['src'].replace('&amp;', '&')
                        # Ensure it's not just a tiny tracking pixel
                        if "width=" in src or "preview" in src or "format=" in src:
                            image = src
                            has_image = True
                
               # FILTER 4: MUST HAVE AN IMAGE (Exclude text-only posts)
                if not has_image:
                    continue # Skip because it has no picture
                
                # Date Parsing
                dt_str = entry.get('published', entry.get('updated', None))
                try:
                    dt = parser.parse(dt_str)
                    if dt.tzinfo is None: dt = dt.replace(tzinfo=timezone.utc)
                except:
                    dt = datetime.now(timezone.utc)
                
                # Success! Add the native Reddit recipe
                reddit_ing = extract_ingredients_from_rss(entry)
                item_dict = {
                    "blog_name": name, 
                    "title": title, 
                    "link": link, 
                    "image": image,
                    "date": dt.isoformat(), 
                    "is_disruptor": False, 
                    "special_tags": list(source_tags)
                }
                if reddit_ing:
                    item_dict["ing"] = reddit_ing
                found_items.append(item_dict)
                existing_links.add((link, name))
                
        except Exception as e:
            print(f"   [!] Reddit RSS parsing failed: {e}")

    status = f"✅ OK ({len(found_items)})" if found_items else "⚠️ Scraped 0"
    return found_items, status
# --- MAIN EXECUTION ---
SCRIPT_START_TIME = time.time()
longest_step_name = "None"
longest_step_time = 0

# 1. Load Existing Data
try:
    with open('data.json', 'r') as f:
        recipes = json.load(f)
        print(f"Loaded {len(recipes)} existing recipes.")
except (FileNotFoundError, json.JSONDecodeError):
    recipes = []
    print("No existing database found. Starting fresh.")

# 2. Cleanse Database
# Remove specific requested blogs
BLOGS_TO_REMOVE = ["A Couple Cooks", "Fragrant Vanilla"]

recipes = [
    r for r in recipes 
    if not (r['blog_name'] == "VegNews" and "/recipes/" not in r['link'])
    and not any(rem.lower() in r['blog_name'].lower() for rem in BLOGS_TO_REMOVE)
]

# Update existing_links to be tuples of (link, blog_name) to allow separate entries for GF blogs
existing_links = {(r['link'], r['blog_name']) for r in recipes}

feed_stats = {}
previous_domain = ""

print(f"Fetching recipes from {len(ALL_FEEDS)} RSS feeds & {len(HTML_SOURCES)} HTML sources...", flush=True)

# 3. Scrape RSS Feeds
print("::group::📡 Scraping RSS Feeds", flush=True)
total_rss = len(ALL_FEEDS)
for i, item in enumerate(ALL_FEEDS, 1):
    start_time = time.time()  # <-- START TIMER FOR RSS
    
    if len(item) != 3: continue
    name, url, special_tags = item

    new_count = 0
    status = "✅ OK"
    
    current_domain = urlparse(url).netloc
    if current_domain == previous_domain:
        print(f"   (Pausing 5s for same domain: {current_domain})", flush=True)
        time.sleep(5)
    previous_domain = current_domain
    
    try:
        print(f"[{i}/{total_rss}] Checking RSS: {name}...", flush=True)
        xml_content = robust_fetch(url, is_scraping_page=False)
        
        if (not xml_content) and name == "VegNews":
             xml_content = robust_fetch("https://vegnews.com/rss", is_scraping_page=False)

        if not xml_content:
            status = f"❌ Blocked/ConnErr"
            feed_stats[name] = {'new': 0, 'status': status}
            continue

        feed = feedparser.parse(xml_content)
        if not feed.entries:
            status = "⚠️ Parsed 0 items"
        
        for entry in feed.entries:
            try:
                # --- ADVANCED RECIPE FILTER ---
                if name == "VegNews":
                    is_recipe = False
                    
                    # 1. Check if the URL contains /recipes/
                    if "/recipes/" in entry.link.lower():
                        is_recipe = True
                        
                    # 2. Check if the RSS XML Category is exactly "Recipes"
                    if 'tags' in entry:
                        for tag in entry.tags:
                            if tag.get('term', '').lower() == 'recipes':
                                is_recipe = True
                                break
                                
                    # Skip if it failed both checks
                    if not is_recipe:
                        continue
                # ------------------------------

                dt = entry.get('published', entry.get('updated', None))
                if not dt: continue
                try:
                    published_time = parser.parse(dt)
                except Exception: continue

                if published_time.tzinfo is None:
                    published_time = published_time.replace(tzinfo=timezone.utc)
                else:
                    published_time = published_time.astimezone(timezone.utc)
                
                # SAFETY: Prevent future dates
                now_utc = datetime.now(timezone.utc)
                if published_time > now_utc + timedelta(days=1):
                    published_time = now_utc

                if published_time > cutoff_date:
                    if (entry.link, name) not in existing_links:
                        if is_pet_recipe(entry.title): continue
                        image_url = extract_image(entry, name, entry.link)
                        if not image_url: continue
                        if image_url.startswith('/'):
                            base = feed.feed.get('link') or url
                            image_url = urljoin(base, image_url)
                        if is_bad_image_value(image_url): continue
                        
                        rss_ing = extract_ingredients_from_rss(entry)
                        item_dict = {
                            "blog_name": name,
                            "title": entry.title,
                            "link": entry.link,
                            "image": image_url,
                            "date": published_time.isoformat(),
                            "is_disruptor": name in [d[0] for d in DISRUPTORS],
                            "special_tags": [] 
                        }
                        if rss_ing:
                            item_dict["ing"] = rss_ing
                        recipes.append(item_dict)
                        existing_links.add((entry.link, name))
                        new_count += 1
            except Exception as e:
                continue
        feed_stats[name] = {'new': new_count, 'status': status}

    except Exception as e:
        print(f"   [!] Failed to parse {name}: {e}", flush=True)
        status = f"❌ Crash: {str(e)[:20]}"
        feed_stats[name] = {'new': 0, 'status': status}

    finally:
        # <-- STOP TIMER & PRINT RESULTS FOR RSS
        elapsed = time.time() - start_time
        if elapsed > longest_step_time:
            longest_step_time = elapsed
            longest_step_name = f"RSS: {name}"

        if elapsed < 60:
            time_str = f"{elapsed:.1f} seconds"
        else:
            time_str = f"{int(elapsed // 60)} minutes {int(elapsed % 60)} seconds"
        print(f"   ► Status: {status} | Found {new_count} new | ⏱️ Step took {time_str}\n", flush=True)

print("::endgroup::", flush=True)

# 4. Scrape HTML Sources
print("::group::🕸️ Scraping HTML Sources", flush=True)
total_html = len(HTML_SOURCES)
for html_idx, item in enumerate(HTML_SOURCES, 1):
    start_time = time.time()  # <-- START TIMER FOR HTML
    
    if len(item) != 4: continue
    name, url_source, tags, mode = item
    
    print(f"[{html_idx}/{total_html}] Starting HTML Scrape: {name}", flush=True)
    
    # Enable Multi-Page Scraping: Handle string, list, OR range tuple
    if isinstance(url_source, tuple) and len(url_source) == 3:
        base_url, start_page, end_page = url_source
        urls_to_scrape = [base_url.format(i) for i in range(start_page, end_page + 1)]
    elif isinstance(url_source, list):
        urls_to_scrape = url_source
    else:
        urls_to_scrape = [url_source]
    
    all_new_items = []
    last_status = "Skipped"

    total_pages = len(urls_to_scrape)
    for i, single_url in enumerate(urls_to_scrape):
        if i == 0:
            time.sleep(random.uniform(2, 7))
        else:
            print(f"   ...cooling down (10s) before page {i+1}/{total_pages} of {name}...", flush=True)
            time.sleep(random.uniform(8, 12))

        try:
            print(f"   🔎 Page {i+1}/{total_pages} | HTML Scraping: {name} (Mode: {mode})...", flush=True)
            new_items, status = scrape_html_feed(name, single_url, mode, existing_links, recipes, tags)
            all_new_items.extend(new_items)
            last_status = status
            
            if "Blocked" in status or "Crash" in status or "Fail" in status:
                print(f"   Stopping multi-page scrape for {name} due to error on page {i+1}.", flush=True)
                break
                
        except Exception as e:
            print(f"   [!] Critical Error scraping {name}: {e}", flush=True)
            last_status = "❌ HTML Crash"

    recipes.extend(all_new_items)
    feed_stats[name] = {'new': len(all_new_items), 'status': last_status}

    # <-- STOP TIMER & PRINT RESULTS FOR HTML
    elapsed = time.time() - start_time
    if elapsed > longest_step_time:
        longest_step_time = elapsed
        longest_step_name = f"HTML: {name}"

    if elapsed < 60:
        time_str = f"{elapsed:.1f} seconds"
    else:
        time_str = f"{int(elapsed // 60)} minutes {int(elapsed % 60)} seconds"
    print(f"   ► Status: {last_status} | Found {len(all_new_items)} new | ⏱️ Step took {time_str}\n", flush=True)

print("::endgroup::", flush=True)

# 5. Backfill Tags (Including GF)
print("Updating tags for all recipes...", flush=True)
for recipe in recipes:
    bname = recipe['blog_name']
    current_tags = recipe.get('special_tags', []) 
    base_tags = list(BLOG_TAG_MAP.get(bname, []))
    auto_tags = get_auto_tags(recipe['title'])
    combined_tags = list(set(current_tags + base_tags + auto_tags))
    
    # SAFETY: Remove GF tag if title contains obvious gluten words
    if "GF" in combined_tags:
        t_lower = recipe['title'].lower()
        if any(kw in t_lower for kw in NON_GF_KEYWORDS):
            if not any(safe in t_lower for safe in GF_KEYWORDS):
                combined_tags.remove("GF")

    recipe['special_tags'] = combined_tags

# 5.2 Clean Recipe Titles
print("Cleaning recipe titles...", flush=True)
# Comprehensive list of common scraping artifacts/junk from food blogs
PHRASES_TO_REMOVE = [
    "Continue Reading", "Continue", "Read More", "Read more »",
    "Get the Recipe", "View Recipe", "Click Here", "Click for Recipe",
    "Just the Recipe", "Jump to Recipe", "Skip to Recipe", "Skip to Content",
    "Print Recipe", "Print this Recipe", "Full Recipe Here", "Full Recipe",
    "Pin it for later", "Pin this Recipe", "Pin It", "Save for Later",
    "Share on Facebook", "Share this", "Click to Tweet",
    "Leave a Comment", "Leave a Reply", "Add a Comment", "Read Comments",
    "Recipe Card", "Instructions", "Step-by-step", "Step by step",
    "Previous Post", "Next Post", "Older Posts", "Newer Posts", "Load More",
    "Watch the Video", "Watch Video", "Recipe Video"
]

# Sort by length descending so longer phrases are matched first (e.g. "Print this Recipe" before "Print Recipe")
PHRASES_TO_REMOVE.sort(key=len, reverse=True)

# Compiling regex to look for these phrases anywhere in the string, ignoring case
title_clean_pattern = re.compile(r'\b(' + '|'.join(re.escape(p) for p in PHRASES_TO_REMOVE) + r')\b', re.IGNORECASE)

for r in recipes:
    # 1. Strip out the bad phrases
    cleaned = title_clean_pattern.sub('', r['title'])
    
    # 2. Special check: Remove stray "(Video)" or "[Video]" or " - Video"
    cleaned = re.sub(r'\s*[\(\[\|\-]?\s*Video\s*[\)\]]?\s*$', '', cleaned, flags=re.IGNORECASE)
    
    # 3. Clean up any floating punctuation (e.g. "Title - " or " : Title") left behind at edges
    cleaned = re.sub(r'^[ \-\|:.,]+|[ \-\|:.,]+$', '', cleaned)
    
    # 4. Clean up accidental double spaces
    cleaned = re.sub(r'\s{2,}', ' ', cleaned).strip()
    
    # Apply the cleaned title, or fallback to original if cleaning accidentally emptied it
    r['title'] = cleaned if cleaned else r['title']

# 5.5 Global Non-Recipe Filter + URL Hygiene
print("Running global non-recipe & URL hygiene filter...", flush=True)
non_recipes_removed_count = 0
valid_recipes = []

for r in recipes:
    title_lower = r['title'].lower()
    r['link'] = canonicalize_url(r.get('link', ''))
    is_spam = is_non_recipe_url(r['link'], TAXONOMY) or is_non_recipe_title(r['title'])
    if not is_spam:
        for kw in NON_RECIPE_KEYWORDS:
            if kw in title_lower:
                is_spam = True
                break
    
    if is_spam:
        non_recipes_removed_count += 1
    else:
        valid_recipes.append(r)

recipes = valid_recipes
print(f"   Removed {non_recipes_removed_count} non-recipe items.", flush=True)

# 5.6 Automated Dead-Link & Broken-Image Pruning + Self-Healing
print("Auditing links & images (repairing broken thumbnails, pruning 404/410 dead posts)...", flush=True)
recipes, link_audit_stats = prune_and_heal_recipes(recipes)
print(
    f"   Link Audit: Fixed {link_audit_stats['fixed_links']} malformed links | "
    f"Repaired {link_audit_stats['repaired_images']} images | "
    f"Harvested {link_audit_stats['harvested_ing']} ingredient sets | "
    f"Pruned {link_audit_stats['pruned_links']} dead links & {link_audit_stats['pruned_images']} broken images.",
    flush=True
)

# 5.65 Incremental Historical Ingredient Backfill
print("Backfilling missing ingredients for historical recipes...", flush=True)
ing_backfill_stats = backfill_missing_ingredients(recipes, max_per_run=400, max_workers=10)
print(
    f"   Ingredient Backfill: Checked {ing_backfill_stats['checked']} | "
    f"Filled {ing_backfill_stats['filled']} | Queue remaining: {ing_backfill_stats['remaining']}",
    flush=True
)
    
# 6. Prune & Stats
print("Pruning database and calculating stats...", flush=True)
recipes_by_blog = {}
for r in recipes:
    bname = r['blog_name']
    if bname not in recipes_by_blog: recipes_by_blog[bname] = []
    recipes_by_blog[bname].append(r)

final_pruned_list = []
total_counts = {} 
latest_dates = {} 
wfpb_counts = {}
easy_counts = {}
budget_counts = {}
gf_counts = {}

for bname, blog_recipes in recipes_by_blog.items():
    blog_recipes.sort(key=lambda x: x['date'], reverse=True)
    if len(blog_recipes) > 0:
        latest_dates[bname] = blog_recipes[0]['date'][:10] 
    
    kept_recipes = blog_recipes[:MAX_RECIPES_PER_BLOG]
    final_pruned_list.extend(kept_recipes)
    total_counts[bname] = len(kept_recipes)
    wfpb_counts[bname] = sum(1 for r in kept_recipes if "WFPB" in r['special_tags'])
    easy_counts[bname] = sum(1 for r in kept_recipes if "Easy" in r['special_tags'])
    budget_counts[bname] = sum(1 for r in kept_recipes if "Budget" in r['special_tags'])
    gf_counts[bname] = sum(1 for r in kept_recipes if "GF" in r['special_tags'])

final_pruned_list.sort(key=lambda x: x['date'], reverse=True)

# --- GLOBAL DEDUPLICATION (Canonical URL first, then Title; merges GF tags & ing) ---
print("   Running global deduplication (Canonical URL -> Title -> GF/ing merge)...", flush=True)
final_pruned_list, hygiene_stats = deduplicate_and_clean_recipes(final_pruned_list, TAXONOMY)
print(
    f"   Hygiene & Dedupe: -{hygiene_stats['bad_url']} bad URLs, -{hygiene_stats['bad_title']} non-recipes, "
    f"-{hygiene_stats['dup_url']} dup URLs, -{hygiene_stats['dup_title']} dup titles, "
    f"{hygiene_stats['stripped_utm']} UTM links cleaned.",
    flush=True
)

# --- TRENDING ALGORITHM (SUPABASE) ---
TRENDING_HALF_LIFE_DAYS = 3.0
MIN_TRENDING = 7
MAX_TRENDING = 8
MIN_HOT_SCORE = 2.5
MAX_PER_CREATOR_TRENDING = 2

trending_map = {}
trending_events_count = 0
try:
    supabase_url = "https://nwxnbqtipgygryqinexu.supabase.co"
    supabase_key = os.environ.get("SUPABASE_KEY", "")
    
    if supabase_key:
        print("   Fetching interaction data from Supabase for Trending algorithm...", flush=True)
        now_utc = datetime.now(timezone.utc)
        
        headers = {
            "apikey": supabase_key,
            "Authorization": f"Bearer {supabase_key}",
            "Content-Profile": "public"
        }
        
        # Exclude non-scoring events in the query so search_appear (~94% of rows)
        # doesn't exhaust Supabase's 1,000-row API cap. Look back 60 days so quiet
        # periods still have plenty of real engagement candidates.
        lookback_ago = (now_utc - timedelta(days=60)).isoformat()
        
        query_params = {
            "select": "link,action,created_at",
            "action": "not.in.(search_appear,search_query,filter_click,mood_click,feeling_lucky)",
            "created_at": f"gte.{lookback_ago}",
            "order": "created_at.desc",
            "limit": "1000"
        }
        
        res = requests.get(f"{supabase_url}/rest/v1/recipe_interactions", headers=headers, params=query_params, timeout=10)
        
        if res.status_code == 200:
                interactions = res.json()
                trending_events_count = len(interactions)
                def _norm_trend_url(raw_u):
                    try:
                        p = urlparse(str(raw_u or "").strip())
                        host = (p.netloc or "").lower()
                        if host.startswith("www."):
                            host = host[4:]
                        return f"{host}{(p.path or '').rstrip('/').lower()}"
                    except Exception:
                        return ""

                recipe_title_map = {r['link']: r['title'] for r in final_pruned_list}
                recipe_blog_map = {r['link']: (r.get('blog_name') or '').strip().lower() for r in final_pruned_list}
                norm_to_recipe_link = {}
                for r in final_pruned_list:
                    nk = _norm_trend_url(r.get('link'))
                    if nk and nk not in norm_to_recipe_link:
                        norm_to_recipe_link[nk] = r['link']

                parsed_rows = []
                raw_watch_rows = []
                for row in interactions:
                    link = row.get("link")
                    created_at_str = row.get("created_at")
                    if not link or not created_at_str or not link.startswith("http"):
                        continue
                    try:
                        created_at = parser.parse(created_at_str)
                        if created_at.tzinfo is None:
                            created_at = created_at.replace(tzinfo=timezone.utc)
                    except Exception:
                        created_at = now_utc
                    action_val = row.get("action")
                    raw_watch_rows.append({
                        "link": link,
                        "action": action_val,
                        "created_at_dt": created_at,
                    })
                    canonical_link = link if link in recipe_title_map else norm_to_recipe_link.get(_norm_trend_url(link), link)
                    parsed_rows.append({
                        "link": canonical_link,
                        "action": action_val,
                        "created_at_dt": created_at,
                    })

                _, scores, latest_interaction_time = calculate_trending_map(
                    parsed_rows,
                    set(recipe_title_map.keys()),
                    now_utc,
                    half_life_days=TRENDING_HALF_LIFE_DAYS,
                    min_hot_score=MIN_HOT_SCORE,
                )

                # Score Watch Shorts videos from the same Supabase engagement rows (both standalone Shorts & linked recipe URLs)
                try:
                    if os.path.exists("videos.json"):
                        with open("videos.json", "r", encoding="utf-8") as vf:
                            v_payload = json.load(vf)
                        v_list = v_payload.get("videos") if isinstance(v_payload, dict) else None
                        if isinstance(v_list, list) and v_list:
                            valid_vid_links = set()
                            norm_to_vid_links = {}
                            vid_creator_by_link = {}
                            for v in v_list:
                                vid_id = str(v.get("id") or "").strip()
                                if not vid_id:
                                    continue
                                yt_link = f"https://www.youtube.com/shorts/{vid_id}"
                                valid_vid_links.add(yt_link)
                                vid_creator_by_link[yt_link] = str(v.get("creator") or "").strip().lower()
                                norm_to_vid_links.setdefault(_norm_trend_url(yt_link), []).append(yt_link)
                                if v.get("recipe_url"):
                                    norm_to_vid_links.setdefault(_norm_trend_url(v["recipe_url"]), []).append(yt_link)
                            mapped_vid_rows = []
                            for rr in raw_watch_rows:
                                targets = norm_to_vid_links.get(_norm_trend_url(rr["link"]), [])
                                for t_link in targets:
                                    mapped_vid_rows.append({
                                        "link": t_link,
                                        "action": rr["action"],
                                        "created_at_dt": rr["created_at_dt"],
                                    })
                            _, vid_scores, _ = calculate_trending_map(
                                mapped_vid_rows,
                                valid_vid_links,
                                now_utc,
                                half_life_days=TRENDING_HALF_LIFE_DAYS,
                                min_hot_score=MIN_HOT_SCORE,
                            )
                            top_vid_links = set()
                            vid_creator_counts = {}
                            for l, s in sorted(vid_scores.items(), key=lambda kv: kv[1], reverse=True):
                                if s < MIN_HOT_SCORE:
                                    break
                                c_key = vid_creator_by_link.get(l, "")
                                if c_key and vid_creator_counts.get(c_key, 0) >= MAX_PER_CREATOR_TRENDING:
                                    continue
                                top_vid_links.add(l)
                                if c_key:
                                    vid_creator_counts[c_key] = vid_creator_counts.get(c_key, 0) + 1
                                if len(top_vid_links) >= 12:
                                    break
                            vid_score_by_id = {}
                            for v in v_list:
                                vid_id = str(v.get("id") or "").strip()
                                yt_link = f"https://www.youtube.com/shorts/{vid_id}"
                                sc = round(vid_scores.get(yt_link, 0.0), 2)
                                if sc > 0:
                                    v["trending_score"] = sc
                                    v["is_trending"] = yt_link in top_vid_links
                                    vid_score_by_id[vid_id] = (sc, v["is_trending"])
                                else:
                                    v.pop("trending_score", None)
                                    v.pop("is_trending", None)
                            with open("videos.tmp.json", "w", encoding="utf-8") as vf_out:
                                json.dump(v_payload, vf_out, separators=(",", ":"))
                            os.replace("videos.tmp.json", "videos.json")
                            if os.path.exists("videos-initial.json"):
                                with open("videos-initial.json", "r", encoding="utf-8") as vif:
                                    vi_payload = json.load(vif)
                                if isinstance(vi_payload, dict) and isinstance(vi_payload.get("videos"), list):
                                    for v in vi_payload["videos"]:
                                        vid_id = str(v.get("id") or "").strip()
                                        if vid_id in vid_score_by_id:
                                            v["trending_score"], v["is_trending"] = vid_score_by_id[vid_id]
                                        else:
                                            v.pop("trending_score", None)
                                            v.pop("is_trending", None)
                                    with open("videos-initial.tmp.json", "w", encoding="utf-8") as vif_out:
                                        json.dump(vi_payload, vif_out, separators=(",", ":"))
                                    os.replace("videos-initial.tmp.json", "videos-initial.json")
                except Exception as ve:
                    print(f"   [!] Video trending annotation skipped: {ve}", flush=True)

                # Helper to extract clean keywords from a title
                def get_title_keywords(title_str):
                    if not title_str: return set()
                    # Remove parentheticals like "(11g Protein, No Added Sugar)"
                    clean = re.sub(r'\(.*?\)|\[.*?\]', '', title_str.lower())
                    clean = re.sub(r'[^a-z0-9\s]', ' ', clean)
                    stop_words = {
                        'vegan', 'vegetarian', 'plant', 'based', 'wfpb', 'gluten', 'free', 'gf',
                        'easy', 'best', 'healthy', 'simple', 'quick', 'homemade', 'recipe', 'recipes',
                        'the', 'a', 'an', 'and', 'with', 'in', 'for', 'of', 'to', 'no', 'super', 
                        'delicious', 'oil', 'minute', 'minutes', 'pot', 'pan', 'sheet', 'one', 'bowl'
                    }
                    words = set()
                    for w in clean.split():
                        if w not in stop_words and len(w) > 2:
                            # Normalize plurals/stems (e.g. bars -> bar, lasagne -> lasagna)
                            if w.endswith('ies'): w = w[:-3] + 'y'
                            elif w.endswith('es') and not w.endswith('ses'): w = w[:-2]
                            elif w.endswith('s') and not w.endswith('ss'): w = w[:-1]
                            words.add(w)
                    return words

                # Sort candidates by raw score descending (highest score wins)
                sorted_candidates = sorted(
                    [l for l in scores.keys() if l in recipe_title_map],
                    key=lambda l: (
                        scores[l],
                        latest_interaction_time.get(l, datetime.min.replace(tzinfo=timezone.utc))
                    ),
                    reverse=True
                )

                # Pass 1: Select top recipes while deduplicating same-search topic collisions
                # and capping any single blog/creator to MAX_PER_CREATOR_TRENDING slots.
                # Always keep picking until we have at least MIN_TRENDING (7) despite the score floor.
                top_scored = []
                accepted_links = set()
                accepted_creator_counts = {}

                for link in sorted_candidates:
                    if len(top_scored) >= MIN_TRENDING and scores[link] < MIN_HOT_SCORE:
                        break

                    curr_blog = recipe_blog_map.get(link, "")
                    if curr_blog and accepted_creator_counts.get(curr_blog, 0) >= MAX_PER_CREATOR_TRENDING:
                        continue

                    curr_time = latest_interaction_time.get(link)
                    curr_words = get_title_keywords(recipe_title_map.get(link, ""))
                    
                    is_search_duplicate = False
                    for accepted_link in accepted_links:
                        prev_time = latest_interaction_time.get(accepted_link)
                        prev_words = get_title_keywords(recipe_title_map.get(accepted_link, ""))
                        
                        time_diff_hours = abs((curr_time - prev_time).total_seconds()) / 3600.0 if (curr_time and prev_time) else 999.0
                        overlap = curr_words.intersection(prev_words)
                        stem_match = any((len(w1) >= 4 and len(w2) >= 4 and w1[:5] == w2[:5]) for w1 in curr_words for w2 in prev_words)
                        
                        # Condition A: Same browsing session (within 2 hours) + shares at least 1 keyword
                        if time_diff_hours <= 2.0 and (len(overlap) >= 1 or stem_match):
                            is_search_duplicate = True
                            break
                            
                        # Condition B: High topic similarity (shares 2+ keywords), even across sessions
                        if len(overlap) >= 2:
                            is_search_duplicate = True
                            break

                    if is_search_duplicate:
                        continue

                    top_scored.append((link, scores[link]))
                    accepted_links.add(link)
                    if curr_blog:
                        accepted_creator_counts[curr_blog] = accepted_creator_counts.get(curr_blog, 0) + 1

                    if len(top_scored) == MAX_TRENDING:
                        break

                # Pass 2: If topic deduplication left fewer than MIN_TRENDING, backfill with
                # remaining scored candidates (ignoring topic collision) so we reach at least 7.
                if len(top_scored) < MIN_TRENDING:
                    for link in sorted_candidates:
                        if link in accepted_links:
                            continue
                        top_scored.append((link, scores[link]))
                        accepted_links.add(link)
                        if len(top_scored) >= MIN_TRENDING:
                            break

                trending_map = dict(top_scored)
                print(f"   Top {len(trending_map)} trending calculated successfully (from {trending_events_count} events).", flush=True)
        else:
            print(f"   [!] Supabase API error: {res.status_code}", flush=True)
    else:
        print("   [!] SUPABASE_KEY secret not found. Skipping trending calculation.", flush=True)
except Exception as e:
    print(f"   [!] Failed to calculate trending (Failsafe triggered): {e}", flush=True)

# Ultimate Failsafe: Always guarantee at least MIN_TRENDING (7) trending recipes
if len(trending_map) < MIN_TRENDING:
    for recipe in final_pruned_list:
        if recipe['link'] not in trending_map:
            trending_map[recipe['link']] = 0.0
            if len(trending_map) >= MIN_TRENDING:
                break

# Tag recipes with trending status AND their score
for recipe in final_pruned_list:
    score = trending_map.get(recipe['link'])
    if score is not None:
        recipe['is_trending'] = True
        recipe['trending_score'] = round(score, 2)
    else:
        recipe['is_trending'] = False
        recipe['trending_score'] = 0

# Enrich any remaining recipes missing `ing` from titles & attach precomputed bitmasks (m, cz)
enrich_missing_ingredients_from_titles(final_pruned_list)
final_pruned_list = annotate_and_compact_recipes(final_pruned_list, TAXONOMY)

print("Pruning complete. Saving compacted database with precomputed filter bitmasks...", flush=True)

if len(final_pruned_list) > 50:
    temp_file = "data.tmp.json"
    final_file = "data.json"
    
    try:
        with open(temp_file, 'w', encoding='utf-8') as f:
            json.dump(final_pruned_list, f, separators=(',', ':'))
        
        os.replace(temp_file, final_file)
        print(f"✅ Successfully wrote {len(final_pruned_list)} compacted items to {final_file}", flush=True)

        # Write lightweight initial payload (newest 200 + all trending recipes) for fast first paint
        INITIAL_COUNT = 200
        initial_recipes = list(final_pruned_list[:INITIAL_COUNT])
        initial_links = {r['link'] for r in initial_recipes}
        for r in final_pruned_list[INITIAL_COUNT:]:
            if r.get('is_trending') and r['link'] not in initial_links:
                initial_recipes.append(r)
                initial_links.add(r['link'])

        initial_temp = "data-initial.tmp.json"
        initial_final = "data-initial.json"
        with open(initial_temp, 'w', encoding='utf-8') as f:
            json.dump(initial_recipes, f, separators=(',', ':'))
        os.replace(initial_temp, initial_final)
        print(f"✅ Successfully wrote {len(initial_recipes)} items to {initial_final}", flush=True)
        
        inject_static_html(final_pruned_list)
        generate_category_pages(final_pruned_list)
        generate_ingredient_pages(final_pruned_list)
        generate_seasonal_page(final_pruned_list)
        generate_creator_directory(final_pruned_list)
        generate_weekly_digest_page(final_pruned_list)
        generate_sitemap(final_pruned_list)
        generate_llms_txt(final_pruned_list)
        generate_rss_feed(final_pruned_list)
        
    except Exception as e:
        print(f"❌ CRITICAL ERROR writing database: {e}", flush=True)
        if os.path.exists(temp_file):
            os.remove(temp_file)
else:
    print("⚠️ SAFETY ALERT: Database too small (<50 items). Skipping write to prevent data loss.", flush=True)

# 8. Generate Report
total_script_time = time.time() - SCRIPT_START_TIME
total_script_mins = int(total_script_time // 60)
total_script_secs = int(total_script_time % 60)

longest_step_mins = int(longest_step_time // 60)
longest_step_secs = int(longest_step_time % 60)

with open('FEED_HEALTH.md', 'w', encoding='utf-8') as f:
    f.write(f"# Feed Health Report\n")
    f.write(f"**Last Run:** {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n")
    f.write(f"**Total Run Time:** {total_script_mins}m {total_script_secs}s\n")
    f.write(f"**Longest Step:** {longest_step_name} ({longest_step_mins}m {longest_step_secs}s)\n\n")

    total_new_today = sum(stats.get('new', 0) for stats in feed_stats.values())
    total_in_db = len(final_pruned_list)
    all_monitored_names = set(list(feed_stats.keys()) + list(total_counts.keys()))
    total_blogs_monitored = len(all_monitored_names)
    
    active_sources_count = sum(1 for count in total_counts.values() if count >= 5)
    
    total_wfpb = sum(wfpb_counts.values())
    total_easy = sum(easy_counts.values())
    total_budget = sum(budget_counts.values())
    total_gf = sum(gf_counts.values())

    wfpb_percent = int((total_wfpb / total_in_db) * 100) if total_in_db > 0 else 0
    easy_percent = int((total_easy / total_in_db) * 100) if total_in_db > 0 else 0
    budget_percent = int((total_budget / total_in_db) * 100) if total_in_db > 0 else 0
    gf_percent = int((total_gf / total_in_db) * 100) if total_in_db > 0 else 0

    f.write("### 📊 System Summary\n")
    f.write("| Metric | Value | Breakdown |\n")
    f.write("| :--- | :--- | :--- |\n")
    f.write(f"| **Total Database** | {total_in_db} | {total_new_today} new today |\n")
    f.write(f"| **Blogs Monitored** | {total_blogs_monitored} | {len(HTML_SOURCES)} HTML / {len(ALL_FEEDS)} RSS |\n")
    f.write(f"| **Active Sources** | {active_sources_count} | 5+ recipes |\n")
    f.write(f"| **Trending Events** | {trending_events_count} | Total engagement actions in last 60 days |\n")
    f.write(f"| **WFPB / GF** | {total_wfpb} / {total_gf} | {wfpb_percent}% / {gf_percent}% |\n")
    f.write(f"| **Easy / Budget** | {total_easy} / {total_budget} | {easy_percent}% / {budget_percent}% |\n")
    ing_covered = sum(1 for r in final_pruned_list if r.get('ing'))
    ing_percent = round((ing_covered / total_in_db) * 100, 1) if total_in_db > 0 else 0
    f.write(
        f"| **Link & Image Audit** | -{link_audit_stats['pruned_links'] + link_audit_stats['pruned_images']} pruned | "
        f"{link_audit_stats['repaired_images']} images repaired, {link_audit_stats['fixed_links']} links fixed |\n"
    )
    f.write(
        f"| **Ingredient Coverage** | {ing_covered} / {total_in_db} ({ing_percent}%) | "
        f"+{ing_backfill_stats['filled'] + link_audit_stats['harvested_ing']} backfilled today |\n\n"
    )

    f.write("---\n\n")
    
    # NEW TRENDING FORECAST SECTION
    f.write("### 🔥 Trending Algorithm & Forecast (Top 8)\n")
    f.write(f"*Scores use an Exponential Decay with a {TRENDING_HALF_LIFE_DAYS:g}-day half-life (minimum {MIN_TRENDING} recipes). The forecast shows what the points will drop to in exactly 48 hours assuming absolutely zero new user interactions.*  \n\n")
    f.write("| Rank | Recipe Title | Blog | Current Pts | Forecast (in 2 days) |\n")
    f.write("| :--- | :--- | :--- | :--- | :--- |\n")
    
    rank = 1
    # Everything below this 'for' line is cleanly aligned
    for link, score in trending_map.items():
        matched_recipe = next((r for r in final_pruned_list if r['link'] == link), None)
        title = matched_recipe['title'] if matched_recipe else "Unknown Recipe"
        blog = matched_recipe['blog_name'] if matched_recipe else "Unknown Blog"
        forecast_score = score * (0.5 ** (2.0 / TRENDING_HALF_LIFE_DAYS))
        safe_title = title.replace('|', '-').strip()
        
        # This line writes the actual row for each trending recipe
        f.write(f"| {rank} |[{safe_title}]({link}) | {blog} | **{score:.2f}** | *{forecast_score:.2f}* |\n")
        rank += 1

    f.write("\n---\n\n")

    report_rows = []
    for name in all_monitored_names:
        new = feed_stats.get(name, {}).get('new', 0)
        status = feed_stats.get(name, {}).get('status', 'Skipped')
        total = total_counts.get(name, 0)
        latest = latest_dates.get(name, "N/A")
        
        if "Scraped 0" in status or "Parsed 0 items" in status:
            status = "✅ OK" if total > 0 else "❌ Empty"
        
        report_rows.append({
            "name": name, "new": new, "total": total,
            "wfpb": wfpb_counts.get(name, 0), "easy": easy_counts.get(name, 0),
            "budget": budget_counts.get(name, 0), "gf": gf_counts.get(name, 0),
            "latest": latest, "status": status
        })

    # Persistent consecutive-failure & stale-feed alert evaluation
    streak_path = ".feed_streak.json"
    prev_streaks = {}
    if os.path.exists(streak_path):
        try:
            with open(streak_path, "r", encoding="utf-8") as sf:
                prev_streaks = json.load(sf)
        except Exception:
            prev_streaks = {}

    updated_streaks, feed_alerts = evaluate_feed_alerts(
        report_rows,
        streak_state=prev_streaks,
        today_str=datetime.now().strftime("%Y-%m-%d"),
        fail_threshold=3,
        stale_days=180,
    )
    with open(streak_path, "w", encoding="utf-8") as sf:
        json.dump(updated_streaks, sf, indent=2)
    with open("feed_alerts.json", "w", encoding="utf-8") as af:
        json.dump(feed_alerts, af, indent=2)

    if feed_alerts["failing_count"] > 0 or feed_alerts["stale_count"] > 0:
        f.write("### ⚠️ Stale & Failing Feed Alerts\n")
        if feed_alerts["failing_feeds"]:
            f.write(f"**Failing ≥{feed_alerts['fail_threshold']} consecutive runs ({feed_alerts['failing_count']}):**\n\n")
            f.write("| Blog Name | Consecutive Failures | Status | Total Recipes | Latest |\n")
            f.write("| :--- | :---: | :--- | :---: | :--- |\n")
            for al in feed_alerts["failing_feeds"]:
                f.write(f"| {al['name']} | **{al['fail_streak']}** | {al['status']} | {al['total']} | {al['latest']} |\n")
                print(f"::warning title=Failing Feed::{al['name']} failed {al['fail_streak']} consecutive runs ({al['status']})", flush=True)
            f.write("\n")
        if feed_alerts["stale_feeds"]:
            f.write(f"**Dormant / Stale ≥{feed_alerts['stale_days']} days ({feed_alerts['stale_count']}):** ")
            stale_preview = ", ".join(f"{s['name']} ({s['latest']})" for s in feed_alerts["stale_feeds"][:15])
            f.write(stale_preview + ("\n\n" if len(feed_alerts["stale_feeds"]) <= 15 else f", +{len(feed_alerts['stale_feeds']) - 15} more\n\n"))
        f.write("---\n\n")

    f.write("### 📋 Detailed Blog Status (Sorted: 0 Recipes First)\n\n")
    f.write("| Blog Name | New | Total | WFPB | Easy | Budg | GF | Latest | Status |\n")
    f.write("| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n")

    report_rows.sort(key=lambda r: (1 if r['status'] == 'Skipped' else 0, r['total'], r['name']))

    for r in report_rows:
        f.write(f"| {r['name']} | {r['new']} | {r['total']} | {r['wfpb']} | {r['easy']} | {r['budget']} | {r['gf']} | {r['latest']} | {r['status']} |\n")

    f.write("\n---\n*Report generated automatically by searchveg.com Fetcher.*\n")

print(f"Successfully generated FEED_HEALTH.md + feed_alerts.json (failing: {feed_alerts['failing_count']}, stale: {feed_alerts['stale_count']}). Database size: {len(final_pruned_list)}", flush=True)
print("::endgroup::", flush=True)
