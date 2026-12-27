/* ==========================================================================
   AUSKUNFT NACH ARTIKEL 15 DSGVO — serverseitig, maschinenlesbar

   Bis November 2026 baute die Oberfläche die Auskunft selbst (App.jsx,
   datenauskunft) — aus dem Bestand, den sie gerade in der Hand hatte. Darin
   fehlten die Stempeldaten samt Ortsbefund, die Markierungen, die
   Protokolleinträge zur Person und alles, was gar nicht im Bestand liegt
   (Push-Anmeldung, Kalenderverweis, Konto). Und sie war Text, nicht
   maschinenlesbar.

   Hier entsteht sie auf dem Server, aus dem streng gelesenen Bestand, als
   JSON (Art. 15 Abs. 3 Satz 3: „in einem gängigen elektronischen Format").

   Wer was bekommt — keine Erweiterung der Rechte:

   - Die betroffene Person über sich selbst: ihr Personendatensatz
     vollständig; ihre Stempel mit Ortsbefund (Koordinaten werden nicht
     gespeichert), Ist-Zeiten, Planabweichungen und der geplante Dienst der
     letzten und nächsten Monate; Abwesenheiten mit Anmerkung; die eigenen
     Anträge ganz, fremde Anträge, an denen sie als Tauschpartner beteiligt
     ist, nur im Gerüst (ohne die antragstellende Person, A5); Planänderungen, Mitteilungen und Notrufe an sie;
     die eigenen Einträge in den Sammlungen, die auch /api/bestand ihr allein
     zeigt (Wünsche, Einsprüche, Fahrzeiten, Checks, Ansichten, Kompetenzen,
     Einarbeitung, Betriebsmittel, Sondereinsätze, Bewerbungen auf
     Ausschreibungen); Einträge im Betriebsprotokoll mit ihrer Kennung; ihr
     Konto ohne Geheimnisse; die Protokollzeilen ihrer eigenen Vorgänge und
     die Auskünfte, die die Leitung über sie erteilt hat (Empfänger, Art. 15
     Abs. 1 lit. c); ob Push-Anmeldung und Kalenderverweis bestehen.
     Was fehlt, sagt der Hinweis ausdrücklich.
   - Die Leitung (und „kunde", dieselben Rollen wie bei Sicherungen) für eine
     Person des eigenen Betriebs, auf Anfrage dieser Person: genau das, was
     die Leitung ohnehin sieht (bestandFuerRolle) — kein Protokoll (das sieht
     sonst nur der Betreiber), kein Push- und Kalenderstatus, kein Konto,
     keine persönlichen Anzeige- und Benachrichtigungseinstellungen (seit 2026-12-01 nicht in ihrer Sicht).
   - Niemand sonst. Der Betreiber nicht, andere Rollen nur für sich selbst.
   ========================================================================== */

import { fristen } from "./aufbewahrung.mjs";
import { nachweiseFuerAuskunft, NACHWEIS_AUSKUNFT_HINWEIS } from "./einsatz-nachweis.mjs";
import { geplanterDienst, heuteBerlin, tagePlus } from "./zeiterfassung.mjs";
import { accountLesenPerId } from "./accounts.mjs";
import { BESTAETIGUNG_FELDER, wachbuchEigene, MODELL_FELDER_EIGEN, entwurfLesesicht } from "./sicht.mjs";
import { modulprotokollPositiv } from "./branchenmodule.mjs";
import { fassungenImZeitraum } from "./schichtmodell-kern.mjs";
import { schichtmodellPflegeAn, schichtmodellWirkungAn } from "./schalter.mjs";
/* Eingefrorenes Ist mit aufgelöster Dienstart (Schema 2 verweist auf das Verzeichnis des Monats, WP-16 Nachtrag). */
import { eingefrorenFuerPerson } from "./isteinfrieren.mjs";
import { planhistorieFuerPerson } from "./planhistorie.mjs";
import { NACHTRAG_FELD, nachtraegeFuerAuskunft, NACHTRAG_AUSKUNFT_HINWEIS } from "./plan-nachtrag-daten.mjs";

export const AUSKUNFT_FORMAT = "centric-auskunft";
export const AUSKUNFT_FASSUNG = 2;

/**
 * Erläuterung der Zeitfelder an Stempeln mit Zeitmodell 2 (WP-ZEIT, ZEIT-B Stufe 1; Vertrag 8.2: „Feldbeschreibung in die
 * Auskunftserläuterung“). Die Auskunft nennt sie nur, wenn mindestens ein Stempel der Person diese Felder trägt; ohne
 * Zeitmodell-2-Daten ist die Auskunft unverändert. Die Felder sind eigene Daten der Person (Art. 15 DSGVO).
 */
export const STEMPEL_ZEITFELDER_LEGENDE = Object.freeze({
  zeitmodell: "2 = dieser Stempel trägt die Zeitfelder unten; ohne dieses Feld gilt die bisherige Erfassung (Beginn und Ende als Uhrzeit, Zeitpunkt in startAm und endeAm).",
  zeitzone: "Zeitzone des Betriebs, nach der der Kalendertag bestimmt wurde (derzeit Europe/Berlin); nicht die Zeitzone deines Geräts, die nicht gespeichert wird.",
  zeitzonenVersion: "Version der Zuordnung von Zeitpunkt zu Zeitzone zum Zeitpunkt des Stempelns.",
  startKalendertag: "Betrieblicher Kalendertag des Beginns (JJJJ-MM-TT) in der Zeitzone des Betriebs.",
  endeKalendertag: "Betrieblicher Kalendertag des Endes (JJJJ-MM-TT) in der Zeitzone des Betriebs; bei einem Dienst über Mitternacht der Folgetag.",
  zeitStart: "Zeitangaben zum Beginn (zeitEnde: zum Ende): quelle = woher der gespeicherte Zeitpunkt stammt (eingang = Uhr des Servers beim Stempeln; geraet, geraet_berichtigt, geraet_ungeprueft, eingang_ersatz = Angaben deines Geräts beim Stempeln ohne Netz, gegebenenfalls berichtigt oder durch die Serverzeit ersetzt); eingegangenAm = Zeitpunkt, zu dem der Server das Ereignis erhielt; geraetAm, gesendetAm, versatzMs = Zeitangaben deines Geräts und deren Abstand zur Serverzeit (ohne Netz erfasst; beim Stempeln mit Netz nur geraetAm und gesendetAm und nur bei aktiver Plausibilitätsprüfung, maßgeblich bleibt die Uhr des Servers); aufBeginnBegrenzt = das Ende lag vor dem Beginn und wurde auf den Beginn gesetzt.",
  plaus: "Nur falls eine technische Plausibilitätsprüfung der Gerätezeit aktiv war und etwas auffiel: gruende = Art der Auffälligkeit, deltaMs = gemessene Abweichung in Millisekunden. Zweck ist ausschließlich die Datenintegrität der Zeit; es ist keine Bewertung von Verhalten oder Leistung, und es wird nicht je Person ausgewertet. Die Leitung bestätigt eine so gekennzeichnete Zeit.",
});
const mitZeitfeldern = (stempel) => stempel.some((s) => s && typeof s === "object" && (s.zeitmodell !== undefined || s.zeitStart !== undefined || s.zeitEnde !== undefined));

