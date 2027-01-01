import { useEffect, useRef, useState } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Inp, Lab } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { Fortschritt } from "../gestalt/bausteine.jsx";
import { ROLLENBEZEICHNUNG } from "../lib/rollen.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";

/* ==========================================================================
   STAPELEINLADUNG (Schalter CENTRIC_EINLADUNG_STAPEL; server/lib/einladung-stapel.mjs)

   Die Leitung wählt mehrere oder alle Personen ohne Zugang und bestätigt einmal. Der Server arbeitet die Einladungen
   im Takt der Bremse ab und schickt die Links per E-Mail; hier steht nur der Fortschritt (x von y, Restzeit), die
   Fehlerübersicht je Person und Wiederholen, Abbrechen und Fortsetzen. Die Leitung sieht nie ein Token. Wer was darf,
   entscheidet der Server; ist der Weg abgeschaltet (404) oder fehlt die Berechtigung, bleibt die Karte weg.

   Ohne eigene Stilangaben: nur vorhandene Bausteine und Klassen.
   ========================================================================== */

/** Sichtbare Namen der Stände je Person in der Vorauswahl. */
export const STAND_TEXT = Object.freeze({
  einladbar: "kann eingeladen werden",
  "hat-zugang": "hat schon einen Zugang",
  "offene-einladung": "hat eine offene Einladung",
  "keine-adresse": "ohne E-Mail-Adresse (landet in der Fehlerübersicht)",
  "adresse-unbestaetigt": "Adresse noch nicht bestätigt (landet in der Fehlerübersicht)",
});
const POSTEN_TEXT = Object.freeze({ fehler: "Fehler", uebersprungen: "übersprungen", abgebrochen: "abgebrochen", vorschau: "Vorschau" });
const STATUS_TEXT = Object.freeze({ laeuft: "läuft", angehalten: "angehalten", fertig: "fertig", abgebrochen: "abgebrochen" });
const BESTAETIGUNG = Object.freeze({
  zweifaktor: { label: "Code aus der App", typ: "text" },
  zugangscode: { label: "Eigener Zugangscode", typ: "password" },
  passwort: { label: "Passwort", typ: "password" },
});
/** Mehr einzeln gewählte Personen passen nicht in eine Anfrage: dann „alle“ mit Ausnahmen. */
export const EINZELN_MAX = 200;

/** Restzeit als Text: „etwa 12 Minuten“, „etwa 2 Stunden 10 Minuten“. */
export function restText(sekunden) {
  if (!Number.isFinite(sekunden) || sekunden <= 0) return "gleich";
  const min = Math.max(1, Math.round(sekunden / 60));
  if (min < 60) return `etwa ${min} ${min === 1 ? "Minute" : "Minuten"}`;
  const h = Math.floor(min / 60), r = min % 60;
  return `etwa ${h} ${h === 1 ? "Stunde" : "Stunden"}${r ? ` ${r} Minuten` : ""}`;
}

/** Der Rumpf des Starts aus der Auswahl: einzeln bis EINZELN_MAX, sonst „alle“ ohne die Abgewählten. */
export function startRumpf(personen, gewaehlt, ersetzen) {
  const waehlbar = personen.filter((p) => p.stand !== "hat-zugang" && (ersetzen || p.stand !== "offene-einladung"));
  const ids = waehlbar.filter((p) => gewaehlt.has(p.id)).map((p) => p.id);
  if (!ids.length) return null;
  if (ids.length <= EINZELN_MAX) return { personIds: ids, ...(ersetzen ? { ersetzen: true } : {}) };
  const aus = waehlbar.filter((p) => !gewaehlt.has(p.id)).map((p) => p.id);
  if (aus.length > EINZELN_MAX) return { zuViel: true };
  return { alle: true, ausgenommen: aus, ...(ersetzen ? { ersetzen: true } : {}) };
}

