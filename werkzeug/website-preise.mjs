#!/usr/bin/env node
/* ==========================================================================
   WEBSITE-PREISE — website/preise.json aus der einen Preisquelle erzeugen

   Die Website (website/build.py, nur Python-Standardmodule) nennt keine eigene Zahl. Sie liest website/preise.json, und
   diese Datei ist genau die Ableitung websitePreise() aus server/lib/preise.mjs (Zahlen, Stufe, alsPreis, Hinweis) mit dem
   Paketzustand der Anwendung (server/lib/paketstand.mjs) und den Leistungszeilen (server/lib/leistungen.mjs).
   In PREISARCHITEKTUR 2027 werden die öffentlichen Intelligence-Tarife und Nachbuchungen freiwillig ausgegeben; interne
   Größen (apiBudget, apiBudgetErhoehung, gilt, hoechstKunden, Individual-Staffeln, kostenloseTage) bleiben strikt draußen.
   pruefungen/website-quelle.test.js hält Datei und Quelle gleich: Ändert sich die Quelle, ist der Test rot, bis diese
   Datei neu erzeugt ist.

     node werkzeug/website-preise.mjs           schreibt website/preise.json und website/tarife-vorschau.json
     node werkzeug/website-preise.mjs --pruefen  vergleicht beide Dateien (Ausgang 1 bei Abweichung)
     node werkzeug/website-preise.mjs --vorschau schreibt/prüft nur website/tarife-vorschau.json

   Danach: Website bauen (CENTRIC_OUT=… python3 website/build.py) und website/DIST-SHA256 neu erzeugen.
   ========================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  websitePreise, FREIGABE_STAND, preisversion, AKTUELLE_PREISVERSION, istPrioritySupportId,
} from "../server/lib/preise.mjs";
import {
  VERBOTENE_SNAPSHOT_SCHLUESSEL,
  Z04_ZURUECKGESTELLT,
  oeffentlichenSnapshotErstellen,
  snapshotPaketeMapErstellen,
  z04Filtern,
} from "../server/lib/preisverwaltung.mjs";
import { paketZustand } from "../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKETE } from "../server/lib/paketliste.mjs";

export { Z04_ZURUECKGESTELLT, z04Filtern };

export const ZIEL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "website", "preise.json");
export const ZIEL_VORSCHAU = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "website", "tarife-vorschau.json");

const VERBOTENE_SCHLUESSEL = new Set([
  ...VERBOTENE_SNAPSHOT_SCHLUESSEL,
  "kostenloseTage",
]);

function pruefeKeineLecks(obj, pfad = "root") {
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => pruefeKeineLecks(v, `${pfad}[${i}]`));
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) {
      throw new Error(`website/preise.json Leck-Sperre: verbotenes Feld ${pfad}.${k}`);
    }
    pruefeKeineLecks(v, `${pfad}.${k}`);
  }
}

function paketUmfangErgaenzen(w) {
  /* E6-4 (Q-D): je Paket der tatsächliche Umfang aus der Registry (server/lib/branchenmodule.mjs) und der Paketliste
     (server/lib/paketliste.mjs): `verfuegbar` und die Module mit Name, Beschreibung und Status. Die Website nennt damit
     genau den Umfang der Anwendung statt eines eigenen „Geplanten Umfangs“. Alias-Ziel-IDs (pflegeeinrichtungen/krankenhaus)
     spiegeln den Umfang ihrer Quelle (pflege/klinik), ohne zweite Implementierung. */
  return w.pakete && Array.isArray(w.pakete.liste) ? {
    ...w.pakete,
    liste: w.pakete.liste.map((p) => {
      const quellId = PAKETE.some((x) => x.id === p.id) ? p.id : (p.aliasVon || null);
      const app = quellId ? PAKETE.find((x) => x.id === quellId) : null;
      if (!app) return p;
      const module = BRANCHENMODULE.filter((m) => m.pakete.includes(app.id) && app.merkmale.includes(m.merkmal))
        .map((m) => ({ id: m.id, name: m.name, beschreibung: m.beschreibung, status: m.status }));
      return { ...p, umfang: { verfuegbar: app.verfuegbar, module } };
    }),
  } : w.pakete;
}

