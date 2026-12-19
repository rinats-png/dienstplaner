/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, Fragment } from "react";
import { einheitAm, einheitenImZeitraum, einheitDienst, abweichendVomBetriebsmodell } from "../../server/lib/fachpruefung.mjs";
import { schichtmodellHinweis } from "../lib/schichtmodell-schalter.js";
import { pad, pISO, dow, dim_, dauer } from "../regelwerk.js";
import { C } from "../farben.js";
import { Card, Lab, Leer, Schalter, Filterleiste, Planzelle, Btn, Sel, Seg, H1 } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { lesbar, NUM } from "../ui/thema.js";
import { DOW, DOW_LANG, MON, heute, fLang } from "../lib/datum.js";
import { n1, dienstZeiten } from "../lib/format.js";
import { Zeitwahl } from "../gestalt/ansichten.jsx";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { Freigabeleiste, FreigabeKnopf } from "./freigabeleiste.jsx"; import { entwurfAktiv } from "../lib/entwurfsansicht.js";
import { Wochenliste } from "./wochenliste.jsx";
import { RegelsperreHinweis } from "./tagesdetail.jsx";   // ANW-T03-1
import { Monatskennzahlen } from "../komponenten/monatskopf.jsx";
import { Tagesfazit } from "./tagesfazit.jsx";
import { Anheftungen } from "./anheftungen.jsx";
import { PlanerVerteilung } from "./planer-steuerung.jsx";
import { PlanerVorschlag } from "./planer-vorschlag.jsx"; import { PlanGutachten } from "./intelligence/Gutachten.jsx";
import { PlanerVerbessern } from "../komponenten/planer-verbessern.jsx";
import { Personenzeilen, personenDerEinheit, stundenSichtbar } from "./monatsplan-personen.jsx";
import { PLANER_AN } from "../../server/lib/engine/planer.mjs";
import { Standortwahl, Standortleiste } from "../ui/leisten.jsx"; import { PlanGlas, SchichtChip } from "../crystal15/PlanGlas.jsx";
import { aktive, aktiveImZeitraum, abwesenheitAm, besetzung, teamAuslastung, ALLE_STANDORTE, einheitenAmStandort, sollAnzeige, besetztText, BEDARF_OFFEN_TEXT } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";
import { anzahlWort } from "../lib/rollen.js";
import { zelleBedienbar } from "../ui/raster.js";
import { monatsLage } from "../lib/planhilfen.js";

/* WP-40 (WCAG 2.5.3 Label in Name): Der zugängliche Name einer Plan-Zelle beginnt mit dem, was sichtbar in ihr steht
   (Kopf: „So“ bzw. „Fei“ und „01“; Einheit: Kürzel und „2 ab“; Besetzung: „3/4“), danach folgt die Erklärung.
   Kopfzellen beginnen weiter mit „Tag · “ (pruefungen/browser/geraete-wp21-ablaeufe.mjs sucht danach). */
function kopfName(d, fei, eng) {
  const t = pISO(d);
  return `Tag · ${fei ? "Fei" : DOW[dow(d)]}, ${pad(t.getDate())}. ${MON[t.getMonth()]} ${t.getFullYear()}`
    + `${fei ? ` · ${fei} · ${DOW_LANG[dow(d)]}` : ""}${eng ? " · Engpass" : ""}`;
}

