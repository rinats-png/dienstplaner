/* Rastert die Crystal-1.5-Bildmarke (public/marke/centric15-icon.svg) zu den
   PNG-Symbolen. Einmalig bei Markenwechsel von Hand:
   `node werkzeug/icons-bauen.mjs` (braucht optional `sharp`).
   Die eingecheckten PNGs (icon-c15-*, favicon-*, apple-touch-icon.png) sind
   die freigegebenen Referenz-Renderings des Crystal-1.5-Markenpakets.
   Neue Versionsnamen (`icon-c15-*`) ersetzen alte Symbole, weil server.mjs
   `/icon-*.png` ein Jahr unveränderlich (`immutable`) ausliefert (CR13-01). */
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const pub = new URL("../public/", import.meta.url);
const svg = await readFile(new URL("marke/centric15-icon.svg", pub), "utf8");
const GRUND_HELL = "#f0ece5";

const maskierbar = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">`
  + `<rect width="100" height="100" fill="${GRUND_HELL}"/>`
  + `<svg x="10" y="10" width="80" height="80" viewBox="0 0 100 100">${svg.replace(/^<svg[^>]*>|<\/svg>\s*$/g, "")}</svg>`
  + `</svg>`;

const png = async (quelle, groesse, name) =>
  writeFile(new URL(name, pub), await sharp(Buffer.from(quelle), { density: 384 }).resize(groesse, groesse).png().toBuffer());

for (const g of [192, 512]) {
  await png(svg, g, `icon-c15-${g}.png`);
  await png(maskierbar, g, `icon-c15-${g}-maskierbar.png`);
}
for (const g of [16, 32]) await png(svg, g, `favicon-${g}.png`);
await png(maskierbar, 180, "apple-touch-icon.png");
