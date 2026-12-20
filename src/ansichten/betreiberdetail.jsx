/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { betreiberSicht, BRANCHEN, preis, stat } from "../lib/fachlogik.js";
import { Btn, H1, Card, Kpi, CardHead, Lab, Pill, Field } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { fDatum, heute } from "../lib/datum.js";
import { between } from "../regelwerk.js";
import { eur0, zahl, eur } from "../lib/format.js";
import { LinienDiagramm } from "../ui/diagramme.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { paketAnzeige, leistungenAnzeige } from "../stufen.js";
import { preisversionFuer } from "../../server/lib/preise.mjs";
import { nachlassProzentText } from "../preisgestaltung.js";
import { StandorteSpiegel } from "../ansichten/standortespiegel.jsx";
import { Balken } from "../ui/leisten.jsx";
import { Preisgestaltung } from "./preisgestaltung.jsx";
import { paketVon } from "../stufen.js";
import { paketKuendigung, paketGekuendigtZum, paketTag } from "../../server/lib/paketstand.mjs";

export function BetreiberDetail({ db, akt, mandantId, zurueck, ym = null }) {
  const m = db.mandanten.find((x) => x.id === mandantId);
  if (!m) return null;
  const monat = ym || paketTag().slice(0, 7);
  const s = betreiberSicht(db, m);
  const p = ym ? preis(db, m, ym) : s.preis;
  const abgelaufenePakete = (Array.isArray(m.pakete) ? m.pakete : [])
    .filter((id) => id !== "kern" && !p.pakete.some((pk) => pk.id === id) && paketGekuendigtZum(m, id, monat))
    .map((id) => ({ id, name: paketVon(id).name, aufpreis: 0, abgelaufen: true }));
  const rgs = db.rechnungen.filter((r) => r.mandantId === m.id);
  return (
    <div>
      <Btn size="sm" kind="quiet" onClick={zurueck} style={{ marginBottom: 16 }}><Icon n="chevron-links" size={14} /> Alle Mandanten</Btn>
      <H1 sub={`${(BRANCHEN.find((b) => b[0] === s.branche) || [])[1]} · Tarif ${p.t.name} · ${stat(s.status).label}`}
        right={<div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          <Btn kind="primary" onClick={() => akt.rechnungStellen(m.id)}>Rechnung erzeugen</Btn>
          <Btn kind="danger" onClick={() => akt.loescheMandant(m.id)}>Löschen</Btn></div>}>{s.name}</H1>

      <Card style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))",
        overflow: "hidden", marginBottom: 18 }}>
        <Kpi label="Kunde seit" value={fDatum(s.seit)} sub={(() => {
          const t = between(s.seit, heute());
          const mo = Math.floor(t / 30.44);
          return t < 0 ? "Vertragsbeginn liegt in der Zukunft"
            : mo < 1 ? `${t} ${t === 1 ? "Tag" : "Tage"}`
            : mo < 24 ? `${mo} ${mo === 1 ? "Monat" : "Monate"}`
            : `${Math.floor(mo / 12)} ${Math.floor(mo / 12) === 1 ? "Jahr" : "Jahre"} ${mo % 12} ${mo % 12 === 1 ? "Monat" : "Monate"}`;
        })()} />
        <Kpi label="Bisheriger Umsatz" value={eur0(db.rechnungen.filter((r) => r.mandantId === s.id)
          .reduce((a, r) => a + r.brutto, 0))} sub={(() => { const n = db.rechnungen.filter((r) => r.mandantId === s.id).length; return `${n} ${n === 1 ? "Rechnung" : "Rechnungen"}`; })()} />
        <Kpi label="Organisationseinheiten" value={s.einheiten} sub={`${s.dienstarten} ${s.dienstarten === 1 ? "Dienstart" : "Dienstarten"}`} />
        <Kpi label="Standorte" value={zahl(p.standorte)} sub={`${zahl(p.personen)} ${p.personen === 1 ? "Person" : "Personen"}`} />
        <Kpi label="Letzte Änderung" value={s.letzteAenderung ? s.letzteAenderung.split(",")[0] : "—"}
          sub={s.letzteAenderung ? "im Betrieb" : "keine Aktivität erfasst"} />
      </Card>

      {(() => {
        const rg = db.rechnungen.filter((r) => r.mandantId === s.id)
          .sort((a, b) => (a.monat < b.monat ? -1 : 1)).slice(-12);
        if (rg.length < 2) return null;
        return (
          <Card style={{ marginBottom: 18 }}>
            <CardHead right={<Lab>letzte {rg.length} Monate</Lab>}>Umsatzverlauf</CardHead>
            <div style={{ padding: "22px 24px 18px" }}>
              <LinienDiagramm daten={rg.map((r) => ({ label: r.monat.slice(5), wert: r.brutto }))}
                wert="wert" label="label" hoehe={150} farbe={C.accent}
                format={(x) => eur(x)} nulllinie={false} />
            </div>
          </Card>); })()}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))", gap: 18 }}>
        <Card>
          <CardHead>Aktuelle Abrechnung</CardHead>
          <div style={{ padding: 22 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
              <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.accentLight,
                color: C.accent, display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 11, fontWeight: 700 }}><Icon n="kreis-haken" size={14} /></span>
              <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>Grundgebühr {p.stufe.name}</span>
              <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(p.grund)}</span>
            </div>
            {p.zusatzPlaner > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>+</span>
                <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>
                  {zahl(p.zusatzPlaner)} zusätzliche{p.zusatzPlaner === 1 ? "r" : ""} Planer</span>
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(p.summePlaner)}</span>
              </div>)}
            {p.standortzuschlaege.posten.map((posten, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>+</span>
                <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>
                  Standort über dem Kontingent
                  <span style={{ color: C.dimmer, ...NUM }}> · {zahl(posten.personen)} Personen</span></span>
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(posten.zuschlag)}</span>
              </div>))}
            {[...p.pakete, ...abgelaufenePakete].map((pk) => {
              const nichtBerechnet = (p.paketeNichtBerechnet || []).some((x) => x.id === pk.id);
              const frei = !nichtBerechnet && (p.paketeFrei || []).some((x) => x.id === pk.id);
              const enthalten = !nichtBerechnet && !frei && (p.paketeEnthalten || []).some((x) => x.id === pk.id);
              const kuendigung = paketKuendigung(m, pk.id);
              const kuendigungRuecknehmbar = !!kuendigung && !pk.abgelaufen && !paketGekuendigtZum(m, pk.id, monat);
              return (
              <div key={pk.id} style={{ display: "grid", gridTemplateColumns: "24px minmax(0, 1fr)", gap: "4px 10px", alignItems: "start", marginBottom: 11 }}>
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
                      {kuendigung && ` · gekündigt zum ${kuendigung.zum} (aktiv bis ${kuendigung.bis})`}</span>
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
              </div>);
            })}
            <div style={{ marginTop: 16, paddingTop: 15, borderTop: `1px solid ${C.lineSoft}` }}>
              {/* Weicht die Vereinbarung vom Tarif ab, steht beides da.
                  Nur den Endbetrag zu zeigen hieße, in einem Jahr nicht mehr
                  zu wissen, ob der Preis günstig war. */}
              {p.gestaltung.herkunft === "sonderpreis" && (
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5,
                  color: C.dimmer, marginBottom: 9 }}>
                  <span>Nach Tarif wären es</span>
                  <span style={{ ...NUM, textDecoration: "line-through" }}>{eur(p.tarifwert)}</span></div>)}
              {p.gestaltung.rabatt > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5,
                  color: C.ok, marginBottom: 9 }}>
                  <span>{{ jahresvorauszahlung: "Jahresvorauszahlung", pilot: "Pilotrabatt" }[p.gestaltung.rabattArt] || "Vereinbarter Nachlass"}</span>
                  <span style={NUM}>−{nachlassProzentText(p.gestaltung.rabatt)}</span></div>)}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <span style={{ fontSize: 15 }}>Netto monatlich</span>
                <span style={{ fontSize: 26, fontWeight: 650, ...NUM }}>{eur(p.gesamt)}</span></div>
              <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 6 }}>{p.gestaltung.text}</div>
              {!p.zahlt && <div style={{ marginTop: 11 }}><Pill tone="warn">Status „{stat(m.status).label}" — wird nicht berechnet</Pill></div>}
              {(p.gestaltung.frei || p.gestaltung.ausgesetzt) && (
                <div style={{ marginTop: 11 }}><Pill tone="warn">
                  Für diesen Monat entsteht keine Rechnung</Pill></div>)}
            </div>
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.lineSoft}`, display: "grid", gap: 13 }}>
              <Field label="Rechnungsanschrift"><textarea className="inp" rows={3} value={m.anschrift || ""}
                onChange={(e) => akt.setzeMandantFeld(m.id, "anschrift", e.target.value)} /></Field>
            </div>
          </div>
        </Card>

        <StandorteSpiegel m={m} p={p} />

        <Preisgestaltung m={m} p={p} akt={akt} />

        <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
          <Card>
            <CardHead>Kontingente</CardHead>
            <div style={{ padding: 22 }}>
              {[["Planer-Zugänge", p.planerGesamt, p.stufe.planerInklusive],
                ["Standorte", s.standorte, p.stufe.standorteInklusive]].map(([l, ist, inkl]) => {
                const zusatz = Math.max(0, ist - inkl);
                return (<div key={l} style={{ marginBottom: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 8 }}>
                    <span style={{ color: C.dim }}>{l}</span>
                    <span style={{ color: zusatz > 0 ? C.warn : C.ok, fontWeight: 600, ...NUM }}>
                      {zahl(ist)} / {zahl(inkl)} inkl.{zusatz > 0 ? ` · ${zahl(zusatz)} zusätzlich` : ""}</span></div>
                  <Balken ist={Math.min(ist, inkl)} soll={inkl} tone={zusatz > 0 ? "warn" : "ok"} />
                  {l === "Planer-Zugänge" && p.planerZaehlung && p.planerZaehlung.kostenloseBetriebsleiter > 0 && (
                    <div style={{ fontSize: 12, color: C.dimmer, marginTop: 6 }}>
                      {zahl(p.planerZaehlung.betriebsleiter)} Betriebsleiter ({zahl(Math.min(p.planerZaehlung.betriebsleiter, p.planerZaehlung.kostenloseBetriebsleiter))} kostenlos, nicht gegen die 15/16-Grenze) · {zahl(p.planerZaehlung.planer)} Planer · {zahl(p.planerZaehlung.subplaner)} Sub-Planer mit Planungsrecht
                    </div>)}
                </div>);
              })}
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.lineSoft}` }}>
                {/* Preisquelle (P-1, P-7): Version des Vertrags, nur lesbar — gewechselt wird nur über POST /api/preisversion. */}
                <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 14, ...NUM }}>Preisversion {p.preisversion}
                  {preisversionFuer(m) !== p.preisversion ? ` · vereinbart ${preisversionFuer(m)}, gilt ab dem Folgemonat` : ""}</div>
                <Lab style={{ marginBottom: 10 }}>Im Tarif enthalten</Lab>
                {leistungenAnzeige(p.t.leistungen, undefined, undefined, p.t.paketeFrei).map((f) => <div key={f} style={{ fontSize: 13.5, color: C.dim, marginBottom: 7 }}>
                  <span style={{ color: C.ok, marginRight: 9, display: "inline-flex", verticalAlign: "-2px" }}><Icon n="haken" size={14} strokeWidth={2.2} /></span>{f}</div>)}
              </div>
            </div>
          </Card>
          <Card>
            <CardHead right={<Pill size="sm">{rgs.length}</Pill>}>Rechnungen</CardHead>
            <div>
              {rgs.length === 0 && <div style={{ padding: 22, fontSize: 13.5, color: C.dimmer }}>Noch keine Rechnung erzeugt.</div>}
              {rgs.map((r) => (
                <div key={r.nummer} className="row" style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 22px",
                  borderBottom: `1px solid ${C.lineSoft}` }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 500, ...NUM }}>{r.nummer}</div>
                    <div style={{ fontSize: 11.5, color: C.dimmer }}>{r.zeitraum} · {zahl(r.personen)} Zugänge</div>
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 600, ...NUM }}>{eur(r.brutto)}</span>
                  <Btn size="sm" onClick={() => akt.rechnungPDF(r)}>PDF</Btn>
                  <Btn size="sm" kind="quiet" onClick={() => akt.rechnungWord(r)}>Word</Btn>
                </div>))}
            </div>
          </Card>
        </div>
      </div>
    </div>);
}
