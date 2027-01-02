/* ==========================================================================
   SW-UPDATE-BANNER & ANWENDUNGS-FEHLERSCHUTZ (SURGE-W25: ID 77 & ID 74)

   1. SwUpdateBanner (ID 77): Lauscht auf SW_UPDATE_EREIGNIS ("centric:sw-update")
      und zeigt ein ruhiges, abweisbares Crystal-1.5-Banner („Neue Version
      verfügbar“). „Neu laden“ weist den wartenden Dienstarbeiter per
      postMessage({ art: "aktivieren" }) zum Umschalten an und lädt nach
      controllerchange (bzw. kurzem Sicherheits-Timeout) kontrolliert neu.
   2. AnwendungsFehlerSchutz (ID 74): Schlanke React-ErrorBoundary um das
      nachgeladene <App />-Bündel, damit ein fehlender Offline-Chunk nie zu
      einem weißen Bildschirm führt, sondern einen klaren deutschen Neulade-
      Hinweis im Crystal-1.5-Stil bietet.
   ========================================================================== */
import React, { useState, useEffect, useRef } from "react";
import * as SP from "../speicher.js";
import { fluechtigeStempelOffen } from "../stempelpuffer.js";
import { Icon } from "../gestalt/icons.jsx";
import { istChunkLadefehler, vitePreloadFehlerUeberwachen } from "../lib/chunk-erholung.js";

if (typeof window !== "undefined") {
  vitePreloadFehlerUeberwachen({
    hatAusstehend: () => !!(typeof SP.ausstehend === "function" && SP.ausstehend()),
    swWartend: () => (typeof SP.swUpdateWartend === "function" ? SP.swUpdateWartend() : null),
  });
}

const KNOPF_SEKUNDAER = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: "var(--v4-ziel, 44px)",
  padding: "0 14px",
  borderRadius: "var(--v4-r-pille)",
  border: "1px solid var(--v4-steuer)",
  background: "var(--v4-flaeche)",
  color: "var(--v4-text)",
  fontFamily: "var(--v4-schrift)",
  fontSize: 13.5,
  fontWeight: 600,
  cursor: "pointer",
};

const KNOPF_PRIMAER = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  minHeight: "var(--v4-ziel, 44px)",
  padding: "0 16px",
  borderRadius: "var(--v4-r-pille)",
  fontFamily: "var(--v4-schrift)",
  fontSize: 13.5,
  fontWeight: 600,
};

