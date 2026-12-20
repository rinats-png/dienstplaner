/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useRef, Fragment } from "react";
import { einheitAm, einheitenImZeitraum, einheitDienst, abweichendVomBetriebsmodell, imDienst, schichtmodellWirkungAm } from "../../server/lib/fachpruefung.mjs";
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
import { Personenzeilen, personenSichtbar, stundenSichtbar } from "./monatsplan-personen.jsx";
import { useListenFenster, ListenFensterLeiste } from "../lib/listenfenster.js";
import { PLANER_AN } from "../../server/lib/engine/planer.mjs";
import { Standortwahl, Standortleiste } from "../ui/leisten.jsx"; import { PlanGlas, SchichtChip } from "../crystal15/PlanGlas.jsx";
import { aktive, aktiveImZeitraum, befundeFuerEinteilung, besetzung, teamAuslastung, freigabeStand, ALLE_STANDORTE, einheitenAmStandort, sollAnzeige, besetztText, BEDARF_OFFEN_TEXT } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";
import { anzahlWort } from "../lib/rollen.js";
import { zelleBedienbar } from "../ui/raster.js";
import { monatsLage } from "../lib/planhilfen.js";
import { PlanungsreifeKarte } from "./automatisierung/PlanungsreifeKarte.jsx";
import { useTouchPlanung } from "../tablet/useTouchPlanung.js";
import { TabletMonatsplanWerkzeugleiste } from "../tablet/TabletMonatsplanWerkzeugleiste.jsx";
import { TabletDienstPanel } from "../tablet/TabletDienstPanel.jsx";
import { stufeRang } from "../warnstufen.js";
import { serverSetztDurch } from "../../server/lib/bestaetigungen.mjs";

/* WP-40 (WCAG 2.5.3 Label in Name): Der zugängliche Name einer Plan-Zelle beginnt mit dem, was sichtbar in ihr steht
   (Kopf: „So“ bzw. „Fei“ und „01“; Einheit: Kürzel und „2 ab“; Besetzung: „3/4“), danach folgt die Erklärung.
   Kopfzellen beginnen weiter mit „Tag · “ (pruefungen/browser/geraete-wp21-ablaeufe.mjs sucht danach). */
function kopfName(d, fei, eng) {
  const t = pISO(d);
  return `Tag · ${fei ? "Fei" : DOW[dow(d)]}, ${pad(t.getDate())}. ${MON[t.getMonth()]} ${t.getFullYear()}`
    + `${fei ? ` · ${fei} · ${DOW_LANG[dow(d)]}` : ""}${eng ? " · Engpass" : ""}`;
}

