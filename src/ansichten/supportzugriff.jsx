/* ==========================================================================
   § 19 — KUNDEN-TRANSPARENZ: ZEITBEGRENZTER SUPPORT-LESEZUGRIFF
   Crystal 1.5 konform (0 Hex-Farben, 0 Inline-Radius-Literale).

   Funktionen für die Kunden-Leitung:
   - Übersicht über aktive und vergangene Support-Freigaben
   - Erteilen einer zeitbegrenzten Nur-Lesen-Freigabe (Positivliste + 2FA)
   - Sofortiger Widerruf jederzeit möglich
   - Vollständiges, unveränderliches Zugriffs-Audit-Protokoll
   ========================================================================== */

import { useCallback, useEffect, useRef, useState } from "react";
import { C } from "../farben.js";
import {
  Abschnitt,
  Btn,
  Card,
  CardHead,
  Feldfehler,
  Field,
  Filterleiste,
  H1,
  Inp,
  Kpi,
  KpiRow,
  Laden,
  Leer,
  Pill,
  Sel,
} from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";

const UMFAENGE = [
  { id: "konfiguration", label: "Konfiguration", beschreibung: "Betriebseinstellungen, Tarifstand und aktive Modulschalter (ohne Geheimnisse)." },
  { id: "planstruktur", label: "Planstruktur", beschreibung: "Einheiten, Standorte, Dienstarten und Schichtmodelle (ohne Personendaten)." },
  { id: "protokoll_meta", label: "Protokoll-Metadaten", beschreibung: "Zeitstempel, Ereignisart und Bereich (ohne Freitexte oder Personen)." },
];

const DAUER_OPTIONEN = [
  { wert: "30", label: "30 Minuten" },
  { wert: "60", label: "1 Stunde" },
  { wert: "240", label: "4 Stunden (Standard)" },
  { wert: "480", label: "8 Stunden" },
  { wert: "1440", label: "24 Stunden (Maximum)" },
  { wert: "individuell", label: "Individuell" },
];

const STATUS_META = {
  aktiv: { label: "Aktiv (nur lesend)", ton: "ok" },
  widerrufen: { label: "Widerrufen", ton: "danger" },
  abgelaufen: { label: "Abgelaufen", ton: "warn" },
  entzogen: { label: "Automatisch entzogen", ton: "danger" },
};

const EREIGNIS_LABEL = {
  erteilt: "Freigabe erteilt",
  zugriff: "Lesezugriff erfolgt",
  abgewiesen: "Zugriff abgewiesen",
  widerrufen: "Freigabe widerrufen",
  abgelaufen: "Frist abgelaufen",
  entzogen: "Automatisch entzogen",
};

function zeitFormat(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
  } catch {
    return String(iso);
  }
}

async function standardAbruf(pfad, init = {}) {
  const headers = sitzungsKopf(init.headers || null);
  if (!init.body && headers["content-type"] && !(init.headers && init.headers["content-type"])) {
    delete headers["content-type"];
  }
  const antwort = await fetch(pfad, { ...init, headers });
  let daten = {};
  try {
    daten = await antwort.json();
  } catch {
    daten = {};
  }
  if (!antwort.ok || daten.ok === false) {
    throw new Error(daten.fehler || `Anfrage fehlgeschlagen (${antwort.status}).`);
  }
  return daten;
}