export function SwUpdateBanner({ onNeuLaden } = {}) {
  const [zustand, setZustand] = useState(() => {
    const da = typeof SP.swUpdateWartend === "function" ? SP.swUpdateWartend() : null;
    return { offen: !!da, wartend: da || null };
  });
  const [laeuft, setLaeuft] = useState(false);
  const [stempelHinweis, setStempelHinweis] = useState(false);
  const neuladenRef = useRef(onNeuLaden);
  const aufraeumenRef = useRef(null);
  neuladenRef.current = onNeuLaden;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
    const beiUpdate = (e) => {
      if (typeof aufraeumenRef.current === "function") aufraeumenRef.current();
      const w = (e && e.detail && e.detail.waiting)
        || (typeof SP.swUpdateWartend === "function" ? SP.swUpdateWartend() : null)
        || null;
      setLaeuft(false);
      setStempelHinweis(false);
      setZustand({ offen: true, wartend: w });
    };
    window.addEventListener(SP.SW_UPDATE_EREIGNIS, beiUpdate);
    const schonDa = typeof SP.swUpdateWartend === "function" ? SP.swUpdateWartend() : null;
    if (schonDa) setZustand((alt) => (alt.offen ? alt : { offen: true, wartend: schonDa }));
    return () => {
      window.removeEventListener(SP.SW_UPDATE_EREIGNIS, beiUpdate);
      if (typeof aufraeumenRef.current === "function") aufraeumenRef.current();
    };
  }, []);

  if (!zustand.offen) return null;

  const aktivierenUndNeuLaden = () => {
    if (laeuft || aufraeumenRef.current) return;
    if (fluechtigeStempelOffen()) {
      setStempelHinweis(true);
      return;
    }
    setStempelHinweis(false);
    setLaeuft(true);
    let erledigt = false;
    let timer = null;
    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : null;
    const abbauen = () => {
      erledigt = true;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (sw && typeof sw.removeEventListener === "function") {
        sw.removeEventListener("controllerchange", fertig);
      }
      aufraeumenRef.current = null;
    };
    const fertig = () => {
      if (erledigt) return;
      abbauen();
      // Während der Aktivierung kann ein weiterer Stempel hinzugekommen sein.
      if (fluechtigeStempelOffen()) {
        setLaeuft(false);
        setStempelHinweis(true);
        return;
      }
      const fn = neuladenRef.current || (() => {
        if (typeof window !== "undefined" && window.location) window.location.reload();
      });
      fn();
    };
    aufraeumenRef.current = abbauen;

    const ziel = zustand.wartend || (typeof SP.swUpdateWartend === "function" ? SP.swUpdateWartend() : null);
    if (ziel && typeof ziel.postMessage === "function") {
      if (sw && typeof sw.addEventListener === "function") {
        sw.addEventListener("controllerchange", fertig);
      }
      timer = setTimeout(fertig, 2500);
      try {
        ziel.postMessage({ art: "aktivieren" });
      } catch {
        fertig();
      }
      return;
    }
    fertig();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-sw-update-banner=""
      className="v4-karte noprint"
      style={{
        position: "fixed",
        left: "max(12px, env(safe-area-inset-left, 0px))",
        right: "max(12px, env(safe-area-inset-right, 0px))",
        bottom: "calc(76px + env(safe-area-inset-bottom, 0px))",
        maxWidth: 520,
        margin: "0 auto",
        zIndex: 95,
        padding: "12px 16px",
        borderRadius: "var(--v4-r-gross)",
        border: "1px solid var(--v4-line)",
        background: "var(--v4-flaeche)",
        color: "var(--v4-text)",
        boxShadow: "var(--v4-schatten-blatt)",
        fontFamily: "var(--v4-schrift)",
        display: "flex",
        alignItems: "center",
        gap: 12,
        flexWrap: "wrap",
        boxSizing: "border-box",
      }}
    >
      <span aria-hidden="true" style={{ color: "var(--v4-accent)", display: "flex", flexShrink: 0 }}>
        <Icon n="laden" size={18} />
      </span>
      <div style={{ flex: 1, minWidth: "min(200px, 100%)" }}>
        <div style={{ fontSize: 14, fontWeight: 650, lineHeight: 1.35 }}>Neue Version verfügbar</div>
        <div style={{ fontSize: 13, color: "var(--v4-dim)", lineHeight: 1.45, marginTop: 2 }}>
          {stempelHinweis
            ? "Beim Neuladen würden ungesicherte Stempel verloren gehen. Lass die App geöffnet und prüfe den Stempelpuffer."
            : "Eine aktualisierte Fassung von CENTRIC steht bereit."}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className="c15-knopf"
          disabled={laeuft}
          aria-busy={laeuft ? "true" : undefined}
          onClick={aktivierenUndNeuLaden}
          style={KNOPF_PRIMAER}
        >
          {laeuft ? "Wird geladen …" : "Neu laden"}
        </button>
        <button
          type="button"
          disabled={laeuft}
          aria-label="Später – Aktualisierungshinweis schließen"
          onClick={() => setZustand((alt) => ({ ...alt, offen: false }))}
          style={KNOPF_SEKUNDAER}
        >
          Später
        </button>
      </div>
    </div>
  );
}

export class AnwendungsFehlerSchutz extends React.Component {
  constructor(props) {
    super(props);
    this.state = { fehler: null };
  }

  static getDerivedStateFromError(fehler) {
    return { fehler: fehler || true };
  }

