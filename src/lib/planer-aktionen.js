/* ==========================================================================
   PLANER-OBERFLÄCHE, Stufe 1 — Aktionen (WP-I7 Teil 6): Schalter und Betriebsmodus des Planers, Anheften und Lösen.
   Ansichten: src/ansichten/planer-steuerung.jsx, src/ansichten/anheftungen.jsx; reine Teile: src/lib/planer-oberflaeche.js.

   Nach dem Muster von src/lib/ki-steuerung-aktionen.js (Review #596): Es wird sofort geschrieben (PUT /api/bestand), danach der
   Stand des Servers zurückgelesen (liesZumVergleich: rückt den ETag nie vor). Erfolg heißt NUR: Der Serverstand zeigt die Änderung.
   Lesen schlägt fehl, der Server lehnt ab (Recht fehlt, ungültig), Konflikt (409) oder keine Rückmeldung: sichtbarer Fehler, die lokale
   Anzeige geht auf den Serverstand bzw. den Stand davor zurück. Jede Aktion liefert ein Versprechen { ok, text } für die Anzeige
   an Ort und Stelle (die Meldung geht zusätzlich an `melde`). Wann und von wem, setzt der Server; mitgeschickte Stempel zählen nie.
   ========================================================================== */
import * as SP from "../speicher.js";
import { kiAbsichtAnwenden, kiSteuerungBestaetigt } from "./ki-steuerung-aktionen.js";
import { STEUERUNG_NOCH_UNTERWEGS, STEUERUNG_WARTEZEIT, steuerungSperreBelegen, steuerungSperreFreigeben } from "./steuerung-sperre.js";
import { sitzRolle, sitzRolleText, einteilungZumAnheften, mitAnheftung, ohneAnheftung, anheftungBestaetigt, planerWegFehler, VORSCHLAG_FEHLER } from "./planer-oberflaeche.js";
import { ANGEHEFTET_FELD } from "../../server/lib/engine/anheften.mjs";
import { kiSteuerungUnlesbar } from "../../server/lib/ki-steuerung.mjs";

/** Obergrenze für das Warten auf eine Rückmeldung des Speicherwegs (ms). */
export const PLANER_WARTEZEIT = STEUERUNG_WARTEZEIT;

const NICHT_BESTAETIGT = "Ob der Server die Änderung übernommen hat, ließ sich nicht bestätigen. Bitte neu laden und prüfen.";
const NICHT_UEBERNOMMEN = "Der Server hat die Änderung nicht übernommen. Es gilt der gespeicherte Stand; bitte neu laden und prüfen.";
const KONFLIKT = "Der Betrieb wurde zwischenzeitlich geändert. Bitte neu laden.";
const KEINE_RUECKMELDUNG = "Der Server hat nicht geantwortet. Die Änderung ist nicht bestätigt; bitte neu laden und prüfen.";

/** Text zu einer Absage des Speicherwegs: nie „gespeichert“, möglichst mit dem Grund des Servers. */
export function planerFehlerText(lage) {
  if (lage && lage.art === "bestaetigung") return "Der Server verlangt eine Bestätigung zu dieser Einteilung (Regelhinweis). Bitte die Einteilung im Tagesdetail prüfen; es wurde nichts geändert.";
  const roh = lage && typeof lage.text === "string" && lage.text.trim() ? lage.text
    : lage && typeof lage.grund === "string" && lage.grund.trim() ? lage.grund
      : lage && typeof lage.fehler === "string" && lage.fehler.trim() ? lage.fehler
        : lage && lage.fehler && typeof lage.fehler.text === "string" && lage.fehler.text.trim() ? lage.fehler.text
          : "";
  const t = roh.replace(/\s+/g, " ").trim().slice(0, 240);
  return t ? `Die Änderung konnte nicht gespeichert werden: ${t}` : "Die Änderung konnte nicht gespeichert werden.";
}

/**
 * Schreibt den Bestand und bestätigt am zurückgelesenen Serverstand des Betriebs.
 * @param {{ neu: any, id: string, durch: string, bestaetigt: (m: any) => boolean, textOk: string, melde: (t: string, schritt?: null) => void,
 *   bei: { bestaetigt: (m: any) => void, abgelehnt: (m: any | null) => void, zurueck: () => void } }} a
 * @returns {Promise<{ ok: boolean, text: string }>}
 */
