/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState } from "react";
import { heute, MON, DOW, fKurz } from "../lib/datum.js";
import { dim_, dow, pad } from "../regelwerk.js";
import { C } from "../farben.js";
import { Btn, H1, Card, Pill } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { wunschAm, WUNSCH_ARTEN, personTag } from "../lib/fachlogik.js";
import { NUM, lesbar } from "../ui/thema.js";
import { Sheet } from "../ui/leisten.jsx";
import { Leitraster, Seitenkarte } from "../gestalt/ansichten.jsx";
import { UebersichtStil, Ring } from "../komponenten/uebersichten.jsx";
import { nurPruefzugang } from "../lib/berechtigung.js";

/* ============================== WUNSCHDIENSTE ========================= */
export function Wunschdienste({ sitz, akt, personId, onClose }) {
  const m = sitz.mandant;
  const p = m.personen.find((x) => x.id === (personId || (sitz.person && sitz.person.id)));
  const [monat, setMonat] = useState(heute().slice(0, 7));
  if (!p) return null;
  const [y, mo] = monat.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const erster = dow(`${monat}-01`);
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const zellen = [...Array(erster).fill(null), ...Array.from({ length: n }, (_, i) => `${monat}-${pad(i + 1)}`)];
  const meine = (m.wuensche || []).filter((w) => w && w.personId === p.id && typeof w.datum === "string" && w.datum.startsWith(monat));
  const shift = (d) => { const x = new Date(y, mo - 1 + d, 1); setMonat(`${x.getFullYear()}-${pad(x.getMonth() + 1)}`); };

  /* Zweimal im Einsatz: als Blatt über einer anderen Ansicht — mit
     onClose — und als eigene Navigationsansicht, ohne. In der zweiten Lage
     rendete die Komponente trotzdem ein Blatt, dessen „Fertig" und Escape
     ein undefined riefen. Es ließ sich nicht schließen und verdeckte die
     Seitenleiste; wer den Menüpunkt hatte, saß danach fest. Die Leitung
     bemerkte es nicht, weil sie ihn nicht sieht. Ohne onClose ist es jetzt
     eine Seite. */
  const titel = `Wunschdienste · ${p.vorname} ${p.nachname}`;
  const hinweis = (<>
    Tippe einen Tag an: einmal für <b>möchte arbeiten</b>, zweimal für <b>lieber nicht</b>, dreimal zum Löschen.
    Wünsche sind keine Anträge — die Planung berücksichtigt sie, soweit die Besetzung es zulässt.</>);
  /* W105 (Referenz 19): als Seite ein einzeiliger Untertitel; der Satz zur Planung steht unter dem Kalender. */
  const hinweisKurz = (<>
    Einmal tippen für <b>möchte arbeiten</b>, zweimal für <b>lieber nicht</b>, dreimal zum Löschen. Wünsche sind keine Anträge.</>);
  /* W103 (Referenz 19): Als Seite stehen Monat und Blättern als Pille rechts im Kopf, der Hinweis als Untertitel;
     als Blatt (onClose) bleibt beides im Blatt. Gleiche Knöpfe, der Monat wird beim Blättern angesagt. */
  const kern = (<>
      {onClose && (<>
      <div style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.55, marginBottom: 18 }}>{hinweis}</div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <Btn size="sm" onClick={() => shift(-1)} aria-label="Vorheriger Monat"><Icon n="chevron-links" size={16} /></Btn>
        <span style={{ fontSize: 16, fontWeight: 620 }} aria-live="polite">{MON[mo - 1]} {y}</span>
        <Btn size="sm" onClick={() => shift(1)} aria-label="Nächster Monat"><Icon n="chevron-rechts" size={16} /></Btn>
      </div></>)}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 8, marginBottom: 8 }}>
        {DOW.map((d, i) => <div key={d} style={{ textAlign: "center", fontSize: 11.5, fontWeight: 600,
          color: i >= 5 ? C.dimmer : C.dim }}>{d}</div>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 8 }}>
        {zellen.map((d, i) => {
          if (!d) return <div key={i} />;
          const w = wunschAm(m, p.id, d);
          const art = w ? WUNSCH_ARTEN.find((a) => a.id === w.art) : null;
          const t = personTag(m, p, d);
          const da = t.dienstId && map[t.dienstId];
          const vergangen = d < heute();
          return (
            /* Referenz 19: Tageskachel links oben mit Tag, darunter der Wunsch in Worten (Fläche und Rand im Ton der Art).
               W105 (axe label-content-name-mismatch): kein aria-label; der Name kommt aus dem sichtbaren Text, ergänzt
               um Monat und Plandienst nur für Bildschirmleser (.nurLeser). Das Dienstkürzel ist dafür verborgen. */
            <button key={d} type="button" disabled={vergangen || nurPruefzugang(sitz)} onClick={() => akt.setzeWunsch(p.id, d)}
              className="wunschtag" style={{ opacity: vergangen ? .45 : 1, borderRadius: "var(--v4-r-mittel)",
                background: art ? `${art.farbe}1C` : undefined,
                boxShadow: art ? `inset 0 0 0 1.5px ${lesbar(art.farbe)}` : undefined }}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
                <b style={{ fontSize: 13.5, ...NUM }}>{Number(d.slice(8))}<span className="nurLeser">. {MON[mo - 1]}</span></b>
                {da && <span style={{ fontSize: 11, color: lesbar(da.farbe), ...NUM }}><span aria-hidden="true">{da.kurz}</span>
                  <span className="nurLeser">, im Plan {da.name}</span></span>}</span>
              {art && <span className="wunschtag-art" style={{ color: lesbar(art.farbe) }}><span className="nurLeser">, </span>{art.label.toLowerCase()}</span>}
            </button>);
        })}
      </div>

      <div style={{ display: "flex", gap: 18, marginTop: 18, flexWrap: "wrap" }}>
        {WUNSCH_ARTEN.map((a) => (
          <span key={a.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.dim }}>
            <span style={{ width: 17, height: 17, borderRadius: "var(--v4-r-klein)", background: `${a.farbe}1C`,
              color: lesbar(a.farbe), fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center",
              justifyContent: "center" }}>{a.zeichen}</span>{a.label}</span>))}
        <span style={{ fontSize: 13, color: C.dimmer, marginLeft: "auto", ...NUM }}>
          {meine.length} Wünsche in diesem Monat</span>
      </div>
      {!onClose && <div style={{ fontSize: 13, color: C.dim, marginTop: 10 }}>
        Die Planung berücksichtigt Wünsche, soweit die Besetzung es zulässt.</div>}

      {onClose && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 22 }}>
          <Btn kind="primary" onClick={onClose}>Fertig</Btn>
        </div>)}
  </>);

  if (onClose) return <Sheet open onClose={onClose} titel={titel} width={640}>{kern}</Sheet>;
  /* Was der Plan aus den Wünschen gemacht hat: Ein „möchte arbeiten" ist
     getroffen, wenn an dem Tag ein Dienst steht, ein „lieber nicht", wenn
     keiner steht. Gezählt wird nur, was im Plan steht — nichts geschätzt. */
  const bilanz = meine.slice().sort((a, b) => (a.datum < b.datum ? -1 : 1)).map((w) => {
    const t = personTag(m, p, w.datum);
    const da = t.dienstId ? map[t.dienstId] : null;
    const art = WUNSCH_ARTEN.find((a) => a.id === w.art);
    const getroffen = w.art === "moechte" ? !!da : w.art === "lieber_nicht" ? !da : false;
    return { w, da, art, getroffen };
  });
  const treffer = bilanz.filter((x) => x.getroffen).length;
  return (
    <div>
      {/* W3-Abgleich (Referenz 19): als Seite immer die eigenen Wünsche, daher der Titel ohne Namen. */}
      <H1 sub={hinweisKurz}
        right={<div className="seg kopf-monat" role="group" aria-label="Monat">
          <button type="button" onClick={() => shift(-1)} aria-label="Vorheriger Monat"><Icon n="chevron-links" size={16} /></button>
          <span className="kopf-monat-text" aria-live="polite"><Icon n="kalender" size={16} />{MON[mo - 1]} {y}</span>
          <button type="button" onClick={() => shift(1)} aria-label="Nächster Monat"><Icon n="chevron-rechts" size={16} /></button>
        </div>}>Wunschdienste</H1>
      <Leitraster seiteBreite={360}
        haupt={<Card className="wunsch-kalender" style={{ padding: 22 }}>{kern}</Card>}
        seite={(<>
          {/* Referenz 19: „Wünsche erfüllt“ als dunkle Karte mit Ring (Bausteine aus komponenten/uebersichten.jsx),
              darunter „Wünsche und Plan“ als Zeilenkacheln. Gezählt wird nur, was im Plan steht. */}
          <UebersichtStil />
          <div className="uv-k dunkel" style={{ marginBottom: 16 }}>
            <div className="uv-kopf">
              <span className="uv-chip" aria-hidden="true"><Icon n="stern" size={18} /></span>
              <div><h2>Wünsche erfüllt</h2><small>{MON[mo - 1]} {y}</small></div>
            </div>
            {bilanz.length > 0 ? (
              <div style={{ display: "flex", justifyContent: "center" }}>
                <Ring anteil={treffer / bilanz.length} gross={`${treffer}/${bilanz.length}`} klein="erfüllt"
                  label={`${treffer} von ${bilanz.length} Wünschen trifft der Plan`} groesse={150} />
              </div>) : <p className="uv-text">Noch keine Wünsche für {MON[mo - 1]}. Tippe links einen Tag an.</p>}
          </div>
          <Seitenkarte titel="Wünsche und Plan" sub={bilanz.length ? `${treffer} von ${bilanz.length} Wünschen trifft der Plan` : "Noch keine Wünsche in diesem Monat"}>
            <div style={{ display: "grid", gap: 8 }}>
              {bilanz.map(({ w, da, art, getroffen }) => (
                <div key={w.id || w.datum} className="zeilenkachel" style={{ flexWrap: "nowrap" }}>
                  <span className={`symbolfeld klein ${w.art === "moechte" ? "a5" : "a3"}`} aria-hidden="true"
                    style={{ borderRadius: "var(--v4-r-klein)" }}>
                    <Icon n={w.art === "moechte" ? "plus" : "x"} size={15} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 620 }}>{fKurz(w.datum)}</div>
                    <div style={{ fontSize: 12, color: C.dim }}>{art ? art.label : w.art} · im Plan {da ? da.name : "frei"}</div>
                  </div>
                  <Pill size="sm" tone={getroffen ? "ok" : "warn"}>{getroffen ? "erfüllt" : "nicht erfüllt"}</Pill>
                </div>))}
            </div>
          </Seitenkarte></>)} />
    </div>);
}
