export type Role = "PlatformAdmin" | "TeamLead" | "Developer" | "Viewer";

export type DeploymentStatus =
  | "awaiting_approval"
  | "queued"
  | "validating"
  | "provisioning"
  | "deploying"
  | "verifying"
  | "succeeded"
  | "failed"
  | "cancelled";

export type EnvironmentName = "development" | "staging" | "production";

export interface AuthUser {
  id: string;
  organizationId: string;
  teamId: string | null;
  email: string;
  name: string;
  role: Role;
}

export interface CreateServiceInput {
  name: string;
  ownerTeamId: string;
  runtime: "nodejs" | "python" | "java" | "go" | "other";
  repository: string;
}

export interface CreateDeploymentInput {
  serviceId: string;
  environment: EnvironmentName;
  version: string;
  testsPassed: boolean;
  imageScanned: boolean;
  rollbackVersion?: string;
  terraformRiskScore?: number;
  simulateFailureAt?: "validating" | "provisioning" | "deploying" | "verifying";
}

export interface PolicyDecision {
  decision: "pass" | "review" | "block";
  reasons: string[];
  checks: Array<{ name: string; passed: boolean; detail: string }>;
}
