/* ==========================================================================
   LÖSCHREGELN — bestätigt oder vorläufig (S-8, Betreiberentscheidung Datensicherung 2026-12-03)

   „Vorläufige Fristen löschen nichts.“ Jede Datenart, die der Datenschutzlauf
   (datenschutzlauf.mjs) oder das Zurückspielen einer Sicherung (sicherungen.mjs,
   Wiederherstellungsschutz) löschen kann, hängt an genau einer Regel dieser
   Tafel. Nur eine Regel mit Status „bestaetigt“ löscht — auch im Modus „an“.
   Eine vorläufige Regel wird gerechnet, gezählt und berichtet („zurückgehalten“),
   aber nicht ausgeführt.

   Einstufung heute (Vorschlag W5, zu bestätigen durch den Betreiber,
   docs/BETRIEB-SICHERUNG-KONZEPT.md Abschnitt 6):
     bestaetigt  Die Frist stellt der Betrieb selbst ein (Verantwortlicher); die gesetzliche
                 Mindestaufbewahrung steht als harte Untergrenze im Code (aufbewahrung.mjs) —
                 Plandaten, Stammdaten, Gründe. Dazu: Vorlauf-Sicherungen (S-3, entschieden) und
                 alte Kalender-Termine (feeddaten, ohne Zweck seit WP-24).
     vorlaeufig  Frist ist eine Annahme oder eine Betreiberentscheidung ist offen — Rückgängig-Daten
                 des Planers, In-App-Sicherungen (90 Tage, Ziel offen: Konzept S-1), Spur (30 Tage,
                 Variante offen). Moduldaten und Modulprotokoll folgen ihrem Regelstatus
                 (regelstatus.mjs, FN-32), heute vorläufig.

   Rein: keine Ablage, keine Uhr (Stichtag kommt herein).
   ========================================================================== */
import { MODULDATEN_AUFBEWAHRUNG, MODULPROTOKOLL_FRIST } from "./branchenmodule.mjs";
import { regelGeprueft } from "./regelstatus.mjs";
import { LOHNUNTERLAGEN_AUFBEWAHRUNG, UEBERGABEN_AUFBEWAHRUNG, fristen } from "./aufbewahrung.mjs";

export const LOESCHREGEL_STATUS = Object.freeze(["bestaetigt", "vorlaeufig"]);

const regel = (/** @type {any} */ r) => Object.freeze(r);

/**
 * Die Tafel. `arten` nennt die Datenarten, die an der Regel hängen (für die Zählvorschau);
 * `gesetzlich` die gesetzliche Mindestaufbewahrung (oder null); `wiederherstellung`, was nach dem
 * Zurückspielen einer Sicherung geschieht.
 */
