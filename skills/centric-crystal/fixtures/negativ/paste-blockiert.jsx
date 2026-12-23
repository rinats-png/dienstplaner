/* Negativ-Fixture CC-M09: Einfügen (paste) blockiert */
export function Eingabefeld() {
  return <input type="text" onPaste={(e) => e.preventDefault()} />;
}
