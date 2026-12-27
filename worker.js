importScripts("https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js");
const ready = (async () => {
  const py = await loadPyodide();
  await py.loadPackage("networkx");
  py.runPython(await (await fetch("solver.py")).text());
  return py;
})();
onmessage = async ({ data: d }) => {
  try {
    const f = (await ready).globals.get("best_json");
    postMessage(JSON.parse(f(d.net, d.start, JSON.stringify(d.visited), d.closed)));
  } catch (e) { postMessage({ error: String(e) }); }
};
