#!/usr/bin/env python3
"""
Fetches, license-verifies, resizes, and bundles 200 scenic Must-Visit WebP photos
from Wikimedia Commons / Wikipedia APIs strictly under CC0 / Public Domain / CC-BY.

Reads:
  packages/core/src/data/mustVisitManifest.json

Writes:
  apps/web/public/assets/must-visit/<id>.webp       (200 files, ~640px wide, 4KB..120KB)
  apps/web/public/assets/must-visit/attribution.json
  THIRD_PARTY_MEDIA_LICENSES.md

Usage:
  uv run --with pillow --with requests python scripts/fetch-must-visit-photos.py
"""

from __future__ import annotations

import concurrent.futures
import html
import io
import json
import re
import sys
import time
import urllib.parse
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import requests
from PIL import Image, ImageOps, ImageStat

REPO_ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = REPO_ROOT / "packages" / "core" / "src" / "data" / "mustVisitManifest.json"
OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "assets" / "must-visit"
ATTR_PATH = OUT_DIR / "attribution.json"
LICENSES_MD_PATH = REPO_ROOT / "THIRD_PARTY_MEDIA_LICENSES.md"

USER_AGENT = "AtlasSealAssetBuilder/1.0 (https://github.com/suirinx/atlas-seal; offline-archive) python-requests"
EN_WIKI_API = "https://en.wikipedia.org/w/api.php"
ZH_WIKI_API = "https://zh.wikipedia.org/w/api.php"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"

MIN_WEBP_BYTES = 4096
MAX_WEBP_BYTES = 115_000
TARGET_WIDTH = 640

# Reject non-scenic files (maps, diagrams, logos, icons, flags, portraits, signs, historical scans)
REJECT_TITLE_RE = re.compile(
    r"(?:^|\b|_|-)(?:map|locator|location|diagram|logo|flag|coat[_ ]of[_ ]arms|emblem|seal|icon|"
    r"plan|plans|floorplan|blueprint|chart|graph|stamp|postage|coin|banknote|signature|plaque|"
    r"signpost|sign|protectionsign|ticket|brochure|poster|leaflet|menu|portrait|statue[_ ]head|bust|"
    r"schematic|svg|wikivoyage|wikipedia|wikimedia|commons|blank|outline|relief|"
    r"administrative|prefecture[_ ]in|province[_ ]in|in[_ ]china|in[_ ]japan|in[_ ]italy|"
    r"aircraft|fighter|navy|jet|uss[_ ]|cvw-|hawkeye|f-18|f-16|boeing|airbus|airport|kai[_ ]tak|"
    r"painting|woodblock|ukiyo|hokusai|hiroshige|engraving|lithograph|postcard|stereograph|"
    r"manuscript|book[_ ]page|document|certificate|newspaper|text|calligraphy|kanji|hanzi|"
    r"diagram|cross[_ ]section|route[_ ]map|metro[_ ]map|railway[_ ]map|subway|station|"
    r"satellite[_ ]map|topographic|bathymetric|flag[_ ]of|badge|crest|banner|"
    r"iss0\d+|landsat|aster|exhibition|ceramic[_ ]decoration|interior|suspension[_ ]bridge|"
    r"savage|三十年代|四十年代|五十年代)(?:$|\b|_|-|\.)",
    re.IGNORECASE,
)

REJECT_SUBSTR_RE = re.compile(
    r"(?:protectionsign|lauterbrunnenstation|savagetribes|三十年代|四十年代|五十年代|"
    r"power[_ ]plant|beihai[_ ]tunnel|北海坑道|palazzo[_ ]flangini|iss0\d+|landsat|exhibition|"
    r"ceramic[_ ]decoration|suspension[_ ]bridge|kai[_ ]tak)",
    re.IGNORECASE,
)

