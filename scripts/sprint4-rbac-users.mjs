#!/usr/bin/env node
/**
 * @file sprint4-rbac-users.mjs
 * @description Idempotent Directus 12 RBAC, Team Account Provisioning, & Webhook Flow setup:
 *   1. Policy & Role `Editor Kampus` (CRUD 7 content collections + files, no admin settings access)
 *   2. Team accounts: `baak@pbjt.ac.id` and `aziz_azindani@pbjt.ac.id`
 *   3. Policy & Role `Build Reader` + `astro-builder-bot@pbjt.ac.id` static token for Cloudflare Pages
 *   4. Optional Directus Flow `Auto-Rebuild Cloudflare (Published Only)` when CLOUDFLARE_DEPLOY_HOOK_URL is set
 *
 * Env vars:
 *   DIRECTUS_URL, DIRECTUS_ADMIN_EMAIL, DIRECTUS_ADMIN_PASSWORD
 *   BAAK_PASSWORD            (optional — generates secure random password if unset & prints once)
 *   AZIZ_PASSWORD            (optional — generates secure random password if unset & prints once)
 *   ASTRO_BOT_TOKEN          (optional — generates secure random static token if unset & prints once)
 *   CLOUDFLARE_DEPLOY_HOOK_URL (optional — creates Draft/Published conditional rebuild Flow if provided)
 */

import crypto from 'node:crypto';
import { DIRECTUS_URL, apiRequest, authenticate } from './lib/directus-admin.mjs';

const CONTENT_COLLECTIONS = [
  'site_settings',
  'pmb_settings',
  'biaya_kuliah',
  'posts',
  'dosen',
  'fasilitas',
  'kegiatan_ukm',
];

function generateSecretHex(bytes = 12) {
  return crypto.randomBytes(bytes).toString('hex');
}

async function ensurePolicy(token, policyConfig) {
  const existing = await apiRequest(
    `/policies?filter[name][_eq]=${encodeURIComponent(policyConfig.name)}&limit=1`,
    { token }
  );
  if (Array.isArray(existing?.data) && existing.data.length > 0) {
    console.log(`[SKIP] Policy '${policyConfig.name}' exists (id=${existing.data[0].id}).`);
    return existing.data[0].id;
  }

  const created = await apiRequest('/policies', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(policyConfig),
  });
  console.log(`[OK] Created policy '${policyConfig.name}' (id=${created.data.id}).`);
  return created.data.id;
}

const policyPermissionsCache = new Map();

async function ensurePermission(token, policyId, collection, action, options = {}) {
  let existingKeys = policyPermissionsCache.get(policyId);
  if (!existingKeys) {
    const existing = await apiRequest(
      `/permissions?filter[policy][_eq]=${encodeURIComponent(policyId)}&limit=-1`,
      { token }
    );
    existingKeys = new Set(
      Array.isArray(existing?.data)
        ? existing.data.map((p) => `${p.collection}:${p.action}`)
        : []
    );
    policyPermissionsCache.set(policyId, existingKeys);
  }

  const key = `${collection}:${action}`;
  if (existingKeys.has(key)) {
    return;
  }

  await apiRequest('/permissions', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      policy: policyId,
      collection,
      action,
      permissions: options.permissions ?? {},
      validation: options.validation ?? {},
      presets: options.presets ?? {},
      fields: options.fields ?? ['*'],
    }),
  });
  existingKeys.add(key);
  console.log(`  [OK] Granted ${action.toUpperCase()} on '${collection}'.`);
}

async function ensureRole(token, roleConfig, policyId) {
  const existing = await apiRequest(
    `/roles?filter[name][_eq]=${encodeURIComponent(roleConfig.name)}&limit=1`,
    { token }
  );
  if (Array.isArray(existing?.data) && existing.data.length > 0) {
    console.log(`[SKIP] Role '${roleConfig.name}' exists (id=${existing.data[0].id}).`);
    return existing.data[0].id;
  }

  const created = await apiRequest('/roles', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...roleConfig,
      policies: [{ policy: policyId }],
    }),
  });
  console.log(`[OK] Created role '${roleConfig.name}' (id=${created.data.id}).`);
  return created.data.id;
}

