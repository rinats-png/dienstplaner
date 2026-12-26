/* ==========================================================================
   UMSETZUNGEN IM BESTEHENDEN PLAN — Anzeige (Betreiberentscheidung, Planer Nr. 2)

   Die Rechnung steht in server/lib/engine/planer-umsetzen.mjs (rein, nur Vorschlag). Hier: der Stand, auf dem gesucht wird, und die
   Anzeigeform der Liste (Namen NUR hier, aus dem eigenen Bestand).
   - Gesucht wird auf dem Stand, den die Planung bearbeitet: im Entwurfsmodell der veröffentlichte Plan mit den Entwurfszellen des
     Monats (planungsStand, entwurfsansicht.js), sonst der Plan. Eine übernommene Umsetzung steht danach im Entwurf und wird nicht erneut vorgeschlagen;
     der veröffentlichte Plan ändert sich erst mit der Veröffentlichung.
   - Übernehmen ist keine eigene Schreibstrecke: Die Oberfläche ruft die gewöhnliche Planänderung der Zelle (setzeAbweichung:
     Entwurf im Freigabemodell, Regelprüfung des Servers, Änderungsprotokoll, Mitteilung). Verwerfen ist nur eine Merkliste der Fläche.
   - Je Einheit: Ist ein Bedarf je Einheit hinterlegt, rechnet der Kern je Einheit (Wohnbereich, Station). Die Zeile nennt dann die Einheit,
     Begründung und Wirkung sind die Werte dieser Einheit; dazu das Konto je Einheit (fehlende und überzählige Besetzungen, fehlende Fachkräfte
     zur Quote, vorher und mit allen Vorschlägen) — nur Einheiten, in denen etwas fehlt oder über Bedarf besetzt ist.
   Rein; wirft nie.
   ========================================================================== */
import { umsetzungenVorschlagen } from "../../server/lib/engine/planer-umsetzen.mjs";
import { planungsStand } from "./entwurfsansicht.js";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { fKurz, DOW } from "./datum.js";
import { dow } from "../regelwerk.js";