# Curated Commons queries / categories for spots needing extra targeting to avoid archival/interior/non-scenic hits
CURATED_SPOT_OVERRIDES: dict[str, dict[str, Any]] = {
    "cn-058": {
        "categories": ["Category:Zhanqiao Pier"],
        "queries": ['Zhanqiao Pier Qingdao incategory:"CC-BY-2.0" filetype:bitmap', '青岛栈桥 filetype:bitmap'],
    },
    "cn-068": {
        "categories": ["Category:Heaven Lake", "Category:Changbai Mountains"],
        "queries": ['Heaven Lake Changbai incategory:"CC-BY-2.0" filetype:bitmap', '长白山天池 filetype:bitmap'],
    },
    "cn-082": {
        "categories": ["Category:Wuyuan County, Jiangxi"],
        "queries": ['Wuyuan Jiangxi incategory:"CC-BY-2.0" filetype:bitmap', '婺源 filetype:bitmap'],
    },
    "cn-093": {
        "categories": [],
        "queries": ['朝霞 银滩 北部湾 filetype:bitmap', '在北海银滩太阳刚升起的时候 filetype:bitmap'],
    },
    "cn-094": {
        "categories": ["Category:Victoria Harbour"],
        "queries": ['Victoria Harbour Hong Kong night incategory:"CC-BY-2.0" filetype:bitmap'],
    },
    "cn-099": {
        "categories": [],
        "queries": ['Sun Moon Lake Taiwan incategory:"CC-BY-2.0" filetype:bitmap', '日月潭 incategory:"CC-BY-2.0" filetype:bitmap', 'Sun Moon Lake incategory:"CC-BY-3.0" filetype:bitmap'],
    },
    "world-009": {
        "categories": ["Category:Wat Arun"],
        "queries": ['Wat Arun Bangkok river incategory:"CC-BY-2.0" filetype:bitmap'],
    },
    "world-025": {
        "categories": ["Category:Eiffel Tower"],
        "queries": ['Eiffel Tower Paris incategory:"CC-BY-2.0" filetype:bitmap'],
    },
    "world-028": {
        "categories": [],
        "queries": ['Grand Canal Venice Italy incategory:"CC-BY-2.0" filetype:bitmap', 'Canal Grande Venezia incategory:"CC-BY-2.0" filetype:bitmap'],
    },
    "world-039": {
        "categories": [],
        "queries": ['Lauterbrunnen valley waterfall incategory:"CC-BY-2.0" filetype:bitmap', 'Staubbach Falls Lauterbrunnen incategory:"CC-BY-2.0" filetype:bitmap'],
    },
    "world-044": {
        "categories": ["Category:Hungarian Parliament Building"],
        "queries": ['Hungarian Parliament Building Danube incategory:"CC-BY-2.0" filetype:bitmap'],
    },
    "world-066": {
        "categories": [],
        "queries": ['Horseshoe Falls Niagara incategory:"CC-BY-2.0" filetype:bitmap', 'Niagara Falls mist incategory:"CC-BY-2.0" filetype:bitmap'],
    },
    "world-079": {
        "categories": [],
        "queries": ['Ahu Tongariki Moai incategory:"CC-BY-2.0" filetype:bitmap', 'Rano Raraku Moai incategory:"CC-BY-2.0" filetype:bitmap'],
    },
}

OLD_YEAR_RE = re.compile(r"\b(17\d\d|18\d\d|19[0-6]\d)\b")
HTML_TAG_RE = re.compile(r"<[^>]+>")
WHITESPACE_RE = re.compile(r"\s+")

# Strict license matchers
FORBIDDEN_LICENSE_RE = re.compile(
    r"(?:\bnc\b|by-nc|non-?commercial|\bnd\b|by-nd|no-?deriv|\bsa\b|by-sa|share-?alike|"
    r"fair\s*use|all\s*rights\s*reserved|non-?free|gfdl|gnu\s+free|\bfal\b|\bgpl\b|"
    r"copyrighted|unknown|no\s+license|restricted)",
    re.IGNORECASE,
)
CC0_RE = re.compile(r"(?:^|\b)(?:cc0|cc-zero|cc\s*0)(?:\b|$)|publicdomain/zero", re.IGNORECASE)
PD_RE = re.compile(
    r"(?:^|\b)(?:public\s*domain|pd(?:-old|-self|-us|-usgov|-author|-china|-art|-ineligible|-nasa)?|cc-pd-mark|no\s+restrictions)(?:\b|$)|publicdomain/mark",
    re.IGNORECASE,
)
CC_BY_RE = re.compile(
    r"(?:cc[\s-]*by[\s-]*(1\.0|2\.0|2\.5|3\.0|4\.0)(?!\s*[-/]?\s*(?:sa|nc|nd))|creativecommons\.org/licenses/by/(1\.0|2\.0|2\.5|3\.0|4\.0)(?:/|$))",
    re.IGNORECASE,
)


@dataclass
class Spot:
    id: str
    group: str
    name_zh: str
    name_en: str
    wiki_title: str
    photo_file: str
    region: str = ""
    country: str = ""


@dataclass
class Candidate:
    file_title: str
    thumb_url: str
    orig_url: str
    source_url: str
    title: str
    author: str
    license_name: str
    license_url: str
    width: int
    height: int
    mime: str
    score: float


def make_session() -> requests.Session:
    s = requests.Session()
    s.headers.update({"User-Agent": USER_AGENT, "Accept": "application/json"})
    adapter = requests.adapters.HTTPAdapter(pool_connections=16, pool_maxsize=16)
    s.mount("https://", adapter)
    s.mount("http://", adapter)
    return s


def clean_html_text(val: Any) -> str:
    if not val:
        return ""
    text = HTML_TAG_RE.sub(" ", str(val))
    text = html.unescape(text)
    # Strip Wikidata multilingual label QS:Lxx,"..." artifacts if present
    m_qs = re.search(r'label\s+QS:Len,"([^"]+)"', text)
    if m_qs:
        text = m_qs.group(1)
    text = WHITESPACE_RE.sub(" ", text).strip()
    # Keep concise and readable
    if len(text) > 180:
        text = text[:177].rstrip() + "..."
    return text


def api_get(session: requests.Session, url: str, params: dict[str, Any], retries: int = 5) -> dict[str, Any]:
    for attempt in range(retries):
        try:
            resp = session.get(url, params=params, timeout=25)
            if resp.status_code in (429, 500, 502, 503, 504):
                wait = float(resp.headers.get("Retry-After", 1.5 * (attempt + 1)))
                time.sleep(min(wait, 12.0))
                continue
            resp.raise_for_status()
            data = resp.json()
            err = data.get("error")
            if err and err.get("code") in ("cirrussearch-too-busy-error", "maxlag", "ratelimited"):
                time.sleep(1.2 * (attempt + 1))
                continue
            return data
        except Exception:
            if attempt == retries - 1:
                return {}
            time.sleep(1.0 * (attempt + 1))
    return {}


