/* ==========================================================================
   PLANVORSCHLAG — KONTROLLIERTE ÜBERNAHME, KERN (WP-I7, Stufe 1)

   Reine Logik, OHNE Verdrahtung in Routen oder Oberfläche (eigener späterer Schritt nach Review). Aus einem Vorschlag des eigenen
   Planers (planer.mjs: planerEinstieg/planeVorschlag, Form `gesetzt[{ personId, datum, dienstId, art }]`) übernimmt die Planung
   ausdrücklich eine Teilmenge (Häkchen je Einteilung). Ergebnis sind nur Daten: ein Patch genau der gewählten Schlüssel, die Vorwerte
   für das Rückgängigmachen, ein Protokolleintrag ohne Person|Tag und die Änderungseinträge. Geschrieben, verschickt oder gespeichert
   wird hier nichts.

   Entscheidungen (verbindlich in dieser Stufe):
   - Rechte: nur Leitung und Planung mit `plan.edit.all` (rechte.mjs `darf`), nie Demo; Schichtverantwortung, Betriebsrat, Beschäftigte
     und die Altrolle „kunde“ nie (Muster wie darfAnheften, server/lib/anheften.mjs).
   - Keine Auto-Übernahme: auch im Modus „automatisch“ verlangt die Anwendung `kontext.bestaetigt === true` (Mensch hat bestätigt).
   - Freigabe des Planers wie im Einstieg (PLANER_AN, AN seit 30.11.2026 — false ist der Notschalter; `kontext.freigabe: true` nur in Prüfungen), Pause (auch unlesbar),
     Hauptschalter, Mitbestimmungsfrage, Planer-Schalter und Modus über dieselben Funktionen wie planerEinstieg (planerModusWirksam,
     kiPauseAktiv, kiPlanerEntscheidung) — ohne den Planer erneut zu rechnen (kein zweiter Planlauf, Budget unverändert).
   - Basis-Fingerprint (`vorschlagBasis`): Hash über den für die Übernahme relevanten Stand (Monat ± 31 Tage: Einteilungen, Anheftungen,
     Abwesenheiten, Tageszuordnungen zum Einsatzbereich; Rotationen; Personen nur mit der Positivliste PLANER_PERSONENFELDER, Dienste, Einheiten, Folge, Vorgaben,
     Einstellungen ohne Modulprotokoll inkl. Schalterstand). Weicht er
     ab, wird nichts übernommen (`seit-vorschlag-geaendert`). Nach außen nur der Hash.
   - Je Eintrag auf dem ECHTEN aktuellen Stand: Dienst und Person vorhanden, Person im Betrieb, nicht abwesend, Zielschlüssel ohne Dienst,
     nicht angeheftet (anheftungSperrt; unlesbare Karte = nichts), Lücke im Dienst besteht noch (betriebsweit oder, mit Bedarf je
     Einheit, in der Einheit der Person: planer-einheit.mjs), keine Befunde ab Achtung und kein
     sperrender Befund (hindernisBefunde wie schutzSperre/befundeFuerEinteilung, Automatik: Muss ungeprüft = Achtung, „nicht bewertbar“
     nie erfüllt), danach die Nachprüfung des Planers (nachpruefen: Bestandspersonen, Vorwärts, Planbefunde) über die ganze Auswahl.
   - Atomar: ein fehlgeschlagener Eintrag lehnt die ganze Übernahme ab; die Liste nennt nur Indizes der Auswahl und Kennungen.
   - Anheftungen werden nie gelöst oder verändert: der Patch nennt nie `angeheftet` und nie einen angehefteten Schlüssel. Das gilt
     nur, wenn der spätere Schreibweg den Patch mit `patchAnwenden` allein auf `abweichungen` legt (eigene Server-Aktion) — läuft er
     über zusammenfuehren/anheftenZusammen, entscheiden dort andere Regeln (Aufheben bei Änderung); das ist nicht vorgesehen.
   - Rückwirkend nichts: Tage vor dem heutigen Betriebstag (betriebstag(jetzt), wie planungsreife „vergangen = vor heute“) und
     abgeschlossene Monate (monatAbgeschlossen, monatsabschluss.mjs) werden weder übernommen noch zurückgenommen.
   - Rohstand: ein vorhandener Wert in `abweichungen` außer „-“ (auch "" oder null) gilt als belegt; gefilterte Sichten
     (sichtEntwuerfe, sichtIstDaten) sind kein Betriebsstand.
   - Rückgängig stellt nur die gespeicherten Vorwerte genau dieser Schlüssel her und nur, solange sie seitdem unverändert sind.
   - Tageszuordnung der Springerdienste (Betreiberanordnung „vollständige fachliche Springer-Zuordnung“, planer-einheit.mjs Regel 3a): Nennt
     der Vorschlag zu einem Eintrag die Einheit, deren Lücke der Springer füllt (`vorschlag.tageszuordnungen[{ personId, datum, einheitId }]`
     — nie aus der Auswahl gelesen), geht
     sie im selben Patch als `einsatzbereiche["Person|Tag"]` mit. Geprüft je Eintrag auf dem echten Stand: Form, Einheit mit Bedarf für den
     Dienst, Person an dem Tag im Springerpool ohne Tageszuordnung, und Regel 1 auf dem Betrieb MIT den Zuordnungen (der Einheit fehlt ohne
     den Eintrag eine Person oder die Fachkraft zur Quote; nie über den Bedarf) — sonst `einheit-zuordnung` (atomar wie jeder Grund). Der
     Rückgängig-Datensatz merkt die Einheit (`eintraege[].einheit`); die Rücknahme entfernt die Zuordnung mit dem Dienst und nur, solange
     sie unverändert steht. Das Protokoll nennt nur die Zahl (`tageszuordnungen`). Im Entwurfsweg (planer-aktion.mjs) schreibt die Aktion die
     Zuordnung als `einheit` an die Entwurfszelle (planer-entwurfsziel.mjs): sie gilt erst mit der Veröffentlichung. `kontext.tageszuordnung === false`
     übernimmt die Dienste ohne Zuordnung.
     Ein Vorschlag ohne `tageszuordnungen` wird wie bisher übernommen (Patch allein `abweichungen`).

   Rein und deterministisch: keine Uhr (Zeit aus `kontext.jetzt`, Tagesdatum der Regeln über mitTagesdatum), kein Zufall, keine Ablage;
   die Eingaben werden nie verändert; wirft nie (`{ ok: false, grund }`).
   ========================================================================== */
import { dim_, pad, addDays, between } from "../regelwerk.mjs";
import { betriebstag } from "../betriebszeit.mjs";
import { darf } from "../rechtetabelle.mjs";
import { kiPauseAktiv, kiSteuerungUnlesbar, kiPlanerEntscheidung } from "../ki-steuerung.mjs";
import { freigegebeneMonate } from "../planfreigabe.mjs";
import { monatAbgeschlossen, sha256Hex } from "../monatsabschluss.mjs";
import { neuesVorgabenBudget } from "../vorgabenwirkung.mjs";
import { PLANER_AN, planerModusWirksam, nachpruefen } from "./planer.mjs";
import { anheftungenLesen, anheftungSperrt, ANGEHEFTET_FELD } from "./anheften.mjs";
import { personTag, abwesenheitAm, besetzung, daByIdFuer, ptagLaufCacheSetzen } from "./plan.mjs";
import { fachkraftQuoteDienste, fachkraftQuoteLuecke } from "./befunde.mjs";
import { hindernisBefunde, stufeRang } from "./einsatz.mjs";
import { mitTagesdatum } from "./zeit.mjs";
import { modulPlananteil } from "../planer-modulfelder.mjs";   // W106: Randmodul ohne Importe
import { einheitenRechner, EINHEIT_PASST, mitZuordnungen, zuordnungPasst } from "./planer-einheit.mjs";
import { einsatzZurechnungAm } from "./bereich.mjs";

/* Opus-Nacharbeit W71 (1): Schichtmodellfelder, die der Planer nicht braucht — der Nachweis des Wirkungsbeginns
   (schichtmodell-sperre.mjs, NACHWEIS_FELD: wer mit Rolle, wann). Gilt an BEIDEN Stellen gemeinsam: in der Basis des Vorschlags
   (vorschlagBasis) und in der Projektion für den Faden (planer-auftrag.mjs, projektionFuerFaden). So trägt der Faden keinen Namen
   und keine Rolle, und Basis aus Projektion = Basis aus dem Betrieb. Ein neuer Nachweis allein macht einen Vorschlag nicht alt. */
export const PLANER_SCHICHTMODELL_OHNE = Object.freeze(["schichtmodellWirkungNachweis"]);
/** @param {string} k */
export const schichtmodellFeldFuerPlaner = (k) => /schichtmodell/i.test(k) && !PLANER_SCHICHTMODELL_OHNE.includes(k);

/** Rollen, die einen Vorschlag übernehmen dürfen (zusätzlich `plan.edit.all`, nie Demo). */
export const UEBERNAHME_ROLLEN = Object.freeze(["leitung", "planer"]);
/** Arten im Protokoll (Modul „planer“). */
export const UEBERNAHME_PROTOKOLL = Object.freeze({ uebernommen: "planer-uebernommen", rueckgaengig: "planer-rueckgaengig" });
/** Obergrenzen: Einträge je Übernahme (ein Monat × viele Personen), Fenster des Fingerprints in Tagen um den Monat. */
export const UEBERNAHME_GRENZE = Object.freeze({ eintraege: 2000, fensterTage: 31 });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const MONAT = /^\d{4}-\d{2}$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const nein = (grund, mehr) => ({ ok: false, grund, ...(mehr || {}) });

/** Gültiger Kalendermonat JJJJ-MM (2000–2100). */
const monatOk = (ym) => {
  if (typeof ym !== "string" || !MONAT.test(ym)) return false;
  const j = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
  return mo >= 1 && mo <= 12 && j >= 2000 && j <= 2100;
};
/** Gültiger Tag im Monat ym (auch 29.2. nur im Schaltjahr). */
const tagImMonat = (d, ym) => {
  if (typeof d !== "string" || !TAG.test(d) || d.slice(0, 7) !== ym) return false;
  const t = Number(d.slice(8, 10));
  return t >= 1 && t <= dim_(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1);
};
const zeitraumVon = (ym) => ({ von: `${ym}-01`, bis: `${ym}-${pad(dim_(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1))}` });
/** Kennung einer Person oder eines Dienstes: Text oder ganze Zahl, ohne Trenner „|“. */
const kennungOk = (x) => (typeof x === "string" && x.length > 0 && x.length <= 80 && !x.includes("|")) || (typeof x === "number" && Number.isInteger(x));

