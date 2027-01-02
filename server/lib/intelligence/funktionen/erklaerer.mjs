/* ==========================================================================
   INTELLIGENCE — F1 PLAN-ERKLÄRER UND F2 REGEL-ERKLÄRER, SERVERSEITIGER KERN (WP-I22)

   F1 „Warum steht an diesem Tag dieser Dienst (oder keiner)?“ für eine ausdrücklich genannte Person.
   F2 „Was bedeutet dieser Befund?“ für einen Befund der Planprüfung (Kennung wie in der Prüfansicht).

   Deterministisch aus Satzbausteinen und den Zahlen der Engine. Kein Modell, kein Gateway, kein Anbieter; nichts wird
   geschrieben, eingeteilt oder versendet. Die Fundstelle (Rechtsgrundlage) zeigt die Prüfansicht selbst; der übernommene Befundwortlaut nennt teils Vorschriften, deshalb
   trägt jede Antwort den Hinweis „rechtlich nicht geprüft“ (ERKLAERER_TEXT).

   Reihenfolge (jede Stufe verweigert im Zweifel):
   1  Schalter (zwei Ebenen, Vorgabe aus) — vor allem anderen.
   2  Sitzung: Rolle, Person, Raum, Betrieb nur aus der Sitzung.
   3  Funktion (F1/F2) und Rolle gegen die Positivliste (leitung, planer), dann Freigabe der Funktion.
   4  Anfrage: genau { art: "zelle", personId, datum } oder { art: "befund", befundId, datum, einheit? }.
   5  Bestand nur über bestandFuerRolle (Rollensicht). Höchstens 3000 Personen.
   6  Ausgabe: feste Sätze. Aus Befunden wird der Wortlaut nur für die Arten in MIT_WORTLAUT übernommen; Schutz-,
      Einschränkungs-, Vorsorge- und Abwesenheitsbefunde nennen nie Art oder Grund.
   ========================================================================== */
import { bestandFuerRolle } from "../../rechte.mjs";
import { ruhezeitLage, JUGEND_FREIZEIT_STUNDEN } from "../../regelwerk.mjs";
import { personTag } from "../../engine/plan.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { pruefen, mitMerkmalen } from "../../engine/befunde.mjs";
import { pruefenEinheit } from "../../engine/bereich.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { sperrlisteBilden, leckPruefen, bekannteAliasPlatzhalterEntfernen } from "../leckpruefung.mjs";
import { KiFehler } from "../fehler.mjs";

/* Kein Import aus gateway/* (Server-Graph, abnahme-c-schalter D); dieselbe Zwei-Ebenen-Regel wie F3. */
const ebeneAn = (lies) => { try { return typeof lies === "function" && lies() === "an"; } catch { return false; } };
const zweiEbenenAn = (sch) => !!sch && ebeneAn(sch.prozess) && ebeneAn(sch.laufzeit);
class AusFehler extends KiFehler {
  constructor() { super("KI_INTERN", "Intelligence ist ausgeschaltet."); this.name = "GatewayFehler"; this.code = "KI_AUS"; }
}

export const ERKLAERER_PERSONEN = 3000;
export const ERKLAERER_HINWEIS = "Diese Erklärung ist aus den hinterlegten Planregeln berechnet und rechtlich nicht geprüft.";
export const ERKLAERER_TEXT = `${ERKLAERER_HINWEIS} Eine ausformulierte Fassung ist derzeit nicht verfügbar.`;

const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const ROH_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const TEXT_MAX = 4000;

function ausgabeLeckfrei(text, sperrliste, sicht) {
  if (!sperrliste) return false;
  const ohnePlatzhalter = sicht ? bekannteAliasPlatzhalterEntfernen(text, sicht) : text;
  return leckPruefen({ text: ohnePlatzhalter }, sperrliste).ok === true;
}

function dispatcherBereit(d) {
  if (!d || typeof d.ausfuehren !== "function" || typeof d.status !== "function") return false;
  try { return d.status()?.bereit === true; } catch { return false; }
}