export const LOESCHREGELN = Object.freeze({
  plandaten: regel({ regelId: "AUFB-PLAN-01", status: "bestaetigt",
    /* W200 (A-5/A-8 „Lohnunterlagen getrennt“): Lohnzeilen und das eingefrorene Ist exportierter Monate hängen an
       AUFB-LOHN-01 (unten), nicht an der Plandatenfrist. */
    arten: ["Plan-, Zeit- und Stempeldaten", "Änderungsvermerke", "eingefrorenes Ist nicht exportierter Monate", "Abbilder veröffentlichter Planversionen"],
    frist: "Frist des Betriebs (plandatenMonate), nie unter 24 Monaten",
    gesetzlich: "§ 16 Abs. 2 ArbZG (Mehrarbeitsnachweise, 2 Jahre); § 17 Abs. 1 MiLoG in den Branchen des § 2a SchwarzArbG (2 Jahre)",
    beleg: "Frist vom Betrieb eingestellt; Untergrenze PLANDATEN_MINDEST (aufbewahrung.mjs)",
    wiederherstellung: "erneut angewandt (betriebWiederherstellen)" }),
  stammdaten: regel({ regelId: "AUFB-STAMM-01", status: "bestaetigt",
    arten: ["ausgeschiedene Personen (anonymisiert)"],
    frist: "Frist des Betriebs (stammdatenMonate) nach Austritt",
    gesetzlich: null,
    beleg: "Frist vom Betrieb eingestellt; anonymisiert statt gelöscht, damit alte Pläne halten",
    wiederherstellung: "erneut angewandt (betriebWiederherstellen)" }),
  gruende: regel({ regelId: "AUFB-GRUND-01", status: "bestaetigt",
    arten: ["Abwesenheitsgründe", "Standort-Ergebnisse an Stempeln", "Krankmeldungsfälle", "abgewiesene Stempel am Monatsabschluss"],
    frist: "Frist des Betriebs (gruendeMonate)",
    gesetzlich: null,
    beleg: "Frist vom Betrieb eingestellt; Gesundheitsangaben (Art. 9 DSGVO) am kürzesten",
    wiederherstellung: "erneut angewandt (betriebWiederherstellen)" }),
  moduldaten: regel({ regelId: MODULDATEN_AUFBEWAHRUNG.regelId, status: "regelstatus", quelle: MODULDATEN_AUFBEWAHRUNG,
    arten: ["Personenfelder der Branchenmodule"],
    frist: `${MODULDATEN_AUFBEWAHRUNG.monate} Monate, nie unter der Plandatenfrist`,
    gesetzlich: "§ 16 Abs. 2 ArbZG, § 17 Abs. 1 MiLoG entsprechend; § 21 BewachV fachlich offen",
    beleg: "Regelstatus (regelstatus.mjs), FN-32",
    wiederherstellung: "erneut angewandt, soweit geprüft" }),
  /* W200: eigene Klasse der Lohnunterlagen (aufbewahrung.mjs lohnSchutz/lohnStichtag hält sie zurück, solange die Regel
     nicht geprüft ist). Hier nur, damit die Tafel vollständig ist und der Lauf sie als vorläufig berichtet. */
  lohnunterlagen: regel({ regelId: LOHNUNTERLAGEN_AUFBEWAHRUNG.regelId, status: "regelstatus", quelle: LOHNUNTERLAGEN_AUFBEWAHRUNG,
    arten: ["Lohnzeilen abgelegter Revisionen", "exportierte Revisionen und Korrekturfassungen", "eingefrorenes Ist exportierter Monate"],
    frist: "Frist des Betriebs (lohnunterlagenMonate), nie unter der Plandatenfrist; ohne geprüfte Regel keine",
    gesetzlich: "Rechtsprüfung offen (HGB/AO zu prüfen); kein Wert als Vorgabe",
    beleg: "Regelstatus (regelstatus.mjs), aufbewahrung.mjs LOHNUNTERLAGEN_AUFBEWAHRUNG",
    wiederherstellung: "erneut angewandt, soweit geprüft; Exportnachweis und Prüfsummen bleiben immer" }),
  /* W200 (A-8 „Übergaben eigene Aufbewahrungsregel“): vorläufig — aufbewahrung.mjs zählt und hält zurück. */
  uebergaben: regel({ regelId: UEBERGABEN_AUFBEWAHRUNG.regelId, status: "regelstatus", quelle: UEBERGABEN_AUFBEWAHRUNG,
    arten: ["Schichtübergaben", "Dienstbuch"],
    frist: "Vorschlag: Frist der Plandaten nach dem Tag des Eintrags",
    gesetzlich: null,
    beleg: "Regelstatus (regelstatus.mjs), aufbewahrung.mjs UEBERGABEN_AUFBEWAHRUNG",
    wiederherstellung: "erneut angewandt, soweit geprüft" }),
  modulprotokoll: regel({ regelId: MODULPROTOKOLL_FRIST.regelId, status: "regelstatus", quelle: MODULPROTOKOLL_FRIST,
    arten: ["Modulprotokoll", "Bereichsprotokoll (Zuordnungen)"],
    frist: `${MODULPROTOKOLL_FRIST.monate} Monate`,
    gesetzlich: null,
    beleg: "Regelstatus (regelstatus.mjs), FN-32",
    wiederherstellung: "erneut angewandt, soweit geprüft" }),
  planerRueckgaengig: regel({ regelId: "AUFB-PLANER-RUECK-01", status: "vorlaeufig",
    arten: ["Rückgängig-Daten der Planvorschlag- und Verbessern-Übernahme"],
    frist: "Monatsende + Nachfrist (planer-rueckgaengig.mjs)",
    gesetzlich: null,
    beleg: "Annahme, Betreiberentscheidung offen (planer-rueckgaengig.mjs)",
    wiederherstellung: "nicht angewandt, solange vorläufig" }),
  inAppSicherungen: regel({ regelId: "AUFB-INAPP-01", status: "vorlaeufig",
    arten: ["In-App-Sicherungen (manuell, automatisch, vor Verlust, vor Wiederherstellung)"],
    frist: "Plan SICHERUNGS_PLAN (20 neueste je Kontingent, täglich 14, wöchentlich und höchstens 90 Tage); Ziel offen (Konzept S-1)",
    gesetzlich: null,
    beleg: "Höchstalter nach Variante des Konzepts S-1 offen",
    wiederherstellung: "–" }),
  vorlauf: regel({ regelId: "AUFB-VORLAUF-01", status: "bestaetigt",
    arten: ["Sicherungen vor dem Datenschutzlauf"],
    frist: "7 Tage (VORLAUF_TAGE)",
    gesetzlich: null,
    beleg: "Betreiberentscheidung 2026-12-03, S-3",
    freigabe: { wer: "Betreiber", wann: "2026-12-03" },
    wiederherstellung: "–" }),
  feeddaten: regel({ regelId: "AUFB-FEEDDATEN-01", status: "bestaetigt",
    arten: ["alte Kalender-Termine vom Gerät (feeddaten)"],
    frist: "sofort — ohne Zweck seit WP-24",
    gesetzlich: null,
    beleg: "WP-24: nichts liest sie mehr (Art. 5 Abs. 1 lit. c, e DSGVO)",
    wiederherstellung: "–" }),
  kalenderAltlinks: regel({ regelId: "AUFB-KALENDER-ALTLINK-01", status: "bestaetigt",
    arten: ["gesperrte Kalender-Altlinks (Feed ohne Herkunft, gesperrt ab dem Stichtag der Umstellung W80 F6)"],
    frist: "90 Tage nach wirksamer Sperrung (Stichtag des Betriebs); danach nur der Sperrnachweis (Prüfsumme, Sperrdatum) im Widerrufbuch",
    gesetzlich: null,
    beleg: "Betreiberentscheidung 2026-12-04 19:00, F16",
    freigabe: { wer: "Betreiber", wann: "2026-12-04" },
    wiederherstellung: "kein Wiederaufleben: Sperrnachweis unter CENTRIC_ZUSTAND, beim Abruf erneut angewandt" }),
  /* W205 (A-8): Missbrauchsschutz der Testbetriebe (provisionierung.mjs, W6e) — minimiert nach 12 Monaten. */
  testanspruch: regel({ regelId: "AUFB-TESTANSPRUCH-01", status: "vorlaeufig",
    arten: ["Anspruchsvermerke der Testbetriebe (testanspruch:, gepfefferter Prüfwert der Adresse und Kontokennung)"],
    frist: "12 Monate nach dem Anspruch (TESTANSPRUCH_MONATE)",
    gesetzlich: null,
    beleg: "Abschlussentscheidung 03.12.2026 A-8 „Missbrauchsschutz Testbetriebe minimiert 12 Monate“; Bestätigung durch den Betreiber offen",
    wiederherstellung: "nicht angewandt, solange vorläufig" }),
  spur: regel({ regelId: "AUFB-SPUR-01", status: "vorlaeufig",
    arten: ["Spur (centric-spur, Zugriffsprotokoll)"],
    frist: "30 Tage (SPUR_TAGE); Variante des Konzepts S-1 offen",
    gesetzlich: null,
    beleg: "Frist der Spur mit dem Konzept S-1 zu bestätigen",
    wiederherstellung: "–" }),
  /* RECHT-1 R-06: Das Kürzel der Herkunft (gepfefferte Prüfsumme der Adressgruppe) steht auch im Vermerk der
     Nachfassliste „selbststarts“ — bisher bis zur Löschung des Testraums (30 + 90 Tage). Entfernt wird nur dieses Feld;
     der Vermerk selbst folgt weiter dem Raum (raumloeschung.mjs). Durchgesetzt vom täglichen Lauf (spurfrist.mjs). */
  selbststartHerkunft: regel({ regelId: "AUFB-SELBSTSTART-HERKUNFT-01", status: "vorlaeufig",
    arten: ["Kürzel der Herkunft (herkunft) im Vermerk der Nachfassliste selbststarts"],
    frist: "30 Tage nach `angelegt` (SPUR_TAGE, dieselbe Frist wie die Spur)",
    gesetzlich: null,
    beleg: "mit AUFB-SPUR-01 zu bestätigen (RECHT-1 R-06)",
    wiederherstellung: "–" }),
  /* OP09 W4-2: Vorläufige Regeln für vertrags- und vorfallsbezogene Nebenablagen — bis zur Bestätigung im Regelregister keine Löschung. */
  vertragsKommunikation: regel({ regelId: "AUFB-VERTRAG-KOMM-01", status: "vorlaeufig",
    arten: ["SLA-Vertragsablage (sla:vertrag:*)", "Preiswiedervorlagen (preiswiedervorlage:vertrag:*)", "Vertragsbenachrichtigungen inkl. Exportanträge (vertragsbenachr:*, antraege)", "S-9-Löschfreigaben, Sperren und Nachweise (s9:*)", "zweckgebundene S-9-Kontaktsnapshots für bestätigte Löschungen (s9kontakt:*)", "KI-Pilotbudget-Kontingente, Anfragen und Änderungsverlauf (ki:pilot:*)"],
    frist: "offen — rechtliche Prüfung (S-9 / Vertrags- und Nachweispflichten) ausstehend",
    gesetzlich: null,
    beleg: "OP09 W4-2: vorläufig; keine Löschung bis zur Bestätigung und Freigabe über das Regelregister (um s9:*, s9kontakt:* und ki:pilot:* ergänzt)",
    wiederherstellung: "nicht angewandt, solange vorläufig (Nebenablagen bleiben bei Raumlöschung erhalten)" }),
  vorfallErstinformation: regel({ regelId: "AUFB-VORFALL-INFO-01", status: "vorlaeufig",
    arten: ["Vermerke zur Datenschutz-Vorfallerstinformation (vorfallinformation:*)"],
    frist: "offen — rechtliche Prüfung (Art. 33/34 DSGVO, Nachweispflicht) ausstehend",
    gesetzlich: null,
    beleg: "OP09 W4-2: vorläufig; keine Löschung bis zur Bestätigung und Freigabe über das Regelregister",
    wiederherstellung: "nicht angewandt, solange vorläufig (Nebenablage bleibt bei Raumlöschung erhalten)" }),
  vertragsAlarmStand: regel({ regelId: "AUFB-VERTRAG-ALARM-01", status: "vorlaeufig",
    arten: ["Tages-Deduplizierungsstände interner Vertragsalarme (vertragsalarm:*)"],
    frist: "offen — Betreiberentscheidung und Regelregister-Bestätigung ausstehend",
    gesetzlich: null,
    beleg: "OP09 W4-2: vorläufig; keine Löschung bis zur Bestätigung und Freigabe über das Regelregister",
    wiederherstellung: "nicht angewandt, solange vorläufig (Nebenablage bleibt bei Raumlöschung erhalten)" }),
});

