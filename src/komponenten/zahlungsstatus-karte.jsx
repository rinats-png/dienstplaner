/* Eigenständige Crystal-1.5-Komponente: Zahlungsstatus, Rücklastschrift & Testrechnung (W63-ZAHLUNG-RECHNUNG).
   Betreiber-Modus (modus="betreiber"): Status setzen, Rücklastschrift erfassen, Testrechnung anlegen/herunterladen, Filter inkl. Rücklastschrift.
   Kunden-Modus (modus="kunde"): lesende Sicht auf eigene Rechnungen, Zahlungsstatus, Rücklastschrift-Hinweis & HTML-Download.
   Keine Inline-Stile, keine Farb-Literale (src/crystal15/zahlungsstatus.css & --v4-* / --c15-*). */
import { useState, useEffect, useCallback, useRef } from "react";
import { Card, CardHead, Btn, Pill, Inp, Sel, Field, Leer } from "../ui/bausteine.jsx";
import { euroFormat, testrechnungHtmlErzeugen } from "../lib/testrechnung-html.js";
import { sitzungsKopf } from "../speicher.js";
import { AKTUELLE_PREISVERSION, preisversion, tarifVon } from "../../server/lib/preise.mjs";
import "../crystal15/zahlungsstatus.css";

const STATUS_LABEL = {
  entwurf: "Entwurf",
  offen: "Offen",
  bezahlt: "Bezahlt",
  ueberfaellig: "Überfällig",
  ruecklastschrift: "Rücklastschrift",
  storniert: "Storniert",
};

const STATUS_TON = {
  entwurf: "neutral",
  offen: "accent",
  bezahlt: "ok",
  ueberfaellig: "warn",
  ruecklastschrift: "danger",
  storniert: "neutral",
};

const ERLAUBTE_UEBERGAENGE = {
  entwurf: ["offen", "storniert"],
  offen: ["bezahlt", "ueberfaellig", "ruecklastschrift", "storniert"],
  ueberfaellig: ["bezahlt", "ruecklastschrift", "storniert"],
  ruecklastschrift: ["offen", "bezahlt", "ueberfaellig", "storniert"],
  bezahlt: ["ruecklastschrift", "storniert"],
  storniert: [],
};

const RL_CODES = [
  { id: "AC01", label: "AC01 — Fehlerhafte Kontonummer / IBAN" },
  { id: "AC04", label: "AC04 — Konto aufgelöst" },
  { id: "AM04", label: "AM04 — Keine ausreichende Deckung" },
  { id: "MD01", label: "MD01 — Kein gültiges Mandat" },
  { id: "sonstige", label: "Sonstige" },
];

const MAHN_LABEL = {
  keine: "Kein Mahnstatus",
  hinweis_entwurf: "Hinweis (Entwurf)",
  mahnung_1_entwurf: "1. Mahnung (Entwurf)",
  mahnung_2_entwurf: "2. Mahnung (Entwurf)",
  geklaert: "Geklärt",
};

const MAHN_OPTIONS = [
  { id: "hinweis_entwurf", label: "Hinweis (Entwurf)" },
  { id: "mahnung_1_entwurf", label: "1. Mahnung (Entwurf)" },
  { id: "mahnung_2_entwurf", label: "2. Mahnung (Entwurf)" },
  { id: "geklaert", label: "Geklärt" },
];

function standardKopf(extraHeaders) {
  return sitzungsKopf(extraHeaders);
}

