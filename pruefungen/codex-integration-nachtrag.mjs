/* ==========================================================================
   Bewusste Abweichung (Codex-Integration App #214, 01.01.2027 — Pakete 08b, 09b, 16, 17b):
   - src/main.jsx: Einstieg aus Website-Angebot/Vorführung (S3-08, 01.01–01.04, 02.01), keine Anmeldung/Buchung.
   - src/App.jsx: unveränderbare Rollenrechte (matrixRechtFest) sichtbar festgelegt (08.01).
   - src/ansichten/handbuch.jsx: Navigationsziel nur bei erreichbarem Ziel (56, oeffenbar).
   - src/ansichten/mobil.jsx: Ortung je Stempelart/Tagesort (06.02, PB-48, 78), Paket 11.
   - src/ansichten/import-datei.jsx: gemeinsame Bestätigung eindeutiger Personaltreffer, veraltete Prüfung (07.02 BE-06).
   Keine Radius-/Farbänderung; die Stellen sind Fachänderungen und werden wörtlich zurückgenommen (genau einmal,
   sonst Fehler), damit die Rückrechnung auf die V4-Basis weiter nur Radius- und Farbwerte misst.
   Verhalten: jeweilige Fachprüfungen der Pakete (pruefungen/v4-3b-* messen nur Form).
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/main.jsx": [
    [
      "import * as SP from \"./speicher.js\";\nimport { websiteEinstieg } from \"./lib/website-einstieg.js\";\nimport \"./schrift.css\";",
      "import * as SP from \"./speicher.js\";\nimport \"./schrift.css\";"
    ],
    [
      "  const [demos, setDemos] = useState(null);\n  const [website] = useState(() => !an && !SITZUNGSENDE_BEIM_START ? websiteEinstieg(window.location) : null);\n  const [demosOffen, setDemosOffen] = useState(website?.demo === true);\n  /* B-L4: nach dem Sitzungsende (src/app/sitzungsende.js) gleich die Anmeldung mit Code und dem Hinweis. */",
      "  const [demos, setDemos] = useState(null);\n  const [demosOffen, setDemosOffen] = useState(false);\n  /* B-L4: nach dem Sitzungsende (src/app/sitzungsende.js) gleich die Anmeldung mit Code und dem Hinweis. */"
    ],
    [
      "            </p>\n            {!betreiber && !mitCode && website && (!website.demo || demos?.length > 0) && (\n              <p className=\"c16-selbst-ruhig\">{website.text}{\" \"}\n                {!website.demo && <button type=\"button\" className=\"c16-preise-link\"\n                  onClick={(e) => { merkeAusloeser(e); setPreise(true); }}>Preise ansehen</button>}\n              </p>)}\n            {SITZUNGSENDE_BEIM_START && (",
      "            </p>\n            {SITZUNGSENDE_BEIM_START && ("
    ]
  ],
  "src/App.jsx": [
    [
      "import { wartendeVergaben } from \"./lib/offene-schichten.js\";\nimport { ROLLEN, rolle, mehrzahl, ROLLEN_VORGABE, rollenName, vertretungText, RECHTE_GRUPPEN, ALLE_RECHTE, FESTE_RECHTE, matrixRechtFest, rechteDerRolle } from \"./lib/rollen.js\";\nimport { urlaubshinweiseFaellig, urlaubshinweisAblauf, zustellungAusstehend } from \"./lib/zustellung.js\";",
      "import { wartendeVergaben } from \"./lib/offene-schichten.js\";\nimport { ROLLEN, rolle, mehrzahl, ROLLEN_VORGABE, rollenName, vertretungText, RECHTE_GRUPPEN, ALLE_RECHTE, FESTE_RECHTE, rechteDerRolle } from \"./lib/rollen.js\";\nimport { urlaubshinweiseFaellig, urlaubshinweisAblauf, zustellungAusstehend } from \"./lib/zustellung.js\";"
    ],
    [
      "                    const an = rechteDerRolle(m.matrix, r.id).includes(id), festesRecht = FESTE_RECHTE.includes(id),\n                      fest = matrixRechtFest(r.id, id);\n                    return (<td key={r.id} style={{ padding: \"10px 8px\", borderBottom: `1px solid ${C.lineSoft}`, textAlign: \"center\" }}>",
      "                    const an = rechteDerRolle(m.matrix, r.id).includes(id), festesRecht = FESTE_RECHTE.includes(id),\n                      fest = r.id === \"leitung\" || festesRecht;\n                    return (<td key={r.id} style={{ padding: \"10px 8px\", borderBottom: `1px solid ${C.lineSoft}`, textAlign: \"center\" }}>"
    ],
    [
      "                        title={festesRecht ? \"Verbindlich freigeben dürfen nur Leitung und Planung — nicht änderbar.\"\n                          : fest ? \"Dieses Recht ist für diese Rolle festgelegt.\"\n                          : `${rollenName(m, r.id)}: ${an ? \"erlaubt\" : \"nicht erlaubt\"}`}",
      "                        title={festesRecht ? \"Verbindlich freigeben dürfen nur Leitung und Planung — nicht änderbar.\"\n                          : fest ? \"Die Organisationsleitung hat immer alle Rechte.\"\n                          : `${rollenName(m, r.id)}: ${an ? \"erlaubt\" : \"nicht erlaubt\"}`}"
    ]
  ],
  "src/ansichten/handbuch.jsx": [
    [
      "import { HandbuchKacheln, HandbuchForm } from \"../komponenten/uebersichten-3.jsx\";\nimport { oeffenbar } from \"../komponenten/hilfe-regel.jsx\";\n",
      "import { HandbuchKacheln, HandbuchForm } from \"../komponenten/uebersichten-3.jsx\";\n\n"
    ],
    [
      "\n        {oeffenbar(kapZiel || a.ziel, sitz) && !suche && (\n          <div style={{ marginTop: 16 }}>",
      "\n        {(kapZiel || a.ziel) && !suche && (\n          <div style={{ marginTop: 16 }}>"
    ]
  ],
  "src/ansichten/import-datei.jsx": [
    [
      "import { erzeugeAblauf, aktionenFuer, AKTION_TEXT, dublettenText, istNamensVorschlag, unbestaetigteAktualisierungen, qualifikationenText } from \"../lib/import-ablauf.js\";\nimport { dateiHinweiseText, eindeutigeAktualisierungen } from \"../lib/import-ablauf.js\";\nimport { IMPORT_AUS_TEXT } from \"../lib/import-schnittstelle.js\";",
      "import { erzeugeAblauf, aktionenFuer, AKTION_TEXT, dublettenText, istNamensVorschlag, unbestaetigteAktualisierungen, qualifikationenText } from \"../lib/import-ablauf.js\";\nimport { dateiHinweiseText } from \"../lib/import-ablauf.js\";\nimport { IMPORT_AUS_TEXT } from \"../lib/import-schnittstelle.js\";"
    ],
    [
      "function Pruefen({ z, a, darfAnlegen = false }) {\n  if (z.veraltet) return (\n    <Card>\n      <Meldung z={z} />\n      <p>Die bisherigen Zuordnungen und Bestätigungen sind verfallen. Gleiche die Datei erneut mit dem Personalbestand ab.</p>\n      <Btn kind=\"primary\" disabled={z.laeuft} onClick={() => a.neuPruefen()}>{z.laeuft ? \"Wird geprüft …\" : \"Erneut abgleichen\"}</Btn>\n      <Btn kind=\"quiet\" disabled={z.laeuft} onClick={() => a.verwerfen()}>Andere Datei wählen</Btn>\n    </Card>);\n  const gemeinsam = eindeutigeAktualisierungen(z);\n  const offen = unbestaetigteAktualisierungen(z.entscheidungen, z.bestaetigungen);",
      "function Pruefen({ z, a, darfAnlegen = false }) {\n  const offen = unbestaetigteAktualisierungen(z.entscheidungen, z.bestaetigungen);"
    ],
    [
      "    </Card>\n    {gemeinsam.length > 1 && (\n      <Card>\n        <h3>Eindeutige Zuordnungen</h3>\n        <p>Für diese ausgewählten Zeilen stimmen Personalnummer, Vorname und Nachname mit dem Bestand überein.\n          Die Bestätigung gilt nur für die folgenden Personen. Die Änderungen prüfst du anschließend in der Vorschau.</p>\n        <ul>{gemeinsam.map((d) => (\n          <li key={d.datensatz}>Datensatz {d.datensatz} · Nr. {d.werte.personalnummer} · {d.werte.vorname} {d.werte.nachname} · {d.werte.einheit}</li>\n        ))}</ul>\n        <Btn disabled={z.laeuft} onClick={() => a.gemeinsamBestaetigen(gemeinsam)}>\n          Aktualisierung für diese {gemeinsam.length} Personen bestätigen\n        </Btn>\n      </Card>)}\n    {z.sammelZeilen?.length > 0 && <p role=\"status\">{z.sammelZeilen.length} Zuordnungen gemeinsam bestätigt.\n      Entferne bei Bedarf das Häkchen in der jeweiligen Zeile.</p>}\n    {klaeren > 0 && <div style={{ fontSize: 12.5, color: C.warn, marginTop: 10 }}>",
      "    </Card>\n    {klaeren > 0 && <div style={{ fontSize: 12.5, color: C.warn, marginTop: 10 }}>"
    ]
  ]
});

export function ohneCodexIntegration(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag CODEX-INTEGRATION in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
