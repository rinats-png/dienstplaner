/* ==========================================================================
   LOHNFREIGABE — VERFALL WARTENDER VERGABEN (W62, Nacharbeit W59 Nr. 3)

   Eine Vergabe des Einzelrechts, die auf die Betreiberfreigabe wartet (Betrieb mit genau einer Leitung, W59), verfällt
   nach 30 Tagen ohne Freigabe (lohnfreigabe-person.mjs WARTEN_TAGE). Begründung: Die Vergabe beruht auf der Lage bei der
   Vergabe (Rolle, persönlicher Zugang, Zahl der Leitungen) und auf der Aussage der Leitung; nach einem vollen Monat ist
   beides nicht mehr frisch, und ein offener Vorgang soll nicht unbegrenzt in der Betreiberlage stehen. Die Leitung
   verliert nichts: Sie vergibt neu (neue Kennung, neue Prüfung, neue Karenz ab der Freigabe).

   Wirkung sofort und ohne diesen Lauf: einzelrechtStand liefert ab Tag 31 „verfallen“, die Freigabe ist gesperrt (409
   EINZELRECHT_FREIGABE_VERFALLEN), eine neue Vergabe ist möglich. Dieser Lauf (Aufräumtakt in server.mjs) räumt das
   gespeicherte Recht weg, vermerkt „verfallen“ im Verlauf (von: server) und meldet es der Leitung und der Person (nur in
   der App, Art lohnfreigabeRecht). Kein Widerrufbuch-Eintrag nötig: Das Recht hat nie gewirkt, und ein zurückgespieltes
   „ausstehend“ ist nach Zeit weiter verfallen. Dunkel: ohne CENTRIC_LOHN_FREIGABE_PERSON schreibt der Lauf nichts.
   ========================================================================== */
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { FELD, BETREIBER_FELD, VERLAUF, EINZELRECHT_VERLAUF_MAX, WARTEN_TAGE, tagPlus } from "./lohnfreigabe-person.mjs";
import { rechtMeldungen } from "./lohnfreigabe-zugang.mjs";
import { lohnfreigabePersonAn } from "./schalter.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { vertragLaufendFuerHintergrund } from "./vertragsstatus-ablage.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Wartet das gespeicherte Recht der Person seit mindestens 30 Tagen (oder ohne lesbares „seit“)? Rein. */
export function wartendVerfallen(p, heute) {
  const bf = istObjekt(p) && istObjekt(p[FELD]) ? p[FELD][BETREIBER_FELD] : null;
  if (!istObjekt(bf) || bf.status !== "ausstehend") return false;
  const grenze = tagPlus(bf.seit, WARTEN_TAGE);
  return grenze === null || grenze <= heute;
}

/** Ein Betrieb nach dem Verfall (rein): ohne die verfallenen Rechte, mit Verlauf und Meldungen; null, wenn nichts verfällt. */
export function verfallAnwenden(m, jetzt, heute) {
  if (!istObjekt(m) || !Array.isArray(m.personen)) return null;
  const weg = m.personen.filter((p) => wartendVerfallen(p, heute));
  if (!weg.length) return null;
  const am = jetzt.toISOString();
  const ereignisse = weg.map((p) => ({ aktion: "verfallen", person: String(p.id), am, von: "server" }));
  const personen = m.personen.map((p) => {
    if (!weg.includes(p)) return p;
    const { [FELD]: _weg, ...rest } = p; // eslint-disable-line no-unused-vars
    return rest;
  });
  const verlauf = Array.isArray(m[VERLAUF]) ? m[VERLAUF] : [];
  const neu = { ...m, personen, [VERLAUF]: [...verlauf, ...ereignisse].slice(-EINZELRECHT_VERLAUF_MAX) };
  const meldungen = ereignisse.flatMap((e) => rechtMeldungen(neu, e, heute));
  return { mandant: { ...neu, nachrichten: [...(Array.isArray(m.nachrichten) ? m.nachrichten : []), ...meldungen] }, anzahl: weg.length };
}

/**
 * Lauf über alle Räume (Aufräumtakt). @param {any} store @param {{ jetzt?: Date, abbruch?: () => boolean }} [o]
 * @returns {Promise<{ verfallen: number, fehler: number, aus?: true, abgebrochen?: boolean }>}
 */
export async function verfallLauf(store, { jetzt = new Date(), abbruch = () => false } = {}) {
  if (!lohnfreigabePersonAn()) return { verfallen: 0, fehler: 0, aus: true };
  if (abbruch()) return { verfallen: 0, fehler: 0, abgebrochen: true };
  const heute = betriebstag(jetzt);
  let raeume = [];
  try { raeume = (await store.list({ prefix: "kern:" })).blobs.map((b) => b.key.slice("kern:".length)); }
  catch { return { verfallen: 0, fehler: 1 }; }
  let verfallen = 0, fehler = 0, abgebrochen = false;
  for (const raum of raeume) {
    if (abbruch()) { abgebrochen = true; break; }
    try {
      await unterRaumsperre(raum, async () => {
        if (abbruch()) { abgebrochen = true; return; }
        const mit = await bestandLesenStreng(store, raum);
        const liste = mit && mit.bestand && Array.isArray(mit.bestand.mandanten) ? mit.bestand.mandanten : [];
        const laufend = new Set();
        for (const m of liste) {
          if (istObjekt(m) && m.id !== undefined && m.id !== null && await vertragLaufendFuerHintergrund(store, raum, m.id, heute)) {
            laufend.add(m.id);
          }
        }
        let n = 0;
        const mandanten = liste.map((m) => {
          if (!istObjekt(m) || !laufend.has(m.id)) return m;
          const v = verfallAnwenden(m, jetzt, heute);
          if (!v) return m;
          n += v.anzahl;
          return v.mandant;
        });
        if (!n) return;
        if (abbruch()) { abgebrochen = true; return; }
        const erg = await bestandSchreiben(store, raum, { ...mit.bestand, mandanten }, { erwarteterStand: mit.stand, durch: "Verfall Lohnfreigaberecht" });
        if (erg && erg.ok === false) { fehler += 1; return; }
        verfallen += n;
      });
    } catch { fehler += 1; }
  }
  return abgebrochen ? { verfallen, fehler, abgebrochen: true } : { verfallen, fehler };
}