export const UMSETZEN_TEXTE = Object.freeze({
  titel: "Umsetzungen im bestehenden Plan",
  hinweis: "Wo ein Dienst über Bedarf besetzt ist und am selben Tag in einem anderen Dienst Personen fehlen, schlägt der Planer vor, eine Person umzusetzen. Er ändert dabei nichts: Jede Umsetzung können Sie einzeln übernehmen oder verwerfen.",
  suchen: "Umsetzungen suchen",
  neu: "Erneut suchen",
  liste: "Vorgeschlagene Umsetzungen",
  keine: "Keine Umsetzung gefunden: Kein Dienst ist an einem Tag überbesetzt, während am selben Tag in einem anderen Dienst jemand fehlt und eine Person nach allen Regeln wechseln könnte.",
  alleVerworfen: "Alle vorgeschlagenen Umsetzungen sind verworfen.",
  uebernehmen: "Übernehmen",
  verwerfen: "Verwerfen",
  uebernahmeHinweis: "Übernehmen ist eine gewöhnliche Planänderung für diese Person an diesem Tag: Sie durchläuft Entwurf und Freigabe, Regelprüfung und Änderungsprotokoll wie eine Änderung von Hand.",
  veroeffentlicht: "Dieser Monat ist veröffentlicht. Der veröffentlichte Plan wird nicht von selbst geändert; eine übernommene Umsetzung gilt nach den Regeln für Änderungen an veröffentlichten Plänen.",
  gesperrt: "Dieser Monat ist abgeschlossen. Für abgeschlossene Monate gibt es keine Umsetzungen.",
  keinTag: "In diesem Monat liegt kein Tag mehr nach heute. Vergangene Tage und der heutige Tag werden nie umgesetzt.",
  ungueltig: "Die Umsetzungen ließen sich nicht berechnen. Am Plan wurde nichts geändert.",
  unvollstaendig: "Die Suche hat ihre Rechengrenze erreicht. Die Liste ist gültig, aber nicht vollständig; nach dem Übernehmen können Sie erneut suchen.",
  sollVorgabe: "Eine Soll-Vorgabe kann betroffen sein; sie wurde hier nicht bewertet.",
  qualifikation: "Die Person bringt eine Qualifikation mit, die in diesem Dienst fehlt.",
  uebernommen: "Umsetzung an die Planänderung übergeben",
  nichtMoeglich: "Die Planänderung ist hier nicht verfügbar.",
  jeEinheit: "Gerechnet wird je Einheit: Besetzung und Fachkraftquote gelten für den Bereich, in dem die Person an diesem Tag eingesetzt ist. Werte anderer Einheiten gehen nicht ein; die Person bleibt in ihrer Einheit.",
  konten: "Wirkung je Einheit",
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagText = (d) => `${DOW[dow(d)]} ${fKurz(d)}`;
const namePerson = (m, pid) => {
  const p = (m && Array.isArray(m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(pid));
  return p ? (`${p.vorname || ""} ${p.nachname || ""}`.trim() || "Person") : "Person (nicht im Bestand)";
};
const nameDienst = (m, did) => {
  const d = (m && Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => x && String(x.id) === String(did));
  return d && typeof d.name === "string" && d.name ? d.name : "Dienst";
};
const personen = (n) => (n === 1 ? "1 Person" : `${n} Personen`);
const nameEinheit = (m, eid) => {
  const e = (m && Array.isArray(m.einheiten) ? m.einheiten : []).find((x) => x && String(x.id) === String(eid));
  return e && typeof e.name === "string" && e.name ? e.name : "Einheit";
};
const zahlOk = (x) => Number.isInteger(x) && x >= 0;
/** Konto je Einheit als Text (Kopf „Je Einheit“): nur lesbare Einträge und nur Einheiten, in denen etwas fehlt oder über Bedarf besetzt ist. */
function kontenZeilen(m, r) {
  const aus = [];
  for (const k of Array.isArray(r.einheiten) ? r.einheiten : []) {
    if (!istObjekt(k) || ![k.fehltVorher, k.fehltNachher, k.ueberVorher, k.ueberNachher].every(zahlOk)) continue;
    const quote = zahlOk(k.fachkraftFehltVorher) && zahlOk(k.fachkraftFehltNachher) && k.fachkraftFehltVorher + k.fachkraftFehltNachher > 0;
    if (k.fehltVorher + k.ueberVorher === 0 && !quote) continue;
    aus.push({ schluessel: String(k.einheitId), text: `${nameEinheit(m, k.einheitId)}: fehlende Besetzungen ${k.fehltVorher} → ${k.fehltNachher}, über Bedarf ${k.ueberVorher} → ${k.ueberNachher}${quote ? `, fehlende Fachkräfte zur Quote ${k.fachkraftFehltVorher} → ${k.fachkraftFehltNachher}` : ""}.` });
  }
  return aus;
}

/** Der Stand, auf dem die Planung arbeitet (Kopf): im Entwurfsmodell veröffentlicht ⊕ Entwurf des Monats, sonst der Plan. */
export function umsetzenStand(m, ym, an = undefined) {
  return planungsStand(m, ym, an);
}

/**
 * Umsetzungen für die Fläche suchen. `jetzt` nur für Prüfungen (Vorgabe: jetzt; der heutige Betriebstag).
 * @param {any} m @param {string} ym @param {Date} [jetzt] @param {any} [an]
 */
export function umsetzungenSuchen(m, ym, jetzt = new Date(), an = undefined) {
  try { return umsetzungenVorschlagen(umsetzenStand(m, ym, an), ym, { heute: betriebstag(jetzt) }); }
  catch { return { status: "ungueltig", grund: "rechnung", ym, vorschlaege: [], fehltVorher: 0, fehltNachher: 0, ueberVorher: 0, ueberNachher: 0, veroeffentlicht: false, unvollstaendig: false }; }
}

/** Schlüssel einer Umsetzung (Merkliste „verworfen“, React-Schlüssel). */
export const umsetzungSchluessel = (v) => `${v.personId}|${v.datum}|${v.vonDienstId}|${v.nachDienstId}`;

/**
 * Anzeigeform der Liste: je Zeile Wer, Wann, Von → Nach, Begründung und Wirkung auf die fehlende Besetzung; dazu die Summe.
 * @param {any} m Betrieb (Namen) @param {any} r Ergebnis von umsetzungenSuchen @param {string[]} [verworfen] Schlüssel verworfener Zeilen
 * @returns {{ zustand: "liste" | "keine" | "gesperrt" | "kein-tag" | "ungueltig", text: string, summe: string, hinweise: string[], konten: { schluessel: string, text: string }[],
 *   zeilen: { schluessel: string, personId: string, datum: string, nachDienstId: string, titel: string, grund: string, wirkung: string, hinweise: string[] }[] }}
 */
export function umsetzungAnzeige(m, r, verworfen = []) {
  const T = UMSETZEN_TEXTE;
  const leer = (zustand, text) => ({ zustand, text, summe: "", hinweise: [], konten: [], zeilen: [] });
  if (!istObjekt(r) || r.status === "ungueltig" || !Array.isArray(r.vorschlaege)) return leer("ungueltig", T.ungueltig);
  if (r.status === "gesperrt") return leer("gesperrt", T.gesperrt);
  if (r.status === "kein-tag") return leer("kein-tag", T.keinTag);
  const weg = new Set(Array.isArray(verworfen) ? verworfen : []);
  const zeilen = [];
  for (const v of r.vorschlaege) {
    if (!istObjekt(v) || !istObjekt(v.von) || !istObjekt(v.nach) || typeof v.datum !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.datum)) continue;
    const schluessel = umsetzungSchluessel(v);
    if (weg.has(schluessel)) continue;
    const von = nameDienst(m, v.vonDienstId), nach = nameDienst(m, v.nachDienstId);
    const rest = Number(v.nach.fehltNachher) || 0;
    /* Einheitenmodus: die Zeile nennt die Einheit; die Zahlen sind ihre Werte. */
    const einheit = v.einheitId === undefined || v.einheitId === null ? null : nameEinheit(m, v.einheitId);
    zeilen.push({ schluessel, personId: String(v.personId), datum: v.datum, nachDienstId: String(v.nachDienstId),
      titel: `${tagText(v.datum)} · ${namePerson(m, v.personId)}: ${von} → ${nach}${einheit ? ` (${einheit})` : ""}`,
      grund: `Begründung: ${einheit ? `In ${einheit} ist ${von}` : `${von} ist`} mit ${v.von.besetzt} von ${v.von.bedarf} über Bedarf besetzt; in ${nach} ${v.nach.fehltVorher === 1 ? "fehlt 1 Person" : `fehlen ${personen(v.nach.fehltVorher)}`} (${v.nach.besetzt} von ${v.nach.bedarf}).`,
      wirkung: `Wirkung: In ${nach} ${rest === 0 ? "fehlt danach niemand mehr" : rest === 1 ? "fehlt danach noch 1 Person" : `fehlen danach noch ${personen(rest)}`}; ${von} bleibt mit ${v.von.besetzt - 1} von ${v.von.bedarf} besetzt.`,
      hinweise: [...(v.qualifikation === true ? [T.qualifikation] : []), ...(v.sollVorgabe === true ? [T.sollVorgabe] : [])] });
  }
  const n = r.vorschlaege.length;
  const summe = n === 0 ? "" : `${n === 1 ? "1 Umsetzung" : `${n} Umsetzungen`} gefunden. Alle zusammen senken die fehlenden Besetzungen der Tage nach heute von ${r.fehltVorher} auf ${r.fehltNachher} und die Besetzungen über Bedarf von ${r.ueberVorher} auf ${r.ueberNachher}.`;
  const jeEinheit = Array.isArray(r.einheiten);
  const hinweise = [...(jeEinheit ? [T.jeEinheit] : []), ...(r.veroeffentlicht === true ? [T.veroeffentlicht] : []), ...(r.unvollstaendig === true ? [T.unvollstaendig] : [])];
  const konten = jeEinheit ? kontenZeilen(m, r) : [];
  if (n === 0) return { zustand: "keine", text: T.keine, summe, hinweise, konten, zeilen };
  return { zustand: "liste", text: zeilen.length ? "" : T.alleVerworfen, summe, hinweise, konten, zeilen };
}