/**
 * Status einer Regel am Stichtag: „bestaetigt“ oder „vorlaeufig“. Unbekanntes ist vorläufig (fail-closed).
 * @param {any} r  Eintrag der Tafel
 * @param {string} [heute]  JJJJ-MM-TT
 */
export function regelStatus(r, heute) {
  if (!r || typeof r !== "object") return "vorlaeufig";
  if (r.status === "regelstatus") return regelGeprueft(r.quelle, { heute }) ? "bestaetigt" : "vorlaeufig";
  return r.status === "bestaetigt" ? "bestaetigt" : "vorlaeufig";
}

/**
 * Darf die Regel löschen? Fehlt sie in der Tafel → nein.
 * @param {Record<string, any>} regeln
 * @param {string} name
 * @param {string} [heute]
 */
export function loeschtRegel(regeln, name, heute) {
  return !!regeln && Object.prototype.hasOwnProperty.call(regeln, name) && regelStatus(regeln[name], heute) === "bestaetigt";
}

/**
 * Die Sperren für aufbewahrung.mjs (vorschau/raeumen, Option `gesperrt`): Arten, deren Regel vorläufig ist.
 * Moduldaten und Modulprotokoll sperrt aufbewahrung.mjs selbst nach ihrem Regelstatus.
 * @param {Record<string, any>} regeln
 * @param {string} [heute]
 * @returns {Set<"plan"|"stamm"|"grund"|"planerRueckgaengig">}
 */
