/* WP-I16: Aktionen der Intelligence-Steuerung (Oberfläche: src/ansichten/ki-steuerung.jsx).
   Leitung: Hauptschalter, Funktionen, Frage, Pause (Betriebsrat) und Leitung-Pause aufheben (mit dem Stempel der gesehenen Pause) — schreibt sofort
   (PUT /api/bestand) und meldet „geändert“ erst, wenn der zurückgelesene Serverstand die Änderung zeigt.
   Betriebsrat: ausschließlich die Pause setzen (Variante A). Er speichert sonst nie von selbst (App.jsx), deshalb schreibt diese
   Aktion sofort und nur diese eine Änderung; der Server prüft Rolle und Inhalt (rechte.mjs), nicht die Oberfläche.
   Wann und von wem, setzt der Server; mitgeschickte Werte zählen nie. */
import * as SP from "../speicher.js";
import { STEUERUNG_NOCH_UNTERWEGS, STEUERUNG_WARTEZEIT, steuerungSperreBelegen, steuerungSperreFreigeben } from "./steuerung-sperre.js";

const mitSteuerung = (m, fn) => ({ ...m, einstellungen: { ...(m.einstellungen || {}), kiSteuerung: fn((m.einstellungen || {}).kiSteuerung || {}) } });

/** Die Absicht auf den Stand der Steuerung legen (genau die Teile, die der Server annimmt: betrieb, funktionen, betriebsratFrage, pause, leitungPause, planerModus, planerSchalter). */
export function kiAbsichtAnwenden(s, absicht) {
  const aus = { ...s };
  if (absicht.betrieb) aus.betrieb = { ...(s.betrieb || {}), ...absicht.betrieb };
  if (absicht.funktionen) aus.funktionen = { ...(s.funktionen || {}), ...Object.fromEntries(Object.entries(absicht.funktionen)
    .map(([id, w]) => [id, { ...((s.funktionen || {})[id] || {}), ...w }])) };
  if (absicht.betriebsratFrage) aus.betriebsratFrage = { ...(s.betriebsratFrage || {}), ...absicht.betriebsratFrage };
  if (absicht.pause) aus.pause = { ...(s.pause || {}), ...absicht.pause };
  if (absicht.leitungPause) aus.leitungPause = { ...(s.leitungPause || {}), ...absicht.leitungPause };
  if (absicht.planerModus) aus.planerModus = { ...(s.planerModus || {}), ...absicht.planerModus };      // Planer-Oberfläche (WP-I7 Teil 6, Stufe 1)
  if (absicht.planerSchalter) aus.planerSchalter = { ...(s.planerSchalter || {}), ...absicht.planerSchalter };
  if (absicht.planerMehrarbeit) aus.planerMehrarbeit = { ...(s.planerMehrarbeit || {}), ...absicht.planerMehrarbeit };   // Mehrarbeit im Planvorschlag (nur Leitung)
  if (absicht.planerGewichte) aus.planerGewichte = { ...(s.planerGewichte || {}), ...absicht.planerGewichte };         // Weiche Gewichte (P0-A, nur Leitung)
  if (absicht.systemSperre) aus.systemSperre = { ...(s.systemSperre || {}), ...absicht.systemSperre };   // Sperre durch das System: nur Aufheben (Leitung)
  if (absicht.pauseVerlangen) aus.pauseVerlangen = { ...(s.pauseVerlangen || {}), ...absicht.pauseVerlangen };   // A-6: Entscheidung der Leitung
  return aus;
}

