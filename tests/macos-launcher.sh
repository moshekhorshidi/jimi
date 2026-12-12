#!/bin/bash
set -eu
app="${1:?pass a built EnvDoctor.app}"
launcher="$app/Contents/Resources/envdoctor"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
"$launcher" --version
"$launcher" --help | grep -F 'envdoctor scan' >/dev/null
codesign --verify --strict "$app"
mkdir "$tmp/bin" "$tmp/project with ',comma"
cat > "$tmp/bin/docker" <<'SH'
#!/bin/bash
case "$1" in
  context) echo unix:///var/run/docker.sock ;;
  info) exit 0 ;;
  image) test -e "$TRACE.image" ;;
  build) touch "$TRACE.image" ;;
  run) printf '%s\n' "$@" > "$TRACE"; exit "$RESULT" ;;
  *) exit 125 ;;
esac
SH
chmod +x "$tmp/bin/docker"
export PATH="$tmp/bin:$PATH" TRACE="$tmp/args" RESULT=1
unset DOCKER_HOST DOCKER_CONTEXT
status=0
"$launcher" scan --path "$tmp/project with ',comma" --profile production || status=$?
test "$status" = 1
grep -Fx 'type=bind,"source='"$(cd "$tmp/project with ',comma" && pwd -P)"'",target=/project,readonly' "$TRACE"
grep -Fx production "$TRACE"
grep -Fx -- '--read-only' "$TRACE"
# A profile value is never read as a launcher option.
status=0
"$launcher" scan --path "$tmp/project with ',comma" --profile "--path=$tmp/bin" || status=$?
test "$status" = 1
grep -Fx 'type=bind,"source='"$(cd "$tmp/project with ',comma" && pwd -P)"'",target=/project,readonly' "$TRACE"
status=0
"$launcher" scan --path "$tmp/project with ',comma" --profile || status=$?
test "$status" = 2
export RESULT=125
status=0
"$launcher" scan || status=$?
test "$status" = 2
export DOCKER_HOST=tcp://remote:2376
status=0
"$launcher" scan || status=$?
test "$status" = 2
echo 'Mac launcher checks passed.'
