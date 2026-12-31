import { describe, expect, it } from "vitest";
import { pickDecisionMakers, roleOf } from "@/lib/roles";

describe("roleOf", () => {
  it.each([
    ["CEO", "founder"], ["Co-Founder", "founder"], ["Cofounder", "founder"], ["Oprichter", "founder"], ["Mede-oprichter", "founder"],
    ["Managing Director", "founder"], ["Eigenaar", "founder"], ["Directeur", "founder"], ["Co-CEO", "founder"],
    ["CTO", "tech"], ["Chief Technology Officer", "tech"], ["Head of Engineering", "tech"], ["Head of Development", "tech"], ["Head of Product", "tech"],
    ["Lead Developer", "tech"], ["IT Manager", "tech"],
    ["Co-Founder & CTO", "founder_tech"], ["Cofounder/CTO", "founder_tech"], ["Founder and Chief Technology Officer", "founder_tech"],
    ["Director of Product Marketing", "other"],
    ["Head of Product", "tech"],
    ["Content Director", "other"], ["Associate Creative Director", "other"], ["Director of Business Development", "other"], ["Marketing Manager", "other"],
    ["", "other"], [null, "other"],
  ])("%s → %s", (title, role) => {
    expect(roleOf(title)).toBe(role);
  });
});

describe("pickDecisionMakers", () => {
  it("kiest de beste techpersoon en de beste founder, twee verschillende mensen", () => {
    const people = [
      { id: "1", title: "Marketing Manager" }, { id: "2", title: "CEO" }, { id: "3", title: "Lead Developer" }, { id: "4", title: "CTO" },
    ];
    expect(pickDecisionMakers(people).map((p) => p.id)).toEqual(["4", "2"]);
  });
  it("één persoon die founder én CTO is, telt één keer", () => {
    expect(pickDecisionMakers([{ id: "1", title: "Co-founder & CTO" }]).map((p) => p.id)).toEqual(["1"]);
  });
  it("niemand bruikbaar → leeg", () => {
    expect(pickDecisionMakers([{ id: "1", title: "Office Manager" }])).toEqual([]);
  });
});
