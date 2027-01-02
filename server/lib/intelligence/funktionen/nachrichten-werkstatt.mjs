/* ==========================================================================
   INTELLIGENCE — F5 NACHRICHTEN-WERKSTATT, SERVERSEITIGER KERN (WP-I30 Teil 1)

   Die Planung/Leitung entwirft eine Mitteilung an Beschäftigte („Schichtwechsel“, „Planänderung“, „Dienstplan veröffentlicht“,
   „Erinnerung“). Die Werkstatt liefert einen TEXTENTWURF aus einem GESCHLOSSENEN Katalog deutscher, neutraler Vorlagen und die
   Liste der Personen, die die Absenderin ansprechen darf. SIE SENDET, SPEICHERT UND PLANT NICHTS: der Versand läuft später über das
   bestehende Mitteilungssystem (mitteilungen.mjs, zustellregeln.mjs) mit dessen eigenen Sperren (Entwurfsregel, RB-4, Bremsen).

   Platzhalter sind typisiert (Datum, Monat, Dienstart, Uhrzeit, Einheit) und werden NUR gefüllt aus der Rollensicht der Absenderin
   (bestandFuerRolle) und aus den ausdrücklichen Anfrageparametern. Es gibt keinen Freitext, keinen Namen, keine Abwesenheit,
   keinen Grund, keine Klärungsmarkierung, kein Betriebsratsdatum, keine Ist-Zeit.

   Reihenfolge (jede Stufe verweigert im Zweifel):
   1  Schalter gatewayAn(schalter) — Vorgabe AUS (KI_AUS), vor allem anderen.
   2  Sitzung (Rolle, Person, Raum, Betrieb stammen aus der Sitzung, nie aus der Anfrage); Rolle gegen die Positivliste F5
      (leitung, planer; nie Schichtverantwortung, Beschäftigte, Betriebsrat, Kunde, Betreiber); Freigabe „F5“.
   3  Anfrage: genau { vorlage, … } mit den Parametern, die die Vorlage verlangt (kein weiterer Schlüssel).
   4  Sicht der Rolle; die Absenderin muss im Betrieb der Sitzung stehen; Dienstart und Einheit müssen in der Sicht stehen.
   5  Entwurfsregel: Ein Tag oder Monat, der für Beschäftigte noch Entwurf ist (planfreigabe.mjs), wird NICHT in einen an Beschäftigte
      gerichteten Text geschrieben: status „abgelehnt“, Grund „entwurf“. Ebenso ein Tag in der Vergangenheit.
   6  Entwurfstext aus der Vorlage (deterministisch). Optional und nur über das übergebene Gateway: Formulierungshilfe auf der
      Vorlage MIT PLATZHALTERN (das Modell bekommt nie ein Datum, eine Einheit, einen Dienst oder einen Namen); jeder Platzhalter
      muss genau einmal im Ergebnis stehen, sonst gilt der deterministische Text. Ohne Gateway/Anbieter: „nicht verfügbar“.
   7  Verbotsprüfung des ENDGÜLTIGEN Textes und des Betreffs (Leck-Prüfung: Gesundheitsbegriffe, Kontaktdaten, Namen aus der Sicht;
      dazu E-Mail- und Telefonmuster): bei Befund wird der Entwurf verweigert, nicht gezeigt (Grund „verbotener_inhalt“).
   8  Empfänger: Beschäftigte (mitarbeiter, subplaner) des Betriebs in der Sicht, am Bezugstag im Dienstverhältnis, bei Tagesvorlagen
      der genannten Einheit; ohne Absenderin, ohne Betriebsrat, ohne Leitung/Planung. Abwesenheiten, Krankmeldungen und Klärung
      beeinflussen die Liste nie (sonst ließe sie etwas erkennen). Höchstens EMPFAENGER_MAX (gekuerzt).

   Kein Schreiben, kein Netz, keine Umgebungsvariable, kein Protokoll von Text oder Parametern.
   ========================================================================== */
