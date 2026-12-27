#!/usr/bin/env node
/**
 * @file sprint14-academic-and-org.mjs
 * @description Idempotent Directus schema setup for Sprint 14:
 *   - `prodi`: 4 Program Studi D3 (deskripsi, prospek, visi, misi, tujuan, strategi, sasaran, logo, hero, akreditasi)
 *   - `dokumen_akademik`: RPS & Modul Praktikum PDF per prodi & semester
 *   - `akreditasi_items`: Sertifikat Akreditasi Institusi & Prodi
 *   - `struktur_pimpinan`: Pimpinan (Direktur & Wadir), Staf BAAK, BAUK, & Tim KIP-Kuliah
 */

import {
  CLEAN_WYSIWYG_TOOLBAR,
  DIRECTUS_URL,
  authenticate,
  dividerField,
  ensureCollection,
  ensureCollectionPreset,
  ensureField,
  ensureFileRelation,
  makeTranslations,
  statusFieldConfig,
} from './lib/directus-admin.mjs';

const PRODI_SLUG_CHOICES = [
  { text: 'D3 Teknik Informatika', value: 'd3-teknik-informatika' },
  { text: 'D3 Teknik Mesin', value: 'd3-teknik-mesin' },
  { text: 'D3 Teknik Otomotif', value: 'd3-teknik-otomotif' },
  { text: 'D3 Teknik Elektronika Industri', value: 'd3-teknik-elektronika-industri' },
];

function wysiwygField(field, note, sort) {
  return {
    field,
    type: 'text',
    schema: { is_nullable: true },
    meta: {
      interface: 'input-rich-text-html',
      width: 'full',
      note,
      options: { toolbar: CLEAN_WYSIWYG_TOOLBAR },
      sort,
    },
  };
}

function imageField(field, note, sort, required = false, width = 'third') {
  return {
    field,
    type: 'uuid',
    schema: {
      is_nullable: !required,
      foreign_key_table: 'directus_files',
      foreign_key_column: 'id',
      on_update: 'NO ACTION',
      on_delete: required ? 'CASCADE' : 'SET NULL',
    },
    meta: {
      interface: 'file-image',
      special: ['file'],
      display: 'image',
      required,
      width,
      note,
      sort,
    },
  };
}

