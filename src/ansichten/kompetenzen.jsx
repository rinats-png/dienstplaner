/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { imDienst } from "../../server/lib/fachpruefung.mjs";
import { brancheVon } from "../../server/lib/branchen.mjs";
import { kompetenzStand, kompetenzGilt, kompetenzMaengel, KOMPETENZ_VORLAUF } from "../regelwerk.js";
import { C } from "../farben.js";
import { klickbar, Card, CardHead, Lab, Btn, Inp, Sel, Field, H1, Pill } from "../ui/bausteine.jsx";
import { heute, fDatum } from "../lib/datum.js";
import { zahl } from "../lib/format.js";
import { Icon } from "../gestalt/icons.jsx";
import { Kennzahlen } from "../gestalt/ansichten.jsx";
import { Sheet } from "../ui/leisten.jsx";
import { kompetenzNachweis, mittelZuKompetenz, kompetenzLage } from "../lib/fachlogik.js";
import { useListenFenster, ListenFensterLeiste, LISTEN_SCHWELLE } from "../lib/listenfenster.js";
import { darf } from "../lib/berechtigung.js";
import { BRANCHENMODULE } from "../../server/lib/branchenmodule.mjs";
import { kompetenzSchreibbar, MODUL_NICHT_VERFUEGBAR } from "../module/altmodul-schreiben.js";


/* ======================== QUALIFIKATIONSMATRIX ========================= */
/* ==========================================================================
   KOMPETENZEN

   Was jemand an einer bestimmten Sache darf. Die Ansicht führt drei Dinge
   zusammen, die bisher nebeneinanderlagen: das Betriebsmittel, die
   Einweisung darauf und die Dienstart, für die sie Voraussetzung ist.
   ========================================================================== */
export const KOMPETENZ_ARTEN = [
  ["geraet", "Gerät", "Einweisung auf ein bestimmtes Betriebsmittel — § 4 MPBetreibV, § 12 BetrSichV"],
  ["anlage", "Anlage", "Freigabe für eine Anlage oder Spannungsebene, etwa eine Schaltberechtigung"],
  ["taetigkeit", "Tätigkeit", "Freigabe für eine Verrichtung ohne festes Gerät, etwa Behandlungspflege"],
];

const KOMPETENZ_ARTEN_NEUTRAL = [
  ["geraet", "Gerät", "Einweisung auf ein bestimmtes Arbeits- oder Betriebsmittel — § 12 BetrSichV"],
  ["anlage", "Anlage", "Freigabe für eine Anlage oder einen Bereich, etwa Schaltberechtigung oder Leitstellenplatz"],
  ["taetigkeit", "Tätigkeit", "Freigabe für eine bestimmte Tätigkeit, etwa Objekteinweisung, Unterweisung oder Hygieneablauf"],
];

/** Branchenpassende Beschreibungen für Kompetenzarten (Pflege vs. übrige Branchen). */
export const kompetenzArtenFuer = (branche) =>
  (brancheVon(branche).gruppe === "pflege" ? KOMPETENZ_ARTEN : KOMPETENZ_ARTEN_NEUTRAL);