import { bestandFuerRolle } from "../../rechte.mjs";
import { einheitAm } from "../../fachpruefung.mjs";
import { istEntwurfstag, laufenderTag } from "../../planfreigabe.mjs";
import { TITEL_MAX, TEXT_MAX } from "../../mitteilungen.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { sperrlisteBilden, leckPruefen, normalisieren } from "../leckpruefung.mjs";
import { fremdtextBereinigen } from "../kapsel.mjs";
import { NACHRICHTEN_SPRACHEN, UEBERSETZUNG_FREIGABE_HINWEIS, UEBERSETZUNG_HINWEIS, UEBERSETZUNG_MODELL_HINWEIS, UEBERSETZUNG_NICHT_VERFUEGBAR_HINWEIS, UEBERSETZUNG_PRUEFSTAND, uebersetzteVorlage, datumInSprache, monatInSprache, uhrzeitInSprache,
  freitextBetreffInSprache, enthaeltSteuerOderHtml } from "./nachrichten-sprachen.mjs";
import { gatewayAn, SCHALTER_AUS } from "../gateway/schalter.mjs";
import { GatewayFehler } from "../gateway/codes.mjs";
import { KiFehler } from "../fehler.mjs";

export const F5_GRENZEN = Object.freeze({ empfaenger: 200, personen: 3000, text: TEXT_MAX, betreff: TITEL_MAX });
export const F5_ROLLEN = Object.freeze(["leitung", "planer"]);
export const F5_EMPFAENGER_ROLLEN = Object.freeze(["mitarbeiter", "subplaner"]);
export const F5_TEXT_NICHT_VERFUEGBAR = "nicht verfügbar";
export const F5_GRUENDE = Object.freeze({
  entwurf: "Dieser Zeitraum ist im Dienstplan noch nicht veröffentlicht. Eine Nachricht an Beschäftigte dazu ist erst nach der Veröffentlichung möglich.",
  vergangen: "Dieser Tag liegt in der Vergangenheit. Dazu wird keine Nachricht entworfen.",
  verbotener_inhalt: "Der Entwurf enthält Angaben, die nicht in eine Nachricht an Beschäftigte gehören. Er wird nicht angezeigt.",
  eingabe_gesperrt: "Die Stichworte enthalten Angaben, die nicht in eine Nachricht an Beschäftigte gehören (zum Beispiel Gesundheit, Namen oder Kontaktdaten). Bitte anders formulieren.",
});
export { NACHRICHTEN_SPRACHEN, UEBERSETZUNG_FREIGABE_HINWEIS, UEBERSETZUNG_HINWEIS, UEBERSETZUNG_MODELL_HINWEIS, UEBERSETZUNG_NICHT_VERFUEGBAR_HINWEIS };
/** Stichworte der Absenderin (WP-I30 Rest): kurzer Hinweis in einen festen Rahmen; Länge in Zeichen. */
export const F5_STICHWORTE = Object.freeze({ min: 3, max: 200 });

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const liste = (w) => (Array.isArray(w) ? w.filter(istObj) : []);
const WOCHENTAGE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const tagGueltig = (t) => {
  if (typeof t !== "string" || !TAG.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};

const datumText = (t) => { const d = new Date(`${t}T00:00:00Z`); return `${WOCHENTAGE[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONATE[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const monatText = (m) => `${MONATE[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const letzterTag = (m) => { const [j, mo] = m.split("-").map(Number); return new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10); };

/**
 * Der geschlossene Katalog. `betreff` und `text` tragen Platzhalter {Datum} {Monat} {Dienstart} {Uhrzeit} {Einheit};
 * `parameter` nennt die Anfrageparameter, die die Vorlage verlangt (Uhrzeit folgt aus der Dienstart der Sicht).
 */
export const NACHRICHTEN_VORLAGEN = Object.freeze([
  { id: "schichtwechsel", titel: "Schichtwechsel", parameter: ["datum", "dienstart", "einheit"],
    betreff: "Schichtwechsel am {Datum}",
    text: "Guten Tag, es gibt einen Schichtwechsel. Datum: {Datum}. Betroffen ist der Dienst {Dienstart} ({Uhrzeit}) im Bereich {Einheit}. Bitte prüfen Sie Ihren Dienstplan in CENTRIC. Vielen Dank." },
  { id: "planaenderung", titel: "Planänderung", parameter: ["datum", "einheit"],
    betreff: "Planänderung am {Datum}",
    text: "Guten Tag, im Dienstplan für den Bereich {Einheit} gibt es eine Änderung. Datum: {Datum}. Bitte prüfen Sie Ihren Dienstplan in CENTRIC. Vielen Dank." },
  { id: "dienstplan_veroeffentlicht", titel: "Dienstplan veröffentlicht", parameter: ["monat"],
    betreff: "Dienstplan {Monat} veröffentlicht",
    text: "Guten Tag, der Dienstplan ist veröffentlicht. Monat: {Monat}. Bitte schauen Sie in CENTRIC nach Ihren Diensten. Vielen Dank." },
  { id: "erinnerung_dienstplan", titel: "Erinnerung Dienstplan", parameter: ["monat"],
    betreff: "Erinnerung: Dienstplan {Monat}",
    text: "Guten Tag, eine freundliche Erinnerung: Bitte prüfen Sie Ihren Dienstplan in CENTRIC. Monat: {Monat}. Vielen Dank." },
  { id: "dienstbeginn_erinnerung", titel: "Erinnerung Dienstbeginn", parameter: ["datum", "dienstart", "einheit"],
    betreff: "Erinnerung: Dienst am {Datum}",
    text: "Guten Tag, eine freundliche Erinnerung zum Dienstbeginn, falls Sie eingeteilt sind. Datum: {Datum}. Dienst: {Dienstart} ({Uhrzeit}), Bereich: {Einheit}. Bitte im Dienstplan in CENTRIC nachsehen. Vielen Dank." },
].map((v) => Object.freeze({ ...v, parameter: Object.freeze(v.parameter) })));

/** Die einzige freie Vorlage (nicht Teil des geschlossenen Katalogs): ein kurzer, vom Menschen geschriebener Hinweis im festen Rahmen. */
export const FREITEXT_VORLAGE = Object.freeze({ id: "freitext", titel: "Hinweis der Planung", parameter: Object.freeze(["stichworte"]),
  betreff: "Hinweis der Planung", text: "Guten Tag, ein Hinweis der Planung: {Hinweis} Vielen Dank." });

const PLATZHALTER = /\{([A-Za-zÄÖÜäöüß]+)\}/g;
const platzhalterIn = (s) => [...String(s).matchAll(PLATZHALTER)].map((m) => m[1]);
const fuellen = (s, werte) => s.replace(PLATZHALTER, (_, k) => (Object.prototype.hasOwnProperty.call(werte, k) ? werte[k] : "\u0000"));

/* Die Muster der Verbotsprüfung kommen aus der Leck-Prüfung; zusätzlich harte Muster für Adresse und Telefon. */
const MUSTER_KONTAKT = /@|https?:|www\.|mailto:|tel:|\+\s?\d|(?:\d[\s/().-]?){7,}/i;

/* Zusätzliche Gesundheits-/Schutzstämme (nach Normalisierung) über die Wortliste der Leck-Prüfung hinaus: lieber zu viel verweigern. */
const GESUNDHEIT_STAMM = ["krank", "erkrank", "attest", "diagnos", "grippe", "influenza", "covid", "corona", "fieber", "chemo", "klinik", "schwanger",
  "mutterschutz", "reha", "therapie", "behinder", "gesundheit", "arbeitsunfaehig", "bescheinigung", "klaerung", "betriebsrat",
  "quarant", "psych", "infekt", "erkaelt", "magen", "isolation", "urlaub", "abwesen", "fehlzeit"];
const WORT_AU = /(^| )au( |$)/;
/* Auseinandergezogene Buchstaben („K r a n k“, „K-r-a-n-k“, „A U“): aufeinanderfolgende Einzelzeichen werden zu einem Wort. */
const zusammengezogen = (n) => n.split(" ").reduce((a, w) => { if (w.length === 1 && a.length && a[a.length - 1].einzel) a[a.length - 1].w += w; else a.push({ w, einzel: w.length === 1 }); return a; }, []).map((x) => x.w).join(" ");
const MUSTER_ARZT = /(^| )(arzt|aerzt)/;
/* Eingabewarnung in weiteren Sprachen (C-1): englische, polnische und türkische Gesundheits- und Abwesenheitswörter am Wortanfang (nach
   Normalisierung). Gilt nur für Stichworte und Modelltext, nie für die festen Vorlagen (ein Bereich darf „Hospital …“ heißen).
   Hinweis: `rapor` bleibt bewusst fail-closed (Art.-9-Schutz; durch intelligence-nachrichten-rest.test.js „Rapor aldi“ abgesichert).
   `chorow` / `chor(y|a|e|uj|ob|zy|ow)` decken die polnische Konjugation ab; `gebeli[kg]` / `sagli[kg]` die türkische k→ğ-Erweichung;
   `wypad(ek|k)`/`kaza( |$|s|d|y|l)`/`grib(i|e|in|le|im)`/`magen(...)` vermeiden Fehlalarme auf `wypada`/`kazan`/`Magenta`.
   Deckt zusätzlich die deutschen Stämme ab, die bei `fremdsprache: true` in `verboten()` übersprungen werden. */
const MUSTER_GESUNDHEIT_FREMD = /(^| )((ill|flu|absent|on leave|l4)( |$)|sick|illness|disease|injur|hospital|pregnan|maternity|medical|therap|disabilit|fever|vacation|absence|doctor|covid|corona|quarant|isolat|infect|surger|psych|urlaub|abwesen|fehlzeit|fieber|erkaelt|infekt|klaerung|betriebsrat|magen( |$|darm|beschw|schmerz|grip|infekt|geschw)|chor(y|a|e|uj|ob|zy|ow)|schorzeni|ciezarn|lekarsk|zwolnien|ciaz|szpital|lekarz|urlop|gryp|goraczk|nieobecn|kwarantann|wypad(ek|k)|operacj|izolacj|infekcj|niepelnosprawn|hasta|hamile|gebeli[kg]|rapor|iz(in|n)|doktor|sagli[kg]|ameliyat|engelli|dogum|karantina|grip|grib(i|e|in|le|im)|kaza( |$|s|d|y|l)|enfeksiy|yaralan)/;
const fremdGesundheit = (t) => { const n = normalisieren(t); return MUSTER_GESUNDHEIT_FREMD.test(n) || MUSTER_GESUNDHEIT_FREMD.test(zusammengezogen(n)); };

function anfrageLesen(anfrage) {
  if (!istObj(anfrage) || typeof anfrage.vorlage !== "string") throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
  const v = anfrage.vorlage === FREITEXT_VORLAGE.id ? FREITEXT_VORLAGE : NACHRICHTEN_VORLAGEN.find((x) => x.id === anfrage.vorlage);
  if (!v) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
  const erlaubt = new Set(["vorlage", "sprache", ...v.parameter]);
  if (Object.keys(anfrage).some((k) => !erlaubt.has(k)) || v.parameter.some((p) => typeof anfrage[p] !== "string" || !anfrage[p])) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
  if (v.parameter.includes("datum") && !tagGueltig(anfrage.datum)) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
  if (v.parameter.includes("monat") && !MONAT.test(anfrage.monat)) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
  const sprache = anfrage.sprache === undefined ? "de" : anfrage.sprache;
  if (typeof sprache !== "string" || !NACHRICHTEN_SPRACHEN.includes(sprache)) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
  let stichworte = null;
  if (v.id === FREITEXT_VORLAGE.id) {
    /* Eingabe der Absenderin: Steuer- und unsichtbare Zeichen raus, Leerraum zusammen, eine Zeile; Länge in Zeichen. */
    stichworte = fremdtextBereinigen(anfrage.stichworte).replace(/\s+/g, " ").trim();
    const n = [...stichworte].length;
    if (n < F5_STICHWORTE.min || n > F5_STICHWORTE.max) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
  }
  return { v, p: anfrage, sprache, stichworte };
}

/** Prüft Betreff und Text; `true` heißt: verboten. `fremdsprache`: Fremdsprache (deutsche Gesundheitsstämme gelten dort nicht;
    Kontaktmuster, Platzhalter, Schriftprüfung für Latin Extended-A/ẞ und Sperrliste gelten weiter). `ohneKlarname`: nur für
    geschlossene Katalogvorlagen, deren dynamische Werte (`{Dienstart}`, `{Einheit}`) zuvor gegen die volle Klarnamen-Sperrliste
    geprüft wurden — verhindert Falsch-Positive auf statische Kalenderwörter wie „Maja“, „Marc“, „Eylül“, „Juli“, „August“. */
function verboten(texte, sperrliste, { fremdsprache = false, ohneKlarname = false } = {}) {
  try {
    for (const t of texte) {
      if (typeof t !== "string" || !t.trim() || t.includes("{") || t.includes("}") || enthaeltSteuerOderHtml(t)) return true;
      if (MUSTER_KONTAKT.test(t)) return true;
      if (!fremdsprache) {
        for (const n of [normalisieren(t), zusammengezogen(normalisieren(t))]) {
          if (GESUNDHEIT_STAMM.some((s) => n.includes(s)) || MUSTER_ARZT.test(n) || WORT_AU.test(n)) return true;
        }
      }
      const r = leckPruefen({ text: t }, sperrliste);
      if (!r || !Array.isArray(r.befunde)) return true;
      if (r.befunde.some((b) => !(ohneKlarname && b.kategorie === "KLARNAME"))) return true;
    }
    return false;
  } catch { return true; }
}

const erstGross = (t) => { const z = [...t]; return z.length ? z[0].toLocaleUpperCase("de-DE") + z.slice(1).join("") : t; };
const satzEnde = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);
const ziffernFolgen = (t) => new Set(String(t).match(/\d+/g) || []);

function modellAusfuehrer(o) {
  if (o && o.gateway && typeof o.gateway.ausfuehren === "function") return o.gateway;
  const d = o && o.dispatcher;
  if (!d || typeof d.ausfuehren !== "function" || typeof d.status !== "function") return null;
  try {
    if (d.status()?.bereit !== true) return null;
  } catch {
    return null;
  }
  return {
    async ausfuehren(s, a) {
      const erg = await d.ausfuehren({ funktion: a.funktion, sitzung: s, anfrage: a, deterministischerRueckfall: () => null });
      return erg && erg.ok === true && erg.modus === "gemini_gateway" && erg.ergebnis ? erg.ergebnis : null;
    },
  };
}

/**
 * @param {{
 *   sitzung: { rolle: string, person: string, bestand: string, betrieb?: number|string },
 *   anfrage: { vorlage: string, datum?: string, monat?: string, dienstart?: string, einheit?: string },
 *   heute?: string,
 *   ladeBestand: (raum: string) => any|Promise<any>,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   funktionenFreigegeben?: Iterable<string>,
 *   rohMandant?: any,
 *   gateway?: { ausfuehren: (sitzung: any, anfrage: any) => Promise<any> } | null,
 *   dispatcher?: { status: () => { bereit: boolean }, ausfuehren: (e: any) => Promise<any> } | null,
 * }} o
 */
export async function nachrichtenEntwurf(o) {
  const schalter = (o && o.schalter) || SCHALTER_AUS;
  if (!gatewayAn(schalter)) throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
  const sitzung = o.sitzung;
  if (!istObj(sitzung) || typeof sitzung.rolle !== "string" || typeof sitzung.person !== "string" || typeof sitzung.bestand !== "string"
    || !sitzung.person || !sitzung.bestand) throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
  if (!F5_ROLLEN.includes(sitzung.rolle) || !rolleDarf(funktionEintrag("F5"), sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  if (!new Set(o.funktionenFreigegeben || []).has("F5")) throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
  const { v, p, sprache, stichworte } = anfrageLesen(o.anfrage);
  const frei = v.id === FREITEXT_VORLAGE.id;
  const heute = o.heute === undefined ? laufenderTag() : o.heute;
  if (!tagGueltig(heute)) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");

  const bestand = await o.ladeBestand(sitzung.bestand);
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const rohTenant = bestand && Array.isArray(bestand.mandanten) && istObj(bestand.mandanten[idx]) ? bestand.mandanten[idx] : null;
  const sb = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const m = sb && Array.isArray(sb.mandanten) ? sb.mandanten[0] : null;
  if (!istObj(m)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const personen = liste(m.personen);
  if (!personen.some((x) => String(x.id) === String(sitzung.person))) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  if (personen.length > F5_GRENZEN.personen) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");

  const kopf = { funktion: "F5", quelle: "vorlage", gesendet: false, vorlage: { id: v.id, titel: v.titel }, modell: { status: "nicht_verfuegbar", text: F5_TEXT_NICHT_VERFUEGBAR } };
  const abgelehnt = (grund) => ({ ...kopf, status: "abgelehnt", grund, text: F5_GRUENDE[grund] });

  /* Platzhalterwerte: nur aus der Sicht und den Parametern; unbekannte Dienstart/Einheit sind ein Eingabefehler. */
  const werte = {};
  const roh = {};
  let bezug = heute;
  if (v.parameter.includes("datum")) { werte.Datum = datumText(p.datum); roh.datum = p.datum; bezug = p.datum; }
  if (v.parameter.includes("monat")) { werte.Monat = monatText(p.monat); roh.monat = p.monat; bezug = letzterTag(p.monat); }
  if (v.parameter.includes("dienstart")) {
    const d = liste(m.dienstarten).find((x) => String(x.id) === p.dienstart);
    if (!d || typeof d.start !== "string" || typeof d.ende !== "string" || !UHR.test(d.start) || !UHR.test(d.ende)) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
    const name = typeof d.name === "string" && d.name.trim() ? d.name.trim() : (typeof d.kurz === "string" ? d.kurz.trim() : "");
    if (!name) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
    const z = d.zweiterAbschnitt;
    const paare = [[d.start, d.ende], ...(z && UHR.test(z.start) && UHR.test(z.ende) ? [[z.start, z.ende]] : [])];
    werte.Dienstart = name; werte.Uhrzeit = `${paare.map(([a, b]) => `${a} bis ${b}`).join(" · ")} Uhr`; roh.uhr = paare;
  }
  let einheitId = null;
  if (v.parameter.includes("einheit")) {
    const e = liste(m.einheiten).find((x) => String(x.id) === p.einheit);
    if (!e || typeof e.name !== "string" || !e.name.trim()) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
    werte.Einheit = e.name.trim(); einheitId = String(e.id);
  }

  /* Entwurfsregel: nichts Unveröffentlichtes in einen Text an Beschäftigte. */
  if (v.parameter.includes("datum") && p.datum < heute) return abgelehnt("vergangen");
  if (istEntwurfstag(m, bezug, heute) && !frei) return abgelehnt("entwurf");

  const rohMandant = istObj(o.rohMandant) && ((o.rohMandant.id === undefined && m.id === undefined) || String(o.rohMandant.id) === String(m.id))
    ? o.rohMandant
    : (istObj(rohTenant) ? rohTenant : m);
  const sperrliste = sperrlisteBilden({ personen: liste(rohMandant.personen) }, { raum: sitzung.bestand });
  const sperrlisteVoll = sperrlisteBilden(rohMandant, { raum: sitzung.bestand });

  /* Eingabewarnung: Stichworte mit Gesundheits-, Kontakt- oder Namensangaben werden nicht verarbeitet (und nie wiederholt). */
  if (frei) {
    if (verboten([stichworte], sperrlisteVoll) || fremdGesundheit(stichworte)) return abgelehnt("eingabe_gesperrt");
    /* werte.Hinweis steht ausschließlich in der deutschen Quellvorlage FREITEXT_VORLAGE.text (original.text / lang="de");
       deshalb bleibt die Großschreibung strikt "de-DE", damit z. B. „infoabend morgen“ nicht zu „İnfoabend morgen“ wird. */
    werte.Hinweis = satzEnde(erstGross(stichworte));
  } else {
    /* Geschlossene Katalogvorlagen: dynamische Betriebsbezeichnungen ({Dienstart}, {Einheit}) immer gegen die volle Sperrliste
       (inkl. KLARNAME) prüfen, bevor statische Vorlagen- und Kalenderwörter eingesetzt werden. */
    const dynamischeWerte = [werte.Dienstart, werte.Einheit].filter((x) => typeof x === "string");
    if (dynamischeWerte.length > 0 && verboten(dynamischeWerte, sperrliste)) return abgelehnt("verbotener_inhalt");
  }
  const text0 = fuellen(v.text, werte);
  const betreff0 = fuellen(v.betreff, werte);
  let text = text0;
  let betreff = betreff0;
  let modell = kopf.modell;
  let extras = {};

  const ausfuehrer = modellAusfuehrer(o);
  if (sprache === "de") {
    /* Optionale Formulierungshilfe: nur über das Gateway oder den freigegebenen Dispatcher. Vorlagen: nur die Vorlage mit Platzhaltern (nie Datum, Dienst, Einheit, Namen).
       Stichworte: nur die geprüften Stichworte als Fremdtext; die Zahlen im Ergebnis müssen aus den Stichworten stammen. */
    if (ausfuehrer) {
      try {
        const g = await ausfuehrer.ausfuehren(sitzung, { funktion: "F5", eingabe: { fremdtext: [frei ? `Stichworte: ${stichworte}` : v.text] } });
        const t = g && g.status === "fertig" && g.ergebnis && typeof g.ergebnis.text === "string" ? g.ergebnis.text.trim() : "";
        const k = g && g.kennzeichnung;
        if (t && k && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht === false) {
          if (frei) {
            const erlaubteZahlen = ziffernFolgen(stichworte);
            if ([...t].length <= F5_GRENZEN.text && [...ziffernFolgen(t)].every((z) => erlaubteZahlen.has(z)) && !verboten([t], sperrlisteVoll) && !fremdGesundheit(t)) {
              text = t;
              modell = { status: "fertig", quelle: "gemini", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true } };
            }
          } else if (platzhalterIn(t).sort().join("|") === platzhalterIn(v.text).sort().join("|")) {
            const gefuellt = fuellen(t, werte);
            if ([...gefuellt].length <= F5_GRENZEN.text && !verboten([t.replace(PLATZHALTER, " ")], sperrlisteVoll)
              && !verboten([gefuellt], sperrliste, { ohneKlarname: true })) {
              text = gefuellt;
              modell = { status: "fertig", quelle: "gemini", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true } };
            }
          }
        }
      } catch { /* der Text der Ausnahme verlässt das Modul nie */ }
    }
  } else {
    /* Fremdsprache: Vorlagen aus dem geschlossenen, vorformulierten Katalog (Schalter: UEBERSETZUNG_PRUEFSTAND); Stichworte nur über das Gateway (kein Modell: deutscher Text). */
    const original = { betreff: betreff0, text: text0 };
    if (!frei) {
      const u = uebersetzteVorlage(sprache, v.id);
      if (!u) throw new KiFehler("KI_INTERN", "Übersetzung fehlt.");
      const w = { ...werte };
      if (roh.datum) w.Datum = datumInSprache(sprache, roh.datum);
      if (roh.monat) w.Monat = monatInSprache(sprache, roh.monat);
      if (roh.uhr) w.Uhrzeit = roh.uhr.map(([a, b]) => uhrzeitInSprache(sprache, a, b)).join(" · ");
      text = fuellen(u.text, w); betreff = fuellen(u.betreff, w);
      const katalogGeprueft = UEBERSETZUNG_PRUEFSTAND.geprueft === true;
      extras = {
        sprache,
        uebersetzung: {
          status: "vorformuliert",
          geprueft: katalogGeprueft,
          ...(katalogGeprueft ? { muttersprachlichFreigegeben: UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben === true } : {}),
          hinweis: UEBERSETZUNG_PRUEFSTAND.hinweis,
        },
        original,
      };
    } else {
      extras = { sprache, uebersetzung: { status: "nicht_verfuegbar", geprueft: false, hinweis: UEBERSETZUNG_NICHT_VERFUEGBAR_HINWEIS } };
      if (ausfuehrer) {
        try {
          const g = await ausfuehrer.ausfuehren(sitzung, { funktion: "F5", eingabe: { fremdtext: [`Stichworte: ${stichworte}`, `Sprache: ${sprache}`] } });
          const praefixRe = /^(?:Keywords|Słowa kluczowe|Anahtar kelimeler|Stichworte)\s*:\s*/i;
          const tRoh = g && g.status === "fertig" && g.ergebnis && typeof g.ergebnis.text === "string" ? g.ergebnis.text.trim() : "";
          const t = tRoh && !praefixRe.test(stichworte) ? tRoh.replace(praefixRe, "").trim() : tRoh;
          const k = g && g.kennzeichnung;
          const erlaubteZahlen = ziffernFolgen(stichworte);
          if (t && k && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht === false && [...t].length <= F5_GRENZEN.text
            && [...ziffernFolgen(t)].every((z) => erlaubteZahlen.has(z)) && !verboten([t], sperrlisteVoll, { fremdsprache: true }) && !fremdGesundheit(t)) {
            text = t; betreff = freitextBetreffInSprache(sprache);
            modell = { status: "fertig", quelle: "gemini", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true } };
            extras = { sprache, uebersetzung: { status: "modell", geprueft: false, hinweis: UEBERSETZUNG_MODELL_HINWEIS }, original };
          }
        } catch { /* der Text der Ausnahme verlässt das Modul nie */ }
      }
    }
    /* Die deutsche Fassung zu denselben Werten besteht die Verbotsprüfung immer ebenso. */
    if (verboten([betreff0, text0], frei ? sperrlisteVoll : sperrliste, { ohneKlarname: !frei })) return abgelehnt("verbotener_inhalt");
  }

  const fremd = sprache !== "de" && extras.uebersetzung && extras.uebersetzung.status !== "nicht_verfuegbar";
  if ([...text].length > F5_GRENZEN.text || [...betreff].length > F5_GRENZEN.betreff
    || verboten([betreff, text], frei ? sperrlisteVoll : sperrliste, { fremdsprache: fremd, ohneKlarname: !frei })) return abgelehnt("verbotener_inhalt");

  /* Empfänger: nur Beschäftigte der Sicht, am Bezugstag im Dienstverhältnis; Abwesenheiten bleiben unberücksichtigt. */
  const alle = personen.filter((x) => F5_EMPFAENGER_ROLLEN.includes(x.rolle) && String(x.id) !== String(sitzung.person)
    && (!x.eintritt || (typeof x.eintritt === "string" && x.eintritt <= bezug)) && (!x.austritt || (typeof x.austritt === "string" && x.austritt >= bezug))
    && (einheitId === null || (v.parameter.includes("datum") ? einheitAm(x, p.datum) === einheitId : true)));
  const empfaenger = alle.slice(0, F5_GRENZEN.empfaenger).map((x) => ({ personId: String(x.id), name: `${x.vorname ?? ""} ${x.nachname ?? ""}`.trim() }));
  return { ...kopf, status: "ok", entwurf: { betreff, text }, empfaenger, gekuerzt: alle.length > empfaenger.length, modell, ...extras };
}
