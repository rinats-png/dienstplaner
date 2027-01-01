/* ==========================================================================
   IMP-4 — Ablauf des Dateiimports in der Oberfläche (reine Logik, ohne React)

   Schritte: wahl → pruefen (Spalten, Dublettenwahl) → vorschau → fertig.
   Die Regeln des Servers (IMP-3) sind maßgeblich; diese Datei erzwingt sie
   zusätzlich in der Oberfläche, damit die Person nie etwas anbieten sieht,
   das der Server ablehnen würde:

     - Keine automatische Überschreibung: Vorgabe ist nie „aktualisieren“;
       „aktualisieren“ gilt nur mit ausdrücklicher Bestätigung je Datensatz.
     - Dublettenvorschlag nur bei fehlender Personalnummer und nie nur über den
       Namen zum Überschreiben: bei Namenstreffer ist „aktualisieren“ nie wählbar.
     - Bei Personalnummer-Treffer ist „neu“ nicht wählbar (mandantenintern eindeutig).
     - Jede Änderung nach der Vorschau macht sie ungültig; die Übernahme braucht
       die Vorschau, ihren Bestätigungscode UND das ausdrückliche Häkchen.
     - Doppelklick: Während ein Schritt läuft, wird kein zweiter gestartet.

   Der Server wird nur über die Schnittstelle aus import-schnittstelle.js erreicht.
   ========================================================================== */

export const AKTIONEN = Object.freeze(["neu", "aktualisieren", "ueberspringen", "klaeren"]);
export const AKTION_TEXT = Object.freeze({
  neu: "Als neue Person anlegen",
  aktualisieren: "Bestehende Person aktualisieren",
  ueberspringen: "Überspringen",
  klaeren: "Noch klären (wird nicht übernommen)",
});

const MIT_NUMMER = ["personalnummer", "personalnummer-datei"];

/** Qualifikationen einer neuen Person für Analyse und Vorschau (IMP-5): Name und Kennzeichen, die für die Bestätigung zählen
    (Fachkraft, Nachweis erforderlich, harte Sperre; „neu angelegt“ oder „bestehend“). Leere Liste → „keine“. */
export function qualifikationenText(liste) {
  const l = Array.isArray(liste) ? liste.filter((q) => q && typeof q === "object") : [];
  if (!l.length) return "keine";
  return l.map((q) => {
    const k = [];
    if (q.fachkraft) k.push("Fachkraft");
    if (q.nachweisPflicht) k.push("Nachweis erforderlich");
    if (q.harteSperre) k.push("harte Sperre");
    k.push(q.neu ? "neu angelegt" : "bestehend");
    return `${q.name || "?"} (${k.join(", ")})`;
  }).join("; ");
}
/** Dublette ohne Personalnummer = bloßer Namenshinweis. */
export const istNamensVorschlag = (d) => !!(d && d.dublette && (d.dublette.art === "name" || d.dublette.art === "name-datei"));

/** Erklärung zur Dublette für die Person. Namensfälle sind ausdrücklich nur ein Vorschlag. */
export function dublettenText(d) {
  const a = d && d.dublette && d.dublette.art;
  if (a === "personalnummer") return "Diese Personalnummer gibt es im Betrieb bereits. Die Nummer ist im Betrieb eindeutig.";
  if (a === "personalnummer-datei") return "Diese Personalnummer steht in der Datei mehrfach.";
  if (a === "personalnummer-mehrdeutig") return "Diese Personalnummer ist im Betrieb mehrfach vergeben. Bitte zuerst im Personalbestand klären.";
  if (a === "personalnummer-aehnlich") return "Diese Personalnummer ähnelt einer vorhandenen Nummer (z. B. führende Nullen oder Trennzeichen). Bitte prüfen.";
  if (a === "personalnummer-ocr") return "Diese Personalnummer ähnelt einer anderen Nummer (mögliche Verwechslung O/0 oder I/1). Bitte prüfen.";
  if (a === "name") return "Vorschlag: Eine Person mit gleichem Vor- und Nachnamen gibt es schon. Ohne Personalnummer wird nichts zusammengeführt; bitte selbst prüfen.";
  if (a === "name-mehrdeutig") return "Vorschlag: Mehrere Personen im Betrieb tragen denselben Vor- und Nachnamen. Ohne eindeutige Personalnummer wird nichts zusammengeführt; bitte selbst prüfen.";
  if (a === "name-datei") return "Vorschlag: Gleicher Vor- und Nachname steht in der Datei mehrfach. Bitte selbst prüfen.";
  return "";
}