/**
 * Erklärung der Kurzfelder im eingefrorenen Ist (`istEingefroren`, WP-16; Nachtrag dritter Review N-b). Schlüssel
 * „Person|JJJJ-MM-TT" sind Tage, „Person|JJJJ-MM" Monatswerte zum Monatsabschluss.
 */
export const IST_EINGEFROREN_LEGENDE = Object.freeze({
  datum: "JJJJ-MM-TT: ein Tag (Felder unter „tag“); JJJJ-MM: Werte des Monats, wie sie beim Monatsabschluss galten (Felder unter „monat“).",
  tag: Object.freeze({
    da: "Dienstart, wie sie an dem Tag galt (Name, Beginn, Ende, Pause, Form)",
    d: "Verweis auf die Dienstart im Verzeichnis des Monats (aufgelöst als da)",
    std: "Ist-Stunden des Dienstes",
    e: "1 = gültige Ist-Zeit (aus Stempeln oder Eintrag, nicht zwingend geprüft), sonst Planzeit",
    p: "1 = Ist-Zeit war beim Abschluss zur Prüfung offen",
    a: "Abwesenheitsarten des Tages",
    pl: "1 = an dem Tag war nach Schichtfolge ein Dienst geplant",
    w: "Wochenstunden für die Gutschrift der Abwesenheit",
    gs: "Gutschrift der Abwesenheit in Stunden nach der hinterlegten Arbeitszeitverteilung (ohne Schichtfolge)",
    gt: "Gutschrift der Abwesenheit in Stunden in Höhe des Tagessolls nach der Schichtfolge",
    vo: "1 = ohne Schichtfolge und ohne hinterlegte Arbeitszeitverteilung: Gutschrift ungeklärt",
    u: "Einheit (Wohnbereich/Abteilung) an dem Tag",
  }),
  monat: Object.freeze({
    s: "Soll-Stunden des Monats",
    z: "Zuschlagsstunden [Nacht, Sonntag, Feiertag, Samstag]",
    zh: "Davon ohne gültige Ist-Zeit: {p: nach Plan, v: nach Plan, Ist-Eintrag nicht übernommen} je [Nacht, Sonntag, Feiertag, Samstag]",
    nn: "Zahl der Nachtdienste",
    i: "1 = im Monat an mindestens einem Tag im Beschäftigungsverhältnis (Lohnausgabe; in Alt-Abschlüssen vor A-5 Variante A: am 28. des Monats)",
    u: "Einheit zu Monatsbeginn",
    g: "geleistete Stunden (gewertet)",
    gg: "gutgeschriebene Stunden (bezahlte Abwesenheit)",
    ig: "Ist-Stunden gesamt",
    k: "Stundenkonto zum Monatsende (mit Übertrag und Vormonaten des Jahres)",
    ue: "Übertrag aus dem Vorjahr, mit dem das Konto gerechnet wurde",
    uj: "Jahreswechsel: {v: Saldo zum 31.12. des Vorjahres, n: nicht übertragene Stunden, r: Regel des Betriebs}",
    sa: "Startsaldo aus der Zeit vor CENTRIC, mit dem das Konto gerechnet wurde: {ab: Tag des Kontobeginns, h: Stunden}",
    br: "Stunden [Bereitschaftsdienst, Rufbereitschaft]",
    nm: "[Personalnummer, Nachname, Vorname] für die Lohnausgabe",
  }),
});

/** Rollen, die für eine andere Person des eigenen Betriebs Auskunft erstellen dürfen. */
export const AUSKUNFT_FUER_ANDERE = Object.freeze(["leitung", "kunde"]);

/** Spur-Zeilen der letzten so vielen Tage — so lange bleibt die Spur liegen (schutz.mjs). */
export const PROTOKOLL_TAGE = 30;

const gleich = (a, b) => a !== undefined && a !== null && a !== "" && b !== undefined && b !== null && b !== "" && String(a) === String(b);
const eigenerSchluessel = (pid) => (k) => gleich(String(k).split("|")[0], pid);
const nachTag = (obj, pid) => Object.entries(obj && typeof obj === "object" ? obj : {})
  .filter(([k]) => eigenerSchluessel(pid)(k))
  .map(([k, v]) => ({ datum: String(k).split("|").slice(1).join("|"), ...(v && typeof v === "object" ? v : { wert: v }) }))
  .sort((a, b) => a.datum.localeCompare(b.datum));
const liste = (w) => (Array.isArray(w) ? w : []);
const eigene = (w, pid) => liste(w).filter((x) => x && gleich(x.personId, pid));

