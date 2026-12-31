# Sourced by restore-db, publish-db and publish-site-cache. Exports the S3 credentials that R2
# accepts for the Cloudflare API token in CLOUDFLARE_API_TOKEN: the access key
# id is the token's id, and the secret is the SHA-256 of its value. See
# https://developers.cloudflare.com/r2/api/tokens/
#
# The S3 API, not `wrangler r2 object`, because wrangler uploads at most 300 MiB.

# The header goes through stdin to stay out of the process list.
AWS_ACCESS_KEY_ID=$(
  curl --silent --show-error --fail --retry 3 --header @- \
    "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/tokens/verify" \
    <<< "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | jq --exit-status --raw-output .result.id
) || {
  echo "::error::Cloudflare did not verify CLOUDFLARE_API_TOKEN"
  exit 1
}
AWS_SECRET_ACCESS_KEY=$(printf %s "$CLOUDFLARE_API_TOKEN" | sha256sum | cut -d ' ' -f 1)
echo "::add-mask::$AWS_SECRET_ACCESS_KEY"
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
export AWS_DEFAULT_REGION=auto
