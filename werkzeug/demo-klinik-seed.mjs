#!/usr/bin/env node
/* ==========================================================================
   DEMO-KLINIK SEED — Isolierter Leseraum `demo-klinik` (`m-demo-klinik`)
   (Ziel-IDs: 10.03, 16.02, PB-36-07..09)

   Legt den rein synthetischen Demo-Klinikbetrieb (`demo-klinik` / `m-demo-klinik`)
   sowie fünf öffentliche Demo-Konten (OL, Planer, SV, BR mit `einheit: "ALLE"`,
   MA) direkt in der Dateiablage an, sodass sie unter `GET /api/demos` sichtbar
   und über `POST /api/demo` ohne Zugangscode nutzbar sind — ohne `DEMO_KENNUNGEN`
   oder bestehende Alt-Demos (`demo-schau`) zu verändern.

   Sicherheit & Betrieb:
     - Ausschließlich synthetische Daten (`@example.invalid`), 0 Geheimnisse, 0 PII.
     - Schreibende Läufe belegen `<ablage>/.prozess` (`prozesssperre.mjs`) und
       weisen den Lauf fail-closed ab, solange ein laufender Server die Ablage hält.
     - `--pruefen` und `--dry-run` arbeiten strikt lesend (0 Dateischreibzugriffe).
     - `--entfernen` setzt ausschließlich `demo-klinik` samt Konten und offenen
       `demo-klinik`-Sitzungen sauber zurück.

   Aufruf (Server vor schreibendem Lauf auf derselben Ablage stoppen):
     # Vorschau (Trockenlauf, schreibt nichts):
     node werkzeug/demo-klinik-seed.mjs --ablage /pfad/zu/data --dry-run

     # Idempotentes Seeding (optional mit --stichtag JJJJ-MM-TT):
     node werkzeug/demo-klinik-seed.mjs --ablage /pfad/zu/data --stichtag 2026-12-25

     # Lesende Prüfung:
     node werkzeug/demo-klinik-seed.mjs --ablage /pfad/zu/data --pruefen

     # Sauberes Zurücksetzen:
     node werkzeug/demo-klinik-seed.mjs --ablage /pfad/zu/data --entfernen

   Ausgangscodes:
     0 = Erfolg (bzw. Prüfung bestanden)
     1 = Laufzeit-/Speicherfehler oder Prüfung nicht bestanden
     2 = Aufruffehler / ungültiger Stichtag
   ========================================================================== */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { kalendertagEcht } from "../server/lib/betriebszeit.mjs";
import {
  DEMO_KLINIK_ID,
  DEMO_KLINIK_RAUM,
  DEMO_KLINIK_STICHTAG,
  demoKlinikEntfernen,
  demoKlinikKonten,
  demoKlinikPruefen,
  demoKlinikSeed,
} from "../server/lib/demo-klinik.mjs";
import { ablageBelegen } from "../server/lib/prozesssperre.mjs";
import { sitzungenBeendenWenn } from "../server/lib/sitzungen.mjs";

export {
  demoKlinikEntfernen,
  demoKlinikKonten,
  demoKlinikPruefen,
  demoKlinikSeed,
};

export class Aufruffehler extends Error {}

const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;

const HILFETEXT = [
  "Verwendung: node werkzeug/demo-klinik-seed.mjs [Optionen]",
  "",
  "Optionen:",
  "  --ablage <dir>           Pfad des Ablage-Ordners (Alternativ: CENTRIC_DATEN)",
  `  --stichtag <YYYY-MM-DD>  Stichtag für Demo-Bestand & Konten (Vorgabe: ${DEMO_KLINIK_STICHTAG})`,
  "  --pruefen                Rein lesende Prüfung des Raums demo-klinik und aller 5 Rollen",
  "  --entfernen              Entfernt ausschließlich Raum demo-klinik, seine 5 Demo-Konten & Sitzungen",
  "  --dry-run                Trockenlauf ohne Schreib- oder Löschzugriffe",
  "  --json                   Ergebnis als JSON ausgeben",
  "  --hilfe, -h              Diese Hilfe anzeigen",
].join("\n");

