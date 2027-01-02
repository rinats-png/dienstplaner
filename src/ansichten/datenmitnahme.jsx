/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useMemo } from "react";
import { vollExport } from "../lib/fachlogik.js";
import { H1, Haken } from "../ui/bausteine.jsx";
import { Seitenkarte } from "../gestalt/ansichten.jsx";
import { Erklaerkasten } from "../gestalt/bausteine.jsx";
import { SicherungAusserHaus } from "./sicherungausserhaus.jsx";
import { DatenKacheln } from "../komponenten/uebersichten-2.jsx";
import { ExportverlaengerungKarte } from "../komponenten/exportverlaengerung-karte.jsx";

export function Datenmitnahme({ sitz, akt }) {
  const m = sitz.mandant;
  const tabellen = useMemo(() => vollExport(m), [m]);
  const namen = { personen: "Personalstamm", dienstplan: "Dienstplan des laufenden Jahres",
    abwesenheiten: "Abwesenheiten", erfassung: "Erfasste Zeiten", anfragen: "Anträge und Entscheidungen",
    qualifikationen: "Qualifikationen und Nachweise", protokoll: "Änderungsprotokoll" };
  const erklaerung = {
    dienstplan: "Ausgeschrieben Tag für Tag. In CENTRIC wird der Plan aus Zyklus und Versatz gerechnet — für andere Systeme muss er als Liste vorliegen.",
    protokoll: "Wer hat wann was geändert. Für Prüfungen und den Betriebsrat.",
  };

  return (
    <div style={{ minWidth: 0 }}>
      <H1 rubrik="Verwaltung"
        sub="Die wichtigsten Daten dieses Betriebs jederzeit als CSV in offenem Format. Nicht jedes gespeicherte Feld ist darin; mehr enthält die Vollausgabe unter „Sicherung außer Haus“. Keine Sperre, keine Gebühr, kein Antrag — das gehört zum Vertrauen, das eine Dienstplanung braucht.">
        Datenmitnahme</H1>

      {/* Designreferenz 40 (W4-Abgleich): „Sicherung außer Haus“ unter der dunklen Karte „Alles auf einmal“, das
          Kachelraster rechts daneben (Raster .dm-raster in app-stil.js; der W8-Bausatz DatenKacheln bleibt unverändert).
          „Was das bedeutet“ folgt über die volle Breite. */}
      <div className="dm-raster">
        <DatenKacheln tabellen={tabellen} namen={namen} akt={akt} />
        <div className="dm-sicherung"><SicherungAusserHaus sitz={sitz} melde={akt.melde} /></div>
      </div>

      <ExportverlaengerungKarte sitz={sitz} akt={akt} />

      <Seitenkarte titel="Was das bedeutet">
        <Haken punkte={[
          `Der Dienstplan: ${erklaerung.dienstplan}`,
          `Das Änderungsprotokoll: ${erklaerung.protokoll}`,
          "Alle Dateien sind CSV mit Semikolon und Byte-Reihenfolge-Markierung — Excel öffnet sie ohne Nachfrage.",
          "Der Dienstplan ist Tag für Tag ausgeschrieben, nicht als Regel. Er lässt sich in jedes andere System einlesen.",
          "Personalnummern bleiben erhalten, damit die Zuordnung zur Lohnabrechnung nicht verloren geht.",
          "Die Ausgabe ist jederzeit möglich, ohne Ankündigung und ohne zusätzliche Kosten.",
        ]} />
        <Erklaerkasten style={{ marginTop: 14, maxWidth: 740, width: "100%", boxSizing: "border-box" }}>
          Eine Dienstplanung ist betriebskritisch. Die Frage, wie man wieder herauskommt, gehört
          deshalb an den Anfang eines Vertragsgesprächs und nicht an dessen Ende. Wer sie nicht
          beantworten kann, sollte kein betriebskritisches System verkaufen.
        </Erklaerkasten>
      </Seitenkarte>
    </div>);
}
