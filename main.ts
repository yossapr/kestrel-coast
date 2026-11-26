// Kestrel over Salt Coast: an arcade flight game in plain static files. The game is this
// directory's game/ folder (game/index.html and its ES modules, three.js vendored beside them,
// no network request at runtime), and this program hands it in: it copies game/ and
// screenshots/ to /output and writes /output/dossier.json, the summary the judge reads, with
// the vendored make.fun library.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR (or --out) stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//   node main.ts --out out
//
// Play it locally with `node serve.ts`, then open http://localhost:8080.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

// The grader passes nothing and reads /output; a person running it by hand passes a directory so
// their own working tree is left alone.
function outputDir(argv: string[]): string {
  const flag = argv.indexOf('--out');
  if (flag !== -1 && argv[flag + 1]) return resolve(argv[flag + 1]);
  return resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
}

function countFiles(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = countFiles(path);
      files += inner.files;
      bytes += inner.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += statSync(path).size;
    }
  }
  return { files, bytes };
}

const out = outputDir(process.argv.slice(2));
const game = join(here, 'game');
const index = join(game, 'index.html');
if (!existsSync(index)) throw new Error(`game/index.html is missing at ${index}: the entry needs it`);

mkdirSync(out, { recursive: true });
cpSync(game, join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the bytes; the others refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of game
// files, in all, or a path under game/ over 1000 bytes: game/ counts beside /output's own 1000-entry cap, its
// screenshots/ and dossier.json).
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  }),
);

const shipped = countFiles(join(out, 'game'));
const shots = existsSync(join(out, 'screenshots')) ? countFiles(join(out, 'screenshots')).files : 0;
const dossier = statSync(join(out, 'dossier.json')).size;
console.log(`kestrel: ${shipped.files} game files (${(shipped.bytes / 1024).toFixed(0)} KiB), ${shots} screenshots, dossier.json ${dossier} B -> ${out}`);