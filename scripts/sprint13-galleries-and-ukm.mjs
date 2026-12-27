#!/usr/bin/env node
/**
 * @file sprint13-galleries-and-ukm.mjs
 * @description Idempotent Directus schema setup for Sprint 13:
 *   - Multi-image gallery junctions (`posts_gallery`, `fasilitas_gallery`, `kegiatan_ukm_gallery`)
 *     wired cleanly as inline O2M `gallery` fields inside `posts`, `fasilitas`, and `kegiatan_ukm`
 *   - Extended metadata fields on `fasilitas` & `kegiatan_ukm`
 *   - `ukm_profil` collection for 9 UKM/Ormawa cards, logos, and hero banners
 */

import {
  DIRECTUS_URL,
  authenticate,
  dividerField,
  ensureCollection,
  ensureCollectionMeta,
  ensureCollectionPreset,
  ensureField,
  ensureFileRelation,
  ensureRelation,
  makeTranslations,
  statusFieldConfig,
} from './lib/directus-admin.mjs';

async function ensureGalleryForCollection(token, config) {
  const {
    parentCollection,
    junctionCollection,
    parentField,
    dividerSort,
    gallerySort,
    label,
  } = config;

  await ensureCollection(token, {
    collection: junctionCollection,
    meta: {
      collection: junctionCollection,
      singleton: false,
      hidden: true,
      icon: 'photo_library',
      sort_field: 'urutan',
      display_template: '{{urutan}}. {{caption}}',
      note: `Junction multi-foto untuk ${label}`,
    },
    schema: { name: junctionCollection },
  });

  const junctionFields = [
    {
      field: 'urutan',
      type: 'integer',
      schema: { is_nullable: false, default_value: 1 },
      meta: { interface: 'input', width: 'half', sort: 1 },
    },
    {
      field: parentField,
      type: 'integer',
      schema: {
        is_nullable: false,
        foreign_key_table: parentCollection,
        foreign_key_column: 'id',
        on_update: 'NO ACTION',
        on_delete: 'CASCADE',
      },
      meta: { interface: 'select-dropdown-m2o', hidden: true, width: 'half', sort: 2 },
    },
    {
      field: 'directus_files_id',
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
        sort: 3,
      },
    },
    {
      field: 'caption',
      type: 'string',
      schema: { max_length: 300, is_nullable: true },
      meta: { interface: 'input', width: 'full', note: 'Keterangan foto (tampil di Lightbox)', sort: 4 },
    },
  ];

  for (const field of junctionFields) {
    await ensureField(token, junctionCollection, field);
  }

  await ensureField(
    token,
    parentCollection,
    dividerField(`divider_${parentCollection}_gallery`, `Galeri Foto Tambahan (${label})`, 'collections', dividerSort)
  );
  await ensureField(token, parentCollection, {
    field: 'gallery',
    type: 'alias',
    schema: null,
    meta: {
      interface: 'list-o2m',
      special: ['o2m'],
      width: 'full',
      note: 'Unggah beberapa foto tambahan untuk album galeri pada halaman detail item ini',
      options: {
        template: '{{urutan}}. {{caption}}',
        enableCreate: true,
        enableSelect: false,
      },
      sort: gallerySort,
    },
  });

  await ensureRelation(token, {
    collection: junctionCollection,
    field: parentField,
    related_collection: parentCollection,
    schema: {
      table: junctionCollection,
      column: parentField,
      foreign_key_table: parentCollection,
      foreign_key_column: 'id',
      on_update: 'NO ACTION',
      on_delete: 'CASCADE',
    },
    meta: {
      many_collection: junctionCollection,
      many_field: parentField,
      one_collection: parentCollection,
      one_field: 'gallery',
      one_deselect_action: 'delete',
      sort_field: 'urutan',
    },
  });
  await ensureFileRelation(token, junctionCollection, 'directus_files_id');
}

