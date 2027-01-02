/* ==========================================================================
   BETRIEBSLAGE FÜR DIE BETREIBERKONSOLE — Sicherungsstatus und Protokoll-Einsicht

   Zwei reine Hilfen für GET /lage (server/funktionen/lage.mjs), nur für den Betreiber:

   1. betriebZustand: der Zustand der Überwachung (lib/gesund.mjs) in der Form, die die Konsole zeigt — je Prüfung
      die Stufe und ausdrücklich freigegebene Zahlen (Alter der letzten Sicherung in Stunden, freier Platz). Nie ein
      Wert aus der Umgebung, kein Pfad, keine Kennung, kein Zugangscode; Texte nur von drei Prüfungen mit festen
      Meldungen (sicherung, loeschlauf, platz) und gekürzt.
   2. protokollAuswahl: die Zeilen des Betriebsprotokolls (Spur) für die Einsicht — gefiltert nach Art und Ausgang
      VOR der Kürzung auf die Höchstzahl, damit eine seltene Art nicht hinter häufigen verschwindet. Personenbezug
      entfernt spurFuerBetreiber bereits vor dem Aufruf; hier wird zusätzlich auf die anzeigbaren Felder reduziert
      (Zeit, Art, Ausgang, Rolle, Weg, Zusatz, gekürzte Kennung) — keine Herkunft, keine Betriebskennung.

   Rein: keine Ablage, kein Versand.
   ========================================================================== */

const ZAHL_FELDER = ["alterStunden", "freiMb", "freiProzent", "fehler", "haengend"];
const TEXT_ERLAUBT = new Set(["sicherung", "loeschlauf", "platz"]);
const STUFEN = new Set(["ok", "warnung", "kritisch"]);

/** Höchstzahl der Zeilen je Antwort (Vorgabe 100, mehr nur auf ausdrücklichen Wunsch bis 200). */
export const PROTOKOLL_VORGABE = 100;
export const PROTOKOLL_HOECHST = 200;

/**
 * @param {any} ergebnis  Ergebnis von zustand() (lib/gesund.mjs): { stufe, pruefungen: { name: { stufe, … } }, zeit }
 * @returns {{ stufe: string, zeit: string|null, pruefungen: Array<Record<string, any>> }|null}
 */
export function betriebZustand(ergebnis) {
  if (!ergebnis || typeof ergebnis !== "object" || !ergebnis.pruefungen || typeof ergebnis.pruefungen !== "object") return null;
  const liste = [];
  for (const [kennung, p] of Object.entries(ergebnis.pruefungen)) {
    if (!p || typeof p !== "object" || !/^[a-z]{2,30}$/.test(kennung)) continue;
    const z = { kennung, stufe: STUFEN.has(p.stufe) ? p.stufe : "warnung" };
    for (const f of ZAHL_FELDER) if (typeof p[f] === "number" && Number.isFinite(p[f])) z[f] = p[f];
    if (TEXT_ERLAUBT.has(kennung) && typeof p.text === "string") z.text = p.text.slice(0, 120);
    liste.push(z);
  }
  return { stufe: STUFEN.has(ergebnis.stufe) ? ergebnis.stufe : "warnung",
    zeit: typeof ergebnis.zeit === "string" ? ergebnis.zeit : null, pruefungen: liste };
}

/** Ein erlaubter Filterwert: kurz, nur Kleinbuchstaben, Ziffern, Bindestrich, Punkt zwischen Segmenten (z. B. f7b.hochgeladen); sonst null (= kein Filter). */
export const filterWert = (w) => (typeof w === "string" && w.length <= 30 && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(w) ? w : null);

/** Die gewünschte Höchstzahl, begrenzt auf 1 … PROTOKOLL_HOECHST (ungültig: Vorgabe). */
export function protokollMenge(w) {
  const n = Math.floor(Number(w));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, PROTOKOLL_HOECHST) : PROTOKOLL_VORGABE;
}

/**
 * @param {Array<any>} zeilen  Spur, neueste zuerst, bereits durch spurFuerBetreiber geschickt
 * @param {{ art?: string|null, ausgang?: string|null, max?: number }} [o]
 * @returns {{ treffer: number, zeilen: Array<Record<string, string>> }}
 */
export function protokollAuswahl(zeilen, { art = null, ausgang = null, max = PROTOKOLL_VORGABE } = {}) {
  const gefiltert = (Array.isArray(zeilen) ? zeilen : [])
    .filter((z) => z && typeof z === "object" && (!art || z.art === art) && (!ausgang || z.ausgang === ausgang));
  const text = (w, n) => (typeof w === "string" || typeof w === "number" ? String(w).slice(0, n) : undefined);
  return {
    treffer: gefiltert.length,
    zeilen: gefiltert.slice(0, Math.min(Math.max(1, max), PROTOKOLL_HOECHST)).map((z) => {
      const r = { zeit: text(z.zeit, 30), art: text(z.art, 30), ausgang: text(z.ausgang, 30), rolle: text(z.rolle, 30),
        weg: text(z.weg, 60), zusatz: text(z.zusatz, 300), kennung: text(z.kennung, 8) };
      return Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== ""));
    }),
  };
}
