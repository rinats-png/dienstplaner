import { useRef, useState } from "react";
import { Btn, Card, CardHead, Field, Inp, Sel } from "../ui/bausteine.jsx";
import { lageHandlung } from "../speicher.js";
import { mitFrischemBetreiberFaktor } from "../lib/betreiber-faktor-prompt.js";

const anfang = { raum: "", mandantId: "", stoerungKlasse: "", betroffen: false,
  erstinfoGesendet: false, wesentlicheAenderung: false, aenderungsgrund: "", behebungGeprueft: false };

function Entwurf({ ereignis, gesperrt }) {
  const [form, setForm] = useState(anfang);
  const [antwort, setAntwort] = useState(null);
  const [fehler, setFehler] = useState("");
  const [wartet, setWartet] = useState(false);
  const sperre = useRef(false);
  const ende = !!ereignis.ende;
  const folge = ende || form.erstinfoGesendet;
  const bereit = form.raum.trim() && form.mandantId.trim() && form.stoerungKlasse && form.betroffen
    && (ende ? form.erstinfoGesendet && form.behebungGeprueft
      : !folge || (form.wesentlicheAenderung && form.aenderungsgrund.trim()));

  const aendern = (feld, wert) => {
    setAntwort(null);
    setFehler("");
    const basis = ["raum", "mandantId", "stoerungKlasse"].includes(feld)
      ? { ...anfang, raum: form.raum, mandantId: form.mandantId, stoerungKlasse: form.stoerungKlasse }
      : form;
    setForm({ ...basis, [feld]: wert,
      ...(feld === "aenderungsgrund" ? { wesentlicheAenderung: false } : {}),
      ...(feld === "erstinfoGesendet" ? { wesentlicheAenderung: false, behebungGeprueft: false, aenderungsgrund: "" } : {}),
    });
  };
  const pruefen = async () => {
    if (sperre.current || !bereit) return;
    sperre.current = true;
    setWartet(true);
    setAntwort(null);
    setFehler("");
    const rumpf = {
      aktion: "pilot-entwurf", id: ereignis.id, ende: ereignis.ende, anzahl: ereignis.anzahl, stufeSeit: ereignis.stufeSeit,
      raum: form.raum.trim(), mandantId: form.mandantId.trim(), betroffen: form.betroffen,
      stoerungKlasse: form.stoerungKlasse, erstinfoGesendet: form.erstinfoGesendet,
      meldungArt: ende ? "entwarnung" : folge ? "zwischenmeldung" : "erstinformation",
      ...(ende ? { behebungGeprueft: form.behebungGeprueft } : folge ? {
        wesentlicheAenderung: form.wesentlicheAenderung, aenderungsgrund: form.aenderungsgrund.trim(),
      } : {}),
    };
    try {
      const d = await mitFrischemBetreiberFaktor(
        (zweifaktor) => lageHandlung({ ...rumpf, zweifaktor }), { aktion: "Der Entwurf für den Pilotbetrieb" },
      );
      if (!d?.text || !Array.isArray(d.kanaele)) throw new Error("Bitte den Entwurf erneut anfordern.");
      setAntwort(d);
    } catch (e) {
      setFehler(e.offen ? "Keine Rückmeldung. Bitte den Entwurf erneut anfordern." : e.message);
    } finally { sperre.current = false; setWartet(false); }
  };
  const haken = (feld, text) => <label>
    <input type="checkbox" checked={form[feld]} onChange={(e) => aendern(feld, e.target.checked)} /> {text}
  </label>;
  return <>
    <fieldset disabled={gesperrt || wartet} aria-busy={wartet}
      style={{ minWidth: 0, border: 0, margin: 0, padding: 0, display: "grid", gap: "var(--v4-abstand-3)" }}>
      <legend>{ende ? "Entwarnung" : folge ? "Zwischenmeldung" : "Erstinformation"}</legend>
      <Field label="Datenraum im Vertrag"><Inp value={form.raum} maxLength={120} autoComplete="off"
        onChange={(e) => aendern("raum", e.target.value)} /></Field>
      <Field label="Betriebskennung im Vertrag"><Inp value={form.mandantId} maxLength={120} autoComplete="off"
        onChange={(e) => aendern("mandantId", e.target.value)} /></Field>
      <Field label="Auswirkung auf den Betrieb"><Sel value={form.stoerungKlasse} onChange={(e) => aendern("stoerungKlasse", e.target.value)}>
        <option value="">Bitte auswählen</option>
        <option value="akut_blockade">Akute Blockade · sofort informieren</option>
        <option value="fortdauernd">Einschränkung · ab 30 Minuten informieren</option>
      </Sel></Field>
      {haken("betroffen", "Ich habe geprüft, dass die Störung diesen Pilotbetrieb betrifft oder betroffen hat.")}
      {haken("erstinfoGesendet", "Hauptkontakt und Vertretung wurden bereits gemeinsam informiert.")}
      {ende ? haken("behebungGeprueft", "Ich habe die Behebung für diesen Betrieb überprüft.") : folge && <>
        <Field label="Was hat sich für den Betrieb geändert?" hint="Dieser Text erscheint im Entwurf. Keine personenbezogenen oder internen Angaben eintragen.">
          <Inp maxLength={300} value={form.aenderungsgrund} onChange={(e) => aendern("aenderungsgrund", e.target.value)} />
        </Field>
        {haken("wesentlicheAenderung", "Die Änderung ist für den Betrieb wesentlich.")}
      </>}
      <Btn disabled={!bereit || wartet || gesperrt} onClick={pruefen}>{wartet ? "Wird geprüft …" : "Entwurf prüfen"}</Btn>
    </fieldset>
    {fehler && <p role="alert">{fehler}</p>}
    {antwort && <div role="status" style={{ overflowWrap: "anywhere" }}>
      <strong>Entwurf vom {new Date(antwort.stand).toLocaleString("de-DE")}</strong>
      <blockquote>{antwort.text}</blockquote>
      <p>Bitte Hauptkontakt ({antwort.kanaele[0]}) und Vertretung ({antwort.kanaele[1]}) aus dem Vertrag gleichzeitig informieren.</p>
    </div>}
  </>;
}

export function PilotStoerungHilfe({ ereignisse, name, zeit, gesperrt }) {
  const [id, setId] = useState("");
  const e = ereignisse.find((x) => x.id === id);
  if (!ereignisse.length) return null;
  return <Card style={{ marginBottom: 20 }}>
    <CardHead>Störungsmeldung für einen Pilotbetrieb</CardHead>
    <div style={{ padding: "var(--pad-x)", minWidth: 0 }}>
      <p>CENTRIC prüft den Entwurf anhand der aktuellen Meldung und der Vertragskontakte. Sie übernehmen den Versand selbst. Der Entwurf wird nicht gespeichert.</p>
      <Field label="Ereignis der Überwachung"><Sel value={e ? id : ""} disabled={gesperrt} onChange={(ev) => setId(ev.target.value)}>
        <option value="">Ereignis auswählen</option>
        {ereignisse.map((x) => <option key={x.id} value={x.id}>{name(x.kennung)} · {zeit(x.beginn)} · {x.ende ? "beendet" : "offen"}</option>)}
      </Sel></Field>
      {e && <Entwurf key={[id, e.anzahl, e.stufeSeit, e.ende].join("|")} ereignis={e} gesperrt={gesperrt} />}
    </div>
  </Card>;
}