/** @param {{ sitz: any, akt: any, liste?: readonly any[], startOffen?: string | null }} props  liste, startOffen: nur für Prüfungen (Registry-Kopie, aufgeklappte Karte) */
export function Kompetenzen({ sitz, akt, liste: register = BRANCHENMODULE, startOffen = null }) {
  const m = sitz.mandant;
  const istPflege = brancheVon(m.branche).gruppe === "pflege";
  const arten = kompetenzArtenFuer(m.branche);
  const darfPflegen = darf(sitz, "staff.edit");
  const [neu, setNeu] = useState(null);
  const [offen, setOffen] = useState(startOffen);
  const [aufgabe, setAufgabe] = useState(null);
  const lage = useMemo(() => kompetenzLage(m), [m]);
  const liste = useMemo(() => m.kompetenzen || [], [m.kompetenzen]);
  const d0 = heute();
  const aktivePersonen = useMemo(() => (m.personen || []).filter((p) => imDienst(p, d0)), [m.personen, d0]);
  const dienstartKurzMap = useMemo(() => new Map((m.dienstarten || []).map((d) => [d.id, d.kurz || d.id])), [m.dienstarten]);
  const traegerAnzahlMap = useMemo(() => {
    const out = new Map();
    for (let i = 0; i < liste.length; i += 1) {
      const k = liste[i];
      let n = 0;
      for (let j = 0; j < aktivePersonen.length; j += 1) {
        if (kompetenzGilt(k, kompetenzNachweis(aktivePersonen[j], k.id), d0)) n += 1;
      }
      out.set(k.id, n);
    }
    return out;
  }, [liste, aktivePersonen, d0]);
  const offeneKompetenz = useMemo(
    () => (offen ? liste.find((x) => x.id === offen) || null : null),
    [liste, offen],
  );
  const anzeigenPersonen = useMemo(() => {
    if (darfPflegen || !offeneKompetenz) return aktivePersonen;
    return aktivePersonen.filter((p) => {
      const stand = kompetenzStand(offeneKompetenz, kompetenzNachweis(p, offeneKompetenz.id), d0).stand;
      return stand === "gueltig" || stand === "laeuft_ab" || stand === "abgelaufen";
    });
  }, [darfPflegen, offeneKompetenz, aktivePersonen, d0]);
  const personenFenster = useListenFenster(anzeigenPersonen.length, LISTEN_SCHWELLE, String(offen || ""));
  const sichtbarePersonen = useMemo(
    () => anzeigenPersonen.slice(0, personenFenster.zeigen),
    [anzeigenPersonen, personenFenster.zeigen],
  );
  /* WP-19 B5: Eine Anlage lässt sich nur bei wirkender Maschinenqualifikation einer Kompetenz zuordnen (sonst 403). */
  const mittel = useMemo(
    () => (m.betriebsmittel || []).filter((x) => kompetenzSchreibbar(m, { betriebsmittelId: x.id }, register)),
    [m, register],
  );

  const leer = { name: "", art: "geraet", betriebsmittelId: "", stufe: "",
    freigabeStelle: "", wiederholungMonate: "", grundlage: "", pflichtFuer: [], zugedacht: [] };

  return (
    <div>
      <H1 rubrik="Personal"
        sub="Eine Qualifikation sagt, was jemand ist. Eine Kompetenz sagt, was jemand an einer bestimmten Sache darf — an diesem Gerät, an dieser Anlage. Das Recht verlangt die Einweisung je Gerät, nicht einmal im Leben."
        right={darfPflegen && <Btn kind="primary" className="mit-plus" onClick={() => setNeu(leer)}>Kompetenz anlegen</Btn>}>
        Kompetenzen</H1>

      <Kennzahlen min={180} kacheln={[
        { label: "Kompetenzen", wert: liste.length },
        { label: "Abgelaufen", wert: lage.abgelaufen.length, ton: lage.abgelaufen.length ? "danger" : "ok",
          hervor: lage.abgelaufen.length ? "danger" : undefined, sub: "Einsatz gesperrt, wo verlangt" },
        { label: "Laufen bald ab", wert: lage.bald.length, ton: lage.bald.length ? "warn" : "ok",
          sub: `in ${KOMPETENZ_VORLAUF} Tagen` },
        { label: "Fehlen", wert: lage.fehlt.length, ton: lage.fehlt.length ? "warn" : "ok",
          sub: "zugedacht, aber nicht erteilt" }]} />

      {/* Referenz 25: Leerzustand als Karte und daneben je Art (KOMPETENZ_ARTEN) eine Vorlagenkarte mit „Anlegen“ —
          sie öffnet das bekannte Formular mit der Art vorbelegt. Nur für die, die pflegen dürfen. */}
      {(liste.length === 0 || darfPflegen) && (
        <div className="kartenraster" style={{ marginBottom: 22 }}>
          {liste.length === 0 && (
            <div className="karte kachel-karte kachel-karte-leer">
              <span className="symbolfeld a1" aria-hidden="true"><Icon n="stern" size={20} /></span>
              <h2 style={{ fontSize: 17, fontWeight: 660, margin: 0 }}>Noch keine Kompetenz angelegt</h2>
              <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.5 }}>
                {istPflege
                  ? "Typische Fälle: die Einweisung auf ein Beatmungsgerät, die Schaltberechtigung für eine Anlage, die Freigabe für eine Tour. Wer eine Kompetenz an eine Dienstart hängt, verhindert die Einteilung ohne sie."
                  : "Typische Fälle: die Einweisung auf eine Maschine oder ein Fahrzeug, die Schaltberechtigung für eine Anlage, die Freigabe für einen Einsatzbereich. Wer eine Kompetenz an eine Dienstart hängt, verhindert die Einteilung ohne sie."}</div>
            </div>)}
          {darfPflegen && arten.map(([art, name, text], i) => (
            <div key={art} className="karte kachel-karte">
              <span className={`symbolfeld a${[2, 4, 3][i] || 1}`} aria-hidden="true"><Icon n={["zahnrad", "schluessel", "pruefliste"][i] || "stern"} size={18} /></span>
              <h2 style={{ fontSize: 16, fontWeight: 660, margin: 0 }}>{name}</h2>
              <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.5, flex: 1 }}>{text}</div>
              <div><Btn size="sm" kind="plain" aria-label={`Kompetenz der Art ${name} anlegen`} onClick={() => setNeu({ ...leer, art })}>Anlegen</Btn></div>
            </div>))}
        </div>)}

      {liste.length === 0 ? null : (
        <Card>
          <CardHead right={<Lab>{zahl(liste.length)} angelegt</Lab>}>Übersicht</CardHead>
          {liste.map((k, i) => {
            const bm = mittelZuKompetenz(m, k);
            const maengel = kompetenzMaengel(k);
            const traegerAnzahl = traegerAnzahlMap.get(k.id) || 0;
            const auf = offen === k.id;
            return (
              <div key={k.id} style={{ borderBottom: i < liste.length - 1 ? `1px solid ${C.lineSoft}` : "none" }}>
                <div className="row" {...klickbar(() => setOffen(auf ? null : k.id))}
                  aria-expanded={auf}
                  style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 22px", flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 600 }}>{k.name || "Ohne Namen"}</div>
                    <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 3 }}>
                      {(KOMPETENZ_ARTEN.find((a) => a[0] === k.art) || [])[1] || "Tätigkeit"}
                      {bm ? ` · ${bm.name}${bm.kennung ? ` (${bm.kennung})` : ""}` : ""}
                      {k.freigabeStelle ? ` · Freigabe: ${k.freigabeStelle}` : ""}
                    </div>
                  </div>
                  <Pill size="sm" tone={traegerAnzahl ? "ok" : "warn"}>{zahl(traegerAnzahl)} {traegerAnzahl === 1 ? "Person" : "Personen"}</Pill>
                  {(k.pflichtFuer || []).length > 0 && (
                    <Pill size="sm" tone="danger">
                      Voraussetzung für {k.pflichtFuer.map((id) => dienstartKurzMap.get(id) || id).join(", ")}</Pill>)}
                  {k.wiederholungMonate
                    ? <Pill size="sm">alle {k.wiederholungMonate} Monate</Pill>
                    : <Pill size="sm">ohne Frist</Pill>}
                  {maengel.some((x) => x.schwere === "warn") && <Pill size="sm" tone="warn">unvollständig</Pill>}
                  <span aria-hidden="true" style={{ color: C.dimmer, display: "flex" }}>{auf ? <Icon n="chevron-unten" size={18} /> : <Icon n="chevron-rechts" size={18} />}</span>
                </div>

                {auf && (
                  <div style={{ padding: "0 22px 20px" }}>
                    {k.grundlage && (
                      <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 12, lineHeight: 1.5 }}>
                        <b style={{ color: C.text }}>Grundlage:</b> {k.grundlage}</div>)}
                    {maengel.map((x, j) => (
                      <div key={j} style={{ fontSize: 12.5, marginBottom: 8, lineHeight: 1.5,
                        color: x.schwere === "warn" ? C.warn : C.dim }}>{x.text}</div>))}

                    <Lab style={{ margin: "14px 0 8px" }}>Wer sie hat</Lab>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {sichtbarePersonen.map((p) => {
                        const st = kompetenzStand(k, kompetenzNachweis(p, k.id), d0);
                        const ton = st.stand === "gueltig" ? "ok" : st.stand === "laeuft_ab" ? "warn"
                          : st.stand === "abgelaufen" ? "danger" : null;
                        if (!ton && !darfPflegen) return null;
                        const beschriftung = `${p.nachname || ""}, ${(p.vorname || "").slice(0, 1)}.`;
                        if (!darfPflegen) return <Pill key={p.id} size="sm" tone={ton}>{beschriftung}</Pill>;
                        return (
                          <Btn key={p.id} size="sm" kind={ton === "ok" ? "ok" : ton === "danger" ? "danger" : "plain"}
                            aria-pressed={st.stand !== "fehlt"}
                            title={st.stand === "fehlt"
                              ? `${p.vorname || ""} ${p.nachname || ""} — Kompetenz erteilen`.trim()
                              : `${p.vorname || ""} ${p.nachname || ""} — ${st.stand === "abgelaufen" ? `abgelaufen am ${fDatum(st.bis)}` : st.stand === "laeuft_ab" ? `läuft bald ab (${fDatum(st.bis)})` : st.bis ? `gültig bis ${fDatum(st.bis)}` : "unbefristet gültig"} (Klick entfernt sie)`.trim()}
                            onClick={() => akt.setzeKompetenz(p.id, k.id, st.stand === "fehlt")}>
                            {beschriftung}
                            {st.stand === "abgelaufen" ? <><Icon n="x" size={13} strokeWidth={2.2} /><span className="nurLeser"> abgelaufen</span></>
                              : st.stand === "fehlt" ? null
                              : <><Icon n="haken" size={13} strokeWidth={2.2} /><span className="nurLeser"> {st.stand === "laeuft_ab" ? "läuft ab" : "gültig"}</span></>}</Btn>);
                      })}
                    </div>
                    <ListenFensterLeiste fenster={personenFenster} gesamt={anzeigenPersonen.length} einheit="Personen" />

                    {darfPflegen && kompetenzSchreibbar(m, k, register) && (
                      <div style={{ display: "flex", gap: 10, marginTop: 18, flexWrap: "wrap" }}>
                        <Btn size="sm" onClick={() => setNeu({ ...k, bearbeiten: true })}>Bearbeiten</Btn>
                        <Btn size="sm" kind="danger" onClick={() => akt.loescheKompetenz(k.id)}>Löschen</Btn>
                      </div>)}
                    {darfPflegen && !kompetenzSchreibbar(m, k, register) && (
                      <div style={{ display: "flex", gap: 10, marginTop: 18, flexWrap: "wrap", alignItems: "center" }}>
                        <span id={`kompetenz-grund-${k.id}`} style={{ fontSize: 12.5, color: C.dimmer }}>{MODUL_NICHT_VERFUEGBAR}</span>
                        <Btn size="sm" disabled aria-describedby={`kompetenz-grund-${k.id}`}
                          title={`Bearbeiten nicht möglich: ${MODUL_NICHT_VERFUEGBAR}`}>Bearbeiten</Btn>
                        <Btn size="sm" kind="danger" disabled aria-describedby={`kompetenz-grund-${k.id}`}
                          title={`Löschen nicht möglich: ${MODUL_NICHT_VERFUEGBAR}`}>Löschen</Btn>
                      </div>)}
                  </div>)}
              </div>);
          })}
        </Card>)}

      {/* --- Vorbehaltene Aufgaben ---

          Sie stehen hier, weil sie dieselbe Frage beantworten wie eine
          Kompetenz — wer darf was —, nur eine Ebene höher: nicht an einem
          Gerät, sondern kraft Berufserlaubnis. */}
      <Card style={{ marginTop: 16 }}>
        <CardHead right={istPflege && darfPflegen && !(m.aufgaben || []).length
          ? <Btn size="sm" onClick={akt.legeAufgabenVor}>Die drei aus § 4 PflBG anlegen</Btn>
          : <Lab>{zahl((m.aufgaben || []).length)} angelegt</Lab>}>
          Vorbehaltene Aufgaben</CardHead>
        <div style={{ padding: "0 22px 6px", fontSize: 13, color: C.dim, lineHeight: 1.6 }}>
          Manche Tätigkeiten darf nur ausüben, wer eine bestimmte Berufserlaubnis hat.
          Anders als die Fachkraftquote — ein Anteil — ist das eine Anwesenheit:
          mindestens eine Person im Dienst, die es darf. Eine Schicht kann jede Quote
          erfüllen und trotzdem rechtswidrig sein, weil niemand da ist, der die
          {" "}{istPflege ? "Pflegeplanung" : "vorgeschriebene Aufgabe"} verantworten darf.
        </div>
        {!(m.aufgaben || []).length ? (
          <div style={{ padding: "14px 22px 22px", fontSize: 13, color: C.dimmer }}>
            Noch keine hinterlegt.
          </div>
        ) : (m.aufgaben || []).map((a, i) => {
          const q = m.qualifikationen.find((x) => x.id === a.qualifikationId);
          return (
            <div key={a.id} className="row" style={{ display: "flex", alignItems: "center", gap: 14,
              padding: "13px 22px", flexWrap: "wrap",
              borderTop: `1px solid ${C.lineSoft}`, marginTop: i === 0 ? 10 : 0 }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ fontSize: 14.5, fontWeight: 600 }}>{a.name}</div>
                <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 3, lineHeight: 1.5 }}>
                  {a.grundlage || "Ohne Grundlage"}</div>
              </div>
              {q ? <Pill size="sm" tone="ok">{q.kurz || q.name}</Pill>
                : <Pill size="sm" tone="warn">keine Qualifikation</Pill>}
              {a.mindestens > 1 && <Pill size="sm">mindestens {a.mindestens}</Pill>}
              <Pill size="sm" tone={(a.dienstarten || []).length ? undefined : "warn"}>
                {(a.dienstarten || []).length
                  ? `geprüft bei ${a.dienstarten.map((id) =>
                      (m.dienstarten.find((d) => d.id === id) || {}).kurz || id).join(", ")}`
                  : "keinem Dienst zugeordnet"}</Pill>
              {darfPflegen && (
                <Btn size="sm" onClick={() => setAufgabe({ ...a })}>Bearbeiten</Btn>)}
            </div>);
        })}
      </Card>

      {aufgabe && (
        <Sheet open onClose={() => setAufgabe(null)} width={600} titel="Vorbehaltene Aufgabe">
          <div style={{ display: "grid", gap: 16 }}>
            <Field label="Aufgabe">
              <Inp value={aufgabe.name} onChange={(e) => setAufgabe({ ...aufgabe, name: e.target.value })} /></Field>
            <Field label="Grundlage" hint="Woraus folgt der Vorbehalt?">
              <Inp value={aufgabe.grundlage || ""}
                onChange={(e) => setAufgabe({ ...aufgabe, grundlage: e.target.value })} /></Field>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 13 }}>
              <Field label="Wer darf sie ausüben?"
                hint="Ohne Qualifikation lässt sich nicht prüfen, ob jemand im Dienst ist, der es darf.">
                <Sel value={aufgabe.qualifikationId || ""}
                  onChange={(e) => setAufgabe({ ...aufgabe, qualifikationId: e.target.value || null })}>
                  <option value="">— keine —</option>
                  {(m.qualifikationen || []).map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}</Sel></Field>
              <Field label="Mindestens" hint="Wie viele müssen im Dienst sein?">
                <Inp type="number" min={1} value={aufgabe.mindestens === "" ? "" : (aufgabe.mindestens || 1)}
                  onChange={(e) => setAufgabe({ ...aufgabe, mindestens: e.target.value === "" ? "" : Number(e.target.value) })} /></Field>
            </div>
            <div>
              <Lab style={{ marginBottom: 9 }}>Bei diesen Diensten geprüft</Lab>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {m.dienstarten.map((d) => {
                  const an = (aufgabe.dienstarten || []).includes(d.id);
                  return (
                    <Btn key={d.id} size="sm" kind={an ? "primary" : "plain"} aria-pressed={an}
                      onClick={() => setAufgabe({ ...aufgabe, dienstarten: an
                        ? aufgabe.dienstarten.filter((x) => x !== d.id)
                        : [...(aufgabe.dienstarten || []), d.id] })}>
                      {an && <Icon n="haken" size={13} strokeWidth={2.4} />}{d.name}</Btn>);
                })}
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "space-between", flexWrap: "wrap", marginTop: 6 }}>
              <Btn kind="danger" onClick={() => { akt.loescheAufgabe(aufgabe.id); setAufgabe(null); }}>Löschen</Btn>
              <div style={{ display: "flex", gap: 10 }}>
                <Btn kind="quiet" onClick={() => setAufgabe(null)}>Abbrechen</Btn>
                <Btn kind="primary" disabled={!String(aufgabe.name || "").trim()} onClick={() => { akt.speichereAufgabe({ ...aufgabe, mindestens: Math.max(1, Math.round(Number(aufgabe.mindestens) || 1)) }); setAufgabe(null); }}>Speichern</Btn>
              </div>
            </div>
          </div>
        </Sheet>)}

      {neu && (
        <Sheet open onClose={() => setNeu(null)} width={620}
          titel={neu.bearbeiten ? "Kompetenz bearbeiten" : "Kompetenz anlegen"}>
          <div style={{ display: "grid", gap: 16 }}>
            <Field label="Bezeichnung" hint={istPflege ? "Woran genau — nicht „Einweisung“, sondern „Beatmung Servo-u“." : "Woran genau — nicht „Einweisung“, sondern „Gabelstapler Halle 2“."}>
              <Inp value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })}
                placeholder={istPflege ? "z. B. Beatmungsgerät Servo-u" : "z. B. Gabelstapler Halle 2"} autoFocus /></Field>

            <Field label="Art" hint={(arten.find((a) => a[0] === neu.art) || [])[2]}>
              <Sel value={neu.art} onChange={(e) => setNeu({ ...neu, art: e.target.value, betriebsmittelId: e.target.value === "geraet" ? neu.betriebsmittelId : "" })}>
                {arten.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Sel>
            </Field>

            {neu.art === "geraet" && (
              <Field label="Betriebsmittel"
                hint={mittel.length ? "Die Einweisung gehört an das Gerät, auf das sie sich bezieht."
                  : "Es sind noch keine Betriebsmittel erfasst — unter Betriebsmittel anlegen."}>
                <Sel value={neu.betriebsmittelId || ""}
                  onChange={(e) => setNeu({ ...neu, betriebsmittelId: e.target.value })}>
                  <option value="">— keines zugeordnet —</option>
                  {mittel.map((x) => (
                    <option key={x.id} value={x.id}>{x.name}{x.kennung ? ` (${x.kennung})` : ""}</option>))}
                </Sel></Field>)}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 13 }}>
              <Field label="Freigebende Stelle" hint="Wer darf sie erteilen?">
                <Inp value={neu.freigabeStelle || ""}
                  onChange={(e) => setNeu({ ...neu, freigabeStelle: e.target.value })}
                  placeholder={istPflege ? "z. B. Medizintechnik, Anlagenbetreiber" : "z. B. Sicherheitsfachkraft, Anlagenbetreiber"} /></Field>
              <Field label="Wiederholung" hint="Leer heißt: gilt bis zur Rücknahme.">
                <Sel value={neu.wiederholungMonate === null ? "" : (neu.wiederholungMonate || "")}
                  onChange={(e) => setNeu({ ...neu,
                    wiederholungMonate: e.target.value === "" ? null : Number(e.target.value) })}>
                  <option value="">ohne Frist</option>
                  {[6, 12, 24, 36, 60].map((n) => <option key={n} value={n}>alle {n} Monate</option>)}
                </Sel></Field>
            </div>

            <Field label="Grundlage"
              hint="Woraus folgt sie? Ohne Grundlage sperrt sie zwar, lässt sich aber nicht begründen.">
              <Inp value={neu.grundlage || ""} onChange={(e) => setNeu({ ...neu, grundlage: e.target.value })}
                placeholder={istPflege ? "z. B. § 4 MPBetreibV — Einweisung je Gerät" : "z. B. § 12 BetrSichV — Einweisung je Arbeitsmittel"} /></Field>

            <div>
              <Lab style={{ marginBottom: 9 }}>Voraussetzung für diese Dienste</Lab>
              <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 10, lineHeight: 1.5 }}>
                Wer für einen dieser Dienste eingeteilt wird und die Kompetenz nicht
                hat, wird abgewiesen — wie bei einer gesetzlich vorbehaltenen Qualifikation.
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {m.dienstarten.map((d) => {
                  const an = (neu.pflichtFuer || []).includes(d.id);
                  return (
                    <Btn key={d.id} size="sm" kind={an ? "primary" : "plain"} aria-pressed={an}
                      onClick={() => setNeu({ ...neu, pflichtFuer: an
                        ? neu.pflichtFuer.filter((x) => x !== d.id)
                        : [...(neu.pflichtFuer || []), d.id] })}>
                      {an && <Icon n="haken" size={13} strokeWidth={2.4} />}{d.name}</Btn>);
                })}
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 6 }}>
              <Btn kind="quiet" onClick={() => setNeu(null)}>Abbrechen</Btn>
              <Btn kind="primary" disabled={!String(neu.name || "").trim()}
                onClick={() => { akt.speichereKompetenz(neu); setNeu(null); }}>Speichern</Btn>
            </div>
          </div>
        </Sheet>)}
    </div>);
}
