import { z } from 'zod';
import { relativeName, ScanError } from './files.js';

export const keyPattern = /^[A-Za-z_][A-Za-z_0-9]*$/;
const key = z.string().regex(keyPattern);
const file = z.string().refine(relativeName);
const profile = z.string().regex(/^[a-zA-Z0-9_-]+$/);
const profiles = {
  development: ['.env', '.env.development', '.env.local', '.env.development.local'],
  production: ['.env', '.env.production', '.env.production.local'],
  test: ['.env', '.env.test', '.env.test.local']
};
export const configSchema = z.object({
  version: z.literal(1),
  root: file.default('.'),
  include: z.array(file).default(['**/*.{ts,tsx,js,jsx,mts,mjs,cts,cjs,py,go}']),
  exclude: z.array(file).default([]),
  profiles: z.record(profile, z.array(file)).default(profiles),
  defaultProfile: profile.default('development'),
  exampleFile: file.default('.env.example'),
  contract: file.optional(),
  externalVariables: z.record(profile, z.array(key)).default({}),
  rules: z.record(z.string().regex(/^ED(00[1-7]|009|011|012|013)$/), z.enum(['error','warning','info','off'])).default({})
}).strict();

export const variableSchema = z.object({
  type: z.enum(['string','integer','number','boolean','url','email','enum','regex']).default('string'),
  required: z.boolean().optional(), requiredIn: z.array(profile).optional(),
  secret: z.boolean().optional(), min: z.number().finite().optional(), max: z.number().finite().optional(),
  values: z.array(z.string()).nonempty().optional(), pattern: z.string().max(512).optional()
}).strict().refine(v => v.type !== 'enum' || !!v.values)
  .refine(v => (v.min === undefined && v.max === undefined) || v.type === 'integer' || v.type === 'number')
  .refine(v => v.pattern === undefined || v.type === 'regex')
  .refine(v => v.values === undefined || v.type === 'enum')
  .refine(v => v.min === undefined || v.max === undefined || v.min <= v.max)
  .refine(v => {
    if (v.type !== 'regex') return true;
    if (!v.pattern) return false;
    try { new RegExp(v.pattern, 'u'); return true; } catch { return false; }
  });
export type Contract = z.infer<typeof variableSchema>;
export const contractSchema = z.object({version: z.literal(1), variables: z.record(key, variableSchema)}).strict();

export function parseJson<S extends z.ZodTypeAny>(schema: S, source: string, file: string): z.output<S> {
  try { return schema.parse(JSON.parse(source)); }
  catch { throw new ScanError('Invalid JSON or unsupported configuration in ' + file); }
}
