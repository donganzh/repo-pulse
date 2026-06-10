export const COMMIT_HISTORY_QUERY = `
query CommitHistory($owner: String!, $name: String!, $since: GitTimestamp!, $until: GitTimestamp!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef {
      name
      target {
        ... on Commit {
          history(since: $since, until: $until, first: $first, after: $after) {
            pageInfo { hasNextPage endCursor }
            nodes {
              oid
              committedDate
              additions
              deletions
              author { name user { login } }
            }
          }
        }
      }
    }
  }
}`;

export const MERGED_PRS_QUERY = `
query MergedPRs($q: String!, $first: Int!, $after: String) {
  search(query: $q, type: ISSUE, first: $first, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number
        createdAt
        mergedAt
        author { login __typename }
        reviews(first: 50) {
          totalCount
          nodes { state submittedAt author { login __typename } }
        }
      }
    }
  }
}`;

export const STALE_COUNT_QUERY = `
query StaleCount($q: String!) {
  search(query: $q, type: ISSUE, first: 1) { issueCount }
}`;

export const CLOSED_ISSUES_QUERY = `
query ClosedIssues($q: String!, $first: Int!, $after: String) {
  search(query: $q, type: ISSUE, first: $first, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on Issue {
        number
        createdAt
        closedAt
        timelineItems(itemTypes: [CLOSED_EVENT], last: 1) {
          nodes { ... on ClosedEvent { actor { login __typename } } }
        }
      }
    }
  }
}`;
