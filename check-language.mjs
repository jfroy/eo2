// Exercise language negotiation, guest-facing messages and tickets locally.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { setup } from "./admin/fixture.js";
import { invitationEmail, sealReply } from "./email.js";
import worker from "./worker.js";
import { randomBytes } from "node:crypto";

const { DB, mail, close } = await setup();
const env = {
  DB,
  LIMIT: { limit: () => ({ success: true }) },
  EMAIL: { send: (message) => mail.push(message) },
  RSVP_LINK_KEY: randomBytes(32).toString("base64"),
};
const origin = "https://eo2.lesroy.net";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const errors = [];
  const page = await browser.newPage({
    locale: "es-MX",
    reducedMotion: "reduce",
    viewport: { width: 393, height: 852 },
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) {
      const result = await worker.fetch(
        new Request(url, {
          method: request.method(),
          headers: await request.allHeaders(),
          body: request.postData(),
        }),
        env,
      );
      return route.fulfill({
        status: result.status,
        json: await result.json(),
      });
    }
    return route.fulfill({
      path: join("public", url.pathname === "/" ? "index.html" : url.pathname),
    });
  });
  async function checkCalendars(lang) {
    const google = page.getByRole("link", { name: "Google Calendar" });
    const apple = page.getByRole("link", {
      name:
        lang === "es" ? "Calendario de Apple (.ics)" : "Apple Calendar (.ics)",
    });
    await google.waitFor();
    await apple.waitFor();
    const url = new URL(await google.getAttribute("href"));
    assert.equal(
      url.searchParams.get("dates"),
      "20270320T170000Z/20270320T200000Z",
    );
    assert.ok(url.searchParams.get("details").endsWith("/?lang=" + lang));
    assert.equal(
      await apple.getAttribute("href"),
      "/eo-express.ics" + (lang === "es" ? "?lang=es" : ""),
    );
  }
  const language = () => page.locator("html").getAttribute("lang");
  const guest = { email: "family@example.org", name: "María" };
  const link = invitationEmail(guest, await sealReply(env.RSVP_LINK_KEY, guest))
    .text.split("\n")
    .at(-1);
  await page.goto(link);
  const status = page.locator("[role=status]");
  await page.getByText(/Completamos tus datos con la invitación/).waitFor();
  assert.equal(await language(), "es");
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await checkCalendars("es");
  assert.equal(await page.title(), "¡Todos a bordo! EO cumple 2 años");
  assert.equal(await page.inputValue("[name=name]"), guest.name);
  assert.equal(
    await page.locator("#date").textContent(),
    "Sábado, 20 de marzo de 2027",
  );
  await page.getByRole("button", { name: "Reproducir animación" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [1440, 820],
    [1280, 600],
    [861, 850],
    [768, 1024],
    [660, 900],
    [430, 920],
    [393, 852],
    [320, 690],
  ]) {
    await page.setViewportSize({ width, height });
    await page.check(
      "[name=appearance][value=" +
        (width === 393 || width === 768 ? "dark" : "light") +
        "]",
    );
    await page.waitForFunction(
      () =>
        Math.abs(
          document.querySelector("canvas").width -
            document.querySelector("canvas").clientWidth,
        ) < 2,
    );
    const layout = await page.evaluate(() => {
      const rect = (s) => document.querySelector(s).getBoundingClientRect();
      const c = rect(".appearance");
      return {
        width: document.documentElement.scrollWidth,
        controls: c.left >= 0 && c.right <= innerWidth,
        cta: rect(".rsvp-link").top >= rect("h1").bottom - 1,
      };
    });
    if (process.env.LANG_PREVIEWS)
      await page.screenshot({
        path: join(process.env.LANG_PREVIEWS, "es-" + width + ".png"),
        fullPage: true,
      });
    assert.deepEqual(
      layout,
      { width, controls: true, cta: true },
      String(width),
    );
  }
  await page.getByRole("link", { name: "Confirmar asistencia" }).click();
  assert.equal(new URL(page.url()).hash, "#rsvp");
  await page.fill("[name=email]", "x");
  const submit = page.getByRole("button", { name: "Enviar respuesta" });
  await submit.click();
  assert.match(
    await page.locator("[name=email]").evaluate((el) => el.validationMessage),
    /correo electrónico/,
  );
  await page.fill("[name=email]", guest.email);
  await page.fill("[name=phone]", "bad");
  await submit.click();
  await page.getByText(/Revisa el número de teléfono/).waitFor();
  assert.ok(await submit.isEnabled());
  assert.ok(await page.evaluate(() => scrollY > 0));
  await page.fill("[name=phone]", "");
  await submit.click();
  await page.getByText(/¡Todos a bordo! Guardamos tu respuesta/).waitFor();
  const scene = page.locator(".rsvp-link");
  const send = page.locator("form [type=submit]");
  assert.equal(await scene.innerText(), "Respuesta guardada");
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.equal(new URL(page.url()).hash, "");
  assert.ok(await send.isDisabled());
  await page.evaluate(() => document.querySelector("form").requestSubmit());
  await scene.click();
  await page.fill("[name=kids]", "2");
  assert.ok(await submit.isEnabled());
  assert.equal(await scene.innerText(), "Confirmar asistencia");
  assert.equal(mail.length, 1);
  assert.match(mail[0].text, /1 adulto y 1 niño/);
  assert.match(mail[0].html, /lang="es"/);
  await page.goto(origin + "/?lang=en");
  assert.equal(await language(), "en");
  await checkCalendars("en");
  assert.equal(await page.inputValue("[name=name]"), guest.name);
  await page.goto(mail[0].text.split("\n").at(-1));
  await page.getByText(/Completamos tus datos con el enlace/).waitFor();
  assert.equal(await language(), "es");
  await page.check("[name=going][value=no]");
  await submit.click();
  await page.getByText(/¡Te vamos a extrañar!/).waitFor();
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.ok(await send.isDisabled());
  await submit.waitFor({ timeout: 15000 });
  assert.ok(await submit.isEnabled());
  assert.equal(await scene.innerText(), "Confirmar asistencia");
  assert.equal(mail.length, 2);
  assert.match(mail[1].html, /No asistirás/);
  await page.click("#forget");
  assert.match(await status.innerText(), /Tu respuesta sigue igual/);
  await page.goto(origin + "/?render=ray");
  const rays = page.getByRole("button", { name: "Trazado de rayos" });
  await rays.waitFor();
  const box = await rays.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 320);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "languages", {
      value: ["fr-FR", "en-GB", "es-ES"],
    });
  });
  for (const [query, expected] of [
    ["", "en"],
    ["?lang=es", "es"],
    ["?lang=unknown", "en"],
  ]) {
    await page.goto(origin + "/" + query);
    assert.equal(await language(), expected);
  }
  await scene.click();
  await page.fill("[name=name]", guest.name);
  await page.fill("[name=email]", guest.email);
  await send.click();
  await page.locator(".rsvp-link.saved").waitFor();
  assert.equal(await scene.innerText(), "RSVP saved");
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.equal(new URL(page.url()).search, "?lang=unknown");
  await scene.click();
  await page.fill("[name=name]", "Maya");
  env.EMAIL = undefined;
  await send.click();
  await page.getByText(/couldn’t send a confirmation email/).waitFor();
  assert.equal(await scene.innerText(), "RSVP now");
  assert.ok(await page.evaluate(() => scrollY > 0));
  assert.ok(await send.isDisabled());
  assert.deepEqual(errors, []);
  console.log(
    "Language selection, layouts, invitation, validation, attendance, decline, confirmation links and drafts passed",
  );
} finally {
  await browser.close();
  close();
}
