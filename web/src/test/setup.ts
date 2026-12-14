import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

import {
  clearDashboardViewMemory,
  DASHBOARD_VIEW_STORAGE_KEY,
} from "../utils/dashboardViewCache";
import { DAY_SCAN_SIMULATION_SESSION_KEY } from "../utils/dayScanSimulationSession";

afterEach(() => {
  cleanup();
  localStorage.removeItem(DAY_SCAN_SIMULATION_SESSION_KEY);
  sessionStorage.removeItem(DASHBOARD_VIEW_STORAGE_KEY);
  clearDashboardViewMemory();
});
