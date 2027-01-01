/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { addDays, between } from "../regelwerk.js";
import { C } from "../farben.js";
import { Leer, Card, CardHead, Lab, Rubrik, Avatar, Btn, Inp, Field, H1, Pill } from "../ui/bausteine.jsx";
import { heute, fLang, fKurz } from "../lib/datum.js";
import { zahl, zeitText } from "../lib/format.js";
import { Icon } from "../gestalt/icons.jsx";
import { Sheet } from "../ui/leisten.jsx";
import { besetzung, eigeneEinheitVon, hindernisse } from "../lib/fachlogik.js";
import { useListenFenster, ListenFensterLeiste, LISTEN_SCHWELLE } from "../lib/listenfenster.js";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { lesbar } from "../ui/thema.js";
import { neuesVorgabenBudget } from "../../server/lib/vorgabenwirkung.mjs";
import { darf } from "../lib/berechtigung.js";
import { OFFEN_STATUS, ausschreibungDerEinheit, ausschreibungKandidaten, ausschreibungLage, darfSichBewerben, meldungsStand } from "../lib/offene-schichten.js";
import "../crystal15/crystal-formen.css";
import { EinsatzangeboteKarte } from "./automatisierung/EinsatzangeboteKarte.jsx";
import { TabletNachbesetzung } from "../tablet/TabletNachbesetzung.jsx";


/* ==========================================================================
   OFFENE SCHICHTEN — Ansicht für die Planung
   Links die Ausschreibungen, rechts wer sich gemeldet hat und warum diese
   Person oben steht. Ein Griff, und sie ist eingeteilt.
   ========================================================================== */