/** Kennung einer Einheit in einer Tageszuordnung: Text, nie der Marker der Schichtsicht („~…“, einsatzbereiche.mjs). */
const einheitKennungOk = (x) => typeof x === "string" && x.length > 0 && x.length <= 120 && !x.startsWith("~");

/** Stabile JSON-Form (Schlüssel sortiert), Grundlage des Fingerprints. */
const setOwn = (o, k, v) => {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  else o[k] = v;
};
function stabilSchreiben(x, out) {
  if (x === null || typeof x !== "object") { out.push(JSON.stringify(x === undefined ? null : x)); return; }
  if (Array.isArray(x)) {
    out.push("[");
    for (let i = 0; i < x.length; i++) { if (i > 0) out.push(","); stabilSchreiben(x[i], out); }
    out.push("]");
    return;
  }
  const keys = Object.keys(x).sort();
  out.push("{");
  for (let i = 0; i < keys.length; i++) {
    if (i > 0) out.push(",");
    const k = keys[i];
    out.push(JSON.stringify(k), ":");
    stabilSchreiben(x[k], out);
  }
  out.push("}");
}
function stabil(x) {
  const out = [];
  stabilSchreiben(x, out);
  return out.join("");
}

/** Felder des Betriebs, die Regeln, Besetzung und Personentag tragen (ganz in den Fingerprint; `personen` projiziert, s. u.). */
const REGELFELDER = Object.freeze(["personen", "dienstarten", "einheiten", "zyklus", "vorgaben", "qualifikationen", "kompetenzen", "bundesland", "anker", "standorte", "belegung"]);
/**
 * Personenfelder, die KEINE Regel, kein Planer, keine Prüfung und keine Besetzung liest (WP-I7 T0, Review-Befund C1) — sie bleiben aus dem
 * Fingerprint, damit etwa eine neue Push-Anmeldung (mitteilungen.mjs setzt `pushSchluessel`) oder eine geänderte Telefonnummer keinen offenen
 * Vorschlag verbraucht. Seit der datensparsamen Planer-Projektion (Betreiberentscheidung 29.11., Checkpoint 22:44) entscheidet die
 * Positivliste PLANER_PERSONENFELDER (unten); diese Liste bleibt als ausdrücklich entschiedener Ausschluss (Wächter: keines davon steht auf der
 * Positivliste). Grundlage: die Liste der selbst gepflegten Angaben (rechte.mjs SELBST_FELDER: Erreichbarkeit,
 * Zustellung, Kalender, Darstellung) samt der Felder, die nur die eigene Sicht liest (sicht.mjs EIGENE_PERSON/VOLL_PERSON_WEG) — ohne
 * `verfuegbarkeit` und `wunschfrei` (Wünsche zählen für den Planer). Geprüft: keines davon wird im Importbaum von planer.mjs, planer-uebernahme.mjs,
 * planer-verbessern.mjs und erfuellungsbericht.mjs gelesen außer in sicht.mjs, rechte.mjs, mitteilungen.mjs, aufbewahrung.mjs (Sicht, Schreibrecht,
 * Mitteilungen, Aufbewahrung — keine Regel). Nachweis: docs/acc45/WP-I7-nachweis.md „T0 Sichtbarkeitssperre + Basis-Projektion“.
 */
export const BASIS_OHNE_PERSONENFELDER = Object.freeze([
  /* Erreichbarkeit */
  "telefon", "mobil", "email", "emailVorher", "emailGeaendert", "anschrift", "notfallkontakt", "notfall",
  /* Zustellung, Push, Kalender */
  "zustellung", "pushSchluessel", "kalenderVerweis", "kalenderGeheim", "kalenderStand", "weckzeit", "benachrichtigung",
  /* Darstellung der Anwendung */
  "kontrastmodus", "feldmodus", "thema", "glasIntensitaet", "dichte", "tour", "einfuehrung", "handbuch", "startansicht", "wenigerBewegung",
]);
/**
 * Personenfelder, die nie an den Planer gehen und nie in die Planungsgrundlage einfließen (Betreiberentscheidung 29.11., Checkpoint 22:44:
 * Bank-, Steuer-, Sozialversicherungs-, Lohn- und Notizangaben sowie die Personalnummer). Kein Planer-, Regel- oder Prüfweg liest sie
 * (nachgewiesen in pruefungen/intelligence-planer-projektion.test.js). Wächter: keines davon steht auf PLANER_PERSONENFELDER.
 */
export const PLANER_NIE_PERSONENFELDER = Object.freeze(["iban", "steuerId", "sozialversicherung", "gehalt", "lohn", "notiz", "notizen", "personalnummer"]);
/**
 * POSITIVLISTE der Personenfelder, die der Planer erhält (Faden des Rechenpools) und die in die Planungsgrundlage (vorschlagBasis) einfließen —
 * Datenminimierung (Art. 5 Abs. 1 lit. c DSGVO als Gestaltungsziel, keine Rechtsbewertung). Ermittelt aus dem Code, nicht geraten:
 * (1) Lesezugriffe der Rechenkette (planer-rechenworker.mjs: planerEinstieg, planVerbessern, erfuellungsbericht) auf Personen, aufgezeichnet
 * in Prüfungen; (2) jedes Katalogfeld (sicht.mjs PERSONENFELDER), dessen Name im Importbaum des Rechenwegs und der Übernahme vorkommt, außer
 * geprüften Namensgleichheiten (personalnummer nur im Lohnexport istEinfrieren/datev, notiz nur an Paketgrundlage/Krankmeldung, zuschlaege nur
 * am Betrieb, nachweise nur als Parametername, wunschfrei nur im Kommentar). `planungsregeln` ist abgeleitet (planungsregeln.mjs), wird aber
 * gelesen, wenn es vorliegt. `vorname`/`nachname` stehen in Befundtexten der Ausgabe. Jedes andere Feld — auch ein künftiges — geht NICHT an
 * den Planer; liest ihn eine Regel, muss es hier eingetragen werden (Wächter: Aufzeichnung der Lesezugriffe in der Prüfung).
 * `arbeitszeitverteilung` (Betreiberentscheidung 12.12. 19:00 Nr. 1): für die Gutschrift bei Urlaub und Krankheit; nur in den
 * Rechenfaden des Servers und den Fingerabdruck (Hash), nie an externe Anbieter; die Lesesicht der Rollen (sicht.mjs) bleibt.
 */
export const PLANER_PERSONENFELDER = Object.freeze(["id", "vorname", "nachname", "funktion", "rolle", "bereich", "sichtbereich", "planungsregeln", "status",
  "anonym", "zugehoerigkeit", "eintritt", "austritt", "unterbrechungen", "imSchichtdienst", "schichtdienstAb", "springer", "teilzeit", "wochenstunden", "stundenuebertrag", "startsaldo", "kontobuchungen", "qualifikationen",
  "qualNachweise", "kompetenzNachweise", "einschraenkungen", "verfuegbarkeit", "schutz", "mutterschutz", "mutterschutzEinwilligungen", "bereitschaftOptOut", "schwerbehindert",
  "nachtvorsorge", "geburtstag", "geburtsdatum", "schichtmodellZuordnungen", "arbeitszeitverteilung"]);
const PLANER_FELD = new Set(PLANER_PERSONENFELDER);
/**
 * Schlüssel, die in Einträgen VERSCHACHTELTER Listen zugelassener Personenfelder (z. B. `kompetenzNachweise[].durch` = Name der eintragenden
 * Person, `qualNachweise`) nicht an den Planer gehen: Namen Handelnder und Freitexte. Kein Rechenweg liest sie (tiefe Proxy-Aufzeichnung,
 * pruefungen/intelligence-planer-projektion.test.js Abschnitt 6). Korrektur nach Review (PR #687, B-3: generisch statt Einzelloch).
 */
export const PLANER_VERSCHACHTELT_OHNE = Object.freeze(["durch", "notiz", "notizen", "grund", "kommentar", "bemerkung", "begruendung"]);
/**
 * Schlüssel einer Abwesenheit, die nicht an den Planer gehen: die Freitexte und Nachweise des Art.-9-Katalogs (sicht.mjs
 * ART9_FELDER.abwesenheit, Gleichstand geprüft) — bei Krankheit Gesundheitsangaben. Gelesen werden nur `personId`, `art`, `von`, `bis`
 * (Aufzeichnung wie oben). Gilt für Faden UND Fingerabdruck (sonst wiche die Basis der Projektion vom vollen Betrieb ab).
 */
export const PLANER_ABWESENHEIT_OHNE = Object.freeze(["notiz", "grund", "anmerkung", "nachweis"]);
const ohneSchluessel = (o, ohne) => {
  const aus = {};
  const keys = Object.keys(o);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (!ohne.includes(k)) setOwn(aus, k, o[k]);
  }
  return aus;
};
/** `abwesenheiten` für Planer und Fingerprint: jeder Eintrag ohne PLANER_ABWESENHEIT_OHNE. Unlesbares bleibt. Rein. */
export function abwesenheitenFuerPlaner(liste) {
  return Array.isArray(liste) ? liste.map((a) => (istObjekt(a) ? ohneSchluessel(a, PLANER_ABWESENHEIT_OHNE) : a)) : liste;
}
/**
 * Ersatz für `einstellungen.branchenmodule[*].mitbestimmung.grundlage` (Freitext der Leitung, z. B. Betriebsvereinbarung) im Faden und im
 * Fingerabdruck. Kein Rechenweg liest den Text (tiefe Proxy-Aufzeichnung, pruefungen/intelligence-planer-projektion.test.js Abschnitt 7);
 * gefragt wird nur, ob er eine nicht leere Zeichenkette ist (branchenmodule.mjs mitbestimmungBestaetigt über modulAktiv, sobald ein
 * mitbestimmungspflichtiges Modul wirksam wird). Darum NICHT ersatzlos entfernt (sonst wiche modulAktiv im Faden vom Server ab), sondern:
 * nicht leerer Text ⇒ diese Kennung, leerer Text ⇒ "", kein Text ⇒ null — für mitbestimmungBestaetigt gleichwertig (Review PR #687, C-3).
 */