export function Supportzugriff({ apiAufruf = standardAbruf, eingebettet = false, demo = false, sitz = null }) {
  const istDemo = demo === true || !!(sitz && sitz.demo === true)
    || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const sitzZweifaktor = sitz && typeof sitz.zweifaktor === "boolean" ? sitz.zweifaktor : null;
  const zugangZweifaktor = (() => {
    const z = typeof zugangsdaten === "function" ? zugangsdaten() : null;
    return z && typeof z.zweifaktor === "boolean" ? z.zweifaktor : null;
  })();
  const ohneZweifaktor = !istDemo && (sitzZweifaktor === false || (sitzZweifaktor === null && zugangZweifaktor === false));
  const [grants, setGrants] = useState([]);
  const [audit, setAudit] = useState([]);
  const [laedt, setLaedt] = useState(!istDemo && !ohneZweifaktor);
  const [aktionLaeuft, setAktionLaeuft] = useState(false);
  const [fehler, setFehler] = useState("");
  const [meldung, setMeldung] = useState("");

  const [supportfallId, setSupportfallId] = useState("");
  const [berechtigung, setBerechtigung] = useState("");
  const [zweck, setZweck] = useState("");
  const [umfang, setUmfang] = useState(["konfiguration"]);
  const [dauerMinuten, setDauerMinuten] = useState("240");
  const [eigeneDauer, setEigeneDauer] = useState("");
  const [zweifaktor, setZweifaktor] = useState("");
  const [formFehler, setFormFehler] = useState("");

  const laden = useCallback(async () => {
    if (istDemo || ohneZweifaktor) {
      setGrants([]);
      setAudit([]);
      setFehler("");
      setLaedt(false);
      return;
    }
    setLaedt(true);
    setFehler("");
    try {
      const res = await apiAufruf("/api/support-freigabe", { method: "GET" });
      setGrants(Array.isArray(res.grants) ? res.grants : []);
      setAudit(Array.isArray(res.audit) ? res.audit : []);
    } catch (e) {
      setFehler(String((e && e.message) || e));
    } finally {
      setLaedt(false);
    }
  }, [apiAufruf, istDemo, ohneZweifaktor]);

  useEffect(() => {
    laden();
  }, [laden]);

  const bereichUmschalten = (id) => {
    setUmfang((alt) => (alt.includes(id) ? alt.filter((x) => x !== id) : [...alt, id]));
  };

  const erstellen = async () => {
    if (istDemo || ohneZweifaktor) return;
    setFormFehler("");
    setMeldung("");
    if (supportfallId.trim().length < 3) {
      setFormFehler("Bitte eine gültige Supportfall-ID angeben.");
      return;
    }
    if (berechtigung.trim().length < 4) {
      setFormFehler("Bitte die konkrete Support-/Betreiberkennung angeben.");
      return;
    }
    if (zweck.trim().length < 10) {
      setFormFehler("Bitte den Zweck konkret beschreiben (ohne Gesundheitsdaten).");
      return;
    }
    const minuten = Number(dauerMinuten === "individuell" ? eigeneDauer : dauerMinuten);
    if (!Number.isInteger(minuten) || minuten < 1 || minuten > 1440) {
      setFormFehler("Bitte geben Sie eine ganze Zahl zwischen 1 und 1440 Minuten ein.");
      return;
    }
    if (!umfang.length) {
      setFormFehler("Bitte mindestens einen erlaubten Bereich auswählen.");
      return;
    }
    if (!/^\d{6}$/.test(zweifaktor.replace(/\s+/g, ""))) {
      setFormFehler("Bitte den aktuellen 6-stelligen Code aus der Authenticator-App eingeben.");
      return;
    }
    setAktionLaeuft(true);
    try {
      await apiAufruf("/api/support-freigabe", {
        method: "POST",
        body: JSON.stringify({
          supportfallId: supportfallId.trim(),
          berechtigung: berechtigung.trim(),
          zweck: zweck.trim(),
          umfang,
          dauerMinuten: minuten,
          zweifaktor: zweifaktor.replace(/\s+/g, ""),
        }),
      });
      setSupportfallId("");
      setBerechtigung("");
      setZweck("");
      setZweifaktor("");
      setMeldung("Support-Lesezugriff wurde zeitbegrenzt freigegeben und protokolliert.");
      await laden();
    } catch (e) {
      setFormFehler(String((e && e.message) || e));
    } finally {
      setAktionLaeuft(false);
    }
  };

  const widerrufen = async (grantId) => {
    if (istDemo || ohneZweifaktor) return;
    setFehler("");
    setMeldung("");
    setAktionLaeuft(true);
    try {
      await apiAufruf("/api/support-freigabe/widerrufen", {
        method: "POST",
        body: JSON.stringify({ grantId }),
      });
      setMeldung("Support-Freigabe wurde sofort widerrufen.");
      await laden();
    } catch (e) {
      setFehler(String((e && e.message) || e));
    } finally {
      setAktionLaeuft(false);
    }
  };

  const aktiveGrants = grants.filter((g) => g.status === "aktiv");
  const beendeteGrants = grants.filter((g) => g.status !== "aktiv");
  const leseZugriffe = audit.filter((a) => a.ereignis === "zugriff").length;

  if (istDemo && eingebettet) return null;

  return (
    <section aria-label="Zeitbegrenzter Support-Lesezugriff">
      {eingebettet ? (
        <>
          <Abschnitt sub="Ohne Ihre ausdrückliche Freigabe hat der Support keinen Lesezugriff. Gesundheits-, Lohn- und Bankdaten sind technisch dauerhaft ausgeschlossen.">
            Support-Lesezugriff
          </Abschnitt>
          <Filterleiste
            rechts={
              <Btn kind="plain" size="sm" onClick={laden} disabled={laedt || aktionLaeuft || ohneZweifaktor}>
                Aktualisieren
              </Btn>
            }
          />
        </>
      ) : (
        <H1
          rubrik="Transparenz & Datenschutz (§ 19)"
          sub="Ohne Ihre ausdrückliche Freigabe hat der Support keinen Lesezugriff. Gesundheits-, Lohn- und Bankdaten sind technisch dauerhaft ausgeschlossen."
          right={
            <Btn kind="plain" size="sm" onClick={laden} disabled={laedt || aktionLaeuft || ohneZweifaktor}>
              Aktualisieren
            </Btn>
          }
        >
          Support-Lesezugriff
        </H1>
      )}

      {ohneZweifaktor ? (
        <Card still data-supportzugriff-2fa-hinweis="">
          <Leer
            symbol="shield-lock"
            titel="Zwei-Faktor-Anmeldung erforderlich"
            text="Für Support-Freigaben ist eine Anmeldung mit zweitem Faktor erforderlich. Bitte richten Sie die Zwei-Faktor-Anmeldung in Ihrem Konto ein und melden Sie sich anschließend erneut an, um Support-Freigaben einzusehen oder zu verwalten."
          />
        </Card>
      ) : (
        <>
          <KpiRow min={180}>
        <Kpi label="Aktive Freigaben" value={aktiveGrants.length} tone={aktiveGrants.length ? "ok" : "text"} />
        <Kpi label="Vergangene / widerrufene" value={beendeteGrants.length} />
        <Kpi label="Protokollierte Lesezugriffe" value={leseZugriffe} tone={leseZugriffe ? "accent" : "text"} />
      </KpiRow>

      {fehler && (
        <div role="alert" style={{ marginTop: 16 }}>
          <Feldfehler text={fehler} />
        </div>
      )}
      {meldung && (
        <Card still style={{ marginTop: 16, padding: "12px 16px", borderLeft: `3px solid ${C.ok}` }}>
          <div role="status" style={{ fontSize: 13.5, color: C.text }}>{meldung}</div>
        </Card>
      )}

      <Abschnitt sub="Erfordert eine frische Anmeldung (max. 5 Minuten) und einen aktuellen 6-stelligen Code aus Ihrer Authenticator-App.">
        Neue Nur-Lesen-Freigabe erteilen
      </Abschnitt>
      <Card>
        <CardHead>Freigabe anlegen (streng nur lesend, max. 24 Stunden)</CardHead>
        <div style={{ padding: 20, display: "grid", gap: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
            <Field label="Supportfall-ID" hint="z. B. SUP-2026-0412 (ohne Personennamen)">
              <Inp value={supportfallId} onChange={(e) => setSupportfallId(e.target.value)} placeholder="SUP-2026-0001" />
            </Field>
            <Field label="Berechtigte Support-Kennung" hint="Exakte Kennung der freigegebenen Stelle (nie allgemein)">
              <Inp value={berechtigung} onChange={(e) => setBerechtigung(e.target.value)} placeholder="betreiber:…" />
            </Field>
            <Field label="Maximale Dauer">
              <Sel value={dauerMinuten} onChange={(e) => setDauerMinuten(e.target.value)}>
                {DAUER_OPTIONEN.map((o) => (
                  <option key={o.wert} value={o.wert}>{o.label}</option>
                ))}
              </Sel>
            </Field>
            {dauerMinuten === "individuell" && (
              <Field label="Dauer in Minuten" hint="1 bis 1440 Minuten">
                <Inp type="number" min={1} max={1440} step={1} inputMode="numeric"
                  value={eigeneDauer} onChange={(e) => setEigeneDauer(e.target.value)} />
              </Field>
            )}
          </div>

          <Field label="Zweck der Einsicht" hint="Keine Gesundheits-, Krankheits-, Lohn- oder Bankdaten eintragen.">
            <Inp value={zweck} onChange={(e) => setZweck(e.target.value)} placeholder="Prüfung der Schichtmodell-Konfiguration" />
          </Field>

          <fieldset style={{ border: `1px solid ${C.lineSoft}`, borderRadius: "var(--v4-r-mittel)", padding: 14, margin: 0 }}>
            <legend style={{ fontSize: 12.5, fontWeight: 600, color: C.dim, padding: "0 6px" }}>
              Erlaubte Bereiche (Positivliste)
            </legend>
            <div style={{ display: "grid", gap: 10 }}>
              {UMFAENGE.map((b) => (
                <label key={b.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={umfang.includes(b.id)}
                    onChange={() => bereichUmschalten(b.id)}
                    style={{ marginTop: 3 }}
                  />
                  <span>
                    <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, color: C.text }}>{b.label}</span>
                    <span style={{ display: "block", fontSize: 12, color: C.dim }}>{b.beschreibung}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
            <Field label="Bestätigungscode (2FA)" hint="6 Ziffern aus Ihrer Authenticator-App" style={{ minWidth: 220 }}>
              <Inp
                value={zweifaktor}
                onChange={(e) => setZweifaktor(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
              />
            </Field>
            <Btn kind="primary" onClick={erstellen} disabled={aktionLaeuft}>
              Zeitbegrenzte Freigabe erteilen
            </Btn>
          </div>
          {formFehler && <Feldfehler text={formFehler} />}
        </div>
      </Card>

      <Abschnitt sub="Sie können jede aktive Freigabe jederzeit mit sofortiger Wirkung widerrufen.">
        Aktive und vergangene Freigaben
      </Abschnitt>
      <Card>
        {laedt ? (
          <Laden text="Freigaben werden geladen …" zeilen={4} />
        ) : grants.length === 0 ? (
          <Leer
            titel="Keine Support-Freigaben vorhanden"
            text="Der Support hat aktuell keinen Zugriff auf die Daten Ihres Betriebs."
          />
        ) : (
          <div style={{ display: "grid" }}>
            {grants.map((g, idx) => {
              const meta = STATUS_META[g.status] || { label: g.status, ton: "neutral" };
              return (
                <div
                  key={g.id}
                  style={{
                    padding: "16px 20px",
                    borderTop: idx === 0 ? "none" : `1px solid ${C.lineSoft}`,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 16,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ minWidth: 240, flex: "1 1 320px", display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 14.5, color: C.text }}>{g.supportfallId}</strong>
                      <Pill ton={meta.ton}>{meta.label}</Pill>
                      <span style={{ fontSize: 12, color: C.dim, ...NUM }}>{g.zugriffsZaehler || 0} Abruf(e)</span>
                    </div>
                    <div style={{ fontSize: 13.5, color: C.text }}>{g.zweck}</div>
                    <div style={{ fontSize: 12, color: C.dim, display: "flex", gap: 12, flexWrap: "wrap" }}>
                      <span>Berechtigung: {g.berechtigung}</span>
                      {g.status === "aktiv" && (
                        <details style={{ flexBasis: "100%", overflowWrap: "anywhere" }}>
                          <summary>Angaben für den berechtigten Support</summary>
                          <p>Teilen Sie nur diese Angaben über den vereinbarten Supportkanal. Geben Sie weder Passwort noch Bestätigungscode weiter.</p>
                          <div>Datenraum: <code>{g.raum}</code></div>
                          <div>Betrieb: <code>{g.mandantId}</code></div>
                          <div>Freigabe: <code>{g.id}</code></div>
                        </details>
                      )}
                      <span>Gültig: {zeitFormat(g.beginnIso)} – {zeitFormat(g.ablaufIso)}</span>
                      {g.entzugGrund && <span>Grund: {g.entzugGrund}</span>}
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {(g.umfang || []).map((u) => (
                        <Pill key={u} ton="neutral">{u}</Pill>
                      ))}
                    </div>
                  </div>
                  {g.status === "aktiv" && (
                    <Btn kind="danger" size="sm" onClick={() => widerrufen(g.id)} disabled={aktionLaeuft}>
                      Sofort widerrufen
                    </Btn>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Abschnitt sub="Unveränderliches externes Protokoll aller Erteilungen, Lesezugriffe, Abläufe und Widerrufe.">
        Zugriffsprotokoll
      </Abschnitt>
      <Card>
        {laedt ? (
          <Laden text="Protokoll wird geladen …" zeilen={3} />
        ) : audit.length === 0 ? (
          <Leer titel="Keine Einträge im Zugriffsprotokoll" text="Bisher wurden keine Support-Freigaben oder Lesezugriffe protokolliert." />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${C.lineSoft}`, textAlign: "left", color: C.dim }}>
                  <th style={{ padding: "10px 14px" }}>Zeitpunkt</th>
                  <th style={{ padding: "10px 14px" }}>Ereignis</th>
                  <th style={{ padding: "10px 14px" }}>Supportfall</th>
                  <th style={{ padding: "10px 14px" }}>Umfang</th>
                  <th style={{ padding: "10px 14px" }}>Akteur</th>
                </tr>
              </thead>
              <tbody>
                {[...audit].reverse().map((e) => (
                  <tr key={`${e.nr}-${e.grantId}`} style={{ borderBottom: `1px solid ${C.lineSoft}` }}>
                    <td style={{ padding: "10px 14px", whiteSpace: "nowrap", ...NUM }}>{zeitFormat(e.zeit)}</td>
                    <td style={{ padding: "10px 14px" }}>{EREIGNIS_LABEL[e.ereignis] || e.ereignis}</td>
                    <td style={{ padding: "10px 14px" }}>{e.supportfallId || "—"}</td>
                    <td style={{ padding: "10px 14px" }}>{Array.isArray(e.umfang) && e.umfang.length ? e.umfang.join(", ") : "—"}</td>
                    <td style={{ padding: "10px 14px", color: C.dim }}>
                      {e.akteur ? `${e.akteur.art} (${e.akteur.kennung})` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
        </>
      )}
    </section>
  );
}

/** Ausgabe nur für die Bereiche der freigegebenen Projektion. */
function Supportdaten({ daten }) {
  const konfig = daten.konfiguration;
  const plan = daten.planstruktur;
  const meta = daten.protokoll_meta;
  return (
    <div style={{ overflowWrap: "anywhere" }}>
      {daten.umfang.includes("konfiguration") && konfig && (
        <section>
          <h3>Konfiguration</h3>
          <p>{[konfig.name, konfig.branche, konfig.bundesland, konfig.tarif, konfig.preisversion,
            konfig.aktiv ? "aktiv" : "inaktiv"].filter(Boolean).join(" · ")}</p>
          {[["Einstellungen", konfig.einstellungen], ["Module", konfig.aktiveModule]].map(([titel, werte]) => (
            <details key={titel}>
              <summary>{titel} ({Object.keys(werte).length})</summary>
              <ul>{Object.entries(werte).map(([name, wert]) => (
                <li key={name}>{name} · {typeof wert === "boolean" ? (wert ? "an" : "aus") : String(wert)}</li>
              ))}</ul>
            </details>
          ))}
        </section>
      )}
      {daten.umfang.includes("planstruktur") && plan && (
        <section>
          <h3>Planstruktur</h3>
          {[["Einheiten", plan.einheiten], ["Standorte", plan.standorte], ["Dienstarten", plan.dienstarten],
            ["Schichtmodelle", plan.schichtmodelle]].map(([titel, liste]) => (
            <details key={titel}>
              <summary>{titel} ({liste.length})</summary>
              <ul>{liste.map((e, i) => (
                <li key={i}>{[e.bezeichnung || e.name || e.id, e.typ, e.bundesland, e.zeitzone, e.kurz,
                  e.beginn && e.ende && `${e.beginn}–${e.ende}`, e.pauseMin != null && `${e.pauseMin} Min. Pause`,
                  e.aktiv === false && "inaktiv"].filter(Boolean).join(" · ")}</li>
              ))}</ul>
            </details>
          ))}
        </section>
      )}
      {daten.umfang.includes("protokoll_meta") && meta && (
        <details>
          <summary>Protokoll-Metadaten ({meta.eintraege.length} von {meta.gesamtEintraege})</summary>
          <ol>{meta.eintraege.map((e, i) => (
            <li key={i}>{[zeitFormat(e.zeit), e.art, e.bereich].filter(Boolean).join(" · ")}</li>
          ))}</ol>
        </details>
      )}
    </div>
  );
}

const SUPPORT_FELDER = { raum: "Datenraum", mandantId: "Betrieb", grantId: "Freigabe" };

export function Supporteinsicht({ zweifaktor }) {
  const [ziel, setZiel] = useState({ raum: "", mandantId: "", grantId: "" });
  const [kennung, setKennung] = useState("");
  const [sicht, setSicht] = useState(null);
  const [fehler, setFehler] = useState("");
  const [laedt, setLaedt] = useState(false);
  const anfrage = useRef(null);

  const schliessen = useCallback((grund = "") => {
    anfrage.current?.abort();
    anfrage.current = null;
    setLaedt(false);
    setSicht(null);
    setZiel({ raum: "", mandantId: "", grantId: "" });
    setKennung("");
    setFehler(grund);
  }, []);

  useEffect(() => {
    const ausblenden = () => schliessen();
    const sichtbarkeit = () => { if (document.hidden) ausblenden(); };
    window.addEventListener("pagehide", ausblenden);
    document.addEventListener("visibilitychange", sichtbarkeit);
    return () => {
      anfrage.current?.abort();
      window.removeEventListener("pagehide", ausblenden);
      document.removeEventListener("visibilitychange", sichtbarkeit);
    };
  }, [schliessen]);

  useEffect(() => {
    if (!sicht) return undefined;
    const controller = new AbortController();
    const ende = setTimeout(() => schliessen("Die Freigabe ist abgelaufen."), sicht.bis - Date.now());
    // Nur den Status nachfragen. Jeder Inhaltsabruf erzeugt eine Mitteilung an die Leitung.
    let timer;
    let frist;
    const stoppen = () => schliessen("Die Freigabe ist nicht mehr aktiv oder lässt sich nicht prüfen.");
    const pruefen = async () => {
      frist = setTimeout(stoppen, 5000);
      try {
        const res = await standardAbruf(`${sicht.pfad}&ansicht=status`, { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (res.aktiv !== true) stoppen();
        else timer = setTimeout(pruefen, 10000);
      } catch {
        if (!controller.signal.aborted) stoppen();
      } finally {
        clearTimeout(frist);
      }
    };
    timer = setTimeout(pruefen, 10000);
    return () => {
      controller.abort();
      clearTimeout(timer);
      clearTimeout(frist);
      clearTimeout(ende);
    };
  }, [sicht, schliessen]);

  const abrufen = async (nurKennung) => {
    if (!zweifaktor || anfrage.current) return;
    const controller = new AbortController();
    anfrage.current = controller;
    setFehler("");
    setLaedt(true);
    const pfad = "/api/support-einsicht?" + (nurKennung ? "ansicht=kennung" : new URLSearchParams(ziel).toString());
    try {
      const res = await standardAbruf(pfad, { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted || document.hidden) return;
      if (res.ok !== true) throw new Error("Die Antwort war unvollständig. Bitte versuchen Sie es erneut.");
      if (nurKennung) {
        setKennung(res.kennung);
        return;
      }
      const { grant, daten } = res;
      if (grant?.status !== "aktiv" || grant.id !== ziel.grantId || grant.raum !== ziel.raum ||
          grant.mandantId !== ziel.mandantId || daten?.mandantId !== ziel.mandantId ||
          daten.nurLesen !== true || !Array.isArray(daten.umfang) || !Number.isFinite(grant.ablaufMs) ||
          grant.ablaufMs <= Date.now()) {
        throw new Error("Die Freigabe ist abgelaufen oder passt nicht zum Betrieb.");
      }
      setSicht({ pfad, daten, bis: grant.ablaufMs, fall: grant.supportfallId });
    } catch (e) {
      if (!controller.signal.aborted) setFehler(e.message || "Bitte prüfen Sie die Angaben und versuchen Sie es erneut.");
    } finally {
      if (anfrage.current === controller) {
        anfrage.current = null;
        setLaedt(false);
      }
    }
  };

  return (
    <Card still style={{ padding: "var(--pad-x, 20px)" }}>
      <details onToggle={(e) => { if (!e.currentTarget.open) schliessen(); }}>
        <summary>Support-Einsicht · nur lesen</summary>
        {!zweifaktor ? <p>Bitte melden Sie sich mit zweitem Faktor an.</p> : sicht ? (
          <>
            <p role="status">Supportfall {sicht.fall} · Nur lesen · Freigabe bis spätestens {zeitFormat(sicht.bis)} Uhr (Berlin)</p>
            <Btn onClick={() => schliessen()}>Einsicht schließen</Btn>
            <Supportdaten daten={sicht.daten} />
          </>
        ) : (
          <div style={{ display: "grid", gap: 12, marginTop: 12 }} aria-busy={laedt}>
            <div>
              <Btn onClick={() => abrufen(true)} disabled={laedt}>Eigene Support-Kennung anzeigen</Btn>
              {kennung && <p role="status">Geben Sie diese Kennung an die Leitung weiter. <code>{kennung}</code></p>}
            </div>
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
              {Object.entries(SUPPORT_FELDER).map(([name, label]) => (
                <Field key={name} label={label}>
                  <Inp value={ziel[name]} disabled={laedt} autoComplete="off" spellCheck={false}
                    onChange={(e) => setZiel({ ...ziel, [name]: e.target.value.trim() })} />
                </Field>
              ))}
            </div>
            <div>Verwenden Sie die Angaben aus der Freigabe. Jeder Abruf wird protokolliert und der Leitung mitgeteilt.</div>
            <Feldfehler id="support-abruf-fehler" text={fehler} />
            {laedt && <Laden text="Support-Anfrage läuft …" zeilen={1} />}
            <div>
              <Btn kind="primary" onClick={() => abrufen(false)} disabled={laedt || !Object.values(ziel).every(Boolean)}>
                Freigegebene Daten abrufen
              </Btn>
              {laedt && <Btn onClick={() => schliessen()}>Anzeige abbrechen</Btn>}
            </div>
          </div>
        )}
      </details>
    </Card>
  );
}
