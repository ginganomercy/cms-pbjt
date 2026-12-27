/**
 * @file directus-admin.mjs
 * @description Shared idempotent Directus REST API helpers for schema bootstrap,
 * asset upload, RBAC provisioning, and data seeding.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUEST_TIMEOUT_MS = 20000;
export const CUSTOM_USER_AGENT = 'PBJT-CMS-Bootstrap/1.0';
export const MAX_RETRY_ATTEMPTS = 2;
const MAX_RATE_LIMIT_RETRIES = 3;
const DEFAULT_RATE_LIMIT_WAIT_MS = 60000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PBJT_ASTRO_PUBLIC = path.resolve(__dirname, '../../../pbjt-astro/public');
export const DIRECTUS_URL = (process.env.DIRECTUS_URL || 'https://cms.pbjt.ac.id').replace(/\/+$/, '');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRateLimitWaitMs(res, parsed) {
  const retryAfter = res.headers.get('retry-after');
  if (retryAfter && !Number.isNaN(Number(retryAfter))) {
    return (Number(retryAfter) + 1) * 1000;
  }
  const resetIso = parsed?.errors?.[0]?.extensions?.reset;
  if (resetIso) {
    const diff = new Date(resetIso).getTime() - Date.now();
    if (diff > 0 && diff <= 120000) {
      return diff + 1500;
    }
  }
  return DEFAULT_RATE_LIMIT_WAIT_MS;
}

/**
 * Execute HTTP request to Directus API with timeout, 429 backoff, and structured error reporting.
 * @param {string} endpoint
 * @param {RequestInit & { token?: string }} [options]
 * @returns {Promise<any>}
 */
export async function apiRequest(endpoint, options = {}) {
  const { token, headers = {}, ...rest } = options;

  for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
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

      if (res.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
        const waitMs = getRateLimitWaitMs(res, parsed);
        console.warn(`  [RATE LIMIT 429] Menunggu ${Math.ceil(waitMs / 1000)}s sebelum lanjut ${endpoint}...`);
        await sleep(waitMs);
        continue;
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
  throw new Error(`Exceeded rate limit retries on ${endpoint}`);
}

/**
 * Authenticate with Directus using static token or email/password.
 * @returns {Promise<string>}
 */
export async function authenticate() {
  const staticToken = process.env.DIRECTUS_TOKEN;
  const email = process.env.DIRECTUS_ADMIN_EMAIL;
  const password = process.env.DIRECTUS_ADMIN_PASSWORD;

  if (staticToken) {
    return staticToken;
  }
  if (!email || !password) {
    throw new Error('Set DIRECTUS_TOKEN or both DIRECTUS_ADMIN_EMAIL and DIRECTUS_ADMIN_PASSWORD.');
  }

  const resp = await apiRequest('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!resp?.data?.access_token) {
    throw new Error('Directus /auth/login did not return access_token');
  }
  return resp.data.access_token;
}

export const MEDIA_FOLDER_NAMES = {
  GLOBAL_BRANDING: '01 - Global & Branding',
  PMB: '02 - PMB',
  BERITA: '03 - Berita',
  DOSEN_PIMPINAN: '04 - Dosen & Pimpinan',
  HALAMAN_GALERI: '05 - Halaman & Galeri',
  AKREDITASI_PRODI: '06 - Akreditasi & Prodi',
  DOKUMEN_PDF: '07 - Dokumen PDF',
};

export const CLEAN_WYSIWYG_TOOLBAR = [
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

export function dividerField(field, title, icon, sort) {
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

export function makeTranslations(label, singular) {
  return [
    { language: 'en-US', translation: label, singular, plural: label },
    { language: 'id-ID', translation: label, singular, plural: label },
  ];
}

export function statusFieldConfig(sort = 1, defaultValue = 'draft') {
  return {
    field: 'status',
    type: 'string',
    schema: { max_length: 20, is_nullable: false, default_value: defaultValue },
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

let collectionsCache = null;
const fieldsCache = new Map();
let relationsCache = null;
let foldersCache = null;
let presetsCache = null;

/**
 * Ensure a collection exists in Directus (create if missing).
 */
export async function ensureCollection(token, collectionConfig) {
  const name = collectionConfig.collection;
  if (!collectionsCache) {
    const listResp = await apiRequest('/collections', { token });
    collectionsCache = new Set(
      Array.isArray(listResp?.data) ? listResp.data.map((c) => c.collection) : []
    );
  }

  if (collectionsCache.has(name)) {
    console.log(`[SKIP] Collection '${name}' already exists.`);
    return;
  }

  await apiRequest('/collections', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(collectionConfig),
  });
  collectionsCache.add(name);
  fieldsCache.set(name, new Set(['id']));
  console.log(`[OK] Created collection '${name}'.`);
}

/**
 * Ensure a field exists in a collection (create if missing).
 */
export async function ensureField(token, collectionName, fieldConfig) {
  const fieldName = fieldConfig.field;
  let knownFields = fieldsCache.get(collectionName);
  if (!knownFields) {
    const listResp = await apiRequest(`/fields/${collectionName}`, { token });
    knownFields = new Set(
      Array.isArray(listResp?.data) ? listResp.data.map((f) => f.field) : []
    );
    fieldsCache.set(collectionName, knownFields);
  }

  if (knownFields.has(fieldName)) {
    console.log(`  [SKIP] Field '${collectionName}.${fieldName}' exists.`);
    return;
  }

  await apiRequest(`/fields/${collectionName}`, {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fieldConfig),
  });
  knownFields.add(fieldName);
  console.log(`  [OK] Created field '${collectionName}.${fieldName}'.`);
}

/**
 * Ensure any M2O/O2M relation is registered idempotently in Directus.
 */
export async function ensureRelation(token, relationConfig) {
  if (!relationsCache) {
    const listResp = await apiRequest('/relations?limit=-1', { token });
    relationsCache = new Set(
      Array.isArray(listResp?.data)
        ? listResp.data.map((r) => `${r.collection}.${r.field}`)
        : []
    );
  }

  const key = `${relationConfig.collection}.${relationConfig.field}`;
  if (relationsCache.has(key)) {
    console.log(`  [SKIP] Relation '${key} -> ${relationConfig.related_collection}' exists.`);
    return;
  }

  await apiRequest('/relations', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(relationConfig),
  });
  relationsCache.add(key);
  console.log(`  [OK] Created relation '${key} -> ${relationConfig.related_collection}'.`);
}

/**
 * Ensure M2O file relation is registered with directus_files.
 */
export async function ensureFileRelation(token, collectionName, fieldName) {
  return ensureRelation(token, {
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
  });
}

/**
 * Update collection Studio metadata (translations, icon, sort, display_template, note).
 */
export async function ensureCollectionMeta(token, collectionName, metaPatch) {
  await apiRequest(`/collections/${collectionName}`, {
    method: 'PATCH',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ meta: metaPatch }),
  });
  console.log(`  [OK] Updated Studio metadata for '${collectionName}'.`);
}

