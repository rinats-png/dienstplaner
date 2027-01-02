/* ==========================================================================
   S9-ERSTFREIGABE-VORLAGE — Konsolidierte Entscheidungsvorlage (§11)

   Rein lesender Compiler für die einmalige Betreiber-Erstfreigabe gemäß
   verbindlichem Betreiberbeschluss 01.01.2027 (S-9 §11).

   Invarianten:
     - Strikt read-only: keine Ablagezugriffe, keine Netzaufrufe, keine Löschung,
       keine automatische Freigabe, kein `restic forget --prune`.
     - Zero PII: übernimmt niemals Klarnamen, E-Mail-Adressen, Raumkennungen,
       Mandanten-IDs, freie Vermerke oder Geheimnisse — ausschließlich Zähler,
       Klassenkennungen, Regel-IDs, Statusflags und strukturierte Grundcodes.
     - Keine freie Uhr: `jetztIso` wird explizit übergeben und streng validiert.
     - Tief eingefrorene Rückgabe.
   ========================================================================== */

import { LOESCHREGELN, regelStatus, vorlaeufigeRegeln } from "./loeschregeln.mjs";
import { loeschwirkungFreigegeben, regelregisterWirksam } from "./regelregister.mjs";
import { VORLAUF_TAGE } from "./sicherungen.mjs";

export const S9_ERSTFREIGABE_FORMAT = 1;
export const S9_ERSTFREIGABE_PARAGRAPH = "§11";

const ISO_MIT_ZONE_RE = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const TAG_MS = 86400000;

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const zahl = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

function tiefFrieren(wert) {
  if (!wert || typeof wert !== "object") return wert;
  if (Array.isArray(wert)) return Object.freeze(wert.map(tiefFrieren));
  /** @type {Record<string, any>} */
  const kopie = {};
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) continue;
    kopie[k] = tiefFrieren(wert[k]);
  }
  return Object.freeze(kopie);
}

