import type { CreateDeploymentInput, PolicyDecision } from "@forgeflow/contracts";

export function evaluateDeploymentPolicy(input: CreateDeploymentInput): PolicyDecision {
  const checks: PolicyDecision["checks"] = [];
  const reasons: string[] = [];
  let decision: PolicyDecision["decision"] = "pass";

  const add = (name: string, passed: boolean, detail: string) => {
    checks.push({ name, passed, detail });
  };

  add("tests", input.testsPassed, input.testsPassed ? "Tests passed." : "Tests have not passed.");
  add("image-scan", input.imageScanned, input.imageScanned ? "Image scan passed." : "Image scan is missing or failed.");

  if (!input.testsPassed || !input.imageScanned) {
    decision = "block";
    reasons.push("Required software-quality gates did not pass.");
  }

  if (input.environment === "production") {
    const hasRollback = Boolean(input.rollbackVersion?.trim());
    add(
      "rollback-version",
      hasRollback,
      hasRollback ? `Rollback version ${input.rollbackVersion} is available.` : "Production requires a rollback version.",
    );
    if (!hasRollback && decision !== "block") {
      decision = "review";
      reasons.push("Production deployment has no rollback version.");
    }
  }

  if (typeof input.terraformRiskScore === "number") {
    const risk = input.terraformRiskScore;
    add("terraform-risk", risk < 75, `Terraform risk score is ${risk}/100.`);
    if (risk >= 75) {
      decision = "block";
      reasons.push("Terraform risk score is critical.");
    } else if (risk >= 50 && decision === "pass") {
      decision = "review";
      reasons.push("Terraform plan requires manual review.");
    }
  }

  if (!reasons.length) reasons.push("All configured deployment gates passed.");
  return { decision, reasons, checks };
}
