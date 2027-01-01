import { sunlight, timeLapse } from "./solar.js";
const root = document.documentElement;
const appearance = document.querySelector(".appearance");
const header = document.querySelector("header");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let renderLight, sky, transition;
const mode = () => root.dataset.mode || "auto";
function showSky(state) {
  sky = state;
  for (const key of ["night", "warmth", "lamps"])
    root.style.setProperty("--" + key, state[key]);
  root.classList.toggle("after-dark", state.night > 0.51);
  root.classList.toggle("full-night", state.night === 1);
  root.style.setProperty("--sun-side", state.east > 0 ? "80%" : "20%");
  renderLight?.(state);
}
function updateSky(animate = false) {
  cancelAnimationFrame(transition);
  transition = 0;
  const target = sunlight(new Date(), mode());
  const instant = () => reduced.matches || header.classList.contains("paused");
  if (!animate || instant()) return showSky(target);
  const sample = timeLapse(sky, target);
  const start = performance.now();
  const duration = 850 + 1350 * Math.abs(target.night - sky.night);
  function advance(now) {
    const progress = instant() ? 1 : (now - start) / duration;
    showSky(sample(progress));
    transition = progress >= 1 ? 0 : requestAnimationFrame(advance);
  }
  transition = requestAnimationFrame(advance);
}
appearance.querySelector('input[value="' + mode() + '"]').checked = true;
appearance.addEventListener("change", (event) => {
  const selected = event.target.value;
  root.dataset.mode = selected;
  syncColorScheme();
  try {
    localStorage.setItem("eo-appearance", selected);
  } catch {}
  updateSky(true);
});
updateSky();
root.classList.remove("pending-sky");
setInterval(() => {
  if (!transition && !document.hidden && mode() === "auto") updateSky();
}, 60000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updateSky();
});

import { calendarLinks, partyDetails } from "./party.js";
const lang = root.lang;
const es = lang === "es";
const { date, time } = partyDetails(lang);
const headers = { "Content-Type": "application/json", "Accept-Language": lang };
for (const [key, value] of Object.entries({ date, time }))
  document.getElementById(key).textContent = value;
for (const [name, href] of calendarLinks(lang)) {
  const link = document.createElement("a");
  const url = new URL(href);
  link.setAttribute("aria-label", name);
  if (url.pathname.endsWith(".ics")) {
    link.href = url.pathname + url.search;
    link.textContent = "Apple (.ics) ↓";
  } else {
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Google ↗";
  }
  document.getElementById("calendar-links").append(link);
}
const map = document.querySelector("#park-map");
const place = encodeURIComponent(new URL(map.href).searchParams.get("query"));
// iPadOS can present a desktop Mac user agent.
if (/Android/i.test(navigator.userAgent)) {
  map.href = "geo:0,0?q=" + place;
} else if (
  /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
) {
  map.href = "https://maps.apple.com/?q=" + place;
}

// Alternate the sizes and rhythms so nearby stars never flash in unison.
const stars = document.querySelector(".stars");
for (let i = 0; i < 20; i++) {
  const star = document.createElement("i");
  star.style.left = 3 + ((i * 37) % 94) + "%";
  star.style.top = 2 + ((i * 17) % 48) + "%";
  star.style.animationDuration = 2.7 + ((i * 13) % 27) / 10 + "s";
  star.style.animationDelay = -i * 0.73 + "s";
  stars.append(star);
}