/**
 * Parst und validiert die CLI-Argumente fail-closed.
 *
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} [env]
 */
export function argumente(argv, env = process.env) {
  if (!Array.isArray(argv)) throw new Aufruffehler("Argumentliste ungültig.");

  let ablageRoh = null;
  let stichtag = DEMO_KLINIK_STICHTAG;
  let stichtagGesetzt = false;
  let pruefen = false;
  let entfernen = false;
  let dryRun = false;
  let json = false;
  let hilfe = false;

  const naechsterWert = (index, schalter) => {
    if (index + 1 >= argv.length || String(argv[index + 1]).startsWith("--")) {
      throw new Aufruffehler(`${schalter} erwartet einen Wert.`);
    }
    return String(argv[index + 1]);
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i]);
    if (arg === "--hilfe" || arg === "-h") {
      hilfe = true;
    } else if (arg === "--pruefen") {
      pruefen = true;
    } else if (arg === "--entfernen") {
      entfernen = true;
    } else if (arg === "--dry-run" || arg === "--trockenlauf") {
      dryRun = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--ablage") {
      ablageRoh = naechsterWert(i, "--ablage");
      i += 1;
    } else if (arg.startsWith("--ablage=")) {
      ablageRoh = arg.slice("--ablage=".length);
    } else if (arg === "--stichtag") {
      stichtag = naechsterWert(i, "--stichtag");
      stichtagGesetzt = true;
      i += 1;
    } else if (arg.startsWith("--stichtag=")) {
      stichtag = arg.slice("--stichtag=".length);
      stichtagGesetzt = true;
    } else {
      throw new Aufruffehler(`Unbekannte Option „${arg.slice(0, 60)}“.`);
    }
  }

  if (hilfe) {
    return { hilfe: true, ablage: null, stichtag, pruefen: false, entfernen: false, dryRun: false, json };
  }

  if (pruefen && entfernen) {
    throw new Aufruffehler("--pruefen und --entfernen schließen sich gegenseitig aus.");
  }
  if (pruefen && dryRun) {
    throw new Aufruffehler("--pruefen arbeitet bereits rein lesend (nicht mit --dry-run kombinieren).");
  }
  if (entfernen && stichtagGesetzt) {
    // Auch bei --entfernen Stichtag streng prüfen, falls übergeben
    if (!TAG_MUSTER.test(stichtag) || !kalendertagEcht(stichtag)) {
      throw new Aufruffehler(`Ungültiger Stichtag „${stichtag}“ (erwartet echten Kalendertag JJJJ-MM-TT).`);
    }
  }
  if (!TAG_MUSTER.test(stichtag) || !kalendertagEcht(stichtag)) {
    throw new Aufruffehler(`Ungültiger Stichtag „${stichtag}“ (erwartet echten Kalendertag JJJJ-MM-TT).`);
  }

  const ablageQuelle = ablageRoh !== null ? ablageRoh : (env && env.CENTRIC_DATEN ? String(env.CENTRIC_DATEN) : "");
  if (!ablageQuelle || !ablageQuelle.trim()) {
    throw new Aufruffehler("Ablagepfad fehlt (--ablage <dir> oder Umgebungsvariable CENTRIC_DATEN angeben).");
  }

  return {
    hilfe: false,
    ablage: path.resolve(ablageQuelle.trim()),
    stichtag,
    pruefen,
    entfernen,
    dryRun,
    json,
  };
}

