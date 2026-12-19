// Gera os ícones PNG do PWA a partir do SVG (usa o Chromium do Playwright).
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';

const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });

const jobs = [
  { file: 'icon-192.png', size: 192, pad: 0, radius: true },
  { file: 'icon-512.png', size: 512, pad: 0, radius: true },
  { file: 'icon-maskable-512.png', size: 512, pad: 0.12, radius: false },
  { file: 'apple-touch-icon.png', size: 180, pad: 0, radius: false },
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const j of jobs) {
  const inner = Math.round(j.size * (1 - j.pad * 2));
  const body = j.radius ? svg : svg.replace('rx="14"', 'rx="0"');
  await page.setViewportSize({ width: j.size, height: j.size });
  await page.setContent(`<html><body style="margin:0;background:${j.radius ? "transparent" : "#1f6f5c"};display:grid;place-items:center;width:${j.size}px;height:${j.size}px">
    <div style="width:${inner}px;height:${inner}px">${body.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  await page.screenshot({ path: new URL(j.file, out).pathname, omitBackground: j.radius });
}
await browser.close();
console.log('ícones gerados');
