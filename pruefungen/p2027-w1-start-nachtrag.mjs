/* P2027-W1-APP-START (19.12.2026): Genau umkehrbare Rückrechnung für die
   Start- und Splash-Optimierung in src/main.jsx und src/startbild.jsx.
   Kein Form-/Farbliteral, kein neuer Inline-Stil, keine geänderten Feld- oder ARIA-Attribute:
     - src/main.jsx: App.jsx per React.lazy() + Suspense nachladen (sofortiges Preload bei aktiver Sitzung,
       verzögertes Hintergrund-Preload nach dem Einstiegs-Render) und Reise-Fallback 180 ms statt 1200 ms.
     - src/startbild.jsx: künstliche 2,7 s + 1,2 s Mindestwartezeit entfernt (zaesur: 0, fahrt: 180,
       T_RUHIG ohne Haltezeit); Crystal-Marke bleibt während echter Ladezeit sichtbar und wird bei Abgang
       sauber eingeblendet bzw. das Canvas ausgehängt.
     - src/App.jsx (Phase 3 First-Paint > 250 MA, +18 Zeilen): verzögerte Berechnung des
       Prüfzählers in der Seitenleiste (setTimeout 350 ms) ohne Stil-/Farb-/Form-/Attributänderung. */

const PAARE = Object.freeze({
  "src/main.jsx": Object.freeze([
    [
      'const appLaden = () => import("./App.jsx");\nconst App = React.lazy(appLaden);\nif (SP.angemeldet()) appLaden();\nelse if (typeof window !== "undefined") setTimeout(() => { appLaden().catch(() => {}); }, 600);',
      'import App from "./App.jsx";',
    ],
    [
      '  if (an && !verifizieren) return <><React.Suspense fallback={null}><App /></React.Suspense>{EINLADUNG_BEIM_ANGEMELDETEN && <EinladungWaehrendAnmeldung F={C} />}</>;',
      '  if (an && !verifizieren) return <><App />{EINLADUNG_BEIM_ANGEMELDETEN && <EinladungWaehrendAnmeldung F={C} />}</>;',
    ],
    [
      "  const reise = enthuellung || 180;",
      "  const reise = enthuellung || 1200;",
    ],
  ]),
  "src/startbild.jsx": Object.freeze([
    [
      `const T = {
  auf: 100,           // Bildpunkte werden sofort sichtbar
  wanderVon: 0,       // frühester Start einer Wanderung
  wanderBis: 120,     // spätester Start
  flug: 220,          // Dauer je Bildpunkt
  ruhe: 340,          // ab hier steht alles still  (wanderBis + flug)
  blendeVon: 200,     // Kreuzblende Canvas → Vektor
  blendeBis: 320,
  wortVon: 160, wortBis: 300,
  zaesur: 0,          // Keine künstliche Mindestwartezeit — sobald Daten bereit sind, sofort Abgang
  fahrt: 180,         // Kurze, weiche Reise/Blende auf die Kopfposition
  hinweisAb: 1200,    // Echter Ladehinweis, falls Daten länger brauchen
  aufgeben: 9000,     // danach gilt der Start als gescheitert
};

/* Reduzierte Bewegung: keine Wanderung, nur kurzes Aufblenden ohne Mindestwartezeit. */
const T_RUHIG = { auf: 60, halten: 0, fahrt: 100 };`,
      `const T = {
  auf: 220,           // Bildpunkte werden auf dem Ring sichtbar
  wanderVon: 180,     // frühester Start einer Wanderung
  wanderBis: 780,     // spätester Start
  flug: 980,          // Dauer je Bildpunkt
  ruhe: 1760,         // ab hier steht alles still  (wanderBis + flug)
  blendeVon: 1840,    // Kreuzblende Canvas → Vektor
  blendeBis: 2140,
  wortVon: 2140, wortBis: 2500,
  zaesur: 2700,       // Ende des Zusammensetzens, die Marke steht fertig
  fahrt: 1200,        // Reise auf die Kopfposition
  hinweisAb: 3300,    // erst ab hier ein Ladehinweis
  aufgeben: 9000,     // danach gilt der Start als gescheitert
};

/* Reduzierte Bewegung: keine Wanderung, nur Aufblenden. Das Zeitfenster
   fürs Laden bleibt dasselbe, verkürzt wird nur, was sich bewegt. */
const T_RUHIG = { auf: 180, halten: 400, fahrt: 260 };`,
    ],
    [
      '      if (!canvasWeg) { canvasWeg = true; setOhneCanvas(true); }\n      if (markeRef.current) markeRef.current.style.opacity = "1";\n',
      "",
    ],
  ]),
  "src/App.jsx": Object.freeze([
    [
      `  const zaehlerGross = typeof window !== "undefined" && !!sitz && sitz.rolle !== "betreiber"
    && Array.isArray(sitz.mandant && sitz.mandant.personen) && sitz.mandant.personen.length > 250;
  const zaehlerKey = zaehlerGross ? \`\${sitz.mandant.id}|\${sitz.person && sitz.person.id}|\${heute()}\` : null;
  const [pruefZaehlerAsync, setPruefZaehlerAsync] = useState(() => ({ key: null, n: 0 }));
  useEffect(() => {
    if (!zaehlerGross || !sitz || !sitz.mandant) return undefined;
    let aktiv = true;
    const t = setTimeout(() => {
      if (!aktiv) return;
      try {
        const n = befundeFuer(sitz, pruefen(sitz.mandant, heute(), addDays(heute(), 13))).filter((b) => b.schwere === "danger").length;
        setPruefZaehlerAsync({ key: zaehlerKey, n });
      } catch { /* Zähler sind Beiwerk */ }
    }, 350);
    return () => { aktiv = false; clearTimeout(t); };
  }, [zaehlerGross, zaehlerKey, sitz]);
`,
      "",
    ],
    [
      `      const bef = zaehlerGross
        ? (pruefZaehlerAsync.key === zaehlerKey ? pruefZaehlerAsync.n : 0)
        : befundeFuer(sitz, pruefen(m, heute(), addDays(heute(), 13))).filter((b) => b.schwere === "danger").length;`,
      '      const bef = befundeFuer(sitz, pruefen(m, heute(), addDays(heute(), 13))).filter((b) => b.schwere === "danger").length;',
    ],
    [
      "  }, [sitz, zaehlerGross, zaehlerKey, pruefZaehlerAsync]);",
      "  }, [sitz]);",
    ],
  ]),
});

export function ohneP2027W1Start(datei, text) {
  return (PAARE[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`P2027-W1-Start-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
