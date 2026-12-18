/* W153: synthetischer Seed der Testumgebung des Löschlaufs (e2e/loeschlauf-testumgebung.mjs). Nur erfundene Daten.
   - loeschlaufBestand(gesperrt): rein, ohne Ablage — ein Betrieb mit Fälligem jenseits der Plandatenfrist (zwei Planzellen, ein
     Stempel; „ausführbar“), mit `gesperrt` dazu ein Stempel mit Standort-Ergebnis jenseits der Frist der Gründe, der selbst noch
     aufzubewahren ist (die Schreibkette würde den Löschlauf abweisen, W149: „Nicht ausführbar“).
   - Als Kindprozess (`node e2e/loeschlauf-seed.mjs <codedatei>`, VOR dem Serverstart): schreibt die beiden Räume LL_RAEUME in die
     Wegwerf-Ablage (CENTRIC_DATEN) und je Raum einen Zugang der Leitung (Person l1) und einen der Altrolle Kunde (ohne Person; die
     Rolle wird nicht mehr vergeben, Bestandskonten gibt es noch). Die Codes gehen nur in die Codedatei und werden nie ausgegeben. */
import { writeFileSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { seedZielPruefen } from "./planer-freigabe.mjs";
import { planerCode } from "./planer-seed.mjs";
import { ABNAHMETAG, tagPlus } from "./zeitbasis.mjs";

/** Raum → mit Standort-Altlast (gesperrt)? */
export const LL_RAEUME = Object.freeze({ "e2e-ll-gesperrt": true, "e2e-ll-frei": false });
/** Zugänge je Raum: Schlüssel → [Person, Rolle]. */
export const LL_ZUGAENGE = Object.freeze({ leitung: ["l1", "leitung"], kunde: [null, "kunde"] });
const AM = "2026-11-14T09:00:00.000Z";
const tag = (n) => tagPlus(ABNAHMETAG, n);

/** @param {(o: any) => any} baueLeerenBetrieb @param {boolean} gesperrt */
export function loeschlaufBestand(baueLeerenBetrieb, gesperrt) {
  const g = baueLeerenBetrieb({ name: "Testhaus Lindenweg", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  const m = g.mandanten[0];
  m.id = "m-ll";
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [
    { id: "a1", vorname: "Testperson", nachname: "Linde", eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }],
      wochenstunden: 40, status: "aktiv", qualifikationen: [] },
    { id: "l1", vorname: "Stab", nachname: "Lindenstab", rolle: "leitung", status: "aktiv", wochenstunden: 40, bereich: "ALLE", qualifikationen: [] },
  ];
  /* Jenseits der Plandatenfrist (Vorgabe 24 Monate): fällig. */
  m.abweichungen = { ...(m.abweichungen || {}), [`a1|${tag(-1000)}`]: "F", [`a1|${tag(-900)}`]: "F", [`a1|${tag(20)}`]: "F" };
  m.einstempeln = { [`a1|${tag(-1000)}`]: { start: "06:02", ende: "14:00", quelle: "app" },
    ...(gesperrt ? { [`a1|${tag(-120)}`]: { start: "06:00", ende: "14:00", quelle: "app", ortStart: "Haus", geprueftStart: true, innerhalbStart: true } } : {}) };
  g.version = 9;
  return g;
}

async function seedSchreiben() {
  const ziel = seedZielPruefen(process.env, { tmpdir, realpath: (p) => realpathSync(p), liste: (p) => readdirSync(p) });
  if (!ziel.ok) throw new Error(`Seed nur in einen frischen Wegwerf-Datenordner des Seeds (${ziel.grund}).`);
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const G = await import("../server/lib/gestalt.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  /** @type {Record<string, Record<string, string>>} */
  const codes = {};
  for (const [raum, gesperrt] of Object.entries(LL_RAEUME)) {
    const g = G.personenAngleichen(G.uebergabenAngleichen(loeschlaufBestand(baueLeerenBetrieb, gesperrt)));
    await B.bestandSchreiben(store, raum, g, { durch: "E2E-Seed (synthetisch)" });
    codes[raum] = {};
    for (const [k, [person, rolle]] of Object.entries(LL_ZUGAENGE)) {
      const code = planerCode();
      await kontoSchreiben(store, ablageSchluessel(code), { name: `E2E ${k}`, bestand: raum, rolle, person, betrieb: 0, mandantId: g.mandanten[0].id,
        demo: false, gruppe: null, hinweis: null, angelegt: AM });
      codes[raum][k] = code;
    }
  }
  return codes;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  seedSchreiben().then((codes) => { writeFileSync(process.argv[2], JSON.stringify(codes), { mode: 0o600 }); }, (x) => {
    process.stderr.write(`E2E-Seed gescheitert: ${String(x && x.message ? x.message : x).split("\n")[0].slice(0, 200)}\n`);
    process.exitCode = 1;
  });
}
