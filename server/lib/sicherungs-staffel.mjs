/* ==========================================================================
   SICHERUNGSSTAFFEL — Variante 1, OP-10-Faktenmodell, Auslaufzeit & Alarme
   (Betreiberentscheidung 01.01.2027 — S-9 Block 6.1, 6.2, 6.3, 6.4)

   Reines Modul ohne `node:*`-Abhängigkeiten.

   Wichtige Grenze (OP-10):
   Solange die Anbieterfragen Q4 und Q5 zu Acronis/IONOS offen sind, darf
   KEINE endgültige Endlöschfrist (14/28/60 Tage) als belegt zugesagt werden.
   Die Speicherregion lautet ausschließlich „Europa“ mit den technischen
   Kennungen BER1-ARP-01 und FRA2 — ohne unbelegte Stadtzuordnung.
   ========================================================================== */

const TAG_MS = 24 * 60 * 60 * 1000;
const STUNDE_MS = 60 * 60 * 1000;

/** Sicherheitsaufschlag für Sperrmerker über die belegte Auslaufzeit hinaus (Block 6.3). */
export const SICHERHEITSPUFFER_TAGE = 30;

/** Mindestaufbewahrung für Vollzugsnachweise (mit Erforderlichkeitsprüfung). */
export const VOLLZUGSNACHWEIS_JAHRE = 3;

export const VOLLZUGSNACHWEIS_REGEL = Object.freeze({
  jahre: VOLLZUGSNACHWEIS_JAHRE,
  erforderlichkeitsPruefung: true,
  hinweis: "Vollzugsnachweise werden 3 Jahre aufbewahrt und vor Ablauf oder Verlängerung auf Erforderlichkeit geprüft.",
});

/**
 * OP-09-Nebenablagen, die bei Wiederherstellung und Bereinigung geschützt werden.
 * Einzige Quelle für loeschbuch.mjs, widerrufbuch.mjs und sicherungen.mjs.
 */
export const RESTORE_NEBENABLAGEN = Object.freeze([
  "sla:vertrag:*",
  "preiswiedervorlage:*",
  "vertragsbenachr:*",
  "s9:*",
  "s9kontakt:*",
  "vorfallinformation:*",
  "vertragsalarm:*",
  "ki:pilot:*",
]);

/**
 * Block 6.1 — Obergrenzen der Sicherungsstaffel Variante 1 (Betreiberentscheidung 01.01.2027).
 * Angaben in Tagen (Ausnahme: `restoreTempStunden` in Stunden; `restoreTemp: 1` entspricht 24 h).
 * `inAppMaxNeueste` (20) umgeht die 30-Tage-Grenze niemals — einzige Ausnahme ist der Schutz
 * der letzten nachweislich brauchbaren Sicherung mit Alarm.
 */
export const SICHERUNGS_STAFFEL_VARIANTE_1 = Object.freeze({
  id: "variante1",
  stand: "2027-01-01",
  inApp: 30,
  inAppMaxNeueste: 20,
  datenschutzVorlauf: 7,
  resticTaeglich: 14,
  resticWoechentlich: 18,
  resticMonatlich: 0,
  objektversionenAlt: 5,
  lokaleServerkopien: 7,
  rueckwegkopien: 14,
  restoreTemp: 1,
  restoreTempStunden: 24,
  gesamtzielNachLoeschungTage: 60,
  letzteBrauchbareSicherungSchuetzen: true,
  ausnahmeNurMitAlarm: true,
  hinweisS2: "Restic-Staffel Variante 1 (0 monatliche Kundensnapshots) greift erst nach ausdrücklicher S-2-Erstfreigabe.",
});

/** Opt-in-Optionen für `restic forget` in Staffel Variante 1 (0 Monatssnapshots). */
export const RESTIC_STAFFEL_VARIANTE_1_OPTIONEN = Object.freeze([
  "--keep-daily",
  String(SICHERUNGS_STAFFEL_VARIANTE_1.resticTaeglich),
  "--keep-within-weekly",
  `${SICHERUNGS_STAFFEL_VARIANTE_1.resticWoechentlich}d`,
]);

