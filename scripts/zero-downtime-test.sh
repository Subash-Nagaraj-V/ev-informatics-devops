#!/usr/bin/env bash
# Restarts the frontend while sending requests from inside the cluster.
set -euo pipefail

kubectl rollout status deploy/frontend
kubectl rollout restart deploy/frontend
kubectl exec deploy/backend -c backend -- node -e '
(async () => {
  let ok = 0, fail = 0;
  const end = Date.now() + 45000;
  while (Date.now() < end) {
    try {
      const r = await fetch("http://frontend:3000/", { signal: AbortSignal.timeout(2000), headers: { connection: "close" } });
      await r.arrayBuffer();
      r.ok ? ok++ : fail++;
    } catch { fail++; }
    await new Promise((s) => setTimeout(s, 200));
  }
  console.log(`ok=${ok} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})();
'
