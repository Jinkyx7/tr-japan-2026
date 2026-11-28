import { readFile } from 'node:fs/promises';

function isPublicKey(key) {
  if (key.startsWith('sb_publishable_')) return true;
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    return payload.role === 'anon';
  } catch {
    return false;
  }
}

export function siteConfig({ localPreview = false } = {}) {
  const supabaseUrl = process.env.SUPABASE_URL?.trim() || '';
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim() || '';
  if (supabaseUrl || supabaseKey) {
    if (!supabaseUrl || !isPublicKey(supabaseKey)) {
      throw new Error('Set SUPABASE_URL and a Supabase publishable key or legacy anon key.');
    }
    const url = new URL(supabaseUrl);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
      throw new Error('Use an HTTPS Supabase URL or a local HTTP Supabase URL.');
    }
  }
  return 'export const config = ' + JSON.stringify({ supabaseUrl, supabaseKey, localPreview }) + ';\n';
}

export async function supabaseModule() {
  const file = new URL('../node_modules/@supabase/supabase-js/dist/umd/supabase.js', import.meta.url);
  return (await readFile(file, 'utf8')) + '\nexport const createClient = supabase.createClient;\n';
}