/** Hat der Server die Absicht wirklich übernommen? Geprüft am zurückgelesenen Stand; fehlt er oder weicht ein Wert ab: nein (fail closed). */
export function kiSteuerungBestaetigt(absicht, stand) {
  if (!absicht || typeof absicht !== "object" || !stand || typeof stand !== "object") return false;
  const gleich = (soll, ist, feld) => !!ist && typeof ist === "object" && ist[feld] === soll[feld];
  if (absicht.betrieb && !gleich(absicht.betrieb, stand.betrieb, "an")) return false;
  if (absicht.betriebsratFrage && !gleich(absicht.betriebsratFrage, stand.betriebsratFrage, "antwort")) return false;
  if (absicht.pause && !gleich(absicht.pause, stand.pause, "aktiv")) return false;
  if (absicht.leitungPause && !gleich(absicht.leitungPause, stand.leitungPause, "aktiv")) return false;
  if (absicht.planerModus && !gleich(absicht.planerModus, stand.planerModus, "modus")) return false;      // Planer-Oberfläche: Modus und Schalter wie der Server sie hält
  if (absicht.planerSchalter && !gleich(absicht.planerSchalter, stand.planerSchalter, "an")) return false;
  if (absicht.planerMehrarbeit && !gleich(absicht.planerMehrarbeit, stand.planerMehrarbeit, "dienste")) return false;
  if (absicht.planerGewichte) {
    if (!stand.planerGewichte || typeof stand.planerGewichte !== "object") return false;
    for (const [k, v] of Object.entries(absicht.planerGewichte)) if (stand.planerGewichte[k] !== v) return false;
  }
  if (absicht.systemSperre && !gleich(absicht.systemSperre, stand.systemSperre, "aktiv")) return false;
  if (absicht.pauseVerlangen && !gleich(absicht.pauseVerlangen, stand.pauseVerlangen, "status")) return false;
  if (absicht.funktionen) {
    for (const [id, w] of Object.entries(absicht.funktionen)) if (!gleich(w, (stand.funktionen || {})[id], "an")) return false;
  }
  return true;
}

/* W31-B1: Zwei Änderungen der Steuerung dürfen nicht überlappen. Sonst liest die zweite den noch unbestätigten
   vorläufigen Stand der ersten als `vorher` und schickt ihn mit; eine Absage der ersten ließe sich dann nicht sauber
   zurücknehmen. Gemeinsam mit src/lib/planer-aktionen.js über src/lib/steuerung-sperre.js geteilt. */
const ZEITABLAUF_TEXT = "Ob der Server die Änderung übernommen hat, ließ sich nicht rechtzeitig bestätigen. Bitte neu laden und prüfen.";

