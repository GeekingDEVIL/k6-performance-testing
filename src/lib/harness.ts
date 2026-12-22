/** The boilerplate every test script shares: setup, client per VU, summary files. */
import exec from "k6/execution";

import { SandboxClient } from "./client.ts";
import { provisionTenants, tenantFor } from "./setup.ts";
import type { SetupData, Tenant } from "./setup.ts";
import { reportFiles } from "./summary.ts";
import type { SummaryData } from "./summary.ts";

export function setupTenants(): SetupData {
  return provisionTenants();
}

export interface Actor {
  client: SandboxClient;
  tenant: Tenant;
}

/** The client and tenant for the current VU. One tenant per VU slot, so tenants are reused across iterations. */
export function actor(data: SetupData): Actor {
  const tenant = tenantFor(data, exec.vu.idInTest);
  return { client: new SandboxClient(tenant.apiKey), tenant };
}

export function summary(data: SummaryData): Record<string, string> {
  return { stdout: "", ...reportFiles(data) };
}
