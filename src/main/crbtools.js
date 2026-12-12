'use strict';
// Privacy and security features adapted from CrbHub (same author; contributed to OLLM under Apache-2.0):
//  - browser-tab protection: tracker/ad blocking, HTTPS-only upgrades, third-party cookie stripping,
//    referer trimming, Do-Not-Track + Global Privacy Control, cookie-banner hiding (CSS only)
//  - read-only diagnostics the agent can use: DNS records and a website security inspection
//    (security headers grade, cookies, technologies, TLS certificate)

const net = require('net');
const tls = require('tls');
const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const { URL } = require('url');
const { assertPublic } = require('./research');

const TRACKERS = [
  // ad networks
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com',
  'adnxs.com', 'adsrvr.org', 'advertising.com', 'amazon-adsystem.com', 'criteo.com', 'criteo.net',
  'outbrain.com', 'taboola.com', 'pubmatic.com', 'rubiconproject.com', 'openx.net', 'casalemedia.com',
  'smartadserver.com', 'adform.net', 'moatads.com', 'media.net', 'yieldmo.com', 'sharethrough.com',
  'teads.tv', 'zedo.com', 'revcontent.com', 'mgid.com', 'propellerads.com', 'popads.net',
  'adcolony.com', 'applovin.com', 'unityads.unity3d.com', 'bidswitch.net', 'contextweb.com',
  'indexww.com', 'lijit.com', 'sovrn.com', '33across.com', 'triplelift.com', 'gumgum.com',
  'undertone.com', 'spotxchange.com', 'springserve.com', 'adsafeprotected.com', 'doubleverify.com',
  'serving-sys.com', 'flashtalking.com', 'innovid.com', 'yahoo-ads.com', 'ads.yahoo.com',
  'adtechus.com', 'emxdgt.com', 'districtm.io', 'onetag-sys.com', 'smaato.net', 'inmobi.com',
  // analytics & tracking
  'google-analytics.com', 'googletagmanager.com', 'googletagservices.com', 'analytics.google.com',
  'scorecardresearch.com', 'quantserve.com', 'chartbeat.com', 'chartbeat.net', 'hotjar.com',
  'mixpanel.com', 'segment.io', 'segment.com', 'amplitude.com', 'fullstory.com', 'mouseflow.com',
  'crazyegg.com', 'clarity.ms', 'newrelic.com', 'nr-data.net', 'optimizely.com', 'heap.io',
  'kissmetrics.com', 'statcounter.com', 'branch.io', 'appsflyer.com', 'adjust.com', 'kochava.com',
  'bluekai.com', 'krxd.net', 'exelator.com', 'demdex.net', 'omtrdc.net', 'everesttech.net',
  'agkn.com', 'tapad.com', 'rlcdn.com', 'liveramp.com', 'addthis.com', 'sharethis.com',
  'mathtag.com', 'turn.com', 'eyeota.net', 'lotame.com', 'crwdcntrl.net', 'id5-sync.com',
  'parsely.com', 'parse.ly', 'permutive.com', 'permutive.app', 'tiqcdn.com', 'tealiumiq.com',
  'imrworldwide.com', 'cxense.com', 'piano.io', 'tinypass.com',
  'zeotap.com', 'adobedtm.com', 'go-mpulse.net', 'akstat.io', 'speedcurve.com', 'bounceexchange.com',
  'wunderkind.co', 'pippio.com', 'adsymptotic.com', 'intentiq.com', 'sitescout.com', 'dotomi.com',
  // social / platform pixels
  'connect.facebook.net', 'pixel.facebook.com', 'ads-twitter.com', 'analytics.twitter.com',
  'static.ads-twitter.com', 'ads.linkedin.com', 'px.ads.linkedin.com', 'snap.licdn.com',
  'analytics.tiktok.com', 'ads.tiktok.com', 'ct.pinterest.com', 'sc-static.net', 'bat.bing.com',
  'tr.snapchat.com', 'events.redditmedia.com', 'alb.reddit.com',
  // fingerprinting / telemetry
  'fingerprintjs.com', 'fpjs.io', 'iovation.com', 'threatmetrix.com', 'sentry-cdn.com',
  'browser-intake-datadoghq.com', 'rum.browser-intake-datadoghq.com', 'cdn.heapanalytics.com',
];
const TRACKER_SET = new Set(TRACKERS);

