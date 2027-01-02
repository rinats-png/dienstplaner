/* ==========================================================================
   ÜBERWACHUNG DER ÖFFENTLICHEN REGISTRIERUNG (W6f)

   Nur Zahlen je UTC-Tag, keine Kennung, keine Adresse:
     - Registrierungen nach Ausgang (erfolg, gebremst = 429, fehler) und
       Bestätigungen (verifizieren) aus dem Protokoll (Ablage „centric-spur“,
       ein Eintrag je Vorgang, schutz.mjs protokoll);
     - Konto-Testbetriebe des Tages aus dem Tageszähler (provisionierung.mjs)
       gegen die geltende Grenze, und wie oft die Grenze abgewiesen hat.

   Warnungen über festen Schwellen (unten). Der tägliche Lauf (aufraeumen.mjs)
   rechnet den Vortag, legt ihn in seinen Vermerk und schreibt bei einer
   Warnung eine Zeile „registrierung/warnung“ ins Protokoll — sichtbar in der
   Betreiber-Lage (/lage) und mit werkzeug/registrierung-bereit.mjs --lage.
   Keine externen Dienste.
   ========================================================================== */
import { kontoTestbetriebeJeTag, testbetriebeTagSchluessel } from "./provisionierung.mjs";
import { getStore } from "./ablage.mjs";
import { protokoll } from "./schutz.mjs";

/** Ab so vielen gebremsten Registrierungen (429) an einem Tag: Warnung (Durchprobieren, Postfach-Angriff). */
export const WARN_GEBREMST_JE_TAG = 25;
/** Ab so vielen Registrierungsfehlern (Versand, Ablage) an einem Tag: Warnung (Mailweg prüfen). */
export const WARN_FEHLER_JE_TAG = 5;
/** Ab diesem Anteil der Tagesgrenze der Konto-Testbetriebe: Warnung „nahe“. */
export const WARN_ANTEIL_TESTBETRIEBE = 0.8;
/** Deckel je Tag und Art beim Zählen — ein Ansturm soll die Zählung nicht sprengen. */
export const ZAEHL_DECKEL = 20000;

async function zaehlen(spur, tag, art, feld) {
  const aus = { gedeckelt: false };
  const { blobs } = await spur.list({ prefix: `${tag}/${art}/` });
  if (blobs.length > ZAEHL_DECKEL) aus.gedeckelt = true;
  for (const b of blobs.slice(0, ZAEHL_DECKEL)) {
    const z = await spur.get(b.key, { type: "json" }).catch(() => null);
    if (!z) continue;
    const k = feld(z);
    if (k) aus[k] = (aus[k] || 0) + 1;
  }
  return aus;
}

/**
 * Die Zahlen eines Tages.
 * @param {any} store Ablage „centric“
 * @param {any} spur  Ablage „centric-spur“ (null: die übliche)
 * @param {{tag: string, env?: Record<string, string|undefined>}} o
 */
export async function registrierungLage(store, spur, { tag, env = process.env }) {
  spur = spur || getStore({ name: "centric-spur" });
  const nachAusgang = (z) => (["erfolg", "gebremst", "fehler", "abgewiesen"].includes(z.ausgang) ? z.ausgang : null);
  const r = await zaehlen(spur, tag, "registrierung", nachAusgang);
  const v = await zaehlen(spur, tag, "verifizieren", (z) => (String(z.ausgang || "").startsWith("erfolg") ? "erfolg" : nachAusgang(z)));
  const st = await zaehlen(spur, tag, "starten",
    (z) => (z.ausgang === "abgewiesen" && /^Konto-Testbetrieb: tagesgrenze$/.test(String(z.zusatz || "")) ? "tagesgrenze" : null));
  const zaehler = await store.get(testbetriebeTagSchluessel(tag), { type: "json" });
  const angelegt = zaehler && Number.isInteger(zaehler.n) && zaehler.n >= 0 ? zaehler.n : 0;
  const grenze = kontoTestbetriebeJeTag(env);
  const lage = {
    tag,
    registrierung: { erfolg: r.erfolg || 0, gebremst: r.gebremst || 0, fehler: r.fehler || 0 },
    verifizieren: { erfolg: v.erfolg || 0, gebremst: v.gebremst || 0, abgewiesen: v.abgewiesen || 0 },
    testbetriebe: { angelegt, grenze, tagesgrenzeAbgewiesen: st.tagesgrenze || 0 },
    gedeckelt: !!(r.gedeckelt || v.gedeckelt || st.gedeckelt),
    warnungen: /** @type {string[]} */ ([]),
  };
  if (grenze > 0 && angelegt >= grenze) lage.warnungen.push("testbetriebe-grenze-erreicht");
  else if (grenze > 0 && angelegt >= Math.ceil(grenze * WARN_ANTEIL_TESTBETRIEBE)) lage.warnungen.push("testbetriebe-nahe-grenze");
  if (lage.registrierung.gebremst >= WARN_GEBREMST_JE_TAG) lage.warnungen.push("registrierung-viele-gebremst");
  if (lage.registrierung.fehler >= WARN_FEHLER_JE_TAG) lage.warnungen.push("registrierung-fehler");
  return lage;
}

/** Eine Zeile, nur Zahlen. */
export function lageText(l) {
  return `${l.tag}: Registrierungen ${l.registrierung.erfolg} ok, ${l.registrierung.gebremst} gebremst (429), `
    + `${l.registrierung.fehler} Fehler · Bestätigt ${l.verifizieren.erfolg} · Konto-Testbetriebe `
    + `${l.testbetriebe.angelegt}/${l.testbetriebe.grenze}, an der Grenze abgewiesen ${l.testbetriebe.tagesgrenzeAbgewiesen}`
    + `${l.gedeckelt ? " (gezählt bis zum Deckel)" : ""}${l.warnungen.length ? ` · WARNUNG ${l.warnungen.join(", ")}` : ""}`;
}

/**
 * Für den täglichen Lauf (aufraeumen.mjs): die Zahlen des Vortags (UTC); bei einer Warnung eine Protokollzeile
 * „registrierung/warnung“ mit nur diesen Zahlen — sie erscheint in der Betreiber-Lage (/lage).
 * @param {any} store
 * @param {number} t  Zeitpunkt des Laufs (ms)
 */
export async function registrierungVortag(store, t) {
  const l = await registrierungLage(store, null, { tag: new Date(t - 86400000).toISOString().slice(0, 10) });
  if (l.warnungen.length) await protokoll("registrierung", "system", "warnung", lageText(l));
  return l;
}
