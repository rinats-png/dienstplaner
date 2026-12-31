/* ==========================================================================
   MODUL WACHBUCH — fortlaufende Einträge je Objekt (WP-19, Strang A)

   Nach der Entscheidungsmatrix (vorläufig bis zur Nutzerentscheidung):
     W1 a  Eigenes Betriebsfeld `wachbuch`, Form { "<Kennung>|JJJJ-MM-TT": Eintrag }.
           Die Form ist die des Löschlaufs und des Ausnahmewegs (personenfelder,
           aufbewahrung.mjs, modulschreibwege.mjs); Listen kennt der Löschlauf nicht.
           Eigene Wachbuchansicht; das Dienstbuch bleibt unverändert.
     W2 a  Ein gespeicherter Eintrag wird nie geändert oder entfernt. Korrektur
           nur über einen Nachtrag (`nachtragZu`). Verfasser und Erfassungszeit
           setzt der Server; die Uhrzeit des Ereignisses trägt die Person ein.
           Berichtigung über den Ausnahmeweg ist nicht vorgesehen (Wertschema
           gibt es nicht); Löschung nur über den Ausnahmeweg oder den Löschlauf.
     W4 a+b Lesen nach Zugriffsstufe: Planung/Leitung alle, Schichtverantwortung
           nur die eigene Einheit, Beschäftigte nur eigene Einträge, Betriebsrat
           und Auftraggeber (extern, keine Betriebsrolle) nichts. Die Zuordnung Rolle → Stufe steht in
           WACHBUCH_ZUGRIFF; die Zeile in RECHTEMATRIX.md ist offen.
     W5 b  Kontrollgang-Lücken werden nur mit gesetztem Intervall gemeldet
           (Vorgabe 0 = aus). Kein Intervall ist eine Vorgabe des Betriebs,
           keine Rechtsvorschrift.
   Aufbewahrungsfristen (W3) sind nicht festgelegt: dieses Modul löscht nichts.

   Rein: keine Ablage, keine Uhr (die Zeit kommt als Argument).
   ========================================================================== */

import { postenIdsVon } from "./modul-posten.mjs";
import { BETRIEBSZONE, zeitpunktAusWanduhrErgebnis } from "./betriebszeit.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const echterTag = (s) => { if (typeof s !== "string" || !TAG.test(s)) return false; const t = new Date(`${s}T12:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s; };
const minuten = (z) => Number(z.slice(0, 2)) * 60 + Number(z.slice(3, 5));
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= 60;

export const WACHBUCH_ARTEN = Object.freeze(["vorkommnis", "kontrollgang", "uebergabe", "hinweis"]);
export const WACHBUCH_GRENZEN = Object.freeze({ eintraege: 20_000, textMax: 1000, spanneTage: 366 });
export const WACHBUCH_FELDER = Object.freeze(["id", "datum", "uhrzeit", "objektId", "art", "text", "einheitId", "vonId", "erfasst", "nachtragZu", "begruendung"]);

/**
 * Zugriffsstufe je Rolle (Entscheidung W4 a+b). Unbekannte Rollen: keiner.
 * voll = alle Einträge · einheit = Einträge der eigenen Einheit · eigene = nur die eigenen · keiner.
 */
export const WACHBUCH_ZUGRIFF = Object.freeze({ PL: "voll", LT: "voll", SV: "einheit", MA: "eigene", BR: "keiner", Auftraggeber: "keiner" });

/**
 * Die Einträge als Liste, aus der Form { "<Kennung>|Tag": Eintrag }.
 * Fehlt die Angabe oder ist sie keine Form dieser Art, ist die Liste leer.
 * @param {any} w
 * @returns {any[]}
 */
export function wachbuchListe(w) {
  if (!istObjekt(w)) return [];
  return Object.values(w).filter(istObjekt);
}

/**
 * Prüft einen Eintrag. `objekte` sind die Objekte des Betriebs (modul-posten.mjs),
 * `liste` die übrigen Einträge (für den Nachtragsbezug).
 * @param {any} e
 * @param {{ objekte?: any[], liste?: any[] }} [o]
 * @returns {string | null}
 */
