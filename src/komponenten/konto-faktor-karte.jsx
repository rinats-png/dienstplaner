/* ==========================================================================
   KONTO-2FA-STATUSKARTE (OPT-4 / FN:Z22) — Crystal 1.5

   Zeigt in der Konto-Anmeldung den aktuellen 2FA-Sitzungsstand, erlaubt das
   Abfragen des genauen Serverstands (Aktiv, Pflicht, verbleibende
   Wiederherstellungscodes) nach Passwortbestätigung und erklärt in einem
   <Fenster>-Dialog (keine nativen alert/confirm/prompt), warum der zweite
   Faktor am Benutzerkonto aus Rücksprung- und Aussperrschutz (BE-2 A1) nicht
   online abgeschaltet werden kann (stattdessen Gerätewechsel oder
   Offline-Übergabe durch den Betreiber).

   Keine Geheimnisse, keine Codes, kein Browser-Speicher; 0 Inline-Stile.
   ========================================================================== */
import { useState } from "react";
import "../crystal15/konto-faktor.css";
import { AUSWEISFELD } from "../lib/eingabefelder.js";
import { HILFE_MAIL } from "../kontakt.js";
import { Fenster } from "../ansichten/fenster.jsx";

const WENIG_CODES = 2;

export function KontoFaktorStatusKarte({ api, email, zweifaktorSitzung = false, onEinrichten = null }) {
  const [pruefOffen, setPruefOffen] = useState(false);
  const [passwort, setPasswort] = useState("");
  const [stand, setStand] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [abschaltDialog, setAbschaltDialog] = useState(false);

  const standText = stand
    ? stand.aktiv
      ? "Eingerichtet und aktiv"
      : stand.ausstehend
        ? "Einrichtung begonnen (noch nicht bestätigt)"
        : "Nicht eingerichtet"
    : zweifaktorSitzung
      ? "Mit zweitem Faktor angemeldet"
      : "Ohne zweiten Faktor angemeldet";

  const wenigCodes = !!(stand && stand.aktiv && typeof stand.wiederherstellungUebrig === "number"
    && stand.wiederherstellungUebrig <= WENIG_CODES);
  const codesErneuernNoetig = !!(stand && stand.aktiv && stand.wiederherstellungNeuNoetig === true);
  const aktiv = stand ? stand.aktiv === true : zweifaktorSitzung === true;

  const pruefen = async (e) => {
    if (e) e.preventDefault();
    if (laeuft || !passwort || typeof api.faktorStand !== "function") return;
    setLaeuft(true);
    setFehler(null);
    const pw = passwort;
    setPasswort("");
    try {
      const d = await api.faktorStand(email, pw);
      setStand({
        aktiv: d.aktiv === true,
        ausstehend: d.ausstehend === true,
        wiederherstellungUebrig: typeof d.wiederherstellungUebrig === "number" ? d.wiederherstellungUebrig : 0,
        wiederherstellungNeuNoetig: d.wiederherstellungNeuNoetig === true,
        pflicht: d.pflicht === true,
        wechselPflicht: d.wechselPflicht === true,
      });
      setPruefOffen(false);
    } catch (x) {
      setFehler(x && x.message ? x.message : "Der Status ließ sich gerade nicht abfragen.");
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <section className="c15-k2fa-karte" aria-label="Zwei-Faktor-Schutz des Benutzerkontos" data-konto-faktor-karte="">
      <div className="c15-k2fa-kopf">
        <span className="c15-k2fa-titel">Zwei-Faktor-Schutz (TOTP)</span>
        <span
          className={`c15-k2fa-status ${aktiv ? "c15-k2fa-status-aktiv" : "c15-k2fa-status-offen"}`}
          data-konto-faktor-status={stand ? (stand.aktiv ? "aktiv" : stand.ausstehend ? "ausstehend" : "aus") : (zweifaktorSitzung ? "sitzung-aktiv" : "sitzung-ohne")}
        >
          {standText}
        </span>
      </div>

      {!stand && (
        <p className="c15-k2fa-text">
          {zweifaktorSitzung
            ? "Diese Anmeldung wurde mit deinem zweiten Faktor bestätigt. Unten kannst du Wiederherstellungscodes erneuern oder das Gerät wechseln."
            : "Für Leitungs- und Planungszugänge kann ein zweiter Faktor Pflicht sein. Prüfe hier den Status oder starte die Einrichtung."}
        </p>
      )}

      {stand && (
        <ul className="c15-k2fa-liste" role="status" aria-live="polite" data-konto-faktor-details="">
          <li>Pflichtstatus: {stand.pflicht ? "Pflicht für dieses Konto" : "Optional (derzeit keine Pflicht)"}</li>
          {stand.aktiv && (
            <li data-konto-faktor-uebrig={String(stand.wiederherstellungUebrig)}>
              Wiederherstellungscodes übrig: {stand.wiederherstellungUebrig}
            </li>
          )}
        </ul>
      )}

      {stand && stand.wechselPflicht && (
        <p className="c15-k2fa-warnung" role="status" data-konto-faktor-wechsel-pflicht="">
          Dieser Faktor wurde vom Betreiber übergeben. Bitte wechsle jetzt sofort das Gerät.
        </p>
      )}

      {(wenigCodes || codesErneuernNoetig) && (
        <p className="c15-k2fa-warnung" role="status" data-konto-faktor-wh-warnung="">
          {codesErneuernNoetig
            ? "Deine Wiederherstellungscodes nutzen ein älteres Format. Bitte erzeuge mit deinem aktuellen App-Code neue Codes."
            : "Du hast nur noch wenige Wiederherstellungscodes übrig. Erzeuge rechtzeitig neue Codes."}
        </p>
      )}

      {pruefOffen && (
        <form className="c15-k2fa-form" onSubmit={pruefen} noValidate data-konto-faktor-stand-form="">
          <label htmlFor="konto-faktor-stand-pw" className="c15-k2fa-label">
            Passwort zur Statusabfrage
          </label>
          <input
            id="konto-faktor-stand-pw"
            className="c15-k2fa-feld"
            {...AUSWEISFELD}
            value={passwort}
            onChange={(e) => setPasswort(e.target.value)}
          />
          <div className="c15-k2fa-aktionen">
            <button
              type="submit"
              className="c15-k2fa-knopf c15-k2fa-knopf-primaer"
              disabled={laeuft || !passwort}
            >
              {laeuft ? "Wird geprüft …" : "Status abfragen"}
            </button>
            <button
              type="button"
              className="c15-k2fa-link"
              onClick={() => { setPruefOffen(false); setPasswort(""); setFehler(null); }}
            >
              Abbrechen
            </button>
          </div>
        </form>
      )}

      {fehler && <p className="c15-k2fa-fehler" role="alert">{fehler}</p>}

      <div className="c15-k2fa-aktionen">
        {!pruefOffen && typeof api.faktorStand === "function" && (
          <button
            type="button"
            className="c15-k2fa-knopf"
            data-konto-faktor-stand-start=""
            onClick={() => { setPruefOffen(true); setFehler(null); }}
          >
            {stand ? "Status aktualisieren" : "Status & Codes prüfen"}
          </button>
        )}
        {!aktiv && typeof onEinrichten === "function" && (
          <button
            type="button"
            className="c15-k2fa-knopf c15-k2fa-knopf-primaer"
            data-konto-faktor-karte-einrichten=""
            onClick={onEinrichten}
          >
            Zweiten Faktor einrichten
          </button>
        )}
        {aktiv && (
          <button
            type="button"
            className="c15-k2fa-link"
            data-konto-faktor-abschalten-info=""
            onClick={() => setAbschaltDialog(true)}
          >
            Faktor abschalten?
          </button>
        )}
      </div>

      {abschaltDialog && (
        <Fenster titel="Zweiten Faktor abschalten?" breit={480} onClose={() => setAbschaltDialog(false)}>
          <div className="c15-k2fa-dialog" data-konto-faktor-abschalten-dialog="">
            <p>
              Einmal aktiviert, lässt sich der zweite Faktor für Benutzerkonten nicht über das Netz abschalten.
              So bleibt dein Konto auch bei einem zurückgespielten Datenstand geschützt (BE-2 A1 Rücksprung- und Aussperrschutz).
            </p>
            <ul className="c15-k2fa-dialog-liste">
              <li>
                <strong>Neues Smartphone:</strong> Nutze darunter „Gerät für den zweiten Faktor wechseln“ — mit Passwort und Code aus der bisherigen App.
              </li>
              <li>
                <strong>Gerät und Wiederherstellungscodes verloren:</strong> Wende dich an den Betreiber unter{" "}
                <a href={`mailto:${HILFE_MAIL}`} className="c15-k2fa-dialog-mail">{HILFE_MAIL}</a>{" "}
                für eine geprüfte Offline-Übergabe.
              </li>
            </ul>
            <div className="c15-k2fa-dialog-fuss">
              <button
                type="button"
                className="c15-k2fa-knopf c15-k2fa-knopf-primaer"
                onClick={() => setAbschaltDialog(false)}
              >
                Verstanden
              </button>
            </div>
          </div>
        </Fenster>
      )}
    </section>
  );
}
