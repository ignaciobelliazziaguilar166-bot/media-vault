/**
 * MediaVault: archivos grandes en Cloudflare R2.
 * Bindings: FILES (bucket R2). Variables: SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL.
 * Lectura pública; subir y borrar solo con la sesión del admin.
 */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
};

const reply = (body, status = 200, headers = {}) =>
  new Response(body, { status, headers: { ...CORS, ...headers } });
const json = (data, status = 200) =>
  reply(JSON.stringify(data), status, { 'Content-Type': 'application/json' });

async function isAdmin(request, env) {
  const auth = request.headers.get('Authorization');
  if (!auth) return false;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY },
  });
  if (!res.ok) return false;
  const user = await res.json();
  return user.email === env.ADMIN_EMAIL;
}

async function serve(request, env, key, url) {
  const wantsRange = request.headers.has('Range');
  const object = request.method === 'HEAD'
    ? await env.FILES.head(key)
    : await env.FILES.get(key, wantsRange ? { range: request.headers } : {});
  if (!object) return reply('No encontrado', 404);

  const headers = new Headers(CORS);
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  if (url.searchParams.has('download')) {
    headers.set('Content-Disposition', `attachment; filename="${key.split('/').pop()}"`);
  }
  let status = 200;
  let length = object.size;
  if (wantsRange && object.range) {
    const { offset = 0, length: len, suffix } = object.range;
    const start = suffix !== undefined ? object.size - suffix : offset;
    length = suffix !== undefined ? suffix : (len ?? object.size - offset);
    headers.set('Content-Range', `bytes ${start}-${start + length - 1}/${object.size}`);
    status = 206;
  }
  headers.set('Content-Length', String(length));
  return new Response(object.body || null, { status, headers });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return reply(null, 204);
    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname.slice(1));
    if (!key) return reply('MediaVault R2');

    if (request.method === 'GET' || request.method === 'HEAD') return serve(request, env, key, url);
    if (!(await isAdmin(request, env))) return json({ error: 'No autorizado' }, 401);

    const action = url.searchParams.get('action');
    const uploadId = url.searchParams.get('uploadId');

    if (request.method === 'POST' && action === 'create') {
      const upload = await env.FILES.createMultipartUpload(key, {
        httpMetadata: { contentType: url.searchParams.get('type') || 'application/octet-stream' },
      });
      return json({ uploadId: upload.uploadId });
    }
    if (request.method === 'PUT' && uploadId) {
      const upload = env.FILES.resumeMultipartUpload(key, uploadId);
      return json(await upload.uploadPart(Number(url.searchParams.get('part')), request.body));
    }
    if (request.method === 'POST' && action === 'complete' && uploadId) {
      const { parts } = await request.json();
      await env.FILES.resumeMultipartUpload(key, uploadId).complete(parts);
      return json({ ok: true });
    }
    if (request.method === 'DELETE') {
      if (uploadId) await env.FILES.resumeMultipartUpload(key, uploadId).abort();
      else await env.FILES.delete(key);
      return json({ ok: true });
    }
    return json({ error: 'Solicitud inválida' }, 400);
  },
};
