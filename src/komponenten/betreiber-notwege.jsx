/* ==========================================================================
   W8-B: Betreiber-Notwege in der Konsole (unter „Selbststarts“ über lohnfreigabe-freigaben.jsx).

   1. <VertretungBetreiberKarte />: Rückrufweg aus den Vertragsunterlagen hinterlegen und
      verifizierten Vier-Augen-Rückruf zu einer Benennung vermerken (POST /api/vertretung/
      rueckrufweg-hinterlegen und /api/vertretung/rueckruf-vermerken).
   2. <DatenrettungNotwegKarte />: Dokumentierten Notweg „datenrettung“ an einem offenen
      Klärungsfall mit Leitungsauftrag oder Integritätsbefund vermerken (keine Genehmigung;
      POST /api/korrektur-betreiberfreigabe mit notweg: "datenrettung").

   Nur vorhandene Bausteine (Card, CardHead, Field, Inp, Btn, Lab) und CODEFELD; ohne
   Inline-Stile, ohne Form- oder Farbliterale. Jeder Code gilt nur einmal und wird nach jeder
   Anfrage geleert.
   ========================================================================== */
import { useState } from "react";
import * as SP from "../speicher.js";
import { Card, CardHead, Field, Inp, Btn, Lab } from "../ui/bausteine.jsx";
import { CODEFELD } from "../lib/eingabefelder.js";

const schalterAusFehler = (e) => !!(e && e.status === 404 && e.message === "Unbekannter Weg.");
const fehlerText = (e) => (e && typeof e.message === "string" && e.message ? e.message : String(e));

/**
 * Betreiberkarte für die hinterlegte Vertretung (Rückrufweg hinterlegen & Rückruf vermerken).
 * @param {{ api?: any, offenVorgabe?: boolean, ausVorgabe?: boolean, fehlerVorgabe?: string | null }} [p]
 */
