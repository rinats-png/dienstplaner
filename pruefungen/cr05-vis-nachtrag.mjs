/* ==========================================================================
   CR-05-VIS-FIX Nachtrag (20.12.2026): exakt reversible Rückrechnung für die
   rein gestalterischen Korrekturen in:
     - src/ansichten/betreiberdetail.jsx: 2×2-Raster min(100%,420px) und
       zweizeilige Paket-Abrechnungszeile (0 Farb-/Formliterale, 4 Radien
       var(--v4-r-klein) unverändert).
     - src/ansichten/preisgestaltung.jsx: Inklusivpaket-Auswahl einspaltig
       volle Kartenbreite (0 Farb-/Formliterale).
     - src/ansichten/betreibermandanten.jsx: Import betreiber-mobil.css,
       .c15-bm-seite/.c15-bm-kpis, KpiRow min={150} sowie getrennte 5+2-Raster
       ohne 6+1-Waise (0 Farb-/Formliterale, Monatspreis-Kachel C.bg und
       Rollenkürzel var(--v4-r-klein) unverändert).
   Jede Ersetzung muss exakt einmal greifen (sonst Error), sodass alle älteren
   Byte-Pins unverändert weiter gegen die Basis prüfen.
   ========================================================================== */
const ERSATZ = Object.freeze({
  "src/ansichten/betreiberdetail.jsx": [
    [
      `<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))", gap: 18 }}>`,
      `<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 18 }}>`,
    ],
    [
      `              <div key={pk.id} style={{ display: "grid", gridTemplateColumns: "24px minmax(0, 1fr)", gap: "4px 10px", alignItems: "start", marginBottom: 11 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>{pk.abgelaufen ? "−" : "+"}</span>
                <div style={{ minWidth: 0, display: "grid", gap: 6 }}>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
                    <span style={{ fontSize: 13.5, color: C.dim, flex: 1, minWidth: 0, lineHeight: 1.4, overflowWrap: "anywhere" }}>Paket {pk.name}
                      {nichtBerechnet
                        && <span style={{ color: C.dimmer }}> · {paketAnzeige(pk.id, { pilot: p.pilot,
                          zustimmungFehlt: (p.paketeOhneGrund || []).some((x) => x.id === pk.id) })} Nicht berechnet. Keine Zahlungsaufforderung.</span>}
                      {frei && <span style={{ color: C.dimmer }}> · in der Stufe enthalten</span>}
                      {enthalten && <span style={{ color: C.dimmer }}> · {pk.id === "pflege" && p.pakete.some((x) => x.id === "klinik" && !(p.paketeNichtBerechnet || []).some((y) => y.id === "klinik"))
                        ? "in Klinik enthalten (kein 2. Inklusivplatz)"
                        : "in anderem Paket enthalten"}</span>}
                      {kuendigung && \` · gekündigt zum \${kuendigung.zum} (aktiv bis \${kuendigung.bis})\`}</span>
                    <span style={{ fontSize: 13.5, minWidth: 76, flexShrink: 0, whiteSpace: "nowrap", textAlign: "right", ...NUM }}>
                      {nichtBerechnet || frei || enthalten ? eur(0) : eur(pk.aufpreis)}</span>
                  </div>
                  {(kuendigungRuecknehmbar || (!kuendigung && !pk.abgelaufen && Array.isArray(m.pakete) && m.pakete.includes(pk.id))) && (
                    <div style={{ display: "flex", justifyContent: "flex-start" }}>
                      {kuendigungRuecknehmbar ? (
                        <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigungZuruecknehmen(m.id, pk.id)}>Kündigung zurücknehmen</Btn>
                      ) : (
                        <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigenZumMonatsende(m.id, pk.id)}>Zum Monatsende kündigen</Btn>
                      )}
                    </div>
                  )}
                </div>
              </div>);`,
      `              <div key={pk.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>{pk.abgelaufen ? "−" : "+"}</span>
                <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>Paket {pk.name}
                  {nichtBerechnet
                    && <span style={{ color: C.dimmer }}> · {paketAnzeige(pk.id, { pilot: p.pilot,
                      zustimmungFehlt: (p.paketeOhneGrund || []).some((x) => x.id === pk.id) })} Nicht berechnet. Keine Zahlungsaufforderung.</span>}
                  {frei && <span style={{ color: C.dimmer }}> · in der Stufe enthalten</span>}
                  {enthalten && <span style={{ color: C.dimmer }}> · {pk.id === "pflege" && p.pakete.some((x) => x.id === "klinik" && !(p.paketeNichtBerechnet || []).some((y) => y.id === "klinik"))
                    ? "in Klinik enthalten (kein 2. Inklusivplatz)"
                    : "in anderem Paket enthalten"}</span>}
                  {kuendigung && \` · gekündigt zum \${kuendigung.zum} (aktiv bis \${kuendigung.bis})\`}</span>
                {kuendigungRuecknehmbar ? (
                  <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigungZuruecknehmen(m.id, pk.id)}>Kündigung zurücknehmen</Btn>
                ) : !kuendigung && !pk.abgelaufen && Array.isArray(m.pakete) && m.pakete.includes(pk.id) ? (
                  <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigenZumMonatsende(m.id, pk.id)}>Zum Monatsende kündigen</Btn>
                ) : null}
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>
                  {nichtBerechnet || frei || enthalten ? eur(0) : eur(pk.aufpreis)}</span>
              </div>);`,
    ],
  ],
  "src/ansichten/preisgestaltung.jsx": [
    [
      `<div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>`,
      `<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,210px),1fr))", gap: 12 }}>`,
    ],
  ],
  "src/ansichten/betreibermandanten.jsx": [
    [
      `import { paketKuendigung, paketGekuendigtZum, paketTag } from "../../server/lib/paketstand.mjs";\nimport "../crystal15/betreiber-mobil.css";`,
      `import { paketKuendigung, paketGekuendigtZum, paketTag } from "../../server/lib/paketstand.mjs";`,
    ],
    [
      `  return (
    <div className="c15-bm-seite">
      <H1 sub="Je Kunde ein Mandant und eine Stufe. Was den Preis bewegt, entscheidet der Kunde selbst — ein zusätzlicher Planer-Zugang oder ein Standort über dem Kontingent. Identitätsklärung der Leitungen: unter „Selbststarts“."
        right={<Btn kind="primary" onClick={() => setNeu(true)}>Mandant anlegen</Btn>}>Mandanten</H1>

      <div className="c15-bm-kpis">
      <KpiRow min={150}>
        <Kpi label="Wiederkehrender Umsatz" value={eur0(mrr)} unit="/ Monat" tone="accent"
          sub={\`\${sichten.filter((s) => s.preis.zahlt).length} von \${sichten.length} zahlend\`} />
        <Kpi label="Zusatz-Planer" value={zahl(zusatzPlaner)} sub="über alle Mandanten hinweg" />
        <Kpi label="Zuschlagspflichtige Standorte" value={zahl(zuschlagsstandorte)} sub="über dem jeweiligen Kontingent" />
        <Kpi label="Jahreswert" value={eur0(mrr * 12)} sub="bei unverändertem Bestand" />
      </KpiRow>
      </div>`,
      `  return (
    <div>
      <H1 sub="Je Kunde ein Mandant und eine Stufe. Was den Preis bewegt, entscheidet der Kunde selbst — ein zusätzlicher Planer-Zugang oder ein Standort über dem Kontingent. Identitätsklärung der Leitungen: unter „Selbststarts“."
        right={<Btn kind="primary" onClick={() => setNeu(true)}>Mandant anlegen</Btn>}>Mandanten</H1>

      <KpiRow>
        <Kpi label="Wiederkehrender Umsatz" value={eur0(mrr)} unit="/ Monat" tone="accent"
          sub={\`\${sichten.filter((s) => s.preis.zahlt).length} von \${sichten.length} zahlend\`} />
        <Kpi label="Zusatz-Planer" value={zahl(zusatzPlaner)} sub="über alle Mandanten hinweg" />
        <Kpi label="Zuschlagspflichtige Standorte" value={zahl(zuschlagsstandorte)} sub="über dem jeweiligen Kontingent" />
        <Kpi label="Jahreswert" value={eur0(mrr * 12)} sub="bei unverändertem Bestand" />
      </KpiRow>`,
    ],
    [
      `              <div style={{ display: "grid", gap: 12, marginTop: 20 }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 154px),1fr))", gap: 12 }}>
                {ROLLEN.filter((r) => !r.extern).map((r) => {
                  const z = s.zugaenge[r.id] || 0;
                  const planerZeile = r.id === "planer";
                  return (
                    <div key={r.id} className="karte" style={{ padding: "12px 11px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 7 }}>
                        <span style={{ width: 21, height: 21, flexShrink: 0, borderRadius: "var(--v4-r-klein)", background: \`\${r.farbe}1E\`, color: lesbar(r.farbe),
                          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700 }}>{r.kurz}</span>
                        <span style={{ fontSize: 11.5, color: C.dim, minWidth: 0, overflowWrap: "anywhere", hyphens: "auto", lineHeight: 1.25 }}>{r.label}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 5 }}>
                        <span style={{ fontSize: 22, fontWeight: 650, ...NUM }}>{z}</span>
                        <span style={{ fontSize: 11, color: C.dimmer, ...NUM }}>
                          {planerZeile
                            ? (s.preis.zusatzPlaner > 0 ? \`\${s.preis.zusatzPlaner} zusätzlich\` : "im Kontingent")
                            : "kostenfrei"}</span>
                      </div>
                    </div>);
                })}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 220px),1fr))", gap: 12 }}>
                <div className="karte" style={{ padding: "12px 14px" }}>
                  <div style={{ fontSize: 11.5, color: C.dim, marginBottom: 7 }}>Standorte</div>
                  <div style={{ fontSize: 22, fontWeight: 650,
                    color: s.preis.standortzuschlaege.posten.length ? C.warn : C.text, ...NUM }}>
                    {s.standorte}<span style={{ fontSize: 12, color: C.dimmer, fontWeight: 400 }}>
                      /{s.preis.stufe.standorteInklusive} inkl.</span></div>
                </div>
                <div className="karte" style={{ padding: "12px 14px", background: C.bg }}>
                  <div style={{ fontSize: 11.5, color: C.dim, marginBottom: 7 }}>Monatspreis</div>
                  <div style={{ fontSize: 20, fontWeight: 650, color: s.preis.zahlt ? C.accent : C.dimmer, ...NUM }}>{eur(s.preis.gesamt)}</div>
                  <div style={{ fontSize: 10.5, color: C.dimmer, marginTop: 3, ...NUM }}>
                    {eur(s.preis.grund)} Grund
                    {s.preis.summePlaner > 0 ? \` + \${eur(s.preis.summePlaner)} Planer\` : ""}
                    {s.preis.summeStandorte > 0 ? \` + \${eur(s.preis.summeStandorte)} Standort\` : ""}
                    {s.preis.summePakete > 0 ? \` + \${eur(s.preis.summePakete)} Paket\` : ""}
                    {hatPaketKuendigung(s) ? " · Kündigung vorgemerkt" : ""}</div>
                </div>
                </div>
              </div>`,
      `              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 154px),1fr))", gap: 14, marginTop: 20 }}>
                {ROLLEN.filter((r) => !r.extern).map((r) => {
                  const z = s.zugaenge[r.id] || 0;
                  const planerZeile = r.id === "planer";
                  return (
                    <div key={r.id} className="karte" style={{ padding: "12px 11px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 7 }}>
                        <span style={{ width: 21, height: 21, flexShrink: 0, borderRadius: "var(--v4-r-klein)", background: \`\${r.farbe}1E\`, color: lesbar(r.farbe),
                          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700 }}>{r.kurz}</span>
                        <span style={{ fontSize: 11.5, color: C.dim, minWidth: 0, overflowWrap: "anywhere", hyphens: "auto", lineHeight: 1.25 }}>{r.label}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 5 }}>
                        <span style={{ fontSize: 22, fontWeight: 650, ...NUM }}>{z}</span>
                        <span style={{ fontSize: 11, color: C.dimmer, ...NUM }}>
                          {planerZeile
                            ? (s.preis.zusatzPlaner > 0 ? \`\${s.preis.zusatzPlaner} zusätzlich\` : "im Kontingent")
                            : "kostenfrei"}</span>
                      </div>
                    </div>);
                })}
                <div className="karte" style={{ padding: "12px 14px" }}>
                  <div style={{ fontSize: 11.5, color: C.dim, marginBottom: 7 }}>Standorte</div>
                  <div style={{ fontSize: 22, fontWeight: 650,
                    color: s.preis.standortzuschlaege.posten.length ? C.warn : C.text, ...NUM }}>
                    {s.standorte}<span style={{ fontSize: 12, color: C.dimmer, fontWeight: 400 }}>
                      /{s.preis.stufe.standorteInklusive} inkl.</span></div>
                </div>
                <div className="karte" style={{ padding: "12px 14px", background: C.bg }}>
                  <div style={{ fontSize: 11.5, color: C.dim, marginBottom: 7 }}>Monatspreis</div>
                  <div style={{ fontSize: 20, fontWeight: 650, color: s.preis.zahlt ? C.accent : C.dimmer, ...NUM }}>{eur(s.preis.gesamt)}</div>
                  <div style={{ fontSize: 10.5, color: C.dimmer, marginTop: 3, ...NUM }}>
                    {eur(s.preis.grund)} Grund
                    {s.preis.summePlaner > 0 ? \` + \${eur(s.preis.summePlaner)} Planer\` : ""}
                    {s.preis.summeStandorte > 0 ? \` + \${eur(s.preis.summeStandorte)} Standort\` : ""}
                    {s.preis.summePakete > 0 ? \` + \${eur(s.preis.summePakete)} Paket\` : ""}
                    {hatPaketKuendigung(s) ? " · Kündigung vorgemerkt" : ""}</div>
                </div>
              </div>`,
    ],
  ],
});

export function ohneCr05VisNachtrag(datei, text) {
  const stellen = ERSATZ[datei];
  if (!stellen) return text;
  let aus = text;
  for (const [neu, alt] of stellen) {
    if (aus.split(neu).length !== 2) {
      throw new Error(`cr05-vis-nachtrag: ${datei}: erwartete Stelle fehlt oder ist nicht eindeutig`);
    }
    aus = aus.replace(neu, () => alt);
  }
  return aus;
}
