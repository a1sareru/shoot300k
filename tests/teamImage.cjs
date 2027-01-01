const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

module.exports = async function checkTeamImage(page, button, ids, minHeight = 722) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  assert.equal(download.suggestedFilename(), 'shoot300k-' + ids.join('-') + '.png');
  const png = await fs.readFile(await download.path());
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 960);
  assert.ok(png.readUInt32BE(20) >= minHeight);
  if (process.env.IMAGE_DIR) {
    const lang = await page.locator('html').getAttribute('lang');
    await download.saveAs(require('node:path').join(process.env.IMAGE_DIR, lang + '-' + download.suggestedFilename()));
  }
};