/** Fortschritt, Zähler, Fehlerübersicht und die Knöpfe zum Steuern — reine Anzeige der Serverantwort. */
export function StapelAnzeige({ stapel, laeuft = false, onSteuern = () => {}, onLaden = () => {} }) {
  if (!stapel) return null;
  const z = stapel.zaehler || {};
  const posten = Array.isArray(stapel.posten) ? stapel.posten : [];
  const aktivStapel = stapel.status === "laeuft" || stapel.status === "angehalten";
  return (
    <div role="status" data-stapel-stand={stapel.status}>
      <Lab>Stapel {STATUS_TEXT[stapel.status] || stapel.status}: {stapel.bearbeitet} von {stapel.gesamt} bearbeitet</Lab>
      <Fortschritt wert={stapel.gesamt ? (stapel.bearbeitet / stapel.gesamt) * 100 : 100}
        label={`${stapel.bearbeitet} von ${stapel.gesamt} bearbeitet`} />
      <p className="leise" data-stapel-zaehler="">
        {z.gesendet || 0} gesendet{z.vorschau ? `, ${z.vorschau} in der Vorschau` : ""}{z.uebersprungen ? `, ${z.uebersprungen} übersprungen` : ""}
        {z.fehler ? `, ${z.fehler} mit Fehler` : ""}{z.wartet ? `, ${z.wartet} warten` : ""}{z.abgebrochen ? `, ${z.abgebrochen} abgebrochen` : ""}.
        {stapel.status === "laeuft" && stapel.restSekunden !== null && stapel.restSekunden !== undefined ? ` Noch ${restText(stapel.restSekunden)}.` : ""}</p>
      {stapel.modus && stapel.modus.art === "vorschau" && <p className="leise" data-stapel-vorschau="">{stapel.modus.text}</p>}
      {stapel.anhalt && <p role="alert" data-stapel-anhalt="">{stapel.anhalt.text || "Der Stapel wurde angehalten."}</p>}
      <div className="stapel-aktionen">
        {aktivStapel && <Btn size="sm" disabled={laeuft} onClick={() => onSteuern("abbrechen")} data-stapel-abbrechen="">Abbrechen</Btn>}
        {stapel.status === "angehalten" && <Btn size="sm" kind="primary" disabled={laeuft} onClick={() => onSteuern("fortsetzen")} data-stapel-fortsetzen="">Fortsetzen</Btn>}
        {(z.fehler || 0) > 0 && stapel.status !== "abgebrochen" && (
          <Btn size="sm" disabled={laeuft} onClick={() => onSteuern("wiederholen")} data-stapel-wiederholen="">Fehler wiederholen</Btn>)}
        <Btn size="sm" disabled={laeuft} onClick={onLaden}>Aktualisieren</Btn>
      </div>
      {posten.length > 0 && (
        <Scrollbereich label="Stapelübersicht, Tabelle">
        <table data-stapel-fehler="" className="raster-stapel">
          <caption>Übersicht je Person (ohne die, die ohne Besonderheit eingeladen wurden)</caption>
          <thead><tr><th scope="col">Person</th><th scope="col">Stand</th><th scope="col">Grund</th></tr></thead>
          <tbody>
            {posten.map((p, i) => (
              <tr key={(p && p.person && p.person.id) || i} data-stand={p && p.stand}>
                <td data-label="Person">{(p && p.person && p.person.name) || "Unbekannt"}</td>
                <td data-label="Stand">{POSTEN_TEXT[p && p.stand] || (p && p.stand)}{p && p.an ? ` · ${p.an}` : ""}</td>
                <td data-label="Grund">{(p && p.text) || ""}</td>
              </tr>))}
          </tbody>
        </table>
        </Scrollbereich>)}
    </div>);
}

