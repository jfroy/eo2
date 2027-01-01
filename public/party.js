// The invitation and tickets show local park time, wherever the guest lives.
export const start = new Date("2027-03-20T10:00:00-07:00");
export const end = new Date("2027-03-20T13:00:00-07:00");
const timeZone = "America/Los_Angeles";

export function partyDetails(lang) {
  const es = lang === "es";
  const date = start.toLocaleDateString(es ? "es" : "en-US", {
    timeZone,
    dateStyle: "full",
  });
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const hour = (date) => {
    const text = clock.format(date).replace(/\s+/g, " ");
    return es ? text.replace("AM", "a. m.").replace("PM", "p. m.") : text;
  };
  return {
    date: date[0].toUpperCase() + date.slice(1),
    time: hour(start) + " – " + hour(end),
  };
}

export const { date, time } = partyDetails("en");
export const invitation = "https://eo2.lesroy.net";
export const calendarPath = "/eo-express.ics";

export function eventDetails(lang) {
  const es = lang === "es";
  const birthday = es ? "El segundo cumpleaños de EO" : "EO’s 2nd birthday";
  const place = "Balboa Park";
  const city = "San Francisco";
  const meetingPoint = es
    ? "Mesas de pícnic junto a los juegos"
    : "Picnic tables near the playground";
  const activities = es
    ? "Castillo inflable y comida para niños y adultos"
    : "Bounce house and food for kids and adults";
  const gifts = es
    ? "No se necesitan ni se esperan regalos."
    : "No gifts needed or expected.";
  return {
    ...partyDetails(lang),
    birthday,
    place,
    city,
    meetingPoint,
    activities,
    gifts,
  };
}

export const stamp = (date) =>
  date.toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";

export function calendarEvent(lang) {
  const { birthday, place, city, meetingPoint, activities, gifts } =
    eventDetails(lang);
  const url = invitation + (lang === "es" ? "/?lang=es" : "/?lang=en");
  return {
    title: birthday,
    location: place + ", " + city + ", CA",
    details: [meetingPoint, activities, gifts, url].join("\n"),
    url,
  };
}

export function calendarLinks(lang) {
  const { title, location, details } = calendarEvent(lang);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: stamp(start) + "/" + stamp(end),
    location,
    details,
  });
  return [
    [
      "Google Calendar",
      "https://calendar.google.com/calendar/render?" + params,
    ],
    [
      lang === "es" ? "Calendario de Apple (.ics)" : "Apple Calendar (.ics)",
      invitation + calendarPath + (lang === "es" ? "?lang=es" : ""),
    ],
  ];
}
