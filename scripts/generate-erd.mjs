#!/usr/bin/env node
/**
 * Generates a Mermaid entity-relationship diagram from prisma/schema.prisma
 * and writes it into docs/architecture.md between the ERD fence markers.
 *
 * Usage:
 *   node scripts/generate-erd.mjs
 *
 * The script replaces the block between:
 *   <!-- ERD:START -->
 *   <!-- ERD:END -->
 * in docs/architecture.md with a fresh Mermaid ERD block.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const schemaPath = join(root, 'prisma', 'schema.prisma');
const archPath = join(root, 'docs', 'architecture.md');

const schema = readFileSync(schemaPath, 'utf-8');

// ── Parse models ────────────────────────────────────────────────────────────

/** @typedef {{ name: string, fields: Array<{name:string, type:string, isRelation:boolean, isList:boolean, optional:boolean}> }} Model */

/** @type {Model[]} */
const models = [];
const modelRe = /^model\s+(\w+)\s*\{([^}]+)\}/gm;
let m;
while ((m = modelRe.exec(schema)) !== null) {
  const modelName = m[1];
  const body = m[2];
  const fields = [];
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    // skip blank lines, directives, comments
    if (!trimmed || trimmed.startsWith('@') || trimmed.startsWith('//') || trimmed.startsWith('@@')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;
    const fieldName = parts[0];
    let rawType = parts[1];
    const isList = rawType.endsWith('[]');
    const optional = rawType.endsWith('?');
    rawType = rawType.replace(/[?\[\]]/g, '');
    // Prisma scalar types vs model references
    const scalars = new Set(['String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'Bytes']);
    const isRelation = !scalars.has(rawType) && /^[A-Z]/.test(rawType);
    fields.push({ name: fieldName, type: rawType, isRelation, isList, optional });
  }
  models.push({ name: modelName, fields });
}

// ── Build Mermaid ERD ────────────────────────────────────────────────────────

const modelNames = new Set(models.map((m) => m.name));
const lines = ['erDiagram'];

for (const model of models) {
  // Entity block
  lines.push(`    ${model.name} {`);
  for (const f of model.fields) {
    if (f.isRelation) continue; // relation fields show up as relationships, not columns
    const optMark = f.optional ? '' : '';
    lines.push(`        ${f.type} ${f.name}${optMark}`);
  }
  lines.push('    }');
}

// Relationships: one pass over all relation fields
const seen = new Set();
for (const model of models) {
  for (const f of model.fields) {
    if (!f.isRelation) continue;
    if (!modelNames.has(f.type)) continue; // enum or unknown
    const key = [model.name, f.type].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    // Determine cardinality: list → many, optional → zero-or-one, else one
    const leftCard = f.isList ? '}o' : f.optional ? '|o' : '||';
    // Look at the inverse side
    const target = models.find((x) => x.name === f.type);
    const inverse = target?.fields.find((tf) => tf.type === model.name);
    const rightCard = inverse?.isList ? 'o{' : inverse?.optional ? 'o|' : '||';
    lines.push(`    ${model.name} ${leftCard}--${rightCard} ${f.type} : ""`);
  }
}

const mermaidBlock = '```mermaid\n' + lines.join('\n') + '\n```';

// ── Inject into architecture.md ──────────────────────────────────────────────

const arch = readFileSync(archPath, 'utf-8');
const startMarker = '<!-- ERD:START -->';
const endMarker = '<!-- ERD:END -->';

const startIdx = arch.indexOf(startMarker);
const endIdx = arch.indexOf(endMarker);

if (startIdx === -1 || endIdx === -1) {
  console.error('ERD markers not found in docs/architecture.md. Add <!-- ERD:START --> and <!-- ERD:END --> where the diagram should go.');
  process.exit(1);
}

const before = arch.slice(0, startIdx + startMarker.length);
const after = arch.slice(endIdx);
const updated = `${before}\n\n${mermaidBlock}\n\n${after}`;

writeFileSync(archPath, updated, 'utf-8');
console.log('ERD written to docs/architecture.md');