def classify_strict_license(extmeta: dict[str, Any]) -> tuple[str, str, int] | None:
    """
    Returns (normalized_license_name, license_url, license_tier_bonus) ONLY if verified
    strictly CC0, Public Domain, or CC-BY (NO NC, NO ND, NO SA, NO Fair Use, NO Copyrighted).
    """
    non_free = str(extmeta.get("NonFree", {}).get("value", "")).strip().lower()
    if non_free in ("true", "1", "yes"):
        return None

    short = clean_html_text(extmeta.get("LicenseShortName", {}).get("value", ""))
    usage = clean_html_text(extmeta.get("UsageTerms", {}).get("value", ""))
    lic_url = str(extmeta.get("LicenseUrl", {}).get("value", "")).strip()
    combined = f"{short} | {usage} | {lic_url}"

    if not short and not usage and not lic_url:
        return None

    # First check hard rejections across all license metadata fields
    if FORBIDDEN_LICENSE_RE.search(combined):
        return None

    # 1. CC0
    if CC0_RE.search(short) or CC0_RE.search(lic_url) or CC0_RE.search(usage):
        return ("CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/", 16)

    # 2. CC-BY (1.0 / 2.0 / 2.5 / 3.0 / 4.0) — strictly NO SA/NC/ND
    m_by = CC_BY_RE.search(short) or CC_BY_RE.search(lic_url)
    if m_by:
        ver = m_by.group(1) or m_by.group(2)
        return (f"CC BY {ver}", f"https://creativecommons.org/licenses/by/{ver}/", 14)

    # 3. Public Domain
    if PD_RE.search(short) or PD_RE.search(usage) or PD_RE.search(lic_url):
        norm_url = lic_url if lic_url.startswith("http") else "https://creativecommons.org/publicdomain/mark/1.0/"
        return ("Public Domain", norm_url, 7)

    return None


def is_valid_webp_file(path: Path) -> bool:
    if not path.exists():
        return False
    size = path.stat().st_size
    if size < MIN_WEBP_BYTES or size > MAX_WEBP_BYTES:
        return False
    head = path.read_bytes()[:12]
    return head[:4] == b"RIFF" and head[8:12] == b"WEBP"


def score_image_candidate(
    page: dict[str, Any],
    origin_bonus: float,
    spot: Spot,
) -> Candidate | None:
    file_title = page.get("title", "")
    if not file_title.startswith("File:"):
        return None
    if REJECT_TITLE_RE.search(file_title) or REJECT_SUBSTR_RE.search(file_title):
        return None

    ii_list = page.get("imageinfo")
    if not ii_list:
        return None
    ii = ii_list[0]
    mime = str(ii.get("mime", "")).lower()
    if mime not in ("image/jpeg", "image/jpg", "image/webp", "image/png"):
        return None

    width = int(ii.get("width") or 0)
    height = int(ii.get("height") or 0)
    if width < 520 or height < 320:
        return None

    aspect = width / max(height, 1)
    if aspect < 0.72 or aspect > 2.85:
        return None

    extmeta = ii.get("extmetadata") or {}
    lic = classify_strict_license(extmeta)
    if lic is None:
        return None
    lic_name, lic_url, lic_bonus = lic

    # Reject paintings / illustrations / maps hidden in Categories or Description
    cats = clean_html_text(extmeta.get("Categories", {}).get("value", "")).lower()
    if any(
        bad in cats
        for bad in (
            "maps of",
            "locator maps",
            "logos",
            "coats of arms",
            "flags of",
            "paintings of",
            "drawings of",
            "woodblock",
            "ukiyo-e",
            "postcards",
            "stamps of",
            "black and white photographs",
            "monochrome photographs",
            "historical photographs",
            "19th-century photographs",
            "aircraft",
            "military",
            "maps",
            "diagrams",
        )
    ):
        return None

    thumb_url = ii.get("thumburl") or ii.get("url")
    orig_url = ii.get("url") or thumb_url
    if not thumb_url:
        return None

    source_url = ii.get("descriptionurl") or (
        "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(file_title.replace(" ", "_"))
    )

    author = clean_html_text(extmeta.get("Artist", {}).get("value", ""))
    if not author:
        author = clean_html_text(extmeta.get("Credit", {}).get("value", ""))
    if not author:
        author = "Wikimedia Commons Contributor"

    obj_name = clean_html_text(extmeta.get("ObjectName", {}).get("value", ""))
    title = obj_name if (obj_name and len(obj_name) >= 4) else file_title.removeprefix("File:").rsplit(".", 1)[0].replace("_", " ")

    score = origin_bonus + lic_bonus
    # JPEG strongly preferred over PNG for photographs
    score += 18 if mime in ("image/jpeg", "image/jpg") else -12
    # Landscape framing sweet spot
    if 1.25 <= aspect <= 1.90:
        score += 24
    elif 1.05 <= aspect <= 2.35:
        score += 10
    else:
        score -= 14

    # High resolution preference
    if width >= 1600:
        score += 14
    elif width >= 900:
        score += 8

    # Penalize old/archival filenames
    if OLD_YEAR_RE.search(file_title):
        score -= 35

    # Token relevance boost from spot English/Chinese name
    low_title = file_title.lower()
    tokens = [t.lower() for t in re.split(r"[^A-Za-z0-9]+", f"{spot.name_en} {spot.wiki_title}") if len(t) >= 4]
    matched_tokens = sum(1 for t in set(tokens) if t in low_title)
    score += min(matched_tokens * 6, 18)
    if spot.name_zh and spot.name_zh in file_title:
        score += 12

    # Scenic keywords boost
    if any(k in low_title for k in ("view", "panorama", "sunset", "sunrise", "scenery", "landscape", "aerial", "night", "lake", "mountain", "temple", "palace", "tower", "bridge", "coast")):
        score += 5

    return Candidate(
        file_title=file_title,
        thumb_url=thumb_url,
        orig_url=orig_url,
        source_url=source_url,
        title=title,
        author=author,
        license_name=lic_name,
        license_url=lic_url,
        width=width,
        height=height,
        mime=mime,
        score=score,
    )


