'use strict';
// Verified links to CRB's sites and GitHub (checked 2026-12-12; https://brknue.github.io/ itself
// has no site, so it is not listed). The same list drives the Websites menu in the app.

const SITE = 'https://brknue.github.io/';
const GH = 'https://github.com/brknue';

const LINKS = {
  github: GH,
  repositories: GH + '?tab=repositories',
  ollmRepo: GH + '/OLLM',
  releases: GH + '/OLLM/releases',
  latest: GH + '/OLLM/releases/latest',
  issues: GH + '/OLLM/issues/new/choose',
  changelog: GH + '/OLLM/blob/main/CHANGELOG.md',
  docs: SITE + 'OLLM/docs.html',
  website: SITE + 'OLLM/',
  crbhub: SITE + 'crbhub/',
  crbhubRepo: GH + '/crbhub',
  crimson: SITE + 'apps/crimson/',
  crimsonRepo: GH + '/apps',
};

// Same order and names as the navigation buttons on every CRB site.
const SITES = [
  { name: 'Projects', url: SITE + 'Claude/', note: 'every CRB project' },
  { name: 'Apps', url: SITE + 'apps/', note: 'download and run them on your computer' },
  { name: 'Websites', url: SITE + 'websites/', note: 'all CRB websites' },
  { name: 'Learning', url: SITE + 'learning/', note: 'learn by practising' },
  { name: 'Research', url: SITE + 'research/', note: 'papers with easy versions' },
  { name: 'Games', url: SITE + 'games/', note: 'CrbG, games for 1 to 10 players' },
  { name: 'Crimson', url: SITE + 'apps/crimson/renderer/', note: 'Crimson in your browser' },
  { name: 'CrbHub', url: SITE + 'crbhub/', note: 'privacy and security toolkit' },
  { name: 'OLLM', url: SITE + 'OLLM/', note: 'this app' },
];

function isExternalAllowed(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password;
}

if (typeof module !== 'undefined') module.exports = { LINKS, SITES, isExternalAllowed };