const TWO_LEVEL = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'ne.jp',
  'com.br', 'com.mx', 'co.in', 'co.za', 'com.tr', 'com.cn', 'com.hk', 'co.kr', 'com.sg', 'com.ar',
]);

const BANNER_CSS = `
#onetrust-consent-sdk, #onetrust-banner-sdk, .onetrust-pc-dark-filter, #CybotCookiebotDialog,
#CybotCookiebotDialogBodyUnderlay, .qc-cmp2-container, .fc-consent-root, .fc-dialog-overlay,
[id^="sp_message_container"], .sp_veil, #usercentrics-root, #truste-consent-track, .truste_overlay,
#didomi-host, .didomi-popup-backdrop, .cc-window, .cc-banner, #cookie-law-info-bar, .cky-consent-container,
.cky-overlay, #cmpbox, #cmpbox2, .cmp-root, #gdpr-consent-tool-wrapper, #cookiescript_injected,
.osano-cm-window, .termly-styles-root, #iubenda-cs-banner, .evidon-banner, #consent_blackbar,
#ccpa-consent-banner, .cookie-consent-banner, #cookie-banner, .cookie-banner, #cookieConsent,
#gdpr-cookie-message, .js-consent-banner, [aria-label="cookieconsent"] { display: none !important; }
html.sp-message-open, body.sp-message-open, body.didomi-popup-open, body.qc-cmp-ui-showing,
html[class*="cmp-"] , body.modal-open-onetrust { overflow: auto !important; position: static !important; }
`;

function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } }
function siteOf(host) {
  if (!host || /^[\d.]+$/.test(host) || host.includes(':')) return host;
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join('.');
  return TWO_LEVEL.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}
function isTracker(host) {
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) if (TRACKER_SET.has(parts.slice(i).join('.'))) return true;
  return false;
}
function isLocal(host) { return host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '[::1]'; }
function isThirdParty(details) {
  if (details.resourceType === 'mainFrame') return false;
  const top = details.webContents ? details.webContents.getURL() : (details.referrer || '');
  const topSite = siteOf(hostOf(top));
  return !!topSite && siteOf(hostOf(details.url)) !== topSite;
}

// opts(): { blockTrackers, httpsOnly, blockThirdPartyCookies }. onBlocked(webContentsId, total, host).
function protectSession(ses, opts, onBlocked = () => {}) {
  const counts = new Map();
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, cb) => {
    const o = opts();
    let url; try { url = new URL(details.url); } catch { return cb({}); }
    const host = url.hostname.toLowerCase();
    const web = /^(https?|wss?):$/.test(url.protocol);
    if (web && o.blockTrackers && isTracker(host)) {
      const id = details.webContentsId;
      if (id != null) { const n = (counts.get(id) || 0) + 1; counts.set(id, n); onBlocked(id, n, host); }
      return cb({ cancel: true });
    }
    if (o.httpsOnly && !isLocal(host) && (url.protocol === 'http:' || url.protocol === 'ws:')) {
      url.protocol = url.protocol === 'http:' ? 'https:' : 'wss:';
      if (url.port === '80') url.port = '';
      return cb({ redirectURL: url.toString() });
    }
    if (details.resourceType === 'mainFrame' && details.webContentsId != null) counts.set(details.webContentsId, 0);
    cb({});
  });
  ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, cb) => {
    const h = details.requestHeaders;
    h['DNT'] = '1'; h['Sec-GPC'] = '1';
    if (isThirdParty(details)) {
      if (opts().blockThirdPartyCookies) delete h['Cookie'];
      if (h['Referer']) { try { h['Referer'] = new URL(h['Referer']).origin + '/'; } catch { delete h['Referer']; } }
    }
    cb({ requestHeaders: h });
  });
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, cb) => {
    if (opts().blockThirdPartyCookies && details.responseHeaders && isThirdParty(details)) {
      const headers = { ...details.responseHeaders };
      for (const k of Object.keys(headers)) if (k.toLowerCase() === 'set-cookie') delete headers[k];
      return cb({ responseHeaders: headers });
    }
    cb({});
  });
}

