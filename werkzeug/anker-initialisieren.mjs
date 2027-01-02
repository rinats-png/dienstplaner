#!/usr/bin/env node
/* ==========================================================================
   ANKER-INITIALISIEREN — Betreiber-CLI zur Erstinbetriebnahme der externen
   Hash-Anker (W210 M1 regelregister-anker.json & W215 G4 vertragsstatus-anker.json)

   Was: Liest das bestehende Regelregister (`regelregister:stand`) und alle
   Vertragsdatensätze (`vertrag:*`) aus der Ablage (CENTRIC_DATEN, Store „centric“)
   und initialisiert idempotent die externen Hash-Anker in CENTRIC_ZUSTAND.
   Nutzt direkt die Funktionen aus server/lib/regelregister.mjs,
   server/lib/regelregister-ablage.mjs und server/lib/vertragsstatus-ablage.mjs.

   Standardmodus ist `--trocken` (nur lesende Vorschau, legt keine Verzeichnisse an
   und schreibt nichts). Geschrieben wird ausschließlich mit explizitem `--schreiben`
   und erst nachdem BEIDE Bereiche fehler- und abweichungsfrei geprüft wurden.

   Schutzregeln (fail-closed):
   - Überlappende Verzeichnisse CENTRIC_ZUSTAND / CENTRIC_DATEN → Exit 2
   - Fehlendes/leeres CENTRIC_PFEFFER, CENTRIC_DATEN oder CENTRIC_ZUSTAND → Exit 2
   - Beschädigtes Register, beschädigter Vertrag, kaputte Hashkette, unlesbarer
     oder falsch gesiegelter Anker → Exit 1 (nichts geschrieben)
   - Bestehender Anker weicht vom Speicherstand ab (Kürzung, Rücksprung, geänderte
     Hashkette, fehlende oder zusätzliche Einträge) → Exit 3 (nie still überschrieben)

   Aufruf (für `--schreiben` Dienst vorher anhalten, damit keine gleichzeitigen
   Schreibzugriffe mit der Erstverankerung rennen):

     CENTRIC_DATEN=/pfad/zu/daten CENTRIC_ZUSTAND=/pfad/zu/zustand \
       CENTRIC_PFEFFER=... node werkzeug/anker-initialisieren.mjs [--trocken|--schreiben] [--json]

   Optionale Pfadüberschreibung: `--daten <pfad>`, `--zustand <pfad>`.
   Ausgabe enthält keine sensiblen Werte (kein Pfeffer, keine Begründungs- oder
   Vermerktexte) und keine Klartext-Raum-/Betriebskennungen.

   Exit-Codes:
     0 = Erfolg (Vorschau sauber, bereits synchron/leer oder erfolgreich geschrieben)
     1 = Prüffehler (beschädigte Daten, kaputte Hashkette, ungültiger Anker/Siegel, IO)
     2 = Konfigurationsfehler (Argumente, fehlende Pfade/Pfeffer, Überlappung)
     3 = Abweichung (bestehender Anker stimmt nicht mit der Ablage überein)
   ========================================================================== */

import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  REGISTER_ANKER_DATEI,
  registerAnkerLesen,
  registerAnkerPfad,
  registerAnkerPruefen,
  registerAnkerSchreiben,
} from "../server/lib/regelregister.mjs";
import { registerLesen } from "../server/lib/regelregister-ablage.mjs";
import { vertragPruefen } from "../server/lib/vertragsstatus.mjs";
import {
  VERTRAG_ANKER_DATEI,
  vertragAnkerKennung,
  vertragAnkerLesen,
  vertragAnkerPfad,
  vertragAnkerPruefen,
  vertragAnkerSchreiben,
  vertragSchluessel,
} from "../server/lib/vertragsstatus-ablage.mjs";
import { ueberlappen } from "../server/lib/schluesselepoche.mjs";
import { getStore } from "../server/lib/ablage.mjs";

const VERTRAG_PRAEFIX = "vertrag:";

export const AUSGANG = Object.freeze({
  OK: 0,
  PRUEF_FEHLER: 1,
  KONFIG_FEHLER: 2,
  ABWEICHUNG: 3,
});

const HILFETEXT = [
  "Nutzung: node werkzeug/anker-initialisieren.mjs [--trocken | --schreiben] [--json] [--daten <pfad>] [--zustand <pfad>]",
  "",
  "Standardmodus: --trocken (nur lesende Vorschau, schreibt nichts).",
  "Schreiben nur mit explizitem --schreiben.",
  "Benötigt CENTRIC_DATEN (oder --daten), CENTRIC_ZUSTAND (oder --zustand) und CENTRIC_PFEFFER.",
  "",
  "Exit-Codes: 0 = ok, 1 = Prüffehler, 2 = Konfigurationsfehler, 3 = Anker-Abweichung.",
].join("\n");

