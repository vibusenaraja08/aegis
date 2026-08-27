import { describe, expect, it } from "vitest";
import { buildPersonNotifications, personDanger, personPriorityClass, reconcileFirstSeenOrder, sortByFirstSeen } from "./triage";

describe("live person triage", () => {
  const cameras = [
    { id: "CAM-01", enabled: true, loaded: true, fireConfidence: 0.8, smokeConfidence: 0.8, obstructionConfidence: 0, tracks: [{ id: "P-001", confidence: 0.94 }, { id: "P-002", confidence: 0.9 }] },
    { id: "CAM-02", enabled: true, loaded: false, fireConfidence: 1, smokeConfidence: 1, obstructionConfidence: 1, tracks: [{ id: "P-101", confidence: 0.9 }] },
  ];

  it("does not create phantom people from cameras without an attached clip", () => {
    expect(buildPersonNotifications(cameras)).toHaveLength(2);
    expect(buildPersonNotifications(cameras).map((person) => person.id)).toEqual(["P-001", "P-002"]);
  });

  it("keeps IDs stable while ordering by danger descending", () => {
    const sorted = buildPersonNotifications(cameras);
    expect(sorted[0]?.id).toBe("P-001");
    expect(sorted[1]?.id).toBe("P-002");
    expect(sorted.every((person) => person.danger >= 0 && person.danger <= 100)).toBe(true);
    expect(buildPersonNotifications(cameras, { "P-001": true })[0]?.deployed).toBe(true);
  });

  it("keeps registry numbering and display order fixed when risk levels change", () => {
    const firstPass = [{ id: "P-002", danger: 10 }, { id: "P-001", danger: 90 }];
    const firstSeen = reconcileFirstSeenOrder({}, firstPass);
    expect(firstSeen).toEqual({ "P-002": 1, "P-001": 2 });
    const changedRisk = [{ id: "P-001", danger: 2 }, { id: "P-002", danger: 99 }, { id: "P-003", danger: 55 }];
    const nextOrder = reconcileFirstSeenOrder(firstSeen, changedRisk);
    expect(nextOrder).toEqual({ "P-002": 1, "P-001": 2, "P-003": 3 });
    expect(sortByFirstSeen(changedRisk, nextOrder).map(person => person.id)).toEqual(["P-002", "P-001", "P-003"]);
  });

  it("uses the requested green, yellow, and red thresholds", () => {
    expect(personPriorityClass(19)).toBe("green");
    expect(personPriorityClass(20)).toBe("yellow");
    expect(personPriorityClass(60)).toBe("yellow");
    expect(personPriorityClass(61)).toBe("red");
    expect(personDanger(cameras[0]!, 0.94)).toBeGreaterThan(60);
  });
});
