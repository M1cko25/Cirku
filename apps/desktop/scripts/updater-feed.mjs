// Writes the Tauri updater feed (latest.json) to stdout from the .sig files of a release.
// Usage: node updater-feed.mjs <dir with .sig files> <tag, e.g. v0.1.0> <owner/repo>
// Platform keys follow tauri-plugin-updater: <os>-<arch>. The NSIS .exe is the Windows update
// (installMode "passive"); macOS uses the .app.tar.gz; Linux uses the AppImage.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, tag, repo] = process.argv.slice(2);
if (!dir || !tag || !repo) {
  console.error('usage: updater-feed.mjs <dir> <tag> <owner/repo>');
  process.exit(2);
}

// GitHub stores asset names with spaces turned into dots.
const assetName = (file) => file.replace(/ /g, '.');
const archOf = (name) => (/(aarch64|arm64)/i.test(name) ? 'aarch64' : 'x86_64');

const platforms = {};
for (const sig of readdirSync(dir).filter((f) => f.endsWith('.sig'))) {
  const asset = sig.slice(0, -'.sig'.length);
  let os = null;
  if (asset.endsWith('-setup.exe')) os = 'windows';
  else if (asset.endsWith('.app.tar.gz')) os = 'darwin';
  else if (asset.endsWith('.AppImage')) os = 'linux';
  if (!os) continue; // .msi, .deb, .rpm signatures are not used by the updater
  // macOS runners are Apple silicon unless the name says otherwise.
  const arch = os === 'darwin' && !/x86_64|x64/i.test(asset) ? 'aarch64' : archOf(asset);
  platforms[`${os}-${arch}`] = {
    signature: readFileSync(join(dir, sig), 'utf8').trim(),
    url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(assetName(asset))}`,
  };
}

if (Object.keys(platforms).length === 0) {
  console.error('No updater signatures found (expected -setup.exe.sig, .app.tar.gz.sig, .AppImage.sig).');
  process.exit(1);
}

const feed = {
  version: tag.replace(/^v/, ''),
  notes: `Cirku ${tag}`,
  pub_date: new Date().toISOString(),
  platforms,
};
process.stdout.write(JSON.stringify(feed, null, 2) + '\n');
