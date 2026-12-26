/* Personalimport aus Datei: Knopf „Vorlage herunterladen“ (Inhalt: src/lib/import-vorlage.js). Ohne Server, ohne Daten des
   Betriebs; eine reine Datei mit den Überschriften, die der Import sicher erkennt. */
import { useState } from "react";
import { C } from "../farben.js";
import { Btn } from "../ui/bausteine.jsx";
import { lade } from "../lib/download.js";
import { importVorlage, VORLAGE_DATEINAME, VORLAGE_MIME } from "../lib/import-vorlage.js";

export function ImportVorlage({ speichern = lade }) {
  const [fehlt, setFehlt] = useState(false);
  return (
    <div>
      <Btn kind="plain" onClick={() => setFehlt(!speichern(VORLAGE_DATEINAME, importVorlage(), VORLAGE_MIME))}>Vorlage herunterladen (CSV)</Btn>
      <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, marginTop: 6 }}>
        Nur die Überschriften, die der Import sicher erkennt. Pflicht sind Nachname, Vorname und Einheit; Eintritt als TT.MM.JJJJ,
        mehrere Qualifikationen mit Komma getrennt.</div>
      {fehlt && <div role="alert" style={{ fontSize: 13, color: C.danger, marginTop: 6 }}>Die Datei ließ sich nicht speichern.</div>}
    </div>);
}