/** Welche Aktionen die Person für diesen Datensatz wählen darf (Server-Liste, zusätzlich gehärtet). */
export function aktionenFuer(d) {
  if (!d || !Array.isArray(d.erlaubt)) return ["ueberspringen"];
  const hatFehler = Array.isArray(d.fehler) && d.fehler.length > 0;
  const art = d.dublette && d.dublette.art;
  return AKTIONEN.filter((a) => d.erlaubt.includes(a))
    .filter((a) => !(a === "aktualisieren" && (hatFehler || art !== "personalnummer")))
    .filter((a) => !(a === "neu" && MIT_NUMMER.includes(art)))
    .filter((a) => !(hatFehler && a !== "ueberspringen"));
}

/** Startwerte: die Vorgabe des Servers; nie „aktualisieren“ (kein stilles Überschreiben). */
export function startEntscheidungen(datensaetze) {
  const aus = {};
  for (const d of datensaetze || []) {
    const erlaubt = aktionenFuer(d);
    const v = d.vorgabe === "aktualisieren" ? "klaeren" : d.vorgabe;
    aus[String(d.datensatz)] = erlaubt.includes(v) ? v : (erlaubt.includes("klaeren") ? "klaeren" : erlaubt[0]);
  }
  return aus;
}

/** Anfrage für /vorschau: Bestätigungen nur für Datensätze, die tatsächlich „aktualisieren“ sind. */
export function vorschauAnfrage({ vorgang, entscheidungen, bestaetigungen, einheitenAnlegen, planRevision, analyseNr, sammelZeilen = [] }) {
  const b = {};
  for (const [nr, aktion] of Object.entries(entscheidungen || {})) if (aktion === "aktualisieren" && bestaetigungen && bestaetigungen[nr] === true) b[nr] = true;
  // Sammelwahl separat senden. Erst die erneute Zuordnung am Server bestätigt diese Zeilen.
  const gemeinsam = sammelZeilen.filter((nr) => b[nr] === true);
  for (const nr of gemeinsam) delete b[nr];
  return { vorgang, entscheidungen: { ...entscheidungen }, bestaetigungen: b, einheitenAnlegen: einheitenAnlegen === true,
    ...(planRevision ? { planRevision } : {}), ...(analyseNr ? { analyseNr } : {}),
    ...(gemeinsam.length ? { sammelZeilen: gemeinsam } : {}) };
}

/** Nur vom Server eindeutig erkannte, einzeln zur Aktualisierung gewählte Personen. */
export function eindeutigeAktualisierungen(z) {
  if (!z.planRevision || !z.analyseNr || z.schritt !== "pruefen" || z.veraltet) return [];
  return z.datensaetze.filter((d) => d.eindeutig === true && d.dublette?.art === "personalnummer"
    && !d.fehler?.length && !d.hinweise?.length && !d.konflikte?.length && aktionenFuer(d).includes("aktualisieren")
    && z.entscheidungen[d.datensatz] === "aktualisieren" && !z.bestaetigungen[d.datensatz]);
}

/** Datensätze, die „aktualisieren“ gewählt haben, aber noch nicht ausdrücklich bestätigt sind. */
export const unbestaetigteAktualisierungen = (entscheidungen, bestaetigungen) =>
  Object.entries(entscheidungen || {}).filter(([nr, a]) => a === "aktualisieren" && !(bestaetigungen && bestaetigungen[nr] === true)).map(([nr]) => Number(nr));

/* P-1 (IMPORT-RESTLISTE-2026-12): Hinweise des Parsers zur Datei (Vertrag §8) als feste Sätze der Oberfläche. Es wird kein Text
   des Servers übernommen: weder Dateiname noch Endung noch Blattname noch Zellinhalt (Datenschutz D4, E-4). Die Bereinigung
   leerer Zeilen/Spalten/Blätter braucht keine Aufmerksamkeit und wird nicht gezeigt; unbekannte Codes ebenfalls nicht. */
