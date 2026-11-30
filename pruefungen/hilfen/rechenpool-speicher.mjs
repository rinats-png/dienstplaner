// Kindprozess für pruefungen/intelligence-rechenpool.test.js (B-4): Speichergrenze des Fadens. Eigener Prozess, weil ein prozessweites
// --max-old-space-size (etwa NODE_OPTIONS der lokalen Testläufe) die resourceLimits eines Fadens aufhebt (V8) — der Test startet diesen
// Prozess einmal ohne und einmal mit dieser Option. Ausgabe: eine JSON-Zeile mit den Kennungen der Aufträge.
//   test: Testfaden belegt 160 MB bei 24 MB Grenze, danach ein kleiner Auftrag (Pool erholt sich)
//   echt: echter Faden, kleiner Planerlauf (12 Personen) bei 256 MB Grenze
import { rechenpoolErzeugen } from "../../server/lib/planer-rechenpool.mjs";
import { VERHALTEN } from "./rechenpool-testworker.mjs";
import { kleinerBetrieb, YM, HEUTE } from "./rechenpool-betrieb.mjs";

const art = process.argv[2];
const besitz = { raum: "r-test", mandantId: "m1", wer: "p:1" };
const ergebnisse = [];
if (art === "test") {
  const pool = rechenpoolErzeugen({ workerDatei: new URL("./rechenpool-testworker.mjs", import.meta.url), arten: { test: ["verhalten", "mb", "wert"] },
    grenzen: { speicherMb: 24, jungMb: 8, laufzeitMs: 120000 } });
  for (const [wert, verhalten, mb] of [[1, VERHALTEN.speicher, 160], [2, VERHALTEN.echo, 0]]) {
    const r = pool.einreihen({ art: "test", besitz, bestand: { abweichungen: { wert } }, ym: YM, heute: HEUTE, optionen: { verhalten, mb, wert } });
    const e = await pool.warten(r.ok ? r.auftragId : "", besitz);
    ergebnisse.push(e && (e.code || e.zustand));
  }
  await pool.schliessen();
} else {
  const pool = rechenpoolErzeugen({ grenzen: { speicherMb: 256, jungMb: 8, laufzeitMs: 170000 } });
  const r = pool.einreihen({ art: "vorschlag", besitz, bestand: kleinerBetrieb(12), ym: YM, heute: HEUTE, optionen: { freigabe: true } });
  const e = await pool.warten(r.ok ? r.auftragId : "", besitz);
  ergebnisse.push(e && (e.code || `${e.zustand}:${e.ergebnis.planer.status}`));
  await pool.schliessen();
}
process.stdout.write(JSON.stringify(ergebnisse) + "\n");