export function gesperrteArten(regeln, heute) {
  /** @type {Set<any>} */
  const s = new Set();
  if (!loeschtRegel(regeln, "plandaten", heute)) s.add("plan");
  if (!loeschtRegel(regeln, "stammdaten", heute)) s.add("stamm");
  if (!loeschtRegel(regeln, "gruende", heute)) s.add("grund");
  if (!loeschtRegel(regeln, "planerRueckgaengig", heute)) s.add("planerRueckgaengig");
  return s;
}

/** Namen der Regeln, die am Stichtag vorläufig sind (für Vermerk und Bericht). */
export function vorlaeufigeRegeln(regeln, heute) {
  return Object.keys(regeln || {}).filter((n) => !loeschtRegel(regeln, n, heute)).sort();
}

/* W205 (A-8 „Löschung erst nach Bestätigung“): Laufzeitregister der Regelfreigaben — LESEMODELL. Je Regel Regel-ID,
   Status, wer, wann. Der Status kommt allein aus der Tafel (regelStatus); `freigabe` (wer, wann) ist nur der Beleg einer
   dokumentierten Entscheidung und hebt nie an. Einen Schreibweg gibt es bewusst nicht: „bestätigt“ zu setzen verlangte
   den Betreiber mit frischem zweitem Faktor und eine Regel für das Zurückspielen von Sicherungen (Betreiberfrage). */
