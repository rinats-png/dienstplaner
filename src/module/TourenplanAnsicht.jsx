/* ==========================================================================
   TOURENPLAN — Crystal-1.5-Ansicht (BE-12 P0.2, W-BP-AMB)

   Responsiv für Desktop, Tablet und Smartphone (keine festen Breiten).
   Ausschließlich Crystal-1.5-Komponenten/-Klassen und Design-Tokens
   (--v4-* / --c15-*), 0 Farbliterale (kein Hex, rgb, hsl).
   Barrierefrei: semantische Überschriften, explizite Labels, Tastaturfokus,
   role="alert" / role="status" mit aria-live="polite".
   Datenschutz: strikt ohne Patienten-Klardaten.
   ========================================================================== */
import { useId, useMemo, useState } from "react";
import "../crystal15/crystal-formen.css";
import { pruefeTouren, pruefeTourenPlan, TOUREN_GRENZEN } from "../../server/lib/modul-tourenplan.mjs";
import { sitzungsKopf } from "../speicher.js";

const RASTER_STIL = {
  display: "grid",
  gap: "var(--v4-abstand-3)",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
  maxWidth: "100%",
  minWidth: 0,
};

const FELD_STIL = {
  display: "grid",
  gap: "var(--v4-abstand-2)",
  minWidth: 0,
  maxWidth: "100%",
};

const EINGABE_STIL = {
  minHeight: "var(--v4-ziel)",
  width: "100%",
  maxWidth: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  padding: "0 var(--v4-abstand-3)",
  border: "1px solid var(--v4-steuer)",
  borderRadius: "var(--v4-r-mittel)",
  background: "var(--v4-flaeche)",
  color: "var(--v4-text)",
  fontFamily: "inherit",
  fontSize: "var(--v4-schrift-text)",
};

const KNOPF_STIL = {
  minHeight: "var(--v4-ziel)",
  padding: "0 var(--v4-abstand-4)",
  borderRadius: "var(--v4-r-pille)",
  border: "1px solid var(--v4-steuer)",
  background: "var(--v4-flaeche)",
  color: "var(--v4-text)",
  fontFamily: "inherit",
  fontSize: "var(--v4-schrift-text)",
  fontWeight: 600,
  cursor: "pointer",
  justifySelf: "start",
};

const LEERES_TOUR_FORM = Object.freeze({
  id: "",
  name: "",
  gebiet: "",
  von: "07:00",
  bis: "11:00",
  fahrzeitpufferMinuten: "15",
  sollbesetzung: "1",
  pflichtqualifikationen: "",
});

