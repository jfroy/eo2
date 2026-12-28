import { setupInvitations } from "./invitations.js";
import { date } from "/party.js";

const $ = (selector) => document.querySelector(selector);
const notice = $("#notice"),
  editor = $("#editor"),
  form = $("#reply"),
  csv = $("#csv");
let guests = [],
  filter = "all",
  editing,
  staged,
  busy = false;
$("#date").textContent = date;
const api = "/admin/api/";
const formatDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Los_Angeles",
});
function message(text, problem = false) {
  notice.textContent = text;
  notice.classList.toggle("problem", problem);
}
async function request(action, method = "GET", data) {
  const result = await fetch(api + action, {
    method,
    cache: "no-store",
    redirect: "manual",
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  if (
    result.type === "opaqueredirect" ||
    result.status === 401 ||
    result.status === 403
  ) {
    if (!$("#dashboard").hidden) location.replace("/admin");
    $("#dashboard").hidden = true;
    $("#gate").hidden = false;
    return null;
  }
  if (!result.headers.get("content-type")?.includes("application/json"))
    throw Error("Refresh the page to sign in again.");
  const response = await result.json();
  if (!result.ok) throw Error(response.error || "Please try again.");
  return response;
}

function units(n, word) {
  return word + (n === 1 ? "" : "s");
}
function row(guest) {
  const tr = $("#row").content.firstElementChild.cloneNode(true);
  const yes = guest.going === "yes";
  const initials = guest.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join("")
    .toUpperCase();
  tr.querySelector("i").textContent = initials;
  tr.querySelector("strong").textContent = guest.name;
  const email = tr.querySelector("a");
  email.textContent = guest.email;
  email.href = "mailto:" + guest.email;
  if (guest.phone) {
    const phone = document.createElement("a");
    phone.textContent = guest.phone;
    phone.href = "tel:" + guest.phone.replace(/[^\d+]/g, "");
    tr.querySelector(".phone").append(phone);
  }
  const badge = tr.querySelector(".badge");
  badge.textContent = yes ? "Attending" : "Declined";
  badge.classList.toggle("no", !yes);
  const counts = tr.querySelectorAll(".number");
  counts[0].textContent = guest.adults;
  counts[1].textContent = guest.kids;
  counts[0].dataset.label = units(guest.adults, "adult");
  counts[1].dataset.label = units(guest.kids, "kid");
  const time = tr.querySelector("time");
  time.dateTime = guest.updated_at.replace(" ", "T") + "Z";
  time.textContent = formatDate.format(new Date(time.dateTime));
  time.title = "San Francisco time";
  const edit = tr.querySelector("button");
  edit.setAttribute("aria-label", "Edit " + guest.name);
  edit.title = "Edit RSVP";
  edit.onclick = () => openEditor(guest);
  return tr;
}
function render() {
  const yes = guests.filter((g) => g.going === "yes");
  const sum = (field) => yes.reduce((total, g) => total + g[field], 0);
  $("#total").textContent = sum("adults") + sum("kids");
  $("#adults").textContent = sum("adults");
  $("#kids").textContent = sum("kids");
  $("#declined").textContent = guests.length - yes.length;
  const query = $("#query").value.trim().toLowerCase();
  const visible = guests.filter(
    (g) =>
      (filter === "all" || filter === g.going) &&
      [g.name, g.email, g.phone].some((x) => x?.toLowerCase().includes(query)),
  );
  $("#count").textContent =
    visible.length === guests.length
      ? guests.length
      : visible.length + " of " + guests.length;
  $("tbody").replaceChildren(...visible.map(row));
  $("#empty").hidden = visible.length > 0;
  $("#empty h3").textContent = guests.length
    ? "No matching replies"
    : "No replies yet";
  $("#empty p").textContent = guests.length
    ? "Try another name or filter."
    : "New RSVPs will appear here. You can also add one or import a CSV.";
}

async function load() {
  const result = await request("guests");
  if (!result) return;
  $("#gate").hidden = true;
  $("#dashboard").hidden = $("#access").hidden = $("#logout").hidden = false;
  $("#parent").hidden = !result.host.owner;
  host = result.host;
  guests = result.guests;
  $("#identity").textContent = host.label;
  render();
}

async function run(task) {
  if (busy) return;
  busy = true;
  const dialog = document.querySelector("dialog[open]");
  const controls = [...document.querySelectorAll("button:enabled")];
  for (const el of controls) el.disabled = true;
  message("");
  const error = dialog?.querySelector(".error");
  if (error) error.textContent = "";
  try {
    await task();
  } catch (e) {
    const text =
      e instanceof TypeError
        ? "Couldn’t reach the guest list. Refresh to check your changes."
        : e.message;
    if ($("#dashboard").hidden) {
      $("#gate").hidden = false;
      $("#feedback").textContent = text;
    } else if (error && dialog.open) error.textContent = text;
    else {
      message(text, true);
      if (!guests.length) $("#empty h3").textContent = "Guest list unavailable";
    }
  } finally {
    for (const el of controls) el.disabled = false;
    busy = false;
    invitations.sync();
  }
}
async function save(action, method, data, text) {
  await run(async () => {
    await request(action, method, data);
    document.querySelector("dialog[open]")?.close();
    await load();
    message(text);
  });
}

$("#query").oninput = render;
for (const tab of document.querySelectorAll(".tabs button"))
  tab.onclick = () => {
    filter = tab.dataset.status;
    for (const el of document.querySelectorAll(".tabs button"))
      el.setAttribute("aria-pressed", String(el === tab));
    render();
  };
$("#refresh").onclick = () => run(load);
for (const close of document.querySelectorAll("[data-close]"))
  close.onclick = () => close.closest("dialog").close();
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  dialog.onclose = () => {
    const error = dialog.querySelector(".error");
    if (error) error.textContent = "";
  };
}
function counts() {
  const show = form.elements.going.value === "yes";
  $(".counts").hidden = !show;
  form.elements.adults.disabled = form.elements.kids.disabled = !show;
}
function openEditor(guest) {
  editing = guest;
  form.reset();
  if (guest)
    for (const field of ["name", "email", "phone", "going", "adults", "kids"])
      form.elements[field].value = guest[field] ?? "";
  if (guest?.going === "no")
    form.elements.adults.value = form.elements.kids.value = 1;
  $("#edit-title").textContent = guest ? "Edit RSVP" : "Add RSVP";
  $("#remove").hidden = !guest;
  counts();
  editor.showModal();
}
$("#add").onclick = () => openEditor(null);
form.elements.going.onchange = counts;
form.onsubmit = (e) => {
  e.preventDefault();
  const guest = Object.fromEntries(new FormData(form));
  save(
    "guests",
    editing ? "PUT" : "POST",
    { guest, before: editing },
    editing ? "RSVP updated." : "RSVP added.",
  );
};
$("#remove").onclick = () => {
  editor.close();
  $("#description").textContent =
    "This permanently removes " +
    editing.name +
    " (" +
    editing.email +
    ") from the guest list. No email will be sent.";
  $("#delete").showModal();
};
$("#confirm").onclick = () =>
  save("guests", "DELETE", { before: editing }, "RSVP deleted.");

const file = $("#file"),
  preview = $("#preview"),
  apply = $("#apply");
$("#template").href = URL.createObjectURL(
  new Blob(["name,email,going,adults,kids,phone\r\n"], { type: "text/csv" }),
);
function resetImport() {
  staged = null;
  apply.disabled = true;
  apply.textContent = "Import";
  preview.replaceChildren();
  csv.querySelector(".error").textContent = "";
}
$("#import").onclick = () => {
  resetImport();
  file.value = "";
  csv.showModal();
};
file.onchange = async () => {
  resetImport();
  const selected = file.files[0];
  if (!selected) return;
  file.disabled = true;
  try {
    await run(async () => {
      if (selected.size > 256 * 1024)
        throw Error("Choose a file smaller than 256 KB.");
      const text = await selected.text();
      const { changes, unchanged } = await request("import", "POST", {
        csv: text,
      });
      const edits = changes.filter((c) => c.before).length;
      preview.textContent =
        changes.length -
        edits +
        " new · " +
        edits +
        " updated · " +
        unchanged +
        " unchanged";
      if (!changes.length) return;
      const list = document.createElement("ul");
      for (const { before, guest } of changes) {
        const line = document.createElement("li");
        const details =
          guest.going === "yes"
            ? guest.adults +
              " " +
              units(guest.adults, "adult") +
              ", " +
              guest.kids +
              " " +
              units(guest.kids, "kid")
            : "Declined";
        line.textContent =
          (before ? "Update" : "Add") +
          " · " +
          guest.name +
          " · " +
          guest.email +
          " · " +
          details +
          " · " +
          (guest.phone || "No phone");
        list.append(line);
      }
      preview.append(list);
      staged = { csv: text, apply: changes };
      apply.disabled = false;
      apply.textContent = "Import " + changes.length;
    });
  } finally {
    file.disabled = false;
  }
};
apply.onclick = () => {
  if (staged)
    save(
      "import",
      "POST",
      staged,
      "Imported " +
        staged.apply.length +
        (staged.apply.length === 1 ? " reply." : " replies."),
    );
};
csv.addEventListener("close", resetImport);
let host;
const invitations = setupInvitations({
  request,
  run,
  message,
  load,
  formatDate,
  parent: () => !!host?.owner,
  idle: () =>
    !busy && !document.hidden && !document.querySelector("dialog[open]"),
});
const feedback = $("#feedback");
const token = new URLSearchParams(location.hash.slice(1)).get("setup");
window.addEventListener("hashchange", () => {
  if (location.hash.startsWith("#setup=")) location.reload();
});
if (location.hash) history.replaceState(null, "", location.pathname);
const auth = (action, data = {}) => request("auth/" + action, "POST", data);
async function passkey(label) {
  feedback.textContent = "";
  if (!window.PublicKeyCredential?.parseRequestOptionsFromJSON)
    throw Error(
      "Open this page in a recent version of Safari or Chrome to use passkeys.",
    );
  const options = await auth("begin", { token });
  if (token) {
    options.user.name = label;
    options.user.displayName = label;
  }
  let key;
  try {
    key = token
      ? await navigator.credentials.create({
          publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
        })
      : await navigator.credentials.get({
          publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
        });
  } catch {
    throw Error(
      "Passkey request canceled or unavailable. Try again in Safari or Chrome.",
    );
  }
  await auth("finish", {
    credential: key.toJSON(),
    challenge: options.challenge,
    label,
    token,
  });
  // Start with a clean history entry and clear the setup token from memory.
  location.replace("/admin");
}
$("#signin").onclick = () => run(() => passkey());
$("#setup").onsubmit = (e) => {
  e.preventDefault();
  const email = $("#setup input").value;
  run(async () => {
    feedback.textContent = "";
    await auth("setup", { email });
    feedback.textContent =
      "If the email matches, check the parents’ inbox for a link. It works once for 15 minutes. Allow a minute before requesting another.";
  });
};
$("#enroll").onsubmit = (e) => {
  e.preventDefault();
  const label = $("#enroll input").value.trim();
  if (label) run(() => passkey(label));
};
$("#logout").onclick = $("#signout").onclick = () =>
  run(async () => {
    await auth("logout");
    location.replace("/admin");
  });
async function hosts() {
  const data = await auth("list");
  if (!data) return;
  const list = $("#keys");
  list.replaceChildren();
  function item(title, ref) {
    const row = document.createElement("div");
    const text = document.createElement("span");
    text.textContent = title;
    row.append(text);
    if (ref.handle === host.handle) text.append(" · In use");
    else {
      const button = document.createElement("button");
      button.textContent = "Revoke";
      button.onclick = () =>
        run(async () => {
          if (
            !confirm(
              "Revoke " +
                title +
                "? This also ends any sessions for this passkey.",
            )
          )
            return;
          await auth("revoke", ref);
          clearLink();
          await hosts();
        });
      row.append(button);
    }
    list.append(row);
  }
  for (const k of data.keys)
    item(k.label + (k.owner ? " · Parent" : " · Host"), { handle: k.handle });
  for (const l of data.links)
    item(
      (l.owner ? "Parent setup" : "Host invitation") +
        " · Expires " +
        formatDate.format(l.expires * 1000) +
        " PT",
      { link: l.digest },
    );
}
function clearLink() {
  $("#url").value = "";
  $("#share").hidden = true;
  $("#invite").hidden = false;
}
$("#sharing").onclose = () => {
  clearLink();
  $("#keys").replaceChildren();
  $("#sharing .error").textContent = "";
};
$("#access").onclick = () => {
  $("#sharing").showModal();
  if (host.owner) run(hosts);
};
$("#invite").onclick = () =>
  run(async () => {
    const { url } = await auth("invite");
    $("#url").value = url;
    $("#share").hidden = false;
    $("#invite").hidden = true;
    $("#copy").textContent = "Copy link";
    await hosts();
  });
$("#copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("#url").value);
    $("#copy").textContent = "Copied!";
  } catch {
    $("#url").select();
  }
};
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
if (token) {
  $("#gate").hidden = false;
  $("#sign").hidden = true;
  $("#enroll").hidden = false;
} else run(load);