def fetch_commons_imageinfo_batch(session: requests.Session, file_titles: list[str]) -> dict[str, dict[str, Any]]:
    """Batch fetch imageinfo + extmetadata from Wikimedia Commons (up to 40 files per request)."""
    results: dict[str, dict[str, Any]] = {}
    unique = list(dict.fromkeys(t for t in file_titles if t and t.startswith("File:") and not REJECT_TITLE_RE.search(t)))
    for i in range(0, len(unique), 35):
        chunk = unique[i : i + 35]
        data = api_get(
            session,
            COMMONS_API,
            {
                "action": "query",
                "format": "json",
                "titles": "|".join(chunk),
                "redirects": 1,
                "prop": "imageinfo",
                "iiprop": "url|size|mime|extmetadata",
                "iiurlwidth": 800,
            },
        )
        pages = data.get("query", {}).get("pages", {})
        for p in pages.values():
            if "missing" not in p and p.get("imageinfo"):
                results[p["title"]] = p
    return results


def fetch_wikipedia_batch(
    session: requests.Session,
    wiki_api: str,
    titles: list[str],
) -> tuple[dict[str, list[str]], dict[str, str], dict[str, str]]:
    """
    Batch query Wikipedia for pageimages, article images, and Wikidata QIDs.
    Returns (title -> [File:...], title -> lead File:..., title -> wikibase_item QID).
    """
    title_to_files: dict[str, list[str]] = {}
    title_to_lead: dict[str, str] = {}
    title_to_qid: dict[str, str] = {}

    for i in range(0, len(titles), 15):
        chunk = titles[i : i + 15]
        data = api_get(
            session,
            wiki_api,
            {
                "action": "query",
                "format": "json",
                "titles": "|".join(chunk),
                "redirects": 1,
                "prop": "pageimages|pageprops|images",
                "piprop": "name",
                "ppprop": "wikibase_item",
                "imlimit": "max",
            },
        )
        q = data.get("query", {})
        # Build normalization + redirect reverse maps so callers can look up by original input title
        norm_map = {n["from"]: n["to"] for n in q.get("normalized", [])}
        redir_map = {r["from"]: r["to"] for r in q.get("redirects", [])}

        def resolve(t: str) -> str:
            t = norm_map.get(t, t)
            seen = set()
            while t in redir_map and t not in seen:
                seen.add(t)
                t = redir_map[t]
            return t

        page_by_title: dict[str, dict[str, Any]] = {}
        for p in q.get("pages", {}).values():
            if "missing" not in p:
                page_by_title[p["title"]] = p

        for orig in chunk:
            resolved = resolve(orig)
            p = page_by_title.get(resolved)
            if not p:
                continue
            files: list[str] = []
            lead = p.get("pageimage")
            if lead:
                lead_title = f"File:{lead}" if not lead.startswith("File:") else lead
                title_to_lead[orig] = lead_title
                files.append(lead_title)
            for im in p.get("images", []):
                ft = im.get("title", "")
                if ft.startswith("File:") and not REJECT_TITLE_RE.search(ft):
                    files.append(ft)
            title_to_files[orig] = list(dict.fromkeys(files))
            qid = p.get("pageprops", {}).get("wikibase_item")
            if qid:
                title_to_qid[orig] = qid

    return title_to_files, title_to_lead, title_to_qid


def fetch_wikidata_commons_categories(session: requests.Session, qids: list[str]) -> dict[str, str]:
    """Batch query Wikidata P373 (Commons category) for up to 50 QIDs per request."""
    qid_to_cat: dict[str, str] = {}
    unique = list(dict.fromkeys(q for q in qids if q))
    for i in range(0, len(unique), 45):
        chunk = unique[i : i + 45]
        data = api_get(
            session,
            WIKIDATA_API,
            {
                "action": "wbgetentities",
                "format": "json",
                "ids": "|".join(chunk),
                "props": "claims",
            },
        )
        for qid, ent in data.get("entities", {}).items():
            p373 = ent.get("claims", {}).get("P373", [])
            if p373:
                val = p373[0].get("mainsnak", {}).get("datavalue", {}).get("value")
                if isinstance(val, str) and val.strip():
                    qid_to_cat[qid] = f"Category:{val.strip()}"
    return qid_to_cat


