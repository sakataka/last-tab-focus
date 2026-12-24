#!/usr/bin/env bun
// Single source for every translated text: i18n/<locale>.json.
//   bun scripts/i18n.ts build            regenerate _locales, STORE_DESCRIPTION.md and docs/
//   bun scripts/i18n.ts check            validate translations and generated files (exit 1 on error)
//   bun scripts/i18n.ts mark <locale...>  record that these locales match the current English source
//   bun scripts/i18n.ts package          build dist/last-tab-focus-<version>.zip and verify its contents
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { spawnSync } from "node:child_process";

const root = join(import.meta.dir, "..");
const SITE = "https://sakataka.github.io/last-tab-focus/";
const STORE_URL = "https://chromewebstore.google.com/detail/last-tab-focus/ajcopfjanohkekmmpcjncmoicfgfebag";
const REPO_URL = "https://github.com/sakataka/last-tab-focus";
const URLS: Record<string, string> = {
  issuesUrl: `${REPO_URL}/issues`,
  bugReportUrl: `${REPO_URL}/issues/new?template=bug_report.yml`,
  mailUrl: "mailto:sakataka@gmail.com",
};
const NAME_MAX = 75; // manifest "name"
const DESCRIPTION_MAX = 132; // manifest "description"
const STORE_DESCRIPTION_MAX = 16000; // Chrome Web Store dashboard field limit
const BRAND = "Last Tab Focus";

// Locales Chrome supports (developer.chrome.com/docs/extensions/reference/api/i18n), with the
// HTML language tag and site path used for each. Order here is the order on the site and in docs.
const SUPPORTED: Record<string, { lang: string; path: string; dir?: "rtl" }> = {
  en: { lang: "en", path: "" },
  ja: { lang: "ja", path: "ja" },
  zh_CN: { lang: "zh-CN", path: "zh-cn" },
  zh_TW: { lang: "zh-TW", path: "zh-tw" },
  ko: { lang: "ko", path: "ko" },
  ru: { lang: "ru", path: "ru" },
  uk: { lang: "uk", path: "uk" },
  it: { lang: "it", path: "it" },
  ro: { lang: "ro", path: "ro" },
  de: { lang: "de", path: "de" },
  fr: { lang: "fr", path: "fr" },
  es: { lang: "es", path: "es" },
  es_419: { lang: "es-419", path: "es-419" },
  pt_BR: { lang: "pt-BR", path: "pt-br" },
  pt_PT: { lang: "pt-PT", path: "pt-pt" },
  nl: { lang: "nl", path: "nl" },
  pl: { lang: "pl", path: "pl" },
  cs: { lang: "cs", path: "cs" },
  sk: { lang: "sk", path: "sk" },
  hu: { lang: "hu", path: "hu" },
  bg: { lang: "bg", path: "bg" },
  hr: { lang: "hr", path: "hr" },
  sr: { lang: "sr", path: "sr" },
  sl: { lang: "sl", path: "sl" },
  el: { lang: "el", path: "el" },
  tr: { lang: "tr", path: "tr" },
  sv: { lang: "sv", path: "sv" },
  da: { lang: "da", path: "da" },
  no: { lang: "nb", path: "no" },
  fi: { lang: "fi", path: "fi" },
  et: { lang: "et", path: "et" },
  lv: { lang: "lv", path: "lv" },
  lt: { lang: "lt", path: "lt" },
  vi: { lang: "vi", path: "vi" },
  id: { lang: "id", path: "id" },
  ms: { lang: "ms", path: "ms" },
  fil: { lang: "fil", path: "fil" },
  th: { lang: "th", path: "th" },
  hi: { lang: "hi", path: "hi" },
  bn: { lang: "bn", path: "bn" },
  ar: { lang: "ar", path: "ar", dir: "rtl" },
  he: { lang: "he", path: "he", dir: "rtl" },
  fa: { lang: "fa", path: "fa", dir: "rtl" },
};
// Strings that may legitimately equal the English text.
const SAME_AS_ENGLISH_OK = new Set(["site.stripHeading", "site.historyHeading"]);

