/* Konfigurierbare Betreiberstammdaten (UB-04.1, Option C).
   Unternehmensform bleibt offen bis zur späteren Gründung durch den Betreiber.
   Ausschließlich vorhandene Crystal-1.5-Klassen (src/crystal15/zahlungsstatus.css);
   keine Inline-Stile, keine Farb- oder Radiusliterale. */
import { useState, useEffect } from "react";
import { Btn, Inp, Sel, Field } from "../ui/bausteine.jsx";
import { CODEFELD } from "../lib/eingabefelder.js";
import { zahlungsstatusBetreiberdatenSpeichern } from "../speicher.js";
import "../crystal15/zahlungsstatus.css";

const LEER = {
  firma: "",
  anschrift: "",
  ustId: "",
  iban: "",
  steuersatz: 19,
  zahlungsziel: 14,
  rechtsform: "",
  gruendungsstatus: "offen",
  geschaeftsfuehrung: "",
  registergericht: "",
  registernummer: "",
  steuernummer: "",
  wirtschaftsIdNr: "",
  kleinunternehmer: false,
  bankname: "",
  bic: "",
  glaeubigerId: "",
  email: "",
  telefon: "",
  website: "",
  meldewegSicherheit: "",
  gerichtsstand: "",
  kulanzTage: 14,
  kuendigungsfristTage: 30,
  kuendigungsfristText: "1 Monat zum Monatsende",
  waehrung: "EUR",
};

const zahlenWert = (raw, fallback) => {
  const n = Number(raw);
  return raw === "" || !Number.isFinite(n) ? fallback : n;
};

