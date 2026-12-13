/* ==========================================================================
   INTELLIGENCE — F18 PLAN-GUTACHTEN, SERVERSEITIGER KERN (WP-I34)

   Gutachten zum eigenen Plan eines Monats: was gut aufgebaut ist, wo es Konflikte gibt, wo es eng werden kann.
   Deterministisch aus Satzbausteinen und Zählwerten der Planprüfung. Kein Modell, kein Gateway, kein Anbieter; nichts wird
   geschrieben, eingeteilt oder versendet.

   Bewertet wird der Plan, nie eine Person: keine Kennung, kein Name, kein Befundtext (damit auch keine frei eingegebene
   Begründung), keine Werte je Person. Befunde außerhalb von MIT_WORTLAUT (Schutz, Einschränkung, Nachweise, Abwesenheit …)
   werden je Stufe ohne Art zusammengefasst.
   ========================================================================== */
import { bestandFuerRolle } from "../../rechte.mjs";
import { besetzung } from "../../engine/plan.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { pruefen, mitMerkmalen } from "../../engine/befunde.mjs";
import { dim_ } from "../../regelwerk.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { KiFehler } from "../fehler.mjs";
import { befundErklaeren, MIT_WORTLAUT, ERKLAERER_PERSONEN } from "./erklaerer.mjs";

/** Höchstzahl der genannten Tage je Konfliktgruppe; der Rest wird nur gezählt. */
export const GUTACHTEN_TAGE_MAX = 10;
export const GUTACHTEN_HINWEIS = "Gegen die in CENTRIC hinterlegten Regeln geprüft und aus Zählwerten berechnet. Kein Nachweis, dass der Plan allen rechtlichen Anforderungen genügt. Am Plan wurde nichts geändert.";

const STUFEN = ["kritisch", "Warnung", "Hinweis"];
const SONSTIGE = Object.freeze({ art: "weitere", thema: "Weitere Prüfungen zu einzelnen Einträgen. Art und Grund nennt das Gutachten nicht.",
  naechsterSchritt: "Die genannten Tage in der Prüfung öffnen." });
const GUT = Object.freeze([["ruhezeit", "Keine Befunde zu Ruhezeiten."], ["tagesgrenze", "Keine Befunde zur täglichen Arbeitszeit."],
  ["pause", "Keine Befunde zu Pausen."], ["folge", "Keine Befunde zu Diensten in Folge."]]);

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const liste = (w) => (Array.isArray(w) ? w.filter(istObj) : []);
const EINGABE = () => new KiFehler("KI_EINGABE", "Anfrage ungültig.");
const stellenWort = (n) => (n === 1 ? "1 Stelle" : `${n} Stellen`);

/** Zählwerte der Besetzung über die Tage des Monats. */
function besetzungZaehlen(m, tage) {
  const z = { eingeteilt: 0, stellen: 0, offen: 0, ohneReserve: 0, bedarfOffen: 0, qualStellen: 0, qualOffen: 0 };
  for (const d of tage) {
    for (const b of Object.values(besetzung(m, d))) {
      z.eingeteilt += b.anzahl;
      if (b.bedarfOffen || !Number.isFinite(b.soll)) z.bedarfOffen++;
      else if (b.soll > 0) { z.stellen++; if (b.diff < 0) z.offen++; else if (b.diff === 0) z.ohneReserve++; }
      if (b.qual.length) { z.qualStellen++; if (b.qualFehlt) z.qualOffen++; }
    }
  }
  return z;
}

/** Befunde je Stufe und Art: Anzahl und Tage, nie Text oder Person. */
function gruppieren(m, befunde) {
  const gruppen = new Map();
  for (const b of befunde) {
    const e = befundErklaeren(m, b);
    const kopf = MIT_WORTLAUT.includes(b.art) ? { art: e.art, thema: e.was, naechsterSchritt: e.naechsterSchritt } : SONSTIGE;
    const k = `${e.stufe}|${kopf.art}`;
    const g = gruppen.get(k) || { stufe: e.stufe, ...kopf, anzahl: 0, tage: new Set() };
    g.anzahl++;
    if (typeof b.datum === "string") g.tage.add(b.datum);
    gruppen.set(k, g);
  }
  return [...gruppen.values()]
    .sort((a, b) => STUFEN.indexOf(a.stufe) - STUFEN.indexOf(b.stufe) || b.anzahl - a.anzahl || a.art.localeCompare(b.art))
    .map(({ tage, ...g }) => {
      const alle = [...tage].sort();
      return { ...g, tage: alle.slice(0, GUTACHTEN_TAGE_MAX), weitereTage: Math.max(0, alle.length - GUTACHTEN_TAGE_MAX) };
    });
}

