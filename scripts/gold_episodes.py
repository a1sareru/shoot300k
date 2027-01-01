"""Follow reachable Japanese episode choices in already exported scenario files."""

import re


def parse(file, gold):
    text = file.read_text(encoding="utf-8-sig")
    nodes = {}
    for s in text.split("{"):
        parts = s.split("}", 6)
        if len(parts) == 7 and parts[0].isdigit():
            nodes[parts[0]] = parts[1:6] + [parts[6].split(",")[0]]
    selections = [n for n in nodes.values() if n[3:5] == ["Selection", "Show"]]
    assert len(selections) <= 1, (file, len(selections))
    options = selections[0][-1].split("|")[1:] if selections else [""]
    seen = set()
    for index, opt in enumerate(options):
        if selections and not opt:
            continue
        node = "0"
        path = set()
        while node != "-1":
            assert node not in path, (file, node)
            path.add(node)
            n = nodes[node]
            if n[3:5] == ["IkuGet", "Status"]:
                seen.add(node)
                for tid in re.findall(r"(?:^|#)5\|(\d+)\|", n[5]):
                    if tid in gold:
                        yield (index + 1 if selections else "", opt, tid, node, n[5])
            if n[3:5] == ["Condition", "Param"]:
                assert selections and n[5] == selections[0][-1].split("|")[0], (file, n)
                node = n[index]
            else:
                assert n[1:3] == ["-1", "-1"], (file, n)
                node = n[0]
    for i, n in nodes.items():
        if (
            i not in seen
            and n[3:5] == ["IkuGet", "Status"]
            and n[5].split("|")[:1] == ["5"]
            and n[5].split("|")[1] in gold
        ):
            print("unreachable gold", file.name, i, n[5])
