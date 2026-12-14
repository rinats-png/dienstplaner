/* ==========================================================================
   PUSH-BETRIEB (PUSH-1, Betreiberbeschluss 11.12.2026, Option C)

   Zwei unabhängig voneinander setzbare, rein serverseitige Sperren für Web Push. Sie liegen allein in der
   Umgebung des Servers (Betreiber); es gibt keinen Weg, sie über die Anwendung zu setzen, weder für Mandanten
   noch für Leitung oder Betreiber-Sitzungen. Gelesen wird bei jeder Anfrage, nicht beim Start (Änderungen
   an der .env wirken nach Neuerzeugung des Containers, siehe Betriebshandbuch).

     CENTRIC_PUSH_ANMELDUNG_SPERRE   neue Push-Anmeldungen (und Erneuerungen) gesperrt
     CENTRIC_PUSH_ZUSTELLUNG_SPERRE  Zustellung an Geräte gesperrt (kein Web Push verlässt den Server)

   Werteform (Ausnahme von „nur genau true“, Liste der Ausnahmen in schalter.mjs): Sicherer Standard ist der
   heutige Betrieb. Nicht gesetzt, leer oder genau `false` = nicht gesperrt (Normalbetrieb wie bisher, ohne
   neue Angabe in der .env). JEDE andere Angabe — `true`, aber auch Tippfehler wie `True`, `1`, `ja` — sperrt:
   Ein Notschalter darf in der Störung nicht an einer Schreibweise scheitern.

   Betriebszustände:
     normal                  Anmeldungen erlaubt, Zustellung aktiv
     eingeschraenkt          Anmeldungen gesperrt, Zustellung aktiv
     sicherheitsabschaltung  Anmeldungen gesperrt, Zustellung deaktiviert
   Ist nur die Zustellung gesperrt, gelten auch neue Anmeldungen als gesperrt (Sicherheitsabschaltung): Ohne
   Zustellung hätte eine neue Anmeldung keinen Zweck, und die vier Mischformen bleiben auf drei beschränkt.

   Unberührt bleiben: Abmelden (immer möglich), Mail, die Mitteilungen in der Anwendung und die unabhängige
   Betreiberalarmierung (lib/gesund.mjs, Webhook — nutzt weder Web Push noch dieses Modul).
   Zustandsänderungen werden einmal protokolliert, ohne Werte, Geheimnisse und Empfängerdaten.
   ========================================================================== */

export const PUSH_ANMELDUNG_SPERRE = "CENTRIC_PUSH_ANMELDUNG_SPERRE";
export const PUSH_ZUSTELLUNG_SPERRE = "CENTRIC_PUSH_ZUSTELLUNG_SPERRE";

/** Gesperrt, sofern die Variable nicht fehlt, leer oder genau `false` ist (getrimmt, ohne Beachtung der Schreibweise). */
function gesperrt(name) {
  const roh = process.env[name];
  if (roh === undefined) return false;
  const w = String(roh).trim().toLowerCase();
  return !(w === "" || w === "false");
}

/**
 * Der aktuelle Betriebszustand von Web Push.
 * @returns {{zustand: "normal"|"eingeschraenkt"|"sicherheitsabschaltung", anmeldungGesperrt: boolean, zustellungGesperrt: boolean}}
 */
export function pushBetrieb() {
  const zustellungGesperrt = gesperrt(PUSH_ZUSTELLUNG_SPERRE);
  const anmeldungGesperrt = zustellungGesperrt || gesperrt(PUSH_ANMELDUNG_SPERRE);
  const zustand = zustellungGesperrt ? "sicherheitsabschaltung" : anmeldungGesperrt ? "eingeschraenkt" : "normal";
  return { zustand, anmeldungGesperrt, zustellungGesperrt };
}

/** Text für Personen, wenn sich ein Gerät nicht neu anmelden lässt. Ohne Betriebsdetails. */
export const TEXT_ANMELDUNG_GESPERRT =
  "Mitteilungen auf dem Gerät lassen sich derzeit nicht neu einschalten. Neue Anmeldungen sind vorübergehend gesperrt. "
  + "Deine Mitteilungen findest du weiterhin in CENTRIC. Bitte später noch einmal versuchen.";

/** Standardmelder: eine Protokollzeile (Art „zustellen“, ohne Person, ohne Werte) und ein Logeintrag. */
async function protokollieren(zustand, von) {
  console.warn(`Push-Betrieb: ${zustand}${von ? ` (vorher ${von})` : " (beim Start/erste Beobachtung)"}`);
  try {
    const { protokoll } = await import("./schutz.mjs");
    await protokoll("zustellen", "server", `push-betrieb-${zustand}`, von ? `vorher ${von}` : "erste Beobachtung");
  } catch { /* Protokollieren darf nie eine Anfrage scheitern lassen */ }
}

/** @type {string|null} zuletzt beobachteter Zustand dieses Prozesses */
let zuletzt = null;

/**
 * Wie pushBetrieb(), protokolliert aber eine Zustandsänderung genau einmal (auch den ersten Nicht-Normalzustand
 * nach dem Start). Der Normalzustand beim Start bleibt still. Wirft nie; das Protokoll läuft im Hintergrund.
 * @param {(zustand: string, von: string|null) => any} [melder]  nur für Prüfungen
 */
export function pushBetriebBeobachten(melder = protokollieren) {
  const b = pushBetrieb();
  if (b.zustand !== zuletzt) {
    const von = zuletzt;
    zuletzt = b.zustand;
    if (von !== null || b.zustand !== "normal") {
      try { Promise.resolve(melder(b.zustand, von)).catch(() => {}); } catch { /* nie werfen */ }
    }
  }
  return b;
}

/** Nur für Prüfungen: Beobachtung zurücksetzen. */
export function pushBetriebZuruecksetzenFuerPruefungen() {
  if (!process.env.VITEST) throw new Error("pushBetriebZuruecksetzenFuerPruefungen: nur unter vitest");
  zuletzt = null;
}
