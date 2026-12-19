// Vitest setup file (packages/db and apps/web): release per-test databases from `createTestDb`.
import { afterAll, afterEach } from "vitest";
import { closeTestAdmin, releaseTestDbs } from "./testing";

afterEach(releaseTestDbs);
afterAll(closeTestAdmin);