type Faq = { q: string; a: string };
type Locale = {
  locale: string;
  nativeName: string;
  extensionName: string;
  extensionDescription: string;
  options: { groupLabel: string; groupDetails: string; groupError: string };
  storeDescription: string[];
  site: Record<string, string | string[] | Faq[]>;
  source?: Record<string, string>;
};

const errors: string[] = [];
const warnings: string[] = [];
const fail = (msg: string) => errors.push(msg);

function loadLocales(): Locale[] {
  const files = readdirSync(join(root, "i18n")).filter((f) => f.endsWith(".json"));
  const list: Locale[] = [];
  for (const file of files) {
    try {
      const data = JSON.parse(readFileSync(join(root, "i18n", file), "utf8")) as Locale;
      if (data.locale !== file.replace(/\.json$/, "")) fail(`i18n/${file}: "locale" must be "${file.replace(/\.json$/, "")}"`);
      if (!SUPPORTED[data.locale]) fail(`i18n/${file}: "${data.locale}" is not a Chrome-supported locale listed in scripts/i18n.ts`);
      list.push(data);
    } catch (e) {
      fail(`i18n/${file}: invalid JSON (${(e as Error).message})`);
    }
  }
  const order = Object.keys(SUPPORTED);
  return list.sort((a, b) => order.indexOf(a.locale) - order.indexOf(b.locale));
}

const sourceHash = (en: Locale, part: string) => {
  const value = part === "messages" ? [en.extensionName, en.extensionDescription, en.options] : part === "store" ? en.storeDescription : en.site;
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);
};
const PARTS = ["messages", "store", "site"];

const siteUrl = (l: Locale) => SITE + (SUPPORTED[l.locale].path ? `${SUPPORTED[l.locale].path}/` : "");
const fill = (text: string, extra: Record<string, string> = {}) =>
  text.replace(/\{(\w+)\}/g, (m, k) => extra[k] ?? URLS[k] ?? m);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- generators ----------
function messagesJson(l: Locale) {
  return JSON.stringify({
    extensionName: { message: l.extensionName, description: "Extension name shown in Chrome and the Chrome Web Store." },
    extensionDescription: { message: l.extensionDescription, description: "Short extension description shown in Chrome and the Chrome Web Store." },
    ...Object.fromEntries(Object.entries(l.options).map(([key, message]) => [key, { message }])),
  }, null, 2) + "\n";
}

function storeText(l: Locale) {
  return fill(l.storeDescription.join("\n\n"), { siteUrl: siteUrl(l) });
}

function storeMarkdown(locales: Locale[]) {
  let out = "# Chrome Web Store Descriptions\n\n";
  out += "Generated from `i18n/<locale>.json` by `bun scripts/i18n.ts build`. Do not edit by hand.\n\n";
  out += "The name and short description come from `_locales` in the uploaded package. Paste only the body of each section into the detailed description of the matching language in the Chrome Web Store dashboard.\n\n";
  out += "| Locale | Language | Name | Short description |\n| --- | --- | --- | --- |\n";
  for (const l of locales) out += `| \`${l.locale}\` | ${l.nativeName} | ${l.extensionName} | ${l.extensionDescription} |\n`;
  for (const l of locales) out += `\n## ${l.locale}\n\n${storeText(l)}\n`;
  return out;
}

