import { useRef, useState } from "react";
import { Btn, Field, Inp } from "../ui/bausteine.jsx";
import { lageHandlung, zugangsdaten } from "../speicher.js";
import { mitFrischemBetreiberFaktor } from "../lib/betreiber-faktor-prompt.js";

const start = { raum: "", mandantId: "", personId: "", betroffen: false, benannt: false };
const datum = (t) => new Date(t).toLocaleString("de-DE", {
  dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Berlin",
});

export function DatenschutzErstinformation({ vorfall, gesperrt }) {
  const [form, setForm] = useState(start);
  const [stand, setStand] = useState(null);
  const [fehler, setFehler] = useState("");
  const [zeit, setZeit] = useState("");
  const [bestaetigt, setBestaetigt] = useState(false);
  const [wartet, setWartet] = useState(false);
  const aktiv = useRef(false);
  const ziel = Date.parse(vorfall.kenntnis) + 24 * 3600000;
  const bereit = form.raum.trim() && form.mandantId.trim() && form.personId.trim()
    && form.betroffen && form.benannt;
  const zurueck = () => {
    setStand(null);
    setZeit("");
    setBestaetigt(false);
    setFehler("");
  };
  const feld = (name, label) => <Field label={label}>
    <Inp maxLength={120} autoComplete="off" value={form[name]}
      onChange={(e) => {
        zurueck();
        setForm({ ...form, [name]: e.target.value, betroffen: false, benannt: false });
      }} />
  </Field>;
  const haken = (name, label) => <label>
    <input type="checkbox" checked={form[name]} onChange={(e) => {
      zurueck();
      setForm({ ...form, [name]: e.target.checked });
    }} /> {label}
  </label>;

  async function handeln(schritt) {
    if (aktiv.current || gesperrt || !bereit) return;
    const gemeldet = new Date(zeit);
    if (schritt === "vermerken" && (!bestaetigt || !Number.isFinite(gemeldet.getTime()))) {
      setFehler("Bitte den Zeitpunkt der tatsächlichen Information angeben und bestätigen.");
      return;
    }
    const zugang = zugangsdaten();
    const daten = {
      aktion: "vorfall-information", schritt, id: vorfall.id, status: vorfall.status,
      kenntnis: vorfall.kenntnis, raum: form.raum.trim(), mandantId: form.mandantId.trim(),
      personId: form.personId.trim(), betroffen: form.betroffen, benannt: form.benannt,
      stand: stand?.stand,
      ...(schritt === "vermerken" ? { persoenlich: true, informiertAm: gemeldet.toISOString() } : {}),
    };
    aktiv.current = true;
    setWartet(true);
    zurueck();
    try {
      const antwort = await mitFrischemBetreiberFaktor((zweifaktor) => {
        if (zugang !== zugangsdaten()) throw new Error("Zugang geändert. Bitte neu laden.");
        return lageHandlung({ ...daten, zweifaktor });
      }, { aktion: "Diese Vorfallzuordnung" });
      if (zugang !== zugangsdaten() || antwort?.versand !== false || !Array.isArray(antwort.verlauf))
        throw new Error("Stand unklar. Bitte die Zuordnung erneut prüfen.");
      setStand(antwort);
    } catch (e) {
      setFehler(e.offen ? "Ergebnis offen. Vor einer Wiederholung zuerst den Verlauf laden." : e.message);
    } finally { aktiv.current = false; setWartet(false); }
  }

  return <details style={{ flexBasis: "100%", minWidth: 0 }}>
    <summary style={{ cursor: "pointer", paddingBlock: 12 }}>
      Verantwortlichen informieren · internes Ziel {Number.isFinite(ziel) ? datum(ziel) : "unbekannt"}
    </summary>
    <p>Unverzüglich den vereinbarten sicheren Meldeweg nutzen, auch wenn die Zuordnung hier scheitert.
      Die 24 Stunden sind ein internes Ziel. Diese Ansicht versendet nichts.</p>
    <fieldset disabled={wartet || gesperrt} aria-busy={wartet}
      style={{ display: "grid", gap: 12, margin: 0, border: 0, minWidth: 0, padding: 0 }}>
      <legend>Betroffenen Vertrag einzeln zuordnen</legend>
      {feld("raum", "Datenraum laut Vertrag")}
      {feld("mandantId", "Betriebskennung laut Vertrag")}
      {feld("personId", "Personenkennung des autorisierten Datenschutzkontakts")}
      {haken("betroffen", "Die Betroffenheit dieses Vertrags ist geprüft.")}
      {haken("benannt", "Die Person ist nach der dokumentierten Weisung für Vorfallinformationen benannt.")}
      <Btn disabled={!bereit} onClick={() => handeln("pruefen")}>Kontakt prüfen und Verlauf laden</Btn>
      {stand && <div role="status">
        <p>{stand.rolle} · Kein Versand aus CENTRIC.</p>
        {stand.verlauf.length === 0 && <p>Keine Zuordnung vermerkt.</p>}
        {stand.verlauf.map((e) => <p key={e.art}>
          {e.art === "zugeordnet" ? "Zuordnung erfasst" : "Manuelle Information laut Betreiber am " + datum(e.informiertAm)}
          {" · dokumentiert " + datum(e.am) + " (Berlin)"}
        </p>)}
      </div>}
      {stand?.stand && stand.verlauf.length === 0 &&
        <Btn onClick={() => handeln("zuordnen")}>Geprüfte Zuordnung speichern</Btn>}
      {stand?.stand && stand.verlauf.length === 1 && <>
        <p>Dem Verantwortlichen über den vereinbarten Kontakt die bekannten Angaben zu Art, Umfang,
          Folgen, Ansprechpartner und Abhilfe mitteilen. Fehlende Angaben zeitnah ergänzen.
          Keine Vorfallsinhalte hier eintragen.</p>
        <Field label="Tatsächliche Erstinformation (Ortszeit dieses Geräts)">
          <Inp type="datetime-local" step="1" value={zeit}
            onChange={(e) => { setZeit(e.target.value); setBestaetigt(false); }} />
        </Field>
        {zeit && Number.isFinite(Date.parse(zeit)) && <span>Berlin {datum(zeit)}</span>}
        <label><input type="checkbox" checked={bestaetigt} onChange={(e) => setBestaetigt(e.target.checked)} />
          Ich habe den Verantwortlichen über den geprüften Weg tatsächlich informiert.</label>
        <Btn disabled={!bestaetigt || !zeit} onClick={() => handeln("vermerken")}>Manuelle Information dokumentieren</Btn>
      </>}
      {fehler && <div role="alert">{fehler}</div>}
    </fieldset>
  </details>;
}
