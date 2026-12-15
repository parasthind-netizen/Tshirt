/**
 * Renders the shirt model straight-on in pure white and pure black. src/server/art/mockup.ts combines the
 * two plates to light any colour and artwork exactly as the 3D scene does.
 * Needs Chrome. Run only after changing the mesh or lights: npm run build:shirt
 */
import fs from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(), loader: 'ts',
    contents: `
      import * as THREE from 'three';
      import { createShirtMaterial, loadShirtGeometry, STUDIO_AMBIENT, STUDIO_LIGHTS } from './src/components/shirt/model';
      (window as any).render = async (colour: string, yaw: number, ortho: boolean) => {
        const w = 1360, h = 1200;
        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
        renderer.setPixelRatio(2); renderer.setSize(w, h);
        const scene = new THREE.Scene();
        const shirt = new THREE.Mesh(await loadShirtGeometry('http://plates.local/shirt.bin'), createShirtMaterial(colour));
        shirt.rotation.y = yaw; scene.add(shirt);
        scene.add(new THREE.HemisphereLight(STUDIO_AMBIENT.sky, STUDIO_AMBIENT.ground, STUDIO_AMBIENT.intensity));
        for (const l of STUDIO_LIGHTS) { const d = new THREE.DirectionalLight(l.colour, l.intensity); d.position.set(...l.position); scene.add(d); }
        const cam = ortho ? new THREE.OrthographicCamera(-17, 17, 15, -15, 1, 200) : new THREE.PerspectiveCamera(26, w / h, 1, 300);
        cam.position.set(0, -1.1, ortho ? 60 : 74); cam.lookAt(0, -1.1, 0);
        renderer.render(scene, cam);
        return renderer.domElement.toDataURL('image/png');
      };`,
  },
  bundle: true, write: false, alias: { '@': './src' }, format: 'iife',
});

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('console', (m) => m.type() === 'error' && console.error(m.text()));
await page.route('http://plates.local/**', (r) => r.fulfill(
  r.request().url().endsWith('shirt.bin')
    ? { body: fs.readFileSync('public/models/shirt.bin') }
    : { contentType: 'text/html', body: '<!doctype html>' },
));
await page.goto('http://plates.local/');
await page.addScriptTag({ content: bundle.outputFiles[0].text });
const { default: sharp } = await import('sharp');
const shot = async (colour: string, yaw: number, ortho = true) => {
  const url = await page.evaluate(([c, y, o]) => (window as never as { render: (...a: unknown[]) => Promise<string> }).render(c, y, o), [colour, yaw, ortho] as const);
  return sharp(Buffer.from(url.split(',')[1], 'base64')).resize(1360, 1200).png();
};
fs.mkdirSync('assets/mockup', { recursive: true });
for (const [side, yaw] of [['front', 0], ['back', Math.PI]] as const) {
  for (const [plate, colour] of [['white', '#ffffff'], ['black', '#000000']] as const) {
    await (await shot(colour, yaw)).toFile(`assets/mockup/${side}-${plate}.png`);
  }
}
if (process.argv[2]) for (const [i, yaw] of [0.7, 1.5, 2.5].entries()) await (await shot('#1d3461', yaw, false)).toFile(`${process.argv[2]}/view-${i}.png`);
await browser.close();
console.log('Plates written to assets/mockup');
