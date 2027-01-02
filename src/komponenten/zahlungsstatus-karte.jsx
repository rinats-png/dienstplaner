/* Eigenständige Crystal-1.5-Komponente: Zahlungsstatus, Rücklastschrift & Testrechnung (W63-ZAHLUNG-RECHNUNG).
   Betreiber-Modus (modus="betreiber"): Status setzen, Rücklastschrift erfassen, Testrechnung anlegen/herunterladen, Filter inkl. Rücklastschrift.
   Kunden-Modus (modus="kunde"): lesende Sicht auf eigene Rechnungen, Zahlungsstatus, Rücklastschrift-Hinweis & HTML-Download.
   Keine Inline-Stile, keine Farb-Literale (src/crystal15/zahlungsstatus.css & --v4-* / --c15-*). */
import { useState, useEffect, useCallback, useRef, useId } from "react";
import { Card, CardHead, Btn, Pill, Inp, Sel, Field, Leer } from "../ui/bausteine.jsx";
import { euroFormat, testrechnungHtmlErzeugen } from "../lib/testrechnung-html.js";
import { CODEFELD } from "../lib/eingabefelder.js";
import {
  sitzungsKopf,
  zahlungsstatusAnlegen,
  zahlungsstatusStatusSetzen,
  zahlungsstatusVerzugPruefen,
  zahlungsstatusRuecklastschrift,
} from "../speicher.js";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import {
  steuersatzPruefen,
  steuersatzEingabeWert,
  preisQuelleFuerMandant,
  testrechnungPositionenBauen,
  rechnungsausgangAbgleichen,
  rechnungsausgangPositionenFuerZahlung,
} from "../lib/rechnungs-abgleich.js";
import { BetreiberStammdatenKarte } from "./betreiber-stammdaten-karte.jsx";
import "../crystal15/zahlungsstatus.css";

export { steuersatzPruefen, testrechnungPositionenBauen };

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
  { id: "AC06", label: "AC06 — Konto gesperrt" },
  { id: "AC13", label: "AC13 — Ungültiger Schuldnerkontotyp" },
  { id: "AG01", label: "AG01 — Transaktion für dieses Konto unzulässig" },
  { id: "AG02", label: "AG02 — Ungültiger Bankvorgangscode" },
  { id: "AM04", label: "AM04 — Keine ausreichende Deckung" },
  { id: "BE04", label: "BE04 — Gläubigeradresse fehlt" },
  { id: "BE05", label: "BE05 — Einreicher / Gläubiger nicht erkennbar" },
  { id: "MD01", label: "MD01 — Kein gültiges Mandat (Widerruf)" },
  { id: "MD02", label: "MD02 — Mandatsdaten unvollständig / fehlerhaft" },
  { id: "MD06", label: "MD06 — Erstattung durch Zahler (Widerruf)" },
  { id: "MD07", label: "MD07 — Zahler verstorben" },
  { id: "MS02", label: "MS02 — Ablehnung durch Zahler" },
  { id: "MS03", label: "MS03 — Grund nicht angegeben (Bank)" },
  { id: "RC01", label: "RC01 — BIC fehlerhaft" },
  { id: "RR01", label: "RR01 — Regulatorisch: Kontodaten fehlen" },
  { id: "RR02", label: "RR02 — Regulatorisch: Name / Anschrift fehlt" },
  { id: "RR03", label: "RR03 — Regulatorisch: Gläubigerdaten fehlen" },
  { id: "RR04", label: "RR04 — Regulatorischer Grund" },
  { id: "SL01", label: "SL01 — Spezifischer Dienst / Mandat sperren (Widerruf)" },
  { id: "TM01", label: "TM01 — Einreichungsfrist überschritten" },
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

