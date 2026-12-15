/**
 * Photographs the website's 3D shirt for the email banners in public/email. Needs Chrome.
 * Run only after changing the shirt, the cloth or the banner wording: npm run build:email-art
 */
import fs from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const W = 1200;
const H = 600;
const BANNERS = {
  welcome: { view: 'front', words: 'You’re in' },
  turn: { view: 'back', words: 'Your turn' },
  circle: { view: 'front', words: 'Circle complete' },
  designs: { view: 'back', words: 'Pick one of three', line: 'Good words, worn well' },
  order: { view: 'front', words: 'Made for you' },
  satin: null,
} as const;

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(), loader: 'tsx',
    contents: `
      import { createRoot } from 'react-dom/client';
      import StageCanvas from './src/components/shirt/stage-canvas';
      import { stage } from './src/components/shirt/store';
      (window as any).show = (banner: any) => {
        if (banner) stage.set('b', { el: document.getElementById('slot')!, colour: '#dde6f0', priority: 0, yaw: banner.view === 'back' ? -0.18 : 0.22, spin: 0, ...banner });
        createRoot(document.getElementById('root')!).render(<StageCanvas reduced={false} />);
      };`,
  },
  bundle: true, write: false, format: 'iife', jsx: 'automatic', alias: { '@': './src' }, define: { 'process.env.NODE_ENV': '"production"' },
});

const page = `<!doctype html><style>@font-face{font-family:Anton;src:url(/anton.woff)}:root{--bg:#071426;--accent:#a9dcff;--font-print:Anton}
body{margin:0;background:#071426}#root{position:fixed;inset:0}#slot{position:fixed;left:200px;width:800px;top:6px;height:548px}</style><div id="root"></div><div id="slot"></div>`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
fs.mkdirSync('public/email', { recursive: true });
for (const [name, banner] of Object.entries(BANNERS)) {
  const tab = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1.5 });
  tab.on('pageerror', (e) => console.error(name, e.message));
  await tab.route('http://art.local/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/models/shirt.bin') return route.fulfill({ body: fs.readFileSync('public/models/shirt.bin') });
    if (path === '/anton.woff') return route.fulfill({ body: fs.readFileSync('assets/fonts/anton-latin-400-normal.woff') });
    return route.fulfill({ contentType: 'text/html', body: page });
  });
  await tab.goto('http://art.local/');
  await tab.addScriptTag({ content: bundle.outputFiles[0].text });
  await tab.evaluate((b) => (window as never as { show: (b: unknown) => void }).show(b), banner);
  await tab.waitForTimeout(6500);
  const info = await sharp(await tab.screenshot()).resize(W, H).jpeg({ quality: 80, mozjpeg: true }).toFile(`public/email/${name}.jpg`);
  console.log(name, `${Math.round(info.size / 1024)} KB`);
  await tab.close();
}
await browser.close();
