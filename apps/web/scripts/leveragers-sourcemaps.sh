#!/bin/bash
# Leveragers: send the source maps of a build to Sentry, then take them out of the folder that is published.
#
#   leveragers-sourcemaps.sh <folder about to be published>
#
# Runs on the machine that publishes, never on the one that builds: the token stays there. It is read from
# $SENTRY_ENV_FILE, or ~/.sentry.env (SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT_ELEMENT).
# Without that file, or when Sentry refuses, the maps are taken out all the same and the release goes on: errors then
# have minified stacks until the maps of the build are sent again. The JavaScript files are not modified.
set -uo pipefail

dir=$(realpath "${1:?folder about to be published}")
[ -f "$dir/version" ] && [ -d "$dir/bundles" ] || { echo "not a build of the app: $dir" >&2; exit 1; }
release=$(cat "$dir/version")
settings=${SENTRY_ENV_FILE:-$HOME/.sentry.env}

if [ -r "$settings" ]; then
    (
        set -a
        # shellcheck disable=SC1090
        . "$settings"
        set +a
        export SENTRY_URL=https://de.sentry.io
        npx --yes @sentry/cli@4.9.0 sourcemaps upload "$SENTRY_ORG/$SENTRY_PROJECT_ELEMENT" "$dir/bundles" \
            --release "$release" --url-prefix '~/bundles/' --no-rewrite --wait
    ) && sent="sent to Sentry" || sent="NOT SENT to Sentry (refused, see above)"
else
    sent="NOT SENT to Sentry (no $settings)"
fi

find "$dir" -name '*.map' -delete
left=$(find "$dir" -name '*.map' | wc -l)
# Last line, so that nobody misses it: a stack nobody can read is only noticed on the day of an error.
echo "source maps of $release: $sent; left in the folder to publish: $left"
[ "$left" -eq 0 ]
