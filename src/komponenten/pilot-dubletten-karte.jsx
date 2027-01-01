/* BE-25 / BE-22: Betreiberkarte für offene und entschiedene Pilot-Dublettenfälle.
   Streng betreiber- und 2FA-gebunden; die Listenansicht enthält keinerlei
   personenbezogene Daten (nur Fallkennung, Raum, Mandant, Merkmalsklassen,
   Status und Pilot-Verlauf). 0 Inline-Stile, 0 Farb-/Formliterale (nutzt c15-bgov-*). */
import { useState, useEffect, useCallback } from "react";
import * as SP from "../speicher.js";
import { Card, CardHead, Btn, Pill } from "../ui/bausteine.jsx";
import { CODEFELD } from "../lib/eingabefelder.js";
import { betreiberZugangPruefen } from "../lib/betreiber-zugang.js";

const STATUS_TON = {
  offen: "warn",
  genehmigt: "ok",
  abgelehnt: "danger",
};

const KLASSE_LABEL = {
  ustId: "USt-IdNr.",
  wirtschaftsId: "W-IdNr.",
  handelsregister: "Handelsregister",
  steuernummer: "Steuernummer",
  name: "Name (nur Hinweis)",
  domain: "Domain",
  adresse: "Anschrift (PLZ+Straße)",
  rechtsform_plz_ort: "Rechtsform+PLZ+Ort",
  vorpilot: "Früherer Pilot",
};

function zeitKurz(iso) {
  if (typeof iso !== "string" || !iso) return "—";
  return iso.replace("T", " ").slice(0, 16);
}

function klassenText(klassen) {
  if (!Array.isArray(klassen) || !klassen.length) return "—";
  return klassen.map((k) => KLASSE_LABEL[k] || k).join(", ");
}