/** Nach dem Monatsabschluss abgewiesene Stempel einer Person (einzeln und nur gezählt), je Monat — ohne die Abschlussdetails. */
function abgewieseneStempel(w, pid) {
  const aus = [];
  for (const [monat, e] of Object.entries(w && typeof w === "object" && !Array.isArray(w) ? w : {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (!e || typeof e !== "object") continue;
    for (const x of eigene(e.abgewiesen, pid))
      aus.push({ monat, datum: x.datum, art: x.art, zeit: x.zeit ?? null, zeitAm: x.zeitAm ?? null, offline: !!x.offline,
        eingegangen: x.am ?? null, anzahl: Number(x.anzahl) || 1, ...(x.abschnitt === 2 ? { abschnitt: 2 } : {}) });
    const z = e.abgewiesenGezaehlt && typeof e.abgewiesenGezaehlt === "object" ? e.abgewiesenGezaehlt[String(pid)] : undefined;
    if (Number(z) > 0) aus.push({ monat, nurGezaehlt: Number(z) });
  }
  return aus;
}

/** Die eigenen Einträge einer Sammlung — als Liste (personId) oder als Objekt (Schlüssel „pid|…"). */
function eigeneAus(wert, pid) {
  if (Array.isArray(wert)) return eigene(wert, pid);
  if (wert && typeof wert === "object") return nachTag(wert, pid);
  return [];
}

/* Sammlungen, die /api/bestand einer Person nur mit ihren eigenen Einträgen
   zeigt (sicht.mjs, NUR_EIGENE bzw. reduziert auf Eigenes). */
const EIGENE_SAMMLUNGEN = ["wuensche", "einspruenge", "fahrzeiten", "checks", "ansichten", "notrufe",
  "kompetenzen", "einarbeitung", "betriebsmittel", "sondereinsaetze", "urlaubsrunde", "selbstplanung"];

/** Was diese Auskunft ausdrücklich nicht enthält. */
const LUECKEN_SELBST = [
  "Sitzungen und angemeldete Geräte (nur das Konto selbst ist enthalten)",
  "Protokollzeilen, in denen andere über dich gehandelt haben — außer erteilten Auskünften; das Protokoll "
    + "verzeichnet, wer handelt, nicht über wen",
  "Einträge im Betriebsprotokoll ohne deine Personenkennung (Freitexte mit Namen werden nicht durchsucht)",
  "Inhalte von Sicherungskopien (sie enthalten dieselben Daten wie der Bestand zum Zeitpunkt der Sicherung)",
  `Protokollzeilen, die älter als ${PROTOKOLL_TAGE} Tage sind (sie werden gelöscht)`,
  "bei Auskünften, die die Leitung über dich erteilt hat: wer genau und von wo (nur Rolle, Zeit und Art)",
  "Bestätigungen, die du selbst für andere Personen abgegeben hast (sie betreffen deren Daten); die Zählwerte "
    + "für den Betriebsrat enthalten keine Einzeldaten",
];

/* Bestätigungsprotokoll (WP-10, Sammlung bestaetigungen): Einträge ÜBER die
   Person. In der eigenen Auskunft ohne Namen und Kennung der bestätigenden
   Person — nur deren Rolle (wie N-2 bei den Protokollzeilen). Die Leitung
   bekommt die Felder ihrer eigenen Sicht. */
const BESTAETIGUNG_SELBST = BESTAETIGUNG_FELDER.filter((f) => f !== "durch" && f !== "durchId");
const felder = (o, liste) => Object.fromEntries(liste.filter((f) => f in o).map((f) => [f, o[f]]));

/* Schichtmodelle je Person (IMP-6, ENTSCHEIDUNGSLISTE P2-25, Betreiberentscheidung 2026-11-25: Variante C).
   - Die Definition (Kennung, Name, Zyklustage — wie die Sicht der Beschäftigten, MODELL_FELDER_EIGEN) der Modelle, die
     eine eigene Zuordnung nennt, steht in der Auskunft: ohne sie ist die Zuordnung nicht verständlich.
   - In der eigenen Auskunft steht an einer Zuordnung statt der Kennung der handelnden Person (`geaendertVon`) nur
     deren Rolle (`geaendertVonRolle`, aus dem Personendatensatz; unbekannt: weggelassen) — wie bei den Bestätigungen
     (N-2). Die Auskunft durch die Leitung bleibt beim gespeicherten Datensatz (die Leitung sieht ihn ohnehin). */
const ZUORDNUNGEN = "schichtmodellZuordnungen";
const PERSON_GEHEIMNISSE = Object.freeze(["kalenderGeheim", "kalenderVerweis", "kalenderStand", "pushSchluessel", "zustellung"]);
function personOhneGeheimnisse(p) {
  if (!eintrag(p)) return p;
  let neu = null;
  for (const f of PERSON_GEHEIMNISSE) {
    if (f in p) {
      if (!neu) neu = { ...p };
      delete neu[f];
    }
  }
  return neu || p;
}
const eintrag = (x) => !!x && typeof x === "object" && !Array.isArray(x);
function schichtmodelleDerPerson(m, p) {
  const ids = new Set(liste(p && p[ZUORDNUNGEN]).filter(eintrag).map((z) => z.modellId)
    .filter((id) => (typeof id === "string" || typeof id === "number") && String(id) !== "betrieb").map(String));
  return liste(m.schichtmodelle).filter((x) => eintrag(x) && ids.has(String(x.id))).map((x) => felder(x, MODELL_FELDER_EIGEN));
}
/* W209 (N-10, Betreiberentscheidung 06.12.2026): die Fassungen der EIGENEN Modelle, die im Zeitraum einer eigenen Zuordnung
   galten — { gueltigAb, tage }, sonst nichts (keine Kennung der ändernden Person, keine Zeit). DUNKEL: nur mit einem der
   bestehenden Schichtmodell-Schalter (CENTRIC_SCHICHTMODELL_PFLEGE, CENTRIC_SCHICHTMODELL_WIRKUNG); sonst fehlt das Feld. */
function fassungenDerPerson(m, p) {
  if (!(schichtmodellPflegeAn() || schichtmodellWirkungAn())) return null;
  const nachModell = new Map();
  for (const z of liste(p && p[ZUORDNUNGEN]).filter(eintrag)) {
    if ((typeof z.modellId !== "string" && typeof z.modellId !== "number") || String(z.modellId) === "betrieb") continue;
    const k = String(z.modellId);
    nachModell.set(k, [...(nachModell.get(k) || []), { ab: typeof z.gueltigAb === "string" ? z.gueltigAb : null, bis: typeof z.gueltigBis === "string" ? z.gueltigBis : null }]);
  }
  const aus = {};
  for (const [id, zeitraeume] of nachModell) {
    const f = fassungenImZeitraum(m, id, zeitraeume);
    if (f.length) aus[id] = f;
  }
  return Object.keys(aus).length ? aus : null;
}
function zuordnungenOhneKennungDritter(m, p) {
  if (!eintrag(p) || !Array.isArray(p[ZUORDNUNGEN])) return p;
  const rolleVon = (id) => {
    const x = liste(m.personen).find((q) => eintrag(q) && gleich(q.id, id));
    return x && typeof x.rolle === "string" && x.rolle ? x.rolle : null;
  };
  return { ...p, [ZUORDNUNGEN]: p[ZUORDNUNGEN].map((z) => {
    if (!eintrag(z) || !("geaendertVon" in z)) return z;
    const { geaendertVon, ...rest } = z;
    const r = rolleVon(geaendertVon);
    return r ? { ...rest, geaendertVonRolle: r } : rest;
  }) };
}

/* A5 (Betreiberentscheidung 04.12.2026 Nr. 7, Art. 15 Abs. 4 DSGVO): Angaben zu anderen Personen stehen in der Auskunft
   nur im erforderlichen Zusammenhang eigener Anträge und an die Person gerichteter Mitteilungen. Sonst: wer gehandelt
   hat, nur als Rolle (wie N-2 bei Bestätigungen und Protokollzeilen); fremde Anträge, an denen die Person als Partnerin
   beteiligt ist, nur im Gerüst ohne die antragstellende Person. Gilt für beide Umfänge — auch die Auskunft der Leitung
   geht an die Person. Ausnahmefälle (Rechte der Person oder Dritter) entscheidet die Leitung im Einzelfall. */
export const DRITTDATEN_HINWEIS = "Angaben zu anderen Personen enthält diese Auskunft nur in deinen eigenen Anträgen und in "
  + "Mitteilungen an dich. Wer sonst an deinen Daten gehandelt hat (etwa eine Zeitkorrektur oder die Bearbeitung einer "
  + "Krankmeldung), steht nur mit der Rolle da. Brauchst du im Einzelfall mehr, wende dich an die Leitung: Sie prüft, ob "
  + "Rechte anderer Personen entgegenstehen.";
const nurRolle = (w, pid) => (eintrag(w) && !gleich(w.personId, pid) ? (typeof w.rolle === "string" && w.rolle ? { rolle: w.rolle } : {}) : w);
/** Stempel: an Korrekturen anderer nur deren Rolle (die Anträge der Person bleiben ganz — eigener Antrag). */
const stempelOhneDritte = (liste_, pid) => liste_.map((s) => (eintrag(s) && Array.isArray(s.korrekturen)
  ? { ...s, korrekturen: s.korrekturen.map((k) => (eintrag(k) && "wer" in k ? { ...k, wer: nurRolle(k.wer, pid) } : k)) } : s));
/** Krankmeldungen: im Verlauf ohne die Kennung anderer handelnder Personen (Rolle und Funktion bleiben). */
const krankOhneDritte = (liste_, pid) => liste_.map((k) => (eintrag(k) && Array.isArray(k.verlauf)
  ? { ...k, verlauf: k.verlauf.map((v) => {
    if (!eintrag(v) || v.von === undefined || v.von === null || gleich(v.von, pid)) return v;
    const { von: _v, ...rest } = v; // eslint-disable-line no-unused-vars
    return rest;
  }) } : k));

/**
 * P18-6 (mit P18-10 a): Quelle der Auskunft, die die Leitung über eine andere Person erstellt — ihre Sicht, dazu der Entwurf in ihrer
 * Lesesicht (sicht.mjs entwurfLesesicht: dunkel, nur Planung und Leitung, nie die Altrolle „kunde“). Damit nennt die Auskunft die
 * Entwurfszellen der Person wie die Selbstauskunft (gekennzeichnet, ohne `von`). Ohne Schalter oder Marke: die Sicht unverändert.
 * @param {any} sichtM Betrieb in der Sicht der Leitung @param {any} rohM gespeicherter Betrieb @param {any} sitzung @param {any} [an] Schalter — nur für Prüfungen
 */
export function auskunftQuelleLeitung(sichtM, rohM, sitzung, an = undefined) {
  if (!sichtM || typeof sichtM !== "object") return sichtM;
  const e = entwurfLesesicht(rohM, sitzung, an);
  return e && e.entwurfAbweichungen ? { ...sichtM, entwurfAbweichungen: e.entwurfAbweichungen } : sichtM;
}

/**
 * Baut die Auskunft.
 * @param {object} m  der Betrieb (vollständig bzw. in der Sicht der anfragenden Leitung)
 * @param {object} person  der Personendatensatz aus m
 * @param {{ raum: string, erstellt: string, umfang: "selbst"|"leitung", protokoll?: object[],
 *   push?: boolean, kalender?: boolean, mailBestaetigtAm?: string|null, konto?: object|null, eigeneSicht?: object|null, zustellprotokoll?: object[]|null,
 *   berichtigungen?: object[]|null, aenderungsstand?: object|null, einsatzNachweise?: any[], planhistorie?: any[], rueckmeldungen?: any[] }} o
 *   `eigeneSicht`: derselbe Betrieb in der Sicht einer Beschäftigten (bestandFuerRolle) —
 *   aus ihr kommen die Sammlungen mit eigenen Einträgen, ohne Daten Dritter.
 */
export function auskunftBauen(m, person, { raum, erstellt, umfang, protokoll = [], push = false, kalender = false, mailBestaetigtAm = null,
  konto = null, eigeneSicht = null, zustellprotokoll = null, berichtigungen = null, aenderungsstand = null,
  einsatzNachweise = [], planhistorie = [], rueckmeldungen = [] }) {
  const pid = person.id;
  const selbst = umfang === "selbst";
  const abweichungen = Object.entries(m.abweichungen || {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], dienst: v }))
    .sort((a, b) => a.datum.localeCompare(b.datum));
  /* Entwurfszellen (WP-23 Option C, P18-3b): nur die eigenen, gekennzeichnet „Entwurf, nicht veröffentlicht“, ohne `von`
     (Angabe über eine andere Person, wie PR-B uebernommenVon). wert null = Abweichung entfernen, die Schichtfolge greift. */
  const zk = (x) => (typeof x === "string" ? x : null);
  const entwurfszellen = Object.entries(m.entwurfAbweichungen && typeof m.entwurfAbweichungen === "object" ? m.entwurfAbweichungen : {})
    .filter(([k, z]) => eigenerSchluessel(pid)(k) && z && typeof z === "object" && !Array.isArray(z))
    /* Nr. 4 (Betreiberentscheidung 04.12.2026): jede Zelle eindeutig „unveröffentlicht“ — auch ohne den Hinweis gelesen. */
    .map(([k, z]) => ({ datum: String(k).split("|")[1], status: "unveröffentlicht", entwurf: zk(z.wert), veroeffentlicht: zk(z.basis), herkunft: zk(z.herkunft), am: zk(z.am),
      /* Tageszuordnung des Entwurfsdiensts (nur, wenn die Zelle eine trägt): eigene Angabe, wie `einsatzbereiche`. */
      ...(typeof z.einheit === "string" ? { einheit: z.einheit } : {}) }))
    .sort((a, b) => a.datum.localeCompare(b.datum));
  /* Einteilungen auf Posten (WP-19, modul-posten.mjs): nur die eigenen Einträge. */
  const postenzuordnungen = Object.entries(m.postenPlan || {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], posten: v }))
    .sort((a, b) => a.datum.localeCompare(b.datum));
  /* Tageszuordnung zum Einsatzbereich (E-15, einsatzbereiche.mjs): nur die eigenen Einträge. */
  const einsatzbereiche = Object.entries(m.einsatzbereiche && typeof m.einsatzbereiche === "object" ? m.einsatzbereiche : {})
    .filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|").pop(), einheit: v }))
    .sort((a, b) => a.datum.localeCompare(b.datum));
  /* Tageszuordnung zum Einsatzort (Geo P2, ISSUE:12): nur die eigenen Einträge, ohne Wann/Wer oder Koordinaten. */
  const einsatzortAm = Object.entries(m.einsatzortAm && typeof m.einsatzortAm === "object" && !Array.isArray(m.einsatzortAm) ? m.einsatzortAm : {})
    .filter(([k, v]) => eigenerSchluessel(pid)(k) && v && typeof v === "object" && !Array.isArray(v))
    .map(([k, v]) => ({ datum: String(k).split("|").pop(), ortModus: zk(v.ortModus),
      ...(typeof v.einsatzortId === "string" ? { einsatzortId: v.einsatzortId } : {}),
      ...(typeof v.dienstId === "string" ? { dienstId: v.dienstId } : {}) }))
    .sort((a, b) => a.datum.localeCompare(b.datum));
  /* Zuordnung zu Bereichen (WP-19, modul-bereichsplan.mjs): nur die eigenen Einträge. */
  const bereichszuordnungen = Object.entries(m.bereichsPlan || {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], bereich: v }))
    .sort((a, b) => a.datum.localeCompare(b.datum));
  /* Branchenmodule Wachbuch, Bereitschaftsdienst, Funktionsdienst, Rotation (WP-19): nur die eigenen Einträge.
     Wachbuch: ohne den Text (Rechte Dritter, Art. 15 Abs. 4 DSGVO) — vorläufig, Betreiberentscheidung nötig. */
  const modulEintraege = (w) => (w && typeof w === "object" && !Array.isArray(w) ? Object.values(w) : []).filter((x) => x && typeof x === "object");
  /* Dieselbe Auswahl wie die Sicht der Beschäftigten (sicht.mjs, wachbuchEigene): die Auskunft nennt nie andere Einträge
     als die, die die Person selbst sieht; sie lässt nur den Text weg (restriktiver). */
  const wachbucheintraege = modulEintraege(wachbuchEigene(m.wachbuch, { ich: pid }))
    .map((x) => felder(x, ["id", "datum", "uhrzeit", "objektId", "art", "einheitId", "erfasst", "nachtragZu"]))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)) || String(a.uhrzeit).localeCompare(String(b.uhrzeit)) || String(a.id).localeCompare(String(b.id)));
  const nachweise = nachweiseFuerAuskunft(einsatzNachweise, pid,
    new Map((m.personen || []).filter((p) => p && typeof p === "object" && p.rolle).map((p) => [String(p.id), String(p.rolle)])));
  const bereitschaftsdienste = Object.entries(m.bereitschaft || {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], eintrag: v }))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const funktionszuordnungen = Object.entries(m.funktionsPlan || {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], funktion: v }))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const tourenzuordnungen = Object.entries(m.tourenPlan && typeof m.tourenPlan === "object" ? m.tourenPlan : {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], tour: v }))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const wellenzuordnungen = Object.entries(m.wellenPlan && typeof m.wellenPlan === "object" ? m.wellenPlan : {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], welle: v }))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const revierzuordnungen = Object.entries(m.revierPlan && typeof m.revierPlan === "object" ? m.revierPlan : {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], revier: v }))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const wechselzuordnungen = Object.entries(m.wechselPlan && typeof m.wechselPlan === "object" ? m.wechselPlan : {}).filter(([k]) => eigenerSchluessel(pid)(k))
    .map(([k, v]) => ({ datum: String(k).split("|")[1], wechselgruppe: v }))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const rotationen = modulEintraege(m.rotationen).filter((x) => gleich(x.personId, pid))
    .sort((a, b) => String(a.von).localeCompare(String(b.von)) || String(a.id).localeCompare(String(b.id)));
  /* Modulprotokoll (WP-19.0): was die Person selbst an Branchenmodulen geschaltet, bestätigt oder
     als Regelwert gesetzt hat (Leitung, Kundenrolle) — nach Positivkatalog: ohne Grund und Aktenzeichen
     des Ausnahmewegs (ein Altstand mit Freitext könnte eine andere Person nennen; zweiter Opus-Review M4). */
  const modulhandlungen = modulprotokollPositiv((m.einstellungen && Array.isArray(m.einstellungen.modulprotokoll) ? m.einstellungen.modulprotokoll : [])
    .filter((x) => x && typeof x === "object" && gleich(x.von, pid)));
  /* Der Plan, wie er sich aus Schichtfolge, Teilzeit, Abweichungen und
     Abwesenheiten ergibt — vom vorletzten bis zum übernächsten Monat. */
  const heute = heuteBerlin(new Date(erstellt));
  const plan = [];
  for (let d = tagePlus(heute, -62); d <= tagePlus(heute, 62); d = tagePlus(d, 1)) {
    const dienst = geplanterDienst(m, person, d);
    if (dienst) plan.push({ datum: d, dienst });
  }
  /* Anträge: die eigenen ganz; fremde, an denen die Person als Partner
     beteiligt ist, nur im Gerüst — Text, Antwort der Leitung und
     Interessenten gehören der anderen Person (wie sicht.mjs, anfragen). */
  const antraege = [];
  for (const a of liste(m.anfragen)) {
    if (!a) continue;
    if (gleich(a.personId, pid)) antraege.push(a);
    else if (gleich(a.partnerId, pid))
      /* A5: ohne die antragstellende Person (Dritte außerhalb eines eigenen Antrags). */
      antraege.push({ id: a.id, typ: a.typ, von: a.von, bis: a.bis, status: a.status, partnerId: a.partnerId, fremderAntrag: true });
  }
  const historie = planhistorieFuerPerson(planhistorie, pid, fristen(m).planhistorieMonate);
  const f = fristen(m);
  const sammlungen = {};
  if (selbst && eigeneSicht) {
    for (const s of EIGENE_SAMMLUNGEN) sammlungen[s] = eigeneAus(eigeneSicht[s], pid);
    sammlungen.ausschreibungen = liste(eigeneSicht.ausschreibungen)
      .map((a) => (a && typeof a === "object" ? { ...a, bewerbungen: eigene(a.bewerbungen, pid) } : null))
      .filter((a) => a && a.bewerbungen.length);
  }
  return {
    format: AUSKUNFT_FORMAT,
    fassung: AUSKUNFT_FASSUNG,
    erstellt,
    rechtsgrundlage: "Art. 15 DSGVO",
    umfang,
    hinweis: selbst
      ? "Auskunft über die zu deiner Person gespeicherten Daten. Nicht enthalten: " + LUECKEN_SELBST.join("; ") + "."
      : "Erstellt durch die Leitung auf Anfrage der Person. Enthalten ist nur, was die Leitung ohnehin einsehen "
        + "darf; Angaben, die nur der Person selbst zugänglich sind (z. B. Notfallkontakt, Bank-, Steuer- und "
        + "Sozialversicherungsdaten, persönliche Anzeige- und Benachrichtigungseinstellungen, Konto, Protokoll, "
        + "Push- und Kalenderstatus), fehlen — die Person erhält sie "
        + "über ihre eigene Auskunft. Das gilt auch für die Änderungsübersicht („zuletzt als gesehen markiert“): "
        + "sie sieht nur die Person selbst.",
    drittdaten: DRITTDATEN_HINWEIS,
    verantwortlicher: { betrieb: m.name || null, betriebId: m.id || null, raum },
    zwecke: ["Dienstplanung", "Arbeitszeiterfassung (§ 16 Abs. 2 ArbZG, ggf. § 17 MiLoG)",
      "Abwesenheitsverwaltung", "Kommunikation im Betrieb", "Sicherheit und Nachvollziehbarkeit (Protokoll)",
      /* WP-I24 (Art. 15 Abs. 1 lit. a): der Zweck der Änderungsübersicht nur, wenn die Auskunft den Stand nennt. */
      ...(selbst && aenderungsstand && typeof aenderungsstand === "object" ? ["Änderungsübersicht („zuletzt als gesehen markiert“)"] : [])],
    empfaenger: "Leitung und Planung des Betriebs im Rahmen ihrer Rechte; keine Übermittlung an Dritte "
      + "außer dem technischen Betreiber (Auftragsverarbeitung). Von der Leitung erteilte Auskünfte über dich "
      + "stehen im Protokoll unten.",
    /* A5 Nachtrag: Art. 15 Abs. 1 lit. g — auch andere Beschäftigte sind Quelle (Angaben in Tauschanträgen). */
    herkunft: "Die Person selbst, Leitung und Planung, andere Beschäftigte (Tauschanträge) sowie die Stempeluhr "
      + "(Serverzeit, Ortsbefund).",
    aufbewahrung: {
      plandatenMonate: f.plandatenMonate, stammdatenMonateNachAustritt: f.stammdatenMonate,
      abwesenheitsgruendeMonate: f.gruendeMonate, letzterLoeschlauf: f.zuletztGeraeumt,
      protokollTage: PROTOKOLL_TAGE,
    },
    person: personOhneGeheimnisse(selbst ? zuordnungenOhneKennungDritter(m, person) : person),
    ...(schichtmodelleDerPerson(m, person).length ? { schichtmodelle: schichtmodelleDerPerson(m, person) } : {}),
    ...(fassungenDerPerson(m, person) ? { schichtmodellFassungen: fassungenDerPerson(m, person) } : {}),
    stempel: stempelOhneDritte(nachTag(m.einstempeln, pid), pid),
    ...(mitZeitfeldern(nachTag(m.einstempeln, pid)) ? { stempelZeitfelder: STEMPEL_ZEITFELDER_LEGENDE } : {}),
    istZeiten: nachTag(m.erfassung, pid),
    ...(rueckmeldungen.length ? { rueckmeldungenUndSupportanfragen: rueckmeldungen } : {}),
    ...(historie.length ? { historischeDienstplaene: historie, historischeDienstplaeneHinweis: "Importierte frühere Dienstpläne, "
      + "getrennt und nur zur Ansicht gespeichert. Aufbewahrung vorläufig 24 Monate ab dem letzten Plantag (Prüftermin, keine automatische Löschung)." } : {}),
    ...(nachweise.length ? { einsatzNachweise: nachweise, einsatzNachweiseHinweis: NACHWEIS_AUSKUNFT_HINWEIS } : {}),
    /* Monatsabschluss (WP-16): das eingefrorene Ist abgeschlossener Monate (Review H1) und die nach dem
       Abschluss abgewiesenen eigenen Stempel samt Zähler (Review M2). */
    istEingefroren: nachTag(eingefrorenFuerPerson(m, pid), pid),
    /* Schlüsselerklärung der Kurzfelder (WP-16, Nachtrag dritter Review N-b): Die Auskunft muss verständlich sein. */
    istEingefrorenLegende: IST_EINGEFROREN_LEGENDE,
    abgewieseneStempel: abgewieseneStempel(m.monatsabschluss, pid),
    planabweichungen: abweichungen,
    /* W198 (F31 b): Nachtragsprotokoll — nur mit Feld (Schalter CENTRIC_PLAN_NACHTRAG), nur die eigenen Zellen; fremde Gründe nicht. */
    ...(Array.isArray(m[NACHTRAG_FELD]) ? { plannachtraege: nachtraegeFuerAuskunft(m[NACHTRAG_FELD], pid,
      new Map((m.personen || []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), typeof p.rolle === "string" && p.rolle ? p.rolle : null]))),
    plannachtraegeHinweis: NACHTRAG_AUSKUNFT_HINWEIS } : {}),
    ...(entwurfszellen.length ? { entwurfszellen, entwurfHinweis: "Unveröffentlicht (Entwurf, nicht veröffentlicht): Diese Einteilungen hat die Planung "
      + "vorbereitet; sie gelten erst, wenn der Plan veröffentlicht wird. „veroeffentlicht“ ist der Stand beim Anlegen des Entwurfs; "
      + "entwurf null heißt: die Schichtfolge gilt." } : {}),
    ...(postenzuordnungen.length ? { postenzuordnungen } : {}),
    ...(bereichszuordnungen.length ? { bereichszuordnungen } : {}),
    ...(einsatzbereiche.length ? { einsatzbereiche } : {}),
    ...(einsatzortAm.length ? { einsatzortAm } : {}),
    ...(wachbucheintraege.length ? { wachbucheintraege, wachbuchHinweis: "Der Text der Wachbucheinträge ist nicht enthalten, weil er Angaben zu Dritten tragen kann (Art. 15 Abs. 4 DSGVO); die Leitung gibt ihn nach Prüfung heraus." } : {}),
    ...(bereitschaftsdienste.length ? { bereitschaftsdienste } : {}),
    ...(funktionszuordnungen.length ? { funktionszuordnungen } : {}),
    ...(tourenzuordnungen.length ? { tourenzuordnungen } : {}),
    ...(wellenzuordnungen.length ? { wellenzuordnungen } : {}),
    ...(revierzuordnungen.length ? { revierzuordnungen } : {}),
    ...(wechselzuordnungen.length ? { wechselzuordnungen } : {}),
    /* W81 F9 (CENTRIC_BERICHTIGUNG_NACHTRAG): Berichtigungen nach Art. 16 als Nachtrag — Original und Berichtigung; die Zuordnungen
       oben tragen schon den berichtigten Wert. Ohne Schalter fehlt der Abschnitt (daten.mjs übergibt dann nichts). */
    ...(Array.isArray(berichtigungen) && berichtigungen.length ? { modulberichtigungen: berichtigungen,
      modulberichtigungHinweis: "Diese Einträge wurden nach Art. 16 DSGVO berichtigt. Es gilt der berichtigte Wert; das Original bleibt "
        + "zum Nachweis gespeichert und ist hier mit angegeben." } : {}),
    ...(rotationen.length ? { rotationen } : {}),
    ...(modulhandlungen.length ? { modulhandlungen } : {}),
    plan,
    abwesenheiten: eigene(m.abwesenheiten, pid),
    /* RB-2: eigene Krankmeldungen in Bearbeitung samt Verlauf (Schritt, Rolle, Zeit). */
    krankmeldungen: krankOhneDritte(eigene(m.krankmeldungen, pid), pid),
    antraege,
    /* WP-I9 PR-B: die Herkunft (vorgeschlagen von CENTRIC, Variante) bleibt; die Kennung der bestätigenden Person ist eine Angabe über
       eine andere Person und geht hier nicht hinaus (Betreiberentscheidung 2026-11-28 c). */
    planaenderungen: eigene(m.aenderungen, pid).map((e) => {
      if (!e || typeof e !== "object" || !("uebernommenVon" in e)) return e;
      const r = { ...e };
      delete r.uebernommenVon;
      return r;
    }),
    mitteilungen: eigene(m.nachrichten, pid),
    bestaetigungen: eigene(m.bestaetigungen, pid)
      .map((e) => felder(e, selbst ? BESTAETIGUNG_SELBST : BESTAETIGUNG_FELDER)),
    ...(selbst ? {
      ...sammlungen,
      betriebsprotokoll: eigene(m.protokoll, pid),
      konto,
      pushAnmeldung: !!push,
      /* E-9: wann die aktuelle Personenadresse bestätigt wurde (lib/mailbestaetigung.mjs), sonst null. */
      emailBestaetigtAm: typeof mailBestaetigtAm === "string" ? mailBestaetigtAm : null,
      /* WP-30: Zustellstatus je eigener Mitteilung und Kanal — ohne Inhalt, ohne Adresse. */
      ...(Array.isArray(zustellprotokoll) ? { zustellprotokoll } : {}),
      kalenderverweis: !!kalender,
      /* WP-I24: „zuletzt als gesehen markiert“ der Änderungsübersicht — nur Art und Zeit des Merkens (keine Zellen); fehlt, wenn nichts gespeichert ist. */
      ...(aenderungsstand && typeof aenderungsstand === "object" ? { aenderungsstand } : {}),
      protokoll: [...protokoll].sort((a, b) => String(a.zeit).localeCompare(String(b.zeit))),
    } : {}),
  };
}

