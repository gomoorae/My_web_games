import { cp, mkdir, readdir, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MUSIC_TRACKS } from './dist/music-catalog.mjs';
import { verifyProjectBgm } from './scripts/verify-bgm-catalog.mjs';
verifyProjectBgm(new URL('./', import.meta.url), MUSIC_TRACKS);

// Build the web bundle (release/web by default): WebP images, rewritten paths,
// public README, and the source modules and tests beside the static build.
// publish-web.mjs copies this folder to the site.
const root = path.dirname(fileURLToPath(import.meta.url));
const destination = path.resolve(process.argv[2] || path.join(root, 'release/web'));
if (destination === root || destination === path.join(root, 'dist')) throw Error('Choose a separate output folder.');
if (!process.argv[2]) await rm(destination, { recursive: true, force: true });
const sharp = (await import(process.env.LAST_DELIVERY_SHARP || 'sharp')).default;
await mkdir(destination, { recursive: true });
await cp(path.join(root, 'dist'), path.join(destination, 'dist'), {
  recursive: true,
  filter: (source) => !source.endsWith('.png') && !source.endsWith('/local-audio.js'),
});
for (const name of [
  'build.mjs',
  'export.mjs',
  'restore-assets.mjs',
  'bundle-web.mjs',
  'package.json',
  'README.md',
  'tests',
  'scripts',
]) {
  await cp(path.join(root, name), path.join(destination, name), {
    recursive: true,
    filter: (source) => !source.split(path.sep).includes('__pycache__') && !source.endsWith('.pyc'),
  });
}
const publicReadme = (await readFile(path.join(root, 'README.md'), 'utf8')).replace(
  /## 작업 폴더 안내\n[\s\S]*?(?=## 바로 플레이)/,
  '## 배포 묶음 안내\n\n이 폴더는 마지막 표행의 웹 배포본이다. 실행 파일과 소스는 `dist/`, 검사 도구는 `tests/`, 음원 제작 기록은 `source_assets/audio/`에 있다. 원본 음원과 이전 배포본·백업은 로컬 `last-delivery` 작업 폴더에 보관한다.\n\n',
);
await writeFile(path.join(destination, 'README.md'), publicReadme);
await cp(
  path.join(root, 'source_assets/audio/yue2/requests'),
  path.join(destination, 'source_assets/audio/yue2/requests'),
  { recursive: true },
);
await cp(
  path.join(root, 'source_assets/audio/yue2-playlist/requests'),
  path.join(destination, 'source_assets/audio/yue2-playlist/requests'),
  { recursive: true },
);
await cp(
  path.join(root, 'source_assets/audio/yue2-playlist/titles.json'),
  path.join(destination, 'source_assets/audio/yue2-playlist/titles.json'),
);
await cp(
  path.join(root, 'source_assets/audio/yue2-bgm-v1.10.3/requests'),
  path.join(destination, 'source_assets/audio/yue2-bgm-v1.10.3/requests'),
  { recursive: true },
);
await cp(
  path.join(root, 'source_assets/audio/yue2-bgm-v1.10.3/titles.json'),
  path.join(destination, 'source_assets/audio/yue2-bgm-v1.10.3/titles.json'),
);
await cp(
  path.join(root, 'source_assets/audio/yue2-bgm-v1.10.3/attempt-2/requests'),
  path.join(destination, 'source_assets/audio/yue2-bgm-v1.10.3/attempt-2/requests'),
  { recursive: true },
);
await mkdir(path.join(destination, 'source_assets/audio/flow-music-2026-11-05'), { recursive: true });
for (const name of ['README.md', 'requests.json', 'sources.json']) {
  await cp(
    path.join(root, 'source_assets/audio/flow-music-2026-11-05', name),
    path.join(destination, 'source_assets/audio/flow-music-2026-11-05', name),
  );
}
await mkdir(path.join(destination, 'source_assets/story-v1.10.0'), { recursive: true });
await cp(
  path.join(root, 'source_assets/story-v1.10.0/prompts.json'),
  path.join(destination, 'source_assets/story-v1.10.0/prompts.json'),
);
const assets = path.join(root, 'dist/assets');
let sourceBytes = 0,
  webBytes = 0;
for (const name of await readdir(assets)) {
  if (!name.endsWith('.png')) continue;
  const source = path.join(assets, name),
    output = path.join(destination, 'dist/assets', name.replace(/\.png$/, '.webp'));
  await sharp(source).webp({ quality: 88, alphaQuality: 100, effort: 5 }).toFile(output);
  sourceBytes += (await stat(source)).size;
  webBytes += (await stat(output)).size;
}
for (const name of await readdir(path.join(destination, 'dist'))) {
  if (!name.endsWith('.css')) continue;
  const target = path.join(destination, 'dist', name);
  await writeFile(target, (await readFile(target, 'utf8')).replace(/assets\/([a-zA-Z0-9_-]+)\.png/g, 'assets/$1.webp'));
}
const html = await readFile(path.join(destination, 'dist/index.html'), 'utf8');
await writeFile(
  path.join(destination, 'index.html'),
  html
    .replace(/href="([^"/]+\.css)(\?[^"<>]*)?"/g, 'href="dist/$1$2"')
    .replace(/src="game\.js(\?[^"<>]*)?"/, 'src="dist/game.js$1"'),
);
console.log(JSON.stringify({ destination, sourceImageBytes: sourceBytes, webImageBytes: webBytes }));
