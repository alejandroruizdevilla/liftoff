#!/usr/bin/env node
// Prerenders index.html into es/, fr/, de/ and pt/ for multilingual SEO.
//
// Loads the real runtime dictionaries (i18n.js + locales/*.js) under small
// browser shims, takes the root index.html as the template, and writes one
// fully translated index.html per language with localized <title>/meta/OG,
// the correct <html lang>, a per-language canonical/og:url, and asset URLs
// rewritten to resolve from the subfolder ("../styles.css" works both on
// GitHub Pages under /liftoff/ and on any local static server).
//
// No dependencies. Deterministic: output depends only on the input files,
// so CI can commit it without churn. Run from anywhere: node scripts/prerender.js

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const LANGS = ["es", "fr", "de", "pt"];
const SITE = "https://alejandroruizdevilla.github.io/liftoff/";

// ---------- browser shims so i18n.js and the locale packs run in Node ----------
global.window = {};
global.localStorage = { getItem: () => null, setItem: () => {} };
// Node ≥21 ships a read-only global navigator; override it for the shims.
Object.defineProperty(global, "navigator", { value: { language: "en" }, configurable: true });
global.location = { search: "" };
global.CustomEvent = class CustomEvent {};
global.document = {
  documentElement: { lang: "en", getAttribute: () => null },
  head: { appendChild() {} },
  currentScript: null,
  createElement: () => ({}),
  querySelectorAll: () => [],
  dispatchEvent() {},
};

require(path.join(ROOT, "i18n.js"));
const I18n = global.window.I18n;

// Capture pack dicts as they register, to verify meta keys exist per language.
const packDicts = {};
const realRegister = I18n.registerPack;
global.window.I18n.registerPack = (name, pack) => {
  if (pack && pack.dict) packDicts[name] = Object.assign(packDicts[name] || {}, pack.dict);
  realRegister(name, pack);
};
for (const lang of LANGS) require(path.join(ROOT, "locales", lang + ".js"));

// ---------- helpers ----------
const escText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s) => escText(s).replace(/"/g, "&quot;");

function fail(msg) {
  console.error("prerender: " + msg);
  process.exit(1);
}

const template = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const META_KEYS = ["meta.title", "meta.desc", "meta.og.title", "meta.og.desc", "meta.tw.desc"];

function render(lang) {
  I18n.set(lang);
  // Warn (don't fail) when a key referenced by the template is missing from
  // every dictionary — the page then carries the literal key, like at runtime.
  const t = (key) => {
    const v = I18n.t(key);
    if (v === key) console.warn(`prerender: WARNING ${lang}: no translation for "${key}" in any dictionary`);
    return v;
  };

  // es keeps its UI dict inline in i18n.js; the other packs must carry the meta keys.
  if (lang !== "es") {
    for (const k of META_KEYS) {
      if (!packDicts[lang] || !packDicts[lang][k]) fail(`${lang}: missing "${k}" in locales/${lang}.js`);
    }
  }

  let html = template;

  // <html lang> + marker the runtime reads to adopt the prerendered language.
  html = html.replace(
    /<html lang="en">/,
    `<html lang="${lang}" data-prerender-lang="${lang}">`
  );
  if (!html.includes(`data-prerender-lang="${lang}"`)) fail(`${lang}: <html lang="en"> not found in template`);

  // Localized document metadata.
  html = html
    .replace(/<title>[^<]*<\/title>/, `<title>${escText(t("meta.title"))}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${escAttr(t("meta.desc"))}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${escAttr(t("meta.og.title"))}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${escAttr(t("meta.og.desc"))}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${escAttr(t("meta.og.title"))}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${escAttr(t("meta.tw.desc"))}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${SITE}${lang}/$2`)
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${SITE}${lang}/$2`);
  // The hreflang cluster is inherited unchanged from the root template: every
  // language page lists the same set of alternates, as search engines expect.

  // data-i18n: plain text content of the tag.
  html = html.replace(
    /(<[a-zA-Z0-9]+\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)[^<]*/g,
    (m, open, key) => open + escText(t(key))
  );

  // data-i18n-html: trusted HTML from the dictionary (may contain <strong> etc.).
  html = html.replace(
    /(<([a-zA-Z0-9]+)\b[^>]*\bdata-i18n-html="([^"]+)"[^>]*>)[\s\S]*?(<\/\2>)/g,
    (m, open, tag, key, close) => open + "\n      " + t(key) + "\n    " + close
  );

  // data-i18n-attr: localize the listed attributes on the same tag.
  html = html.replace(
    /<[a-zA-Z0-9]+\b[^>]*\bdata-i18n-attr="([^"]+)"[^>]*>/g,
    (tag, pairs) => {
      for (const p of pairs.split(",")) {
        const [attr, key] = p.split(":").map((s) => s && s.trim());
        if (!attr || !key) continue;
        const re = new RegExp(`(\\b${attr}=")[^"]*(")`);
        if (!re.test(tag)) fail(`attr "${attr}" referenced by data-i18n-attr not present on tag: ${tag}`);
        tag = tag.replace(re, `$1${escAttr(t(key))}$2`);
      }
      return tag;
    }
  );

  // Relative asset URLs (styles, scripts, icons, manifest) must resolve from
  // the /<lang>/ subfolder; absolute URLs, fragments and data: are left alone.
  html = html.replace(/\b(href|src)="(?!https?:|\/\/|\/|#|data:|mailto:|\.\.\/)([^"]+)"/g, '$1="../$2"');

  // A note for anyone opening the generated file.
  html = html.replace(
    /^<!DOCTYPE html>/,
    `<!DOCTYPE html>\n<!-- Generated by scripts/prerender.js from index.html (${lang}) — do not edit by hand. -->`
  );

  // Sanity checks: no untranslated title, no leftover page-relative URLs.
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1];
  const enTitle = (template.match(/<title>([^<]*)<\/title>/) || [])[1];
  if (!title || title === enTitle) fail(`${lang}: <title> was not localized`);
  const leftover = html.match(/\b(?:href|src)="(?!https?:|\/\/|\/|#|data:|mailto:|\.\.\/)[^"]+"/);
  if (leftover) fail(`${lang}: page-relative URL left unrewritten: ${leftover[0]}`);

  return html;
}

for (const lang of LANGS) {
  const out = path.join(ROOT, lang, "index.html");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, render(lang));
  console.log(`prerender: wrote ${lang}/index.html`);
}
console.log("prerender: done");
