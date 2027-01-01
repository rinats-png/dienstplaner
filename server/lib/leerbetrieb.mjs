/* ==========================================================================
   LEERER BETRIEB

   Der Selbststart legte bisher nur Zugänge an, keinen Bestand. Beim ersten
   Öffnen fand die Anwendung nichts vor und erzeugte ihre Beispieldaten —
   drei erfundene Betriebe. Wer „Pflegeheim Sonnenhof" eingab und sich
   anmeldete, landete in der „Nordwacht Sicherheitsdienste GmbH" mit
   erfundenem Wachpersonal. Nachgestellt und bestätigt.

   Der eingegebene Name und die gewählte Branche verschwanden dabei
   vollständig, und es widersprach dem eigenen Versprechen: „Der Betrieb ist
   vollständig leer — keine erfundenen Namen, keine Beispiel-Dienstpläne."

   Diese Datei baut, was dort stehen sollte: ein Betrieb mit dem echten
   Namen, dem passenden Branchenpaket, drei Dienstarten und den gesetzlichen
   Grundwerten. Kein Personal, kein Plan, kein Antrag.
   ========================================================================== */

import { MATRIX } from "./rechte.mjs";
import { s34aBranche, s34aEinrichten } from "./s34a.mjs";
import { brancheVon, einheitLabel, qualifikationenFuer, dienstartenFuer, quoteFuer, paketFuer }
  from "./branchen.mjs";
import { paketFuerNeubuchung } from "./paketstand.mjs";
import { montagDerWoche, betriebstag } from "./betriebszeit.mjs";
import { AKTUELLE_PREISVERSION } from "./preise.mjs";

/* Muss zu VERSION in src/migration.js passen. Weicht es ab, zieht die
   Migration den Bestand beim ersten Öffnen hoch — unschön, aber harmlos. */
export const VERSION = 9;

/* Einheitsbezeichnung, Dienstarten, Fachkraftquote und
   Qualifikationskatalog stehen seit September 2026 gesammelt in
   branchen.mjs — eine Branche ist dort ein Datensatz, keine über drei
   Dateien verteilte Tabelle. Die Oberfläche liest dieselbe Quelle. */

/** Montag der laufenden Woche — Ankerpunkt für die Schichtfolge. Gerechnet auf dem betrieblichen
 *  Kalendertag (Europe/Berlin), nicht in der Prozesszeitzone: Bis WP-ZEIT bestimmte die Ortszeit den
 *  Wochentag, ausgegeben wurde aber das UTC-Datum — östlich von UTC kurz nach Mitternacht der Sonntag
 *  davor, in UTC zwischen 00:00 und 01:00/02:00 Berlin am Montag noch der Montag der Vorwoche. */
export function ankerMontag(jetzt) {
  return montagDerWoche(jetzt);
}

/**
 * Baut einen leeren, aber benutzbaren Betrieb.
 *
 * @param {object} o
 * @param {string} o.name      Betriebsname, wie eingegeben
 * @param {string} o.branche   pflege | klinik | sicherheit | industrie | sonstige
 * @param {string} [o.email]   Kontaktadresse aus dem Selbststart
 * @param {string} [o.land]    Bundesland-Kürzel für die Feiertage
 * @param {string} [o.raum]    Raumname, wird zur Betriebskennung
 * @param {string} [o.laeuftAb] Ende des Testzeitraums
 * @param {string} [o.tarif]    Optionale Tarifkennung (Standard: "pro")
 * @param {boolean} [o.selbstAngelegt] nur der Selbstanlegeweg (/starten,
 *   Registrierung: provisionierung.mjs testbetriebAnlegen) setzt true. Betreiber-
 *   Vorlagen „leer“/„test“ nicht — sonst gälte ein vom Betreiber eingerichteter Kundenbetrieb als Testraum
 *   und bekäme keine Mail (SI-P3, lib/testraum.mjs).
 */
