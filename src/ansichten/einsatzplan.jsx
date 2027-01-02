/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useSyncExternalStore } from "react";
import { useListenFenster, ListenFensterLeiste } from "../lib/listenfenster.js";
import { dim_, pad, dow, pISO } from "../regelwerk.js";
import { heute, MON, DOW, fKurz } from "../lib/datum.js";
import { darfEinheit, offeneAbweichungen, useSchutzkonflikte, aktiveImZeitraum, abwesenheitAm, istStunden, sollStunden, personTag, abwArt } from "../lib/fachlogik.js";
import { einheitenImZeitraum, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { H1, Seg, Lab, Card, klickbar } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { darf } from "../lib/berechtigung.js";
import { Zeitwahl } from "../gestalt/ansichten.jsx";
import { C } from "../farben.js";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { NUM, lesbar } from "../ui/thema.js";
import { schichtFlaeche } from "../lib/abdunkeln.js";
import { rolle } from "../lib/rollen.js";
import { Zelle } from "../ui/leisten.jsx";
import { WARNSTUFEN, befundText } from "../warnstufen.js";
import { ISTDATEN_TEXT } from "../istdaten.js";
import { n1, sgn } from "../lib/format.js";
import { regelSperre, regelSperreBeobachten } from "../speicher.js";
import { waehlbareDienstarten, dienstartAnzeige } from "../lib/dienstart-archiv.js";

/* WP-40 (WCAG 2.5.3 Label in Name): das Kürzel, das Zelle (ui/leisten.jsx) sichtbar zeigt — Abwesenheit vor Dienst —,
   als Anfang des zugänglichen Namens der Tageszelle; leer, wenn die Zelle nur „·“ zeigt. */
const zelleKurz = (da, abw) => {
  const k = abw ? abwArt(abw.art).kurz : da ? da.kurz : "";
  return k ? `${k} · ` : "";
};

/* W9-B7: Kennung des Hinweises zur Regelsperre (aria-describedby der betroffenen Zelle). */
const SPERRE_HINWEIS = "einsatz-regelsperre";

/* F26 (W171): Betriebsratszugang ohne Personenbindung, dessen Geltungsbereich der Server nicht eindeutig bestimmen konnte
   (server/lib/sicht.mjs brGeltung) — ein Hinweis statt einer leeren Tabelle. Keine Erweiterung auf den ganzen Betrieb. */
export const GELTUNG_UNKLAR_TEXT = "Für deinen Zugang ist keine Einheit festgelegt, deshalb zeigt der Personaleinsatz niemanden. "
  + "Lass die Verwaltung deines Betriebs oder den Betreiber den Zugangscode einer Person oder einer Einheit zuordnen.";

/* ============================== EINSATZPLAN ============================== */
export function Einsatzplan({ sitz, ym, setYm, akt, oeffnePerson }) {
  const m = sitz.mandant;
  /* F26 (W171): Ohne Personenbindung trägt die Sitzungsperson keinen Bereich; dann gilt allein der vom Server bestimmte
     Geltungsbereich (sichtGeltung, nur beim Betriebsrat ohne Person). Ist er nicht eindeutig: keine Einheit. */
  const geltung = m.sichtGeltung && typeof m.sichtGeltung === "object" ? m.sichtGeltung : null;
  /* W197: „ALLE“ (ausdrücklich betriebsweit eingeräumt) wie ein Bereich „ALLE“: alle Einheiten wählbar, Start bei der ersten. */
  const bereich = geltung ? geltung.einheit : sitz.person.bereich;
  const eigene = geltung && geltung.einheit !== "ALLE" ? geltung.einheit : bereich !== "ALLE" ? bereich : m.einheiten[0].id;
  const [eid, setEid] = useState(eigene);
  /* W189 (F31 a): archivierte Dienstarten stehen nicht im Pinsel (keine neue Einteilung). */
  const [pinsel, setPinsel] = useState((waehlbareDienstarten(m.dienstarten)[0] || m.dienstarten[0]).id);
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const tage = useMemo(() => Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`), [ym, n]);
  const map = useMemo(() => Object.fromEntries(m.dienstarten.map((d) => [d.id, d])), [m.dienstarten]);
  const d0 = heute();
  const editierbar = darfEinheit(sitz, eid);
  const [suche, setSuche] = useState("");
  const [nurAbw, setNurAbw] = useState(false);
  const planVon = tage[0], planBis = tage[tage.length - 1];
  const bestaetigt = useMemo(() => offeneAbweichungen(m, planVon, planBis), [m, planVon, planBis]);
  const schutzkonflikte = useSchutzkonflikte(sitz);
  /* W9-B7: Hat der Server eine Einteilung wegen einer sperrenden Regel abgewiesen, steht der Grund am betroffenen
     Eintrag. Gespeichert ist nichts (atomar), die Eingaben bleiben hier stehen; nach der Korrektur nimmt das nächste
     Speichern alle mit (speicher.js regelSperre). */
  const sperre = useSyncExternalStore(regelSperreBeobachten, regelSperre, regelSperre);
  const sperrZiel = sperre && sperre.ziel;
  const sperrPerson = useMemo(
    () => (sperrZiel ? m.personen.find((p) => String(p.id) === sperrZiel.personId) : null),
    [sperrZiel, m.personen]
  );
  const sperrMonat = sperrZiel ? sperrZiel.datum.slice(0, 7) : null;
  const sperrSchluessel = sperrZiel && sperrMonat === ym ? `${sperrZiel.personId}|${sperrZiel.datum}` : null;
  const leute = useMemo(() => {
    /* Beschäftigt an irgendeinem Tag des Monats und dabei in der Einheit (W1-Livelauf 2026-12-03: vorher nur am
       Monatsersten — ein Eintritt mitten im Monat fehlte). */
    let l = aktiveImZeitraum(m, planVon, planBis).filter((p) => einheitenImZeitraum(p, planVon, planBis).includes(eid));
    const s2 = suche.trim().toLowerCase();
    if (s2) l = l.filter((p) => `${p.vorname} ${p.nachname} ${p.funktion}`.toLowerCase().includes(s2));
    if (nurAbw) l = l.filter((p) => tage.some((d) => m.abweichungen[`${p.id}|${d}`] !== undefined
      || abwesenheitAm(m, p.id, d)));
    return l;
  }, [m, eid, tage, planVon, planBis, suche, nurAbw]);
  const fenster = useListenFenster(leute.length, 60, `${eid}|${ym}|${suche}|${nurAbw}`);
  const sichtbareLeute = useMemo(() => leute.slice(0, fenster.zeigen), [leute, fenster.zeigen]);

  const klick = (p, d) => {
    if (!editierbar) return;
    const cur = m.abweichungen[`${p.id}|${d}`];
    if (cur === undefined) akt.setzeAbweichung(p.id, d, pinsel);
    else if (cur === pinsel) akt.setzeAbweichung(p.id, d, "-");
    else akt.loescheAbweichung(p.id, d);
  };

  return (
    <div className="plan-kompakt ep-kompakt">
      <H1 sub="Klick auf ein Feld: Abweichung setzen, dann frei, dann zurück auf den Sollplan."
        right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }} className="noprint">
          <Seg value={eid} onChange={setEid} options={m.einheiten.filter((e) => geltung ? geltung.einheit === "ALLE" || e.id === geltung.einheit : darf(sitz, "plan.view.all") || e.id === bereich || bereich === "ALLE")
            .map((e) => ({ id: e.id, label: e.name.replace(m.einheitLabel, "").trim() || e.name }))} />
          <Zeitwahl mitte={`${MON[mo - 1]} ${y}`}
            onZurueck={() => { const d = new Date(y, mo - 2, 1); setYm(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); }}
            onWeiter={() => { const d = new Date(y, mo, 1); setYm(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); }} />
        </div>}>Personaleinsatz</H1>

      {editierbar && (
        <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 16, flexWrap: "wrap" }} className="noprint">
          <Lab>Abweichung eintragen als</Lab>
          {waehlbareDienstarten(m.dienstarten).map((d) => (
            <button key={d.id} type="button" onClick={() => setPinsel(d.id)} className="chip" aria-pressed={pinsel === d.id}
              style={{ background: pinsel === d.id ? schichtFlaeche(d.farbe, "22") : C.flaeche, color: pinsel === d.id ? C.text : C.dim,
                borderColor: pinsel === d.id ? lesbar(d.farbe, 3) : undefined, fontWeight: 600 }}>
              {d.kurz}</button>))}
        </div>)}

      {sperre && (
        <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", marginBottom: 14 }}>
          <p id={SPERRE_HINWEIS} role="alert" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: C.danger, maxWidth: "80ch" }}>
            <strong>Nicht gespeichert{sperrPerson ? ` — ${sperrPerson.nachname}, ${sperrPerson.vorname}` : ""}
              {sperrZiel ? ` am ${fKurz(sperrZiel.datum)}` : ""}:</strong> {sperre.text} Ändere {sperrSchluessel ? "die markierte" : "diese"} Einteilung
            oder nimm sie zurück. Deine übrigen Eingaben bleiben erhalten und werden beim nächsten Speichern mitgenommen.</p>
          {sperrMonat && sperrMonat !== ym && (
            <button type="button" className="chip noprint" onClick={() => setYm(sperrMonat)}>
              Zu {MON[Number(sperrMonat.slice(5, 7)) - 1]} {sperrMonat.slice(0, 4)}</button>)}
        </div>)}

      {geltung && !geltung.einheit ? (
        <p role="status" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: C.dim, maxWidth: "80ch" }}>{GELTUNG_UNKLAR_TEXT}</p>
      ) : <Card>
        <Scrollbereich label="Personaleinsatz, Tabelle mit allen Tagen des Monats">
        <table className="einsatz-stapel" style={{ borderCollapse: "collapse", width: "100%", minWidth: 1060, "--einsatz-versatz": dow(planVon) }}>
          <thead><tr>
            <th scope="col" style={{ position: "sticky", left: 0, background: C.flaeche, zIndex: 2, textAlign: "left",
              padding: "15px 20px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 200 }}><Lab>Person</Lab></th>
            {tage.map((d) => { const fei = feiertag(d, landFuerEinheit(m, eid));
              return (<th key={d} scope="col" style={{ padding: "9px 0 8px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 29,
                background: d === d0 ? C.accentLight : fei ? C.dangerLight : dow(d) >= 5 ? C.flaecheStill : "transparent" }}>
                <div style={{ fontSize: 9.5, color: C.dimmer }}>{DOW[dow(d)]}</div>
                <div style={{ fontSize: 12, color: d === d0 ? C.accent : C.dim, fontWeight: 500, ...NUM }}>{pad(pISO(d).getDate())}</div></th>); })}
            <th scope="col" style={{ padding: "9px 16px", borderBottom: `1px solid ${C.lineSoft}`, borderLeft: `1px solid ${C.lineSoft}` }}><Lab>Ist/Soll</Lab></th>
          </tr></thead>
          <tbody>{sichtbareLeute.map((p) => {
            const ist = istStunden(m, p, ym), soll = sollStunden(m, p, ym);
            const diff = ist.nichtVerfuegbar ? null : ist.gesamt - soll;
            return (<tr key={p.id} className="row">
              {/* WP-40 (WCAG 2.5.3): Personenzelle ohne eigenen Namen (heißt, was sichtbar steht); Tageszellen beginnen mit
                 dem sichtbaren Kürzel. */}
              <td className="einsatz-name" {...klickbar(() => oeffnePerson(p.id))}
                style={{ position: "sticky", left: 0, background: C.flaeche,
                zIndex: 1, padding: "8px 20px", borderBottom: `1px solid ${C.lineSoft}`, cursor: "pointer" }}>
                <div style={{ fontSize: 13.5, whiteSpace: "nowrap" }}>{p.nachname}, {p.vorname}</div>
                <div style={{ fontSize: 11.5, color: C.dimmer }}>{p.funktion} · {rolle(p.rolle).kurz}</div></td>
              {tage.map((d) => { const t = personTag(m, p, d);
                /* Vor dem Eintritt / nach dem Austritt: nicht bearbeitbar, der Name sagt warum. */
                const aussen = t.quelle === "extern";
                /* W9-B7: der von einer sperrenden Regel abgewiesene Eintrag — markiert, Name und Beschreibung nennen es. */
                const gesperrt = sperrSchluessel === `${p.id}|${d}`;
                return (<td key={d} className="einsatz-tag" data-tag={`${DOW[dow(d)]}\n${pISO(d).getDate()}`}
                  {...(aussen ? { "aria-label": `${p.nachname}, ${p.vorname} am ${fKurz(d)}: nicht beschäftigt` }
                    : klickbar(editierbar ? () => klick(p, d) : null,
                      `${zelleKurz(map[t.dienstId], t.abwesenheit)}${p.nachname}, ${p.vorname} am ${fKurz(d)}: ${map[t.dienstId] ? dienstartAnzeige(map[t.dienstId]) : "frei"}${gesperrt ? " — nicht gespeichert, Regel verletzt" : ""}`))}
                  {...(gesperrt ? { "aria-describedby": SPERRE_HINWEIS, title: sperre.text } : {})}
                  style={{ padding: "4px 1px", textAlign: "center",
                  borderBottom: `1px solid ${C.lineSoft}`, cursor: editierbar && !aussen ? "pointer" : "default",
                  ...(gesperrt ? { outline: `2px solid ${C.danger}`, outlineOffset: -2 } : {}),
                  background: t.quelle === "abweichung" ? C.warnLight : d === d0 ? C.accentLight : "transparent" }}>
                  <div style={{ display: "flex", justifyContent: "center", position: "relative" }}>
                    <Zelle da={map[t.dienstId]} abw={t.abwesenheit} size={23} />
                    {schutzkonflikte.has(`${p.id}|${d}`) && (
                      /* Offener Schutzkonflikt (A2): bleibt markiert, bis umgeplant ist. */
                      <span title="Einteilung widerspricht einer Schutz- oder Einsatzregel der Person — bitte umplanen"
                        aria-label="Schutzkonflikt" style={{ position: "absolute", inset: -1, border: `2px solid ${C.danger}`,
                          borderRadius: "var(--v4-r-klein)", pointerEvents: "none" }} />)}
                    {(() => { const b = bestaetigt.get(`${p.id}|${d}`);
                      if (!b) return null;
                      /* Bewusst bestätigte Abweichung: bleibt sichtbar, bis sie behoben ist. */
                      return <span title={`${(WARNSTUFEN[b.stufe] || WARNSTUFEN.hinweis).label} bestätigt: ${(b.befunde || []).map((x) => x.text || befundText(x.regel)).join(" · ")}`}
                        aria-label={`${(WARNSTUFEN[b.stufe] || WARNSTUFEN.hinweis).label} bestätigt`}
                        style={{ position: "absolute", top: -2, right: 1, width: 7, height: 7, borderRadius: "var(--v4-r-pille)",
                          background: b.stufe === "recht" ? C.danger : C.warn, border: `1px solid ${C.flaeche}` }} />; })()}
                  </div></td>); })}
              <td className="einsatz-summe" style={{ padding: "8px 16px", borderBottom: `1px solid ${C.lineSoft}`, borderLeft: `1px solid ${C.lineSoft}`, whiteSpace: "nowrap" }}>
                {ist.nichtVerfuegbar ? (
                  <div title={ISTDATEN_TEXT} style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>–/{n1(soll)}</div>
                ) : (<>
                  <div style={{ fontSize: 12.5, ...NUM }}>{n1(ist.gesamt)}/{n1(soll)}</div>
                  <div style={{ fontSize: 11.5, color: Math.abs(diff) < 6 ? C.dimmer : diff > 0 ? C.warn : C.accent, ...NUM }}>{sgn(diff)} h</div>
                </>)}</td>
            </tr>); })}</tbody>
        </table>
        </Scrollbereich>
        <ListenFensterLeiste fenster={fenster} gesamt={leute.length} schwelle={60} einheit="Personen" />
      </Card>}
      <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 14 }}>Bernsteinfarben hinterlegte Felder weichen vom Sollplan ab.</div>
    </div>);
}
