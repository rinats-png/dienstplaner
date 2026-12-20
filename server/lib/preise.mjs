/* ==========================================================================
   PREISQUELLE — eine gemeinsame, versionierte Quelle (Betreiberentscheidung 03.12.2026, Teil A P-1 … P-7,
   docs/acc45/ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03.md)

   Website, Rechner, Betreiberkonsole, Kundenverwaltung, Paketverwaltung, Rechnungsausgang und Doku lesen die Zahlen
   nur von hier. Eine Preisversion wird nie geändert, nur eine neue angehängt: Ein Vertrag behält die Version, unter der
   er geschlossen wurde (P-7, keine Rückwirkung). Ein Bestand ohne Versionsangabe stammt aus der Zeit vor dem 03.12.2026
   und rechnet mit der alten Fassung.

   Was hier NICHT entschieden wird: ob ein Paket buchbar ist (Zustand 5, nur Betreiberfreigabe im Code,
   server/lib/paketstand.mjs) und ob für ein Paket ein Abrechnungsgrund vorliegt (ausdrückliche Zustimmung, Vertrag).
   Beides reicht der Aufrufer als `berechenbar` herein; Test- und Pilotbetrieb lösen nie Kosten aus.
   ========================================================================== */

import { tarifLeistungen, leistungFuerWebsite } from "./leistungen.mjs";
import { paketZustand, paketTag } from "./paketstand.mjs";
import { TESTTAGE } from "./testbetrieb.mjs";

const tief = (o) => {
  if (o && typeof o === "object") { for (const v of Object.values(o)) tief(v); Object.freeze(o); }
  return o;
};

/** Standortstaffel (P-5): Zuschlag je zusätzlichem Standort nach seiner eigenen Größe. `bis: null` = ohne Obergrenze. */
const STAFFEL = [
  { bis: 14, zuschlag: 0, label: "bis 14 Personen" },
  { bis: 40, zuschlag: 29, label: "15 – 40 Personen" },
  { bis: 80, zuschlag: 49, label: "41 – 80 Personen" },
  { bis: 150, zuschlag: 79, label: "81 – 150 Personen" },
  { bis: null, zuschlag: 119, label: "über 150 Personen" },
];

export const ALTE_PREISVERSION = "2026-11-24";
/** Preisversion vom 03.12.2026: historisch, bleibt unverändert bestehen (Bestandsregel 04.12.2026, keine Rückwirkung). */
export const PREISVERSION_1203 = "2026-12-03";
/** Preisversion vom 11.12.2026: historisch, bleibt bytegenau unverändert bestehen (Bestandsregel, keine Rückwirkung). */
export const PREISVERSION_1211 = "2026-12-11";
/** Verbindliche Preisversion vom 19.12.2026 (V3 § 11): Basis 79 €/100 MA/2 Planer/1 Standort, Business 199 €/200 MA (bei 2 Standorten max. 100 MA je Standort)/3 Planer/2 Standorte, Enterprise 379 €/500 MA/6 Planer/4 Standorte/2 Inklusivpakete. */
export const PREISVERSION_1219 = "2026-12-19";
/** Die aktuell gültige Preisversion für neue Verträge und neue Angebote (Betreiberbeschluss 2026-12-19, V3 § 11). */
export const AKTUELLE_PREISVERSION = "2026-12-19";

/**
 * Kompatibilitätskonstante für die abgeschlossene Preisversion 2026-12-19 (V3 § 11 — alle Werte verbindlich festgelegt).
 */
export const TODO_BETREIBERAUFTRAG_2026_12_19 = tief({
  proNeupreisNetto: 199,
  proMaxMitarbeiter: 200,
  proMaxMitarbeiterProStandort: 100,
  proPlanerInklusive: 3,
  proStandorteInklusive: 2,
  zusatzPlanerNetto: 25,
  standortStaffel: [],
  jahresvorauszahlungProzent: 10,
});
/** Verbindlicher Business/Pro-Monatspreis netto aus Preisversion 2026-12-19. */
export const PRO_NEUPREIS_AUS_AUFTRAG = TODO_BETREIBERAUFTRAG_2026_12_19.proNeupreisNetto;

/** Reihenfolge der Grundtarife (aufsteigend); `pro` ist Business. */
export const TARIF_RANG = Object.freeze(["basis", "pro", "enterprise"]);
/** Zuordnung der Funktionen T6, R7, R8 (Nummern aus docs/kennzahlen/funktionen.json) in Versionen ohne eigenes Feld
 *  `funktionen`: die Koordinatorauslegung vom 03.12.2026 (Mindesttarif Business). */
const FUNKTIONEN_BIS_1203 = Object.freeze({ T6: "pro", R7: "pro", R8: "pro" });

