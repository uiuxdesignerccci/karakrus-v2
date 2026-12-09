#!/bin/sh
set -eu
. /scripts/publisher.sh
case "$CHANNEL" in ''|*[!a-zA-Z0-9_-]*) echo 'Invalid CHANNEL' >&2; exit 1;; esac
child=
trap 'test -z "$child" || kill "$child" 2>/dev/null; exit 0' INT TERM
while :; do
    wait_for_publisher
    ffmpeg -hide_banner -loglevel warning -nostdin \
        -rw_timeout 15000000 -fflags +genpts -use_wallclock_as_timestamps 1 -rtmp_live live -i "rtmp://srs/live/$CHANNEL" \
        -map 0:v:0 -map 0:a:0 -vf 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1' \
        -r 30 -c:v libx264 -preset veryfast -tune zerolatency -profile:v baseline -pix_fmt yuv420p \
        -threads 2 -b:v 2500k -maxrate 2500k -bufsize 2500k -g 60 -keyint_min 60 -sc_threshold 0 \
        -af aresample=async=1000:first_pts=0 -c:a aac -b:a 128k -ar 48000 -ac 2 -f flv "rtmp://srs/live/${CHANNEL}_live" &
    child=$!
    while kill -0 "$child" 2>/dev/null; do
        if test "$(publisher_id || true)" != "$publisher"; then
            kill "$child" 2>/dev/null || true
            break
        fi
        sleep 2
    done
    wait "$child" || true
    child=
    sleep 3
done