export const MITBESTIMMUNG_GRUNDLAGE_HINTERLEGT = "hinterlegt";
const grundlageKennung = (g) => (typeof g === "string" ? (g.trim() ? MITBESTIMMUNG_GRUNDLAGE_HINTERLEGT : "") : null);
/**
 * `einstellungen` für Planer und Fingerprint: ohne `modulprotokoll`; je Branchenmodul mit gespeicherter Mitbestimmung die Grundlage nur
 * als Kennung (MITBESTIMMUNG_GRUNDLAGE_HINTERLEGT). Alles andere unverändert (gleiche Schlüsselfolge); Unlesbares bleibt. Rein.
 * @param {any} e
 */
export function einstellungenFuerPlaner(e) {
  if (!istObjekt(e)) return e;
  /** @type {Record<string, any>} */
  const aus = Object.fromEntries(Object.entries(e).filter(([k]) => k !== "modulprotokoll"));
  if (istObjekt(aus.branchenmodule))
    aus.branchenmodule = Object.fromEntries(Object.entries(aus.branchenmodule).map(([id, x]) => [id,
      istObjekt(x) && istObjekt(x.mitbestimmung) && hat(x.mitbestimmung, "grundlage")
        ? { ...x, mitbestimmung: { ...x.mitbestimmung, grundlage: grundlageKennung(x.mitbestimmung.grundlage) } } : x]));
  return aus;
}
/**
 * Ersatz für `personen[].qualNachweise[].datei` (Dateiname des Nachweises, kann den Namen der Person tragen) im Faden und im Fingerabdruck
 * (Review PR #692, B-1/C-2). Im Rechenweg des Fadens liest ihn nur fachpruefung.mjs nachweisStand, das ihn in seinen Rückgabewert kopiert;
 * dessen Leser im Rechenweg (engine/befunde.mjs, engine/einsatz.mjs) nutzen nur `stand`/`ablauf` — im Ergebnis steht er nie (byte-gleich
 * geprüft). Leser in der OBERFLÄCHE (src/ansichten/nachweispflege.jsx, nachweise.jsx über src/lib/fachlogik.js) bekommen den vollen Bestand,
 * nicht den Faden; nachweisStand bleibt darum unverändert. Nicht leere Zeichenkette ⇒ diese Kennung, alles andere unverändert.
 */
export const NACHWEIS_DATEI_HINTERLEGT = "hinterlegt";
const dateiKennung = (x) => (hat(x, "datei") && typeof x.datei === "string" && x.datei !== "" ? { ...x, datei: NACHWEIS_DATEI_HINTERLEGT } : x);
/** Ein zugelassenes Personenfeld: Listen von Objekten ohne PLANER_VERSCHACHTELT_OHNE je Eintrag (in `qualNachweise` dazu `datei` nur als
    Kennung); alles andere unverändert. */
const personenWert = (v, k) => (Array.isArray(v) ? v.map((x) => {
  if (!istObjekt(x)) return x;
  const o = ohneSchluessel(x, PLANER_VERSCHACHTELT_OHNE);
  return k === "qualNachweise" ? dateiKennung(o) : o;
}) : v);
/**
 * `personen` für Planer und Fingerprint: jede Person nur mit den Feldern der Positivliste (`liste`, Standard PLANER_PERSONENFELDER; ein anderer
 * Wert nur in Prüfungen). Unlesbares (keine Liste, kein Objekt) bleibt unverändert, damit es im Fingerprint sichtbar bleibt. Rein.
 * @param {any} personen @param {readonly string[]} [liste]
 */
export function personenFuerPlaner(personen, liste = PLANER_PERSONENFELDER) {
  const erlaubt = liste === PLANER_PERSONENFELDER ? PLANER_FELD : new Set(liste);
  if (!Array.isArray(personen)) return personen;
  const out = new Array(personen.length);
  for (let i = 0; i < personen.length; i++) {
    const p = personen[i];
    if (!istObjekt(p)) { out[i] = p; continue; }
    const obj = {};
    const keys = Object.keys(p);
    for (let j = 0; j < keys.length; j++) {
      const k = keys[j];
      if (erlaubt.has(k)) setOwn(obj, k, personenWert(p[k], k));
    }
    out[i] = obj;
  }
  return out;
}

/**
 * Stabiler Fingerprint des für die Übernahme relevanten Stands eines Monats. Wird beim Erzeugen des Vorschlags als `vorschlag.basis`
 * gespeichert. Nach außen nur der Hash (keine Namen, keine Personendaten). Rein; wirft nie (unlesbarer Stand: null).
 * @param {any} m Betrieb @param {string} ym Monat JJJJ-MM
 * @returns {string | null}
 */
export function vorschlagBasis(m, ym) {
  try {
    if (!istObjekt(m) || !monatOk(ym)) return null;
    const z = zeitraumVon(ym);
    const von = addDays(z.von, -UEBERNAHME_GRENZE.fensterTage), bis = addDays(z.bis, UEBERNAHME_GRENZE.fensterTage);
    const imFenster = (k) => { const d = typeof k === "string" ? k.slice(-10) : ""; return TAG.test(d) && d >= von && d <= bis; };
    const filterFenster = (src) => {
      const out = {};
      const keys = Object.keys(src);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (imFenster(k)) setOwn(out, k, src[k]);
      }
      return out;
    };
    const ab = istObjekt(m.abweichungen) ? filterFenster(m.abweichungen) : { _form: typeof m.abweichungen };
    const roh = hat(m, ANGEHEFTET_FELD) ? m[ANGEHEFTET_FELD] : undefined;
    const anh = roh === undefined ? null : istObjekt(roh) ? filterFenster(roh) : { _unlesbar: stabil(roh) };
    const abw = Array.isArray(m.abwesenheiten)
      ? abwesenheitenFuerPlaner(m.abwesenheiten).filter((a) => !istObjekt(a) || typeof a.von !== "string" || typeof a.bis !== "string" || (a.von <= bis && a.bis >= von)).map(stabil).sort()
      : { _form: typeof m.abwesenheiten };
    const einst = istObjekt(m.einstellungen) ? einstellungenFuerPlaner(m.einstellungen) : { _form: stabil(m.einstellungen) };
    const regeln = {};
    for (const f of REGELFELDER) if (hat(m, f)) regeln[f] = f === "personen" ? personenFuerPlaner(m[f]) : m[f];
    for (const f of Object.keys(m).filter(schichtmodellFeldFuerPlaner)) regeln[f] = m[f];
    /* v: 3 — Personen nur mit der Positivliste PLANER_PERSONENFELDER (datensparsame Planer-Projektion); v: 2 (T0) schloss nur
       BASIS_OHNE_PERSONENFELDER aus. Ein mit v: 2 gehaltener Vorschlag passt nie mehr ⇒ `seit-vorschlag-geaendert` bzw. `veraltet`.
       Seit Review B-3 (im selben, noch nicht ausgelieferten Schritt, daher weiter v: 3): Abwesenheiten ohne PLANER_ABWESENHEIT_OHNE,
       verschachtelte Personeneinträge ohne PLANER_VERSCHACHTELT_OHNE — wie im Faden. Seit Review C-3 (ebenso v: 3): die
       Mitbestimmungsgrundlage der Branchenmodule nur als Kennung (einstellungenFuerPlaner); ohne gespeicherte Mitbestimmung unverändert (die
       mitbestimmungspflichtigen Module stehen auf „geplant“ und sind über den Schreibweg heute nicht einschaltbar). Seit Review #692 C-2 (ebenso v: 3): `qualNachweise[].datei` nur als Kennung
       (personenFuerPlaner, NACHWEIS_DATEI_HINTERLEGT). */
    /* W99: Modulfelder der Branchenmodule nur als Hash und nur, wenn sie etwas tragen — ohne sie bleibt die Basis exakt die
       bisherige. W106: Welche Felder das sind, weiß nur das Randmodul (planer-modulfelder.mjs); der Rechenkern nennt sie nicht. */
    const modul = modulPlananteil(m, imFenster);
    /* Bedarf je Einheit (planer-einheit.mjs): Der Planer rechnet die Einheit einer Person am Tag aus Tageszuordnung, Rotation und
       Zugehörigkeit (bereich.mjs). Tageszuordnungen im Fenster und Rotationen gehen deshalb in die Basis — nur, wenn sie etwas tragen
       (sonst bleibt die Basis exakt die bisherige). */
    const zuordnung = {};
    if (hat(m, "einsatzbereiche")) {
      const w = istObjekt(m.einsatzbereiche) ? filterFenster(einsatzbereicheFuerPlaner(m.einsatzbereiche)) : { _form: typeof m.einsatzbereiche };
      if (Object.keys(w).length) zuordnung.einsatzbereiche = w;
    }
    if (hat(m, "rotationen")) {
      const w = istObjekt(m.rotationen) ? rotationenFuerPlaner(m.rotationen) : { _form: typeof m.rotationen };
      if (Object.keys(w).length) zuordnung.rotationen = w;
    }
    const text = stabil({ v: 3, ym, abweichungen: ab, angeheftet: anh, abwesenheiten: abw, einstellungen: einst, regeln,
      ...(Object.keys(modul).length ? { modul } : {}), ...(Object.keys(zuordnung).length ? { zuordnung } : {}) });
    return `sha256:${sha256Hex(text)}`;
  } catch {
    return null;
  }
}

/**
 * Rotationseinträge (Modul Rotation, modul-rotation.mjs) für den Planer: nur die Schlüssel, aus denen die Zurechnung zur Einheit gerechnet wird
 * (bereich.mjs einsatzZurechnungAm → einsatzEinheitRotation) — nie der Vermerk der Bestätigung (Freitext). Ziele (Checkliste) wirken nicht auf den
 * Plan und entfallen. Gilt an BEIDEN Stellen gemeinsam: Basis des Vorschlags und Projektion für den Faden. Unlesbares bleibt, wie es ist.
 */