// ---- read-only diagnostics ----
const HOST_RE = /^(?=.{1,253}$)([a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i;

function cleanHost(input) {
  let h = String(input || '').trim();
  if (!h) throw new Error('Enter a host or IP');
  if (h.includes('://')) { try { h = new URL(h).hostname; } catch { /* keep */ } }
  h = h.replace(/^\[|\]$/g, '').replace(/[/\\].*$/, '').replace(/:\d+$/, '');
  if (net.isIP(h)) return h;
  if (!HOST_RE.test(h)) throw new Error('That does not look like a valid host or IP');
  return h.toLowerCase();
}

function cleanHost(input) {
  let h = String(input || '').trim();
  if (!h) throw new Error('Enter a host or IP');
  if (h.includes('://')) { try { h = new URL(h).hostname; } catch { /* keep */ } }
  h = h.replace(/^\[|\]$/g, '').replace(/[/\\].*$/, '').replace(/:\d+$/, '');
  if (net.isIP(h)) return h;
  if (!HOST_RE.test(h)) throw new Error('That does not look like a valid host or IP');
  return h.toLowerCase();
}

async function dnsLookup(host) {
  const clean = cleanHost(host);
  const types = ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME', 'SOA', 'SRV', 'CAA', 'PTR'];
  const records = {};
  await Promise.all(types.map(async (t) => {
    try { records[t] = await dns.resolve(clean, t); } catch { records[t] = []; }
  }));
  let reverse = [];
  if (net.isIP(clean)) { try { reverse = await dns.reverse(clean); } catch { /* none */ } }
  return { host: clean, records, reverse };
}

function httpHead(targetUrl, ses) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(/^https?:\/\//i.test(targetUrl) ? targetUrl : 'https://' + targetUrl); } catch { return reject(new Error('Bad URL')); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new Error('Only http/https'));
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method: 'GET', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) CrbHub/2.0', 'Accept-Encoding': 'identity' } }, (res) => {
      let body = '';
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve({ status: res.statusCode, statusText: res.statusMessage, httpVersion: res.httpVersion, headers: res.headers, finalUrl: u.href, body: body.slice(0, 65536) });
      };
      // big pages: stop reading after 64 KB but still finish (destroy() fires 'close', not 'end')
      res.on('data', (c) => { body += c; if (body.length > 65536) { finish(); res.destroy(); } });
      res.on('end', finish);
      res.on('close', finish);
      res.on('error', finish);
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out')); });
    req.on('error', reject);
    req.end();
  });
}

function fingerprint(h, body) {
  const tech = new Set();
  const add = (x) => x && tech.add(x);
  add(h.server);
  add(h['x-powered-by']);
  if (h['x-aspnet-version']) add('ASP.NET ' + h['x-aspnet-version']);
  if (h['x-generator']) add(h['x-generator']);
  if (/cloudflare/i.test(h.server || '') || h['cf-ray']) add('Cloudflare');
  if (h['x-amz-cf-id'] || /cloudfront/i.test(h.via || '')) add('AWS CloudFront');
  if (/wordpress|wp-content/i.test(body)) add('WordPress');
  if (/Drupal/i.test(body) || h['x-drupal-cache']) add('Drupal');
  if (/Shopify/i.test(body) || h['x-shopify-stage']) add('Shopify');
  if (/_next\/static|__NEXT_DATA__/.test(body)) add('Next.js');
  if (/react/i.test(body) && /data-reactroot|__REACT/.test(body)) add('React');
  if (/ng-version|angular/i.test(body)) add('Angular');
  if (/vue(?:\.runtime)?\.js|data-v-/.test(body)) add('Vue.js');
  if (h['x-jenkins']) add('Jenkins ' + h['x-jenkins']);
  if (/jquery/i.test(body)) add('jQuery');
  return [...tech];
}

const SEC_HEADERS = {
  'strict-transport-security': 'HSTS (forces HTTPS)',
  'content-security-policy': 'Content-Security-Policy (blocks injected scripts)',
  'x-frame-options': 'X-Frame-Options (clickjacking protection)',
  'x-content-type-options': 'X-Content-Type-Options (MIME-sniffing protection)',
  'referrer-policy': 'Referrer-Policy',
  'permissions-policy': 'Permissions-Policy',
  'cross-origin-opener-policy': 'Cross-Origin-Opener-Policy',
};

