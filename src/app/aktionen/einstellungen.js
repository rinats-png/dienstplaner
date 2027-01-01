/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { sicherungenAktionen } from "../../sicherungen-ui.js";
import * as SP from "../../speicher.js";
import { heute } from "../../lib/datum.js";
import { auskunftVomServer } from "../../lib/auskunft-ausgabe.js";
import { lade } from "../../lib/download.js";
import { dateiTeil } from "../../lib/dateiname.js";
import { kiSteuerungAktionen } from "../../lib/ki-steuerung-aktionen.js";
import { planerAktionen, schreibenBestaetigt } from "../../lib/planer-aktionen.js";
import { sitzRolleText } from "../../lib/planer-oberflaeche.js";
import { STEUERUNG_NOCH_UNTERWEGS, steuerungSperreBelegen, steuerungSperreFreigeben } from "../../lib/steuerung-sperre.js";
import { nachSpeichernNachladen } from "../../lib/nachspeichern.js";

const mitAusfallkette = (m, naechstAk) => ({
  ...m,
  einstellungen: {
    ...(m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : {}),
    ausfallkette: naechstAk,
  },
});

const ersetzeMandant = (d, id, fn) => {
  let geaendert = false;
  const mandanten = d.mandanten.map((m) => {
    if (!m || m.id !== id) return m;
    const next = fn(m);
    if (next !== m) geaendert = true;
    return next;
  });
  return geaendert ? { ...d, mandanten } : d;
};

/** Prüft am zurückgelesenen Serverstand, ob `einstellungen.ausfallkette` wie gesendet übernommen wurde (fail-closed). */
export function ausfallketteBestaetigt(soll, ist) {
  if (!soll || typeof soll !== "object" || !ist || typeof ist !== "object") return false;
  if ((ist.an === true) !== (soll.an === true)) return false;
  if ((ist.notfallParallel === true) !== (soll.notfallParallel === true)) return false;
  const norm = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  if (norm(soll.freigabeRef) !== norm(ist.freigabeRef)) return false;
  if (soll.zustellpruefungOk !== undefined && (ist.zustellpruefungOk === true) !== (soll.zustellpruefungOk === true)) return false;
  if (norm(soll.zustellpruefungRef) !== norm(ist.zustellpruefungRef)) return false;
  if (norm(soll.zustellpruefungAm) !== norm(ist.zustellpruefungAm)) return false;
  return true;
}

