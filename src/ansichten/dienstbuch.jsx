/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState } from "react";
import { C } from "../farben.js";
import { Leer, Card, CardHead, Lab, Btn, Inp, H1 } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { heute, fLang, fKurz } from "../lib/datum.js";
import { addDays, dow } from "../regelwerk.js";
import { Leitraster, Seitenkarte } from "../gestalt/ansichten.jsx";
import { UebersichtStil, Saeulen } from "../komponenten/uebersichten.jsx";
import { EinheitWahl } from "./einheitwahl.jsx";
import { waehltEinheit, eigeneEinheitVon, einheitName } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";


/* ================================ DIENSTBUCH ============================ */
export function Dienstbuch({ sitz, akt }) {
  const m = sitz.mandant;
  const [datum, setDatum] = useState(heute());
  const [text, setText] = useState("");
  const [art, setArt] = useState("uebergabe");
  const arten = [["uebergabe", "Übergabe"], ["vorkommnis", "Vorkommnis"], ["hinweis", "Hinweis"]];
  /* M-8: Einträge sind unveränderlich; eine Korrektur ist eine angehängte Berichtigung mit Bezug (heute geschrieben).
     Neue Einträge nur von heute bis 7 Tage zurück (Server: DIENSTBUCH_RUECKTAGE). */
  const [bezug, setBezug] = useState(null);
  const alle = m.dienstbuch || [];
  const berichtigungen = (id) => alle.filter((x) => x.art === "berichtigung" && x.bezug === id);
  const imFenster = datum <= heute() && datum >= addDays(heute(), -7);
  const eintraege = alle.filter((e) => e.datum === datum);
  /* W3-Abgleich (Referenz 21): „Einträge nach Art“ über die Woche (Mo–So) des gewählten Tags. */
  const mo = addDays(datum, -dow(datum)), so = addDays(mo, 6);
  const woche = (m.dienstbuch || []).filter((e) => e.datum >= mo && e.datum <= so);
  /* Analog server/lib/rechte.mjs:4108: plan.edit.unit plus nutzbarer eigener Bereich (kein Pool), bzw. plan.edit.all. */
  const eigene = waehltEinheit(sitz) ? null : eigeneEinheitVon(sitz);
  const eigeneObj = eigene ? (m.einheiten || []).find((x) => x && String(x.id) === String(eigene)) : null;
  const darfSchreiben = darf(sitz, "plan.edit.unit") && (waehltEinheit(sitz) || (!!eigeneObj && !eigeneObj.pool));
  const [einheitId, setEinheitId] = useState(null);

  return (
    <div>
      <H1 sub="Was die nächste Schicht wissen muss. Ersetzt den Zettel am Wachtisch und bleibt nachvollziehbar."
        /* W103 (Referenz 21): Datum als Pille rechts im Kopf. Bedienung bleibt das native Datumsfeld (Tastatur,
           Screenreader, Datumsauswahl des Systems); Pille und Symbol nur über .kopf-datum (src/v4/app-stil.js). */
        right={<label className="kopf-datum"><Icon n="kalender" size={16} />
          <Inp type="date" value={datum} aria-label="Tag des Dienstbuchs"
            onChange={(e) => setDatum(e.target.value)} /></label>}>
        Dienstbuch</H1>

      {darfSchreiben && (
        <Card style={{ marginBottom: 20 }}>
          <CardHead right={bezug && <Btn size="sm" kind="quiet" onClick={() => setBezug(null)}>Abbrechen</Btn>}>
            {bezug ? `Berichtigung zu: ${bezug.text.slice(0, 60)}${bezug.text.length > 60 ? " …" : ""}` : `Eintrag für ${fLang(datum)}`}</CardHead>
          <div style={{ padding: 22, display: "grid", gap: 13 }}>
            {!bezug && !imFenster && <div role="note" style={{ fontSize: 13, color: C.dim }}>
              Neue Einträge gehen für heute und die letzten 7 Tage. Ältere Einträge lassen sich berichtigen.</div>}
            {/* Referenz 21: Art als Umschalter in der Pillenform (.seg), Wahl weiter über aria-pressed angesagt. */}
            {!bezug && <div><div className="seg" role="group" aria-label="Art des Eintrags">
              {arten.map(([id, l]) => (
                <button key={id} type="button" onClick={() => setArt(id)} aria-pressed={art === id}
                  className={art === id ? "on" : ""}>{l}</button>))}
            </div></div>}
            <textarea className="inp" rows={3} value={text} onChange={(e) => setText(e.target.value)}
              aria-label="Eintrag ins Dienstbuch"
              placeholder="Kurz und sachlich. Keine Gesundheitsdaten, keine Bewertungen von Personen." />
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              {waehltEinheit(sitz) && !bezug && <label style={{ marginRight: "auto" }}><span className="nurLeser">Einheit des Eintrags</span>
                <EinheitWahl m={m} wert={einheitId} setWert={setEinheitId} /></label>}
              <Btn kind="primary" disabled={!text.trim() || (!bezug && !imFenster)}
                onClick={() => { if (bezug) akt.dienstbuchEintrag(heute(), "berichtigung", text, bezug.einheitId === undefined ? null : bezug.einheitId, bezug.id);
                  else akt.dienstbuchEintrag(datum, art, text, einheitId); setText(""); setBezug(null); }}>{bezug ? "Berichtigung anhängen" : "Eintragen"}</Btn>
            </div>
          </div>
        </Card>)}

      <Leitraster seiteBreite={340}
        haupt={<>
      <Card>
        <CardHead right={<Lab>{eintraege.length} Einträge</Lab>}>{fLang(datum)}</CardHead>
        {eintraege.length === 0
          ? <Leer titel="Kein Eintrag" text="Für diesen Tag wurde nichts vermerkt." />
          : <div className="zeilenkacheln">{eintraege.map((e) => (
            /* Referenz 21: je Eintrag eine Zeilenkachel mit Symbol der Art (Übergabe, Vorkommnis, Hinweis). */
            <div key={e.id} className="zeilenkachel" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
              <span className={`symbolfeld klein ${e.art === "vorkommnis" ? "danger" : e.art === "hinweis" ? "a3" : "a2"}`} aria-hidden="true">
                <Icon n={e.art === "vorkommnis" ? "warnung" : e.art === "hinweis" ? "nadel" : "stift"} size={16} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                  <b style={{ fontSize: 14 }}>{e.art === "berichtigung" ? "Berichtigung" : (arten.find((a) => a[0] === e.art) || [])[1]}</b>
                  <span style={{ fontSize: 12.5, color: C.dim }}>{e.zeit} · {e.durch}{waehltEinheit(sitz) ? ` · ${einheitName(m, e.einheitId)}` : ""}</span>
                  {darfSchreiben && e.art !== "berichtigung" && <Btn size="sm" kind="quiet" style={{ marginLeft: "auto" }}
                    onClick={() => { setBezug(e); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Berichtigen</Btn>}
                </div>
                {e.art === "berichtigung" && (() => { const o = alle.find((x) => x.id === e.bezug);
                  return <div style={{ fontSize: 12.5, color: C.dim, marginTop: 2 }}>zu {o ? `${fKurz(o.datum)}, ${o.zeit} · ${o.durch}` : "einem früheren Eintrag"}</div>; })()}
                <div style={{ fontSize: 14, color: C.text, marginTop: 4, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{e.text}</div>
                {berichtigungen(e.id).map((b) => (
                  <div key={b.id} className="db-berichtigung" style={{ fontSize: 13, marginTop: 8, paddingLeft: 10, borderLeft: `2px solid ${C.line}` }}>
                    <span style={{ color: C.dim }}>Berichtigt {fKurz(b.datum)}, {b.zeit} · {b.durch}: </span>{b.text}</div>))}
              </div>
            </div>))}</div>}
      </Card>
        </>}
        seite={(
          <Seitenkarte titel="Einträge nach Art" sub={`diese Woche · ${fKurz(mo)}–${fKurz(so)} · ohne Berichtigungen`}>
            <UebersichtStil />
            <div className="uv saeulen-fest">
            <Saeulen hoehe={140} beschriftung={arten.map(([id, l]) => `${l} ${woche.filter((x) => x.art === id).length}`).join(", ")}
              werte={arten.map(([id, l]) => { const n = woche.filter((x) => x.art === id).length;
                return { key: id, label: l, wert: n, text: String(n), ton: id === "vorkommnis" ? "rot" : id === "hinweis" ? "warn" : "" }; })} /></div>
          </Seitenkarte>)} />
    </div>);
}
