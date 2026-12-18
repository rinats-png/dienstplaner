/* ==========================================================================
   ENTSCHIEDEN WIRD AUF DEM STAND VON JETZT
   Zwischen Anfrage (Tausch, Bewerbung, Antrag) und Entscheidung ändert sich
   der Plan. Diese Prüfungen nennen den Grund, aus dem die Entscheidung so
   nicht mehr ausgeführt werden darf — sonst verschwände ein Dienst, würde
   überschrieben oder doppelt besetzt. Rein; null = nichts spricht dagegen.
   Rechte prüft hier nichts.
   ========================================================================== */
import { imDienst, imDienstZeitraum } from "../../server/lib/fachpruefung.mjs";
import { personTag, abwesenheitAm, abwesenheitTagAufheben, besetzung, abwArt } from "./fachlogik.js";
import { abgeschlosseneMonate, monatText } from "../../server/lib/monatsabschluss.mjs";
import { vorGestern } from "./vorgestern.js";
import { fKurz, fDatum } from "./datum.js";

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
  /* Tausch mit festem Partner: erst nach der Zustimmung der Gegenseite (server/lib/tausch-gegenseite.mjs). */
  if (a.typ === "tausch" && a.partnerId && a.partnerAntwort === "offen")
    return `${wer(person(m, a.partnerId))} hat dem Tausch noch nicht zugestimmt. Nichts geändert.`;
  if (a.typ === "tausch" && a.partnerId && a.partnerAntwort === "abgelehnt")
    return `${wer(person(m, a.partnerId))} hat den Tausch abgelehnt. Nichts geändert.`;
  if (a.typ === "tausch" && a.partnerId && a.partnerAntwort !== undefined && a.partnerAntwort !== "zugestimmt")
    return `${wer(person(m, a.partnerId))} hat dem Tausch noch nicht zugestimmt. Nichts geändert.`;
  if (a.typ === "tausch") return a.partnerId ? tauschVeraltet(m, a, a.partnerId, null)
    : "Für dieses Gesuch steht noch kein Tauschpartner fest — bitte in der Tauschbörse zuteilen.";
  const p = person(m, a.personId);
  return p && imDienstZeitraum(p, a.von, a.bis) ? null : `${wer(p)} ist in diesem Zeitraum nicht beschäftigt. Nichts geändert.`;
}

/* --------------------------------------------------------------------------
   Hinweise statt Sperre: bleibt erlaubt, aber nur bewusst bestätigt.
   -------------------------------------------------------------------------- */

/** Zuschlag, obwohl der festgelegte Bedarf inzwischen anderweitig gedeckt ist. */
export function vergabeHinweis(m, asId) {
  const a = (m.ausschreibungen || []).find((x) => x.id === asId);
  const b = a && besetzung(m, a.datum)[a.dienstId];
  if (!b || b.bedarfOffen || !(b.soll > 0) || b.anzahl < b.soll) return null;
  return `${b.da.name} am ${fKurz(a.datum)} ist bereits besetzt (${b.anzahl} von ${b.soll}).`
    + `${b.qualFehlt ? " Eine geforderte Qualifikation fehlt noch." : ""} Trotzdem zusätzlich einteilen?`;
}

/** Satz zur Doppelabwesenheit oder null. `x`: { personId, art, von, bis }. */
function doppeltSatz(m, x) {
  /* Krank über Urlaub ist der Regelfall (§ 9 BUrlG) — nur krank über krank ist doppelt. */
  const schon = (m.abwesenheiten || []).filter((y) => y.personId === x.personId && y.von <= x.bis && y.bis >= x.von
    && (x.art !== "krank" || y.art === "krank"));
  return schon.length ? `${wer(person(m, x.personId))} ist in diesem Zeitraum schon abwesend: `
    + `${schon.map((y) => `${abwArt(y.art).label} ${fKurz(y.von)} bis ${fKurz(y.bis)}`).join(", ")}.` : null;
}

