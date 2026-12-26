/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useRef } from "react";
import { vorlagenFuer as tarifVorlagen, tarifwerk, FELDNAME as TARIF_FELD, wertText as tarifWert } from "../tarifwerke.js";
import {
  TARIFVORLAGEN_GERUESTE,
  GRUNDGERUEST_LABEL,
  UNBESTIMMT_WERT_LABEL,
  tarifvorlagenFiltern,
  pruefeTarifvorlage,
  tarifvorlageAnwendenVorschau,
} from "../../server/lib/tarifvorlagen.mjs";

import { Card, CardHead, Lab, Pill, Btn, Inp, Sel } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { Erklaerkasten } from "../gestalt/bausteine.jsx";
import { fDatum } from "../lib/datum.js";
import { NUM } from "../ui/thema.js";
import { Icon } from "../gestalt/icons.jsx";
import { anwenden as tarifAnwenden } from "../tarifwerke.js";
import { heute } from "../lib/datum.js";

/* ================================ BETRIEB ================================ */
/* ==========================================================================
   TARIFWERK

   Ein neuer Betrieb startete mit vierzig Wochenstunden und der gesetzlichen
   Nachtzeit ab 23 Uhr. In der Pflege stimmt beides fast nie: Der TVöD-P
   kennt 38,5 Stunden und zieht die Nachtgrenze bei 21 Uhr. Wer das nicht
   nachträgt, sammelt ein Jahr lang Minusstunden, die es nicht gibt, und
   zahlt Spätdiensten bis 22 Uhr keinen Nachtzuschlag.

   Die Vorlage ändert das Regelwerk, nicht den Betrieb: Personal,
   Dienstarten und Einheiten bleiben unberührt. Was sie ändert, steht
   vorher da — mit dem alten und dem neuen Wert nebeneinander.
   ========================================================================== */
const STATUS_PILLE = {
  geprueft: { label: "geprüft", tone: "ok" },
  vorlaeufig: { label: "vorläufig", tone: "warn" },
  abgelaufen: { label: "abgelaufen", tone: "danger" },
  zurueckgezogen: { label: "zurückgezogen", tone: undefined },
};

export function vorlageWertText(v) {
  if (v === null || v === undefined) return UNBESTIMMT_WERT_LABEL;
  if (typeof v === "object") {
    if ("berechnungsart" in v) {
      if (typeof v.wert !== "number" || !Number.isFinite(v.wert)) return UNBESTIMMT_WERT_LABEL;
      return `${v.wert} (${v.berechnungsart})`;
    }
    if ("prozent" in v) {
      const name = v.name || v.art || "Zuschlag";
      const zustand = v.aktiv === false ? " (inaktiv)" : "";
      if (typeof v.prozent !== "number" || !Number.isFinite(v.prozent)) {
        return `${name}: ${UNBESTIMMT_WERT_LABEL}${zustand}`;
      }
      return `${name}: ${v.prozent} %${zustand}`;
    }
    return tarifWert(v);
  }
  return String(v);
}

