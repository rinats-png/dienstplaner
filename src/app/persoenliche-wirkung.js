/* ==========================================================================
   WIRKUNG DER PERSÖNLICHEN EINSTELLUNGEN „Startansicht“ und „Bewegung reduzieren“

   Die Einstellungsseite (src/ansichten/einstellungen.jsx) bietet beide an; bis 2026-12-01 las sie niemand
   (docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.1/12.4). Jetzt:

   - Startansicht: einmal je Anmeldung (je Person) öffnet die Anwendung die gewählte Ansicht — nur, wenn es sie in der
     Navigation gibt UND die Sitzung sie öffnen darf (ansichtErlaubt, dieselbe Regel wie die Navigation). Ein veralteter
     oder fremder Wert (Rolle gewechselt, Ansicht gesperrt, unbekannt, leer) öffnet nie etwas — es bleibt „start“.
     Eine Verknüpfung des Manifests (/?ansicht=…) hat Vorrang: App.jsx ruft diesen Haken VOR deren Effekt auf.
   - Bewegung reduzieren: die Wurzelklasse `weniger-bewegung` an <html>; die Regeln dazu stehen in src/v4/app-stil.js
     und sind dieselben wie im Block @media (prefers-reduced-motion: reduce) von App.jsx (Gleichlauf geprüft in
     pruefungen/persoenliche-wirkung.test.js). Die Systemeinstellung wirkt unabhängig davon weiter.

   Kein Netz, kein Speichern: es wird nur gelesen, was die Person selbst eingestellt hat (sitz.person).

   W5: Dazu der Klick auf eine Push-Mitteilung bei offenem Fenster. Der Dienstarbeiter (public/sw.js) holt das Fenster nach
   vorn und schickt die Verknüpfungsadresse; hier wird daraus die Ansicht — mit Navigation und Rechten wie beim Öffnen
   (src/verknuepfung.js), ohne Neuladen. Auf dem Telefon wechselt die Schale den Reiter (reiterMelden → mobil.jsx).
   ========================================================================== */
import { useEffect, useLayoutEffect, useRef } from "react";
import { NAV_KUNDE, ansichtErlaubt } from "./navigation.js";
import { zielAusNachricht, verknuepfungFuerKunde, reiterMelden } from "../verknuepfung.js";
import { v4GlasGemerkt, v4GlasMerken, v4GlasAufloesen, v4GlasAnwenden } from "../v4/thema.js";

export const WENIGER_BEWEGUNG_KLASSE = "weniger-bewegung";

/** Die zu öffnende Startansicht dieser Sitzung oder null (dann bleibt „start“). */
export function startansichtFuer(sitz) {
  const p = sitz && sitz.person;
  if (!p || !sitz.mandant) return null;
  const wunsch = p.startansicht;
  if (typeof wunsch !== "string" || !wunsch || wunsch === "start") return null;
  const eintrag = NAV_KUNDE.find((v) => v[0] === wunsch);
  if (!eintrag) return null;
  try { return ansichtErlaubt(sitz, eintrag[2]) ? eintrag[0] : null; } catch { return null; }
}

/* Telefon-Reiter für die Startansicht: nur Ansichten, die in der Telefonschale als Reiter oder unter „Mehr“ liegen.
   Zusätzlich prüft startansichtFuer(sitz) Navigation und Recht (ansichtErlaubt). Verknüpfungen/Push nutzen weiter
   MOBIL_REITER in src/verknuepfung.js. */
const MOBIL_START_REITER = Object.freeze({
  meine: "plan",
  boerse: "anliegen",
  antraege: "anliegen",
  offene: "mehr",
  wuensche: "mehr",
  aushang: "mehr",
  module: "mehr",
  hilfe: "mehr",
  einstellungen: "mehr",
});
const eigen = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Der zu öffnende Reiter der Telefonschale für diese Sitzung oder null (dann bleibt „heute“). */
export function mobilStartansichtFuer(sitz) {
  const ziel = startansichtFuer(sitz);
  if (!ziel || !eigen(MOBIL_START_REITER, ziel)) return null;
  return MOBIL_START_REITER[ziel];
}

/** Wurzelklasse setzen oder entfernen (ohne Dokument: nichts). */
export function wenigerBewegungSetzen(an, wurzel = typeof document !== "undefined" ? document.documentElement : null) {
  if (!wurzel || !wurzel.classList) return;
  wurzel.classList.toggle(WENIGER_BEWEGUNG_KLASSE, !!an);
}

/** Glasintensität am Wurzelelement setzen (ohne Dokument: nur Auflösung). */
export function glasIntensitaetSetzen(stufe) {
  return v4GlasAnwenden(stufe);
}

/**
 * In AppInnen vor dem Effekt der Manifest-Verknüpfungen aufrufen.
 * @param {any} sitz  Sitzung (mit person und mandant) oder null
 * @param {(id: string) => void} setView
 */
export function usePersoenlicheWirkung(sitz, setView) {
  const erledigtFuer = useRef(null);
  const pid = sitz && sitz.person ? sitz.person.id : null;
  const sitzRef = useRef(sitz);
  sitzRef.current = sitz;
  useEffect(() => {
    if (pid === null || pid === undefined || erledigtFuer.current === pid) return;
    erledigtFuer.current = pid;
    const ziel = startansichtFuer(sitzRef.current);
    if (ziel) setView(ziel);
  }, [pid, setView]);
  useEffect(() => {
    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : null;
    if (!sw || typeof sw.addEventListener !== "function") return undefined;
    const f = (ev) => {
      const ziel = zielAusNachricht(ev && ev.data);
      const e = ziel ? verknuepfungFuerKunde(sitzRef.current, ziel) : null;
      if (!e || e.art !== "ansicht") return;
      setView(e.id);
      reiterMelden(e.mobilTab);
    };
    sw.addEventListener("message", f);
    return () => sw.removeEventListener("message", f);
  }, [setView]);
  const an = !!(sitz && sitz.person && sitz.person.wenigerBewegung === true);
  useEffect(() => {
    wenigerBewegungSetzen(an);
    return () => wenigerBewegungSetzen(false);
  }, [an]);
  const personGlas = sitz && sitz.person ? sitz.person.glasIntensitaet : undefined;
  const useGlasEffekt = typeof window !== "undefined" ? useLayoutEffect : useEffect;
  useGlasEffekt(() => {
    if (sitz && sitz.person) {
      if (personGlas) {
        const g = v4GlasAufloesen(personGlas);
        v4GlasMerken(g);
        glasIntensitaetSetzen(g);
      } else {
        glasIntensitaetSetzen(v4GlasGemerkt() || "standard");
      }
      return;
    }
    glasIntensitaetSetzen(v4GlasGemerkt() || "standard");
  }, [sitz && !!sitz.person, personGlas]);
}
