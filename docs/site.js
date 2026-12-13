// OLLM website: theme toggle and the latest release from GitHub (falls back to the releases page).
(function () {
  'use strict';
  var btn = document.getElementById('theme');
  function paint() {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    btn.textContent = dark ? 'Light' : 'Dark';
    btn.setAttribute('aria-label', dark ? 'Light mode' : 'Dark mode');
  }
  if (btn) {
    paint();
    btn.addEventListener('click', function () {
      var t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', t);
      try { localStorage.setItem('plain.theme', t); } catch (e) {}
      paint();
    });
  }
  var dl = document.getElementById('dl'), note = document.getElementById('dlnote'), list = document.getElementById('releases');
  if (!dl && !list) return;
  if (list) {
    var fallback=document.createElement('li'), archive=document.createElement('a');
    archive.href='https://github.com/brknue/OLLM/releases';
    archive.textContent='See all releases on GitHub';
    fallback.append(archive);list.append(fallback);
  }
  fetch('https://api.github.com/repos/brknue/OLLM/releases?per_page=10', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (rels) {
      var stable = rels.filter(function (r) { return !r.draft && !r.prerelease; });
      var latest = stable[0];
      if (latest && dl) {
        var exe = (latest.assets || []).filter(function (a) { return /^OLLM-Setup-.*\.exe$/.test(a.name); })[0];
        if (exe) {
          dl.href = exe.browser_download_url;
          if (/^sha256:[a-f0-9]{64}$/i.test(exe.digest||'')) {
            const check=document.createElement('details'),label=document.createElement('summary'),hash=document.createElement('code');
            label.textContent='Windows installer checksum (SHA-256)';
            hash.textContent=exe.digest.slice(7);hash.style.overflowWrap='anywhere';
            check.append(label,hash);note.after(check);
          }
          dl.textContent = 'Download OLLM ' + latest.tag_name.replace(/^v/, '') + ' for Windows';
          note.textContent = 'Windows 10 and 11, 64-bit · ' + Math.round(exe.size / 1048576) + ' MB installer · free and open source (Apache 2.0) · no account, no telemetry.';
        }
        var other = document.getElementById('dlother');
        var extra = (latest.assets || []).filter(function (a) { return /\.(AppImage|dmg)$/.test(a.name); });
        if (other && extra.length) {
          other.appendChild(document.createTextNode('Also for '));
          extra.forEach(function (a, i) {
            var l = document.createElement('a'); l.href = a.browser_download_url;
            l.textContent = /AppImage/.test(a.name) ? 'Linux (AppImage)' : /arm64/.test(a.name) ? 'macOS Apple Silicon' : 'macOS Intel';
            other.appendChild(l); other.appendChild(document.createTextNode(i < extra.length - 1 ? ' · ' : ''));
          });
        }
      }
      if(list && rels.some(r=>!r.draft))list.replaceChildren();
      if (list) rels.filter(function (r) { return !r.draft; }).slice(0, 5).forEach(function (r) {
        var li = document.createElement('li');
        var a = document.createElement('a');
        a.href = r.html_url; a.textContent = r.name || r.tag_name;
        li.appendChild(a);
        li.appendChild(document.createTextNode(' — ' + new Date(r.published_at).toLocaleDateString() + (r.prerelease ? ' (pre-release)' : '')));
        list.appendChild(li);
      });
    })
    .catch(function () { /* keep the link to the releases page */ });
})();
