import { runInNewContext } from 'node:vm';
import type { Contract } from './config.js';
import { ScanError } from './files.js';

export const rules = {
  ED001: ['error', 'Missing required variable', 'Define the variable in the selected profile or declare its external provider.'],
  ED002: ['warning', 'Possibly unused variable', 'Review static and dynamic consumers before removing a definition.'],
  ED003: ['warning', 'Undocumented variable', 'Add the key with an empty value to the example file.'],
  ED004: ['warning', 'Duplicate key in one file', 'Keep a single intended definition in this file.'],
  ED005: ['error', 'Empty required value', 'Supply a nonempty value through the selected environment.'],
  ED006: ['warning', 'Unconventional variable name', 'Use uppercase letters, digits and underscores.'],
  ED007: ['error', 'Invalid type or numeric range', 'Check the type and bounds in the contract.'],
  ED009: ['warning', 'Secret uses a public prefix', 'Move secrets to server-side configuration.'],
  ED011: ['error', 'Invalid format', 'Check the format required by the contract.'],
  ED012: ['info', 'Dynamic environment access', 'Review this access manually to identify its dependencies.'],
  ED013: ['error', 'Invalid environment declaration', 'Review the assignment syntax at this location.']
} as const;
export type Rule = keyof typeof rules;

export function validate(v: string, c: Contract): Rule | undefined {
  switch (c.type) {
    case 'string': return;
    case 'boolean': return /^(true|false)$/.test(v) ? undefined : 'ED007';
    case 'enum': return c.values?.includes(v) ? undefined : 'ED007';
    case 'url': return URL.canParse(v) ? undefined : 'ED011';
    case 'email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? undefined : 'ED011';
    case 'regex': {
      try {
        // The program is constant. Both inputs are plain strings, including the pattern.
        return runInNewContext('new RegExp(pattern, "u").test(input)', {pattern:c.pattern, input:v}, {timeout:100})
          ? undefined : 'ED011';
      } catch { throw new ScanError('Contract pattern exceeded its evaluation limit.'); }
    }
    case 'integer':
    case 'number': {
      const n = Number(v);
      const valid = c.type === 'integer' ? /^[+-]?\d+$/.test(v) && Number.isSafeInteger(n)
        : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v) && Number.isFinite(n);
      if (!valid || n < (c.min ?? -Infinity) || n > (c.max ?? Infinity)) return 'ED007';
    }
  }
}
