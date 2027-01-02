/* ==========================================================================
   W68 — QA-TESTAUSGANG-KARTE (Crystal 1.5, 0 Farbliterale)

   Eigenständige Karte für isolierte QA-Installationen (CENTRIC_QA_MODUS=1).
   Prüft vor jedem Abruf das serverseitig gesetzte Flag `qaTestausgang`
   (aus GET /api/bestand, src/lib/auswertung-schalter.js) bzw. die Prop `aktiv`:
   - Fehlt die Freigabe (Produktion, Demo, Nicht-Betreiber), feuert die Karte
     keinen Request und rendert exakt null (0 × 404/403).
   - Bei aktiver Freigabe ruft sie beim Mount GET /api/qa/testausgang auf:
     - Bei 404 oder 403 rendert die Komponente exakt null.
     - Bei 200 zeigt sie Filter (alle, mail, rechnung, zahlung, benachrichtigung),
       abgefangene Test-Ereignisse und Aktionen (Aktualisieren, Test-Eintrag erzeugen,
       Testausgang leeren).
   ========================================================================== */

import { useCallback, useEffect, useState } from "react";
import { C } from "../farben.js";
import { Card, CardHead, Pill, Btn, Leer } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { sitzungsKopf } from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { mitFrischemBetreiberFaktor } from "../lib/betreiber-faktor-prompt.js";
import "../crystal15/betreiber-mobil.css";

export const QA_FILTER_OPTIONEN = Object.freeze(["alle", "mail", "rechnung", "zahlung", "benachrichtigung"]);

const ART_TON = {
  mail: "accent",
  rechnung: "warn",
  zahlung: "ok",
  benachrichtigung: "violet",
};

function authKopf() {
  return sitzungsKopf();
}