/**
 * Ermittelt die kommerziellen Buchungsschalter dynamisch aus Umgebung/Optionen (streng fail-closed, Default `false`).
 * Bei `CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true"` oder `opt.notAus === true` bleiben beide Schalter immer `false`.
 * @param {Record<string, string | undefined>} [env]
 * @param {{ buchungAktiv?: boolean, selbstbuchungFreigegeben?: boolean, notAus?: boolean }} [opt]
 */
export function buchungsGatesAusUmgebung(env = process.env, opt = {}) {
  const e = env && typeof env === "object" ? env : {};
  const o = opt && typeof opt === "object" ? opt : {};
  const notAus = e.CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true" || o.notAus === true;
  if (notAus) {
    return Object.freeze({ buchungAktiv: false, selbstbuchungFreigegeben: false, notAus: true });
  }
  const buchungAktiv = o.buchungAktiv !== undefined
    ? o.buchungAktiv === true
    : e.CENTRIC_BUCHUNG_AKTIV === "true";
  const selbstbuchungFreigegeben = o.selbstbuchungFreigegeben !== undefined
    ? o.selbstbuchungFreigegeben === true
    : e.CENTRIC_SELBSTBUCHUNG_FREIGABE === "true";
  return Object.freeze({ buchungAktiv, selbstbuchungFreigegeben, notAus: false });
}

function hatOffenesBuchungsGate(obj, gates = {}) {
  if (!obj || typeof obj !== "object") return false;
  const buchungErlaubt = gates.notAus !== true && gates.buchungAktiv === true;
  const selbstbuchungErlaubt = gates.notAus !== true && gates.selbstbuchungFreigegeben === true;
  const buchungFeldOffen = (wert) => wert !== undefined && wert !== false && !(buchungErlaubt && wert === true);
  const selbstbuchungFeldOffen = (wert) => wert !== undefined && wert !== false && !(selbstbuchungErlaubt && wert === true);
  return buchungFeldOffen(obj.buchungAktiv)
    || buchungFeldOffen(obj.buchung_aktiv)
    || selbstbuchungFeldOffen(obj.SELBSTBUCHUNG_FREIGEGEBEN);
}

/** Validiert & baut Website-Preisdaten aus einem öffentlichen Snapshot-Objekt (`oeffentlichenSnapshotErstellen`). */
export function websitePreisDatenAusSnapshot(snapshotDaten, freigabe = FREIGABE_STAND, zustand = (id) => paketZustand(id), opt = {}) {
  if (!snapshotDaten || typeof snapshotDaten !== "object" || Array.isArray(snapshotDaten)) {
    throw new Error("Snapshot-Daten fehlen oder sind kein Objekt.");
  }
  const gates = buchungsGatesAusUmgebung(process.env, opt);
  if (hatOffenesBuchungsGate(snapshotDaten, gates)) {
    throw new Error("Snapshot abgelehnt: buchungAktiv/buchung_aktiv muss false bleiben.");
  }
  const quelle = snapshotDaten.snapshot && typeof snapshotDaten.snapshot === "object" ? snapshotDaten.snapshot : snapshotDaten;
  if (hatOffenesBuchungsGate(quelle, gates) || (Array.isArray(quelle.support) && quelle.support.some((s) => hatOffenesBuchungsGate(s, gates)))) {
    throw new Error("Snapshot abgelehnt: buchungAktiv/buchung_aktiv muss false bleiben.");
  }
  /* Fail-closed: verbotene/vertrauliche Schlüssel sowohl im Hüll- als auch im Inhalts-Snapshot sofort ablehnen. */
  pruefeKeineLecks(snapshotDaten);
  pruefeKeineLecks(quelle);
  const paketeMap = snapshotPaketeMapErstellen(quelle.pakete);
  const validiert = oeffentlichenSnapshotErstellen({ ...quelle, pakete: paketeMap });
  pruefeKeineLecks(validiert);
  const effBuchungAktiv = gates.buchungAktiv === true
    && gates.selbstbuchungFreigegeben === true
    && quelle.buchungAktiv === true;
  return {
    _hinweis: effBuchungAktiv
      ? "Erzeugt aus validiertem öffentlichem Preis-Snapshot (oeffentlichenSnapshotErstellen, buchungAktiv: true)."
      : "Erzeugt aus validiertem öffentlichem Preis-Snapshot (oeffentlichenSnapshotErstellen, buchungAktiv: false). Nicht von Hand ändern.",
    ...validiert,
    tarife: { stufe: freigabe.grundtarife, alsPreis: freigabe.grundtarife === "freigegeben" || freigabe.grundtarife === "buchbar", liste: validiert.tarife },
    pakete: paketUmfangErgaenzen({
      pakete: z04Filtern({
        liste: validiert.pakete.map((p) => ({
          ...p,
          stufe: zustand(p.id) >= 5 ? "buchbar" : (zustand(p.id) === 4 ? "freigegeben" : (zustand(p.id) === 3 ? "technisch verfügbar" : "geplant")),
          alsPreis: zustand(p.id) >= 4,
        })),
      }),
    }),
    buchungAktiv: effBuchungAktiv,
  };
}

