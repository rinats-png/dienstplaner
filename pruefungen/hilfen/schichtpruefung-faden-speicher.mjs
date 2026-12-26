/* Prüfhilfe A2: ein Faden, der über seine Speichergrenze wächst (resourceLimits). */
const halde = [];
for (;;) halde.push(new Array(100000).fill({ x: Math.random() }));
