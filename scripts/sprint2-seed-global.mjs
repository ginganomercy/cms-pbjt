#!/usr/bin/env node
/**
 * @file sprint2-seed-global.mjs
 * @description Idempotent Directus schema & seed bootstrap for Sprint 2:
 *   - Singleton `site_settings` (Header announcement ticker)
 *   - Singleton `pmb_settings` (PMB year, brochures, links, summaries)
 *   - Collection `biaya_kuliah` (Tuition fee breakdown cards)
 *
 * Usage (Bun or Node 18+):
 *   DIRECTUS_URL=https://cms.pbjt.ac.id \
 *   DIRECTUS_ADMIN_EMAIL=admin@pbjt.ac.id \
 *   DIRECTUS_ADMIN_PASSWORD=... \
 *   bun run cms/scripts/sprint2-seed-global.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUEST_TIMEOUT_MS = 20000;
const CUSTOM_USER_AGENT = 'PBJT-CMS-Bootstrap/1.0';
const MAX_RETRY_ATTEMPTS = 2;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PBJT_ASTRO_PUBLIC = path.resolve(__dirname, '../../pbjt-astro/public');

const DIRECTUS_URL = (process.env.DIRECTUS_URL || 'https://cms.pbjt.ac.id').replace(/\/+$/, '');
const ADMIN_EMAIL = process.env.DIRECTUS_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.DIRECTUS_ADMIN_PASSWORD;
const STATIC_TOKEN = process.env.DIRECTUS_TOKEN;

/**
 * Execute HTTP request to Directus API with timeout and structured error reporting.
 * @param {string} endpoint
 * @param {RequestInit & { token?: string }} [options]
 * @returns {Promise<any>}
 */
async function apiRequest(endpoint, options = {}) {
  const { token, headers = {}, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const reqHeaders = {
      'User-Agent': CUSTOM_USER_AGENT,
      ...headers,
    };
    if (token) {
      reqHeaders.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${DIRECTUS_URL}${endpoint}`, {
      ...rest,
      headers: reqHeaders,
      signal: controller.signal,
    });

    const text = await res.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text.slice(0, 300) };
      }
    }

    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} on ${options.method || 'GET'} ${endpoint}: ${JSON.stringify(parsed)}`);
      err.status = res.status;
      err.payload = parsed;
      throw err;
    }

    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Authenticate with Directus using static token or email/password.
 * @returns {Promise<string>}
 */
async function authenticate() {
  if (STATIC_TOKEN) {
    return STATIC_TOKEN;
  }
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('Set DIRECTUS_TOKEN or both DIRECTUS_ADMIN_EMAIL and DIRECTUS_ADMIN_PASSWORD environment variables.');
  }
  const resp = await apiRequest('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (!resp?.data?.access_token) {
    throw new Error('Directus /auth/login did not return access_token');
  }
  return resp.data.access_token;
}

/**
 * Ensure a collection exists in Directus (create if missing).
 */
async function ensureCollection(token, collectionConfig) {
  const name = collectionConfig.collection;
  try {
    await apiRequest(`/collections/${name}`, { token });
    console.log(`[SKIP] Collection '${name}' already exists.`);
  } catch (err) {
    if (err.status !== 403 && err.status !== 404) {
      throw err;
    }
    await apiRequest('/collections', {
      method: 'POST',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(collectionConfig),
    });
    console.log(`[OK] Created collection '${name}'.`);
  }
}

/**
 * Ensure a field exists in a collection (create if missing).
 */
async function ensureField(token, collectionName, fieldConfig) {
  const fieldName = fieldConfig.field;
  try {
    await apiRequest(`/fields/${collectionName}/${fieldName}`, { token });
    console.log(`  [SKIP] Field '${collectionName}.${fieldName}' exists.`);
  } catch (err) {
    if (err.status !== 404) {
      throw err;
    }
    await apiRequest(`/fields/${collectionName}`, {
      method: 'POST',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fieldConfig),
    });
    console.log(`  [OK] Created field '${collectionName}.${fieldName}'.`);
  }
}

