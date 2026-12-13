/**
 * 地址里的会话 id（#s=<id>）。token 的 #t= 由 index.html 的入口脚本处理，这里不碰。
 * 读写都只动 s 这一项，hash 里的其他参数原样保留。
 */

function params(): URLSearchParams {
  return new URLSearchParams(location.hash.slice(1));
}

function commit(p: URLSearchParams): void {
  const rest = p.toString();
  const url = location.pathname + location.search + (rest ? `#${rest}` : '');
  if (url !== location.pathname + location.search + location.hash) history.replaceState(null, '', url);
}

export function readSessionId(): string | null {
  const id = params().get('s');
  return id && id.trim() ? id : null;
}

export function writeSessionId(id: string | null): void {
  const p = params();
  if (id) p.set('s', id);
  else p.delete('s');
  commit(p);
}
