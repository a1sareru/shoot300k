"""Stage both tools at their existing public URLs, without publishing the checkout."""
import argparse
import hashlib
import shutil
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def ui_files(root):
    """Map public paths to sources. Only include public files in these folders."""
    for name, prefix in (("classic", Path()), ("gold", Path("gold"))):
        source = root / name
        yield prefix / "index.html", source / "index.html"
        for folder, suffix in (("css", ".css"), ("js", ".js" if name == "classic" else ".mjs"), ("lang", ".json")):
            for path in sorted((source / folder).glob("*" + suffix)):
                yield prefix / folder / path.name, path
    for module in ("inventory.mjs", "teamImage.mjs"):
        yield Path("public") / module, root / "gold/js" / module
    yield Path("site.webmanifest"), root / "classic/site.webmanifest"
    for name in ("skills.json", "petal.png"):
        yield Path("gold") / name, root / "gold" / name


def asset_version(files):
    digest = hashlib.sha256()
    for name, source in sorted(files.items()):
        digest.update(name.as_posix().encode() + b"\0")
        digest.update(hashlib.sha256(source.read_bytes()).digest())
    return digest.hexdigest()[:16]


def stage(site, *, preview=False, root=ROOT):
    site.mkdir(parents=True, exist_ok=True)
    if any(site.iterdir()):
        raise ValueError(f"Choose an empty staging directory: {site}")
    sources = dict(ui_files(root))
    index = Path("public/data/card_index.json")
    fallback = Path("solutions/full_solution.json")
    version = "dev" if preview else asset_version({**sources, index: root / index, fallback: root / fallback})
    # All native ESM imports (including the worker) resolve relative to this directory.
    modules = "js" if preview else f"js-{version}"
    for name, source in sources.items():
        dest = site / name
        if name.parent == Path("gold/js"):
            dest = site / "gold" / modules / name.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if source.suffix in {".html", ".js", ".mjs"}:
            text = source.read_text(encoding="utf-8").replace("?v=dev", "?v=" + version)
            if name == Path("gold/index.html"):
                text = text.replace('src="js/app.mjs', f'src="{modules}/app.mjs')
            dest.write_text(text, encoding="utf-8")
        else:
            shutil.copyfile(source, dest)
    for name in ("static", "public/images"):
        shutil.copytree(root / name, site / name)
    shutil.copytree(root / "classic/css/openmoji-svg-color", site / "css/openmoji-svg-color")
    (site / index.parent).mkdir(exist_ok=True)
    shutil.copyfile(root / index, site / index)
    if preview:
        sources[index] = root / index
        (site / "solutions").mkdir()
        shutil.copyfile(root / "solutions/full_solution.json", site / "solutions/full_solution.json")
    else:
        for csv in (root / "public/data").glob("*.csv"):
            shutil.copyfile(csv, site / index.parent / csv.name)
        shutil.copytree(root / "solutions", site / "solutions")
    modified = max(path.stat().st_mtime for path in (root / "public/data").glob("*.csv"))
    (site / "data-last-update").write_text(datetime.fromtimestamp(modified, timezone.utc).date().isoformat())
    (site / "repo-last-update").write_text(datetime.now(timezone.utc).date().isoformat())
    return sources


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    stage(parser.parse_args().destination)
