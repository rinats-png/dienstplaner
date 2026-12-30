/* ==========================================================================
   INTELLIGENCE-OBERFLÄCHE — CLIENT (WP-I17) — UNVERDRAHTETES LEGACY-GERÜST (FB4-15)

   Spricht ausschließlich mit dem eigenen Server unter /ki (CSP connect-src 'self'
   bleibt unverändert). Es gibt im Browser KEINE Anbieteradresse, keinen
   Schlüssel, keinen Modellnamen. Der Server-Weg (/ki, 202 + Auftragskennung +
   Abfrage, Plan I13) existiert nicht und wird nicht eingerichtet; dieses Modul
   hat 0 Aufrufer im Produktcode und bleibt allein für WP-I17-/V4-Tests erhalten
   (abgesichert in pruefungen/intelligence-oberflaeche.test.js).
   Die Pfade sind ein historischer Entwurf (wpI-offene-fragen.md).
   Aktive Wege: /api/erklaerer, /api/ausfallvorschlag, /api/planaenderungen,
   /api/fragendaten, /api/gutachten, /api/governance, /api/nachrichtenwerkstatt,
   /api/hilfe/status, /api/hilfe/frage (siehe server/funktionen/).

   INVARIANTEN
   C1  Jede Anfrage geht an einen Pfad unter /ki — nie an eine absolute Adresse.
   C2  Jede Antwort wird gegen das Antwort-Schema (schemas.mjs) UND gegen die
       Kennzeichnung geprüft: ohne kiGestuetzt/entwurf/nicht veröffentlicht/geprüft
       wird sie nicht als Ergebnis behandelt (Zustand „fehler“).
   C3  Der Client schreibt nichts in console.*; Fakten und Antworten bleiben im Zustand.
   C5  Die Auftragskennung wird gegen ^[A-Za-z0-9_-]{8,64}$ geprüft, bevor sie in einen Pfad kommt.
   C6  Der Bearer-Kopf der Sitzung wird mitgesendet (Einhängepunkt reicht kopf aus src/speicher.js durch); sonst nichts.
   C4  Abfragen sind zeitlich begrenzt (Gesamtfrist 130 s > Deadline 120 s des Servers).
   ========================================================================== */
import { pruefeAntwort } from "../../../server/lib/intelligence/schemas.mjs";

export const KI_BASIS = "/ki";
export const AUFTRAG_ID_MUSTER = /^[A-Za-z0-9_-]{8,64}$/;
export const KI_PFADE = Object.freeze({ anfrage: `${KI_BASIS}/anfrage`, auftrag: (id) => {
  if (typeof id !== "string" || !AUFTRAG_ID_MUSTER.test(id)) throw new Error("kiClient: Auftragskennung ungültig");   // C5: keine Pfadspiele
  return `${KI_BASIS}/auftrag/${id}`;
} });
export const ABFRAGE_FRIST_MS = 130_000;
export const ABFRAGE_TAKT_MS = 1_500;
const FEHLERCODE_MUSTER = /^KI_[A-Z_]{1,40}$/;
const fehlercodeAus = (body) => (body && typeof body.code === "string" && FEHLERCODE_MUSTER.test(body.code) ? body.code : null);

/** Ist das eine Antwort, die als fertiger Entwurf gezeigt werden darf? (C2) */
export function antwortLesen(json) {
  try {
    if (!json || typeof json !== "object" || !pruefeAntwort(json).ok) return { zustand: "fehler", fehlercode: null };
    const k = json.kennzeichnung;
    if (!k || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) return { zustand: "fehler", fehlercode: null };
    if (json.status === "fertig") {
      if (k.geprueft !== true || !json.ergebnis) return { zustand: "fehler", fehlercode: null };
      return { zustand: "fertig", antwort: json };
    }
    if (json.status === "rueckfall") return { zustand: "rueckfall", antwort: json };
    if (json.status === "wartet" || json.status === "laeuft") return { zustand: "laedt", antwort: json };
    return { zustand: "fehler", fehlercode: json.rueckfall ? json.rueckfall.code : null };
  } catch {
    return { zustand: "fehler", fehlercode: null };
  }
}

/**
 * @param {{ fetchFn: (url: string, init?: any) => Promise<{ status: number, json: () => Promise<any> }>,
 *   kopf?: () => Record<string, string>,        // Anmeldekopf wie src/speicher.js (authorization: Bearer …); nur dieser Schlüssel wird übernommen
 *   schlafen?: (ms: number) => Promise<void>, jetzt?: () => number }} o
 */
