"""Build the Pages solution table and its compact BWiki counterpart."""

import argparse
import csv
import json
import time
from collections import defaultdict
from itertools import combinations, product
from pathlib import Path

COLORS = range(1, 6)
CHUNK_SIZE = 15_000


def get_two_bit_numbers():
    """
    Generate all possible 2-bit numbers for the low 7 bits
    """
    return [sum(1 << i for i in bits) for bits in combinations(range(7), 2)]


def generate_valid_sets_1bit(x):
    """
    Given a number x with only one bit set in the low 7 bits,
    find all valid sets of 4 numbers that satisfy the following conditions:
     - 2 of the numbers have 2 bits set in the low 7 bits
     - 2 of the numbers have 1 bit set in the low 7 bits
     - n1 | n2 | n3 | n4 | x == 127
    """
    FULL_MASK = 0b1111111  # The mask for the low 7 bits
    x_low = x & FULL_MASK

    # Enumerate all possible 2-bit numbers
    two_bit_numbers = get_two_bit_numbers()

    valid_sets = []

    # Enumerate all possible combinations of 2-bit numbers
    for two1, two2 in combinations(two_bit_numbers, 2):
        # skip if two1, two2, or x_low have common bits
        if two1 & two2 or two1 & x_low or two2 & x_low:
            continue
        # Calculate the remaining bits
        remain = FULL_MASK & ~(two1 | two2 | x_low)
        # Generate all possible combinations of 1-bit numbers accordingly
        one1, one2 = [1 << i for i in range(7) if remain & (1 << i)]

        valid_sets.append((two1, two2, one1, one2))

    return valid_sets


def generate_valid_sets_0bit():
    """
    find all valid sets of 4 numbers that satisfy the following conditions:
     - 3 of the numbers have 2 bits set in the low 7 bits
     - 1 of the numbers have 1 bit set in the low 7 bits
     - n1 | n2 | n3 | n4 == 127
    """
    FULL_MASK = 0b1111111  # The mask for the low 7 bits

    # Enumerate all possible 1-bit numbers
    one_bit_numbers = [1 << i for i in range(7)]

    # Enumerate all possible 2-bit numbers
    two_bit_numbers = get_two_bit_numbers()

    valid_sets = []

    # Enumerate all possible combinations of 1-bit numbers to get two1, two2, two3
    for one in one_bit_numbers:
        # Calculate the remaining bits
        remain = FULL_MASK & ~one
        # Enumerate all possible combinations of 2-bit numbers
        for index_i in range(len(two_bit_numbers)):
            if one & two_bit_numbers[index_i]:
                continue
            two1 = two_bit_numbers[index_i]
            for index_j in range(index_i + 1, len(two_bit_numbers)):
                if two1 & two_bit_numbers[index_j] or one & two_bit_numbers[index_j]:
                    continue
                two2 = two_bit_numbers[index_j]
                two3 = remain & ~(two1 | two2)

                valid_sets.append((two1, two2, two3, one))

    return valid_sets


def generate_valid_sets_2bit(x):
    """
    Given a number x with 2 bit set in the low 7 bits,
    find all valid sets of 4 numbers that satisfy the following conditions:
     - 1 of the numbers have 2 bits set in the low 7 bits
     - 3 of the numbers have 1 bit set in the low 7 bits
     - n1 | n2 | n3 | n4 | x == 127
    """
    FULL_MASK = 0b1111111  # The mask for the low 7 bits
    x_low = x & FULL_MASK

    # Enumerate all possible 2-bit numbers
    two_bit_numbers = get_two_bit_numbers()

    valid_sets = []

    # Enumerate all possible combinations of 2-bit numbers
    for two in two_bit_numbers:
        if (two & x_low):
            continue
        remain = FULL_MASK & ~(two | x_low)
        # remain has exactly 3 bits, so just split it into 3 1-bit numbers
        one0, one1, one2 = [1 << i for i in range(7) if (remain >> i) & 1]
        valid_sets.append((two, one0, one1, one2))

    return valid_sets


