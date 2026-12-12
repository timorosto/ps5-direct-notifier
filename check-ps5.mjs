import { chromium } from "playwright";

const NTFY_TOPIC = process.env.NTFY_TOPIC;
const TEST_ALERT = process.env.TEST_ALERT === "true";

const CONSOLE_NAME = "PS5 Pro Console (2 TB)";
const PRO_URL = "https://direct.playstation.com/en-us/buy-consoles/playstation5-pro-console";

// Stay active for 5.5 minutes per GitHub run, checking every 20 seconds
const RUN_DURATION_MS = 5.5 * 60 * 1000;
const CHECK_INTERVAL_MS = 20 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function sendAlert(title, message, priority = "max") {
  const res = await fetch(`https://ntfy.sh/${NTFY_TOPIC}`, {
    method: "POST",
    headers: {
      Title: title,
      Priority: priority,
      Tags: "rotating_light,video_game,fire",
      Click: PRO_URL,
    },
    body: message,
  });

  if (!res.ok) {
    throw new Error(`ntfy failed with status ${res.status}`);
  }
}

async function sendSpamBurst() {
  for (let i = 1; i <= 6; i++) {
    await sendAlert(
      `PS5 PRO IN STOCK! (${i}/6)`,
      `PS5 Pro is LIVE on PlayStation Direct right now! Tap to buy!`,
      "max"
    );
    if (i < 6) await sleep(2000);
  }
}

async function checkOnce(page, isFirstLoad) {
  if (isFirstLoad) {
    await page.goto(PRO_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
  } else {
    await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
  }

  await page.waitForTimeout(3500);

  const pageTitle = await page.title();
  const bodyText = await page.locator("body").innerText();

  if (
    pageTitle.includes("Access Denied") ||
    bodyText.includes("Access Denied") ||
    !bodyText.includes("PlayStation")
  ) {
    console.log(`[BLOCKED] ${CONSOLE_NAME} | Title: "${pageTitle}"`);
    return false;
  }

  const isUnavailable = /currently unavailable|out of stock/i.test(bodyText);
  const addButton = page
    .locator('button:has-text("Add"), a:has-text("Add to Cart")')
    .first();
  const hasAddButton =
    (await addButton.count()) > 0 && (await addButton.isVisible());

  if (!isUnavailable && hasAddButton) {
    console.log(`[IN STOCK] ${CONSOLE_NAME} | Title: "${pageTitle}"`);
    await sendSpamBurst();
    return true;
  }

  console.log(`[OUT OF STOCK] ${CONSOLE_NAME} | Checked at ${new Date().toLocaleTimeString()}`);
  return false;
}

async function run() {
  if (!NTFY_TOPIC) {
    throw new Error("Missing NTFY_TOPIC secret in GitHub repository settings.");
  }

  if (TEST_ALERT) {
    await sendAlert(
      "TEST: PS5 Pro 20s Monitor Live",
      "Your 24/7 PS5 Pro monitor is working. Real drops will spam 6 max-priority alerts!",
      "high"
    );
  }

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
      "--disable-dev-shm-usage",
    ],
  });

  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36",
    viewport: { width: 1366, height: 768 },
    locale: "en-US",
    timezoneId: "America/Los_Angeles",
  });

  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });

  const page = await context.newPage();

  // If manual test mode, do 1 quick check and exit immediately
  if (TEST_ALERT) {
    await checkOnce(page, true);
    await browser.close();
    return;
  }

  // Otherwise loop every 20 seconds for 5.5 minutes until the next GitHub cron starts
  const endTime = Date.now() + RUN_DURATION_MS;
  let first = true;

  while (Date.now() < endTime) {
    try {
      const foundStock = await checkOnce(page, first);
      first = false;
      if (foundStock) break;
    } catch (err) {
      console.error(`[ERROR] ${err.message}`);
      first = true;
    }

    if (Date.now() + CHECK_INTERVAL_MS < endTime) {
      await sleep(CHECK_INTERVAL_MS);
    } else {
      break;
    }
  }

  await browser.close();
}

run();
