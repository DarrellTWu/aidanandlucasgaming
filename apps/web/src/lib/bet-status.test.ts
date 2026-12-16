import { describe, expect, it } from "vitest";
import { signedCoins, statusLabel } from "./bet-status";

describe("bet status labels", () => {
  it("labels settled statuses plainly", () => {
    expect(statusLabel("won", 100, 250)).toBe("Won");
    expect(statusLabel("void", 100, 100)).toBe("Void");
  });
  it("shows a closed bet as Closed with its net, never as won or lost", () => {
    expect(statusLabel("closed", 100, 140)).toBe("Closed · +40");
    expect(statusLabel("closed", 100, 36)).toBe("Closed · −64");
    expect(statusLabel("closed", 100, 100)).toBe("Closed · +0");
    expect(signedCoins(1234)).toBe("+1,234");
  });
});