async function setupProdi(token) {
  await ensureCollection(token, {
    collection: 'prodi',
    meta: {
      collection: 'prodi',
      singleton: false,
      icon: 'engineering',
      sort: 8,
      sort_field: 'urutan',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'draft',
      display_template: '{{urutan}}. {{name}}',
      note: 'Profil lengkap 4 Program Studi D3, visi misi, prospek kerja, logo, dan gambar sertifikat',
      translations: makeTranslations('Program Studi (D3)', 'Program Studi'),
    },
    schema: { name: 'prodi' },
  });

  const fields = [
    dividerField('divider_prodi_info', 'Identitas Program Studi', 'school', 1),
    statusFieldConfig(2, 'published'),
    {
      field: 'urutan',
      type: 'integer',
      schema: { is_nullable: false, default_value: 1 },
      meta: { interface: 'input', width: 'half', sort: 3 },
    },
    {
      field: 'name',
      type: 'string',
      schema: { max_length: 180, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'half', sort: 4 },
    },
    {
      field: 'short_name',
      type: 'string',
      schema: { max_length: 100, is_nullable: true },
      meta: { interface: 'input', width: 'half', sort: 5 },
    },
    {
      field: 'slug',
      type: 'string',
      schema: { max_length: 220, is_nullable: false, is_unique: true },
      meta: {
        interface: 'input',
        required: true,
        width: 'full',
        note: 'Slug URL resmi (jangan diubah agar link menu tidak putus)',
        options: { slug: true, trim: true },
        sort: 6,
      },
    },
    {
      field: 'deskripsi_singkat',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', width: 'full', note: 'Ringkasan singkat di kartu Beranda', sort: 7 },
    },

    dividerField('divider_prodi_media', 'Logo, Banner, & Sertifikat Akreditasi Prodi', 'photo_library', 10),
    imageField('logo', 'Logo Program Studi', 11, false, 'third'),
    imageField('hero_image', 'Opsional: Banner Header Prodi', 12, false, 'third'),
    imageField('akreditasi_image', 'Gambar Sertifikat Akreditasi Prodi', 13, false, 'third'),

    dividerField('divider_prodi_detail', 'Visi, Misi, Prospek Kerja, & Kurikulum', 'article', 20),
    wysiwygField('deskripsi', 'Deskripsi lengkap program studi', 21),
    wysiwygField('prospek', 'Daftar prospek karir lulusan', 22),
    wysiwygField('visi', 'Visi program studi', 23),
    wysiwygField('misi', 'Misi program studi', 24),
    wysiwygField('tujuan', 'Tujuan program studi', 25),
    wysiwygField('strategi', 'Strategi pencapaian (opsional)', 26),
    wysiwygField('sasaran', 'Sasaran program studi (opsional)', 27),
    wysiwygField('struktur_html', 'Struktur organisasi prodi (opsional)', 28),
  ];

  for (const field of fields) {
    await ensureField(token, 'prodi', field);
  }
  await ensureFileRelation(token, 'prodi', 'logo');
  await ensureFileRelation(token, 'prodi', 'hero_image');
  await ensureFileRelation(token, 'prodi', 'akreditasi_image');

  await ensureCollectionPreset(token, 'prodi', {
    layout: 'tabular',
    layout_query: {
      tabular: {
        fields: ['urutan', 'name', 'short_name', 'slug', 'status'],
        sort: ['urutan'],
      },
    },
  });
}

async function setupDokumenAkademik(token) {
  await ensureCollection(token, {
    collection: 'dokumen_akademik',
    meta: {
      collection: 'dokumen_akademik',
      singleton: false,
      icon: 'menu_book',
      sort: 9,
      sort_field: 'urutan',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'published',
      display_template: '[{{jenis}}] {{prodi_slug}} — {{judul}}',
      note: 'File PDF RPS (per semester) dan Modul Praktikum untuk 4 Program Studi',
      translations: makeTranslations('Dokumen RPS & Modul', 'Dokumen Akademik'),
    },
    schema: { name: 'dokumen_akademik' },
  });

  const fields = [
    statusFieldConfig(1, 'published'),
    {
      field: 'urutan',
      type: 'integer',
      schema: { is_nullable: false, default_value: 1 },
      meta: { interface: 'input', width: 'half', sort: 2 },
    },
    {
      field: 'prodi_slug',
      type: 'string',
      schema: { max_length: 120, is_nullable: false },
      meta: {
        interface: 'select-dropdown',
        display: 'labels',
        required: true,
        width: 'half',
        options: { choices: PRODI_SLUG_CHOICES },
        sort: 3,
      },
    },
    {
      field: 'jenis',
      type: 'string',
      schema: { max_length: 20, is_nullable: false, default_value: 'rps' },
      meta: {
        interface: 'select-dropdown',
        display: 'labels',
        required: true,
        width: 'half',
        options: {
          choices: [
            { text: 'RPS (Rencana Pembelajaran Semester)', value: 'rps', color: '#2563EB' },
            { text: 'Modul Praktikum', value: 'modul', color: '#059669' },
          ],
        },
        sort: 4,
      },
    },
    {
      field: 'semester_tipe',
      type: 'string',
      schema: { max_length: 20, is_nullable: false, default_value: 'ganjil' },
      meta: {
        interface: 'select-dropdown',
        display: 'labels',
        width: 'half',
        options: {
          choices: [
            { text: 'Semester Ganjil', value: 'ganjil' },
            { text: 'Semester Genap', value: 'genap' },
            { text: 'Umum (Modul)', value: 'umum' },
          ],
        },
        sort: 5,
      },
    },
    {
      field: 'semester_label',
      type: 'string',
      schema: { max_length: 60, is_nullable: true },
      meta: {
        interface: 'input',
        width: 'half',
        note: 'Khusus RPS (contoh: Semester 1, Semester 2, dst.)',
        sort: 6,
      },
    },
    {
      field: 'judul',
      type: 'string',
      schema: { max_length: 255, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'full', sort: 7 },
    },
    {
      field: 'file_pdf',
      type: 'uuid',
      schema: {
        is_nullable: false,
        foreign_key_table: 'directus_files',
        foreign_key_column: 'id',
        on_update: 'NO ACTION',
        on_delete: 'CASCADE',
      },
      meta: {
        interface: 'file',
        special: ['file'],
        required: true,
        width: 'full',
        note: 'Unggah file PDF RPS atau Modul Praktikum',
        sort: 8,
      },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'dokumen_akademik', field);
  }
  await ensureFileRelation(token, 'dokumen_akademik', 'file_pdf');

  await ensureCollectionPreset(token, 'dokumen_akademik', {
    layout: 'tabular',
    layout_query: {
      tabular: {
        fields: ['urutan', 'prodi_slug', 'jenis', 'semester_label', 'judul', 'status'],
        sort: ['prodi_slug', 'jenis', 'urutan'],
      },
    },
  });
}

