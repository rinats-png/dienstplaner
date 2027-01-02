/* Crystal-1.5-Hub: Einheitliche Abrechnungsoberfläche mit allen 10 § 10 W-R18 Bereichen (WR-09).
   Slots erlauben nahtlose Einbindung von WR-08, Rechnungsausgang und BankAbgleichKarte in PR #923.
   Keine Inline-Stile, keine Farb-/box-shadow-Literale, kein XSS, 0 eigene Fetches, SSR-sicher. */
import { useState, useRef, useId } from "react";
import "../../crystal15/abrechnung-modul.css";
import { Card, CardHead, Leer } from "../../ui/bausteine.jsx";
import { RechnungslaufArchivPanel } from "./rechnungslauf-archiv-panel.jsx";
import { OffenePostenExportPanel } from "./offene-posten-export-panel.jsx";

export const ABRECHNUNG_TABS = Object.freeze([
  { id: "uebersicht", label: "Übersicht" },
  { id: "kunden", label: "Kunden" },
  { id: "angebote", label: "Angebote" },
  { id: "vertraege", label: "Verträge" },
  { id: "rechnungen", label: "Rechnungen" },
  { id: "rechnungslaeufe", label: "Rechnungsläufe" },
  { id: "zahlungen", label: "Zahlungen" },
  { id: "offene-posten", label: "Offene Posten" },
  { id: "dokumente", label: "Dokumente" },
  { id: "einstellungen", label: "Einstellungen" },
]);

/** Berechnet den nächsten Tab-Index für Tastatursteuerung (ArrowLeft/ArrowRight/Home/End). */
export function naechsterTabIndex(aktuell, taste, anzahl = ABRECHNUNG_TABS.length) {
  if (!Number.isInteger(anzahl) || anzahl <= 0) return 0;
  const start = Number.isInteger(aktuell) ? Math.max(0, Math.min(aktuell, anzahl - 1)) : 0;
  if (taste === "ArrowRight") return (start + 1) % anzahl;
  if (taste === "ArrowLeft") return (start - 1 + anzahl) % anzahl;
  if (taste === "Home") return 0;
  if (taste === "End") return anzahl - 1;
  return start;
}

function slotAuswerten(slot, bereich, kontext) {
  if (typeof slot === "function") return slot({ bereich, ...kontext });
  return slot || null;
}

