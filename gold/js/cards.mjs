// Adapt the shared index to the planner's solver. Keep non-SSR IDs for round trips.
export function plannerData(index) {
  const { traits: silver, goldTypes, specialNames, wiki, cardCount } = index;
  const cards = [], other = [];
  for (let id = 1; id <= cardCount; id++) {
    const card = index.cards[id];
    if (card?.rarity !== 4) {
      other.push(id);
      continue;
    }
    const { title, name, attribute: attr, tags, pinkSilver, gold75: a, gold100: b } = card;
    const skills = card.skills.map((key, i) => [key, ...card.skillText[i]]);
    cards.push({ id, title, name, attr, tags: tags.map(String), ...(pinkSilver ? { pinkSilver } : {}), a, b, skills });
  }
  return { cards, other, silver, goldTypes, specialNames, wiki };
}