export const ROTATION_PLANER_FELDER = Object.freeze(["id", "personId", "art", "von", "bis", "einheitId", "bestaetigt"]);
/** @param {any} w */
export function rotationenFuerPlaner(w) {
  if (!istObjekt(w)) return w;
  /* Nur Einträge, die die Rechnung liest (modul-rotation.mjs rotationListe: Objekte); alles andere wirkt nicht und geht nicht mit. */
  return Object.fromEntries(Object.entries(w).filter(([, e]) => istObjekt(e) && e.art !== "ziel")
    .map(([k, e]) => [k, Object.fromEntries(ROTATION_PLANER_FELDER.filter((f) => hat(e, f)).map((f) => [f, e[f]]))]));
}
/**
 * Tageszuordnungen zum Einsatzbereich (`einsatzbereiche`, { "Person|JJJJ-MM-TT": Einheit }) für den Planer: nur Einträge in dieser Form
 * (Schlüssel mit Tag, Wert eine Kennung) — ein Eintrag in anderer Form wirkt in der Zurechnung nicht (bereich.mjs einsatzZurechnungAm: keine
 * Einheit heißt so) und geht nicht mit. Gilt an BEIDEN Stellen gemeinsam: Basis des Vorschlags und Projektion für den Faden.
 * @param {any} w
 */
export function einsatzbereicheFuerPlaner(w) {
  if (!istObjekt(w)) return w;
  return Object.fromEntries(Object.entries(w).filter(([k, v]) => TAG.test(k.slice(-10)) && k.charAt(k.length - 11) === "|"
    && ((typeof v === "string" && v.length <= 120) || (typeof v === "number" && Number.isFinite(v)))));
}

/** Darf die Rolle übernehmen bzw. rückgängig machen? Leitung/Planung mit plan.edit.all, nie Demo. `demo` muss ein echtes Boolean
    `false` sein (serverseitig aus der Sitzung gesetzt); fehlt es oder ist es kein Boolean: verweigert (fail closed). */
export function darfUebernehmen(kontext) {
  if (!istObjekt(kontext) || typeof kontext.demo !== "boolean" || kontext.demo || typeof kontext.rolle !== "string") return false;
  return UEBERNAHME_ROLLEN.includes(kontext.rolle) && darf(kontext.rolle, "plan.edit.all");
}

/** Planer-Freigabe wie im Einstieg (ohne Planlauf): null = frei, sonst die Kennung. Auch für den Verbessern-Weg (WP-I9 PR-B). */
export function planerSperre(m, kontext) {
  if (!(PLANER_AN || kontext.freigabe === true)) return "planer-nicht-freigegeben";
  const e = m.einstellungen;
  let pause = true;
  try { pause = kiSteuerungUnlesbar(e) || kiPauseAktiv(e); } catch { pause = true; }
  if (pause) return "planer-pausiert";
  let code = "KI_EINGABE";
  try { code = kiPlanerEntscheidung(e); } catch { code = "KI_EINGABE"; }
  if (code === "KI_PAUSIERT") return "planer-pausiert";
  if (code !== "OK") return "planer-im-betrieb-aus";
  let modus = "aus";
  try { modus = planerModusWirksam(e, true); } catch { modus = "aus"; }
  return modus === "knopfdruck" || modus === "automatisch" ? null : "planer-im-betrieb-aus";
}

/** Zeit des Kontexts (ISO); null, wenn ungültig. */
const zeitAus = (kontext) => {
  if (!istObjekt(kontext) || typeof kontext.jetzt !== "string" || kontext.jetzt.length > 40) return null;
  const t = new Date(kontext.jetzt);
  return Number.isFinite(t.getTime()) ? t : null;
};

/** Gemeinsame Vorprüfung: Rolle, Zeit, Betrieb, Monat. null = in Ordnung. */
function vorpruefung(m, ym, kontext) {
  if (!darfUebernehmen(kontext)) return "keine-berechtigung";
  if (!zeitAus(kontext)) return "zeit-ungueltig";
  if (!istObjekt(m) || !Array.isArray(m.personen) || !Array.isArray(m.dienstarten) || !istObjekt(m.abweichungen)) return "betrieb-ungueltig";
  /* Eine gefilterte Sicht (Entwürfe ausgeblendet, Ist-Daten gekürzt) ist kein Betriebsstand: darauf wird nichts geprüft. */
  if (hat(m, "sichtEntwuerfe") || hat(m, "sichtIstDaten")) return "betrieb-ungueltig";
  if (!monatOk(ym)) return "monat-ungueltig";
  if (monatAbgeschlossen(m, ym)) return "monat-abgeschlossen";
  return null;
}

/** Liegt der Tag vor dem heutigen Betriebstag (Europe/Berlin aus kontext.jetzt)? Heute selbst ist nicht vergangen (planungsreife). */
const vergangen = (d, kontext) => d < betriebstag(/** @type {Date} */ (zeitAus(kontext)));

/** Auswahl lesen: jede Einteilung genau einmal, aus dem Vorschlag, im Monat. */
function auswahlLesen(ym, vorschlag, auswahl) {
  if (!istObjekt(vorschlag) || vorschlag.status !== "ok" || vorschlag.ym !== ym || !Array.isArray(vorschlag.gesetzt)) return { grund: "vorschlag-ungueltig" };
  if (typeof vorschlag.basis !== "string" || !vorschlag.basis.startsWith("sha256:")) return { grund: "vorschlag-ohne-basis" };
  if (!Array.isArray(auswahl)) return { grund: "auswahl-ungueltig" };
  if (!auswahl.length) return { grund: "auswahl-leer" };
  if (auswahl.length > UEBERNAHME_GRENZE.eintraege || vorschlag.gesetzt.length > UEBERNAHME_GRENZE.eintraege) return { grund: "auswahl-zu-gross" };
  const imVorschlag = new Map();
  for (const g of vorschlag.gesetzt) if (istObjekt(g) && kennungOk(g.personId) && kennungOk(g.dienstId) && tagImMonat(g.datum, ym)) imVorschlag.set(`${g.personId}|${g.datum}|${g.dienstId}`, g);
  /* Tageszuordnungen des Vorschlags (Kopf): je Schlüssel die genannte Einheit, roh — die Prüfung urteilt je Eintrag. Eine Zuordnung zu
     einem Schlüssel, den der Vorschlag nicht setzt, oder eine doppelte macht den Vorschlag ungültig. */
  const zuV = new Map();
  if (hat(vorschlag, "tageszuordnungen")) {
    if (!Array.isArray(vorschlag.tageszuordnungen) || vorschlag.tageszuordnungen.length > vorschlag.gesetzt.length) return { grund: "vorschlag-ungueltig" };
    const gesetztSchl = new Set([...imVorschlag.values()].map((g) => `${g.personId}|${g.datum}`));
    for (const z of vorschlag.tageszuordnungen) {
      const k = istObjekt(z) ? `${z.personId}|${z.datum}` : "";
      if (!gesetztSchl.has(k) || zuV.has(k)) return { grund: "vorschlag-ungueltig" };
      zuV.set(k, z.einheitId);
    }
  }
  const schl = new Set(), eintraege = [];
  for (const a of auswahl) {
    if (!istObjekt(a) || !kennungOk(a.personId) || !kennungOk(a.dienstId) || !tagImMonat(a.datum, ym)) return { grund: "auswahl-ungueltig" };
    const k = `${a.personId}|${a.datum}`;
    if (schl.has(k)) return { grund: "auswahl-doppelt" };
    if (!imVorschlag.has(`${k}|${a.dienstId}`)) return { grund: "auswahl-nicht-im-vorschlag" };
    schl.add(k);
    /* Die Einheit der Tageszuordnung kommt allein aus dem Vorschlag (am Server gehalten), nie aus der Auswahl. */
    eintraege.push({ personId: a.personId, datum: a.datum, dienstId: a.dienstId, schluessel: k, ...(zuV.has(k) ? { einheitId: zuV.get(k) } : {}) });
  }
  return { eintraege };
}

/**
 * Prüft eine Übernahme, fail-closed, in dieser Reihenfolge: Rolle/Recht, Planer-Freigabe (Schalter, Pause, Modus), Eingaben,
 * Anheftungen lesbar, bereits übernommen, Basis-Fingerprint, je Eintrag auf dem echten aktuellen Stand, Nachprüfung der ganzen Auswahl.
 * @param {any} m aktueller Betrieb @param {string} ym @param {any} vorschlag Ergebnis des Planers mit `basis`
 * @param {{ personId: any, datum: string, dienstId: any }[]} auswahl Teilmenge von vorschlag.gesetzt
 * @param {{ rolle: string, demo?: boolean, jetzt: string, freigabe?: boolean, bestaetigt?: boolean, tageszuordnung?: boolean }} kontext
 * @returns {{ ok: true, eintraege: any[], vorwerte: Record<string, string | null> } | { ok: false, grund: string, abgelehnt?: { index: number, grund: string, regeln?: string[] }[] }}
 */