def find_solutions_2_2(A, B):
    set_A = generate_valid_sets_1bit(A)
    set_B = generate_valid_sets_1bit(B)

    # Save the indices of the permutations to avoid recomputing them
    permutations_idx = [
        (0, 2, 1, 3, 2, 0, 3, 1),
        (0, 2, 1, 3, 2, 1, 3, 0),
        (0, 3, 1, 2, 2, 0, 3, 1),
        (0, 3, 1, 2, 2, 1, 3, 0),
    ]

    for a in set_A:
        for b in set_B:
            for idx in permutations_idx:
                yield (
                    (a[idx[0]], b[idx[1]]),
                    (a[idx[2]], b[idx[3]]),
                    (a[idx[4]], b[idx[5]]),
                    (a[idx[6]], b[idx[7]])
                )


def find_solutions_3_1(A1, A2):
    set_A = generate_valid_sets_2bit(A1 | A2)  # two, one1, one2, one3
    set_B = generate_valid_sets_0bit()         # two1, two2, two3, one

    # Save the indices of the permutations to avoid recomputing them
    permutations_idx = [
        (1, 0, 2, 1, 3, 2),
        (1, 0, 2, 2, 3, 1),
        (1, 1, 2, 0, 3, 2),
        (1, 1, 2, 2, 3, 0),
        (1, 2, 2, 0, 3, 1),
        (1, 2, 2, 1, 3, 0),
    ]

    for a in set_A:
        for b in set_B:
            card_fixed = (a[0], b[3])
            for idx in permutations_idx:
                yield (
                    card_fixed,
                    (a[idx[0]], b[idx[1]]),
                    (a[idx[2]], b[idx[3]]),
                    (a[idx[4]], b[idx[5]])
                )


def read_rows(path, *required):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = csv.DictReader(f)
        missing = set(required) - set(rows.fieldnames or ())
        if missing:
            raise ValueError(f"{path}: missing columns {sorted(missing)}")
        if len(rows.fieldnames) != len(set(rows.fieldnames)):
            raise ValueError(f"{path}: duplicate column")
        for row in rows:
            if None in row:
                raise ValueError(f"{path}:{rows.line_num}: extra field")
            if any(not (row[key] or "").strip() for key in required):
                raise ValueError(f"{path}:{rows.line_num}: empty required field")
            yield row


def read_inputs(cards_path, base_path, grow_path, tags_path):
    # Keep tag IDs as text throughout. Event tags can also be unnumbered
    # names, and a table containing only numeric IDs must match identically.
    silver = {color: [] for color in COLORS}
    tag_codes = {}
    for row in read_rows(tags_path, "id", "color", "rarity"):
        if int(row["rarity"]) != 3:
            continue
        tag, color = row["id"].strip(), int(row["color"])
        if color not in silver or tag in tag_codes:
            raise ValueError(f"Invalid or duplicate silver tag {tag} in color {color}")
        tag_codes[tag] = color, 1 << len(silver[color])
        silver[color].append(tag)
    if any(len(tags) != 7 for tags in silver.values()):
        raise ValueError("Expected exactly 7 silver tags per color")

    cards = {}
    for row in read_rows(cards_path, "id", "rarity"):
        card, rarity = int(row["id"]), int(row["rarity"])
        if card in cards or card <= 0 or 337 <= card <= 355 or rarity not in (1, 2, 3, 4):
            raise ValueError(f"Invalid or duplicate card {card} (rarity {rarity})")
        cards[card] = rarity
    # Cards 133 and 134 have only one regular silver tag each.
    valid = {card for card in cards if cards[card] >= 3} - {133, 134}
    cards_by_tag = {tag: set() for tag in tag_codes}
    masks = defaultdict(dict)
    for path in (base_path, grow_path):
        present = set()
        for row in read_rows(path, "card_id", "characteristic_id"):
            card, tag = int(row["card_id"]), row["characteristic_id"].strip()
            if card not in cards:
                raise ValueError(f"{path}: unknown card {card}")
            present.add(card)
            if card in valid and tag in tag_codes:
                cards_by_tag[tag].add(card)
                color, bit = tag_codes[tag]
                masks[card][color] = masks[card].get(color, 0) | bit
        missing = valid - present
        if missing:
            raise ValueError(f"{path}: missing traits for cards {sorted(missing)[:10]}")

    by_mask = {color: defaultdict(set) for color in COLORS}
    for card in sorted(valid):
        bits = masks[card]
        counts = [mask.bit_count() for mask in bits.values()]
        # The enumerator assumes a card can supply at most three tags across
        # any two colors. Fail explicitly on a new unsupported distribution.
        if sum(counts) < 2 or max(counts) > 2 or sum(sorted(counts)[-2:]) > 3:
            raise ValueError(f"Missing or unsupported silver traits for card {card}")
        for color, mask in bits.items():
            by_mask[color][mask].add(card)
    return silver, cards_by_tag, by_mask


