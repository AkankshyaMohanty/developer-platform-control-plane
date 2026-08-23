import { describe, expect, it } from "vitest";
import { evaluateDeploymentPolicy } from "./index.js";

describe("evaluateDeploymentPolicy", () => {
  it("passes a healthy staging deployment", () => {
    expect(evaluateDeploymentPolicy({
      serviceId: "service-1",
      environment: "staging",
      version: "1.2.3",
      testsPassed: true,
      imageScanned: true,
      terraformRiskScore: 12,
    }).decision).toBe("pass");
  });

  it("blocks critical terraform risk", () => {
    expect(evaluateDeploymentPolicy({
      serviceId: "service-1",
      environment: "production",
      version: "1.2.3",
      testsPassed: true,
      imageScanned: true,
      rollbackVersion: "1.2.2",
      terraformRiskScore: 91,
    }).decision).toBe("block");
  });

  it("reviews production without rollback", () => {
    expect(evaluateDeploymentPolicy({
      serviceId: "service-1",
      environment: "production",
      version: "1.2.3",
      testsPassed: true,
      imageScanned: true,
    }).decision).toBe("review");
  });
});