export function schreibenBestaetigt(a) {
  const { neu, id, durch, bestaetigt, textOk, melde, bei } = a;
  return new Promise((aufloesen) => {
    let fertig = false, uhr = null;
    const ende = (ok, text, nach) => {
      if (fertig) return;
      fertig = true;
      if (uhr) clearTimeout(uhr);
      try { if (nach) nach(); } finally { melde(text, null); aufloesen({ ok, text }); }   // null: Zurücksetzen ist kein Schritt zum Zurücknehmen
    };
    const pruefen = async () => {
      let m = null, gelesen = false;
      try {
        const bestand = await SP.liesZumVergleich();
        m = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten.find((x) => x && x.id === id) || null : null;
        gelesen = true;
      } catch { gelesen = false; }
      if (!gelesen) return ende(false, NICHT_BESTAETIGT, bei.zurueck);
      if (m && bestaetigt(m)) return ende(true, textOk, () => bei.bestaetigt(m));
      return ende(false, NICHT_UEBERNOMMEN, () => bei.abgelehnt(m));
    };
    uhr = setTimeout(() => ende(false, KEINE_RUECKMELDUNG, bei.zurueck), PLANER_WARTEZEIT);
    let r;
    try {
      r = SP.schreib(neu, { durch, sofort: true,
        onFehler: (lage) => ende(false, planerFehlerText(lage), bei.zurueck),
        onKonflikt: () => ende(false, KONFLIKT, bei.zurueck),
        onTeilLage: () => ende(false, KONFLIKT, bei.zurueck),
        onGespeichert: () => { pruefen(); } });
    } catch { ende(false, planerFehlerText(null), bei.zurueck); return; }
    Promise.resolve(r).then((x) => { if (x && x.gesperrt) ende(false, planerFehlerText(null), bei.zurueck); }, () => ende(false, planerFehlerText(null), bei.zurueck));
  });
}

const mitSteuerung = (m, fn) => ({ ...m, einstellungen: { ...(m.einstellungen || {}), kiSteuerung: fn((m.einstellungen || {}).kiSteuerung || {}) } });
const ersetzeMandant = (d, id, fn) => ({ ...d, mandanten: d.mandanten.map((m) => (m.id === id ? fn(m) : m)) });

/** Teile der Steuerung, die `setzeKiGrundsteuerung` sendet (Voraussetzungen des Planers; src/komponenten/ki-grundlagen.jsx). Nie die
    Pause des Betriebsrats, nie Funktionsschalter: deren Bedienweg ist offen (docs/acc45/KI-STEUERUNG-BEDIENWEG.md, E-1, E-4, E-5). */
export const KI_GRUNDLAGEN_TEILE = Object.freeze(["betriebsratFrage", "betrieb", "leitungPause", "systemSperre"]);

/**
 * Schreibt eine Absicht der Steuerung und bestätigt sie am zurückgelesenen Serverstand. `felder`: Teile, die bei einem Fehlschlag auf den
 * Stand davor zurückgehen; `gestempelt`: Teile, die lokal bis zur Bestätigung den Stempel „ausstehend“ tragen (der Server ignoriert
 * mitgeschickte Stempel). Pausen werden NICHT gestempelt: ihr Aufheben braucht den gesehenen Stempel (`am`, `nr`) als Compare-and-set.
 */
/* W31-B1 (Live-Prüfung 03.12.2026): Zwei Änderungen der Steuerung dürfen nicht überlappen. Sonst setzt die Bestätigung der ersten die
   lokale Steuerung auf einen älteren Serverstand zurück (die zweite geht verloren und das automatische Speichern schreibt die Rücknahme
   im Namen der Leitung), und die zweite wartet bis PLANER_WARTEZEIT auf eine Rückmeldung. Eine für die ganze Seite (geteilt mit
   src/lib/ki-steuerung-aktionen.js über src/lib/steuerung-sperre.js). */