def matching_quads(solutions, intersections):
    for solution in solutions:
        options = []
        for masks in solution:
            candidates = intersections.get(masks)
            if not candidates:
                break
            options.append(candidates)
        else:
            for quad in product(*options):
                yield sorted(quad)


def mask_intersections(left, right):
    return {(x, y): a & b for x, a in left.items() for y, b in right.items()}


def enumerate_groups(silver, cards_by_tag, by_mask):
    seen = set()
    for a, b in combinations(COLORS, 2):
        # All fifth-card tag pairs for these colors share these small lookups.
        # Preserve operand order to keep legacy tie ordering in the artifacts.
        forward = mask_intersections(by_mask[a], by_mask[b])
        reverse = mask_intersections(by_mask[b], by_mask[a])
        for p, q, lookup in ((a, b, forward), (a, a, forward), (b, b, reverse)):
            find = find_solutions_2_2 if p != q else find_solutions_3_1
            for i, tag_x in enumerate(silver[p]):
                for j, tag_y in enumerate(silver[q]):
                    if p == q and i >= j:
                        continue
                    fifths = cards_by_tag[tag_x] & cards_by_tag[tag_y]
                    if not fifths:
                        continue
                    for quad in matching_quads(find(1 << i, 1 << j), lookup):
                        choices = []
                        for card in fifths:
                            quint = tuple(sorted(quad + [card]))
                            if quint not in seen:
                                choices.append(card)
                                seen.add(quint)
                        if choices:
                            yield {"q": quad, "a": choices, "c": f"{a},{b}", "t": f"{tag_x},{tag_y}"}


def write_solutions(output_dir, groups, chunk_size=CHUNK_SIZE):
    if not groups:
        raise ValueError("No solutions found. Check the input data before publishing.")
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)

    def write(name, data):
        with (output / name).open("w", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"))

    write("full_solution.json", dict(enumerate(groups)))
    total = len(groups)
    chunks = (total + chunk_size - 1) // chunk_size
    for index, start in enumerate(range(0, total, chunk_size), 1):
        # Keep global keys so the widget can merge chunks without collisions.
        part = {
            key: {field: group[field] for field in ("q", "a", "c")}
            for key, group in enumerate(groups[start:start + chunk_size], start)
        }
        write(f"full_solution_bwiki_{index}.json", part)
    write("solutions4bwiki_meta.json", {
        "total_chunks": chunks,
        "total_items": total,
        "chunk_size": chunk_size,
        "timestamp": int(time.time()),
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("-c", "--cards-lists", required=True, help="character_card.csv")
    parser.add_argument("-b", "--card-tags-base", required=True, help="card_give_characteristic.csv")
    parser.add_argument("-g", "--card-tags-grow", required=True, help="card_give_characteristic_grow_list.csv")
    parser.add_argument("-t", "--tags-all", required=True, help="characteristics_normal.csv")
    parser.add_argument("-o", "--output-dir", required=True, help="Output directory")
    args = parser.parse_args()
    inputs = read_inputs(args.cards_lists, args.card_tags_base, args.card_tags_grow, args.tags_all)
    groups = list(enumerate_groups(*inputs))
    write_solutions(args.output_dir, groups)
    print(f"Total solutions (quint): {sum(len(group['a']) for group in groups)}")
    print(f"Total groups: {len(groups)}")


if __name__ == "__main__":
    main()
