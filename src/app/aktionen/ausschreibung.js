/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { uid, zeitText } from "../../lib/format.js";
import { ausschreibungDerEinheit, bewerbbarOhneHinweis, darfSichBewerben } from "../../lib/offene-schichten.js";
import { anBereichErlaubt, schutzSperre, abwesenheitAm, abwesenheitTagAufheben, bestaetigungVermerken, vorlauf, eigeneEinheitVon } from "../../lib/fachlogik.js";
import { darf } from "../../lib/berechtigung.js";
import { baueMitteilung } from "../../lib/zustellung.js";
import { fKurz } from "../../lib/datum.js";
import { REGELSTAND } from "../../regelwerk.js";
import * as SP from "../../speicher.js";
import { sofortOderKlassisch } from "../../lib/sofortweg.js";
import { vergabeVeraltet, vergabeHinweis, bewusstBestaetigt, betriebJetzt } from "../../lib/veraltet.js";
import { behalten } from "../../lib/mitteilungsliste.js";

export function aktionenAusschreibung(k) {
  const { mUpd, melde, ref, sitz, wer } = k;
  const akt = {
      /* --- Offene Schichten --- */
      schreibeAus: (datum, dienstId, hinweis) => mUpd((m) => {
        const eigene = darf(sitz, "plan.edit.all") ? null : eigeneEinheitVon(sitz);
        if (!darf(sitz, "plan.edit.all") && (!eigene || (m.einheiten || []).some((e) => e && e.pool && String(e.id) === String(eigene)))) {
          melde("Ohne eigenen Bereich (oder im Pool) keine Ausschreibung."); return m;
        }
        if ((m.ausschreibungen || []).some((a) => a.datum === datum
          && a.dienstId === dienstId && a.status === "offen"
          && (eigene === null || ausschreibungDerEinheit(a, eigene)))) {
          melde("Diese Schicht ist bereits ausgeschrieben."); return m;
        }
        const da = m.dienstarten.find((x) => x.id === dienstId);
        const a = { id: uid("as"), datum, dienstId,
          ...(eigene !== null && eigene !== undefined ? { einheitId: eigene } : {}),
          hinweis: hinweis || "", status: "offen",
          erstellt: new Date().toISOString(),
          durch: [sitz.person.vorname, sitz.person.nachname].filter(Boolean).join(" "),
          bewerbungen: [], vergebenAn: null };
        /* Nur die unterrichten, die sich tatsächlich bewerben dürfen —
           eine Mitteilung über einen Dienst, den man nicht nehmen kann,
           ist Lärm. */
        /* Die Schichtverantwortung unterrichtet nur ihren Bereich (Commit C1);
           `einheitId` wird optimistisch für die sofortige Anzeige gesetzt, maßgeblich
           überschreibt der Server sie mit der eigenen Einheit der Sitzung. */
        const mNeu = { ...m, ausschreibungen: [...(m.ausschreibungen || []), a] };
        const nachr = m.personen
          .filter((p) => bewerbbarOhneHinweis(mNeu, p.id, a) && anBereichErlaubt(sitz, p))
          .map((p) => baueMitteilung(m, p.id, "offeneSchicht",
            `Offene Schicht am ${fKurz(datum)}`,
            `${da ? da.name : dienstId}${da ? ` · ${zeitText(da)}` : ""}${hinweis ? ` · ${hinweis}` : ""}`,
            "offene")).filter(Boolean);
        melde(`Ausgeschrieben · ${nachr.length === 1 ? "1 Person" : `${nachr.length} Personen`} unterrichtet.`);
        return { ...m, ausschreibungen: [a, ...(m.ausschreibungen || [])].slice(0, 500),
          nachrichten: [...nachr, ...(m.nachrichten || [])].filter(behalten) };
      }, "Schicht ausgeschrieben"),

      bewirbDich: (asId, text) => mUpd((m) => {
        const a = (m.ausschreibungen || []).find((x) => x.id === asId);
        /* Die eigene Person aus der Sitzung — nie aus dem Betrieb (Commit D1c). */
        const pid = sitz.person.id;
        if (!a) { melde("Ausschreibung nicht gefunden."); return m; }
        const pruef = darfSichBewerben(m, pid, a);
        if (!pruef.darf) { melde(`Bewerbung nicht möglich: ${pruef.grund}.`); return m; }
        const hinw = pruef.hinweise || [];
        melde(hinw.length ? `Bewerbung eingegangen, mit Hinweis: ${hinw[0]}. Die Planung entscheidet.`
          : "Bewerbung eingegangen. Die Planung entscheidet.");
        return { ...m, ausschreibungen: m.ausschreibungen.map((x) => x.id !== asId ? x
          : { ...x, bewerbungen: [...(x.bewerbungen || []),
              { personId: pid, zeit: new Date().toISOString(), text: text || "",
                ...(hinw.length ? { hinweise: hinw } : {}) }] }) };
      }, "Auf offene Schicht beworben"),

      ziehBewerbungZurueck: (asId) => mUpd((m) => {
        const pid = sitz.person.id;
        melde("Bewerbung zurückgezogen.");
        return { ...m, ausschreibungen: (m.ausschreibungen || []).map((x) => x.id !== asId ? x
          : { ...x, bewerbungen: (x.bewerbungen || []).filter((b) => b.personId !== pid) }) };
      }, "Bewerbung zurückgezogen"),

      /* P18-9a: im aktivierten Betrieb über den Sofortweg (src/lib/sofortweg.js); sonst unverändert. */
      vergibSchicht: (asId, personId, best) => sofortOderKlassisch(k, "vergabe", { asId, personId, best }, () => mUpd((m0) => {
        let m = m0;
        const veraltet = vergabeVeraltet(m, asId, personId, best);
        if (veraltet) { melde(veraltet); return m; }
        const a = m.ausschreibungen.find((x) => x.id === asId);
        const p = m.personen.find((x) => x.id === personId);
        const da = m.dienstarten.find((x) => x.id === a.dienstId);
        const sperre = schutzSperre(m, p, a.datum, da);
        if (sperre) { melde(`Nicht möglich: ${sperre.text}.`); return m; }
        /* Zwischen Bewerbung und Zuschlag können Tage liegen. Geprüft wird
           im Warndialog vor dem Aufruf; hier wird nicht mehr abgebrochen,
           sondern die Bestätigung festgehalten (E-19). */
        const abw = abwesenheitAm(m, personId, a.datum);
        if (abw && !(best && best.abwesenheitAufheben)) {
          melde(`${p.vorname} ${p.nachname} ist am ${fKurz(a.datum)} abwesend. Erst die Abwesenheit für diesen Tag aufheben.`);
          return m;
        }
        if (abw) m = { ...m, abwesenheiten: abwesenheitTagAufheben(m, personId, a.datum).abwesenheiten };
        m = bestaetigungVermerken(m, best, wer(), "ausschreibung");
        const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        const abgelehnt = (a.bewerbungen || []).filter((b) => b.personId !== personId);
        const nachr = [
          baueMitteilung(m, personId, "planGeaendert",
            `Du hast die Schicht am ${fKurz(a.datum)}`,
            `${da ? da.name : a.dienstId}${da ? ` · ${zeitText(da)}` : ""} — du bist eingeteilt.`,
            "meine", a.datum),
          ...abgelehnt.filter((b) => anBereichErlaubt(sitz, m.personen.find((x) => x.id === b.personId)))
            .map((b) => baueMitteilung(m, b.personId, "antragEntschieden",
            `Schicht am ${fKurz(a.datum)} anderweitig vergeben`,
            "Danke für die Meldung — beim nächsten Mal hast du Vorrang.", "offene")),
        ].filter(Boolean);
        melde(`${p.vorname} ${p.nachname} eingeteilt.`);
        return { ...m,
          abweichungen: { ...m.abweichungen, [`${personId}|${a.datum}`]: a.dienstId },
          aenderungen: [{ id: uid("c"), personId, datum: a.datum, von: "-", nach: a.dienstId,
            zeit: jetzt, regelstand: REGELSTAND.version, vorlauf: vorlauf(a.datum) }, ...(m.aenderungen || [])].slice(0, 800),
          ausschreibungen: m.ausschreibungen.map((x) => x.id !== asId ? x
            : { ...x, status: "vergeben", vergebenAn: personId, vergebenZeit: jetzt }),
          nachrichten: [...nachr, ...(m.nachrichten || [])].filter(behalten) };
      }, "Offene Schicht vergeben")),

      ziehAusschreibungZurueck: (asId) => mUpd((m) => {
        melde("Ausschreibung zurückgezogen.");
        return { ...m, ausschreibungen: (m.ausschreibungen || []).map((x) => x.id !== asId ? x
          : { ...x, status: "zurueckgezogen" }) };
      }, "Ausschreibung zurückgezogen"),

      /* --- Zustellung --- */
      setzeEmail: (pid, wert) => mUpd((m) => ({ ...m, personen: m.personen.map((p) =>
        p.id === pid ? { ...p, email: wert || null } : p) }), null),
      setzeZustellung: (pid, art, weg, an) => mUpd((m) => ({ ...m, personen: m.personen.map((p) =>
        p.id === pid ? { ...p, zustellung: { ...(p.zustellung || {}),
          [art]: { ...((p.zustellung || {})[art] || {}), [weg]: an } } } : p) }), null),
      setzeZustellungKanal: (pid, weg, an) => mUpd((m) => ({ ...m, personen: m.personen.map((p) =>
        p.id === pid ? { ...p, zustellung: { ...(p.zustellung || {}),
          kanal: { ...((p.zustellung || {}).kanal || {}), [weg]: an } } } : p) }), null),
      pushUmschalten: async (ein) => {
        const pid = (ref.current.session || {}).personId;
        if (!pid) return;
        try {
          /* Die Anmeldung liegt nur im Push-Register des Servers (/zustellung/anmelden, -abmelden: Person, Betrieb und Raum
             aus der Sitzung). W5: kein Merker mehr über das Ganzspeichern des Bestands — eine Geräteeinstellung löste bei
             veraltetem Stand sonst „Gleichzeitig bearbeitet“ aus. Die Anzeige liest den Stand dieses Geräts (SP.pushAktiv). */
          if (ein) {
            await SP.pushEinschalten(pid);
            melde("Mitteilungen eingeschaltet.");
          } else {
            await SP.pushAusschalten(pid);
            melde("Mitteilungen ausgeschaltet.");
          }
        } catch (e) { melde(e.message); }
      },

  };
  /* Inzwischen anderweitig gedeckt: Überbesetzen bleibt möglich, aber nur bestätigt — vor beiden Wegen (sofort und bisher). */
  const vergeben = akt.vergibSchicht;
  akt.vergibSchicht = (asId, personId, best) => {
    const m = betriebJetzt(k);
    const hinweis = m && !vergabeVeraltet(m, asId, personId, best) && vergabeHinweis(m, asId);
    if (hinweis && !bewusstBestaetigt(hinweis)) { melde("Nicht eingeteilt, die Ausschreibung bleibt offen."); return undefined; }
    return vergeben(asId, personId, best);
  };
  return akt;
}