  render() {
    if (!this.state.fehler) return this.props.children;
    const neuladen = this.props.onNeuLaden || (() => {
      const wartend = typeof SP.swUpdateWartend === "function" ? SP.swUpdateWartend() : null;
      if (wartend && typeof wartend.postMessage === "function") {
        try { wartend.postMessage({ art: "aktivieren" }); } catch { /* weiter mit reload */ }
      }
      if (typeof window !== "undefined" && window.location) window.location.reload();
    });
    const erneut = () => {
      if (typeof this.props.onErneut === "function") this.props.onErneut();
      this.setState({ fehler: null });
    };
    return (
      <main
        aria-label="Ladehinweis"
        className="c15-hintergrund"
        style={{
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px 20px",
          boxSizing: "border-box",
          backgroundColor: "var(--v4-bg)",
          color: "var(--v4-text)",
          fontFamily: "var(--v4-schrift)",
        }}
      >
        <div
          role="alert"
          data-anwendungs-fehler=""
          className="v4-karte"
          style={{
            maxWidth: 480,
            width: "100%",
            padding: 28,
            borderRadius: "var(--v4-r-gross)",
            border: "1px solid var(--v4-line)",
            background: "var(--v4-flaeche)",
            color: "var(--v4-text)",
            boxShadow: "var(--v4-schatten)",
            boxSizing: "border-box",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--v4-warn)", marginBottom: 12 }}>
            <Icon n="offline" size={22} />
            <span style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase" }}>
              Zwischenspeicher unvollständig
            </span>
          </div>
          <h1 style={{ fontSize: 19, fontWeight: 650, lineHeight: 1.35, margin: "0 0 10px" }}>
            Die Anwendung konnte nicht vollständig geladen werden
          </h1>
          <p style={{ fontSize: 14.5, color: "var(--v4-dim)", lineHeight: 1.6, margin: "0 0 20px" }}>
            Ein Programmteil fehlt im Zwischenspeicher — meist nach einer Aktualisierung ohne Netzverbindung.
            Bitte prüfe kurz die Verbindung und lade die Seite neu.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="c15-knopf" onClick={neuladen} style={KNOPF_PRIMAER}>
              Seite neu laden
            </button>
            <button type="button" onClick={erneut} style={KNOPF_SEKUNDAER}>
              Erneut versuchen
            </button>
          </div>
        </div>
      </main>
    );
  }
}

/* PROD-20: Ansicht-ErrorBoundary für nachgeladene Teilansichten und Dialoge.
   Isoliert Chunk-404- oder Laufzeitfehler in der aktiven Ansicht, damit
   Navigation und übrige Bereiche nutzbar bleiben. Gibt nie Stack-Traces,
   rohe Fehlermeldungen oder Sitzungskennungen aus. */
export class AnsichtFehlerSchutz extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      fehler: null,
      istChunk: false,
      letzterSchluessel: props.resetKey,
    };
  }

  static getDerivedStateFromError(fehler) {
    return {
      fehler: fehler || true,
      istChunk: istChunkLadefehler(fehler),
    };
  }

  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.letzterSchluessel) {
      return {
        fehler: null,
        istChunk: false,
        letzterSchluessel: props.resetKey,
      };
    }
    return null;
  }

  render() {
    if (!this.state.fehler) return this.props.children;
    const kompakt = !!this.props.kompakt;
    const istChunk = !!this.state.istChunk;
    const neuladen = this.props.onNeuLaden || (() => {
      const wartend = typeof SP.swUpdateWartend === "function" ? SP.swUpdateWartend() : null;
      if (wartend && typeof wartend.postMessage === "function") {
        try { wartend.postMessage({ art: "aktivieren" }); } catch { /* weiter mit reload */ }
      }
      if (typeof window !== "undefined" && window.location) window.location.reload();
    });
    const erneut = () => {
      if (typeof this.props.onErneut === "function") this.props.onErneut();
      this.setState({ fehler: null, istChunk: false });
    };
    return (
      <section
        role="alert"
        data-ansicht-fehler=""
        data-fehler-art={istChunk ? "chunk" : "ansicht"}
        className="v4-karte"
        style={{
          padding: kompakt ? 16 : 24,
          marginBottom: kompakt ? 0 : 16,
          borderRadius: "var(--v4-r-gross)",
          border: "1px solid var(--v4-line)",
          background: "var(--v4-flaeche)",
          color: "var(--v4-text)",
          boxShadow: "var(--v4-schatten)",
          fontFamily: "var(--v4-schrift)",
          boxSizing: "border-box",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--v4-warn)", marginBottom: 8 }}>
          <Icon n={istChunk ? "offline" : "warnung"} size={kompakt ? 18 : 20} />
          <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase" }}>
            {istChunk ? "Aktualisierung erforderlich" : "Ansicht gestört"}
          </span>
        </div>
        <h2 style={{ fontSize: kompakt ? 15.5 : 18, fontWeight: 650, lineHeight: 1.35, margin: "0 0 8px" }}>
          {istChunk
            ? "Diese Ansicht konnte nicht geladen werden"
            : "Diese Ansicht konnte gerade nicht angezeigt werden"}
        </h2>
        <p style={{ fontSize: 14, color: "var(--v4-dim)", lineHeight: 1.55, margin: "0 0 16px" }}>
          {istChunk
            ? "Wahrscheinlich wurde gerade eine neue Version von CENTRIC bereitgestellt oder die Verbindung war kurz unterbrochen. Bitte lade die Seite neu."
            : "Die übrigen Bereiche bleiben nutzbar. Du kannst es erneut versuchen oder die Seite neu laden."}
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="c15-knopf" onClick={neuladen} style={KNOPF_PRIMAER}>
            Seite neu laden
          </button>
          <button type="button" onClick={erneut} style={KNOPF_SEKUNDAER}>
            Erneut versuchen
          </button>
        </div>
      </section>
    );
  }
}
