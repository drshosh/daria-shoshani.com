#!/usr/bin/env python3
"""
One-time import of the March 2026 catalogue into the /archive system.

Reads the final March 2026 catalogue PDF (prices, locations, images) and the
pricing Word doc (Claude's recommendations + rationale notes), and writes:

    OUT/seed.json
    OUT/images/<key>-<n>.jpg     (resized to max 2000px, JPEG)

Then, in /archive → Import, pick seed.json together with all the images.

Needs: pymupdf, python-docx, pillow (use a throwaway venv, not the repo).

    python3 -m venv /tmp/venv && /tmp/venv/bin/pip install pymupdf python-docx pillow
    /tmp/venv/bin/python tools/import-march.py \
        "archive and catalouge/catalouge_March2026_compressed.pdf" \
        "archive and catalouge/Daria_Shoshani_Pricing_March2026.docx" \
        /tmp/march-import

Price source: the PDF is the catalogue that was actually sent (31 March 2026,
after the Word doc's review), so its price is the published March price.
The Word doc's suggestion is kept in the notes.
"""
import io
import math
import json
import os
import re
import sys

import docx
import fitz
from PIL import Image

BASE_DATE = "2026-03-31"
MAX_SIDE = 2000

# fmt: off
# Each work: key, title, year, category, medium, h, w, d, parts, dims_note,
# framed, location, pdf_price, docx_title (row in the Word table), pages.
# pages: list of (page_number, side) where side is "all", "L" or "R"
# (two works on one slide: left image / right image).
W = [
 # --- works on paper 2025–26 ---
 ("heart-shaped-grills", "Heart Shaped Grills", 2026, "paper", "Graphite and gouache on paper", 29.7, 21, None, 1, None, False, "Vienna", 550, "HEART SHAPED GRILLS", [(3, "all")]),
 ("house-of-caryatids", "House of Caryatids", 2026, "paper", "Gouache on paper", 29.7, 21, None, 1, None, False, "Vienna", 550, "HOUSE OF CARYATIDS", [(4, "all")]),
 ("untitled-2026-gouache-1", "Untitled", 2026, "paper", "Gouache on paper", 29.7, 21, None, 1, None, False, "Vienna", 500, "UNTITLED (Gouache on paper, 2026)", [(5, "L")]),
 ("untitled-2026-gouache-2", "Untitled", 2026, "paper", "Gouache on paper", 29.7, 21, None, 1, None, False, "Vienna", 500, "UNTITLED (Oil on paper, 2026)", [(5, "R")]),
 ("blooming", "Blooming", 2026, "paper", "Ink and gouache on paper", 29.7, 21, None, 1, None, False, "Vienna", 550, "BLOOMING", [(6, "all")]),
 ("fly", "Fly", 2025, "paper", "Graphite on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "FLY", [(7, "all")]),
 ("untitled-2025-graphite-1", "Untitled", 2025, "paper", "Graphite on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "UNTITLED (Graphite, 2025 #1)", [(8, "all")]),
 ("untitled-2025-graphite-2", "Untitled", 2025, "paper", "Graphite on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "UNTITLED (Graphite, 2025 #2)", [(9, "all")]),
 ("hug", "Hug", 2025, "paper", "Oil pastel on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "HUG", [(10, "L")]),
 ("hug-ii", "Hug II", 2025, "paper", "Oil pastel on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "HUG II", [(10, "R")]),
 ("two-ii", "Two II", 2025, "paper", "Oil pastel on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "TWO II", [(11, "L")]),
 ("two", "Two", 2025, "paper", "Oil pastel on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "TWO", [(11, "R")]),
 ("exclamation", "!!!", 2026, "paper", "Mixed media on paper", 70, 50, None, 1, None, True, "Vienna", 850, "!!!", [(12, "all")]),
 ("untitled-2026-charcoal", "Untitled", 2026, "paper", "Charcoal on paper", 70, 50, None, 1, None, True, "Vienna", 750, "UNTITLED (Charcoal, 2026, framed)", [(13, "all")]),
 ("angel-2025", "Angel", 2025, "paper", "Gouache on paper", 29.7, 21, None, 1, None, False, "Vienna", 550, "ANGEL (oil, 2025)", [(14, "L")]),
 ("future", "Future", 2025, "paper", "Gouache on paper", 29.7, 21, None, 1, None, False, "Vienna", 550, "FUTURE", [(14, "R")]),
 ("bedtime", "Bedtime", 2025, "paper", "Oil on paper", 29.7, 21, None, 1, None, False, "Vienna", 550, "BEDTIME", [(15, "L")]),
 ("future-ii", "Future II", 2025, "paper", "Oil on paper", 29.7, 21, None, 1, None, False, "Vienna", 550, "FUTURE II", [(15, "R")]),
 ("kiss", "Kiss", 2025, "paper", "Graphite on paper", 29.7, 21, None, 1, None, False, "Vienna", 550, "KISS", [(16, "all")]),
 ("goodnight", "Goodnight", 2025, "paper", "Oil on paper", 21, 29.7, None, 1, None, False, "Vienna", 550, "GOODNIGHT", [(17, "all")]),
 ("untitled-2025-oil", "Untitled", 2025, "paper", "Oil on paper", 21, 29.7, None, 1, None, False, "Vienna", 550, "UNTITLED (Oil on paper, 2025)", [(18, "all")]),
 ("the-thing", "The Thing", 2025, "paper", "Oil on paper", 21, 29.7, None, 1, None, False, "Vienna", 450, "THE THING", [(19, "all")]),
 # --- textile ---
 ("residence-permit", "Residence Permit", 2025, "textile", "Mixed media on textile", 6, 11, None, 1, None, False, "Vienna", 300, "RESIDENCE PERMIT", [(20, "all")]),
 ("talented-and-unemployed", "Talented and Unemployed", 2025, "textile", "Thread and textile", 21, 14.8, None, 1, None, False, "Vienna", 350, "TALENTED AND UNEMPLOYED", [(21, "all")]),
 ("kisskiss-1", "KissKiss", 2025, "textile", "Thread and textile", 21, 14.8, None, 1, None, False, "Vienna", 350, "KISSKISS #1", [(22, "all")]),
 ("kisskiss-2", "KissKiss", 2025, "textile", "Thread and textile", 21, 14.8, None, 1, None, False, "Vienna", 350, "KISSKISS #2", [(23, "all")]),
 ("hand-flower", "Hand Flower", 2025, "textile", "Thread and textile", 21, 14.8, None, 1, None, False, "Vienna", 350, "HAND FLOWER", [(24, "all")]),
 ("another-song-about-jerusalem", "Another Song About Jerusalem", 2025, "textile", "Mixed media on fabric", 65, 36, 9, 1, None, False, "Vienna", 1400, "ANOTHER SONG ABOUT JERUSALEM", [(25, "all"), (26, "all"), (27, "all"), (28, "all")]),
 ("oy-vey", "Oy Vey", 2025, "sculpture", "Textile, pearls", 40, 60, 30, 1, None, False, "Vienna", 1500, "OY VEY", [(29, "all")]),
 ("friction-inscription", "Friction, Inscription, Engraving, Scraping, Carving, Rubbing", 2025, "sculpture", "Plaster", 175, 100, None, 1, None, False, "Jerusalem", 3800, "FRICTION, INSCRIPTION, ENGRAVING… (CNC plaster)", [(30, "all")]),
 ("tiny-she", "Tiny Paintings; She", 2025, "textile", "Watercolours on textile, stretched", 10, 10, None, 1, None, False, "Vienna", 250, "TINY PAINTINGS; SHE", [(31, "all")]),
 ("tiny-heart-shaped-grills", "Tiny Paintings; Heart Shaped Grills", 2025, "textile", "Mixed media on textile, stretched", 7.5, 5, None, 1, None, False, "Vienna", 200, "TINY PAINTINGS; HEART SHAPED GRILLS", [(32, "L")]),
 ("tiny-keys", "Tiny Paintings; Keys", 2025, "textile", "Ink and graphite on textile, stretched", 7.5, 5, None, 1, None, False, "Vienna", 200, "TINY PAINTINGS; KEYS", [(32, "R")]),
 ("tiny-good-boys", "Tiny Paintings; Good Boys", 2025, "textile", "Watercolours and graphite on textile, stretched", 7.5, 5, None, 1, None, False, "Vienna", 200, "TINY PAINTINGS; GOOD BOYS", [(33, "L")]),
 ("tiny-i-really-miss-my-boyfriend", "Tiny Paintings; I Really Miss My Boyfriend", 2025, "textile", "Ink and graphite on textile, stretched", 7.5, 5, None, 1, None, False, "Vienna", 200, "TINY PAINTINGS; I REALLY MISS MY BOYFRIEND", [(33, "R")]),
 ("tiny-love", "Tiny Paintings; Love", 2025, "textile", "Watercolours and graphite on textile, stretched", 5, 7.5, None, 1, None, False, "Vienna", 200, "TINY PAINTINGS; LOVE", [(34, "L")]),
 ("tiny-google", "Tiny Paintings; Google", 2025, "textile", "Ink and graphite on textile, stretched", 5, 7.5, None, 1, None, False, "Vienna", 200, "TINY PAINTINGS; GOOGLE", [(34, "R")]),
 ("tiny-caterpillar", "Tiny Paintings; Caterpillar", 2025, "textile", "Watercolours and graphite on textile", 5, 12, None, 1, None, False, "Vienna", 210, "TINY PAINTINGS; CATERPILLAR", [(35, "L")]),
 ("tiny-romance", "Tiny Paintings; Romance", 2025, "textile", "Ink and graphite on textile, stretched", 7.5, 5, None, 1, None, False, "Vienna", 200, "TINY PAINTINGS; ROMANCE", [(35, "R")]),
 ("heart-quilt", "<3", 2025, "textile", "Watercolours and graphite on textile", 190, 190, None, 1, None, False, "Vienna", 3800, "<3", [(36, "all"), (37, "all"), (38, "all")]),
 # --- sculpture / installation ---
 ("blame-the-messenger", "Blame the Messenger", 2024, "sculpture", "Papier-mâché, acrylic and textile", 30, 40, 5, 1, "30×40×5 cm each", False, "Vienna", 800, "BLAME THE MESSENGER", [(39, "all")]),
 ("boo", "Boo", 2023, "sculpture", "Papier-mâché, watercolour, fishing wire, silicone glue", 190, 30, 10, 1, None, False, "Vienna", 1500, "BOO", [(40, "all"), (41, "all")]),
 ("girls-like-us-dont-cry", "Girls Like Us Don't Cry", 2025, "installation", "Fish tank, water, black goldfish, wood, metal, cement, polyurethane foam, silicone, textile, nylon wire", None, None, None, 1, "Dimensions variable", False, "Jerusalem", 3800, "GIRLS LIKE US DON'T CRY", [(43, "all"), (44, "all"), (45, "all")]),
 ("jonah-dreaming", "Jonah Dreaming", 2024, "paper", "Graphite on paper", 29.7, 42, None, 1, None, False, "Vienna", 700, "JONAH DREAMING", [(46, "all")]),
 ("noway", "Noway", 2024, "paper", "Ink on paper, paper collage on map", 49, 49, None, 1, None, False, "Vienna", 650, "NOWAY", [(47, "all")]),
 ("a-good-example-of-a-bad-behaviour", "A Good Example of a Bad Behaviour", 2024, "sculpture", "Carrara marble", 33, 36, 13, 1, None, False, "Vienna", 4150, "A GOOD EXAMPLE OF A BAD BEHAVIOUR", [(48, "all"), (49, "all")]),
 ("cave-canem", "Cave Canem", 2024, "sculpture", "Metal wire, paper, glue, varnish, nails", 81, 121, 63, 1, None, False, "Vienna", 1600, "CAVE CANEM", [(50, "all")]),
 ("owl-2024", "Owl", 2024, "sculpture", "Plaster", 30, 95, 30, 1, None, False, "Vienna", 1200, "OWL (plaster, 2024)", [(51, "all")]),
 ("everyday-is-valentines", "Everyday Is Valentines", 2024, "sculpture", "Papier-mâché, fishing wire, silicone glue", 25, 37, 18, 1, None, False, "Vienna", 900, "EVERYDAY IS VALENTINES", [(52, "all"), (53, "all")]),
 ("one-plus-one", "1+1=11", 2023, "sculpture", "Plaster, cement and metal", 76, 13, 13, 1, None, False, "Vienna", 1100, "1+1=11", [(54, "all")]),
 # --- works on paper 2020–24 ---
 ("letters-home", "Letters Home", 2024, "paper", "Graphite on paper", 118.8, 84, None, 1, None, False, "Vienna", 1400, "LETTERS HOME", [(55, "all"), (56, "all")]),
 ("when-you-dont-return-my-love", "When You Don't Return My Love This Is Whose Heart You're Breaking", 2024, "paper", "Paper collage, oil pastel and ink on paper", 29.7, 21, None, 1, None, False, "Jerusalem", 550, "WHEN YOU DON'T RETURN MY LOVE…", [(57, "all")]),
 ("my-heart-is-beating", "My Heart Is Beating Booboombooboom", 2024, "paper", "Oil pastels and graphite on paper", 29.7, 42, None, 1, None, False, "Jerusalem", 600, "MY HEART IS BEATING BOOBOOMBOOM", [(58, "all")]),
 ("goodgood-badbad", "Goodgood Badbad", 2024, "paper", "Oil pastels and graphite on paper", 29.7, 42, None, 1, None, False, "Jerusalem", 600, "GOODGOOD BADBAD", [(59, "all")]),
 ("circulating", "Circulating", 2024, "paper", "Oil pastels and graphite on paper", 21, 29.7, None, 1, None, False, "Jerusalem", 500, "CIRCULATING", [(60, "all")]),
 ("my-cyber-lover", "My Cyber Lover and I Making Cyber Sex in Cyber Space After Having a Cyber Conversation About Our Cyber Feelings", 2023, "paper", "Oil pastels on paper", 29.7, 21, None, 1, None, False, "Vienna", 600, "MY CYBER LOVER AND I…", [(61, "all")]),
 ("i-know", "I Know", 2023, "painting", "Oil paint, ink and markers on canvas", 81, 87.5, None, 1, None, False, "Jerusalem", 1800, "I KNOW", [(62, "all")]),
 ("ebb-and-tie", "This Is the Secret of Ebb and Tie \\ This Is the Secret of the Doctrine of Longing", 2023, "paper", "Markers on paper", 22, 21.5, None, 3, "Triptych: 22×21.05, 25×15, 22×21.5 cm", False, "Vienna", 700, "THIS IS THE SECRET OF EBB AND TIE…", [(63, "all")]),
 ("nesting", "Nesting", 2023, "paper", "Watercolours on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "NESTING", [(64, "all")]),
 ("birdfriend", "Birdfriend", 2023, "sculpture", "Cement tinted with tempera", 49, 22, 19, 1, None, False, "Vienna", 900, "BIRDFREND", [(65, "all")]),
 ("stay-in-touch", "Stay in Touch", 2024, "paper", "Charcoal on paper", 29.7, 21, None, 1, None, False, "Jerusalem", 550, "STAY IN TOUCH", [(66, "all")]),
 ("hand-made", "Hand Made", 2024, "paper", "Charcoal on paper", 118.8, 147, None, 1, None, False, "Jerusalem", 1600, "HAND MADE", [(67, "all")]),
 # --- paintings ---
 ("bound", "Bound", 2023, "painting", "Oil on canvas, stretched", 40, 60, None, 2, "60×80 cm (two panels, 40×60 cm each)", False, "Vienna", 2000, "BOUND", [(68, "all")]),
 ("the-greenest-eye", "The Greenest Eye", 2023, "painting", "Oil and graphite on canvas, not stretched", 88, 54, None, 1, None, False, "Vienna", 1600, "THE GREENEST EYE", [(69, "all")]),
 ("my-fathers-chair", "My Father's Chair", 2023, "painting", "Oil on canvas, not stretched", 120, 59, None, 1, None, False, "Vienna", 1800, "MY FATHER'S CHAIR", [(70, "all")]),
 ("long-distance", "Long Distance", 2023, "paper", "Acrylic on paper", 70, 50, None, 1, None, True, "Jerusalem", 800, "LONG DISTANCE", [(71, "all")]),
 ("stand-still", "Stand Still", 2023, "paper", "Gouache on paper", 29.7, 21, None, 1, None, False, "Jerusalem", 500, "STAND STILL", [(72, "all")]),
 ("no-one", "No One", 2023, "paper", "Graphite on paper", 29.7, 21, None, 1, None, True, "Jerusalem", 550, "NO ONE", [(73, "all")]),
 ("father", "Father", 2023, "paper", "Graphite on paper", 42, 29.7, None, 1, None, False, "Vienna", 600, "FATHER", [(74, "all")]),
 ("facetime", "Facetime", 2023, "paper", "Graphite and ink on paper", 29.7, 42, None, 1, None, False, "Vienna", 600, "FACETIME", [(75, "all")]),
 ("free-fall", "Free Fall", 2023, "painting", "Oil on canvas, not stretched", 48, 59, None, 1, None, False, "Vienna", 1200, "FREE FALL", [(77, "all")]),
 ("time-for-all", "Time for All", 2023, "painting", "Watercolour and ink on canvas, stretched", 100, 100, None, 1, None, False, "Vienna", 2000, "TIME FOR ALL", [(78, "all")]),
 ("birds-for-matan", "Birds for Matan", 2023, "painting", "Watercolours and charcoal on canvas, not stretched", 100, 200, None, 1, None, False, "Vienna", 2500, "BIRDS FOR MATAN", [(79, "all")]),
 ("a-field-of-flowers", "A Field of Flowers", 2024, "paper", "Oil pastels on paper", 50, 70, None, 1, None, True, "Vienna", 800, "A FIELD OF FLOWERS", [(80, "all")]),
 # --- prints ---
 ("lovelovelove", "Lovelovelove", 2023, "print", "Monotype print on tissue paper", 40, 60, None, 1, None, True, "Vienna", 600, "LOVELOVELOOVE (monotype)", [(81, "all")]),
 ("with-this-print-we-hold-hands", "With This Print We Hold Hands", 2023, "print", "Cyanotype print on fabric", 26.5, 22, None, 1, None, False, "Vienna", 400, "WITH THIS PRINT WE HOLD HANDS (cyanotype)", [(82, "L")]),
 ("keys-to-earthly-jerusalem", "Keys to Earthly Jerusalem", 2023, "print", "Cyanotype print on fabric", 35, 29, None, 1, None, False, "Vienna", 400, "KEYS TO EARTHLY JERUSALEM (cyanotype)", [(82, "R")]),
 ("on-my-way", "On My Way", 2023, "print", "Woodcut print on paper", 40, 40, None, 1, None, False, "Vienna", 450, "ON MY WAY (woodcut)", [(83, "all")]),
 ("one-little-star", "One Little Star", 2023, "print", "Woodcut print on paper", 40, 40, None, 1, None, True, "Jerusalem", 500, "ONE LITTLE STAR (woodcut, framed)", [(84, "all")]),
 ("wish", "Wish", 2023, "print", "Woodcut print on paper", 40, 40, None, 1, None, True, "Jerusalem", 450, "WISH (woodcut, framed)", [(85, "all")]),
 ("angel-woodcut", "Angel", 2023, "print", "Woodcut print on paper", 40, 40, None, 1, None, False, "Vienna", 450, "ANGEL (woodcut, 2023)", [(86, "all")]),
 ("owl-woodcut", "Owl", 2023, "print", "Woodcut print on paper", 23, 23, None, 1, None, False, "Vienna", 350, "OWL (woodcut, 2023)", [(87, "all")]),
 ("street", "Street", 2023, "print", "Monotype print on paper", 35, 24, None, 1, None, False, "Vienna", 400, "STREET (monotype)", [(88, "all")]),
 ("cat-lady", "Cat Lady", 2023, "print", "Carborundum print on paper", 29.7, 21, None, 1, None, False, "Vienna", 450, "CAT LADY (carborundum)", [(89, "all")]),
 ("stars", "Stars", 2022, "print", "Monotype print on paper", 55.5, 38, None, 1, None, False, "Vienna", 500, "STARS (monotype)", [(90, "all")]),
 ("everyday-shadow", "Everyday Shadow", 2022, "print", "Monotype print on paper", 49, 34, None, 1, None, False, "Vienna", 450, "EVERYDAY SHADOW (monotype)", [(91, "all")]),
 ("all-the-rivers", "All the Rivers", 2023, "print", "Tetrapak print on paper", 50, 70, None, 1, None, False, "Vienna", 500, "ALL THE RIVERS (tetrapak)", [(92, "all")]),
 ("shiri-drinking-her-tears", "Shiri Drinking Her Tears", 2023, "print", "Tetrapak print on paper", 24, 35, None, 1, None, False, "Vienna", 350, "SHIRI DRINKING HER TEARS (tetrapak)", [(93, "all")]),
 ("huge", "Huge", 2023, "print", "Tetrapak print on paper", 35.5, 50, None, 1, None, True, "Jerusalem", 550, "HUGE (tetrapak, framed)", [(94, "all")]),
 ("i-befriended-the-rats", "I Befriended the Rats in My Roof", 2022, "print", "Monotype print on paper", 16.5, 32, None, 1, None, False, "Vienna", 350, "I BEFRIENDED THE RATS IN MY ROOF (monotype)", [(95, "all")]),
 ("self-portrait-with-scissors", "Self Portrait with Scissors", 2022, "textile", "Charcoal and graphite on fabric", 177, 164, None, 1, None, False, "Jerusalem", 2800, "SELF PORTRAIT WITH SCISSORS", [(96, "all")]),
 ("jerusalem-i-love-you", "Jerusalem I Love You but You're Bringing Me Down", 2022, "painting", "Acrylic and oil pastel on canvas, not stretched", 60, 49, None, 1, None, False, "Vienna", 1100, "JERUSALEM I LOVE YOU BUT YOU'RE BRINGING ME DOWN", [(97, "all")]),
 ("sleep-instruction", "Sleep Instruction", 2021, "painting", "Acrylic on canvas, stretched", 75, 40, None, 1, None, False, "Jerusalem", 850, "SLEEP INSTRUCTION", [(98, "all")]),
 ("window-to-a-dream", "Window to a Dream", 2020, "painting", "Oil on wood", 40, 40, None, 1, None, False, "Jerusalem", 750, "WINDOW TO A DREAM", [(99, "all")]),
 ("empty-chair", "Empty Chair", 2020, "paper", "Gouache on paper", 42, 29.7, None, 1, None, False, "Jerusalem", 400, "EMPTY CHAIR", [(100, "all")]),
 # in the Word doc only, not in the final PDF
 ("memory", "Memory", 2020, "paper", "Gouache on paper", 29.7, 21, None, 1, None, False, None, None, "MEMORY", []),
]
# fmt: on

# Pages carrying a wall text that belongs to a work.
WALL_TEXT = {"another-song-about-jerusalem": 25, "friction-inscription": 30, "heart-quilt": 36,
             "girls-like-us-dont-cry": 43, "long-distance": 71}

# Exhibitions this import can link with certainty (title must match the CV seed).
EXHIBITED = {"girls-like-us-dont-cry": ["Waypoint"]}


def price_num(s):
    m = re.search(r"[\d,]+", s or "")
    return int(m.group(0).replace(",", "")) if m else None


def read_docx(path):
    d = docx.Document(path)
    rows = [[c.text.strip() for c in r.cells] for r in d.tables[0].rows][1:]
    notes = {r[0].strip(): r[2].strip() for r in ([[c.text for c in r.cells] for r in d.tables[1].rows][1:])}
    out = {}
    for r in rows:
        out[r[0]] = {"medium": r[2], "size": r[3], "price": price_num(r[4]), "note": notes.get(r[0], "")}
    return out


def wall_text(page):
    blocks = [b[4].strip() for b in page.get_text("blocks") if len(b[4].strip()) > 160]
    return "\n\n".join(re.sub(r"-\n(?=\w)", "", re.sub(r"\s*\n\s*", "\n", b)).replace("\n", " ") for b in blocks)


def covered(r, later, tol=12):
    """True if rect r lies inside rect `later` (drawn after it, so hidden)."""
    return all(abs(a - b) <= tol or (a > b if i < 2 else a < b) for i, (a, b) in enumerate(zip(r, later)))


def page_images(doc, pno, side):
    """Visible images on a page, left to right, with their rotation in degrees."""
    page = doc[pno - 1]
    pw, ph = page.rect.width, page.rect.height
    infos = [i for i in page.get_image_info(xrefs=True) if i["xref"]]
    seen, items = set(), []
    for k, info in enumerate(infos):
        x0, y0, x1, y1 = info["bbox"]
        if (x1 - x0) * (y1 - y0) < 0.03 * pw * ph or info["xref"] in seen:
            continue
        if any(covered(info["bbox"], o["bbox"]) for o in infos[k + 1:]):
            continue  # hidden under a later image (layout leftovers)
        cx = (x0 + x1) / 2
        if side == "L" and cx >= pw / 2 or side == "R" and cx < pw / 2:
            continue
        a, b = info["transform"][0], info["transform"][1]
        rot = round(math.degrees(math.atan2(b, a)) / 90) * 90 % 360
        seen.add(info["xref"])
        items.append((x0, y0, info["xref"], rot))
    items.sort()
    return [(xref, rot) for _, _, xref, rot in items]


def save_image(doc, xref, rot, path):
    pix = fitz.Pixmap(doc, xref)
    if pix.alpha or pix.n - pix.alpha != 3:
        pix = fitz.Pixmap(fitz.csRGB, pix)
    img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    if rot:
        img = img.rotate(-rot, expand=True)  # PIL rotates counter-clockwise
    img.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    img.save(path, "JPEG", quality=86, optimize=True, progressive=True)
    return img.size


def main(pdf_path, docx_path, out):
    os.makedirs(os.path.join(out, "images"), exist_ok=True)
    doc = fitz.open(pdf_path)
    dx = read_docx(docx_path)
    works, problems = [], []
    for order, (key, title, year, cat, medium, h, w, d, parts, dims_note, framed, loc, pdf_price, dtitle, pages) in enumerate(W):
        drow = dx.get(dtitle)
        if not drow:
            problems.append(f"{key}: no Word row '{dtitle}'")
        images = []
        for pno, side in pages:
            for xref, rot in page_images(doc, pno, side):
                name = f"{key}-{len(images) + 1}.jpg"
                save_image(doc, xref, rot, os.path.join(out, "images", name))
                images.append(name)
        if pages and not images:
            problems.append(f"{key}: no image found on pages {pages}")
        notes = []
        if drow:
            notes.append(f"Word doc (March 2026) suggested €{drow['price']}" if drow["price"] else "Word doc: price TBD")
            if drow["note"]:
                notes.append(drow["note"])
        base = pdf_price if pdf_price is not None else (drow or {}).get("price")
        if pdf_price is None:
            notes.append("Not in the final March PDF — price from the Word doc; please check size, photo and location.")
        works.append({
            "import_key": f"march2026:{key}",
            "title": title, "year": year, "category": cat, "medium": medium,
            "height": h, "width": w, "depth": d, "parts": parts, "dims_note": dims_note,
            "framed": framed, "location": loc,
            "description": wall_text(doc[WALL_TEXT[key] - 1]) if key in WALL_TEXT else None,
            "notes": "\n".join(notes) or None,
            "base_price": base, "base_source": "march2026", "base_date": BASE_DATE,
            "status": "available", "hidden": False, "sort_order": order,
            "images": images, "exhibitions": EXHIBITED.get(key, []),
        })
    seed = {"source": "March 2026 catalogue", "base_date": BASE_DATE, "works": works}
    with open(os.path.join(out, "seed.json"), "w") as f:
        json.dump(seed, f, ensure_ascii=False, indent=1)
    n_img = sum(len(w["images"]) for w in works)
    print(f"{len(works)} works, {n_img} images → {out}")
    unused = set(dx) - {w[13] for w in W}
    for p in problems + [f"Word row not imported: {t}" for t in sorted(unused)]:
        print("  !", p)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
