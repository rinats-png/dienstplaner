/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useCallback, useEffect, useRef } from "react";
import { darf } from "../lib/berechtigung.js";
import * as SP from "../speicher.js";
import { Card, CardHead, Lab, Btn, Field, Inp, Sel, Pill } from "../ui/bausteine.jsx";
import { Hinweisband } from "../gestalt/ansichten.jsx";
import { Fenster } from "./fenster.jsx";
import { C } from "../farben.js";
import { fDatum } from "../lib/datum.js";
import { lade } from "../lib/download.js";

/* ==========================================================================
   AUSSTIEGSSICHERHEIT
   Wer seine Dienstplanung auf ein System stellt, muss jederzeit vollständig
   wieder herauskommen. Diese Ansicht beantwortet die Frage nach der
   Abhängigkeit vom Anbieter — bevor sie im Vertragsgespräch gestellt wird.
   ========================================================================== */
/* ==========================================================================
   SICHERUNG AUSSER HAUS

   Die Datenmitnahme gibt CSV-Dateien aus. Gut zum Weiterverarbeiten,
   ungeeignet als Sicherung: Sie läuft im Browser, sie braucht einen
   Menschen, der daran denkt, und sie gibt nicht alles her.

   Eine Sicherung, die im selben Haus liegt wie das Original, ist keine.
   Für eine außer Haus braucht es zwei Dinge: eine vollständige Datei und
   einen Weg, sie ohne Browser zu holen.

   Der Sicherungsschlüssel darf genau eines — lesen. Er kann nichts ändern,
   nichts löschen und sich nicht anmelden. Damit lässt sich ein nächtliches
   Skript einrichten, ohne einen Zugang aus der Hand zu geben, der den
   Betrieb umschreiben könnte.
   ========================================================================== */

/* Was der Umfang eines Schlüssels hergibt, entscheidet der Server (sicherungen.mjs EXPORT_PERSON: „leitung“ für
   „betrieb“, „sicherung“ für „personal“). Die Texte hier beschreiben den Unterschied beider Kataloge. „betrieb“ ist
   NICHT frei von Personenbezug: Namen, Kontaktdaten und weitere Stammdaten stehen darin. */
const NUR_PERSONAL = "Bankverbindung, Steuer-ID, Sozialversicherungsangaben, Lohn und Gehalt, Notfallkontakt, "
  + "Zusatzurlaub bei Schwerbehinderung, Urlaub beim Vorarbeitgeber und persönliche App-Einstellungen";
const STAMM = "Dienstplan und Betriebseinstellungen sowie den Personalstamm mit Namen, Kontaktdaten, Anschrift, "
  + "Geburtsdatum, Personalnummer, Urlaub, Qualifikationen, Einschränkungen (auch Schwerbehinderung und Mutterschutz) und Notizen";
const UMFANG_KURZ = { betrieb: "ohne Bank- und Lohnangaben", personal: "mit Bank- und Lohnangaben",
  bisher: "mit Bank- und Lohnangaben (älterer Schlüssel)" };
const ARCHIV_FORMATE = ["aes-256", "7z-aes-256", "zip-aes-256", "age", "gpg"];
const UEBERGABE_KANAELE = ["email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich", "centric_in_app"];
const ZWEITER_WEG_KANAELE = ["email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich"];
const FREIGABE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const GEHEIM_HINWEIS_RE = /\b(?:passwort|password|kennwort|passphrase|secret|geheimnis|token)\s*[:=]/i;