function htmlHerunterladen(rechnung) {
  const html = testrechnungHtmlErzeugen(rechnung);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const nr = String(rechnung.rechnungsNummer || rechnung.id || "entwurf").replace(/[^A-Za-z0-9._-]/g, "_");
  a.href = url;
  a.download = `${rechnung.istTestrechnung ? "testrechnung" : "rechnung"}-${nr}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function aktuellesDatum() {
  const d = new Date(); // zeit-ok: Standarddatum im Browser-Formular
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Parst und validiert den Umsatzsteuersatz (0–100 %, inkl. 0 % für Reverse-Charge / Kleinunternehmer).
 * Verhindert stilles Zurückfallen von 0 % auf 19 % sowie leere, nicht-finite oder unzulässige Werte.
 */
export function steuersatzPruefen(roh) {
  let wert;
  if (typeof roh === "string") {
    const sauber = roh.trim().replace(",", ".");
    if (sauber === "") {
      return { ok: false, fehler: "Bitte einen USt.-Satz zwischen 0 und 100 % angeben." };
    }
    wert = Number(sauber);
  } else if (typeof roh === "number") {
    wert = roh;
  } else {
    return { ok: false, fehler: "Bitte einen USt.-Satz zwischen 0 und 100 % angeben." };
  }
  if (!Number.isFinite(wert) || wert < 0 || wert > 100) {
    return { ok: false, fehler: "USt.-Satz muss zwischen 0 und 100 % liegen." };
  }
  return { ok: true, wert };
}

export function ZahlungsstatusKarte({ modus = "kunde", mandanten = [], headers = null }) {
  const istBetreiber = modus === "betreiber";
  const [rechnungen, setRechnungen] = useState(null);
  const [filterStatus, setFilterStatus] = useState("");
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [rlOffenId, setRlOffenId] = useState(null);
  const rlBoxRef = useRef(null);
  const rlAusloeserRef = useRef(null);

  const rlSchliessen = useCallback(() => {
    setRlOffenId(null);
    const ziel = rlAusloeserRef.current;
    rlAusloeserRef.current = null;
    if (ziel && typeof ziel.focus === "function") {
      setTimeout(() => ziel.focus(), 0);
    }
  }, []);

  useEffect(() => {
    if (!rlOffenId) return;
    const erstesFeld = rlBoxRef.current?.querySelector("input, select, button");
    if (erstesFeld && typeof erstesFeld.focus === "function") erstesFeld.focus();
  }, [rlOffenId]);

  const [rlForm, setRlForm] = useState({
    datum: aktuellesDatum(),
    grundcode: "AM04",
    mahnstatus: "hinweis_entwurf",
    hinweis: "",
  });

  const [neuForm, setNeuForm] = useState({
    mandantId: mandanten[0] ? mandanten[0].id : "",
    istTestrechnung: true,
    anbieter: "testausgang",
    tarif: "pro",
    paketId: "klinik",
    rabattBetragEuro: "0",
    steuersatz: "19",
  });

  const laden = useCallback(async () => {
    setFehler(null);
    try {
      const q = filterStatus ? `?status=${encodeURIComponent(filterStatus)}` : "";
      const res = await fetch(`/api/zahlungsstatus${q}`, {
        headers: standardKopf(headers),
        credentials: "same-origin",
      });
      if (res.status === 404 || res.status === 403) {
        if (!istBetreiber) { setRechnungen([]); return; }
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.fehler || "Zahlungsstatus konnte nicht geladen werden.");
      setRechnungen(Array.isArray(data.rechnungen) ? data.rechnungen : []);
    } catch (e) {
      setFehler(e.message || "Zahlungsstatus konnte nicht geladen werden.");
    }
  }, [filterStatus, headers, istBetreiber]);

  useEffect(() => { laden(); }, [laden]);

  const meldungTimerRef = useRef(null);
  useEffect(() => () => { if (meldungTimerRef.current) clearTimeout(meldungTimerRef.current); }, []);
  const zeigeMeldung = (text) => {
    setMeldung(text);
    if (meldungTimerRef.current) clearTimeout(meldungTimerRef.current);
    meldungTimerRef.current = setTimeout(() => { meldungTimerRef.current = null; setMeldung(null); }, 4000);
  };

  const testrechnungAnlegen = async (ev) => {
    ev.preventDefault();
    if (!neuForm.mandantId.trim()) return;
    const steuerPruefung = steuersatzPruefen(neuForm.steuersatz);
    if (!steuerPruefung.ok) {
      setFehler(steuerPruefung.fehler);
      return;
    }
    setLaeuft(true);
    setFehler(null);
    try {
      const m = mandanten.find((x) => x.id === neuForm.mandantId);
      const v = preisversion(AKTUELLE_PREISVERSION);
      const t = tarifVon(v, neuForm.tarif) || tarifVon(v, "pro");
      const grund = t.grund;
      const positionen = [
        { text: `Grundtarif (${t.name})`, art: "grundtarif", menge: "1", betragEuro: grund },
      ];
      if (neuForm.paketId === "klinik") {
        positionen.push({ text: "Branchenpaket Klinik", art: "paket", paketId: "klinik", menge: "1", betragEuro: v.pakete.klinik });
        positionen.push({ text: "Branchenpaket Pflege (enthalten in Klinik)", art: "paket", paketId: "pflege", menge: "1", inklusiv: true, betragEuro: 0 });
      } else if (neuForm.paketId && neuForm.paketId !== "ohne") {
        positionen.push({ text: `Branchenpaket ${neuForm.paketId}`, art: "paket", paketId: neuForm.paketId, menge: "1", betragEuro: v.pakete[neuForm.paketId] || 0 });
      }
      const res = await fetch("/api/zahlungsstatus", {
        method: "POST",
        headers: standardKopf(headers),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: "anlegen",
          mandantId: neuForm.mandantId.trim(),
          mandantName: m ? (m.name || m.id) : neuForm.mandantId.trim(),
          istTestrechnung: neuForm.istTestrechnung,
          anbieter: neuForm.istTestrechnung ? "testausgang" : neuForm.anbieter,
          positionen,
          rabattBetragEuro: Math.max(0, Number(neuForm.rabattBetragEuro) || 0),
          steuersatz: steuerPruefung.wert,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.fehler || "Testrechnung konnte nicht erstellt werden.");
      zeigeMeldung(`${neuForm.istTestrechnung ? "Testrechnung" : "Rechnung"} ${data.rechnung.rechnungsNummer} angelegt.`);
      await laden();
    } catch (e) {
      setFehler(e.message || "Fehler beim Anlegen.");
    } finally {
      setLaeuft(false);
    }
  };

  const statusSetzen = async (id, status) => {
    setLaeuft(true);
    setFehler(null);
    try {
      const res = await fetch("/api/zahlungsstatus", {
        method: "POST",
        headers: standardKopf(headers),
        credentials: "same-origin",
        body: JSON.stringify({ aktion: "status", id, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.fehler || "Status konnte nicht geändert werden.");
      zeigeMeldung(`Status auf „${STATUS_LABEL[status] || status}“ gesetzt.`);
      await laden();
    } catch (e) {
      setFehler(e.message || "Statuswechsel fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  const ruecklastschriftSpeichern = async (id) => {
    setLaeuft(true);
    setFehler(null);
    try {
      const res = await fetch("/api/zahlungsstatus/ruecklastschrift", {
        method: "POST",
        headers: standardKopf(headers),
        credentials: "same-origin",
        body: JSON.stringify({ id, ...rlForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.fehler || "Rücklastschrift konnte nicht erfasst werden.");
      rlSchliessen();
      setRlForm((f) => ({ ...f, hinweis: "" }));
      zeigeMeldung("Rücklastschrift erfasst (kein automatischer E-Mail- oder Inkassoversand).");
      await laden();
    } catch (e) {
      setFehler(e.message || "Erfassung fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  if (!istBetreiber && rechnungen && rechnungen.length === 0 && !filterStatus) return null;

  return (
    <Card className="c15-glas c15-zahl-karte" data-c15-reflex="7">
      <CardHead>
        {istBetreiber ? "Zahlungsstatus, Rücklastschrift & Testrechnungen" : "Rechnungen & Zahlungsstatus"}
      </CardHead>

      {fehler && <div role="alert" className="c15-zahl-fehler">{fehler}</div>}
      {meldung && <div role="status" aria-live="polite" className="c15-zahl-ok">{meldung}</div>}

      <div className="c15-zahl-kopf">
        <div className="c15-zahl-filter">
          <Field label="Status filtern">
            <Sel aria-label="Zahlungsstatus filtern" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="">Alle Status</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Sel>
          </Field>
        </div>
        <Btn size="sm" disabled={laeuft} onClick={laden}>Aktualisieren</Btn>
      </div>

      {istBetreiber && (
        <form className="c15-zahl-form" onSubmit={testrechnungAnlegen}>
          <div className="c15-zahl-form-reihe">
            <Field label="Mandant">
              {mandanten.length > 0 ? (
                <Sel aria-label="Mandant für Testrechnung" value={neuForm.mandantId}
                  onChange={(e) => setNeuForm({ ...neuForm, mandantId: e.target.value })}>
                  {mandanten.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.eigenerDatenraum ? `${m.name || m.id} (eigener Datenraum)` : (m.name || m.id)}
                    </option>
                  ))}
                </Sel>
              ) : (
                <Inp aria-label="Mandant-ID für Testrechnung" placeholder="z. B. m-beispiel" value={neuForm.mandantId}
                  onChange={(e) => setNeuForm({ ...neuForm, mandantId: e.target.value })} required />
              )}
            </Field>
            <Field label="Grundtarif">
              <Sel aria-label="Grundtarif" value={neuForm.tarif}
                onChange={(e) => setNeuForm({ ...neuForm, tarif: e.target.value })}>
                {preisversion(AKTUELLE_PREISVERSION).tarife.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.grund} €)</option>
                ))}
              </Sel>
            </Field>
            <Field label="Branchenpaket">
              <Sel aria-label="Branchenpaket" value={neuForm.paketId}
                onChange={(e) => setNeuForm({ ...neuForm, paketId: e.target.value })}>
                <option value="klinik">Klinik ({preisversion(AKTUELLE_PREISVERSION).pakete.klinik} €, enthält Pflege ohne Doppelberechnung)</option>
                <option value="sicherheit">Sicherheit ({preisversion(AKTUELLE_PREISVERSION).pakete.sicherheit} €)</option>
                <option value="pflege">Pflege ({preisversion(AKTUELLE_PREISVERSION).pakete.pflege} €)</option>
                <option value="industrie">Industrie ({preisversion(AKTUELLE_PREISVERSION).pakete.industrie} €)</option>
                <option value="ohne">Ohne Paket</option>
              </Sel>
            </Field>
          </div>
          <div className="c15-zahl-form-reihe">
            <Field label="Rabatt / Nachlass (€ netto)">
              <Inp type="number" min="0" step="0.01" aria-label="Rabattbetrag"
                value={neuForm.rabattBetragEuro} onChange={(e) => setNeuForm({ ...neuForm, rabattBetragEuro: e.target.value })} />
            </Field>
            <Field label="USt.-Satz (%)">
              <Inp type="number" min="0" max="100" step="0.1" aria-label="Umsatzsteuersatz"
                value={neuForm.steuersatz} onChange={(e) => setNeuForm({ ...neuForm, steuersatz: e.target.value })} />
            </Field>
            <Field label="Zahlungsweg">
              <Sel aria-label="Zahlungsweg" value={neuForm.istTestrechnung ? "testausgang" : neuForm.anbieter}
                disabled={neuForm.istTestrechnung}
                onChange={(e) => setNeuForm({ ...neuForm, anbieter: e.target.value })}>
                <option value="rechnung">Rechnung (manuell)</option>
                <option value="testausgang">Testausgang (QA)</option>
              </Sel>
            </Field>
          </div>
          <div className="c15-zahl-aktionen">
            <label className="c15-zahl-check">
              <input type="checkbox" checked={neuForm.istTestrechnung}
                onChange={(e) => setNeuForm({ ...neuForm, istTestrechnung: e.target.checked })} />
              Als Testrechnung kennzeichnen (keine Zahlungsforderung)
            </label>
            <Btn kind="primary" size="sm" type="submit" disabled={laeuft || !neuForm.mandantId.trim()}>
              {neuForm.istTestrechnung ? "Testrechnung erzeugen" : "Rechnung anlegen"}
            </Btn>
          </div>
        </form>
      )}

      {!rechnungen && !fehler ? (
        <Leer titel="Wird geladen." />
      ) : rechnungen && rechnungen.length === 0 ? (
        <div className="c15-zahl-leer">Keine Rechnungen für den gewählten Filter vorhanden.</div>
      ) : (
        <div className="c15-zahl-liste">
          {(rechnungen || []).map((r) => {
            const ziele = ERLAUBTE_UEBERGAENGE[r.status] || [];
            const rl = r.letzteRuecklastschrift;
            return (
              <div key={r.id} className="c15-zahl-zeile">
                <div className="c15-zahl-info">
                  <div className="c15-zahl-zeile-kopf">
                    <Pill size="sm" tone={STATUS_TON[r.status] || "neutral"}>{STATUS_LABEL[r.status] || r.status}</Pill>
                    {r.istTestrechnung && <Pill size="sm" tone="warn">Testrechnung</Pill>}
                    <span className="c15-zahl-titel">{r.rechnungsNummer} · {r.mandantName || r.mandantId}</span>
                  </div>
                  <span className="c15-zahl-meta">
                    Monat {r.abrechnungsMonat} · Datum {r.datum} · Fällig {r.faelligAm} · Weg: {r.anbieter}
                  </span>
                  {rl && (
                    <div role="alert" className="c15-zahl-warnung">
                      <strong>Rücklastschrift ({rl.grundcode})</strong> am {rl.datum} · Mahnstatus: {MAHN_LABEL[r.mahnstatus || rl.mahnstatus] || r.mahnstatus || rl.mahnstatus || "Kein Mahnstatus"}
                      {rl.hinweis ? ` — ${rl.hinweis}` : ""}
                    </div>
                  )}
                </div>

                <div className="c15-zahl-steuern">
                  <span className="c15-zahl-betrag">{euroFormat(r.bruttoEuro)}</span>
                  <Btn size="sm" onClick={() => htmlHerunterladen(r)}>HTML laden</Btn>
                  {istBetreiber && ziele.filter((z) => z !== "ruecklastschrift").map((z) => (
                    <Btn key={z} size="sm" disabled={laeuft} onClick={() => statusSetzen(r.id, z)}>
                      → {STATUS_LABEL[z]}
                    </Btn>
                  ))}
                  {istBetreiber && ziele.includes("ruecklastschrift") && (
                    <Btn
                      size="sm"
                      disabled={laeuft}
                      aria-expanded={rlOffenId === r.id}
                      onClick={(e) => {
                        if (rlOffenId === r.id) {
                          rlSchliessen();
                        } else {
                          rlAusloeserRef.current = e.currentTarget;
                          setRlOffenId(r.id);
                        }
                      }}
                    >
                      Rücklastschrift
                    </Btn>
                  )}
                </div>

                {istBetreiber && rlOffenId === r.id && (
                  <div
                    ref={rlBoxRef}
                    role="region"
                    aria-label={`Rücklastschrift erfassen für ${r.rechnungsNummer}`}
                    className="c15-zahl-rl-box"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        rlSchliessen();
                      }
                    }}
                  >
                    <div className="c15-zahl-form-reihe">
                      <Field label="Datum">
                        <Inp type="date" aria-label="Rücklastschrift Datum" value={rlForm.datum}
                          onChange={(e) => setRlForm({ ...rlForm, datum: e.target.value })} />
                      </Field>
                      <Field label="Grundcode">
                        <Sel aria-label="Rücklastschrift Grundcode" value={rlForm.grundcode}
                          onChange={(e) => setRlForm({ ...rlForm, grundcode: e.target.value })}>
                          {RL_CODES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                        </Sel>
                      </Field>
                      <Field label="Mahnstatus (Entwurf)">
                        <Sel aria-label="Mahnstatus" value={rlForm.mahnstatus}
                          onChange={(e) => setRlForm({ ...rlForm, mahnstatus: e.target.value })}>
                          {MAHN_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                        </Sel>
                      </Field>
                    </div>
                    <Field label="Hinweis (intern / Kunde)">
                      <Inp aria-label="Rücklastschrift Hinweis" maxLength={500} placeholder="z. B. Bankrückläufer geprüft"
                        value={rlForm.hinweis} onChange={(e) => setRlForm({ ...rlForm, hinweis: e.target.value })} />
                    </Field>
                    <div className="c15-zahl-aktionen">
                      <Btn kind="primary" size="sm" disabled={laeuft} onClick={() => ruecklastschriftSpeichern(r.id)}>
                        Rücklastschrift speichern
                      </Btn>
                      <Btn size="sm" disabled={laeuft} onClick={rlSchliessen}>Abbrechen</Btn>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
