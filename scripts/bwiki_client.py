"""Read-only requests to the mahoyaku wiki and its image host."""

import os
import time
from urllib.parse import urlsplit

import requests


WIKI = "https://wiki.biligame.com/mahoyaku/"
API = WIKI + "api.php"
CARD_ID = "卡牌编号"
MAX_OFFSET = 4000
HEADERS = {
    "Referer": WIKI,
    "User-Agent": "shoot300k/1.0 (+https://github.com/a1sareru/shoot300k)",
}


class BWikiError(RuntimeError):
    """Failed read. No part of the current snapshot should be published."""


def _image_url(url):
    if not isinstance(url, str):
        raise BWikiError("Missing image URL")
    if url.startswith("//"):
        url = "https:" + url
    try:
        parts = urlsplit(url)
    except ValueError:
        raise BWikiError("Invalid image URL") from None
    if (parts.scheme != "https" or parts.netloc != "patchwiki.biligame.com"
            or not parts.path.startswith("/images/mahoyaku/")):
        raise BWikiError("Unexpected BWiki image URL")
    return url


def _filename(title):
    return title.split(":", 1)[-1].replace(" ", "_")


class Client:
    def __init__(self):
        self._next_request = 0.0
        self._sessdata = os.getenv("BWIKI_SESSDATA", "").strip()
        if any(c == ";" or not 33 <= ord(c) <= 126 for c in self._sessdata):
            raise BWikiError("BWIKI_SESSDATA must contain a single cookie value")

    def _get(self, url, params=None):
        # Do not reuse a cookie jar across hosts or follow an API redirect.
        cookies = None
        if url == API and self._sessdata:
            cookies = {"SESSDATA": self._sessdata}
        for attempt in range(2):
            delay = self._next_request - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            self._next_request = time.monotonic() + 1.1
            try:
                response = requests.get(
                    url, params=params, headers=HEADERS, timeout=(10, 40),
                    cookies=cookies, allow_redirects=False,
                )
            except requests.RequestException as exc:
                # Do not propagate request details, headers or cookie values.
                if attempt:
                    raise BWikiError("BWiki network request failed twice") from None
                self._next_request = time.monotonic() + (180 if isinstance(exc, requests.Timeout) else 3)
                continue

            status = response.status_code
            if status == 200:
                return response
            if status in (408, 429, 514, 567):
                delay = 180
            elif status in (500, 502, 503, 504):
                delay = 3
            else:
                raise BWikiError(f"BWiki HTTP {status}")
            retry_after = response.headers.get("Retry-After", "")
            if retry_after.isdigit():
                delay = max(delay, int(retry_after))
            self._next_request = time.monotonic() + delay
            if attempt:
                raise BWikiError(f"BWiki HTTP {status} after retry")

    def _api(self, **params):
        response = self._get(API, dict(params, format="json", formatversion=2))
        try:
            payload = response.json()
        except ValueError:
            raise BWikiError("BWiki returned invalid JSON") from None
        if (not isinstance(payload, dict) or payload.get("error")
                or payload.get("errors") or payload.get("warnings")
                or not isinstance(payload.get("query"), dict)):
            raise BWikiError(f"BWiki {params['action']} failed or was truncated")
        return payload

    def ask(self, fields, page_size=80):
        """Fetch all card printouts. Stop only on a confirmed empty page."""
        return [row for page in self.ask_pages(fields, page_size) for row in page]

    def ask_pages(self, fields, page_size=80, *, start=0):
        """Yield verified pages after a prefix of `start` consecutive card IDs."""
        if not 1 <= page_size <= 500:
            raise ValueError("page_size must be between 1 and 500")
        if not isinstance(start, int) or start < 0:
            raise ValueError("Invalid Ask starting offset")
        names = dict.fromkeys([CARD_ID, *fields])
        columns = "".join(f"|?{field}" for field in names)
        count = offset = start
        boundary = 0
        while True:
            # Avoid unbounded offsets. SMW's '>' can be inclusive, so allow
            # exactly one overlapping row at the start of a new ID range.
            if offset >= MAX_OFFSET:
                boundary = count
                offset = 0
            condition = f"[[{CARD_ID}::>{boundary}]]" if boundary else ""
            query = (f"[[分类:卡牌]]{condition}{columns}|sort={CARD_ID}"
                     f"|order=asc|limit={page_size}|offset={offset}")
            payload = self._api(action="ask", query=query)
            result = payload["query"].get("results")
            if not isinstance(result, dict) and result != []:
                raise BWikiError(f"Invalid Ask result at offset {offset}")
            if len(result) > page_size:
                raise BWikiError(f"Too many Ask results at offset {offset}")
            cursor = payload.get("query-continue-offset")
            if not result:
                if not count or cursor is not None:
                    raise BWikiError(f"Unexpected empty Ask page at offset {offset}")
                return

            page = []
            for index, item in enumerate(result.values()):
                fields_by_name = item.get("printouts") if isinstance(item, dict) else None
                if (not isinstance(fields_by_name, dict)
                        or any(not isinstance(fields_by_name.get(key), list) for key in names)):
                    raise BWikiError("Missing card printouts")
                values = fields_by_name.get(CARD_ID)
                if not isinstance(values, list) or len(values) != 1 or not str(values[0]).isdigit():
                    raise BWikiError("Invalid card number")
                number = int(values[0])
                if boundary and not offset and not index and number == boundary:
                    continue
                if number != count + 1:
                    raise BWikiError(f"Expected card {count + 1}, got {number}")
                page.append(fields_by_name)
                count += 1

            # Short pages can be server-capped. Probe the following page even
            # without a continuation marker rather than publishing a prefix.
            next_offset = offset + len(result)
            if cursor is not None and str(cursor) != str(next_offset):
                raise BWikiError(f"Unexpected Ask continuation at offset {offset}")
            offset = next_offset
            if page:
                yield page

    def card_sources(self, numbers):
        """Read Japanese skill text from the card templates in small batches."""
        numbers = list(numbers)
        for i in range(0, len(numbers), 20):
            batch = {f"Card {n}": n for n in numbers[i:i + 20]}
            payload = self._api(action="query", prop="revisions", rvprop="content",
                                rvslots="main", titles="|".join(batch))
            for page in payload["query"].get("pages", []):
                try:
                    n = batch.pop(page["title"])
                    source = page["revisions"][0]["slots"]["main"]["content"]
                except (KeyError, IndexError, TypeError) as exc:
                    raise BWikiError("Missing card template or revision") from exc
                yield n, source
            if batch:
                raise BWikiError(f"Missing card templates: {list(batch)}")

    def imageinfo(self, names):
        """Resolve original PNG metadata in batches of up to 50 file titles."""
        names = list(dict.fromkeys(_filename(name) for name in names))
        files = {}
        for start in range(0, len(names), 50):
            batch = names[start:start + 50]
            payload = self._api(
                action="query", prop="imageinfo", iiprop="url|size|sha1|mime",
                titles="|".join("File:" + name for name in batch), redirects=1,
            )
            query = payload["query"]
            pages = query.get("pages")
            if not isinstance(pages, list):
                raise BWikiError("Invalid imageinfo response")
            try:
                normalized, redirects = [
                    {_filename(x["from"]): _filename(x["to"]) for x in query.get(key, [])}
                    for key in ("normalized", "redirects")
                ]
                by_name = {_filename(page["title"]): page.get("imageinfo") for page in pages}
            except (AttributeError, KeyError, TypeError):
                raise BWikiError("Invalid imageinfo title mapping") from None
            for name in batch:
                title = normalized.get(name, name)
                records = by_name.get(redirects.get(title, title))
                if not isinstance(records, list) or not records or not isinstance(records[0], dict):
                    raise BWikiError(f"Missing imageinfo for {name}")
                entry = records[0]
                if (entry.get("mime") != "image/png" or not entry.get("sha1")
                        or not isinstance(entry.get("size"), int) or entry["size"] <= 0):
                    raise BWikiError(f"Invalid PNG metadata for {name}")
                files[name] = dict(entry, url=_image_url(entry.get("url")))
        return files

    def download(self, url):
        response = self._get(_image_url(url))
        mime = response.headers.get("Content-Type", "").split(";")[0].strip().lower()
        if mime != "image/png" or not response.content.startswith(b"\x89PNG\r\n\x1a\n"):
            raise BWikiError("Expected a PNG image from BWiki")
        return response.content
