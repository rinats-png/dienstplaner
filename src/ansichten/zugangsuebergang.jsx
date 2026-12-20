/* ==========================================================================
   B3-2 — GEMEINSAME ZUGANGSCODES: LESEANSICHT UND ASSISTENT FÜR DIE LEITUNG
   (Betreiberentscheidung 04.12.2026 11:00 Nr. 4; P18-SCHNITT B-3; Server: GET /api/zugaenge-gemeinsam)

   Nach dem Muster der Betriebslage (Card, CardHead mit Lab, Kennzahlen, Pill) — keine neuen Bausteine. Zeigt, welche
   gemeinsam nutzbaren Codes der eigene Betrieb noch hat und seit wann, Tag und Fälligkeit der Übergangsfrist, und die
   Schritte zum persönlichen Zugang über die vorhandenen Wege: Person hinzufügen bzw. öffnen (Personalliste),
   Einladung (Karte „Zugang einladen“, die Person bekommt beim Einlösen ihren eigenen Code), gemeinsamen Code sperren
   (POST /api/zugang-sperren). Nichts geschieht automatisch: Jeder Schritt ist ein Klick der Leitung, das Sperren
   zusätzlich mit Rückfrage. Sichtbar nur mit aktivem Übergang (Entwurfsmodell aktiviert, heute dunkel) und
   mindestens einem gemeinsamen Code.
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Inp, Lab, Pill, Sel } from "../ui/bausteine.jsx";
import { Fenster } from "./fenster.jsx";
import { BESTAETIGUNG } from "./einladungen.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fDatum, zeitpunktText } from "../lib/datum.js";
import { ROLLENBEZEICHNUNG } from "../lib/rollen.js";

const ART = { ohnePerson: "ohne Person", platzhalter: "Platzhalterperson" };
const BR_ART = { einheit: "Einheit", alle: "Alle Einheiten", keine: "nicht festgelegt", unbekannt: "unbekannte Einheit", mehrdeutig: "mehrdeutig (Einheit „ALLE“)" };

/* `Card` hat keinen Innenabstand: Die Texte der Vertretungskarten rücken hier vom Rand ab; die Tabellen bringen ihren
   eigenen Zellenabstand mit und bleiben randbündig. */
const Rand = ({ children }) => <div style={{ padding: "0 var(--pad-x)" }}>{children}</div>;

/* Ein deaktivierter oder entfernter Knopf verliert den Fokus an <body>. Nach dem Lauf geht er an das Ziel, das die Aktion
   hinterlegt hat — nur, wenn er wirklich verloren ist (wer inzwischen woanders steht, bleibt dort). */
function useFokusZurueck(laeuft) {
  const ziel = useRef(null);
  useEffect(() => {
    if (laeuft || !ziel.current) return;
    const el = ziel.current(); ziel.current = null;
    if (el && (!document.activeElement || document.activeElement === document.body)) el.focus();
  }, [laeuft]);
  return ziel;
}

/* W198 (F32): Geltungsbereich der Betriebsratscodes ohne Person — nur, wenn der Server `brGeltung` liefert
   (CENTRIC_BR_GELTUNG_SERVER). Die Leitung wählt je Code eine Einheit oder „Alle Einheiten“; der Server prüft und protokolliert. */