async function ensureUser(token, userConfig) {
  const existing = await apiRequest(
    `/users?filter[email][_eq]=${encodeURIComponent(userConfig.email)}&limit=1`,
    { token }
  );
  if (Array.isArray(existing?.data) && existing.data.length > 0) {
    const existingUser = existing.data[0];
    if (existingUser.role !== userConfig.role) {
      await apiRequest(`/users/${existingUser.id}`, {
        method: 'PATCH',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: userConfig.role }),
      });
      console.log(`[OK] Updated role for user '${userConfig.email}'.`);
    } else {
      console.log(`[SKIP] User '${userConfig.email}' already exists.`);
    }
    return { created: false, id: existingUser.id };
  }

  const created = await apiRequest('/users', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(userConfig),
  });
  console.log(`[OK] Created user '${userConfig.email}' (id=${created.data.id}).`);
  return { created: true, id: created.data.id };
}

async function ensurePublishWebhookFlow(token, hookUrl) {
  const flowName = 'Auto-Rebuild Cloudflare (Published Only)';
  const existing = await apiRequest(
    `/flows?filter[name][_eq]=${encodeURIComponent(flowName)}&limit=1`,
    { token }
  );
  if (Array.isArray(existing?.data) && existing.data.length > 0) {
    console.log(`[SKIP] Flow '${flowName}' already exists.`);
    return;
  }

  // Create Flow triggered on create/update/delete across content collections
  const flowResp = await apiRequest('/flows', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: flowName,
      icon: 'rocket_launch',
      color: '#f59e0b',
      description: 'Hanya memicu rebuild Cloudflare Pages jika item berstatus published, dihapus, atau merupakan pengaturan global',
      status: 'active',
      trigger: 'hook',
      accountability: '$trigger',
      options: {
        type: 'action',
        scope: ['items.create', 'items.update', 'items.delete'],
        collections: CONTENT_COLLECTIONS,
      },
    }),
  });
  const flowId = flowResp.data.id;

  // Step 1: Filter out draft-only saves using inline Exec check
  const filterOpResp = await apiRequest('/operations', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      flow: flowId,
      name: 'Cek Apakah Bukan Draft',
      key: 'check_publish_state',
      type: 'exec',
      position_x: 19,
      position_y: 1,
      options: {
        code: `module.exports = async function(data) {
  const t = data.$trigger || {};
  const col = t.collection || '';
  const event = t.event || '';
  const status = t.payload && t.payload.status;

  if (col === 'site_settings' || col === 'pmb_settings') return { shouldBuild: true };
  if (event.endsWith('.delete')) return { shouldBuild: true };
  if (event.endsWith('.create')) return { shouldBuild: status === 'published' };
  if (status === 'draft' || status === 'archived') return { shouldBuild: false };
  return { shouldBuild: true };
};`,
      },
    }),
  });
  const filterOpId = filterOpResp.data.id;

  // Step 2: Condition branch
  const condOpResp = await apiRequest('/operations', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      flow: flowId,
      name: 'Lanjutkan Jika Published',
      key: 'branch_should_build',
      type: 'condition',
      position_x: 37,
      position_y: 1,
      options: {
        filter: {
          check_publish_state: {
            shouldBuild: { _eq: true },
          },
        },
      },
    }),
  });
  const condOpId = condOpResp.data.id;

  // Step 3: Trigger Cloudflare Deploy Hook
  const webhookOpResp = await apiRequest('/operations', {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      flow: flowId,
      name: 'Trigger Cloudflare Deploy Hook',
      key: 'trigger_cf_rebuild',
      type: 'request',
      position_x: 55,
      position_y: 1,
      options: {
        method: 'POST',
        url: hookUrl,
      },
    }),
  });
  const webhookOpId = webhookOpResp.data.id;

  // Wire flow -> filterOp -> condOp -> webhookOp
  await apiRequest(`/flows/${flowId}`, {
    method: 'PATCH',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation: filterOpId }),
  });
  await apiRequest(`/operations/${filterOpId}`, {
    method: 'PATCH',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resolve: condOpId }),
  });
  await apiRequest(`/operations/${condOpId}`, {
    method: 'PATCH',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resolve: webhookOpId }),
  });

  console.log(`[OK] Created & wired Directus Flow '${flowName}'.`);
}

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const token = await authenticate();
  console.log('[OK] Authenticated.');

  // 1. Editor Kampus Policy & Role
  const editorPolicyId = await ensurePolicy(token, {
    name: 'Editor Kampus Policy',
    icon: 'edit_note',
    description: 'Hak kelola konten kampus PBJT (tanpa akses Data Model / Settings)',
    admin_access: false,
    app_access: true,
    enforce_tfa: false,
  });

  for (const col of CONTENT_COLLECTIONS) {
    for (const action of ['create', 'read', 'update', 'delete']) {
      await ensurePermission(token, editorPolicyId, col, action);
    }
  }
  for (const mediaCol of ['directus_files', 'directus_folders']) {
    for (const action of ['create', 'read', 'update', 'delete']) {
      await ensurePermission(token, editorPolicyId, mediaCol, action);
    }
  }

  // App Access Minimum system permissions so non-admin editors can load Studio & update own password
  await ensurePermission(token, editorPolicyId, 'directus_users', 'read', {
    permissions: { id: { _eq: '$CURRENT_USER' } },
  });
  await ensurePermission(token, editorPolicyId, 'directus_users', 'update', {
    permissions: { id: { _eq: '$CURRENT_USER' } },
    fields: ['first_name', 'last_name', 'password', 'avatar', 'language', 'theme_light', 'theme_dark'],
  });
  await ensurePermission(token, editorPolicyId, 'directus_presets', 'read', {
    permissions: { _or: [{ user: { _eq: '$CURRENT_USER' } }, { user: { _null: true } }] },
  });
  for (const action of ['create', 'update', 'delete']) {
    await ensurePermission(token, editorPolicyId, 'directus_presets', action, {
      permissions: { user: { _eq: '$CURRENT_USER' } },
      presets: { user: '$CURRENT_USER' },
    });
  }
  for (const sysReadCol of ['directus_roles', 'directus_settings', 'directus_dashboards', 'directus_panels']) {
    await ensurePermission(token, editorPolicyId, sysReadCol, 'read');
  }

  const editorRoleId = await ensureRole(
    token,
    {
      name: 'Editor Kampus',
      icon: 'groups',
      description: 'Tim pengelola konten website PBJT (1-3 orang)',
    },
    editorPolicyId
  );

  // 2. Provision Team Accounts (`baak` and `aziz_azindani`)
  const baakPassword = process.env.BAAK_PASSWORD || generateSecretHex(10);
  const azizPassword = process.env.AZIZ_PASSWORD || generateSecretHex(10);

  const baakRes = await ensureUser(token, {
    first_name: 'BAAK',
    last_name: 'PBJT',
    email: 'baak@pbjt.ac.id',
    password: baakPassword,
    status: 'active',
    role: editorRoleId,
  });

  const azizRes = await ensureUser(token, {
    first_name: 'Aziz',
    last_name: 'Azindani',
    email: 'aziz_azindani@pbjt.ac.id',
    password: azizPassword,
    status: 'active',
    role: editorRoleId,
  });

  // 3. Build Reader Policy, Role & Bot Service Account
  const readerPolicyId = await ensurePolicy(token, {
    name: 'Build Reader Policy',
    icon: 'visibility',
    description: 'Read-only untuk proses static build Astro di Cloudflare Pages',
    admin_access: false,
    app_access: false,
    enforce_tfa: false,
  });

  for (const col of CONTENT_COLLECTIONS) {
    await ensurePermission(token, readerPolicyId, col, 'read');
  }
  await ensurePermission(token, readerPolicyId, 'directus_files', 'read');

  const readerRoleId = await ensureRole(
    token,
    {
      name: 'Build Reader',
      icon: 'smart_toy',
      description: 'Service role khusus Astro build-time fetcher',
    },
    readerPolicyId
  );

  const botToken = process.env.ASTRO_BOT_TOKEN || generateSecretHex(32);
  const botRes = await ensureUser(token, {
    first_name: 'Astro',
    last_name: 'Builder Bot',
    email: 'astro-builder-bot@pbjt.ac.id',
    password: generateSecretHex(16),
    status: 'active',
    role: readerRoleId,
    token: botToken,
  });

  // 4. Optional Conditional Webhook Flow
  const hookUrl = process.env.CLOUDFLARE_DEPLOY_HOOK_URL;
  if (hookUrl) {
    await ensurePublishWebhookFlow(token, hookUrl);
  } else {
    console.log('[INFO] CLOUDFLARE_DEPLOY_HOOK_URL belum diisi — pembuatan Directus Flow dilewati (bisa dijalankan ulang nanti saat URL hook sudah dibuat).');
  }

  console.log('\n=== RINGKASAN AKUN BARU (Simpan Aman, Jangan Di-Commit) ===');
  if (baakRes.created) console.log(`- baak@pbjt.ac.id          | password: ${baakPassword}`);
  if (azizRes.created) console.log(`- aziz_azindani@pbjt.ac.id | password: ${azizPassword}`);
  if (botRes.created) console.log(`- astro-builder-bot DIRECTUS_TOKEN: ${botToken}`);
  console.log('\nSprint 4 RBAC & user provisioning completed.');
}

main().catch((err) => {
  console.error('\n[FATAL] Sprint 4 setup failed:', err.message);
  process.exit(1);
});