export function uebernahmePruefen(m, ym, vorschlag, auswahl, kontext) {
  try {
    const v = vorpruefung(m, ym, kontext);
    if (v) return nein(v);
    const sperre = planerSperre(m, kontext);
    if (sperre) return nein(sperre);
    const a = auswahlLesen(ym, vorschlag, auswahl);
    if (a.grund) return nein(a.grund);
    const anh = anheftungenLesen(m);
    if (!anh.ok) return nein("anheftungen-unlesbar");
    const ab = m.abweichungen;
    if (a.eintraege.every((e) => hat(ab, e.schluessel) && ab[e.schluessel] === e.dienstId)) return nein("bereits-uebernommen");
    const basis = vorschlagBasis(m, ym);
    if (!basis || basis !== vorschlag.basis) return nein("seit-vorschlag-geaendert");

    const tag = betriebstag(zeitAus(kontext));
    return mitTagesdatum(tag, () => {
      const abgelehnt = [];
      const vorwerte = {};
      /* Stand mit der ganzen Auswahl (nur die gewählten Schlüssel ändern sich). */
      const neuAb = { ...ab };
      for (const e of a.eintraege) neuAb[e.schluessel] = e.dienstId;
      const budget = neuesVorgabenBudget();
      const opt = { vorgabenBudget: budget, vorgabenAutomatisch: true, daById: daByIdFuer(m), heuteTag: tag };
      const pById = new Map();
      const idByStr = new Map();
      let idEindeutig = true;
      for (const x of m.personen) {
        if (!x) continue;
        if (!pById.has(x.id)) pById.set(x.id, x);
        if (idEindeutig) {
          if (typeof x.id !== "string" && typeof x.id !== "number") idEindeutig = false;
          else {
            const s = String(x.id);
            if (idByStr.has(s) && idByStr.get(s) !== x.id) idEindeutig = false;
            else idByStr.set(s, x.id);
          }
        }
      }
      const daById = new Map();
      for (const x of m.dienstarten) if (x && !daById.has(x.id)) daById.set(x.id, x);
      const quoteInfo = fachkraftQuoteDienste(m);
      /* Bedarf je Einheit (planer-einheit.mjs): dieselbe Rechnung wie im Planer; ohne Einheitenbedarf aus. */
      /** @type {any} */
      const einheitenBasis = einheitenRechner(m, quoteInfo);
      /* Tageszuordnung der Springerdienste (Kopf): zuerst je Eintrag Form, Einheit und Person — nur was das besteht, geht in den Betrieb
         MIT den Zuordnungen (`mZ`); darauf laufen alle weiteren Prüfungen (der Stand, der geschrieben wird). Ohne Zuordnung ist `mZ` = `m`. */
      const mitZuordnung = kontext.tageszuordnung !== false;
      const zuFalsch = new Set(), zu = new Map();
      const bestandZu = istObjekt(m.einsatzbereiche) ? m.einsatzbereiche : {};
      if (mitZuordnung) a.eintraege.forEach((e, index) => {
        if (!hat(e, "einheitId")) return;
        const p = pById.get(e.personId);
        const z = p ? einsatzZurechnungAm(m, p, e.datum) : null;
        const gut = einheitKennungOk(e.einheitId) && einheitenBasis.an === true && einheitenBasis.einheiten.includes(e.einheitId) && einheitenBasis.traegt(e.dienstId, e.datum)
          && !!z && z.einheit === null && z.art === "pool" && !hat(bestandZu, e.schluessel);
        if (gut) zu.set(e.schluessel, e.einheitId); else zuFalsch.add(index);
      });
      const mZ = zu.size ? mitZuordnungen(m, zu) : m;
      /** @type {any} */
      const einheiten = zu.size ? einheitenRechner(mZ, quoteInfo) : einheitenBasis;
      const stand = { ...mZ, abweichungen: neuAb };
      /* Gemeinsamer personTag-Lauf-Zwischenspeicher (wie planer.mjs): verhindert, dass besAbweichungenAm je Eintrag die gesamte
         Abweichungstabelle neu nach Tag indiziert (sonst O(Einträge × Schlüssel)). Nur ohne Posten, ohne sichtEntwuerfe, bei schlichtem
         Abweichungs-Objekt und ohne String-ID-Kollisionen (z. B. 1 vs. "1"). `ptagAbByPerson` bleibt bei abgelehnten Einträgen synchron
         mit `ohneAb`; nachpruefen läuft nur ohne Ablehnungen und übernimmt den Cache direkt von `stand`. */
      const abProto = Object.getPrototypeOf(ab);
      const ptagAktiv = !mZ.dienstarten.some((x) => x && x.posten) && !mZ.sichtEntwuerfe && (abProto === Object.prototype || abProto === null) && idEindeutig;
      const ptagBasis = ptagAktiv ? new Map() : null;
      const ptagAbByPerson = ptagAktiv ? new Map() : null;
      let ptagMinD = "\uffff", ptagMaxD = "";
      if (ptagAktiv) {
        const ks = Object.keys(neuAb);
        for (let i = 0; i < ks.length; i += 1) {
          const k = ks[i];
          const val = neuAb[k];
          if (val === undefined) continue;
          const sep = k.lastIndexOf("|");
          if (sep < 0) continue;
          const pidStr = k.slice(0, sep);
          const pid = idByStr.has(pidStr) ? idByStr.get(pidStr) : pidStr;
          const d = k.slice(sep + 1);
          let pm = ptagAbByPerson.get(pid);
          if (!pm) { pm = new Map(); ptagAbByPerson.set(pid, pm); }
          pm.set(d, val);
          if (d < ptagMinD) ptagMinD = d;
          if (d > ptagMaxD) ptagMaxD = d;
        }
        ptagLaufCacheSetzen(stand, { basis: ptagBasis, abByPerson: ptagAbByPerson, minD: ptagMinD, maxD: ptagMaxD, hasOverride: false, overridePid: null, overrideDay: "", overrideVal: undefined });
      }
      /** Besteht ohne diesen Eintrag eine Lücke in der Einheit der Person (Springer: Netto-Lücke der Einheiten)? */
      const einheitLuecke = (ohne, p, d, da) => { if (!einheiten.an) return false; const k = einheiten.passt(ohne, p, d, da.id, 1, true, false); return k === EINHEIT_PASST.einheit || k === EINHEIT_PASST.pool; };
      /* Gemeinsame Tabelle `neuAb` statt einer zweiten Kopie von `abweichungen`; nur dieser Schlüssel wird temporär zurückgesetzt
         und am Ende der Runde wieder auf die Auswahl gestellt (bei Ablehnung wird `stand` nicht weiterverwendet). */
      a.eintraege.forEach((e, index) => {
        const p = pById.get(e.personId);
        const da = daById.get(e.dienstId);
        let abgelehntJetzt = false;
        const weg = (grund, regeln) => { abgelehntJetzt = true; abgelehnt.push({ index, grund, ...(regeln ? { regeln } : {}) }); };
        if (e.datum < tag) return weg("vergangen");
        if (!da) return weg("dienst-unbekannt");
        if (!p) return weg("person-unbekannt");
        const jetztTag = personTag(m, p, e.datum);
        if (jetztTag.quelle === "extern") return weg("nicht-im-dienst");
        if (abwesenheitAm(m, p.id, e.datum)) return weg("abwesend");
        if (anheftungSperrt(anh, p.id, e.datum)) return weg("angeheftet");
        /* Rohstand: nur „kein Eintrag“ oder ausdrücklich „-“ ist frei; "" / null / sonstige Werte gelten als belegt. */
        if (jetztTag.dienstId || (hat(ab, e.schluessel) && ab[e.schluessel] !== "-")) return weg("schluessel-belegt");
        vorwerte[e.schluessel] = hat(ab, e.schluessel) ? ab[e.schluessel] : null;
        /* Stand ohne diesen Eintrag (übrige Auswahl bleibt): Lücke muss noch bestehen, keine harte Regel. */
        const ov = hat(ab, e.schluessel) ? ab[e.schluessel] : undefined;
        if (hat(ab, e.schluessel)) neuAb[e.schluessel] = ab[e.schluessel]; else delete neuAb[e.schluessel];
        try {
          const ohne = { ...mZ, abweichungen: neuAb };
          if (ptagAktiv) ptagLaufCacheSetzen(ohne, { basis: ptagBasis, abByPerson: ptagAbByPerson, minD: ptagMinD, maxD: ptagMaxD, hasOverride: true, overridePid: e.personId, overrideDay: e.datum, overrideVal: ov });
          /* Tageszuordnung: Regel 1 für die Einheit des Vorschlags (der Einheit fehlt ohne diesen Eintrag jemand; nie über den Bedarf). */
          if (zuFalsch.has(index) || (zu.has(e.schluessel) && !zuordnungPasst(einheiten, ohne, p, e.datum, da.id))) return weg("einheit-zuordnung");
          const b = besetzung(ohne, e.datum)[da.id];
          /* Fachkraftquote (nur mit wirkendem Modul): fehlt ohne diesen Eintrag eine Fachkraft zur Quote, besteht die Lücke auch bei voller Kopfzahl. */
          /* Bedarf je Einheit: die Lücke kann auch nur in der Einheit der Person bestehen (betriebsweit ist die Kopfzahl dann erreicht, weil ein
             anderer Bereich überbesetzt ist) — der Planer füllt sie (planer.mjs, Kopf „Bedarf je Einheit“), die Übernahme erkennt sie ebenso. */
          if (!b || !(b.diff < 0 || b.qualFehlt || (quoteInfo.size > 0 && fachkraftQuoteLuecke(ohne, b, quoteInfo.get(da.id)) > 0) || einheitLuecke(ohne, p, e.datum, da))) return weg("keine-luecke");
          const harte = hindernisBefunde(ohne, p, e.datum, da, opt).filter((x) => x.sperrt || stufeRang(x.stufe) >= 2);
          if (harte.length) return weg("regel", [...new Set(harte.map((x) => String(x.regel)))].sort());
        } finally {
          if (!abgelehntJetzt) neuAb[e.schluessel] = e.dienstId;
          else if (ptagAktiv) {
            let pm = ptagAbByPerson.get(e.personId);
            if (ov !== undefined) {
              if (!pm) { pm = new Map(); ptagAbByPerson.set(e.personId, pm); }
              pm.set(e.datum, ov);
            } else if (pm) pm.delete(e.datum);
          }
        }
      });
      if (abgelehnt.length) return nein("eintrag-abgelehnt", { abgelehnt });
      /* Nachprüfung des Planers über die ganze Auswahl (Bestandspersonen/Posten, Vorwärts, Planbefunde, Anheften). */
      const n = nachpruefen(mZ, stand, a.eintraege.map(({ personId, datum, dienstId }) => ({ personId, datum, dienstId })), neuesVorgabenBudget());
      if (!n.durch) return nein("nachpruefung-nicht-bestanden", { abgelehnt: [] });
      return { ok: true, eintraege: a.eintraege.map(({ personId, datum, dienstId, schluessel }) => ({ personId, datum, dienstId, ...(zu.has(schluessel) ? { einheitId: zu.get(schluessel) } : {}) })), vorwerte };
    });
  } catch {
    return nein("pruefung-fehlgeschlagen");
  }
}

/** Kurze, deterministische Kennung eines Änderungseintrags (kein Zufall, keine Uhr). */
const kennung = (praefix, ...teile) => `${praefix}${sha256Hex(teile.join("\u0000")).slice(0, 16)}`;
/** Zeit wie in den bestehenden Änderungseinträgen (de-DE, Europe/Berlin). */
const zeitText = (t) => t.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });

/**
 * Wendet eine geprüfte Übernahme an — als Daten. Verlangt die ausdrückliche Bestätigung eines Menschen (`kontext.bestaetigt === true`),
 * auch im Modus „automatisch“. Rein; wirft nie; die Eingaben bleiben unverändert.
 * @returns {{ ok: true, patch: { abweichungen: Record<string, any>, einsatzbereiche?: Record<string, any> }, rueckgaengig: any, protokoll: any, aenderungen: any[], mitteilungen: any }
 *   | { ok: false, grund: string, abgelehnt?: any[] }}
 */