async function setupAkreditasiItems(token) {
  await ensureCollection(token, {
    collection: 'akreditasi_items',
    meta: {
      collection: 'akreditasi_items',
      singleton: false,
      icon: 'verified',
      sort: 13,
      sort_field: 'urutan',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'published',
      display_template: '{{urutan}}. {{title}} ({{peringkat}})',
      note: 'Sertifikat Akreditasi Institusi & Program Studi pada halaman /akreditasi',
      translations: makeTranslations('Sertifikat Akreditasi', 'Akreditasi'),
    },
    schema: { name: 'akreditasi_items' },
  });

  const fields = [
    statusFieldConfig(1, 'published'),
    {
      field: 'urutan',
      type: 'integer',
      schema: { is_nullable: false, default_value: 1 },
      meta: { interface: 'input', width: 'half', sort: 2 },
    },
    {
      field: 'title',
      type: 'string',
      schema: { max_length: 200, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'half', sort: 3 },
    },
    {
      field: 'kategori',
      type: 'string',
      schema: { max_length: 40, is_nullable: false, default_value: 'prodi' },
      meta: {
        interface: 'select-dropdown',
        display: 'labels',
        required: true,
        width: 'half',
        options: {
          choices: [
            { text: 'Akreditasi Institusi', value: 'institusi', color: '#2563EB' },
            { text: 'Akreditasi Program Studi', value: 'prodi', color: '#10B981' },
          ],
        },
        sort: 4,
      },
    },
    {
      field: 'peringkat',
      type: 'string',
      schema: { max_length: 60, is_nullable: true, default_value: 'BAIK' },
      meta: { interface: 'input', width: 'half', sort: 5 },
    },
    {
      field: 'nomor_sk',
      type: 'string',
      schema: { max_length: 120, is_nullable: true },
      meta: { interface: 'input', width: 'half', sort: 6 },
    },
    {
      field: 'masa_berlaku',
      type: 'string',
      schema: { max_length: 120, is_nullable: true },
      meta: { interface: 'input', width: 'half', sort: 7 },
    },
    {
      field: 'description',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', width: 'full', sort: 8 },
    },
    imageField('certificate_image', 'Scan gambar sertifikat akreditasi (JPG/PNG/WebP)', 9, true, 'full'),
  ];

  for (const field of fields) {
    await ensureField(token, 'akreditasi_items', field);
  }
  await ensureFileRelation(token, 'akreditasi_items', 'certificate_image');

  await ensureCollectionPreset(token, 'akreditasi_items', {
    layout: 'tabular',
    layout_query: {
      tabular: {
        fields: ['urutan', 'title', 'kategori', 'peringkat', 'certificate_image', 'status'],
        sort: ['urutan'],
      },
    },
  });
}

