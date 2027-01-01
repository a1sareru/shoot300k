import re
import shutil
import tempfile
import unittest
from pathlib import Path

from stage_site import ROOT, stage, ui_files


class StageSiteTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.root = self.base / "checkout"
        for _, src in ui_files(ROOT):
            target = self.root / src.relative_to(ROOT)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, target)
        for name in ("public/data/card_index.json", "public/data/test.csv", "solutions/full_solution.json",
                     "classic/css/openmoji-svg-color/2B50.svg", "public/images/test.png", "static/favicon.ico",
                     "gold/private.txt", "scripts/private.py"):
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("fixture")

    def build(self, name):
        site = self.base / name
        stage(site, root=self.root)
        html = (site / "index.html").read_text()
        version = re.search(r'js/utils.js\?v=([a-f0-9]{16})"', html)[1]
        gold = (site / "gold/index.html").read_text()
        self.assertIn(f'js-{version}/app.mjs?v={version}', gold)
        for output, page in [(site, html), (site / "gold", gold)]:
            for asset in re.findall(r'(?:src|href)="([^"]+\.(?:css|m?js)\?[^"]+)"', page):
                self.assertTrue(asset.endswith("?v=" + version), asset)
                self.assertTrue((output / asset.split("?")[0]).is_file(), asset)
        for file in ("js/utils.js", "js/i18n.js", f"gold/js-{version}/app.mjs"):
            self.assertIn("?v=" + version, (site / file).read_text())
        for file in ("css/openmoji-svg-color/2B50.svg", "lang/kr.json", "gold/lang/zh.json",
                     "gold/skills.json", "site.webmanifest", "public/data/card_index.json",
                     "solutions/full_solution.json", "repo-last-update", "data-last-update"):
            self.assertTrue((site / file).is_file(), file)
        for file in ("classic", "scripts", "gold/private.txt", "gold/js", "gold/game.json", "gold/data"):
            self.assertFalse((site / file).exists(), file)
        modules = site / "gold" / ("js-" + version)
        self.assertTrue((modules / "worker.mjs").is_file())
        for js in modules.glob("*.mjs"):
            for dep in re.findall(r"from '([^']+)'", js.read_text()):
                self.assertTrue((modules / dep).is_file(), dep)
        return version

    def test_public_urls_and_cache_invalidation(self):
        v = self.build("first")
        self.assertEqual(v, self.build("repeat"))
        for i, file in enumerate(("gold/js/rules.mjs", "classic/css/style.css", "classic/js/generate.js",
                                  "gold/lang/ja.json", "public/data/card_index.json", "solutions/full_solution.json")):
            with (self.root / file).open("a") as f:
                f.write("\n")
            new = self.build(str(i))
            self.assertNotEqual(v, new, file)
            v = new

    def test_live_preview(self):
        site = self.base / "preview"
        live = stage(site, preview=True, root=self.root)
        self.assertEqual(live[Path("index.html")], self.root / "classic/index.html")
        self.assertIn(Path("gold/js/worker.mjs"), live)
        self.assertFalse((site / "public/data/test.csv").exists())
        with self.assertRaises(ValueError):
            stage(site, root=self.root)