const TAG_FORM = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @param {Record<string, any>} regeln @param {string} [heute]
 * @returns {Array<{name: string, regelId: string|null, status: string, wer: string, wann: string|null, quelle: "vorgabe"}>}
 */
export function regelRegister(regeln, heute) {
  return Object.entries(regeln || {}).map(([name, r]) => {
    const status = regelStatus(r, heute);
    const f = r && r.freigabe && typeof r.freigabe === "object" ? r.freigabe : null;
    const belegt = status === "bestaetigt" && f && typeof f.wer === "string" && f.wer.trim() && TAG_FORM.test(String(f.wann));
    const geprueftAm = r && r.status === "regelstatus" && r.quelle && typeof r.quelle.geprueftAm === "string" ? r.quelle.geprueftAm.slice(0, 10) : null;
    return {
      name, regelId: r && r.regelId ? String(r.regelId) : null, status,
      wer: belegt ? String(f.wer) : r && r.status === "regelstatus" ? "Regelstatus (regelstatus.mjs)" : "Vorgabe im Code",
      wann: belegt ? String(f.wann) : status === "bestaetigt" && geprueftAm && TAG_FORM.test(geprueftAm) ? geprueftAm : null,
      quelle: "vorgabe",
    };
  });
}

/** Alle Regeln bestätigt — nur für Prüfungen und die Zählvorschau („was löschte der Lauf, wäre alles bestätigt?“). */
export function alleBestaetigt(regeln = LOESCHREGELN) {
  return Object.freeze(Object.fromEntries(Object.entries(regeln).map(([n, r]) => [n, Object.freeze({ ...r, status: "bestaetigt" })])));
}

