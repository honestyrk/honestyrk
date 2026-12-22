import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, "config.json");
const DATA_DIR = path.join(__dirname, "data");
const OUTPUT_PATH = path.join(DATA_DIR, "github.json");
const GRAPHQL_ENDPOINT = "https://api.github.com/graphql";

async function graphql(token, query, variables = {}) {
  const res = await fetch(GRAPHQL_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "honestyrk-profile-cards",
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub GraphQL API failed (${res.status}): ${text}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(
      `GitHub GraphQL errors: ${json.errors.map((e) => e.message).join("; ")}`
    );
  }
  return json.data;
}

const USER_QUERY = `
  query ProfileSummary($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      login
      name
      followers {
        totalCount
      }
      pullRequests(states: [OPEN, CLOSED, MERGED]) {
        totalCount
      }
      issues(states: [OPEN, CLOSED]) {
        totalCount
      }
      repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
      }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions
        restrictedContributionsCount
        totalPullRequestContributions
        totalIssueContributions
        totalPullRequestReviewContributions
        contributionCalendar {
          totalContributions
          weeks {
            firstDay
            contributionDays {
              date
              contributionCount
              contributionLevel
              weekday
              color
            }
          }
        }
      }
    }
  }
`;

const REPOS_QUERY = `
  query UserRepos($login: String!, $cursor: String) {
    user(login: $login) {
      repositories(
        ownerAffiliations: OWNER
        isFork: false
        privacy: PUBLIC
        first: 100
        after: $cursor
        orderBy: { field: UPDATED_AT, direction: DESC }
      ) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          name
          stargazerCount
          languages(first: 15, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
                color
              }
            }
          }
        }
      }
    }
  }
`;

async function fetchAllRepos(token, login) {
  const repos = [];
  let cursor = null;
  let hasNextPage = true;

  while (hasNextPage) {
    const data = await graphql(token, REPOS_QUERY, { login, cursor });
    const connection = data?.user?.repositories;
    if (!connection) break;
    for (const node of connection.nodes || []) {
      if (node) repos.push(node);
    }
    hasNextPage = Boolean(connection.pageInfo?.hasNextPage);
    cursor = connection.pageInfo?.endCursor ?? null;
  }

  return repos;
}

function aggregateLanguages(repos) {
  const totals = new Map();
  let grandTotal = 0;

  for (const repo of repos) {
    const edges = repo.languages?.edges || [];
    for (const edge of edges) {
      const name = edge?.node?.name;
      const size = Number(edge?.size || 0);
      if (!name || size <= 0) continue;
      const current = totals.get(name) || {
        name,
        size: 0,
        color: edge.node.color || "#E1141A",
      };
      current.size += size;
      if (!current.color && edge.node.color) current.color = edge.node.color;
      totals.set(name, current);
      grandTotal += size;
    }
  }

  return Array.from(totals.values())
    .sort((a, b) => b.size - a.size)
    .map((lang) => ({
      name: lang.name,
      size: lang.size,
      color: lang.color,
      percent: grandTotal > 0 ? (lang.size / grandTotal) * 100 : 0,
    }));
}

async function main() {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token) {
    console.log(
      "GITHUB_TOKEN not set; skipping fetch (renderer will use sample data if no cached profile/data/github.json exists)."
    );
    process.exit(0);
  }

  const config = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
  const username = config.username;
  if (!username) {
    throw new Error("profile/config.json is missing 'username'.");
  }

  const to = new Date();
  const from = new Date(to);
  from.setUTCFullYear(from.getUTCFullYear() - 1);
  from.setUTCDate(from.getUTCDate() + 1);

  console.log(`Fetching public GitHub data for @${username}...`);
  const summaryData = await graphql(token, USER_QUERY, {
    login: username,
    from: from.toISOString(),
    to: to.toISOString(),
  });

  const user = summaryData?.user;
  if (!user) {
    throw new Error(`GitHub user '${username}' not found.`);
  }

  const repos = await fetchAllRepos(token, username);
  const stars = repos.reduce((sum, r) => sum + Number(r.stargazerCount || 0), 0);
  const languages = aggregateLanguages(repos);

  const cc = user.contributionsCollection;
  const payload = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    name: user.name || config.fullName,
    stats: {
      commits: Number(cc.totalCommitContributions || 0),
      restrictedCommits: Number(cc.restrictedContributionsCount || 0),
      pullRequests: Number(user.pullRequests?.totalCount || 0),
      pullRequestContributions: Number(cc.totalPullRequestContributions || 0),
      issues: Number(user.issues?.totalCount || 0),
      issueContributions: Number(cc.totalIssueContributions || 0),
      stars,
      repos: Number(user.repositories?.totalCount ?? repos.length),
      followers: Number(user.followers?.totalCount || 0),
    },
    calendar: cc.contributionCalendar,
    languages,
  };

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`Saved GitHub data to ${path.relative(process.cwd(), OUTPUT_PATH)}.`);
  console.log(
    `Stats: commits=${payload.stats.commits}, prs=${payload.stats.pullRequests}, issues=${payload.stats.issues}, stars=${payload.stats.stars}, repos=${payload.stats.repos}, followers=${payload.stats.followers}`
  );
  console.log(
    `Calendar: ${payload.calendar.totalContributions} contributions across ${payload.calendar.weeks.length} weeks.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
