#!/usr/bin/env node
/**
 * @file sprint12-pages-and-media-slots.mjs
 * @description Idempotent Directus schema setup for Sprint 12:
 *   - `pages`: Universal CMS pages (`[slug]`, UKM, Profil, Internasional, Galeri Training, MikroTik, dll.)
 *   - `page_media`: Page-scoped image slots (`hero_banner`, `featured`, `gallery`, `diagram`, `certificate`, `partner_logo`)
 *   - `page_documents`: Page-scoped PDF attachments (Silabus, SK, Kalender Akademik, Panduan)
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
  ensureRelation,
  makeTranslations,
  statusFieldConfig,
} from './lib/directus-admin.mjs';

const PAGE_TYPE_CHOICES = [
  { text: 'Halaman Umum / Informasi', value: 'general' },
  { text: 'Kemahasiswaan / UKM', value: 'ukm' },
  { text: 'Akademik & Pelatihan', value: 'akademik' },
  { text: 'Profil & Kelembagaan', value: 'profil' },
  { text: 'Beasiswa & PMB', value: 'beasiswa' },
  { text: 'Galeri Kegiatan', value: 'galeri' },
];

const MEDIA_SLOT_CHOICES = [
  { text: 'Galeri Foto (Grid + Lightbox)', value: 'gallery', color: '#2563EB' },
  { text: 'Bagan / Diagram Resmi', value: 'diagram', color: '#7C3AED' },
  { text: 'Sertifikat / Piagam', value: 'certificate', color: '#10B981' },
  { text: 'Banner Tambahan / Slider', value: 'hero_banner', color: '#F59E0B' },
  { text: 'Logo Mitra / Kerjasama', value: 'partner_logo', color: '#06B6D4' },
];

async function setupPages(token) {
  await ensureCollection(token, {
    collection: 'pages',
    meta: {
      collection: 'pages',
      singleton: false,
      icon: 'description',
      sort: 2,
      sort_field: 'title',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'draft',
      display_template: '{{title}} (/{{slug}})',
      note: 'Kelola seluruh halaman website beserta banner, gambar utama, galeri foto per halaman, dan lampiran PDF',
      translations: makeTranslations('Halaman & Gambar Website', 'Halaman'),
    },
    schema: { name: 'pages' },
  });

  const fields = [
    dividerField('divider_page_info', 'Informasi Dasar Halaman', 'info', 1),
    statusFieldConfig(2, 'draft'),
    {
      field: 'page_type',
      type: 'string',
      schema: { max_length: 40, is_nullable: false, default_value: 'general' },
      meta: {
        interface: 'select-dropdown',
        display: 'labels',
        width: 'half',
        sort: 3,
        options: { choices: PAGE_TYPE_CHOICES },
      },
    },
    {
      field: 'title',
      type: 'string',
      schema: { max_length: 255, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'half', sort: 4 },
    },
    {
      field: 'slug',
      type: 'string',
      schema: { max_length: 220, is_nullable: false, is_unique: true },
      meta: {
        interface: 'input',
        required: true,
        width: 'half',
        sort: 5,
        note: 'URL halaman (contoh: internasional, galeri-training, bem, visi-misi). Jangan ubah slug lama agar SEO aman.',
        options: { slug: true, trim: true },
      },
    },
    {
      field: 'hero_badge_label',
      type: 'string',
      schema: { max_length: 80, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Label chip badge (opsional, misal: MIKROTIK ACADEMY)', sort: 6 },
    },
    {
      field: 'hero_badge_text',
      type: 'string',
      schema: { max_length: 160, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Teks di samping badge (opsional)', sort: 7 },
    },
    {
      field: 'subtitle',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', width: 'full', note: 'Subjudul atau ringkasan pembuka di header halaman', sort: 8 },
    },

    dividerField('divider_page_media', 'Gambar Utama, Banner, & Galeri Khusus Halaman Ini', 'photo_library', 10),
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
        width: 'half',
        note: 'Opsional: Banner lebar di bagian atas halaman',
        sort: 11,
      },
    },
    {
      field: 'featured_image',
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
        width: 'half',
        note: 'Gambar utama di atas isi halaman (ditampilkan rapi di frame)',
        sort: 12,
      },
    },
    {
      field: 'featured_caption',
      type: 'string',
      schema: { max_length: 255, is_nullable: true },
      meta: { interface: 'input', width: 'full', note: 'Keterangan gambar & Alt-Text SEO untuk gambar utama', sort: 13 },
    },
    {
      field: 'media_items',
      type: 'alias',
      schema: null,
      meta: {
        interface: 'list-o2m',
        special: ['o2m'],
        width: 'full',
        note: 'Tambahkan banyak gambar khusus untuk halaman ini (Galeri Grid + Lightbox, Bagan Struktur, Sertifikat, atau Logo Mitra)',
        options: {
          template: '{{urutan}}. [{{slot_type}}] {{title}}',
          enableCreate: true,
          enableSelect: false,
        },
        sort: 14,
      },
    },

    dividerField('divider_page_content', 'Isi Konten Halaman & Lampiran PDF', 'article', 20),
    {
      field: 'content',
      type: 'text',
      schema: { is_nullable: true },
      meta: {
        interface: 'input-rich-text-html',
        width: 'full',
        note: 'Isi lengkap halaman (dapat menyisipkan teks, daftar, tautan, maupun gambar inline)',
        options: { toolbar: CLEAN_WYSIWYG_TOOLBAR },
        sort: 21,
      },
    },
    {
      field: 'document_items',
      type: 'alias',
      schema: null,
      meta: {
        interface: 'list-o2m',
        special: ['o2m'],
        width: 'full',
        note: 'Lampiran dokumen PDF khusus halaman ini (misal: Silabus MikroTik, SK, Brosur Tambahan)',
        options: {
          template: '{{urutan}}. {{title}}',
          enableCreate: true,
          enableSelect: false,
        },
        sort: 22,
      },
    },

    dividerField('divider_page_seo', 'SEO & Tombol Aksi (CTA)', 'travel_explore', 30),
    {
      field: 'seo_description',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', width: 'full', note: 'Deskripsi singkat hasil pencarian Google (maks ~160 karakter)', sort: 31 },
    },
    {
      field: 'cta_label',
      type: 'string',
      schema: { max_length: 100, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Opsional: Teks tombol aksi (contoh: Daftar Sekarang)', sort: 32 },
    },
    {
      field: 'cta_url',
      type: 'string',
      schema: { max_length: 255, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Opsional: Link tujuan tombol CTA (contoh: /pmb)', sort: 33 },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'pages', field);
  }
  await ensureFileRelation(token, 'pages', 'hero_image');
  await ensureFileRelation(token, 'pages', 'featured_image');
}

async function setupPageMedia(token) {
  await ensureCollection(token, {
    collection: 'page_media',
    meta: {
      collection: 'page_media',
      singleton: false,
      icon: 'collections',
      sort: 3,
      sort_field: 'urutan',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'published',
      display_template: '{{urutan}}. [{{slot_type}}] {{title}}',
      note: 'Slot gambar per halaman (bisa diedit langsung dari dalam form Pages maupun lewat menu ini)',
      translations: makeTranslations('Galeri & Slot Gambar Halaman', 'Gambar Halaman'),
    },
    schema: { name: 'page_media' },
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
      field: 'page',
      type: 'integer',
      schema: {
        is_nullable: false,
        foreign_key_table: 'pages',
        foreign_key_column: 'id',
        on_update: 'NO ACTION',
        on_delete: 'CASCADE',
      },
      meta: {
        interface: 'select-dropdown-m2o',
        display: 'related-values',
        required: true,
        width: 'half',
        sort: 3,
        options: { template: '{{title}} (/{{slug}})' },
      },
    },
    {
      field: 'slot_type',
      type: 'string',
      schema: { max_length: 40, is_nullable: false, default_value: 'gallery' },
      meta: {
        interface: 'select-dropdown',
        display: 'labels',
        required: true,
        width: 'half',
        sort: 4,
        note: 'Menentukan posisi tampilan gambar pada halaman',
        options: { choices: MEDIA_SLOT_CHOICES },
      },
    },
    {
      field: 'image',
      type: 'uuid',
      schema: {
        is_nullable: false,
        foreign_key_table: 'directus_files',
        foreign_key_column: 'id',
        on_update: 'NO ACTION',
        on_delete: 'CASCADE',
      },
      meta: {
        interface: 'file-image',
        special: ['file'],
        display: 'image',
        required: true,
        width: 'full',
        sort: 5,
      },
    },
    {
      field: 'title',
      type: 'string',
      schema: { max_length: 200, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Judul singkat gambar (untuk Alt-Text & modal preview)', sort: 6 },
    },
    {
      field: 'caption',
      type: 'string',
      schema: { max_length: 300, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Keterangan di bawah foto / di dalam Lightbox', sort: 7 },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'page_media', field);
  }

  await ensureRelation(token, {
    collection: 'page_media',
    field: 'page',
    related_collection: 'pages',
    schema: {
      table: 'page_media',
      column: 'page',
      foreign_key_table: 'pages',
      foreign_key_column: 'id',
      on_update: 'NO ACTION',
      on_delete: 'CASCADE',
    },
    meta: {
      many_collection: 'page_media',
      many_field: 'page',
      one_collection: 'pages',
      one_field: 'media_items',
      one_deselect_action: 'delete',
      sort_field: 'urutan',
    },
  });
  await ensureFileRelation(token, 'page_media', 'image');
}

async function setupPageDocuments(token) {
  await ensureCollection(token, {
    collection: 'page_documents',
    meta: {
      collection: 'page_documents',
      singleton: false,
      icon: 'picture_as_pdf',
      sort: 9,
      sort_field: 'urutan',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'published',
      display_template: '{{urutan}}. {{title}}',
      note: 'Dokumen PDF lampiran per halaman (misal: Silabus MikroTik, SK, Kalender Akademik)',
      translations: makeTranslations('Dokumen Lampiran Halaman', 'Dokumen Halaman'),
    },
    schema: { name: 'page_documents' },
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
      field: 'page',
      type: 'integer',
      schema: {
        is_nullable: false,
        foreign_key_table: 'pages',
        foreign_key_column: 'id',
        on_update: 'NO ACTION',
        on_delete: 'CASCADE',
      },
      meta: {
        interface: 'select-dropdown-m2o',
        display: 'related-values',
        required: true,
        width: 'half',
        sort: 3,
        options: { template: '{{title}} (/{{slug}})' },
      },
    },
    {
      field: 'title',
      type: 'string',
      schema: { max_length: 200, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'half', sort: 4 },
    },
    {
      field: 'description',
      type: 'string',
      schema: { max_length: 300, is_nullable: true },
      meta: { interface: 'input', width: 'full', sort: 5 },
    },
    {
      field: 'file',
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
        sort: 6,
      },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'page_documents', field);
  }

  await ensureRelation(token, {
    collection: 'page_documents',
    field: 'page',
    related_collection: 'pages',
    schema: {
      table: 'page_documents',
      column: 'page',
      foreign_key_table: 'pages',
      foreign_key_column: 'id',
      on_update: 'NO ACTION',
      on_delete: 'CASCADE',
    },
    meta: {
      many_collection: 'page_documents',
      many_field: 'page',
      one_collection: 'pages',
      one_field: 'document_items',
      one_deselect_action: 'delete',
      sort_field: 'urutan',
    },
  });
  await ensureFileRelation(token, 'page_documents', 'file');
}

async function applyPresets(token) {
  await ensureCollectionPreset(token, 'pages', {
    layout: 'tabular',
    layout_query: {
      tabular: {
        fields: ['status', 'page_type', 'title', 'slug'],
        sort: ['page_type', 'title'],
      },
    },
  });

  await ensureCollectionPreset(token, 'page_media', {
    layout: 'tabular',
    layout_query: {
      tabular: {
        fields: ['urutan', 'page', 'slot_type', 'image', 'title', 'status'],
        sort: ['page', 'urutan'],
      },
    },
  });

  await ensureCollectionPreset(token, 'page_documents', {
    layout: 'tabular',
    layout_query: {
      tabular: {
        fields: ['urutan', 'page', 'title', 'status'],
        sort: ['page', 'urutan'],
      },
    },
  });
}

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const token = await authenticate();
  console.log('[OK] Authenticated.');

  await setupPages(token);
  await setupPageMedia(token);
  await setupPageDocuments(token);
  await applyPresets(token);

  console.log('\nSprint 12 pages, page_media, & page_documents schemas completed.');
}

main().catch((err) => {
  console.error('\n[FATAL] Sprint 12 setup failed:', err.message);
  process.exit(1);
});
