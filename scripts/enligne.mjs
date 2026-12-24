// Construit le jeu et le met en ligne sur GitHub Pages (branche gh-pages, qui ne contient que le jeu prêt à jouer). Usage : node scripts/enligne.mjs [essai]
import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'krooven-')), git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
execSync(`npx vite build --outDir "${dir}" --emptyOutDir --logLevel error`, { stdio: 'inherit' });
// Les bibliothèques libres demandent que leur licence accompagne le jeu
const libs = ['three', '@dimforge/rapier3d-simd-compat', 'recast-navigation', '@fontsource/saira-condensed', '@fontsource/saira-stencil-one'];
writeFileSync(join(dir, 'licences.txt'), libs.map((l) => { const { version, license } = JSON.parse(readFileSync(`node_modules/${l}/package.json`, 'utf8')); return `${l} ${version} (${license})\n\n${readFileSync(`node_modules/${l}/LICENSE`, 'utf8').trim()}\n`; }).join(`\n${'='.repeat(78)}\n\n`));
writeFileSync(join(dir, '.nojekyll'), ''); console.log(readdirSync(dir).join('  '));
if (process.argv[2] === 'essai') { console.log(dir); process.exit(0); }
const conf = (k) => execSync(`git config ${k}`, { encoding: 'utf8' }).trim(), rev = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
git('init', '-q', '-b', 'gh-pages'); for (const k of ['user.name', 'user.email']) git('config', k, conf(k)); git('config', 'core.autocrlf', 'false');
git('add', '-A'); git('commit', '-q', '-m', `Krooven, version ${rev}`);
git('push', '-q', '--force', conf('remote.origin.url'), 'gh-pages'); // une seule version en ligne : pas d'historique de gros fichiers
rmSync(dir, { recursive: true, force: true }); console.log('envoyé :', rev);
