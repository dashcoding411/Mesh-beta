import { afterEach, describe as group, expect, it, vi } from "vitest";
import worker, { describe as describePage, injectMeta, plain } from "../../cloudflare/edge/src/worker.js";

const page = '<!doctype html><html><head><meta charset="utf-8"><title>Mesh</title><meta name="description" content="generic">'
  + '<meta property="og:title" content="generic"><meta name="twitter:card" content="summary"><link rel="canonical" href="https://joinmesh.social/"></head>'
  + '<body><div id="root"></div></body></html>';

group("edge worker", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses a gathering's poster as its link picture, and Mesh's own without one", async () => {
    const env = { FIREBASE_PROJECT: "p", SITE: "https://joinmesh.social" };
    const answer = (fields) => vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ fields })));
    const base = { title: { stringValue: "Sunday run" }, privacy: { stringValue: "public" }, startsAt: { timestampValue: "2026-12-06T21:00:00Z" } };
    answer({ ...base, posterUrl: { stringValue: "https://mesh-media.meshadmin9.workers.dev/p/u1/abc.webp" } });
    expect((await describePage(env, "gatherings", "g1")).image).toBe("https://mesh-media.meshadmin9.workers.dev/p/u1/abc.webp");
    answer({ ...base, posterUrl: { stringValue: "mesh-media:abcdefghijklmnopqrst" } });
    expect((await describePage(env, "gatherings", "g1")).image).toBe("https://joinmesh.social/og/media/abcdefghijklmnopqrst");
    answer(base);
    expect((await describePage(env, "gatherings", "g1")).image).toBe("https://joinmesh.social/og-image.png");
    answer({ ...base, privacy: { stringValue: "private" }, posterUrl: { stringValue: "https://x/y.webp" } });
    expect(await describePage(env, "gatherings", "g1")).toBe(null);
  });

  it("turns Firestore REST values into plain ones", () => {
    expect(plain({ mapValue: { fields: { a: { stringValue: "x" }, n: { integerValue: "3" }, l: { arrayValue: { values: [{ stringValue: "y" }] } } } } }))
      .toEqual({ a: "x", n: 3, l: ["y"] });
  });

  it("replaces the generic head with the page's own, escaped", () => {
    const out = injectMeta(page, { title: 'Floods <b>"close"</b> roads', description: "Rain", image: "https://joinmesh.social/og.png", url: "https://joinmesh.social/p/1" }, "https://joinmesh.social");
    expect(out).toContain("<title>Floods &lt;b&gt;&quot;close&quot;&lt;/b&gt; roads · Mesh</title>");
    expect(out.match(/<title>/g)).toHaveLength(1);
    expect(out).not.toContain('content="generic"');
    expect(out).toContain('<meta property="og:image" content="https://joinmesh.social/og.png">');
    expect(out).toContain('<link rel="canonical" href="https://joinmesh.social/p/1">');
    expect(out).not.toContain("ld+json");
  });

  it("adds article data and readable text for news", () => {
    const out = injectMeta(page, {
      title: "Council votes", description: "The vote", image: "https://x/y.png", url: "https://joinmesh.social/news/a", byline: "@sam",
      article: { headline: "Council votes", datePublished: "2026-10-01T00:00:00Z", dateModified: "2026-10-01T00:00:00Z", authors: ["sam"], body: ["First </script> para"], label: "opinion" },
    }, "https://joinmesh.social");
    expect(out).toContain('"@type":"OpinionNewsArticle"');
    expect(out).not.toMatch(/<\/script> para/);
    expect(out).toMatch(/<noscript><article><h1>Council votes<\/h1>[\s\S]*<\/article><\/noscript><\/body>/);
  });
  it("keeps $& and $' in titles as plain text", () => {
    const page = "<html><head><title>Mesh</title></head><body></body></html>";
    const out = injectMeta(page, { title: "Price $& $' $1", description: "d", image: "https://joinmesh.social/og.png", url: "https://joinmesh.social/p/1" }, "https://joinmesh.social");
    expect(out).toContain("<title>Price $&amp; $&#39; $1 · Mesh</title>");
    expect(out.match(/<head>/g)).toHaveLength(1);
  });
  it("sends anyone who typed www to the same page without it", async () => {
    const at = (path) => worker.fetch(new Request(`https://www.joinmesh.social${path}`), { SITE: "https://joinmesh.social" }, {});
    for (const path of ["/", "/rolls/abc123?invite=1", "/__/auth/handler"]) {
      const res = await at(path);
      expect(res.status).toBe(301);
      expect(res.headers.get("location")).toBe(`https://joinmesh.social${path}`);
    }
  });

  it("sends Mesh's own Google answer on to /login, fragment and all", async () => {
    const res = await worker.fetch(new Request("https://joinmesh.social/__/auth/handler"), {}, {});
    const html = await res.text();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(html).toContain('location.replace("/login" + location.hash)');
  });
});
