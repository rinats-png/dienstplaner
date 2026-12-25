/* ==========================================================================
   B3-2 — LESEANSICHT UND ASSISTENT FÜR DIE LEITUNG (Betreiberentscheidung 04.12.2026 11:00 Nr. 4; P18-SCHNITT B-3)

   Welche gemeinsam nutzbaren Zugangscodes hat der EIGENE Betrieb noch (ohne Person oder mit Platzhalterperson aus dem
   Selbststart), seit wann, und wo steht die Übergangsfrist (Tag, fällig ab Tag 61; b3-uebergang.mjs)?

   Nur lesend. Kein Code, keine Prüfsumme — nur die gekürzte Kennung (letzte acht Zeichen des gepfefferten Schlüssels;
   bei Altcodes unter ungesalzenem SHA-256 keine, W62), mit der die Leitung über den
   bestehenden Weg POST /api/zugang-sperren { kennung } bewusst selbst sperrt; derselbe Weg prüft dort erneut den eigenen
   Betrieb. Keine automatische Sperrung oder Veränderung: Diese Datei schreibt nichts.
   Gezählt wird wie in der Inventur (zugangsinventur.mjs): nicht Demo, Sicherung, Betreiber, gesperrt, abgelaufen,
   offene Erstanmeldecodes; Zugehörigkeit zum Betrieb wie in /api/zugang-sperren: nur Zugänge, die nach der Regel der
   Anmeldung noch binden (gebundeneKonten, W243); dann Kennung bzw. beim eindeutigen Altcode die Stelle 0.
   ========================================================================== */
import { erstanmeldefristVersaeumt } from "./codes.mjs";
import { platzhalterZugang } from "./zugangsinventur.mjs";
import { erstleitungOffen } from "./erstleitung.mjs";
import { uebergangTag, UEBERGANG_TAGE } from "./b3-uebergang.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { codeBindung } from "./erstbefuellung.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ohnePerson = (p) => p === null || p === undefined || (typeof p === "string" && p.trim() === "");
const TAG = /^\d{4}-\d{2}-\d{2}/;

/** W243: Nur Zugänge, die nach der Regel der Anmeldung (codeBindung) noch zu einem Betrieb gehören — ohne Kennung allein
 *  bei genau einem Betrieb an Stelle 0 und unveränderter Betriebsliste, mit Kennung nur, wenn der Betrieb seit der Bindung
 *  nicht entfernt wurde und die Kennung eindeutig ist. Jeder Verwaltungsweg der Leitung filtert hiermit VOR dem
 *  Betriebsvergleich; Betreiber und Verwalter sehen und sperren weiterhin alles.
 *  @param {Record<string, any>} konten @param {any} bestand @returns {Record<string, any>} */
export function gebundeneKonten(konten, bestand) {
  return Object.fromEntries(Object.entries(istObjekt(konten) ? konten : {})
    .filter(([, k]) => istObjekt(k) && codeBindung(bestand, k).ok));
}

/** Gehört der Zugang zu diesem Betrieb (wie /api/zugang-sperren; Konten vorher durch gebundeneKonten)? @param {any} k @param {string} raum @param {{ betrieb: any, index: number }} ort */
export function imBetrieb(k, raum, ort) {
  if (!istObjekt(k) || k.bestand !== raum || k.rolle === "betreiber" || !ort || !istObjekt(ort.betrieb)) return false;
  if (k.mandantId) return k.mandantId === ort.betrieb.id;
  return Number(k.betrieb ?? 0) === ort.index;
}

/** Ein gemeinsam nutzbarer, heute wirksamer Code? @param {any} k @param {number} jetztMs */
export function gemeinsamerCode(k, jetztMs) {
  if (!istObjekt(k) || k.demo === true || k.nurSicherung || k.gesperrt) return false;
  if (k.laeuftAb && !(new Date(k.laeuftAb).getTime() >= jetztMs)) return false;
  if (erstleitungOffen(k, jetztMs) || erstanmeldefristVersaeumt(k, jetztMs)) return false;
  return ohnePerson(k.person) || platzhalterZugang(k);
}

/**
 * Leseansicht für die Leitung. Rein.
 * @param {Record<string, any>} konten Prüfsumme → Zugang (alleKonten)
 * @param {string} raum @param {{ betrieb: any, index: number }} ort eigener Betrieb (sicherungen.mjs eigenerBetrieb)
 * @param {number} jetztMs
 */
export function gemeinsameZugaenge(konten, raum, ort, jetztMs) {
  const codes = Object.entries(istObjekt(konten) ? konten : {})
    .filter(([, k]) => imBetrieb(k, raum, ort) && gemeinsamerCode(k, jetztMs))
    .map(([h, k]) => ({
      /* W62 (Nacharbeit B3-2): Altcodes, die noch unter dem ungesalzenen SHA-256 liegen (nicht umgeschlüsselt, codes.mjs),
         zeigen keine Hash-Ziffern — nur „älterer Code“. Sperren dann über den Betreiber (raumweit) oder den Code selbst. */
      ...(String(h).startsWith("p1:") ? { kennung: String(h).slice(-8) } : { kennung: null, aelter: true }),
      rolle: typeof k.rolle === "string" ? k.rolle : null,
      art: ohnePerson(k.person) ? "ohnePerson" : "platzhalter",
      ...(ohnePerson(k.person) ? {} : { person: String(k.person) }),
      seit: typeof k.angelegt === "string" && TAG.test(k.angelegt) ? betriebstag(new Date(k.angelegt)) : null,
    }))
    .sort((a, b) => String(a.seit || "").localeCompare(String(b.seit || "")) || String(a.kennung || "").localeCompare(String(b.kennung || "")));
  const tag = uebergangTag(ort && ort.betrieb, jetztMs);
  let uebergang = null;
  if (tag !== null) {
    /* Tag 61 als Kalendertag (Europe/Berlin): heute plus die restlichen Tage, ohne Uhrzeit gerechnet (sommerzeitfest). */
    const h = betriebstag(new Date(jetztMs));
    const ab = new Date(Date.UTC(Number(h.slice(0, 4)), Number(h.slice(5, 7)) - 1, Number(h.slice(8, 10)) + UEBERGANG_TAGE + 1 - tag))
      .toISOString().slice(0, 10);
    uebergang = { tag, frist: UEBERGANG_TAGE, faellig: tag > UEBERGANG_TAGE, faelligAb: ab };
  }
  return { codes, uebergang };
}
