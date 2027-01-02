/* ==========================================================================
   TAUSCH MIT BENANNTER GEGENSEITE — Zustimmung der Person, mit der getauscht wird

   Ein Tauschantrag mit festem Partner (Tauschbörse „Tauschpartner“, Meine Schichten „Dienst tauschen“) wurde bisher
   von der Planung genehmigt, ohne dass die Gegenseite ihn je sah: Sie bekam keine Mitteilung, sah den Antrag nicht
   (sicht.mjs zeigt fremde Anträge nur als offene Gesuche ohne Partner) und konnte weder zu- noch absagen — und ihr
   Dienst wurde trotzdem getauscht.

   Jetzt trägt ein solcher Antrag `partnerAntwort`: „offen“ (Anfangswert, setzt der Server), „zugestimmt“ oder
   „abgelehnt“. Nur die Gegenseite selbst setzt den Wert, und nur von „offen“ aus. Eine Absage beendet den Antrag
   (Status „abgelehnt“). Genehmigt wird er erst nach der Zustimmung — für jede Rolle (tauschZustimmungFehler).
   Anträge ohne das Feld (Altbestand, Planung legt selbst an) verhalten sich wie bisher.

   Diese Datei ist rein: keine Ablage, kein Versand, keine Rollenlogik.
   ========================================================================== */

import { aktivePerson } from "./personengueltig.mjs";
import { laufenderTag } from "./planfreigabe.mjs";

export const PARTNER_ANTWORTEN = Object.freeze(["offen", "zugestimmt", "abgelehnt"]);
export const TAUSCH_ZUSTIMMUNG_CODE = "tausch-zustimmung";

const gleichId = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
const gleichWert = (a, b) => ((a === null || a === undefined || a === "") && (b === null || b === undefined || b === "")) || gleichId(a, b);
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Ist das ein Tauschantrag mit festem Partner? */
export const hatPartner = (a) => objekt(a) && a.typ === "tausch" && a.partnerId !== null && a.partnerId !== undefined && a.partnerId !== "";
/** Ist `ich` die Gegenseite dieses Antrags? */
export const istPartner = (a, ich) => hatPartner(a) && gleichId(a.partnerId, ich);
/** Anfangswert eines neuen Antrags: „offen“ mit Partner, sonst kein Feld. */
export const partnerAntwortNeu = (a) => (hatPartner(a) ? { partnerAntwort: "offen" } : {});
/** Der Stand der Gegenseite eines Antrags (ohne Feld: Altbestand → null). */
export const partnerStand = (a) => (hatPartner(a) && PARTNER_ANTWORTEN.includes(a.partnerAntwort) ? a.partnerAntwort : null);

/** Ein Antrag ohne das Feld (neu oder Altbestand) kann nicht mit fremdem Wert bestehen: das Feld der eigenen Person. */
const ohneFeld = (a) => { const { partnerAntwort, partnerAntwortZeit, ...rest } = a; return rest; };   // eslint-disable-line no-unused-vars

/** Rollen, die Tauschanträge entscheiden und von der Antwort der Gegenseite erfahren: Planung und Leitung. */
const PLANUNG_ROLLEN = ["planer", "leitung"];

/**
 * Wer von der Antwort der Gegenseite erfährt: die aktiven Personen der Planung und Leitung des Betriebs — nicht die
 * Gegenseite selbst (sie hat geantwortet) und nicht die Person des Antrags (sie bekommt ihre eigene Mitteilung).
 * Die Auswahl hängt nur an Rolle und Beschäftigung, nie an Angaben des Clients.
 * @returns {any[]} Personen des Betriebs
 */
export function tauschPlanungEmpfaenger(m, antrag, ich, heute = laufenderTag()) {
  const personen = objekt(m) && Array.isArray(m.personen) ? m.personen.filter(objekt) : [];
  return personen.filter((p) => PLANUNG_ROLLEN.includes(p.rolle) && !gleichId(p.id, ich) && !gleichId(p.id, objekt(antrag) ? antrag.personId : null)
    && aktivePerson(m, p.id, heute));
}