function steuerungSchreiben(k, s, absicht, felder, gestempelt, textOk) {
  const { melde, upd } = k;
  if (!steuerungSperreBelegen()) { melde(STEUERUNG_NOCH_UNTERWEGS); return Promise.resolve({ ok: false, text: STEUERUNG_NOCH_UNTERWEGS }); }
  const frei = (r) => { steuerungSperreFreigeben(); return r; };
  const id = s.session.mandantId;
  const rolle = sitzRolle(k.sitz) || "leitung";
  /* Vorläufige Anzeige: lesbar (mit Stempel „ausstehend“), bis der Serverstand zurückgelesen ist. Der Server ignoriert den Stempel. */
  const lokal = { ...absicht };
  for (const f of gestempelt) if (lokal[f]) lokal[f] = { ...lokal[f], am: "ausstehend", vonRolle: rolle };
  const vorher = (((s.mandanten.find((m) => m.id === id) || {}).einstellungen || {}).kiSteuerung) || {};
  const neu = (d) => ersetzeMandant(d, id, (m) => mitSteuerung(m, (st) => kiAbsichtAnwenden(st, lokal)));
  const stelleHer = (d) => ersetzeMandant(d, id, (m) => mitSteuerung(m, (st) => {
    const aus = { ...st };
    for (const f of felder) if (absicht[f]) { if (vorher[f] === undefined) delete aus[f]; else aus[f] = vorher[f]; }
    return aus;
  }));
  const mitServer = (stand) => (d) => ersetzeMandant(d, id, (m) => mitSteuerung(m, () => stand));
  try { upd(neu); } catch (e) { frei(null); throw e; }
  return schreibenBestaetigt({
    neu: neu(s), id, durch: sitzRolleText(k.sitz), melde,
    bestaetigt: (m) => kiSteuerungBestaetigt(absicht, m.einstellungen ? m.einstellungen.kiSteuerung : null),
    textOk,
    bei: {
      bestaetigt: (m) => upd(mitServer(m.einstellungen.kiSteuerung)),
      abgelehnt: (m) => upd(m && m.einstellungen && m.einstellungen.kiSteuerung ? mitServer(m.einstellungen.kiSteuerung) : stelleHer),
      zurueck: () => upd(stelleHer),
    },
  }).then(frei, (e) => { frei(null); throw e; });
}

/**
 * @param {{ melde: (t: string) => void, ref: { current: any }, upd: (fn: (d: any) => any) => void, sitz?: any }} k
 */
/** Review C-1: Ein unlesbarer Stand der Steuerung gilt als Pause; die Aktionen schreiben dann nichts (der Server würde ihn sonst durch einen
    frischen Stand ersetzen). Auch ohne Oberfläche, nicht nur dort. */
const UNLESBAR = "Die Intelligence-Steuerung dieses Betriebs ist nicht lesbar. Es wird nichts geändert; bitte den Betreiber verständigen.";
const steuerungUnlesbar = (s) => {
  const m = s.mandanten.find((x) => x && x.id === s.session.mandantId);
  try { return !!m && kiSteuerungUnlesbar(m.einstellungen); } catch { return true; }
};