function isoGueltig(wert) {
  if (typeof wert !== "string") return null;
  const s = wert.trim();
  if (!ISO_MIT_ZONE_RE.test(s)) return null;
  const m = TAG_RE.exec(s.slice(0, 10));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.toISOString().slice(0, 10) !== s.slice(0, 10)) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function sicherungenAuswerten(sicherungen, laufErgebnis, jetztMs) {
  const altersverteilung = {
    "0_7_tage": 0,
    "8_14_tage": 0,
    "15_30_tage": 0,
    "31_90_tage": 0,
    ueber_90_tage: 0,
    ohne_alter: 0,
  };
  let gesamt = 0;
  let faellig = zahl(laufErgebnis?.sicherungenFaellig);
  let geloescht = zahl(laufErgebnis?.sicherungenGeloescht);
  let zurueckgehalten = zahl(laufErgebnis?.sicherungenZurueckgehalten);
  let ohneAlter = zahl(laufErgebnis?.sicherungenOhneAlter);
  let aelterAls30Tage = 0;
  let aelterAls90Tage = zahl(laufErgebnis?.sicherungenAelterHoechstalter);
  let behaltenTrotzAlter = zahl(laufErgebnis?.sicherungenAelterHoechstalterBehalten);
  let alterWarnung = false;
  /** @type {boolean | null} */
  let letzteVerwendbareGesichert = null;
  /** @type {number | null} */
  let aeltesteSicherungTage = null;
  /** @type {number | null} */
  let juengsteSicherungTage = null;

  if (Array.isArray(sicherungen)) {
    gesamt = sicherungen.length;
    aelterAls90Tage = 0;
    ohneAlter = 0;
    let hatVerwendbar = false;
    for (const s of sicherungen) {
      if (!objekt(s)) {
        altersverteilung.ohne_alter += 1;
        ohneAlter += 1;
        continue;
      }
      const meta = objekt(s.meta) ? s.meta : {};
      if (meta.verwendbar !== false && meta.beschaedigt !== true && meta.pruefstatus !== "defekt" && meta.integritaet !== "fehler") {
        hatVerwendbar = true;
      }
      let alterTage = null;
      if (typeof s.alterTage === "number" && Number.isFinite(s.alterTage) && s.alterTage >= 0) {
        alterTage = s.alterTage;
      } else if (typeof meta.zeit === "string" && jetztMs !== null) {
        const ms = Date.parse(meta.zeit);
        if (Number.isFinite(ms) && jetztMs >= ms) alterTage = (jetztMs - ms) / TAG_MS;
      }
      if (alterTage === null) {
        altersverteilung.ohne_alter += 1;
        ohneAlter += 1;
        continue;
      }
      const rund = Math.floor(alterTage);
      if (aeltesteSicherungTage === null || rund > aeltesteSicherungTage) aeltesteSicherungTage = rund;
      if (juengsteSicherungTage === null || rund < juengsteSicherungTage) juengsteSicherungTage = rund;
      if (alterTage <= 7) altersverteilung["0_7_tage"] += 1;
      else if (alterTage <= 14) altersverteilung["8_14_tage"] += 1;
      else if (alterTage <= 30) altersverteilung["15_30_tage"] += 1;
      else if (alterTage <= 90) {
        altersverteilung["31_90_tage"] += 1;
        aelterAls30Tage += 1;
      } else {
        altersverteilung.ueber_90_tage += 1;
        aelterAls30Tage += 1;
        aelterAls90Tage += 1;
      }
    }
    letzteVerwendbareGesichert = gesamt > 0 ? hatVerwendbar : null;
    if (gesamt > 0 && !hatVerwendbar) alterWarnung = true;
    if (aelterAls30Tage > 0) alterWarnung = true;
  } else if (objekt(sicherungen)) {
    gesamt = zahl(sicherungen.gesamt);
    faellig = sicherungen.faellig !== undefined ? zahl(sicherungen.faellig) : faellig;
    geloescht = sicherungen.geloescht !== undefined ? zahl(sicherungen.geloescht) : geloescht;
    zurueckgehalten = sicherungen.zurueckgehalten !== undefined ? zahl(sicherungen.zurueckgehalten) : zurueckgehalten;
    ohneAlter = sicherungen.ohneAlter !== undefined ? zahl(sicherungen.ohneAlter) : ohneAlter;
    aelterAls30Tage = zahl(sicherungen.aelterAls30Tage);
    aelterAls90Tage = sicherungen.aelterAls90Tage !== undefined ? zahl(sicherungen.aelterAls90Tage) : aelterAls90Tage;
    behaltenTrotzAlter = sicherungen.behaltenTrotzAlter !== undefined ? zahl(sicherungen.behaltenTrotzAlter) : behaltenTrotzAlter;
    alterWarnung = sicherungen.alterWarnung === true;
    if (typeof sicherungen.letzteVerwendbareGesichert === "boolean") {
      letzteVerwendbareGesichert = sicherungen.letzteVerwendbareGesichert;
    } else if (gesamt > 0) {
      letzteVerwendbareGesichert = null;
    }
    if (objekt(sicherungen.altersverteilung)) {
      for (const k of Object.keys(altersverteilung)) {
        altersverteilung[k] = zahl(sicherungen.altersverteilung[k]);
      }
    }
    if (typeof sicherungen.aeltesteSicherungTage === "number" && Number.isFinite(sicherungen.aeltesteSicherungTage)) {
      aeltesteSicherungTage = Math.max(0, Math.floor(sicherungen.aeltesteSicherungTage));
    }
    if (typeof sicherungen.juengsteSicherungTage === "number" && Number.isFinite(sicherungen.juengsteSicherungTage)) {
      juengsteSicherungTage = Math.max(0, Math.floor(sicherungen.juengsteSicherungTage));
    }
  }

  const verbleibend = Math.max(0, gesamt - geloescht - faellig);
  if (gesamt > 0 && verbleibend === 0 && letzteVerwendbareGesichert !== true) {
    alterWarnung = true;
  }

  return {
    gesamt,
    faellig,
    geloescht,
    zurueckgehalten,
    ohneAlter,
    aelterAls30Tage,
    aelterAls90Tage,
    behaltenTrotzAlter,
    alterWarnung,
    letzteVerwendbareGesichert,
    aeltesteSicherungTage,
    juengsteSicherungTage,
    altersverteilung,
    verbleibendeWiederherstellungspunkte: verbleibend,
  };
}