/** Die Vorauswahl: wer lässt sich einladen, mit Stand je Person. Adressen stehen hier nie. */
export function StapelAuswahl({ vorschau, gewaehlt, ersetzen, frage = null, antwort = "", laeuft = false,
  onUmschalten = () => {}, onAlle = () => {}, onKeine = () => {}, onErsetzen = () => {}, onAntwort = () => {},
  onStart = () => {}, onZurueck = () => {} }) {
  const personen = vorschau && Array.isArray(vorschau.personen) ? vorschau.personen : [];
  const waehlbar = personen.filter((p) => p && p.stand !== "hat-zugang" && (ersetzen || p.stand !== "offene-einladung"));
  const n = waehlbar.filter((p) => gewaehlt.has(p.id)).length;
  const zuViele = Number.isInteger(vorschau?.hoechstens) && n > vorschau.hoechstens;
  return (
    <div data-stapel-auswahl="">
      {vorschau && vorschau.vorschau && <p className="leise" data-stapel-vorschau="">
        {vorschau.vorschau === "demo"
          ? "Demo- oder Testbetrieb: Es wird nur eine Vorschau erzeugt — keine Einladung, keine Mail."
          : "Der Mailversand ist für diesen Ablauf derzeit deaktiviert oder nicht verfügbar: Es wird nur eine Vorschau erzeugt — keine Einladung, keine Mail."}</p>}
      <div className="stapel-aktionen">
        <Btn size="sm" onClick={onAlle} data-stapel-alle="">Alle einladbaren</Btn>
        <Btn size="sm" onClick={onKeine}>Keine</Btn>
        <label>
          <input type="checkbox" checked={ersetzen} onChange={(e) => onErsetzen(e.target.checked)} data-stapel-ersetzen="" />
          {" "}Auch Personen mit offener Einladung (ersetzt die offene)</label>
      </div>
      <Scrollbereich label="Personenauswahl, Tabelle">
      <table className="raster-stapel" data-stapel-personen="">
        <caption>{n} von {waehlbar.length} wählbaren Personen ausgewählt</caption>
        <thead><tr><th scope="col">Wählen</th><th scope="col">Person</th><th scope="col">Rolle</th><th scope="col">Stand</th></tr></thead>
        <tbody>
          {personen.map((p) => {
            const frei = waehlbar.includes(p);
            return (
              <tr key={p.id} data-stand={p.stand}>
                <td data-label="Wählen">
                  <input type="checkbox" disabled={!frei} checked={frei && gewaehlt.has(p.id)}
                    aria-label={`${p.name} wählen`} onChange={() => onUmschalten(p.id)} /></td>
                <td data-label="Person">{p.name}</td>
                <td data-label="Rolle">{ROLLENBEZEICHNUNG[p.rolle] || p.rolle}</td>
                <td data-label="Stand">{STAND_TEXT[p.stand] || p.stand}</td>
              </tr>);
          })}
        </tbody>
      </table>
      </Scrollbereich>
      {frage && BESTAETIGUNG[frage] && (<>
        <p className="leise">Zur Bestätigung bitte {BESTAETIGUNG[frage].label} eingeben.</p>
        <Inp type={BESTAETIGUNG[frage].typ} value={antwort} onChange={(e) => onAntwort(e.target.value)}
          aria-label={BESTAETIGUNG[frage].label} placeholder={BESTAETIGUNG[frage].label} autoComplete="off" />
      </>)}
      <div className="stapel-aktionen">
        {zuViele && <span role="alert">Höchstens {vorschau.hoechstens} Personen pro Stapel. Bitte die Auswahl verkleinern.</span>}
        <Btn kind="primary" size="sm" disabled={laeuft || !n || zuViele || (!!frage && !antwort.trim())} onClick={onStart} data-stapel-start="">
          {laeuft ? "Wird gestartet …" : `${n} ${n === 1 ? "Person" : "Personen"} einladen`}</Btn>
        <Btn size="sm" disabled={laeuft} onClick={onZurueck}>Zurück</Btn>
      </div>
    </div>);
}