export function OffeneSchichten({ sitz, akt, gehZu, istTablet = false }) {
  const vorgabenBudget = neuesVorgabenBudget();   // ein Vorgaben-Budget je Renderdurchlauf (Review #566), nicht je Eintrag
  const m = sitz.mandant;
  const darfAlle = darf(sitz, "plan.edit.all");
  const darfVergeben = darf(sitz, "plan.edit.unit") || darf(sitz, "plan.edit.all");
  const poolIds = useMemo(() => new Set((m.einheiten || []).filter((e) => e && e.pool).map((e) => String(e.id))), [m.einheiten]);
  const roheEigeneEinheit = darfAlle ? null : eigeneEinheitVon(sitz);
  const eigeneEinheit = roheEigeneEinheit && !poolIds.has(String(roheEigeneEinheit)) ? roheEigeneEinheit : null;
  const darfAusschreiben = darfAlle || (darfVergeben && !!eigeneEinheit);
  const darfPersonVergeben = (b, ausschreibung) => {
    if (darfAlle) return true;
    if (!sitz.person || !b || !b.person || !ausschreibung) return false;
    if (!eigeneEinheit) return false;
    if (ausschreibung.einheitId === null || ausschreibung.einheitId === undefined
      || String(ausschreibung.einheitId) !== String(eigeneEinheit)) return false;
    if (String(b.personId) === String(sitz.person.id)) return true;
    const zielE = einheitAm(b.person, ausschreibung.datum);
    return !!zielE && !poolIds.has(String(zielE)) && String(zielE) === String(eigeneEinheit);
  };
  const [gewaehlt, setGewaehlt] = useState(null);
  const [neu, setNeu] = useState(null);
  const [hinweis, setHinweis] = useState("");

  const daMap = useMemo(() => new Map((m.dienstarten || []).map((d) => [d.id, d])), [m.dienstarten]);
  const personMap = useMemo(() => {
    const map = new Map();
    for (const p of m.personen || []) if (p && !map.has(p.id)) map.set(p.id, p);
    return map;
  }, [m.personen]);
  const d0 = heute();
  const alle = useMemo(() => m.ausschreibungen || [], [m.ausschreibungen]);
  const { offen, erledigt } = useMemo(() => ({
    offen: alle.filter((x) => x.status === "offen" && x.datum >= d0)
      .sort((x, y) => x.datum.localeCompare(y.datum)),
    erledigt: alle.filter((x) => x.status !== "offen" || x.datum < d0)
      .sort((x, y) => y.datum.localeCompare(x.datum)).slice(0, 20),
  }), [alle, d0]);
  const offenFenster = useListenFenster(offen.length, LISTEN_SCHWELLE, `${eigeneEinheit || ""}|${darfAlle}`);
  const sichtbareOffen = useMemo(() => offen.slice(0, offenFenster.zeigen), [offen, offenFenster.zeigen]);
  const a = offen.find((x) => x.id === gewaehlt) || offen[0] || null;
  const lage = useMemo(() => (a ? ausschreibungLage(m, a) : null), [m, a]);
  const kannVerwalten = (x) => darfAlle || (darf(sitz, "plan.edit.unit") && ausschreibungDerEinheit(x, eigeneEinheit));
  const verwaltetAktuelle = !!a && kannVerwalten(a);

  /* Lücken der nächsten vierzehn Tage, die noch nicht ausgeschrieben sind */
  const luecken = useMemo(() => {
    if (!darfAusschreiben) return [];
    const offeneKeys = new Set();
    for (const x of alle) {
      if (x && x.status === "offen" && (darfAlle || ausschreibungDerEinheit(x, eigeneEinheit))) {
        offeneKeys.add(`${x.datum}|${x.dienstId}`);
      }
    }
    const out = [];
    for (let i = 0; i < 14; i++) {
      const d = addDays(d0, i);
      const bes = besetzung(m, d);
      for (const [dienstId, b] of Object.entries(bes)) {
        if (b.soll > 0 && b.diff < 0 && !b.bedarfOffen && !offeneKeys.has(`${d}|${dienstId}`))
          out.push({ datum: d, dienstId, fehlt: Math.abs(b.diff) });
      }
    }
    return out;
  }, [m, alle, darfAlle, darfAusschreiben, eigeneEinheit, d0]);

  return (
    <div>
      <H1 rubrik="Anliegen"
        sub="Statt zehn Leute anzurufen: die Lücke sichtbar machen. Wer sich meldet, darf auch — Ruhezeit, Qualifikation und Abwesenheit sind vorher geprüft."
        right={darfAusschreiben && luecken.length > 0 && (
          <Btn kind="primary" className="mit-plus" onClick={() => setNeu(luecken[0])}>Lücke ausschreiben</Btn>)}>
        Offene Schichten</H1>

      {/* P0-C (§ 6.4–6.5): strikt anonymisierte Einsatzangebote für Beschäftigte */}
      {istTablet ? (
        <TabletNachbesetzung
          sitz={sitz}
          akt={akt}
          onManuellBesetzen={(k) => k && k.datum && k.dienstId && akt.oeffneSchnellbesetzung && akt.oeffneSchnellbesetzung(k.datum, k.dienstId)}
        />
      ) : (
        <EinsatzangeboteKarte sitz={sitz} akt={akt} />
      )}

      {/* --------------------- Nicht ausgeschriebene Lücken -------------- */}
      {darfAusschreiben && luecken.length > 0 && (
        <Card className="c15f-karte" style={{ marginBottom: 24 }}>
          <CardHead right={<Lab>{zahl(luecken.length)} in vierzehn Tagen</Lab>}>
            Lücken ohne Ausschreibung</CardHead>
          <div style={{ padding: "4px 0" }}>
            {luecken.slice(0, 6).map((l, i) => {
              const da = daMap.get(l.dienstId);
              const tage = between(heute(), l.datum);
              return (
                <div key={i} className="c15f-einlass c15f-luecke-zeile" style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap",
                  padding: "13px var(--pad-x)",
                  borderBottom: i < Math.min(5, luecken.length - 1) ? `1px solid ${C.lineSoft}` : "none" }}>
                  <span style={{ width: 4, alignSelf: "stretch", borderRadius: "var(--v4-r-pille)",
                    background: da ? da.farbe : C.line }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 550 }}>
                      {fLang(l.datum)} · {da ? da.name : l.dienstId}</div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 3 }}>
                      {zahl(l.fehlt)} {l.fehlt === 1 ? "Person fehlt" : "Personen fehlen"}
                      {tage <= 2 ? " · dringend" : ` · in ${tage} Tagen`}</div>
                  </div>
                  <Btn size="sm" onClick={() => setNeu(l)}>Ausschreiben</Btn>
                </div>);
            })}
          </div>
        </Card>)}

      {offen.length === 0 ? (
        <Card><Leer titel="Nichts ausgeschrieben"
          text="Wenn jemand ausfällt, kannst du die Lücke hier zur Bewerbung freigeben statt herumzutelefonieren." /></Card>
      ) : (
        <div className="zweispaltig" style={{ display: "grid", gridTemplateColumns: "minmax(280px,440px) minmax(0,1fr)",
          gap: 24, alignItems: "start" }}>

          {/* ------------------------ Die Liste ------------------------ */}
          {/* Referenz 16: jede Ausschreibung eine eigene Karte; die gewählte mit Akzentrand. */}
          <div style={{ position: "sticky", top: 76, display: "grid", gap: 10 }}>
            <Rubrik>Ausgeschrieben · {zahl(offen.length)}</Rubrik>
            {sichtbareOffen.map((x) => {
              const da = daMap.get(x.dienstId);
              const anzahl = (x.bewerbungen || []).filter((b) => b && personMap.has(b.personId)).length;
              const tage = between(d0, x.datum);
              const l = { anzahl, dringend: tage <= 2 && !anzahl };
              const an = a && x.id === a.id;
              const verwaltet = kannVerwalten(x);
              return (
                <button key={x.id} type="button" onClick={() => setGewaehlt(x.id)} aria-pressed={!!an}
                  className={`karte kachel-karte c15f-karte auswahlkarte${an ? " an" : ""}`}>
                  <span style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span aria-hidden="true" style={{ width: 4, alignSelf: "stretch", minHeight: 34, borderRadius: "var(--v4-r-pille)",
                      background: da ? lesbar(da.farbe) : C.line, flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 640 }}>
                      {fKurz(x.datum)} · {da ? da.name : x.dienstId}</span>
                    {/* Zähler der Meldungen nur für die verantwortliche Planung/Schichtverantwortung (Selbstservice-Zusage 8, C1). */}
                    <Pill size="sm" tone={!verwaltet ? (l.dringend ? "danger" : "neutral") : l.anzahl > 0 ? "accent" : "neutral"}>
                      {!verwaltet ? (l.dringend ? "offen · dringend" : "offen")
                        : l.anzahl === 0 ? "noch niemand" : `${zahl(l.anzahl)} ${l.anzahl === 1 ? "Meldung" : "Meldungen"}`}</Pill>
                    {verwaltet && l.dringend && <Pill size="sm" tone="danger">dringend</Pill>}
                  </span>
                  <span style={{ display: "block", fontSize: 12.5, color: C.dim }}>
                    {da ? zeitText(da) : ""}</span>
                </button>);
            })}
            <ListenFensterLeiste fenster={offenFenster} gesamt={offen.length} einheit="Ausschreibungen" />
          </div>

          {/* ---------------------- Die Bewerbungen -------------------- */}
          {a && lage && (() => {
            const da = m.dienstarten.find((x) => x.id === a.dienstId);
            return (
              <Card className="c15f-karte c15f-asym" style={{ padding: 22, display: "grid", gap: 18 }}>
                <div className="kachel-karte-kopf" style={{ alignItems: "flex-start" }}>
                  <span className="symbolfeld a3" aria-hidden="true"><Icon n={da && /nacht/i.test(da.name) ? "mond" : "sonne"} size={18} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h2 style={{ fontSize: 20, fontWeight: 660, letterSpacing: "-.02em", margin: 0 }}>
                      {da ? da.name : a.dienstId} · {fLang(a.datum)}</h2>
                    <div className="punktreihe" style={{ fontSize: 13, color: C.dim, marginTop: 4, display: "flex", flexWrap: "wrap", gap: "0 8px" }}>
                      {da && <span>{zeitText(da)}</span>}
                      {verwaltetAktuelle && <span>{zahl(lage.moeglich)} kämen infrage</span>}
                      {verwaltetAktuelle && <span>{zahl(lage.anzahl)} {lage.anzahl === 1 ? "Meldung" : "Meldungen"}</span>}
                      <span>{lage.tage <= 0 ? "heute" : `in ${zahl(lage.tage)} Tagen`}</span></div>
                    {a.hinweis && <p style={{ fontSize: 14, margin: "10px 0 0", lineHeight: 1.55 }}>{a.hinweis}</p>}
                  </div>
                  {lage.dringend && <Pill size="sm" tone="danger">dringend</Pill>}
                  {verwaltetAktuelle && <Btn size="sm" kind="plain" onClick={() => akt.ziehAusschreibungZurueck(a.id)}>Zurückziehen</Btn>}
                </div>

                {/* Sich melden wie am Telefon (mobil.jsx), sonst wäre die Ausschreibung in der Rechneransicht eine Sackgasse. */}
                {!verwaltetAktuelle && darf(sitz, "req.create") && sitz.person.imSchichtdienst !== false && (() => {
                  if ((a.bewerbungen || []).some((b) => b.personId === sitz.person.id))
                    return (
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                        <span style={{ fontSize: 13.5 }}>{meldungsStand(a.bewerbungen.length)}</span>
                        <Btn size="sm" kind="quiet" onClick={() => akt.ziehBewerbungZurueck(a.id)}>Zurückziehen</Btn>
                      </div>);
                  const pruef = darfSichBewerben(m, sitz.person.id, a);
                  if (!pruef.darf) return <div style={{ fontSize: 13.5, color: C.dim }}>Bewerbung nicht möglich: {pruef.grund}.</div>;
                  return (
                    <div style={{ display: "grid", gap: 10, justifyItems: "start" }}>
                      {pruef.hinweise && <div className="hinweisfeld warn"><Icon n="warnung" size={14} /><span>{pruef.hinweise.join(" · ")}. Du kannst dich trotzdem melden; die Planung entscheidet.</span></div>}
                      <Btn kind="primary" onClick={() => akt.bewirbDich(a.id, "")}>Ich übernehme das</Btn>
                    </div>);
                })()}

                {/* Wer sich gemeldet hat und in welcher Rangfolge, sieht nur, wer die Ausschreibung verantwortet.
                    Beschäftigte und fremde Schichtverantwortung bekommen fremde Meldungen vom Server nicht (sicht.mjs). */}
                {!verwaltetAktuelle ? null : lage.anzahl === 0 ? (
                  <div>
                    <Leer titel="Noch niemand hat sich gemeldet"
                      text={lage.moeglich === 0
                        ? lage.mitWarnung > 0
                          ? `Niemand kann diese Schicht ohne Warnung übernehmen — ${zahl(lage.mitWarnung)} ${lage.mitWarnung === 1 ? "Person könnte" : "Personen könnten"} sich mit Hinweis melden. Die Ersatzsuche zeigt Details.`
                          : "Niemand kann diese Schicht ohne Befund übernehmen — Ruhezeit, Qualifikation oder Abwesenheit stehen im Weg. Die Ersatzsuche zeigt, wer nur mit Abweichung infrage kommt."
                        : `${zahl(lage.moeglich)} ${lage.moeglich === 1 ? "Person wurde" : "Personen wurden"} unterrichtet${lage.mitPruefhinweis > 0 ? ` (davon ${zahl(lage.mitPruefhinweis)} mit offenem Prüfhinweis)` : ""}. Bei kurzem Vorlauf lohnt zusätzlich die gezielte Anfrage.`} />
                    {lage.moeglich > 0 && (
                      <div style={{ display: "flex", justifyContent: "center" }}>
                        <Btn onClick={() => gehZu("lage")}>Zur gezielten Ersatzsuche</Btn>
                      </div>)}
                  </div>
                ) : (
                  /* Referenz 16: Meldungen nebeneinander, nach Eignung; die erste ist der Vorschlag (Akzentrand). */
                  <div className="kartenraster" role="list" aria-label="Meldungen, nach Eignung geordnet">
                    {lage.bewerbungen.map((b, i) => {
                      const dx = m.dienstarten.find((x) => x.id === a.dienstId);
                      const h = dx ? hindernisse(m, b.person, a.datum, dx, { vorgabenBudget }) : [];
                      return (
                        <div key={b.personId} role="listitem" className={`meldungkarte${i === 0 ? " vorschlag" : ""}`}>
                          <div className="kachel-karte-kopf">
                            <Avatar person={b.person} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 15, fontWeight: 640 }}>{b.person.vorname} {b.person.nachname}</div>
                              <div style={{ fontSize: 12.5, color: C.dim }}>{b.person.funktion ? `${b.person.funktion} · ` : ""}gemeldet {fKurz(b.zeit.slice(0, 10))}</div>
                            </div>
                            {i === 0 && <Pill size="sm" tone="accent">Vorschlag</Pill>}
                          </div>
                          {b.text && <div style={{ fontSize: 13.5 }}>„{b.text}"</div>}
                          {h.length > 0 && (
                            <div className="hinweisfeld warn"><Icon n="warnung" size={14} /><span>mit Hinweis: {h.join(" · ")}</span></div>)}
                          {b.gruende && b.gruende.length > 0 && (
                            <div style={{ display: "grid", gap: 5 }}>
                              {b.gruende.slice(0, 3).map((g, gi) => (
                                <div key={gi} style={{ display: "flex", gap: 8, fontSize: 13,
                                  color: g.art === "minus" ? C.warn : C.text, lineHeight: 1.45 }}>
                                  <span aria-hidden="true" style={{ flexShrink: 0, display: "flex", paddingTop: 2, color: g.art === "minus" ? C.warn : C.ok }}>
                                    {g.art === "minus" ? <Icon n="warnung" size={13} /> : <Icon n="haken" size={13} />}</span>
                                  <span><span className="nurLeser">{g.art === "plus" ? "Für: " : g.art === "minus" ? "Gegen: " : ""}</span>{g.text}</span>
                                </div>))}
                            </div>)}
                          {darfPersonVergeben(b, a) ? (
                            <Btn kind={i === 0 ? "primary" : "plain"} style={{ width: "100%" }}
                              onClick={() => akt.mitWarnung(m, { titel: "Offene Schicht vergeben",
                                eintraege: [{ personId: b.personId, datum: a.datum, dienstId: a.dienstId }],
                                knopf: "Einteilen",
                                ausfuehren: (best) => akt.vergibSchicht(a.id, b.personId, best) })}>Einteilen</Btn>
                          ) : (
                            <div style={{ fontSize: 12.5, color: C.dim }}>Vergabe über Planung</div>
                          )}
                        </div>);
                    })}
                  </div>)}
              </Card>);
          })()}
        </div>)}

      {/* ------------------------ Bereits erledigt ---------------------- */}
      {erledigt.length > 0 && (
        <details style={{ marginTop: 32 }}>
          <summary style={{ cursor: "pointer", fontSize: 13.5, color: C.dim, padding: "10px 0" }}>
            Frühere Ausschreibungen ({zahl(erledigt.length)})</summary>
          <Card style={{ marginTop: 12 }}>
            {erledigt.map((x, i) => {
              const da = daMap.get(x.dienstId);
              const p = x.vergebenAn ? personMap.get(x.vergebenAn) || null : null;
              const st = OFFEN_STATUS[x.status] || OFFEN_STATUS.offen;
              return (
                <div key={x.id} style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap",
                  padding: "12px var(--pad-x)",
                  borderBottom: i < erledigt.length - 1 ? `1px solid ${C.lineSoft}` : "none" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5 }}>{fKurz(x.datum)} · {da ? da.name : x.dienstId}</div>
                    {p && <div style={{ fontSize: 12, color: C.dim, marginTop: 2 }}>
                      an {p.nachname}, {p.vorname}</div>}
                  </div>
                  <Pill size="sm" tone={st.ton}>{st.label}</Pill>
                </div>);
            })}
          </Card>
        </details>)}

      {/* ------------------------ Ausschreiben -------------------------- */}
      {neu && (
        <Sheet open onClose={() => { setHinweis(""); setNeu(null); }} titel="Schicht ausschreiben" width={520}>
          {(() => {
            const da = m.dienstarten.find((x) => x.id === neu.dienstId);
            const kand = ausschreibungKandidaten(m, { datum: neu.datum, dienstId: neu.dienstId });
            const moeglich = kand.moeglich;
            return (
              <div style={{ display: "grid", gap: 18 }}>
                <div>
                  <Rubrik>{fLang(neu.datum)}</Rubrik>
                  <div style={{ fontSize: 20, fontWeight: 620, marginTop: 8 }}>
                    {da ? da.name : neu.dienstId}
                    {da && <span style={{ fontSize: 15, color: C.dim, fontWeight: 400 }}>
                      {" "}· {zeitText(da)}</span>}</div>
                </div>

                <div style={{ padding: "14px 16px", borderRadius: "var(--v4-r-mittel)",
                  background: moeglich > 0 ? C.okLight : C.warnLight,
                  border: `1px solid ${moeglich > 0 ? C.ok : C.warn}66` }}>
                  <div style={{ fontSize: 14, lineHeight: 1.55,
                    color: moeglich > 0 ? C.text : C.warn }}>
                    {moeglich > 0
                      ? `${zahl(moeglich)} ${moeglich === 1 ? "Person darf" : "Personen dürfen"} diese Schicht übernehmen und ${moeglich === 1 ? "wird" : "werden"} unterrichtet${kand.mitPruefhinweis > 0 ? ` (davon ${zahl(kand.mitPruefhinweis)} mit offenem Prüfhinweis)` : ""}.`
                      : kand.mitWarnung > 0
                        ? `Niemand darf diese Schicht ohne Warnung übernehmen — ${zahl(kand.mitWarnung)} ${kand.mitWarnung === 1 ? "Person könnte" : "Personen könnten"} sich mit Hinweis melden. Die Ersatzsuche zeigt Details.`
                        : "Niemand darf diese Schicht übernehmen — Ruhezeit, Qualifikation oder Abwesenheit stehen im Weg. Eine Ausschreibung brächte nichts."}
                  </div>
                </div>

                <Field label="Hinweis (freiwillig)"
                  hint="Ein Satz, warum die Schicht offen ist. Das erhöht die Bereitschaft spürbar.">
                  <Inp value={hinweis} onChange={(e) => setHinweis(e.target.value)} placeholder="z. B. Krankmeldung, kurzfristig" /></Field>

                <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                  <Btn kind="quiet" onClick={() => { setHinweis(""); setNeu(null); }}>Abbrechen</Btn>
                  <Btn kind="primary" disabled={moeglich === 0} onClick={() => {
                    akt.schreibeAus(neu.datum, neu.dienstId, hinweis);
                    setHinweis("");
                    setNeu(null);
                  }}>Ausschreiben</Btn>
                </div>
              </div>);
          })()}
        </Sheet>)}
    </div>);
}