function zaehlerAusLauf(laufErgebnis) {
  const l = objekt(laufErgebnis) ? laufErgebnis : {};
  const z = Array.isArray(l.zurueckgehalten) ? l.zurueckgehalten : [];
  let zurueckPlan = 0;
  let zurueckPersonen = 0;
  let zurueckGruende = 0;
  let zurueckPlanerRueck = 0;
  let zurueckModuldaten = 0;
  let zurueckModulprotokoll = 0;
  let zurueckUebergaben = 0;
  let zurueckLohn = 0;

  for (const e of z) {
    if (!objekt(e)) continue;
    zurueckPlan += zahl(e.planSumme);
    zurueckPersonen += zahl(e.personen);
    zurueckGruende += zahl(e.gruende);
    zurueckPlanerRueck += zahl(e.planerRueckgaengig);
    zurueckModuldaten += zahl(e.moduldaten);
    zurueckModulprotokoll += zahl(e.modulprotokoll);
    zurueckUebergaben += zahl(e.uebergaben);
    zurueckLohn += zahl(e.lohnunterlagenZurueckgehalten);
  }

  const anzahlenZurLoeschung = {
    plandaten: zahl(l.loeschung?.plandaten),
    gruende: zahl(l.loeschung?.gruende),
    sicherungen: zahl(l.sicherungenFaellig),
    feeddaten: zahl(l.feeddatenFaellig),
    abbilder: zahl(l.abbilderFaellig),
    kalenderAltlinks: zahl(l.kalenderAltlinksFaellig),
    testanspruch: zahl(l.testanspruchFaellig),
    nachweise: zahl(l.nachweiseFaellig),
    demoAltDaten: zahl(l.demoAltDaten?.faellig),
    betriebeFaelligBerichte: Array.isArray(l.faellig) ? l.faellig.length : 0,
  };
  const loeschungGesamt = anzahlenZurLoeschung.plandaten
    + anzahlenZurLoeschung.gruende
    + anzahlenZurLoeschung.sicherungen
    + anzahlenZurLoeschung.feeddaten
    + anzahlenZurLoeschung.abbilder
    + anzahlenZurLoeschung.kalenderAltlinks
    + anzahlenZurLoeschung.testanspruch
    + anzahlenZurLoeschung.nachweise
    + anzahlenZurLoeschung.demoAltDaten;

  const anzahlenZurAnonymisierung = {
    personen: zahl(l.anonymisierung?.personen),
    personenZurueckgehalten: zurueckPersonen,
    bereichsprotokollOffen: zahl(l.anonymisierung?.bereichsprotokollOffen),
  };

  const zurueckgehalten = {
    planSumme: zurueckPlan,
    personen: zurueckPersonen,
    gruende: zurueckGruende,
    planerRueckgaengig: zurueckPlanerRueck,
    moduldaten: zurueckModuldaten,
    modulprotokoll: zurueckModulprotokoll,
    uebergaben: zurueckUebergaben,
    lohnunterlagen: zurueckLohn,
    sicherungen: zahl(l.sicherungenZurueckgehalten),
    feeddaten: zahl(l.feeddatenZurueckgehalten),
    abbilder: zahl(l.abbilderZurueckgehalten),
    kalenderAltlinks: zahl(l.kalenderAltlinksZurueckgehalten),
    testanspruch: zahl(l.testanspruchZurueckgehalten),
  };
  const zurueckgehaltenGesamt = Object.values(zurueckgehalten).reduce((a, b) => a + b, 0);

  return {
    anzahlenZurLoeschung,
    loeschungGesamt,
    anzahlenZurAnonymisierung,
    zurueckgehalten,
    zurueckgehaltenGesamt,
  };
}

function sperrenAuswerten(loeschsperren, zaehler) {
  /** @type {Array<{ bereich: string, anzahl: number, grund: string }>} */
  const eintraege = [];
  let anzahlAktiv = 0;

  if (Array.isArray(loeschsperren)) {
    for (const s of loeschsperren) {
      if (!objekt(s) || s.aktiv === false) continue;
      const bereich = typeof s.bereich === "string" && s.bereich.trim() ? s.bereich.trim().slice(0, 60) : "sperre";
      const grund = typeof s.grund === "string" && s.grund.trim() ? s.grund.trim().slice(0, 80) : "loeschsperre_aktiv";
      const anzahl = s.anzahl !== undefined ? Math.max(1, zahl(s.anzahl)) : 1;
      eintraege.push({ bereich, anzahl, grund });
      anzahlAktiv += anzahl;
    }
  } else if (objekt(loeschsperren)) {
    if (Array.isArray(loeschsperren.eintraege)) {
      for (const s of loeschsperren.eintraege) {
        if (!objekt(s) || s.aktiv === false) continue;
        const bereich = typeof s.bereich === "string" && s.bereich.trim() ? s.bereich.trim().slice(0, 60) : "sperre";
        const grund = typeof s.grund === "string" && s.grund.trim() ? s.grund.trim().slice(0, 80) : "loeschsperre_aktiv";
        const anzahl = s.anzahl !== undefined ? Math.max(1, zahl(s.anzahl)) : 1;
        eintraege.push({ bereich, anzahl, grund });
        anzahlAktiv += anzahl;
      }
    } else {
      anzahlAktiv = zahl(loeschsperren.anzahlAktiv ?? loeschsperren.anzahl);
      if (anzahlAktiv > 0) {
        eintraege.push({
          bereich: "allgemein",
          anzahl: anzahlAktiv,
          grund: typeof loeschsperren.grund === "string" && loeschsperren.grund.trim()
            ? loeschsperren.grund.trim().slice(0, 80)
            : "loeschsperre_aktiv",
        });
      }
    }
  }

  for (const [k, v] of Object.entries(zaehler.zurueckgehalten)) {
    if (v > 0) {
      eintraege.push({ bereich: k, anzahl: v, grund: "regel_vorlaeufig_zurueckgehalten" });
    }
  }

  return {
    sperrenGesamt: anzahlAktiv + zaehler.zurueckgehaltenGesamt,
    expliziteSperren: anzahlAktiv,
    regelVorlaeufigZurueckgehalten: zaehler.zurueckgehaltenGesamt,
    eintraege,
  };
}

