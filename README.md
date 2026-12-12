# EnvDoctor

**Your environment. Diagnosed.**

EnvDoctor finds missing, mistyped and undocumented environment variables in JavaScript, TypeScript, Python and Go projects. It links each variable to the files that consume it, checks the selected environment against your configuration contract, and reports names and locations without printing environment values. MIT licensed.

[Try the interactive EnvDoctor explainer](https://moshekhorshidi.github.io/envdoctor/).

## macOS app and Terminal

EnvDoctor checks environment configuration in your own JavaScript, TypeScript, Python or Go repository. The Mac app and the terminal command use the same Docker engine. Requirements are macOS 13 or newer, Docker Desktop or another local Docker engine, and Homebrew with the Xcode Command Line Tools for installation. The app is built from source for the processor on your Mac.

### Install with Homebrew

```sh
brew tap moshekhorshidi/envdoctor https://github.com/moshekhorshidi/envdoctor.git
brew install moshekhorshidi/envdoctor/envdoctor
```

Existing installations from the `moshekhorshidi/jimi` tap can update with `brew update` and `brew upgrade moshekhorshidi/jimi/envdoctor`. Both tap names use the same GitHub repository.

EnvDoctor is distributed only through this repository and its Homebrew tap. It is not published on npm, and the `envdoctor` package on npm is an unrelated project.

Start Docker, then run `envdoctor app` to open the desktop app. Choose your project's folder, optionally enter a profile such as `production`, and click **Run EnvDoctor**. Click **Cancel** to stop an active scan and its Docker container. The results include the rule, file, line and suggested fix. **Copy command** gives you the equivalent terminal invocation. The first scan builds a Docker image from the installed engine sources and needs internet access. Subsequent scans reuse the cached image.

A missing required database URL produces a diagnostic like this one from the included service:

```text
ERROR ED001 DATABASE_URL Missing required variable (src/server.ts:1:25)
  Define the variable in the selected profile or declare its external provider.
```

Select individual text and press **Cmd+C**, or use **Copy results** for the full plain-text report, including findings and file lists. Paste the report into any text editor or issue tracker.

### Run this in Terminal

From the root of the project you want to check:

```sh
envdoctor scan
```

To scan a specific folder, select production or export a report:

```sh
envdoctor scan --path "/path/to/my-project" --profile production
envdoctor scan --strict --format json > envdoctor-report.json
envdoctor explain ED001
```

The project is mounted read-only into a non-root container with networking disabled. Environment values stay out of the report. The Homebrew installation contains the app bundle at `$(brew --prefix envdoctor)/EnvDoctor.app`.

### Uninstall

With Docker running, remove the scan engine image, the optional Applications link, the app and the tap:

```sh
docker images -q envdoctor-local | xargs docker image rm
[ -L /Applications/EnvDoctor.app ] && rm /Applications/EnvDoctor.app
brew uninstall envdoctor
brew untap moshekhorshidi/envdoctor
```

If you installed from the earlier `moshekhorshidi/jimi` tap, untap that name instead.

### Run from a checkout

Build and open the app directly before publishing or while developing:

```sh
./scripts/build-macos
open build/macos/EnvDoctor.app
```

For Docker-only use, run Compose from the EnvDoctor checkout. Set the project to the absolute path you want to check. With no override, Compose scans the checkout itself.

```sh
ENVDOCTOR_PROJECT="/absolute/path/to/my-app" docker compose run --rm --build envdoctor scan
docker compose run --rm --build test
```

| Exit | Meaning |
| --- | --- |
| 0 | Scan completed within the selected severity threshold |
| 1 | Errors found, or warnings found with `--strict` |
| 2 | Invalid option, invalid config, unreadable input or scan limit exceeded |

## Use as a CI check

Run the following command from your project on a runner with EnvDoctor and a local Docker engine installed. Commit your contract and example template alongside the source.

```sh
envdoctor scan --profile production --contract-only --strict --require-sources
```

This checks the contract and documentation without reading production value files. Warnings or errors fail the job. An empty source selection returns exit code 2, which catches a wrong checkout directory or an overly broad ignore pattern. To validate actual runtime values, use a regular scan in the environment that provides those files.

## What gets scanned

The default adapter recognizes direct dot and literal bracket access on `process.env` and `import.meta.env`, object destructuring, and direct fallback expressions. A computed key produces ED012 and lowers confidence in unused-key warnings. Each directory containing package.json, pyproject.toml or go.mod starts its own scope with its own contract, environment files and template. Directory-local .gitignore files and configured include/exclude globs govern source discovery. A child directory can override a parent file pattern if the directory itself is traversable. Dependency, build and Git directories are skipped.

Python and Go use Lezer syntax trees. The scanner recognizes Python `os.environ["KEY"]`, `os.environ.get(...)`, and `os.getenv(...)`, including common named imports and aliases. Go supports qualified `os.Getenv(...)` and `os.LookupEnv(...)`, including aliased imports. Indexed Python reads imply a required key. For the other APIs, declare required keys in a contract. Computed keys produce ED012. Framework settings classes, wrappers, and local shadowing require manual review. Nested Git checkouts and worktrees are skipped. To scan one, select its folder directly. This repository excludes its intentionally failing example from its own scan.

By default, development loads `.env`, `.env.development`, `.env.local` and `.env.development.local` in order. Production and test each load `.env`, their profile file, then the profile-specific local override. The last definition wins. The scanner never imports your application's modules, reads your shell environment as project inputs, or expands shell expressions in dotenv files.

In the app, use the dropdown inside **Profile** to choose `development`, `production`, or `testing`. You can also type or paste a custom name. Leave the field blank for the project default. In Terminal, pass `--profile dev`, `--profile prod`, or `--profile testing`. EnvDoctor accepts `development` and `dev`, `production` and `prod`, and `testing` and `test` as aliases. An exact configured name takes priority, so a project can give `dev` and `development` separate file lists.

An unquoted `#` starts a comment, including when it touches the preceding text. For example, `KEY=abc#123` gives `abc`, while `KEY="abc#123"` preserves the whole value. Single quotes and backticks also preserve a literal hash. Backtick contents are read as text.

EnvDoctor recognizes fallbacks through TypeScript assertions. Vite supplies `MODE`, `BASE_URL`, `PROD`, `DEV` and `SSR` on `import.meta.env`. Those constants do not need contract or example entries. The same names on `process.env` receive normal checks.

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

If your project uses different filenames, set `profiles` to the files you want EnvDoctor to read in precedence order. After a scan, select **Files** in the app to see the configuration and source files read. The terminal output shows the same lists. Paths are relative to the folder you selected or passed to `--path`. **Profile file order** shows the configured names to look for in each package, including any that were absent.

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

This release performs syntactic analysis of JavaScript, TypeScript, Python and Go. Aliases, framework-generated variables, custom loaders, local objects named process and runtime control flow can affect accuracy. Review ED002 before deleting configuration. Public-prefix findings depend on explicit secret metadata. Cross-profile drift, typo suggestions, interactive reports and automatic edits are future features.

Scan a stable project checkout. The scanner limits individual inputs to 1 MiB, total input reads to 128 MiB, source files to 10,000 and visited directory entries to 100,000. The Compose runtime has a 512 MiB memory limit. The desktop app displays JSON reports up to 32 MiB. Use the CLI to export larger reports. A successful scan describes the files and profile supplied to this run.

## Development

The implementation uses TypeScript, the TypeScript compiler API, Commander, Zod and Node's test runner. Core and CLI source live under packages/. The multi-stage Dockerfile provides the same build for developers and CI. Pull requests build and test the image, smoke-test exit codes and check npm production advisories. The local image tag is envdoctor:0.3.2.

See the [changelog](CHANGELOG.md), [contributor instructions](CONTRIBUTING.md), [security reporting](SECURITY.md) and the [MIT license](LICENSE).
