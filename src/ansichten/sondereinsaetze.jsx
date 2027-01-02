/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { addDays } from "../regelwerk.js";
import { imDienst } from "../../server/lib/fachpruefung.mjs";
import { C } from "../farben.js";
import { Leer, Card, CardHead, Lab, Btn, Inp, Field, H1, Pill } from "../ui/bausteine.jsx";
import { Fehlerband } from "../gestalt/ansichten.jsx";
import { NUM } from "../ui/thema.js";
import { heute, fLang, fDatum } from "../lib/datum.js";
import { n1, zahl } from "../lib/format.js";
import { SonderKennzahlen, SonderVorlagen, sonderKennzahlen, vorlageFormular } from "../komponenten/sondereinsaetze-uebersicht.jsx";
import { Sheet } from "../ui/leisten.jsx";
import { darf } from "../lib/berechtigung.js";
import { sondereinsaetze, sondereinsatzLoeschbar } from "../lib/belastung.js";


/* ==========================================================================
   SONDEREINSÄTZE
   Außerhalb des Regelplans, mit eigener Kostenstelle.
   ========================================================================== */

const startFormular = (vorlage, tag) => {
  const vor = vorlageFormular(vorlage, tag);
  return {
    bezeichnung: vor.bezeichnung || "",
    datum: vor.datum || tag,
    start: vor.start || "18:00",
    ende: vor.ende || "23:00",
    ort: "",
    kostenstelle: "",
    auftraggeber: "",
  };
};

/** Befund 7 (W1-Livelauf 2026-12-03): Rückfrage vor dem Löschen — Einsatz, Tag und entfallende Zuteilungen. */
export function SonderLoeschenFrage({ s, onLoeschen, onAbbrechen }) {
  const n = (s.zugeteilt || []).length;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p style={{ margin: 0, fontSize: 15 }}>„{s.bezeichnung}“ am {fDatum(s.datum)} löschen?</p>
      {n > 0 && <p style={{ margin: 0, fontSize: 13.5, color: C.dim }}>
        Die Zuteilung von {n} {n === 1 ? "Person" : "Personen"} entfällt.</p>}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <Btn kind="quiet" onClick={onAbbrechen}>Abbrechen</Btn>
        <Btn kind="danger" onClick={() => onLoeschen(s.id)}>Löschen</Btn>
      </div>
    </div>);
}

