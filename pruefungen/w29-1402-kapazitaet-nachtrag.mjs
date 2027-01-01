/* ==========================================================================
   Bewusste Abweichung (W29-1402 / Kapazitätsprognose in AntraegeGeteilt):
   - src/ansichten/antraegegeteilt.jsx: importiert Kapazitaetsvorschau und
     bindet sie im Einzelanträge-Reiter ein (bestehende Karten, seg-umbruch
     und Inline-Stile bleiben unverändert).
   Nimmt exakt diese Stellen wörtlich zurück (jeweils genau einmal,
   sonst Fehler). Verhalten: pruefungen/antraege-gegenseite-einsatz.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/antraegegeteilt.jsx": [
    [
      'import { einsatzanfrageStand } from "../lib/einsatzanfrage.js";\nimport { Kapazitaetsvorschau } from "./kapazitaetsvorschau.jsx";\nimport { Antragsglas } from "../crystal15/Antragsglas.jsx";',
      'import { einsatzanfrageStand } from "./antraege.jsx";\nimport { Antragsglas } from "../crystal15/Antragsglas.jsx";',
    ],
    [
      '      {reiter === "runde" ? <Urlaubsrunde sitz={sitz} akt={akt} /> : (<>\n        {m && m.dienstarten && m.dienstarten.length > 0 && <Kapazitaetsvorschau sitz={sitz} />}\n        {/* Zwei Spalten brauchen Platz. Bei 390 Pixeln blieb für die rechte',
      '      {reiter === "runde" ? <Urlaubsrunde sitz={sitz} akt={akt} /> : (\n        /* Zwei Spalten brauchen Platz. Bei 390 Pixeln blieb für die rechte',
    ],
    [
      "          </div>\n        </div></>)}\n    </div>);",
      "          </div>\n        </div>)}\n    </div>);",
    ],
  ],
});

export function ohneW291402Kapazitaet(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W29-1402 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
