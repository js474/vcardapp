(() => {
  const $ = s => document.querySelector(s);
  const FIELDS = ['firstName','lastName','company','title','email','mobile','phone','fax','website','street','zip','city','country','note'];
  const state = { sides: 1, images: [null, null], cardThumb: null };
  const LS = { key: 'vk_api_key', model: 'vk_model', hist: 'vk_history' };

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

  // ---------- Fotos ----------
  [0, 1].forEach(i => {
    const box = $('#shot' + i);
    const input = box.querySelector('input');
    input.addEventListener('change', async () => {
      const f = input.files[0]; if (!f) return;
      const dataUrl = await downscale(f, 1600, 0.85);
      state.images[i] = dataUrl;
      let img = box.querySelector('img');
      if (!img) { img = document.createElement('img'); box.appendChild(img); }
      img.src = dataUrl;
      box.classList.add('has');
      if (i === 0) state.cardThumb = await downscaleUrl(dataUrl, 480, 0.7);
      updateScanBtn();
      // Bei 2 Seiten direkt zur Rückseite springen
      if (i === 0 && state.sides === 2 && !state.images[1]) setTimeout(() => $('#shot1 input').click(), 250);
    });
    box.querySelector('.x').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); clearShot(i); updateScanBtn(); });
  });

  function clearShot(i) {
    const box = $('#shot' + i);
    state.images[i] = null;
    box.classList.remove('has');
    const img = box.querySelector('img'); if (img) img.remove();
    box.querySelector('input').value = '';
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
      let data;
      const key = localStorage.getItem(LS.key);
      if (key) {
        status('Lese Karte mit Claude aus …'); progress(0.3);
        data = await readWithClaude(imgs, key);
      } else {
        data = await readWithTesseract(imgs);
      }
      fillForm(data);
      status('Fertig. Bitte kurz prüfen und speichern.', 'ok');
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
    const model = localStorage.getItem(LS.model) || 'claude-haiku-5-5';
    const content = imgs.map((d, i) => ([
      { type: 'text', text: i === 0 ? 'Vorderseite:' : 'Rückseite:' },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d.split(',')[1] } }
    ])).flat();
    content.push({ type: 'text', text:
      'Lies diese Visitenkarte aus (alle Seiten zusammen, eine Person). Antworte NUR mit einem JSON-Objekt, ohne Erklärung, mit genau diesen Schlüsseln (leerer String wenn nicht vorhanden): ' +
      'firstName, lastName, company, title, email, mobile, phone, fax, website, street, zip, city, country, note. ' +
      'Telefonnummern im internationalen Format mit +49 bzw. passender Landesvorwahl, ohne Leerzeichen. mobile = Handynummer, phone = Festnetz. ' +
      'Akademische Titel (Dr., Prof.) gehören zum firstName-Präfix nicht, sondern in note. note: weitere relevante Infos wie zweite E-Mail, LinkedIn, Social Media, Slogan weglassen. country als deutscher Ländername.' });
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({ model, max_tokens: 800, messages: [{ role: 'user', content }] })
    });
    if (!r.ok) {
      const t = await r.text();
      throw new Error('API ' + r.status + ': ' + t.slice(0, 200));
    }
    const j = await r.json();
    const txt = (j.content || []).map(c => c.text || '').join('');
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Keine verwertbare Antwort erhalten');
    return JSON.parse(m[0]);
  }

  function loadScript(src) {
    return new Promise((res, rej) => { const t = document.createElement('script'); t.src = src; t.crossOrigin = 'anonymous'; t.onload = res; t.onerror = () => rej(new Error('Skript konnte nicht geladen werden')); document.head.appendChild(t); });
  }
  async function readWithTesseract(imgs) {
    if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    if (!window.Tesseract) throw new Error('Texterkennung nicht geladen (offline?). Hinterlege einen API-Key in den Einstellungen.');
    let text = '';
    for (let i = 0; i < imgs.length; i++) {
      status(`Texterkennung Seite ${i + 1}/${imgs.length} … (beim ersten Mal lädt das Sprachpaket)`);
      const res = await Tesseract.recognize(imgs[i], 'deu+eng', {
        logger: m => { if (m.status === 'recognizing text') progress((i + m.progress) / imgs.length); }
      });
      text += '\n' + res.data.text;
    }
    return parseCardText(text);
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
  $('#openSettings').onclick = () => { $('#apiKey').value = localStorage.getItem(LS.key) || ''; $('#model').value = localStorage.getItem(LS.model) || ''; dlg.showModal(); };
  $('#closeSettings').onclick = () => dlg.close();
  $('#saveSettings').onclick = () => {
    const k = $('#apiKey').value.trim(), m = $('#model').value.trim();
    k ? localStorage.setItem(LS.key, k) : localStorage.removeItem(LS.key);
    m ? localStorage.setItem(LS.model, m) : localStorage.removeItem(LS.model);
    dlg.close(); status(k ? 'API-Key gespeichert. Auslesen läuft über Claude.' : 'Ohne Key: Offline-Texterkennung aktiv.', 'ok');
  };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  renderHist();
  if (!localStorage.getItem(LS.key)) status('Tipp: Unter ⚙︎ einen API-Key hinterlegen, dann wird es deutlich genauer.');
})();