function formatiereAusgabe(modus, ergebnis, json) {
  if (json) return `${JSON.stringify(ergebnis, null, 2)}\n`;
  if (modus === "pruefen") {
    if (ergebnis.ok) {
      return `OK: ${DEMO_KLINIK_RAUM} (${DEMO_KLINIK_ID}) ist für Stichtag ${ergebnis.stichtag} vollständig eingerichtet (${ergebnis.kontenAktuell}/${ergebnis.kontenSoll} Demo-Konten aktiv).\n`;
    }
    const teile = [];
    if (ergebnis.fehlend && ergebnis.fehlend.length) teile.push(`fehlend: ${ergebnis.fehlend.join(", ")}`);
    if (ergebnis.abweichend && ergebnis.abweichend.length) teile.push(`abweichend: ${ergebnis.abweichend.join(", ")}`);
    if (ergebnis.fremde && ergebnis.fremde.length) teile.push(`fremde Einträge: ${ergebnis.fremde.join(", ")}`);
    return `NICHT BEREIT: ${DEMO_KLINIK_RAUM} für Stichtag ${ergebnis.stichtag} (${teile.join("; ") || "unvollständig"}).\n`;
  }
  if (modus === "entfernen") {
    if (ergebnis.dryRun) {
      return `TROCKENLAUF (--entfernen): ${ergebnis.kontenEntfernt} Demo-Konto/Konten und ${ergebnis.raumSchluesselEntfernt} Raum-Schlüssel in ${DEMO_KLINIK_RAUM} würden entfernt (nichts gelöscht).\n`;
    }
    if (!ergebnis.entfernt) {
      return `OK: ${DEMO_KLINIK_RAUM} war bereits entfernt (0 Änderungen).\n`;
    }
    return `OK: ${DEMO_KLINIK_RAUM} zurückgesetzt (${ergebnis.kontenEntfernt} Demo-Konten, ${ergebnis.raumSchluesselEntfernt} Raum-Schlüssel entfernt, ${ergebnis.sitzungenBeendet ?? 0} Sitzungen beendet).\n`;
  }
  if (ergebnis.dryRun) {
    return `TROCKENLAUF: ${DEMO_KLINIK_RAUM} (${DEMO_KLINIK_ID}, Stichtag ${ergebnis.stichtag}) — Bestand: ${ergebnis.bestandAktion}, Konten neu: ${ergebnis.kontenAngelegt}, aktualisiert: ${ergebnis.kontenAktualisiert}, unverändert: ${ergebnis.kontenUnveraendert} (nichts geschrieben).\n`;
  }
  return `OK: ${DEMO_KLINIK_RAUM} (${DEMO_KLINIK_ID}, Stichtag ${ergebnis.stichtag}) — Bestand: ${ergebnis.bestandAktion}, Konten neu: ${ergebnis.kontenAngelegt}, aktualisiert: ${ergebnis.kontenAktualisiert}, unverändert: ${ergebnis.kontenUnveraendert}.\n`;
}

/**
 * Führt das CLI-Werkzeug programmatisch aus, ohne Prozessumgebung dauerhaft zu verändern.
 *
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{ ok: boolean, code: number, text: string, ergebnis?: any }>}
 */
