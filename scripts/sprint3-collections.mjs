#!/usr/bin/env node
/**
 * @file sprint3-collections.mjs
 * @description Idempotent Directus schema setup for Sprint 3:
 *   - `posts` (Berita & Pengumuman)
 *   - `dosen` (Direktori Dosen)
 *   - `fasilitas` (Fasilitas Kampus)
 *   - `kegiatan_ukm` (Unit Kegiatan Mahasiswa)
 *
 * All collections enforce `status` (`draft` | `published` | `archived`),
 * unique `slug`, and a clean WYSIWYG toolbar so custom Tailwind styling stays locked.
 */

import {
  DIRECTUS_URL,
  authenticate,
  ensureCollection,
  ensureField,
  ensureFileRelation,
} from './lib/directus-admin.mjs';

const CLEAN_WYSIWYG_TOOLBAR = [
  'bold',
  'italic',
  'underline',
  'custom-heading',
  'numlist',
  'bullist',
  'blockquote',
  'link',
  'image',
  'hr',
  'removeformat',
];

function statusFieldConfig(sort = 1) {
  return {
    field: 'status',
    type: 'string',
    schema: { max_length: 20, is_nullable: false, default_value: 'draft' },
    meta: {
      interface: 'select-dropdown',
      display: 'labels',
      required: true,
      width: 'half',
      sort,
      options: {
        choices: [
          { text: 'Draft (Simpan Sementara)', value: 'draft', color: '#64748B' },
          { text: 'Published (Tayang di Web)', value: 'published', color: '#10B981' },
          { text: 'Archived (Arsip)', value: 'archived', color: '#EF4444' },
        ],
      },
    },
  };
}

function slugFieldConfig(sort = 3, sourceField = 'title') {
  return {
    field: 'slug',
    type: 'string',
    schema: { max_length: 220, is_nullable: false, is_unique: true },
    meta: {
      interface: 'input',
      required: true,
      width: 'half',
      sort,
      note: `URL slug unik (huruf kecil & tanda hubung, otomatis dari ${sourceField})`,
      options: {
        slug: true,
        trim: true,
      },
    },
  };
}

function imageFieldConfig(fieldName, note, sort) {
  return {
    field: fieldName,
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
      note,
      sort,
    },
  };
}

function wysiwygFieldConfig(fieldName, note, sort) {
  return {
    field: fieldName,
    type: 'text',
    schema: { is_nullable: true },
    meta: {
      interface: 'input-rich-text-html',
      note,
      sort,
      options: {
        toolbar: CLEAN_WYSIWYG_TOOLBAR,
      },
    },
  };
}

async function setupPosts(token) {
  await ensureCollection(token, {
    collection: 'posts',
    meta: {
      collection: 'posts',
      singleton: false,
      icon: 'article',
      sort_field: 'published_at',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'draft',
      note: 'Berita & Pengumuman Resmi Kampus PBJT',
    },
    schema: { name: 'posts' },
  });

  const fields = [
    statusFieldConfig(1),
    {
      field: 'published_at',
      type: 'timestamp',
      schema: { is_nullable: false },
      meta: { interface: 'datetime', required: true, width: 'half', sort: 2 },
    },
    {
      field: 'title',
      type: 'string',
      schema: { max_length: 255, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'full', sort: 3 },
    },
    slugFieldConfig(4, 'title'),
    {
      field: 'category',
      type: 'string',
      schema: { max_length: 80, is_nullable: false, default_value: 'Berita Kampus' },
      meta: { interface: 'input', width: 'half', sort: 5 },
    },
    {
      field: 'author_name',
      type: 'string',
      schema: { max_length: 120, is_nullable: false, default_value: 'Humas PBJT' },
      meta: { interface: 'input', width: 'half', sort: 6 },
    },
    imageFieldConfig('featured_image', 'Gambar utama berita', 7),
    {
      field: 'excerpt',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', note: 'Ringkasan singkat (maks ~160 karakter untuk SEO)', sort: 8 },
    },
    wysiwygFieldConfig('content', 'Isi lengkap berita (HTML bersih)', 9),
  ];

  for (const field of fields) {
    await ensureField(token, 'posts', field);
  }
  await ensureFileRelation(token, 'posts', 'featured_image');
}

