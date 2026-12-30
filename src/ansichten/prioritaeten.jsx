/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useEffect } from "react";
import { stempelVorgang } from "../stempelvorgang.js";
import { pad, addDays, dim_ } from "../regelwerk.js";
import { C } from "../farben.js";
import { klickbar, Card, Btn, Pill } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { heute, fLang, fKurz } from "../lib/datum.js";
import { Icon } from "../gestalt/icons.jsx";
import { Bogen, Fortschritt, Checkliste } from "../gestalt/bausteine.jsx";
import { Seitenkarte, Abschnittskopf } from "../gestalt/ansichten.jsx";
import { monatslage as ppugvMonatslage } from "../ppugv.js";
import { AufgabeSymbol } from "./stempeluhr.jsx";
import { KorrekturKarte } from "./korrekturen.jsx";
import { AenderungenKarte } from "./intelligence/Aenderungsuebersicht.jsx";
import { AusfallKarte } from "./intelligence/AusfallVorschlag.jsx";
import { NachrichtenWerkstattKarte } from "./intelligence/NachrichtenWerkstatt.jsx";
import { FragenKarte } from "./intelligence/FragenAnDaten.jsx";
import { DienstKarte } from "./dienstkarte.jsx";
import { personTag, besetzung, offeneErfassung, useSchutzkonflikte, nachweisLage, tagesaufgaben, einrichtungsstand, belastbarkeit } from "../lib/fachlogik.js";
import { darf, nurPruefzugang } from "../lib/berechtigung.js";
import { ppugvZeilen, ppugvBrancheAktiv } from "../lib/planhilfen.js";
import { besetzungEinheit } from "../../server/lib/engine/bereich.mjs";
import { StartGruss, StartAktionen, StartBento, StartBereich, StartPlanZugang, bereichsAuswahl, bereichAusWahl, schnellwege } from "../komponenten/startkacheln.jsx";
import { PlanungsreifeKarte } from "./automatisierung/PlanungsreifeKarte.jsx";
import { CrystalKarte } from "../crystal15/CrystalFormen.jsx";


/* ==========================================================================
   HEUTE PRIORISIEREN
   Die Startseite sagt nicht, was alles da ist — sie sagt, was zuerst dran ist.
   Höchstens drei Sachen, jede mit einer Zahl, einem Satz und einem Weg — seit der Designreferenz (Ansicht 00) in der
   Kachel „Heute zu erledigen“ neben „Heute im Dienst“, „Diese Woche“ und „Prüfung“ (src/komponenten/startkacheln.jsx).
   Alles Weitere liegt darunter und ist eingeklappt.
   ========================================================================== */
