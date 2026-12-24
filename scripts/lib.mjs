import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

mkdirSync('captures', { recursive: true });
export const URL = process.env.KROOVEN_URL ?? 'http://localhost:5199/';

/** Ouvre le jeu dans Chrome. gpu : 'intel' ou 'nvidia'. phone : imite un téléphone, avec cette densité de pixels. */
export async function open({ gpu, width = 1920, height = 1080, vsync = true, query = 'test', phone = 0 } = {}) {
  const args = ['--headless=new', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
  if (gpu === 'intel') args.push('--force_low_power_gpu');
  if (gpu === 'nvidia') args.push('--force_high_performance_gpu');
  if (!vsync) args.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args });
  const page = await browser.newPage({ viewport: { width, height }, ...(phone && { hasTouch: true, isMobile: true, deviceScaleFactor: phone }) });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('ScriptProcessorNode')) errors.push(`[${m.type()}] ${m.text()}`); });
  const t = Date.now();
  await page.goto(`${URL}?${query}`);
  await page.waitForSelector('#jouer', { timeout: 40000 });
  const loadMs = Date.now() - t;
  const gpuName = await page.evaluate(() => { const g = window.krooven?.renderer.getContext(); const e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; });
  return { browser, page, errors, loadMs, gpuName };
}