export function kiSteuerungAktionen(k) {
  const { melde, ref, upd } = k;
  const mitServerstand = (d, id, serverStand) => ({ ...d, mandanten: d.mandanten.map((m) => (m.id === id ? mitSteuerung(m, () => serverStand || {}) : m)) });

  const fuehreAus = ({ id, durch, s, neu, zurueck, absicht, texte }) => {
    if (!steuerungSperreBelegen()) { melde(STEUERUNG_NOCH_UNTERWEGS, null); return; }
    let abgeschlossen = false;
    let bestaetigungLaeuft = false;
    let uhr = null;
    let leseUhr = null;
    const beenden = (fn) => {
      if (abgeschlossen) return;
      abgeschlossen = true;
      if (uhr !== null) { clearTimeout(uhr); uhr = null; }
      if (leseUhr !== null) { clearTimeout(leseUhr); leseUhr = null; }
      try { fn(); } finally { steuerungSperreFreigeben(); }
    };
    const scheitern = (text) => beenden(() => {
      try { zurueck(); } finally { melde(text, null); }
    });
    const zeitablauf = () => beenden(() => melde(ZEITABLAUF_TEXT, null));
    try { upd((d) => neu(d)); } catch (e) { beenden(() => {}); throw e; }

    const pruefen = async () => {
      if (abgeschlossen) return;
      bestaetigungLaeuft = true;
      let stand = null, gelesen = false, zeitAbgelaufen = false;
      try {
        const zeitGrenze = new Promise((_, reject) => {
          leseUhr = setTimeout(() => { zeitAbgelaufen = true; reject(new Error("zeitablauf")); }, STEUERUNG_WARTEZEIT);
        });
        const bestand = await Promise.race([SP.liesZumVergleich(), zeitGrenze]);
        if (!bestand || !Array.isArray(bestand.mandanten)) throw new Error("unlesbar");
        const m = bestand.mandanten.find((x) => x && x.id === id);
        stand = m && m.einstellungen ? m.einstellungen.kiSteuerung || null : null;
        gelesen = true;
      } catch { gelesen = false; }
      finally { if (leseUhr !== null) { clearTimeout(leseUhr); leseUhr = null; } }
      if (abgeschlossen) return;
      if (zeitAbgelaufen) { zeitablauf(); return; }
      /* Bestätigt: Die Oberfläche zeigt von da an den Stand des Servers. Der vorläufige Stand trägt weder Zeit noch Person, und
         ohne diese Angaben liest ihn die Steuerung nicht (kiSteuerungLesen: stempelOk) — die Karte zeigte sonst „aus“ und
         „noch nicht beantwortet“, obwohl der Server die Änderung übernommen hat (Befund der Browserprobe 17.12.2026). */
      if (gelesen && kiSteuerungBestaetigt(absicht, stand)) {
        beenden(() => {
          try { if (stand) upd((d) => mitServerstand(d, id, stand)); } finally { melde(texte.ok); }
        });
        return;
      }
      if (!gelesen) {
        scheitern(texte.unklar);
        return;
      }
      /* Auch ohne gespeicherte Steuerung (stand leer): den vorläufigen Stand der Absicht verwerfen, sonst schriebe der nächste, unabhängige
         Klick (etwa die Antwort auf die Vertretungsfrage) die abgewiesene Absicht doch noch mit (Browserprobe 18.12.2026). */
      beenden(() => {
        try { upd((d) => mitServerstand(d, id, stand)); } finally { melde(texte.abgelehnt, null); }
      });
    };

    uhr = setTimeout(zeitablauf, STEUERUNG_WARTEZEIT);
    let r;
    try {
      r = SP.schreib(neu(s), { durch, sofort: true,
        onFehler: () => scheitern(texte.fehler),
        onKonflikt: () => scheitern(texte.konflikt),
        /* Teilweg (src/speicher.js): onTeilLage wird nur bei konflikt/neuLaden/gesperrt mit dem Zustandsobjekt gerufen;
           der Ausgang „nichts“ ruft keinen Callback und wird über STEUERUNG_WARTEZEIT abgesichert. */
        onTeilLage: () => scheitern(texte.konflikt),
        onGespeichert: () => {
          if (absicht) pruefen();
          else beenden(() => melde(texte.ok));
        } });
    } catch {
      scheitern(texte.fehler);
      return;
    }
    Promise.resolve(r).then(
      (x) => { if (x && x.gesperrt && !bestaetigungLaeuft) scheitern(texte.fehler); },
      () => { if (!bestaetigungLaeuft) scheitern(texte.fehler); },
    );
  };

  return {
    /* Nicht „geändert“, bevor der Server es bestätigt hat: Nach dem Speichern wird der Stand zurückgelesen und mit der Absicht
       verglichen. Wirkt die Absicht nicht (Recht fehlt, Stempel veraltet), steht das sichtbar da und die Oberfläche zeigt den Stand des Servers. */
    setzeKiSteuerung: (absicht) => {
      const s = ref && ref.current;
      if (!s || !s.session || !s.mandanten || !absicht || typeof absicht !== "object") return;
      const id = s.session.mandantId;
      const neu = (d) => ({ ...d, mandanten: d.mandanten.map((m) => (m.id === id ? mitSteuerung(m, (st) => kiAbsichtAnwenden(st, absicht)) : m)) });
      /* Absage des Servers (etwa: erst die Vertretungsfrage beantworten): die vorläufige Absicht zurücknehmen. Sonst bliebe sie im Arbeitsstand und
         ein späterer, unabhängiger Klick schriebe sie doch noch mit (Browserprobe 18.12.2026: Einschalten ohne Antwort, dann „Nein“ schaltete ein). */
      const m0 = s.mandanten.find((m) => m.id === id);
      const vorher = m0 && m0.einstellungen && m0.einstellungen.kiSteuerung && typeof m0.einstellungen.kiSteuerung === "object" ? m0.einstellungen.kiSteuerung : null;
      fuehreAus({
        id, durch: "Leitung", s, neu,
        zurueck: () => upd((d) => mitServerstand(d, id, vorher)),
        absicht,
        texte: {
          ok: "Intelligence-Steuerung geändert.",
          unklar: "Ob der Server die Änderung übernommen hat, ließ sich nicht bestätigen. Bitte neu laden und prüfen.",
          abgelehnt: "Der Server hat die Änderung nicht übernommen. Es gilt der gespeicherte Stand; bitte neu laden und prüfen.",
          fehler: "Die Änderung konnte nicht gespeichert werden.",
          konflikt: "Der Betrieb wurde zwischenzeitlich geändert. Bitte neu laden.",
        },
      });
    },
    setzeKiPause: (aktiv) => {
      const s = ref && ref.current;
      if (!s || !s.session || !s.mandanten) return;
      const id = s.session.mandantId;
      const sollAktiv = !!aktiv;
      const absicht = { pause: { aktiv: sollAktiv } };
      const neu = (d) => ({ ...d, mandanten: d.mandanten.map((m) => (m.id === id
        ? mitSteuerung(m, (st) => ({ ...st, pause: { ...(st.pause || {}), aktiv: sollAktiv } })) : m)) });
      const m0 = s.mandanten.find((m) => m.id === id);
      const vorher = m0 && m0.einstellungen && m0.einstellungen.kiSteuerung && typeof m0.einstellungen.kiSteuerung === "object" ? m0.einstellungen.kiSteuerung : null;
      fuehreAus({
        id, durch: "Betriebsrat", s, neu,
        zurueck: () => upd((d) => mitServerstand(d, id, vorher)),
        absicht,
        texte: {
          ok: sollAktiv ? "Intelligence ist pausiert." : "Die Pause wurde aufgehoben.",
          unklar: "Ob der Server die Pause übernommen hat, ließ sich nicht bestätigen. Bitte neu laden und prüfen.",
          abgelehnt: "Der Server hat die Pause nicht übernommen. Es gilt der gespeicherte Stand; bitte neu laden und prüfen.",
          fehler: "Die Pause konnte nicht gespeichert werden.",
          konflikt: "Der Betrieb wurde zwischenzeitlich geändert. Bitte neu laden.",
        },
      });
    },
    /* A-6: Der Betriebsrat verlangt die Pausierung bei der Leitung — nur das Verlangen mit der gesehenen Revision, sofort; es pausiert
       nichts. Der Server prüft Rolle, Betrieb und Revision (ki-steuerung.mjs) und benachrichtigt die Leitung. */
    verlangeKiPause: (nr) => {
      const s = ref && ref.current;
      if (!s || !s.session || !s.mandanten) return;
      const id = s.session.mandantId;
      const neu = (d) => ({ ...d, mandanten: d.mandanten.map((m) => (m.id === id
        ? mitSteuerung(m, (st) => ({ ...st, pauseVerlangen: { status: "offen", nr: Number.isInteger(nr) && nr >= 0 ? nr : 0 } })) : m)) });
      /* Review High: Lehnt der Server ab, nimmt die Oberfläche den vorab gezeigten Zustand zurück (kein „liegt der Leitung vor“). */
      const m0 = s.mandanten.find((m) => m.id === id);
      const ks0 = m0 && m0.einstellungen && m0.einstellungen.kiSteuerung && typeof m0.einstellungen.kiSteuerung === "object" ? m0.einstellungen.kiSteuerung : {};
      const hatte = Object.prototype.hasOwnProperty.call(ks0, "pauseVerlangen"), vorher = ks0.pauseVerlangen;
      fuehreAus({
        id, durch: "Betriebsrat", s, neu,
        zurueck: () => upd((d) => ({ ...d, mandanten: d.mandanten.map((m) => (m.id === id
          ? mitSteuerung(m, (st) => { const rest = { ...st }; delete rest.pauseVerlangen; return hatte ? { ...rest, pauseVerlangen: vorher } : rest; }) : m)) })),
        absicht: null,
        texte: {
          ok: "Die Leitung ist benachrichtigt. Bis zu ihrer Entscheidung läuft alles unverändert.",
          fehler: "Das Verlangen konnte nicht gespeichert werden.",
          konflikt: "Der Betrieb wurde zwischenzeitlich geändert. Bitte neu laden.",
        },
      });
    },
  };
}