function sitePage(l: Locale, locales: Locale[]) {
  const s = l.site as Record<string, any>;
  const cfg = SUPPORTED[l.locale];
  const up = cfg.path ? "../" : "";
  const t = (k: string) => fill(s[k] as string);
  const a = (k: string) => esc(s[k] as string);
  const alternates = locales.map((o) => `  <link rel="alternate" hreflang="${SUPPORTED[o.locale].lang}" href="${siteUrl(o)}">`).join("\n");
  const languageLinks = locales.map((o) =>
    o.locale === l.locale
      ? `<a lang="${SUPPORTED[o.locale].lang}" aria-current="page">${o.nativeName}</a>`
      : `<a lang="${SUPPORTED[o.locale].lang}" hreflang="${SUPPORTED[o.locale].lang}" href="${up}${SUPPORTED[o.locale].path ? SUPPORTED[o.locale].path + "/" : "./"}">${o.nativeName}</a>`,
  ).join("");
  const ld = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: BRAND,
    description: s.ldDescription,
    url: siteUrl(l),
    inLanguage: cfg.lang,
    downloadUrl: STORE_URL,
    sameAs: [REPO_URL],
    applicationCategory: "BrowserApplication",
    operatingSystem: "Chrome",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  }, null, 2).replace(/</g, "\\u003c").split("\n").map((line) => "  " + line).join("\n");
  const faq = (s.faq as Faq[]).map((f) => `      <details><summary>${f.q}</summary><p>${fill(f.a)}</p></details>`).join("\n");
  const steps = (s.shot1Steps as string[]).map((x) => `<li>${x}</li>`).join("");
  return `<!doctype html>
<html lang="${cfg.lang}"${cfg.dir ? ` dir="${cfg.dir}"` : ""}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
${l.locale === "en" ? '  <meta name="google-site-verification" content="eDigV4e7evfOm6rNh4Z5PfO3NCrdTIRyY7MWZicaCXo">\n' : ""}  <title>${a("title")}</title>
  <meta name="description" content="${a("metaDescription")}">
  <link rel="canonical" href="${siteUrl(l)}">
${alternates}
  <link rel="alternate" hreflang="x-default" href="${SITE}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${a("ogTitle")}">
  <meta property="og:description" content="${a("ogDescription")}">
  <meta property="og:url" content="${siteUrl(l)}">
  <meta property="og:image" content="${SITE}assets/store-promo-440x280.png">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="${up}assets/icon128.png">
  <link rel="stylesheet" href="${up}styles.css">
  <script type="application/ld+json">
${ld}
  </script>
</head>
<body>
  <a class="skip-link" href="#main">${t("skipLink")}</a>
  <header class="site-header">
    <a class="brand" href="./"><img src="${up}assets/icon128.png" width="36" height="36" alt=""><span>${BRAND}</span></a>
    <a class="language-link" href="#languages">${t("languagesLink")}</a>
  </header>
  <main id="main">
    <section class="intro">
      <div>
        <h1>${t("h1")}</h1>
        <p class="lede">${t("lede")}</p>
        <div class="actions">
          <a class="button primary" href="${STORE_URL}">${t("installButton")}</a>
          <a class="button" href="${REPO_URL}">${t("sourceButton")}</a>
        </div>
      </div>
      <figure class="intro-visual">
        <img src="${up}assets/store-screenshot-1-basic-1280x800.png" width="1280" height="800" alt="${a("introAlt")}">
      </figure>
    </section>

    <section class="section" aria-labelledby="problem-title">
      <div class="section-heading">
        <h2 id="problem-title">${t("problemTitle")}</h2>
        <p>${t("problemText")}</p>
      </div>
      <div class="comparison">
        <article class="card"><p class="label">${t("stripLabel")}</p><h3 dir="ltr">${t("stripHeading")}</h3><p>${t("stripText")}</p></article>
        <article class="card"><p class="label">${t("historyLabel")}</p><h3>${t("historyHeading")}</h3><p>${t("historyText")}</p></article>
      </div>
    </section>

    <section class="section" aria-labelledby="how-title">
      <div class="section-heading"><h2 id="how-title">${t("howTitle")}</h2><p>${t("howText")}</p></div>
      <div class="screenshot-list">
        <article class="screenshot-card"><img src="${up}assets/store-screenshot-1-basic-1280x800.png" width="1280" height="800" alt="${a("shot1Alt")}"><div class="screenshot-copy"><h3>${t("shot1Title")}</h3><ol class="steps">${steps}</ol></div></article>
        <article class="screenshot-card"><img src="${up}assets/store-screenshot-2-history-not-neighbor-1280x800.png" width="1280" height="800" alt="${a("shot2Alt")}"><div class="screenshot-copy"><h3>${t("shot2Title")}</h3><p>${t("shot2Text")}</p></div></article>
        <article class="screenshot-card"><img src="${up}assets/store-screenshot-3-sequence-1280x800.png" width="1280" height="800" alt="${a("shot3Alt")}"><div class="screenshot-copy"><h3>${t("shot3Title")}</h3><p>${t("shot3Text")}</p></div></article>
      </div>
    </section>

    <section class="section" aria-labelledby="scope-title">
      <div class="section-heading"><h2 id="scope-title">${t("scopeTitle")}</h2><p>${t("scopeText")}</p></div>
      <div class="feature-grid">
        <article class="card"><h3>${t("sameWindowTitle")}</h3><p>${t("sameWindowText")}</p></article>
        <article class="card"><h3>${t("groupTitle")}</h3><p>${t("groupText")}</p></article>
      </div>
    </section>

    <section class="section" aria-labelledby="privacy-title">
      <div class="section-heading"><h2 id="privacy-title">${t("privacyTitle")}</h2><p>${t("privacyText")}</p></div>
      <div class="privacy-grid">
        <article class="card"><h3>${t("noAnalyticsTitle")}</h3><p>${t("noAnalyticsText")}</p></article>
        <article class="card"><h3>${t("noExternalTitle")}</h3><p>${t("noExternalText")}</p></article>
        <article class="card"><h3>${t("noSendTitle")}</h3><p>${t("noSendText")}</p></article>
      </div>
    </section>

    <section class="section" aria-labelledby="faq-title">
      <div class="section-heading"><h2 id="faq-title">${t("faqTitle")}</h2></div>
${faq}
    </section>
  </main>
  <footer>
    <span>${t("footerText")}</span>
    <nav aria-label="${a("footerNavLabel")}"><a href="${REPO_URL}/blob/main/PRIVACY.md">${t("privacyPolicy")}</a><a href="${REPO_URL}">GitHub</a><a href="${STORE_URL}">Chrome Web Store</a></nav>
    <nav id="languages" class="languages" aria-label="${a("languagesNavLabel")}">${languageLinks}</nav>
  </footer>
</body>
</html>
`;
}