const tauschKernGleich = (vorher, x) => !!vorher && gleichId(vorher.partnerId, x.partnerId)
  && gleichWert(vorher.von, x.von) && gleichWert(vorher.bis, x.bis) && gleichWert(vorher.dienstId, x.dienstId);

/**
 * Setzt das Feld eines eigenen Antrags nach dem Zusammenführen: ein neuer Antrag beginnt „offen“, ein bestehender behält den
 * gespeicherten Stand; ändern sich Partner, Tag oder Dienst, beginnt die Anfrage neu (W13-B).
 */
export function partnerFeldFuerEigenen(vorher, x) {
  const basis = ohneFeld(x);
  if (!hatPartner(x)) return basis;
  if (tauschKernGleich(vorher, x) && PARTNER_ANTWORTEN.includes(vorher.partnerAntwort))
    return { ...basis, partnerAntwort: vorher.partnerAntwort, ...(vorher.partnerAntwortZeit ? { partnerAntwortZeit: vorher.partnerAntwortZeit } : {}) };
  if (tauschKernGleich(vorher, x) && vorher.partnerAntwort === undefined) return basis;   // Altbestand bleibt wie er war
  return { ...basis, partnerAntwort: "offen" };
}

/**
 * Antwort der Gegenseite auf einen offenen Antrag: übernommen wird nur „zugestimmt“ oder „abgelehnt“ von „offen“ (oder
 * Altbestand ohne Feld) aus; alles andere bleibt, wie es war. Eine Absage beendet den Antrag.
 * @returns {any} der neue Stand des Antrags (derselbe, wenn nichts zu übernehmen ist)
 */
export function partnerAntwortAnwenden(vorher, gewuenscht, name, jetzt = new Date()) {   // zeit-ok: Zeitstempel der Antwort, Uhr nur als Vorgabewert
  const wert = objekt(gewuenscht) ? gewuenscht.partnerAntwort : undefined;
  if (!hatPartner(vorher) || vorher.status !== "offen") return vorher;
  if (wert !== "zugestimmt" && wert !== "abgelehnt") return vorher;
  if (vorher.partnerAntwort !== undefined && vorher.partnerAntwort !== "offen") return vorher;
  const zeit = jetzt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
  if (wert === "zugestimmt") return { ...vorher, partnerAntwort: "zugestimmt", partnerAntwortZeit: zeit };
  return { ...vorher, partnerAntwort: "abgelehnt", partnerAntwortZeit: zeit, status: "abgelehnt",
    antwort: "Die Gegenseite hat den Tausch abgelehnt.", entschieden: zeit, durch: name || "Gegenseite" };
}

/**
 * Letzte Sicherung für jede Rolle und jeden Speicherweg (rechte.mjs, zusammenfuehren):
 * - „zugestimmt“ oder „abgelehnt“ setzt nur die Gegenseite selbst, nur von „offen“ aus;
 * - das Feld entsteht nur mit dem Antrag („offen“) und verschwindet nicht;
 * - genehmigt wird ein Antrag mit Feld nur nach der Zustimmung der Gegenseite;
 * - die Gegenseite ist eine andere Person des Betriebs.
 * @returns {null | string} der Grund der Absage oder null
 */
