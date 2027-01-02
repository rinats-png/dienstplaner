/* ==========================================================================
   WECHSELSCHICHT-ANSICHT (W-BP-WECHSEL, BE-12 P0.2)

   Crystal-1.5-Oberfläche für das Branchenpaket `komplexe_wechselschicht`:
     - Kennzahlen-Kacheln (Gruppen, Zuordnungen am Stichtag, Hinweise, Periode)
     - Gruppen-Übersicht und Rotationsmatrix (deterministisch über wechselschichtSollDienstFuer)
     - Vorläufige Hinweise (sperren nie, barrierefrei mit role="status")
     - Formular zum Anlegen / Bearbeiten einer Wechselgruppe nur bei Schreibrecht

   Responsiv für Desktop, Tablet und Smartphone (360 px ohne Seitenüberlauf).
   Ausschließlich Crystal-1.5-Tokens (--v4-*, --c15-*); keine Farb-Literale.
   ========================================================================== */
import { useMemo, useState } from "react";
import {
  WECHSELSCHICHT_SCHICHTSYSTEME,
  WECHSELSCHICHT_ROTATIONSRICHTUNGEN,
  WECHSELSCHICHT_STANDARD_PERIODE,
  wechselschichtSollDienstFuer,
  wechselschichtBefunde,
  pruefeWechselgruppe,
  wechselPlanEintrag,
} from "../../server/lib/modul-wechselschicht.mjs";
import { addDays } from "../../server/lib/regelwerk.mjs";
import { sitzungsKopf } from "../speicher.js";

const SYSTEM_LABEL = {
  "4-schicht": "4-Schicht",
  "5-schicht": "5-Schicht",
  "6-schicht": "6-Schicht",
  individuell: "Individuell",
};

const RICHTUNG_LABEL = {
  vorwaerts: "Vorwärts",
  rueckwaerts: "Rückwärts",
  flexibel: "Flexibel",
};

const FORM_BOX_STIL = {
  display: "grid",
  gap: "var(--v4-abstand-3)",
  padding: "var(--v4-abstand-4)",
  borderRadius: "var(--v4-r-klein)",
  border: "1px solid var(--v4-line)",
  background: "var(--v4-flaeche-still)",
  minWidth: 0,
};

const FORM_GRID_STIL = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
  gap: "var(--v4-abstand-3)",
  minWidth: 0,
};

const FORM_LABEL_STIL = { display: "grid", gap: 4, fontSize: 13 };
const FORM_AKTION_STIL = { display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-2)" };
const FORM_TITEL_STIL = { margin: 0, fontSize: 15, fontWeight: 620 };
const MELDUNG_FEHLER_STIL = { margin: 0, fontSize: 13, color: "var(--v4-danger)" };
const MELDUNG_OK_STIL = { margin: 0, fontSize: 13, color: "var(--v4-ok)" };

const kurzDatum = (isoTag) => (typeof isoTag === "string" && isoTag.length === 10
  ? `${isoTag.slice(8, 10)}.${isoTag.slice(5, 7)}.`
  : isoTag);

const zaehleIstAmTag = (plan, gruppeId, tag) => {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return 0;
  const suffix = `|${tag}`;
  const ids = new Set();
  for (const [k, v] of Object.entries(plan)) {
    if (!k.endsWith(suffix)) continue;
    const e = wechselPlanEintrag(v);
    if (e && e.gruppe === gruppeId) ids.add(k.slice(0, -suffix.length));
  }
  return ids.size;
};

/**
 * @param {{
 *   m: any,
 *   tag: string,
 *   periodeTage?: number,
 *   matrixTage?: number,
 *   kannSchreiben?: boolean,
 *   darfGruppen?: boolean,
 *   onSpeichern?: (daten: { wechselgruppen?: any[], wechselPlan?: Record<string, any> }) => void | Promise<void>,
 *   module?: readonly any[],
 * }} props
 */