/**
 * Ensure M2O file relation is registered with directus_files.
 */
async function ensureFileRelation(token, collectionName, fieldName) {
  try {
    await apiRequest(`/relations/${collectionName}/${fieldName}`, { token });
    console.log(`  [SKIP] Relation '${collectionName}.${fieldName} -> directus_files' exists.`);
  } catch (err) {
    if (err.status !== 404) {
      throw err;
    }
    await apiRequest('/relations', {
      method: 'POST',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        collection: collectionName,
        field: fieldName,
        related_collection: 'directus_files',
        schema: {
          table: collectionName,
          column: fieldName,
          foreign_key_table: 'directus_files',
          foreign_key_column: 'id',
          on_update: 'NO ACTION',
          on_delete: 'SET NULL',
        },
        meta: {
          many_collection: collectionName,
          many_field: fieldName,
          one_collection: 'directus_files',
          one_deselect_action: 'nullify',
        },
      }),
    });
    console.log(`  [OK] Created relation '${collectionName}.${fieldName} -> directus_files'.`);
  }
}

/**
 * Upload a local asset file idempotently by filename_download.
 * @returns {Promise<string | null>} Directus file UUID or null if missing locally
 */
async function ensureUploadedAsset(token, relativePublicPath, title) {
  const fullPath = path.join(PBJT_ASTRO_PUBLIC, relativePublicPath);
  const filename = path.basename(fullPath);

  try {
    await fs.access(fullPath);
  } catch {
    console.warn(`  [WARN] Local asset not found, skipping upload: ${fullPath}`);
    return null;
  }

  const existing = await apiRequest(
    `/files?filter[filename_download][_eq]=${encodeURIComponent(filename)}&limit=1`,
    { token }
  );
  if (Array.isArray(existing?.data) && existing.data.length > 0) {
    console.log(`  [SKIP] Asset '${filename}' already uploaded (id=${existing.data[0].id}).`);
    return existing.data[0].id;
  }

  const fileBuffer = await fs.readFile(fullPath);
  const ext = path.extname(filename).toLowerCase();
  const mimeMap = {
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.pdf': 'application/pdf',
  };
  const contentType = mimeMap[ext] || 'application/octet-stream';

  const form = new FormData();
  form.append('title', title);
  form.append('file', new Blob([fileBuffer], { type: contentType }), filename);

  for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
    try {
      const uploaded = await apiRequest('/files', {
        method: 'POST',
        token,
        body: form,
      });
      console.log(`  [OK] Uploaded '${filename}' -> id=${uploaded.data.id}`);
      return uploaded.data.id;
    } catch (err) {
      if (attempt === MAX_RETRY_ATTEMPTS) throw err;
      console.warn(`  [RETRY] Upload '${filename}' attempt ${attempt} failed: ${err.message}`);
    }
  }
  return null;
}

async function setupSiteSettings(token) {
  await ensureCollection(token, {
    collection: 'site_settings',
    meta: {
      collection: 'site_settings',
      singleton: true,
      icon: 'campaign',
      note: 'Pengaturan global situs (Ticker Pengumuman Header)',
    },
    schema: { name: 'site_settings' },
  });

  const fields = [
    {
      field: 'ticker_active',
      type: 'boolean',
      schema: { default_value: true, is_nullable: false },
      meta: {
        interface: 'boolean',
        display: 'boolean',
        options: { label: 'Tampilkan Pengumuman Ticker di Header' },
        sort: 1,
      },
    },
    {
      field: 'ticker_badge',
      type: 'string',
      schema: { max_length: 40, is_nullable: false, default_value: 'Pengumuman!' },
      meta: {
        interface: 'input',
        required: true,
        note: 'Label singkat di dalam kapsul oval kuning',
        sort: 2,
      },
    },
    {
      field: 'ticker_text',
      type: 'text',
      schema: { is_nullable: false },
      meta: {
        interface: 'input-multiline',
        required: true,
        note: 'Isi pengumuman berjalan di header situs',
        sort: 3,
      },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'site_settings', field);
  }

  // Seed singleton item only if empty
  const existing = await apiRequest('/items/site_settings', { token });
  if (!existing?.data || !existing.data.ticker_text) {
    await apiRequest('/items/site_settings', {
      method: 'PATCH',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker_active: true,
        ticker_badge: 'Pengumuman!',
        ticker_text:
          'Penerimaan Mahasiswa Baru Tahun Ajaran 2026/2027 Telah Resmi Dibuka! Segera Daftarkan Dirimu, Gelombang Pertama Ditutup Bulan Ini!',
      }),
    });
    console.log('[OK] Seeded initial site_settings.');
  } else {
    console.log('[SKIP] site_settings already populated.');
  }
}