async function setupStrukturPimpinan(token) {
  await ensureCollection(token, {
    collection: 'struktur_pimpinan',
    meta: {
      collection: 'struktur_pimpinan',
      singleton: false,
      icon: 'account_tree',
      sort: 14,
      sort_field: 'urutan',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'published',
      display_template: '{{jabatan}} — {{nama}}',
      note: 'Jajaran Pimpinan, Staf BAAK, BAUK, dan Tim KIP-Kuliah beserta foto profil',
      translations: makeTranslations('Struktur Pimpinan & Biro', 'Pimpinan & Staf'),
    },
    schema: { name: 'struktur_pimpinan' },
  });

  const fields = [
    statusFieldConfig(1, 'published'),
    {
      field: 'urutan',
      type: 'integer',
      schema: { is_nullable: false, default_value: 1 },
      meta: { interface: 'input', width: 'half', sort: 2 },
    },
    {
      field: 'kelompok',
      type: 'string',
      schema: { max_length: 40, is_nullable: false, default_value: 'pimpinan' },
      meta: {
        interface: 'select-dropdown',
        display: 'labels',
        required: true,
        width: 'half',
        options: {
          choices: [
            { text: 'Pimpinan (Direktur & Wakil Direktur)', value: 'pimpinan', color: '#2563EB' },
            { text: 'Biro BAAK', value: 'baak', color: '#0891B2' },
            { text: 'Biro BAUK', value: 'bauk', color: '#0D9488' },
            { text: 'Tim KIP-Kuliah', value: 'kip_tim', color: '#D97706' },
          ],
        },
        sort: 3,
      },
    },
    {
      field: 'jabatan',
      type: 'string',
      schema: { max_length: 120, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'half', sort: 4 },
    },
    {
      field: 'nama',
      type: 'string',
      schema: { max_length: 180, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'half', sort: 5 },
    },
    {
      field: 'bidang',
      type: 'string',
      schema: { max_length: 200, is_nullable: true },
      meta: { interface: 'input', width: 'half', sort: 6 },
    },
    {
      field: 'role_desc',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', width: 'full', sort: 7 },
    },
    imageField('foto', 'Foto profil resmi pimpinan / staf', 8, false, 'half'),
    {
      field: 'dosen_slug',
      type: 'string',
      schema: { max_length: 220, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Opsional: slug profil dosen agar kartu bisa diklik', sort: 9 },
    },
    {
      field: 'badge_color',
      type: 'string',
      schema: { max_length: 80, is_nullable: true, default_value: 'bg-blue-600 text-white' },
      meta: { interface: 'input', width: 'half', sort: 10 },
    },
    {
      field: 'is_highlighted',
      type: 'boolean',
      schema: { is_nullable: false, default_value: false },
      meta: { interface: 'boolean', width: 'half', sort: 11 },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'struktur_pimpinan', field);
  }
  await ensureFileRelation(token, 'struktur_pimpinan', 'foto');

  await ensureCollectionPreset(token, 'struktur_pimpinan', {
    layout: 'tabular',
    layout_query: {
      tabular: {
        fields: ['urutan', 'kelompok', 'jabatan', 'nama', 'foto', 'status'],
        sort: ['kelompok', 'urutan'],
      },
    },
  });
}

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const token = await authenticate();
  console.log('[OK] Authenticated.');

  await setupProdi(token);
  await setupDokumenAkademik(token);
  await setupAkreditasiItems(token);
  await setupStrukturPimpinan(token);

  console.log('\nSprint 14 academic & organizational schemas completed.');
}

main().catch((err) => {
  console.error('\n[FATAL] Sprint 14 setup failed:', err.message);
  process.exit(1);
});
