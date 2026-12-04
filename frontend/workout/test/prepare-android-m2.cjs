const { chromium } = require("playwright");
const fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto("http://127.0.0.1:5173/");
    await page.getByLabel("Mã phiên thử nghiệm").fill("dev-alice-token");
    await page.getByRole("button", { name: "Dùng phiên", exact: true }).click();
    await page
      .getByRole("button", { name: "+ Ghi buổi đã tập", exact: true })
      .click();
    const name = "Web nháp cho Android · " + Date.now();
    await page.getByLabel("Tên buổi · không bắt buộc").fill(name);
    await page.getByLabel("Ngày tập", { exact: true }).fill("2021-03-05");
    await page.getByLabel("Tổng thời lượng (phút)").fill("");
    await page
      .getByRole("button", { name: "+ Thêm bài tập", exact: true })
      .click();
    await page.getByRole("button", { name: /^Squat/ }).click();
    await page
      .getByRole("button", { name: "Lưu nháp lên hệ thống", exact: true })
      .click();
    await page
      .getByText("Đã lưu nháp lên hệ thống.", { exact: false })
      .waitFor();
    const response = await fetch(
      "http://127.0.0.1:3000/api/v1/workout-drafts",
      { headers: { Authorization: "Bearer dev-alice-token" } },
    );
    const draft = (await response.json()).data.find((d) => d.name === name);
    if (!draft) throw Error("Draft not found");
    fs.mkdirSync("test-results", { recursive: true });
    fs.writeFileSync("test-results/m2-handoff.json", JSON.stringify(draft));
    console.log(JSON.stringify({ result: "PASS", draft }));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