export function kiClient({ fetchFn, kopf = () => ({}), schlafen = (ms) => new Promise((r) => setTimeout(r, ms)), jetzt = () => Date.now() }) {
  if (typeof fetchFn !== "function") throw new Error("kiClient: fetchFn fehlt");
  const rufen = async (pfad, init) => {
    if (typeof pfad !== "string" || !pfad.startsWith(`${KI_BASIS}/`)) throw new Error("kiClient: Pfad außerhalb von /ki");
    /* C6: die Anfrage trägt den Bearer-Kopf der Sitzung (wie /api/*); übernommen wird ausschließlich "authorization". */
    let k = {};
    try { const roh = kopf() || {}; if (typeof roh.authorization === "string" && /^Bearer [A-Za-z0-9._~+/=-]{8,512}$/.test(roh.authorization)) k = { authorization: roh.authorization }; } catch { k = {}; }
    return fetchFn(pfad, { credentials: "same-origin", ...init, headers: { ...(init && init.headers), ...k } });
  };
  const lesen = async (res) => { try { return await res.json(); } catch { return null; } };

  return Object.freeze({
    /** @returns {Promise<{ zustand: string, antwort?: any, fehlercode?: string|null }>} — wirft nie */
    async anfragen(anfrage) {
      try {
        const ende = jetzt() + ABFRAGE_FRIST_MS;
        const mitFrist = async (pfad, init) => {
          const rest = ende - jetzt();
          if (rest <= 0) return { abgelaufen: true };
          const ac = typeof AbortController === "function" ? new AbortController() : null;
          let timer = null;
          try {
            const frist = new Promise((resolve) => {
              timer = setTimeout(() => {
                if (ac) ac.abort();
                resolve({ abgelaufen: true });
              }, rest);
            });
            const anfrageInit = ac ? { ...init, signal: ac.signal } : init;
            return await Promise.race([
              (async () => {
                const res = await rufen(pfad, anfrageInit);
                const body = await lesen(res);
                return { abgelaufen: false, res, body };
              })().catch(() => ({ abgelaufen: false, fehler: true })),
              frist,
            ]);
          } finally {
            if (timer !== null) clearTimeout(timer);
          }
        };

        let ergebnis = await mitFrist(KI_PFADE.anfrage, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(anfrage) });
        if (ergebnis.abgelaufen || ergebnis.fehler || !ergebnis.res || typeof ergebnis.res !== "object") return { zustand: "fehler", fehlercode: null };
        let { res, body } = ergebnis;
        if (!Number.isFinite(res.status)) return { zustand: "fehler", fehlercode: null };
        if (res.status >= 400) return { zustand: "fehler", fehlercode: fehlercodeAus(body) };
        if (res.status < 200 || res.status >= 300) return { zustand: "fehler", fehlercode: null };
        let ersteId = null;
        for (;;) {
          const l = antwortLesen(body);
          if (l.zustand !== "laedt") return l;
          const id = body && body.auftragId;
          if (typeof id !== "string") return { zustand: "fehler", fehlercode: null };
          if (ersteId === null) ersteId = id;
          else if (id !== ersteId) return { zustand: "fehler", fehlercode: null };
          const rest = ende - jetzt();
          if (rest <= 0) return { zustand: "fehler", fehlercode: null };
          await schlafen(Math.min(ABFRAGE_TAKT_MS, rest));
          if (jetzt() >= ende) return { zustand: "fehler", fehlercode: null };
          ergebnis = await mitFrist(KI_PFADE.auftrag(id), { method: "GET" });
          if (ergebnis.abgelaufen || ergebnis.fehler || !ergebnis.res || typeof ergebnis.res !== "object") return { zustand: "fehler", fehlercode: null };
          ({ res, body } = ergebnis);
          if (!Number.isFinite(res.status)) return { zustand: "fehler", fehlercode: null };
          if (res.status >= 400) return { zustand: "fehler", fehlercode: fehlercodeAus(body) };
          if (res.status < 200 || res.status >= 300) return { zustand: "fehler", fehlercode: null };
        }
      } catch {
        return { zustand: "fehler", fehlercode: null };
      }
    },
  });
}