const colors = ["#ef4732", "#ffbd17", "#218ddd", "#26ab7d"];
// Draw each cord all the way into the tilted sign's actual eyelet.
const bunting = document.querySelector(".bunting");
const flags = document.querySelector(".flags");
const eyelets = document.querySelectorAll(".tag i");
const gust = (23 * Math.PI) / 180;
function hangFlags() {
  const {
    width,
    left,
    top,
    height: titleHeight,
  } = bunting.getBoundingClientRect();
  const weight = width < 740 ? 3 : 4;
  const cords = [];
  const art = [];
  eyelets.forEach((eyelet, side) => {
    const rect = eyelet.getBoundingClientRect();
    const x = rect.left + rect.width / 2 - left;
    const y = rect.top + rect.height / 2 - top;
    const span = side ? width - x : x;
    const sag = y * 0.16;
    const height = (t) => 4 + (y - 4) * t + 4 * sag * t * (1 - t);
    cords.push(`<g transform="translate(${side ? width : 0},0) scale(${side ? -1 : 1},1)">
      <path d="M0 4 Q${span / 2} ${(4 + y) / 2 + 2 * sag} ${span} ${y}" fill="none" stroke="#244360" stroke-width="${weight}"/></g>`);
    // Safari only composites animated boxes, so the flags can't share the SVG.
    art.push(
      `<div style="transform:${side ? `translateX(${width}px) scaleX(-1)` : "none"}">`,
    );
    // Keep the pennants outside the title, with a little bare cord by the sign.
    const run = Math.min(width * (width <= 740 ? 0.235 : 0.32), span - 26);
    const count = Math.max(
      2,
      Math.round(run / Math.min(82, width * 0.051 + 4)),
    );
    const step = run / count;
    const flagHeight = Math.min(step * 1.14, titleHeight * 0.25 - 9);
    for (let j = 0; j < count; j++) {
      const a = ((j + 0.035) * step) / span,
        b = ((j + 0.965) * step) / span;
      const rise = height(b) - height(a);
      const flagWidth = (b - a) * span;
      const tip = (-2 * Math.min(step * 0.31, rise * 0.75)) / flagWidth;
      const delay = (side ? 2 * count - j : j) * 0.15 - 4;
      // The sway was drawn for a flag twice as wide as it is long.
      const sway =
        Math.atan((Math.tan(gust) * flagWidth) / 2 / flagHeight) / gust;
      // The top edge follows the string. Only the loose fabric moves.
      art.push(`
        <div style="left:${a * span}px;top:${height(a)}px;width:${flagWidth}px;height:${flagHeight}px;transform:matrix(1,${rise / flagWidth},0,1,0,0)">
          <svg class="pennant" viewBox="-1 0 2 1" preserveAspectRatio="none" style="animation-delay:${delay}s;--wind:${side ? -sway : sway}">
            <path fill="${colors[(j + side) % 4]}" d="M-1 0H1L${tip} 1Z"/>
            <path fill="#fff" opacity=".13" d="M-1 0H-.24L${tip} 1Z"/>
          </svg>
        </div>`);
    }
    art.push("</div>");
  });
  bunting.innerHTML = cords.join("");
  flags.innerHTML = art.join("");
}
const cordObserver = new ResizeObserver(hangFlags);
cordObserver.observe(document.querySelector(".tag"));
cordObserver.observe(bunting);
[
  [24, 25],
  [29, 21],
  [27, 28],
  [32, 35],
  [74, 22],
  [92, 25],
  [65, 32],
  [84, 27],
  [4, 26],
  [93, 21],
].forEach(([x, y], i) => {
  const chip = document.createElement("i");
  chip.className = "confetti";
  chip.style.cssText = `left:${x}%;top:${y}%;background:${colors[i % 4]};transform:rotate(${i * 66 + 30}deg);animation-delay:-${i * 0.7}s`;
  document.querySelector("header").append(chip);
});
const form = document.querySelector("form"),
  status = form.querySelector("[role=status]"),
  button = form.querySelector("[type=submit]"),
  remembered = document.querySelector("#remembered");
const storageKey = "eo-rsvp-2027";
const fields = ["name", "email", "phone", "going", "adults", "kids"];

// The browser's native validation language can differ from a URL override.
if (es) {
  const hints = {
    name: "Escribe tu nombre.",
    email: "Escribe un correo electrónico válido.",
    adults: "Indica cuántos adultos van a venir (de 1 a 50).",
    kids: "Indica cuántos niños van a venir (de 0 a 50).",
  };
  form.addEventListener(
    "invalid",
    ({ target }) => {
      target.setCustomValidity(hints[target.name] || "Revisa este dato.");
    },
    true,
  );
  form.addEventListener("input", ({ target }) => target.setCustomValidity(""));
  form.addEventListener("reset", () => {
    for (const field of form.querySelectorAll("input"))
      field.setCustomValidity("");
  });
}

function remember() {
  // Include hidden counts so switching back to "yes" restores the draft.
  const draft = {};
  for (const key of fields) draft[key] = form.elements[key].value;
  try {
    localStorage.setItem(storageKey, JSON.stringify(draft));
    remembered.hidden = false;
  } catch {
    remembered.hidden = true;
  }
}

function fill(draft) {
  if (!["yes", "no"].includes(draft?.going)) return false;
  for (const key of fields) {
    const input = form.elements[key];
    input.setCustomValidity?.("");
    input.value = draft[key] ?? "";
  }
  toggle();
  return true;
}

function restoreLocal() {
  try {
    const draft = JSON.parse(localStorage.getItem(storageKey));
    remembered.hidden = !fill(draft);
  } catch {}
}

document.querySelector("#forget").onclick = () => {
  try {
    localStorage.removeItem(storageKey);
  } catch {
    status.textContent = es
      ? "No pudimos borrar los datos de este navegador."
      : "Unable to clear browser storage.";
    return;
  }
  form.reset();
  toggle();
  remembered.hidden = true;
  status.textContent = es
    ? "Borramos los datos de este navegador. Tu respuesta sigue igual."
    : "Details cleared from this browser. Your RSVP hasn’t changed.";
};

