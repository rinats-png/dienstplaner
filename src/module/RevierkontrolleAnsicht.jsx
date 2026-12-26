/* ==========================================================================
   REVIERKONTROLLE — Crystal-1.5-Ansicht (Track C, BE-12 P0.2)

   Responsiv (Desktop, Tablet, Smartphone ab 360 px), barrierefrei,
   ausschließlich Crystal-1.5-Klassen und Tokens (var(--v4-…), var(--c15-…)),
   0 Hex-Literale, 0 feste Breiten.

   Zeigt:
     - Pflichthinweise zu Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) und
       BewachV-Aufbewahrungsschutz (T-08)
     - Kennzahlen (Reviere, Pflicht-Kontrollpunkte, vorläufige Hinweise)
     - Karten je Revier (Werk/Tor, Kontrollintervall, Sollbesetzung,
       Kontrollpunkte, Qualifikationen inkl. § 34a-Einzelfallhinweis)
     - Vorläufige Hinweise (sperren nie)
     - Formular zum Anlegen eines Reviers nur bei Schreibrecht
   ========================================================================== */
import { useState, useId } from "react";
import { Glas, Knopf, Titel, Zahl } from "../crystal15/Glas.jsx";
import {
  REVIERKONTROLLE_GRENZEN,
  REVIERKONTROLLE_MODULE_LISTE,
  REVIERKONTROLLE_STANDARD_QUALIFIKATIONEN,
  BEWACHV_FRIST_HINWEIS,
  pruefeReviere,
  revierkontrolleAktiv,
  revierkontrolleBefunde,
  revierIdsVon,
} from "../../server/lib/modul-revierkontrolle.mjs";
import { sitzungsKopf } from "../speicher.js";

const QUAL_LABEL = Object.freeze({
  sachkunde_34a: "Sachkunde § 34a GewO (Einzelfallprüfung)",
  brandschutzhelfer: "Brandschutzhelfer",
  werkschutz_ihk: "Werkschutz (IHK)",
  ersthelfer: "Ersthelfer",
});

const MITBESTIMMUNG_KURZ = "Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG): Das Modul wirkt erst nach dokumentierter Bestätigung "
  + "durch die Leitung. Die Bestätigung ersetzt keine Betriebsvereinbarung.";

const GRID_KARTE = {
  display: "grid",
  gap: "var(--v4-abstand-3)",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
  minWidth: 0,
  maxWidth: "100%",
};

const FELD_STIL = {
  display: "grid",
  gap: "var(--v4-abstand-2)",
  minWidth: 0,
  maxWidth: "100%",
};

const EINGABE_STIL = {
  width: "100%",
  maxWidth: "100%",
  minWidth: 0,
  minHeight: "var(--v4-ziel)",
  padding: "0 var(--v4-abstand-3)",
  border: "1px solid var(--v4-steuer)",
  borderRadius: "var(--v4-r-mittel)",
  background: "var(--v4-flaeche)",
  color: "var(--v4-text)",
  boxSizing: "border-box",
  fontFamily: "inherit",
  fontSize: "var(--v4-schrift-text)",
};

const HINWEIS_BOX = {
  border: "1px solid var(--v4-line)",
  borderRadius: "var(--v4-r-klein)",
  background: "var(--v4-flaeche-still)",
  padding: "var(--v4-abstand-3)",
  overflowWrap: "anywhere",
};

const REVIER_KARTE = {
  padding: "var(--v4-abstand-4)",
  display: "grid",
  gap: "var(--v4-abstand-2)",
  overflowWrap: "anywhere",
};

/**
 * @param {{
 *   m: any,
 *   datum: string,
 *   kannSchreiben?: boolean,
 *   kannPlanSchreiben?: boolean,
 *   aufSpeichern?: ((reviere: any[]) => Promise<void> | void) | null,
 *   aufSpeichernPlan?: ((revierPlan: Record<string, any>) => Promise<void> | void) | null,
 *   zugriff?: string,
 *   kontrollgaenge?: any[] | null,
 *   module?: readonly any[],
 * }} props
 */
