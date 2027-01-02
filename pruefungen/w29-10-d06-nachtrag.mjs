/* ==========================================================================
   Bewusste Abweichung (W29-10 / D-06: demo-ma silent loss):
   - src/App.jsx: uebergibt zugang={SP.zugangsdaten()} an <Anmeldung>.
   - src/ansichten/anmeldung.jsx: akzeptiert zugang = null und bindet
     die eigene Rolle strikt an sitzung.person ohne stillen Rueckfall.
   Nimmt exakt diese Stellen woertlich zurueck (jeweils genau einmal,
   sonst Fehler). Verhalten: pruefungen/w29-10-demo-ma-silent-loss.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    [
      "  if (!db.session) return (<><style>{bauStyles()}</style><Anmeldung db={db} onLogin={akt.anmelden} zugang={SP.zugangsdaten()} /></>);\n  if (!sitz) return (<><style>{bauStyles()}</style><Anmeldung db={db} onLogin={akt.anmelden} zugang={SP.zugangsdaten()} /></>);",
      "  if (!db.session) return (<><style>{bauStyles()}</style><Anmeldung db={db} onLogin={akt.anmelden} /></>);\n  if (!sitz) return (<><style>{bauStyles()}</style><Anmeldung db={db} onLogin={akt.anmelden} /></>);",
    ],
  ],
  "src/ansichten/anmeldung.jsx": [
    [
      "export function Anmeldung({ db, onLogin, zugang = null }) {",
      "export function Anmeldung({ db, onLogin }) {",
    ],
    [
      "  const [recht, setRecht] = useState(null);\n  const zugangsRolle = zugang && typeof zugang.rolle === \"string\" ? zugang.rolle : null;\n  const sitzungsPersonId = zugang && zugang.person !== null && zugang.person !== undefined && String(zugang.person) !== \"\"\n    ? String(zugang.person)\n    : null;\n  const proRolle = m && Array.isArray(m.personen)\n    ? ROLLEN.filter((r) => r.id !== \"betreiber\").map((r) => ({\n      r,\n      /* D-06: Ist die Sitzung an eine Person gebunden (z. B. demo-klinik-ma -> pk-pf-02),\n         für deren Rolle strikt diese Person wählen — nie still auf eine andere ausweichen. */\n      person: sitzungsPersonId && r.id === zugangsRolle\n        ? m.personen.find((p) => p && String(p.id) === sitzungsPersonId && p.rolle === r.id && p.status === \"aktiv\")\n        : m.personen.find((p) => p && p.rolle === r.id && p.status === \"aktiv\"),\n    }))\n    : [];",
      "  const [recht, setRecht] = useState(null);\n  const proRolle = m && Array.isArray(m.personen)\n    ? ROLLEN.filter((r) => r.id !== \"betreiber\").map((r) => ({\n      r, person: m.personen.find((p) => p.rolle === r.id && p.status === \"aktiv\") }))\n    : [];",
    ],
  ],
});

export function ohneW2910D06(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W29-10-D06 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