const LEERES_PLAN_FORM = Object.freeze({
  personId: "",
  tour: "",
  abschnittVon: "",
  abschnittBis: "",
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** @param {{ tour: any, ist: number, tag: string }} props */
function TourKachel({ tour, ist, tag }) {
  const quals = Array.isArray(tour.pflichtqualifikationen) ? tour.pflichtqualifikationen : [];
  const unterdeckt = ist < tour.sollbesetzung;
  return (
    <article className="c15f-einlass" aria-label={`Tour ${tour.name || tour.id}`}>
      <div style={{ display: "grid", gap: "var(--v4-abstand-2)", padding: "var(--v4-abstand-3)", overflowWrap: "anywhere", minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "var(--v4-abstand-2)", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: "var(--v4-schrift-text)" }}>{tour.name}</h3>
          <span style={{ color: "var(--v4-muted)", fontSize: "var(--v4-schrift-text)" }}>{tour.id}</span>
        </div>
        <dl style={{ margin: 0, display: "grid", gap: "var(--v4-abstand-2)" }}>
          <div style={{ display: "flex", gap: "var(--v4-abstand-2)", flexWrap: "wrap" }}>
            <dt style={{ fontWeight: 600 }}>Versorgungsgebiet:</dt>
            <dd style={{ margin: 0 }}>{tour.gebiet}</dd>
          </div>
          <div style={{ display: "flex", gap: "var(--v4-abstand-2)", flexWrap: "wrap" }}>
            <dt style={{ fontWeight: 600 }}>Zeitfenster:</dt>
            <dd style={{ margin: 0 }}>{tour.zeitfenster?.von}–{tour.zeitfenster?.bis} Uhr</dd>
          </div>
          <div style={{ display: "flex", gap: "var(--v4-abstand-2)", flexWrap: "wrap" }}>
            <dt style={{ fontWeight: 600 }}>Fahrzeitpuffer:</dt>
            <dd style={{ margin: 0 }}>{tour.fahrzeitpufferMinuten} Min.</dd>
          </div>
          <div style={{ display: "flex", gap: "var(--v4-abstand-2)", flexWrap: "wrap" }}>
            <dt style={{ fontWeight: 600 }}>Besetzung ({tag}):</dt>
            <dd style={{ margin: 0 }}>
              {ist} von {tour.sollbesetzung}
              {unterdeckt ? " — unterdeckt (Hinweis)" : ""}
            </dd>
          </div>
          <div style={{ display: "flex", gap: "var(--v4-abstand-2)", flexWrap: "wrap" }}>
            <dt style={{ fontWeight: 600 }}>Pflichtqualifikationen:</dt>
            <dd style={{ margin: 0 }}>{quals.length ? quals.join(", ") : "keine festgelegt"}</dd>
          </div>
        </dl>
      </div>
    </article>
  );
}

/**
 * Hauptansicht für das Modul `tourenplan`.
 * @param {{
 *   tag: string,
 *   touren?: any[],
 *   tourenPlan?: Record<string, any>,
 *   befunde?: any[],
 *   schreibrecht?: { touren?: boolean, tourenPlan?: boolean },
 *   onSpeichernTouren?: (neuTouren: any[]) => Promise<void> | void,
 *   onSpeichernPlan?: (neuPlan: Record<string, any>) => Promise<void> | void,
 * }} props
 */
export function TourenplanAnsicht({
  tag,
  touren = [],
  tourenPlan = {},
  befunde = [],
  schreibrecht = { touren: false, tourenPlan: false },
  onSpeichernTouren,
  onSpeichernPlan,
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [tourForm, setTourForm] = useState(LEERES_TOUR_FORM);
  const [planForm, setPlanForm] = useState(LEERES_PLAN_FORM);
  const [fehler, setFehler] = useState("");
  const [status, setStatus] = useState("");
  const [laedt, setLaedt] = useState(false);

  const listeTouren = Array.isArray(touren) ? touren : [];
  const planObj = useMemo(() => (istObjekt(tourenPlan) ? tourenPlan : {}), [tourenPlan]);
  const listeBefunde = Array.isArray(befunde) ? befunde : [];
  const kannTourenSchreiben = schreibrecht?.touren === true;
  const kannPlanSchreiben = schreibrecht?.tourenPlan === true || kannTourenSchreiben;

  const { istJeTour, tagesEintraege } = useMemo(() => {
    const suffix = `|${tag}`;
    /** @type {Map<string, Set<string>>} */
    const zaehl = new Map();
    /** @type {{ personId: string, wert: any }[]} */
    const eintraege = [];
    for (const [k, v] of Object.entries(planObj)) {
      if (!k.endsWith(suffix)) continue;
      const personId = k.slice(0, -suffix.length);
      eintraege.push({ personId, wert: v });
      const ids = typeof v === "string"
        ? [v]
        : (Array.isArray(v) ? v.map((a) => a && a.tour).filter(Boolean) : []);
      for (const tid of ids) {
        let s = zaehl.get(tid);
        if (!s) {
          s = new Set();
          zaehl.set(tid, s);
        }
        s.add(personId);
      }
    }
    return { istJeTour: zaehl, tagesEintraege: eintraege };
  }, [planObj, tag]);

  const speichere = async (pfadKoerper, erfolgsText, cb, cbWert) => {
    setLaedt(true);
    setFehler("");
    setStatus("");
    try {
      if (typeof cb === "function") {
        await cb(cbWert);
      } else if (typeof fetch === "function") {
        const res = await fetch("/api/tourenplan", {
          method: "POST",
          headers: sitzungsKopf(),
          body: JSON.stringify({ ...pfadKoerper, tag }),
        });
        const daten = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFehler(daten.fehler || "Speichern fehlgeschlagen.");
          return false;
        }
      } else {
        setFehler("Speicherweg ist derzeit nicht verfügbar.");
        return false;
      }
      setStatus(erfolgsText);
      return true;
    } catch {
      setFehler("Verbindung fehlgeschlagen. Bitte noch einmal versuchen.");
      return false;
    } finally {
      setLaedt(false);
    }
  };

  const tourAbsenden = async (e) => {
    e.preventDefault();
    const neueTour = {
      id: tourForm.id.trim(),
      name: tourForm.name.trim(),
      gebiet: tourForm.gebiet.trim(),
      zeitfenster: { von: tourForm.von.trim(), bis: tourForm.bis.trim() },
      fahrzeitpufferMinuten: Number(tourForm.fahrzeitpufferMinuten),
      sollbesetzung: Number(tourForm.sollbesetzung),
      pflichtqualifikationen: tourForm.pflichtqualifikationen
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    };
    const neuListe = [...listeTouren.filter((t) => t.id !== neueTour.id), neueTour];
    const grund = pruefeTouren(neuListe);
    if (grund) {
      setFehler(grund);
      setStatus("");
      return;
    }
    const ok = await speichere({ touren: neuListe }, "Tour gespeichert.", onSpeichernTouren, neuListe);
    if (ok) setTourForm(LEERES_TOUR_FORM);
  };

  const planAbsenden = async (e) => {
    e.preventDefault();
    const pid = planForm.personId.trim();
    const key = `${pid}|${tag}`;
    const hatAbschnitt = planForm.abschnittVon.trim() || planForm.abschnittBis.trim();
    const wert = hatAbschnitt
      ? [{ tour: planForm.tour, von: planForm.abschnittVon.trim(), bis: planForm.abschnittBis.trim() }]
      : planForm.tour;
    const neuPlan = { ...planObj, [key]: wert };
    const bekannt = new Set(listeTouren.map((t) => t.id));
    const grund = pruefeTourenPlan(neuPlan, planObj, bekannt);
    if (grund) {
      setFehler(grund);
      setStatus("");
      return;
    }
    const ok = await speichere({ tourenPlan: neuPlan }, "Einteilung gespeichert.", onSpeichernPlan, neuPlan);
    if (ok) setPlanForm(LEERES_PLAN_FORM);
  };

  return (
    <section
      className="c15f-karte"
      aria-labelledby={`touren-titel-${uid}`}
      style={{ display: "grid", gap: "var(--v4-abstand-4)", padding: "var(--v4-abstand-4)", maxWidth: "100%", minWidth: 0, boxSizing: "border-box" }}
    >
      <header style={{ display: "grid", gap: "var(--v4-abstand-2)" }}>
        <h2 id={`touren-titel-${uid}`} style={{ margin: 0 }}>Tourenplan ({tag})</h2>
        <div className="c15f-karte c15f-hinweis-kompakt">
          <div className="c15f-hinweis-zeile">
            <div className="c15f-hinweis-titel">Datenschutz-Hinweis: keine Patienten-Klardaten</div>
            <details className="c15f-hinweis-details">
              <summary>Hinweise</summary>
              <div className="c15f-hinweis-text">
                <p style={{ margin: 0 }}>
                  Im Tourenplan werden ausschließlich Touren, Versorgungsgebiete, Zeitfenster,
                  Fahrzeitpuffer, Sollbesetzung und Pflichtqualifikationen gespeichert — keine
                  Patientennamen, Adressen oder medizinische Angaben. Alle Befunde sind vorläufige Hinweise
                  und sperren nie.
                </p>
              </div>
            </details>
          </div>
        </div>
      </header>

      <section aria-label="Tourenübersicht" style={{ display: "grid", gap: "var(--v4-abstand-3)" }}>
        <h3 style={{ margin: 0, fontSize: "var(--v4-schrift-text)" }}>Touren ({listeTouren.length})</h3>
        {!listeTouren.length ? (
          <p style={{ margin: 0 }}>Noch keine Touren angelegt.</p>
        ) : (
          <div style={RASTER_STIL}>
            {listeTouren.map((t) => (
              <TourKachel key={t.id} tour={t} ist={istJeTour.get(t.id)?.size || 0} tag={tag} />
            ))}
          </div>
        )}
      </section>

      <section aria-label="Tageseinteilung" style={{ display: "grid", gap: "var(--v4-abstand-2)" }}>
        <h3 style={{ margin: 0, fontSize: "var(--v4-schrift-text)" }}>Einteilungen am {tag}</h3>
        {!tagesEintraege.length ? (
          <p style={{ margin: 0 }}>Keine Einteilungen für diesen Tag.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: "var(--v4-abstand-4)", display: "grid", gap: "var(--v4-abstand-2)" }}>
            {tagesEintraege.map(({ personId, wert }) => (
              <li key={personId} style={{ overflowWrap: "anywhere" }}>
                <strong>{personId}</strong>:{" "}
                {typeof wert === "string"
                  ? wert
                  : Array.isArray(wert)
                    ? wert.map((a) => `${a.tour} (${a.von}–${a.bis})`).join(", ")
                    : "unbekannt"}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Hinweise zur Tourenprüfung" style={{ display: "grid", gap: "var(--v4-abstand-2)" }}>
        <h3 style={{ margin: 0, fontSize: "var(--v4-schrift-text)" }}>Hinweise ({listeBefunde.length})</h3>
        {!listeBefunde.length ? (
          <p style={{ margin: 0 }}>Keine Hinweise für diesen Tag.</p>
        ) : (
          <ul role="list" style={{ margin: 0, paddingLeft: "var(--v4-abstand-4)", display: "grid", gap: "var(--v4-abstand-2)" }}>
            {listeBefunde.map((b, i) => (
              <li key={`${b.regelId || "hinweis"}-${i}`} style={{ overflowWrap: "anywhere" }}>
                <strong>{b.regelId}</strong> (Hinweis, vorläufig): {b.text}
              </li>
            ))}
          </ul>
        )}
      </section>

      {fehler && (
        <p role="alert" style={{ margin: 0, padding: "var(--v4-abstand-2) var(--v4-abstand-3)", border: "1px solid var(--v4-steuer)", borderRadius: "var(--v4-r-klein)" }}>
          {fehler}
        </p>
      )}
      {status && (
        <p role="status" aria-live="polite" style={{ margin: 0 }}>
          {status}
        </p>
      )}

      {kannTourenSchreiben && (
        <section className="c15f-einlass" aria-label="Tour anlegen oder aktualisieren">
          <form onSubmit={tourAbsenden} style={{ display: "grid", gap: "var(--v4-abstand-3)", padding: "var(--v4-abstand-3)" }}>
            <h3 style={{ margin: 0, fontSize: "var(--v4-schrift-text)" }}>Tour anlegen oder aktualisieren</h3>
            <div style={RASTER_STIL}>
              <div style={FELD_STIL}>
                <label htmlFor={`tour-id-${uid}`}>Tour-ID</label>
                <input
                  id={`tour-id-${uid}`}
                  aria-label="Tour-ID"
                  type="text"
                  required
                  maxLength={TOUREN_GRENZEN.idMax}
                  value={tourForm.id}
                  onChange={(e) => setTourForm({ ...tourForm, id: e.target.value })}
                  style={EINGABE_STIL}
                  placeholder="z. B. frueh-nord"
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`tour-name-${uid}`}>Name</label>
                <input
                  id={`tour-name-${uid}`}
                  aria-label="Name"
                  type="text"
                  required
                  maxLength={TOUREN_GRENZEN.textMax}
                  value={tourForm.name}
                  onChange={(e) => setTourForm({ ...tourForm, name: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`tour-gebiet-${uid}`}>Versorgungsgebiet</label>
                <input
                  id={`tour-gebiet-${uid}`}
                  aria-label="Versorgungsgebiet"
                  type="text"
                  required
                  maxLength={TOUREN_GRENZEN.textMax}
                  value={tourForm.gebiet}
                  onChange={(e) => setTourForm({ ...tourForm, gebiet: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`tour-von-${uid}`}>Beginn (HH:MM)</label>
                <input
                  id={`tour-von-${uid}`}
                  aria-label="Beginn (HH:MM)"
                  type="time"
                  required
                  value={tourForm.von}
                  onChange={(e) => setTourForm({ ...tourForm, von: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`tour-bis-${uid}`}>Ende (HH:MM)</label>
                <input
                  id={`tour-bis-${uid}`}
                  aria-label="Ende (HH:MM)"
                  type="time"
                  required
                  value={tourForm.bis}
                  onChange={(e) => setTourForm({ ...tourForm, bis: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`tour-puffer-${uid}`}>Fahrzeitpuffer (Min., 0–{TOUREN_GRENZEN.pufferMax})</label>
                <input
                  id={`tour-puffer-${uid}`}
                  aria-label={`Fahrzeitpuffer (Min., 0–${TOUREN_GRENZEN.pufferMax})`}
                  type="number"
                  min={0}
                  max={TOUREN_GRENZEN.pufferMax}
                  step={1}
                  required
                  value={tourForm.fahrzeitpufferMinuten}
                  onChange={(e) => setTourForm({ ...tourForm, fahrzeitpufferMinuten: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`tour-soll-${uid}`}>Sollbesetzung (min. 1)</label>
                <input
                  id={`tour-soll-${uid}`}
                  aria-label="Sollbesetzung (min. 1)"
                  type="number"
                  min={1}
                  max={TOUREN_GRENZEN.sollMax}
                  step={1}
                  required
                  value={tourForm.sollbesetzung}
                  onChange={(e) => setTourForm({ ...tourForm, sollbesetzung: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`tour-qual-${uid}`}>Pflichtqualifikationen (Komma-getrennt)</label>
                <input
                  id={`tour-qual-${uid}`}
                  aria-label="Pflichtqualifikationen (Komma-getrennt)"
                  type="text"
                  value={tourForm.pflichtqualifikationen}
                  onChange={(e) => setTourForm({ ...tourForm, pflichtqualifikationen: e.target.value })}
                  style={EINGABE_STIL}
                  placeholder="fachkraft, fuehrerschein_b"
                />
              </div>
            </div>
            <button type="submit" disabled={laedt} style={KNOPF_STIL}>
              Tour speichern
            </button>
          </form>
        </section>
      )}

      {kannPlanSchreiben && listeTouren.length > 0 && (
        <section className="c15f-einlass" aria-label="Einteilung erfassen">
          <form onSubmit={planAbsenden} style={{ display: "grid", gap: "var(--v4-abstand-3)", padding: "var(--v4-abstand-3)" }}>
            <h3 style={{ margin: 0, fontSize: "var(--v4-schrift-text)" }}>Einteilung am {tag} speichern</h3>
            <div style={RASTER_STIL}>
              <div style={FELD_STIL}>
                <label htmlFor={`plan-person-${uid}`}>Person-ID</label>
                <input
                  id={`plan-person-${uid}`}
                  aria-label="Person-ID"
                  type="text"
                  required
                  maxLength={TOUREN_GRENZEN.idMax}
                  value={planForm.personId}
                  onChange={(e) => setPlanForm({ ...planForm, personId: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`plan-tour-${uid}`}>Tour</label>
                <select
                  id={`plan-tour-${uid}`}
                  aria-label="Tour"
                  required
                  value={planForm.tour}
                  onChange={(e) => setPlanForm({ ...planForm, tour: e.target.value })}
                  style={EINGABE_STIL}
                >
                  <option value="">Bitte wählen …</option>
                  {listeTouren.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({t.id})</option>
                  ))}
                </select>
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`plan-von-${uid}`}>Abschnitt von (optional, HH:MM)</label>
                <input
                  id={`plan-von-${uid}`}
                  aria-label="Abschnitt von (optional, HH:MM)"
                  type="time"
                  value={planForm.abschnittVon}
                  onChange={(e) => setPlanForm({ ...planForm, abschnittVon: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`plan-bis-${uid}`}>Abschnitt bis (optional, HH:MM)</label>
                <input
                  id={`plan-bis-${uid}`}
                  aria-label="Abschnitt bis (optional, HH:MM)"
                  type="time"
                  value={planForm.abschnittBis}
                  onChange={(e) => setPlanForm({ ...planForm, abschnittBis: e.target.value })}
                  style={EINGABE_STIL}
                />
              </div>
            </div>
            <button type="submit" disabled={laedt} style={KNOPF_STIL}>
              Einteilung speichern
            </button>
          </form>
        </section>
      )}
    </section>
  );
}

export default TourenplanAnsicht;