export function planerAktionen(k) {
  const { melde, ref } = k;
  const jetzt = () => ref && ref.current;
  const abgewiesen = (text) => { melde(text); return Promise.resolve({ ok: false, text }); };
  return {
    /**
     * Schalter und Betriebsmodus des Planers (nur Leitung; der Server prüft Rolle und Inhalt).
     * @param {{ planerSchalter?: { an: boolean }, planerModus?: { modus: string }, planerMehrarbeit?: { dienste: number }, planerGewichte?: Record<string, number> }} absicht
     */
    setzePlanerSteuerung: (absicht) => {
      const s = jetzt();
      if (!s || !s.session || !Array.isArray(s.mandanten) || !absicht || typeof absicht !== "object") return abgewiesen("Die Änderung konnte nicht gesendet werden.");
      if (steuerungUnlesbar(s)) return abgewiesen(UNLESBAR);
      const nurMehrarbeit = Object.keys(absicht).length === 1 && !!absicht.planerMehrarbeit;
      const teile = ["planerSchalter", "planerModus", "planerMehrarbeit", "planerGewichte"];
      return steuerungSchreiben(k, s, absicht, teile, teile,
        nurMehrarbeit ? "Mehrarbeit im Planvorschlag geändert. Sie gilt ab dem nächsten Vorschlag."
          : "Planer-Einstellung geändert. Sie wirkt erst, wenn der Planer freigegeben ist und alle Voraussetzungen erfüllt sind.");
    },

    /**
     * Voraussetzungen des Planers im Betrieb (nur Leitung; der Server prüft Rolle und Inhalt): Frage nach der Vertretung, Hauptschalter,
     * Pause der Leitung, Aufheben der Sperre durch das System (Betreiberentscheidung 01.12.; nur bei lesbarem Stand, Review C-1 bleibt).
     * Genau EIN Teil je Aufruf aus KI_GRUNDLAGEN_TEILE; alles andere wird nicht gesendet.
     * @param {{ betriebsratFrage?: { antwort: "ja" | "nein" }, betrieb?: { an: boolean }, leitungPause?: { aktiv: boolean, am?: string, nr?: number }, systemSperre?: { aktiv: false, am?: string, nr?: number } }} absicht
     */
    setzeKiGrundsteuerung: (absicht) => {
      const s = jetzt();
      if (!s || !s.session || !Array.isArray(s.mandanten) || !absicht || typeof absicht !== "object" || Array.isArray(absicht)) return abgewiesen("Die Änderung konnte nicht gesendet werden.");
      const teile = Object.keys(absicht);
      if (teile.length !== 1 || !KI_GRUNDLAGEN_TEILE.includes(teile[0]) || !absicht[teile[0]] || typeof absicht[teile[0]] !== "object" || Array.isArray(absicht[teile[0]]))
        return abgewiesen("Diese Änderung ist hier nicht vorgesehen.");
      if (steuerungUnlesbar(s)) return abgewiesen(UNLESBAR);
      return steuerungSchreiben(k, s, absicht, KI_GRUNDLAGEN_TEILE, ["betriebsratFrage", "betrieb"], "Voraussetzung des Planers geändert.");
    },

    /** Eine Einteilung anheften: der Planer ändert sie nicht (Leitung, Planung; der Server prüft Rolle und Einteilung). */
    anheftenEinteilung: (personId, tag) => {
      const s = jetzt();
      if (!s || !s.session || !Array.isArray(s.mandanten)) return abgewiesen("Die Änderung konnte nicht gesendet werden.");
      const id = s.session.mandantId;
      const m0 = s.mandanten.find((m) => m.id === id);
      if (!m0) return abgewiesen("Der Betrieb ist nicht geladen.");
      const e = einteilungZumAnheften(m0, String(personId), String(tag));
      if (!e.ok) return abgewiesen(e.grund);
      const neuM = mitAnheftung(m0, e.schluessel, e.wert);
      if (!neuM) return abgewiesen("Die Anheftungen sind nicht lesbar. Es wird nichts verändert.");
      return anhefteSchreiben(k, s, id, m0, e.schluessel, neuM, "anheften", e.wert,
        "Einteilung angeheftet: Der Planer ändert sie nicht.");
    },

    /* Planvorschlag erzeugen, prüfen, übernehmen, zurücknehmen (WP-I7 Stufe 3): eigene Server-Wege, nie PUT /api/bestand. Jede Aktion liefert
       { ok, text, daten, code?, unklar?, verbraucht? }; die Texte stammen aus der Kennungstabelle (planerWegFehler), nie vom Server. */
    /* B-4 Schritt 2: der Vorschlag rechnet im Hintergrund (das Verbessern nutzt denselben Abfrageweg, planerVerbessernErzeugen) (Antwort 202 { auftragId }); die Aktion fragt den Auftrag ab, bis er
       beendet ist. `o.fortschritt(stand)` meldet Warteschlange und Phase; planerBerechnungAbbrechen() bricht die laufende Berechnung ab. */
    planerVorschlagErzeugen: (ym, o = {}) => planerWeg(k, "planer-vorschlag", o.varianten === true ? { ym, varianten: true } : { ym }, { auftrag: true, fortschritt: o.fortschritt, gut: (d) => Array.isArray(d.eintraege) }),
    planerBerechnungAbbrechen: () => berechnungAbbrechen(),
    planerAuswahlPruefen: (vorschlag, auswahl) => planerWeg(k, "planer-uebernahme", { vorschlag, auswahl }, { gut: (d) => d.geprueft === true && d.geschrieben === false }),
    planerUebernehmen: (vorschlag, auswahl) => planerWeg(k, "planer-uebernahme", { vorschlag, auswahl, bestaetigt: true }, { schreibend: true, gut: (d) => d.geschrieben === true }),
    planerRueckgaengigListe: (ym) => planerWeg(k, "planer-rueckgaengig-liste", { ym }, { lesen: true, gut: (d) => Array.isArray(d.eintraege) }),
    planerRueckgaengigPruefen: (uebernahme) => planerWeg(k, "planer-rueckgaengig", { uebernahme }, { gut: (d) => d.geprueft === true && d.geschrieben === false }),
    planerRueckgaengigAusfuehren: (uebernahme) => planerWeg(k, "planer-rueckgaengig", { uebernahme, bestaetigt: true }, { schreibend: true, gut: (d) => d.geschrieben === true }),

    /* Verbessern (WP-I9 PR-C; Server: server/lib/planer-verbessern-aktion.mjs): Änderungsliste zu einem bestehenden Plan begutachten, die gewählte Teilmenge
       prüfen, übernehmen, ablehnen und eine Übernahme zurücknehmen. Dieselben Regeln wie oben: eigene Server-Wege, nie PUT /api/bestand; Erfolg nur mit
       ausdrücklicher Erfolgsantwort; die Texte stammen aus der Kennungstabelle (planerWegFehler). Die Liste rechnet im Hintergrund (Antwort 202): wie beim
       Planvorschlag fragt die Aktion den Auftrag ab (`o.fortschritt`, planerBerechnungAbbrechen); eine Liste ohne Änderungen ist ein Erfolg (`aenderungen: []`).
       `nichtBewertetBestaetigt` sendet die Aktion nur, wenn der Aufrufer es ausdrücklich meldet (die Oberfläche zeigt das nicht Bewertete vorher): ohne
       antwortet der Server `bestaetigung-fehlt` und schreibt nichts. */
    planerVerbessernErzeugen: (ym, o = {}) => planerWeg(k, "planer-verbessern", { ym }, { auftrag: true, fortschritt: o.fortschritt, gut: (d) => Array.isArray(d.aenderungen) }),
    planerVerbessernPruefen: (vorschlag, auswahl) => planerWeg(k, "planer-verbessern-uebernahme", { vorschlag, auswahl }, { gut: (d) => d.geprueft === true && d.geschrieben === false }),
    planerVerbessernUebernehmen: (vorschlag, auswahl, o = {}) => planerWeg(k, "planer-verbessern-uebernahme",
      { vorschlag, auswahl, bestaetigt: true, ...(o && o.nichtBewertetBestaetigt === true ? { nichtBewertetBestaetigt: true } : {}) }, { schreibend: true, gut: (d) => d.geschrieben === true }),
    planerVerbessernAblehnen: (vorschlag) => planerWeg(k, "planer-verbessern-ablehnen", { vorschlag }, { schreibend: true, gut: (d) => d.geschrieben === true }),
    planerVerbessernRueckgaengigListe: (ym) => planerWeg(k, "planer-verbessern-rueckgaengig-liste", { ym }, { lesen: true, gut: (d) => Array.isArray(d.eintraege) }),
    planerVerbessernRueckgaengigPruefen: (uebernahme) => planerWeg(k, "planer-verbessern-rueckgaengig", { uebernahme }, { gut: (d) => d.geprueft === true && d.geschrieben === false }),
    planerVerbessernRueckgaengigAusfuehren: (uebernahme) => planerWeg(k, "planer-verbessern-rueckgaengig", { uebernahme, bestaetigt: true }, { schreibend: true, gut: (d) => d.geschrieben === true }),

    /** Die Anheftung einer Einteilung lösen; die Einteilung selbst bleibt. */
    loeseAnheftung: (schluessel) => {
      const s = jetzt();
      if (!s || !s.session || !Array.isArray(s.mandanten)) return abgewiesen("Die Änderung konnte nicht gesendet werden.");
      const id = s.session.mandantId;
      const m0 = s.mandanten.find((m) => m.id === id);
      if (!m0) return abgewiesen("Der Betrieb ist nicht geladen.");
      const neuM = ohneAnheftung(m0, String(schluessel));
      if (!neuM) return abgewiesen("Die Anheftungen sind nicht lesbar. Es wird nichts verändert.");
      return anhefteSchreiben(k, s, id, m0, String(schluessel), neuM, "loesen", undefined,
        "Anheftung gelöst. Die Einteilung selbst bleibt unverändert.");
    },
  };
}

