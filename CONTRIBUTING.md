# Contributing

Start Docker Desktop or Docker Engine with Compose v2. From a checkout, run:

```sh
docker compose run --rm --build test
ENVDOCTOR_PROJECT=./examples/service docker compose run --rm --build envdoctor scan --strict
```

The core package handles discovery, parsing, indexing and diagnostics. The CLI handles presentation and exit codes. For a new diagnostic, add a unique rule ID, default severity and remediation to the registry, enable its configuration override, and cover both a triggering example and a clean example. Keep reports compatible with their declared schema version.

Use synthetic values for fixtures. For parser, file access or reporter changes, exercise malformed inputs and verify the output excludes source lines and values. Document changes to CLI behavior and include a reproduction or test in the pull request.

## Mac app and Homebrew releases

Build with `scripts/build-macos` on macOS 13 or newer with Swift 5.9 or newer. Run `bash tests/macos-launcher.sh build/macos/EnvDoctor.app` and open the generated bundle for a UI smoke test. Homebrew builds the same locally signed app from a pinned Git revision. It links the launcher on PATH.

When releasing, commit the engine and app changes first. Update the version and source revision in Formula/envdoctor.rb to point to that commit. Push both commits to the tap's default branch. If the repository is renamed, update the formula's source and homepage and the README tap URL. Test installation from the published tap on a second Mac before announcing a release.