async function setupPmbSettings(token) {
  await ensureCollection(token, {
    collection: 'pmb_settings',
    meta: {
      collection: 'pmb_settings',
      singleton: true,
      icon: 'school',
      note: 'Konfigurasi halaman PMB, brosur depan/belakang, dan tautan pendaftaran',
    },
    schema: { name: 'pmb_settings' },
  });

  const fileFields = [
    { name: 'poster_depan_webp', iface: 'file-image', note: 'Poster PMB depan format WebP', sort: 4 },
    { name: 'poster_depan_png', iface: 'file-image', note: 'Poster PMB depan format PNG (fallback/download)', sort: 5 },
    { name: 'poster_belakang_webp', iface: 'file-image', note: 'Poster PMB belakang format WebP', sort: 6 },
    { name: 'poster_belakang_png', iface: 'file-image', note: 'Poster PMB belakang format PNG (fallback/download)', sort: 7 },
    { name: 'guide_pdf', iface: 'file', note: 'Dokumen PDF Panduan PMB', sort: 13 },
  ];

  const scalarFields = [
    {
      field: 'academic_year',
      type: 'string',
      schema: { max_length: 20, is_nullable: false, default_value: '2026/2027' },
      meta: { interface: 'input', required: true, sort: 1 },
    },
    {
      field: 'hero_badge_label',
      type: 'string',
      schema: { max_length: 40, is_nullable: false, default_value: 'PMB 2026' },
      meta: { interface: 'input', required: true, sort: 2 },
    },
    {
      field: 'hero_badge_text',
      type: 'string',
      schema: { max_length: 100, is_nullable: false, default_value: 'Pendaftaran Resmi Dibuka' },
      meta: { interface: 'input', required: true, sort: 3 },
    },
    {
      field: 'summary_depan',
      type: 'json',
      schema: { is_nullable: true },
      meta: {
        interface: 'list',
        special: ['cast-json'],
        options: {
          template: '{{item}}',
          fields: [{ field: 'item', name: 'Poin Ringkasan', type: 'string', meta: { interface: 'input', width: 'full' } }],
        },
        note: 'Daftar poin ringkasan sisi depan brosur',
        sort: 8,
      },
    },
    {
      field: 'summary_belakang',
      type: 'json',
      schema: { is_nullable: true },
      meta: {
        interface: 'list',
        special: ['cast-json'],
        options: {
          template: '{{item}}',
          fields: [{ field: 'item', name: 'Poin Ringkasan', type: 'string', meta: { interface: 'input', width: 'full' } }],
        },
        note: 'Daftar poin ringkasan sisi belakang brosur',
        sort: 9,
      },
    },
    {
      field: 'registration_url',
      type: 'string',
      schema: { max_length: 255, is_nullable: false, default_value: 'https://pmb.pbjt.ac.id' },
      meta: { interface: 'input', required: true, sort: 10 },
    },
    {
      field: 'wa_admin_url',
      type: 'string',
      schema: { max_length: 500, is_nullable: true },
      meta: { interface: 'input', sort: 11 },
    },
    {
      field: 'wa_finance_url',
      type: 'string',
      schema: { max_length: 500, is_nullable: true },
      meta: { interface: 'input', sort: 12 },
    },
  ];

  for (const field of scalarFields) {
    await ensureField(token, 'pmb_settings', field);
  }

  for (const f of fileFields) {
    await ensureField(token, 'pmb_settings', {
      field: f.name,
      type: 'uuid',
      schema: {
        is_nullable: true,
        foreign_key_table: 'directus_files',
        foreign_key_column: 'id',
        on_update: 'NO ACTION',
        on_delete: 'SET NULL',
      },
      meta: {
        interface: f.iface,
        special: ['file'],
        display: f.iface === 'file-image' ? 'image' : 'file',
        note: f.note,
        sort: f.sort,
      },
    });
    await ensureFileRelation(token, 'pmb_settings', f.name);
  }

  const existing = await apiRequest('/items/pmb_settings', { token });
  if (!existing?.data || !existing.data.academic_year) {
    const depanWebp = await ensureUploadedAsset(token, 'image/pmb/poster_pmb_2026_depan.webp', 'Poster PMB 2026 Depan (WebP)');
    const depanPng = await ensureUploadedAsset(token, 'image/pmb/poster_pmb_2026_depan.png', 'Poster PMB 2026 Depan (PNG)');
    const belakangWebp = await ensureUploadedAsset(token, 'image/pmb/poster_pmb_2026_belakang.webp', 'Poster PMB 2026 Belakang (WebP)');
    const belakangPng = await ensureUploadedAsset(token, 'image/pmb/poster_pmb_2026_belakang.png', 'Poster PMB 2026 Belakang (PNG)');
    const guidePdf = await ensureUploadedAsset(token, 'dokumen/panduan-pmb.pdf', 'Panduan PMB Politeknik Baja Tegal (PDF)');

    await apiRequest('/items/pmb_settings', {
      method: 'PATCH',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        academic_year: '2026/2027',
        hero_badge_label: 'PMB 2026',
        hero_badge_text: 'Pendaftaran Resmi Dibuka',
        poster_depan_webp: depanWebp,
        poster_depan_png: depanPng,
        poster_belakang_webp: belakangWebp,
        poster_belakang_png: belakangPng,
        guide_pdf: guidePdf,
        summary_depan: [
          { item: 'Alur 6 Langkah Mudah Pendaftaran Online (pmb.pbjt.ac.id)' },
          { item: 'Program Potongan Biaya SPI 50% dari Rp 6.000.000 menjadi Rp 3.000.000' },
          { item: 'Jadwal 4 Gelombang Pendaftaran (Oktober 2025 s.d. September 2026)' },
          { item: 'Persyaratan Berkas Pendaftaran SMA/SMK/MA/Sederajat' },
          { item: 'Informasi Lokasi Kampus 1 (Dukuhwaru) & Kampus 2 (Slawi)' },
        ],
        summary_belakang: [
          { item: 'Rincian Biaya Kuliah: Registrasi Rp 200.000, Daftar Ulang Rp 3.000.000, UKT Rp 5.550.000' },
          { item: 'Biaya UKT sudah termasuk SPI, LDK, KKL, Magang, TA, dan Wisuda (all-in)' },
          { item: 'Program Studi Terakreditasi BAIK: D3 Teknik Informatika, Mesin, Otomotif, Elektronika Industri' },
          { item: 'Unit Kegiatan Mahasiswa (UKM): BEM, FOSIL, Badminton, Futsal, Bajapala, Rohis, Racana, Paduan Suara, HMTI' },
          { item: 'Program Beasiswa SPP 1 Tahun, KIP-Kuliah, dan Kelas Bahasa Jepang / Magang Taiwan' },
        ],
        registration_url: 'https://pmb.pbjt.ac.id',
        wa_admin_url:
          'https://wa.me/6282325580008?text=Halo%20Admin%20PMB%20Politeknik%20Baja%20Tegal,%20saya%20ingin%20bertanya%20tentang%20pendaftaran%20mahasiswa%20baru.',
        wa_finance_url:
          'https://wa.me/6285742820993?text=Halo%20Bagian%20Keuangan%20Politeknik%20Baja%20Tegal,%20saya%20ingin%20konfirmasi%20pembayaran%20PMB.',
      }),
    });
    console.log('[OK] Seeded initial pmb_settings & uploaded brochure assets.');
  } else {
    console.log('[SKIP] pmb_settings already populated.');
  }
}

