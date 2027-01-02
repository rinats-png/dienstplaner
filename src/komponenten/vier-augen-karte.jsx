/* Variante C (Betreiberentscheidung 01.01.2027): Karte „Vier-Augen-Prinzip bei der Lohnabrechnung“ im Bereich
   Lohnabrechnung und Freigaben. Selbstverwaltung durch Betriebsleitung/berechtigte Verantwortliche (org.edit); alle
   Regeln (Voraussetzungen, Wirksamkeit, Schutz laufender Vorgänge) entscheidet und prüft allein der Server — die Karte
   zeigt und sendet nur. Fehlt die Antwort, bleibt die Karte leer (fail-closed). */
import { useEffect, useState, useCallback } from "react";
import { C } from "../farben.js";
import { Card, CardHead, Btn, Sel, Inp, Pill } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";

const WIRKSAM = [
  { id: "sofort", label: "Sofort für neue Abschlussvorgänge" },
  { id: "naechsterMonat", label: "Ab dem nächsten Abrechnungsmonat" },
  { id: "monat", label: "Ab einem frei gewählten künftigen Monat" },
];
const text = (x) => (typeof x === "string" ? x : "");
const zeitpunkt = (iso) => {
  const d = new Date(text(iso));
  return Number.isFinite(d.getTime()) ? d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
};
const monatText = (ym) => {
  const m = /^(\d{4})-(\d{2})$/.exec(text(ym));
  return m ? `${m[2]}/${m[1]}` : text(ym);
};
const aktionText = (a) => ({ zurueckgenommen: "Vormerkung zurückgenommen", vorgemerkt: "Änderung vorgemerkt", wirksam: "Wirksam geworden" }[a] || "Änderung");
const statusText = (v) => (v === true ? "Aktiviert" : v === false ? "Deaktiviert" : "");