async function expandFasilitasAndUkm(token) {
  await ensureField(token, 'fasilitas', {
    field: 'urutan',
    type: 'integer',
    schema: { is_nullable: false, default_value: 1 },
    meta: { interface: 'input', width: 'half', sort: 2 },
  });
  await ensureField(token, 'fasilitas', {
    field: 'lokasi',
    type: 'string',
    schema: { max_length: 120, is_nullable: true },
    meta: { interface: 'input', width: 'half', note: 'Lokasi gedung/lantai (opsional)', sort: 10 },
  });
  await ensureField(token, 'fasilitas', {
    field: 'kapasitas',
    type: 'string',
    schema: { max_length: 80, is_nullable: true },
    meta: { interface: 'input', width: 'half', note: 'Kapasitas ruangan/lab (opsional)', sort: 11 },
  });

  await ensureField(token, 'kegiatan_ukm', {
    field: 'urutan',
    type: 'integer',
    schema: { is_nullable: false, default_value: 1 },
    meta: { interface: 'input', width: 'half', sort: 2 },
  });
  await ensureField(token, 'kegiatan_ukm', {
    field: 'tanggal_kegiatan',
    type: 'date',
    schema: { is_nullable: true },
    meta: { interface: 'datetime', width: 'half', sort: 10 },
  });
}

async function setupUkmProfil(token) {
  await ensureCollection(token, {
    collection: 'ukm_profil',
    meta: {
      collection: 'ukm_profil',
      singleton: false,
      icon: 'diversity_3',
      sort: 7,
      sort_field: 'urutan',
      archive_field: 'status',
      archive_value: 'archived',
      unarchive_value: 'draft',
      display_template: '{{urutan}}. {{nama}}',
      note: 'Master daftar 9 UKM & Ormawa pada menu navigasi dan Beranda',
      translations: makeTranslations('Profil UKM & Ormawa', 'UKM'),
    },
    schema: { name: 'ukm_profil' },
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
      field: 'nama',
      type: 'string',
      schema: { max_length: 120, is_nullable: false },
      meta: { interface: 'input', required: true, width: 'half', sort: 3 },
    },
    {
      field: 'slug',
      type: 'string',
      schema: { max_length: 220, is_nullable: false, is_unique: true },
      meta: {
        interface: 'input',
        required: true,
        width: 'half',
        sort: 4,
        options: { slug: true, trim: true },
      },
    },
    {
      field: 'page_slug',
      type: 'string',
      schema: { max_length: 220, is_nullable: true },
      meta: { interface: 'input', width: 'half', note: 'Slug halaman detail di menu Pages (umumnya sama dengan slug UKM)', sort: 5 },
    },
    {
      field: 'deskripsi_singkat',
      type: 'text',
      schema: { is_nullable: true },
      meta: { interface: 'input-multiline', width: 'full', sort: 6 },
    },
    {
      field: 'logo',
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
        note: 'Logo resmi UKM untuk menu & Beranda',
        sort: 7,
      },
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
        width: 'half',
        note: 'Opsional: Foto banner utama UKM',
        sort: 8,
      },
    },
  ];

  for (const field of fields) {
    await ensureField(token, 'ukm_profil', field);
  }
  await ensureFileRelation(token, 'ukm_profil', 'logo');
  await ensureFileRelation(token, 'ukm_profil', 'hero_image');

  await ensureCollectionPreset(token, 'ukm_profil', {
    layout: 'tabular',
    layout_query: {
      tabular: {
        fields: ['urutan', 'nama', 'slug', 'status'],
        sort: ['urutan'],
      },
    },
  });
}

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const token = await authenticate();
  console.log('[OK] Authenticated.');

  await expandFasilitasAndUkm(token);

  const galleryTargets = [
    {
      parentCollection: 'posts',
      junctionCollection: 'posts_gallery',
      parentField: 'post_id',
      dividerSort: 20,
      gallerySort: 21,
      label: 'Berita',
    },
    {
      parentCollection: 'fasilitas',
      junctionCollection: 'fasilitas_gallery',
      parentField: 'fasilitas_id',
      dividerSort: 20,
      gallerySort: 21,
      label: 'Fasilitas',
    },
    {
      parentCollection: 'kegiatan_ukm',
      junctionCollection: 'kegiatan_ukm_gallery',
      parentField: 'kegiatan_id',
      dividerSort: 20,
      gallerySort: 21,
      label: 'Kegiatan UKM',
    },
  ];

  for (const target of galleryTargets) {
    await ensureGalleryForCollection(token, target);
  }

  await ensureCollectionMeta(token, 'fasilitas', { sort_field: 'urutan' });
  await ensureCollectionMeta(token, 'kegiatan_ukm', { sort_field: 'urutan' });
  await setupUkmProfil(token);

  console.log('\nSprint 13 multi-photo galleries & ukm_profil schemas completed.');
}

main().catch((err) => {
  console.error('\n[FATAL] Sprint 13 setup failed:', err.message);
  process.exit(1);
});