/**
 * Block 6.2 — Faktisches Acronis/IONOS-Modell (OP-10).
 * Bewusst OHNE unbelegte Endlöschzusage und OHNE unbelegte Stadtzuordnung.
 */
export const ACRONIS_IONOS_OP10 = Object.freeze({
  quelle: "OP-10",
  versionen: 14,
  unveraenderlichTage: 14,
  modus: "governance",
  speicherRegion: "Europa",
  kennungen: Object.freeze(["BER1-ARP-01", "FRA2"]),
  maxEndloeschungBelegt: false,
  offeneFragen: Object.freeze(["Q4", "Q5"]),
  darfEndloeschfristZusagen: false,
  standortHinweis: "Speicherregion Europa (technische Kennungen BER1-ARP-01, FRA2); keine unbelegte Stadtzuordnung.",
  hinweis: "Endgültige Endlöschfrist (14/28/60 Tage) ist nicht belegt, solange OP-10 Q4 und Q5 offen sind.",
});

const KATEGORIE_GRENZEN = Object.freeze({
  inApp: Object.freeze({ einheit: "tage", max: SICHERUNGS_STAFFEL_VARIANTE_1.inApp }),
  datenschutzVorlauf: Object.freeze({ einheit: "tage", max: SICHERUNGS_STAFFEL_VARIANTE_1.datenschutzVorlauf }),
  resticTaeglich: Object.freeze({ einheit: "tage", max: SICHERUNGS_STAFFEL_VARIANTE_1.resticTaeglich }),
  resticWoechentlich: Object.freeze({ einheit: "tage", max: SICHERUNGS_STAFFEL_VARIANTE_1.resticWoechentlich }),
  resticMonatlich: Object.freeze({ einheit: "tage", max: SICHERUNGS_STAFFEL_VARIANTE_1.resticMonatlich }),
  objektversionenAlt: Object.freeze({ einheit: "tage", max: SICHERUNGS_STAFFEL_VARIANTE_1.objektversionenAlt }),
  lokaleServerkopien: Object.freeze({ einheit: "tage", max: SICHERUNGS_STAFFEL_VARIANTE_1.lokaleServerkopien }),
  rueckwegkopien: Object.freeze({ einheit: "tage", max: SICHERUNGS_STAFFEL_VARIANTE_1.rueckwegkopien }),
  restoreTemp: Object.freeze({ einheit: "stunden", max: SICHERUNGS_STAFFEL_VARIANTE_1.restoreTempStunden }),
});

/**
 * Prüft eine optionale nicht-negative endliche Zahl; undefined/null → 0.
 * @param {any} wert
 * @param {string} feld
 * @param {string[]} fehler
 * @returns {number}
 */
function dauerZahl(wert, feld, fehler) {
  if (wert === undefined || wert === null) return 0;
  if (typeof wert !== "number" || !Number.isFinite(wert) || wert < 0) {
    fehler.push(`Ungültige Dauer für ${feld} (erwartet endliche Zahl ≥ 0).`);
    return 0;
  }
  return wert;
}

/**
 * Mindestdauer für Sperrmerker (Block 6.3): belegte Auslaufzeit + 30 Tage Sicherheitspuffer.
 * Fail-closed: Bei fehlender, nicht-endlicher oder negativer Auslaufzeit wird `null` geliefert.
 * @param {number|null|undefined} belegteAuslaufTage
 * @returns {number|null}
 */
export function sperrmerkerMindestTage(belegteAuslaufTage) {
  if (typeof belegteAuslaufTage !== "number" || !Number.isFinite(belegteAuslaufTage) || belegteAuslaufTage < 0) {
    return null;
  }
  return Math.ceil(belegteAuslaufTage) + SICHERHEITSPUFFER_TAGE;
}