export function baueLeerenBetrieb({ name, branche, email, land, raum, laeuftAb, selbstAngelegt = false, tarif = "pro" }) {
  const jetzt = new Date();
  const profil = brancheVon(branche);
  const br = profil.id;
  const label = einheitLabel(br);
  const mandantId = raum || `m-${jetzt.getTime()}`;
  const mitgenommenesPaket = paketFuerNeubuchung(paketFuer(br));

  const einheiten = [{
    id: "e1",
    name: `${label} 1`,
    farbe: "#1D4ED8",
    versatz: 0,
    pool: false,
    standortId: "st1",
  }];

  const mandant = {
    id: mandantId,
    name: String(name).trim(),
    branche: br,
    einheitLabel: label,
    bundesland: land || "HE",
    tarif,
    /* Preisversion (W14 M-2): neuer Vertrag, aktuelle Version, keine Wechsel. */
    preisversion: AKTUELLE_PREISVERSION,
    preisversionZustimmungen: [],
    ...(mitgenommenesPaket ? { pakete: [mitgenommenesPaket] } : {}),
    status: "test",
    seit: betriebstag(jetzt),
    stichtag: laeuftAb ? String(laeuftAb).slice(0, 10) : null,
    kontakt: email ? String(email).trim() : "",
    anschrift: "",
    anker: ankerMontag(jetzt),
    zyklus: { wochen: 3, tage: new Array(21).fill("-"), vorlage: null },
    /* Leer heißt leer: keine Person, kein Dienst im Zyklus, kein Antrag. */
    personen: [],
    abwesenheiten: [],
    abweichungen: {},
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
    freigaben: {},
    einspruenge: [],
    kompetenzen: [],
    /* Belegung je Einheit, Tag und Schicht — Grundlage der PpUGV-Prüfung. */
    belegung: {},
    /* Vorbehaltene Tätigkeiten — § 4 PflBG und dergleichen. */
    aufgaben: [],
    /* Lenk- und Ruhezeiten des Fahrpersonals, aus dem Kontrollgerät. */
    fahrzeiten: {},
    unterschreitungen: [],
    bestaetigungen: [],
    dienstbuch: [],
    erfassung: {},
    einstempeln: {},
    urlaubsrunde: null,
    zuschlaege: [
      { id: "z1", name: "Nachtarbeit", art: "nacht", prozent: 25, aktiv: true },
      { id: "z2", name: "Sonntagsarbeit", art: "sonntag", prozent: 50, aktiv: true },
      { id: "z3", name: "Feiertagsarbeit", art: "feiertag", prozent: 125, aktiv: true },
    ],
    /* bundesland wie in der Oberfläche; land bleibt für ältere Leser. Keine
       Koordinaten — die trägt die Leitung ein (Geo V1). */
    standorte: [{ id: "st1", name: `${String(name).trim()}`, bundesland: land || "HE", land: land || "HE",
      lat: undefined, lon: undefined, radius: 200 }],
    einheiten,

    /* Die Rechtematrix fehlte hier — und damit jedem selbst angelegten
       Betrieb. Die Betriebsansicht liest m.matrix[rolle] ungeprüft und
       stürzte ab, sobald jemand sie öffnete: „Cannot read properties of
       undefined (reading 'leitung')". Der Server war davon nicht betroffen,
       er hat seine eigene Matrix — aber die halbe Verwaltung war
       unerreichbar. */
    matrix: JSON.parse(JSON.stringify(MATRIX)),

    dienstarten: dienstartenFuer(br).map((d) => ({ ...d,
      faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false,
      mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} })),
    qualifikationen: qualifikationenFuer(br),

    /* Gesetzliche Grundwerte. Bewusst die Mindestanforderungen des
       Arbeitszeitgesetzes, damit die Prüfung von Anfang an etwas prüft. */
    einstellungen: {
      /* Geo-Prüfung beim Stempeln: Vorgabe aus (E7); einschalten nur die Leitung. */
      geoPruefung: false,
      /* Planfreigabe (WP-23): Beschäftigte sehen Entwürfe nicht. Neue Betriebe starten mit
         der Pflicht; bestehende ohne Freigabe behalten das alte Verhalten (planfreigabe.mjs). */
      planFreigabePflicht: true,
      wochenstunden: 40,
      /* Dieselbe Größe unter zwei Namen: Die Oberfläche liest fast überall
         sollWochenstunden, angelegt wurde nur wochenstunden. Folge: Das Feld
         „Vertragliche Wochenarbeitszeit" blieb leer, und jeder Vergleich fiel
         auf die eingebaute Vierzig zurück — auch bei einem Betrieb, der auf
         38,5 stand. Beide werden geschrieben und gemeinsam gepflegt. */
      sollWochenstunden: 40,
      /* Ohne Obergrenze prüft die Urlaubsregel nichts: `n > undefined` ist
         immer falsch. Zwei gleichzeitige Urlaube je Einheit sind ein
         brauchbarer Startwert. */
      maxUrlaubJeEinheit: 2,
      ausgleichGrenze: 40,
      ausgleichFristMonate: 6,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      urlaubsanspruch: 30,
      /* § 3 ArbZG: acht Stunden im Durchschnitt von vierundzwanzig Wochen. */
      ausgleichWochen: 24,
      maxTagesstunden: 10,
      pausen: { ab6h: 30, ab9h: 45 },
      quote: quoteFuer(br),
      /* G9: ein Paket ohne nutzbare Funktion wird nicht automatisch zugebucht
         (kein Preis für Unfertiges). Bestehende Betriebe behalten ihre Buchung. */
      pakete: mitgenommenesPaket ? [mitgenommenesPaket] : [],
    },

    /* Aufbewahrung — siehe src/migration.js, Stufe 5 → 6. */
    aufbewahrung: {
      plandatenMonate: 24,
      stammdatenMonate: 6,
      gruendeMonate: 3,
      zuletztGeraeumt: null,
    },

    selbstAngelegt: selbstAngelegt === true,
    laeuftAb: laeuftAb || null,
  };

  return {
    version: VERSION,
    stand: 0,
    /* Keine Tarifliste, keine Rechnungen, keine Betreiberangaben: Die
       gehören dem Betreiber und werden für Kunden ohnehin gefiltert. */
    tarife: [],
    rechnungen: [],
    protokoll: [],
    /* § 34a GewO (Betreiberentscheidung 12.12.2026): neue Sicherheitsbetriebe prüfen Bewachungsaufgaben verbindlich. */
    mandanten: [s34aBranche(br) ? s34aEinrichten(mandant, { seit: betriebstag(jetzt), von: "anlage" }) : mandant],
    /* Ohne Sitzung landet der Zugang auf der Rollenauswahl; die Anmeldung
       setzt sie anhand der Rolle im Zugangscode. */
    session: null,
  };
}
