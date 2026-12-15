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
  var dl = document.getElementById('dl'), note = document.getElementById('dlnote'), list = document.getElementById('releases'), notes = document.getElementById('newnotes');
  if (!dl && !list) return;
  if (dl && document.documentElement.classList.contains('android')) {
    var phoneLink = document.getElementById('apk');
    if (phoneLink) { dl.before(phoneLink); phoneLink.classList.add('primary'); dl.classList.remove('primary'); }
  }
  // Release notes are Markdown from the changelog; rendered with text nodes only (headings, lists, bold, code, https links).
  function inline(parent, text) {
    var re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, last = 0, m;
    while ((m = re.exec(text))) {
      parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var el;
      if (m[1]) { el = document.createElement('strong'); el.textContent = m[1]; }
      else if (m[2]) { el = document.createElement('code'); el.textContent = m[2]; }
      else { el = document.createElement('a'); el.textContent = m[3]; el.href = m[4]; }
      parent.appendChild(el); last = re.lastIndex;
    }
    parent.appendChild(document.createTextNode(text.slice(last)));
  }
  function renderNotes(md) {
    var box = document.createElement('div'), ul = null;
    String(md || '').split(/\r?\n/).forEach(function (line) {
      var h = /^#{2,4}\s+(.*)/.exec(line), li = /^\s*[-*]\s+(.*)/.exec(line);
      if (li) { if (!ul) { ul = document.createElement('ul'); box.appendChild(ul); } var item = document.createElement('li'); inline(item, li[1]); ul.appendChild(item); return; }
      ul = null;
      if (h) { var t = document.createElement('h4'); t.textContent = h[1]; box.appendChild(t); }
      else if (line.trim()) { var p = document.createElement('p'); inline(p, line); box.appendChild(p); }
    });
    return box;
  }
  function downloads(r) {
    var p = document.createElement('p'); p.className = 'dls';
    (r.assets || []).filter(function (a) { return /\.(exe|dmg|AppImage|apk)$/.test(a.name); }).forEach(function (a, i) {
      if (i) p.appendChild(document.createTextNode(' · '));
      var l = document.createElement('a'); l.href = a.browser_download_url;
      l.textContent = /\.apk$/.test(a.name) ? 'Android APK' : /\.exe$/.test(a.name) ? 'Windows' : /AppImage/.test(a.name) ? 'Linux' : /arm64/.test(a.name) ? 'macOS Apple Silicon' : 'macOS Intel';
      p.appendChild(l);
    });
    var gh = document.createElement('a'); gh.href = r.html_url; gh.textContent = 'release page';
    p.appendChild(document.createTextNode(p.childNodes.length ? ' · ' : '')); p.appendChild(gh);
    return p;
  }
  fetch('https://api.github.com/repos/brknue/OLLM/releases?per_page=100', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (rels) {
      rels = rels.filter(function (r) { return !r.draft; });
      var stable = rels.filter(function (r) { return !r.prerelease; });
      // The newest Android release must never replace a desktop installer.
      var latest = stable.find(function (r) { return /^v\d/.test(r.tag_name) && r.assets?.some(a => /^OLLM-Setup-.*\.exe$/.test(a.name)); });
      var mobile = stable.find(r => /^android-v\d/.test(r.tag_name) && r.assets?.some(a => /^OLLM-Android-.*\.apk$/.test(a.name)));
      var apk = document.getElementById('apk');
      if (mobile && apk) {
        var file = mobile.assets.find(a => /^OLLM-Android-.*\.apk$/.test(a.name));
        apk.href = file.browser_download_url;
        document.getElementById('apk-version').textContent = mobile.tag_name.replace(/^android-v/, '');
        document.getElementById('apk-size').textContent = Math.ceil(file.size / 1000000) + ' MB APK';
        var sums = mobile.assets.find(a => a.name === 'SHA256SUMS.txt');
        document.getElementById('apk-sha').href = sums ? sums.browser_download_url : mobile.html_url;
      }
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
          other.replaceChildren(document.createTextNode('Also for '));
          extra.forEach(function (a, i) {
            var l = document.createElement('a'); l.href = a.browser_download_url;
            l.textContent = /AppImage/.test(a.name) ? 'Linux (AppImage)' : /arm64/.test(a.name) ? 'macOS Apple Silicon' : 'macOS Intel';
            other.appendChild(l); other.appendChild(document.createTextNode(i < extra.length - 1 ? ' · ' : ''));
          });
        }
      }
      // What's new: the newest release that has real notes (small fix releases point to the bigger one before them).
      var newVer = document.getElementById('newver');
      if (latest && notes) {
        notes.replaceChildren(renderNotes(latest.body));
        if (newVer) newVer.textContent = 'OLLM ' + latest.tag_name.replace(/^v/, '') + ', released ' + new Date(latest.published_at).toLocaleDateString() + '. Older versions are listed under All versions.';
      }
      if (list && rels.length) {
        list.replaceChildren();
        rels.forEach(function (r, i) {
          var d = document.createElement('details'); d.className = 'rel'; if (i === 0) d.open = true;
          var s = document.createElement('summary'); s.textContent = (r.name || r.tag_name) + (i === 0 ? ' (newest)' : '') + (r.prerelease ? ' (pre-release)' : '') + ' ';
          var dt = document.createElement('span'); dt.className = 'date'; dt.textContent = new Date(r.published_at).toLocaleDateString(); s.appendChild(dt);
          d.appendChild(s); d.appendChild(renderNotes(r.body)); d.appendChild(downloads(r)); list.appendChild(d);
        });
      }
    })
    .catch(function () { /* keep the links to the releases page */ });
})();
