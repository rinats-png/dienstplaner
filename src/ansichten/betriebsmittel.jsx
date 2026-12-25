/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState } from "react";
import { imDienst } from "../../server/lib/fachpruefung.mjs";
import { C } from "../farben.js";
import { Leer, Card, CardHead, Lab, Btn, Inp, Sel, Field, H1, Pill, Avatar } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { heute, fKurz } from "../lib/datum.js";
import { Icon } from "../gestalt/icons.jsx";
import { Leitraster } from "../gestalt/ansichten.jsx";
import { Ziehbar, Ablage } from "../ui/ziehen.jsx";
import { Sheet } from "../ui/leisten.jsx";
import { useEntwurf } from "../ui/dialogfokus.js";
import { darf } from "../lib/berechtigung.js";
import { BRANCHENMODULE } from "../../server/lib/branchenmodule.mjs";
import { mittelSchreibbar, MODUL_NICHT_VERFUEGBAR } from "../module/altmodul-schreiben.js";


export const MITTEL_ARTEN = [["schluessel", "Schlüssel"], ["fahrzeug", "Fahrzeug"], ["geraet", "Gerät"],
  ["kleidung", "Dienstkleidung"], ["sonstiges", "Sonstiges"]];

/** @param {{ sitz: any, akt: any, liste?: readonly any[] }} props  liste: nur für Prüfungen (Registry-Kopie) */
export function Betriebsmittel({ sitz, akt, liste: register = BRANCHENMODULE }) {
  const m = sitz.mandant;
  const [neu, setNeu] = useState(false);
  const [f, setF, leeren] = useEntwurf({ art: "schluessel", name: "", kennung: "", personId: "" });
  const liste = m.betriebsmittel || [];
  const darfPflegen = darf(sitz, "staff.edit") || darf(sitz, "org.edit");
  const aktivePersonen = m.personen.filter((y) => imDienst(y, heute()));
  const kannUebergeben = (mittelId) => {
    if (!darfPflegen) return false;
    const ziel = liste.find((item) => item && item.id === mittelId);
    return !!ziel && mittelSchreibbar(m, ziel, register);
  };
  const jeArt = Object.fromEntries(MITTEL_ARTEN.map(([id]) => [id, liste.filter((x) => x.art === id).length]));
  const ausgegeben = liste.filter((x) => x.personId).length;
  /* W111 (Referenz 28): der Pfeil einer Kategoriekachel springt zur Liste und setzt den Fokus dorthin. W117 (Opus): reiner
     Sprung ohne Filter — keine Funktionserweiterung (Betreibervorgabe). */
  const zurListe = () => {
    requestAnimationFrame(() => {
      const ziel = document.getElementById("mittel-liste");
      if (ziel) { ziel.scrollIntoView({ block: "start" }); ziel.focus({ preventScroll: true }); }
    });
  };

  return (
    <div>
      <H1 rubrik="Betrieb" sub="Schlüssel, Fahrzeuge, Geräte und Dienstkleidung — wer hat was, seit wann."
        right={darfPflegen && <Btn kind="primary" className="mit-plus" onClick={() => setNeu(true)}>Betriebsmittel anlegen</Btn>}>
        Betriebsmittel</H1>

      {/* Referenz 28: je Art eine Kategoriekachel (Symbol, Name, ausgegeben von erfasst); Sonstiges nur, wenn erfasst. */}
      <div className="kategorieraster">
        {MITTEL_ARTEN.filter(([id]) => id !== "sonstiges" || jeArt[id]).map(([id, l], i) => (
          <div key={id} className="karte kachel-karte">
            <div className="kachel-karte-kopf">
              <span className={`symbolfeld a${[3, 2, 4, 5, 1][i]}`} aria-hidden="true"><Icon n={{ schluessel: "schluessel", fahrzeug: "fahrzeug", geraet: "zahnrad", kleidung: "person" }[id] || "raster"} size={18} /></span>
              <button type="button" className="ikn kachel-pfeil" aria-label={`${l}: zur Liste aller Betriebsmittel`} aria-controls="mittel-liste"
                onClick={zurListe}
                style={{ marginLeft: "auto", background: C.flaecheStill, color: C.text }}>
                <Icon n="pfeil-rechts" size={16} strokeWidth={2} style={{ transform: "rotate(-45deg)" }} /></button>
            </div>
            <h2 style={{ fontSize: 16, fontWeight: 660, margin: 0 }}>{l}</h2>
            <div className="kategorie-wert" style={NUM}><b>{liste.filter((x) => x.art === id && x.personId).length}</b><span> / {jeArt[id] || 0} ausgegeben</span></div>
          </div>))}
      </div>

      <Leitraster seiteBreite={420}
        haupt={<>
      <Card>
        <CardHead right={<Lab>{ausgegeben} von {liste.length}</Lab>}>Ausgegeben</CardHead>
        {ausgegeben === 0
          ? <Leer titel="Nichts ausgegeben" text="Ausgegebene Schlüssel, Fahrzeuge und Geräte stehen hier mit Person und Datum." />
          : <div className="zeilenkacheln">
            {liste.filter((x) => x.personId).sort((a, b) => String(b.seit || "").localeCompare(String(a.seit || ""))).map((x) => {
              const p = m.personen.find((y) => y.id === x.personId);
              return (
                <div key={x.id} className="zeilenkachel">
                  {p && <Avatar person={p} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 620 }}>{p ? `${p.vorname} ${p.nachname}` : "—"}</div>
                    <div style={{ fontSize: 12.5, color: C.dim }}>{x.name}{x.kennung ? ` · ${x.kennung}` : ""}</div>
                  </div>
                  {x.seit && <span style={{ fontSize: 12.5, fontWeight: 600, ...NUM }}>seit {fKurz(x.seit)}</span>}
                </div>);
            })}
          </div>}
      </Card>

      <Card id="mittel-liste" role="region" aria-label="Alle Betriebsmittel" tabIndex={-1}>
        <CardHead right={<Lab>{liste.length} erfasst</Lab>}>Alle Betriebsmittel</CardHead>
        {liste.length === 0
          ? <Leer titel="Noch nichts erfasst" text="Lege Schlüssel, Fahrzeuge oder Geräte an und weise sie Personen zu." />
          : liste.map((x, i) => {
            const p = x.personId && m.personen.find((y) => y.id === x.personId);
            /* WP-19 B5: Anlagen sind Daten des Moduls „Anlagen“ — ändern, ausgeben und löschen nur, solange es wirkt (sonst 403). */
            const schreibbar = darfPflegen && mittelSchreibbar(m, x, register);
            const gesperrt = darfPflegen && !schreibbar;
            const zugewiesenAktiv = !x.personId || aktivePersonen.some((y) => y.id === x.personId);
            return (
              <Ziehbar key={x.id} className="row" aktiv={schreibbar}
                nutzlast={{ art: "mittel", mittelId: x.id, beschriftung: x.name, farbe: C.accentDeep }}
                style={{ display: "flex", alignItems: "center", gap: 16,
                padding: "14px 22px", borderBottom: i < liste.length - 1 ? `1px solid ${C.lineSoft}` : "none",
                flexWrap: "wrap" }}>
                <Pill size="sm">{x.art === "anlage" ? "Anlage" : (MITTEL_ARTEN.find(([id]) => id === x.art) || [])[1]}</Pill>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 500 }}>{x.name}</div>
                  {x.kennung && <div style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>{x.kennung}</div>}
                </div>
                {schreibbar
                  ? <Sel value={x.personId || ""} style={{ width: 220 }} aria-label={`${x.name}: ausgegeben an`}
                      onChange={(e) => akt.setzeMittel(x.id, "personId", e.target.value || null)}>
                      <option value="">— im Bestand —</option>
                      {!zugewiesenAktiv && (
                        <option value={x.personId}>{p ? `${p.nachname}, ${p.vorname} (nicht im Dienst)` : "Unbekannte Person (zugewiesen)"}</option>
                      )}
                      {aktivePersonen.map((y) => (
                        <option key={y.id} value={y.id}>{y.nachname}, {y.vorname}</option>))}
                    </Sel>
                  : <Pill size="sm" tone={p ? "accent" : "neutral"}>{p ? `${p.nachname}` : "im Bestand"}</Pill>}
                {x.seit && <span style={{ fontSize: 12, color: C.dimmer, ...NUM }}>seit {fKurz(x.seit)}</span>}
                {schreibbar && <Btn size="sm" kind="danger" onClick={() => akt.loescheMittel(x.id)} aria-label="Entfernen" title="Entfernen"><Icon n="x" size={14} strokeWidth={2.2} /></Btn>}
                {gesperrt && (<>
                  <span id={`mittel-grund-${x.id}`} style={{ fontSize: 12, color: C.dimmer }}>{MODUL_NICHT_VERFUEGBAR}</span>
                  <Btn size="sm" kind="danger" disabled aria-label="Entfernen" aria-describedby={`mittel-grund-${x.id}`}
                    title={`Entfernen nicht möglich: ${MODUL_NICHT_VERFUEGBAR}`}><Icon n="x" size={14} strokeWidth={2.2} /></Btn>
                </>)}
              </Ziehbar>);
          })}
      </Card>
        </>}
        seite={darfPflegen && (<>
      <Card style={{ padding: 22 }}>
        <h2 style={{ fontSize: 16, fontWeight: 660, margin: "0 0 4px" }}>Ausgabe per Ziehen</h2>
        <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 14, lineHeight: 1.5 }}>
          Ein Betriebsmittel aus der Liste oben auf eine Person ziehen gibt es aus.
          Auf „Zurück in den Bestand" ziehen nimmt es zurück.
        </div>
        <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          <Ablage id="mittel:bestand" nimmt={(l) => l.art === "mittel" && kannUebergeben(l.mittelId)}
            ablegen={(l) => { if (kannUebergeben(l.mittelId)) akt.setzeMittel(l.mittelId, "personId", null); }} style={{ borderRadius: "var(--v4-r-mittel)" }}>
            <div className="karte" style={{ padding: "12px 16px", fontSize: 13.5, color: C.dim }}>
              Zurück in den Bestand</div>
          </Ablage>
          {aktivePersonen.slice(0, 24).map((p) => (
            <Ablage key={p.id} id={`mittel:p:${p.id}`} nimmt={(l) => l.art === "mittel" && kannUebergeben(l.mittelId)}
              ablegen={(l) => { if (kannUebergeben(l.mittelId) && imDienst(p, heute())) akt.setzeMittel(l.mittelId, "personId", p.id); }} style={{ borderRadius: "var(--v4-r-mittel)" }}>
              <div className="karte" style={{ padding: "12px 16px", fontSize: 13.5 }}>
                {p.nachname}, {p.vorname.slice(0, 1)}.
                <span style={{ color: C.dimmer, marginLeft: 7, ...NUM }}>
                  {liste.filter((x) => x.personId === p.id).length || ""}</span>
              </div>
            </Ablage>))}
        </div>
      </Card>
      </>)} />

      <Sheet open={neu} onClose={() => setNeu(false)} titel="Betriebsmittel anlegen" width={520}
        onVerwerfen={() => { leeren(); setNeu(false); }}>
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 13 }}>
            <Field label="Art"><Sel value={f.art} onChange={(e) => setF({ ...f, art: e.target.value })}>
              {MITTEL_ARTEN.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</Sel></Field>
            <Field label="Kennung" hint="Nummer, Kennzeichen oder Barcode.">
              <Inp value={f.kennung} onChange={(e) => setF({ ...f, kennung: e.target.value })} /></Field>
          </div>
          <Field label="Bezeichnung"><Inp value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })}
            placeholder="z. B. Generalschlüssel Haupthaus" /></Field>
          <Field label="Ausgegeben an" hint="Kann später jederzeit geändert werden.">
            <Sel value={f.personId} onChange={(e) => setF({ ...f, personId: e.target.value })}>
              <option value="">— im Bestand —</option>
              {aktivePersonen.map((y) => (
                <option key={y.id} value={y.id}>{y.nachname}, {y.vorname}</option>))}</Sel></Field>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" onClick={() => setNeu(false)}>Abbrechen</Btn>
            <Btn kind="primary" disabled={!f.name.trim()} onClick={() => {
              akt.neuesMittel(f); setF({ art: "schluessel", name: "", kennung: "", personId: "" }); setNeu(false); }}>
              Anlegen</Btn>
          </div>
        </div>
      </Sheet>
    </div>);
}
