/* ==========================================================================
   GRENZEN DES STUNDENKONTOS: WARNSCHWELLE UND HARTE GRENZE
   (Betreiberentscheidung 15.12.2026)

   Die EINE Stelle, die sagt, welche Grenzen ein Betrieb für das Stundenkonto
   hinterlegt hat und wie ein Kontostand dazu steht. Planer (Mehrarbeit),
   Zeitkonten, Kontoblatt, Personalakte, Lagebild, Abrechnungsdaten und die
   Hinweise lesen sie hier.

   Zwei Arten, ausdrücklich unterschieden:
   - WARNSCHWELLE `einstellungen.ausgleichGrenze` (das bisherige Feld, sonst
     40 h): ein Hinweis („Freizeitausgleich einplanen“), in beide Richtungen
     (± Schwelle) — KEINE Sperre.
   - HARTE GRENZE `einstellungen.kontoGrenzeHart` (neu, Stunden > 0; fehlt:
     keine harte Grenze): das Konto soll sie nie überschreiten. Der
     Planvorschlag plant keine Mehrarbeit, die das Konto am Monatsende darüber
     höbe (engine/planer.mjs, gerechnet mit der längsten angebotenen
     Dienstdauer); ein Konto darüber heißt in Konto und Anzeige „über der
     harten Grenze“ (Stufe „danger“), nicht bloß „über der Warnschwelle“.
     Sie gilt nach oben (Guthaben); nach unten bleibt es beim Hinweis.

   Ohne hinterlegte harte Grenze bleibt alles wie bisher: Anzeige und Hinweise
   mit der Warnschwelle, und der Planvorschlag hält die Mehrarbeit unter der
   Warnschwelle, sobald der Betrieb die Mehrarbeit eingestellt hat
   (planer-mehrarbeit.mjs). Mit harter Grenze ist sie die Sperre des Planers
   (immer, auch ohne Einstellung der Mehrarbeit), und die Warnschwelle ist
   dort nur noch Hinweis (Zahl der Personen, deren zulässige Mehrarbeit die
   Schwelle überschreiten kann).

   Was die harte Grenze NICHT ist: keine Sperre für die Einteilung von Hand,
   für Ist-Zeiten oder für Buchungen — geleistete Arbeit wird immer gezählt;
   die Überschreitung wird dann als solche benannt.

   Rein: keine Uhr, keine Ablage.
   ========================================================================== */
export const KONTOGRENZE_HART_FELD = "kontoGrenzeHart";
export const KONTOGRENZE_UNGUELTIG_CODE = "KONTOGRENZE_UNGUELTIG";
/** Bisheriger Standard der Warnschwelle und höchster annehmbarer Wert einer harten Grenze (Stunden). */
export const KONTOGRENZE = Object.freeze({ warnStandard: 40, hartMax: 2000 });

const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const alsZahl = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/** Fehlertext zu einer harten Grenze, sonst null (fehlt oder null: nicht hinterlegt). @param {unknown} w @returns {string | null} */
export function kontoGrenzeHartFehler(w) {
  if (w === undefined || w === null) return null;
  if (typeof w !== "number" || !Number.isFinite(w) || w <= 0 || w > KONTOGRENZE.hartMax)
    return `Harte Grenze des Stundenkontos: eine Zahl über 0 und höchstens ${KONTOGRENZE.hartMax} Stunden, oder leer.`;
  return null;
}

/**
 * Die Grenzen des Betriebs.
 *   warn            Warnschwelle in Stunden (ausgleichGrenze, sonst 40 — wie bisher)
 *   warnHinterlegt  ob der Betrieb die Warnschwelle selbst trägt
 *   hart            harte Grenze in Stunden oder null (nicht hinterlegt; eine ungültige Angabe wirkt nie)
 * @param {any} m @returns {{ warn: number, warnHinterlegt: boolean, hart: number | null }}
 */