export function GeruestVorschau({ m, geruest, heuteTag }) {
  const pruefung = useMemo(() => pruefeTarifvorlage(geruest, { heute: heuteTag }), [geruest, heuteTag]);
  const vorschau = useMemo(
    () => tarifvorlageAnwendenVorschau(m, geruest, { heute: heuteTag }),
    [m, geruest, heuteTag],
  );
  const pille = STATUS_PILLE[pruefung.pruefstatus] || STATUS_PILLE.vorlaeufig;

  return (
    <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 16, marginTop: 16 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <Lab>Vorschau · {geruest.name}</Lab>
        <Pill size="sm" tone={pille.tone}>{pille.label}</Pill>
        {pruefung.grundgeruest && <Pill size="sm" tone="warn">Grundgerüst</Pill>}
        <span style={{ fontSize: 12, color: C.dimmer }}>Version {geruest.version}</span>
      </div>

      {pruefung.grundgeruest && (
        <Erklaerkasten style={{ marginBottom: 12 }}>
          {GRUNDGERUEST_LABEL}
        </Erklaerkasten>
      )}

      {!vorschau.ok && (
        <Erklaerkasten style={{ marginBottom: 12 }}>
          {vorschau.grund}
        </Erklaerkasten>
      )}

      {geruest.ruhezeitHinweis && (
        <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, margin: "0 0 12px" }}>
          {geruest.ruhezeitHinweis}
        </p>
      )}

      {vorschau.diff.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <Lab style={{ marginBottom: 8 }}>Diff-Vorschau (Alt → Neu)</Lab>
          {vorschau.diff.map((d) => (
            <div key={d.feld} style={{ display: "flex", gap: 10, alignItems: "baseline",
              padding: "6px 0", borderBottom: `1px solid ${C.lineSoft}`, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, flex: 1, minWidth: 180 }}>
                {TARIF_FELD[d.feld] || d.feld}</span>
              <span style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>{vorlageWertText(d.von)}</span>
              <span aria-hidden="true" style={{ color: C.dimmer, display: "flex" }}>
                <Icon n="pfeil-rechts" size={14} /></span>
              <span style={{ fontSize: 12.5, fontWeight: 600, ...NUM }}>
                {d.aktion === "uebersprungen_null" ? `unverändert (${UNBESTIMMT_WERT_LABEL})` : vorlageWertText(d.nach)}
              </span>
            </div>
          ))}
        </div>
      )}

      {geruest.offeneFreigaben.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <Lab style={{ marginBottom: 6 }}>Offene Freigabepunkte ({geruest.offeneFreigaben.length})</Lab>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
            {geruest.offeneFreigaben.map((punkt, i) => <li key={i} style={{ marginBottom: 4 }}>{punkt}</li>)}
          </ul>
        </div>
      )}

      <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>
        Prüfsumme (SHA-256): {vorschau.snapshotHash.slice(0, 16)}… · Aktive Bereitschaftsstufen werden nie überschrieben.
      </div>
    </div>
  );
}

function TarifvorlagenGerueste({ m }) {
  const heuteTag = heute();
  const [familie, setFamilie] = useState("");
  const [bundesland, setBundesland] = useState("");
  const [tarifgebiet, setTarifgebiet] = useState("");
  const [traeger, setTraeger] = useState("");
  const [anlage, setAnlage] = useState("");
  const [gewaehltId, setGewaehltId] = useState(null);

  const gefiltert = useMemo(
    () => tarifvorlagenFiltern(TARIFVORLAGEN_GERUESTE, {
      familie,
      bundesland,
      tarifgebiet,
      traeger,
      anlage,
    }),
    [familie, bundesland, tarifgebiet, traeger, anlage],
  );
  const gewaehlt = gefiltert.find((v) => v.id === gewaehltId) || null;

  return (
    <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 20, marginTop: 22 }}
      data-tarifvorlagen-gerueste="">
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <Lab>Vorlagen-Gerüste · BDSW &amp; AVR Diakonie</Lab>
        <Pill size="sm" tone="warn">vorläufig</Pill>
      </div>
      <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, margin: "0 0 14px", maxWidth: "74ch" }}>
        {GRUNDGERUEST_LABEL}. Konkrete Sätze, Zuschläge und Stufen bleiben leer, bis die
        jeweilige Fassung fachlich geprüft und freigegeben wurde.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
        gap: 10, marginBottom: 14 }}>
        <Sel aria-label="Tariffamilie filtern" value={familie} onChange={(e) => setFamilie(e.target.value)}>
          <option value="">Alle Familien</option>
          <option value="bdsw">BDSW (Sicherheit)</option>
          <option value="avr-diakonie">AVR Diakonie</option>
        </Sel>
        <Inp aria-label="Bundesland filtern" placeholder="Bundesland" value={bundesland}
          onChange={(e) => setBundesland(e.target.value)} />
        <Inp aria-label="Tarifgebiet filtern" placeholder="Tarifgebiet" value={tarifgebiet}
          onChange={(e) => setTarifgebiet(e.target.value)} />
        <Inp aria-label="Träger filtern" placeholder="Träger" value={traeger}
          onChange={(e) => setTraeger(e.target.value)} />
        <Inp aria-label="Anlage filtern" placeholder="Anlage" value={anlage}
          onChange={(e) => setAnlage(e.target.value)} />
      </div>

      {gefiltert.length === 0
        ? <div style={{ fontSize: 13, color: C.dim }}>
            Keine Vorlagen-Gerüste für diesen Filter hinterlegt.</div>
        : (
          <div style={{ display: "grid", gap: 10 }}>
            {gefiltert.map((v) => {
              const pr = pruefeTarifvorlage(v, { heute: heuteTag });
              const pille = STATUS_PILLE[pr.pruefstatus] || STATUS_PILLE.vorlaeufig;
              const offeneWerte = v.zuschlagssaetze.filter((z) => z.wert === null).length;
              return (
                <div key={v.id} className="tarif-zeile"
                  style={{ padding: "12px 14px", display: "flex", gap: 12, alignItems: "flex-start",
                    flexWrap: "wrap", borderColor: gewaehltId === v.id ? C.accent : undefined }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ fontSize: 14, fontWeight: 620, display: "flex", gap: 8,
                      alignItems: "center", flexWrap: "wrap" }}>
                      {v.name}
                      <Pill size="sm" tone={pille.tone}>{pille.label}</Pill>
                      {pr.grundgeruest && <Pill size="sm" tone="warn">Grundgerüst</Pill>}
                    </div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4, lineHeight: 1.5 }}>
                      {v.quelle || "Quelle offen"} · {v.offeneFreigaben.length} offene Freigaben
                      {offeneWerte > 0 ? ` · ${offeneWerte} Zuschlagswert${offeneWerte === 1 ? "" : "e"} ${UNBESTIMMT_WERT_LABEL}` : ""}
                      {pr.grundgeruest ? ` · ${GRUNDGERUEST_LABEL}` : ""}
                    </div>
                  </div>
                  <Btn size="sm" kind={gewaehltId === v.id ? "primary" : "plain"}
                    onClick={() => setGewaehltId(gewaehltId === v.id ? null : v.id)}>
                    {gewaehltId === v.id ? "Vorschau schließen" : "Diff-Vorschau"}
                  </Btn>
                </div>
              );
            })}
          </div>
        )}

      {gewaehlt && <GeruestVorschau m={m} geruest={gewaehlt} heuteTag={heuteTag} />}
    </div>
  );
}