const DATEI_HINWEIS_TEXT = {
  ZEICHENSATZ_ERSATZ: "Die Datei ist nicht als UTF-8 gespeichert und wurde als Windows-1252 gelesen. Bitte Umlaute und Sonderzeichen in der Liste prüfen.",
  DATUMSSYSTEM_1904: "Die Datei verwendet das Datumssystem 1904 (ältere Mac-Excel-Dateien). Datumswerte wurden umgerechnet; bitte stichprobenartig prüfen.",
  ENDUNG_ABWEICHEND: "Die Dateiendung passt nicht zum Inhalt; die Datei wurde nach ihrem Inhalt gelesen",
  MAKROS_VERWORFEN: "Die Datei enthält Makros. Sie wurden nicht ausgeführt; nur die Tabellendaten wurden gelesen.",
  EXTERNE_VERWEISE_IGNORIERT: "Verweise auf andere Dateien wurden nicht aufgelöst; es gelten die in der Datei gespeicherten Werte.",
  EINGEBETTETE_OBJEKTE_IGNORIERT: "Eingebettete Objekte in der Datei wurden nicht geöffnet.",
  AUSGEBLENDETES_BLATT: "Die Datei enthält ausgeblendete Tabellenblätter; sie stehen trotzdem zur Auswahl.",
};
const FORMAT_NAME = { csv: "CSV", tsv: "TSV", xlsx: "XLSX", xls: "XLS" };

/** Sätze zu den Datei-Hinweisen (`z.dateiHinweise`), je Code höchstens einmal, in der Reihenfolge des Servers. */
export function dateiHinweiseText(hinweise, format) {
  const aus = [];
  for (const h of Array.isArray(hinweise) ? hinweise : []) {
    const code = h && typeof h === "object" ? h.code : null;
    if (!Object.prototype.hasOwnProperty.call(DATEI_HINWEIS_TEXT, code)) continue;
    let t = DATEI_HINWEIS_TEXT[code];
    if (code === "ENDUNG_ABWEICHEND") t += FORMAT_NAME[format] ? ` (als ${FORMAT_NAME[format]}).` : ".";
    if (!aus.includes(t)) aus.push(t);
  }
  return aus;
}

const FEHLER_TEXT = {
  NETZ: "Keine Verbindung zum Server. Es wurde nichts übernommen.",
  UEBERNAHME_OFFEN: "Keine Antwort vom Server — ob übernommen wurde, ist offen. Bitte noch einmal „Jetzt übernehmen“ wählen: Ein schon übernommener Import wird nicht doppelt angelegt.",
  DATEI_ZU_GROSS: "Die Datei ist zu groß (höchstens 10 MB).",
  ORG_EDIT_FEHLT: "Neue Einheiten, Standorte oder Qualifikationen darf nur die Leitung anlegen. Bitte vorher anlegen lassen oder die Zeile überspringen.",
  KEINE_BERECHTIGUNG: "Den Import dürfen nur Leitung und Planung verwenden.",
  NICHT_ANGEMELDET: "Deine Sitzung ist abgelaufen. Bitte erneut anmelden und den Import neu starten.",
  PFLICHTSPALTE_FEHLT: "Nachname, Vorname und Einheit müssen einer Spalte zugeordnet sein.",
  AKTUALISIERUNG_OHNE_BESTAETIGUNG: "Zum Aktualisieren bitte jede betroffene Person ausdrücklich bestätigen.",
  ENTSCHEIDUNG_UNZULAESSIG: "Diese Wahl ist für den Datensatz nicht zulässig.",
  BEREITS_UEBERNOMMEN: "Dieser Import wurde bereits übernommen.",
  DATEI_BEREITS_UEBERNOMMEN: "Diese Datei wurde in den letzten 30 Tagen schon übernommen.",
  VORSCHAU_VERALTET: "Der Bestand hat sich geändert. Bitte die Vorschau neu erstellen und prüfen.",
  NICHT_GEFUNDEN: "Der Importvorgang ist abgelaufen. Bitte die Datei erneut hochladen.",
  NICHTS_ZU_UEBERNEHMEN: "Es gibt nichts zu übernehmen.",
};
/** Satz für den Bildschirm: bei 503 hat die Server-Antwort (Grund und Hinweis) Vorrang; sonst feste Texte oder Server-Satz. */
export const fehlerText = (r) => {
  if (!r) return "Der Import ist fehlgeschlagen.";
  if (r.status === 503 && r.fehler) return r.fehler;
  return FEHLER_TEXT[r.code] || r.fehler || (r.status === 401 ? FEHLER_TEXT.NICHT_ANGEMELDET : "Der Import ist fehlgeschlagen.");
};

