// Render from a snapshot so scrolling, viewport size and collapsed panels don't affect the PNG.
export async function saveTeamImage({ title, summary, members, guide = [] }) {
  const portraits = await Promise.all(members.map(async ({ image }) => {
    const pic = new Image();
    pic.src = image;
    await pic.decode();
    return pic;
  }));
  const canvas = document.createElement('canvas');
  canvas.width = 960;

  const ctx = canvas.getContext('2d');
  const ink = '#243352', accent = '#5846a1';
  // Lay out all EP options, including the ones collapsed on the results page.
  const font = size => '600 ' + size + 'px system-ui, sans-serif';
  function wrap(text, width) {
    const lines = [];
    ctx.font = font(22);
    let line = '';
    for (const char of text || '') {
      if (line && ctx.measureText(line + char).width > width) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
    if (line) lines.push(line);
    return lines;
  }
  // Resolve the page's light palette even for collapsed events and detached pinned plans.
  const palette = new Map();
  function colors(tone) {
    if (!palette.has(tone)) {
      const probe = document.createElement('span');
      probe.className = 'token ' + tone;
      probe.style.cssText = 'position:absolute;visibility:hidden;color-scheme:light';
      (document.getElementById('planner') || document.body).append(probe);
      const style = getComputedStyle(probe);
      const swatch = style.getPropertyValue('--swatch').trim();
      palette.set(tone, swatch ? [swatch, ink] : [style.backgroundColor, style.color]);
      probe.remove();
    }
    return palette.get(tone);
  }
  // Wrap between groups so a required pair always stays together.
  function badges(groups = [], width) {
    ctx.font = font(21);
    const lines = [];
    for (const group of groups) {
      const items = group.map(trait => ({
        ...trait, width: Math.ceil(ctx.measureText(trait.name).width) + 18,
      }));
      const size = items.reduce((sum, item) => sum + item.width, 0) + 28 * (items.length - 1);
      let line = lines.at(-1);
      if (!line || line.width + 10 + size > width) {
        line = { items: [], width: 0 };
        lines.push(line);
      }
      if (line.width) line.width += 10;
      items.forEach((item, i) => {
        if (i) line.width += 28;
        line.items.push({ ...item, x: line.width, plus: i > 0 });
        line.width += item.width;
      });
    }
    return lines;
  }
  function drawBadges(lines, x, y, width, right = false) {
    lines.forEach((line, i) => {
      const scale = Math.min(1, width / line.width);
      ctx.save();
      ctx.translate(x - (right ? line.width * scale : 0), y + i * 40);
      ctx.scale(scale, 1);
      for (const item of line.items) {
        const [fill, color] = colors(item.tone);
        if (item.plus) label('+', item.x - 14, 7, 24, 21, ink, 'center');
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.roundRect(item.x, -17, item.width, 34, 6);
        ctx.fill();
        label(item.name, item.x + 9, 7, item.width - 18, 21, color);
        if (item.note) label(item.note, item.x + item.width + 10, 7, width / scale - line.width - 10, 19, '#566584');
      }
      ctx.restore();
    });
  }
  let bottom = 112 + members.length * 122;
  const rows = guide.map(row => {
    const y = bottom;
    const width = row.source ? 502 : 880;
    const text = wrap(row.text, width);
    const hint = wrap(row.hint, width);
    const groups = badges(row.groups, 880);
    const rewards = badges(row.reward?.map(t => [t]), 220);
    const height = 26 + Math.max(32 * Math.max(1, text.length + hint.length) + 40 * groups.length, 40 * rewards.length);
    bottom += height + 4;
    return { ...row, text, hint, groups, rewards, y, height };
  });
  canvas.height = bottom + (rows.length ? 14 : 0);
  function label(text, x, y, width, size, color, align = 'left') {
    ctx.fillStyle = color;
    ctx.font = font(size);
    ctx.textAlign = align;
    ctx.fillText(text, x, y, width);
  }
  ctx.fillStyle = '#f1f2fa';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, canvas.width, 84);
  label(title, 32, 54, 490, 32, '#fff');
  label(summary, 928, 52, 380, 25, '#ded9ff', 'right');
  members.forEach(({ id, name, traits, status, highlight }, i) => {
    const y = 102 + i * 122;
    ctx.fillStyle = '#fff';
    ctx.fillRect(18, y, 924, 112);
    ctx.drawImage(portraits[i], 30, y + 8, 96, 96);
    label(name, 144, y + 46, 550, 26, ink);
    label('#' + id, 150, y + 85, 78, 22, '#566584');
    drawBadges(badges(traits.map(t => [t]), Infinity), 238, y + 78, 450);
    label(status, 918, y + 66, 210, 24, highlight ? '#b34232' : accent, 'right');
  });
  for (const { heading, source, text, hint, groups, rewards, y, height } of rows) {
    ctx.fillStyle = heading ? accent : source ? '#fff' : '#e4e7f8';
    ctx.fillRect(18, y, 924, height);
    if (heading) label(heading, 38, y + 38, 656, 24, '#fff');
    if (source) label(source, 38, y + 37, 130, 20, '#566584');
    const x = source ? 188 : 38;
    text.forEach((line, i) => label(line, x, y + 37 + 32 * i, 880, 22, ink));
    hint.forEach((line, i) => label(line, x, y + 37 + 32 * (text.length + i), 880, 22, source ? '#ae402e' : accent));
    drawBadges(groups, 38, y + 33 + 32 * text.length, 880);
    drawBadges(rewards, 918, y + 33, 220, true);
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG encoding failed');
  const link = document.createElement('a');
  link.download = 'shoot300k-' + members.map(m => m.id).join('-') + '.png';
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
