/* ==========================================================================
   STUNDENKONTO — KONTOBEGINN UND STICHTAG (Anwenderabnahme ANW-T01-1)

   Das Konto rechnete „Übertrag + Σ (Ist − Soll) ab Januar“, und zwar bis zum Monatsende:
   - Ein Betrieb, der im Dezember einführt, bekam für Januar bis November Soll ohne Ist
     (Bestandsbeschäftigte: über −1800 h).
   - Künftige Tage des laufenden Monats zählten als Soll; für Beschäftigte, denen nicht
     freigegebene Tage fehlen, auch ohne jedes Ist.

   Seitdem gilt:
   - Kontobeginn (einstellungen.kontobeginn, JJJJ-MM-TT): Vor diesem Tag gibt es kein Konto.
     Ohne Kontobeginn rechnet das Konto wie bisher ab dem 1. Januar des Jahres.
     Neue Betriebe bekommen den Tag ihrer Anlage. Bestehende Betriebe ändert niemand still;
     die Leitung setzt den Tag ausdrücklich (rechte.mjs kontobeginnZusammen).
   - Stichtag: Die Anzeige rechnet Soll und Ist nur bis heute (plan.mjs stundenkonto).
     Die Planung (Ausgleich, Reihung, Planer) rechnet bis zum Monatsende (kontoPrognose).
   - Jahreswechsel und Übertrag bleiben, wie sie waren (offene Betreiberentscheidung).

   Rein und ohne Importe: Die Datei liegt unter isteinfrieren.mjs und plan.mjs.
   ========================================================================== */

const TAG = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Ein echter Kalendertag JJJJ-MM-TT (kein 31.02.). */
export function istKalendertag(x) {
  if (typeof x !== "string") return false;
  const t = TAG.exec(x);
  if (!t) return false;
  const d = new Date(Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3])));
  return d.getUTCMonth() === Number(t[2]) - 1 && d.getUTCDate() === Number(t[3]);
}

/** Der festgelegte Kontobeginn des Betriebs — oder null (dann: 1. Januar). */
export function kontobeginn(m) {
  const v = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen.kontobeginn : undefined;
  return istKalendertag(v) ? v : null;
}

/** Der erste Tag, ab dem das Konto im Jahr `jahr` rechnet: der Kontobeginn, frühestens der 1. Januar (auch später als das Jahr). */
export function kontoAb(m, jahr) {
  const j1 = `${String(jahr)}-01-01`;
  const kb = kontobeginn(m);
  return kb && kb > j1 ? kb : j1;
}

/** Letzter Tag eines Monats JJJJ-MM. */
export function monatsende(ym) {
  const [j, mo] = String(ym).split("-").map(Number);
  return `${ym}-${String(new Date(Date.UTC(j, mo, 0)).getUTCDate()).padStart(2, "0")}`;
}