export function uebernahmeAnwenden(m, ym, vorschlag, auswahl, kontext) {
  try {
    if (!darfUebernehmen(kontext)) return nein("keine-berechtigung");
    if (kontext.bestaetigt !== true) return nein("bestaetigung-fehlt");
    /** @type {any} */
    const p = uebernahmePruefen(m, ym, vorschlag, auswahl, kontext);
    if (!p.ok) return p;
    const t = zeitAus(kontext);
    const heute = betriebstag(t);
    const zeit = zeitText(t);
    /** @type {{ abweichungen: Record<string, any>, einsatzbereiche?: Record<string, any> }} */
    const patch = { abweichungen: {} };
    const eintraege = [];
    const aenderungen = [];
    /* Tageszuordnungen der Springerdienste (Kopf): nur, was die Prüfung bestätigt hat; ohne sie bleibt der Patch bei `abweichungen`. */
    /** @type {Record<string, any>} */
    const zuordnung = {};
    for (const e of p.eintraege) {
      const k = `${e.personId}|${e.datum}`;
      patch.abweichungen[k] = e.dienstId;
      if (hat(e, "einheitId")) zuordnung[k] = e.einheitId;
      eintraege.push({ schluessel: k, vorher: p.vorwerte[k], nachher: e.dienstId, ...(hat(e, "einheitId") ? { einheit: e.einheitId } : {}) });
      aenderungen.push({ id: kennung("c-pu-", vorschlag.basis, kontext.jetzt, k, String(e.dienstId)), personId: e.personId, datum: e.datum, von: "-", nach: e.dienstId,
        zeit, vorlauf: between(heute, e.datum), quelle: "planer" });
    }
    const zuordnungen = Object.keys(zuordnung).length;
    if (zuordnungen) patch.einsatzbereiche = zuordnung;
    const tage = p.eintraege.map((e) => e.datum).sort();
    const personen = new Set(p.eintraege.map((e) => String(e.personId)));
    return {
      ok: true,
      patch,
      rueckgaengig: { art: "planer-uebernahme", ym, basis: vorschlag.basis, am: kontext.jetzt, eintraege },
      protokoll: { modul: "planer", art: UEBERNAHME_PROTOKOLL.uebernommen, am: kontext.jetzt, von: kontext.rolle, anzahl: eintraege.length, zeitraum: { von: tage[0], bis: tage[tage.length - 1] },
        ...(zuordnungen ? { tageszuordnungen: zuordnungen } : {}) },
      aenderungen,
      /* Nur ein Hinweis als Daten: ob Beschäftigte benachrichtigt werden, entscheidet der Betreiber (offen); hier wird nichts verschickt. */
      mitteilungen: { versandt: false, planFreigegeben: freigegebeneMonate(m).has(ym), betroffenePersonen: personen.size },
    };
  } catch {
    return nein("anwendung-fehlgeschlagen");
  }
}

/** Namen, die als Schlüssel eines einfachen Objekts nie geschrieben werden (Prototyp). */
const VERBOTEN = new Set(["__proto__", "constructor", "prototype"]);
/** Schlüsselform „Person|JJJJ-MM-TT“ (Person: Kennung ohne „|“, kein Prototyp-Name; Tag gültig; ym wahlweise). */
function schluesselOk(k, ym) {
  if (typeof k !== "string" || k.length > 100) return false;
  const i = k.indexOf("|");
  if (i < 1 || k.lastIndexOf("|") !== i) return false;
  const person = k.slice(0, i), d = k.slice(i + 1);
  if (!kennungOk(person) || VERBOTEN.has(person) || !TAG.test(d) || !monatOk(d.slice(0, 7))) return false;
  return tagImMonat(d, ym === undefined ? d.slice(0, 7) : ym);
}

/** Rückgängig-Daten lesen: Vorwert nur „kein Eintrag“ (null) oder „-“ — mehr kann eine Übernahme nie überschrieben haben. */
function rueckLesen(ym, r) {
  if (!istObjekt(r) || r.art !== "planer-uebernahme" || r.ym !== ym || !Array.isArray(r.eintraege) || !r.eintraege.length || r.eintraege.length > UEBERNAHME_GRENZE.eintraege) return null;
  const schl = new Set();
  for (const e of r.eintraege) {
    if (!istObjekt(e) || !schluesselOk(e.schluessel, ym) || schl.has(e.schluessel)) return null;
    if (!(e.vorher === null || e.vorher === "-")) return null;
    if (!kennungOk(e.nachher) || e.nachher === "-") return null;
    if (hat(e, "einheit") && !einheitKennungOk(e.einheit)) return null;
    schl.add(e.schluessel);
  }
  return r.eintraege;
}

/**
 * Prüft das Rückgängigmachen einer Übernahme: gleiche Rechteprüfung; nur, wenn jeder Schlüssel seitdem unverändert ist (sonst
 * `seit-uebernahme-geaendert`) und keiner inzwischen angeheftet wurde (Anheftungen werden nie still gelöst). Atomar.
 * @param {any} m @param {string} ym @param {any} rueckgaengig aus uebernahmeAnwenden @param {any} kontext
 */
export function rueckgaengigPruefen(m, ym, rueckgaengig, kontext) {
  try {
    const v = vorpruefung(m, ym, kontext);
    if (v) return nein(v);
    const eintraege = rueckLesen(ym, rueckgaengig);
    if (!eintraege) return nein("rueckgaengig-ungueltig");
    const anh = anheftungenLesen(m);
    if (!anh.ok) return nein("anheftungen-unlesbar");
    const ab = m.abweichungen;
    const jetzt = (k) => (hat(ab, k) ? ab[k] : null);
    if (eintraege.every((e) => jetzt(e.schluessel) === e.vorher)) return nein("bereits-rueckgaengig");
    /* Tageszuordnung der Übernahme (`einheit`): zurückgenommen wird sie nur, solange genau sie noch steht. */
    const zu = istObjekt(m.einsatzbereiche) ? m.einsatzbereiche : {};
    const abgelehnt = [];
    eintraege.forEach((e, index) => {
      if (vergangen(e.schluessel.slice(-10), kontext)) abgelehnt.push({ index, grund: "vergangen" });
      else if (jetzt(e.schluessel) !== e.nachher) abgelehnt.push({ index, grund: "seit-uebernahme-geaendert" });
      else if (hat(e, "einheit") && !(hat(zu, e.schluessel) && zu[e.schluessel] === e.einheit)) abgelehnt.push({ index, grund: "seit-uebernahme-geaendert" });
      else if (anh.aktiv.has(e.schluessel)) abgelehnt.push({ index, grund: "angeheftet" });
    });
    if (abgelehnt.length) return nein("eintrag-abgelehnt", { abgelehnt });
    return { ok: true, eintraege: eintraege.map((e) => ({ schluessel: e.schluessel, vorher: e.vorher, nachher: e.nachher, ...(hat(e, "einheit") ? { einheit: e.einheit } : {}) })) };
  } catch {
    return nein("pruefung-fehlgeschlagen");
  }
}

/**
 * Macht eine Übernahme rückgängig — als Daten (Patch: Vorwert oder null = Schlüssel entfernen). Verlangt die Bestätigung.
 * @returns {{ ok: true, patch: { abweichungen: Record<string, any>, einsatzbereiche?: Record<string, any> }, protokoll: any, aenderungen: any[] } | { ok: false, grund: string, abgelehnt?: any[] }}
 */
export function rueckgaengigAnwenden(m, ym, rueckgaengig, kontext) {
  try {
    if (!darfUebernehmen(kontext)) return nein("keine-berechtigung");
    if (kontext.bestaetigt !== true) return nein("bestaetigung-fehlt");
    const p = rueckgaengigPruefen(m, ym, rueckgaengig, kontext);
    if (!p.ok) return p;
    const t = zeitAus(kontext);
    const heute = betriebstag(t);
    const zeit = zeitText(t);
    const personIdMap = new Map();
    for (const x of m.personen) if (x && x.id !== undefined && x.id !== null) { const s = String(x.id); if (!personIdMap.has(s)) personIdMap.set(s, x.id); }
    /** @type {{ abweichungen: Record<string, any>, einsatzbereiche?: Record<string, any> }} */
    const patch = { abweichungen: {} };
    const aenderungen = [];
    /** @type {Record<string, any>} */
    const zuordnung = {};
    for (const e of p.eintraege) {
      patch.abweichungen[e.schluessel] = e.vorher;
      if (hat(e, "einheit")) zuordnung[e.schluessel] = null;
      const i = e.schluessel.lastIndexOf("|");
      const datum = e.schluessel.slice(i + 1);
      const roh = e.schluessel.slice(0, i);
      const person = personIdMap.has(roh) ? personIdMap.get(roh) : roh;
      aenderungen.push({ id: kennung("c-pr-", rueckgaengig.basis || "", kontext.jetzt, e.schluessel), personId: person, datum, von: e.nachher, nach: e.vorher === null ? "-" : e.vorher,
        zeit, vorlauf: between(heute, datum), quelle: "planer-rueckgaengig" });
    }
    const zuordnungen = Object.keys(zuordnung).length;
    if (zuordnungen) patch.einsatzbereiche = zuordnung;
    const tage = p.eintraege.map((e) => e.schluessel.slice(-10)).sort();
    return { ok: true, patch,
      protokoll: { modul: "planer", art: UEBERNAHME_PROTOKOLL.rueckgaengig, am: kontext.jetzt, von: kontext.rolle, anzahl: p.eintraege.length, zeitraum: { von: tage[0], bis: tage[tage.length - 1] },
        ...(zuordnungen ? { tageszuordnungen: zuordnungen } : {}) },
      aenderungen };
  } catch {
    return nein("anwendung-fehlgeschlagen");
  }
}