async function geminiZusammenfassung(dispatcher, funktion, sitzung, anfrage, sperrliste, sicht) {
  if (!dispatcherBereit(dispatcher)) return null;
  try {
    const erg = await dispatcher.ausfuehren({ funktion, sitzung, anfrage, deterministischerRueckfall: () => null });
    if (!erg || erg.ok !== true || erg.modus !== "gemini_gateway" || !erg.ergebnis) return null;
    const g = erg.ergebnis;
    const t = g.status === "fertig" && g.ergebnis && typeof g.ergebnis.text === "string" ? g.ergebnis.text.trim() : "";
    const k = g.kennzeichnung;
    if (!t || [...t].length > TEXT_MAX || !k || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) return null;
    if (!ausgabeLeckfrei(t, sperrliste, sicht)) return null;
    return {
      verfuegbar: true,
      text: t,
      hinweis: ERKLAERER_HINWEIS,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
    };
  } catch {
    /* Fehlertexte verlassen das Modul nie (könnten Daten nennen). */
    return null;
  }
}

/** Befundarten, deren Wortlaut (Zahlen, Dienste) übernommen wird. Alles andere: nur der feste Satz. */
export const MIT_WORTLAUT = Object.freeze(["fachkraft", "besetzung", "qualifikation", "aufgabe", "ruhezeit", "folge", "nachtfolge",
  "pause", "tagesgrenze", "urlaub", "sonntagsfrei", "ersatzruhe", "geteilt"]);

const STUFEN = Object.freeze({ danger: "kritisch", warn: "Warnung", info: "Hinweis" });