export function EinladungenStapel({ api = SP, aktiv: aktivVorgabe }) {
  const aktivSchalter = aktivVorgabe !== undefined ? aktivVorgabe === true : auswertungAn("einladungStapel");
  const [sichtbar, setSichtbar] = useState(false);
  const [stapel, setStapel] = useState(null);
  const [vorschau, setVorschau] = useState(null);       // { personen, vorschau } oder null
  const [gewaehlt, setGewaehlt] = useState(() => new Set());
  const [ersetzen, setErsetzen] = useState(false);
  const [frage, setFrage] = useState(null);
  const [antwort, setAntwort] = useState("");
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const laeuftRef = useRef(false);
  const aktiv = useRef(true);
  const sichtbarRef = useRef(false);
  const ladeNr = useRef(0);

  const ausblenden = () => {
    ladeNr.current += 1;
    sichtbarRef.current = false;
    setSichtbar(false); setStapel(null); setVorschau(null);
    setGewaehlt(new Set()); setErsetzen(false); setFrage(null); setAntwort(""); setFehler(null);
  };

  const laden = async (vonNutzer = false) => {
    const nr = ++ladeNr.current;
    try {
      const d = await api.einladungStapel({ aktion: "status" });
      if (!aktiv.current || nr !== ladeNr.current) return;
      sichtbarRef.current = true;
      setSichtbar(true); setStapel((d && d.stapel) || null); setFehler(null);
    } catch (e) {
      if (!aktiv.current || nr !== ladeNr.current) return;
      if ([401, 403, 404].includes(e?.status)) { ausblenden(); return; }
      if (vonNutzer || sichtbarRef.current) {
        setFehler(String((e && e.message) || "Der Stand der Stapeleinladung konnte nicht geladen werden."));
      }
      /* Vor der ersten erfolgreichen Antwort bleibt die Karte verborgen. */
    }
  };
  useEffect(() => {
    aktiv.current = true;
    if (api.einladungStapel && aktivSchalter) laden(false);
    return () => { aktiv.current = false; ladeNr.current += 1; };
  }, [aktivSchalter]);   // eslint-disable-line react-hooks/exhaustive-deps
  /* Solange der Stapel läuft, alle paar Sekunden nachsehen. */
  const arbeitet = aktivSchalter && sichtbar && !!stapel && stapel.status === "laeuft";
  useEffect(() => {
    if (!arbeitet) return undefined;
    let beendet = false;
    const abfragen = async () => {
      if (!laeuftRef.current) await laden(false);
      if (!beendet) timer = setTimeout(abfragen, 8000);
    };
    let timer = setTimeout(abfragen, 8000);
    return () => { beendet = true; clearTimeout(timer); };
  }, [arbeitet]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!api.einladungStapel || !aktivSchalter || !sichtbar) return null;

  const senden = async (rumpf, wennGut) => {
    if (laeuftRef.current || laeuft) return;
    laeuftRef.current = true;
    ladeNr.current += 1;
    setLaeuft(true); setFehler(null);
    try { const d = await api.einladungStapel(rumpf); if (aktiv.current && sichtbarRef.current) await wennGut(d); }
    catch (e) {
      if (!aktiv.current || !sichtbarRef.current) return;
      if (e?.status === 403 && e.bestaetigung && BESTAETIGUNG[e.bestaetigung]) setFrage(e.bestaetigung);
      else if ([401, 403, 404].includes(e?.status)) { ausblenden(); return; }
      else if (e?.status === 409) {
        setVorschau(null); setFrage(null); await laden(true);
      }
      setFehler(String((e && e.message) || e));
    } finally { laeuftRef.current = false; setLaeuft(false); setAntwort(""); }
  };

  const vorbereiten = () => senden({ aktion: "vorschau" }, (d) => {
    if (!d.auswahlStand) {
      setFehler("Die Auswahl konnte nicht bestätigt werden. Bitte die Seite neu laden.");
      return;
    }
    setVorschau({ personen: d.personen || [], vorschau: d.vorschau || null, hoechstens: d.hoechstens, auswahlStand: d.auswahlStand });
    setGewaehlt(new Set((d.personen || []).filter((p) => p.stand === "einladbar").map((p) => p.id)));
    setErsetzen(false);
  });
  const starten = () => {
    const personen = vorschau && Array.isArray(vorschau.personen) ? vorschau.personen : [];
    const r = startRumpf(personen, gewaehlt, ersetzen);
    if (!r) { setFehler("Bitte mindestens eine Person wählen."); return; }
    if (r.zuViel) { setFehler("Bitte weniger Personen abwählen oder einzeln höchstens 200 wählen."); return; }
    const best = frage && antwort.trim() ? { [frage]: antwort.trim() } : undefined;
    senden({ aktion: "start", auswahlStand: vorschau.auswahlStand, ...r, ...(best ? { bestaetigung: best } : {}) }, async () => {
      setVorschau(null); setFrage(null); await laden(true);
    });
  };
  const steuern = (aktion) => senden({ aktion, stapelId: stapel.id }, () => laden(true));
  const umschalten = (id) => setGewaehlt((alt) => { const n = new Set(alt); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const einladbare = () => (vorschau ? vorschau.personen.filter((p) => p.stand === "einladbar" || (ersetzen && p.stand === "offene-einladung")).map((p) => p.id) : []);
  const aktivStapel = !!stapel && (stapel.status === "laeuft" || stapel.status === "angehalten");

  return (
    <Card data-einladung-stapel="">
      <CardHead>Viele Personen einladen</CardHead>
      <div className="c15-kartenkoerper">
        <p className="leise">
          Statt jede Person einzeln einzuladen, wählst du mehrere oder alle Personen ohne Zugang und bestätigst einmal. Der
          Server verschickt die Einladungslinks per E-Mail an die in der Personalliste hinterlegten Adressen — im Takt
          der Bremse für Einladungen (höchstens neun je zehn Minuten, einer bleibt dir für Einzeleinladungen). Du siehst
          hier nur den Fortschritt, nie einen Link. Ein Stapel läuft weiter, auch wenn du die Seite schließt.</p>
        {stapel && <StapelAnzeige stapel={stapel} laeuft={laeuft} onSteuern={steuern} onLaden={() => laden(true)} />}
        {!aktivStapel && !vorschau && (
          <Btn kind="primary" size="sm" disabled={laeuft} onClick={vorbereiten} data-stapel-vorbereiten="">
            {laeuft ? "Wird geladen …" : "Personen auswählen"}</Btn>)}
        {vorschau && <StapelAuswahl vorschau={vorschau} gewaehlt={gewaehlt} ersetzen={ersetzen} frage={frage} antwort={antwort}
          laeuft={laeuft} onUmschalten={umschalten} onAlle={() => setGewaehlt(new Set(einladbare()))} onKeine={() => setGewaehlt(new Set())}
          onErsetzen={setErsetzen} onAntwort={setAntwort} onStart={starten}
          onZurueck={() => { setVorschau(null); setFrage(null); setFehler(null); }} />}
        {fehler && <div role="alert" data-stapel-meldung="">{fehler}</div>}
      </div>
    </Card>);
}
