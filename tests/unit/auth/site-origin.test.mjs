import assert from "node:assert/strict";
import test from "node:test";
import {
  getPreviewCanonicalUrl,
  resolvePixzerSiteOrigin,
  resolveSafePixzerRequestOrigin,
} from "../../../src/lib/supabase/site-origin.mjs";

const branchUrl =
  "pixzer-git-codex-sameboy-preview-iso-d03ce3-santi-bnts-projects.vercel.app";
const deploymentUrl = "pixzer-f89uu6xqq-santi-bnts-projects.vercel.app";
const staleSiteUrl =
  "https://pixzer-git-codex-google-drive-proxy-7ca188-santi-bnts-projects.vercel.app";
const previewEnv = {
  VERCEL_ENV: "preview",
  VERCEL_BRANCH_URL: branchUrl,
  VERCEL_URL: deploymentUrl,
  NEXT_PUBLIC_SITE_URL: staleSiteUrl,
  NODE_ENV: "production",
};

test("Preview OAuth origin comes from the stable branch URL, not a stale site URL", () => {
  assert.equal(
    resolvePixzerSiteOrigin(previewEnv),
    `https://${branchUrl}`,
  );
});

test("Preview OAuth accepts only the stable branch alias", () => {
  assert.equal(
    resolveSafePixzerRequestOrigin(`https://${branchUrl}`, previewEnv),
    `https://${branchUrl}`,
  );
  assert.equal(
    resolveSafePixzerRequestOrigin(`https://${deploymentUrl}`, previewEnv),
    null,
  );
  assert.equal(
    resolveSafePixzerRequestOrigin(staleSiteUrl, previewEnv),
    null,
  );
});

test("requests on ephemeral Preview deployment URLs canonicalize before cookies are set", () => {
  assert.equal(
    getPreviewCanonicalUrl(
      `https://${deploymentUrl}/login?next=%2Flibrary`,
      previewEnv,
    ),
    `https://${branchUrl}/login?next=%2Flibrary`,
  );
  assert.equal(
    getPreviewCanonicalUrl(`https://${branchUrl}/login`, previewEnv),
    null,
  );
});

test("production origins continue to use configured Production site URL", () => {
  const env = {
    VERCEL_ENV: "production",
    NEXT_PUBLIC_SITE_URL: "https://pixzer.vercel.app",
    VERCEL_URL: "pixzer-prod-deploy.vercel.app",
  };
  assert.equal(resolvePixzerSiteOrigin(env), "https://pixzer.vercel.app");
  assert.equal(
    resolveSafePixzerRequestOrigin("https://pixzer.vercel.app", env),
    "https://pixzer.vercel.app",
  );
});