export async function ausfuehren(argv, env = process.env) {
  let opts;
  try {
    opts = argumente(argv, env);
  } catch (err) {
    const code = err instanceof Aufruffehler || err instanceof RangeError ? 2 : 1;
    return { ok: false, code, text: `FEHLER: ${String((err && err.message) || err)}\n` };
  }

  if (opts.hilfe) {
    return { ok: true, code: 0, text: `${HILFETEXT}\n` };
  }

  const wahlAblage = ((env && env.CENTRIC_ABLAGE) || "dateien").trim().toLowerCase();
  if (wahlAblage !== "dateien") {
    return {
      ok: false,
      code: 1,
      text: `FEHLER: CENTRIC_ABLAGE=„${wahlAblage}“ wird nicht unterstützt (erwartet „dateien“).\n`,
    };
  }

  // Bei rein lesenden Modi (--pruefen, --dry-run) niemals Verzeichnisse oder .prozess anlegen!
  if (opts.pruefen && !existsSync(opts.ablage)) {
    const leerErg = {
      ok: false,
      raum: DEMO_KLINIK_RAUM,
      mandantId: DEMO_KLINIK_ID,
      stichtag: opts.stichtag,
      bestandVorhanden: false,
      bestandAktuell: false,
      kontenSoll: 5,
      kontenAktuell: 0,
      fehlend: [`ablage:${opts.ablage}`],
      abweichend: [],
      fremde: [],
    };
    return {
      ok: false,
      code: 1,
      text: formatiereAusgabe("pruefen", leerErg, opts.json),
      ergebnis: leerErg,
    };
  }

  const altDaten = process.env.CENTRIC_DATEN;
  const altAblage = process.env.CENTRIC_ABLAGE;
  let sperre = null;

  try {
    if (!opts.pruefen && !opts.dryRun) {
      sperre = await ablageBelegen(opts.ablage, { puls: false, wartenMs: 0 });
      if (!sperre.ok) {
        return {
          ok: false,
          code: 1,
          text: `FEHLER: ${sperre.grund} Bitte den laufenden Server vor dem Seeding stoppen.\n`,
        };
      }
    }

    process.env.CENTRIC_DATEN = opts.ablage;
    process.env.CENTRIC_ABLAGE = "dateien";
    const altConsoleLog = console.log;
    let store;
    try {
      if (opts.json) {
        console.log = (...args) => console.error(...args);
      }
      store = getStore({ name: "centric", consistency: "strong" });
    } finally {
      console.log = altConsoleLog;
    }

    if (opts.pruefen) {
      const ergebnis = await demoKlinikPruefen(store, { stichtag: opts.stichtag });
      return {
        ok: ergebnis.ok,
        code: ergebnis.ok ? 0 : 1,
        text: formatiereAusgabe("pruefen", ergebnis, opts.json),
        ergebnis,
      };
    }

    if (opts.entfernen) {
      let sitzungenBeendet = 0;
      if (!opts.dryRun && existsSync(path.join(opts.ablage, "centric-sitzungen"))) {
        const sitzErg = await sitzungenBeendenWenn((sit) => !!sit && sit.bestand === DEMO_KLINIK_RAUM);
        if (sitzErg.fehler > 0) {
          throw new Error(`demo-klinik: ${sitzErg.fehler} offene Sitzung(en) ließen sich nicht beenden.`);
        }
        sitzungenBeendet = sitzErg.beendet;
      }
      const basisErg = await demoKlinikEntfernen(store, { dryRun: opts.dryRun });
      const ergebnis = { ...basisErg, sitzungenBeendet };
      return {
        ok: true,
        code: 0,
        text: formatiereAusgabe("entfernen", ergebnis, opts.json),
        ergebnis,
      };
    }

    const ergebnis = await demoKlinikSeed(store, { stichtag: opts.stichtag, dryRun: opts.dryRun });
    return {
      ok: true,
      code: 0,
      text: formatiereAusgabe("seed", ergebnis, opts.json),
      ergebnis,
    };
  } catch (err) {
    const code = err instanceof Aufruffehler || err instanceof RangeError ? 2 : 1;
    return {
      ok: false,
      code,
      text: `FEHLER: ${String((err && err.message) || err)}\n`,
    };
  } finally {
    if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = altDaten;
    if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE;
    else process.env.CENTRIC_ABLAGE = altAblage;
    if (sperre && typeof sperre.freigeben === "function") {
      await sperre.freigeben();
    }
  }
}

const direkt = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (direkt) {
  ausfuehren(process.argv.slice(2)).then((r) => {
    (r.ok ? process.stdout : process.stderr).write(r.text);
    process.exit(r.code);
  }).catch((err) => {
    process.stderr.write(`FEHLER: ${String((err && err.message) || err)}\n`);
    process.exit(1);
  });
}