export function Tarifwerk({ sitz, akt }) {
  const m = sitz.mandant;
  const [gewaehlt, setGewaehlt] = useState(null);
  const sperreRef = useRef(false);
  const vorlagen = useMemo(() => tarifVorlagen(m.branche), [m.branche]);
  const t = gewaehlt ? tarifwerk(gewaehlt) : null;
  const vorschau = useMemo(
    () => (t ? tarifAnwenden(m, t.id, heute()) : null), [m, t]);
  const aktuell = m.tarifwerk || null;
  const anwenden = () => {
    if (sperreRef.current || !t) return;
    sperreRef.current = true;
    try {
      const r = akt.tarifwerkAnwenden(t.id);
      setGewaehlt(null);
      if (r && typeof r.finally === "function") r.finally(() => { sperreRef.current = false; });
      else sperreRef.current = false;
    } catch (e) {
      sperreRef.current = false;
      throw e;
    }
  };

  return (
    <Card style={{ marginBottom: 16 }}>
      <CardHead right={aktuell
        ? <Lab>{aktuell.name} · Stand {aktuell.stand}</Lab>
        : <Lab>keines hinterlegt</Lab>}>
        {/* Designreferenz 37 (W4-Abgleich, mit W3 abgestimmt): Kopf mit Symbolfeld und Unterzeile, Vorlagen als getönte
            Zeilen (aktive mit Akzentrand), der Erklärtext als Fußzeile unter der Liste. Inhalt und Aufrufe unverändert. */}
        <span className="kartenkopf"><span className="symbolfeld klein a3"><Icon n="tarif" size={17} /></span>
          <span>Tarifwerk<small>bestimmt Zuschläge, Nachtfenster und Urlaub</small></span></span></CardHead>
      <div style={{ padding: 22 }}>

        {aktuell && (
          <Erklaerkasten style={{ marginBottom: 16 }}>
            Angewendet am {fDatum(aktuell.angewendet)} · Stand der Werte {aktuell.stand} ·{" "}
            <a href={aktuell.quelle} target="_blank" rel="noreferrer"
              style={{ color: C.accent }}>Fundstelle</a>
          </Erklaerkasten>)}

        <div style={{ display: "grid", gap: 10, marginBottom: 18 }}>
          {vorlagen.map((v) => (
            <div key={v.id} className={`tarif-zeile${aktuell && aktuell.id === v.id ? " an" : ""}`}
              style={{ padding: "14px 16px", display: "flex", gap: 14, alignItems: "flex-start",
                flexWrap: "wrap", boxShadow: "none", borderRadius: "var(--r)",
                borderColor: gewaehlt === v.id ? C.accent : undefined }}>
              <div style={{ flex: 1, minWidth: 240 }}>
                <div style={{ fontSize: 14.5, fontWeight: 620, display: "flex", gap: 8,
                  alignItems: "center", flexWrap: "wrap" }}>
                  {v.name}
                  {aktuell && aktuell.id === v.id && <Pill size="sm" tone="ok">aktiv</Pill>}
                  {v.branchen.includes(m.branche) && <Pill size="sm" tone="accent">passt zur Branche</Pill>}
                </div>
                <div style={{ fontSize: 13, color: C.dim, marginTop: 4, lineHeight: 1.55 }}>
                  {v.beschreibung}</div>
                <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 5 }}>
                  {v.grundlage} · Stand {v.stand}</div>
              </div>
              <Btn size="sm" kind={gewaehlt === v.id ? "primary" : "plain"}
                onClick={() => setGewaehlt(gewaehlt === v.id ? null : v.id)}>
                {gewaehlt === v.id ? "Vorschau schließen" : "Vorschau"}</Btn>
            </div>))}
        </div>

        <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.6, margin: "0 0 4px", maxWidth: "72ch" }}>
          Eine Vorlage setzt Wochenarbeitszeit, Urlaub, Zusatzurlaub, das
          Nachtfenster und die Zuschlagssätze. Entgelttabellen enthält sie
          bewusst nicht — CENTRIC gibt Stunden je Zuschlagsart aus, den Betrag
          rechnet die Lohnstelle. Personal, Dienstarten und Einheiten bleiben
          unberührt.
        </p>

        {t && vorschau && (
          <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 18, marginTop: 18 }}>
            <Lab style={{ marginBottom: 10 }}>
              Was sich ändert · {vorschau.geaendert.length}</Lab>
            {vorschau.geaendert.length === 0
              ? <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 14 }}>
                  Nichts. Der Betrieb steht bereits auf diesen Werten.</div>
              : (<div style={{ marginBottom: 16 }}>
                {vorschau.geaendert.map((g) => (
                  <div key={g.feld} style={{ display: "flex", gap: 12, alignItems: "baseline",
                    padding: "7px 0", borderBottom: `1px solid ${C.lineSoft}`, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13.5, flex: 1, minWidth: 200 }}>
                      {TARIF_FELD[g.feld] || g.feld}</span>
                    <span style={{ fontSize: 13, color: C.dimmer, ...NUM }}>{tarifWert(g.von)}</span>
                    <span aria-hidden="true" style={{ color: C.dimmer, display: "flex" }}><Icon n="pfeil-rechts" size={14} /></span>
                    <span style={{ fontSize: 13, fontWeight: 620, ...NUM }}>{tarifWert(g.nach)}</span>
                  </div>))}
              </div>)}

            <Lab style={{ marginBottom: 8 }}>Was die Vorlage nicht kann</Lab>
            <ul style={{ margin: "0 0 18px", paddingLeft: 20, fontSize: 13,
              color: C.dim, lineHeight: 1.6 }}>
              {t.hinweise.map((h, i) => <li key={i} style={{ marginBottom: 5 }}>{h}</li>)}
            </ul>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <Btn kind="primary" disabled={vorschau.geaendert.length === 0}
                onClick={anwenden}>
                {t.name} anwenden</Btn>
              <Btn kind="quiet" onClick={() => setGewaehlt(null)}>Abbrechen</Btn>
              <a href={t.quelle} target="_blank" rel="noreferrer"
                style={{ fontSize: 13, color: C.accent }}>Fundstelle ansehen</a>
            </div>
          </div>)}

        <TarifvorlagenGerueste m={m} />
      </div>
    </Card>);
}