function stammdatenFehlerText(e, fallback) {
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

export function BetreiberStammdatenKarte({ daten = null, headers = null, onGespeichert = null }) {
  const [offen, setOffen] = useState(false);
  const [form, setForm] = useState(() => ({ ...LEER, ...(daten || {}) }));
  const [zweifaktorCode, setZweifaktorCode] = useState("");
  const [zweifaktorFehler, setZweifaktorFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);

  useEffect(() => {
    if (daten && typeof daten === "object") {
      setForm({ ...LEER, ...daten });
    }
  }, [daten]);

  const setz = (feld, wert) => setForm((alt) => ({ ...alt, [feld]: wert }));

  const speichern = async (ev) => {
    ev.preventDefault();
    const code = zweifaktorCode.trim();
    if (!code) {
      const text = "Bitte einen aktuellen 6-stelligen Code aus der Authenticator-App eingeben.";
      setZweifaktorFehler(text);
      setFehler(text);
      setMeldung(null);
      return;
    }
    setZweifaktorFehler(null);
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const payload = {
        ...form,
        steuersatz: zahlenWert(form.steuersatz, 19),
        zahlungsziel: Math.round(zahlenWert(form.zahlungsziel, 14)),
        kulanzTage: Math.round(zahlenWert(form.kulanzTage, 14)),
        kuendigungsfristTage: Math.round(zahlenWert(form.kuendigungsfristTage, 30)),
      };
      const data = await zahlungsstatusBetreiberdatenSpeichern(payload, code, headers);
      setForm({ ...LEER, ...(data.betreiberdaten || payload) });
      setMeldung("Betreiberstammdaten gespeichert.");
      if (typeof onGespeichert === "function") onGespeichert(data.betreiberdaten || payload);
    } catch (e) {
      const text = stammdatenFehlerText(e, "Speichern fehlgeschlagen.");
      if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) {
        setZweifaktorFehler(text);
      }
      setFehler(text);
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  return (
    <section aria-label="Konfigurierbare Betreiberstammdaten" className="c15-zahl-abgleich">
      <div className="c15-zahl-abgleich-kopf">
        <span>Betreiber-, Steuer-, Bank- &amp; Vertragsstammdaten (voll konfigurierbar)</span>
        <Btn
          size="sm"
          aria-expanded={offen}
          onClick={() => setOffen((v) => {
            if (v) {
              setZweifaktorCode("");
              setZweifaktorFehler(null);
            }
            return !v;
          })}
        >
          {offen ? "Stammdaten einklappen" : "Stammdaten bearbeiten"}
        </Btn>
      </div>

      {offen && (
        <form className="c15-zahl-form" onSubmit={speichern}>
          <span className="c15-zahl-hinweis">
            Die Unternehmensform bleibt bis zur Gründung konfigurierbar offen (Option C). Leere Felder bleiben Platzhalter ohne erfundene Echtdaten.
          </span>
          {fehler && <div role="alert" className="c15-zahl-fehler">{fehler}</div>}
          {meldung && <div role="status" aria-live="polite" className="c15-zahl-ok">{meldung}</div>}

          <div className="c15-zahl-form-reihe">
            <Field label="Firma / Bezeichnung">
              <Inp aria-label="Betreiber Firma" value={form.firma} onChange={(e) => setz("firma", e.target.value)} />
            </Field>
            <Field label="Rechtsform (optional)">
              <Inp aria-label="Betreiber Rechtsform" placeholder="z. B. UG (haftungsbeschränkt) oder offen"
                value={form.rechtsform} onChange={(e) => setz("rechtsform", e.target.value)} />
            </Field>
            <Field label="Gründungsstatus">
              <Sel aria-label="Gründungsstatus" value={form.gruendungsstatus}
                onChange={(e) => setz("gruendungsstatus", e.target.value)}>
                <option value="offen">Offen (noch nicht festgelegt)</option>
                <option value="in_vorbereitung">In Vorbereitung</option>
                <option value="gegruendet">Gegründet</option>
              </Sel>
            </Field>
          </div>

          <div className="c15-zahl-form-reihe">
            <Field label="Geschäftsführung / Inhaber">
              <Inp aria-label="Geschäftsführung" value={form.geschaeftsfuehrung} onChange={(e) => setz("geschaeftsfuehrung", e.target.value)} />
            </Field>
            <Field label="Registergericht">
              <Inp aria-label="Registergericht" value={form.registergericht} onChange={(e) => setz("registergericht", e.target.value)} />
            </Field>
            <Field label="Registernummer (z. B. HRB)">
              <Inp aria-label="Registernummer" value={form.registernummer} onChange={(e) => setz("registernummer", e.target.value)} />
            </Field>
          </div>

          <Field label="Anschrift">
            <textarea className="inp" rows={2} aria-label="Betreiber Anschrift" value={form.anschrift}
              onChange={(e) => setz("anschrift", e.target.value)} />
          </Field>

          <div className="c15-zahl-form-reihe">
            <Field label="USt-IdNr.">
              <Inp aria-label="Betreiber USt-IdNr." value={form.ustId} onChange={(e) => setz("ustId", e.target.value)} />
            </Field>
            <Field label="Steuernummer">
              <Inp aria-label="Steuernummer" value={form.steuernummer} onChange={(e) => setz("steuernummer", e.target.value)} />
            </Field>
            <Field label="Wirtschafts-IdNr.">
              <Inp aria-label="Wirtschafts-IdNr." value={form.wirtschaftsIdNr} onChange={(e) => setz("wirtschaftsIdNr", e.target.value)} />
            </Field>
            <Field label="USt.-Satz (%)">
              <Inp type="number" min="0" max="100" step="0.1" aria-label="Standard USt.-Satz"
                value={form.steuersatz} onChange={(e) => setz("steuersatz", e.target.value)} />
            </Field>
          </div>

          <label className="c15-zahl-check">
            <input type="checkbox" checked={form.kleinunternehmer === true}
              onChange={(e) => setz("kleinunternehmer", e.target.checked)} />
            Kleinunternehmerregelung (§ 19 UStG, keine Umsatzsteuer)
          </label>

          <div className="c15-zahl-form-reihe">
            <Field label="Bankname">
              <Inp aria-label="Bankname" value={form.bankname} onChange={(e) => setz("bankname", e.target.value)} />
            </Field>
            <Field label="IBAN">
              <Inp aria-label="Betreiber IBAN" value={form.iban} onChange={(e) => setz("iban", e.target.value)} />
            </Field>
            <Field label="BIC">
              <Inp aria-label="BIC" value={form.bic} onChange={(e) => setz("bic", e.target.value)} />
            </Field>
            <Field label="SEPA-Gläubiger-ID">
              <Inp aria-label="SEPA-Gläubiger-ID" value={form.glaeubigerId} onChange={(e) => setz("glaeubigerId", e.target.value)} />
            </Field>
          </div>

          <div className="c15-zahl-form-reihe">
            <Field label="E-Mail (Impressum / Kontakt)">
              <Inp type="email" aria-label="Betreiber E-Mail" value={form.email} onChange={(e) => setz("email", e.target.value)} />
            </Field>
            <Field label="Telefon">
              <Inp aria-label="Betreiber Telefon" value={form.telefon} onChange={(e) => setz("telefon", e.target.value)} />
            </Field>
            <Field label="Meldeweg Sicherheitsvorfälle">
              <Inp aria-label="Meldeweg Sicherheitsvorfälle" value={form.meldewegSicherheit} onChange={(e) => setz("meldewegSicherheit", e.target.value)} />
            </Field>
            <Field label="Gerichtsstand">
              <Inp aria-label="Gerichtsstand" value={form.gerichtsstand} onChange={(e) => setz("gerichtsstand", e.target.value)} />
            </Field>
          </div>

          <div className="c15-zahl-form-reihe">
            <Field label="Zahlungsziel (Tage)">
              <Inp type="number" min="0" max="365" step="1" aria-label="Standard Zahlungsziel"
                value={form.zahlungsziel} onChange={(e) => setz("zahlungsziel", e.target.value)} />
            </Field>
            <Field label="Kulanzfrist (Tage)">
              <Inp type="number" min="0" max="365" step="1" aria-label="Kulanzfrist"
                value={form.kulanzTage} onChange={(e) => setz("kulanzTage", e.target.value)} />
            </Field>
            <Field label="Kündigungsfrist (Tage)">
              <Inp type="number" min="0" max="3650" step="1" aria-label="Kündigungsfrist Tage"
                value={form.kuendigungsfristTage} onChange={(e) => setz("kuendigungsfristTage", e.target.value)} />
            </Field>
            <Field label="Kündigungsfrist (Text)">
              <Inp aria-label="Kündigungsfrist Text" value={form.kuendigungsfristText} onChange={(e) => setz("kuendigungsfristText", e.target.value)} />
            </Field>
            <Field label="Währung (ISO)">
              <Inp aria-label="Währung" maxLength={3} value={form.waehrung} onChange={(e) => setz("waehrung", e.target.value.toUpperCase())} />
            </Field>
          </div>

          <div className="c15-zahl-form-reihe">
            <Field
              label="Frischer Code aus der Authenticator-App (2FA)"
              hint="Der Code wird nach dem Absenden sofort verworfen."
              fehler={zweifaktorFehler}
            >
              <Inp
                {...CODEFELD}
                aria-label="Zweiter Faktor für Betreiberstammdaten"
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

          <div className="c15-zahl-aktionen">
            <Btn kind="primary" size="sm" type="submit" disabled={laeuft}>Stammdaten speichern</Btn>
          </div>
        </form>
      )}
    </section>
  );
}