function BrGeltung({ br, api, nachher, alleErlaubt = true }) {
  const [laeuft, setLaeuft] = useState(false);
  const laeuftRef = useRef(false);
  const [fehler, setFehler] = useState(null);
  const [zielWahl, setZielWahl] = useState(null);
  const ziel = useFokusZurueck(laeuft);
  const setzen = (c, wert, auswahl) => {
    if (laeuftRef.current || !wert || !c.kennung) return;
    setZielWahl({ c, wert, auswahl });
  };
  const ausfuehren = async () => {
    if (laeuftRef.current || !zielWahl) return;
    const { c, wert, auswahl } = zielWahl;
    setZielWahl(null);
    /* Die Auswahl ist während des Laufs deaktiviert: danach geht der Fokus an sie zurück. */
    ziel.current = () => (auswahl && auswahl.isConnected ? auswahl : null);
    laeuftRef.current = true;
    setLaeuft(true); setFehler(null);
    try { await api.brEinheitSetzen({ kennung: c.kennung, einheit: wert }); if (nachher) await nachher(); }
    catch (e) { setFehler(String((e && e.message) || e)); }
    finally { laeuftRef.current = false; setLaeuft(false); }
  };
  /* Ohne neue Inline-Stile (W109: Zuwachs ist rot): vorhandene Bausteine und die Tabellenklasse `raster`. */
  return (
    <Card data-br-geltung>
      <CardHead right={<Lab>{br.offen ? `${br.offen} offen` : "alle festgelegt"}</Lab>}>Betriebsratszugänge ohne Person</CardHead>
      <Rand><p className="leise">
        Ein Betriebsratszugang ohne Person sieht Einzelpersonendaten nur für den eingeräumten Geltungsbereich: eine Einheit
        oder alle Einheiten. Ohne Festlegung sieht er keine. Die Änderung gilt ab der nächsten Anmeldung.</p></Rand>
      <table className="raster">
        <thead><tr><th>Kennung</th><th>Geltungsbereich</th><th>Seit</th><th /></tr></thead>
        <tbody>
          {br.codes.map((c, i) => (
            <tr key={c.kennung || `aelter-${i}`} data-kennung={c.kennung || undefined}>
              <td>{c.kennung ? `…${c.kennung}` : "älterer Code"}</td>
              <td><Pill size="sm" tone={c.art === "einheit" || c.art === "alle" ? "neutral" : "warn"}>{BR_ART[c.art] || c.art}</Pill>
                {c.art === "einheit" ? ` ${(br.einheiten.find((e) => e.id === c.einheit) || {}).name || c.einheit}` : ""}</td>
              <td>{c.seit ? fDatum(c.seit) : "—"}</td>
              <td>
                {c.kennung ? <Sel aria-label={`Geltungsbereich …${c.kennung}`} disabled={laeuft} value=""
                  onChange={(e) => setzen(c, e.target.value, e.target)}>
                  <option value="">Festlegen …</option>
                  {br.einheiten.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  {alleErlaubt && <option value="ALLE">Alle Einheiten</option>}
                </Sel> : "über den Betreiber"}</td>
            </tr>))}
        </tbody>
      </table>
      {fehler && <Rand><p role="alert" className="leise">{fehler}</p></Rand>}
      {zielWahl && (
        <Fenster titel="Geltungsbereich festlegen?" breit={460} onClose={() => {
          const auswahl = zielWahl.auswahl;
          setZielWahl(null);
          if (auswahl && auswahl.isConnected) auswahl.focus();
        }}>
          <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
            <p className="leise" style={{ margin: 0 }}>
              {`Geltungsbereich des Betriebsratszugangs …${zielWahl.c.kennung} festlegen? Wer ihn gerade nutzt, wird abgemeldet.`}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <Btn kind="quiet" onClick={() => {
                const auswahl = zielWahl.auswahl;
                setZielWahl(null);
                if (auswahl && auswahl.isConnected) auswahl.focus();
              }}>Abbrechen</Btn>
              <Btn kind="primary" onClick={ausfuehren}>Festlegen</Btn>
            </div>
          </div>
        </Fenster>)}
    </Card>);
}

/* N-04 b: Vorbereitung der Zuständigkeiten — nur, wenn der Server `vertretung` liefert (CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG,
   Vorgabe aus). Ohne Wirkung auf Rechte und Sicht. Gespeichert wird erst mit dem Knopf, nie schon mit der Auswahl; wer das
   darf, welche Werte gelten und ob die Anmeldung frisch genug ist, entscheidet allein der Server. Ohne Inline-Stile (W109). */
const umfangText = (z, einheitName) => (z.art === "einheit" || z.art === "alle"
  ? (z.art === "alle" ? BR_ART.alle : einheitName(String(z.nachherEingeraeumt?.umfang || "").replace(/^einheit:/, "")))
  : BR_ART[z.art] || z.art);

function BrVorbereitung({ v, einheiten, api, nachher }) {
  const [wahl, setWahl] = useState({});
  const [laeuft, setLaeuft] = useState(false);
  const laeuftRef = useRef(false);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState("");
  const ziel = useFokusZurueck(laeuft);
  const statusRef = useRef(null);
  const einheitName = (id) => (id === "ALLE" ? BR_ART.alle : (einheiten.find((e) => e.id === id) || {}).name || "unbekannte Einheit");
  const speichern = async (z, wert, knopf) => {
    if (laeuftRef.current) return;
    /* Nach Erfolg bleibt der Knopf gesperrt (nichts geändert): dann die Auswahl derselben Zeile. */
    ziel.current = () => (knopf.isConnected ? (knopf.disabled ? knopf.closest("tr").querySelector("select") : knopf) : statusRef.current);
    laeuftRef.current = true;
    setLaeuft(true); setFehler(null); setMeldung("");
    try {
      await api.brZustaendigkeitSetzen({ kennung: z.kennung, einheit: wert === "" ? null : wert });
      if (nachher) await nachher();
      setWahl((w) => { const { [z.kennung]: _weg, ...rest } = w; return rest; });
      setMeldung(wert === "" ? `Vorbereitung für …${z.kennung} entfernt.` : `Vorbereitung für …${z.kennung} gespeichert.`);
    } catch (e) { setFehler(String((e && e.message) || e)); }
    finally { laeuftRef.current = false; setLaeuft(false); }
  };
  const unklarePersonen = (v.personengebunden || []).filter((p) => p.einheitFehlt || p.mehrdeutig).length;
  return (
    <Card data-br-vorbereitung>
      <CardHead right={<Lab>{v.offen ? `${v.offen} offen` : "nichts offen"}</Lab>}>Zuständigkeiten der Vertretung vorbereiten</CardHead>
      <Rand><p className="leise">
        Hier legst du vorab fest, für welche Einheit ein Betriebsratszugang ohne Person zuständig sein soll. Die Vorbereitung
        ändert heute weder Rechte noch Sicht. Wirken kann sie erst, wenn die Begrenzung gesondert freigegeben und die Festlegung
        ausdrücklich übernommen wird. Zum Speichern muss die Anmeldung frisch sein.</p></Rand>
      <table className="raster raster-stapel" aria-label="Betriebsratszugänge ohne Person">
        <thead><tr><th scope="col">Kennung</th><th scope="col">Heute eingeräumt</th><th scope="col">Vorbereitet</th><th scope="col">Ändern</th></tr></thead>
        <tbody>
          {v.zugaenge.map((z) => {
            const bisher = z.vorbereitet || "";
            const neu = wahl[z.kennung] ?? bisher;
            const fremd = bisher && bisher !== "ALLE" && !einheiten.some((e) => e.id === bisher);
            return (
              <tr key={z.kennung} data-kennung={z.kennung}>
                <td data-label="Kennung">…{z.kennung}</td>
                <td data-label="Heute eingeräumt">{umfangText(z, einheitName)}</td>
                <td data-label="Vorbereitet">
                  <Pill size="sm" tone={bisher && !z.vorbereitetUngueltig && !z.abweichung ? "neutral" : "warn"}>
                    {bisher ? einheitName(bisher) : "nicht vorbereitet"}</Pill>
                  {z.vorbereitetUngueltig ? " nicht mehr gültig, bitte neu wählen" : z.abweichung ? " weicht von der Einräumung ab" : ""}</td>
                <td data-label="Ändern">
                  {z.aelter ? "älterer Code: erst nach seiner nächsten Anmeldung" : <>
                    <Sel aria-label={`Vorbereitete Zuständigkeit …${z.kennung}`} disabled={laeuft} value={neu}
                      onChange={(e) => setWahl((w) => ({ ...w, [z.kennung]: e.target.value }))}>
                      <option value="">Keine Vorbereitung</option>
                      {fremd && <option value={bisher} disabled>unbekannte Einheit</option>}
                      {einheiten.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                      <option value="ALLE">Alle Einheiten</option>
                    </Sel>{" "}
                    <Btn size="sm" disabled={laeuft || neu === bisher} aria-label={`Speichern: Zuständigkeit …${z.kennung}`}
                      onClick={(e) => speichern(z, neu, e.currentTarget)}>Speichern</Btn></>}
                </td>
              </tr>);
          })}
        </tbody>
      </table>
      <Rand>
        {unklarePersonen > 0 && <p className="leise">
          Personengebundene Betriebsratszugänge ohne eindeutige Einheit der Person: {unklarePersonen}. Für sie wird hier nichts
          festgelegt; die Einheit steht an der Person.</p>}
        <p role="status" className="leise" tabIndex={-1} ref={statusRef}>{meldung}</p>
        {fehler && <p role="alert" className="leise">{fehler}</p>}
      </Rand>
    </Card>);
}

/* E7W-LISTE: Liste der Benennungen der Vertretung für die Leitung — nur lesend, nur wenn der Server `vertretungListe` kennzeichnet
   (CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG samt Verlustweg, Vorgabe aus). Die Liste zeigt Stand und Zeiten; keine Codes, keine
   Personen, kein Rückrufweg (so liefert sie der Server). Benennen, Widersprechen und Gegenzeichnen gehen über ihre Wege; Recht,
   Betrieb, Fristen und Rückrufweg prüft allein der Server, seine Absage steht als Text da. Der Zugangscode der Vertretung steht
   nur im Zustand dieser Karte, bis sie verschwindet. Ohne Inline-Stile (W109).
   `vorgabe`: ein schon geladener Stand (Prüfung des Renderns; sonst lädt die Karte selbst). */
export const BENENNUNG_STAND = {
  "wartet-auf-rueckruf": ["wartet auf verifizierten Rückruf", "warn"],
  "wartet-auf-gegenzeichnung": ["wartet auf Gegenzeichnung", "warn"],
  "wartet-auf-frist": ["Wartefrist läuft", "warn"],
  wirksam: ["wirksam", "ok"],
  widersprochen: ["widersprochen", "neutral"],
  verfallen: ["verfallen", "neutral"],
  ungueltig: ["nicht mehr gültig", "danger"],
};
const benennungZeit = (iso) => (iso ? zeitpunktText(iso) : "—");

/* Widersprechen nimmt nur etwas weg (jederzeit); gegenzeichnen nur, wo der Betreiber den Rückruf vermerkt hat und nie die
   eigene Benennung. `offen`: Der Server hat widersprochen, den Zugang aber noch nicht gesperrt — erneut widersprechen. */
export const benennungAktionen = (b, offen = null) => ({
  widersprechen: b.stand !== "widersprochen" || b.id === offen,
  gegenzeichnen: b.stand === "wartet-auf-gegenzeichnung" && !b.vonMir,
});

const BESTAETIGEN_TEXT = { benennen: "Bestätigen und benennen", gegenzeichnen: "Bestätigen und gegenzeichnen",
  weg: "Bestätigen und Weg übernehmen" };

export function VertretungBenennungen({ api = SP, vorgabe = null }) {
  const [liste, setListe] = useState(vorgabe);
  const [fehler, setFehler] = useState(null);
  const [aus, setAus] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const laeuftRef = useRef(false);
  const [meldung, setMeldung] = useState("");
  const [frage, setFrage] = useState(null);       // { art, aktion, id }: der Server verlangt eine frische Bestätigung
  const [antwort, setAntwort] = useState("");
  const [neu, setNeu] = useState(null);           // die eben angelegte Benennung samt Zugangscode (einmal gezeigt)
  const [nachholen, setNachholen] = useState(null);
  const [wegId, setWegId] = useState("");         // Kennung des Rückrufwegs, die der Betreiber der Leitung nennt
  const [widerspruchZiel, setWiderspruchZiel] = useState(null);
  const statusRef = useRef(null);
  const ziel = useFokusZurueck(laeuft);
  const laden = async () => {
    try { const d = await api.vertretungListe(); setListe(Array.isArray(d && d.benennungen) ? d.benennungen : []); return true; }
    catch (e) {
      if (e && (e.status === 401 || e.status === 403 || e.status === 404)) setAus(true);
      else setFehler(String((e && e.message) || e));
      return false;
    }
  };
  useEffect(() => { if (!vorgabe) laden(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const ausfuehren = async (aktion, id = null, bestaetigt = false) => {
    if (laeuftRef.current) return;
    if (aktion === "widersprechen" && !bestaetigt) { setWiderspruchZiel(id); return; }
    const best = frage && frage.aktion === aktion && frage.id === id && antwort.trim() ? { [frage.art]: antwort.trim() } : undefined;
    ziel.current = () => statusRef.current;
    laeuftRef.current = true;
    setLaeuft(true); setFehler(null); setMeldung("");
    try {
      if (aktion === "benennen") { setNeu(await api.vertretungBenennen(best)); setMeldung("Vertretung benannt."); }
      else if (aktion === "weg") {
        await api.vertretungWegBestaetigen(id, best); setWegId("");
        setMeldung("Rückrufweg bestätigt. Eine Vertretung lässt sich darüber frühestens sieben Tage später benennen.");
      }
      else if (aktion === "gegenzeichnen") { await api.vertretungGegenzeichnen(id, best); setMeldung(`Benennung ${id} gegengezeichnet.`); }
      else {
        await api.vertretungWidersprechen(id); setNachholen(null); setMeldung(`Benennung ${id} widersprochen.`);
        setNeu((n) => (n && n.id === id ? null : n));
      }
      setFrage(null);
    } catch (e) {
      const art = e && e.status === 403 && BESTAETIGUNG[e.bestaetigung] ? e.bestaetigung : null;
      setFrage(art ? { art, aktion, id } : null);
      if (aktion === "widersprechen" && e && (e.offen || e.status === 503)) setNachholen(id);
      setFehler(String((e && e.message) || e));
    } finally {
      setAntwort("");
      try { await laden(); } finally { laeuftRef.current = false; setLaeuft(false); }
    }
  };

  if (aus) return null;
  return (
    <Card data-vertretung-liste>
      <CardHead right={<Lab>{liste ? `${liste.length} benannt` : "…"}</Lab>}>Benennungen der Vertretung</CardHead>
      <Rand>
        <p className="leise">
          Eine Vertretung gibt im Verlustfall mit frei, wenn dem Betrieb eine zweite Leitung fehlt. Sie bekommt einen eigenen
          Zugangscode ohne Planungsrechte. Wirksam wird die Benennung erst nach dem verifizierten Rückruf, der Gegenzeichnung
          durch eine andere Leitung und frühestens nach 72 Stunden. Widersprechen geht jederzeit.</p>
        {!liste && !fehler && <p role="status" className="leise">Wird geladen …</p>}
        {liste && !liste.length && <p className="leise">Für diesen Betrieb ist keine Vertretung benannt.</p>}
      </Rand>
      {liste && liste.length > 0 && (
        <table className="raster raster-stapel" aria-label="Benennungen der Vertretung">
          <thead><tr><th scope="col">Kennung</th><th scope="col">Stand</th><th scope="col">Benannt</th><th scope="col">Frühestens wirksam</th><th scope="col">Widersprochen</th><th scope="col">Aktion</th></tr></thead>
          <tbody>
            {liste.map((b) => {
              const [text, ton] = BENENNUNG_STAND[b.stand] || [String(b.stand), "warn"];
              const darf = benennungAktionen(b, nachholen);
              return (
                <tr key={b.id} data-benennung={b.id}>
                  <td data-label="Kennung">{b.id}{b.vonMir ? " (von dir benannt)" : ""}</td>
                  <td data-label="Stand"><Pill size="sm" tone={ton}>{text}</Pill></td>
                  <td data-label="Benannt">{benennungZeit(b.benannt)}</td>
                  <td data-label="Frühestens wirksam">{benennungZeit(b.wirksamFruehestens)}</td>
                  <td data-label="Widersprochen">{benennungZeit(b.widersprochen)}</td>
                  <td data-label="Aktion">
                    {darf.gegenzeichnen && <Btn size="sm" disabled={laeuft} aria-label={`Gegenzeichnen: ${b.id}`}
                      onClick={() => ausfuehren("gegenzeichnen", b.id)}>Gegenzeichnen</Btn>}{" "}
                    {darf.widersprechen && <Btn size="sm" disabled={laeuft} aria-label={`Widersprechen: ${b.id}`}
                      onClick={() => ausfuehren("widersprechen", b.id)}>Widersprechen</Btn>}</td>
                </tr>);
            })}
          </tbody>
        </table>)}
      <Rand>
        {frage && (<p className="leise">
          {BESTAETIGUNG[frage.art].hinweis}{" "}
          <Inp type={BESTAETIGUNG[frage.art].typ} value={antwort} onChange={(e) => setAntwort(e.target.value)}
            aria-label={BESTAETIGUNG[frage.art].label} placeholder={BESTAETIGUNG[frage.art].label} autoComplete="off" />{" "}
          <Btn size="sm" kind="primary" disabled={laeuft || !antwort.trim()} onClick={() => ausfuehren(frage.aktion, frage.id)}>
            {BESTAETIGEN_TEXT[frage.aktion] || "Bestätigen"}</Btn></p>)}
        <p className="leise">
          Vor dem ersten Benennen braucht der Betrieb einen bestätigten Rückrufweg. Der Betreiber hinterlegt ihn aus den
          Vertragsunterlagen und nennt dir seine Kennung. Bestätige ihn nur, wenn du weißt, wer darüber angerufen wird. Wer
          bestätigt, kann selbst keine Vertretung benennen; der Weg zählt erst sieben Tage später.</p>
        <p><Inp type="text" value={wegId} onChange={(e) => setWegId(e.target.value)} aria-label="Kennung des Rückrufwegs"
          placeholder="Kennung des Rückrufwegs" autoComplete="off" />{" "}
          <Btn size="sm" disabled={laeuft || !wegId.trim()} onClick={() => ausfuehren("weg", wegId.trim())}>Rückrufweg bestätigen</Btn></p>
        <p><Btn size="sm" disabled={laeuft} onClick={() => ausfuehren("benennen")}>Vertretung benennen</Btn></p>
        {neu && neu.zugangscode && (
          <div data-vertretung-code>
            <Lab>Zugangscode der Vertretung (Benennung {neu.id})</Lab>
            <p><code>{neu.zugangscode}</code></p>
            <p className="leise">{neu.hinweis}</p>
          </div>)}
        <p role="status" className="leise" tabIndex={-1} ref={statusRef}>{meldung}</p>
        {fehler && <p role="alert" className="leise">{fehler}</p>}
      </Rand>
      {widerspruchZiel && (
        <Fenster titel="Benennung widersprechen?" breit={460} onClose={() => setWiderspruchZiel(null)}>
          <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
            <p className="leise" style={{ margin: 0 }}>
              {`Der Benennung ${widerspruchZiel} widersprechen? Sie zählt danach nie mehr, ihr Zugangscode wird gesperrt.`}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <Btn kind="quiet" onClick={() => setWiderspruchZiel(null)}>Abbrechen</Btn>
              <Btn kind="danger" onClick={() => {
                const id = widerspruchZiel;
                setWiderspruchZiel(null);
                ausfuehren("widersprechen", id, true);
              }}>Widersprechen</Btn>
            </div>
          </div>
        </Fenster>)}
    </Card>);
}

/** Bestehende Einladungsmaske ansteuern (Karte „Zugang einladen“ derselben Seite). */
const zurEinladung = (doc = typeof document !== "undefined" ? document : null) => {
  const feld = doc && doc.querySelector('[aria-label="Person für die Einladung"]');
  if (feld && typeof feld.focus === "function") feld.focus();
};
const nachOben = () => { if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, 0); };

/** Rein: die Schritte des Assistenten, je mit der bestehenden Aktion. */
export const SCHRITTE = [
  { id: "person", titel: "Person anlegen", text: "Jede Person, die heute einen gemeinsamen Code nutzt, steht einzeln in der Personalliste — oben „Person hinzufügen“. Eine Platzhalterperson aus dem Selbststart öffnen und auf den echten Namen umbenennen.", aktion: "Zur Personalliste" },
  { id: "einladung", titel: "Persönlich einladen", text: "In der Karte „Zugang einladen“ die Person wählen und die Einladung ausstellen. Nur der Person selbst geben.", aktion: "Zur Einladung" },
  { id: "code", titel: "Eigener Code je Person", text: "Beim Einlösen bekommt die Person ihren persönlichen Zugangscode. In der Liste der Einladungen steht dann „eingelöst“." },
  { id: "sperren", titel: "Gemeinsamen Code sperren", text: "Erst wenn alle, die ihn genutzt haben, persönlich angemeldet sind: den gemeinsamen Code unten sperren. Er wird nie automatisch gesperrt. Einen „älteren Code“ ohne Kennung sperrt der Betreiber auf Bitte der Leitung." },
];

/** `vorgabe`: ein schon geladener Stand (Prüfung des Renderns; sonst lädt die Ansicht selbst). */
export function ZugangsUebergang({ sitz, api = SP, oeffnePerson, vorgabe = null }) {
  const [stand, setStand] = useState(vorgabe);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const laeuftRef = useRef(false);
  const [meldung, setMeldung] = useState("");
  const [sperrZiel, setSperrZiel] = useState(null);
  const ziel = useFokusZurueck(laeuft);
  const statusRef = useRef(null);

  const laden = async () => {
    try { setStand(await api.gemeinsameZugaenge()); setFehler(null); }
    catch (e) { if (!(e && (e.status === 401 || e.status === 403 || e.status === 404))) setFehler(String((e && e.message) || e)); }
  };
  useEffect(() => { laden(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  if (fehler && !stand) return null;
  const alleErlaubt = !((sitz && sitz.mandant && Array.isArray(sitz.mandant.einheiten) ? sitz.mandant.einheiten : [])
    .some((e) => e && String(e.id) === "ALLE"));
  const br = stand && stand.brGeltung && Array.isArray(stand.brGeltung.codes) && stand.brGeltung.codes.length
    && Array.isArray(stand.brGeltung.einheiten) ? <BrGeltung br={stand.brGeltung} api={api} nachher={laden} alleErlaubt={alleErlaubt} /> : null;
  /* Einheiten aus dem eigenen Betrieb (der Server prüft den Wert erneut); „ALLE“ steht als eigene Wahl. */
  const einheiten = ((sitz && sitz.mandant && sitz.mandant.einheiten) || []).filter((e) => e && e.id !== undefined && e.id !== null && String(e.id) !== "ALLE")
    .map((e) => ({ id: String(e.id), name: e.name || String(e.id) }));
  const v = stand && stand.vertretung;
  const vorbereitung = v && Array.isArray(v.zugaenge) && v.zugaenge.length
    ? <BrVorbereitung v={v} einheiten={einheiten} api={api} nachher={laden} /> : null;
  const benennungen = stand && stand.vertretungListe === true ? <VertretungBenennungen api={api} /> : null;
  const brKarten = br || vorbereitung || benennungen ? <>{br}{vorbereitung}{benennungen}</> : null;
  /* Bleibt stehen, wenn mit dem letzten Code die ganze Karte verschwindet — ebenso ein Ladefehler beim Neuladen nach einer Änderung. */
  const status = <p role="status" className="leise" tabIndex={-1} ref={statusRef}>{meldung}</p>;
  const fehlerBand = fehler ? <Card><Rand><p role="alert" className="leise">{fehler}</p></Rand></Card> : null;
  if (!stand || !stand.uebergang || !Array.isArray(stand.codes) || !stand.codes.length)
    return meldung || fehlerBand ? <>{fehlerBand}{meldung && <Card><Rand>{status}</Rand></Card>}{brKarten}</> : brKarten;
  const u = stand.uebergang;
  const personen = (sitz && sitz.mandant && Array.isArray(sitz.mandant.personen)) ? sitz.mandant.personen : [];
  const personVon = (id) => personen.find((x) => x && String(x.id) === String(id)) || null;
  const name = (id) => { const p = personVon(id); return p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : null; };

  const sperren = async (c, knopf) => {
    if (laeuftRef.current) return;
    /* Mit der Zeile verschwindet der Knopf: dann die Meldung (nicht der nächste „Sperren“-Knopf). */
    ziel.current = () => (knopf && knopf.isConnected ? knopf : statusRef.current);
    laeuftRef.current = true;
    setLaeuft(true); setFehler(null); setMeldung("");
    try { await api.zugangSperren({ kennung: c.kennung }); await laden(); setMeldung(`Gemeinsamer Code …${c.kennung} gesperrt.`); }
    catch (e) { setFehler(String((e && e.message) || e)); }
    finally { laeuftRef.current = false; setLaeuft(false); }
  };

  return (<>
    <Card style={{ marginTop: 16 }} data-zugangsuebergang>
      <CardHead right={<Lab>Tag {u.tag} von {u.frist}</Lab>}>Gemeinsame Zugangscodes</CardHead>
      <div style={{ padding: "18px var(--pad-x)", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 18 }}>
        {[["Gemeinsame Codes", String(stand.codes.length), "warn"],
          ["Übergangstag", `${u.tag} von ${u.frist}`, u.faellig ? "danger" : null],
          [u.faellig ? "Fällig seit" : "Fällig ab", fDatum(u.faelligAb), u.faellig ? "danger" : null]].map(([label, wert, ton]) => (
          <div key={label}>
            <div style={{ fontSize: 12.5, color: C.dim }}>{label}</div>
            <div style={{ fontSize: 22, fontWeight: 300, marginTop: 5, ...NUM,
              color: ton === "danger" ? C.danger : ton === "warn" ? C.warn : C.text }}>{wert}</div>
          </div>))}
      </div>
      <div style={{ padding: "0 var(--pad-x) 18px" }}>
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55, marginBottom: 10, maxWidth: "70ch" }}>
          Diese Codes sind an keine Person gebunden und werden gemeinsam genutzt. Sie bleiben gültig und werden nicht
          entzogen; für Veröffentlichen, Entwurf und Planer-Übernahme zählen sie aber nicht als Person.</div>
        <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
          <thead><tr style={{ textAlign: "left", color: C.dim }}><th>Rolle</th><th>Art</th><th>Seit</th><th>Kennung</th><th /></tr></thead>
          <tbody>
            {stand.codes.map((c, i) => (
              <tr key={c.kennung || `aelter-${i}`} data-kennung={c.kennung || undefined} style={{ borderTop: `1px solid ${C.line}` }}>
                <td>{ROLLENBEZEICHNUNG[c.rolle] || c.rolle}</td>
                <td><Pill size="sm" tone={c.art === "ohnePerson" ? "warn" : "neutral"}>{ART[c.art] || c.art}</Pill>
                  {c.person && name(c.person) ? ` ${name(c.person)}` : ""}</td>
                <td>{c.seit ? fDatum(c.seit) : "—"}</td>
                <td style={NUM}>{c.kennung ? `…${c.kennung}` : "älterer Code"}</td>
                <td style={{ textAlign: "right" }}>
                  {c.person && oeffnePerson && personVon(c.person) && <Btn size="sm" onClick={() => oeffnePerson(personVon(c.person).id)}>Person öffnen</Btn>}{" "}
                  {c.kennung ? <Btn size="sm" disabled={laeuft} onClick={(e) => { if (!laeuftRef.current) setSperrZiel({ c, knopf: e.currentTarget }); }}>Sperren</Btn> : null}</td>
              </tr>))}
          </tbody>
        </table>
        {fehler && <div role="alert" style={{ marginTop: 8, fontSize: 13, color: C.danger }}>{fehler}</div>}
        {status}
        <Lab style={{ marginTop: 18 }}>Schritte zum persönlichen Zugang</Lab>
        <ol style={{ margin: "8px 0 0", paddingLeft: 20, fontSize: 13.5, lineHeight: 1.6, color: C.text, maxWidth: "70ch" }}>
          {SCHRITTE.map((s) => (
            <li key={s.id} data-schritt={s.id} style={{ marginBottom: 8 }}>
              <strong>{s.titel}.</strong> <span style={{ color: C.dim }}>{s.text}</span>
              {s.aktion && <> <Btn size="sm" onClick={s.id === "person" ? nachOben : () => zurEinladung()}>{s.aktion}</Btn></>}
            </li>))}
        </ol>
      </div>
      {sperrZiel && (
        <Fenster titel="Gemeinsamen Code sperren?" breit={460} onClose={() => setSperrZiel(null)}>
          <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
            <p className="leise" style={{ margin: 0 }}>
              {`Gemeinsamen Code (${ROLLENBEZEICHNUNG[sperrZiel.c.rolle] || sperrZiel.c.rolle}, Kennung …${sperrZiel.c.kennung}) jetzt sperren? Wer ihn noch nutzt, ist danach abgemeldet.`}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <Btn kind="quiet" onClick={() => setSperrZiel(null)}>Abbrechen</Btn>
              <Btn kind="danger" onClick={() => {
                const { c, knopf } = sperrZiel;
                setSperrZiel(null);
                sperren(c, knopf);
              }}>Code sperren</Btn>
            </div>
          </div>
        </Fenster>)}
    </Card>
    {brKarten}</>);
}