export function tauschZustimmungFehler(altM, neuM, ich) {
  if (!objekt(neuM) || !Array.isArray(neuM.anfragen)) return null;
  const alt = new Map((objekt(altM) && Array.isArray(altM.anfragen) ? altM.anfragen : []).filter(objekt).map((a) => [String(a.id), a]));
  const neuIds = new Set(neuM.anfragen.filter(objekt).map((x) => String(x.id)));
  for (const vorher of alt.values()) {
    if (vorher.typ === "tausch" && vorher.status === "genehmigt" && !neuIds.has(String(vorher.id)))
      return "Ein bereits genehmigter Tausch lässt sich nicht mehr löschen.";
  }
  const personen = new Set((Array.isArray(neuM.personen) ? neuM.personen : (objekt(altM) && Array.isArray(altM.personen) ? altM.personen : []))
    .filter(objekt).map((p) => String(p.id)));
  for (const x of neuM.anfragen) {
    if (!objekt(x)) continue;
    const vorher = alt.get(String(x.id));
    if (vorher && vorher.typ === "tausch" && vorher.status === "genehmigt") {
      if (!gleichWert(vorher.typ, x.typ) || !gleichWert(vorher.personId, x.personId)
        || !gleichWert(vorher.partnerId, x.partnerId) || !gleichWert(vorher.dienstId, x.dienstId)
        || !gleichWert(vorher.von, x.von) || !gleichWert(vorher.bis, x.bis)
        || x.status === "offen")
        return "Ein bereits genehmigter Tausch lässt sich nicht mehr ändern.";
    }
    if (x.typ !== "tausch") continue;
    const altInteressenten = new Set((vorher && Array.isArray(vorher.interessenten) ? vorher.interessenten : []).map(String));
    if ((Array.isArray(x.interessenten) ? x.interessenten : []).some((p) => !altInteressenten.has(String(p)) && !gleichId(p, ich)))
      return "Eine Meldung auf ein Tauschgesuch gibt nur die Person selbst.";
    if (!vorher) {
      if (hatPartner(x) && gleichId(x.partnerId, x.personId)) return "Ein Tausch braucht eine andere Person als Gegenseite.";
      if (hatPartner(x) && personen.size && !personen.has(String(x.partnerId))) return "Die Gegenseite des Tauschs gehört nicht zu diesem Betrieb.";
      if (x.partnerAntwort !== undefined && !(x.partnerAntwort === "offen" && hatPartner(x)))
        return "Die Zustimmung der Gegenseite gibt nur die Gegenseite selbst.";
      continue;
    }
    const partnerAnders = !gleichId(vorher.partnerId, x.partnerId) && hatPartner(x);
    if (partnerAnders) {
      if (gleichId(x.partnerId, x.personId)) return "Ein Tausch braucht eine andere Person als Gegenseite.";
      if (personen.size && !personen.has(String(x.partnerId))) return "Die Gegenseite des Tauschs gehört nicht zu diesem Betrieb.";
      if (x.partnerAntwort !== undefined && x.partnerAntwort !== "offen")
        return "Die Zustimmung der Gegenseite gibt nur die Gegenseite selbst — und nur einmal.";
    }
    /* Eine andere Gegenseite beginnt neu („offen“) — das setzt der Server mit dem Wechsel. */
    const partnerGewechselt = partnerAnders && x.partnerAntwort === "offen";
    if (vorher.partnerAntwort !== x.partnerAntwort && !partnerGewechselt) {
      const ok = istPartner(vorher, ich) && (vorher.partnerAntwort === "offen" || vorher.partnerAntwort === undefined)
        && (x.partnerAntwort === "zugestimmt" || x.partnerAntwort === "abgelehnt");
      if (!ok) return "Die Zustimmung der Gegenseite gibt nur die Gegenseite selbst — und nur einmal.";
    }
    const zuteilungAnInteressent = !hatPartner(vorher) && hatPartner(x)
      && Array.isArray(vorher.interessenten)
      && vorher.interessenten.some((p) => gleichId(p, x.partnerId));
    if (x.status === "genehmigt" && vorher.status !== "genehmigt" && ((partnerAnders && !zuteilungAnInteressent)
      || (hatPartner(vorher) && vorher.partnerAntwort !== undefined && vorher.partnerAntwort !== "zugestimmt")))
      return "Der Tausch ist erst nach der Zustimmung der Gegenseite möglich.";
    if (partnerAnders && !zuteilungAnInteressent && x.partnerAntwort === undefined)
      return "Der Wechsel der Gegenseite braucht eine neue Zustimmung.";
  }
  return null;
}
