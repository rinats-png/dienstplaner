/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useSyncExternalStore } from "react";
import { besetzung, aktive, darfEinheit, personTag, notizenZu, abwesenheitAm, abwArt, sollAnzeige, BEDARF_OFFEN_TEXT, befundeFuerEinteilung } from "../lib/fachlogik.js";
import { stufeRang } from "../warnstufen.js";
import { serverSetztDurch } from "../../server/lib/bestaetigungen.mjs";
import { regelSperre, regelSperreBeobachten } from "../speicher.js";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { einheitAm, nachtAnteil, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { Sheet } from "../ui/leisten.jsx";
import { fLang, fDatum, fKurz } from "../lib/datum.js";
import { C } from "../farben.js";
import { Ablage, Ziehbar } from "../ui/ziehen.jsx";
import { NUM, lesbar } from "../ui/thema.js";
import { n1, dienstZeiten, zweiterZeiten } from "../lib/format.js";
import { dauer } from "../regelwerk.js";
import { Pill, Btn, Lab, Leer, Sel } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { einsatzortAnzeige } from "../stempelvorgang.js";
import { einsatzortAm } from "../../server/lib/geo.mjs";
import { Ersatzliste } from "./ersatzliste.jsx";
import { ZellenErklaerung } from "./intelligence/Erklaerer.jsx";
import { klaerungAm } from "./krankmeldungen-offen.jsx";
import { KLAERUNG_HINWEIS } from "../../server/lib/klaerung.mjs";


/* ============================== TAGESDETAIL ============================== */
/* W197 (H1): Der Ziehen-Satz gilt nur mit Planungsrecht; rein lesende Rollen (Betriebsrat) lesen, wer Einteilungen ändert. */
export const ZIEHEN_TEXT = "Personen lassen sich zwischen den Spalten und auf die Reiter oben ziehen — oder wie bisher antippen.";
export const NUR_ANSICHT_TEXT = "Nur zur Ansicht. Einteilungen ändert die Planung.";

/* ANW-T03-1: Hinweise am Eintrag im Tagesfenster. */
export const SPERRT_TEXT = "Sperrt";
export const BESTAETIGEN_TEXT = "Nur mit Bestätigung";
export const HINWEIS_TEXT = "Hinweis";
export const NICHT_GESPEICHERT_TEXT = "Nicht gespeichert";

export function Tagesdetail({ sitz, datum, onClose, akt }) {
  const m = sitz.mandant;
  const dienstarten = Array.isArray(m.dienstarten) ? m.dienstarten : [];
  const darfOrt = (darf(sitz, "pattern.edit") || darf(sitz, "org.edit")) && typeof akt.setzeEinsatzortAm === "function";
  const orteListe = Array.isArray(m.einsatzorte) ? m.einsatzorte : [];
  const [tab, setTab] = useState(dienstarten[0] ? dienstarten[0].id : "");
  const [ersatz, setErsatz] = useState(false);
  const bes = useMemo(() => besetzung(m, datum), [m, datum]);
  const fei = feiertag(datum, landFuerEinheit(m, (sitz.person && sitz.person.bereich && sitz.person.bereich !== "ALLE") ? sitz.person.bereich : (Array.isArray(m.einheiten) && m.einheiten.length === 1 && m.einheiten[0] ? m.einheiten[0].id : undefined)));
  const aktiv = bes[tab] ? tab : (dienstarten[0] ? dienstarten[0].id : "");
  const e = aktiv ? bes[aktiv] : null;
  const frei = useMemo(() => aktive(m, datum).filter((p) => {
    if (!darfEinheit(sitz, einheitAm(p, datum))) return false;
    const t = personTag(m, p, datum); return !t.dienstId && !t.abwesenheit; }), [m, datum, sitz]);
  /* ANW-T03-1: Dieselbe Prüfung wie der Server (einteilungsBefunde über hindernisBefunde, durchgesetzt: serverSetztDurch)
     schon hier — wer gesperrt ist oder nur mit Bestätigung eingeteilt werden kann, steht so in der Liste. Einteilen geht
     dann über den Warndialog: Sperrendes lässt sich dort nicht bestätigen, Bestätigtes geht mit der Änderung zum Server.
     Befunde nur der Oberfläche (etwa Dienste in Folge, Verfügbarkeit) stehen als Hinweis da und halten nicht auf. */
  const pruefung = useMemo(() => {
    const befunde = new Map();
    if (!darf(sitz, "plan.edit.unit")) return befunde;
    for (const p of frei) {
      const b = befundeFuerEinteilung(m, p.id, datum, aktiv).befunde.filter((x) => stufeRang(x.stufe) >= 2);
      if (b.length) befunde.set(p.id, b);
    }
    return befunde;
  }, [m, datum, aktiv, frei, sitz]);
  const einteilen = (pid, dienstId) => {
    if (dienstId === "-") return akt.setzeAbweichung(pid, datum, "-");
    const befunde = befundeFuerEinteilung(m, pid, datum, dienstId).befunde;
    if (!befunde.some((b) => stufeRang(b.stufe) >= 2 && serverSetztDurch(b.regel))) return akt.setzeAbweichung(pid, datum, dienstId);
    return akt.mitWarnung(m, { titel: "Einteilung prüfen", knopf: "Einteilen", eintraege: [{ personId: pid, datum, dienstId }],
      ausfuehren: (best) => akt.setzeAbweichung(pid, datum, dienstId, best) });
  };
  /* ANW-T03-1: Hat der Server eine Einteilung dieses Tages abgewiesen (Regelsperre), ist sie hier markiert — gespeichert
     ist nichts, die Eingaben bleiben erhalten. „Zurücknehmen“ setzt die Zelle auf den Stand, den der Server gespeichert hat
     (frisch gelesen; ist er nicht sicher bekannt, ändert sich nichts — plan.js zelleAufServerstand). */
  const sperre = useSyncExternalStore(regelSperreBeobachten, regelSperre, regelSperre);
  const sperrPid = sperre && sperre.ziel && sperre.ziel.datum === datum ? sperre.ziel.personId : null;

  if (!e) {
    return (
      <Sheet open onClose={onClose} titel={fLang(datum)} width={840} sofort>
        <Leer titel="Keine Dienstarten angelegt" text="Ohne Dienstart lässt sich für diesen Tag nichts einteilen." />
      </Sheet>);
  }

  /* sofort: das Tagesblatt speichert jede Einteilung gleich; es hat keinen Entwurf. Ohne das galt schon die Personenwahl der Erklärung
     als Eingabe, und Escape fragte „Eingaben verwerfen?“. */
  return (
    <Sheet open onClose={onClose} titel={fLang(datum)} width={840} sofort>
      {fei && <div style={{ padding: "11px 15px", marginBottom: 20, borderRadius: "var(--v4-r-mittel)", background: C.dangerLight,
        color: C.danger, fontSize: 13.5, fontWeight: 500 }}>Gesetzlicher Feiertag: {fei}</div>}
      <div className="reiterreihe">
        {dienstarten.map((d) => { const b = bes[d.id], on = aktiv === d.id;
          if (!b) return null;
          return (
            <Ablage key={d.id} id={`dienst:${d.id}`}
              nimmt={(l) => l.art === "person" && l.dienstId !== d.id}
              ablegen={(l) => einteilen(l.personId, d.id)}
              style={{ borderRadius: "var(--v4-r-pille)" }}>
              <button type="button" aria-pressed={on} onClick={() => setTab(d.id)} className="btn"
                style={{ background: on ? `${d.farbe}1E` : C.bg, color: on ? lesbar(d.farbe, 5.5) : C.dim,
                  fontWeight: on ? 650 : 500, display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontWeight: 700 }}>{d.kurz}</span><span style={NUM}>{b.anzahl}/{sollAnzeige(b)}</span>
                {b.diff < 0 && <span style={{ color: C.danger, fontWeight: 700 }}>−{Math.abs(b.diff)}</span>}
                {b.qualFehlt && <span style={{ color: C.warn }}>!</span>}</button>
            </Ablage>); })}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", paddingBottom: 16,
        borderBottom: `1px solid ${C.lineSoft}`, marginBottom: 18 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 620 }}>{e.da.name}</div>
          <div style={{ fontSize: 13, color: C.dimmer, marginTop: 4, ...NUM }}>
            {dienstZeiten(e.da)} · {n1(dauer(e.da))} h{e.da.pause ? ` (${e.da.pause} min Pause)` : ""} · {n1(nachtAnteil(e.da, m.einstellungen))} h Nachtanteil{e.da.ort ? ` · ${e.da.ort}` : ""}</div>
          {e.qual.length > 0 && <div style={{ display: "flex", gap: 7, marginTop: 11, flexWrap: "wrap" }}>
            {e.qual.map((q) => { const qn = (m.qualifikationen || []).find((x) => x.id === q.qid);
              return <Pill key={q.qid} size="sm" tone={q.ok ? "ok" : "danger"}>{qn ? qn.kurz : q.qid} {q.ist}/{q.noetig}</Pill>; })}</div>}
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 28, fontWeight: 650, color: e.bedarfOffen ? C.dim : e.diff < 0 ? C.danger : C.ok, ...NUM }}>
            {e.anzahl}<span style={{ fontSize: 15, color: C.dimmer, fontWeight: 500 }}>/{sollAnzeige(e)}</span></div>
          <div style={{ fontSize: 12, color: C.dimmer }}>{e.bedarfOffen ? BEDARF_OFFEN_TEXT
            : e.diff < 0 ? (Math.abs(e.diff) === 1 ? "1 fehlt" : `${Math.abs(e.diff)} fehlen`)
              : e.diff === 0 ? (!(e.soll > 0) && !e.anzahl ? "kein Bedarf" : "voll besetzt")
                : `${e.diff} über Soll`}</div>
          {sperrPid && e.personen.some((p) => String(p.id) === sperrPid) && (
            <div style={{ fontSize: 12, color: C.danger, fontWeight: 600 }}>davon 1 nicht gespeichert</div>)}
        </div>
      </div>

      {/* Tagesnotizen sind Planungswissen — „sichtbar für alle mit Planungsrecht“. */}
      {darf(sitz, "plan.edit.unit") && (
        <div style={{ marginBottom: 16, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Btn size="sm" kind="quiet" onClick={() => akt.oeffneNotizen(`tag|${datum}`, `Notizen zum ${fDatum(datum)}`)}>
            Notizen{notizenZu(m, `tag|${datum}`).length ? ` (${notizenZu(m, `tag|${datum}`).length})` : ""}</Btn>
        </div>)}

      {(e.diff < 0 || e.qualFehlt) && darfEinheit(sitz, sitz.person.bereich) && (
        <div style={{ marginBottom: 20 }}>
          <Btn kind="primary" aria-expanded={ersatz} onClick={() => setErsatz(!ersatz)}>
            {ersatz ? "Ersatzvorschläge ausblenden" : "Ersatz vorschlagen lassen"}</Btn>
          {ersatz && <div style={{ marginTop: 16 }}>
            <Ersatzliste sitz={sitz} datum={datum} dienstId={aktiv} akt={akt} /></div>}
        </div>)}

      <div style={{ fontSize: 12.5, color: C.dimmer, marginBottom: 12, lineHeight: 1.5 }}>
        {darf(sitz, "plan.edit.unit") ? ZIEHEN_TEXT : NUR_ANSICHT_TEXT}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(230px, 100%), 1fr))", gap: 22 }}>
        {[["Eingeteilt", e.personen, true], ["Verfügbar", frei, false]].map(([titel, liste, drin]) => (
          <Ablage key={titel} id={`spalte:${drin ? "drin" : "frei"}`}
            nimmt={(l) => l.art === "person" && (drin ? l.dienstId !== aktiv : !!l.dienstId)}
            ablegen={(l) => einteilen(l.personId, drin ? aktiv : "-")}
            style={{ borderRadius: "var(--v4-r-gross)", padding: 4 }}>
            <Lab style={{ marginBottom: 11 }}>{titel} · {liste.length}</Lab>
            <div style={{ maxHeight: 300, overflowY: "auto" }}>
              {liste.length === 0 && <div style={{ fontSize: 13, color: C.dimmer, padding: "8px 0" }}>
                {drin ? "Niemand eingeteilt." : "Keine freien Kräfte im Zuständigkeitsbereich."}</div>}
              {liste.map((p) => { const eid = einheitAm(p, datum);
                const eh = m.einheiten.find((x) => x.id === eid); const t = personTag(m, p, datum);
                const befunde = drin ? null : pruefung.get(p.id);
                const durch = befunde ? befunde.filter((b) => serverSetztDurch(b.regel)) : [];
                const sperrt = durch.some((b) => b.sperrt), bestaetigen = durch.length > 0;
                const zuerst = befunde ? durch.find((b) => b.sperrt) || durch[0] || befunde[0] : null;
                const ungespeichert = sperrPid === String(p.id);
                const hinweisId = befunde || ungespeichert ? `tag-hinweis-${drin ? "e" : "v"}-${p.id}` : undefined;
                const ortInfo = drin ? einsatzortAnzeige(m, p, datum, e.da) : null;
                const tagesOrt = drin ? einsatzortAm(m, p, datum, aktiv) : null;
                const ortWert = !tagesOrt || tagesOrt.ungueltig ? ""
                  : tagesOrt.ortModus === "einsatzort" ? `eo:${tagesOrt.einsatzortId}` : tagesOrt.ortModus;
                const zeigeOrtPill = ortInfo && (ortInfo.quelle === "zuordnung" || ortInfo.art !== "standort" || ortInfo.ungueltig);
                return (<Ziehbar key={p.id} className="karte"
                  aktiv={darfEinheit(sitz, eid)}
                  nutzlast={{ art: "person", personId: p.id, dienstId: t.dienstId,
                    beschriftung: `${p.vorname} ${p.nachname}`, farbe: eh ? eh.farbe : C.accentDeep,
                    zeit: e.da ? `${e.da.start}–${e.da.ende}${zweiterZeiten(e.da)}` : null }}
                  style={{ display: "flex", alignItems: "center",
                  justifyContent: "space-between", gap: 9, padding: "10px 12px", marginBottom: 7 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.vorname} {p.nachname}</div>
                    <div style={{ fontSize: 11.5, color: C.dimmer }}>
                      <span style={{ color: eh ? lesbar(eh.farbe) : C.dimmer }}>{eh ? eh.name : "—"}</span>
                      {drin && t.quelle === "abweichung" && " · abweichend"}
                      {/* RB-5: intern markiert, nur für Planung, Leitung und zuständige Schichtverantwortung (Server). */}
                      {drin && klaerungAm(sitz, p.id, datum, aktiv) && <span style={{ color: C.warn, fontWeight: 600 }}> · {KLAERUNG_HINWEIS}</span>}
                      {Array.isArray(p.qualifikationen) && p.qualifikationen.length > 0 && ` · ${p.qualifikationen.map((q) => ((m.qualifikationen || []).find((x) => x.id === q) || {}).kurz).filter(Boolean).join(" ")}`}</div>
                    {zeigeOrtPill && (
                      <div style={{ marginTop: 4 }}>
                        <Pill size="sm" tone={ortInfo.ungueltig ? "warn" : ortInfo.quelle === "zuordnung" ? "accent" : undefined}>
                          {ortInfo.ungueltig ? ortInfo.label : `${ortInfo.art === "aussendienst" ? "" : "Ort: "}${ortInfo.label}${ortInfo.quelle === "zuordnung" ? " (Tag)" : ""}`}
                        </Pill>
                      </div>)}
                    {drin && darfOrt && (
                      <div style={{ marginTop: 6 }} onMouseDown={(ev) => ev.stopPropagation()} onPointerDown={(ev) => ev.stopPropagation()}>
                        <Sel aria-label={`Einsatzort für ${p.vorname} ${p.nachname} am ${fDatum(datum)}`}
                          value={ortWert}
                          style={{ fontSize: 12, padding: "4px 8px", maxWidth: "100%" }}
                          onChange={(ev) => {
                            const w = ev.target.value;
                            if (!w) akt.setzeEinsatzortAm(p.id, datum, null);
                            else if (w === "standort" || w === "aussendienst") akt.setzeEinsatzortAm(p.id, datum, { ortModus: w, dienstId: aktiv });
                            else if (w.startsWith("eo:")) akt.setzeEinsatzortAm(p.id, datum, { ortModus: "einsatzort", einsatzortId: w.slice(3), dienstId: aktiv });
                          }}>
                          <option value="">Ort wie Dienstart</option>
                          <option value="standort">Standort der Einheit</option>
                          <option value="aussendienst">Außendienst (kein fester Ort)</option>
                          {orteListe.filter((o) => o && (o.aktiv !== false || (tagesOrt && tagesOrt.einsatzortId === o.id))).map((o) => (
                            <option key={o.id} value={`eo:${o.id}`}>{o.name}{o.aktiv === false ? " (inaktiv)" : ""}</option>))}
                        </Sel>
                      </div>)}
                    {ungespeichert && <div id={hinweisId} style={{ fontSize: 11.5, color: C.danger, fontWeight: 600, lineHeight: 1.4, marginTop: 2 }}>
                      {NICHT_GESPEICHERT_TEXT}: {sperre.text}</div>}
                    {!ungespeichert && befunde && <div id={hinweisId} style={{ fontSize: 11.5, color: sperrt ? C.danger : bestaetigen ? C.warn : C.dim, fontWeight: 600, lineHeight: 1.4, marginTop: 2 }}>
                      {sperrt ? SPERRT_TEXT : bestaetigen ? BESTAETIGEN_TEXT : HINWEIS_TEXT}: {zuerst.text}
                      {befunde.length > 1 ? ` (+${befunde.length - 1})` : ""}</div>}
                  </div>
                  {darfEinheit(sitz, eid) && (ungespeichert
                    ? <Btn size="sm" kind="danger" aria-describedby={hinweisId}
                      onClick={() => akt.zelleAufServerstand(p.id, datum)}>Zurücknehmen</Btn>
                    : <Btn size="sm" kind={drin ? "danger" : "primary"} {...(hinweisId ? { "aria-describedby": hinweisId } : {})}
                      onClick={() => (drin ? akt.setzeAbweichung(p.id, datum, "-") : einteilen(p.id, aktiv))}>{drin ? "Raus" : `+ ${e.da.kurz}`}</Btn>)}
                </Ziehbar>); })}
            </div>
          </Ablage>))}
      </div>

      <div style={{ marginTop: 22, paddingTop: 18, borderTop: `1px solid ${C.lineSoft}` }}>
        <Lab style={{ marginBottom: 11 }}>Abwesend</Lab>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
          {aktive(m, datum).filter((p) => abwesenheitAm(m, p.id, datum)).map((p) => (
            <Pill key={p.id} size="sm">{p.vorname} {p.nachname} · {abwArt(abwesenheitAm(m, p.id, datum).art).label}</Pill>))}
          {aktive(m, datum).filter((p) => abwesenheitAm(m, p.id, datum)).length === 0 &&
            <span style={{ fontSize: 13, color: C.dimmer }}>Niemand abwesend.</span>}
        </div>
      </div>
      <ZellenErklaerung rolle={sitz.person && sitz.person.rolle} personen={aktive(m, datum)} datum={datum} />
    </Sheet>);
}

