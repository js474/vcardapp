(() => {
  const $ = s => document.querySelector(s);
  const FIELDS = ['firstName','lastName','company','title','email','mobile','phone','fax','website','street','zip','city','country','note'];
  const state = { sides: 1, images: [null, null], cardThumb: null };
  const LS = { key: 'vk_api_key', model: 'vk_model', hist: 'vk_history' };
  const DEFAULT_MODEL = 'claude-sonnet-5-5';

  // ---------- Seiten-Auswahl ----------
  $('#sidesSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    state.sides = +b.dataset.s;
    document.querySelectorAll('#sidesSeg button').forEach(x => x.classList.toggle('on', x === b));
    $('#shot1').classList.toggle('hide', state.sides === 1);
    $('#shots').classList.toggle('one', state.sides === 1);
    if (state.sides === 1) clearShot(1);
    updateScanBtn();
  });

  // ---------- Fotos (Kamera oder Mediathek) ----------
  let lastSrc = 'cam';
  async function setShot(i, f) {
    const box = $('#shot' + i);
    const dataUrl = await downscale(f, 1600, 0.85);
    state.images[i] = dataUrl;
    let img = box.querySelector('img');
    if (!img) { img = document.createElement('img'); box.appendChild(img); }
    img.src = dataUrl;
    box.classList.add('has');
    if (i === 0) state.cardThumb = await downscaleUrl(dataUrl, 480, 0.7);
  }
  [0, 1].forEach(i => {
    const box = $('#shot' + i);
    const inputs = { cam: box.querySelector('input[data-src="cam"]'), lib: box.querySelector('input[data-src="lib"]') };
    box.querySelector('.pick .cam').addEventListener('click', e => { e.stopPropagation(); inputs.cam.click(); });
    box.querySelector('.pick .lib').addEventListener('click', e => {
      e.stopPropagation();
      // Vorderseite bei 2 Seiten: beide Bilder auf einmal wählbar
      inputs.lib.multiple = (i === 0 && state.sides === 2 && !state.images[1]);
      inputs.lib.click();
    });
    // Tippen aufs leere Feld = Kamera, wie bisher
    box.addEventListener('click', e => { if (box.classList.contains('has') || e.target.closest('button, input')) return; inputs.cam.click(); });
    Object.entries(inputs).forEach(([src, input]) => input.addEventListener('change', async () => {
      const files = [...input.files]; input.value = '';
      if (!files.length) return;
      lastSrc = src;
      try {
        status('');
        await setShot(i, files[0]);
        if (i === 0 && files[1] && state.sides === 2) await setShot(1, files[1]);
      } catch (err) {
        console.error(err);
        status('Bild konnte nicht geladen werden. Bitte als JPG/PNG wählen oder neu fotografieren.', 'err');
      }
      updateScanBtn();
      // Bei 2 Seiten direkt zur Rückseite, mit derselben Quelle wie vorne
      if (i === 0 && state.sides === 2 && !state.images[1]) setTimeout(() => $('#shot1 .pick .' + lastSrc).click(), 250);
    }));
    box.querySelector('.x').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); clearShot(i); updateScanBtn(); });
  });

  function clearShot(i) {
    const box = $('#shot' + i);
    state.images[i] = null;
    box.classList.remove('has');
    const img = box.querySelector('img'); if (img) img.remove();
    box.querySelectorAll('input').forEach(x => x.value = '');
    if (i === 0) state.cardThumb = null;
  }
  function updateScanBtn() {
    const need = state.images.slice(0, state.sides);
    $('#scanBtn').disabled = !state.images[0];
    $('#scanBtn').textContent = (state.sides === 2 && !need[1]) ? 'Nur Vorderseite auslesen' : 'Auslesen';
  }

  function downscale(file, max, q) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => downscaleUrl(r.result, max, q).then(res, rej);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  }
  function downscaleUrl(url, max, q) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', q));
      };
      img.onerror = rej;
      img.src = url;
    });
  }

  // ---------- Status ----------
  function status(msg, cls = '') { const s = $('#status'); s.textContent = msg; s.className = 'status ' + cls; }
  function progress(p) { const b = $('#bar'); b.style.display = p == null ? 'none' : 'block'; b.firstElementChild.style.width = ((p || 0) * 100) + '%'; }

  // ---------- Auslesen ----------
  $('#scanBtn').addEventListener('click', async () => {
    const imgs = state.images.slice(0, state.sides).filter(Boolean);
    $('#scanBtn').disabled = true;
    try {
      const key = localStorage.getItem(LS.key);
      if (!key) { openSettings('Kein API-Key auf diesem Gerät gespeichert. Ohne Key kann die App nicht auslesen. Hinweis iPhone: Safari und die App auf dem Home-Bildschirm speichern getrennt, den Key dort eintragen, wo du scannst.'); return; }
      const model = localStorage.getItem(LS.model) || DEFAULT_MODEL;
      status('Lese Karte mit Claude aus …'); progress(0.4);
      const data = await readWithClaude(imgs, key);
      fillForm(data);
      status('Ausgelesen mit Claude (' + model + '). Bitte kurz prüfen und speichern.', 'ok');
      $('#formBox').classList.remove('hide');
      $('#formBox').scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      console.error(err);
      status('Fehler: ' + (err.message || err), 'err');
      $('#formBox').classList.remove('hide');
    } finally {
      progress(null); updateScanBtn();
    }
  });

  async function readWithClaude(imgs, key) {
    const model = localStorage.getItem(LS.model) || DEFAULT_MODEL;
    const content = imgs.map((d, i) => ([
      { type: 'text', text: i === 0 ? 'Vorderseite:' : 'Rückseite:' },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d.split(',')[1] } }
    ])).flat();
    content.push({ type: 'text', text:
      'Lies die Kontaktdaten aus diesen Bildern aus (alle Bilder zusammen, eine Person). Das kann eine fotografierte Visitenkarte sein, aber auch ein Screenshot (z. B. Mail-Signatur, WhatsApp-Nachricht, Webseite) oder ein Foto aus der Mediathek. Das Foto kann schräg, gedreht, abgeschnitten oder unscharf sein, Logos können den Firmennamen enthalten. Bei abgeschnittenen Wörtern sinnvoll ergänzen (z. B. "nhaber" = Inhaber). ' +
      'Trage die Daten über das Tool kontakt_speichern ein, leerer String wenn nicht vorhanden. ' +
      'Telefonnummern im internationalen Format mit +49 bzw. passender Landesvorwahl, ohne Leerzeichen und ohne (0). mobile = Handynummer (in DE 015x, 016x, 017x), phone = Festnetz. ' +
      'Akademische Titel (Dr., Prof.) nicht in firstName, sondern in note. note: weitere relevante Infos wie zweite E-Mail, LinkedIn, Social Media; Slogans weglassen. country als deutscher Ländername.' });
    const props = {}; FIELDS.forEach(k => props[k] = { type: 'string' });
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model, max_tokens: 1500,
        tools: [{ name: 'kontakt_speichern', description: 'Speichert die ausgelesenen Kontaktdaten.', input_schema: { type: 'object', properties: props, required: FIELDS } }],
        tool_choice: { type: 'tool', name: 'kontakt_speichern' },
        messages: [{ role: 'user', content }]
      })
    });
    if (!r.ok) {
      const t = await r.text();
      throw new Error('API ' + r.status + ': ' + t.slice(0, 200));
    }
    const j = await r.json();
    const tool = (j.content || []).find(c => c.type === 'tool_use');
    if (tool && tool.input && typeof tool.input === 'object') return tool.input;
    const txt = (j.content || []).map(c => c.text || '').join('');
    const m = txt.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch {} }
    if (j.stop_reason === 'max_tokens') throw new Error('Antwort abgeschnitten, bitte nochmal auslesen.');
    throw new Error('Keine Kontaktdaten erkannt. Bild prüfen oder neu fotografieren.');
  }

  // ---------- Formular ----------
  function fillForm(d) {
    const f = $('#form');
    FIELDS.forEach(k => { const v = d && d[k]; f.elements[k].value = (v && typeof v !== 'object') ? String(v).trim() : ''; });
  }
  function readForm() {
    const f = $('#form'); const o = {};
    FIELDS.forEach(k => o[k] = f.elements[k].value.trim());
    return o;
  }

  // ---------- vCard ----------
  const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  function fold(line) {
    if (line.length <= 74) return line;
    let out = line.slice(0, 74); let rest = line.slice(74);
    while (rest.length) { out += '\r\n ' + rest.slice(0, 73); rest = rest.slice(73); }
    return out;
  }
  function toVCard(c, photo) {
    const L = ['BEGIN:VCARD', 'VERSION:3.0'];
    L.push(`N:${esc(c.lastName)};${esc(c.firstName)};;;`);
    const fn = [c.firstName, c.lastName].filter(Boolean).join(' ') || c.company || 'Unbekannt';
    L.push(`FN:${esc(fn)}`);
    if (c.company) L.push(`ORG:${esc(c.company)}`);
    if (c.title) L.push(`TITLE:${esc(c.title)}`);
    if (c.email) L.push(`EMAIL;TYPE=INTERNET,WORK:${esc(c.email)}`);
    if (c.mobile) L.push(`TEL;TYPE=CELL:${esc(c.mobile)}`);
    if (c.phone) L.push(`TEL;TYPE=WORK,VOICE:${esc(c.phone)}`);
    if (c.fax) L.push(`TEL;TYPE=WORK,FAX:${esc(c.fax)}`);
    if (c.website) L.push(`URL:${/^https?:/i.test(c.website) ? c.website : 'https://' + c.website}`);
    if (c.street || c.city || c.zip || c.country) L.push(`ADR;TYPE=WORK:;;${esc(c.street)};${esc(c.city)};;${esc(c.zip)};${esc(c.country)}`);
    const note = [c.note, 'Visitenkarte gescannt am ' + new Date().toLocaleDateString('de-DE')].filter(Boolean).join('\n');
    L.push(`NOTE:${esc(note)}`);
    if (photo) L.push(`PHOTO;ENCODING=b;TYPE=JPEG:${photo.split(',')[1]}`);
    L.push('END:VCARD');
    return L.map(fold).join('\r\n') + '\r\n';
  }
  const fileName = c => (([c.firstName, c.lastName].filter(Boolean).join('_') || c.company || 'kontakt').replace(/[^\wÄÖÜäöüß-]+/g, '_')) + '.vcf';

  async function deliver(vcf, name) {
    const file = new File([vcf], name, { type: 'text/vcard' });
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    // iOS: Blob-URL ohne download-Attribut öffnet in Safari direkt die Kontaktvorschau
    if (isIOS) {
      window.location.href = URL.createObjectURL(file);
      return;
    }
    // Android & Rest: Teilen-Menü (Kontakte-App), sonst Download
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  $('#saveBtn').addEventListener('click', async () => {
    const c = readForm();
    if (!c.firstName && !c.lastName && !c.company) { status('Mindestens Name oder Firma eintragen.', 'err'); return; }
    const photo = $('#withPhoto').checked ? state.cardThumb : null;
    const vcf = toVCard(c, photo);
    addHistory(c);
    await deliver(vcf, fileName(c));
    status('Kontakt übergeben. Im Kontakte-Dialog auf „Neuen Kontakt erstellen“ tippen.', 'ok');
  });

  $('#shareBtn').addEventListener('click', async () => {
    const c = readForm();
    if (!c.firstName && !c.lastName && !c.company) { status('Mindestens Name oder Firma eintragen.', 'err'); return; }
    const name = fileName(c);
    const file = new File([toVCard(c, $('#withPhoto').checked ? state.cardThumb : null)], name, { type: 'text/vcard' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); } catch (e) {}
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
    }
  });

  $('#resetBtn').addEventListener('click', () => {
    clearShot(0); clearShot(1); fillForm({}); updateScanBtn();
    $('#formBox').classList.add('hide'); status('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // ---------- Verlauf ----------
  const getHist = () => { try { return JSON.parse(localStorage.getItem(LS.hist)) || []; } catch { return []; } };
  function addHistory(c) {
    const h = getHist(); h.unshift({ ...c, ts: Date.now() });
    localStorage.setItem(LS.hist, JSON.stringify(h.slice(0, 200)));
    renderHist();
  }
  function renderHist() {
    const h = getHist();
    $('#histBox').classList.toggle('hide', !h.length);
    $('#histList').innerHTML = '';
    h.slice(0, 30).forEach((c, i) => {
      const li = document.createElement('li');
      const name = [c.firstName, c.lastName].filter(Boolean).join(' ') || c.company;
      li.innerHTML = `<div><b></b><small></small></div><button type="button">Erneut</button>`;
      li.querySelector('b').textContent = name;
      li.querySelector('small').textContent = [c.company !== name ? c.company : '', new Date(c.ts).toLocaleDateString('de-DE')].filter(Boolean).join(' · ');
      li.querySelector('button').onclick = () => deliver(toVCard(c), fileName(c));
      $('#histList').appendChild(li);
    });
  }
  $('#exportAll').addEventListener('click', () => {
    const h = getHist(); if (!h.length) return;
    deliver(h.map(c => toVCard(c)).join(''), 'visitenkarten_' + new Date().toISOString().slice(0, 10) + '.vcf');
  });
  $('#clearHist').addEventListener('click', () => {
    if (confirm('Liste auf diesem Gerät leeren? Gespeicherte Kontakte bleiben erhalten.')) { localStorage.removeItem(LS.hist); renderHist(); }
  });

  // ---------- Einstellungen ----------
  const dlg = $('#settings');
  function openSettings(msg) {
    $('#apiKey').value = localStorage.getItem(LS.key) || '';
    $('#model').value = localStorage.getItem(LS.model) || '';
    $('#keyMsg').textContent = msg || ''; $('#keyMsg').className = 'status' + (msg ? ' err' : '');
    dlg.showModal();
  }
  $('#openSettings').onclick = () => openSettings();
  $('#closeSettings').onclick = () => dlg.close();
  $('#saveSettings').onclick = () => {
    const k = $('#apiKey').value.trim(), m = $('#model').value.trim();
    k ? localStorage.setItem(LS.key, k) : localStorage.removeItem(LS.key);
    m ? localStorage.setItem(LS.model, m) : localStorage.removeItem(LS.model);
    dlg.close(); renderKeyState();
  };
  $('#testKey').onclick = async () => {
    const k = $('#apiKey').value.trim(), m = $('#model').value.trim() || DEFAULT_MODEL;
    const msg = $('#keyMsg');
    if (!k) { msg.textContent = 'Bitte Key eintragen.'; msg.className = 'status err'; return; }
    msg.textContent = 'Teste …'; msg.className = 'status';
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': k, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model: m, max_tokens: 5, messages: [{ role: 'user', content: 'ok' }] }) });
      if (r.ok) { msg.textContent = 'Key funktioniert mit ' + m + '. Jetzt Speichern drücken.'; msg.className = 'status ok'; }
      else { const t = await r.text(); msg.textContent = 'Fehler ' + r.status + ': ' + t.slice(0, 160); msg.className = 'status err'; }
    } catch (e) { msg.textContent = 'Keine Verbindung: ' + e.message; msg.className = 'status err'; }
  };
  function renderKeyState() {
    const k = localStorage.getItem(LS.key);
    $('#keyState').textContent = k ? 'Claude aktiv' : 'Kein Key';
    $('#keyState').className = 'pill ' + (k ? 'on' : 'off');
    if (!k) status('Erst unter ⚙︎ den API-Key eintragen, sonst kann nichts ausgelesen werden.', 'err'); else status('');
  }

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  renderHist();
  renderKeyState();
})();
