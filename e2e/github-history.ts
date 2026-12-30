interface Job {
  name: string
  conclusion: string
  startedAt: string
}

interface HistoryCommit {
  oid: string
  parents: string[]
  message: string
  committedDate: string
  runId?: number
  jobs?: Job[]
}

function suiteOf(runId: number, jobs: Job[], createdAt: string) {
  return {
    status: 'COMPLETED',
    conclusion: 'SUCCESS',
    branch: { name: 'main' },
    workflowRun: {
      databaseId: runId,
      event: 'push',
      url: `https://github.com/hokita/lynx/actions/runs/${runId}`,
      createdAt,
      workflow: { name: 'CI' },
    },
    checkRuns: {
      pageInfo: { hasNextPage: false },
      nodes: jobs.map((job) => ({ ...job, status: 'COMPLETED' })),
    },
  }
}

export function historyBody(commits: HistoryCommit[]): string {
  const nodes = commits.map(({ oid, parents, message, committedDate, runId, jobs }) => ({
    oid,
    message,
    committedDate,
    url: `https://github.com/hokita/lynx/commit/${oid}`,
    parents: {
      pageInfo: { hasNextPage: false },
      nodes: parents.map((parent) => ({ oid: parent })),
    },
    checkSuites: {
      nodes: runId === undefined ? [] : [suiteOf(runId, jobs ?? [], committedDate)],
    },
  }))
  return JSON.stringify([{ data: { repository: { ref: { target: { history: { nodes } } } } } }])
}
