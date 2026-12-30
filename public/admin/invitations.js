const $ = (s) => document.querySelector(s);
const label = (g) => [g.name, g.phone || g.email].filter(Boolean).join(" · ");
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
    templates,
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
  const channel = $("#channel");
  function selectChannel() {
    const form = $("#add-invite");
    for (const key of ["email", "phone"]) {
      const field = form.elements[key];
      field.disabled = key !== channel.value;
      field.closest("label").hidden = field.disabled;
    }
    form.querySelector(".error").textContent = "";
  }
  channel.onchange = selectChannel;
  const testForm = $("#test-form");
  const testFields = testForm.elements;
  $("#invite-test").onclick = () => {
    testForm.querySelector(".error").textContent = "";
    $("#test-editor").showModal();
  };
  testFields.channel.onchange = () => {
    const email = testFields.channel.value === "email";
    testFields.phone.disabled = email;
    testFields.phone.closest("label").hidden = email;
    $("#test-inbox").hidden = !email;
    testForm.querySelector(".primary").textContent = email
      ? "Send test email"
      : "Open test text";
    testForm.querySelector(".error").textContent = "";
  };
  testForm.onsubmit = (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(testForm));
    run(async () => {
      const result = await request("invitations/test", "POST", data);
      if (!result) return;
      $("#test-editor").close();
      if (result.phone)
        openText(
          { phone: result.phone, url: "https://eo2.lesroy.net/" },
          data.lang,
          true,
        );
      else message("Test email submitted to " + result.recipient + ".");
    });
  };
  const templateForm = $("#template-form");
  const templateLang = $("#template-language");
  const editor = templateForm.elements.body;
  let editing;
  function loadTemplate() {
    editing = templateLang.value;
    editor.value = templates[editing];
  }
  templateLang.onchange = () => {
    if (
      editor.value !== templates[editing] &&
      !confirm("Discard unsaved changes to this message?")
    ) {
      templateLang.value = editing;
      return;
    }
    loadTemplate();
  };
  $("#edit-template").onclick = () => {
    loadTemplate();
    $("#template-editor").showModal();
  };
  templateForm.onsubmit = (event) => {
    event.preventDefault();
    change(
      {
        action: "text-template",
        body: editor.value,
        lang: editing,
        previous: templates[editing],
      },
      () => "Shared text message saved.",
    );
  };
  function openText(g, lang = "en", test = false) {
    $("#text-heading").textContent = test ? "Test text" : "Text invitation";
    $("#text-hint").hidden = test;
    $("#mark-text").hidden = test;
    $("#mark-text").onclick = test ? null : () => markText(g);
    const language = $("#text-language");
    language.value = lang;
    language.onchange = () => {
      const url = new URL(g.url);
      url.searchParams.set("lang", language.value);
      const body = templates[language.value] + "\n" + url.href;
      $("#text-recipient").textContent = label(g);
      $("#text-body").textContent = body;
      const encoded = encodeURIComponent(body);
      // Apple Messages uses &body on supported versions. Keep Copy text
      // available because some clients only honor the recipient.
      const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
      $("#messages-link").href =
        "sms:" + g.phone + (apple ? "&" : "?") + "body=" + encoded;
      $("#whatsapp-link").href =
        "https://wa.me/" + g.phone.slice(1) + "?text=" + encoded;
      const copyStatus = $("#copy-status");
      copyStatus.textContent = "";
      $("#copy-text").onclick = async () => {
        try {
          await navigator.clipboard.writeText(body);
          copyStatus.textContent = "Message copied.";
        } catch {
          const range = document.createRange();
          range.selectNodeContents($("#text-body"));
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          copyStatus.textContent = "Use Copy on the selected text.";
        }
      };
    };
    language.onchange();
    $("#text-editor").showModal();
  }
  function markText(g) {
    const sent = g.sent_at === null;
    change({ action: "mark-text", id: g.id, sent, previous: g.sent_at }, () =>
      sent ? "Text marked as sent." : "Text marked as unsent.",
    );
  }
  function textLine(g) {
    const li = item("li", "", "text-row");
    const who = item("div", "", "invite-who");
    who.append(item("strong", g.name || g.phone));
    if (g.name) who.append(item("span", g.phone));
    const badge = item("span", g.sent_at ? "Sent" : "Unsent", "badge");
    badge.dataset.state = g.sent_at ? "sent" : "draft";
    if (g.sent_at)
      who.append(
        item(
          "small",
          "Marked sent " + formatDate.format(g.sent_at * 1000) + " PT",
        ),
      );
    li.append(who, badge);
    const actions = item("div", "", "failure-actions");
    if (parent()) {
      const action = item(
        "button",
        g.sent_at ? "Undo sent" : "Open text",
        "correct-address",
      );
      action.onclick = () => (g.sent_at ? markText(g) : openText(g));
      actions.append(action);
    }
    if (!g.sent_at) {
      const remove = item("button", "Remove", "remove-invite");
      remove.onclick = () => {
        if (confirm("Remove " + label(g) + " and disable their private link?"))
          change(
            { action: "remove-text", id: g.id },
            () => "Text invitation removed.",
          );
      };
      actions.append(remove);
    }
    li.append(actions);
    return li;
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
    if (g.language && g.state !== "draft")
      who.append(item("small", g.language === "es" ? "Español" : "English"));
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
    templates = { en: data.textTemplate, es: data.textTemplateEs };
    $("#invite-test").hidden = !parent();
    const texts = data.texts;
    $("#personal-texts").hidden = !texts.length;
    $("#edit-template").hidden = !parent();
    $("#text-count").textContent =
      "Personal texts · " +
      texts.filter((g) => g.sent_at).length +
      " of " +
      texts.length +
      " sent";
    $("#text-list").replaceChildren(...texts.map(textLine));
    $("#email-delivery").hidden = !rows.length;
    $("#invite-count").textContent = rows.length + texts.length;
    $("#invite-empty").hidden = !!(rows.length + texts.length);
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
      "Email · " +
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
    if (
      !panel.hidden &&
      idle() &&
      (rows.some(pending) || !$("#personal-texts").hidden)
    )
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
    $("#channel-label").hidden = !!guest;
    selectChannel();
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
      () => (guest.phone ? "Text draft saved." : "Draft saved. No email sent."),
    );
  };
  $("#invite-template").href = URL.createObjectURL(
    new Blob(["email,phone,name\r\n"], { type: "text/csv" }),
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
  const sendLang = $("#send-language");
  details.ontoggle = sendLang.onchange = () => {
    if (details.open)
      dialog.querySelector("iframe").src =
        "/admin/api/invitations/preview?lang=" + sendLang.value;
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
      { action: "queue", lang: sendLang.value, ids: reviewed.map((g) => g.id) },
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
