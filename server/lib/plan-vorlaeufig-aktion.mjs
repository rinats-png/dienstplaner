/* POST /api/plan-mitteilung-bestaetigen (E-13): Ablage zu plan-vorlaeufig.mjs. Eigene Datei, damit rechte.mjs die
   reinen Funktionen ohne Kreis laden kann; die P18-Aktion (plan-veroeffentlichen.mjs) lädt sie nicht (I-5). */
import { aufgabeEntscheiden, nein } from "./plan-vorlaeufig.mjs";
import { laufenderTag } from "./planfreigabe.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { personDerSitzung } from "./platzhalter.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** Der eigene Betrieb der Sitzung (wie eigenerBetrieb in plan-veroeffentlichen.mjs, ohne die P18-Aktion zu laden). */
function eigenerBetrieb(mit, sitzung) {
  const roh = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
  return istObjekt(roh) && (sitzung.mandantId === undefined || sitzung.mandantId === null || String(roh.id) === String(sitzung.mandantId)) ? roh : null;
}

/**
 * Die Aktion hinter POST /api/plan-mitteilung-bestaetigen (Ablage unter der Raumsperre).
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date, darfFreigeben: (r: any) => boolean }} a
 * @returns {Promise<{ status: number, daten: any, ausgang: string, spur: string, zustellen?: string[] }>}
 */
export async function aufgabeEntscheidenAktion({ store, sitzung, rumpf, jetzt, darfFreigeben }) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `Vorläufige Mitteilung · Rolle ${rolle} · ${e.daten.code}` });
  if (!istObjekt(sitzung) || sitzung.demo === true || sitzung.nurSicherung === true || sitzung.intelligence === true)
    return ab(nein("keine-berechtigung"));
  if (!darfFreigeben(sitzung.rolle)) return ab(nein("keine-berechtigung"));
  /* B-3 Nachtrag (Opus-Nachprüfung W57): die Bestätigung macht die verbindliche Mitteilung (Klasse „Veröffentlichen“) —
     nur aus einer personengebundenen Sitzung. Platzhalter oder ohne Person: 403, bevor der Bestand gelesen wird. */
  const ich = personDerSitzung(sitzung);
  if (ich === null) return ab(nein("keine-berechtigung"));
  if (!istObjekt(rumpf) || !Object.keys(rumpf).every((k) => k === "id" || k === "entscheidung")) return ab(nein("anfrage-ungueltig"));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    if (!m) return ab(nein("nicht-gefunden"));
    const e = aufgabeEntscheiden(m, { id: rumpf.id, entscheidung: rumpf.entscheidung, ich, rolle: sitzung.rolle, darfFreigeben,
      heute: laufenderTag(jetzt), am: jetzt.toISOString() });
    if (e.absage) return ab(e.absage);
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? e.mandant : x)) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
    try {
      const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "Vorläufige Mitteilung" });
      if (!erg.ok) return ab(nein("konflikt"));
    } catch {
      return ab(nein("schreiben-fehlgeschlagen"));
    }
    return { status: 200, ausgang: "erfolg", spur: `Vorläufige Mitteilung · Rolle ${rolle} · ${e.ergebnis}`,
      daten: { ok: true, ergebnis: e.ergebnis, mitteilungen: e.zustellen.length }, zustellen: e.zustellen };
  });
}
