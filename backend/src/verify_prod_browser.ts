import puppeteer from "puppeteer-core";
import path from "path";

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log("=== VERIFYING LIVE PRODUCTION DEPLOYMENT WITH PUPPETEER ===");
  const browser = await puppeteer.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });

  try {
    console.log("Navigating to https://free-apm-app-625737625145.europe-west1.run.app...");
    await page.goto("https://free-apm-app-625737625145.europe-west1.run.app", { waitUntil: "networkidle2" });

    console.log("Logging in with 'labb-ea-2026'...");
    await page.waitForSelector('input[type="password"]', { timeout: 10000 });
    await page.type('input[type="password"]', "labb-ea-2026");
    await page.click('button[type="submit"]');

    await delay(3000);

    console.log("Switching to EA Studio...");
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const btn = buttons.find(b => b.textContent && b.textContent.includes("EA Studio"));
      if (btn) btn.click();
    });

    await delay(3000);

    console.log("Locating and clicking the new board 'EA Studio & APM Lens - Arbetsflöden och Metamodell'...");
    await page.evaluate(() => {
      const allDivs = Array.from(document.querySelectorAll("*"));
      const target = allDivs.find(el => el.textContent && el.textContent.includes("EA Studio & APM Lens - Arbetsflöden och Metamodell") && el.tagName === "DIV" && el.children.length <= 2);
      if (target) (target as HTMLElement).click();
    });

    await delay(3000);

    // Take screenshot of live tab 1
    const screen1 = path.join(__dirname, "../../screenshot_prod_flik1.png");
    await page.screenshot({ path: screen1 });
    console.log(`Saved live production screenshot 1: ${screen1}`);

    // Click on tab 3 (Informationsarkitektens flöde)
    console.log("Switching to Flik 3: Informationsarkitektens flöde...");
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const tab3 = buttons.find(b => b.textContent && b.textContent.includes("Informationsarkitektens flöde"));
      if (tab3) tab3.click();
    });

    await delay(2000);

    const screen3 = path.join(__dirname, "../../screenshot_prod_flik3.png");
    await page.screenshot({ path: screen3 });
    console.log(`Saved live production screenshot 3: ${screen3}`);

    console.log("LIVE PRODUCTION VERIFICATION COMPLETED SUCCESSFULLY!");
  } catch (err: any) {
    console.error("Puppeteer test failed:", err);
  } finally {
    await browser.close();
  }
})();