/* ==========================================================================
   VERALLGEMEINERT: ERSETZEN MIT EXAKTEN VORWERTEN (WP-I9 PR-B, Verbessern)

   Eine Ersetzung ist ein Schlüsselpaar am selben Tag: `von|Tag` (Dienst D → „-“) und `nach|Tag` (fehlt oder „-“ → D). Beide gehen
   in EINEN Patch (nur diese Schlüssel). Die Vorwerte werden exakt gespeichert: `null` heißt „Schlüssel fehlte“ (Rücknahme entfernt ihn
   wieder, die Schichtfolge greift dann wie vorher), „-“ heißt „ausdrücklich frei“ — beides ist nicht dasselbe. Rücknahme nur, wenn
   JEDER Schlüssel des Datensatzes jetzt genau seinen Nachher-Wert hat (sonst wird nichts zurückgenommen: eine spätere unabhängige
   Änderung wird nie überschrieben), nicht angeheftet, nicht vergangen, Monat nicht abgeschlossen. Der Datensatz trägt einen
   Zustandsnachweis (`zustand`: Hash über Monat, Schlüssel, Vor- und Nachwerte); passt er nicht, ist er unbrauchbar.
   Rein; wirft nie; die Eingaben bleiben unverändert. Der Verbessern-Weg (server/lib/planer-verbessern-aktion.mjs) schreibt.
   ========================================================================== */
/** Art des Rückgängig-Datensatzes und des Protokolls (Modul „planer“). */
export const ERSETZEN_ART = "verbessern-uebernahme";
export const ERSETZEN_PROTOKOLL = Object.freeze({ uebernommen: "verbessern-uebernommen", rueckgaengig: "verbessern-rueckgaengig", abgelehnt: "verbessern-abgelehnt" });
/** Herkunft der Änderungseinträge (Provenienz): vorgeschlagen von CENTRIC (Verbessern). */
export const ERSETZEN_HERKUNFT = "centric-verbessern";
/** Höchstzahl Ersetzungen je Übernahme (= Obergrenze der Änderungsliste, planer-verbessern.mjs). */
export const ERSETZEN_GRENZE = Object.freeze({ aenderungen: 500 });
/** Stabile Benutzerkennung (Personenkennung der Sitzung, nie ein Name): Muster wie die Kennungen der Änderungsliste. */
const BENUTZER = /^[A-Za-z0-9_.-]{1,64}$/;
/** Ist `x` eine stabile Benutzerkennung? (Kennung der bestätigenden Person, kein Klarname.) */
export const benutzerkennungOk = (x) => typeof x === "string" && BENUTZER.test(x);

/** Zustandsnachweis eines Ersetzen-Datensatzes (Monat, Schlüssel, Vor- und Nachwerte in fester Reihenfolge; `einsatz` nur wenn vorhanden, rückwärtskompatibel). */
export function ersetzenZustand(ym, eintraege) {
  const mitEinsatz = eintraege.some((e) => hat(e, "einsatz"));
  return `sha256:${sha256Hex(stabil({ v: 1, art: ERSETZEN_ART, ym,
    eintraege: eintraege.map((e) => (mitEinsatz ? [e.schluessel, e.vorher, e.nachher, hat(e, "einsatz") ? e.einsatz : null] : [e.schluessel, e.vorher, e.nachher])) }))}`;
}

/** Vorwert eines Ersetzen-Eintrags: null (fehlte), „-“ (frei) oder eine Dienstkennung. */
const vorwertOk = (w) => w === null || w === "-" || kennungOk(w);

/**
 * Die Übernahme einer (vorher geprüften) Ersetzen-Liste als Daten: Patch genau der Schlüsselpaare, exakte Vorwerte, Rückgängig-Datensatz,
 * Änderungseinträge mit Herkunft, Protokoll. Verlangt die Bestätigung und eine stabile Benutzerkennung. Der Bestand muss die Liste noch
 * tragen (`von|Tag` = Dienst, `nach|Tag` fehlt oder „-“), sonst `seit-vorschlag-geaendert` — die fachliche Prüfung (Regeln, Rang) ist
 * Sache von verbesserungNachrechnen und läuft VOR diesem Schritt auf demselben Stand.
 * @param {any} m @param {string} ym @param {{ datum: string, dienstId: any, vonPersonId: any, nachPersonId: any, typ?: string, gegenDienstId?: any, zielDatum?: string }[]} liste
 * @param {any} kontext @param {{ benutzer: string, basis: string, variante: string }} o
 */
export function ersetzenAnwenden(m, ym, liste, kontext, o) {
  try {
    if (!darfUebernehmen(kontext)) return nein("keine-berechtigung");
    if (kontext.bestaetigt !== true) return nein("bestaetigung-fehlt");
    const v = vorpruefung(m, ym, kontext);
    if (v) return nein(v);
    if (!istObjekt(o) || !benutzerkennungOk(o.benutzer)) return nein("benutzerkennung-fehlt");
    if (typeof o.basis !== "string" || !o.basis.startsWith("sha256:") || typeof o.variante !== "string" || !BENUTZER.test(o.variante)) return nein("vorschlag-ungueltig");
    if (!Array.isArray(liste) || !liste.length || liste.length > ERSETZEN_GRENZE.aenderungen) return nein("auswahl-ungueltig");
    const anh = anheftungenLesen(m);
    if (!anh.ok) return nein("anheftungen-unlesbar");
    const ab = m.abweichungen;
    const t = /** @type {Date} */ (zeitAus(kontext));
    const heute = betriebstag(t);
    const zeit = zeitText(t);
    const patch = { abweichungen: {} };
    const eintraege = [];
    const aenderungen = [];
    const gesehen = new Set();
    for (const x of liste) {
      if (!istObjekt(x) || !kennungOk(x.dienstId) || x.dienstId === "-" || !kennungOk(x.vonPersonId) || !kennungOk(x.nachPersonId)) return nein("auswahl-ungueltig");
      /* Ohne Typ: Ersetzen. Tausch: beide Dienste wechseln; Verschieben: dieselbe Person, anderer Tag (`zielDatum`). */
      const tausch = x.typ === "tauschen", schiebt = x.typ === "verschieben";
      if (x.typ !== undefined && x.typ !== "ersetzen" && !tausch && !schiebt) return nein("auswahl-ungueltig");
      if (tausch && (!kennungOk(x.gegenDienstId) || x.gegenDienstId === "-" || x.gegenDienstId === x.dienstId)) return nein("auswahl-ungueltig");
      if (schiebt !== (x.vonPersonId === x.nachPersonId)) return nein("auswahl-ungueltig");
      const zielTag = schiebt ? x.zielDatum : x.datum;
      const kv = `${x.vonPersonId}|${x.datum}`, kn = `${x.nachPersonId}|${zielTag}`;
      if (!schluesselOk(kv, ym) || !schluesselOk(kn, ym) || kv === kn || gesehen.has(kv) || gesehen.has(kn)) return nein("auswahl-ungueltig");
      gesehen.add(kv); gesehen.add(kn);
      if ([x.datum, zielTag].some((d) => vergangen(d, kontext) || d <= heute)) return nein("vergangen");
      if (anh.aktiv.has(kv) || anh.aktiv.has(kn)) return nein("angeheftet");
      if (!hat(ab, kv) || ab[kv] !== x.dienstId) return nein("seit-vorschlag-geaendert");
      if (tausch ? !hat(ab, kn) || ab[kn] !== x.gegenDienstId : hat(ab, kn) && ab[kn] !== "-") return nein("seit-vorschlag-geaendert");
      const vorN = hat(ab, kn) ? ab[kn] : null;
      const nachV = tausch ? x.gegenDienstId : "-";
      const einsatzVorher = !tausch && istObjekt(m.einsatzbereiche) && hat(m.einsatzbereiche, kv) && einheitKennungOk(m.einsatzbereiche[kv])
        ? m.einsatzbereiche[kv]
        : null;
      patch.abweichungen[kv] = nachV;
      patch.abweichungen[kn] = x.dienstId;
      eintraege.push(
        { schluessel: kv, vorher: x.dienstId, nachher: nachV, ...(einsatzVorher !== null ? { einsatz: einsatzVorher } : {}) },
        { schluessel: kn, vorher: vorN, nachher: x.dienstId });
      const prov = { quelle: "planer-verbessern", herkunft: ERSETZEN_HERKUNFT, variante: o.variante, uebernommenVon: o.benutzer };
      aenderungen.push(
        { id: kennung("c-vu-", o.basis, kontext.jetzt, kv), personId: x.vonPersonId, datum: x.datum, von: x.dienstId, nach: nachV, zeit, vorlauf: between(heute, x.datum), ...prov },
        { id: kennung("c-vu-", o.basis, kontext.jetzt, kn), personId: x.nachPersonId, datum: zielTag, von: vorN === null ? "-" : vorN, nach: x.dienstId, zeit, vorlauf: between(heute, zielTag), ...prov });
    }
    const tage = liste.flatMap((x) => (x.typ === "verschieben" ? [x.datum, x.zielDatum] : [x.datum])).sort();
    const personen = new Set(liste.flatMap((x) => [String(x.vonPersonId), String(x.nachPersonId)]));
    return {
      ok: true,
      patch,
      rueckgaengig: { art: ERSETZEN_ART, ym, basis: o.basis, am: kontext.jetzt, eintraege, zustand: ersetzenZustand(ym, eintraege) },
      protokoll: { modul: "planer", art: ERSETZEN_PROTOKOLL.uebernommen, am: kontext.jetzt, von: o.benutzer, rolle: kontext.rolle, variante: o.variante,
        anzahl: liste.length, zeitraum: { von: tage[0], bis: tage[tage.length - 1] } },
      aenderungen,
      /* Nur ein Hinweis als Daten: hier wird nichts verschickt (Entwurfsänderung, Betreiberentscheidung 2026-11-28 b). */
      mitteilungen: { versandt: false, planFreigegeben: freigegebeneMonate(m).has(ym), betroffenePersonen: personen.size },
    };
  } catch {
    return nein("anwendung-fehlgeschlagen");
  }
}