/** @param {string[]} argv */
export function argumenteParsen(argv) {
  let trocken = false;
  let schreiben = false;
  let json = false;
  let hilfe = false;
  /** @type {string | undefined} */
  let daten;
  /** @type {string | undefined} */
  let zustand;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--trocken") trocken = true;
    else if (a === "--schreiben") schreiben = true;
    else if (a === "--json") json = true;
    else if (a === "--hilfe" || a === "-h") hilfe = true;
    else if (a === "--daten") {
      const wert = argv[++i];
      if (!wert || wert.startsWith("--")) return { ok: false, fehler: "--daten benötigt einen Pfad." };
      daten = wert;
    } else if (a === "--zustand") {
      const wert = argv[++i];
      if (!wert || wert.startsWith("--")) return { ok: false, fehler: "--zustand benötigt einen Pfad." };
      zustand = wert;
    } else {
      return { ok: false, fehler: `Unbekannte Option: ${a}` };
    }
  }
  if (trocken && schreiben) return { ok: false, fehler: "--trocken und --schreiben schließen sich aus." };
  return { ok: true, modus: schreiben ? "schreiben" : "trocken", json, hilfe, daten, zustand };
}

/** @param {string | undefined} wert */
const nichtLeer = (wert) => typeof wert === "string" && wert.trim().length > 0;

/** @param {any} ergebnis */
function ergebnisFehler(code, modus, grund) {
  return {
    ok: false,
    exitCode: code,
    modus,
    fehler: grund,
    regelregister: null,
    vertraege: null,
  };
}

/**
 * Prüft `regelregister:stand` gegen den externen Anker ohne zu schreiben.
 * @param {any} store
 * @param {{zustandVerz: string, pfeffer: string}} opt
 */
async function regelregisterPlanen(store, { zustandVerz, pfeffer }) {
  const basis = { datei: REGISTER_ANKER_DATEI };
  const rr = await registerLesen(store);
  if (rr.ok !== true) {
    return {
      ...basis,
      status: "fehler",
      aktion: "abgelehnt",
      eintraege: 0,
      grund: `Regelregister nicht unversehrt oder nicht lesbar (${rr.grund}).`,
      register: null,
    };
  }
  /** @type {any} */
  let anker = null;
  try {
    await registerAnkerPfad({ zustandVerz });
    anker = await registerAnkerLesen({ zustandVerz, pfeffer });
  } catch (e) {
    return {
      ...basis,
      status: "fehler",
      aktion: "abgelehnt",
      eintraege: rr.leer ? 0 : rr.register.historie.length,
      grund: /** @type {Error} */ (e).message,
      register: null,
    };
  }
  if (rr.leer || rr.register.historie.length === 0) {
    if (anker === null) return { ...basis, status: "leer", aktion: "keine", eintraege: 0, register: null };
    if (anker.anzahl === 0) return { ...basis, status: "synchron", aktion: "keine", eintraege: 0, register: null };
    return {
      ...basis,
      status: "abweichend",
      aktion: "abgelehnt",
      eintraege: 0,
      ankerEintraege: anker.anzahl,
      grund: "Register fehlt oder ist leer, obwohl externer Anker Einträge kennt.",
      register: null,
    };
  }
  const anzahl = rr.register.historie.length;
  if (anker === null) {
    return { ...basis, status: "initialisieren", aktion: "wuerde-schreiben", eintraege: anzahl, register: rr.register };
  }
  const pr = registerAnkerPruefen(rr.register, anker, { pfeffer });
  if (pr.ok !== true) {
    return {
      ...basis,
      status: "abweichend",
      aktion: "abgelehnt",
      eintraege: anzahl,
      ankerEintraege: anker.anzahl,
      grund: pr.grund,
      register: null,
    };
  }
  if (anker.anzahl !== anzahl) {
    return {
      ...basis,
      status: "abweichend",
      aktion: "abgelehnt",
      eintraege: anzahl,
      ankerEintraege: anker.anzahl,
      grund: "Bestehender Anker weicht in der Eintragszahl vom Register ab (kein stilles Überschreiben).",
      register: null,
    };
  }
  return { ...basis, status: "synchron", aktion: "keine", eintraege: anzahl, ankerEintraege: anker.anzahl, register: null };
}

