#!/usr/bin/env bash
# Deploys the images built for one commit. Rolls back if the rollout fails.
set -euo pipefail

SHA="${GIT_COMMIT:?GIT_COMMIT is required}"
REPO="subash-nagaraj-v/ev-informatics"

image_exists() {
  local token
  token=$(curl -fsS "https://ghcr.io/token?scope=repository:$REPO-$1:pull" | sed -E 's/.*"token":"([^"]+)".*/\1/')
  curl -fsS -o /dev/null -H "Authorization: Bearer $token" \
    -H "Accept: application/vnd.oci.image.index.v1+json" \
    "https://ghcr.io/v2/$REPO-$1/manifests/$SHA"
}

for app in backend frontend; do
  for attempt in $(seq 1 40); do
    image_exists "$app" 2>/dev/null && break
    if (( attempt == 40 )); then echo "No $app image for $SHA" >&2; exit 1; fi
    sleep 15
  done
done

kubectl kustomize k8s/base \
  | sed -E "s#(ev-informatics-(backend|frontend)):latest#\1:$SHA#" \
  | kubectl apply -f -

for app in backend frontend; do
  if ! kubectl rollout status "deploy/$app" --timeout=300s; then
    echo "Rollout failed, rolling back" >&2
    kubectl rollout undo deploy/backend
    kubectl rollout undo deploy/frontend
    exit 1
  fi
done
echo "Deployed $SHA"
