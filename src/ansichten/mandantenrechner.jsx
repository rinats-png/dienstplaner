/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { stufeVon, preisFuer, STUFEN, leistungenAnzeige } from "../stufen.js";
import { H1, Card, Lab, Seg, Inp, Btn, Rubrik, Pill, Haken } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { zahl, eur0, eur } from "../lib/format.js";
import Ringregler from "../ringregler.jsx";
import { NUM } from "../ui/thema.js";
import { AKTUELLE_PREISVERSION, PREISVERSION_1211, PREISVERSION_1219, preisversion } from "../../server/lib/preise.mjs";



/* ------------------------------- Die Ansicht -----------------------------
   Die vorige Fassung ließ Beschäftigte und Einheiten eingeben und rechnete
   daraus einen Preis je Standort mit Mengenstaffel. Im neuen Modell ist
   das keine Vereinfachung mehr, sondern eine falsche Grundannahme: Die
   Zahl der Beschäftigten bestimmt den Preis nicht. Was ihn bestimmt, ist
   eine Organisationsentscheidung — wie viele Planer-Zugänge, wie viele
   große Standorte — und genau die lässt sich hier durchspielen. */
export function Mandantenrechner({ db }) {
  const [stufeId, setStufeId] = useState("pro");
  const [planer, setPlaner] = useState(1);
  const [standorte, setStandorte] = useState([25]);

  const stufe = stufeVon(stufeId);
  const pv = preisversion(AKTUELLE_PREISVERSION);
  const stdTarife = pv.tarife.filter((t) => t.id !== "individual" && typeof t.maxMitarbeiter === "number");
  const indTarif = pv.tarife.find((t) => t.id === "individual");
  const maSchwelle = pv.individuellAb.aktiveMitarbeiter;
  const grenzenText = stdTarife.map((t) => `${t.name} bis ${zahl(t.maxMitarbeiter)} MA`).join(", ")
    + (indTarif && typeof maSchwelle === "number" ? `, ${indTarif.name} ab ${zahl(maSchwelle)} MA` : "");
  const inklText = (t) => (t.planerInklusive === null || t.standorteInklusive === null
    ? "Planer-Zugänge und Standorte nach Einzelangebot"
    : `${zahl(t.planerInklusive)} ${t.planerInklusive === 1 ? "Planer-Zugang" : "Planer-Zugänge"} und ${zahl(t.standorteInklusive)} Standort${t.standorteInklusive === 1 ? "" : "e"} sind enthalten`);
  const punkte = [
    ...stdTarife.map((t) => `${t.name} (${eur0(t.grund)}): ${t.standorteInklusive === 1 ? "1 Standort" : `bis ${zahl(t.standorteInklusive)} Standorte`}, bis ${zahl(t.maxMitarbeiter)} aktive Beschäftigte, ${zahl(t.planerInklusive)} Planer`
      + (t.paketeInklusive > 0 ? `, ${zahl(t.paketeInklusive)} Branchenpakete nach Kundenwahl inklusive.` : ".")),
    ...(indTarif ? [`${indTarif.name} (${indTarif.abPreis ? "ab " : ""}${eur0(indTarif.grund)}): ab ${zahl(maSchwelle)} aktiven Mitarbeitenden oder bei Sonderanforderungen, Preis auf Anfrage, Konditionen nach Einzelangebot.`] : []),
    `Zusatzplaner ${eur0(pv.zusatzPlaner)} netto/Monat`
      + (typeof pv.zusatzStandort === "number" ? `, Zusatzstandort ${eur0(pv.zusatzStandort)} netto/Monat` : "")
      + (typeof pv.zusatzBetriebsleiter === "number" ? `, Zusatz-Betriebsleiter ab 2. ${eur0(pv.zusatzBetriebsleiter)} netto/Monat.` : ".")
      + " Erster Betriebsleiter kostenlos (nicht gegen die Großkundenschwelle); weitere Betriebsleiter und Sub-Planer mit eigenen Planungsrechten zählen als Planer (Sub-Planer ohne eigene Planungsrechte bleiben kostenlos; jede natürliche Person zählt nur einmal)."
      + ` Altverträge ≤ ${PREISVERSION_1219}: 15 gezählte Planer + erster Betriebsleiter = Standardangebot; ab 16 gezählten Planern = individuelles Angebot.`,
  ];
  const p = useMemo(() => preisFuer(stufe, planer, standorte), [stufeId, planer, standorte]);
  /* Preisquelle (P-1): die Stufen der aktuellen Version, nicht die db.tarife-Kopie. */
  const alle = useMemo(() => STUFEN.map((t) => preisFuer(t, planer, standorte)), [planer, standorte]);

  const aendereStandort = (i, wert) => setStandorte((s) => s.map((x, ix) => (ix === i ? (Number.isFinite(wert) ? Math.max(0, Math.round(wert)) : 0) : x)));

  /* Die beiden Standort-Ringe fassen die Liste zu ihren zwei Kennzahlen
     zusammen: wie viele, und wie groß. Ungleiche Standorte bleiben in der
     Liste darunter möglich — sie ändern den Preis, weil jeder Standort
     über dem Kontingent nach seiner eigenen Größe eingestuft wird. */
  const gleichGross = standorte.every((n) => n === standorte[0]);
  const leitgroesse = standorte.length ? Math.max(...standorte) : 25;
  const setzeAnzahl = (n) => setStandorte((s) => (n <= s.length
    ? s.slice(0, n)
    : [...s, ...Array(n - s.length).fill(s.length ? s[s.length - 1] : 25)]));
  const setzeGroesse = (g) => setStandorte((s) => s.map(() => g));

  return (
    <div>
      <H1 rubrik="Betreiber"
        sub={`Tarif, Planer-Zugänge, Standorte und aktive Beschäftigte nach Preisversion ${AKTUELLE_PREISVERSION}`
          + (typeof pv.zusatzStandort === "number"
            ? ` — zusätzliche Standorte pauschal ${eur0(pv.zusatzStandort)}/Monat.`
            : " — ohne zusätzliche Standortpauschalen innerhalb der Standardtarife.")}
        >Mandantenrechner</H1>

      {/* Eingaben */}
      <Card style={{ padding: 26, marginBottom: 20 }}>
        <div style={{ marginBottom: 24, maxWidth: "100%" }}>
          <Lab style={{ marginBottom: 9 }}>Stufe</Lab>
          <div style={{ maxWidth: "100%", overflowX: "auto" }}>
            <Seg value={stufeId} onChange={setStufeId}
              options={STUFEN.map((s) => ({ id: s.id, label: s.name }))} />
          </div>
          <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 10, lineHeight: 1.5 }}>
            {inklText(stufe)} ({grenzenText}).
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 26 }}>
          {/* Ringe statt Zählwerk und Zahlenfeldern — dieselbe Darstellung
              wie im Preisrechner der Website. Der Ring zeigt Wert und Skala
              in einem Bild, und jede Raste ist einzeln antippbar. */}
          <Ringregler
            beschriftung="Planer-Zugänge" einheit="Zugänge" groesse={190}
            min={0} max={20} schritt={1} wert={planer} onChange={setPlaner}
            hinweis="Der erste Betriebsleiter ist kostenlos und zählt nicht zur Großkundenschwelle; weitere Betriebsleiter, aktive Planer und Sub-Planer mit eigenen Planungsrechten zählen als Planer-Zugang (jede natürliche Person nur einmal). Sub-Planer ohne eigene Planungsrechte, Beschäftigte ohne Planungsrecht und Betriebsrat bleiben kostenlos." />
          <Ringregler
            beschriftung="Standorte" einheit="Standorte" groesse={190}
            min={1} max={30} schritt={1} wert={standorte.length} onChange={setzeAnzahl}
            hinweis={typeof pv.zusatzStandort === "number"
              ? `Eigenständige Einsatzorte. Zusätzliche Standorte über dem Tarifkontingent kosten pauschal ${eur0(pv.zusatzStandort)} netto/Monat.`
              : "Eigenständige Einsatzorte."} />
          <Ringregler
            beschriftung="Personen je Standort" einheit="Personen" groesse={190}
            min={5} max={300} schritt={5} wert={leitgroesse} onChange={setzeGroesse}
            hinweis={gleichGross
              ? `Bestimmt die Tarifstufe (${grenzenText}).`
              : "Die Standorte unten sind unterschiedlich groß; der Ring zeigt den größten. Wer ihn bewegt, setzt alle auf dieselbe Größe."} />
        </div>

        <details style={{ marginTop: 22 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, color: C.dimmer, padding: "6px 0" }}>
            Standorte einzeln angeben</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 12, maxWidth: 420 }}>
            {standorte.map((n, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Inp type="number" min={0} value={n} style={{ width: 90 }}
                  aria-label={`Personen an Standort ${i + 1}`}
                  onChange={(ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) aendereStandort(i, v); }} />
                <span style={{ fontSize: 12.5, color: C.dimmer }}>Personen</span>
                <span style={{ flex: 1 }} />
                {standorte.length > 1 && (
                  <Btn size="sm" kind="quiet"
                    onClick={() => setStandorte((s) => s.filter((_, ix) => ix !== i))}>Entfernen</Btn>)}
              </div>))}
            {standorte.length < 30 && (
              <Btn size="sm" onClick={() => setStandorte((s) => [...s, 15])}>Standort hinzufügen</Btn>)}
          </div>
        </details>
      </Card>

      {p.kontaktEmpfohlen && (
        <Card style={{ padding: 22, marginBottom: 16, background: C.warnLight }}>
          <div role="status">
          <div style={{ fontSize: 15.5, fontWeight: 650, color: C.warn, marginBottom: 8 }}>
            Sprich uns an</div>
          <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, maxWidth: 720 }}>
            Mit {zahl(p.planerGesamt)} Planer-Zugängen und {zahl(standorte.length)} Standorten ({zahl(standorte.reduce((a, n) => a + n, 0))} aktive Beschäftigte)
            liegt dieser Betrieb über der Standardtarif-Grenze ({typeof maSchwelle === "number" ? `> ${zahl(maSchwelle - 1)} aktive Mitarbeitende; Individual ab ${zahl(maSchwelle)}` : "Einzelangebot"}).
            Ein Betrieb dieser Größe bekommt ein individuelles Angebot.
          </div>
          </div>
        </Card>)}

      <Lab style={{ marginBottom: 12 }}>Was es monatlich kostet</Lab>
      <div aria-live="polite" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 250px), 1fr))", gap: 14 }}>
        {alle.map((a) => {
          const best = a.stufe.id === stufe.id;
          const stAnzahl = a.zuschlaege.posten.reduce((sum, x) => sum + (x.menge ?? 1), 0);
          return (
            <Card key={a.stufe.id} glanz={best}
              style={{ padding: 24, outline: best ? `2px solid ${C.accent}` : "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                <Rubrik>{a.stufe.name}</Rubrik>
                {a.kontaktEmpfohlen && <Pill size="sm" tone="warn">Sprich uns an</Pill>}
              </div>
              <div style={{ fontSize: 34, fontWeight: 300, letterSpacing: "-.04em", ...NUM }}>
                {a.kontaktEmpfohlen ? "—" : eur0(a.gesamt)}</div>
              <div style={{ fontSize: 13, color: C.dim, marginTop: 5 }}>je Monat, netto</div>
              <div style={{ marginTop: 18, paddingTop: 15, borderTop: `1px solid ${C.lineSoft}`,
                display: "grid", gap: 7, fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: C.dimmer }}>Grundgebühr</span>
                  <span style={NUM}>{a.stufe.id === "individual" && indTarif?.abPreis ? `ab ${eur(a.stufe.grund)}` : eur(a.stufe.grund)}</span></div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: C.dimmer }}>{zahl(a.zusatzPlaner)} zusätzliche{a.zusatzPlaner === 1 ? "r" : ""} Planer</span>
                  <span style={NUM}>{eur(a.summePlaner)}</span></div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: C.dimmer }}>{zahl(stAnzahl)} zuschlagspflichtige{stAnzahl === 1 ? "r Standort" : " Standorte"}</span>
                  <span style={NUM}>{eur(a.zuschlaege.summe)}</span></div>
              </div>
              <div style={{ fontSize: 12, color: C.dimmer, marginTop: 12, lineHeight: 1.5 }}>
                {a.stufe.id === "individual"
                  ? "Umfang, Planer-Zugänge, Standorte und Branchenpakete nach Vereinbarung"
                  : leistungenAnzeige(a.stufe.leistungen, undefined, undefined, a.stufe.paketeFrei ?? 0).slice(0, 3).join(" · ")}
              </div>
            </Card>);
        })}
      </div>

      <Card style={{ marginTop: 20, padding: 22 }}>
        <Lab style={{ marginBottom: 11 }}>Wie sich der Preis zusammensetzt</Lab>
        <Haken punkte={punkte} />
        <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 14, lineHeight: 1.55 }}>
          Zuzüglich Umsatzsteuer. Berechnung auf Basis der aktuellen Preisversion {AKTUELLE_PREISVERSION}
          {" "}(Quelle: <code>server/lib/preise.mjs</code>; historische Verträge unter {PREISVERSION_1219} und {PREISVERSION_1211} bleiben unverändert).
        </div>
      </Card>
    </div>);
}

/* ==========================================================================
   ANTRÄGE — GETEILTE ANSICHT
   Links die Liste mit Auswahl und Sammelaktionen, rechts die Kapazität der
   nächsten acht Wochen. Wer einen Antrag auswählt, sieht sofort, welche
   Wochen dadurch kippen. Vollständig über die Tastatur bedienbar.
   ========================================================================== */
