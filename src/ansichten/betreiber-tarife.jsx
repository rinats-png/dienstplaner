/* WP-39: aus src/App.jsx herausgeloest.
   Preisquelle (Betreiberentscheidung 03.12.2026 P-1, P-7): Tarife sind hier nur lesbar. Die Zahlen stehen allein in der
   versionierten Preisquelle server/lib/preise.mjs; ein Vertrag rechnet mit seiner eigenen Version. Die frühere, hier
   editierbare Kopie `db.tarife` bleibt im Bestand (nicht gelöscht), bestimmt aber keinen Preis mehr (Migrationshinweis). */
import { Preiswiedervorlage } from "../komponenten/Preiswiedervorlage.jsx";
import { H1, Card, CardHead, Lab, Pill } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { leistungenAnzeige, stufenFuer } from "../stufen.js";
import { Icon } from "../gestalt/icons.jsx";
import { NUM } from "../ui/thema.js";
import { eur, zahl } from "../lib/format.js";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  datumGueltig,
  neukundenStatusBestimmen,
  preisversion,
  preisversionImMonat,
  tarifImMonat,
} from "../../server/lib/preise.mjs";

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
  const v1219 = preisversion(PREISVERSION_1219);
  const v1211 = preisversion(PREISVERSION_1211);
  const stufen = stufenFuer(AKTUELLE_PREISVERSION);
  const alt = stufenFuer(PREISVERSION_1219);
  const schwellen = [];
  if (typeof v.individuellAb.aktiveMitarbeiter === "number") schwellen.push(`${v.individuellAb.aktiveMitarbeiter} aktiven Beschäftigten`);
  if (typeof v.individuellAb.standorte === "number") schwellen.push(`${v.individuellAb.standorte} Standorten`);
  if (typeof v.individuellAb.planer === "number") schwellen.push(`${v.individuellAb.planer} gezählten Planern`);
  const schwellenSatz = schwellen.length > 1
    ? `${schwellen.slice(0, -1).join(", ")} oder ${schwellen[schwellen.length - 1]}`
    : (schwellen[0] || "501 aktiven Beschäftigten");
  return (
    <div>
      <H1 sub={`Preisversion ${v.id} (gültig ab ${v.gueltigAb}) — nur lesbar. Neue Verträge rechnen mit dieser Version, bestehende mit ihrer eigenen.`}>Tarife</H1>
      <Preiswiedervorlage intern />
      <Card style={{ marginBottom: 18 }}>
        <div style={{ padding: "14px 22px", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Die Tarife sind hier nur lesbar. Die Zahlen stehen in der versionierten Preisquelle
          {" "}<code>server/lib/preise.mjs</code>; eine Änderung ist eine neue Preisversion, nie eine Änderung der bestehenden.
          {" "}Bestehende Verträge und Rechnungen unter {PREISVERSION_1219}, {PREISVERSION_1211}, {PREISVERSION_1203} und {ALTE_PREISVERSION} bleiben unverändert;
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
          const istIndiv = t.id === "individual";
          const inklPakete = typeof t.paketeFrei === "number" ? t.paketeFrei : null;
          return (
            <Card key={t.id} hover>
              <CardHead>{t.name}</CardHead>
              <div style={{ padding: 22, display: "grid", gap: 13 }}>
                <div>
                  <div style={{ fontSize: 12, color: C.dimmer }}>Grundgebühr je Monat (netto)</div>
                  <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{istIndiv ? `ab ${eur(t.grund)}` : eur(t.grund)}</div>
                  {istIndiv && <div style={{ fontSize: 12, color: C.dimmer }}>Preis auf Anfrage — keine öffentlichen Staffeln</div>}
                  {!istIndiv && a && a.grund !== t.grund && <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>Historisch {PREISVERSION_1219}: {eur(a.grund)}</div>}
                </div>
                <div style={{ fontSize: 13, color: C.dim, ...NUM }}>
                  {istIndiv
                    ? "Konditionen, Planer, Standorte und Branchenpakete nach Einzelangebot (> 500 aktive MA)."
                    : (
                      <>
                        {typeof t.planerInklusive === "number" ? `${t.planerInklusive} Planer` : "Planer nach Angebot"}
                        {" · "}
                        {typeof t.standorteInklusive === "number" ? `${t.standorteInklusive} Standort${t.standorteInklusive === 1 ? "" : "e"}` : "Standorte nach Angebot"}
                        {typeof t.maxMitarbeiter === "number" ? ` · bis ${t.maxMitarbeiter} aktive MA` : ""}
                        {typeof t.maxMitarbeiterProStandort === "number" ? ` (bei 2 Standorten max. ${t.maxMitarbeiterProStandort}/Standort)` : ""}
                        {inklPakete !== null ? ` · ${inklPakete} Branchenpaket${inklPakete === 1 ? "" : "e"} nach Wahl inklusive` : ""}
                      </>
                    )}
                </div>
                {t.kostenloseBetriebsleiter > 0 && (
                  <div style={{ fontSize: 12.5, color: C.dimmer }}>
                    {t.kostenloseBetriebsleiter} zusätzlicher Betriebsleiter inklusive (ohne Aufpreis)
                  </div>)}
                <div style={{ paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
                  <Lab style={{ marginBottom: 8 }}>{istIndiv ? "Vertragsmodell" : "Enthalten"}</Lab>
                  {istIndiv
                    ? <div style={{ fontSize: 13, color: C.dim }}>Individuelle Vereinbarung auf Anfrage. Keine automatische Umstellung.</div>
                    : leistungenAnzeige(t.leistungen, undefined, undefined, t.paketeFrei).map((f) => <div key={f} style={{ fontSize: 13, color: C.dim, marginBottom: 5 }}>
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
          {typeof v.zusatzStandort === "number" && (
            <div className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
              <div style={{ fontSize: 12, color: C.dimmer }}>je zusätzlichem Standort</div>
              <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{eur(v.zusatzStandort)}</div>
            </div>)}
          {typeof v.zusatzBetriebsleiter === "number" && (
            <div className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
              <div style={{ fontSize: 12, color: C.dimmer }}>je zusätzlichem Betriebsleiter</div>
              <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{eur(v.zusatzBetriebsleiter)}</div>
            </div>)}
          {v.wachstumsschutz && typeof v.wachstumsschutz.tage === "number" && (
            <div className="karte" style={{ padding: "14px 18px", minWidth: 170 }}>
              <div style={{ fontSize: 12, color: C.dimmer }}>Wachstumsschutz ({v.wachstumsschutz.toleranzProzent} %)</div>
              <div style={{ fontSize: 21, fontWeight: 650, ...NUM }}>{v.wachstumsschutz.tage} Tage</div>
            </div>)}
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
          Standortübergreifende Planung ist ab Basis enthalten; zusätzliche Standorte werden einzeln berechnet.
          {" "}Individuelles Angebot ab {schwellenSatz}
          {" "}(erster Betriebsleiter zusätzlich inklusive). Rabatte werden nicht automatisch kombiniert.
        </div>
      </Card>
      {Array.isArray(v.intelligence) && v.intelligence.length > 0 && (
        <Card style={{ marginTop: 18 }}>
          <CardHead>Intelligence (freiwillig, 0 € KI-Nutzerlizenz) &amp; Support</CardHead>
          <div style={{ padding: "16px 22px", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
            {v.intelligence.map((i) => {
              const teile = [`${i.abPreis ? "ab " : ""}${eur(i.preis)}`];
              const cr = typeof i.credits === "number" ? i.credits : (typeof i.einheiten === "number" ? i.einheiten : null);
              if (cr !== null) teile.push(`${zahl(cr)} Cr.`);
              if (typeof i.apiBudget === "number" && Number.isFinite(i.apiBudget)) teile.push(`API-Budget ${eur(i.apiBudget)}`);
              return `${i.name}: ${teile.join(" · ")}`;
            }).join(" · ")}.
            {v.creditZusatzpaket && (
              <>
                {" "}Zusatzpaket: {zahl(v.creditZusatzpaket.credits ?? v.creditZusatzpaket.einheiten)} Cr. ({eur(v.creditZusatzpaket.preis)}
                {typeof v.creditZusatzpaket.apiBudgetErhoehung === "number" && Number.isFinite(v.creditZusatzpaket.apiBudgetErhoehung)
                  ? `, API-Budget +${eur(v.creditZusatzpaket.apiBudgetErhoehung)}`
                  : ""}
                ).
              </>
            )}
            {Array.isArray(v.support) && v.support.length > 0 && (
              <>
                {" "}Support: {v.support.map((s) => `${s.name} ${eur(s.preis)}${s.aktiv === false ? " (noch nicht aktiv)" : ""}`).join(" · ")}.
              </>
            )}
          </div>
        </Card>
      )}
      {(() => {
        const stichtag = db && typeof db === "object" && typeof db.stichtag === "string" && datumGueltig(db.stichtag)
          ? db.stichtag
          : v.gueltigAb;
        const rohMandanten = db && typeof db === "object" && Array.isArray(db.mandanten)
          ? db.mandanten.filter((m) => m && typeof m === "object" && !Array.isArray(m))
          : [];
        const zeilen = rohMandanten.map((m, idx) => {
          const nk = neukundenStatusBestimmen(m, stichtag);
          const monat = (nk.stichtag || stichtag).slice(0, 7);
          let tarifStand = "—";
          let versionStand = "—";
          try { tarifStand = tarifImMonat(m, monat) || "—"; } catch { /* fallback */ }
          try { versionStand = preisversionImMonat(m, monat) || "—"; } catch { /* fallback */ }
          return {
            key: typeof m.id === "string" && m.id ? m.id : `m-${idx}`,
            name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : (typeof m.id === "string" && m.id ? m.id : `Mandant ${idx + 1}`),
            nk,
            tarifStand,
            versionStand,
          };
        });
        const neukunden = zeilen.filter((z) => z.nk.istNeukunde).length;
        const bestandskunden = zeilen.length - neukunden;
        const altbestand = zeilen.filter((z) => z.nk.altbestand).length;
        return (
          <Card style={{ marginTop: 18 }}>
            <CardHead>Kundenstatus &amp; Bestandsschutz (Stichtag {stichtag})</CardHead>
            <div style={{ padding: "14px 22px", display: "grid", gap: 12 }}>
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, color: C.dim, ...NUM }}>
                <span>Neukunden: <strong style={{ color: C.text }}>{zahl(neukunden)}</strong></span>
                <span>Bestandskunden: <strong style={{ color: C.text }}>{zahl(bestandskunden)}</strong></span>
                <span>Altbestand abgeleitet: <strong style={{ color: C.text }}>{zahl(altbestand)}</strong></span>
              </div>
              {zeilen.length === 0 ? (
                <div style={{ fontSize: 13, color: C.dimmer }}>
                  Keine Mandanten im aktuellen Stand. Neue Betriebe erhalten serverseitig <code>istNeukunde: true</code>;
                  Altbestände ohne gespeichertes Merkmal werden konservativ mit Bestandsschutz abgeleitet.
                </div>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  {zeilen.map((z) => (
                    <div
                      key={z.key}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        flexWrap: "wrap",
                        paddingTop: 8,
                        borderTop: `1px solid ${C.lineSoft}`,
                        fontSize: 13,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 600, color: C.text }}>{z.name}</span>
                        <Pill size="sm" tone={z.nk.istNeukunde ? "accent" : "ok"}>
                          {z.nk.istNeukunde ? "Neukunde" : "Bestandskunde"}
                        </Pill>
                        {z.nk.altbestand ? (
                          <Pill size="sm" tone="warn">Altbestand abgeleitet</Pill>
                        ) : (
                          <Pill size="sm" tone="neutral">persistiert</Pill>
                        )}
                      </div>
                      <div style={{ fontSize: 12.5, color: C.dim, ...NUM }}>
                        Tarif: {z.tarifStand} · Preisversion: {z.versionStand}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        );
      })()}
      <Card style={{ marginTop: 18 }}>
        <CardHead>Historische Preisversionen (Bestandsschutz)</CardHead>
        <div style={{ padding: "16px 22px", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Unverändert archiviert: {v.id !== PREISVERSION_2027 ? `${PREISVERSION_2027}, ` : ""}{v1219.id} (Basis {eur(v1219.tarife[0].grund)}, Business {eur(v1219.tarife[1].grund)},
          {" "}Enterprise {eur(v1219.tarife[2].grund)}), {v1211.id} (Basis {eur(v1211.tarife[0].grund)}, Business {eur(v1211.tarife[1].grund)},
          {" "}Enterprise {eur(v1211.tarife[2].grund)}, Jahresrabatt {v1211.rabatte.jahresvorauszahlungProzent} %),
          {" "}{PREISVERSION_1203} und {ALTE_PREISVERSION}. Bestehende Verträge und Rechnungen bleiben unberührt.
        </div>
      </Card>
    </div>);
}