/** Die Daten der Website: Ableitung der Preisquelle plus Leistungszeilen der Tarife. Die Argumente nur für Prüfungen
 *  (Gegenproben mit freigegebenen Blöcken); erzeugt wird immer mit dem echten Stand.
 *  @param {any} [freigabe] @param {(id: string) => number} [zustand] @param {{ buchungAktiv?: boolean, selbstbuchungFreigegeben?: boolean, notAus?: boolean }} [opt] */
export function websitePreisDaten(freigabe = FREIGABE_STAND, zustand = (id) => paketZustand(id), opt = {}) {
  /* P27-5 / L-P1-03: Validierung gegen denselben Snapshot-Builder (`oeffentlichenSnapshotErstellen`) ohne Änderung
     des byte-exakten Standardformats von website/preise.json. */
  const gates = buchungsGatesAusUmgebung(process.env, opt);
  const effBuchungAktiv = gates.buchungAktiv === true && gates.selbstbuchungFreigegeben === true;
  const snapCheck = oeffentlichenSnapshotErstellen(preisversion(AKTUELLE_PREISVERSION));
  pruefeKeineLecks(snapCheck);
  const w = websitePreise(freigabe, zustand);
  pruefeKeineLecks(w);
  const pakete = paketUmfangErgaenzen({ pakete: z04Filtern(w.pakete) });
  return {
    _hinweis: "Erzeugt mit node werkzeug/website-preise.mjs aus server/lib/preise.mjs (websitePreise, "
      + "FREIGABE_STAND, Paketzustand, Leistungszeilen) und dem Paketumfang der Registry. Nicht von Hand ändern.",
    ...w,
    pakete,
    ...(effBuchungAktiv ? { buchungAktiv: true } : {}),
  };
}

function tarifVorschauHinweis(t, w, anrechnung) {
  if (t.id === "basis") {
    return `Standortübergreifende Planung inklusive; jeder weitere Standort ${w.zusatzStandort.preis} € netto/Monat.`;
  }
  if (t.id === "pro") {
    return `Kundenweite Zählung über alle Standorte (kein Standort-Cap); Wachstumsschutz ${w.wachstumsschutz.tage} Tage bis ${t.wachstumsschutzMaxMitarbeiter} MA.`;
  }
  if ((t.id === "enterprise" || t.id === "corporate") && typeof anrechnung === "number") {
    return `${anrechnung} € Anrechnung je Inklusivplatz für Specialized-Pakete.`;
  }
  return "";
}

/** Erzeugt website/tarife-vorschau.json konsistent aus derselben Quelle (server/lib/preise.mjs) inkl. pakete & support.
 *  Strikt leckfrei und fail-closed (Standard `buchungAktiv: false`, dynamisch nur bei expliziten Env-/Opt-Flags ohne Not-Aus).
 *  @param {any} [freigabe] @param {(id: string) => number} [zustand] @param {{ buchungAktiv?: boolean, selbstbuchungFreigegeben?: boolean, notAus?: boolean }} [opt] */
