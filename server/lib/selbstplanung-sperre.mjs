/* ==========================================================================
   SELBSTPLANUNG — die sperrenden Regeln beim Selbsteintrag (eine Fassung)

   Betreiberentscheidung 12.12.2026 (Abschnitt 3): In der Selbstplanung bleibt
   Unzulässiges gesperrt. Bis dahin prüfte nur der Browser; der Schreibweg nahm
   jeden Eintrag an. Jetzt rechnen Browser (src/lib/selbstplanung.js
   darfSelbstEintragen) und Server (rechte.mjs zusammenfuehren) mit
   selbstEintragPruefen — eine Funktion, keine zweite Prüflogik.

   Der Server prüft nur NEUE oder GEÄNDERTE Einträge der eigenen Person in
   einer offenen Runde. Bestand wird nicht nachgeprüft, die Planung für andere
   und der Dienstplan selbst bleiben unberührt.
   ========================================================================== */
import { addDays, ruhezeitStunden, ruhezeitWirksamFuer, JUGEND_FREIZEIT_STUNDEN, istMinderjaehrigAm } from "./regelwerk.mjs";
import { imDienst, ruhezeitStufe } from "./fachpruefung.mjs";
import { sperrtBefund } from "./bestaetigungen.mjs";
import { hindernisBefunde } from "./engine/einsatz.mjs";
import { heute } from "./engine/zeit.mjs";
import { fKurz } from "./engine/textformat.mjs";
import { betriebMitEinsatz } from "./einsatz-ueberlagerung.mjs";
import { entwurfVerbergenFuer, laufenderTag } from "./planfreigabe.mjs";

/**
 * Reicht die Ruhezeit zwischen zwei Diensten an aufeinanderfolgenden Tagen?
 * Nutzt dasselbe Zeitfenster wie die Prüfung — sonst würden Selbstplanung
 * und Prüfung zu verschiedenen Ergebnissen kommen.
 */
export function ruhezeitVerletzt(m, davor, danach, datumDavor, person = null) {
  const d1 = datumDavor || heute();
  /* Die eine Rechnung (regelwerk.mjs ruhezeitStunden): ab Ende des letzten Abschnitts, über Mitternacht, mit Zeitumstellung. */
  const ruhe = ruhezeitStunden(d1, davor, danach, 1);
  return !(ruhe >= ruhezeitWirksamFuer((m.einstellungen || {}).ruhezeit, person, d1));   // Erwachsene mind. 11 h, < 18 mind. 12 h
}

/**
 * Darf sich diese Person an diesem Tag für diesen Dienst eintragen?
 * @returns {{ grund: string } | { grund: null, da: any, hinweise: string[] }} `grund`: gesperrt; sonst die Hinweise, die nicht sperren.
 */