/**
 * Prüft alle `vertrag:*`-Einträge gegen den externen Anker ohne zu schreiben.
 * Emittiert keine Klartext-Raum- oder Betriebskennungen.
 * @param {any} store
 * @param {{zustandVerz: string, pfeffer: string}} opt
 */
async function vertraegePlanen(store, { zustandVerz, pfeffer }) {
  const basis = { datei: VERTRAG_ANKER_DATEI };
  /** @type {any} */
  let anker = null;
  try {
    await vertragAnkerPfad({ zustandVerz });
    anker = await vertragAnkerLesen({ zustandVerz, pfeffer });
  } catch (e) {
    return {
      ...basis,
      status: "fehler",
      aktion: "abgelehnt",
      eintraege: 0,
      beschaedigt: 0,
      grund: /** @type {Error} */ (e).message,
      liste: [],
    };
  }
  let blobs;
  try {
    const res = await store.list({ prefix: VERTRAG_PRAEFIX });
    blobs = Array.isArray(res && res.blobs) ? res.blobs : [];
  } catch (e) {
    return {
      ...basis,
      status: "fehler",
      aktion: "abgelehnt",
      eintraege: 0,
      beschaedigt: 0,
      grund: `Ablage nicht auflistbar (${/** @type {any} */ (e).code || "LESEFEHLER"}).`,
      liste: [],
    };
  }

  /** @type {Array<{vertrag: any, kennung: string}>} */
  const gueltig = [];
  const gesehen = new Set();
  let beschaedigt = 0;
  for (const b of blobs) {
    let roh = null;
    try { roh = await store.get(b.key, { type: "json" }); } catch { beschaedigt++; continue; }
    let schluesselOk = false;
    if (roh && vertragPruefen(roh).ok === true) {
      try { schluesselOk = b.key === vertragSchluessel(roh.raum, roh.mandantId); } catch { schluesselOk = false; }
    }
    if (!schluesselOk) { beschaedigt++; continue; }
    const kennung = vertragAnkerKennung(roh.raum, roh.mandantId, pfeffer);
    if (gesehen.has(kennung)) { beschaedigt++; continue; }
    gesehen.add(kennung);
    gueltig.push({ vertrag: roh, kennung });
  }
  gueltig.sort((a, b) => (a.kennung < b.kennung ? -1 : a.kennung > b.kennung ? 1 : 0));

  if (beschaedigt > 0) {
    return {
      ...basis,
      status: "fehler",
      aktion: "abgelehnt",
      eintraege: gueltig.length,
      beschaedigt,
      grund: `${beschaedigt} Vertragsdatensatz/-sätze nicht lesbar oder Hashkette beschädigt.`,
      liste: [],
    };
  }

  if (gueltig.length === 0) {
    if (anker === null) return { ...basis, status: "leer", aktion: "keine", eintraege: 0, beschaedigt: 0, liste: [] };
    const ankerAnzahl = Object.keys(anker.vertraege).length;
    if (ankerAnzahl === 0) return { ...basis, status: "synchron", aktion: "keine", eintraege: 0, beschaedigt: 0, ankerEintraege: 0, liste: [] };
    return {
      ...basis,
      status: "abweichend",
      aktion: "abgelehnt",
      eintraege: 0,
      beschaedigt: 0,
      ankerEintraege: ankerAnzahl,
      nurImAnker: ankerAnzahl,
      grund: "Keine Verträge im Speicher, obwohl externer Anker Einträge kennt.",
      liste: [],
    };
  }

  if (anker === null) {
    return {
      ...basis,
      status: "initialisieren",
      aktion: "wuerde-schreiben",
      eintraege: gueltig.length,
      beschaedigt: 0,
      liste: gueltig,
    };
  }

  let synchron = 0;
  let abweichend = 0;
  let nurImSpeicher = 0;
  for (const e of gueltig) {
    if (!Object.hasOwn(anker.vertraege, e.kennung)) { nurImSpeicher++; continue; }
    const pr = vertragAnkerPruefen(e.vertrag, anker, { pfeffer });
    if (pr.ok !== true || anker.vertraege[e.kennung].anzahl !== e.vertrag.historie.length) {
      abweichend++;
      continue;
    }
    synchron++;
  }
  const ankerKeys = Object.keys(anker.vertraege);
  const nurImAnker = ankerKeys.filter((k) => !gesehen.has(k)).length;
  if (abweichend > 0 || nurImSpeicher > 0 || nurImAnker > 0) {
    return {
      ...basis,
      status: "abweichend",
      aktion: "abgelehnt",
      eintraege: gueltig.length,
      beschaedigt: 0,
      ankerEintraege: ankerKeys.length,
      synchron,
      abweichend,
      nurImSpeicher,
      nurImAnker,
      grund: `Bestehender Anker weicht ab (synchron: ${synchron}, abweichend: ${abweichend}, nur im Speicher: ${nurImSpeicher}, nur im Anker: ${nurImAnker}; kein stilles Überschreiben).`,
      liste: [],
    };
  }
  return {
    ...basis,
    status: "synchron",
    aktion: "keine",
    eintraege: gueltig.length,
    beschaedigt: 0,
    ankerEintraege: ankerKeys.length,
    synchron,
    liste: [],
  };
}

