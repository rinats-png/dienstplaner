/**
 * W225 (Betreibervorgabe 07.12.): Verlauf der Betriebsliste eines Raums — damit Entfernen, Wiedereinfügen und
 * Umsortieren von Betrieben erlaubt bleiben, ohne dass ein Zugang danach auf einen anderen Betrieb zeigt oder ein
 * entfernter und wieder eingefügter Betrieb alte Bindungen erbt.
 *
 * Der Bestand trägt oben `betriebsfolge: { geaendert, entfernt: { <Kennung>: <Zeit> } }`. Das Feld schreibt allein
 * der Server (bestandSchreiben, auf JEDEM Schreibweg und unter der Raumsperre): aus dem GESPEICHERTEN Stand
 * fortgeschrieben, nie aus der Anfrage übernommen, nie gekürzt.
 *
 * - `geaendert`: letzte Änderung der Folge der Kennungen (Anlegen, Löschen, Umsortieren, Wiederherstellen).
 * - `entfernt[k]`: letzte Entfernung des Betriebs mit Kennung k.
 *
 * Wirkung (bindungEntwertet):
 * - Eine Bindung MIT Kennung k (Code, Sitzung, Mitgliedschaft, Sicherungsschlüssel), die nicht jünger ist als
 *   `entfernt[k]`, gilt nicht mehr — auch wenn k wieder in der Liste steht. Wiederherstellen durch einen Menschen:
 *   neuer Code, neue Einladung, neuer Schlüssel.
 * - Eine Bindung OHNE Kennung (alter Code, Demo), die nicht jünger ist als `geaendert`, gilt nicht mehr: Sie fand ihren
 *   Betrieb nur über die Stelle, und die Stelle hat nach der Änderung keine verlässliche Bedeutung.
 * - Ohne Zeit (alter Datensatz) gilt eine Bindung als älter als jede Änderung (fail-closed).
 *
 * Bewusst ohne Abhängigkeiten (bestand.mjs, arbeitssitzung.mjs und erstbefuellung.mjs nutzen es).
 */

/* Zeitangaben: ISO-Text (Codes, Mitgliedschaften, Schlüssel, Verlauf) oder Millisekunden (Sitzungen: `seit`). */
const ms = (t) => (typeof t === "string" && t ? new Date(t).getTime() : (typeof t === "number" && Number.isFinite(t) ? t : NaN));

/** Den gespeicherten Verlauf lesen; alles Unbrauchbare fällt weg. */
export function betriebsfolgeLesen(bestand) {
  const f = bestand && typeof bestand === "object" ? bestand.betriebsfolge : null;
  /** @type {{geaendert: (string|null), entfernt: Record<string, string>}} */
  const aus = { geaendert: null, entfernt: {} };
  if (!f || typeof f !== "object" || Array.isArray(f)) return aus;
  if (Number.isFinite(ms(f.geaendert))) aus.geaendert = f.geaendert;
  if (f.entfernt && typeof f.entfernt === "object" && !Array.isArray(f.entfernt))
    for (const [k, v] of Object.entries(f.entfernt)) if (k && Number.isFinite(ms(v))) aus.entfernt[k] = v;
  return aus;
}

const kennungen = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : [])
  .map((m) => (m && typeof m === "object" && typeof m.id === "string" && m.id ? m.id : null));

/**
 * Den Verlauf für einen Schreibvorgang fortschreiben: gespeicherter Verlauf + was dieser Vorgang an der Folge ändert.
 * Der Wert aus `neu` (Anfrage, Sicherung) zählt nicht.
 * @param {any} alt  gespeicherter Bestand (oder null beim ersten Schreiben)
 * @param {any} neu  der zu schreibende Bestand
 * @param {string} [jetztIso]
 * @returns {any} `neu` mit dem fortgeschriebenen Feld (oder ohne, wenn es nichts zu merken gibt)
 */
export function betriebsfolgeFortschreiben(alt, neu, jetztIso = new Date().toISOString()) {
  if (!neu || typeof neu !== "object" || Array.isArray(neu)) return neu;
  const f = betriebsfolgeLesen(alt);
  const altListe = alt && Array.isArray(alt.mandanten) ? alt.mandanten : null;
  if (altListe && Array.isArray(neu.mandanten)) {
    const a = kennungen(alt), n = kennungen(neu);
    /* Ein alter Betrieb ohne Kennung zählt als „gleich“, solange an seiner Stelle wieder einer ohne Kennung steht —
       sonst gälte jedes Schreiben in einem solchen Raum als Änderung. Neue Betriebe bekommen eine Kennung
       (betriebslisteAenderung). */
    const gleich = altListe.length === neu.mandanten.length && a.every((k, i) => k === n[i]);
    if (!gleich) {
      f.geaendert = jetztIso;
      for (const k of a) if (k !== null && !n.includes(k)) f.entfernt[k] = jetztIso;
    }
  }
  const { betriebsfolge: _weg, ...rest } = neu; // eslint-disable-line no-unused-vars
  return f.geaendert || Object.keys(f.entfernt).length ? { ...rest, betriebsfolge: f } : rest;
}

