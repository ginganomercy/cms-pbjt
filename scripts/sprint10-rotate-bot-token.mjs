#!/usr/bin/env node
/**
 * @file sprint10-rotate-bot-token.mjs
 * @description Rotate the static API token for `astro-builder-bot@pbjt.ac.id`
 * without altering user roles, collections, or existing content.
 *
 * Env vars:
 *   DIRECTUS_URL
 *   DIRECTUS_ADMIN_EMAIL
 *   DIRECTUS_ADMIN_PASSWORD
 *   NEW_ASTRO_BOT_TOKEN (optional — generates secure 64-char hex token when omitted)
 */

import crypto from 'node:crypto';
import { DIRECTUS_URL, apiRequest, authenticate } from './lib/directus-admin.mjs';

const BOT_EMAIL = 'astro-builder-bot@pbjt.ac.id';
const TOKEN_RANDOM_BYTES = 32;

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const adminToken = await authenticate();
  console.log('[OK] Authenticated as admin.');

  const existing = await apiRequest(
    `/users?filter[email][_eq]=${encodeURIComponent(BOT_EMAIL)}&limit=1`,
    { token: adminToken }
  );

  if (!Array.isArray(existing?.data) || existing.data.length === 0) {
    throw new Error(`Service account '${BOT_EMAIL}' not found. Run sprint4-rbac-users.mjs first.`);
  }

  const botUser = existing.data[0];
  const nextToken =
    process.env.NEW_ASTRO_BOT_TOKEN || crypto.randomBytes(TOKEN_RANDOM_BYTES).toString('hex');

  await apiRequest(`/users/${botUser.id}`, {
    method: 'PATCH',
    token: adminToken,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: nextToken }),
  });

  console.log(`[OK] Rotated static DIRECTUS_TOKEN for '${BOT_EMAIL}'.`);
  console.log(`NEW DIRECTUS_TOKEN=${nextToken}`);
  console.log('Simpan token ini hanya ke Cloudflare Pages Environment Variables (Secret), jangan ke Git.');
}

main().catch((err) => {
  console.error('\n[FATAL] Token rotation failed:', err.message);
  process.exit(1);
});
