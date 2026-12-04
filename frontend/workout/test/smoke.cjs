// Requires local backend + Vite dev server; creates clearly named DEVELOPMENT data.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const page = await browser.newPage({
    viewport: { width: 1024, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const stamp = Date.now(),
    name = "Web → Android · " + stamp;
  const api = async (path, options = {}) => {
    const r = await fetch("http://127.0.0.1:3000/api/v1" + path, {
      ...options,
      headers: { Authorization: "Bearer dev-alice-token", ...options.headers },
    });
    return { status: r.status, data: await r.json() };
  };
  try {
    await page.goto("http://127.0.0.1:5173/");
    await page.getByLabel("Mã phiên thử nghiệm").fill("dev-alice-token");
    await page.getByRole("button", { name: "Dùng phiên", exact: true }).click();
    await page
      .getByRole("button", { name: "+ Ghi buổi đã tập", exact: true })
      .click();
    await page.getByLabel("Tên buổi · không bắt buộc").fill(name);
    await page.getByLabel("Ngày tập", { exact: true }).fill("2020-01-02");
    await page
      .getByRole("button", { name: "Xem tổng kết →", exact: true })
      .click();
    await page.getByRole("alert").waitFor();
    await page
      .getByRole("button", { name: "+ Thêm bài tập", exact: true })
      .click();
    await page.getByRole("button", { name: /^Squat/ }).click();
    await page.getByLabel("Số lần", { exact: true }).fill("10");
    await page
      .getByRole("button", { name: "+ Thêm hiệp", exact: true })
      .click();
    await page.getByLabel("Số lần", { exact: true }).nth(1).fill("8");
    await page
      .getByRole("button", { name: "+ Thêm bài tập", exact: true })
      .click();
    await page.getByRole("button", { name: /^Plank/ }).click();
    await page.getByLabel("Thời lượng (giây)", { exact: true }).fill("30");
    for (const width of [320, 736, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
        "form overflow at " + width,
      );
    }
    await page
      .getByRole("button", { name: "Xem tổng kết →", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Xác nhận lưu", exact: true })
      .click();
    await page.waitForURL(/#\/workouts\//);
    const id = decodeURIComponent(new URL(page.url()).hash.split("/").at(-1));
    await page.getByRole("heading", { name, exact: true }).waitFor();
    const saved = await api("/workouts/" + id);
    assert.equal(saved.status, 200);
    assert.deepEqual(
      saved.data.data.items[0].sets.map((s) => s.confirmedReps),
      [10, 8],
    );
    assert.equal(saved.data.data.items[1].sets[0].recordedDurationSeconds, 30);
    assert.equal(
      (
        await api("/workouts/" + id, {
          headers: { Authorization: "Bearer dev-bob-token" },
        })
      ).status,
      404,
    );
    await page.reload();
    await page.getByRole("heading", { name, exact: true }).waitFor();
    // Simulate a committed POST whose response never reaches the UI.
    await page.getByRole("button", { name: "← Nhật ký", exact: true }).click();
    await page
      .getByRole("button", { name: "+ Ghi buổi đã tập", exact: true })
      .click();
    await page
      .getByLabel("Tên buổi · không bắt buộc")
      .fill("Retry smoke · " + stamp);
    await page.getByLabel("Ngày tập", { exact: true }).fill("2020-01-03");
    await page
      .getByRole("button", { name: "+ Thêm bài tập", exact: true })
      .click();
    await page.getByRole("button", { name: /^Đi bộ/ }).click();
    await page
      .getByLabel("Thời lượng hoạt động (giây)", { exact: true })
      .fill("600");
    await page
      .getByRole("button", { name: "Xem tổng kết →", exact: true })
      .click();
    let committedId;
    await page.route(
      "**/api/v1/workouts",
      async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        const response = await route.fetch();
        committedId = (await response.json()).data.id;
        await route.abort("failed");
      },
      { times: 1 },
    );
    await page
      .getByRole("button", { name: "Xác nhận lưu", exact: true })
      .click();
    await page.getByRole("alert").waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Chỉnh nội dung", exact: true })
        .isDisabled(),
      true,
    );
    await page
      .getByRole("button", { name: "Thử lại đúng lần gửi", exact: true })
      .click();
    await page.waitForURL(/#\/workouts\//);
    assert.equal(
      decodeURIComponent(new URL(page.url()).hash.split("/").at(-1)),
      committedId,
    );
    assert.equal(
      (await api("/workouts/" + committedId)).data.data.items[0].sets.length,
      0,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        result: "PASS",
        webWorkoutName: name,
        webWorkoutId: id,
        retryWorkoutId: committedId,
        widths: [320, 736, 1024],
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
