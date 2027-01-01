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
  let bottom = 112 + members.length * 122;
  const rows = guide.map(row => {
    const y = bottom;
    const width = row.source ? 502 : 880;
    const text = wrap(row.text, width);
    const hint = wrap(row.hint, width);
    const rewards = wrap(row.reward, 208);
    const height = 26 + 32 * Math.max(1, text.length + hint.length, rewards.length);
    bottom += height + 4;
    return { ...row, text, hint, rewards, y, height };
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
  members.forEach(({ id, name, detail, status, highlight }, i) => {
    const y = 102 + i * 122;
    ctx.fillStyle = '#fff';
    ctx.fillRect(18, y, 924, 112);
    ctx.drawImage(portraits[i], 30, y + 8, 96, 96);
    label(name, 144, y + 46, 550, 26, ink);
    label('#' + id + '   ·   ' + detail, 150, y + 85, 540, 22, '#566584');
    label(status, 918, y + 66, 210, 24, highlight ? '#b34232' : accent, 'right');
  });
  for (const { heading, source, text, hint, rewards, y, height } of rows) {
    ctx.fillStyle = heading ? accent : source ? '#fff' : '#e4e7f8';
    ctx.fillRect(18, y, 924, height);
    if (heading) label(heading, 38, y + 38, 656, 24, '#fff');
    if (source) label(source, 38, y + 37, 130, 20, '#566584');
    const x = source ? 188 : 38;
    text.forEach((line, i) => label(line, x, y + 37 + 32 * i, 880, 22, ink));
    hint.forEach((line, i) => label(line, x, y + 37 + 32 * (text.length + i), 880, 22, source ? '#ae402e' : accent));
    rewards.forEach((line, i) => label(line, 918, y + 37 + 32 * i, 208, 22, heading ? '#fff' : accent, 'right'));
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
