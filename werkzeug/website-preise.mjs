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

     node werkzeug/website-preise.mjs           schreibt website/preise.json
     node werkzeug/website-preise.mjs --pruefen  nur vergleichen (Ausgang 1 bei Abweichung)

   Danach: Website bauen (CENTRIC_OUT=… python3 website/build.py) und website/DIST-SHA256 neu erzeugen.
   ========================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { websitePreise, FREIGABE_STAND, preisversion, AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { VERBOTENE_SNAPSHOT_SCHLUESSEL, oeffentlichenSnapshotErstellen } from "../server/lib/preisverwaltung.mjs";
import { paketZustand } from "../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKETE } from "../server/lib/paketliste.mjs";

export const ZIEL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "website", "preise.json");

const VERBOTENE_SCHLUESSEL = new Set([
  ...VERBOTENE_SNAPSHOT_SCHLUESSEL,
  "kostenloseTage",
]);

/* Z04 (CENTRIC-Produktentscheidungen.md): Diese 13 zurückgestellten Positionen werden auf der öffentlichen
   Website weder beworben noch zur Buchung oder Abrechnung ausgewiesen (Freizeit und Sport war nie beauftragt). */
export const Z04_ZURUECKGESTELLT = new Set([
  "gastronomie",
  "hotellerie",
  "einzelhandel",
  "reinigung",
  "veranstaltung",
  "freizeit_sport",
  "transport_verkehr",
  "feuerwehr",
  "krankentransport",
  "leitstellen",
  "rettungsdienst",
  "luftrettung",
  "komplexe_bos",
]);

const istZ04Id = (v) => typeof v === "string" && Z04_ZURUECKGESTELLT.has(v.trim().toLowerCase());

export function z04Filtern(pakete) {
  return pakete && Array.isArray(pakete.liste)
    ? {
      ...pakete,
      liste: pakete.liste.filter((p) => (
        p && typeof p === "object"
        && !istZ04Id(p.id)
        && !istZ04Id(p.aliasVon)
        && !istZ04Id(p.aliasFuer)
      )),
    }
    : pakete;
}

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

function hatOffenesBuchungsGate(obj) {
  return !!obj && typeof obj === "object" && (
    (obj.buchungAktiv !== undefined && obj.buchungAktiv !== false)
    || (obj.buchung_aktiv !== undefined && obj.buchung_aktiv !== false)
    || (obj.SELBSTBUCHUNG_FREIGEGEBEN !== undefined && obj.SELBSTBUCHUNG_FREIGEGEBEN !== false)
  );
}

/** Validiert & baut Website-Preisdaten aus einem öffentlichen Snapshot-Objekt (`oeffentlichenSnapshotErstellen`). */
export function websitePreisDatenAusSnapshot(snapshotDaten, freigabe = FREIGABE_STAND, zustand = (id) => paketZustand(id)) {
  if (!snapshotDaten || typeof snapshotDaten !== "object" || Array.isArray(snapshotDaten)) {
    throw new Error("Snapshot-Daten fehlen oder sind kein Objekt.");
  }
  if (hatOffenesBuchungsGate(snapshotDaten)) {
    throw new Error("Snapshot abgelehnt: buchungAktiv/buchung_aktiv muss false bleiben.");
  }
  const quelle = snapshotDaten.snapshot && typeof snapshotDaten.snapshot === "object" ? snapshotDaten.snapshot : snapshotDaten;
  if (hatOffenesBuchungsGate(quelle) || (Array.isArray(quelle.support) && quelle.support.some((s) => hatOffenesBuchungsGate(s)))) {
    throw new Error("Snapshot abgelehnt: buchungAktiv/buchung_aktiv muss false bleiben.");
  }
  /* Fail-closed: verbotene/vertrauliche Schlüssel sowohl im Hüll- als auch im Inhalts-Snapshot sofort ablehnen. */
  pruefeKeineLecks(snapshotDaten);
  pruefeKeineLecks(quelle);
  const paketeMap = Array.isArray(quelle.pakete)
    ? Object.fromEntries(quelle.pakete.filter((p) => p && typeof p.id === "string" && typeof p.preis === "number").map((p) => [p.id, p.preis]))
    : (quelle.pakete && typeof quelle.pakete === "object" ? quelle.pakete : {});
  const validiert = oeffentlichenSnapshotErstellen({ ...quelle, pakete: paketeMap });
  pruefeKeineLecks(validiert);
  return {
    _hinweis: "Erzeugt aus validiertem öffentlichem Preis-Snapshot (oeffentlichenSnapshotErstellen, buchungAktiv: false). Nicht von Hand ändern.",
    ...validiert,
    tarife: { stufe: freigabe.grundtarife, alsPreis: freigabe.grundtarife === "freigegeben" || freigabe.grundtarife === "buchbar", liste: validiert.tarife },
    pakete: z04Filtern(paketUmfangErgaenzen({
      pakete: {
        liste: validiert.pakete.map((p) => ({
          ...p,
          stufe: zustand(p.id) >= 5 ? "buchbar" : (zustand(p.id) === 4 ? "freigegeben" : (zustand(p.id) === 3 ? "technisch verfügbar" : "geplant")),
          alsPreis: zustand(p.id) >= 4,
        })),
      },
    })),
    buchungAktiv: false,
  };
}

/** Die Daten der Website: Ableitung der Preisquelle plus Leistungszeilen der Tarife. Die Argumente nur für Prüfungen
 *  (Gegenproben mit freigegebenen Blöcken); erzeugt wird immer mit dem echten Stand.
 *  @param {any} [freigabe] @param {(id: string) => number} [zustand] */
export function websitePreisDaten(freigabe = FREIGABE_STAND, zustand = (id) => paketZustand(id)) {
  /* P27-5 / L-P1-03: Validierung gegen denselben Snapshot-Builder (`oeffentlichenSnapshotErstellen`) ohne Änderung
     des byte-exakten Standardformats von website/preise.json. */
  const snapCheck = oeffentlichenSnapshotErstellen(preisversion(AKTUELLE_PREISVERSION));
  pruefeKeineLecks(snapCheck);
  const w = websitePreise(freigabe, zustand);
  pruefeKeineLecks(w);
  const pakete = z04Filtern(paketUmfangErgaenzen(w));
  return {
    _hinweis: "Erzeugt mit node werkzeug/website-preise.mjs aus server/lib/preise.mjs (websitePreise, "
      + "FREIGABE_STAND, Paketzustand, Leistungszeilen) und dem Paketumfang der Registry. Nicht von Hand ändern.",
    ...w,
    pakete,
  };
}

export const alsText = (d) => `${JSON.stringify(d, null, 2)}\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const snapArg = process.argv.find((a) => a.startsWith("--snapshot="));
  const soll = snapArg
    ? alsText(websitePreisDatenAusSnapshot(JSON.parse(readFileSync(path.resolve(snapArg.slice("--snapshot=".length)), "utf8"))))
    : alsText(websitePreisDaten());
  if (process.argv.includes("--pruefen")) {
    let ist = "";
    try { ist = readFileSync(ZIEL, "utf8"); } catch { /* fehlt */ }
    if (ist !== soll) { console.error("website/preise.json weicht von der Preisquelle ab: node werkzeug/website-preise.mjs"); process.exit(1); }
    console.log("website/preise.json = Preisquelle");
  } else {
    writeFileSync(ZIEL, soll);
    console.log(`geschrieben: ${path.relative(process.cwd(), ZIEL)}`);
  }
}