export function selbstEintragPruefen(m, runde, personId, datum, dienstId) {
  const p = m.personen.find((x) => x.id === personId);
  if (!p) return { grund: "Person unbekannt" };
  const da = (m.dienstarten || []).find((x) => x && x.id === dienstId);
  /* W189 (F31 a): keine neue Einteilung mit einer archivierten Dienstart. */
  if (da && da.archiviert === true) return { grund: "die Dienstart ist archiviert" };
  if (!runde || runde.status !== "offen") return { grund: "die Runde läuft nicht" };
  if (datum.slice(0, 7) !== runde.monat) return { grund: "liegt außerhalb des Planungsmonats" };
  if (!imDienst(p, datum)) return { grund: "an diesem Tag nicht beschäftigt" };

  const schon = (runde.eintraege || []).find((e) =>
    e.personId === personId && e.datum === datum);
  if (schon) return { grund: "an diesem Tag schon eingetragen" };

  if (!da) return { grund: "Dienstart unbekannt" };
  /* Die Oberfläche bietet Posten nicht zur Selbsteintragung an. */
  if (da.posten) return { grund: "diese Dienstart wird über den Postenplan besetzt" };

  /* Seit E-19 hindert keine Regel die Eintragung. Was dagegen spricht,
     wird als Hinweis mitgegeben; die Person darf sich trotzdem eintragen,
     und die Planung entscheidet bei der Übernahme mit dem Warndialog. */
  const hinweise = [];

  /* Ruhezeit gegen die eigenen bisherigen Eintragungen prüfen — nicht nur
     gegen den bestehenden Plan. Sonst trägt sich jemand Nacht und Früh
     hintereinander ein, ohne es zu merken. */
  const eigene = (runde.eintraege || []).filter((e) => e.personId === personId);
  const vortag = eigene.find((e) => e.datum === addDays(datum, -1));
  if (vortag) {
    const dv = m.dienstarten.find((x) => x.id === vortag.dienstId);
    if (dv && ruhezeitVerletzt(m, dv, da, addDays(datum, -1), p))
      hinweise.push("zu wenig Ruhezeit nach dem Vortag");
  }
  const folgetag = eigene.find((e) => e.datum === addDays(datum, 1));
  if (folgetag) {
    const df = m.dienstarten.find((x) => x.id === folgetag.dienstId);
    if (df && ruhezeitVerletzt(m, da, df, datum, p))
      hinweise.push("zu wenig Ruhezeit vor dem Folgetag");
  }

  /* Unter 11 Stunden (Jugendliche unter 12 h, § 13 JArbSchG) zu den eigenen Eintragungen sperrt (SPERR_REGELN.ruhezeitGesetz,
     Review H1): Bei der Übernahme wird gegen den Plan geprüft, nicht gegen die
     übrigen Eintragungen derselben Runde. */
  const ruheGesetz = (dA, daA, daB) => ruhezeitStufe(ruhezeitStunden(dA, daA, daB, 1), (m.einstellungen || {}).ruhezeit, p, dA) === "recht";
  const dvG = vortag && m.dienstarten.find((x) => x.id === vortag.dienstId);
  const dfG = folgetag && m.dienstarten.find((x) => x.id === folgetag.dienstId);
  const vorVerletzt = !!(dvG && ruheGesetz(addDays(datum, -1), dvG, da));
  const nachVerletzt = !!(dfG && ruheGesetz(datum, da, dfG));
  if (sperrtBefund("ruhezeitGesetz") && (vorVerletzt || nachVerletzt)) {
    const jugend = (vorVerletzt && istMinderjaehrigAm(p, addDays(datum, -1))) || (nachVerletzt && istMinderjaehrigAm(p, datum));
    return { grund: jugend
      ? `weniger als ${JUGEND_FREIZEIT_STUNDEN} Stunden Ruhezeit zu deiner anderen Eintragung (§ 13 JArbSchG)`
      : "weniger als 11 Stunden Ruhezeit zu deiner anderen Eintragung (§ 5 ArbZG)" };
  }

  /* Abwesenheit, Qualifikationen, Ruhezeit zum Plan — dieselbe Prüfung wie
     sonst. Ein sperrender Befund (SPERR_REGELN) hindert die Eintragung. */
  /* Die Höchstzahl Dienste je Woche zählt die übrigen eigenen Eintragungen der Runde mit: Sie stehen noch nicht im Plan,
     und die Übernahme prüft jede nur gegen den Plan. Einträge ohne bekannte Dienstart werden nie übernommen. */
  const belegt = new Set(eigene.filter((e) => m.dienstarten.some((x) => x.id === e.dienstId)).map((e) => e.datum));
  const bef = hindernisBefunde(m, p, datum, da, { vorgemerkt: (_p, t) => belegt.has(t) });
  /* Die Höchstzahl bleibt in der Selbstplanung verbindlich, auch die rein betriebliche (Betreiberentscheidung 12.12.2026). */
  const sperre = bef.find((b) => b.sperrt);
  if (sperre) return { grund: sperre.text };
  const hoechstzahl = bef.find((b) => b.regel === "maxDiensteWocheBetrieb");
  if (hoechstzahl) return { grund: hoechstzahl.text };
  /* Betreiberentscheidung 12.12.2026 (Abschnitt 3): In der Selbstplanung bleibt Unzulässiges gesperrt — auch die
     Ruhezeit unter 11 h, die nur wegen des zweiten Abschnitts eines geteilten Dienstes fehlt (ruhezeitGeteilt; bei der
     Leitung nur Warnung). Eine Ausnahme nach § 5 Abs. 2 ArbZG gilt in der Selbstplanung nicht: Sie braucht die Bestätigung der Planung
     (ruhezeitAbs2 sperrt hier; Entscheidung 12.12.2026 ab 19:00, Abschnitt 2). */
  const geteilt = bef.find((b) => b.regel === "ruhezeitGeteilt" || b.regel === "ruhezeitAbs2");
  if (geteilt) return { grund: geteilt.text };
  hinweise.push(...bef.map((b) => b.text));
  return { grund: null, da, hinweise };
}

