/* ==========================================================================
   Bewusste Abweichung (PROD-18: Onboarding, Demo-Selector & Crystal 1.5 UX):
   - src/main.jsx:
     1) Unhandled Promise Rejection bei appLaden() beim Vorladen abgefangen.
     2) Kanonische Gruppierung (Klinik, Pflege, Produktion, Sicherheitsdienst),
        Tastaturnavigation (Pfeiltasten/Pos1/Ende), Fokus-Wiederherstellung nach
        Abweisung/Abbrechen und Crystal-1.5-Kartenklassen (.c15-demo-*) statt
        Inline-Hover-Mutation.
     3) Sichere Fehleraufbereitung (demoFehlerMeldung) gegen rohe Codes/JSON.
   - src/startbild.jsx:
     4) Synchrones Setzen von ohneVerbindungRef.current = true vor abgang() und
        Ladehinweis auch im Modus prefers-reduced-motion.
   - src/betreiber-2fa.jsx:
     5) absageText liefert stets klares Deutsch statt roher Statuscodes.
   Nimmt exakt diese Stellen woertlich zurueck (jeweils genau einmal).
   Verhalten: pruefungen/prod18-crystal-ux-polish.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/main.jsx": Object.freeze([
    Object.freeze([
      `const appLaden = () => import("./App.jsx");
const App = React.lazy(appLaden);
if (SP.angemeldet()) appLaden().catch(() => {});
let appVorab = SP.angemeldet();`,
      `const appLaden = () => import("./App.jsx");
const App = React.lazy(appLaden);
if (SP.angemeldet()) appLaden();
let appVorab = SP.angemeldet();`,
    ]),
    Object.freeze([
      `import { sitzungsendeBeobachten, sitzungsendeHinweisAbholen, sitzungsendeKontoweg } from "./app/sitzungsende.js";
import { AnwendungsFehlerSchutz, SwUpdateBanner } from "./komponenten/sw-update-banner.jsx";
import { demosGruppieren, demoKartenTastatur, demoFehlerMeldung } from "./lib/demo-auswahl.js";`,
      `import { sitzungsendeBeobachten, sitzungsendeHinweisAbholen, sitzungsendeKontoweg } from "./app/sitzungsende.js";
import { AnwendungsFehlerSchutz, SwUpdateBanner } from "./komponenten/sw-update-banner.jsx";`,
    ]),
    Object.freeze([
      `      const a = await fetch("/starten", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), branche, email: email.trim(), ...(nurLeitung ? {} : { rollen }),
          einwilligung: selbststartEinwilligung() }) });
      let d = null;
      try { d = await a.json(); } catch { /* keine JSON-Antwort */ }
      if (!a.ok || !d) throw new Error(demoFehlerMeldung((d && (d.text || d.fehler)) || "", "Das hat nicht geklappt. Bitte versuche es erneut."));
      setFertig(d);
    } catch (e) { setFehler(demoFehlerMeldung(e, "Das hat nicht geklappt. Bitte versuche es erneut.")); }`,
      `      const a = await fetch("/starten", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), branche, email: email.trim(), ...(nurLeitung ? {} : { rollen }),
          einwilligung: selbststartEinwilligung() }) });
      const d = await a.json();
      if (!a.ok) throw new Error(d.text || d.fehler || "Das hat nicht geklappt.");
      setFertig(d);
    } catch (e) { setFehler(e.message); }`,
    ]),
    Object.freeze([
      `  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [aktiverDemoId, setAktiverDemoId] = useState(null);
  const [begruessung, setBegruessung] = useState(null);`,
      `  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [begruessung, setBegruessung] = useState(null);`,
    ]),
    Object.freeze([
      `  const oeffne = (versprechen, demoId = null) => {
    appVorladen();
    setLaeuft(true); setAktiverDemoId(demoId); setFehler(null);
    versprechen
      .then((d) => { verlustHalter.leeren(); setAktiverDemoId(null); setBegruessung(d); setTimeout(() => setAn(true), 800); })
      .catch((e) => {
        /* W3: Pflicht ohne eingerichteten Faktor — Einrichtung aufklappen statt eines Codefelds ohne Code (anmeldeFaktorLage). */
        const lage = anmeldeFaktorLage(e);
        setFehler(demoFehlerMeldung(lage.text || e)); setLaeuft(false); setAktiverDemoId(null);
        /* Der Knopf war während der Prüfung gesperrt und verliert dabei den Fokus: nach einer Abweisung zurück ins Codefeld oder auf die geklickte Demo-Karte (Wiederholen ohne Maus). */
        if (!lage.codeFeld) setTimeout(() => {
          const feld = document.getElementById("code")
            || (demoId ? document.querySelector(\`button[data-demo-id="\${demoId}"]\`) : null);
          if (feld && typeof feld.focus === "function") feld.focus();
        }, 0);
        if (lage.codeFeld) { setZfNoetig(true); setZfCode(""); }
        if (lage.einrichtungOffen) setZfVerwalten(true); });
  };`,
      `  const oeffne = (versprechen) => {
    appVorladen();
    setLaeuft(true); setFehler(null);
    versprechen
      .then((d) => { verlustHalter.leeren(); setBegruessung(d); setTimeout(() => setAn(true), 800); })
      .catch((e) => {
        /* W3: Pflicht ohne eingerichteten Faktor — Einrichtung aufklappen statt eines Codefelds ohne Code (anmeldeFaktorLage). */
        const lage = anmeldeFaktorLage(e);
        setFehler(lage.text); setLaeuft(false);
        /* Der Knopf war während der Prüfung gesperrt und verliert dabei den Fokus: nach einer Abweisung zurück ins Codefeld (Wiederholen ohne Maus). */
        if (!lage.codeFeld) setTimeout(() => { const feld = document.getElementById("code"); if (feld) feld.focus(); }, 0);
        if (lage.codeFeld) { setZfNoetig(true); setZfCode(""); }
        if (lage.einrichtungOffen) setZfVerwalten(true); });
  };`,
    ]),
    Object.freeze([
      `  /* Nach Gruppen ordnen, damit zusammengehörige Zugänge beieinander stehen */
  const gruppenListe = demosGruppieren(demos);`,
      `  /* Nach Gruppen ordnen, damit zusammengehörige Zugänge beieinander stehen */
  const gruppen = {};
  for (const d of demos || []) {
    const g = d.gruppe || "Weitere";
    (gruppen[g] = gruppen[g] || []).push(d);
  }`,
    ]),
    Object.freeze([
      `              <button type="button" onClick={(e) => { merkeAusloeser(e); setSelbst(true); }} data-selbst-ausloeser="" className="v4-knopf-primaer"`,
      `              <button onClick={() => setSelbst(true)} data-selbst-ausloeser="" className="v4-knopf-primaer"`,
    ]),
    Object.freeze([
      `            {gruppenListe.map(([gruppe, liste], gi) => {
              const gruppenId = \`demo-gruppe-\${gi}\`;
              return (
              <section key={gruppe} aria-labelledby={gruppenId} className="c15-demo-gruppe">
                <h3 id={gruppenId} className="c15-demo-titel">{gruppe}</h3>
                <div className={\`c15-demo-raster\${liste.length > 1 ? " c15-demo-raster-mehr" : ""}\`}>
                  {liste.map((d) => {
                    const rollenTitel = ROLLENNAME[d.rolle] || d.rolle;
                    const betriebName = typeof d.name === "string" && d.name.trim() && d.name.trim() !== rollenTitel
                      ? d.name.trim() : null;
                    return (
                    <button key={d.id} type="button" disabled={laeuft}
                      data-demo-id={d.id}
                      aria-busy={aktiverDemoId === d.id ? "true" : undefined}
                      className="c15-demo-karte"
                      onKeyDown={demoKartenTastatur}
                      onClick={() => oeffne(SP.demoOeffnen(d.id, merken), d.id)}
                      style={{ borderRadius: "var(--v4-r-gross)",
                        transition: ruhig() ? "none" : "border-color .14s, background-color .14s" }}>
                      <span style={{ width: 40, height: 40, borderRadius: "var(--v4-r-mittel)", flexShrink: 0,
                        display: "flex", alignItems: "center", justifyContent: "center" }}
                        aria-hidden="true" className="c15-demo-kuerzel">
                        {(ROLLENNAME[d.rolle] || "?").slice(0, 2).toUpperCase()}</span>
                      <span className="c15-demo-inhalt">
                        <span className="c15-demo-rolle">
                          {rollenTitel}</span>
                        {betriebName && (
                          <span className="c15-demo-betrieb">{betriebName}</span>)}
                        <span className="c15-demo-hinweis">{d.hinweis || ROLLENTEXT[d.rolle] || ""}</span>
                      </span>
                      <span aria-hidden="true" className="c15-demo-pfeil"><Icon n="chevron-rechts" size={20} /></span>
                    </button>);
                  })}
                </div>
              </section>);
            })}`,
      `            {Object.entries(gruppen).map(([gruppe, liste]) => (
              <div key={gruppe} style={{ marginBottom: 30 }}>
                <h3 style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".10em",
                  textTransform: "uppercase", color: C.dim, margin: "0 0 12px" }}>{gruppe}</h3>
                <div style={{ display: "grid", gap: 10 }}>
                  {liste.map((d) => (
                    <button key={d.id} disabled={laeuft}
                      onClick={() => oeffne(SP.demoOeffnen(d.id, merken))}
                      style={{ display: "flex", alignItems: "center", gap: 16, width: "100%",
                        background: C.flaeche, border: \`1px solid \${C.line}\`, borderRadius: "var(--v4-r-gross)",
                        padding: "16px 18px", cursor: laeuft ? "default" : "pointer",
                        fontFamily: "inherit", textAlign: "left", color: C.text,
                        opacity: laeuft ? .5 : 1, transition: ruhig() ? "none" : "border-color .14s, background .14s" }}
                      onMouseEnter={(e) => { if (!laeuft) {
                        e.currentTarget.style.borderColor = C.accent;
                        e.currentTarget.style.background = C.accentLight; } }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.borderColor = C.line;
                        e.currentTarget.style.background = C.flaeche; }}>
                      <span style={{ width: 40, height: 40, borderRadius: "var(--v4-r-mittel)", flexShrink: 0,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        background: C.accentLight, color: C.accent, fontSize: 12.5, fontWeight: 700 }}>
                        {(ROLLENNAME[d.rolle] || "?").slice(0, 2).toUpperCase()}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: 15.5, fontWeight: 600 }}>
                          {ROLLENNAME[d.rolle] || d.rolle}</span>
                        <span style={{ display: "block", fontSize: 13, color: C.dim, marginTop: 3,
                          lineHeight: 1.45 }}>{d.hinweis || ROLLENTEXT[d.rolle] || ""}</span>
                      </span>
                      <span aria-hidden="true" style={{ color: C.dim, display: "flex", flexShrink: 0 }}><Icon n="chevron-rechts" size={20} /></span>
                    </button>))}
                </div>
              </div>))}`,
    ]),
    Object.freeze([
      `            <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, marginBottom: 8,
              cursor: "pointer", fontSize: 13.5, color: C.dim }}>
              <input type="checkbox" checked={merken}
                onChange={(e) => setMerken(e.target.checked)}
                style={{ width: 24, height: 24, accentColor: C.accent, cursor: "pointer", flexShrink: 0 }} />
              Zugang auf diesem Gerät merken
            </label>

            <button onClick={(e) => { merkeAusloeser(e); appVorladen(); setMitCode(true); setBetreiber(false); setFehler(null); }} data-code-ausloeser=""
              style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",
                fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "8px 0", minHeight: 44 }}>
              Ich habe einen Zugangscode
            </button>`,
      `            <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20,
              cursor: "pointer", fontSize: 13.5, color: C.dim }}>
              <input type="checkbox" checked={merken}
                onChange={(e) => setMerken(e.target.checked)}
                style={{ width: 18, height: 18, accentColor: C.accent, cursor: "pointer" }} />
              Zugang auf diesem Gerät merken
            </label>

            <button onClick={(e) => { merkeAusloeser(e); appVorladen(); setMitCode(true); setBetreiber(false); setFehler(null); }} data-code-ausloeser=""
              style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",
                fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "8px 0" }}>
              Ich habe einen Zugangscode
            </button>`,
    ]),
    Object.freeze([
      `              {zfNoetig && !betreiber && (
                <button type="button" onClick={() => { setZfVerwalten(true); if (!verlustSperre) setZfVerlust((n) => n + 1); }}
                  style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",
                    fontSize: 13.5, fontWeight: 600, cursor: "pointer", marginTop: 6, padding: "8px 0", minHeight: 44, display: "block",
                    textAlign: "left" }}>
                  Gerät oder Wiederherstellungscodes verloren?</button>)}`,
      `              {zfNoetig && !betreiber && (
                <button type="button" onClick={() => { setZfVerwalten(true); if (!verlustSperre) setZfVerlust((n) => n + 1); }}
                  style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",
                    fontSize: 13.5, fontWeight: 600, cursor: "pointer", marginTop: 6, padding: "4px 0", minHeight: 32, display: "block",
                    textAlign: "left" }}>
                  Gerät oder Wiederherstellungscodes verloren?</button>)}`,
    ]),
    Object.freeze([
      `              <label style={{ display: "flex", alignItems: "flex-start", gap: 10, marginTop: 18,
                cursor: "pointer", fontSize: 13.5, color: C.dim, lineHeight: 1.5 }}>
                <input type="checkbox" checked={merken}
                  onChange={(e) => setMerken(e.target.checked)}
                  style={{ width: 24, height: 24, marginTop: 1, accentColor: C.accent,
                    cursor: "pointer", flexShrink: 0 }} />`,
      `              <label style={{ display: "flex", alignItems: "flex-start", gap: 10, marginTop: 18,
                cursor: "pointer", fontSize: 13.5, color: C.dim, lineHeight: 1.5 }}>
                <input type="checkbox" checked={merken}
                  onChange={(e) => setMerken(e.target.checked)}
                  style={{ width: 18, height: 18, marginTop: 1, accentColor: C.accent,
                    cursor: "pointer", flexShrink: 0 }} />`,
    ]),
    Object.freeze([
      `              {demos && demos.length > 0 && (
                <button onClick={() => { const warB = betreiber; setMitCode(false); setBetreiber(false); setFehler(null); fokusZurueck(warB ? "[data-betreiber-ausloeser]" : "[data-code-ausloeser]"); }}
                  style={{ border: "none", background: "transparent", color: C.accent,
                    fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer",
                    marginTop: 8, padding: "8px 0", minHeight: 44, display: "block" }}>
                  Zurück zu den Testzugängen</button>)}`,
      `              {demos && demos.length > 0 && (
                <button onClick={() => { const warB = betreiber; setMitCode(false); setBetreiber(false); setFehler(null); fokusZurueck(warB ? "[data-betreiber-ausloeser]" : "[data-code-ausloeser]"); }}
                  style={{ border: "none", background: "transparent", color: C.accent,
                    fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer",
                    marginTop: 8, padding: "8px 0", display: "block" }}>
                  Zurück zu den Testzugängen</button>)}`,
    ]),
    Object.freeze([
      `            <button type="button" onClick={(e) => { merkeAusloeser(e); setKontoZuerst(false); setMitCode(true); setBetreiber(true); setFehler(null); }}`,
      `            <button onClick={() => { setKontoZuerst(false); setMitCode(true); setBetreiber(true); setFehler(null); }}`,
    ]),
  ]),
  "src/startbild.jsx": Object.freeze([
    Object.freeze([
      `        const frei = T_RUHIG.auf + T_RUHIG.halten;
        const los = datenBereit ? Math.max(frei, bereitAb) : null;
        if (los !== null && t >= los) { abgang(); return; }
        if (!hinweisAn && t >= T.hinweisAb) { hinweisAn = true; setHinweis(true); }
        if (t >= T.aufgeben) { ohneVerbindungRef.current = true; setOhneVerbindung(true); abgang(); return; }
        bild = requestAnimationFrame(schritt);
        return;`,
      `        const frei = T_RUHIG.auf + T_RUHIG.halten;
        const los = datenBereit ? Math.max(frei, bereitAb) : null;
        if (los !== null && t >= los) { abgang(); return; }
        if (t >= T.aufgeben) { setOhneVerbindung(true); abgang(); return; }
        bild = requestAnimationFrame(schritt);
        return;`,
    ]),
    Object.freeze([
      `      if (t >= T.zaesur) {
        if (datenBereit) { abgang(); return; }
        if (!hinweisAn && t >= T.hinweisAb) { hinweisAn = true; setHinweis(true); }
        if (t >= T.aufgeben) { ohneVerbindungRef.current = true; setOhneVerbindung(true); abgang(); return; }
      }`,
      `      if (t >= T.zaesur) {
        if (datenBereit) { abgang(); return; }
        if (!hinweisAn && t >= T.hinweisAb) { hinweisAn = true; setHinweis(true); }
        if (t >= T.aufgeben) { setOhneVerbindung(true); abgang(); return; }
      }`,
    ]),
  ]),
  "src/betreiber-2fa.jsx": Object.freeze([
    Object.freeze([
      `/** Die Meldung zu einer Absage — bei 429 mit der Wartezeit aus \`text\` statt nur „zu viele Anfragen“, nie rohe Statuscodes. */
export const absageText = (a) => {
  if (!a || typeof a !== "object") return "Der Vorgang konnte nicht abgeschlossen werden. Bitte versuche es erneut.";
  if (a.status === 429 && a.text) return \`Zu viele Versuche. \${a.text}\`;
  const kandidat = typeof a.fehler === "string" && a.fehler.trim() && !/^[A-Z0-9_-]{3,}$/.test(a.fehler.trim())
    ? a.fehler.trim()
    : (typeof a.text === "string" && a.text.trim() ? a.text.trim() : "");
  return kandidat || "Der Vorgang konnte nicht abgeschlossen werden. Bitte versuche es erneut.";
};`,
      `/** Die Meldung zu einer Absage — bei 429 mit der Wartezeit aus \`text\` statt nur „zu viele Anfragen“. */
export const absageText = (a) => (a.status === 429 && a.text ? \`Zu viele Versuche. \${a.text}\` : a.fehler || a.text || \`Fehler \${a.status}\`);`,
    ]),
  ]),
});

export function ohneProd18(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag PROD-18 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