/** Gemeinsamer Schreibweg von Anheften und Lösen: vorläufig lokal, dann bestätigt oder zurück. */
function anhefteSchreiben(k, s, id, m0, schluessel, neuM, art, wert, textOk) {
  const { melde, upd } = k;
  const hatAbw = (m) => !!m.abweichungen && Object.prototype.hasOwnProperty.call(m.abweichungen, schluessel);
  const vorherAbw = hatAbw(m0) ? m0.abweichungen[schluessel] : undefined, vorherHat = hatAbw(m0);
  const vorherKarte = Object.prototype.hasOwnProperty.call(m0, ANGEHEFTET_FELD) ? m0[ANGEHEFTET_FELD] : undefined;
  const lokalSetzen = (d) => ersetzeMandant(d, id, (m) => ({ ...m, abweichungen: neuM.abweichungen, [ANGEHEFTET_FELD]: neuM[ANGEHEFTET_FELD] }));
  const zurueckSetzen = (d) => ersetzeMandant(d, id, (m) => {
    const abw = { ...(m.abweichungen || {}) };
    if (vorherHat) abw[schluessel] = vorherAbw; else delete abw[schluessel];
    const aus = { ...m, abweichungen: abw };
    if (vorherKarte === undefined) delete aus[ANGEHEFTET_FELD]; else aus[ANGEHEFTET_FELD] = vorherKarte;
    return aus;
  });
  /* Vom Serverstand nur diese Einteilung und die Karte der Anheftungen (nie der übrige lokale Stand). */
  const mitServer = (sm) => (d) => ersetzeMandant(d, id, (m) => {
    const abw = { ...(m.abweichungen || {}) };
    if (sm.abweichungen && Object.prototype.hasOwnProperty.call(sm.abweichungen, schluessel)) abw[schluessel] = sm.abweichungen[schluessel]; else delete abw[schluessel];
    const aus = { ...m, abweichungen: abw };
    if (sm[ANGEHEFTET_FELD] === undefined) delete aus[ANGEHEFTET_FELD]; else aus[ANGEHEFTET_FELD] = sm[ANGEHEFTET_FELD];
    return aus;
  });
  upd(lokalSetzen);
  const neu = { ...s, mandanten: s.mandanten.map((m) => (m.id === id ? neuM : m)) };
  return schreibenBestaetigt({
    neu, id, durch: sitzRolleText(k.sitz), melde, textOk,
    bestaetigt: (sm) => anheftungBestaetigt(art, schluessel, wert, sm),
    bei: {
      bestaetigt: (sm) => upd(mitServer(sm)),
      abgelehnt: (sm) => upd(sm ? mitServer(sm) : zurueckSetzen),
      zurueck: () => upd(zurueckSetzen),
    },
  });
}