/* ANW-T03-1: Eine vom Server abgewiesene Einteilung (Regelsperre) steht auch im Monatsplan — die Zahlen im Raster
   enthalten sie noch. Mit Weg zum betroffenen Tag (hier: Markierung und „Zurücknehmen“). */
export function RegelsperreHinweis({ m, oeffneTag }) {
  const sperre = useSyncExternalStore(regelSperreBeobachten, regelSperre, regelSperre);
  if (!sperre) return null;
  const ziel = sperre.ziel;
  const person = ziel ? (m.personen || []).find((p) => String(p.id) === ziel.personId) : null;
  return (
    <div role="alert" style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", marginBottom: 14 }}>
      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: C.danger, maxWidth: "80ch" }}>
        <strong>Nicht gespeichert{person ? ` — ${person.nachname}, ${person.vorname}` : ""}
          {ziel ? ` am ${fKurz(ziel.datum)}` : ""}:</strong> {sperre.text} Die Zahlen im Plan enthalten diese
        Einteilung noch. Ändere sie oder nimm sie zurück; deine übrigen Eingaben bleiben erhalten.</p>
      {ziel && <button type="button" className="chip noprint" onClick={() => oeffneTag(ziel.datum)}>
        Tag {fKurz(ziel.datum)} öffnen</button>}
    </div>);
}