export function VertretungBetreiberKarte({ api = SP, offenVorgabe = false, ausVorgabe = false, fehlerVorgabe = null } = {}) {
  const [offen, setOffen] = useState(offenVorgabe);
  const [aus, setAus] = useState(ausVorgabe);
  const [bestand, setBestand] = useState("");
  const [mandantId, setMandantId] = useState("");
  const [bezug, setBezug] = useState("");
  const [person, setPerson] = useState("");
  const [wegCode, setWegCode] = useState("");
  const [wegErgebnis, setWegErgebnis] = useState(null);
  const [wegFehler, setWegFehler] = useState(fehlerVorgabe);
  const [wegLaeuft, setWegLaeuft] = useState(false);

  const [benennungId, setBenennungId] = useState("");
  const [rueckrufwegId, setRueckrufwegId] = useState("");
  const [rueckrufCode, setRueckrufCode] = useState("");
  const [rueckrufErgebnis, setRueckrufErgebnis] = useState(null);
  const [rueckrufFehler, setRueckrufFehler] = useState(null);
  const [rueckrufLaeuft, setRueckrufLaeuft] = useState(false);

  const hinterlegen = async (ev) => {
    ev.preventDefault();
    if (wegLaeuft) return;
    const c = wegCode.trim();
    setWegFehler(null);
    setWegErgebnis(null);
    if (!c) {
      setWegFehler("Bitte einen aktuellen 6-stelligen Code aus der Authenticator-App eingeben.");
      return;
    }
    setWegLaeuft(true);
    try {
      const r = await api.vertretungRueckrufwegHinterlegen({
        bestand: bestand.trim(),
        mandantId: mandantId.trim(),
        bezug: bezug.trim(),
        person: person.trim(),
        zweifaktor: c,
      });
      setWegErgebnis(r);
      setBezug("");
      setPerson("");
    } catch (e) {
      if (schalterAusFehler(e)) setAus(true);
      else setWegFehler(fehlerText(e));
    } finally {
      setWegCode("");
      setWegLaeuft(false);
    }
  };

  const vermerken = async (ev) => {
    ev.preventDefault();
    if (rueckrufLaeuft) return;
    const c = rueckrufCode.trim();
    setRueckrufFehler(null);
    setRueckrufErgebnis(null);
    if (!c) {
      setRueckrufFehler("Bitte einen aktuellen 6-stelligen Code aus der Authenticator-App eingeben.");
      return;
    }
    setRueckrufLaeuft(true);
    try {
      const r = await api.vertretungRueckrufVermerken({
        id: benennungId.trim(),
        rueckrufweg: rueckrufwegId.trim(),
        zweifaktor: c,
      });
      setRueckrufErgebnis(r);
    } catch (e) {
      if (schalterAusFehler(e)) setAus(true);
      else setRueckrufFehler(fehlerText(e));
    } finally {
      setRueckrufCode("");
      setRueckrufLaeuft(false);
    }
  };

  const wegBereit = !wegLaeuft && bestand.trim() && mandantId.trim() && bezug.trim() && person.trim() && wegCode.trim();
  const vermerkBereit = !rueckrufLaeuft && benennungId.trim() && rueckrufwegId.trim() && rueckrufCode.trim();

  return (
    <Card data-vertretung-betreiber="">
      <CardHead right={<Lab>Betreiber · 2FA</Lab>}>Vertretung: Rückrufweg und Rückruf</CardHead>
      {aus ? (
        <p role="status" className="leise notweg-status" data-vertretung-aus="">
          Der Vertretungs-Rückrufweg ist derzeit nicht aktiviert.
        </p>
      ) : (
        <details className="notweg-details" open={offen} onToggle={(e) => setOffen(e.currentTarget.open)}>
          <summary>Rückrufweg hinterlegen oder Rückruf vermerken</summary>
          <div className="notweg-body">
          <p className="leise">
            Für den Verlustweg hinterlegt der Betreiber einen Telefon-Rückrufweg aus den Vertragsunterlagen
            (ohne Telefonnummer) und vermerkt später den verifizierten Rückruf. Beide Schritte brauchen den
            einzigen personengebundenen Betreiberzugang und je einen frischen Code aus der App.
          </p>

          <section className="notweg-abschnitt" aria-label="Rückrufweg hinterlegen">
            <Lab>Rückrufweg aus Vertragsunterlagen hinterlegen</Lab>
            <form className="notweg-form" onSubmit={hinterlegen} noValidate>
              <Field label="Datenraum (Kennung)" hint="Buchstaben, Ziffern, Bindestrich oder Unterstrich (3 bis 80 Zeichen).">
                <Inp value={bestand} maxLength={80} onChange={(e) => setBestand(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Betrieb (Kennung)" hint="Kennung des Betriebs im Datenraum.">
                <Inp value={mandantId} maxLength={120} onChange={(e) => setMandantId(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Vertragsbezug (Aktenzeichen)" hint="Verweis in die Vertragsunterlagen (1 bis 40 Zeichen), keine Telefonnummer.">
                <Inp value={bezug} maxLength={40} onChange={(e) => setBezug(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Pseudonyme Personenkennung" hint="Kennung der angerufenen berechtigten Person (1 bis 64 Zeichen), kein Name.">
                <Inp value={person} maxLength={64} onChange={(e) => setPerson(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Code aus der Authenticator-App (Rückrufweg hinterlegen)" hint="Frischer 6-stelliger Code aus der App; wird nach dem Absenden geleert.">
                <div className="notweg-code">
                  <Inp {...CODEFELD} value={wegCode} maxLength={16} onChange={(e) => setWegCode(e.target.value)} placeholder="6-stelliger Code" />
                </div>
              </Field>
              <Btn kind="primary" type="submit" disabled={!wegBereit}>Rückrufweg hinterlegen</Btn>
            </form>
            {wegFehler && <p role="alert" className="leise">{wegFehler}</p>}
            {wegErgebnis && wegErgebnis.id && (
              <p role="status" className="leise" data-rueckrufweg-id="">
                Rückrufweg hinterlegt. Kennung zum Weitergeben an die Leitung: <code>{wegErgebnis.id}</code>.
                Eine Leitung des Betriebs bestätigt den Weg; danach gilt die Karenz von sieben Tagen.
              </p>
            )}
          </section>

          <section className="notweg-abschnitt" aria-label="Verifizierten Rückruf vermerken">
            <Lab>Verifizierten Vier-Augen-Rückruf vermerken</Lab>
            <form className="notweg-form" onSubmit={vermerken} noValidate>
              <Field label="Kennung der Benennung" hint="Kennung der offenen Benennung (B-…).">
                <Inp value={benennungId} maxLength={40} onChange={(e) => setBenennungId(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Kennung des Rückrufwegs" hint="Unabhängig bestätigter Rückrufweg nach der Karenz (R-…).">
                <Inp value={rueckrufwegId} maxLength={40} onChange={(e) => setRueckrufwegId(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Code aus der Authenticator-App (Rückruf vermerken)" hint="Frischer 6-stelliger Code aus der App; wird nach dem Absenden geleert.">
                <div className="notweg-code">
                  <Inp {...CODEFELD} value={rueckrufCode} maxLength={16} onChange={(e) => setRueckrufCode(e.target.value)} placeholder="6-stelliger Code" />
                </div>
              </Field>
              <Btn kind="primary" type="submit" disabled={!vermerkBereit}>Rückruf vermerken</Btn>
            </form>
            {rueckrufFehler && <p role="alert" className="leise">{rueckrufFehler}</p>}
            {rueckrufErgebnis && (
              <p role="status" className="leise" data-rueckruf-vermerkt="">
                Rückruf zur Benennung <code>{rueckrufErgebnis.id}</code> vermerkt.{" "}
                {rueckrufErgebnis.hinweis || "Wirksam erst mit der Gegenzeichnung durch eine andere Leitung des Betriebs."}
              </p>
            )}
          </section>
          </div>
        </details>
      )}
    </Card>
  );
}

/**
 * Betreiberkarte für den dokumentierten Notweg „datenrettung“ an einem offenen Klärungsfall.
 * @param {{ api?: any, offenVorgabe?: boolean, ausVorgabe?: boolean, fehlerVorgabe?: string | null }} [p]
 */
export function DatenrettungNotwegKarte({ api = SP, offenVorgabe = false, ausVorgabe = false, fehlerVorgabe = null } = {}) {
  const [offen, setOffen] = useState(offenVorgabe);
  const [aus, setAus] = useState(ausVorgabe);
  const [mandantId, setMandantId] = useState("");
  const [personId, setPersonId] = useState("");
  const [datum, setDatum] = useState("");
  const [antragId, setAntragId] = useState("");
  const [grund, setGrund] = useState("");
  const [code, setCode] = useState("");
  const [ergebnis, setErgebnis] = useState(null);
  const [fehler, setFehler] = useState(fehlerVorgabe);
  const [laeuft, setLaeuft] = useState(false);

  const senden = async (ev) => {
    ev.preventDefault();
    if (laeuft) return;
    const c = code.trim();
    setFehler(null);
    setErgebnis(null);
    if (!c) {
      setFehler("Bitte einen aktuellen 6-stelligen Code aus der Authenticator-App eingeben.");
      return;
    }
    setLaeuft(true);
    try {
      const r = await api.korrekturBetreiberfreigabe({
        mandantId: mandantId.trim(),
        personId: personId.trim(),
        datum: datum.trim(),
        antragId: antragId.trim(),
        notweg: "datenrettung",
        grund: grund.trim(),
        zweifaktor: c,
      });
      setErgebnis(r);
      setGrund("");
    } catch (e) {
      if (schalterAusFehler(e)) setAus(true);
      else setFehler(fehlerText(e));
    } finally {
      setCode("");
      setLaeuft(false);
    }
  };

  const bereit = !laeuft && mandantId.trim() && personId.trim() && datum.trim() && antragId.trim() && grund.trim() && code.trim();
  const vermerk = ergebnis && ergebnis.antrag && ergebnis.antrag.datenrettung ? ergebnis.antrag.datenrettung : null;

  return (
    <Card data-datenrettung-notweg="">
      <CardHead right={<Lab>Betreiber · 2FA</Lab>}>Klärungsfall: Notweg Datenrettung</CardHead>
      {aus ? (
        <p role="status" className="leise notweg-status" data-datenrettung-aus="">
          Der Notweg Datenrettung ist derzeit nicht aktiviert.
        </p>
      ) : (
        <details className="notweg-details" open={offen} onToggle={(e) => setOffen(e.currentTarget.open)}>
          <summary>Notweg Datenrettung vermerken</summary>
          <div className="notweg-body">
          <p className="leise">
            Vermerkt an einem offenen Klärungsfall mit Leitungsauftrag oder Integritätsbefund den dokumentierten
            Notweg „datenrettung“. Dieser Weg genehmigt keinen Antrag — der Fall bleibt offen, Ist-Wert und
            beantragter Wert bleiben unverändert.
          </p>
          <form className="notweg-form" onSubmit={senden} noValidate>
            <Field label="Betrieb (Kennung)" hint="Kennung des betroffenen Betriebs.">
              <Inp value={mandantId} maxLength={120} onChange={(e) => setMandantId(e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Person (Kennung)" hint="Kennung der betroffenen Person am Klärungsfall.">
              <Inp value={personId} maxLength={120} onChange={(e) => setPersonId(e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Datum des Falls" hint="Kalendertag im Format JJJJ-MM-TT.">
              <Inp type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
            </Field>
            <Field label="Antrag oder Selbstauskunft (Kennung)" hint="Kennung des offenen Klärungsfalls.">
              <Inp value={antragId} maxLength={120} onChange={(e) => setAntragId(e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Begründung des Notwegs" hint={`Sachlicher Grund für die Datenrettung (${grund.trim().length} / 300 Zeichen, mindestens 40).`}>
              <Inp value={grund} maxLength={300} onChange={(e) => setGrund(e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Code aus der Authenticator-App (Notweg Datenrettung)" hint="Frischer 6-stelliger Code aus der App; wird nach dem Absenden geleert.">
              <div className="notweg-code">
                <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code" />
              </div>
            </Field>
            <Btn kind="primary" type="submit" disabled={!bereit}>Notweg Datenrettung vermerken</Btn>
          </form>
          {fehler && <p role="alert" className="leise">{fehler}</p>}
          {ergebnis && (
            <p role="status" className="leise" data-notweg-vermerkt="">
              Notweg „datenrettung“ für Fall <code>{(ergebnis.antrag && ergebnis.antrag.id) || antragId}</code> vermerkt
              {vermerk && vermerk.kriterium ? ` (Kriterium: ${vermerk.kriterium}${Array.isArray(vermerk.befunde) && vermerk.befunde.length ? ` · ${vermerk.befunde.join(", ")}` : ""})` : ""}.
              Keine Genehmigung — der Fall bleibt offen.
            </p>
          )}
          </div>
        </details>
      )}
    </Card>
  );
}