/**
 * Berechnet die effektive Auslaufzeit verschachtelter Sicherungsketten
 * (Laufintervall, Rotationsverzug, Objektversionen, Rückweg-/Lokalkopien, Acronis-Unveränderlichkeit/Replikate).
 *
 * Ehrlichkeitsregel (OP-10):
 * - Ist Acronis in einer Kette aktiv und `acronisBestaetigt !== true`, bleibt `offenDurchExterne: true`,
 *   `belegteMaxTage: null` und `darfEndloeschfristZusagen: false`.
 * - Auch bei einer hypothetischen Modellrechnung mit `acronisBestaetigt: true` bleiben im faktischen
 *   OP-10-Status Q4 und Q5 offen (`darfEndloeschfristZusagen: false`, `acronisAnnahme: true`).
 *
 * @param {{ ketten?: Array<Record<string, any>>, acronisBestaetigt?: boolean }} [eingabe]
 */
export function berechneEffektiveAuslaufzeit({ ketten = [], acronisBestaetigt = false } = {}) {
  const fehler = [];
  if (!Array.isArray(ketten) || ketten.length === 0) {
    fehler.push("Keine Sicherungskette angegeben — effektive Auslaufzeit ist nicht belegbar.");
    return {
      belegteMaxTage: null,
      belegteInterneMaxTage: null,
      mindestBekannteTage: null,
      offenDurchExterne: true,
      acronisAktiv: false,
      acronisAnnahme: false,
      imGesamtziel: false,
      gesamtzielTage: SICHERUNGS_STAFFEL_VARIANTE_1.gesamtzielNachLoeschungTage,
      sperrmerkerMindestTage: null,
      darfEndloeschfristZusagen: false,
      offeneFragen: [...ACRONIS_IONOS_OP10.offeneFragen],
      fehler,
      kettenDetails: [],
    };
  }

  let maxIntern = 0;
  let maxBekannt = 0;
  let hatAcronis = false;
  let offenDurchExterne = false;
  let acronisAnnahme = false;
  const kettenDetails = [];

  for (let i = 0; i < ketten.length; i += 1) {
    const k = ketten[i];
    if (!k || typeof k !== "object" || Array.isArray(k)) {
      fehler.push(`Sicherungskette ${i + 1} ist ungültig.`);
      offenDurchExterne = true;
      continue;
    }
    const name = typeof k.name === "string" && k.name.trim() ? k.name.trim() : `kette-${i + 1}`;
    const ketteFehler = [];
    const inAppTage = dauerZahl(k.inAppTage, `${name}.inAppTage`, ketteFehler);
    const laufIntervallTage = dauerZahl(k.laufIntervallTage, `${name}.laufIntervallTage`, ketteFehler);
    const rotationsVerzugTage = dauerZahl(k.rotationsVerzugTage, `${name}.rotationsVerzugTage`, ketteFehler);
    const resticTage = dauerZahl(k.resticTage, `${name}.resticTage`, ketteFehler);
    const objektversionenTage = dauerZahl(k.objektversionenTage, `${name}.objektversionenTage`, ketteFehler);
    const lokaleServerkopienTage = dauerZahl(k.lokaleServerkopienTage, `${name}.lokaleServerkopienTage`, ketteFehler);
    const rueckwegkopienTage = dauerZahl(k.rueckwegkopienTage, `${name}.rueckwegkopienTage`, ketteFehler);
    const restoreTempTage = dauerZahl(k.restoreTempTage, `${name}.restoreTempTage`, ketteFehler);
    const ketteAcronis = k.acronisAktiv === true;
    const acronisTage = ketteAcronis
      ? dauerZahl(
        k.acronisTage !== undefined ? k.acronisTage : ACRONIS_IONOS_OP10.unveraenderlichTage,
        `${name}.acronisTage`,
        ketteFehler,
      )
      : 0;
    const acronisReplikatTage = ketteAcronis
      ? dauerZahl(k.acronisReplikatTage, `${name}.acronisReplikatTage`, ketteFehler)
      : 0;

    if (ketteFehler.length) {
      fehler.push(...ketteFehler);
      offenDurchExterne = true;
    }

    const speicherPfadTage = inAppTage + laufIntervallTage + resticTage + rotationsVerzugTage + objektversionenTage;
    const nebenPfadTage = Math.max(lokaleServerkopienTage, rueckwegkopienTage, restoreTempTage);
    const internTage = Math.max(speicherPfadTage, nebenPfadTage);

    let acronisPfadTage = 0;
    let ketteOffen = false;
    if (ketteAcronis) {
      hatAcronis = true;
      const acronisQuelleTage = k.acronisUmfasstRestic === true
        ? internTage
        : Math.max(inAppTage, lokaleServerkopienTage, rueckwegkopienTage, restoreTempTage) + laufIntervallTage;
      const acronisVerzug = k.acronisUmfasstRestic === true ? 0 : rotationsVerzugTage;
      acronisPfadTage = acronisQuelleTage + acronisVerzug + acronisTage + acronisReplikatTage;
      const bestaetigt = k.acronisBestaetigt === true || (k.acronisBestaetigt !== false && acronisBestaetigt === true);
      if (bestaetigt) {
        acronisAnnahme = true;
      } else {
        ketteOffen = true;
        offenDurchExterne = true;
      }
    }

    const bekanntGesamtTage = Math.max(internTage, acronisPfadTage);
    if (internTage > maxIntern) maxIntern = internTage;
    if (bekanntGesamtTage > maxBekannt) maxBekannt = bekanntGesamtTage;

    kettenDetails.push({
      name,
      speicherPfadTage,
      nebenPfadTage,
      interneTage: internTage,
      acronisAktiv: ketteAcronis,
      acronisPfadTage,
      bekanntGesamtTage,
      offenDurchExterne: ketteOffen,
      ueberGesamtziel: bekanntGesamtTage > SICHERUNGS_STAFFEL_VARIANTE_1.gesamtzielNachLoeschungTage,
    });
  }

  const fehlerfrei = fehler.length === 0;
  const belegteMaxTage = fehlerfrei && !offenDurchExterne ? maxBekannt : null;
  const belegteInterneMaxTage = fehlerfrei ? maxIntern : null;
  const gesamtzielTage = SICHERUNGS_STAFFEL_VARIANTE_1.gesamtzielNachLoeschungTage;
  const imGesamtziel = belegteMaxTage !== null && belegteMaxTage <= gesamtzielTage;
  const darfEndloeschfristZusagen = fehlerfrei
    && !offenDurchExterne
    && !hatAcronis
    && belegteMaxTage !== null
    && belegteMaxTage <= gesamtzielTage;

  return {
    belegteMaxTage,
    belegteInterneMaxTage,
    mindestBekannteTage: fehlerfrei ? maxBekannt : null,
    offenDurchExterne: !fehlerfrei || offenDurchExterne,
    acronisAktiv: hatAcronis,
    acronisAnnahme,
    imGesamtziel,
    gesamtzielTage,
    sperrmerkerMindestTage: belegteMaxTage !== null ? sperrmerkerMindestTage(belegteMaxTage) : null,
    darfEndloeschfristZusagen,
    offeneFragen: hatAcronis ? [...ACRONIS_IONOS_OP10.offeneFragen] : [],
    fehler,
    kettenDetails,
    ...(hatAcronis
      ? {
        hinweis: offenDurchExterne
          ? ACRONIS_IONOS_OP10.hinweis
          : "Modellannahme mit acronisBestaetigt=true — im aktuellen OP-10-Faktenstand bleiben Q4 und Q5 offen.",
      }
      : {}),
  };
}