/* Je Befundart: was geprüft wird und was die Planung tun kann. */
const BAUSTEINE = Object.freeze({
  fachkraft: ["Geprüft wird der Anteil der Fachkräfte unter den Eingeteilten eines Dienstes.", "Eine Fachkraft zusätzlich oder anstelle einer anderen Person einteilen."],
  besetzung: ["Geprüft wird, ob ein Dienst an diesem Tag so viele Personen hat wie festgelegt.", "Weitere Personen einteilen oder die Unterschreitung mit Begründung festhalten."],
  qualifikation: ["Geprüft wird, ob im Dienst die verlangte Zahl an Personen mit gültiger Qualifikation eingeteilt ist.", "Eine Person mit gültiger Qualifikation einteilen."],
  aufgabe: ["Geprüft wird, ob für eine vorbehaltene Aufgabe eine dafür befugte Person im Dienst ist.", "Eine befugte Person in diesen Dienst einteilen."],
  ruhezeit: ["Geprüft wird die Zeit zwischen dem Ende eines Dienstes und dem Beginn des nächsten.", "Einen der beiden Dienste tauschen, verschieben oder freigeben."],
  folge: ["Geprüft wird die Zahl der Dienste an aufeinanderfolgenden Tagen.", "Innerhalb der Reihe einen freien Tag einplanen."],
  nachtfolge: ["Geprüft wird die Zahl der Nachtdienste in Folge.", "Einen Nachtdienst der Reihe anders besetzen."],
  pause: ["Geprüft wird, ob die hinterlegte Pause zur Länge des Dienstes passt.", "Die Pause beim Dienst oder in der Ist-Zeit berichtigen."],
  tagesgrenze: ["Geprüft wird die Arbeitszeit eines Tages.", "Den Dienst kürzen oder anders verteilen."],
  urlaub: ["Geprüft wird, wie viele Personen eines Bereichs gleichzeitig Urlaub haben.", "Die Urlaube abstimmen oder die Vertretung klären."],
  sonntagsfrei: ["Geprüft wird die Zahl der freien Sonntage im Jahr.", "An einem der kommenden Sonntage frei einplanen."],
  ersatzruhe: ["Geprüft wird, ob nach Sonntags- oder Feiertagsarbeit ein Ersatzruhetag möglich ist.", "Im Ausgleichszeitraum einen freien Werktag einplanen."],
  geteilt: ["Geprüft werden geteilte Dienste und ihre Spanne über den Tag.", "Die Abschnitte prüfen und bei Bedarf anders verteilen."],
  abwesend: ["An diesem Tag ist ein Dienst eingetragen, obwohl eine Abwesenheit hinterlegt ist.", "Den Dienst freigeben oder die Abwesenheit prüfen."],
  ueberlappung: ["Zwei Abwesenheiten derselben Person überschneiden sich.", "Die Einträge in der Personalakte prüfen und berichtigen."],
  schutz: ["Für diese Person greift eine Schutzvorschrift oder Einsatzregel. Den Grund nennt die Erklärung nicht.", "Die Einteilung prüfen und eine andere Person oder einen anderen Dienst wählen."],
  einschraenkung: ["Für diese Person ist eine Einsatzeinschränkung oder Regel hinterlegt. Den Grund nennt die Erklärung nicht.", "Die Einteilung prüfen und eine andere Person oder einen anderen Dienst wählen."],
  vorsorge: ["Für diese Person ist eine Frist zur Prüfung offen. Den Anlass nennt die Erklärung nicht.", "Den Nachweis in der Personalakte prüfen."],
  nachweis: ["Geprüft wird, ob verlangte Nachweise am Einsatztag gültig sind.", "Den Nachweis erneuern oder eine andere Person einteilen."],
  sperre: ["Geprüft wird, ob eine hinterlegte Voraussetzung den Einsatz sperrt.", "Die Voraussetzung in der Personalakte prüfen oder eine andere Person einteilen."],
  entgelt: ["Für Abwesenheitstage ist der Entgeltstatus nicht geklärt.", "Den Status mit der Lohnbuchhaltung klären."],
  istdaten: ["Geprüft werden die erfassten Ist-Zeiten.", "Die Ist-Zeiten prüfen und bestätigen oder berichtigen."],
  regelsatz: ["Geprüft wird nicht der Plan, sondern eine hinterlegte Regel selbst.", "Die Regel in den Einstellungen vervollständigen."],
});
const ALLGEMEIN = Object.freeze(["Die Planprüfung hat an diesem Tag etwas festgestellt.", "Den Befund in der Prüfansicht öffnen und den Tag prüfen."]);

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const liste = (w) => (Array.isArray(w) ? w.filter(istObj) : []);
const gleich = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
const tagGueltig = (s) => {
  if (typeof s !== "string" || !TAG.test(s)) return false;
  const ts = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(ts) && new Date(ts).toISOString().slice(0, 10) === s;
};
const kennung = (s, max) => typeof s === "string" && s.length > 0 && s.length <= max;
const EINGABE = () => new KiFehler("KI_EINGABE", "Anfrage ungültig.");
const NICHT_DA = () => new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");

const SCHLUESSEL = Object.freeze({ zelle: ["art", "personId", "datum"], befund: ["art", "befundId", "datum", "einheit"] });

function anfrageLesen(a) {
  if (!istObj(a) || (a.art !== "zelle" && a.art !== "befund") || Object.keys(a).some((k) => !SCHLUESSEL[a.art].includes(k)) || !tagGueltig(a.datum)) throw EINGABE();
  if (a.art === "zelle" ? !kennung(a.personId, 64) : !kennung(a.befundId, 256)) throw EINGABE();
  if (a.einheit !== undefined && !kennung(a.einheit, 64)) throw EINGABE();
  return a;
}

