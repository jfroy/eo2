// Opt-in only. The two reports stay in this tab. Never record the address,
// referrer, invitation token, local drafts or the contents of the form.
const param = new URLSearchParams(location.search).get("render");
const mode = ["ray", "raster"].includes(param) ? param : "auto";
const key = "eo-startup-" + mode;
let previous,
  hidden = document.hidden;
try {
  previous = JSON.parse(sessionStorage.getItem(key));
  sessionStorage.removeItem(key);
} catch {}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hidden = true;
});
const mark = (name) =>
  performance.getEntriesByName("eo-" + name, "mark")[0]?.startTime;
const ms = (n) => (Number.isFinite(n) ? Math.round(n) : "—");
const time = (name) => ms(mark(name));
const difference = (end, start) => ms(mark(end) - mark(start));

function report() {
  const nav = performance.getEntriesByType("navigation")[0];
  const resources = performance.getEntriesByType("resource");
  const scene = resources.find((r) => new URL(r.name).pathname === "/toys.js");
  const canvas = document.querySelector(".playground canvas");
  const first = mark("unavailable")
    ? "Still"
    : mark("first-ray")
      ? "Hybrid"
      : "Raster";
  const paint = performance.getEntriesByName(
    "first-contentful-paint",
    "paint",
  )[0];
  return {
    Start: first,
    "First contentful paint": ms(paint?.startTime),
    "First 3D frame": time("frame"),
    "First hybrid": time("hybrid"),
    "HTML response start": ms(nav?.responseStart),
    "Scene request": ms(scene?.startTime),
    "Scene received": ms(scene?.responseEnd),
    "WebGL setup Δ": difference("context", "context-start"),
    "Scene code starts": time("module"),
    "Models ready": time("models"),
    "Early shader start Δ": difference("models", "paint-start"),
    "Queued programs":
      performance.getEntriesByName("eo-programs", "mark")[0]?.detail ?? "—",
    "Queue shaders Δ": difference("compile-queued", "models"),
    "Async link Δ": mark("parallel")
      ? difference("compiled", "compile-queued")
      : "—",
    "First draw Δ": difference("submit", "compiled"),
    "First draw submitted": time("submit"),
    "GPU wait Δ": difference("frame", "submit"),
    "Hybrid prep Δ": difference("prepared", "upgrade"),
    "Hybrid link Δ": difference("prepared", "hybrid-queued"),
    "Hybrid warm-up Δ": difference("warm", "prepared"),
    "Wait after raster Δ": difference("activate", "frame"),
    "Hybrid draw Δ": difference("hybrid-submit", "activate"),
    "Hybrid GPU wait Δ": difference("hybrid", "hybrid-submit"),
    "Scene transfer (KiB)": ms(scene?.transferSize / 1024),
    Canvas: canvas.width + "×" + canvas.height,
    "Parallel shaders": mark("parallel") ? "Yes" : "No",
    Renderer: mark("fallback") ? "Fallback" : mark("hybrid") ? "Hybrid" : first,
    "Tab hidden": hidden ? "Yes" : "No",
  };
}

function show(current) {
  const panel = document.createElement("details");
  panel.open = true;
  panel.id = "launch-test";
  panel.innerHTML = `
    <summary>Startup test · ${mode}</summary>
    <div>
      <table><thead><tr><th>Time in ms</th><th>First</th><th>Reload</th></tr></thead><tbody></tbody></table>
      <p>Times from navigation. Δ shows duration. Hybrid prep starts during raster startup. GPU completion is sampled once per frame.</p>
      <button type="button" class="reload">Test reload</button>
      <button type="button" class="copy">Copy results</button>
      <p role="status"></p>
    </div>`;
  const body = panel.querySelector("tbody");
  const status = panel.querySelector('[role="status"]');
  const first = previous || current;
  const rows = Object.keys(current).map((k) => [
    k,
    first[k] ?? "—",
    previous ? current[k] : "—",
  ]);
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) tr.insertCell().textContent = value;
  }
  const reportText = [
    "EO startup · " + mode + " · ms",
    "Metric | First | Reload",
    ...rows.map((r) => r.join(" | ")),
  ].join("\n");
  const reload = panel.querySelector(".reload");
  reload.textContent = previous ? "Run again" : "Test reload";
  reload.onclick = () => {
    try {
      if (!previous) sessionStorage.setItem(key, JSON.stringify(current));
      location.reload();
    } catch {
      status.textContent =
        "Tab storage unavailable. Copy this result before reloading.";
    }
  };
  panel.querySelector(".copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      status.textContent = "Copied. Paste the results into the chat.";
    } catch {
      const text = document.createElement("textarea");
      text.readOnly = true;
      text.value = reportText;
      text.setAttribute("aria-label", "Results to copy");
      status.replaceChildren(text);
      text.select();
    }
  };
  if (hidden || previous?.["Tab hidden"] === "Yes")
    status.textContent = "Keep this tab visible for accurate results.";
  document.body.append(panel);
}

function wait() {
  const complete =
    mark("unavailable") ||
    ((mark("frame") || mark("frame-missed")) &&
      (mark("hybrid") ||
        mark("hybrid-missed") ||
        mark("fallback") ||
        (!mark("upgrade") && !mark("first-ray"))));
  if (complete || performance.now() > 15000) show(report());
  else setTimeout(wait, 120);
}
wait();