/**
 * Protokollzeilen zu einer Person eines Betriebs (centric-spur):
 * - ihre eigenen Vorgänge (person = ihre Kennung),
 * - Auskünfte, die andere über sie erteilt haben (art „auskunft", zusatz
 *   nennt ihre Kennung).
 * Zeilen tragen seit WP-26 den Betrieb (mandantId). Ältere Zeilen ohne ihn
 * zählen nur in einem Raum mit genau einem Betrieb — in einem Raum mit
 * mehreren könnte dieselbe Kennung einer anderen Person gehören.
 * Gelesen werden nur die Tage der letzten PROTOKOLL_TAGE.
 */
export async function protokollZurPerson(spurStore, { raumKennung, mandantId, personId, einBetrieb, jetzt = new Date(), personen = [] }) {
  if (!raumKennung || !mandantId || personId === undefined || personId === null || String(personId) === "") return [];
  /* A5 Nachtrag (Opus-Nachprüfung W57): Kennungen anderer Personen im Text eigener Zeilen („… · Person <Kennung>“) nur
     mit ihrer Rolle; unbekannte (entfernte) Personen als „andere Person“. Die eigene Kennung bleibt. */
  const rollen = new Map((Array.isArray(personen) ? personen : []).filter((p) => p && typeof p === "object")
    .map((p) => [String(p.id), typeof p.rolle === "string" && p.rolle ? p.rolle : null]));
  const eigeneK = new Set([String(personId), String(personId ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40)]);
  const ohneDritte = (t) => (typeof t !== "string" ? t : t.replace(/\bPerson ([A-Za-z0-9_.:@-]+)/g, (g, k) => {
    if (eigeneK.has(k) || k === "entfernt") return g;
    const r = rollen.get(k);
    return r ? `Person (Rolle ${r})` : "Person (andere Person)";
  }));
  const aus = [];
  /* Je Tag ein Präfix (Schlüssel „JJJJ-MM-TT/art/…", schutz.mjs): Gelesen
     wird nur das Fenster der letzten PROTOKOLL_TAGE, nicht die ganze Spur.
     Raum und Person stehen nicht im Schlüssel — innerhalb eines Tages
     bleibt es beim Durchsehen aller Betriebe (Backlog, wp26-nachweis.md).
     Altbestand („JJJJ-MM-TT/art", ein Array) fällt unter dasselbe Präfix. */
  const blobs = [];
  for (let i = 0; i <= PROTOKOLL_TAGE; i++) {
    const tag = new Date(jetzt.getTime() - i * 86400000).toISOString().slice(0, 10);
    blobs.push(...(await spurStore.list({ prefix: `${tag}/` })).blobs);
  }
  for (const b of blobs) {
    const z = await spurStore.get(b.key, { type: "json" }).catch(() => null);
    const zeilen = Array.isArray(z) ? z : z ? [z] : [];         // Altbestand: ein Array je Tag und Art
    for (const r of zeilen) {
      if (!r || r.kennung !== raumKennung) continue;
      if (r.mandantId ? !gleich(r.mandantId, mandantId) : !einBetrieb) continue;
      const eigen = gleich(r.person, personId);
      const ueberMich = r.art === "auskunft" && typeof r.zusatz === "string"
        && r.zusatz.endsWith(`Person ${personId}`) && !eigen;
      /* W250: Austrittszeilen enden auf „Person <Kennung>“ der betroffenen Person; fremde Daten zeigt die eigene Auskunft nicht. */
      const austritt = r.ausgang === "austritt" && typeof r.zusatz === "string";
      const betrifft = austritt && r.zusatz.endsWith(`· Person ${personId}`);
      if (eigen) aus.push(typeof r.zusatz === "string" ? { ...r,
        zusatz: ohneDritte(austritt && !betrifft ? r.zusatz.replace(/^Austritt .* · /, "Austritt geändert · ") : r.zusatz) } : r);
      else if (betrifft) aus.push({ zeit: r.zeit, art: r.art, zusatz: r.zusatz, ...(r.rolle ? { rolle: r.rolle } : {}) });
      /* Über sie durch die Leitung (N-2): nur Rolle, Zeit, Art — keine
         Kennung, keine Herkunft der handelnden Person. */
      else if (ueberMich) aus.push({ zeit: r.zeit, art: r.art, ...(r.rolle ? { rolle: r.rolle } : {}) });
    }
  }
  return aus;
}

/**
 * Das Konto der Sitzung für die eigene Auskunft — nur, wenn die Sitzung aus
 * einem Konto stammt, und ohne Passwort, Token-Zähler und Epoche. Hier und
 * nicht in daten.mjs: Der Code-Weg dort bindet die Accounts nicht ein
 * (pruefungen/account-isolation.test.js).
 * @returns {Promise<object|null>}
 */
export async function kontoFuerAuskunft(store, sitzung) {
  const id = sitzung && sitzung.herkunft && sitzung.herkunft.accountId;
  if (!id) return null;
  const k = await accountLesenPerId(store, id).catch(() => null);
  if (!k) return null;
  return { email: k.email, emailVerifiziertAm: k.emailVerifiziertAm || null, status: k.status,
    erstellt: k.erstellt, aktualisiert: k.aktualisiert, passwortGeaendert: k.passwortGeaendert || null,
    letzteAnmeldung: k.letzteAnmeldung || null, profil: k.profil || null,
    einwilligung: k.einwilligung || null };
}