export function pruefeWachbuchEintrag(e, { objekte = [], liste = [] } = {}) {
  if (!istObjekt(e)) return "Wachbuch: erwartet wird ein Eintrag.";
  if (Object.keys(e).some((k) => !WACHBUCH_FELDER.includes(k))) return "Wachbuch: unbekannte Felder.";
  if (!idOk(e.id)) return "Wachbuch: Kennung fehlt oder ist zu lang.";
  const wo = `Wachbuch ${String(e.id).slice(0, 20)}`;
  if (!echterTag(e.datum)) return `${wo}: Datum ungültig.`;
  if (typeof e.uhrzeit !== "string" || !ZEIT.test(e.uhrzeit)) return `${wo}: Uhrzeit im Format HH:MM erwartet.`;
  if (!idOk(e.objektId)) return `${wo}: Objekt fehlt.`;
  if (!objekte.some((o) => istObjekt(o) && o.id === e.objektId)) return `${wo}: Objekt unbekannt.`;
  if (!WACHBUCH_ARTEN.includes(e.art)) return `${wo}: Ereignisart unbekannt.`;
  if (typeof e.text !== "string" || !e.text.trim() || e.text.length > WACHBUCH_GRENZEN.textMax) return `${wo}: Text fehlt oder ist zu lang.`;
  if (e.einheitId !== undefined && e.einheitId !== null && !idOk(e.einheitId)) return `${wo}: Einheit ungültig.`;
  if (!idOk(e.vonId)) return `${wo}: Verfasser fehlt.`;
  if (typeof e.erfasst !== "string" || !e.erfasst) return `${wo}: Erfassungszeit fehlt.`;
  if (e.begruendung !== undefined && e.begruendung !== null && (typeof e.begruendung !== "string"
    || e.begruendung.length > WACHBUCH_BEGRUENDUNG.max || e.nachtragZu === undefined || e.nachtragZu === null))
    return `${wo}: Begründung nur an einem Nachtrag, höchstens ${WACHBUCH_BEGRUENDUNG.max} Zeichen.`;
  if (e.nachtragZu !== undefined && e.nachtragZu !== null) {
    const ziel = liste.find((x) => istObjekt(x) && x.id === e.nachtragZu);
    if (!ziel) return `${wo}: Nachtrag zu unbekanntem Eintrag.`;
    if (ziel.nachtragZu !== undefined && ziel.nachtragZu !== null) return `${wo}: Nachtrag zu einem Nachtrag ist nicht zulässig.`;
    if (ziel.datum !== e.datum || ziel.objektId !== e.objektId) return `${wo}: Nachtrag muss Datum und Objekt des Eintrags haben.`;
  }
  return null;
}

/**
 * Einheit eines neuen Eintrags (E-1, Betreiberentscheidung 2026-12-03, Variante A) — nur der Server leitet sie ab, aus dem
 * GESPEICHERTEN Betrieb (Objekte, Posten, Postenplan, Einheiten), nie aus der Übermittlung:
 *   - Nachtrag: die Einheit seines Ursprungseintrags (dieselbe Sichtbarkeit; ohne Einheit bleibt er ohne).
 *   - sonst die Posten des Objekts, auf denen die Person an dem Tag eingeteilt ist: deren Einheit (Posten-Zuordnung vor
 *     Objekt-Zuordnung). Springer und Fremdeinsatz: maßgeblich ist der Posten, nicht die Stammeinheit der Person.
 *     Ergeben die Posten des Tages genau eine Einheit, gilt sie; sonst die Einheit des Objekts; sonst keine.
 *   - Nur Einheiten, die der Betrieb hat (ein veralteter Verweis gilt als keiner).
 * @param {any} m gespeicherter Betrieb
 * @param {{ objektId: any, datum: string, person: any, nachtragZu?: any, liste?: any[] }} o
 * @returns {string | null}
 */
