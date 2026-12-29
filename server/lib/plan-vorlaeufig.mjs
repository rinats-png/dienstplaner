/* ==========================================================================
   VORLÄUFIGE PLANÄNDERUNGEN BESTÄTIGEN — E-13 (Betreiberentscheidung 03.12.2026)

   Eine Rolle ohne Planfreigaberecht (Schichtverantwortung) teilt eine
   Planänderung nur vorläufig mit (`planVorlaeufig`, mitteilungen.mjs
   alsVorlaeufig). Damit die verbindliche Mitteilung nicht verloren geht,
   bekommt jede Person mit Planfreigaberecht im Betrieb eine Aufgabe
   (`planBestaetigen`, Server-Mitteilung mit `quelle.art = "vorlaeufig"`,
   Kennung n-vorl-<Mitteilung>-<Empfänger>). Sie trägt Titel und Text der
   Schichtverantwortung — sichtbar nur der Empfängerin (nachrichten =
   NUR_EIGENE), behandelt wie jede andere Mitteilung (Auskunft, Entfernen
   der Person).

   POST /api/plan-mitteilung-bestaetigen { id, entscheidung }:
   - "bestaetigen": die verbindliche `planGeaendert` an die betroffene Person
     (n-bestaetigt-<Mitteilung>, quelle.art = "vorlaeufigBestaetigt");
     liegt der Tag in einem nicht freigegebenen Monat: 409, die Aufgabe bleibt
     offen und erledigt sich mit der Freigabe des Monats selbst (aufgabeOffen),
     weil die Veröffentlichung dann ohnehin verbindlich informiert.
   - "verwerfen": nur die Mitteilung — die Planänderung selbst bleibt.
   Beides erledigt alle Aufgaben zu derselben Mitteilung.

   Rein. Die Ablage unter der Raumsperre: plan-vorlaeufig-aktion.mjs.
   ========================================================================== */
import { servermitteilung, TITEL_MAX, TEXT_MAX } from "./mitteilungen.mjs";
import { istEntwurfstag, laufenderTag } from "./planfreigabe.mjs";
import { monatAbgeschlossen } from "./monatsabschluss-stand.mjs";

export const AUFGABE_ART = "planBestaetigen";
export const ENTSCHEIDUNGEN = Object.freeze(["bestaetigen", "verwerfen"]);
export const BESTAETIGEN_STATUS = Object.freeze({
  "anfrage-ungueltig": 400, "keine-berechtigung": 403, "nicht-gefunden": 404, "erledigt": 409,
  "monat-nicht-freigegeben": 409, "monat-abgeschlossen": 409, "konflikt": 409, "bestand-grenze": 422, "schreiben-fehlgeschlagen": 500,
});
export const MONAT_NICHT_FREIGEGEBEN_TEXT = "Der Monat ist noch nicht freigegeben. Verbindlich informiert die Freigabe; "
  + "die Aufgabe erledigt sich dann von selbst.";
export const MONAT_ABGESCHLOSSEN_TEXT = "Der Monat ist bereits abgeschlossen. Eine nachträgliche verbindliche "
  + "Planänderungsmitteilung ist nicht mehr möglich; die Aufgabe kann verworfen werden.";
