// The invitation and tickets show local park time, wherever the guest lives.
const day = new Date("2027-03-20T00:00:00Z");
const start = 10,
  end = 13;

export function partyDetails(lang) {
  const es = lang === "es";
  const date = day.toLocaleDateString(es ? "es" : "en-US", {
    timeZone: "UTC",
    dateStyle: "full",
  });
  const hour = (h) =>
    (h % 12 || 12) +
    ":00 " +
    (h < 12 ? (es ? "a. m." : "AM") : es ? "p. m." : "PM");
  return {
    date: date[0].toUpperCase() + date.slice(1),
    time: hour(start) + " – " + hour(end),
  };
}

export const { date, time } = partyDetails("en");