function sitemap(locales: Locale[], lastmod: string) {
  const alts = locales.map((o) => `    <xhtml:link rel="alternate" hreflang="${SUPPORTED[o.locale].lang}" href="${siteUrl(o)}" />`).join("\n");
  const urls = locales.map((l) => `  <url>
    <loc>${siteUrl(l)}</loc>
    <lastmod>${lastmod}</lastmod>
${alts}
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}" />
  </url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`;
}

function outputs(locales: Locale[], lastmod: string) {
  const files = new Map<string, string>();
  for (const l of locales) {
    files.set(`_locales/${l.locale}/messages.json`, messagesJson(l));
    const path = SUPPORTED[l.locale].path;
    files.set(path ? `docs/${path}/index.html` : "docs/index.html", sitePage(l, locales));
  }
  files.set("STORE_DESCRIPTION.md", storeMarkdown(locales));
  files.set("docs/sitemap.xml", sitemap(locales, lastmod));
  return files;
}

const currentLastmod = () => {
  const m = existsSync(join(root, "docs/sitemap.xml")) && readFileSync(join(root, "docs/sitemap.xml"), "utf8").match(/<lastmod>([^<]+)</);
  return m ? m[1] : new Date().toISOString().slice(0, 10);
};

// ---------- validation ----------
const tokens = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join(",");
const tags = (s: string) => [...s.matchAll(/<\/?([a-z]+)/g)].map((m) => m[0]).sort().join(",");
const len = (s: string) => [...s].length;

function compare(path: string, en: unknown, value: unknown, locale: string) {
  if (Array.isArray(en)) {
    if (!Array.isArray(value)) return fail(`${locale}: ${path} must be an array`);
    if (path !== "storeDescription" && value.length !== en.length) fail(`${locale}: ${path} has ${value.length} items, English has ${en.length}`);
    if (path === "storeDescription") {
      const joined = value.join("\n\n");
      for (const k of ["{siteUrl}", "{issuesUrl}"]) if (!joined.includes(k)) fail(`${locale}: storeDescription must contain ${k}`);
      value.forEach((v, i) => compare(`${path}[${i}]`, "", v, locale));
      return;
    }
    en.forEach((e, i) => compare(`${path}[${i}]`, e, value[i], locale));
    return;
  }
  if (en && typeof en === "object") {
    if (!value || typeof value !== "object") return fail(`${locale}: ${path} must be an object`);
    const ek = Object.keys(en), vk = Object.keys(value);
    for (const k of ek) if (!vk.includes(k)) fail(`${locale}: missing key ${path}.${k}`);
    for (const k of vk) if (!ek.includes(k)) fail(`${locale}: unknown key ${path}.${k}`);
    for (const k of ek) if (k in (value as object)) compare(`${path}.${k}`, (en as any)[k], (value as any)[k], locale);
    return;
  }
  if (typeof value !== "string") return fail(`${locale}: ${path} must be a string`);
  if (!value.trim()) return fail(`${locale}: ${path} is empty`);
  if (value !== value.trim()) fail(`${locale}: ${path} has leading or trailing whitespace`);
  if (typeof en === "string" && en) {
    if (tokens(en) !== tokens(value)) fail(`${locale}: ${path} placeholders ${tokens(value) || "(none)"} differ from English ${tokens(en) || "(none)"}`);
    if (tags(en) !== tags(value)) fail(`${locale}: ${path} HTML tags differ from English`);
    if (locale !== "en" && value === en && !SAME_AS_ENGLISH_OK.has(path)) fail(`${locale}: ${path} is identical to English (untranslated?)`);
  } else if (/[<>]/.test(value)) {
    fail(`${locale}: ${path} must be plain text`);
  }
}

function checkGeneratedHtml(file: string, html: string, locale: string) {
  const cfg = SUPPORTED[locale];
  const want = `<html lang="${cfg.lang}"${cfg.dir ? ` dir="${cfg.dir}"` : ""}>`;
  if (!html.includes(want)) fail(`${file}: expected ${want}`);
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    const url = m[1];
    if (url.startsWith("#")) {
      if (!html.includes(`id="${url.slice(1)}"`)) fail(`${file}: broken fragment link ${url}`);
      continue;
    }
    if (url.startsWith("mailto:") || url.startsWith(REPO_URL) || url.startsWith(STORE_URL)) continue;
    let target: string;
    if (url.startsWith(SITE)) target = "docs/" + url.slice(SITE.length);
    else if (/^[a-z]+:/i.test(url)) { fail(`${file}: unexpected external link ${url}`); continue; }
    else target = posix.normalize(posix.join(posix.dirname(file), url));
    if (target.endsWith("/")) target += "index.html";
    if (!existsSync(join(root, target)) && !generatedPaths.has(target)) fail(`${file}: broken link ${url}`);
  }
}
let generatedPaths = new Set<string>();