function zweifaktorFehlerText(e, fallback) {
  if (e && e.zweifaktor === "neu-anmelden") {
    return "Für diese Aktion ist eine Anmeldung mit zweitem Faktor (2FA) Pflicht. Bitte neu anmelden.";
  }
  if (e && e.zweifaktor === "einrichten") {
    return e.message || "Bitte zuerst einen zweiten Faktor (2FA) einrichten.";
  }
  if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) {
    return e.message || "Bitte einen aktuellen 6-stelligen Code aus der Authenticator-App eingeben.";
  }
  return (e && e.message) || fallback;
}

export function htmlHerunterladen(rechnung, betreiberdaten = null) {
  const html = testrechnungHtmlErzeugen({
    ...rechnung,
    ...(betreiberdaten && typeof betreiberdaten === "object" && !Array.isArray(betreiberdaten) ? { betreiber: betreiberdaten } : {}),
  });
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const nr = String(rechnung.rechnungsNummer || rechnung.id || "entwurf")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "") || "entwurf";
  a.href = url;
  a.download = `${rechnung.istTestrechnung ? "testrechnung" : "rechnung"}-${nr}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function aktuellesDatum(jetzt) {
  return betriebstag(jetzt);
}

const ABGLEICH_LABEL = {
  abgeglichen: "Abgeglichen",
  abweichung: "Abweichung",
  mandantenkonflikt: "Mandantenkonflikt",
  offen_nicht_verknuepft: "Nicht verknüpft",
  storno: "Storno",
};

const ABGLEICH_TON = {
  abgeglichen: "ok",
  abweichung: "warn",
  mandantenkonflikt: "danger",
  offen_nicht_verknuepft: "neutral",
  storno: "neutral",
};

export function ZahlungsstatusKarte({
  modus = "kunde",
  mandanten = [],
  headers = null,
  standardSteuersatz = undefined,
  standardMonat = undefined,
  rechnungsausgang = [],
  betreiberFirma = "",
}) {
  const istBetreiber = modus === "betreiber";
  const basisId = useId();
  const [rechnungen, setRechnungen] = useState(null);
  const [verzugStatus, setVerzugStatus] = useState(null);
  const [verzugUebersicht, setVerzugUebersicht] = useState({});
  const [betreiberdaten, setBetreiberdaten] = useState(null);
  const [filterStatus, setFilterStatus] = useState("");
  const [zweifaktorCode, setZweifaktorCode] = useState("");
  const [zweifaktorFehler, setZweifaktorFehler] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [rlOffenId, setRlOffenId] = useState(null);
  const rlBoxRef = useRef(null);
  const rlAusloeserRef = useRef(null);

  const zweifaktorCodePruefen = () => {
    const code = zweifaktorCode.trim();
    if (!code) {
      const text = "Bitte einen aktuellen 6-stelligen Code aus der Authenticator-App eingeben.";
      setZweifaktorFehler(text);
      setFehler(text);
      return null;
    }
    setZweifaktorFehler(null);
    return code;
  };

  const fehlerAnzeigen = (e, fallback) => {
    const text = zweifaktorFehlerText(e, fallback);
    if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) {
      setZweifaktorFehler(text);
    }
    setFehler(text);
  };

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
    gebuehrCent: 0,
    mandatWiderrufen: false,
    hinweis: "",
  });

  const [neuForm, setNeuForm] = useState(() => {
    const startMandant = mandanten[0] || null;
    const startQuelle = preisQuelleFuerMandant(startMandant, standardMonat);
    return {
      mandantId: startMandant ? startMandant.id : "",
      istTestrechnung: true,
      anbieter: "testausgang",
      tarif: startQuelle.tarif ? startQuelle.tarif.id : "pro",
      paketId: "klinik",
      rabattBetragEuro: "0",
      steuersatz: steuersatzEingabeWert(standardSteuersatz),
    };
  });

  useEffect(() => {
    if (standardSteuersatz === undefined) return;
    setNeuForm((f) => {
      const naechster = steuersatzEingabeWert(standardSteuersatz);
      return f.steuersatz === naechster ? f : { ...f, steuersatz: naechster };
    });
  }, [standardSteuersatz]);

  const ausgewaehlterMandant = mandanten.find((x) => x.id === neuForm.mandantId) || null;
  const preisQuelle = preisQuelleFuerMandant(ausgewaehlterMandant, standardMonat);
  const abgleich = rechnungsausgangAbgleichen(rechnungsausgang, rechnungen || []);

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
      setVerzugStatus(data.verzugStatus || null);
      setVerzugUebersicht(data.verzugUebersicht && typeof data.verzugUebersicht === "object" ? data.verzugUebersicht : {});
      if (data.betreiberdaten && typeof data.betreiberdaten === "object") setBetreiberdaten(data.betreiberdaten);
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
    const zweifaktor = zweifaktorCodePruefen();
    if (!zweifaktor) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const m = ausgewaehlterMandant;
      const { preisversion: preisversionId, positionen } = testrechnungPositionenBauen({
        mandant: m,
        monat: standardMonat,
        tarif: neuForm.tarif,
        paketId: neuForm.paketId,
      });
      const data = await zahlungsstatusAnlegen({
        mandantId: neuForm.mandantId.trim(),
        mandantName: m ? (m.name || m.id) : neuForm.mandantId.trim(),
        ...(standardMonat ? { abrechnungsMonat: standardMonat } : {}),
        ...(betreiberFirma ? { betreiberFirma } : {}),
        preisversion: preisversionId,
        istTestrechnung: neuForm.istTestrechnung,
        anbieter: neuForm.istTestrechnung ? "testausgang" : neuForm.anbieter,
        positionen,
        rabattBetragEuro: Math.max(0, Number(neuForm.rabattBetragEuro) || 0),
        steuersatz: steuerPruefung.wert,
        zweifaktor,
      }, headers);
      zeigeMeldung(`${neuForm.istTestrechnung ? "Testrechnung" : "Rechnung"} ${data.rechnung.rechnungsNummer} angelegt.`);
      await laden();
    } catch (e) {
      fehlerAnzeigen(e, "Fehler beim Anlegen.");
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  const uebernehmenAusAusgang = async (rg) => {
    const m = mandanten.find((x) => x.id === rg.mandantId) || null;
    const gebaut = rechnungsausgangPositionenFuerZahlung(rg, m, betreiberFirma, rechnungsausgang);
    if (!gebaut.ok) {
      setFehler(gebaut.fehler);
      return;
    }
    const zweifaktor = zweifaktorCodePruefen();
    if (!zweifaktor) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const data = await zahlungsstatusAnlegen({ ...gebaut.payload, zweifaktor }, headers);
      zeigeMeldung(`Rechnung ${data.rechnung.rechnungsNummer} unverändert in Zahlungsstatus übernommen.`);
      await laden();
    } catch (e) {
      fehlerAnzeigen(e, "Übernahme fehlgeschlagen.");
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  const statusSetzen = async (id, status) => {
    const zweifaktor = zweifaktorCodePruefen();
    if (!zweifaktor) return;
    setLaeuft(true);
    setFehler(null);
    try {
      await zahlungsstatusStatusSetzen({ id, status, zweifaktor }, headers);
      zeigeMeldung(`Status auf „${STATUS_LABEL[status] || status}“ gesetzt.`);
      await laden();
    } catch (e) {
      fehlerAnzeigen(e, "Statuswechsel fehlgeschlagen.");
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  const ruecklastschriftSpeichern = async (id) => {
    const zweifaktor = zweifaktorCodePruefen();
    if (!zweifaktor) return;
    setLaeuft(true);
    setFehler(null);
    const gebuehrWert = Math.max(0, Math.trunc(Number(rlForm.gebuehrCent) || 0));
    try {
      await zahlungsstatusRuecklastschrift({
        id,
        datum: rlForm.datum,
        grundcode: rlForm.grundcode,
        mahnstatus: rlForm.mahnstatus,
        gebuehrCent: gebuehrWert,
        mandatWiderrufen: rlForm.mandatWiderrufen === true,
        hinweis: rlForm.hinweis,
        zweifaktor,
      }, headers);
      rlSchliessen();
      setRlForm((f) => ({ ...f, gebuehrCent: 0, mandatWiderrufen: false, hinweis: "" }));
      zeigeMeldung("Rücklastschrift erfasst (kein automatischer E-Mail- oder Inkassoversand).");
      await laden();
    } catch (e) {
      fehlerAnzeigen(e, "Erfassung fehlgeschlagen.");
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  const verzugPruefen = async () => {
    const zweifaktor = zweifaktorCodePruefen();
    if (!zweifaktor) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const data = await zahlungsstatusVerzugPruefen(zweifaktor, headers);
      zeigeMeldung(`Verzug geprüft: ${data.geaendert || 0} aktualisiert, ${(data.gesperrteMandanten || []).length} auf Lese-/Exportzugriff.`);
      await laden();
    } catch (e) {
      fehlerAnzeigen(e, "Verzugsprüfung fehlgeschlagen.");
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  if (!istBetreiber && rechnungen && rechnungen.length === 0 && !filterStatus) return null;

  const gesperrteListe = Object.values(verzugUebersicht || {}).filter((x) => x && x.leseUndExportNur);

  return (
    <Card className="c15-glas c15-zahl-karte" data-c15-reflex="7">
      <CardHead>
        {istBetreiber ? "Zahlungsstatus, Rücklastschrift & Testrechnungen" : "Rechnungen & Zahlungsstatus"}
      </CardHead>

      {fehler && <div role="alert" className="c15-zahl-fehler">{fehler}</div>}
      {meldung && <div role="status" aria-live="polite" className="c15-zahl-ok">{meldung}</div>}
      {!istBetreiber && verzugStatus && verzugStatus.leseUndExportNur && (
        <div role="alert" className="c15-zahl-fehler">
          Wegen Überschreitung der {verzugStatus.kulanzTage}-tägigen Kulanz gilt aktuell ausschließlich Lese- und Exportzugriff. Alle Daten und Exporte bleiben vollständig abrufbar; nach Zahlungseingang wird der Schreibzugriff automatisch wieder freigegeben.
        </div>
      )}
      {istBetreiber && gesperrteListe.length > 0 && (
        <div role="status" className="c15-zahl-fehler">
          Lese- und Exportzugriff aktiv (Tag 14 nach Fälligkeit, B-16): {gesperrteListe.map((x) => x.mandantId).join(", ")}
        </div>
      )}

      <div className="c15-zahl-kopf">
        <div className="c15-zahl-filter">
          <Field label="Status filtern">
            <Sel aria-label="Zahlungsstatus filtern" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="">Alle Status</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Sel>
          </Field>
        </div>
        <div className="c15-zahl-steuern">
          {istBetreiber && <Btn size="sm" disabled={laeuft} onClick={verzugPruefen}>Verzugsstufen prüfen</Btn>}
          <Btn size="sm" disabled={laeuft} onClick={laden}>Aktualisieren</Btn>
        </div>
      </div>

      {istBetreiber && (
        <section className="c15-bank-bereich" aria-labelledby={`${basisId}-2fa`}>
          <h3 id={`${basisId}-2fa`} className="c15-bank-titel">
            Bestätigungscode für Schreibaktionen (2FA)
          </h3>
          <div className="c15-bank-form-reihe">
            <Field label="Frischer Code aus der Authenticator-App" fehler={zweifaktorFehler}>
              <Inp
                {...CODEFELD}
                aria-label="Zweiter Faktor für Zahlungsstatus-Schreibaktionen"
                value={zweifaktorCode}
                maxLength={16}
                placeholder="6-stelliger Code"
                onChange={(e) => {
                  setZweifaktorCode(e.target.value);
                  if (zweifaktorFehler) setZweifaktorFehler(null);
                }}
              />
            </Field>
          </div>
          <p className="c15-bank-hinweis">
            Erforderlich für Rechnungsanlage, Übernahme, Statuswechsel, Verzugsprüfung und Rücklastschrift. Der Code wird nach dem Absenden sofort verworfen.
          </p>
        </section>
      )}

      {istBetreiber && (
        <BetreiberStammdatenKarte
          daten={betreiberdaten}
          headers={headers}
          onGespeichert={(neu) => setBetreiberdaten(neu)}
        />
      )}

      {istBetreiber && (
        <form className="c15-zahl-form" onSubmit={testrechnungAnlegen}>
          <div className="c15-zahl-form-reihe">
            <Field label="Mandant">
              {mandanten.length > 0 ? (
                <Sel aria-label="Mandant für Testrechnung" value={neuForm.mandantId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const ziel = mandanten.find((x) => x.id === id) || null;
                    const q = preisQuelleFuerMandant(ziel, standardMonat);
                    setNeuForm((f) => ({ ...f, mandantId: id, tarif: q.tarif ? q.tarif.id : f.tarif }));
                  }}>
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
            <Field label={`Grundtarif (${preisQuelle.versionId})`}>
              <Sel aria-label="Grundtarif" value={neuForm.tarif}
                onChange={(e) => setNeuForm({ ...neuForm, tarif: e.target.value })}>
                {preisQuelle.version.tarife.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.grund} €)</option>
                ))}
              </Sel>
            </Field>
            <Field label="Branchenpaket" hint="Klinik enthält Pflege ohne Doppelberechnung.">
              <Sel aria-label="Branchenpaket" value={neuForm.paketId}
                onChange={(e) => setNeuForm({ ...neuForm, paketId: e.target.value })}>
                <option value="klinik">Klinik ({preisQuelle.version.pakete.klinik} €, inkl. Pflege)</option>
                <option value="sicherheit">Sicherheit ({preisQuelle.version.pakete.sicherheit} €)</option>
                <option value="pflege">Pflege ({preisQuelle.version.pakete.pflege} €)</option>
                <option value="industrie">Industrie ({preisQuelle.version.pakete.industrie} €)</option>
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
          <span className="c15-zahl-hinweis">
            Neue Entwürfe nutzen Preisversion {preisQuelle.versionId} und den aktuellen USt.-Satz (0 % bleibt 0 %). Bestehende Rechnungen bleiben unverändert.
          </span>
          <span className="c15-zahl-hinweis">
            Hinweis: Zahlungsstatus, Rücklastschrift und Testrechnungen werden getrennt vom oberen Rechnungsausgang gespeichert (zahlung:zustand); Einträge aus dem Rechnungsausgang werden nicht automatisch übernommen oder synchronisiert (Übernahme nur manuell per Schaltfläche bei nicht stornierten Einträgen).
          </span>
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

      {istBetreiber && abgleich.eintraege.length > 0 && (
        <section aria-label="Abgleich mit Rechnungsausgang" className="c15-zahl-abgleich">
          <div className="c15-zahl-abgleich-kopf">
            <span>Abgleich mit Rechnungsausgang</span>
            <Pill size="sm" tone={abgleich.zaehler.mandantenkonflikt > 0 ? "danger" : abgleich.zaehler.abweichung > 0 ? "warn" : abgleich.zaehler.nichtVerknuepft === 0 ? "ok" : "neutral"}>
              {abgleich.zaehler.abgeglichen} abgeglichen · {abgleich.zaehler.nichtVerknuepft} offen
              {abgleich.zaehler.abweichung > 0 ? ` · ${abgleich.zaehler.abweichung} Abweichung` : ""}
              {abgleich.zaehler.mandantenkonflikt > 0 ? ` · ${abgleich.zaehler.mandantenkonflikt} Konflikt` : ""}
            </Pill>
          </div>
          {abgleich.eintraege.map((e) => (
            <div key={e.schluessel} className="c15-zahl-zeile">
              <div className="c15-zahl-info">
                <div className="c15-zahl-zeile-kopf">
                  <Pill size="sm" tone={ABGLEICH_TON[e.zustand] || "neutral"}>{ABGLEICH_LABEL[e.zustand] || e.zustand}</Pill>
                  <span className="c15-zahl-titel">{e.rechnung.nummer} · {e.rechnung.mandant || e.rechnung.mandantId}</span>
                </div>
                <span className="c15-zahl-meta">
                  Mandant {e.rechnung.mandantId} · USt. {e.rechnung.steuersatz} % · Brutto {euroFormat(Number(e.rechnung.brutto))}
                  {e.storniertDurch ? ` · Storniert durch ${e.storniertDurch}` : ""}
                  {e.zahlung ? ` · Zahlungsstatus: ${STATUS_LABEL[e.zahlung.status] || e.zahlung.status} (${e.zahlung.id})` : ""}
                  {e.differenzen.length ? ` · Differenz: ${e.differenzen.join(", ")}` : ""}
                </span>
              </div>
              {e.zustand === "offen_nicht_verknuepft" && (
                <div className="c15-zahl-steuern">
                  <Btn size="sm" disabled={laeuft} onClick={() => uebernehmenAusAusgang(e.rechnung)}>
                    In Zahlungsstatus übernehmen
                  </Btn>
                </div>
              )}
            </div>
          ))}
        </section>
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
                    {r.verzug && r.verzug.aktuelleStufe !== null && (
                      <Pill size="sm" tone={r.verzug.leseUndExportNur ? "danger" : "warn"}>
                        {r.verzug.leseUndExportNur ? `Tag ${r.verzug.aktuelleStufe} · Nur Lesen/Export` : `Stufe Tag ${r.verzug.aktuelleStufe}`}
                      </Pill>
                    )}
                    {istBetreiber && abgleich.nachZahlungId.has(r.id) && (() => {
                      const ab = abgleich.nachZahlungId.get(r.id);
                      return <Pill size="sm" tone={ABGLEICH_TON[ab.zustand] || "neutral"}>{ABGLEICH_LABEL[ab.zustand] || ab.zustand}</Pill>;
                    })()}
                    <span className="c15-zahl-titel">{[r.rechnungsNummer, r.mandantName || r.mandantId].filter(Boolean).join(" · ")}</span>
                  </div>
                  <span className="c15-zahl-meta">
                    {[
                      (r.abrechnungsMonat || r.monat) ? `Monat ${r.abrechnungsMonat || r.monat}` : "",
                      r.datum ? `Datum ${r.datum}` : "",
                      r.faelligAm ? `Fällig ${r.faelligAm}` : "",
                      r.steuersatz != null && r.steuersatz !== "" ? `USt. ${r.steuersatz} %` : "",
                      r.anbieter ? `Weg: ${r.anbieter}` : "",
                      r.preisversion ? `PV ${r.preisversion}` : "",
                    ].filter(Boolean).join(" · ")}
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
                  <Btn size="sm" onClick={() => htmlHerunterladen(r, betreiberdaten)}>HTML laden</Btn>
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
                      <Field label="Bankgebühr (Cent)">
                        <Inp type="number" min="0" step="1" aria-label="Rücklastschrift Gebühr in Cent" value={rlForm.gebuehrCent}
                          onChange={(e) => setRlForm({ ...rlForm, gebuehrCent: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} />
                      </Field>
                    </div>
                    <label className="c15-zahl-check">
                      <input
                        type="checkbox"
                        checked={rlForm.mandatWiderrufen === true}
                        onChange={(e) => setRlForm({ ...rlForm, mandatWiderrufen: e.target.checked })}
                      />
                      SEPA-Mandat dauerhaft widerrufen (sonst bei R-Code aussetzen)
                    </label>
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