export function wachbuchEinheit(m, { objektId, datum, person, nachtragZu = null, liste = [] }) {
  if (nachtragZu !== undefined && nachtragZu !== null) {
    const ziel = (Array.isArray(liste) ? liste : []).find((x) => istObjekt(x) && x.id === nachtragZu);
    return ziel && typeof ziel.einheitId === "string" && ziel.einheitId ? ziel.einheitId : null;
  }
  const einheiten = new Set((Array.isArray(m && m.einheiten) ? m.einheiten : []).filter(istObjekt).map((e) => String(e.id)));
  const gueltig = (x) => (x !== undefined && x !== null && einheiten.has(String(x)) ? String(x) : null);
  const o = (Array.isArray(m && m.objekte) ? m.objekte : []).find((x) => istObjekt(x) && x.id === objektId);
  if (!o) return null;
  const plan = istObjekt(m.postenPlan) ? m.postenPlan : {};
  const ids = postenIdsVon(plan[`${person}|${datum}`]);
  const aus = new Set((Array.isArray(o.posten) ? o.posten : []).filter((p) => istObjekt(p) && ids.includes(p.id))
    .map((p) => gueltig(p.einheitId) ?? gueltig(o.einheitId)).filter((x) => x !== null));
  if (aus.size === 1) return [...aus][0];
  return gueltig(o.einheitId);
}

/** Wie viele Tage ein gewöhnlicher Eintrag zurückliegen darf (0 = heute, 1 = auch gestern). */
export const WACHBUCH_RUECKTAGE = 1;
/** Nachtragsfrist (Betreiberentscheidung 2026-12-03, docs/acc45/ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md §2): Nachträge bis einschließlich
 *  so vieler Kalendertage nach dem Datum des Ursprungseintrags; danach nur die Leitung mit Pflichtbegründung. Fest, ohne Schalter. */
export const WACHBUCH_NACHTRAG_FRIST_TAGE = 7;
/** Begründung eines Nachtrags nach Ablauf der Frist (Pflicht, nur dort): Länge nach trim. */
export const WACHBUCH_BEGRUENDUNG = Object.freeze({ min: 20, max: 500 });
/** Wer nach Ablauf der Frist nachtragen darf (Serverrolle; nicht die Altrolle Kundenrolle). */
export const WACHBUCH_NACHTRAG_SPAET_ROLLEN = Object.freeze(["leitung"]);
const tagMinus = (tag, n) => new Date(new Date(`${tag}T12:00:00Z`).getTime() - n * 86400000).toISOString().slice(0, 10);
const tagPlus = (tag, n) => tagMinus(tag, -n);
const zeitpunktMinuten = (tag, uhrzeit) => {
  const m = minuten(uhrzeit);
  const z = zeitpunktAusWanduhrErgebnis(tag, m, BETRIEBSZONE);
  return z.ok ? Math.round(z.ms / 60000) : Math.floor(Date.parse(`${tag}T00:00:00Z`) / 60000) + m;
};
/** Liegt ein Tag innerhalb der Nachtragsfrist (bis einschließlich WACHBUCH_NACHTRAG_FRIST_TAGE nach dem Tag)? */
export const wachbuchInFrist = (datum, heute) => typeof datum === "string" && typeof heute === "string" && datum <= heute
  && datum >= tagMinus(heute, WACHBUCH_NACHTRAG_FRIST_TAGE);

/**
 * Tagesregel beider Schreibwege (POST /api/wachbuch und PUT /api/bestand). Grund der Absage oder null.
 *   - gewöhnlicher Eintrag: heute oder gestern (Serveruhr, Europe/Berlin), nie in der Zukunft; keine Begründung.
 *   - Nachtrag (nachtragZu; sein Datum ist das des Ursprungs, pruefeWachbuchEintrag): bis einschließlich
 *     WACHBUCH_NACHTRAG_FRIST_TAGE nach dem Ursprung — ohne Begründung; danach nur WACHBUCH_NACHTRAG_SPAET_ROLLEN mit Begründung.
 * Die Regel hängt nur am Rumpf (Datum, Bezug ja/nein, Begründung) und an der Rolle — nie daran, ob der Bezug existiert: kein Orakel.
 * @param {any} e Eintrag (Rumpf) @param {{ heute?: string, rolle?: string }} o
 * @returns {string | null}
 */