/** Ein Befund als Erklärung; `soll` nur, wo der Betrieb die Grenze als Zahl führt. */
export function befundErklaeren(m, b) {
  const [was, schritt] = BAUSTEINE[b.art] || ALLGEMEIN;
  const e = istObj(m.einstellungen) ? m.einstellungen : {};
  const soll = b.art === "ruhezeit"
    ? (String(b.ref || "").includes("jarbschg13") || String(b.titel || "").includes("§ 13 JArbSchG")
      ? `Verlangt sind mindestens ${Math.max(ruhezeitLage(e.ruhezeit).stunden, JUGEND_FREIZEIT_STUNDEN)} Stunden (§ 13 JArbSchG).`
      : `Verlangt sind mindestens ${ruhezeitLage(e.ruhezeit).stunden} Stunden.`)
    : b.art === "folge" && Number.isFinite(e.maxFolge) ? `Vorgesehen sind höchstens ${e.maxFolge} Dienste in Folge.`
    : b.art === "urlaub" && Number.isFinite(e.maxUrlaubJeEinheit) ? `Vorgesehen sind höchstens ${e.maxUrlaubJeEinheit} Personen gleichzeitig.`
    : null;
  return { art: String(b.art), stufe: STUFEN[b.schwere] || STUFEN.info, datum: b.datum, was,
    /* Die frei eingegebene Begründung einer Unterschreitung bleibt draußen (kann Namen oder Abwesenheitsgründe tragen). */
    ist: MIT_WORTLAUT.includes(b.art) && typeof b.text === "string" ? b.text.replace(/ — begründet: [\s\S]*$/, " — Unterschreitung begründet (Wortlaut in der Prüfung)") : null, soll, naechsterSchritt: schritt };
}

const monat = (datum) => {
  const [j, mo] = datum.split("-").map(Number);
  return [`${datum.slice(0, 7)}-01`, new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10)];
};

const dienstText = (da) => {
  const paar = (z) => (z && z.start && z.ende ? `${z.start}–${z.ende}` : "");
  const zeiten = [paar(da), paar(da.zweiterAbschnitt)].filter(Boolean).join(" und ");
  return `${da.name || da.kurz || da.id}${zeiten ? ` (${zeiten})` : ""}`;
};

/** F1: woher die Planzelle kommt. */
function zelleErklaeren(m, p, datum) {
  const t = personTag(m, p, datum);
  const da = (id) => liste(m.dienstarten).find((x) => gleich(x.id, id));
  if (t.quelle === "extern") return ["An diesem Tag besteht kein Beschäftigungsverhältnis. Deshalb steht kein Dienst im Plan."];
  if (t.abwesenheit) return ["Für diesen Tag ist eine Abwesenheit eingetragen. Deshalb ist kein Dienst geplant. Die Art der Abwesenheit nennt die Erklärung nicht."];
  const ist = t.dienstId ? da(t.dienstId) : null, folge = t.plan ? da(t.plan) : null;
  if (t.quelle === "abweichung") {
    const statt = folge ? ` Nach der Schichtfolge stünde dort ${dienstText(folge)}.` : " Nach der Schichtfolge wäre der Tag frei.";
    if (!ist) return [`Der Tag wurde im Plan ausdrücklich auf frei gesetzt.${folge ? statt : ""}`];
    return [`Der Dienst ${dienstText(ist)} wurde im Plan ausdrücklich eingetragen.${folge && gleich(folge.id, ist.id) ? " Er entspricht der Schichtfolge." : statt}`];
  }
  if (!ist) return ["Nach der Schichtfolge ist der Tag frei, und es wurde nichts anderes eingetragen."];
  if (folge && !gleich(folge.id, ist.id)) return [`Der Dienst ${dienstText(ist)} ergibt sich aus der Besetzung eines Postens, den die Schichtfolge vorsieht.`];
  return [`Der Dienst ${dienstText(ist)} ergibt sich aus der Schichtfolge. Es wurde nichts anderes eingetragen.`];
}

/**
 * @param {{ sitzung: { rolle: string, person: string, bestand: string, betrieb?: number|string }, anfrage: any, heute: string,
 *   ladeBestand: (raum: string) => any|Promise<any>, schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   funktionenFreigegeben?: Iterable<string>,
 *   rohMandant?: any,
 *   dispatcher?: { status: () => { bereit: boolean }, ausfuehren: (e: any) => Promise<any> } | null }} o
 */
