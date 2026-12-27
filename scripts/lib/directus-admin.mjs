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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PBJT_ASTRO_PUBLIC = path.resolve(__dirname, '../../../pbjt-astro/public');
export const DIRECTUS_URL = (process.env.DIRECTUS_URL || 'https://cms.pbjt.ac.id').replace(/\/+$/, '');

/**
 * Execute HTTP request to Directus API with timeout and structured error reporting.
 * @param {string} endpoint
 * @param {RequestInit & { token?: string }} [options]
 * @returns {Promise<any>}
 */
export async function apiRequest(endpoint, options = {}) {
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

/**
 * Ensure a collection exists in Directus (create if missing).
 */
export async function ensureCollection(token, collectionConfig) {
  const name = collectionConfig.collection;
  const listResp = await apiRequest('/collections', { token });
  const exists = Array.isArray(listResp?.data) && listResp.data.some((c) => c.collection === name);

  if (exists) {
    console.log(`[SKIP] Collection '${name}' already exists.`);
    return;
  }

  await apiRequest('/collections', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(collectionConfig),
  });
  console.log(`[OK] Created collection '${name}'.`);
}

/**
 * Ensure a field exists in a collection (create if missing).
 */
export async function ensureField(token, collectionName, fieldConfig) {
  const fieldName = fieldConfig.field;
  const listResp = await apiRequest(`/fields/${collectionName}`, { token });
  const exists = Array.isArray(listResp?.data) && listResp.data.some((f) => f.field === fieldName);

  if (exists) {
    console.log(`  [SKIP] Field '${collectionName}.${fieldName}' exists.`);
    return;
  }

  await apiRequest(`/fields/${collectionName}`, {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fieldConfig),
  });
  console.log(`  [OK] Created field '${collectionName}.${fieldName}'.`);
}

/**
 * Ensure M2O file relation is registered with directus_files.
 */
export async function ensureFileRelation(token, collectionName, fieldName) {
  const listResp = await apiRequest('/relations?limit=-1', { token });
  const exists =
    Array.isArray(listResp?.data) &&
    listResp.data.some((r) => r.collection === collectionName && r.field === fieldName);

  if (exists) {
    console.log(`  [SKIP] Relation '${collectionName}.${fieldName} -> directus_files' exists.`);
    return;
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

/**
 * Upload a local asset file idempotently by filename_download.
 * @returns {Promise<string | null>}
 */
export async function ensureUploadedAsset(token, relativePublicPath, title) {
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