export function kontoGrenzen(m) {
  const e = m && objekt(m.einstellungen) ? m.einstellungen : {};
  const w = alsZahl(e.ausgleichGrenze);
  const warnHinterlegt = w !== null && w > 0;
  const h = e[KONTOGRENZE_HART_FELD];
  return { warn: warnHinterlegt ? w : KONTOGRENZE.warnStandard, warnHinterlegt, hart: h !== undefined && h !== null && !kontoGrenzeHartFehler(h) ? h : null };
}

/** Stand eines Kontos zu den Grenzen. */
export const KONTO_URTEIL_TEXT = Object.freeze({ "nicht-verfuegbar": "nicht verfügbar", rahmen: "im Rahmen", "warn-ueber": "über der Grenze",
  "warn-unter": "unter der Grenze", "hart-ueber": "über der harten Grenze" });
/**
 * Urteil über einen Kontostand: „hart-ueber“ (über der harten Grenze — Überschreitung), „warn-ueber“ / „warn-unter“ (jenseits
 * der Warnschwelle — Hinweis), „rahmen“ oder „nicht-verfuegbar“. Die Texte „über der Grenze“ / „unter der Grenze“ / „im Rahmen“
 * sind die bisherigen (Zeitkonten, Datei).
 * @param {unknown} konto @param {{ warn: number, hart: number | null }} grenzen
 * @returns {{ art: "nicht-verfuegbar" | "rahmen" | "warn-ueber" | "warn-unter" | "hart-ueber", text: string, stufe: "ok" | "warn" | "danger" | null, sperre: boolean }}
 */
export function kontoUrteil(konto, grenzen) {
  const aus = (art, stufe, sperre = false) => ({ art, text: KONTO_URTEIL_TEXT[art], stufe, sperre });
  if (typeof konto !== "number" || !Number.isFinite(konto)) return aus("nicht-verfuegbar", null);
  if (grenzen.hart !== null && konto > grenzen.hart) return aus("hart-ueber", "danger", true);
  if (konto > grenzen.warn) return aus("warn-ueber", "warn");
  if (konto < -grenzen.warn) return aus("warn-unter", "warn");
  return aus("rahmen", "ok");
}

/**
 * Wie viele zusätzliche Dienste der Dauer `dauer` lässt die harte Grenze zu, wenn das Konto bei `konto` steht? Nie negativ;
 * ohne harte Grenze oder ohne rechenbares Konto Infinity (begrenzt nichts — ein nicht verfügbares Konto sperrt nicht).
 * @param {{ hart: number | null }} grenzen @param {unknown} konto @param {number} dauer
 */
export function diensteBisHart(grenzen, konto, dauer) {
  if (grenzen.hart === null || typeof konto !== "number" || !Number.isFinite(konto) || !(dauer > 0)) return Infinity;
  return Math.max(0, Math.floor((grenzen.hart - konto) / dauer + 1e-9));
}

/** Der erste Betrieb mit NEUER oder GEÄNDERTER ungültiger Angabe (harte Kontogrenze oder ein weiteres Feld über `pruefer`);
 *  unverändert blockiert nie, Entfernen ist erlaubt. Muster wie bestandTarifbindungFehler.
 *  @param {any} altBestand @param {any} neuBestand @param {Record<string, (w: unknown) => string | null>} [pruefer]
 *  @returns {{ grund: string, feld: string } | null} */
export function bestandKontoregelnFehler(altBestand, neuBestand, pruefer = { [KONTOGRENZE_HART_FELD]: kontoGrenzeHartFehler }) {
  const alt = new Map((altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : []).filter(objekt).map((m) => [String(m.id), m]));
  const neu = neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [];
  for (let i = 0; i < neu.length; i++) {
    const m = neu[i];
    if (!objekt(m) || !objekt(m.einstellungen)) continue;
    const v = alt.get(String(m.id));
    for (const [feld, fehler] of Object.entries(pruefer)) {
      if (!hat(m.einstellungen, feld)) continue;
      const w = m.einstellungen[feld];
      if (v && objekt(v.einstellungen) && JSON.stringify(w) === JSON.stringify(v.einstellungen[feld])) continue;
      const f = fehler(w);
      if (f) return { grund: f, feld: `mandanten[${i}].einstellungen.${feld}` };
    }
  }
  return null;
}