export const VERWERFEN_HINWEIS = "Mitteilung verwerfen – die Planänderung selbst bleibt, bitte ggf. im Plan korrigieren.";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleichId = (a, b) => a !== undefined && a !== null && String(a) === String(b);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const kuerzen = (s, max) => { const t = typeof s === "string" ? s : ""; return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const name = (p) => (p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "") || "Jemand";
export const nein = (code, mehr = {}) => ({ status: BESTAETIGEN_STATUS[code], daten: { ok: false, code, ...mehr } });

/** Ist eine Nachricht eine Bestätigungsaufgabe? */
export const istAufgabe = (n) => istObjekt(n) && n.art === AUFGABE_ART && istObjekt(n.quelle) && n.quelle.art === "vorlaeufig";

/** Wer die Aufgabe bekommt: Personen mit Planfreigaberecht im Betrieb, nicht die schreibende Person, nicht ausgetreten
    oder anonymisiert. `darfFreigeben` kommt von rechte.mjs (darfPlanFreigeben) — keine zweite Rollenlogik. */
export function freigabeEmpfaenger(personen, ich, darfFreigeben, heute = laufenderTag(), ohne = null) {
  return (Array.isArray(personen) ? personen : []).filter((p) => istObjekt(p) && darfFreigeben(p.rolle) && !gleichId(p.id, ich)
    && !(ohne && ohne.has(String(p.id)))
    && !p.anonym && p.status !== "inaktiv" && !(typeof p.austritt === "string" && p.austritt && p.austritt < heute));
}

/**
 * B-3 Nachtrag (Opus-Nachprüfung W57): Platzhalterpersonen (hinter einem Platzhaltercode, zugangsinventur.mjs
 * platzhalterPersonen) bekommen keine Bestätigungsaufgabe — die Bestätigung ist ein Veröffentlichen und braucht eine
 * Person. Für den PUT-Weg (rechte.mjs, synchron, ohne Zugänge): danach in daten.mjs die in DIESER Übermittlung neu
 * angelegten Aufgaben an diese Personen entfernen. Gespeicherte bleiben. Rein; null, wenn nichts wegfällt.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM zu schreibender Betrieb
 * @param {{ size: number, has: (id: string) => boolean }} ohne Kennungen (Set) der Platzhalterpersonen
 * @returns {any[]|null} die neue Liste der Mitteilungen oder null
 */
export function aufgabenOhnePlatzhalter(altM, neuM, ohne) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.nachrichten) || !ohne || !ohne.size) return null;
  const da = new Set((Array.isArray(altM && altM.nachrichten) ? altM.nachrichten : []).filter(istObjekt).map((n) => String(n.id)));
  const weg = (n) => istAufgabe(n) && !da.has(String(n.id)) && ohne.has(String(n.personId));
  return neuM.nachrichten.some(weg) ? neuM.nachrichten.filter((n) => !weg(n)) : null;
}

/**
 * Nach dem Vorfiltern (PUT) bzw. in einem Server-Erzeuger (W7): je herabgestufter Mitteilung eine Aufgabe je
 * Empfänger. `originale`: [{ id, personId, titel, text, tag }] — Titel und Text, wie die Schichtverantwortung sie
 * geschrieben hat. Vorhandene Kennungen werden nicht doppelt angelegt. Aufgaben, deren betroffene Person nicht mehr
 * im Betrieb ist, fallen weg (Art. 17: kein Rest mit Bezug auf die entfernte Person).
 * @returns {any} der Betrieb mit den neuen Aufgaben hinten
 */
export function vorlaeufigAufgaben(altM, neuM, originale, ich, { darfFreigeben, heute = laufenderTag(), jetzt = new Date(), ohne = null }) {
  if (!istObjekt(neuM)) return neuM;
  const personen = (Array.isArray(neuM.personen) ? neuM.personen : Array.isArray(altM && altM.personen) ? altM.personen : [])
    .filter(istObjekt);
  const da = new Set(personen.map((p) => String(p.id)));
  let nachrichten = Array.isArray(neuM.nachrichten) ? neuM.nachrichten
    : Array.isArray(altM && altM.nachrichten) ? altM.nachrichten : [];
  const vorher = nachrichten.length;
  nachrichten = nachrichten.filter((n) => !istAufgabe(n) || da.has(String(n.quelle.personId)));
  const liste = (Array.isArray(originale) ? originale : []).filter((o) => istObjekt(o) && da.has(String(o.personId)));
  if (!liste.length) return nachrichten.length === vorher ? neuM : { ...neuM, nachrichten };
  const vorhanden = new Set([...(Array.isArray(altM && altM.nachrichten) ? altM.nachrichten : []), ...nachrichten]
    .filter(istObjekt).map((n) => String(n.id)));
  const von = personen.find((p) => gleichId(p.id, ich));
  const person = (id) => personen.find((p) => gleichId(p.id, id));
  const neue = [];
  for (const o of liste) {
    const tag = typeof o.tag === "string" && TAG.test(o.tag) ? o.tag : null;
    const entwurf = tag ? istEntwurfstag(neuM, tag, heute) : false;
    for (const e of freigabeEmpfaenger(personen, ich, darfFreigeben, heute, ohne)) {
      const id = `n-vorl-${o.id}-${e.id}`;
      if (vorhanden.has(id)) continue;
      vorhanden.add(id);
      const n = servermitteilung({ id, personId: e.id, art: AUFGABE_ART,
        titel: "Vorläufige Planänderung bestätigen",
        text: kuerzen(`${name(von)} → ${name(person(o.personId))}: ${o.titel || ""}${o.text ? ` – ${o.text}` : ""}`, TEXT_MAX),
        ziel: "pruef", tag: tag || undefined,
        quelle: { art: "vorlaeufig", nachricht: String(o.id), personId: o.personId, von: ich, entwurf,
          titel: kuerzen(o.titel, TITEL_MAX), text: kuerzen(o.text, TEXT_MAX), ...(tag ? { tag } : {}) } });
      n.erstellt = jetzt.toISOString();
      neue.push(n);
    }
  }
  /* Hinten angehängt: die Reihenfolge der übrigen Mitteilungen bleibt, wie die Oberfläche sie geschickt hat. */
  return { ...neuM, nachrichten: [...nachrichten, ...neue] };
}