/** Ersetzen-Datensatz lesen (streng): Paare am selben Tag, Vorwerte exakt (null | „-“ | Dienst), Zustandsnachweis passend; sonst null. */
function ersetzenRueckLesen(ym, r) {
  if (!istObjekt(r) || r.art !== ERSETZEN_ART || r.ym !== ym || !Array.isArray(r.eintraege) || !r.eintraege.length || r.eintraege.length % 2 !== 0
    || r.eintraege.length > 2 * ERSETZEN_GRENZE.aenderungen) return null;
  const schl = new Set();
  for (let i = 0; i < r.eintraege.length; i += 2) {
    const v = r.eintraege[i], n = r.eintraege[i + 1];
    for (const e of [v, n]) {
      if (!istObjekt(e) || !schluesselOk(e.schluessel, ym) || schl.has(e.schluessel) || !vorwertOk(e.vorher) || !(e.nachher === "-" || kennungOk(e.nachher))) return null;
      if (hat(e, "einsatz") && (!einheitKennungOk(e.einsatz) || e.nachher !== "-")) return null;
      schl.add(e.schluessel);
    }
    /* Drei Formen, je mit n: → Dienst des von-Schlüssels. Ersetzen (derselbe Tag): von Dienst → „-“, n fehlt/„-“. Verschieben (dieselbe
       Person, anderer Tag): ebenso. Tausch (derselbe Tag): die zwei verschiedenen Dienste wechseln. */
    if (v.vorher === null || v.vorher === "-" || n.nachher !== v.vorher) return null;
    const gleicherTag = v.schluessel.slice(-10) === n.schluessel.slice(-10);
    const gleichePerson = v.schluessel.slice(0, -10) === n.schluessel.slice(0, -10);
    const frei = v.nachher === "-" && (n.vorher === null || n.vorher === "-") && gleicherTag !== gleichePerson;
    const tausch = v.nachher !== "-" && v.nachher !== v.vorher && n.vorher === v.nachher && gleicherTag && !gleichePerson;
    if (!frei && !tausch) return null;
  }
  if (typeof r.zustand !== "string" || r.zustand !== ersetzenZustand(ym, r.eintraege)) return null;
  return r.eintraege;
}

/**
 * Prüft die Rücknahme einer Ersetzen-Übernahme auf dem AKTUELLEN Bestand: jeder Schlüssel genau auf seinem Nachher-Wert („fehlt“ ≠ „-“),
 * keiner angeheftet, kein Tag vergangen, Monat nicht abgeschlossen; Datensatz mit passendem Zustandsnachweis. Atomar: ein abgelehnter
 * Schlüssel lehnt alles ab (Index und Kennung, nie Person|Tag).
 * @param {any} m @param {string} ym @param {any} satz @param {any} kontext
 */
export function ersetzenRueckgaengigPruefen(m, ym, satz, kontext) {
  try {
    const v = vorpruefung(m, ym, kontext);
    if (v) return nein(v);
    const eintraege = ersetzenRueckLesen(ym, satz);
    if (!eintraege) return nein("rueckgaengig-ungueltig");
    const anh = anheftungenLesen(m);
    if (!anh.ok) return nein("anheftungen-unlesbar");
    const ab = m.abweichungen;
    const jetzt = (k) => (hat(ab, k) ? ab[k] : null);
    if (eintraege.every((e) => jetzt(e.schluessel) === e.vorher)) return nein("bereits-rueckgaengig");
    const zu = istObjekt(m.einsatzbereiche) ? m.einsatzbereiche : {};
    const gueltigeEinheiten = new Set((Array.isArray(m.einheiten) ? m.einheiten : []).filter((x) => istObjekt(x) && x.pool !== true).map((x) => x.id));
    const abgelehnt = [];
    eintraege.forEach((e, index) => {
      if (vergangen(e.schluessel.slice(-10), kontext) || e.schluessel.slice(-10) <= betriebstag(/** @type {Date} */ (zeitAus(kontext)))) abgelehnt.push({ index, grund: "vergangen" });
      else if (!hat(ab, e.schluessel) || ab[e.schluessel] !== e.nachher) abgelehnt.push({ index, grund: "seit-uebernahme-geaendert" });
      else if (hat(e, "einsatz") && ((hat(zu, e.schluessel) && zu[e.schluessel] !== e.einsatz) || !gueltigeEinheiten.has(e.einsatz))) abgelehnt.push({ index, grund: "seit-uebernahme-geaendert" });
      else if (anh.aktiv.has(e.schluessel)) abgelehnt.push({ index, grund: "angeheftet" });
    });
    if (abgelehnt.length) return nein("eintrag-abgelehnt", { abgelehnt });
    return { ok: true, eintraege: eintraege.map((e) => ({ schluessel: e.schluessel, vorher: e.vorher, nachher: e.nachher, ...(hat(e, "einsatz") ? { einsatz: e.einsatz } : {}) })) };
  } catch {
    return nein("pruefung-fehlgeschlagen");
  }
}

/**
 * Nimmt eine Ersetzen-Übernahme zurück — als Daten (Patch: exakter Vorwert, null = Schlüssel entfernen). Verlangt Bestätigung und eine
 * stabile Benutzerkennung.
 * @param {any} m @param {string} ym @param {any} satz @param {any} kontext @param {{ benutzer: string, variante: string }} o
 */
export function ersetzenRueckgaengigAnwenden(m, ym, satz, kontext, o) {
  try {
    if (!darfUebernehmen(kontext)) return nein("keine-berechtigung");
    if (kontext.bestaetigt !== true) return nein("bestaetigung-fehlt");
    if (!istObjekt(o) || !benutzerkennungOk(o.benutzer)) return nein("benutzerkennung-fehlt");
    /** @type {any} */
    const p = ersetzenRueckgaengigPruefen(m, ym, satz, kontext);
    if (!p.ok) return p;
    const t = /** @type {Date} */ (zeitAus(kontext));
    const heute = betriebstag(t);
    const zeit = zeitText(t);
    const personIdMap = new Map();
    for (const x of m.personen) if (x && x.id !== undefined && x.id !== null) { const s = String(x.id); if (!personIdMap.has(s)) personIdMap.set(s, x.id); }
    /** @type {{ abweichungen: Record<string, any>, einsatzbereiche?: Record<string, any> }} */
    const patch = { abweichungen: {} };
    /** @type {Record<string, any>} */
    const zuordnung = {};
    const aenderungen = [];
    for (const e of p.eintraege) {
      patch.abweichungen[e.schluessel] = e.vorher;
      if (hat(e, "einsatz")) zuordnung[e.schluessel] = e.einsatz;
      const i = e.schluessel.lastIndexOf("|");
      const datum = e.schluessel.slice(i + 1);
      const roh = e.schluessel.slice(0, i);
      const person = personIdMap.has(roh) ? personIdMap.get(roh) : roh;
      aenderungen.push({ id: kennung("c-vr-", satz.zustand, kontext.jetzt, e.schluessel), personId: person, datum, von: e.nachher, nach: e.vorher === null ? "-" : e.vorher,
        zeit, vorlauf: between(heute, datum), quelle: "planer-verbessern-rueckgaengig", herkunft: ERSETZEN_HERKUNFT, variante: o.variante, uebernommenVon: o.benutzer });
    }
    if (Object.keys(zuordnung).length) patch.einsatzbereiche = zuordnung;
    const tage = p.eintraege.map((e) => e.schluessel.slice(-10)).sort();
    return { ok: true, patch,
      protokoll: { modul: "planer", art: ERSETZEN_PROTOKOLL.rueckgaengig, am: kontext.jetzt, von: o.benutzer, rolle: kontext.rolle, variante: o.variante,
        anzahl: p.eintraege.length / 2, zeitraum: { von: tage[0], bis: tage[tage.length - 1] } },
      aenderungen };
  } catch {
    return nein("anwendung-fehlgeschlagen");
  }
}

/**
 * Wendet einen Patch auf eine KOPIE an: nur die genannten Schlüssel von `abweichungen` (null = entfernen), alles andere unverändert
 * (nie Komplettüberschreiben). Für Prüfungen und den späteren Schreibweg (eigene Server-Aktion). Rein; wirft nie. Schlüssel nur in der
 * Form „Person|JJJJ-MM-TT“ (keine Prototyp-Namen), Werte nur Kennung, „-“ oder null; sonst wird nichts angewendet.
 * Wahlweise `einsatzbereiche` (Tageszuordnung der Springerdienste, Kopf): nur zu Schlüsseln, die derselbe Patch in `abweichungen` nennt;
 * Wert null (entfernen) oder die Kennung einer Einheit des Betriebs, die nicht der Springerpool ist. Kein weiteres Feld.
 * @param {any} m @param {{ abweichungen: Record<string, any>, einsatzbereiche?: Record<string, any> }} patch
 * @returns {{ ok: true, mandant: any } | { ok: false, grund: string }}
 */
export function patchAnwenden(m, patch) {
  try {
    if (!istObjekt(m) || !istObjekt(m.abweichungen)) return nein("betrieb-ungueltig");
    if (!istObjekt(patch) || !istObjekt(patch.abweichungen) || Object.keys(patch).some((k) => k !== "abweichungen" && k !== "einsatzbereiche")) return nein("patch-ungueltig");
    const e = Object.entries(patch.abweichungen);
    if (!e.length || e.length > UEBERNAHME_GRENZE.eintraege) return nein("patch-ungueltig");
    for (const [k, w] of e) if (!schluesselOk(k) || !(w === null || kennungOk(w))) return nein("patch-ungueltig");
    /** @type {[string, any][]} */
    let z = [];
    if (hat(patch, "einsatzbereiche")) {
      if (!istObjekt(patch.einsatzbereiche) || (hat(m, "einsatzbereiche") && !istObjekt(m.einsatzbereiche))) return nein("patch-ungueltig");
      z = Object.entries(patch.einsatzbereiche);
      const einheiten = new Set((Array.isArray(m.einheiten) ? m.einheiten : []).filter((x) => istObjekt(x) && x.pool !== true).map((x) => x.id));
      for (const [k, w] of z) if (!schluesselOk(k) || !hat(patch.abweichungen, k) || !(w === null || (einheitKennungOk(w) && einheiten.has(w)))) return nein("patch-ungueltig");
    }
    const ab = { ...m.abweichungen };
    for (const [k, w] of e) {
      if (w === null) delete ab[k];
      else Object.defineProperty(ab, k, { value: w, enumerable: true, writable: true, configurable: true });
    }
    if (!z.length) return { ok: true, mandant: { ...m, abweichungen: ab } };
    const zu = { ...(istObjekt(m.einsatzbereiche) ? m.einsatzbereiche : {}) };
    for (const [k, w] of z) {
      if (w === null) delete zu[k];
      else Object.defineProperty(zu, k, { value: w, enumerable: true, writable: true, configurable: true });
    }
    return { ok: true, mandant: { ...m, abweichungen: ab, einsatzbereiche: zu } };
  } catch {
    return nein("patch-ungueltig");
  }
}
