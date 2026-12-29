// Visit statistics with GoatCounter (loaded in index.html): which parts of the map people use. No cookies, and nothing
// personal is sent: no search text and no location. Each thing counts once per visit. On localhost nothing is counted.
const done = new Set(), waiting = [];

function flush() { while (window.goatcounter?.count && waiting.length) window.goatcounter.count(waiting.shift()); }
document.querySelector('script[data-goatcounter]')?.addEventListener('load', flush);

/** track('Walk') or track('Place: Central Library') */
export function track(name) {
  if (done.has(name)) return;
  done.add(name);
  waiting.push({ path: name, title: name, event: true });
  flush(); // stays in the queue until the counter has loaded; if it is blocked, nothing happens
}
