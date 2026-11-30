// Kindprozess für pruefungen/intelligence-rechenpool.test.js (B-4): Pool mit Testfaden, ein fertiger, ein laufender und ein wartender
// Auftrag, dann schliessen() — ohne process.exit. Bleibt ein Faden, Zeitgeber oder Port offen, endet der Prozess nicht (der Test bricht ab).
import { rechenpoolErzeugen } from "../../server/lib/planer-rechenpool.mjs";
import { VERHALTEN } from "./rechenpool-testworker.mjs";

const pool = rechenpoolErzeugen({ workerDatei: new URL("./rechenpool-testworker.mjs", import.meta.url), arten: { test: ["verhalten", "ms", "wert"] },
  grenzen: { laufzeitMs: 600000 } });
const besitz = { raum: "r-test", mandantId: "m1", wer: "p:1" };
const auftrag = (wert, verhalten, ms) => pool.einreihen({ art: "test", besitz, bestand: { abweichungen: { wert } }, ym: "2026-12", heute: "2026-11-30",
  optionen: { verhalten, ms, wert } });
const a = auftrag(1, VERHALTEN.echo, 0);
const erstes = await pool.warten(a.ok ? a.auftragId : "", besitz);
const b = auftrag(2, VERHALTEN.endlos, 0);
const c = auftrag(3, VERHALTEN.echo, 0);
const offen = [b, c].map((x) => pool.warten(x.ok ? x.auftragId : "", besitz));
await pool.schliessen();
const rest = await Promise.all(offen);
process.stdout.write(JSON.stringify({ erstes: erstes && erstes.zustand, rest: rest.map((x) => x && x.code), status: pool.status().faeden }) + "\n");