export function Prioritaeten({ sitz, akt, gehZu, oeffneTag }) {
  const m = sitz.mandant, p = sitz.person;
  const d0 = heute();
  /* Nur für Planung und Leitung (dieselbe Bedingung wie die Pflichtaufgabe unten); entprellt, in Häppchen (Nachtrag WP-22b). */
  const schutzkonflikte = useSchutzkonflikte(sitz, darf(sitz, "pattern.edit") || darf(sitz, "org.edit"));
  const [alles, setAlles] = useState(false);
  /* Bereichsumschalter (E-15): Leitung und Planung beginnen mit „Alle Bereiche“, die Schichtverantwortung mit ihrer Einheit. */
  const auswahl = bereichsAuswahl(sitz);
  const [bereichWahl, setBereich] = useState(null);
  const bereich = bereichAusWahl(auswahl, bereichWahl);
  const gross = typeof window !== "undefined" && Array.isArray(m && m.personen) && m.personen.length > 250;
  const [aufgabenAsync, setAufgabenAsync] = useState(() => ({ key: null, data: null }));
  const [belastbarAsync, setBelastbarAsync] = useState(() => ({ key: null, data: null }));
  const sitzKey = `${m && m.id}|${p.id}|${d0}`;
  const aufgabenSync = useMemo(() => (gross ? null : tagesaufgaben(sitz)), [gross, m, p.id]);
  const belastbarSync = useMemo(() => (gross || !darf(sitz, "plan.view.unit") ? null : belastbarkeit(m, 4)), [gross, m, sitz]);
  useEffect(() => {
    if (!gross) return undefined;
    let aktiv = true;
    const t1 = setTimeout(() => {
      if (!aktiv) return;
      setAufgabenAsync({ key: sitzKey, data: tagesaufgaben(sitz) });
    }, 40);
    const t2 = darf(sitz, "plan.view.unit") ? setTimeout(() => {
      if (!aktiv) return;
      setBelastbarAsync({ key: sitzKey, data: belastbarkeit(m, 4) });
    }, 120) : null;
    return () => { aktiv = false; clearTimeout(t1); if (t2 !== null) clearTimeout(t2); };
  }, [gross, m, sitzKey]);
  const aufgaben = gross ? (aufgabenAsync.key === sitzKey && aufgabenAsync.data ? aufgabenAsync.data : []) : aufgabenSync;
  const belastbarDaten = gross ? (belastbarAsync.key === sitzKey ? belastbarAsync.data : null) : belastbarSync;
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const meinDienst = p.imSchichtdienst !== false ? personTag(m, p, d0) : null;
  const meineDa = meinDienst && meinDienst.dienstId ? map[meinDienst.dienstId] : null;
  /* Eigene Zeiterfassung: wie in Tagesstart und MHeute — wer im Schichtdienst steht. */
  const vorgang = p.imSchichtdienst !== false ? stempelVorgang(m, p, d0) : null;
  /* Ohne Vornamen wurde daraus „Guten Tag, ." — bei einem frisch angelegten
     Betrieb steht dort noch nichts. Der Satz ohne Anrede ist der bessere. */
  const anrede = (p.vorname || "").trim();

  const offeneAntraege = useMemo(
    () => (darf(sitz, "req.approve.unit") ? (m.anfragen || []).filter((a) => a.status === "offen" && a.typ !== "einsatz") : []),
    [m.anfragen, sitz]
  );

  /* Die drei wichtigsten Sachen — nach Dringlichkeit und Tragweite geordnet. */
  const oben = useMemo(() => {
    const l = [];
    const bes = besetzung(m, d0);
    const luecken = Object.values(bes).filter((b) => b.soll > 0 && b.diff < 0);
    if (luecken.length && darf(sitz, "plan.edit.unit"))
      l.push({ id: "luecke", zahl: luecken.reduce((a, b) => a + Math.abs(b.diff), 0),
        einheit: "Plätze", titel: "Heute fehlt Besetzung",
        text: luecken.map((b) => `${b.da.name} ${b.anzahl}/${b.soll}`).join(" · "),
        ton: "danger", weg: () => oeffneTag(d0), knopf: "Lücken schließen" });

    /* RB-2: Eine offene Krankmeldung ist dringend (tagesaufgaben) und gehört zu den obersten Sachen, nicht nur in die
       eingeklappte Liste — dieselbe Zahl und dieselbe Berechtigung wie dort. */
    const km = aufgaben.find((a) => a.art === "krankmeldung");
    if (km)
      l.push({ id: "krankmeldung", zahl: km.anzahl, einheit: km.anzahl === 1 ? "Meldung" : "Meldungen",
        titel: "Krankmeldung zu bestätigen", text: km.text,
        ton: "danger", weg: () => gehZu("lage"), knopf: "Im Lagebild öffnen" });

    const offen = offeneAntraege.length;
    if (offen && darf(sitz, "req.approve.unit"))
      l.push({ id: "antraege", zahl: offen, einheit: offen === 1 ? "Antrag" : "Anträge",
        titel: "Warten auf Entscheidung",
        text: "Die Kapazitätsansicht zeigt vor der Entscheidung, welche Wochen dadurch kippen.",
        ton: "warn", weg: () => gehZu("antraege"), knopf: "Anträge ansehen" });

    if (darf(sitz, "staff.view")) {
      const nl = nachweisLage(m);
      if (nl.abgelaufen.length)
        l.push({ id: "nachweise", zahl: nl.abgelaufen.length, einheit: "Nachweise",
          titel: "Sind abgelaufen",
          text: nl.abgelaufen.slice(0, 3).map((x) => `${x.person.nachname} · ${x.qual.name}`).join(" · "),
          ton: "danger", weg: () => gehZu("nachweise"), knopf: "Nachweise prüfen" });
    }

    if (darf(sitz, "plan.view.unit") && belastbarDaten) {
      const bl = belastbarDaten.filter((w) => w.stufe === "ohne Reserve");
      if (bl.length)
        l.push({ id: "reserve", zahl: bl.length, einheit: bl.length === 1 ? "Woche" : "Wochen",
          titel: "Ohne jede Reserve",
          text: `Ab ${fKurz(bl[0].von)} verträgt ${bl[0].schwaechste ? bl[0].schwaechste.da.name : "ein Dienst"} keinen einzigen Ausfall mehr.${bl[0].vorgabenUnvollstaendig ? " Reserve evtl. zu hoch: interne Vorgaben nicht vollständig geprüft." : ""}`,
          ton: "warn", weg: () => gehZu("belastbarkeit"), knopf: "Belastbarkeit ansehen" });
    }

    if (p.imSchichtdienst !== false && !nurPruefzugang(sitz)) {
      const zeiten = offeneErfassung(m, p, addDays(d0, -1)).length;
      if (zeiten)
        l.push({ id: "zeiten", zahl: zeiten, einheit: zeiten === 1 ? "Tag" : "Tage", titel: "Zeiten bestätigen",
          text: "Solange sie offen sind, bleibt dein Stundenkonto eine Hochrechnung.",
          ton: "warn", weg: () => gehZu("meine"), knopf: "Jetzt bestätigen" });
    }

    const es = einrichtungsstand(m);
    if (!es.fertig && darf(sitz, "org.edit"))
      l.push({ id: "einrichtung", zahl: es.offen.length,
        einheit: es.offen.length === 1 ? "Schritt" : "Schritte", titel: "Bis zum laufenden Betrieb",
        text: es.offen[0].titel + " — " + es.offen[0].text,
        ton: "accent", weg: () => gehZu(es.offen[0].ziel), knopf: "Weiter einrichten" });

    /* Offene Schutzkonflikte (A2): eine Pflichtaufgabe für Planung und Leitung,
       bis umgeplant ist — vor allem anderen. */
    if (darf(sitz, "pattern.edit") || darf(sitz, "org.edit")) {
      const sk = [...schutzkonflikte.values()].sort((a, b) => (a.datum < b.datum ? -1 : 1));
      if (sk.length)
        l.unshift({ id: "schutzkonflikt", zahl: sk.length, einheit: sk.length === 1 ? "Einteilung" : "Einteilungen",
          titel: "Widersprechen einer Schutz- oder Einsatzregel",
          text: `${sk.slice(0, 3).map((x) => `${x.person.nachname} · ${fKurz(x.datum)}`).join(" · ")} — bitte umplanen.`,
          ton: "danger", weg: () => oeffneTag(sk[0].datum), knopf: "Umplanen" });
    }
    const rang = { danger: 0, warn: 1, accent: 2 };
    return l.sort((a, b) => rang[a.ton] - rang[b.ton]).slice(0, 3);
  }, [m, p.id, sitz, schutzkonflikte, aufgaben, belastbarDaten, offeneAntraege]);

  const antraegeStand = useMemo(() => {
    if (!darf(sitz, "req.approve.unit")) return null;
    const labels = { urlaub: "Urlaub", tausch: "Tausch", krank: "Krank", frei: "Frei", sonderurlaub: "Sonderurlaub", gleitzeit: "Gleitzeit" };
    const counts = new Map();
    for (const a of offeneAntraege) {
      const raw = a && (a.art || a.typ);
      const key = String(raw || "sonstiges").toLowerCase();
      const label = labels[key] || (raw ? String(raw) : "Sonstiges");
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return {
      anzahl: offeneAntraege.length,
      details: [...counts.entries()].slice(0, 3).map(([k, n]) => `${n} ${k}`).join(" · "),
      inOben: oben.some((o) => o.id === "antraege"),
      weg: () => gehZu("antraege"),
    };
  }, [sitz, offeneAntraege, oben, gehZu]);

  const rest = aufgaben.filter((a) => !oben.some((o) => o.id === a.art || o.id === a.ziel));
  const ohneBereich = !!(auswahl && auswahl.ohneBereich);
  const sichtbareLuecken = useMemo(() => {
    if (ohneBereich || !darf(sitz, "plan.view.unit")) return 0;
    const bes = bereich ? besetzungEinheit(m, bereich, d0) : besetzung(m, d0);
    return Object.values(bes).reduce((a, b) => a + (b && !b.bedarfOffen && b.soll > 0 && b.diff < 0 ? Math.abs(b.diff) : 0), 0);
  }, [m, d0, sitz, bereich, ohneBereich]);

  return (
    <div className="st-seite">
      {/* W-C02 Reihenfolge: Begrüßung + Datum -> Bereichsauswahl + direkter Dienstplanzugang -> Besetzung/Aufgaben/Woche ->
          organisatorische Hinweise -> sekundäre Schnellaktionen. Alle Zahlen stammen aus bestehenden Fachfunktionen. */}
      <StartGruss anrede={anrede} text={`${fLang(d0)} · ${oben.length === 0
        ? sichtbareLuecken > 0
          ? sichtbareLuecken === 1
            ? "Heute ist 1 Platz unbesetzt."
            : `Heute sind ${sichtbareLuecken} Plätze unbesetzt.`
          : "Nichts braucht heute deine Aufmerksamkeit. Der Plan trägt."
        : oben.length === 1 ? "Eine Sache steht heute an." : `${oben.length} Dinge stehen heute an — das erste zuerst.`}`} />
      <div className="st-leitbar">
        <StartBereich auswahl={auswahl} wert={bereich} setWert={setBereich} />
        <StartPlanZugang sitz={sitz} gehZu={gehZu} ohneBereich={ohneBereich} />
      </div>
      <StartBento sitz={sitz} oben={oben} d0={d0} gehZu={gehZu} oeffneTag={oeffneTag} einheit={bereich}
        ohneBereich={ohneBereich} belastbar={belastbarDaten} antraegeStand={antraegeStand} />
      <PlanungsreifeKarte sitz={sitz} gehZu={gehZu} nurBeiLuecken />

      {/* Einrichtung und Untergrenzen: nur, wo es etwas zu zeigen gibt. */}
      {(() => {
        const es = einrichtungsstand(m);
        const zeigEinr = !es.fertig && darf(sitz, "org.edit");
        const ugEinh = ppugvBrancheAktiv(m.branche) && darf(sitz, "plan.view.unit")
          ? (m.einheiten || []).filter((e) => !e.pool && e.ppugvBereich) : [];
        if (!zeigEinr && !ugEinh.length) return null;
        const [y0, mo0] = d0.split("-").map(Number);
        const tageMonat = Array.from({ length: dim_(y0, mo0 - 1) }, (_, i) => `${d0.slice(0, 7)}-${pad(i + 1)}`);
        const ug = ugEinh.map((e) => ({ e, l: ppugvMonatslage(ppugvZeilen(m, e, tageMonat)) }));
        const gesamt = ug.reduce((a, x) => a + x.l.gesamt, 0);
        const gruen = ug.reduce((a, x) => a + x.l.gruen, 0);
        const rot = ug.reduce((a, x) => a + x.l.rot, 0);
        const grau = ug.reduce((a, x) => a + x.l.grau, 0);
        return (
          <div className="startpaar">
            {zeigEinr && (
              <Seitenkarte className="c15f-karte c15f-asym" titel="Einrichtung" sub="Diese Schritte fehlen noch für den vollständigen Betrieb.">
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                  <div style={{ flex: 1 }}><Fortschritt wert={es.anteil} hoehe={8} label="Einrichtung" /></div>
                  <b style={{ color: C.accent, fontSize: 13, ...NUM }}>{es.anteil} %</b>
                </div>
                <Checkliste punkte={es.schritte.map((st) => ({
                  text: st.titel, erledigt: st.erledigt, onClick: st.erledigt ? undefined : () => gehZu(st.ziel) }))} />
              </Seitenkarte>)}
            {ug.length > 0 && (
              <Seitenkarte className="c15f-karte" titel="Untergrenzen im Monat" sub="Schichten je Bereich nach PpUGV, Stand dieses Monats.">
                <Bogen segmente={[{ wert: gruen, ton: "ok", label: `${gruen} eingehalten` },
                  { wert: rot, ton: "danger", label: `${rot} unterschritten` },
                  { wert: grau, label: `${grau} nicht bewertbar` }]}
                  zahl={gesamt ? `${Math.round((gruen / gesamt) * 100)} %` : "—"} kopf="Eingehalten"
                  beschriftung={`${gruen} von ${gesamt} Schichten eingehalten, ${rot} unterschritten, ${grau} nicht bewertbar`} />
                <div style={{ marginTop: 14 }}>
                  {ug.map(({ e, l }) => (
                    <div key={e.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center",
                      gap: 10, padding: "6px 0", fontSize: 13.5 }}>
                      <span>{e.name}</span>
                      <Pill size="sm" tone={l.rot ? "danger" : l.grau ? "neutral" : "ok"}>
                        {l.rot ? `${l.rot} unterschritten` : l.grau ? `${l.grau} nicht bewertbar` : "eingehalten"}</Pill>
                    </div>))}
                </div>
                <div style={{ marginTop: 10 }}>
                  <Btn size="sm" onClick={() => gehZu("untergrenzen")}>Untergrenzen öffnen</Btn></div>
              </Seitenkarte>)}
          </div>);
      })()}


      {/* ------------------------ Mein Dienst ------------------------ */}
      {/* Bisher nur Anzeige und Verweis — am Rechner gab es keine Stempeluhr
          (Tagesstart, die sie trug, ist nicht eingebunden). Jetzt dieselbe
          Karte wie dort: geplanter Dienst oder offener Beginn, mit Stempeluhr. */}
      {(meineDa || (vorgang && vorgang.offen)) && (
        <div className="abschnitt">
          <h2 className="abschnitt-titel">Mein Dienst heute</h2>
          <p className="abschnitt-sub">Was für dich persönlich ansteht.</p>
          <DienstKarte sitz={sitz} akt={akt} vorgang={vorgang} meineDa={meineDa}>
            <Btn onClick={() => gehZu("meine")}>Meine Schichten</Btn>
          </DienstKarte>
        </div>)}
      {sitz.person && <KorrekturKarte sitz={sitz} akt={akt} />}
      {sitz.person && <AenderungenKarte rolle={sitz.person.rolle} />}
      {sitz.person && <AusfallKarte rolle={sitz.person.rolle} personen={m.personen} />}
      {sitz.person && <NachrichtenWerkstattKarte rolle={sitz.person.rolle} einheiten={m.einheiten} dienstarten={m.dienstarten} />}
      {sitz.person && <FragenKarte rolle={sitz.person.rolle} />}

      {/* --------------------- Alles Weitere, eingeklappt ------------- */}
      {rest.length > 0 && (
        <div className="abschnitt">
          <button className={`mehr${alles ? " auf" : ""}`} onClick={() => setAlles(!alles)}
            aria-expanded={alles}>
            <span aria-hidden="true" style={{ display: "flex" }}><Icon n="chevron-rechts" size={14} /></span>
            {alles ? "Weniger anzeigen" : `Alles Weitere anzeigen (${rest.length})`}
          </button>
          {alles && (
            <Card className="c15f-karte" style={{ marginTop: 14 }}>
              {rest.map((a, i) => (
                <div key={i} {...klickbar(a.ziel ? () => gehZu(a.ziel) : null)}
                  className="zeile-hover c15f-einlass"
                  style={{ display: "flex", alignItems: "center", gap: 16, padding: "16px 22px",
                    cursor: a.ziel ? "pointer" : "default",
                    borderBottom: i < rest.length - 1 ? `1px solid ${C.lineSoft}` : "none" }}>
                  <span style={{ width: 34, height: 34, borderRadius: "var(--v4-r-mittel)", flexShrink: 0, display: "flex",
                    alignItems: "center", justifyContent: "center", fontSize: 14,
                    background: a.dringend ? C.dangerLight : C.bg,
                    color: a.dringend ? C.danger : C.dim }}><AufgabeSymbol art={a.art} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 550 }}>{a.titel}</div>
                    <div style={{ fontSize: 13, color: C.dim, marginTop: 3, lineHeight: 1.5 }}>{a.text}</div>
                  </div>
                  {a.ziel && <span aria-hidden="true" style={{ color: C.dim, display: "flex" }}><Icon n="chevron-rechts" size={18} /></span>}
                </div>))}
            </Card>)}
        </div>)}


      {/* ------------------------ Dienstbuch ------------------------- */}
      {darf(sitz, "plan.view.unit") && (m.dienstbuch || []).length > 0 && (() => {
        const arten = { uebergabe: ["Übergabe", "accent"], vorkommnis: ["Vorkommnis", "danger"], hinweis: ["Hinweis", "warn"] };
        const letzte = [...m.dienstbuch].sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : 0)).slice(0, 5);
        return (
          <div className="abschnitt">
            <Abschnittskopf titel="Dienstbuch" sub="Die letzten Einträge."
              rechts={<Btn size="sm" onClick={() => gehZu("buch")}>Dienstbuch öffnen</Btn>} />
            <CrystalKarte als="div" asymmetrisch className="c15f-dienstbuch">
              {letzte.map((e) => (
                <div key={e.id} className="listenzeile" style={{ alignItems: "flex-start" }}>
                  <Pill size="sm" tone={(arten[e.art] || [])[1]}>{(arten[e.art] || [e.art])[0]}</Pill>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 1.5,
                    overflowWrap: "anywhere" }}>{e.text}</div>
                  <span style={{ fontSize: 12, color: C.dim, whiteSpace: "nowrap", ...NUM }}>{fKurz(e.datum)}</span>
                </div>))}
            </CrystalKarte>
          </div>);
      })()}
      <StartAktionen wege={schnellwege(sitz, akt, gehZu)} />
    </div>);
}
