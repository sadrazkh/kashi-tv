#!/usr/bin/env bash
# For a build only (.github/workflows/build.yml): lets git read Kashi Film's closed repository with its deploy key, FILM_KEY (docs/parts.md).
#   bash tools/film-key.sh        from here on git finds it
#   bash tools/film-key.sh gone   the key is off the machine again, before anybody else's code runs there
# Without a key a branch is built without Kashi Film; a tag is not built.
set -euo pipefail
dir="${RUNNER_TEMP:?for a build only}/film" https=https://github.com/sadrazkh/kashi-vod.git ssh=ssh://git@github.com/sadrazkh/kashi-vod.git
if [ "${1:-}" = gone ]; then
  rm -rf "$dir"; git config --global --unset-all core.sshCommand || true; git config --global --unset-all "url.$ssh.insteadOf" || true
  exit 0
fi
if [ -z "${FILM_KEY:-}" ]; then
  said="the repository has no secret FILM_KEY, the read-only key to Kashi Film (docs/parts.md)"
  if [ "${GITHUB_REF_TYPE:-}" = tag ]; then echo "::error title=Kashi Film::$said"; exit 1; fi
  echo "::warning title=Kashi Film::$said: this build is without it"; exit 0
fi
mkdir -p "$dir"; chmod 700 "$dir"
(umask 077; printf '%s\n' "$FILM_KEY" | tr -d '\r' > "$dir/key")
# as GitHub publishes it: https://docs.github.com/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
echo "github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl" > "$dir/hosts"
git config --global core.sshCommand "ssh -i '$dir/key' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$dir/hosts'"
git config --global "url.$ssh.insteadOf" "$https"
