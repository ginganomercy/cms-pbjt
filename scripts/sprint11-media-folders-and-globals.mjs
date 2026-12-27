#!/usr/bin/env node
/**
 * @file sprint11-media-folders-and-globals.mjs
 * @description Idempotent Directus Studio organization & global expansion for Sprint 11:
 *   1. Creates 7 structured folders in Directus Media Library (`directus_folders`)
 *   2. Expands `site_settings` (branding logos, Hero Beranda image & copy, footer/contact)
 *   3. Expands `pmb_settings` (optional hero banner image & structured wave schedule JSON)
 *   4. Configures clean Indonesian Studio labels, icons, sort order, and table presets
 */

import {
  DIRECTUS_URL,
  MEDIA_FOLDER_NAMES,
  apiRequest,
  authenticate,
  ensureCollectionMeta,
  ensureCollectionPreset,
  ensureField,
  ensureFileRelation,
  ensureFolder,
  ensureUploadedAsset,
} from './lib/directus-admin.mjs';

const DEFAULT_JADWAL_GELOMBANG = [
  { gelombang: 'Gelombang 1', periode: 'Oktober - Desember 2025' },
  { gelombang: 'Gelombang 2', periode: 'Januari - Maret 2026' },
  { gelombang: 'Gelombang 3', periode: 'April - Juni 2026' },
  { gelombang: 'Gelombang 4', periode: 'Juli - September 2026' },
];

function dividerField(field, title, icon, sort) {
  return {
    field,
    type: 'alias',
    schema: null,
    meta: {
      interface: 'presentation-divider',
      special: ['alias', 'no-data'],
      options: {
        title,
        icon,
        color: '#2563EB',
      },
      sort,
    },
  };
}

function makeTranslations(label, singular) {
  return [
    { language: 'en-US', translation: label, singular, plural: label },
    { language: 'id-ID', translation: label, singular, plural: label },
  ];
}

async function setupMediaFolders(token) {
  console.log('\n--- 1. Organizing Media Library Folders ---');
  const folderIds = {};
  for (const [key, folderName] of Object.entries(MEDIA_FOLDER_NAMES)) {
    folderIds[key] = await ensureFolder(token, folderName);
  }
  return folderIds;
}

