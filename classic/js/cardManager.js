// The picker keeps display IDs only, in memory for this page visit.
(() => {
  const list = document.getElementById("card-list");
  const input = document.getElementById("selected-ids");
  const message = document.getElementById("card-manager-error");
  const toggleSR = document.getElementById("toggle-sr");
  const filterSSR = document.getElementById("filter-ssr");
  const search = document.getElementById("picker-search");
  const count = document.getElementById("picker-count");
  const empty = document.getElementById("picker-empty");
  const tiles = [];
  const srIds = [];
  let selected = new Set();
  let ssrOnly = false;
  let loading;

  function translate(element, key) {
    element.dataset.i18n = key;
    element.textContent = getI18n(key);
  }

  function feedback(key = "") {
    message.style.display = key ? "block" : "none";
    message.classList.toggle("copy-success", key === "alert.copy-success");
    input.setAttribute("aria-invalid", String(key === "calc.error.invalid-input"));
    if (key) translate(message, key);
  }

  function readInput() {
    if (!input.value.trim()) return new Set();
    const ids = parseOwned(input.value);
    if (!ids) {
      feedback("calc.error.invalid-input");
      input.focus();
    }
    return ids;
  }

  function allSR(ids) {
    return srIds.length > 0 && srIds.every(id => ids.has(id));
  }

  function updateButtons() {
    toggleSR.disabled = ssrOnly || !srIds.length;
    translate(toggleSR, ssrOnly ? "btn.sr-disabled" :
      allSR(selected) ? "btn.remove-all-sr" : "btn.select-all-sr");
    translate(filterSSR, ssrOnly ? "btn.show-all" : "btn.only-show-ssr");
    filterSSR.setAttribute("aria-pressed", String(ssrOnly));
  }

  // Search the original Japanese title (including the character), the
  // romanized character name and the display ID, never translated captions.
  function normalize(text) {
    return text.normalize("NFKC").trim().toLowerCase();
  }

  function filterCards() {
    const term = normalize(search.value).replace(/^#\s*/, "");
    let matches = 0;
    for (const {tile, sr, terms} of tiles) {
      const hidden = (ssrOnly && sr) || !terms.some(value => value.includes(term));
      if (tile.hidden !== hidden) tile.hidden = hidden;
      if (!hidden) matches++;
    }
    empty.hidden = matches > 0;
    list.parentElement.scrollTop = 0;
  }

  function syncCards() {
    let picked = 0;
    for (const {tile: card} of tiles) {
      const active = selected.has(Number(card.dataset.id));
      if (active) picked++;
      if (active === card.classList.contains("selected")) continue;
      card.classList.toggle("selected", active);
      card.querySelector("button").setAttribute("aria-pressed", String(active));
    }
    const params = {count: picked};
    count.dataset.i18n = "cardmanager.selected";
    count.dataset.i18nParams = JSON.stringify(params);
    count.textContent = getI18n("cardmanager.selected", params);
    updateButtons();
  }

  function apply(ids) {
    if (!ids) return;
    selected = ids;
    input.value = [...ids].sort((a, b) => b - a).join(",");
    feedback();
    syncCards();
  }

  async function copySelection() {
    const ids = readInput();
    if (!ids) return;
    if (!ids.size) return feedback("alert.no-selection");
    apply(ids);
    try {
      await navigator.clipboard.writeText(input.value);
      feedback("alert.copy-success");
    } catch {
      input.focus();
      input.select();
      feedback("alert.copy-fail");
    }
  }

  function render(cards) {
    const fragment = document.createDocumentFragment();
    const ids = Object.keys(cards).map(Number).sort((a, b) => b - a);
    srIds.length = 0;
    tiles.length = 0;
    for (const id of ids) {
      const card = cards[id];
      if (card.rarity !== 3 && card.rarity !== 4) continue;
      const sr = card.rarity === 3;
      if (sr) srIds.push(id);
      const tile = document.createElement("div");
      tile.className = sr ? "card silver-border" : "card gold-border";
      tile.dataset.id = id;
      const actor = card.title.split("】")[1];
      tiles.push({tile, sr, terms: [normalize(card.title), normalize(fromNamaeGetName(actor) || ""), String(id)]});
      // Keep the Wiki link outside the selection button.
      tile.innerHTML = `
        <figure>
          <button type="button" class="picker-toggle" aria-pressed="false">
            <img loading="lazy" decoding="async" width="80" height="80"
                 src="public/images/card_icons/Card_icon_${id}.png">
          </button>
          <figcaption>${formatCardCaption(card, id)}</figcaption>
        </figure>`;
      tile.querySelector("img").alt = `${sr ? "SR" : "SSR"} ${id} ${card.title}`;
      fragment.append(tile);
    }
    if (!fragment.childElementCount) throw new Error("Empty card index");
    list.replaceChildren(fragment);
    filterCards();
    syncCards();
  }

  async function populate() {
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    translate(status, "ui.loading");
    list.replaceChildren(status);
    try {
      render(await getCards());
      search.disabled = filterSSR.disabled = false;
    } catch {
      srIds.length = 0;
      updateButtons();
      const retry = document.createElement("button");
      retry.type = "button";
      translate(status, "cardmanager.load-failure");
      translate(retry, "ui.retry");
      retry.addEventListener("click", loadCards);
      list.replaceChildren(status, retry);
      loading = null;
    }
  }

  // Keep the DOM (including focusable controls, selected cards and scroll
  // position) intact across tab changes. A failed fetch may be retried.
  window.loadCards = function loadCards() {
    loading ??= populate();
    return loading;
  };

  filterSSR.disabled = toggleSR.disabled = true;
  input.autocomplete = "off";
  input.setAttribute("aria-describedby", message.id);
  message.setAttribute("role", "status");
  input.addEventListener("input", () => feedback());
  search.addEventListener("input", filterCards);
  document.addEventListener("languagechange", updateButtons);
  document.getElementById("clear-selection").addEventListener("click", () => apply(new Set()));
  document.getElementById("apply-selection").addEventListener("click", () => apply(readInput()));
  document.getElementById("copy-result").addEventListener("click", copySelection);

  filterSSR.addEventListener("click", () => {
    ssrOnly = !ssrOnly;
    filterCards();
    updateButtons();
  });

  toggleSR.addEventListener("click", () => {
    const ids = readInput();
    if (!ids) return;
    const remove = allSR(ids);
    for (const id of srIds) {
      if (remove) ids.delete(id);
      else ids.add(id);
    }
    apply(ids);
  });

  list.addEventListener("click", event => {
    const card = event.target.closest(".card");
    if (!card || event.target.closest("a")) return;
    const ids = readInput();
    if (!ids) return;
    const id = Number(card.dataset.id);
    if (!ids.delete(id)) ids.add(id);
    apply(ids);
  });

  list.addEventListener("error", event => {
    const image = event.target;
    if (image.matches(".picker-toggle img") && !image.dataset.failed) {
      image.dataset.failed = "true";
      image.src = "public/images/miscs/placeholder.png";
    }
  }, true);
})();