/* ------------------------------------------------------------------ Planvorschlag: Server-Wege (WP-I7 Stufe 3) */

const PLANER_LAEUFT = "Es läuft gerade schon eine Anfrage an den Planer. Bitte kurz warten.";
const UNEINDEUTIG = "Die Antwort des Servers war nicht eindeutig.";
/** Eine Anfrage an den Planer zugleich (Vorschlag, Prüfen, Übernehmen, Rücknahme): ein Mehrfachklick sendet nie zweimal. Die Liste ist ausgenommen. */
const planerLauf = { aktiv: false };

/** Nach einer Übernahme oder Rücknahme (und wo unklar ist, ob): den gespeicherten Stand samt ETag nachladen (App.jsx serverstandNachladen). */
async function neuLaden(k) {
  if (!k || typeof k.serverstandNachladen !== "function") return;
  try { await k.serverstandNachladen((d) => d); } catch { /* der Hinweis auf „neu laden“ steht in der Meldung */ }
}

/**
 * Ein Weg der Planvorschlag-Übernahme. Erfolg heißt NUR: eine ausdrückliche, zur Aktion passende Erfolgsantwort (`gut`); alles andere ist
 * ein sichtbarer Fehler mit dem Text der Kennung. Bei der Bestätigung (`schreibend`) ist ohne Antwort oder mit einer Antwort ohne bekannte
 * Kennung unklar, ob gespeichert wurde: dann `unklar`, der Stand wird neu gelesen und nichts wird wiederholt.
 * @param {any} k @param {string} weg @param {Record<string, any>} rumpf
 * @param {{ lesen?: boolean, schreibend?: boolean, gut: (d: any) => boolean }} o
 * @returns {Promise<{ ok: boolean, text: string, daten: any, status: number, code?: string | null, unklar?: boolean, verbraucht?: boolean }>}
 */
