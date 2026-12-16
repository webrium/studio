async function request(method, url, body) {
  const res = await fetch(`/api${url}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body) => request('PUT', url, body),
  delete: (url) => request('DELETE', url),
};

/**
 * Follows a job's live stream. Handlers: onJob(job), onLog(rows), onEnd(status).
 * Returns a function that closes the stream.
 */
export function followJob(id, { after = 0, onJob, onLog, onEnd } = {}) {
  const source = new EventSource(`/api/jobs/${id}/stream?after=${after}`);
  source.addEventListener('job', (e) => onJob?.(JSON.parse(e.data)));
  source.addEventListener('log', (e) => onLog?.(JSON.parse(e.data)));
  source.addEventListener('end', (e) => {
    source.close();
    onEnd?.(JSON.parse(e.data).status);
  });
  return () => source.close();
}