export function Monatsplan({ sitz, ym, setYm, oeffneTag, akt, schmal,
  standortId = ALLE_STANDORTE, setStandortId = () => {}, entwurf = null }) {
  const [suche, setSuche] = useState("");
  const [filterDienst, setFilterDienst] = useState("");
  const [nurKnapp, setNurKnapp] = useState(false);
  const [woche, setWoche] = useState(false);   // Referenz 08: Woche (Wochenliste) oder Monat (Raster)
  /* Design-Abgleich 08 (W3): Personenzeilen unter den Gruppenzeilen, ab 1440 px an (monatsplan-personen.jsx). */
  const [personen, setPersonen] = useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(min-width: 1440px)").matches);
  const m = sitz.mandant;
  const dienstarten = Array.isArray(m.dienstarten) ? m.dienstarten : [];
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const tage = Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`);
  const map = Object.fromEntries(dienstarten.map((d) => [d.id, d]));
  const d0 = heute();
  const bes = useMemo(() => Object.fromEntries(tage.map((d) => [d, besetzung(m, d)])), [m, ym]);
  const shift = (k) => { const d = new Date(y, mo - 1 + k, 1); setYm(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };
  const lage = useMemo(() => monatsLage(m, tage, bes), [m, ym, bes]);
  const ta = useMemo(() => teamAuslastung(m, ym, tage[0], standortId), [m, ym, standortId]);
  /* Nur die Einheiten des gewählten Standorts erscheinen im Raster. Die
     Besetzungszeilen darunter bleiben, wie sie sind — eine Dienstart ist
     eine Eigenschaft des Betriebs, nicht eines Hauses. */
  const einheiten = einheitenAmStandort(m, standortId) || [];
  const suchbegriff = suche.trim().toLowerCase();
  const sichtbareEinheiten = einheiten.map((e) => ({ e, gruppeTrifft: e.name.toLowerCase().includes(suchbegriff) }))
    .map(({ e, gruppeTrifft }) => ({ e, gruppeTrifft, leute: personen ? personenDerEinheit(m, sitz, e, tage, gruppeTrifft ? "" : suche) : [] }))
    .filter(({ gruppeTrifft, leute }) => !suchbegriff || gruppeTrifft || leute.length);
  const sichtbareDienstarten = dienstarten.filter((da) => (!filterDienst || da.id === filterDienst)
    && (!suchbegriff || da.name.toLowerCase().includes(suchbegriff)
      || da.kurz.toLowerCase().includes(suchbegriff)));
  const stName = standortId === ALLE_STANDORTE ? null
    : ((m.standorte || []).find((s) => s.id === standortId) || {}).name;

  return (
    <div>
      <H1 sub={`${stName || m.name} · ${anzahlWort(einheiten.length, m.einheitLabel)}`}
        right={<div style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap" }} className="noprint">
          <Standortwahl m={m} wert={standortId} setWert={setStandortId} breit={180} />
          {!schmal && <div className="mk-umschalter"><Seg value={woche ? "woche" : "monat"} onChange={(v) => setWoche(v === "woche")} options={[{ id: "woche", label: "Woche" }, { id: "monat", label: "Monat" }]} /></div>}
          {darf(sitz, "plan.view.unit") && <Btn onClick={() => akt.aushangPDF(ym, sitz.person.bereich !== "ALLE"
            ? sitz.person.bereich : (einheiten.find((x) => !x.pool) || {}).id)}>Aushang</Btn>}
          {/* ANW-T03-9: derselbe Export wie unter Betrieb → „Monatsplan als CSV“, mit demselben Recht (org.edit). */}
          {darf(sitz, "org.edit") && <Btn onClick={akt.exportCSV}>Plan als CSV</Btn>}
          {darf(sitz, "plan.edit.unit") && <Btn onClick={akt.oeffneMehrfach}>Mehrfach ändern</Btn>}
          {darf(sitz, "pattern.edit") && <Btn onClick={akt.oeffneWizard}>Einrichtung</Btn>}
          {darf(sitz, "plan.edit.all") && <Btn onClick={akt.oeffneAssistent}>Planungsassistent</Btn>}
          <Zeitwahl onZurueck={() => shift(-1)} onHeute={() => setYm(d0.slice(0, 7))} onWeiter={() => shift(1)} />{!entwurfAktiv(m) && <FreigabeKnopf sitz={sitz} ym={ym} akt={akt} />}</div>}>{MON[mo - 1]} {y}</H1>
      <RegelsperreHinweis m={m} oeffneTag={oeffneTag} />
      <Monatskennzahlen sitz={sitz} ym={ym} tage={tage} bes={bes} ta={ta} />
      <Freigabeleiste sitz={sitz} ym={ym} akt={akt} ohneKnopf />{entwurf}
      {standortId === ALLE_STANDORTE && (
        <Standortleiste m={m} wert={standortId} setWert={setStandortId} />)}
      {/* Referenz 08: das Planraster steht direkt unter Kennzahlen und Freigabestand, über der Falz; Tagesfazit und die
          Planer-Flächen (W4) folgen darunter. Auf dem Telefon tritt die Liste an die Stelle des Rasters — eine eigene Form,
          am Rechner wählbar über „Woche“. Team-Auslastung steht als Kachel oben (monatskopf.jsx). */}
      {schmal || woche ? <Wochenliste sitz={sitz} ym={ym} oeffneTag={oeffneTag} bes={bes} lage={lage} stufe={!schmal} /> : <>
      {/* Crystal 1.5: PlanGlas legt die Filterleiste in die Stufe über der Karte; das Raster bleibt (Tastaturgitter). */}
      <PlanGlas filter={<Filterleiste suche={suche} setSuche={setSuche} platzhalter={personen ? `${m.einheitLabel}, Person oder Dienstart …` : `${m.einheitLabel} oder Dienstart …`}
        rechts={<>
          <Sel value={filterDienst} aria-label="Nach Dienstart filtern"
            onChange={(ev) => setFilterDienst(ev.target.value)} style={{ minWidth: 150 }}>
            <option value="">alle Dienstarten</option>
            {dienstarten.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Sel>
          <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
            <Schalter an={nurKnapp} label="nur knappe Tage" onChange={() => setNurKnapp(!nurKnapp)} />
            <span style={{ fontSize: 13, color: C.dim }}>nur knappe Tage</span></label>
          <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
            <Schalter an={personen} label="Personen zeigen" onChange={() => setPersonen(!personen)} />
            <span style={{ fontSize: 13, color: C.dim }}>Personen zeigen</span></label>
          <Btn size="sm" kind="quiet" onClick={() => { setSuche(""); setFilterDienst(""); setNurKnapp(false); }}>
            Zurücksetzen</Btn>
        </>} />}>
      <Card className="mk-raster">
        <Scrollbereich label="Monatsplan, Tabelle mit allen Tagen des Monats">
        <table role="grid" aria-label="Monatsplan — mit den Pfeiltasten bewegen, Eingabetaste öffnet den Tag"
          style={{ borderCollapse: "collapse", width: "100%", minWidth: 1040 }}>
          <thead>
            {/* Eine Zeile, die den ganzen Monat beantwortet: Höhe des Strichs
                ist die Dringlichkeit. Wer nur hier hinsieht, weiß Bescheid. */}
            <tr className="noprint">
              <th style={{ position: "sticky", left: 0, zIndex: 2, background: "var(--c15-plan-fix, var(--v4-flaeche))", textAlign: "left",
                padding: "10px 20px 4px", minWidth: 160 }}><Lab>Aufmerksamkeit</Lab></th>
              {tage.map((d) => { const t = lage.tage.find((x) => x.datum === d);
                return (<th key={d}
                  {...zelleBedienbar(() => oeffneTag(d),
                    `Aufmerksamkeit · ${fLang(d)}${t ? ` · ${t.text}` : " · unauffällig"}`, d === tage[0])}
                  style={{ padding: "10px 0 4px", cursor: "pointer", verticalAlign: "bottom" }}>
                  <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-end", height: 18 }}>
                    <span style={{ width: "58%", borderRadius: 2,
                      height: t ? (t.stufe === 2 ? 16 : 9) : 3,
                      background: t ? (t.stufe === 2 ? C.danger : C.warn) : C.line,
                      opacity: t ? 1 : .55 }} /></div></th>); })}
            </tr>
            <tr>
            <th style={{ position: "sticky", left: 0, zIndex: 2, background: "var(--c15-plan-fix, var(--v4-flaeche))", textAlign: "left",
              padding: "15px 20px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 160 }}><Lab>{m.einheitLabel}</Lab></th>
            {tage.map((d) => { const fei = feiertag(d, m.bundesland), we = dow(d) >= 5;
              const eng = Object.values(bes[d]).some((x) => x.status !== "ok");
              const blass = nurKnapp && !eng;
              return (<th key={d}
                {...zelleBedienbar(() => oeffneTag(d), kopfName(d, fei, eng))}
                style={{ padding: "9px 0 8px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 33, cursor: "pointer",
                  opacity: blass ? .3 : 1,
                  /* Nur noch der Kalender: Wochenende und Feiertag teilen sich
                     denselben stillen Ton. Vorher trug ein Feiertag C.dangerLight
                     — dieselbe Farbe wie eine Unterbesetzung, was beides
                     ununterscheidbar machte. */
                  background: d === d0 ? C.accentLight : (fei || we) ? C.flaecheStill : "transparent",
                  boxShadow: d === d0 ? `inset 0 -2px 0 ${C.accent}` : "none" }}>
                <div style={{ fontSize: 10.5, color: fei ? C.warn : we ? C.dim : C.dimmer, fontWeight: fei ? 700 : 500 }}>{fei ? "Fei" : DOW[dow(d)]}</div>
                {/* WP-40: unsichtbares Leerzeichen, damit der Kopf „So 01“ liest und nicht „So01“ (WCAG 2.5.3). */}
                {" "}<div style={{ fontSize: 13, color: d === d0 ? C.accent : C.text, fontWeight: d === d0 ? 700 : 500, ...NUM }}>{pad(pISO(d).getDate())}</div>
              </th>); })}
            {personen && stundenSichtbar(sitz) && <th scope="col" style={{ padding: "9px 14px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right" }}><Lab>Std.</Lab></th>}
          </tr></thead>
          <tbody>
            {sichtbareEinheiten.length === 0 && sichtbareDienstarten.length === 0 && (
              <tr><td colSpan={tage.length + 1 + (personen && stundenSichtbar(sitz) ? 1 : 0)}>
                <Leer titel="Keine Einträge" text="Mit diesem Filter wurden keine Einträge gefunden." />
              </td></tr>)}
            {sichtbareEinheiten.map(({ e, leute }) => (<Fragment key={e.id}>
              <tr className="row">
                <td style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--c15-plan-fix, var(--v4-flaeche))", padding: "11px 20px",
                  borderBottom: `1px solid ${C.lineSoft}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "var(--v4-r-pille)", background: lesbar(e.farbe, 3), flexShrink: 0 }} />
                    <div><div style={{ fontSize: 14, fontWeight: 500 }}>{e.name}</div>
                      <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>
                        {aktiveImZeitraum(m, tage[0], tage[tage.length - 1]).filter((p) => einheitenImZeitraum(p, tage[0], tage[tage.length - 1]).includes(e.id)).length} Pers. · Versatz {e.versatz}</div>
                      {/* IMP-6 Planwirkung (Vorgabe aus): die Zeile ist die Folge der Einheit (Betriebsmodell); bei AN nennt ein
                          Hinweis die Zahl der Personen mit eigenem Modell. AUS: nichts (Markup wie bisher). */}
                      {(() => { const t = schichtmodellHinweis(abweichendVomBetriebsmodell(m, e.id, tage));
                        return t && <div style={{ fontSize: 11.5, color: C.warn, maxWidth: 240, whiteSpace: "normal" }}>{t}</div>; })()}</div>
                  </div></td>
                {tage.map((d) => {
                  const da = map[einheitDienst(m, e.id, d)];
                  const fehlt = aktive(m, d).filter((p) => einheitAm(p, d) === e.id && abwesenheitAm(m, p.id, d)).length;
                  return (<td key={d}
                    {...zelleBedienbar(() => oeffneTag(d),
                      `${da ? `${da.kurz}${fehlt > 0 ? ` ${fehlt} ab` : ""} · ` : ""}${fLang(d)} · ${e.name}${da ? ` · ${da.name}` : " · frei"}${fehlt > 0 ? ` · ${fehlt} abwesend` : ""}`)}
                    style={{ padding: "6px 2px", textAlign: "center",
                    borderBottom: `1px solid ${C.lineSoft}`, cursor: "pointer",
                    background: d === d0 ? C.accentLight
                      : (dow(d) >= 5 || feiertag(d, m.bundesland)) ? C.flaecheStill : "transparent" }}>
                    {/* Vorher stand hier „−2". Das liest sich wie eine
                        Unterbesetzung, gemeint sind aber Abwesende — und ob
                        der Dienst dadurch unterbesetzt ist, sagen erst die
                        Besetzungszeilen weiter unten. */}
                    <Planzelle da={da} unten={fehlt > 0 ? `${fehlt} ab` : null} aktiv={d === d0} />
                  </td>); })}
              </tr>
              <Personenzeilen m={m} e={e} personen={leute} tage={tage} map={map} d0={d0} oeffneTag={oeffneTag} ym={ym}
                stunden={personen && stundenSichtbar(sitz)} /></Fragment>))}
            {sichtbareDienstarten.map((da, i) => (
              <tr key={da.id}>
                <td style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--c15-plan-fix, var(--v4-flaeche))", padding: "9px 20px",
                  borderTop: i === 0 ? `2px solid ${C.line}` : `1px solid ${C.lineSoft}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}><SchichtChip da={da} size={21} />
                    {/* Referenz 08: Zeile „Besetzung Spät“ unter den Einheiten — hier je Dienstart, mit Zahl und Füllstand
                        je Tag (der Zustand steht in Zahl und Balken, nicht in der Fläche). */}
                    <div><div style={{ fontSize: 12.5 }}>
                      <span className="mk-besetzung">Besetzung</span> {da.name}</div>
                      <div style={{ fontSize: 11, color: C.dimmer }}>{da.ort}</div></div></div></td>
                {tage.map((d) => { const b = (bes[d] || {})[da.id];
                  if (!b) return <td key={d} />;
                  const col = b.status === "ok" || b.status === "offen" ? C.dim : b.status === "warn" ? C.warn : C.danger;   // W79 F7: „offen“ grau
                  const anteil = b.bedarfOffen === true ? 0 : Math.min(100, Math.round((b.anzahl / Math.max(1, b.soll)) * 100));
                  const kalender = dow(d) >= 5 || feiertag(d, m.bundesland);
                  return (<td key={d}
                    {...zelleBedienbar(() => oeffneTag(d),
                      `${b.anzahl}/${sollAnzeige(b)} · ${fLang(d)} · ${da.name} · ${besetztText(b)}${b.qualFehlt ? " · Fachkraftquote nicht erfüllt" : ""}`)}
                    style={{ textAlign: "center", padding: "5px 1px", cursor: "pointer",
                      /* Fläche trägt den Kalender, nicht den Zustand. Der
                         Zustand steht in Zahl und Füllstand — „3/4" sagt, wie
                         weit es fehlt, eine rote Fläche sagt nur, dass etwas
                         fehlt. */
                      background: d === d0 ? C.accentLight : kalender ? C.flaecheStill : "transparent",
                      borderTop: i === 0 ? `2px solid ${C.line}` : `1px solid ${C.lineSoft}` }}>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                      <div style={{ fontSize: 11.5, lineHeight: 1.1, ...NUM }}>
                        <span style={{ color: col, fontWeight: b.status === "ok" ? 500 : 700 }}>{b.anzahl}</span>
                        <span style={{ color: C.dimmer, fontSize: 9.5 }} {...(b.bedarfOffen ? { title: BEDARF_OFFEN_TEXT } : {})}>/{sollAnzeige(b)}</span></div>
                      <div style={{ width: "72%", height: 3, borderRadius: "var(--v4-r-pille)", background: C.lineSoft, overflow: "hidden" }}>
                        <div style={{ width: `${anteil}%`, height: "100%",
                          background: b.status === "offen" ? C.dim : b.status === "ok" ? C.ok : b.status === "warn" ? C.warn : C.danger }} /></div>
                      {b.qualFehlt && <div title="Fachkraftquote nicht erfüllt"
                        style={{ width: 5, height: 5, borderRadius: "var(--v4-r-pille)", background: C.danger }} />}
                    </div></td>); })}
              </tr>))}
          </tbody>
        </table>
        </Scrollbereich>
      </Card></PlanGlas>
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap", marginTop: 18 }}>
        {dienstarten.map((d) => (
          <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <SchichtChip da={d} size={21} />
            <span style={{ fontSize: 13, color: C.dim, ...NUM }}>{d.name} · {dienstZeiten(d)} · {n1(dauer(d))} h</span>
          </div>))}
      </div>
      </>}
      <Tagesfazit lage={lage} onTag={oeffneTag} />
      <Anheftungen m={m} ym={ym} sitz={sitz} akt={akt} />
      <PlanerVerteilung m={m} ym={ym} sitz={sitz} />
      {/* V4.0-Schnitt (2026-11-29): ohne Freigabe des Planers (PLANER_AN) keine Planvorschlag-Fläche. Anheftungen und Verteilung
          bleiben: Anheftungen wirken auf die Ersatzsuche (einsatz.mjs), die Verteilung zeigt nur eine aktive Vorgabe (WP-I5). */}
      {PLANER_AN && <PlanerVorschlag m={m} ym={ym} sitz={sitz} akt={akt} />}
      {PLANER_AN && <PlanerVerbessern m={m} ym={ym} sitz={sitz} akt={akt} />}<PlanGutachten ym={ym} sitz={sitz} oeffneTag={oeffneTag} />
    </div>);
}