/**
 * Prüft Sicherungseinträge gegen die Obergrenzen von Variante 1 und liefert
 * Betreiber-Alarme ohne personenbezogene Daten oder Geheimnisse.
 *
 * Ein Eintrag darf folgende Felder tragen:
 * `{ kategorie, erstelltAm, letzteBrauchbare?, fehlgeschlagen?, status? }`
 *
 * @param {Array<Record<string, any>>} eintraege
 * @param {string|Date} [jetztIso]
 */
export function bewerteSicherungsAlter(eintraege, jetztIso = new Date().toISOString()) {
  const jetztMs = jetztIso instanceof Date ? jetztIso.getTime() : Date.parse(String(jetztIso || ""));
  const verstoesse = [];
  const geschuetzteAusnahmen = [];
  const alarme = [];

  if (!Number.isFinite(jetztMs)) {
    alarme.push({
      code: "zeitbasis_ungueltig",
      schwere: "kritisch",
      kategorie: "system",
      meldung: "Bewertungszeitpunkt ist ungültig — Sicherungsalter nicht prüfbar.",
    });
    return {
      ok: false,
      geprueftAm: null,
      verstoesse: [{ code: "zeitbasis_ungueltig", kategorie: "system", darfLoeschen: false }],
      geschuetzteAusnahmen,
      alarme,
      zusammenfassung: { gesamt: Array.isArray(eintraege) ? eintraege.length : 0, verstoesse: 1, kritisch: 1, warnungen: 0, geschuetzt: 0 },
    };
  }

  const geprueftAm = new Date(jetztMs).toISOString();
  if (!Array.isArray(eintraege)) {
    alarme.push({
      code: "eingabe_ungueltig",
      schwere: "kritisch",
      kategorie: "system",
      meldung: "Sicherungsliste ist ungültig — Prüfung fehlgeschlagen.",
    });
    return {
      ok: false,
      geprueftAm,
      verstoesse: [{ code: "eingabe_ungueltig", kategorie: "system", darfLoeschen: false }],
      geschuetzteAusnahmen,
      alarme,
      zusammenfassung: { gesamt: 0, verstoesse: 1, kritisch: 1, warnungen: 0, geschuetzt: 0 },
    };
  }

  const inAppEintraege = [];
  for (let i = 0; i < eintraege.length; i += 1) {
    const e = eintraege[i];
    if (!e || typeof e !== "object" || Array.isArray(e)) {
      verstoesse.push({ index: i, kategorie: "unbekannt", code: "eintrag_ungueltig", darfLoeschen: false });
      alarme.push({
        code: "eintrag_ungueltig",
        schwere: "kritisch",
        kategorie: "unbekannt",
        meldung: "Ungültiger Sicherungseintrag erkannt.",
      });
      continue;
    }

    const kategorie = typeof e.kategorie === "string" ? e.kategorie : "unbekannt";
    const regel = Object.hasOwn(KATEGORIE_GRENZEN, kategorie) ? KATEGORIE_GRENZEN[kategorie] : null;
    const fehlgeschlagen = e.fehlgeschlagen === true || e.status === "fehler";

    if (fehlgeschlagen) {
      alarme.push({
        code: "sicherung_fehlgeschlagen",
        schwere: "kritisch",
        kategorie,
        meldung: `Fehlgeschlagene Sicherung in Kategorie „${kategorie}“ erfordert Betreiberprüfung.`,
      });
    }

    if (!regel) {
      verstoesse.push({ index: i, kategorie, code: "kategorie_unbekannt", darfLoeschen: false });
      alarme.push({
        code: "kategorie_unbekannt",
        schwere: "warnung",
        kategorie,
        meldung: `Unbekannte Sicherungskategorie „${kategorie}“ — Obergrenze nicht prüfbar.`,
      });
      continue;
    }

    const erstelltMs = Date.parse(String(e.erstelltAm || ""));
    if (!Number.isFinite(erstelltMs) || erstelltMs > jetztMs + STUNDE_MS) {
      verstoesse.push({ index: i, kategorie, code: "zeitstempel_ungueltig", darfLoeschen: false });
      alarme.push({
        code: "zeitstempel_ungueltig",
        schwere: "warnung",
        kategorie,
        meldung: `Ungültiger Zeitstempel in Kategorie „${kategorie}“ — Alter nicht prüfbar.`,
      });
      continue;
    }

    const alterMs = Math.max(0, jetztMs - erstelltMs);
    const alterWert = regel.einheit === "stunden" ? alterMs / STUNDE_MS : alterMs / TAG_MS;
    const gerundet = Math.round(alterWert * 100) / 100;
    const istLetzteBrauchbare = e.letzteBrauchbare === true;

    if (kategorie === "inApp" && !fehlgeschlagen) {
      inAppEintraege.push({ index: i, erstelltMs, alterTage: gerundet, istLetzteBrauchbare });
    }

    const ueberschritten = kategorie === "resticMonatlich" ? true : alterWert > regel.max;
    if (!ueberschritten) continue;

    if (istLetzteBrauchbare) {
      const eintragAusnahme = {
        index: i,
        kategorie,
        code: "letzte_brauchbare_ueberaltert",
        ...(regel.einheit === "stunden" ? { alterStunden: gerundet, grenzeStunden: regel.max } : { alterTage: gerundet, grenzeTage: regel.max }),
        ausnahme: "letzte_brauchbare_sicherung",
        darfLoeschen: false,
      };
      verstoesse.push(eintragAusnahme);
      geschuetzteAusnahmen.push(eintragAusnahme);
      alarme.push({
        code: "letzte_brauchbare_ueberaltert",
        schwere: "kritisch",
        kategorie,
        ...(regel.einheit === "stunden" ? { alterStunden: gerundet, grenzeStunden: regel.max } : { alterTage: gerundet, grenzeTage: regel.max }),
        ausnahme: "letzte_brauchbare_sicherung",
        meldung: `Letzte brauchbare Sicherung in „${kategorie}“ überschreitet die Obergrenze (${gerundet} ${regel.einheit === "stunden" ? "h" : "d"} > ${regel.max} ${regel.einheit === "stunden" ? "h" : "d"}) — bleibt geschützt bis eine neue gültige Sicherung vorliegt.`,
      });
    } else {
      const code = kategorie === "resticMonatlich" ? "monatssicherung_unzulaessig" : "ablauf_ueberschritten";
      verstoesse.push({
        index: i,
        kategorie,
        code,
        ...(regel.einheit === "stunden" ? { alterStunden: gerundet, grenzeStunden: regel.max } : { alterTage: gerundet, grenzeTage: regel.max }),
        darfLoeschen: true,
      });
      alarme.push({
        code,
        schwere: kategorie === "resticMonatlich" ? "kritisch" : "warnung",
        kategorie,
        ...(regel.einheit === "stunden" ? { alterStunden: gerundet, grenzeStunden: regel.max } : { alterTage: gerundet, grenzeTage: regel.max }),
        meldung: kategorie === "resticMonatlich"
          ? "Monatliche Kundensicherung ist nach S-2-Freigabe in Variante 1 nicht zulässig (Obergrenze 0)."
          : `Obergrenze in Kategorie „${kategorie}“ überschritten (${gerundet} ${regel.einheit === "stunden" ? "h" : "d"} > ${regel.max} ${regel.einheit === "stunden" ? "h" : "d"}).`,
      });
    }
  }

  /* In-App: höchstens 20 neueste (und niemals über 30 Tage hinaus). */
  if (inAppEintraege.length > SICHERUNGS_STAFFEL_VARIANTE_1.inAppMaxNeueste) {
    const ueberzaehlig = inAppEintraege.length - SICHERUNGS_STAFFEL_VARIANTE_1.inAppMaxNeueste;
    verstoesse.push({
      kategorie: "inApp",
      code: "in_app_anzahl_ueberschritten",
      anzahl: inAppEintraege.length,
      grenze: SICHERUNGS_STAFFEL_VARIANTE_1.inAppMaxNeueste,
      ueberzaehlig,
      darfLoeschen: false,
    });
    alarme.push({
      code: "in_app_anzahl_ueberschritten",
      schwere: "warnung",
      kategorie: "inApp",
      anzahl: inAppEintraege.length,
      grenze: SICHERUNGS_STAFFEL_VARIANTE_1.inAppMaxNeueste,
      meldung: `In-App-Sicherungen überschreiten die Höchstzahl (${inAppEintraege.length} > ${SICHERUNGS_STAFFEL_VARIANTE_1.inAppMaxNeueste}; zusätzlich gilt max. ${SICHERUNGS_STAFFEL_VARIANTE_1.inApp} Tage).`,
    });
  }

  const kritisch = alarme.filter((a) => a.schwere === "kritisch").length;
  const warnungen = alarme.filter((a) => a.schwere === "warnung").length;
  return {
    ok: verstoesse.length === 0 && kritisch === 0,
    geprueftAm,
    verstoesse,
    geschuetzteAusnahmen,
    alarme,
    zusammenfassung: {
      gesamt: eintraege.length,
      verstoesse: verstoesse.length,
      kritisch,
      warnungen,
      geschuetzt: geschuetzteAusnahmen.length,
    },
  };
}