export function VierAugenKarte({ akt }) {
  const [a, setA] = useState(null);
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState(null);
  const [aktiv, setAktiv] = useState(true);
  const [wirksam, setWirksam] = useState("sofort");
  const [ab, setAb] = useState("");
  const [grund, setGrund] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [ok, setOk] = useState("");

  const laden = useCallback(async () => {
    if (!akt || !akt.vierAugenLaden) return;
    try {
      const d = await akt.vierAugenLaden();
      setA(d && typeof d === "object" ? d : null);
      setFehler(null);
    } catch (e) {
      setA(null);
      setFehler(e && e.message === "nicht-angemeldet"
        ? { text: "Ihre Anmeldung ist abgelaufen. Bitte melden Sie sich neu an." }
        : { text: (e && e.message) || "Die Einstellung ließ sich nicht laden. Bitte laden Sie die Seite neu." });
    } finally { setLaedt(false); }
  }, [akt]);
  useEffect(() => { laden(); }, [laden]);
  useEffect(() => { if (a) setAktiv(a.aktiv !== true); }, [a && a.aktiv, a && a.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const senden = async (rumpf) => {
    if (laeuft) return;
    setLaeuft(true); setFehler(null); setOk("");
    try {
      const erg = await akt.vierAugenSetzen(rumpf);
      if (erg && erg.ansicht) setA(erg.ansicht); else await laden();
      setGrund("");
      setOk(rumpf.zuruecknehmen ? "Die Vormerkung wurde zurückgenommen."
        : (erg && erg.ansicht && erg.ansicht.vormerkung) ? "Die Änderung ist vorgemerkt." : "Die Einstellung ist gespeichert.");
    } catch (e) {
      if (e && e.message === "nicht-angemeldet") setFehler({ text: "Ihre Anmeldung ist abgelaufen. Bitte melden Sie sich neu an und versuchen Sie es noch einmal." });
      else if (e && e.status === 403) setFehler({ text: "Dafür fehlt Ihnen die Berechtigung. Wenden Sie sich an die Betriebsleitung." });
      else if (e && e.status === 409) {
        const vsErr = (e.voraussetzungen && typeof e.voraussetzungen === "object")
          ? e.voraussetzungen
          : (e.ansicht && e.ansicht.voraussetzungen && typeof e.ansicht.voraussetzungen === "object" ? e.ansicht.voraussetzungen : null);
        const fehlend = vsErr && Array.isArray(vsErr.fehlend) ? vsErr.fehlend : [];
        const ersteLoesung = fehlend.length > 0 && text(fehlend[0].loesung) ? text(fehlend[0].loesung) : "";
        setFehler({ text: e.message, fehlend, loesung: ersteLoesung ? "" : text(e.loesung), berechtigung: e.code === "VIERAUGEN_VORAUSSETZUNG" });
        if (e.ansicht && typeof e.ansicht === "object") setA(e.ansicht);
        else await laden();
      } else setFehler({ text: (e && e.message) || "Die Änderung ließ sich nicht speichern." });
    } finally { setLaeuft(false); }
  };

  const speichern = () => {
    const rumpf = { aktiv, wirksam };
    if (wirksam === "monat") {
      if (!/^\d{4}-\d{2}$/.test(ab)) { setFehler({ text: "Bitte wählen Sie den Monat, ab dem die Änderung gelten soll." }); return; }
      rumpf.ab = ab;
    }
    if (grund.trim()) rumpf.begruendung = grund.trim().slice(0, 500);
    senden(rumpf);
  };
  const zurBerechtigung = () => { if (akt && akt.ansichtOeffnen) akt.ansichtOeffnen("personal"); };
  const zuRollenUndRechte = () => { if (akt && akt.ansichtOeffnen) akt.ansichtOeffnen("betrieb"); };

  if (laedt) return <Card data-vier-augen="laedt" style={{ marginBottom: 18 }}><CardHead>Vier-Augen-Prinzip bei der Lohnabrechnung</CardHead><p className="leise" style={{ padding: "0 24px 18px" }}>Wird geladen …</p></Card>;
  if (!a) return fehler ? <Card data-vier-augen="fehler" style={{ marginBottom: 18 }}><CardHead>Vier-Augen-Prinzip bei der Lohnabrechnung</CardHead><p role="alert" style={{ padding: "0 24px 18px", margin: 0 }}>{fehler.text}</p></Card> : null;

  const vor = a.vormerkung && typeof a.vormerkung === "object" ? a.vormerkung : null;
  const vs = a.voraussetzungen && typeof a.voraussetzungen === "object" ? a.voraussetzungen : { erfuellt: false, fehlend: [] };
  const fehlend = Array.isArray(vs.fehlend) ? vs.fehlend : [];
  const berechtigte = Array.isArray(a.berechtigte) ? a.berechtigte : [];
  const opt = a.optionen || {};
  const auswirkung = Array.isArray(a.auswirkung) ? a.auswirkung : [];
  const protokoll = Array.isArray(a.protokoll) ? a.protokoll : [];
  const darfAendern = a.darfAendern === true;
  const einschalten = aktiv === true;
  const blockiert = einschalten && vs.erfuellt !== true;

  return (
    <Card data-vier-augen="" style={{ marginBottom: 18 }}>
      <CardHead right={<Pill ton={a.aktiv ? "ok" : "neutral"}>{statusText(a.aktiv === true)}</Pill>}>Vier-Augen-Prinzip bei der Lohnabrechnung</CardHead>
      <div style={{ padding: "4px 24px 22px", display: "grid", gap: 16, minWidth: 0 }}>
        <p style={{ margin: 0 }}>Eine zweite berechtigte Person muss den Lohnexport und die vorgesehenen abrechnungsrelevanten Korrekturen bestätigen.</p>
        <p className="leise" style={{ margin: 0 }} data-vier-augen-status="">
          {a.aktiv ? "Das Vier-Augen-Prinzip ist aktiviert" : "Das Vier-Augen-Prinzip ist deaktiviert"}{zeitpunkt(a.seit) ? ` (seit ${zeitpunkt(a.seit)})` : ""}.
          {" "}Abgeschlossene Monate, Exportnachweise und bereits laufende Abschlussvorgänge bleiben unverändert: Für sie gilt die Regel, die beim Start des Vorgangs galt.
        </p>

        {vor && (
          <div role="status" data-vier-augen-vormerkung="" style={{ border: `1px solid ${C.lineSoft}`, borderRadius: "var(--v4-r-klein)", padding: "12px 16px" }}>
            <strong>Vorgemerkt: {vor.aktiv ? "Aktivieren" : "Deaktivieren"}</strong>
            <div className="leise">{text(vor.wirksamText) || (vor.ab ? `Ab ${monatText(vor.ab)}` : "")}
              {vor.von && vor.von.name ? ` · vorgemerkt von ${vor.von.name}` : ""}{zeitpunkt(vor.am) ? ` am ${zeitpunkt(vor.am)}` : ""}</div>
            {text(vor.begruendung) && <div className="leise">Begründung: {vor.begruendung}</div>}
            {darfAendern && <div style={{ marginTop: 10 }}><Btn size="sm" onClick={() => senden({ zuruecknehmen: true })} disabled={laeuft}>Vormerkung zurücknehmen</Btn></div>}
          </div>
        )}

        <div data-vier-augen-berechtigte="">
          <strong>Berechtigte Personen für die zweite Freigabe</strong>
          {berechtigte.length === 0 ? <p className="leise" style={{ margin: "4px 0 0" }}>Derzeit ist keine Person berechtigt.</p> : (
            <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
              {berechtigte.map((p) => (
                <li key={String(p.id)}>{text(p.name) || "Person"}{text(p.rolle) ? ` (${p.rolle})` : ""}
                  {p.verfuegbar === false ? ` – derzeit nicht verfügbar${text(p.grund) ? `: ${p.grund}` : ""}` : ""}</li>))}
            </ul>)}
          <p className="leise" style={{ margin: "6px 0 0" }}>Nötig sind mindestens {Number(vs.benoetigt) || 2} verschiedene, verfügbare Personen; verfügbar: {Number(vs.verfuegbar) || 0}.</p>
        </div>

        {!vs.erfuellt && fehlend.length > 0 && (
          <div role="status" data-vier-augen-fehlend="">
            <strong>Das fehlt noch, damit Sie das Vier-Augen-Prinzip aktivieren können</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
              {fehlend.map((f, i) => <li key={text(f.code) || i}>{text(f.text)}{text(f.loesung) ? <div className="leise">So lösen Sie das: {f.loesung}</div> : null}</li>)}
            </ul>
            <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn size="sm" onClick={zurBerechtigung}>Zur Berechtigungsverwaltung</Btn>
              <Btn size="sm" kind="quiet" onClick={zuRollenUndRechte}>Rollen und Rechte</Btn>
            </div>
          </div>
        )}

        {Number(a.laufendeVorgaenge) > 0 && <p className="leise" style={{ margin: 0 }}>Aktuell laufen {a.laufendeVorgaenge} Abschlussvorgänge. Sie behalten die Regel, die beim Start galt.</p>}
        {auswirkung.length > 0 && (
          <div data-vier-augen-auswirkung=""><strong>Das bedeutet für Sie</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>{auswirkung.map((t, i) => <li key={i}>{text(t)}</li>)}</ul></div>)}

        {darfAendern ? (
          <form onSubmit={(e) => { e.preventDefault(); speichern(); }} data-vier-augen-formular="" style={{ display: "grid", gap: 12 }}>
            <strong>{vor ? "Vorgemerkte Änderung anpassen" : "Einstellung ändern"}</strong>
            <label style={{ display: "grid", gap: 4 }}>Vier-Augen-Prinzip
              <Sel value={einschalten ? "an" : "aus"} onChange={(e) => setAktiv(e.target.value === "an")} aria-label="Vier-Augen-Prinzip">
                <option value="an">Aktiviert</option><option value="aus">Deaktiviert</option></Sel></label>
            <label style={{ display: "grid", gap: 4 }}>Ab wann soll das gelten?
              <Sel value={wirksam} onChange={(e) => setWirksam(e.target.value)} aria-label="Ab wann soll das gelten">
                {WIRKSAM.filter((w) => w.id === "sofort" || (w.id === "naechsterMonat" ? !!opt.naechsterMonat : !!opt.monatMin)).map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</Sel></label>
            {wirksam === "naechsterMonat" && opt.naechsterMonat && <span className="leise">Gilt ab {monatText(opt.naechsterMonat)}.</span>}
            {wirksam === "monat" && (
              <label style={{ display: "grid", gap: 4 }}>Monat
                <Inp type="month" value={ab} min={text(opt.monatMin)} max={text(opt.monatMax)} onChange={(e) => setAb(e.target.value)} aria-label="Monat, ab dem die Änderung gilt" /></label>)}
            {wirksam === "sofort" && <span className="leise">Gilt für alle Abschlussvorgänge, die ab jetzt neu beginnen – auch im laufenden Monat.</span>}
            <label style={{ display: "grid", gap: 4 }}>Begründung (freiwillig)
              <Inp value={grund} maxLength={500} onChange={(e) => setGrund(e.target.value)} aria-label="Begründung, freiwillig" /></label>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Btn kind="primary" onClick={speichern} disabled={laeuft || blockiert}>{vor ? "Vormerkung ändern" : "Speichern"}</Btn>
            </div>
            {blockiert && <span className="leise">Aktivieren ist erst möglich, wenn die oben genannten Voraussetzungen erfüllt sind.</span>}
          </form>
        ) : <p className="leise" style={{ margin: 0 }}>Änderungen sind nur der Betriebsleitung oder ausdrücklich berechtigten Verantwortlichen möglich.</p>}

        {ok && <p role="status" style={{ margin: 0 }}>{ok}</p>}
        {fehler && (
          <div role="alert" data-vier-augen-fehler="">
            <p style={{ margin: 0 }}>{fehler.text}</p>
            {fehler.loesung && <p className="leise" style={{ margin: "4px 0 0" }}>So lösen Sie das: {fehler.loesung}</p>}
            {Array.isArray(fehler.fehlend) && fehler.fehlend.map((f, i) => <p key={i} className="leise" style={{ margin: "4px 0 0" }}>{text(f.text)} {text(f.loesung)}</p>)}
            {fehler.berechtigung && (
              <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Btn size="sm" onClick={zurBerechtigung}>Zur Berechtigungsverwaltung</Btn>
                <Btn size="sm" kind="quiet" onClick={zuRollenUndRechte}>Rollen und Rechte</Btn>
              </div>)}
          </div>)}

        <div data-vier-augen-protokoll="">
          <strong>Protokoll der Änderungen</strong>
          {protokoll.length === 0 ? <p className="leise" style={{ margin: "4px 0 0" }}>Noch keine Änderungen.</p> : (
            <Scrollbereich label="Protokoll Vier-Augen-Prinzip, Tabelle">
              <table className="raster" aria-label="Protokoll Vier-Augen-Prinzip" style={{ width: "100%" }}>
                <thead><tr><th scope="col">Zeitpunkt</th><th scope="col">Person</th><th scope="col">Änderung</th><th scope="col">Gilt ab</th><th scope="col">Begründung</th></tr></thead>
                <tbody>{protokoll.map((p, i) => (
                  <tr key={`${p.version}-${i}`}>
                    <td>{zeitpunkt(p.am)}</td><td>{p.von && p.von.name ? p.von.name : ""}</td>
                    <td>{aktionText(p.aktion)}: {statusText(p.alt)}{p.alt != null && p.neu != null ? " → " : ""}{statusText(p.neu)}</td>
                    <td>{text(p.wirksamAb) ? (/^\d{4}-\d{2}$/.test(p.wirksamAb) ? monatText(p.wirksamAb) : (zeitpunkt(p.wirksamAb) || p.wirksamAb)) : "sofort"}</td>
                    <td>{text(p.begruendung)}</td></tr>))}</tbody>
              </table>
            </Scrollbereich>)}
        </div>
      </div>
    </Card>
  );
}
