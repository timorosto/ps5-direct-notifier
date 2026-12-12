import { chromium } from "playwright";

const NTFY_TOPIC = process.env.NTFY_TOPIC;
const TEST_ALERT = process.env.TEST_ALERT === "true";

const CONSOLES = [
  {
    name: "PS5 Disc Console (1 TB)",
    url: "https://direct.playstation.com/en-us/buy-consoles/playstation5-console-1-tb",
  },
  {
    name: "PS5 Digital Edition (825 GB)",
    url: "https://direct.playstation.com/en-us/buy-consoles/playstation5-digital-edition-console-825-gb",
  },
  {
    name: "PS5 Pro Console (2 TB)",
    url: "https://direct.playstation.com/en-us/buy-consoles/playstation5-pro-console",
  },
];

async function sendAlert(title, message, clickUrl) {
  const res = await fetch(`https://ntfy.sh/${NTFY_TOPIC}`, {
    method: "POST",
    headers: {
      Title: title,
      Priority: "urgent",
      Tags: "rotating_light,video_game",
      Click: clickUrl,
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
    console.log("Sending test alert to ntfy...");
    await sendAlert(
      "TEST: PS5 Monitor Working",
      "Your 24/7 PlayStation Direct monitor is live. Tap to test opening PS Direct.",
      CONSOLES[0].url
    );
    console.log("Test alert delivered!");
  }

  // Launch Chromium with stealth flags so Akamai does not flag webdriver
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

  for (const item of CONSOLES) {
    try {
      await page.goto(item.url, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(5000); // Wait for client-side stock buttons to hydrate

      const pageTitle = await page.title();
      const bodyText = await page.locator("body").innerText();

      // 1. Verify we loaded the real PlayStation page and not an Akamai block
      if (
        pageTitle.includes("Access Denied") ||
        bodyText.includes("Access Denied") ||
        !bodyText.includes("PlayStation")
      ) {
        console.log(`[BLOCKED] ${item.name} | Title: "${pageTitle}"`);
        continue;
      }

      // 2. Two-way stock check: no unavailable text AND a visible Add button
      const isUnavailable = /currently unavailable|out of stock/i.test(bodyText);
      const addButton = page
        .locator('button:has-text("Add"), a:has-text("Add to Cart")')
        .first();
      const hasAddButton =
        (await addButton.count()) > 0 && (await addButton.isVisible());

      if (!isUnavailable && hasAddButton) {
        console.log(`[IN STOCK] ${item.name} | Title: "${pageTitle}"`);
        await sendAlert(
          `IN STOCK: ${item.name}`,
          `${item.name} is available right now on PlayStation Direct! Tap to buy.`,
          item.url
        );
      } else {
        console.log(`[OUT OF STOCK] ${item.name} | Loaded: "${pageTitle}"`);
      }
    } catch (err) {
      console.error(`[ERROR] ${item.name}: ${err.message}`);
    }
  }

  await browser.close();
}

run();
