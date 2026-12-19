/* WP-39: aus src/App.jsx herausgeloest.
   Preisquelle (Betreiberentscheidung 03.12.2026 P-1, P-7): Tarife sind hier nur lesbar. Die Zahlen stehen allein in der
   versionierten Preisquelle server/lib/preise.mjs; ein Vertrag rechnet mit seiner eigenen Version. Die frühere, hier
   editierbare Kopie `db.tarife` bleibt im Bestand (nicht gelöscht), bestimmt aber keinen Preis mehr (Migrationshinweis). */
import { H1, Card, CardHead, Lab } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { leistungenAnzeige, stufenFuer } from "../stufen.js";
import { Icon } from "../gestalt/icons.jsx";
import { NUM } from "../ui/thema.js";
import { eur } from "../lib/format.js";
import { AKTUELLE_PREISVERSION, ALTE_PREISVERSION, PREISVERSION_1219, preisversion } from "../../server/lib/preise.mjs";

/* W14 L-1: auch paketeFrei (Enterprise: Altversion 2, aktuell 1) — gleiche Felder wie werkzeug/tarifkopie-pruefen.mjs. */
const KOPIE_FELDER = ["grund", "planerInklusive", "standorteInklusive", "paketeFrei"];

/** Weicht die gespeicherte Kopie db.tarife von der Version ab, die für Bestände ohne Versionsangabe gilt? */
const kopieWeichtAb = (tarife) => {
  const alt = stufenFuer(ALTE_PREISVERSION);
  return (Array.isArray(tarife) ? tarife : []).some((t) => {
    const s = alt.find((x) => t && x.id === t.id);
    return !s || KOPIE_FELDER.some((k) => t[k] !== s[k]);
  });
};

export function BetreiberTarife({ db }) {
  const v = preisversion(AKTUELLE_PREISVERSION);
  const v1219 = preisversion(PREISVERSION_1219);
  const stufen = stufenFuer(AKTUELLE_PREISVERSION);
  const alt = stufenFuer(ALTE_PREISVERSION);
  const b1219 = v1219.tarife.find((x) => x.id === "basis");
  const e1219 = v1219.tarife.find((x) => x.id === "enterprise");
  return (
    <div>
      <H1 sub={`Preisversion ${v.id} (gültig ab ${v.gueltigAb}) — nur lesbar. Neue Verträge rechnen mit dieser Version, bestehende mit ihrer eigenen.`}>Tarife</H1>
      <Card style={{ marginBottom: 18 }}>
        <div style={{ padding: "14px 22px", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Die Tarife sind hier nur lesbar. Die Zahlen stehen in der versionierten Preisquelle
          {" "}<code>server/lib/preise.mjs</code>; eine Änderung ist eine neue Preisversion, nie eine Änderung der bestehenden.
          {" "}Verträge ohne Versionsangabe rechnen mit der Version {ALTE_PREISVERSION}; ein Wechsel geschieht nur mit
          {" "}ausdrücklicher Zustimmung über den eigenen Weg. Es wird nichts gebucht und keine Zahlung ausgelöst.
          {kopieWeichtAb(db && db.tarife) && (
            <div style={{ marginTop: 8, color: C.warn }}>
              Migrationshinweis: Die im Bestand gespeicherte Tarifkopie weicht von der Preisquelle ab. Sie bleibt erhalten,
              bestimmt aber keinen Preis mehr.
            </div>)}
        </div>
      </Card>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(310px,1fr))", gap: 18 }}>
        {stufen.map((t) => {
          const a = alt.find((x) => x.id === t.id);
          return (
            <Card key={t.id} hover>
              <CardHead>{t.name}</CardHead>
              <div style={{ padding: 22, display: "grid", gap: 13 }}>
                <div>
                  <div style={{ fontSize: 12, color: C.dimmer }}>Grundgebühr je Monat</div>
                  <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{eur(t.grund)}</div>
                  {a && a.grund !== t.grund && <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>Version {ALTE_PREISVERSION}: {eur(a.grund)}</div>}
                </div>
                <div style={{ fontSize: 13, color: C.dim, ...NUM }}>
                  {t.planerInklusive} Planer · {t.standorteInklusive} Standort{t.standorteInklusive === 1 ? "" : "e"} · {t.paketeFrei} Branchenpaket{t.paketeFrei === 1 ? "" : "e"} inklusive
                </div>
                <div style={{ paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
                  <Lab style={{ marginBottom: 8 }}>Enthalten</Lab>
                  {leistungenAnzeige(t.leistungen).map((f) => <div key={f} style={{ fontSize: 13, color: C.dim, marginBottom: 5 }}>
                    <span style={{ color: C.ok, marginRight: 8, display: "inline-flex", verticalAlign: "-2px" }}><Icon n="haken" size={14} strokeWidth={2.2} /></span>{f}</div>)}
                </div>
              </div>
            </Card>);
        })}
      </div>
      <Card style={{ marginTop: 18 }}>
        <CardHead>Zusatz-Planer und Standortzuschlag</CardHead>
        <div style={{ padding: 22, display: "flex", gap: 24, flexWrap: "wrap" }}>
          <div className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
            <div style={{ fontSize: 12, color: C.dimmer }}>je zusätzlichem Planer</div>
            <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{eur(v.zusatzPlaner)}</div>
          </div>
          {v.standortStaffel.filter((b) => b.zuschlag > 0).map((b) => (
            <div key={b.label} className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
              <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>Standort, {b.label}</div>
              <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{eur(b.zuschlag)}</div>
            </div>))}
        </div>
        <div style={{ padding: "0 22px 22px", fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>
          Gilt nur für Standorte über dem Kontingent einer Stufe — die größten zählen
          immer zum Kontingent, unabhängig von ihrer Größe. Ab {v.individuellAb.planer} Planern oder
          {" "}{v.individuellAb.zuschlagspflichtigeStandorte} zuschlagspflichtigen Zusatzstandorten empfiehlt der Rechner ein individuelles Angebot.
        </div>
      </Card>
      <Card style={{ marginTop: 18 }}>
        <CardHead>Vorbereitete opt-in Preisversion {v1219.id} (nicht Standard)</CardHead>
        <div style={{ padding: "16px 22px", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Bestätigter Kern (Opt-in; Standard für neue Verträge bleibt {AKTUELLE_PREISVERSION}):
          {" "}Basis {eur(b1219.grund)} ({b1219.standorteInklusive} Standort, {b1219.maxMitarbeiter} aktive MA, {b1219.planerInklusive} Planer, {b1219.kostenloseBetriebsleiter} kostenloser Betriebsleiter),
          {" "}Enterprise {eur(e1219.grund)} ({e1219.standorteInklusive} Standorte, {e1219.maxMitarbeiter} aktive MA, {e1219.planerInklusive} Planer, {e1219.kostenloseBetriebsleiter} kostenloser Betriebsleiter, {e1219.paketeInklusive} frei wählbare Inklusivpakete).
          {" "}Offen bis zur vollständigen Betreiberfreigabe (<code>TODO_BETREIBERAUFTRAG_2026_12_19</code>): Business/Pro-Neupreis und Grenzen, Zusatz-Planer, Standortstaffel und Jahresvorauszahlungs-Nachlass (%).
        </div>
      </Card>
    </div>);
}
