// scripts/set-prod-env.mjs
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');
const dir = path.join(projectRoot, 'src', 'app', 'environments');
fs.mkdirSync(dir, { recursive: true });

const supabaseUrl = process.env.SUPABASE_URL ?? '';
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? '';

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required for a production build.');
}

const content = `export const environment = {
  production: true,
  SUPABASE_URL: '${supabaseUrl}',
  SUPABASE_PUBLISHABLE_KEY: '${supabasePublishableKey}',
};
`;

fs.writeFileSync(path.join(dir, 'environment.prod.ts'), content, 'utf8');
