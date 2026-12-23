#!/usr/bin/env bash
# Makes the key Kashi's releases are signed with, once: bash tools/make-key.sh [folder]
# (on Windows in Git Bash). It writes the four values GitHub's secrets want, one file each.
set -euo pipefail
dir="${1:-$HOME/kashi-key}"
[ -e "$dir/kashi.p12" ] && { echo "$dir/kashi.p12 is already there. A new key could not update what the old one signed."; exit 1; }
umask 077
mkdir -p "$dir"; cd "$dir"
openssl rand -hex 16 | tr -d '\r\n' > ANDROID_KEYSTORE_PASSWORD.txt     # openssl on Windows ends the line with \r
cp ANDROID_KEYSTORE_PASSWORD.txt ANDROID_KEY_PASSWORD.txt      # a .p12 has one password for both
printf 'kashi' > ANDROID_KEY_ALIAS.txt
cat > req.cnf <<'CNF'
[req]
distinguished_name = dn
prompt = no
[dn]
CN = Kashi
CNF
openssl req -x509 -config req.cnf -newkey rsa:3072 -sha256 -days 10950 -keyout key.pem -out cert.pem -passout file:ANDROID_KEYSTORE_PASSWORD.txt 2>/dev/null
openssl pkcs12 -export -inkey key.pem -in cert.pem -name kashi -out kashi.p12 -passin file:ANDROID_KEYSTORE_PASSWORD.txt -passout file:ANDROID_KEY_PASSWORD.txt
rm key.pem cert.pem req.cnf
base64 < kashi.p12 | tr -d '\r\n' > ANDROID_KEYSTORE_BASE64.txt
echo "Done: $dir"
echo "Each ANDROID_….txt is one secret: its name is the file's name, its value the file's text."
echo "Keep a copy of this folder somewhere safe, and never put it in the repository."