async function setupBiayaKuliah(token) {
  await ensureCollection(token, {
    collection: 'biaya_kuliah',
    meta: {
      collection: 'biaya_kuliah',
      singleton: false,
      icon: 'payments',
      sort_field: 'urutan',
      note: 'Rincian komponen biaya perkuliahan PBJT',
    },
    schema: { name: 'biaya_kuliah' },
  });

  const fields = [
    {
      field: 'status',
      type: 'string',
      schema: { max_length: 20, is_nullable: false, default_value: 'draft' },
      meta: {
        interface: 'select-dropdown',
        required: true,
        options: {
          choices: [
            { text: 'Draft (Belum Tayang)', value: 'draft' },
            { text: 'Published (Tayang di Web)', value: 'published' },
          ],
        },
        sort: 1,
      },
    },
    {
      field: 'urutan',
      type: 'integer',
      schema: { is_nullable: false, default_value: 1 },
      meta: { interface: 'input', required: true, sort: 2 },
    },
    {
      field: 'judul',
      type: 'string',
      schema: { max_length: 120, is_nullable: false },
      meta: { interface: 'input', required: true, sort: 3 },
    },
    {
      field: 'deskripsi',
      type: 'string',
      schema: { max_length: 255, is_nullable: false },
      meta: { interface: 'input', required: true, sort: 4 },
    },
    {
      field: 'nominal_text',
      type: 'string',
      schema: { max_length: 60, is_nullable: false },
      meta: { interface: 'input', required: true, sort: 5 },
    },
    {
      field: 'nominal_subtext',
      type: 'string',
      schema: { max_length: 60, is_nullable: true },
      meta: { interface: 'input', sort: 6 },
    },
    {
      field: 'is_highlighted',
      type: 'boolean',
      schema: { default_value: false, is_nullable: false },
      meta: {
        interface: 'boolean',
        options: { label: 'Gunakan Kartu Highlight Gradasi Biru (Khusus UKT)' },
        sort: 7,
      },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'biaya_kuliah', field);
  }

  const existing = await apiRequest('/items/biaya_kuliah?limit=1', { token });
  if (!Array.isArray(existing?.data) || existing.data.length === 0) {
    const seedRows = [
      {
        status: 'published',
        urutan: 1,
        judul: 'Biaya Registrasi',
        deskripsi: 'Pendaftaran awal mahasiswa baru.',
        nominal_text: 'Rp 200.000',
        nominal_subtext: '',
        is_highlighted: false,
      },
      {
        status: 'published',
        urutan: 2,
        judul: 'Daftar Ulang',
        deskripsi: 'Minimum pembayaran di awal masuk.',
        nominal_text: 'Rp 3.000.000',
        nominal_subtext: '',
        is_highlighted: false,
      },
      {
        status: 'published',
        urutan: 3,
        judul: 'UKT (Uang Kuliah Tunggal)',
        deskripsi: 'Berlaku untuk semua program studi tiap semesternya.',
        nominal_text: 'Rp 5.550.000',
        nominal_subtext: '/ Tiap Semester',
        is_highlighted: true,
      },
    ];
    await apiRequest('/items/biaya_kuliah', {
      method: 'POST',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(seedRows),
    });
    console.log('[OK] Seeded 3 initial biaya_kuliah items.');
  } else {
    console.log('[SKIP] biaya_kuliah already has items.');
  }
}

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const token = await authenticate();
  console.log('[OK] Authenticated.');

  await setupSiteSettings(token);
  await setupPmbSettings(token);
  await setupBiayaKuliah(token);

  console.log('\nSprint 2 bootstrap & seed completed successfully.');
}

main().catch((err) => {
  console.error('\n[FATAL] Sprint 2 bootstrap failed:', err.message);
  process.exit(1);
});