export async function erklaeren(o) {
  if (!zweiEbenenAn(o && o.schalter)) throw new AusFehler();
  const sitzung = o.sitzung;
  if (!istObj(sitzung) || typeof sitzung.rolle !== "string" || typeof sitzung.person !== "string" || typeof sitzung.bestand !== "string"
    || !sitzung.person || !sitzung.bestand) throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
  if (!rolleDarf(funktionEintrag("F1"), sitzung.rolle) && !rolleDarf(funktionEintrag("F2"), sitzung.rolle))
    throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  const a = anfrageLesen(o.anfrage);
  const funktion = a.art === "zelle" ? "F1" : "F2";
  if (!rolleDarf(funktionEintrag(funktion), sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  if (!new Set(o.funktionenFreigegeben || []).has(funktion)) throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
  if (!tagGueltig(o.heute)) throw EINGABE();

  const bestand = await o.ladeBestand(sitzung.bestand);
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw NICHT_DA();
  const roh = bestand && Array.isArray(bestand.mandanten) && istObj(bestand.mandanten[idx]) ? bestand.mandanten[idx] : null;
  const sb = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const sicht = sb && Array.isArray(sb.mandanten) ? sb.mandanten[0] : null;
  if (!istObj(sicht)) throw NICHT_DA();
  if (liste(sicht.personen).length > ERKLAERER_PERSONEN) throw EINGABE();
  const m = { ...sicht, personen: liste(sicht.personen), dienstarten: liste(sicht.dienstarten), abwesenheiten: liste(sicht.abwesenheiten),
    abweichungen: istObj(sicht.abweichungen) ? sicht.abweichungen : {}, einspruenge: liste(sicht.einspruenge),
    qualifikationen: liste(sicht.qualifikationen), einheiten: liste(sicht.einheiten),
    einstellungen: istObj(sicht.einstellungen) ? sicht.einstellungen : {} };
  const kopf = { funktion, quelle: "berechnet", datum: a.datum, zusammenfassung: { verfuegbar: false, text: ERKLAERER_TEXT } };
  const [von, bis] = monat(a.datum);

  let befundPersonId = null;
  const ergebnis = mitTagesdatum(o.heute, () => mitMerkmalen(() => false, () => {
    if (a.art === "befund") {
      if (a.einheit !== undefined && !m.einheiten.some((x) => gleich(x.id, a.einheit))) throw NICHT_DA();
      const befunde = a.einheit === undefined ? pruefen(m, von, bis) : pruefenEinheit(m, a.einheit, von, bis);
      const b = befunde.find((x) => x.id === a.befundId && x.datum === a.datum);
      if (!b) throw NICHT_DA();
      if (b.personId !== null && b.personId !== undefined && m.personen.some((x) => gleich(x.id, b.personId))) {
        befundPersonId = String(b.personId);
      }
      return { ...kopf, befunde: [befundErklaeren(m, b)] };
    }
    const p = m.personen.find((x) => gleich(x.id, a.personId));
    if (!p) throw NICHT_DA();
    return { ...kopf, saetze: zelleErklaeren(m, p, a.datum),
      befunde: pruefen(m, von, bis).filter((x) => x.datum === a.datum && gleich(x.personId, p.id)).map((x) => befundErklaeren(m, x)) };
  }));

  if (fremdeSitzung(sitzung) || !dispatcherBereit(o.dispatcher)) return ergebnis;
  const bezug = { datum: a.datum };
  if (a.art === "zelle" && ROH_ID.test(a.personId)) bezug.personId = a.personId;
  if (a.art === "befund" && befundPersonId && ROH_ID.test(befundPersonId)) bezug.personId = befundPersonId;
  if (a.art === "befund" && a.einheit && ROH_ID.test(a.einheit)) bezug.einheitId = a.einheit;
  const rohBasis = istObj(o.rohMandant) && ((o.rohMandant.id === undefined && m.id === undefined) || gleich(o.rohMandant.id, m.id))
    ? o.rohMandant
    : (istObj(roh) ? roh : m);
  const sperrliste = sperrlisteBilden(rohBasis, { raum: sitzung.bestand });
  const ki = await geminiZusammenfassung(o.dispatcher, funktion, sitzung, {
    funktion, eingabe: { zeitraum: { von: a.datum, bis: a.datum } }, bezug,
  }, sperrliste, m);
  return ki ? { ...ergebnis, zusammenfassung: ki } : ergebnis;
}