const QUELLEN_REGELNAMEN = Object.freeze(["moduldaten", "modulprotokoll", "lohnunterlagen", "uebergaben"]);
const REGELFRIST_ZUORDNUNG = Object.freeze([
  ["plandaten", "plandatenMonate"],
  ["stammdaten", "stammdatenMonate"],
  ["gruende", "gruendeMonate"],
]);

/**
 * Extrahiert die Regelstatus-Quellen (`moduldaten`, `modulprotokoll`, `lohnunterlagen`, `uebergaben`) einer Tafel
 * für `vorschau(..., { regeln })` und `raeumen(..., { regeln })`.
 * Ist ein Eintrag explizit auf `status === "vorlaeufig"` zurückgestuft, wird `pruefstatus: "vorlaeufig"` erzwungen.
 * @param {Record<string, any>} tafel
 */
export function regelnFuer(tafel) {
  const t = tafel && typeof tafel === "object" ? tafel : {};
  /** @type {Record<string, any>} */
  const aus = {};
  for (const name of QUELLEN_REGELNAMEN) {
    const r = t[name];
    if (!r || typeof r !== "object" || !r.quelle || typeof r.quelle !== "object") continue;
    aus[name] = r.status === "vorlaeufig" && r.quelle.pruefstatus !== "vorlaeufig"
      ? { ...r.quelle, pruefstatus: "vorlaeufig" }
      : r.quelle;
  }
  return aus;
}

/**
 * Wendet optionale `regelfristMonate`-Untergrenzen einer Tafel (`plandaten`, `stammdaten`, `gruende`) temporär für
 * die Berechnung in `vorschau()`/`raeumen()` an (nie als Kürzung, immer `Math.max(betriebFrist, regelfristMonate)`).
 * Hat keine Regel eine höhere Untergrenze, wird exakt dieselbe Referenz `m` zurückgegeben.
 * @param {any} m
 * @param {Record<string, any>} tafel
 */
export function mandantMitRegelfristen(m, tafel) {
  if (!m || typeof m !== "object" || !tafel || typeof tafel !== "object") return m;
  const basis = fristen(m);
  let geaendert = false;
  const altAufb = m.aufbewahrung && typeof m.aufbewahrung === "object" && !Array.isArray(m.aufbewahrung) ? m.aufbewahrung : {};
  const aufb = { ...altAufb, ...basis };
  for (const [regelName, feld] of REGELFRIST_ZUORDNUNG) {
    const r = tafel[regelName];
    const minMonate = r && typeof r === "object" && Number.isInteger(r.regelfristMonate) && r.regelfristMonate >= 1
      ? r.regelfristMonate
      : null;
    if (minMonate !== null && minMonate > basis[feld]) {
      aufb[feld] = minMonate;
      geaendert = true;
    }
  }
  return geaendert ? { ...m, aufbewahrung: aufb } : m;
}

/**
 * Stellt nach `raeumen(mandantMitRegelfristen(m, tafel), ...)` die ursprünglichen Fristeinstellungen des Betriebs
 * wieder her, während `zuletztGeraeumt` und `zuletztGesperrt` aus dem Räumlauf erhalten bleiben.
 * @param {any} geraeumtMandant
 * @param {any} originalMandant
 */
export function aufbewahrungNachRaeumen(geraeumtMandant, originalMandant) {
  if (!geraeumtMandant || !originalMandant || geraeumtMandant === originalMandant) return geraeumtMandant;
  const origFristen = fristen(originalMandant);
  const gAufb = geraeumtMandant.aufbewahrung && typeof geraeumtMandant.aufbewahrung === "object"
    ? geraeumtMandant.aufbewahrung
    : {};
  return {
    ...geraeumtMandant,
    aufbewahrung: {
      ...origFristen,
      ...(gAufb.zuletztGeraeumt ? { zuletztGeraeumt: gAufb.zuletztGeraeumt } : {}),
      ...(Array.isArray(gAufb.zuletztGesperrt) && gAufb.zuletztGesperrt.length ? { zuletztGesperrt: gAufb.zuletztGesperrt } : {}),
    },
  };
}
