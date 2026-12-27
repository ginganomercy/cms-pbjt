#!/usr/bin/env node
/**
 * @file test-sprints-local.mjs
 * @description Local end-to-end integration test suite for Sprint 2, 3, and 4 scripts.
 * Simulates Directus 12 REST API behaviors (including strict 403 on missing single-field
 * lookups, singleton default_value behavior, unique slugs, and 100 req/min rate limit).
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEST_ADMIN_EMAIL = 'admin@pbjt.ac.id';
const TEST_ADMIN_PASSWORD = 'test-admin-password';
const TEST_ADMIN_TOKEN = 'mock-admin-jwt-token';
const TEST_HOOK_URL = 'https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/mock-hook';
const RATE_LIMIT_MAX_PER_RUN = 100;

function createMockDirectusState() {
  return {
    requestCount: 0,
    collections: new Map(),
    fields: new Map(),
    relations: [],
    items: new Map(),
    files: [],
    folders: [],
    presets: [],
    policies: [],
    permissions: [],
    roles: [],
    users: [
      {
        id: crypto.randomUUID(),
        email: TEST_ADMIN_EMAIL,
        first_name: 'Admin',
        last_name: 'PBJT',
        role: 'admin-role',
        status: 'active',
      },
    ],
    flows: [],
    operations: [],
  };
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function startMockDirectusServer(state) {
  const server = http.createServer(async (req, res) => {
    state.requestCount += 1;

    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = url.pathname;
    const method = req.method || 'GET';

    // Auth login
    if (method === 'POST' && pathname === '/auth/login') {
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString('utf8'));
      if (body.email !== TEST_ADMIN_EMAIL || body.password !== TEST_ADMIN_PASSWORD) {
        return sendJson(res, 401, {
          errors: [{ message: 'Invalid user credentials.', extensions: { code: 'INVALID_CREDENTIALS' } }],
        });
      }
      return sendJson(res, 200, { data: { access_token: TEST_ADMIN_TOKEN } });
    }

    // Require admin bearer token for all other routes
    if (req.headers.authorization !== `Bearer ${TEST_ADMIN_TOKEN}`) {
      return sendJson(res, 403, { errors: [{ message: 'Forbidden', extensions: { code: 'FORBIDDEN' } }] });
    }

    // Collections
    if (method === 'GET' && pathname === '/collections') {
      return sendJson(res, 200, { data: Array.from(state.collections.values()) });
    }
    if (method === 'POST' && pathname === '/collections') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const name = body.collection;
      if (state.collections.has(name)) {
        return sendJson(res, 400, { errors: [{ message: `Collection ${name} already exists` }] });
      }
      state.collections.set(name, body);
      state.fields.set(name, [{ field: 'id', type: 'integer', schema: {}, meta: {} }]);
      state.items.set(name, body.meta?.singleton ? { id: 1 } : []);
      return sendJson(res, 200, { data: body });
    }
    const collectionPatchMatch = pathname.match(/^\/collections\/([^/]+)$/);
    if (method === 'PATCH' && collectionPatchMatch) {
      const col = collectionPatchMatch[1];
      const existingCol = state.collections.get(col);
      if (!existingCol) return sendJson(res, 404, { errors: [{ message: `Collection ${col} not found` }] });
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      existingCol.meta = { ...(existingCol.meta || {}), ...(body.meta || {}) };
      return sendJson(res, 200, { data: existingCol });
    }

    // Fields (simulate Directus 403 on single-field probe, 200 on list)
    const fieldsListMatch = pathname.match(/^\/fields\/([^/]+)$/);
    if (fieldsListMatch) {
      const col = fieldsListMatch[1];
      if (!state.collections.has(col)) {
        return sendJson(res, 403, { errors: [{ message: "You don't have permission to access this." }] });
      }
      if (method === 'GET') {
        return sendJson(res, 200, { data: state.fields.get(col) });
      }
      if (method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8'));
        const list = state.fields.get(col);
        if (list.some((f) => f.field === body.field)) {
          return sendJson(res, 400, { errors: [{ message: `Field ${col}.${body.field} already exists` }] });
        }
        list.push(body);
        // Simulate Directus singleton default_value behavior (root cause caught earlier)
        if (state.collections.get(col)?.meta?.singleton && body.schema?.default_value !== undefined) {
          state.items.get(col)[body.field] = body.schema.default_value;
        }
        return sendJson(res, 200, { data: body });
      }
    }
    if (pathname.match(/^\/fields\/[^/]+\/[^/]+$/)) {
      return sendJson(res, 403, { errors: [{ message: 'Single field probe forbidden as in real Directus 12' }] });
    }

    // Relations (simulate Directus 12: only /relations and /relations?limit=-1 work, /relations/:col returns 403)
    if (method === 'GET' && pathname === '/relations') {
      return sendJson(res, 200, { data: state.relations });
    }
    if (method === 'POST' && pathname === '/relations') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      state.relations.push(body);
      return sendJson(res, 200, { data: body });
    }
    if (pathname.startsWith('/relations/')) {
      return sendJson(res, 403, { errors: [{ message: 'Invalid relation route' }] });
    }

    // Files
    if (method === 'GET' && pathname === '/files') {
      const filenameFilter = url.searchParams.get('filter[filename_download][_eq]');
      const matches = filenameFilter
        ? state.files.filter((f) => f.filename_download === filenameFilter)
        : state.files;
      return sendJson(res, 200, { data: matches });
    }
    if (method === 'POST' && pathname === '/files') {
      const raw = await readBody(req);
      const rawStr = raw.toString('latin1');
      const fnameMatch = rawStr.match(/filename="([^"]+)"/);
      const folderMatch = rawStr.match(/name="folder"\r?\n\r?\n([^\r\n]+)/);
      const filename = fnameMatch ? fnameMatch[1] : `file-${state.files.length + 1}.bin`;
      const record = {
        id: crypto.randomUUID(),
        filename_download: filename,
        folder: folderMatch ? folderMatch[1].trim() : null,
        filesize: raw.length,
      };
      state.files.push(record);
      return sendJson(res, 200, { data: record });
    }
    const filePatchMatch = pathname.match(/^\/files\/([^/]+)$/);
    if (method === 'PATCH' && filePatchMatch) {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const file = state.files.find((f) => f.id === filePatchMatch[1]);
      if (!file) return sendJson(res, 404, { errors: [{ message: 'File not found' }] });
      Object.assign(file, body);
      return sendJson(res, 200, { data: file });
    }

    // Folders
    if (method === 'GET' && pathname === '/folders') {
      return sendJson(res, 200, { data: state.folders });
    }
    if (method === 'POST' && pathname === '/folders') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const record = { id: crypto.randomUUID(), parent: body.parent || null, ...body };
      state.folders.push(record);
      return sendJson(res, 200, { data: record });
    }

    // Presets
    if (method === 'GET' && pathname === '/presets') {
      return sendJson(res, 200, { data: state.presets });
    }
    if (method === 'POST' && pathname === '/presets') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const record = { id: state.presets.length + 1, user: null, role: null, bookmark: null, ...body };
      state.presets.push(record);
      return sendJson(res, 200, { data: record });
    }
    const presetPatchMatch = pathname.match(/^\/presets\/([^/]+)$/);
    if (method === 'PATCH' && presetPatchMatch) {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const preset = state.presets.find((p) => String(p.id) === presetPatchMatch[1]);
      if (!preset) return sendJson(res, 404, { errors: [{ message: 'Preset not found' }] });
      Object.assign(preset, body);
      return sendJson(res, 200, { data: preset });
    }

    // Items
    const itemMatch = pathname.match(/^\/items\/([^/]+)$/);
    if (itemMatch) {
      const col = itemMatch[1];
      if (!state.collections.has(col)) {
        return sendJson(res, 403, { errors: [{ message: `Collection ${col} not found` }] });
      }
      const isSingleton = state.collections.get(col)?.meta?.singleton;
      if (method === 'GET') {
        return sendJson(res, 200, { data: state.items.get(col) });
      }
      if (method === 'PATCH' && isSingleton) {
        const body = JSON.parse((await readBody(req)).toString('utf8'));
        const updated = { ...state.items.get(col), ...body };
        state.items.set(col, updated);
        return sendJson(res, 200, { data: updated });
      }
      if (method === 'POST' && !isSingleton) {
        const body = JSON.parse((await readBody(req)).toString('utf8'));
        const rows = Array.isArray(body) ? body : [body];
        const target = state.items.get(col);
        for (const r of rows) {
          target.push({ id: target.length + 1, ...r });
        }
        return sendJson(res, 200, { data: body });
      }
    }

    // Policies
    if (method === 'GET' && pathname === '/policies') {
      const nameFilter = url.searchParams.get('filter[name][_eq]');
      const matches = nameFilter ? state.policies.filter((p) => p.name === nameFilter) : state.policies;
      return sendJson(res, 200, { data: matches });
    }
    if (method === 'POST' && pathname === '/policies') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const record = { id: crypto.randomUUID(), ...body };
      state.policies.push(record);
      return sendJson(res, 200, { data: record });
    }

    // Permissions
    if (method === 'GET' && pathname === '/permissions') {
      const policyFilter = url.searchParams.get('filter[policy][_eq]');
      const matches = policyFilter
        ? state.permissions.filter((p) => p.policy === policyFilter)
        : state.permissions;
      return sendJson(res, 200, { data: matches });
    }
    if (method === 'POST' && pathname === '/permissions') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const hasCustomFilter =
        (body.permissions && Object.keys(body.permissions).length > 0) ||
        (body.validation && Object.keys(body.validation).length > 0) ||
        (body.presets && Object.keys(body.presets).length > 0) ||
        (Array.isArray(body.fields) && !(body.fields.length === 1 && body.fields[0] === '*'));
      if (hasCustomFilter) {
        return sendJson(res, 403, {
          errors: [
            {
              message: 'custom_permission_rules_enabled is a restricted resource.',
              extensions: { category: 'custom_permission_rules_enabled', code: 'RESOURCE_RESTRICTED' },
            },
          ],
        });
      }
      const record = { id: state.permissions.length + 1, ...body };
      state.permissions.push(record);
      return sendJson(res, 200, { data: record });
    }

    // Roles
    if (method === 'GET' && pathname === '/roles') {
      const nameFilter = url.searchParams.get('filter[name][_eq]');
      const matches = nameFilter ? state.roles.filter((r) => r.name === nameFilter) : state.roles;
      return sendJson(res, 200, { data: matches });
    }
    if (method === 'POST' && pathname === '/roles') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const record = { id: crypto.randomUUID(), ...body };
      state.roles.push(record);
      return sendJson(res, 200, { data: record });
    }

    // Users
    if (method === 'GET' && pathname === '/users') {
      const emailFilter = url.searchParams.get('filter[email][_eq]');
      const matches = emailFilter ? state.users.filter((u) => u.email === emailFilter) : state.users;
      return sendJson(res, 200, { data: matches });
    }
    if (method === 'POST' && pathname === '/users') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      if (state.users.some((u) => u.email === body.email)) {
        return sendJson(res, 400, { errors: [{ message: `Duplicate user ${body.email}` }] });
      }
      const record = { id: crypto.randomUUID(), ...body };
      state.users.push(record);
      return sendJson(res, 200, { data: record });
    }

    // Flows
    if (method === 'GET' && pathname === '/flows') {
      const nameFilter = url.searchParams.get('filter[name][_eq]');
      const matches = nameFilter ? state.flows.filter((f) => f.name === nameFilter) : state.flows;
      return sendJson(res, 200, { data: matches });
    }
    if (method === 'POST' && pathname === '/flows') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const record = { id: crypto.randomUUID(), ...body };
      state.flows.push(record);
      return sendJson(res, 200, { data: record });
    }
    const flowPatchMatch = pathname.match(/^\/flows\/([^/]+)$/);
    if (method === 'PATCH' && flowPatchMatch) {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const flow = state.flows.find((f) => f.id === flowPatchMatch[1]);
      if (!flow) return sendJson(res, 404, { errors: [{ message: 'Flow not found' }] });
      Object.assign(flow, body);
      return sendJson(res, 200, { data: flow });
    }

    // Operations
    if (method === 'GET' && pathname === '/operations') {
      const flowFilter = url.searchParams.get('filter[flow][_eq]');
      const matches = flowFilter
        ? state.operations.filter((o) => o.flow === flowFilter)
        : state.operations;
      return sendJson(res, 200, { data: matches });
    }
    if (method === 'POST' && pathname === '/operations') {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const record = { id: crypto.randomUUID(), ...body };
      state.operations.push(record);
      return sendJson(res, 200, { data: record });
    }
    const opPatchMatch = pathname.match(/^\/operations\/([^/]+)$/);
    if (method === 'PATCH' && opPatchMatch) {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const op = state.operations.find((o) => o.id === opPatchMatch[1]);
      if (!op) return sendJson(res, 404, { errors: [{ message: 'Operation not found' }] });
      Object.assign(op, body);
      return sendJson(res, 200, { data: op });
    }

    return sendJson(res, 404, { errors: [{ message: `Unhandled mock route: ${method} ${pathname}` }] });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function runScript(scriptName, env) {
  const scriptPath = path.join(__dirname, scriptName);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`${scriptName} exited with ${code}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
      }
    });
  });
}

async function main() {
  const state = createMockDirectusState();
  const { server, port } = await startMockDirectusServer(state);
  const env = {
    DIRECTUS_URL: `http://127.0.0.1:${port}`,
    DIRECTUS_ADMIN_EMAIL: TEST_ADMIN_EMAIL,
    DIRECTUS_ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
    BAAK_PASSWORD: 'test-baak-password',
    AZIZ_PASSWORD: 'test-aziz-password',
    CLOUDFLARE_DEPLOY_HOOK_URL: TEST_HOOK_URL,
  };

  try {
    console.log('--- Run 1 (Cold Bootstrap) ---');
    await runScript('sprint2-seed-global.mjs', env);
    await runScript('sprint3-collections.mjs', env);
    await runScript('sprint4-rbac-users.mjs', env);
    await runScript('sprint11-media-folders-and-globals.mjs', env);
    await runScript('sprint12-pages-and-media-slots.mjs', env);
    await runScript('sprint13-galleries-and-ukm.mjs', env);
    await runScript('sprint14-academic-and-org.mjs', env);
    await runScript('sprint15-rbac-and-flow-sync.mjs', env);

    const run1Requests = state.requestCount;
    console.log(`Run 1 total API requests: ${run1Requests}`);

    // Assert collections (18/25 Directus Core budget)
    assert.deepEqual(
      Array.from(state.collections.keys()).sort(),
      [
        'akreditasi_items',
        'biaya_kuliah',
        'dokumen_akademik',
        'dosen',
        'fasilitas',
        'fasilitas_gallery',
        'kegiatan_ukm',
        'kegiatan_ukm_gallery',
        'page_documents',
        'page_media',
        'pages',
        'pmb_settings',
        'posts',
        'posts_gallery',
        'prodi',
        'site_settings',
        'struktur_pimpinan',
        'ukm_profil',
      ]
    );

    // Assert singletons seeded properly (including pmb_settings despite default_value)
    const siteSettings = state.items.get('site_settings');
    assert.equal(siteSettings.ticker_active, true);
    assert.equal(siteSettings.ticker_badge, 'Pengumuman!');
    assert.match(siteSettings.ticker_text, /2026\/2027/);

    const pmbSettings = state.items.get('pmb_settings');
    assert.equal(pmbSettings.academic_year, '2026/2027');
    assert.equal(pmbSettings.summary_depan.length, 5);
    assert.equal(pmbSettings.summary_belakang.length, 5);
    assert.equal(pmbSettings.registration_url, 'https://pmb.pbjt.ac.id');
    assert.equal(pmbSettings.jadwal_gelombang_json.length, 4);
    assert.equal(state.folders.length, 7, 'Should create 7 organized media folders');
    assert.equal(state.files.length, 6, 'Should upload 4 brochure images + 1 PDF + 1 logo-pbjt-s.png');
    assert.equal(state.presets.length, 13, 'Should create default table presets for 13 list collections');
    assert.equal(siteSettings.hero_title, 'Bangun Masa Depan Bersama');
    assert.ok(siteSettings.logo_header, 'logo_header should be linked');

    // Assert biaya_kuliah
    const biayaRows = state.items.get('biaya_kuliah');
    assert.equal(biayaRows.length, 3);
    assert.equal(biayaRows[2].is_highlighted, true);

    // Assert relations (28 previous + 3 prodi + 1 dokumen_akademik + 1 akreditasi_items + 1 struktur_pimpinan = 34)
    assert.equal(state.relations.length, 34);
    const pageMediaRel = state.relations.find((r) => r.collection === 'page_media' && r.field === 'page');
    assert.equal(pageMediaRel?.meta?.one_field, 'media_items');
    const pageDocsRel = state.relations.find((r) => r.collection === 'page_documents' && r.field === 'page');
    assert.equal(pageDocsRel?.meta?.one_field, 'document_items');
    const postsGalRel = state.relations.find((r) => r.collection === 'posts_gallery' && r.field === 'post_id');
    assert.equal(postsGalRel?.meta?.one_field, 'gallery');

    // Assert RBAC & Users
    assert.equal(state.policies.length, 2);
    assert.equal(state.roles.length, 2);
    assert.equal(state.users.length, 4); // admin + baak + aziz + astro-builder-bot
    const baak = state.users.find((u) => u.email === 'baak@pbjt.ac.id');
    const aziz = state.users.find((u) => u.email === 'aziz_azindani@pbjt.ac.id');
    const bot = state.users.find((u) => u.email === 'astro-builder-bot@pbjt.ac.id');
    assert.ok(baak && aziz && bot);
    assert.ok(bot.token && bot.token.length >= 32);

    // Editor Kampus: 80 (18 collections * 4 + 2 media * 4); Build Reader: 19 (18 collections + directus_files) -> total 99
    assert.equal(state.permissions.length, 99);

    // Assert Flow expanded cleanly without adding a second flow
    assert.equal(state.flows.length, 1);
    assert.equal(state.flows[0].trigger, 'event', 'Flow trigger must be Directus Event Hook (event)');
    assert.equal(state.flows[0].accountability, 'all', 'Flow accountability must track activity & logs (all)');
    assert.equal(state.operations.length, 3);
    assert.ok(state.flows[0].operation, 'Flow must have starting operation wired');
    assert.equal(state.flows[0].options.collections.length, 18, 'Flow must watch all 18 collections');
    const execOp = state.operations.find((o) => o.key === 'check_publish_state');
    assert.match(execOp.options.code, /posts_gallery/);

    console.log('--- Run 2 (Idempotency Check) ---');
    state.requestCount = 0;
    await runScript('sprint2-seed-global.mjs', env);
    await runScript('sprint3-collections.mjs', env);
    await runScript('sprint4-rbac-users.mjs', env);
    await runScript('sprint11-media-folders-and-globals.mjs', env);
    await runScript('sprint12-pages-and-media-slots.mjs', env);
    await runScript('sprint13-galleries-and-ukm.mjs', env);
    await runScript('sprint14-academic-and-org.mjs', env);
    await runScript('sprint15-rbac-and-flow-sync.mjs', env);

    const run2Requests = state.requestCount;
    console.log(`Run 2 total API requests: ${run2Requests}`);

    assert.equal(state.items.get('biaya_kuliah').length, 3, 'No duplicate biaya_kuliah rows');
    assert.equal(state.folders.length, 7, 'No duplicate folders created');
    assert.equal(state.files.length, 6, 'No duplicate files uploaded');
    assert.equal(state.presets.length, 13, 'No duplicate global presets created');
    assert.equal(state.users.length, 4, 'No duplicate users created');
    assert.equal(state.permissions.length, 99, 'No duplicate permissions created');
    assert.equal(state.flows.length, 1, 'No duplicate flows created');
    assert.ok(run2Requests < RATE_LIMIT_MAX_PER_RUN, `Idempotent rerun exceeded ${RATE_LIMIT_MAX_PER_RUN} requests: ${run2Requests}`);

    console.log('\n[PASS] All local end-to-end assertions for Sprint 2, 3, 4, and 11-15 succeeded!');
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error('\n[FAIL]', err);
  process.exit(1);
});
