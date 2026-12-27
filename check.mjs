import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
try {
  const page = await browser.newPage();
  page.on("pageerror", console.error);
  for (const width of [1320, 390, 768, 320]) {
    await page.setViewportSize({ width, height: 870 });
    await page.goto("http://localhost:8792");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "/tmp/theo" + width + ".png",
      fullPage: true,
    });
    console.log(width, await page.evaluate(() => document.body.scrollWidth));
  }
  await page.fill("[name=name]", "Test");
  await page.fill("[name=email]", "Test@example.org");
  for (const value of ["yes", "no"]) {
    await page.check("[value=" + value + "]");
    const response = page.waitForResponse((r) => r.url().includes("/api/rsvp"));
    const phone = value === "yes" ? "+1 (415) 555-0100" : "";
    await page.fill("[name=phone]", phone);
    await page.click("form [type=submit]");
    const result = await response;
    assert.equal(result.request().postDataJSON().phone, phone);
    assert.equal(result.status(), 200);
    console.log(await result.text());
    await page.reload();
    assert.equal(await page.inputValue("[name=phone]"), phone);
    assert.equal(await page.inputValue("[name=name]"), "Test");
    assert.equal(await page.isChecked("[value=" + value + "]"), true);
    assert.equal(await page.isHidden("#counts"), value === "no");
  }
  await page.click("#forget");
  await page.reload();
  assert.equal(await page.inputValue("[name=email]"), "");
} finally {
  await browser.close();
}
