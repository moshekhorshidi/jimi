# EnvDoctor

**Your environment. Diagnosed.**

EnvDoctor finds missing, mistyped and undocumented environment variables in JavaScript and TypeScript projects. It links each variable to the files that consume it, checks the selected environment against your configuration contract, and reports names and locations without printing environment values. MIT licensed.

## Try it on a Mac

Start Docker Desktop and run these commands in this repository. Docker Compose v2 is the only local requirement. The first build downloads the base image and dependencies.

```sh
docker compose build envdoctor
docker compose run --rm envdoctor scan --strict
```

The bundled development profile passes with two variables and zero findings. Try the intentionally broken production profile next.

```sh
docker compose run --rm envdoctor scan --profile production
```

Expect exit code 1. ED001 points to the source file that needs `DATABASE_URL`. ED007 points to the invalid `PORT` declaration. Compare that with a CI run that checks the same project using only its source, contract and template.

```sh
docker compose run --rm envdoctor scan --profile production --contract-only --strict
```

This exits 0. Run the automated suite, including the parser, AST, CLI, privacy, package isolation and 1,000-file performance fixture, with one command.

```sh
docker compose run --rm --build test
```

## Scan your project

Set the absolute host path to the project you want to check. Run Compose from the EnvDoctor checkout. It mounts the target at `/project` read-only, disables container networking and runs as the unprivileged Node user.

```sh
ENVDOCTOR_PROJECT="/absolute/path/to/my-app" docker compose run --rm envdoctor scan
```

For a machine-readable report, redirect stdout to a file on your host. Docker lifecycle messages go to stderr. The exit code still reflects the scan result.

```sh
ENVDOCTOR_PROJECT="/absolute/path/to/my-app" docker compose run --rm -T envdoctor scan --profile production --format json > report.json
docker compose run --rm envdoctor explain ED007
```

If a mount contains owner-only files, use `docker compose run --rm --user "$(id -u):$(id -g)" envdoctor scan` with the same project selection. Rebuild with `docker compose build envdoctor` after updating the checkout.

| Exit | Meaning |
| --- | --- |
| 0 | Scan completed within the selected severity threshold |
| 1 | Errors found, or warnings found with `--strict` |
| 2 | Invalid option, invalid config, unreadable input or scan limit exceeded |

## What gets scanned

The default adapter recognizes direct dot and literal bracket access on `process.env` and `import.meta.env`, object destructuring, and direct fallback expressions. A computed key produces ED012 and lowers confidence in unused-key warnings. Each directory containing a package.json starts its own scope with its own contract, environment files and template. A root .gitignore and configured include/exclude globs govern source discovery. Dependency, build and Git directories are skipped.

By default, development loads `.env`, `.env.development`, `.env.local` and `.env.development.local` in order. Production and test each load `.env`, their profile file, then the profile-specific local override. The last definition wins. The scanner never imports your application's modules, reads your shell environment as project inputs, or expands shell expressions in dotenv files.

### Project configuration

Place an optional `envdoctor.config.json` in the mounted directory. A configured root must be inside that directory. Include and exclude patterns use Node path globs relative to the scan root. Profile files, the example and the contract are relative to each package scope.

```json
{
  "version": 1,
  "root": ".",
  "include": ["**/*.{js,jsx,ts,tsx}"],
  "exclude": ["generated/**"],
  "profiles": {
    "development": [".env", ".env.local"],
    "production": [".env.production"]
  },
  "defaultProfile": "development",
  "exampleFile": ".env.example",
  "contract": "envdoctor.contract.json",
  "externalVariables": { "production": ["DATABASE_URL"] },
  "rules": { "ED002": "info", "ED006": "off" }
}
```

Missing profile files are treated as empty layers. The template documents names only. External variables satisfy presence checks when a platform injects them. Their values can only be validated when a local definition is available.

### Configuration contracts

```json
{
  "version": 1,
  "variables": {
    "DATABASE_URL": { "type": "url", "required": true, "secret": true },
    "PORT": { "type": "integer", "min": 1, "max": 65535 },
    "MODE": { "type": "enum", "values": ["dev", "prod"] },
    "QUEUE": { "type": "string", "requiredIn": ["production"] }
  }
}
```

Supported types are string, integer, number, boolean, URL, email, enum and regex. Use lowercase type names in JSON. Boolean accepts the literals true and false. A regex uses the `pattern` field with JavaScript Unicode matching and a bounded execution time. A contract entry is optional unless marked required globally or in the selected profile. For keys absent from the contract, a direct reference without a fallback is treated as required.

In contract-only mode, each referenced name must appear in the contract, and names must be documented in the template. Required values and runtime file contents are checked during a normal scan.

### Diagnostics

| ID | Finding |
| --- | --- |
| ED001 | Missing required key, or referenced key absent from the contract in contract-only mode |
| ED002 | Defined key with no static reference in its scope |
| ED003 | Key missing from the example file |
| ED004 | Duplicate assignment within one file |
| ED005 | Empty required value |
| ED006 | Key outside the uppercase naming convention |
| ED007 | Invalid scalar type, enum member or numeric range |
| ED009 | Contract-declared secret with a known public prefix |
| ED011 | Invalid URL, email or regex format |
| ED012 | Dynamic access with an unknown key |
| ED013 | Malformed dotenv declaration |

JSON schema version 1 includes the selected profile, timings, scoped variables, source references, definition locations and diagnostics. Consumers can build dependency edges from each variable's scope, name and reference locations.

## Operating limits

This release performs syntactic JS/TS analysis. Aliases, framework-generated variables, custom loaders, local objects named process and runtime control flow can affect accuracy. Review ED002 before deleting configuration. Public-prefix findings depend on explicit secret metadata. Cross-profile drift, typo suggestions, interactive reports and automatic edits are future features.

Scan a stable project checkout. The scanner limits individual inputs to 1 MiB, total input reads to 128 MiB, source files to 10,000 and visited directory entries to 100,000. The Compose runtime has a 512 MiB memory limit. A successful scan describes the files and profile supplied to this run.

## Development

The implementation uses TypeScript, the TypeScript compiler API, Commander, Zod and Node's test runner. Core and CLI source live under packages/. The multi-stage Dockerfile provides the same build for developers and CI. Pull requests build and test the image, smoke-test exit codes and check npm production advisories. The local image tag is envdoctor:0.1.0.

See [contributor instructions](CONTRIBUTING.md), [security reporting](SECURITY.md) and the [MIT license](LICENSE).
