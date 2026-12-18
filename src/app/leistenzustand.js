/* ==========================================================================
   LEISTENZUSTAND — einklappbare Seitenleiste (Crystal 1.5, Paket „Schale“, O11-Empfehlung)

   Ab 1025 px steht die Seitenleiste fest am linken Rand (Bereiche); der Knopf in der Kopfzeile klappt sie zu einer
   schmalen Symbolleiste ein und wieder aus. Unter 1025 px bleibt sie die Schublade (eine Ebene, alle Ansichten).

   Der Zustand ist reine Darstellung dieses Geräts: localStorage, Schlüssel „centric.seitenleiste“ (Inventur:
   docs/legal/ENDGERAETE-SPEICHER.md). Keine Einstellung beim Server, keine Person, kein Recht hängt daran — welche
   Bereiche und Ansichten jemand sieht, entscheidet allein ansichtErlaubt (navigation.js) und der Server.
   ========================================================================== */

export const LEISTE_SCHLUESSEL = "centric.seitenleiste";
/** Breite, ab der die Leiste fest steht (UMBRUCH.seitenleiste + 1 in src/ui/geraete.js). */
export const LEISTE_FEST_AB = 1025;

/** Ist die Leiste auf diesem Gerät eingeklappt? Unbekanntes und ein gesperrter Speicher gelten als ausgeklappt. */
export function leisteEingeklappt(speicher) {
  try {
    const s = speicher || (typeof localStorage !== "undefined" ? localStorage : null);
    return !!s && s.getItem(LEISTE_SCHLUESSEL) === "zu";
  } catch { return false; }
}

/** Den Zustand dieses Geräts merken („zu“ oder Eintrag entfernt). Ein gesperrter Speicher ist kein Fehler. */
export function leisteMerken(zu, speicher) {
  try {
    const s = speicher || (typeof localStorage !== "undefined" ? localStorage : null);
    if (!s) return;
    if (zu) s.setItem(LEISTE_SCHLUESSEL, "zu"); else s.removeItem(LEISTE_SCHLUESSEL);
  } catch { /* privater Modus: ohne Merken */ }
}

/** Beschriftung des Knopfes in der Kopfzeile (Name, Tooltip) je Breite und Zustand. */
export function leistenKnopfText(breit, zu) {
  if (!breit) return "Navigation öffnen";
  return zu ? "Seitenleiste ausklappen" : "Seitenleiste einklappen";
}

/** Sitzt die Fensterbreite im Bereich der festen Leiste? Ohne Browser (Prüfung, Server) gilt „breit“. */
export function istBreit(fenster) {
  try {
    const f = fenster || (typeof window !== "undefined" ? window : null);
    if (!f || typeof f.matchMedia !== "function") return true;
    return !!f.matchMedia(`(min-width: ${LEISTE_FEST_AB}px)`).matches;
  } catch { return true; }
}