def fetch_category_candidates(session: requests.Session, category_title: str, spot: Spot, limit: int = 50) -> list[Candidate]:
    """SQL-indexed Commons category scan (zero CirrusSearch load!)."""
    data = api_get(
        session,
        COMMONS_API,
        {
            "action": "query",
            "format": "json",
            "generator": "categorymembers",
            "gcmtitle": category_title,
            "gcmtype": "file",
            "gcmlimit": limit,
            "prop": "imageinfo",
            "iiprop": "url|size|mime|extmetadata",
            "iiurlwidth": 800,
        },
    )
    out: list[Candidate] = []
    for p in data.get("query", {}).get("pages", {}).values():
        cand = score_image_candidate(p, origin_bonus=18.0, spot=spot)
        if cand:
            out.append(cand)
    out.sort(key=lambda c: c.score, reverse=True)
    return out


def fetch_cirrus_candidates(session: requests.Session, queries: list[str], spot: Spot) -> list[Candidate]:
    """Fallback Commons search specifically targeting CC0 / CC-BY photography."""
    cands: list[Candidate] = []
    seen: set[str] = set()
    for q in queries:
        data = api_get(
            session,
            COMMONS_API,
            {
                "action": "query",
                "format": "json",
                "generator": "search",
                "gsrnamespace": 6,
                "gsrlimit": 25,
                "gsrsearch": q,
                "prop": "imageinfo",
                "iiprop": "url|size|mime|extmetadata",
                "iiurlwidth": 800,
            },
            retries=5,
        )
        for p in data.get("query", {}).get("pages", {}).values():
            ft = p.get("title", "")
            if ft in seen:
                continue
            seen.add(ft)
            cand = score_image_candidate(p, origin_bonus=10.0, spot=spot)
            if cand:
                cands.append(cand)
        if any(c.score >= 45 for c in cands):
            break
        time.sleep(0.35)
    cands.sort(key=lambda c: c.score, reverse=True)
    return cands


def is_grayscale_image(img: Image.Image) -> bool:
    """Detect monochrome/B&W archival photos via HSV saturation."""
    small = img.convert("RGB").resize((64, 64), Image.Resampling.BILINEAR)
    hsv = small.convert("HSV")
    sat_mean = ImageStat.Stat(hsv).mean[1]
    return sat_mean < 14.0


