'use strict';
// GOLD_STRESS=1 node tests/browser.cjs. The heap sample excludes worker and image memory.
const assert = require('node:assert/strict');

module.exports = async function stress(browser, origin, cards) {
  const ids = Object.keys(cards).filter(id => cards[id].rarity === 4);
  const page = await browser.newPage({
    locale: 'zh-CN', isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 },
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  const cpu = Number(process.env.GOLD_CPU || 4);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1024 / 1024 * 10) / 10;
  };
  const click = selector => page.locator(selector).click();
  await page.goto(origin + '/shoot300k/gold/');
  await click('#gh-close');
  await click('[data-pane=mixed]');
  for (const level of [100, 75, 'mixed']) {
    const levels = [80, 85, 90, 95, 100].map((lv, i) => {
      const group = ids.filter((_, j) => level === 'mixed' ? j % 6 === i : level === lv);
      return group.length ? lv + ':' + group.join(',') : '';
    }).filter(Boolean);
    await page.fill('#gh-out', ids.join(',') + '|' + (levels.join(';') || '-'));
    await click('#gh-apply');
    const box = await page.evaluate(() => JSON.parse(localStorage.getItem('shoot300k.gold.v1')));
    assert.equal(box.ids.split(',').length, ids.length);
    assert.equal(box.levels.split(':').length - 1, levels.length);
    const start = Date.now();
    await click('#gh-run');
    await page.waitForSelector('#stats .seg button:last-child');
    const searchMs = Date.now() - start;
    const totals = await page.locator('#stats .seg button').allTextContents();
    await click('#stats .seg button:last-child');
    await page.waitForSelector('.group > summary .coverage');
    const initialMiB = await heap();
    const metrics = await page.evaluate(async () => {
      const host = document.querySelector('#gh-cases');
      const more = document.querySelector('.more-teams');
      const times = [];
      const first = host.firstElementChild;
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const firstText = first.querySelector('summary').innerText;
      let maxShift = 0;
      for (let step = 0; step < 10; step++) {
        const anchor = host.lastElementChild;
        host.scrollTop = host.scrollHeight;
        const y = anchor.getBoundingClientRect().top;
        const t = performance.now();
        more.click();
        more.click();
        while (more.disabled) {
          if (performance.now() - t > 10000) throw Error('Stuck at ' + step);
          await frame();
        }
        times.push(performance.now() - t);
        maxShift = Math.max(maxShift, Math.abs(anchor.getBoundingClientRect().top - y));
        anchor.querySelector('summary').click();
        if (anchor.querySelectorAll('.roster').length < 5) throw Error('Missing details');
        anchor.querySelector('summary').click();
        if (host.querySelector('.team-detail')) throw Error('Retained details');
        if (host.childElementCount !== 120 + step * 100) throw Error('Wrong batch size');
      }
      if (first !== host.firstElementChild || first.innerText !== firstText) throw Error('Lost first title');
      if (![...host.children].every((el, i) => +el.dataset.rank === i + 1)) throw Error('Gap in rows');
      times.sort((a, b) => a - b);
      return { rows: host.childElementCount, nodes: host.querySelectorAll('*').length, maxShift,
        medianMs: Math.round(times[5]), maxMs: Math.round(times.at(-1)) };
    });
    const finalMiB = await heap();
    console.log({ cpu, cards: ids.length, level, totals, searchMs, initialMiB, finalMiB, ...metrics });
    assert.equal(metrics.rows, 1020);
    assert.ok(metrics.maxShift <= 2);
    await page.fill('#pages input', '3000');
    await page.press('#pages input', 'Enter');
    await page.waitForSelector('.group[data-rank="3000"]');
    assert.deepEqual(errors, []);
  }
  // Use the native Chromium find implementation on offscreen titles.
  await page.setViewportSize({ width: 1240, height: 900 });
  await page.fill('#stats input:not(#shown-floor)', '500');
  await page.press('#stats input:not(#shown-floor)', 'Enter');
  await page.waitForSelector('.group[data-rank="500"]');
  await page.waitForSelector('.more-teams:enabled');
  await click('.more-teams');
  await page.waitForSelector('.group[data-rank="600"]');
  const ranks = await page.evaluate(() => [500, 1, 600].map(n => {
    const title = document.querySelector('[data-rank="' + n + '"] > summary');
    const selection = window.getSelection();
    selection.collapse(title, 0);
    if (!window.find(title.firstChild.textContent.trim().split(/\s/)[0])) return null;
    return +selection.anchorNode.parentElement.closest('.group').dataset.rank;
  }));
  assert.deepEqual(ranks, [500, 1, 600]);
  console.log('Native find matched desktop rows', ranks);
  await page.fill('#stats input:not(#shown-floor)', '5000');
  await page.press('#stats input:not(#shown-floor)', 'Enter');
  await page.waitForSelector('#pages button.link:not([aria-label]):visible');
  await click('#pages button.link:not([aria-label])');
  await page.waitForSelector('.more-teams:enabled');
  assert.ok(await page.locator('.group').count() < 5000);
  assert.deepEqual(errors, []);
  await page.close();
};
