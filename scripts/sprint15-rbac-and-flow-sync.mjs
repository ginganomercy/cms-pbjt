#!/usr/bin/env node
/**
 * @file sprint15-rbac-and-flow-sync.mjs
 * @description Idempotent Directus RBAC expansion & Flow update for Sprint 15:
 *   1. Grants CRUD permissions on all 11 new Sprint 12-14 collections to `Editor Kampus Policy`
 *   2. Grants READ permissions on all 11 new Sprint 12-14 collections to `Build Reader Policy`
 *   3. Expands existing Flow `Auto-Rebuild Cloudflare (Published Only)` scope and Exec filter
 *      to watch all 18 collections (keeping Flow count at 1/5 on Directus Core)
 */

import { DIRECTUS_URL, apiRequest, authenticate } from './lib/directus-admin.mjs';

const EDITOR_POLICY_NAME = 'Editor Kampus Policy';
const READER_POLICY_NAME = 'Build Reader Policy';
const FLOW_NAME = 'Auto-Rebuild Cloudflare (Published Only)';

const NEW_COLLECTIONS = [
  'pages',
  'page_media',
  'page_documents',
  'prodi',
  'dokumen_akademik',
  'akreditasi_items',
  'struktur_pimpinan',
  'ukm_profil',
  'posts_gallery',
  'fasilitas_gallery',
  'kegiatan_ukm_gallery',
];

const ALL_CONTENT_COLLECTIONS = [
  'site_settings',
  'pmb_settings',
  'biaya_kuliah',
  'posts',
  'dosen',
  'fasilitas',
  'kegiatan_ukm',
  ...NEW_COLLECTIONS,
];

const UPDATED_EXEC_CODE = `module.exports = async function(data) {
  const t = data.$trigger || {};
  const col = t.collection || '';
  const event = t.event || '';
  const status = t.payload && t.payload.status;

  const ALWAYS_REBUILD_COLLECTIONS = new Set([
    'site_settings',
    'pmb_settings',
    'posts_gallery',
    'fasilitas_gallery',
    'kegiatan_ukm_gallery',
  ]);

  if (ALWAYS_REBUILD_COLLECTIONS.has(col)) return { shouldBuild: true };
  if (event.endsWith('.delete')) return { shouldBuild: true };
  if (event.endsWith('.create')) return { shouldBuild: status === 'published' };
  if (status === 'draft' || status === 'archived') return { shouldBuild: false };
  return { shouldBuild: true };
};`;

async function findPolicyByName(token, name) {
  const resp = await apiRequest(
    `/policies?filter[name][_eq]=${encodeURIComponent(name)}&limit=1`,
    { token }
  );
  if (!Array.isArray(resp?.data) || resp.data.length === 0) {
    throw new Error(`Policy '${name}' not found. Run sprint4-rbac-users.mjs first.`);
  }
  return resp.data[0].id;
}

async function syncPolicyPermissions(token, policyId, collections, actions) {
  const existing = await apiRequest(
    `/permissions?filter[policy][_eq]=${encodeURIComponent(policyId)}&limit=-1`,
    { token }
  );
  const existingKeys = new Set(
    Array.isArray(existing?.data)
      ? existing.data.map((p) => `${p.collection}:${p.action}`)
      : []
  );

  for (const col of collections) {
    for (const action of actions) {
      const key = `${col}:${action}`;
      if (existingKeys.has(key)) {
        continue;
      }

      // Directus 12 Core forbids non-empty custom permission/validation/presets filters
      await apiRequest('/permissions', {
        method: 'POST',
        token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          policy: policyId,
          collection: col,
          action,
          permissions: {},
          validation: {},
          presets: {},
          fields: ['*'],
        }),
      });
      existingKeys.add(key);
      console.log(`  [OK] Granted ${action.toUpperCase()} on '${col}'.`);
    }
  }
}

async function syncPublishFlowScope(token) {
  const flowResp = await apiRequest(
    `/flows?filter[name][_eq]=${encodeURIComponent(FLOW_NAME)}&limit=1`,
    { token }
  );
  if (!Array.isArray(flowResp?.data) || flowResp.data.length === 0) {
    console.log(`[INFO] Flow '${FLOW_NAME}' belum ada (akan otomatis tercakup jika sprint4 dijalankan dengan CLOUDFLARE_DEPLOY_HOOK_URL).`);
    return;
  }

  const flow = flowResp.data[0];
  const currentCols = flow.options?.collections || [];
  const needsTriggerPatch = flow.trigger !== 'event' || flow.accountability !== 'all';
  const needsScopePatch =
    ALL_CONTENT_COLLECTIONS.length !== currentCols.length ||
    ALL_CONTENT_COLLECTIONS.some((c) => !currentCols.includes(c));

  if (needsTriggerPatch || needsScopePatch) {
    await apiRequest(`/flows/${flow.id}`, {
      method: 'PATCH',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trigger: 'event',
        accountability: 'all',
        options: {
          ...(flow.options || {}),
          type: 'action',
          scope: ['items.create', 'items.update', 'items.delete'],
          collections: ALL_CONTENT_COLLECTIONS,
        },
      }),
    });
    console.log(
      `[OK] Synced Flow '${FLOW_NAME}' (trigger=event, accountability=all, collections=${ALL_CONTENT_COLLECTIONS.length}).`
    );
  } else {
    console.log(`[SKIP] Flow '${FLOW_NAME}' trigger & collection scope already up to date.`);
  }

  const opsResp = await apiRequest(
    `/operations?filter[flow][_eq]=${encodeURIComponent(flow.id)}&limit=-1`,
    { token }
  );
  const execOp = Array.isArray(opsResp?.data)
    ? opsResp.data.find((op) => op.key === 'check_publish_state' || op.type === 'exec')
    : null;

  if (execOp && execOp.options?.code !== UPDATED_EXEC_CODE) {
    await apiRequest(`/operations/${execOp.id}`, {
      method: 'PATCH',
      token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        options: {
          ...(execOp.options || {}),
          code: UPDATED_EXEC_CODE,
        },
      }),
    });
    console.log("[OK] Updated Flow Exec filter to support gallery junctions & page media.");
  } else if (execOp) {
    console.log('[SKIP] Flow Exec filter already up to date.');
  }
}

async function main() {
  console.log(`Connecting to Directus at: ${DIRECTUS_URL}`);
  const token = await authenticate();
  console.log('[OK] Authenticated.');

  const editorPolicyId = await findPolicyByName(token, EDITOR_POLICY_NAME);
  console.log(`Syncing '${EDITOR_POLICY_NAME}' CRUD permissions...`);
  await syncPolicyPermissions(token, editorPolicyId, ALL_CONTENT_COLLECTIONS, [
    'create',
    'read',
    'update',
    'delete',
  ]);

  const readerPolicyId = await findPolicyByName(token, READER_POLICY_NAME);
  console.log(`Syncing '${READER_POLICY_NAME}' READ permissions...`);
  await syncPolicyPermissions(token, readerPolicyId, ALL_CONTENT_COLLECTIONS, ['read']);

  await syncPublishFlowScope(token);
  console.log('\nSprint 15 RBAC & Flow synchronization completed.');
}

main().catch((err) => {
  console.error('\n[FATAL] Sprint 15 setup failed:', err.message);
  process.exit(1);
});