export function websiteTarifVorschauDaten(freigabe = FREIGABE_STAND, zustand = (id) => paketZustand(id), opt = {}) {
  const gates = buchungsGatesAusUmgebung(process.env, opt);
  const effBuchungAktiv = gates.buchungAktiv === true && gates.selbstbuchungFreigegeben === true;
  const w = websitePreisDaten(freigabe, zustand, opt);
  const v = preisversion(w.version);
  const anrechnung = typeof v.inklusivAnrechnung === "number" ? v.inklusivAnrechnung : null;
  const jv = w.rabatte.jahresvorauszahlungProzent;
  const pilotPct = w.rabatte.pilot && typeof w.rabatte.pilot.prozent === "number" ? w.rabatte.pilot.prozent : null;
  const abPreisText = w.individual.grund.toLocaleString("de-DE");
  const abMa = w.individuellAb.aktiveMitarbeiter;
  const vorschau = {
    _hinweis: effBuchungAktiv
      ? `Angebot auf Basis der Preisversion ${w.version} (erzeugt mit node werkzeug/website-preise.mjs aus server/lib/preise.mjs). Online-Buchung gemäß Umgebung/Flag freigegeben.`
      : `Geplantes Angebot zum Kundenstart auf Basis der Preisversion ${w.version} (erzeugt mit node werkzeug/website-preise.mjs aus server/lib/preise.mjs). Kostenpflichtige Online-Buchung bleibt deaktiviert.`,
    status: effBuchungAktiv ? "buchbar" : "geplant",
    preisversion: w.version,
    buchungAktiv: effBuchungAktiv,
    buchungHinweis: effBuchungAktiv
      ? "Kostenpflichtige Online-Buchung ist gemäß aktiver Betreiberfreigabe (BUCHUNG_AKTIV + SELBSTBUCHUNG_FREIGEGEBEN) freigegeben. Alle Beträge netto zzgl. gesetzl. USt (Regelbesteuerung, derzeit 19 % im Inland)."
      : "Geplantes Angebot zum Kundenstart — kostenpflichtige Online-Buchung ist deaktiviert. Es erfolgt keine verbindliche Online-Bestellung; die Preisangaben dienen der Vorabinformation vor Vertragsschluss. Alle Beträge netto zzgl. gesetzl. USt (Regelbesteuerung, derzeit 19 % im Inland).",
    zusatzPlanerNetto: w.zusatzPlaner.preis,
    zusatzStandortNetto: w.zusatzStandort.preis,
    zusatzBetriebsleiterNetto: w.zusatzBetriebsleiter.preis,
    wachstumsschutzTage: w.wachstumsschutz.tage,
    standortStaffel: w.standortStaffel.liste,
    jahresvorauszahlungProzent: jv,
    jahresvorauszahlungHinweis: `${jv} % Nachlass bei Jahresvorauszahlung auf rabattfähige Bestandteile${pilotPct !== null ? `; ${pilotPct} % für ausgewählte Pilotkunden` : ""}. Rabatte werden nicht automatisch kombiniert.`,
    tarife: w.tarife.liste.map((t) => ({
      id: t.id,
      name: t.name,
      grund: t.grund,
      preisStatus: "bestaetigt",
      standorte: t.standorteInklusive,
      aktiveMaMax: t.maxMitarbeiter,
      wachstumsschutzMax: t.wachstumsschutzMaxMitarbeiter,
      planerInklusive: t.planerInklusive,
      betriebsleiterInklusive: t.kostenloseBetriebsleiter,
      paketeInklusive: t.paketeInklusive,
      hinweis: tarifVorschauHinweis(t, w, anrechnung),
    })),
    individual: {
      id: w.individual.id,
      name: w.individual.name,
      abPreis: w.individual.grund,
      aufAnfrage: w.individual.aufAnfrage === true,
      hinweis: `ab ${abPreisText} €/Mon., Preis auf Anfrage ab ${abMa} aktiven Mitarbeitenden (ohne öffentliche Staffeln).`,
    },
    pakete: w.pakete.liste.map((p) => ({
      id: p.id,
      preis: p.preis,
      kategorie: p.kategorie,
      stufe: p.stufe,
      alsPreis: p.alsPreis,
      ...(p.anrechnung !== undefined && p.anrechnung !== null ? { anrechnung: p.anrechnung } : {}),
      enthaelt: Array.isArray(p.enthaelt) ? p.enthaelt : [],
      ...(p.aliasFuer ? { aliasFuer: p.aliasFuer } : {}),
      ...(p.aliasVon ? { aliasVon: p.aliasVon } : {}),
    })),
    support: w.support.liste.map((s) => ({
      id: s.id,
      name: s.name,
      preis: s.preis,
      reaktionsziel: s.reaktionsziel,
      aktiv: istPrioritySupportId(s.id) ? false : s.aktiv === true,
    })),
    intelligence: w.intelligence.liste.map((t) => ({
      id: t.id,
      name: t.name,
      preis: t.preis,
      credits: t.credits,
      einheiten: t.einheiten,
    })),
    creditZusatzpaket: {
      id: w.creditZusatzpaket.id,
      preis: w.creditZusatzpaket.preis,
      credits: w.creditZusatzpaket.credits,
      einheiten: w.creditZusatzpaket.einheiten,
    },
    grosskundenHinweis: `Ab ${abMa} aktiven Mitarbeitenden: CENTRIC ${w.individual.name} (ab ${abPreisText} €/Mon., Preis auf Anfrage). Zusätzliche Standorte ${w.zusatzStandort.preis} €, Zusatz-Planer ${w.zusatzPlaner.preis} €, Zusatz-Betriebsleiter ${w.zusatzBetriebsleiter.preis} € netto/Monat zzgl. gesetzl. USt (Regelbesteuerung, derzeit 19 % im Inland).`,
  };
  if (hatOffenesBuchungsGate(vorschau, gates)) {
    throw new Error("website/tarife-vorschau.json Sperre: buchungAktiv muss false bleiben.");
  }
  pruefeKeineLecks(vorschau);
  return vorschau;
}

