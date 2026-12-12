/* ==========================================================================
   ENTSCHIEDEN WIRD AUF DEM STAND VON JETZT
   Zwischen Anfrage (Tausch, Bewerbung, Antrag) und Entscheidung ändert sich
   der Plan. Diese Prüfungen nennen den Grund, aus dem die Entscheidung so
   nicht mehr ausgeführt werden darf — sonst verschwände ein Dienst, würde
   überschrieben oder doppelt besetzt. Rein; null = nichts spricht dagegen.
   Rechte prüft hier nichts.
   ========================================================================== */
import { imDienst, imDienstZeitraum } from "../../server/lib/fachpruefung.mjs";
import { personTag, abwesenheitAm, abwesenheitTagAufheben } from "./fachlogik.js";
import { vorGestern } from "./abwesenheit-einteilungen.js";
import { fKurz } from "./datum.js";

const wer = (p) => (p ? `${p.vorname} ${p.nachname}` : "Die Person");
const dienst = (m, id) => m.dienstarten.find((x) => x.id === id) || null;
const dienstAm = (m, p, d) => { const t = personTag(m, p, d).dienstId; return t && dienst(m, t) ? t : null; };
const person = (m, id) => m.personen.find((x) => x.id === id) || null;

/** Tausch zwischen der Person des Gesuchs und `partnerId`. */
export function tauschVeraltet(m, a, partnerId, best) {
  if (!a) return "Das Tauschgesuch gibt es nicht mehr. Nichts geändert.";
  if (a.status !== "offen") return "Das Tauschgesuch ist inzwischen entschieden. Nichts geändert.";
  const d = a.von, tag = fKurz(d);
  if (vorGestern(d)) return `Der ${tag} ist vorbei — nichts getauscht.`;
  const pA = person(m, a.personId), pB = person(m, partnerId);
  for (const p of [pA, pB]) if (!p || !imDienst(p, d)) return `${wer(p)} ist am ${tag} nicht beschäftigt — nichts getauscht.`;
  let stand = m;
  if (abwesenheitAm(m, pB.id, d)) {
    if (!(best && best.abwesenheitAufheben))
      return `${wer(pB)} ist am ${tag} abwesend — nichts getauscht. Erst die Abwesenheit für diesen Tag aufheben.`;
    stand = { ...m, abwesenheiten: abwesenheitTagAufheben(m, pB.id, d).abwesenheiten };
  }
  const dA = dienstAm(stand, pA, d);
  if (!dA) return `${wer(pA)} hat am ${tag} keinen Dienst mehr (gestrichen oder abwesend) — nichts getauscht.`;
  if (a.dienstId && a.dienstId !== dA)
    return `Der Dienst von ${wer(pA)} am ${tag} wurde seit dem Gesuch geändert — nichts getauscht. Bitte das Gesuch neu stellen.`;
  if (dienstAm(stand, pB, d) === dA) return `Beide haben am ${tag} inzwischen denselben Dienst — nichts zu tauschen.`;
  return null;
}

/** Zuteilung aus der Tauschbörse: Die Meldung muss noch stehen. */
export function zuteilungVeraltet(m, id, interessentId, best) {
  const a = (m.anfragen || []).find((x) => x.id === id);
  if (a && a.status === "offen" && a.partnerId !== interessentId && !(a.interessenten || []).includes(interessentId))
    return `${wer(person(m, interessentId))} hat die Meldung inzwischen zurückgenommen. Nichts geändert.`;
  return tauschVeraltet(m, a, interessentId, best);
}

/** Zuschlag auf eine offene Schicht. */
export function vergabeVeraltet(m, asId, personId, best) {
  const a = (m.ausschreibungen || []).find((x) => x.id === asId);
  if (!a) return "Ausschreibung nicht gefunden.";
  if (a.status && a.status !== "offen")
    return `Die Schicht ist inzwischen ${a.status === "vergeben" ? "vergeben" : "zurückgezogen"}. Nichts geändert.`;
  const tag = fKurz(a.datum), p = person(m, personId);
  if (vorGestern(a.datum)) return `Der ${tag} ist vorbei — nichts geändert.`;
  if (!dienst(m, a.dienstId)) return "Diese Dienstart gibt es nicht mehr. Nichts geändert.";
  if (!p) return "Person nicht gefunden.";
  if (!imDienst(p, a.datum)) return `${wer(p)} ist am ${tag} nicht beschäftigt. Nichts geändert.`;
  if (!(a.bewerbungen || []).some((b) => b.personId === personId))
    return `${wer(p)} hat die Bewerbung inzwischen zurückgezogen. Nichts geändert.`;
  /* Mit „Abwesenheit aufheben“ ersetzt die Vergabe bewusst den Dienst darunter. */
  const hat = best && best.abwesenheitAufheben ? null : dienstAm(m, p, a.datum);
  if (hat) return `${wer(p)} ist am ${tag} inzwischen für ${dienst(m, hat).name} eingeteilt. Nichts geändert — erst im Plan ändern.`;
  return null;
}

/** Genehmigen in „Anträge“ (Ablehnen geht immer). */
export function genehmigungVeraltet(m, a) {
  if (a.typ === "einsatz") return "Eine Einsatzanfrage beantwortet die angefragte Person selbst. Nichts geändert.";
  if (a.typ === "tausch") return a.partnerId ? tauschVeraltet(m, a, a.partnerId, null)
    : "Für dieses Gesuch steht noch kein Tauschpartner fest — bitte in der Tauschbörse zuteilen.";
  const p = person(m, a.personId);
  return p && imDienstZeitraum(p, a.von, a.bis) ? null : `${wer(p)} ist in diesem Zeitraum nicht beschäftigt. Nichts geändert.`;
}
