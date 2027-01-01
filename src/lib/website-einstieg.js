// S3-08. Nur der öffentliche Einstieg liest die von website/build.py gesetzten Hinweise.
// Keine Freischaltung, Anmeldung, Speicherung oder Übernahme von Freitext aus der URL.
const tarife = new Map([
  ["basis", "Basis"], ["pro", "Pro"], ["enterprise", "Enterprise"],
  ["corporate", "Corporate"], ["individual", "Individual"],
]);

export function websiteEinstieg(ort) {
  if (ort?.pathname !== "/" || ort.hash || !ort.search) return null;
  const query = new URLSearchParams(ort.search);
  for (const key of query.keys()) {
    if (!["anliegen", "tarif", "demo"].includes(key) || query.getAll(key).length !== 1) return null;
  }
  const anliegen = query.get("anliegen");
  if (anliegen === "vorfuehrung" && query.get("demo") === "1" && !query.has("tarif")) {
    return { demo: true, text: "Für eine Vorführung kannst du unter „CENTRIC ausprobieren“ einen verfügbaren Beispielbetrieb auswählen." };
  }
  if (anliegen !== "angebot" || query.has("demo")) return null;
  const tarif = tarife.get(query.get("tarif"));
  if (query.has("tarif") && !tarif) return null;
  const wunsch = tarif ? "den Tarif " + tarif : "ein Angebot";
  return { demo: false, text: "Du interessierst dich für " + wunsch + ". Die Anmeldung ist unverbindlich. Sie löst keine Buchung aus." };
}