export const alsText = (d) => `${JSON.stringify(d, null, 2)}\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const snapArg = process.argv.find((a) => a.startsWith("--snapshot="));
  const nurVorschau = process.argv.includes("--vorschau");
  const pruefen = process.argv.includes("--pruefen");
  const cliOpt = {
    ...(process.argv.includes("--buchung-aktiv") ? { buchungAktiv: true } : {}),
    ...(process.argv.includes("--selbstbuchung-freigegeben") ? { selbstbuchungFreigegeben: true } : {}),
  };
  if (snapArg) {
    const soll = alsText(websitePreisDatenAusSnapshot(JSON.parse(readFileSync(path.resolve(snapArg.slice("--snapshot=".length)), "utf8")), FREIGABE_STAND, (id) => paketZustand(id), cliOpt));
    if (pruefen) {
      let ist = "";
      try { ist = readFileSync(ZIEL, "utf8"); } catch { /* fehlt */ }
      if (ist !== soll) { console.error("website/preise.json weicht von der Preisquelle ab: node werkzeug/website-preise.mjs"); process.exit(1); }
      console.log("website/preise.json = Preisquelle");
    } else {
      writeFileSync(ZIEL, soll);
      console.log(`geschrieben: ${path.relative(process.cwd(), ZIEL)}`);
    }
  } else {
    const ziele = nurVorschau
      ? [[ZIEL_VORSCHAU, alsText(websiteTarifVorschauDaten(FREIGABE_STAND, (id) => paketZustand(id), cliOpt)), "website/tarife-vorschau.json"]]
      : [
        [ZIEL, alsText(websitePreisDaten(FREIGABE_STAND, (id) => paketZustand(id), cliOpt)), "website/preise.json"],
        [ZIEL_VORSCHAU, alsText(websiteTarifVorschauDaten(FREIGABE_STAND, (id) => paketZustand(id), cliOpt)), "website/tarife-vorschau.json"],
      ];
    if (pruefen) {
      let fehler = false;
      for (const [zielPfad, soll, label] of ziele) {
        let ist = "";
        try { ist = readFileSync(zielPfad, "utf8"); } catch { /* fehlt */ }
        if (ist !== soll) {
          console.error(`${label} weicht von der Preisquelle ab: node werkzeug/website-preise.mjs`);
          fehler = true;
        }
      }
      if (fehler) process.exit(1);
      console.log(ziele.map(([, , label]) => `${label} = Preisquelle`).join(" · "));
    } else {
      for (const [zielPfad, soll] of ziele) {
        writeFileSync(zielPfad, soll);
        console.log(`geschrieben: ${path.relative(process.cwd(), zielPfad)}`);
      }
    }
  }
}