export const PREISVERSIONEN = tief({
  /* Vorläufiges Preismodell (P2-39, 24.11.2026): Grundlage aller Bestände ohne Versionsangabe. Unverändert übernommen. */
  [ALTE_PREISVERSION]: {
    id: ALTE_PREISVERSION, gueltigAb: "2026-11-24", quelle: "Betreiberentscheidung P2-39 (vorläufig)",
    tarife: [
      { id: "basis", name: "Basis", grund: 89, planerInklusive: 1, standorteInklusive: 1, paketeInklusive: 0 },
      { id: "pro", name: "Business", grund: 159, planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0 },
      { id: "enterprise", name: "Enterprise", grund: 279, planerInklusive: 8, standorteInklusive: 4, paketeInklusive: 2 },
    ],
    pakete: { sicherheit: 79, pflege: 89, klinik: 129, industrie: 59 },
    paketEnthaelt: {},
    zusatzPlaner: 25,
    standortStaffel: STAFFEL,
    individuellAb: { planer: 17, zuschlagspflichtigeStandorte: 10 },
    intelligence: [],
    creditZusatzpaket: null,
    rabatte: { jahresvorauszahlungProzent: 0, pilot: null, kumulierbar: false },
    einrichtung: null,
    testbetrieb: { tage: 30, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
  },
  /* Betreiberentscheidung 03.12.2026, Teil A. HISTORISCH und unverändert: Verträge, die unter dieser Version
     geschlossen wurden, behalten sie (keine Rückwirkung). Die Rabatte und die Tarifzuordnung vom 11.12.2026 stehen
     in der Version 2026-12-11. */
  [PREISVERSION_1203]: {
    id: PREISVERSION_1203, gueltigAb: "2026-12-03", quelle: "Betreiberentscheidung 03.12.2026, Teil A P-1 … P-7",
    tarife: [
      { id: "basis", name: "Basis", grund: 69, planerInklusive: 1, standorteInklusive: 1, paketeInklusive: 0 },
      { id: "pro", name: "Business", grund: 159, planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0 },
      { id: "enterprise", name: "Enterprise", grund: 299, planerInklusive: 8, standorteInklusive: 4, paketeInklusive: 1 },
    ],
    pakete: { sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 },
    /* Klinik enthält Pflege ohne Doppelberechnung (P-4). */
    paketEnthaelt: { klinik: ["pflege"] },
    zusatzPlaner: 25,
    standortStaffel: STAFFEL,
    individuellAb: { planer: 16, zuschlagspflichtigeStandorte: 9 },
    intelligence: [
      { id: "intelligence", name: "Intelligence", preis: 19, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, credits: 5000, apiBudget: 35 },
    ],
    /* I-3: Zusatzpaket Credits (Stufe „geplant"; Credits baut W6b). */
    creditZusatzpaket: { credits: 500, preis: 15 },
    /* Rabatte (P-6). Koordinatorauslegung 03.12.2026, Bestätigung durch den Betreiber offen: nicht kumulierbar heißt, es
       gilt der höhere; Rabatte wirken auf Grundtarif, Planer, Standorte und Branchenpakete — nicht auf Intelligence-Tarife
       und Credit-Zusatzpakete (hartes API-Budget), nicht auf einmalige Leistungen. */
    rabatte: { jahresvorauszahlungProzent: 10, pilot: { prozent: 20, monate: 12, hoechstKunden: 10 }, kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"] },
    einrichtung: { selbst: 0, persoenlichAb: 199, migration: "nach Angebot" },
    testbetrieb: { tage: TESTTAGE, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
  },
  /* Betreiberbeschluss 11.12.2026, Teil L Nr. 51–60 und Teil N Nr. 62/65/66. Gleich bleiben Grundpreise, Planer, Standorte,
     Zusatzstandortstaffel, Branchenpakete, Intelligence-Preise und Einrichtungspreise. Neu: Jahresrabatt 15 % (statt 10 %),
     Pilotrabatt 20 % für die ersten zwölf Vertragsmonate der ersten zehn Pilotunternehmen (nach 60 kostenlosen Pilottagen;
     der zwischenzeitlich diskutierte 10-%-Pilotrabatt gilt nicht), keine Kombination (der höhere gilt), Rabattumfang
     (Grundtarif, Planer, Standorte, Branchenpakete; nicht Intelligence, Zusatzcredits, Einrichtung, Migration), Zusatzpaket
     mit 4 € API-Budget (bestätigt) und die Tarifzuordnung T6 (ab Business) sowie R7/R8 (in allen Tarifen). */
  [PREISVERSION_1211]: {
    id: PREISVERSION_1211, gueltigAb: "2026-12-11", quelle: "Betreiberbeschluss 11.12.2026, Teil L Nr. 51–60",
    tarife: [
      { id: "basis", name: "Basis", grund: 69, planerInklusive: 1, standorteInklusive: 1, paketeInklusive: 0 },
      { id: "pro", name: "Business", grund: 159, planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0 },
      { id: "enterprise", name: "Enterprise", grund: 299, planerInklusive: 8, standorteInklusive: 4, paketeInklusive: 1 },
    ],
    pakete: { sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 },
    paketEnthaelt: { klinik: ["pflege"] },
    zusatzPlaner: 25,
    standortStaffel: STAFFEL,
    individuellAb: { planer: 16, zuschlagspflichtigeStandorte: 9 },
    intelligence: [
      { id: "intelligence", name: "Intelligence", preis: 19, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, credits: 5000, apiBudget: 35 },
    ],
    /* Credits gelten je Betrieb; das Zusatzpaket erweitert Credits und internes API-Budget für den Monat der Buchung
       (kein Übertrag, keine automatische kostenpflichtige Nachbuchung). 4 € Budgeterhöhung: vom Betreiber bestätigt. */
    creditZusatzpaket: { credits: 500, preis: 15, apiBudgetErhoehung: 4 },
    rabatte: {
      jahresvorauszahlungProzent: 15, jahresMonate: 12,
      pilot: { prozent: 20, monate: 12, hoechstKunden: 10, kostenloseTage: 60, monatsgenau: true },
      kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"],
      nichtRabattfaehig: ["intelligence", "creditZusatzpaket", "einrichtung", "migration"],
    },
    einrichtung: { selbst: 0, persoenlichAb: 199, migration: "nach Angebot" },
    testbetrieb: { tage: TESTTAGE, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
    /* Tarifentscheidung (keine Aktivierung noch ungeprüfter Funktionen): Mindesttarif je Funktion. */
    funktionen: { T6: "pro", R7: "basis", R8: "basis" },
  },
  /* Verbindliche Preisversion 2026-12-19 (V3 § 11): historische Versionen 2026-11-24, 2026-12-03 und 2026-12-11
     bleiben bytegenau unverändert (keine Rückwirkung auf bestehende Verträge und Rechnungen).
     Innerhalb der Standardtarife gibt es keine zusätzlichen Standortpauschalen; individuelles Angebot ab
     501 aktiven Beschäftigten, 5 Standorten oder 16 gezählten Planern (erster Betriebsleiter zusätzlich inklusive). */
  [PREISVERSION_1219]: {
    id: PREISVERSION_1219,
    gueltigAb: "2026-12-19",
    quelle: "Betreiberauftrag 2026-12-19 (V3 § 11 — verbindliches Tarifmodell)",
    tarife: [
      {
        id: "basis", name: "Basis", grund: 79,
        planerInklusive: 2, standorteInklusive: 1, paketeInklusive: 0,
        maxMitarbeiter: 100, kostenloseBetriebsleiter: 1,
      },
      {
        id: "pro", name: "Business", grund: 199,
        planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0,
        maxMitarbeiter: 200, maxMitarbeiterProStandort: 100, kostenloseBetriebsleiter: 1,
      },
      {
        id: "enterprise", name: "Enterprise", grund: 379,
        planerInklusive: 6, standorteInklusive: 4, paketeInklusive: 2,
        maxMitarbeiter: 500, kostenloseBetriebsleiter: 1,
      },
    ],
    pakete: { sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 },
    paketEnthaelt: { klinik: ["pflege"] },
    zusatzPlaner: 25,
    standortStaffel: [],
    individuellAb: { planer: 16, standorte: 5, aktiveMitarbeiter: 501 },
    intelligence: [
      { id: "intelligence", name: "Intelligence", preis: 19, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, credits: 5000, apiBudget: 35 },
    ],
    creditZusatzpaket: { credits: 500, preis: 15, apiBudgetErhoehung: 4 },
    rabatte: {
      jahresvorauszahlungProzent: 10,
      jahresMonate: 12,
      pilot: { prozent: 20, monate: 12, hoechstKunden: 10, kostenloseTage: 60, monatsgenau: true },
      kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"],
      nichtRabattfaehig: ["intelligence", "creditZusatzpaket", "einrichtung", "migration"],
    },
    einrichtung: { selbst: 0, persoenlichAb: 199, migration: "nach Angebot" },
    testbetrieb: { tage: TESTTAGE, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
    funktionen: { T6: "pro", R7: "basis", R8: "basis" },
  },
});

/** Eine Preisversion; eine unbekannte ist ein Programmfehler (wirft). */
export function preisversion(id) {
  if (typeof id !== "string" || !Object.hasOwn(PREISVERSIONEN, id)) throw new Error(`Unbekannte Preisversion: ${id}`);
  return PREISVERSIONEN[id];
}

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONAT = /^\d{4}-\d{2}$/;

/** Echtes Kalenderdatum JJJJ-MM-TT, nicht nach `heute` (W14 L-2). */
export function datumGueltig(tag, heute) {
  if (typeof tag !== "string" || !TAG.test(tag)) return false;
  const [j, mo, t] = tag.split("-").map(Number);
  const d = new Date(Date.UTC(j, mo - 1, t));
  if (d.getUTCFullYear() !== j || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== t) return false;
  return typeof heute !== "string" || tag <= heute;
}

const versionGueltig = (v) => typeof v === "string" && Object.hasOwn(PREISVERSIONEN, v);
const zustimmungGueltig = (z) => !!z && typeof z === "object" && typeof z.von === "string" && z.von.trim() !== ""
  && datumGueltig(z.datum) && versionGueltig(z.von_version) && versionGueltig(z.zu_version);

/**
 * Die Preisversion eines Vertrags (W14 M-2). Serverfelder des Betriebs: `preisversion` (gilt heute) und
 * `preisversionZustimmungen` (Liste der Wechsel { von, datum, von_version, zu_version }). Ein Betrieb ohne gültige
 * Version stammt aus der Zeit vor dem 03.12.2026: die alte — nie rückwirkend die neue. Kein Betrieb (Angebot): die
 * aktuelle.
 *
 * Mit `monat` (JJJJ-MM): die Version, die in diesem Monat galt. Ein Wechsel wirkt ab dem Monat NACH dem Datum der
 * Zustimmung; frühere und bereits abgerechnete Monate behalten ihre Version.
 * @param {any} m Betrieb oder null @param {string} [monat]
 */
export function preisversionFuer(m, monat) {
  if (!m || typeof m !== "object") return AKTUELLE_PREISVERSION;
  const heute = versionGueltig(m.preisversion) ? m.preisversion : ALTE_PREISVERSION;
  if (typeof monat !== "string" || !MONAT.test(monat)) return heute;
  const wechsel = (Array.isArray(m.preisversionZustimmungen) ? m.preisversionZustimmungen : []).filter(zustimmungGueltig)
    .sort((x, y) => x.datum.localeCompare(y.datum));
  if (!wechsel.length) return heute;
  let v = wechsel[0].von_version;
  for (const z of wechsel) if (z.datum.slice(0, 7) < monat) v = z.zu_version;
  return v;
}

/**
 * Die Preisversion für Abrechnung und Preisanzeige (W14 L-4): der Monat ist Pflicht, ohne ihn ein Fehler — sonst
 * rechnete der Wechselmonat schon mit der neuen Version. `preisversionFuer(m)` ohne Monat bleibt nur für den
 * Vertragsstand (Wechselweg).
 * @param {any} m Betrieb oder null @param {string} monat JJJJ-MM
 */
export function preisversionImMonat(m, monat) {
  if (typeof monat !== "string" || !MONAT.test(monat) || Number(monat.slice(5, 7)) < 1 || Number(monat.slice(5, 7)) > 12)
    throw new Error(`Preisversion: Monat JJJJ-MM fehlt oder ist ungültig (${String(monat)})`);
  return preisversionFuer(m, monat);
}

/**
 * Wechsel eines Bestands auf die aktuelle Preisversion — nur mit ausdrücklicher Zustimmung (wer), Datum vom Server.
 * Gibt nur die beiden Serverfelder zurück; geschrieben werden sie ausschließlich über den eigenen Weg
 * (POST /api/preisversion, nur Betreiber), nie über PUT, Teilweg, Wiederherstellen oder Import.
 * @param {any} m gespeicherter Betrieb @param {string} von wer zugestimmt hat @param {string} heute Servertag
 */
export function versionWechseln(m, von, heute) {
  const wer = typeof von === "string" ? von.trim() : "";
  if (!wer || wer.length > 200) return { ok: false, grund: "Es fehlt, wer dem Wechsel der Preisversion zugestimmt hat." };
  if (!datumGueltig(heute)) return { ok: false, grund: "Ungültiges Datum." };
  const alt = preisversionFuer(m);
  if (alt === AKTUELLE_PREISVERSION) return { ok: false, grund: "Der Vertrag hat schon die aktuelle Preisversion." };
  const liste = (m && Array.isArray(m.preisversionZustimmungen) ? m.preisversionZustimmungen : []).filter(zustimmungGueltig);
  return { ok: true, felder: { preisversion: AKTUELLE_PREISVERSION,
    preisversionZustimmungen: [...liste, { von: wer, datum: heute, von_version: alt, zu_version: AKTUELLE_PREISVERSION }] } };
}

/** Die beiden Serverfelder der Preisversion. */
export const PREISVERSION_FELDER = Object.freeze(["preisversion", "preisversionZustimmungen"]);

/** PUT, Teilweg, Wiederherstellen: beide Felder aus dem gespeicherten Stand (fehlen sie dort, fehlen sie). */
export function preisfelderAusGespeichert(altM, neuM) {
  if (!neuM || typeof neuM !== "object" || Array.isArray(neuM)) return neuM;
  const aus = { ...neuM };
  for (const f of PREISVERSION_FELDER) {
    if (altM && typeof altM === "object" && Object.hasOwn(altM, f) && altM[f] !== undefined) aus[f] = altM[f]; else delete aus[f];
  }
  return aus;
}

/** Neuer Betrieb (Anlage, neuer Raum, Import): die aktuelle Version, keine Wechsel — was der Client schickt, zählt nicht. */
export function preisfelderNeu(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return m;
  /* W85 F2: auch kein Tarifverlauf aus dem Client — ein neuer Vertrag hat seinen Tarif „seit jeher“. */
  const { [TARIF_VERLAUF_FELD]: _weg, ...ohne } = m; // eslint-disable-line no-unused-vars
  return { ...ohne, preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] };
}

/* --------------------------------------------------------------------------
   NEUE BUCHUNGEN NUR UNTER DER AKTUELLEN PREISVERSION (Betreiberentscheidung 04.12.2026 11:00 Nr. 2, W59)

   Eine neue Buchung ist ein Eintrag in `paketZustimmungen` oder `paketGrundlage`, der nicht inhaltsgleich (ohne Datum,
   das setzt der Server) schon gespeichert war. Sie gilt ab dem Folgemonat (src/paketlogik.js zustimmungErfassen) und
   ist nur zulässig, wenn der Vertrag dann unter der aktuell freigegebenen Preisversion rechnet und der Preis genau deren
   Paketpreis ist. Gespeicherte Einträge, die Preisversion 24.11.2026 und historische Abrechnungsnachweise bleiben
   unverändert und lesbar (keine Rückwirkung, P-7). Rein; die Wege (Betreiber-PUT, eigener Inhalt bei der Anlage,
   Selbststart) prüfen damit und weisen mit 422 PREISVERSION_NICHT_AKTUELL ab.
   -------------------------------------------------------------------------- */
export const PREISVERSION_CODE = "PREISVERSION_NICHT_AKTUELL";
const folgemonatVon = (tag) => {
  const j = Number(tag.slice(0, 4)), m = Number(tag.slice(5, 7));
  return m === 12 ? `${j + 1}-01` : `${j}-${String(m + 1).padStart(2, "0")}`;
};

/**
 * @param {any} neuM Betrieb nach der Paketregel (paketfelderGeprueft) @param {any} altM gespeicherter Betrieb oder null
 * @param {string} [heute] Servertag JJJJ-MM-TT
 * @returns {null | { grund: string, code: string }}
 */
export function buchungPreisversionPruefen(neuM, altM, heute = paketTag()) {
  if (!neuM || typeof neuM !== "object") return null;
  const alt = altM && typeof altM === "object" ? altM : {};
  const liste = (x) => (Array.isArray(x) ? x : []);
  /* inhaltsgleich: alle Felder außer dem Datum (das setzt der Server), wie paketstand.mjs eintraegeBereinigen */
  const gleich = (a, b) => a && typeof a === "object"
    && [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => k === "datum" || a[k] === b[k]);
  const neue = [];
  for (const feld of ["paketZustimmungen", "paketGrundlage"])
    for (const e of liste(neuM[feld])) if (e && typeof e === "object" && !liste(alt[feld]).some((a) => gleich(a, e))) neue.push(e);
  /* W62 (Nacharbeit W59 Nr. 2, konservative Auslegung): ein Tarifwechsel an einem gespeicherten Vertrag ist ebenfalls eine
     neue Buchung. Ein unveränderter Tarif berührt bestehende Verträge nicht; ein neuer Betrieb hat ohnehin die aktuelle Version. */
  const tarifWechsel = !!altM && typeof altM === "object" && Object.hasOwn(altM, "tarif") && neuM.tarif !== altM.tarif;
  if (!neue.length && !tarifWechsel) return null;
  const ab = folgemonatVon(heute);
  const v = preisversionFuer(neuM, ab);
  if (v !== AKTUELLE_PREISVERSION && tarifWechsel)
    return { code: PREISVERSION_CODE, grund: `Tarifwechsel nur unter der aktuell freigegebenen Preisversion ${AKTUELLE_PREISVERSION}. `
      + `Dieser Vertrag rechnet ab ${ab} mit der Preisversion ${v}; zuerst den Vertrag umstellen (Preisversion wechseln), dann den Tarif ändern.` };
  if (v !== AKTUELLE_PREISVERSION)
    return { code: PREISVERSION_CODE, grund: `Neue Buchungen nur unter der aktuell freigegebenen Preisversion ${AKTUELLE_PREISVERSION}. `
      + `Dieser Vertrag rechnet ab ${ab} mit der Preisversion ${v}; zuerst den Vertrag umstellen (Preisversion wechseln), dann buchen.` };
  const preise = PREISVERSIONEN[AKTUELLE_PREISVERSION].pakete;
  const falsch = neue.find((e) => e.preis !== preise[e.paket]);
  if (falsch)
    return { code: PREISVERSION_CODE, grund: `Paket ${falsch.paket}: Der Preis ${falsch.preis} € gehört nicht zur aktuell freigegebenen `
      + `Preisversion ${AKTUELLE_PREISVERSION} (${preise[falsch.paket]} €). Neue Buchungen nur zu deren Preisen.` };
  return null;
}

/* --------------------------------------------------------------------------
   TARIFWECHSEL MIT ZUSTIMMUNG (W85 F2; Betreiberentscheidung: „Ausdrückliche Zustimmung erforderlich. Keine rückwirkenden
   Änderungen bestehender Abrechnungen.“)

   `tarif` ist der vereinbarte Tarif. `tarifVerlauf` (nur der Server schreibt ihn, über POST /api/tarifwechsel, dunkel
   hinter CENTRIC_TARIFWECHSEL_ZUSTIMMUNG) hält jeden Wechsel mit Wirkungsbeginn (Monatserster, frühestens der Folgemonat),
   dem Tarif davor, der Zustimmung (Bezug auf die Zustimmung des Kunden: Freitext oder Aktenzeichen), Datum vom Server,
   wer, und der Preisversion. Abrechnung und Grenzen lesen den Tarif des jeweiligen Monats (tarifImMonat); ein Bestand
   ohne Verlauf hat seinen Tarif „seit jeher“ (Lazy-Upgrade, nichts wird umgeschrieben). Ab dem letzten Wirkungsbeginn
   gilt der vereinbarte Tarif. Gespeicherte Rechnungen bleiben unveränderlich (rechnungsausgang.mjs).
   Rückweg 5a1dca7b: Der alte Stand verwirft das Feld nicht (Beleg W85), kennt es aber nicht und liest den vereinbarten
   Tarif auch für den laufenden Monat.
   -------------------------------------------------------------------------- */
export const TARIF_VERLAUF_FELD = "tarifVerlauf";
export const TARIFWECHSEL_CODE = Object.freeze({
  ANGABEN: "TARIFWECHSEL_ANGABEN", UNBEKANNT: "TARIF_UNBEKANNT", UNVERAENDERT: "TARIF_UNVERAENDERT",
  VORGEMERKT: "TARIFWECHSEL_VORGEMERKT", VERLAUF: "TARIFVERLAUF_UNLESBAR", EIGENER_WEG: "TARIFWECHSEL_EIGENER_WEG",
});
/** Wie weit ein Wirkungsbeginn höchstens in der Zukunft liegen darf (Monate nach dem Folgemonat). */
export const TARIFWECHSEL_VORLAUF_MONATE = 12;
const ZUSTIMMUNG_LAENGE = 120;
/** ohne Steuerzeichen und spitze Klammern */
const sauber = (x) => [...x].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== "<" && c !== ">");
const monatGueltig = (x) => typeof x === "string" && MONAT.test(x) && Number(x.slice(5, 7)) >= 1 && Number(x.slice(5, 7)) <= 12;
const monatPlus = (monat, n) => {
  const z = Number(monat.slice(0, 4)) * 12 + Number(monat.slice(5, 7)) - 1 + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
const textGueltig = (x, max) => typeof x === "string" && x.trim() !== "" && x.length <= max && sauber(x);
const verlaufEintragGueltig = (e) => !!e && typeof e === "object" && !Array.isArray(e) && monatGueltig(e.ab)
  && typeof e.von_tarif === "string" && typeof e.zu_tarif === "string" && datumGueltig(e.datum)
  && typeof e.von === "string" && typeof e.zustimmung === "string";
/** Gültige Einträge, nach Wirkungsbeginn (stabil). */
const verlaufVon = (m) => (Array.isArray(m && m[TARIF_VERLAUF_FELD]) ? m[TARIF_VERLAUF_FELD] : []).filter(verlaufEintragGueltig)
  .map((e, i) => [e, i]).sort((a, b) => a[0].ab.localeCompare(b[0].ab) || a[1] - b[1]).map(([e]) => e);

/** Der Tarif eines Vertrags im Monat JJJJ-MM (Monat Pflicht, wie preisversionImMonat). */
export function tarifImMonat(m, monat) {
  if (!monatGueltig(monat)) throw new Error(`Tarif: Monat JJJJ-MM fehlt oder ist ungültig (${String(monat)})`);
  const vereinbart = m && typeof m === "object" ? m.tarif : undefined;
  const v = verlaufVon(m);
  if (!v.length) return vereinbart;
  if (monat < v[0].ab) return v[0].von_tarif;
  let i = 0;
  while (i + 1 < v.length && v[i + 1].ab <= monat) i++;
  return i === v.length - 1 ? vereinbart : v[i].zu_tarif;
}

/** @param {number} status @param {string} code @param {string} grund @returns {{ ok: false, status: number, code: string, grund: string }} */
const absage = (status, code, grund) => ({ ok: false, status, code, grund });
const ANGABE_FELDER = new Set(["zu", "zustimmung", "ab"]);

/**
 * Prüft die Angaben eines Tarifwechsels (ohne Vertrag): Ziel, Zustimmung, Wirkungsbeginn. 422 vor jedem Code (der zweite
 * Faktor wird erst danach geprüft und verbraucht).
 * @param {any} r { zu, zustimmung, ab? } @param {string} heute Servertag
 */
export function tarifwechselAngabenFehler(r, heute) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Die Angaben zum Tarifwechsel fehlen.");
  for (const k of Object.keys(r)) if (!ANGABE_FELDER.has(k)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, `Unbekannte Angabe ${k.slice(0, 40)}.`);
  if (typeof r.zu !== "string" || !r.zu) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Der neue Tarif fehlt.");
  if (!textGueltig(r.zustimmung, ZUSTIMMUNG_LAENGE))
    return absage(422, TARIFWECHSEL_CODE.ANGABEN, `Ein Tarifwechsel braucht den Bezug auf die Zustimmung des Kunden (Freitext oder Aktenzeichen, `
      + `höchstens ${ZUSTIMMUNG_LAENGE} Zeichen, ohne Steuerzeichen und spitze Klammern).`);
  if (!tarifVon(PREISVERSIONEN[AKTUELLE_PREISVERSION], r.zu))
    return absage(422, TARIFWECHSEL_CODE.UNBEKANNT, `Unbekannter Tarif. Möglich sind: ${PREISVERSIONEN[AKTUELLE_PREISVERSION].tarife.map((t) => t.id).join(", ")}.`);
  if (!datumGueltig(heute)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Ungültiges Datum.");
  const frueh = folgemonatVon(heute);
  if (r.ab !== undefined && (!monatGueltig(r.ab) || r.ab < frueh || r.ab > monatPlus(frueh, TARIFWECHSEL_VORLAUF_MONATE)))
    return absage(422, TARIFWECHSEL_CODE.ANGABEN, `Ein Tarifwechsel wirkt frühestens ab ${frueh} (Monatserster, nie rückwirkend) `
      + `und höchstens ${TARIFWECHSEL_VORLAUF_MONATE} Monate danach.`);
  return null;
}

/**
 * Tarifwechsel eines gespeicherten Vertrags. Rein; Datum und wer kommen vom Server.
 * @param {any} m gespeicherter Betrieb @param {any} r Angaben { zu, zustimmung, ab? }
 * @param {{ heute: string, von: string }} k
 * @returns {{ ok: false, status: number, code: string, grund: string } | { ok: true, felder: { tarif: string, tarifVerlauf: any[] }, eintrag: any }}
 */
export function tarifWechseln(m, r, { heute, von }) {
  const f = tarifwechselAngabenFehler(r, heute);
  if (f) return f;
  if (!textGueltig(von, 200)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Es fehlt, wer den Tarifwechsel erfasst.");
  if (!m || typeof m !== "object") return absage(404, TARIFWECHSEL_CODE.ANGABEN, "Kein Betrieb vorhanden.");
  const roh = m[TARIF_VERLAUF_FELD];
  /* fail-closed: einen unlesbaren Verlauf schreibt der Server nicht fort (er wäre sonst still verloren) */
  if (roh !== undefined && !(Array.isArray(roh) && roh.every(verlaufEintragGueltig)))
    return absage(409, TARIFWECHSEL_CODE.VERLAUF, "Der gespeicherte Tarifverlauf ist unlesbar. Es wurde nichts geändert.");
  const laufend = heute.slice(0, 7);
  const v = verlaufVon(m);
  if (v.some((e) => e.ab > laufend))
    return absage(409, TARIFWECHSEL_CODE.VORGEMERKT, "Für diesen Vertrag ist schon ein Tarifwechsel vorgemerkt. Er muss erst wirksam sein.");
  if (r.zu === m.tarif) return absage(422, TARIFWECHSEL_CODE.UNVERAENDERT, "Der Vertrag hat diesen Tarif schon.");
  const ab = r.ab === undefined ? folgemonatVon(heute) : r.ab;
  const pv = preisversionFuer(m, ab);
  if (pv !== AKTUELLE_PREISVERSION)
    return absage(422, PREISVERSION_CODE, `Tarifwechsel nur unter der aktuell freigegebenen Preisversion ${AKTUELLE_PREISVERSION}. `
      + `Dieser Vertrag rechnet ab ${ab} mit der Preisversion ${pv}; zuerst den Vertrag umstellen (Preisversion wechseln), dann den Tarif ändern.`);
  const eintrag = { ab, von_tarif: tarifImMonat(m, monatPlus(ab, -1)), zu_tarif: r.zu, datum: heute, von: von.trim(),
    zustimmung: r.zustimmung.trim(), preisversion: AKTUELLE_PREISVERSION, zweiterFaktor: true };
  return { ok: true, eintrag, felder: { tarif: r.zu, [TARIF_VERLAUF_FELD]: [...(Array.isArray(roh) ? roh : []), eintrag] } };
}

/**
 * Betreiber-PUT mit Schalter: der Tarif eines gespeicherten Vertrags ändert sich nur über den eigenen Weg; ein neuer
 * Betrieb nur mit einem Tarif der aktuellen Preisversion. Rein.
 * @param {any} neuM @param {any} altM gespeicherter Betrieb oder null
 * @returns {null | { grund: string, code: string }}
 */
export function tarifPutPruefen(neuM, altM) {
  if (!neuM || typeof neuM !== "object") return null;
  if (altM && typeof altM === "object") {
    if (neuM.tarif === altM.tarif) return null;
    return { code: TARIFWECHSEL_CODE.EIGENER_WEG, grund: "Ein Tarifwechsel geht nur über den eigenen Weg mit dokumentierter Zustimmung "
      + "und zweitem Faktor (Tarifwechsel); er wirkt frühestens ab dem Folgemonat." };
  }
  if (neuM.tarif !== undefined && !tarifVon(PREISVERSIONEN[AKTUELLE_PREISVERSION], neuM.tarif))
    return { code: TARIFWECHSEL_CODE.UNBEKANNT, grund: "Unbekannter Tarif." };
  return null;
}

export const tarifVon = (v, id) => v.tarife.find((t) => t.id === id) || null;

/** Zuschlag eines zusätzlichen Standorts nach seiner Größe. */
export function standortZuschlagFuer(v, personen) {
  const n = Math.max(0, Math.round(Number(personen) || 0));
  const b = v.standortStaffel.find((x) => x.bis === null || n <= x.bis);
  return b ? b.zuschlag : 0;
}

/** Pilotrabatt nur für die ersten zehn Pilotkunden (P-6); `nummer` ist die laufende Nummer ab 1. */
export const pilotrabattZulaessig = (nummer, v = preisversion(AKTUELLE_PREISVERSION)) =>
  !!v.rabatte.pilot && Number.isInteger(nummer) && nummer >= 1 && nummer <= v.rabatte.pilot.hoechstKunden;

/** Regeln des Testbetriebs (P-6): 30 Tage, ohne Zahlungsdaten, ohne automatische Verlängerung, ohne Kosten. */
export const testbetriebRegeln = (v = preisversion(AKTUELLE_PREISVERSION)) => ({ ...v.testbetrieb });

const runde = (x) => Math.round(x * 100) / 100;
const monatePlus = (tag, n) => {
  const [j, mo] = tag.split("-").map(Number);
  const z = j * 12 + (mo - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}-${tag.slice(8, 10)}`;
};

/** Ist dieser Postenart in der Version rabattfähig? Nur `rabatte.gilt` (Betreiberbeschluss 11.12.2026 Nr. 59: Grundtarif,
 *  zusätzliche Planer, zusätzliche Standorte, Branchenpakete). Intelligence-Abos, Zusatzcredits, persönliche Einrichtung
 *  und Datenmigration sind es nie. */
export const rabattfaehig = (v, art) => (Array.isArray(v.rabatte && v.rabatte.gilt) ? v.rabatte.gilt : LEGACY_RABATTFAEHIG).includes(art);
/** Versionen ohne Angabe `gilt` (2026-11-24): der vereinbarte Nachlass wirkte auf den ganzen Tarifwert aus Grund, Planern, Standorten und Paketen. */
const LEGACY_RABATTFAEHIG = Object.freeze(["grund", "planer", "standort", "paket"]);

const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const inklusivWert = (obj) => {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  if (!Object.hasOwn(obj, "inklusivPaket")) return null;
  const v = obj.inklusivPaket;
  return typeof v === "string" && v !== "" && !PROTOTYP_SCHLUESSEL.has(v) ? v : null;
};

/**
 * Das gewählte Inklusivpaket eines Betriebs (`preisgestaltung.inklusivPaket` vor Top-Level `inklusivPaket`).
 * Schützt per `Object.hasOwn` und Schlüsselprüfung gegen Prototyp-Schlüssel (`__proto__`, `constructor`, `prototype`)
 * sowie Fehlwerte (leerer Text, Zahl, Array).
 * @param {any} m Betrieb
 * @returns {string|null}
 */
export function inklusivPaketVon(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const pg = Object.hasOwn(m, "preisgestaltung") ? m.preisgestaltung : null;
  return inklusivWert(pg) ?? inklusivWert(m);
}

/**
 * Die gewählten Inklusivpakete eines Betriebs — verbindliche, rückwärtskompatible Vorrangfolge:
 *   1. `preisgestaltung.inklusivPakete` (Array; leeres `[]` = ausdrücklich automatisch, verdeckt historische Einzelwahl)
 *   2. `preisgestaltung.inklusivPaket` (historische Einzelwahl)
 *   3. Top-Level `m.inklusivPakete` (Array; gleiche Regel wie 1.)
 *   4. Top-Level `m.inklusivPaket` (historische Einzelwahl)
 *   5. `null` (automatisch: die teuersten berechenbaren, eigenständigen Pakete)
 * Prototyp-Schlüssel (`__proto__`, `constructor`, `prototype`), Fehlwerte und Duplikate werden verworfen.
 * Enthält ein Array ausschließlich ungültige Werte, gilt es als ignoriert und die nächste Ebene wird geprüft.
 * @param {any} m Betrieb
 * @returns {string[]|null}
 */
export function inklusivPaketeVon(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const leseListe = (obj) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    if (!Object.hasOwn(obj, "inklusivPakete") || !Array.isArray(obj.inklusivPakete)) return null;
    if (obj.inklusivPakete.length === 0) return [];
    const arr = [];
    for (const id of obj.inklusivPakete) {
      if (typeof id === "string" && id !== "" && !PROTOTYP_SCHLUESSEL.has(id) && !arr.includes(id)) arr.push(id);
    }
    return arr.length ? arr : null;
  };
  const pg = Object.hasOwn(m, "preisgestaltung") ? m.preisgestaltung : null;
  const ausPgListe = leseListe(pg);
  if (ausPgListe !== null) return ausPgListe;
  const ausPgEinzeln = inklusivWert(pg);
  if (ausPgEinzeln) return [ausPgEinzeln];
  const ausTopListe = leseListe(m);
  if (ausTopListe !== null) return ausTopListe;
  const ausTopEinzeln = inklusivWert(m);
  if (ausTopEinzeln) return [ausTopEinzeln];
  return null;
}

/**
 * Die Posten der Branchenpakete eines Betriebs (EINE Rechnung für Rechner, Betreiberkonsole und Abrechnung).
 * In einem anderen gebuchten Paket enthalten → 0; ohne Abrechnungsgrund → nicht berechnet, belegt keinen Inklusivplatz;
 * sonst nach Preis absteigend, die ersten `inklusive` (Vorgabe: die teuersten, auf Wunsch andere gebuchte) frei.
 * Ist `inklusivPakete` als Array übergeben (auch `[]` für „ausdrücklich automatisch“), hat es Vorrang vor dem
 * historischen Einzelfeld `inklusivPaket` — eine veraltete Einzelwahl verdrängt keine Mehrfachauswahl.
 * @param {any} v Preisversion @param {string[]} gebucht eindeutige Paketkennungen der Version
 * @param {{ inklusive?: number, inklPakete?: number, berechenbar?: (id: string) => boolean, inklusivPaket?: string|null, inklusivPakete?: string[]|null }} [o]
 */
export function paketPosten(v, gebucht, { inklusive = 0, inklPakete, berechenbar = () => true, inklusivPaket = null, inklusivPakete = null } = {}) {
  /** @type {any[]} */
  const posten = [];
  const eindeutig = [...new Set(gebucht || [])].filter((id) => typeof id === "string" && Object.hasOwn(v.pakete, id));
  const anzahlInklusive = Math.max(0, Number(inklPakete ?? inklusive) || 0);
  /* W14 L-1: enthalten nur in einem Paket, das selbst berechnet wird. */
  const enthaltenIn = (id) => (berechenbar(id) ? eindeutig.find((g) => g !== id && berechenbar(g) && (v.paketEnthaelt[g] || []).includes(id)) || null : null);
  const zaehlend = eindeutig.filter((id) => !enthaltenIn(id) && berechenbar(id)).sort((a, b) => v.pakete[b] - v.pakete[a] || a.localeCompare(b));
  /** @type {string[]} */
  const wunschListe = [];
  if (Array.isArray(inklusivPakete)) {
    for (const id of inklusivPakete) {
      if (typeof id === "string" && zaehlend.includes(id) && !wunschListe.includes(id)) wunschListe.push(id);
    }
  } else if (typeof inklusivPaket === "string" && zaehlend.includes(inklusivPaket)) {
    wunschListe.push(inklusivPaket);
  }
  const reihe = wunschListe.length ? [...wunschListe, ...zaehlend.filter((x) => !wunschListe.includes(x))] : zaehlend;
  const frei = new Set(reihe.slice(0, anzahlInklusive));
  for (const id of zaehlend) posten.push({ art: "paket", id, preis: v.pakete[id], status: frei.has(id) ? "inklusive" : "berechnet", betrag: frei.has(id) ? 0 : v.pakete[id] });
  for (const id of eindeutig.filter((x) => enthaltenIn(x))) posten.push({ art: "paket", id, preis: v.pakete[id], status: `in ${enthaltenIn(id) === "klinik" ? "Klinik" : enthaltenIn(id)} enthalten`, betrag: 0 });
  for (const id of eindeutig.filter((x) => !enthaltenIn(x) && !berechenbar(x))) posten.push({ art: "paket", id, preis: v.pakete[id], status: "nicht berechnet", betrag: 0 });
  return posten;
}

/**
 * Generische Inklusivplatz-Auswahl für `inklPakete` (0 / 1 / 2): delegiert vollständig an `paketPosten`
 * (keine zweite Arithmetik). Wählt ohne Kundenwahl die `N` teuersten berechenbaren Pakete ohne Doppelberechnung
 * (`klinik` enthält `pflege`); Pakete ohne Abrechnungsgrund verdrängen keinen Inklusivplatz.
 * @param {any} v Preisversion @param {string[]} gebucht eindeutige Paketkennungen der Version
 * @param {{ inklPakete?: number, berechenbar?: (id: string) => boolean, inklusivPaket?: string|null, inklusivPakete?: string[]|null }} [o]
 */
export function inklusivPaketeAuswaehlen(v, gebucht, { inklPakete = 0, berechenbar = () => true, inklusivPaket = null, inklusivPakete = null } = {}) {
  const eindeutig = [...new Set(gebucht || [])];
  const maxFrei = Math.max(0, Number(inklPakete) || 0);
  const posten = paketPosten(v, eindeutig, { inklusive: maxFrei, berechenbar, inklusivPaket, inklusivPakete });
  const inklusive = posten.filter((p) => p.status === "inklusive").map((p) => p.id);
  const quelleWunsch = Array.isArray(inklusivPakete)
    ? [...new Set(inklusivPakete.filter((id) => typeof id === "string" && id !== ""))]
    : (typeof inklusivPaket === "string" && inklusivPaket !== "" ? [inklusivPaket] : []);
  const gewuenscht = inklusive.filter((id) => quelleWunsch.includes(id));
  const automatisch = inklusive.filter((id) => !gewuenscht.includes(id));
  return {
    inklusive,
    gewuenscht,
    automatisch,
    berechnet: posten.filter((p) => p.status === "berechnet").map((p) => p.id),
    enthalten: posten.filter((p) => p.status.startsWith("in ")).map((p) => p.id),
    nichtBerechnet: posten.filter((p) => p.status === "nicht berechnet").map((p) => p.id),
    summe: runde(posten.reduce((a, p) => a + p.betrag, 0)),
    posten,
  };
}

/**
 * Die Pakete eines Betriebs im Monat für den Doppelberechnungsschutz (P-4 / L1).
 * Nutzt `paketPosten` als einzige Quelle für berechenbare Pakete (inkl. gültigem `inklusivPakete`/`inklusivPaket`) und ergänzt
 * gebuchte, nicht berechenbare enthaltende Pakete `g` genau dann, wenn die Vergabe eines freien Inklusivplatzes
 * an `g` kein berechenbares eigenständiges Paket verdrängt.
 * @param {any} v Preisversion @param {string[]} gebucht eindeutige Paketkennungen der Version
 * @param {{ inklusive?: number, berechenbar?: (id: string) => boolean, inklusivPaket?: string|null, inklusivPakete?: string[]|null }} [o]
 * @returns {string[]}
 */
export function enthaltendePaketeImMonat(v, gebucht, { inklusive = 0, berechenbar = () => true, inklusivPaket = null, inklusivPakete = null } = {}) {
  const eindeutig = [...new Set(gebucht || [])];
  const maxFrei = Math.max(0, inklusive);
  const posten = paketPosten(v, eindeutig, { inklusive: maxFrei, berechenbar, inklusivPaket, inklusivPakete });
  const zaehlend = posten.filter((p) => p.status === "inklusive" || p.status === "berechnet").map((p) => p.id);
  const ergebnis = [...zaehlend];
  if (maxFrei <= 0) return ergebnis;
  const enthaelt = v && v.paketEnthaelt && typeof v.paketEnthaelt === "object" ? v.paketEnthaelt : {};
  const abgedeckt = new Set();
  let belegtOhneGrund = 0;
  const kandidaten = eindeutig
    .filter((g) => !berechenbar(g) && Array.isArray(enthaelt[g]) && enthaelt[g].some((u) => u !== g && eindeutig.includes(u)))
    .sort((a, b) => v.pakete[b] - v.pakete[a] || a.localeCompare(b));
  for (const g of kandidaten) {
    const unter = new Set(enthaelt[g].filter((u) => u !== g && eindeutig.includes(u)));
    const eigenstaendig = zaehlend.filter((id) => !abgedeckt.has(id) && !unter.has(id));
    if (eigenstaendig.length + belegtOhneGrund < maxFrei) {
      ergebnis.push(g);
      belegtOhneGrund++;
      for (const u of unter) abgedeckt.add(u);
    }
  }
  return ergebnis;
}

/**
 * Die zulässigen Rabatte eines Monats (Betreiberbeschluss 11.12.2026 Nr. 58): Jahresvorauszahlung, Pilotrabatt und ein
 * individuell vereinbarter Nachlass. Sie werden NIE kombiniert; der Aufrufer nimmt den höchsten.
 */
function rabattKandidaten(v, e) {
  const rb = v.rabatte;
  const k = [];
  if (e.zahlweise === "jahr" && rb.jahresvorauszahlungProzent) k.push({ art: "jahresvorauszahlung", prozent: rb.jahresvorauszahlungProzent });
  const pr = e.pilotrabatt;
  if (rb.pilot && pr && TAG.test(String(pr.seit)) && pilotrabattZulaessig(pr.nummer, v)) {
    /* W14 M-1: ohne gültigen Stichtag kein Pilotrabatt — sonst gälte er lebenslang. */
    const stichtag = datumGueltig(e.stichtag) ? e.stichtag : null;
    if (stichtag && rb.pilot.monatsgenau) {
      /* ab Version 2026-12-11: ganze Vertragsmonate; der Beginnmonat zählt als erster der zwölf */
      const m0 = String(pr.seit).slice(0, 7);
      const bis = monatePlus(`${m0}-01`, rb.pilot.monate).slice(0, 7);
      if (datumGueltig(pr.seit) && stichtag.slice(0, 7) >= m0 && stichtag.slice(0, 7) < bis)
        k.push({ art: "pilot", prozent: rb.pilot.prozent, bis: `${bis}-01` });
    } else if (stichtag && stichtag >= pr.seit && stichtag < monatePlus(pr.seit, rb.pilot.monate))
      k.push({ art: "pilot", prozent: rb.pilot.prozent, bis: monatePlus(pr.seit, rb.pilot.monate) });
  }
  const ind = Number(e.individuellerRabattProzent);
  if (Number.isFinite(ind) && ind > 0) k.push({ art: "individuell", prozent: Math.min(100, runde(ind)) });
  return k;
}

/**
 * Der Monatspreis (netto) aus einer Preisversion — die EINZIGE Preisrechnung: Rechner, Betreiberkonsole, Abrechnung
 * (src/lib/fachlogik.js preis) und Website-Ableitung rufen diese Funktion; es gibt keine zweite Arithmetik.
 *
 * @param {string} versionId Preisversion (des Vertrags; für ein Angebot die aktuelle)
 * @param {{ tarif: string, planer: number, betriebsleiter?: number, standortPersonen: number[], aktiveMitarbeiter?: number|null, pakete?: string[], inklusivPaket?: string, inklusivPakete?: string[],
 *   intelligence?: string|null, creditPakete?: number, zahlweise?: "monat"|"jahr", pilotrabatt?: { seit: string, nummer: number }|null,
 *   individuellerRabattProzent?: number, stichtag?: string, berechenbar?: (paketId: string) => boolean, testbetrieb?: boolean }} e
 *   berechenbar: ob für ein gebuchtes Paket ein Abrechnungsgrund vorliegt (Zustand 5, ausdrückliche Zustimmung, kein
 *   Pilot). Vorgabe für ein Angebot ohne Betrieb: ja. testbetrieb: alles 0 (P-6).
 *   creditPakete: Zahl der in diesem Monat ausdrücklich gebuchten Zusatzpakete (500 Credits); nur mit Intelligence-Tarif,
 *   nie rabattfähig. individuellerRabattProzent: vom Betreiber vereinbarter Nachlass; er konkurriert mit den
 *   Standardrabatten (der höchste gilt), wirkt nur auf rabattfähige Posten.
 */
export function preisRechnen(versionId, e) {
  const v = preisversion(versionId);
  const t = tarifVon(v, e && e.tarif);
  if (!t) throw new Error(`Unbekannter Tarif: ${e && e.tarif}`);
  const gebucht = [...new Set(e.pakete || [])];
  for (const id of gebucht) if (!Object.hasOwn(v.pakete, id)) throw new Error(`Unbekanntes Paket: ${id}`);
  const intel = e.intelligence ? v.intelligence.find((x) => x.id === e.intelligence) : null;
  if (e.intelligence && !intel) throw new Error(`Unbekannter Intelligence-Tarif: ${e.intelligence}`);
  const creditPakete = Math.max(0, Math.round(Number(e.creditPakete) || 0));
  if (creditPakete && !intel) throw new Error("Zusatzcredits gibt es nur mit einem Intelligence-Tarif.");
  if (creditPakete && !v.creditZusatzpaket) throw new Error(`Die Preisversion ${v.id} kennt kein Zusatzpaket für Credits.`);
  const berechenbar = typeof e.berechenbar === "function" ? e.berechenbar : () => true;

  /** @type {any[]} */
  const posten = [{ art: "grund", id: t.id, text: `Grundtarif ${t.name}`, betrag: t.grund }];
  const planer = Math.max(0, Math.round(Number(e.planer) || 0));
  const betriebsleiter = Math.max(0, Math.round(Number(e.betriebsleiter) || 0));
  const kostenloseBL = t.kostenloseBetriebsleiter || 0;
  const gezaehltePlaner = planer + Math.max(0, betriebsleiter - kostenloseBL);
  const zusatz = Math.max(0, gezaehltePlaner - t.planerInklusive);
  if (zusatz) posten.push({ art: "planer", text: "Zusätzliche Planer", menge: zusatz, einzel: v.zusatzPlaner, betrag: zusatz * v.zusatzPlaner });

  const sortiert = [...(e.standortPersonen || [])].map((n) => Math.max(0, Math.round(Number(n) || 0))).sort((a, b) => b - a);
  const hatStandortStaffel = Array.isArray(v.standortStaffel) && v.standortStaffel.length > 0;
  const zusatzStandorte = hatStandortStaffel ? sortiert.slice(t.standorteInklusive) : [];
  for (const n of zusatzStandorte) posten.push({ art: "standort", text: `Zusätzlicher Standort (${n} Personen)`, personen: n, betrag: standortZuschlagFuer(v, n) });

  posten.push(...paketPosten(v, gebucht, {
    inklusive: t.paketeInklusive,
    berechenbar,
    inklusivPaket: e.inklusivPaket,
    inklusivPakete: e.inklusivPakete,
  }));

  if (intel) posten.push({ art: "intelligence", id: intel.id, text: intel.name, credits: intel.credits, betrag: intel.preis });
  if (creditPakete) posten.push({ art: "creditZusatzpaket", text: "Zusatzcredits", menge: creditPakete, einzel: v.creditZusatzpaket.preis,
    credits: creditPakete * v.creditZusatzpaket.credits, betrag: creditPakete * v.creditZusatzpaket.preis });

  const zwischensumme = runde(posten.reduce((a, p) => a + p.betrag, 0));

  /* Rabatte (P-6, Beschluss 11.12.2026 Nr. 58/59): nicht kumulierbar — es gilt der höchste; er wirkt nur auf rabattfähige Posten. */
  const kandidaten = rabattKandidaten(v, e).sort((a, b) => b.prozent - a.prozent);
  const basis = runde(posten.filter((p) => rabattfaehig(v, p.art)).reduce((a, p) => a + p.betrag, 0));
  const rabatt = kandidaten.length ? { ...kandidaten[0], basis, betrag: runde(basis * kandidaten[0].prozent / 100) } : null;

  const zuschlagspflichtig = posten.filter((p) => p.art === "standort" && p.betrag > 0).length;
  const gesamtMA = e.aktiveMitarbeiter !== undefined && e.aktiveMitarbeiter !== null
    ? Math.max(0, Math.round(Number(e.aktiveMitarbeiter) || 0))
    : sortiert.reduce((a, n) => a + n, 0);
  const ueberStandorte = v.individuellAb.standorte !== undefined
    ? sortiert.length >= v.individuellAb.standorte
    : zuschlagspflichtig >= v.individuellAb.zuschlagspflichtigeStandorte;
  const ueberMA = v.individuellAb.aktiveMitarbeiter !== undefined && gesamtMA >= v.individuellAb.aktiveMitarbeiter;
  const individuellesAngebot = gezaehltePlaner >= v.individuellAb.planer || ueberStandorte || ueberMA;
  const gesamt = e.testbetrieb ? 0 : runde(zwischensumme - (rabatt ? rabatt.betrag : 0));
  /* Nicht rabattfähige Posten (Intelligence, Zusatzcredits): bleiben auch neben einem Sonderpreis bestehen (Beschluss Nr. 56/60). */
  const festbetrag = runde(posten.filter((p) => !rabattfaehig(v, p.art)).reduce((a, p) => a + p.betrag, 0));
  return { version: v.id, tarif: t.id, posten, zwischensumme, rabatt, festbetrag, gesamt, individuellesAngebot, testbetrieb: !!e.testbetrieb };
}

/**
 * Die Rabatteingaben eines Betriebs für einen Rechnungsmonat (JJJJ-MM) aus seiner Preisgestaltung (nur der Betreiber
 * schreibt sie): `preisgestaltung.jahresvorauszahlung = { ab: "JJJJ-MM-TT" }` — Jahresrabatt in den zwölf Monaten ab dem
 * Beginnmonat, danach gilt der reguläre Monatspreis (Beschluss Nr. 66, keine automatische erneute Jahresbindung);
 * `preisgestaltung.pilotrabatt = { nummer, seit }` — Nummer des Pilotunternehmens (1–10) und Beginn der Vertragsmonate nach
 * den kostenlosen Pilottagen. Unlesbares oder fehlendes ergibt keinen Rabatt (fail-closed). Der Rabatt selbst, sein
 * Zeitfenster und die Nicht-Kombination entscheidet preisRechnen.
 * @param {string} versionId @param {any} m Betrieb @param {string} monat JJJJ-MM
 * @returns {{ zahlweise?: "jahr", pilotrabatt?: { seit: string, nummer: number }, stichtag: string }}
 */
export function rabattEingaben(versionId, m, monat) {
  const v = preisversion(versionId);
  const pg = m && typeof m === "object" && m.preisgestaltung && typeof m.preisgestaltung === "object" ? m.preisgestaltung : {};
  const aus = { stichtag: `${monat}-01` };
  const j = pg.jahresvorauszahlung;
  if (j && typeof j === "object" && datumGueltig(j.ab) && MONAT.test(monat)) {
    const ab = j.ab.slice(0, 7);
    if (monat >= ab && monat < monatPlus(ab, v.rabatte.jahresMonate || 12)) aus.zahlweise = "jahr";
  }
  const p = pg.pilotrabatt;
  if (p && typeof p === "object" && typeof p.seit === "string" && Number.isInteger(p.nummer)) aus.pilotrabatt = { seit: p.seit, nummer: p.nummer };
  return aus;
}

/** Erster Vertragstag nach den kostenlosen Pilottagen (Beschluss Nr. 58: 60 Tage), `pilotBeginn` JJJJ-MM-TT; sonst null. */
export function pilotVertragsbeginn(versionId, pilotBeginn) {
  const tage = preisversion(versionId).rabatte.pilot && preisversion(versionId).rabatte.pilot.kostenloseTage;
  if (!tage || !datumGueltig(pilotBeginn)) return null;
  const d = new Date(`${pilotBeginn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/* --------------------------------------------------------------------------
   TARIFZUORDNUNG DER FUNKTIONEN (Beschluss 11.12.2026 Nr. 55): Mindesttarif je Funktion, versioniert. `tarifHatFunktion`
   ist die serverseitig nutzbare Prüfung; ob ein Schreibweg sie anwendet, entscheidet der jeweilige Weg (heute sperrt
   keiner nach Tarif — docs/acc45/TARIFZUORDNUNG-VORSCHLAG.md). Unbekannt (Tarif, Version, Funktion) → false (fail-closed).
   -------------------------------------------------------------------------- */
/** @param {string} versionId @param {string} tarifId @param {string} nr Funktionsnummer aus docs/kennzahlen/funktionen.json */
export function tarifHatFunktion(versionId, tarifId, nr) {
  const v = preisversion(versionId);
  const zuordnung = v.funktionen || FUNKTIONEN_BIS_1203;
  if (!Object.hasOwn(zuordnung, nr)) return false;
  const ist = TARIF_RANG.indexOf(tarifId);
  const soll = TARIF_RANG.indexOf(zuordnung[nr]);
  return ist >= 0 && soll >= 0 && ist >= soll;
}

/** Die Funktionen mit Mindesttarif einer Version (Kopie). */
export const funktionenDerVersion = (versionId) => ({ ...(preisversion(versionId).funktionen || FUNKTIONEN_BIS_1203) });

/* --------------------------------------------------------------------------
   STUFEN DER DARSTELLUNG (P-7): geplant, technisch verfügbar, freigegeben, buchbar — aus dem Paketzustand 1–5
   (server/lib/paketstand.mjs). Zustand 2 (technisch implementiert, nicht im Testbetrieb freischaltbar) ist für Kunden
   noch „geplant".
   -------------------------------------------------------------------------- */
export const PREISSTUFEN = Object.freeze(["geplant", "technisch verfügbar", "freigegeben", "buchbar"]);
export function preisstufe(zustand) {
  if (zustand >= 5) return "buchbar";
  if (zustand === 4) return "freigegeben";
  if (zustand === 3) return "technisch verfügbar";
  return "geplant";
}

/** Ab dieser Stufe zeigt die Website einen Betrag als Preis; darunter nur mit Stufenhinweis (Koordinator 03.12.2026). */
const ALS_PREIS = ["freigegeben", "buchbar"];
const STUFENHINWEIS = {
  "geplant": "Geplanter Preis — noch nicht freigegeben und nicht buchbar.",
  "technisch verfügbar": "Technisch verfügbar, Preis noch nicht freigegeben — nicht buchbar.",
  "freigegeben": "Preis freigegeben — noch nicht buchbar.",
};
const mitStufe = (stufe, inhalt) => ({ stufe, alsPreis: ALS_PREIS.includes(stufe),
  ...(STUFENHINWEIS[stufe] ? { hinweis: STUFENHINWEIS[stufe] } : {}), ...inhalt });
const stufeOder = (x) => (PREISSTUFEN.includes(x) ? x : "geplant");

/**
 * Heutiger Freigabestand der öffentlichen Preisanzeigen (Website und App-Rechner) — die eine zentrale Konstante
 * (Koordinator 03.12.2026): Die Preise der Version 2026-12-11 (Rabatte und Tarifzuordnung vom 11.12.2026 auf der Grundlage der Version 2026-12-03) sind umgesetzt, aber noch nicht rechtlich freigegeben
 * (Vertrag und AGB in der Rechtsprüfung) — „technisch verfügbar“, also mit Stufenhinweis und alsPreis false; das gilt für
 * Grundtarife, Zusatzplaner, Standortstaffel, Rabatte, Einrichtung und Testbetrieb. Intelligence und das Credit-
 * Zusatzpaket sind „geplant“ (W14 Info). Branchenpakete: Stufe aus paketZustand (server/lib/paketstand.mjs).
 * „freigegeben“ setzt erst der Betreiber nach der Rechtsprüfung — diese eine Zeile. Bestandskunden rechnen davon
 * unabhängig mit ihrer Vertragsversion.
 */
export const FREIGABE_STAND = Object.freeze({ grundtarife: "technisch verfügbar", intelligence: "geplant", creditZusatzpaket: "geplant" });

/**
 * Ableitung für die Website (W4): nur Daten, JSON-fest, aus der aktuellen Version; jeder Block trägt seine Stufe (W14 L-3),
 * `alsPreis` (erst ab „freigegeben") und darunter einen Stufenhinweis.
 * Grundtarife und alles Übrige bleiben „geplant", bis der Betreiber die Vertrags- und AGB-Texte freigibt
 * (`freigabe.grundtarife`); Intelligence und das Credit-Zusatzpaket haben eigene Stufen (`freigabe.intelligence`,
 * `freigabe.creditZusatzpaket`, Vorgabe „geplant"). Pakete: Stufe aus dem Paketzustand.
 * Interne Größen gehen nicht hinaus: API-Budget, Rabattauslegung (gilt), Zahl der Pilotplätze.
 * Leistungen je Tarif (Koordinator 03.12.): `{ text, inVorbereitung }` — beworben wird nur, was nach
 * docs/kennzahlen/funktionen.json nachgewiesen ist (server/lib/leistungen.mjs); die Paketzeile folgt dem Paketzustand.
 * @param {{ grundtarife?: string, intelligence?: string, creditZusatzpaket?: string }} [freigabe] Vorgabe: FREIGABE_STAND
 * @param {(paketId: string) => number} [zustand] Vorgabe: paketZustand (heutiger Paketstand)
 */
export function websitePreise(freigabe = FREIGABE_STAND, zustand = (id) => paketZustand(id)) {
  const v = preisversion(AKTUELLE_PREISVERSION);
  const stufe = stufeOder(freigabe.grundtarife);
  const block = (inhalt) => mitStufe(stufe, inhalt);
  return JSON.parse(JSON.stringify({
    version: v.id, gueltigAb: v.gueltigAb,
    tarife: block({ liste: v.tarife }),
    leistungen: Object.fromEntries(v.tarife.map((t) => [t.id,
      tarifLeistungen(t.id, t.paketeInklusive, Object.keys(v.pakete).some((id) => zustand(id) >= 5), undefined, v.funktionen).map((z) => leistungFuerWebsite(z))])),
    pakete: { liste: Object.entries(v.pakete).map(([id, preis]) => mitStufe(preisstufe(zustand(id)), { id, preis, enthaelt: v.paketEnthaelt[id] || [] })) },
    zusatzPlaner: block({ preis: v.zusatzPlaner }),
    standortStaffel: block({ liste: v.standortStaffel }),
    individuellAb: block({ ...v.individuellAb }),
    intelligence: mitStufe(stufeOder(freigabe.intelligence), { liste: v.intelligence.map((t) => ({ id: t.id, name: t.name, preis: t.preis, credits: t.credits })) }),
    creditZusatzpaket: mitStufe(stufeOder(freigabe.creditZusatzpaket), { credits: v.creditZusatzpaket.credits, preis: v.creditZusatzpaket.preis }),
    rabatte: block({ jahresvorauszahlungProzent: v.rabatte.jahresvorauszahlungProzent,
      pilot: v.rabatte.pilot ? { prozent: v.rabatte.pilot.prozent, monate: v.rabatte.pilot.monate } : null, kumulierbar: v.rabatte.kumulierbar }),
    einrichtung: block({ ...v.einrichtung }),
    testbetrieb: block({ ...v.testbetrieb }),
  }));
}

/* --------------------------------------------------------------------------
   AUTOMATISCHER TARIFWECHSEL-MOTOR (W62)

   Rein funktional, deterministisch, ohne globale Nebenwirkungen — die Zeit (`stichtag` JJJJ-MM-TT)
   wird immer explizit injiziert (kein versteckter Zugriff auf die Systemuhr).
   Wechsel wirken grundsätzlich zum 1. des Folgemonats (`wirksamAb`).
   -------------------------------------------------------------------------- */

const folgemonatErster = (stichtag) => {
  if (!datumGueltig(stichtag)) throw new Error(`Ungültiger Stichtag (JJJJ-MM-TT erwartet): ${String(stichtag)}`);
  return `${folgemonatVon(stichtag)}-01`;
};

const zahlNichtNegativGanz = (wert) => {
  if (wert === undefined || wert === null) return 0;
  const n = Number(wert);
  if (!Number.isFinite(n)) throw new Error(`Ungültige Kennzahl: ${String(wert)}`);
  return Math.max(0, Math.round(n));
};

/**
 * Vorschau für einen automatischen Tarifwechsel auf Basis der aktiven Mitarbeitenden und Standorte.
 * Rein funktional, deterministisch, Zeit injizierbar über `options.stichtag` (Pflicht, JJJJ-MM-TT).
 *
 * @param {{ tarif: string, preisversion?: string }} mandant
 * @param {{ aktiveMitarbeiter?: number, standorte?: number }} kennzahlen
 * @param {{ stichtag?: string, versionId?: string, proMaxMitarbeiter?: number|null }} [options]
 * @returns {{
 *   version: string,
 *   aktuellerTarif: string,
 *   zielTarif: string,
 *   wechselErforderlich: boolean,
 *   grund: "ma_grenze"|"standort_grenze"|"grosskundengrenze"|"rueckgang"|null,
 *   wirksamAb: string,
 *   monatlichePreisdifferenz: number|null,
 *   istGrosskunde: boolean,
 *   kennzahlen: { aktiveMitarbeiter: number, standorte: number },
 *   hinweis: string|null,
 * }}
 */
/**
 * Ermittelt den kleinsten passenden Tarif einer Preisversion anhand von Planern (zzgl. gezählter Betriebsleiter),
 * Standorten und aktiven Beschäftigten (inkl. standortbezogener Grenze `maxMitarbeiterProStandort` ab 2 Standorten).
 * @param {string} [versionId]
 * @param {{ planer?: number, betriebsleiter?: number, standorte?: number, standortPersonen?: number[], aktiveMitarbeiter?: number }} [eingabe]
 */
export function passenderTarif(versionId = AKTUELLE_PREISVERSION, eingabe = {}) {
  const v = preisversion(versionId);
  const standortListe = Array.isArray(eingabe.standortPersonen)
    ? eingabe.standortPersonen.map((n) => Math.max(0, Math.round(Number(n) || 0)))
    : null;
  const anzahlStandorte = standortListe
    ? standortListe.length
    : Math.max(0, Math.round(Number(eingabe.standorte ?? 1) || 0));
  const gesamtMA = eingabe.aktiveMitarbeiter !== undefined && eingabe.aktiveMitarbeiter !== null
    ? Math.max(0, Math.round(Number(eingabe.aktiveMitarbeiter) || 0))
    : (standortListe ? standortListe.reduce((a, n) => a + n, 0) : 0);
  const maxEinzelStandort = standortListe && standortListe.length
    ? Math.max(...standortListe)
    : (anzahlStandorte > 0 ? Math.ceil(gesamtMA / anzahlStandorte) : 0);
  const planer = Math.max(0, Math.round(Number(eingabe.planer) || 0));
  const betriebsleiter = Math.max(0, Math.round(Number(eingabe.betriebsleiter) || 0));

  const zaehlPlanerFuer = (t) => planer + Math.max(0, betriebsleiter - (t && t.kostenloseBetriebsleiter ? t.kostenloseBetriebsleiter : 0));
  const hatTarifGrenzen = v.tarife.some((t) => typeof t.maxMitarbeiter === "number");

  if (!hatTarifGrenzen) {
    const t = v.tarife.find((x) => planer <= x.planerInklusive) || v.tarife[v.tarife.length - 1];
    const zuschlagspflichtig = standortListe ? Math.max(0, standortListe.length - t.standorteInklusive) : 0;
    const ind = planer >= v.individuellAb.planer || zuschlagspflichtig >= v.individuellAb.zuschlagspflichtigeStandorte;
    return { tarif: ind ? "individuell" : t.id, individuellesAngebot: ind, gezaehltePlaner: planer, anzahlStandorte, aktiveMitarbeiter: gesamtMA };
  }

  const refPlaner = zaehlPlanerFuer(v.tarife[v.tarife.length - 1]);
  const ueberPlaner = v.individuellAb.planer !== undefined && refPlaner >= v.individuellAb.planer;
  const ueberStandorte = v.individuellAb.standorte !== undefined && anzahlStandorte >= v.individuellAb.standorte;
  const ueberMA = v.individuellAb.aktiveMitarbeiter !== undefined && gesamtMA >= v.individuellAb.aktiveMitarbeiter;
  if (ueberPlaner || ueberStandorte || ueberMA) {
    return { tarif: "individuell", individuellesAngebot: true, gezaehltePlaner: refPlaner, anzahlStandorte, aktiveMitarbeiter: gesamtMA };
  }

  for (const t of v.tarife) {
    const maOk = t.maxMitarbeiter === null || t.maxMitarbeiter === undefined || gesamtMA <= t.maxMitarbeiter;
    const standorteOk = anzahlStandorte <= t.standorteInklusive;
    const jeStandortOk = !(anzahlStandorte >= 2 && typeof t.maxMitarbeiterProStandort === "number")
      || maxEinzelStandort <= t.maxMitarbeiterProStandort;
    if (maOk && standorteOk && jeStandortOk) {
      return { tarif: t.id, individuellesAngebot: false, gezaehltePlaner: zaehlPlanerFuer(t), anzahlStandorte, aktiveMitarbeiter: gesamtMA };
    }
  }
  return { tarif: "individuell", individuellesAngebot: true, gezaehltePlaner: refPlaner, anzahlStandorte, aktiveMitarbeiter: gesamtMA };
}

export function tarifWechselVorschau(mandant, kennzahlen, options = {}) {
  if (!mandant || typeof mandant !== "object") throw new Error("Mandant fehlt.");
  const wirksamAb = folgemonatErster(options && options.stichtag);
  const versionId = options && options.versionId !== undefined
    ? options.versionId
    : (versionGueltig(mandant.preisversion) ? mandant.preisversion : PREISVERSION_1219);
  const v = preisversion(versionId);
  const aktuell = tarifVon(v, mandant.tarif);
  if (!aktuell) throw new Error(`Unbekannter Tarif in Version ${v.id}: ${String(mandant.tarif)}`);

  const standortListe = Array.isArray(kennzahlen && kennzahlen.standortPersonen)
    ? kennzahlen.standortPersonen.map((n) => zahlNichtNegativGanz(n))
    : null;
  const aktiveMitarbeiter = standortListe && (kennzahlen.aktiveMitarbeiter === undefined || kennzahlen.aktiveMitarbeiter === null)
    ? standortListe.reduce((a, n) => a + n, 0)
    : zahlNichtNegativGanz(kennzahlen && kennzahlen.aktiveMitarbeiter);
  const standorte = standortListe && (kennzahlen.standorte === undefined || kennzahlen.standorte === null)
    ? standortListe.length
    : zahlNichtNegativGanz(kennzahlen && kennzahlen.standorte);
  const maxEinzelStandort = standortListe && standortListe.length ? Math.max(...standortListe) : null;
  const proTarif = tarifVon(v, "pro");
  const enterprise = tarifVon(v, "enterprise");
  const proMaxMA = options && options.proMaxMitarbeiter !== undefined
    ? options.proMaxMitarbeiter
    : (proTarif && proTarif.maxMitarbeiter !== undefined ? proTarif.maxMitarbeiter : null);

  const maxMAVon = (t) => (t.id === "pro" ? proMaxMA : (t.maxMitarbeiter !== undefined ? t.maxMitarbeiter : null));
  const hatTarifGrenzen = v.tarife.some((t) => typeof t.maxMitarbeiter === "number")
    || typeof (options && options.proMaxMitarbeiter) === "number";
  if (!hatTarifGrenzen) {
    /* Bestandsschutz: Altversionen (z. B. 2026-12-11) rechnen Zusatzstandorte über standortStaffel ab
       und kennen keine harten MA-/Standort-Zwangsgrenzen in tarifWechselVorschau. */
    return {
      version: v.id,
      aktuellerTarif: aktuell.id,
      zielTarif: aktuell.id,
      wechselErforderlich: false,
      grund: null,
      wirksamAb,
      monatlichePreisdifferenz: 0,
      istGrosskunde: false,
      kennzahlen: { aktiveMitarbeiter, standorte },
      hinweis: null,
    };
  }
  const passtIn = (t) => {
    const maxMA = maxMAVon(t);
    const maOk = maxMA === null || maxMA === undefined || aktiveMitarbeiter <= maxMA;
    const standorteOk = standorte <= t.standorteInklusive;
    const jeStandortOk = !(standorte >= 2 && typeof t.maxMitarbeiterProStandort === "number" && maxEinzelStandort !== null)
      || maxEinzelStandort <= t.maxMitarbeiterProStandort;
    return maOk && standorteOk && jeStandortOk;
  };
  const passtSicher = (t) => (t.id === "pro" && (proMaxMA === null || proMaxMA === undefined) ? false : passtIn(t));

  const entMaxMA = enterprise ? maxMAVon(enterprise) : null;
  const entMaxStandorte = enterprise ? enterprise.standorteInklusive : Infinity;
  const maUeberEnterprise = entMaxMA !== null && entMaxMA !== undefined && aktiveMitarbeiter > entMaxMA;
  const standorteUeberEnterprise = standorte > entMaxStandorte;
  const istGrosskunde = maUeberEnterprise || standorteUeberEnterprise;

  const basisAntwort = {
    version: v.id,
    aktuellerTarif: aktuell.id,
    wirksamAb,
    istGrosskunde,
    kennzahlen: { aktiveMitarbeiter, standorte },
  };

  if (istGrosskunde) {
    const gruende = [];
    if (maUeberEnterprise) gruende.push(`${aktiveMitarbeiter} aktive Mitarbeitende (Grenze ${entMaxMA})`);
    if (standorteUeberEnterprise) gruende.push(`${standorte} Standorte (Grenze ${entMaxStandorte})`);
    return {
      ...basisAntwort,
      zielTarif: "grosskunde",
      wechselErforderlich: true,
      grund: "grosskundengrenze",
      monatlichePreisdifferenz: null,
      hinweis: `Großkundengrenze überschritten (${gruende.join(", ")}). Ab ${wirksamAb} ist ein individuelles Angebot erforderlich.`,
    };
  }

  const aktuellerRang = TARIF_RANG.indexOf(aktuell.id);
  if (!passtIn(aktuell)) {
    const maxMA = maxMAVon(aktuell);
    const maUeber = maxMA !== null && maxMA !== undefined && aktiveMitarbeiter > maxMA;
    const standorteUeber = standorte > aktuell.standorteInklusive;
    const jeStandortUeber = standorte >= 2 && typeof aktuell.maxMitarbeiterProStandort === "number"
      && maxEinzelStandort !== null && maxEinzelStandort > aktuell.maxMitarbeiterProStandort;
    const grund = standorteUeber && !maUeber && !jeStandortUeber ? "standort_grenze" : "ma_grenze";
    const ziel = TARIF_RANG
      .slice(aktuellerRang + 1)
      .map((id) => tarifVon(v, id))
      .find((t) => t && passtIn(t)) || enterprise;
    const diff = runde(ziel.grund - aktuell.grund);
    const ursache = grund === "standort_grenze"
      ? `${standorte} Standorte überschreiten die Grenze von ${aktuell.standorteInklusive}`
      : jeStandortUeber && !maUeber
        ? `${maxEinzelStandort} aktive Mitarbeitende an einem Standort überschreiten die Grenze von ${aktuell.maxMitarbeiterProStandort} je Standort`
        : `${aktiveMitarbeiter} aktive Mitarbeitende überschreiten die Grenze von ${maxMA}`;
    return {
      ...basisAntwort,
      zielTarif: ziel.id,
      wechselErforderlich: true,
      grund,
      monatlichePreisdifferenz: diff,
      hinweis: `${ursache} im Tarif ${aktuell.name}. Hochstufung auf ${ziel.name} zum ${wirksamAb} (${diff >= 0 ? "+" : ""}${diff} € netto/Monat).`,
    };
  }

  const niedriger = TARIF_RANG
    .slice(0, aktuellerRang)
    .map((id) => tarifVon(v, id))
    .find((t) => t && passtSicher(t));
  if (niedriger) {
    const diff = runde(niedriger.grund - aktuell.grund);
    return {
      ...basisAntwort,
      zielTarif: niedriger.id,
      wechselErforderlich: false,
      grund: "rueckgang",
      monatlichePreisdifferenz: diff,
      hinweis: `Nutzung liegt unter der Grenze von ${niedriger.name} (${aktiveMitarbeiter} MA, ${standorte} Standorte). Rückstufung auf ${niedriger.name} frühestens ab ${wirksamAb} möglich (${diff} € netto/Monat).`,
    };
  }

  return {
    ...basisAntwort,
    zielTarif: aktuell.id,
    wechselErforderlich: false,
    grund: null,
    monatlichePreisdifferenz: 0,
    hinweis: null,
  };
}

/**
 * Prüft auf automatische Hochstufung zum 1. des Folgemonats (nie automatische Rückstufung).
 * Deckt u. a. 99→100→101 MA im Basisbetrieb (100 = noch Basis, 101 = Wechselvorschlag/Hochstufung zum Folgemonat)
 * sowie 499→500→501 MA & 5. Standort im Enterprisebetrieb (→ Großkundengrenze) ab.
 *
 * @param {{ tarif: string, preisversion?: string }} mandant
 * @param {{ aktiveMitarbeiter?: number, standorte?: number }} kennzahlen
 * @param {string} stichtag JJJJ-MM-TT (injizierbare Testzeit)
 * @param {{ versionId?: string, proMaxMitarbeiter?: number|null }} [options]
 */
export function automatischeHochstufungZumFolgemonat(mandant, kennzahlen, stichtag, options = {}) {
  const vorschau = tarifWechselVorschau(mandant, kennzahlen, { ...options, stichtag });
  const istGrosskundengrenze = vorschau.grund === "grosskundengrenze";
  const istUpgrade = vorschau.grund === "ma_grenze" || vorschau.grund === "standort_grenze";
  if (!istUpgrade && !istGrosskundengrenze) {
    return {
      ...vorschau,
      zielTarif: vorschau.aktuellerTarif,
      wechselErforderlich: false,
      grund: null,
      monatlichePreisdifferenz: 0,
      hinweis: null,
      hochstufung: false,
      automatischWirksam: false,
      klaerungErforderlich: false,
    };
  }
  return {
    ...vorschau,
    hochstufung: true,
    automatischWirksam: istUpgrade,
    klaerungErforderlich: istGrosskundengrenze,
  };
}

/**
 * Erkennt einen Rückgang unter die Grenze eines niedrigeren Tarifs inkl. Hinweis und frühestem Folgezeitpunkt.
 * Keine stille automatische Rückstufung ohne Bestätigung.
 *
 * @param {{ tarif: string, preisversion?: string }} mandant
 * @param {{ aktiveMitarbeiter?: number, standorte?: number }} kennzahlen
 * @param {string} stichtag JJJJ-MM-TT (injizierbare Testzeit)
 * @param {{ versionId?: string, proMaxMitarbeiter?: number|null }} [options]
 */
export function rueckgangUnterGrenze(mandant, kennzahlen, stichtag, options = {}) {
  const vorschau = tarifWechselVorschau(mandant, kennzahlen, { ...options, stichtag });
  const unterGrenze = vorschau.grund === "rueckgang";
  return {
    unterGrenze,
    version: vorschau.version,
    aktuellerTarif: vorschau.aktuellerTarif,
    empfohlenerTarif: unterGrenze ? vorschau.zielTarif : vorschau.aktuellerTarif,
    wirksamAb: vorschau.wirksamAb,
    monatlichePreisdifferenz: unterGrenze ? vorschau.monatlichePreisdifferenz : 0,
    kennzahlen: vorschau.kennzahlen,
    hinweis: unterGrenze ? vorschau.hinweis : null,
  };
}

/**
 * Berechnet die Jahresvorauszahlung (12 Monate netto) mit explizit konfigurierbarem Rabattsatz.
 * Default ist der verbindliche Satz der Preisversion 2026-12-19 (10 %).
 *
 * @param {number} monatsNetto Monatlicher Nettobetrag (>= 0)
 * @param {number} [rabattProzent] Rabattsatz in Prozent (0..100)
 */
export function jahresVorauszahlungBerechnen(
  monatsNetto,
  rabattProzent = PREISVERSIONEN[PREISVERSION_1219].rabatte.jahresvorauszahlungProzent,
) {
  const monats = Number(monatsNetto);
  if (!Number.isFinite(monats) || monats < 0) {
    throw new Error(`Ungültiger Monatsnettobetrag: ${String(monatsNetto)}`);
  }
  const rabatt = Number(rabattProzent);
  if (!Number.isFinite(rabatt) || rabatt < 0 || rabatt > 100) {
    throw new Error(`Ungültiger Rabattsatz (0–100 erwartet): ${String(rabattProzent)}`);
  }
  const monate = 12;
  const jahresNettoOhneRabatt = runde(monats * monate);
  const rabattBetrag = runde(jahresNettoOhneRabatt * rabatt / 100);
  const jahresNetto = runde(jahresNettoOhneRabatt - rabattBetrag);
  const effektiverMonatsNetto = runde(jahresNetto / monate);
  return {
    monatsNetto: runde(monats),
    monate,
    rabattProzent: runde(rabatt),
    jahresNettoOhneRabatt,
    rabattBetrag,
    jahresNetto,
    effektiverMonatsNetto,
  };
}

/**
 * Berechnet die anteilige Upgrade-Differenz bei Jahresvorauszahlung exakt in Ganzzahl-Cent
 * (vermeidet Gleitkomma-Rundungsfehler wie 647.9999999999999 statt 64800 ct).
 *
 * @param {number} altMonatsNetto Bisheriger Monatsnettobetrag (>= 0)
 * @param {number} neuMonatsNetto Neuer Monatsnettobetrag (>= 0)
 * @param {number} restmonate Volle verbleibende Monate (0..12)
 * @param {number} [rabattProzent] Rabattsatz in Prozent (Default: 10 % aus 2026-12-19)
 */
export function jahresUpgradeDifferenzBerechnen(
  altMonatsNetto,
  neuMonatsNetto,
  restmonate,
  rabattProzent = PREISVERSIONEN[PREISVERSION_1219].rabatte.jahresvorauszahlungProzent,
) {
  const alt = Number(altMonatsNetto);
  const neu = Number(neuMonatsNetto);
  const monate = Number(restmonate);
  const rabatt = Number(rabattProzent);
  if (!Number.isFinite(alt) || alt < 0 || !Number.isFinite(neu) || neu < 0) {
    throw new Error("Ungültiger Monatsnettobetrag für Upgrade-Differenz.");
  }
  if (!Number.isInteger(monate) || monate < 0 || monate > 12) {
    throw new Error(`Ungültige Restmonate (ganzzahlig 0–12 erwartet): ${String(restmonate)}`);
  }
  if (!Number.isFinite(rabatt) || rabatt < 0 || rabatt > 100) {
    throw new Error(`Ungültiger Rabattsatz (0–100 erwartet): ${String(rabattProzent)}`);
  }
  const altCent = Math.round(alt * 100);
  const neuCent = Math.round(neu * 100);
  const diffMonatOhneRabattCent = neuCent - altCent;
  const diffMonatCent = Math.round(diffMonatOhneRabattCent * (100 - rabatt) / 100);
  const differenzCent = diffMonatCent * monate;
  return {
    altCent,
    neuCent,
    restmonate: monate,
    rabattProzent: runde(rabatt),
    monatlicheDifferenzCent: diffMonatCent,
    differenzCent,
    differenzEuro: differenzCent / 100,
  };
}
