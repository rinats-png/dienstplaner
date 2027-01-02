/* Großbetrieb über dem Anfragelimit (e2e/grossbetrieb-ueber-limit.spec.mjs): synthetischer Seed als Kindprozess VOR dem Serverstart.
   Der Bestand entsteht NICHT über die Anlage-Schnittstelle (die das Anfragelimit einhält), sondern wird direkt in die Wegwerf-Ablage
   (CENTRIC_DATEN, nur ein frischer Ordner des Seeds, nie production) geschrieben, wie ihn der Betrieb über Monate aufbaut.
   Aufruf: node e2e/grossbetrieb-seed.mjs <codedatei> <raum> <personen> <monate>
   Ausgabe: die Codedatei (Zugangscodes je Rolle, nie auf der Konsole) und eine Zeile mit der Dateigröße (Bytes) des Bestands.
   Nur erfundene Daten (Generator werkzeug/wp48-messung.mjs). Zwei Anpassungen an das Produkt: „frei“ → „-“ (die einzige Form,
   die der Server für einen freien Tag kennt) und die aktuelle Bestandsversion (sonst käme nach der Anmeldung eine Migrationsfrage). */
import { writeFileSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { seedZielPruefen } from "./planer-freigabe.mjs";
import { planerCode } from "./planer-seed.mjs";
import { lastBestand } from "../werkzeug/wp48-lastdaten.mjs";
import { BESTAND_VERSION } from "../werkzeug/testbetriebe-bestand.mjs";

const AM = "2026-11-14T09:00:00.000Z";

export async function grossbetriebSchreiben(raum, personen, monate) {
  const ziel = seedZielPruefen(process.env, { tmpdir, realpath: (p) => realpathSync(p), liste: (p) => readdirSync(p) });
  if (!ziel.ok) throw new Error(`Seed nur in einen frischen Wegwerf-Datenordner des Seeds (${ziel.grund}).`);
  if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum)) throw new Error("Kein gültiger Raumname.");
  const { getStore } = await import("../server/lib/ablage.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const G = await import("../server/lib/gestalt.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  const b = G.personenAngleichen(JSON.parse(JSON.stringify(lastBestand(personen, monate))));
  b.version = BESTAND_VERSION;
  const m = b.mandanten[0];
  /* Der Generator lässt Standardfelder eines angelegten Betriebs weg (z. B. die Änderungsvermerke `aenderungen`, das Betriebsprotokoll).
     Ohne sie hat die Oberfläche für ein neu entstehendes Feld keine Basisversion und nähme bei jeder Planänderung den Voll-PUT. Ein echter
     Betrieb hat sie von Anfang an: fehlende Standardfelder kommen aus dem leeren Betrieb (Struktur, keine Inhalte). */
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const leer = baueLeerenBetrieb({ name: "Vorlage", branche: m.branche, email: "vorlage@example.invalid", raum, selbstAngelegt: false }).mandanten[0];
  const FREMD = new Set(["id", "tarif", "seit", "bis", "testTage", "selbstAngelegt", "preisgestaltung", "rabattGrund", "kontakt", "kontaktName", "anschrift", "ustId",
    "notiz", "raum", "pakete", "status", "stichtag", "laeuftAb", "preisversion", "preisversionZustimmungen"]);
  const ergaenzt = [];
  for (const [k, v] of Object.entries(leer)) if (!(k in m) && !FREMD.has(k)) { m[k] = structuredClone(v); ergaenzt.push(k); }
  for (const k of Object.keys(m.abweichungen)) if (m.abweichungen[k] === "frei") m.abweichungen[k] = "-";
  const sub = m.personen.find((p) => p.rolle === "subplaner");
  const ma = m.personen.filter((p) => p.rolle === "mitarbeiter");
  /* § 14: Eine personengebundene Betriebsrat-Sitzung gilt nur, solange die Person im Betrieb weiterhin „betriebsrat“ trägt. */
  ma[3].rolle = "betriebsrat";
  await B.bestandSchreiben(store, raum, b, { durch: "E2E-Seed (synthetisch)" });
  /** Rolle → Person: Leitung p1, Schichtverantwortung die erste „subplaner“, Beschäftigte zwei verschiedene, Betriebsrat eine eigene. */
  const ZUGAENGE = { leitung: ["leitung", m.personen[0].id], planer: ["planer", ma[1].id], subplaner: ["subplaner", sub.id], ma: ["mitarbeiter", ma[0].id],
    ma2: ["mitarbeiter", ma[2].id], betriebsrat: ["betriebsrat", ma[3].id] };
  const codes = {};
  for (const [k, [rolle, person]] of Object.entries(ZUGAENGE)) {
    const code = planerCode();
    await kontoSchreiben(store, ablageSchluessel(code), { name: `E2E ${k}`, bestand: raum, rolle, person, betrieb: 0, mandantId: m.id,
      demo: false, gruppe: null, hinweis: null, angelegt: AM });
    codes[k] = code;
  }
  return { ergaenzt, codes, bytes: JSON.stringify(b).length, mandantId: m.id, personJe: Object.fromEntries(Object.entries(ZUGAENGE).map(([k, [, person]]) => [k, person])) };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [codedatei, raum, personen, monate] = process.argv.slice(2);
  grossbetriebSchreiben(raum, Number(personen), Number(monate)).then((r) => {
    writeFileSync(codedatei, JSON.stringify(r), { mode: 0o600 });
  }, (x) => {
    process.stderr.write(`Großbetrieb-Seed gescheitert: ${String(x && x.message ? x.message : x).split("\n")[0].slice(0, 200)}\n`);
    process.exitCode = 1;
  });
}
