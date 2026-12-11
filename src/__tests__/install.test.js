import { afterEach, describe, expect, it, vi } from "vitest";
import { inAppBrowser, ownBrowser } from "@/lib/install";

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const CHROME_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/137.0.7151.79 Mobile/15E148 Safari/604.1";
const CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36";
const SAMSUNG = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
const INSTAGRAM_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 383.0.0.28.84 (iPhone15,2; iOS 18_5; en_AU; en; scale=3.00; 1179x2556; 742218012)";
const MESSENGER_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/512.0.0.50.109;FBBV/741083478;FBDV/iPhone15,2]";
const INSTAGRAM = "Mozilla/5.0 (Linux; Android 14; SM-S911B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/137.0.7151.89 Mobile Safari/537.36 Instagram 383.1.0.48.78 Android";
const ANDROID_APP = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/137.0.7151.89 Mobile Safari/537.36";
const IOS_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

const open = (userAgent, { homeScreen = false, touch = /iPhone|Android/.test(userAgent) ? 5 : 0 } = {}) => {
  const navigator = { userAgent, maxTouchPoints: touch, standalone: homeScreen };
  vi.stubGlobal("navigator", navigator);
  vi.stubGlobal("window", { navigator, matchMedia: () => ({ matches: homeScreen }) });
};

afterEach(() => vi.unstubAllGlobals());

describe("inAppBrowser", () => {
  it("knows another app's browser", () => {
    for (const ua of [INSTAGRAM_IOS, MESSENGER_IOS, INSTAGRAM, ANDROID_APP, IOS_APP]) {
      open(ua);
      expect(inAppBrowser(), ua).toBe(true);
    }
  });

  it("isn't fooled by a real browser", () => {
    for (const ua of [SAFARI, CHROME_IOS, CHROME, SAMSUNG, MAC]) {
      open(ua);
      expect(inAppBrowser(), ua).toBe(false);
    }
  });

  it("isn't fooled by M.A.T.H, which an iPhone describes just like another app's", () => {
    open(IOS_APP, { homeScreen: true });
    expect(inAppBrowser()).toBe(false);
  });

  it("isn't fooled by an iPad, which says it's a Mac", () => {
    open(MAC, { touch: 5 });
    expect(inAppBrowser()).toBe(false);
  });

  it("names the browser to use instead", () => {
    open(INSTAGRAM_IOS);
    expect(ownBrowser()).toBe("Safari");
    open(INSTAGRAM);
    expect(ownBrowser()).toBe("Chrome");
  });
});
