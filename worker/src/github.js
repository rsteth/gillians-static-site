// Reads and writes the site's content in the GitHub repository. Each publish is one commit.
export class Conflict extends Error {}
const SHA = /^[0-9a-f]{40}$/;

export function githubStore(env, fetcher = fetch) {
  const repo = env.GITHUB_REPO, branch = env.GITHUB_BRANCH || 'main';
  const headers = { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'site-editor', 'x-github-api-version': '2022-11-28' };
  const raw = (path, init = {}) => fetcher(`https://api.github.com${path}`, { ...init, headers: { ...headers, ...init.headers } });
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    const r = await raw(`/repos/${repo}${path}`, { method, ...(body && { body: JSON.stringify(body) }) });
    if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status} on ${method} ${path.split('?')[0]}`), { status: r.status });
    return r.json();
  };

  return {
    async load(ref) {
      const at = ref && SHA.test(ref) ? ref : branch, [owner, name] = repo.split('/');
      const query = `query($owner:String!,$name:String!,$head:String!,$dir:String!,$site:String!,$pages:String!){repository(owner:$owner,name:$name){head:object(expression:$head){oid} dir:object(expression:$dir){oid} site:object(expression:$site){...on Blob{text}} pages:object(expression:$pages){...on Tree{entries{name object{...on Blob{text}}}}}}}`;
      const r = await raw('/graphql', { method: 'POST', body: JSON.stringify({ query, variables: { owner, name, head: at, dir: `${at}:content`, site: `${at}:content/site.json`, pages: `${at}:content/pages` } }) });
      const d = r.ok && (await r.json()).data?.repository;
      if (!d?.site) throw new Error(`could not read content from ${repo}@${at}`);
      return { commit: d.head.oid, version: d.dir.oid, site: JSON.parse(d.site.text),
        pages: Object.fromEntries(d.pages.entries.filter(e => e.name.endsWith('.json')).map(e => { const p = JSON.parse(e.object.text); return [p.id, p]; })) };
    },

    // The body is already in GitHub's blob format, so it is streamed straight through.
    async blob(body) {
      const r = await raw(`/repos/${repo}/git/blobs`, { method: 'POST', body, headers: { 'content-type': 'application/json' }, duplex: 'half' });
      if (!r.ok) throw new Error(`GitHub ${r.status} while storing an image`);
      return (await r.json()).sha;
    },

    async publish({ version, files, message, author }) {
      for (let tries = 0; ; tries++) {
        const head = (await api(`/git/ref/heads/${branch}`)).object.sha;
        const tree = (await api(`/git/commits/${head}`)).tree.sha;
        const current = (await api(`/git/trees/${tree}`)).tree.find(t => t.path === 'content')?.sha;
        if (current !== version) throw new Conflict();
        const next = await api('/git/trees', { base_tree: tree, tree: files.map(f => ({ path: f.path, mode: '100644', type: 'blob', ...(f.delete ? { sha: null } : f.sha ? { sha: f.sha } : { content: f.text }) })) });
        const commit = await api('/git/commits', { message, tree: next.sha, parents: [head], author });
        try { await api(`/git/refs/heads/${branch}`, { sha: commit.sha, force: false }, 'PATCH'); }
        catch (e) { if (e.status === 422 && tries < 2) continue; throw e; } // someone pushed in between: rebuild on top
        return { commit: commit.sha, version: (await api(`/git/trees/${next.sha}`)).tree.find(t => t.path === 'content').sha };
      }
    },

    async status(commit) {
      const { workflow_runs: runs } = await api(`/actions/runs?head_sha=${commit}&per_page=5`);
      const run = runs[0];
      return !run ? 'waiting' : run.status !== 'completed' ? 'building' : run.conclusion === 'success' ? 'live' : 'failed';
    },

    async history() {
      return (await api(`/commits?sha=${encodeURIComponent(branch)}&path=content&per_page=30`))
        .map(c => ({ commit: c.sha, message: c.commit.message.split('\n')[0], date: c.commit.author.date }));
    },
  };
}