async function setupDosen(token) {
  await ensureCollection(token, {
    collection: 'dosen',
    meta: {
      collection: 'dosen',
      singleton: false,
      icon: 'badge',
      sort_field: 'urutan',
      note: 'Direktori Dosen & Tenaga Pengajar PBJT',
    },
    schema: { name: 'dosen' },
  });

  const fields = [
    statusFieldConfig(1),
    {
      field: 'urutan',
      type: 'integer',
      schema: { is_nullable: false, default_value: 10 },
      meta: { interface: 'input', width: 'half', sort: 2 },
    },
    {
      field: 'name',
      type: 'string',
      schema: { max_length: 200, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'full', note: 'Nama lengkap beserta gelar', sort: 3 },
    },
    slugFieldConfig(4, 'name'),
    {
      field: 'jabatan',
      type: 'string',
      schema: { max_length: 160, is_nullable: true },
      meta: { interface: 'input', width: 'half', sort: 5 },
    },
    {
      field: 'prodi',
      type: 'string',
      schema: { max_length: 120, is_nullable: true },
      meta: {
        interface: 'select-dropdown',
        width: 'half',
        sort: 6,
        options: {
          allowOther: true,
          choices: [
            { text: 'D3 Teknik Informatika', value: 'D3 Teknik Informatika' },
            { text: 'D3 Teknik Mesin', value: 'D3 Teknik Mesin' },
            { text: 'D3 Teknik Otomotif', value: 'D3 Teknik Otomotif' },
            { text: 'D3 Teknik Elektronika Industri', value: 'D3 Teknik Elektronika Industri' },
          ],
        },
      },
    },
    imageFieldConfig('photo', 'Foto profil dosen (rasio 3:4)', 7),
    wysiwygFieldConfig('bio', 'Biografi, keahlian, & riwayat pendidikan dosen', 8),
  ];

  for (const field of fields) {
    await ensureField(token, 'dosen', field);
  }
  await ensureFileRelation(token, 'dosen', 'photo');
}

async function setupGenericArticleCollection(token, collectionName, icon, note, extraFields = []) {
  await ensureCollection(token, {
    collection: collectionName,
    meta: {
      collection: collectionName,
      singleton: false,
      icon,
      note,
    },
    schema: { name: collectionName },
  });

  const fields = [
    statusFieldConfig(1),
    {
      field: 'title',
      type: 'string',
      schema: { max_length: 255, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'full', sort: 2 },
    },
    slugFieldConfig(3, 'title'),
    ...extraFields,
    imageFieldConfig('featured_image', 'Gambar sampul', 6),
    {
      field: 'excerpt',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', sort: 7 },
    },
    wysiwygFieldConfig('content', 'Deskripsi lengkap', 8),
  ];

  for (const field of fields) {
    await ensureField(token, collectionName, field);
  }
  await ensureFileRelation(token, collectionName, 'featured_image');
}

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const token = await authenticate();
  console.log('[OK] Authenticated.');

  await setupPosts(token);
  await setupDosen(token);
  await setupGenericArticleCollection(token, 'fasilitas', 'apartment', 'Daftar Sarana & Prasarana Kampus PBJT');
  await setupGenericArticleCollection(token, 'kegiatan_ukm', 'groups', 'Berita & Aktivitas Unit Kegiatan Mahasiswa PBJT', [
    {
      field: 'ukm_name',
      type: 'string',
      schema: { max_length: 100, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Nama UKM (misal: BEM, FOSIL, HMTI, Bajapala)', sort: 4 },
    },
  ]);

  console.log('\nSprint 3 collection schemas created successfully.');
}

main().catch((err) => {
  console.error('\n[FATAL] Sprint 3 setup failed:', err.message);
  process.exit(1);
});
