import { describe, expect, it } from "vitest";
import { GitCommit } from "../types";
import { buildGitGraph } from "./gitGraph";

function commit(id: string, parents: string[]): GitCommit {
  return {
    id,
    author: "Ana",
    email: "ana@example.com",
    date: "2026-12-01T10:00:00Z",
    subject: id,
    parents,
    refs: [],
  };
}

describe("Git graph lanes (T-3.18.3)", () => {
  it("keeps a linear history in one lane", () => {
    const graph = buildGitGraph([
      commit("c", ["b"]),
      commit("b", ["a"]),
      commit("a", []),
    ]);

    expect(graph.maxLanes).toBe(1);
    expect(graph.rows.map((row) => row.lane)).toEqual([0, 0, 0]);
    expect(graph.rows.map((row) => row.top)).toEqual([[], [0], [0]]);
    expect(graph.rows.map((row) => row.bottom)).toEqual([[0], [0], []]);
    expect(graph.rows[0].edges).toEqual([{ to: 0, curve: false }]);
  });

  it("opens a second lane for a diverged branch and closes it at the base", () => {
    const graph = buildGitGraph([
      commit("feature", ["base"]),
      commit("main", ["base"]),
      commit("base", []),
    ]);

    expect(graph.maxLanes).toBe(2);
    expect(graph.rows[0]).toMatchObject({
      lane: 0,
      top: [],
      bottom: [0],
      edges: [{ to: 0, curve: false }],
    });
    expect(graph.rows[1]).toMatchObject({
      lane: 1,
      top: [0],
      bottom: [0],
      edges: [{ to: 0, curve: true }],
    });
    expect(graph.rows[2]).toMatchObject({
      lane: 0,
      top: [0],
      bottom: [],
      edges: [],
    });
  });

  it("draws both parents of a merge and joins them on the base commit", () => {
    const graph = buildGitGraph([
      commit("merge", ["main", "feature"]),
      commit("main", ["base"]),
      commit("feature", ["base"]),
      commit("base", []),
    ]);

    expect(graph.maxLanes).toBe(2);
    expect(graph.rows[0].edges).toEqual([
      { to: 0, curve: false },
      { to: 1, curve: true },
    ]);
    expect(graph.rows[1]).toMatchObject({
      lane: 0,
      top: [0, 1],
      bottom: [0, 1],
      edges: [{ to: 0, curve: false }],
    });
    expect(graph.rows[2]).toMatchObject({
      lane: 1,
      top: [0, 1],
      bottom: [0],
      edges: [{ to: 0, curve: true }],
    });
    expect(graph.rows[3]).toMatchObject({
      lane: 0,
      top: [0],
      bottom: [],
      edges: [],
    });
  });

  it("supports an octopus merge with three parents", () => {
    const graph = buildGitGraph([
      commit("octopus", ["main", "one", "two"]),
      commit("main", ["base"]),
      commit("one", ["base"]),
      commit("two", ["base"]),
      commit("base", []),
    ]);

    expect(graph.maxLanes).toBe(3);
    expect(graph.rows[0].edges.map((edge) => edge.to)).toEqual([0, 1, 2]);
  });

  it("keeps a line open when a parent falls outside the history limit", () => {
    const graph = buildGitGraph([commit("tip", ["older-than-window"])]);
    expect(graph.rows[0]).toMatchObject({
      lane: 0,
      top: [],
      bottom: [0],
      edges: [{ to: 0, curve: false }],
    });
    expect(graph.maxLanes).toBe(1);
  });

  it("returns an empty graph for an empty history", () => {
    expect(buildGitGraph([])).toEqual({ rows: [], maxLanes: 0 });
  });
});