function pilotExportFreigabeStatus(richtlinie, freigabe) {
  if (!richtlinie || typeof richtlinie !== "object") return { ok: true, fehler: [] };
  const fehler = [];
  const berechtigte = Array.isArray(richtlinie.exportberechtigte) ? richtlinie.exportberechtigte : [];
  const personId = String(freigabe.berechtigtePersonId || "").trim();
  if (!personId || !berechtigte.some((b) => b && b.id === personId)) {
    fehler.push("Bitte eine ausdrücklich exportberechtigte Person auswählen.");
  }
  const betreiberRef = String(freigabe.betreiberRef || "").trim();
  if (freigabe.betreiberAbwicklung !== true || !betreiberRef || !FREIGABE_ID_RE.test(betreiberRef)) {
    fehler.push("Bitte die Betreiber-Abwicklung (#31) bestätigen und eine gültige Betreiber-Referenz angeben.");
  } else if (GEHEIM_HINWEIS_RE.test(betreiberRef)) {
    fehler.push("Die Betreiber-Referenz darf keine Passwörter oder Geheimnisse enthalten.");
  }
  const primaer = String(freigabe.primaerKanal || "").trim().toLowerCase();
  const zweit = String(freigabe.bestaetigungsKanal || "").trim().toLowerCase();
  if (!UEBERGABE_KANAELE.includes(primaer)) fehler.push("Bitte den primären Kanal wählen.");
  if (!ZWEITER_WEG_KANAELE.includes(zweit)) fehler.push("Bitte den zweiten Kontaktweg wählen.");
  if (primaer && zweit && primaer === zweit) {
    fehler.push("Der zweite Kontaktweg muss sich vom primären Kanal unterscheiden.");
  }
  const ref = String(freigabe.bestaetigungsRef || "").trim();
  if (!ref || !FREIGABE_ID_RE.test(ref)) {
    fehler.push("Bitte eine gültige Nachweiskennung des zweiten Kontaktwegs angeben.");
  } else if (GEHEIM_HINWEIS_RE.test(ref)) {
    fehler.push("Die Nachweiskennung darf keine Passwörter oder Geheimnisse enthalten.");
  }
  if (freigabe.zweiterKontaktwegBestaetigt !== true) {
    fehler.push("Bitte die Bestätigung über den zweiten Kontaktweg abhaken.");
  }
  return { ok: fehler.length === 0, fehler };
}

function Wahl({ wert, aktiv, onWahl, children }) {
  return (
    <label style={{ display: "flex", gap: 9, alignItems: "flex-start", minHeight: 28, cursor: "pointer",
      fontSize: 13.5, lineHeight: 1.5 }}>
      <input type="radio" name="sk-umfang" value={wert} checked={aktiv} onChange={() => onWahl(wert)}
        style={{ width: 18, height: 18, margin: "1px 0 0", flexShrink: 0, accentColor: C.accent }} />
      <span>{children}</span>
    </label>);
}

/** Was der gewählte Schlüssel enthält und was nicht — steht vor dem Anlegen. */
function Inhalt({ umfang }) {
  const personal = umfang === "personal";
  return (
    <div data-sk-inhalt={umfang} style={{ padding: "12px 14px", borderRadius: "var(--r)", marginBottom: 14,
      border: `1px solid ${C.lineSoft}`, background: C.flaecheStill, fontSize: 13, lineHeight: 1.6, maxWidth: "72ch" }}>
      <p style={{ margin: "0 0 6px" }}><strong>Enthalten:</strong> {STAMM}.
        {personal ? ` Zusätzlich: ${NUR_PERSONAL}.` : ""}</p>
      {personal
        ? <p style={{ margin: 0 }}><strong>Nicht enthalten:</strong> Zugangsdaten und geheime Verweise.</p>
        : (<>
          <p style={{ margin: "0 0 6px" }}><strong>Nicht enthalten:</strong> {NUR_PERSONAL}; außerdem Zugangsdaten und geheime Verweise.</p>
          <p style={{ margin: 0, fontWeight: 600 }}>Als Sicherung zur Wiederherstellung ist diese Ausgabe unvollständig.</p>
        </>)}
    </div>);
}

function FaktorAnleitung() {
  return (
    <div data-sk-faktor-anleitung="" style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.6, marginBottom: 14, maxWidth: "72ch" }}>
      <p style={{ margin: "0 0 6px" }}>Für diesen Umfang braucht dein Zugang einen zweiten Faktor (Authenticator-App).
        Noch nicht eingerichtet? Melde dich ab und richte ihn ein:</p>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        <li>Mit Zugangscode: auf der Anmeldeseite beim Zugangscode „Zweiten Faktor einrichten oder verwalten“ wählen.</li>
        <li>Mit E-Mail und Passwort: anmelden und den Arbeitsbereich wählen; verlangt CENTRIC dort den zweiten Faktor,
          führt „Zweiten Faktor einrichten“ durch die Schritte. Dafür ist ein Ersteinrichtungscode nötig (für die Leitung
          vom Betreiber). Erscheint dieser Schritt nicht, wende dich an den Betreiber.</li>
      </ul>
    </div>);
}

