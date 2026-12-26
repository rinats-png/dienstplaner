/* ==========================================================================
   LAGERWELLEN — Crystal-1.5-Oberfläche (Branchenpaket logistik)

   Zeigt Lagerbereiche, Rampen-/Tore-Kapazität, Verladewellen (Soll/Ist,
   Spitzenlast, Nachweise wie Flurförderzeug, ADR Gefahrgut, Ladungssicherung)
   und vorläufige Hinweise (sperrt nie). Bei Schreibrecht stehen barrierefreie
   Formulare zum Anlegen von Bereichen/Wellen und zur Welleneinteilung bereit.

   Gestaltung: ausschließlich Crystal-1.5-Komponenten und var(--v4-*) /
   var(--c15-*)-Tokens, null Farb-Literale, responsiv von 360 px bis Desktop.
   ========================================================================== */
import { useId, useState } from "react";
import { Glas, Titel, Zahl, Knopf } from "../crystal15/Glas.jsx";
import { lagerwellenLage, LAGERWELLEN_STANDARD_NACHWEISE } from "../../server/lib/modul-lagerwellen.mjs";
import { sitzungsKopf } from "../speicher.js";

const NACHWEIS_OPTIONEN = Object.entries(LAGERWELLEN_STANDARD_NACHWEISE);

const kachelStil = {
  padding: "var(--v4-abstand-4)",
  minWidth: 0,
  maxWidth: "100%",
  overflowWrap: "anywhere",
};

const gridKennzahlenStil = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))",
  gap: "var(--v4-abstand-3)",
  marginTop: "var(--v4-abstand-3)",
};

const gridBereicheStil = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
  gap: "var(--v4-abstand-4)",
};

const feldStil = {
  width: "100%",
  minHeight: "var(--v4-ziel)",
  padding: "0 var(--v4-abstand-3)",
  border: "1px solid var(--v4-steuer)",
  borderRadius: "var(--v4-r-mittel)",
  background: "var(--v4-flaeche)",
  color: "var(--v4-text)",
  fontFamily: "var(--v4-schrift)",
  fontSize: "var(--v4-schrift-text)",
  boxSizing: "border-box",
  minWidth: 0,
};

const badgeStil = (art) => ({
  display: "inline-flex",
  alignItems: "center",
  padding: "2px var(--v4-abstand-2)",
  borderRadius: "var(--v4-r-pille)",
  fontSize: "var(--v4-schrift-klein)",
  fontWeight: 600,
  background: art === "ok"
    ? "var(--v4-ok-light)"
    : art === "danger"
      ? "var(--v4-danger-light)"
      : art === "warn"
        ? "var(--v4-warn-light)"
        : "var(--v4-info-light)",
  color: art === "ok"
    ? "var(--v4-ok)"
    : art === "danger"
      ? "var(--v4-danger)"
      : art === "warn"
        ? "var(--v4-warn)"
        : "var(--v4-info)",
  border: "1px solid var(--v4-line-soft)",
});

const nachweisName = (id) => LAGERWELLEN_STANDARD_NACHWEISE[id] || id;

/**
 * @param {{
 *   m: any,
 *   tag: string,
 *   lage?: any,
 *   befunde?: any[],
 *   darfBearbeiten?: boolean,
 *   darfBereiche?: boolean,
 *   darfPlan?: boolean,
 *   onSpeichern?: (delta: Record<string, any>) => Promise<any> | any,
 *   module?: readonly any[],
 * }} props
 */
