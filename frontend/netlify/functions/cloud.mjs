import {
  getStorageBackendName,
  isServerAuthConfigured,
  jsonRes,
  readCloudDoc,
  verifySessionFromRequestAsync,
  writeCloudDoc
} from './lib/shared.mjs';

export default async (req) => {
  const method = req.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { allow: 'GET, PUT, POST, OPTIONS' } });
  }

  let user = await verifySessionFromRequestAsync(req);
  if (!user) {
    // Browser-Vault mode: no server auth configured yet (env or stored
    // setup), allow same-origin requests. Closes once setup exists.
    const serverAuth = await isServerAuthConfigured();
    const origin = req.headers.get('origin') || req.headers.get('referer') || '';
    let same = false; try { same = new URL(origin).host === new URL(req.url).host; } catch {}
    if (!serverAuth && same) user = 'vault-admin';
  }
  if (!user) {
    return jsonRes(401, { error: 'Authentication required for cloud database access.' });
  }

  const url = new URL(req.url);
  const path = url.pathname;

  try {
    /* ---- multi-device live sync: one versioned state document ---- */
    if (path.endsWith('/sync') && (method === 'GET' || method === 'PUT')) {
      const isEmpty = (s) => !s || typeof s !== 'object' ||
        (!(s.seats || []).some((x) => x?.student || x?.student2) &&
          !(s.fees || []).length && !(s.repairs || []).length &&
          !(s.waitlist || []).length && !(s.expenses || []).length &&
          !(s.memories || []).length && !s.userName);
      const doc = await readCloudDoc('sync_state_v1', null);
      if (method === 'GET') {
        if (!doc) return jsonRes(404, { ok: false, error: 'no_sync_doc' });
        return jsonRes(200, { ok: true, doc });
      }
      const body = await req.json().catch(() => null);
      if (!body || !body.state || !Array.isArray(body.state.seats)) {
        return jsonRes(400, { error: 'Expected { baseVersion, deviceId, state }.' });
      }
      const baseVersion = Number(body.baseVersion) || 0;
      if (doc && baseVersion !== doc.version) {
        return jsonRes(409, { ok: false, error: 'version_conflict', doc });
      }
      if (doc && isEmpty(body.state) && !isEmpty(doc.state)) {
        // an empty new device must never wipe the hall's data
        return jsonRes(409, { ok: false, error: 'empty_guard', doc });
      }
      const next = {
        version: (doc?.version || 0) + 1,
        updatedAt: new Date().toISOString(),
        deviceId: String(body.deviceId || 'unknown').slice(0, 64),
        state: body.state,
      };
      await writeCloudDoc('sync_state_v1', next);
      return jsonRes(200, { ok: true, version: next.version, updatedAt: next.updatedAt });
    }

    if (method === 'GET' && path.endsWith('/health')) {
      return jsonRes(200, { ok: true, engine: getStorageBackendName(), user });
    }

    if (method === 'GET' && path.endsWith('/state')) {
      const [seats, undoSnapshot, appState] = await Promise.all([
        readCloudDoc('seats_v1', null),
        readCloudDoc('seat_undo_snapshot_v1', null),
        readCloudDoc('app_state_v1', {})
      ]);
      return jsonRes(200, {
        ok: true,
        engine: getStorageBackendName(),
        seats,
        canUndoSeat: Array.isArray(undoSnapshot) && undoSnapshot.length > 0,
        appState: appState || {}
      });
    }

    if (method === 'GET' && path.endsWith('/seats')) {
      const [seats, undoSnapshot] = await Promise.all([
        readCloudDoc('seats_v1', null),
        readCloudDoc('seat_undo_snapshot_v1', null)
      ]);
      return jsonRes(200, {
        ok: true,
        engine: getStorageBackendName(),
        seats,
        canUndo: Array.isArray(undoSnapshot) && undoSnapshot.length > 0
      });
    }

    if (method === 'PUT' && path.endsWith('/seats')) {
      const body = await req.json();
      if (!Array.isArray(body?.seats) || body.seats.length === 0) {
        return jsonRes(400, { error: 'Expected non-empty seats array.' });
      }
      const prevSeats = await readCloudDoc('seats_v1', null);
      if (Array.isArray(prevSeats) && prevSeats.length > 0 && body.saveUndo !== false) {
        await writeCloudDoc('seat_undo_snapshot_v1', prevSeats);
      }
      await writeCloudDoc('seats_v1', body.seats);
      return jsonRes(200, {
        ok: true,
        engine: getStorageBackendName(),
        seats: body.seats,
        canUndo: Array.isArray(prevSeats) && prevSeats.length > 0
      });
    }

    if (method === 'POST' && path.endsWith('/seats/undo')) {
      const undoSnapshot = await readCloudDoc('seat_undo_snapshot_v1', null);
      if (!Array.isArray(undoSnapshot) || undoSnapshot.length === 0) {
        return jsonRes(404, { error: 'No previous seat state available to undo.' });
      }
      const currentSeats = await readCloudDoc('seats_v1', null);
      await writeCloudDoc('seats_v1', undoSnapshot);
      await writeCloudDoc('seat_undo_snapshot_v1', Array.isArray(currentSeats) ? currentSeats : null);
      return jsonRes(200, {
        ok: true,
        engine: getStorageBackendName(),
        seats: undoSnapshot
      });
    }

    if (method === 'GET' && path.endsWith('/app-state')) {
      const appState = await readCloudDoc('app_state_v1', {});
      return jsonRes(200, { ok: true, engine: getStorageBackendName(), appState: appState || {} });
    }

    if (method === 'PUT' && path.endsWith('/app-state')) {
      const body = await req.json();
      const existing = (await readCloudDoc('app_state_v1', {})) || {};
      const next = {
        ...existing,
        ...(body && typeof body === 'object' ? body : {}),
        updatedAt: new Date().toISOString()
      };
      await writeCloudDoc('app_state_v1', next);
      return jsonRes(200, { ok: true, engine: getStorageBackendName(), appState: next });
    }

    return jsonRes(404, { error: 'Cloud endpoint not found.' });
  } catch (err) {
    return jsonRes(500, { error: err?.message || 'Cloud database operation failed.' });
  }
};
