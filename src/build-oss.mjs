// OSS alternatives directory generator (zero deps). Usage: node src/build-oss.mjs [--data file] [--out dir] [--today YYYY-MM-DD]
// Quality gate: incomplete items get NO page; thin ones are noindex + kept out of sitemap; archived/stale repos are excluded.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const cfg = JSON.parse(fs.readFileSync(path.join(root, "oss.config.json"), "utf8"));
// categories.json is the source of truth ({slug:{en,ko,scope}}); oss-categories.json is a generated slug->label mirror kept for tooling.
const cats = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(root, "data/categories.json"), "utf8"))).map(([k, v]) => [k, v.en]));
const all = JSON.parse(fs.readFileSync(path.resolve(root, arg("--data", cfg.dataFile)), "utf8"));
const dist = path.resolve(root, arg("--out", "dist"));
const rdOpt = (f) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), "utf8")); } catch { return {}; } };
const DISC = rdOpt("data/discontinued.json"); delete DISC._note; const NAMES = rdOpt("data/name-overrides.json"); delete NAMES._note;
const prettify = (s) => s.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const today = arg("--today", new Date().toISOString().slice(0, 10));
// baseUrl: SITE_URL env is required for deploy builds (--deploy or DEPLOY=1) and fails the build if missing/placeholder.
// Local preview (no --deploy) falls back to http://localhost:8080. Expected deploy address: https://<cloudflare-pages-project>.pages.dev
const deploy = process.argv.includes("--deploy") || process.env.DEPLOY === "1";
cfg.submitMailto = process.env.SUBMIT_MAILTO || ""; // WOO-22: env only (no value in config)
if (deploy && !cfg.submitMailto) { console.error("BUILD FAILED (deploy mode): SUBMIT_MAILTO env var is not set (contact address for /submit/)."); process.exit(1); }
if (deploy && !process.env.SITE_URL) { console.error("BUILD FAILED (deploy mode): SITE_URL env var is not set. Set SITE_URL=https://<project>.pages.dev (Cloudflare Pages project name = address)."); process.exit(1); }
const baseUrl = process.env.SITE_URL || "http://localhost:8080"; cfg.baseUrl = baseUrl;
if (deploy && (!/^https:\/\//.test(baseUrl) || /example\.(com|org|net)|localhost/i.test(baseUrl) || /example\.(com|org|net)/i.test(cfg.submitMailto || ""))) { console.error(`BUILD FAILED (deploy mode): placeholder/invalid baseUrl (${baseUrl}) or submitMailto (${cfg.submitMailto}). Use https:// SITE_URL and set SUBMIT_MAILTO.`); process.exit(1); }
const base = baseUrl.replace(/\/$/, "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n));
const PUSH_NOTE = "Last push = date of the most recent push to the default repository (GitHub pushed_at); it is not the last release. Very active = pushed within 30 days; Active ≤ 180 days; Slowing ≤ 365 days; otherwise Low activity.";
const LIC_DISCLAIMER = "License information is a summary; always read the project's license.";
// WOO-22: facts only. Sub-directory note only when a root dir (ee/ pro/ enterprise/ proprietary/) exists; setup label = file found in repo.
const subNote = (t) => `Some directories (e.g. ${t.display.subdirDir}/) use separate terms`;
const fact = (t) => t.selfHost.fileFact || null;

// ---------- quality gate
const report = { total: all.length, excluded: {}, noindex: 0, copyWarnings: [] };
// README copy detector: >= 6 consecutive identical words between summary/description and the (cleaned) README -> warn + noindex
const words = (x) => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
const COPY_N = 6;
function copyOverlap(t) {
  let rd; try { rd = fs.readFileSync(path.join(root, "data/readme", t.slug + ".txt"), "utf8"); } catch { return null; }
  const w = words(rd); if (w.length < COPY_N) return null; const grams = new Set(); for (let i = 0; i + COPY_N <= w.length; i++) grams.add(w.slice(i, i + COPY_N).join(" "));
  for (const f of ["summary", "description"]) { const x = words(t[f]); for (let i = 0; i + COPY_N <= x.length; i++) { const g = x.slice(i, i + COPY_N).join(" "); if (grams.has(g)) return { field: f, phrase: g }; } }
  return null;
}
const bump = (r) => (report.excluded[r] = (report.excluded[r] || 0) + 1);
const staleCut = new Date(today); staleCut.setFullYear(staleCut.getFullYear() - cfg.staleYears);
const seen = new Set(); const tools = []; report.discontinuedRemoved = [];
for (const t of all) {
  const miss = [];
  if (NAMES[t.slug]) t.name = NAMES[t.slug]; else if (t.name === t.slug) t.name = prettify(t.name);
  const keep = []; t.discontinuedAlternatives = [];
  for (const a of t.alternativeTo || []) { if (DISC[a.slug] || Object.values(DISC).some((d) => d.name === a.name)) { t.discontinuedAlternatives.push(a.name); report.discontinuedRemoved.push(`${t.slug}:${a.name}`); } else keep.push(a); }
  t.alternativeTo = keep;
  if (!/^[a-z0-9-]+$/.test(t.slug || "")) miss.push("slug");
  if (!t.name) miss.push("name");
  if (!t.summary || t.summary.length > 160) miss.push("summary");
  if (!Array.isArray(t.categories) || !t.categories.length || !t.categories.every((c) => cats[c])) miss.push("categories");
  if (!t.description) miss.push("description");
  if (!t.display?.licenseLine) miss.push("license");
  if (!t.repoUrl) miss.push("repoUrl");
  if (!t.github || typeof t.github.stars !== "number" || !t.github.lastCommitAt) miss.push("github");
  if (typeof t.selfHost?.supported !== "boolean") miss.push("selfHost.supported");
  if (!t.updatedAt) miss.push("updatedAt");
  if (miss.length) { bump("incomplete: " + miss[0]); (report.incomplete ||= []).push({ slug: t.slug, missing: miss }); continue; }
  if (seen.has(t.slug)) { bump("duplicate slug"); continue; }
  seen.add(t.slug);
  if (t.github.archived) { bump("archived repository"); continue; }
  if (new Date(t.github.lastCommitAt) < staleCut) { bump(`no commit in ${cfg.staleYears}+ years`); continue; }
  const cp = copyOverlap(t); if (cp) { report.copyWarnings.push({ slug: t.slug, field: cp.field, phrase: cp.phrase }); console.warn(`EXCLUDED readme-copy: ${t.slug} ${cp.field}: "${cp.phrase}"`); bump("README 6-word copy"); continue; }
  t.thin = (t.description || "").length < cfg.minDescriptionChars; // thin -> noindex, not in sitemap
  if (t.thin) report.noindex++;
  tools.push(t);
}
const byStars = (a, b) => b.github.stars - a.github.stars;
tools.sort(byStars);
const bySlug = new Map(tools.map((t) => [t.slug, t]));

// ---------- helpers
const pages = []; // sitemap-eligible paths
const write = (rel, c) => { const f = path.join(dist, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };
const an = () => { const a = cfg.analytics || {};
  if (a.provider === "cloudflare" && a.cloudflareToken) return `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${esc(a.cloudflareToken)}"}'></script>`;
  if (a.provider === "plausible" && a.plausibleDomain) return `<script defer data-domain="${esc(a.plausibleDomain)}" src="https://plausible.io/js/script.js"></script>`; return ""; };
function page(p, { title, description, body, jsonld = [], noindex = false }) {
  if (!noindex) pages.push(p);
  const ld = jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("");
  const full = title === cfg.siteName ? title : `${title} | ${cfg.siteName}`;
  write(p.replace(/^\//, "") + "index.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(full)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${base + p}">${noindex ? '<meta name="robots" content="noindex,follow">' : ""}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website"><meta property="og:url" content="${base + p}">
<link rel="stylesheet" href="/style.css">${ld}${an()}</head><body><header class="top"><div class="wrap"><a class="brand" href="/">${esc(cfg.siteName)}</a><nav><a href="/alternatives/">Alternatives</a><a href="/category/">Categories</a><a href="/submit/">Submit</a></nav></div></header>
<main class="wrap">${body}</main><footer><div class="wrap">${esc(cfg.siteName)} · Data from GitHub public API; descriptions written by our editors. Not affiliated with listed projects. ${LIC_DISCLAIMER} Not legal advice. Last updated: ${today}.<br>${PUSH_NOTE}</div></footer></body></html>`);
}
const crumbs = (trail) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: trail.map(([n, p], i) => ({ "@type": "ListItem", position: i + 1, name: n, item: base + p })) });
const famOf = (t) => t.display.licenseFamily;
const licText = (t) => `License: ${t.display.licenseLine}`;
const badges = (t) => `${famOf(t) ? `<span class="badge">${esc(famOf(t))}</span>` : ""}<span class="badge">${esc(licText(t))}</span>${t.display.subdirNote ? `<span class="badge">${subNote(t)}</span>` : ""}<span class="badge">★ ${num(t.github.stars)}</span>${fact(t) ? `<span class="badge">${fact(t)}</span>` : ""}${t.maintenance ? '<span class="badge">Maintenance mode</span>' : ""}`;
const card = (t) => `<li class="card"><h3><a href="/tools/${t.slug}/">${esc(t.name)}</a></h3><div>${t.sponsor?.isSponsor ? '<span class="badge">Sponsored</span>' : ""}${badges(t)}</div><p class="mut">${esc(t.summary)}</p></li>`;
const grid = (l) => `<ul class="grid">${l.map(card).join("")}</ul>`;

// ---------- indexes
const saas = new Map(); // slug -> {name, tools[]}
for (const t of tools) if (!t.hideFromAlternatives) for (const a of t.alternativeTo || []) { if (!a.slug) continue; if (!saas.has(a.slug)) saas.set(a.slug, { name: a.name, tools: [] }); saas.get(a.slug).tools.push(t); }
const inCat = (c) => tools.filter((t) => t.categories.includes(c));

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(path.join(root, "public/style.css"), path.join(dist, "style.css"));

// home
const altList = [...saas.entries()].filter(([, v]) => v.tools.length >= cfg.minAlternativesPerPage).sort((a, b) => b[1].tools.length - a[1].tools.length);
page("/", { title: cfg.siteName, description: cfg.tagline,
  jsonld: [{ "@context": "https://schema.org", "@type": "WebSite", name: cfg.siteName, url: base + "/" }],
  body: `<section class="hero"><h1>${esc(cfg.siteName)}</h1><p class="mut">${esc(cfg.tagline)}</p></section>
<h2>Popular alternatives</h2><p>${altList.slice(0, 30).map(([s, v]) => `<a class="badge" href="/alternatives/${s}/">${esc(v.name)} (${v.tools.length})</a>`).join(" ")}</p>
<h2>Categories</h2><p>${Object.keys(cats).filter((c) => inCat(c).length).map((c) => `<a class="badge" href="/category/${c}/">${esc(cats[c])} (${inCat(c).length})</a>`).join(" ")}</p>
<h2>Most starred</h2>${grid(tools.slice(0, 24))}` });

// tool pages
for (const t of tools) {
  const alts = t.hideFromAlternatives ? [] : (t.alternativeTo || []).filter((a) => saas.get(a.slug)?.tools.length >= cfg.minAlternativesPerPage);
  const similar = tools.filter((x) => x.slug !== t.slug && x.categories[0] === t.categories[0]).slice(0, 4);
  const g = t.github, sh = t.selfHost;
  const days = Math.round((new Date(today) - new Date(g.lastCommitAt)) / 864e5);
  const act = days <= 30 ? "Very active" : days <= 180 ? "Active" : days <= 365 ? "Slowing" : "Low activity";
  const row = (k, v) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
  page(`/tools/${t.slug}/`, { title: alts[0] ? `${t.name} — open-source ${cats[t.categories[0]]} alternative to ${alts[0].name}` : `${t.name}: ${t.selfHost.supported ? "self-hosted" : "open-source"} ${cats[t.categories[0]]}`, description: t.summary, noindex: t.thin,
    jsonld: [{ "@context": "https://schema.org", "@type": "SoftwareApplication", name: t.name, description: t.summary, applicationCategory: cats[t.categories[0]], codeRepository: t.repoUrl, url: t.display.homepage || t.repoUrl },
      crumbs([["Home", "/"], [cats[t.categories[0]], `/category/${t.categories[0]}/`], [t.name, `/tools/${t.slug}/`]])],
    body: `<h1>${esc(t.name)}</h1><p>${esc(t.summary)}</p><div>${badges(t)}</div>
<p><a class="btn" href="${esc(t.repoUrl)}" rel="nofollow noopener${t.sponsor?.isSponsor ? " sponsored" : ""}" target="_blank">GitHub repository</a> ${t.display.homepage ? `<a class="btn" href="${esc(t.display.homepage)}" rel="nofollow noopener" target="_blank">Website</a>` : ""}</p>
${t.description ? `<h2>About</h2><p>${esc(t.description)}</p>` : ""}
${alts.length || t.discontinuedAlternatives.length ? `<h2>Alternative to</h2><p>${[...alts.map((a) => `<a href="/alternatives/${a.slug}/">${esc(a.name)}</a>`), ...t.discontinuedAlternatives.map((n) => `${esc(n)} (discontinued)`)].join(", ")}</p>` : ""}
<h2>License</h2><table>${row("License", esc(t.display.licenseLine) + (t.display.licenseUrl ? ` — <a href="${esc(t.display.licenseUrl)}" rel="nofollow noopener" target="_blank">LICENSE file</a>` : ""))}${famOf(t) ? row("Type", esc(famOf(t))) : ""}${t.display.subdirNote ? row("Note", subNote(t)) : ""}</table><p class="mut">${LIC_DISCLAIMER}</p>
<h2>Activity</h2><table>${row("Stars", g.stars.toLocaleString("en-US"))}${row("Last push", `${esc(g.lastCommitAt)} (${days} days ago · ${act})`)}${(g.lastReleaseAt ? row("Last release", esc(g.lastReleaseAt)) : "")}${g.language ? row("Language", esc(g.language)) : ""}</table>
<h2>Self-hosting</h2><table>${(sh.supported === true ? row("Self-hostable", "Yes") : sh.supported === false ? row("Self-hostable", "No") : "")}${(sh.methods || []).length ? row("Methods", esc(sh.methods.join(", "))) : ""}${fact(t) ? row("Setup files", esc(fact(t))) : ""}${t.maintenance ? row("Status", "Maintenance mode") : ""}</table>
${similar.length ? `<h2>Similar tools</h2>${grid(similar)}` : ""}<p class="mut">Data updated ${esc(t.updatedAt)}. Always read the project's license in the repository.</p>` });
}

// alternatives
page("/alternatives/", { title: "Open source alternatives by SaaS", description: "Find open source, self-hostable alternatives to popular SaaS products.",
  body: `<h1>Open source alternatives</h1><ul class="grid">${altList.map(([s, v]) => `<li class="card"><h3><a href="/alternatives/${s}/">${esc(v.name)} alternatives</a></h3><p class="mut">${v.tools.length} tools</p></li>`).join("")}</ul>` });
for (const [s, v] of altList) {
  const l = v.tools.slice().sort(byStars);
  page(`/alternatives/${s}/`, { title: `Open source ${v.name} alternatives`, description: `${l.length} open source alternatives to ${v.name}, compared by license, activity and self-hosting.`,
    jsonld: [{ "@context": "https://schema.org", "@type": "ItemList", itemListElement: l.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: base + `/tools/${t.slug}/`, name: t.name })) }, crumbs([["Home", "/"], ["Alternatives", "/alternatives/"], [v.name, `/alternatives/${s}/`]])],
    body: `<h1>Open source alternatives to ${esc(v.name)}</h1><table><tr><th>Tool</th><th>License (as reported)</th><th>Stars</th><th>Last push</th><th>Self-host</th></tr>${l.map((t) => `<tr><td><a href="/tools/${t.slug}/">${esc(t.name)}</a></td><td>${esc(t.display.licenseLine)}${t.display.subdirNote ? `<br><span class="mut">${subNote(t)}</span>` : ""}</td><td>${num(t.github.stars)}</td><td>${esc(t.github.lastCommitAt)}</td><td>${fact(t) || "-"}</td></tr>`).join("")}</table>${grid(l)}` });
}

// category + self-hosted
const activeCats = Object.keys(cats).filter((c) => inCat(c).length);
const shList = (c) => inCat(c).filter((t) => t.selfHost.supported === true);
const hasSh = (c) => shList(c).length >= cfg.minAlternativesPerPage; // self-hosted page exists only above threshold (WOO-18: avoid broken links)
page("/category/", { title: "Categories", description: "Browse open source tools by category.", body: `<h1>Categories</h1><ul class="grid">${activeCats.map((c) => `<li class="card"><h3><a href="/category/${c}/">${esc(cats[c])}</a></h3><p class="mut">${inCat(c).length} tools${hasSh(c) ? ` · <a href="/self-hosted/${c}/">self-hosted</a>` : ""}</p></li>`).join("")}</ul>` });
for (const c of activeCats) {
  const l = inCat(c);
  page(`/category/${c}/`, { title: `Open source ${cats[c]} tools`, description: `${l.length} open source ${cats[c]} tools with license and activity details.`,
    jsonld: [crumbs([["Home", "/"], ["Categories", "/category/"], [cats[c], `/category/${c}/`]])], body: `<h1>Open source ${esc(cats[c])} tools</h1>${hasSh(c) ? `<p><a href="/self-hosted/${c}/">See only self-hostable ${esc(cats[c])} tools →</a></p>` : ""}${grid(l)}` });
  const sh = l.filter((t) => t.selfHost.supported === true).sort(byStars);
  if (sh.length >= cfg.minAlternativesPerPage)
    page(`/self-hosted/${c}/`, { title: `Best self-hosted ${cats[c]} software`, description: `${sh.length} self-hostable ${cats[c]} tools ranked by stars, with license and maintenance status.`,
      jsonld: [crumbs([["Home", "/"], [cats[c], `/category/${c}/`], ["Self-hosted", `/self-hosted/${c}/`]])], body: `<h1>Self-hosted ${esc(cats[c])} software</h1><p class="mut">Sorted by stars.</p>${grid(sh)}` });
}

// compare: top pairs sharing a SaaS target (then category), capped
const pairs = new Map();
const addPairs = (l) => { for (let i = 0; i < Math.min(l.length, 4); i++) for (let j = i + 1; j < Math.min(l.length, 4); j++) { const [a, b] = [l[i], l[j]].sort((x, y) => x.slug.localeCompare(y.slug)); pairs.set(`${a.slug}-vs-${b.slug}`, [a, b, l[i].github.stars + l[j].github.stars]); } };
for (const [, v] of altList) addPairs(v.tools.slice().sort(byStars));
for (const c of activeCats) addPairs(inCat(c));
const top = [...pairs.entries()].sort((a, b) => b[1][2] - a[1][2]).slice(0, cfg.maxComparePages);
for (const [slug, [a, b]] of top) {
  const r = (k, f) => `<tr><th>${k}</th><td>${f(a)}</td><td>${f(b)}</td></tr>`;
  page(`/compare/${slug}/`, { title: `${a.name} vs ${b.name}`, description: `${a.name} vs ${b.name}: license, activity and self-hosting compared. ${a.summary}`,
    jsonld: [crumbs([["Home", "/"], [`${a.name} vs ${b.name}`, `/compare/${slug}/`]])],
    body: `<h1>${esc(a.name)} vs ${esc(b.name)}</h1><table><tr><th></th><th><a href="/tools/${a.slug}/">${esc(a.name)}</a></th><th><a href="/tools/${b.slug}/">${esc(b.name)}</a></th></tr>
${r("Summary", (t) => esc(t.summary))}${r("License", (t) => esc(t.display.licenseLine) + (t.display.subdirNote ? `<br><span class="mut">${subNote(t)}</span>` : ""))}${r("Stars", (t) => num(t.github.stars))}${r("Last push", (t) => esc(t.github.lastCommitAt))}${r("Last release", (t) => esc(t.github.lastReleaseAt || "-"))}${r("Language", (t) => esc(t.github.language || "-"))}${r("Setup files", (t) => fact(t) || "-")}${r("Methods", (t) => esc((t.selfHost.methods || []).join(", ") || "-"))}</table>` });
}

page("/submit/", { title: "Submit or sponsor a listing", description: "Request a correction, a new listing, or a sponsored slot.", body: `<h1>Submit or sponsor a listing</h1><p>Sponsored listings are labelled and never change license or activity data.</p>${cfg.submitMailto ? `<p><a class="btn" href="mailto:${esc(cfg.submitMailto)}">Contact us</a></p>` : ""}` });
write("404.html", `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>404</title><link rel="stylesheet" href="/style.css"><main class="wrap"><h1>404</h1><p><a href="/">Home</a></p></main>`);
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...new Set(pages)].map((p) => `<url><loc>${base + p}</loc></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`);
const html = [...new Set(pages)].length;
report.built = { tools: tools.length, alternativePages: altList.length, categoryPages: activeCats.length, comparePages: top.length, sitemapUrls: html };
fs.writeFileSync(path.join(root, "data/build-report.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
// ---------- WOO-22: global forbidden-phrase check on dist text (build fails on any hit). Exceptions: data/forbidden-allowlist.json
{ const FORBID = [/commercial use/i, /free for commercial/i, /enterprise-grade/i, /special-case/i, /\{\{/, /example\.com/i]; if (deploy) FORBID.push(/localhost/i);
  const al = rdOpt("data/forbidden-allowlist.json"); const allow = (al.allow || []); const hits = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(html|xml|txt|js)$/.test(f.name)) { const rel = path.relative(dist, p); const txt = fs.readFileSync(p, "utf8"); for (const re of FORBID) { const m = txt.match(new RegExp(re.source, "gi")); if (m) for (const x of new Set(m.map((y) => y.toLowerCase()))) if (!allow.some((a) => (a.file === rel || a.file === "*") && a.phrase.toLowerCase() === x)) hits.push(`${rel}: "${x}"`); } } } };
  walk(dist); fs.writeFileSync(path.join(root, "data/forbidden-check.json"), JSON.stringify({ patterns: FORBID.map(String), deploy, allowlist: allow.length, hits }, null, 1));
  if (hits.length) { console.error(`BUILD FAILED: ${hits.length} forbidden phrase hit(s):\n` + hits.slice(0, 30).join("\n")); process.exit(1); }
  console.log("forbidden-phrase check: 0 hits"); }