export function LagerwellenAnsicht({
  m,
  tag,
  lage: lageProp,
  befunde: befundeProp,
  darfBearbeiten = false,
  darfBereiche,
  darfPlan,
  onSpeichern,
  module,
}) {
  const idPrefix = useId();
  const kannBereiche = darfBereiche === true || (darfBereiche === undefined && darfBearbeiten === true);
  const kannPlan = kannBereiche || darfPlan === true || (darfPlan === undefined && darfBearbeiten === true);

  const lage = lageProp || lagerwellenLage(m, tag, { heute: tag, module });
  const bereiche = Array.isArray(lage && lage.bereiche) ? lage.bereiche : [];
  const befunde = Array.isArray(befundeProp) ? befundeProp : (Array.isArray(lage && lage.befunde) ? lage.befunde : []);
  const bereicheRoh = Array.isArray(m && m.lagerbereiche) ? m.lagerbereiche : [];
  const gesamtWellen = bereiche.reduce((sum, b) => sum + (Array.isArray(b.wellen) ? b.wellen.length : 0), 0);
  const gesamtRampen = bereiche.reduce((sum, b) => sum + (Number.isInteger(b.rampen) ? b.rampen : 0), 0);

  const [bereichId, setBereichId] = useState("");
  const [bereichName, setBereichName] = useState("");
  const [rampen, setRampen] = useState("2");
  const [welleId, setWelleId] = useState("");
  const [welleName, setWelleName] = useState("");
  const [von, setVon] = useState("06:00");
  const [bis, setBis] = useState("10:00");
  const [soll, setSoll] = useState("2");
  const [spitzenlast, setSpitzenlast] = useState(false);
  const [gewaehlteNachweise, setGewaehlteNachweise] = useState([]);

  const [planPersonId, setPlanPersonId] = useState("");
  const [planZiel, setPlanZiel] = useState("");
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const alleWellenOptionen = bereicheRoh.flatMap((b) => (Array.isArray(b.wellen) ? b.wellen : []).map((w) => ({
    wert: `${b.id}|${w.id}`,
    text: `${b.name || b.id} — ${w.name || w.id} (${w.von}–${w.bis})`,
    bereich: b.id,
    welle: w.id,
  })));

  async function speichern(delta, erfolgText) {
    setLaeuft(true);
    setMeldung(null);
    try {
      if (typeof onSpeichern === "function") {
        await onSpeichern({ tag, ...delta });
      } else {
        const res = await fetch("/api/lagerwellen", {
          method: "POST",
          headers: sitzungsKopf(),
          body: JSON.stringify({ tag, ...delta }),
        });
        const daten = await res.json().catch(() => null);
        if (!res.ok) {
          setMeldung({ art: "fehler", text: (daten && daten.fehler) || "Speichern nicht möglich." });
          return;
        }
      }
      setMeldung({ art: "ok", text: erfolgText });
    } catch {
      setMeldung({ art: "fehler", text: "Speichern fehlgeschlagen. Bitte später erneut versuchen." });
    } finally {
      setLaeuft(false);
    }
  }

  function nachweisUmschalten(qid) {
    setGewaehlteNachweise((prev) => (prev.includes(qid) ? prev.filter((x) => x !== qid) : [...prev, qid]));
  }

  async function bereichAbsenden(e) {
    e.preventDefault();
    const bid = bereichId.trim();
    const bName = bereichName.trim();
    const wid = welleId.trim();
    const wName = welleName.trim();
    const rampenZahl = Number(rampen);
    const sollZahl = Number(soll);
    if (!bid || !bName || !wid || !wName || !Number.isInteger(rampenZahl) || !Number.isInteger(sollZahl)) {
      setMeldung({ art: "fehler", text: "Bitte alle Pflichtfelder für Lagerbereich und Verladewelle gültig ausfüllen." });
      return;
    }
    const neueWelle = {
      id: wid,
      name: wName,
      von,
      bis,
      soll: sollZahl,
      qualifikationen: gewaehlteNachweise,
      spitzenlast,
    };
    const altBereich = bereicheRoh.find((b) => b && b.id === bid) || null;
    const altWellen = altBereich && Array.isArray(altBereich.wellen) ? altBereich.wellen : [];
    const welleIdx = altWellen.findIndex((w) => w && w.id === wid);
    const nextWellen = welleIdx >= 0
      ? altWellen.map((w, i) => (i === welleIdx ? neueWelle : w))
      : [...altWellen, neueWelle];
    const neuBereich = {
      id: bid,
      name: bName,
      rampen: rampenZahl,
      nachweise: gewaehlteNachweise,
      wellen: nextWellen,
    };
    const bereichIdx = bereicheRoh.findIndex((b) => b && b.id === bid);
    const nextBereiche = bereichIdx >= 0
      ? bereicheRoh.map((b, i) => (i === bereichIdx ? neuBereich : b))
      : [...bereicheRoh, neuBereich];
    await speichern({ lagerbereiche: nextBereiche }, "Lagerbereich und Verladewelle gespeichert.");
  }

  async function zuordnungAbsenden(e) {
    e.preventDefault();
    const pid = planPersonId.trim();
    const wahl = alleWellenOptionen.find((x) => x.wert === planZiel) || alleWellenOptionen[0];
    if (!pid || !wahl) {
      setMeldung({ art: "fehler", text: "Bitte Personen-ID und Verladewelle angeben." });
      return;
    }
    const altPlan = m && m.wellenPlan && typeof m.wellenPlan === "object" ? m.wellenPlan : {};
    const nextPlan = { ...altPlan, [`${pid}|${tag}`]: { bereich: wahl.bereich, welle: wahl.welle } };
    await speichern({ wellenPlan: nextPlan }, "Welleneinteilung gespeichert.");
  }

  return (
    <section
      aria-label={`Lager- und Verladewellen am ${tag}`}
      style={{
        display: "grid",
        gap: "var(--v4-abstand-4)",
        maxWidth: "100%",
        minWidth: 0,
        fontFamily: "var(--v4-schrift)",
        color: "var(--v4-text)",
      }}
    >
      <Glas als="header" stufe="stark" schluessel="lagerwellen-kopf" style={kachelStil}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-2)", alignItems: "center", justifyContent: "space-between" }}>
          <Titel als="h2" style={{ margin: 0 }}>Lager- und Verladewellen</Titel>
          <span style={badgeStil("info")}>Vorläufig · Hinweis, sperrt nie</span>
        </div>
        <p style={{ margin: "var(--v4-abstand-2) 0 0", color: "var(--v4-dim)", fontSize: "var(--v4-schrift-text)" }}>
          Stichtag: <Zahl>{tag}</Zahl>
        </p>
        <div style={gridKennzahlenStil}>
          <div style={{ background: "var(--v4-flaeche-still)", border: "1px solid var(--v4-line-soft)", borderRadius: "var(--v4-r-klein)", padding: "var(--v4-abstand-3)" }}>
            <div style={{ fontSize: "var(--v4-schrift-klein)", color: "var(--v4-dim)" }}>Lagerbereiche</div>
            <Zahl style={{ fontSize: "var(--v4-schrift-titel)", fontWeight: 700 }}>{bereiche.length}</Zahl>
          </div>
          <div style={{ background: "var(--v4-flaeche-still)", border: "1px solid var(--v4-line-soft)", borderRadius: "var(--v4-r-klein)", padding: "var(--v4-abstand-3)" }}>
            <div style={{ fontSize: "var(--v4-schrift-klein)", color: "var(--v4-dim)" }}>Verladewellen</div>
            <Zahl style={{ fontSize: "var(--v4-schrift-titel)", fontWeight: 700 }}>{gesamtWellen}</Zahl>
          </div>
          <div style={{ background: "var(--v4-flaeche-still)", border: "1px solid var(--v4-line-soft)", borderRadius: "var(--v4-r-klein)", padding: "var(--v4-abstand-3)" }}>
            <div style={{ fontSize: "var(--v4-schrift-klein)", color: "var(--v4-dim)" }}>Rampen / Tore</div>
            <Zahl style={{ fontSize: "var(--v4-schrift-titel)", fontWeight: 700 }}>{gesamtRampen}</Zahl>
          </div>
          <div style={{ background: "var(--v4-flaeche-still)", border: "1px solid var(--v4-line-soft)", borderRadius: "var(--v4-r-klein)", padding: "var(--v4-abstand-3)" }}>
            <div style={{ fontSize: "var(--v4-schrift-klein)", color: "var(--v4-dim)" }}>Hinweise</div>
            <Zahl style={{ fontSize: "var(--v4-schrift-titel)", fontWeight: 700 }}>{befunde.length}</Zahl>
          </div>
        </div>
      </Glas>

      {meldung && (
        <div
          role={meldung.art === "fehler" ? "alert" : "status"}
          aria-live="polite"
          style={{
            padding: "var(--v4-abstand-3)",
            borderRadius: "var(--v4-r-klein)",
            border: "1px solid var(--v4-line)",
            background: meldung.art === "fehler" ? "var(--v4-danger-light)" : "var(--v4-ok-light)",
            color: meldung.art === "fehler" ? "var(--v4-danger)" : "var(--v4-ok)",
          }}
        >
          {meldung.text}
        </div>
      )}

      {!bereiche.length ? (
        <Glas stufe="stark" schluessel="lagerwellen-leer" style={kachelStil}>
          <p style={{ margin: 0, color: "var(--v4-dim)" }}>
            Noch keine Lagerbereiche oder Verladewellen hinterlegt.
          </p>
        </Glas>
      ) : (
        <div style={gridBereicheStil}>
          {bereiche.map((b) => (
            <Glas key={b.id} als="article" stufe="stark" schluessel={`lager-${b.id}`} style={kachelStil}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-2)", alignItems: "center", justifyContent: "space-between" }}>
                <Titel als="h3" style={{ margin: 0, fontSize: "var(--v4-schrift-gross)" }}>{b.name}</Titel>
                <span style={badgeStil(b.rampenUeberbelegt ? "danger" : "ok")}>
                  <Zahl>{b.maxParalleleWellen}</Zahl> / <Zahl>{b.rampen}</Zahl> Rampen
                </span>
              </div>
              {Array.isArray(b.nachweise) && b.nachweise.length > 0 && (
                <p style={{ margin: "var(--v4-abstand-2) 0 0", fontSize: "var(--v4-schrift-klein)", color: "var(--v4-dim)" }}>
                  Nachweise: {b.nachweise.map(nachweisName).join(", ")}
                </p>
              )}
              <div style={{ overflowX: "auto", marginTop: "var(--v4-abstand-3)" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 260 }}>
                  <caption style={{ textAlign: "left", paddingBottom: "var(--v4-abstand-2)", fontSize: "var(--v4-schrift-klein)", color: "var(--v4-dim)" }}>
                    Verladewellen in {b.name}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" style={{ textAlign: "left", padding: "var(--v4-abstand-2) var(--v4-abstand-1)" }}>Welle</th>
                      <th scope="col" style={{ textAlign: "left", padding: "var(--v4-abstand-2) var(--v4-abstand-1)" }}>Zeit</th>
                      <th scope="col" style={{ textAlign: "left", padding: "var(--v4-abstand-2) var(--v4-abstand-1)" }}>Besetzung</th>
                      <th scope="col" style={{ textAlign: "left", padding: "var(--v4-abstand-2) var(--v4-abstand-1)" }}>Nachweise</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Array.isArray(b.wellen) ? b.wellen : []).map((w) => {
                      const qualStatus = w.qualFehlt > 0
                        ? { art: "danger", text: `${w.qualFehlt} fehlt` }
                        : w.qualUnbekannt > 0
                          ? { art: "warn", text: "nicht bewertbar" }
                          : (Array.isArray(w.nachweiseGesamt) && w.nachweiseGesamt.length > 0)
                            ? (w.istAnzahl > 0 ? { art: "ok", text: "ok" } : { art: "info", text: "offen" })
                            : { art: "info", text: "keine" };
                      return (
                        <tr key={w.id}>
                          <td style={{ padding: "var(--v4-abstand-2) var(--v4-abstand-1)" }}>
                            <span>{w.name}</span>
                            {w.spitzenlast && (
                              <span style={{ ...badgeStil("warn"), marginLeft: "var(--v4-abstand-1)" }}>Spitzenlast</span>
                            )}
                          </td>
                          <td style={{ padding: "var(--v4-abstand-2) var(--v4-abstand-1)" }}>
                            <Zahl>{w.von}–{w.bis}</Zahl>
                          </td>
                          <td style={{ padding: "var(--v4-abstand-2) var(--v4-abstand-1)" }}>
                            <span style={badgeStil(w.fehlt > 0 ? "warn" : "ok")}>
                              <Zahl>{w.istAnzahl}</Zahl> / <Zahl>{w.soll}</Zahl>
                            </span>
                          </td>
                          <td style={{ padding: "var(--v4-abstand-2) var(--v4-abstand-1)" }}>
                            <span style={badgeStil(qualStatus.art)}>{qualStatus.text}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Glas>
          ))}
        </div>
      )}

      <Glas als="section" stufe="stark" schluessel="lagerwellen-befunde" aria-label="Hinweise zur Lagerwellenplanung" style={kachelStil}>
        <Titel als="h3" style={{ margin: 0, fontSize: "var(--v4-schrift-gross)" }}>
          Hinweise (<Zahl>{befunde.length}</Zahl>)
        </Titel>
        {!befunde.length ? (
          <p style={{ margin: "var(--v4-abstand-2) 0 0", color: "var(--v4-dim)" }}>
            Keine offenen Hinweise für den {tag}.
          </p>
        ) : (
          <ul style={{ margin: "var(--v4-abstand-3) 0 0", paddingLeft: "var(--v4-abstand-4)", display: "grid", gap: "var(--v4-abstand-2)" }}>
            {befunde.map((f, idx) => (
              <li key={`${f.regelId || "befund"}-${idx}`} style={{ overflowWrap: "anywhere" }}>
                <span style={badgeStil(f.offen ? "warn" : "info")}>{f.regelId || "branche"}</span>{" "}
                <span>{f.text}</span>{" "}
                <span style={{ color: "var(--v4-dim)", fontSize: "var(--v4-schrift-klein)" }}>
                  ({f.quelle || "Vorgabe des Betriebs (vorläufig)"} · sperrt nie)
                </span>
              </li>
            ))}
          </ul>
        )}
      </Glas>

      {kannBereiche && (
        <Glas als="section" stufe="stark" schluessel="lagerwellen-form-bereich" aria-label="Lagerbereich anlegen" style={kachelStil}>
          <Titel als="h3" style={{ margin: 0, fontSize: "var(--v4-schrift-gross)" }}>Lagerbereich und Verladewelle pflegen</Titel>
          <form onSubmit={bereichAbsenden} style={{ display: "grid", gap: "var(--v4-abstand-3)", marginTop: "var(--v4-abstand-3)" }}>
            <div style={gridBereicheStil}>
              <label htmlFor={`${idPrefix}-bid`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Bereich-ID</span>
                <input id={`${idPrefix}-bid`} type="text" value={bereichId} onChange={(e) => setBereichId(e.target.value)} required maxLength={60} style={feldStil} />
              </label>
              <label htmlFor={`${idPrefix}-bname`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Bereichsname</span>
                <input id={`${idPrefix}-bname`} type="text" value={bereichName} onChange={(e) => setBereichName(e.target.value)} required maxLength={120} style={feldStil} />
              </label>
              <label htmlFor={`${idPrefix}-rampen`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Rampen / Tore (0–500)</span>
                <input id={`${idPrefix}-rampen`} type="number" min={0} max={500} step={1} value={rampen} onChange={(e) => setRampen(e.target.value)} required style={feldStil} />
              </label>
              <label htmlFor={`${idPrefix}-wid`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Welle-ID</span>
                <input id={`${idPrefix}-wid`} type="text" value={welleId} onChange={(e) => setWelleId(e.target.value)} required maxLength={60} style={feldStil} />
              </label>
              <label htmlFor={`${idPrefix}-wname`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Wellenname</span>
                <input id={`${idPrefix}-wname`} type="text" value={welleName} onChange={(e) => setWelleName(e.target.value)} required maxLength={120} style={feldStil} />
              </label>
              <label htmlFor={`${idPrefix}-soll`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Sollbesetzung</span>
                <input id={`${idPrefix}-soll`} type="number" min={1} max={200} step={1} value={soll} onChange={(e) => setSoll(e.target.value)} required style={feldStil} />
              </label>
              <label htmlFor={`${idPrefix}-von`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Von (HH:MM)</span>
                <input id={`${idPrefix}-von`} type="time" value={von} onChange={(e) => setVon(e.target.value)} required style={feldStil} />
              </label>
              <label htmlFor={`${idPrefix}-bis`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Bis (HH:MM)</span>
                <input id={`${idPrefix}-bis`} type="time" value={bis} onChange={(e) => setBis(e.target.value)} required style={feldStil} />
              </label>
            </div>
            <fieldset style={{ border: "1px solid var(--v4-line-soft)", borderRadius: "var(--v4-r-klein)", padding: "var(--v4-abstand-3)" }}>
              <legend>Erforderliche Nachweise</legend>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-3)" }}>
                {NACHWEIS_OPTIONEN.map(([qid, label]) => (
                  <label key={qid} htmlFor={`${idPrefix}-nw-${qid}`} style={{ display: "inline-flex", alignItems: "center", gap: "var(--v4-abstand-2)", minHeight: "var(--v4-ziel)" }}>
                    <input
                      id={`${idPrefix}-nw-${qid}`}
                      type="checkbox"
                      checked={gewaehlteNachweise.includes(qid)}
                      onChange={() => nachweisUmschalten(qid)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label htmlFor={`${idPrefix}-spitze`} style={{ display: "inline-flex", alignItems: "center", gap: "var(--v4-abstand-2)", minHeight: "var(--v4-ziel)" }}>
              <input id={`${idPrefix}-spitze`} type="checkbox" checked={spitzenlast} onChange={(e) => setSpitzenlast(e.target.checked)} />
              <span>Als Spitzenlast-Welle markieren</span>
            </label>
            <div>
              <Knopf type="submit" disabled={laeuft} style={{ minHeight: "var(--v4-ziel)" }}>
                {laeuft ? "Speichert …" : "Lagerbereich speichern"}
              </Knopf>
            </div>
          </form>
        </Glas>
      )}

      {kannPlan && alleWellenOptionen.length > 0 && (
        <Glas als="section" stufe="stark" schluessel="lagerwellen-form-plan" aria-label="Person zu Verladewelle einteilen" style={kachelStil}>
          <Titel als="h3" style={{ margin: 0, fontSize: "var(--v4-schrift-gross)" }}>Welleneinteilung für {tag}</Titel>
          <form onSubmit={zuordnungAbsenden} style={{ display: "grid", gap: "var(--v4-abstand-3)", marginTop: "var(--v4-abstand-3)" }}>
            <div style={gridBereicheStil}>
              <label htmlFor={`${idPrefix}-pid`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Personen-ID</span>
                <input id={`${idPrefix}-pid`} type="text" value={planPersonId} onChange={(e) => setPlanPersonId(e.target.value)} required maxLength={60} style={feldStil} />
              </label>
              <label htmlFor={`${idPrefix}-ziel`} style={{ display: "grid", gap: "var(--v4-abstand-1)" }}>
                <span>Verladewelle</span>
                <select id={`${idPrefix}-ziel`} value={planZiel || alleWellenOptionen[0].wert} onChange={(e) => setPlanZiel(e.target.value)} style={feldStil}>
                  {alleWellenOptionen.map((o) => (
                    <option key={o.wert} value={o.wert}>{o.text}</option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <Knopf type="submit" disabled={laeuft} style={{ minHeight: "var(--v4-ziel)" }}>
                {laeuft ? "Speichert …" : "Einteilung speichern"}
              </Knopf>
            </div>
          </form>
        </Glas>
      )}
    </section>
  );
}
