/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState } from "react";
import { C } from "../farben.js";
import { klickbar, Card, Btn, Sel } from "../ui/bausteine.jsx";
import { lesbar } from "../ui/thema.js";
import { Icon } from "../gestalt/icons.jsx";
import { RechtFenster, RechtLeiste } from "../rechtstexte.jsx";
import { ROLLEN } from "../lib/rollen.js";
import { Logo } from "../ui/logo.jsx";
import { abmeldenMitHinweis } from "../app/abmelden.js";


/* ==========================================================================
   ANMELDUNG — bestimmt die Zugriffstiefe
   ========================================================================== */
export function Anmeldung({ db, onLogin, zugang = null }) {
  /* Die gewählte Kennung wird einmal beim ersten Rendern festgelegt. Ändert
     sich der Bestand danach — weil der Server einen gefilterten Ausschnitt
     nachliefert oder ein frisch angelegter Raum noch keine Betriebe hat —,
     zeigte mid auf einen Betrieb, den es nicht mehr gibt. `find` gab dann
     undefined zurück und die nächste Zeile brach mit „Cannot read
     properties of undefined (reading 'personen')" ab.

     Statt darauf zu vertrauen, dass die Kennung passt, wird sie gegen den
     aktuellen Bestand geprüft und notfalls auf den ersten Betrieb
     zurückgeführt. */
  const betriebe = Array.isArray(db.mandanten) ? db.mandanten : [];
  const [mid, setMid] = useState(betriebe.length ? betriebe[0].id : null);
  const m = betriebe.find((x) => x.id === mid) || betriebe[0] || null;
  /* Impressum und Datenschutzerklärung müssen ohne Anmeldung erreichbar
     sein — „ständig verfügbar" nach § 5 DDG heißt: auch für jemanden, der
     noch gar keinen Zugang hat. */
  const [recht, setRecht] = useState(null);
  const zugangsRolle = zugang && typeof zugang.rolle === "string" ? zugang.rolle : null;
  const sitzungsPersonId = zugang && zugang.person !== null && zugang.person !== undefined && String(zugang.person) !== ""
    ? String(zugang.person)
    : null;
  const proRolle = m && Array.isArray(m.personen)
    ? ROLLEN.filter((r) => r.id !== "betreiber").map((r) => ({
      r,
      /* D-06: Ist die Sitzung an eine Person gebunden (z. B. demo-klinik-ma -> pk-pf-02),
         für deren Rolle strikt diese Person wählen — nie still auf eine andere ausweichen. */
      person: sitzungsPersonId && r.id === zugangsRolle
        ? m.personen.find((p) => p && String(p.id) === sitzungsPersonId && p.rolle === r.id && p.status === "aktiv")
        : m.personen.find((p) => p && p.rolle === r.id && p.status === "aktiv"),
    }))
    : [];

  /* Ohne Betrieb gibt es keine Rollenauswahl. Das trifft einen Zugang, der
     auf einen leeren Raum zeigt — vorher endete das im Fehlerbildschirm. */
  if (!m) {
    return (
      <div className="sw-root">
        <main aria-label="Anmeldung" style={{ minHeight: "100vh", display: "flex", alignItems: "center",
          justifyContent: "center", padding: "5vh 20px" }}>
          <Card style={{ padding: 30, maxWidth: 460, width: "100%", textAlign: "center" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}>
              <Logo size={64} />
            </div>
            <h1 style={{ fontSize: 19, fontWeight: 650, margin: "0 0 10px" }}>
              Dieser Zugang hat noch keinen Betrieb</h1>
            <p role="status" style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6, margin: "0 0 20px" }}>
              Der Datenraum ist angelegt, aber noch leer. Die Organisationsleitung
              richtet den Betrieb ein — danach funktioniert dieser Zugang.</p>
            <Btn onClick={abmeldenMitHinweis}>Abmelden</Btn>
          </Card>
        </main>
        <RechtLeiste onOeffnen={setRecht} style={{ paddingBottom: 26 }} />
        {recht && <RechtFenster start={recht} onClose={() => setRecht(null)} />}
      </div>);
  }

  return (
    <div className="sw-root">
      <div style={{display:"none"}}><i /><i /><i /><i /></div>
      <main aria-label="Anmeldung und Rollenwahl" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "4vh 20px" }}>
        <div style={{ width: "100%", maxWidth: 860 }}>
          <div style={{ textAlign: "center", marginBottom: 22 }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
              <Logo size={64} />
            </div>
            <h1 style={{ fontSize: 32, fontWeight: 800, letterSpacing: "-.03em", margin: 0 }}>CENTRIC</h1>
            <p style={{ fontSize: 15, color: C.dim, margin: "8px 0 0" }}>
              Dienstplanung für den durchgehenden Schichtbetrieb
            </p>
          </div>

          {/* --------------------------------------------------------------
              Dieser Bildschirm ist nicht die Anmeldung.

              Er sieht ihr aber zum Verwechseln ähnlich: Wer sich mit einem
              echten Zugangscode angemeldet hat, landet hier — und steht vor
              etwas, das erneut „anmelden" sagt. Beim Durchspielen war
              zweimal unklar, ob die erste Anmeldung fehlgeschlagen war.

              Der Unterschied stand bisher als graue Fußnote unter den
              Karten. Er gehört darüber, weil er die Frage beantwortet, die
              man beim Ansehen hat, nicht die, die man danach noch hat. */}
          <div role="note" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "14px 18px",
            marginBottom: 22, background: C.warnLight, borderLeft: `3px solid ${C.warn}`,
            borderTopRightRadius: "var(--v4-r-klein)", borderBottomRightRadius: "var(--v4-r-klein)" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 640, marginBottom: 4 }}>
                Vorführfassung — du bist bereits angemeldet.</div>
              <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
                Hier wird nur die Sicht gewechselt: Jede Rolle zeigt dieselben
                Daten in der Tiefe, die ihr zusteht. Im Echtbetrieb entfällt
                dieser Schritt — dort bestimmt der Zugangscode die Rolle.
              </div>
            </div>
          </div>

          <Card hover style={{ padding: 20, marginBottom: 14, cursor: "pointer" }}
            {...klickbar(() => onLogin({ rolle: "betreiber" }))}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <div aria-hidden="true" style={{ width: 46, height: 46, borderRadius: "var(--v4-r-mittel)", background: C.accent, color: C.aufAkzent,
                display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, flexShrink: 0 }}>BE</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 17, fontWeight: 600 }}>Zur Betreiberkonsole</div>
                <div style={{ fontSize: 13.5, color: C.dim, marginTop: 3 }}>
                  Mandanten, Tarife, Zugangszahlen und Rechnungen. Ohne Einsicht in Namen oder Pläne.
                </div>
              </div>
              <span aria-hidden="true" style={{ color: C.dimmer, display: "flex", flexShrink: 0 }}><Icon n="chevron-rechts" size={22} /></span>
            </div>
          </Card>

          <Card style={{ padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
              <div style={{ fontSize: 15.5, fontWeight: 600 }}>Sicht einer Rolle im Betrieb</div>
              <Sel aria-label="Betrieb auswählen" value={m.id} onChange={(e) => setMid(e.target.value)} style={{ width: "min(280px, 100%)", maxWidth: "100%" }}>
                {betriebe.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Sel>
            </div>
            {proRolle.some((x) => x.person) ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(230px,100%),1fr))", gap: 12 }}>
              {proRolle.map(({ r, person }) => person && (
                <div key={r.id} className="karte"
                  {...klickbar(() => onLogin({ rolle: "kunde", mandantId: m.id, personId: person.id }))}
                  style={{ padding: 16, cursor: "pointer", transition: "transform .2s, box-shadow .2s" }}
                  onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "var(--schatten-hoch)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = ""; }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: "var(--v4-r-mittel)", background: `${r.farbe}1E`, color: lesbar(r.farbe),
                      display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>{r.kurz}</span>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{r.label}</div>
                  </div>
                  <div style={{ fontSize: 13, color: C.text }}>{person.vorname} {person.nachname}</div>
                  <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 4, lineHeight: 1.4 }}>{r.text}</div>
                </div>))}
            </div>
            ) : (
              <p role="status">Für diesen Betrieb sind derzeit keine aktiven Personen hinterlegt.</p>
            )}
          </Card>

          {/* Der frühere Hinweis stand hier unten und ist nach oben gewandert,
              wo er gebraucht wird. Was bleibt, ist die eine Zusicherung, die
              man erst danach braucht. */}
          <div style={{ textAlign: "center", fontSize: 12.5, color: C.dimmer, marginTop: 22, lineHeight: 1.5 }}>
            Die Zugriffstiefe ergibt sich in der Vorführung wie im Echtbetrieb
            aus Rolle und Geltungsbereich — nichts daran ist nachgestellt.
          </div>

          <RechtLeiste onOeffnen={setRecht} style={{ marginTop: 18 }} />
        </div>
      </main>
      {recht && <RechtFenster start={recht} onClose={() => setRecht(null)} />}
    </div>);
}
