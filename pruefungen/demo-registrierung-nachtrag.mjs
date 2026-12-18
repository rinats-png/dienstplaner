/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): Demo-Registrierung
   (18.12.2026, Paket B1). Die Oberfläche liegt in src/komponenten/demo-registrierung.jsx; in den inventarisierten Dateien
   stehen nur Einbindungen, ZEILENGLEICH (angehängt an oder eingesetzt in vorhandene Zeilen, +0 Zeilen):

     src/konto.jsx                   Import, Auswahl DemoRegistrieren statt Registrieren (nur wenn der Server das Angebot als
                                     Demo kennzeichnet), Text „Demo-Konto registrieren“, Branchenwahl vor dem Knopf des Testbetriebs
     src/ansichten/selbststarts.jsx  Kennzeichen „Demo“ in der Betreiberliste

   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Verhalten: pruefungen/demo-registrierung.test.js.
   ========================================================================== */
export const NACHTRAG_DEMO_REGISTRIERUNG = Object.freeze({
  "src/konto.jsx": Object.freeze([
    [' import { DemoRegistrieren, BrancheWahl } from "./komponenten/demo-registrierung.jsx";', ""],
    [': angebot && angebot.demo === true ? <DemoRegistrieren F={F} api={api} angebot={angebot} onAnmelden={() => setModus("anmelden")} /> : <Registrieren F={F} api={api} angebot={angebot} onAnmelden={() => setModus("anmelden")} />}',
      ': <Registrieren F={F} api={api} angebot={angebot} onAnmelden={() => setModus("anmelden")} />}'],
    ['{angebot && angebot.demo === true ? "Demo-Konto registrieren" : "Konto registrieren"}</button>)}', 'Konto registrieren</button>)}'],
    ['{modus === "anmelden" ? "Mit E-Mail anmelden" : angebot && angebot.demo === true ? "Demo-Konto registrieren" : "Konto registrieren"}',
      '{modus === "anmelden" ? "Mit E-Mail anmelden" : "Konto registrieren"}'],
    ['<BrancheWahl F={F} api={api} /><button type="button" disabled={!aktiv}', '<button type="button" disabled={!aktiv}'],
  ]),
  "src/ansichten/selbststarts.jsx": Object.freeze([
    [' {s.demo === true && <Pill size="sm">Demo</Pill>}', ""],
  ]),
});

/** Nimmt die Einbindungen der Demo-Registrierung zurück; andere Dateien bleiben unberührt. */
export function ohneDemoRegistrierung(datei, text) {
  const liste = NACHTRAG_DEMO_REGISTRIERUNG[datei];
  if (!liste) return text;
  return liste.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Demo-Registrierung-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 40)}`);
    return t.replace(neu, () => alt);
  }, text);
}