async function expandSiteSettings(token, globalFolderId) {
  console.log('\n--- 2. Expanding site_settings (Branding, Hero Beranda, Footer) ---');

  const fileFields = [
    { field: 'logo_header', note: 'Logo kampus pada Navbar Header (default /logo-pbjt-s.png)', sort: 12 },
    { field: 'logo_footer', note: 'Logo kampus pada Footer situs', sort: 13 },
    { field: 'default_og_image', note: 'Gambar preview default saat link dibagikan (WhatsApp / Sosmed)', sort: 14 },
    { field: 'hero_image', note: 'Opsional: Foto latar Hero Beranda (otomatis diberi overlay gelap agar teks terbaca)', sort: 25 },
  ];

  const fields = [
    dividerField('divider_branding', 'Identitas & Logo Situs', 'palette', 10),
    {
      field: 'site_name',
      type: 'string',
      schema: { max_length: 120, is_nullable: true, default_value: 'Politeknik Baja Tegal' },
      meta: { interface: 'input', width: 'half', sort: 11 },
    },
    ...fileFields.slice(0, 3).map((f) => ({
      field: f.field,
      type: 'uuid',
      schema: {
        is_nullable: true,
        foreign_key_table: 'directus_files',
        foreign_key_column: 'id',
        on_update: 'NO ACTION',
        on_delete: 'SET NULL',
      },
      meta: {
        interface: 'file-image',
        special: ['file'],
        display: 'image',
        width: 'third',
        note: f.note,
        sort: f.sort,
      },
    })),

    dividerField('divider_hero', 'Hero Beranda Utama (/)', 'home', 20),
    {
      field: 'hero_title',
      type: 'string',
      schema: { max_length: 180, is_nullable: true, default_value: 'Bangun Masa Depan Bersama' },
      meta: { interface: 'input', width: 'half', note: 'Baris pertama judul besar di Beranda', sort: 21 },
    },
    {
      field: 'hero_highlight',
      type: 'string',
      schema: { max_length: 120, is_nullable: true, default_value: 'Politeknik Baja Tegal' },
      meta: { interface: 'input', width: 'half', note: 'Teks highlight warna emas di baris kedua judul', sort: 22 },
    },
    {
      field: 'hero_subtitle',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', width: 'full', note: 'Paragraf singkat di bawah judul Hero Beranda', sort: 23 },
    },
    {
      field: 'hero_image',
      type: 'uuid',
      schema: {
        is_nullable: true,
        foreign_key_table: 'directus_files',
        foreign_key_column: 'id',
        on_update: 'NO ACTION',
        on_delete: 'SET NULL',
      },
      meta: {
        interface: 'file-image',
        special: ['file'],
        display: 'image',
        width: 'full',
        note: fileFields[3].note,
        sort: 25,
      },
    },
    {
      field: 'hero_cta_primary_label',
      type: 'string',
      schema: { max_length: 80, is_nullable: true, default_value: 'Daftar Sekarang' },
      meta: { interface: 'input', width: 'half', sort: 26 },
    },
    {
      field: 'hero_cta_primary_url',
      type: 'string',
      schema: { max_length: 255, is_nullable: true, default_value: '/pmb' },
      meta: { interface: 'input', width: 'half', sort: 27 },
    },
    {
      field: 'hero_cta_secondary_label',
      type: 'string',
      schema: { max_length: 80, is_nullable: true, default_value: 'Jelajahi Kampus' },
      meta: { interface: 'input', width: 'half', sort: 28 },
    },
    {
      field: 'hero_cta_secondary_url',
      type: 'string',
      schema: { max_length: 255, is_nullable: true, default_value: '/profil-politeknik-baja-tegal' },
      meta: { interface: 'input', width: 'half', sort: 29 },
    },

    dividerField('divider_footer', 'Kontak & Footer Kampus', 'location_on', 40),
    {
      field: 'campus_address',
      type: 'string',
      schema: { max_length: 255, is_nullable: true, default_value: 'Jl. Raya Slawi-Jatibarang Km.7, Kec. Dukuhwaru, Kab. Tegal' },
      meta: { interface: 'input', width: 'full', sort: 41 },
    },
    {
      field: 'campus_phone',
      type: 'string',
      schema: { max_length: 60, is_nullable: true, default_value: '+62-283-456789' },
      meta: { interface: 'input', width: 'half', sort: 42 },
    },
    {
      field: 'campus_email',
      type: 'string',
      schema: { max_length: 120, is_nullable: true, default_value: 'info@pbjt.ac.id' },
      meta: { interface: 'input', width: 'half', sort: 43 },
    },
    {
      field: 'footer_tagline',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', width: 'full', sort: 44 },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'site_settings', field);
  }
  for (const f of fileFields) {
    await ensureFileRelation(token, 'site_settings', f.field);
  }

  // Non-destructive fill of null fields + optional logo upload when running from repo host
  const existing = await apiRequest('/items/site_settings', { token });
  const current = existing?.data || {};
  const logoId = await ensureUploadedAsset(
    token,
    '../public/logo-pbjt-s.png',
    'Logo Politeknik Baja Tegal',
    globalFolderId
  );

  const patch = {};
  if (!current.site_name) patch.site_name = 'Politeknik Baja Tegal';
  if (!current.hero_title) patch.hero_title = 'Bangun Masa Depan Bersama';
  if (!current.hero_highlight) patch.hero_highlight = 'Politeknik Baja Tegal';
  if (!current.hero_subtitle) {
    patch.hero_subtitle =
      'Mencetak generasi unggul, cerdas, inovatif dan berkarakter, serta siap menghadapi tantangan industri modern di era digital.';
  }
  if (!current.hero_cta_primary_label) patch.hero_cta_primary_label = 'Daftar Sekarang';
  if (!current.hero_cta_primary_url) patch.hero_cta_primary_url = '/pmb';
  if (!current.hero_cta_secondary_label) patch.hero_cta_secondary_label = 'Jelajahi Kampus';
  if (!current.hero_cta_secondary_url) patch.hero_cta_secondary_url = '/profil-politeknik-baja-tegal';
  if (!current.campus_address) {
    patch.campus_address = 'Jl. Raya Slawi-Jatibarang Km.7, Kec. Dukuhwaru, Kab. Tegal';
  }
  if (!current.campus_phone) patch.campus_phone = '+62-283-456789';
  if (!current.campus_email) patch.campus_email = 'info@pbjt.ac.id';
  if (!current.footer_tagline) {
    patch.footer_tagline =
      'Kampus vokasi modern yang mencetak SDM unggul, profesional, dan berdaya saing global di era industri digital.';
  }
  if (logoId) {
    if (!current.logo_header) patch.logo_header = logoId;
    if (!current.logo_footer) patch.logo_footer = logoId;
    if (!current.default_og_image) patch.default_og_image = logoId;
  }

  if (Object.keys(patch).length > 0) {
    await apiRequest('/items/site_settings', {
      method: 'PATCH',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    console.log('[OK] Populated new site_settings defaults without overwriting ticker.');
  } else {
    console.log('[SKIP] site_settings extended fields already populated.');
  }
}

async function expandPmbSettings(token) {
  console.log('\n--- 3. Expanding pmb_settings (Hero Banner & Jadwal Gelombang) ---');

  await ensureField(
    token,
    'pmb_settings',
    dividerField('divider_pmb_extra', 'Banner & Jadwal Gelombang Pendaftaran', 'event_note', 20)
  );
  await ensureField(token, 'pmb_settings', {
    field: 'hero_banner_image',
    type: 'uuid',
    schema: {
      is_nullable: true,
      foreign_key_table: 'directus_files',
      foreign_key_column: 'id',
      on_update: 'NO ACTION',
      on_delete: 'SET NULL',
    },
    meta: {
      interface: 'file-image',
      special: ['file'],
      display: 'image',
      note: 'Opsional: Banner tambahan di halaman /pmb',
      sort: 21,
    },
  });
  await ensureField(token, 'pmb_settings', {
    field: 'jadwal_gelombang_json',
    type: 'json',
    schema: { is_nullable: true },
    meta: {
      interface: 'list',
      note: 'Daftar 4 gelombang pendaftaran pada halaman /alur-pendaftaran',
      options: {
        template: '{{gelombang}} — {{periode}}',
        fields: [
          { field: 'gelombang', name: 'Gelombang', type: 'string', meta: { interface: 'input', width: 'half' } },
          { field: 'periode', name: 'Periode', type: 'string', meta: { interface: 'input', width: 'half' } },
        ],
      },
      sort: 22,
    },
  });
  await ensureFileRelation(token, 'pmb_settings', 'hero_banner_image');

  const existing = await apiRequest('/items/pmb_settings', { token });
  if (existing?.data && !existing.data.jadwal_gelombang_json) {
    await apiRequest('/items/pmb_settings', {
      method: 'PATCH',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jadwal_gelombang_json: DEFAULT_JADWAL_GELOMBANG }),
    });
    console.log('[OK] Populated default jadwal_gelombang_json in pmb_settings.');
  } else {
    console.log('[SKIP] pmb_settings jadwal_gelombang_json already populated.');
  }
}

async function applyStudioUiPolish(token) {
  console.log('\n--- 4. Applying Indonesian Studio Labels, Sort Order & Table Presets ---');

  const collectionUiConfigs = [
    {
      collection: 'posts',
      meta: {
        icon: 'article',
        sort: 1,
        display_template: '{{title}}',
        note: 'Kelola berita kampus, galeri artikel, dan status Draft/Published',
        translations: makeTranslations('Berita & Pengumuman', 'Berita'),
      },
      preset: {
        layout: 'tabular',
        layout_query: {
          tabular: {
            fields: ['status', 'title', 'category', 'published_at'],
            sort: ['-published_at'],
          },
        },
      },
    },
    {
      collection: 'dosen',
      meta: {
        icon: 'badge',
        sort: 4,
        display_template: '{{name}}',
        note: 'Direktori profil dan foto dosen Politeknik Baja Tegal',
        translations: makeTranslations('Direktori Dosen', 'Dosen'),
      },
      preset: {
        layout: 'tabular',
        layout_query: {
          tabular: {
            fields: ['urutan', 'name', 'jabatan', 'prodi', 'status'],
            sort: ['urutan'],
          },
        },
      },
    },
    {
      collection: 'fasilitas',
      meta: {
        icon: 'apartment',
        sort: 5,
        display_template: '{{title}}',
        note: 'Daftar laboratorium, bengkel, dan fasilitas kampus beserta galeri foto',
        translations: makeTranslations('Fasilitas Kampus', 'Fasilitas'),
      },
      preset: {
        layout: 'tabular',
        layout_query: {
          tabular: {
            fields: ['status', 'title', 'slug'],
            sort: ['title'],
          },
        },
      },
    },
    {
      collection: 'kegiatan_ukm',
      meta: {
        icon: 'groups',
        sort: 6,
        display_template: '{{title}}',
        note: 'Dokumentasi kegiatan Unit Kegiatan Mahasiswa (UKM)',
        translations: makeTranslations('Kegiatan UKM', 'Kegiatan UKM'),
      },
      preset: {
        layout: 'tabular',
        layout_query: {
          tabular: {
            fields: ['status', 'ukm_name', 'title'],
            sort: ['-id'],
          },
        },
      },
    },
    {
      collection: 'biaya_kuliah',
      meta: {
        icon: 'payments',
        sort: 10,
        display_template: '{{urutan}}. {{judul}} ({{nominal_text}})',
        note: 'Kartu rincian biaya registrasi, daftar ulang, dan UKT di /biaya-perkuliahan',
        translations: makeTranslations('Rincian Biaya Kuliah', 'Biaya Kuliah'),
      },
      preset: {
        layout: 'tabular',
        layout_query: {
          tabular: {
            fields: ['urutan', 'judul', 'nominal_text', 'is_highlighted', 'status'],
            sort: ['urutan'],
          },
        },
      },
    },
    {
      collection: 'pmb_settings',
      meta: {
        icon: 'school',
        sort: 11,
        note: 'Poster PMB depan/belakang, PDF panduan, tahun ajaran, link WA & pendaftaran',
        translations: makeTranslations('Pengaturan PMB', 'Pengaturan PMB'),
      },
    },
    {
      collection: 'site_settings',
      meta: {
        icon: 'tune',
        sort: 12,
        note: 'Ticker pengumuman, logo kampus, Hero Beranda, dan alamat/kontak footer',
        translations: makeTranslations('Pengaturan Global & Beranda', 'Pengaturan Global'),
      },
    },
  ];

  for (const cfg of collectionUiConfigs) {
    await ensureCollectionMeta(token, cfg.collection, cfg.meta);
    if (cfg.preset) {
      await ensureCollectionPreset(token, cfg.collection, cfg.preset);
    }
  }
}

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const token = await authenticate();
  console.log('[OK] Authenticated.');

  const folders = await setupMediaFolders(token);
  await expandSiteSettings(token, folders.GLOBAL_BRANDING);
  await expandPmbSettings(token);
  await applyStudioUiPolish(token);

  console.log('\nSprint 11 Media Folders, Global Branding, & Studio UI polish completed.');
}

main().catch((err) => {
  console.error('\n[FATAL] Sprint 11 setup failed:', err.message);
  process.exit(1);
});
