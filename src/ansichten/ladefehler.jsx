/* Aus src/App.jsx herausgelöst (Abnahme V4, A-3), damit der Bildschirm ohne Browser gerendert geprüft werden kann.
   Text und Aufbau unverändert. Ein Ladefehler bietet nie einen Rollenwechsel an — nur Neu laden, (Betreiber:) Demo
   anlegen und Abmelden. */
import { useEffect, useRef } from "react";
import { C } from "../farben.js";
import { Card, Btn } from "../ui/bausteine.jsx";

const AUTO_RELOAD_SCHLUESSEL = "centric.ladefehler.autoReload";
const AUTO_RELOAD_SPERRE_MS = 10_000;
let letzterAutoReloadMs = 0;

/** Bildschirm für einen Ladefehler: Text (string) oder { titel, text, neuladen?, demoAnlegen? }. */
export function Ladefehlerseite({ ladefehler, onNeuLaden, onDemoAnlegen, onAbmelden }) {
  const rohText = typeof ladefehler === "string" ? ladefehler : "";
  const istNetzFehler = /^(failed to fetch|load failed|networkerror|network request failed)\b/i.test(rohText.trim());
  const f = typeof ladefehler === "string"
    ? {
      titel: istNetzFehler ? "Keine Verbindung zum Server" : "Die Daten lassen sich nicht laden",
      text: istNetzFehler
        ? "Offline oder Server nicht erreichbar. Bitte Verbindung prüfen und erneut laden."
        : ladefehler,
      neuladen: true,
    }
    : ladefehler;
  const automatischGeladen = useRef(false);
  const sperreTimerRef = useRef(null);
  const aktivRef = useRef(false);
  const neuLadenRef = useRef(onNeuLaden);
  neuLadenRef.current = onNeuLaden;
  const autoReloadAktiv = istNetzFehler && !!f.neuladen && typeof onNeuLaden === "function";
  useEffect(() => {
    if (!autoReloadAktiv || typeof window === "undefined") return undefined;
    aktivRef.current = true;
    const timerLoeschen = () => {
      if (sperreTimerRef.current !== null) {
        clearTimeout(sperreTimerRef.current);
        sperreTimerRef.current = null;
      }
    };
    const reloadAusfuehren = () => {
      timerLoeschen();
      if (!aktivRef.current || automatischGeladen.current) return;
      const jetzt = Date.now();
      let zuletzt = letzterAutoReloadMs;
      try {
        const gespeichert = Number(window.sessionStorage.getItem(AUTO_RELOAD_SCHLUESSEL) || 0);
        if (gespeichert > zuletzt) zuletzt = gespeichert;
      } catch { /* sessionStorage optional */ }
      if (zuletzt > 0 && jetzt >= zuletzt && jetzt - zuletzt < AUTO_RELOAD_SPERRE_MS) {
        const restMs = AUTO_RELOAD_SPERRE_MS - (jetzt - zuletzt);
        sperreTimerRef.current = setTimeout(() => {
          sperreTimerRef.current = null;
          if (!aktivRef.current || automatischGeladen.current) return;
          if (typeof navigator !== "undefined" && navigator.onLine === false) return;
          reloadAusfuehren();
        }, restMs);
        return;
      }
      letzterAutoReloadMs = jetzt;
      try { window.sessionStorage.setItem(AUTO_RELOAD_SCHLUESSEL, String(jetzt)); } catch { /* sessionStorage optional */ }
      automatischGeladen.current = true;
      if (typeof neuLadenRef.current === "function") neuLadenRef.current();
    };
    const beiOffline = () => {
      timerLoeschen();
      automatischGeladen.current = false;
    };
    const beiOnline = () => {
      if (automatischGeladen.current) return;
      reloadAusfuehren();
    };
    window.addEventListener("online", beiOnline);
    window.addEventListener("offline", beiOffline);
    return () => {
      aktivRef.current = false;
      timerLoeschen();
      window.removeEventListener("online", beiOnline);
      window.removeEventListener("offline", beiOffline);
    };
  }, [autoReloadAktiv]);
  return (
    <div className="sw-root"><main aria-label="Ladefehler" style={{ minHeight: "100vh", display: "flex",
      alignItems: "center", justifyContent: "center", padding: "5vh 20px" }}>
      <Card style={{ padding: 30, maxWidth: 520 }}>
        <div role="alert">
          <h1 style={{ fontSize: 19, fontWeight: 650, margin: "0 0 10px" }}>{f.titel}</h1>
          <p style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6, margin: "0 0 20px" }}>{f.text}</p>
        </div>
        <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          {f.neuladen && <Btn kind="primary" onClick={onNeuLaden}>Neu laden</Btn>}
          {f.demoAnlegen && <Btn kind="primary" onClick={onDemoAnlegen}>Demo-Bestand anlegen</Btn>}
          <Btn onClick={onAbmelden}>Abmelden</Btn>
        </div>
      </Card></main></div>);
}