async function httpInspect(target) {
  const res = await httpHead(target);
  const h = res.headers;
  const present = [], missing = [];
  for (const [k, label] of Object.entries(SEC_HEADERS)) (h[k] ? present : missing).push(label);
  const cookies = (h['set-cookie'] || []).map((c) => {
    const name = c.split('=')[0];
    return { name, secure: /;\s*secure/i.test(c), httpOnly: /;\s*httponly/i.test(c), sameSite: (c.match(/samesite=(\w+)/i) || [])[1] || 'none' };
  });
  return { url: res.finalUrl, status: res.status, statusText: res.statusText, httpVersion: res.httpVersion, headers: h, tech: fingerprint(h, res.body), securityPresent: present, securityMissing: missing, cookies, grade: gradeHeaders(present.length, missing.length, cookies) };
}

function gradeHeaders(present, missing, cookies) {
  let score = present * 14 - missing * 6;
  const insecure = cookies.filter((c) => !c.secure || !c.httpOnly).length;
  score -= insecure * 5;
  score = Math.max(0, Math.min(100, score + 30));
  return score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : score >= 30 ? 'D' : 'F';
}

function tlsConnectOnce(host, port = 443) {
  const clean = cleanHost(host);
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host: clean, port: Number(port) || 443, servername: clean, rejectUnauthorized: false, timeout: 12000 }, () => {
      const cert = s.getPeerCertificate(true);
      const cipher = s.getCipher();
      const protocol = s.getProtocol();
      const now = Date.now();
      const valid = Date.parse(cert.valid_to);
      const chain = [];
      let c = cert, guard = 0;
      while (c && guard++ < 10) {
        chain.push({ subject: c.subject && c.subject.CN, issuer: c.issuer && c.issuer.CN, validTo: c.valid_to });
        if (!c.issuerCertificate || c.issuerCertificate === c) break;
        c = c.issuerCertificate;
      }
      resolve({
        host: clean, port: Number(port) || 443,
        subject: cert.subject, issuer: cert.issuer,
        altNames: cert.subjectaltname ? cert.subjectaltname.replace(/DNS:/g, '').split(', ') : [],
        validFrom: cert.valid_from, validTo: cert.valid_to,
        daysLeft: Math.round((valid - now) / 86400000),
        expired: valid < now,
        serialNumber: cert.serialNumber,
        fingerprint256: cert.fingerprint256,
        bits: cert.bits, pubkeyType: cert.asn1Curve || (cert.modulus ? 'RSA' : cert.pubkey ? 'EC' : ''),
        protocol, cipher: cipher.name, authorized: s.authorized, authError: s.authorizationError ? String(s.authorizationError) : null,
        chain,
      });
      s.end();
    });
    s.once('timeout', () => { s.destroy(); reject(new Error('TLS connection timed out')); });
    s.once('error', reject);
  });
}


// Website security check for the agent: public addresses only (no probing of your own network).
async function inspectWebsite(target) {
  const u = /^https?:\/\//i.test(target) ? target : 'https://' + target;
  await assertPublic(u);
  const host = new URL(u).hostname;
  const [httpR, tlsR] = await Promise.allSettled([httpInspect(u), new URL(u).protocol === 'https:' ? tlsConnectOnce(host) : Promise.reject(new Error('not https'))]);
  return { http: httpR.status === 'fulfilled' ? (({ headers, ...rest }) => rest)(httpR.value) : { error: httpR.reason.message },
    tls: tlsR.status === 'fulfilled' ? (({ subject, issuer, validTo, daysLeft, expired, protocol, cipher, authorized, authError }) => ({ subject: subject && subject.CN, issuer: issuer && (issuer.O || issuer.CN), validTo, daysLeft, expired, protocol, cipher, authorized, authError }))(tlsR.value) : { error: tlsR.reason.message } };
}

module.exports = { protectSession, BANNER_CSS, dnsLookup, inspectWebsite, isTracker, siteOf, cleanHost, gradeHeaders };