const eigeneNeue = (altRunde, neuRunde, ich) => {
  const schluessel = (e) => `${e.datum}|${e.dienstId}`;
  const eigen = (r) => (r && Array.isArray(r.eintraege) ? r.eintraege : []).filter((e) => e && String(e.personId) === ich);
  const bekannt = new Set(eigen(altRunde).map(schluessel));
  return eigen(neuRunde).filter((e) => !bekannt.has(schluessel(e)));
};

/**
 * Serverseite: der erste neue oder geänderte Selbsteintrag der eigenen Person, den die Regeln sperren, sonst null.
 * Geprüft wird der zusammengeführte Stand, mit dem Plan so, wie ihn die Person im Browser sieht (Einsätze überlagert,
 * Entwurfstage für Beschäftigte verborgen — sonst verriete die Ablehnung den Entwurf).
 * @param {any} altM gespeicherter Betrieb (oder null) @param {any} neuM zusammengeführter Betrieb
 * @param {{ person?: any, rolle?: string }} sitzung
 * @returns {null | { personId: any, datum: string, text: string }}
 */
export function selbstEintragSperre(altM, neuM, sitzung) {
  if (!neuM || !sitzung || sitzung.person === null || sitzung.person === undefined) return null;
  const ich = String(sitzung.person);
  const alt = new Map((altM && Array.isArray(altM.selbstplanung) ? altM.selbstplanung : [])
    .filter((r) => r && typeof r === "object").map((r) => [String(r.id), r]));
  let m = null;
  for (const r of Array.isArray(neuM.selbstplanung) ? neuM.selbstplanung : []) {
    if (!r || typeof r !== "object" || r.status !== "offen") continue;
    const neue = eigeneNeue(alt.get(String(r.id)), r, ich);
    if (!neue.length) continue;
    /* Eigenes Objekt: Die Rechnung merkt sich Zwischenergebnisse je Betrieb. */
    if (!m) {
      const b = betriebMitEinsatz(neuM);
      m = { ...b, einstellungen: b.einstellungen || {}, abweichungen: b.abweichungen || {}, abwesenheiten: b.abwesenheiten || [] };
      if (entwurfVerbergenFuer(neuM, sitzung.rolle)) m.sichtEntwuerfe = { heute: laufenderTag() };
    }
    /* Kennungen in der gespeicherten Schreibweise ("7" und 7 sind dieselbe Person und Dienstart). */
    const person = (m.personen || []).find((p) => p && String(p.id) === ich);
    const dienst = (id) => (m.dienstarten || []).find((d) => d && String(d.id) === String(id));
    const eigene = r.eintraege.filter((e) => e && String(e.personId) === ich)
      .map((e) => ({ e, k: { personId: person ? person.id : e.personId, datum: e.datum, dienstId: dienst(e.dienstId)?.id ?? e.dienstId } }));
    for (const neu of neue) {
      const k = eigene.find((x) => x.e === neu).k;
      let grund;
      try {
        grund = typeof k.datum !== "string" ? "Datum ungültig"
          : selbstEintragPruefen(m, { ...r, eintraege: eigene.filter((x) => x.e !== neu).map((x) => x.k) }, k.personId, k.datum, k.dienstId).grund;
      } catch {
        grund = "die Regeln ließen sich nicht prüfen";   // fail-closed
      }
      if (grund) return { personId: k.personId, datum: k.datum,
        text: `Selbsteintrag am ${fKurz(k.datum)} nicht möglich: ${String(grund).replace(/\.$/, "")}. `
          + "Nimm diesen Eintrag in der Selbstplanung zurück, dann lässt sich wieder speichern." };
    }
  }
  return null;
}