export function BetreiberAbrechnungHub({
  initialTab = "uebersicht",
  demo = false,
  headers = null,
  standardMonat = "",
  stichtag = "",
  sperren = null,
  refreshKey = 0,
  onDatenGeaendert = null,
  apiBase = "/api/abrechnung",
  initialLaeufeDaten = null,
  initialOpDaten = null,
  dashboardSlot = null,
  kundenVertraegeSlot = null,
  rechnungenSlot = null,
  zahlungenSlot = null,
}) {
  const basisId = useId();
  const gueltigStart = ABRECHNUNG_TABS.some((t) => t.id === initialTab) ? initialTab : "uebersicht";
  const [aktiverTab, setAktiverTab] = useState(gueltigStart);
  const tabRefs = useRef([]);

  const tabWechseln = (index) => {
    const ziel = ABRECHNUNG_TABS[index];
    if (!ziel) return;
    setAktiverTab(ziel.id);
    const knopf = tabRefs.current[index];
    if (knopf && typeof knopf.focus === "function") knopf.focus();
  };

  const tabTaste = (ev, index) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(ev.key)) return;
    ev.preventDefault();
    const naechster = naechsterTabIndex(index, ev.key, ABRECHNUNG_TABS.length);
    tabWechseln(naechster);
  };

  const slotKontext = {
    stichtag,
    sperren,
    refreshKey,
    onDatenGeaendert,
    demo,
    headers,
    apiBase,
    standardMonat,
  };

  const inhaltRendern = () => {
    if (aktiverTab === "uebersicht") {
      return slotAuswerten(dashboardSlot, "uebersicht", slotKontext) || (
        <Card className="c15-abr-karte">
          <CardHead>Übersicht</CardHead>
          <Leer
            titel="Abrechnungsübersicht"
            text="Für diese Ansicht sind aktuell keine Kennzahlen übergeben."
          />
        </Card>
      );
    }
    if (aktiverTab === "kunden" || aktiverTab === "angebote" || aktiverTab === "vertraege") {
      const etikett = ABRECHNUNG_TABS.find((t) => t.id === aktiverTab)?.label || aktiverTab;
      return slotAuswerten(kundenVertraegeSlot, aktiverTab, slotKontext) || (
        <Card className="c15-abr-karte">
          <CardHead>{etikett}</CardHead>
          <Leer
            titel={etikett}
            text={`Der Bereich „${etikett}“ wird direkt im Kunden- und Vertragsmodul bereitgestellt, sobald ein Datenadapter verbunden ist.`}
          />
        </Card>
      );
    }
    if (aktiverTab === "rechnungen") {
      return slotAuswerten(rechnungenSlot, "rechnungen", slotKontext) || (
        <Card className="c15-abr-karte">
          <CardHead>Rechnungen</CardHead>
          <Leer
            titel="Rechnungsausgang"
            text="Rechnungsausgang, Rechnungslauf und Belegausgabe sind aktuell nicht in diesen Bereich eingebunden."
          />
        </Card>
      );
    }
    if (aktiverTab === "rechnungslaeufe") {
      return (
        <RechnungslaufArchivPanel
          bereich="laeufe"
          demo={demo}
          headers={headers}
          standardMonat={standardMonat}
          apiBase={apiBase}
          initialDaten={initialLaeufeDaten}
          onDatenGeaendert={onDatenGeaendert}
        />
      );
    }
    if (aktiverTab === "zahlungen") {
      return slotAuswerten(zahlungenSlot, "zahlungen", slotKontext) || (
        <Card className="c15-abr-karte">
          <CardHead>Zahlungen</CardHead>
          <Leer
            titel="Bank, SEPA & Abgleich"
            text="Bank- und SEPA-Abgleichsdaten sind aktuell nicht in diesen Bereich eingebunden."
          />
        </Card>
      );
    }
    if (aktiverTab === "offene-posten") {
      return (
        <OffenePostenExportPanel
          bereich="offene-posten"
          demo={demo}
          headers={headers}
          apiBase={apiBase}
          initialDaten={initialOpDaten}
        />
      );
    }
    if (aktiverTab === "dokumente") {
      return (
        <div className="c15-abr-stapel">
          <RechnungslaufArchivPanel
            bereich="archiv"
            demo={demo}
            headers={headers}
            standardMonat={standardMonat}
            apiBase={apiBase}
            initialDaten={initialLaeufeDaten}
            onDatenGeaendert={onDatenGeaendert}
          />
          <OffenePostenExportPanel
            bereich="export"
            demo={demo}
            headers={headers}
            apiBase={apiBase}
            initialDaten={initialOpDaten}
          />
        </div>
      );
    }
    return (
      <OffenePostenExportPanel
        bereich="einstellungen"
        demo={demo}
        headers={headers}
        apiBase={apiBase}
        initialDaten={initialOpDaten}
      />
    );
  };

  const tabId = (id) => `${basisId}-tab-${id}`;
  const panelId = (id) => `${basisId}-panel-${id}`;

  return (
    <div className="c15-abr-hub">
      <div className="c15-abr-hub-kopf">
        <h2 className="c15-abr-hub-titel">Abrechnung &amp; Kundenverwaltung</h2>
      </div>

      <div
        className="c15-abr-tabs"
        role="tablist"
        aria-label="Abrechnungsbereiche"
      >
        {ABRECHNUNG_TABS.map((tab, index) => {
          const aktiv = tab.id === aktiverTab;
          return (
            <button
              key={tab.id}
              ref={(el) => { tabRefs.current[index] = el; }}
              id={tabId(tab.id)}
              type="button"
              role="tab"
              aria-selected={aktiv}
              aria-controls={panelId(tab.id)}
              tabIndex={aktiv ? 0 : -1}
              className={aktiv ? "btn btn-sm c15-abr-tab c15-abr-tab-aktiv" : "btn btn-sm btn-quiet c15-abr-tab"}
              onClick={() => tabWechseln(index)}
              onKeyDown={(ev) => tabTaste(ev, index)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        id={panelId(aktiverTab)}
        role="tabpanel"
        tabIndex={0}
        aria-labelledby={tabId(aktiverTab)}
        className="c15-abr-tabpanel"
      >
        {inhaltRendern()}
      </div>
    </div>
  );
}
