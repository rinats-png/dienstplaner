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
import { AKTUELLE_PREISVERSION, ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, preisversion } from "../../server/lib/preise.mjs";

/* W14 L-1: auch paketeFrei (Enterprise: Altversion 2, 2026-12-03/12-11: 1, 2026-12-19: 2) — gleiche Felder wie werkzeug/tarifkopie-pruefen.mjs. */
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
  const v1211 = preisversion(PREISVERSION_1211);
  const stufen = stufenFuer(AKTUELLE_PREISVERSION);
  const alt = stufenFuer(PREISVERSION_1211);
  return (
    <div>
      <H1 sub={`Preisversion ${v.id} (gültig ab ${v.gueltigAb}) — nur lesbar. Neue Verträge rechnen mit dieser Version, bestehende mit ihrer eigenen.`}>Tarife</H1>
      <Card style={{ marginBottom: 18 }}>
        <div style={{ padding: "14px 22px", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Die Tarife sind hier nur lesbar. Die Zahlen stehen in der versionierten Preisquelle
          {" "}<code>server/lib/preise.mjs</code>; eine Änderung ist eine neue Preisversion, nie eine Änderung der bestehenden.
          {" "}Bestehende Verträge und Rechnungen unter {PREISVERSION_1211}, {PREISVERSION_1203} und {ALTE_PREISVERSION} bleiben unverändert;
          {" "}ein Wechsel geschieht nur mit ausdrücklicher Zustimmung über den eigenen Weg. Es wird nichts gebucht und keine Zahlung ausgelöst.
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
                  <div style={{ fontSize: 12, color: C.dimmer }}>Grundgebühr je Monat (netto)</div>
                  <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{eur(t.grund)}</div>
                  {a && a.grund !== t.grund && <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>Historisch {PREISVERSION_1211}: {eur(a.grund)}</div>}
                </div>
                <div style={{ fontSize: 13, color: C.dim, ...NUM }}>
                  {t.planerInklusive} Planer · {t.standorteInklusive} Standort{t.standorteInklusive === 1 ? "" : "e"}
                  {t.maxMitarbeiter ? ` · bis ${t.maxMitarbeiter} aktive MA` : ""}
                  {t.maxMitarbeiterProStandort ? ` (bei 2 Standorten max. ${t.maxMitarbeiterProStandort}/Standort)` : ""}
                  {" "}· {t.paketeFrei} Branchenpaket{t.paketeFrei === 1 ? "" : "e"} nach Wahl inklusive
                </div>
                {t.kostenloseBetriebsleiter > 0 && (
                  <div style={{ fontSize: 12.5, color: C.dimmer }}>
                    {t.kostenloseBetriebsleiter} zusätzlicher Betriebsleiter inklusive (ohne Aufpreis)
                  </div>)}
                <div style={{ paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
                  <Lab style={{ marginBottom: 8 }}>Enthalten</Lab>
                  {leistungenAnzeige(t.leistungen, undefined, undefined, t.paketeFrei).map((f) => <div key={f} style={{ fontSize: 13, color: C.dim, marginBottom: 5 }}>
                    <span style={{ color: C.ok, marginRight: 8, display: "inline-flex", verticalAlign: "-2px" }}><Icon n="haken" size={14} strokeWidth={2.2} /></span>{f}</div>)}
                </div>
              </div>
            </Card>);
        })}
      </div>
      <Card style={{ marginTop: 18 }}>
        <CardHead>Zusatz-Planer, Standorte &amp; Konditionen</CardHead>
        <div style={{ padding: 22, display: "flex", gap: 24, flexWrap: "wrap" }}>
          <div className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
            <div style={{ fontSize: 12, color: C.dimmer }}>je zusätzlichem Planer</div>
            <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{eur(v.zusatzPlaner)}</div>
          </div>
          <div className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
            <div style={{ fontSize: 12, color: C.dimmer }}>Jahresvorauszahlung</div>
            <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{v.rabatte.jahresvorauszahlungProzent} %</div>
          </div>
          <div className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
            <div style={{ fontSize: 12, color: C.dimmer }}>Pilotkunden (ausgewählt)</div>
            <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{v.rabatte.pilot.prozent} %</div>
          </div>
          {v.standortStaffel.filter((b) => b.zuschlag > 0).map((b) => (
            <div key={b.label} className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
              <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>Standort, {b.label}</div>
              <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{eur(b.zuschlag)}</div>
            </div>))}
        </div>
        <div style={{ padding: "0 22px 22px", fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>
          Innerhalb der Standardtarife fallen keine zusätzlichen Standortpauschalen an.
          {" "}Individuelles Angebot ab {v.individuellAb.aktiveMitarbeiter} aktiven Beschäftigten,
          {" "}{v.individuellAb.standorte} Standorten oder {v.individuellAb.planer} gezählten Planern
          {" "}(erster Betriebsleiter zusätzlich inklusive). Rabatte werden nicht automatisch kombiniert.
        </div>
      </Card>
      <Card style={{ marginTop: 18 }}>
        <CardHead>Historische Preisversionen (Bestandsschutz)</CardHead>
        <div style={{ padding: "16px 22px", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Unverändert archiviert: {v1211.id} (Basis {eur(v1211.tarife[0].grund)}, Business {eur(v1211.tarife[1].grund)},
          {" "}Enterprise {eur(v1211.tarife[2].grund)}, Jahresrabatt {v1211.rabatte.jahresvorauszahlungProzent} %),
          {" "}{PREISVERSION_1203} und {ALTE_PREISVERSION}. Bestehende Verträge und Rechnungen bleiben unberührt.
        </div>
      </Card>
    </div>);
}
