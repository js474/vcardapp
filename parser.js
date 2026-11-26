// Heuristischer Parser für OCR-Text (Fallback ohne API-Key)
(function (root) {
  const COMPANY_RX = /\b(GmbH|AG|KG|UG|OHG|GbR|e\.?\s?K\.?|e\.?\s?V\.?|mbH|Ltd\.?|Inc\.?|LLC|S\.?A\.?|SE|Co\.|Holding|Group|Gruppe|Immobilien|Consulting|Partner|Verwaltung|Bau|Kanzlei|Steuerberatung)\b/i;
  const TITLE_RX = /\b(Geschäftsführer(in)?|Inhaber(in)?|CEO|CTO|CFO|COO|CMO|Manager(in)?|Leiter(in)?|Head of|Director|Direktor(in)?|Berater(in)?|Makler(in)?|Vertrieb|Sales|Prokurist(in)?|Partner(in)?|Architekt(in)?|Dipl\.|Projektleiter(in)?|Assistent(in)?|Founder|Gründer(in)?|Vorstand|Steuerberater(in)?|Rechtsanwalt|Rechtsanwältin|Ingenieur(in)?|Referent(in)?|Sachbearbeiter(in)?|Account)\b/i;
  const EMAIL_RX = /[A-Z0-9._%+-]+\s?@\s?[A-Z0-9.-]+\.[A-Z]{2,}/ig;
  const URL_RX = /\b((https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.(de|com|net|org|eu|at|ch|io|info|biz|immo|immobilien|co|app|online|shop)(\/[^\s]*)?)\b/i;
  const PHONE_RX = /(\+?\d[\d\s()\/.\-]{6,}\d)/g;
  const ZIP_CITY_RX = /\b(?:D-|A-|CH-)?(\d{4,5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]{1,40})/;
  const STREET_RX = /([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]+?(straße|strasse|str\.|weg|gasse|platz|allee|ring|damm|ufer|steig|berg|feld|hof|markt|chaussee)\s*\d+\s*[a-zA-Z]?(\s*[-\/]\s*\d+[a-zA-Z]?)?)/i;
  const STREET_RX2 = /([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\-]+(\s[A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\-]+)?\s\d{1,4}\s?[a-zA-Z]?)$/;

  function cleanPhone(s) {
    const n = s.replace(/[^\d+]/g, '').replace(/^00/, '+'); return n.replace(/^\+490/, '+49').replace(/^0(?=[1-9])/, '+49');
  }
  function isMobileNumber(n) {
    const d = n.replace(/^\+49/, '0').replace(/^\+43/, '0').replace(/^\+41/, '0');
    return /^01[5-7]/.test(d) || /^06[5-9]/.test(d) || /^07[5-9]/.test(d);
  }

  function parseCardText(text) {
    const out = { firstName:'', lastName:'', company:'', title:'', email:'', mobile:'', phone:'', fax:'', website:'', street:'', zip:'', city:'', country:'', note:'' };
    const lines = text.split(/\n+/).map(l => l.replace(/[|_~•·]/g, ' ').replace(/\s{2,}/g, ' ').trim()).filter(l => l.length > 1);
    const used = new Set();

    // E-Mail
    const emails = (text.match(EMAIL_RX) || []).map(e => e.replace(/\s/g, '').toLowerCase());
    if (emails.length) out.email = emails[0];
    lines.forEach((l, i) => { if (EMAIL_RX.test(l)) used.add(i); EMAIL_RX.lastIndex = 0; });

    // Telefon / Mobil / Fax
    lines.forEach((l, i) => {
      const nums = l.match(PHONE_RX);
      if (!nums) return;
      const low = l.toLowerCase();
      nums.forEach(raw => {
        const digits = raw.replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15) return;
        if (/^\d{4,5}$/.test(raw.trim())) return;
        const n = cleanPhone(raw);
        used.add(i);
        if (/fax|f\s*[:.]/.test(low)) { if (!out.fax) out.fax = n; }
        else if (/mobil|handy|mobile|cell|\bm\s*[:.]/.test(low) || isMobileNumber(n)) { if (!out.mobile) out.mobile = n; }
        else if (!out.phone) out.phone = n;
        else if (!out.mobile && isMobileNumber(n)) out.mobile = n;
      });
    });

    // Webseite
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.includes('@')) continue;
      const m = l.match(URL_RX);
      if (m) { out.website = m[1].replace(/^https?:\/\//, ''); used.add(i); break; }
    }
    if (!out.website && out.email) {
      const dom = out.email.split('@')[1];
      if (dom && !/gmail|gmx|web\.de|t-online|yahoo|outlook|hotmail|icloud|aol|freenet/.test(dom)) out.website = 'www.' + dom;
    }

    // Adresse
    lines.forEach((l, i) => {
      if (!out.zip) {
        const z = l.match(ZIP_CITY_RX);
        if (z && !/^\+|tel|fon|fax|mobil/i.test(l)) {
          out.zip = z[1]; out.city = z[2].replace(/\s+(Tel|Fon|Fax|Mobil).*$/i, '').trim(); used.add(i);
          const before = l.slice(0, z.index).replace(/[,|·•]\s*$/, '').trim();
          if (before && !out.street) out.street = before;
        }
      }
      if (!out.street) {
        const s = l.match(STREET_RX);
        if (s) { out.street = s[1].trim(); used.add(i); }
      }
    });
    if (!out.street && out.zip) {
      lines.forEach((l, i) => { if (!out.street && !used.has(i) && STREET_RX2.test(l)) { out.street = l.match(STREET_RX2)[1]; used.add(i); } });
    }
    if (/\b(Österreich|Austria)\b/i.test(text) || /\bA-\d{4}\b/.test(text)) out.country = 'Österreich';
    else if (/\b(Schweiz|Switzerland)\b/i.test(text) || /\bCH-\d{4}\b/.test(text)) out.country = 'Schweiz';
    else if (out.zip && out.zip.length === 5) out.country = 'Deutschland';

    // Firma, Position, Name
    const rest = lines.map((l, i) => ({ l, i })).filter(o => !used.has(o.i));
    for (const o of rest) { if (!out.company && COMPANY_RX.test(o.l)) { out.company = o.l; used.add(o.i); } }
    for (const o of rest) { if (!used.has(o.i) && !out.title && TITLE_RX.test(o.l)) { out.title = o.l; used.add(o.i); } }

    const nameCand = rest.filter(o => !used.has(o.i)).find(o => {
      const w = o.l.replace(/^(Dr\.|Prof\.|Dipl\.-?\w*\.?|Mag\.|Ing\.)\s*/g, '').split(/\s+/);
      return w.length >= 2 && w.length <= 4 && !/\d/.test(o.l) && w.every(x => /^[A-ZÄÖÜ][a-zäöüß'\-.]+$|^[A-ZÄÖÜ]\.$|^(von|van|de|zu|der|den)$/.test(x));
    });
    if (nameCand) {
      used.add(nameCand.i);
      const parts = nameCand.l.split(/\s+/);
      const prefix = [];
      while (parts.length > 2 && /^(Dr\.|Prof\.|Dipl\.|Mag\.|Ing\.)/.test(parts[0])) prefix.push(parts.shift());
      out.lastName = parts.pop();
      while (parts.length > 1 && /^(von|van|de|zu|der|den)$/.test(parts[parts.length - 1])) out.lastName = parts.pop() + ' ' + out.lastName;
      out.firstName = parts.join(' ');
      if (prefix.length) out.note = prefix.join(' ');
    }
    if (!out.lastName && out.email) {
      const local = out.email.split('@')[0];
      const p = local.split(/[._-]/);
      if (p.length === 2 && p.every(x => x.length > 1)) {
        out.firstName = p[0][0].toUpperCase() + p[0].slice(1);
        out.lastName = p[1][0].toUpperCase() + p[1].slice(1);
      }
    }
    if (!out.company) {
      const c = rest.find(o => !used.has(o.i) && o.l.length > 2 && !/\d{3,}/.test(o.l));
      if (c) { out.company = c.l; used.add(c.i); }
    }
    return out;
  }

  root.parseCardText = parseCardText;
  if (typeof module !== 'undefined') module.exports = { parseCardText };
})(typeof window !== 'undefined' ? window : globalThis);