function acronisBestaetigt(statusObj, key) {
  if (!objekt(statusObj)) return false;
  const wert = statusObj[key];
  if (wert === true) return true;
  if (typeof wert === "string") {
    const n = wert.trim().toLowerCase();
    return n === "bestaetigt" || n === "verified" || n === "abgeschlossen" || n === "ok";
  }
  if (objekt(wert)) return wert.bestaetigt === true || wert.ok === true;
  return false;
}

function staffelBestaetigt(staffelStatus, key) {
  if (!objekt(staffelStatus)) return false;
  const wert = staffelStatus[key];
  if (wert === true) return true;
  if (typeof wert === "string") {
    const n = wert.trim().toLowerCase();
    return n === "bestaetigt" || n === "abgeschlossen" || n === "freigegeben" || n === "ok";
  }
  if (objekt(wert)) return wert.bestaetigt === true || wert.freigegeben === true || wert.ok === true;
  return false;
}

function offeneNachweiseErmitteln({ acronisNachweisStatus, staffelStatus, vorlaeufige }) {
  /** @type {Array<{ id: string, bereich: string, status: "offen", hinweis: string }>} */
  const offen = [];

  const q4Ok = acronisBestaetigt(acronisNachweisStatus, "q4") || acronisBestaetigt(acronisNachweisStatus, "Q4");
  const q5Ok = acronisBestaetigt(acronisNachweisStatus, "q5") || acronisBestaetigt(acronisNachweisStatus, "Q5");
  if (!q4Ok) {
    offen.push({
      id: "ACRONIS-Q4",
      bereich: "backup_nachweis",
      status: "offen",
      hinweis: "Acronis-Nachweis Q4 (geografische Standorte von Primärspeicher und sämtlichen Replikaten) steht aus.",
    });
  }
  if (!q5Ok) {
    offen.push({
      id: "ACRONIS-Q5",
      bereich: "backup_nachweis",
      status: "offen",
      hinweis: "Acronis-Nachweis Q5 (maximale Dauer bis zur endgültigen Löschung einschließlich unveränderlicher Kopien und Replikate) steht aus.",
    });
  }

  const op02Ok = staffelBestaetigt(staffelStatus, "op02") || staffelBestaetigt(staffelStatus, "OP-02");
  const op03Ok = staffelBestaetigt(staffelStatus, "op03") || staffelBestaetigt(staffelStatus, "OP-03");
  if (!op02Ok) {
    offen.push({
      id: "OP-02",
      bereich: "betreiber_freigabe",
      status: "offen",
      hinweis: "Pflichtnachweis / Entscheidung OP-02 noch nicht als abgeschlossen gemeldet.",
    });
  }
  if (!op03Ok) {
    offen.push({
      id: "OP-03",
      bereich: "betreiber_freigabe",
      status: "offen",
      hinweis: "Pflichtnachweis / Entscheidung OP-03 noch nicht als abgeschlossen gemeldet.",
    });
  }

  if (loeschwirkungFreigegeben() !== true) {
    offen.push({
      id: "GATE-LOESCHWIRKUNG",
      bereich: "freigabeschalter",
      status: "offen",
      hinweis: "LOESCHWIRKUNG_FREIGEGEBEN steht auf false (produktive Löschwirkung gesperrt).",
    });
  }
  if (regelregisterWirksam() !== true) {
    offen.push({
      id: "GATE-REGELREGISTER",
      bereich: "freigabeschalter",
      status: "offen",
      hinweis: "REGELREGISTER_WIRKSAM steht auf false (Überlagerungen noch nicht wirksam).",
    });
  }
  if (vorlaeufige.length > 0) {
    offen.push({
      id: "REGELN-VORLAEUFIG",
      bereich: "loeschregeln",
      status: "offen",
      hinweis: `${vorlaeufige.length} Löschregel(n) haben den Status vorlaeufig.`,
    });
  }

  return offen;
}