export function Sondereinsaetze({ sitz, akt }) {
  const m = sitz.mandant;
  /* Wie Server und RECHTEMATRIX: sondereinsaetze schreiben nur Planung und Leitung (plan.edit.all); die Schichtverantwortung
     (plan.edit.unit) weist der Server ab („der Leitung vorbehalten“) — Freigabe Koordinator 2026-12-03. */
  const darfAendern = darf(sitz, "plan.edit.all");
  const heuteD = heute();
  const [von, setVon] = useState(addDays(heuteD, -30));
  const [bis, setBis] = useState(addDays(heuteD, 60));
  const [neu, setNeu] = useState(false);
  const [form, setForm] = useState(() => startFormular(null, heuteD));
  const [formFehler, setFormFehler] = useState(null);
  const [speichert, setSpeichert] = useState(false);
  const [loeschen, setLoeschen] = useState(null);
  const [zuteilenId, setZuteilenId] = useState(null);
  const [zuteilSuche, setZuteilSuche] = useState("");
  const [zuteilFehler, setZuteilFehler] = useState(null);
  const [zuteilLaeuft, setZuteilLaeuft] = useState(null);
  const liste = useMemo(() => sondereinsaetze(m, von, bis), [m, von, bis]);

  const zuteilEinsatz = zuteilenId
    ? (liste.find((x) => x.id === zuteilenId) || (m.sondereinsaetze || []).find((x) => x.id === zuteilenId) || null)
    : null;

  const oeffneNeu = (vorlage = null) => {
    setForm(startFormular(vorlage, heute()));
    setFormFehler(null);
    setSpeichert(false);
    setNeu(true);
  };

  const schliesseNeu = () => {
    if (speichert) return;
    setNeu(false);
    setFormFehler(null);
  };

  const anlegen = async () => {
    if (speichert) return;
    const bez = form.bezeichnung.trim();
    if (!bez) return setFormFehler("Bitte eine Bezeichnung eingeben.");
    if (!form.datum) return setFormFehler("Bitte ein Datum wählen.");
    if (!form.start || !form.ende) return setFormFehler("Bitte Beginn und Ende angeben.");
    setFormFehler(null);
    setSpeichert(true);
    try {
      const r = await akt.sondereinsatzAnlegen({
        bezeichnung: bez,
        datum: form.datum,
        start: form.start,
        ende: form.ende,
        ort: form.ort.trim(),
        kostenstelle: form.kostenstelle.trim(),
        auftraggeber: form.auftraggeber.trim(),
      });
      if (r && (r.ok === false || r.fehler)) {
        setFormFehler(r.fehler || "Der Sondereinsatz konnte nicht gespeichert werden.");
        return;
      }
      setNeu(false);
      setForm(startFormular(null, heute()));
    } catch (err) {
      setFormFehler((err && err.message) || "Der Sondereinsatz konnte nicht gespeichert werden.");
    } finally {
      setSpeichert(false);
    }
  };

  const zuteilungUmschalten = async (einsatzId, personId) => {
    if (zuteilLaeuft) return;
    setZuteilFehler(null);
    setZuteilLaeuft(personId);
    try {
      const r = await akt.sondereinsatzZuteilen(einsatzId, personId);
      if (r && (r.ok === false || r.fehler)) {
        setZuteilFehler(r.fehler || "Die Zuteilung konnte nicht gespeichert werden.");
      }
    } catch (err) {
      setZuteilFehler((err && err.message) || "Die Zuteilung konnte nicht gespeichert werden.");
    } finally {
      setZuteilLaeuft(null);
    }
  };

  const zuteilPersonen = useMemo(() => {
    if (!zuteilEinsatz) return [];
    const aktuell = zuteilEinsatz.zugeteilt || [];
    const q = zuteilSuche.trim().toLowerCase();
    return (m.personen || [])
      .filter((p) => imDienst(p, zuteilEinsatz.datum) || aktuell.includes(p.id))
      .filter((p) => !q || `${p.nachname} ${p.vorname}`.toLowerCase().includes(q))
      .sort((a, b) => a.nachname.localeCompare(b.nachname, "de") || a.vorname.localeCompare(b.vorname, "de"));
  }, [m.personen, zuteilEinsatz, zuteilSuche]);

  return (
    <div className="plan-kompakt se-kompakt">
      <H1 rubrik="Planung"
        sub="Einsätze außerhalb des Regelplans: Veranstaltungen, zusätzlicher Objektschutz, Begleitungen. Mit eigener Kostenstelle, weil sie gesondert berechnet werden. Sie erscheinen getrennt im Zeitnachweis (nicht im Regelarbeitszeitkonto)."
        right={darfAendern && <Btn kind="primary" className="mit-plus" onClick={() => oeffneNeu(null)}>
          Einsatz anlegen</Btn>}>
        Sondereinsätze</H1>

      {/* W5 (D14, Referenz 13): Kennzahlreihe; der Zeitraum bleibt wählbar. */}
      <SonderKennzahlen k={sonderKennzahlen(liste, von, bis)}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
          <Field label="Von"><Inp type="date" value={von}
            onChange={(e) => setVon(e.target.value)} /></Field>
          <Field label="Bis"><Inp type="date" value={bis}
            onChange={(e) => setBis(e.target.value)} /></Field>
        </div>
      </SonderKennzahlen>

      <div className={darfAendern ? "uv uv-2-1" : ""}>
      <div>
      {liste.length === 0 ? (
        <Card><Leer titel="Noch keine Sondereinsätze" symbol="stern"
          text="Zum Beispiel ein Sommerfest, eine Begleitung zum Facharzt oder eine Zusatzwache. Die Stunden erscheinen getrennt im Zeitnachweis (nicht im Regelarbeitszeitkonto)."
          aktion={darfAendern && <Btn kind="primary" onClick={() => oeffneNeu(null)}>Ersten Einsatz anlegen</Btn>} /></Card>
      ) : (
        <Card>
          <CardHead right={<Lab>{zahl(liste.length)}</Lab>}>Einsätze</CardHead>
          {liste.map((s, i) => (
            <div key={s.id} style={{ padding: "16px var(--pad-x)",
              borderBottom: i < liste.length - 1 ? `1px solid ${C.lineSoft}` : "none" }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 620 }}>{s.bezeichnung}</div>
                  <div style={{ fontSize: 13, color: C.dim, marginTop: 4 }}>
                    {fLang(s.datum)} · {s.start}–{s.ende}
                    {s.ort ? ` · ${s.ort}` : ""}</div>
                  {s.kostenstelle && (
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>
                      Kostenstelle {s.kostenstelle}
                      {s.auftraggeber ? ` · ${s.auftraggeber}` : ""}</div>)}
                  <div style={{ display: "flex", gap: 7, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
                    {(s.zugeteilt || []).map((pid) => {
                      const p = m.personen.find((x) => x.id === pid);
                      return p ? (
                        <Pill key={pid} size="sm">{p.nachname}, {p.vorname.slice(0, 1)}.</Pill>) : null;
                    })}
                    {!(s.zugeteilt || []).length && (
                      <Pill size="sm" tone="warn">niemand zugeteilt</Pill>)}
                  </div>
                </div>
                <div style={{ textAlign: "right", minWidth: 110 }}>
                  <div style={{ fontSize: 18, fontWeight: 600, ...NUM }}>
                    {n1(s.stunden ? s.stunden.gesamt : 0)} h</div>
                  <div style={{ fontSize: 12, color: C.dim, marginTop: 3 }}>
                    {zahl(s.stunden ? s.stunden.personen : 0)} × {n1(s.stunden ? s.stunden.jePerson : 0)} h</div>
                  {darfAendern && (
                    <div style={{ marginTop: 8, display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                      <Btn size="sm" kind="plain"
                        onClick={() => { setZuteilenId(s.id); setZuteilSuche(""); setZuteilFehler(null); }}
                        aria-label={`Personen für „${s.bezeichnung}“ am ${fDatum(s.datum)} zuteilen`}>
                        {(s.zugeteilt || []).length ? "Zuteilung ändern" : "Zuteilen"}</Btn>
                      {(() => { const l = sondereinsatzLoeschbar(s, heuteD);
                        return l.ok
                          ? <Btn size="sm" kind="quiet" onClick={() => setLoeschen(s)}
                            aria-label={`Sondereinsatz „${s.bezeichnung}“ am ${fDatum(s.datum)} löschen`}>Löschen</Btn>
                          : null; })()}
                    </div>)}
                  {darfAendern && (() => { const l = sondereinsatzLoeschbar(s, heuteD);
                    return l.ok ? null : (
                      <div style={{ fontSize: 12, color: C.dim, marginTop: 6, maxWidth: 200, marginLeft: "auto" }}>{l.grund}</div>); })()}
                </div>
              </div>
            </div>))}
        </Card>)}
      </div>
      {darfAendern && <SonderVorlagen onUebernehmen={(v) => oeffneNeu(v)} />}
      </div>

      {loeschen && (
        <Sheet open onClose={() => setLoeschen(null)} titel="Sondereinsatz löschen" width={460}>
          <SonderLoeschenFrage s={loeschen} onAbbrechen={() => setLoeschen(null)}
            onLoeschen={(id) => { akt.sondereinsatzLoeschen(id); setLoeschen(null); }} />
        </Sheet>)}

      {zuteilEinsatz && (
        <Sheet open onClose={() => { if (!zuteilLaeuft) { setZuteilenId(null); setZuteilFehler(null); } }}
          titel={`Personen zuteilen · ${zuteilEinsatz.bezeichnung}`} width={520}>
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ fontSize: 13, color: C.dim, ...NUM }}>
              {fLang(zuteilEinsatz.datum)} · {zuteilEinsatz.start}–{zuteilEinsatz.ende}
              {" · "}{(zuteilEinsatz.zugeteilt || []).length} zugeteilt
            </div>
            <Field label="Suchen">
              <Inp value={zuteilSuche} placeholder="Nachname oder Vorname …"
                onChange={(e) => setZuteilSuche(e.target.value)} />
            </Field>
            {zuteilFehler && <Fehlerband>{zuteilFehler}</Fehlerband>}
            <div style={{ maxHeight: 340, overflowY: "auto", display: "grid", gap: 6 }}>
              {zuteilPersonen.length === 0 ? (
                <Leer titel="Keine passenden Personen" text="Für diesen Tag wurde niemand gefunden." />
              ) : zuteilPersonen.map((p) => {
                const aktiv = (zuteilEinsatz.zugeteilt || []).includes(p.id);
                const busy = zuteilLaeuft === p.id;
                return (
                  <label key={p.id} className="karte" style={{ display: "flex", alignItems: "center", gap: 12,
                    padding: "10px 13px", cursor: zuteilLaeuft ? "wait" : "pointer",
                    opacity: zuteilLaeuft && !busy ? .65 : 1 }}>
                    <input type="checkbox" checked={aktiv} disabled={!!zuteilLaeuft}
                      onChange={() => zuteilungUmschalten(zuteilEinsatz.id, p.id)}
                      aria-label={`${p.nachname}, ${p.vorname} zuteilen`} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: 14 }}>
                      {p.nachname}, {p.vorname}
                    </span>
                    <Pill size="sm" tone={aktiv ? "ok" : "neutral"}>
                      {busy ? "speichert …" : aktiv ? "zugeteilt" : "frei"}
                    </Pill>
                  </label>);
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Btn kind="primary" disabled={!!zuteilLaeuft}
                onClick={() => { setZuteilenId(null); setZuteilFehler(null); }}>Fertig</Btn>
            </div>
          </div>
        </Sheet>)}

      {neu && (
        <Sheet open onClose={schliesseNeu} titel="Sondereinsatz anlegen" width={520}>
          <div style={{ display: "grid", gap: 16 }}>
            <Field label="Bezeichnung"><Inp autoFocus
              value={form.bezeichnung} placeholder="z. B. Stadtfest Absicherung"
              onChange={(e) => setForm({ ...form, bezeichnung: e.target.value })} /></Field>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
              <Field label="Datum"><Inp type="date" value={form.datum}
                onChange={(e) => setForm({ ...form, datum: e.target.value })} /></Field>
              <Field label="Von"><Inp type="time" value={form.start}
                onChange={(e) => setForm({ ...form, start: e.target.value })} /></Field>
              <Field label="Bis"><Inp type="time" value={form.ende}
                onChange={(e) => setForm({ ...form, ende: e.target.value })} /></Field>
            </div>
            <Field label="Ort"><Inp value={form.ort} placeholder="Einsatzort"
              onChange={(e) => setForm({ ...form, ort: e.target.value })} /></Field>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Kostenstelle"
                hint="Für die getrennte Abrechnung.">
                <Inp value={form.kostenstelle} placeholder="z. B. SE-2026-014"
                  onChange={(e) => setForm({ ...form, kostenstelle: e.target.value })} /></Field>
              <Field label="Auftraggeber"><Inp value={form.auftraggeber} placeholder="Name"
                onChange={(e) => setForm({ ...form, auftraggeber: e.target.value })} /></Field>
            </div>
            {formFehler && <Fehlerband>{formFehler}</Fehlerband>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Btn kind="quiet" disabled={speichert} onClick={schliesseNeu}>Abbrechen</Btn>
              <Btn kind="primary" disabled={speichert} onClick={anlegen}>
                {speichert ? "speichert …" : "Anlegen"}</Btn>
            </div>
          </div>
        </Sheet>)}
    </div>);
}
