/* ==========================================================================
   W61-C15-POLISH Nachtrag: Rückrechnung für die Rollen-Minikarten in
   src/ansichten/betreibermandanten.jsx:
   Mindestbreite der Grid-Spalte von 128px auf min(100%, 154px), flexShrink: 0
   am Kürzel-Abzeichen und Umbruchfähigkeit am Rollennamen-Span, damit
   „Organisationsleitung“ nie über den Kartenrand läuft (Desktop & 390px Mobil).
   ========================================================================== */
const PAARE = [
  [
    `              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 154px),1fr))", gap: 14, marginTop: 20 }}>`,
    `              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(128px,1fr))", gap: 14, marginTop: 20 }}>`,
  ],
  [
    `                    <div key={r.id} className="karte" style={{ padding: "12px 11px" }}>`,
    `                    <div key={r.id} className="karte" style={{ padding: "12px 14px" }}>`,
  ],
  [
    `                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 7 }}>`,
    `                      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 7 }}>`,
  ],
  [
    `                        <span style={{ width: 21, height: 21, flexShrink: 0, borderRadius: 7, background: \`\${r.farbe}1E\`, color: lesbar(r.farbe),`,
    `                        <span style={{ width: 21, height: 21, borderRadius: 7, background: \`\${r.farbe}1E\`, color: lesbar(r.farbe),`,
  ],
  [
    `                        <span style={{ fontSize: 11.5, color: C.dim, minWidth: 0, overflowWrap: "anywhere", hyphens: "auto", lineHeight: 1.25 }}>{r.label}</span>`,
    `                        <span style={{ fontSize: 11.5, color: C.dim }}>{r.label}</span>`,
  ],
];

export function ohneW61Betreibermandanten(datei, text) {
  if (datei !== "src/ansichten/betreibermandanten.jsx") return text;
  let aus = text;
  for (const [neu, alt] of PAARE) {
    if (!aus.includes(neu)) throw new Error("w61-betreibermandanten-nachtrag: erwartete Stelle fehlt");
    aus = aus.replace(neu, alt);
  }
  return aus;
}
