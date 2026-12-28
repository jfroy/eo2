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
    document.querySelector("dialog[open]")?.close();
    guests = [];
    render();
    form.reset();
    $("#description").textContent = "";
    $("#identity").textContent = "";
    $("#query").value = "";
    editing = null;
    resetImport();
    $("#session").showModal();
    throw Error("Sign in to view the guest list.");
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
  guests = result.guests;
  $("#identity").textContent = result.email;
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
    if (error && dialog.open) error.textContent = text;
    else {
      message(text, true);
      if (!guests.length) $("#empty h3").textContent = "Guest list unavailable";
    }
  } finally {
    for (const el of controls) el.disabled = false;
    busy = false;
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
$("#access").onclick = () => {
  $("#sharing [role=status]").textContent = "";
  $("#sharing").showModal();
};
$("#session").oncancel = (e) => e.preventDefault();
$("#invite").href =
  "mailto:?subject=" +
  encodeURIComponent("The EO Express guest list") +
  "&body=" +
  encodeURIComponent(
    "You can manage EO’s birthday RSVPs here. Use your approved email address to sign in.\n\n" +
      location.origin +
      "/admin",
  );
$("#copy").onclick = async () => {
  const link = location.origin + "/admin";
  const status = $("#sharing [role=status]");
  try {
    await navigator.clipboard.writeText(link);
    status.textContent = "Link copied.";
  } catch {
    status.textContent = link;
  }
};
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
run(load);