/**
 * Kompiliert streng lesend die konsolidierte §11-Erstfreigabe-Vorlage für den
 * Betreiber. Enthaelt keinerlei personenbezogene Daten oder Raumklarnamen.
 *
 * @param {{
 *   laufErgebnis?: Record<string, any> | null,
 *   sicherungen?: any[] | Record<string, any> | null,
 *   loeschsperren?: any[] | Record<string, any> | null,
 *   staffelStatus?: Record<string, any> | null,
 *   acronisNachweisStatus?: Record<string, any> | null,
 *   jetztIso?: string | null,
 * }} [eingabe]
 */
export function erstelleErstfreigabeVorlage({
  laufErgebnis = null,
  sicherungen = null,
  loeschsperren = null,
  staffelStatus = null,
  acronisNachweisStatus = null,
  jetztIso = null,
} = {}) {
  const erstelltAm = isoGueltig(jetztIso);
  const jetztMs = erstelltAm ? Date.parse(erstelltAm) : null;
  const tag = erstelltAm ? erstelltAm.slice(0, 10) : undefined;

  const vorlaeufige = vorlaeufigeRegeln(LOESCHREGELN, tag);
  const zaehler = zaehlerAusLauf(laufErgebnis);
  const sicherungenUebersicht = sicherungenAuswerten(sicherungen, laufErgebnis, jetztMs);
  const gesperrteDatenUndGruende = sperrenAuswerten(loeschsperren, zaehler);
  const offenePflichtnachweise = offeneNachweiseErmitteln({
    acronisNachweisStatus,
    staffelStatus,
    vorlaeufige,
  });

  const betroffeneDatenklassen = Object.entries(LOESCHREGELN).map(([name, r]) => ({
    klasse: name,
    regelId: r.regelId || null,
    status: regelStatus(r, tag),
    arten: Array.isArray(r.arten) ? [...r.arten] : [],
  }));

  const rechtsgrundlagen = Object.entries(LOESCHREGELN).map(([name, r]) => ({
    klasse: name,
    regelId: r.regelId || null,
    status: regelStatus(r, tag),
    rechtsgrundlage: r.gesetzlich || r.beleg || "Betreiberentscheidung / Rechtsprüfung",
  }));

  const q4Ok = acronisBestaetigt(acronisNachweisStatus, "q4") || acronisBestaetigt(acronisNachweisStatus, "Q4");
  const q5Ok = acronisBestaetigt(acronisNachweisStatus, "q5") || acronisBestaetigt(acronisNachweisStatus, "Q5");
  const wiederherstellbarkeit = {
    status: sicherungenUebersicht.alterWarnung
      ? "warnung_alter_oder_bestand"
      : (q4Ok && q5Ok ? "nachgewiesen" : "nachweis_offen"),
    verbleibendeWiederherstellungspunkte: sicherungenUebersicht.verbleibendeWiederherstellungspunkte,
    letzteVerwendbareGesichert: sicherungenUebersicht.letzteVerwendbareGesichert,
    minEinVerwendbarerPunkt: sicherungenUebersicht.verbleibendeWiederherstellungspunkte > 0
      || sicherungenUebersicht.letzteVerwendbareGesichert === true,
    alterWarnung: sicherungenUebersicht.alterWarnung,
    acronisQ4Bestaetigt: q4Ok,
    acronisQ5Bestaetigt: q5Ok,
    hinweis: "Mindestens ein prüfbar verwendbarer Wiederherstellungspunkt muss erhalten bleiben; keine automatische restic-Prune-Ausführung.",
  };

  const rueckwegOptionen = [
    {
      id: "vorlauf_sicherung",
      beschreibung: `Betriebsbezogene Vorlauf-Sicherung vor dem Datenschutzlauf (bis zu ${VORLAUF_TAGE} Tage aufbewahrt).`,
      automatisch: false,
    },
    {
      id: "in_app_wiederherstellung",
      beschreibung: "Rückspielung über betriebWiederherstellen mit anschließendem erneutem Löschlauf gegen Wiederaufleben.",
      automatisch: false,
    },
    {
      id: "lauf_modus_zuruecksetzen",
      beschreibung: "CENTRIC_DATENSCHUTZLAUF auf \"vorschau\" oder \"aus\" zurücksetzen; Not-Aus über betreiber-freigaben.",
      automatisch: false,
    },
    {
      id: "externe_sicherung",
      beschreibung: "Externes Backup (restic / Acronis) nur nach manueller Prüfung und ohne automatisches `restic forget --prune`.",
      automatisch: false,
    },
  ];

  const vorschauLauf = {
    modus: "vorschau",
    freigabeErteilt: false,
    autoNachErstfreigabe: true,
    destruktivGesperrt: true,
    resticPruneAutomatisch: false,
    beschreibung: "Vorbereiteter Vorschaulauf ohne löschende Wirkung; automatischer Regelbetrieb erst nach einmaliger Betreiber-Erstfreigabe und geschlossenen Pflichtnachweisen.",
  };

  return tiefFrieren({
    format: S9_ERSTFREIGABE_FORMAT,
    paragraph: S9_ERSTFREIGABE_PARAGRAPH,
    erstelltAm,
    readOnly: true,
    zeroPii: true,
    betroffeneDatenklassen,
    anzahlenZurLoeschung: {
      ...zaehler.anzahlenZurLoeschung,
      gesamt: zaehler.loeschungGesamt,
    },
    anzahlenZurAnonymisierung: zaehler.anzahlenZurAnonymisierung,
    zurueckgehalten: zaehler.zurueckgehalten,
    sicherungenUebersicht,
    verbleibendeWiederherstellungspunkte: sicherungenUebersicht.verbleibendeWiederherstellungspunkte,
    gesperrteDatenUndGruende,
    rechtsgrundlagen,
    wiederherstellbarkeit,
    rueckwegOptionen,
    offenePflichtnachweise,
    vorschauLauf,
  });
}