export function PilotDublettenKarte({
  sitz,
  ladeListe = SP.pilotDubletten,
  oeffneFall = SP.pilotDubletteOeffnen,
  entscheideFall = SP.pilotDubletteEntscheiden,
  vorgabeListe = undefined,
  vorgabeOffen = null,
} = {}) {
  const zugang = betreiberZugangPruefen(sitz, { streng2fa: false });
  const [faelle, setFaelle] = useState(vorgabeListe === undefined ? null : vorgabeListe);
  const [offen, setOffen] = useState(vorgabeOffen);
  const [code, setCode] = useState("");
  const [grund, setGrund] = useState("");
  const [pilotTage, setPilotTage] = useState("");
  const [pilotNummer, setPilotNummer] = useState("");
  const [fehler, setFehler] = useState(null);
  const [hinweis, setHinweis] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const laden = useCallback(async () => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const erg = await ladeListe();
      setFaelle(erg && Array.isArray(erg.faelle) ? erg.faelle : []);
    } catch (e) {
      setFehler((e && e.message) || "Dublettenfälle konnten nicht geladen werden.");
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeListe]);

  useEffect(() => {
    if (!zugang.ok || vorgabeListe !== undefined) return;
    laden();
  }, [zugang.ok, vorgabeListe]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok) return null;

  const liste = Array.isArray(faelle) ? faelle.filter((f) => f && typeof f === "object") : [];
  const anzahlOffen = liste.filter((f) => f.status === "offen").length;

  const mitCode = async (aktion) => {
    const c = code.trim();
    setFehler(null);
    setHinweis(null);
    if (!c) {
      setFehler("Bitte zuerst einen frischen Code aus der Authenticator-App eingeben.");
      return;
    }
    setLaeuft(true);
    try {
      await aktion(c);
    } catch (e) {
      setFehler((e && e.message) || "Aktion konnte nicht ausgeführt werden.");
    } finally {
      setCode("");
      setLaeuft(false);
    }
  };

  const oeffnen = (fallId) => mitCode(async (c) => {
    const erg = await oeffneFall({ fallId, zweifaktor: c });
    setOffen(erg && erg.fall ? erg.fall : null);
    setGrund("");
    setPilotTage("");
    setPilotNummer("");
  });

  const entscheiden = (entscheidung) => mitCode(async (c) => {
    if (!offen || !offen.fallId) return;
    const g = grund.trim();
    if (g.length < 5 || g.includes("@")) {
      throw new Error("Bitte eine sachliche Begründung (5–200 Zeichen, ohne @/Personendaten) eingeben.");
    }
    const payload = {
      fallId: offen.fallId,
      entscheidung,
      grund: g,
      zweifaktor: c,
    };
    if (entscheidung === "genehmigen" && pilotTage.trim() !== "") {
      payload.pilotTage = Number(pilotTage.trim());
    }
    if (entscheidung === "genehmigen" && pilotNummer.trim() !== "") {
      payload.pilotNummer = Number(pilotNummer.trim());
    }
    await entscheideFall(payload);
    const id = offen.fallId;
    setOffen(null);
    setGrund("");
    setPilotTage("");
    setPilotNummer("");
    setHinweis(
      entscheidung === "genehmigen"
        ? `Fall ${id} genehmigt — Pilot wurde freigeschaltet.`
        : `Fall ${id} abgelehnt — der Datenraum bleibt unverändert bestehen.`,
    );
    await laden();
  });

  return (
    <Card data-pilot-dubletten="">
      <CardHead
        right={
          <div className="c15-bgov-aktionen">
            <Pill size="sm" tone={anzahlOffen > 0 ? "warn" : "ok"}>{anzahlOffen} offen</Pill>
            <Btn size="sm" disabled={laeuft} onClick={laden}>
              {laeuft ? "Lädt …" : "Neu laden"}
            </Btn>
          </div>
        }
      >
        Pilot-Dublettenprüfung (BE-25, 2FA-geschützt)
      </CardHead>

      <div className="c15-bgov-hinweis">
        Kein automatisches Ablehnen: reine Namensähnlichkeit sperrt keinen Pilotstart.
        Die Liste zeigt keine personenbezogenen Daten, keine E-Mail-Adressen und keine Steuerkennungen.
        Eine Ablehnung löscht niemals automatisch den Datenraum.
      </div>

      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}
      {hinweis && <div role="status" className="c15-bgov-ok">{hinweis}</div>}

      <div className="c15-bgov-zeile">
        <label className="c15-bgov-feld">
          <span>Frischer 2FA-Code (jeder Code gilt nur einmal)</span>
          <input
            className="inp"
            {...CODEFELD}
            value={code}
            maxLength={16}
            onChange={(ev) => setCode(ev.target.value)}
            placeholder="6-stelliger Code"
          />
        </label>
      </div>

      {!faelle && laeuft ? (
        <div className="c15-bgov-hinweis">Dublettenfälle werden geladen …</div>
      ) : liste.length === 0 ? (
        <div className="c15-bgov-hinweis">Keine offenen oder gespeicherten Dublettenfälle.</div>
      ) : (
        <div className="c15-bgov-verlauf">
          {liste.map((f) => (
            <div key={f.fallId} className="c15-bgov-verlauf-zeile">
              <div className="c15-bgov-schalter-kopf">
                <div className="c15-bgov-meta">
                  <strong className="c15-bgov-code">{f.fallId}</strong>
                  <Pill size="sm" tone={STATUS_TON[f.status]}>{f.status}</Pill>
                  <span>Raum: {f.raum}</span>
                  <span>Merkmale: {klassenText(f.merkmalKlassen)}</span>
                  <span>Treffer: {Number.isFinite(f.kandidatenAnzahl) ? f.kandidatenAnzahl : 0}</span>
                  <span>Erfasst: {zeitKurz(f.erstelltAm)}</span>
                </div>
                <Btn size="sm" disabled={laeuft} onClick={() => oeffnen(f.fallId)}>
                  Öffnen (2FA)
                </Btn>
              </div>
              {f.entscheidung && (
                <div className="c15-bgov-meta">
                  <span>Entscheidung: {f.entscheidung.aktion} ({zeitKurz(f.entscheidung.am)})</span>
                  <span>Grund: {f.entscheidung.grund || "—"}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {offen && (
        <div className="c15-bgov-schalter" data-pilot-dublette-detail={offen.fallId}>
          <div className="c15-bgov-schalter-kopf">
            <strong>Fall {offen.fallId} ({offen.raum} / {offen.mandantId})</strong>
            <Btn size="sm" onClick={() => setOffen(null)}>Schließen</Btn>
          </div>
          <div className="c15-bgov-meta">
            <Pill size="sm" tone={STATUS_TON[offen.status]}>{offen.status}</Pill>
            <span>Grund: {offen.grund}</span>
            <span>Merkmalsklassen: {klassenText(offen.merkmalKlassen)}</span>
            <span>Aufbewahrung bis: {zeitKurz(offen.loeschbarAb)}</span>
          </div>

          {Array.isArray(offen.kandidaten) && offen.kandidaten.length > 0 && (
            <ul className="c15-bgov-liste">
              {offen.kandidaten.map((k, idx) => (
                <li key={`${k.raum || "k"}-${idx}`}>
                  Raum {k.raum || "—"} ({k.mandantId || "—"}) · Merkmale: {klassenText(k.merkmalKlassen)} ·
                  {" "}Pilot-Status: {k.pilotHistorie ? k.pilotHistorie.status : "keiner"}
                  {k.pilotHistorie && k.pilotHistorie.seit ? ` (seit ${k.pilotHistorie.seit})` : ""}
                  {k.pilotHistorie && k.pilotHistorie.bis ? ` (bis ${k.pilotHistorie.bis})` : ""}
                </li>
              ))}
            </ul>
          )}

          {offen.status === "offen" && (
            <div className="c15-bgov-form">
              <div className="c15-bgov-form-reihe">
                <label className="c15-bgov-feld">
                  <span>Begründung (5–200 Zeichen, keine Personendaten/@)</span>
                  <input
                    className="inp"
                    value={grund}
                    maxLength={200}
                    onChange={(ev) => setGrund(ev.target.value)}
                    placeholder="Sachliche Begründung der Prüfung"
                  />
                </label>
                <label className="c15-bgov-feld">
                  <span>Pilotdauer in Tagen (optional, 1–365)</span>
                  <input
                    className="inp"
                    inputMode="numeric"
                    value={pilotTage}
                    maxLength={3}
                    onChange={(ev) => setPilotTage(ev.target.value)}
                    placeholder="Standard: 60"
                  />
                </label>
                <label className="c15-bgov-feld">
                  <span>Pilotnummer (optional, 1–10)</span>
                  <input
                    className="inp"
                    inputMode="numeric"
                    value={pilotNummer}
                    maxLength={2}
                    onChange={(ev) => setPilotNummer(ev.target.value)}
                    placeholder="optional"
                  />
                </label>
              </div>
              <div className="c15-bgov-aktionen">
                <Btn size="sm" disabled={laeuft} onClick={() => entscheiden("genehmigen")}>
                  Pilot genehmigen
                </Btn>
                <Btn size="sm" disabled={laeuft} onClick={() => entscheiden("ablehnen")}>
                  Pilot ablehnen (Raum bleibt)
                </Btn>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
