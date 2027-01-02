/* W177 Image-Wechsel: öffnet die Ablage CENTRIC_DATEN mit dem Servercode unter argv[2] (eigener Prozess, feste Uhr),
   liest über GET und streng, schreibt eine Zelle über den Voll-PUT und meldet alles als letzte Zeile (JSON). */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FEST, RAUM } from "./w147-teilput-rahmen.mjs";

const Echt = Date;
globalThis.Date = class extends Echt {
  constructor(...a) { if (a.length) super(...a); else super(FEST.uhr); }
  static now() { return FEST.uhr; }
};
const lade = (n) => import(pathToFileURL(path.join(process.argv[2], "server", n)).href);
const { getStore } = await lade("lib/ablage.mjs");
const B = await lade("lib/bestand.mjs");
const { sitzungAnlegen } = await lade("lib/sitzungen.mjs");
const daten = (await lade("funktionen/daten.mjs")).default;
const laden = () => getStore({ name: "centric", consistency: "strong" });
const { token } = await sitzungAnlegen({ bestand: RAUM, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1",
  einheit: null }, 3600 * 1000);
const kopf = { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "x-forwarded-for": "10.177.1.1", authorization: `Bearer ${token}` };
const ruf = (methode, rumpf) => daten(new Request("http://127.0.0.1:3000/api/bestand", { method: methode,
  headers: rumpf ? { ...kopf, "content-type": "application/json" } : kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }), {});
const streng = async () => (await B.bestandLesenStreng(laden(), RAUM)).bestand;

const g = await ruf("GET");
const gj = await g.json();
const gelesen = await streng();
gj.bestand.mandanten[0].abweichungen["a1|2026-12-24"] = "N";
const p = await ruf("PUT", { bestand: gj.bestand, etag: gj.etag, durch: "Pruefung" });
process.stdout.write(`${JSON.stringify({ get: g.status, put: p.status, gelesen, nachPut: await streng() })}\n`);