/**
 * Kompakter, streng PII-freier Hinweis für `datenschutzlauf:letzter`
 * (`vermerk.s9ErstfreigabeHinweis`). Enthält ausschließlich Zähler und Flags.
 * @param {Record<string, any>} [eingabe]
 */
export function erstelleErstfreigabeHinweis(eingabe = {}) {
  const vorlage = erstelleErstfreigabeVorlage(eingabe);
  return tiefFrieren({
    format: vorlage.format,
    paragraph: vorlage.paragraph,
    modus: vorlage.vorschauLauf.modus,
    freigabeErteilt: vorlage.vorschauLauf.freigabeErteilt,
    autoNachErstfreigabe: vorlage.vorschauLauf.autoNachErstfreigabe,
    destruktivGesperrt: vorlage.vorschauLauf.destruktivGesperrt,
    resticPruneAutomatisch: vorlage.vorschauLauf.resticPruneAutomatisch,
    erstelltAm: vorlage.erstelltAm,
    betroffeneDatenklassenAnzahl: vorlage.betroffeneDatenklassen.length,
    zurLoeschungFaellig: vorlage.anzahlenZurLoeschung.gesamt,
    zurAnonymisierungFaellig: vorlage.anzahlenZurAnonymisierung.personen,
    zurueckgehaltenGesamt: vorlage.gesperrteDatenUndGruende.regelVorlaeufigZurueckgehalten,
    gesperrtGesamt: vorlage.gesperrteDatenUndGruende.sperrenGesamt,
    sicherungenGesamt: vorlage.sicherungenUebersicht.gesamt,
    sicherungenFaellig: vorlage.sicherungenUebersicht.faellig,
    sicherungenAelterAls30Tage: vorlage.sicherungenUebersicht.aelterAls30Tage,
    sicherungenAelterAls90Tage: vorlage.sicherungenUebersicht.aelterAls90Tage,
    sicherungenOhneAlter: vorlage.sicherungenUebersicht.ohneAlter,
    verbleibendeWiederherstellungspunkte: vorlage.verbleibendeWiederherstellungspunkte,
    letzteVerwendbareGesichert: vorlage.sicherungenUebersicht.letzteVerwendbareGesichert,
    alterWarnung: vorlage.sicherungenUebersicht.alterWarnung,
    offenePflichtnachweiseAnzahl: vorlage.offenePflichtnachweise.length,
    demoAltDatenFaellig: vorlage.anzahlenZurLoeschung.demoAltDaten,
    demoAltDatenGeloescht: 0,
  });
}
