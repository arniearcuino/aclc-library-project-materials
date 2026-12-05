/**
 * Smart ID Parser Client Service
 * Prefers Python /api/parse-id backend when running over HTTP, with offline JS fallback.
 */
(function (root) {
  'use strict';

  const SUFFIX_MAP = {
    JR: 'Jr.',
    'JR.': 'Jr.',
    SR: 'Sr.',
    'SR.': 'Sr.',
    II: 'II',
    III: 'III',
    IV: 'IV',
    V: 'V',
    VI: 'VI',
  };

  const MULTI_WORD_SURNAMES = new Set([
    'DE LA CRUZ',
    'DELA CRUZ',
    'DE LOS SANTOS',
    'DELOS SANTOS',
    'DE LOS REYES',
    'DELOS REYES',
    'DE GUZMAN',
    'DE LEON',
    'DE JESUS',
    'DE CASTRO',
    'DE VERA',
    'DE MESA',
    'DE ASIS',
    'DEL ROSARIO',
    'DELA ROSA',
    'DE LA ROSA',
    'DELA TORRE',
    'DE LA TORRE',
    'DELA PENA',
    'DELA PEÑA',
    'SAN JUAN',
    'SAN JOSE',
    'SAN MIGUEL',
    'SAN ANTONIO',
    'SAN PEDRO',
    'STA. MARIA',
    'STA MARIA',
    'SANTA MARIA',
    'STA. ANA',
    'SANTA ANA',
    'STO. DOMINGO',
    'SANTO DOMINGO',
  ]);

  const SURNAME_PARTICLES = new Set([
    'DE',
    'DEL',
    'DELA',
    'DELOS',
    'LA',
    'LAS',
    'LOS',
    'SAN',
    'SANTA',
    'SANTO',
    'STA',
    'STA.',
    'STO',
    'STO.',
  ]);

  function titleToken(tok) {
    const clean = String(tok || '').trim();
    if (!clean) return '';
    const upper = clean.toUpperCase();
    if (SUFFIX_MAP[upper]) return SUFFIX_MAP[upper];
    if (/^[A-Za-z]\.?$/.test(clean)) return `${clean[0].toUpperCase()}.`;
    if (clean.includes('-')) {
      return clean
        .split('-')
        .filter(Boolean)
        .map(titleToken)
        .join('-');
    }
    return clean[0].toUpperCase() + clean.slice(1).toLowerCase();
  }

  function titlePhrase(str) {
    return String(str || '')
      .split(/\s+/)
      .filter(Boolean)
      .map(titleToken)
      .join(' ');
  }

  function extractSuffix(tokens) {
    if (!tokens.length) return { tokens, suffix: '' };
    const last = tokens[tokens.length - 1].toUpperCase().replace(/,$/, '');
    if (SUFFIX_MAP[last]) {
      return { tokens: tokens.slice(0, -1), suffix: SUFFIX_MAP[last] };
    }
    return { tokens, suffix: '' };
  }

  function splitFirstMiddle(tokens) {
    if (!tokens.length) return { firstName: '', middleName: '' };
    if (tokens.length === 1) return { firstName: titleToken(tokens[0]), middleName: '' };
    const last = tokens[tokens.length - 1];
    if (/^[A-Za-z]\.?$/.test(last)) {
      return {
        firstName: titlePhrase(tokens.slice(0, -1).join(' ')),
        middleName: titleToken(last),
      };
    }
    return { firstName: titlePhrase(tokens.join(' ')), middleName: '' };
  }

  function parseIdLocal(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return { ok: false, error: 'Paste or scan ID text first.' };

    const idMatch =
      text.match(/(?:STUDENT\s*(?:ID|NO\.?)|EMP(?:LOYEE)?\s*(?:ID|NO\.?)|ID\s*(?:NO\.?)?)\s*[:#-]?\s*([A-Z0-9]{2,6}-\d{3,6}|\d{4}-\d{3,6})/i) ||
      text.match(/\b(\d{4}-\d{3,6})\b/) ||
      text.match(/\b((?:EMP|FAC|STU)-\d{3,6})\b/i);
    const studentId = idMatch ? idMatch[1].toUpperCase() : '';

    let department = null;
    if (/\bBSIT\b|INFORMATION\s+TECHNOLOGY/i.test(text)) department = 'BSIT';
    else if (/\bBSBA\b|BUSINESS\s+ADMINISTRATION/i.test(text)) department = 'BSBA';
    else if (/\bBSED\b|SECONDARY\s+EDUCATION/i.test(text)) department = 'BSED';
    else if (/\b(?:FACULTY|INSTRUCTOR|PROFESSOR|TEACHER)\b/i.test(text)) department = 'Faculty';

    const noiseRe = /^(?:aclc(?:\s+college)?(?:\s+ormoc(?:\s+city)?)?|ormoc\s+city|republic\s+of\s+the\s+philippines|library\s+(?:card|id)|student\s+(?:id|identification)\s*(?:card)?|employee\s+id(?:\s+card)?|valid\s+(?:until|thru).*|[sa]\.?\s*y\.?\s*\d{4}\s*-\s*\d{4}|campus.*)$/i;
    const lines = text
      .split(/[\r\n]+/)
      .map((l) => l.trim())
      .filter((l) => l && !noiseRe.test(l))
      .map((l) =>
        l
          .replace(/^(?:name|full\s*name|student\s*name|borrower)\s*[:\-]\s*/i, '')
          .replace(studentId ? new RegExp(studentId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig') : /$^/, ' ')
          .replace(/\b(?:BSIT|BSBA|BSED|FACULTY|INSTRUCTOR|PROFESSOR|INFORMATION\s+TECHNOLOGY|BUSINESS\s+ADMINISTRATION|SECONDARY\s+EDUCATION)\b/gi, ' ')
          .replace(/\b(?:STUDENT|EMP(?:LOYEE)?)\s*(?:ID|NO\.?)\s*[:#-]?\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter((l) => /[A-Za-z]{2,}/.test(l));

    const candidate = lines.find((l) => l.includes(',') && l.split(/\s+/).length >= 2) || lines.find((l) => l.split(/\s+/).length >= 2) || lines[0] || '';

    let firstName = '';
    let middleName = '';
    let lastName = '';
    let suffix = '';

    if (candidate.includes(',')) {
      const parts = candidate.split(',').map((p) => p.trim()).filter(Boolean);
      lastName = titlePhrase(parts[0] || '');
      const rest = extractSuffix((parts.slice(1).join(' ') || '').split(/\s+/).filter(Boolean));
      suffix = rest.suffix;
      const fm = splitFirstMiddle(rest.tokens);
      firstName = fm.firstName;
      middleName = fm.middleName;
    } else if (candidate) {
      const extracted = extractSuffix(candidate.split(/\s+/).filter(Boolean));
      suffix = extracted.suffix;
      const tokens = extracted.tokens;
      const upper = tokens.map((t) => t.toUpperCase());
      let surnameLen = 1;
      for (const width of [3, 2]) {
        if (upper.length > width && MULTI_WORD_SURNAMES.has(upper.slice(-width).join(' '))) {
          surnameLen = width;
          break;
        }
      }
      if (surnameLen === 1 && upper.length >= 3 && SURNAME_PARTICLES.has(upper[upper.length - 2])) {
        surnameLen = 2;
      }
      const fm = splitFirstMiddle(tokens.slice(0, tokens.length - surnameLen));
      firstName = fm.firstName;
      middleName = fm.middleName;
      lastName = titlePhrase(tokens.slice(tokens.length - surnameLen).join(' '));
    }

    const given = [firstName, middleName].filter(Boolean).join(' ');
    const fullName = lastName && given ? `${lastName}, ${given}${suffix ? ` ${suffix}` : ''}` : given || lastName;

    return {
      ok: Boolean(fullName || studentId),
      student_id: studentId,
      first_name: firstName,
      middle_name: middleName,
      last_name: lastName,
      suffix,
      full_name: fullName,
      department,
      source: 'local-js',
    };
  }

  function isBackendApiAvailable() {
    const cfgUrl = root.ACLCLibrary?.config?.pythonApiUrl || '';
    if (cfgUrl) return true;
    if (typeof document !== 'undefined' && /(?:^|;\s*)aclc_bridge=1(?:;|$)/.test(document.cookie || '')) {
      return true;
    }
    return false;
  }

  function getApiBase() {
    const cfgUrl = root.ACLCLibrary?.config?.pythonApiUrl || '';
    if (cfgUrl) return cfgUrl.replace(/\/$/, '');
    if (typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
      return window.location.origin;
    }
    return '';
  }

  async function parseId({ text = '', imageBase64 = '' }) {
    const base = getApiBase();
    if (base && isBackendApiAvailable() && typeof fetch === 'function') {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
      try {
        const token =
          (root.ACLCLibrary && root.ACLCLibrary.db && root.ACLCLibrary.db.getAuthToken && root.ACLCLibrary.db.getAuthToken()) || '';
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(`${base}/api/parse-id`, {
          method: 'POST',
          headers,
          body: JSON.stringify(imageBase64 ? { image_base64: imageBase64 } : { text }),
          signal: controller ? controller.signal : undefined,
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          return { ...data, source: 'python-api' };
        }
        if (imageBase64 && data && data.error) {
          return data;
        }
      } catch (_) {
        // Fall through to local JS parser
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    if (imageBase64 && !text) {
      return {
        ok: false,
        error: 'Image OCR requires the local Python server with pytesseract. Paste ID text below instead.',
      };
    }

    return parseIdLocal(text);
  }

  const api = { parseId, parseIdLocal };
  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.idParser = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