function check() {
  const locales = loadLocales();
  const en = locales.find((l) => l.locale === "en");
  if (!en) { fail("i18n/en.json is required"); return finish(); }
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  if (manifest.default_locale !== "en") fail("manifest.json: default_locale must be en");
  if (manifest.name !== "__MSG_extensionName__" || manifest.description !== "__MSG_extensionDescription__") fail("manifest.json: name/description must use __MSG_ keys");
  const nativeNames = new Set<string>();

  for (const l of locales) {
    compare("site", en.site, l.site, l.locale);
    compare("options", en.options, l.options, l.locale);
    compare("storeDescription", en.storeDescription, l.storeDescription, l.locale);
    for (const k of ["nativeName", "extensionName", "extensionDescription"] as const) compare(k, l.locale === "en" ? "" : (en as any)[k], l[k], l.locale);
    if (nativeNames.has(l.nativeName)) fail(`${l.locale}: duplicate nativeName`);
    nativeNames.add(l.nativeName);
    if (len(l.extensionName) > NAME_MAX) fail(`${l.locale}: extensionName is ${len(l.extensionName)} characters (max ${NAME_MAX})`);
    if (!l.extensionName.startsWith(BRAND)) fail(`${l.locale}: extensionName must start with "${BRAND}"`);
    if (len(l.extensionDescription) > DESCRIPTION_MAX) fail(`${l.locale}: extensionDescription is ${len(l.extensionDescription)} characters (max ${DESCRIPTION_MAX})`);
    const store = storeText(l);
    if (len(store) > STORE_DESCRIPTION_MAX) fail(`${l.locale}: store description is ${len(store)} characters (max ${STORE_DESCRIPTION_MAX})`);
    if (!store.includes(BRAND)) fail(`${l.locale}: store description must mention "${BRAND}"`);
    if (l.locale !== "en") {
      if (!l.source) fail(`${l.locale}: missing "source" hashes; run bun scripts/i18n.ts mark ${l.locale} after translating`);
      else for (const p of PARTS) if (l.source[p] !== sourceHash(en, p)) warnings.push(`${l.locale}: ${p} was translated from an older English text`);
    } else if (l.source) fail(`en: must not have "source"`);
  }

  // _locales folders must match i18n files exactly.
  const folders = readdirSync(join(root, "_locales"));
  for (const f of folders) if (!locales.some((l) => l.locale === f)) fail(`_locales/${f} has no i18n/${f}.json`);

  const files = outputs(locales, currentLastmod());
  generatedPaths = new Set(files.keys());
  for (const [file, content] of files) {
    const path = join(root, file);
    if (!existsSync(path) || readFileSync(path, "utf8") !== content) fail(`${file} is out of date; run bun scripts/i18n.ts build`);
    if (file.endsWith("messages.json")) JSON.parse(content);
    if (file.endsWith(".html")) checkGeneratedHtml(file, content, locales.find((l) => (SUPPORTED[l.locale].path ? `docs/${SUPPORTED[l.locale].path}/index.html` : "docs/index.html") === file)!.locale);
  }
  const docsDirs = readdirSync(join(root, "docs"), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "assets").map((d) => d.name);
  for (const d of docsDirs) if (!locales.some((l) => SUPPORTED[l.locale].path === d)) fail(`docs/${d}/ has no matching locale`);

  // RTL: the stylesheet must use logical directions so Arabic/Hebrew pages mirror correctly.
  const css = readFileSync(join(root, "docs/styles.css"), "utf8");
  const physical = css.match(/\b(?:padding|margin|border)-(?:left|right)\b|(?<![-\w])(?:left|right)\s*:|text-align:\s*(?:left|right)/g);
  if (physical) fail(`docs/styles.css uses physical directions (${[...new Set(physical)].join(", ")}); use logical properties for RTL`);
  return finish(locales.length);
}

