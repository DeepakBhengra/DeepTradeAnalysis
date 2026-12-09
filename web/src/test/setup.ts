import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

import { DAY_SCAN_SIMULATION_SESSION_KEY } from "../utils/dayScanSimulationSession";

afterEach(() => {
  cleanup();
  localStorage.removeItem(DAY_SCAN_SIMULATION_SESSION_KEY);
});
