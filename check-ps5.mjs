import { chromium } from "playwright";

const NTFY_TOPIC = process.env.NTFY_TOPIC;
const TEST_ALERT = process.env.TEST_ALERT === "true";

const CONSOLE_NAME = "PS5 Pro Console (2 TB)";
const PRO_URL = "https://direct.playstation.com/en-us/buy-consoles/playstation5-pro-console";

async function sendAlert(title, message) {
  const res = await fetch(`https://ntfy.sh/${NTFY_TOPIC}`, {
    method: "POST",
    headers: {
      Title: title,
      Priority: "urgent",
      Tags: "rotating_light,video_game",
      Click: PRO_URL,
    },
    body: message,
  });

  if (!res.ok) {
    throw new Error(`ntfy failed with status ${res.status}`);
  }
}

async function run() {
  if (!NTFY_TOPIC) {
    throw new Error("Missing NTFY_TOPIC secret in GitHub repository settings.");
  }

  if (TEST_ALERT) {
    console.log("Sending PS5 Pro test alert to ntfy...");
    await sendAlert(
      "TEST: PS5 Pro Monitor Live",
      "Your 24/7 PS5 Pro monitor is working. Tap to open the PS5 Pro page."
    );
    console.log("Test alert delivered!");
  }

  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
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

  try {
    await page.goto(PRO_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(4000);

    const pageTitle = await page.title();
    const bodyText = await page.locator("body").innerText();

    if (
      pageTitle.includes("Access Denied") ||
      bodyText.includes("Access Denied") ||
      !bodyText.includes("PlayStation")
    ) {
      console.log(`[BLOCKED] ${CONSOLE_NAME} | Title: "${pageTitle}"`);
      await browser.close();
      return;
    }

    const isUnavailable = /currently unavailable|out of stock/i.test(bodyText);
    const addButton = page
      .locator('button:has-text("Add"), a:has-text("Add to Cart")')
      .first();
    const hasAddButton =
      (await addButton.count()) > 0 && (await addButton.isVisible());

    if (!isUnavailable && hasAddButton) {
      console.log(`[IN STOCK] ${CONSOLE_NAME} | Title: "${pageTitle}"`);
      await sendAlert(
        `IN STOCK: ${CONSOLE_NAME}`,
        `${CONSOLE_NAME} is live on PlayStation Direct! Tap to buy now.`
      );
    } else {
      console.log(`[OUT OF STOCK] ${CONSOLE_NAME} | Loaded: "${pageTitle}"`);
    }
  } catch (err) {
    console.error(`[ERROR] ${CONSOLE_NAME}: ${err.message}`);
  }

  await browser.close();
}

run();
