/* Bewusste Abweichung von gepinntem Quelltext (N14-REST, 13.12.2026): src/ansichten/speicherlage.jsx bekommt die Lagen
   „abgewiesen“ und „zuViel“ (reine Daten, kein Markup, kein Stil) und unter
   der Code-Anmeldung die Konto-Anmeldung (KontoNeuAnmeldung, ohne eigenen Stil). Verhalten: pruefungen/speicherfaelle-n14.test.js. */
const NACHTRAG = Object.freeze({
 "src/ansichten/speicherlage.jsx": [
  [
   "  /* N14-REST: eine Absage zum Inhalt (Personalnummer, Startsaldo, ungültiger Wert). Derselbe Stand scheiterte wieder. */\n  abgewiesen: {\n    titel: \"Der Server hat die Änderung nicht angenommen — sie ist nicht gespeichert\",\n    text: \"Gespeichert wurde nichts, auch keine andere Änderung seit dem letzten Speichern. Der Grund steht unten. \"\n      + \"Korrigiere die Angabe — das nächste Speichern nimmt dann alle Änderungen mit. Oder verwirf die nicht gespeicherten \"\n      + \"Änderungen und lade neu; sichere sie vorher bei Bedarf als Datei.\",\n    verwerfen: true,\n  },\n  zuViel: {\n    titel: \"Gerade zu viele Anfragen — die letzten Änderungen sind noch nicht gespeichert\",\n    text: \"Warte einen Moment und sende dann noch einmal. Die Änderungen bleiben in diesem Reiter erhalten.\",\n    nochmal: true,\n  },\n",
   ""
  ],
  [
   "\"stempelStand\", \"ausnahmeZurueck\", \"abgewiesen\"]);",
   "\"stempelStand\", \"ausnahmeZurueck\"]);"
  ],
  [
   "          <KontoNeuAnmeldung onAngemeldet={async () => {\n            const erg = await SP.nochmalSchreiben();\n            if (erg.fremd) fremdVerworfen(melde);\n            else if (erg.ok) { aufGeloest(); melde(\"Angemeldet und gespeichert.\"); }\n            else melde(\"Angemeldet — das Speichern hat trotzdem nicht geklappt.\");\n          }} />\n",
   ""
  ],
  [
   "/* N14-REST: Nach dem Sitzungsende mit dem Konto (E-Mail und Passwort, ggf. zweiter Faktor) wieder anmelden, ohne die\n   Eingaben zu verlieren. Nur die vorhandenen Wege (/api/account/anmelden, mitgliedschaften, betrieb); ob die neue\n   Arbeitssitzung zum selben Raum und zur selben Person gehört, prüft speicher.js vor der Übernahme. Die Felder stehen\n   ohne eigenen Stil in der Knopfzeile der Leiste. */\nexport const KONTO_FREMD_TEXT = \"Dieser Arbeitsbereich gehört nicht zur bisherigen Anmeldung. Es wurde nichts gesendet — \"\n  + \"deine Änderungen liegen weiter hier.\";\nexport const KONTO_UNKLAR_TEXT = \"Die Anmeldung ließ sich nicht prüfen. Es wurde nichts gesendet. Versuche es noch einmal oder \"\n  + \"sichere die Änderungen als Datei.\";\n\n/** @param {{ onAngemeldet: () => Promise<void> }} p */\nfunction KontoNeuAnmeldung({ onAngemeldet }) {\n  const [offen, setOffen] = useState(false);\n  const [email, setEmail] = useState(\"\");\n  const [passwort, setPasswort] = useState(\"\");\n  const [zf, setZf] = useState(null);\n  const [liste, setListe] = useState(null);\n  const [laeuft, setLaeuft] = useState(false);\n  const [fehler, setFehler] = useState(null);\n\n  const fuehreAus = async (fn) => {\n    if (laeuft) return;\n    setLaeuft(true); setFehler(null);\n    try { await fn(); }\n    catch (e) {\n      if (e && (e.zweifaktor === \"erforderlich\" || e.zweifaktor === \"falsch\")) setZf((v) => (v === null ? \"\" : v));\n      setFehler(String((e && e.message) || e));\n    }\n    finally { setLaeuft(false); }\n  };\n  const oeffnen = async (raum, einziger) => {\n    const erg = await SP.kontoSitzungUebernehmen((await KONTO.betriebOeffnen(raum)).token);\n    if (erg === \"ok\") { setListe(null); await onAngemeldet(); return; }\n    /* Falsches Konto: dessen Kontositzung nicht auf diesem Gerät stehen lassen. */\n    if (erg === \"fremd\" && einziger) { await KONTO.abmelden().catch(() => {}); setListe(null); }\n    setFehler(erg === \"fremd\" ? KONTO_FREMD_TEXT : KONTO_UNKLAR_TEXT);\n  };\n  const anmelden = () => {\n    if (!email.trim() || !passwort) return;\n    fuehreAus(async () => {\n      await KONTO.anmelden(email.trim(), passwort, zf && zf.trim() ? zf.trim() : undefined);\n      const m = await KONTO.mitgliedschaften();\n      setPasswort(\"\"); setZf(null);\n      if (m.length === 1) await oeffnen(m[0].raum, true);\n      else if (m.length) setListe(m);\n      else setFehler(KONTO_FREMD_TEXT);\n    });\n  };\n  const eingabe = (e) => { if (e.key === \"Enter\" && !e.nativeEvent.isComposing) anmelden(); };\n\n  if (!offen) return <Btn size=\"sm\" kind=\"quiet\" onClick={() => setOffen(true)}>Mit E-Mail und Passwort anmelden</Btn>;\n  return (<>\n    {liste ? liste.map((m) => (\n      <Btn key={m.raum} size=\"sm\" disabled={laeuft} onClick={() => fuehreAus(() => oeffnen(m.raum, false))}>{m.name || m.raum}</Btn>\n    )) : (<>\n      <Inp type=\"email\" autoComplete=\"username\" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={eingabe}\n        placeholder=\"E-Mail\" aria-label=\"E-Mail\" />\n      <Inp type=\"password\" autoComplete=\"current-password\" value={passwort} onChange={(e) => setPasswort(e.target.value)}\n        onKeyDown={eingabe} placeholder=\"Passwort\" aria-label=\"Passwort\" />\n      {zf !== null && <Inp value={zf} {...CODEFELD} onChange={(e) => setZf(e.target.value)} onKeyDown={eingabe}\n        placeholder=\"Code aus der App\" aria-label=\"Code aus der App\" />}\n      <Btn size=\"sm\" disabled={laeuft || !email.trim() || !passwort} onClick={anmelden}>\n        {laeuft ? \"Läuft …\" : \"Mit Konto anmelden und senden\"}</Btn>\n    </>)}\n    {fehler && <span role=\"status\">{fehler}</span>}\n  </>);\n}\n\n",
   ""
  ],
  [
   "import * as KONTO from \"../lib/konto-api.js\";\n",
   ""
  ]
 ]
});

export function ohneSpeicherfaelle(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Speicherfälle-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
