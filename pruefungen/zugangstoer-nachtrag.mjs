/* Zugangstor (12.12.2026), bewusste Abweichung für die V4-Rückrechnungen (main.jsx, betreiber-2fa.jsx, speicherlage.jsx):
   Meldung beim abgewiesenen Demozugang, Wartezeit bei 429 und Feld für den zweiten Faktor bei der Wiederanmeldung. Nur Logik und vorhandene Bausteine,
   keine Form- oder Farbwerte, keine Inline-Stile. Jedes Paar [neu, alt] wird genau einmal zurückgenommen.
   Prüfung: e2e/zugangstoer-weg-ins-konto.spec.mjs. */
const PAARE = {
  "src/main.jsx": [
    ["ZuruecksetzenSeite, EinwilligungFeld, Hinweis, Fehler, ", "ZuruecksetzenSeite, EinwilligungFeld, Hinweis, "],
    [`            {/* Sonst bliebe ein abgewiesener Demozugang (429, kein Netz) ohne jede Meldung. */}
            <Fehler text={fehler} F={C} />

`, ""],
    ["setMitCode(true); setBetreiber(false); setFehler(null); }}", "setMitCode(true); setBetreiber(false); }}"],
  ],
  "src/betreiber-2fa.jsx": [
    [`/** Die Meldung zu einer Absage — bei 429 mit der Wartezeit aus \`text\` statt nur „zu viele Anfragen“. */
export const absageText = (a) => (a.status === 429 && a.text ? \`Zu viele Versuche. \${a.text}\` : a.fehler || a.text || \`Fehler \${a.status}\`);

`, ""],
    ["else setMeldung(absageText(a));", "else setMeldung(a.fehler || a.text || `Fehler ${a.status}`);"],
  ],
  "src/ansichten/speicherlage.jsx": [
    [`import { CODEFELD } from "../lib/eingabefelder.js";
`, ""],
    [`  /* Zweiter Faktor: null, bis der Server ihn verlangt — ohne das Feld käme man hier nie wieder hinein. */
  const [zf, setZf] = useState(null);
`, ""],
    [`      await SP.anmelden(c, SP.wirdGemerkt(), zf && zf.trim() ? zf.trim() : undefined);
      setZf(null);
`, `      await SP.anmelden(c, SP.wirdGemerkt());
`],
    [`    } catch (e) {
      if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) setZf("");
      melde(String(e.message || e));
    }
`, `    } catch (e) { melde(String(e.message || e)); }
`],
    [`          {zf !== null && <Inp value={zf} {...CODEFELD} onChange={(e) => setZf(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && !laeuft) anmeldenUndSenden(); }}
            placeholder="Code aus der App" aria-label="Code aus der App" />}
`, ""],
  ],
};

export const ohneZugangstoer = (datei, t) => (PAARE[datei] || []).reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Zugangstor-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, t);