export function SicherungAusserHaus({ sitz, melde, demo = false }) {
  const istDemo = demo === true || !!(sitz && sitz.demo === true)
    || (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()?.demo === true);
  const [schluessel, setSchluessel] = useState([]);
  const [widerrufen, setWiderrufen] = useState([]);
  const [info, setInfo] = useState({ aktiv: 0, grenze: 5, standardTage: 90, warnung: "" });
  const [neu, setNeu] = useState(null);
  const [tage, setTage] = useState(90);
  const [laeuft, setLaeuft] = useState(false);
  const [umfang, setUmfang] = useState("betrieb");
  const [zweck, setZweck] = useState("");
  const [anmerkung, setAnmerkung] = useState("");
  const [code, setCode] = useState("");
  const [fehler, setFehler] = useState(null);
  const [ladeFehler, setLadeFehler] = useState(null);
  const [widerrufZiel, setWiderrufZiel] = useState(null);
  const [widerruft, setWiderruft] = useState(false);
  const pilotRichtlinie = sitz && sitz.mandant && sitz.mandant.pilotRichtlinie && typeof sitz.mandant.pilotRichtlinie === "object"
    ? sitz.mandant.pilotRichtlinie : null;
  const vorgabeUebergabe = pilotRichtlinie && pilotRichtlinie.exportUebergabe && typeof pilotRichtlinie.exportUebergabe === "object"
    ? pilotRichtlinie.exportUebergabe : null;
  const standardZweiterKanal = pilotRichtlinie && ZWEITER_WEG_KANAELE.includes(pilotRichtlinie.zweiterKontaktwegKanal)
    ? pilotRichtlinie.zweiterKontaktwegKanal : "telefon";
  const [pilotFreigabe, setPilotFreigabe] = useState(() => ({
    betreiberAbwicklung: false,
    betreiberRef: "",
    berechtigtePersonId: "",
    primaerKanal: "centric_in_app",
    bestaetigungsKanal: standardZweiterKanal,
    bestaetigungsRef: "",
    zweiterKontaktwegBestaetigt: false,
  }));
  const pilotMandantId = sitz && sitz.mandant && sitz.mandant.id ? sitz.mandant.id : "";
  const pilotKey = pilotRichtlinie ? `${pilotMandantId}|${standardZweiterKanal}` : "";
  const pilotKeyRef = useRef(pilotKey);
  useEffect(() => {
    if (pilotKeyRef.current === pilotKey) return;
    pilotKeyRef.current = pilotKey;
    setPilotFreigabe({
      betreiberAbwicklung: false,
      betreiberRef: "",
      berechtigtePersonId: "",
      primaerKanal: "centric_in_app",
      bestaetigungsKanal: standardZweiterKanal,
      bestaetigungsRef: "",
      zweiterKontaktwegBestaetigt: false,
    });
  }, [pilotKey, standardZweiterKanal]);
  const pilotStatus = pilotRichtlinie ? pilotExportFreigabeStatus(pilotRichtlinie, pilotFreigabe) : { ok: true, fehler: [] };
  const setzePilotFeld = (feld, wert) => setPilotFreigabe((alt) => ({ ...alt, [feld]: wert }));
  const [uebergabeModus, setUebergabeModus] = useState((vorgabeUebergabe && vorgabeUebergabe.modus) || "centric_download");
  const [verschluesselung, setVerschluesselung] = useState((vorgabeUebergabe && vorgabeUebergabe.verschluesselung) || "age");
  const [archivKanal, setArchivKanal] = useState((vorgabeUebergabe && vorgabeUebergabe.archivUebermittlungsKanal) || "email");
  const [passwortKanal, setPasswortKanal] = useState((vorgabeUebergabe && vorgabeUebergabe.passwortUebermittlungsKanal) || "signal");
  const [passwortGetrennterWeg, setPasswortGetrennterWeg] = useState(vorgabeUebergabe ? vorgabeUebergabe.passwortGetrennterWeg === true : false);
  const widerruftRef = useRef(false);
  const aktivRef = useRef(true);
  const darfEs = darf(sitz, "org.edit");

  const laden = useCallback(() => {
    if (!darfEs || istDemo) return;
    setLadeFehler(null);
    SP.schluesselUebersicht().then((u) => {
      if (!aktivRef.current || !u || typeof u !== "object") return;
      setLadeFehler(null);
      setSchluessel(Array.isArray(u.schluessel) ? u.schluessel.filter((k) => k && typeof k === "object") : []);
      setWiderrufen(Array.isArray(u.widerrufen) ? u.widerrufen.filter((k) => k && typeof k === "object") : []);
      setInfo({ aktiv: u.aktiv ?? 0, grenze: u.grenze ?? 5, standardTage: u.standardTage ?? 90, warnung: u.warnung || "",
        zwecke: Array.isArray(u.zwecke) ? u.zwecke.filter((z) => z && typeof z === "object") : [] });
    }).catch((e) => {
      if (aktivRef.current) setLadeFehler(String((e && e.message) || "Abruf fehlgeschlagen."));
    });
  }, [darfEs, istDemo]);
  useEffect(() => {
    aktivRef.current = true;
    laden();
    return () => { aktivRef.current = false; };
  }, [laden]);

  if (!darfEs) return null;
  const zweckText = (id) => { const z = (info.zwecke || []).find((x) => x.id === id); return z ? ` · ${z.text}` : ""; };

  const archivNichtVerfuegbar = uebergabeModus === "verschluesseltes_archiv";
  const archivUngueltig = archivNichtVerfuegbar && (
    !ARCHIV_FORMATE.includes(verschluesselung)
    || !UEBERGABE_KANAELE.includes(archivKanal)
    || !UEBERGABE_KANAELE.includes(passwortKanal)
    || archivKanal === passwortKanal
    || passwortGetrennterWeg !== true
  );

  const ausgeben = async () => {
    if (istDemo || archivUngueltig || archivNichtVerfuegbar || !pilotStatus.ok) {
      if (archivNichtVerfuegbar) {
        melde("Ein verschlüsseltes Archiv wird derzeit ausschließlich separat durch den Betreiber bereitgestellt.");
      }
      return;
    }
    setLaeuft(true);
    try {
      const basisOpt = vorgabeUebergabe && vorgabeUebergabe.modus && vorgabeUebergabe.modus !== "centric_download"
        ? { uebergabeModus: "centric_download" }
        : {};
      const freigabeOpt = pilotRichtlinie
        ? {
          betreiberAbwicklung: pilotFreigabe.betreiberAbwicklung === true,
          betreiberRef: pilotFreigabe.betreiberRef.trim(),
          berechtigtePersonId: pilotFreigabe.berechtigtePersonId,
          primaerKanal: pilotFreigabe.primaerKanal,
          bestaetigungsKanal: pilotFreigabe.bestaetigungsKanal,
          bestaetigungsRef: pilotFreigabe.bestaetigungsRef.trim(),
          zweiterKontaktwegBestaetigt: pilotFreigabe.zweiterKontaktwegBestaetigt === true,
        }
        : {};
      const opt = { ...basisOpt, ...freigabeOpt };
      const d = Object.keys(opt).length ? await SP.vollausgabe(opt) : await SP.vollausgabe();
      const marke = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      if (lade(`centric-vollausgabe-${marke}.json`, JSON.stringify(d, null, 2),
        "application/json;charset=utf-8")) melde("Vollausgabe heruntergeladen (unverschlüsseltes JSON).");
    } catch (e) {
      const hinweise = Array.isArray(e && e.daten && e.daten.hinweise)
        ? e.daten.hinweise.filter((h) => typeof h === "string" && h.trim()).join(" ")
        : "";
      const basis = String((e && e.message) || e);
      melde(hinweise && !basis.includes(hinweise) ? `${basis} (${hinweise})` : basis);
    }
    finally { setLaeuft(false); }
  };

  const personal = umfang === "personal";
  const zwecke = (info.zwecke || []).filter((z) => z.umfang === "personal");
  const gewaehlt = personal ? zwecke.find((z) => z.id === zweck) : (info.zwecke || []).find((z) => z.id === "datensicherung");
  const hoechst = (gewaehlt && gewaehlt.hoechstTage) || 180;
  const anlassFehlt = zweck === "einzelfall" && !anmerkung.trim();
  const unvollstaendig = personal && (!gewaehlt || anlassFehlt);
  /* Die Laufzeit folgt der Wahl: Standard, höchstens das, was der Zweck erlaubt. */
  const laufzeitNeu = (z) => setTage(Math.min(info.standardTage, (z && z.hoechstTage) || 180));
  const umfangWaehlen = (u) => { setUmfang(u); setZweck(""); setAnmerkung(""); setCode(""); setFehler(null); laufzeitNeu(null); };
  const zweckWaehlen = (id) => { setZweck(id); setFehler(null); laufzeitNeu(zwecke.find((z) => z.id === id)); };

  const anlegen = async () => {
    setLaeuft(true); setFehler(null);
    try {
      const d = await SP.schluesselAnlegen(tage, personal
        ? { umfang, zweck, ...(anmerkung.trim() ? { anmerkung: anmerkung.trim() } : {}),
          ...(code.trim() ? { zweifaktor: code.trim() } : {}) }
        : { umfang });
      setNeu(d);
      laden();
    } catch (e) { setFehler(String(e.message || e)); melde(String(e.message || e)); laden(); }
    finally { setCode(""); setLaeuft(false); }   // ein Code aus der App gilt nur einmal
  };

  const befehl = (k) => `curl -fsS -H "Authorization: Bearer ${k}" \\\n  `
    + `${window.location.origin}/api/vollausgabe \\\n  `
    + `-o centric-$(date +%F).json`;

  return (
    <Card>
      <CardHead right={<Lab>{ladeFehler ? "Stand nicht geladen" : `${info.aktiv} von ${info.grenze} aktiv`}</Lab>}>
        Sicherung außer Haus</CardHead>
      <div style={{ padding: 22 }}>
        {ladeFehler && (
          <Hinweisband ton="warn" role="alert" style={{ marginBottom: 16 }}
            aktion={<Btn size="sm" type="button" onClick={laden}>Erneut laden</Btn>}>
            <span data-sk-ladefehler="">Sicherungsschlüssel konnten nicht geladen werden: {ladeFehler}</span>
          </Hinweisband>)}
        <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6, margin: "0 0 16px", maxWidth: "72ch" }}>
          Eine Sicherung, die im selben Haus liegt wie das Original, ist keine.
          Die Vollausgabe fasst den Betrieb in einer Datei zusammen. Der Download
          hier enthält keine Bank-, Steuer-, Sozialversicherungs- und Lohnangaben
          und ist deshalb zur Wiederherstellung unvollständig.
        </p>

        <div data-export-uebergabe="" style={{ display: "grid", gap: 10, maxWidth: 480, marginBottom: 16 }}>
          <Lab>Übergabeweg für die Vollausgabe (#31–#32)</Lab>
          {pilotRichtlinie && (
            <div data-pilot-vollausgabe-freigabe="" style={{ display: "grid", gap: 10 }}>
              <div role="note" style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
                Exportberechtigte: {Array.isArray(pilotRichtlinie.exportberechtigte) ? pilotRichtlinie.exportberechtigte.map((b) => b.id).join(", ") : "—"}
                {pilotRichtlinie.zweiterKontaktwegKanal ? ` · 2. Kontaktweg: ${pilotRichtlinie.zweiterKontaktwegKanal}` : ""}
                {pilotRichtlinie.vertragsempfaenger ? ` · Vertragsempfänger: ${pilotRichtlinie.vertragsempfaenger.id}` : ""}
                {" — Bei Pilot-Richtlinie verlangt der Server die Betreiber-Abwicklung (#31) und Bestätigung über einen zweiten Kontaktweg. Den maßgeblichen Zeitstempel bestaetigtAm setzt der Server."}
              </div>
              <Field label="Ausdrücklich exportberechtigte Person">
                <Sel value={pilotFreigabe.berechtigtePersonId} onChange={(e) => setzePilotFeld("berechtigtePersonId", e.target.value)}
                  aria-label="Exportberechtigte Person">
                  <option value="">{Array.isArray(pilotRichtlinie.exportberechtigte) && pilotRichtlinie.exportberechtigte.length ? "— Person wählen —" : "— Keine hinterlegt —"}</option>
                  {(Array.isArray(pilotRichtlinie.exportberechtigte) ? pilotRichtlinie.exportberechtigte : []).map((b) => (
                    <option key={b.id} value={b.id}>{`${b.id} (${b.kanal})`}</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Betreiber-Abwicklungsreferenz (#31)" hint="Neutrale Vorgangs- oder Ticketkennung der Betreiber-Abwicklung, kein Passwort.">
                <Inp value={pilotFreigabe.betreiberRef} onChange={(e) => setzePilotFeld("betreiberRef", e.target.value)}
                  maxLength={120} placeholder="z. B. export-2027-01" aria-label="Betreiber-Abwicklungsreferenz" />
              </Field>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
                <input type="checkbox" checked={pilotFreigabe.betreiberAbwicklung === true}
                  onChange={(e) => setzePilotFeld("betreiberAbwicklung", e.target.checked)} />
                <span>Abwicklung über den Betreiber liegt vor (#31).</span>
              </label>
              <Field label="Primärer Kanal">
                <Sel value={pilotFreigabe.primaerKanal} onChange={(e) => setzePilotFeld("primaerKanal", e.target.value)}
                  aria-label="Primärer Kanal der Exportfreigabe">
                  {UEBERGABE_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}
                </Sel>
              </Field>
              <Field label="Zweiter, getrennter Kontaktweg">
                <Sel value={pilotFreigabe.bestaetigungsKanal} onChange={(e) => setzePilotFeld("bestaetigungsKanal", e.target.value)}
                  aria-label="Zweiter Kontaktweg der Exportfreigabe">
                  {ZWEITER_WEG_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}
                </Sel>
              </Field>
              <Field label="Nachweiskennung des zweiten Kontaktwegs" hint="Neutrale Ticket- oder Gesprächsreferenz, kein Passwort.">
                <Inp value={pilotFreigabe.bestaetigungsRef} onChange={(e) => setzePilotFeld("bestaetigungsRef", e.target.value)}
                  maxLength={120} placeholder="z. B. rueckruf-2027-01" aria-label="Nachweiskennung des zweiten Kontaktwegs" />
              </Field>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
                <input type="checkbox" checked={pilotFreigabe.zweiterKontaktwegBestaetigt === true}
                  onChange={(e) => setzePilotFeld("zweiterKontaktwegBestaetigt", e.target.checked)} />
                <span>Bestätigung über den zweiten, getrennten Kontaktweg liegt vor.</span>
              </label>
              {!pilotStatus.ok && (
                <div role="note" style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
                  Solange diese Angaben unvollständig sind, bleibt „Vollausgabe herunterladen“ deaktiviert. {pilotStatus.fehler[0]}
                </div>
              )}
            </div>
          )}
          <Field label="Übergabeart">
            <Sel value={uebergabeModus} onChange={(e) => setUebergabeModus(e.target.value)} aria-label="Übergabeart der Vollausgabe">
              <option value="centric_download">Direkt-Download in CENTRIC (unverschlüsseltes JSON, bevorzugt)</option>
              <option value="verschluesseltes_archiv">Verschlüsseltes Archiv (separat über Betreiber)</option>
            </Sel>
          </Field>
          {uebergabeModus === "verschluesseltes_archiv" && (<>
            <Field label="Archiv-Verschlüsselung">
              <Sel value={verschluesselung} onChange={(e) => setVerschluesselung(e.target.value)} aria-label="Archiv-Verschlüsselung">
                {ARCHIV_FORMATE.map((f) => <option key={f} value={f}>{f}</option>)}
              </Sel>
            </Field>
            <Field label="Kanal für das Archiv">
              <Sel value={archivKanal} onChange={(e) => setArchivKanal(e.target.value)} aria-label="Archiv-Übermittlungskanal">
                {UEBERGABE_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}
              </Sel>
            </Field>
            <Field label="Kanal für das Passwort (getrennt)">
              <Sel value={passwortKanal} onChange={(e) => setPasswortKanal(e.target.value)} aria-label="Passwort-Übermittlungskanal">
                {UEBERGABE_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}
              </Sel>
            </Field>
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
              <input type="checkbox" checked={passwortGetrennterWeg} onChange={(e) => setPasswortGetrennterWeg(e.target.checked)} />
              <span>Passwort wird über einen getrennten Kanal übermittelt (niemals hier eingeben).</span>
            </label>
            {archivUngueltig && (
              <div role="alert" style={{ fontSize: 12.5, color: C.danger, lineHeight: 1.5 }}>
                Für ein verschlüsseltes Archiv müssen Archiv- und Passwortkanal verschieden sein und der getrennte Weg bestätigt werden.
              </div>
            )}
            <Hinweisband ton="warn" role="note">
              Kein direkter Archiv-Download über diese Oberfläche (<code>409 ARCHIV_VERSCHLUESSELUNG_NICHT_AKTIV</code>):{" "}
              <code>GET /api/vollausgabe</code> liefert ausschließlich unverschlüsseltes JSON. Ein verschlüsseltes Archiv mit
              getrenntem Passwortweg (#32) wird ausschließlich separat durch den Betreiber bereitgestellt.
            </Hinweisband>
          </>)}
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 20 }}>
          <Btn kind="primary" disabled={laeuft || istDemo || archivUngueltig || archivNichtVerfuegbar || !pilotStatus.ok} onClick={ausgeben}>
            {laeuft ? "Läuft …" : archivNichtVerfuegbar ? "Verschlüsseltes Archiv nur über Betreiber" : "Vollausgabe herunterladen"}</Btn>
          {istDemo && <span role="note" data-sk-demo-hinweis="" style={{ fontSize: 12.5, color: C.dim }}>
            Im Vorführbetrieb nicht verfügbar.</span>}
        </div>

        <div style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 18 }}>
          <Lab style={{ marginBottom: 8 }}>Ohne Browser — für ein nächtliches Skript</Lab>
          <p style={{ fontSize: 13, color: C.dim, lineHeight: 1.6, margin: "0 0 14px", maxWidth: "72ch" }}>
            Ein Sicherungsschlüssel darf ausschließlich lesen. Er kann nichts
            ändern, nichts löschen und sich nicht anmelden. Er erscheint genau
            einmal — danach ist nur noch der Hashwert gespeichert.
          </p>

          {neu && (
            <div style={{ padding: "14px 16px", borderRadius: "var(--r)", marginBottom: 16,
              background: C.okLight, border: `1px solid ${C.ok}44` }}>
              <div style={{ fontSize: 14, fontWeight: 640, marginBottom: 8 }}>
                Schlüssel angelegt ({UMFANG_KURZ[neu.umfang] || UMFANG_KURZ.betrieb}) — gültig bis {fDatum(neu.gueltigBis.slice(0, 10))}</div>
              <code style={{ display: "block", fontFamily: "ui-monospace, monospace",
                fontSize: 12.5, wordBreak: "break-all", background: C.flaeche,
                padding: "9px 11px", borderRadius: "var(--v4-r-klein)", marginBottom: 10 }}>{neu.schluessel}</code>
              <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 8 }}>
                Jetzt notieren. Er wird nicht wieder angezeigt.</div>
              <pre tabIndex={0} role="region" aria-label="Befehl für das Skript" style={{ margin: 0, padding: "10px 12px", borderRadius: "var(--v4-r-klein)",
                background: C.flaecheStill, color: C.text, border: `1px solid ${C.lineSoft}`, fontSize: 12,
                overflowX: "auto", lineHeight: 1.5 }}>{befehl(neu.schluessel)}</pre>
            <div style={{ fontSize: 12.5, color: C.dim, margin: "6px 0 10px", lineHeight: 1.5 }}>
              Wichtig: <code>-f</code> lässt curl bei einem Fehler (zum Beispiel 401, Schlüssel widerrufen) mit einem Fehlercode
              enden und keine Datei schreiben. Werte den Exit-Code in deinem Skript aus und lass dich warnen, wenn er nicht 0 ist.</div>
              <div style={{ marginTop: 10 }}>
                <Btn size="sm" onClick={() => setNeu(null)}>Verstanden, ausblenden</Btn></div>
            </div>)}

          <fieldset style={{ border: 0, padding: 0, margin: "0 0 12px", display: "grid", gap: 6 }}>
            <legend style={{ fontSize: 12.5, fontWeight: 600, color: C.dim, marginBottom: 6, padding: 0 }}>
              Was soll der Schlüssel ausgeben?</legend>
            <Wahl wert="betrieb" aktiv={!personal} onWahl={umfangWaehlen}>Betrieb ohne Bank- und Lohnangaben</Wahl>
            <Wahl wert="personal" aktiv={personal} onWahl={umfangWaehlen}>Mit allen Personaldaten, auch Bank- und Lohnangaben</Wahl>
          </fieldset>
          <Inhalt umfang={umfang} />

          {personal && (<>
            <FaktorAnleitung />
            <div style={{ display: "grid", gap: 12, maxWidth: 420, marginBottom: 14 }}>
              <Field label="Zweck">
                <Sel value={zweck} onChange={(e) => zweckWaehlen(e.target.value)}>
                  <option value="">Bitte wählen …</option>
                  {zwecke.map((z) => <option key={z.id} value={z.id}>{z.text}</option>)}
                </Sel></Field>
              {gewaehlt && (
                <div role="note" data-sk-zweck-folge="" style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
                  Höchstens {hoechst} Tage gültig. {gewaehlt.wiederkehrend
                    ? "Die Beschäftigten bekommen keine Mitteilung."
                    : "Beim Anlegen bekommt jede aktive Person des Betriebs eine Mitteilung in der App. Der Anlass steht nicht darin."}
                </div>)}
              {gewaehlt && (
                <Field label={zweck === "einzelfall" ? "Anlass (Pflicht)" : "Anlass (freiwillig)"} hint="Höchstens 120 Zeichen. Sichtbar in der Schlüsselliste.">
                  <Inp value={anmerkung} maxLength={120} onChange={(e) => setAnmerkung(e.target.value)} /></Field>)}
              <Field label="Code aus der Authenticator-App" hint="Sechs Ziffern, jeder Code gilt einmal. Kurz nach einer Bestätigung darf das Feld leer bleiben.">
                <Inp value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={7}
                  onChange={(e) => setCode(e.target.value)} /></Field>
            </div>
          </>)}

          <div className="c15-feld-zeile" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-start",
            marginBottom: 16 }}>
            <Field label="Gültig für Tage" hint={`Standard ${Math.min(info.standardTage, hoechst)} Tage, höchstens ${hoechst}.`}>
              <Inp type="number" min={1} max={hoechst} value={tage} style={{ width: 110 }}
                onChange={(e) => setTage(Number(e.target.value))} /></Field>
            <Btn disabled={laeuft || info.aktiv >= info.grenze || unvollstaendig} onClick={anlegen}>Schlüssel anlegen</Btn>
          </div>
          {fehler && (
            <div role="alert" data-sk-fehler="" style={{ fontSize: 13, color: C.danger, marginBottom: 12, lineHeight: 1.5 }}>{fehler}</div>)}
          {info.aktiv >= info.grenze && (
            <div role="status" style={{ fontSize: 12.5, color: C.dim, marginBottom: 12 }}>
              Es gibt schon {info.grenze} aktive Schlüssel. Widerrufe einen, den du nicht mehr brauchst; es wird nichts automatisch gelöscht.</div>)}
          {info.warnung && (
            <div role="note" style={{ fontSize: 12.5, color: C.dim, marginBottom: 12, lineHeight: 1.5 }}>{info.warnung}</div>)}
          {widerrufen.length > 0 && (
            <div role="alert" style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                Widerrufene Schlüssel — Sicherungen mit diesen Schlüsseln laufen nicht mehr. Lege einen neuen Schlüssel an und trage ihn in der Sicherung ein.</div>
              {widerrufen.map((k, i) => (
                <div key={k.kennung || `wid-${i}`} className="karte-still" style={{ display: "flex", gap: 12, alignItems: "center",
                  padding: "8px 13px", marginBottom: 6, flexWrap: "wrap", borderRadius: "var(--r)" }}>
                  <code style={{ fontFamily: "ui-monospace, monospace", fontSize: 12.5 }}>{k.kennung}…</code>
                  <span style={{ fontSize: 12.5, color: C.dim, flex: 1, minWidth: 160 }}>{k.text}</span>
                  <Pill size="sm" tone="danger">widerrufen</Pill>
                </div>))}
            </div>)}

          {schluessel.length > 0 && (<div>
            {schluessel.map((k, i) => (
              <div key={k.kennung || `schl-${i}`} className="karte-still" style={{ display: "flex", gap: 12,
                alignItems: "center", padding: "10px 13px", marginBottom: 7, flexWrap: "wrap", borderRadius: "var(--r)" }}>
                <code style={{ fontFamily: "ui-monospace, monospace", fontSize: 12.5 }}>
                  {k.kennung}…</code>
                <span style={{ fontSize: 12.5, color: C.dim, flex: 1, minWidth: 160 }}>
                  angelegt {fDatum(String(k.angelegt).slice(0, 10))}
                  {UMFANG_KURZ[k.umfang] ? ` · ${UMFANG_KURZ[k.umfang]}` : ""}
                  {zweckText(k.zweck)}{k.anmerkung ? ` · ${k.anmerkung}` : ""}</span>
                <Pill size="sm" tone={k.abgelaufen ? "danger" : "ok"}>
                  {k.abgelaufen ? "abgelaufen" : `bis ${fDatum(k.gueltigBis.slice(0, 10))}`}</Pill>
                <Btn size="sm" kind="danger" onClick={() => setWiderrufZiel(k)}>Widerrufen</Btn>
              </div>))}
          </div>)}
        </div>
      </div>
      {widerrufZiel && (
        <Fenster titel="Sicherungsschlüssel widerrufen?" breit={460}
          onClose={() => { if (!widerruftRef.current) setWiderrufZiel(null); }}>
          <div style={{ padding: "14px 24px 24px", display: "grid", gap: 16 }}>
            <p style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.6 }}>
              Der Schlüssel <code>{widerrufZiel.kennung}…</code> wird sofort ungültig. Ein Skript,
              das ihn benutzt, sichert danach nichts mehr.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <Btn kind="quiet" disabled={widerruft} onClick={() => setWiderrufZiel(null)}>Abbrechen</Btn>
              <Btn kind="danger" disabled={widerruft} aria-busy={widerruft ? "true" : undefined} onClick={async () => {
                if (widerruftRef.current) return;
                widerruftRef.current = true;
                setWiderruft(true);
                const kennung = widerrufZiel.kennung;
                try { await SP.schluesselWiderrufen(kennung); melde("Widerrufen."); laden(); }
                catch (e) { melde(String(e.message || e)); laden(); }
                finally { widerruftRef.current = false; setWiderruft(false); setWiderrufZiel(null); }
              }}>{widerruft ? "Wird widerrufen …" : "Schlüssel widerrufen"}</Btn>
            </div>
          </div>
        </Fenster>)}
    </Card>);
}
