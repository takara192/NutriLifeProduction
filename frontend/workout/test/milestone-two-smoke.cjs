const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const stamp = Date.now(),
  prefix = "M2 smoke " + stamp;
async function api(path, { method = "GET", body, key, revision } = {}) {
  const r = await fetch("http://127.0.0.1:3000/api/v1" + path, {
    method,
    headers: {
      Authorization: "Bearer dev-alice-token",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
      ...(revision !== undefined ? { "If-Match": '"' + revision + '"' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json()) };
}
async function signIn(page) {
  page.on("dialog", (d) => d.accept());
  await page.goto("http://127.0.0.1:5173/");
  await page.getByLabel("Mã phiên thử nghiệm").fill("dev-alice-token");
  await page.getByRole("button", { name: "Dùng phiên", exact: true }).click();
  await page
    .getByRole("button", { name: "+ Ghi buổi đã tập", exact: true })
    .waitFor();
}
async function openDraft(page, name) {
  await page.getByRole("button", { name: "Bản nháp", exact: true }).click();
  await page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .getByRole("button", { name: "Mở bản nháp", exact: true })
    .click();
  await page.getByLabel("Tên buổi · không bắt buộc").waitFor();
}
(async () => {
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const context = await browser.newContext(),
    other = await browser.newContext();
  const page = await context.newPage(),
    page2 = await other.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page2.on("pageerror", (e) => errors.push(e.message));
  try {
    const baseline = (
      await api("/reports/workouts/weekly?weekStart=2021-03-01")
    ).data.workoutCount;
    const sessions = [];
    for (let i = 0; i < 3; i++) {
      const saved = await api("/workouts", {
        method: "POST",
        key: randomUUID(),
        body: {
          name: prefix + " session " + i,
          startedAt: `2021-03-0${i + 1}T18:00:00+07:00`,
          recordedDurationSeconds: 1800,
          items: [
            {
              exerciseTypeId: "squat",
              sets: [{ confirmedReps: 10 }, { confirmedReps: 8 }],
            },
          ],
        },
      });
      assert.equal(saved.status, 201);
      sessions.push(saved.data);
    }
    await signIn(page);
    await page
      .getByRole("button", { name: "+ Ghi buổi đã tập", exact: true })
      .click();
    await page.getByLabel("Tên buổi · không bắt buộc").fill(prefix + " draft");
    await page.getByLabel("Ngày tập", { exact: true }).fill("2021-03-04");
    await page.getByLabel("Tổng thời lượng (phút)").fill("");
    await page
      .getByRole("button", { name: "+ Thêm bài tập", exact: true })
      .click();
    await page.getByRole("button", { name: /^Squat/ }).click();
    await page.reload();
    await page
      .getByRole("button", { name: "Khôi phục nội dung", exact: true })
      .click();
    assert.equal(
      await page.getByLabel("Tên buổi · không bắt buộc").inputValue(),
      prefix + " draft",
    );
    assert.equal(
      await page.getByLabel("Số lần", { exact: true }).inputValue(),
      "",
    );
    await page
      .getByRole("button", { name: "Lưu nháp lên hệ thống", exact: true })
      .click();
    await page
      .getByText("Đã lưu nháp lên hệ thống.", { exact: false })
      .waitFor();
    assert.equal(
      (await api("/reports/workouts/weekly?weekStart=2021-03-01")).data
        .workoutCount,
      baseline + 3,
    );
    await signIn(page2);
    await openDraft(page2, prefix + " draft");
    await page2.getByLabel("Tổng thời lượng (phút)").fill("30");
    await page2.getByLabel("Số lần", { exact: true }).fill("10");
    await page2
      .getByRole("button", { name: "Lưu nháp lên hệ thống", exact: true })
      .click();
    await page2
      .getByText("Đã lưu nháp lên hệ thống.", { exact: false })
      .waitFor();
    await page.getByLabel("Tổng thời lượng (phút)").fill("30");
    await page.getByLabel("Số lần", { exact: true }).fill("8");
    await page
      .getByRole("button", { name: "Lưu nháp lên hệ thống", exact: true })
      .click();
    await page.getByRole("alert").waitFor();
    await page
      .getByRole("button", { name: "Xem bản mới trên hệ thống", exact: true })
      .click();
    await page
      .getByText("Bản nháp hệ thống · phiên bản 2", { exact: true })
      .waitFor();
    assert.equal(
      await page.getByLabel("Số lần", { exact: true }).inputValue(),
      "10",
    );
    await page2
      .getByRole("button", { name: "Xem tổng kết →", exact: true })
      .click();
    await page2
      .getByRole("button", { name: "Xác nhận lưu", exact: true })
      .click();
    await page2.waitForURL(/#\/workouts\//);
    await page2
      .getByRole("heading", { name: prefix + " draft", exact: true })
      .waitFor();
    assert.equal(
      (await api("/reports/workouts/weekly?weekStart=2021-03-01")).data
        .workoutCount,
      baseline + 4,
    );
    await page2
      .getByRole("button", { name: "Xóa buổi tập", exact: true })
      .click();
    await page2
      .getByRole("heading", { name: "Nhật ký vận động", exact: true })
      .waitFor();
    assert.equal(
      (await api("/reports/workouts/weekly?weekStart=2021-03-01")).data
        .workoutCount,
      baseline + 3,
    );
    // Edit a completed record; lose response, reload and retry the same durable operation.
    const target = sessions[0];
    await page2.goto("http://127.0.0.1:5173/#/workouts/" + target.id);
    await page2
      .getByRole("button", { name: "Sửa buổi tập", exact: true })
      .click();
    await page2.getByLabel("Số lần", { exact: true }).first().fill("12");
    await page2
      .getByRole("button", { name: "Xem tổng kết →", exact: true })
      .click();
    await page2.route(
      "**/api/v1/workouts/" + target.id,
      async (route) => {
        if (route.request().method() !== "PUT") return route.continue();
        await route.fetch();
        await route.abort("failed");
      },
      { times: 1 },
    );
    await page2
      .getByRole("button", { name: "Xác nhận lưu", exact: true })
      .click();
    await page2.getByRole("alert").waitFor();
    await page2.reload();
    await page2
      .getByRole("button", { name: "Khôi phục nội dung", exact: true })
      .click();
    await page2
      .getByRole("button", { name: "Thử lại đúng lần gửi", exact: true })
      .click();
    await page2
      .getByRole("button", { name: "Sửa buổi tập", exact: true })
      .waitFor();
    const updated = (await api("/workouts/" + target.id)).data;
    assert.equal(updated.revision, 2);
    assert.equal(updated.items[0].sets[0].confirmedReps, 12);
    assert.equal(updated.items[0].sets[0].id, target.items[0].sets[0].id);
    // Deletion can also be retried after an application restart without resurrecting data.
    await page2.route(
      "**/api/v1/workouts/" + target.id,
      async (route) => {
        if (route.request().method() !== "DELETE") return route.continue();
        await route.fetch();
        await route.abort("failed");
      },
      { times: 1 },
    );
    await page2
      .getByRole("button", { name: "Xóa buổi tập", exact: true })
      .click();
    await page2.getByRole("alert").waitFor();
    await page2.reload();
    await page2
      .getByRole("button", { name: "Khôi phục nội dung", exact: true })
      .click();
    await page2
      .getByRole("button", { name: "Thử lại thao tác đang chờ", exact: true })
      .click();
    await page2
      .getByRole("heading", { name: "Nhật ký vận động", exact: true })
      .waitFor();
    assert.equal(
      (await api("/reports/workouts/weekly?weekStart=2021-03-01")).data
        .workoutCount,
      baseline + 2,
    );
    await page2
      .getByRole("button", { name: "Tiến độ tuần", exact: true })
      .click();
    await page2.getByLabel("Chọn ngày trong tuần").fill("2021-03-03");
    await page2
      .getByRole("heading", { name: "Tuần từ 2021-03-01", exact: true })
      .waitFor();
    assert.equal(
      await page2.locator(".stats strong").first().innerText(),
      String(baseline + 2),
    );
    await page2
      .getByRole("button", { name: "Xem các buổi ngày này", exact: true })
      .first()
      .click();
    await page2
      .getByRole("heading", { name: "Nhật ký vận động", exact: true })
      .waitFor();
    await page2
      .getByRole("button", { name: new RegExp(prefix + " session 1") })
      .waitFor();
    for (const width of [320, 736, 1024]) {
      await page2.setViewportSize({ width, height: 900 });
      assert.ok(
        await page2.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "overflow at " + width,
      );
    }
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        result: "PASS",
        baseline,
        weekCountAfterDeletion: baseline + 2,
        prefix,
        remainingWorkoutId: sessions[1].id,
        checked: [
          "local restore",
          "server draft",
          "conflict",
          "completion",
          "durable edit/delete retry",
          "weekly drill-down",
        ],
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