export function wachbuchTagGrund(e, { heute, rolle } = {}) {
  if (typeof heute !== "string" || !TAG.test(heute)) return "Wachbuch: ohne Betriebstag der Serveruhr kein neuer Eintrag.";
  const datum = e && e.datum;
  const nachtrag = !!e && e.nachtragZu !== undefined && e.nachtragZu !== null;
  const mitBegruendung = !!e && e.begruendung !== undefined && e.begruendung !== null;
  if (typeof datum !== "string" || datum > heute) return "Eingetragen wird nur für heute oder gestern; nie für einen späteren Tag.";
  if (!nachtrag) {
    if (mitBegruendung) return "Eine Begründung gehört nur zu einem Nachtrag nach Ablauf der Frist.";
    return datum >= tagMinus(heute, WACHBUCH_RUECKTAGE) ? null
      : "Eingetragen wird nur für heute oder gestern. Zu einem älteren Eintrag geht ein Nachtrag (Bezug).";
  }
  if (wachbuchInFrist(datum, heute))
    return mitBegruendung ? "Eine Begründung gehört nur zu einem Nachtrag nach Ablauf der Frist." : null;
  if (!WACHBUCH_NACHTRAG_SPAET_ROLLEN.includes(String(rolle)))
    return `Nachträge sind bis ${WACHBUCH_NACHTRAG_FRIST_TAGE} Tage nach dem Eintrag möglich; danach nur durch die Leitung, mit Begründung.`;
  const b = typeof e.begruendung === "string" ? e.begruendung.trim() : "";
  if (b.length < WACHBUCH_BEGRUENDUNG.min || b.length > WACHBUCH_BEGRUENDUNG.max)
    return `Ein Nachtrag nach Ablauf der Frist (${WACHBUCH_NACHTRAG_FRIST_TAGE} Tage) braucht eine Begründung `
      + `(${WACHBUCH_BEGRUENDUNG.min} bis ${WACHBUCH_BEGRUENDUNG.max} Zeichen).`;
  return null;
}

/** Wer beim Nachtrag nicht an den Posten am Tag gebunden ist (Serverrolle; nicht Demo, nicht die Altrolle Kundenrolle). */
export const WACHBUCH_NACHTRAG_OHNE_POSTEN_ROLLEN = Object.freeze(["leitung"]);
/**
 * Ausnahme von der Posten-Bindung (R-2) — gemeinsames Prädikat beider Postenprüfungen (POST vor WB.POSTEN, wachbuchZusammen vor
 * ktx.darfEintragen). Koordinator/W13 2026-12-03 zu §2: nur Nachträge (Bezug auf einen bestehenden, sichtbaren Ursprung) der
 * Leitung, innerhalb wie außerhalb der Frist (außerhalb nur mit Begründung: wachbuchTagGrund). Nur Rolle `leitung`, keine
 * Demo-Leitung, aktive Person. Rahmen bleibt ihre Sicht: Datum und Objekt des Ursprungs (pruefeWachbuchEintrag), Einheit vom
 * Ursprung (wachbuchEinheit). Gewöhnliche Einträge der Leitung bleiben postengebunden; Beschäftigte und Planung immer.
 * @param {any} e @param {{ rolle?: string, demo?: boolean, personAktiv?: boolean }} o
 */
export const wachbuchOhnePostenbindung = (e, { rolle, demo = false, personAktiv = false } = {}) => !!e
  && e.nachtragZu !== undefined && e.nachtragZu !== null && demo !== true && personAktiv === true
  && WACHBUCH_NACHTRAG_OHNE_POSTEN_ROLLEN.includes(String(rolle));

