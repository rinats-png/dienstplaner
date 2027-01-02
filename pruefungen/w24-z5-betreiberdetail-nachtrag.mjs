/* ==========================================================================
   W24-Z5-E2E Nachtrag: Rückrechnung für die beiden minimalen Fixes in
   src/ansichten/betreiberdetail.jsx (Commit 608f8b36a):
   1) Enterprise-Inklusivpaket / enthaltenes Paket zeigt 0,00 € mit Hinweis
      statt irreführendem Einzelpreis.
   2) Responsives Grid minmax(min(100%,340px),1fr) gegen Mobil-Überlauf.
   3) W31-PAKET-OPS: Vorgemerkte Paketkündigungen (`paketKuendigungen`) klar
      am Paket anzeigen und abgelaufene Pakete (`ym >= zum`) als 0,00 €
      ausweisen; optionales `ym`-Prop für Folgemonatsprüfung.
   4) W32-SELBST-FREIGABE: Knopf „Kündigung zurücknehmen“ bei laufender, noch
      nicht wirksamer Paketkündigung (`!pk.abgelaufen && !paketGekuendigtZum`).
   ========================================================================== */
const PAARE = [
  [
    `import { betreiberSicht, BRANCHEN, preis, stat } from "../lib/fachlogik.js";`,
    `import { betreiberSicht, BRANCHEN, stat } from "../lib/fachlogik.js";`,
  ],
  [
    `import { Preisgestaltung } from "./preisgestaltung.jsx";
import { paketVon } from "../stufen.js";
import { paketKuendigung, paketGekuendigtZum, paketTag } from "../../server/lib/paketstand.mjs";`,
    `import { Preisgestaltung } from "./preisgestaltung.jsx";`,
  ],
  [
    `export function BetreiberDetail({ db, akt, mandantId, zurueck, ym = null }) {
  const m = db.mandanten.find((x) => x.id === mandantId);
  if (!m) return null;
  const monat = ym || paketTag().slice(0, 7);
  const s = betreiberSicht(db, m);
  const p = ym ? preis(db, m, ym) : s.preis;
  const abgelaufenePakete = (Array.isArray(m.pakete) ? m.pakete : [])
    .filter((id) => id !== "kern" && !p.pakete.some((pk) => pk.id === id) && paketGekuendigtZum(m, id, monat))
    .map((id) => ({ id, name: paketVon(id).name, aufpreis: 0, abgelaufen: true }));
  const rgs = db.rechnungen.filter((r) => r.mandantId === m.id);`,
    `export function BetreiberDetail({ db, akt, mandantId, zurueck }) {
  const m = db.mandanten.find((x) => x.id === mandantId);
  if (!m) return null;
  const s = betreiberSicht(db, m);
  const p = s.preis;
  const rgs = db.rechnungen.filter((r) => r.mandantId === m.id);`,
  ],
  [
    `<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 18 }}>`,
    `<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))", gap: 18 }}>`,
  ],
  [
    `            {[...p.pakete, ...abgelaufenePakete].map((pk) => {
              const nichtBerechnet = (p.paketeNichtBerechnet || []).some((x) => x.id === pk.id);
              const frei = !nichtBerechnet && (p.paketeFrei || []).some((x) => x.id === pk.id);
              const enthalten = !nichtBerechnet && !frei && (p.paketeEnthalten || []).some((x) => x.id === pk.id);
              const kuendigung = paketKuendigung(m, pk.id);
              const kuendigungRuecknehmbar = !!kuendigung && !pk.abgelaufen && !paketGekuendigtZum(m, pk.id, monat);
              return (
              <div key={pk.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: 8, background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>{pk.abgelaufen ? "−" : "+"}</span>`,
    `            {p.pakete.map((pk) => (
              <div key={pk.id} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: 8, background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>+</span>`,
  ],
  [
    `          return t < 0 ? "Vertragsbeginn liegt in der Zukunft"
            : mo < 1 ? \`\${t} \${t === 1 ? "Tag" : "Tage"}\`
            : mo < 24 ? \`\${mo} \${mo === 1 ? "Monat" : "Monate"}\`
            : \`\${Math.floor(mo / 12)} \${Math.floor(mo / 12) === 1 ? "Jahr" : "Jahre"} \${mo % 12} \${mo % 12 === 1 ? "Monat" : "Monate"}\`;
        })()} />
        <Kpi label="Bisheriger Umsatz" value={eur0(db.rechnungen.filter((r) => r.mandantId === s.id)
          .reduce((a, r) => a + r.brutto, 0))} sub={(() => { const n = db.rechnungen.filter((r) => r.mandantId === s.id).length; return \`\${n} \${n === 1 ? "Rechnung" : "Rechnungen"}\`; })()} />
        <Kpi label="Organisationseinheiten" value={s.einheiten} sub={\`\${s.dienstarten} \${s.dienstarten === 1 ? "Dienstart" : "Dienstarten"}\`} />
        <Kpi label="Standorte" value={zahl(p.standorte)} sub={\`\${zahl(p.personen)} \${p.personen === 1 ? "Person" : "Personen"}\`} />`,
    `          return t < 0 ? "Vertragsbeginn liegt in der Zukunft"
            : mo < 1 ? \`\${t} Tage\` : mo < 24 ? \`\${mo} Monate\` : \`\${Math.floor(mo / 12)} Jahre \${mo % 12} Monate\`;
        })()} />
        <Kpi label="Bisheriger Umsatz" value={eur0(db.rechnungen.filter((r) => r.mandantId === s.id)
          .reduce((a, r) => a + r.brutto, 0))} sub={\`\${db.rechnungen.filter((r) => r.mandantId === s.id).length} Rechnungen\`} />
        <Kpi label="Organisationseinheiten" value={s.einheiten} sub={\`\${s.dienstarten} Dienstarten\`} />
        <Kpi label="Standorte" value={zahl(p.standorte)} sub={\`\${zahl(p.personen)} Personen\`} />`,
  ],
  [
    `                  {nichtBerechnet
                    && <span style={{ color: C.dimmer }}> · {paketAnzeige(pk.id, { pilot: p.pilot,
                      zustimmungFehlt: (p.paketeOhneGrund || []).some((x) => x.id === pk.id) })} Nicht berechnet. Keine Zahlungsaufforderung.</span>}
                  {frei && <span style={{ color: C.dimmer }}> · in der Stufe enthalten</span>}
                  {enthalten && <span style={{ color: C.dimmer }}> · in anderem Paket enthalten</span>}
                  {kuendigung && \` · gekündigt zum \${kuendigung.zum} (aktiv bis \${kuendigung.bis})\`}</span>
                {kuendigungRuecknehmbar ? (
                  <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigungZuruecknehmen(m.id, pk.id)}>Kündigung zurücknehmen</Btn>
                ) : !kuendigung && !pk.abgelaufen && Array.isArray(m.pakete) && m.pakete.includes(pk.id) ? (
                  <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigenZumMonatsende(m.id, pk.id)}>Zum Monatsende kündigen</Btn>
                ) : null}
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>
                  {nichtBerechnet || frei || enthalten ? eur(0) : eur(pk.aufpreis)}</span>
              </div>);
            })}`,
    `                  {(p.paketeNichtBerechnet || []).some((x) => x.id === pk.id)
                    && <span style={{ color: C.dimmer }}> · {paketAnzeige(pk.id, { pilot: p.pilot,
                      zustimmungFehlt: (p.paketeOhneGrund || []).some((x) => x.id === pk.id) })} Nicht berechnet. Keine Zahlungsaufforderung.</span>}</span>
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>
                  {(p.paketeNichtBerechnet || []).some((x) => x.id === pk.id) ? eur(0) : eur(pk.aufpreis)}</span>
              </div>))}`,
  ],
];