async function planerWeg(k, weg, rumpf, o) {
  const melde = k && typeof k.melde === "function" ? k.melde : () => {};
  const schreibend = o.schreibend === true;
  if (o.lesen !== true) {
    if (planerLauf.aktiv) return { ok: false, text: PLANER_LAEUFT, daten: null, status: 0, code: "laeuft" };
    planerLauf.aktiv = true;
  }
  try {
    let r;
    try {
      r = await SP.planerWegSenden(weg, rumpf);
    } catch (e) {
      const abgemeldet = !!e && e.message === "nicht-angemeldet";
      const f = planerWegFehler(abgemeldet ? 401 : 0, null, { schreibend: schreibend && !abgemeldet });
      if (f.neuLaden) await neuLaden(k);
      if (schreibend) melde(f.text);
      return { ok: false, text: f.text, daten: null, status: 0, code: f.code, unklar: f.unklar, verbraucht: f.verbraucht };
    }
    const d = r.daten && typeof r.daten === "object" && !Array.isArray(r.daten) ? r.daten : {};
    if (o.auftrag === true && r.status === 202 && d.ok === true && typeof d.auftragId === "string") return await auftragAbwarten(k, d.auftragId, o);
    if (r.status >= 200 && r.status < 300 && d.ok === true && o.gut(d)) {
      if (schreibend) await neuLaden(k);
      return { ok: true, text: "", daten: d, status: r.status };
    }
    /* Eine 2xx-Antwort ohne ausdrückliche Erfolgsmeldung ist kein Erfolg (bei der Bestätigung: unklar). */
    const f = r.status >= 200 && r.status < 300
      ? (schreibend ? planerWegFehler(0, null, { schreibend: true }) : { code: null, text: UNEINDEUTIG, unklar: false, neuLaden: false, verbraucht: false })
      : planerWegFehler(r.status, d, { schreibend });
    if (f.neuLaden) await neuLaden(k);
    if (schreibend) melde(f.text);
    return { ok: false, text: f.text, daten: d, status: r.status, code: f.code, unklar: f.unklar, verbraucht: f.verbraucht };
  } finally {
    if (o.lesen !== true) planerLauf.aktiv = false;
  }
}

/* ------------------------------------------------------------------ Berechnung im Hintergrund (B-4 Schritt 2) */

/** Abfrage eines Planer-Auftrags (C2/C3). Die Frist hängt am Fortschritt: ohne Fortschritt bricht der Client nach fristMs ab (eine volle
    Laufzeit des Servers 90 s, Prüfen und Spielraum); jeder Fortschritt — die Position in der Warteschlange sinkt, die Berechnung beginnt —
    setzt sie neu. Dazu eine großzügige Gesamtobergrenze (Warteschlange 8 × 90 s und Spielraum). 429/503 beim Abfragen beendet das Warten nicht:
    längerer Abstand (`wartet` der Bremse, sonst verdoppelt, höchstens bremseMaxMs), die Fristen gelten weiter. */
export const AUFTRAG_ABFRAGE = Object.freeze({ abstandMs: 1500, fristMs: 240000, hoechstMs: 20 * 60 * 1000, fehlversuche: 3, bremseMaxMs: 30000 });
/** Die laufende Berechnung (höchstens eine zugleich, wie planerLauf). `wecken` beendet das laufende Warten zwischen zwei Abfragen sofort. */
const berechnung = { auftragId: /** @type {string | null} */ (null), abbrechen: false, wecken: /** @type {null | (() => void)} */ (null) };
/** Warten zwischen zwei Abfragen; ein Abbruch (Monatswechsel, Verlassen, Knopf) weckt sofort. Sonst hielte der Rückzug nach 429/503 (bis
    bremseMaxMs) die Sperre des Planers und die Knöpfe der Fläche im NEUEN Monat bis zum Ende des Abstands fest (Monatswechsel-Ablauf,
    docs/acc45/WP-I7-monatswechsel-ablauf.md). */
const warte = (ms) => new Promise((res) => {
  const fertig = () => { clearTimeout(uhr); if (berechnung.wecken === fertig) berechnung.wecken = null; res(); };
  const uhr = setTimeout(fertig, ms);
  berechnung.wecken = fertig;
});
const ENDZUSTAND = new Set(["fertig", "fehlgeschlagen", "abgebrochen", "veraltet"]);

/** Bricht die laufende Berechnung ab (der Server beendet sie und gibt den Platz frei). Ohne laufende Berechnung: nichts. */
async function berechnungAbbrechen() {
  const id = berechnung.auftragId;
  if (!id) return { ok: false, text: "" };
  berechnung.abbrechen = true;
  if (berechnung.wecken) berechnung.wecken();
  try { await SP.planerAuftragSenden(id, { abbrechen: true }); } catch { /* die Abfrage meldet den Ausgang */ }
  return { ok: true, text: VORSCHLAG_FEHLER["planer-abgebrochen"] };
}

/**
 * Fragt den Auftrag ab, bis er beendet ist. Erfolg NUR mit `zustand: fertig` und einem zur Aktion passenden Datensatz (`gut`); sonst ein Fehler mit
 * dem Text der Kennung. Nach der Frist ohne Fortschritt oder der Gesamtobergrenze wird der Auftrag abgebrochen (nie still weiterlaufen lassen).
 * Schreibt nichts.
 * @param {any} k @param {string} auftragId @param {{ gut: (d: any) => boolean, fortschritt?: (f: any) => void }} o
 */
