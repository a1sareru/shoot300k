"""Offline checks for BWiki pagination, media lookup and request boundaries."""

import os
import unittest
from unittest.mock import Mock, patch

if __package__:
    from . import bwiki_client as wiki
else:
    import bwiki_client as wiki


URL = "https://patchwiki.biligame.com/images/mahoyaku/a/ab/icon.png"
PNG = b"\x89PNG\r\n\x1a\n"
INFO = dict(url=URL, size=len(PNG), sha1="a" * 40, mime="image/png")


def response(payload=None, status=200, **headers):
    result = Mock(status_code=status, headers=headers, content=PNG)
    result.json.return_value = payload
    return result


def cards(*ids, cursor=None):
    results = {
        str(i): {"printouts": {wiki.CARD_ID: [n], "说明": []}} for i, n in enumerate(ids)
    }
    data = {"query": {"results": results or []}}
    if cursor is not None:
        data["query-continue-offset"] = cursor
    return response(data)


def file_page(name, **info):
    return {"title": "文件:" + name, "imageinfo": [dict(INFO, **info)]}


class BWikiTest(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"BWIKI_SESSDATA": ""})
        self.get = patch.object(wiki.requests, "get").start()
        self.clock = patch.object(wiki, "time").start()
        self.clock.monotonic.return_value = 0
        env.start()
        self.addCleanup(patch.stopall)
        self.client = wiki.Client()

    def test_card_sources_keep_page_identity_and_reject_missing_pages(self):
        def page(n):
            return {"title": f"Card {n}", "revisions": [{"slots": {"main": {"content": str(n)}}}]}
        self.get.return_value = response({"query": {"pages": [page(10), page(8)]}})
        self.assertEqual(dict(self.client.card_sources([8, 10])), {8: "8", 10: "10"})
        with self.assertRaises(wiki.BWikiError):
            list(self.client.card_sources([8, 9, 10]))

    def test_native_cursor_and_short_page_without_cursor(self):
        self.get.side_effect = [cards(1, 2, cursor="2"), cards("3"), cards(4), cards()]
        rows = self.client.ask([wiki.CARD_ID, "说明"], page_size=2)
        self.assertEqual([r[wiki.CARD_ID] for r in rows], [[1], [2], ["3"], [4]])
        self.assertEqual(rows[2]["说明"], [])
        for call, offset in zip(self.get.call_args_list, [0, 2, 3, 4], strict=True):
            self.assertEqual(call.args[0], wiki.API)
            self.assertIsNone(call.kwargs["cookies"])
            self.assertEqual(call.kwargs["params"]["query"],
                             "[[分类:卡牌]]|?卡牌编号|?说明|sort=卡牌编号"
                             f"|order=asc|limit=2|offset={offset}")
        self.assertEqual(self.clock.sleep.call_count, 3)
        self.clock.sleep.assert_called_with(1.1)

    def test_resume_starts_after_verified_rows_and_probes_end(self):
        self.get.side_effect = [cards(81, cursor=81), cards()]
        self.assertEqual([page[0][wiki.CARD_ID] for page in self.client.ask_pages([], start=80)], [[81]])
        self.assertTrue(self.get.call_args_list[0].kwargs["params"]["query"].endswith("offset=80"))
        self.get.side_effect = [cards()]
        self.assertEqual(list(self.client.ask_pages([], start=81)), [])
        self.get.side_effect = [cards(81, 83), cards(81, cursor=82)]
        for _ in range(2):
            with self.assertRaises(wiki.BWikiError):
                next(self.client.ask_pages([], start=80))

    @patch.object(wiki, "MAX_OFFSET", 2)
    def test_resume_above_offset_limit_uses_id_boundary(self):
        self.get.side_effect = [cards(4), cards(5), cards()]
        pages = list(self.client.ask_pages([], start=4))
        self.assertEqual([page[0][wiki.CARD_ID] for page in pages], [[5]])
        self.assertIn("[[卡牌编号::>4]]", self.get.call_args_list[0].kwargs["params"]["query"])

    @patch.object(wiki, "MAX_OFFSET", 2)
    def test_offset_cap_restarts_on_number_boundary(self):
        for boundary in (cards(2, 3, cursor=2), cards(3)):
            with self.subTest(boundary=boundary):
                self.get.reset_mock()
                self.get.side_effect = [cards(1, 2, cursor=2), boundary, cards()]
                self.assertEqual(len(self.client.ask([], page_size=2)), 3)
                query = self.get.call_args_list[1].kwargs["params"]["query"]
                self.assertIn("[[卡牌编号::>2]]", query)
                self.assertTrue(query.endswith("offset=0"))

    def test_reject_invalid_size_before_request(self):
        for value in (0, -1, 501):
            with self.assertRaises(ValueError):
                self.client.ask([], page_size=value)
        self.get.assert_not_called()

    def test_ask_does_not_return_partial_rows(self):
        for invalid in (
            cards(1), cards(2, 2), cards(3), cards(None), cards(2, cursor=1),
            cards(2, cursor=3), cards(cursor=1), cards(2, 3, 4),
            response({"error": {"code": "badquery"}}),
            response({"query": {"results": {}}, "warnings": {"ask": "truncated"}}),
            response({"query": {"results": {"bad": {"printouts": {wiki.CARD_ID: [2]}}}}}),
            response({"query": {}}), response(None),
        ):
            with self.subTest(invalid=invalid), self.assertRaises(wiki.BWikiError):
                self.get.side_effect = [cards(1, cursor=1), invalid]
                self.client.ask(["说明"], page_size=2)
        self.get.side_effect = [cards()]
        with self.assertRaises(wiki.BWikiError):
            self.client.ask([])

    def test_cooldown_and_one_retry(self):
        for error in (response(status=514), response(status=567), response(status=429),
                      wiki.requests.Timeout("private")):
            with self.subTest(error=error):
                self.get.reset_mock()
                self.clock.sleep.reset_mock()
                self.get.side_effect = [error, error]
                with self.assertRaises(wiki.BWikiError) as raised:
                    wiki.Client().ask([])
                self.clock.sleep.assert_called_once_with(180)
                self.assertEqual(self.get.call_count, 2)
                self.assertNotIn("private", str(raised.exception))

    def test_retry_after_and_successful_retry(self):
        self.get.side_effect = [response(status=429, **{"Retry-After": "200"}),
                                cards(1), cards()]
        self.assertEqual(len(self.client.ask([])), 1)
        self.assertEqual(self.clock.sleep.call_args_list[0].args, (200,))

    def test_only_wiki_api_receives_cookie(self):
        os.environ["BWIKI_SESSDATA"] = "dummy"
        client = wiki.Client()
        self.get.side_effect = [cards(1), cards(), response(**{"Content-Type": "image/png"})]
        client.ask([])
        self.assertEqual(client.download(URL), PNG)
        for call in self.get.call_args_list:
            api = call.args[0] == wiki.API
            self.assertEqual(call.kwargs["cookies"], {"SESSDATA": "dummy"} if api else None)
            self.assertEqual(call.kwargs["headers"]["Referer"], wiki.WIKI)
            self.assertFalse(call.kwargs["allow_redirects"])
            self.assertTrue(call.kwargs["timeout"])

    def test_invalid_cookie_or_redirect_is_rejected(self):
        for value in ("dummy; another=x", "dummy\r\nheader", "dummy invalid"):
            os.environ["BWIKI_SESSDATA"] = value
            with self.assertRaises(wiki.BWikiError) as raised:
                wiki.Client()
            self.assertNotIn("dummy", str(raised.exception))
        self.get.return_value = response(status=302)
        with self.assertRaises(wiki.BWikiError):
            self.client.ask([])
        self.get.assert_called_once()

    def test_imageinfo_batches_and_aliases(self):
        names = [f"A_{i}.png" for i in range(50)]
        self.get.side_effect = [
            response({"query": {"pages": [file_page(name) for name in reversed(names)]}}),
            response({"query": {
                "normalized": [{"from": "File:old tag.png", "to": "文件:Old tag.png"}],
                "redirects": [{"from": "文件:Old tag.png", "to": "文件:New.png"}],
                "pages": [file_page("New.png", url=URL.removeprefix("https:"))],
            }}),
        ]
        files = self.client.imageinfo([*names, "File:A_1.png", "old tag.png"])
        self.assertEqual(list(files), names + ["old_tag.png"])
        self.assertEqual(files["old_tag.png"], INFO)
        for call, count in zip(self.get.call_args_list, (50, 1), strict=True):
            self.assertEqual(len(call.kwargs["params"]["titles"].split("|")), count)

    def test_invalid_imageinfo_aborts_batch(self):
        for page in ({"title": "文件:B.png", "missing": True}, {},
                     file_page("B.png", url="http://example.org/"), file_page("B.png", size=0),
                     file_page("B.png", mime="text/html"), file_page("B.png", sha1="")):
            self.get.return_value = response({"query": {"pages": [file_page("A.png"), page]}})
            with self.subTest(page=page), self.assertRaises(wiki.BWikiError):
                self.client.imageinfo(["A.png", "B.png"])

    def test_download_checks_origin_mime_and_signature(self):
        for url in (None, "https://[", URL.replace("https:", "http:"),
                    URL.replace(".com/", ".com@example.org/"), URL.replace("mahoyaku", "other")):
            with self.subTest(url=url), self.assertRaises(wiki.BWikiError):
                self.client.download(url)
        self.get.assert_not_called()
        for mime, content in (("text/html", PNG), ("image/png", b"html")):
            self.get.return_value = response(**{"Content-Type": mime})
            self.get.return_value.content = content
            with self.assertRaises(wiki.BWikiError):
                self.client.download(URL)


if __name__ == "__main__":
    unittest.main()
