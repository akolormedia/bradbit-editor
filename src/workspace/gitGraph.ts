import { GitCommit } from "../types";

export interface GitGraphEdge {
  /** Parent lane at the bottom of this row. */
  to: number;
  /** True when the edge leaves the commit lane (merge or side branch). */
  curve: boolean;
}

export interface GitGraphRow {
  commit: GitCommit;
  /** Lane where the commit node is drawn. */
  lane: number;
  /** Active lanes entering the row from above. */
  top: number[];
  /** Active lanes leaving the row below. */
  bottom: number[];
  /** Edges from the commit node to its parents. */
  edges: GitGraphEdge[];
}

export interface GitGraph {
  rows: GitGraphRow[];
  /** Global gutter width, constant for every row. */
  maxLanes: number;
}

function activeLanes(lanes: Array<string | null>): number[] {
  const result: number[] = [];
  for (let index = 0; index < lanes.length; index += 1) {
    if (lanes[index] !== null) result.push(index);
  }
  return result;
}

/**
 * Assigns stable lanes to a newest-first, topological commit list. Each lane
 * carries the id of the commit expected next on that line. A new branch tip
 * opens a lane; a merge reuses the first free lane and records a curve back to
 * the existing parent line.
 */
export function buildGitGraph(commits: GitCommit[]): GitGraph {
  const lanes: Array<string | null> = [];
  const rows: GitGraphRow[] = [];

  for (const commit of commits) {
    const top = activeLanes(lanes);
    let lane = lanes.indexOf(commit.id);
    if (lane === -1) {
      const free = lanes.indexOf(null);
      lane = free === -1 ? lanes.length : free;
      if (lane === lanes.length) lanes.push(null);
      // A branch tip has no line above it; top was captured before this.
      lanes[lane] = commit.id;
    }

    lanes[lane] = null;
    const edges: GitGraphEdge[] = [];
    for (let index = 0; index < commit.parents.length; index += 1) {
      const parent = commit.parents[index];
      let target = lanes.indexOf(parent);
      if (target === -1) {
        const preferred = index === 0 ? lane : -1;
        target =
          preferred >= 0 && lanes[preferred] === null
            ? preferred
            : lanes.indexOf(null);
        if (target === -1) {
          target = lanes.length;
          lanes.push(null);
        }
        lanes[target] = parent;
      }
      if (!edges.some((edge) => edge.to === target)) {
        edges.push({ to: target, curve: target !== lane });
      }
    }

    rows.push({
      commit,
      lane,
      top,
      bottom: activeLanes(lanes),
      edges,
    });
  }

  const maxLanes = rows.reduce(
    (maximum, row) =>
      Math.max(
        maximum,
        row.lane + 1,
        ...row.top.map((lane) => lane + 1),
        ...row.bottom.map((lane) => lane + 1),
      ),
    0,
  );

  return { rows, maxLanes };
}