/**
 * S1, Zurückspielen einer Sicherung: Was seit dem Sicherungsstand entfernt oder umgestellt wurde, bleibt entwertet.
 * Der Verlauf des bisherigen Stands geht in den zurückgespielten über (je Angabe die spätere Zeit).
 * @param {any} bisher bisheriger Stand @param {any} sicherung zurückzuspielender Stand
 * @returns {{folge: {geaendert: (string|null), entfernt: Record<string, string>}, seither: string[], aendert: boolean}}
 *   `seither`: Betriebe, die nach dem Sicherungsstand entfernt wurden
 */
export function betriebsfolgeNachRuecksprung(bisher, sicherung) {
  const a = betriebsfolgeLesen(bisher), s = betriebsfolgeLesen(sicherung);
  const folge = { geaendert: s.geaendert, entfernt: { ...s.entfernt } };
  const spaeter = (x, y) => !!x && (!y || ms(x) > ms(y));
  const seither = [];
  let aendert = false;
  if (spaeter(a.geaendert, s.geaendert)) { folge.geaendert = a.geaendert; aendert = true; }
  for (const [k, v] of Object.entries(a.entfernt)) if (spaeter(v, s.entfernt[k])) { folge.entfernt[k] = v; seither.push(k); aendert = true; }
  return { folge, seither, aendert };
}

/** Seit wann gilt die Bindung einer Sitzung? `bindungSeit` (Zeitpunkt, zu dem beim Anmelden bzw. bei der Auswahl der
    Bestand gelesen wurde) — sonst `seit` (Anlage der Sitzung). Der Lesezeitpunkt schließt den Wettlauf: Wird der Betrieb
    zwischen Lesen und Anlegen der Sitzung entfernt, ist sie älter als die Entfernung und gilt nicht. */
export function bindungSeit(sitzung) {
  if (!sitzung || typeof sitzung !== "object") return null;
  const b = Number.isFinite(ms(sitzung.bindungSeit)) ? sitzung.bindungSeit : null;
  const s = Number.isFinite(ms(sitzung.seit)) ? sitzung.seit : null;
  if (b === null) return s;
  if (s === null) return b;
  return ms(b) <= ms(s) ? b : s;
}

/** Der späteste gültige Zeitpunkt aus mehreren Angaben (Anlage, Bindung, Aktivierung) oder null. */
export function spaetester(...zeiten) {
  let best = null;
  for (const t of zeiten) if (Number.isFinite(ms(t)) && (best === null || ms(t) > ms(best))) best = t;
  return best;
}

/**
 * Ist eine Bindung durch eine spätere Änderung der Betriebsliste entwertet?
 * @param {any} bestand
 * @param {string|null|undefined} mandantId  Kennung der Bindung (leer: Bindung allein über die Stelle)
 * @param {string|null|undefined} seit  wann die Bindung entstand
 * @returns {string|null}  null oder der Grund
 */
export function bindungEntwertet(bestand, mandantId, seit) {
  const f = betriebsfolgeLesen(bestand);
  const s = ms(seit);
  if (typeof mandantId === "string" && mandantId) {
    const e = f.entfernt[mandantId];
    if (e && !(s > ms(e))) return "betrieb-entfernt";
    return null;
  }
  if (f.geaendert && !(s > ms(f.geaendert))) return "betriebsfolge-geaendert";
  return null;
}

/** W246: Der Betrieb mit genau dieser Kennung — ohne Kennung, ohne Bestand oder bei doppelter Kennung: null.
    Nie über die Stelle: Die hat nach Entfernen oder Umsortieren keine verlässliche Bedeutung. */
export function betriebMitKennung(bestand, mandantId) {
  if (typeof mandantId !== "string" || !mandantId || !bestand || !Array.isArray(bestand.mandanten)) return null;
  const treffer = bestand.mandanten.filter((m) => m && m.id === mandantId);
  return treffer.length === 1 ? treffer[0] : null;
}

/** W246: Gilt eine seit `seit` bestehende Bindung an diesen Betrieb noch? Er steht genau einmal im Bestand und wurde
    seither nicht entfernt (auch nicht entfernt und wieder eingefügt). */
export function bindungGilt(bestand, mandantId, seit) {
  return !!betriebMitKennung(bestand, mandantId) && !bindungEntwertet(bestand, mandantId, seit);
}