/** Antwort der Übernahme verloren oder ohne Aussage (Netz, Proxy, leerer Rumpf): Der Server kann geschrieben haben. */
export const uebernahmeOffen = (r) => r.code === "NETZ" || r.code === "OHNE_INHALT" || (r.status >= 500 && r.code === "FEHLER");

const anfang = () => ({
  schritt: "wahl", laeuft: false, fehler: null, fehlercode: null,
  vorgang: null, art: "personal", format: null, blaetter: [], blatt: 0, dateiHinweise: [],
  spalten: [], zuordnung: {}, fehlendePflicht: [], datensaetze: [], zaehler: null,
  entscheidungen: {}, bestaetigungen: {}, sammelZeilen: [], planRevision: null, analyseNr: null, veraltet: false, einheitenAnlegen: false,
  vorschau: null, bestaetigungscode: null, bereit: false, bestaetigt: false, ergebnis: null,
  uebernimmt: false, ausgangOffen: false,
});

export function erzeugeAblauf(schnittstelle) {
  let z = anfang();
  let gen = 0;
  const hoerer = new Set();
  const setze = (teil) => { z = { ...z, ...teil }; for (const h of hoerer) h(z); };
  const serverVerwerfen = async (v) => {
    if (!v || typeof schnittstelle.verwerfen !== "function") return;
    try {
      const r = await schnittstelle.verwerfen({ vorgang: v });
      if (r && r.ok === false && r.code !== "NICHT_GEFUNDEN")
        console.warn("Importvorgang konnte nicht verworfen werden (Frist räumt auf).", r.code || r.status || "");
    } catch (e) {
      console.warn("Importvorgang konnte nicht verworfen werden (Frist räumt auf).", (e && e.name) || "");
    }
  };
  /* Ein laufender Schritt sperrt alle anderen (Doppelklick). */
  const exklusiv = async (fn) => {
    if (z.laeuft) return false;
    const g = gen;
    setze({ laeuft: true, fehler: null });
    try { return await fn(g); } finally { if (g === gen) setze({ laeuft: false }); }
  };
  /* Jede inhaltliche Änderung nach der Vorschau macht Vorschau und Bestätigung ungültig. */
  const verwerfeVorschau = () => ({ vorschau: null, bestaetigungscode: null, bereit: false, bestaetigt: false, schritt: z.schritt === "vorschau" ? "pruefen" : z.schritt });

  const standVeraltet = () => setze({ ...verwerfeVorschau(), schritt: "pruefen", veraltet: true,
    entscheidungen: startEntscheidungen(z.datensaetze), bestaetigungen: {}, sammelZeilen: [], planRevision: null, analyseNr: null });

  const analysieren = async (blatt, zuordnung, g = gen) => {
    const r = await schnittstelle.analyse({ vorgang: z.vorgang, blatt, zuordnung });
    if (g !== gen) return false;
    if (!r.ok) {
      setze({ fehler: fehlerText(r), fehlercode: r.code, ...(r.code === "NICHT_GEFUNDEN" ? { ...verwerfeVorschau(), schritt: "wahl", vorgang: null } : {}) });
      return false;
    }
    const d = r.daten;
    setze({ blatt, spalten: d.spalten || [], zuordnung: d.zuordnung || {}, fehlendePflicht: d.fehlendePflicht || [],
      datensaetze: d.datensaetze || [], zaehler: d.zaehler || null, veraltet: false, fehlercode: null, sammelZeilen: [],
      planRevision: d.planRevision || null, analyseNr: d.planRevision ? d.analyseNr || null : null,
      entscheidungen: startEntscheidungen(d.datensaetze), bestaetigungen: {}, ...verwerfeVorschau(), schritt: "pruefen" });
    return true;
  };

  const ablauf = {
    zustand: () => z,
    abonnieren: (f) => { hoerer.add(f); return () => hoerer.delete(f); },

    /** Datei wählen → Upload → Analyse des vorgeschlagenen Blatts. */
    hochladen: (datei, art = "personal") => exklusiv(async (g) => {
      if (!datei) return false;
      const r = await schnittstelle.upload(datei, art);
      if (g !== gen) {
        if (r && r.ok && r.daten && r.daten.vorgang) await serverVerwerfen(r.daten.vorgang);
        return false;
      }
      if (!r.ok) {
        setze({ fehler: fehlerText(r), fehlercode: r.code, ...(r.code === "NICHT_GEFUNDEN" ? { ...verwerfeVorschau(), schritt: "wahl", vorgang: null } : {}) });
        return false;
      }
      const d = r.daten;
      setze({ ...anfang(), laeuft: true, vorgang: d.vorgang, art: d.art, format: d.format, blaetter: d.blaetter || [],
        dateiHinweise: d.hinweise || [] });
      return analysieren(Number.isInteger(d.vorgabeBlatt) ? d.vorgabeBlatt : 0, undefined, g);
    }),

    blattWaehlen: (blatt) => exklusiv((g) => analysieren(blatt, undefined, g)),
    neuPruefen: () => exklusiv((g) => analysieren(z.blatt, z.zuordnung, g)),

    /** Spaltenzuordnung von Hand ändern; leer ("") entfernt die Zuordnung. */
    zuordnen: (feld, index) => exklusiv((g) => {
      const neu = { ...z.zuordnung };
      if (index === "" || index === null || index === undefined) delete neu[feld]; else neu[feld] = Number(index);
      return analysieren(z.blatt, neu, g);
    }),

    /** Eine Wahl je Datensatz; nicht erlaubte Wahlen werden abgelehnt (false). */
    entscheiden: (nr, aktion) => {
      const d = z.datensaetze.find((x) => x.datensatz === Number(nr));
      if (!d || z.laeuft || !aktionenFuer(d).includes(aktion)) return false;
      const b = { ...z.bestaetigungen };
      if (aktion !== "aktualisieren") delete b[String(nr)];
      setze({ entscheidungen: { ...z.entscheidungen, [String(nr)]: aktion }, bestaetigungen: b,
        sammelZeilen: aktion === "aktualisieren" ? z.sammelZeilen : z.sammelZeilen.filter((x) => x !== Number(nr)), ...verwerfeVorschau() });
      return true;
    },
    /** Ausdrückliche Bestätigung, dass genau diese Person überschrieben werden darf. */
    bestaetigenAktualisierung: (nr, wert) => {
      if (z.laeuft || z.entscheidungen[String(nr)] !== "aktualisieren") return false;
      const b = { ...z.bestaetigungen };
      if (wert) b[String(nr)] = true; else delete b[String(nr)];
      setze({ bestaetigungen: b, sammelZeilen: z.sammelZeilen.filter((x) => x !== Number(nr)), ...verwerfeVorschau() });
      return true;
    },
    gemeinsamBestaetigen: (angezeigt) => {
      if (z.laeuft || !Array.isArray(angezeigt)) return false;
      const offen = eindeutigeAktualisierungen(z);
      if (offen.length < 2 || angezeigt.length !== offen.length || offen.some((d, i) => d !== angezeigt[i])) return false;
      const b = { ...z.bestaetigungen };
      for (const d of offen) b[d.datensatz] = true;
      setze({ bestaetigungen: b, sammelZeilen: [...z.sammelZeilen, ...offen.map((d) => d.datensatz)], ...verwerfeVorschau() });
      return true;
    },
    einheitenAnlegen: (wert) => { if (z.laeuft) return false; setze({ einheitenAnlegen: wert === true, ...verwerfeVorschau() }); return true; },

    vorschauErstellen: () => exklusiv(async (g) => {
      if (z.veraltet) return false;
      const offen = unbestaetigteAktualisierungen(z.entscheidungen, z.bestaetigungen);
      if (offen.length) { setze({ fehler: fehlerText({ code: "AKTUALISIERUNG_OHNE_BESTAETIGUNG" }), fehlercode: "AKTUALISIERUNG_OHNE_BESTAETIGUNG" }); return false; }
      const r = await schnittstelle.vorschau(vorschauAnfrage(z));
      if (g === gen && !r.ok && r.code === "VORSCHAU_VERALTET") standVeraltet();
      if (g !== gen) return false;
      if (!r.ok) {
        setze({ fehler: fehlerText(r), fehlercode: r.code, ...(r.code === "NICHT_GEFUNDEN" ? { ...verwerfeVorschau(), schritt: "wahl", vorgang: null } : {}) });
        return false;
      }
      setze({ schritt: "vorschau", vorschau: r.daten.vorschau, bestaetigungscode: r.daten.bestaetigung || null,
        bereit: r.daten.bereit === true, zaehler: r.daten.zaehler || z.zaehler, bestaetigt: false });
      return true;
    }),

    bestaetigtSetzen: (wert) => { if (z.laeuft || z.schritt !== "vorschau") return false; setze({ bestaetigt: wert === true }); return true; },

    zurueck: () => { if (z.laeuft || z.schritt !== "vorschau") return false; setze({ ...verwerfeVorschau(), schritt: "pruefen" }); return true; },

    /** Nur mit Vorschau, deren Code und ausdrücklichem Häkchen. */
    uebernehmen: () => exklusiv(async (g) => {
      if (z.schritt !== "vorschau" || !z.bereit || !z.bestaetigungscode || !z.bestaetigt) return false;
      setze({ uebernimmt: true });
      let r;
      try { r = await schnittstelle.uebernahme({ vorgang: z.vorgang, bestaetigung: z.bestaetigungscode, ...(z.planRevision ? { planRevision: z.planRevision } : {}) }); }
      finally { if (g === gen) setze({ uebernimmt: false }); }
      if (g !== gen) return false;
      /* Antwort verloren (Netz, Proxy, unlesbarer Rumpf): Der Server kann schon geschrieben haben. */
      if (r.ok ? !r.daten.zaehler : uebernahmeOffen(r)) {
        setze({ fehler: fehlerText({ code: "UEBERNAHME_OFFEN" }), fehlercode: "UEBERNAHME_OFFEN", ausgangOffen: true });
        return false;
      }
      /* Der erneute Versuch nach verlorener Antwort: Der Server nennt das Ergebnis — abschließen und neu laden. */
      if (!r.ok && r.code === "BEREITS_UEBERNOMMEN" && r.mehr?.ergebnis?.zaehler) r = { ok: true, daten: r.mehr.ergebnis };
      if (!r.ok) {
        if (r.code === "NICHT_GEFUNDEN") setze({ ...verwerfeVorschau(), schritt: "wahl", vorgang: null });
        else if (r.code === "VORSCHAU_VERALTET") standVeraltet();
        setze({ fehler: fehlerText(r), fehlercode: r.code });
        return false;
      }
      setze({ schritt: "fertig", ausgangOffen: false, ergebnis: r.daten.zaehler || {}, vorschau: null, bestaetigungscode: null, bereit: false,
        datensaetze: [], entscheidungen: {}, bestaetigungen: {} });
      return true;
    }),

    /** Vorgang serverseitig verwerfen (Abbrechen/Schließen); Fehler dabei werden protokolliert, bleiben aber unkritisch (Frist 30 min). */
    verwerfen: async () => {
      const v = z.vorgang;
      const beendet = z.schritt === "fertig";
      gen += 1;
      z = anfang();
      for (const h of hoerer) h(z);
      if (v && !beendet) await serverVerwerfen(v);
      return true;
    },
    /** Blatt schließen. Eine laufende Übernahme stoppt nichts: dann bleibt es offen ({ zu: false }). `neuLaden`: Der Server
        hat übernommen oder es ist offen — der angezeigte Stand kann veraltet sein. */
    beenden: () => {
      if (z.uebernimmt) return { zu: false, neuLaden: false };
      const neuLaden = z.schritt === "fertig" || z.ausgangOffen;
      void ablauf.verwerfen();
      return { zu: true, neuLaden };
    },
  };
  return ablauf;
}
