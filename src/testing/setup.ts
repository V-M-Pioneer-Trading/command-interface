import { configure } from "@testing-library/react";
import { vi } from "vitest";

// One fixed wait for every test file (meta#381). findBy* and waitFor give up after 1000 ms of real time by default; a test that mounts a
// screen needs 0.3-1.5 s idle and several seconds on a loaded machine (the work is honestly that long: measured in the meta#381 PR).
// The per-test limit sits above the wait, else a 5 s wait inside vitest's own 5 s limit fails as an opaque test timeout.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 15_000 });