export function Monatsplan({ sitz, ym, setYm, oeffneTag, akt, schmal,
  standortId = ALLE_STANDORTE, setStandortId = () => {}, entwurf = null, istTablet = false, gehZu = null }) {
  const [suche, setSuche] = useState("");
  const [filterDienst, setFilterDienst] = useState("");
  const [filterQual, setFilterQual] = useState("");
  const [filterTeam, setFilterTeam] = useState("");
  const [nurKnapp, setNurKnapp] = useState(false);
  const [woche, setWoche] = useState(false);   // Referenz 08: Woche (Wochenliste) oder Monat (Raster)
  const [tabletDichte, setTabletDichte] = useState("kompakt");
  const [tabletPanel, setTabletPanel] = useState(null);
  const planBuchRef = useRef(null);
  /* Design-Abgleich 08 (W3): Personenzeilen unter den Gruppenzeilen, ab 1440 px an (monatsplan-personen.jsx). */
  const [personen, setPersonen] = useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(min-width: 1440px)").matches);
  const m = sitz.mandant;
  const touch = useTouchPlanung({
    onAblegen: ({ quelle, ziel }) => {
      if (!quelle || !ziel || !akt || typeof akt.setzeAbweichung !== "function") return;
      if (!darf(sitz, "plan.edit.unit")) return;
      const pid = quelle.mitarbeiterId || quelle.personId;
      const zielPid = ziel.mitarbeiterId || pid;
      const dienstId = quelle.dienstart || quelle.dienstId;
      if (!pid || !ziel.datum || !dienstId) return;
      const altZiel = (m.abweichungen || {})[`${zielPid}|${ziel.datum}`] || "-";
      akt.setzeAbweichung(zielPid, ziel.datum, dienstId);
      if (quelle.datum && (quelle.datum !== ziel.datum || pid !== zielPid)) {
        akt.setzeAbweichung(pid, quelle.datum, "-");
      }
      if (typeof planBuchRef.current === "function") {
        planBuchRef.current({
          beschreibung: `Verschoben nach ${ziel.datum}`,
          rueckgaengig: () => {
            akt.setzeAbweichung(zielPid, ziel.datum, altZiel);
            if (quelle.datum && (quelle.datum !== ziel.datum || pid !== zielPid)) {
              akt.setzeAbweichung(pid, quelle.datum, dienstId);
            }
          },
          wiederholen: () => {
            akt.setzeAbweichung(zielPid, ziel.datum, dienstId);
            if (quelle.datum && (quelle.datum !== ziel.datum || pid !== zielPid)) {
              akt.setzeAbweichung(pid, quelle.datum, "-");
            }
          },
        });
      }
    },
  });
  planBuchRef.current = touch.planAenderungBuchen;
  const dienstarten = useMemo(() => (Array.isArray(m.dienstarten) ? m.dienstarten : []), [m.dienstarten]);
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const tage = useMemo(() => Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`), [ym, n]);
  const map = useMemo(() => Object.fromEntries(dienstarten.map((d) => [d.id, d])), [dienstarten]);
  const d0 = heute();
  const bes = useMemo(() => Object.fromEntries(tage.map((d) => [d, besetzung(m, d)])), [m, tage]);
  const shift = (k) => { const d = new Date(y, mo - 1 + k, 1); setYm(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };
  const lage = useMemo(() => monatsLage(m, tage, bes), [m, tage, bes]);
  const lageMap = useMemo(() => new Map(lage.tage.map((x) => [x.datum, x])), [lage.tage]);
  const ta = useMemo(() => teamAuslastung(m, ym, tage[0], standortId), [m, ym, tage, standortId]);
  /* Nur die Einheiten des gewählten Standorts erscheinen im Raster. Die
     Besetzungszeilen darunter bleiben, wie sie sind — eine Dienstart ist
     eine Eigenschaft des Betriebs, nicht eines Hauses. */
  const einheiten = useMemo(() => einheitenAmStandort(m, standortId) || [], [m, standortId]);
  /* Performance 2027: Personenanzahl, Personengruppierung je Einheit und Abwesende je Tag/Einheit
     in einem einzigen Durchlauf (O(N + A) statt O(E × 31 × N)). */
  const { personenJeEinheit, leuteJeEinheit, abwesendJeTagEinheit } = useMemo(() => {
    const von = tage[0], bis = tage[tage.length - 1];
    const pje = new Map();
    const lje = new Map();
    const aktMonat = aktiveImZeitraum(m, von, bis);
    for (let i = 0; i < aktMonat.length; i += 1) {
      const p = aktMonat[i];
      const eids = einheitenImZeitraum(p, von, bis);
      for (let j = 0; j < eids.length; j += 1) {
        const id = eids[j];
        pje.set(id, (pje.get(id) || 0) + 1);
        if (p.sichtbereich !== "fremd" && personenSichtbar(sitz, id)) {
          let l = lje.get(id);
          if (!l) { l = []; lje.set(id, l); }
          l.push(p);
        }
      }
    }
    const ate = new Map();
    const abws = Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [];
    if (abws.length) {
      const personById = new Map();
      const alleP = Array.isArray(m.personen) ? m.personen : [];
      for (let i = 0; i < alleP.length; i += 1) {
        const p = alleP[i];
        if (p && !personById.has(p.id)) personById.set(p.id, p);
      }
      const gesehen = new Set();
      for (let i = 0; i < abws.length; i += 1) {
        const a = abws[i];
        if (!a || !a.von || !a.bis || a.bis < von || a.von > bis) continue;
        const p = personById.get(a.personId);
        if (!p) continue;
        for (let ti = 0; ti < tage.length; ti += 1) {
          const d = tage[ti];
          if (d < a.von || d > a.bis || !imDienst(p, d)) continue;
          const pk = `${p.id}|${d}`;
          if (gesehen.has(pk)) continue;
          gesehen.add(pk);
          const eid = einheitAm(p, d);
          if (!eid) continue;
          const key = `${eid}|${d}`;
          ate.set(key, (ate.get(key) || 0) + 1);
        }
      }
    }
    return { personenJeEinheit: pje, leuteJeEinheit: lje, abwesendJeTagEinheit: ate };
  }, [m, sitz, tage]);
  const suchbegriff = suche.trim().toLowerCase();
  const sichtbareEinheiten = useMemo(() => einheiten
    .filter((e) => !filterTeam || e.id === filterTeam)
    .map((e) => ({ e, gruppeTrifft: e.name.toLowerCase().includes(suchbegriff) }))
    .map(({ e, gruppeTrifft }) => {
      if (!personen) return { e, gruppeTrifft, leute: [] };
      const basis = (leuteJeEinheit.get(e.id) || []).filter((p) => {
        if (!filterQual) return true;
        const q = Array.isArray(p.qualifikationen) ? p.qualifikationen : [];
        return q.includes(filterQual);
      });
      if (!suchbegriff || gruppeTrifft) return { e, gruppeTrifft, leute: basis };
      const leute = basis.filter((p) => `${p.vorname} ${p.nachname} ${p.funktion || ""}`.toLowerCase().includes(suchbegriff));
      return { e, gruppeTrifft, leute };
    })
    .filter(({ gruppeTrifft, leute }) => !suchbegriff || gruppeTrifft || leute.length),
  [einheiten, filterTeam, filterQual, suchbegriff, personen, leuteJeEinheit]);
  const gesamtPersonenzeilen = useMemo(() => (personen ? sichtbareEinheiten.reduce((s, x) => s + x.leute.length, 0) : 0), [personen, sichtbareEinheiten]);
  const zeilenFenster = useListenFenster(gesamtPersonenzeilen, 60, `${ym}|${standortId}|${suche}|${personen}`);
  const gerenderteEinheiten = useMemo(() => {
    if (!personen || !zeilenFenster.hatMehr) return sichtbareEinheiten;
    let rest = zeilenFenster.zeigen;
    return sichtbareEinheiten.map((x) => {
      if (rest <= 0) return { ...x, leute: [] };
      if (x.leute.length <= rest) { rest -= x.leute.length; return x; }
      const teil = x.leute.slice(0, rest);
      rest = 0;
      return { ...x, leute: teil };
    });
  }, [personen, zeilenFenster.hatMehr, zeilenFenster.zeigen, sichtbareEinheiten]);
  const hatSchichtmodellWirkung = useMemo(
    () => !!(tage.length && (schichtmodellWirkungAm(tage[0], m) || schichtmodellWirkungAm(tage[tage.length - 1], m))),
    [m, tage],
  );
  const sichtbareDienstarten = useMemo(() => dienstarten.filter((da) => (!filterDienst || da.id === filterDienst)
    && (!suchbegriff || da.name.toLowerCase().includes(suchbegriff)
      || da.kurz.toLowerCase().includes(suchbegriff))), [dienstarten, filterDienst, suchbegriff]);
  const stName = standortId === ALLE_STANDORTE ? null
    : ((m.standorte || []).find((s) => s.id === standortId) || {}).name;
  const freigabe = freigabeStand(m, ym);
  const aenderungenImMonat = Array.isArray(m.aenderungen)
    ? m.aenderungen.filter((a) => a && typeof a.datum === "string" && a.datum.startsWith(`${ym}-`)).length
    : 0;
  const unveroeffentlichteAnzahl = freigabe ? 0 : Math.max(1, aenderungenImMonat);
  const panelDatum = (tabletPanel && tabletPanel.eintrag && tabletPanel.eintrag.datum) || d0;
  const panelPersonen = useMemo(
    () => (istTablet && tabletPanel && tabletPanel.offen
      ? aktive(m, panelDatum).map((p) => ({ id: p.id, name: `${p.vorname} ${p.nachname}` }))
      : []),
    [istTablet, tabletPanel, m, panelDatum],
  );
  const panelDienstarten = useMemo(
    () => (istTablet
      ? dienstarten.map((d) => ({ id: d.id, name: d.name, beginn: d.start, ende: d.ende, pauseMin: d.pause || 0 }))
      : []),
    [istTablet, dienstarten],
  );
  const panelKonflikte = useMemo(() => {
    if (!istTablet || !tabletPanel || !tabletPanel.offen) return [];
    const e = tabletPanel.eintrag;
    if (!e || !e.mitarbeiterId || !e.datum || !e.dienstart) return [];
    return befundeFuerEinteilung(m, e.mitarbeiterId, e.datum, e.dienstart).befunde.map((b, i) => ({
      id: `${b.regel || "k"}-${i}`,
      schwere: stufeRang(b.stufe) >= 2 ? "fehler" : "warnung",
      regel: b.regel || "",
      meldung: b.text || b.titel || String(b.regel || ""),
    }));
  }, [istTablet, tabletPanel, m]);

  const speichereTabletPanel = (entwurfDaten) => {
    if (!akt || typeof akt.setzeAbweichung !== "function") return;
    const pid = entwurfDaten.mitarbeiterId;
    const datum = entwurfDaten.datum;
    const dienstId = entwurfDaten.dienstart || "-";
    const vorher = (m.abweichungen || {})[`${pid}|${datum}`] || "-";
    const anwenden = (best) => {
      akt.setzeAbweichung(pid, datum, dienstId, best);
      touch.planAenderungBuchen({
        beschreibung: `${datum}: ${dienstId === "-" ? "Frei" : dienstId}`,
        rueckgaengig: () => akt.setzeAbweichung(pid, datum, vorher),
        wiederholen: () => akt.setzeAbweichung(pid, datum, dienstId, best),
      });
      setTabletPanel(null);
    };
    if (dienstId === "-") {
      anwenden();
      return;
    }
    const befunde = befundeFuerEinteilung(m, pid, datum, dienstId).befunde;
    if (befunde.some((b) => stufeRang(b.stufe) >= 2 && serverSetztDurch(b.regel)) && typeof akt.mitWarnung === "function") {
      akt.mitWarnung(m, {
        titel: "Einteilung prüfen",
        knopf: "Einteilen",
        eintraege: [{ personId: pid, datum, dienstId }],
        ausfuehren: (best) => anwenden(best),
      });
      return;
    }
    anwenden();
  };

  return (
    <div
      className={istTablet ? "mp-kompakt tmp-wurzel" : "mp-kompakt"}
      data-dichte={istTablet ? tabletDichte : undefined}
      style={istTablet ? { "--tmp-zoom": String(touch.zoom), paddingBottom: 96, backgroundColor: "transparent" } : undefined}
    >
      <H1 sub={`${stName || m.name} · ${anzahlWort(einheiten.length, m.einheitLabel)}`}
        right={<div style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap" }} className="noprint mp-werkzeugleiste">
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
      <details className="mp-details" open={entwurfAktiv(m)}>
        <summary className="mp-details-kopf noprint">
          <span className="mp-details-titel">Kennzahlen, Freigabe &amp; Standorte</span>
          <span className="mp-details-meta">
            {freigabe ? `Freigegeben · Stand ${freigabe.stand}` : "Entwurf"}{stName ? ` · ${stName}` : ""}
          </span>
        </summary>
        <div className="mp-details-inhalt">
          <Monatskennzahlen sitz={sitz} ym={ym} tage={tage} bes={bes} ta={ta} />
          <Freigabeleiste sitz={sitz} ym={ym} akt={akt} ohneKnopf />{entwurf}
          {standortId === ALLE_STANDORTE && (
            <Standortleiste m={m} wert={standortId} setWert={setStandortId} />)}
        </div>
      </details>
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
              {tage.map((d) => { const t = lageMap.get(d);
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
            {gerenderteEinheiten.map(({ e, leute }) => (<Fragment key={e.id}>
              <tr className="row">
                <td style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--c15-plan-fix, var(--v4-flaeche))", padding: "11px 20px",
                  borderBottom: `1px solid ${C.lineSoft}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "var(--v4-r-pille)", background: lesbar(e.farbe, 3), flexShrink: 0 }} />
                    <div><div style={{ fontSize: 14, fontWeight: 500 }}>{e.name}</div>
                      <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>
                        {personenJeEinheit.get(e.id) || 0} Pers. · Versatz {e.versatz}</div>
                      {/* IMP-6 Planwirkung (Vorgabe aus): die Zeile ist die Folge der Einheit (Betriebsmodell); bei AN nennt ein
                          Hinweis die Zahl der Personen mit eigenem Modell. AUS: nichts (Markup wie bisher). */}
                      {hatSchichtmodellWirkung && (() => { const t = schichtmodellHinweis(abweichendVomBetriebsmodell(m, e.id, tage));
                        return t && <div style={{ fontSize: 11.5, color: C.warn, maxWidth: 240, whiteSpace: "normal" }}>{t}</div>; })()}</div>
                  </div></td>
                {tage.map((d) => {
                  const da = map[einheitDienst(m, e.id, d)];
                  const fehlt = abwesendJeTagEinheit.get(`${e.id}|${d}`) || 0;
                  return (<td key={d}
                    {...zelleBedienbar(() => {
                      if (istTablet) {
                        if (touch.tippQuelle) {
                          touch.tippZielAnwenden({ mitarbeiterId: touch.tippQuelle.mitarbeiterId, datum: d, einsatzbereich: e.id });
                          return;
                        }
                        const erstePerson = (leuteJeEinheit.get(e.id) || [])[0] || aktive(m, d)[0] || null;
                        setTabletPanel({
                          offen: true,
                          modus: da ? "bearbeiten" : "neu",
                          eintrag: {
                            id: `${e.id}|${d}`,
                            mitarbeiterId: erstePerson ? erstePerson.id : "",
                            datum: d,
                            beginn: da ? da.start : "",
                            ende: da ? da.ende : "",
                            pauseMin: da ? (da.pause || 0) : 0,
                            dienstart: da ? da.id : "",
                            standort: standortId !== ALLE_STANDORTE ? standortId : (e.standortId || ""),
                            einsatzbereich: e.id,
                          },
                        });
                        return;
                      }
                      oeffneTag(d);
                    },
                      `${da ? `${da.kurz}${fehlt > 0 ? ` ${fehlt} ab` : ""} · ` : ""}${fLang(d)} · ${e.name}${da ? ` · ${da.name}` : " · frei"}${fehlt > 0 ? ` · ${fehlt} abwesend` : ""}`)}
                    {...(istTablet ? touch.erzeugeZeigerProps(`${e.id}|${d}`, { datum: d, einsatzbereich: e.id, dienstart: da ? da.id : "" }) : {})}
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
        {personen && <ListenFensterLeiste fenster={zeilenFenster} gesamt={gesamtPersonenzeilen} schwelle={60} einheit="Personen" />}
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
      <PlanungsreifeKarte sitz={sitz} ym={ym} gehZu={gehZu} nurBeiLuecken />
      {PLANER_AN && <PlanerVorschlag m={m} ym={ym} sitz={sitz} akt={akt} />}
      {PLANER_AN && <PlanerVerbessern m={m} ym={ym} sitz={sitz} akt={akt} />}<PlanGutachten ym={ym} sitz={sitz} oeffneTag={oeffneTag} />
      {istTablet && (
        <TabletMonatsplanWerkzeugleiste
          monatLabel={`${MON[mo - 1]} ${y}`}
          onVorherigerMonat={() => shift(-1)}
          onNaechsterMonat={() => shift(1)}
          onHeute={() => setYm(d0.slice(0, 7))}
          zoom={touch.zoom}
          zoomMin={touch.zoomMin}
          zoomMax={touch.zoomMax}
          onZoomVerkleinern={touch.zoomVerkleinern}
          onZoomVergroessern={touch.zoomVergroessern}
          onZoomZuruecksetzen={touch.zoomZuruecksetzen}
          dichte={tabletDichte}
          onDichteChange={setTabletDichte}
          suche={suche}
          onSucheChange={setSuche}
          filter={{
            standort: standortId === ALLE_STANDORTE ? "" : standortId,
            qualifikation: filterQual,
            team: filterTeam,
            nurLuecken: nurKnapp,
          }}
          onFilterChange={(f) => {
            setStandortId(f.standort || ALLE_STANDORTE);
            setFilterQual(f.qualifikation || "");
            setFilterTeam(f.team || "");
            setNurKnapp(Boolean(f.nurLuecken));
          }}
          onFilterZuruecksetzen={() => {
            setSuche("");
            setStandortId(ALLE_STANDORTE);
            setFilterQual("");
            setFilterTeam("");
            setNurKnapp(false);
            setFilterDienst("");
          }}
          standorte={m.standorte || []}
          qualifikationen={m.qualifikationen || []}
          teams={einheiten}
          unveroeffentlichteAnzahl={unveroeffentlichteAnzahl}
          onPlanFreigeben={() => { if (akt && typeof akt.freigeben === "function") akt.freigeben(ym); }}
          freigabeErlaubt={darf(sitz, "plan.publish") && !entwurfAktiv(m)}
          zeigeFreigabeKnopf={false}
          kannUndo={touch.kannUndo}
          kannRedo={touch.kannRedo}
          undoTitel={touch.undoTitel}
          redoTitel={touch.redoTitel}
          onUndo={touch.undo}
          onRedo={touch.redo}
          auswahlAnzahl={touch.auswahlAnzahl}
          onAuswahlLeeren={touch.auswahlLeeren}
        />
      )}
      {istTablet && tabletPanel && tabletPanel.offen && (
        <TabletDienstPanel
          offen
          modus={tabletPanel.modus}
          eintrag={tabletPanel.eintrag}
          mitarbeiter={panelPersonen}
          dienstarten={panelDienstarten}
          standorte={m.standorte || []}
          einsatzbereiche={einheiten}
          qualifikationen={m.qualifikationen || []}
          konflikte={panelKonflikte}
          onSpeichern={speichereTabletPanel}
          onAbbrechen={() => setTabletPanel(null)}
          onVerschiebenStarten={(entwurfDaten) => {
            touch.tippVerschiebenStarten({
              mitarbeiterId: entwurfDaten.mitarbeiterId,
              datum: entwurfDaten.datum,
              dienstart: entwurfDaten.dienstart,
            });
            setTabletPanel(null);
            if (akt && typeof akt.melde === "function") {
              akt.melde("Zielzelle antippen, um den Dienst zu verschieben.");
            }
          }}
          schreibgeschuetzt={!darf(sitz, "plan.edit.unit")}
        />
      )}
    </div>);
}
