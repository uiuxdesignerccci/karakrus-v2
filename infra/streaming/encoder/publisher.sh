#!/bin/sh
# Private SRS API only. The publisher id changes even after a very short reconnect.
publisher_id() {
    curl -fsS --max-time 2 'http://srs:1985/api/v1/streams/?count=1000' 2>/dev/null |
        jq -r --arg channel "$CHANNEL" '.streams[]? | select(.app == "live" and .name == $channel and .publish.active == true) | .publish.cid' |
        head -n 1
}
wait_for_publisher() {
    publisher=
    while test -z "$publisher"; do
        if test -n "${1:-}"; then
            find "$1" -mindepth 1 -maxdepth 1 -type d -mmin +2 -exec rm -rf {} +
        fi
        publisher=$(publisher_id || true)
        test -n "$publisher" || sleep 2
    done
}
