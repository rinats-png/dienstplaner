/* ==========================================================================
   DEMO-REGISTRIERUNG — Grenzen und Vorbedingungen (Betreiberauftrag 18.12.2026, Paket B1)

   Gilt nur, solange der vorläufige Demo-Stand wirksam ist (einwilligung.mjs, CENTRIC_DEMO_REGISTRIERUNG=true ohne
   freigegebenen Rechtstextstand). Zusätzlich zu den vorhandenen Bremsen (je Herkunft 5 je Stunde, je Adresse 5 je Stunde,
   insgesamt 60 je Stunde; registrierung.mjs, schutz.mjs) und zur Tagesgrenze der Testbetriebe (50 je Tag, provisionierung.mjs):

   1. Honigtopf und Zeitmarke wie beim Kontaktformular (Marke aus GET /api/registrierung/angebot, eigener Zweck):
      ein verstecktes Feld füllt nur ein Automat; die Marke gilt frühestens 3 Sekunden und höchstens 2 Stunden nach der
      Ausgabe und genau einmal.
   2. Ein Mailweg muss da sein. Ohne ihn kann niemand die Adresse bestätigen; die Registrierung würde Konten und Links
      hinterlassen, die niemand einlösen kann, und die Seite würde Zustellung vortäuschen. Also sagt sie ehrlich nein.
      (Eine interne Vorschau des Bestätigungslinks gibt es bewusst nicht: Wer den Link kennt, übernimmt das Konto.)
   3. Eine Tagesgrenze für Demo-Registrierungen insgesamt (DEMO_REGISTRIERUNGEN_JE_TAG, UTC-Tag): jede angenommene
      Registrierung schickt eine Mail an eine fremde Adresse; die Grenze deckelt, was ein verteilter Ansturm daraus macht.
      Fail-closed: Ist der Zähler nicht les- oder schreibbar, geht keine Mail hinaus.
   ========================================================================== */
import { unterRaumsperre } from "./raumsperre.mjs";
import { mailwegBereit } from "./registrierung-bereit.mjs";
import { pruefLinkErlaubt } from "./post.mjs";
import { istDemoStand } from "./einwilligung.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "./regelregister.mjs";

/** Aufbewahrungsfrist individuell erzeugter Demodaten in Tagen (B-08 / Beschluss Nr. 83, rechtliches/datenschutz.md § 6). */
export const DEMO_AUFBEWAHRUNG_TAGE = 14;

/** Höchstzahl angenommener Demo-Registrierungen je UTC-Tag, insgesamt. */
export const DEMO_REGISTRIERUNGEN_JE_TAG = 200;
/** Eigener Schlüsselzweck der Zeitmarke (lib/kontakt.mjs): Eine Marke des Kontaktformulars gilt hier nicht. */
export const DEMO_MARKE_ZWECK = "demo-registrierung-marke";
const SPERRE = "@demo-registrierung";
const SCHLUESSEL = "demo-registrierung-tag";

/**
 * Darf eine automatische Löschung individuell erzeugter Demodaten erfolgen?
 * Fail-closed streng an LOESCHWIRKUNG_FREIGEGEBEN gekoppelt (Vorgabe: false → nur Vorschau).
 */
export const demoLoeschungFreigegeben = () => /** @type {boolean} */ (LOESCHWIRKUNG_FREIGEGEBEN) === true;

/** Ist der Raumname ein geteilter/geseedeter Demoraum (`demo-…`)? Diese dürfen niemals automatisch gelöscht werden. */
export const istGeteilterDemoraum = (raum) => typeof raum === "string" && /^demo-/i.test(raum);

/**
 * Prüft streng (fail-closed), ob ein Eintrag der serverseitigen Nachfassliste `selbststarts`
 * eindeutig einer individuell erzeugten Demo-Registrierung gehört.
 * Widersprüchliche Angaben (z. B. `demo: true` mit Nicht-Demo-Rechtstextstand) geben `false` zurück.
 * @param {any} eintrag
 * @returns {boolean}
 */
export function istIndividuelleDemoRegistrierung(eintrag) {
  if (!eintrag || typeof eintrag !== "object" || Array.isArray(eintrag)) return false;
  const raum = eintrag.raum;
  if (typeof raum !== "string" || !raum.startsWith("t-") || istGeteilterDemoraum(raum)) return false;
  if (eintrag.einwilligung !== undefined && eintrag.einwilligung !== null
    && (typeof eintrag.einwilligung !== "object" || Array.isArray(eintrag.einwilligung))) return false;
  const stand = eintrag.einwilligung && typeof eintrag.einwilligung === "object" ? eintrag.einwilligung.stand : undefined;
  if (typeof stand === "string" && stand !== "" && !istDemoStand(stand)) return false;
  return eintrag.demo === true || (typeof stand === "string" && istDemoStand(stand));
}

/** Kann eine Bestätigungsmail wirklich zugestellt werden (Mailweg eingerichtet) — oder ist es ein Prüflauf ohne Produktion? */
export const demoMailwegBereit = (env = process.env) => mailwegBereit(env) || pruefLinkErlaubt();

/**
 * Nimmt einen Platz der Tagesgrenze. Gezählt wird jede Registrierung, die bis hier alle Prüfungen bestanden hat.
 * @param {any} store  Ablage „centric“
 * @param {{jetzt?: number}} [o]
 * @returns {Promise<{ok: true, n: number}|{ok: false, grund: "tagesgrenze"|"nicht-pruefbar"}>}
 */
export async function demoTagesplatz(store, { jetzt = Date.now() } = {}) {
  const tag = new Date(jetzt).toISOString().slice(0, 10);
  try {
    return await unterRaumsperre(SPERRE, async () => {
      const z = await store.get(SCHLUESSEL, { type: "json" });
      /* Fail-closed: Ein beschädigter Zähler setzt nie still auf 0 zurück (nur fehlend oder Vortag beginnt bei 0). */
      if (z !== null && z !== undefined && (typeof z !== "object" || Array.isArray(z)
        || typeof z.tag !== "string" || !Number.isSafeInteger(z.n) || z.n < 0))
        return { ok: false, grund: "nicht-pruefbar" };
      const n = z && z.tag === tag ? z.n : 0;
      if (n >= DEMO_REGISTRIERUNGEN_JE_TAG) return { ok: false, grund: "tagesgrenze" };
      await store.setJSON(SCHLUESSEL, { tag, n: n + 1 });
      return { ok: true, n: n + 1 };
    });
  } catch { return { ok: false, grund: "nicht-pruefbar" }; }
}

/** Gibt einen Platz zurück, wenn die Registrierung danach doch nicht angenommen wurde (Eingabefehler). */
export async function demoTagesplatzZurueck(store, { jetzt = Date.now() } = {}) {
  const tag = new Date(jetzt).toISOString().slice(0, 10);
  try {
    await unterRaumsperre(SPERRE, async () => {
      const z = await store.get(SCHLUESSEL, { type: "json" });
      if (z && z.tag === tag && Number.isInteger(z.n) && z.n > 0) await store.setJSON(SCHLUESSEL, { tag, n: z.n - 1 });
    });
  } catch { /* der Zähler bleibt höher: sicher */ }
}
