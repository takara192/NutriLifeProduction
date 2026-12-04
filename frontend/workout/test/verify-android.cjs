const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");

(async () => {
  const response = await fetch("http://127.0.0.1:3000/api/v1/workouts", {
    headers: { Authorization: "Bearer dev-alice-token" },
  });
  const history = (await response.json()).data.items;
  const workout = history.find((w) => w.name.startsWith("Android → Web · "));
  assert.ok(workout, "Run the Android emulator flow test first.");
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1024, height: 900 },
    });
    await page.addInitScript(() =>
      sessionStorage.setItem("nutrimate-dev-token", "dev-alice-token"),
    );
    await page.goto("http://127.0.0.1:5173/#/workouts/" + workout.id);
    await page
      .getByRole("heading", { name: workout.name, exact: true })
      .waitFor();
    const rows = await page.locator(".result-row").allTextContents();
    assert.ok(rows.some((r) => r.includes("10 lần")));
    assert.ok(rows.some((r) => r.includes("8 lần")));
    fs.mkdirSync("test-results", { recursive: true });
    await page.screenshot({
      path: "test-results/web-android-record.png",
      fullPage: true,
    });
    // A corrupt GET must be rejected entirely, then a fresh GET can recover it.
    await page.route(
      "**/api/v1/workouts/" + workout.id,
      async (route) => {
        const original = await route.fetch();
        const broken = await original.json();
        broken.data.items[0].sets.pop();
        await route.fulfill({ response: original, json: broken });
      },
      { times: 1 },
    );
    await page.reload();
    await page.getByRole("alert").waitFor();
    assert.equal(
      await page
        .getByRole("heading", { name: workout.name, exact: true })
        .count(),
      0,
    );
    await page
      .getByRole("button", { name: "Tải lại chi tiết", exact: true })
      .click();
    await page
      .getByRole("heading", { name: workout.name, exact: true })
      .waitFor();
    // Switching the account removes the previous owner's detail and gets 404.
    await page.locator(".dev-session summary").click();
    await page.getByLabel("Mã phiên thử nghiệm").fill("dev-bob-token");
    await page.getByRole("button", { name: "Dùng phiên", exact: true }).click();
    await page.getByRole("alert").waitFor();
    assert.equal(
      await page
        .getByRole("heading", { name: workout.name, exact: true })
        .count(),
      0,
    );
    console.log(
      JSON.stringify({
        result: "PASS",
        androidWorkoutId: workout.id,
        androidWorkoutName: workout.name,
        checked: [
          "Android → web",
          "incomplete response rejected",
          "account isolation",
        ],
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
