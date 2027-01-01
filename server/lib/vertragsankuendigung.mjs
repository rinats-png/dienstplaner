/* ==========================================================================
   ANKÜNDIGUNGEN (Betreiberbeschlüsse 11.12.2026 Nr. 69 Preisänderung und Nr. 73 Unterauftragsverarbeiter) — BIBLIOTHEK,
   dunkel, nur Vorbereitung und Anzeige

   Nr. 69: mindestens 90 Tage vorher, Erinnerungen 90/60/30/7 Tage, keine Erhöhung innerhalb einer bezahlten Jahreslaufzeit,
   Sonderkündigung vor dem Inkrafttreten. Nr. 73: 28/14/3 Tage vorher mit den verlangten Angaben.
   Dieses Modul rechnet nur Tage: Es versendet nichts, ändert keinen Preis und keine Preisversion, kündigt und sperrt nichts.
   Die Preisanpassungsklausel ist rechtlich ungeprüft. Rein: keine Ablage, keine Uhr, keine Beträge.
   ========================================================================== */
import { laufzeitAm } from "./vertragslaufzeit.mjs";

export const PREIS_STUFEN = Object.freeze([90, 60, 30, 7]);
export const UNTERAUFTRAG_STUFEN = Object.freeze([28, 14, 3]);
export const PREIS_HINWEIS = "Ungeprüfter Entwurf: Die Preisanpassungsklausel ist rechtlich zu prüfen. Keine Preisänderung ist angekündigt; es wird nichts geändert, versendet oder gekündigt.";
export const UNTERAUFTRAG_HINWEIS = "Versand nur bei dokumentierter Rechtsfreigabe und ausdrücklicher Vertragszuordnung. Einsprüche über den angegebenen Weg persönlich klären.";
/** Angaben, die eine Ankündigung nach Nr. 73 braucht. */
export const UNTERAUFTRAG_ANGABEN = Object.freeze(["dienstleister", "zweck", "verarbeitung", "speicherregion", "datenschutzgrundlage", "einspruch"]);
/** Vom Betreiber freigegebene Ankündigungen `{ kennung, angekuendigtAm, geplantAm, …UNTERAUFTRAG_ANGABEN }`; nur im Code, heute keine. */
export const UNTERAUFTRAG_ANKUENDIGUNGEN = Object.freeze([]);

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const plus = (tag, tage) => new Date(Date.parse(`${tag}T00:00:00Z`) + tage * 86400000).toISOString().slice(0, 10);
const stufen = (liste, wirksamAm, heute) => liste.map((tageVorher) => {
  const datum = plus(wirksamAm, -tageVorher);
  return { tageVorher, datum, erreicht: heute >= datum };
});

/**
 * Was gälte, wenn am Tag `heute` eine Preiserhöhung angekündigt würde. `jahresAb`: Beginn der vereinbarten
 * Jahresvorauszahlung oder null. Ungültige Angaben: null (nichts gerechnet).
 * @param {{heute: string, jahresAb?: string|null}} a
 */
export function preisankuendigungVorschau(a) {
  if (!a || !tagGueltig(a.heute)) return null;
  const jahresAb = a.jahresAb ?? null;
  let jahresEnde = null;
  if (jahresAb !== null) {
    const j = laufzeitAm({ vertragsbeginn: jahresAb, jahresAb }, jahresAb);
    if (!j) return null;
    jahresEnde = j.bis;
  }
  const nachVorlauf = plus(a.heute, PREIS_STUFEN[0]);
  /* Auch ein noch nicht begonnenes Vorausjahr sperrt bis zu seinem Ende: Die Erhöhung wirkte sonst in das bezahlte Jahr hinein. */
  const gebunden = jahresEnde !== null && jahresEnde >= nachVorlauf;
  const fruehestensAb = gebunden ? plus(jahresEnde, 1) : nachVorlauf;
  return { fruehestensAb, bezahltBis: gebunden ? jahresEnde : null, sonderkuendigungBis: plus(fruehestensAb, -1),
    stufen: stufen(PREIS_STUFEN, fruehestensAb, a.heute), hinweis: PREIS_HINWEIS };
}

/**
 * Ankündigungen neuer oder geänderter Unterauftragsverarbeiter zum Stichtag. `vollstaendig` nur mit allen Angaben und
 * mindestens 28 Tagen Vorlauf. Ungültige Daten: keine Termine.
 * @param {readonly any[]} liste @param {string} heute
 * @returns {Array<Record<string, any> & { fehlt: string[], vorlaufEingehalten: boolean, vollstaendig: boolean, stufen: Array<{ tageVorher: number, datum: string, erreicht: boolean }> }>}
 */
export function unterauftragAnkuendigungen(liste, heute) {
  return liste.map((e) => {
    const fehlt = UNTERAUFTRAG_ANGABEN.filter((k) => !(typeof e[k] === "string" && e[k].trim()));
    const daten = tagGueltig(e.angekuendigtAm) && tagGueltig(e.geplantAm) && tagGueltig(heute);
    const vorlauf = daten && e.angekuendigtAm <= plus(e.geplantAm, -UNTERAUFTRAG_STUFEN[0]);
    // Vertragsbindungen und Freigabeakten gehören nicht in die Übersicht.
    const anzeige = Object.fromEntries(["kennung", "angekuendigtAm", "geplantAm", ...UNTERAUFTRAG_ANGABEN].map(k => [k, e[k]]));
    return { ...anzeige, fehlt, vorlaufEingehalten: vorlauf, vollstaendig: vorlauf && !fehlt.length,
      stufen: daten ? stufen(UNTERAUFTRAG_STUFEN, e.geplantAm, heute) : [] };
  });
}

/** OP-09. Der Drei-Monats-Termin ist nur eine Planungshilfe, keine neue Frist. */
export function preisTermine(heute, jahresAb, wirksamAm) {
  const basis = preisankuendigungVorschau({ heute, jahresAb });
  if (!basis) return null;
  const [jahr, monat, tag] = heute.split("-").map(Number);
  const ende = new Date(Date.UTC(jahr, monat + 3, 0)).getUTCDate();
  const dreiMonate = new Date(Date.UTC(jahr, monat + 2, Math.min(tag, ende))).toISOString().slice(0, 10);
  const vorschlag = dreiMonate > basis.fruehestensAb ? dreiMonate : basis.fruehestensAb;
  const ziel = wirksamAm ?? vorschlag;
  if (!tagGueltig(ziel) || ziel < basis.fruehestensAb) return null;
  return { vorschlag, fruehestensAb: basis.fruehestensAb, sonderkuendigungBis: plus(ziel, -1),
    kunde: stufen(PREIS_STUFEN.slice(1), ziel, heute), betreiber: stufen([14, 7], ziel, heute) };
}