/** Zeitraum ganz oder teilweise außerhalb der Beschäftigung — nur ein Hinweis, gesperrt wird nichts. */
export function beschaeftigungHinweis(p, von, bis) {
  if (!p || !von || !bis || von > bis) return null;
  const teile = [];
  if (p.eintritt && von < p.eintritt) teile.push(`${bis < p.eintritt ? "liegt" : "beginnt"} vor dem Eintritt am ${fDatum(p.eintritt)}`);
  if (p.austritt && bis > p.austritt)
    teile.push(`${von > p.austritt ? "liegt" : "reicht bis"} nach dem Austritt am ${fDatum(p.austritt)}`);
  return teile.length ? `Der Zeitraum ${teile.join(" und ")}.` : null;
}
const aussenSatz = (m, x) => {
  const p = person(m, x.personId), h = beschaeftigungHinweis(p, x.von, x.bis);
  return h ? `${wer(p)}: ${h}` : null;
};
/* Das Fenster rollt nicht überall: höchstens acht Personen nennen. */
const hoechstensAcht = (saetze) => `${saetze.slice(0, 8).join("\n")}${saetze.length > 8 ? `\n… und ${saetze.length - 8} weitere.` : ""}`;

/** Direkt- und Sammeleintrag der Planung: Doppelabwesenheit oder außerhalb der Beschäftigung. null = ohne Rückfrage. */
export function eintragHinweis(m, ids, art, von, bis) {
  const doppelt = ids.map((personId) => doppeltSatz(m, { personId, art, von, bis })).filter(Boolean);
  const aussen = ids.map((personId) => aussenSatz(m, { personId, von, bis })).filter(Boolean);
  const bloecke = [];
  if (aussen.length) bloecke.push(hoechstensAcht(aussen));
  if (doppelt.length) bloecke.push(`${hoechstensAcht(doppelt)}\n\nDie Einträge blieben nebeneinander bestehen.`);
  if (!bloecke.length) return null;
  return `${bloecke.join("\n\n")}${doppelt.length ? " " : "\n\n"}Trotzdem eintragen?`;
}

/** Genehmigen außerhalb der Beschäftigung, über einer bestehenden Abwesenheit oder in einem abgeschlossenen Monat. `x`: { personId, art, von, bis }. */
export function abwesenheitHinweis(m, x) {
  const saetze = [];
  const aussen = aussenSatz(m, x);
  if (aussen) saetze.push(aussen);
  const doppelt = doppeltSatz(m, x);
  if (doppelt) saetze.push(`${doppelt} Beide Einträge blieben nebeneinander bestehen.`);
  const zu = abgeschlosseneMonate(m).filter((mon) => mon >= x.von.slice(0, 7) && mon <= x.bis.slice(0, 7));
  if (zu.length) saetze.push(`Abgeschlossen ist ${zu.map(monatText).join(", ")}: `
    + "Stundenkonto und Lohnausgabe dort ändern sich dadurch nicht.");
  return saetze.length ? `${saetze.join("\n\n")}\n\nTrotzdem genehmigen?` : null;
}

/** Bewusste Bestätigung. Ohne Fenster gibt es keine — dann bleibt alles, wie es ist. */
export const bewusstBestaetigt = (text) => typeof window !== "undefined" && window.confirm(text);

/** Der Betrieb, wie er gerade im Zustand steht. */
export const betriebJetzt = (k) => {
  const s = k.ref && k.ref.current;
  return (s && (s.mandanten || []).find((x) => x.id === s.session.mandantId)) || (k.sitz && k.sitz.mandant) || null;
};

/** Urlaubswunsch zusagen: erst den Hinweis bestätigen (außerhalb der Zustandsänderung). false = nichts tun. */
export function wunschBestaetigt(k, id, ja) {
  const m = ja && betriebJetzt(k);
  const w = m && m.urlaubsrunde && m.urlaubsrunde.wuensche.find((x) => x.id === id);
  const hinweis = w && w.status === "offen" && abwesenheitHinweis(m, { ...w, art: "urlaub" });
  if (!hinweis || bewusstBestaetigt(hinweis)) return true;
  k.melde("Nicht zugesagt, der Wunsch bleibt offen.");
  return false;
}