export function WechselschichtAnsicht({
  m,
  tag,
  periodeTage = WECHSELSCHICHT_STANDARD_PERIODE,
  matrixTage = 14,
  kannSchreiben = false,
  darfGruppen,
  onSpeichern,
  module,
}) {
  const kannGruppen = darfGruppen === undefined ? kannSchreiben : darfGruppen === true;
  const gruppen = useMemo(
    () => (Array.isArray(m && m.wechselgruppen) ? m.wechselgruppen.filter((g) => g && typeof g === "object") : []),
    [m],
  );
  const plan = useMemo(
    () => (m && m.wechselPlan && typeof m.wechselPlan === "object" && !Array.isArray(m.wechselPlan) ? m.wechselPlan : {}),
    [m],
  );

  const befunde = useMemo(
    () => wechselschichtBefunde(m, tag, { periodeTage, ...(module !== undefined ? { module } : {}) }),
    [m, tag, periodeTage, module],
  );

  const tage = useMemo(() => {
    const anzahl = Number.isInteger(matrixTage) ? Math.max(7, Math.min(28, matrixTage)) : 14;
    return Array.from({ length: anzahl }, (_, i) => addDays(tag, i));
  }, [tag, matrixTage]);

  const gesamtIst = useMemo(() => {
    const suffix = `|${tag}`;
    const ids = new Set();
    for (const k of Object.keys(plan)) {
      if (k.endsWith(suffix)) ids.add(k.slice(0, -suffix.length));
    }
    return ids.size;
  }, [plan, tag]);

  const [gruppeId, setGruppeId] = useState("");
  const [name, setName] = useState("");
  const [schichtsystem, setSchichtsystem] = useState("4-schicht");
  const [rotationsrichtung, setRotationsrichtung] = useState("vorwaerts");
  const [zyklusText, setZyklusText] = useState("F F S S N N FREI FREI");
  const [maxNacht, setMaxNacht] = useState("");
  const [soll, setSoll] = useState("4");
  const [weQuote, setWeQuote] = useState("");
  const [anker, setAnker] = useState("");
  const [meldung, setMeldung] = useState(null);
  const [planPersonId, setPlanPersonId] = useState("");
  const [planGruppeId, setPlanGruppeId] = useState("");
  const [planPhase, setPlanPhase] = useState("0");
  const [planMeldung, setPlanMeldung] = useState(null);
  const personen = useMemo(
    () => (Array.isArray(m && m.personen) ? m.personen.filter((p) => p && p.id !== undefined && p.id !== null) : []),
    [m],
  );

  const handleSpeichern = async (ev) => {
    ev.preventDefault();
    setMeldung(null);
    const zyklusfolge = zyklusText.trim().split(/[\s,;]+/).filter(Boolean);
    const eintrag = {
      id: gruppeId.trim(),
      name: name.trim(),
      schichtsystem,
      rotationsrichtung,
      zyklusfolge,
      maxNachtschichtfolge: maxNacht.trim() === "" ? null : Number(maxNacht),
      sollGruppenstaerke: Number(soll),
      zielWochenendquote: weQuote.trim() === "" ? null : Number(weQuote),
      ...(anker.trim() !== "" ? { anker: anker.trim() } : {}),
    };
    const fehler = pruefeWechselgruppe(eintrag);
    if (fehler) {
      setMeldung({ art: "fehler", text: fehler });
      return;
    }
    const naechste = gruppen.some((g) => g.id === eintrag.id)
      ? gruppen.map((g) => (g.id === eintrag.id ? eintrag : g))
      : [...gruppen, eintrag];
    try {
      if (typeof onSpeichern === "function") {
        await onSpeichern({ wechselgruppen: naechste, wechselPlan: plan });
      } else if (typeof fetch === "function") {
        const res = await fetch("/api/wechselschicht", {
          method: "POST",
          headers: sitzungsKopf(),
          body: JSON.stringify({ wechselgruppen: naechste, wechselPlan: plan, tag }),
        });
        const daten = await res.json().catch(() => null);
        if (!res.ok) {
          setMeldung({ art: "fehler", text: (daten && typeof daten.fehler === "string" && daten.fehler) || "Speichern fehlgeschlagen. Bitte Eingaben prüfen." });
          return;
        }
      } else {
        setMeldung({ art: "fehler", text: "Speicherweg ist derzeit nicht verfügbar." });
        return;
      }
      setMeldung({ art: "ok", text: `Wechselgruppe „${eintrag.name}“ gespeichert.` });
    } catch (err) {
      setMeldung({ art: "fehler", text: (err && typeof err.message === "string" && err.message) || "Speichern fehlgeschlagen. Bitte Eingaben prüfen." });
    }
  };

  const handlePlanSpeichern = async (ev) => {
    ev.preventDefault();
    setPlanMeldung(null);
    const pid = planPersonId.trim();
    const gid = planGruppeId.trim();
    if (!pid || !gid) {
      setPlanMeldung({ art: "fehler", text: "Bitte Person und Wechselgruppe auswählen." });
      return;
    }
    const phaseNum = planPhase.trim() === "" ? 0 : Number(planPhase);
    if (!Number.isInteger(phaseNum) || phaseNum < 0) {
      setPlanMeldung({ art: "fehler", text: "Phase muss eine ganze Zahl ab 0 sein." });
      return;
    }
    const naechsterPlan = { ...plan, [`${pid}|${tag}`]: { gruppe: gid, phase: phaseNum } };
    try {
      if (typeof onSpeichern === "function") {
        await onSpeichern({ wechselPlan: naechsterPlan });
      } else if (typeof fetch === "function") {
        const res = await fetch("/api/wechselschicht", {
          method: "POST",
          headers: sitzungsKopf(),
          body: JSON.stringify({ wechselPlan: naechsterPlan, tag }),
        });
        const daten = await res.json().catch(() => null);
        if (!res.ok) {
          setPlanMeldung({ art: "fehler", text: (daten && typeof daten.fehler === "string" && daten.fehler) || "Zuordnung konnte nicht gespeichert werden." });
          return;
        }
      } else {
        setPlanMeldung({ art: "fehler", text: "Speicherweg ist derzeit nicht verfügbar." });
        return;
      }
      setPlanMeldung({ art: "ok", text: "Wechselgruppen-Zuordnung gespeichert." });
    } catch (err) {
      setPlanMeldung({ art: "fehler", text: (err && typeof err.message === "string" && err.message) || "Zuordnung konnte nicht gespeichert werden." });
    }
  };

  return (
    <section
      aria-labelledby="wechsel-titel"
      className="c15-km-root"
      style={{
        display: "grid",
        gap: "var(--v4-abstand-4)",
        minWidth: 0,
        maxWidth: "100%",
        color: "var(--v4-text)",
      }}
    >
      <header style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
        <h2 id="wechsel-titel" style={{ margin: 0, fontSize: 18, fontWeight: 650 }}>
          Komplexe Wechselschicht
        </h2>
        <p style={{ margin: 0, fontSize: 13, color: "var(--v4-dim)", overflowWrap: "anywhere" }}>
          Stichtag {kurzDatum(tag)}{tag ? tag.slice(0, 4) : ""} · Vorläufige betriebliche Hinweise (sperren nie)
        </p>
      </header>

      <div
        className="kachelreihe"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
          gap: "var(--v4-abstand-3)",
          minWidth: 0,
        }}
      >
        <article className="karte kachel" style={{ padding: "var(--v4-abstand-3)", borderRadius: "var(--v4-r-klein)", border: "1px solid var(--v4-line)", background: "var(--v4-flaeche-still)" }}>
          <div className="kachel-kopf" style={{ fontSize: 12.5, color: "var(--v4-dim)" }}>Wechselgruppen</div>
          <div className="kachel-wert" style={{ fontSize: 22, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{gruppen.length}</div>
        </article>
        <article className="karte kachel" style={{ padding: "var(--v4-abstand-3)", borderRadius: "var(--v4-r-klein)", border: "1px solid var(--v4-line)", background: "var(--v4-flaeche-still)" }}>
          <div className="kachel-kopf" style={{ fontSize: 12.5, color: "var(--v4-dim)" }}>Zuordnungen am Tag</div>
          <div className="kachel-wert" style={{ fontSize: 22, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{gesamtIst}</div>
        </article>
        <article className="karte kachel" style={{ padding: "var(--v4-abstand-3)", borderRadius: "var(--v4-r-klein)", border: "1px solid var(--v4-line)", background: "var(--v4-flaeche-still)" }}>
          <div className="kachel-kopf" style={{ fontSize: 12.5, color: "var(--v4-dim)" }}>Offene Hinweise</div>
          <div className="kachel-wert" style={{ fontSize: 22, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{befunde.length}</div>
        </article>
        <article className="karte kachel" style={{ padding: "var(--v4-abstand-3)", borderRadius: "var(--v4-r-klein)", border: "1px solid var(--v4-line)", background: "var(--v4-flaeche-still)" }}>
          <div className="kachel-kopf" style={{ fontSize: 12.5, color: "var(--v4-dim)" }}>Auswertungsperiode</div>
          <div className="kachel-wert" style={{ fontSize: 22, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{periodeTage} Tage</div>
        </article>
      </div>

      {befunde.length > 0 && (
        <div
          role="status"
          aria-label="Hinweise zur Wechselschicht"
          className="c15-km-box c15-km-box--warn"
          style={{
            display: "grid",
            gap: "var(--v4-abstand-2)",
            padding: "var(--v4-abstand-3)",
            borderRadius: "var(--v4-r-klein)",
            border: "1px solid var(--v4-line)",
            borderLeft: "3px solid var(--v4-warn)",
            background: "var(--v4-warn-light)",
          }}
        >
          <strong style={{ fontSize: 13.5 }}>Vorläufige Hinweise (sperren nie)</strong>
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4, fontSize: 13 }}>
            {befunde.map((b, idx) => (
              <li key={`${b.regelId}-${idx}`} style={{ overflowWrap: "anywhere" }}>
                <span style={{ fontWeight: 600 }}>{b.regelId}</span>: {b.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {gruppen.length === 0 ? (
        <p style={{ margin: 0, color: "var(--v4-dim)", fontSize: 13.5 }}>
          Noch keine Wechselgruppen angelegt.
        </p>
      ) : (
        <div style={{ display: "grid", gap: "var(--v4-abstand-3)", minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 620 }}>Gruppen und Rotationsmatrix</h3>
          <div
            className="c15-km-table-wrap"
            style={{ width: "100%", maxWidth: "100%", overflowX: "auto" }}
          >
            <table
              className="c15-km-table"
              style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}
            >
              <caption style={{ textAlign: "left", paddingBottom: 8, color: "var(--v4-dim)", fontSize: 12 }}>
                Geplante Schichtcodes ab {kurzDatum(tag)} (nur zur Ansicht; Vorlage für automatische Planung)
              </caption>
              <thead>
                <tr>
                  <th scope="col" style={{ textAlign: "left", padding: "8px 10px", borderBottom: "1px solid var(--v4-line)" }}>Gruppe</th>
                  <th scope="col" style={{ textAlign: "left", padding: "8px 10px", borderBottom: "1px solid var(--v4-line)" }}>System</th>
                  <th scope="col" style={{ textAlign: "left", padding: "8px 10px", borderBottom: "1px solid var(--v4-line)" }}>Rotation</th>
                  <th scope="col" style={{ textAlign: "right", padding: "8px 10px", borderBottom: "1px solid var(--v4-line)" }}>Ist / Soll</th>
                  {tage.map((d) => (
                    <th key={d} scope="col" style={{ textAlign: "center", padding: "8px 6px", borderBottom: "1px solid var(--v4-line)" }}>
                      {kurzDatum(d)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {gruppen.map((g) => {
                  const ist = zaehleIstAmTag(plan, g.id, tag);
                  return (
                    <tr key={g.id}>
                      <th scope="row" style={{ textAlign: "left", padding: "8px 10px", borderBottom: "1px solid var(--v4-line-soft)", overflowWrap: "anywhere" }}>
                        {g.name}
                      </th>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--v4-line-soft)" }}>
                        {SYSTEM_LABEL[g.schichtsystem] || g.schichtsystem}
                      </td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--v4-line-soft)" }}>
                        {RICHTUNG_LABEL[g.rotationsrichtung] || g.rotationsrichtung}
                      </td>
                      <td style={{ textAlign: "right", padding: "8px 10px", borderBottom: "1px solid var(--v4-line-soft)", fontVariantNumeric: "tabular-nums" }}>
                        {ist} / {g.sollGruppenstaerke}
                      </td>
                      {tage.map((d) => {
                        const code = wechselschichtSollDienstFuer(g, d, 0) || "–";
                        return (
                          <td
                            key={d}
                            style={{
                              textAlign: "center",
                              padding: "8px 6px",
                              borderBottom: "1px solid var(--v4-line-soft)",
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {code}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {kannGruppen && (
        <form
          onSubmit={handleSpeichern}
          aria-labelledby="wechsel-form-titel"
          style={{
            display: "grid",
            gap: "var(--v4-abstand-3)",
            padding: "var(--v4-abstand-4)",
            borderRadius: "var(--v4-r-klein)",
            border: "1px solid var(--v4-line)",
            background: "var(--v4-flaeche-still)",
            minWidth: 0,
          }}
        >
          <h3 id="wechsel-form-titel" style={{ margin: 0, fontSize: 15, fontWeight: 620 }}>
            Wechselgruppe anlegen oder aktualisieren
          </h3>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
              gap: "var(--v4-abstand-3)",
              minWidth: 0,
            }}
          >
            <label htmlFor="ws-id" style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Gruppen-ID
              <input id="ws-id" className="inp" value={gruppeId} onChange={(e) => setGruppeId(e.target.value)} required maxLength={60} />
            </label>
            <label htmlFor="ws-name" style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Name
              <input id="ws-name" className="inp" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
            </label>
            <label htmlFor="ws-system" style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Schichtsystem
              <select id="ws-system" className="sel" value={schichtsystem} onChange={(e) => setSchichtsystem(e.target.value)}>
                {WECHSELSCHICHT_SCHICHTSYSTEME.map((s) => (
                  <option key={s} value={s}>{SYSTEM_LABEL[s] || s}</option>
                ))}
              </select>
            </label>
            <label htmlFor="ws-richtung" style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Rotationsrichtung
              <select id="ws-richtung" className="sel" value={rotationsrichtung} onChange={(e) => setRotationsrichtung(e.target.value)}>
                {WECHSELSCHICHT_ROTATIONSRICHTUNGEN.map((r) => (
                  <option key={r} value={r}>{RICHTUNG_LABEL[r] || r}</option>
                ))}
              </select>
            </label>
            <label htmlFor="ws-soll" style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Soll-Gruppenstärke
              <input id="ws-soll" className="inp" type="number" min={1} max={999} value={soll} onChange={(e) => setSoll(e.target.value)} required />
            </label>
            <label htmlFor="ws-nacht" style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Max. Nachtschichtfolge (1–14, leer = aus)
              <input id="ws-nacht" className="inp" type="number" min={1} max={14} value={maxNacht} onChange={(e) => setMaxNacht(e.target.value)} />
            </label>
            <label htmlFor="ws-we" style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Ziel-Wochenendquote in % (0–100, leer = aus)
              <input id="ws-we" className="inp" type="number" min={0} max={100} value={weQuote} onChange={(e) => setWeQuote(e.target.value)} />
            </label>
            <label htmlFor="ws-anker" style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Zyklusanker (JJJJ-MM-TT, optional)
              <input id="ws-anker" className="inp" type="date" value={anker} onChange={(e) => setAnker(e.target.value)} />
            </label>
          </div>

          <label htmlFor="ws-zyklus" style={{ display: "grid", gap: 4, fontSize: 13 }}>
            Zyklusfolge (Schichtcodes durch Leerzeichen oder Komma getrennt)
            <input id="ws-zyklus" className="inp" value={zyklusText} onChange={(e) => setZyklusText(e.target.value)} required />
          </label>

          {meldung && (
            <p
              role={meldung.art === "fehler" ? "alert" : "status"}
              style={{
                margin: 0,
                fontSize: 13,
                color: meldung.art === "fehler" ? "var(--v4-danger)" : "var(--v4-ok)",
              }}
            >
              {meldung.text}
            </p>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-2)" }}>
            <button type="submit" className="btn btn-primary">
              Gruppe speichern
            </button>
          </div>
        </form>
      )}

      {kannSchreiben && gruppen.length > 0 && personen.length > 0 && (
        <form onSubmit={handlePlanSpeichern} aria-labelledby="wechsel-plan-titel" style={FORM_BOX_STIL}>
          <h3 id="wechsel-plan-titel" style={FORM_TITEL_STIL}>
            Person einer Wechselgruppe zuordnen
          </h3>
          <div style={FORM_GRID_STIL}>
            <label htmlFor="ws-plan-person" style={FORM_LABEL_STIL}>
              Person
              <select id="ws-plan-person" className="sel" value={planPersonId} onChange={(e) => setPlanPersonId(e.target.value)} required>
                <option value="">Bitte wählen …</option>
                {personen.map((p) => (
                  <option key={String(p.id)} value={String(p.id)}>
                    {[p.vorname, p.nachname].filter(Boolean).join(" ") || String(p.id)}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="ws-plan-gruppe" style={FORM_LABEL_STIL}>
              Wechselgruppe
              <select id="ws-plan-gruppe" className="sel" value={planGruppeId} onChange={(e) => setPlanGruppeId(e.target.value)} required>
                <option value="">Bitte wählen …</option>
                {gruppen.map((g) => (
                  <option key={String(g.id)} value={String(g.id)}>{g.name || String(g.id)}</option>
                ))}
              </select>
            </label>
            <label htmlFor="ws-plan-phase" style={FORM_LABEL_STIL}>
              Phase (ab 0)
              <input id="ws-plan-phase" className="inp" type="number" min={0} max={365} step={1} value={planPhase} onChange={(e) => setPlanPhase(e.target.value)} />
            </label>
          </div>
          {planMeldung && (
            <p role={planMeldung.art === "fehler" ? "alert" : "status"} style={planMeldung.art === "fehler" ? MELDUNG_FEHLER_STIL : MELDUNG_OK_STIL}>
              {planMeldung.text}
            </p>
          )}
          <div style={FORM_AKTION_STIL}>
            <button type="submit" className="btn btn-primary">
              Zuordnung speichern
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
