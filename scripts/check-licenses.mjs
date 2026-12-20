import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const allowPath = process.env.LICENSE_ALLOWLIST_PATH || new URL('../license-allowlist.json', import.meta.url);
const allow = new Set(JSON.parse(readFileSync(allowPath, 'utf8')).allowed);

const raw = execSync('pnpm licenses list --json --prod', {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  maxBuffer: 20 * 1024 * 1024,
});
const data = JSON.parse(raw);

const unknown = [];
for (const [license, pkgs] of Object.entries(data)) {
  if (!allow.has(license)) {
    unknown.push({ license, packages: pkgs.map((p) => `${p.name}@${(p.versions || []).join(',')}`) });
  }
}

if (unknown.length > 0) {
  console.error('Forbidden or unknown dependency licenses detected:');
  for (const u of unknown) {
    console.error(`- ${u.license}: ${u.packages.slice(0, 10).join(', ')}${u.packages.length > 10 ? ` (+${u.packages.length - 10} more)` : ''}`);
  }
  console.error(`\nUpdate license-allowlist.json only after legal review.`);
  process.exit(1);
}

const total = Object.values(data).reduce((n, pkgs) => n + pkgs.length, 0);
console.log(`License check passed (${total} prod packages, ${Object.keys(data).length} license types).`);
