import { describe, expect, it } from "vitest";
import {
  APP_ORIGIN,
  contentSecurityPolicy,
  devServerUrl,
  isAllowedNavigation,
  isAllowedRequest,
  mainWindowOptions,
  QUICK_HEIGHT,
  QUICK_WIDTH,
  quickWindowHeight,
  quickWindowOptions,
  quickWindowPosition,
} from "./security.js";

function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp.split("; ").map((d) => {
      const [name = "", ...values] = d.split(" ");
      return [name, values];
    }),
  );
}

describe("contentSecurityPolicy", () => {
  it("allows only the app's own files in the built app", () => {
    const csp = directives(contentSecurityPolicy());
    expect(csp.get("default-src")).toEqual(["'none'"]);
    expect(csp.get("script-src")).toEqual(["'self'"]);
    expect(csp.get("style-src")).toEqual(["'self'"]);
    expect(csp.get("connect-src")).toEqual(["'self'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'none'"]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
  });

  it("never allows eval or a remote source", () => {
    for (const csp of [
      contentSecurityPolicy(),
      contentSecurityPolicy({ devServerUrl: "http://localhost:5173" }),
    ]) {
      expect(csp).not.toContain("unsafe-eval");
      expect(csp).not.toMatch(/https?:/);
      expect(csp).not.toContain("*");
    }
  });

  it("adds inline scripts and the hot-reload socket only for the dev server", () => {
    const csp = directives(contentSecurityPolicy({ devServerUrl: "http://localhost:5173" }));
    expect(csp.get("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp.get("connect-src")).toEqual(["'self'", "ws://localhost:5173"]);
    expect(contentSecurityPolicy()).not.toContain("unsafe-inline");
  });
});

describe("devServerUrl", () => {
  it("accepts a local http dev server in an unpackaged app", () => {
    expect(devServerUrl("http://localhost:5173", false)).toBe("http://localhost:5173");
    expect(devServerUrl("http://127.0.0.1:5174/", false)).toBe("http://127.0.0.1:5174");
  });

  it("is ignored in a packaged app", () => {
    expect(devServerUrl("http://localhost:5173", true)).toBeUndefined();
  });

  it("never points the app at a remote or non-http page", () => {
    for (const value of [
      "https://example.com",
      "http://example.com:5173",
      "http://localhost.example.com",
      "file:///etc/passwd",
      "not a url",
      "",
      undefined,
    ]) {
      expect(devServerUrl(value, false)).toBeUndefined();
    }
  });
});

describe("isAllowedNavigation", () => {
  it("stays within the UI's origin", () => {
    expect(isAllowedNavigation(`${APP_ORIGIN}/index.html#/projects`, APP_ORIGIN)).toBe(true);
    expect(isAllowedNavigation("https://example.com/", APP_ORIGIN)).toBe(false);
    expect(isAllowedNavigation("file:///C:/Windows/win.ini", APP_ORIGIN)).toBe(false);
    expect(isAllowedNavigation("ngz-app://other/index.html", APP_ORIGIN)).toBe(false);
    expect(isAllowedNavigation("javascript:alert(1)", APP_ORIGIN)).toBe(false);
    expect(isAllowedNavigation("::", APP_ORIGIN)).toBe(false);
  });
});

describe("isAllowedRequest", () => {
  it("allows the app's own files, data, blobs and DevTools", () => {
    expect(isAllowedRequest(`${APP_ORIGIN}/assets/index.js`, APP_ORIGIN)).toBe(true);
    expect(isAllowedRequest("data:image/png;base64,AAAA", APP_ORIGIN)).toBe(true);
    expect(isAllowedRequest(`blob:${APP_ORIGIN}/1234`, APP_ORIGIN)).toBe(true);
    expect(isAllowedRequest("devtools://devtools/bundled/inspector.html", APP_ORIGIN)).toBe(true);
  });

  it("cancels anything on the network or the disk", () => {
    expect(isAllowedRequest("https://example.com/x.js", APP_ORIGIN)).toBe(false);
    expect(isAllowedRequest("http://localhost:5173/", APP_ORIGIN)).toBe(false);
    expect(isAllowedRequest("file:///etc/passwd", APP_ORIGIN)).toBe(false);
    expect(isAllowedRequest("ws://localhost:5173/", APP_ORIGIN)).toBe(false);
    expect(isAllowedRequest("not a url", APP_ORIGIN)).toBe(false);
  });

  it("allows the dev server and its hot-reload socket in development", () => {
    const dev = "http://localhost:5173";
    expect(isAllowedRequest("http://localhost:5173/src/main.tsx", dev)).toBe(true);
    expect(isAllowedRequest("ws://localhost:5173/?token=x", dev)).toBe(true);
    expect(isAllowedRequest("ws://localhost:9999/", dev)).toBe(false);
    expect(isAllowedRequest("https://example.com/", dev)).toBe(false);
  });
});

describe("mainWindowOptions", () => {
  it("isolates the renderer from Node", () => {
    const prefs = mainWindowOptions("/app/out/preload/index.cjs").webPreferences;
    expect(prefs).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    });
    // The preload is the page's one way to the main process (it exposes only call and on).
    expect(prefs?.preload).toBe("/app/out/preload/index.cjs");
  });
});

describe("the quick-capture window", () => {
  it("is as locked down as the main window", () => {
    const quick = quickWindowOptions("/p.cjs");
    expect(quick.webPreferences).toEqual(mainWindowOptions("/p.cjs").webPreferences);
    expect(quick).toMatchObject({
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
    });
  });

  it("opens across the middle, a fifth of the way down the screen", () => {
    const area = { x: 1920, y: 0, width: 1280, height: 1000 };
    expect(quickWindowPosition(area, QUICK_WIDTH)).toEqual({ x: 1920 + 320, y: 200 });
  });

  it("follows its content's height, up to a limit", () => {
    expect(quickWindowHeight(180.2)).toBe(181);
    expect(quickWindowHeight(0)).toBe(1);
    expect(quickWindowHeight(5000)).toBe(QUICK_HEIGHT.max);
  });
});

describe("origin checks with non-web schemes", () => {
  it("never treats two different schemes as the same origin", () => {
    // Node's URL gives both of these the origin "null".
    expect(new URL("file:///x").origin).toBe(new URL(APP_ORIGIN).origin);
    expect(isAllowedNavigation("file:///x", APP_ORIGIN)).toBe(false);
    expect(isAllowedRequest("file:///x", APP_ORIGIN)).toBe(false);
    expect(isAllowedRequest("ngz-app:///index.html", APP_ORIGIN)).toBe(false);
  });
});
