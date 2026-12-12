# Changelog

## 0.3.2

* Run scans on a minimal Node 22 runtime image without a shell or package managers. Image scanners report no high or critical vulnerabilities.
* Accept only letters, digits, hyphens and underscores in the Mac app's profile field. The launcher keeps each option's value attached to its option.
* Document the full uninstall steps and that EnvDoctor is not published on npm.

## 0.3.1

* Resolve diagnostic paths from the selected directory when using a configured scan root.
* Detect Python getenv keys supplied after a default keyword argument.
* Ignore deleted JavaScript environment keys while preserving reads inside computed keys.

## 0.3.0

* Scan direct Python and Go environment reads and isolate nested package scopes.
* Skip nested Git worktrees. Show the files read in Mac and terminal reports.
* Choose or type a profile in the Mac app and copy findings, paths or a terminal command.
* Install through the product-named Homebrew tap using the existing repository URL.

## 0.2.1

* Parse backtick-quoted dotenv values and document hash comment handling.
* Recognize fallbacks through TypeScript casts, satisfies expressions and non-null assertions.
* Exclude Vite-provided constants from project requirements when accessed on import.meta.env.
* Cancel an active desktop scan and remove its Docker container.

## 0.2.0

* The scanner follows directory-local .gitignore rules, including negated patterns within traversable directories.
* CI users can pass `--require-sources` to get exit code 2 when the scan finds zero source files. The default still supports configuration-only projects.
* File reads enforce the checked size while reading and validate the opened file identity. A dangling link in a configured input produces a tool error.
* The Mac app handles oversized reports, unsupported schemas and empty source selections explicitly. The JSON report remains at schema version 1.
* Release verification checks the Homebrew source revision, version, installation and app signature.

## 0.1.0

Initial JavaScript and TypeScript scanner, environment contracts, terminal and JSON reports, Docker runtime, and Homebrew-installable macOS project picker.
