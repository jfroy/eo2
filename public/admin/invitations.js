const $ = (s) => document.querySelector(s);
const label = (g) => (g.name ? g.name + " · " + g.email : g.email);
const amount = (n) => n + (n === 1 ? " invitation" : " invitations");
function deliveryState(g) {
  if (g.delivery_status === "failed" || g.delivery_status === "delivered")
    return g.delivery_status;
  if (g.state !== "sent") return g.state;
  if (Date.now() - g.sent_at * 1000 >= 86400000) return "unconfirmed";
  return g.delivery_status || "awaiting";
}
const statuses = {
  draft: "Draft",
  queued: "Queued",
  sending: "Sending",
  awaiting: "Awaiting delivery",
  deferred: "Retrying",
  unconfirmed: "Unconfirmed",
  failed: "Failed to deliver",
  delivered: "Delivered",
  check: "Check send",
};
const pending = (g) =>
  ["queued", "sending", "awaiting", "deferred"].includes(deliveryState(g));
const item = (tag, text, cls = "") => {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
};
export function setupInvitations({
  request,
  run,
  message,
  load,
  formatDate,
  parent,
  idle,
}) {
  const panel = $("#invitations"),
    all = $("#select-all"),
    review = $("#review-send"),
    file = $("#invite-file");
  const selected = new Set();
  let rows = [],
    correctingId,
    remaining = 0,
    staged,
    reviewed = [];
  const drafts = () => rows.filter((g) => !g.going && g.state === "draft");
  const post = (data) => request("invitations", "POST", data);

  function sync() {
    const count = selected.size;
    review.disabled = !count || count > remaining;
    review.textContent = count
      ? "Review & send (" + count + ")"
      : "Review & send";
    all.checked = !!count && count === Math.min(remaining, drafts().length);
    all.disabled = !remaining;
    all.indeterminate = count > 0 && !all.checked;
    for (const box of $("#invite-list").querySelectorAll("input"))
      box.disabled = !box.checked && count >= remaining;
    $("#invite-apply").disabled = !staged;
  }
  function line(g) {
    const li = document.createElement("li");
    const draft = g.state === "draft";
    if (parent() && draft && !g.going) {
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = selected.has(g.id);
      check.setAttribute("aria-label", "Select " + g.email);
      check.onchange = () => {
        if (check.checked) selected.add(g.id);
        else selected.delete(g.id);
        sync();
      };
      li.append(check);
    }
    const who = item("div", "", "invite-who");
    who.append(item("strong", g.name || g.email));
    if (g.name) who.append(item("span", g.email));
    li.append(who);
    const state = deliveryState(g);
    const reply = g.going && (g.going === "yes" ? "Attending" : "Declined");
    const showReply = reply && state !== "failed";
    const badge = item("span", showReply || statuses[state], "badge");
    badge.dataset.state = showReply ? g.going : state;
    li.append(badge);
    if (reply && !showReply) who.append(item("small", reply));
    if (g.sent_at)
      who.append(
        item(
          "small",
          "Submitted " + formatDate.format(g.sent_at * 1000) + " PT",
        ),
      );
    if (state === "failed") {
      const actions = item("div", "", "failure-actions");
      if (!reply) {
        const correct = item("button", "Correct address", "correct-address");
        correct.setAttribute("aria-label", "Correct address for " + g.email);
        correct.onclick = () => editDraft(g);
        actions.append(correct);
      }
      const remove = item("button", "Remove", "remove-invite");
      remove.setAttribute(
        "aria-label",
        "Remove failed invitation for " + g.email,
      );
      remove.onclick = () => {
        if (
          confirm(
            "Remove the failed invitation for " +
              g.email +
              " from this list? Other invitations and RSVPs will stay unchanged.",
          )
        )
          change(
            { action: "archive", id: g.id },
            () => "Failed invitation removed.",
          );
      };
      actions.append(remove);
      li.append(actions);
    }
    if (draft) {
      const remove = item("button", "Remove", "remove-invite");
      remove.setAttribute("aria-label", "Remove draft for " + g.email);
      remove.onclick = () => {
        if (confirm("Remove " + g.email + " from the invitation list?"))
          change({ action: "remove", id: g.id }, () => "Draft removed.");
      };
      li.append(remove);
    }
    return li;
  }
  function render() {
    $("#invite-list").replaceChildren(...rows.map(line));
    sync();
  }
  async function refresh() {
    const data = await request("invitations");
    if (!data) return;
    rows = data.invitations;
    remaining = data.remaining;
    const ready = drafts();
    const delivered = rows.filter(
      (g) => g.delivery_status === "delivered",
    ).length;
    const failed = rows.filter((g) => g.delivery_status === "failed").length;
    const uncertain = rows.filter((g) =>
      ["check", "unconfirmed"].includes(deliveryState(g)),
    ).length;
    for (const id of selected)
      if (!ready.some((g) => g.id === id)) selected.delete(id);
    $("#invite-count").textContent = rows.length;
    $("#invite-empty").hidden = !!rows.length;
    $("#all-drafts").hidden = !parent() || !ready.length || !remaining;
    $("#all-drafts span").textContent =
      remaining < ready.length
        ? "Select up to " + remaining + (remaining === 1 ? " draft" : " drafts")
        : "Select all drafts";
    $("#stop-queue").hidden =
      !parent() || !rows.some((g) => g.state === "queued");
    $("#check-mail").hidden = !rows.some((g) => g.state === "check");
    const warning = $("#failed-mail");
    warning.hidden = !failed;
    warning.textContent = failed
      ? amount(failed) +
        " failed to deliver. " +
        (failed === 1
          ? "Check the address below."
          : "Check the addresses below.")
      : "";
    review.hidden = !parent();
    $("#delivery-counts").textContent =
      ready.length +
      (ready.length === 1 ? " draft · " : " drafts · ") +
      rows.filter(pending).length +
      " pending · " +
      delivered +
      " delivered" +
      (uncertain ? " · " + uncertain + " unconfirmed" : "");
    $("#allowance").textContent = parent()
      ? "At most one per minute · " +
        remaining +
        " of " +
        data.dailyLimit +
        " available per 24 hours."
      : "A parent can review and send these drafts.";
    render();
  }
  function change(data, success) {
    return run(async () => {
      const result = await post(data);
      if (!result) return;
      document.querySelector("dialog[open]")?.close();
      await refresh();
      message(success(result));
    });
  }
  function switchView(inviting) {
    panel.hidden = !inviting;
    $("#responses").hidden = inviting;
    $("#show-invites").setAttribute("aria-pressed", String(inviting));
    $("#show-rsvps").setAttribute("aria-pressed", String(!inviting));
    run(inviting ? refresh : load);
  }
  $("#show-invites").onclick = () => switchView(true);
  $("#show-rsvps").onclick = () => switchView(false);
  $("#invite-refresh").onclick = () => run(refresh);
  setInterval(() => {
    if (!panel.hidden && !document.hidden && idle() && rows.some(pending))
      run(refresh);
  }, 30000);
  all.onchange = () => {
    selected.clear();
    if (all.checked)
      for (const g of drafts().slice(0, remaining)) selected.add(g.id);
    render();
  };
  function editDraft(guest) {
    const form = $("#add-invite");
    form.reset();
    correctingId = guest?.id;
    form.querySelector(".error").textContent = "";
    $("#guest-heading").textContent = guest ? "Correct address" : "Add guest";
    $("#correction-note").hidden = !guest;
    if (guest) {
      form.elements.email.value = guest.email;
      form.elements.name.value = guest.name;
    }
    $("#invite-editor").showModal();
  }
  $("#invite-add").onclick = () => editDraft();
  $("#add-invite").onsubmit = (e) => {
    e.preventDefault();
    const guest = Object.fromEntries(new FormData(e.target));
    change(
      correctingId == null
        ? { ...guest, action: "add" }
        : { ...guest, action: "correct", id: correctingId },
      () => "Draft saved. No email sent.",
    );
  };
  $("#invite-template").href = URL.createObjectURL(
    new Blob(["email,name\r\n"], { type: "text/csv" }),
  );
  function clearUpload() {
    staged = null;
    $("#import-names").replaceChildren();
    $("#import-summary").textContent = "";
    $("#invite-csv .error").textContent = "";
    sync();
  }
  $("#invite-import").onclick = () => {
    clearUpload();
    file.value = "";
    $("#invite-csv").showModal();
  };
  file.onchange = async () => {
    clearUpload();
    const input = file.files[0];
    if (!input) return;
    file.disabled = true;
    try {
      await run(async () => {
        if (input.size > 65536) throw Error("Choose a CSV up to 64 KB.");
        const csv = await input.text();
        const { guests, skipped } = await post({ action: "import", csv });
        $("#import-summary").textContent =
          guests.length + " new · " + skipped + " skipped";
        $("#import-names").replaceChildren(
          ...guests.map((g) => item("li", label(g))),
        );
        if (guests.length) staged = { action: "import", csv, apply: guests };
      });
    } finally {
      file.disabled = false;
    }
  };
  $("#invite-apply").onclick = () => {
    if (staged)
      change(staged, (r) => r.added + " added to drafts. No emails sent.");
  };
  $("#invite-csv").addEventListener("close", clearUpload);
  const dialog = $("#send-review");
  const details = dialog.querySelector("details");
  details.ontoggle = () => {
    if (details.open)
      dialog.querySelector("iframe").src = "/admin/api/invitations/preview";
  };
  review.onclick = () => {
    reviewed = drafts().filter((g) => selected.has(g.id));
    if (!reviewed.length || reviewed.length > remaining) return;
    details.open = false;
    $("#send-summary").textContent =
      "Send " +
      amount(reviewed.length) +
      " from parents@lesroy.net, one private email per guest. Allow at least " +
      reviewed.length +
      (reviewed.length === 1 ? " minute." : " minutes.");
    $("#send-names").replaceChildren(
      ...reviewed.map((g) => item("li", label(g))),
    );
    $("#send-confirm").textContent = "Send " + amount(reviewed.length);
    dialog.showModal();
  };
  $("#send-confirm").onclick = () =>
    change(
      { action: "queue", ids: reviewed.map((g) => g.id) },
      (r) => amount(r.queued) + " queued. You can close this page.",
    );
  $("#stop-queue").onclick = () => {
    if (
      confirm(
        "Return all queued invitations to drafts? A message already being sent can’t be recalled.",
      )
    )
      change({ action: "cancel" }, (r) => r.cancelled + " returned to drafts.");
  };
  return { sync };
}