/**
 * Ensure an organized Directus Media Library folder exists and return its UUID.
 * @returns {Promise<string>}
 */
export async function ensureFolder(token, folderName, parentId = null) {
  if (!foldersCache) {
    const resp = await apiRequest('/folders?limit=-1', { token });
    foldersCache = new Map();
    if (Array.isArray(resp?.data)) {
      for (const f of resp.data) {
        foldersCache.set(`${f.parent || 'root'}::${f.name}`, f.id);
      }
    }
  }

  const key = `${parentId || 'root'}::${folderName}`;
  if (foldersCache.has(key)) {
    console.log(`  [SKIP] Folder '${folderName}' exists.`);
    return foldersCache.get(key);
  }

  const created = await apiRequest('/folders', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      ...(parentId ? { parent: parentId } : {}),
    }),
  });
  foldersCache.set(key, created.data.id);
  console.log(`  [OK] Created media folder '${folderName}' (id=${created.data.id}).`);
  return created.data.id;
}

/**
 * Ensure a global default table/card preset exists for a collection in Directus Studio.
 */
export async function ensureCollectionPreset(token, collectionName, presetConfig) {
  if (!presetsCache) {
    const resp = await apiRequest('/presets?limit=-1', { token });
    presetsCache = new Map();
    if (Array.isArray(resp?.data)) {
      for (const p of resp.data) {
        if (!p.user && !p.role && !p.bookmark && p.collection) {
          presetsCache.set(p.collection, p);
        }
      }
    }
  }

  const existing = presetsCache.get(collectionName);
  const payload = {
    collection: collectionName,
    layout: presetConfig.layout || 'tabular',
    layout_query: presetConfig.layout_query || null,
    layout_options: presetConfig.layout_options || null,
  };

  if (existing) {
    await apiRequest(`/presets/${existing.id}`, {
      method: 'PATCH',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    console.log(`  [OK] Updated default Studio table preset for '${collectionName}'.`);
    return existing.id;
  }

  const created = await apiRequest('/presets', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  presetsCache.set(collectionName, created.data);
  console.log(`  [OK] Created default Studio table preset for '${collectionName}'.`);
  return created.data.id;
}

/**
 * Upload a local asset file idempotently by filename_download into an optional folder.
 * @returns {Promise<string | null>}
 */
export async function ensureUploadedAsset(token, relativePublicPath, title, folderId = null) {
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
    const fileRecord = existing.data[0];
    if (folderId && !fileRecord.folder) {
      await apiRequest(`/files/${fileRecord.id}`, {
        method: 'PATCH',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: folderId }),
      });
      console.log(`  [OK] Organized existing asset '${filename}' into folder.`);
    } else {
      console.log(`  [SKIP] Asset '${filename}' already uploaded (id=${fileRecord.id}).`);
    }
    return fileRecord.id;
  }

  const fileBuffer = await fs.readFile(fullPath);
  const ext = path.extname(filename).toLowerCase();
  const mimeMap = {
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
  };
  const contentType = mimeMap[ext] || 'application/octet-stream';

  const form = new FormData();
  form.append('title', title);
  if (folderId) {
    form.append('folder', folderId);
  }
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