async function auftragAbwarten(k, auftragId, o) {
  const fehler = (code, daten = null, status = 0) => ({ ok: false, text: VORSCHLAG_FEHLER[code] || UNEINDEUTIG, daten, status, code });
  const melden = (f) => { try { if (typeof o.fortschritt === "function") o.fortschritt(f); } catch { /* nur Anzeige */ } };
  berechnung.auftragId = auftragId; berechnung.abbrechen = false;
  const start = Date.now();
  let fehlversuche = 0, frist = start + AUFTRAG_ABFRAGE.fristMs, position = Infinity, laeuft = false, abstand = AUFTRAG_ABFRAGE.abstandMs;
  try {
    melden({ zustand: "wartet", position: null, fortschritt: null });
    for (;;) {
      if (berechnung.abbrechen) return fehler("planer-abgebrochen");
      if (Date.now() > frist || Date.now() - start > AUFTRAG_ABFRAGE.hoechstMs) {
        try { await SP.planerAuftragSenden(auftragId, { abbrechen: true }); } catch { /* nichts geschrieben: es wird nur gerechnet */ }
        return fehler("planer-wartezeit");
      }
      await warte(abstand);
      if (berechnung.abbrechen) return fehler("planer-abgebrochen");
      let a;
      try {
        a = await SP.planerAuftragSenden(auftragId);
      } catch (e) {
        if (e && e.message === "nicht-angemeldet") { const f = planerWegFehler(401, null); return { ok: false, text: f.text, daten: null, status: 401, code: f.code }; }
        if (++fehlversuche >= AUFTRAG_ABFRAGE.fehlversuche) return fehler("auftrag-unbekannt");
        continue;
      }
      fehlversuche = 0;
      const d = a.daten && typeof a.daten === "object" && !Array.isArray(a.daten) ? a.daten : {};
      /* C3: Bremse (429) oder kurz nicht lesbar (503): weiter warten, mit längerem Abstand; kein Abbruch, die Fristen oben gelten. */
      if (a.status === 429 || a.status === 503) {
        const s = Number(d.wartet);
        abstand = Math.min(AUFTRAG_ABFRAGE.bremseMaxMs, Math.max(abstand * 2, Number.isFinite(s) && s > 0 ? s * 1000 : 0));
        continue;
      }
      abstand = AUFTRAG_ABFRAGE.abstandMs;
      if (a.status !== 200 || d.ok !== true) { const f = planerWegFehler(a.status, d); return { ok: false, text: f.text, daten: d, status: a.status, code: f.code }; }
      if (!ENDZUSTAND.has(d.zustand)) {
        /* C2: Fortschritt setzt die Frist neu — die Position sinkt oder die Berechnung beginnt. */
        const p = d.zustand === "wartet" && Number.isInteger(d.position) ? d.position : null;
        if ((p !== null && p < position) || (d.zustand === "laeuft" && !laeuft)) frist = Date.now() + AUFTRAG_ABFRAGE.fristMs;
        if (p !== null) position = p;
        laeuft = d.zustand === "laeuft";
        melden(d);
        continue;
      }
      const e = d.ergebnis && typeof d.ergebnis === "object" && !Array.isArray(d.ergebnis) ? d.ergebnis : null;
      if (d.zustand === "fertig" && e && e.ok === true && o.gut(e)) return { ok: true, text: "", daten: e, status: Number.isInteger(d.ergebnisStatus) ? d.ergebnisStatus : 200 };
      if (d.zustand === "abgebrochen") return fehler("planer-abgebrochen");
      if (d.zustand === "veraltet") { const f = planerWegFehler(409, { code: "seit-vorschlag-geaendert" }); return { ok: false, text: f.text, daten: null, status: 409, code: f.code }; }
      /* fehlgeschlagen: fachliche Absage (Datensatz wie früher, z. B. nicht planungsreif) oder Ausfall der Berechnung (nur die Kennung). */
      const f = e ? planerWegFehler(d.ergebnisStatus, e) : planerWegFehler(500, { code: d.code });
      return { ok: false, text: f.text, daten: e, status: Number.isInteger(d.ergebnisStatus) ? d.ergebnisStatus : 500, code: f.code };
    }
  } finally {
    berechnung.auftragId = null; berechnung.abbrechen = false; berechnung.wecken = null;
  }
}
