// Maakt src/icons.ts uit scripts/icon-catalog.json en de Lucide-iconen (ISC-licentie) in react-icons.
// Gebruik: node scripts/gen-icons.mjs [pad naar react-icons/lu/index.mjs]
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(process.argv[2] ?? 'node_modules/react-icons/lu/index.mjs', 'utf8');
const catalog = JSON.parse(readFileSync('scripts/icon-catalog.json', 'utf8'));
const toSvg = (nodes) => nodes.map((n) => `<${n.tag} ${Object.entries(n.attr).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
const paths = {};
for (const items of Object.values(catalog)) for (const [name] of items) {
  if (paths[name]) continue;
  const m = src.match(new RegExp(`export function Lu${name} \\(props\\) \\{\\n  return GenIcon\\((.*)\\)\\(props\\);`));
  if (!m) throw new Error(`Icoon ${name} niet gevonden`);
  const tree = JSON.parse(m[1]);
  if (tree.child.some((c) => c.child.length)) throw new Error(`${name} heeft geneste elementen`);
  paths[name] = toSvg(tree.child);
}
const cats = Object.entries(catalog).map(([cat, items]) => ({ cat, items: items.map(([name, label, tags]) => ({ name, label, tags })) }));
writeFileSync('src/icons.ts', `// Gegenereerd door scripts/gen-icons.mjs. Iconen: Lucide (lucide.dev), ISC-licentie.
export interface IconInfo { name: string; label: string; tags: string }
export const ICON_CATEGORIES: { cat: string; items: IconInfo[] }[] = ${JSON.stringify(cats)};
export const ICON_SVG: Record<string, string> = ${JSON.stringify(paths)};
`);
console.log(Object.keys(paths).length, 'iconen');

// volledige set, los geladen in de iconenkiezer
const all = {};
for (const m of src.matchAll(/export function Lu(\w+) \(props\) \{\n  return GenIcon\((.*)\)\(props\);/g)) {
  const tree = JSON.parse(m[2]);
  if (tree.child.some((c) => c.child.length)) continue;
  all[m[1]] = toSvg(tree.child);
}
writeFileSync('public/icons-all.json', JSON.stringify(all));
console.log(Object.keys(all).length, 'iconen in de volledige set');