/** Ist die Aufgabe noch offen? Erledigt durch Entscheidung, oder von selbst, wenn ihr Tag bei der Anlage Entwurf war
    und der Monat inzwischen freigegeben ist (die Veröffentlichung hat verbindlich informiert). */
export function aufgabeOffen(n, m, heute = laufenderTag()) {
  if (!istAufgabe(n) || n.quelle.erledigt) return false;
  if (n.quelle.entwurf === true && typeof n.quelle.tag === "string" && !istEntwurfstag(m, n.quelle.tag, heute)) return false;
  return true;
}

/**
 * Die Entscheidung über eine Aufgabe, rein. { absage } oder { mandant, zustellen: string[], ergebnis }.
 * @param {any} m @param {{ id: any, entscheidung: any, ich: any, darfFreigeben: (r: any) => boolean, rolle: any,
 *   heute?: string, am?: string }} a
 */
export function aufgabeEntscheiden(m, { id, entscheidung, ich, rolle, darfFreigeben, heute = laufenderTag(), am = new Date().toISOString() }) {
  if (typeof id !== "string" || !id || !ENTSCHEIDUNGEN.includes(entscheidung)) return { absage: nein("anfrage-ungueltig") };
  if (!darfFreigeben(rolle)) return { absage: nein("keine-berechtigung") };
  const liste = Array.isArray(m && m.nachrichten) ? m.nachrichten : [];
  const a = liste.find((n) => istObjekt(n) && String(n.id) === id);
  if (!istAufgabe(a) || !gleichId(a.personId, ich)) return { absage: nein("nicht-gefunden") };
  /* B-3 Nachtrag: keine Eigenbestätigung — wer die Änderung geschrieben hat (quelle.von), bestätigt sie nicht, auch
     wenn ihr die Aufgabe über eine zweite Kennung zugegangen ist. */
  if (gleichId(a.quelle.von, ich)) return { absage: nein("keine-berechtigung") };
  if (!aufgabeOffen(a, m, heute)) return { absage: nein("erledigt") };
  const q = a.quelle;
  const personDa = (Array.isArray(m.personen) ? m.personen : []).some((p) => istObjekt(p) && gleichId(p.id, q.personId));
  if (entscheidung === "bestaetigen" && !personDa) return { absage: nein("nicht-gefunden") };
  if (entscheidung === "bestaetigen" && typeof q.tag === "string" && monatAbgeschlossen(m, q.tag))
    return { absage: nein("monat-abgeschlossen", { meldung: MONAT_ABGESCHLOSSEN_TEXT }) };
  if (entscheidung === "bestaetigen" && q.tag !== undefined && (typeof q.tag !== "string" || istEntwurfstag(m, q.tag, heute)))
    return { absage: nein("monat-nicht-freigegeben", { meldung: MONAT_NICHT_FREIGEGEBEN_TEXT }) };
  const erledigt = { erledigt: entscheidung === "bestaetigen" ? "bestaetigt" : "verworfen", erledigtAm: am, erledigtVon: ich };
  const geschwister = (n) => istAufgabe(n) && String(n.quelle.nachricht) === String(q.nachricht) && !n.quelle.erledigt;
  let nachrichten = liste.map((n) => (geschwister(n) ? { ...n, gelesen: true, quelle: { ...n.quelle, ...erledigt } } : n));
  const zustellen = [];
  if (entscheidung === "bestaetigen") {
    const nid = `n-bestaetigt-${q.nachricht}`;
    if (!nachrichten.some((n) => istObjekt(n) && String(n.id) === nid)) {
      const v = servermitteilung({ id: nid, personId: q.personId, art: "planGeaendert", titel: q.titel || "Dienstplan geändert",
        text: q.text || "", ziel: "meine", tag: q.tag, quelle: { art: "vorlaeufigBestaetigt", nachricht: q.nachricht, von: ich } });
      nachrichten = [v, ...nachrichten];
      zustellen.push(nid);
    }
  }
  return { mandant: { ...m, nachrichten }, zustellen, ergebnis: erledigt.erledigt };
}