let loading;
async function restoreLink() {
  const invited = location.hash.startsWith("#invite=");
  if (!invited && !location.hash.startsWith("#rsvp=")) return;
  const token = location.hash.split("=")[1];
  history.replaceState(
    history.state,
    "",
    invited ? location.pathname + location.search : "#rsvp",
  );
  if (!invited) document.querySelector("#rsvp").scrollIntoView();
  loading?.abort();
  const controller = new AbortController();
  loading = controller;
  form.inert = true;
  status.textContent = es ? "Cargando tu respuesta…" : "Loading your RSVP…";
  try {
    const response = await fetch("/api/rsvp/prefill", {
      method: "POST",
      headers,
      body: JSON.stringify({ token }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (controller.signal.aborted) return;
    if (invited) {
      const text = !data.email && !!data.phone;
      if (!text && !data.email) throw new Error();
      restoreLocal();
      const sameGuest = text
        ? form.elements.phone.value === data.phone
        : form.elements.email.value.trim().toLowerCase() === data.email;
      if (!sameGuest) {
        form.reset();
        form.elements.email.value = data.email || "";
        form.elements.phone.value = data.phone || "";
        form.elements.name.value = data.name || "";
        toggle();
        remember();
      }
      if (text) {
        status.textContent = es
          ? "Revisa tus datos y usa tu correo electrónico para responder."
          : "Check your details and use your email address to RSVP.";
        return;
      }
      status.textContent = es
        ? "Completamos tus datos con la invitación. Envía tu respuesta para confirmar si vienes."
        : "Filled in from your invitation. Please send your RSVP to reply.";
      return;
    }
    // Declines have zero guests in the database. Offer the usual defaults
    // if someone changes their mind and decides to attend.
    if (data.going === "no") data.adults = data.kids = 1;
    if (!fill(data)) throw new Error();
    remember();
    status.textContent = es
      ? "Completamos tus datos con el enlace del correo. Envía tu respuesta para guardar los cambios."
      : "Filled in from your email. Send your RSVP to save changes.";
  } catch {
    if (controller.signal.aborted) return;
    restoreLocal();
    status.textContent = es
      ? "No pudimos abrir el enlace. Revisa tus datos o escríbelos aquí."
      : "We couldn’t open that link. Check your details or enter them here.";
  } finally {
    if (loading === controller) {
      form.inert = false;
      loading = null;
    }
  }
}

const sceneLink = document.querySelector(".rsvp-link");
const sceneLabel = sceneLink.querySelector("span");
const initialLabel = sceneLabel.textContent;
const initialSubmit = button.textContent;
let savedTimer;
function resetConfirmation() {
  if (!savedTimer) return;
  clearTimeout(savedTimer);
  savedTimer = undefined;
  sceneLink.classList.remove("saved");
  sceneLabel.textContent = initialLabel;
  button.textContent = initialSubmit;
  button.disabled = false;
}
function showConfirmation(confirmationSent) {
  const saved = es ? "Respuesta guardada" : "RSVP saved";
  button.textContent = saved;
  savedTimer = setTimeout(resetConfirmation, 10000);
  // Keep the email warning in view if the reply was saved without a ticket.
  if (!confirmationSent) return;
  sceneLabel.textContent = saved;
  sceneLink.classList.add("saved");
  if (location.hash === "#rsvp")
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
  sceneLink.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: reduced.matches ? "instant" : "smooth" });
}

function toggle() {
  resetConfirmation();
  const hidden = form.elements.going.value === "no";
  document.querySelector("#counts").hidden = hidden;
  for (const input of form.querySelectorAll("#counts input"))
    input.disabled = hidden;
  status.textContent = "";
}
form.oninput = () => {
  toggle();
  remember();
};
toggle();
if (/^#(rsvp|invite)=/.test(location.hash)) restoreLink();
else restoreLocal();
window.addEventListener("hashchange", restoreLink);
form.onsubmit = async (e) => {
  e.preventDefault();
  if (button.disabled) return;
  const serialize = () =>
    JSON.stringify(Object.fromEntries(new FormData(form)));
  const body = serialize();
  remember();
  button.disabled = true;
  status.textContent = es ? "Guardando…" : "Saving…";
  try {
    const response = await fetch("/api/rsvp", {
      method: "POST",
      headers,
      body,
    });
    const data = await response.json();
    // An edit made while saving is a new draft, not the confirmed response.
    if (serialize() !== body) {
      status.textContent = es
        ? "Hay cambios sin enviar."
        : "You have unsent changes.";
      return;
    }
    status.textContent = data.message;
    if (response.ok) showConfirmation(data.confirmationSent);
  } catch {
    status.textContent = es
      ? "No pudimos confirmar tu respuesta. Vuelve a intentarlo."
      : "We couldn’t confirm your RSVP. Please try again.";
  } finally {
    button.disabled = Boolean(savedTimer);
  }
};

const bench = new URLSearchParams(location.search).get("bench") === "1";
if (bench) import("./bench.js");
performance.mark("eo-context-start");
// Keep the invitation usable with a still scene if WebGL is disabled.
const canvas = document.querySelector(".playground canvas");
const diagnostics =
  new URLSearchParams(location.search).get("debug") === "1"
    ? import("./debug.js").then(({ createPanel }) => createPanel())
    : null;
if (
  canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  })
) {
  performance.mark("eo-context");
  import("./toys.js")
    .then(async (module) => {
      renderLight = module.setLighting;
      renderLight(sky);
      await module.init();
      diagnostics?.then((panel) => module.attachDebug(panel));
    })
    .catch((error) => {
      performance.mark("eo-unavailable");
      console.warn("Could not load the toy scene.", error);
      diagnostics?.then((panel) => panel.still("Scene unavailable"));
    });
} else {
  performance.mark("eo-unavailable");
  diagnostics?.then((panel) => panel.still("WebGL 2 unavailable"));
}