export function RevierkontrolleAnsicht({
  m,
  datum,
  kannSchreiben = false,
  kannPlanSchreiben = kannSchreiben,
  aufSpeichern = null,
  aufSpeichernPlan = null,
  zugriff = "voll",
  kontrollgaenge = null,
  module = REVIERKONTROLLE_MODULE_LISTE,
}) {
  const formId = useId();
  const personen = Array.isArray(m && m.personen) ? m.personen.filter((p) => p && p.id !== undefined && p.id !== null) : [];
  const [revierId, setRevierId] = useState("");
  const [bezeichnung, setBezeichnung] = useState("");
  const [intervall, setIntervall] = useState("60");
  const [soll, setSoll] = useState("1");
  const [kpId, setKpId] = useState("");
  const [kpBezeichnung, setKpBezeichnung] = useState("");
  const [kpPflicht, setKpPflicht] = useState(true);
  const [quals, setQuals] = useState(/** @type {string[]} */ ([]));
  const [fehler, setFehler] = useState("");
  const [meldung, setMeldung] = useState("");
  const [speichert, setSpeichert] = useState(false);
  const [planPersonId, setPlanPersonId] = useState("");
  const [planRevierId, setPlanRevierId] = useState("");
  const [planFehler, setPlanFehler] = useState("");
  const [planMeldung, setPlanMeldung] = useState("");
  const [planSpeichert, setPlanSpeichert] = useState(false);

  const aktiv = revierkontrolleAktiv(m, module);
  const reviere = Array.isArray(m && m.reviere) ? m.reviere : [];
  const plan = m && typeof m.revierPlan === "object" && m.revierPlan && !Array.isArray(m.revierPlan) ? m.revierPlan : {};
  const befunde = aktiv && zugriff === "voll"
    ? revierkontrolleBefunde(m, datum, { module, kontrollgaenge })
    : [];

  const anzahlPflichtpunkte = reviere.reduce(
    (summe, r) => summe + (Array.isArray(r.kontrollpunkte) ? r.kontrollpunkte.filter((kp) => kp && kp.pflicht === true).length : 0),
    0,
  );

  const zaehleBesetzung = (rid) => {
    const suffix = `|${datum}`;
    let count = 0;
    for (const [k, v] of Object.entries(plan)) {
      if (k.endsWith(suffix) && revierIdsVon(v).includes(rid)) count += 1;
    }
    return count;
  };

  const qualUmschalten = (qid) => {
    setQuals((alt) => (alt.includes(qid) ? alt.filter((x) => x !== qid) : [...alt, qid]));
  };

  const absenden = async (ev) => {
    ev.preventDefault();
    setFehler("");
    setMeldung("");
    const neuRevier = {
      id: revierId.trim(),
      bezeichnung: bezeichnung.trim(),
      kontrollintervallMinuten: Number(intervall),
      sollbesetzung: Number(soll),
      kontrollpunkte: kpId.trim() && kpBezeichnung.trim()
        ? [{ id: kpId.trim(), bezeichnung: kpBezeichnung.trim(), pflicht: kpPflicht }]
        : [],
      qualifikationen: quals,
    };
    const next = [...reviere, neuRevier];
    const pruefFehler = pruefeReviere(next);
    if (pruefFehler) {
      setFehler(pruefFehler);
      return;
    }
    if (typeof aufSpeichern !== "function") {
      setFehler("Speicherweg ist derzeit nicht verbunden.");
      return;
    }
    setSpeichert(true);
    try {
      await aufSpeichern(next);
      setMeldung("Revier wurde gespeichert.");
      setRevierId("");
      setBezeichnung("");
      setIntervall("60");
      setSoll("1");
      setKpId("");
      setKpBezeichnung("");
      setKpPflicht(true);
      setQuals([]);
    } catch (e) {
      setFehler((e && typeof e.message === "string" && e.message) || "Das Revier konnte nicht gespeichert werden.");
    } finally {
      setSpeichert(false);
    }
  };

  const planAbsenden = async (ev) => {
    ev.preventDefault();
    setPlanFehler("");
    setPlanMeldung("");
    const pid = planPersonId.trim();
    const rid = planRevierId.trim();
    if (!pid || !rid) {
      setPlanFehler("Bitte Person und Revier auswählen.");
      return;
    }
    const naechsterPlan = { ...plan, [`${pid}|${datum}`]: rid };
    setPlanSpeichert(true);
    try {
      if (typeof aufSpeichernPlan === "function") {
        await aufSpeichernPlan(naechsterPlan);
      } else if (typeof fetch === "function") {
        const res = await fetch("/api/revierkontrolle", {
          method: "POST",
          headers: sitzungsKopf(),
          body: JSON.stringify({ revierPlan: naechsterPlan, tag: datum }),
        });
        const daten = await res.json().catch(() => null);
        if (!res.ok) {
          setPlanFehler((daten && typeof daten.fehler === "string" && daten.fehler) || "Die Revier-Zuordnung konnte nicht gespeichert werden.");
          return;
        }
      } else {
        setPlanFehler("Speicherweg ist derzeit nicht verfügbar.");
        return;
      }
      setPlanMeldung("Revier-Zuordnung wurde gespeichert.");
    } catch (e) {
      setPlanFehler((e && typeof e.message === "string" && e.message) || "Die Revier-Zuordnung konnte nicht gespeichert werden.");
    } finally {
      setPlanSpeichert(false);
    }
  };

  return (
    <section
      aria-label={`Revierkontrolle am ${datum}`}
      style={{ display: "grid", gap: "var(--v4-abstand-4)", maxWidth: "100%", minWidth: 0 }}
    >
      <Glas als="header" stufe="stark" schluessel="revierkontrolle-kopf" style={{ padding: "var(--v4-abstand-4)", display: "grid", gap: "var(--v4-abstand-2)" }}>
        <Titel als="h2" style={{ margin: 0 }}>Revierkontrolle &amp; Werkschutz</Titel>
        <p style={{ margin: 0 }}>
          Stichtag: <strong>{datum}</strong>{" · "}
          Status: <strong>{aktiv ? "Aktiv (Mitbestimmung bestätigt)" : "Inaktiv — Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) oder Buchung offen"}</strong>
        </p>
        <div role="note" style={HINWEIS_BOX}>
          <p style={{ margin: 0 }}>{MITBESTIMMUNG_KURZ}</p>
          <p style={{ margin: "var(--v4-abstand-2) 0 0" }}>{BEWACHV_FRIST_HINWEIS}</p>
        </div>
      </Glas>

      <div style={GRID_KARTE} aria-label="Kennzahlen der Revierkontrolle">
        <Glas stufe="normal" schluessel="revierkontrolle-kpi-reviere" style={{ padding: "var(--v4-abstand-3)", display: "grid", gap: "var(--v4-abstand-2)" }}>
          <span>Reviere</span>
          <Zahl style={{ fontSize: "1.5rem", fontWeight: 700 }}>{reviere.length}</Zahl>
        </Glas>
        <Glas stufe="normal" schluessel="revierkontrolle-kpi-kp" style={{ padding: "var(--v4-abstand-3)", display: "grid", gap: "var(--v4-abstand-2)" }}>
          <span>Pflicht-Kontrollpunkte</span>
          <Zahl style={{ fontSize: "1.5rem", fontWeight: 700 }}>{anzahlPflichtpunkte}</Zahl>
        </Glas>
        <Glas stufe="normal" schluessel="revierkontrolle-kpi-hinweise" style={{ padding: "var(--v4-abstand-3)", display: "grid", gap: "var(--v4-abstand-2)" }}>
          <span>Vorläufige Hinweise</span>
          <Zahl style={{ fontSize: "1.5rem", fontWeight: 700 }}>{befunde.length}</Zahl>
        </Glas>
      </div>

      {!aktiv && (
        <Glas stufe="stark" schluessel="revierkontrolle-gesperrt" role="status" style={{ padding: "var(--v4-abstand-4)" }}>
          <p style={{ margin: 0 }}>
            Die Revierkontrolle ist für diesen Betrieb derzeit nicht aktiv (Paket „werk_objektschutz“, Einschalten und bestätigte Mitbestimmungsgrundlage erforderlich).
          </p>
        </Glas>
      )}

      {!reviere.length ? (
        <p style={{ margin: 0 }}>Noch keine Reviere erfasst.</p>
      ) : (
        <div style={GRID_KARTE} aria-label="Erfasste Reviere">
          {reviere.map((r) => (
            <Glas
              key={r.id}
              als="article"
              stufe="normal"
              schluessel={`revier-${r.id}`}
              style={REVIER_KARTE}
            >
              <h3 style={{ margin: 0 }}>{r.bezeichnung}</h3>
              <p style={{ margin: 0 }}>
                Kennung: <code>{r.id}</code>
                {r.objektId ? <>{" · "}Objekt: <code>{r.objektId}</code></> : null}
              </p>
              <p style={{ margin: 0 }}>
                Intervall: <Zahl>{r.kontrollintervallMinuten}</Zahl> Min.{" · "}
                Besetzung heute: <Zahl>{zaehleBesetzung(r.id)}</Zahl> von <Zahl>{r.sollbesetzung}</Zahl>
              </p>
              {Array.isArray(r.kontrollpunkte) && r.kontrollpunkte.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: "var(--v4-abstand-4)" }} aria-label={`Kontrollpunkte für ${r.bezeichnung}`}>
                  {r.kontrollpunkte.map((kp) => (
                    <li key={kp.id}>
                      {kp.bezeichnung} ({kp.pflicht ? "Pflicht" : "Optional"})
                    </li>
                  ))}
                </ul>
              )}
              {Array.isArray(r.qualifikationen) && r.qualifikationen.length > 0 && (
                <p style={{ margin: 0 }}>
                  Qualifikationen: {r.qualifikationen.map((q) => QUAL_LABEL[q] || q).join(", ")}
                </p>
              )}
            </Glas>
          ))}
        </div>
      )}

      {aktiv && zugriff === "voll" && (
        <Glas als="section" stufe="stark" schluessel="revierkontrolle-befunde" aria-label="Vorläufige Hinweise" style={{ padding: "var(--v4-abstand-4)", display: "grid", gap: "var(--v4-abstand-2)" }}>
          <h3 style={{ margin: 0 }}>Vorläufige Hinweise (sperren nie)</h3>
          {!befunde.length ? (
            <p style={{ margin: 0 }}>Keine offenen Hinweise für diesen Tag.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: "var(--v4-abstand-4)" }}>
              {befunde.map((b, idx) => (
                <li key={`${b.regelId}-${idx}`}>
                  <strong>{b.regelId}:</strong> {b.text}
                </li>
              ))}
            </ul>
          )}
        </Glas>
      )}

      {kannSchreiben && (
        <Glas
          als="form"
          stufe="stark"
          schluessel="revierkontrolle-formular"
          aria-label="Revier anlegen"
          onSubmit={absenden}
          style={{ padding: "var(--v4-abstand-4)", display: "grid", gap: "var(--v4-abstand-3)" }}
        >
          <h3 style={{ margin: 0 }}>Neues Revier anlegen</h3>
          <div style={GRID_KARTE}>
            <div style={FELD_STIL}>
              <label htmlFor={`${formId}-id`}>Revier-Kennung</label>
              <input
                id={`${formId}-id`}
                aria-label="Revier-Kennung"
                type="text"
                required
                maxLength={REVIERKONTROLLE_GRENZEN.idMax}
                value={revierId}
                onChange={(e) => setRevierId(e.target.value)}
                style={EINGABE_STIL}
              />
            </div>
            <div style={FELD_STIL}>
              <label htmlFor={`${formId}-bez`}>Werk-/Tor-Bezeichnung</label>
              <input
                id={`${formId}-bez`}
                aria-label="Werk-/Tor-Bezeichnung"
                type="text"
                required
                maxLength={REVIERKONTROLLE_GRENZEN.textMax}
                value={bezeichnung}
                onChange={(e) => setBezeichnung(e.target.value)}
                style={EINGABE_STIL}
              />
            </div>
            <div style={FELD_STIL}>
              <label htmlFor={`${formId}-iv`}>Kontrollintervall (15–1440 Min.)</label>
              <input
                id={`${formId}-iv`}
                aria-label="Kontrollintervall (15–1440 Min.)"
                type="number"
                required
                min={REVIERKONTROLLE_GRENZEN.intervallMin}
                max={REVIERKONTROLLE_GRENZEN.intervallMax}
                step={1}
                value={intervall}
                onChange={(e) => setIntervall(e.target.value)}
                style={EINGABE_STIL}
              />
            </div>
            <div style={FELD_STIL}>
              <label htmlFor={`${formId}-soll`}>Sollbesetzung (mind. 1)</label>
              <input
                id={`${formId}-soll`}
                aria-label="Sollbesetzung (mind. 1)"
                type="number"
                required
                min={REVIERKONTROLLE_GRENZEN.sollMin}
                max={REVIERKONTROLLE_GRENZEN.sollMax}
                step={1}
                value={soll}
                onChange={(e) => setSoll(e.target.value)}
                style={EINGABE_STIL}
              />
            </div>
          </div>

          <fieldset style={{ border: "1px solid var(--v4-line)", borderRadius: "var(--v4-r-klein)", padding: "var(--v4-abstand-3)", display: "grid", gap: "var(--v4-abstand-2)", margin: 0 }}>
            <legend>Erster Kontrollpunkt (optional)</legend>
            <div style={GRID_KARTE}>
              <div style={FELD_STIL}>
                <label htmlFor={`${formId}-kpid`}>Kontrollpunkt-Kennung</label>
                <input
                  id={`${formId}-kpid`}
                  aria-label="Kontrollpunkt-Kennung"
                  type="text"
                  maxLength={REVIERKONTROLLE_GRENZEN.idMax}
                  value={kpId}
                  onChange={(e) => setKpId(e.target.value)}
                  style={EINGABE_STIL}
                />
              </div>
              <div style={FELD_STIL}>
                <label htmlFor={`${formId}-kpbez`}>Bezeichnung</label>
                <input
                  id={`${formId}-kpbez`}
                  aria-label="Bezeichnung"
                  type="text"
                  maxLength={REVIERKONTROLLE_GRENZEN.textMax}
                  value={kpBezeichnung}
                  onChange={(e) => setKpBezeichnung(e.target.value)}
                  style={EINGABE_STIL}
                />
              </div>
            </div>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "var(--v4-abstand-2)" }}>
              <input
                type="checkbox"
                checked={kpPflicht}
                onChange={(e) => setKpPflicht(e.target.checked)}
              />
              Pflicht-Kontrollpunkt
            </label>
          </fieldset>

          <fieldset style={{ border: "1px solid var(--v4-line)", borderRadius: "var(--v4-r-klein)", padding: "var(--v4-abstand-3)", display: "grid", gap: "var(--v4-abstand-2)", margin: 0 }}>
            <legend>Qualifikationen (Hinweis zur Einzelfallprüfung)</legend>
            <div style={GRID_KARTE}>
              {REVIERKONTROLLE_STANDARD_QUALIFIKATIONEN.map((qid) => (
                <label key={qid} style={{ display: "inline-flex", alignItems: "center", gap: "var(--v4-abstand-2)" }}>
                  <input
                    type="checkbox"
                    checked={quals.includes(qid)}
                    onChange={() => qualUmschalten(qid)}
                  />
                  {QUAL_LABEL[qid] || qid}
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <Knopf type="submit" disabled={speichert || !aktiv}>
              {speichert ? "Wird gespeichert …" : "Revier speichern"}
            </Knopf>
          </div>

          {fehler ? <p role="alert" style={{ margin: 0 }}>{fehler}</p> : null}
          {meldung ? <p role="status" aria-live="polite" style={{ margin: 0 }}>{meldung}</p> : null}
        </Glas>
      )}

      {kannPlanSchreiben && reviere.length > 0 && personen.length > 0 && (
        <Glas als="form" stufe="normal" schluessel="revierkontrolle-plan-form" onSubmit={planAbsenden} style={REVIER_KARTE} aria-label="Revier-Zuordnung am Stichtag">
          <h3 style={null}>Revier-Zuordnung am Stichtag</h3>
          <div style={GRID_KARTE}>
            <div style={FELD_STIL}>
              <label htmlFor={`${formId}-plan-person`}>Person</label>
              <select
                id={`${formId}-plan-person`} aria-label="Person"
                value={planPersonId}
                onChange={(e) => setPlanPersonId(e.target.value)}
                required
                style={EINGABE_STIL}
              >
                <option value="">Bitte wählen …</option>
                {personen.map((p) => (
                  <option key={String(p.id)} value={String(p.id)}>
                    {[p.vorname, p.nachname].filter(Boolean).join(" ") || String(p.id)}
                  </option>
                ))}
              </select>
            </div>
            <div style={FELD_STIL}>
              <label htmlFor={`${formId}-plan-revier`}>Revier</label>
              <select
                id={`${formId}-plan-revier`} aria-label="Revier"
                value={planRevierId}
                onChange={(e) => setPlanRevierId(e.target.value)}
                required
                style={EINGABE_STIL}
              >
                <option value="">Bitte wählen …</option>
                {reviere.map((r) => (
                  <option key={String(r.id)} value={String(r.id)}>{r.bezeichnung || String(r.id)}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Knopf type="submit" disabled={planSpeichert || !aktiv}>
              {planSpeichert ? "Wird gespeichert …" : "Zuordnung speichern"}
            </Knopf>
          </div>
          {planFehler ? <p role="alert">{planFehler}</p> : null}
          {planMeldung ? <p role="status" aria-live="polite">{planMeldung}</p> : null}
        </Glas>
      )}
    </section>
  );
}