function finish(count?: number) {
  for (const w of warnings) console.warn(`warning: ${w}`);
  for (const e of errors) console.error(`error: ${e}`);
  if (errors.length) { console.error(`\n${errors.length} error(s)`); process.exit(1); }
  if (count !== undefined) console.log(`i18n check passed: ${count} locales${warnings.length ? `, ${warnings.length} warning(s)` : ""}`);
}

function build() {
  const locales = loadLocales();
  if (errors.length) return finish();
  const today = new Date().toISOString().slice(0, 10);
  const prev = outputs(locales, currentLastmod());
  const changedSite = [...prev].some(([f, c]) => f.startsWith("docs/") && f.endsWith(".html") && (!existsSync(join(root, f)) || readFileSync(join(root, f), "utf8") !== c));
  const files = outputs(locales, changedSite ? today : currentLastmod());
  for (const dir of readdirSync(join(root, "_locales"))) if (!files.has(`_locales/${dir}/messages.json`)) rmSync(join(root, "_locales", dir), { recursive: true });
  for (const [file, content] of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  console.log(`generated ${files.size} files for ${locales.length} locales`);
}

function mark(codes: string[]) {
  const locales = loadLocales();
  const en = locales.find((l) => l.locale === "en")!;
  for (const code of codes) {
    const file = join(root, "i18n", `${code}.json`);
    const data = JSON.parse(readFileSync(file, "utf8"));
    data.source = Object.fromEntries(PARTS.map((p) => [p, sourceHash(en, p)]));
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  }
  console.log(`marked ${codes.join(", ")} as up to date with English`);
}

function pack() {
  check();
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  const zip = `dist/last-tab-focus-${manifest.version}.zip`;
  mkdirSync(join(root, "dist"), { recursive: true });
  rmSync(join(root, zip), { force: true });
  const files = ["manifest.json", "background.js", "history.mjs", "options.html", "options.js"];
  const include = [...files, "icons", "_locales"];
  const r = spawnSync("zip", ["-r", "-X", "-q", zip, ...include, "-x", "*.DS_Store"], { cwd: root, stdio: "inherit" });
  if (r.status !== 0) throw new Error("zip failed");
  const listed = spawnSync("unzip", ["-Z1", zip], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  const locales = loadLocales();
  for (const l of locales) if (!listed.includes(`_locales/${l.locale}/messages.json`)) fail(`${zip} is missing _locales/${l.locale}/messages.json`);
  for (const f of [...files, "icons/icon16.png", "icons/icon48.png", "icons/icon128.png"]) if (!listed.includes(f)) fail(`${zip} is missing ${f}`);
  for (const f of listed) if (!include.some((p) => f === p || f.startsWith(p + "/"))) fail(`${zip} contains unexpected ${f}`);
  finish();
  const size = readFileSync(join(root, zip)).length;
  console.log(`${zip}: ${listed.length} entries, ${size} bytes, ${locales.length} locales`);
  const helper = `dist/store-listing-${manifest.version}.html`;
  writeFileSync(join(root, helper), storeHelper(locales, manifest.version));
  console.log(`${helper}: copy helper for the dashboard's detailed descriptions`);
}

// Japanese language names, to match the dashboard's language menu when it is shown in Japanese.
const JA_NAMES: Record<string, string> = {
  en: "英語", ja: "日本語", zh_CN: "中国語（簡体）", zh_TW: "中国語（繁体）", ko: "韓国語", ru: "ロシア語", uk: "ウクライナ語",
  it: "イタリア語", ro: "ルーマニア語", de: "ドイツ語", fr: "フランス語", es: "スペイン語", es_419: "スペイン語（ラテンアメリカ）",
  pt_BR: "ポルトガル語（ブラジル）", pt_PT: "ポルトガル語（ポルトガル）", nl: "オランダ語", pl: "ポーランド語", cs: "チェコ語",
  sk: "スロバキア語", hu: "ハンガリー語", bg: "ブルガリア語", hr: "クロアチア語", sr: "セルビア語", sl: "スロベニア語",
  el: "ギリシャ語", tr: "トルコ語", sv: "スウェーデン語", da: "デンマーク語", no: "ノルウェー語", fi: "フィンランド語",
  et: "エストニア語", lv: "ラトビア語", lt: "リトアニア語", vi: "ベトナム語", id: "インドネシア語", ms: "マレー語",
  fil: "フィリピン語", th: "タイ語", hi: "ヒンディー語", bn: "ベンガル語", ar: "アラビア語", he: "ヘブライ語", fa: "ペルシャ語",
};

function storeHelper(locales: Locale[], version: string) {
  const cards = locales.map((l) => {
    const cfg = SUPPORTED[l.locale];
    return `<section id="${l.locale}">
  <h2><label><input type="checkbox" data-done="${l.locale}"> ${JA_NAMES[l.locale] ?? l.locale} <code>${l.locale}</code> <span lang="${cfg.lang}">${esc(l.nativeName)}</span></label></h2>
  <p class="meta" lang="${cfg.lang}"${cfg.dir ? ` dir="${cfg.dir}"` : ""}>${esc(l.extensionName)}<br>${esc(l.extensionDescription)}</p>
  <button type="button" data-copy="${l.locale}">詳細説明をコピー</button> <span class="count">${len(storeText(l))}文字</span>
  <textarea id="text-${l.locale}" readonly rows="8" lang="${cfg.lang}"${cfg.dir ? ` dir="${cfg.dir}"` : ""}>${esc(storeText(l))}</textarea>
</section>`;
  }).join("\n");
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Last Tab Focus ${version} ストア掲載文</title>
<style>
  :root { color-scheme: light dark; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
  body { max-width: 880px; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  nav { display: flex; flex-wrap: wrap; gap: .3rem .8rem; margin-bottom: 1.5rem; }
  nav a.done { text-decoration: line-through; opacity: .5; }
  section { border-top: 1px solid #8884; padding: 1rem 0; }
  h2 { font-size: 1.05rem; margin: 0 0 .4rem; }
  .meta { color: #888; font-size: .9rem; margin: 0 0 .5rem; }
  textarea { width: 100%; margin-top: .5rem; font: inherit; font-size: .85rem; }
  button { font: inherit; padding: .3rem .8rem; }
  .count { color: #888; font-size: .85rem; }
</style>
</head>
<body>
<h1>Last Tab Focus ${version}：詳細説明のコピー用</h1>
<p>ダッシュボードの「ストアの掲載情報」で言語を切り替え、同じ言語の「コピー」を押して詳細説明に貼り付けます。名前と短い説明はパッケージから読まれるので、貼る必要はありません。チェックはこのブラウザに保存されます。</p>
<nav>${locales.map((l) => `<a href="#${l.locale}" data-nav="${l.locale}">${JA_NAMES[l.locale] ?? l.locale}</a>`).join("")}</nav>
${cards}
<script>
  const key = "ltf-store-helper-${version}";
  const done = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  const sync = () => {
    localStorage.setItem(key, JSON.stringify([...done]));
    for (const box of document.querySelectorAll("[data-done]")) box.checked = done.has(box.dataset.done);
    for (const a of document.querySelectorAll("[data-nav]")) a.classList.toggle("done", done.has(a.dataset.nav));
  };
  document.addEventListener("change", (e) => {
    const id = e.target.dataset?.done;
    if (id) { e.target.checked ? done.add(id) : done.delete(id); sync(); }
  });
  document.addEventListener("click", async (e) => {
    const id = e.target.dataset?.copy;
    if (!id) return;
    await navigator.clipboard.writeText(document.getElementById("text-" + id).value);
    e.target.textContent = "コピーしました";
    setTimeout(() => (e.target.textContent = "詳細説明をコピー"), 1500);
    done.add(id); sync();
  });
  sync();
</script>
</body>
</html>
`;
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "build") build();
else if (cmd === "check") check();
else if (cmd === "mark" && args.length) mark(args);
else if (cmd === "package") pack();
else {
  console.error("usage: bun scripts/i18n.ts build | check | mark <locale...> | package");
  process.exit(2);
}