/** Reiner API-Helfer: 404/403 liefern { sichtbar: false, eintraege: [] }. */
export async function qaTestausgangLaden({ art = "alle", fetchImpl = fetch, headers = authKopf() } = {}) {
  const qs = art && art !== "alle" ? `?art=${encodeURIComponent(art)}` : "";
  const res = await fetchImpl(`/api/qa/testausgang${qs}`, { method: "GET", headers });
  if (res.status === 404 || res.status === 403) {
    return { sichtbar: false, status: res.status, eintraege: [], maxEintraege: 0 };
  }
  const daten = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(daten.fehler || `Fehler ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return {
    sichtbar: true,
    status: res.status,
    maxEintraege: Number(daten.maxEintraege || 200),
    eintraege: Array.isArray(daten.eintraege) ? daten.eintraege : [],
  };
}

export async function qaTestausgangErzeugen({ art = "mail", zweifaktor = undefined, fetchImpl = fetch, headers = authKopf() } = {}) {
  const zielArt = art && art !== "alle" ? art : "mail";
  const res = await fetchImpl("/api/qa/testausgang/test-eintrag", {
    method: "POST",
    headers,
    body: JSON.stringify({
      art: zielArt,
      betreff: `QA-Test (${zielArt})`,
      empfaenger: "qa-test@example.invalid",
      hinweis: "Manuell im isolierten QA-Testausgang erzeugt.",
      ...(zweifaktor ? { zweifaktor } : {}),
    }),
  });
  const daten = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(daten.fehler || `Fehler ${res.status}`);
    err.status = res.status;
    if (daten && daten.zweifaktor) err.zweifaktor = daten.zweifaktor;
    throw err;
  }
  return daten;
}

export async function qaTestausgangLeeren({ zweifaktor = undefined, fetchImpl = fetch, headers = authKopf() } = {}) {
  const res = await fetchImpl("/api/qa/testausgang/leeren", {
    method: "POST",
    headers,
    body: JSON.stringify({ ...(zweifaktor ? { zweifaktor } : {}) }),
  });
  const daten = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(daten.fehler || `Fehler ${res.status}`);
    err.status = res.status;
    if (daten && daten.zweifaktor) err.zweifaktor = daten.zweifaktor;
    throw err;
  }
  return daten;
}

function zeitAnzeige(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Berlin" });
  } catch {
    return String(iso);
  }
}

export function QaTestausgangKarte({ fetchImpl = fetch, initialState = null, aktiv = undefined }) {
  const freigeschaltet = initialState !== null
    ? !!initialState.sichtbar
    : (aktiv !== undefined ? aktiv === true : auswertungAn("qaTestausgang"));
  const [sichtbar, setSichtbar] = useState(initialState ? !!initialState.sichtbar : null);
  const [filter, setFilter] = useState((initialState && initialState.filter) || "alle");
  const [eintraege, setEintraege] = useState((initialState && initialState.eintraege) || []);
  const [maxEintraege, setMaxEintraege] = useState((initialState && initialState.maxEintraege) || 200);
  const [laedt, setLaedt] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [fehler, setFehler] = useState(null);

  const laden = useCallback(async (zielFilter = filter) => {
    setLaedt(true);
    setFehler(null);
    try {
      const res = await qaTestausgangLaden({ art: zielFilter, fetchImpl });
      setSichtbar(res.sichtbar);
      setEintraege(res.eintraege);
      if (res.maxEintraege) setMaxEintraege(res.maxEintraege);
    } catch (e) {
      setSichtbar(true);
      setFehler(e.message || "QA-Testausgang konnte nicht geladen werden.");
    } finally {
      setLaedt(false);
    }
  }, [fetchImpl, filter]);

  useEffect(() => {
    if (initialState !== null || !freigeschaltet) return;
    laden(filter);
  }, [freigeschaltet]); // eslint-disable-line react-hooks/exhaustive-deps

  /* In Produktion (ohne Server-Flag, 404/403) oder solange nicht freigeschaltet: exakt null. */
  if (!freigeschaltet || sichtbar !== true) return null;

  const filterWechseln = (neu) => {
    setFilter(neu);
    setMeldung(null);
    laden(neu);
  };

  const testErzeugen = async () => {
    setLaedt(true);
    setFehler(null);
    setMeldung(null);
    try {
      await mitFrischemBetreiberFaktor(
        (zweifaktor) => qaTestausgangErzeugen({ art: filter, zweifaktor, fetchImpl }),
        { aktion: "Das Erzeugen eines QA-Test-Eintrags" },
      );
      setMeldung("Test-Eintrag erzeugt (kein realer Versand).");
      await laden(filter);
    } catch (e) {
      setFehler(e.message || "Test-Eintrag konnte nicht erzeugt werden.");
      setLaedt(false);
    }
  };

  const leeren = async () => {
    setLaedt(true);
    setFehler(null);
    setMeldung(null);
    try {
      const erg = await mitFrischemBetreiberFaktor(
        (zweifaktor) => qaTestausgangLeeren({ zweifaktor, fetchImpl }),
        { aktion: "Das Leeren des QA-Testausgangs" },
      );
      setMeldung(`Testausgang geleert (${Number(erg.entfernt || 0)} entfernt).`);
      await laden(filter);
    } catch (e) {
      setFehler(e.message || "Testausgang konnte nicht geleert werden.");
      setLaedt(false);
    }
  };

  return (
    <Card className="c15-qa-karte">
      <CardHead right={<Pill size="sm" tone="warn">{eintraege.length} / {maxEintraege}</Pill>}>
        QA-Testausgang
      </CardHead>

      <div style={{ padding: "14px 20px", display: "grid", gap: 12 }}>
        <div
          role="status"
          style={{
            padding: "10px 14px",
            borderRadius: "var(--v4-r-mittel)",
            border: "1px solid var(--c15-licht)",
            borderLeft: "3px solid var(--v4-warn)",
            background: C.warnLight,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          Isolierter QA-Testausgang — kein realer Versand
        </div>

        {fehler && (
          <div
            role="alert"
            style={{
              padding: "10px 14px",
              borderRadius: "var(--v4-r-mittel)",
              border: "1px solid var(--c15-licht)",
              borderLeft: "3px solid var(--v4-danger)",
              background: C.dangerLight,
              color: C.danger,
              fontSize: 13,
            }}
          >
            {fehler}
          </div>
        )}
        {meldung && (
          <div
            role="status"
            aria-live="polite"
            style={{
              padding: "10px 14px",
              borderRadius: "var(--v4-r-mittel)",
              border: "1px solid var(--c15-licht)",
              borderLeft: "3px solid var(--v4-ok)",
              background: C.okLight,
              color: C.ok,
              fontSize: 13,
            }}
          >
            {meldung}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div role="group" aria-label="Ereignisart filtern" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {QA_FILTER_OPTIONEN.map((opt) => (
              <Btn
                key={opt}
                size="sm"
                kind={filter === opt ? "primary" : "plain"}
                aria-pressed={filter === opt}
                disabled={laedt}
                onClick={() => filterWechseln(opt)}
              >
                {opt}
              </Btn>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn size="sm" disabled={laedt} onClick={() => laden(filter)}>Aktualisieren</Btn>
            <Btn size="sm" kind="primary" disabled={laedt} onClick={testErzeugen}>Test-Eintrag erzeugen</Btn>
            <Btn size="sm" disabled={laedt} onClick={leeren}>Testausgang leeren</Btn>
          </div>
        </div>
      </div>

      {eintraege.length === 0 ? (
        <Leer
          titel="Keine Test-Ereignisse vorhanden"
          text="Erzeugen Sie oben einen Test-Eintrag oder lösen Sie einen Ablauf im QA-System aus."
        />
      ) : (
        <Scrollbereich label="QA-Testausgang, abgefangene Test-Ereignisse">
          <table className="c15-qa-tabelle" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.lineSoft}`, textAlign: "left", color: C.dim }}>
                <th scope="col" style={{ padding: "10px 16px" }}>Zeitpunkt</th>
                <th scope="col" style={{ padding: "10px 10px" }}>Art</th>
                <th scope="col" style={{ padding: "10px 10px" }}>Empfänger</th>
                <th scope="col" style={{ padding: "10px 10px" }}>Betreff</th>
                <th scope="col" style={{ padding: "10px 16px" }}>Raum</th>
              </tr>
            </thead>
            <tbody>
              {eintraege.map((e) => (
                <tr key={e.id} style={{ borderBottom: `1px solid ${C.lineSoft}` }}>
                  <td style={{ padding: "10px 16px", ...NUM }}>{zeitAnzeige(e.zeitpunkt)}</td>
                  <td style={{ padding: "10px 10px" }}>
                    <Pill size="sm" tone={ART_TON[e.art] || "neutral"}>{e.art}</Pill>
                  </td>
                  <td style={{ padding: "10px 10px", color: C.dim }}>{e.empfaenger || "—"}</td>
                  <td style={{ padding: "10px 10px", fontWeight: 550 }}>{e.betreff || "—"}</td>
                  <td style={{ padding: "10px 16px", ...NUM }}>{e.raum || "global"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scrollbereich>
      )}
    </Card>
  );
}
