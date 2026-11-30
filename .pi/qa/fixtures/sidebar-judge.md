# Sidebar judge fixture

The `judge-mock` rounds that judge the real `koja-spaces` sidebar use this fixture. It builds the
stack fixture's repository and spaces, then adds a project with a long folder name whose main
checkout has a failing pull request and a ticket, plus a blocked worktree whose pull request has a
long title. The commands below are the script the ME-1184 round ran, kept at
`/home/sqve/code/personal/koja/.tau/slices/me-1184/fixture.sh` while that slice ran. Start a fresh
sandbox first. Replace `<name>` with its name, then run the script below from the worktree:

```sh
export RUTA_NAME=<name>
set -eu
root=/var/tmp/ruta-${RUTA_NAME:?Set the fresh sandbox name}
fixtureHome=${root}/home
repo=${fixtureHome}/stack-repo
stack=${fixtureHome}/stack-space
other=${fixtureHome}/unrelated
long=${fixtureHome}/a-project-folder-with-a-rather-long-name
longSecond=${fixtureHome}/long-second
command -v git >/dev/null
command -v jq >/dev/null
test -x "${root}/bin/herdr-app"
touch "${fixtureHome}/.zshrc"
mkdir "${repo}" "${other}" "${long}"

g() {
  env -i PATH="${PATH}" HOME="${fixtureHome}" GIT_CONFIG_NOSYSTEM=1 \
    GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 \
    git -c core.hooksPath=/dev/null "$@"
}
fixture() {
  env -i PATH="${PATH}" HOME="${fixtureHome}" GIT_CONFIG_NOSYSTEM=1 \
    GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 \
    scripts/sandbox-fixture-repo "$@"
}
commit() {
  g -C "$1" commit -q --allow-empty --no-gpg-sign -m "$2"
}
init() {
  fixture "$1" "$2" "https://example.invalid/qa/$3.git"
}

# The stack fixture, unchanged.
init "${repo}" main stack-repo
commit "${repo}" 'Stack trunk'
trunk=$(g -C "${repo}" rev-parse HEAD)
g -C "${repo}" switch -q -c qa-stack-bottom
commit "${repo}" 'Stack bottom'
bottom=$(g -C "${repo}" rev-parse HEAD)
g -C "${repo}" switch -q -c qa-stack-middle
commit "${repo}" 'Stack middle'
middle=$(g -C "${repo}" rev-parse HEAD)
g -C "${repo}" switch -q -c qa-stack-top
commit "${repo}" 'Stack top'
g -C "${repo}" switch -q main
g -C "${repo}" worktree add -q "${stack}" qa-stack-top
common=$(g -C "${stack}" rev-parse --path-format=absolute --git-common-dir)
cat > "${common}/gh-stack" <<JSON
{
  "schemaVersion": 1,
  "repository": "",
  "stacks": [{
    "trunk": {"branch":"main","head":"${trunk}"},
    "branches": [
      {"branch":"qa-stack-bottom","base":"${trunk}","pullRequest":{"number":503}},
      {"branch":"qa-stack-middle","base":"${bottom}","pullRequest":{"number":504,"merged":true}},
      {"branch":"qa-stack-top","base":"${middle}","pullRequest":{"number":505}}
    ]
  }]
}
JSON

# The long project: its main checkout names ticket ME-1036, and a second worktree.
init "${long}" me-1036-a-long-branch-name-for-the-judging-fixture long-project
commit "${long}" 'Long trunk'
g -C "${long}" worktree add -q -b qa-long-second "${longSecond}"
printf '%s\n' 'workspace = "sqve"' > "${long}/.linear.toml"
printf '%s\n' 'workspace = "sqve"' > "${longSecond}/.linear.toml"

cat > "${fixtureHome}/fake-gh" <<'SH'
#!/bin/sh
set -eu
if [ -f "${HOME}/pr-read-fail" ]; then
  printf '%s\n' 'fixture read failed' >&2
  exit 1
fi
if [ "${1:-}" != api ] || [ "${2:-}" != graphql ]; then
  printf '%s\n' 'fixture gh only serves api graphql' >&2
  exit 2
fi
shift 2
printf '%s' '{"data":{"rateLimit":{"cost":1,"remaining":4999,"resetAt":"2030-01-01T00:00:00Z"},"repository":{'
separator=
while [ "$#" -ge 2 ]; do
  flag=$1
  field=$2
  shift 2
  case "${flag}:${field}" in
    -f:branch[0-9]*=*) ;;
    *) continue ;;
  esac
  index=${field%%=*}
  index=${index#branch}
  case "${index}" in ''|*[!0-9]*) continue ;; esac
  branch=${field#*=}
  printf '%s\n' "${field}" >> "${HOME}/gh-calls"
  title=
  case "${branch}" in
    qa-stack-bottom) number=503; state=OPEN; checks=FAILURE ;;
    qa-stack-middle) number=504; state=MERGED ;;
    qa-stack-top) number=505; state=OPEN; checks=SUCCESS ;;
    me-1036-a-long-branch-name-for-the-judging-fixture)
      number=601; state=OPEN; checks=FAILURE
      title='Keep the main checkout of a project readable when its pull request fails' ;;
    qa-long-second)
      number=602; state=OPEN; checks=SUCCESS
      title='Show a long pull request title in a narrow sidebar row without hiding the facts after it' ;;
    *) number= ;;
  esac
  if [ -z "${title}" ]; then
    title="Fixture PR ${number}"
  fi
  open=
  latest=
  if [ -n "${number}" ]; then
    latest=$(printf '{"number":%s,"state":"%s","isDraft":false,"title":"%s","url":"https://example.invalid/qa/fixture/pull/%s","headRefName":"%s"}' \
      "${number}" "${state}" "${title}" "${number}" "${branch}")
    if [ "${state}" = OPEN ]; then
      open=$(printf '%s,"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN","reviewDecision":"APPROVED","commits":{"nodes":[{"commit":{"statusCheckRollup":{"state":"%s"}}}]},"reviewThreads":{"pageInfo":{"hasNextPage":false},"nodes":[]}}' \
        "${latest%?}" "${checks}")
    fi
  fi
  printf '%s"open%s":{"nodes":[%s]},"latest%s":{"nodes":[%s]}' \
    "${separator}" "${index}" "${open}" "${index}" "${latest}"
  separator=,
done
printf '%s\n' '}}}'
SH
chmod +x "${fixtureHome}/fake-gh"
ln -s "${fixtureHome}/fake-gh" "${root}/bin/gh"

cat > "${fixtureHome}/fake-linear" <<'SH'
#!/bin/sh
printf '%s\n' "$*" >> "${HOME}/linear-calls"
printf '%s\n' '{"data":{"ticket0":{"identifier":"ME-1036","title":"Make the sidebar keep a long ticket title readable in the footer and the hover card","state":{"name":"In Progress"},"url":"https://linear.app/sqve/issue/ME-1036","parent":null}}}'
SH
chmod +x "${fixtureHome}/fake-linear"
ln -s "${fixtureHome}/fake-linear" "${root}/bin/linear"

g -C "${stack}" symbolic-ref --short HEAD
bun run sandbox 'do' space.new --folder "${stack}"
bun run sandbox 'do' space.new --folder "${other}"
bun run sandbox 'do' space.new --folder "${long}"
terminal=$(bun run sandbox 'do' space.new --folder "${longSecond}" | jq -er .terminal)
bun run sandbox hc send "${terminal}" "exec sh -c 'printf %b \"\$1\"; exec sleep 86400' qa '\033]7501;state=blocked:app=pi:kind=question\033\\\\'"
bun run sandbox identity
```

- Start: the commands build `stack-repo` with three stack branches and its `gh-stack` record, a
  project whose main checkout is on a ticket branch, and a worktree of that project on the
  `qa-long-second` branch. They open four spaces: `stack-space`, `unrelated`, the long project's
  main checkout, and `long-second`, whose terminal reports the blocked status and then sleeps. The
  sandbox puts its `bin` first on `PATH`, so the fake `gh` and the fake `linear` answer every read
  and no read reaches GitHub or Linear.
- Check that it is up: identity exits 0, and no `Could not read PRs` line shows. The `stack-repo`
  row reads `Fixture PR 505`, the `long-second` row shows the red blocked mark, and
  `$fixtureHome/gh-calls` names all five branches.
- Switch the PR read: while `$fixtureHome/pr-read-fail` exists, the fake `gh` fails every read, and
  a later read that succeeds clears the failure. Create the file to show a failed read, and delete
  it before the next read to recover. It is the only write the fixture allows.
- Shot: `bun run sandbox shot <slice directory>/<packet>.png`. Keep every shot outside the worktree.
- Stop: the `verification` tool, which runs `bun run sandbox down`.
