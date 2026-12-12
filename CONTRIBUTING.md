# Contributing

Start Docker Desktop or Docker Engine with Compose v2. From a checkout, run:

```sh
docker compose run --rm --build test
ENVDOCTOR_PROJECT=./examples/service docker compose run --rm --build envdoctor scan --strict
```

The core package handles discovery, parsing, indexing and diagnostics. The CLI handles presentation and exit codes. For a new diagnostic, add a unique rule ID, default severity and remediation to the registry, enable its configuration override, and cover both a triggering example and a clean example. Keep reports compatible with their declared schema version.

Use synthetic values for fixtures. For parser, file access or reporter changes, exercise malformed inputs and verify the output excludes source lines and values. Document changes to CLI behavior and include a reproduction or test in the pull request.

## Mac app

Build with `scripts/build-macos` on macOS 13 or newer with Swift 5.9 or newer. Homebrew builds the same locally signed app from a pinned Git revision and links the launcher on PATH. For changes under `macos/`, run the desktop checks and open the generated bundle in `build/macos` for a UI smoke test:

```sh
scripts/build-macos
bash tests/macos-launcher.sh build/macos/EnvDoctor.app
scripts/test-macos-report
scripts/test-macos-cancel
```

## Versions and releases

Leave version numbers and `Formula/envdoctor.rb` unchanged in pull requests. Maintainers update them when preparing a release. See the [release history](CHANGELOG.md).

## CI

CI jobs use read-only repository permissions, discard checkout credentials and pin the checkout action to its full upstream commit. Dependabot proposes updates to this pin. [GitHub Actions secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)