const PREISGESTALTUNG_PAAR = [
  `<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", gap: 10 }}>`,
  `<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>`,
];

const W_KIM_04_PAARE = [
  [
    `export function BetreiberDetail({ db, akt, mandantId, zurueck, ym = null, oeffneKiKosten = null }) {`,
    `export function BetreiberDetail({ db, akt, mandantId, zurueck, ym = null }) {`,
  ],
  [
    `          {typeof oeffneKiKosten === "function" && (
            <Btn kind="quiet" onClick={() => oeffneKiKosten(m.id)}>KI-Kosten &amp; Verbrauch öffnen</Btn>
          )}
`,
    ``,
  ],
];

export function ohneW24Z5Betreiberdetail(datei, text) {
  if (datei === "src/ansichten/preisgestaltung.jsx") {
    const [neu, alt] = PREISGESTALTUNG_PAAR;
    if (!text.includes(neu)) throw new Error("w24-z5-betreiberdetail-nachtrag: preisgestaltung-Stelle fehlt");
    return text.replace(neu, alt);
  }
  if (datei !== "src/ansichten/betreiberdetail.jsx") return text;
  let aus = text;
  for (const [neu, alt] of W_KIM_04_PAARE) {
    if (aus.includes(neu)) aus = aus.replace(neu, alt);
  }
  for (const [neu, alt] of PAARE) {
    if (!aus.includes(neu)) throw new Error("w24-z5-betreiberdetail-nachtrag: erwartete Stelle fehlt");
    aus = aus.replace(neu, alt);
  }
  return aus;
}