/**
 * Schreibweg: neue Einträge anhängen, gespeicherte unverändert lassen.
 * Verfasser und Erfassungszeit setzt der Server (ktx.person, ktx.jetzt).
 * `darfEintragen(objektId, datum, person)` entscheidet, wer am Tag im Dienst
 * für das Objekt steht.
 * @param {any} altM
 * @param {any} neuM
 * @param {{ person: string, jetzt: string, darfEintragen: (objektId: string, datum: string, person: string) => boolean,
 *   geloescht?: readonly string[], einheiten?: any[], heute?: string, rolle?: string, demo?: boolean, personAktiv?: boolean }} ktx
 *   geloescht: Schlüssel, die der geprüfte Ausnahmeweg (Art. 17) entfernt hat — nur sie dürfen fehlen.
 *   einheiten: Einheiten des Betriebs; ein Eintrag nennt nur eine davon.
 *   heute: Betriebstag der Serveruhr — Pflicht für jeden neuen Eintrag (fehlt er: Absage, fail-closed); rolle: Serverrolle der
 *   Sitzung (Nachtrag nach Ablauf der Frist, wachbuchTagGrund); demo, personAktiv: Sitzung bzw. aktive Person des Betriebs
 *   (Nachtrag der Leitung ohne Posten-Bindung, wachbuchOhnePostenbindung).
 * @returns {{ mandant: any, grund?: undefined } | { grund: string, mandant?: undefined }}
 */
export function wachbuchZusammen(altM, neuM, ktx) {
  if (!neuM || typeof neuM !== "object") return { mandant: neuM };
  if (neuM.wachbuch === undefined) return { mandant: neuM };
  const neu = neuM.wachbuch;
  if (!istObjekt(neu)) return { grund: "Wachbuch: erwartet wird { \"Kennung|Tag\": Eintrag }." };
  const schluessel = Object.keys(neu);
  if (schluessel.length > WACHBUCH_GRENZEN.eintraege) return { grund: `Wachbuch: höchstens ${WACHBUCH_GRENZEN.eintraege} Einträge.` };
  const alt = istObjekt(altM && altM.wachbuch) ? altM.wachbuch : {};
  const geloescht = new Set(Array.isArray(ktx.geloescht) ? ktx.geloescht : []);
  for (const k of Object.keys(alt)) {
    if (geloescht.has(k) && !Object.prototype.hasOwnProperty.call(neu, k)) continue;
    if (!Object.prototype.hasOwnProperty.call(neu, k) || JSON.stringify(neu[k]) !== JSON.stringify(alt[k]))
      return { grund: "Wachbuch: ein gespeicherter Eintrag wird nicht geändert oder entfernt — Korrektur über einen Nachtrag (W2 a)." };
  }
  const objekte = Array.isArray(neuM.objekte) ? neuM.objekte : [];
  const liste = wachbuchListe(neu);
  const bekannteIds = new Set();
  for (const k of Object.keys(alt))
    if (Object.prototype.hasOwnProperty.call(neu, k) && istObjekt(alt[k]) && typeof alt[k].id === "string") bekannteIds.add(alt[k].id);
  const ausgabe = {};
  for (const k of schluessel) {
    const e = neu[k];
    if (Object.prototype.hasOwnProperty.call(alt, k)) { ausgabe[k] = e; continue; }
    if (!istObjekt(e)) return { grund: "Wachbuch: erwartet wird ein Eintrag." };
    /* Tagesregel wie POST /api/wachbuch (W13 Low; Betreiberentscheidung 2026-12-03 §2): bis dahin legte der volle Schreibweg
       Einträge beliebig weit zurück an. */
    const tagGrund = wachbuchTagGrund(e, { heute: ktx.heute, rolle: ktx.rolle });
    if (tagGrund) return { grund: tagGrund.startsWith("Wachbuch") ? tagGrund : `Wachbuch: ${tagGrund}` };
    /* E-1: Die Einheit setzt nur der Server (abgeleitet aus Objekt bzw. Posten), nie der Client. */
    if (e.einheitId !== undefined) return { grund: `Wachbuch ${String(e.id).slice(0, 20)}: Die Einheit leitet der Server aus Objekt bzw. Posten ab — nicht mitschicken.` };
    /* Nachtrag zu einem Ursprung derselben Übermittlung: dessen Einheit erst ableiten (der Client darf keine mitschicken). */
    const ursprungNeu = e.nachtragZu !== undefined && e.nachtragZu !== null
      && !wachbuchListe(alt).some((x) => x.id === e.nachtragZu) ? liste.find((x) => x.id === e.nachtragZu) : null;
    const basis = istObjekt(altM) ? altM : {};
    const einheit = ursprungNeu
      ? wachbuchEinheit(basis, { objektId: ursprungNeu.objektId, datum: ursprungNeu.datum, person: ktx.person })
      : wachbuchEinheit(basis, { objektId: e.objektId, datum: e.datum, person: ktx.person, nachtragZu: e.nachtragZu, liste });
    /* Begründung getrimmt wie im POST-Weg (W13 Info a). */
    const mit = { ...e, ...(typeof e.begruendung === "string" ? { begruendung: e.begruendung.trim() } : {}),
      vonId: ktx.person, erfasst: ktx.jetzt, ...(einheit ? { einheitId: einheit } : {}) };
    if (k !== `${mit.id}|${mit.datum}`) return { grund: "Wachbuch: der Schlüssel passt nicht zu Kennung und Datum." };
    const f = pruefeWachbuchEintrag(mit, { objekte, liste });
    if (f) return { grund: f };
    if (bekannteIds.has(mit.id)) return { grund: `Wachbuch ${String(mit.id).slice(0, 20)}: Kennung ist schon vergeben.` };
    if (Array.isArray(ktx.einheiten) && mit.einheitId !== undefined && mit.einheitId !== null
      && !ktx.einheiten.some((x) => istObjekt(x) && x.id === mit.einheitId)) return { grund: `Wachbuch ${String(mit.id).slice(0, 20)}: Einheit unbekannt.` };
    if (!wachbuchOhnePostenbindung(e, { rolle: ktx.rolle, demo: ktx.demo, personAktiv: ktx.personAktiv })
      && !ktx.darfEintragen(mit.objektId, mit.datum, ktx.person))
      return { grund: "Wachbuch: eintragen kann nur, wer an diesem Tag im Dienst für das Objekt steht." };
    bekannteIds.add(mit.id);
    ausgabe[k] = mit;
  }
  return { mandant: { ...neuM, wachbuch: ausgabe } };
}

