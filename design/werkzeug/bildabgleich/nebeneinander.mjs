/* Referenz links, App rechts, verkleinert: zum Ansehen (Ausgabe außerhalb des Repos).
   Aufruf: node design/werkzeug/bildabgleich/nebeneinander.mjs <bilder> design/referenz/ansichten/hell <aus> */
import { chromium } from "@playwright/test";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
const [bilder, ref, aus] = process.argv.slice(2);
mkdirSync(aus, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const app of readdirSync(bilder).filter((d) => d.endsWith(".png"))) {
  const nr = app.slice(0, 2);
  const r = readdirSync(ref).find((d) => d.startsWith(nr + "_"));
  const tel = app.includes("390x844");
  const b64 = await page.evaluate(async ({ a, r, tel }) => {
    const lade = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = "data:image/png;base64," + s; });
    const [ri, ai] = await Promise.all([lade(r), lade(a)]);
    const w = tel ? 390 : 800, h = tel ? 844 : Math.round(800 * 1024 / 1440);
    const c = document.createElement("canvas"); c.width = 2 * w + 10; c.height = h; const x = c.getContext("2d");
    x.fillStyle = "#f00"; x.fillRect(0, 0, c.width, h);
    x.drawImage(ri, 0, 0, w, h); x.drawImage(ai, w + 10, 0, w, h);
    return c.toDataURL("image/png").split(",")[1];
  }, { a: readFileSync(path.join(bilder, app)).toString("base64"), r: readFileSync(path.join(ref, r)).toString("base64"), tel });
  writeFileSync(path.join(aus, nr + ".png"), Buffer.from(b64, "base64"));
}
await browser.close();