def download_and_encode_webp(session: requests.Session, cand: Candidate, out_path: Path, reject_bw: bool = True) -> tuple[bool, int]:
    """Download image, crop/resize cleanly to 640px wide, encode WebP within 4KB..115KB."""
    urls = [cand.thumb_url]
    if cand.orig_url and cand.orig_url != cand.thumb_url:
        urls.append(cand.orig_url)

    raw_bytes: bytes | None = None
    for url in urls:
        for attempt in range(4):
            try:
                r = session.get(url, timeout=30)
                if r.status_code in (429, 500, 502, 503, 504):
                    wait = float(r.headers.get("Retry-After", 1.5 * (attempt + 1)))
                    time.sleep(min(wait, 10.0))
                    continue
                if r.status_code == 200 and len(r.content) > 2000:
                    raw_bytes = r.content
                    break
                break
            except Exception:
                time.sleep(1.0 * (attempt + 1))
        if raw_bytes:
            break

    if not raw_bytes:
        return (False, 0)

    try:
        img = Image.open(io.BytesIO(raw_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except Exception:
        return (False, 0)

    if reject_bw and is_grayscale_image(img):
        return (False, 0)

    w, h = img.size
    if w < 360 or h < 220:
        return (False, 0)

    # Gently center-crop extreme aspect ratios into clean editorial card bounds [1.25, 1.85]
    aspect = w / h
    if aspect < 1.25:
        target_h = int(round(w / 1.25))
        top = max(0, (h - target_h) // 2)
        img = img.crop((0, top, w, top + target_h))
    elif aspect > 1.85:
        target_w = int(round(h * 1.85))
        left = max(0, (w - target_w) // 2)
        img = img.crop((left, 0, left + target_w, h))

    cw, ch = img.size
    out_h = max(320, int(round(ch * (TARGET_WIDTH / cw))))
    resized = img.resize((TARGET_WIDTH, out_h), Image.Resampling.LANCZOS)

    # Encode WebP with adaptive quality to stay cleanly within 4KB..115KB
    best_data: bytes | None = None
    for quality in (80, 74, 68, 60, 52, 86, 92):
        buf = io.BytesIO()
        resized.save(buf, format="WEBP", quality=quality, method=5)
        data = buf.getvalue()
        if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
            continue
        if MIN_WEBP_BYTES <= len(data) <= MAX_WEBP_BYTES:
            best_data = data
            break
        if best_data is None or abs(len(data) - 42_000) < abs(len(best_data) - 42_000):
            best_data = data

    if not best_data or not (MIN_WEBP_BYTES <= len(best_data) <= MAX_WEBP_BYTES):
        return (False, 0)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(best_data)
    return (True, len(best_data))


def load_manifest() -> list[Spot]:
    if not MANIFEST_PATH.exists():
        raise FileNotFoundError(f"Manifest not found: {MANIFEST_PATH}")
    raw = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    items = raw if isinstance(raw, list) else raw.get("items") or raw.get("spots") or []
    spots: list[Spot] = []
    for it in items:
        sid = str(it["id"]).strip()
        photo_file = str(it.get("photoFile") or f"{sid}.webp").strip()
        if "/" in photo_file:
            photo_file = photo_file.rsplit("/", 1)[-1]
        spots.append(
            Spot(
                id=sid,
                group=str(it.get("group") or ("china" if sid.startswith("cn-") else "world")),
                name_zh=str(it.get("nameZh") or it.get("name_zh") or ""),
                name_en=str(it.get("nameEn") or it.get("name_en") or ""),
                wiki_title=str(it.get("wikiTitle") or it.get("wiki_title") or it.get("nameEn") or ""),
                photo_file=photo_file,
                region=str(it.get("region") or it.get("province") or ""),
                country=str(it.get("country") or ""),
            )
        )
    return spots


def write_licenses_markdown(spots: list[Spot], attribution: dict[str, dict[str, str]]) -> None:
    counts: dict[str, int] = {}
    for entry in attribution.values():
        lic = entry.get("license", "Unknown")
        counts[lic] = counts.get(lic, 0) + 1

    lines = [
        "# Third-Party Media & Open Data Licenses — AtlasSeal",
        "",
        "All bundled Must-Visit scenic photography, offline geographic boundaries, and offline OCR models",
        "included in **星篆 · AtlasSeal** are sourced exclusively from verified permissive open licenses",
        "(**CC0 1.0**, **Public Domain**, **CC BY 1.0/2.0/2.5/3.0/4.0**, **ISC**, and **Apache-2.0**).",
        "",
        "## Bundled Open Data & OCR Models",
        "",
        "| Asset | Path | License | Upstream Source |",
        "| :--- | :--- | :--- | :--- |",
        "| Natural Earth / World Atlas TopoJSON (110m) | `apps/web/public/geo/world-110m.json` | ISC / Public Domain (Natural Earth) | https://github.com/topojson/world-atlas |",
        "| Tesseract.js v7 Worker & Core WASM | `apps/web/public/ocr/` | Apache-2.0 | https://github.com/naptha/tesseract.js |",
        "| Tesseract Fast English Traineddata (`eng.traineddata.gz`) | `apps/web/public/ocr/eng.traineddata.gz` | Apache-2.0 | https://github.com/tesseract-ocr/tessdata_fast |",
        "",
        "## Must-Visit 200 Scenic Photography License Summary",
        "",
        f"- **Total Verified Photos**: {len(attribution)} / {len(spots)}",
    ]
    for lic, cnt in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])):
        lines.append(f"- **{lic}**: {cnt}")

    lines.extend(
        [
            "",
            "## Full Attribution Table (200 Must-Visit Spots)",
            "",
            "| ID | Spot (ZH / EN) | File | Title | Author | License | Source |",
            "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
        ]
    )

    def md_esc(s: str) -> str:
        return s.replace("|", "\\|").replace("\n", " ").replace("\r", " ").strip()

    for spot in spots:
        entry = attribution.get(spot.id)
        if not entry:
            continue
        spot_label = f"{spot.name_zh} / {spot.name_en}" if spot.name_zh else spot.name_en
        lic_link = f"[{md_esc(entry['license'])}]({entry['licenseUrl']})" if entry.get("licenseUrl") else md_esc(entry["license"])
        src_link = f"[Wikimedia Commons]({entry['sourceUrl']})"
        lines.append(
            f"| `{spot.id}` | {md_esc(spot_label)} | `{entry['file']}` | {md_esc(entry['title'])} | "
            f"{md_esc(entry['author'])} | {lic_link} | {src_link} |"
        )

    LICENSES_MD_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    spots = load_manifest()
    print(f"[fetch-photos] Loaded {len(spots)} Must-Visit spots from {MANIFEST_PATH.relative_to(REPO_ROOT)}")

    # Resume cleanly from existing valid attribution + webp files
    attribution: dict[str, dict[str, str]] = {}
    if ATTR_PATH.exists():
        try:
            existing_attr = json.loads(ATTR_PATH.read_text(encoding="utf-8"))
            for spot in spots:
                entry = existing_attr.get(spot.id)
                if entry and is_valid_webp_file(OUT_DIR / spot.photo_file):
                    # Verify stored license still satisfies strict policy
                    if not FORBIDDEN_LICENSE_RE.search(f"{entry.get('license','')} {entry.get('licenseUrl','')}"):
                        attribution[spot.id] = entry
        except Exception:
            pass

    pending = [s for s in spots if s.id not in attribution]
    print(f"[fetch-photos] Already cached & verified: {len(attribution)}, remaining: {len(pending)}")

    if pending:
        session = make_session()

        # STAGE 1: Batch fetch English & Chinese Wikipedia images + Wikidata QIDs
        print("[fetch-photos] Stage 1: Batch querying Wikipedia articles & Wikidata Commons categories...")
        en_titles = [s.wiki_title for s in pending if s.wiki_title]
        en_files, en_leads, en_qids = fetch_wikipedia_batch(session, EN_WIKI_API, en_titles)

        zh_titles = [s.name_zh for s in pending if s.name_zh]
        zh_files, zh_leads, zh_qids = fetch_wikipedia_batch(session, ZH_WIKI_API, zh_titles)

        all_qids = list(en_qids.values()) + list(zh_qids.values())
        qid_to_cat = fetch_wikidata_commons_categories(session, all_qids)
        print(f"[fetch-photos] Resolved {len(en_files)} EN wiki, {len(zh_files)} ZH wiki, {len(qid_to_cat)} Commons categories")

        # Collect all article File: titles and batch-fetch Commons imageinfo in one pass
        all_article_files: list[str] = []
        for s in pending:
            all_article_files.extend(en_files.get(s.wiki_title, []))
            all_article_files.extend(zh_files.get(s.name_zh, []))
        print(f"[fetch-photos] Batch fetching Commons imageinfo for {len(set(all_article_files))} article files...")
        article_info = fetch_commons_imageinfo_batch(session, all_article_files)

        # Build ranked candidate pools from Stage 1
        candidates_by_id: dict[str, list[Candidate]] = {}
        for s in pending:
            seen_f: set[str] = set()
            pool: list[Candidate] = []
            # If curated override explicitly leaves categories empty, go directly to curated search queries
            override = CURATED_SPOT_OVERRIDES.get(s.id)
            if override is not None and len(override.get("categories", [])) == 0:
                candidates_by_id[s.id] = []
                continue
            lead_set = {en_leads.get(s.wiki_title, ""), zh_leads.get(s.name_zh, "")}
            for ft in en_files.get(s.wiki_title, []) + zh_files.get(s.name_zh, []):
                if ft in seen_f:
                    continue
                seen_f.add(ft)
                p = article_info.get(ft)
                if not p:
                    continue
                bonus = 34.0 if ft in lead_set else 24.0
                cand = score_image_candidate(p, origin_bonus=bonus, spot=s)
                if cand:
                    pool.append(cand)
            pool.sort(key=lambda c: c.score, reverse=True)
            candidates_by_id[s.id] = pool

        stage1_ready = sum(1 for s in pending if candidates_by_id[s.id])
        print(f"[fetch-photos] Stage 1 strict CC0/PD/CC-BY hits: {stage1_ready}/{len(pending)}")

        # STAGE 2: For spots without a strong Stage 1 hit, scan their SQL-indexed Wikimedia Commons Category
        need_cat = [s for s in pending if not candidates_by_id[s.id] or candidates_by_id[s.id][0].score < 48]
        if need_cat:
            print(f"[fetch-photos] Stage 2: Scanning Commons categories for {len(need_cat)} spots...")

            def scan_cat(spot: Spot) -> tuple[str, list[Candidate]]:
                s_sess = make_session()
                qid = en_qids.get(spot.wiki_title) or zh_qids.get(spot.name_zh)
                cats_to_try: list[str] = []
                override = CURATED_SPOT_OVERRIDES.get(spot.id)
                if override is not None:
                    if len(override.get("categories", [])) == 0:
                        return spot.id, []
                    cats_to_try.extend(override["categories"])
                if qid and qid in qid_to_cat:
                    cats_to_try.append(qid_to_cat[qid])
                if spot.wiki_title:
                    cats_to_try.append(f"Category:{spot.wiki_title}")
                if spot.name_en and spot.name_en != spot.wiki_title:
                    cats_to_try.append(f"Category:{spot.name_en}")
                found: list[Candidate] = []
                for cat in dict.fromkeys(cats_to_try):
                    cands = fetch_category_candidates(s_sess, cat, spot, limit=50)
                    if cands:
                        found.extend(cands)
                        if found[0].score >= 48:
                            break
                return spot.id, found

            with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
                for sid, cands in ex.map(scan_cat, need_cat):
                    if cands:
                        merged = {c.file_title: c for c in candidates_by_id[sid] + cands}
                        candidates_by_id[sid] = sorted(merged.values(), key=lambda c: c.score, reverse=True)

            stage2_ready = sum(1 for s in pending if candidates_by_id[s.id])
            print(f"[fetch-photos] After Stage 2 strict CC0/PD/CC-BY hits: {stage2_ready}/{len(pending)}")

        # STAGE 3: Download & encode WebP for all spots that already have candidates;
        # run CirrusSearch fallback for any spot with 0 candidates or whose candidates all failed download/color check.
        def try_download_spot(spot: Spot, cands: list[Candidate], reject_bw: bool = True) -> dict[str, str] | None:
            s_sess = make_session()
            out_path = OUT_DIR / spot.photo_file
            for cand in cands[:6]:
                ok, nbytes = download_and_encode_webp(s_sess, cand, out_path, reject_bw=reject_bw)
                if ok:
                    return {
                        "file": f"assets/must-visit/{spot.photo_file}",
                        "title": cand.title,
                        "author": cand.author,
                        "license": cand.license_name,
                        "licenseUrl": cand.license_url,
                        "sourceUrl": cand.source_url,
                    }
            return None

        ready_to_dl = [s for s in pending if candidates_by_id[s.id]]
        print(f"[fetch-photos] Downloading & encoding WebP for {len(ready_to_dl)} ready spots...")

        def dl_worker(spot: Spot) -> tuple[Spot, dict[str, str] | None]:
            return spot, try_download_spot(spot, candidates_by_id[spot.id], reject_bw=True)

        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            done_count = 0
            for spot, entry in ex.map(dl_worker, ready_to_dl):
                done_count += 1
                if entry:
                    attribution[spot.id] = entry
                if done_count % 25 == 0 or done_count == len(ready_to_dl):
                    print(f"[fetch-photos]   downloaded {len(attribution)}/{len(spots)} verified WebPs...")
                    # Checkpoint attribution progress
                    ATTR_PATH.write_text(
                        json.dumps({s.id: attribution[s.id] for s in spots if s.id in attribution}, ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8",
                    )

        # STAGE 4: Polite Commons CirrusSearch fallback for any still-missing spots
        still_missing = [s for s in spots if s.id not in attribution]
        if still_missing:
            print(f"[fetch-photos] Stage 4: Targeted Commons CirrusSearch for {len(still_missing)} remaining spots...")
            for idx, spot in enumerate(still_missing, 1):
                clean_wiki = spot.wiki_title.replace("_", " ")
                base_en = re.sub(r"\([^)]*\)", "", spot.name_en).strip()
                override = CURATED_SPOT_OVERRIDES.get(spot.id)
                queries = list(override.get("queries", [])) if override else []
                queries.extend([
                    f'{clean_wiki} incategory:"CC-BY-2.0" filetype:bitmap',
                    f'{clean_wiki} incategory:"CC-BY-4.0" filetype:bitmap',
                    f'{clean_wiki} incategory:"CC-Zero" filetype:bitmap',
                    f'{base_en} incategory:"CC-BY-2.0" filetype:bitmap',
                    f'{base_en} filetype:bitmap',
                ])
                if spot.name_zh:
                    queries.insert(3, f'{spot.name_zh} filetype:bitmap')
                if spot.region or spot.country:
                    loc = spot.region or spot.country
                    queries.append(f'{base_en} {loc} filetype:bitmap')
                    queries.append(f'{loc} landscape scenery incategory:"CC-BY-2.0" filetype:bitmap')

                cands = fetch_cirrus_candidates(session, queries, spot)
                entry = try_download_spot(spot, cands, reject_bw=True)
                if not entry and cands:
                    # Allow B&W only if truly no color photo downloaded
                    entry = try_download_spot(spot, cands, reject_bw=False)
                if not entry and candidates_by_id.get(spot.id):
                    entry = try_download_spot(spot, candidates_by_id[spot.id], reject_bw=False)
                if entry:
                    attribution[spot.id] = entry
                    print(f"[fetch-photos]   [{idx}/{len(still_missing)}] Recovered {spot.id} ({spot.name_en}) -> {entry['license']}")
                else:
                    print(f"[fetch-photos]   [{idx}/{len(still_missing)}] STILL MISSING: {spot.id} ({spot.name_zh} / {spot.name_en} / {spot.wiki_title})")
                ATTR_PATH.write_text(
                    json.dumps({s.id: attribution[s.id] for s in spots if s.id in attribution}, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8",
                )

    # Final ordered attribution & license manifest write
    ordered_attr = {s.id: attribution[s.id] for s in spots if s.id in attribution}
    ATTR_PATH.write_text(json.dumps(ordered_attr, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_licenses_markdown(spots, ordered_attr)

    # Final verification report
    missing_ids: list[str] = []
    invalid_files: list[str] = []
    forbidden_lics: list[str] = []
    total_bytes = 0
    for s in spots:
        p = OUT_DIR / s.photo_file
        if s.id not in ordered_attr or not p.exists():
            missing_ids.append(s.id)
            continue
        if not is_valid_webp_file(p):
            invalid_files.append(f"{s.id} ({p.stat().st_size} B)")
        total_bytes += p.stat().st_size
        lic_str = f"{ordered_attr[s.id].get('license','')} {ordered_attr[s.id].get('licenseUrl','')}"
        if FORBIDDEN_LICENSE_RE.search(lic_str):
            forbidden_lics.append(f"{s.id}: {lic_str}")

    print(
        f"[fetch-photos] SUMMARY: {len(ordered_attr)}/{len(spots)} photos, "
        f"{total_bytes / (1024 * 1024):.2f} MB total, "
        f"missing={len(missing_ids)}, invalid={len(invalid_files)}, forbidden_license={len(forbidden_lics)}"
    )
    if missing_ids:
        print("[fetch-photos] MISSING IDs:", ", ".join(missing_ids))
    if invalid_files:
        print("[fetch-photos] INVALID FILES:", ", ".join(invalid_files))
    if forbidden_lics:
        print("[fetch-photos] FORBIDDEN LICENSES:", ", ".join(forbidden_lics))
    if missing_ids or invalid_files or forbidden_lics:
        sys.exit(1)
    print("[fetch-photos] ALL 200 PHOTOS VERIFIED CLEAN!")


if __name__ == "__main__":
    main()