/**
 * Die Einträge, die eine Zugriffsstufe sieht (W4 a+b).
 * @param {any} w Form { "Kennung|Tag": Eintrag }
 * @param {{ zugriff: string, person?: string | null, eigeneEinheit?: string | null }} o
 * @returns {any[]}
 */
export function wachbuchSicht(w, { zugriff, person = null, eigeneEinheit = null }) {
  const alle = wachbuchListe(w);
  if (zugriff === "voll") return alle;
  if (zugriff === "einheit") return eigeneEinheit ? alle.filter((x) => x.einheitId === eigeneEinheit) : [];
  if (zugriff === "eigene") return person ? alle.filter((x) => x.vonId === person) : [];
  return [];
}

/**
 * Ausgabe je Objekt und Zeitraum (von und bis einschließlich). Nachträge
 * hängen an ihrem Eintrag; ein Nachtrag ohne sichtbaren Eintrag wird nicht
 * gezeigt. Sortiert nach Datum, Uhrzeit, Kennung (reproduzierbar).
 * @param {any} w Form { "Kennung|Tag": Eintrag }
 * @param {{ objektId: string, von: string, bis: string, zugriff: string, person?: string | null, eigeneEinheit?: string | null }} o
 * @returns {{ grund: string } | { eintraege: any[] }}
 */