export function aktionenEinstellungen(k) {
  const { mUpd, melde, ref, sitz, serverstandNachladen, upd } = k;
  const planer = planerAktionen(k);
  return {
      /* Interne Vorgaben (WP-I4): nur org.edit; Form, Stufengrenze und Wann/Wer/Version prüft und setzt der Server. */
      vorgabeSpeichern: (v) => mUpd((m) => {
        const liste = Array.isArray(m.vorgaben) ? m.vorgaben : [];
        return { ...m, vorgaben: liste.some((x) => x.id === v.id) ? liste.map((x) => x.id === v.id ? v : x) : [...liste, v] };
      }, `Vorgabe „${v.name}“ gespeichert`),
      vorgabeStatus: (id, status) => mUpd((m) => ({ ...m,
        vorgaben: (m.vorgaben || []).map((x) => x.id === id ? { ...x, status } : x) }), status === "aktiv" ? "Vorgabe aktiviert" : "Vorgabe deaktiviert"),
      vorgabeLoeschen: (id) => mUpd((m) => ({ ...m, vorgaben: (m.vorgaben || []).filter((x) => x.id !== id) }), "Vorgabe gelöscht"),
      /* WP-I16 Teil 1: Steuerung der Intelligence-Funktionen (Hauptschalter, Funktionen, Frage; Pause des Betriebsrats). */
      ...kiSteuerungAktionen(k),
      /* WP-I7 Teil 6 Stufe 1: Planer-Schalter, Betriebsmodus, Anheften und Lösen (bestätigt erst nach dem Zurücklesen des Serverstands). */
      ...planer,
      /* P0-INT / P0-C: Automatisierungseinstellungen (Opt-in). Schreibt Planer-Modus/Gewichte ausschließlich über kiSteuerung (PUT /api/bestand
         + Rücklese-Bestätigung) sowie `einstellungen.ausfallkette` (`an` fail-closed nur mit nicht-leerem `freigabeRef`; `notfallParallel` unabhängig). */
      setzeAutomatisierung: async (eingabe) => {
        if (!eingabe || typeof eingabe !== "object") return { ok: false, text: "Ungültige Automatisierungseinstellung." };
        if ((sitz && sitz.demo === true) || (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()?.demo === true)) {
          return { ok: false, text: "Im Demo-Modus können Automatisierungseinstellungen nicht geändert werden." };
        }
        const hatNotfall = typeof eingabe.notfallParallel === "boolean";
        const hatAusfallAn = typeof eingabe.ausfallketteAn === "boolean";
        const hatFreigabeRef = eingabe.freigabeRef !== undefined;
        const hatZpOk = typeof eingabe.zustellpruefungOk === "boolean";
        const hatZpRef = eingabe.zustellpruefungRef !== undefined;
        const hatZpAm = eingabe.zustellpruefungAm !== undefined;
        if (hatFreigabeRef && typeof eingabe.freigabeRef !== "string") {
          return { ok: false, text: "Ungültige Freigabereferenz (erwartet wird Text)." };
        }
        if (hatZpRef && typeof eingabe.zustellpruefungRef !== "string") {
          return { ok: false, text: "Ungültige Referenz der Zustellprüfung (erwartet wird Text)." };
        }
        if (hatZpAm && typeof eingabe.zustellpruefungAm !== "string") {
          return { ok: false, text: "Ungültiger Zeitstempel der Zustellprüfung (erwartet wird Text)." };
        }
        const zpAmGueltig = (v) => {
          if (typeof v !== "string" || v.length > 40) return false;
          const s = v.trim();
          if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(s)) return false;
          const [j, m, t] = s.slice(0, 10).split("-").map(Number);
          if (j < 2000 || j > 2999 || m < 1 || m > 12 || t < 1 || t > new Date(Date.UTC(j, m, 0)).getUTCDate()) return false;
          return Number.isFinite(Date.parse(s));
        };
        if (hatAusfallAn && eingabe.ausfallketteAn === true) {
          const refRoh = typeof eingabe.freigabeRef === "string" ? eingabe.freigabeRef.trim() : "";
          const aktuellerMandant = ref && ref.current && Array.isArray(ref.current.mandanten)
            ? ref.current.mandanten.find((x) => sitz && sitz.mandant && x.id === sitz.mandant.id)
            : (sitz && sitz.mandant) || null;
          const aktuellAk = aktuellerMandant && aktuellerMandant.einstellungen && typeof aktuellerMandant.einstellungen === "object"
            && aktuellerMandant.einstellungen.ausfallkette && typeof aktuellerMandant.einstellungen.ausfallkette === "object"
            ? aktuellerMandant.einstellungen.ausfallkette
            : {};
          const gespeicherteRef = typeof aktuellAk.freigabeRef === "string" ? aktuellAk.freigabeRef.trim() : "";
          const wirksameRef = hatFreigabeRef ? refRoh : gespeicherteRef;
          if (!wirksameRef) {
            return { ok: false, text: "Bitte zuerst eine nicht-leere Freigabereferenz (freigabeRef) eintragen, bevor die Ausfallkette aktiviert wird." };
          }
          const wirksamZpOk = hatZpOk ? eingabe.zustellpruefungOk === true : aktuellAk.zustellpruefungOk === true;
          const wirksamZpRef = hatZpRef
            ? eingabe.zustellpruefungRef.trim()
            : (typeof aktuellAk.zustellpruefungRef === "string" ? aktuellAk.zustellpruefungRef.trim() : "");
          const wirksamZpAm = hatZpAm
            ? eingabe.zustellpruefungAm.trim()
            : (typeof aktuellAk.zustellpruefungAm === "string" ? aktuellAk.zustellpruefungAm.trim() : "");
          if (!wirksamZpOk || !wirksamZpRef || !zpAmGueltig(wirksamZpAm)) {
            return { ok: false, text: "Aktivierung abgelehnt: Bitte zuerst die technische Zustellprüfung dokumentieren (zustellpruefungOk, zustellpruefungAm, zustellpruefungRef)." };
          }
        }
        const absicht = {};
        if (eingabe.modus === "deaktiviert" || eingabe.modus === "aus") {
          absicht.planerSchalter = { an: false };
          absicht.planerModus = { modus: "aus" };
        } else if (eingabe.modus === "manuell" || eingabe.modus === "knopfdruck") {
          absicht.planerSchalter = { an: true };
          absicht.planerModus = { modus: "knopfdruck" };
        } else if (eingabe.modus === "automatisch") {
          absicht.planerSchalter = { an: true };
          absicht.planerModus = { modus: "automatisch" };
        }
        if (eingabe.planerGewichte && typeof eingabe.planerGewichte === "object" && !Array.isArray(eingabe.planerGewichte)) {
          absicht.planerGewichte = eingabe.planerGewichte;
        }
        let planerErg = null;
        if (Object.keys(absicht).length > 0) {
          planerErg = await planer.setzePlanerSteuerung(absicht);
          if (planerErg && planerErg.ok === false) return planerErg;
        }
        if (hatAusfallAn || hatNotfall || hatFreigabeRef || hatZpOk || hatZpRef || hatZpAm) {
          const refRoh = typeof eingabe.freigabeRef === "string" ? eingabe.freigabeRef.trim() : "";
          const zpRefRoh = typeof eingabe.zustellpruefungRef === "string" ? eingabe.zustellpruefungRef.trim() : "";
          const zpAmRoh = typeof eingabe.zustellpruefungAm === "string" ? eingabe.zustellpruefungAm.trim() : "";
          let meldungAk = "Ausfallkette-Einstellung gespeichert.";
          if (hatAusfallAn) {
            meldungAk = eingabe.ausfallketteAn
              ? "Ausfallkette-Opt-in gespeichert (wirksam nur bei aktivem Server-Master-Schalter CENTRIC_AUSFALLKETTE_AN)."
              : "Ausfallkette deaktiviert.";
          } else if (hatNotfall) {
            meldungAk = "Ausfallkette-Einstellung gespeichert (Opt-in bleibt unverändert).";
          }
          const berechneAusfallkette = (m) => {
            const altE = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : {};
            const altAk = altE.ausfallkette && typeof altE.ausfallkette === "object" ? altE.ausfallkette : {};
            const altRef = typeof altAk.freigabeRef === "string" ? altAk.freigabeRef.trim() : "";
            const naechsteRef = hatFreigabeRef ? refRoh : altRef;
            const naechstZpOk = hatZpOk ? eingabe.zustellpruefungOk : altAk.zustellpruefungOk === true;
            const altZpRef = typeof altAk.zustellpruefungRef === "string" ? altAk.zustellpruefungRef.trim() : "";
            const altZpAm = typeof altAk.zustellpruefungAm === "string" ? altAk.zustellpruefungAm.trim() : "";
            const naechstZpRef = hatZpRef ? zpRefRoh : altZpRef;
            const naechstZpAm = hatZpAm ? zpAmRoh : altZpAm;
            const zpVollstaendig = naechstZpOk === true && naechstZpRef.length > 0 && zpAmGueltig(naechstZpAm);
            let naechstAn = altAk.an === true && altRef.length > 0 && zpVollstaendig;
            if (hatAusfallAn) {
              naechstAn = eingabe.ausfallketteAn === true && naechsteRef.length > 0 && zpVollstaendig;
            } else if ((hatFreigabeRef && !naechsteRef) || !zpVollstaendig) {
              naechstAn = false;
            }
            const naechstAk = {
              ...altAk,
              an: naechstAn,
              notfallParallel: hatNotfall ? eingabe.notfallParallel : altAk.notfallParallel === true,
              ...(hatZpOk || altAk.zustellpruefungOk !== undefined ? { zustellpruefungOk: naechstZpOk } : {}),
            };
            if (naechsteRef) naechstAk.freigabeRef = naechsteRef;
            else delete naechstAk.freigabeRef;
            if (naechstZpRef) naechstAk.zustellpruefungRef = naechstZpRef;
            else delete naechstAk.zustellpruefungRef;
            if (zpAmGueltig(naechstZpAm)) naechstAk.zustellpruefungAm = naechstZpAm;
            else delete naechstAk.zustellpruefungAm;
            return naechstAk;
          };
          /* L-08: Mit Server-Bestätigungskontext (`upd` + Bestand in `ref.current`, wie in App.jsx) schreibt
             `setzeAutomatisierung` sofort über `schreibenBestaetigt` und rollt bei Server-Ablehnung (z. B.
             422 AUSFALLKETTE_ZUSTELLPRUEFUNG_FEHLT) inkl. Ausstandsbereinigung sauber zurück. In reinen
             Unit-Harnesses ohne `upd` bleibt der synchrone `mUpd`-Rückfall kompatibel erhalten. */
          const s = ref && ref.current;
          const id = (s && s.session && s.session.mandantId) || (sitz && sitz.mandant && sitz.mandant.id) || null;
          if (typeof upd === "function" && s && Array.isArray(s.mandanten) && id) {
            const m0 = s.mandanten.find((x) => x && x.id === id);
            if (!m0) {
              const text = "Der Betrieb ist nicht geladen.";
              melde(text, null);
              return { ok: false, text };
            }
            if (!steuerungSperreBelegen()) {
              melde(STEUERUNG_NOCH_UNTERWEGS, null);
              return { ok: false, text: STEUERUNG_NOCH_UNTERWEGS };
            }
            try {
              const ohneOffenesVorher = typeof SP.schreibenAusstehend === "function" && typeof SP.ausstehend === "function"
                ? (!SP.schreibenAusstehend() && !SP.ausstehend())
                : true;
              const vorherHatAk = !!(m0.einstellungen && typeof m0.einstellungen === "object"
                && Object.prototype.hasOwnProperty.call(m0.einstellungen, "ausfallkette"));
              const vorherAk = vorherHatAk ? m0.einstellungen.ausfallkette : undefined;
              const naechstAk = berechneAusfallkette(m0);
              const neuBestand = ersetzeMandant(s, id, (m) => mitAusfallkette(m, naechstAk));
              const ausstandBereinigen = () => {
                if (ohneOffenesVorher && typeof SP.allesAusstehendeVerwerfen === "function") {
                  SP.allesAusstehendeVerwerfen();
                }
              };
              const zurueckSetzen = (d) => ersetzeMandant(d, id, (m) => {
                const e = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : null;
                const hat = !!e && Object.prototype.hasOwnProperty.call(e, "ausfallkette");
                if (vorherHatAk ? (hat && e.ausfallkette === vorherAk) : !hat) return m;
                const naechstE = { ...(e || {}) };
                if (vorherHatAk) naechstE.ausfallkette = vorherAk;
                else delete naechstE.ausfallkette;
                return { ...m, einstellungen: naechstE };
              });
              const mitServer = (sm) => (d) => ersetzeMandant(d, id, (m) => {
                const sE = sm && sm.einstellungen && typeof sm.einstellungen === "object" ? sm.einstellungen : null;
                const hatS = !!sE && Object.prototype.hasOwnProperty.call(sE, "ausfallkette");
                if (hatS) return mitAusfallkette(m, sE.ausfallkette);
                const e = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : null;
                if (!e || !Object.prototype.hasOwnProperty.call(e, "ausfallkette")) return m;
                const naechstE = { ...e };
                delete naechstE.ausfallkette;
                return { ...m, einstellungen: naechstE };
              });
              return await schreibenBestaetigt({
                neu: neuBestand,
                id,
                durch: sitzRolleText(sitz),
                melde,
                textOk: meldungAk,
                bestaetigt: (sm) => ausfallketteBestaetigt(naechstAk, sm && sm.einstellungen ? sm.einstellungen.ausfallkette : null),
                bei: {
                  bestaetigt: (sm) => upd(mitServer(sm)),
                  abgelehnt: (sm) => { ausstandBereinigen(); upd(sm ? mitServer(sm) : zurueckSetzen); },
                  zurueck: () => {
                    if (ohneOffenesVorher && typeof k.standZuruecknehmen === "function") {
                      k.standZuruecknehmen(s);
                    } else {
                      ausstandBereinigen();
                      upd(zurueckSetzen);
                    }
                  },
                },
              });
            } finally {
              steuerungSperreFreigeben();
            }
          }
          mUpd((m) => mitAusfallkette(m, berechneAusfallkette(m)), meldungAk);
          return { ok: true, text: meldungAk };
        }
        return planerErg || { ok: true };
      },
      /* --- Tour und Einstellungen --- */
      /* Wer die Tour ausdrücklich startet, hebt damit auch das frühere
         Wegklicken und Einklappen auf — sonst öffnete sich eine Tour, die
         man gerade angefordert hat, sofort wieder einzeilig. */
      tourStarten: (vonVorn) => mUpd((m) => ({ ...m, personen: m.personen.map((x) =>
        x.id === sitz.person.id ? { ...x, tour: vonVorn
          ? { schritt: 0, gesehen: [], fertig: false, nichtMehr: false, offen: true,
              zurueckgestellt: false, eingeklappt: false }
          : { ...(x.tour || {}), offen: true, fertig: false,
              zurueckgestellt: false, eingeklappt: false } } : x) }), null),
      tourSchritt: (idx, gesehenId) => mUpd((m) => ({ ...m, personen: m.personen.map((x) => {
        if (x.id !== sitz.person.id) return x;
        const t = x.tour || {};
        const g = gesehenId && !(t.gesehen || []).includes(gesehenId)
          ? [...(t.gesehen || []), gesehenId] : (t.gesehen || []);
        return { ...x, tour: { ...t, schritt: idx, gesehen: g, offen: true } };
      }) }), null),
      /* Schließen unterscheidet zwei Fälle: „später fortsetzen" merkt sich die
         Stelle, „nicht mehr anzeigen" schaltet den Selbststart ab. Beides ist
         reversibel — unter Einstellungen.
         `zurueckgestellt` hält das Wegklicken über den Ansichtswechsel
         hinweg: ohne das startete die Tour sofort wieder, solange noch kein
         Schritt gesehen war. */
      tourSchliessen: (fuerImmer) => mUpd((m) => ({ ...m, personen: m.personen.map((x) =>
        x.id === sitz.person.id ? { ...x, tour: { ...(x.tour || {}), offen: false,
          zurueckgestellt: true, ...(fuerImmer ? { nichtMehr: true } : {}) } } : x) }), null),
      /* Eingeklappt heißt: weiterhin da, aber einzeilig. Der Zustand gehört
         zur Person, nicht in eine Sitzungsvariable — sonst steht die Tour
         nach jedem Neuladen wieder in voller Höhe im Bild. */
      tourEinklappen: (an) => mUpd((m) => ({ ...m, personen: m.personen.map((x) =>
        x.id === sitz.person.id ? { ...x, tour: { ...(x.tour || {}), eingeklappt: !!an } } : x) }), null),
      tourBeenden: () => mUpd((m) => ({ ...m, personen: m.personen.map((x) =>
        x.id === sitz.person.id ? { ...x, tour: { ...(x.tour || {}), offen: false,
          fertig: true, schritt: 0 } } : x) }), null),
      /* Der Schalter verspricht „startet beim Öffnen von selbst". Wird er
         wieder eingeschaltet, muss deshalb auch ein früheres Wegklicken
         fallen — sonst bliebe das Versprechen ohne Wirkung. */
      setzeTourAnzeige: (an) => mUpd((m) => ({ ...m, personen: m.personen.map((x) =>
        x.id === sitz.person.id ? { ...x, tour: { ...(x.tour || {}), nichtMehr: !an,
          ...(an ? { zurueckgestellt: false } : {}) } } : x) }), null),

      /* Persönliche Vorliebe — nicht zu verwechseln mit setzeEinstellung,
         das betriebsweite Festlegungen ändert. */
      setzeMeineEinstellung: (feld, wert) => mUpd((m) => ({ ...m, personen: m.personen.map((x) =>
        x.id === sitz.person.id ? { ...x, [feld]: wert } : x) }), null),

      /* Eine geänderte Anmeldeadresse wird serverseitig vermerkt (`emailGeaendert`,
         `emailVorher`, `adressAenderungen` — SI-01); der Client sendet nur `email`. */
      setzeAnmeldeadresse: (wert) => {
        if (!sitz.person || !sitz.mandant) return false;
        const neu = wert || null;
        const aktuellerMandant = ref && ref.current && Array.isArray(ref.current.mandanten)
          ? ref.current.mandanten.find((x) => x.id === sitz.mandant.id)
          : null;
        const aktuellePerson = aktuellerMandant && Array.isArray(aktuellerMandant.personen)
          ? aktuellerMandant.personen.find((x) => x.id === sitz.person.id)
          : sitz.person;
        const altAktuell = (aktuellePerson && aktuellePerson.email) || null;
        if (altAktuell === neu) return false;
        mUpd((m) => {
          const alt = (m.personen.find((x) => x.id === sitz.person.id) || sitz.person).email || null;
          if (alt === neu) return m;
          return { ...m, personen: m.personen.map((x) => x.id === sitz.person.id
            ? { ...x, email: neu } : x) };
        }, "Anmeldeadresse geändert");
        if (typeof serverstandNachladen === "function") nachSpeichernNachladen(serverstandNachladen).catch(() => {});
        return true;
      },

      sicherungAnlegen: async () => { try { await SP.sicherung(); return true; } catch (e) { melde(e.message); return false; } },
      /* WP-25: Liste und Zurückspielen (sicherungenLaden, zurueckspielen) — die Einstellungen
         reichen sie an SicherungenVerwalten weiter. Fehlten sie hier, bliebe die Liste bei „Lädt …“. */
      ...sicherungenAktionen(SP),
      /* W5 (Exportwege): angemeldet die vollständige Auskunft des Servers über die eigene Person (src/lib/auskunft-ausgabe.js);
         vorher nur Personendatensatz, Abwesenheiten und Anträge aus dem Browser — „Alles, was über dich gespeichert ist“
         stimmte nicht. Ohne Anmeldung (Vorführbestand) wie bisher. */
      auskunftErzeugen: async (pid) => {
        if (SP.angemeldet()) { await auskunftVomServer(undefined, pid, { melde, setAusgabe: k.setAusgabe }); return; }
        const mm = ref.current.mandanten.find((x) => x.id === (ref.current.session || {}).mandantId);
        if (!mm) return;
        const pp = (mm.personen || []).find((x) => x.id === pid);
        if (!pp) return;
        const inhalt = JSON.stringify({ person: pp,
          abwesenheiten: (mm.abwesenheiten || []).filter((a) => a.personId === pid),
          anfragen: (mm.anfragen || []).filter((a) => a.personId === pid),
          erstellt: new Date().toISOString() }, null, 2);
        if (lade(`auskunft-${dateiTeil(pp.nachname)}-${heute()}.json`, inhalt, "application/json;charset=utf-8")) melde("Auskunft erzeugt.");
        else melde("Die Datei ließ sich nicht speichern.");
      },

  };
}
