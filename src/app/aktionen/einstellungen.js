/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { sicherungenAktionen } from "../../sicherungen-ui.js";
import * as SP from "../../speicher.js";
import { heute } from "../../lib/datum.js";
import { auskunftVomServer } from "../../lib/auskunft-ausgabe.js";
import { lade } from "../../lib/download.js";
import { dateiTeil } from "../../lib/dateiname.js";
import { kiSteuerungAktionen } from "../../lib/ki-steuerung-aktionen.js";
import { planerAktionen } from "../../lib/planer-aktionen.js";

export function aktionenEinstellungen(k) {
  const { mUpd, melde, ref, sitz } = k;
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
        if (Object.keys(absicht).length > 0) {
          const erg = await planer.setzePlanerSteuerung(absicht);
          if (erg && erg.ok === false) return erg;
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
          mUpd((m) => {
            const altE = m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : {};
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
            return {
              ...m,
              einstellungen: {
                ...altE,
                ausfallkette: naechstAk,
              },
            };
          }, meldungAk);
        }
        return { ok: true };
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

      /* Eine geänderte Anmeldeadresse wird vermerkt — der Betreiber sieht
         daran, wenn ein Zugang den Besitzer wechselt. */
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
            ? { ...x, email: neu, emailGeaendert: new Date().toISOString(),
                emailVorher: alt } : x),
            adressAenderungen: [{ personId: sitz.person.id, von: alt, nach: neu,
              zeit: new Date().toISOString() }, ...(m.adressAenderungen || [])].slice(0, 200) };
        }, "Anmeldeadresse geändert");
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
