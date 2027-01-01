'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function gold(browser, origin, width) {
  const mobile = width < 690;
  const page = await browser.newPage({
    locale: 'zh-CN',
    colorScheme: width === 820 ? 'dark' : 'light',
    viewport: { width, height: 920 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  const errors = [];
  const find = (s) => page.locator(s),
    click = (s) => find(s).first().click();
  async function checkPhoneFont(selector, expected) {
    if (!mobile) return;
    const field = find(selector).first();
    const size = () => field.evaluate(el => getComputedStyle(el).fontSize);
    assert.equal(await size(), expected, selector);
    await field.focus();
    assert.equal(await size(), expected, selector + ' focused');
    await field.blur();
  }
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('response', (r) => {
    if (!r.ok()) errors.push(r.url());
  });
  page.on('request', (r) => {
    if (/\/shoot300k\/(solutions|js|lang)\/|game\.json/.test(r.url())) errors.push(r.url());
  });
  const check = async (name) => {
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'html,body,.gold,header,.entry-row,.adjust,.roster,.cardname,.ep,.group,summary,.unit,button,.bar',
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
        .slice(0, 4)
        .map((el) => [el.id || el.className, el.scrollWidth, el.clientWidth]),
    );
    assert.deepEqual(overflow, [], width + ' ' + name + ' ' + JSON.stringify(overflow));
    const panel = find('.choices:visible');
    if (await panel.count()) {
      const area = await panel.boundingBox();
      const loan = await find('#loan-options').boundingBox();
      assert.ok(loan.y >= area.y + area.height, name + ' friend controls should follow the panel');
    }
    if (process.env.GOLD_SHOTS)
      await page.screenshot({
        path: path.join(process.env.GOLD_SHOTS, 'gold-' + width + '-' + name + '.png'),
        fullPage: true,
      });
  };
  async function run() {
    await click('#gh-run');
    await find('#gh-result').waitFor();
    await find('#cancel').waitFor({ state: 'hidden' });
    if (mobile && await find('.group').count()) {
      assert.equal(await find('.group .team-detail').count(), 0);
      await click('.group > summary');
    }
  }
  async function copyBackup() {
    // Capture the selection without changing the system clipboard.
    await page.evaluate(() => {
      document.execCommand = (command) => {
        if (command !== 'copy') return false;
        const field = document.activeElement;
        window.copiedBackup = field.value.slice(field.selectionStart, field.selectionEnd);
        return true;
      };
    });
    await click('#gh-copy-all');
    return page.evaluate(() => {
      delete document.execCommand;
      return window.copiedBackup;
    });
  }
  async function apply(ids, levels) {
    await find('#gh-out').fill(levels === undefined ? ids : ids + '|' + levels);
    await click('#gh-apply');
  }
  async function checkGuideLabels(locale) {
    assert.equal(await find('#guide-panel-cards .guide-import').textContent(), '1075,90,893|80:1075,90;95:893');
    // Compare the help with live controls, including labels with icons.
    const pairs = [
      ['start', '[data-view="pick"]'],
      ['start', '[data-view="trial"]'],
      ['start', '[data-view="calc"]'],
      ['start', '[data-pane="pure"] b'],
      ['start', '[data-pane="mixed"]'],
      ['teams', '[data-pane="mixed"]'],
      ['teams', '[data-pane="pure"]'],
      ['points', '[data-pane="mixed"]'],
      ['points', '[data-pane="pure"]'],
      ['cards', 'label[for="gh-out"]'],
      ['cards', '#gh-free span'],
      ['cards', '#gh-all'],
      ['cards', '#gh-review'],
      ['cards', '[data-editor="own"]'],
      ['cards', '[data-editor="tier"]'],
      ['cards', '[data-editor="batch"]'],
      ['teams', '#pure-options .cost > span'],
      ['start', '#gh-apply'],
      ['start', '#gh-copy-all'],
      ['cards', '#budget-label'],
      ['cards', '#gh-filter span'],
      ['cards', '#gh-undo span'],
      ['cards', '.brushes .hint'],
      ['skills', '[data-sort="skill"]'],
    ];
    for (const [panel, selector] of pairs) {
      const label = (await find(selector).textContent()).trim();
      const guide = await find('#guide-panel-' + panel).textContent();
      assert.ok(label && guide.includes(label), locale + ' ' + panel + ' / ' + selector + ' / ' + label);
    }
  }
  await page.goto(origin + '/shoot300k/gold/');
  await find('#gh-run').waitFor();
  assert.equal(await page.title(), 'Golden Deck for mhyk @ shoot300k');
  assert.equal(await find('#gh-out').inputValue(), '');
  assert.match(await find('#scope').innerText(), /金特性和银特性/);
  assert.equal(await find('#forget').count(), 0);
  assert.equal(await find('#how-title').innerText(), '帮助');
  assert.equal(await find('#guide-tabs [role=tab]').count(), 5);
  assert.doesNotMatch(await find('#guide-panel-start').innerText(), /日文翻译/);
  assert.equal(await find('#guide-panel-start dt').first().innerText(), '使用须知');
  const notice = find('#guide-panel-start dd').first();
  assert.match(await notice.innerText(), /试运行.*人工整理.*仅供参考/);
  assert.equal(await notice.locator('li').count(), 2);
  assert.match(await notice.locator('strong').innerText(), /使用金花（金の花びら）前.*卡牌特性和解锁等级.*自行决定/);
  assert.match(await notice.innerText(), /电脑或平板/);
  assert.equal(await find('[data-view="pick"]').innerText(), '持有卡确认');
  async function checkComparison(locale) {
    const toggle = find('[aria-controls="guide-classic"]');
    const comparison = find('#guide-classic');
    const link = comparison.locator('a');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.ok(await comparison.isHidden());
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.ok(await link.isVisible());
    assert.equal(await link.innerText(), locale === 'zh' ? '30 万分计算器 ↗' : '30万編成ツール ↗');
    assert.equal(await link.evaluate(a => a.href), origin + '/shoot300k/');
    assert.equal(await link.getAttribute('target'), '_blank');
    if (width === 390) {
      const [classic] = await Promise.all([page.waitForEvent('popup'), link.click()]);
      await classic.locator('#card-input').waitFor({ state: 'attached' });
      await classic.close();
      assert.ok(await comparison.isVisible());
    }
    const text = await comparison.innerText();
    await check('comparison-' + locale);
    await toggle.press('Enter');
    assert.ok(await comparison.isHidden());
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await find('#guide-tab-start').focus();
    return text;
  }
  assert.equal(await find('#guide-panel-start dt').nth(3).innerText(), '持有卡确认');
  const contact = find('#guide-panel-start dd:last-child .guide-contact');
  assert.match(await contact.innerText(), /^Contact/);
  assert.equal(await contact.locator('a').getAttribute('href'), 'mailto:a1sareru@outlook.jp');
  assert.equal(await contact.evaluate((el) => getComputedStyle(el).borderTopWidth), '1px');
  assert.equal(await notice.evaluate((el) => getComputedStyle(el).color),
    width === 820 ? 'rgb(238, 176, 172)' : 'rgb(147, 71, 71)');
  assert.equal(await find('#gh-notice').innerText(), '本工具由个人制作，与官方无关。');
  assert.match(await find('#guide-again').innerText(), /右上角/);
  await check('guide');
  const zhComparison = await checkComparison('zh');
  assert.match(zhComparison, /双色银.*每色 7 种.*308,400/);
  assert.match(zhComparison, /黄色.*7 种.*蓝色.*4 种.*红色和紫色各 2 种.*334,500.*285,500/);
  assert.match(zhComparison, /技能.*不如双色银稳定/);
  await contact.scrollIntoViewIfNeeded();
  await check('contact');
  if (width === 320) {
    await page.setViewportSize({ width, height: 568 });
    await click('#guide-tab-skills');
    await find('#guide-panel-skills').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    assert.ok(await find('#guide-panel-skills').evaluate((el) => el.scrollTop > 0));
    const foot = await find('.guide-foot').boundingBox();
    assert.ok(foot.y + foot.height <= 568);
    await click('#guide-tab-start');
    await find('#guide-tab-start').focus();
    await page.setViewportSize({ width, height: 920 });
  }
  await page.keyboard.press('ArrowRight');
  assert.ok(await find('#guide-panel-cards').isVisible());
  assert.match(await find('#guide-panel-cards').innerText(), /只使用 SSR/);
  assert.match(await find('#guide-panel-cards .guide-warning').innerText(), /未标等级的 SSR 重置为 Lv\.75/);
  assert.match(await find('.guide-batch strong').innerText(), /已选但未显示的卡片也在修改范围内/);
  assert.match(await find('.guide-batch').innerText(), /应用等级或退出批量调整后，勾选会清空/);
  assert.deepEqual(await find('#guide-panel-cards a').allTextContents(), ['站内版 ↗', 'BWiki版 ↗']);
  assert.deepEqual(await find('#guide-panel-cards a').evaluateAll((links) => links.map((a) => a.href)), [
    'https://a1sareru.github.io/shoot300k/',
    'https://wiki.biligame.com/mahoyaku/Shoot300k',
  ]);
  await click('#guide-tab-points');
  const scoreRows = async () => find('#guide-panel-points .guide-scores').evaluateAll((tables) =>
    tables.map((table) => Array.from(table.rows, (row) => Array.from(row.cells, (cell) => cell.textContent))),
  );
  const scores = await scoreRows();
  assert.equal(await find('#guide-panel-points dt').first().innerText(), '特性分 ＝ 本体分 ＋ 组合分');
  for (const table of scores.slice(1))
    assert.deepEqual(table[0], ['种数', '单条组合分', '累计组合分', '累计本体分']);
  assert.deepEqual(scores[0].slice(1), [['银特性', '600', '600'], ['金特性', '1,000', '1,000']]);
  assert.deepEqual(scores[1].at(-1), ['7', '3,000', '150,000', '4,200']);
  assert.deepEqual(scores[2].at(-1), ['5', '7,500', '37,500', '5,000']);
  assert.deepEqual(await find('#guide-panel-points .token').allTextContents(), ['正義', '自然', '信頼']);
  await check('points');
  await find('.guide-cross').scrollIntoViewIfNeeded();
  await check('points-cross');
  await click('#guide-tab-teams');
  const resultLabels = ['仅靠卡牌达到 35 万', '需额外获得金特性'];
  for (const label of resultLabels)
    assert.ok((await find('#guide-panel-teams').textContent()).includes('「' + label + '」'));
  assert.match(await find('#guide-panel-teams').innerText(), /任选 2 种.*排在.*任选 3 种/);
  assert.match(await find('#guide-panel-teams strong.guide-warning').innerText(), /不含育成时额外获得的金特性/);
  assert.deepEqual(await find('.guide-pair').allTextContents(), ['優雅', '★自然＋勇気', '★自然＋残酷', '勇気＋残酷']);
  assert.match(await find('#guide-panel-teams').innerText(), /Lv\.75 和 Lv\.100.*任一为粉色.*不能入队/);
  assert.equal(await find('.guide-traits .token').count(), 6);
  await find('.guide-ranking').scrollIntoViewIfNeeded();
  await check('ranking');
  await find('.guide-traits').scrollIntoViewIfNeeded();
  await check('teams');
  await page.keyboard.press('Escape');
  await page.reload();
  await find('#gh-guide').waitFor();
  await click('#guide-skip');
  await click('#gh-close');
  assert.equal(await find('#gh-run').innerText(), '计算');
  assert.match(await find('#gh-out').getAttribute('placeholder'), /84,560\|80:84/);
  assert.match(await find('#cache-note').innerText(), /一键复制/);
  await checkPhoneFont('#gh-out', '13px');
  assert.deepEqual(await find('.panes button').allTextContents(), ['从30万更上一层楼', '冲击极限高分']);
  assert.equal(await find('[data-pane=mixed]').getAttribute('aria-pressed'), 'true');
  assert.equal(await find('#card-floor').inputValue(), '30');
  assert.equal(await find('#target-score').inputValue(), '35');
  assert.equal(await find('#min-traits').inputValue(), '0');
  assert.equal(await find('#any-traits').inputValue(), '0');
  await checkPhoneFont('#card-floor', '13px');
  async function checkModeSizes() {
    const modes = await find('.panes').boundingBox();
    assert.ok(modes.width <= width - 8 && Math.abs(modes.x + modes.width / 2 - width / 2) < 2);
    const sizes = await find('.panes').evaluate(async el => {
      await Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished));
      return ['true', 'false'].map(pressed =>
        parseFloat(getComputedStyle(el.querySelector('[aria-pressed="' + pressed + '"] b')).fontSize));
    });
    assert.ok(sizes[0] > sizes[1], 'selected mode should be larger');
  }
  await checkModeSizes();
  assert.match(await find('#limits-tip').innerText(), /与卡牌不重复.*最少.*任选/);
  await check('target-start');
  await click('[data-pane=pure]');
  assert.match(await find('#scope').innerText(), /Lv\.75 和 Lv\.100.*都必须属于恒常五色/);
  assert.match(await find('#scope').innerText(), /只计恒常五色的金特性.*Lv\.100/);
  await checkPhoneFont('#threshold', '13px');
  if (mobile) {
    assert.equal(await find('[data-choose=map]').innerText(), '育成地点(1)');
    assert.equal(await find('[data-choose=people]').innerText(), '育成角色(12)');
  }
  await checkModeSizes();
  await check('start');
  const foot = await find('#gh-credit').boundingBox();
  assert.ok(Math.abs(foot.y + foot.height - 920) < 3);
  if (!mobile) {
    await find('#castle-info').hover();
  } else await find('#castle-info').tap();
  assert.ok(await find('#castle-tip').isVisible());
  await check('castle');
  await page.keyboard.press('Escape');
  await click('[data-choose=people]');
  assert.equal(await find('#gh-people input:checked').count(), 12);
  assert.ok(await find('#gh-people [data-option=Arthur]').isChecked());
  assert.equal(await find('[data-act=done]').count(), 0);
  await click('#gh-people [data-option=Arthur]');
  assert.equal(await find('#gh-people input:checked').count(), 11);
  if (mobile) assert.equal(await find('[data-choose=people]').innerText(), '育成角色(11)');
  assert.ok(await find('#castle-info').isHidden());
  await click('#gh-people [data-act=clear]');
  assert.equal(await find('#gh-people input:checked').count(), 0);
  await click('#gh-people [data-act=default]');
  assert.equal(await find('#gh-people input:checked').count(), 12);
  assert.ok(await find('#castle-info').isVisible());
  await click('[data-choose=people]');
  await page.evaluate(() => {
    const key = 'shoot300k.gold.v1';
    const state = JSON.parse(localStorage.getItem(key));
    state.people = []; // The prior version only persisted the preset flag.
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await find('#gh-run').waitFor();
  await page.evaluate(() => localStorage.setItem('cardInput', '42'));
  await click('#gh-lang');
  await click('[data-locale=ja]');
  assert.equal(await page.title(), 'Golden Deck for mhyk @ shoot300k');
  assert.equal(await find('[data-view=pick]').innerText(), '所持カードチェッカー');
  assert.equal(await find('#gh-lang').getAttribute('aria-label'), '言語を変更。現在の言語は日本語です。');
  if (mobile) {
    assert.equal(await find('[data-choose=map]').innerText(), 'スポット(1)');
    assert.equal(await find('[data-choose=people]').innerText(), '育成キャラ(12)');
    assert.ok((await find('#gh-conditions').boundingBox()).height < 35);
  }
  assert.equal(await find('[data-choose=scoring]').getAttribute('aria-label'), 'スキル評価 OFF');
  await click('[data-choose=scoring]');
  assert.ok(await find('#gh-useweights').isVisible());
  assert.ok(!(await find('#gh-useweights').isChecked()));
  assert.equal(await find('#gh-wlabel').innerText(), 'スキル評価を使う');
  await check('scoring-off-ja');
  await click('#gh-wlabel span');
  assert.equal(await find('[data-choose=scoring]').getAttribute('aria-label'), 'スキル評価 ON');
  await check('scoring-on-ja');
  await click('#gh-useweights');
  await click('[data-choose=scoring]');
  await click('[data-choose=people]');
  assert.equal(await find('#gh-people input:checked').count(), 12);
  if (!mobile) await find('#gh-people [data-act=default]').hover();
  await check('preset-ja');
  await click('[data-choose=people]');
  assert.ok(await find('#gh-people').isHidden());
  assert.match(await find('#scope').innerText(), /Lv\.75とLv\.100.*どちらも恒常の5色/);
  assert.match(await find('#scope').innerText(), /ピンク以外の金枠特性.*Lv\.100.*フレンド枠/);
  await click('#gh-run');
  assert.match(await find('#status').innerText(), /対象のSSRをあと4枚/);
  await check('shortage-ja');
  await click('#gh-lang');
  await click('[data-locale=zh]');
  await apply('84，560,893,1071,4,84');
  await click('[data-view=trial]');
  assert.equal(await find('.trial-total output').innerText(), '0 分');
  await check('trial-empty');
  await click('.trial-pick');
  await find('.trial-search').fill('84');
  await click('.trial-list [data-card="84"]');
  assert.equal(await find('.trial-slot select').inputValue(), '75');
  await click('.trial-friend input');
  await find('.trial-pick').last().click();
  assert.equal(await find('.trial-list [data-card="84"]').count(), 0);
  await click('.trial-list [data-card="560"]');
  await click('.trial-choice:first-child summary');
  await click('[data-route=map][data-value="2"]');
  await click('.trial-choice:last-child summary');
  await click('[data-route=person][data-value="White"]');
  await click('.trial-training input');
  const manualScore = await find('.trial-total output').innerText();
  await page.reload();
  await click('[data-view=trial]');
  assert.equal(await find('.trial-total output').innerText(), manualScore);
  assert.ok(!(await find('.trial-friend input').isChecked()));
  assert.equal(await find('.trial-training input:checked').count(), 1);
  await click('[data-view=calc]');
  assert.equal(await find('#gh-out').inputValue(), '84,560,893,1071,4|-');
  assert.equal(await copyBackup(), '84,560,893,1071,4|-');
  assert.equal(await find('.entry-row textarea').count(), 1);
  assert.equal(await find('.entry-row button').count(), 1);
  assert.equal(await find('.level-glow span').textContent(), '-');
  assert.equal(await find('#gh-paste-all').count(), 0);
  await find('#gh-out').fill('ID: 84,560\nLv: 80:84');
  assert.ok(await find('#gh-apply').isEnabled());
  await click('#gh-back');
  assert.equal(await find('#gh-out').inputValue(), '84,560,893,1071,4|-');
  await run();
  assert.match(await find('#stats').innerText(), /21 队/);
  assert.match(await find('.group>summary').first().innerText(), /969,000/);
  const parts = find('.score-parts').first().locator('span');
  assert.deepEqual(await parts.allTextContents(), ['本体分 18,000', ' · 异色组合分 900,000', ' · 同色组合分 51,000']);
  assert.ok(await parts.evaluateAll(items => items.every(el => el.offsetHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1)));
  assert.ok(await find('.group[open] .option').count());
  assert.doesNotMatch(await find('.group[open] .option').first().innerText(), /^[①②③]/);
  async function checkImage() {
    const body = find('.group[open] > .team-detail').first();
    const ids = await body.locator(':scope > .crew .card-link').evaluateAll(
      links => links.map(a => a.href.split('_').pop()),
    );
    const events = await body.locator(':scope > .routes .ep, :scope > .external > .routes .ep').count();
    const expected = await body.evaluate(el => {
      const result = el.querySelector(':scope > .external') || el;
      return Array.from(result.querySelectorAll(
        ':scope > .route-head .tagset, :scope > .routes .ep-title, :scope > .routes .option, :scope > .token-row, :scope > .routes .token',
      ), node => node.matches('.token') ? node.querySelector('[lang=ja]').textContent : node.firstChild.textContent);
    });
    await page.evaluate(() => {
      const proto = CanvasRenderingContext2D.prototype;
      const original = proto.fillText;
      const lines = [];
      const colors = {};
      proto.fillText = function (text, ...args) {
        lines.push(text);
        (colors[text] ??= []).push(this.fillStyle);
        original.call(this, text, ...args);
      };
      window.readImage = () => {
        proto.fillText = original;
        return { text: lines.join(''), colors };
      };
    });
    await require('./teamImage.cjs')(page, body.locator('.save-team').first(), ids, 780 + events * 62);
    const rendered = await page.evaluate(() => window.readImage());
    for (const text of expected) assert.ok(rendered.text.includes(text), text);
    const palette = { tone1: '#6c4900', tone2: '#922c3a', tone3: '#11603e', tone4: '#205688', tone5: '#68399b', tone6: '#8b285a' };
    const tokens = await body.evaluate(el => Array.from(el.querySelectorAll(
      ':scope > .crew .token, :scope > .external .token, :scope > .routes .token, :scope > .route-head .token',
    ), t => [t.querySelector('[lang=ja]').textContent, t.className.match(/tone\d/)[0]]));
    for (const [name, tone] of tokens) assert.ok(rendered.colors[name]?.includes(palette[tone]), name + ' ' + tone);
  }
  await checkImage();
  await check('pure');
  const score = find('.trial-total output');
  const trialLevels = () => find('.trial-slot select').evaluateAll(inputs => inputs.map(el => Number(el.value)));
  const cardPoints = await find('.group[open] .card-points').first().innerText();
  await click('.group[open] .trial-import');
  assert.ok(cardPoints.endsWith(await score.innerText()));
  assert.deepEqual(await trialLevels(), [100, 100, 100, 100, 100]);
  assert.equal(await find('.trial-training input:checked').count(), 0);
  assert.ok(await find('.trial-recommended').count());
  if (mobile) {
    const height = width === 320 ? 568 : 640;
    await page.setViewportSize({ width, height });
    const tops = await find('.trial-pick').evaluateAll(items => items.map(el => el.getBoundingClientRect().top));
    assert.equal(new Set(tops).size, 1);
    assert.equal(await find('.trial-source-row').count(), 3);
    const total = await score.boundingBox();
    assert.ok(total.y + total.height <= height, JSON.stringify(total));
    if (process.env.GOLD_SHOTS) await page.screenshot({ path: path.join(process.env.GOLD_SHOTS, `gold-${width}-screen.png`) });
    await page.setViewportSize({ width, height: 920 });
    await click('.trial-pick');
    await click('.trial-remove');
    assert.equal(await find('.trial-slot select').count(), 4);
    await click('[data-view=calc]');
    await click('.group[open] .trial-import');
  }
  await check('trial-pure');
  await click('[data-view=calc]');
  assert.equal(await find('.group').count(), 20);
  const icon = find('.group[open] .borrower img');
  assert.equal(await icon.getAttribute('src'), await find('.group[open] .roster:has(span.tap) img').first().getAttribute('src'));
  await find('.group > summary').nth(1).click();
  assert.equal(await find('.group[open]').count(), 2);
  await find('.group > summary').first().click();
  assert.equal(await find('.group[open]').count(), 1);
  await find('.group > summary').first().click();
  await find('.group > summary').nth(1).click();
  assert.equal(await find('.more-teams').innerText(), '再加载 1 队');
  await click('.more-teams');
  await find('.group[data-rank="21"]').waitFor();
  await find('.more-teams').waitFor({ state: 'hidden' });
  await find('#gh-cases').evaluate(el => el.scrollTop = 0);
  await click('#gh-lang');
  await click('[data-locale=ja]');
  assert.match(await find('.group[open] > summary').innerText(), /フレンド枠 Lv\.100/);
  assert.equal(await find('#pages button:last-child').getAttribute('aria-label'), '次のページへ');
  assert.match(await find('#pages label').innerText(), /組目から表示/);
  await find('#pages input').fill('3');
  await find('#pages input').press('Enter');
  await find('#cancel').waitFor({ state: 'hidden' });
  assert.match(await find('#pages .hint').innerText(), /^3–/);
  await click('#pages button:first-child');
  await find('#cancel').waitFor({ state: 'hidden' });
  await check('pure-ja');
  await click('#gh-lang');
  await click('[data-locale=zh]');
  await click('#gh-pricing');
  await find('#cancel').waitFor({ state: 'hidden' });
  assert.equal(await find('[data-rank=fees]').textContent(), '金花升序');
  await click('[data-rank=fees]');
  await find('#cancel').waitFor({ state: 'hidden' });
  assert.match(await find('#stats').innerText(), /金花目录/);
  await click('#gh-pricing');
  await find('#cancel').waitFor({ state: 'hidden' });
  await click('#pages button:last-child');
  await find('.group').first().waitFor();
  await find('#cancel').waitFor({ state: 'hidden' });
  assert.equal(await find('.group').count(), 1);
  await click('#stats button');
  await click('#directory button');
  await find('#cancel').waitFor({ state: 'hidden' });
  await click('#gh-conditions [data-choose=must]');
  assert.match(await find('#must-note').innerText(), /包含全部所选卡牌/);
  assert.equal(await find('#must-unowned').innerText(), '未持有');
  assert.doesNotMatch(await find('#must-items').innerText(), /好友卡|未持有/);
  assert.equal(await find('[data-must="84"]').getAttribute('aria-describedby'), null);
  assert.equal(await find('[data-must="12"]').getAttribute('aria-describedby'), 'must-unowned');
  const unownedCard = find('#must-items label:has([data-must="12"])');
  assert.equal(await unownedCard.locator('.unowned-mark').count(), 1);
  assert.equal(await find('#must-items label:has([data-must="84"]) .unowned-mark').count(), 0);
  assert.equal(await unownedCard.locator('img').evaluate((img) => getComputedStyle(img).opacity), '1');
  await click('#gh-lang');
  await click('[data-locale=ja]');
  assert.equal(await find('#must-unowned').innerText(), '未所持');
  assert.doesNotMatch(await find('#must-items').innerText(), /フレンド枠|未所持/);
  await check('must-ja');
  await click('#gh-lang');
  await click('[data-locale=zh]');
  await checkPhoneFont('#must-search', '12px');
  await find('#must-search').fill('＃ １２');
  await click('[data-must="12"]');
  assert.match(await find('[data-choose=must]').getAttribute('aria-label'), /已指定 1 张/);
  await find('#must-search').fill('');
  await click('[data-must="42"]');
  assert.equal(await find('[data-must="42"]').isChecked(), false);
  assert.match(await find('#must-note').innerText(), /最多指定 1 张未持有/);
  for (const id of [84, 560, 893, 1071]) await click('[data-must="' + id + '"]');
  await click('[data-must="42"]');
  assert.match(await find('#must-note').innerText(), /最多指定 5 张/);
  assert.equal(await find('[data-must]:checked').count(), 5);
  await click('#gh-borrow');
  assert.equal(await find('[data-must]').count(), 4);
  assert.equal(await find('[data-must]:checked').count(), 4);
  assert.ok(await find('#must-unowned').isHidden());
  assert.match(await find('#must-update').innerText(), /已取消指定/);
  await click('#gh-borrow');
  assert.ok(!(await find('[data-must="12"]').isChecked()));
  await click('#must-clear');
  await find('#must-search').fill('＃ １２');
  await click('[data-must="12"]');
  await check('must');
  await page.keyboard.press('Escape');
  assert.equal(await find('[data-choose=must]').getAttribute('aria-expanded'), 'false');
  await run();
  assert.match(await find('.group>summary').first().innerText(), /969,000/);
  await click('[data-view=pick]');
  assert.equal(await find('#gh-num').textContent(), '已选 4 张');
  assert.equal(await find('#gh-filter span').innerText(), '两种金特性均属恒常五色');
  assert.equal(await find('#gh-find').getAttribute('placeholder'), '搜索');
  await checkPhoneFont('#gh-find', '12px');
  const { plannerData } = await import('../gold/js/cards.mjs');
  const game = plannerData(require('../public/data/card_index.json'));
  const eligible = game.cards.filter(c => game.goldTypes[c.a] && game.goldTypes[c.b]);
  assert.equal(await find('.unit:visible').count(), eligible.length);
  await click('#gh-only');
  assert.equal(await find('.unit:visible').count(), game.cards.length);
  await find('#gh-find').fill('Arthur');
  const countArthur = await find('.unit:visible').count();
  assert.ok(countArthur > 0);
  await find('#gh-find').fill('アーサー');
  assert.equal(await find('.unit:visible').count(), countArthur);
  await find('#gh-find').fill('ｱｰｻｰ');
  assert.equal(await find('.unit:visible').count(), countArthur);
  await find('#gh-find').fill('＃ １０７１');
  assert.equal(await find('.unit:visible').count(), 1);
  assert.ok(await find('[data-id="1071"]').isVisible());
  await find('#gh-find').fill('亚瑟');
  assert.equal(await find('.unit:visible').count(), 0);
  await find('#gh-find').fill('');
  assert.match(await find('[data-id="84"] .pic b').innerText(), /✓ Lv\.75/);
  await check('picker');
  await click('#gh-lang');
  await click('[data-locale=ja]');
  assert.match(await find('#old-site').innerText(), /30万編成ツールへ/);
  await click('[data-editor=tier]');
  assert.equal(await find('#edit-tip').innerText(), 'カードを選ぶたびにLv.＋5（Lv.100の次はLv.75）');
  await click('[data-id="84"]');
  assert.equal((await find('#gh-out').inputValue()).split('|')[1], '80:84');
  await click('#gh-undo');
  await check('tier-ja');
  await click('[data-editor=batch]');
  assert.match(await find('#edit-tip').innerText(), /変更後のレベル/);
  await click('[data-id="84"]');
  await click('#gh-lv-filter');
  if (!mobile) assert.ok((await find('[data-tier="80"]').boundingBox()).width <= 56);
  await check('batch-ja');
  await click('#gh-help');
  await checkGuideLabels('ja');
  assert.equal(await find('.guide-undo path').getAttribute('d'), await find('#gh-undo path').getAttribute('d'));
  await click('#gh-close');
  await click('#gh-lv-filter');
  await click('#gh-none');
  await click('#gh-lang');
  await click('[data-locale=zh]');
  await click('[data-editor=batch]');
  assert.match(await find('#batch-count').innerText(), /本批已选 0 张/);
  await find('#gh-find').fill('Shylock');
  await click('[data-id="84"]');
  await find('#gh-find').fill('カイン');
  assert.equal(await find('#batch-outside').innerText(), '其中 1 张未显示');
  assert.ok(await find('#gh-all').isEnabled());
  await click('#gh-all');
  assert.ok(await find('#gh-all').isDisabled());
  assert.equal(await find('#batch-count').innerText(), '本批已选 2 张');
  await check('batch');
  await click('#gh-help');
  await checkGuideLabels('zh');
  await click('#gh-close');
  await click('#gh-review');
  assert.equal(await find('.unit:visible').count(), 2);
  assert.equal(await find('.unit.marked:visible').count(), 2);
  await click('#gh-review');
  assert.equal(await find('#gh-find').inputValue(), 'カイン');
  await click('#gh-lv-filter');
  await click('[data-filter-lv="100"]');
  assert.equal(await find('.unit:visible').count(), 0);
  assert.equal(await find('#batch-outside').innerText(), '其中 2 张未显示');
  await click('#gh-lv-filter');
  await click('#gh-only');
  await click('[data-tier="85"]');
  assert.equal(await find('#batch-count').innerText(), '本批已选 0 张');
  assert.equal((await find('#gh-out').inputValue()).split('|')[1], '85:84,560');
  await click('#gh-undo');
  assert.equal((await find('#gh-out').inputValue()).split('|')[1], '-');
  await click('#gh-only');
  await click('#gh-all');
  await find('#gh-find').fill('Chloe');
  await click('#gh-none');
  assert.ok(await find('[data-tier="90"]').isDisabled());
  await find('#gh-find').fill('');
  await click('#gh-all');
  await click('[data-tier="90"]');
  await click('[data-view=calc]');
  assert.equal((await find('#gh-out').inputValue()).split('|')[1], '90:84,560,893,1071');
  await click('#gh-undo');
  assert.ok(await find('#gh-free-check').isChecked());
  await click('#gh-free-check');
  await find('#budget').fill('-1');
  await click('#gh-run');
  assert.match(await find('#status').innerText(), /可用金花/);
  await find('#budget').fill('2');
  await click('[data-pane=mixed]');
  assert.match(await find('#scope').innerText(), /不计入铜框和无框特性/);
  assert.ok(await find('#gh-free-check').isChecked());
  assert.ok(await find('#budget').isDisabled());
  assert.ok(await find('#budget').isHidden());
  assert.equal(await find('#budget').getAttribute('type'), 'number');
  assert.match(await find('#gh-loan').innerText(), /好友卡 Lv\./);
  if (mobile) {
    const sort = await find('#budget-options .seg').boundingBox();
    assert.ok(sort.width < width * 0.85 && Math.abs(sort.x + sort.width / 2 - width / 2) < 2);
  }
  assert.match(await find('[data-choose=people]').innerText(), mobile ? /育成角色\(不限\)/ : /不限/);
  assert.ok(await find('#castle-info').isHidden());
  const team = '6,24,379,1593,1412';
  await apply(team, '100:' + team);
  await click('[data-choose=must]');
  for (const id of team.split(',')) await click('[data-must="' + id + '"]');
  await click('[data-choose=must]');
  await find('#card-floor').fill('29.9');
  await click('#gh-run');
  assert.match(await find('#status').innerText(), /30 万/);
  await find('#card-floor').fill('32.95');
  await find('#target-score').fill('36.5');
  await page.reload();
  await find('#gh-run').waitFor();
  assert.equal(await find('#card-floor').inputValue(), '32.95');
  assert.equal(await find('#target-score').inputValue(), '36.5');
  await run();
  assert.match(await find('.group[open]>summary').innerText(), /329,500.*7\+6\+1\+1/s);
  assert.match(await find('.group[open] .plan-info').innerText(), /36.5 万还差 35,500/);
  assert.deepEqual(await find('#shown-needed option').allTextContents(),
    ['最少种数不限', '最少需 1 种', '最少需 2 种', '需 3 种及以上']);
  await click('#gh-help');
  await click('#guide-tab-teams');
  assert.match(await find('#guide-panel-teams').innerText(), /「仅靠卡牌达到 36.5 万」/);
  await click('#gh-close');
  await check('target-external');
  await find('#shown-needed').selectOption('2');
  await find('#cancel').waitFor({ state: 'hidden' });
  assert.equal(await find('.group').count(), 0);
  await find('#shown-needed').selectOption('1');
  await find('#cancel').waitFor({ state: 'hidden' });
  assert.equal(await find('.group').count(), 1);
  await find('#shown-floor').fill('33');
  await find('#shown-floor').press('Enter');
  await find('#shown-floor').blur();
  await find('#cancel').waitFor({ state: 'hidden' });
  assert.equal(await find('.group').count(), 0);
  await find('#target-score').fill('32.95');
  await run();
  assert.match(await find('#stats').innerText(), /仅靠卡牌达到 32.95 万/);
  await find('#target-score').fill('35');
  await find('#card-floor').fill('30');
  await click('[data-choose=must]');
  await click('#must-clear');
  await click('[data-choose=must]');
  await find('#min-traits').selectOption('1');
  await find('#any-traits').selectOption('2');
  await apply('114,449,1475,1644,4', '100：114');
  assert.equal(await find('.level-glow span').textContent(), '100:114');
  assert.equal(await copyBackup(), '114,449,1475,1644,4|100:114');
  await click('[data-choose=must]');
  await find('#must-search').fill('1075');
  await click('[data-must="1075"]');
  await page.reload();
  await find('#gh-run').waitFor();
  const savedCards = await page.evaluate(() => JSON.parse(localStorage.getItem('shoot300k.gold.v1')));
  assert.deepEqual(savedCards.mixedMust, [1075]);
  assert.deepEqual(savedCards.must, [12]);
  await click('[data-choose=must]');
  assert.ok(await find('[data-must="1075"]').isChecked());
  await click('[data-choose=must]');
  await run();
  assert.match(await find('#gh-cases').innerText(), /352,500/);
  assert.equal(await find('.group[open] .borrower img').first().getAttribute('src'), '../public/images/card_icons/Card_icon_1075.png');
  await click('[data-choose=must]');
  await click('#must-clear');
  await click('[data-choose=must]');
  await run();
  assert.doesNotMatch(await find('#gh-cases').textContent(), /\[object /);
  assert.equal(await find('.group[open] .skill').count(), 10);
  assert.ok(await find('.group[open] .source-star').first().isVisible());
  assert.match(await find('#sources-key').innerText(), /育成时的金特性来源/);
  assert.match(await find('.group[open]>summary .flower').first().innerText(), /金花 × 5/);
  await check('mixed');
  await click('.group[open] .trial-import');
  assert.equal(await score.innerText(), '352,500 分');
  assert.deepEqual(await trialLevels(), [100, 100, 75, 75, 100]);
  await click('[data-view=calc]');
  await click('.group[open] .option-detail .trial-import');
  assert.equal(await score.innerText(), '329,500 分');
  await click('[data-view=calc]');
  await checkImage();
  await click('.group[open] .skill');
  assert.match(await find('.effect').innerText(), /Lv.5/);
  assert.match(await find('.effect .skill-full').innerText(), /「.+」/);
  await click('#gh-cases .compare-btn');
  assert.equal(await find('#gh-pinned .roster').count(), 5);
  await click('#gh-return');
  await click('#gh-free-check');
  await find('#budget').fill('0');
  if (mobile) {
    await click('[data-step=up]');
    assert.equal(await find('#budget').inputValue(), '1');
    await click('[data-step=down]');
    assert.equal(await find('#budget').inputValue(), '0');
  } else {
    assert.ok(await find('[data-step=up]').isHidden());
  }
  await find('#budget').press('ArrowUp');
  assert.equal(await find('#budget').inputValue(), '1');
  await find('#budget').press('ArrowDown');
  await find('#budget').press('ArrowDown');
  assert.equal(await find('#budget').inputValue(), '0');
  await page.reload();
  await find('#gh-run').waitFor();
  assert.ok(!(await find('#gh-free-check').isChecked()));
  assert.equal(await find('#budget').inputValue(), '0');
  assert.ok(await find('#budget').isVisible());
  await run();
  assert.match(await find('#advice').innerText(), /金花 × 5/);
  const sections = await find('#stats .seg button').allTextContents();
  assert.equal(sections.length, resultLabels.length);
  for (const [i, label] of resultLabels.entries()) assert.ok(sections[i].startsWith(label));
  async function checkTraitChoices(summary, one, two) {
    assert.equal(await find('.group[open] > summary .coverage').innerText(), summary);
    const rows = find('.group[open] .external > .token-row');
    assert.equal(await rows.count(), 2);
    for (const [row, label, count] of [[rows.first(), one, 4], [rows.last(), two, 8]]) {
      assert.ok((await row.innerText()).startsWith(label));
      assert.equal(await row.locator('.token').count(), count);
      assert.ok((await row.locator('.tagset').boundingBox()).y > (await row.boundingBox()).y + 12);
    }
  }
  await checkImage();
  await checkTraitChoices(
    '额外金特性 · 任选 2 种达 35 万，最少 1 种',
    '以下金特性中任选 1 种即可达到 35 万分',
    '或从以下金特性中任选 2 种',
  );
  assert.match(await find('.group[open] .external').innerText(), /8 种中有 4 种能达标/);
  await check('external');
  await click('#gh-lang');
  await click('[data-locale=ja]');
  assert.match(await find('#scope').innerText(), /金枠特性と銀枠特性/);
  assert.match(await find('.group[open]>summary').innerText(), /^329,500/);
  await checkTraitChoices(
    '金枠特性を追加して35万達成・どれでも2種類、最少1種類',
    '以下の金枠特性のうち、いずれか1種類で35万達成',
    'または、以下の金枠特性のうち、どの2種類でも達成',
  );
  await checkImage();
  assert.match(await find('#sources-key').innerText(), /スポットエピ/);
  assert.doesNotMatch(await find('#gh-result').innerText(), /金特性|銀特性|育成時の|\d点|育成先|[①②③]/);
  assert.match(await find('#advice').innerText(), /^現在の条件では、カードだけでの最高スコアは329,500です。\s*あと/);
  await check('external-ja');
  await click('.group[open] .trial-import');
  assert.equal(await score.innerText(), '329,500');
  assert.deepEqual(await trialLevels(), [100, 75, 75, 75, 100]);
  assert.equal(await find('.trial-training input:checked').count(), 0);
  const goldCounts = () => find('.trial-card-tags').evaluateAll(cards =>
    cards.map(card => card.firstElementChild.querySelectorAll('input').length));
  assert.deepEqual(await goldCounts(), [2, 1, 1, 1, 2]);
  if (mobile) {
    assert.deepEqual(await find('.trial-kind').allTextContents(), ['金枠特性', '銀枠特性']);
    const y = await find('.trial-card-tags > :last-child').evaluateAll(tags =>
      tags.map(tag => tag.getBoundingClientRect().top));
    assert.equal(new Set(y).size, 1);
    assert.equal(await find('.trial-locked:visible').count(), 3);
  }
  const branches = find('.trial-ep').filter({ hasText: 'ホワイトを探せ！' }).locator('input');
  await branches.first().check();
  assert.notEqual(await score.innerText(), '329,500');
  const tagLayout = () => find('.trial-slot .trial-tag').evaluateAll(tags =>
    tags.map(tag => [tag.offsetLeft, tag.offsetTop, tag.offsetWidth, tag.offsetHeight]));
  const beforeBranch = await tagLayout();
  await branches.last().check();
  assert.ok(await find('.trial-slot .duplicate').count());
  assert.deepEqual(await tagLayout(), beforeBranch);
  assert.equal(await branches.first().isChecked(), false);
  await check('trial-ja');
  await click('.trial-choice:first-child summary');
  await click('[data-route=map][data-value="1"]');
  assert.ok(await branches.last().isChecked());
  assert.equal(await find('[data-route=map] input:checked').count(), 1);
  await click('.trial-training button');
  assert.equal(await score.innerText(), '329,500');
  await find('.trial-slot select').nth(1).selectOption('100');
  assert.deepEqual(await goldCounts(), [2, 2, 1, 1, 2]);
  assert.equal(await score.innerText(), '352,500');
  await click('.trial-slot .trial-tag');
  assert.notEqual(await score.innerText(), '352,500');
  await find('.trial-pick').last().click();
  await find('.trial-search').fill('114');
  await click('.trial-list [data-card="114"]');
  assert.ok(await find('.trial-slot .duplicate').count());
  await click('.trial-pick');
  await find('.trial-search').fill('1075');
  assert.equal(await find('.trial-list [data-card="1075"]').count(), 0);
  await click('.trial-dialog .bar button:last-child');
  await click('[data-view=calc]');
  assert.equal(await find('#gh-out').inputValue(), '114,449,1475,1644,4|100:114');
  assert.ok(await find('.group[open]').count());
  assert.equal(await find('#min-traits').inputValue(), '1');
  assert.equal(await find('#any-traits').inputValue(), '2');
  const example = find('.group > summary').filter({ hasText: '35万達成・どれでも3種類、最少2種類' }).first();
  assert.equal(await example.count(), 0);
  await find('#any-traits').selectOption('3');
  await run();
  await example.click();
  assert.equal(await find('.group[open]').count(), 2);
  const expanded = example.locator('..');
  assert.equal(await expanded.locator('.external .more > .tagset').count(), 18);
  assert.match(await expanded.locator('.external').innerText(), /21通りのうち18通り/);
  assert.match(await expanded.locator('.external').innerText(), /以下の金枠特性のうち、どの3種類でも35万達成/);
  assert.equal(await expanded.locator('.external > .token-row .token').count(), 7);
  await check('pairs-ja');
  await apply('114,449,1475,1644,4', '100:114,449');
  await run();
  await click('#stats .seg button:last-child');
  await find('#cancel').waitFor({ state: 'hidden' });
  if (mobile) await click('.group > summary');
  assert.match(await find('.group[open]>summary').innerText(), /^341,000/);
  assert.equal(await find('.group[open] .coverage').innerText(), 'おすすめルートの金枠特性をどれでも1種類追加すれば35万達成');
  assert.equal(await find('.group[open] .external > .token-row').count(), 1);
  assert.equal(await find('.group[open] .external > .token-row .token').count(), 8);
  await check('any-ja');
  await apply('114,449,1475,1644,4', '100:114');
  await run();
  await click('#gh-lang');
  await click('[data-locale=zh]');
  await click('[data-choose=skills]');
  await check('skills');
  const rule = (group) => find('[data-sfilter=' + group + ']');
  const skill = (group, key) => find('#skill-items-' + group + ' [data-skill-key="' + key + '"]');
  const summary = (group) => find('[data-rule=' + group + '] .skill-summary');
  assert.equal(await find('#skill-groups [role=switch]').count(), 0);
  assert.ok(!(await rule('all').isChecked()));
  assert.ok(!(await rule('some').isChecked()));
  await rule('all').check();
  await skill('all', '休息-1').check();
  const chosen = await summary('all').innerText();
  assert.ok(chosen);
  await click('[data-fold-skills=all]');
  assert.ok(await find('#skill-items-all').isHidden());
  assert.equal(await summary('all').innerText(), chosen);
  await rule('some').check();
  await skill('some', '体力-1').check();
  assert.match(await find('[data-choose=skills]').getAttribute('aria-label'), /2$/);
  await check('skills-some');
  assert.ok(await find('[data-rule=some] .cost + [data-clear-skills=some]').isVisible());
  assert.ok((await find('[data-clear-skills=some]').boundingBox()).height < 24);
  await rule('all').uncheck();
  assert.ok(await summary('all').isHidden());
  assert.equal(await summary('all').textContent(), '');
  assert.match(await find('[data-choose=skills]').getAttribute('aria-label'), /1$/);
  await rule('all').check();
  assert.ok(await skill('all', '休息-1').isChecked());
  assert.ok(await skill('some', '体力-1').isChecked());
  await click('[data-clear-skills=some]');
  assert.ok(!(await skill('some', '体力-1').isChecked()));
  assert.ok(await find('[data-clear-skills=some]').isDisabled());
  assert.ok(await skill('all', '休息-1').isChecked());
  await rule('some').uncheck();
  await click('[data-fold-skills=all]');
  assert.ok(await find('[data-choose=must]').isVisible());
  await click('#skill-help');
  assert.ok(await find('#guide-panel-skills').isVisible());
  assert.equal(await find('.skill-definition').count(), 16);
  await click('#gh-close');
  await click('[data-choose=scoring]');
  assert.ok(await find('#skill-groups').isHidden());
  assert.ok(await find('#gh-useweights').isVisible());
  assert.ok(!(await find('#gh-useweights').isChecked()));
  assert.ok(await find('[data-sort=skill]').isDisabled());
  assert.equal(await find('#gh-skitems input').count(), 0);
  assert.ok(await find('#score-reset').isHidden());
  await click('#gh-useweights');
  assert.ok(await find('[data-sort=skill]').isEnabled());
  await click('[data-sort=skill]');
  assert.ok(await find('#gh-useweights').isChecked());
  assert.ok(await find('#score-reset').isVisible());
  assert.equal(await find('#gh-skitems input').count(), 16);
  await check('scoring');
  await click('#gh-free-check');
  await run();
  assert.match(await find('#gh-cases').innerText(), /技能评分/);
  await click('[data-choose=map]');
  await check('map');
  await click('#gh-map [data-act=clear]');
  if (mobile) assert.equal(await find('[data-choose=map]').innerText(), '育成地点(不限)');
  await click('#gh-map [data-option="1"]');
  await click('[data-choose=people]');
  await click('#gh-people [data-act=clear]');
  await click('[data-option="Rutile"]');
  await run();
  assert.match(await find('#gh-cases').innerText(), /オズの爪痕/);
  await click('#gh-lang');
  await click('[data-locale=ja]');
  assert.match(await find('#gh-help').textContent(), /ヘルプ必読/);
  assert.equal(await find('#gh-notice').innerText(), '本ツールは個人制作であり、公式とは一切関係ありません。');
  assert.doesNotMatch(await find('#gh-notice').innerText(), /不自然|日本語/);
  assert.match(await find('#budget-label').innerText(), /使える金花/);
  await check('ja');
  await click('[data-choose=scoring]');
  await find('#gh-skitems input[type=number]').first().fill('37');
  await click('[data-choose=skills]');
  await rule('some').check();
  await skill('some', '体力-1').check();
  if (mobile) {
    assert.equal(await find('[data-choose=people]').innerText(), '育成キャラ(1)');
    assert.ok((await find('#gh-conditions').boundingBox()).height < 35);
  }
  await check('groups-ja');
  await click('[data-fold-skills=some]');
  await check('folded-ja');
  await rule('some').uncheck();
  await check('paused-ja');
  await click('#gh-loan');
  await click('#gh-borrow');
  await click('[data-view=pick]');
  await click('#gh-number');
  await click('[data-view=calc]');
  await click('[data-pane=pure]');
  await find('#threshold').fill('81.5');
  await click('[data-rank=fees]');
  if (await find('#gh-skills').isHidden()) await click('[data-choose=skills]');
  await rule('all').check();
  await skill('all', '属性-3').check();
  await click('[data-pane=mixed]');
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('shoot300k.gold.v1')));
  assert.deepEqual(before.map, [1]);
  assert.deepEqual(before.mixedPeople, ['Rutile']);
  assert.equal(before.castlePreset, true);
  assert.equal(before.people.length, 12);
  assert.deepEqual(before.must, []);
  assert.deepEqual(before.filters.mixed.all, ['休息-1']);
  assert.deepEqual(before.filters.mixed.some, ['体力-1']);
  assert.deepEqual(before.filters.mixed.enabled, { all: true, some: false });
  assert.deepEqual(before.filters.mixed.expanded, { all: false, some: false });
  assert.deepEqual(before.filters.pure.all, ['属性-3']);
  assert.equal(before.filters.mixed.weight['体力-1'], 37);
  assert.equal(before.filters.mixed.weighted, true);
  assert.equal(before.filters.pure.weighted, false);
  assert.equal(before.budget, '0');
  assert.equal(before.sort, 'skill');
  assert.equal(before.goldOnly, false);
  assert.equal(before.loanLevel, 75);
  assert.equal(before.numbers, true);
  assert.equal(before.allowLoan, false);
  assert.equal(before.threshold, '81.5');
  assert.equal(before.rank, 'fees');
  assert.equal(before.fees, true);
  await find('#gh-out').fill('114,449,1475,1644,4|85:449'); // Unapplied input should not replace the inventory.
  await page.reload();
  await find('#gh-run').waitFor();
  assert.ok(await find('#gh-guide').isHidden());
  assert.equal(await find('#gh-out').inputValue(), '114,449,1475,1644,4|100:114');
  assert.match(await find('#cache-note').innerText(), /消える/);
  assert.ok(await find('#gh-free-check').isChecked());
  assert.ok(await find('#gh-loan').isDisabled());
  assert.match(await find('#gh-loan').innerText(), /75/);
  assert.equal(await find('#gh-skitems input[type=number]').first().inputValue(), '37');
  assert.ok(await find('#gh-useweights').isChecked());
  await click('#gh-useweights');
  await page.reload();
  await find('#gh-run').waitFor();
  assert.equal(await find('[data-choose=scoring]').getAttribute('aria-label'), 'スキル評価 OFF');
  assert.ok(await find('[data-sort=skill]').isDisabled());
  assert.equal(await find('[data-sort=fees]').getAttribute('aria-pressed'), 'true');
  await click('[data-choose=scoring]');
  assert.ok(!(await find('#gh-useweights').isChecked()));
  await click('#gh-useweights');
  assert.equal(await find('#gh-skitems input[type=number]').first().inputValue(), '37');
  await click('[data-sort=skill]');
  await click('[data-choose=skills]');
  assert.ok(await find('#score-reset').isHidden());
  assert.ok(await rule('all').isChecked());
  assert.ok(await find('#skill-items-all').isHidden());
  assert.equal(await summary('all').innerText(), '休む');
  assert.ok(await summary('some').isHidden());
  await rule('some').check();
  assert.ok(await skill('some', '体力-1').isChecked());
  await rule('some').uncheck();
  await click('[data-pane=pure]');
  assert.ok(await find('#budget').isVisible());
  assert.equal(await find('#budget').inputValue(), '2');
  assert.equal(await find('#threshold').inputValue(), '81.5');
  assert.equal(await find('[data-rank=fees]').getAttribute('aria-pressed'), 'true');
  assert.ok(await skill('all', '属性-3').isChecked());
  await click('[data-choose=must]');
  assert.equal(await find('[data-must="12"]').count(), 0);
  await click('[data-choose=must]');
  await click('[data-pane=mixed]');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('shoot300k.gold.v1'))), before);
  await click('#gh-borrow');
  assert.equal(await page.evaluate(() => localStorage.getItem('cardInput')), '42');
  await find('#gh-out').fill('114');
  assert.match(await find('#gh-report').innerText(), /一覧にないカードは所持カードから外れます/);
  await find('#gh-out').fill('114,449,1475,1644,4|80:4');
  assert.ok(await find('#gh-apply').isDisabled());
  assert.match(await find('#gh-report').innerText(), /4はSSRではありません/);
  await find('#gh-out').fill('114,449,1475,1644,4|80:84');
  assert.match(await find('#gh-report').innerText(), /84が「所持カードの番号」にありません/);
  await find('#gh-out').fill('114,449,1475,1644,4|80:114;95:114');
  assert.match(await find('#gh-report').innerText(), /複数のレベル/);
  await find('#gh-out').fill('114,449,1475,1644,4|79:114');
  assert.match(await find('#gh-report').innerText(), /75・80・85・90・95・100.*80:1075,90;95:893;100:114/);
  await find('#gh-out').fill('114,449,1475,1644,4|85:449');
  assert.match(await find('#gh-report').innerText(), /1枚がLv.75に戻ります/);
  await click('#gh-back');
  await click('#gh-help');
  assert.match(await find('#gh-guide').innerText(), /グランヴェル城/);
  assert.equal(await find('#how-title').innerText(), 'ヘルプ');
  assert.ok(await find('#guide-skip').isChecked());
  await check('guide-ja');
  const jaComparison = await checkComparison('ja');
  assert.match(jaComparison, /銀枠特性を2色.*7種類ずつ.*308,400/);
  assert.match(jaComparison, /黄7種類.*青4種類.*赤と紫が各2種類.*334,500.*285,500/);
  assert.match(jaComparison, /スキル.*安定/);
  assert.match(await notice.innerText(), /PC・タブレット/);
  assert.match(await contact.innerText(), /Contact/);
  await contact.scrollIntoViewIfNeeded();
  await check('contact-ja');
  assert.deepEqual(await find('.panes button').allTextContents(), ['30万からもう一歩', '限界まで伸ばそう']);
  assert.equal(await find('#guide-panel-start dt').nth(3).innerText(), '所持カードをチェック');
  assert.equal(await notice.locator('li').count(), 2);
  assert.match(await notice.innerText(), /^現在β版のため/);
  assert.equal(await notice.locator('strong').innerText(), '金花（金の花びら）を使う前に、ゲーム内でカードの特性と解放レベルをご確認ください。');
  assert.doesNotMatch(await notice.innerText(), /非公式|休憩|手作業/);
  assert.match(await find('#guide-panel-start').innerText(), /初期値はLv\.75/);
  assert.match(await find('#guide-panel-start').innerText(), /「編成を探す」の「所持カードの番号」/);
  assert.match(await find('#guide-panel-start').innerText(), /おすすめ\(お城\)/);
  await click('#guide-tab-cards');
  assert.equal(await find('#guide-panel-cards a').count(), 1);
  assert.match(await find('#guide-panel-cards a').innerText(), /スコア30万を目指す編成ツール/);
  assert.match(await find('#guide-panel-cards').innerText(), /レベル\(まとめて\)/);
  assert.match(await find('.guide-batch strong').innerText(), /選択したまま非表示になったカードも変更の対象/);
  assert.match(await find('.guide-batch').innerText(), /選択は解除されます/);
  assert.match(await find('#guide-panel-cards strong.guide-warning').innerText(), /記載のないSSRはすべてLv\.75に戻ります/);
  await check('cards-ja');
  await click('#guide-tab-teams');
  assert.match(await find('#guide-panel-teams strong.guide-warning').innerText(), /追加する前の値/);
  assert.match(await find('#guide-panel-teams').innerText(), /Lv\.75とLv\.100.*どちらか一方でもピンク.*使えません/);
  assert.match(await find('#guide-panel-teams').innerText(), /どれでも2種類.*どれでも3種類.*より上/);
  assert.deepEqual(await find('.guide-pair').allTextContents(), ['優雅', '★自然＋勇気', '★自然＋残酷', '勇気＋残酷']);
  assert.equal(await find('.guide-pair .person').count(), 1);
  assert.equal(await find('.guide-pair .success').count(), 2);
  assert.equal(await find('.guide-pair .spot').count(), 4);
  await find('.guide-requirements').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await check('teams-ja');
  await click('#guide-tab-skills');
  assert.match(await find('#guide-panel-skills').innerText(), /スキル評価/);
  assert.equal(await find('#guide-panel-teams ol li').count(), 3);
  await check('skills-ja');
  await click('#guide-tab-points');
  assert.match(await find('#guide-panel-points').innerText(), /恒常の5色/);
  assert.match(await find('#guide-panel-points summary').first().innerText(), /ボーナス計算例/);
  const jaScores = await scoreRows();
  for (const i of [1, 2]) assert.deepEqual(jaScores[i].slice(1), scores[i].slice(1));
  await check('points-ja');
  await click('#guide-skip');
  await click('#gh-close');
  await page.reload();
  await find('#gh-guide').waitFor();
  assert.equal((await find('#gh-out').inputValue()).split('|')[1], '100:114');
  await click('#gh-close');
  // Simulate a cache from the two-list editor, including a duplicate selection.
  await page.evaluate(() => {
    const key = 'shoot300k.gold.v1';
    const old = JSON.parse(localStorage.getItem(key));
    Object.assign(old.filters.mixed, { all: ['休息-1'], some: ['休息-1', '体力-1'], tab: 'some' });
    Object.assign(old.filters.pure, { all: ['属性-3'], some: [], tab: 'some' });
    for (const f of Object.values(old.filters)) {
      delete f.enabled;
      delete f.expanded;
    }
    delete old.targetScore;
    delete old.cardFloor;
    old.pane = 'pure';
    old.traitLimits = { min: 1, any: 2 };
    old.allowLoan = false;
    old.must = [12];
    localStorage.setItem(key, JSON.stringify(old));
  });
  await page.reload();
  await click('#gh-close');
  const migrated = await page.evaluate(() => JSON.parse(localStorage.getItem('shoot300k.gold.v1')));
  assert.equal(migrated.pane, 'mixed');
  assert.equal(migrated.cardFloor, '30');
  assert.equal(migrated.targetScore, '35');
  assert.deepEqual(migrated.traitLimits, { min: 0, any: 0 });
  assert.deepEqual(migrated.must, []);
  assert.deepEqual(migrated.filters.pure.enabled, { all: true, some: false });
  assert.deepEqual(migrated.filters.mixed.all, ['休息-1']);
  assert.deepEqual(migrated.filters.mixed.some, ['休息-1', '体力-1']);
  assert.deepEqual(migrated.filters.mixed.enabled, { all: true, some: true });
  assert.equal(migrated.levels, '100:114');
  await click('#gh-borrow');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw Error('unavailable');
    };
  });
  await click('#gh-help');
  await click('#guide-skip');
  assert.ok(await find('#guide-warning').isVisible());
  assert.ok(!(await find('#guide-skip').isChecked()));
  await click('#gh-close');
  await click('#gh-loan');
  assert.match(await find('#cache-note').innerText(), /保存できません/);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Planner ' + width + 'px passed');
};
