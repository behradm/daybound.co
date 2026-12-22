#!/bin/sh
# Make the certificate that seals signed contracts, and print the two secrets
# the Worker needs. Run once per environment and keep the output private: a
# new certificate does not break contracts already sealed with an old one.
#
#   sh scripts/make-seal-cert.sh "Daybound"
#   npx wrangler secret put SIGNING_SEAL_P12 --env production       (paste the first value)
#   npx wrangler secret put SIGNING_SEAL_PASSWORD --env production  (paste the second)
set -eu
name="${1:-Daybound}"
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
pass="$(openssl rand -hex 24)"
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 3650 -subj "/CN=$name document seal/O=$name" \
  -addext "keyUsage=critical,digitalSignature,nonRepudiation" -addext "basicConstraints=critical,CA:FALSE" \
  -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null
openssl pkcs12 -export -inkey "$dir/key.pem" -in "$dir/cert.pem" -out "$dir/seal.p12" -passout "pass:$pass"
printf 'SIGNING_SEAL_P12=%s\n' "$(openssl base64 -A -in "$dir/seal.p12")"
printf 'SIGNING_SEAL_PASSWORD=%s\n' "$pass"