export function wachbuchAusgabe(w, o) {
  if (!echterTag(o.von) || !echterTag(o.bis)) return { grund: "Zeitraum: Datum im Format JJJJ-MM-TT erwartet." };
  if (o.von > o.bis) return { grund: "Zeitraum: der Anfang liegt nach dem Ende." };
  const tage = (new Date(`${o.bis}T12:00:00Z`).getTime() - new Date(`${o.von}T12:00:00Z`).getTime()) / 86400000 + 1;
  if (tage > WACHBUCH_GRENZEN.spanneTage) return { grund: `Zeitraum: höchstens ${WACHBUCH_GRENZEN.spanneTage} Tage.` };
  const sichtbar = wachbuchSicht(w, o);
  const ids = new Set(sichtbar.map((x) => x.id));
  /** @type {Map<string, any[]>} */
  const nachtraegeByZiel = new Map();
  for (let i = 0; i < sichtbar.length; i += 1) {
    const n = sichtbar[i];
    if (n.nachtragZu === undefined || n.nachtragZu === null || !ids.has(n.id)) continue;
    let l = nachtraegeByZiel.get(n.nachtragZu);
    if (!l) { l = []; nachtraegeByZiel.set(n.nachtragZu, l); }
    l.push(n);
  }
  const basis = sichtbar
    .filter((x) => x.objektId === o.objektId && x.datum >= o.von && x.datum <= o.bis && (x.nachtragZu === undefined || x.nachtragZu === null))
    .sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : a.uhrzeit < b.uhrzeit ? -1 : a.uhrzeit > b.uhrzeit ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const eintraege = basis.map((x) => {
    const nList = nachtraegeByZiel.get(x.id);
    if (nList && nList.length > 1) nList.sort((a, b) => (a.erfasst < b.erfasst ? -1 : a.erfasst > b.erfasst ? 1 : 0));
    return { ...x, nachtraege: nList || [] };
  });
  return { eintraege };
}

/**
 * Kontrollgang-Lücken (W5 b). Ohne Intervall (0 oder fehlend) keine Meldung.
 * Lücken zwischen aufeinanderfolgenden Kontrollgängen des Tages und, mit
 * `von`/`bis` (Dienstzeit), am Anfang und Ende. Bei Nachtdiensten (`bis <= von`)
 * reicht das Fenster bis `bis` am Folgetag; Sortierung und Abstände rechnen in
 * echten Minuten der Betriebszone (Europe/Berlin, inkl. Sommer-/Winterzeit).
 * Jede Lücke über dem Intervall.
 * @param {any} w Form { "Kennung|Tag": Eintrag }
 * @param {{ objektId: string, datum: string, intervallMinuten?: number | null, von?: string | null, bis?: string | null }} o
 * @returns {{ von: string, bis: string, minuten: number }[]}
 */
export function kontrollgangLuecken(w, { objektId, datum, intervallMinuten, von = null, bis = null }) {
  if (!Number.isInteger(intervallMinuten) || intervallMinuten <= 0 || !echterTag(datum)) return [];
  const vonOk = typeof von === "string" && ZEIT.test(von);
  const bisOk = typeof bis === "string" && ZEIT.test(bis);
  const uebernacht = vonOk && bisOk && minuten(bis) <= minuten(von);
  const folgetag = uebernacht ? tagPlus(datum, 1) : null;
  const start = vonOk ? { datum, uhrzeit: von, min: zeitpunktMinuten(datum, von) } : null;
  const endeDatum = folgetag || datum;
  const ende = bisOk ? { datum: endeDatum, uhrzeit: bis, min: zeitpunktMinuten(endeDatum, bis) } : null;
  if (start && ende && ende.min < start.min) return [];
  const ereignisse = wachbuchListe(w)
    .filter((x) => x.objektId === objektId && x.art === "kontrollgang" && typeof x.uhrzeit === "string" && ZEIT.test(x.uhrzeit)
      && (x.datum === datum || (folgetag !== null && x.datum === folgetag)))
    .map((x) => ({ datum: x.datum, uhrzeit: x.uhrzeit, min: zeitpunktMinuten(x.datum, x.uhrzeit) }))
    .filter((x) => (!start || x.min >= start.min) && (!ende || x.min <= ende.min));
  const punkte = [];
  if (start) punkte.push(start);
  punkte.push(...ereignisse);
  if (ende) punkte.push(ende);
  punkte.sort((a, b) => a.min - b.min || (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : a.uhrzeit < b.uhrzeit ? -1 : a.uhrzeit > b.uhrzeit ? 1 : 0));
  const luecken = [];
  for (let i = 1; i < punkte.length; i++) {
    const d = punkte[i].min - punkte[i - 1].min;
    if (d > intervallMinuten) luecken.push({ von: punkte[i - 1].uhrzeit, bis: punkte[i].uhrzeit, minuten: d });
  }
  return luecken;
}