/** Internes Feld (`register` / `liste`) vor der Ausgabe entfernen. */
function oeffentlichRegelregister(r) {
  const { register: _r, ...rest } = r;
  void _r;
  return rest;
}
function oeffentlichVertraege(v) {
  const { liste: _l, ...rest } = v;
  void _l;
  return rest;
}

/**
 * Kernfunktion (direkt testbar mit injiziertem Store und Pfaden).
 * @param {{store: any, datenVerz: string, zustandVerz: string, pfeffer: string, schreiben?: boolean, am?: string}} opt
 */
export async function ankerInitialisieren({ store, datenVerz, zustandVerz, pfeffer, schreiben = false, am }) {
  const modus = schreiben ? "schreiben" : "trocken";
  if (!nichtLeer(datenVerz)) return ergebnisFehler(AUSGANG.KONFIG_FEHLER, modus, "CENTRIC_DATEN fehlt.");
  if (!nichtLeer(zustandVerz)) return ergebnisFehler(AUSGANG.KONFIG_FEHLER, modus, "CENTRIC_ZUSTAND fehlt.");
  if (!nichtLeer(pfeffer)) return ergebnisFehler(AUSGANG.KONFIG_FEHLER, modus, "CENTRIC_PFEFFER fehlt.");
  if (!store || typeof store.get !== "function" || typeof store.list !== "function") {
    return ergebnisFehler(AUSGANG.KONFIG_FEHLER, modus, "Ungültige Ablage.");
  }
  const daten = path.resolve(datenVerz);
  const zustand = path.resolve(zustandVerz);
  if (ueberlappen(zustand, daten)) {
    return ergebnisFehler(AUSGANG.KONFIG_FEHLER, modus, "CENTRIC_ZUSTAND überlappt mit CENTRIC_DATEN (fail-closed).");
  }

  // Phase 1: Beide Bereiche vollständig lesend prüfen, bevor irgendetwas geschrieben wird.
  const rr = await regelregisterPlanen(store, { zustandVerz: zustand, pfeffer });
  const vt = await vertraegePlanen(store, { zustandVerz: zustand, pfeffer });

  if (rr.status === "fehler" || vt.status === "fehler") {
    return {
      ok: false,
      exitCode: AUSGANG.PRUEF_FEHLER,
      modus,
      regelregister: oeffentlichRegelregister(rr),
      vertraege: oeffentlichVertraege(vt),
    };
  }
  if (rr.status === "abweichend" || vt.status === "abweichend") {
    return {
      ok: false,
      exitCode: AUSGANG.ABWEICHUNG,
      modus,
      regelregister: oeffentlichRegelregister(rr),
      vertraege: oeffentlichVertraege(vt),
    };
  }

  // Phase 2: Nur mit explizitem --schreiben tatsächlich in CENTRIC_ZUSTAND schreiben.
  if (schreiben) {
    try {
      if (rr.status === "initialisieren" && rr.register) {
        await registerAnkerSchreiben(rr.register, { zustandVerz: zustand, pfeffer, am });
        rr.aktion = "geschrieben";
        rr.status = "initialisiert";
      }
      if (vt.status === "initialisieren" && vt.liste.length > 0) {
        for (const e of vt.liste) {
          await vertragAnkerSchreiben(e.vertrag, { zustandVerz: zustand, pfeffer, am });
        }
        vt.aktion = "geschrieben";
        vt.status = "initialisiert";
      }
    } catch (e) {
      return {
        ok: false,
        exitCode: AUSGANG.PRUEF_FEHLER,
        modus,
        fehler: /** @type {Error} */ (e).message,
        regelregister: oeffentlichRegelregister(rr),
        vertraege: oeffentlichVertraege(vt),
      };
    }
  }

  return {
    ok: true,
    exitCode: AUSGANG.OK,
    modus,
    regelregister: oeffentlichRegelregister(rr),
    vertraege: oeffentlichVertraege(vt),
  };
}

