/* Bewusste Abweichung von gepinnten UI-Dateien: das Blatt „Nicht übernommen“ schließt nur über seine Schaltfläche (13.12.2026).
   - src/ui/leisten.jsx (Sheet): Eigenschaft nurKnopf (ohne sie unverändert). Keine Stile.
   - src/ansichten/speicherlage.jsx: UebernahmeRest nutzt sie; das Konfliktfenster hört dort nicht auf Escape.
   Die Rückrechnung nimmt genau diese Zeilen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/blatt-nur-knopf.test.js. */
const NACHTRAG = Object.freeze({
  "src/ui/leisten.jsx": [
    [
      "export function Sheet({ open, onClose, titel, children, width = 700, erledigt = false, onVerwerfen = null, sofort = false, nurKnopf = false }) {\n",
      "export function Sheet({ open, onClose, titel, children, width = 700, erledigt = false, onVerwerfen = null, sofort = false }) {\n"
    ],
    [
      "  schliessen.current = nurKnopf ? () => {} : schutz.schliessen;   // Escape: mit Eingaben erst fragen; nurKnopf: gar nicht\n",
      "  schliessen.current = schutz.schliessen;   // Escape: mit Eingaben erst fragen\n"
    ],
    [
      "    const erste = nurKnopf ? null : fokussierbar()[0];   // nurKnopf: Fokus aufs Blatt, ein Enter schließt nicht\n",
      "    const erste = fokussierbar()[0];\n"
    ],
    [
      "      if (e.shiftKey && (document.activeElement === ersteE || (nurKnopf && document.activeElement === knoten))) { e.preventDefault(); letzteE.focus(); }\n",
      "      if (e.shiftKey && document.activeElement === ersteE) { e.preventDefault(); letzteE.focus(); }\n"
    ],
    [
      "  }, [open, nurKnopf]);\n",
      "  }, [open]);\n"
    ],
    [
      "  return (<><div className=\"sheet-back\" onClick={nurKnopf ? undefined : schutz.schliessen} onMouseDown={nurKnopf ? (e) => { if (e.target === e.currentTarget) e.preventDefault(); } : undefined}>\n",
      "  return (<><div className=\"sheet-back\" onClick={schutz.schliessen}>\n"
    ]
  ],
  "src/ansichten/speicherlage.jsx": [
    [
      "   bleibt mit vollständiger Liste stehen, bis es über „Fertig“ geschlossen wird (nicht per Escape oder Klick daneben) — die eigenen Eingaben sind sonst nirgends mehr. */\n",
      "   bleibt mit vollständiger Liste stehen, bis es geschlossen wird — die eigenen Eingaben sind sonst nirgends mehr. */\n"
    ],
    [
      "    <Sheet open nurKnopf onClose={onSchliessen} titel=\"Nicht übernommen\" width={560}>\n",
      "    <Sheet open onClose={onSchliessen} titel=\"Nicht übernommen\" width={560}>\n"
    ],
    [
      "  const nurKnopf = !!(lage && lage.nachUebernahme);   // die Liste schließt nur über ihre Schaltfläche, nicht per Escape\n",
      ""
    ],
    [
      "    const f = (e) => { if (e.key === \"Escape\" && !nurKnopf) onSchliessen(); };\n",
      "    const f = (e) => { if (e.key === \"Escape\") onSchliessen(); };\n"
    ],
    [
      "  }, [onSchliessen, nurKnopf]);\n",
      "  }, [onSchliessen]);\n"
    ]
  ]
});

export function ohneBlattNurKnopf(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Blatt nur Schaltfläche in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
