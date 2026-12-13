import type { Page } from "playwright";

const CONSENT_BUTTON_SELECTORS = [
  "#didomi-notice-agree-button",
  "#didomi-notice-disagree-button",
  ".didomi-continue-without-agreeing",
  "#onetrust-accept-btn-handler",
  "#onetrust-reject-all-handler",
  ".qc-cmp2-summary-buttons button[mode='primary']",
  ".qc-cmp2-summary-buttons button",
  "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll",
  "#CybotCookiebotDialogBodyButtonAccept",
  "#axeptio_btn_acceptAll",
  "#axeptio_btn_dismiss",
  "button[title='Yes, I am happy']",
  "button[title='Accept all']",
  "button[title='Tout accepter']",
  "button[title='Accepter et fermer']",
  "button.sp_choice_type_11",
  "[data-testid='GDPR-accept']",
  "[data-testid='accept-all']",
  "[data-testid='cookie-accept']",
  "button[id*='accept' i]",
  "button[class*='accept-all' i]",
  "button[class*='consent-accept' i]",
];

const CONSENT_TEXT_PATTERNS = [
  "^tout accepter$",
  "^accepter\\s*(et\\s*fermer|et\\s*continuer|tous\\s*les\\s*cookies)?$",
  "^j['’]accepte$",
  "^continuer sans accepter$",
  "^tout refuser$",
  "^accepter & fermer$",
  "^accept all(\\s*cookies)?$",
  "^accept(\\s*and\\s*close|\\s*&\\s*continue)?$",
  "^i agree$",
  "^agree\\s*(&|and)\\s*close$",
  "^yes, i['’]?m happy$",
  "^got it$",
  "^allow all$",
  "^reject all$",
];

const CLEANUP_CSS = `
  #didomi-host,
  #didomi-popup,
  .didomi-popup-container,
  .didomi-popup-backdrop,
  #onetrust-consent-sdk,
  #onetrust-banner-sdk,
  .onetrust-pc-dark-filter,
  #qc-cmp2-container,
  .qc-cmp2-container,
  #CybotCookiebotDialog,
  #CybotCookiebotDialogBodyUnderlay,
  #axeptio_overlay,
  .axeptio_mount,
  [id^="sp_message_container"],
  [id*="cookie-banner" i],
  [id*="cookiebanner" i],
  [id*="cookie-consent" i],
  [id*="cookieconsent" i],
  [id*="gdpr-banner" i],
  [id*="appconsent" i],
  [class*="cookie-banner" i],
  [class*="cookie-consent" i],
  [class*="cookie-notice" i],
  [class*="consent-banner" i],
  [class*="gdpr-modal" i],
  [class*="newsletter-modal" i],
  [class*="paywall-banner" i],
  [class*="sticky-footer" i],
  [class*="breaking-news-bar" i],
  iframe[title*="consent" i],
  iframe[title*="SP Consent" i],
  iframe[src*="consent" i],
  iframe[src*="didomi" i],
  iframe[src*="privacy-mgmt" i] {
    display: none !important;
    visibility: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }

  html, body {
    overflow: auto !important;
    overflow-y: auto !important;
    position: static !important;
    filter: none !important;
  }
`;

const FAST_CLICK_CONSENT_SCRIPT = `(function ({ selectors, patterns }) {
  for (const sel of selectors) {
    try {
      const el = document.querySelector(sel);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width >= 16 && rect.height >= 12) {
          el.click();
          return true;
        }
      }
    } catch {}
  }

  const regexes = patterns.map((p) => new RegExp(p, "i"));
  const candidates = document.querySelectorAll(
    "button, a[role='button'], [role='button'], input[type='button'], input[type='submit']"
  );
  for (const el of candidates) {
    const text = (el.innerText || el.textContent || "").trim();
    if (!text || text.length > 42) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 16) continue;
    if (regexes.some((rx) => rx.test(text))) {
      el.click();
      return true;
    }
  }
  return false;
})`;

const FAST_HIDE_OVERLAYS_SCRIPT = `(function () {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const allElements = document.querySelectorAll("body *");

  for (const el of allElements) {
    const style = window.getComputedStyle(el);
    const pos = style.position;
    if (pos !== "fixed" && pos !== "sticky") continue;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    const z = parseInt(style.zIndex || "0", 10);
    const tag = el.tagName.toLowerCase();
    const idClass = (el.id + " " + (typeof el.className === "string" ? el.className : "")).toLowerCase();

    const looksLikeModalOrConsent =
      el.getAttribute("role") === "dialog" ||
      el.getAttribute("aria-modal") === "true" ||
      /cookie|consent|didomi|onetrust|gdpr|cmp|paywall|newsletter|subscribe|promo|banner|toast|popup|modal|interstitial|overlay/i.test(idClass);

    const coversMostOfViewport =
      rect.width >= vw * 0.75 && rect.height >= vh * 0.45 && z >= 10;

    const isStickyChrome =
      (tag === "header" ||
        tag === "nav" ||
        tag === "footer" ||
        /header|navbar|topbar|sticky|dock|player/i.test(idClass)) &&
      (rect.top <= 40 || rect.bottom >= vh - 80) &&
      rect.height < vh * 0.45;

    if (looksLikeModalOrConsent || coversMostOfViewport) {
      el.style.setProperty("display", "none", "important");
    } else if (isStickyChrome) {
      el.style.setProperty("position", "static", "important");
    }
  }

  document.documentElement.style.setProperty("overflow", "auto", "important");
  document.body.style.setProperty("overflow", "auto", "important");
  document.body.style.setProperty("filter", "none", "important");
})`;

/**
 * Fast, single-pass cookie banner & modal cleaner across the main frame
 * and embedded CMP iframes (~50ms total instead of multiple serial locator waits).
 */
export async function cleanPopupsAndOverlays(page: Page): Promise<void> {
  const payload = JSON.stringify({
    selectors: CONSENT_BUTTON_SELECTORS,
    patterns: CONSENT_TEXT_PATTERNS,
  });

  // 1. Run one fast JS pass per frame in parallel
  const clickResults = await Promise.all(
    page.frames().map((frame) =>
      frame
        .evaluate(`${FAST_CLICK_CONSENT_SCRIPT}(${payload})`)
        .catch(() => false)
    )
  );

  if (clickResults.some(Boolean)) {
    await page.waitForTimeout(160);
  }

  // 2. Inject defensive CSS + hide fixed/sticky overlays in parallel
  await Promise.all([
    page.addStyleTag({ content: CLEANUP_CSS }).catch(() => {}),
    page.evaluate(`${FAST_HIDE_OVERLAYS_SCRIPT}()`).catch(() => {}),
  ]);
}