/** @param {any} erg */
export function alsText(erg) {
  const zeilen = [`Anker-Initialisierung (${erg.modus}): ${erg.ok ? "OK" : "ABGELEHNT"}`];
  if (erg.fehler) zeilen.push(`Fehler: ${erg.fehler}`);
  if (erg.regelregister) {
    const r = erg.regelregister;
    zeilen.push(`- ${r.datei}: ${r.status} (Einträge: ${r.eintraege}, Aktion: ${r.aktion})${r.grund ? ` — ${r.grund}` : ""}`);
  }
  if (erg.vertraege) {
    const v = erg.vertraege;
    zeilen.push(`- ${v.datei}: ${v.status} (Einträge: ${v.eintraege}${v.beschaedigt ? `, beschädigt: ${v.beschaedigt}` : ""}, Aktion: ${v.aktion})${v.grund ? ` — ${v.grund}` : ""}`);
  }
  return zeilen.join("\n");
}

/** Store öffnen, ohne die einmalige `console.log`-Zeile von ablage.mjs nach stdout zu streuen. */
function storeOeffnen(datenVerz) {
  const altDaten = process.env.CENTRIC_DATEN;
  const altLog = console.log;
  process.env.CENTRIC_DATEN = datenVerz;
  console.log = () => {};
  try {
    return getStore({ name: "centric", consistency: "strong" });
  } finally {
    console.log = altLog;
    if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = altDaten;
  }
}

/**
 * CLI-Einstiegspunkt.
 * @param {string[]} [argv]
 * @param {{env?: Record<string, string | undefined>, schreibenAus?: (s: string) => void, fehlerAus?: (s: string) => void}} [io]
 */
export async function main(
  argv = process.argv.slice(2),
  { env = process.env, schreibenAus = (s) => process.stdout.write(`${s}\n`), fehlerAus = (s) => process.stderr.write(`${s}\n`) } = {},
) {
  const parsed = argumenteParsen(argv);
  if (!parsed.ok) {
    fehlerAus(`FEHLER: ${parsed.fehler}`);
    return AUSGANG.KONFIG_FEHLER;
  }
  if (parsed.hilfe) {
    schreibenAus(HILFETEXT);
    return AUSGANG.OK;
  }
  const datenVerz = parsed.daten ?? env.CENTRIC_DATEN;
  const zustandVerz = parsed.zustand ?? env.CENTRIC_ZUSTAND;
  const pfeffer = env.CENTRIC_PFEFFER;
  const schreiben = parsed.modus === "schreiben";

  if (!nichtLeer(datenVerz) || !nichtLeer(zustandVerz) || !nichtLeer(pfeffer)) {
    const erg = ergebnisFehler(
      AUSGANG.KONFIG_FEHLER,
      parsed.modus,
      !nichtLeer(datenVerz) ? "CENTRIC_DATEN fehlt." : !nichtLeer(zustandVerz) ? "CENTRIC_ZUSTAND fehlt." : "CENTRIC_PFEFFER fehlt.",
    );
    schreibenAus(parsed.json ? JSON.stringify(erg) : alsText(erg));
    return AUSGANG.KONFIG_FEHLER;
  }
  if (ueberlappen(path.resolve(zustandVerz), path.resolve(datenVerz))) {
    const erg = ergebnisFehler(AUSGANG.KONFIG_FEHLER, parsed.modus, "CENTRIC_ZUSTAND überlappt mit CENTRIC_DATEN (fail-closed).");
    schreibenAus(parsed.json ? JSON.stringify(erg) : alsText(erg));
    return AUSGANG.KONFIG_FEHLER;
  }

  let store;
  try {
    store = storeOeffnen(path.resolve(datenVerz));
  } catch (e) {
    const erg = ergebnisFehler(AUSGANG.KONFIG_FEHLER, parsed.modus, /** @type {Error} */ (e).message);
    schreibenAus(parsed.json ? JSON.stringify(erg) : alsText(erg));
    return AUSGANG.KONFIG_FEHLER;
  }

  const erg = await ankerInitialisieren({
    store,
    datenVerz: path.resolve(datenVerz),
    zustandVerz: path.resolve(zustandVerz),
    pfeffer,
    schreiben,
  });
  schreibenAus(parsed.json ? JSON.stringify(erg) : alsText(erg));
  return erg.exitCode;
}

const istDirekt = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (istDirekt) {
  main().then((code) => { process.exitCode = code; }).catch((e) => {
    process.stderr.write(`FEHLER: ${String(e && e.message ? e.message : e)}\n`);
    process.exitCode = AUSGANG.PRUEF_FEHLER;
  });
}
