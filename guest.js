export function guestEmail(value) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 &&
    /^[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)
    ? email
    : "";
}

// Use the same RSVP rules for the invitation, host edits and CSV imports.
export function validateGuest(data, lang = "en") {
  const name = typeof data?.name === "string" ? data.name.trim() : "";
  const email = guestEmail(data?.email);
  // Contact cards can use nonbreaking spaces and typographic dashes.
  const phone =
    typeof data?.phone === "string"
      ? data.phone
          .trim()
          .replace(/[\u00a0\u2007\u202f]/g, " ")
          .replace(/[\u2010-\u2013]/g, "-")
      : "";
  if (
    (data?.phone != null && typeof data.phone !== "string") ||
    phone.length > 40 ||
    (phone &&
      (!/^\+?[\d ().\-]+(?:\s*(?:ext\.?|x|#)\s*\d+)?$/i.test(phone) ||
        phone.replace(/\D/g, "").length < 7))
  )
    return {
      error:
        lang === "es"
          ? "Revisa el número de teléfono o déjalo en blanco."
          : "Check the phone number or leave it blank.",
    };
  const going = data?.going;
  const adults = going === "yes" ? Number(data.adults) : 0;
  const kids = going === "yes" ? Number(data.kids) : 0;
  if (
    !name ||
    name.length > 90 ||
    !email ||
    !["yes", "no"].includes(going) ||
    (going === "yes" &&
      (!Number.isInteger(adults) ||
        adults < 1 ||
        adults > 50 ||
        !Number.isInteger(kids) ||
        kids < 0 ||
        kids > 50 ||
        data.kids == null ||
        data.kids === ""))
  )
    return {
      error:
        lang === "es"
          ? "Revisa tu nombre, el correo y el número de invitados."
          : "Check your name, email and guest counts.",
    };
  return { name, email, phone: phone || null, going, adults, kids };
}