/** Die drei Teile des Gutachtens und die Empfehlung zum Betrieb `m` (Rollensicht) und Monat. Rein bis auf den Merker der Engine. */
export function gutachtenText(m, ym) {
  const [j, mo] = ym.split("-").map(Number);
  const tage = Array.from({ length: dim_(j, mo - 1) }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`);
  const z = besetzungZaehlen(m, tage);
  if (!z.eingeteilt) return { gut: [], konflikte: [], eng: [], empfehlung: "In diesem Monat ist noch kein Dienst eingetragen. Es gibt nichts zu begutachten.", leer: true };
  const befunde = pruefen(m, tage[0], tage[tage.length - 1]);
  const arten = new Set(befunde.map((b) => b.art));
  const gut = GUT.filter(([art]) => !arten.has(art) && (art !== "folge" || Number.isFinite(m.einstellungen.maxFolge))).map(([, s]) => s);
  if (z.stellen && !z.offen && !z.bedarfOffen && !arten.has("besetzung")) gut.push(`Alle Stellen mit festgelegtem Bedarf sind besetzt (${z.stellen}).`);
  if (z.qualStellen && !z.qualOffen && !arten.has("qualifikation")) gut.push("Alle verlangten Qualifikationen sind in den Diensten vorhanden.");
  const eng = [];
  if (z.offen) eng.push(`An ${stellenWort(z.offen)} (Tag und Dienst) sind weniger Personen eingeteilt als festgelegt.`);
  if (z.ohneReserve) eng.push(`An ${stellenWort(z.ohneReserve)} ist genau der Bedarf eingeteilt. Ein Ausfall führt dort zur Unterbesetzung.`);
  if (z.bedarfOffen) eng.push(`An ${stellenWort(z.bedarfOffen)} ist kein Bedarf festgelegt; die Besetzung ist dort nicht bewertbar.`);
  const konflikte = gruppieren(m, befunde);
  const empfehlung = konflikte.length || z.offen
    ? "Die genannten Tage in der Prüfung öffnen. Ist der Planer freigeschaltet, zeigt „Plan verbessern“ einzelne Änderungen zur Auswahl."
    : "Die Prüfung nennt für diesen Monat keine Konflikte.";
  return { gut, konflikte, eng, empfehlung };
}

/**
 * @param {{ sitzung: { rolle: string, person: string, bestand: string, betrieb?: number|string }, anfrage: any, heute: string,
 *   ladeBestand: (raum: string) => any|Promise<any>, freigegeben: boolean }} o  Die Schalter prüft der Aufrufer (`freigegeben`).
 */
export async function begutachten(o) {
  const sitzung = o && o.sitzung;
  if (!istObj(sitzung) || typeof sitzung.rolle !== "string" || typeof sitzung.person !== "string" || typeof sitzung.bestand !== "string"
    || !sitzung.person || !sitzung.bestand) throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
  if (!rolleDarf(funktionEintrag("F18"), sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  if (o.freigegeben !== true) throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
  const a = o.anfrage;
  if (!istObj(a) || Object.keys(a).some((k) => k !== "ym") || typeof a.ym !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(a.ym)) throw EINGABE();

  const bestand = await o.ladeBestand(sitzung.bestand);
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const sb = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const sicht = sb && Array.isArray(sb.mandanten) ? sb.mandanten[0] : null;
  if (!istObj(sicht)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  if (liste(sicht.personen).length > ERKLAERER_PERSONEN) throw EINGABE();
  const m = { ...sicht, personen: liste(sicht.personen), dienstarten: liste(sicht.dienstarten), abwesenheiten: liste(sicht.abwesenheiten),
    abweichungen: istObj(sicht.abweichungen) ? sicht.abweichungen : {}, einspruenge: liste(sicht.einspruenge),
    qualifikationen: liste(sicht.qualifikationen), einheiten: liste(sicht.einheiten),
    einstellungen: istObj(sicht.einstellungen) ? sicht.einstellungen : {} };
  return { funktion: "F18", quelle: "berechnet", ym: a.ym, hinweis: GUTACHTEN_HINWEIS,
    ...mitTagesdatum(o.heute, () => mitMerkmalen(() => false, () => gutachtenText(m, a.ym))) };
}
