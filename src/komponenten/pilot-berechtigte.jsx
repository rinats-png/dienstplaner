import { Btn, Field, Inp, Sel } from "../ui/bausteine.jsx";

function neuePerson(tag, key) {
  return { key, id: "", kanal: "email", adresseRef: "", benanntAm: tag, benanntDurch: "", ausdruecklichBenannt: false };
}

export function personenLaden(liste, tag) {
  return liste?.length ? liste.map((p, key) => ({ ...p, key })) : [neuePerson(tag, 0)];
}

export function personenSpeichern(liste) {
  return liste.map((p) => ({
    id: p.id.trim(), kanal: p.kanal,
    ...(p.adresseRef?.trim() ? { adresseRef: p.adresseRef.trim() } : {}),
    benanntAm: p.benanntAm, benanntDurch: p.benanntDurch.trim(),
    ausdruecklichBenannt: p.ausdruecklichBenannt === true,
  }));
}

function doppelt(liste) {
  const ids = liste.map((p) => p.id.trim().toLowerCase()).filter(Boolean);
  return new Set(ids).size !== ids.length;
}

export function personenBereit(liste) {
  return liste.length > 0 && !doppelt(liste) && liste.every((p) =>
    p.id.trim() && p.kanal && p.benanntAm && p.benanntDurch.trim() && p.ausdruecklichBenannt === true);
}

export function PilotBerechtigte({ titel, liste, kanaele, heute, setzen }) {
  return <section aria-label={titel}>
    {liste.map((p, i) => {
      const ersetzen = (werte) => setzen(liste.map((alt) => alt === p ? { ...p, ...werte } : alt));
      const aendern = (feld, wert) => ersetzen({ [feld]: wert, ausdruecklichBenannt: false });
      return <fieldset key={p.key}>
        <legend>{titel} {i + 1}</legend>
        <Field label="Kennung"><Inp value={p.id} maxLength={120} onChange={(e) => aendern("id", e.target.value)} /></Field>
        <Field label="Kanal"><Sel value={p.kanal} onChange={(e) => aendern("kanal", e.target.value)}>
          {kanaele.map((k) => <option key={k} value={k}>{k}</option>)}</Sel></Field>
        <Field label="Referenz (optional)"><Inp value={p.adresseRef || ""} maxLength={160} onChange={(e) => aendern("adresseRef", e.target.value)} /></Field>
        <Field label="Benannt durch"><Inp value={p.benanntDurch} maxLength={120} onChange={(e) => aendern("benanntDurch", e.target.value)} /></Field>
        <Field label="Benannt am"><Inp type="date" value={p.benanntAm.slice(0, 10)} onChange={(e) => aendern("benanntAm", e.target.value)} /></Field>
        <label><input type="checkbox" checked={p.ausdruecklichBenannt === true}
          onChange={(e) => ersetzen({ ausdruecklichBenannt: e.target.checked })} /> Diese Person wurde ausdrücklich benannt.</label>
        {liste.length > 1 && <Btn type="button" kind="quiet" onClick={() => setzen(liste.filter((alt) => alt !== p))}>
          {titel} {i + 1} entfernen</Btn>}
      </fieldset>;
    })}
    {doppelt(liste) && <p role="alert">Jede Kennung darf in dieser Liste nur einmal vorkommen.</p>}
    <Btn type="button" kind="quiet" onClick={() => setzen([...liste, neuePerson(heute(), liste[liste.length - 1].key + 1)])}>
      {titel} hinzufügen</Btn>
  </section>;
}
